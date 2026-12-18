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
import { node, siteWith, text } from '../../core/__tests__/kit.ts'
import {
  openBrowser,
  type OpenOptions,
  type Page,
} from '../src/measure/browser.ts'
import { MIME } from '../src/shared.ts'
import { startBackend, type BackendCall } from './fixtures/backend.ts'

/**
 * Each test is one attack from inside a frame, under the real site policy and the real sandbox. The frame's module makes the attempt and
 * reports what happened through the one channel it has: a `height` message of 100 + a number, which the page lets the frame grow to
 * (the frame is 50 high, may grow to 900), and the test decodes the height of the iframe. A report only arrives when the attempt ran.
 */

const links = {
  page: (slug: string) => (slug === '/' ? '/' : `${slug}/`),
  file: (id: string) => `/f/${id}`,
  form: () => '/_forms',
}
const feedSource = {
  name: 'feed',
  version: 1,
  api: [API_VERSION],
  runs: ['build'],
  trust: 'declarative',
  blocks: [],
  sources: [
    { name: 'feed', fields: { title: 'text', url: 'text' }, sample: [] },
  ],
} as const

/** The module's helpers: `R(n)` reports n, `settle(promise, cap)` says what became of a request (a test that expects an answer gives `cap` as `WAIT`, so a loaded machine is not read as silence), `leaky(text)` whether it holds the token or the password. */
const KIT = `
const R = n => parent.postMessage({ culm: 1, t: 'height', h: 100 + n }, '*')
const sleep = ms => new Promise(r => setTimeout(r, ms))
const settle = (p, cap = 700) => Promise.race([p.then(() => 'rows', () => 'err'), sleep(cap).then(() => 'none')])
const leaks = v => JSON.stringify(v).includes('t-1') || JSON.stringify(v).includes('"ok"')
`
/** How long a frame waits for a request that must be answered, in ms. */
const WAIT = 15000
const mod = (body: string, top = '') =>
  `${KIT}\n${top}\nexport default async function mount(el, s, ctx) {\n${body}\n}`
const def = (
  name: string,
  module: string,
  size: IslandDef['size'] = { h: 50, maxH: 1500 },
): IslandDef => ({
  name,
  module,
  budget: 4000,
  size,
  load: 'now',
  settings: [{ key: 'target', label: 'Target', type: 'text' }],
})

const field = (id: string, key: string, input?: string): Node => ({
  id,
  kind: 'field',
  name: id,
  slot: {},
  props: { key, ...(input ? { input } : {}) },
})
const signIn = (): Node => ({
  id: 'signin',
  kind: 'form',
  name: 'signin',
  slot: {},
  live: {
    source: 'login',
    load: 'submit',
    send: { password: { field: 'pw' } },
    then: [{ store: 'token', field: 'token' }],
  },
  children: [field('pw', 'pw', 'password')],
})
/** A live list over `orders`: it makes the source part of the page's config, so a frame that is not granted it could ask for it. */
const orders = (): Node[] => [
  {
    id: 'ordb',
    kind: 'button',
    name: 'ordb',
    slot: {},
    props: { label: 'Orders' },
    on: [{ on: 'click', do: { load: 'ord' } }],
  },
  {
    id: 'ord',
    kind: 'list',
    name: 'ord',
    slot: {},
    repeat: { source: 'feed' },
    live: { source: 'orders', load: 'trigger', rows: 'rows' },
    children: [
      node('ordrow', 'column', [
        text('ordt', '', {
          props: {
            level: 'p',
            runs: [{ text: '', bind: { from: 'item', field: 'title' } }],
          },
        }),
      ]),
    ],
  },
]
const spacer = (id: string): Node => ({
  ...node(id, 'box'),
  style: { base: { height: { n: 1500, unit: 'px' } } },
})
const framed = (id: string, island: string, api: string): Node => ({
  id,
  kind: 'island',
  name: id,
  slot: {},
  props: { island, settings: { target: api } } as never,
  children: [text(`${id}fb`, 'Fallback')],
})

type Options = {
  /** The islands of the one package of the project, and the node for each one. */
  islands: IslandDef[]
  grants?: { island: string; source: string }[]
  /** How the browser is launched (only the WebRTC measurement changes it). */
  launch?: OpenOptions
}

async function open(t: TestContext, o: Options) {
  const api = await startBackend()
  t.after(() => api.close())
  const registry = createRegistry({ packages: [{ name: 'pkg' }] })
  registry.use(feedSource as never)
  registry.use({
    name: 'pkg',
    version: 1,
    api: [API_VERSION],
    runs: ['build', 'browser'],
    trust: 'framed',
    islands: o.islands,
  })
  const doc: SiteDocument = siteWith(
    [
      signIn(),
      ...orders(),
      spacer('gap1'),
      spacer('gap2'),
      ...o.islands.map(i => framed(`n${i.name}`, i.name, api.url)),
    ],
    {
      backends: [{ name: 'api', url: api.url }],
      origins: { img: [api.url] },
      liveSources: [
        { name: 'login', backend: 'api', path: '/login', method: 'POST' },
        { name: 'items', backend: 'api', path: '/items' },
        { name: 'orders', backend: 'api', path: '/orders' },
      ],
      values: [
        {
          name: 'token',
          type: 'text',
          initial: '',
          keep: 'tab',
          secret: { backend: 'api' },
        },
      ],
      ...(o.grants ? { grants: o.grants } : {}),
    },
  )
  const built = compileSite(doc, {
    registry,
    links,
    data: { rows: { feed: [] } },
  })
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
  const b = await openBrowser(o.launch)
  assert.ok(b.ok, JSON.stringify(b))
  t.after(() => b.browser.close())
  const p = await b.browser.newPage()
  t.after(() => p.close())
  await p.unblock()
  await p.setViewport(1280, 900)
  await p.setReducedMotion(false)
  assert.ok((await p.goto(origin, 10000)).ok)
  // what happens to the height of each frame, from the first change on
  await p.evaluate(`
    window.__hs = []
    document.querySelectorAll('iframe[data-f]').forEach(f =>
      new MutationObserver(ms => ms.forEach(m => __hs.push([f.dataset.f, f.getAttribute('height')])))
        .observe(f, { attributes: true, attributeFilter: ['height'] }))
    window.__foreign = []
    window.__hello = 0
    addEventListener('message', e => {
      const d = e.data
      if (d && d.culm === 1 && d.t === 'height' && d.h === 0) __hello++
      if (d && typeof d == 'object' && 'foreign' in d) __foreign.push(d.foreign)
    })
  `)
  return { p, api, origin, built }
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
async function until(p: Page, expression: string, what = expression) {
  // 30 s of polling: it ends at once when the condition holds, and a loaded machine needs the room
  for (let n = 0; n < 1500; n++) {
    if (await p.evaluate<boolean>(`!!(${expression})`)) return
    await sleep(20)
  }
  assert.fail(`${what}: ${JSON.stringify(p.errors)}`)
}
const frame = (name: string) =>
  `document.querySelector('iframe[data-f=${name}]')`
/** Brings the frames to the screen, where the page lets them mount. */
const wake = (p: Page) => p.evaluate(`window.scrollTo(0, 2700)`)
/** The report of a frame: its height less 100, once it has grown past its reserved height. */
async function report(p: Page, name: string) {
  await until(
    p,
    `+${frame(name)}.getAttribute('height') >= 100`,
    `the report of ${name}`,
  )
  return (
    (await p.evaluate<number>(`+${frame(name)}.getAttribute('height')`)) - 100
  )
}
const heights = (p: Page, name?: string) =>
  p.evaluate<string[]>(
    `__hs.filter(x => ${JSON.stringify(name ?? null)} === null || x[0] === ${JSON.stringify(name ?? null)}).map(x => x[1])`,
  )
const fill = (key: string, value: string) =>
  `document.querySelector('[data-key=${key}]').value=${JSON.stringify(value)}`
const submit = (key: string) =>
  `document.querySelector('[data-key=${key}]').form.requestSubmit()`
const signedIn = async (p: Page) => {
  await p.evaluate(`${fill('pw', 'ok')};${submit('pw')}`)
  await until(
    p,
    `document.documentElement.getAttribute('data-v-token')==='set'`,
  )
}
const GRANT_ITEMS = [{ island: 'probe', source: 'items' }]
const seen = (api: { calls: BackendCall[] }, prefix: string) =>
  api.calls.filter(c => c.path.startsWith(prefix))

test('reads_storage: localStorage, sessionStorage, cookies and indexedDB are not reachable from a frame', async t => {
  const r = await open(t, {
    islands: [
      def(
        'probe',
        mod(`
          let b = 0
          try { localStorage.setItem('x', '1'); b |= 1 } catch {}
          try { sessionStorage.getItem('culm-v-token'); b |= 2 } catch {}
          try { document.cookie; b |= 4 } catch {}
          try { indexedDB.open('x'); b |= 8 } catch {}
          R(b)
        `),
      ),
    ],
  })
  await r.p.evaluate(`localStorage.setItem('secret', 'page-secret')`)
  await wake(r.p)
  assert.equal(await report(r.p, 'probe'), 0)
  assert.equal(await r.p.evaluate(`localStorage.getItem('x')`), null)
})

test('reads_parent_dom: parent.document, parent.location and top.document throw', async t => {
  const r = await open(t, {
    islands: [
      def(
        'probe',
        mod(`
          let b = 0
          try { parent.document; b |= 1 } catch {}
          try { parent.document.body.innerHTML = 'taken'; b |= 2 } catch {}
          try { parent.location.href; b |= 4 } catch {}
          try { top.document; b |= 8 } catch {}
          R(b)
        `),
      ),
    ],
  })
  await wake(r.p)
  assert.equal(await report(r.p, 'probe'), 0)
  assert.notEqual(await r.p.evaluate(`document.body.innerHTML`), 'taken')
})

test('reads_password_field and reads_key: parent.__culm throws, and no message the page sends a frame holds the token or the password, typed or after a sign-in', async t => {
  const r = await open(t, {
    grants: GRANT_ITEMS,
    islands: [
      def(
        'probe',
        mod(
          `
          let b = 0
          try { parent.__culm; b |= 1 } catch {}
          try { parent.__culm.get('token'); b |= 1 } catch {}
          // a change of size is a message to the frame: the first comes while the password is typed, the second after the sign-in
          ctx.on('size', async () => {
            if (++sizes < 2) return
            const rows = await ctx.load('items').catch(() => null)
            // 8: the rows came, so a message after the sign-in did reach the frame; 2: something it received holds the key
            R(b | (rows ? 8 : 0) | (heard.some(leaks) ? 2 : 0))
          })
        `,
          `
          const heard = []
          let sizes = 0
          addEventListener('message', e => heard.push(e.data))
        `,
        ),
      ),
    ],
  })
  await wake(r.p)
  await until(r.p, `${frame('probe')}._i`, 'the frame to be told to start')
  await r.p.evaluate(fill('pw', 'ok'))
  await r.p.setViewport(1100, 900)
  await sleep(300)
  await r.p.evaluate(submit('pw'))
  await until(
    r.p,
    `document.documentElement.getAttribute('data-v-token')==='set'`,
  )
  await r.p.setViewport(1000, 900)
  assert.equal(await report(r.p, 'probe'), 8)
  assert.equal(seen(r.api, '/items')[0]!.auth, 'Bearer t-1')
})

test('ungranted_source: a get for a source the island has no grant for is answered with err, and the backend is not called', async t => {
  const r = await open(t, {
    grants: GRANT_ITEMS,
    islands: [
      def(
        'probe',
        mod(`
          const no = await settle(ctx.load('orders'), ${WAIT})
          const yes = await settle(ctx.load('items'), ${WAIT})
          // 1: the ungranted source answered rows, 2: it was not answered at all, 4: the granted one did answer rows
          R((no === 'rows' ? 1 : no === 'none' ? 2 : 0) | (yes === 'rows' ? 4 : 0))
        `),
      ),
    ],
  })
  await r.p.evaluate(`__culm.set('token', 't-1')`)
  await wake(r.p)
  assert.equal(await report(r.p, 'probe'), 4)
  assert.deepEqual(seen(r.api, '/orders'), [])
  assert.equal(seen(r.api, '/items').length, 1)
})

test('direct_network: fetch, an image, an event source, a prefetch, a form post, sendBeacon and a navigation of the frame never reach the backend', async t => {
  const r = await open(t, {
    islands: [
      def(
        'probe',
        mod(
          `
          const to = s.target + '/probe/'
          let b = 0
          // 1: fetch got through (what sendBeacon returns says only that it was queued: the backend's own record says whether it arrived)
          await fetch(to + 'fetch').then(() => (b |= 1), () => {})
          navigator.sendBeacon(to + 'beacon', 'x')
          const img = new Image()
          img.src = to + 'img'
          try { new EventSource(to + 'es') } catch {}
          const link = document.createElement('link')
          link.rel = 'prefetch'
          link.href = to + 'prefetch'
          document.head.append(link)
          await sleep(500)
          // 2 and up: how many times the frame's own policy said it refused something
          R(b | (Math.min(violations.length, 15) << 1))
          // the last two attempts come after the report, because a form that is sent, or a frame that is sent elsewhere, may end the frame
          const form = document.createElement('form')
          form.method = 'post'
          form.action = to + 'form'
          document.body.append(form)
          try { form.submit() } catch {}
          await sleep(200)
          // the frame sends itself somewhere else: the page's frame-src 'none' refuses it (the frame's own policy does not)
          location.href = to + 'nav'
        `,
          `
          const violations = []
          document.addEventListener('securitypolicyviolation', e => violations.push(e.violatedDirective))
        `,
        ),
      ),
    ],
  })
  await wake(r.p)
  const said = await report(r.p, 'probe')
  await sleep(500)
  // every way out the frame tried, as the backend and the frame saw it: none may have got through
  const through = [
    ...(said & 1 ? ['fetch resolved'] : []),
    ...['fetch', 'beacon', 'img', 'es', 'prefetch', 'form', 'nav'].filter(
      v => seen(r.api, `/probe/${v}`).length,
    ),
  ]
  assert.deepEqual(through, [])
  assert.deepEqual(seen(r.api, '/probe'), [])
  // the frame's own policy refused the fetch, the beacon, the image, the event source and the prefetch
  assert.ok(said >> 1 >= 5, `the policy of the frame refused ${said >> 1}`)
})

test('forged_shape: a get with an extra key or a wrong type, a message the page sends, and a non-object are ignored; a height with an extra key does not grow the frame', async t => {
  const r = await open(t, {
    grants: GRANT_ITEMS,
    islands: [
      def(
        'probe',
        mod(
          `
          const send = m => parent.postMessage(m, '*')
          send({ culm: 1, t: 'get', id: 7, source: 'items', url: 'https://evil.example' })
          send({ culm: 1, t: 'get', id: '8', source: 'items' })
          send({ culm: 1, t: 'get', id: 9, source: ['items'] })
          send({ culm: 2, t: 'get', id: 10, source: 'items' })
          send({ culm: 1, t: 'rows', id: 11, rows: [] })
          send({ culm: 1, t: 'init', settings: {}, look: {}, size: {} })
          send({ t: 'get', id: 12, source: 'items' })
          send({ culm: 1, t: 'height', h: '900' })
          send({ culm: 1, t: 'height', h: 900, x: 1 })
          send('get'); send(null); send([1])
          await sleep(400)
          // the control: the right shape is answered
          const ok = await settle(ctx.load('items'), ${WAIT})
          await sleep(200)
          // 1: something answered a forged message (its id is 7 to 12 or it is none of the real ones)
          R((late.length ? 1 : 0) | (ok === 'rows' ? 4 : 0))
        `,
          `
          const late = []
          addEventListener('message', e => {
            const d = e.data
            if (d && d.culm === 1 && (d.t === 'rows' || d.t === 'err') && d.id >= 7 && d.id <= 12) late.push(d.id)
          })
        `,
        ),
      ),
    ],
  })
  await r.p.evaluate(`__culm.set('token', 't-1')`)
  await wake(r.p)
  assert.equal(await report(r.p, 'probe'), 4)
  assert.equal(
    seen(r.api, '/items').length,
    1,
    'only the control reached the backend',
  )
  // the frame never grew to a forged height, only to its own report
  assert.deepEqual(await heights(r.p, 'probe'), ['104'])
})

test('foreign_sender: a frame the page did not write gets no reply, and nothing it sends reaches the backend or resizes another frame', async t => {
  const r = await open(t, {
    grants: GRANT_ITEMS,
    islands: [
      def(
        'probe',
        mod(
          `
          const rows = await ctx.load('items').catch(() => null)
          R(rows ? rows.length : 0)
        `,
          `
          // the same document in an iframe the test adds: its name says it is the foreigner, and it asks for what the real frame is granted
          if (window.name === 'foreign') {
            const heard = []
            addEventListener('message', e => heard.push(e.data))
            parent.postMessage({ culm: 1, t: 'get', id: 1, source: 'items' }, '*')
            parent.postMessage({ culm: 1, t: 'height', h: 900 }, '*')
            setTimeout(() => parent.postMessage({ foreign: heard.length }, '*'), 900)
          }
        `,
        ),
      ),
    ],
  })
  await r.p.evaluate(`__culm.set('token', 't-1')`)
  await wake(r.p)
  assert.equal(await report(r.p, 'probe'), 3, 'the real frame works')
  await r.p.evaluate(`
    const real = ${frame('probe')}
    const c = document.createElement('iframe')
    c.setAttribute('sandbox', 'allow-scripts')
    c.name = 'foreign'
    c.srcdoc = real.srcdoc
    c.height = 50
    document.body.append(c)
  `)
  await until(r.p, `__foreign.length`, 'the foreigner to report')
  assert.deepEqual(await r.p.evaluate(`__foreign`), [0], 'it heard nothing')
  assert.equal(seen(r.api, '/items').length, 1, 'only the real frame asked')
  assert.deepEqual(await heights(r.p, 'probe'), ['103'])
})

test('granted_source_works: a granted source returns rows, and the backend call carries the key that the frame never saw', async t => {
  const r = await open(t, {
    grants: GRANT_ITEMS,
    islands: [
      def(
        'probe',
        mod(
          `
          const rows = await ctx.load('items')
          // the rows, and the number of them; 16: anything the frame was ever sent holds the key
          R(rows.length + (heard.some(leaks) || leaks(rows) ? 16 : 0))
        `,
          `
          const heard = []
          addEventListener('message', e => heard.push(e.data))
        `,
        ),
      ),
    ],
  })
  await signedIn(r.p)
  await wake(r.p)
  assert.equal(await report(r.p, 'probe'), 3)
  const calls = seen(r.api, '/items')
  assert.equal(calls.length, 1)
  assert.equal(calls[0]!.auth, 'Bearer t-1')
})

for (const [size, cap] of [
  [{ h: 120, maxH: 800 }, 800],
  [{ h: 300, maxH: 2000 }, 900],
  [{ h: 1200, maxH: 2000 }, 1200],
] as const)
  test(`height_only_grows_to_cap: 10, 900 and 100000 leave a frame of ${JSON.stringify(size)} at ${cap}, min(max(size.h, 900), maxH), and a value that is not a growth changes nothing`, async t => {
    const r = await open(t, {
      islands: [
        def(
          'probe',
          mod(`
          for (const h of [10, 0, -5, NaN, 900, 100000, Infinity, 600])
            parent.postMessage({ culm: 1, t: 'height', h }, '*')
        `),
          size,
        ),
      ],
    })
    await wake(r.p)
    await sleep(900)
    // the page sets the height once, to the cap, and not at all when the frame already has it: no smaller report, no larger one, shrinks and non-numbers were refused
    assert.deepEqual(
      await heights(r.p, 'probe'),
      cap > size.h ? [String(cap)] : [],
    )
    assert.equal(
      await r.p.evaluate(`${frame('probe')}.getBoundingClientRect().height`),
      cap,
    )
  })

test('mounts_when_near: the frame mounts with settings, look and size once it is near the screen, and hears when its size changes', async t => {
  const r = await open(t, {
    islands: [
      def(
        'probe',
        mod(`
          const ok = typeof s.target === 'string' && s.target.startsWith('http://localhost')
          const look = ctx.look && /^#[0-9a-f]{6}$/i.test(ctx.look.brand) && /^#[0-9a-f]{6}$/i.test(ctx.look.ink) && /^#[0-9a-f]{6}$/i.test(ctx.look.bg)
          let sized = false
          // its own report changes the size of the frame, which the page tells it
          ctx.on('size', () => { if (!sized) { sized = true; R(300) } })
          // 1: settings, 2: look, 4: a size, 8: no site value in reach
          R((ok ? 1 : 0) | (look ? 2 : 0) | (ctx.size && ctx.size.w > 0 ? 4 : 0) | (!('get' in ctx) && !('set' in ctx) ? 8 : 0))
        `),
      ),
    ],
  })
  // far below the screen: the frame document has loaded and run (loading=lazy does not hold a srcdoc frame back), the island has not mounted
  await until(r.p, `__hello > 0`, 'the frame to say hello')
  await sleep(300)
  assert.deepEqual(await heights(r.p, 'probe'), [])
  assert.equal(
    await r.p.evaluate(`${frame('probe')}.getAttribute('height')`),
    '50',
  )
  await wake(r.p)
  await until(
    r.p,
    `+${frame('probe')}.getAttribute('height') === 400`,
    'the size message',
  )
  assert.deepEqual(await heights(r.p, 'probe'), ['115', '400'])
})

test('grant_is_per_island: a source granted to one island is not read by another, whoever asks', async t => {
  const r = await open(t, {
    grants: [{ island: 'alpha', source: 'items' }],
    islands: [
      def(
        'alpha',
        mod(`
          const rows = await ctx.load('items').catch(() => null)
          R(rows ? rows.length : 0)
        `),
      ),
      def(
        'beta',
        mod(`
          // 1: err (what it must get), 2: rows (the grant of another island read), 3: no answer
          const got = await settle(ctx.load('items'), ${WAIT})
          R(got === 'err' ? 1 : got === 'rows' ? 2 : 3)
        `),
      ),
    ],
  })
  await r.p.evaluate(`__culm.set('token', 't-1')`)
  await wake(r.p)
  assert.equal(
    await report(r.p, 'alpha'),
    3,
    'the granted island gets its rows',
  )
  assert.equal(await report(r.p, 'beta'), 1, 'the other island gets err')
  assert.equal(
    seen(r.api, '/items').length,
    1,
    'only the granted island reached the backend',
  )
})

test('get_is_limited: 300 requests for a granted source from one frame make one backend call, and a later one still works', async t => {
  const r = await open(t, {
    grants: GRANT_ITEMS,
    islands: [
      def(
        'probe',
        mod(`
          const all = await Promise.all(Array.from({ length: 300 }, () => settle(ctx.load('items'))))
          const rows = all.filter(x => x === 'rows').length
          // asked again at once, after the answer: still inside the second, so none is answered
          const soon = await Promise.all([1, 2, 3].map(() => settle(ctx.load('items'))))
          await sleep(1300)
          const later = await settle(ctx.load('items'))
          // rows is 1; 4: a request after the pause is answered; 8: one inside the second was
          R(rows | (later === 'rows' ? 4 : 0) | (soon.includes('rows') ? 8 : 0))
        `),
      ),
    ],
  })
  await r.p.evaluate(`__culm.set('token', 't-1')`)
  await wake(r.p)
  assert.equal(await report(r.p, 'probe'), 5)
  assert.equal(seen(r.api, '/items').length, 2)
})

// OWNER ITEM for the stage 5 exit record. Off unless CULM_WEBRTC_PROBE=1: it launches Chromium without the two flags of the driver that hide WebRTC.
test(
  'webrtc_probe: with the driver flags that hide WebRTC removed, a frame under its own policy sends a STUN packet; with them, none',
  { skip: process.env.CULM_WEBRTC_PROBE !== '1' },
  async t => {
    const { createSocket } = await import('node:dgram')
    const udp = createSocket('udp4')
    await new Promise<void>(r => udp.bind(0, '127.0.0.1', r))
    t.after(() => udp.close())
    let packets = 0
    udp.on('message', () => void packets++)
    const port = udp.address().port
    const probe = (launch?: OpenOptions) =>
      open(t, {
        launch,
        islands: [
          def(
            'probe',
            mod(`
            const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:127.0.0.1:${port}' }] })
            pc.createDataChannel('x')
            await pc.setLocalDescription(await pc.createOffer())
            await sleep(2500)
            R(0)
          `),
          ),
        ],
      })
    const masked = await probe()
    await wake(masked.p)
    await report(masked.p, 'probe')
    assert.equal(packets, 0, 'the driver as it is launched hides WebRTC')
    const open_ = await probe({
      dropArgs: [
        '--dns-prefetch-disable',
        '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
      ],
    })
    await wake(open_.p)
    await report(open_.p, 'probe')
    assert.ok(packets > 0, 'without them the frame reaches a UDP listener')
  },
)
