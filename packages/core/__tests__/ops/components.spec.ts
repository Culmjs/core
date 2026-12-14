import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  find,
  walk,
  type Component,
  type Node,
  type SiteDocument,
} from '../../src/document/index.ts'
import { requiredRefs } from '../../src/document/required.ts'
import * as ops from '../../src/ops/components.ts'
import { rootOf } from '../../src/ops/trees.ts'
import type { OpResult, TreeRef } from '../../src/ops/types.ts'
import { validateSite } from '../../src/validate/index.ts'
import { compilePage } from '../../src/compile/index.ts'
import {
  DEMO,
  demoTree,
  node,
  projectsList,
  sampleRegistry,
  siteWith,
  stateful,
  text,
} from '../kit.ts'
import { API_VERSION } from '../../src/registry/index.ts'

const reg = sampleRegistry()
// a block named "pattern", so that a node with that origin is a known block
reg.use({
  name: 'pat',
  version: 1,
  api: [API_VERSION],
  runs: ['build'],
  trust: 'declarative',
  blocks: [
    {
      ...DEMO,
      id: 'pattern',
      looks: [{ id: 'dots', name: 'Dots', tree: demoTree() }],
    },
  ],
})
const T = { page: 'home' }

const run = (
  name: keyof typeof ops,
  doc: SiteDocument,
  op: object,
  tree: TreeRef = T,
): OpResult =>
  (ops[name] as (d: SiteDocument, r: typeof reg, o: object) => OpResult)(
    doc,
    reg,
    { op: name, tree, ...op },
  )
const ok = (r: OpResult) => {
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r
}
const invalid = (
  r: OpResult,
  more: object = {},
  code = 'INVALID_OPERATION',
) => {
  assert.ok(!r.ok)
  assert.equal(r.problems[0].code, code)
  assert.partialDeepStrictEqual(r.problems[0], more)
}
const at = (doc: SiteDocument, id: string, tree: TreeRef = T): Node =>
  find(rootOf(doc, tree)!, id)!
const idsOf = (n: Node) => {
  const out: string[] = []
  walk(n, w => out.push(w.id))
  return out
}
const problems = (doc: SiteDocument) => validateSite(doc, reg)

const button = (id: string, extra: Partial<Node> = {}): Node => ({
  id,
  kind: 'button',
  name: id,
  slot: {},
  props: { label: 'Go' },
  ...extra,
})
// A card: title, a button that opens a dialog panel, and the panel.
const card = (): Component => ({
  id: 'card',
  name: 'Card',
  root: node('root', 'box', [
    text('title', 'Hi'),
    button('go', { on: [{ on: 'click', do: { open: 'panel' } }] }),
    {
      ...node('panel', 'box', [text('msg', 'Hello')]),
      props: { layer: 'dialog', labelledBy: 'msg' },
    },
  ]),
  props: [],
  variants: [],
})
const inst = (
  id: string,
  component: string,
  more: Partial<Node> = {},
): Node => ({
  id,
  kind: 'instance',
  name: id,
  slot: {},
  component,
  ...more,
})
const withCard = (...kids: Node[]): SiteDocument => {
  const doc = siteWith([text('t', 'x'), ...kids])
  doc.components = [card()]
  return doc
}
const deepFreeze = <T>(v: T): T => {
  if (typeof v === 'object' && v !== null && !Object.isFrozen(v)) {
    Object.freeze(v)
    for (const x of Object.values(v)) deepFreeze(x)
  }
  return v
}

// ---- makeComponent
test('makeComponent moves the subtree into doc.components and leaves an instance with the same id, slot and placement', () => {
  const doc = siteWith([
    node('b', 'box', [text('k', 'kid')], { grow: 1 }),
    text('t', 'x'),
  ])
  at(doc, 'b').placement = { mode: 'front' }
  at(doc, 'b').hide = { phone: true }
  assert.deepEqual(problems(doc), [])
  const r = ok(
    run('makeComponent', doc, { id: 'b', component: 'box1', name: 'My box' }),
  )
  const c = r.doc.components[0]
  assert.deepEqual(
    [c.id, c.name, c.props, c.variants, idsOf(c.root)],
    ['box1', 'My box', [], [], ['b', 'k']],
  )
  // the top of a tree has no position: the instance took it
  assert.deepEqual([c.root.slot, c.root.placement], [{}, undefined])
  assert.deepEqual(at(r.doc, 'b'), {
    id: 'b',
    kind: 'instance',
    name: 'b',
    slot: { grow: 1 },
    component: 'box1',
    placement: { mode: 'front' },
    hide: { phone: true },
  })
  assert.deepEqual(r.created, [])
  assert.deepEqual(r.changed, [{ tree: T, id: 'b' }])
  assert.deepEqual(problems(r.doc), [])
})

test('makeComponent works inside a component tree and the new component is a separate id space', () => {
  const doc = withCard()
  const r = ok(
    run(
      'makeComponent',
      doc,
      { id: 'msg', component: 'note', name: 'Note' },
      { component: 'card' },
    ),
  )
  assert.deepEqual(idsOf(r.doc.components[1].root), ['msg'])
  assert.equal(at(r.doc, 'msg', { component: 'card' }).kind, 'instance')
  assert.deepEqual(problems(r.doc), [])
})

test('makeComponent refusals: the root; a component id in use; an id that does not match the id rule; a subtree that holds an instance of itself', () => {
  const doc = withCard(node('b', 'box', [inst('i', 'card')]))
  invalid(
    run('makeComponent', doc, { id: 'homeroot', component: 'x', name: 'X' }),
  )
  invalid(
    run('makeComponent', doc, { id: 'b', component: 'card', name: 'X' }),
    { path: 'component' },
  )
  for (const bad of ['Has-Caps', '', 'a'.repeat(21), 'a.b', 5, undefined])
    invalid(run('makeComponent', doc, { id: 'b', component: bad, name: 'X' }), {
      path: 'component',
    })
  for (const bad of ['', '  ', 5, undefined])
    invalid(run('makeComponent', doc, { id: 'b', component: 'x', name: bad }), {
      path: 'name',
    })
  // an instance of the component being made: only possible in a document that is not valid yet
  const odd = withCard(node('b', 'box', [inst('i', 'later')]))
  invalid(
    run('makeComponent', odd, { id: 'b', component: 'later', name: 'X' }),
    { nodeId: 'i' },
  )
})

test('makeComponent refuses a subtree with a dotted id, and a reference across the edge of the subtree', () => {
  const doc = siteWith([node('b', 'box', [text('b.k', 'kid')]), text('t', 'x')])
  invalid(run('makeComponent', doc, { id: 'b', component: 'x', name: 'X' }), {
    nodeId: 'b.k',
  })
  // a trigger inside points out; a trigger outside points in
  const dlg = {
    ...node('dlg', 'box', [text('dh', 'D')]),
    props: { layer: 'dialog', labelledBy: 'dh' },
  }
  const out = siteWith([
    dlg,
    node('b', 'box', [
      button('go', { on: [{ on: 'click', do: { open: 'dlg' } }] }),
    ]),
  ])
  invalid(run('makeComponent', out, { id: 'b', component: 'x', name: 'X' }), {
    nodeId: 'go',
  })
  const inn = siteWith([
    button('go', { on: [{ on: 'click', do: { open: 'dlg' } }] }),
    node('b', 'box', [dlg]),
  ])
  invalid(run('makeComponent', inn, { id: 'b', component: 'x', name: 'X' }), {
    nodeId: 'go',
  })
  // both ends inside: fine
  const both = siteWith([
    node('b', 'box', [
      button('go', { on: [{ on: 'click', do: { open: 'dlg' } }] }),
      dlg,
    ]),
  ])
  assert.deepEqual(problems(both), [])
  const r = ok(
    run('makeComponent', both, { id: 'b', component: 'x', name: 'X' }),
  )
  assert.deepEqual(problems(r.doc), [])
})

test('makeComponent refuses the 101st component', () => {
  const doc = siteWith([node('b', 'box')])
  doc.components = Array.from({ length: 100 }, (_, i) => ({
    id: `c${i}`,
    name: 'C',
    root: node('r', 'box'),
    props: [],
    variants: [],
  }))
  invalid(run('makeComponent', doc, { id: 'b', component: 'x', name: 'X' }))
})

// ---- setInstance
test('setInstance writes set and overrides; null deletes one; refused on a node that is not an instance; unsafe keys refused', () => {
  const doc = withCard(inst('i', 'card', { set: { a: 'A', b: 'B' } }))
  const r1 = ok(
    run('setInstance', doc, {
      id: 'i',
      set: { a: 'Z', c: 1, b: null },
      overrides: { title: { hide: { phone: true } } },
    }),
  )
  assert.deepEqual(at(r1.doc, 'i').set, { a: 'Z', c: 1 })
  assert.deepEqual(at(r1.doc, 'i').overrides, {
    title: { hide: { phone: true } },
  })
  assert.deepEqual(r1.changed, [{ tree: T, id: 'i' }])
  assert.deepEqual(r1.created, [])
  // an object left empty is removed
  const r2 = ok(
    run('setInstance', r1.doc, {
      id: 'i',
      set: { a: null, c: null },
      overrides: { title: null },
    }),
  )
  assert.equal('set' in at(r2.doc, 'i'), false)
  assert.equal('overrides' in at(r2.doc, 'i'), false)
  invalid(run('setInstance', doc, { id: 't', set: { a: 1 } }), { nodeId: 't' })
  invalid(run('setInstance', doc, { id: 'i' }))
  invalid(run('setInstance', doc, { id: 'i', set: 5 }))
  invalid(run('setInstance', doc, { id: 'i', overrides: { title: 5 } }))
  for (const f of ['set', 'overrides'])
    invalid(
      run('setInstance', doc, {
        id: 'i',
        [f]: JSON.parse('{"__proto__":{"x":1}}'),
      }),
    )
  invalid(
    run('setInstance', doc, {
      id: 'i',
      overrides: { title: JSON.parse('{"props":{"constructor":1}}') },
    }),
  )
  assert.equal(({} as Record<string, unknown>).x, undefined)
})

// ---- detach
test('detach replaces the instance with its unrolled tree, every part with a fresh n-id, and created lists them', () => {
  const doc = withCard(inst('i', 'card', { hide: { phone: true } }))
  const r = ok(run('detach', doc, { id: 'i' }))
  const d = at(r.doc, 'i')
  assert.deepEqual(
    [d.kind, d.hide, idsOf(d)],
    ['box', { phone: true }, ['i', 'n1', 'n2', 'n3', 'n4']],
  )
  assert.deepEqual(
    r.created,
    ['n1', 'n2', 'n3', 'n4'].map(id => ({ tree: T, id })),
  )
  assert.deepEqual(r.changed, [{ tree: T, id: 'i' }])
  assert.equal(r.doc.components.length, 1)
})

test('detach keeps a trigger inside the subtree pointed at its target', () => {
  const doc = withCard(inst('i', 'card'))
  const r = ok(run('detach', doc, { id: 'i' }))
  const panel = at(r.doc, 'i').children![2]
  assert.equal(panel.id, 'n3')
  assert.deepEqual(at(r.doc, 'n2').on, [{ on: 'click', do: { open: 'n3' } }])
  // the component's own trigger is unchanged
  assert.deepEqual(r.doc.components[0].root.children![1].on, [
    { on: 'click', do: { open: 'panel' } },
  ])
})

test('detach rewrites props.opens that points inside', () => {
  const c = card()
  c.root.children![1] = button('go', {
    props: { label: 'Go', command: 'show-modal', opens: 'panel' },
  })
  const doc = withCard(inst('i', 'card'))
  doc.components = [c]
  assert.deepEqual(problems(doc), [])
  const r = ok(run('detach', doc, { id: 'i' }))
  assert.equal(at(r.doc, 'n2').props!.opens, 'n3')
  assert.deepEqual(problems(r.doc), [])
})

test('a document that validated before detach validates after it', () => {
  const doc = withCard(inst('i', 'card'), inst('j', 'card'))
  assert.deepEqual(problems(doc), [])
  const r = ok(run('detach', doc, { id: 'i' }))
  assert.deepEqual(problems(r.doc), [])
  // the other use still unrolls beside it, and the ids do not collide
  const r2 = ok(run('detach', r.doc, { id: 'j' }))
  assert.deepEqual(problems(r2.doc), [])
  assert.deepEqual(
    r2.created.map(c => c.id),
    ['n5', 'n6', 'n7', 'n8'],
  )
})

test("detach applies the use's set and overrides, and keeps slot content with its own ids", () => {
  const c = card()
  c.props = [
    {
      key: 'heading',
      label: 'Heading',
      type: 'text',
      part: 'title',
      field: 'text',
    },
    { key: 'more', label: 'More', type: 'slot', part: 'panel' },
  ] as Component['props']
  const doc = withCard(
    inst('i', 'card', {
      set: { heading: 'Yo' },
      overrides: { msg: { hide: { phone: true } } },
      children: [text('kid', 'slotted')],
    }),
  )
  doc.components = [c]
  assert.deepEqual(problems(doc), [])
  const r = ok(run('detach', doc, { id: 'i' }))
  assert.deepEqual(at(r.doc, 'n1').props!.runs, [{ text: 'Yo' }])
  assert.deepEqual(at(r.doc, 'n4').hide, { phone: true })
  assert.deepEqual(
    at(r.doc, 'n3').children!.map(k => k.id),
    ['n4', 'kid'],
  )
  assert.equal(
    r.created.some(c => c.id === 'kid'),
    false,
  )
  assert.deepEqual(problems(r.doc), [])
})

test('detach of a component that holds an instance of another leaves no dotted ids', () => {
  const doc = withCard(inst('i', 'outer'))
  doc.components.push({
    id: 'outer',
    name: 'Outer',
    root: node('o', 'box', [inst('in', 'card'), text('ot', 'x')]),
    props: [],
    variants: [],
  })
  assert.deepEqual(problems(doc), [])
  const r = ok(run('detach', doc, { id: 'i' }))
  const all = idsOf(at(r.doc, 'i'))
  // i (root), the nested card (n1 root, title, go, panel, msg) and ot
  assert.deepEqual(all, ['i', 'n1', 'n2', 'n3', 'n4', 'n5', 'n6'])
  assert.equal(
    all.some(id => id.includes('.')),
    false,
  )
  assert.deepEqual(at(r.doc, 'n3').on, [{ on: 'click', do: { open: 'n4' } }])
  assert.deepEqual(problems(r.doc), [])
})

test('detach is refused on a node that is not an instance and on an instance of a missing component', () => {
  const doc = withCard(inst('i', 'card'))
  invalid(run('detach', doc, { id: 't' }), { nodeId: 't' })
  invalid(run('detach', doc, { id: 'nope' }), { nodeId: 'nope' })
  const lost = withCard(inst('i', 'gone'))
  invalid(
    run('detach', lost, { id: 'i' }),
    { nodeId: 'i', allowed: ['card'] },
    'UNKNOWN_COMPONENT',
  )
})

test('a required node inside the component stays required in the detached copy', () => {
  const doc = withCard(inst('i', 'card'))
  doc.components[0].root.children![0] = text('title', 'Hi', { required: true })
  assert.deepEqual(problems(doc), [])
  const key = (d: SiteDocument) =>
    requiredRefs(d)
      .map(r => JSON.stringify(r.tree))
      .sort()
  assert.deepEqual(key(doc), ['{"component":"card"}'])
  const r = ok(run('detach', doc, { id: 'i' }))
  assert.equal(at(r.doc, 'n1').required, true)
  assert.deepEqual(
    requiredRefs(r.doc).map(x => x.id),
    ['n1'],
  )
})

test("detach works inside a component tree, with ids from that component's own space", () => {
  const doc = withCard()
  doc.components.push({
    id: 'outer',
    name: 'Outer',
    root: node('o', 'box', [inst('in', 'card')]),
    props: [],
    variants: [],
  })
  const r = ok(run('detach', doc, { id: 'in' }, { component: 'outer' }))
  assert.deepEqual(idsOf(rootOf(r.doc, { component: 'outer' })!), [
    'o',
    'in',
    'n1',
    'n2',
    'n3',
    'n4',
  ])
  assert.deepEqual(problems(r.doc), [])
})

// ---- removeComponent
test('removeComponent is refused while an instance uses it, naming the instances; accepted when none does', () => {
  const doc = withCard(inst('i', 'card'))
  doc.header.children = [inst('h', 'card')]
  doc.components.push({
    id: 'outer',
    name: 'Outer',
    root: node('o', 'box', [inst('in', 'card')]),
    props: [],
    variants: [],
  })
  const r = run('removeComponent', doc, { component: 'card' })
  invalid(r, { nodeId: 'h' })
  assert.match(!r.ok ? r.problems[0].message : '', /h, i, in|i, h, in|h.*i.*in/)
  invalid(
    run('removeComponent', doc, { component: 'nope' }),
    { allowed: ['card', 'outer'] },
    'UNKNOWN_COMPONENT',
  )
  invalid(
    run('removeComponent', doc, { component: 5 }),
    {},
    'UNKNOWN_COMPONENT',
  )
  // an unused component can go; one used only by another component is refused until that one goes
  const free = ok(run('removeComponent', doc, { component: 'outer' }))
  assert.deepEqual(
    free.doc.components.map(c => c.id),
    ['card'],
  )
  assert.deepEqual([free.created, free.changed], [[], []])
  const none = withCard()
  const gone = ok(run('removeComponent', none, { component: 'card' }))
  assert.deepEqual(gone.doc.components, [])
  assert.deepEqual(problems(gone.doc), [])
})

// ---- all four
test('no component operation changes its input', () => {
  const full = (): SiteDocument => {
    const doc = withCard(
      inst('i', 'card', {
        set: { a: 1 },
        overrides: { msg: { hide: { phone: true } } },
        children: [text('kid', 'k')],
      }),
      node('b', 'box', [text('bk', 'x')]),
    )
    doc.components.push({
      id: 'unused',
      name: 'U',
      root: node('u', 'box'),
      props: [],
      variants: [],
    })
    return doc
  }
  const calls: [keyof typeof ops, object][] = [
    ['makeComponent', { id: 'b', component: 'mine', name: 'Mine' }],
    [
      'setInstance',
      {
        id: 'i',
        set: { a: null, b: 2 },
        overrides: { msg: null, title: { hide: { tablet: true } } },
      },
    ],
    ['detach', { id: 'i' }],
    ['removeComponent', { component: 'unused' }],
  ]
  for (const [name, op] of calls) {
    const doc = deepFreeze(full())
    const before = structuredClone(doc)
    ok(run(name, doc, op))
    assert.deepEqual(doc, before, name)
  }
})

// ---- fix round 1
const html = (doc: SiteDocument) => {
  const page = compilePage(doc, 'home', { registry: reg, mode: 'live' })
  assert.ok(page.ok)
  return page.html
}
// The DOM id of a layer follows the node id, which detach must change (a dotted id is not valid in a page): `renamed` maps new to old.
const same = (
  before: SiteDocument,
  after: SiteDocument,
  renamed: Record<string, string> = {},
) => {
  let b = html(after)
  for (const [to, from] of Object.entries(renamed))
    b = b.replaceAll(`w-${to}`, `w-${from}`)
  assert.equal(b, html(before))
}

test('makeComponent is refused for a node that uses a state declared outside it, and accepted when the subtree declares its own', () => {
  const doc = siteWith([stateful('tabs')])
  assert.deepEqual(problems(doc), [])
  const before = structuredClone(doc)
  invalid(
    run('makeComponent', deepFreeze(doc), {
      id: 'tabsgo',
      component: 'c',
      name: 'C',
    }),
    { nodeId: 'tabsgo' },
  )
  assert.deepEqual(doc, before)
  const r = ok(
    run('makeComponent', siteWith([stateful('tabs')]), {
      id: 'tabs',
      component: 'c',
      name: 'C',
    }),
  )
  assert.deepEqual(problems(r.doc), [])
})

test('makeComponent is refused for a node that reads an item of an enclosing repeat, and accepted with the repeat inside the subtree', () => {
  const doc = siteWith([projectsList()])
  assert.deepEqual(problems(doc), [])
  const before = structuredClone(doc)
  for (const id of ['plistitem', 'plisttitle'])
    invalid(
      run('makeComponent', deepFreeze(doc), { id, component: 'c', name: 'C' }),
      { nodeId: 'plisttitle' },
    )
  assert.deepEqual(doc, before)
  const whole = ok(
    run('makeComponent', siteWith([projectsList()]), {
      id: 'plist',
      component: 'c',
      name: 'C',
    }),
  )
  assert.deepEqual(problems(whole.doc), [])
})

test('makeComponent skips the validity guard when the input was already invalid', () => {
  const doc = siteWith([node('b', 'box')])
  doc.components = [
    { id: 'bad', name: '', root: node('r', 'box'), props: [], variants: [] },
  ]
  assert.ok(problems(doc).length)
  ok(run('makeComponent', doc, { id: 'b', component: 'c', name: 'C' }))
})

test('makeComponent leaves the page HTML as it was', () => {
  const doc = siteWith([
    node('b', 'box', [
      text('k', 'Styled', {
        style: { base: { color: 'brand' } },
        hide: { phone: true },
      }),
      button('go', {
        props: { label: 'Go', link: { url: 'https://x.org/p' } },
      }),
    ]),
  ])
  assert.deepEqual(problems(doc), [])
  const r = ok(
    run('makeComponent', doc, { id: 'b', component: 'c', name: 'C' }),
  )
  same(doc, r.doc)
})

test('detach leaves the page HTML as it was, with a text property on the use and a matching variant', () => {
  const c = card()
  c.props = [
    {
      key: 'heading',
      label: 'Heading',
      type: 'text',
      part: 'title',
      field: 'text',
    },
    {
      key: 'look',
      label: 'Look',
      type: 'choice',
      options: ['plain', 'loud'],
      default: 'plain',
    },
  ] as Component['props']
  c.variants = [
    {
      when: { look: 'loud' },
      patch: { title: { style: { base: { color: 'brand' } } } },
    },
  ]
  const doc = withCard(
    inst('i', 'card', { set: { heading: 'Yo', look: 'loud' } }),
  )
  doc.components = [c]
  assert.deepEqual(problems(doc), [])
  const r = ok(run('detach', doc, { id: 'i' }))
  same(doc, r.doc, { n3: 'i.panel', n4: 'i.msg' })
})

test("detach keeps the use's slot content as it was: same nodes, same ids, an instance still an instance", () => {
  const c = card()
  c.props = [
    { key: 'more', label: 'More', type: 'slot', part: 'panel' },
  ] as Component['props']
  const other: Component = {
    id: 'other',
    name: 'Other',
    root: node('oroot', 'box', [text('ot', 'inner')]),
    props: [],
    variants: [],
  }
  const slotted = [
    inst('k1', 'other', {
      set: {},
      overrides: { ot: { hide: { phone: true } } },
    }),
    text('k2', 'plain'),
  ]
  const doc = withCard(inst('i', 'card', { children: slotted }))
  doc.components = [c, other]
  assert.deepEqual(problems(doc), [])
  const r = ok(run('detach', doc, { id: 'i' }))
  const panel = at(r.doc, 'n3')
  assert.deepEqual(
    panel.children!.map(k => k.id),
    ['n4', 'k1', 'k2'],
  )
  assert.deepEqual(at(r.doc, 'k1'), slotted[0])
  assert.deepEqual(at(r.doc, 'k2'), slotted[1])
  assert.deepEqual(
    r.created.map(x => x.id),
    ['n1', 'n2', 'n3', 'n4'],
  )
  assert.deepEqual(problems(r.doc), [])
  same(doc, r.doc, { n3: 'i.panel', n4: 'i.msg' })
})

test('detach of a component whose root has an origin gives a copy with no origin, no dotted id, and every new id in created', () => {
  const doc = siteWith([text('t', 'x'), inst('u', 'blk')])
  doc.components = [
    {
      id: 'blk',
      name: 'Blk',
      root: {
        ...node('r', 'box', [text('a', 'A')]),
        origin: { block: 'demo', version: 1, look: 'default' },
      },
      props: [],
      variants: [],
    },
  ]
  const r = ok(run('detach', doc, { id: 'u' }))
  const d = at(r.doc, 'u')
  assert.equal(d.origin, undefined)
  assert.deepEqual(idsOf(d), ['u', 'n1'])
  assert.deepEqual(r.created, [{ tree: T, id: 'n1' }])
  assert.deepEqual(problems(r.doc), [])
})

// ---- fix round 2
const PATTERN = { block: 'pattern', version: 1, look: 'dots' }
test('detach drops the origin on the root only, and a pattern stays behind: the page is as it was', () => {
  for (const nested of [true, false]) {
    const inner = {
      ...node('pat', 'box', [text('pt', 'dots')]),
      origin: PATTERN,
    }
    const root = nested
      ? node('o', 'box', [inner, text('ot', 'x')])
      : { ...node('o', 'box', [text('ot', 'x')]), origin: PATTERN }
    const doc = siteWith([text('t', 'x'), inst('u', 'pc')])
    doc.components = [{ id: 'pc', name: 'Pc', root, props: [], variants: [] }]
    assert.deepEqual(problems(doc), [], String(nested))
    const r = ok(run('detach', doc, { id: 'u' }))
    assert.deepEqual(problems(r.doc), [], String(nested))
    const d = at(r.doc, 'u')
    assert.equal(d.origin, undefined)
    if (nested) {
      assert.equal(d.placement, undefined)
      assert.deepEqual(d.children![0].origin, PATTERN)
      assert.deepEqual(idsOf(d), ['u', 'n1', 'n2', 'n3'])
    } else assert.deepEqual(d.placement, { mode: 'behind' })
    // the page keeps the pattern behind its parent
    same(doc, r.doc)
    assert.match(html(r.doc), /z-index:-/)
  }
})

test('a pattern root keeps the placement mode its use has', () => {
  const root = { ...node('o', 'box'), origin: PATTERN }
  const doc = siteWith([
    text('t', 'x'),
    inst('u', 'pc', { placement: { mode: 'front' } }),
  ])
  doc.components = [{ id: 'pc', name: 'Pc', root, props: [], variants: [] }]
  assert.deepEqual(problems(doc), [])
  const r = ok(run('detach', doc, { id: 'u' }))
  assert.deepEqual(at(r.doc, 'u').placement, { mode: 'front' })
})

test('makeComponent refuses, through the validity guard, a result that would not validate, and says why', () => {
  // a site rule no explicit check knows: this site may hold no components
  const strict = sampleRegistry()
  strict.use({
    name: 'strict',
    version: 1,
    api: [API_VERSION],
    runs: ['build'],
    trust: 'declarative',
    rules: [
      {
        name: 'no-components',
        check: (d: SiteDocument) =>
          d.components.length
            ? [
                {
                  code: 'POLICY_VIOLATION' as const,
                  message: 'No components here.',
                  path: 'components',
                },
              ]
            : [],
      },
    ],
  })
  const doc = siteWith([node('b', 'box', [text('k', 'x')])])
  assert.deepEqual(validateSite(doc, strict), [])
  const before = structuredClone(doc)
  const r = ops.makeComponent(deepFreeze(doc), strict, {
    op: 'makeComponent',
    tree: T,
    id: 'b',
    component: 'c',
    name: 'C',
  })
  invalid(r, { nodeId: 'b', path: 'components' })
  assert.ok(!r.ok)
  assert.equal(
    r.problems[0].message,
    '"b" cannot become a component because the result would not be valid: No components here.',
  )
  assert.deepEqual(doc, before)
})

test('detach of an instance whose unroll would be cut at the node limit is refused, and writes no cut copy', () => {
  // `big` holds 1,200 nodes; `twin` holds two uses of it, which unroll to more than MAX_NODES (2,000)
  const doc = siteWith([inst('i', 'twin')])
  doc.components = [
    {
      id: 'big',
      name: 'Big',
      root: node(
        'broot',
        'column',
        Array.from({ length: 1199 }, (_, k) => text(`x${k}`, `w${k}`)),
      ),
      props: [],
      variants: [],
    },
    {
      id: 'twin',
      name: 'Twin',
      root: node('troot', 'column', [inst('a', 'big'), inst('b', 'big')]),
      props: [],
      variants: [],
    },
  ]
  const before = JSON.stringify(doc)
  const r = run('detach', doc, { id: 'i' })
  invalid(r, { nodeId: 'i', path: 'id' }, 'RESOURCE_LIMIT_EXCEEDED')
  assert.equal(JSON.stringify(doc), before)
  // below the limit the same operation works
  doc.components[1].root.children!.pop()
  ok(run('detach', doc, { id: 'i' }))
})

test('removeComponent names at most ten uses and counts the rest, so the message stays short', () => {
  const doc = withCard(
    ...Array.from({ length: 40 }, (_, k) => inst(`use${k}`, 'card')),
  )
  const r = run('removeComponent', doc, { component: 'card' })
  invalid(r, { nodeId: 'use0', path: 'component' })
  assert.ok(!r.ok)
  const m = r.problems[0].message
  assert.match(
    m,
    /still used by use0, use1, use2, use3, use4, use5, use6, use7, use8, use9 and 30 more\./,
  )
  assert.ok(!m.includes('use10,'))
  assert.ok(m.length < 200, String(m.length))
  // ten or fewer are all named
  const few = withCard(inst('a', 'card'), inst('b', 'card'))
  const f = run('removeComponent', few, { component: 'card' })
  assert.ok(!f.ok)
  assert.match(f.problems[0].message, /still used by a, b\.$/)
})
