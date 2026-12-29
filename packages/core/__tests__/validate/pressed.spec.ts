// `pressed` on a button: where it is taken, what is written, and how a row, a state and a site value decide it.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compilePage, validateSite, type Node } from '../../src/index.ts'
import { API_VERSION, createRegistry } from '../../src/registry/index.ts'
import { node, siteWith } from '../kit.ts'

const reg = createRegistry()
reg.use({
  name: 'dishes',
  version: 1,
  api: [API_VERSION],
  runs: ['build'],
  trust: 'declarative',
  blocks: [],
  sources: [
    {
      name: 'dishes',
      fields: { id: 'text', got: 'boolean' },
      key: 'id',
      sample: [],
    },
  ],
})
const b = (id: string, props: object = {}, more: object = {}): Node =>
  ({
    ...node(id, 'button'),
    props: { label: id, pressed: false, ...props },
    ...more,
  }) as Node
const click = (...does: object[]) => ({
  on: does.map(d => ({ on: 'click', do: d })),
})
const status = { name: 'status', type: 'text', initial: 'all', keep: 'view' }
const values = { values: [status] } as object
const said = (nodes: Node[]) =>
  validateSite(siteWith(nodes, values), reg).map(p => [p.path, p.message])
const page = (nodes: Node[]) => {
  assert.deepEqual(said(nodes), [])
  const r = compilePage(siteWith(nodes, values), 'home', {
    registry: reg,
    mode: 'live',
    data: {
      rows: {
        dishes: [
          { id: 'egg', got: true },
          { id: 'oil', got: false },
          { id: 'fig' },
        ],
      },
    },
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r
}
const pressed = (nodes: Node[]) =>
  [...page(nodes).html.matchAll(/<button\b[^>]*>/g)].map(
    m => /aria-pressed="(\w+)"/.exec(m[0])?.[1],
  )
const held = (initial: string, ...children: Node[]): Node => ({
  ...node('h', 'column', children),
  state: [{ name: 'ack', values: 'on-off', initial }],
})
const row = (bind: object): Node => ({
  ...node('l', 'list', [
    node('box', 'box', [b('got', {}, { bind: { pressed: bind } })]),
  ]),
  repeat: { source: 'dishes' },
})

test('pressed is a switch: true and false are written, and with none the button is as before', () => {
  assert.deepEqual(
    pressed([
      b('a', { pressed: true }),
      b('c'),
      { ...node('d', 'button'), props: { label: 'd' } },
    ]),
    ['true', 'false', undefined],
  )
  assert.deepEqual(
    said([b('a', { pressed: 'yes' })]).map(x => x[0]),
    ['props.pressed'],
  )
})

test('pressed is refused on a button that says something else of itself', () => {
  const at = (...nodes: Node[]) =>
    said(nodes).filter(x => /remove pressed/.test(x[1]!))
  const link = { url: 'https://a.example' }
  assert.match(at(b('a', { link }))[0]![1]!, /^A link/)
  const pop: Node = {
    ...node('pop', 'box', [node('in', 'divider')]),
    props: { layer: 'popover-auto' },
  }
  assert.match(
    at(b('a', { command: 'toggle-popover', opens: 'pop' }), pop)[0]![1]!,
    /^A button that opens/,
  )
  assert.match(at(b('a', {}, click({ scheme: 'dark' })))[0]![1]!, /^A filter/)
  assert.match(
    at(
      b('a', {}, click({ filter: 'l' })),
      row({ from: 'item', field: 'got' }),
    )[0]![1]!,
    /^A filter/,
  )
  const sorts = (d: object) =>
    at(
      b('a', {}, click({ sort: 'l', field: 'got', ...d } as never)),
      row({ from: 'item', field: 'got' }),
    )
  assert.match(sorts({ dir: 'asc' })[0]![1]!, /^A sort button with a dir/)
  assert.deepEqual(sorts({}), [])
  const tab = (to: string) => b(to, { tabs: 'tab' }, click({ set: 'tab', to }))
  const panel = (is: string): Node =>
    ({
      ...node(`${is}p`, 'box', [node(`${is}d`, 'divider')]),
      props: { tabs: 'panel' },
      style: {
        base: { hidden: true },
        when: [{ state: 'tab', is, decl: { hidden: false } }],
      },
    }) as Node
  const tabs = at({
    ...node('t', 'column', [
      { ...node('tl', 'row', [tab('x'), tab('y')]), props: { tabs: 'list' } },
      panel('x'),
      panel('y'),
    ]),
    state: [{ name: 'tab', values: ['x', 'y'], initial: 'x' }],
  } as Node)
  assert.match(tabs[0]![1]!, /^A tab/)
  assert.equal(at(b('a', { link }))[0]![0], 'props.pressed')
  assert.deepEqual(at(b('a', {}, click({ set: 'ack', to: 'on' }))), [])
})

test('a button with a broken trigger is a problem, not a throw', () => {
  for (const on of [[null], [{ on: 'click' }], 'x', {}])
    assert.ok(said([b('a', {}, { on })]).length, JSON.stringify(on))
})

test('a row decides it from a field that is true or false, and any other field is refused', () => {
  assert.deepEqual(pressed([row({ from: 'item', field: 'got' })]), [
    'true',
    'false',
    'false',
  ])
  assert.deepEqual(
    said([row({ from: 'item', field: 'id' })]).map(x => x[0]),
    ['bind.pressed'],
  )
})

test('a live row takes pressed from its data, and none that follows a site value: its copy is not wired', () => {
  const doc = (l: Node) =>
    siteWith(
      [
        {
          ...l,
          live: { source: 'items', load: 'view', rows: 'rows' },
        } as Node,
      ],
      {
        ...values,
        backends: [{ name: 'api', url: 'https://api.example.com' }],
        liveSources: [{ name: 'items', backend: 'api', path: '/items' }],
      } as object,
    )
  const at = (l: Node) => validateSite(doc(l), reg).map(p => [p.path, p.code])
  assert.deepEqual(at(row({ from: 'item', field: 'got' })), [])
  const sets = b('late', {}, click({ value: 'status', to: 'late' }))
  assert.deepEqual(
    at({
      ...node('l', 'list', [node('box', 'box', [sets])]),
      repeat: { source: 'dishes' },
    }),
    [['props.pressed', 'UNSUPPORTED_CAPABILITY']],
  )
})

test('the page starts at what the state or the site value is, whatever pressed says', () => {
  const toggle = click({ toggle: 'ack' })
  assert.deepEqual(pressed([held('on', b('a', {}, toggle))]), ['true'])
  assert.deepEqual(pressed([held('off', b('a', { pressed: true }, toggle))]), [
    'false',
  ])
  assert.deepEqual(
    pressed([held('on', b('a', {}, click({ set: 'ack', to: 'off' })))]),
    ['false'],
  )
  const to = (id: string, v: string) =>
    b(id, {}, click({ value: 'status', to: v }))
  const r = page([to('all', 'all'), to('late', 'a: b')])
  assert.deepEqual(pressed([to('all', 'all'), to('late', 'a: b')]), [
    'true',
    'false',
  ])
  assert.match(r.html, /data-s-on="click:value:status:a%3A%20b"/)
  assert.ok(r.stats.scriptBytes.states)
})

test('a page and a footer button start at what a state of the header is', () => {
  const b2 = (id: string, to: object, pressed = false) =>
    b(id, { pressed }, click(to))
  const three = (p: string) => [
    b2(`${p}a`, { toggle: 'ack' }),
    b2(`${p}b`, { set: 'ack', to: 'on' }),
    b2(`${p}c`, { set: 'ack', to: 'off' }, true),
  ]
  const doc = siteWith(three('p'), values)
  doc.header = {
    ...doc.header,
    children: [node('hx', 'divider')],
    state: [{ name: 'ack', values: 'on-off', initial: 'on' }],
  }
  doc.footer = { ...doc.footer, children: three('f') }
  assert.deepEqual(validateSite(doc, reg), [])
  const r = compilePage(doc, 'home', { registry: reg, mode: 'live' })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  assert.deepEqual(
    [...r.html.matchAll(/aria-pressed="(\w+)"/g)].map(m => m[1]),
    ['true', 'true', 'false', 'true', 'true', 'false'],
  )
})

test('a row cannot decide what a click decides, and current and pressed are not said together', () => {
  const at = (...does: object[]) => {
    const l = row({ from: 'item', field: 'got' })
    Object.assign(l.children![0]!.children![0]!, click(...does))
    return said([
      {
        ...node('h', 'column', [l]),
        state: [{ name: 'ack', values: 'on-off', initial: 'off' }],
      },
    ]).map(x => x[0])
  }
  for (const d of [
    { toggle: 'ack' },
    { set: 'ack', to: 'on' },
    { value: 'status', to: 'late' },
  ])
    assert.deepEqual(at(d), ['bind.pressed'], JSON.stringify(d))
  assert.deepEqual(at({ goTo: { url: 'https://a.example' } }), [])
  assert.deepEqual(
    said([b('a', { current: true })]).map(x => x[0]),
    ['props.pressed'],
  )
})

test('the current layer dresses a pressed button', () => {
  const css = page([
    b('a', {}, { style: { base: {}, current: { bg: '#112233' } } }),
  ]).css
  assert.match(css, /\[aria-pressed="true"\]\)\{background[^}]*#112233/)
})
