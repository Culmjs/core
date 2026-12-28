import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import type { Component, Node, SurfaceOp } from '@culmjs/core'
import { createSurface } from '../src/index.ts'
import type { SurfaceOptions } from '../src/index.ts'
import { LOOK } from '../../core/__tests__/kit.ts'
import { n } from '../../core/__tests__/surfaceKit.ts'
import { home, mapNode, P, registry, TRIP } from './kit.ts'

// The committed card, as the loader would hand it over (it keeps `settings` to itself and adds each node's `slot`).
const piece = (file: string, id: string): Component => {
  const c = JSON.parse(
    readFileSync(new URL(`./pieces/pkg/${file}.json`, import.meta.url), 'utf8'),
  )
  delete c.settings
  const slotted = (w: Node): Node => ({
    ...w,
    slot: {},
    ...(w.children && { children: w.children.map(slotted) }),
  })
  return { ...c, id, root: slotted(c.root), props: [], variants: [] }
}
const card = () => piece('card', 'card')
const stock = () => piece('stock', 'stock')
const named = { ...P, pieces: ['card'] }

const build = (more: Partial<SurfaceOptions>) =>
  createSurface({
    registry: registry(),
    profile: named,
    look: structuredClone(LOOK),
    id: 's1',
    ...more,
  } as SurfaceOptions)
const made = (more: Partial<SurfaceOptions> = {}) => {
  const r = build(more)
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r.surface
}
const refusedWith = (more: Partial<SurfaceOptions>) => {
  const r = build(more)
  assert.ok(!r.ok)
  return r.problems
}
const addInstance = (component: string, id = 'c1'): SurfaceOp => ({
  op: 'add',
  tree: home,
  parent: 'homeroot',
  index: 0,
  node: { id, kind: 'instance', component },
})

test('a supplied and named piece can be added, and its text is drawn', () => {
  const s = made({ pieces: [card()] })
  const r = s.apply([addInstance('card')])
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  assert.ok(JSON.stringify(r.patch).includes('Card'))
  assert.deepEqual(s.state().document.components, [])
})

test('a piece holding an island is refused at creation', () => {
  const p = refusedWith({
    pieces: [stock()],
    profile: { ...P, pieces: ['stock'] },
  })
  assert.ok(p.some(x => x.rule === 'surface.island'))
})

test('a piece the product did not supply is refused', () => {
  const s = made({ pieces: [card()] })
  const r = s.apply([addInstance('nope')])
  assert.ok(!r.ok)
  assert.ok(r.problems.some(x => x.code === 'UNKNOWN_COMPONENT'))
  const p = refusedWith({ profile: { ...P, pieces: ['nope'] } })
  assert.equal(p[0]!.code, 'INVALID_DOCUMENT')
  assert.equal(p[0]!.path, 'profile.pieces')
})

test('a piece the profile does not name is refused', () => {
  const s = made({ pieces: [card()], profile: { ...P, pieces: [] } })
  const r = s.apply([addInstance('card')])
  assert.ok(!r.ok)
  assert.ok(r.problems.some(x => x.rule === 'surface.piece'))
})

test('an op that would edit a supplied piece is refused', () => {
  const s = made({ pieces: [card()] })
  const r = s.apply([
    {
      op: 'setText',
      tree: { component: 'card' },
      id: 'title',
      text: 'x',
    } as SurfaceOp,
  ])
  assert.ok(!r.ok)
  assert.ok(r.problems.some(x => x.rule === 'surface.piece'))
})

test('two pieces with one id are refused', () => {
  const p = refusedWith({ pieces: [card(), card()] })
  assert.deepEqual([p[0]!.code, p[0]!.path], ['INVALID_DOCUMENT', 'pieces'])
})

test('a document that has components is refused', () => {
  const s = made({ pieces: [card()] })
  const document = s.state().document
  document.components = [card()]
  const p = refusedWith({ document, look: undefined, pieces: [card()] })
  assert.deepEqual(
    [p[0]!.code, p[0]!.rule],
    ['POLICY_VIOLATION', 'surface.document'],
  )
})

test('restore: the pieces are passed again, as rows are', () => {
  const s = made({ pieces: [card()] })
  assert.ok(s.apply([addInstance('card')]).ok)
  const { document, revision } = s.state()
  assert.deepEqual(document.components, [])
  const lost = refusedWith({ document, revision, look: undefined })
  assert.ok(lost.length)
  const back = made({ document, revision, look: undefined, pieces: [card()] })
  assert.deepEqual(back.snapshot().nodes, s.snapshot().nodes)
  assert.deepEqual(back.state().document.components, [])
})

test('a profile whose pieces is not a list of texts is refused', () => {
  const profile = { ...P, pieces: 'card-and-more' } as never
  assert.ok(refusedWith({ profile, pieces: [card()] }).length)
})

test('a stream line adding the instance applies', () => {
  const s = made({ pieces: [card()] })
  const step = s.stream().write(JSON.stringify(addInstance('card')) + '\n')
  assert.ok(step.lines[0]!.ok, JSON.stringify(step.lines[0]))
})

test('no address reaches an island the page draws through the settings of a block (a piece holds no island)', () => {
  const r = registry()
  r.use(TRIP)
  const { props, children } = mapNode() as unknown as Node
  const map = n('m', 'island', {
    props,
    children: children!.map(c => n(c.id, c.kind, c)),
  })
  r.use({
    name: 'maps',
    version: 1,
    api: TRIP.api,
    runs: ['build'],
    trust: 'declarative',
    blocks: [
      {
        id: 'mapped',
        version: 1,
        name: 'Mapped',
        category: 'utility',
        looks: [
          {
            id: 'default',
            name: 'Default',
            tree: n('root', 'column', { children: [structuredClone(map)] }),
          },
        ],
        settings: [
          {
            key: 'pin',
            label: 'Pin',
            type: 'text',
            actions: [{ do: 'set', path: 'm.props.settings.pin' }],
          },
        ],
      },
    ],
  } as never)
  const s = made({
    registry: r,
    profile: { ...P, islands: ['map'], blocks: ['mapped'] },
  })
  const block = (pin: string) =>
    [
      {
        op: 'insertBlock',
        tree: home,
        parent: 'homeroot',
        index: 0,
        block: 'mapped',
        look: 'default',
        id: 'b',
      },
      { op: 'setBlockSetting', tree: home, id: 'b', key: 'pin', value: pin },
    ] as unknown as SurfaceOp[]
  for (const pin of ['//evil.test/x', 'https://evil.test/x', 'javascript:x']) {
    const got = s.apply(block(pin))
    assert.ok(!got.ok, pin)
    assert.equal(got.problems[0]!.rule, 'surface.src')
    assert.equal(got.problems[0]!.path, 'props.settings.pin')
  }
  const got = s.apply(block('photo_1'))
  assert.ok(got.ok, JSON.stringify(got))
  assert.match(JSON.stringify(got.patch), /photo_1/)
})
