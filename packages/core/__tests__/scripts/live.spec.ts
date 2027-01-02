import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LIVE_SCRIPT } from '../../src/scripts/scriptsMin.ts'
import { hostLive } from '../../src/scripts/liveHost.ts'
import { byteLength } from '../../src/compile/budgets.ts'

// A stand-in document: just what the live script reads, with the browser's behaviour for those calls.
type Fn = (e?: unknown) => void
class El {
  attrs = new Map<string, string>()
  kids: El[] = []
  parent?: El
  ls = new Map<string, Fn[]>()
  value = ''
  text = ''
  href = ''
  content?: El
  constructor(
    public tag: string,
    a: Record<string, string> = {},
    kids: El[] = [],
  ) {
    for (const k in a) this.attrs.set(k, a[k]!)
    kids.forEach(k => this.appendChild(k))
  }
  get isConnected(): boolean {
    // eslint-disable-next-line @typescript-eslint/no-this-alias -- a DOM stub walks its own parent chain
    let e: El = this
    while (e.parent) e = e.parent
    return e.tag === 'html'
  }
  get textContent() {
    return this.text
  }
  set textContent(v: string) {
    this.text = v
  }
  get firstElementChild() {
    return this.kids[0] ?? null
  }
  get parentNode(): El | null {
    return this.parent ?? null
  }
  appendChild(k: El) {
    k.parent = this
    this.kids.push(k)
    return k
  }
  append(k: El) {
    this.appendChild(k)
  }
  /** A click on a link that is in the page goes where the link says; one that is not in the page reaches nothing. */
  click() {
    if (this.tag !== 'a' || !this.isConnected) return
    clicked.push(this.href)
    log.push('goTo=' + this.href)
  }
  insertBefore(k: El, ref: El) {
    k.parent = this
    this.kids.splice(this.kids.indexOf(ref), 0, k)
    return k
  }
  remove() {
    if (this.parent) this.parent.kids.splice(this.parent.kids.indexOf(this), 1)
    this.parent = undefined
  }
  cloneNode(): El {
    const c = new El(
      this.tag,
      Object.fromEntries(this.attrs),
      this.kids.map(k => k.cloneNode()),
    )
    c.text = this.text
    if (this.content) c.content = this.content.cloneNode()
    return c
  }
  getAttribute(k: string) {
    return this.attrs.get(k) ?? null
  }
  setAttribute(k: string, v: string) {
    this.attrs.set(k, '' + v)
    log.push(`${k}=${v}`)
  }
  removeAttribute(k: string) {
    this.attrs.delete(k)
  }
  matches(sel: string): boolean {
    return sel.split(',').some(one => {
      if (one === '*') return true
      const m = /^\s*([a-z]*)((?:\[[^\]]+\])*)\s*$/.exec(
        one.replace(/#([\w-]+)/, '[id=$1]'),
      )
      if (!m) throw Error('stand-in selector: ' + one)
      if (m[1] && m[1] !== this.tag) return false
      return [...m[2]!.matchAll(/\[([^\]=]+)(?:=("?)([^\]"]*)\2)?\]/g)].every(
        a =>
          a[3] === undefined
            ? this.attrs.has(a[1]!)
            : this.attrs.get(a[1]!) === a[3],
      )
    })
  }
  querySelectorAll(sel: string): El[] {
    return this.kids.flatMap(k => [
      ...(El.prototype.matches.call(k, sel) ? [k] : []),
      ...El.prototype.querySelectorAll.call(k, sel),
    ])
  }
  before(k: El) {
    this.parent!.insertBefore(k, this)
  }
  replaceWith(k: El) {
    this.before(k)
    this.remove()
  }
  querySelector(sel: string) {
    return El.prototype.querySelectorAll.call(this, sel)[0] ?? null
  }
  closest(sel: string): El | null {
    // eslint-disable-next-line @typescript-eslint/no-this-alias -- a DOM stub walks its own parent chain
    for (let e: El | undefined = this; e; e = e.parent)
      if (El.prototype.matches.call(e, sel)) return e
    return null
  }
  addEventListener(t: string, f: Fn) {
    this.ls.set(t, [...(this.ls.get(t) ?? []), f])
  }
  fire(t: string) {
    const e = { preventDefault: () => (prevented += 1) }
    ;(this.ls.get(t) ?? []).forEach(f => f(e))
  }
}
let log: string[] = []
let clicked: string[] = []
let prevented = 0

type Call = {
  url: string
  init: {
    method?: string
    headers: Record<string, string>
    credentials: string
    keepalive?: boolean
    body?: string
    signal: AbortSignal
  }
  ok(body: unknown): void
  bad(status?: number, body?: unknown): void
  html(): void
}

function rig(
  o: {
    config?: unknown
    html?: El[]
    deny?: 'session' | 'local'
    stored?: Record<string, string>
    /** Indexes of requests whose fetch ignores the abort signal, so their reply can still arrive late. */
    ignoreAbort?: number[]
    /** The states script's one state write, when the page has that script. */
    put?: (h: El, k: string, v: string) => void
    /** Optional HTMLFormElement constructor for DOM clobbering tests. */
    HTMLFormElement?: unknown
  } = {},
) {
  log = []
  prevented = 0
  const config = o.config ?? { b: {}, s: {}, v: {}, pages: {} }
  const body = new El('body', {}, [
    new El('script', { id: 'culm-live' }),
    ...(o.html ?? []),
  ])
  body.kids[0]!.text = JSON.stringify(config)
  const html = new El('html', {}, [body])
  const calls: Call[] = []
  const timers: { at: number; f: () => void; every?: number; id: number }[] = []
  let now = 0
  let id = 0
  const store = (deny: boolean, seed: Record<string, string> = {}) => {
    const m = new Map(Object.entries(seed))
    return {
      m,
      s: {
        getItem: (k: string) => {
          if (deny) throw Error('denied')
          return m.get(k) ?? null
        },
        setItem: (k: string, v: string) => {
          if (deny) throw Error('denied')
          m.set(k, v)
        },
        removeItem: (k: string) => {
          if (deny) throw Error('denied')
          m.delete(k)
        },
      },
    }
  }
  const session = store(o.deny === 'session', o.stored)
  const local = store(o.deny === 'local')
  const nav: string[] = (clicked = [])
  const w = {
    // the script reads the address; a page change is a click on a link, never an address it sets
    location: Object.freeze({ href: 'https://x.test/here' }),
    fetch: (url: string, init: Call['init']) =>
      new Promise((resolve, reject) => {
        const n = calls.length
        calls.push({
          url,
          init,
          ok: body =>
            resolve({ ok: true, status: 200, json: async () => body }),
          bad: (status = 401, body = {}) =>
            resolve({ ok: false, status, json: async () => body }),
          html: () =>
            resolve({
              ok: true,
              status: 200,
              json: () => Promise.reject(new SyntaxError('not json')),
            }),
        })
        if (!o.ignoreAbort?.includes(n))
          init.signal?.addEventListener('abort', () =>
            reject(new Error('abort')),
          )
      }),
    // the guard on a second press, which the browser specs drive (tools `rows`)
    addEventListener: () => {},
    setTimeout: (f: () => void, ms: number) => {
      timers.push({ at: now + ms, f, id: ++id })
      return id
    },
    clearTimeout: (t: number) => {
      const i = timers.findIndex(x => x.id === t)
      if (i >= 0) timers.splice(i, 1)
    },
    setInterval: (f: () => void, ms: number) => {
      timers.push({ at: now + ms, f, every: ms, id: ++id })
      return id
    },
    clearInterval: (t: number) => w.clearTimeout(t),
    get sessionStorage() {
      if (o.deny === 'session') throw Error('denied')
      return session.s
    },
    get localStorage() {
      if (o.deny === 'local') throw Error('denied')
      return local.s
    },
    __culm: undefined as undefined | Record<string, (...a: unknown[]) => never>,
    // what is watched is in view at once
    IntersectionObserver: class {
      constructor(private f: (es: unknown[]) => void) {}
      observe(target: unknown) {
        this.f([{ target, isIntersecting: true }])
      }
    },
    HTMLFormElement: o.HTMLFormElement ?? class {},
  }
  const doc = {
    _P: o.put,
    URL: w.location.href,
    contains: (e: El) => {
      let x: El | undefined = e
      while (x && x !== html) x = x.parent
      return !!x
    },
    documentElement: html,
    body,
    createElement: (tag: string) => new El(tag),
    getElementById: (i: string) => html.querySelector(`[id=${i}]`),
    querySelectorAll: (s: string) => html.querySelectorAll(s),
    querySelector: (s: string) => html.querySelector(s),
  }
  // the script reaches AbortSignal listeners through the real one
  const tick = async (ms: number) => {
    const end = now + ms
    for (;;) {
      timers.sort((a, b) => a.at - b.at)
      const t = timers[0]
      if (!t || t.at > end) break
      now = t.at
      if (t.every) t.at += t.every
      else timers.shift()
      t.f()
      await flush()
    }
    now = end
    await flush()
  }
  hostLive(doc as never, w as never)
  return {
    html,
    body,
    calls,
    w,
    store: { session, local },
    nav,
    tick,
    culm: () =>
      (w.__culm ?? {}) as unknown as {
        get(n: string): unknown
        set(n: string, v: unknown): void
        load(s: string, send?: Record<string, unknown>): Promise<unknown[]>
        scan(r: unknown): void
      },
  }
}
const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise(r => setImmediate(r))
}

const rowTpl = () => {
  const tpl = new El('template')
  tpl.content = new El('#fragment', {}, [
    new El('li', {}, [
      new El('span', { 'data-l-text': 'title' }),
      new El('a', { 'data-l-href': 'url' }),
      new El('img', { 'data-l-src': 'img' }),
    ]),
  ])
  return tpl
}
const list = (live: unknown, max = 3, extra: Record<string, string> = {}) =>
  new El(
    'ul',
    {
      id: 'w-list',
      'data-l': JSON.stringify(live),
      'data-s-live': 'loading',
      'data-l-max': '' + max,
      ...extra,
    },
    [rowTpl()],
  )
const rowsOf = (ul: El) => ul.kids.filter(k => k.tag === 'li')
const titles = (ul: El) => rowsOf(ul).map(r => r.kids[0]!.text)

const API = 'https://api.test'
const ITEMS = ['api', '/items', 'GET', 0]
const cfg = (more: Record<string, unknown> = {}) => ({
  b: { api: API, other: 'https://other.test' },
  s: {
    items: ITEMS,
    otherItems: ['other', '/items', 'GET', 0],
    save: ['api', '/save', 'POST', 0],
    cookie: ['api', '/c', 'GET', 1],
  },
  v: {
    q: ['text', '', 'view'],
    n: ['number', 0, 'view'],
    token: ['text', '', 'view', 'api'],
    ...more,
  },
  pages: { next: '/next/' },
})

test('superseded_reply_is_dropped', async () => {
  const mk = () =>
    list({
      source: 'items',
      load: 'view',
      rows: 'rows',
      send: { q: { value: 'q' } },
      else: [{ show: 'oops', is: 'on' }],
    })
  const go = async (ul: El) => {
    // the first request's fetch ignores the abort: its reply can arrive after the second's
    const r = rig({ config: cfg(), html: [ul], ignoreAbort: [0] })
    assert.equal(r.calls.length, 1)
    assert.equal(ul.getAttribute('data-s-live'), 'loading')
    r.culm().set('q', 'b')
    await r.tick(300)
    assert.equal(r.calls.length, 2)
    // the first request was aborted by the second
    assert.equal(r.calls[0]!.init.signal.aborted, true)
    assert.equal(r.calls[1]!.init.signal.aborted, false)
    assert.match(r.calls[1]!.url, /\?q=b$/)
    r.calls[1]!.ok({ rows: [{ title: 'B' }] })
    await flush()
    return r
  }
  // a late good reply must not replace the newer rows
  const a = mk()
  const r = await go(a)
  r.calls[0]!.ok({ rows: [{ title: 'A1' }, { title: 'A2' }] })
  await flush()
  assert.deepEqual(titles(a), ['B'])
  assert.equal(a.getAttribute('data-s-live'), 'ready')
  // a late failure must not turn the newer answer into an error, nor run else
  const b = mk()
  b.attrs.set('data-s-oops', 'off')
  const s = await go(b)
  s.calls[0]!.bad()
  await flush()
  assert.deepEqual(titles(b), ['B'])
  assert.equal(b.getAttribute('data-s-live'), 'ready')
  assert.equal(b.getAttribute('data-s-oops'), 'off')
})

test('a show reply goes through the states write when it is there, and sets the attribute itself when it is not', async () => {
  const mk = () =>
    new El(
      'form',
      {
        'data-l': JSON.stringify({
          source: 'save',
          load: 'submit',
          then: [{ show: 'done', is: 'on' }],
        }),
        'data-s-done': 'off',
        'data-s-live': 'loading',
      },
      [new El('input', { 'data-key': 'a' })],
    )
  const wrote: string[] = []
  const f = mk()
  const r = rig({
    config: cfg(),
    html: [f],
    put: (h, k, v) => wrote.push(`${h.tag}:${k}=${v}`),
  })
  f.fire('submit')
  r.calls[0]!.ok({})
  await flush()
  assert.deepEqual(wrote, ['form:data-s-done=on'])
  assert.equal(f.getAttribute('data-s-done'), 'off', 'the write is the states')
  const g = mk()
  const r2 = rig({ config: cfg(), html: [g] })
  g.fire('submit')
  r2.calls[0]!.ok({})
  await flush()
  assert.equal(g.getAttribute('data-s-done'), 'on')
})

test('replies_run_in_order_goTo_last', async () => {
  const form = new El(
    'form',
    {
      'data-l': JSON.stringify({
        source: 'save',
        load: 'submit',
        then: [
          { goTo: 'next' },
          { store: 'token', field: 'token' },
          { show: 'done', is: 'on' },
          { clear: 'q' },
        ],
      }),
      'data-s-done': 'off',
      'data-s-live': 'loading',
    },
    [new El('input', { 'data-key': 'a' })],
  )
  const r = rig({ config: cfg(), html: [form] })
  r.culm().set('q', 'x')
  log.length = 0
  form.fire('submit')
  assert.equal(prevented, 1)
  r.calls[0]!.ok({ token: 'abc' })
  await flush()
  const at = (s: string) => log.findIndex(l => l === s)
  assert.ok(at('data-v-token=set') >= 0, log.join())
  assert.ok(at('data-s-done=on') > at('data-v-token=set'))
  assert.ok(at('data-v-q=') > at('data-s-done=on'))
  assert.ok(at('goTo=/next/') > at('data-v-q='))
  assert.equal(log.at(-1), 'goTo=/next/')
  // the link it clicked does not stay in the page
  assert.deepEqual(r.body.querySelectorAll('a'), [])
  // a secret reads only as set or unset, never as its text
  assert.equal(r.culm().get('token'), 'set')
  // a goTo with no entry in the page config does nothing
  const gone = new El('form', {
    'data-l': JSON.stringify({
      source: 'save',
      load: 'submit',
      then: [{ goTo: 'gone' }],
    }),
  })
  const r2 = rig({ config: cfg(), html: [gone] })
  gone.fire('submit')
  r2.calls[0]!.ok({})
  await flush()
  assert.deepEqual(r2.nav, [])
  // of two that both run, the last one goes, and only that one
  const two = new El('form', {
    'data-l': JSON.stringify({
      source: 'save',
      load: 'submit',
      then: [{ goTo: 'next' }, { goTo: 'last' }],
      else: [{ goTo: 'last' }, { status: 401, goTo: 'next' }],
    }),
  })
  const pages = { next: '/next/', last: '/last/' }
  const r3 = rig({ config: { ...cfg(), pages }, html: [two] })
  two.fire('submit')
  r3.calls[0]!.ok({})
  await flush()
  assert.deepEqual(r3.nav, ['/last/'])
  two.fire('submit')
  r3.calls[1]!.bad(401)
  await flush()
  assert.deepEqual(r3.nav, ['/last/', '/next/'])
  two.fire('submit')
  r3.calls[2]!.bad(500)
  await flush()
  assert.deepEqual(r3.nav, ['/last/', '/next/', '/last/'])
})

test('an empty text, 0 and false are three values: each is set, kept and sent as its own type', () => {
  const r = rig({
    config: cfg({
      t: ['text', 'x', 'visits'],
      m: ['number', 5, 'visits'],
      b: ['boolean', true, 'visits'],
    }),
    html: [],
  })
  const { get, set } = r.culm()
  const kept = (n: string) => r.store.local.m.get('culm-v-' + n)
  // [the value, what is set, what it then holds, what is kept]; a value at its start is not kept
  const steps: [string, unknown, unknown, string | undefined][] = [
    ['t', '', '', '""'],
    ['t', 0, '0', '"0"'],
    ['t', '', '', '""'],
    ['t', false, 'false', '"false"'],
    ['t', 'x', 'x', undefined],
    ['m', 0, 0, '0'],
    ['m', '', 0, '0'],
    ['m', '0', 0, '0'],
    ['m', 5, 5, undefined],
    ['b', false, false, 'false'],
    ['b', 0, false, 'false'],
    ['b', '', false, 'false'],
    ['b', 'true', true, undefined],
  ]
  for (const [n, x, held, stored] of steps) {
    set(n, x)
    assert.strictEqual(get(n), held, `${n} set to ${JSON.stringify(x)}`)
    assert.strictEqual(kept(n), stored, `${n} set to ${JSON.stringify(x)}`)
  }
})

test('view_tab_visits', () => {
  const config = cfg({
    a: ['text', 'x', 'view'],
    b: ['text', 'x', 'tab'],
    c: ['text', 'x', 'visits'],
  })
  const r = rig({ config })
  for (const k of ['a', 'b', 'c']) r.culm().set(k, 'y-' + k)
  assert.deepEqual([...r.store.session.m], [['culm-v-b', '"y-b"']])
  assert.deepEqual([...r.store.local.m], [['culm-v-c', '"y-c"']])
  assert.equal(r.html.getAttribute('data-v-a'), 'y-a')
  // a stored value is read back by the next page view, and a stored value of the wrong type is ignored
  const again = rig({
    config: cfg({ b: ['text', 'x', 'tab'], n: ['number', 7, 'tab'] }),
    stored: { 'culm-v-b': '"kept"', 'culm-v-n': '"nope"' },
  })
  assert.equal(again.culm().get('b'), 'kept')
  assert.equal(again.culm().get('n'), 7)
  // a storage that throws is survived: the value still works in memory
  for (const deny of ['session', 'local'] as const) {
    const d = rig({ config, deny })
    assert.doesNotThrow(() => d.culm().set('b', 'z'))
    assert.doesNotThrow(() => d.culm().set('c', 'z'))
    assert.equal(d.culm().get('b'), 'z')
    assert.equal(d.culm().get('c'), 'z')
  }
})

test('secret_only_to_its_backend', async () => {
  const mine = list({ source: 'items', load: 'trigger', rows: 'rows' })
  const other = list({ source: 'otherItems', load: 'trigger', rows: 'rows' })
  other.attrs.set('id', 'w-other')
  const go = (id: string) =>
    new El('button', { 'data-l-on': `click:load:${id}` })
  const a = go('w-list'),
    b = go('w-other')
  const r = rig({ config: cfg(), html: [mine, other, a, b] })
  r.culm().set('token', 't-1')
  assert.equal(r.html.getAttribute('data-v-token'), 'set')
  a.fire('click')
  b.fire('click')
  assert.equal(r.calls.length, 2)
  assert.equal(r.calls[0]!.url, API + '/items')
  assert.equal(r.calls[0]!.init.headers.Authorization, 'Bearer t-1')
  assert.equal(r.calls[1]!.url, 'https://other.test/items')
  assert.equal(r.calls[1]!.init.headers.Authorization, undefined)
  // the secret is never mirrored as text
  assert.ok(![...r.html.attrs.values()].some(v => v.includes('t-1')))
  // unset: no header anywhere
  r.culm().set('token', '')
  assert.equal(r.html.getAttribute('data-v-token'), 'unset')
  a.fire('click')
  assert.equal(r.calls[2]!.init.headers.Authorization, undefined)
})

test('credentials follow the source, and a POST sends its JSON', async () => {
  const f = new El(
    'form',
    {
      'data-l': JSON.stringify({
        source: 'save',
        load: 'submit',
        send: { a: { field: 'a' }, k: { text: 3 }, n: { value: 'n' } },
      }),
    },
    [new El('input', { 'data-key': 'a' })],
  )
  ;(f.kids[0] as El).value = 'hello'
  const c = list({ source: 'cookie', load: 'view' })
  const r = rig({ config: cfg(), html: [f, c] })
  assert.equal(r.calls[0]!.init.credentials, 'same-origin')
  f.fire('submit')
  const post = r.calls[1]!
  assert.equal(post.init.credentials, 'omit')
  assert.equal(post.init.method, 'POST')
  assert.equal(post.init.headers['Content-Type'], 'application/json')
  assert.deepEqual(JSON.parse(post.init.body!), { a: 'hello', k: 3, n: 0 })
  // it outlives the page; a read does not
  assert.equal(post.init.keepalive, true)
  assert.equal(r.calls[0]!.init.keepalive, false)
})

test('by_never_below_zero', () => {
  const up = new El('button', { 'data-l-on': 'click:value:n:by:1' })
  const down = new El('button', { 'data-l-on': 'click:value:n:by:-1' })
  const r = rig({ config: cfg(), html: [up, down] })
  down.fire('click')
  assert.equal(r.culm().get('n'), 0)
  up.fire('click')
  up.fire('click')
  assert.equal(r.culm().get('n'), 2)
  for (let i = 0; i < 5; i++) down.fire('click')
  assert.equal(r.culm().get('n'), 0)
  assert.equal(r.html.getAttribute('data-v-n'), '0')
})

test('a value change never sends a write again', async () => {
  const calls = async (source: string) => {
    const box = new El('div', {
      'data-l': JSON.stringify({
        source,
        load: 'trigger',
        send: { q: { value: 'q' } },
      }),
    })
    box.attrs.set('id', 'w-box')
    const go = new El('button', { 'data-l-on': 'click:load:w-box' })
    const r = rig({ config: cfg(), html: [box, go] })
    r.culm().set('q', 'a')
    go.fire('click')
    r.calls[0]!.ok({})
    await flush()
    r.culm().set('q', 'b')
    await r.tick(1000)
    return r.calls.length
  }
  assert.equal(await calls('save'), 1)
  assert.equal(await calls('items'), 2)
})

test('a reply that clears what its own block sent keeps the rows it brought; a refusal and a later change do not', async () => {
  const press = async (source: string, answer: (c: Call) => void) => {
    const ul = list({
      source,
      load: 'trigger',
      rows: 'rows',
      send: { q: { value: 'q' } },
      then: [{ clear: 'q' }],
      else: [{ clear: 'q' }],
    })
    const go = new El('button', { 'data-l-on': 'click:load:w-list' })
    const r = rig({ config: cfg(), html: [ul, go] })
    r.culm().set('q', 'a')
    go.fire('click')
    r.calls[0]!.ok({ rows: [{ title: 'one' }] })
    await flush()
    assert.equal(r.culm().get('q'), '')
    assert.deepEqual(titles(ul), ['one'], source)
    assert.equal(ul.getAttribute('data-s-live'), 'ready')
    r.culm().set('q', 'b')
    go.fire('click')
    answer(r.calls[1]!)
    await flush()
    return { ul, r }
  }
  for (const source of ['save', 'items']) {
    const { ul, r } = await press(source, c =>
      c.ok({ rows: [{ title: 'two' }] }),
    )
    assert.deepEqual(titles(ul), ['two'])
    // the visitor's own change, or a sign-out
    r.culm().set('q', 'c')
    r.culm().set('q', '')
    assert.deepEqual(titles(ul), [])
    // the rows of an earlier answer are not what this one brought
    assert.deepEqual(titles((await press(source, c => c.bad(500))).ul), [])
  }
})

test('a reply that clears what its own block sent takes the rows of an earlier answer when its own were not drawn', async () => {
  const ul = list({
    source: 'save',
    load: 'trigger',
    rows: 'rows',
    send: { q: { value: 'q' } },
    then: [{ clear: 'q' }],
  })
  const go = new El('button', { 'data-l-on': 'click:load:w-list' })
  const r = rig({ config: cfg(), html: [ul, go] })
  const q = (x: string) => r.culm().set('q', x)
  q('Ada')
  go.fire('click')
  r.calls[0]!.ok({ rows: [{ title: 'Ada' }] })
  await flush()
  assert.deepEqual(titles(ul), ['Ada'])
  q('Bob')
  go.fire('click')
  q('Ada')
  r.calls[1]!.ok({ rows: [{ title: 'Bob' }] })
  await flush()
  assert.equal(r.culm().get('q'), '')
  assert.deepEqual(titles(ul), [])
})

test('an answer does not store over a value its block sent that has changed since', async () => {
  const box = new El('div', {
    id: 'w-box',
    'data-l': JSON.stringify({
      source: 'save',
      load: 'trigger',
      send: { who: { value: 'who' }, q: { value: 'q' } },
      then: [
        { store: 'who', field: 'name' },
        { store: 'n', field: 'n' },
      ],
      else: [{ store: 'who', field: 'name' }],
    }),
  })
  const go = new El('button', { 'data-l-on': 'click:load:w-box' })
  const r = rig({
    config: cfg({ who: ['text', '', 'visits'] }),
    html: [box, go],
  })
  let n = 0
  const press = async (
    meanwhile: () => void,
    answer = (c: Call) => c.ok({ name: 'Ada L', n }),
  ) => {
    r.culm().set('who', 'Ada')
    n++
    go.fire('click')
    meanwhile()
    answer(r.calls.at(-1)!)
    await flush()
    return r.culm().get('who')
  }
  const who = (x: string) => () => r.culm().set('who', x)
  assert.equal(await press(who('')), '')
  assert.equal(r.store.local.m.get('culm-v-who'), undefined)
  // the other replies run
  assert.equal(r.culm().get('n'), 1)
  assert.equal(await press(who('Grace')), 'Grace')
  assert.equal(await press(who(''), c => c.bad(409, { name: 'Ada L' })), '')
  // another value that it sends says nothing about this one, and the next press starts anew
  assert.equal(await press(() => r.culm().set('q', 'x' + n)), 'Ada L')
  assert.equal(await press(() => {}), 'Ada L')
  assert.equal(r.culm().get('n'), 5)
})

test('an answer to before a key was cleared or changed does not store over it', async () => {
  const box = new El('div', {
    id: 'w-box',
    'data-l': JSON.stringify({
      source: 'save',
      load: 'trigger',
      then: [
        { clear: 'q' },
        { store: 'token', field: 'token' },
        { store: 'who', field: 'name' },
      ],
      else: [
        { store: 'token', field: 'token' },
        { store: 'q', field: 'error' },
      ],
    }),
  })
  const go = new El('button', { 'data-l-on': 'click:load:w-box' })
  const r = rig({
    config: cfg({
      token: ['text', '', 'tab', 'api'],
      who: ['text', '', 'visits'],
    }),
    html: [box, go],
  })
  const set = (x: string) => r.culm().set('token', x)
  const late = { token: 'T2', name: 'Ada', error: 'no' }
  const press = async (
    meanwhile: () => void,
    answer = (c: Call) => c.ok(late),
  ) => {
    set('T1')
    r.culm().set('who', '')
    r.culm().set('q', 'a')
    go.fire('click')
    meanwhile()
    answer(r.calls.at(-1)!)
    await flush()
    // the key as this tab keeps it and as it is sent, the name, and a reply that stores nothing
    const kept = r.store.session.m.get('culm-v-token')
    // before the next press, whose refusal clears it too
    const q = r.culm().get('q')
    go.fire('click')
    const sent = r.calls.at(-1)!.init.headers.Authorization
    r.calls.at(-1)!.bad(500)
    await flush()
    return [
      kept && JSON.parse(kept),
      sent,
      r.store.local.m.get('culm-v-who'),
      q,
    ]
  }
  // an ordinary refresh
  assert.deepEqual(await press(() => {}), ['T2', 'Bearer T2', '"Ada"', ''])
  // a sign-out: neither the key nor the name comes back, and what stores nothing still runs
  assert.deepEqual(await press(() => set('')), [
    undefined,
    undefined,
    undefined,
    '',
  ])
  // a refusal may still say why
  set('T1')
  go.fire('click')
  set('')
  r.calls.at(-1)!.bad(403, late)
  await flush()
  assert.equal(r.culm().get('token'), 'unset')
  assert.equal(r.culm().get('q'), 'no')
  // another person has signed in, after a sign-out and without one
  const other = () => (set(''), set('G1'))
  assert.deepEqual(await press(other), ['G1', 'Bearer G1', undefined, ''])
  assert.deepEqual(await press(other, c => c.bad(401, late)), [
    'G1',
    'Bearer G1',
    undefined,
    'no',
  ])
  // a key that only changed, as by another refresh, holds back no more than itself
  assert.deepEqual(await press(() => set('T3')), [
    'T3',
    'Bearer T3',
    '"Ada"',
    '',
  ])
})

test('after a key was cleared a late answer stores nothing, and its other replies run', async () => {
  const more = [
    { clear: 'q' },
    { show: 'step', is: 'done' },
    { close: true },
    { goTo: 'next' },
  ]
  for (const then of [
    [{ store: 'token', field: 'token' }, ...more, { store: 'n', field: 'n' }],
    more,
    // a word that every object knows names no page
    [{ goTo: 'constructor' }, ...more.slice(0, 3)],
  ]) {
    const box = new El('div', {
      id: 'w-box',
      'data-l': JSON.stringify({ source: 'save', load: 'trigger', then }),
    })
    const go = new El('button', { 'data-l-on': 'click:load:w-box' })
    const dialog = new El('dialog', { 'data-s-step': 'asked' }, [box])
    let closed = 0
    Object.assign(dialog, { close: () => closed++ })
    const r = rig({ config: cfg(), html: [dialog, go] })
    r.culm().set('token', 'T1')
    r.culm().set('q', 'a')
    go.fire('click')
    r.culm().set('token', '')
    r.calls[0]!.ok({ token: 'T2', n: 3 })
    await flush()
    assert.equal(r.culm().get('token'), 'unset')
    assert.equal(r.culm().get('n'), 0)
    assert.equal(r.culm().get('q'), '')
    assert.equal(dialog.getAttribute('data-s-step'), 'done')
    assert.equal(closed, 1)
    assert.deepEqual(r.nav, then.includes(more[3]!) ? ['/next/'] : [])
  }
})

test('a cleared key takes the rows off the lists that ask with it, and a late answer draws none', async () => {
  const mine = list({ source: 'items', load: 'view', rows: 'rows' })
  const other = list({ source: 'otherItems', load: 'view', rows: 'rows' }, 3, {
    id: 'w-other',
  })
  const refresh = new El('div', {
    id: 'w-box',
    'data-l': JSON.stringify({
      source: 'save',
      load: 'trigger',
      then: [{ store: 'token', field: 'token' }],
    }),
  })
  const go = new El('button', { 'data-l-on': 'click:load:w-box' })
  const again = new El('button', { 'data-l-on': 'click:load:w-list' })
  const r = rig({ config: cfg(), html: [mine, other, refresh, go, again] })
  const key = (x: string) => r.culm().set('token', x)
  const rows = { rows: [{ title: 'a' }] }
  key('T1')
  r.calls[0]!.ok(rows)
  r.calls[1]!.ok(rows)
  await flush()
  assert.deepEqual([titles(mine), titles(other)], [['a'], ['a']])
  // an ordinary refresh, twice: nothing is emptied and nothing asks again
  for (const token of ['T2', 'T3']) {
    go.fire('click')
    r.calls.at(-1)!.ok({ token })
    await r.tick(1000)
    assert.equal(r.calls.at(-1)!.init.headers.Authorization !== undefined, true)
    assert.deepEqual([titles(mine), titles(other)], [['a'], ['a']])
  }
  assert.equal(r.calls.length, 4)
  // a sign-out: the rows go at once, and nothing asks by itself
  again.fire('click')
  key('')
  assert.deepEqual([titles(mine), titles(other)], [[], ['a']])
  r.calls.at(-1)!.ok(rows)
  await r.tick(1000)
  assert.deepEqual([titles(mine), titles(other)], [[], ['a']])
  assert.equal(r.calls.length, 5)
  // the next sign-in, and a request of its own
  key('G1')
  again.fire('click')
  r.calls.at(-1)!.ok(rows)
  await flush()
  assert.deepEqual(titles(mine), ['a'])
})

test('a sign-in that clears the key before it stores its own leaves nothing of the person before', async () => {
  const mine = list({ source: 'items', load: 'view', rows: 'rows' })
  const form = new El('form', {
    'data-l': JSON.stringify({
      source: 'save',
      load: 'submit',
      then: [{ clear: 'token' }, { store: 'token', field: 'token' }],
    }),
  })
  const again = new El('button', { 'data-l-on': 'click:load:w-list' })
  const r = rig({ config: cfg(), html: [mine, form, again] })
  r.culm().set('token', 'T1')
  r.calls[0]!.ok({ rows: [{ title: 'Ada' }] })
  await flush()
  again.fire('click')
  form.fire('submit')
  r.calls[2]!.ok({ token: 'G1' })
  await flush()
  assert.equal(r.culm().get('token'), 'set')
  assert.deepEqual(titles(mine), [])
  r.calls[1]!.ok({ rows: [{ title: 'Ada' }] })
  await flush()
  assert.deepEqual(titles(mine), [])
  again.fire('click')
  assert.equal(r.calls[3]!.init.headers.Authorization, 'Bearer G1')
})

test('value_change_reloads_once_after_300ms', async () => {
  const ul = list({
    source: 'items',
    load: 'view',
    rows: 'rows',
    send: { q: { value: 'q' } },
  })
  const r = rig({ config: cfg(), html: [ul] })
  r.calls[0]!.ok({ rows: [] })
  await flush()
  assert.equal(ul.getAttribute('data-s-live'), 'empty')
  r.culm().set('q', 'a')
  await r.tick(100)
  r.culm().set('q', 'ab')
  await r.tick(100)
  r.culm().set('q', 'abc')
  await r.tick(299)
  assert.equal(r.calls.length, 1)
  await r.tick(1)
  assert.equal(r.calls.length, 2)
  assert.match(r.calls[1]!.url, /\?q=abc$/)
  await r.tick(5000)
  assert.equal(r.calls.length, 2)
  // setting the same value again is no change
  r.culm().set('q', 'abc')
  await r.tick(1000)
  assert.equal(r.calls.length, 2)
  // nor is a change of a value it does not send
  r.culm().set('n', 7)
  await r.tick(1000)
  assert.equal(r.calls.length, 2)
  // a form that sends on submit is not sent by a value change
  const f = new El('form', {
    'data-l': JSON.stringify({
      source: 'save',
      load: 'submit',
      send: { q: { value: 'q' } },
    }),
  })
  const s = rig({ config: cfg(), html: [f] })
  s.culm().set('q', 'x')
  await s.tick(1000)
  assert.equal(s.calls.length, 0)
})

test('load refuses a source the page does not have, and answers rows', async () => {
  const r = rig({ config: cfg() })
  await assert.rejects(r.culm().load('missing'))
  await assert.rejects(r.culm().load('__proto__'))
  const p = r.culm().load('items', { q: 'z' })
  assert.equal(r.calls[0]!.url, API + '/items?q=z')
  r.calls[0]!.ok({ rows: [1, 2] })
  assert.deepEqual(await p, [1, 2])
  const bad = r.culm().load('items')
  r.calls[1]!.ok({ nothing: 1 })
  await assert.rejects(bad)
})

test('rows: text, checked links and images, the ceiling, and a bad reply is an error', async () => {
  const ul = list(
    {
      source: 'items',
      load: 'view',
      rows: 'rows',
      else: [{ show: 'oops', is: 'on' }],
    },
    2,
    {
      'data-s-oops': 'off',
    },
  )
  const r = rig({ config: cfg(), html: [ul] })
  r.calls[0]!.ok({
    rows: [
      { title: 'one', url: 'javascript:alert(1)' },
      { title: 'two', url: '/ok' },
      { title: 'three', url: 'https://a.test/' },
    ],
  })
  await flush()
  assert.deepEqual(titles(ul), ['one', 'two'])
  const [a, b] = rowsOf(ul).map(x => x.kids[1]!)
  assert.equal(a!.getAttribute('href'), null)
  assert.equal(b!.getAttribute('href'), 'https://x.test/ok')
  // the template stays last, rows are never reused
  assert.equal(ul.kids.at(-1)!.tag, 'template')
  // rows that are not a list, a non-2xx answer and a non-JSON answer are each an error that runs else
  for (const how of ['rows', 'bad', 'html'] as const) {
    const t = rig({
      config: cfg(),
      html: [
        list(
          {
            source: 'items',
            load: 'view',
            rows: 'rows',
            else: [{ show: 'oops', is: 'on' }],
          },
          2,
          { 'data-s-oops': 'off' },
        ),
      ],
    })
    const u = t.body.kids[1]!
    if (how === 'rows') t.calls[0]!.ok({ rows: 'nope' })
    else if (how === 'bad') t.calls[0]!.bad()
    else t.calls[0]!.html()
    await flush()
    assert.equal(u.getAttribute('data-s-live'), 'error', how)
    assert.equal(u.getAttribute('data-s-oops'), 'on', how)
    assert.deepEqual(rowsOf(u), [])
  }
})

test('an address that is not a web address is dropped, however it is written, and the good ones in the same reply are kept', async () => {
  const ul = list({ source: 'items', load: 'view', rows: 'rows' }, 30)
  const r = rig({ config: cfg(), html: [ul] })
  const bad = [
    'javascript:alert(1)',
    ' JaVaScRiPt:alert(1)',
    'java\tscript:alert(1)',
    'java\nscript:alert(1)',
    'data:text/html,<b>x</b>',
    'vbscript:x',
    'file:///etc/passwd',
    // a good word that is not at the start, or not the whole of the scheme
    'javascript:"https://a.test/"',
    'javascript:"mailto:a@b.test"',
    'x-https://a.test/',
    'httpsx:a',
    'mailtox:a@b.test',
    42,
    null,
    { a: 1 },
  ]
  // the good rows: [title, link, image, the link set, the image set]
  const good: [string, string, string, string | null, string | null][] = [
    [
      'https',
      'https://a.test/x?y=1',
      'https://img.test/p.png',
      'https://a.test/x?y=1',
      'https://img.test/p.png',
    ],
    [
      'http',
      'http://a.test/',
      'http://img.test/q.png',
      'http://a.test/',
      'http://img.test/q.png',
    ],
    [
      'mail',
      'mailto:a@b.test',
      '/pic.png',
      'mailto:a@b.test',
      'https://x.test/pic.png',
    ],
    // a link may be mailto, an image may not
    ['mailimg', '/ok', 'mailto:a@b.test', 'https://x.test/ok', null],
    ['upper', 'MAILTO:a@b.test', 'MailTo:a@b.test', 'mailto:a@b.test', null],
    [
      'space',
      ' HTTPS://A.test/x',
      '\n HTTP://img.test/r.png',
      'https://a.test/x',
      'http://img.test/r.png',
    ],
  ]
  r.calls[0]!.ok({
    rows: [
      ...bad.map((u, i) => ({
        title: 't' + i,
        url: u,
        img: i % 2 ? 'data:image/svg+xml,<svg/>' : u,
      })),
      ...good.map(([title, url, img]) => ({ title, url, img })),
    ],
  })
  await flush()
  const rows = rowsOf(ul)
  assert.equal(rows.length, bad.length + good.length)
  const seen = rows.map(row => [
    row.kids[0]!.text,
    row.kids[1]!.getAttribute('href'),
    row.kids[2]!.getAttribute('src'),
  ])
  assert.deepEqual(
    seen.slice(0, bad.length),
    bad.map((_, i) => ['t' + i, null, null]),
  )
  assert.deepEqual(
    seen.slice(bad.length),
    good.map(([title, , , href, src]) => [title, href, src]),
  )
})

test('a live node inside a form never lets the form submit natively', () => {
  for (const load of ['view', 'trigger', 'submit', 'enter-view']) {
    const inner = list({ source: 'items', load, rows: 'rows' })
    const form = new El('form', {}, [inner])
    rig({ config: cfg(), html: [form] })
    form.fire('submit')
    assert.equal(prevented, 1, load)
  }
  // a form with no live node inside is left alone
  const plain = new El('form', {}, [new El('input')])
  rig({ config: cfg(), html: [plain] })
  plain.fire('submit')
  assert.equal(prevented, 0)
})

test('a row root that carries a data-l-on arm is wired', async () => {
  const tpl = new El('template')
  tpl.content = new El('#fragment', {}, [
    new El('li', { 'data-l-on': 'click:value:n:by:1' }, [
      new El('span', { 'data-l-text': 'title' }),
    ]),
  ])
  const ul = new El(
    'ul',
    {
      'data-l': JSON.stringify({ source: 'items', load: 'view', rows: 'rows' }),
      'data-l-max': '2',
    },
    [tpl],
  )
  const r = rig({ config: cfg(), html: [ul] })
  r.calls[0]!.ok({ rows: [{ title: 'a' }, { title: 'b' }] })
  await flush()
  const [first, second] = rowsOf(ul)
  first!.fire('click')
  second!.fire('click')
  assert.equal(r.culm().get('n'), 2)
})

test('a node removed from the page acts no more: no rows, no replies, no goTo, no reload', async () => {
  const live = {
    source: 'items',
    load: 'view',
    rows: 'rows',
    send: { q: { value: 'q' } },
    then: [{ show: 'oops', is: 'on' }, { goTo: 'next' }],
    else: [{ show: 'oops', is: 'on' }, { goTo: 'next' }],
  }
  for (const how of ['ok', 'bad'] as const) {
    const ul = list(live, 3, { 'data-s-oops': 'off' })
    const r = rig({ config: cfg(), html: [ul] })
    ul.remove()
    if (how === 'ok') r.calls[0]!.ok({ rows: [{ title: 'x' }] })
    else r.calls[0]!.bad()
    await flush()
    assert.deepEqual(rowsOf(ul), [], how)
    assert.equal(ul.getAttribute('data-s-live'), 'loading', how)
    assert.equal(ul.getAttribute('data-s-oops'), 'off', how)
    assert.deepEqual(r.nav, [], how)
  }
  // a reload scheduled before the removal does nothing, and the request still in flight is aborted
  const ul = list(live)
  const r = rig({ config: cfg(), html: [ul] })
  r.culm().set('q', 'z')
  ul.remove()
  await r.tick(300)
  assert.equal(r.calls.length, 1)
  assert.equal(r.calls[0]!.init.signal.aborted, true)
})

test('a live form sends a checkbox as true or false, the chosen radio, and a select as its value', () => {
  const box = (key: string, type: string, checked: boolean, value = '') =>
    Object.assign(new El('input', { 'data-key': key }), {
      type,
      checked,
      value,
    })
  const f = new El(
    'form',
    {
      'data-l': JSON.stringify({
        source: 'save',
        load: 'submit',
        send: {
          agree: { field: 'agree' },
          later: { field: 'later' },
          size: { field: 'size' },
          none: { field: 'none' },
          topic: { field: 'topic' },
        },
      }),
    },
    [
      box('agree', 'checkbox', true, 'on'),
      box('later', 'checkbox', false, 'on'),
      box('size', 'radio', false, 's'),
      box('size', 'radio', true, 'm'),
      box('size', 'radio', false, 'l'),
      box('none', 'radio', false, 'x'),
      box('topic', 'select-one', false, 'b'),
    ],
  )
  const r = rig({ config: cfg(), html: [f] })
  f.fire('submit')
  assert.deepEqual(JSON.parse(r.calls[0]!.init.body!), {
    agree: true,
    later: false,
    size: 'm',
    topic: 'b',
  })
})

test('trap field: a filled website field sends nothing', () => {
  const f = new El(
    'form',
    { 'data-l': JSON.stringify({ source: 'save', load: 'submit' }) },
    [new El('input', { name: 'website' })],
  )
  const r = rig({ config: cfg(), html: [f] })
  ;(f.kids[0] as El).value = 'http://spam.example'
  f.fire('submit')
  assert.equal(r.calls.length, 0)
  assert.equal(prevented, 1)
  ;(f.kids[0] as El).value = ''
  f.fire('submit')
  assert.equal(r.calls.length, 1)
})

test('a timed list reuses its rows, clears stale fields and grows again after an empty answer', async () => {
  const ul = list({ source: 'items', load: { every: 5 }, rows: 'rows' })
  const r = rig({ config: cfg(), html: [ul] })
  r.calls[0]!.ok({ rows: [{ title: 'old', url: '/old', img: '/old.png' }] })
  await flush()
  const first = rowsOf(ul)[0]!
  assert.ok(first.kids[1]!.getAttribute('href'))
  assert.ok(first.kids[2]!.getAttribute('src'))
  await r.tick(5000)
  r.calls[1]!.ok({ rows: [{ url: 'javascript:alert(1)' }, { title: 'new' }] })
  await flush()
  assert.equal(rowsOf(ul)[0], first)
  assert.deepEqual(titles(ul), ['', 'new'])
  assert.equal(first.kids[1]!.getAttribute('href'), null)
  assert.equal(first.kids[2]!.getAttribute('src'), null)
  await r.tick(5000)
  r.calls[2]!.ok({ rows: [] })
  await flush()
  assert.equal(rowsOf(ul).length, 0)
  await r.tick(5000)
  r.calls[3]!.ok({ rows: [{ title: 'back' }] })
  await flush()
  assert.deepEqual(titles(ul), ['back'])
})

test('every reloads on its interval (never faster than 5 s) and stops when the node leaves the page', async () => {
  const ul = list({ source: 'items', load: { every: 1 }, rows: 'rows' })
  const r = rig({ config: cfg(), html: [ul] })
  assert.equal(r.calls.length, 1)
  r.calls[0]!.ok({ rows: [] })
  await flush()
  await r.tick(4999)
  assert.equal(r.calls.length, 1)
  await r.tick(1)
  assert.equal(r.calls.length, 2)
  ul.remove()
  await r.tick(20000)
  assert.equal(r.calls.length, 2)
})

test('every waits for an answer, but a value change replaces the request and a timeout allows the next tick', async () => {
  const ul = list({
    source: 'items',
    load: { every: 5 },
    send: { q: { value: 'q' } },
  })
  const r = rig({ config: cfg(), html: [ul], ignoreAbort: [0] })
  await r.tick(5000)
  assert.equal(r.calls.length, 1)
  assert.equal(r.calls[0]!.init.signal.aborted, false)

  r.culm().set('q', 'new')
  await r.tick(300)
  assert.equal(r.calls[0]!.init.signal.aborted, true)
  assert.match(r.calls[1]!.url, /\?q=new$/)

  // The replaced request answers late. The timer must still wait for the new one.
  r.calls[0]!.ok([])
  await flush()
  assert.equal(at(ul), 'loading')
  await r.tick(60_000)
  assert.equal(r.calls.length, 2)
  assert.equal(r.calls[1]!.init.signal.aborted, true)
  assert.equal(at(ul), 'error')
  await r.tick(4700)
  assert.equal(r.calls.length, 3)
})

test('a shown value follows the value, and a second scan wires nothing twice', async () => {
  const show = new El('span', { 'data-v-text': 'q' })
  const n = new El('input', { type: 'number', 'data-key': 'age' })
  n.value = '41'
  ;(n as unknown as { type: string }).type = 'number'
  const f = new El(
    'form',
    {
      'data-l': JSON.stringify({
        source: 'save',
        load: 'submit',
        send: { age: { field: 'age' } },
      }),
    },
    [n],
  )
  const r = rig({ config: cfg(), html: [show, f] })
  r.culm().set('q', 'hi')
  assert.equal(show.text, 'hi')
  r.culm().scan(r.html)
  r.culm().scan(r.html)
  f.fire('submit')
  assert.equal(r.calls.length, 1)
  // a number field is sent as a number
  assert.deepEqual(JSON.parse(r.calls[0]!.init.body!), { age: 41 })
  // a name the page does not declare, or one of the prototype's, is not a value
  r.culm().set('constructor', 'x')
  assert.equal(r.culm().get('constructor'), undefined)
  assert.equal(r.culm().get('nope'), undefined)
})

test('a scanned root that brings its own config adds to what the script knows; a second run changes nothing', async () => {
  const r = rig({ config: cfg() })
  r.culm().set('q', 'kept')
  const next = new El('div', {}, [
    new El('script', { id: 'culm-live' }),
    new El('span', { 'data-v-text': 'fresh' }),
  ])
  next.kids[0]!.text = JSON.stringify({
    b: { more: 'https://more.test' },
    s: { extra: ['more', '/extra', 'GET', 0] },
    v: { fresh: ['text', 'new', 'view'], q: ['text', 'reset', 'view'] },
    pages: { two: '/two/' },
  })
  r.body.appendChild(next)
  r.culm().scan(next)
  const p = r.culm().load('extra')
  assert.equal(r.calls[0]!.url, 'https://more.test/extra')
  r.calls[0]!.ok([1])
  assert.deepEqual(await p, [1])
  assert.equal(r.culm().get('fresh'), 'new')
  assert.equal(next.kids[1]!.text, 'new')
  // a value the script already holds keeps what it holds
  assert.equal(r.culm().get('q'), 'kept')
  // the script was already running: a second run does nothing
  const first = r.w.__culm
  hostLive(
    {
      documentElement: r.html,
      getElementById: () => null,
      querySelectorAll: () => [],
      querySelector: () => null,
    } as never,
    r.w as never,
  )
  assert.equal(r.w.__culm, first)
})

test('a typed password is cleared only by the form that sent it', async () => {
  const pw = new El('input', { 'data-key': 'pw', type: 'password' })
  pw.value = 'secret'
  const inner = list({ source: 'items', load: 'view', rows: 'rows' })
  const form = new El('form', {}, [pw, inner])
  const r = rig({ config: cfg(), html: [form] })
  r.calls[0]!.ok({ rows: [] })
  await flush()
  assert.equal(pw.value, 'secret')
})

test('LIVE_SCRIPT is plain ES2017', () => {
  assert.ok(byteLength(LIVE_SCRIPT) > 0)
  assert.ok(
    !/innerHTML|insertAdjacentHTML|eval\(|document\.write/.test(LIVE_SCRIPT),
  )
})

test('a live list missing its template still updates data-s-live and runs replies without throwing', async () => {
  const bare = new El('ul', {
    id: 'w-bare',
    'data-l': JSON.stringify({
      source: 'items',
      load: 'view',
      rows: 'rows',
      then: [{ show: 'done', is: 'on' }],
    }),
    'data-s-live': 'loading',
    'data-s-done': 'off',
    'data-l-max': '5',
  })
  const r = rig({ config: cfg(), html: [bare] })
  r.calls[0]!.ok({ rows: [{ title: 'x' }] })
  await flush()
  assert.equal(bare.getAttribute('data-s-live'), 'ready')
  assert.equal(bare.getAttribute('data-s-done'), 'on')
})

test('empty or whitespace link and image values in live rows are dropped instead of resolving to the current page', async () => {
  const ul = list({ source: 'items', load: 'view', rows: 'rows' }, 5)
  const r = rig({ config: cfg(), html: [ul] })
  r.calls[0]!.ok({
    rows: [
      { title: 'empty', url: '', img: '' },
      { title: 'space', url: '   ', img: ' \t ' },
    ],
  })
  await flush()
  for (const row of rowsOf(ul)) {
    assert.equal(row.kids[1]!.getAttribute('href'), null)
    assert.equal(row.kids[2]!.getAttribute('src'), null)
  }
})

test('empty, whitespace or non-finite number inputs are omitted instead of sending empty strings', () => {
  const mkNum = (key: string, value: string) =>
    Object.assign(new El('input', { 'data-key': key }), {
      type: 'number',
      value,
    })
  const f = new El(
    'form',
    {
      'data-l': JSON.stringify({
        source: 'save',
        load: 'submit',
        send: {
          empty: { field: 'empty' },
          spaces: { field: 'spaces' },
          nan: { field: 'nan' },
          inf: { field: 'inf' },
          zero: { field: 'zero' },
          ok: { field: 'ok' },
        },
      }),
    },
    [
      mkNum('empty', ''),
      mkNum('spaces', '   '),
      mkNum('nan', 'NaN'),
      mkNum('inf', 'Infinity'),
      mkNum('zero', '0'),
      mkNum('ok', '12.5'),
    ],
  )
  const r = rig({ config: cfg(), html: [f] })
  f.fire('submit')
  assert.deepEqual(JSON.parse(r.calls[0]!.init.body!), {
    zero: 0,
    ok: 12.5,
  })
})

test('named controls clobbering HTMLFormElement methods and isConnected do not break scan, submit, honeypot check or interval cleanup', async () => {
  class FormEl extends El {}
  const decoy = new El('input', { name: 'decoy' })
  const clobber = (form: FormEl) => {
    for (const k of [
      'querySelector',
      'querySelectorAll',
      'closest',
      'matches',
      'getAttribute',
      'setAttribute',
      'addEventListener',
      'isConnected',
    ])
      Object.defineProperty(form, k, { value: decoy, configurable: true })
  }
  const field = new El('input', { 'data-key': 'msg' })
  field.value = 'hi'
  const pw = new El('input', { type: 'password' })
  pw.value = 'secret'
  const form = new FormEl(
    'form',
    {
      'data-l': JSON.stringify({
        source: 'save',
        load: 'submit',
        send: { msg: { field: 'msg' } },
        then: [{ show: 'done', is: 'on' }],
      }),
      'data-s-done': 'off',
      'data-s-live': 'idle',
    },
    [field, pw],
  )
  clobber(form)
  const poller = new FormEl('form', {
    'data-l': JSON.stringify({
      source: 'items',
      load: { every: 5 },
    }),
  })
  clobber(poller)
  const after = list({ source: 'items', load: 'view', rows: 'rows' })
  const r = rig({
    config: cfg(),
    html: [form, poller, after],
    HTMLFormElement: FormEl,
  })
  // Both poller and the sibling live node after clobbered forms were wired
  assert.equal(r.calls.length, 2)
  form.fire('submit')
  assert.equal(prevented, 1)
  assert.equal(r.calls.length, 3)
  assert.deepEqual(JSON.parse(r.calls[2]!.init.body!), { msg: 'hi' })
  r.calls[2]!.ok({})
  await flush()
  assert.equal(El.prototype.getAttribute.call(form, 'data-s-live'), 'ready')
  assert.equal(El.prototype.getAttribute.call(form, 'data-s-done'), 'on')
  assert.equal(pw.value, '')
  // Removing the clobbered polling form stops its interval despite clobbered truthy isConnected
  poller.remove()
  await r.tick(20000)
  assert.equal(r.calls.length, 3)
})

test('keep: "view" non-zero numeric initial value initializes intact instead of being clobbered to 0', () => {
  const show = new El('span', { 'data-v-text': 'page' })
  const ul = list({
    source: 'items',
    load: 'view',
    rows: 'rows',
    send: { page: { value: 'page' } },
  })
  const base = cfg()
  const c = { ...base, v: { ...base.v, page: ['number', 42, 'view'] } }
  const r = rig({ config: c, html: [show, ul] })
  assert.equal(r.culm().get('page'), 42)
  assert.equal(r.html.getAttribute('data-v-page'), '42')
  assert.equal(show.text, '42')
  assert.equal(r.calls[0]!.url, 'https://api.test/items?page=42')
})

const poster = (live: Record<string, unknown> = {}, kids: El[] = []) =>
  new El(
    'form',
    {
      'data-l': JSON.stringify({ source: 'save', load: 'submit', ...live }),
      'data-s-live': 'loading',
    },
    kids,
  )
const at = (e: El) => e.getAttribute('data-s-live')

test('a second submit while a POST is on its way sends nothing, and the form can send again once it settles', async () => {
  const f = poster()
  const r = rig({ config: cfg(), html: [f] })
  f.fire('submit')
  assert.equal(at(f), 'sending')
  f.fire('submit')
  assert.equal(r.calls.length, 1)
  assert.equal(r.calls[0]!.init.signal.aborted, false)
  r.calls[0]!.bad(500)
  await flush()
  assert.equal(at(f), 'error')
  f.fire('submit')
  assert.equal(r.calls.length, 2, 'after a refusal')
  r.calls[1]!.ok({})
  await flush()
  assert.equal(at(f), 'ready')
  f.fire('submit')
  assert.equal(r.calls.length, 3, 'after an answer')
})

test('a GET form still lets a newer submit win over the one on its way', () => {
  const f = poster({ source: 'items' })
  const r = rig({ config: cfg(), html: [f] })
  f.fire('submit')
  assert.equal(at(f), 'loading')
  f.fire('submit')
  assert.equal(r.calls.length, 2)
  assert.equal(r.calls[0]!.init.signal.aborted, true)
})

test('a refresh that fails keeps the rows of the last good answer and says error', async () => {
  const ul = list({ source: 'items', load: { every: 5 } })
  const r = rig({ config: cfg(), html: [ul] })
  r.calls[0]!.ok([{ title: 'a' }, { title: 'b' }])
  await flush()
  await r.tick(5000)
  r.calls[1]!.bad(503)
  await flush()
  assert.deepEqual(titles(ul), ['a', 'b'])
  assert.equal(at(ul), 'error')
  await r.tick(5000)
  r.calls[2]!.ok([])
  await flush()
  assert.deepEqual(titles(ul), [], 'an empty answer does clear them')
  assert.equal(at(ul), 'empty')
  for (const status of [401, 403]) {
    await r.tick(5000)
    r.calls.at(-1)!.ok([{ title: 'private' }])
    await flush()
    assert.deepEqual(titles(ul), ['private'])
    await r.tick(5000)
    r.calls.at(-1)!.bad(status)
    await flush()
    assert.deepEqual(titles(ul), [], `${status}: no longer theirs to see`)
  }
})

test('a live block that is no list says empty when its rows are', async () => {
  const box = new El('div', {
    'data-l': JSON.stringify({ source: 'items', load: 'view', rows: 'events' }),
  })
  const r = rig({ config: cfg(), html: [box] })
  r.calls[0]!.ok({ events: [] })
  await flush()
  assert.equal(at(box), 'empty')
})

test('else: a reply with a status runs for that status alone, and the body of a refusal is kept as text', async () => {
  const run = async (end: (c: Call) => void) => {
    const f = poster({
      else: [
        { store: 'q', field: 'error' },
        { status: 401, show: 'who', is: 'signin' },
        { status: 0, show: 'who', is: 'offline' },
      ],
    })
    f.setAttribute('data-s-who', 'none')
    const r = rig({ config: cfg(), html: [f] })
    r.culm().set('q', 'the reason before')
    f.fire('submit')
    end(r.calls[0]!)
    await flush()
    assert.equal(at(f), 'error')
    return [f.getAttribute('data-s-who'), r.culm().get('q')]
  }
  assert.deepEqual(await run(c => c.bad(401, { error: '<b>Full</b>' })), [
    'signin',
    '<b>Full</b>',
  ])
  // no reason this time: the one before does not stand for it
  assert.deepEqual(await run(c => c.bad(500, {})), ['none', ''])
  assert.deepEqual(await run(c => c.bad(500, { error: { deep: 1 } })), [
    'none',
    '',
  ])
  assert.deepEqual(await run(c => c.html()), ['offline', ''])
})

test('a close reply closes the dialog or the popover around the node', async () => {
  for (const [tag, attrs, verb] of [
    ['dialog', {}, 'close'],
    ['div', { popover: '' }, 'hidePopover'],
  ] as const) {
    const f = poster({ then: [{ close: true }] })
    const box = new El(tag, attrs, [f])
    let closed = 0
    Object.assign(box, { [verb]: () => closed++ })
    const r = rig({ config: cfg(), html: [box] })
    f.fire('submit')
    assert.equal(closed, 0)
    r.calls[0]!.ok({})
    await flush()
    assert.equal(closed, 1, tag)
  }
})

test('after a sign-out a refusal of an earlier request stores nothing, and what stores nothing still runs', async () => {
  const f = poster({
    else: [
      { store: 'q', field: 'error' },
      { store: 'who', field: 'name' },
      { show: 'step', is: 'failed' },
    ],
  })
  f.setAttribute('data-s-step', 'asked')
  const r = rig({
    config: cfg({ who: ['text', '', 'visits'] }),
    html: [f],
  })
  const say = { error: 'Ada, your card was declined', name: 'Ada' }
  const send = async (meanwhile: () => void, status = 402) => {
    r.culm().set('token', 'T1')
    f.fire('submit')
    // the press is over
    await r.tick(1)
    meanwhile()
    r.calls.at(-1)!.bad(status, say)
    await flush()
    return [r.culm().get('q'), r.store.local.m.get('culm-v-who')]
  }
  for (const status of [402, 500]) {
    f.setAttribute('data-s-step', 'asked')
    const out = await send(() => r.culm().set('token', ''), status)
    assert.deepEqual(out, ['', undefined])
    assert.equal(f.getAttribute('data-s-step'), 'failed')
  }
  // another person has signed in
  const other = await send(() => {
    r.culm().set('token', '')
    r.culm().set('token', 'G1')
  })
  assert.deepEqual(other, ['', undefined])
  // nor does a sign-out of the first person that is refused once the other has signed in
  r.culm().set('token', 'T1')
  f.fire('submit')
  r.culm().set('token', '')
  await r.tick(1)
  r.culm().set('token', 'G1')
  r.calls.at(-1)!.bad(500, say)
  await flush()
  assert.deepEqual(
    [r.culm().get('q'), r.store.local.m.get('culm-v-who')],
    ['', undefined],
  )
  // with no sign-out it says why
  assert.deepEqual(await send(() => {}), [say.error, '"Ada"'])
})

test('once another person has signed in, a late answer to the one before does nothing: no clear, show, close or goTo', async () => {
  const replies = [
    { clear: 'token' },
    { clear: 'who' },
    { show: 'step', is: 'done' },
    { close: true },
    { goTo: 'next' },
  ]
  // whether the press that sent the request signs out too, as a sign-out does, or a later one
  for (const own of [true, false])
    for (const answer of [
      (c: Call) => c.ok({}),
      (c: Call) => c.bad(401, { error: 'ended' }),
    ])
      for (const other of [true, false]) {
        const f = poster({ then: replies, else: replies })
        const dialog = new El('dialog', { 'data-s-step': 'asked' }, [f])
        let closed = 0
        Object.assign(dialog, { close: () => closed++ })
        const r = rig({
          config: cfg({ who: ['text', '', 'visits'] }),
          html: [dialog],
        })
        const set = (n: string, x: string) => r.culm().set(n, x)
        set('token', 'T1')
        f.fire('submit')
        if (own) set('token', '')
        await r.tick(1)
        if (!own) set('token', '')
        await r.tick(1)
        if (other) {
          set('token', 'G1')
          set('who', 'Grace')
        }
        answer(r.calls[0]!)
        await flush()
        assert.deepEqual(
          [
            r.culm().get('token'),
            r.culm().get('who'),
            dialog.getAttribute('data-s-step'),
            closed,
            r.nav,
          ],
          other
            ? ['set', 'Grace', 'asked', 0, []]
            : ['unset', '', 'done', 1, ['/next/']],
        )
      }
})

test('a late 401 to a key that was refreshed since, or to none before a sign-in, does not sign the visitor out', async () => {
  for (const before of ['T1', '']) {
    const f = poster({
      else: [
        { status: 401, clear: 'token' },
        { status: 401, goTo: 'next' },
        { store: 'q', field: 'error' },
      ],
    })
    const r = rig({ config: cfg(), html: [f] })
    r.culm().set('token', before)
    const late = async (status: number, key?: string) => {
      f.fire('submit')
      await r.tick(1)
      if (key) r.culm().set('token', key)
      r.calls.at(-1)!.bad(status, { error: 'why' + status })
      await flush()
      return [r.culm().get('token'), r.culm().get('q'), r.nav.length]
    }
    assert.deepEqual(await late(401, 'T2'), ['set', '', 0])
    // another refusal still says why
    assert.deepEqual(await late(402, 'T3'), ['set', 'why402', 0])
    // and one to the key as it is ends the session
    assert.deepEqual(await late(401), ['unset', 'why401', 1])
  }
})

test('the key of another backend that goes does not open the way for a late answer', async () => {
  const f = poster({ else: [{ clear: 'token' }, { goTo: 'next' }] })
  const r = rig({
    config: cfg({ key2: ['text', '', 'view', 'other'] }),
    html: [f],
  })
  const set = (n: string, x: string) => r.culm().set(n, x)
  set('token', 'T1')
  set('key2', 'K1')
  f.fire('submit')
  await r.tick(1)
  set('token', '')
  set('token', 'G1')
  set('key2', '')
  r.calls[0]!.bad(401)
  await flush()
  assert.deepEqual([r.culm().get('token'), r.nav], ['set', []])
})

test('a refusal takes away the reason of another status, and the same reason again changes nothing', async () => {
  const f = poster({
    else: [
      { status: 422, store: 'q', field: 'error' },
      { status: 429, store: 'who', field: 'error' },
    ],
  })
  const near = list({
    source: 'items',
    load: 'view',
    rows: 'rows',
    send: { q: { value: 'q' } },
  })
  const r = rig({
    config: cfg({ who: ['text', '', 'view'] }),
    html: [f, near],
  })
  const refuse = async (status: number, body: unknown) => {
    f.fire('submit')
    r.calls.at(-1)!.bad(status, body)
    await flush()
    return [r.culm().get('q'), r.culm().get('who')]
  }
  assert.deepEqual(await refuse(422, { error: 'Full' }), ['Full', ''])
  await r.tick(400)
  r.calls.at(-1)!.ok({ rows: [{ title: 'a' }] })
  await flush()
  const asked = r.calls.length
  assert.deepEqual(await refuse(422, { error: 'Full' }), ['Full', ''])
  await r.tick(400)
  assert.deepEqual(titles(near), ['a'])
  assert.equal(r.calls.length, asked + 1)
  assert.deepEqual(await refuse(429, { error: 'Slow down' }), ['', 'Slow down'])
  assert.deepEqual(await refuse(500, {}), ['', ''])
})

test('a number of an earlier refusal goes when the new one cannot be read as a number', async () => {
  const f = poster({ else: [{ store: 'n', field: 'after' }] })
  const r = rig({ config: cfg(), html: [f] })
  const refuse = async (after: unknown) => {
    f.fire('submit')
    r.calls.at(-1)!.bad(429, { after })
    await flush()
    return r.culm().get('n')
  }
  assert.equal(await refuse(30), 30)
  assert.equal(await refuse('later'), 0)
  assert.equal(await refuse('30'), 30)
})
