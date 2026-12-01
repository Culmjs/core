import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LOOK } from '../../core/__tests__/kit.ts'
import {
  marker,
  n,
  PROFILE,
  surfaceDoc,
} from '../../core/__tests__/surfaceKit.ts'
import { createSurface } from '../src/index.ts'
import { home, listDoc, make, merge, P, registry, rows } from './kit.ts'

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
  assert.ok(s.css!.startsWith(':where(.s-site){all:initial'))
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
    ['elements 201', 'profile', profile({ elements: 201 })],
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
  const dup = has(
    stored(listDoc(), { data: rows(['a', 'A'], ['a', 'B']) }),
    'surface.rowKey',
  )
  assert.deepEqual([dup.code, dup.path], ['INVALID_DOCUMENT', 'tasks.1.id'])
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
    nodes: empty.nodes,
  })
  assert.deepEqual(merged, { ...empty, v: 2, css: state.css })
})
