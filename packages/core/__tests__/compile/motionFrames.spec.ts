import assert from 'node:assert/strict'
import test from 'node:test'
import {
  compilePage,
  createRegistry,
  validateSite,
  type Frame,
  type Motion,
  type Node,
  type SiteDocument,
  type SiteStyles,
  type Step,
} from '../../src/index.ts'
import { prepareTracks } from '../../src/compile/motionTracks.ts'
import { DEMO_PLUGIN, node, sampleRegistry, siteWith, text } from '../kit.ts'

const reg = sampleRegistry()
const MARK: SiteStyles['colors'][number] = {
  id: 'mark',
  name: 'Mark',
  value: '#a01020',
  darkValue: '#ff8090',
}
const AR = { code: 'ar', name: 'العربية', dir: 'rtl' } as const
const site = (
  steps: Partial<Step>[],
  more: Partial<Motion> = {},
  style: Node['style'] = {},
): SiteDocument => {
  const doc = siteWith([
    {
      ...node('card', 'column', [text('title', 'Reed')]),
      style,
      motion: {
        trigger: 'load',
        steps: steps.map(s => ({ target: 'self', durationMs: 300, ...s })),
        ...more,
      } as Motion,
    },
  ])
  return {
    ...doc,
    styles: {
      colors: [MARK],
      shadows: [],
      text: [],
      space: { xs: 4, s: 8, m: 16, l: 24, xl: 40, '2xl': 64 },
    },
  }
}
const said = (
  s: Partial<Step>,
  style?: Node['style'],
  registry = reg,
): [string | undefined, string][] =>
  validateSite(site([s], {}, style), registry).map(p => [p.path, p.message])
const page = (doc: SiteDocument) => {
  const r = compilePage(doc, 'home', { registry: reg })
  assert.ok(r.ok, JSON.stringify(r.problems))
  return r
}
const frames = (doc: SiteDocument) =>
  [...page(doc).css.matchAll(/@keyframes cm-k[^{]*(\{.*?\}\})/g)].map(m => m[1])
/** The tracks the script gets: a stagger puts the same steps on it. */
const scene = (doc: SiteDocument) =>
  JSON.parse(
    /data-culm-motion="([^"]*)"/
      .exec(page(doc).html)![1]!
      .replaceAll('&quot;', '"'),
  ) as { tracks: [unknown, Keyframe[], object][] }

test('frame_fields: a percent of the height, a height, a wipe and colours play in CSS and on the script', () => {
  const both = (from: Frame, to: Frame) => {
    const css = frames(site([{ from, to }]))
    const run = scene(site([{ from, to }], { trigger: 'enter-view' })).tracks
    return [css, run.map(t => t[1])]
  }
  assert.deepEqual(both({ yPercent: 100 }, { yPercent: 0 }), [
    ['{0%{translate:0px 100%}100%{translate:0px 0%}}'],
    [[{ translate: '0px 100%' }, { translate: '0px 0%' }]],
  ])
  assert.deepEqual(both({ scaleX: 2, scaleY: 0 }, { scaleX: 1, scaleY: 1 }), [
    ['{0%{scale:2 0}100%{scale:1 1}}'],
    [[{ scale: '2 0' }, { scale: '1 1' }]],
  ])
  assert.deepEqual(both({ clipRight: 100 }, { clipRight: 0 }), [
    [
      '{0%{clip-path:inset(0% 100% 0% 0%)}99.99%{clip-path:inset(0%)}100%{clip-path:none}}',
    ],
    [
      [
        { clipPath: 'inset(0% 100% 0% 0%)', offset: 0 },
        { clipPath: 'inset(0%)', offset: 0.9999 },
        { clipPath: 'none', offset: 1 },
      ],
    ],
  ])
  assert.deepEqual(
    both(
      { color: 'ink', bg: { style: 'mark' } },
      { color: '#ffffff', bg: { style: 'mark', alpha: 0.5 } },
    ),
    [
      [
        '{0%{color:var(--s-ink);background-color:var(--s-c-mark)}100%{color:#ffffff;background-color:color-mix(in oklab,var(--s-c-mark) 50%,transparent)}}',
      ],
      [
        [{ color: 'var(--s-ink)' }, { color: '#ffffff' }],
        [
          { backgroundColor: 'var(--s-c-mark)' },
          {
            backgroundColor:
              'color-mix(in oklab,var(--s-c-mark) 50%,transparent)',
          },
        ],
      ],
    ],
  )
})

test('frame_memory: a later step keeps the side and the axis it does not name', () => {
  const steps = [
    { from: { clipTop: 0, scaleX: 1 }, to: { clipTop: 40, scaleX: 2 } },
    { from: { clipLeft: 0, scaleY: 1 }, to: { clipLeft: 60, scaleY: 3 } },
  ]
  const css = frames(site(steps))[1]
  assert.equal(
    css,
    '{0%{scale:2 1;clip-path:inset(40% 0% 0% 0%)}100%{scale:2 3;clip-path:inset(40% 0% 0% 60%)}}',
  )
  const run = scene(site(steps, { trigger: 'enter-view' })).tracks
  assert.deepEqual(
    run.map(t => t[1].at(-1)),
    [
      { scale: '2 3', offset: 1 },
      { clipPath: 'inset(40% 0% 0% 60%)', offset: 1 },
    ],
  )
})

test('motion_colour_defined: a site colour only a motion uses is in the page, light and dark', () => {
  const css = page(
    site([{ from: { color: 'ink' }, to: { color: { style: 'mark' } } }]),
  ).css
  assert.match(css, /--s-c-mark:#a01020/)
})

test('motion_ease: the words of a transition and a curve of four numbers', () => {
  const of = (ease: Step['ease']) =>
    /animation:cm-k1-0 300ms (.*?) 0ms both/.exec(
      page(site([{ from: { opacity: 0 }, to: { opacity: 1 }, ease }])).css,
    )?.[1]
  assert.equal(of([0.76, 0, 0.24, 1]), 'cubic-bezier(0.76,0,0.24,1)')
  assert.equal(of('in-out'), 'cubic-bezier(0.65,0,0.35,1)')
  assert.equal(of('ease'), 'cubic-bezier(0.25,0.1,0.25,1)')
  assert.equal(of('ease-out'), 'cubic-bezier(.33333333,.66666667,.66666667,1)')
  const o = { from: { opacity: 0 }, to: { opacity: 1 } }
  for (const ease of [
    [0, 0, 1],
    [2, 0, 1, 1],
    [0, -3, 1, 1],
    'bounce',
    [0, 0, 1, '1'],
  ])
    assert.deepEqual(said({ ...o, ease: ease as never }), [
      [
        'motion.steps.0.ease',
        'Use "linear", "ease-out", "expo-out", "smooth", "out", "in-out", "spring", "sine", "ease", or a curve of four numbers [x1, y1, x2, y2]: x from 0 to 1, y from -2 to 3.',
      ],
    ])
})

test('frame_refusals: a pair that writes one thing, a covered or missing colour, a clip that cuts the shape', () => {
  const pair =
    'Use one of xPx and xPercent, one of yPx and yPercent, and scale without scaleX and scaleY.'
  assert.equal(
    said({ from: { yPx: 0, yPercent: 0 }, to: { yPx: 1, yPercent: 1 } })[0]![1],
    pair,
  )
  assert.equal(
    said({ from: { scale: 0, scaleY: 0 }, to: { scale: 1, scaleY: 1 } })[0]![1],
    pair,
  )
  const wipe = { from: { clipRight: 100 }, to: { clipRight: 0 } }
  assert.deepEqual(said(wipe, { base: { clip: 'circle' } }), [
    [
      'motion.steps.0',
      'This wipe would replace the shape that clip gives the block itself. Put the wipe on a block around it.',
    ],
  ])
  assert.match(
    said(wipe, { phone: { cut: { shape: 'chamfer', size: 12 } } })[0]![1],
    /the shape that cut gives/,
  )
  // arch and pill are a corner radius, which a wipe leaves alone
  assert.deepEqual(said(wipe, { base: { clip: 'arch' } }), [])
  const fill = { from: { bg: 'bg' as const }, to: { bg: 'brand' as const } }
  assert.deepEqual(
    said(fill, {
      base: {
        gradient: {
          angle: 0,
          stops: [
            { color: 'ink', at: 0 },
            { color: 'bg', at: 100 },
          ],
        },
      },
    }),
    [
      [
        'motion.steps.0',
        'The gradient of the block itself covers the colour, so nobody would see bg change.',
      ],
    ],
  )
  assert.deepEqual(
    said({
      from: { color: { style: 'gone' } },
      to: { color: { style: 'mark' } },
    }),
    [
      [
        'motion.steps.0.from.color',
        'color uses a colour style "gone" the site does not have.',
      ],
    ],
  )
  for (const color of ['red;}', 'red', 7, { style: 'a;b' }])
    assert.equal(
      said({ from: { color: color as never }, to: { color: 'ink' } }).length,
      1,
      String(color),
    )
  assert.match(
    said({ from: { color: 'red' as never }, to: { color: 'ink' } })[0]![1],
    /^color has a value that is not allowed; it takes one of brand, ink/,
  )
})

test('effect_colours: a colour an effect returns is checked like a written one', () => {
  const registry = createRegistry()
  registry.use({
    ...DEMO_PLUGIN,
    name: 'tint',
    effects: [
      {
        name: 'tint',
        tier: 1,
        settings: {},
        steps: () => [
          {
            target: 'self',
            from: { color: 'ink' },
            to: { color: { style: 'gone' } },
            durationMs: 100,
          },
        ],
      },
    ],
  })
  const doc = siteWith([
    {
      ...node('card', 'column', []),
      motion: { trigger: 'load', effect: 'tint' },
    },
  ])
  assert.deepEqual(
    validateSite(doc, registry).map(p => p.message),
    ['color uses a colour style "gone" the site does not have.'],
  )
})

test('rtl_wipe: a wipe changes sides on a right-to-left page, unless physical', () => {
  const doc = site([{ from: { clipRight: 100 }, to: { clipRight: 0 } }])
  assert.match(
    frames({ ...doc, languages: [AR] })[0]!,
    /^\{0%\{clip-path:inset\(0% 0% 0% 100%\)/,
  )
  const kept = site([{ from: { clipRight: 100 }, to: { clipRight: 0 } }], {
    physical: true,
  } as never)
  assert.match(
    frames({ ...kept, languages: [AR] })[0]!,
    /inset\(0% 100% 0% 0%\)/,
  )
})

test('each block stands at the start of its own line until its first step along one', () => {
  const step: Step = {
    target: 'self',
    from: { along: 0 },
    to: { along: 1 },
    durationMs: 100,
  }
  const fills = (...targets: number[][]) =>
    prepareTracks(
      targets.map(t => ({ step, targets: t, line: 9 })),
      new Set(),
    ).tracks.map(([refs, , timing]) => [refs, timing.fill])
  assert.deepEqual(fills([1], [2], [1, 3]), [
    [[[1, 0]], 'both'],
    [[[2, 100]], 'both'],
    [[[1, 200]], 'forwards'],
    [[[3, 200]], 'both'],
  ])
})
