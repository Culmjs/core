import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { transformSync } from 'esbuild'
import { runInNewContext } from 'node:vm'
import { shareScriptKeys } from '../share-script-keys.ts'
import {
  render,
  renderAgentSource,
  plainAgentCode,
  renderProbe,
  renderGpuWorker,
  renderMount,
  renderFrame,
} from '../gen-scripts.ts'
import { renderWasmModule } from '../gen-gpu-wasm.ts'
import { WASM_LIMITS } from '../../packages/core/src/registry/gpu.ts'
import { BUDGETS, byteLength } from '../../packages/core/src/compile/budgets.ts'
import { PROBE_SCRIPT } from '../../packages/core/src/measure/probeMin.ts'
import {
  RIPPLE_WASM_BASE64,
  RIPPLE_WASM_SHA256,
} from '../../packages/core/src/registry/rippleModule.ts'
import {
  BASE_SCRIPT,
  GPU_LOADER_SCRIPT,
  GPU_HOST_SCRIPT,
  EMAIL_SCRIPT,
  OPEN_SCRIPT,
  STATES_SCRIPT,
  TIMELINE_SCRIPT,
  PLAYBACK_TIMELINE_SCRIPT,
  LIVE_SCRIPT,
  LIVE_INTEGRITY,
  NAV_SCRIPT,
  NAV_INTEGRITY,
  ISLANDS_SCRIPT,
  ISLANDS_INTEGRITY,
  BEACON_SCRIPT,
  VENDORS_SCRIPT,
  SCHEME_SCRIPT,
  TOOLS_SCRIPT,
  POINTER_SCRIPT,
  FRAME_SCRIPT,
  INLINE_HASHES,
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
  const src = renderAgentSource()
  assert.ok(
    Buffer.byteLength(JSON.parse(src.slice(src.indexOf('= ') + 2))) <=
      Buffer.byteLength(shared),
  )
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

test('each script is within its ceiling, all appendices included', () => {
  const base = BASE_SCRIPT + OPEN_SCRIPT + EMAIL_SCRIPT
  assert.ok(byteLength(base) <= 10_000)
  assert.ok(byteLength(STATES_SCRIPT) <= 6_193)
  assert.ok(byteLength(TIMELINE_SCRIPT) <= 8_192)
  assert.ok(byteLength(`${base};${STATES_SCRIPT};${TIMELINE_SCRIPT}`) <= 21_097)
  assert.ok(byteLength(GPU_HOST_SCRIPT) <= BUDGETS.gpuHostScript)
  assert.ok(byteLength(BEACON_SCRIPT) <= BUDGETS.beaconScript)
  assert.ok(byteLength(VENDORS_SCRIPT) <= BUDGETS.vendorsScript)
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

test('all 48 joined inline selections authorize exactly the executable bytes they deliver', () => {
  const hash = (s: string) =>
    `sha256-${createHash('sha256').update(s).digest('base64')}`
  for (const open of ['', OPEN_SCRIPT])
    for (const email of ['', EMAIL_SCRIPT])
      for (const states of [false, true])
        for (const timeline of ['', TIMELINE_SCRIPT, PLAYBACK_TIMELINE_SCRIPT])
          for (const gpu of [false, true]) {
            const scripts: PageScript[] = [
              { name: 'base', code: BASE_SCRIPT + open + email },
            ]
            if (states) scripts.push({ name: 'states', code: STATES_SCRIPT })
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

test('the shipped scripts use no syntax newer than ES2017 and make no request and touch no storage', () => {
  for (const s of [
    BASE_SCRIPT,
    OPEN_SCRIPT,
    EMAIL_SCRIPT,
    STATES_SCRIPT,
    TIMELINE_SCRIPT,
    PLAYBACK_TIMELINE_SCRIPT,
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

test('the live script is a file of its own: ES2017, no markup writes, its hash is no inline hash', () => {
  const out = (target: string) =>
    transformSync(LIVE_SCRIPT, { target, minify: false }).code
  assert.equal(out('es2017'), out('esnext'))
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
  assert.equal(INLINE_HASHES.length, 48)
  assert.ok(!INLINE_HASHES.includes(LIVE_INTEGRITY))
})

test('the nav script is a file of its own: ES2017, no markup writes, its hash is no inline hash', () => {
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
  assert.equal(INLINE_HASHES.length, 48)
  assert.ok(!INLINE_HASHES.includes(NAV_INTEGRITY))
  // the start of the email script is what the nav script looks for in a page's text
  assert.ok(EMAIL_SCRIPT.includes('["pointerdown","focusin"'))
  assert.ok(NAV_SCRIPT.includes('["pointerdown","focusin"'))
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
  assert.equal(INLINE_HASHES.length, 48)
  assert.ok(!INLINE_HASHES.includes(ISLANDS_INTEGRITY))
  assert.ok(!ISLANDS_SCRIPT.includes('["pointerdown","focusin"'))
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
  assert.ok(
    !INLINE_HASHES.includes(
      `sha256-${createHash('sha256').update(FRAME_SCRIPT).digest('base64')}`,
    ),
  )
})

test('the premises of the nav script hold: no other shipped script has the email marker, and base, open and states put nothing on document or window', () => {
  const mark = '["pointerdown","focusin"'
  assert.ok(EMAIL_SCRIPT.includes(mark))
  for (const [name, text] of Object.entries({
    BASE_SCRIPT,
    OPEN_SCRIPT,
    STATES_SCRIPT,
    TIMELINE_SCRIPT,
    PLAYBACK_TIMELINE_SCRIPT,
    GPU_LOADER_SCRIPT,
    LIVE_SCRIPT,
    SCHEME_SCRIPT,
    BEACON_SCRIPT,
    VENDORS_SCRIPT,
    TOOLS_SCRIPT,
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

test('mount.js is up to date, self-contained, parses no markup and is at most 11,843 bytes', t => {
  const text = readFileSync(
    new URL('../../packages/surface/src/mount.js', import.meta.url),
    'utf8',
  )
  assert.equal(text, renderMount(), 'run `npm run gen:scripts`')
  const bytes = Buffer.byteLength(text)
  t.diagnostic(`mount.js: ${bytes} bytes`)
  // 0.0.1-beta.9: 10,000 to 10,665 (R03) then to 11,704 (audit fixes S4, S5, S21, B17, B27): prototype-safe form calls, patch.fonts CSSFontFaceRule & src URL validation before outer adoption, file: goTo guard, visible/enabled tablist stop + Shift + Escape targeting, and focusout containment; then to 11,819 (owner ruling 2026-12-14): the selected tab of a hidden tab list keeps the stop, and a hidden stop at load hands it to a visible tab; then to 11,843 (0.0.1-beta.10): a submit trigger that changes a state lets a form with an address post
  assert.ok(bytes <= 11_843, `${bytes} bytes`)
  assert.doesNotMatch(text, /\bimport\s*[\s{("'*]/)
  assert.match(text, /export\s*\{[^}]*\bmountSurface\s*\}/)
  assert.match(text, /scrollIntoView/) // the states script is in the bundle
  assert.doesNotMatch(
    text,
    /innerHTML|outerHTML|insertAdjacentHTML|DOMParser|createContextualFragment|document\.write|setHTMLUnsafe/,
  )
})

test('frameSource.ts is up to date, one self-contained document, parses no markup and is at most 13,124 bytes', async t => {
  assert.equal(
    readFileSync(
      new URL('../../packages/surface/src/frameSource.ts', import.meta.url),
      'utf8',
    ),
    renderFrame(),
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
  // 0.0.1-beta.9: 11,200 to 11,942 (R03) then to 12,985 (audit fixes S4, S5, S21, B17, B27): carries the hardened mountSurface and statesHost bundle; then to 13,100 (owner ruling 2026-12-14): the states script's hidden-tab-list stop fix; then to 13,124 (0.0.1-beta.10): the states script lets a posting form post
  assert.ok(bytes <= 13_124, `${bytes} bytes`)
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
