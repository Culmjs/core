import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Look, Node, Pattern } from '../../src/document/index.ts'
import { compileStyles } from '../../src/compile/styles.ts'
import { checkStyle } from '../../src/style/decl.ts'
import { validateSite } from '../../src/validate/index.ts'
import { TILES } from '../../src/validate/tree.ts'
import { reg, site } from '../validate/helpers.ts'

const look = {
  id: 'l',
  name: 'L',
  family: 'Minimal',
  brand: '#2244aa',
  ink: '#111111',
  bg: '#ffffff',
  headingFont: 'cat:source-serif-4',
  bodyFont: 'cat:inter',
  corners: 6,
  dark: 'auto',
} as Look
const ctx = {
  look,
  mode: 'live' as const,
  style: { fileUrl: () => undefined, fontFamily: () => 'x' },
}
const problems = (root: Node) =>
  validateSite(site(root), reg).map(p => `${p.code} ${p.message}`)
const pulsing = (kind: string, pulse: unknown): Node =>
  ({ id: 'p', kind, name: 'P', slot: {}, style: { base: { pulse } } }) as Node
const patterned = (kind: string, more: object): Node =>
  ({
    id: 'p',
    kind,
    name: 'P',
    slot: {},
    props: {
      pattern: { tile: 'dots', color: 'brand', strength: 40, ...more },
    },
  }) as Node
const MOTION = '@media (prefers-reduced-motion: no-preference){'

test('a pulse is a container style: a text, a short beat and a long one are refused', () => {
  assert.deepEqual(
    checkStyle('box', { base: { pulse: { kind: 'ping', ms: 1800 } } }).problems,
    [],
  )
  assert.notDeepEqual(
    checkStyle('text', { base: { pulse: { kind: 'ping', ms: 1800 } } })
      .problems,
    [],
    'text',
  )
  for (const pulse of [
    { kind: 'ping', ms: 500 },
    { kind: 'ping', ms: 4001 },
    { kind: 'beat', ms: 1800.5 },
    { kind: 'glow', ms: 1800 },
    { kind: 'beat', ms: 1800, color: 'brand' },
  ])
    assert.notDeepEqual(
      checkStyle('box', { base: { pulse } }).problems,
      [],
      JSON.stringify(pulse),
    )
})

test('the shapes a host emits validate: a pulse on a box, a drift on a box or column', () => {
  assert.deepEqual(problems(pulsing('box', { kind: 'ping', ms: 1800 })), [])
  assert.deepEqual(problems(pulsing('column', { kind: 'beat', ms: 600 })), [])
  for (const kind of ['box', 'column'])
    for (const drift of ['x', 'y', 'xy'])
      assert.deepEqual(
        problems(patterned(kind, { drift, driftMs: 30000 })),
        [],
        `${kind} ${drift}`,
      )
  assert.deepEqual(problems(patterned('box', { drift: 'y' })), [], 'no ms')
  assert.notDeepEqual(
    problems(pulsing('text', { kind: 'ping', ms: 1800 })),
    [],
    'text',
  )
})

test('a drift is refused on rings, off its axes and outside 4000 to 120000 ms', () => {
  for (const more of [
    { tile: 'rings', drift: 'x' },
    { drift: 'x', driftMs: 3000 },
    { drift: 'x', driftMs: 120001 },
    { drift: 'x', driftMs: 30000.5 },
    { drift: 'z' },
  ])
    assert.notDeepEqual(
      problems(patterned('box', more)),
      [],
      JSON.stringify(more),
    )
})

test('a pulse compiles to its keyframes and a looping animation, for full motion only', () => {
  for (const [kind, ease] of [
    ['ping', 'cubic-bezier(0,0,.2,1)'],
    ['beat', 'ease-in-out'],
  ] as const) {
    const { css, classOf } = compileStyles(
      pulsing('box', { kind, ms: 1800 }),
      ctx,
    )
    const cls = classOf.get('p')!
    assert.ok(
      css.includes(`--s-pu:s-${kind} 1800ms ${ease} infinite`),
      `${kind}: ${css}`,
    )
    const at = css.indexOf(MOTION)
    assert.ok(at >= 0, kind)
    const block = css.slice(at)
    assert.match(block, new RegExp(`@keyframes s-${kind}\\{`))
    assert.ok(block.includes(`.${cls}{animation:var(--s-pu)}`), block)
  }
  const ping = compileStyles(pulsing('box', { kind: 'ping', ms: 1800 }), ctx)
  assert.ok(!ping.css.includes('@keyframes s-beat'), 'only the kinds used')
})

test("a pulse is not inherited: a child that pulses only on hover does not play its parent's", () => {
  const child = {
    id: 'c',
    kind: 'box',
    name: 'C',
    slot: {},
    style: { hover: { pulse: { kind: 'beat', ms: 900 } } },
  } as Node
  const parent = {
    ...pulsing('box', { kind: 'ping', ms: 1800 }),
    children: [child],
  } as Node
  const { rules, classOf } = compileStyles(parent, ctx)
  const prop = '@property --s-pu{syntax:"*";inherits:false}'
  assert.ok(rules.includes(prop), rules)
  assert.ok(rules.indexOf(prop) < rules.indexOf(MOTION), 'before its use')
  const [p, c] = [classOf.get('p')!, classOf.get('c')!]
  assert.ok(
    rules.includes(`.${p},.${c}{animation:var(--s-pu)}`),
    'both still take their own pulse',
  )
  assert.ok(
    rules.includes(
      `.${c}:where(:hover){--s-pu:s-beat 900ms ease-in-out infinite}`,
    ),
    rules,
  )
})

test('a drifting pattern moves its tiles by one tile per cycle, for full motion only', () => {
  const at = (more: Partial<Pattern>) => {
    const r = compileStyles(patterned('box', more), ctx)
    return { css: r.css, cls: r.classOf.get('p:pattern')! }
  }
  const x = at({ drift: 'x' })
  const block = x.css.slice(x.css.indexOf(MOTION))
  assert.ok(x.css.includes(MOTION), x.css)
  assert.ok(
    block.includes(
      `@keyframes s-dr-${x.cls}{from{background-position:0px 0px}to{background-position:18px 0px}}`,
    ),
    block,
  )
  assert.ok(
    block.includes(
      `.${x.cls}{animation:s-dr-${x.cls} 30000ms linear infinite}`,
    ),
    block,
  )
  const xy = at({ drift: 'xy', driftMs: 8000, size: 40 })
  assert.ok(xy.css.includes('to{background-position:40px 40px}'), xy.css)
  assert.ok(xy.css.includes(' 8000ms linear infinite'), xy.css)
  assert.ok(at({ drift: 'y' }).css.includes('to{background-position:0px 18px}'))
})

test('every tile but rings drifts on every axis with numbers only, a gradient layer included', () => {
  for (const tile of TILES.filter(t => t !== 'rings'))
    for (const drift of ['x', 'y', 'xy'] as const)
      for (const color of ['ink', 'gradient'] as const) {
        const { css } = compileStyles(
          patterned('box', { tile, drift, color }),
          ctx,
        )
        const frames =
          /@keyframes s-dr-\w+\{from\{background-position:([^}]*)\}to\{background-position:([^}]*)\}\}/.exec(
            css,
          )
        const at = `${tile} ${drift} ${color}`
        assert.ok(frames, at)
        assert.ok(!/NaN|undefined/.test(css), at)
        // horizontal lines look the same at every x, so a drift along x leaves them where they are
        if (tile === 'lines' && drift === 'x')
          assert.equal(frames[1], frames[2], at)
        else assert.notEqual(frames[1], frames[2], at)
      }
})

test('a page with no pulse and no drift writes no animation', () => {
  for (const root of [
    patterned('box', {}),
    patterned('box', { tile: 'rings', drift: 'x' }),
    { id: 'p', kind: 'box', name: 'P', slot: {} } as Node,
  ]) {
    const { rules } = compileStyles(root, ctx)
    assert.ok(!rules.includes('@keyframes'), rules)
    assert.ok(!rules.includes('animation'), rules)
  }
})
