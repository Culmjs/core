import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Plugin, Registry, SurfaceOp } from '@culmjs/core'
import { API_VERSION, KINDS } from '@culmjs/core'
import { n, surfaceDoc } from '../../core/__tests__/surfaceKit.ts'
import { PROPS } from '../../core/src/style/decl.ts'
import { createSurface } from '../src/index.ts'
import type { SurfaceOptions } from '../src/index.ts'
import { make, P, registry, TRIP } from './kit.ts'
import { random, randomDoc, randomOptions, randomStep } from './wordsKit.ts'

/** A rule that finds nothing: with a rule at hand a surface compiles for every change. */
const RULE: Plugin = {
  name: 'any',
  version: 1,
  api: [API_VERSION],
  runs: ['build'],
  trust: 'declarative',
  rules: [{ name: 'any-none', check: () => [] }],
}
/** A registry that counts the compiles: nothing else asks for its `styles`. */
const counted = (...plugins: Plugin[]) => {
  const r = registry()
  for (const p of [TRIP, ...plugins]) r.use(p)
  const count = { compiles: 0 }
  const counting: Registry = {
    ...r,
    styles: () => {
      count.compiles++
      return r.styles()
    },
  }
  return { registry: counting, count }
}
const said = (f: () => unknown) => {
  try {
    return JSON.stringify(f())
  } catch (e) {
    return `threw ${String(e)}`
  }
}
const setText = (id: string, text: string) =>
  ({ op: 'setText', id, text }) as SurfaceOp
const text = (id: string, more: object = {}) =>
  n(id, 'text', { props: { runs: [{ text: 'Old words' }] }, ...more })

test('new words for a text give what a compile gives, in every answer and state', () => {
  const taken = { quick: 0, refused: 0, steps: 0 }
  for (let seed = 1; seed <= 150; seed++) {
    const r = random(seed)
    const files = { pic: '/a.png' }
    const options = randomOptions(r, randomDoc(r), files)
    const quick = counted()
    const [a, b] = [quick.registry, counted(RULE).registry].map(registry =>
      createSurface({ ...options, registry } as SurfaceOptions),
    )
    assert.equal(
      said(() => a),
      said(() => b),
    )
    if (!a!.ok || !b!.ok) continue
    for (let i = 0; i < 12; i++) {
      const at = `seed ${seed}, step ${i}`
      const step = randomStep(r, b.surface.state().document, files)
      const { revision } = a.surface
      quick.count.compiles = 0
      const got = said(() => step(a.surface))
      assert.equal(
        got,
        said(() => step(b.surface)),
        at,
      )
      taken.steps++
      if (got.includes('"ok":false')) taken.refused++
      if (a.surface.revision > revision && !quick.count.compiles) taken.quick++
      for (const f of ['snapshot', 'state', 'actions'] as const)
        assert.equal(
          said(() => a.surface[f]()),
          said(() => b.surface[f]()),
          `${at}: ${f}`,
        )
    }
  }
  assert.ok(taken.steps > 500, JSON.stringify(taken))
  assert.ok(taken.quick > taken.steps / 5, JSON.stringify(taken))
  assert.ok(taken.refused > taken.steps / 20, JSON.stringify(taken))
})

test('each style of a text draws the same words with and without a compile', () => {
  let quick = 0
  for (const [key, { example }] of Object.entries(PROPS)) {
    const document = surfaceDoc(
      text('t', { style: { base: { [key]: example } } }),
    )
    const fast = counted()
    const [a, b] = [fast.registry, counted(RULE).registry].map(registry =>
      createSurface({
        document,
        profile: P,
        id: 's1',
        registry,
      } as SurfaceOptions),
    )
    if (!a!.ok || !b!.ok) continue
    fast.count.compiles = 0
    // longer, in capitals, with a quote first, and in letters that join
    for (const words of ['“MANY MORE WORDS”', 'سلام', 'a'])
      assert.deepEqual(
        [a.surface.apply([setText('t', words)]), a.surface.snapshot()],
        [b.surface.apply([setText('t', words)]), b.surface.snapshot()],
        key,
      )
    if (!fast.count.compiles) quick++
  }
  assert.ok(quick > 40, `${quick}`)
})

test('words are drawn without a compile only where nothing else can read them', () => {
  const compiles = (
    words: string,
    more: object = {},
    options: Partial<SurfaceOptions> = {},
    plugin?: Plugin,
  ) => {
    const { registry, count } = counted(...(plugin ? [plugin] : []))
    const s = make({
      registry,
      look: undefined,
      document: surfaceDoc(text('t', more)),
      ...options,
    } as Partial<SurfaceOptions>)
    count.compiles = 0
    s.apply([setText('t', words)])
    return count.compiles > 0
  }
  assert.equal(compiles('New words'), false)
  assert.equal(compiles(''), true)
  assert.equal(compiles('x'.repeat(5001)), true)
  assert.equal(compiles('New', { style: { base: { fitWidth: true } } }), true)
  assert.equal(compiles('New', {}, {}, RULE), true)
})

test('a plug-in whose kind reads the words, or that comes later, has the next words compiled', () => {
  // its tag follows the words of the text in it
  const reader: Plugin = {
    name: 'reader',
    version: 1,
    api: [API_VERSION],
    runs: ['build'],
    trust: 'declarative',
    kinds: {
      reader: {
        ...KINDS.box,
        label: 'Reader',
        tag: (_parent, w) =>
          JSON.stringify(w.children).includes('aside') ? 'aside' : 'div',
      },
    },
  }
  const s = make({
    registry: counted(reader).registry,
    profile: { ...P, kinds: [...P.kinds, 'reader'] },
    look: undefined,
    document: surfaceDoc(n('box', 'reader', { children: [text('t')] })),
  } as Partial<SurfaceOptions>)
  const r = s.apply([setText('t', 'Words set aside')])
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  assert.equal((r.patch.newer ?? r.patch.nodes).box!.tag, 'aside')

  const { registry, count } = counted()
  const later = make({
    registry,
    look: undefined,
    document: surfaceDoc(text('t')),
  } as Partial<SurfaceOptions>)
  registry.use({
    name: 'late',
    version: 1,
    api: [API_VERSION],
    runs: ['build'],
    trust: 'declarative',
  })
  count.compiles = 0
  assert.ok(later.apply([setText('t', 'New words')]).ok)
  assert.ok(count.compiles)
  count.compiles = 0
  assert.ok(later.apply([setText('t', 'Newer words')]).ok)
  assert.equal(count.compiles, 0)
})

test('an answer of the links that changed is drawn with the next words', () => {
  let file = '/a.png'
  const { registry, count } = counted()
  const s = make({
    registry,
    look: undefined,
    document: surfaceDoc(
      text('t'),
      n('pic', 'image', { props: { assetId: 'pic', alt: 'a' } }),
    ),
    links: { page: slug => slug, file: () => file },
  } as Partial<SurfaceOptions>)
  count.compiles = 0
  assert.ok(s.apply([setText('t', 'Same picture')]).ok)
  assert.equal(count.compiles, 0)
  file = '/b.png'
  const r = s.apply([setText('t', 'Another picture')])
  assert.ok(r.ok)
  assert.equal(r.patch.nodes.pic!.attrs.src, '/b.png')
})
