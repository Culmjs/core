/* eslint-disable @typescript-eslint/no-explicit-any -- a stand-in document and untyped results */
// The tool script against a small stand-in document. Events are Node's own `Event`, `CustomEvent` and `EventTarget`.
import test, { afterEach, beforeEach, mock } from 'node:test'
import assert from 'node:assert/strict'
import { hostAgent } from '../src/agentHost.ts'

type Watch = { o: Observer; filter?: string[] }

let checks = 0

class El extends EventTarget {
  tag: string
  attrs: Record<string, string>
  kids: El[]
  parent: El | null = null
  shown = true
  valid = true
  held = ''
  textContent = ''
  watches: Watch[] = []
  /** What was done to the element, shared by the whole document. */
  log: string[] = []
  focused = false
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
  set value(v: string) {
    if (this.tag === 'textarea') this.held = v.replace(/\r\n?/g, '\n')
    else {
      const line = v.replace(/[\r\n]/g, '')
      this.held = this.type === 'email' ? line.trim() : line
    }
  }
  /** Not enforced on a script's write, as in the browser. */
  get maxLength() {
    return Number(this.attrs.maxlength ?? -1)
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
  removeAttribute(n: string) {
    delete this.attrs[n]
    for (const w of this.watches)
      if (!w.filter || w.filter.includes(n)) w.o.queue()
    for (let a = this.parent; a; a = a.parent)
      for (const w of a.watches) if (!w.filter) w.o.queue()
  }
  matches(sel: string) {
    if (sel[0] === '.')
      return (this.attrs.class ?? '').split(' ').includes(sel.slice(1))
    if (!sel.startsWith('[')) return this.tag === sel
    const m = /^\[([\w-]+)(?:(~?=)("?)([^"\]]*)\3)?\]$/.exec(sel)
    if (!m) throw Error(`stand-in: selector ${sel}`)
    const [, name, op, , want] = m
    const have = Object.hasOwn(this.attrs, name!) ? this.attrs[name!]! : null
    if (have === null) return false
    return !op || (op === '=' ? have === want : have.split(' ').includes(want!))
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
  checkVisibility() {
    checks++
    return this.shown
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
    this.did('click')
    this.dispatchEvent(new Event('click'))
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
;(globalThis as any).MutationObserver = Observer

beforeEach(() => mock.timers.enable({ apis: ['setTimeout'] }))
afterEach(() => mock.timers.reset())

const h = (tag: string, attrs: Record<string, string> = {}, ...kids: El[]) =>
  new El(tag, attrs, kids)

const entry = (n: string, k: string, extra: Record<string, unknown> = {}) => ({
  n,
  d: `Does ${n}.`,
  i: { type: 'object', properties: {} },
  c: 'p',
  k,
  ...extra,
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

function boot(
  table: unknown,
  elements: El[],
  mc?: unknown,
  winExtra?: Record<string, unknown>,
) {
  const tools: Tool[] = []
  const signals: AbortSignal[] = []
  const log: string[] = []
  const root = h('body', {}, ...elements)
  if (table !== undefined) {
    const el = h('script', { id: 'culm-tools' })
    el.textContent = typeof table === 'string' ? table : JSON.stringify(table)
    el.parent = root
    root.kids.push(el)
  }
  const all = (e: El): El[] => [e, ...e.kids.flatMap(all)]
  for (const e of all(root)) e.log = log
  const doc = new EventTarget()
  const d = {
    documentElement: root,
    addEventListener: doc.addEventListener.bind(doc),
    querySelector: (s: string) => root.querySelector(s),
    querySelectorAll: (s: string) => root.querySelectorAll(s),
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
  const w = Object.assign(new EventTarget(), winExtra)
  hostAgent(d as any, w as any)
  return {
    tools,
    signals,
    log,
    call: (name: string, input: unknown = {}) =>
      tools.findLast(t => t.name === name)!.execute(input),
    // the debounce runs after a resize
    resize: () => (w.dispatchEvent(new Event('resize')), mock.timers.tick(99)),
    toggle: () => doc.dispatchEvent(new Event('toggle')),
  }
}

const flush = () => new Promise(r => setImmediate(r))

/** What the live script does in the gesture: `loading`, synchronously. The test writes the outcome. */
function live(node: El, on: El = node, event = 'submit') {
  on.addEventListener(event, () => node.setAttribute('data-s-live', 'loading'))
  return (state: string) => node.setAttribute('data-s-live', state)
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
      {
        readOnlyHint: true,
        consequentialHint: false,
        untrustedContentHint: false,
      },
      {
        readOnlyHint: false,
        consequentialHint: true,
        untrustedContentHint: false,
      },
      {
        readOnlyHint: false,
        consequentialHint: false,
        untrustedContentHint: false,
      },
      {
        readOnlyHint: false,
        consequentialHint: false,
        untrustedContentHint: true,
      },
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
  const hidden = h('input', { type: 'hidden', [attr]: key })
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

test('a confirm form: fields set, the submit button focused, nothing sent', async () => {
  const f = formPage('name')
  const page = boot([save({ w: 1 })], [f.form])
  assert.deepEqual(await page.call('save', { title: 'Hello' }), {
    pending: 'visitor',
  })
  assert.equal(f.field.value, 'Hello')
  assert.equal(f.submit.focused, true)
  assert.deepEqual(page.log, [])
})

test('a confirm form that fails its validity check is invalid: not focused, nothing sent', async () => {
  const f = formPage('name')
  f.form.valid = false
  const page = boot([save({ w: 1 })], [f.form])
  assert.deepEqual(await page.call('save', { title: 'Hello' }), {
    ok: false,
    reason: 'invalid',
  })
  assert.equal(f.field.value, 'Hello')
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
  const got = await page.call('sort', { by: 'name' })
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
  const invalid = { ok: false, reason: 'invalid' }
  const f = formPage('name')
  const page = boot([save()], [f.form])
  for (const bad of [
    { title: 5 },
    {},
    { count: 1 },
    { title: 'a', x: 'b' },
    { title: 'a', constructor: 'b' },
    JSON.parse('{"title":"a","__proto__":"b"}'),
    null,
    'title',
  ])
    assert.deepEqual(await page.call('save', bad), invalid, JSON.stringify(bad))
  assert.equal(f.field.value, '')
  f.form.valid = false
  assert.deepEqual(await page.call('save', { title: 'a' }), invalid)
  assert.deepEqual(page.log, [])

  // a required name that every object inherits is still missing
  const odd = boot(
    [save({ i: input({ constructor: 'string' }, ['constructor']), p: {} })],
    [h('form', { 'data-t': 'save' })],
  )
  assert.deepEqual(await odd.call('save', {}), invalid)
  assert.deepEqual(odd.log, [])

  for (const w of [undefined, 1]) {
    const bare = h('form', { 'data-t': 'save' })
    const none = boot([save({ w })], [bare])
    assert.deepEqual(await none.call('save', { title: 'a' }), invalid)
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
  const { page, settle } = trigger(node, fire, [node, fire], false, { x: 1 })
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
  assert.deepEqual(result, { state: 'ready', text: 'Open: 3 cabins' })
  assert.deepEqual(page.tools[0]!.annotations, {
    readOnlyHint: true,
    consequentialHint: false,
    untrustedContentHint: true,
  })
})

test('returns text: at most 4,000 code units, and none from a node that is not visible', async () => {
  const long = h('div', { 'data-t': 'find' })
  long.textContent = 'a'.repeat(5000)
  assert.equal((await returned(long)).result.text, 'a'.repeat(4000))

  // a trigger-loaded tool is listed by its firing element, so the node may be hidden
  const hidden = h('div', { 'data-t': 'find' })
  hidden.textContent = 'SECRET'
  hidden.shown = false
  assert.deepEqual((await returned(hidden)).result, {
    state: 'ready',
    text: '',
  })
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

test('a second call in flight: the first is a timeout at once, the second gets the state', async () => {
  const f = formPage('data-key')
  const settle = live(f.form)
  const page = boot([save({ l: 1 })], [f.form])
  const done: unknown[] = []
  page.call('save', { title: 'a' }).then(v => done.push(v))
  await flush()
  const second = page.call('save', { title: 'b' })
  await flush()
  // no tick: not the 10 second timer
  assert.deepEqual(done, [{ ok: false, reason: 'timeout' }])
  settle('ready')
  assert.deepEqual(await second, { state: 'ready' })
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
  const invalid = { ok: false, reason: 'invalid' }
  for (const [attrs, title] of [
    [{}, 'a\nb'],
    [{ type: 'email' }, ' a@b.c '],
    [{ maxlength: '3' }, 'abcd'],
    [{ maxlength: '0' }, 'a'],
  ] as const)
    for (const w of [undefined, 1]) {
      const field = h('input', { name: 'title', ...attrs })
      const submit = h('button', { type: 'submit' })
      const form = h('form', { 'data-t': 'save' }, field, submit)
      const page = boot([save({ w })], [form])
      assert.deepEqual(await page.call('save', { title }), invalid, title)
      assert.deepEqual(page.log, [])
      assert.equal(submit.focused, false)
    }
  const field = h('input', { name: 'title', maxlength: '3' })
  const page = boot([save()], [h('form', { 'data-t': 'save' }, field)])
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
  assert.deepEqual(await page.call('save', { title: 'a', count: 1 }), {
    ok: false,
    reason: 'invalid',
  })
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
  const invalid = { ok: false, reason: 'invalid' }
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
  for (const bad of [
    [],
    ['x'],
    { title: 'a', count: Number.NaN },
    { title: 'a', count: Number.POSITIVE_INFINITY },
    { title: 'a', count: Number.NEGATIVE_INFINITY },
    Object.create({ title: 'spoofed' }),
  ])
    assert.deepEqual(await page.call('save', bad), invalid)
  assert.deepEqual(await page.call('act', []), invalid)
  assert.deepEqual(await page.call('act', { n: Number.NaN }), invalid)
  assert.deepEqual(
    await page.call('act', { n: Number.POSITIVE_INFINITY }),
    invalid,
  )
  assert.deepEqual(await page.call('bare', {}), {})
  assert.deepEqual(await page.call('bare', { extra: 1 }), invalid)
  assert.deepEqual(page.log, ['click button'])
})

test('invalid: an act input outside its enum or bounds never reaches the island', async () => {
  const invalid = { ok: false, reason: 'invalid' }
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
    assert.deepEqual(await page.call('pick', bad), invalid)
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

test('timeout disconnects the MutationObserver so no observer leaks', async () => {
  const f = formPage('data-key')
  live(f.form)
  const page = boot([save({ l: 1 })], [f.form])
  const pending = page.call('save', { title: 'a' })
  await flush()
  assert.equal(f.form.watches.length, 1)
  mock.timers.tick(10_000)
  assert.deepEqual(await pending, { ok: false, reason: 'timeout' })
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

test('a click tool still busy after 2 seconds is a timeout, and its observer leaves', async () => {
  const { b, page } = paged()
  const pending = page.call('more')
  await flush()
  mock.timers.tick(2000)
  assert.deepEqual(await pending, { ok: false, reason: 'timeout' })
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
  page.toggle()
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
  assert.deepEqual(await page2.call('send', { website: 'https://a.test' }), {
    ok: false,
    reason: 'invalid',
  })
  assert.equal(onlyTrap.value, '')
  assert.deepEqual(page2.log, [])
})

test('named controls clobbering HTMLFormElement methods and getters do not break registration, fill, submit or text read', async () => {
  class FormEl extends El {}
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
        x: 1,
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
    undefined,
    { HTMLFormElement: FormEl },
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
  assert.deepEqual(await got, { state: 'ready', text: 'Saved ok' })
  // Click tool inside a clobbered <form> state holder still reads data-s-*
  assert.deepEqual(await page.call('peek'), { state: 'on' })

  // Confirm form with clobbered querySelector still focuses submit button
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
    undefined,
    { HTMLFormElement: FormEl },
  )
  assert.deepEqual(await page2.call('confirm', { title: 'Hi' }), {
    pending: 'visitor',
  })
  assert.equal(confirmForm.kids[1]!.focused, true)
})

test('click tool clears its 2s timeout when end() resolves synchronously or asynchronously', async () => {
  const realSet = globalThis.setTimeout
  const realClear = globalThis.clearTimeout
  const active = new Set<unknown>()
  ;(globalThis as any).setTimeout = (fn: any, ms: number) => {
    const id = realSet(fn, ms)
    if (ms === 2000) active.add(id)
    return id
  }
  ;(globalThis as any).clearTimeout = (id: unknown) => {
    active.delete(id)
    return realClear(id as any)
  }
  try {
    const plain = h('button', { 'data-t': 'plain' })
    const busyBtn = h('button', { 'data-t': 'more' })
    busyBtn.addEventListener('click', () =>
      busyBtn.setAttribute('aria-busy', 'true'),
    )
    const page = boot(
      [entry('plain', 'c'), entry('more', 'c')],
      [plain, busyBtn],
    )
    assert.deepEqual(await page.call('plain'), {})
    assert.equal(active.size, 0, 'sync click tool must not leak 2s timer')

    const pending = page.call('more')
    await flush()
    busyBtn.removeAttribute('aria-busy')
    assert.deepEqual(await pending, {})
    assert.equal(active.size, 0, 'async busy click tool must clear 2s timer')
  } finally {
    globalThis.setTimeout = realSet
    globalThis.clearTimeout = realClear
  }
})
