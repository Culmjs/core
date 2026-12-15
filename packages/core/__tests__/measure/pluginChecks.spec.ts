import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Node, SiteDocument } from '../../src/document/index.ts'
import { findingKey, runChecks } from '../../src/measure/checks.ts'
import type { Finding } from '../../src/measure/types.ts'
import {
  API_VERSION,
  createRegistry,
  insertBlock,
} from '../../src/registry/index.ts'
import type {
  BlockDef,
  PluginCheckInput,
  PluginHit,
  Registry,
} from '../../src/registry/index.ts'
import { node, siteWith, text } from '../kit.ts'

const base = {
  version: 1,
  api: [API_VERSION],
  runs: ['build' as const],
  trust: 'declarative' as const,
}
const card: BlockDef = {
  id: 'kit.card',
  version: 1,
  name: 'Card',
  category: 'utility',
  looks: [
    {
      id: 'default',
      name: 'Default',
      tree: node('card', 'column', [text('title', 'Title')]),
    },
  ],
  settings: [],
}
const fill = { from: 'brand', to: 'ink', angle: 90 }
// a root with a gradient-text node (core's own finding) and a plain one
const page = (...extra: Node[]): Node =>
  node('root', 'column', [
    text('plain', 'Words'),
    text('loud', 'Loud', { style: { base: { textFill: fill } } } as never),
    ...extra,
  ])
const docOf = (root: Node): SiteDocument => {
  const d = siteWith()
  d.pages[0]!.root = root
  return d
}
const hit = (more: Partial<PluginHit> = {}): PluginHit => ({
  rule: 'thing',
  nodes: ['plain'],
  observed: 3,
  expected: 'at most 2',
  message: 'Too many.',
  ...more,
})
const registryWith = (
  checks: (i: PluginCheckInput) => unknown,
  extra: (r: Registry) => void = () => {},
): Registry => {
  const r = createRegistry()
  r.use({
    name: 'taste',
    ...base,
    styles: { namespace: 'taste', colors: [], shadows: [] },
    measure: {
      rules: { thing: { class: 2, fix: 'Use two.' }, soft: { class: 3 } },
      checks: checks as never,
    },
  })
  extra(r)
  return r
}
const go = (
  registry: Registry,
  root = page(),
  onPluginError?: (p: string, m: string) => void,
) =>
  runChecks({
    revision: 4,
    page: 'home',
    dir: 'ltr',
    layouts: [],
    contrast: [],
    doc: docOf(root),
    registry,
    loaded: { fonts: true, assets: true },
    ...(onPluginError && { onPluginError }),
  })
const mine = (f: Finding[]) => f.filter(x => x.check.startsWith('taste.'))

test('a hit becomes a finding with the namespaced id, its declared class and fix, and the usual key', () => {
  const f = mine(go(registryWith(() => [hit(), hit({ rule: 'soft' })])))
  assert.equal(f.length, 2)
  const [a, b] = f
  assert.equal(a.check, 'taste.thing')
  assert.equal(a.class, 2)
  assert.equal(a.fix, 'Use two.')
  assert.equal(b.class, 3)
  assert.equal('fix' in b, false)
  assert.deepEqual(
    [a.page, a.dir, a.width, a.theme, a.revision, a.state, a.observed],
    ['home', 'ltr', 1280, 'light', 4, 'default', 3],
  )
  assert.equal(
    a.key,
    findingKey({
      check: 'taste.thing',
      page: 'home',
      nodes: ['plain'],
      width: 1280,
      theme: 'light',
      dir: 'ltr',
    }),
  )
})

test('a hit with an undeclared rule, a foreign node, or a bad field is dropped', () => {
  const nodes = Array.from({ length: 51 }, () => 'plain')
  const bad: unknown[] = [
    hit({ rule: 'nope' }),
    hit({ rule: 'toString' }),
    hit({ nodes: ['elsewhere'] }),
    hit({ nodes: ['plain', 'elsewhere'] }),
    hit({ nodes }),
    hit({ width: 1000 }),
    hit({ theme: 'sepia' as never }),
    hit({ observed: 'x'.repeat(201) }),
    hit({ observed: NaN }),
    hit({ observed: {} as never }),
    hit({ message: 1 as never }),
    null,
    'text',
  ]
  assert.deepEqual(mine(go(registryWith(() => bad))), [])
  // and the good ones beside them survive
  assert.equal(mine(go(registryWith(() => [...bad, hit()]))).length, 1)
})

test('width and theme may be given when the profile has them; message and expected are cut', () => {
  const f = mine(
    go(
      registryWith(() => [
        hit({
          width: 390,
          theme: 'dark',
          message: 'm'.repeat(900),
          expected: 'e'.repeat(300),
        }),
      ]),
    ),
  )
  assert.equal(f[0].width, 390)
  assert.equal(f[0].theme, 'dark')
  assert.equal(f[0].message.length, 500)
  assert.equal(f[0].expected.length, 200)
})

test('a throw, or something that is not a list, is reported and costs only that plug-in its hits', () => {
  const heard: string[][] = []
  const on = (p: string, m: string) => heard.push([p, m])
  const throwing = go(
    registryWith(() => {
      throw new Error('boom')
    }),
    page(),
    on,
  )
  assert.deepEqual(heard, [['taste', 'boom']])
  assert.ok(throwing.some(x => x.check === 'gradient-text'))
  heard.length = 0
  go(
    registryWith(() => ({ length: 1 })),
    page(),
    on,
  )
  assert.equal(heard.length, 1)
  assert.equal(heard[0][0], 'taste')
  // with no listener a throw is still swallowed
  assert.doesNotThrow(() =>
    go(
      registryWith(() => {
        throw new Error('x')
      }),
    ),
  )
})

test('found holds core findings, as a copy; and doc, look, colour and probe are given', () => {
  let seen: PluginCheckInput | undefined
  const r = registryWith(i => {
    seen = i
    i.found[0]!.nodes.push('tamper')
    i.doc.look.brand = '#000000'
    i.look.ink = '#000000'
    return []
  })
  const root = page()
  const doc = docOf(root)
  const f = runChecks({
    revision: 1,
    page: 'home',
    dir: 'rtl',
    layouts: [],
    contrast: [],
    doc,
    registry: r,
    loaded: { fonts: true, assets: true },
    pluginProbe: { taste: [{ layout: 'phone', width: 390, data: { n: 1 } }] },
  })
  assert.ok(seen)
  assert.equal(seen.dir, 'rtl')
  assert.equal(seen.page, 'home')
  const g = seen.found.find(x => x.check === 'gradient-text')
  assert.ok(g)
  assert.deepEqual(Object.keys(g).sort(), [
    'check',
    'class',
    'nodes',
    'theme',
    'width',
  ])
  assert.equal(g.class, 2)
  assert.equal(seen.found.length, f.length)
  // a plug-in's edits reach neither the real findings nor the real document
  assert.ok(f.every(x => !x.nodes.includes('tamper')))
  assert.notEqual(doc.look.brand, '#000000')
  assert.notEqual(doc.look.ink, '#000000')
  assert.equal(seen.look.brand, doc.look.brand)
  assert.equal(seen.colour('#123456', 'dark'), '#123456')
  assert.equal(seen.colour('muted', 'light'), null)
  assert.deepEqual(seen.probe, [
    { layout: 'phone', width: 390, data: { n: 1 } },
  ])
  assert.ok(seen.trees.length > 0)
})

test('without a probe, probe is an empty list', () => {
  let probe: unknown
  go(
    registryWith(i => {
      probe = i.probe
      return []
    }),
  )
  assert.deepEqual(probe, [])
})

test('colour resolves a plug-in style id', () => {
  const r = createRegistry()
  let got: string | null | undefined
  r.use({
    name: 'taste',
    ...base,
    styles: {
      namespace: 'taste',
      colors: [{ id: 'taste-ink', name: 'Ink', value: '#112233' }],
      shadows: [],
    },
    measure: {
      rules: { thing: { class: 2 } },
      checks: ((i: PluginCheckInput) => {
        got = i.colour({ style: 'taste-ink' }, 'light')
        return []
      }) as never,
    },
  })
  go(r)
  assert.equal(got, '#112233')
})

test('allowedBy covers a plug-in finding on an as-inserted block, and not an edited one', () => {
  const setup = (r: Registry) =>
    r.use({
      name: 'kit',
      ...base,
      blocks: [card],
      allow: [{ rule: 'taste.thing', block: 'kit.card' }] as never,
    })
  const r = registryWith(
    i => [hit({ nodes: [i.trees[0]!.children!.at(-1)!.id] })],
    setup,
  )
  const ins = insertBlock(r, 'kit.card', 'default', 'c1')
  assert.ok(ins.ok)
  const root = page({ ...ins.root, slot: { grow: 0, align: 'stretch' } })
  assert.equal(mine(go(r, root))[0].allowedBy, 'kit')
  // a plug-in that registers after the allow entry is still covered
  const first = createRegistry()
  setup(first)
  first.use({
    name: 'taste',
    ...base,
    styles: { namespace: 'taste', colors: [], shadows: [] },
    measure: {
      rules: { thing: { class: 2 } },
      checks: (() => [hit({ nodes: ['c1'] })]) as never,
    },
  })
  assert.equal(mine(go(first, root))[0].allowedBy, 'kit')
  // an edited block is a finding again
  const edited: Node = {
    ...root,
    children: root.children!.map(c =>
      c.id === 'c1' ? { ...c, children: [text('title', 'Changed words')] } : c,
    ),
  }
  assert.equal(mine(go(r, edited))[0].allowedBy, undefined)
})
