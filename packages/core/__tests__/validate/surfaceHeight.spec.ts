import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compilePage, compileSurface } from '../../src/compile/index.ts'
import type { Node, SiteDocument } from '../../src/document/index.ts'
import { plan } from '../../src/ops/plan.ts'
import { API_VERSION } from '../../src/registry/index.ts'
import { PROPS } from '../../src/style/decl.ts'
import { validateSite } from '../../src/validate/index.ts'
import { n, PROFILE, surfaceDoc, surfaceRegistry } from '../surfaceKit.ts'

const reg = surfaceRegistry()
const vh = { n: 50, unit: 'vh' }
const rules = (doc: SiteDocument) =>
  validateSite(doc, reg, PROFILE).map(p => [p.code, p.rule, p.nodeId])
const refusal = [['POLICY_VIOLATION', 'surface.height', 'x']]

const at = (kind: string, more: object): SiteDocument =>
  surfaceDoc(n('x', kind, more))
const inRow = (slot: object) =>
  surfaceDoc(n('r', 'row', { children: [n('x', 'box', { slot })] }))

const accepted: [string, SiteDocument][] = [
  ...['width', 'minWidth', 'maxWidth', 'height', 'minHeight'].map(
    k =>
      [k, at('box', { style: { base: { [k]: vh } } })] as [
        string,
        SiteDocument,
      ],
  ),
  ['phone', at('box', { style: { phone: { height: vh } } })],
  ['hover', at('box', { style: { hover: { height: vh } } })],
  [
    'when',
    at('box', {
      state: [{ name: 'big', values: 'on-off', initial: 'off' }],
      style: { when: [{ state: 'big', is: 'on', decl: { height: vh } }] },
    }),
  ],
  ['inset', at('box', { style: { base: { inset: { top: vh } } } })],
  ['move', at('box', { style: { base: { move: { x: vh, y: vh } } } })],
  [
    'columns',
    at('grid', {
      style: { base: { columns: [{ min: vh, max: 'fit' }] } },
    }),
  ],
  [
    'rows',
    at('grid', { style: { base: { rows: [{ min: 'fit', max: vh }] } } }),
  ],
  ['slot.basis', inRow({ basis: vh })],
]

test('a vh size is refused in a surface wherever it is written, and a site keeps it', () => {
  for (const [name, doc] of accepted) {
    assert.deepEqual(rules(doc), refusal, name)
    assert.deepEqual(validateSite(doc, reg), [], name)
  }
})

test('vh is refused in a template row', () => {
  const rows = surfaceDoc(
    n('l', 'list', {
      repeat: { source: 'tasks' },
      children: [n('x', 'box', { style: { base: { height: vh } } })],
    }),
  )
  assert.deepEqual(rules(rows), refusal)
})

test('a vh string is text, not a size', () => {
  const doc = surfaceDoc(
    n('t', 'text', { props: { runs: [{ text: '100vh' }] } }),
  )
  assert.deepEqual(rules(doc), [])
})

test('a block template and a block setting cannot bring vh into a surface', () => {
  const r = surfaceRegistry()
  const look = (tree: Node) => [{ id: 'default', name: 'Default', tree }]
  r.use({
    name: 'tall',
    version: 1,
    api: [API_VERSION],
    runs: ['build'],
    trust: 'declarative',
    blocks: [
      {
        id: 'tall',
        version: 1,
        name: 'Tall',
        category: 'utility',
        looks: look(n('root', 'box', { style: { base: { height: vh } } })),
        settings: [],
      },
      {
        id: 'sized',
        version: 1,
        name: 'Sized',
        category: 'utility',
        looks: look(n('root', 'box')),
        settings: [
          {
            key: 'height',
            label: 'Height',
            type: 'number',
            actions: [
              {
                do: 'set',
                path: '$root.style.base.height',
                as: { unit: 'vh' },
              },
            ],
          },
        ],
      },
    ],
  })
  const insert = (block: string, settings?: object) =>
    plan(
      surfaceDoc(),
      r,
      {
        key: 'k',
        baseRevision: 0,
        ops: [
          {
            op: 'insertBlock',
            tree: { page: 'home' },
            parent: 'homeroot',
            index: 0,
            block,
            look: 'default',
            id: 'x',
            settings,
          },
        ],
      } as never,
      undefined,
      { ...PROFILE, blocks: ['tall', 'sized'] },
    )
  for (const out of [insert('tall'), insert('sized', { height: 50 })]) {
    assert.ok(!out.ok)
    assert.deepEqual(
      out.problems.map(p => [p.rule, p.nodeId]),
      [['surface.height', 'x']],
    )
  }
})

/** A vh length as CSS writes it, with the small, large and dynamic forms. */
const LENGTH = /(?<![\w-])-?\d*\.?\d+[sld]?vh(?![\w-])/g
const lengths = (out: unknown) =>
  (JSON.stringify(out).match(LENGTH) ?? []).sort()

test('no style property, layer or slot takes vh through to a compiled surface', () => {
  const compile = (doc: SiteDocument) =>
    compileSurface(doc, { registry: reg, profile: PROFILE })
  const empty = compile(surfaceDoc())
  assert.ok(empty.ok)
  const base = lengths(empty) // the base stylesheet's own
  const values = [
    vh,
    '50vh',
    'calc(100vh - 1px)',
    { top: vh },
    { x: vh, y: vh },
    [{ min: vh, max: vh }],
    [vh],
    [['50vh']],
    { n: '50vh', unit: 'px' },
    { n: 50, unit: 'dvh' },
    { min: 10, max: 20, vw: '5vh' },
  ]
  const kinds = ['box', 'column', 'grid', 'text', 'button', 'image', 'shape']
  const docs: SiteDocument[] = accepted.map(([, d]) => d)
  for (const value of values) {
    for (const kind of kinds)
      for (const key of Object.keys(PROPS))
        for (const layer of ['base', 'tablet'])
          docs.push(at(kind, { style: { [layer]: { [key]: value } } }))
    docs.push(inRow({ basis: value }))
    // not path data: `v` and `h` are path commands there, so "50vh" in `d` is no length
    docs.push(at('shape', { props: { geometry: value } }))
    const look = surfaceDoc()
    Object.assign(look.look, { corners: value })
    docs.push(look)
  }
  // and each property's own good value, which the compiler might turn into a window height by itself
  for (const kind of kinds)
    for (const [key, p] of Object.entries(PROPS))
      for (const layer of ['base', 'tablet'])
        docs.push(at(kind, { style: { [layer]: { [key]: p.example } } }))
  let compiled = 0
  for (const doc of docs) {
    const out = compile(doc)
    if (!out.ok) continue
    compiled++
    assert.deepEqual(lengths(out), base, JSON.stringify(doc.pages[0].root))
  }
  assert.ok(compiled, 'some hostile documents compile, without a vh')

  // the detector does see an authored length, on the same compiler
  const site = (doc: SiteDocument) => {
    const out = compilePage(doc, 'home', { registry: reg })
    assert.ok(out.ok)
    return lengths(out)
  }
  assert.ok(site(accepted[3][1]).length > site(surfaceDoc()).length)
})
