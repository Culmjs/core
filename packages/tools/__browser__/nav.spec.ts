import { GPU_BROWSER } from './fixtures/gpu.ts'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { readFile, writeFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import test, { type TestContext } from 'node:test'
import {
  API_VERSION,
  compileSite,
  createRegistry,
  policyHeader,
  type Data,
  type Node,
  type SiteDocument,
} from '@culmjs/core'
import {
  itemsRegistry,
  node,
  pressTool,
  siteWith,
  text,
} from '../../core/__tests__/kit.ts'
import { edit, siteFolder } from '../__tests__/cuj/kit.ts'
import { buildSite } from '../src/build/bundle.ts'
import { startDev } from '../src/dev/server.ts'
import { openProject } from '../src/folder/project.ts'
import { openBrowser, type Page } from '../src/measure/browser.ts'
import { leave, untilPage as until } from './fixtures/until.ts'
import { MIME } from '../src/shared.ts'
import { startBackend } from './fixtures/backend.ts'

const registry = createRegistry({ gpu: { enabled: true } })
const links = {
  page: (slug: string) => (slug === '/' ? '/' : `${slug}/`),
  file: (id: string) => `/f/${id}`,
  form: () => '/_forms',
}

const go = (id: string, label: string, slug: string): Node => ({
  id,
  kind: 'button',
  name: id,
  slot: {},
  props: { label, link: { page: slug } },
})
const mailTo = (id: string): Node => ({
  id,
  kind: 'button',
  name: id,
  slot: {},
  props: { label: 'Write', link: { email: 'hi@example.com' } },
})
const spacer = (id: string): Node => ({
  ...node(id, 'box'),
  style: { base: { height: { n: 1500, unit: 'px' } } },
})
/** A tab state and the one button that flips it. */
const tabs = (): Node => ({
  ...node('tabs', 'column', [
    {
      id: 'flip',
      kind: 'button',
      name: 'flip',
      slot: {},
      props: { label: 'Flip' },
      on: [{ on: 'click', do: { toggle: 'menu' } }],
    },
  ]),
  state: [{ name: 'menu', values: 'on-off', initial: 'off' }],
})
const shows = (value: string): Node =>
  text('shown', '', {
    props: {
      level: 'p',
      runs: [{ text: '', bind: { from: 'value', field: value } }],
    },
  })

const page = (
  id: string,
  slug: string,
  title: string,
  children: Node[],
  inMenu = false,
) => ({
  id,
  title,
  slug,
  icon: 'info',
  on: true,
  inMenu,
  inFooter: false,
  root: { ...node(`${id}root`, 'column', children) },
})

/** A site of pages that swap: every page of it has the header (the links and a shown value), so they all load the same script files. */
function site(more: Partial<SiteDocument> = {}): SiteDocument {
  const doc = siteWith([text('home', 'Home page'), spacer('s1')], {
    title: 'Home',
    values: [{ name: 'q', type: 'text', initial: '', keep: 'view' }],
    navigation: 'swap',
    ...more,
  })
  doc.header.children = [
    shows('q'),
    go('lhome', 'Home', '/'),
    go('labout', 'About', '/about'),
    go('lstates', 'States', '/states'),
    go('lmail', 'Mail', '/mail'),
    go('lcontact', 'Contact', '/contact'),
    go('lgpu', 'GPU', '/gpu'),
  ]
  const gpu = node('hero', 'column', [text('herotext', 'Hero')])
  gpu.motion = { trigger: 'enter-view', gpu: 'contours' }
  gpu.style = { base: { height: { n: 400, unit: 'px' }, bg: '#383838' } }
  doc.pages.push(
    page('about', '/about', 'About', [
      text('abouttext', 'About page'),
      spacer('s2'),
    ]),
    page('states', '/states', 'States', [tabs()]),
    page('mail', '/mail', 'Mail', [
      text('mailtext', 'Mail page'),
      mailTo('m1'),
    ]),
    page('contact', '/contact', 'Contact', [
      text('contacttext', 'Contact page'),
      mailTo('m2'),
    ]),
    page('gpu', '/gpu', 'GPU', [text('gputext', 'GPU page'), gpu]),
  )
  return doc
}

type Rig = {
  p: Page
  origin: string
  hits: string[]
  /** Another tab of the same browser, with the same storage. */
  tab: (path: string) => Promise<Page>
  /** What the server does with every request from now on: cut it off, or answer that there is nothing to show. */
  fail: (how: 'cut' | 'nothing') => void
}
async function open(
  t: TestContext,
  doc: SiteDocument,
  start = '/',
  reg = registry,
  /** What a host that rewrites the pages it serves does to one. */
  rewrite: (path: string, body: string) => string = (_p, b) => b,
  data?: Data,
  /** What the `n`th request for a path meets: a 503, a wait in ms, or a wait until the test lets it go. */
  trouble?: (
    path: string,
    n: number,
  ) => 'fail' | number | Promise<unknown> | undefined,
): Promise<Rig & { built: ReturnType<typeof compileSite> }> {
  const built = compileSite(doc, { registry: reg, links, data })
  assert.deepEqual(built.problems, [])
  const files = new Map(built.files.map(f => [f.path, f.content]))
  const header = policyHeader(built)
  const hits: string[] = []
  let failing: 'cut' | 'nothing' | undefined
  const server = createServer(async (req, res) => {
    if (failing === 'cut') return void req.socket.destroy()
    if (failing) return void res.writeHead(204).end()
    let path = new URL(req.url!, 'http://x').pathname
    if (path.endsWith('/')) path += 'index.html'
    hits.push(path)
    const met = trouble?.(path, hits.filter(h => h === path).length)
    if (met === 'fail') return void res.writeHead(503).end()
    if (met) await (typeof met === 'number' ? sleep(met) : met)
    const body = files.get(path.slice(1))
    if (path === '/favicon.ico') return void res.writeHead(204).end()
    if (body === undefined) return void res.writeHead(404).end()
    res
      .setHeader('content-type', MIME[extname(path)] ?? 'text/html')
      .setHeader('content-security-policy', header)
      // each page with the rule its host would read
      .setHeaders(
        new Map(
          built.cache
            ?.filter(c => c.path === req.url)
            .map(c => ['cache-control', c.value]),
        ),
      )
      .end(rewrite(path, body))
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
  // full Chromium holds back the timers of a tab that is not in front, for up to a minute
  const b = await openBrowser({
    addArgs: [
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows',
      '--js-flags=--expose-gc',
      ...GPU_BROWSER.addArgs,
    ],
    initScript: `if(location.pathname==='/gpu/'){${GPU_BROWSER.initScript}}`,
  })
  assert.ok(b.ok, JSON.stringify(b))
  t.after(() => b.browser.close())
  const tab = async (path: string) => {
    const p = await b.browser.newPage()
    t.after(() => p.close())
    await p.unblock()
    await p.setViewport(1280, 900)
    await p.setReducedMotion(false)
    assert.deepEqual(await p.goto(origin + path, 30_000), { ok: true })
    return p
  }
  return {
    p: await tab(start),
    origin,
    hits,
    built,
    tab,
    fail: x => (failing = x),
  }
}

/** Waits for the picture of the page that a swap shows while it animates: the pointer is on that, not on the page. */
const transitionEnd = (p: Page) =>
  until(
    p,
    `!document.getAnimations().some(a=>(a.effect.pseudoElement||'').startsWith('::view-transition'))`,
    'the transition to end',
  )
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
/** Clicks the header link to `slug`, and waits until the page says `copy`. */
async function visit(p: Page, href: string, copy: string) {
  await p.evaluate(`document.querySelector('a[href="${href}"]').click()`)
  await until(
    p,
    `document.querySelector('main')?.textContent.includes(${JSON.stringify(copy)})`,
  )
}
/** A mark on the window that only a swap (no new document) keeps. */
const mark = (p: Page) => p.evaluate(`window.__same=1`)
const same = (p: Page) => p.evaluate<boolean>(`window.__same===1`)

test('values_survive: a view value set on one page is still set after a swap, and gone after a reload', async t => {
  const { p } = await open(t, site())
  await mark(p)
  await p.evaluate(`__culm.set('q','kept')`)
  assert.equal(
    await p.evaluate(`document.querySelector('[data-v-text=q]').textContent`),
    'kept',
  )
  await visit(p, '/about/', 'About page')
  assert.ok(await same(p), 'a swap, not a load')
  assert.equal(await p.evaluate(`__culm.get('q')`), 'kept')
  // the new page shows it too, and so does the page mirror
  assert.equal(
    await p.evaluate(`document.querySelector('[data-v-text=q]').textContent`),
    'kept',
  )
  assert.equal(
    await p.evaluate(`document.documentElement.getAttribute('data-v-q')`),
    'kept',
  )
  assert.equal(await p.evaluate(`document.title`), 'About · Ada')
  await p.evaluate(`location.reload()`)
  await until(p, `window.__same===undefined && window.__culm`)
  assert.equal(await p.evaluate(`__culm.get('q')`), '')
  assert.deepEqual(p.errors, [])
})

test('address_gives_value: the first request has the value of the address, once, on a visit and after a swap; a wrong one is not taken', async t => {
  const reg = createRegistry({ gpu: { enabled: true } })
  reg.use({
    name: 'feed',
    version: 1,
    api: [API_VERSION],
    runs: ['build'],
    trust: 'declarative',
    sources: [{ name: 'feed', fields: { title: 'text' }, sample: [] }],
  } as never)
  const doc = site({
    values: [
      { name: 'q', type: 'text', initial: '', keep: 'view' },
      {
        name: 'parcel',
        type: 'text',
        initial: '',
        keep: 'tab',
        query: 'n',
        pattern: 'PW-[0-9]{4}',
      },
    ],
    backends: [{ name: 'api', url: '/api' }],
    liveSources: [{ name: 'track', backend: 'api', path: '/track' }],
  })
  doc.pages[1]!.root.children!.push({
    ...node('steps', 'list', [node('step', 'box', [text('steptext', 'x')])]),
    repeat: { source: 'feed' },
    live: {
      source: 'track',
      load: 'view',
      send: { n: { value: 'parcel' } },
      rows: 'rows',
    },
  } as Node)
  const { p, origin } = await open(t, doc, '/about/?n=PW-4471', reg)
  // the browser lists a request once it is answered: wait for all that are due, then look whether more come
  const asked = async (due: number) => {
    const list = `performance.getEntriesByType('resource').map(e => e.name).filter(n => n.includes('/api/')).map(n => new URL(n).search)`
    await until(p, `${list}.length>=${due}`)
    await sleep(600)
    return p.evaluate<string[]>(list)
  }
  assert.deepEqual(await asked(1), ['?n=PW-4471'])
  await visit(p, '/', 'Home page')
  await mark(p)
  await p.evaluate(
    `(a => { a.href = '/about/?n=PW-2085'; a.click() })(document.querySelector('a[href="/about/"]'))`,
  )
  await until(p, `document.querySelector('main').textContent.includes('About')`)
  assert.ok(await same(p))
  assert.deepEqual(await asked(2), ['?n=PW-4471', '?n=PW-2085'])
  assert.ok((await p.goto(origin + '/about/?n=PW-1<b>', 10000)).ok)
  assert.deepEqual(await asked(1), ['?n=PW-2085'])
})

test('live_blocks_leave: the lists of the pages left behind are let go, also one whose answer has come before its minute is over', async t => {
  const reg = createRegistry({ gpu: { enabled: true } })
  reg.use({
    name: 'feed',
    version: 1,
    api: [API_VERSION],
    runs: ['build'],
    trust: 'declarative',
    sources: [{ name: 'feed', fields: { title: 'text' }, sample: [] }],
  } as never)
  const api = await startBackend()
  t.after(() => api.close())
  const doc = site({
    backends: [{ name: 'api', url: api.url }],
    liveSources: [{ name: 'orders', backend: 'api', path: '/orders' }],
  })
  doc.pages[1]!.root.children!.push({
    ...node('orders', 'list', [node('order', 'box', [text('ordertext', 'x')])]),
    repeat: { source: 'feed' },
    live: { source: 'orders', load: 'view', rows: 'rows' },
  } as Node)
  const { p } = await open(t, doc, '/', reg)
  await mark(p)
  await p.evaluate(`window.__lists=[]`)
  for (let i = 0; i < 25; i++) {
    await visit(p, '/about/', 'About page')
    await until(p, `document.querySelector('main [data-s-live=ready]')`)
    await p.evaluate(
      `__lists.push(new WeakRef(document.querySelector('main [data-l]')))`,
    )
    await visit(p, '/', 'Home page')
  }
  assert.ok(await same(p))
  let kept = 25
  // the browser may hold the last page or two for a while, whatever the scripts do
  for (const from = performance.now(); kept > 2; await sleep(100)) {
    kept = await p.evaluate<number>(
      `gc({type:'major',execution:'async'}).then(()=>__lists.filter(x=>x.deref()).length)`,
    )
    if (performance.now() - from > 15_000) break
  }
  assert.ok(kept < 3, `${kept} of 25 lists are still in memory`)
  assert.deepEqual(p.errors, [])
})

test('go_to_keeps_view_value: a sign-in that stores a view key and goes to a page arrives signed in, with no new document', async t => {
  const api = await startBackend()
  t.after(() => api.close())
  const doc = site({
    backends: [{ name: 'api', url: api.url }],
    liveSources: [
      { name: 'login', backend: 'api', path: '/login', method: 'POST' },
    ],
    values: [
      { name: 'q', type: 'text', initial: '', keep: 'view' },
      {
        name: 'token',
        type: 'text',
        initial: '',
        keep: 'view',
        secret: { backend: 'api' },
      },
    ],
  })
  doc.pages[0]!.root.children!.push({
    id: 'signin',
    kind: 'form',
    name: 'signin',
    slot: {},
    live: {
      source: 'login',
      load: 'submit',
      send: { password: { field: 'pw' } },
      then: [{ store: 'token', field: 'token' }, { goTo: 'about' }],
    },
    children: [
      {
        id: 'pw',
        kind: 'field',
        name: 'pw',
        slot: {},
        props: { key: 'pw', input: 'password' },
      },
    ],
  })
  const { p, origin } = await open(t, doc)
  await mark(p)
  await p.evaluate(
    `const f=document.querySelector('[data-key=pw]');f.value='ok';f.form.requestSubmit()`,
  )
  await until(
    p,
    `document.querySelector('main')?.textContent.includes('About page')`,
  )
  assert.equal(await p.evaluate('location.href'), `${origin}/about/`)
  assert.ok(await same(p), 'a swap, not a load')
  assert.equal(await p.evaluate(`__culm.get('token')`), 'set')
  assert.equal(
    await p.evaluate(`document.documentElement.getAttribute('data-v-token')`),
    'set',
  )
  // the link the script clicked is not left in the page
  assert.equal(
    await p.evaluate(`document.querySelectorAll('body>a').length`),
    0,
  )
  assert.deepEqual(p.errors, [])
})

test('states_work_after_swap: a click trigger toggles once per click, however often its page was swapped in', async t => {
  const { p } = await open(t, site())
  await mark(p)
  const tab = `document.querySelector('[data-s-menu]').getAttribute('data-s-menu')`
  const flip = `[...document.querySelectorAll('button')].find(b=>b.textContent==='Flip').click()`
  await visit(p, '/states/', 'Flip')
  assert.ok(await same(p))
  assert.equal(await p.evaluate(tab), 'off')
  await p.evaluate(flip)
  assert.equal(await p.evaluate(tab), 'on')
  await p.evaluate(flip)
  assert.equal(await p.evaluate(tab), 'off')
  // away, and back again: the new page has its own listeners, and no earlier ones survive
  await visit(p, '/about/', 'About page')
  await visit(p, '/states/', 'Flip')
  await p.evaluate(flip)
  assert.equal(await p.evaluate(tab), 'on')
  await visit(p, '/about/', 'About page')
  await visit(p, '/states/', 'Flip')
  await p.evaluate(flip)
  assert.equal(await p.evaluate(tab), 'on')
  assert.ok(await same(p))
  assert.deepEqual(p.errors, [])
})

/** One click on the page body, and how many times `closest` ran: one per listener that reads the target (the navigation script's and each email one). */
const listeners = (p: Page) =>
  p.evaluate<number>(`(()=>{
    const c=Element.prototype.closest;let n=0;
    Element.prototype.closest=function(...a){n++;return c.apply(this,a)};
    document.querySelector('main').click();
    Element.prototype.closest=c;return n})()`)

test('email_listener_once: after three swaps one click reaches one email handler, from a page with mail or without', async t => {
  for (const start of ['/', '/mail/']) {
    const { p } = await open(t, site(), start)
    await mark(p)
    const hasMail = start === '/mail/'
    for (const [href, copy] of [
      ['/contact/', 'Contact page'],
      ['/about/', 'About page'],
      ['/mail/', 'Mail page'],
    ] as const)
      await visit(p, href, copy)
    assert.ok(await same(p), start)
    // the navigation script's own listener and the one email listener of each event
    assert.equal(
      await listeners(p),
      2,
      start + (hasMail ? ' (loaded with mail)' : ''),
    )
    // and the address works: a mail link is made real by its handler
    await p.evaluate(`document.querySelector('a[data-u]').click()`)
    assert.equal(
      await p.evaluate(
        `document.querySelector('a[data-u]').getAttribute('href')`,
      ),
      'mailto:hi@example.com',
    )
    assert.deepEqual(p.errors, [], start)
  }
})

/** A column of three buttons named `<id>1` to `<id>3` with `keys`, for the pages of a swapping site. */
const keysMenu = (id: string): Node => ({
  ...node(
    id,
    'column',
    [1, 2, 3].map(n => ({
      ...node(`${id}${n}`, 'button'),
      props: { label: `${id}${n}` },
    })),
  ),
  props: { keys: 'arrows' },
})
/** Focuses the button named `who`, presses a trusted ArrowDown and says which button has the focus. */
async function arrowFrom(p: Page, who: string) {
  await p.evaluate(
    `[...document.querySelectorAll('button')].find(b => b.textContent.trim() === ${JSON.stringify(who)}).focus()`,
  )
  await p.key('ArrowDown', true)
  await p.key('ArrowDown', false)
  return p.evaluate<string>(`document.activeElement.textContent.trim()`)
}

test('email_words: the words of a hidden address are the address as the page loads, and after a swap, with no address in the link', async t => {
  const mail = text('addr', '', {
    props: {
      level: 'p',
      runs: [{ text: 'hi@example.com', link: { email: 'hi@example.com' } }],
    },
  })
  const doc = site()
  doc.pages.find(p => p.id === 'mail')!.root.children!.push(mail)
  for (const start of ['/', '/mail/']) {
    const { p } = await open(t, doc, start)
    if (start === '/') await visit(p, '/mail/', 'Mail page')
    assert.deepEqual(
      await p.evaluate(
        `(() => { const a = document.querySelector('main p a[data-u]'); return [a.textContent, a.getAttribute('href')] })()`,
      ),
      ['hi@example.com', '#'],
      start,
    )
  }
})

test('keys_listener_once: a menu with `keys` on two pages that swap: after three swaps no keydown listener was added, and one arrow key moves focus one item', async t => {
  const doc = site()
  doc.pages[0]!.root.children!.push(keysMenu('hm'))
  doc.pages[1]!.root.children!.push(keysMenu('am'))
  const { p } = await open(t, doc)
  await mark(p)
  // every keydown listener put on the document from here on (the email script's go through its own property, which a swap may hide)
  await p.evaluate(`(() => {
    const add = EventTarget.prototype.addEventListener
    window.__keydown = 0
    EventTarget.prototype.addEventListener = function (type, ...rest) {
      if (this === document && type === 'keydown') window.__keydown++
      return add.call(this, type, ...rest)
    }
  })()`)
  for (const [href, copy] of [
    ['/about/', 'About page'],
    ['/', 'Home page'],
    ['/about/', 'About page'],
  ] as const)
    await visit(p, href, copy)
  assert.ok(await same(p), 'swapped, not reloaded')
  assert.equal(await p.evaluate(`window.__keydown`), 0)
  assert.equal(await arrowFrom(p, 'am1'), 'am2')
  assert.deepEqual(p.errors, [])
})

test('keys_after_mail: a swap from a page with a hidden address, or through one, to a page with `keys` still moves focus with the arrow keys', async t => {
  for (const route of [
    ['/mail/', '/about/'],
    ['/', '/mail/', '/about/'],
    ['/', '/contact/', '/mail/', '/about/'],
  ]) {
    const doc = site()
    doc.pages[1]!.root.children!.push(keysMenu('am'))
    const { p } = await open(t, doc, route[0])
    await mark(p)
    for (const href of route.slice(1))
      await visit(
        p,
        href,
        {
          '/mail/': 'Mail page',
          '/contact/': 'Contact page',
          '/about/': 'About page',
        }[href]!,
      )
    assert.ok(await same(p), route.join(' '))
    assert.equal(await arrowFrom(p, 'am1'), 'am2', route.join(' '))
    assert.deepEqual(p.errors, [], route.join(' '))
  }
})

test('hover_after_swap: a page swapped in with a button that opens its layer on hover opens it once, also after a page that has one', async t => {
  const doc = site()
  const tip = (id: string): Node[] => [
    {
      ...go(`${id}b`, 'Tip', '/'),
      props: {
        label: 'Tip',
        opens: `${id}l`,
        command: 'toggle-popover',
        openOn: 'hover',
      },
    },
    {
      ...node(`${id}l`, 'column', [text(`${id}t`, 'Words')]),
      props: { layer: 'popover-auto' },
    },
  ]
  doc.pages[0]!.root.children!.unshift(...tip('h'))
  doc.pages[1]!.root.children!.unshift(...tip('a'))
  const { p } = await open(t, doc)
  await mark(p)
  const shown = `document.querySelector('main :popover-open')?.textContent==='Words'`
  for (const to of ['', '/about/', '/']) {
    if (to) await visit(p, to, to === '/' ? 'Home page' : 'About page')
    const [x, y] = await p.evaluate<[number, number]>(
      `(r=>[r.x+r.width/2,r.y+r.height/2])(document.querySelector('main [data-hover]').getBoundingClientRect())`,
    )
    // while a swap still animates, the pointer is on the picture of the page; Chrome 159's headless shell sends no event when that ends, so the pointer moves after it
    await transitionEnd(p)
    await p.pointer(1270, 890)
    await p.pointer(x, y)
    await until(p, shown)
    await p.pointer(1270, 890)
    await until(p, `!document.querySelector(':popover-open')`)
  }
  assert.ok(await same(p))
  assert.deepEqual(p.errors, [])
})

const act = (id: string, d: object, props: Node['props'] = {}): Node => ({
  ...node(id, 'button'),
  props: { label: id, ...props },
  on: [{ on: 'click', do: d }] as Node['on'],
})
const bar = (id: string): Node => ({
  ...node(id, 'box'),
  style: { base: { height: { n: 4, unit: 'px' } } },
  on: [{ on: 'scroll', do: { progress: 'page' } }] as Node['on'],
})
const listOf = (id: string, more: Partial<Node> = {}): Node => ({
  ...node(id, 'list', [
    {
      ...node(`${id}it`, 'column', [
        text(`${id}tt`, '', {
          props: {
            level: 'p',
            runs: [{ text: '', bind: { from: 'item', field: 'title' } }],
          },
        }),
      ]),
      bind: { tag: { from: 'item', field: 'themes' } },
    },
  ]),
  repeat: { source: 'items' },
  props: {},
  ...more,
})
const TOOL_ROWS = {
  rows: {
    items: [
      { title: 'One', themes: ['a'] },
      { title: 'Two', themes: ['b'] },
      { title: 'Three', themes: ['a'] },
    ],
  },
} as unknown as Data
/** A page for each tools file: `/` has page.js, `/list` list-tools.js, `/both` tools.js, and `/plain` none. */
function toolSite(): SiteDocument {
  const doc = siteWith(
    [
      text('home', 'Home page'),
      act('dark1', { scheme: 'dark' }),
      act('flip1', { scheme: 'toggle' }),
      act('copy1', { copy: 'home' }, { done: 'Copied' }),
      bar('bar1'),
      spacer('s1'),
    ],
    { title: 'Home', navigation: 'swap' },
  )
  doc.header.children = [
    go('lhome', 'Home', '/'),
    go('llist', 'List', '/list'),
    go('lboth', 'Both', '/both'),
    go('lplain', 'Plain', '/plain'),
  ]
  const lists = (n: number): Node[] => [
    listOf(`rows${n}`, { props: { chunk: 1 } }),
    act(`more${n}`, { more: `rows${n}` }),
    act(`fa${n}`, { filter: `rows${n}` }, { tag: 'a' }),
    act(`fall${n}`, { filter: `rows${n}` }),
    listOf(`turned${n}`, { props: { chunk: 1 } }),
    act(`turn${n}`, { turn: `turned${n}`, by: 1 }),
  ]
  doc.pages.push(
    page('list', '/list', 'List', [
      text('listtext', 'List page'),
      ...lists(2),
      spacer('s2'),
    ]),
    page('both', '/both', 'Both', [
      text('both', 'Both page'),
      act('dark3', { scheme: 'dark' }),
      act('flip3', { scheme: 'toggle' }),
      act('copy3', { copy: 'both' }, { done: 'Copied' }),
      bar('bar3'),
      ...lists(3),
      spacer('s3'),
    ]),
    page('plain', '/plain', 'Plain', [
      text('plaintext', 'Plain page'),
      spacer('s4'),
    ]),
  )
  return doc
}
const id = (i: string) => `document.getElementById('w-${i}')`
/** The button whose words are `label`: a button has no id of its own unless something names it. */
const button = (label: string) =>
  `[...document.querySelectorAll('main button')].find(b=>b.textContent===${JSON.stringify(label)})`
const schemeNow = `/s-scheme-(\\w+)/.exec(document.querySelector('.s-site').className)[1]`
const rowsShown = (list: string) =>
  `[...${id(list)}.children].filter(r=>!r.hidden).map(r=>r.textContent).join()`
/** The page half on the open page `n`: a press flips the scheme once and copies once, and the bar follows the scroll. */
async function pageTools(p: Page, n: number, words: string) {
  await until(p, `${button(`dark${n}`)}.hasAttribute('aria-pressed')`, 'wired')
  // with no choice made the page follows the computer, which may be a dark one
  const was = await p.evaluate<string>(
    `(s => s !== 'auto' ? s : matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')(${schemeNow})`,
  )
  await p.evaluate(`${button(`flip${n}`)}.click()`)
  const is = await p.evaluate<string>(schemeNow)
  assert.equal(is, was === 'dark' ? 'light' : 'dark', 'one press flips once')
  assert.equal(
    await p.evaluate(`document.documentElement.style.colorScheme`),
    is,
  )
  assert.equal(
    await p.evaluate(`${button(`dark${n}`)}.getAttribute('aria-pressed')`),
    String(is === 'dark'),
  )
  await p.evaluate(`window.__copies=[];${button(`copy${n}`)}.click()`)
  await until(p, button('Copied'))
  assert.deepEqual(await p.evaluate(`window.__copies`), [words])
  const width = `parseFloat(document.querySelector('[data-s-on="scroll:progress:page"]').style.width)`
  assert.equal(await p.evaluate(width), 0)
  await p.evaluate(`scrollTo(0,300)`)
  await until(p, `${width}>0`, 'progress')
  await p.evaluate(`scrollTo(0,0)`)
}
/** The list half on the open page `n`: more, filter and turn each act once for one press. */
async function listTools(p: Page, n: number) {
  await until(p, `${button(`fall${n}`)}.getAttribute('aria-pressed')`, 'wired')
  await until(p, `${rowsShown(`rows${n}`)}==='One'`)
  await p.evaluate(`${button(`more${n}`)}.click()`)
  assert.equal(await p.evaluate(rowsShown(`rows${n}`)), 'One,Two')
  await p.evaluate(`${button(`fa${n}`)}.click()`)
  assert.equal(await p.evaluate(rowsShown(`rows${n}`)), 'One')
  assert.equal(await p.evaluate(`location.hash`), '#tag=a')
  assert.equal(await p.evaluate(rowsShown(`turned${n}`)), 'One')
  await p.evaluate(`${button(`turn${n}`)}.click()`)
  assert.equal(await p.evaluate(rowsShown(`turned${n}`)), 'Two')
}
const COPIES = `window.__copies=[];Object.defineProperty(navigator,'clipboard',{value:{writeText:t=>(window.__copies.push(t),Promise.resolve())}})`

/** Keeps the name of each script file once it has run: its `load` comes right after. Added before the listeners are counted. */
const RAN = `window.__ran=[];document.addEventListener('load',e=>{if(e.target.src)window.__ran.push(e.target.src.split('/').pop())},true)`
const ran = (p: Page, file: string) =>
  until(p, `window.__ran.includes('${file}')`, `${file} to run`)

test('tools_after_swap: scheme, copy, progress, filter, more and turn work with each tools file, loaded with the page or added by a swap, and nothing is wired twice', async t => {
  const pages = [
    ['/', 'Home page', 'page.js'],
    ['/list/', 'List page', 'list-tools.js'],
    ['/both/', 'Both page', 'tools.js'],
  ] as const
  const works = async (p: Page, i: number) => {
    if (i !== 1) await pageTools(p, i + 1, pages[i]![1])
    if (i !== 0) await listTools(p, i + 1)
  }
  // each page opened first, then the two others by a swap, in both orders
  for (const order of [
    [0, 1, 2],
    [1, 2, 0],
    [2, 0, 1],
    [0, 2, 1],
  ]) {
    const first = pages[order[0]!]!
    const { p, built, hits } = await open(
      t,
      toolSite(),
      first[0],
      itemsRegistry(),
      undefined,
      TOOL_ROWS,
      // the list's file comes after its page works, when the file for both is there already
      path => (path === '/_culm/list-tools.js' ? 300 : undefined),
    )
    for (const [path, , file] of pages) {
      const html = built.files.find(
        f => f.path === `${path.slice(1)}index.html`,
      )!.content
      assert.match(html, /<html[^>]* data-n="1"/)
      assert.deepEqual(
        [...html.matchAll(/src="\/_culm\/([\w-]+\.js)"/g)]
          .map(m => m[1])
          .sort(),
        ['nav.js', file].sort(),
      )
    }
    await p.evaluate(COPIES)
    await p.evaluate(RAN)
    await mark(p)
    // every listener on the window or the document that is added from here on; on the prototype, since a swap takes back what is set on the document itself
    await p.evaluate(
      `window.__added=[];const a=EventTarget.prototype.addEventListener;EventTarget.prototype.addEventListener=function(...x){if(this===document||this===window||this===undefined)window.__added.push(x[0]);return a.apply(this,x)}`,
    )
    await works(p, order[0]!)
    for (const i of order.slice(1)) {
      await visit(p, pages[i]![0], pages[i]![1])
      await works(p, i)
      // a page whose buttons another file wired works before its own file has come, and that file adds its listeners when it does
      await ran(p, pages[i]![2])
    }
    const added = await p.evaluate(`window.__added.join()`)
    // round again, through a page with none
    await visit(p, '/plain/', 'Plain page')
    assert.equal(
      await p.evaluate(`document.documentElement.style.colorScheme`),
      '',
      'a page with no scheme button stands as it was built',
    )
    for (const i of order) {
      await visit(p, pages[i]![0], pages[i]![1])
      await works(p, i)
    }
    assert.equal(
      await p.evaluate(`window.__added.join()`),
      added,
      'a swap adds no listener to the window or the document',
    )
    assert.deepEqual(
      await p.evaluate(`window.__ran`),
      order.slice(1).map(i => pages[i]![2]),
      'each added file ran once',
    )
    assert.ok(await same(p), 'one document throughout')
    for (const [, , file] of pages)
      assert.equal(hits.filter(h => h === `/_culm/${file}`).length, 1, file)
    assert.deepEqual(p.errors, [])
    await p.close()
  }
})

test('tools_file_on_its_way: a tools file that is still loading while the page changes again and again is asked for once, runs once, and one press acts once', async t => {
  // with the file for both there first, so the list works while its own file is on its way, and with none
  for (const start of ['/both/', '/plain/']) {
    const file = Promise.withResolvers<void>()
    const { p, hits } = await open(
      t,
      toolSite(),
      start,
      itemsRegistry(),
      undefined,
      TOOL_ROWS,
      path => (path === '/_culm/list-tools.js' ? file.promise : undefined),
    )
    await mark(p)
    await p.evaluate(COPIES)
    await p.evaluate(RAN)
    await visit(p, '/list/', 'List page')
    await visit(p, '/plain/', 'Plain page')
    // a second change starts while the first is fetched, waits for its transition, or has just been made
    for (const [i, gap] of [0, 5, 10, 20, 40, 80].entries()) {
      await p.evaluate(`document.querySelector('a[href="/list/"]').click()`)
      await sleep(gap)
      // not the page it is on: the browser loads that one again
      if (i % 2) await visit(p, '/plain/', 'Plain page')
      else await visit(p, '/', 'Home page')
    }
    await visit(p, '/list/', 'List page')
    const runs = `window.__ran.filter(f=>f==='list-tools.js').length`
    assert.equal(await p.evaluate(runs), 0, 'still on its way')
    file.resolve()
    await ran(p, 'list-tools.js')
    await listTools(p, 2)
    await visit(p, '/both/', 'Both page')
    await listTools(p, 3)
    await pageTools(p, 3, 'Both page')
    assert.equal(hits.filter(h => h === '/_culm/list-tools.js').length, 1)
    assert.equal(await p.evaluate(runs), 1)
    assert.ok(await same(p))
    assert.deepEqual(p.errors, [])
    await p.close()
  }
})

test('tools_file_fails_once: a tools file that failed is asked for again on the next page that needs it, a slow one is asked for once, and the last of two quick clicks wins', async t => {
  const { p, hits } = await open(
    t,
    toolSite(),
    '/',
    itemsRegistry(),
    undefined,
    TOOL_ROWS,
    // the first request for the list's file fails, and the one for both is slow
    (path, n) =>
      path === '/_culm/list-tools.js' && n === 1
        ? 'fail'
        : path === '/_culm/tools.js'
          ? 600
          : undefined,
  )
  const asked = (f: string) => hits.filter(h => h === `/_culm/${f}`).length
  await mark(p)
  await visit(p, '/list/', 'List page')
  await until(
    p,
    `!document.querySelector('script[src="/_culm/list-tools.js"]')`,
    'the failed tag to go',
  )
  assert.equal(asked('list-tools.js'), 1)
  await visit(p, '/plain/', 'Plain page')
  await visit(p, '/list/', 'List page')
  await listTools(p, 2)
  assert.equal(asked('list-tools.js'), 2)
  // two quick clicks, while the file of the first is on its way
  await visit(p, '/both/', 'Both page')
  await p.evaluate(
    `document.querySelector('a[href="/plain/"]').click();document.querySelector('a[href="/list/"]').click()`,
  )
  await until(
    p,
    `document.querySelector('main').textContent.includes('List page')`,
  )
  await listTools(p, 2)
  await visit(p, '/both/', 'Both page')
  await listTools(p, 3)
  assert.equal(asked('tools.js'), 1)
  assert.ok(await same(p))
  assert.deepEqual(
    p.errors.filter(e => !e.includes('list-tools.js')),
    [],
  )
})

test('tools_way_back: the scheme stays from page to page, and going back finds the filter in the address and the place', async t => {
  const { p } = await open(
    t,
    toolSite(),
    '/both/',
    itemsRegistry(),
    undefined,
    TOOL_ROWS,
  )
  await mark(p)
  await until(p, `${button('dark3')}.hasAttribute('aria-pressed')`)
  await p.evaluate(`${button('dark3')}.click()`)
  await p.evaluate(`${button('fa3')}.click();${button('more3')}.click()`)
  assert.equal(await p.evaluate(rowsShown('rows3')), 'One,Three')
  await p.evaluate(`scrollTo(0,250)`)
  await visit(p, '/', 'Home page')
  assert.equal(await p.evaluate(schemeNow), 'dark')
  assert.equal(
    await p.evaluate(`${button('dark1')}.getAttribute('aria-pressed')`),
    'true',
  )
  await p.evaluate(`history.back()`)
  await until(
    p,
    `document.querySelector('main').textContent.includes('Both page')&&${rowsShown('rows3')}==='One'`,
    'the filter is back; the rows more had shown are not kept',
  )
  assert.equal(await p.evaluate(`location.hash`), '#tag=a')
  assert.equal(await p.evaluate(`scrollY`), 250)
  assert.equal(await p.evaluate(schemeNow), 'dark')
  await p.evaluate(`location.hash='#tag='`)
  await until(p, `${button('fall3')}.getAttribute('aria-pressed')==='true'`)
  assert.ok(await same(p))
  assert.deepEqual(p.errors, [])
})

test('pattern_after_swap: a page with no script swaps to one with a pattern that follows the pointer, and back', async t => {
  const dots: Node = {
    ...node('dots', 'box', [
      text('about', 'About page'),
      go('tohome', 'Home', '/'),
    ]),
    props: {
      pattern: { tile: 'dots', color: 'ink', strength: 10, cursor: 'glow' },
    },
  }
  const plain = siteWith(
    [text('home', 'Home page'), go('toabout', 'About', '/about')],
    { navigation: 'swap' },
  )
  const { p, built } = await open(t, {
    ...plain,
    pages: [...plain.pages, page('about', '/about', 'About', [dots])],
  })
  const html = (path: string) => built.files.find(f => f.path === path)!.content
  assert.ok(!html('index.html').includes('<script>'))
  assert.ok(html('about/index.html').includes('<script>'))
  await mark(p)
  await visit(p, '/about/', 'About page')
  await transitionEnd(p)
  await p.pointer(200, 60)
  await until(
    p,
    `document.querySelector('[data-s-pattern]').style.getPropertyValue('--mx')!==''`,
    'the pattern to follow the pointer',
  )
  await visit(p, '/', 'Home page')
  assert.ok(await same(p))
  assert.deepEqual(p.errors, [])
})

test('gpu_page_full_load: a link to a page with a GPU effect loads in full, the canvas draws, and going back is clean', async t => {
  const { p, built } = await open(t, site())
  const gpuHtml = built.files.find(f => f.path === 'gpu/index.html')!.content
  assert.match(gpuHtml, /<html[^>]* data-n="0"/)
  await mark(p)
  await visit(p, '/about/', 'About page')
  assert.ok(await same(p))
  await leave(p, `document.querySelector('a[href="/gpu/"]').click()`)
  await until(
    p,
    `location.pathname==='/gpu/' && window.__same===undefined`,
    'a new document',
  )
  await until(p, `document.querySelectorAll('[data-gpu-painted]').length===1`)
  assert.equal(
    await p.evaluate(`document.querySelectorAll('canvas').length`),
    1,
  )
  // back lands on the page that was swapped in; its links swap again
  await leave(p, `history.back()`)
  await until(
    p,
    `location.pathname==='/about/' && document.querySelector('main')?.textContent.includes('About page')`,
  )
  await mark(p)
  await visit(p, '/states/', 'Flip')
  assert.ok(await same(p))
  assert.deepEqual(p.errors, [])
})

test('tool_page_swap: a page with a tool changes in place, and its table and script come with it', async t => {
  const reg = createRegistry({ gpu: { enabled: true } })
  reg.use({
    name: 'agent',
    version: 1,
    api: [API_VERSION],
    runs: ['build', 'browser'],
    trust: 'in-page',
    toolScript: { code: 'void 0', table: 2 },
  })
  const doc = site({ agents: { tools: true } })
  doc.pages.find(p => p.id === 'mail')!.root.children!.push(pressTool('press'))
  const { p, built } = await open(t, doc, '/', reg)
  const html = (path: string) => built.files.find(f => f.path === path)!.content
  assert.match(html('mail/index.html'), /<html[^>]* data-n="1"/)
  assert.match(html('mail/index.html'), /id="culm-tools"/)
  await mark(p)
  await visit(p, '/about/', 'About page')
  assert.ok(await same(p), 'about swapped in')
  const tools = () =>
    p.evaluate<number[]>(
      `[document.querySelectorAll('.s-site #culm-tools').length, document.querySelectorAll('script[src="/_culm/agent.js"]').length]`,
    )
  assert.deepEqual(await tools(), [0, 0])
  await visit(p, '/mail/', 'Mail page')
  assert.deepEqual(await tools(), [1, 1])
  // the table goes with its page, and the script stays
  await visit(p, '/about/', 'About page')
  assert.deepEqual(await tools(), [0, 1])
  await visit(p, '/mail/', 'Mail page')
  assert.deepEqual(await tools(), [1, 1])
  assert.ok(await same(p), 'one document throughout')
  assert.deepEqual(p.errors, [])
})

test('focus_and_scroll: a swap puts focus on the new main and the scroll at the top, and back restores it', async t => {
  const { p } = await open(t, site())
  await p.evaluate(`window.scrollTo(0,600)`)
  await until(p, `scrollY===600`)
  await mark(p)
  await visit(p, '/about/', 'About page')
  assert.ok(await same(p))
  assert.equal(
    await p.evaluate(`document.activeElement===document.querySelector('main')`),
    true,
  )
  assert.equal(await p.evaluate(`scrollY`), 0)
  await p.evaluate(`history.back()`)
  await until(
    p,
    `location.pathname==='/' && document.querySelector('main')?.textContent.includes('Home page')`,
  )
  await until(p, `scrollY===600`)
  assert.ok(await same(p))
  assert.equal(await p.evaluate(`document.title`), 'Home · Ada')
  // forward again
  await p.evaluate(`history.forward()`)
  await until(
    p,
    `document.querySelector('main')?.textContent.includes('About page')`,
  )
  assert.equal(await p.evaluate(`scrollY`), 0)
  assert.deepEqual(p.errors, [])
})

test('scroll_place: after a swap, Back within the page, a reload and Forward each find the place the visitor left', async t => {
  const { p } = await open(t, site())
  const at = (path: string, y: number) =>
    until(p, `location.pathname==='${path}'&&Math.round(scrollY)===${y}`)
  const step = (by: number) => p.evaluate(`history.go(${by})`)
  // resolves once the browser has told the page that the scroll is over, as it does before a visitor can press Back
  const scrollTo = (y: number) =>
    p.evaluate(
      `new Promise(r=>{addEventListener('scrollend',r,{once:true});scrollTo(0,${y})})`,
    )
  await mark(p)
  await scrollTo(500)
  await visit(p, '/about/', 'About page')
  await p.evaluate(
    `document.querySelector('main').insertAdjacentHTML('beforeend','<p id="sec">Section</p><div style="height:1500px"></div><a href="#sec" id="go"></a>')`,
  )
  await scrollTo(300)
  await p.evaluate(`document.getElementById('go').click()`)
  await until(p, `location.hash==='#sec'&&scrollY>600`)
  const down = await p.evaluate<number>(`Math.round(scrollY)`)
  await step(-1)
  await until(p, `!location.hash`)
  await at('/about/', 300)
  await step(1)
  await at('/about/', down)
  // a place the visitor scrolled to after the link counts more than what the link names
  await scrollTo(600)
  await visit(p, '/states/', 'Flip')
  await step(-1)
  await at('/about/', 600)
  await step(-1)
  await at('/about/', 300)
  // forward to a page that was left by a step back; scrolling is no entry of the history, which a tag manager would count as a view
  await p.evaluate(
    `window.__wrote=0;for(const k of ['pushState','replaceState']){const f=history[k];history[k]=function(...a){window.__wrote++;return f.apply(this,a)}}`,
  )
  await scrollTo(700)
  assert.equal(await p.evaluate(`window.__wrote`), 0)
  await step(-1)
  await at('/', 500)
  await step(1)
  await at('/about/', 700)
  assert.ok(await same(p))
  await leave(p, `location.reload()`)
  await until(p, `!window.__same&&document.readyState==='complete'`)
  await at('/about/', 700)
  // the places outlive the document
  await step(-1)
  await at('/', 500)
  await scrollTo(400)
  await leave(p, `window.__same=1;location.reload()`)
  await until(p, `!window.__same&&document.readyState==='complete'`)
  await at('/', 400)
  await step(1)
  await at('/about/', 700)
  assert.deepEqual(p.errors, [])
})

test('back_after_host_error: a step back that ends at an error page of the host, and the next steps show the right pages', async t => {
  let down = false
  const { p } = await open(
    t,
    site(),
    '/',
    registry,
    undefined,
    undefined,
    path => (down && path === '/about/index.html' ? 'fail' : undefined),
  )
  await visit(p, '/about/', 'About page')
  await visit(p, '/states/', 'Flip')
  const step = (by: number) => leave(p, `history.go(${by})`)
  const failed = `location.pathname==='/about/'&&!document.querySelector('main')`
  const home = `location.pathname==='/'&&document.querySelector('main')?.textContent.includes('Home page')`
  down = true
  await step(-1)
  await until(p, failed)
  await step(-1)
  await until(p, home, 'the page before the error page')
  await step(1)
  await until(p, failed)
  await step(1)
  await until(
    p,
    `location.pathname==='/states/'&&document.querySelector('main')?.textContent.includes('Flip')`,
    'the page after the error page',
  )
})

test('relative_addresses: a swap to a page two levels deeper loads what the page names by a relative address from its own address', async t => {
  const doc = site()
  doc.pages.push(page('deep', '/a/b', 'Deep', [text('deeptext', 'Deep page')]))
  doc.header.children!.push(go('ldeep', 'Deep', '/a/b'))
  // Culm writes root addresses; a host that rewrites the pages it serves may write one that is relative to the page
  const { p, hits } = await open(t, doc, '/', registry, (path, body) =>
    path === '/a/b/index.html'
      ? body.replace('</main>', '<img src="pics/a1.png" alt=""></main>')
      : body,
  )
  await visit(p, '/a/b/', 'Deep page')
  for (let i = 0; i < 100 && !hits.some(h => h.endsWith('.png')); i++)
    await sleep(20)
  assert.deepEqual(
    hits.filter(h => h.endsWith('.png')),
    ['/a/b/pics/a1.png'],
    'the image is asked for from the address of the page that names it, not the one the visitor left',
  )
  assert.equal(await p.evaluate(`location.pathname`), '/a/b/')
})

test('swap_page_settings: pages that differ in dnsPrefetch and cache swap in place; the first page keeps its tags, and each page its own cache rule', async t => {
  const doc = site({ dnsPrefetch: true, cache: 600 })
  const outside = (id: string, host: string): Node => ({
    ...go(id, host, '/'),
    props: { label: host, link: { url: `https://${host}/` } },
  })
  doc.pages[0]!.root.children!.push(outside('o1', 'one.example'))
  const about = doc.pages.find(x => x.slug === '/about')!
  about.root.children!.push(outside('o2', 'two.example'))
  about.dnsPrefetch = false
  about.cache = false
  const { p, hits } = await open(t, doc)
  const tags = () =>
    p.evaluate<string[]>(
      `[...document.querySelectorAll('link[rel=dns-prefetch],meta[http-equiv=x-dns-prefetch-control]')].map(e=>e.href||e.content)`,
    )
  const asked = (path: string) => hits.filter(h => h === path).length
  for (const [first, want] of [
    ['/', ['https://one.example/']],
    ['/about/', ['off']],
  ] as const) {
    if (first !== '/') {
      await leave(p, `location.reload()`)
      await until(
        p,
        `window.__same===undefined && document.readyState==='complete'`,
      )
    }
    assert.deepEqual(await tags(), want, first)
    await mark(p)
    const before = [asked('/index.html'), asked('/about/index.html')]
    for (let i = 0; i < 2; i++)
      for (const [href, copy] of first === '/'
        ? [
            ['/about/', 'About page'],
            ['/', 'Home page'],
          ]
        : [
            ['/', 'Home page'],
            ['/about/', 'About page'],
          ]) {
        await visit(p, href!, copy!)
        assert.ok(await same(p), `${href} is swapped in`)
        assert.deepEqual(await tags(), want, href)
      }
    // home may be kept for 600 s, and about is asked for at every visit
    assert.deepEqual(
      [asked('/index.html'), asked('/about/index.html')],
      [before[0], before[1]! + 2],
    )
    if (first === '/') await visit(p, '/about/', 'About page')
  }
  assert.deepEqual(p.errors, [])
})

test('swap_during_transition: a swap that starts while the last one is still animating skips it without a page error', async t => {
  const { p } = await open(t, site())
  // the first transition's ready promise stays pending until released, as it does on a slow machine before its first frame
  await p.evaluate(`window.__hold=[];
    const real=document.startViewTransition.bind(document)
    document.startViewTransition=cb=>real(()=>Promise.resolve(cb()).then(()=>new Promise(r=>__hold.push(r))))`)
  await mark(p)
  await visit(p, '/about/', 'About page')
  await p.evaluate(`history.back()`)
  await until(
    p,
    `document.querySelector('main')?.textContent.includes('Home page')`,
  )
  await p.evaluate(`__hold.forEach(r=>r())`)
  assert.ok(await same(p))
  assert.deepEqual(p.errors, [])
})

test('swap_throws_no_rejection: a swap whose update throws leaves no unhandled rejection and loads the page in full', async t => {
  const { p } = await open(t, site())
  await mark(p)
  // `pushState` throws inside the transition's callback, so `ready`, `finished` and `updateCallbackDone` all reject
  await p.evaluate(`sessionStorage.setItem('bad','');sessionStorage.setItem('vt','')
    addEventListener('unhandledrejection',e=>sessionStorage.setItem('bad',sessionStorage.getItem('bad')+e.reason))
    const real=document.startViewTransition.bind(document)
    // only the callback is wrapped: a handler on \`finished\` here would take the rejection nav.js must take
    document.startViewTransition=cb=>real(()=>{try{return cb()}catch(e){sessionStorage.setItem('vt','threw');throw e}})
    history.pushState=()=>{throw new Error('refused')}`)
  await leave(p, `document.querySelector('a[href="/about/"]').click()`)
  await until(
    p,
    `!window.__same&&document.querySelector('main')?.textContent.includes('About page')`,
  )
  assert.equal(await p.evaluate(`sessionStorage.getItem('vt')`), 'threw')
  assert.equal(await p.evaluate(`sessionStorage.getItem('bad')`), '')
})

test('swap_without_site: a page with no site element, or no style, is loaded in full with one step in the history', async t => {
  for (const cut of [
    (b: string) => b.replace('class="s-site ', 'class="'),
    (b: string) => b.replace(/<style>.*?<\/style>/s, ''),
  ]) {
    const { p } = await open(t, site(), '/', registry, (path, b) =>
      path.startsWith('/about') ? cut(b) : b,
    )
    await mark(p)
    await p.evaluate(`sessionStorage.setItem('pushed','0')
      const real=history.pushState.bind(history)
      history.pushState=(...a)=>{sessionStorage.setItem('pushed','1');real(...a)}`)
    const before = await p.evaluate<number>(`history.length`)
    await leave(p, `document.querySelector('a[href="/about/"]').click()`)
    await until(
      p,
      `!window.__same&&document.querySelector('main')?.textContent.includes('About page')`,
    )
    assert.equal(await p.evaluate(`sessionStorage.getItem('pushed')`), '0')
    assert.equal(await p.evaluate(`history.length`), before + 1)
  }
})

test("swap_own_style: a swap puts the new page's own style in place of this page's own, when a host writes a style of its own first", async t => {
  // it reads a colour of Culm's, as a host that follows the theme does
  const first = '.host{color:var(--s-brand-l)}'
  const { p, built } = await open(t, site(), '/', registry, (_path, b) =>
    b.replace(/<style>/, `<style>${first}</style><style>`),
  )
  const own = (path: string) =>
    /<style>(.*?)<\/style>/s.exec(
      String(built.files.find(f => f.path === path)!.content),
    )![1]
  const styles = () =>
    p.evaluate<string[]>(
      `[...document.querySelectorAll('style')].map(s=>s.textContent)`,
    )
  assert.deepEqual(await styles(), [first, own('index.html')])
  await mark(p)
  await visit(p, '/about/', 'About page')
  assert.ok(await same(p))
  assert.deepEqual(await styles(), [first, own('about/index.html')])
  await p.evaluate(`history.back()`)
  await until(
    p,
    `document.querySelector('main')?.textContent.includes('Home page')`,
  )
  assert.ok(await same(p))
  assert.deepEqual(await styles(), [first, own('index.html')])
})

test('scripts_off: with JavaScript off every link still reaches its page', async t => {
  const { p, origin } = await open(t, site())
  await p.setScripts(false)
  const hrefs = await p.evaluate<string[]>(
    `[...document.querySelectorAll('header a')].map(a=>a.getAttribute('href'))`,
  )
  assert.deepEqual(hrefs, [
    '/',
    '/about/',
    '/states/',
    '/mail/',
    '/contact/',
    '/gpu/',
  ])
  const want: Record<string, string> = {
    '/': 'Home page',
    '/about/': 'About page',
    '/states/': 'Flip',
    '/mail/': 'Mail page',
    '/contact/': 'Contact page',
    '/gpu/': 'GPU page',
  }
  for (const href of hrefs) {
    assert.ok((await p.goto(origin + href, 10000)).ok, href)
    assert.ok(
      await p.evaluate(
        `document.querySelector('main')?.textContent.includes(${JSON.stringify(want[href])})`,
      ),
      href,
    )
  }
  await p.setScripts(true)
})

test('pictures_wait: the pictures of a page swapped in wait and come as on a page that was loaded, after a page whose script hides the listeners', async t => {
  const doc = site()
  const slide = (n: number): Node => ({
    ...node(`g${n}`, 'image'),
    props: { src: `/slide-${n}.png`, alt: '' },
    style: { base: { width: { n: 900, unit: 'px' }, aspect: 2 } },
  })
  doc.header.children!.push(go('lgallery', 'Gallery', '/gallery'))
  doc.pages.push(
    page('gallery', '/gallery', 'Gallery', [
      text('gtext', 'Gallery page'),
      {
        ...node('strip', 'row', [0, 1, 2, 3, 4, 5].map(slide)),
        style: { base: { overflow: 'scroll-x' } },
      },
    ]),
  )
  const { p, hits } = await open(t, doc, '/mail/')
  await mark(p)
  // the mail page's script is on the document now, so this swap hides `document.addEventListener`
  await visit(p, '/contact/', 'Contact page')
  await visit(p, '/gallery/', 'Gallery page')
  assert.ok(await same(p))
  const slides = () => hits.flatMap(h => /slide-(\d)/.exec(h)?.[1] ?? []).sort()
  await sleep(400)
  assert.ok(slides().includes('1') && !slides().includes('4'), slides().join())
  await p.evaluate(`document.querySelector('[data-near]').scrollLeft = 2 * 900`)
  await sleep(400)
  assert.ok(slides().includes('4'), slides().join())
  // and again, where the script has run
  await visit(p, '/about/', 'About page')
  const before = hits.length
  await visit(p, '/gallery/', 'Gallery page')
  await sleep(400)
  assert.ok(await same(p))
  assert.ok(!hits.slice(before).some(h => h.includes('slide-5')))
})

test('no_nav_no_bytes: a site without navigation has no nav file, and a site with it prices the file', () => {
  const plain = compileSite(site({ navigation: undefined }), {
    registry,
    links,
  })
  assert.deepEqual(plain.problems, [])
  assert.equal(
    plain.files.some(f => /nav\.js|data-n=/.test(f.path + f.content)),
    false,
  )
  assert.equal(
    plain.manifest.scripts.some(s => s.name === 'nav'),
    false,
  )
  assert.doesNotMatch(plain.policy, /connect-src 'self'/)
  const swap = compileSite(site(), { registry, links })
  assert.deepEqual(swap.problems, [])
  assert.ok(swap.files.some(f => f.path === '_culm/nav.js'))
  // six pages, one of them loaded in full: it never swaps, so it does not load the file
  assert.deepEqual(
    swap.manifest.scripts.find(s => s.name === 'nav')?.pages.length,
    5,
  )
  assert.equal(swap.files.filter(f => /data-n="0"/.test(f.content)).length, 1)
  assert.match(swap.policy, /connect-src 'self'/)
})

test('one_policy: the policy of every page of the site is the same string, and a swap leaves it', async t => {
  const { p, built } = await open(t, site())
  const metas = built.files
    .filter(f => f.path.endsWith('index.html'))
    .map(
      f =>
        /http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(
          f.content,
        )![1],
    )
  assert.equal(metas.length, 6)
  assert.equal(new Set(metas).size, 1)
  const before = await p.evaluate<string>(
    `document.querySelector('meta[http-equiv]').content`,
  )
  await visit(p, '/states/', 'Flip')
  assert.equal(
    await p.evaluate(`document.querySelector('meta[http-equiv]').content`),
    before,
  )
  // every page's inline script text was allowed by it: no violation in the run
  assert.deepEqual(p.errors, [])
})

test('a built fixture site with navigation swaps by its real addresses, behind a host that adds the slash', async t => {
  const dir = await siteFolder()
  await edit(dir, 'site.json', ['navigation'], 'swap')
  const built = await buildSite(await openProject(dir))
  assert.ok(built.ok, JSON.stringify(!built.ok && built.problems))
  assert.ok(built.files.includes('_culm/nav.js'))
  const files = new Map<string, Buffer>()
  for (const f of built.files)
    if (f !== '_headers') files.set(f, await readFile(join(built.out, f)))
  const header = /Content-Security-Policy: (.+)\n/.exec(
    await readFile(join(built.out, '_headers'), 'utf8'),
  )![1]
  const redirected: string[] = []
  const server = createServer((req, res) => {
    let path = new URL(req.url!, 'http://x').pathname
    // like GitHub Pages: `/menu` is moved to `/menu/`
    if (
      !path.endsWith('/') &&
      !extname(path) &&
      files.has(path.slice(1) + '/index.html')
    ) {
      redirected.push(path)
      return void res.writeHead(301, { location: path + '/' }).end()
    }
    if (path.endsWith('/')) path += 'index.html'
    // Chrome asks for the icon on its own, at a varying time: its 404 is not the site's
    if (path === '/favicon.ico') return void res.writeHead(204).end()
    const body = files.get(path.slice(1))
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
  assert.ok(b.ok)
  t.after(() => b.browser.close())
  const p = await b.browser.newPage()
  t.after(() => p.close())
  await p.unblock()
  await p.setViewport(1280, 900)
  assert.ok((await p.goto(origin + '/', 10000)).ok)
  assert.equal(await p.evaluate(`document.documentElement.dataset.n`), '1')
  await mark(p)
  const home = await p.evaluate<string>(`document.title`)
  await p.evaluate(`document.querySelector('a[href="/menu"]').click()`)
  await until(
    p,
    `location.pathname==='/menu/' && document.title!==${JSON.stringify(home)}`,
  )
  assert.ok(await same(p), 'swapped, not loaded')
  assert.ok(redirected.includes('/menu'))
  // every link of the page it landed on swaps too
  await p.evaluate(`document.querySelector('a[href="/about"]').click()`)
  await until(p, `location.pathname==='/about/'`)
  assert.ok(await same(p))
  await p.evaluate(`history.back()`)
  await until(p, `location.pathname==='/menu/'`)
  assert.ok(await same(p))
  assert.deepEqual(p.errors, [])

  // culm dev serves the same script and the same pages
  const dev = await startDev(dir, { port: 0 })
  t.after(() => dev.close())
  assert.ok((await p.goto(dev.url, 10000)).ok)
  await mark(p)
  await p.evaluate(`document.querySelector('a[href="/about"]').click()`)
  await until(p, `location.pathname==='/about'`)
  assert.ok(await same(p), 'swapped in dev')
  // the browser allows six connections to one server: each page used to open an event stream of its own, and the sixth change hung
  for (let n = 0; n < 5; n++)
    for (const to of ['/menu', '/about']) {
      await p.evaluate(`document.querySelector('a[href="${to}"]').click()`)
      await until(p, `location.pathname==='${to}'`, `change ${n} to ${to}`)
    }
  assert.ok(await same(p), 'ten more changes in dev')
  // and the one stream still says when a file is saved
  await edit(dir, 'site.json', ['title'], 'Saved while open')
  await until(p, `window.__same===undefined`, 'the reload after a save')
  // a site with no icon: culm dev answers Chrome's own icon request 404, as a host does
  const errors: string[] = p.errors
  const icon = `${dev.url.replace(/\/$/, '')}/favicon.ico`
  assert.deepEqual(
    errors.filter(e => !e.endsWith(icon)),
    [],
  )
})

test('persian_heading: a click on a link to a heading in Persian, on its page, from another and from the search, lands on it', async t => {
  const at = 'شروع-سریع'
  const title = {
    text: '',
    bind: { from: 'item', field: 'title' },
    bindHref: { from: 'item', field: 'url' },
  }
  const hit = { kind: 'text', props: { level: 'p', runs: [title] } }
  const search = {
    kind: 'column',
    children: [
      { id: 'q', kind: 'field', props: { input: 'search', label: 'Search' } },
      {
        kind: 'list',
        props: { search: { field: 'q' } },
        children: [{ kind: 'column', children: [hit] }],
      },
    ],
  }
  for (const navigation of ['swap', undefined]) {
    const dir = await siteFolder()
    if (navigation) await edit(dir, 'site.json', ['navigation'], navigation)
    await edit(
      dir,
      'site.json',
      ['pages'],
      ['home.json', 'menu.json', 'about.json', 'one.md', 'two.md'],
    )
    const tall = Array(60).fill('Words.').join('\n\n')
    await writeFile(
      join(dir, 'pages/one.md'),
      `---\ntitle: One\n---\n[here](#${at})\n\n${tall}\n\n## شروع سریع\n\n${tall}\n`,
    )
    await writeFile(
      join(dir, 'pages/two.md'),
      `---\ntitle: Two\n---\n[there](one.md#${encodeURIComponent(at)})\n\n\`\`\`culm\n${JSON.stringify(search)}\n\`\`\`\n`,
    )
    const dev = await startDev(dir, { port: 0 })
    t.after(() => dev.close())
    const b = await openBrowser()
    assert.ok(b.ok)
    t.after(() => b.browser.close())
    const p = await b.browser.newPage()
    await p.unblock()
    await p.setViewport(1280, 900)
    const press = async (words: string) => {
      const [x, y] = await p.evaluate<[number, number]>(
        `(r => [r.x + r.width / 2, r.y + r.height / 2])([...document.querySelectorAll('a')].find(a => a.textContent === '${words}').getBoundingClientRect())`,
      )
      await p.pointer(x, y, true)
      await until(
        p,
        `location.pathname === '/one' && decodeURIComponent(location.hash) === '#${at}' && scrollY > 500 && Math.abs(document.getElementById('${at}')?.getBoundingClientRect().top) < 200`,
      )
    }
    assert.ok((await p.goto(`${dev.url.replace(/\/$/, '')}/one`, 10000)).ok)
    await press('here')
    assert.ok((await p.goto(`${dev.url.replace(/\/$/, '')}/two`, 10000)).ok)
    await mark(p)
    await press('there')
    assert.equal(await same(p), navigation === 'swap')
    assert.ok((await p.goto(`${dev.url.replace(/\/$/, '')}/two`, 10000)).ok)
    await p.evaluate(
      `{ const q = document.querySelector('input[type=search]'); q.focus(); q.value = 'سریع'; q.dispatchEvent(new Event('input', { bubbles: true })) }`,
    )
    await until(
      p,
      `[...document.querySelectorAll('a')].some(a => a.textContent === 'شروع سریع')`,
    )
    await press('شروع سریع')
    assert.deepEqual(p.errors, [])
  }
})

/** Pages that keep values between visits, one that lives as long as its tab, and a secret. */
const kept = (more: Partial<SiteDocument> = {}) =>
  site({
    backends: [{ name: 'api', url: 'https://api.example' }],
    values: [
      { name: 'q', type: 'text', initial: '', keep: 'visits' },
      { name: 'n', type: 'number', initial: 1, keep: 'visits' },
      { name: 'on', type: 'boolean', initial: false, keep: 'visits' },
      { name: 'mine', type: 'text', initial: '', keep: 'tab' },
      {
        name: 'key',
        type: 'text',
        initial: '',
        keep: 'tab',
        secret: { backend: 'api' },
      },
    ],
    ...more,
  })
const values = (p: Page) =>
  p.evaluate<unknown[]>(`['q','n','on','mine'].map(n => __culm.get(n))`)
/** Long enough for a storage event to reach the other tab. */
const quiet = () => sleep(300)

test('tabs: a value kept between visits changes and clears in every open tab, after a swap too', async t => {
  const { p, tab } = await open(t, kept())
  const other = await tab('/')
  await p.evaluate(
    `__culm.set('q','red'), __culm.set('n',4), __culm.set('on',true), __culm.set('mine','a')`,
  )
  await until(other, `__culm.get('on') === true`)
  assert.deepEqual(await values(other), ['red', 4, true, ''])
  assert.equal(
    await other.evaluate(
      `document.querySelector('[data-v-text=q]').textContent + document.documentElement.getAttribute('data-v-q')`,
    ),
    'redred',
  )
  // a page that was swapped in hears it, and tells
  await mark(other)
  await visit(other, '/about/', 'About page')
  assert.ok(await same(other), 'a swap, not a load')
  await p.evaluate(`__culm.set('q','')`)
  await until(other, `__culm.get('q') === ''`)
  await other.evaluate(`__culm.set('q','blue')`)
  await until(p, `__culm.get('q') === 'blue'`)
  // the visitor, or another script, empties the storage
  await p.evaluate(`localStorage.clear()`)
  await until(other, `__culm.get('n') === 1`)
  assert.deepEqual(await values(other), ['', 1, false, ''])
  assert.deepEqual([...p.errors, ...other.errors], [])
})

test('tabs: a bound field that is typed in keeps its text, and one that is not follows', async t => {
  const doc = kept()
  const bound = (id: string): Node =>
    ({
      ...node(id, 'field'),
      props: { label: id, post: id, input: 'text' },
      bind: { value: { from: 'value', field: 'q' } },
    }) as Node
  doc.pages[0]!.root.children!.push({
    ...node('fm', 'form', [bound('typed'), bound('idle')]),
    props: { formId: 'F' },
  } as Node)
  const { p, tab } = await open(t, doc)
  const other = await tab('/')
  await other.evaluate(
    `(e => { e.focus(); document.execCommand('insertText', false, 'half a wo') })(document.querySelector('[name=typed]'))`,
  )
  await p.evaluate(`__culm.set('q','from the first tab')`)
  await until(other, `__culm.get('q') !== ''`)
  await until(
    other,
    `document.querySelector('[name=idle]').value === 'from the first tab'`,
  )
  assert.equal(
    await other.evaluate(`document.querySelector('[name=typed]').value`),
    'half a wo',
  )
  assert.equal(await other.evaluate(`document.activeElement.name`), 'typed')
  await p.evaluate(`__culm.set('q','')`)
  await until(other, `document.querySelector('[name=idle]').value === ''`)
  assert.equal(
    await other.evaluate(`document.querySelector('[name=typed]').value`),
    'half a wo',
  )
  assert.deepEqual([...p.errors, ...other.errors], [])
})

test('tabs: two tabs that write at once settle on one value and then write no more', async t => {
  const { p, tab } = await open(t, kept())
  const other = await tab('/')
  for (const x of [p, other])
    await x.evaluate(`(() => {
      window.__writes = 0
      for (const k of ['setItem', 'removeItem']) {
        const f = Storage.prototype[k]
        Storage.prototype[k] = function (...a) { window.__writes++; return f.apply(this, a) }
      }
    })()`)
  const burst = (who: string) =>
    `(async () => { for (let i = 0; i < 40; i++) { __culm.set('q', '${who}' + i); if (i % 8 === 7) await new Promise(r => setTimeout(r, 5)) } })()`
  await Promise.all([p.evaluate(burst('a')), other.evaluate(burst('b'))])
  await quiet()
  const writes = () =>
    Promise.all([p, other].map(x => x.evaluate<number>(`window.__writes`)))
  const before = await writes()
  await quiet()
  assert.deepEqual(await writes(), before, 'the tabs went quiet')
  const [a, b, stored] = [
    await p.evaluate(`__culm.get('q')`),
    await other.evaluate(`__culm.get('q')`),
    await p.evaluate(`JSON.parse(localStorage.getItem('culm-v-q'))`),
  ]
  assert.deepEqual([a, b], [stored, stored])
  assert.match(String(stored), /^[ab]\d+$/)
  // one change is one write in the tab that made it, and none that changes anything in the other
  await p.evaluate(`__culm.set('q','last')`)
  await until(other, `__culm.get('q') === 'last'`)
  await quiet()
  const after = await writes()
  assert.equal(after[0], before[0]! + 1)
  assert.ok(after[1]! <= before[1]! + 1)
  assert.deepEqual([...p.errors, ...other.errors], [])
})

test('tabs: damaged or foreign text in the storage changes nothing', async t => {
  const { p, tab } = await open(t, kept())
  const other = await tab('/')
  await p.evaluate(`__culm.set('q','good'), __culm.set('n',7)`)
  await until(other, `__culm.get('n') === 7`)
  for (const [name, bad] of [
    ['q', '{"a'],
    ['q', 'null'],
    ['q', '["x"]'],
    ['q', '12'],
    ['n', '"9"'],
    ['n', '1e999'],
    ['n', ''],
    ['on', '"true"'],
    ['nobody', '"x"'],
  ])
    await p.evaluate(
      `localStorage.setItem('culm-v-${name}', ${JSON.stringify(bad)})`,
    )
  // storage that is none of ours, and the wrong storage
  await p.evaluate(`localStorage.setItem('q', '"x"')`)
  await other.evaluate(
    `dispatchEvent(new StorageEvent('storage', { key: 'culm-v-q', newValue: '"x"', storageArea: sessionStorage }))`,
  )
  await quiet()
  assert.deepEqual(await values(other), ['good', 7, false, ''])
  // a good value after it is taken
  await p.evaluate(`localStorage.setItem('culm-v-q', '"better"')`)
  await until(other, `__culm.get('q') === 'better'`)
  assert.deepEqual([...p.errors, ...other.errors], [])
})

test('tabs: a browser that refuses the storage leaves each tab with its own value, and no error', async t => {
  const { p, tab } = await open(t, kept())
  const other = await tab('/')
  // full: the write fails, so the other tab hears nothing
  await p.evaluate(`(() => {
    const f = Storage.prototype.setItem
    window.__full = () => { Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError') } }
    window.__room = () => { Storage.prototype.setItem = f }
    __full()
    __culm.set('q', 'alone')
  })()`)
  await quiet()
  assert.equal(await p.evaluate(`__culm.get('q')`), 'alone')
  assert.equal(await other.evaluate(`__culm.get('q')`), '')
  // another value that changes, or an event of the other storage, does not take the value the tab could not store
  await other.evaluate(`__culm.set('n', 5)`)
  await until(p, `__culm.get('n') === 5`)
  assert.equal(await p.evaluate(`__culm.get('q')`), 'alone')
  await p.evaluate(
    `dispatchEvent(new StorageEvent('storage', { key: 'culm-v-q', storageArea: sessionStorage }))`,
  )
  assert.equal(await p.evaluate(`__culm.get('q')`), 'alone')
  // blocked: reading the storage itself throws
  await p.evaluate(`__room(), __culm.set('q', 'shared')`)
  await until(other, `__culm.get('q') === 'shared'`)
  await other.evaluate(
    `void Object.defineProperty(window, 'localStorage', { configurable: true, get() { throw new DOMException('no', 'SecurityError') } })`,
  )
  await p.evaluate(`__culm.set('q', 'later')`)
  await quiet()
  assert.equal(await other.evaluate(`__culm.get('q')`), 'shared')
  await other.evaluate(`__culm.set('q', 'own')`)
  assert.equal(await other.evaluate(`__culm.get('q')`), 'own')
  assert.deepEqual([...p.errors, ...other.errors], [])
})

test('tabs: a page where the name is another value is left alone, and a secret is never shared', async t => {
  // the pages of one address may come from two sites, or from two builds of one
  const swap = (path: string, body: string) =>
    path.startsWith('/about')
      ? body.replace('"q":["text","","visits"]', '"q":["number",3,"visits"]')
      : path.startsWith('/mail')
        ? body
            .replace('"q":["text","","visits"]', '"q":["text","","tab"]')
            // validation refuses this one: the script does not count on it
            .replace('"key":["text","","tab"', '"key":["text","","visits"')
        : body
  const { p, tab } = await open(t, kept(), '/', registry, swap)
  const other = await tab('/')
  const number = await tab('/about/')
  const own = await tab('/mail/')
  assert.equal(await number.evaluate(`__culm.get('q')`), 3)
  assert.match(
    await own.evaluate<string>(
      `document.getElementById('culm-live').textContent`,
    ),
    /"q":\["text","","tab"\].*"key":\["text","","visits","api"\]/,
  )
  await p.evaluate(`__culm.set('q','red')`)
  await until(other, `__culm.get('q') === 'red'`)
  await quiet()
  assert.equal(await number.evaluate(`__culm.get('q')`), 3)
  assert.equal(await own.evaluate(`__culm.get('q')`), '')
  // and it did not write its own over the text
  assert.equal(
    await p.evaluate(`localStorage.getItem('culm-v-q')`),
    JSON.stringify('red'),
  )
  await p.evaluate(`__culm.set('key','s3cret-token')`)
  await p.evaluate(`localStorage.setItem('culm-v-key', '"forged"')`)
  await quiet()
  for (const x of [other, number, own])
    assert.equal(
      await x.evaluate(`document.documentElement.getAttribute('data-v-key')`),
      'unset',
    )
  assert.ok(
    !(await p.evaluate<string>(`JSON.stringify({ ...localStorage })`)).includes(
      's3cret',
    ),
  )
  assert.deepEqual(
    [p, other, number, own].flatMap(x => x.errors),
    [],
  )
})

/** A page that lists what `/api/track` answers for the shared value `q`, on a site whose links load in full. */
const asking = () => {
  const reg = createRegistry({ gpu: { enabled: true } })
  reg.use({
    name: 'feed',
    version: 1,
    api: [API_VERSION],
    runs: ['build'],
    trust: 'declarative',
    sources: [{ name: 'feed', fields: { title: 'text' }, sample: [] }],
  } as never)
  const doc = kept({
    backends: [{ name: 'api', url: '/api' }],
    liveSources: [{ name: 'track', backend: 'api', path: '/track' }],
  })
  delete doc.navigation
  doc.pages[0]!.root.children!.push({
    ...node('steps', 'list', [node('step', 'box', [text('steptext', 'x')])]),
    repeat: { source: 'feed' },
    live: {
      source: 'track',
      load: 'view',
      send: { n: { value: 'q' } },
      rows: 'rows',
    },
  } as Node)
  return { doc, reg }
}
const asked = (p: Page) =>
  p.evaluate<string[]>(
    `performance.getEntriesByType('resource').map(e => new URL(e.name)).filter(u => u.pathname === '/api/track').map(u => u.search)`,
  )

test('tabs: a live block that sends a shared value asks again in every open tab, once for each change', async t => {
  const { doc, reg } = asking()
  const { p, tab } = await open(t, doc, '/', reg)
  const all = [p, await tab('/'), await tab('/')]
  /** Every tab has asked for these and, after the time in which one more would come, for no more. */
  const each = async (want: string[]) => {
    for (const x of all)
      await until(
        x,
        `performance.getEntriesByType('resource').filter(e => new URL(e.name).pathname === '/api/track').length >= ${want.length}`,
      )
    await sleep(1200)
    for (const x of all) assert.deepEqual(await asked(x), want)
  }
  await each(['?n='])
  await p.evaluate(`__culm.set('q','ada')`)
  await each(['?n=', '?n=ada'])
  // signed out in another tab than the one that signed in
  await all[1]!.evaluate(`__culm.set('q','')`)
  await each(['?n=', '?n=ada', '?n='])
})

/** A visitor's own press, on a place that holds nothing. */
const pressNothing = async (x: Page) => {
  assert.equal(
    await x.evaluate(
      `!!document.elementFromPoint(1270, 890)?.closest('a, button')`,
    ),
    false,
  )
  await x.pointer(1270, 890, true)
}

test('tabs: two tabs whose replies store different texts in one value settle, and ask again once a visitor acts', async t => {
  const { doc, reg } = asking()
  const list = doc.pages[0]!.root.children!.at(-1)!
  list.live = { ...list.live!, then: [{ store: 'q', field: 'q' }] }
  const { p, tab } = await open(t, doc, '/', reg)
  const other = await tab('/')
  const all = [p, other]
  // each tab's backend answers in the tab's own words, and late enough that a slow tab still finds "go" in the storage: the first a, the second b; "off" makes it answer nothing to store
  for (const [x, own] of [
    [p, 'a'],
    [other, 'b'],
  ] as const)
    await x.evaluate(
      `void (window.asks = [], window.fetch = async u => (asks.push(new URL(u, location).searchParams.get('n')), await new Promise(r => setTimeout(r, 300)), new Response(JSON.stringify({ rows: [], ...(!window.off && { q: '${own}' }) }))))`,
    )
  const asks = () => Promise.all(all.map(x => x.evaluate<string[]>(`asks`)))
  const now = () => Promise.all(all.map(x => x.evaluate(`__culm.get('q')`)))
  await p.evaluate(`__culm.set('q', 'go')`)
  await sleep(4000)
  const first = await asks()
  assert.ok(first.flat().length <= 8, JSON.stringify(first))
  assert.ok(first[1]!.includes('go'), 'the other tab asked for the new text')
  await sleep(1500)
  assert.deepEqual(await asks(), first, 'and then no more')
  const [a, b] = await now()
  assert.equal(a, b, 'both hold one text')
  // a text that was there before: the other tab takes it, and asks only once a visitor did something
  for (const x of all)
    await x.evaluate(`void (window.off = 1, asks.length = 0)`)
  const set = async (to: string) => {
    await p.evaluate(`__culm.set('q', '${to}')`)
    await sleep(700)
    assert.deepEqual(await now(), [to, to])
  }
  await set('new')
  await set('go')
  assert.deepEqual((await asks())[1], ['new'])
  // what a script presses is no visitor
  await p.evaluate(`document.body.click()`)
  await set('new')
  await set('go')
  assert.deepEqual((await asks())[1], ['new'])
  await p.pointer(5, 5, true)
  await set('new')
  await set('go')
  assert.deepEqual((await asks())[1], ['new', 'new', 'go'])
})

/** Rows of the person `q` names, as the tab's own backend gives them; with `window.mute` it never answers. */
const people = (x: Page) =>
  x.evaluate(
    `void (window.asks = [], window.fetch = (u, o) => { const n = new URL(u, location).searchParams.get('n'); asks.push(n); return window.mute ? new Promise(r => (window.answer = () => r(new Response(JSON.stringify({ rows: [{ title: n }] }))))) : Promise.resolve(new Response(JSON.stringify({ rows: n ? [{ title: n }, { title: n }] : [] }))) })`,
  )
const drawn = (x: Page) =>
  x.evaluate<[number, string]>(
    `(e => [[...e.children].filter(c => c.localName !== 'template').length, e.getAttribute('data-s-live')])(document.querySelector('[data-l]'))`,
  )

test('tabs: a sign-out always takes the rows off every tab, whoever signed in and wherever', async t => {
  const { doc, reg } = asking()
  const { p, tab } = await open(t, doc, '/', reg)
  const other = await tab('/')
  // a page of the same site that Culm did not build
  const login = await tab('/')
  await login.goto(
    (await p.evaluate<string>(`location.origin`)) + '/_culm/live.js',
    5000,
  )
  for (const x of [p, other]) await people(x)
  const says = async (who: string, want: [number, string]) => {
    for (const x of [p, other]) {
      await until(x, `__culm.get('q') === '${who}'`)
      // a tab in the background is slow
      for (let i = 0; i < 40 && `${await drawn(x)}` !== `${want}`; i++)
        await sleep(100)
      await sleep(400)
      assert.deepEqual(await drawn(x), want, who)
    }
  }
  const store = (who: string) =>
    login.evaluate(
      who
        ? `localStorage.setItem('culm-v-q', '"${who}"')`
        : `localStorage.removeItem('culm-v-q')`,
    )
  await p.evaluate(`__culm.set('q', 'Ada')`)
  await says('Ada', [2, 'ready'])
  await pressNothing(p)
  await p.evaluate(`__culm.set('q', '')`)
  await says('', [0, 'empty'])
  // from here on nobody touches a Culm page; more often than a value may come back
  for (const who of ['Ada', 'Grace', 'Ada', 'Grace', 'Ada']) {
    await store(who)
    await until(other, `__culm.get('q') === '${who}'`)
    await sleep(1200)
    await store('')
    await says('', [0, 'empty'])
  }
  // a list that waits for a press does not ask, and loses its rows: another person may be behind any change
  await pressNothing(other)
  await store('Ada')
  await says('Ada', [2, 'ready'])
  await other.evaluate(
    `void (document.querySelector('[data-l]')._c.load = 'submit', asks.length = 0)`,
  )
  await store('Bo')
  await until(other, `__culm.get('q') === 'Bo'`)
  assert.deepEqual(await drawn(other), [0, 'loading'])
  await store('')
  await until(other, `__culm.get('q') === ''`)
  await sleep(500)
  assert.deepEqual(await drawn(other), [0, 'loading'])
  assert.equal(await other.evaluate(`asks.length`), 0)
  await other.evaluate(
    `void (document.querySelector('[data-l]')._c.load = 'view')`,
  )
  // the rows go at once, also when the answer never comes, and an answer on its way to the old question draws nothing
  await pressNothing(other)
  await store('Ada')
  await says('Ada', [2, 'ready'])
  await other.evaluate(`void (window.mute = 1)`)
  await store('Grace')
  await until(other, `__culm.get('q') === 'Grace'`)
  assert.deepEqual(await drawn(other), [0, 'loading'])
  await until(other, `window.answer`)
  // the list asks again 300 ms after the next change, which puts an answer of its own there
  await other.evaluate(`void (window.old = answer)`)
  await store('')
  await until(other, `__culm.get('q') === ''`)
  await other.evaluate(`old()`)
  await sleep(50)
  assert.deepEqual(await drawn(other), [0, 'loading'])
})

/** Answers each request when the test says so: `reply(status)`, or a list of rows; 0 is a network that is gone. */
const held = (x: Page) =>
  x.evaluate(
    `void (window.asks = [], window.fetch = (u, o) => new Promise((ok, no) => asks.push({ o, reply: s => s ? ok(new Response(JSON.stringify({ rows: [{ title: 'a' }, { title: 'b' }] }), { status: s })) : no(TypeError('offline')) })))`,
  )

test('tabs: a list that a press loads through a POST draws no rows for a value that has changed since, and its write goes on', async t => {
  const { doc, reg } = asking()
  doc.liveSources![0]!.method = 'POST'
  const list = doc.pages[0]!.root.children!.at(-1)!
  list.live = { ...list.live!, load: 'trigger' }
  doc.pages[0]!.root.children!.push({
    ...node('find', 'button'),
    props: { label: 'Find' },
    on: [{ on: 'click', do: { load: 'steps' } }],
  } as Node)
  const { p, tab } = await open(t, doc, '/', reg)
  const other = await tab('/')
  await held(other)
  const store = async (who: string) => {
    await p.evaluate(`__culm.set('q', '${who}')`)
    await until(other, `__culm.get('q') === '${who}'`)
  }
  const press = () =>
    other.evaluate(
      `[...document.querySelectorAll('button')].find(b => b.textContent === 'Find').click()`,
    )
  const answer = async (status = 200) => {
    await other.evaluate(`asks.at(-1).reply(${status})`)
    await sleep(50)
    return drawn(other)
  }
  await store('Ada')
  // the first answer, and one while the rows of the first stand there; a sign-out, and another person
  for (const [rows, who] of [
    [0, ''],
    [2, ''],
    [2, 'Grace'],
  ] as const) {
    await store('Ada')
    if (rows) {
      await press()
      assert.deepEqual(await answer(), [2, 'ready'])
    }
    await press()
    await store(who)
    assert.deepEqual(await drawn(other), [0, 'sending'], who)
    assert.equal(await other.evaluate(`asks.at(-1).o.signal.aborted`), false)
    // the visitor learns how it ended
    assert.deepEqual(await answer(), [0, 'ready'], who)
  }
  // and that it failed
  await press()
  await store('')
  assert.deepEqual(await answer(500), [0, 'error'])
  // with no request on its way the rows go too, for another person as well
  await store('Ada')
  await press()
  assert.deepEqual(await answer(), [2, 'ready'])
  await store('Grace')
  assert.deepEqual(await drawn(other), [0, 'loading'])
  // the next press draws as ever
  await press()
  assert.deepEqual(await answer(), [2, 'ready'])
})

test('a sign-out takes the rows off at once in its own tab, whatever the next request brings', async t => {
  const { doc, reg } = asking()
  const { p } = await open(t, doc, '/', reg)
  await held(p)
  const ask = async (who: string) => {
    const n = await p.evaluate<number>(`asks.length`)
    await p.evaluate(`__culm.set('q', '${who}')`)
    const at = await drawn(p)
    await until(p, `asks.length > ${n}`)
    return at
  }
  for (const status of [400, 404, 500, 0]) {
    await ask('Ada')
    await p.evaluate(`asks.at(-1).reply(200)`)
    await sleep(50)
    assert.deepEqual(await drawn(p), [2, 'ready'])
    assert.equal((await ask(''))[0], 0, 'before the request')
    await p.evaluate(`asks.at(-1).reply(${status})`)
    await sleep(50)
    assert.deepEqual(await drawn(p), [0, 'error'], `${status}`)
  }
  // an answer to Ada that comes between the sign-out and the next request
  await ask('Ada')
  await p.evaluate(`__culm.set('q', ''); asks.at(-1).reply(200)`)
  await sleep(100)
  assert.equal((await drawn(p))[0], 0)
  // another text keeps the rows until its own answer, so a list that is searched does not blink
  await until(p, `asks.length === 10`)
  await ask('Ada')
  await p.evaluate(`asks.at(-1).reply(200)`)
  await sleep(50)
  assert.deepEqual(await ask('Bo'), [2, 'ready'])
})

test('tabs: a value that comes back too often leaves no rows of before, and a visitor brings them', async t => {
  const { doc, reg } = asking()
  const { p, tab } = await open(t, doc, '/', reg)
  const other = await tab('/')
  for (const x of [p, other]) await people(x)
  for (const who of ['Ada', 'Bo', 'Ada']) {
    await p.evaluate(`__culm.set('q', '${who}')`)
    await sleep(1500)
  }
  assert.deepEqual(await drawn(other), [0, 'error'])
  assert.equal(await other.evaluate(`__culm.get('q')`), 'Ada')
  await pressNothing(other)
  await sleep(300)
  assert.deepEqual(await drawn(other), [2, 'ready'])
  assert.equal(
    await other.evaluate(`document.querySelectorAll('[id="culm-t"]').length`),
    0,
  )
})

test('tabs: a value that came back too often is asked for when the visitor comes back to the tab, and after a minute', async t => {
  const { doc, reg } = asking()
  const { p, tab } = await open(t, doc, '/', reg)
  const other = await tab('/')
  await people(p)
  const often = async () => {
    for (const who of ['Ada', 'Bo', 'Ada']) {
      await other.evaluate(`__culm.set('q', '${who}')`)
      await until(p, `__culm.get('q') === '${who}'`)
      await sleep(600)
    }
  }
  await often()
  assert.deepEqual(await drawn(p), [0, 'error'])
  // the clock of the page, a minute on
  await p.evaluate(
    `void (performance.now = () => Performance.prototype.now.call(performance) + 61000)`,
  )
  await other.evaluate(`__culm.set('q', 'Bo')`)
  await until(p, `document.querySelector('[data-s-live=ready]')`)
  assert.deepEqual(await drawn(p), [2, 'ready'])
  await often()
  assert.deepEqual(await drawn(p), [0, 'error'])
  if (await p.evaluate<boolean>(`document.visibilityState === 'visible'`))
    return t.diagnostic('the headless shell hides no tab')
  // brings the tab to the front; the key itself is no act the script listens for
  await p.tab()
  await until(p, `document.querySelector('[data-s-live=ready]')`)
  assert.deepEqual(await drawn(p), [2, 'ready'])
})

test('tabs: eight tabs that each get another answer come to rest', async t => {
  const { doc, reg } = asking()
  const list = doc.pages[0]!.root.children!.at(-1)!
  list.live = { ...list.live!, then: [{ store: 'q', field: 'q' }] }
  const { p, tab } = await open(t, doc, '/', reg)
  const all = [p]
  while (all.length < 8) all.push(await tab('/'))
  for (const [i, x] of all.entries())
    await x.evaluate(
      `void (window.asks = 0, window.fetch = async () => (asks++, await new Promise(r => setTimeout(r, 30)), new Response(JSON.stringify({ rows: [], q: 'in ${i}' }))))`,
    )
  const count = async () =>
    (await Promise.all(all.map(x => x.evaluate<number>(`asks`)))).reduce(
      (a, b) => a + b,
    )
  for (const x of all) await pressNothing(x)
  await p.evaluate(`__culm.set('q', 'go')`)
  let n = 0
  let still = 0
  let s = 0
  for (; s < 40 && still < 5; s++) {
    await sleep(1000)
    still = n === (n = await count()) ? still + 1 : 0
  }
  t.diagnostic(`${n} requests, the last within ${s - 5} s`)
  assert.equal(still, 5, 'it comes to rest')
  assert.ok(n < 100, `${n} requests`)
})

/** A form with a text and a password, on a site whose links load in full. */
const typing = (more: Partial<SiteDocument> = {}) => {
  const doc = kept(more)
  delete doc.navigation
  const field = (id: string, input: string) =>
    ({
      ...node(id, 'field'),
      props: { label: id, input, key: id },
    }) as Node
  doc.liveSources = [
    { name: 'login', backend: 'api', path: '/login', method: 'POST' },
  ]
  doc.pages[1]!.root.children!.push({
    ...node('fm', 'form', [field('name', 'text'), field('pass', 'password')]),
    required: false,
    live: { source: 'login', load: 'submit', send: { a: { field: 'name' } } },
  } as Node)
  // the same fields on a page that asks no source
  doc.pages[0]!.root.children!.push({
    ...node('fp', 'form', [
      {
        ...field('note', 'text'),
        props: { label: 'Note', input: 'text', post: 'note' },
      } as Node,
    ]),
    props: { formId: 'F' },
  } as Node)
  return doc
}
/** The page leaves for the cache of the browser, `meanwhile` runs, and it comes back: what is seen in that moment, and whether it loads again. */
async function backAgain(p: Page, meanwhile: string, persisted = true) {
  await mark(p)
  const now = await p.evaluate<string[]>(`(() => {
    const h = document.documentElement, at = n => dispatchEvent(new PageTransitionEvent(n, { persisted: ${persisted} }))
    at('pagehide')
    const away = getComputedStyle(h).visibility
    ${meanwhile}
    at('pageshow')
    return [away, getComputedStyle(h).visibility, document.body.childElementCount ? 'full' : 'empty']
  })()`)
  await sleep(300)
  await until(p, `document.readyState === 'complete' && window.__culm`)
  const stays = await same(p)
  // hidden while it is away; then seen, or gone until it has loaded again
  assert.deepEqual(
    now,
    !persisted
      ? ['visible', 'visible', 'full']
      : stays
        ? ['hidden', 'visible', 'full']
        : ['hidden', 'hidden', 'empty'],
  )
  assert.equal(
    await p.evaluate(`getComputedStyle(document.documentElement).visibility`),
    'visible',
  )
  assert.equal(
    await p.evaluate(`document.documentElement.lastElementChild.localName`),
    'body',
    'nothing is left over the page',
  )
  return stays ? 'stays' : 'loads'
}
const fill = (p: Page, name: string, words: string) =>
  p.evaluate(
    `void (document.querySelector('[name=${name}], [data-key=${name}]').value = '${words}')`,
  )
const typed = (p: Page, name: string) =>
  p.evaluate(
    `document.querySelector('[name=${name}], [data-key=${name}]').value`,
  )
const key = (p: Page) =>
  p.evaluate(`document.documentElement.getAttribute('data-v-key')`)

test('back: a page that comes back loads again when a sign-in may have ended, and else keeps what was typed', async t => {
  const { p, origin } = await open(t, typing())
  const put = (kind: string, name: string, x: unknown) =>
    `${kind}Storage.setItem('culm-v-${name}', ${JSON.stringify(JSON.stringify(x))});`
  // nothing changed: it stays, signed in, with the text
  await p.evaluate(`__culm.set('key','tok'), __culm.set('mine','a')`)
  await fill(p, 'note', 'half a wo')
  assert.equal(await backAgain(p, ''), 'stays')
  assert.deepEqual([await key(p), await typed(p, 'note')], ['set', 'half a wo'])
  // other values, on a page with no live data: set in place
  assert.equal(
    await backAgain(p, put('session', 'mine', 'b') + put('local', 'n', 7)),
    'stays',
  )
  assert.deepEqual(await values(p), ['', 7, false, 'b'])
  assert.equal(await typed(p, 'note'), 'half a wo')
  // a load that is not from the cache is left alone
  assert.equal(
    await backAgain(p, `sessionStorage.removeItem('culm-v-key')`, false),
    'stays',
  )
  await p.evaluate(`__culm.set('key',''), __culm.set('key','tok')`)
  // signed out, or another person signed in
  assert.equal(
    await backAgain(p, `sessionStorage.removeItem('culm-v-key')`),
    'loads',
  )
  assert.deepEqual([await key(p), await typed(p, 'note')], ['unset', ''])
  assert.equal(await backAgain(p, put('session', 'key', 'other')), 'loads')
  assert.equal(await key(p), 'set')
  assert.equal(await backAgain(p, put('session', 'key', 'third')), 'loads')
  // a value that is gone, and a text that is no value of ours
  assert.equal(
    await backAgain(p, `sessionStorage.removeItem('culm-v-mine')`),
    'loads',
  )
  assert.equal(
    await backAgain(p, `localStorage.setItem('culm-v-n', '"x"')`),
    'loads',
  )
  // a key the browser would not store: nobody can say whether it holds
  await p.evaluate(
    `void (Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError') }), sessionStorage.clear(), __culm.set('key','memory')`,
  )
  assert.equal(await backAgain(p, ''), 'loads')
  assert.equal(await key(p), 'unset')
  assert.deepEqual(p.errors, [])

  // a page with a live source: a password never stays, and any change loads it again
  assert.ok((await p.goto(origin + '/about/', 10000)).ok)
  await fill(p, 'name', 'Ada')
  await fill(p, 'pass', 'hunter2')
  assert.equal(await backAgain(p, ''), 'stays')
  assert.deepEqual(
    [await typed(p, 'name'), await typed(p, 'pass')],
    ['Ada', ''],
  )
  assert.equal(await backAgain(p, put('session', 'mine', 'c')), 'loads')
})

test('back: a key kept for the view, and a source that sends cookies, always load again', async t => {
  const secret = { backend: 'api' }
  const view = await open(
    t,
    typing({
      values: [
        { name: 'key', type: 'text', initial: '', keep: 'view', secret },
        { name: 'q', type: 'text', initial: '', keep: 'view' },
      ],
    }),
  )
  await view.p.evaluate(`__culm.set('q','x')`)
  assert.equal(await backAgain(view.p, ''), 'stays', 'nobody is signed in')
  await view.p.evaluate(`__culm.set('key','tok')`)
  assert.equal(await backAgain(view.p, ''), 'loads')
  assert.equal(await key(view.p), 'unset')

  const doc = typing({ backends: [{ name: 'api', url: '/api' }] })
  doc.liveSources![0]!.cookies = true
  const cookies = await open(t, doc, '/about/')
  assert.equal(await backAgain(cookies.p, ''), 'loads')
})

/** A page that shows what a source answers to the visitor's cookies, and nothing else of its own; the page beside it shows none. */
const cookied = () => {
  const doc = typing({
    backends: [{ name: 'api', url: '/api' }],
    // a value of the view alone asks for no part
    values: [{ name: 'q', type: 'text', initial: '', keep: 'view' }],
  })
  doc.liveSources![0]!.cookies = true
  return doc
}
/** The empty state: the page's title as a link to the page, over everything, with nothing of the page to be seen. */
const EMPTY = `(() => {
  const n = document.elementFromPoint(640, 450)
  return n?.localName === 'a' && getComputedStyle(n).visibility === 'visible' && n.textContent === document.title && n.pathname === location.pathname &&
    [...document.querySelectorAll('body *')].every(e => getComputedStyle(e).visibility === 'hidden')
})()`

test('back: a page with a source that sends cookies loads again, also with no value and after a swap; a public one is left alone', async t => {
  const alone = await open(t, cookied(), '/about/')
  await fill(alone.p, 'name', 'half a wo')
  assert.equal(await backAgain(alone.p, ''), 'loads')
  assert.equal(await typed(alone.p, 'name'), '', 'what was typed goes')
  // where links swap the page in place, the document began on a page without the part
  const doc = cookied()
  doc.navigation = 'swap'
  const { p } = await open(t, doc)
  await mark(p)
  await leave(p, `document.querySelector('a[href="/about/"]').click()`)
  await until(p, `document.title.startsWith('About') && window.__culm`)
  assert.ok(await same(p), 'changed in place')
  assert.equal(await backAgain(p, ''), 'loads')
  const open_ = cookied()
  delete open_.liveSources![0]!.cookies
  const pub = await open(t, open_, '/about/')
  await mark(pub.p)
  await pub.p.evaluate(
    `['pagehide', 'pageshow'].map(n => dispatchEvent(new PageTransitionEvent(n, { persisted: true }))), void 0`,
  )
  await sleep(300)
  assert.ok(await same(pub.p))
})

const NO_BACK =
  'not proven here: a real Back needs full Chromium (CULM_CHROME), the headless shell keeps no page for it'

for (const [what, doc, path] of [
  ['a source that sends cookies', cookied, '/about/'],
  ['a secret and kept values', typing, '/'],
] as const) {
  const away = `document.querySelector('main').append('Ada owes 40'), dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }))`
  const shown = `dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))`

  test(`back: a page with ${what} that cannot load again never stays blank`, async t => {
    for (const how of ['nothing', 'cut'] as const) {
      const { p, fail } = await open(t, doc(), path)
      if (path === '/') await p.evaluate(`__culm.set('key','tok')`)
      fail(how)
      await p
        .evaluate(`${away}, sessionStorage.clear(), ${shown}, void 0`)
        .catch(() => {})
      if (how === 'cut')
        // the browser's own page says that the site does not answer
        await until(p, `location.protocol === 'chrome-error:'`)
      else {
        await until(p, EMPTY)
        assert.ok(
          !(await p.evaluate<string>(`document.body.textContent`)).includes(
            'Ada',
          ),
        )
      }
    }
  })

  test(`back: a page with ${what} whose scripts fail or stop never stays blank`, async t => {
    // the live script did not run, or what it holds throws
    const thrown = await open(t, doc(), path)
    assert.equal(
      await backAgain(
        thrown.p,
        `document.getElementById('culm-live').textContent = '{'; delete window.__culm;`,
      ),
      'loads',
    )
    if (path === '/') {
      await thrown.p.evaluate(`__culm.set('mine','a')`)
      assert.equal(
        await backAgain(
          thrown.p,
          `sessionStorage.setItem('culm-v-mine', '"b"'); __culm.set = () => { throw Error('no') };`,
        ),
        'loads',
      )
    }
    // scripts are off once it has left: nothing hears that it is back
    const { p, fail } = await open(t, doc(), path)
    await p.evaluate(`${away}, void 0`)
    assert.equal(await p.evaluate(EMPTY), false, 'not at once')
    await until(p, EMPTY)
    // back after longer than that, with scripts: the new load has its own 2 s before the link shows
    fail('nothing')
    assert.equal(
      await p.evaluate(`${shown}, ${EMPTY}`),
      false,
      'not while it loads',
    )
  })
}

test('back: after a sign-out in this tab or another, the page the browser kept shows nothing of before', async t => {
  const { doc, reg } = asking()
  const { p, tab } = await open(t, doc, '/', reg)
  const other = await tab('/')
  for (const [who, sign] of [
    [p, `__culm.set('key',''), __culm.set('mine','')`],
    [other, `__culm.set('q','')`],
  ] as const) {
    await p.evaluate(
      `__culm.set('q','ada'), __culm.set('key','tok'), __culm.set('mine','x'), void document.querySelector('main').append('Ada owes 40')`,
    )
    await until(other, `__culm.get('q') === 'ada'`)
    await mark(p)
    await p.evaluate(
      `void addEventListener('pageshow', e => sessionStorage.setItem('back', e.persisted + ' ' + document.body.childElementCount))`,
    )
    await leave(p, `document.querySelector('a[href="/about/"]').click()`)
    await until(p, `document.title.startsWith('About') && window.__culm`)
    await who.evaluate(sign)
    await quiet()
    await leave(p, `history.back()`)
    await until(
      p,
      `document.title.startsWith('Home') && window.__culm && !window.__same`,
    )
    // the headless shell keeps no page: the tests above stand in for it there
    if ((await p.evaluate(`sessionStorage.getItem('back')`)) === null)
      return t.skip(NO_BACK)
    assert.equal(await p.evaluate(`sessionStorage.getItem('back')`), 'true 0')
    assert.ok(
      !(await p.evaluate<string>(`document.body.innerText`)).includes('Ada'),
    )
    if (who === p) {
      assert.equal(await key(p), 'unset')
      assert.deepEqual(await values(p), ['ada', 1, false, ''])
    } else assert.deepEqual(await values(p), ['', 1, false, 'x'])
    await p.evaluate(`sessionStorage.removeItem('back')`)
  }
})

test('back: the page the browser really kept is never blank for good, with the server gone or scripts off', async t => {
  for (const how of ['up', 'nothing', 'cut', 'scripts off'] as const) {
    const { p, origin, fail } = await open(t, cookied(), '/about/')
    await p.evaluate(
      `document.querySelector('main').append('Ada owes 40'), addEventListener('pagehide', e => sessionStorage.setItem('kept', e.persisted)), void 0`,
    )
    await fill(p, 'name', 'half a wo')
    await mark(p)
    await leave(p, `location.href = '/'`)
    await until(p, `document.title.startsWith('Home') && window.__culm`)
    if ((await p.evaluate(`sessionStorage.getItem('kept')`)) !== 'true')
      return t.skip(NO_BACK)
    if (how === 'scripts off') await p.setScripts(false)
    else if (how !== 'up') fail(how)
    await leave(p, `history.back()`)
    if (how === 'up') {
      await until(
        p,
        `window.__same !== 1 && document.title.startsWith('About') && window.__culm`,
      )
      await sleep(300)
      assert.equal(await typed(p, 'name'), '', 'what was typed goes')
    } else if (how === 'cut')
      await until(p, `location.protocol === 'chrome-error:'`)
    else {
      await until(p, EMPTY, how)
      // with scripts it was emptied for the new load; without them it is only covered
      assert.equal(
        await p.evaluate(`document.body.textContent.includes('Ada')`),
        how === 'scripts off',
      )
      assert.equal(await p.evaluate(`location.href`), origin + '/about/')
      assert.ok(await same(p), 'the page that was kept')
    }
  }
})

/** A page with everything that could still be painted while it is hidden, all of it open. */
const showy = async (t: TestContext) => {
  const doc = cookied()
  const box = (id: string, more: object) =>
    ({ ...node(id, 'box', [text(id + 't', 'Ada owes 40')]), ...more }) as Node
  doc.pages[1]!.root.children!.unshift(
    box('late', { style: { base: { appearAfter: 10 } } }),
    box('fix', { props: { layer: 'popover-manual' } }),
    box('dlg', { props: { layer: 'dialog', labelledBy: 'dlgt' } }),
    {
      ...node('mf', 'form', [
        {
          ...node('mk', 'field'),
          props: {
            label: 'Mark',
            input: 'checkbox',
            post: 'mk',
            checked: true,
          },
          style: {
            base: { appearance: 'none', mark: { color: 'brand', size: 16 } },
          },
        } as Node,
      ]),
      props: { formId: 'M' },
      required: false,
    } as Node,
  )
  const { p } = await open(t, doc, '/about/')
  await p.evaluate(`(() => {
    // as a block whose animation has made it visible, and parts with a style of their own
    const s = document.createElement('style')
    s.textContent = '.own, .own::before, dialog::before, dialog::after, dialog::backdrop { visibility: visible; transition: all 5s } .own::before, dialog::before, dialog::after { content: "Ada" } dialog::backdrop { background: green } .own { position: fixed; left: 40%; bottom: 0; background: red }'
    const o = document.createElement('div')
    o.className = 'own', o.textContent = 'Ada owes 40'
    document.head.append(s), document.body.append(o)
    // what a host script draws in a shadow root, where no selector of the page reaches
    const q = document.createElement('div')
    q.attachShadow({ mode: 'open' }).innerHTML = '<b style="visibility: visible; position: fixed; top: 0; background: blue">Ada</b>'
    document.body.append(q)
    document.querySelector('[popover]').showPopover()
    const g = document.querySelector('dialog')
    g.style.transition = 'visibility 5s'
    g.showModal()
    scrollTo(0, 300)
  })()`)
  await sleep(100)
  return p
}
const picture = async (p: Page) =>
  Buffer.from(await p.screenshot()).toString('base64')
/** The link comes after 2 s: held back, the picture is what stands there before it. */
const HOLD = `void document.documentElement.lastElementChild.getAnimations()[0].pause()`

test('back: nothing of a page that left for the cache is painted, whatever its own styles say', async t => {
  const p = await showy(t)
  const before = await picture(p)
  await p.evaluate(
    `dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }))`,
  )
  await p.evaluate(HOLD)
  const hidden = await picture(p)
  assert.notEqual(hidden, before)
  await p.evaluate(`document.body.textContent = ''`)
  assert.equal(hidden, await picture(p), 'an empty page looks the same')
})

test('back: with scripts off, the page the browser really kept paints nothing of before, also when it left in a view transition', async t => {
  for (const moving of [false, true]) {
    const p = await showy(t)
    await p.evaluate(
      `addEventListener('pagehide', e => sessionStorage.setItem('kept', e.persisted))`,
    )
    if (moving)
      await p.evaluate(`(async () => {
        const s = document.createElement('style')
        s.textContent = '::view-transition-group(*), ::view-transition-old(*), ::view-transition-new(*) { animation-duration: 60s }'
        document.head.append(s)
        await document.startViewTransition(() => document.body.append('Ada')).ready
      })()`)
    await leave(p, `location.href = '/'`)
    await until(p, `document.title.startsWith('Home') && window.__culm`)
    if ((await p.evaluate(`sessionStorage.getItem('kept')`)) !== 'true')
      return t.skip(NO_BACK)
    await p.setScripts(false)
    await leave(p, `history.back()`)
    await until(p, `document.title.startsWith('About')`)
    await p.evaluate(HOLD)
    const hidden = await picture(p)
    assert.ok(await p.evaluate(`document.body.textContent.includes('Ada')`))
    await p.evaluate(`document.body.textContent = ''`)
    assert.equal(
      hidden,
      await picture(p),
      moving ? 'in a transition' : 'at rest',
    )
  }
})

for (const swap of [false, true])
  test(`back: after ${swap ? 'a page changed in place' : 'a press on a filter'} and a visit to another site, a box the visitor unticked stays so`, async t => {
    const doc = typing()
    if (swap) doc.navigation = 'swap'
    const box = (id: string) =>
      ({
        ...node(id, 'field'),
        props: { label: id, input: 'checkbox', post: id },
        bind: { checked: { from: 'value', field: 'on' } },
      }) as Node
    const fm = doc.pages[0]!.root.children!.at(-1)!
    fm.children!.push(box('offers'), box('left'))
    // a second form with the same names: the entry knows a field by its name and its place among those of that name
    doc.pages[0]!.root.children!.push({
      ...node('fm2', 'form', [
        { ...box('offers'), id: 'offers2' },
        { ...box('left'), id: 'left2' },
      ]),
      props: { formId: 'G' },
    } as Node)
    if (!swap)
      doc.pages[0]!.root.children!.push(
        {
          ...node('rows', 'list', [
            {
              ...node('r1', 'column', [text('r1t', 'x')]),
              bind: { tag: { from: 'item', field: 'tags' } },
            } as Node,
          ]),
          repeat: { source: 'items' },
        } as Node,
        {
          ...node('fil', 'button'),
          props: { label: 'AI', tag: 'ai' },
          on: [{ on: 'click', do: { filter: 'rows' } }],
        } as Node,
      )
    const reg = createRegistry({ gpu: { enabled: true } })
    reg.use({
      name: 'items',
      version: 1,
      api: [API_VERSION],
      runs: ['build'],
      trust: 'declarative',
      sources: [
        {
          name: 'items',
          fields: { title: 'text', tags: 'list' },
          sample: [{ title: 'One', tags: ['ai'] }],
        },
      ],
    } as never)
    const { p } = await open(t, doc, '/', reg, undefined, {
      rows: { items: [{ title: 'One', tags: ['ai'] }] },
    })
    const site2 = createServer((_q, r) => void r.end('another site'))
    await new Promise<void>(r => site2.listen(0, '127.0.0.1', r))
    t.after(() => void (site2.close(), site2.closeAllConnections()))
    const ticks = `['offers','left'].map(n => [...document.querySelectorAll('[name=' + n + ']')].map(i => i.checked))`
    await p.evaluate(`__culm.set('on', true)`)
    await until(p, `document.querySelector('[name=offers]').checked`)
    await p.evaluate(
      `document.querySelector('[name=offers]').click(), document.querySelectorAll('[name=left]')[1].click()`,
    )
    let back = 1
    if (swap) {
      await mark(p)
      await visit(p, '/about/', 'About page')
      assert.ok(await same(p), 'in place')
      back = 2
    } else {
      await p.evaluate(
        `document.querySelector('button[data-s-tag=ai]').click()`,
      )
      await until(p, `location.hash === '#tag=ai'`)
    }
    assert.match(
      JSON.stringify(await p.evaluate(`history.state`)),
      swap ? /^null$/ : /\["offers",0\],\["left",1\]/,
    )
    await leave(
      p,
      `location.href = 'http://localhost:${(site2.address() as AddressInfo).port}/'`,
    )
    await until(p, `document.body.textContent === 'another site'`)
    await leave(p, `history.go(-${back})`)
    await until(
      p,
      `window.__culm && document.readyState === 'complete' && document.querySelector('[name=offers]')`,
    )
    await sleep(200)
    assert.deepEqual(await p.evaluate(ticks), [
      [false, true],
      [true, false],
    ])
  })

test('prefetch: a link to a page of the site is fetched once, as it is pressed and not on hover, and the click shows that answer', async t => {
  const doc = site({ navigation: 'prefetch', cache: false })
  doc.pages[0]!.root.children!.unshift({
    ...go('out', 'Sign out', '/'),
    props: { label: 'Sign out', link: { url: '/sign-out' } },
  })
  const { p, hits } = await open(t, doc)
  const at = (href: string) =>
    p.evaluate<[number, number]>(
      `(()=>{const r=document.querySelector('a[href="${href}"]').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`,
    )
  const asked = (path: string) => hits.filter(h => h === path).length
  const about = '/about/index.html'
  // an address of the host is not fetched early; the release beside it follows no link
  await p.pointer(...(await at('/sign-out')), 'down')
  await sleep(300)
  await p.pointer(1270, 890, 'up')
  assert.equal(asked('/sign-out'), 0)
  const link = await at('/about/')
  await p.pointer(...link)
  await sleep(300)
  assert.equal(asked(about), 0, 'hover fetches nothing')
  await p.pointer(...link, 'down')
  for (let i = 0; i < 100 && !asked(about); i++) await sleep(50)
  assert.equal(asked(about), 1, 'fetched while the button is held')
  await p.pointer(...link, 'up')
  await until(
    p,
    `location.pathname==='/about/'&&document.readyState==='complete'`,
  )
  assert.equal(
    await p.evaluate(
      `performance.getEntriesByType('navigation')[0].deliveryType`,
    ),
    'navigational-prefetch',
  )
  assert.equal(asked(about), 1, 'and not asked for again')
  assert.deepEqual(p.errors, [])
})
