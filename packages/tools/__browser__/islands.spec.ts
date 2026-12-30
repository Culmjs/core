import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { extname } from 'node:path'
import test, { type TestContext } from 'node:test'
import {
  API_VERSION,
  compileSite,
  createRegistry,
  policyHeader,
  type IslandDef,
  type Node,
  type SiteDocument,
} from '@culmjs/core'
import { LOOK, node, siteWith, text } from '../../core/__tests__/kit.ts'
import { openBrowser, type Page } from '../src/measure/browser.ts'
import { minifyModule } from '../src/folder/islands.ts'
import { MIME } from '../src/shared.ts'
import { startBackend } from './fixtures/backend.ts'

const links = {
  page: (slug: string) => (slug === '/' ? '/' : `${slug}/`),
  file: (id: string) => `/f/${id}`,
  form: () => '/_forms',
}

/** A module that says it mounted: its text, and a line in `window.__m`. */
const probe = (name: string, body = '') =>
  `export default function mount(el, s, ctx) { el.textContent = 'mounted-${name}'; (window.__m = window.__m || []).push('${name}'); ${body} }`
const def = (name: string, module: string, more: Partial<IslandDef> = {}) =>
  ({
    name,
    module,
    budget: 1500,
    size: { h: 60 },
    load: 'now',
    settings: [{ key: 'label', label: 'Label', type: 'text' }],
    ...more,
  }) as IslandDef
const place = (
  name: string,
  id = name,
  props: Record<string, unknown> = {},
): Node => ({
  id,
  kind: 'island',
  name: id,
  slot: {},
  props: { island: name, ...props } as never,
  children: [text(`${id}fb`, `Fallback ${name}`)],
})
const spacer = (id: string, h = 1900): Node => ({
  ...node(id, 'box'),
  style: { base: { height: { n: h, unit: 'px' } } },
})
const go = (id: string, label: string, slug: string): Node => ({
  id,
  kind: 'button',
  name: id,
  slot: {},
  props: { label, link: { page: slug } },
})
const registryOf = (...islands: IslandDef[]) => {
  const r = createRegistry()
  r.use({
    name: 'isl',
    version: 1,
    api: [API_VERSION],
    runs: ['build', 'browser'],
    trust: 'in-page',
    islands,
  })
  return r
}

async function open(
  t: TestContext,
  doc: SiteDocument,
  islands: IslandDef[],
  start = '/',
) {
  const built = compileSite(doc, { registry: registryOf(...islands), links })
  assert.deepEqual(built.problems, [])
  const files = new Map(built.files.map(f => [f.path, f.content]))
  const header = policyHeader(built)
  const server = createServer((req, res) => {
    let path = new URL(req.url!, 'http://x').pathname
    if (path.endsWith('/')) path += 'index.html'
    const body = files.get(path.slice(1))
    if (path === '/favicon.ico') return void res.writeHead(204).end()
    if (body === undefined) return void res.writeHead(404).end()
    res
      .setHeader('content-type', MIME[extname(path)] ?? 'text/html')
      .setHeader('content-security-policy', header)
      .end(body)
  })
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
  t.after(
    () =>
      new Promise<void>(r => {
        server.close(() => r())
        server.closeAllConnections()
      }),
  )
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const b = await openBrowser()
  assert.ok(b.ok, JSON.stringify(b))
  t.after(() => b.browser.close())
  const p = await b.browser.newPage()
  t.after(() => p.close())
  await p.unblock()
  await p.setViewport(1280, 900)
  await p.setReducedMotion(false)
  assert.ok((await p.goto(origin + start, 10000)).ok)
  return { p, origin, built }
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
async function until(p: Page, expression: string, what = expression) {
  for (let n = 0; n < 250; n++) {
    if (await p.evaluate<boolean>(`!!(${expression})`)) return
    await sleep(20)
  }
  assert.fail(`${what}: ${JSON.stringify(p.errors)}`)
}
const text_ = (p: Page, name: string) =>
  p.evaluate<string>(`document.querySelector('[data-i=${name}]').textContent`)
const mounted = (p: Page) =>
  p.evaluate<string[]>(`(window.__m || []).slice().sort()`)

test('mounts_by_timing: now at load; idle when idle; visible after a scroll near; interact on the first pointer or key event inside it', async t => {
  const doc = siteWith([
    place('now', 'inow'),
    place('idle', 'iidle'),
    place('pointer', 'ipointer'),
    place('keys', 'ikeys'),
    spacer('gap'),
    spacer('gap2'),
    place('visible', 'ivisible'),
  ])
  const { p } = await open(t, doc, [
    def('now', probe('now')),
    def('idle', probe('idle'), { load: 'idle' }),
    def('visible', probe('visible'), { load: 'visible' }),
    def('pointer', probe('pointer'), { load: 'interact' }),
    def('keys', probe('keys'), { load: 'interact' }),
  ])
  await until(p, `window.__m && __m.includes('now') && __m.includes('idle')`)
  assert.equal(await text_(p, 'now'), 'mounted-now')
  // far below the fold, and nobody has touched the interactive ones: still their fallbacks
  assert.deepEqual(await mounted(p), ['idle', 'now'])
  assert.equal(await text_(p, 'visible'), 'Fallback visible')
  assert.equal(await text_(p, 'pointer'), 'Fallback pointer')
  await sleep(150)
  assert.deepEqual(await mounted(p), ['idle', 'now'])
  // a scroll that brings it near (within 200px of the screen)
  await p.evaluate(
    `window.scrollTo(0, document.querySelector('[data-i=visible]').getBoundingClientRect().top + scrollY - 700)`,
  )
  await until(p, `__m.includes('visible')`)
  assert.equal(await text_(p, 'visible'), 'mounted-visible')
  // the first pointer event inside, and the first key event inside, mount those and only those
  await p.evaluate(
    `document.querySelector('[data-i=pointer]').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}))`,
  )
  await until(p, `__m.includes('pointer')`)
  assert.equal(await text_(p, 'pointer'), 'mounted-pointer')
  assert.equal(await text_(p, 'keys'), 'Fallback keys')
  await p.evaluate(
    `document.querySelector('[data-i=keys]').dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,key:'a'}))`,
  )
  await until(p, `__m.includes('keys')`)
  // each mounted once, however many events came
  await p.evaluate(
    `document.querySelector('[data-i=keys]').dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,key:'b'}))`,
  )
  await sleep(100)
  assert.deepEqual(await mounted(p), [
    'idle',
    'keys',
    'now',
    'pointer',
    'visible',
  ])
  assert.deepEqual(p.errors, [])
})

test('gets_settings_and_size: the island has its settings and its size, and a resize calls its size listener once per change', async t => {
  const module = `export default function mount(el, s, ctx) {
    el.textContent = s.label + '|' + Math.round(ctx.size.w) + '|' + ctx.size.h
    window.__sizes = []
    window.__visible = []
    ctx.on('size', z => window.__sizes.push(Math.round(z.w)))
    ctx.on('visible', z => window.__visible.push(z.visible))
  }`
  const doc = siteWith([
    place('sized', 'isized', { settings: { label: 'Hello' } }),
    spacer('gap', 2000),
  ])
  const { p } = await open(t, doc, [def('sized', module)])
  await until(p, `window.__sizes`)
  const w = await p.evaluate<number>(
    `Math.round(document.querySelector('[data-i=sized]').getBoundingClientRect().width)`,
  )
  assert.equal(await text_(p, 'sized'), `Hello|${w}|60`)
  // observing is not a change
  await sleep(150)
  assert.deepEqual(await p.evaluate(`__sizes`), [])
  await p.evaluate(
    `document.querySelector('[data-i=sized]').style.width='300px'`,
  )
  await until(p, `__sizes.length === 1`)
  assert.deepEqual(await p.evaluate(`__sizes`), [300])
  // the same width again is no change
  await p.evaluate(
    `document.querySelector('[data-i=sized]').style.width='300.0px'`,
  )
  await sleep(150)
  assert.deepEqual(await p.evaluate(`__sizes`), [300])
  await p.evaluate(
    `document.querySelector('[data-i=sized]').style.width='200px'`,
  )
  await until(p, `__sizes.length === 2`)
  assert.deepEqual(await p.evaluate(`__sizes`), [300, 200])
  // it hears when it leaves the screen, and comes back
  await p.evaluate(`window.scrollTo(0, 1800)`)
  await until(p, `__visible.includes(false)`)
  await p.evaluate(`window.scrollTo(0, 0)`)
  await until(p, `__visible.at(-1) === true`)
  assert.deepEqual(p.errors, [])
})

test('throwing_island_keeps_fallback: a module that throws, fails to parse or throws on load leaves its fallback, and the other islands run', async t => {
  const doc = siteWith([
    place('boom'),
    place('toplevel'),
    place('syntax'),
    place('nodefault'),
    place('asyncboom'),
    place('asyncload'),
    place('asyncok'),
    place('fine'),
  ])
  const { p } = await open(t, doc, [
    def(
      'boom',
      `export default function mount(el){ el.textContent='half'; throw new Error('boom-in-mount') }`,
    ),
    def(
      'toplevel',
      `throw new Error('boom-at-load'); export default function mount(){}`,
    ),
    def('syntax', `export default function mount(el) {{{`),
    def('nodefault', `export const x = 1`),
    def(
      'asyncboom',
      `export default async function mount(el){ el.textContent='half'; await 0; throw new Error('boom-async') }`,
    ),
    def(
      'asyncload',
      `export default async function mount(el, s, ctx){ el.textContent='half'; await ctx.load('items') }`,
    ),
    def(
      'asyncok',
      `export default async function mount(el){ await 0; el.textContent='mounted-asyncok'; return () => {} }`,
    ),
    def('fine', probe('fine')),
  ])
  await until(p, `window.__m && __m.includes('fine')`)
  await until(
    p,
    `document.querySelector('[data-i=asyncok]').textContent === 'mounted-asyncok'`,
  )
  await sleep(250)
  assert.equal(await text_(p, 'fine'), 'mounted-fine')
  // a rejecting async mount, and one whose ctx.load is refused, put the fallback back too
  for (const n of ['asyncboom', 'asyncload'])
    assert.equal(await text_(p, n), `Fallback ${n}`, n)
  // and none of it is left as an unhandled rejection
  assert.ok(
    !p.errors.some(e =>
      /boom-async|Error: items|in promise|unhandled/i.test(e),
    ),
    JSON.stringify(p.errors),
  )
  // the fallback is back whole (what the page drew), not what the module wrote before it threw
  for (const n of ['boom', 'toplevel', 'syntax', 'nodefault'])
    assert.equal(await text_(p, n), `Fallback ${n}`, n)
  // the height kept for a module goes with it
  for (const n of ['boom', 'toplevel', 'asyncboom'])
    assert.equal(
      await p.evaluate(
        `document.querySelector('[data-i=${n}]').style.minHeight`,
      ),
      '0px',
      n,
    )
  assert.notEqual(
    await p.evaluate(`document.querySelector('[data-i=fine]').style.minHeight`),
    '0px',
  )
  assert.equal(
    await p.evaluate(`document.querySelectorAll('[data-i=boom] p').length`),
    1,
  )
  // the page's policy refused nothing: what the console holds is the modules' own faults
  assert.ok(
    p.errors.every(e => !/Content Security Policy|Refused to/i.test(e)),
    JSON.stringify(p.errors),
  )
})

test('keep_markup: a kept island mounts over its fallback; a kept island that throws or rejects is left as it is; any other is emptied first', async t => {
  // each appends a <b>: a kept one keeps the fallback beside it
  const append = `const b = document.createElement('b'); b.textContent = 'added'; el.append(b)`
  const doc = siteWith([
    place('keepadd'),
    place('keepthrow'),
    place('keepreject'),
    place('plain'),
  ])
  const { p } = await open(t, doc, [
    def(
      'keepadd',
      `export default function mount(el){ ${append}; (window.__m = window.__m || []).push('keepadd') }`,
      { keep: true },
    ),
    def(
      'keepthrow',
      `export default function mount(el){ ${append}; throw new Error('boom-kept') }`,
      { keep: true },
    ),
    def(
      'keepreject',
      `export default async function mount(el){ ${append}; await 0; throw new Error('boom-kept-async') }`,
      { keep: true },
    ),
    def(
      'plain',
      `export default function mount(el){ window.__plain = el.childNodes.length; ${append} }`,
    ),
  ])
  await until(p, `window.__m && __m.includes('keepadd')`)
  for (const n of ['keepthrow', 'keepreject', 'plain'])
    await until(p, `document.querySelector('[data-i=${n}] b')`, n)
  await sleep(250)
  // kept: the fallback paragraph is still there, whole, with the <b> after it
  for (const n of ['keepadd', 'keepthrow', 'keepreject']) {
    assert.equal(await text_(p, n), `Fallback ${n}added`, n)
    assert.equal(
      await p.evaluate(`document.querySelectorAll('[data-i=${n}] p').length`),
      1,
      n,
    )
    assert.equal(
      await p.evaluate(`document.querySelectorAll('[data-i=${n}] b').length`),
      1,
      n,
    )
  }
  // not kept: mount saw an empty element, and only what it drew is there
  assert.equal(await p.evaluate(`window.__plain`), 0)
  assert.equal(await text_(p, 'plain'), 'added')
  // a kept island's rejection is handled: nothing is left as an unhandled rejection
  assert.ok(
    !p.errors.some(e => /boom-kept-async|in promise|unhandled/i.test(e)),
    JSON.stringify(p.errors),
  )
  assert.ok(
    p.errors.every(e => !/Content Security Policy|Refused to/i.test(e)),
    JSON.stringify(p.errors),
  )
})

test("fetch_self: an island with fetch 'self' reads a file of its own site under the policy; one without it is refused", async t => {
  const read = (name: string) =>
    `export default function mount(el){ fetch('/').then(r => r.text()).then(t => { window.__f = Object.assign(window.__f || {}, { ${name}: t.includes('<!doctype html>') ? 'read' : 'other' }) }, () => { window.__f = Object.assign(window.__f || {}, { ${name}: 'refused' }) }) }`
  const one = await open(t, siteWith([place('reader')]), [
    def('reader', read('reader'), { fetch: 'self' }),
  ])
  await until(one.p, `window.__f && __f.reader`)
  assert.equal(await one.p.evaluate(`__f.reader`), 'read')
  assert.ok(
    one.p.errors.every(e => !/Content Security Policy|Refused to/i.test(e)),
    JSON.stringify(one.p.errors),
  )
  const two = await open(t, siteWith([place('closed')]), [
    def('closed', read('closed')),
  ])
  await until(two.p, `window.__f && __f.closed`)
  assert.equal(await two.p.evaluate(`__f.closed`), 'refused')
})

test('the module loads under the site policy: no CSP refusal, and an import() of a module the page did not load as a tag is refused', async t => {
  const doc = siteWith([place('a')])
  doc.pages.push({
    id: 'other',
    title: 'Other',
    slug: '/other',
    icon: 'info',
    on: true,
    inMenu: false,
    inFooter: false,
    root: node('otherroot', 'column', [place('b')]),
  })
  const { p, built } = await open(t, doc, [
    def('a', probe('a')),
    def('b', probe('b')),
  ])
  await until(p, `window.__m && __m.includes('a')`)
  assert.deepEqual(p.errors, [])
  const b = built.files.find(f =>
    /^_culm\/islands\/b\.[0-9a-f]{8}\.js$/.test(f.path),
  )!
  const result = await p.evaluate<string>(
    `import('/${b.path}').then(() => 'loaded', () => 'refused')`,
  )
  assert.equal(result, 'refused')
  assert.ok(
    p.errors.some(e => /Content Security Policy|Refused to/i.test(e)),
    JSON.stringify(p.errors),
  )
})

/** A site of two pages that swap, each holding the same two islands: a persistent counter and a clock that is not. */
function swapping() {
  const doc = siteWith(
    [text('home', 'Home page'), place('counter', 'c1'), place('clock', 'k1')],
    { title: 'Home', navigation: 'swap' },
  )
  doc.header.children = [
    go('lhome', 'Home', '/'),
    go('labout', 'About', '/about'),
  ]
  doc.pages.push({
    id: 'about',
    title: 'About',
    slug: '/about',
    icon: 'info',
    on: true,
    inMenu: false,
    inFooter: false,
    root: node('aboutroot', 'column', [
      text('about', 'About page'),
      place('clock', 'k2'),
      place('counter', 'c2'),
    ]),
  })
  return [
    doc,
    [
      def(
        'counter',
        `export default function mount(el) {
          let n = 0
          const b = document.createElement('button')
          b.textContent = '0'
          b.onclick = () => { b.textContent = String(++n) }
          el.append(b)
          ;(window.__m = window.__m || []).push('counter')
          return () => (window.__cleaned = window.__cleaned || []).push('counter')
        }`,
        { persistent: true },
      ),
      def(
        'clock',
        `export default function mount(el) {
          el.textContent = 'tick'
          ;(window.__m = window.__m || []).push('clock')
          return () => (window.__cleaned = window.__cleaned || []).push('clock')
        }`,
      ),
    ],
  ] as const
}
const click = (p: Page) =>
  p.evaluate(`document.querySelector('[data-i=counter] button').click()`)
const visit = async (p: Page, href: string, copy: string) => {
  await p.evaluate(`document.querySelector('a[href="${href}"]').click()`)
  await until(
    p,
    `document.querySelector('main').textContent.includes(${JSON.stringify(copy)})`,
  )
}

test('persistent_survives_swap: a persistent island keeps its count and its element across an in-place page change, there and back', async t => {
  const [doc, islands] = swapping()
  const { p } = await open(t, doc, [...islands])
  await until(p, `document.querySelector('[data-i=counter] button')`)
  await p.evaluate(`window.__same = 1`)
  await click(p)
  await click(p)
  await click(p)
  await p.evaluate(`window.__el = document.querySelector('[data-i=counter]')`)
  assert.equal(
    await p.evaluate(
      `document.querySelector('[data-i=counter] button').textContent`,
    ),
    '3',
  )
  await visit(p, '/about/', 'About page')
  assert.equal(await p.evaluate(`window.__same`), 1, 'a swap, not a load')
  const kept = `document.querySelector('[data-i=counter]') === window.__el`
  assert.ok(await p.evaluate<boolean>(kept))
  assert.equal(
    await p.evaluate(
      `document.querySelector('[data-i=counter] button').textContent`,
    ),
    '3',
  )
  // it is a live island still, one listener: one click, one step
  await click(p)
  assert.equal(
    await p.evaluate(
      `document.querySelector('[data-i=counter] button').textContent`,
    ),
    '4',
  )
  await visit(p, '/', 'Home page')
  assert.ok(await p.evaluate<boolean>(kept))
  assert.equal(
    await p.evaluate(
      `document.querySelector('[data-i=counter] button').textContent`,
    ),
    '4',
  )
  // mounted once in all, and never cleaned up
  assert.deepEqual(await p.evaluate(`__m.filter(x => x === 'counter')`), [
    'counter',
  ])
  assert.ok(
    !(await p.evaluate<string[]>(`window.__cleaned || []`)).includes('counter'),
  )
  assert.deepEqual(p.errors, [])
})

test('cleanup_runs: the function a non-persistent island returned runs when a swap takes it out, and the new page mounts its own', async t => {
  const [doc, islands] = swapping()
  const { p } = await open(t, doc, [...islands])
  await until(p, `window.__m && __m.includes('clock')`)
  await p.evaluate(`window.__same = 1`)
  assert.deepEqual(await p.evaluate(`window.__cleaned || []`), [])
  await visit(p, '/about/', 'About page')
  assert.equal(await p.evaluate(`window.__same`), 1)
  await until(p, `(window.__cleaned || []).includes('clock')`)
  assert.deepEqual(await p.evaluate(`window.__cleaned`), ['clock'])
  // the page it came to has its own clock, mounted once
  await until(p, `__m.filter(x => x === 'clock').length === 2`)
  assert.equal(await text_(p, 'clock'), 'tick')
  await visit(p, '/', 'Home page')
  await until(p, `__cleaned.filter(x => x === 'clock').length === 2`)
  assert.deepEqual(p.errors, [])
})

test('ctx.load goes through the live script: a declared source returns its rows, an undeclared one is refused with no request', async t => {
  const api = await startBackend()
  t.after(() => api.close())
  const module = `export default async function mount(el, s, ctx) {
    const rows = await ctx.load('bad')
    const refused = await ctx.load('items').then(() => 'allowed', () => 'refused')
    el.textContent = rows.length + ':' + refused
  }`
  const doc = siteWith([place('feed'), text('t', 'x')], {
    backends: [{ name: 'api', url: api.url }],
    liveSources: [
      { name: 'bad', backend: 'api', path: '/bad-link' },
      { name: 'items', backend: 'api', path: '/items' },
    ],
  })
  const { p, built } = await open(t, doc, [
    def('feed', module, { sources: ['bad'] }),
  ])
  assert.ok(built.manifest.scripts.some(s => s.name === 'live'))
  await until(
    p,
    `document.querySelector('[data-i=feed]').textContent === '5:refused'`,
  )
  assert.deepEqual(
    api.calls.map(c => c.path),
    ['/bad-link'],
  )
  assert.deepEqual(
    p.errors.filter(e => !/401|Failed to load/.test(e)),
    [],
  )
})

test('cleanup_runs for an async mount: the function its promise resolved to runs when a swap takes the island out', async t => {
  const doc = siteWith([text('home', 'Home page'), place('aclock')], {
    title: 'Home',
    navigation: 'swap',
  })
  doc.header.children = [
    go('lhome', 'Home', '/'),
    go('labout', 'About', '/about'),
  ]
  doc.pages.push({
    id: 'about',
    title: 'About',
    slug: '/about',
    icon: 'info',
    on: true,
    inMenu: false,
    inFooter: false,
    root: node('aboutroot', 'column', [text('about', 'About page')]),
  })
  const { p } = await open(t, doc, [
    def(
      'aclock',
      `export default async function mount(el) {
        await 0
        el.textContent = 'tick'
        return () => (window.__cleaned = window.__cleaned || []).push('aclock')
      }`,
    ),
  ])
  await until(
    p,
    `document.querySelector('[data-i=aclock]').textContent === 'tick'`,
  )
  await p.evaluate(`window.__same = 1`)
  await visit(p, '/about/', 'About page')
  assert.equal(await p.evaluate(`window.__same`), 1)
  await until(p, `(window.__cleaned || []).includes('aclock')`)
  assert.deepEqual(p.errors, [])
})

test('minified modules mount: an in-page island answers an act, and a framed island built from the same kind of module mounts', async t => {
  const source = (name: string) => `
    // a comment the minifier drops
    export const helper = (el, text) => { el.textContent = text }
    export default function mount(element, settings) {
      helper(element, 'mounted-${name}')
      if (parent !== window) parent.postMessage({ culm: 1, t: 'height', h: 107 }, '*')
      element.addEventListener('culm-act', event => {
        if (event.detail.name !== 'ping') return
        event.preventDefault()
        event.detail.reply({ pong: settings.label })
      })
    }`
  const min = (name: string) => minifyModule(source(name))
  assert.ok(min('page').length < source('page').length)
  assert.match(min('page'), /export\{[^}]*as default/)
  const doc = siteWith([
    place('page', 'ipage', { settings: { label: 'Hi' } }),
    place('boxed', 'iboxed', { run: 'framed' }),
  ])
  const { p } = await open(t, doc, [
    def('page', min('page')),
    def('boxed', min('boxed')),
  ])
  await until(
    p,
    `document.querySelector('[data-i=page]').textContent === 'mounted-page'`,
  )
  assert.deepEqual(
    await p.evaluate(`(() => {
      const el = document.querySelector('[data-i=page]'), said = []
      const detail = { name: 'ping', reply: r => said.push(r) }
      const taken = !el.dispatchEvent(new CustomEvent('culm-act', { cancelable: true, detail }))
      return [taken, said]
    })()`),
    [true, [{ pong: 'Hi' }]],
  )
  // the frame's module, minified, mounts and reports its own height through the one channel a frame has
  await until(
    p,
    `+document.querySelector('iframe[data-f=boxed]').getAttribute('height') === 107`,
    'the report of the frame',
  )
  assert.deepEqual(p.errors, [])
})

test('an auto site on a dark system gives its framed island the dark tokens', async t => {
  // the island tells the page its background through the one channel a frame has: its height is 100 plus the first byte of `look.bg`
  const module =
    "export default function mount(el, s, ctx) { parent.postMessage({ culm: 1, t: 'height', h: 100 + parseInt(ctx.look.bg.slice(1, 3), 16) }, '*') }"
  const LIGHT = 100 + 0xff
  const DARK = 100 + 0x10
  const tokens = async (
    dark: 'auto' | 'light' | 'dark',
    system: 'light' | 'dark',
  ) => {
    const doc = siteWith([place('boxed', 'iboxed', { run: 'framed' })], {
      look: { ...LOOK, darkBg: '#101014', dark },
    })
    const { p, origin } = await open(t, doc, [def('boxed', module)])
    await p.setScheme(system)
    assert.ok((await p.goto(origin + '/', 10000)).ok)
    await until(
      p,
      `+document.querySelector('iframe[data-f=boxed]').getAttribute('height') > 0 && +document.querySelector('iframe[data-f=boxed]').getAttribute('height') !== 60`,
      'the frame reported',
    )
    const h = await p.evaluate<number>(
      `+document.querySelector('iframe[data-f=boxed]').getAttribute('height')`,
    )
    assert.deepEqual(p.errors, [])
    return h
  }
  assert.equal(await tokens('auto', 'dark'), DARK, 'auto, dark system')
  assert.equal(await tokens('auto', 'light'), LIGHT, 'auto, light system')
  assert.equal(await tokens('dark', 'light'), DARK, 'always dark')
  assert.equal(await tokens('light', 'dark'), LIGHT, 'always light')
})
