// The frame document as an MCP Apps view, driven by ext-apps' own host class (`AppBridge`, 2.0.4) in Chrome.
//
// The frames are those apps.mdx (2026-01-26, ext-apps 87bcdc8) sets for a web host: l.472 "If the Host is a web page, it MUST wrap the
// View and communicate with it through an intermediate Sandbox proxy", on another origin (l.474), with `allow-scripts allow-same-origin`
// (l.475). l.475 governs the proxy frame; the spec names no flags for the view's own frame (l.1253 lets the host override them, l.1698
// says only "sandboxed iframes with restricted permissions"), so the view's frame gets the same two flags, the only set the spec states
// and a subset of the reference host's (examples/basic-host/src/sandbox.ts l.46 adds `allow-forms`).
// Known limit: without `allow-forms` Chrome fires no `submit`, so a form submit never reaches the host. A host must grant `allow-forms`
// to the view frame for form submits to reach the product, and to the proxy frame too, since a nested frame keeps every restriction of
// the frame around it (the reference host grants it to both: implementation.ts l.171, sandbox.ts l.46). The submit tests below pass it
// to both frames (to the view as the l.1253 override) and pin the limit under the two l.475 flags alone.
// The proxy loads the HTML the host sent from its own origin, under a policy built from the resource's `_meta.ui.csp` (l.478-483).
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { buildSync } from 'esbuild'
import { LATEST_PROTOCOL_VERSION } from '@modelcontextprotocol/ext-apps/app-bridge'
import type { SurfaceOp } from '@culmjs/core'
import {
  heldForm,
  HOSTILE_PATCHES,
  make,
  readStream,
} from '../__tests__/kit.ts'
import {
  MCP_APPS_ACTION_TOOL,
  mcpAppsActionTool,
  mcpAppsResource,
} from '../src/mcpApps.ts'
import {
  openBrowser,
  type Browser,
  type Page,
} from '../../tools/src/measure/browser.ts'

const HOST = 'https://host.culm.invalid'
const SANDBOX = 'https://sandbox.culm-sandbox.invalid'
const PRODUCT = 'https://product.culm.invalid'
const FLAGS = 'allow-scripts allow-same-origin' // apps.mdx l.475
const FORMS = FLAGS + ' allow-forms' // the reference host's proxy and view frames (implementation.ts l.171, sandbox.ts l.46)

const resource = mcpAppsResource({ origin: PRODUCT })
let served = resource

// the SDK's host side, bundled for the page (test only; never shipped)
const bridgeJs = buildSync({
  stdin: {
    contents:
      "export { AppBridge, PostMessageTransport } from '@modelcontextprotocol/ext-apps/app-bridge'",
    resolveDir: fileURLToPath(new URL('..', import.meta.url)),
    loader: 'js',
  },
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  minify: true,
  write: false,
}).outputFiles[0]!.text

// every message the proxy relays from the view is kept in `seen`; `calls` are the tools/call the bridge answered
const HOST_JS = `import { AppBridge, PostMessageTransport } from '/bridge.js'
const res = await (await fetch('/res.json')).json()
Object.assign(window, { seen: [], calls: [], links: [], sizes: [], errors: [], next: undefined })
const f = document.createElement('iframe')
// \`?sandbox=\` sets both frames' flags; the view's through sandbox-resource-ready (l.1253)
const sandbox = new URLSearchParams(location.search).get('sandbox') ?? undefined
f.setAttribute('sandbox', sandbox ?? ${JSON.stringify(FLAGS)})
f.src = ${JSON.stringify(SANDBOX + '/proxy')}
document.body.append(f)
window.proxy = f
addEventListener('message', e => { if (e.source === f.contentWindow && !e.data.test) seen.push(e.data) })
const bridge = new AppBridge(null, { name: 'test-host', version: '1' }, { openLinks: {}, serverTools: {} })
bridge.onerror = e => errors.push(String(e))
bridge.oncalltool = async p => (calls.push(p), { content: [], ...(next && { structuredContent: next }) })
bridge.onopenlink = async p => (links.push(p), {})
bridge.onsizechange = p => sizes.push(p)
bridge.onsandboxready = () => bridge.sendSandboxResourceReady({ html: res.text, csp: res._meta.ui.csp, sandbox })
window.initialized = new Promise(r => (bridge.oninitialized = r))
window.bridge = bridge
await bridge.connect(new PostMessageTransport(f.contentWindow, f.contentWindow))`

// the sandbox proxy: relays JSON-RPC both ways; a message with \`test\` reads or clicks the view's shadow root (same origin) for the test
const PROXY = `<!doctype html><meta charset=utf-8><title>proxy</title><body><script>
const inner = document.createElement('iframe')
inner.setAttribute('sandbox', ${JSON.stringify(FLAGS)})
document.body.append(inner)
const root = () => inner.contentDocument.querySelector('body > div').shadowRoot
addEventListener('message', e => {
  const m = e.data
  if (e.source === parent) {
    if (m.test === 'probe') {
      const r = root()
      parent.postMessage({ test: m.test, ids: [...r.querySelectorAll('[data-id]')].map(x => x.dataset.id),
        moving: r.getAnimations().map(a => a.effect.target.dataset.id + ' ' + a.effect.getKeyframes()[0].translate),
        scripts: r.querySelectorAll('script').length, onclick: r.querySelectorAll('[onclick]').length, nodes: r.childNodes.length }, '*')
    } else if (m.test === 'click') {
      root().querySelector(m.selector).click()
      parent.postMessage({ test: m.test }, '*')
    } else if (m.test === 'alert') {
      parent.postMessage({ test: m.test, text: root().querySelector('[role=alert]')?.textContent ?? '' }, '*')
    } else if (m.test === 'fill') {
      root().querySelector(m.selector).value = m.value
      parent.postMessage({ test: m.test }, '*')
    } else if (m.test === 'layout') {
      // what a host does with size-changed: the frame takes the reported height; \`box\` stands in for the content's height
      const d = inner.contentDocument
      if (m.frame) inner.style.height = m.frame + 'px'
      if (m.box) d.body.querySelector('div').style.height = m.box + 'px'
      parent.postMessage({ test: m.test, margin: inner.contentWindow.getComputedStyle(d.body).margin }, '*')
    } else if (m.test === 'frames') {
      // two animation frames of the view, then answer
      const w = inner.contentWindow
      w.requestAnimationFrame(() => w.requestAnimationFrame(() => parent.postMessage({ test: m.test }, '*')))
    } else if (m.method === 'ui/notifications/sandbox-resource-ready') {
      if (typeof m.params.sandbox === 'string') inner.setAttribute('sandbox', m.params.sandbox)
      inner.src = '/view?' + new URLSearchParams({ html: m.params.html, csp: JSON.stringify(m.params.csp ?? {}) })
    } else inner.contentWindow.postMessage(m, '*')
  } else if (e.source === inner.contentWindow) parent.postMessage(m, '*')
})
parent.postMessage({ jsonrpc: '2.0', method: 'ui/notifications/sandbox-proxy-ready', params: {} }, '*')
</script>`

/** The policy l.278-283 and l.478-483 ask of the proxy for the view: the restrictive default, widened by `resourceDomains` only. */
const viewPolicy = (csp: { resourceDomains?: string[] }) => {
  const r = (csp.resourceDomains ?? []).join(' ')
  return `default-src 'none'; script-src 'self' 'unsafe-inline' ${r}; style-src 'self' 'unsafe-inline' ${r}; img-src 'self' data: ${r}; font-src 'self' ${r}; media-src 'self' data: ${r}; connect-src 'none'; frame-src 'none'; base-uri 'self'; object-src 'none'`
}

/** A host that allows only the frame's own module script, by hash, and no inline style: the frame's text, read at run time. */
const hashOnlyPolicy = (html: string) => {
  const js = html.slice(
    html.indexOf('>', html.indexOf('<script')) + 1,
    -'</script>'.length,
  )
  return viewPolicy({}).replace(
    /script-src [^;]*; style-src [^;]*;/,
    `script-src 'sha256-${createHash('sha256').update(js).digest('base64')}'; style-src 'self'; report-uri ${SANDBOX}/violation;`,
  )
}
let hashOnly = false
const violations: string[] = [] // the view's policy reports each blocked inline style here

let browser: Browser
let page: Page
before(async () => {
  const o = await openBrowser()
  assert.ok(o.ok, o.ok ? '' : JSON.stringify(o.problems))
  browser = o.browser
  page = await browser.newPage()
  await page.answer(async url => {
    const u = new URL(url)
    const at = u.origin + u.pathname
    if (at === HOST + '/host')
      return {
        type: 'text/html',
        body: '<!doctype html><meta charset=utf-8><title>host</title><body><script type=module src=/host.js></script>',
      }
    if (at === HOST + '/host.js')
      return { type: 'text/javascript', body: HOST_JS }
    if (at === HOST + '/bridge.js')
      return { type: 'text/javascript', body: bridgeJs }
    if (at === HOST + '/res.json')
      return { type: 'application/json', body: JSON.stringify(served) }
    if (at === SANDBOX + '/violation') {
      violations.push(url)
      return { status: 204, type: 'text/plain', body: '' }
    }
    if (at === SANDBOX + '/proxy') return { type: 'text/html', body: PROXY }
    if (at === SANDBOX + '/view')
      return {
        type: 'text/html',
        body: u.searchParams.get('html')!,
        policy: hashOnly
          ? hashOnlyPolicy(u.searchParams.get('html')!)
          : viewPolicy(JSON.parse(u.searchParams.get('csp')!)),
      }
    return undefined
  })
})
after(async () => {
  await browser?.close()
})

type Seen = { id?: unknown; method?: string; params?: Record<string, unknown> }

const open = async (sandbox?: string) => {
  const r = await page.goto(
    `${HOST}/host${sandbox ? '?' + new URLSearchParams({ sandbox }) : ''}`,
    15_000,
  )
  assert.ok(r.ok, r.problem)
  // the host module awaits its fetch, so it may still be running at load
  const done = await page.evaluate<boolean>(
    `new Promise(r => { setTimeout(() => r(false), 5000); const go = () => window.initialized ? initialized.then(() => r(true)) : setTimeout(go, 10); go() })`,
  )
  assert.ok(
    done,
    `no handshake: ${JSON.stringify({ errors: page.errors, blocked: page.blocked })}`,
  )
}
const ask = <T>(m: object) =>
  page.evaluate<T>(`new Promise((done, fail) => {
    // the proxy throws without answering when the view or the selector is missing
    setTimeout(() => fail(new Error('the proxy did not answer ' + ${JSON.stringify(JSON.stringify(m))})), 3000)
    addEventListener('message', function on(e) { if (e.data.test) removeEventListener('message', on), done(e.data) })
    proxy.contentWindow.postMessage(${JSON.stringify(m)}, '*')
  })`)
const probe = () =>
  ask<{
    ids: string[]
    moving: string[]
    scripts: number
    onclick: number
    nodes: number
  }>({
    test: 'probe',
  })
const until = async (expr: string, what: string) => {
  for (let i = 0; i < 100; i++) {
    if (await page.evaluate<boolean>(expr)) return
    await new Promise(r => setTimeout(r, 20))
  }
  assert.fail(`${what}: ${JSON.stringify(await page.evaluate('seen'))}`)
}
const seen = () => page.evaluate<Seen[]>('seen')
/** Waits until the view's shadow root holds `id`. */
const drawn = async (id: string) => {
  for (let i = 0; i < 100; i++) {
    if ((await probe().catch(() => ({ ids: [] as string[] }))).ids.includes(id))
      return
    await new Promise(r => setTimeout(r, 20))
  }
  assert.fail(
    `${id} never drawn: ${JSON.stringify(await page.evaluate('seen'))}`,
  )
}

/** A surface with a press button `go` (action `save`) and a text holding an absolute link. */
function snapshot(s = make()) {
  const c = s.apply([
    {
      op: 'add',
      tree: { page: 'home' },
      parent: 'homeroot',
      index: 0,
      node: {
        id: 'go',
        kind: 'button',
        props: { label: 'Go' },
        action: { name: 'save', description: 'Save it' },
      },
    },
    {
      op: 'add',
      tree: { page: 'home' },
      parent: 'homeroot',
      index: 1,
      node: {
        id: 'lk',
        kind: 'text',
        props: {
          runs: [{ text: 'next', link: { url: 'https://example.com/' } }],
        },
      },
    },
  ] as SurfaceOp[])
  assert.ok(c.ok, JSON.stringify(c))
  return s.snapshot()
}

test('the action tool is app-only and the resource lets the product origin load', () => {
  assert.deepEqual(mcpAppsActionTool()._meta.ui.visibility, ['app'])
  assert.equal(mcpAppsActionTool().name, MCP_APPS_ACTION_TOOL)
  const r = mcpAppsResource({ origin: 'https://p.example' })
  assert.deepEqual(r._meta.ui.csp.resourceDomains, ['https://p.example'])
  assert.equal(r.mimeType, 'text/html;profile=mcp-app')
  assert.match(r.uri, /^ui:\/\//)
  assert.match(r.text, /^<!doctype html>/i)
})

test('AppBridge completes the handshake, receives appInfo and draws a tool result', async () => {
  await open()
  const info = await page.evaluate<{
    app: { name: string; version: string }
    caps: object
  }>(`({ app: bridge.getAppVersion(), caps: bridge.getAppCapabilities() })`)
  assert.equal(typeof info.app.name, 'string')
  assert.equal(typeof info.app.version, 'string')
  assert.deepEqual(info.caps, {})
  const init = (await seen()).find(m => m.method === 'ui/initialize')!
  assert.deepEqual(init.params!.appInfo, info.app)
  assert.equal(init.params!.protocolVersion, LATEST_PROTOCOL_VERSION)
  assert.ok(!('clientInfo' in init.params!))
  await page.evaluate(
    `bridge.sendToolResult({ content: [], structuredContent: ${JSON.stringify(snapshot())} })`,
  )
  await drawn('lk')
  await until(
    `seen.some(m => m.method === 'ui/notifications/size-changed')`,
    'no size-changed',
  )
  // a height of 0, before anything is drawn, would close the frame
  assert.ok(
    await page.evaluate(`sizes.length > 0 && sizes.every(s => s.height > 0)`),
  )
  assert.deepEqual(
    (await probe()).ids.filter(i => i === 'go' || i === 'lk'),
    ['go', 'lk'],
  )
  assert.deepEqual(await page.evaluate('errors'), [])
})

test('a frame whose content shrinks from 600 to 200 px reports a height of at most 216 px, and its body has no margin', async () => {
  await open()
  await page.evaluate(
    `bridge.sendToolResult({ content: [], structuredContent: ${JSON.stringify(snapshot())} })`,
  )
  await drawn('lk')
  const reported = () =>
    page.evaluate<number>(
      'seen.findLast(m => m.method === "ui/notifications/size-changed").params.height',
    )
  const size = async (box: number) => {
    const { margin } = await ask<{ margin: string }>({ test: 'layout', box })
    await ask({ test: 'frames' })
    return { margin, height: await reported() }
  }
  const tall = await size(600)
  assert.equal(tall.margin, '0px')
  assert.ok(tall.height >= 600 && tall.height <= 616, `${tall.height}`)
  // the host sizes the frame to the reported height, so a smaller content shows only if the frame measures its body
  await ask({ test: 'layout', frame: tall.height })
  const short = await size(200)
  assert.ok(short.height >= 200 && short.height <= 216, `${short.height}`)
})

test("the frame keeps margin 0 under a script-hash, style-src 'self' host", async () => {
  hashOnly = true
  try {
    await open()
    await page.evaluate(
      `bridge.sendToolResult({ content: [], structuredContent: ${JSON.stringify(snapshot())} })`,
    )
    await drawn('lk')
    await ask({ test: 'frames' }) // a report is sent after the violation
    assert.deepEqual(violations, [])
    assert.equal(
      (await ask<{ margin: string }>({ test: 'layout' })).margin,
      '0px',
    )
  } finally {
    hashOnly = false
  }
})

test('a press and a link leave as the one action tool, never as their own name or ui/open-link; the tool result draws', async () => {
  await open()
  const s = make()
  await page.evaluate(
    `bridge.sendToolResult({ content: [], structuredContent: ${JSON.stringify(snapshot(s))} })`,
  )
  await drawn('go')
  // the press's result carries the next patch, which the view draws
  const more = s.apply([
    {
      op: 'add',
      tree: { page: 'home' },
      parent: 'homeroot',
      index: 0,
      node: { id: 'saved', kind: 'text', props: { runs: [{ text: 'Saved' }] } },
    },
  ] as SurfaceOp[])
  assert.ok(more.ok, JSON.stringify(more))
  await page.evaluate(`next = ${JSON.stringify(more.patch)}`)
  await ask({ test: 'click', selector: '[data-id="go"]' })
  // drawn before the link is pressed, so what the link says it was made on is the same each time
  await drawn('saved')
  await ask({ test: 'click', selector: 'a[href]' })
  await until(`calls.length === 2`, 'two tools/call expected')
  const calls =
    await page.evaluate<
      { name: string; arguments: { event: Record<string, unknown> } }[]
    >('calls')
  assert.deepEqual(
    calls.map(c => c.name),
    [MCP_APPS_ACTION_TOOL, MCP_APPS_ACTION_TOOL],
  )
  assert.equal(calls[0]!.arguments.event.kind, 'press')
  assert.equal(calls[0]!.arguments.event.action, 'save')
  assert.deepEqual(calls[1]!.arguments.event, {
    kind: 'goTo',
    href: 'https://example.com/',
    id: calls[1]!.arguments.event.id,
    surface: more.patch.surface,
    v: more.patch.v,
    revision: more.patch.revision,
  })
  const out = await seen()
  assert.ok(!out.some(m => m.method === 'ui/open-link'))
  assert.ok(
    !out.some(m => m.method === 'tools/call' && m.params!.name === 'save'),
  )
  assert.deepEqual(await page.evaluate('links'), [])
})

test('a patch holding an onclick attribute or a script element is not applied', async () => {
  await open()
  const bad = HOSTILE_PATCHES.filter(
    h => h.name === 'tag script' || h.name === 'attribute onclick',
  )
  assert.equal(bad.length, 2)
  const s = make()
  // through tool-result notifications, then as the result of the view's own tools/call
  for (const h of bad)
    await page.evaluate(
      `bridge.sendToolResult({ content: [], structuredContent: ${JSON.stringify(h.patch)} })`,
    )
  await page.evaluate(
    `bridge.sendToolResult({ content: [], structuredContent: ${JSON.stringify(snapshot(s))} })`,
  )
  await drawn('go')
  for (const [i, h] of bad.entries()) {
    await page.evaluate(`next = ${JSON.stringify(h.patch)}`)
    await ask({ test: 'click', selector: '[data-id="go"]' })
    await until(`calls.length === ${i + 1}`, 'tools/call expected')
  }
  const r = await probe()
  assert.equal(r.scripts, 0)
  assert.equal(r.onclick, 0)
  assert.ok(r.ids.includes('go'))
  // the view goes on: a good patch after them is drawn
  const c = s.apply([
    {
      op: 'add',
      parent: 'homeroot',
      index: 0,
      node: { id: 'after', kind: 'text', props: { runs: [{ text: 'Hi' }] } },
    },
  ])
  assert.ok(c.ok)
  await page.evaluate(
    `bridge.sendToolResult({ content: [], structuredContent: ${JSON.stringify(c.patch)} })`,
  )
  await drawn('after')
})

test('the view answers ping and teardown, and teardown empties it', async () => {
  await open()
  await page.evaluate(
    `bridge.sendToolResult({ content: [], structuredContent: ${JSON.stringify(snapshot())} })`,
  )
  await drawn('go')
  assert.deepEqual(
    await page.evaluate(`bridge.request({ method: 'ping' })`),
    {},
  )
  assert.deepEqual(
    await page.evaluate(`bridge.teardownResource({ reason: 'test' })`),
    {},
  )
  assert.equal((await probe()).nodes, 0)
})

test('a host request the view does not know gets a JSON-RPC error, not an empty result', async () => {
  await open()
  await page.evaluate(
    `proxy.contentWindow.postMessage({ jsonrpc: '2.0', id: 'x1', method: 'resources/list', params: {} }, '*')`,
  )
  await until(`seen.some(m => m.id === 'x1')`, 'no answer')
  const answer = (await seen()).find(m => m.id === 'x1') as {
    error?: { code: number }
    result?: unknown
  }
  assert.equal(answer.error?.code, -32601)
  assert.equal(answer.result, undefined)
})

/** The contact form of `streams/refused.jsonl` (its first three lines, as in cuj10.spec.ts), plus a number field `fcount`. */
function contactForm() {
  const s = make()
  const stream = s.stream()
  for (const l of readStream('refused').slice(0, 3)) stream.write(l + '\n')
  const c = s.apply([
    {
      op: 'add',
      tree: { page: 'home' },
      parent: 'f',
      index: 3,
      node: {
        id: 'fcount',
        kind: 'field',
        props: {
          key: 'count',

          label: 'How many',
          input: 'number',
        },
      },
    },
  ] as SurfaceOp[])
  assert.ok(c.ok, JSON.stringify(c))
  return s.snapshot()
}
const fillAndSend = async () => {
  await page.evaluate(
    `bridge.sendToolResult({ content: [], structuredContent: ${JSON.stringify(contactForm())} })`,
  )
  await drawn('fsend')
  const values = {
    fname: 'Ada',
    femail: 'ada@example.com',
    fmsg: 'Hello there',
    fcount: '3',
  }
  for (const [id, value] of Object.entries(values))
    await ask({
      test: 'fill',
      selector: `[data-id="${id}"] [data-key]`,
      value,
    })
  await ask({ test: 'click', selector: '[data-id="fsend"]' })
}

test('with allow-forms on the proxy and view frames, a submit leaves as the one action tool with typed values', async () => {
  await open(FORMS)
  await fillAndSend()
  await until(`calls.length === 1`, 'one tools/call expected')
  const calls = await page.evaluate<
    {
      name: string
      arguments: { event: { id: string; surface: string } }
    }[]
  >('calls')
  assert.equal(calls[0]!.name, MCP_APPS_ACTION_TOOL)
  assert.deepEqual(calls[0]!.arguments.event, {
    id: calls[0]!.arguments.event.id,
    kind: 'submit',
    node: 'f',
    action: 'contact',
    input: {
      name: 'Ada',
      email: 'ada@example.com',
      message: 'Hello there',
      count: 3,
    },
    surface: calls[0]!.arguments.event.surface,
    v: 5,
    revision: 4,
  })
  const out = await seen()
  assert.ok(!out.some(m => m.method === 'ui/open-link'))
  assert.ok(
    !out.some(m => m.method === 'tools/call' && m.params!.name === 'contact'),
  )
})

test('a form that a hidden box holds back says so in the frame, and nothing is sent', async () => {
  await open(FORMS)
  const s = make({
    look: undefined,
    document: heldForm({ missing: 'Answer this:' }),
  })
  await page.evaluate(
    `bridge.sendToolResult({ content: [], structuredContent: ${JSON.stringify(s.snapshot())} })`,
  )
  await drawn('b')
  const click = (id: string) =>
    ask({ test: 'click', selector: `[data-id="${id}"]` })
  const alert = async () =>
    (await ask<{ text: string }>({ test: 'alert' })).text
  await click('b')
  assert.equal(await alert(), 'Answer this: I agree')
  assert.deepEqual(await page.evaluate('calls'), [])
  await click('show')
  assert.equal(await alert(), '')
})

test('the known limit, in Chrome only: under the l.475 flags alone (no allow-forms), a submit does not reach the host', async t => {
  if (!(await page.evaluate<boolean>(`navigator.userAgent.includes('Chrome')`)))
    return t.skip(
      'WebKit fires submit without allow-forms, so the form reaches the host',
    )
  await open()
  await fillAndSend()
  // two of the view's animation frames, then a ping round trip that queues behind anything the view sent
  await ask({ test: 'frames' })
  assert.deepEqual(
    await page.evaluate(`bridge.request({ method: 'ping' })`),
    {},
  )
  assert.equal(await page.evaluate('calls.length'), 0)
  assert.ok(!(await seen()).some(m => m.method === 'tools/call'))
})

test('with appear, what a later answer adds comes in and the first drawing does not; another word is refused', async () => {
  const s = make()
  const first = snapshot(s)
  const more = s.apply([
    {
      op: 'add',
      parent: 'homeroot',
      index: 2,
      node: {
        id: 'late',
        kind: 'text',
        props: { runs: [{ text: 'late' }] },
      },
    },
  ])
  assert.ok(more.ok, JSON.stringify(more))
  const send = (state: object) =>
    page.evaluate(
      `bridge.sendToolResult({ content: [], structuredContent: ${JSON.stringify(state)} })`,
    )
  served = mcpAppsResource({ origin: PRODUCT, appear: 'rise' })
  try {
    await open()
    await send(first)
    await drawn('lk')
    assert.deepEqual((await probe()).moving, [])
    // a host sends the whole state each time
    await send(s.snapshot())
    await drawn('late')
    assert.deepEqual((await probe()).moving, ['late 0px 16px'])
  } finally {
    served = resource
  }
  for (const appear of ['slide', '', null, () => {}])
    assert.throws(
      () => mcpAppsResource({ origin: PRODUCT, appear: appear as 'fade' }),
      /^TypeError: appear is "fade" or "rise"\.$/,
    )
})
