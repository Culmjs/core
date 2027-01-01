import { brotliCompressSync } from 'node:zlib'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  EMAIL_SCRIPT,
  NAV_SCRIPT,
  NAV_PATH,
} from '../../src/scripts/scriptsMin.ts'
import * as shipped from '../../src/scripts/scriptsMin.ts'
import { hostNav } from '../../src/scripts/navHost.ts'
import { byteLength } from '../../src/compile/budgets.ts'
import {
  compilePage,
  compileSite,
  type Motion,
  type Step,
} from '../../src/index.ts'
import { NAV_INTEGRITY } from '../../src/scripts/scriptsMin.ts'
import { node, sampleRegistry, text as para, twoPages } from '../kit.ts'

// A stand-in page: just what the navigation script reads and writes, with the browser's behaviour for those calls.
type Fn = (e: never) => void
let exec: (text: string) => void = () => {}
class El {
  attrs = new Map<string, string>()
  kids: El[] = []
  parent?: El
  words = ''
  focused = 0
  shown = 0
  tabIndex = 0
  lang = ''
  dir = ''
  constructor(
    public tag: string,
    a: Record<string, string> = {},
    kids: El[] = [],
    text = '',
  ) {
    for (const k in a) this.attrs.set(k, a[k]!)
    kids.forEach(k => this.attach(k))
    this.words = text
    this.lang = a.lang ?? ''
  }
  get id() {
    return this.attrs.get('id') ?? ''
  }
  /** The full address, whatever the attribute says. */
  get src() {
    const v = this.attrs.get('src')
    return v === undefined ? '' : new URL(v, 'https://x.test/').href
  }
  set src(v: string) {
    this.attrs.set('src', v)
  }
  get content() {
    return this.attrs.get('content') ?? ''
  }
  get integrity() {
    return this.attrs.get('integrity') ?? ''
  }
  set integrity(v: string) {
    this.attrs.set('integrity', v)
  }
  get type() {
    return this.attrs.get('type') ?? ''
  }
  get dataset(): Record<string, string> {
    const out: Record<string, string> = {}
    for (const [k, v] of this.attrs)
      if (k.startsWith('data-'))
        out[
          k.slice(5).replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())
        ] = v
    return out
  }
  get textContent() {
    return this.text
  }
  set textContent(v: string) {
    this.text = v
  }
  get isConnected(): boolean {
    // eslint-disable-next-line @typescript-eslint/no-this-alias -- a DOM stub walks its own parent chain
    let e: El = this
    while (e.parent) e = e.parent
    return e.tag === 'html'
  }
  /** The text of a script. Set on one that is in the document, it runs now; what it throws is reported, as a browser does, and not thrown at the caller. */
  get text() {
    return this.words
  }
  set text(v: string) {
    this.words = v
    if (this.tag === 'script' && !this.type && !this.src && this.isConnected)
      try {
        exec(v)
      } catch {
        /* reported */
      }
  }
  attach(k: El) {
    k.remove()
    k.parent = this
    this.kids.push(k)
  }
  append(k: El) {
    this.attach(k)
  }
  appendChild(k: El) {
    this.attach(k)
    return k
  }
  remove() {
    if (this.parent) this.parent.kids.splice(this.parent.kids.indexOf(this), 1)
    this.parent = undefined
  }
  replaceWith(n: El) {
    const p = this.parent!
    n.remove()
    p.kids.splice(p.kids.indexOf(this), 1, n)
    n.parent = p
    this.parent = undefined
  }
  getAttribute(k: string) {
    return this.attrs.get(k) ?? null
  }
  hasAttribute(k: string) {
    return this.attrs.has(k)
  }
  setAttribute(k: string, v: string) {
    this.attrs.set(k, '' + v)
  }
  removeAttribute(k: string) {
    this.attrs.delete(k)
  }
  focus() {
    this.focused++
  }
  scrollIntoView() {
    this.shown++
  }
  matches(sel: string): boolean {
    return sel.split(',').some(one => {
      const m =
        /^\s*([a-z]*)(?:#([\w-]+))?((?:\.[\w-]+)*)((?:\[[^\]]+\])*)(?::not\(\[([\w-]+)\]\))?\s*$/.exec(
          one,
        )
      if (!m) throw Error('stand-in selector: ' + one)
      if (m[5] && this.attrs.has(m[5])) return false
      if (m[1] && m[1] !== this.tag) return false
      if (m[2] && m[2] !== this.id) return false
      const cls = (this.attrs.get('class') ?? '').split(' ')
      return (
        m[3]!
          .split('.')
          .filter(Boolean)
          .every(c => cls.includes(c)) &&
        [...m[4]!.matchAll(/\[([^\]=*]+)(\*?)(?:=([^\]]*))?\]/g)].every(a =>
          a[3] === undefined
            ? this.attrs.has(a[1]!)
            : a[2]
              ? this.attrs.get(a[1]!)?.includes(a[3])
              : this.attrs.get(a[1]!) === a[3],
        )
      )
    })
  }
  querySelectorAll(sel: string): El[] {
    return this.kids.flatMap(k => [
      ...(k.matches(sel) ? [k] : []),
      ...k.querySelectorAll(sel),
    ])
  }
  querySelector(sel: string) {
    return this.querySelectorAll(sel)[0] ?? null
  }
  closest(sel: string): El | null {
    // eslint-disable-next-line @typescript-eslint/no-this-alias -- a DOM stub walks its own parent chain
    for (let e: El | undefined = this; e; e = e.parent)
      if (e.matches(sel)) return e
    return null
  }
}

/** A document: listeners live on the prototype, as `addEventListener` does in a browser. */
class Doc {
  title = ''
  ls = new Map<string, Fn[]>()
  vt = 0
  constructor(
    public documentElement: El,
    public body: El,
  ) {}
  get scripts() {
    return this.documentElement.querySelectorAll('script')
  }
  querySelector(s: string) {
    return this.documentElement.querySelector(s)
  }
  querySelectorAll(s: string) {
    return this.documentElement.querySelectorAll(s)
  }
  getElementById(i: string) {
    return this.documentElement.querySelector(`[id=${i}]`)
  }
  createElement(tag: string) {
    return new El(tag)
  }
  addEventListener(t: string, f: Fn) {
    this.ls.set(t, [...(this.ls.get(t) ?? []), f])
  }
}

type Spec = {
  n?: string
  title?: string
  style?: string
  main?: string
  lang?: string
  /** The inline script text. */
  code?: string
  /** `<script src>` files under `_culm/`. */
  files?: string[]
  /** Extra `<script>` tags with arbitrary attributes (e.g. tracker `data-*`). */
  scripts?: Record<string, string>[]
  /** Omit `.s-site` from the document body. */
  noSite?: boolean
  /** Omit `<style>` from the document head. */
  noStyle?: boolean
  /** Vendor/island `<style>` prepended before Culm's `<style>`. */
  prependStyle?: string
  /** The policy `<meta>` content. */
  policy?: string
  /** `#culm-live`'s config text. */
  live?: string
  /** Ids of kept elements, in the site. */
  keep?: string[]
  /** Ids of plain elements in the site. */
  ids?: string[]
  links?: Record<string, string>[]
}
const SITE = (s: Spec, tag = 'main') =>
  new El('div', { class: 's-site' }, [
    new El(tag, {}, [
      new El('p', { id: 'copy' }, [], s.main ?? ''),
      ...(s.keep ?? []).map(id => new El('div', { id, 'data-n-keep': '' })),
      ...(s.ids ?? []).map(id => new El('h2', { id })),
      ...(s.links ?? []).map(a => new El('a', a)),
    ]),
  ])
function page(s: Spec): Doc {
  const head = new El('head', {}, [
    ...(s.prependStyle === undefined
      ? []
      : [new El('style', {}, [], s.prependStyle)]),
    ...(s.noStyle ? [] : [new El('style', {}, [], s.style ?? '')]),
    ...(s.policy === undefined
      ? []
      : [
          new El('meta', {
            'http-equiv': 'Content-Security-Policy',
            content: s.policy,
          }),
        ]),
  ])
  const body = new El('body', {}, [
    ...(s.noSite ? [] : [SITE(s)]),
    ...(s.code === undefined ? [] : [new El('script', {}, [], s.code)]),
    ...(s.live === undefined
      ? []
      : [
          new El(
            'script',
            { id: 'culm-live', type: 'application/json' },
            [],
            s.live,
          ),
        ]),
    ...(s.files ?? []).map(f => new El('script', { src: '/_culm/' + f })),
    ...(s.scripts ?? []).map(a => new El('script', a)),
  ])
  const html = new El(
    'html',
    {
      ...(s.n === undefined ? {} : { 'data-n': s.n }),
      ...(s.lang ? { lang: s.lang } : {}),
    },
    [head, body],
  )
  const d = new Doc(html, body)
  d.title = s.title ?? ''
  return d
}

type Route = {
  status?: number
  type?: string
  fail?: boolean
  at?: Spec
  /** The address the answer really came from, after a redirect. */
  from?: string
}
function rig(
  start: Spec,
  routes: Record<string, Route>,
  o: {
    exec?: (text: string, d: Doc) => void
    vt?: boolean
    vtReject?: boolean
    reduced?: boolean
    origin?: string
  } = {},
) {
  const d = page(start)
  const parsed = new Map<string, Doc>()
  const log: string[] = []
  const assigned: string[] = []
  const replacedLoc: string[] = []
  const pushed: string[] = []
  // the title the document held when each push happened, and what each culm:nav found when it was dispatched
  const titleAtPush: string[] = []
  const textAtPush: string[] = []
  const navs: { title: string; copy: string; href: string; pushed: number }[] =
    []
  const replaced: unknown[] = []
  const scrolled: number[][] = []
  const fetched: string[] = []
  const ran: string[] = []
  const wl = new Map<string, Fn[]>()
  const pending = new Map<string, (() => void)[]>()
  const bodies = new Map<string, (() => void)[]>()
  let at = new URL(o.origin ?? 'https://x.test/')
  const loc = {
    get pathname() {
      return at.pathname
    },
    get search() {
      return at.search
    },
    get hash() {
      return at.hash
    },
    get href() {
      return at.href
    },
    get origin() {
      return at.origin
    },
    assign: (u: string) => assigned.push(u),
    replace: (u: string) => replacedLoc.push(u),
  }
  exec = text => {
    ran.push(text)
    o.exec?.(text, d)
  }
  Object.defineProperty(d, 'URL', { get: () => at.href })
  const w = {
    location: loc,
    history: {
      scrollRestoration: 'auto',
      state: null as unknown,
      pushState(s: unknown, _t: string, u: string) {
        this.state = s
        pushed.push(u)
        titleAtPush.push(d.title)
        textAtPush.push(text(d))
        at = new URL(u, at)
      },
      replaceState(s: unknown, _t: string, u?: string) {
        this.state = s
        replaced.push(s)
        if (u) at = new URL(u, at)
      },
    },
    scrollY: 77,
    matchMedia: () => ({ matches: !!o.reduced }),
    // as a browser does: what is no number is 0
    scrollTo: (x: number, y?: number) => scrolled.push([x, y || 0]),
    addEventListener: (t: string, f: Fn) =>
      wl.set(t, [...(wl.get(t) ?? []), f]),
    fetch: (u: string, init?: { mode?: string }) => {
      const p = new URL(u, at).pathname
      fetched.push(p)
      const r = routes[p] ?? { status: 404 }
      return new Promise((resolve, reject) => {
        const go = () => {
          // `same-origin`: a redirect to another origin is a network error
          if (
            r.fail ||
            (init?.mode === 'same-origin' &&
              new URL(r.from ?? u, at).origin !== at.origin)
          )
            return reject(new TypeError('network'))
          // the text of a reply is its route, so the parser stub can find the page
          resolve({
            status: r.status ?? 200,
            ok: (r.status ?? 200) < 300,
            // a response's address never has the fragment
            url: new URL(r.from ?? u, at).href.replace(/#.*/, ''),
            headers: { get: () => r.type ?? 'text/html; charset=utf-8' },
            text: async () => {
              parsed.set(p, page(r.at ?? {}))
              // the body can arrive long after the headers
              if (bodies.has(p))
                await new Promise<void>(res => bodies.get(p)!.push(res))
              return p
            },
          })
        }
        if (pending.has(p)) pending.get(p)!.push(go)
        else go()
      })
    },
    DOMParser: class {
      parseFromString(t: string) {
        return parsed.get(t)
      }
    },
    __culm: undefined as undefined | { scan(r: El): void },
  }
  if (o.vt)
    (d as unknown as Record<string, unknown>).startViewTransition = (
      f: () => void,
    ) => {
      d.vt++
      let updateCallbackDone: Promise<void>
      try {
        f()
        updateCallbackDone = Promise.resolve()
      } catch (err) {
        updateCallbackDone = Promise.reject(err)
      }
      return {
        ready: o.vtReject
          ? Promise.reject(new Error('skipped'))
          : Promise.resolve(),
        finished: o.vtReject
          ? Promise.reject(new Error('skipped'))
          : Promise.resolve(),
        updateCallbackDone,
      }
    }
  ;(d as unknown as Record<string, unknown>).dispatchEvent = (e: Event) => {
    if (e.type === 'culm:nav')
      navs.push({
        title: d.title,
        copy: text(d),
        href: at.href,
        pushed: pushed.length,
      })
    return true
  }
  hostNav(d as never, w as never)
  return {
    d,
    w,
    log,
    assigned,
    replacedLoc,
    pushed,
    titleAtPush,
    textAtPush,
    navs,
    replaced,
    scrolled,
    fetched,
    ran,
    /** Holds the answers for `path` until `release`. */
    hold: (p: string) => pending.set(p, []),
    /** Holds the body of `path` (its headers come at once) until `releaseBody`. */
    holdBody: (p: string) => bodies.set(p, []),
    releaseBody: (p: string) => {
      const q = bodies.get(p) ?? []
      bodies.delete(p)
      q.forEach(f => f())
    },
    release: (p: string) => {
      const q = pending.get(p) ?? []
      pending.delete(p)
      q.forEach(f => f())
    },
    click: (el: El, init: Record<string, unknown> = {}) => {
      const e = {
        target: el,
        button: 0,
        defaultPrevented: false,
        preventDefault() {
          this.defaultPrevented = true
        },
        ...init,
      }
      ;(d.ls.get('click') ?? []).forEach(f => f(e as never))
      return e
    },
    pop: (url: string, state: unknown) => {
      at = new URL(url, at)
      // a browser has set it by the time it tells the page
      w.history.state = state
      ;(wl.get('popstate') ?? []).forEach(f => f({ state } as never))
    },
    link: (href: string, more: Record<string, string> = {}) => {
      const a = new El('a', { href, ...more })
      d.querySelector('p')!.parent!.attach(a)
      return a
    },
  }
}
const flush = async () => {
  for (let i = 0; i < 6; i++) await new Promise(r => setImmediate(r))
}
const A: Spec = {
  n: '1',
  title: 'Home',
  style: '.a{--s-brand:var(--s-brand-l)}',
  main: 'home text',
  code: 'RUN-A',
  files: ['nav.js'],
}
const B: Spec = {
  n: '1',
  title: 'About',
  style: '.b{--s-brand:var(--s-brand-l)}',
  main: 'about text',
  code: 'RUN-B',
  files: ['nav.js'],
}
const text = (d: Doc) => d.querySelector('#copy')!.text

test('same_site_links_only', async () => {
  const r = rig(A, { '/b/': { at: B } })
  const left: [string, Record<string, unknown>, Record<string, string>][] = [
    ['https://other.test/b/', {}, {}],
    ['/b/', { ctrlKey: true }, {}],
    ['/b/', { metaKey: true }, {}],
    ['/b/', { shiftKey: true }, {}],
    ['/b/', { altKey: true }, {}],
    ['/b/', { button: 1 }, {}],
    ['/b/', {}, { target: '_blank' }],
    ['/b/', {}, { download: '' }],
    ['#team', {}, {}],
    ['/#team', {}, {}],
    ['mailto:a@b.test', {}, {}],
  ]
  for (const [href, init, more] of left) {
    const e = r.click(r.link(href, more), init)
    assert.equal(e.defaultPrevented, false, href + JSON.stringify(init))
  }
  // a click that is not on a link, and a click another handler took
  assert.equal(r.click(r.d.querySelector('#copy')!).defaultPrevented, false)
  const a = r.link('/b/')
  assert.equal(r.click(a, { defaultPrevented: true }).defaultPrevented, true)
  await flush()
  assert.deepEqual(r.fetched, [])
  assert.deepEqual(r.pushed, [])
  // a link of the site is taken over
  assert.equal(r.click(a).defaultPrevented, true)
  await flush()
  assert.deepEqual(r.fetched, ['/b/'])
  assert.deepEqual(r.assigned, [])
})

test('swaps_site_title_style', async () => {
  const doc = {
    ...A,
    lang: 'en',
  }
  const r = rig(
    doc,
    { '/b/': { at: { ...B, lang: 'fr' } } },
    {
      exec: (_t, d) => {
        // `document._r` is what the states script sets: it must be gone before the text runs again
        assert.equal((d as unknown as { _r?: number })._r, undefined)
      },
    },
  )
  ;(r.d as unknown as { _r: number })._r = 1
  const oldSite = r.d.querySelector('.s-site')!
  r.click(r.link('/b/'))
  await flush()
  assert.equal(text(r.d), 'about text')
  assert.notEqual(r.d.querySelector('.s-site'), oldSite)
  assert.equal(r.d.querySelectorAll('.s-site').length, 1)
  assert.equal(r.d.title, 'About')
  assert.equal(
    r.d.querySelector('style')!.text,
    '.b{--s-brand:var(--s-brand-l)}',
  )
  assert.equal(r.d.documentElement.lang, 'fr')
  assert.deepEqual(r.pushed, ['https://x.test/b/'])
  // the new page's own script text, once, after the new site is in the document
  assert.deepEqual(r.ran, ['RUN-B'])
  // focus on the new main, scroll to the top; the old page's scroll was kept for the way back
  assert.equal(r.d.querySelector('main')!.focused, 1)
  assert.equal(r.d.querySelector('main')!.tabIndex, -1)
  assert.deepEqual(r.scrolled.at(-1), [0, 0])
  assert.deepEqual(r.replaced, [{ y: 77 }])
  assert.equal(r.w.history.scrollRestoration, 'auto')
  // the script files stay: a swap removes none, and adds none here
  assert.equal(r.d.querySelectorAll('script').length, 2)
})

test('culm:nav: one event on document after each swap, click or back and forward, with the new title, text and address already in place; the push comes after the title and before the new page', async () => {
  const r = rig(A, { '/b/': { at: B }, '/': { at: A } })
  assert.equal(
    r.navs.length,
    0,
    'none on load: the page that loaded it is not a swap',
  )
  r.click(r.link('/b/'))
  await flush()
  assert.deepEqual(r.navs, [
    {
      title: 'About',
      copy: 'about text',
      href: 'https://x.test/b/',
      pushed: 1,
    },
  ])
  // the entry is pushed once the new title is in the document, so a listener on history reads the new page's
  assert.deepEqual(r.titleAtPush, ['About'])
  // and before the new page goes in, so what it names by a relative address resolves against its own address
  assert.deepEqual(r.textAtPush, ['home text'])
  r.pop('/', { y: 5 })
  await flush()
  r.pop('/b/', null)
  await flush()
  assert.deepEqual(
    r.navs.map(n => [n.title, n.copy, n.href]),
    [
      ['About', 'about text', 'https://x.test/b/'],
      ['Home', 'home text', 'https://x.test/'],
      ['About', 'about text', 'https://x.test/b/'],
    ],
  )
  assert.equal(r.pushed.length, 1, 'going back and forward pushes nothing')
  // a click that falls back to a full load, and a step within one page, are no swap
  const q = rig(A, { '/x/': { at: { ...B, n: '0' } } })
  q.click(q.link('/x/'))
  await flush()
  q.pop('/#t', null)
  await flush()
  assert.equal(q.navs.length, 0)
  assert.deepEqual(q.assigned, ['https://x.test/x/'])
})

test('culm:nav fires inside a view transition too, once', async () => {
  const r = rig(A, { '/b/': { at: B } }, { vt: true })
  r.click(r.link('/b/'))
  await flush()
  assert.equal(r.navs.length, 1)
  assert.equal(r.navs[0]!.title, 'About')
})

test('uses a view transition where the browser has one', async () => {
  const r = rig(A, { '/b/': { at: B } }, { vt: true })
  r.click(r.link('/b/'))
  await flush()
  assert.equal(r.d.vt, 1)
  assert.equal(text(r.d), 'about text')
  assert.equal(r.pushed.length, 1)
  assert.deepEqual(r.assigned, [])
  assert.deepEqual(r.replacedLoc, [])
})

test('no view transition for a visitor who asks for less motion', async () => {
  const r = rig(A, { '/b/': { at: B } }, { vt: true, reduced: true })
  r.click(r.link('/b/'))
  await flush()
  assert.equal(r.d.vt, 0)
  assert.equal(text(r.d), 'about text')
})

test('full_load_when_marked', async () => {
  const routes: Record<string, Route> = {
    '/zero/': { at: { ...B, n: '0' } },
    '/none/': { at: { ...B, n: undefined } },
    '/down/': { fail: true },
    '/gone/': { status: 404 },
    '/moved/': { status: 301 },
    '/data/': { type: 'application/json', at: B },
    '/ok/': { at: B },
  }
  const r = rig(A, routes)
  // one at a time: a click while an earlier one is waiting supersedes it
  for (const p of [
    '/zero/',
    '/none/',
    '/down/',
    '/gone/',
    '/moved/',
    '/data/',
  ]) {
    r.click(r.link(p))
    await flush()
  }
  assert.deepEqual(
    r.assigned.sort(),
    ['data', 'down', 'gone', 'moved', 'none', 'zero'].map(
      p => `https://x.test/${p}/`,
    ),
  )
  assert.deepEqual(r.pushed, [])
  assert.equal(text(r.d), 'home text')
  // a failure is left to the browser at once, and a good page right after still swaps
  r.click(r.link('/ok/'))
  await flush()
  assert.equal(text(r.d), 'about text')

  // a current page that is marked 0 (or not at all) leaves the link to the browser, with no fetch
  for (const n of ['0', undefined]) {
    const z = rig({ ...A, n }, { '/ok/': { at: B } })
    assert.equal(z.click(z.link('/ok/')).defaultPrevented, false, String(n))
    await flush()
    assert.deepEqual(z.fetched, [], String(n))
    assert.deepEqual(z.assigned, [], String(n))
    assert.deepEqual(z.pushed, [], String(n))
  }
})

test('a redirect (the host adds the slash) is followed and the address it ends at is pushed', async () => {
  const r = rig(A, {
    '/b': { at: B, from: '/b/' },
    '/out': { at: B, from: 'https://other.test/b/' },
  })
  r.click(r.link('/b#team'))
  await flush()
  assert.equal(text(r.d), 'about text')
  assert.deepEqual(r.pushed, ['https://x.test/b/#team'])
  assert.deepEqual(r.assigned, [])
  // an answer from another origin is never used
  r.click(r.link('/out'))
  await flush()
  assert.deepEqual(r.assigned, ['https://x.test/out'])
  assert.equal(r.pushed.length, 1)
})

test('back_restores', async () => {
  const r = rig(A, { '/b/': { at: B }, '/': { at: A } })
  r.click(r.link('/b/'))
  await flush()
  assert.equal(text(r.d), 'about text')
  // back: the address is already the old one, the state is what the old page left
  r.pop('/', { y: 120 })
  await flush()
  assert.equal(text(r.d), 'home text')
  assert.equal(r.d.title, 'Home')
  assert.equal(
    r.d.querySelector('style')!.text,
    '.a{--s-brand:var(--s-brand-l)}',
  )
  assert.deepEqual(r.scrolled.at(-1), [0, 120])
  assert.equal(r.pushed.length, 1, 'going back pushes nothing')
  assert.deepEqual(r.assigned, [])
  // an entry with no state goes to the top
  r.pop('/b/', null)
  await flush()
  assert.equal(text(r.d), 'about text')
  assert.deepEqual(r.scrolled.at(-1), [0, 0])
  // a step between two places of one page is the browser's
  const before = r.fetched.length
  r.pop('/b/#x', null)
  await flush()
  assert.equal(r.fetched.length, before)
})

test('needs_a_script_not_loaded', async () => {
  const r = rig(A, {
    '/live/': { at: { ...B, files: ['nav.js', 'live.js'] } },
    '/less/': { at: { ...B, files: [] } },
  })
  r.click(r.link('/live/'))
  await flush()
  assert.deepEqual(r.assigned, ['https://x.test/live/'])
  assert.equal(text(r.d), 'home text')
  // fewer scripts is a swap; an unrelated file outside `_culm/` is not a script of the set
  r.click(r.link('/less/'))
  await flush()
  assert.equal(text(r.d), 'about text')
  assert.deepEqual(r.assigned, ['https://x.test/live/'])
  // a page that started with live may swap to one without and back to one that has it
  const l = rig(
    { ...A, files: ['nav.js', 'live.js'] },
    {
      '/b/': { at: B },
      '/c/': { at: { ...B, main: 'c', files: ['live.js', 'nav.js'] } },
    },
  )
  l.click(l.link('/b/'))
  await flush()
  l.click(l.link('/c/'))
  await flush()
  assert.deepEqual(l.assigned, [])
  assert.equal(text(l.d), 'c')
})

test("a swap adds the page's tool files, once, with their hash, and no other file", async () => {
  // every file the compiler writes into `_culm/`, one of an island and names that only look like a tool file
  const own = Object.entries(shipped)
    .filter(([k]) => k.endsWith('_PATH'))
    .map(([, v]) => (v as string).slice('_culm/'.length))
  assert.ok(own.length >= 9)
  const more = [
    'agent.js',
    'agent-tools.js',
    'agent-page.js',
    'list-agent.js',
    'my-agent.js',
    'islands/tools.0123abcd.js',
    'islands/page.js',
    'x/_culm/page.js',
    'mypage.js',
    'page.js?x=1',
    'page.js/evil.js',
    'pageXjs',
    'tools.mjs',
  ]
  const added: string[] = []
  for (const f of [...own, ...more]) {
    if (f === 'nav.js') continue
    const r = rig(A, {
      '/b/': {
        at: {
          ...B,
          files: ['nav.js'],
          scripts: [{ src: '/_culm/' + f, integrity: 'sha256-x' }],
        },
      },
      '/c/': { at: { ...B, files: ['nav.js', f] } },
      '/': { at: A },
    })
    const mine = () =>
      r.d.querySelectorAll('script').filter(s => s.src.endsWith('/_culm/' + f))
    r.click(r.link('/b/'))
    await flush()
    if (r.assigned.length) {
      assert.equal(mine().length, 0, f)
      continue
    }
    added.push(f)
    assert.deepEqual(
      mine().map(s => s.integrity),
      ['sha256-x'],
    )
    r.pop('/', null)
    await flush()
    r.click(r.link('/c/'))
    await flush()
    assert.equal(mine().length, 1, `${f} is added once`)
  }
  assert.deepEqual(added.sort(), [
    'agent-tools.js',
    'agent.js',
    'list-tools.js',
    'page.js',
    'search.js',
    'tools.js',
  ])
  // a file of the same name on another host, one with settings, and one of a host whose own name looks like a tool file
  for (const s of [
    { src: 'https://cdn.test/_culm/page.js' },
    { src: '/_culm/page.js', 'data-x': '1' },
  ] as Record<string, string>[]) {
    const r = rig(A, { '/b/': { at: { ...B, scripts: [s] } } })
    r.click(r.link('/b/'))
    await flush()
    assert.deepEqual(r.assigned, ['https://x.test/b/'], s.src)
  }
  const h = rig(
    A,
    { '/b/': { at: { ...B, files: ['nav.js', 'live.js'] } } },
    { origin: 'https://tools.js.test' },
  )
  h.click(h.link('/b/'))
  await flush()
  assert.deepEqual(h.assigned, ['https://tools.js.test/b/'])
})

test('a tool file that fails to load is asked for again by the next page that needs it, and one that loads is not', async () => {
  for (const f of ['page.js', 'list-tools.js', 'agent.js']) {
    const with_ = { ...B, files: ['nav.js', f] }
    const r = rig(A, { '/b/': { at: with_ }, '/': { at: A } })
    const mine = () =>
      r.d.querySelectorAll('script').filter(s => s.src.endsWith('/_culm/' + f))
    const round = async () => {
      r.click(r.link('/b/'))
      await flush()
      const tags = mine()
      r.pop('/', null)
      await flush()
      return tags
    }
    const [first] = await round()
    assert.ok(first)
    ;(first as unknown as { onerror(): void }).onerror()
    assert.equal(mine().length, 0)
    const [second] = await round()
    assert.ok(second && second !== first, `${f} is asked for again`)
    assert.deepEqual(await round(), [second], `${f} is kept once it loads`)
    assert.deepEqual(r.assigned, [])
  }
})
test('config_is_replaced', async () => {
  const scans: { connected: boolean; text: string; site: string }[] = []
  const r = rig(
    { ...A, live: '{"a":1}', files: ['nav.js', 'live.js'] },
    {
      '/b/': {
        at: { ...B, live: '{"b":2}', files: ['nav.js', 'live.js'] },
      },
      '/plain/': { at: { ...B, files: ['nav.js'] } },
    },
  )
  r.w.__culm = {
    scan: (root: El) =>
      scans.push({
        connected: root.isConnected,
        text: root.querySelector('#culm-live')?.text ?? '',
        site: root.querySelector('#copy')!.text,
      }),
  }
  r.click(r.link('/b/'))
  await flush()
  assert.equal(r.d.getElementById('culm-live')!.text, '{"b":2}')
  assert.equal(r.d.querySelectorAll('#culm-live').length, 1)
  // scanned once, after the new page was in the document, on a root that holds the new config
  assert.deepEqual(scans, [
    { connected: true, text: '{"b":2}', site: 'about text' },
  ])
  // a page with no config leaves no stale one
  r.click(r.link('/plain/'))
  await flush()
  assert.equal(r.d.getElementById('culm-live'), null)
  assert.equal(scans.length, 2)
})

test('email_listener_once', async () => {
  const MARK = '["pointerdown","f'
  const MAIL = MARK + 'ocusin","keydown","click"]'
  const mailing = (text: string) => `BASE;${MAIL}.map(add);${text}`
  const count = (r: ReturnType<typeof rig>) => r.d.ls.get('click')?.length ?? 0
  // the script texts add their own listener to `document` the way the email script does
  const exec = (t: string, d: Doc) => {
    if (t.includes('"pointerdown"')) d.addEventListener('click', () => {})
  }
  const here = mailing('A')
  const routes: Record<string, Route> = {
    '/b/': { at: { ...B, code: mailing('B') } },
    '/c/': { at: { ...B, code: mailing('C') } },
    '/plain/': { at: { ...B, code: 'BASE;PLAIN' } },
  }
  // the first page has it: three swaps leave one set
  const r = rig({ ...A, code: here }, routes, { exec })
  r.d.addEventListener('click', () => {}) // what the first run of the page added (the navigation script's own is the other)
  const own = count(r)
  for (const p of ['/b/', '/c/', '/b/'] as const) {
    r.click(r.link(p))
    await flush()
  }
  assert.equal(count(r), own, 'no new listener on document')
  assert.equal(r.ran.length, 3, 'each page text still ran in full')
  // the first page has none: the first page that has it adds it, once
  const p = rig({ ...A, code: 'BASE;PLAIN' }, routes, { exec })
  const base = count(p)
  p.click(p.link('/plain/'))
  await flush()
  assert.equal(count(p), base)
  for (const q of ['/b/', '/c/', '/b/'] as const) {
    p.click(p.link(q))
    await flush()
  }
  assert.equal(count(p), base + 1)
  // and a plain page afterwards adds none, and the shim leaves `addEventListener` the document's own again
  p.click(p.link('/plain/'))
  await flush()
  assert.equal(count(p), base + 1)
  assert.equal(Object.hasOwn(p.d, 'addEventListener'), false)
  // the marker the script looks for is the one the shipped email script starts with (scripts/__tests__/gen-scripts.spec.ts: no other script holds it)
  assert.ok(EMAIL_SCRIPT.includes(MARK))
  assert.ok(NAV_SCRIPT.includes(MARK))
})

test('keeps what is marked and exists in both pages', async () => {
  const r = rig(
    { ...A, keep: ['player', 'gone'] },
    {
      '/b/': { at: { ...B, keep: ['player', 'fresh'] } },
    },
  )
  const player = r.d.getElementById('player')!
  r.click(r.link('/b/'))
  await flush()
  // the same node, now in the new site
  assert.equal(r.d.getElementById('player'), player)
  assert.ok(player.isConnected)
  assert.equal(player.closest('.s-site'), r.d.querySelector('.s-site'))
  assert.equal(r.d.getElementById('gone'), null)
  assert.ok(r.d.getElementById('fresh'))
  assert.equal(r.d.querySelectorAll('[id=player]').length, 1)
})

test('only the latest click wins, and a late answer is dropped', async () => {
  const r = rig(A, {
    '/b/': { at: B },
    '/c/': { at: { ...B, main: 'c', title: 'C' } },
  })
  r.hold('/b/')
  r.click(r.link('/b/'))
  r.click(r.link('/c/'))
  await flush()
  r.release('/b/')
  await flush()
  assert.equal(r.d.title, 'C')
  assert.equal(r.pushed.length, 1)
  assert.deepEqual(r.assigned, [])
})

test('headers of an earlier click arriving after a later click have no say in the address', async () => {
  const r = rig(A, {
    '/b/': { at: B },
    '/c/': { at: { ...B, main: 'c', title: 'C' } },
  })
  // B's headers wait; C's headers come, its body waits; then B's headers come; then C's body
  r.hold('/b/')
  r.holdBody('/c/')
  r.click(r.link('/b/'))
  r.click(r.link('/c/'))
  await flush()
  r.release('/b/')
  await flush()
  r.releaseBody('/c/')
  await flush()
  assert.equal(r.d.title, 'C')
  assert.deepEqual(r.pushed, ['https://x.test/c/'])
  assert.deepEqual(r.assigned, [])
})

test('a step back while a click is in flight cancels it', async () => {
  const r = rig(A, { '/b/': { at: B }, '/c/': { at: { ...B, title: 'C' } } })
  r.hold('/b/')
  r.click(r.link('/b/'))
  // back to the page already shown: nothing to swap, and B must not land afterwards
  r.pop('/', null)
  await flush()
  r.release('/b/')
  await flush()
  assert.equal(r.d.title, 'Home')
  assert.deepEqual(r.pushed, [])
  // a step to another page while a click is in flight: the step wins
  const q = rig(A, { '/b/': { at: B }, '/c/': { at: { ...B, title: 'C' } } })
  q.hold('/b/')
  q.click(q.link('/b/'))
  q.pop('/c/', null)
  await flush()
  q.release('/b/')
  await flush()
  assert.equal(q.d.title, 'C')
  assert.deepEqual(q.pushed, [])
})

test('a page with another policy than this document is loaded in full', async () => {
  const P = "default-src 'none'; script-src 'sha256-old'"
  const r = rig(
    { ...A, policy: P },
    {
      '/same/': { at: { ...B, policy: P } },
      '/redeployed/': {
        at: { ...B, policy: "default-src 'none'; script-src 'sha256-new'" },
      },
      '/bare/': { at: B },
    },
  )
  r.click(r.link('/same/'))
  await flush()
  assert.equal(text(r.d), 'about text')
  assert.deepEqual(r.assigned, [])
  r.click(r.link('/redeployed/'))
  await flush()
  assert.deepEqual(r.assigned, ['https://x.test/redeployed/'])
  assert.equal(r.pushed.length, 1)
  // a page with no policy where this one has one is not the same site build either
  r.click(r.link('/bare/'))
  await flush()
  assert.deepEqual(r.assigned, [
    'https://x.test/redeployed/',
    'https://x.test/bare/',
  ])
})

test('a link with a fragment lands on its element', async () => {
  const r = rig(A, { '/b/': { at: { ...B, ids: ['team'] } } })
  r.click(r.link('/b/#team'))
  await flush()
  assert.deepEqual(r.pushed, ['https://x.test/b/#team'])
  assert.equal(r.d.getElementById('team')!.shown, 1)
  assert.equal(r.scrolled.length, 0, 'it did not go to the top as well')
  // a fragment with no element is the top
  const q = rig(A, { '/b/': { at: B } })
  q.click(q.link('/b/#nothing'))
  await flush()
  assert.deepEqual(q.scrolled.at(-1), [0, 0])
})

test('the shipped file', () => {
  assert.equal(NAV_PATH, '_culm/nav.js')
  // what a visitor downloads
  const sent = brotliCompressSync(NAV_SCRIPT).length
  assert.ok(sent <= 1350, String(sent))
  // ES2017: no syntax a visitor's older browser lacks, and nothing that writes markup
  assert.doesNotMatch(NAV_SCRIPT, /\?\.|\?\?|\|\|=|innerHTML|eval\(|import\(/)
})

// ---- the compiler's part

const registry = sampleRegistry()
const links = { page: (s: string) => s, file: (i: string) => `/f/${i}` }
const step: Step = {
  target: 'self',
  from: { xPx: 0 },
  to: { xPx: 100 },
  durationMs: 100,
}
const timeline: Motion = {
  trigger: 'load',
  steps: [{ ...step, target: 'children', staggerMs: 40 }],
}
const tagged = (html: string) => /<html[^>]* data-n="(\d)"/.exec(html)?.[1]
const metaOf = (html: string) =>
  /<meta http-equiv="Content-Security-Policy" content="([^"]*)"/
    .exec(html)![1]
    .replaceAll('&#39;', "'")

test('a site that swaps: a page that can swap loads nav.js; every page is marked and carries the one policy', () => {
  const doc = twoPages([para('a', 'Home')], [para('b', 'About')], {
    navigation: 'swap',
  })
  doc.pages[1].root.children![0] = {
    ...node('box', 'column', [para('b1', 'About'), para('b2', 'two')]),
    motion: timeline,
  }
  const s = compileSite(doc, { registry, links })
  assert.deepEqual(s.problems, [])
  const pages = s.files.filter(f => f.path.endsWith('index.html'))
  assert.equal(pages.length, 2)
  for (const f of pages) {
    // a page loaded in full never swaps, so it has no nav tag; the one policy still lists the file
    const tag = new RegExp(
      `<script defer src="/_culm/nav.js" integrity="${NAV_INTEGRITY.replace(/[+/]/g, '\\$&')}"></script>`,
    )
    assert.equal(tag.test(f.content), tagged(f.content) === '1', f.path)
    assert.ok(metaOf(f.content).includes(`'${NAV_INTEGRITY}'`), f.path)
    assert.match(metaOf(f.content), /connect-src 'self';/)
  }
  // a timeline is loaded in full, and says so; a page with base only is swapped
  assert.deepEqual(
    pages.map(f => tagged(f.content)),
    ['1', '0'],
  )
  assert.equal(new Set(pages.map(f => metaOf(f.content))).size, 1)
  assert.equal(
    s.files.find(f => f.path === '_culm/nav.js')!.content,
    NAV_SCRIPT,
  )
  assert.deepEqual(
    s.manifest.scripts.find(x => x.name === 'nav'),
    { name: 'nav', bytes: byteLength(NAV_SCRIPT), pages: ['home'] },
  )
})

test('a site without navigation has no nav file, no mark and no self connect', () => {
  const s = compileSite(twoPages([para('a', 'Home')], [para('b', 'About')]), {
    registry,
    links,
  })
  assert.deepEqual(s.problems, [])
  assert.equal(
    s.files.some(f => f.path === '_culm/nav.js'),
    false,
  )
  assert.equal(
    s.manifest.scripts.some(x => x.name === 'nav'),
    false,
  )
  for (const f of s.files.filter(f => f.path.endsWith('index.html'))) {
    assert.equal(tagged(f.content), undefined)
    assert.doesNotMatch(f.content, /nav\.js/)
    assert.match(metaOf(f.content), /connect-src 'none';/)
  }
})

test('the editor and the probe page carry neither the script nor the mark', () => {
  const doc = twoPages([para('a', 'Home')], [para('b', 'About')], {
    navigation: 'swap',
  })
  for (const mode of ['edit', 'measure'] as const) {
    const r = compilePage(doc, 'home', { registry, links, mode })
    assert.ok(r.ok)
    assert.equal(tagged(r.html), undefined, mode)
    assert.doesNotMatch(r.html, /nav\.js/, mode)
  }
})

test('a malformed percent-escape in the fragment does not trigger a full reload', async () => {
  const r = rig(A, { '/b/': { at: B } })
  r.click(r.link('/b/#%E0%A4%A'))
  await flush()
  assert.equal(text(r.d), 'about text')
  assert.deepEqual(r.assigned, [])
  assert.deepEqual(r.scrolled.at(-1), [0, 0])
})

test('a throwing inline script still restores document.addEventListener', async () => {
  const MARK = '["pointerdown","focusin"'
  const r = rig(
    { ...A, code: `BASE;${MARK}]` },
    { '/b/': { at: { ...B, code: 'THROW' } } },
    {
      exec: t => {
        if (t === 'THROW') throw new Error('script boom')
      },
    },
  )
  r.click(r.link('/b/'))
  await flush()
  assert.equal(Object.hasOwn(r.d, 'addEventListener'), false)
  // the browser reports the error; the page is in place, as it is after a full load of a page whose script throws
  assert.equal(text(r.d), 'about text')
  assert.deepEqual(r.pushed, ['https://x.test/b/'])
  assert.deepEqual(r.assigned, [])
  assert.deepEqual(r.replacedLoc, [])
})

test('missing .s-site or <style> falls back before detaching data-n-keep, changing title, or pushing history', async () => {
  const r = rig(
    { ...A, keep: ['player'] },
    {
      '/no-site/': { at: { ...B, noSite: true } },
      '/no-style/': { at: { ...B, noStyle: true } },
    },
  )
  const player = r.d.getElementById('player')!
  for (const p of ['/no-site/', '/no-style/']) {
    r.click(r.link(p))
    await flush()
    assert.equal(r.d.title, 'Home', p)
    assert.deepEqual(r.pushed, [], p)
    assert.equal(r.d.getElementById('player'), player, p)
    assert.equal(player.isConnected, true, p)
    assert.equal(text(r.d), 'home text', p)
  }
  assert.deepEqual(r.assigned, [
    'https://x.test/no-site/',
    'https://x.test/no-style/',
  ])
  assert.deepEqual(r.replacedLoc, [])
})

test('popstate failure falls back with location.replace rather than location.assign', async () => {
  const r = rig(A, {
    '/b/': { at: B },
    '/gone/': { status: 404 },
    '/zero/': { at: { ...B, n: '0' } },
  })
  r.pop('/gone/', null)
  await flush()
  r.pop('/zero/', null)
  await flush()
  assert.deepEqual(r.assigned, [])
  assert.deepEqual(r.replacedLoc, [
    'https://x.test/gone/',
    'https://x.test/zero/',
  ])
})

test('a skipped view transition whose ready and finished reject leaves no unhandled rejection', async () => {
  const unhandled: unknown[] = []
  const onReject = (reason: unknown) => unhandled.push(reason)
  process.on('unhandledRejection', onReject)
  try {
    const r = rig(A, { '/b/': { at: B } }, { vt: true, vtReject: true })
    r.click(r.link('/b/'))
    await flush()
    assert.equal(r.d.vt, 1)
    assert.equal(text(r.d), 'about text')
    assert.deepEqual(r.assigned, [])
    assert.deepEqual(r.replacedLoc, [])
    assert.deepEqual(unhandled, [])
  } finally {
    process.off('unhandledRejection', onReject)
  }
})

test('prepended vendor or island <style> tags are not clobbered on swap', async () => {
  // Case 1: vendor <style> was already prepended before navHost booted
  const r = rig(
    {
      ...A,
      prependStyle: '.vendor .s-site{color:red}',
      style: '.s-site{--s-brand:var(--s-brand-l)}',
    },
    {
      '/b/': {
        at: { ...B, style: '.s-site{--s-brand:var(--s-brand-l);top:0}' },
      },
    },
  )
  r.click(r.link('/b/'))
  await flush()
  const styles = r.d.querySelectorAll('style')
  assert.equal(styles.length, 2)
  assert.equal(styles[0]!.text, '.vendor .s-site{color:red}')
  assert.equal(styles[1]!.text, '.s-site{--s-brand:var(--s-brand-l);top:0}')

  // Case 2: vendor/island <style> is prepended after navHost booted
  const q = rig(
    { ...A, style: '.s-site{--s-brand:var(--s-brand-l)}' },
    {
      '/b/': {
        at: { ...B, style: '.s-site{--s-brand:var(--s-brand-l);top:0}' },
      },
    },
  )
  const head = q.d.querySelector('head')!
  const late = new El('style', {}, [], '.island{display:block}')
  late.parent = head
  head.kids.unshift(late)
  q.click(q.link('/b/'))
  await flush()
  const qStyles = q.d.querySelectorAll('style')
  assert.equal(qStyles.length, 2)
  assert.equal(qStyles[0]!.text, '.island{display:block}')
  assert.equal(qStyles[1]!.text, '.s-site{--s-brand:var(--s-brand-l);top:0}')
})

test("a style a host wrote before the fetched page's own is never taken for it, and a page with no style of its own is loaded in full", async () => {
  const host = '.s-site{--s-brand:red;background:var(--s-brand-l)}'
  const r = rig(
    { ...A, prependStyle: host },
    {
      '/b/': { at: { ...B, prependStyle: host } },
      '/bare/': { at: { ...B, prependStyle: host, noStyle: true } },
    },
  )
  r.click(r.link('/b/'))
  await flush()
  assert.deepEqual(
    r.d.querySelectorAll('style').map(x => x.text),
    [host, B.style],
  )
  r.click(r.link('/bare/'))
  await flush()
  assert.deepEqual(r.assigned, ['https://x.test/bare/'])
  assert.deepEqual(r.pushed, ['https://x.test/b/'])
})

test('redeploy changing tracker data-* attributes on beacon.js or vendors.js triggers a full reload', async () => {
  const P = "default-src 'none'; script-src 'sha256-same'"
  const baseScripts: Record<string, string>[] = [
    {
      src: '/_culm/beacon.js',
      'data-plausible': 'a.example',
      'data-plausible-api': 'https://plausible.io/api/event',
    },
    {
      src: '/_culm/vendors.js',
      'data-ga4': 'G-OLD1234',
      'data-consent': 'ask',
    },
  ]
  const r = rig(
    { ...A, policy: P, scripts: baseScripts },
    {
      '/reordered/': {
        at: {
          ...B,
          policy: P,
          scripts: [
            {
              src: '/_culm/beacon.js',
              'data-plausible-api': 'https://plausible.io/api/event',
              'data-plausible': 'a.example',
            },
            {
              src: '/_culm/vendors.js',
              'data-consent': 'ask',
              'data-ga4': 'G-OLD1234',
            },
          ],
        },
      },
      '/ga-changed/': {
        at: {
          ...B,
          policy: P,
          scripts: [
            baseScripts[0]!,
            {
              src: '/_culm/vendors.js',
              'data-ga4': 'G-NEW5678',
              'data-consent': 'ask',
            },
          ],
        },
      },
      '/consent-changed/': {
        at: {
          ...B,
          policy: P,
          scripts: [
            baseScripts[0]!,
            {
              src: '/_culm/vendors.js',
              'data-ga4': 'G-OLD1234',
            },
          ],
        },
      },
      '/plausible-changed/': {
        at: {
          ...B,
          policy: P,
          scripts: [
            {
              src: '/_culm/beacon.js',
              'data-plausible': 'b.example',
              'data-plausible-api': 'https://plausible.io/api/event',
            },
            baseScripts[1]!,
          ],
        },
      },
    },
  )
  // identical data-* attributes in different attribute order still swap
  r.click(r.link('/reordered/'))
  await flush()
  assert.equal(text(r.d), 'about text')
  assert.deepEqual(r.assigned, [])
  // any change to tracker IDs, paths, or consent reloads in full even with unchanged CSP
  for (const p of [
    '/ga-changed/',
    '/consent-changed/',
    '/plausible-changed/',
  ]) {
    r.click(r.link(p))
    await flush()
  }
  assert.deepEqual(r.assigned, [
    'https://x.test/ga-changed/',
    'https://x.test/consent-changed/',
    'https://x.test/plausible-changed/',
  ])
})
