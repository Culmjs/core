import '../asWritten.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { type Look, type Node } from '../../src/document/index.ts'
import { KINDS } from '../../src/document/kinds.ts'
import { compilePage, compileSurface } from '../../src/compile/index.ts'
import { compileStyles } from '../compileStyles.ts'
import {
  checkStyle,
  declCss,
  EASES,
  hint,
  PROPS,
} from '../../src/style/decl.ts'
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
import { node, projectsList, sampleRegistry, siteWith } from '../kit.ts'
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
// the look of this file is `auto`, so the dark band follows the light rule inside its guards
const shimmered = (c: string, dark = true) =>
  `${REDUCED}{${SHIMMER_FRAMES}}@supports ((-webkit-background-clip:text) or (background-clip:text)) and (color:color-mix(in oklab,red,red)){@media (forced-colors:none){${REDUCED}{${shimmerRule(c)}${dark ? darkBand(c) : ''}}}}`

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
    ['style.when[0].decl.animate applies on the base layer only'],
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
    'ease',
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
  assert.ok(css.includes(shimmered('.c1')), css)
  // nothing of it outside the guard: the plain colour is what a browser without the guard shows
  assert.equal(css.split('-webkit-text-fill-color:transparent').length, 2)
  assert.equal(css.split('@keyframes').length, 2)
})

// shadcn's dark centre (`@variant dark` of its shimmer utility), and the two stops beside it mixed half-way with the letters
const HI =
  'oklch(from currentColor max(0.8, calc(l + 0.4)) c h / calc(alpha + 0.4))'
const MID = `color-mix(in oklch,${HI},currentColor 50%)`
const DARK_GRADIENT = `linear-gradient(110deg,currentColor calc(50% - 3ch - 40px),${MID} calc(50% - 1.5ch - 20px),${HI} 50%,${MID} calc(50% + 1.5ch + 20px),currentColor calc(50% + 3ch + 40px))`
const darkBand = (c: string) => {
  const on = (scheme: string) =>
    `${c
      .split(',')
      .map(x => `:where(.s-site.s-scheme-${scheme}) ${x}`)
      .join(',')}{background-image:${DARK_GRADIENT}}`
  return `@supports (color:oklch(from red l c h)){${on('dark')}@media (prefers-color-scheme: dark){${on('auto')}}}`
}

test("a shimmer has its own highlight in dark: shadcn's band, after the light rule, under the saved dark scheme and the system one", () => {
  const css = rules(
    words('a', base('shimmer')),
    words('b', base('shimmer', { color: 'ink' })),
  )
  assert.ok(css.includes(shimmered('.c1,.c2')), css)
  // the light band is the fallback where relative colour is missing; the dark rule changes the image only
  assert.equal(css.split('background-image:').length, 4)
})

test('the dark band is written only on a page that has a shimmer and a dark scheme', () => {
  const fixed = (dark: Look['dark']) =>
    sheet('live', { look: { ...look, dark } }, words('a', base('shimmer')))
      .rules
  assert.ok(!fixed('light').includes('oklch(from'), fixed('light'))
  for (const d of ['auto', 'dark'] as const)
    assert.ok(fixed(d).includes(darkBand('.c1')), d)
  const none = rules(
    words('a', base('spin'), 'box'),
    words('b', base('pulse'), 'box'),
  )
  assert.ok(!none.includes('oklch(from'), none)
  assert.ok(
    !sheet('edit', {}, words('a', base('shimmer'))).rules.includes(
      'oklch(from',
    ),
  )
})

test('a light-look page with a scheme action on any node gets the dark band too: its visitor can switch it to dark', () => {
  const light = { look: { ...look, dark: 'light' as const } }
  for (const kind of ['button', 'box'])
    for (const act of ['dark', 'toggle']) {
      const css = sheet('live', light, words('a', base('shimmer')), {
        ...words('b', {}, kind),
        on: [{ on: 'click', do: { scheme: act } }],
      } as Node).rules
      assert.ok(css.includes(shimmered('.c1')), `${kind} ${act}: ${css}`)
    }
  const other = {
    ...words('b', {}, 'button'),
    on: [{ on: 'click', do: { open: 'x' } }],
  } as Node
  assert.ok(
    !sheet('live', light, words('a', base('shimmer')), other).rules.includes(
      'oklch(from',
    ),
  )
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
  assert.ok(
    r.css.includes(`:where(.s-site.s-scheme-dark) `) &&
      r.css.includes('oklch(from currentColor'),
    r.css,
  )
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

// --- what a loop owns: nothing else on the block may write it

const px = (v: number) => ({ n: v, unit: 'px' as const })
/** The sentence a block is refused with when a loop's own property is also written (`what`: the word for it). */
const DRIVES = (loop: string, what: string, paths: string[]) =>
  `Its animate ${loop} drives the block's ${what}, which its ${paths.join(', ')} also set${paths.length === 1 ? 's' : ''}, so one of them would not show: remove one, or put the ${loop} on a block inside it or around it.`
/** A block `x` (inside a tracked box, so a `follow` is allowed) holding `style` and `props`: what the document is refused with, as [node, path, message]. */
const held = (
  kind: string,
  style: unknown,
  props: object = {},
  more: object = {},
) =>
  validateSite(
    put({
      id: 'w',
      kind: 'box',
      name: 'w',
      slot: fs(),
      props: { track: true },
      state: [{ name: 'e', values: 'on-off', initial: 'off' }],
      children: [
        // a field has to be inside a form: without one every place below is refused for that alone
        kind === 'field'
          ? {
              id: 'fm',
              kind: 'form',
              name: 'fm',
              slot: {},
              children: [
                { id: 'x', kind, name: 'x', slot: {}, props, style, ...more },
              ],
            }
          : { id: 'x', kind, name: 'x', slot: {}, props, style, ...more },
      ],
    }),
    reg,
  ).map(p => [p.nodeId, p.path, p.message])
const TEXT = { level: 'p', runs: [{ text: 'a' }] }
const BUTTON = { label: 'Go' }
const FILL = {
  angle: 90,
  stops: [
    { color: 'brand', at: 0 },
    { color: 'ink', at: 100 },
  ],
}
const refused = (
  kind: string,
  loop: string,
  style: unknown,
  what: string,
  paths: string[],
  props: object = {},
) =>
  assert.deepEqual(
    held(kind, style, props),
    [['x', 'style.base.animate', DRIVES(loop, what, paths)]],
    `${kind} ${loop} ${paths}`,
  )

test('a shimmer is refused beside a fill, a gradient, an image or a text stroke, in any layer: its background is the letters', () => {
  // the whole sentence once, as an author reads it
  assert.deepEqual(held('button', base('shimmer', { bg: 'brand' }), BUTTON), [
    [
      'x',
      'style.base.animate',
      "Its animate shimmer drives the block's background, which its style.base.bg also sets, so one of them would not show: remove one, or put the shimmer on a block inside it or around it.",
    ],
  ])
  refused(
    'text',
    'shimmer',
    base('shimmer', { gradient: FILL }),
    'background',
    ['style.base.gradient'],
    TEXT,
  )
  refused(
    'button',
    'shimmer',
    { ...base('shimmer'), hover: { bg: 'ink' } },
    'background',
    ['style.hover.bg'],
    BUTTON,
  )
  refused(
    'text',
    'shimmer',
    { ...base('shimmer'), dark: { bg: 'ink' } },
    'background',
    ['style.dark.bg'],
    TEXT,
  )
  refused(
    'text',
    'shimmer',
    base('shimmer', { textStroke: { width: 1, color: 'ink' } }),
    'background',
    ['style.base.textStroke'],
    TEXT,
  )
  // every key that clashes is named, in the order of the layers
  refused(
    'button',
    'shimmer',
    {
      ...base('shimmer', { bg: 'brand' }),
      hover: { bg: 'ink' },
      phone: { gradient: FILL },
      when: [{ state: 'e', is: 'on', decl: { bg: 'line' } }],
    },
    'background',
    [
      'style.base.bg',
      'style.phone.gradient',
      'style.hover.bg',
      'style.when[0].decl.bg',
    ],
    BUTTON,
  )
})

test('a pulse is refused beside an opacity of any layer or state but its own resting one in base', () => {
  const dims = (layer: object) => ({ ...base('pulse'), ...layer })
  for (const [layer, path] of [
    [{ hover: { opacity: 0.2 } }, 'style.hover.opacity'],
    [{ open: { opacity: 0.2 } }, 'style.open.opacity'],
    [{ tablet: { opacity: 0.2 } }, 'style.tablet.opacity'],
    [{ phone: { opacity: 0.2 } }, 'style.phone.opacity'],
    [{ dark: { opacity: 0.2 } }, 'style.dark.opacity'],
    [
      { when: [{ state: 'e', is: 'on', decl: { opacity: 0 } }] },
      'style.when[0].decl.opacity',
    ],
  ] as const)
    refused('box', 'pulse', dims(layer), 'opacity', [path])
  // a block that a state shows with an opacity of 1 and base hides at 0: the open look is the clash
  const shown = {
    base: {
      hidden: true,
      opacity: 0,
      animate: 'pulse',
      transition: { what: 'opacity', ms: 200, ease: 'sine', opening: true },
    },
    when: [{ state: 'e', is: 'on', decl: { hidden: false, opacity: 1 } }],
  }
  refused('box', 'pulse', shown, 'opacity', ['style.when[0].decl.opacity'], {})
})

test('a spin is refused beside a follow that turns, in any layer, and a loop beside a key that writes its own property in a layer is named by the key', () => {
  refused('box', 'spin', base('spin', { follow: { rotate: 30 } }), 'rotation', [
    'style.base.follow',
  ])
  refused(
    'box',
    'spin',
    { ...base('spin'), hover: { follow: { x: 10, rotate: 30 } } },
    'rotation',
    ['style.hover.follow'],
  )
})

test('what stays accepted beside a loop: a base opacity under a pulse, a rotate, scale or move under a spin, a follow that only moves, a fill under a pulse or a spin, a colour under a shimmer, a transition', () => {
  const ok = (kind: string, style: unknown, props: object = {}) =>
    assert.deepEqual(held(kind, style, props), [], JSON.stringify(style))
  for (const o of [0.8, 0.3]) ok('box', base('pulse', { opacity: o }))
  ok('box', {
    ...base('spin', { rotate: 45, scale: 1.2 }),
    hover: { rotate: 90, scale: 1.5 },
  })
  ok('box', base('spin', { move: { x: px(4), y: px(0) } }))
  ok('box', { ...base('spin'), hover: { move: { x: px(4), y: px(0) } } })
  ok('box', base('spin', { follow: { x: 10, y: 5, scale: 0.5 } }))
  ok('box', { ...base('spin'), phone: { follow: { x: 10 } } })
  for (const loop of ['pulse', 'spin']) {
    ok('box', { ...base(loop, { bg: 'brand' }), hover: { bg: 'ink' } })
    ok('box', base(loop, { gradient: FILL }))
  }
  ok('box', base('spin', { opacity: 0.5 }))
  ok(
    'text',
    { ...base('shimmer', { color: 'ink' }), dark: { color: 'brand' } },
    TEXT,
  )
  ok('button', base('shimmer', { surface: 'button' }), BUTTON)
  for (const loop of ['pulse', 'spin'])
    ok(
      'box',
      base(loop, { transition: { what: 'all', ms: 200, ease: 'smooth' } }),
    )
})

test('a loop is judged where it is used: a part, its override and its look, each refused at the instance with the composed path', () => {
  const verdict = (m: Node, instance: object = {}, extra: object = {}) =>
    validateSite(
      withComps([using(instance)], comp('card', m, extra as never)),
      reg,
    )
      .filter(p => /animate/.test(`${p.path}`))
      .map(p => [p.nodeId, p.path, p.message])
  // the master has a pulse and the use's override dims it in hover
  assert.deepEqual(
    verdict(master(base('pulse')), {
      overrides: { p: { style: { hover: { opacity: 0.1 } } } },
    }),
    [
      [
        'i1',
        'parts.p.style.base.animate',
        DRIVES('pulse', 'opacity', ['style.hover.opacity']),
      ],
    ],
  )
  // the master has a shimmer and the override gives the part a fill in hover
  assert.deepEqual(
    verdict(master(base('shimmer'), 'text'), {
      overrides: { p: { style: { hover: { bg: 'brand' } } } },
    }),
    [
      [
        'i1',
        'parts.p.style.base.animate',
        DRIVES('shimmer', 'background', ['style.hover.bg']),
      ],
    ],
  )
  // a look gives the part the opacity
  const props = [
    {
      key: 'look',
      label: 'Look',
      type: 'choice' as const,
      options: ['a', 'b'],
    },
  ]
  const variants = [
    {
      when: { look: 'a' },
      patch: { p: { style: { hover: { opacity: 0.4 } } } },
    },
  ]
  const looked = (look: string) =>
    validateSite(
      withComps(
        [using({ set: { look } })],
        comp('card', master(base('pulse')), { props, variants } as never),
      ),
      reg,
    )
      .filter(p => /animate/.test(`${p.path}`))
      .map(p => [p.nodeId, p.path, p.message])
  assert.deepEqual(looked('a'), [
    [
      'i1',
      'parts.p.style.base.animate',
      DRIVES('pulse', 'opacity', ['style.hover.opacity']),
    ],
  ])
  assert.deepEqual(looked('b'), [])
})

// --- a motion on the block

const MOVE = (target: unknown, more: object = {}) => ({
  trigger: 'load',
  steps: [
    {
      target,
      from: { opacity: 0 },
      to: { opacity: 1 },
      durationMs: 400,
      ease: 'ease-out',
    },
  ],
  ...more,
})
const MOVED = (target: string, loop: string) =>
  `This step moves ${target}, which has animate ${loop}, and a motion would replace or hold what the loop draws: put the ${loop} on a block inside it, or the motion on a block around it.`
const motionAt = (root: Node) =>
  validateSite(put({ ...root, slot: fs() }), reg)
    .filter(p => /^motion/.test(`${p.path}`))
    .map(p => [p.nodeId, p.path, p.message])

const FADED = (target: string) =>
  `This step moves ${target}, which has an edgeFade, and a motion would replace the animation that draws the fade: put the edgeFade on a block inside it, or the motion on a block around it.`

test('a motion step on a block with an edgeFade is refused at motion.steps.<i>, on any layer and for a scroll or a load trigger; on its parent or its child it is accepted', () => {
  const fade = { base: { overflow: 'scroll-x' }, phone: { edgeFade: true } }
  for (const trigger of ['scroll', 'load']) {
    const m = { ...MOVE('self'), trigger }
    assert.deepEqual(
      motionAt(n('x', 'row', { style: fade, motion: m })),
      [['x', 'motion.steps.0', FADED('the block itself')]],
      trigger,
    )
    const kid = n('k', 'row', { style: fade })
    assert.deepEqual(
      motionAt(
        n('x', 'box', {
          children: [kid],
          motion: { ...MOVE({ id: 'k' }), trigger },
        }),
      ),
      [['x', 'motion.steps.0', FADED('"k"')]],
      `${trigger} by id`,
    )
    assert.deepEqual(
      motionAt(n('x', 'box', { children: [kid], motion: m })),
      [],
      `${trigger} parent`,
    )
    assert.deepEqual(
      motionAt(
        n('x', 'row', {
          style: fade,
          children: [n('c', 'box', { motion: m })],
        }),
      ),
      [],
      `${trigger} child`,
    )
  }
})

test('a motion step on a block that loops is refused at motion.steps.<i>, CSS-driven or script-driven, for each loop; on its parent or its child it is accepted', () => {
  for (const [loop, kind, props] of [
    ['spin', 'box', {}],
    ['pulse', 'box', {}],
    ['shimmer', 'text', TEXT],
  ] as const) {
    // the block holds the motion, and targets itself
    for (const [how, extra] of [
      ['CSS', {}],
      ['script', { host: true }],
    ] as const)
      assert.deepEqual(
        motionAt(
          n('x', kind, {
            props,
            style: base(loop),
            motion: MOVE('self', extra),
          }),
        ),
        [['x', 'motion.steps.0', MOVED('the block itself', loop)]],
        `${loop} ${how}`,
      )
    // a parent holds the motion and targets the block by id, or all its children
    const kid = n('k', kind, { props, style: base(loop) })
    assert.deepEqual(
      motionAt(n('x', 'box', { children: [kid], motion: MOVE({ id: 'k' }) })),
      [['x', 'motion.steps.0', MOVED('"k"', loop)]],
      `${loop} by id`,
    )
    assert.deepEqual(
      motionAt(n('x', 'box', { children: [kid], motion: MOVE('children') })),
      [['x', 'motion.steps.0', MOVED('"k"', loop)]],
      `${loop} by children`,
    )
    // the parent itself as the target, the block beside it, or a child of the block
    assert.deepEqual(
      motionAt(n('x', 'box', { children: [kid], motion: MOVE('self') })),
      [],
      `${loop} parent`,
    )
    const inner = n('x', kind, {
      props,
      style: base(loop),
      children: [n('c', 'box', { motion: MOVE('self') })],
    })
    assert.deepEqual(motionAt(inner), [], `${loop} child`)
  }
})

const SPLIT = (unit: string) =>
  `This step moves the ${unit} of a text with animate shimmer, which paints the letters from the block's background; ${unit} that move by themselves leave it: drop the step or the shimmer, or use a pulse.`

test('a split-unit motion (letters, words, lines) is refused on a shimmering text, CSS-driven or script-driven; beside a spin or a pulse it is accepted', () => {
  for (const unit of ['letters', 'words', 'lines'])
    for (const extra of [{}, { host: true }])
      assert.deepEqual(
        motionAt(
          n('x', 'text', {
            props: TEXT,
            style: base('shimmer'),
            motion: MOVE(unit, extra),
          }),
        ),
        [['x', 'motion.steps.0', SPLIT(unit)]],
        `${unit} ${JSON.stringify(extra)}`,
      )
  // the spans move inside a block that spins or pulses, and both show
  for (const [loop, unit] of [
    ['pulse', 'letters'],
    ['spin', 'words'],
  ] as const)
    assert.deepEqual(
      motionAt(
        n('x', 'text', {
          props: TEXT,
          style: base(loop),
          motion: MOVE(unit),
        }),
      ),
      [],
      loop,
    )
  // a text with no loop, and a step on the shimmering text's own block, are as they were
  assert.deepEqual(
    motionAt(n('x', 'text', { props: TEXT, motion: MOVE('letters') })),
    [],
  )
})

test('a shimmering button with a split step gets the one sentence that says only text can be split, and not the shimmer one', () => {
  for (const unit of ['letters', 'words', 'lines'])
    assert.deepEqual(
      motionAt(
        n('x', 'button', {
          props: { label: 'Go' },
          style: base('shimmer'),
          motion: MOVE(unit),
        }),
      ).map(p => p[2]),
      ['Only text can be split into lines, words or letters.'],
      unit,
    )
})

test('a code text with a shimmer and a run bg is accepted: the compiler writes no run style on code', () => {
  assert.deepEqual(
    held('text', base('shimmer'), {
      level: 'code',
      runs: [{ text: 'a', style: { bg: 'brand' } }],
    }),
    [],
  )
  // any other level still clashes
  assert.equal(
    held('text', base('shimmer'), {
      level: 'p',
      runs: [{ text: 'a', style: { bg: 'brand' } }],
    }).length,
    1,
  )
})

test('a split-unit motion of a part that an override makes shimmer is refused at the instance, with the composed path', () => {
  const m = node('root', 'box', [
    txt('title'),
    n('p', 'text', { props: TEXT, motion: MOVE('letters') }),
  ])
  const found = (instance: object) =>
    validateSite(withComps([using(instance)], comp('card', m)), reg)
      .filter(p => /motion/.test(`${p.path}`))
      .map(p => [p.nodeId, p.path, p.message])
  assert.deepEqual(found({ overrides: { p: { style: base('shimmer') } } }), [
    ['i1', 'parts.p.motion.steps.0', SPLIT('letters')],
  ])
  assert.deepEqual(found({}), [])
})

test('a run with a bg inside a shimmering text is refused at style.base.animate, naming the run; a run colour, weight or underline is accepted', () => {
  const runs = (...r: object[]) => ({ level: 'p', runs: r })
  assert.deepEqual(
    held(
      'text',
      base('shimmer'),
      runs({ text: 'a' }, { text: 'b', style: { bg: 'brand' } }),
    ),
    [
      [
        'x',
        'style.base.animate',
        "Its animate shimmer drives the block's background, which its props.runs[1].style.bg also sets, so one of them would not show: remove one, or put the shimmer on a block inside it or around it.",
      ],
    ],
  )
  // the block's own fill and a run's are one sentence, the block's first
  assert.deepEqual(
    held(
      'text',
      base('shimmer', { gradient: FILL }),
      runs({ text: 'a', style: { bg: 'ink' } }),
    ).map(p => p[2]),
    [
      DRIVES('shimmer', 'background', [
        'style.base.gradient',
        'props.runs[0].style.bg',
      ]),
    ],
  )
  assert.deepEqual(
    held(
      'text',
      base('shimmer'),
      runs({
        text: 'a',
        style: { color: 'brand', weight: 700, underline: true },
      }),
    ),
    [],
  )
  // a pulse or a spin takes a run with a bg
  for (const loop of ['pulse', 'spin'])
    assert.deepEqual(
      held('text', base(loop), runs({ text: 'a', style: { bg: 'brand' } })),
      [],
      loop,
    )
})

test('a details owns its block, not its summary: a pulse beside a summary of every key is accepted, and a shimmer is refused once, by the sentence about letters', () => {
  const summary = {
    padding: 16,
    radius: 6,
    bg: 'brand',
    color: 'ink',
    underline: true,
    shadow: 'soft',
  }
  const props = { summary: 'Question' }
  assert.deepEqual(
    held(
      'details',
      { ...base('pulse', { summary }), hover: { summary: { bg: 'ink' } } },
      props,
    ),
    [],
  )
  assert.deepEqual(
    held('details', base('shimmer', { summary: { bg: 'brand' } }), props),
    [['x', 'style.base.animate', SHIMMER_ONLY]],
  )
})

test('a motion of a component that reaches a part an override makes loop is refused at the instance, with the composed path', () => {
  const m = { ...master(undefined), motion: MOVE({ id: 'p' }) } as Node
  const found = (instance: object) =>
    validateSite(withComps([using(instance)], comp('card', m)), reg)
      .filter(p => /motion/.test(`${p.path}`))
      .map(p => [p.nodeId, p.path, p.message])
  assert.deepEqual(found({ overrides: { p: { style: base('spin') } } }), [
    ['i1', 'motion.steps.0', MOVED('"i1.p"', 'spin')],
  ])
  assert.deepEqual(found({}), [])
})

// --- every key

const PLACES: [string, object][] = [
  ['text', TEXT],
  ['button', BUTTON],
  ['box', {}],
  ['column', {}],
  ['grid', {}],
  ['image', { alt: 'a' }],
  ['menu', {}],
  ['box', { layer: 'dialog' }],
  ['details', { summary: 'Question' }],
  ['field', { name: 'email', label: 'Email' }],
  // a range is tried before a switch, since it takes the same keys; it writes its thumb on pseudo-elements of its own
  ['field', { name: 'email', label: 'Email', input: 'range' }],
  // a switch takes the keys only a tick control does (a drawn control's mark and appearance)
  ['field', { name: 'email', label: 'Email', input: 'switch' }],
]
/** The CSS properties a key's compiled text writes: the names before each colon, read without the compiler's own helper. */
const WRITTEN = (key: string, value: unknown): string[] =>
  declCss(
    { [key]: value } as never,
    { fileUrl: () => '/f', fontFamily: () => 'x' },
    true,
  )
    .split(';')
    .map(d => d.slice(0, d.indexOf(':')).trim())
/** Another value of a key whose example does not write what a loop owns: a follow that turns writes the `rotate` property. */
const MORE: Record<string, unknown[]> = {
  follow: [{ rotate: 30 }],
  // a details' summary is another element: its bg is no clash (and its example writes no background)
  summary: [{ bg: 'brand' }],
}
const OWNED = {
  spin: (p: string) => p === 'rotate',
  pulse: (p: string) => p === 'opacity',
  shimmer: (p: string) =>
    /^(-webkit-)?background(-|$)/.test(p) || p === '-webkit-text-fill-color',
} as const
const owned = (loop: keyof typeof OWNED, key: string, value: unknown) =>
  WRITTEN(key, value).some(p => /^animation(-|$)/.test(p) || OWNED[loop](p))

test('every style key beside every loop, in base, in hover, in md and sm and (on the kinds that take it) in disabled: the verdict is what the key compiles to, and the keys that clash are the three lists', () => {
  const clashes: Record<string, string[]> = { spin: [], pulse: [], shimmer: [] }
  const untested: string[] = []
  // what a loop clashes with in the disabled layer, which takes paint and opacity only
  const inDisabled: string[] = []
  for (const loop of ['spin', 'pulse', 'shimmer'] as const) {
    for (const key of Object.keys(PROPS)) {
      if (key === 'animate') continue
      const { example } = (PROPS as Record<string, { example: unknown }>)[key]!
      for (const value of [example, ...(MORE[key] ?? [])]) {
        let tested = false
        for (const layer of [
          'base',
          'hover',
          'md',
          'sm',
          'disabled',
        ] as const) {
          const style: unknown =
            layer === 'base'
              ? { base: { animate: loop, [key]: value } }
              : { base: { animate: loop }, [layer]: { [key]: value } }
          // the first place that takes the key and the loop and is refused for nothing else
          for (const [kind, props] of PLACES) {
            if (loop === 'shimmer' && kind !== 'text' && kind !== 'button')
              continue
            if (
              layer === 'disabled' &&
              !KINDS[kind as 'box'].states.includes('disabled')
            )
              continue
            const problems = held(kind, style, props)
            if (problems.some(p => p[1] !== 'style.base.animate')) continue
            const drove = problems.some(p =>
              /^Its animate \w+ drives the block's/.test(`${p[2]}`),
            )
            const expect =
              owned(loop, key, value) &&
              !(loop === 'pulse' && layer === 'base' && key === 'opacity')
            assert.equal(
              drove,
              expect,
              `${loop} ${layer}.${key} on ${kind}: ${JSON.stringify(problems)}`,
            )
            if (drove && !clashes[loop]!.includes(key)) clashes[loop]!.push(key)
            if (drove && layer === 'disabled') inDisabled.push(`${loop} ${key}`)
            tested = true
            break
          }
        }
        if (!tested && owned(loop, key, value)) untested.push(`${loop} ${key}`)
      }
    }
  }
  // a field takes an input and a mark and a details a summary, and none takes a shimmer (it shows no letters of its own; a mark paints a thumb or a check on ::before, never the field's own background); markerColor writes --s-mc only
  assert.deepEqual(untested, [
    'shimmer input',
    'shimmer mark',
    'shimmer summary',
  ])
  // a pulse beside the disabled opacity, and on a text or a button a shimmer beside a disabled background: a spin owns only `rotate`, which no paint key writes
  assert.deepEqual(inDisabled, [
    'pulse opacity',
    'shimmer bg',
    'shimmer bgImage',
    'shimmer bgClip',
    'shimmer gradient',
  ])
  assert.deepEqual(clashes, {
    // edgeFade writes `animation` (its scroll-driven fade), so a loop beside it is refused
    spin: ['edgeFade', 'follow'],
    pulse: ['opacity', 'edgeFade'],
    shimmer: ['bg', 'bgImage', 'bgClip', 'gradient', 'textStroke', 'edgeFade'],
  })
})

// --- two places a page is made

test('a block in the site header plays its loop as one in the page does', () => {
  const header = node('hdr', 'row', [
    n('ht', 'text', { props: TEXT, style: base('shimmer', { color: 'ink' }) }),
  ])
  const page = compilePage(siteWith([], { header }), 'home', {
    registry: sampleRegistry(),
    mode: 'live',
  })
  assert.ok(page.ok, JSON.stringify(!page.ok && page.problems))
  const c = /\.(c\d+)\{[^}]*--s-an:shimmer/.exec(page.css)?.[1]
  assert.ok(c, page.css)
  assert.ok(page.css.includes(shimmered(`.${c}`)), page.css)
})

test('a block in a row of a live list is accepted and plays its loop, as the rule of its class says', () => {
  const list: Node = {
    ...projectsList(),
    live: { source: 'items', load: 'view', rows: 'rows' },
  }
  list.children![0]!.children![0]!.style = base('pulse', {
    opacity: 0.8,
  }) as Node['style']
  const doc = siteWith([list], {
    backends: [{ name: 'api', url: 'https://api.example.com' }],
    liveSources: [{ name: 'items', backend: 'api', path: '/items' }],
  })
  assert.deepEqual(validateSite(doc, sampleRegistry()), [])
  const page = compilePage(doc, 'home', {
    registry: sampleRegistry(),
    mode: 'live',
  })
  assert.ok(page.ok, JSON.stringify(!page.ok && page.problems))
  const c = /\.(c\d+)\{[^}]*opacity:0\.8;--s-an:pulse\}/.exec(page.css)?.[1]
  assert.ok(c, page.css)
  assert.ok(
    page.css.includes(`${REDUCED}{${PULSE_FRAMES}${pulseRule(`.${c}`)}}`),
    page.css,
  )
})

// --- an icon block that spins

/** The kit's spinner as an icon: lucide's loader-circle, turned by `animate`. */
const ICON_SPINNER: Node = {
  id: 'is',
  kind: 'icon',
  name: 'Spinner',
  slot: {},
  props: { name: 'loader-circle', label: 'Loading' },
  style: { base: { size: 16, animate: 'spin' } },
}

test('an icon named loader-circle with animate spin compiles its playing rule, on the span that holds the glyph', () => {
  const r = compilePage(siteWith([ICON_SPINNER]), 'home', {
    registry: sampleRegistry(),
    mode: 'live',
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  assert.ok(r.html.includes(SPIN), r.html)
  assert.ok(
    r.html.includes(
      '<span class="c1"><svg viewBox="0 0 24 24" width="1em" height="1em" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg></span>',
    ),
    r.html,
  )
  // the block is a box the turn can use: inline-flex, so it has a centre of its own
  assert.ok(r.html.includes('.c1{display:inline-flex;'), r.html)
})

test('on a site a shimmer waits far from the window, and never in a layer or a fixed block; a surface has no such rule', () => {
  const fixed = n('f', 'box', {
    style: { base: { position: 'fixed' } },
    children: [words('t', base('shimmer'))],
  })
  const r = compilePage(siteWith([fixed]), 'home', {
    registry: sampleRegistry(),
    mode: 'live',
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  assert.match(
    r.html,
    /@supports \(timeline-trigger:--s-iv view\(\)\)\{\.\w+\{timeline-trigger:--s-iv view\(block -50%\);animation-trigger:var\(--s-tr,--s-iv play pause\)\}dialog,\[popover\],\.\w+\{--s-tr:none\}\}/,
  )
  const surface = sheet(
    'live',
    { parts: undefined },
    words('t', base('shimmer')),
  )
  assert.ok(surface.rules.includes('s-lp-shimmer'))
  assert.doesNotMatch(surface.rules, /trigger/)
  // a spin moves without a repaint, so it needs no pause
  const spin = compilePage(siteWith([words('t', base('spin'))]), 'home', {
    registry: sampleRegistry(),
    mode: 'live',
  })
  assert.ok(spin.ok && !spin.html.includes('timeline-trigger'))
})
