/* eslint-disable @typescript-eslint/no-explicit-any -- a stand-in document and untyped results */
// The tool script against a small stand-in document. Events are Node's own `Event`, `CustomEvent` and `EventTarget`.
import test, { afterEach, beforeEach, mock } from 'node:test'
import assert from 'node:assert/strict'
import { hostAgent } from '../src/agentHost.ts'
import { hostMore } from '../src/agentTools.ts'

type Watch = { o: Observer; filter?: string[] }

let checks = 0
/** The end of each field's selector in the table: not switched off, not the spam trap. */
const OPEN = ':enabled:not(.s-trap *)'

class El extends EventTarget {
  tag: string
  attrs: Record<string, string>
  kids: El[]
  parent: El | null = null
  shown = true
  valid = true
  checked = false
  disabled = false
  held = ''
  textContent = ''
  watches: Watch[] = []
  /** What was done to the element, shared by the whole document. */
  log: string[] = []
  focused = false
  /** Laid out with an opacity of 0. */
  clear = false
  place = 0
  constructor(tag: string, attrs: Record<string, string>, kids: El[]) {
    super()
    this.tag = tag
    this.attrs = attrs
    this.kids = kids
    for (const k of kids) k.parent = this
  }
  // a control cleans what a script writes: line breaks, and spaces around an email
  get value() {
    return this.held
  }
  set value(given: string) {
    const v = String(given)
    if (this.tag === 'textarea') this.held = v.replace(/\r\n?/g, '\n')
    else {
      const line = v.replace(/[\r\n]/g, '')
      this.held = this.type === 'email' ? line.trim() : line
    }
  }
  get tagName() {
    return this.tag.toUpperCase()
  }
  get type() {
    return this.tag === 'textarea' ? 'textarea' : (this.attrs.type ?? 'text')
  }
  getAttribute(n: string) {
    return Object.hasOwn(this.attrs, n) ? this.attrs[n]! : null
  }
  setAttribute(n: string, v: string) {
    this.attrs[n] = v
    // a watch with a filter sees its own node; one without sees every descendant too
    for (const w of this.watches)
      if (!w.filter || w.filter.includes(n)) w.o.queue()
    for (let a = this.parent; a; a = a.parent)
      for (const w of a.watches) if (!w.filter) w.o.queue()
  }
  get dataset() {
    const at = (k: string) => 'data-' + k
    return new Proxy({} as Record<string, string>, {
      get: (_, k: string) => this.getAttribute(at(k)) ?? undefined,
      set: (_, k: string, v: string) => (this.setAttribute(at(k), v), true),
    })
  }
  get parentNode() {
    return this.parent
  }
  setCustomValidity() {}
  removeAttribute(n: string) {
    delete this.attrs[n]
    for (const w of this.watches)
      if (!w.filter || w.filter.includes(n)) w.o.queue()
    for (let a = this.parent; a; a = a.parent)
      for (const w of a.watches) if (!w.filter) w.o.queue()
  }
  matches(given: string): boolean {
    // as a browser reads it: `undefined` is the name of an element
    const sel = String(given)
    if (sel[0] === '.')
      return (this.attrs.class ?? '').split(' ').includes(sel.slice(1))
    if (sel === '*') return true
    if (sel[0] === '#') return this.attrs.id === sel.slice(1)
    if (sel.includes(',')) return sel.split(',').some(s => this.matches(s))
    if (sel.endsWith(OPEN))
      return (
        !this.disabled &&
        !this.closest('.s-trap') &&
        this.matches(sel.slice(0, -OPEN.length))
      )
    if (sel === ':disabled') return this.disabled
    if (sel.endsWith(':enabled'))
      return !this.disabled && this.matches(sel.slice(0, -8))
    if (!sel.startsWith('[')) return this.tag === sel
    const m = /^\[([\w-]+)(?:(~?=)("?)([^"\]]*)\3)?\]$/.exec(sel)
    if (!m) throw Error(`stand-in: selector ${sel}`)
    const [, name, op, , want] = m
    const have = Object.hasOwn(this.attrs, name!) ? this.attrs[name!]! : null
    if (have === null) return false
    return !op || (op === '=' ? have === want : have.split(' ').includes(want!))
  }
  get isConnected(): boolean {
    const up = this.parent
    return up
      ? up.kids.includes(this) &&
          Reflect.get(El.prototype, 'isConnected', up) === true
      : this.tag === 'body'
  }
  closest(sel: string): El | null {
    return this.matches(sel)
      ? this
      : this.parent
        ? El.prototype.closest.call(this.parent, sel)
        : null
  }
  querySelectorAll(sel: string): El[] {
    return this.kids.flatMap(k => [
      ...(k.matches(sel) ? [k] : []),
      ...El.prototype.querySelectorAll.call(k, sel),
    ])
  }
  querySelector(sel: string) {
    return El.prototype.querySelectorAll.call(this, sel)[0] ?? null
  }
  checkVisibility(o?: { opacityProperty?: number }) {
    checks++
    return this.shown && !(o?.opacityProperty && this.clear)
  }
  // each at a place of its own; the document finds it there again
  getBoundingClientRect() {
    return { x: this.place * 10, y: 0, width: 8, height: 8 }
  }
  scrollIntoView() {}
  compareDocumentPosition(other: El) {
    return this.place < other.place ? 4 : 2
  }
  // the text of what is shown; an input's value is not text
  get innerText(): string {
    return this.kids
      .filter(k => k.shown)
      .reduce((all, k) => all + k.innerText, this.textContent)
  }
  did(what: string) {
    this.log.push(`${what} ${this.attrs.id ?? this.tag}`)
  }
  click() {
    // a tick box turns round and a radio is chosen, unless a listener stops the press
    const was = this.checked
    if (this.type === 'checkbox') this.checked = !was
    if (this.type === 'radio') this.checked = true
    this.did('click')
    if (!this.dispatchEvent(new Event('click', { cancelable: true })))
      this.checked = was
  }
  focus() {
    this.focused = true
  }
  checkValidity() {
    return this.valid
  }
  requestSubmit() {
    this.did('requestSubmit')
    if (this.valid) this.dispatchEvent(new Event('submit'))
  }
}

/** Its own class: the script calls a form's methods through its prototype. */
class FormEl extends El {}

class Observer {
  records = 0
  node?: El
  cb: () => void
  constructor(cb: () => void) {
    this.cb = cb
  }
  observe(node: El, opts: { attributeFilter?: string[] }) {
    this.node = node
    node.watches.push({ o: this, filter: opts.attributeFilter })
  }
  queue() {
    this.records++
    queueMicrotask(() => {
      if (this.takeRecords().length) this.cb()
    })
  }
  takeRecords() {
    const out = Array(this.records).fill({})
    this.records = 0
    return out
  }
  disconnect() {
    this.records = 0
    if (this.node)
      this.node.watches = this.node.watches.filter(w => w.o !== this)
  }
}
Object.assign(globalThis, {
  MutationObserver: Observer,
  Element: El,
  HTMLElement: El,
})

beforeEach(() => {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
  // the stand-in never runs a timer that is given no time; a browser takes it as 0
  const set = globalThis.setTimeout as (
    f: () => void,
    ms: number,
    ...a: unknown[]
  ) => unknown
  Object.assign(globalThis, {
    setTimeout: (f: () => void, ms = 0, ...a: unknown[]) => set(f, ms, ...a),
  })
})
afterEach(() => mock.timers.reset())

const h = (tag: string, attrs: Record<string, string> = {}, ...kids: El[]) =>
  new (tag === 'form' ? FormEl : El)(tag, attrs, kids)

/** An entry as the compiler writes it: `c` is the tool's class, `p` each parameter's key or posted name, `s` a state's name. */
const entry = (
  n: string,
  k: string,
  { c, p, s, ...rest }: Record<string, any> = {},
) => ({
  n,
  d: `Does ${n}.`,
  i: { type: 'object', properties: {} },
  h: {
    ...(c === 'r' && { readOnlyHint: true }),
    ...(c === 's' && { consequentialHint: true }),
    ...((k === 'a' || rest.x) && { untrustedContentHint: true }),
  },
  k,
  ...(k === 'a' && { a: { name: n } }),
  ...(p && {
    p: Object.fromEntries(
      Object.entries(p).map(([name, by]) => [
        name,
        `[${rest.l ? 'data-key' : 'name'}="${by as string}"]${OPEN}`,
      ]),
    ),
  }),
  ...(s && { s: `data-s-${s}` }),
  ...rest,
})

const input = (types: Record<string, string>, required?: string[]) => ({
  type: 'object',
  properties: Object.fromEntries(
    Object.entries(types).map(([n, type]) => [n, { type, description: n }]),
  ),
  ...(required ? { required } : {}),
})

type Tool = {
  name: string
  description: string
  inputSchema: unknown
  annotations: Record<string, boolean>
  execute: (input: unknown) => Promise<any>
}

function boot(table: unknown, elements: El[], mc?: unknown, more: object = {}) {
  const tools: Tool[] = []
  const signals: AbortSignal[] = []
  const log: string[] = []
  /** What `document.getAnimations()` gives. */
  const fades: object[] = []
  const root = h('body', {}, ...elements)
  if (table !== undefined) {
    const el = h('script', { id: 'culm-tools' })
    el.textContent = typeof table === 'string' ? table : JSON.stringify(table)
    el.parent = root
    root.kids.push(el)
  }
  const all = (e: El): El[] => [e, ...e.kids.flatMap(all)]
  const placed = all(root)
  placed.forEach((e, i) => {
    e.log = log
    e.place = i
  })
  const d = {
    documentElement: root,
    // the second script watches the document itself
    watches: root.watches,
    querySelector: (s: string) => root.querySelector(s),
    querySelectorAll: (s: string) => root.querySelectorAll(s),
    getAnimations: () => fades,
    // for a question of a tool's own
    createElement: () => ({ value: '', checkValidity: () => true }),
    elementFromPoint(x: number) {
      const e = placed[Math.floor(x / 10)]
      return e?.shown ? e : root
    },
    getElementById: (id: string) => root.querySelector(`[id="${id}"]`),
    modelContext:
      mc === undefined
        ? {
            registerTool(tool: Tool, o: { signal: AbortSignal }) {
              tools.push(tool)
              if (!signals.includes(o.signal)) signals.push(o.signal)
              return Promise.resolve()
            },
          }
        : mc,
  }
  const w = Object.assign(new EventTarget(), {
    HTMLFormElement: FormEl,
    ...more,
  })
  // the page loads the second script for a tool that answers with text or waits
  if (Array.isArray(table) && table.some((e: any) => e?.x || e?.w))
    hostMore(d as any, w as any)
  hostAgent(d as any, w as any)
  return {
    root,
    tools,
    signals,
    log,
    fades,
    // as the browser hands it on: a JSON copy, with no key that is undefined
    call: async (name: string, input: unknown = {}) => {
      const got = await tools.findLast(t => t.name === name)!.execute(input)
      return got === undefined ? got : JSON.parse(JSON.stringify(got))
    },
    /** The visitor's press, as the window hears it. */
    submit: (form: El, stop = false) => {
      const e = Object.defineProperty(
        new Event('submit', { cancelable: true }),
        'target',
        { value: form },
      )
      w.dispatchEvent(e)
      if (stop) e.preventDefault()
    },
    /** The visitor empties the form, or a sheet that another row opens does. */
    reset: (form: El) =>
      w.dispatchEvent(
        Object.defineProperty(new Event('reset'), 'target', { value: form }),
      ),
    /** A call on a form that waits already: its new words get a second to be read. */
    again: async (name: string, input: unknown = {}) => {
      const got = tools.findLast(t => t.name === name)!.execute(input)
      for (let n = 0; n < 12; n++) {
        await flush()
        mock.timers.tick(99)
      }
      return JSON.parse(JSON.stringify(await got))
    },
    // the debounce runs after a resize
    resize: () => (w.dispatchEvent(new Event('resize')), mock.timers.tick(99)),
    fire: (type: string) => w.dispatchEvent(new Event(type)),
  }
}

/** A refused call that names the parameter to change. */
const invalid = (field?: string) => ({
  ok: false,
  reason: 'invalid',
  ...(field === undefined ? {} : { field }),
})

const flush = () => new Promise(r => setImmediate(r))

/** What the live script does in the gesture: `loading`, synchronously. The test writes the outcome, which waits for the gesture where that is still to come. */
function live(node: El, on: El = node, event = 'submit') {
  const write = (state: string) => node.setAttribute('data-s-live', state)
  let asked = false,
    next: string | undefined
  const settle = (state: string) => {
    if (asked) write(state)
    else next = state
    asked = false
  }
  on.addEventListener(event, () => {
    write('loading')
    asked = true
    if (next === undefined) return
    const state = next
    next = undefined
    queueMicrotask(() => settle(state))
  })
  return settle
}

test('leaves at once without the API, without a table, or with an unreadable one', () => {
  const button = () => h('button', { 'data-t': 'a' })
  const without = boot([entry('a', 'c')], [button()], null)
  assert.equal(without.tools.length, 0)
  for (const table of [undefined, '{}', 'nonsense', ''])
    assert.equal(boot(table, [button()]).tools.length, 0, `${table}`)
})

test('registers only the tools whose pressed element is visible', () => {
  const hidden = h('button', { 'data-t': 'gone' })
  hidden.shown = false
  const node = h('div', { 'data-t': 'load' })
  node.shown = false
  const fire = h('button', { 'data-tf': 'load' })
  const dark = h('div', { 'data-t': 'dim' })
  const off = h('button', { 'data-tf': 'dim' })
  off.shown = false
  const page = boot(
    [
      entry('one', 'c'),
      entry('two', 'c'),
      entry('gone', 'c'),
      entry('missing', 'c'),
      entry('load', 't'),
      entry('dim', 't'),
    ],
    [h('button', { 'data-t': 'one two' }), hidden, node, fire, dark, off],
  )
  assert.deepEqual(
    page.tools.map(t => t.name),
    ['one', 'two', 'load'],
  )
  assert.equal(page.tools[0]!.description, 'Does one.')
  assert.deepEqual(page.tools[0]!.inputSchema, {
    type: 'object',
    properties: {},
  })
})

test('registers again only when the shown set changes', () => {
  const b = h('button', { 'data-t': 'b' })
  b.shown = false
  const page = boot(
    [entry('a', 'c'), entry('b', 'c')],
    [h('button', { 'data-t': 'a' }), b],
  )
  page.resize()
  assert.equal(page.signals.length, 1)
  assert.equal(page.signals[0]!.aborted, false)
  b.shown = true
  page.resize()
  assert.equal(page.signals.length, 2)
  assert.equal(page.signals[0]!.aborted, true)
  assert.equal(page.signals[1]!.aborted, false)
  assert.deepEqual(
    page.tools.map(t => t.name),
    ['a', 'a', 'b'],
  )
})

test('one refused tool does not stop the rest', async () => {
  const got: string[] = []
  boot(
    [entry('a', 'c'), entry('b', 'c'), entry('c', 'c')],
    [h('button', { 'data-t': 'a b c' })],
    {
      registerTool(t: Tool) {
        if (t.name === 'a') throw Error('refused')
        got.push(t.name)
        return t.name === 'b' ? Promise.reject(Error('refused')) : undefined
      },
    },
  )
  await flush()
  assert.deepEqual(got, ['b', 'c'])
})

test('each class and kind registers its hints', () => {
  const page = boot(
    [
      entry('r', 'c', { c: 'r' }),
      entry('s', 'c', { c: 's' }),
      entry('p', 'c'),
      entry('a', 'a'),
    ],
    [h('button', { 'data-t': 'r s p a' })],
  )
  assert.deepEqual(
    page.tools.map(t => t.annotations),
    [
      { readOnlyHint: true },
      { consequentialHint: true },
      {},
      { untrustedContentHint: true },
    ],
  )
})

test('click: with `s` the state of the nearest holder, without it an empty result', async () => {
  const button = h('button', { id: 'menu', 'data-t': 'toggle plain' })
  const holder = h('div', { 'data-s-menu': 'off' }, button)
  button.addEventListener('click', () =>
    holder.setAttribute('data-s-menu', 'on'),
  )
  const page = boot(
    [entry('toggle', 'c', { s: 'menu' }), entry('plain', 'c')],
    [holder],
  )
  assert.deepEqual(await page.call('toggle'), { state: 'on' })
  assert.deepEqual(await page.call('plain'), {})
  assert.deepEqual(page.log, ['click menu', 'click menu'])
})

/** A form; a static one has a hidden control and a not-visible field of the same name before the one the visitor sees. */
function formPage(attr: 'name' | 'data-key', key = 'title') {
  const hidden = h('input', { type: 'hidden', name: 'form' })
  const unseen = h('input', { [attr]: key })
  unseen.shown = false
  const field = h('input', { [attr]: key })
  const count = h('input', { [attr]: 'count', type: 'number' })
  const submit = h('button', { type: 'submit' })
  const form = h(
    'form',
    { id: 'form', 'data-t': 'save', 'data-s-live': 'loading' },
    ...(attr === 'name' ? [hidden, unseen] : []),
    field,
    count,
    submit,
  )
  const events: string[] = []
  for (const type of ['input', 'change'])
    field.addEventListener(type, e =>
      events.push(`${e.type} ${e.bubbles} ${field.value}`),
    )
  return { form, field, count, hidden, unseen, submit, events }
}

const save = (extra: Record<string, unknown> = {}) =>
  entry('save', 'f', {
    c: 's',
    i: input({ title: 'string', count: 'number' }, ['title']),
    p: { title: 'title', count: 'count' },
    ...extra,
  })

test('live form: fields set, input then change, one requestSubmit, the settled state', async () => {
  const f = formPage('data-key', 'k1')
  const settle = live(f.form)
  const page = boot(
    [save({ l: 1, p: { title: 'k1', count: 'count' } })],
    [f.form],
  )
  const got = page.call('save', { title: 'Hello', count: 3 })
  await flush()
  assert.equal(f.field.value, 'Hello')
  assert.equal(f.count.value, '3')
  assert.deepEqual(f.events, ['input true Hello', 'change true Hello'])
  assert.deepEqual(page.log, ['requestSubmit form'])
  settle('ready')
  assert.deepEqual(await got, { state: 'ready' })
})

test('static form: fields set by name, one requestSubmit, no result', async () => {
  const f = formPage('name')
  const page = boot([save()], [f.form])
  assert.equal(await page.call('save', { title: 'Hello' }), undefined)
  assert.equal(f.field.value, 'Hello')
  assert.equal(f.hidden.value, '')
  assert.equal(f.count.value, '')
  assert.deepEqual(page.log, ['requestSubmit form'])
})

test('static form: a field is found by the post name it carries', async () => {
  const field = h('input', { name: 'phone' })
  const other = h('input', { name: 'name' })
  const form = h('form', { 'data-t': 'save' }, other, field)
  const page = boot(
    [save({ i: input({ phone: 'string' }), p: { phone: 'phone' } })],
    [form],
  )
  await page.call('save', { phone: '555' })
  assert.equal(field.value, '555')
  assert.equal(other.value, '')
})

test('two parameters fill two separate controls, each with its own value', async () => {
  for (const attr of ['name', 'data-key']) {
    const one = h('input', { [attr]: 'first' })
    const two = h('input', { [attr]: 'second' })
    const form = h('form', { id: 'form', 'data-t': 'pair' }, one, two)
    const page = boot(
      [
        entry('pair', 'f', {
          c: 's',
          i: input({ first: 'string', second: 'string' }),
          p: { first: 'first', second: 'second' },
          ...(attr === 'data-key' && { l: 1 }),
        }),
      ],
      [form],
    )
    void page.call('pair', { first: 'A', second: 'B' })
    await flush()
    // what the form sends: each control under its own name or key
    const body = form.kids.map(k => `${k.attrs[attr]}=${k.value}`).join('&')
    assert.equal(body, 'first=A&second=B', attr)
    assert.deepEqual(page.log, ['requestSubmit form'])
  }
})

test('a visible field is preferred, one that is not is still filled', async () => {
  const f = formPage('name')
  f.field.shown = false
  const page = boot([save()], [f.form])
  await page.call('save', { title: 'Hello' })
  assert.equal(f.unseen.value, 'Hello')
  assert.equal(f.hidden.value, '')
})

test('a confirm form: fields set, the focus left where it is, nothing sent', async () => {
  const f = formPage('name')
  const page = boot([save({ w: 1 })], [f.form])
  assert.deepEqual(await page.call('save', { title: 'Hello' }), {
    pending: 'visitor',
  })
  assert.equal(f.field.value, 'Hello')
  assert.equal(f.submit.focused, false)
  assert.deepEqual(page.log, [])
})

test('a confirm form whose field fails its own check is invalid, by its parameter: not focused, nothing sent', async () => {
  const f = formPage('name')
  f.field.valid = false
  const page = boot([save({ w: 1 })], [f.form])
  assert.deepEqual(
    await page.call('save', { title: 'Hello' }),
    invalid('title'),
  )
  assert.equal(f.field.value, '')
  assert.equal(f.submit.focused, false)
  assert.deepEqual(page.log, [])
})

test('a confirm form with no submit button keeps focus and still returns pending', async () => {
  const field = h('input', { name: 'title' })
  const form = h('form', { 'data-t': 'save' }, field)
  const page = boot([save({ w: 1 })], [form])
  assert.deepEqual(await page.call('save', { title: 'Hello' }), {
    pending: 'visitor',
  })
  assert.equal(field.focused, false)
  assert.equal(form.focused, false)
  assert.deepEqual(page.log, [])
})

test('a confirm form refuses, by name, what it would send and the visitor cannot see; where the button is not in sight either, the answer names it', async () => {
  const f = formPage('name')
  const page = boot(
    [
      save({
        w: 1,
        i: input({ title: 'string', count: 'number' }),
        p: { title: 'title', count: 'count' },
      }),
    ],
    [f.form],
  )
  f.count.shown = false
  assert.deepEqual(
    await page.call('save', { title: 'Hello', count: 3 }),
    invalid('count'),
  )
  assert.deepEqual([f.field.value, f.count.value], ['', ''])
  assert.equal(f.submit.focused, false)
  // a form in steps: the visitor passes the field on the way to the button
  f.submit.shown = false
  assert.deepEqual(await page.call('save', { title: 'Hello', count: 3 }), {
    pending: 'visitor',
    unseen: ['count'],
  })
  // left out, it still holds words nobody saw
  assert.deepEqual(await page.again('save', { title: 'Again' }), {
    pending: 'visitor',
    kept: ['count'],
    unseen: ['count'],
  })
  assert.deepEqual(page.log, [])
})

test('while a form waits, every other call that acts is busy with the name of its tool; one that reads goes through', async () => {
  const f = formPage('name')
  const press = h('button', { id: 'press', 'data-t': 'next look' })
  const island = h('div', { 'data-t': 'sort' })
  const acts: string[] = []
  island.addEventListener('culm-act', e => {
    acts.push('sort')
    e.preventDefault()
    ;(e as CustomEvent).detail.reply(1)
  })
  const other = h('input', { name: 'note' })
  const page = boot(
    [
      save({ w: 1 }),
      entry('next', 'c'),
      entry('look', 'c', { c: 'r' }),
      entry('sort', 'a'),
      entry('tell', 'f', { i: input({ note: 'string' }), p: { note: 'note' } }),
      entry('ask', 'f', {
        w: 1,
        i: input({ note: 'string' }),
        p: { note: 'note' },
      }),
    ],
    [f.form, press, island, h('form', { 'data-t': 'tell ask' }, other)],
  )
  const busy = { ok: false, reason: 'busy', tool: 'save' }
  // a refused call waits for nobody
  assert.deepEqual(await page.call('save', { title: 3 }), invalid('title'))
  assert.deepEqual(await page.call('next'), {})
  page.log.length = 0

  await page.call('save', { title: 'Hello' })
  for (const [name, given] of [
    ['next', {}],
    ['sort', {}],
    ['tell', { note: 'x' }],
    ['ask', { note: 'x' }],
  ] as const)
    assert.deepEqual(await page.call(name, given), busy, name)
  assert.deepEqual([acts, page.log, other.value], [[], [], ''])
  assert.deepEqual(await page.call('look'), {})
  // its own tool may write anew; refused, the form still waits
  assert.deepEqual(await page.call('save', { title: 3 }), invalid('title'))
  assert.deepEqual(await page.call('next'), busy)

  // the visitor sends it
  page.submit(f.form)
  mock.timers.tick(9)
  assert.deepEqual(await page.call('sort'), 1)

  // or it goes with its page
  await page.call('save', { title: 'Hello' })
  assert.deepEqual(await page.call('sort'), busy)
  page.root.kids.splice(page.root.kids.indexOf(f.form), 1)
  assert.deepEqual(await page.call('sort'), 1)
})

test('a field that is displayed gets a moment to fade in; a press in it is stopped, and the answer says so', async () => {
  const fading = async (then: (page: any, f: any) => void) => {
    const f = formPage('name')
    f.field.clear = true
    const page = boot(
      [save({ w: 1 }), entry('next', 'c')],
      [f.form, h('button', { 'data-t': 'next' })],
    )
    const got = page.call('save', { title: 'Hello' })
    await flush()
    // the form is not to be written by two calls at once
    for (const name of ['save', 'next'])
      assert.deepEqual(await page.call(name, { title: 'x' }), {
        ok: false,
        reason: 'busy',
        tool: 'save',
      })
    then(page, f)
    for (let n = 0; n < 12; n++) {
      mock.timers.tick(99)
      await flush()
    }
    return [await got, await page.call('next'), f.field.value]
  }
  assert.deepEqual(await fading((_, f) => (f.field.clear = false)), [
    { pending: 'visitor' },
    { ok: false, reason: 'busy', tool: 'save' },
    'Hello',
  ])
  // one that stays as it was is refused
  assert.deepEqual(await fading(() => {}), [invalid('title'), {}, ''])
  assert.deepEqual(
    (
      await fading((page, f) => {
        page.submit(f.form)
        f.field.clear = false
      })
    )[0],
    { pending: 'visitor', stopped: true },
  )
  // a form that left holds nothing
  assert.deepEqual(
    (
      await fading((page, f) =>
        page.root.kids.splice(page.root.kids.indexOf(f.form), 1),
      )
    )[1],
    {},
  )
})

test('each call that acts holds the lock until its own reply, also past its answer at 10 seconds; at a minute, or with its part of the page, it ends', async () => {
  const wait = { title: 'Hello' }
  const busy = { ok: false, reason: 'busy', tool: 'sort' }
  const start = () => {
    const f = formPage('name')
    const island = h('div', { 'data-t': 'sort' })
    const replies: ((v: unknown) => void)[] = []
    island.addEventListener('culm-act', e => {
      e.preventDefault()
      replies.push((e as CustomEvent).detail.reply)
    })
    const page = boot([save({ w: 1 }), entry('sort', 'a')], [f.form, island])
    return { page, island, replies }
  }
  const pending = { pending: 'visitor' }
  // two calls of one tool: the first to end does not end the second
  let { page, island, replies } = start()
  const two = [page.call('sort'), page.call('sort')]
  replies[0]!(1)
  await two[0]
  assert.deepEqual(await page.call('save', wait), busy)
  mock.timers.tick(10000)
  assert.deepEqual(await two[1], { ok: false, reason: 'timeout' })
  assert.deepEqual(await page.call('save', wait), busy)
  replies[1]!(1)
  await flush()
  assert.deepEqual(await page.call('save', wait), pending)
  // one that never replies
  ;({ page, island, replies } = start())
  void page.call('sort')
  mock.timers.tick(59999)
  assert.deepEqual(await page.call('save', wait), busy)
  mock.timers.tick(1)
  assert.deepEqual(await page.call('save', wait), pending)
  // its island goes
  ;({ page, island, replies } = start())
  void page.call('sort')
  page.root.kids.splice(page.root.kids.indexOf(island), 1)
  assert.deepEqual(await page.call('save', wait), pending)
})

test('a submit that a later listener stops leaves the form waiting', async () => {
  const f = formPage('name')
  const page = boot(
    [save({ w: 1 }), entry('next', 'c')],
    [f.form, h('button', { 'data-t': 'next' })],
  )
  await page.call('save', { title: 'Hello' })
  page.submit(f.form, true)
  mock.timers.tick(99)
  assert.deepEqual(await page.call('next'), {
    ok: false,
    reason: 'busy',
    tool: 'save',
  })
  page.submit(f.form)
  mock.timers.tick(99)
  assert.deepEqual(await page.call('next'), {})
})

test('a form does not begin to wait while another call that acts is on its way', async () => {
  const f = formPage('name')
  const island = h('div', { 'data-t': 'sort' })
  let reply: (v: unknown) => void = () => {}
  island.addEventListener('culm-act', e => {
    e.preventDefault()
    reply = (e as CustomEvent).detail.reply
  })
  const page = boot([save({ w: 1 }), entry('sort', 'a')], [f.form, island])
  const first = page.call('sort')
  assert.deepEqual(await page.call('save', { title: 'Hello' }), {
    ok: false,
    reason: 'busy',
    tool: 'sort',
  })
  assert.equal(f.field.value, '')
  reply(1)
  assert.equal(await first, 1)
  assert.deepEqual(await page.call('save', { title: 'Hello' }), {
    pending: 'visitor',
  })
})

test('a form whose submit buttons are all switched off is not sent, and one that waits still waits', async () => {
  const f = formPage('name')
  const other = h('button', { type: 'submit' })
  f.form.kids.push(other)
  other.parent = f.form
  f.submit.disabled = other.disabled = true
  const page = boot([save()], [f.form])
  assert.deepEqual(await page.call('save', { title: 'Hello' }), {
    ok: false,
    reason: 'not-ready',
  })
  assert.deepEqual([f.field.value, page.log], ['', []])
  assert.deepEqual(
    await boot([save({ w: 1 })], [f.form]).call('save', { title: 'Hello' }),
    { pending: 'visitor' },
  )
  other.disabled = false
  const again = boot([save()], [f.form])
  await again.call('save', { title: 'Hello' })
  assert.deepEqual(again.log, ['requestSubmit form'])
})

test('act: a cancelable culm-act event on the island, the first reply copied', async () => {
  const island = h('div', { 'data-t': 'sort' })
  const value = { order: ['a', 'b'] }
  const seen: unknown[] = []
  island.addEventListener('culm-act', e => {
    const { name, input, reply } = (e as CustomEvent).detail
    seen.push(e.type, e.cancelable, name, input)
    e.preventDefault()
    reply(value)
    reply({ order: [] })
  })
  const page = boot(
    [entry('sort', 'a', { i: input({ by: 'string' }) })],
    [island],
  )
  // not `call`, which copies
  const got = await page.tools[0]!.execute({ by: 'name' })
  assert.deepEqual(seen, ['culm-act', true, 'sort', { by: 'name' }])
  assert.deepEqual(got, value)
  assert.notEqual(got, value)
  assert.deepEqual(page.log, [])
})

test('a reply of undefined or a circular object is null', async () => {
  const circular: any = {}
  circular.self = circular
  for (const value of [undefined, circular]) {
    const island = h('div', { 'data-t': 'sort' })
    island.addEventListener('culm-act', e => {
      e.preventDefault()
      ;(e as CustomEvent).detail.reply(value)
    })
    const page = boot([entry('sort', 'a')], [island])
    assert.equal(await page.call('sort'), null)
  }
})

/** A trigger-loaded tool: the live node settles when `fire` is pressed. */
function trigger(
  node: El,
  fire: El,
  root: El[],
  params = true,
  extra: Record<string, unknown> = {},
) {
  const settle = live(node, fire, fire.tag === 'form' ? 'submit' : 'click')
  const page = boot(
    [
      entry('find', 't', {
        c: 'r',
        l: 1,
        ...(params ? { i: input({ q: 'string' }), p: { q: 'q' } } : {}),
        ...extra,
      }),
    ],
    root,
  )
  return { page, settle }
}

test('a trigger-loaded tool whose data-t element is itself a form', async () => {
  const field = h('input', { 'data-key': 'q' })
  const node = h('form', { 'data-t': 'find' }, field)
  const fire = h('button', { id: 'go', 'data-tf': 'find' })
  const { page, settle } = trigger(node, fire, [node, fire])
  const got = page.call('find', { q: 'oak' })
  await flush()
  assert.equal(field.value, 'oak')
  assert.deepEqual(page.log, ['click go'])
  settle('empty')
  assert.deepEqual(await got, { state: 'empty' })
})

test('a trigger-loaded tool inside a form without being one reads that form', async () => {
  const outside = h('input', { 'data-key': 'q' })
  const field = h('input', { 'data-key': 'q' })
  const node = h('div', { 'data-t': 'find' })
  const fire = h('form', { id: 'other', 'data-tf': 'find' }, outside)
  const form = h('form', {}, field, node)
  const { page, settle } = trigger(node, fire, [fire, form])
  const got = page.call('find', { q: 'oak' })
  await flush()
  assert.equal(field.value, 'oak')
  assert.equal(outside.value, '')
  assert.deepEqual(page.log, ['requestSubmit other'])
  settle('ready')
  assert.deepEqual(await got, { state: 'ready' })
})

test('a trigger-loaded tool whose firing button is outside the form', async () => {
  const field = h('input', { 'data-key': 'q' })
  const node = h('div', { 'data-t': 'find' })
  const form = h('form', {}, field, node)
  const fire = h('button', { id: 'go', 'data-tf': 'find' })
  const { page, settle } = trigger(node, fire, [form, fire])
  const got = page.call('find', { q: 'oak' })
  await flush()
  assert.equal(field.value, 'oak')
  assert.deepEqual(page.log, ['click go'])
  settle('ready')
  assert.deepEqual(await got, { state: 'ready' })

  form.valid = false
  assert.deepEqual(await page.call('find', { q: 'elm' }), {
    ok: false,
    reason: 'invalid',
  })
  assert.deepEqual(page.log, ['click go'])
})

test('a trigger-loaded tool with no parameters and no form is pressed', async () => {
  const node = h('div', { 'data-t': 'find' })
  const fire = h('button', { id: 'go', 'data-tf': 'find' })
  const { page, settle } = trigger(node, fire, [node, fire], false)
  const got = page.call('find')
  await flush()
  assert.deepEqual(page.log, ['click go'])
  settle('error')
  assert.deepEqual(await got, { state: 'error' })
})

test('invalid: bad input, a failing form or a missing field; nothing is pressed', async () => {
  const f = formPage('name')
  const page = boot([save()], [f.form])
  for (const [bad, field] of [
    [{ title: 5 }, 'title'],
    [{}, 'title'],
    [{ count: 1 }, 'title'],
    [{ title: 'a', x: 'b' }, 'x'],
    [{ title: 'a', constructor: 'b' }, 'constructor'],
    [JSON.parse('{"title":"a","__proto__":"b"}'), '__proto__'],
    [null],
    ['title'],
  ])
    assert.deepEqual(
      await page.call('save', bad),
      invalid(field),
      JSON.stringify(bad),
    )
  assert.equal(f.field.value, '')
  f.form.valid = false
  // what is wrong is no parameter's
  assert.deepEqual(await page.call('save', { title: 'a' }), invalid())
  assert.deepEqual(page.log, [])

  // a required name that every object inherits is still missing
  const odd = boot(
    [save({ i: input({ constructor: 'string' }, ['constructor']), p: {} })],
    [h('form', { 'data-t': 'save' })],
  )
  assert.deepEqual(await odd.call('save', {}), invalid('constructor'))
  assert.deepEqual(odd.log, [])

  for (const w of [undefined, 1]) {
    const bare = h('form', { 'data-t': 'save' })
    const none = boot([save({ w })], [bare])
    assert.deepEqual(await none.call('save', { title: 'a' }), invalid('title'))
    assert.deepEqual(none.log, [])
  }
})

test('a parameter named like an inherited property is not written when absent', async () => {
  const field = h('input', { name: 'name' })
  const form = h('form', { 'data-t': 'save' }, field)
  const page = boot(
    [
      save({
        i: input({ constructor: 'string' }),
        p: { constructor: 'name' },
      }),
    ],
    [form],
  )
  await page.call('save', {})
  assert.equal(field.value, '')
})

test('not-started: the gesture writes no data-s-live', async () => {
  const f = formPage('data-key')
  const page = boot([save({ l: 1 })], [f.form])
  assert.deepEqual(await page.call('save', { title: 'a' }), {
    ok: false,
    reason: 'not-started',
  })
  assert.equal(f.form.watches.length, 0)
})

test('not-ready: an element no longer visible, and an act nobody acknowledges', async () => {
  const notReady = { ok: false, reason: 'not-ready' }
  const button = h('button', { 'data-t': 'a' })
  const island = h('div', { 'data-t': 'sort' })
  const page = boot([entry('a', 'c'), entry('sort', 'a')], [button, island])
  button.shown = false
  assert.deepEqual(await page.call('a'), notReady)
  assert.deepEqual(await page.call('sort'), notReady)
  assert.deepEqual(page.log, [])
})

/** A call on a tool that returns text, settled `ready` after `draw` has written the node. */
async function returned(node: El, draw: () => void = () => {}) {
  const fire = h('button', { id: 'go', 'data-tf': 'find' })
  const { page, settle } = trigger(node, fire, [node, fire], false, {
    x: 'Leave this empty',
  })
  const got = page.call('find')
  await flush()
  draw()
  settle('ready')
  return { result: await got, page }
}

test('returns text: the shown text of the node, read when the request has settled', async () => {
  const row = h('li')
  const node = h('div', { 'data-t': 'find' }, row)
  const { result, page } = await returned(node, () => {
    row.textContent = 'Open: 3 cabins'
  })
  assert.deepEqual(result, {
    state: 'ready',
    text: 'Open: 3 cabins',
    truncated: false,
  })
  assert.deepEqual(page.tools[0]!.annotations, {
    readOnlyHint: true,
    untrustedContentHint: true,
  })
})

test('returns text: at most 4,000 code units, marked when cut, and none from a node that is not visible', async () => {
  for (const [length, truncated] of [
    [4000, false],
    [4001, true],
    [5000, true],
  ] as const) {
    const long = h('div', { 'data-t': 'find' })
    long.textContent = 'a'.repeat(length)
    assert.deepEqual((await returned(long)).result, {
      state: 'ready',
      text: 'a'.repeat(4000),
      truncated,
    })
  }

  // a trigger-loaded tool is listed by its firing element, so the node may be hidden
  const hidden = h('div', { 'data-t': 'find' })
  hidden.textContent = 'SECRET'
  hidden.shown = false
  assert.deepEqual((await returned(hidden)).result, {
    state: 'ready',
    text: '',
    truncated: false,
  })
})

test('returns text: without the words of the spam trap', async () => {
  const trap = h('label', { class: 's-trap' })
  trap.textContent = 'Leave this empty'
  const said = h('p')
  said.textContent = 'Saved'
  const node = h('div', { 'data-t': 'find' }, trap, said)
  assert.equal((await returned(node)).result.text, 'Saved')
})

test("returns text: no input's value and nothing hidden", async () => {
  const field = h('input', { value: 'SECRET' })
  field.value = 'SECRET'
  const off = h('p')
  off.textContent = 'SECRET'
  off.shown = false
  const shown = h('p')
  shown.textContent = 'Name'
  const node = h('div', { 'data-t': 'find' }, shown, field, off)
  assert.deepEqual((await returned(node)).result, {
    state: 'ready',
    text: 'Name',
    truncated: false,
  })
})

test('timeout: a request that never settles and an island that never replies, at 10 seconds', async () => {
  const f = formPage('data-key')
  live(f.form)
  const island = h('div', { 'data-t': 'sort' })
  island.addEventListener('culm-act', e => e.preventDefault())
  const page = boot([save({ l: 1 }), entry('sort', 'a')], [f.form, island])
  const done: unknown[] = []
  for (const got of [
    page.call('save', { title: 'a' }),
    page.call('sort'),
  ] as const)
    got.then(v => done.push(v))
  await flush()
  mock.timers.tick(9999)
  await flush()
  assert.deepEqual(done, [])
  mock.timers.tick(1)
  await flush()
  const timeout = { ok: false, reason: 'timeout' }
  assert.deepEqual(done, [timeout, timeout])
})

test('a second call on a node whose answer is still to come is busy, sends nothing, and leaves the first its answer', async () => {
  const f = formPage('data-key')
  const settle = live(f.form)
  const page = boot([save({ l: 1 })], [f.form])
  const first = page.call('save', { title: 'a' })
  await flush()
  const sent = page.log.length
  assert.deepEqual(await page.call('save', { title: 'b' }), {
    ok: false,
    reason: 'busy',
  })
  assert.equal(page.log.length, sent)
  settle('ready')
  assert.deepEqual(await first, { state: 'ready' })
  // the next call is free again
  const next = page.call('save', { title: 'c' })
  settle('empty')
  assert.deepEqual(await next, { state: 'empty' })
  assert.equal(f.form.watches.length, 0)
})

test("a visitor's press during a call makes it a timeout at once", async () => {
  const f = formPage('data-key')
  live(f.form)
  const page = boot([save({ l: 1 })], [f.form])
  const done: unknown[] = []
  page.call('save', { title: 'a' }).then(v => done.push(v))
  await flush()
  f.form.requestSubmit()
  await flush()
  assert.deepEqual(done, [{ ok: false, reason: 'timeout' }])
  assert.equal(f.form.watches.length, 0)
})

test("no result holds a string the page's rows hold", async () => {
  const row = h('li')
  const node = h('form', { 'data-t': 'save' }, h('input', { 'data-key': 'q' }))
  node.kids.push(row)
  const settle = live(node)
  const page = boot([save({ l: 1, i: input({}), p: {} })], [node])
  const got = page.call('save')
  await flush()
  row.textContent = 'SECRET'
  row.setAttribute('data-note', 'SECRET')
  node.textContent = 'SECRET'
  settle('ready')
  const result = await got
  assert.deepEqual(result, { state: 'ready' })
  assert.ok(!JSON.stringify(result).includes('SECRET'))
})

test('live form: the first data-key match is filled, the one the live script reads', async () => {
  const first = h('input', { 'data-key': 'title' })
  first.shown = false
  const second = h('input', { 'data-key': 'title' })
  const form = h('form', { 'data-t': 'save' }, first, second)
  const settle = live(form)
  const page = boot([save({ l: 1 })], [form])
  const got = page.call('save', { title: 'a' })
  await flush()
  assert.equal(first.value, 'a')
  assert.equal(second.value, '')
  settle('ready')
  assert.deepEqual(await got, { state: 'ready' })
})

test('invalid: a value the control would change or that is too long is not sent', async () => {
  const i = input({ title: 'string' })
  Object.assign(i.properties.title!, { maxLength: 3 })
  for (const [attrs, title] of [
    [{}, 'a\nb'],
    [{ type: 'email' }, ' a@b.c '],
    [{}, 'abcd'],
  ] as const)
    for (const w of [undefined, 1]) {
      const field = h('input', { name: 'title', ...attrs })
      const submit = h('button', { type: 'submit' })
      const form = h('form', { 'data-t': 'save' }, field, submit)
      const page = boot([save({ w, i })], [form])
      assert.deepEqual(
        await page.call('save', { title }),
        invalid('title'),
        title,
      )
      assert.deepEqual(page.log, [])
      assert.equal(submit.focused, false)
      // the next call would send what is left here
      assert.equal(field.value, '')
    }
  const field = h('input', { name: 'title' })
  const page = boot([save({ i })], [h('form', { 'data-t': 'save' }, field)])
  assert.equal(await page.call('save', { title: 'abc' }), undefined)
  assert.equal(page.log.length, 1)
})

test('a textarea takes CRLF and CR as LF', async () => {
  const field = h('textarea', { name: 'title' })
  const page = boot([save()], [h('form', { id: 'f', 'data-t': 'save' }, field)])
  assert.equal(await page.call('save', { title: 'a\r\nb\rc' }), undefined)
  assert.equal(field.value, 'a\nb\nc')
  assert.deepEqual(page.log, ['requestSubmit f'])
})

test('invalid: a missing field leaves every field as it was', async () => {
  const field = h('input', { name: 'title' })
  field.value = 'before'
  const page = boot([save()], [h('form', { 'data-t': 'save' }, field)])
  assert.deepEqual(
    await page.call('save', { title: 'a', count: 1 }),
    invalid('count'),
  )
  assert.equal(field.value, 'before')
  assert.deepEqual(page.log, [])
})

test('an omitted optional parameter keeps what its field holds', async () => {
  const f = formPage('name')
  f.count.value = '7'
  const page = boot([save()], [f.form])
  await page.call('save', { title: 'a' })
  assert.equal(f.count.value, '7')
  assert.deepEqual(page.log, ['requestSubmit form'])
})

test('invalid: a trigger-loaded tool with parameters and no form is not pressed', async () => {
  const node = h('div', { 'data-t': 'find' })
  const fire = h('button', { id: 'go', 'data-tf': 'find' })
  const { page } = trigger(node, fire, [node, fire])
  const got = page.call('find', { q: 'oak' })
  await flush()
  // a call that did press would wait for the live script: let it time out, not hang
  mock.timers.tick(10_000)
  assert.deepEqual(await got, {
    ok: false,
    reason: 'invalid',
  })
  assert.deepEqual(page.log, [])
})

test('a click result holds only the state, not what the page shows', async () => {
  const row = h('li')
  const button = h('button', { 'data-t': 'open' })
  const holder = h('div', { 'data-s-panel': 'shut' }, button, row)
  button.addEventListener('click', () => {
    row.textContent = 'SECRET'
    row.setAttribute('data-note', 'SECRET')
    holder.textContent = 'SECRET'
    holder.setAttribute('data-s-panel', 'open')
  })
  const page = boot([entry('open', 'c', { s: 'panel' })], [holder])
  const result = await page.call('open')
  assert.deepEqual(result, { state: 'open' })
  assert.ok(!JSON.stringify(result).includes('SECRET'))
})

test('invalid: arrays, non-finite numbers, inherited properties, and schemas without properties', async () => {
  const f = formPage('name')
  const island = h('div', { 'data-t': 'act' })
  island.addEventListener('culm-act', e => {
    e.preventDefault()
    ;(e as CustomEvent).detail.reply({ ok: true })
  })
  const page = boot(
    [
      save({ i: input({ title: 'string', count: 'number' }) }),
      entry('act', 'a', { i: input({ n: 'number' }) }),
      entry('bare', 'c', { i: {} }),
    ],
    [f.form, island, h('button', { 'data-t': 'bare' })],
  )
  for (const [bad, field] of [
    [[]],
    [['x']],
    ['a'],
    [''],
    [5],
    [{ title: 'a', count: Number.NaN }, 'count'],
    [{ title: 'a', count: Number.POSITIVE_INFINITY }, 'count'],
    [{ title: 'a', count: Number.NEGATIVE_INFINITY }, 'count'],
  ])
    assert.deepEqual(
      await page.call('save', bad),
      invalid(field as string | undefined),
    )
  // an inherited key is not a parameter given: nothing is written
  await page.call('save', Object.create({ title: 'spoofed' }))
  assert.equal(f.field.value, '')
  assert.deepEqual(page.log.splice(0), ['requestSubmit form'])
  assert.deepEqual(await page.call('act', []), invalid())
  for (const n of [Number.NaN, Number.POSITIVE_INFINITY])
    assert.deepEqual(await page.call('act', { n }), invalid('n'))
  assert.deepEqual(await page.call('bare', {}), {})
  assert.deepEqual(await page.call('bare', { extra: 1 }), invalid('extra'))
  assert.deepEqual(page.log, ['click button'])
})

test('invalid: an act input outside its enum or bounds never reaches the island', async () => {
  const island = h('div', { 'data-t': 'pick' })
  const seen: unknown[] = []
  island.addEventListener('culm-act', e => {
    e.preventDefault()
    seen.push((e as CustomEvent).detail.input)
    ;(e as CustomEvent).detail.reply({ ok: true })
  })
  const page = boot(
    [
      entry('pick', 'a', {
        i: {
          type: 'object',
          properties: {
            tone: { type: 'string', enum: ['calm', 'bold'] },
            start: { type: 'number', minimum: 0, maximum: 10 },
          },
        },
      }),
    ],
    [island],
  )
  for (const bad of [
    { tone: 'loud' },
    { start: -1 },
    { start: 11 },
    { start: Number.NaN },
    { start: '5' },
  ])
    assert.deepEqual(await page.call('pick', bad), invalid(Object.keys(bad)[0]))
  assert.deepEqual(seen, [])
  for (const good of [{ tone: 'bold', start: 10 }, { start: 0 }])
    assert.deepEqual(await page.call('pick', good), { ok: true })
  assert.deepEqual(seen, [{ tone: 'bold', start: 10 }, { start: 0 }])
})

test('not-ready: a trigger-loaded tool whose target data-t element is missing does not throw', async () => {
  const fire = h('button', { id: 'go', 'data-tf': 'find' })
  const page = boot([entry('find', 't', { c: 'r', l: 1 })], [fire])
  assert.deepEqual(await page.call('find'), { ok: false, reason: 'not-ready' })
  assert.deepEqual(page.log, [])
})

test('after a timeout the MutationObserver leaves when the request settles, so no observer leaks', async () => {
  const f = formPage('data-key')
  const settle = live(f.form)
  const page = boot([save({ l: 1 })], [f.form])
  const pending = page.call('save', { title: 'a' })
  await flush()
  assert.equal(f.form.watches.length, 1)
  mock.timers.tick(10_000)
  assert.deepEqual(await pending, { ok: false, reason: 'timeout' })
  settle('ready')
  await flush()
  assert.equal(f.form.watches.length, 0)
})

/** A list button that goes busy on a press, as `more` does. */
function paged() {
  const b = h('button', { id: 'more', 'data-t': 'more' })
  b.addEventListener('click', () => b.setAttribute('aria-busy', 'true'))
  return { b, page: boot([entry('more', 'c')], [b]) }
}

test('a click tool that goes busy answers once the button rests', async () => {
  const { b, page } = paged()
  const pending = page.call('more')
  await flush()
  assert.deepEqual(await page.call('more'), { ok: false, reason: 'busy' })
  b.removeAttribute('aria-busy')
  assert.deepEqual(await pending, {})
  assert.equal(b.watches.length, 0)
})

test('aria-busy="false" is not busy: the press is offered and runs', async () => {
  const b = h('button', { 'data-t': 'more', 'aria-busy': 'false' })
  const page = boot([entry('more', 'c')], [b])
  assert.deepEqual(await page.call('more'), {})
  assert.deepEqual(b.log, ['click button'])
})

test('a click tool still busy after 10 seconds is a timeout, and its observer leaves once it rests', async () => {
  const { b, page } = paged()
  const pending = page.call('more')
  await flush()
  mock.timers.tick(10_000)
  assert.deepEqual(await pending, { ok: false, reason: 'timeout' })
  b.removeAttribute('aria-busy')
  await flush()
  assert.equal(b.watches.length, 0)
})

test('an aria-disabled tool is not listed, and is again once it is not', async () => {
  const b = h('button', { 'data-t': 'b', 'aria-disabled': 'true' })
  const page = boot([entry('b', 'c')], [b])
  assert.equal(page.tools.length, 0)
  b.removeAttribute('aria-disabled')
  await flush()
  mock.timers.tick(99)
  assert.deepEqual(
    page.tools.map(t => t.name),
    ['b'],
  )
})

test('a toggle on the document lists a tool the debounce then finds shown', () => {
  const b = h('button', { 'data-t': 'b' })
  b.shown = false
  const page = boot([entry('b', 'c')], [b])
  b.shown = true
  page.fire('toggle')
  assert.equal(page.tools.length, 0, 'not before the debounce')
  mock.timers.tick(99)
  assert.deepEqual(
    page.tools.map(t => t.name),
    ['b'],
  )
})

test('an attribute written on an ancestor lists a tool the debounce then finds shown', async () => {
  const b = h('button', { 'data-t': 'b' })
  b.shown = false
  const panel = h('div', {}, b)
  const page = boot([entry('b', 'c')], [panel])
  b.shown = true
  panel.setAttribute('data-s-panel', 'on')
  await flush() // the observer's microtask
  mock.timers.tick(99)
  assert.deepEqual(
    page.tools.map(t => t.name),
    ['b'],
  )
})

test('a burst of 100 style writes costs one check and no new registration', async () => {
  const a = h('button', { 'data-t': 'a' })
  const page = boot([entry('a', 'c')], [a])
  const before = checks
  for (let i = 0; i < 100; i++) a.setAttribute('style', `left: ${i}px`)
  await flush() // the observer's microtask
  mock.timers.tick(99)
  assert.equal(page.tools.length, 1)
  assert.equal(page.signals.length, 1)
  assert.equal(page.signals[0]!.aborted, false)
  assert.ok(checks - before <= 1, `${checks - before} checks`)
})

test('a writer that never pauses cannot hold the check off', async () => {
  const b = h('button', { 'data-t': 'b' })
  b.shown = false
  const page = boot([entry('b', 'c')], [b])
  for (let t = 0; t < 1000; t += 16) {
    if (t >= 500) b.shown = true
    b.setAttribute('style', `left: ${t}px`)
    await flush()
    mock.timers.tick(16)
  }
  assert.deepEqual(
    page.tools.map(t => t.name),
    ['b'],
  )
})

test('malformed null or non-object entries in #culm-tools are ignored without breaking other tools', () => {
  const b = h('button', { 'data-t': 'ok' })
  const page = boot([null, 42, entry('ok', 'c')], [b])
  assert.deepEqual(
    page.tools.map(t => t.name),
    ['ok'],
  )
  page.resize()
  assert.deepEqual(
    page.tools.map(t => t.name),
    ['ok'],
  )
})

test('static form skips off-screen .s-trap honeypot controls even when checkVisibility is true', async () => {
  const trap = h('input', { name: 'website' })
  const real = h('input', { name: 'website' })
  const form = h(
    'form',
    { id: 'f', 'data-t': 'send' },
    h('label', { class: 's-trap' }, trap),
    real,
  )
  const spec = entry('send', 'f', {
    c: 's',
    i: input({ website: 'string' }, ['website']),
    p: { website: 'website' },
  })
  const page = boot([spec], [form])
  await page.call('send', { website: 'https://a.test' })
  assert.equal(trap.value, '')
  assert.equal(real.value, 'https://a.test')
  assert.deepEqual(page.log, ['requestSubmit f'])

  // A form with only the honeypot input refuses rather than filling the trap
  const onlyTrap = h('input', { name: 'website' })
  const trapOnlyForm = h(
    'form',
    { id: 'f2', 'data-t': 'send' },
    h('label', { class: 's-trap' }, onlyTrap),
  )
  const page2 = boot([spec], [trapOnlyForm])
  assert.deepEqual(
    await page2.call('send', { website: 'https://a.test' }),
    invalid('website'),
  )
  assert.equal(onlyTrap.value, '')
  assert.deepEqual(page2.log, [])
})

test('named controls clobbering HTMLFormElement methods and getters do not break registration, fill, submit or text read', async () => {
  const clobber = (form: FormEl) => {
    const decoy = h('input', { name: 'decoy' })
    for (const k of [
      'checkVisibility',
      'closest',
      'getAttribute',
      'querySelectorAll',
      'querySelector',
      'checkValidity',
      'requestSubmit',
      'tagName',
      'innerText',
    ])
      Object.defineProperty(form, k, { value: decoy, configurable: true })
  }
  const field = h('input', { 'data-key': 'title' })
  const submit = h('button', { type: 'submit' })
  const textNode = h('p')
  textNode.textContent = 'Saved ok'
  const form = new FormEl(
    'form',
    {
      id: 'clob',
      'data-t': 'save',
      'data-s-live': 'loading',
      'data-s-open': 'on',
    },
    [field, submit, textNode],
  )
  const btn = h('button', { 'data-t': 'peek' })
  form.kids.push(btn)
  btn.parent = form
  clobber(form)
  const settle = live(form)
  const page = boot(
    [
      save({
        l: 1,
        x: 'Leave this empty',
        i: input({ title: 'string' }, ['title']),
        p: { title: 'title' },
      }),
      save({
        n: 'confirm',
        w: 1,
        i: input({ title: 'string' }),
        p: { title: 'title' },
      }),
      entry('peek', 'c', { s: 'open' }),
    ],
    [form],
  )
  assert.deepEqual(
    page.tools.map(t => t.name),
    ['save', 'peek'],
  )
  // Live form with returns text: fills, validates, requestSubmits, settles and reads innerText via prototype
  const got = page.call('save', { title: 'Hello' })
  await flush()
  assert.equal(field.value, 'Hello')
  assert.deepEqual(page.log, ['requestSubmit clob'])
  settle('ready')
  assert.deepEqual(await got, {
    state: 'ready',
    text: 'Saved ok',
    truncated: false,
  })
  // Click tool inside a clobbered <form> state holder still reads data-s-*
  assert.deepEqual(await page.call('peek'), { state: 'on' })

  // Confirm form with clobbered querySelector still waits
  const confirmForm = new FormEl('form', { id: 'cf', 'data-t': 'confirm' }, [
    h('input', { name: 'title' }),
    h('button', { type: 'submit' }),
  ])
  clobber(confirmForm)
  const page2 = boot(
    [
      save({
        n: 'confirm',
        w: 1,
        i: input({ title: 'string' }),
        p: { title: 'title' },
      }),
    ],
    [confirmForm],
  )
  assert.deepEqual(await page2.call('confirm', { title: 'Hi' }), {
    pending: 'visitor',
  })
  assert.equal(confirmForm.kids[0]!.value, 'Hi')
})

/** A form with a tick box, a radio group of two and a text, `w` for one that waits. */
function choices(attr: 'name' | 'data-key', w?: 1, p = ['ok', 'room']) {
  const tick = h('input', { type: 'checkbox', [attr]: 'ok' })
  const radio = (value: string) => {
    const el = h('input', { type: 'radio', [attr]: 'room' })
    el.value = value
    return el
  }
  const rooms = [radio('bar'), radio('hall')]
  const form = h('form', { id: 'form', 'data-t': 'book' }, tick, ...rooms)
  const page = boot(
    [
      entry('book', 'f', {
        c: 's',
        i: {
          type: 'object',
          properties: {
            ok: { type: 'boolean', description: 'ok' },
            room: { type: 'string', description: 'r', enum: ['bar', 'hall'] },
          },
        },
        p: Object.fromEntries(p.map(k => [k, k])),
        ...(w && { w }),
        ...(attr === 'data-key' && { l: 1 }),
      }),
    ],
    [form],
  )
  return { tick, rooms, form, page }
}

test('a tick box and a radio are pressed as a visitor presses them, and only to change them', async () => {
  for (const attr of ['name', 'data-key'] as const) {
    const { tick, rooms, form, page } = choices(attr)
    if (attr === 'data-key') live(form)
    void page.call('book', { ok: true, room: 'hall' })
    await flush()
    assert.equal(tick.checked, true)
    assert.deepEqual(
      rooms.map(r => r.checked),
      [false, true],
    )
    // no value is written over what the control posts
    assert.equal(rooms[1]!.value, 'hall')
    assert.deepEqual(page.log, [
      'click input',
      'click input',
      'requestSubmit form',
    ])
  }
  const same = choices('name')
  same.tick.checked = true
  await same.page.call('book', { ok: true })
  assert.deepEqual(same.page.log, ['requestSubmit form'])
  await same.page.call('book', { ok: false })
  assert.equal(same.tick.checked, false)
})

test('invalid: a tick the page takes back, a required tick refused, and a choice that is not there, each by name', async () => {
  const stopped = choices('name')
  stopped.tick.addEventListener('click', e => e.preventDefault())
  assert.deepEqual(await stopped.page.call('book', { ok: true }), invalid('ok'))
  const must = choices('name')
  must.tick.valid = false
  assert.deepEqual(await must.page.call('book', { ok: false }), invalid('ok'))
  assert.deepEqual(
    await must.page.call('book', { room: 'roof' }),
    invalid('room'),
  )
  assert.deepEqual(await must.page.call('book', { ok: 'yes' }), invalid('ok'))
  for (const { page } of [stopped, must])
    assert.ok(!page.log.includes('requestSubmit form'))
})

test('invalid: a tick or a radio the visitor cannot see is not pressed', async () => {
  for (const w of [undefined, 1] as const)
    for (const [input, name] of [
      [{ ok: true }, 'ok'],
      [{ room: 'bar' }, 'room'],
    ] as const) {
      const { tick, rooms, page } = choices('data-key', w)
      for (const c of [tick, ...rooms]) c.shown = false
      assert.deepEqual(await page.call('book', input), invalid(name))
      assert.deepEqual(
        [tick, ...rooms].map(c => c.checked),
        [false, false, false],
      )
      assert.deepEqual(page.log, [])
    }
})

test('a refused call puts back every tick, radio and value it changed, and tells the page', async () => {
  const { tick, rooms, form, page } = choices('name')
  rooms[1]!.checked = true
  // only the form as a whole refuses, so every field has been filled
  form.valid = false
  const told: string[] = []
  tick.addEventListener('change', () => told.push(`ok ${tick.checked}`))
  assert.deepEqual(
    await page.call('book', { ok: true, room: 'bar' }),
    invalid(),
  )
  assert.deepEqual(
    [tick, ...rooms].map(c => c.checked),
    [false, false, true],
  )
  assert.deepEqual(told, ['ok false'])

  const f = formPage('name')
  f.field.value = 'mine'
  f.count.valid = false
  const page2 = boot([save()], [f.form])
  assert.deepEqual(
    await page2.call('save', { title: 'yours', count: 3 }),
    invalid('count'),
  )
  assert.equal(f.field.value, 'mine')
  assert.equal(f.count.value, '')
  assert.deepEqual(page2.log, [])
})

test('a form that waits leaves a required tick to the visitor', async () => {
  // it is no parameter: the build sees to that
  const { tick, form, page } = choices('name', 1, ['room'])
  tick.valid = false
  form.valid = false
  assert.deepEqual(await page.call('book', { room: 'bar' }), {
    pending: 'visitor',
  })
  assert.equal(tick.checked, false)
  assert.ok(!page.log.includes('requestSubmit form'))
})

test('busy: a call while a write is on its way fills nothing, and the first still gets its answer', async () => {
  const f = formPage('data-key')
  f.form.addEventListener('submit', () =>
    f.form.setAttribute('data-s-live', 'sending'),
  )
  const page = boot([save({ l: 1 })], [f.form])
  const first = page.call('save', { title: 'a' })
  await flush()
  const second = page.call('save', { title: 'b' })
  await flush()
  // one that is not refused would wait for an answer that never comes: end it, so that the test fails
  mock.timers.tick(9_999)
  f.form.setAttribute('data-s-live', 'ready')
  assert.deepEqual(await second, {
    ok: false,
    reason: 'busy',
  })
  assert.equal(f.field.value, 'a')
  assert.deepEqual(await first, { state: 'ready' })
  assert.deepEqual(page.log, ['requestSubmit form'])
})

test('a closed layer’s tool leaves the list when its transition is over, whatever event ends it or none', () => {
  const b = h('button', { 'data-t': 'b' })
  const page = boot([entry('b', 'c')], [b])
  page.fades.push({ transitionProperty: 'opacity' })
  page.fire('toggle')
  mock.timers.tick(99)
  assert.equal(page.signals[0]!.aborted, false)
  b.shown = false
  page.fades.length = 0
  mock.timers.tick(99)
  assert.equal(page.signals[0]!.aborted, true)
  assert.equal(page.tools.length, 1)
  // an animation that never ends is not waited for
  page.fades.push({ animationName: 'spin' })
  page.fire('toggle')
  mock.timers.tick(99)
  const seen = checks
  mock.timers.tick(990)
  assert.equal(checks, seen)
})

test('what a call leaves out and the field holds is named, unless the field starts with it', async () => {
  const text = (key: string, value: string) => {
    const el = h('input', { 'data-key': key })
    el.value = value
    return el
  }
  const tick = h('input', { type: 'checkbox', 'data-key': 'news' })
  const form = h(
    'form',
    { 'data-t': 'save' },
    text('note', 'a draft'),
    text('size', '5'),
    text('blank', ''),
    tick,
  )
  const settle = live(form)
  const i = input({
    note: 'string',
    size: 'number',
    blank: 'string',
    news: 'boolean',
  })
  ;(i.properties.size as any).default = 5
  ;(i.properties.news as any).default = false
  const p = { note: 'note', size: 'size', blank: 'blank', news: 'news' }
  const ask = async (w: object, given: object = {}) => {
    const got = boot([save({ l: 1, i, p, ...w })], [form]).call('save', given)
    settle('ready')
    return await got
  }
  assert.deepEqual(await ask({}), { state: 'ready', kept: ['note'] })
  tick.checked = true
  assert.deepEqual(await ask({ x: 'trap' }), {
    state: 'ready',
    kept: ['note', 'news'],
    text: '',
    truncated: false,
  })
  assert.deepEqual(await ask({ w: 1 }, { note: 'mine' }), {
    pending: 'visitor',
    kept: ['news'],
  })
})

test('every value for a question that is switched off is named at once, nothing is sent and all is put back', async () => {
  const field = (key: string) => h('input', { 'data-key': key })
  const [plan, hours, note] = [field('plan'), field('hours'), field('note')]
  plan.value = 'yes'
  hours.disabled = note.disabled = true
  // as the page does: the first question decides whether the others are asked
  plan.addEventListener(
    'input',
    () => (hours.disabled = note.disabled = plan.value !== 'part'),
  )
  const form = h('form', { 'data-t': 'save' }, plan, hours, note)
  const settle = live(form)
  const names = { plan: 'plan', hours: 'hours', note: 'note' }
  const page = boot(
    [
      save({
        l: 1,
        i: input({ plan: 'string', hours: 'string', note: 'string' }),
        p: names,
      }),
    ],
    [form],
  )
  assert.deepEqual(
    await page.call('save', { plan: 'no', hours: '3', note: 'x' }),
    invalid('hours,note'),
  )
  assert.deepEqual(
    [plan.value, hours.value, note.value, page.log],
    ['yes', '', '', []],
  )
  // left out, a question that is not asked is no fault
  const alone = page.call('save', { plan: 'no' })
  settle('ready')
  assert.deepEqual(await alone, { state: 'ready' })
  const both = page.call('save', { plan: 'part', hours: '3' })
  settle('ready')
  assert.deepEqual(await both, { state: 'ready' })
  assert.equal(hours.value, '3')
})

test('a second call while the first is still filling the form is busy, and mixes nothing into it', async () => {
  const field = (key: string) => h('input', { 'data-key': key })
  const [who, note] = [field('who'), field('note')]
  const form = h('form', { 'data-t': 'save' }, who, note)
  const settle = live(form)
  const page = boot(
    [
      save({
        l: 1,
        i: input({ who: 'string', note: 'string' }),
        p: { who: 'who', note: 'note' },
      }),
    ],
    [form],
  )
  const first = page.call('save', { who: 'A', note: 'of A' })
  const second = page.call('save', { who: 'B' })
  settle('ready')
  assert.deepEqual(await second, { ok: false, reason: 'busy' })
  assert.deepEqual(await first, { state: 'ready' })
  assert.deepEqual([who.value, note.value], ['A', 'of A'])
  // a refused call leaves the form free for the next one
  who.valid = false
  assert.deepEqual(await page.call('save', { who: 'C' }), invalid('who'))
  who.valid = true
  const next = page.call('save', { who: 'D', note: 'of D' })
  settle('ready')
  assert.deepEqual(await next, { state: 'ready' })
})

test('an act is asked for by the name the island knows', async () => {
  const quiz = h('div', { 'data-t': 'read_quiz' })
  const heard: unknown[] = []
  quiz.addEventListener('culm-act', e => {
    e.preventDefault()
    const { name, input, reply } = (e as CustomEvent).detail
    heard.push(name, input)
    reply('ok')
  })
  const page = boot([entry('read_quiz', 'a', { a: { name: 'read' } })], [quiz])
  assert.equal(await page.call('read_quiz'), 'ok')
  assert.deepEqual(heard, ['read', {}])
})

test('a page changed in place: the tools of the page left behind are off the list before the new ones are on it', async () => {
  const old = h('button', { 'data-t': 'old both' })
  const page = boot([entry('old', 'c'), entry('both', 'c')], [old])
  const [signal] = page.signals
  const table = page.root.querySelector('[id="culm-tools"]')!
  // the change takes the old content and its table out
  page.root.kids = page.root.kids.filter(k => k !== old)
  const fresh = h('button', { 'data-t': 'fresh both' })
  fresh.log = page.log
  page.root.kids.unshift(fresh)
  fresh.parent = page.root
  table.textContent = JSON.stringify([
    entry('fresh', 'c'),
    { ...entry('both', 'c'), d: 'Now another.' },
  ])
  const before = page.tools.length
  signal!.addEventListener('abort', () =>
    assert.equal(page.tools.length, before),
  )
  page.fire('culm:nav')
  // at once, with no timer
  assert.equal(signal!.aborted, true)
  assert.deepEqual(
    page.tools.slice(before).map(t => [t.name, t.description]),
    [
      ['fresh', 'Does fresh.'],
      ['both', 'Now another.'],
    ],
  )
  // to a page with no table
  page.root.kids = page.root.kids.filter(k => k !== table)
  page.fire('culm:nav')
  assert.ok(page.signals.every(s => s.aborted))
  assert.equal(page.tools.length, before + 2)
})

test('the second script wraps each call, and an entry that waits for it is passed over', async () => {
  const b = h('button', { 'data-t': 'go later' })
  const seen: unknown[] = []
  const page = boot(
    [entry('go', 'c'), { m: entry('later', 'c') }],
    [b],
    undefined,
    {
      _culmTool:
        (e: { n: string }, run: (i: unknown) => unknown) =>
        async (i: unknown) => {
          seen.push(e.n)
          return [await run(i)]
        },
    },
  )
  assert.deepEqual(
    page.tools.map(t => t.name),
    ['go'],
  )
  assert.deepEqual(await page.call('go'), [{}])
  assert.deepEqual(seen, ['go'])
})

test('without the API the second script does nothing, so neither does the one of a surface', () => {
  const window = {}
  // any other use of the document or the window throws
  hostMore({} as any, window as any)
  assert.deepEqual(window, {})
})

test('a description is told with no hidden character, and 9,000 at most', () => {
  const said =
    'one\ntwo\u202e three\u{e0041} \u0645\u06cc\u200c\u0634\u0648\u062f'
  const page = boot(
    [
      {
        ...entry('go', 'c'),
        d: said,
        i: {
          type: 'object',
          properties: {
            row: { type: 'string', enum: ['a\nb'], description: said },
            // a parameter may have this name
            description: { type: 'string', description: 'x'.repeat(9999) },
          },
        },
      },
    ],
    [h('button', { 'data-t': 'go' })],
  )
  const [tool] = page.tools
  const clean = 'one two  three  \u0645\u06cc\u200c\u0634\u0648\u062f'
  assert.equal(tool!.description, clean)
  assert.deepEqual(tool!.inputSchema, {
    type: 'object',
    properties: {
      row: { type: 'string', enum: ['a\nb'], description: clean },
      description: { type: 'string', description: 'x'.repeat(9000) },
    },
  })
})

test('a button that is switched off is no tool', async () => {
  const b = h('button', { 'data-t': 'go' })
  const page = boot([entry('go', 'c')], [b])
  b.disabled = true
  assert.deepEqual(await page.call('go'), { ok: false, reason: 'not-ready' })
  assert.deepEqual(page.log, [])
  assert.deepEqual(boot([entry('go', 'c')], [b]).tools, [])
})

test('an act of the moment whose choices are no list, or whose input is one, is left out', () => {
  const acts = [false, 0, '', 1, 'ab', {}].map((of, n) => ({
    name: `odd${n}`,
    description: 'D',
    input: { properties: { n: { type: 'string', enum: of } } },
  }))
  const listed = { name: 'listed', description: 'D', input: [{}] }
  const page = boot(
    [{ m: entry('quiz', 'm', { a: { name: 'panel' } }) }, save({ w: 1 })],
    [
      h('div', {
        'data-tm': 'quiz',
        'data-acts': JSON.stringify([
          ...acts,
          listed,
          { name: 'ok', description: 'D' },
        ]),
      }),
    ],
  )
  assert.deepEqual(
    page.tools.map(t => t.name),
    ['quiz.ok'],
  )
})

test('of two submit buttons the one in sight counts: a field the visitor cannot see beside it is refused', async () => {
  const f = formPage('name')
  const shown = h('button', { type: 'submit' })
  f.form.kids.push(shown)
  shown.parent = f.form
  f.submit.shown = f.count.shown = false
  const page = boot([save({ w: 1 })], [f.form])
  assert.deepEqual(
    await page.call('save', { title: 'Hello', count: 3 }),
    invalid('count'),
  )
})

test('a refused call on a form that waits leaves its unseen words held at once', async () => {
  const f = formPage('name')
  f.submit.shown = f.count.shown = false
  const page = boot([save({ w: 1 })], [f.form])
  await page.call('save', { title: 'Hello', count: 3 })
  const held = f.form as El & { _X?: unknown }
  assert.equal(held._X, 'count')
  // the next words are laid out but not to be seen
  f.field.clear = true
  const got = page.call('save', { title: 'x' }).then(r => [r, held._X])
  for (let n = 0; n < 12; n++) {
    await flush()
    mock.timers.tick(99)
  }
  assert.deepEqual(await got, [invalid('title'), 'count'])
})

test('a form that is emptied while its words are checked is the visitor’s again', async () => {
  const f = formPage('data-key')
  f.field.clear = true
  const page = boot(
    [save({ w: 1, o: 1, l: 1 }), entry('next', 'c')],
    [f.form, h('button', { 'data-t': 'next' })],
  )
  const got = page.call('save', { title: 'Hello' })
  await flush()
  page.reset(f.form)
  f.field.value = 'mine'
  for (let n = 0; n < 12; n++) {
    mock.timers.tick(99)
    await flush()
  }
  // nothing waits for the visitor, so the answer does not say so
  assert.deepEqual(await got, { ok: false, reason: 'not-ready' })
  assert.equal(f.field.value, 'mine')
  assert.deepEqual(await page.call('next'), {})
  // and nothing is left on the form
  assert.equal(f.form.watches.length, 0)
  assert.equal(
    (f.form as El & { autocomplete?: string }).autocomplete,
    undefined,
  )
})

test('a form that is emptied while a second call’s words are checked ends the call that was open for it', async () => {
  const f = formPage('data-key')
  const page = boot([save({ w: 1, o: 1, l: 1 })], [f.form])
  const open = page.call('save', { title: 'Hello' })
  await flush()
  f.field.clear = true
  const second = page.call('save', { title: 'Again' })
  await flush()
  page.reset(f.form)
  for (let n = 0; n < 12; n++) {
    mock.timers.tick(99)
    await flush()
  }
  assert.deepEqual(await open, { pending: 'visitor' })
  assert.deepEqual(await second, { ok: false, reason: 'not-ready' })
})

test('a refused call takes its own questions back at once, before any press of the visitor’s', async () => {
  const button = h('button', { 'data-tf': 'find' })
  const list = Object.assign(h('div', { 'data-t': 'find' }), {
    _c: { send: { page: { text: 1 } } } as { send: object },
  })
  const page = boot(
    [
      save({ w: 1 }),
      {
        m: entry('find', 't', {
          c: 'r',
          l: 1,
          i: input({ near: 'string' }),
          q: { near: { type: 'text' } },
        }),
      },
    ],
    [button, list],
  )
  button.shown = false
  assert.deepEqual(await page.call('find', { near: 'Oslo' }), {
    ok: false,
    reason: 'not-ready',
  })
  // no timer has run
  assert.deepEqual(list._c.send, { page: { text: 1 } })
})

test('a choice and a starting value are told as they are: they are compared and sent, never cleaned', async () => {
  const f = formPage('data-key')
  const key = 'می\u200cروم\u200f\n'
  const page = boot(
    [
      save({
        l: 1,
        i: {
          type: 'object',
          properties: {
            title: { type: 'string', enum: [key], default: key },
          },
        },
      }),
    ],
    [f.form],
  )
  const { title } = (page.tools[0].inputSchema as any).properties
  assert.deepEqual([title.enum, title.default], [[key], key])
})

test('a call while the visitor’s press is on its way is busy, also where the form only asks; once answered, the next press is the visitor’s own', async () => {
  const f = formPage('data-key')
  const page = boot(
    [save({ w: 1, o: 1, l: 1 }), entry('next', 'c')],
    [f.form, h('button', { 'data-t': 'next' })],
  )
  const state = async (v: string) => {
    f.form.setAttribute('data-s-live', v)
    await flush()
  }
  const press = async () => {
    page.submit(f.form)
    await state('loading')
  }
  const first = page.call('save', { title: 'Hello' })
  await flush()
  await press()
  assert.deepEqual(await page.call('save', { title: 'x' }), {
    ok: false,
    reason: 'busy',
  })
  assert.equal(f.field.value, 'Hello')
  await state('error')
  assert.deepEqual(await first, { state: 'error' })
  // an error leaves it waiting, and free for its own tool
  const second = page.again('save', { title: 'Again' })
  for (let n = 0; n < 14; n++) await flush()
  await press()
  await state('ready')
  assert.deepEqual(await second, { state: 'ready' })
  assert.deepEqual(await page.call('next'), {})
  await press()
  await state('error')
  assert.deepEqual(await page.call('next'), {})
})

test('a form the visitor put away with every word seen gives its place to another; one with unseen words does not', async () => {
  const start = () => {
    const f = formPage('data-key')
    const note = h('input', { name: 'note' })
    const page = boot(
      [
        save({ w: 1, o: 1, l: 1 }),
        entry('ask', 'f', {
          w: 1,
          i: input({ note: 'string' }),
          p: { note: 'note' },
        }),
        entry('next', 'c'),
      ],
      [
        f.form,
        h('form', { 'data-t': 'ask' }, note),
        h('button', { 'data-t': 'next' }),
      ],
    )
    return { f, note, page }
  }
  let { f, note, page } = start()
  const open = page.call('save', { title: 'Hello' })
  await flush()
  const busy = (tool: string) => ({ ok: false, reason: 'busy', tool })
  assert.deepEqual(await page.call('ask', { note: 'x' }), busy('save'))
  f.form.shown = false
  // refused, it takes nobody's place
  note.clear = true
  assert.deepEqual(await page.again('ask', { note: 'x' }), invalid('note'))
  f.form.shown = true
  assert.deepEqual(await page.call('next'), busy('save'))
  f.form.shown = note.clear = false
  assert.deepEqual(await page.call('ask', { note: 'x' }), {
    pending: 'visitor',
  })
  // the call that was open for the first is over: nobody waits for it
  assert.deepEqual(await open, { pending: 'visitor' })
  assert.deepEqual(await page.call('next'), busy('ask'))

  ;({ f, note, page } = start())
  f.submit.shown = f.count.shown = false
  void page.call('save', { title: 'Hello', count: 3 })
  await flush()
  f.form.shown = false
  assert.deepEqual(await page.call('ask', { note: 'x' }), busy('save'))
})
