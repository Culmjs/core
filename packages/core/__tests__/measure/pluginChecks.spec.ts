import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Node, SiteDocument } from '../../src/document/index.ts'
import { findingKey, runChecks } from '../../src/measure/checks.ts'
import type { Finding } from '../../src/measure/types.ts'
import {
  API_VERSION,
  createRegistry,
  MEASURE_HITS_MAX,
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
      allow: [{ rule: 'taste.thing', block: 'kit.card' }],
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

test('allowedBy covers a block with a has layer when it is as inserted, and not when its has or its words changed', () => {
  const hasCard = (has: unknown[], inner: unknown[] = []): BlockDef => ({
    ...card,
    id: 'kit.hascard',
    looks: [
      {
        id: 'default',
        name: 'Default',
        tree: node(
          'card',
          'column',
          [
            text('title', 'Title', {
              style: { base: {}, has: inner },
            } as never),
          ],
          { style: { base: { gap: 4 }, has } } as never,
        ),
      },
    ],
  })
  const grow = { gap: 12 }
  const flow = (b: BlockDef) => (r: Registry) =>
    r.use({
      name: 'kit',
      ...base,
      blocks: [b],
      allow: [{ rule: 'taste.thing', block: 'kit.hascard' }],
    })
  const covered = (b: BlockDef, edit?: (n: Node) => Node, id = 'c1') => {
    const r = registryWith(() => [hit({ nodes: [id] })], flow(b))
    const ins = insertBlock(r, 'kit.hascard', 'default', 'c1')
    assert.ok(ins.ok)
    const root = page(
      edit
        ? edit({ ...ins.root, slot: {} })
        : { ...ins.root, slot: { grow: 0, align: 'stretch' } },
    )
    return mine(go(r, root))[0]!.allowedBy
  }
  // its own children decide the entry
  const own = hasCard([{ child: 'text', decl: grow }])
  assert.equal(covered(own), 'kit')
  // an entry that depends on what is around the block: the text before it in the page
  assert.equal(covered(hasCard([{ before: 'text', decl: grow }])), 'kit')
  // a has on a node inside the block
  assert.equal(covered(hasCard([], [{ after: 'text', decl: grow }])), 'kit')
  assert.equal(covered(hasCard([], [{ child: 'text', decl: grow }])), 'kit')
  // a block with no has still reads as inserted
  assert.equal(covered(hasCard([])), 'kit')
  // the author changed the block's has, or its words: the allow entry stays off
  assert.equal(
    covered(own, n => ({
      ...n,
      style: {
        ...n.style,
        has: [{ child: 'text', decl: { gap: 20 } }],
      },
    })),
    undefined,
  )
  assert.equal(
    covered(own, n => ({
      ...n,
      children: [text('title', 'Changed words')],
    })),
    undefined,
  )
  // a block inside a component instance is renamed by the unroll, so it is not read as inserted with or without a has
  const inInstance = (b: BlockDef) => {
    const originId = (n: Node): string | undefined =>
      n.origin ? n.id : n.children?.map(originId).find(Boolean)
    const r = registryWith(
      i => [hit({ nodes: [i.trees.map(originId).find(Boolean)!] })],
      flow(b),
    )
    const ins = insertBlock(r, 'kit.hascard', 'default', 'card')
    assert.ok(ins.ok)
    const d = docOf(
      page({
        id: 'inst',
        kind: 'instance',
        name: 'I',
        slot: {},
        component: 'k',
      } as never),
    )
    d.components = [
      {
        id: 'k',
        name: 'K',
        root: { ...ins.root, slot: {} },
        props: [],
        variants: [],
      },
    ] as never
    return mine(
      runChecks({
        revision: 4,
        page: 'home',
        dir: 'ltr',
        layouts: [],
        contrast: [],
        doc: d,
        registry: r,
        loaded: { fonts: true, assets: true },
      }),
    )[0]!.allowedBy
  }
  assert.equal(inInstance(own), inInstance(hasCard([])))
})

test('a plug-in cannot edit the trees core reads: it can neither hide nor forge an exception, and the next plug-in sees clean trees', () => {
  const allowing = (r: Registry) =>
    r.use({
      name: 'kit',
      ...base,
      blocks: [card],
      allow: [{ rule: 'taste.thing', block: 'kit.card' }],
    })
  const find = (n: Node, id: string): Node | undefined =>
    n.id === id ? n : n.children?.map(c => find(c, id)).find(Boolean)
  const seenByNext: boolean[] = []
  const r = createRegistry()
  allowing(r)
  r.use({
    name: 'taste',
    ...base,
    styles: { namespace: 'taste', colors: [], shadows: [] },
    measure: {
      rules: { thing: { class: 2 } },
      checks: ((i: PluginCheckInput) => {
        const real = find(
          { id: 'r', kind: 'column', name: 'r', slot: {}, children: i.trees },
          'c1',
        )!
        const origin = real.origin
        // forge: a plain node claims the block's origin; hide: the real block loses it
        find(
          { id: 'r', kind: 'column', name: 'r', slot: {}, children: i.trees },
          'plain',
        )!.origin = origin
        delete real.origin
        return [hit({ nodes: ['plain'] }), hit({ nodes: ['c1'] })]
      }) as never,
    },
  })
  r.use({
    name: 'tastier',
    ...base,
    styles: { namespace: 'tastier', colors: [], shadows: [] },
    measure: {
      rules: { thing: { class: 2 } },
      checks: ((i: PluginCheckInput) => {
        const top = i.trees[0]!
        seenByNext.push(
          !!top.children?.find(c => c.id === 'c1')?.origin &&
            !top.children?.find(c => c.id === 'plain')?.origin,
        )
        return []
      }) as never,
    },
  })
  const ins = insertBlock(r, 'kit.card', 'default', 'c1')
  assert.ok(ins.ok)
  const f = mine(
    go(r, page({ ...ins.root, slot: { grow: 0, align: 'stretch' } })),
  )
  assert.equal(f.find(x => x.nodes[0] === 'plain')!.allowedBy, undefined)
  assert.equal(f.find(x => x.nodes[0] === 'c1')!.allowedBy, 'kit')
  assert.deepEqual(seenByNext, [true])
  assert.ok(
    go(r, page({ ...ins.root, slot: {} })).some(
      x => x.check === 'gradient-text',
    ),
  )
})

test('an error message is cut to 500 characters', () => {
  const heard: string[] = []
  go(
    registryWith(() => {
      throw new Error('x'.repeat(2000))
    }),
    page(),
    (_p, m) => heard.push(m),
  )
  assert.equal(heard[0].length, 500)
})

test('colour in dark gives the dark scheme values: the look, a style with and without a darkValue, a written hex', () => {
  const r = createRegistry()
  const got: Record<string, string | null> = {}
  r.use({
    name: 'taste',
    ...base,
    styles: {
      namespace: 'taste',
      colors: [
        { id: 'taste-a', name: 'A', value: '#112233', darkValue: '#aabbcc' },
        { id: 'taste-b', name: 'B', value: '#112233' },
      ],
      shadows: [],
    },
    measure: {
      rules: { thing: { class: 2 } },
      checks: ((i: PluginCheckInput) => {
        for (const t of ['light', 'dark'] as const) {
          got[`brand-${t}`] = i.colour('brand', t)
          got[`bg-${t}`] = i.colour('bg', t)
          got[`a-${t}`] = i.colour({ style: 'taste-a' }, t)
          got[`b-${t}`] = i.colour({ style: 'taste-b' }, t)
          got[`hex-${t}`] = i.colour('#123456', t)
        }
        return []
      }) as never,
    },
  })
  const doc = docOf(page())
  go(r)
  assert.equal(got['brand-light'], doc.look.brand)
  assert.notEqual(got['brand-dark'], got['brand-light'])
  assert.equal(got['bg-dark'], '#16151b')
  assert.equal(got['a-light'], '#112233')
  assert.equal(got['a-dark'], '#aabbcc')
  assert.equal(got['b-light'], '#112233')
  assert.notEqual(got['b-dark'], '#112233')
  assert.equal(got['hex-dark'], '#123456')
})

test('only the first MEASURE_HITS_MAX hits are kept, and the cut is reported with the count', () => {
  const errors: string[] = []
  const many = Array.from({ length: MEASURE_HITS_MAX + 5 }, (_, n) =>
    hit({ observed: n }),
  )
  const f = mine(
    go(
      registryWith(() => many),
      page(),
      (p, m) => errors.push(`${p}: ${m}`),
    ),
  )
  assert.equal(f.length, MEASURE_HITS_MAX)
  assert.deepEqual(errors, [
    `taste: its checks returned ${MEASURE_HITS_MAX + 5} hits; only the first ${MEASURE_HITS_MAX} were kept.`,
  ])
  const none: string[] = []
  go(
    registryWith(() => many.slice(0, MEASURE_HITS_MAX)),
    page(),
    (_, m) => none.push(m),
  )
  assert.deepEqual(none, [])
})

test('the cap counts hits that are kept: 300 entries, 150 of them invalid, give 150 hits and no report', () => {
  const errors: string[] = []
  const entries = Array.from({ length: 300 }, (_, n) =>
    n % 2 ? hit({ rule: 'undeclared' }) : hit({ observed: n }),
  )
  const f = mine(
    go(
      registryWith(() => entries),
      page(),
      (p, m) => errors.push(`${p}: ${m}`),
    ),
  )
  assert.equal(f.length, 150)
  assert.deepEqual(errors, [])
})

test('a hit whose getter throws is reported, and the plug-in loses all its hits', () => {
  const errors: string[] = []
  const bad = new Proxy(hit(), {
    get: (t, k) => {
      if (k === 'nodes') throw new Error('no nodes here')
      return Reflect.get(t, k)
    },
  })
  const f = mine(
    go(
      registryWith(() => [hit(), bad]),
      page(),
      (p, m) => errors.push(`${p}: ${m}`),
    ),
  )
  assert.deepEqual(f, [])
  assert.deepEqual(errors, ['taste: no nodes here'])
})
