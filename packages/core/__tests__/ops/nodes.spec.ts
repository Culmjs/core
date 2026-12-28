import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compilePage } from '../../src/compile/index.ts'
import {
  find,
  move as moveNode,
  type Component,
  type Node,
  type SiteDocument,
  type SurfaceProfile,
} from '../../src/document/index.ts'
import * as ops from '../../src/ops/nodes.ts'
import { setAction } from '../../src/ops/nodes.ts'
import { plan } from '../../src/ops/plan.ts'
import { rootOf } from '../../src/ops/trees.ts'
import type { OpResult } from '../../src/ops/types.ts'
import { API_VERSION, insertBlock } from '../../src/registry/index.ts'
import { node, sampleRegistry, siteWith, text } from '../kit.ts'
import { PROFILE, n, surfaceDoc, surfaceRegistry } from '../surfaceKit.ts'

const reg = sampleRegistry()
const T = { page: 'home' }

const base = (): SiteDocument =>
  siteWith([
    text('t', 'Old', {
      props: { level: 'p', runs: [{ text: 'Old' }], sample: true },
    }),
    node('b', 'box', [node('c', 'box'), node('d', 'box')]),
    node('e', 'row'),
    node('f', 'free'),
  ])

// Every call goes through `any`: operations come from outside and may carry anything.
const run = (name: keyof typeof ops, doc: SiteDocument, op: object): OpResult =>
  (ops[name] as (d: SiteDocument, r: typeof reg, o: object) => OpResult)(
    doc,
    reg,
    { op: name, tree: T, ...op },
  )

const ok = (r: OpResult) => {
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r
}
const nodeOf = (doc: SiteDocument, id: string): Node =>
  find(rootOf(doc, T)!, id)!
const refused = (r: OpResult, code: string, more: object = {}) => {
  assert.ok(!r.ok)
  assert.equal(r.problems[0].code, code)
  assert.partialDeepStrictEqual(r.problems[0], more)
}
const invalid = (r: OpResult, more: object = {}) =>
  refused(r, 'INVALID_OPERATION', more)
const ref = (id: string) => ({ tree: T, id })

// ---- all operations: unknown tree, unknown id
const targeted: [keyof typeof ops, object][] = [
  ['remove', {}],
  ['replace', { node: { kind: 'box' } }],
  ['move', { parent: 'b', index: 0 }],
  ['setProps', { props: {} }],
  ['setText', { text: 'x' }],
  ['setStyle', { layer: 'base', decl: {} }],
  ['setHidden', { layout: 'phone', hidden: true }],
  ['setSlot', { slot: {} }],
  ['setRequired', { required: true }],
  ['bindData', { showIf: null }],
  ['setStates', { on: null }],
]
for (const [name, extra] of targeted) {
  test(`${name} refuses an unknown tree`, () =>
    invalid(run(name, base(), { ...extra, tree: { page: 'nope' }, id: 't' }), {
      path: 'tree',
    }))
  test(`${name} refuses an unknown id`, () =>
    invalid(run(name, base(), { ...extra, id: 'zz' }), { nodeId: 'zz' }))
  test(`${name} refuses a missing id`, () =>
    invalid(run(name, base(), { ...extra })))
}
test('add refuses an unknown tree', () =>
  invalid(
    run('add', base(), {
      tree: 'nowhere',
      parent: 'b',
      index: 0,
      node: { kind: 'box' },
    }),
  ))

// ---- add
const add = (op: object, doc = base()) =>
  run('add', doc, {
    tree: T,
    parent: 'b',
    index: 1,
    node: { kind: 'box' },
    ...op,
  })

test('add inserts a subtree with ids, slots and names filled in', () => {
  const doc = base()
  const r = ok(
    add(
      {
        node: {
          kind: 'column',
          children: [{ kind: 'text', id: 'mine' }, { kind: 'box' }],
        },
      },
      doc,
    ),
  )
  const b = nodeOf(r.doc, 'b')
  assert.deepEqual(
    b.children!.map(c => c.id),
    ['c', 'n1', 'd'],
  )
  const col = b.children![1]
  assert.deepEqual(
    col.children!.map(c => c.id),
    ['mine', 'n2'],
  )
  assert.equal(col.name, 'Stack')
  assert.deepEqual(col.slot, {})
  assert.deepEqual(r.created, [ref('n1'), ref('mine'), ref('n2')])
  assert.deepEqual(r.changed, [ref('b')])
})
test('add gives a free parent its slot', () => {
  const r = ok(add({ parent: 'f', index: 0 }))
  assert.deepEqual(nodeOf(r.doc, 'n1').slot, { x: 0, y: 0, w: 6, h: 4, z: 0 })
})
test('add keeps a given slot and name', () => {
  const r = ok(
    add({
      parent: 'e',
      index: 0,
      node: { kind: 'box', name: 'Mine', slot: { grow: 2 } },
    }),
  )
  assert.equal(nodeOf(r.doc, 'n1').name, 'Mine')
  assert.deepEqual(nodeOf(r.doc, 'n1').slot, { grow: 2 })
})
test('add refuses an unknown parent', () =>
  invalid(add({ parent: 'zz' }), { path: 'parent' }))
for (const index of [-1, 3, 1.5, '1', null, NaN])
  test(`add refuses index ${String(index)}`, () =>
    invalid(add({ index }), { path: 'index' }))
test('add refuses a given id already used', () =>
  invalid(add({ node: { kind: 'box', id: 'c' } }), { nodeId: 'c' }))
test('add refuses a given id that is not well formed', () => {
  invalid(add({ node: { kind: 'box', id: 'Bad Id' } }), { nodeId: 'Bad Id' })
  invalid(add({ node: { kind: 'box', id: '' } }))
})
test('add refuses a given id with a dot', () =>
  invalid(add({ node: { kind: 'box', id: 'b1.title' } }), {
    nodeId: 'b1.title',
  }))
test('add refuses two nodes of the subtree with one id', () =>
  invalid(
    add({
      node: { kind: 'box', id: 'x', children: [{ kind: 'box', id: 'x' }] },
    }),
    { nodeId: 'x' },
  ))
test('add refuses a node that is not an object', () => {
  for (const n of [undefined, null, 'box', 3, [], { kind: 3 }])
    invalid(add({ node: n }), { path: 'node' })
  invalid(add({ node: { kind: 'box', children: 'no' } }), {
    path: 'node.children',
  })
})
test('add names the nested node a refusal is about: the path leads to it', () => {
  const kid = (extra: object) => ({
    kind: 'box',
    children: [{ kind: 'box' }, { kind: 'box' }, { kind: 'box', ...extra }],
  })
  invalid(add({ node: kid({ id: 'c' }) }), {
    nodeId: 'c',
    path: 'node.children.2.id',
  })
  invalid(add({ node: kid({ id: 'Bad Id' }) }), {
    nodeId: 'Bad Id',
    path: 'node.children.2.id',
  })
  invalid(add({ node: kid({ kind: 3 }) }), { path: 'node.children.2' })
  invalid(add({ node: kid({ children: 'no' }) }), {
    path: 'node.children.2.children',
  })
  invalid(add({ node: kid({ name: 3 }) }), { path: 'node.children.2.name' })
  invalid(add({ node: kid({ props: { sample: true } }) }), {
    path: 'node.children.2.props.sample',
  })
  // the top node keeps its short paths
  invalid(add({ node: { kind: 'box', id: 'c' } }), { path: 'node.id' })
})
test('add refuses a node that carries origin, at any depth', () => {
  const origin = { block: 'demo', version: 0, look: 'default' }
  const add = (node: object) =>
    run('add', base(), { parent: 'e', index: 0, node })
  invalid(add({ kind: 'column', origin }), { path: 'node.origin' })
  invalid(add({ kind: 'column', children: [{ kind: 'box', origin }] }), {
    path: 'node.children.0.origin',
  })
})
test('add refuses a name or a slot of the wrong type on a given node, and says where', () => {
  for (const [field, value] of [
    ['name', 3],
    ['name', {}],
    ['slot', 'x'],
    ['slot', []],
    ['slot', 3],
  ] as const) {
    invalid(add({ node: { kind: 'box', [field]: value } }), {
      path: `node.${field}`,
    })
    invalid(
      add({
        node: { kind: 'box', children: [{ kind: 'box', [field]: value }] },
      }),
      {
        path: `node.children.0.${field}`,
      },
    )
  }
})
test('add: a node nested too deep to check is refused as too deep, not as an unsafe key', () => {
  let deep: Record<string, unknown> = { x: 1 }
  for (let i = 0; i < 40; i++) deep = { a: deep }
  const r = add({ node: { kind: 'box', props: deep } })
  invalid(r)
  assert.ok(!r.ok)
  assert.match(r.problems[0].message, /too deep/)
  assert.doesNotMatch(r.problems[0].message, /allowed key/)
  assert.match(r.problems[0].path ?? '', /^node\.props\.a\./)
})
test('add: the page, header and footer share one id space and a component has its own', () => {
  const doc = base()
  doc.footer = node('foot', 'column', [node('n1', 'box')])
  doc.components.push({
    id: 'k',
    name: 'K',
    root: node('kroot', 'column', [node('kid', 'box')]),
    props: [],
    variants: [],
  })
  // an id of the footer is used for a page node, and for a header node
  invalid(add({ node: { kind: 'box', id: 'foot' } }, doc), {
    nodeId: 'foot',
  })
  invalid(
    add(
      {
        tree: 'header',
        parent: doc.header.id,
        index: 0,
        node: { kind: 'box', id: 'n1' },
      },
      doc,
    ),
    {
      nodeId: 'n1',
    },
  )
  // generated ids skip the footer's n1
  const made = ok(add({ node: { kind: 'box' } }, doc))
  assert.deepEqual(made.created, [ref('n2')])
  // an id of the page is free in a component, and the component's is free on the page
  const inComp = (id: string) =>
    run('add', doc, {
      tree: { component: 'k' },
      parent: 'kroot',
      index: 0,
      node: { kind: 'box', id },
    })
  ok(inComp('c'))
  invalid(inComp('kid'), { nodeId: 'kid' })
  ok(add({ node: { kind: 'box', id: 'kid' } }, doc))
})
test('add refuses an unsafe key anywhere in the node', () => {
  const n = JSON.parse('{"kind":"box","props":{"__proto__":{"x":1}}}')
  invalid(add({ node: n }))
  assert.equal(({} as Record<string, unknown>).x, undefined)
})
test('add assigns the same ids on the same document twice', () => {
  const doc = base()
  const op = {
    node: {
      kind: 'box',
      children: [{ kind: 'text' }, { kind: 'text', id: 'n2' }],
    },
  }
  const a = ok(add(op, doc)),
    b = ok(add(op, doc))
  assert.deepEqual(a, b)
  assert.deepEqual(
    a.created.map(r => r.id),
    ['n1', 'n3', 'n2'],
  )
})
test('add may put a node into a component tree', () => {
  const doc = base()
  doc.components.push({
    id: 'k',
    name: 'K',
    root: node('kroot', 'column'),
  } as unknown as Component)
  const r = ok(
    run('add', doc, {
      tree: { component: 'k' },
      parent: 'kroot',
      index: 0,
      node: { kind: 'box' },
    }),
  )
  assert.equal(r.doc.components[0].root.children![0].id, 'n1')
})

// ---- remove
test('remove takes the subtree out', () => {
  const r = ok(run('remove', base(), { id: 'c' }))
  assert.deepEqual(
    nodeOf(r.doc, 'b').children!.map(c => c.id),
    ['d'],
  )
  assert.deepEqual(r.created, [])
  assert.deepEqual(r.changed, [ref('b')])
})
test('remove refuses the root', () => {
  const doc = base()
  invalid(run('remove', doc, { id: doc.pages[0].root.id }), {
    nodeId: doc.pages[0].root.id,
  })
})
test('remove refuses a subtree that holds a required node', () => {
  const doc = base()
  nodeOf(doc, 'd').required = true
  refused(run('remove', doc, { id: 'b' }), 'POLICY_VIOLATION', {
    rule: 'required',
    nodeId: 'd',
  })
  refused(run('remove', doc, { id: 'd' }), 'POLICY_VIOLATION', {
    rule: 'required',
    nodeId: 'd',
  })
})
test('remove refuses a field whose form is not released, allows it when released', () => {
  const doc = siteWith([node('fm', 'form', [node('fld', 'field')])])
  refused(run('remove', doc, { id: 'fld' }), 'POLICY_VIOLATION', {
    rule: 'required',
    nodeId: 'fld',
  })
  nodeOf(doc, 'fm').required = false
  ok(run('remove', doc, { id: 'fld' }))
})

const withCard = (uses: number, reqInside = true): SiteDocument => {
  const doc = siteWith(
    Array.from({ length: uses }, (_, k) => ({
      ...node(`i${k}`, 'instance'),
      component: 'card',
    })),
  )
  doc.components.push({
    id: 'card',
    name: 'Card',
    root: node('croot', 'column', [
      { ...node('creq', 'box'), ...(reqInside ? { required: true } : {}) },
    ]),
    props: [],
    variants: [],
  } as unknown as Component)
  return doc
}
test('remove refuses the last instance of a component that holds a required node', () =>
  refused(run('remove', withCard(1), { id: 'i0' }), 'POLICY_VIOLATION', {
    rule: 'required',
    nodeId: 'creq',
  }))
test('remove accepts one of two instances', () => {
  ok(run('remove', withCard(2), { id: 'i0' }))
})
test('remove refuses a subtree that contains that last instance', () => {
  const doc = withCard(1)
  const root = doc.pages[0].root
  root.children = [node('wrap', 'box', root.children)]
  refused(run('remove', doc, { id: 'wrap' }), 'POLICY_VIOLATION', {
    rule: 'required',
    nodeId: 'creq',
  })
})
test('remove accepts a required node inside a component nobody uses', () => {
  const doc = withCard(0)
  ok(run('remove', doc, { tree: { component: 'card' }, id: 'creq' }))
})
test('remove refuses the last page instance of a component that holds the only instance of another with a required node', () => {
  const doc = siteWith([{ ...node('ia', 'instance'), component: 'A' }])
  const comp = (id: string, kids: Node[]) =>
    ({
      id,
      name: id,
      root: node(`${id}root`, 'column', kids),
      props: [],
      variants: [],
    }) as unknown as Component
  doc.components.push(
    comp('A', [{ ...node('ib', 'instance'), component: 'B' }]),
    comp('B', [{ ...node('breq', 'box'), required: true }]),
  )
  refused(run('remove', doc, { id: 'ia' }), 'POLICY_VIOLATION', {
    rule: 'required',
    nodeId: 'breq',
  })
})
test('add refuses a tree with both page and component', () =>
  invalid(
    run('add', withCard(1), {
      tree: { page: 'home', component: 'card' },
      parent: 'croot',
      index: 0,
      node: { kind: 'box', id: 'i0' },
    }),
    { path: 'tree' },
  ))

// ---- move
const mv = (op: object, doc = base()) =>
  run('move', doc, { id: 'c', parent: 'e', index: 0, ...op })
test('move puts the node under another parent', () => {
  const r = ok(mv({}))
  assert.deepEqual(
    nodeOf(r.doc, 'e').children!.map(c => c.id),
    ['c'],
  )
  assert.deepEqual(
    nodeOf(r.doc, 'b').children!.map(c => c.id),
    ['d'],
  )
  assert.deepEqual(nodeOf(r.doc, 'c').slot, { grow: 0, align: 'stretch' })
  assert.deepEqual(r.created, [])
  assert.deepEqual(r.changed, [ref('c')])
})
test('move within one parent counts the index after the node leaves', () => {
  const r = ok(mv({ parent: 'b', index: 1 }))
  assert.deepEqual(
    nodeOf(r.doc, 'b').children!.map(c => c.id),
    ['d', 'c'],
  )
  invalid(mv({ parent: 'b', index: 2 }), { path: 'index' })
})
test('move to another index of the same parent keeps the slot', () => {
  const row = siteWith([
    node('r', 'row', [
      node('a', 'box', undefined, { grow: 1, align: 'center' }),
      node('b', 'box', undefined, { grow: 2, align: 'end' }),
    ]),
  ])
  const r = ok(run('move', row, { id: 'b', parent: 'r', index: 0 }))
  assert.deepEqual(
    nodeOf(r.doc, 'r').children!.map(c => c.id),
    ['b', 'a'],
  )
  assert.deepEqual(nodeOf(r.doc, 'b').slot, { grow: 2, align: 'end' })
  const free = siteWith([
    node('f', 'free', [
      node('a', 'box'),
      node('b', 'box', undefined, { x: 1, y: 9, w: 4, h: 2, z: 2 }),
    ]),
  ])
  const q = ok(run('move', free, { id: 'b', parent: 'f', index: 0 }))
  assert.deepEqual(nodeOf(q.doc, 'b').slot, { x: 1, y: 9, w: 4, h: 2, z: 2 })
  // With `at` given, the slot is what `at` says.
  const root = moveNode(rootOf(free, T)!, 'b', 'f', 0, { x: 3, y: 5 })
  assert.deepEqual(find(root, 'b')!.slot, { x: 3, y: 5, w: 4, h: 4, z: 0 })
})
test('move writes a given slot', () => {
  const r = ok(mv({ slot: { grow: 3 } }))
  assert.deepEqual(nodeOf(r.doc, 'c').slot, { grow: 3 })
})
test('move refuses the root', () => {
  const doc = base()
  invalid(mv({ id: doc.pages[0].root.id }, doc), {
    nodeId: doc.pages[0].root.id,
  })
})
test('move refuses an unknown parent', () =>
  invalid(mv({ parent: 'zz' }), { path: 'parent' }))
test('move refuses a parent inside the moved subtree', () => {
  invalid(mv({ id: 'b', parent: 'c' }), { path: 'parent' })
  invalid(mv({ id: 'b', parent: 'b' }), { path: 'parent' })
})
for (const index of [-1, 2, 0.5, 'x', undefined])
  test(`move refuses index ${String(index)}`, () => {
    // e is empty: only 0 is a place
    invalid(mv({ index }), { path: 'index' })
  })
test('move refuses an unsafe slot key', () =>
  invalid(mv({ slot: JSON.parse('{"__proto__":{"x":1}}') }), {
    path: 'slot.__proto__',
  }))

// ---- setProps
test('setProps writes, deletes with null and renames; a call that writes no words leaves the sample mark', () => {
  const r = ok(
    run('setProps', base(), {
      id: 't',
      props: { level: 'h2', extra: 1 },
      name: 'Title',
    }),
  )
  const t = nodeOf(r.doc, 't')
  assert.equal(t.name, 'Title')
  assert.deepEqual(t.props, {
    level: 'h2',
    extra: 1,
    runs: [{ text: 'Old' }],
    sample: true,
  })
  assert.deepEqual(r.changed, [ref('t')])
  const r2 = ok(run('setProps', r.doc, { id: 't', props: { extra: null } }))
  assert.equal('extra' in nodeOf(r2.doc, 't').props!, false)
})
const live = (doc: SiteDocument) => {
  const page = compilePage(doc, 'home', { registry: reg, mode: 'live' })
  assert.ok(page.ok)
  return page.html
}
test('a rename or another setting keeps a sample a sample, and the live page still leaves it out; writing the words clears it', () => {
  const doc = base()
  assert.ok(!live(doc).includes('Old'))
  for (const o of [
    { props: {}, name: 'Heading' },
    { props: { level: 'h2' } },
  ]) {
    const r = ok(run('setProps', doc, { id: 't', ...o }))
    assert.equal(nodeOf(r.doc, 't').props!.sample, true, JSON.stringify(o))
    assert.ok(!live(r.doc).includes('Old'), JSON.stringify(o))
  }
  const w = ok(
    run('setProps', doc, { id: 't', props: { runs: [{ text: 'Mine' }] } }),
  )
  assert.equal(nodeOf(w.doc, 't').props!.sample, false)
  assert.ok(live(w.doc).includes('Mine'))
  // the chrome mark goes the same way: only with the words
  const chrome = base()
  nodeOf(chrome, 't').props = { runs: [{ text: 'Old' }], chrome: true }
  const kept = ok(run('setProps', chrome, { id: 't', props: {}, name: 'X' }))
  assert.equal(nodeOf(kept.doc, 't').props!.chrome, true)
  const gone = ok(
    run('setProps', chrome, { id: 't', props: { runs: [{ text: 'Z' }] } }),
  )
  assert.equal('chrome' in nodeOf(gone.doc, 't').props!, false)
})
test("a button's label or a details summary is words too: writing one clears the sample mark", () => {
  const doc = siteWith([
    {
      id: 'bt',
      kind: 'button',
      name: 'bt',
      slot: {},
      props: { label: 'Click', sample: true },
    },
  ])
  const keep = ok(run('setProps', doc, { id: 'bt', props: {}, name: 'Go' }))
  assert.equal(nodeOf(keep.doc, 'bt').props!.sample, true)
  const w = ok(run('setProps', doc, { id: 'bt', props: { label: 'Buy' } }))
  assert.equal(nodeOf(w.doc, 'bt').props!.sample, false)
})
test('setProps refuses props that are not an object', () => {
  for (const props of [undefined, null, 'x', [], 3])
    invalid(run('setProps', base(), { id: 't', props }), { path: 'props' })
})
test('setProps refuses a name that is not a string', () =>
  invalid(run('setProps', base(), { id: 't', props: {}, name: 3 }), {
    path: 'name',
  }))
test('setProps refuses an unsafe key', () => {
  invalid(
    run('setProps', base(), {
      id: 't',
      props: JSON.parse('{"__proto__":{"x":1}}'),
    }),
    { path: 'props.__proto__' },
  )
  invalid(
    run('setProps', base(), {
      id: 't',
      props: JSON.parse('{"a":{"constructor":1}}'),
    }),
    { path: 'props.a.constructor' },
  )
})

// ---- setText
test('setText writes one run and clears the sample mark', () => {
  const r = ok(run('setText', base(), { id: 't', text: 'New' }))
  assert.deepEqual(nodeOf(r.doc, 't').props, {
    level: 'p',
    runs: [{ text: 'New' }],
    sample: false,
  })
  assert.deepEqual(r.changed, [ref('t')])
})
test('setText refuses text that is not a string', () =>
  invalid(run('setText', base(), { id: 't', text: 3 }), { path: 'text' }))
test('setText refuses a kind with no runs setting', () =>
  invalid(run('setText', base(), { id: 'b', text: 'x' }), {
    nodeId: 'b',
    allowed: [],
  }))
test('setText output is in the live page', () => {
  const doc = base()
  const registry = sampleRegistry()
  const r = ok(run('setText', doc, { id: 't', text: 'New' }))
  const page = compilePage(r.doc, 'home', { registry, mode: 'live' })
  assert.ok(page.ok)
  assert.ok(page.html.includes('New'))
  assert.ok(!page.html.includes('Old'))
})
test('an inner part of a block is reachable by its dotted id', () => {
  const b = insertBlock(reg, 'demo', 'default', 'b1')
  assert.ok(b.ok)
  const doc = siteWith([b.root])
  const r = ok(run('setText', doc, { id: 'b1.title', text: 'Hi' }))
  assert.deepEqual(r.changed, [ref('b1.title')])
  assert.deepEqual(nodeOf(r.doc, 'b1.title').props!.runs, [{ text: 'Hi' }])
})

// ---- setStyle
test('setStyle takes props with a when entry only', () => {
  const at = (layer: unknown) =>
    run('setStyle', base(), { id: 't', layer, props: { runs: [] } })
  for (const layer of ['base', 'hover', 'phone'])
    invalid(at(layer), {
      path: 'props',
      message:
        'props goes with a when entry: layer is { "when": { "state", "is" } }.',
    })
})

test('setStyle sets and deletes properties and drops an empty layer', () => {
  const r = ok(
    run('setStyle', base(), {
      id: 'c',
      layer: 'hover',
      decl: { gap: 4, hidden: true },
    }),
  )
  assert.deepEqual(nodeOf(r.doc, 'c').style, {
    hover: { gap: 4, hidden: true },
  })
  const r2 = ok(
    run('setStyle', r.doc, { id: 'c', layer: 'hover', decl: { gap: null } }),
  )
  assert.deepEqual(nodeOf(r2.doc, 'c').style, { hover: { hidden: true } })
  const r3 = ok(
    run('setStyle', r2.doc, {
      id: 'c',
      layer: 'hover',
      decl: { hidden: null },
    }),
  )
  assert.equal('hover' in (nodeOf(r3.doc, 'c').style ?? {}), false)
  assert.deepEqual(r3.changed, [ref('c')])
})
test('setStyle appends a when layer that does not exist and edits it after', () => {
  const when = { when: { state: 'tab', is: 'a' } }
  const r = ok(
    run('setStyle', base(), { id: 'c', layer: when, decl: { gap: 1 } }),
  )
  assert.deepEqual(nodeOf(r.doc, 'c').style!.when, [
    { state: 'tab', is: 'a', decl: { gap: 1 } },
  ])
  const r2 = ok(
    run('setStyle', r.doc, { id: 'c', layer: when, decl: { hidden: true } }),
  )
  assert.deepEqual(nodeOf(r2.doc, 'c').style!.when, [
    { state: 'tab', is: 'a', decl: { gap: 1, hidden: true } },
  ])
  const r3 = ok(
    run('setStyle', r2.doc, {
      id: 'c',
      layer: when,
      decl: { gap: null, hidden: null },
    }),
  )
  assert.equal(nodeOf(r3.doc, 'c').style?.when, undefined)
})
test('setStyle sets, changes and removes the props of a when entry', () => {
  const layer = { when: { state: 'tab', is: 'a' } }
  const r = ok(
    run('setStyle', base(), { id: 'c', layer, props: { label: 'A' } }),
  )
  assert.deepEqual(nodeOf(r.doc, 'c').style!.when, [
    { state: 'tab', is: 'a', decl: {}, props: { label: 'A' } },
  ])
  const r2 = ok(run('setStyle', r.doc, { id: 'c', layer, decl: { gap: 1 } }))
  assert.deepEqual(nodeOf(r2.doc, 'c').style!.when, [
    { state: 'tab', is: 'a', decl: { gap: 1 }, props: { label: 'A' } },
  ])
  const r3 = ok(run('setStyle', r2.doc, { id: 'c', layer, props: null }))
  assert.deepEqual(nodeOf(r3.doc, 'c').style!.when, [
    { state: 'tab', is: 'a', decl: { gap: 1 } },
  ])
  const r4 = ok(
    run('setStyle', r.doc, { id: 'c', layer, props: { label: null } }),
  )
  assert.equal(nodeOf(r4.doc, 'c').style?.when, undefined)
  const no = run('setStyle', base(), { id: 'c', layer: 'base', props: {} })
  assert.ok(!no.ok && no.problems[0]!.path === 'props')
})
test('setStyle refuses an unknown layer name and lists the names', () => {
  for (const layer of [
    'bogus',
    'when',
    3,
    null,
    { when: { state: 1, is: 'a' } },
  ]) {
    const r = run('setStyle', base(), { id: 'c', layer, decl: {} })
    invalid(r, { path: 'layer' })
  }
  const r = run('setStyle', base(), { id: 'c', layer: 'bogus', decl: {} })
  assert.ok(
    !r.ok &&
      r.problems[0].allowed!.includes('base') &&
      r.problems[0].allowed!.includes('dark'),
  )
})
test('setStyle refuses decl that is not an object', () => {
  for (const decl of [undefined, null, [], 'x'])
    invalid(run('setStyle', base(), { id: 'c', layer: 'base', decl }), {
      path: 'decl',
    })
})
test('setStyle refuses an unsafe key', () =>
  invalid(
    run('setStyle', base(), {
      id: 'c',
      layer: 'base',
      decl: JSON.parse('{"__proto__":{"x":1}}'),
    }),
    { path: 'decl.__proto__' },
  ))

// ---- setHidden
test('setHidden writes and deletes hide[layout]', () => {
  const r = ok(
    run('setHidden', base(), { id: 'c', layout: 'phone', hidden: true }),
  )
  assert.deepEqual(nodeOf(r.doc, 'c').hide, { phone: true })
  assert.deepEqual(r.changed, [ref('c')])
  const r2 = ok(
    run('setHidden', r.doc, { id: 'c', layout: 'phone', hidden: false }),
  )
  assert.equal(nodeOf(r2.doc, 'c').hide, undefined)
})
test('setHidden refuses another layout and lists the three', () => {
  const r = run('setHidden', base(), { id: 'c', layout: 'watch', hidden: true })
  invalid(r, { path: 'layout', allowed: ['desktop', 'tablet', 'phone'] })
})
test('setHidden refuses hidden that is not a boolean', () =>
  invalid(
    run('setHidden', base(), { id: 'c', layout: 'phone', hidden: 'yes' }),
    { path: 'hidden' },
  ))

// ---- setSlot
test('setSlot replaces the slot and sets or deletes the placement', () => {
  const r = ok(
    run('setSlot', base(), {
      id: 'c',
      slot: { grow: 2 },
      placement: { mode: 'front', x: 1 },
    }),
  )
  assert.deepEqual(nodeOf(r.doc, 'c').slot, { grow: 2 })
  assert.deepEqual(nodeOf(r.doc, 'c').placement, { mode: 'front', x: 1 })
  const r2 = ok(run('setSlot', r.doc, { id: 'c', placement: null }))
  assert.equal(nodeOf(r2.doc, 'c').placement, undefined)
  assert.deepEqual(nodeOf(r2.doc, 'c').slot, { grow: 2 })
  assert.deepEqual(r2.changed, [ref('c')])
})
test('setSlot refuses neither slot nor placement', () =>
  invalid(run('setSlot', base(), { id: 'c' })))
test('setSlot refuses values that are not objects and unsafe keys', () => {
  invalid(run('setSlot', base(), { id: 'c', slot: 'x' }), { path: 'slot' })
  invalid(run('setSlot', base(), { id: 'c', placement: 3 }), {
    path: 'placement',
  })
  invalid(
    run('setSlot', base(), { id: 'c', slot: JSON.parse('{"__proto__":{}}') }),
    { path: 'slot.__proto__' },
  )
})

// ---- setRequired
test('setRequired writes true and false and deletes with null', () => {
  const r = ok(run('setRequired', base(), { id: 'c', required: true }))
  assert.equal(nodeOf(r.doc, 'c').required, true)
  const r2 = ok(run('setRequired', r.doc, { id: 'c', required: false }))
  assert.equal(nodeOf(r2.doc, 'c').required, false)
  const r3 = ok(run('setRequired', r2.doc, { id: 'c', required: null }))
  assert.equal('required' in nodeOf(r3.doc, 'c'), false)
  assert.deepEqual(r3.changed, [ref('c')])
})
test('setRequired refuses any other value', () => {
  for (const required of [undefined, 'true', 1, {}])
    invalid(run('setRequired', base(), { id: 'c', required }), {
      path: 'required',
    })
})

// ---- bindData
test('bindData replaces each given field and deletes with null', () => {
  const repeat = { source: 'projects' }
  const bind = { a: { from: 'item', field: 'title' } }
  const showIf = { from: 'site', field: 'x' }
  const r = ok(
    run('bindData', base(), {
      id: 'c',
      repeat,
      bind,
      showIf,
      showIfAny: [showIf, showIf],
    }),
  )
  const c = nodeOf(r.doc, 'c')
  assert.deepEqual(
    [c.repeat, c.bind, c.showIf, c.showIfAny],
    [repeat, bind, showIf, [showIf, showIf]],
  )
  const r2 = ok(
    run('bindData', r.doc, { id: 'c', repeat: null, showIfAny: null }),
  )
  const c2 = nodeOf(r2.doc, 'c')
  assert.equal('repeat' in c2 || 'showIfAny' in c2, false)
  assert.deepEqual(c2.bind, bind)
  assert.deepEqual(r2.changed, [ref('c')])
})
test('bindData refuses none of the four fields', () =>
  invalid(run('bindData', base(), { id: 'c' })))
test('bindData refuses wrongly typed fields', () => {
  invalid(run('bindData', base(), { id: 'c', repeat: 'x' }), { path: 'repeat' })
  invalid(run('bindData', base(), { id: 'c', bind: [] }), { path: 'bind' })
  invalid(run('bindData', base(), { id: 'c', showIf: 3 }), { path: 'showIf' })
  invalid(run('bindData', base(), { id: 'c', showIfAny: {} }), {
    path: 'showIfAny',
  })
})
test('bindData refuses an unsafe key in bind', () =>
  invalid(
    run('bindData', base(), {
      id: 'c',
      bind: JSON.parse('{"__proto__":{"x":1}}'),
    }),
    { path: 'bind.__proto__' },
  ))

// ---- setStates
test('setStates replaces each given field and deletes with null', () => {
  const state = [{ name: 'tab', values: ['a', 'b'], initial: 'a' }]
  const on = [{ on: 'click', do: { toggle: 'tab' } }]
  const r = ok(run('setStates', base(), { id: 'c', state, on }))
  assert.deepEqual(
    [nodeOf(r.doc, 'c').state, nodeOf(r.doc, 'c').on],
    [state, on],
  )
  const r2 = ok(run('setStates', r.doc, { id: 'c', on: null }))
  assert.equal('on' in nodeOf(r2.doc, 'c'), false)
  assert.deepEqual(nodeOf(r2.doc, 'c').state, state)
  assert.deepEqual(r2.changed, [ref('c')])
})
test('setStates refuses neither field and non-arrays', () => {
  invalid(run('setStates', base(), { id: 'c' }))
  invalid(run('setStates', base(), { id: 'c', state: {} }), { path: 'state' })
  invalid(run('setStates', base(), { id: 'c', on: 'x' }), { path: 'on' })
})
test('setStates refuses an unsafe key', () =>
  invalid(
    run('setStates', base(), {
      id: 'c',
      on: JSON.parse('[{"on":"click","do":{"__proto__":{}}}]'),
    }),
    { path: 'on.0.do.__proto__' },
  ))

// ---- shared
test('unsafe keys are refused and Object.prototype is unchanged', () => {
  const bad = JSON.parse('{"__proto__":{"x":1}}')
  invalid(run('setProps', base(), { id: 't', props: bad }))
  invalid(run('setStyle', base(), { id: 'c', layer: 'base', decl: bad }))
  invalid(run('bindData', base(), { id: 'c', bind: bad }))
  assert.equal(({} as Record<string, unknown>).x, undefined)
})
const deepFreeze = <T>(v: T): T => {
  if (typeof v === 'object' && v !== null && !Object.isFrozen(v)) {
    Object.freeze(v)
    for (const x of Object.values(v)) deepFreeze(x)
  }
  return v
}
test('no operation changes its input', () => {
  const full = (): SiteDocument => {
    const doc = base()
    const c = nodeOf(doc, 'c')
    Object.assign(c, {
      kind: 'text',
      props: { level: 'p', runs: [{ text: 'A' }], sample: true },
      style: {
        base: { gap: 1 },
        phone: { gap: 2 },
        when: [{ state: 's', is: 'v', decl: { gap: 3 } }],
      },
      hide: { tablet: true },
      bind: { a: { from: 'item', field: 'f' } },
      state: [{ name: 's', values: ['v', 'w'], initial: 'v' }],
      on: [{ on: 'click', do: { toggle: 's' } }],
      required: false,
      placement: { mode: 'front' },
      showIfAny: [
        { from: 'site', field: 'x' },
        { from: 'site', field: 'y' },
      ],
      children: [node('k1', 'box'), node('k2', 'box')],
    })
    return doc
  }
  const calls: [keyof typeof ops, object][] = [
    [
      'add',
      {
        parent: 'c',
        index: 1,
        node: { kind: 'box', children: [{ kind: 'text' }] },
      },
    ],
    ['remove', { id: 'k1' }],
    ['move', { id: 'k1', parent: 'e', index: 0, slot: { grow: 1 } }],
    ['setProps', { id: 'c', props: { level: 'h1', runs: null }, name: 'N' }],
    ['setText', { id: 'c', text: 'New' }],
    ['setStyle', { id: 'c', layer: 'base', decl: { gap: 2 } }],
    [
      'setStyle',
      {
        id: 'c',
        layer: { when: { state: 's', is: 'v' } },
        decl: { gap: null },
      },
    ],
    [
      'setStyle',
      { id: 'c', layer: { when: { state: 's', is: 'w' } }, decl: { gap: 5 } },
    ],
    ['setHidden', { id: 'c', layout: 'phone', hidden: true }],
    ['setHidden', { id: 'c', layout: 'tablet', hidden: false }],
    ['setSlot', { id: 'c', slot: { grow: 1 }, placement: null }],
    ['setRequired', { id: 'c', required: true }],
    [
      'bindData',
      { id: 'c', bind: { z: { from: 'item', field: 'g' } }, showIfAny: null },
    ],
    ['setStates', { id: 'c', state: [], on: null }],
  ]
  for (const [name, op] of calls) {
    const doc = deepFreeze(full())
    const before = structuredClone(doc)
    ok(run(name, doc, op))
    assert.deepEqual(doc, before, name)
  }
})

test('add treats a null name or slot as not given and fills it in; a present value of the wrong type is refused', () => {
  const r = ok(add({ node: { kind: 'box', id: 'nb', name: null, slot: null } }))
  const n = nodeOf(r.doc!, 'nb')
  assert.equal(typeof n.name, 'string')
  assert.ok(n.name.length > 0)
  assert.equal(typeof n.slot, 'object')
  assert.notEqual(n.slot, null)
  invalid(add({ node: { kind: 'box', name: 7 } }), { path: 'node.name' })
  invalid(add({ node: { kind: 'box', slot: 'x' } }), { path: 'node.slot' })
})

test('setTool and setActs set and clear their key, and are refused on a missing node', () => {
  const tool = { name: 'go', description: 'Goes.' }
  for (const [name, key, value] of [
    ['setTool', 'tool', tool],
    ['setActs', 'acts', ['total']],
  ] as const) {
    const set = ok(run(name, base(), { id: 't', [key]: value }))
    assert.deepEqual(nodeOf(set.doc, 't')[key], value)
    assert.deepEqual(set.changed, [ref('t')])
    const cleared = ok(run(name, set.doc, { id: 't', [key]: null }))
    assert.equal(key in nodeOf(cleared.doc, 't'), false)
    invalid(run(name, base(), { id: 'nope', [key]: value }), { path: 'id' })
    invalid(run(name, base(), { id: 't', [key]: 'x' }), { path: key })
    invalid(run(name, base(), { id: 't' }))
  }
})

test('a form is removable in a surface unless marked; a site is unchanged', () => {
  const doc = (required?: boolean) =>
    surfaceDoc(n('fm', 'form', { required, children: [] }))
  const remove = (d: SiteDocument, profile?: SurfaceProfile) =>
    plan(
      d,
      surfaceRegistry(),
      {
        site: 's',
        baseRevision: 0,
        key: 'k',
        ops: [{ op: 'remove', tree: { page: 'home' }, id: 'fm' }],
      },
      undefined,
      profile,
    )
  assert.equal(remove(doc(), PROFILE).ok, true)
  assert.equal(remove(doc(true), PROFILE).ok, false)
  assert.equal(remove(doc()).ok, false)
})

test('setAction sets and clears, and is refused on a missing node', () => {
  const d = surfaceDoc(n('b', 'button', { props: { label: 'x' } }))
  const op = (action: unknown, id = 'b') => ({
    op: 'setAction' as const,
    tree: { page: 'home' },
    id,
    action: action as never,
  })
  const set = setAction(
    d,
    surfaceRegistry(),
    op({ name: 'go', description: 'Go.' }),
  )
  assert.ok(set.ok)
  const cleared = setAction(set.doc, surfaceRegistry(), op(null))
  assert.ok(cleared.ok)
  assert.equal('action' in cleared.doc.pages[0].root.children![0], false)
  assert.equal(setAction(d, surfaceRegistry(), op(null, 'nope')).ok, false)
})

test('a block setting may drop an unmarked form in a surface, not a marked one; a site is unchanged', () => {
  const registry = surfaceRegistry()
  registry.use({
    name: 'drops',
    version: 1,
    api: [API_VERSION],
    runs: ['build'],
    trust: 'declarative',
    settingFns: {
      drop: {
        read: () => undefined,
        apply: root => ({ ...root, children: [] }),
      },
    },
    blocks: [
      {
        id: 'dropper',
        version: 1,
        name: 'Dropper',
        category: 'utility',
        looks: [
          {
            id: 'default',
            name: 'Default',
            tree: n('root', 'column', {
              children: [n('fm', 'form', { children: [] })],
            }),
          },
        ],
        settings: [{ key: 'bare', label: 'Bare', type: 'switch', fn: 'drop' }],
      },
    ],
  })
  const doc = (required?: boolean) =>
    surfaceDoc(
      n('d', 'column', {
        origin: { block: 'dropper', version: 1, look: 'default' },
        children: [n('d.fm', 'form', { required, children: [] })],
      }),
    )
  const drop = (d: SiteDocument, profile?: SurfaceProfile) =>
    plan(
      d,
      registry,
      {
        site: 's',
        baseRevision: 0,
        key: 'k',
        ops: [
          {
            op: 'setBlockSetting',
            tree: { page: 'home' },
            id: 'd',
            key: 'bare',
            value: true,
          },
        ],
      },
      undefined,
      profile,
    )
  const done = drop(doc(), PROFILE)
  assert.ok(done.ok, JSON.stringify(done))
  for (const [r, rule] of [
    [drop(doc(true), PROFILE), 'surface.required'],
    [drop(doc()), 'required'],
  ] as const)
    assert.equal(!r.ok && r.problems[0].rule, rule)
})

test('setStyle writes atWidth and has whole, and removes them', () => {
  const set = (op: object, doc = base()) =>
    run('setStyle', doc, { id: 'b', ...op })
  const list = [{ min: 448, decl: { gap: 4 } }]
  const on = ok(set({ layer: 'atWidth', list }))
  assert.deepEqual(nodeOf(on.doc, 'b').style, { atWidth: list })
  for (const none of [[], null])
    assert.equal(
      nodeOf(ok(set({ layer: 'atWidth', list: none }, on.doc)).doc, 'b').style,
      undefined,
    )
  for (const op of [
    { decl: { gap: 4 } },
    { list, decl: {} },
    {},
    { list: 3 },
  ]) {
    const r = set({ layer: 'has', ...op })
    assert.equal(
      !r.ok && r.problems[0].message,
      '"has" is written whole, as "list".',
    )
  }
  invalid(set({ layer: 'base', list, decl: {} }), { path: 'list' })
})

// ---- replace
const swap = (id: string, nodeOrOp: object, doc = base()) =>
  run('replace', doc, { id, node: nodeOrOp })
const planned = (doc: SiteDocument, op: object, profile?: SurfaceProfile) =>
  plan(
    doc,
    profile ? surfaceRegistry() : reg,
    {
      site: 's',
      baseRevision: 0,
      key: 'k',
      ops: [{ op: 'replace', tree: T, ...op } as never],
    },
    undefined,
    profile,
  )

test('replace changes the kind of a block and keeps its id, place, slot, name, children and their marks', () => {
  const doc = siteWith([
    text('a', 'First'),
    {
      ...node('c', 'column', [
        text('t1', 'One', {
          props: { level: 'p', runs: [{ text: 'One' }], sample: true },
          slot: { grow: 1 },
        }),
        text('t2', 'Two'),
      ]),
      name: 'Mine',
      slot: { grow: 2 },
      style: { base: { gap: 40 } },
    },
    {
      ...node('go', 'button'),
      props: { label: 'Go', link: { url: '#c' } },
    },
  ])
  const kids = nodeOf(doc, 'c').children
  const r = planned(doc, {
    id: 'c',
    node: { kind: 'row', style: { base: { gap: 8 } } },
  })
  assert.ok(r.ok, JSON.stringify(r))
  assert.deepEqual(
    rootOf(r.doc, T)!.children!.map(c => c.id),
    ['a', 'c', 'go'],
  )
  assert.deepEqual(nodeOf(r.doc, 'c'), {
    kind: 'row',
    style: { base: { gap: 8 } },
    id: 'c',
    slot: { grow: 2 },
    name: 'Mine',
    children: kids,
  })
  assert.deepEqual([r.created, r.changed], [[], [ref('c')]])
  // under a grid a row's slot means nothing: the children start as new ones do
  const grid = ok(swap('c', { kind: 'grid' }, doc))
  assert.deepEqual(nodeOf(grid.doc, 't1').slot, { cols: 1, rows: 1 })
  // a list places its children as a row does, and a box takes no place at all
  const list = ok(swap('c', { kind: 'list' }, doc))
  assert.deepEqual(nodeOf(list.doc, 't1').slot, { grow: 1 })
  const box = ok(swap('c', { kind: 'box' }, list.doc))
  assert.deepEqual(nodeOf(box.doc, 't1').slot, {})
})
test('replace keeps an accepted finding only on a block whose kind, words and style are as they were', () => {
  const why = 'On purpose.'
  const accept = { overlap: why, contrast: why, 'line-length': why }
  const doc = siteWith([
    text('a', 'First', { accept }),
    {
      ...node('c', 'column', [
        text('t1', 'One', { accept }),
        text('t2', 'Two'),
      ]),
      accept: { ...accept, 'gradient-text': why },
    },
  ])
  const accepts = (id: string, node: object, at = id) =>
    nodeOf(ok(swap(id, node, doc)).doc, at).accept
  const first = {
    kind: 'text',
    props: { level: 'p', runs: [{ text: 'First' }] },
  }
  assert.deepEqual(accepts('a', first), accept)
  // the slot and the name are not what the reason was given for
  assert.deepEqual(accepts('a', { ...first, name: 'Lead' }), accept)
  // other words, another style or another kind
  const other: object[] = [
    { ...first, props: { level: 'p', runs: [{ text: 'Second' }] } },
    { ...first, style: { base: { color: '#8a8a8a' } } },
    {
      kind: 'button',
      props: { label: 'Pay now' },
      style: { base: { color: '#8a8a8a', bg: '#ffffff' } },
    },
    { kind: 'button' },
    { kind: 'instance', component: 'x' },
  ]
  for (const n of other)
    assert.equal(accepts('a', n), undefined, JSON.stringify(n))
  // a container is what is in it too
  assert.ok(accepts('c', { kind: 'column' }))
  assert.equal(accepts('c', { kind: 'row' }), undefined)
  assert.equal(accepts('c', { kind: 'column', children: [first] }), undefined)
  // what the new node gives stands
  const own = { overlap: 'Mine.' }
  assert.deepEqual(accepts('a', { kind: 'button', accept: own }), own)
  assert.equal(accepts('a', { kind: 'button', accept: null }), undefined)
  // a block in it keeps its own, by its id, and gives it to no other
  const children = [
    { kind: 'text', id: 't2' },
    { kind: 'text', id: 't1', props: { level: 'p', runs: [{ text: 'One' }] } },
    { kind: 'text' },
  ]
  const r = ok(swap('c', { kind: 'row', children }, doc))
  assert.deepEqual(
    nodeOf(r.doc, 'c').children!.map(c => [c.id, c.accept]),
    [
      ['t2', undefined],
      ['t1', accept],
      ['n1', undefined],
    ],
  )
})
test('replace gives a block with no name of its own the word for its new kind', () => {
  const r = ok(
    swap('n1', { kind: 'row' }, ok(add({ node: { kind: 'column' } })).doc),
  )
  assert.equal(nodeOf(r.doc, 'n1').name, 'Side by side')
})
test('replace takes new children, which may use the ids of the old ones, and nobody else', () => {
  const r = ok(
    swap('b', {
      kind: 'column',
      id: 'b',
      children: [{ kind: 'text', id: 'd' }, { kind: 'box' }],
    }),
  )
  assert.deepEqual(
    nodeOf(r.doc, 'b').children!.map(c => [c.id, c.kind]),
    [
      ['d', 'text'],
      ['n1', 'box'],
    ],
  )
  invalid(swap('b', { kind: 'row', children: [{ kind: 'box', id: 'e' }] }), {
    nodeId: 'e',
    path: 'node.children.0.id',
  })
  invalid(swap('b', { kind: 'row', id: 'x' }), { path: 'node.id' })
})
test('replace puts another block at the top of a page', () => {
  const doc = base()
  const top = rootOf(doc, T)!
  const r = planned(doc, { id: top.id, node: { kind: 'box' } })
  assert.ok(r.ok, JSON.stringify(r))
  assert.equal(rootOf(r.doc, T)!.kind, 'box')
  assert.equal(rootOf(r.doc, T)!.children!.length, 4)
})
test('replace refuses a kind that holds nothing while children would stay', () => {
  const said = (r: OpResult) => !r.ok && r.problems[0].message
  assert.equal(
    said(swap('b', { kind: 'button', props: { label: 'Go' } })),
    'A button cannot hold the 2 blocks in "b". Give "children": [] to drop them.',
  )
  assert.match(
    String(said(swap('b', { kind: 'image' }))),
    /^An image cannot hold/,
  )
  const r = ok(
    swap('b', { kind: 'button', props: { label: 'Go' }, children: [] }),
  )
  assert.equal(nodeOf(r.doc, 'b').kind, 'button')
})
test('replace refuses marks, origin and required anywhere in the node', () => {
  for (const [node, path] of [
    [{ kind: 'row', required: true }, 'node.required'],
    [
      { kind: 'row', children: [{ kind: 'form', required: false }] },
      'node.children.0.required',
    ],
    [{ kind: 'text', props: { sample: true } }, 'node.props.sample'],
    [{ kind: 'row', origin: {} }, 'node.origin'],
  ] as const)
    invalid(swap('b', node), { path })
})
test('replace keeps a required block with its id and kind, and loses none', () => {
  const doc = siteWith([
    node('c', 'column', [
      {
        ...node('pay', 'form', []),
        required: true,
        props: { formId: 'pay' },
      },
    ]),
  ])
  const again = ok(
    swap('c', { kind: 'row', children: [{ kind: 'form', id: 'pay' }] }, doc),
  )
  assert.equal(nodeOf(again.doc, 'pay').required, true)
  for (const [id, n] of [
    ['c', { kind: 'row', children: [] }],
    ['c', { kind: 'row', children: [{ kind: 'column', id: 'pay' }] }],
    ['pay', { kind: 'column' }],
  ] as const) {
    const r = swap(id, n, doc)
    assert.ok(!r.ok)
    assert.equal(r.problems[0].rule, 'required')
    assert.match(
      r.problems[0].message,
      /^"pay" must stay in the site\. Release/,
    )
  }
})
test('on a surface, losing a required block says what to keep, not how to release it', () => {
  const doc = surfaceDoc(
    n('c', 'column', {
      children: [n('pay', 'form', { required: true, children: [] })],
    }),
  )
  const said = [
    'surface.required',
    '"pay" must stay on this surface. Keep a block with this id and kind.',
  ]
  for (const op of [
    ops.remove(
      doc,
      surfaceRegistry(),
      { op: 'remove', tree: T, id: 'c' },
      { surface: true },
    ),
    ops.replace(
      doc,
      surfaceRegistry(),
      { op: 'replace', tree: T, id: 'pay', node: { kind: 'column' } },
      { surface: true },
    ),
  ])
    assert.deepEqual(
      !op.ok && [op.problems[0].rule, op.problems[0].message],
      said,
    )
})
