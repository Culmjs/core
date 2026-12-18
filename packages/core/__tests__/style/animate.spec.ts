import assert from 'node:assert/strict'
import { test } from 'node:test'
import { type Look, type Node } from '../../src/document/index.ts'
import { KINDS } from '../../src/document/kinds.ts'
import { compilePage, compileSurface } from '../../src/compile/index.ts'
import { compileStyles } from '../../src/compile/styles.ts'
import { checkStyle, EASES, hint, PROPS } from '../../src/style/decl.ts'
import { restated } from '../../src/style/openingPlan.ts'
import { DECL_SCHEMAS } from '../../src/style/index.ts'
import { validateSite } from '../../src/validate/index.ts'
import {
  found,
  n,
  PROFILE,
  surfaceDoc,
  surfaceRegistry,
} from '../surfaceKit.ts'
import { node } from '../kit.ts'
import { SKELETON, SPINNER, TITLE } from '../animateKit.ts'
import {
  comp,
  fs,
  put,
  reg,
  txt,
  using,
  withComps,
} from '../validate/helpers.ts'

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
const sheet = (
  mode: 'live' | 'edit',
  more: object,
  ...children: Node[]
): ReturnType<typeof compileStyles> =>
  compileStyles(
    { id: 'root', kind: 'free', name: 'P', slot: {}, children } as Node,
    {
      look,
      mode,
      style: { fileUrl: () => undefined, fontFamily: () => 'x' },
      ...more,
    },
  )
const rules = (...children: Node[]) => sheet('live', {}, ...children).rules
const words = (id: string, style: unknown, kind = 'text'): Node =>
  n(id, kind, {
    props:
      kind === 'button'
        ? { label: 'Go' }
        : { level: 'p', runs: [{ text: 'Uploading' }] },
    style,
  })
const base = (animate: unknown, more: object = {}) => ({
  base: { animate, ...more },
})

// What the shared rules write, as they are at this commit.
const REDUCED = '@media (prefers-reduced-motion: no-preference)'
const SPIN_FRAMES = '@keyframes s-lp-spin{to{rotate:360deg}}'
const PULSE_FRAMES = '@keyframes s-lp-pulse{50%{opacity:.5}}'
const SHIMMER_FRAMES =
  '@keyframes s-lp-shimmer{from{background-position:100% 0}to{background-position:0 0}}'
const spinRule = (c: string) => `${c}{animation:s-lp-spin 1s linear infinite}`
const pulseRule = (c: string) =>
  `${c}{animation:s-lp-pulse 2s cubic-bezier(0.4,0,0.6,1) infinite}`
const SPIN = `${REDUCED}{${SPIN_FRAMES}${spinRule('.c1')}}`
const PULSE = `${REDUCED}{${PULSE_FRAMES}${pulseRule('.c1')}}`
const GRADIENT =
  'linear-gradient(110deg,currentColor calc(50% - 3ch - 40px),color-mix(in oklab,currentColor 60%,transparent) calc(50% - 1.5ch - 20px),color-mix(in oklab,currentColor 20%,transparent) 50%,color-mix(in oklab,currentColor 60%,transparent) calc(50% + 1.5ch + 20px),currentColor calc(50% + 3ch + 40px))'
const shimmerRule = (c: string) =>
  `${c}{background-image:${GRADIENT};background-size:calc(200% + 6ch + 80px) 100%;background-repeat:no-repeat;-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;animation:s-lp-shimmer 2s linear infinite}`
// the keyframes of every loop a page uses are in the first reduced-motion block; the shimmer's rule is nested under its three guards
const SHIMMER = `${REDUCED}{${SHIMMER_FRAMES}}@supports ((-webkit-background-clip:text) or (background-clip:text)) and (color:color-mix(in oklab,red,red)){@media (forced-colors:none){${REDUCED}{${shimmerRule('.c1')}}}}`

// --- the decl

test('animate takes pulse, spin or shimmer and nothing else, and writes a marker only', () => {
  const check = (v: unknown) =>
    checkStyle('text', { base: { animate: v } }).problems
  for (const ok of ['pulse', 'spin', 'shimmer'])
    assert.deepEqual(check(ok), [], ok)
  for (const bad of ['Spin', 'loop', '', 1, true, null, {}, ['spin']])
    assert.deepEqual(
      check(bad),
      [
        `style.base.animate has a value that is not allowed; it takes ${hint('animate')}`,
      ],
      JSON.stringify(bad),
    )
  assert.equal(hint('animate'), '"pulse"|"spin"|"shimmer", for example "spin"')
  // the animation is written once per page, with the rest of the page's shared rules, so the block's own rule holds a marker
  assert.equal(PROPS.animate.css('spin'), '--s-an:spin')
})

test('animate is a base-layer decl: every other layer refuses it, and a dark state layer refuses it too', () => {
  const where = (layer: string) =>
    checkStyle('box', { [layer]: { animate: 'spin' } }).problems
  for (const layer of ['hover', 'dark', 'tablet', 'phone', 'open'])
    assert.deepEqual(
      where(layer),
      [`style.${layer}.animate applies on the base layer only`],
      layer,
    )
  assert.deepEqual(
    checkStyle('box', {
      when: [{ state: 'e', is: 'on', decl: { animate: 'spin' } }],
    }).problems,
    [
      'style.when[0].animate applies on the base layer only'.replace(
        '[0].',
        '[0].decl.',
      ),
    ],
  )
  // the base-layer rule is read before the dark layers' own (paint only), so a dark state layer names the base layer
  assert.deepEqual(where('darkHover'), [
    'style.darkHover.animate applies on the base layer only',
  ])
})

test('every kind that takes a transition takes animate', () => {
  const kinds = Object.entries(KINDS).filter(([, k]) =>
    k.styles.includes('transition'),
  )
  assert.ok(kinds.length > 10)
  for (const [name, k] of kinds) assert.ok(k.styles.includes('animate'), name)
  // a table row takes MOTION, so it takes animate
  assert.ok(KINDS['table-row'].styles.includes('animate'))
})

test('the transition ease sine is the cubic-bezier the pulse uses, and the other eases are as they were', () => {
  assert.equal(EASES.sine, 'cubic-bezier(0.4,0,0.6,1)')
  assert.deepEqual(Object.keys(EASES), [
    'smooth',
    'out',
    'in-out',
    'spring',
    'linear',
    'sine',
  ])
  assert.deepEqual(
    checkStyle('box', {
      base: { transition: { what: 'opacity', ms: 200, ease: 'sine' } },
    }).problems,
    [],
  )
  assert.ok(
    rules(
      n('b', 'box', {
        style: {
          base: { transition: { what: 'opacity', ms: 200, ease: 'sine' } },
        },
      }),
    ).includes('transition-timing-function:cubic-bezier(0.4,0,0.6,1)'),
  )
})

// --- compile

test('a spin is one keyframes and one class rule, written under the reduced-motion query', () => {
  const css = rules(words('a', base('spin'), 'box'))
  assert.ok(css.includes(SPIN), css)
  assert.equal(css.split('@keyframes').length, 2)
})

test('a pulse is the opacity to .5 at the half, 2 s, with the sine curve', () => {
  const css = rules(words('a', base('pulse'), 'box'))
  assert.ok(css.includes(PULSE), css)
})

test('a shimmer is a gradient clipped to the letters, only where the clip, color-mix, colour and motion all hold', () => {
  const css = rules(words('a', base('shimmer')))
  assert.ok(css.includes(SHIMMER), css)
  // nothing of it outside the guard: the plain colour is what a browser without the guard shows
  assert.equal(css.split('-webkit-text-fill-color:transparent').length, 2)
  assert.equal(css.split('@keyframes').length, 2)
})

test('a page writes the keyframes of the loops it uses, once, and one rule for the blocks that share a loop', () => {
  const css = rules(
    words('a', base('spin'), 'box'),
    words('b', base('pulse'), 'box'),
    words('c', base('spin', { bg: '#336699' }), 'box'),
    words('d', base('shimmer')),
  )
  // every loop's keyframes and the rules of the plain loops share the first block; the shimmer's rule is under its own guards
  assert.ok(
    css.includes(
      `${REDUCED}{${SPIN_FRAMES}${PULSE_FRAMES}${SHIMMER_FRAMES}${spinRule('.c1,.c3')}${pulseRule('.c2')}}@supports`,
    ),
    css,
  )
  assert.ok(
    css.includes(
      `{@media (forced-colors:none){${REDUCED}{.c4{background-image:`,
    ),
    css,
  )
})

test('a document without animate writes nothing of it, and the editor and a measured page write the marker but no animation', () => {
  const plain = words('a', { base: { gap: 4 } }, 'box')
  assert.ok(!/s-lp-|--s-an/.test(rules(plain)))
  const spun = words('a', base('spin'), 'box')
  for (const css of [
    sheet('edit', {}, spun).rules,
    sheet('live', { still: true }, spun).rules,
  ]) {
    assert.ok(css.includes('--s-an:spin'), css)
    assert.ok(!/s-lp-|animation/.test(css), css)
  }
})

test('animate does not move the rule of the block it is on: with and without it, the rest of the base rule is the same', () => {
  const strip = (css: string) =>
    css
      .replace(/;?--s-an:\w+/g, '')
      .replace(/\{;/g, '{')
      .replace(SPIN, '')
  const style = { gap: 4, bg: '#336699' }
  assert.equal(
    strip(rules(words('a', base('spin', style), 'box'))),
    rules(words('a', { base: style }, 'box')),
  )
})

test('the spin keeps the rotate decl of the same block: rotate is written as transform, the loop as the rotate property', () => {
  const css = rules(words('a', base('spin', { rotate: 45 }), 'box'))
  assert.ok(css.includes('transform:rotate(45deg)'), css)
  assert.ok(css.includes(SPIN_FRAMES), css)
})

test('a table row compiles an animate', () => {
  const css = rules(
    n('t', 'table', {
      children: [
        n('r', 'table-row', {
          style: base('pulse'),
          children: [n('c', 'table-cell')],
        }),
      ],
    }),
  )
  assert.ok(css.includes(PULSE_FRAMES), css)
})

test('animate on a field is written once, on the label (the field, or a tick field and its group): never on the control', () => {
  const tr = { what: 'opacity', ms: 100, ease: 'sine' }
  for (const [props, label, control] of [
    [{ name: 'who', label: 'Who' }, 'c1', 'c2'],
    [{ name: 'ok', label: 'OK', input: 'checkbox' }, 'c1', 'c2'],
    [
      { name: 'ch', label: 'Ch', input: 'radio', options: ['a', 'b'] },
      'c1',
      'c3',
    ],
  ] as const) {
    const f = n('f', 'field', {
      props,
      style: base('pulse', { transition: tr }),
    })
    const s = sheet('live', {}, f)
    assert.equal(s.classOf.get('f'), label)
    assert.equal(s.classOf.get('f:control'), control)
    const TR =
      'transition-property:opacity;transition-duration:100ms;transition-timing-function:cubic-bezier(0.4,0,0.6,1);transition-delay:0ms'
    // the label carries the marker and the loop; the control keeps its transition and nothing of the loop
    assert.ok(s.rules.includes(`.${label}{${TR};--s-an:pulse}`), s.rules)
    assert.ok(s.rules.includes(`.${control}{${TR}}`), s.rules)
    assert.ok(s.rules.includes(pulseRule(`.${label}`)), s.rules)
    assert.equal(s.rules.split('--s-an').length, 2)
    assert.equal(s.rules.split('animation:s-lp-pulse').length, 2)
  }
})

test('animate and transition on one block are written side by side, each as it is alone', () => {
  const tr = { what: 'opacity', ms: 200, ease: 'smooth' }
  const both = rules(words('a', base('spin', { transition: tr }), 'box'))
  const only = rules(words('a', { base: { transition: tr } }, 'box'))
  assert.ok(both.includes(SPIN), both)
  assert.ok(both.includes('transition-duration:200ms'), both)
  assert.equal(both.replace(/;?--s-an:spin/, '').replace(SPIN, ''), only)
})

test('opening never restates animate: a state-shown block with opening, an open look and an animate writes a starting rule with no animation', () => {
  const shown = n('s', 'box', {
    style: {
      base: {
        hidden: true,
        opacity: 0,
        animate: 'spin',
        transition: { what: 'opacity', ms: 200, ease: 'sine', opening: true },
      },
      when: [{ state: 'e', is: 'on', decl: { hidden: false, opacity: 1 } }],
    },
  })
  const css = rules({
    ...n('w', 'box', { children: [shown] }),
    state: [{ name: 'e', values: 'on-off', initial: 'off' }],
  } as Node)
  const start = /@starting-style\{[^}]*\}\}/.exec(css)?.[0]
  assert.ok(start, css)
  assert.ok(!/animation|--s-an|rotate/.test(start), start)
  assert.ok(css.includes(SPIN_FRAMES), css)
  // and the plan itself leaves it out, even where an open look were to set it
  assert.deepEqual(
    restated(
      { animate: 'spin', opacity: 0 },
      { animate: 'pulse', opacity: 1 },
      ['animate', 'opacity'],
    ),
    ['opacity'],
  )
})

// --- validation

const at = (kind: string, style: unknown, props: object = {}) =>
  validateSite(
    put({
      id: 'x',
      kind,
      name: 'x',
      slot: fs(),
      props,
      style,
    }),
    reg,
  ).map(p => [p.nodeId, p.path, p.message])

const SHIMMER_ONLY =
  'Its animate shimmer paints letters, so it applies to a text or a button only: use pulse or spin here.'
const KEEP_ONE = (other: string) =>
  `Its animate and its ${other} both animate or paint the block: keep one.`

test('a shimmer is accepted on a text and a button and refused elsewhere at style.base.animate, with the sentence that says what to do', () => {
  const style = base('shimmer')
  assert.deepEqual(at('text', style, { level: 'p', runs: [{ text: 'a' }] }), [])
  assert.deepEqual(at('button', style, { label: 'Go' }), [])
  for (const kind of ['box', 'column', 'row', 'free'])
    assert.deepEqual(at(kind, style), [
      ['x', 'style.base.animate', SHIMMER_ONLY],
    ])
  // a spin and a pulse are taken where a shimmer is refused
  for (const v of ['spin', 'pulse']) assert.deepEqual(at('box', base(v)), [], v)
})

test('an animate with a pulse, an appearAfter or a textFill on the same block is refused at style.base.animate, one sentence for each', () => {
  const pulse = { kind: 'ping', ms: 1800 }
  const fill = { from: 'brand', to: 'ink', angle: 90 }
  assert.deepEqual(at('box', base('spin', { pulse })), [
    ['x', 'style.base.animate', KEEP_ONE('pulse')],
  ])
  // a pulse on another layer writes the same animation property
  assert.deepEqual(at('box', { ...base('spin'), hover: { pulse } }), [
    ['x', 'style.base.animate', KEEP_ONE('pulse')],
  ])
  assert.deepEqual(at('box', base('pulse', { appearAfter: 100 })), [
    ['x', 'style.base.animate', KEEP_ONE('appearAfter')],
  ])
  assert.deepEqual(
    at('text', base('shimmer', { textFill: fill }), {
      level: 'p',
      runs: [{ text: 'a' }],
    }),
    [['x', 'style.base.animate', KEEP_ONE('textFill')]],
  )
  // each alone is as it was
  assert.deepEqual(at('box', { base: { pulse } }), [])
})

test('a bad value, or a layer that is not base, is refused at its own path with the sentence of the decl check', () => {
  assert.deepEqual(at('box', base('wiggle')), [
    [
      'x',
      'style.base.animate',
      `Its style.base.animate has a value that is not allowed; it takes ${hint('animate')}.`,
    ],
  ])
  assert.deepEqual(at('box', { hover: { animate: 'spin' } }), [
    [
      'x',
      'style.hover.animate',
      'Its style.hover.animate applies on the base layer only.',
    ],
  ])
  assert.deepEqual(
    at('box', {
      when: [{ state: 'e', is: 'on', decl: { animate: 'spin' } }],
    }).map(x => x[2]),
    ['Its style.when[0].decl.animate applies on the base layer only.'],
  )
})

const master = (style: unknown, kind = 'box') =>
  node('root', 'box', [
    txt('title'),
    { ...n('p', kind), slot: {}, style } as Node,
  ])

test('a part of a component is judged where it is used: the master, an override and a look each may give a part the animate, and the refusal lands at the instance', () => {
  const verdict = (m: Node, instance: object = {}) =>
    validateSite(withComps([using(instance)], comp('card', m)), reg)
      .filter(p => /animate/.test(`${p.path}`))
      .map(p => [p.nodeId, p.path, p.message])
  // the master has a shimmer on a box
  assert.deepEqual(verdict(master(base('shimmer'))), [
    ['i1', 'parts.p.style.base.animate', SHIMMER_ONLY],
  ])
  // an override gives a plain box a shimmer
  assert.deepEqual(
    verdict(master(undefined), {
      overrides: { p: { style: base('shimmer') } },
    }),
    [['i1', 'parts.p.style.base.animate', SHIMMER_ONLY]],
  )
  // an override gives a part a pulse that the master's animate cannot share
  assert.deepEqual(
    verdict(master(base('spin')), {
      overrides: {
        p: { style: { base: { pulse: { kind: 'ping', ms: 900 } } } },
      },
    }),
    [['i1', 'parts.p.style.base.animate', KEEP_ONE('pulse')]],
  )
  // a spin there is taken
  assert.deepEqual(verdict(master(base('spin'))), [])
  // a look gives a plain part a shimmer: refused where an instance picks that look, taken on the other look
  const props = [
    {
      key: 'look',
      label: 'Look',
      type: 'choice' as const,
      options: ['a', 'b'],
    },
  ]
  const variants = [
    { when: { look: 'a' }, patch: { p: { style: base('shimmer') } } },
  ]
  const looked = (look: string) =>
    validateSite(
      withComps(
        [using({ set: { look } })],
        comp('card', master(undefined), { props, variants } as never),
      ),
      reg,
    )
      .filter(p => /animate/.test(`${p.path}`))
      .map(p => [p.nodeId, p.path, p.message])
  assert.deepEqual(looked('a'), [
    ['i1', 'parts.p.style.base.animate', SHIMMER_ONLY],
  ])
  assert.deepEqual(looked('b'), [])
})

// --- the authoring schema

test('the authoring schema lists animate as the three words, and the transition ease as the six', () => {
  assert.deepEqual(DECL_SCHEMAS.animate, {
    enum: ['pulse', 'spin', 'shimmer'],
  })
  const t = DECL_SCHEMAS.transition as {
    properties: { ease: { enum: string[] } }
  }
  assert.deepEqual(t.properties.ease.enum, Object.keys(EASES))
  assert.ok(t.properties.ease.enum.includes('sine'))
})

// --- a surface

test('a surface takes animate as a site does: the three kit blocks validate and compile there and carry the rules, and a shimmer on a box is refused by the same sentence', () => {
  const doc = surfaceDoc(SPINNER, SKELETON, TITLE)
  assert.deepEqual(found(doc), [])
  const r = compileSurface(doc, {
    registry: surfaceRegistry(),
    profile: PROFILE,
    links: { page: s => s, file: () => '' },
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  for (const frames of [SPIN_FRAMES, PULSE_FRAMES, SHIMMER_FRAMES])
    assert.ok(r.css.includes(frames), r.css)
  assert.ok(r.css.includes('animation:s-lp-shimmer 2s linear infinite'), r.css)
  assert.ok(!r.css.includes('@property'), r.css)
  const bad = validateSite(
    surfaceDoc(n('b', 'box', { style: base('shimmer') })),
    surfaceRegistry(),
    PROFILE,
  ).map(p => [p.nodeId, p.path, p.message])
  assert.deepEqual(bad, [['b', 'style.base.animate', SHIMMER_ONLY]])
})

test('compilePage of a live page plays the loop; the editor and a measured page write only the marker', () => {
  const doc = put({
    ...n('x', 'box', { style: base('spin') }),
    slot: fs(),
  })
  for (const [mode, plays] of [
    ['live', true],
    ['edit', false],
    ['measure', false],
  ] as const) {
    const r = compilePage(doc, 'home', { registry: reg, mode })
    assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
    assert.equal(
      r.css.includes('animation:s-lp-spin 1s linear infinite'),
      plays,
      mode,
    )
    assert.ok(r.css.includes('--s-an:spin'), mode)
  }
})

// --- what a loop does beside what else moves the block (measured in the browser spec as well)

test('a CSS motion on the same block writes its animation after the loop, so the loop does not play; a follow with rotate and a spin write the same rotate property', () => {
  const live = (style: object, more: object = {}) =>
    compilePage(
      put({ ...n('x', 'box', { style }), slot: fs(), ...more }),
      'home',
      { registry: reg, mode: 'live' },
    )
  const m = live(base('spin'), {
    motion: {
      trigger: 'load',
      steps: [
        {
          target: 'self',
          from: { opacity: 0 },
          to: { opacity: 1 },
          durationMs: 400,
          ease: 'ease-out',
        },
      ],
    },
  })
  assert.ok(m.ok, JSON.stringify(!m.ok && m.problems))
  const loop = m.css.indexOf('.c1{animation:s-lp-spin')
  const motion = m.css.search(/\.cm-t1\{animation:cm-k1-0/)
  assert.ok(loop >= 0 && motion > loop, m.css)
  const f = compilePage(
    put({
      ...n('w', 'box', {
        props: { track: true },
        children: [
          n('k', 'box', { style: base('spin', { follow: { rotate: 30 } }) }),
        ],
      }),
      slot: fs(),
    }),
    'home',
    { registry: reg, mode: 'live' },
  )
  assert.ok(f.ok, JSON.stringify(!f.ok && f.problems))
  assert.ok(f.css.includes('rotate:calc(var(--pdx,0)*30deg)'), f.css)
  assert.ok(f.css.includes(SPIN_FRAMES), f.css)
})
