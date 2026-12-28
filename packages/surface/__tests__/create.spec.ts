import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LOOK } from '../../core/__tests__/kit.ts'
import {
  mark,
  marker,
  n,
  PROFILE,
  surfaceDoc,
} from '../../core/__tests__/surfaceKit.ts'
import { createRegistry, plan } from '../../core/src/index.ts'
import { createSurface, describeSurface } from '../src/index.ts'
import type { SiteDocument } from '../../core/src/index.ts'
import type { Surface } from '../src/index.ts'
import {
  P,
  home,
  listDoc,
  make,
  mapNode,
  merge,
  registry,
  rows,
  text,
  trip,
  TRIP,
} from './kit.ts'

const create = (more: object = {}) =>
  createSurface({
    registry: registry(),
    profile: P,
    look: structuredClone(LOOK),
    ...more,
  } as never)
const problems = (r: ReturnType<typeof createSurface>) => {
  assert.ok(!r.ok, 'expected a refusal')
  return r.problems
}
const three = () => rows(['a', 'A'], ['b', ''], ['c', 'C'])
const stored = (document: unknown, more: object = {}) =>
  create({ look: undefined, document, ...more })

test('a new surface is a full state of an empty page', () => {
  const surface = make()
  const s = surface.snapshot()
  assert.deepEqual([s.surface, s.from, s.v], ['s1', 0, 1])
  assert.deepEqual(Object.keys(s.nodes), ['', 'homeroot'])
  assert.ok((s.css as string).startsWith(':where(.s-site){all:initial'))
  assert.equal(typeof s.fonts, 'string')
  const state = surface.state()
  assert.equal(state.revision, 0)
  assert.equal(state.document.pages[0]!.root.id, 'homeroot')
  assert.deepEqual(surface.page, { tree: home, root: 'homeroot' })

  const [a, b] = [make({ id: undefined }), make({ id: undefined })].map(
    x => x.snapshot().surface,
  )
  assert.notEqual(a, b)
  assert.match(a!, /^[0-9a-f]{16}$/)
  assert.match(b!, /^[0-9a-f]{16}$/)
})

test('what a caller is handed or hands over is not what the surface holds', () => {
  const document = listDoc()
  const surface = make({ look: undefined, document })
  const before = surface.snapshot()
  const copy = structuredClone(before)
  document.name = 'changed'
  surface.state().document.pages[0]!.root.children = []
  surface.snapshot().nodes[''].tag = 'p'
  assert.equal(surface.state().document.name, 'surface')
  assert.equal(surface.state().document.pages[0]!.root.children!.length, 1)
  assert.deepEqual(surface.snapshot(), copy)
})

test('a surface from a document keeps its revision and draws the rows', () => {
  const surface = make({
    look: undefined,
    document: listDoc(),
    revision: 7,
    data: three(),
  })
  assert.equal(surface.state().revision, 7)
  const { nodes } = surface.snapshot()
  assert.ok(nodes['tt~k61'])
  assert.ok(nodes['row~k62'])
  assert.ok(!nodes['tt~k62'])
})

test('an elements ceiling of 1,500 is accepted', () => {
  make({
    look: undefined,
    document: surfaceDoc(),
    profile: { ...P, elements: 1500 },
  }) // throws on a problem
})

test('bad options are problems, not throws', () => {
  const cycle: Record<string, unknown> = { rows: {} }
  cycle.self = cycle
  const profile = (more: object) => ({ profile: { ...P, ...more } })
  const thrower = {
    file: () => {
      throw Object.create(null)
    },
    page: (s: string) => s,
  }
  const image = surfaceDoc(
    n('im', 'image', { props: { assetId: 'abc', alt: 'x' } }),
  )
  const cases: [string, string | undefined, object][] = [
    ['both', 'look', { document: surfaceDoc() }],
    ['neither', 'look', { look: undefined }],
    [
      'revision',
      'revision',
      { look: undefined, document: surfaceDoc(), revision: -1 },
    ],
    ['id number', 'id', { id: 5 }],
    ['id empty', 'id', { id: '' }],
    [
      'revision null',
      'revision',
      { look: undefined, document: surfaceDoc(), revision: null },
    ],
    [
      'revision -0',
      'revision',
      { look: undefined, document: surfaceDoc(), revision: -0 },
    ],
    ['revision with a look', 'revision', { revision: 3 }],
    ['elements 1501', 'profile', profile({ elements: 1501 })],
    ['elements 0', 'profile', profile({ elements: 0 })],
    ['depth 9', 'profile', profile({ depth: 9 })],
    ['no column', 'profile', profile({ kinds: ['text'] })],
    ['kinds text', 'profile', profile({ kinds: 'column' })],
    ['blocks', 'profile', profile({ blocks: [1] })],
    ['layout', 'profile', profile({ layout: 'wide' })],
    ['null profile', 'profile', { profile: null }],
    ['cycle', 'data', { data: cycle }],
    ['data function', 'data', { data: () => 1 }],
    ['data null', 'data', { data: null }],
    ['data text', 'data', { data: 'x' }],
    ['data without rows', 'data', { data: {} }],
    ['rows text', 'data', { data: { rows: 'x' } }],
    ['rows list', 'data', { data: { rows: [] } }],
    ['rows not lists', 'data', { data: { rows: { tasks: 1 } } }],
    ['values list', 'data', { data: { rows: {}, values: [] } }],
    ['link', undefined, { look: undefined, document: image, links: thrower }],
  ]
  for (const [name, path, more] of cases) {
    const p = problems(create(more))[0]!
    assert.deepEqual([p.code, p.path], ['INVALID_DOCUMENT', path], name)
  }

  // '{"a":""}' is 8 characters
  const big = problems(create({ data: { a: 'x'.repeat(999_993) } }))[0]!
  assert.deepEqual([big.code, big.path], ['RESOURCE_LIMIT_EXCEEDED', 'data'])

  assert.equal(
    problems(createSurface(null as never))[0]!.code,
    'INVALID_DOCUMENT',
  )
  const unprintable = {
    get registry(): never {
      throw Object.create(null)
    },
  }
  assert.deepEqual(problems(createSurface(unprintable as never)), [
    {
      code: 'INVALID_DOCUMENT',
      message: 'The surface could not be compiled: unknown error',
    },
  ])
})

test('a stored document is checked as a surface', () => {
  const has = (
    r: ReturnType<typeof createSurface>,
    rule: string,
    nodeId?: string,
  ) => {
    const p = problems(r)
    const hit = p.find(x => x.rule === rule && x.nodeId === nodeId)
    assert.ok(hit, JSON.stringify(p))
    return hit
  }
  const required = surfaceDoc(
    n('l', 'list', {
      repeat: { source: 'tasks' },
      children: [n('f', 'form', { required: true, children: [] })],
    }),
  )
  has(stored(required), 'surface.required', 'f')
  has(stored(surfaceDoc(marker()), { profile: PROFILE }), 'surface.block', 'm')
  const two = surfaceDoc()
  two.pages.push({ ...structuredClone(two.pages[0]!), id: 'b', slug: '/b' })
  two.pages[1]!.root.id = 'broot'
  has(stored(two), 'surface.document')
  has(
    stored(surfaceDoc(n('t', 'box', { props: { track: true } }))),
    'surface.cursor',
    't',
  )
  const dup = has(
    stored(listDoc(), { data: rows(['a', 'A'], ['a', 'B']) }),
    'surface.rowKey',
  )
  assert.deepEqual([dup.code, dup.path], ['INVALID_DOCUMENT', 'tasks.1.id'])
})

test('a host-raised registry depth raises the profile depth ceiling', () => {
  const raised = (depth: number) => {
    const registry = createRegistry({ limits: { depth: 24 } })
    return create({ registry, profile: { ...P, depth } })
  }
  const refused = problems(create({ profile: { ...P, depth: 9 } }))[0]!
  assert.match(refused.message, /depth \(1 to 8\)/)
  assert.ok(raised(20).ok)
  const over = problems(raised(21))[0]!
  assert.deepEqual([over.code, over.path], ['INVALID_DOCUMENT', 'profile'])
  assert.match(over.message, /depth \(1 to 20\)/)

  let tree = n('d12', 'box')
  for (let i = 11; i > 0; i--) tree = n(`d${i}`, 'box', { children: [tree] })
  const registry = createRegistry({ limits: { depth: 24 } })
  const deep = createSurface({
    registry,
    profile: { ...P, depth: 20 },
    look: undefined,
    document: surfaceDoc(tree),
  } as never)
  assert.ok(deep.ok, JSON.stringify(!deep.ok && deep.problems))
})

test('the ceilings hold at creation', () => {
  const at = (elements: number) =>
    stored(listDoc(), { data: three(), profile: { ...P, elements } })
  const p = problems(at(11))[0]!
  assert.deepEqual(
    [p.code, p.path, p.measured, p.message],
    [
      'RESOURCE_LIMIT_EXCEEDED',
      'elements',
      12,
      "elements is 12, the profile's ceiling is 11",
    ],
  )
  assert.ok(at(12).ok)
  const deep = problems(stored(listDoc(), { profile: { ...P, depth: 1 } }))[0]!
  assert.deepEqual([deep.code, deep.path], ['RESOURCE_LIMIT_EXCEEDED', 'depth'])
})

test('merging a patch replaces entries and drops what nothing reaches', () => {
  const full = make({ look: undefined, document: listDoc(), data: three() })
  const state = full.snapshot()
  assert.deepEqual(merge(state, state), state)
  const empty = make().snapshot()
  const merged = merge(state, {
    surface: 's1',
    from: 1,
    v: 2,
    revision: 0,
    nodes: empty.nodes,
  })
  assert.deepEqual(merged, { ...empty, v: 2, css: state.css })
})

const accepted = (surface: Surface, ops: unknown, options?: object) => {
  const r = surface.apply(ops as never, options)
  assert.ok(r.ok, JSON.stringify(r))
  return r
}
const refusal = (surface: Surface, ops: unknown, options?: object) => {
  const held = () => [surface.state(), surface.snapshot()]
  const before = held()
  const r = surface.apply(ops as never, options)
  assert.ok(!r.ok, 'expected a refusal')
  assert.ok(r.problems.length)
  assert.deepEqual(held(), before)
  return r.problems[0]!
}
const ids = (r: ReturnType<typeof accepted>) =>
  Object.keys(r.patch.nodes).sort()
const setText = (id: string, words: string) => ({
  op: 'setText',
  tree: home,
  id,
  text: words,
})
const add = (parent: string, node: object, tree: unknown = home) => ({
  op: 'add',
  tree,
  parent,
  index: 0,
  node,
})
const remove = (id: string) => ({ op: 'remove', tree: home, id })

test('a batch is answered with what changed', () => {
  const surface = make()
  let state = surface.snapshot()
  const step = (ops: unknown) => {
    const r = accepted(surface, ops)
    state = merge(state, r.patch)
    assert.deepEqual(state, { ...surface.snapshot(), from: 0 })
    return r
  }
  const first = step([text('t', 'Hi')])
  assert.deepEqual([first.revision, first.patch.from, first.patch.v], [1, 1, 2])
  assert.deepEqual(ids(first), ['homeroot', 't'])
  assert.ok(first.patch.css)

  const words = step([setText('t', 'Ho')])
  assert.deepEqual(ids(words), ['t'])
  assert.ok(!('css' in words.patch))

  const styled = step([
    text('st', 'Styled', { style: { base: { color: 'brand' } } }),
  ])
  assert.deepEqual(ids(styled), ['homeroot', 'st'])
  assert.ok(styled.patch.css)

  const renamed = step([
    { op: 'setProps', tree: home, id: 't', props: {}, name: 'renamed' },
  ])
  assert.equal(renamed.revision, 4)
  assert.deepEqual(renamed.patch, {
    surface: 's1',
    from: 4,
    v: 4,
    revision: 4,
    nodes: {},
  })
  assert.equal(surface.state().revision, 4)
  assert.equal(surface.snapshot().v, 4)
})

test('a batch is applied whole or not at all', () => {
  const surface = make()
  const p = refusal(surface, [text('a', 'A'), setText('nope', 'x')])
  assert.equal(p.op, 1)
  assert.equal(accepted(surface, [text('a', 'A')]).patch.from, 1)
})

test('what is planned is the request as it was written, not the ops as they read later', () => {
  const surface = make()
  let reads = 0
  const node = {
    id: 'x',
    // writing the request reads it twice; anything that reads it again sees another kind
    get kind() {
      return ++reads > 2 ? 'tool' : 'box'
    },
  }
  accepted(surface, [add('homeroot', node)])
  assert.equal(
    surface.state().document.pages[0]!.root.children![0]!.kind,
    'box',
  )
})

test('a surface patch that adds the first form brings the form base rules', () => {
  const surface = make()
  assert.ok(!(surface.snapshot().css as string).includes('.s-trap'))
  const r = accepted(surface, [
    {
      op: 'insertBlock',
      tree: home,
      parent: 'homeroot',
      index: 0,
      block: 'plainform',
      look: 'default',
      id: 'f',
    },
  ])
  assert.ok(JSON.stringify(r.patch.css).includes('.s-trap'))
  accepted(surface, [text('t', 'Hi')])
  assert.ok((surface.snapshot().css as string).includes('.s-trap'))
})

test('a block is inserted and set in one batch, if the profile lists it', () => {
  const ops = [
    {
      op: 'insertBlock',
      tree: home,
      parent: 'homeroot',
      index: 0,
      block: 'note',
      look: 'default',
      id: 'b',
    },
    {
      op: 'setBlockSetting',
      tree: home,
      id: 'b',
      key: 'heading',
      value: 'Hello',
    },
  ]
  const r = accepted(make(), ops)
  assert.ok(r.patch.nodes.b)
  assert.match(JSON.stringify(r.patch.nodes['b.h']), /Hello/)
  assert.doesNotMatch(JSON.stringify(r.patch), /Write something here\./)

  const p = refusal(make({ profile: { ...P, blocks: [] } }), ops)
  assert.deepEqual(
    [p.code, p.rule, p.nodeId],
    ['POLICY_VIOLATION', 'surface.block', 'b'],
  )
})

test('ops outside the surface are refused', () => {
  const surface = make()
  const op = refusal(surface, [
    { op: 'setRequired', tree: home, id: 'homeroot', required: true },
  ])
  assert.equal(op.code, 'INVALID_OPERATION')
  assert.deepEqual(op.allowed, [
    'add',
    'setProps',
    'setText',
    'setStyle',
    'move',
    'remove',
    'setAction',
    'insertBlock',
    'setBlockSetting',
    'replace',
    'setStates',
    'bindData',
    'reset',
  ])
  const node = { id: 'x', kind: 'box' }
  const page = refusal(surface, [add('homeroot', node, { page: 'x' })])
  assert.deepEqual([page.code, page.path], ['INVALID_OPERATION', 'tree'])
  const header = refusal(surface, [add('header', node, 'header')])
  assert.deepEqual(
    [header.code, header.rule],
    ['POLICY_VIOLATION', 'surface.document'],
  )
  assert.equal(refusal(surface, null).code, 'INVALID_OPERATION')
  const cycle: Record<string, unknown> = { op: 'add' }
  cycle.self = cycle
  const unwritable = refusal(surface, [cycle])
  assert.deepEqual(
    [unwritable.code, unwritable.path, unwritable.message],
    ['INVALID_OPERATION', 'ops', 'The request cannot be written as JSON.'],
  )
  const unreadable = {
    get key(): never {
      throw Object.create(null)
    },
  }
  for (const options of [null, unreadable]) {
    const p = refusal(surface, [text('t', 'x')], options as never)
    assert.deepEqual([p.code, p.path], ['INVALID_OPERATION', 'options'])
  }
})

test('a batch cannot set or lose the required mark', () => {
  const blocked = make({ look: undefined, document: surfaceDoc(marker()) })
  const set = refusal(blocked, [mark('m', true)])
  assert.deepEqual(
    [set.code, set.rule, set.nodeId],
    ['POLICY_VIOLATION', 'surface.required', 'm.fm'],
  )

  const button = n('go', 'button', { props: { label: 'Go' } })
  const surface = make({
    look: undefined,
    document: surfaceDoc(
      n('fm', 'form', { required: true, children: [button] }),
      n('f2', 'form', { children: [] }),
    ),
  })
  const lost = refusal(surface, [remove('fm')])
  assert.deepEqual(
    [lost.code, lost.rule],
    ['POLICY_VIOLATION', 'surface.required'],
  )
  accepted(surface, [remove('f2')])
})

test('the ceilings hold after rows are repeated', () => {
  const list = make({
    look: undefined,
    document: listDoc(),
    data: three(),
    profile: { ...P, elements: 12 },
  })
  const over = refusal(list, [
    add('row', { id: 'more', kind: 'text', props: { runs: [{ text: 'm' }] } }),
  ])
  assert.deepEqual(
    [over.code, over.path, over.measured],
    ['RESOURCE_LIMIT_EXCEEDED', 'elements', 15],
  )

  const surface = make()
  const box = (i: number) =>
    add(i === 1 ? 'homeroot' : `d${i - 1}`, { id: `d${i}`, kind: 'box' })
  accepted(surface, [1, 2, 3, 4, 5, 6, 7].map(box))
  const deep = refusal(surface, [box(8)])
  assert.deepEqual([deep.code, deep.path], ['RESOURCE_LIMIT_EXCEEDED', 'depth'])
})

test('a retry of the latest key returns the first result', () => {
  const surface = make()
  const ops = [text('t', 'Hi')]
  const k = { key: 'k', baseRevision: 0 }
  const first = accepted(surface, ops, k)
  assert.equal(first.revision, 1)
  const kept = structuredClone(first)
  first.patch.nodes = {}
  const again = accepted(surface, ops, k)
  assert.deepEqual(again, kept)
  again.patch.nodes = {}
  assert.deepEqual(accepted(surface, ops, k), kept)

  const other = refusal(surface, [text('u', 'U')], k)
  assert.deepEqual([other.code, other.path], ['KEY_CONFLICT', 'key'])
  assert.equal(
    refusal(surface, ops, { key: 'k', baseRevision: 1 }).code,
    'KEY_CONFLICT',
  )
  const stale = refusal(surface, ops, { key: 'j', baseRevision: 0 })
  assert.deepEqual(
    [stale.code, stale.path, stale.message],
    [
      'REVISION_CONFLICT',
      'baseRevision',
      'The surface is at revision 1, not 0.',
    ],
  )

  accepted(surface, [text('v', 'V')])
  assert.deepEqual(accepted(surface, ops, k), kept)

  accepted(surface, [text('w', 'W')], { key: 'j' })
  assert.equal(refusal(surface, ops, k).code, 'REVISION_CONFLICT')

  const bad = [setText('nope', 'x')]
  const refused = refusal(surface, bad, { key: 'x' })
  assert.deepEqual(refusal(surface, bad, { key: 'x' }), refused)
  accepted(surface, [text('y', 'Y')], { key: 'x' })

  for (const [path, options] of [
    ['key', { key: '' }],
    ['key', { key: 'a'.repeat(201) }],
    ['key', { key: 1 }],
    ['baseRevision', { baseRevision: 1.5 }],
    // the options before the ops, the key before the revision
    ['key', { key: '', baseRevision: 1.5 }],
  ] as const) {
    const p = refusal(surface, ops, options)
    assert.deepEqual([p.code, p.path], ['INVALID_OPERATION', path])
  }
})

test('apply never throws', () => {
  const surface = make({
    links: {
      file: () => {
        throw Object.create(null)
      },
      page: s => s,
    },
  })
  const p = refusal(surface, [
    add('homeroot', {
      id: 'im',
      kind: 'image',
      props: { assetId: 'abc', alt: 'x' },
    }),
  ])
  assert.equal(p.code, 'INVALID_DOCUMENT')
  // a failed change does not leave the surface busy
  accepted(surface, [text('t', 'Hi')])
})

test('apply from inside a change is refused', () => {
  let nested: ReturnType<Surface['apply']> | undefined
  const surface: Surface = make({
    links: {
      file: () => {
        nested ??= surface.apply([text('in', 'In')], { key: 'in' })
        return 'https://x.org/a.png'
      },
      page: s => s,
    },
  })
  const image = { assetId: 'abc', alt: 'x' }
  accepted(
    surface,
    [add('homeroot', { id: 'im', kind: 'image', props: image })],
    { baseRevision: 0 },
  )
  assert.deepEqual(nested, {
    ok: false,
    problems: [
      {
        code: 'INVALID_OPERATION',
        message: 'apply cannot be called while a change is being applied.',
      },
    ],
  })
  assert.equal(surface.state().revision, 1)
  assert.deepEqual(Object.keys(surface.snapshot().nodes), [
    '',
    'homeroot',
    'im',
  ])
  // nothing was recorded for the refused call
  accepted(surface, [text('in', 'In')], { key: 'in' })
})

const set = (surface: Surface, data: unknown) => {
  const r = surface.setData(data as never)
  assert.ok(r.ok, JSON.stringify(r))
  return r
}
const refusedData = (surface: Surface, data: unknown) => {
  const held = () => [surface.state(), surface.snapshot()]
  const before = held()
  const r = surface.setData(data as never)
  assert.ok(!r.ok, 'expected a refusal')
  assert.deepEqual(held(), before)
  return r.problems[0]!
}
const listed = (more: object = {}) =>
  make({ look: undefined, document: listDoc(), data: three(), ...more })
const moved = () => rows(['b', ''], ['a', 'A'], ['c', 'C'])
const untitled = () => rows(['b', ''], ['a', ''], ['c', ''])
const nameOnly = {
  op: 'setProps',
  tree: home,
  id: 'row',
  props: {},
  name: 'renamed',
}

test('setData answers with what changed and keeps the revision', () => {
  const surface = listed()
  const r = set(surface, moved())
  assert.deepEqual([r.revision, r.patch.from, r.patch.v], [0, 1, 2])
  assert.ok(r.patch.nodes.l)
  assert.ok(r.patch.css)

  const same = set(surface, moved())
  assert.deepEqual(same.patch, {
    surface: 's1',
    from: 2,
    v: 2,
    revision: 0,
    nodes: {},
  })
  assert.ok(set(surface, untitled()).patch.css)
  assert.equal(surface.state().revision, 0)
})

test('setLayout redraws for another layout and keeps the revision', () => {
  const document = listDoc()
  const plain =
    document.pages[0]!.root.children![0]!.children![0]!.children![1]!
  plain.hide = { phone: true }
  const surface = listed({ document })
  const r = surface.setLayout('phone')
  assert.ok(r.ok, JSON.stringify(r))
  assert.equal(r.revision, 0)
  assert.equal(surface.state().revision, 0)
  const fresh = make({
    look: undefined,
    document: surface.state().document,
    data: three(),
    profile: { ...P, layout: 'phone' },
  }).snapshot()
  const now = surface.snapshot()
  assert.equal(now.css, fresh.css)
  assert.deepEqual(now.nodes, fresh.nodes)
  assert.notEqual(now.css, listed({ document }).snapshot().css)
  // the profile is kept: a later batch is drawn for the phone too
  const later = make({
    look: undefined,
    document: surface.state().document,
    data: three(),
    profile: { ...P, layout: 'phone' },
  })
  accepted(surface, [text('u', 'U')])
  accepted(later, [text('u', 'U')])
  assert.equal(surface.snapshot().css, later.snapshot().css)
  assert.deepEqual(surface.snapshot().nodes, later.snapshot().nodes)
})

test('setLayout refuses another word and changes nothing', () => {
  const surface = listed()
  const before = [surface.state(), surface.snapshot()]
  for (const layout of ['watch', undefined, 5]) {
    const r = surface.setLayout(layout as never)
    assert.ok(!r.ok, 'expected a refusal')
    assert.deepEqual(
      [r.problems[0]!.code, r.problems[0]!.path],
      ['INVALID_OPERATION', 'layout'],
    )
  }
  assert.deepEqual([surface.state(), surface.snapshot()], before)
})

test('refused rows leave the old rows', () => {
  const surface = listed({ profile: { ...P, elements: 12 } })
  const dup = refusedData(surface, rows(['a', 'A'], ['a', 'B']))
  assert.deepEqual([dup.code, dup.rule], ['INVALID_DOCUMENT', 'surface.rowKey'])
  const cycle: Record<string, unknown> = { rows: {} }
  cycle.self = cycle
  // `undefined` would replace every row with none
  for (const data of [cycle, undefined, null, {}, { rows: [] }]) {
    const p = refusedData(surface, data)
    assert.deepEqual([p.code, p.path], ['INVALID_DOCUMENT', 'data'])
  }
  const big = refusedData(surface, { a: 'x'.repeat(999_993) })
  assert.deepEqual([big.code, big.path], ['RESOURCE_LIMIT_EXCEEDED', 'data'])
  const over = refusedData(surface, rows(['a', 'A'], ['b', 'B'], ['c', 'C']))
  assert.deepEqual(
    [over.code, over.path, over.measured],
    ['RESOURCE_LIMIT_EXCEEDED', 'elements', 13],
  )
  accepted(surface, [nameOnly])
  accepted(surface, [setText('plain', 'y')])
  const { nodes } = surface.snapshot()
  for (const id of ['row~k61', 'row~k62', 'row~k63']) assert.ok(nodes[id], id)
  assert.ok(!nodes['tt~k62'])
})

test('patches with their css fold into the full state', () => {
  const surface = listed()
  let state = surface.snapshot()
  const fold = (r: { patch: typeof state }) => {
    assert.equal(r.patch.from, state.v)
    state = merge(state, r.patch)
    assert.deepEqual(state, surface.snapshot())
  }
  fold(
    accepted(surface, [
      add('row', {
        id: 'st',
        kind: 'text',
        props: { runs: [{ text: 'S' }] },
        style: { base: { color: 'brand' } },
      }),
    ]),
  )
  fold(set(surface, moved()))
  fold(set(surface, untitled()))
  fold(set(surface, three()))
  fold(accepted(surface, [nameOnly]))
})

test('a surface restored from its state and rows draws the same', () => {
  const a = listed()
  accepted(a, [text('t', 'Hi')])
  set(a, moved())
  const { document, revision } = a.state()
  const b = make({ look: undefined, document, revision, data: moved() })
  assert.equal(a.snapshot().v, 3)
  assert.deepEqual(b.snapshot(), { ...a.snapshot(), v: 1 })
  assert.deepEqual(b.state(), a.state())
})

test('nothing a caller keeps reaches the surface', () => {
  const document = listDoc()
  const profile = structuredClone(P)
  const first = three()
  const surface = make({ look: undefined, document, profile, data: first })
  const held = () => structuredClone([surface.state(), surface.snapshot()])
  let before = held()
  document.pages[0]!.root.children = []
  profile.elements = 1
  ;(first.rows.tasks as object[]).push({ id: 'a', title: 'again' })
  surface.state().document.pages[0]!.root.children = []
  assert.deepEqual(held(), before)
  // a change draws again, from what the surface holds
  const patch = accepted(surface, [setText('plain', 'y')]).patch
  assert.ok(surface.snapshot().nodes['tt~k61'])

  const second = moved()
  const r = set(surface, second)
  before = held()
  for (const p of [patch, r.patch]) {
    for (const entry of Object.values(p.nodes)) {
      entry.content.length = 0
      entry.attrs.class = 'changed'
    }
    p.nodes = {}
    p.css = ''
  }
  ;(second.rows.tasks as object[]).push({ id: 'a', title: 'again' })
  assert.deepEqual(held(), before)
  accepted(surface, [setText('plain', 'z')])
  assert.ok(surface.snapshot().nodes['tt~k61'])
})

test('a retry is answered as first sent, after a change that leaves the rows and layout alone', () => {
  const surface = listed()
  const ops = [text('t', 'Hi')]
  const k = { key: 'k', baseRevision: 0 }
  const first = accepted(surface, ops, k)
  accepted(surface, [text('u', 'U')])
  assert.deepEqual(accepted(surface, ops, k), first)
})

test('a replayed key after setData or setLayout is refused as stale, not replayed', () => {
  const stale = (change: (s: Surface) => unknown) => {
    const surface = listed()
    const k = { key: 'k', baseRevision: 0 }
    const ops = [text('t', 'Hi')]
    const first = accepted(surface, ops, k)
    change(surface)
    const again = refusal(surface, ops, k)
    assert.deepEqual(
      [again.code, again.path, again.message],
      [
        'REVISION_CONFLICT',
        'baseRevision',
        `The surface is at revision ${first.revision}, not 0.`,
      ],
    )
    // the key is forgotten: other content under it is not a KEY_CONFLICT either
    assert.equal(
      refusal(surface, [text('u', 'U')], k).code,
      'REVISION_CONFLICT',
    )
  }
  stale(s => set(s, moved()))
  stale(s => assert.ok(s.setLayout('phone').ok))
})

test('the revision limit names what it measured and its limit', () => {
  const max = Number.MAX_SAFE_INTEGER
  const surface = make({
    look: undefined,
    document: surfaceDoc(),
    revision: max,
  })
  const p = refusal(surface, [text('u', 'U')])
  assert.deepEqual(
    [p.code, p.path, p.measured, p.limit],
    ['RESOURCE_LIMIT_EXCEEDED', 'revision', max + 1, max],
  )
})

test('setData and apply refuse each other while one is being applied', () => {
  let inside: (() => unknown) | undefined
  let nested: unknown
  const surface: Surface = make({
    links: {
      file: () => {
        nested ??= inside?.()
        return 'https://x.org/a.png'
      },
      page: s => s,
    },
  })
  const refusedAs = (name: string) => ({
    ok: false,
    problems: [
      {
        code: 'INVALID_OPERATION',
        message: `${name} cannot be called while a change is being applied.`,
      },
    ],
  })
  inside = () => surface.setData(rows())
  accepted(surface, [
    add('homeroot', {
      id: 'im',
      kind: 'image',
      props: { assetId: 'abc', alt: 'x' },
    }),
  ])
  assert.deepEqual(nested, refusedAs('setData'))

  for (const [name, call] of [
    ['apply', () => surface.apply([text('in', 'In')])],
    ['setData', () => surface.setData(rows())],
  ] as const) {
    nested = undefined
    inside = call
    set(surface, rows())
    assert.deepEqual(nested, refusedAs(name))
  }
  assert.equal(surface.state().revision, 1)
  accepted(surface, [text('in', 'In')])
})

test('state() can always be restored: a revision never passes the safe integers', () => {
  const max = Number.MAX_SAFE_INTEGER
  const surface = make({
    look: undefined,
    document: surfaceDoc(),
    revision: max - 1,
  })
  const k = { key: 'k' }
  const last = accepted(surface, [text('t', 'Hi')], k)
  assert.equal(last.revision, max)
  const p = refusal(surface, [text('u', 'U')])
  assert.deepEqual([p.code, p.path], ['RESOURCE_LIMIT_EXCEEDED', 'revision'])
  assert.deepEqual(accepted(surface, [text('t', 'Hi')], k), last)
  const { document, revision } = surface.state()
  assert.ok(stored(document, { revision }).ok)
})

test('too many ops are refused before they are written as JSON', () => {
  const surface = make()
  const planned = plan(
    surface.state().document,
    registry(),
    {
      site: 'surface',
      key: 'surface',
      baseRevision: 0,
      ops: Array.from({ length: 201 }, () => remove('x')) as never,
    },
    undefined,
    P,
  )
  assert.ok(!planned.ok)
  let written = 0
  const ops = Array.from({ length: 201 }, () => ({
    toJSON: () => ++written,
  }))
  assert.deepEqual(refusal(surface, ops), {
    ...planned.problems[0],
    measured: 201,
    limit: 200,
  })
  assert.equal(written, 0)
})

test('data of the wrong shape is told the shape', () => {
  const shape =
    'The data must be { rows: { <source>: [ ... ] } }, with values, if given, an object.'
  const surface = make()
  for (const data of [{}, null, 'x', { rows: [] }]) {
    assert.equal(problems(create({ data }))[0]!.message, shape)
    assert.equal(refusedData(surface, data).message, shape)
  }
  const cycle: Record<string, unknown> = { rows: {} }
  cycle.self = cycle
  for (const data of [cycle, () => 1])
    assert.equal(
      refusedData(surface, data).message,
      'The data must be plain JSON.',
    )
})

test('a fontBase the mount would refuse is refused when the surface is made', () => {
  for (const fontBase of [
    'fonts',
    './fonts',
    '//cdn.test/fonts',
    'data:x',
  ] as const) {
    const r = createSurface({
      registry: registry(),
      profile: P,
      look: structuredClone(LOOK),
      fontBase,
    })
    assert.ok(!r.ok, fontBase)
    assert.equal(r.problems[0]!.path, 'fontBase', fontBase)
  }
  for (const fontBase of ['/f', 'https://cdn.test/fonts']) make({ fontBase })
})

test('a patch carries the font CSS when it changes', () => {
  const document = surfaceDoc()
  document.fonts.push('cat:inter')
  const surface = make({ look: undefined, document, fontBase: '/f' })
  assert.equal(surface.snapshot().fonts, '')
  const used = accepted(surface, [
    text('t', 'Hi', { style: { base: { font: 'cat:inter' } } }),
  ])
  assert.match(used.patch.fonts!, /@font-face\{font-family:"Inter"/)
  assert.equal(used.patch.fonts, surface.snapshot().fonts)
  assert.ok(!('fonts' in accepted(surface, [setText('t', 'Ho')]).patch))
  assert.equal(accepted(surface, [remove('t')]).patch.fonts, '')
})

test('caller mutations to icons or fonts do not reach the surface, and malformed pieces are refused cleanly', () => {
  const icons: Record<string, string> = {
    'set:star':
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M1 1h2"/></svg>',
  }
  const fonts = {
    brand: {
      family: 'Brand',
      kind: 'sans' as const,
      licence: 'OFL',
      source: 'https://example.com/brand',
      files: [{ weight: 400, style: 'normal' as const, file: '400.woff2' }],
    },
  }
  const document = surfaceDoc()
  document.fonts.push('up:brand')
  const surface = make({
    look: undefined,
    document,
    profile: { ...P, kinds: [...P.kinds, 'icon'] },
    icons,
    fonts,
    fontBase: '/fonts/',
  })
  icons['set:star'] =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M9 9h9"/></svg>'
  fonts.brand.family = 'Mutated'
  const r = accepted(surface, [
    add('homeroot', { id: 'ic', kind: 'icon', props: { name: 'set:star' } }),
    text('ft', 'Hi', { style: { base: { font: 'up:brand' } } }),
  ])
  assert.match(JSON.stringify(r.patch.nodes.ic), /M1 1h2/)
  assert.match(r.patch.fonts!, /font-family:"Brand"/)
  assert.doesNotMatch(r.patch.fonts!, /Mutated/)

  for (const pieces of ['bad', [null], [{ id: '' }], [{ id: 1 }]]) {
    const p = problems(create({ pieces }))[0]!
    assert.deepEqual([p.code, p.path], ['INVALID_DOCUMENT', 'pieces'])
  }
})

test('every ceiling refusal carries measured and limit', () => {
  const boxed = add('homeroot', {
    id: 'b',
    kind: 'box',
    children: [{ id: 't', kind: 'text', props: { runs: [{ text: 'x' }] } }],
  })
  const elements = refusal(make({ profile: { ...P, elements: 3 } }), [boxed])
  assert.deepEqual(
    [elements.path, elements.measured, elements.limit],
    ['elements', 5, 3],
  )
  const depth = refusal(make({ profile: { ...P, depth: 2 } }), [boxed])
  assert.deepEqual([depth.path, depth.measured, depth.limit], ['depth', 3, 2])
  const data = refusedData(make(), { a: 'x'.repeat(999_993) })
  assert.deepEqual(
    [data.path, data.measured, data.limit],
    ['data', 1_000_001, 1_000_000],
  )
  const ops = refusal(
    make(),
    Array.from({ length: 201 }, () => setText('homeroot', 'x')),
  )
  assert.deepEqual([ops.path, ops.measured, ops.limit], ['ops', 201, 200])
})

const brand = {
  family: 'Brand',
  kind: 'serif',
  licence: 'OFL',
  source: 'https://example.com/brand',
  files: [{ weight: 400, style: 'normal', file: '400.woff2' }],
}

test('a font given as its font.json draws; one the options cannot copy is refused, as before', () => {
  const look = { ...structuredClone(LOOK), headingFont: 'up:brand' }
  const r = create({ look, fonts: { brand } })
  assert.ok(r.ok)
  assert.match(r.surface.snapshot().css as string, /--s-head:"Brand"/)
  assert.equal(
    create({ look, fonts: { brand: { ...brand, load() {} } } }).ok,
    false,
  )
})

test('a saved surface whose font is missing or cannot be read still opens, in the system font, and nothing of the entry reaches the css', () => {
  const document = make({
    look: { ...structuredClone(LOOK), headingFont: 'up:brand' },
  }).state().document
  document.fonts.push('up:brand')
  const evil = 'Evil"}body{background:url(//evil.example)}'
  // one of a kind that can be read keeps the system font of that kind
  const missing: Record<string, string> = {}
  for (const fonts of [
    undefined,
    {},
    { brand: null },
    { brand: evil },
    { brand: { ...brand, family: evil } },
    { brand: { ...brand, kind: evil } },
    { brand: { ...brand, source: evil } },
    { brand: { ...brand, files: [{ ...brand.files[0], file: evil }] } },
    {
      brand: { ...brand, files: [{ ...brand.files[0], file: 'evil.woff2' }] },
    },
    { brand: { ...brand, files: [{ ...brand.files[0], range: evil }] } },
  ]) {
    const r = create({
      look: undefined,
      document,
      fontBase: '/fonts/',
      fonts,
    } as never)
    assert.ok(r.ok, JSON.stringify(fonts))
    const { fonts: faces, ...rest } = r.surface.snapshot()
    const css = rest.css as string
    const kind = (fonts?.brand as { kind?: string } | null)?.kind
    const head = kind === 'serif' ? 'Georgia' : 'system-ui'
    missing[head] ??= css
    assert.ok(css.includes(`--s-head:${head}`), css)
    assert.doesNotMatch(css, /evil/i)
    assert.deepEqual([css, faces], [missing[head], ''])
  }
})

test('setScheme redraws in another scheme, keeps the revision and the document, and refuses another word', () => {
  const surface = make()
  const was = surface.state()
  const r = surface.setScheme('dark')
  assert.ok(r.ok)
  assert.match(r.patch.nodes['']!.attrs.class!, /\bs-scheme-dark\b/)
  assert.deepEqual(surface.state(), was)
  // it stays through a change of something else
  accepted(surface, [text('t', 'Hi')])
  assert.match(surface.snapshot().nodes['']!.attrs.class!, /\bs-scheme-dark\b/)
  const bad = surface.setScheme('night' as never)
  assert.ok(!bad.ok)
  assert.equal(bad.problems[0]!.path, 'scheme')
})

test('every patch says the revision it draws, and the surface its id, v and revision', () => {
  const surface = listed({ look: undefined, document: listDoc(), revision: 7 })
  assert.deepEqual([surface.id, surface.v, surface.revision], ['s1', 1, 7])
  assert.equal(surface.snapshot().revision, 7)
  assert.equal(accepted(surface, [text('t', 'Hi')]).patch.revision, 8)
  const step = surface.stream().write(JSON.stringify(text('u', 'U')) + '\n')
  assert.deepEqual(
    step.patches.map(p => p.revision),
    [9],
  )
  assert.equal(set(surface, moved()).patch.revision, 9)
  const phone = surface.setLayout('phone')
  assert.ok(phone.ok)
  assert.equal(phone.patch.revision, 9)
  const dark = surface.setScheme('dark')
  assert.ok(dark.ok)
  assert.equal(dark.patch.revision, 9)
  assert.deepEqual([surface.v, surface.revision], [surface.snapshot().v, 9])
  const refusedOne = surface.apply([remove('nothing')] as never)
  assert.equal(refusedOne.ok, false)
  assert.equal(surface.revision, 9)
  assert.throws(() => {
    ;(surface as { revision: number }).revision = 1
  }, TypeError)
})

const said = (id: string, words: string) => ({
  id,
  kind: 'text',
  props: { runs: [{ text: words }] },
})

test('replace makes a surface look like a tree, and keeps what the product marked', () => {
  const surface = make({
    look: undefined,
    document: surfaceDoc(
      n('pay', 'form', {
        required: true,
        children: [n('go', 'button', { props: { label: 'Go' } })],
      }),
      n('t', 'text', { props: { runs: [{ text: 'one' }] } }),
    ),
  })
  const pay = {
    id: 'pay',
    kind: 'form',
    children: [{ id: 'go', kind: 'button', props: { label: 'Go' } }],
  }
  const tree = (...children: object[]) => ({
    op: 'replace',
    id: 'homeroot',
    node: { kind: 'column', children },
  })
  const r = accepted(surface, [tree(pay, said('t', 'two'))])
  // only what differs is sent: `pay` was made without the place a new node gets, which is a style
  assert.deepEqual(ids(r), ['pay', 't'])
  const root = surface.state().document.pages[0]!.root
  assert.deepEqual(
    root.children!.map(c => [c.id, c.required]),
    [
      ['pay', true],
      ['t', undefined],
    ],
  )
  const keep =
    '"pay" must stay on this surface. Keep a block with this id and kind.'
  for (const [why, node] of [
    ['left out', tree(said('t', 'two'))],
    ['of another kind', tree({ ...pay, kind: 'column' })],
  ] as const) {
    const p = refusal(surface, [node])
    assert.deepEqual(
      [p.rule, p.nodeId, p.message],
      ['surface.required', 'pay', keep],
      why,
    )
  }
  const marked = refusal(surface, [
    tree({ ...said('t', 'x'), required: true }, pay),
  ])
  assert.deepEqual(
    [marked.code, marked.path],
    ['INVALID_OPERATION', 'node.children.0.required'],
  )
  const released = refusal(surface, [tree({ ...pay, required: false })])
  assert.deepEqual(
    [released.code, released.path],
    ['INVALID_OPERATION', 'node.children.0.required'],
  )
  // the final tree is held to the profile, as after `add`
  assert.equal(
    refusal(surface, [
      tree(pay, { id: 'x', kind: 'icon', props: { name: 'star' } }),
    ]).rule,
    'surface.kind',
  )
  assert.equal(
    refusal(surface, [tree(pay, { id: 'm', kind: 'island' })]).rule,
    'surface.island',
  )
  assert.deepEqual(surface.state().document.pages[0]!.root, root)
})

test('setStates and bindData change a block that exists, and are judged as a surface', () => {
  const surface = listed()
  accepted(surface, [
    {
      op: 'setStates',
      id: 'row',
      state: [{ name: 'wide', values: 'on-off', initial: 'on' }],
    },
  ])
  assert.equal(surface.snapshot().nodes['row~k61']!.attrs['data-s-wide'], 'on')
  accepted(surface, [
    {
      op: 'bindData',
      id: 'plain',
      showIf: { from: 'item', field: 'title' },
    },
  ])
  assert.ok(surface.snapshot().nodes['plain~k61'])
  assert.ok(!surface.snapshot().nodes['plain~k62'])
  assert.equal(
    refusal(surface, [
      {
        op: 'setStates',
        id: 'plain',
        on: [{ on: 'hover', do: { toggle: 'wide' } }],
      },
    ]).rule,
    'surface.trigger',
  )
  // rows a person can use still need a key
  assert.equal(
    refusal(surface, [{ op: 'bindData', id: 'l', repeat: { source: 'loose' } }])
      .rule,
    'surface.rowKey',
  )
})

const act = (name: string, more: object = {}) => ({
  name,
  description: `Do ${name}`,
  ...more,
})
const put = (id: string, kind: string, more: object = {}) => ({
  op: 'add',
  parent: 'homeroot',
  index: 0,
  node: { id, kind, ...more },
})
const words = (label: string) => ({ props: { label } })

test('an action sits on what a person can use, and every other place or shape is refused with a sentence', () => {
  const surface = make()
  accepted(surface, [
    put('q', 'field', {
      props: { input: 'search', label: 'Search', key: 'q' },
      action: act('search'),
    }),
    put('b', 'button', {
      ...words('Garlic'),
      action: act('got', { value: 'garlic' }),
    }),
    put('d', 'details', { props: { summary: 'More' }, action: act('more') }),
    put('tabs', 'column', {
      state: [{ name: 'tab', values: ['a', 'b'], initial: 'a' }],
      action: act('tab'),
      children: [],
    }),
  ])
  const only =
    'Only a form, a button, a field, a details or a block with a state can have an action.'
  const shape =
    'An action is a name, a plain-text description and, on a button, a value or moves.'
  const long = "An action's value is a text of 1 to 200 characters."
  const own =
    "Only a button's action has a value. A field and a state report their own."
  for (const [node, message, path] of [
    [
      put('x', 'text', { props: { runs: [{ text: 'x' }] }, action: act('a') }),
      only,
      'action',
    ],
    [put('x', 'column', { action: act('a'), children: [] }), only, 'action'],
    [
      put('x', 'button', { ...words('x'), action: act('a', { more: 1 }) }),
      shape,
      'action',
    ],
    [
      put('x', 'button', {
        ...words('x'),
        action: JSON.parse(
          '{"name":"a","description":"b","__proto__":{"value":"x"}}',
        ),
      }),
      undefined,
      undefined,
    ],
    [
      put('x', 'field', {
        props: { label: 'x', key: 'x' },
        action: act('a', { value: 'v' }),
      }),
      own,
      'action.value',
    ],
    ...['', 'x'.repeat(201), 5, null, 'half \ud83d'].map(
      value =>
        [
          put('x', 'button', { ...words('x'), action: act('a', { value }) }),
          long,
          'action.value',
        ] as const,
    ),
    [
      put('x', 'field', { props: { label: 'x', key: 'x' } }),
      'Nothing uses this field: put it in a form, or give it an action.',
      undefined,
    ],
  ] as const) {
    const p = refusal(surface, [node])
    if (message) assert.equal(p.message, message, JSON.stringify(node))
    if (path) assert.equal(p.path, path)
  }
  // what looks like markup or an address is only text
  for (const value of [
    '<img src=x onerror=alert(1)>',
    'javascript:alert(1)',
    '__proto__',
    'x'.repeat(200),
  ]) {
    accepted(surface, [
      { op: 'setAction', id: 'b', action: act('got', { value }) },
    ])
    assert.equal(surface.snapshot().newer!.b!.attrs.value, value)
  }
})

test('the actions on show say what each event will carry, and a patch has them when they changed', () => {
  const surface = make({ pieces: [], profile: { ...P, elements: 160 } })
  assert.deepEqual(surface.actions(), [])
  assert.ok(!('actions' in surface.snapshot()))
  const { patch } = accepted(surface, [
    put('fm', 'form', {
      action: act('order'),
      children: [
        {
          id: 'size',
          kind: 'field',
          props: {
            input: 'select',
            key: 'size',
            label: 'Size',
            options: [
              { value: 's', label: 'Small' },
              { value: 'l', label: 'Large' },
            ],
          },
        },
        {
          id: 'n',
          kind: 'field',
          props: {
            input: 'number',
            key: 'n',
            label: 'How many',
            min: 1,
            max: 9,
            required: true,
          },
        },
        {
          id: 'yes',
          kind: 'field',
          props: {
            input: 'checkbox',
            key: 'yes',
            label: 'I agree',
            required: true,
          },
        },
        { id: 'go', kind: 'button', props: { label: 'Go' } },
      ],
    }),
    put('b', 'button', {
      ...words('Garlic'),
      action: act('got', { value: 'garlic' }),
    }),
    put('p', 'button', { ...words('Plain'), action: act('plain') }),
    put('q', 'field', {
      props: { input: 'search', label: 'Search' },
      action: act('search'),
    }),
    put('ok', 'field', {
      props: { input: 'checkbox', label: 'I agree too', required: true },
      action: act('ok'),
    }),
    put('d', 'details', { props: { summary: 'More' }, action: act('more') }),
  ])
  const list = surface.actions()
  assert.deepEqual(patch.actions, list)
  assert.deepEqual(surface.snapshot().actions, list)
  assert.deepEqual(
    list.map(a => a.node),
    ['d', 'ok', 'q', 'p', 'b', 'fm'],
  )
  const of = (id: string) => list.find(a => a.node === id)!
  assert.deepEqual(of('p'), {
    node: 'p',
    name: 'plain',
    description: 'Do plain',
  })
  assert.deepEqual(of('b').input, {
    type: 'object',
    properties: {
      value: { type: 'string', description: 'Garlic', enum: ['garlic'] },
    },
    required: ['value'],
  })
  assert.deepEqual(of('q').input, {
    type: 'object',
    properties: { value: { type: 'string', description: 'Search' } },
  })
  assert.deepEqual(of('d').input!.properties, {
    state: { type: 'string', description: 'What changed.', enum: ['open'] },
    value: {
      type: 'string',
      description: 'What it changed to.',
      enum: ['on', 'off'],
    },
  })
  const form = of('fm').input!
  assert.deepEqual(Object.keys(form.properties), ['size', 'n'])
  assert.deepEqual(form.required, ['n'])
  assert.deepEqual(
    [form.properties.n!.minimum, form.properties.n!.maximum],
    [1, 9],
  )
  // only the visitor ticks a box that must be ticked
  assert.equal(
    form.description,
    'Only the visitor can set, on the page: "I agree".',
  )
  assert.deepEqual(of('ok').input, {
    type: 'object',
    description: 'Only the visitor can set, on the page: "I agree too".',
    properties: {},
  })
  // a copy: the caller's change is not the surface's
  list[0]!.name = 'other'
  assert.equal(surface.actions()[0]!.name, 'more')
  // nothing drawn changes, and the drawn state goes up all the same
  const said = accepted(surface, [
    {
      op: 'setAction',
      id: 'p',
      action: { name: 'plain', description: 'Other words' },
    },
  ]).patch
  assert.deepEqual([said.nodes, said.v], [{}, said.from + 1])
  assert.equal(said.actions!.length, 6)
  assert.ok(!('actions' in accepted(surface, [text('t', 'x')]).patch))
  assert.equal(
    accepted(surface, [put('z', 'button', { ...words('z'), action: act('z') })])
      .patch.actions!.length,
    7,
  )
})

test('a repeated block is one action, whatever its rows', () => {
  const surface = make({
    look: undefined,
    document: surfaceDoc(
      n('l', 'list', {
        repeat: { source: 'tasks' },
        children: [
          n('row', 'box', {
            children: [n('b', 'button', { ...words('Go'), action: act('go') })],
          }),
        ],
      }),
    ),
    data: rows(['1', 'A'], ['2', 'B']),
  })
  assert.deepEqual(
    surface.actions().map(a => a.node),
    ['b'],
  )
})

test('a box that must be ticked is ticked by the person alone', () => {
  const surface = make()
  const box = (props: object) =>
    put('yes', 'field', {
      props: { input: 'checkbox', label: 'I agree', required: true, ...props },
      action: act('yes'),
    })
  const only =
    'Only the visitor ticks a required box: remove checked, or make the box not required.'
  const p = refusal(surface, [box({ checked: true })])
  assert.deepEqual(
    [p.rule, p.path, p.message],
    ['surface.consent', 'props.checked', only],
  )
  assert.equal(
    refusal(surface, [box({ input: 'switch', checked: true })]).message,
    only,
  )
  accepted(surface, [box({})])
  assert.equal(
    refusal(surface, [{ op: 'setProps', id: 'yes', props: { checked: true } }])
      .message,
    only,
  )
  accepted(surface, [
    { op: 'setProps', id: 'yes', props: { checked: true, required: false } },
  ])
})

test('reset puts back what a person changed: which rows, at which drawn state, and what holds nothing', () => {
  const surface = make({
    data: rows(['rye', 'Rye'], ['__proto__', 'P']),
  })
  accepted(surface, [
    text('title', 'Title'),
    put('q', 'field', { props: { label: 'Q', key: 'q' }, action: act('q') }),
    put('l', 'list', {
      repeat: { source: 'tasks' },
      children: [
        {
          id: 'row',
          kind: 'column',
          children: [
            {
              id: 'done',
              kind: 'field',
              props: { input: 'checkbox', label: 'Done' },
              action: act('done'),
            },
          ],
        },
      ],
    }),
    put('gone', 'field', {
      props: { label: 'G', key: 'g' },
      action: act('g'),
      style: { base: { hidden: true } },
    }),
  ])
  const before = surface.v
  const one = accepted(surface, [{ op: 'reset', id: 'done', row: 'rye' }], {
    key: 'k',
  })
  const id = 'done~k727965'
  assert.deepEqual(
    [
      one.patch.reset,
      one.patch.nodes,
      one.patch.from,
      one.patch.v,
      one.revision,
    ],
    [{ [id]: before + 1 }, {}, before, before + 1, 2],
  )
  // a retry answers with the same patch and puts nothing back again
  assert.deepEqual(
    accepted(surface, [{ op: 'reset', id: 'done', row: 'rye' }], { key: 'k' }),
    one,
  )
  // every row, one of them named as a prototype
  const all = accepted(surface, [{ op: 'reset', id: 'done' }]).patch
  assert.deepEqual(Object.keys(all.reset!), [id, 'done~k5f5f70726f746f5f5f'])
  assert.equal(
    accepted(surface, [{ op: 'reset', id: 'done', row: '__proto__' }]).patch.v,
    all.v + 1,
  )
  // with the new value, in one batch
  const both = accepted(surface, [
    { op: 'setProps', id: 'q', props: { value: 'new' } },
    { op: 'reset', id: 'q' },
  ]).patch
  assert.deepEqual(
    [Object.keys(both.nodes), both.reset],
    [['q'], { q: both.v }],
  )
  // a full state has them all, while they are drawn
  assert.deepEqual(
    Object.keys(surface.snapshot().reset!).sort(),
    [id, 'done~k5f5f70726f746f5f5f', 'q'].sort(),
  )
  assert.ok(surface.setData(rows(['oat', 'Oat'])).ok)
  assert.deepEqual(Object.keys(surface.snapshot().reset!), ['q'])
  for (const [op, message, path] of [
    [
      { op: 'reset', id: 'title' },
      'reset needs a field, a form, a details, a block with a state or a button that moves its row: "title" holds nothing a person can change.',
      'id',
    ],
    [
      { op: 'reset', id: 'done', row: 'rye' },
      '"done" has no row "rye".',
      'row',
    ],
    [{ op: 'reset', id: 'q', row: 'rye' }, '"q" has no row "rye".', 'row'],
    [{ op: 'reset', id: 'nope' }, 'No node "nope".', 'id'],
    [{ op: 'reset', id: '__proto__' }, 'No node "__proto__".', 'id'],
    [{ op: 'reset', id: 5 }, 'The id must be a string.', 'id'],
    [{ op: 'reset', id: 'q', row: {} }, 'The row must be a string.', 'row'],
  ] as const) {
    const p = refusal(surface, [op])
    assert.deepEqual(
      [p.code, p.message, p.path, p.op],
      ['INVALID_OPERATION', message, path, 0],
    )
  }
  // no document change, and a restored surface starts with none
  const { document, revision } = surface.state()
  assert.ok(
    !('reset' in make({ look: undefined, document, revision }).snapshot()),
  )
  // rows that are not there yet hold nothing to put back
  assert.ok(surface.setData(rows()).ok)
  assert.ok(
    !('reset' in accepted(surface, [{ op: 'reset', id: 'done' }]).patch),
  )
})

test('reset goes through a stream', () => {
  const surface = make()
  accepted(surface, [
    put('q', 'field', { props: { label: 'Q', key: 'q' }, action: act('q') }),
  ])
  const { lines, patches } = surface.stream().write('{"op":"reset","id":"q"}\n')
  assert.ok(lines[0]!.ok)
  assert.ok(patches[0]!.reset)
})

test('onChange hears every change that was kept, once, and what it does or throws undoes none', () => {
  const heard: unknown[] = []
  let act: (() => void) | undefined
  const surface = make({
    onChange: c => {
      heard.push(c)
      act?.()
    },
  })
  const said = (c: { ok: boolean }) => {
    assert.ok(c.ok)
    assert.equal(heard.length, 1)
    assert.equal(heard.pop(), c)
  }
  const one = surface.apply([text('t', 'x')], { key: 'k' })
  said(one)
  assert.ok(surface.apply([text('t', 'x')], { key: 'k' }).ok)
  assert.ok(!surface.apply([remove('nope')] as never).ok)
  assert.ok(!surface.setLayout('wide' as never).ok)
  assert.deepEqual(heard, [])
  said(surface.setData({ rows: {} }))
  said(surface.setLayout('phone'))
  said(surface.setScheme('dark'))
  const { patches } = surface
    .stream()
    .write(`${JSON.stringify({ op: 'remove', id: 't' })}\n`)
  assert.equal(heard.length, 1)
  assert.deepEqual(
    (heard.pop() as unknown as { patch: unknown }).patch,
    patches[0],
  )
  // it reads the new state, and may make a change of its own
  act = () => {
    act = undefined
    assert.equal(surface.state().revision, 3)
    assert.ok(surface.apply([text('b', 'y')]).ok)
  }
  assert.ok(surface.apply([text('a', 'x')]).ok)
  assert.deepEqual([surface.revision, heard.length], [4, 2])
  // a throw is the product's to see; the change stands
  act = () => {
    throw new Error('mine')
  }
  const later: (() => void)[] = []
  const real = globalThis.queueMicrotask
  globalThis.queueMicrotask = f => void later.push(f)
  try {
    assert.ok(surface.apply([remove('a')] as never).ok)
  } finally {
    globalThis.queueMicrotask = real
  }
  assert.equal(later.length, 1)
  assert.throws(later[0]!, /^Error: mine$/)
  assert.equal(surface.revision, 5)
  const bad = createSurface({
    registry: registry(),
    profile: P,
    look: LOOK,
    onChange: 'x' as never,
  })
  assert.ok(!bad.ok)
  assert.deepEqual(
    [bad.problems[0]!.message, bad.problems[0]!.path],
    ['onChange must be a function.', 'onChange'],
  )
})

test('a button moves its row only where a row has a key', () => {
  const grip = (more: object = {}) => ({
    id: 'grip',
    kind: 'button',
    props: { label: 'Move' },
    action: act('order', { moves: 'row', ...more }),
  })
  const list = (button: object, repeat: object = { source: 'tasks' }) =>
    put('l', 'list', {
      repeat,
      children: [{ id: 'row', kind: 'row', children: [button] }],
    })
  const surface = make({ data: rows(['1', 'A'], ['2', 'B']) })
  accepted(surface, [list(grip())])
  const { attrs } = surface.snapshot().newer!['grip~k31']!
  assert.deepEqual(
    [attrs['data-move'], attrs['aria-pressed'], attrs['data-a']],
    ['', 'false', 'order'],
  )
  assert.deepEqual(Object.keys(surface.actions()[0]!.input!.properties), [
    'after',
    'before',
  ])
  assert.deepEqual(
    accepted(surface, [{ op: 'reset', id: 'grip', row: '2' }]).patch.reset,
    { 'grip~k32': surface.v },
  )
  const keyed =
    'Rows that can be used need a top-level, ungrouped repeat over a source with a key.'
  const fresh = () => make({ data: rows(['1', 'A']) })
  for (const [op, message, path] of [
    [
      put('x', 'button', { ...words('x'), action: act('a', { moves: 'row' }) }),
      keyed,
      'action.moves',
    ],
    [list(grip(), { source: 'loose' }), keyed, 'repeat'],
    [
      list(grip({ moves: 'column' })),
      'moves is "row", or leave it out.',
      'action.moves',
    ],
    [
      list(grip({ value: 'x' })),
      'A button that moves its row reports the row, so it has no value. Remove value.',
      'action.value',
    ],
    [
      list({
        id: 'q',
        kind: 'field',
        props: { label: 'q' },
        action: act('a', { moves: 'row' }),
      }),
      "Only a button's action has a value. A field and a state report their own.",
      'action.moves',
    ],
  ] as const) {
    const p = refusal(fresh(), [op])
    assert.deepEqual([p.message, p.path], [message, path])
  }
})

test('a surface holds an island the page draws, only one its profile lists, and nothing else of an island', () => {
  const surface = trip()
  const add = (node: object) => put('m', 'island', node)
  const map = (settings?: object) => {
    const node: Record<string, unknown> = { ...mapNode(settings) }
    delete node.id
    delete node.kind
    return node
  }
  accepted(surface, [add(map())])
  const { nodes, newer } = surface.snapshot()
  assert.equal(newer!.m!.attrs['data-i'], 'map')
  assert.deepEqual(JSON.parse(newer!.m!.attrs['data-i-c']!), {
    places: 'louvre',
    zoom: 13,
  })
  assert.deepEqual(nodes.m!.content, [
    { tag: 'div', attrs: {}, content: [{ id: 'mf' }] },
  ])
  assert.deepEqual(newer!.m!.content, [
    { tag: 'slot', attrs: { name: 'i-m' }, content: [{ id: 'mf' }] },
  ])
  const island = (props: object) => add({ props })
  const listed =
    'A surface cannot have an island its profile does not list. Use one of the allowed islands.'
  for (const [op, message, path] of [
    [island({ island: 'other' }), listed, 'props.island'],
    [island({ island: '__proto__' }), listed, 'props.island'],
    [
      island({ island: 'map', settings: { nope: 1 } }),
      'Island "map" has no setting "nope".',
      'props.settings.nope',
    ],
    [
      island({ island: 'map', run: 'in-page' }),
      'The host draws it, so it has no run: remove run.',
      'props.run',
    ],
    [
      put('l', 'list', {
        repeat: { source: 'tasks' },
        children: [{ id: 'row', kind: 'box', children: [mapNode()] }],
      }),
      'A surface cannot have an island in repeated rows. Move it out of them.',
      'kind',
    ],
  ] as const) {
    const p = refusal(trip(), [op])
    assert.deepEqual([p.message, p.path], [message, path])
  }
  assert.deepEqual(refusal(trip(), [island({ island: 'other' })]).allowed, [
    'map',
  ])
  for (const settings of [
    { zoom: 99 },
    { zoom: 'x' },
    { places: { a: 1 } },
    { places: 'x'.repeat(501) },
    { more: { url: 'javascript:alert(1)' } },
    JSON.parse('{"__proto__":{"zoom":1}}') as object,
  ])
    refusal(trip(), [add(map(settings))])
  // markup in a text is only text
  accepted(trip(), [add(map({ places: '<img onerror=alert(1)>' }))])
  // the text for the model is what it is without: the product says what it draws
  const r = registry()
  const without = describeSurface(r, P)
  r.use(TRIP)
  assert.deepEqual(describeSurface(r, { ...P, islands: ['map'] }), without)
  // no profile that lists it, no island: the sentence of before
  assert.equal(
    refusal(make(), [add(map())]).message,
    'A surface cannot have an island. Use one of the allowed kinds.',
  )
  for (const [r, islands] of [
    [registry(), ['map']],
    [registry(), ['stock']],
    [registry(), [5]],
    [registry(), 'map'],
  ] as const) {
    const bad = createSurface({
      registry: r,
      profile: { ...P, islands: islands as never },
      look: LOOK,
    })
    assert.ok(!bad.ok)
    assert.equal(bad.problems[0]!.code, 'INVALID_DOCUMENT')
    assert.match(bad.problems[0]!.path!, /^profile/)
  }
})

test('200 rows with a tick and an icon are drawn and patched, and every answer has the count a refusal gives', () => {
  const list = surfaceDoc(
    n('l', 'list', {
      repeat: { source: 'tasks' },
      children: [
        n('row', 'row', {
          children: [
            n('tick', 'button', { props: { label: 'Done', icon: 'check' } }),
            n('name', 'text', {
              props: {
                runs: [{ text: '', bind: { from: 'item', field: 'title' } }],
              },
            }),
            n('note', 'text', { props: { runs: [{ text: 'x' }] } }),
          ],
        }),
      ],
    }),
  )
  const many = (count: number) =>
    rows(
      ...Array.from({ length: count }, (_, i): [string, string] => [
        `k${i}`,
        `Row ${i}`,
      ]),
    )
  const at = (elements: number, data = many(200)) =>
    createSurface({
      registry: registry(),
      profile: { ...P, elements },
      document: list,
      data,
    })
  const r = at(1500)
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  const { elements, depth } = r.surface.state()
  assert.ok(elements > 1200 && elements <= 1500, String(elements))
  const small = at(elements - 1)
  assert.ok(!small.ok && small.problems[0]!.measured === elements)
  const text = accepted(r.surface, [setText('note', 'y')])
  assert.deepEqual([text.elements, text.depth], [elements, depth])
  assert.equal(ids(text).length, 200)
  const fewer = set(r.surface, many(199))
  assert.ok(fewer.elements < elements)
  assert.equal(r.surface.state().elements, fewer.elements)
  for (const c of [r.surface.setLayout('phone'), r.surface.setScheme('dark')])
    assert.ok(c.ok && c.elements === fewer.elements && c.depth === depth)
})

const face = (more: object = {}) => ({
  family: 'Literata',
  kind: 'serif',
  licence: 'OFL-1.1',
  source: 'https://fonts.google.com/specimen/Literata',
  files: [{ weight: [200, 900], style: 'normal', file: '200-900.woff2' }],
  ...more,
})
const withFont = (ref: string) => {
  const doc = surfaceDoc(
    n('t', 'text', { props: { runs: [{ text: 'x' }] } }),
  ) as SiteDocument
  doc.fonts = [ref] as never
  doc.look = { ...doc.look, headingFont: ref as never }
  return doc
}
const noted = (options: object) => {
  const r = createSurface({
    registry: registry(),
    profile: { ...P, kinds: [...new Set([...P.kinds, 'icon', 'details'])] },
    ...options,
  } as never)
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return {
    surface: r.surface,
    told: r.notices?.map(x => [x.path, x.message]),
  }
}

test('a font or an icon that cannot be drawn is a notice, and the surface opens', () => {
  assert.deepEqual(noted({ document: withFont('up:averia') }).told, [
    [
      'fonts.averia',
      'The font "up:averia" is used and is not in fonts, so the system font is drawn. Pass its font.json as fonts.averia, with fontBase.',
    ],
  ])
  const bad = noted({
    document: withFont('up:literata'),
    fontBase: '/f',
    fonts: {
      literata: face({
        files: [{ weight: 400, style: 'normal', file: 'literata.woff2' }],
      }),
    },
  })
  assert.deepEqual(bad.told, [
    [
      'fonts.literata.files.0.file',
      'The file name "literata.woff2" is not one Culm reads: write the weights, for example 200-900.woff2 or 400-italic.woff2. The system font is drawn.',
    ],
  ])
  assert.match(bad.surface.snapshot().css as string, /--s-head:Georgia/)
  assert.deepEqual(noted({ document: withFont('cat:inter') }).told, [
    [
      'fontBase',
      'The font "cat:inter" is used and there is no fontBase, so its file is not loaded.',
    ],
  ])
  assert.match(
    noted({ document: withFont('up:My_Font') }).told![0]![1]!,
    /only lower case letters/,
  )
  const good = { fontBase: '/f', fonts: { literata: face() } }
  assert.equal(
    noted({ document: withFont('up:literata'), ...good }).told,
    undefined,
  )
  // each kind of bad entry opens, and names its field
  const file = { weight: 400, style: 'normal', file: '400.woff2' }
  for (const [path, entry] of [
    ['', null],
    ['', []],
    ['.family', face({ family: 'Émile' })],
    ['.kind', face({ kind: 'slab' })],
    ['.licence', face({ licence: '' })],
    ['.source', face({ source: 'here' })],
    ['.files', face({ files: [] })],
    ['.files.0', face({ files: [3] })],
    ['.files.1.weight', face({ files: [file, { ...file, weight: [9, 1] }] })],
    ['.files.0.style', face({ files: [{ ...file, style: 'slanted' }] })],
    ['.files.0.range', face({ files: [{ ...file, range: 'latin' }] })],
  ] as const) {
    const { told } = noted({
      document: withFont('up:literata'),
      fontBase: '/f',
      fonts: { literata: entry },
    })
    assert.equal(told?.length, 1, path)
    assert.equal(told[0]![0], `fonts.literata${path}`)
    assert.match(told[0]![1]!, /The system font is drawn\.$/)
  }
})

test('a notice is told once, by the change that brings it, a line of a stream too, and not by one that is refused', () => {
  const heard: unknown[] = []
  const { surface, told } = noted({
    document: surfaceDoc(),
    onChange: (c: { notices?: unknown }) => heard.push(c.notices),
  })
  assert.equal(told, undefined)
  const icon = (id: string, name: string) => ({
    op: 'add',
    parent: 'homeroot',
    index: 0,
    node: { id, kind: 'icon', props: { name } },
  })
  const foo = {
    code: 'UNSUPPORTED_CAPABILITY',
    nodeId: 'a',
    path: 'props.name',
    message:
      'There is no drawing for the icon "foo" here, or it cannot be read. Pass it in icons.',
  }
  const refusedOne = surface.apply([
    icon('a', 'foo'),
    remove('nothing'),
  ] as never)
  assert.equal(refusedOne.ok, false)
  const first = accepted(surface, [icon('a', 'foo')], { key: 'k1' })
  assert.deepEqual(first.notices, [foo])
  // a retry gets the answer it missed
  assert.deepEqual(
    accepted(surface, [icon('a', 'foo')], { key: 'k1' }).notices,
    [foo],
  )
  assert.equal(accepted(surface, [icon('b', 'foo')]).notices, undefined)
  assert.deepEqual(heard, [[foo], undefined])
  for (const spelling of ['core', 'outline'] as const) {
    const s = surface.stream({ spelling })
    const line =
      spelling === 'core'
        ? JSON.stringify(icon('c', 'bar'))
        : 'button.d "Go" icon=bar'
    const lines = [...s.write(`${line}\n`).lines, ...s.close().lines]
    assert.ok(lines[0]!.ok, JSON.stringify(lines))
    assert.equal(lines[0]!.notices?.length, 1, spelling)
  }
  const { told: summary } = noted({
    document: surfaceDoc(
      n('d', 'details', {
        props: { summary: 'x', summaryIcon: { name: 'a:foo' } },
        children: [],
      }),
    ),
  })
  assert.deepEqual(summary?.[0]?.[0], 'props.summaryIcon.name')
})

test('a missing drawing takes no link and no button away: its words stand in its place', () => {
  const url = 'https://e.org/a/'
  const { surface, told } = noted({
    document: surfaceDoc(
      n('a', 'icon', { props: { name: 'foo', label: 'Write', link: { url } } }),
      n('b', 'icon', { props: { name: 'foo', link: { url } } }),
      n('c', 'icon', { props: { name: 'foo', link: { email: 'a@b.org' } } }),
      n('d', 'button', { props: { icon: 'foo', iconOnly: true, label: 'Go' } }),
      n('e', 'button', {
        props: { icon: 'foo', iconOnly: true, label: '', tip: 'Open it' },
      }),
      n('f', 'button', { props: { icon: 'foo', iconOnly: true, label: '' } }),
      n('g', 'icon', { props: { name: 'foo' } }),
      n('h', 'box', {
        props: { link: { url } },
        children: [
          n('hr', 'row', {
            children: [
              n('hi', 'icon', { props: { name: 'foo', label: 'Help' } }),
            ],
          }),
        ],
      }),
      n('i', 'box', { props: { link: { url } }, children: [] }),
    ),
  })
  assert.equal(told?.length, 2)
  const { nodes } = surface.snapshot()
  const drawn = (id: string) => [
    nodes[id]?.tag,
    nodes[id]?.content,
    nodes[id]?.attrs['aria-label'],
  ]
  assert.deepEqual(drawn('a'), ['a', ['Write'], undefined])
  assert.equal(nodes.a!.attrs.href, url)
  assert.deepEqual(drawn('b'), ['a', ['e.org/a'], undefined])
  assert.deepEqual(drawn('c'), ['a', ['a@b.org'], undefined])
  assert.deepEqual(drawn('d'), ['button', ['Go'], undefined])
  assert.deepEqual(drawn('e'), ['button', ['Open it'], undefined])
  assert.deepEqual(drawn('f'), ['button', ['foo'], undefined])
  assert.equal(nodes.g, undefined)
  // a linked box around one shows its words; one that was empty stays empty
  assert.deepEqual(drawn('h'), ['a', [{ id: 'hr' }, 'Help'], undefined])
  assert.deepEqual(drawn('i'), ['a', [], undefined])
})

test('five rows have five descriptions from their data, and a new title changes that row alone', () => {
  const surface = make()
  const added = surface.apply([
    {
      op: 'add',
      tree: home,
      parent: 'homeroot',
      index: 0,
      node: {
        id: 'l',
        kind: 'list',
        repeat: { source: 'tasks' },
        children: [
          {
            id: 'b',
            kind: 'box',
            bind: { tip: { from: 'item', field: 'title' } },
          },
        ],
      },
    },
  ] as never)
  assert.ok(added.ok, JSON.stringify(added))
  const five = (third: string) =>
    rows(['a', 'A'], ['b', 'B'], ['c', third], ['d', 'D'], ['e', 'E'])
  const first = set(surface, five(''))
  assert.match(surface.snapshot().css as string, /\[data-tip\]/)
  const tips = (nodes: object) =>
    [...JSON.stringify(nodes).matchAll(/"data-tip":"(.)"/g)].map(m => m[1])
  assert.deepEqual(tips(first.patch.nodes).sort(), ['A', 'B', 'D', 'E'])
  assert.deepEqual(tips(set(surface, five('C')).patch.nodes), ['C'])
})

test('no address reaches the page through the settings of an island it draws, whichever way they come', () => {
  const addresses = [
    'https://evil.test/x.png',
    'javascript:alert(1)',
    '//evil.test/x',
    'data:image/svg+xml,<svg/>',
    '/x.png',
    '../x',
    '',
  ]
  const bad: [key: string, value: unknown][] = [
    ...addresses.map((v): [string, unknown] => ['pin', v]),
    ['pin', { file: 'photo' }],
    ...addresses.map((v): [string, unknown] => ['more', v]),
    ...addresses.map((v): [string, unknown] => ['more', { file: v }]),
    ...addresses.map((v): [string, unknown] => ['line', v]),
    ['line', 'var(--x)'],
    ['line', '__proto__'],
    ['line', 'url(x)'],
    ['line', 'u\\72l(//evil.test)'],
    ['line', 'image-set("x" 1x)'],
  ]
  const good = {
    pin: 'photo_1',
    more: { file: 'photo_1' },
    line: '#00000080',
  }
  const holding = trip()
  accepted(holding, [put('m', 'island', { props: mapNode(good).props })])
  const stored = holding.state().document
  for (const [key, value] of bad) {
    const settings = { ...good, [key]: value }
    const props = { island: 'map', settings }
    for (const [how, surface, op] of [
      ['add', trip(), put('m', 'island', { props })],
      ['setProps', holding, { op: 'setProps', id: 'm', props: { settings } }],
      [
        'replace',
        holding,
        { op: 'replace', id: 'm', node: { kind: 'island', props } },
      ],
    ] as const) {
      const p = refusal(surface, [op])
      assert.deepEqual(
        [p.rule, p.path, p.nodeId],
        ['surface.src', `props.settings.${key}`, 'm'],
        `${how} ${key} ${JSON.stringify(value)}`,
      )
    }
    const document = structuredClone(stored)
    document.pages[0]!.root.children![0]!.props = props as never
    const r = registry()
    r.use(TRIP)
    const kept = createSurface({
      registry: r,
      profile: { ...P, islands: ['map'] },
      document,
    })
    assert.equal(kept.ok || kept.problems[0]!.rule, 'surface.src')
  }
  // a link takes what every link of a surface takes
  for (const url of ['javascript:alert(1)', '//evil.test', 'data:text/html,x'])
    assert.equal(
      refusal(holding, [
        {
          op: 'setProps',
          id: 'm',
          props: { settings: { more: { url } } },
        },
      ]).path,
      'props.settings.more',
    )
  // and nothing of it is bound to the rows
  refusal(holding, [
    {
      op: 'bindData',
      id: 'm',
      bind: { settings: { from: 'item', field: 'title' } },
    },
  ])
  accepted(holding, [
    {
      op: 'setProps',
      id: 'm',
      props: {
        settings: { more: { url: 'https://ok.test/' }, line: 'brand' },
      },
    },
  ] as never)
})
