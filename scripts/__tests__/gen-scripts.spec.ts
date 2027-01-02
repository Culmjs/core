import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { transformSync } from 'esbuild'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { shareScriptKeys } from '../share-script-keys.ts'
import {
  render,
  renderAgentSource,
  plainAgentCode,
  renderProbe,
  renderGpuHost,
  renderGpuRefusals,
  renderGpuWorker,
  renderMount,
  renderPage,
  renderPageTools,
  renderFrame,
  SURFACE_WITHOUT,
} from '../gen-scripts.ts'
import { compileSurface } from '../../packages/core/src/compile/surface.ts'
import {
  n,
  surfaceDoc,
  surfaceRegistry,
  PROFILE,
} from '../../packages/core/__tests__/surfaceKit.ts'
import { renderWasmModule } from '../gen-gpu-wasm.ts'
import { WASM_LIMITS } from '../../packages/core/src/registry/gpu.ts'
import { BUDGETS, byteLength } from '../../packages/core/src/compile/budgets.ts'
import { PROBE_SCRIPT } from '../../packages/core/src/measure/probeMin.ts'
import { AGENT_SOURCE } from '../../packages/webmcp/src/agentSource.ts'
import {
  RIPPLE_WASM_BASE64,
  RIPPLE_WASM_SHA256,
} from '../../packages/core/src/registry/rippleModule.ts'
import {
  BASE_SCRIPT,
  GPU_LOADER_SCRIPT,
  GPU_HOST_SCRIPT,
  EMAIL_SCRIPT,
  HOVER_SCRIPT,
  KEYS_SCRIPT,
  OPEN_SCRIPT,
  READ_SCRIPT,
  SHORTCUT_SCRIPT,
  STATES_SCRIPT,
  PICTURES_SCRIPT,
  TIMELINE_SCRIPT,
  PLAYBACK_TIMELINE_SCRIPT,
  TRIGGERS_TIMELINE_SCRIPT,
  LIVE_SCRIPT,
  LIVE_INTEGRITY,
  NAV_SCRIPT,
  PAGE_SCRIPT,
  LIST_SCRIPT,
  ROWS_SCRIPT,
  NAV_INTEGRITY,
  ISLANDS_SCRIPT,
  ISLANDS_INTEGRITY,
  BEACON_SCRIPT,
  VENDORS_SCRIPT,
  SCHEME_SCRIPT,
  TOOLS_SCRIPT,
  POINTER_SCRIPT,
  FRAME_SCRIPT,
} from '../../packages/core/src/scripts/scriptsMin.ts'
import {
  pageScriptPolicy,
  type PageScript,
} from '../../packages/core/src/compile/gpuPolicy.ts'

test('scriptsMin.ts is up to date', () => {
  assert.equal(
    readFileSync(
      new URL('../../packages/core/src/scripts/scriptsMin.ts', import.meta.url),
      'utf8',
    ),
    render(),
    'run `npm run gen:scripts`',
  )
})

test('generated script declarations contain string types without the script text', () => {
  for (const file of [
    'core/src/scripts/scriptsMin.ts',
    'core/src/measure/probeMin.ts',
    'core/src/measure/gpuRefusalMin.ts',
    'surface/src/frameSource.ts',
    'webmcp/src/agentSource.ts',
  ]) {
    const source = readFileSync(
      new URL(`../../packages/${file}`, import.meta.url),
      'utf8',
    )
    const { outputText } = ts.transpileDeclaration(source, {})
    for (const line of outputText.trim().split(/\r?\n/))
      assert.match(line, /^export declare const \w+: string;$/, file)
  }
})

test('agentSource.ts is up to date', () => {
  assert.equal(
    readFileSync(
      new URL('../../packages/webmcp/src/agentSource.ts', import.meta.url),
      'utf8',
    ),
    renderAgentSource(),
    'run `npm run gen:scripts`',
  )
})

test('AGENT_SOURCE is never longer than its key-shared form', () => {
  const shared = shareScriptKeys(plainAgentCode(), ['defaults', 'vars'])
  assert.ok(Buffer.byteLength(AGENT_SOURCE) <= Buffer.byteLength(shared))
})

test('rippleModule.ts is up to date and within fixed WASM ceilings', async () => {
  const actual = readFileSync(
    new URL(
      '../../packages/core/src/registry/rippleModule.ts',
      import.meta.url,
    ),
    'utf8',
  )
  assert.equal(actual, await renderWasmModule(), 'run `npm run gen:wasm`')
  const raw = Buffer.from(RIPPLE_WASM_BASE64, 'base64')
  assert.ok(raw.length > 0 && raw.length <= WASM_LIMITS.wasmBytes)
  assert.ok(byteLength(RIPPLE_WASM_BASE64) <= WASM_LIMITS.wasmTransportBytes)
  assert.equal(
    createHash('sha256').update(raw).digest('hex'),
    RIPPLE_WASM_SHA256,
  )
})

test('gen-gpu-wasm.ts can be imported from node -e without process.argv[1]', () => {
  const out = execFileSync(
    process.execPath,
    [
      '--conditions=@culmjs/source',
      '--import',
      'tsx',
      '--input-type=module',
      '-e',
      "import { renderWasmModule } from './scripts/gen-gpu-wasm.ts'; console.log(typeof renderWasmModule)",
    ],
    {
      cwd: new URL('../..', import.meta.url),
      encoding: 'utf8',
    },
  )
  assert.equal(out.trim(), 'function')
})

test('interning DOM keys preserves receivers, nested access, string arguments and directives', () => {
  const c = `(()=>{"use strict";abc.deeplyNestedElement.deeplyNestedElement.getBoundingClientRect("getBoundingClientRect");
abc.deeplyNestedElement.getBoundingClientRect("deeplyNestedElement");abc.getBoundingClientRect("getBoundingClientRect");
if ("deeplyNestedElement"in abc) abc.deeplyNestedElement.getBoundingClientRect("getBoundingClientRect");
try{undeclaredVariable=1}catch{abc.getBoundingClientRect("strict")}})()`
  const min = transformSync(c, { target: 'es2017', minify: true }).code.trim()
  const smaller = shareScriptKeys(min)
  assert.ok(Buffer.byteLength(smaller) < Buffer.byteLength(min))
  const invoke = (code: string) => {
    const calls: string[] = []
    const leaf = (name: string, deeplyNestedElement?: object) => ({
      deeplyNestedElement,
      name,
      getBoundingClientRect(k: string) {
        calls.push(this.name + ':' + k)
      },
    })
    runInNewContext(code, { abc: leaf('root', leaf('child', leaf('leaf'))) })
    return calls
  }
  assert.deepEqual(invoke(smaller), invoke(min))
  assert.equal(invoke(smaller).at(-1), 'root:strict')
})

test('shareScriptKeys preserves __proto__ prototype semantics, destructured global names, and typeof guards', () => {
  const protoCall = `(function(){const x={__proto__:null,a:1},y={__proto__:null,b:2},z={__proto__:null,c:3};return [Object.getPrototypeOf(x),Object.getPrototypeOf(y),Object.getPrototypeOf(z)]})()`
  const outProto = shareScriptKeys(protoCall, ['vars'])
  assert.deepEqual(Array.from(runInNewContext(outProto, {})), [
    null,
    null,
    null,
  ])

  const destrCall = `(function(o){const {URL}=o;return [URL,URL,URL,URL,URL,URL]})({URL:42})`
  const outDestr = shareScriptKeys(destrCall, ['vars'])
  assert.deepEqual(
    Array.from(runInNewContext(outDestr, {})),
    [42, 42, 42, 42, 42, 42],
  )

  const renameCall = `(function(o){const {URL:u}=o;return [u,URL,URL,URL,URL]})({URL:7})`
  const outRename = shareScriptKeys(renameCall, ['vars'])
  assert.deepEqual(
    Array.from(runInNewContext(outRename, { URL: 9 })),
    [7, 9, 9, 9, 9],
  )

  const typeofCall = `(function(out){out.v=typeof MutationObserver==='function'?[MutationObserver,MutationObserver,MutationObserver]:['none',typeof MutationObserver,typeof MutationObserver]})(res)`
  const outTypeof = shareScriptKeys(typeofCall, ['vars'])
  const box: { v?: unknown[] } = {}
  runInNewContext(outTypeof, { res: box })
  assert.deepEqual(Array.from(box.v ?? []), ['none', 'undefined', 'undefined'])
})

test('the production GPU executable is already ES2017', () => {
  for (const code of [GPU_HOST_SCRIPT, GPU_LOADER_SCRIPT, renderGpuWorker()]) {
    const emit = (target: string) => transformSync(code, { target }).code
    assert.ok(
      emit('es2017') === emit('esnext'),
      'newer syntax in the shipped GPU script',
    )
  }
})

test('every selection of inline scripts authorizes exactly the executable bytes it delivers', () => {
  const hash = (s: string) =>
    `sha256-${createHash('sha256').update(s).digest('base64')}`
  for (const open of ['', OPEN_SCRIPT])
    for (const email of ['', EMAIL_SCRIPT])
      for (const keys of [
        '',
        KEYS_SCRIPT,
        HOVER_SCRIPT,
        KEYS_SCRIPT + HOVER_SCRIPT,
      ])
        for (const states of [
          [],
          ['states'],
          ['pictures'],
          ['states', 'pictures'],
        ] as const)
          for (const timeline of [
            '',
            TIMELINE_SCRIPT,
            PLAYBACK_TIMELINE_SCRIPT,
            TRIGGERS_TIMELINE_SCRIPT,
          ])
            for (const gpu of [false, true]) {
              const scripts: PageScript[] = [
                { name: 'base', code: BASE_SCRIPT + open + email + keys },
              ]
              for (const name of states)
                scripts.push({
                  name,
                  code: name === 'states' ? STATES_SCRIPT : PICTURES_SCRIPT,
                })
              if (timeline) scripts.push({ name: 'timeline', code: timeline })
              if (gpu)
                scripts.push({ name: 'gpuLoader', code: GPU_LOADER_SCRIPT })
              assert.deepEqual(
                pageScriptPolicy(scripts).match(/sha256-[A-Za-z0-9+/=]+/g),
                [
                  hash(scripts.map(s => s.code).join(';')),
                  ...(gpu ? [hash(GPU_HOST_SCRIPT)] : []),
                ],
              )
            }
})

test('a script that is not one of the shipped ones gets no hash: a base, states, timeline or GPU loader text with anything added, left out or in another order is refused', () => {
  const refused = (...scripts: PageScript[]) =>
    assert.throws(
      () => pageScriptPolicy(scripts),
      /^Error: Unknown (base )?script\.$/,
    )
  const base: PageScript = { name: 'base', code: BASE_SCRIPT }
  for (const code of [
    '',
    BASE_SCRIPT + 'alert(1)',
    BASE_SCRIPT + KEYS_SCRIPT + KEYS_SCRIPT,
    BASE_SCRIPT + HOVER_SCRIPT + KEYS_SCRIPT,
    BASE_SCRIPT + ';' + STATES_SCRIPT,
    KEYS_SCRIPT + BASE_SCRIPT,
  ])
    refused({ name: 'base', code })
  for (const name of ['states', 'pictures', 'timeline', 'gpuLoader'] as const)
    refused(base, { name, code: 'alert(1)' })
  refused(base, { name: 'states', code: STATES_SCRIPT + ';alert(1)' })
  refused(base, { name: 'timeline', code: STATES_SCRIPT })
})

test('the shipped scripts use no syntax newer than ES2017 and make no request and touch no storage', () => {
  for (const s of [
    BASE_SCRIPT,
    OPEN_SCRIPT,
    EMAIL_SCRIPT,
    KEYS_SCRIPT,
    HOVER_SCRIPT,
    READ_SCRIPT,
    SHORTCUT_SCRIPT,
    STATES_SCRIPT,
    PICTURES_SCRIPT,
    TIMELINE_SCRIPT,
    PLAYBACK_TIMELINE_SCRIPT,
    TRIGGERS_TIMELINE_SCRIPT,
  ]) {
    // esbuild lowers newer syntax instead of throwing: if es2017 output differs from esnext output, something was lowered
    const out = (target: string) =>
      transformSync(s, { target, minify: false }).code
    assert.equal(out('es2017'), out('esnext'))
    for (const word of [
      'fetch(',
      'XMLHttpRequest',
      'localStorage',
      'sessionStorage',
      'eval(',
      'new Function',
    ])
      assert.ok(!s.includes(word), word)
  }
})

test('the live script is a file of its own: ES2020, no markup writes', () => {
  const out = (target: string) =>
    transformSync(LIVE_SCRIPT, { target, minify: false }).code
  assert.equal(out('es2020'), out('esnext'))
  for (const word of [
    'innerHTML',
    'insertAdjacentHTML',
    'eval(',
    'new Function',
    'document.write',
  ])
    assert.ok(!LIVE_SCRIPT.includes(word), word)
  assert.equal(
    LIVE_INTEGRITY,
    `sha256-${createHash('sha256').update(LIVE_SCRIPT).digest('base64')}`,
  )
})

test('the nav script is a file of its own: ES2017, no markup writes', () => {
  const out = (target: string) =>
    transformSync(NAV_SCRIPT, { target, minify: false }).code
  assert.equal(out('es2017'), out('esnext'))
  for (const word of [
    'innerHTML',
    'insertAdjacentHTML',
    'eval(',
    'new Function',
  ])
    assert.ok(!NAV_SCRIPT.includes(word), word)
  assert.equal(
    NAV_INTEGRITY,
    `sha256-${createHash('sha256').update(NAV_SCRIPT).digest('base64')}`,
  )
  // the start of the email script is what the nav script looks for in a page's text
  assert.ok(EMAIL_SCRIPT.includes('["pointerdown","f'))
  assert.ok(NAV_SCRIPT.includes('["pointerdown","f'))
})

/** Runs a shipped script against a page whose elements take every listener they are given, and lists the listeners that went on `document` or `window`. */
function listenersOnPage(script: string): {
  onPage: string[]
  onElements: number
} {
  const onPage: string[] = []
  let onElements = 0
  const el: Record<string, unknown> = {
    getAttribute: (k: string) =>
      k === 'data-s-on'
        ? 'click:toggle:menu click:set:menu:on hover:scrollTo:x enter-view:play:x leave-view:pause:x submit:goTo:%2F'
        : 'on',
    setAttribute() {},
    addEventListener: () => void onElements++,
    getBoundingClientRect: () => ({ left: 0, top: 0 }),
    dataset: {},
    style: { setProperty() {} },
    querySelectorAll: () => [],
    showPopover() {},
    focus() {},
    scrollIntoView() {},
    play() {},
    pause() {},
  }
  el.closest = () => el
  const list = [el]
  const document = {
    querySelectorAll: () => list,
    getElementById: () => el,
    createTreeWalker: () => ({ nextNode() {} }),
    addEventListener: (t: string) => void onPage.push('document ' + t),
  }
  const window = {
    location: { href: 'https://x.test/' },
    matchMedia: () => ({ matches: false }),
    IntersectionObserver: class {
      observe() {}
      unobserve() {}
    },
    addEventListener: (t: string) => void onPage.push('window ' + t),
  }
  runInNewContext(script, { document, window })
  return { onPage, onElements }
}

test('the islands script is a file of its own: ES2017, no markup writes, its hash is no inline hash, and it stays out of the email listeners', () => {
  const out = (target: string) =>
    transformSync(ISLANDS_SCRIPT, { target, minify: false }).code
  assert.equal(out('es2017'), out('esnext'))
  for (const word of [
    'innerHTML',
    'insertAdjacentHTML',
    'eval(',
    'new Function',
    'document.write',
    'fetch',
    'localStorage',
    'sessionStorage',
  ])
    assert.ok(!ISLANDS_SCRIPT.includes(word), word)
  // a module is loaded with import(); nothing else loads code
  assert.ok(ISLANDS_SCRIPT.includes('import('))
  assert.equal(
    ISLANDS_INTEGRITY,
    `sha256-${createHash('sha256').update(ISLANDS_SCRIPT).digest('base64')}`,
  )
  assert.ok(!ISLANDS_SCRIPT.includes('["pointerdown","f'))
})

test('the frame runtime ends the script of a frame document: ES2017, no markup writes, no fetch or storage, no inline hash, and it calls the module as __m', () => {
  const out = (target: string) =>
    transformSync(FRAME_SCRIPT, { target, minify: false }).code
  assert.equal(out('es2017'), out('esnext'))
  for (const word of [
    'innerHTML',
    'insertAdjacentHTML',
    'eval(',
    'new Function',
    'document.write',
    'fetch',
    'localStorage',
    'sessionStorage',
    'import(',
  ])
    assert.ok(!FRAME_SCRIPT.includes(word), word)
  assert.ok(FRAME_SCRIPT.endsWith('(typeof __m=="function"?__m:0,document)'))
  // nothing in it closes a script or opens a comment
  assert.ok(!/<\/script|<!--/i.test(FRAME_SCRIPT))
})

test('the premises of the nav script hold: no other shipped script has the email marker, and base, open and states put nothing on document or window', () => {
  const mark = '["pointerdown","f'
  assert.ok(EMAIL_SCRIPT.includes(mark))
  for (const [name, text] of Object.entries({
    BASE_SCRIPT,
    OPEN_SCRIPT,
    KEYS_SCRIPT,
    HOVER_SCRIPT,
    READ_SCRIPT,
    SHORTCUT_SCRIPT,
    STATES_SCRIPT,
    PICTURES_SCRIPT,
    TIMELINE_SCRIPT,
    PLAYBACK_TIMELINE_SCRIPT,
    TRIGGERS_TIMELINE_SCRIPT,
    GPU_LOADER_SCRIPT,
    LIVE_SCRIPT,
    ROWS_SCRIPT,
    SCHEME_SCRIPT,
    BEACON_SCRIPT,
    VENDORS_SCRIPT,
    TOOLS_SCRIPT,
    PAGE_SCRIPT,
    LIST_SCRIPT,
    POINTER_SCRIPT,
  }))
    assert.ok(!text.includes(mark), name)
  // the harness sees a listener on the page, and one on an element
  assert.deepEqual(
    listenersOnPage(BASE_SCRIPT + ';document.addEventListener("x",()=>{})')
      .onPage,
    ['document x'],
  )
  assert.deepEqual(listenersOnPage(EMAIL_SCRIPT).onPage.length, 4)
  // and finds none in the three scripts a swap runs again, while they do wire elements
  for (const [name, text] of Object.entries({
    BASE_SCRIPT,
    OPEN_SCRIPT,
    STATES_SCRIPT,
    all: BASE_SCRIPT + OPEN_SCRIPT + ';' + STATES_SCRIPT,
  })) {
    const r = listenersOnPage(text)
    assert.deepEqual(r.onPage, [], name)
    if (name !== 'OPEN_SCRIPT') assert.ok(r.onElements > 0, name)
  }
})

test('the keys script puts its four listeners (click, toggle, pointermove, keydown) on document, once, even when document.addEventListener is hidden: a swap runs the page text again, and one from a page with a hidden address hides it', () => {
  const add = EventTarget.prototype.addEventListener
  const on: string[] = []
  EventTarget.prototype.addEventListener = function (type, ...rest) {
    on.push(type)
    return add.call(this, type, ...(rest as [never]))
  }
  try {
    const doc = new EventTarget()
    const run = () => new Function('document', KEYS_SCRIPT)(doc)
    // what the navigation script does for a swap from a page with a hidden address
    ;(doc as unknown as { addEventListener: () => void }).addEventListener =
      () => {}
    run()
    run()
    assert.deepEqual(on, ['click', 'toggle', 'pointermove', 'keydown'])
    assert.ok(!KEYS_SCRIPT.includes('fetch('))
  } finally {
    EventTarget.prototype.addEventListener = add
  }
})

test('the pictures script puts its listeners on document, once, even when document.addEventListener is hidden, and looks again at the pictures of a page swapped in', () => {
  const add = EventTarget.prototype.addEventListener
  const on: string[] = []
  EventTarget.prototype.addEventListener = function (type, ...rest) {
    on.push(type)
    return add.call(this, type, ...(rest as [never]))
  }
  try {
    let looked = 0
    const doc = Object.assign(new EventTarget(), {
      addEventListener: () => {},
      querySelectorAll: () => (looked++, []),
    })
    const run = () =>
      new Function('document', 'window', PICTURES_SCRIPT)(doc, {
        innerHeight: 800,
      })
    run()
    run()
    assert.deepEqual(on, [
      'load',
      'scroll',
      'click',
      'pointerover',
      'pointerdown',
      'focusin',
    ])
    assert.equal(looked, 2)
  } finally {
    EventTarget.prototype.addEventListener = add
  }
})

test('the hover script puts its listeners on document, once, even when document.addEventListener is hidden, as the keys script does', () => {
  const add = EventTarget.prototype.addEventListener
  const on: string[] = []
  EventTarget.prototype.addEventListener = function (type, ...rest) {
    on.push(type)
    return add.call(this, type, ...(rest as [never]))
  }
  try {
    const doc = new EventTarget()
    ;(doc as unknown as { addEventListener: () => void }).addEventListener =
      () => {}
    const run = () => new Function('document', HOVER_SCRIPT)(doc)
    run()
    run()
    assert.deepEqual(on, [
      'pointerover',
      'pointermove',
      'pointerout',
      'pointerdown',
      'click',
      'keydown',
      'keydown',
      'focusin',
      'focusout',
    ])
  } finally {
    EventTarget.prototype.addEventListener = add
  }
})

test('the reading script puts its listeners on window, once: a swap runs the page text again, which only marks the page', () => {
  const on: string[] = []
  const add = EventTarget.prototype.addEventListener
  EventTarget.prototype.addEventListener = function (type) {
    on.push(type)
  }
  try {
    let frames = 0
    const doc = {}
    const run = () =>
      new Function('document', 'window', 'requestAnimationFrame', READ_SCRIPT)(
        doc,
        {},
        () => ++frames,
      )
    run()
    run()
    assert.deepEqual(on, ['scroll', 'resize', 'hashchange', 'load'])
    // one frame is asked for at a time
    assert.equal(frames, 1)
  } finally {
    EventTarget.prototype.addEventListener = add
  }
})

test('gpuRefusalMin.ts is current, and only that copy of the GPU host holds the reasons', () => {
  assert.equal(
    readFileSync(
      new URL(
        '../../packages/core/src/measure/gpuRefusalMin.ts',
        import.meta.url,
      ),
      'utf8',
    ),
    renderGpuRefusals(),
  )
  assert.match(renderGpuRefusals(), /gpuRefused/)
  assert.doesNotMatch(renderGpuHost(), /gpuRefused|"covered"/)
})

test('probeMin.ts is current', () => {
  assert.equal(
    readFileSync(
      new URL('../../packages/core/src/measure/probeMin.ts', import.meta.url),
      'utf8',
    ),
    renderProbe(),
    'run `npm run gen:scripts`',
  )
})

test('PROBE_SCRIPT is one function expression', () =>
  assert.equal(typeof new Function(`return (${PROBE_SCRIPT})`)(), 'function'))

test('mount.js is up to date, self-contained, parses no markup', async t => {
  const text = readFileSync(
    new URL('../../packages/surface/src/mount.js', import.meta.url),
    'utf8',
  )
  assert.equal(text, await renderMount(), 'run `npm run gen:scripts`')
  const bytes = Buffer.byteLength(text)
  t.diagnostic(`mount.js: ${bytes} bytes`)
  assert.doesNotMatch(text, /\bimport\s*[\s{("'*]/)
  assert.match(text, /export\s*\{[^}]*\bmountSurface\s*\}/)
  assert.match(text, /scrollIntoView/) // the states script is in the bundle
  assert.doesNotMatch(
    text,
    /innerHTML|outerHTML|insertAdjacentHTML|DOMParser|createContextualFragment|document\.write|setHTMLUnsafe/,
  )
})

test('frameSource.ts is up to date, one self-contained document, parses no markup', async t => {
  assert.equal(
    readFileSync(
      new URL('../../packages/surface/src/frameSource.ts', import.meta.url),
      'utf8',
    ),
    await renderFrame(),
    'run `npm run gen:scripts`',
  )
  const { FRAME_SOURCE } =
    await import('../../packages/surface/src/frameSource.ts')
  const bytes = Buffer.byteLength(FRAME_SOURCE)
  t.diagnostic(`FRAME_SOURCE: ${bytes} bytes`)
  // frameHost.ts writes the action tool's name by hand: it must be mcpApps.ts's
  const { MCP_APPS_ACTION_TOOL } =
    await import('../../packages/surface/src/mcpApps.ts')
  assert.ok(FRAME_SOURCE.includes(`"${MCP_APPS_ACTION_TOOL}"`))
  assert.match(FRAME_SOURCE, /^<!doctype html><meta charset=utf-8><title>/)
  // one inline module, no other script, nothing fetched
  assert.equal(FRAME_SOURCE.match(/<script/gi)?.length, 1)
  assert.equal(FRAME_SOURCE.match(/<\/script/gi)?.length, 1)
  assert.match(FRAME_SOURCE, /<script type=module>[^]*<\/script>$/)
  const js = FRAME_SOURCE.slice(
    FRAME_SOURCE.indexOf('>', FRAME_SOURCE.indexOf('<script')) + 1,
    -'</script>'.length,
  )
  assert.doesNotMatch(js, /\bimport\s*[\s{("'*]|\bexport\b|\bsrc=/)
  assert.match(js, /scrollIntoView/) // the states script is in the bundle
  assert.doesNotMatch(
    js,
    /innerHTML|outerHTML|insertAdjacentHTML|DOMParser|createContextualFragment|document\.write|setHTMLUnsafe/,
  )
  assert.doesNotMatch(js, /ui\/open-link|clientInfo/)
})

test('the script that makes page tools of a surface is generated and under its ceiling', async t => {
  const text = readFileSync(
    new URL('../../packages/surface/src/pageTools.js', import.meta.url),
    'utf8',
  )
  assert.equal(text, renderPageTools(), 'run `npm run gen:scripts`')
  // the first line says where the file comes from; the page is not sent it
  const sent = byteLength(text.slice(text.indexOf('\n') + 1))
  t.diagnostic(`surface-tools.js: ${sent} bytes`)
  assert.ok(sent <= BUDGETS.surfaceTools)
  assert.equal(BUDGETS.surfaceTools, 4_000)
})

test('the module of a surface in a page is generated, self-contained and under its ceiling', async t => {
  const text = readFileSync(
    new URL('../../packages/surface/src/page.js', import.meta.url),
    'utf8',
  )
  assert.equal(text, await renderPage(), 'run `npm run gen:scripts`')
  t.diagnostic(`page.js: ${byteLength(text)} bytes`)
  assert.ok(byteLength(text) <= BUDGETS.surface)
  assert.doesNotMatch(text, /\bimport\s*[\s{("'*]/)
  assert.match(text, /export\s*\{[^}]*\bas default\s*\}/)
})

test('a surface refuses each trigger whose code its scripts go without', () => {
  const problems = (on: object[]) => {
    const c = compileSurface(
      surfaceDoc(
        n('holder', 'column', {
          state: [{ name: 'pick', values: ['a', 'b'], initial: 'a' }],
          children: [n('x', 'button', { props: { label: 'Go' }, on } as never)],
        }),
      ),
      { registry: surfaceRegistry(), profile: PROFILE },
    )
    return c.ok ? [] : c.problems
  }
  assert.deepEqual(
    problems([{ on: 'click', do: { set: 'pick', to: 'b' } }]),
    [],
  )
  for (const { triggers, code } of SURFACE_WITHOUT)
    for (const t of triggers)
      assert.ok(
        problems([t]).some(
          p =>
            p.rule === 'surface.trigger' &&
            p.path === (t.on === 'click' ? 'on.0.do.value' : 'on.0.on'),
        ),
        `a surface takes ${JSON.stringify(t)}, but its scripts go without \`${code}\`: take that part out of SURFACE_WITHOUT`,
      )
})

test('the scripts of a surface go without the code of those triggers, and a page keeps it', () => {
  const file = (name: string) =>
    readFileSync(
      new URL(`../../packages/surface/src/${name}`, import.meta.url),
      'utf8',
    )
  const parts = [/mouseenter/, /IntersectionObserver/, /-view\$/]
  for (const name of ['mount.js', 'page.js', 'frameSource.ts'])
    for (const part of parts) assert.doesNotMatch(file(name), part, name)
  for (const part of [...parts, /data-v-/]) assert.match(STATES_SCRIPT, part)
})
