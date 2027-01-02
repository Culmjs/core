import '../asWritten.ts'
import assert from 'node:assert/strict'
import { withPattern } from '../withPattern.ts'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { compilePage, compileSurface } from '../../src/compile/index.ts'
import { validateSite } from '../../src/index.ts'
import type { Node, SiteDocument } from '../../src/index.ts'
import { KINDS } from '../../src/document/kinds.ts'
import { checkStyle, declCss, PROPS, propsOf } from '../../src/style/decl.ts'
import { n, PROFILE, surfaceDoc, surfaceRegistry } from '../surfaceKit.ts'
import { sampleRegistry, siteWith } from '../kit.ts'

const reg = sampleRegistry()
const row = (style: unknown, id = 'g', kid = ''): Node =>
  n(id, 'row', {
    style: style as never,
    children: [
      n(`${kid}a`, 'box', {
        style: { base: { snap: true, width: { n: 256, unit: 'px' } } },
      }),
      n(`${kid}b`, 'box', {
        style: { base: { snap: true, width: { n: 256, unit: 'px' } } },
      }),
    ],
  })
const compiled = (doc: SiteDocument, lang?: string) => {
  const r = compilePage(doc, 'home', { registry: reg, mode: 'live', lang })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r
}
const said = (...kids: Node[]) =>
  validateSite(siteWith(kids), reg).map(p => [p.nodeId, p.path, p.message])

// the sha256 of a page that uses a scroll row and no new form, compiled live, in edit mode and in a right-to-left language, at the base of Task 1.17
const BASELINE =
  '2e81a36731e59dcc49699a0e0064936af168307cc930e61f7b1d977d8c0a056a'
// the rule that pauses its ping far from the window is newer than that
const untriggered = (css: string) =>
  css.replace(/@supports \(timeline-trigger.*?\{--s-tr:none\}\}/g, '')
const baselineDoc = (): SiteDocument =>
  siteWith(
    [
      row({
        base: {
          overflow: 'scroll-x',
          snap: true,
          gap: 12,
          padding: 4,
          mask: { edge: 'right', strength: 20 },
        },
        phone: { overflow: 'scroll-y', snap: false },
        dark: { bg: 'ink' },
      }),
      n('p', 'box', {
        style: {
          base: { fade: 'bottom', pulse: { kind: 'ping', ms: 1800 } },
          hover: { opacity: 0.5 },
        },
      }),
    ],
    { languages: [{ code: 'en' }, { code: 'fa', dir: 'rtl' }] },
  )

test('a page that uses none of the four scroll decls compiles to the bytes it had before they existed', () => {
  const h = createHash('sha256')
  for (const r of [
    compiled(baselineDoc()),
    compilePage(baselineDoc(), 'home', { registry: reg, mode: 'edit' }),
    compiled(baselineDoc(), 'fa'),
  ]) {
    assert.ok(r.ok)
    h.update(untriggered(withPattern(r.html))).update('\0')
    h.update(untriggered(r.css)).update('\0')
  }
  assert.equal(h.digest('hex'), BASELINE)
})

const MASK = (to: string) =>
  `linear-gradient(${to},transparent 0,#000 var(--s-efs),#000 calc(100% - var(--s-efe)),transparent 100%)`
const FADE = (to: string) =>
  `-webkit-mask-image:${MASK(to)};mask-image:${MASK(to)};animation:s-ef-s 1ms ease-in-out both,s-ef-e 1ms ease-in-out both;animation-timeline:scroll(self inline),scroll(self inline);animation-range:0 96px,calc(100% - 96px) 100%`
const SHARED =
  '@supports (animation-timeline:scroll()){@property --s-efs{syntax:"\\3c length-percentage>";inherits:false;initial-value:0px}@property --s-efe{syntax:"\\3c length-percentage>";inherits:false;initial-value:0px}@keyframes s-ef-s{from{--s-efs:0px}to{--s-efs:min(12%,40px)}}@keyframes s-ef-e{from{--s-efe:min(12%,40px)}to{--s-efe:0px}}}'
const ctx = { fileUrl: () => undefined, fontFamily: () => 'x' }
const NOT = (k: string, forms: string) =>
  `style.base.${k} has a value that is not allowed; it takes ${forms}`

test('scrollbar, scrollPadding, overscroll and edgeFade take their values, and each bad value is refused at its own path', () => {
  const ok = {
    scrollbar: ['none', 'thin'],
    scrollPadding: [0, 4, 200],
    overscroll: ['contain', 'auto'],
    edgeFade: [true, false],
  }
  for (const [k, vs] of Object.entries(ok))
    for (const v of vs)
      assert.deepEqual(
        checkStyle('row', { base: { [k]: v } }).problems,
        [],
        `${k} ${v}`,
      )
  const bad: [string, unknown, string][] = [
    ['scrollbar', 'auto', 'one of none, thin, for example "none"'],
    ['scrollbar', true, 'one of none, thin, for example "none"'],
    ['scrollPadding', -1, 'px from 0 to 200, for example 4'],
    ['scrollPadding', 201, 'px from 0 to 200, for example 4'],
    ['scrollPadding', '4px', 'px from 0 to 200, for example 4'],
    ['overscroll', 'none', 'one of contain, auto, for example "contain"'],
    ['edgeFade', 'yes', 'true or false, for example true'],
    ['edgeFade', 1, 'true or false, for example true'],
  ]
  for (const [k, v, forms] of bad)
    assert.deepEqual(
      checkStyle('row', { phone: { [k]: v } }).problems,
      [NOT(k, forms).replace('base', 'phone')],
      `${k} ${JSON.stringify(v)}`,
    )
})

test('the four are taken by the kinds that take overflow and snap, and by no other', () => {
  const four = ['scrollbar', 'scrollPadding', 'overscroll', 'edgeFade']
  for (const [kind, spec] of Object.entries(KINDS)) {
    const has = four.map(k => spec.styles.includes(k as never))
    assert.deepEqual(
      has,
      four.map(() => spec.styles.includes('overflow')),
      kind,
    )
  }
  assert.ok(KINDS.row.styles.includes('edgeFade'))
  assert.deepEqual(
    checkStyle('nothing-here', { base: { scrollbar: 'none' } }).problems,
    ['nothing-here is not a known kind'],
  )
})

test('a state layer of paint refuses them, and md, sm, tablet, phone, hover and dark take them', () => {
  for (const layer of ['tablet', 'md', 'sm', 'phone', 'hover', 'dark'])
    assert.deepEqual(
      checkStyle('row', {
        [layer]: {
          scrollbar: 'thin',
          scrollPadding: 2,
          overscroll: 'contain',
          edgeFade: true,
        },
      }).problems,
      [],
      layer,
    )
  const refused = checkStyle('row', { darkHover: { edgeFade: true } }).problems
  assert.equal(refused.length, 1)
  assert.match(refused[0]!, /^style\.darkHover\.edgeFade /)
})

test('each writes its own CSS: scrollbar-width, scroll-padding, the x overscroll and the scroll-driven mask', () => {
  assert.equal(declCss({ scrollbar: 'none' }, ctx), 'scrollbar-width:none')
  assert.equal(declCss({ scrollbar: 'thin' }, ctx), 'scrollbar-width:thin')
  assert.equal(declCss({ scrollPadding: 4 }, ctx), 'scroll-padding:4px')
  assert.equal(
    declCss({ overscroll: 'contain' }, ctx),
    'overscroll-behavior-x:contain',
  )
  assert.equal(declCss({ edgeFade: true }, ctx), FADE('to right'))
  assert.equal(
    declCss({ edgeFade: true }, { ...ctx, rtl: true }),
    FADE('to left'),
  )
  assert.equal(
    declCss({ edgeFade: false }, ctx),
    '',
    'false on a base writes nothing',
  )
  assert.equal(
    declCss({ edgeFade: false }, ctx, true),
    '-webkit-mask-image:none;mask-image:none;animation:none',
    'false on a later layer undoes it',
  )
  assert.deepEqual(propsOf('edgeFade', true), [
    '-webkit-mask-image',
    'mask-image',
    'animation',
    'animation-timeline',
    'animation-range',
  ])
  for (const k of ['scrollbar', 'scrollPadding', 'overscroll', 'edgeFade'])
    assert.ok(k in PROPS, k)
})

test('a page compiles the four in the layer that holds them, with the shared rule written once, and writes the rule only where one is used', () => {
  const one = row({
    base: {
      overflow: 'scroll-x',
      snap: true,
      scrollbar: 'none',
      scrollPadding: 4,
      overscroll: 'contain',
      edgeFade: true,
    },
    phone: { edgeFade: false, scrollbar: 'thin' },
  })
  const two = row({ base: { overflow: 'scroll-x', edgeFade: true } }, 'h', 'h')
  const r = compiled(siteWith([one, two]))
  assert.equal(r.css.split(SHARED).length, 2, 'the shared rule, once')
  assert.ok(r.css.includes(FADE('to right')))
  assert.match(
    r.css,
    /scroll-snap-type:x mandatory;scrollbar-width:none;scroll-padding:4px;overscroll-behavior-x:contain;-webkit-mask-image:linear-gradient\(to right,/,
  )
  assert.match(
    r.css,
    /@media \(max-width: ?600px\)\{[^}]*scrollbar-width:thin;-webkit-mask-image:none;mask-image:none;animation:none/,
  )
  assert.ok(
    !compiled(siteWith([row({ base: { overflow: 'scroll-x' } })])).css.includes(
      's-ef-',
    ),
  )
})

test('a right-to-left page fades from the right edge, where its row starts', () => {
  const doc = siteWith(
    [row({ base: { overflow: 'scroll-x', edgeFade: true } })],
    {
      languages: [{ code: 'en' }, { code: 'fa', dir: 'rtl' }],
    },
  )
  assert.ok(compiled(doc).css.includes(FADE('to right')))
  const fa = compiled(doc, 'fa').css
  assert.ok(fa.includes(FADE('to left')))
  assert.ok(!fa.includes('to right,transparent 0,#000 var(--s-efs)'))
})

test("an edgeFade beside another decl that writes the block's mask or animation is refused, at the edgeFade", () => {
  const PULSE = { kind: 'ping', ms: 1800 }
  const cases: [string, object, string][] = [
    ['mask', { mask: { edge: 'right', strength: 20 } }, 'mask'],
    ['fade', { fade: 'right' }, 'mask'],
    ['pulse', { pulse: PULSE }, 'animation'],
    ['appearAfter', { appearAfter: 100 }, 'animation'],
  ]
  for (const [name, other, what] of cases)
    assert.deepEqual(
      said(n('g', 'row', { style: { base: { edgeFade: true, ...other } } })),
      [
        [
          'g',
          'style.base.edgeFade',
          `Its edgeFade and its ${name} both write the block's ${what}: keep one.`,
        ],
      ],
      name,
    )
  // another layer of the same block is the same block
  assert.equal(
    said(
      n('g', 'row', {
        style: { base: { edgeFade: true }, hover: { fade: 'right' } },
      }),
    ).length,
    1,
  )
  // an edgeFade: false on a later layer writes mask-image: none and animation: none, so it is a rival too
  assert.deepEqual(
    said(
      n('g', 'row', {
        style: {
          base: { overflow: 'scroll-x', mask: { edge: 'right', strength: 20 } },
          phone: { edgeFade: false },
        },
      }),
    ),
    [
      [
        'g',
        'style.phone.edgeFade',
        "Its edgeFade and its mask both write the block's mask: keep one.",
      ],
    ],
  )
  // an animate is refused by the check that owns the loops, since edgeFade writes the animation
  const loop = said(
    n('g', 'row', { style: { base: { edgeFade: true, animate: 'spin' } } }),
  )
  assert.equal(loop.length, 1)
  assert.match(
    loop[0]![2] as string,
    /^Its animate spin drives the block's animation, which its style\.base\.edgeFade also sets/,
  )
  // alone, or beside a mask that is its own block, it is fine
  assert.deepEqual(
    said(n('g', 'row', { style: { base: { edgeFade: true } } })),
    [],
  )
  assert.deepEqual(
    said(
      n('g', 'row', {
        style: { base: { edgeFade: true } },
        children: [n('m', 'box', { style: { base: { fade: 'bottom' } } })],
      }),
    ),
    [],
  )
})

test('a surface takes the four as a site does and writes the same rules', () => {
  const g = n('g', 'row', {
    style: {
      base: {
        overflow: 'scroll-x',
        scrollbar: 'none',
        scrollPadding: 4,
        overscroll: 'contain',
        edgeFade: true,
      },
    },
    children: [n('a', 'box', { style: { base: { snap: true } } })],
  })
  assert.deepEqual(validateSite(surfaceDoc(g), surfaceRegistry(), PROFILE), [])
  const r = compileSurface(surfaceDoc(g), {
    registry: surfaceRegistry(),
    profile: PROFILE,
    links: { page: s => s, file: () => '' },
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  assert.ok(r.css.includes(FADE('to right')))
  assert.ok(
    r.css.includes(
      'scrollbar-width:none;scroll-padding:4px;overscroll-behavior-x:contain',
    ),
  )
  assert.equal(r.css.split(SHARED).length, 2)
})

// --- wave 3: the four beside md, sm, atWidth and has

test('md, sm and an atWidth entry write the four in their own rules, a has entry in the base, and an edgeFade set only there still writes the shared rule', () => {
  const S = {
    scrollbar: 'thin',
    scrollPadding: 8,
    overscroll: 'contain',
    edgeFade: true,
  }
  const words = n('t', 'text', { props: { runs: [{ text: 'Hi' }] } })
  const holder = (...kids: Node[]) =>
    n('q', 'box', { style: { base: { queryWidth: true } }, children: kids })
  const SET =
    'scrollbar-width:thin;scroll-padding:8px;overscroll-behavior-x:contain;-webkit-mask-image:'
  const LIVE = ':where(.s-site--live)'
  const doc = siteWith([
    holder(
      words,
      row(
        {
          base: { overflow: 'scroll-x' },
          md: S,
          sm: { scrollbar: 'none', edgeFade: false },
        },
        'm',
        'm',
      ),
      row(
        { base: { overflow: 'scroll-x' }, atWidth: [{ min: 300, decl: S }] },
        'w',
        'w',
      ),
      row(
        { base: { overflow: 'scroll-x' }, has: [{ before: 'text', decl: S }] },
        'h',
        'h',
      ),
    ),
  ])
  assert.deepEqual(said(...doc.pages[0]!.root.children!), [])
  const { css, html } = compiled(doc)
  const [m, w, h] = [
    ...html.matchAll(/<div class="(c\w+)"><div class="c\w+"><\/div>/g),
  ].map(x => x[1]!)
  assert.ok(m && w && h, html)
  const md = css.indexOf('@media (max-width: 767px){')
  const sm = css.indexOf('@media (max-width: 639px){')
  assert.ok(md > 0 && sm > md, css)
  assert.ok(
    css.slice(md, sm).includes(`${LIVE} .${m}{${SET}`),
    css.slice(md, sm),
  )
  assert.ok(
    css
      .slice(sm)
      .includes(
        `${LIVE} .${m}{scrollbar-width:none;-webkit-mask-image:none;mask-image:none;animation:none}`,
      ),
    css.slice(sm),
  )
  assert.ok(css.includes(`@container s-q (min-width:300px){.${w}{${SET}`), css)
  assert.ok(css.includes(`.${h}{overflow-x:auto;${SET}`), css)
  // the shared keyframes come with the first edgeFade: true, wherever it is set
  for (const style of [
    {
      base: { overflow: 'scroll-x' },
      atWidth: [{ min: 300, decl: { edgeFade: true } }],
    },
    { base: { overflow: 'scroll-x' }, md: { edgeFade: true } },
    {
      base: { overflow: 'scroll-x' },
      has: [{ before: 'text', decl: { edgeFade: true } }],
    },
  ]) {
    const one = compiled(siteWith([holder(words, row(style))])).css
    assert.equal(
      one.split('@keyframes s-ef-s{').length,
      2,
      JSON.stringify(style),
    )
  }
})

test('an edgeFade in an atWidth or a has entry is refused beside a mask or a fade anywhere on the block, and a motion step on that block is refused', () => {
  const words = n('t', 'text', { props: { runs: [{ text: 'Hi' }] } })
  const holder = (...kids: Node[]) =>
    n('q', 'box', { style: { base: { queryWidth: true } }, children: kids })
  const MASK = { edge: 'bottom', strength: 50 }
  const KEEP =
    "Its edgeFade and its mask both write the block's mask: keep one."
  const KEEP_FADE =
    "Its edgeFade and its fade both write the block's mask: keep one."
  const cases: [unknown, string, string][] = [
    [
      {
        base: { overflow: 'scroll-x', mask: MASK },
        has: [{ before: 'text', decl: { edgeFade: true } }],
      },
      'style.has[0].decl.edgeFade',
      KEEP,
    ],
    [
      {
        base: { overflow: 'scroll-x', mask: MASK },
        atWidth: [{ min: 300, decl: { edgeFade: false } }],
      },
      'style.atWidth[0].decl.edgeFade',
      KEEP,
    ],
    [
      {
        base: { overflow: 'scroll-x' },
        atWidth: [{ min: 300, decl: { edgeFade: true } }],
        has: [{ before: 'text', decl: { fade: 'bottom' } }],
      },
      'style.atWidth[0].decl.edgeFade',
      KEEP_FADE,
    ],
  ]
  for (const [style, path, message] of cases)
    assert.deepEqual(
      said(holder(words, row(style))).filter(p => p[0] === 'g'),
      [['g', path, message]],
      path,
    )
  const moved = (style: unknown) =>
    said(
      holder(
        words,
        n('g', 'row', {
          style: style as never,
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
          } as never,
        }),
      ),
    ).map(p => p[1])
  assert.deepEqual(
    moved({
      base: { overflow: 'scroll-x' },
      atWidth: [{ min: 300, decl: { edgeFade: true } }],
    }),
    ['motion.steps.0'],
  )
  assert.deepEqual(
    moved({
      base: { overflow: 'scroll-x' },
      has: [{ before: 'text', decl: { edgeFade: true } }],
    }),
    ['motion.steps.0'],
  )
})

test('the refusal of an overflow says which value is the auto of CSS', () => {
  assert.deepEqual(
    checkStyle('box', { base: { overflow: 'auto' } } as never).problems,
    [
      'style.base.overflow has a value that is not allowed; it takes one of visible, clip, scroll-x, scroll-y, scroll: scroll is what CSS calls auto and clip what it calls hidden, for example "clip"',
    ],
  )
})

test('scrollbarGutter takes stable and auto where overflow applies, and refuses bad values, other kinds and paint-only layers', () => {
  for (const v of ['stable', 'auto'] as const)
    for (const l of ['base', 'tablet', 'md', 'sm', 'phone', 'hover', 'dark'])
      assert.deepEqual(
        checkStyle('row', { [l]: { scrollbarGutter: v } }).problems,
        [],
        `${l} ${v}`,
      )
  const hint = NOT(
    'scrollbarGutter',
    'one of stable, auto, for example "stable"',
  ).replace('base', 'phone')
  for (const bad of ['both-edges', 'stable both-edges', 'none', true])
    assert.deepEqual(
      checkStyle('row', { phone: { scrollbarGutter: bad } }).problems,
      [hint],
      JSON.stringify(bad),
    )
  assert.deepEqual(
    checkStyle('row', { base: { 'scrollbar-gutter': 'stable' } }).problems,
    [
      'style.base.scrollbar-gutter is not a style property; write scrollbarGutter',
    ],
  )
  for (const [kind, spec] of Object.entries(KINDS))
    assert.equal(
      spec.styles.includes('scrollbarGutter'),
      spec.styles.includes('overflow'),
      kind,
    )
  assert.deepEqual(
    checkStyle('table-row', { base: { scrollbarGutter: 'stable' } }).problems,
    ['style.base.scrollbarGutter does not apply to table-row'],
  )
  const sg = { scrollbarGutter: 'stable' }
  const paintOnly = [
    ['row', { darkHover: sg }, 'style.darkHover.scrollbarGutter '],
    ['button', { darkFocus: sg }, 'style.darkFocus.scrollbarGutter '],
    ['row', { focusWithin: sg }, 'style.focusWithin.scrollbarGutter '],
    ['row', { disabled: sg }, 'style.disabled.scrollbarGutter '],
    [
      'row',
      { when: [{ state: 's', is: 'on', decl: {}, darkHover: sg }] },
      'style.when[0].darkHover.scrollbarGutter ',
    ],
  ] as const
  for (const [kind, style, prefix] of paintOnly) {
    const p = checkStyle(kind, style).problems
    assert.equal(p.length, 1, prefix)
    assert.ok(p[0]!.startsWith(prefix), p[0])
  }
})

test('scrollbarGutter compiles across responsive layers, atWidth, has, RTL and surfaces, and writes nothing when omitted', () => {
  assert.equal(
    declCss({ scrollbarGutter: 'stable' }, ctx),
    'scrollbar-gutter:stable',
  )
  assert.equal(
    declCss({ scrollbarGutter: 'auto' }, ctx),
    'scrollbar-gutter:auto',
  )
  assert.equal(declCss({}, ctx), '')
  assert.deepEqual(propsOf('scrollbarGutter', 'stable'), ['scrollbar-gutter'])
  assert.ok('scrollbarGutter' in PROPS)

  const pane = n('p', 'box', {
    style: {
      base: { overflow: 'scroll-y', scrollbarGutter: 'stable' },
      tablet: { scrollbarGutter: 'auto' },
      md: { scrollbarGutter: 'stable' },
      sm: { scrollbarGutter: 'auto' },
      phone: { scrollbarGutter: 'stable' },
    },
  })
  const holder = n('q', 'box', {
    style: { base: { queryWidth: true } },
    children: [
      n('t', 'text', { props: { runs: [{ text: 'Hi' }] } }),
      n('w', 'box', {
        style: {
          base: { overflow: 'scroll-y' },
          atWidth: [{ min: 300, decl: { scrollbarGutter: 'stable' } }],
        },
      }),
      n('h', 'box', {
        style: {
          base: { overflow: 'scroll' },
          has: [{ before: 'text', decl: { scrollbarGutter: 'stable' } }],
        },
      }),
    ],
  })
  const doc = siteWith([pane, holder], {
    languages: [{ code: 'en' }, { code: 'fa', dir: 'rtl' }],
  })
  assert.deepEqual(said(pane, holder), [])
  const { css } = compiled(doc)
  for (const re of [
    /overflow-y:auto;overscroll-behavior:contain;scrollbar-gutter:stable/,
    /overflow:auto;overscroll-behavior:contain;scrollbar-gutter:stable/,
    /@media \(max-width: 1024px\)\{[^}]*scrollbar-gutter:auto/,
    /@media \(max-width: 767px\)\{[^}]*scrollbar-gutter:stable/,
    /@media \(max-width: 639px\)\{[^}]*scrollbar-gutter:auto/,
    /@media \(max-width: 600px\)\{[^}]*scrollbar-gutter:stable/,
    /@container s-q \(min-width:300px\)\{[^}]*scrollbar-gutter:stable/,
  ])
    assert.match(css, re)
  assert.ok(compiled(doc, 'fa').css.includes('scrollbar-gutter:stable'))
  assert.ok(
    !compiled(
      siteWith([
        n('plain', 'box', { style: { base: { overflow: 'scroll-y' } } }),
      ]),
    ).css.includes('scrollbar-gutter'),
  )
  const surf = surfaceDoc(
    n('s', 'box', {
      style: {
        base: { overflow: 'scroll-y', scrollbarGutter: 'stable' },
        phone: { scrollbarGutter: 'auto' },
      },
    }),
  )
  assert.deepEqual(validateSite(surf, surfaceRegistry(), PROFILE), [])
  const links = { page: (s: string) => s, file: () => '' }
  const desktop = compileSurface(surf, {
    registry: surfaceRegistry(),
    profile: PROFILE,
    links,
  })
  const phone = compileSurface(surf, {
    registry: surfaceRegistry(),
    profile: { ...PROFILE, layout: 'phone' },
    links,
  })
  assert.ok(desktop.ok && phone.ok)
  assert.ok(
    desktop.css.includes('scrollbar-gutter:stable') &&
      !desktop.css.includes('scrollbar-gutter:auto') &&
      phone.css.includes('scrollbar-gutter:auto'),
  )
})

test('overscroll "auto" lets the page scroll on at the end of a block, whichever layer sets its overflow', () => {
  const css = compiled(
    siteWith([
      row({
        base: { overflow: 'scroll-y', overscroll: 'auto' },
        phone: { overflow: 'scroll' },
      }),
    ]),
  ).css
  for (const part of [
    '--s-os:initial;',
    'overflow-y:auto;overscroll-behavior:var(--s-os,contain);--s-os:auto;overscroll-behavior-x:auto',
    'overflow:auto;overscroll-behavior:var(--s-os,contain)',
  ])
    assert.ok(css.includes(part), `${part} in ${css}`)
  // a divider writes its border by a rule of its own
  const line = compiled(
    siteWith([
      n('d', 'divider', {
        style: { base: { overflow: 'scroll-y', overscroll: 'auto' } },
      }),
    ]),
  ).css
  assert.ok(
    line.includes('overscroll-behavior:var(--s-os,contain);--s-os:auto'),
  )
  // a block that never says `auto` is written as before
  assert.ok(
    !compiled(
      siteWith([
        row({ base: { overflow: 'scroll-y', overscroll: 'contain' } }),
      ]),
    ).css.includes('--s-os'),
  )
})
