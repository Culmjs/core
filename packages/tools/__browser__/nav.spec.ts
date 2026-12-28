import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { readFile } from 'node:fs/promises'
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

type Rig = { p: Page; origin: string; hits: string[] }
async function open(
  t: TestContext,
  doc: SiteDocument,
  start = '/',
  reg = registry,
  /** What a host that rewrites the pages it serves does to one. */
  rewrite: (path: string, body: string) => string = (_p, b) => b,
  data?: Data,
  /** What the `n`th request for a path meets: a 503, or a wait in ms. */
  trouble?: (path: string, n: number) => 'fail' | number | undefined,
): Promise<Rig & { built: ReturnType<typeof compileSite> }> {
  const built = compileSite(doc, {
    registry: reg,
    links,
    ...(data && { data }),
  })
  assert.deepEqual(built.problems, [])
  const files = new Map(built.files.map(f => [f.path, f.content]))
  const header = policyHeader(built)
  const hits: string[] = []
  const server = createServer(async (req, res) => {
    let path = new URL(req.url!, 'http://x').pathname
    if (path.endsWith('/')) path += 'index.html'
    hits.push(path)
    const met = trouble?.(path, hits.filter(h => h === path).length)
    if (met === 'fail') return void res.writeHead(503).end()
    if (met) await sleep(met)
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
  const b = await openBrowser()
  assert.ok(b.ok, JSON.stringify(b))
  t.after(() => b.browser.close())
  const p = await b.browser.newPage()
  t.after(() => p.close())
  await p.unblock()
  await p.setViewport(1280, 900)
  await p.setReducedMotion(false)
  assert.ok((await p.goto(origin + start, 10000)).ok)
  return { p, origin, hits, built }
}

/** Waits for the picture of the page that a swap shows while it animates: the pointer is on that, not on the page. */
const transitionEnd = (p: Page) =>
  until(
    p,
    `!document.getAnimations().some(a=>(a.effect.pseudoElement||'').startsWith('::view-transition'))`,
    'the transition to end',
  )
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
/** Polls the page. A poll that lands while a full load replaces the document is refused by Chrome, and is only a poll that has not seen it yet. */
/** Runs `expression`, which starts a full load: the load may close the document before its reply comes. */
const leave = (p: Page, expression: string) =>
  p.evaluate(expression).catch(e => {
    if (!String(e?.message).includes('Inspected target navigated or closed'))
      throw e
  })
async function until(p: Page, expression: string, what = expression) {
  for (let n = 0; n < 250; n++) {
    const seen = await p.evaluate<boolean>(`!!(${expression})`).catch(e => {
      if (String(e?.message).includes('Inspected target navigated or closed'))
        return false
      throw e
    })
    if (seen) return
    await sleep(20)
  }
  assert.fail(`${what}: ${JSON.stringify(p.errors)}`)
}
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
  const was = await p.evaluate<string>(schemeNow)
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
    await mark(p)
    // every listener on the window or the document that is added from here on; on the prototype, since a swap takes back what is set on the document itself
    await p.evaluate(
      `window.__added=[];const a=EventTarget.prototype.addEventListener;EventTarget.prototype.addEventListener=function(...x){if(this===document||this===window||this===undefined)window.__added.push(x[0]);return a.apply(this,x)}`,
    )
    await works(p, order[0]!)
    for (const i of order.slice(1)) {
      await visit(p, pages[i]![0], pages[i]![1])
      await works(p, i)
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
    assert.ok(await same(p), 'one document throughout')
    for (const [, , file] of pages)
      assert.equal(hits.filter(h => h === `/_culm/${file}`).length, 1, file)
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

test('tool_page_full_load: a link to or from a page with a tool loads in full; between two pages without one it still swaps', async t => {
  const reg = createRegistry({ gpu: { enabled: true } })
  reg.use({
    name: 'agent',
    version: 1,
    api: [API_VERSION],
    runs: ['build', 'browser'],
    trust: 'in-page',
    toolScript: { code: 'void 0' },
  })
  const doc = site({ agents: { tools: true } })
  doc.pages.find(p => p.id === 'mail')!.root.children!.push(pressTool('press'))
  const { p, built } = await open(t, doc, '/', reg)
  const html = (path: string) => built.files.find(f => f.path === path)!.content
  assert.match(html('mail/index.html'), /<html[^>]* data-n="0"/)
  assert.match(html('mail/index.html'), /id="culm-tools"/)
  assert.match(html('about/index.html'), /<html[^>]* data-n="1"/)
  await mark(p)
  await visit(p, '/about/', 'About page')
  assert.ok(await same(p), 'about swapped in')
  // to the tool page: a new document
  await p.evaluate(`document.querySelector('a[href="/mail/"]').click()`)
  await until(
    p,
    `location.pathname==='/mail/' && window.__same===undefined && document.readyState==='complete' && document.querySelector('main')?.textContent.includes('Mail page')`,
    'a new document for the tool page',
  )
  // from the tool page: a new document again
  await mark(p)
  await p.evaluate(`document.querySelector('a[href="/about/"]').click()`)
  await until(
    p,
    `location.pathname==='/about/' && window.__same===undefined && document.readyState==='complete' && document.querySelector('main')?.textContent.includes('About page')`,
    'a new document from the tool page',
  )
  // between two pages without tools: a swap (the loaded page's deferred nav script has run)
  await mark(p)
  await visit(p, '/states/', 'Flip')
  assert.ok(await same(p), 'states swapped in')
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
