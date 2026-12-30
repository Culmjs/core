// Paper: the `print` layer of a block, and `print` in site.json.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compilePage, createRegistry, validateSite } from '../../src/index.ts'
import type {
  Frame,
  Motion,
  Node,
  SiteDocument,
  SiteStyles,
  Step,
  Style,
} from '../../src/index.ts'
import { startsUnseen } from '../../src/compile/motion.ts'
import { darkOnScreen } from '../../src/compile/shareRules.ts'
import { PRINT_CSS } from '../../src/style/baseCss.ts'
import { byteLength } from '../../src/compile/budgets.ts'
import { LOOK, node, sampleRegistry, siteWith, text } from '../kit.ts'

const registry = sampleRegistry()
const styled = (n: Node, style: Style): Node => ({ ...n, style })
const page = (doc: SiteDocument, mode: 'live' | 'edit' = 'live') => {
  assert.deepEqual(validateSite(doc, registry), [])
  const r = compilePage(doc, 'home', { registry, mode })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r
}
const said = (doc: SiteDocument) =>
  validateSite(doc, registry).map(p => p.message)
/** What the page writes for paper in the class of its block, without the site's own sheet. */
const paper = (nodes: Node[], more: Partial<SiteDocument> = {}) =>
  [
    ...page(siteWith(nodes, more)).css.matchAll(
      /@media print\{(\.c[\s\S]*?\})\}/g,
    ),
  ]
    .map(m => m[1])
    .join('')
const button = (style: Style = {}): Node => ({
  ...node('b', 'button'),
  props: { label: 'Go', link: { url: 'https://example.org' } },
  style,
})
const auto = { look: { ...LOOK, dark: 'auto' as const } }

test('a site without print, or with print false, writes nothing for paper', () => {
  const nodes = [text('t', 'Words'), button(), node('v', 'video')]
  const without = page(siteWith(nodes, auto))
  assert.ok(!without.css.includes('@media print'))
  assert.ok(!without.css.includes('@media screen'))
  assert.equal(
    page(siteWith(nodes, { ...auto, print: false })).html,
    without.html,
  )
})

test('the print layer is written after every other layer, and its hiding wins over any of them', () => {
  const t = styled(text('t', 'Words'), {
    base: { size: 20 },
    phone: { size: 16 },
    dark: { color: '#ffffff' },
    print: { size: 12, color: '#000000' },
  })
  const css = page(siteWith([t], auto)).css
  const at = css.indexOf('@media print{.c')
  assert.ok(at > css.lastIndexOf('@media (max-width'))
  assert.ok(at > css.lastIndexOf('s-scheme-dark'))
  assert.match(paper([t]), /font-size:12px/)
  assert.match(
    paper([styled(text('t', 'x'), { print: { hidden: true } })]),
    /display:none!important/,
  )
  // a block only paper shows
  assert.match(
    paper([
      styled(text('t', 'x'), {
        base: { hidden: true },
        print: { hidden: false },
      }),
    ]),
    /display:block!important/,
  )
  assert.ok(!page(siteWith([t]), 'edit').css.includes('@media print'))
})

test('a key with no use on paper is refused in the print layer', () => {
  for (const [k, v] of Object.entries({
    transition: { what: 'opacity', ms: 200, ease: 'out' },
    cursor: 'pointer',
    sticky: 'top',
    pin: 'top',
  }))
    assert.ok(
      said(
        siteWith([styled(node('x', 'box'), { print: { [k]: v } } as Style)]),
      ).some(m =>
        m.includes(`style.print.${k} has no use in print: remove it`),
      ),
      k,
    )
  assert.deepEqual(said(siteWith([], { print: 'yes' as never })), [
    'print must be true or false, or left out.',
  ])
})

test('what must stay on the page may be left out of paper', () => {
  const must = { ...text('t', 'Terms'), required: true }
  assert.deepEqual(
    said(siteWith([styled(must, { print: { hidden: true } })])),
    [],
  )
  assert.notDeepEqual(
    said(siteWith([styled(must, { phone: { hidden: true } })])),
    [],
  )
})

test('print leaves out what paper cannot use, unless the block says otherwise', () => {
  const on = { print: true }
  const gone = /display:none!important/
  assert.match(paper([button()], on), gone)
  assert.doesNotMatch(paper([button({ print: { hidden: false } })], on), gone)
  const bar = (print?: Style['print']) =>
    styled(node('x', 'box', [text('t', 'Bar')]), {
      base: { pin: 'bottom' },
      ...(print ? { print } : {}),
    })
  assert.match(paper([bar()], on), gone)
  const back = paper([bar({ hidden: false })], on)
  assert.doesNotMatch(back, gone)
  assert.match(back, /position:relative!important;inset:auto!important/)
  // pinned on phones only: paper is wider
  assert.doesNotMatch(
    paper(
      [
        styled(node('x', 'box', [text('t', 'Bar')]), {
          phone: { pin: 'bottom' },
        }),
      ],
      on,
    ),
    gone,
  )
  assert.match(
    paper(
      [
        styled(node('x', 'row', [text('t', 'Wide')]), {
          base: { overflow: 'scroll-x' },
        }),
      ],
      on,
    ),
    /overflow:visible!important/,
  )
})

test('a site with a light scheme keeps its dark rules to the screen, and a dark-only site keeps its ground', () => {
  const t = styled(text('t', 'x'), { dark: { color: '#ffffff' } })
  const css = page(siteWith([t], { ...auto, print: true })).css
  // every dark rule left stands inside a rule for the screen
  const bare = css.replace(
    /@media screen and \([^{]*\{(?:[^{}]*\{[^{}]*\})*\}/g,
    '',
  )
  assert.ok(!bare.includes('prefers-color-scheme'), bare)
  assert.ok(
    !bare
      .replace(/@media screen\{(?:[^{}]*\{[^{}]*\})*\}/g, '')
      .includes('s-scheme-dark'),
  )
  assert.match(css, /main\)\{background:none\}/)
  const dark = page(
    siteWith([t], { look: { ...LOOK, dark: 'dark' }, print: true }),
  ).css
  assert.ok(dark.includes(PRINT_CSS))
  assert.ok(!dark.includes('@media screen'))
  assert.doesNotMatch(dark, /main\)\{background:none\}/)
})

test('dark rules are kept to the screen inside a condition as well, and no other rule changes', () => {
  assert.equal(
    darkOnScreen(
      '.a{color:red}.s-scheme-dark .a{color:blue}.s-scheme-dark .b{color:blue}@media (prefers-color-scheme: dark){.a{color:blue}}@supports (x:y){.s-scheme-dark .a{x:y}}@keyframes k{to{x:y}}',
    ),
    '.a{color:red}@media screen{.s-scheme-dark .a{color:blue}.s-scheme-dark .b{color:blue}}@media screen and (prefers-color-scheme: dark){.a{color:blue}}@supports (x:y){@media screen{.s-scheme-dark .a{x:y}}}@keyframes k{to{x:y}}',
  )
})

test('a block that waits for its motion is shown on paper where the motion leaves it', () => {
  const m = (from: object, to: object) =>
    ({
      trigger: 'enter-view',
      steps: [{ target: 'self', from, to, durationMs: 300 }],
    }) as Motion
  const css = (motion: Motion, print = true) =>
    page(siteWith([{ ...text('t', 'x'), motion }], { print })).css
  assert.match(
    css(m({ opacity: 0 }, { opacity: 1 })),
    /\.cm-p[^}]*opacity:1!important/,
  )
  // moved, not hidden: it prints in its place, and only what moves is written
  const moved = css(m({ yPx: 20 }, { yPx: 0 }))
  assert.match(moved, /\.cm-p1\{translate:0px 0px!important\}/)
  const hover = {
    ...m({ opacity: 0.5 }, { opacity: 1 }),
    trigger: 'hover',
  } as Motion
  assert.ok(!css(hover).includes('.cm-p'))
  assert.ok(!css(m({ opacity: 0 }, { opacity: 1 }), false).includes('.cm-p'))
})

test('the sheet does not count against the css limit', () => {
  const doc = siteWith([text('t', 'x')], { print: true })
  const r = page(doc)
  assert.ok((r.stats.styleExempt ?? 0) >= byteLength(PRINT_CSS))
})

test('a target that goes prints as it starts, unless another one comes in its place', () => {
  const go = (id: string, from: Frame, to: Frame): Step => ({
    target: { id },
    from,
    to,
    durationMs: 300,
  })
  const ends = (style: Style, steps: Step[]) => {
    const kids = ['a', 'b'].map(id => ({ ...text(id, id), style }))
    const root = node('set', 'box', kids)
    return startsUnseen(root, w => (w === root ? [{ steps }] : []), []).map(
      h => h.end,
    )
  }
  const over: Style = { base: { position: 'absolute' } }
  const fades = [
    go('a', { opacity: 1 }, { opacity: 0 }),
    go('b', { opacity: 0 }, { opacity: 1 }),
  ]
  assert.deepEqual(ends(over, fades), [{ opacity: 0 }, { opacity: 1 }])
  assert.deepEqual(ends({}, fades), [{ opacity: 1 }, { opacity: 1 }])
  const slides = [
    go('a', { xPercent: 0 }, { xPercent: -100 }),
    go('b', { xPercent: 100 }, { xPercent: 0 }),
  ]
  assert.deepEqual(ends(over, slides), [{ xPercent: -100 }, { xPercent: 0 }])
  assert.deepEqual(ends({}, slides), [{ xPercent: 0 }, { xPercent: 0 }])
  const wipes = [
    go('a', { clipTop: 0 }, { clipTop: 100 }),
    go('b', { clipTop: 100 }, { clipTop: 0 }),
  ]
  assert.deepEqual(ends(over, wipes), [{ clipTop: 100 }, { clipTop: 0 }])
})

test('what a frame cuts, moves by its height or makes flat prints whole and in its place', () => {
  const end = (from: Frame, to: Frame, more: Step[] = [], kid?: Node) => {
    const root = node('set', 'box', [kid ?? text('a', 'Words')])
    const step = { target: { id: 'a' }, from, to, durationMs: 300 }
    return startsUnseen(
      root,
      w => (w === root ? [{ steps: [step, ...more] }] : []),
      [],
    )[0]!.end
  }
  const flat: Step = {
    target: { id: 'a' },
    from: { scaleX: 1 },
    to: { scaleX: 0.5 },
    durationMs: 300,
  }
  assert.deepEqual(
    [
      end({ clipRight: 100 }, { clipRight: 0 }),
      end({ clipLeft: 0, clipRight: 0 }, { clipLeft: 50, clipRight: 50 }),
      end({ clipTop: 0 }, { clipTop: 60 }),
      end({ yPercent: 100 }, { yPercent: 0 }),
      end({ yPercent: 0 }, { yPercent: -100 }),
      end({ scaleY: 0 }, { scaleY: 1 }),
      end({ scaleY: 1 }, { scaleY: 0 }),
      end({ scaleY: 1 }, { scaleY: 2 }),
      end({ along: 0 }, { along: 1 }),
      // the height that the first step gives stays
      end({ scale: 0 }, { scale: 1 }, [flat]),
    ],
    [
      { clipRight: 0 },
      { clipLeft: 0, clipRight: 0 },
      { clipTop: 0 },
      { yPercent: 0 },
      { yPercent: 0 },
      { scaleY: 1 },
      { scaleY: 1 },
      { scaleY: 1 },
      { along: 0 },
      { scaleX: 0.5, scaleY: 1 },
    ],
  )
  // a formula and a chart have words too, which are not in the document
  const formula: Node = {
    ...node('a', 'text'),
    props: { runs: [{ math: '<math><mi>E</mi></math>' }] },
  }
  for (const kid of [formula, node('a', 'island')])
    assert.deepEqual(end({ clipRight: 100 }, { clipRight: 50 }, [], kid), {
      clipRight: 0,
    })
  // no words are lost with a part of a picture
  assert.deepEqual(
    end({ clipRight: 0 }, { clipRight: 50 }, [], node('a', 'image')),
    { clipRight: 50 },
  )
})

test('a motion that repeats and one that ends, on one block, print each by its own rule', () => {
  const root = text('a', 'Words')
  const step = (from: Frame, to: Frame): Step => ({
    target: 'self',
    from,
    to,
    durationMs: 300,
  })
  assert.deepEqual(
    startsUnseen(
      root,
      () => [
        { steps: [step({ rotateDeg: 0 }, { rotateDeg: 9 })], loops: true },
        { steps: [step({ opacity: 0.2 }, { opacity: 1 })] },
      ],
      [],
    ).map(h => h.end),
    [{ rotateDeg: 0 }, { opacity: 1 }],
  )
})

test('a pinned block says its own padding again, which WebKit does not work out by itself', () => {
  const pinned = (padding?: number, more: Motion[] = []) =>
    paper(
      [
        {
          ...node('pin', 'box', [text('t', 'Held')]),
          ...(padding && { style: { base: { padding } } }),
          motion: [
            ...more,
            {
              trigger: 'scroll',
              pinPx: 900,
              steps: [
                {
                  target: { id: 't' },
                  from: { opacity: 0 },
                  to: { opacity: 1 },
                  durationMs: 300,
                },
              ],
            },
          ],
        } as Node,
      ],
      { print: true },
    )
  assert.match(pinned(), /min-height:auto!important;padding-bottom:0!important/)
  assert.match(pinned(12), /min-height:auto!important;padding:12px!important/)
  const fade: Motion = {
    trigger: 'load',
    steps: [
      {
        target: 'self',
        from: { opacity: 0 },
        to: { opacity: 1 },
        durationMs: 9,
      },
    ],
  }
  assert.match(
    pinned(12, [fade]),
    /min-height:auto!important;padding:12px!important/,
  )
})

test('a line of several strokes that is drawn in part prints its dashes on the copies alone', () => {
  const css = (draw: number) => {
    const r = compilePage(
      siteWith(
        [
          {
            ...node('l', 'shape'),
            props: {
              geometry: {
                type: 'path',
                d: 'M0 5 H40 M60 5 H100',
                view: [100, 10],
              },
              stroke: { width: 2, color: 'ink' },
            },
            motion: {
              trigger: 'scroll',
              steps: [
                {
                  target: 'path',
                  from: { draw: 0 },
                  to: { draw },
                  durationMs: 300,
                },
              ],
            },
          } as Node,
        ],
        { print: true },
      ),
      'home',
      { registry: sampleRegistry() },
    )
    assert.ok(r.ok, JSON.stringify(r))
    return r.css
  }
  assert.match(css(0.5), /\.cm-p1>g\{stroke-dasharray:0\.5 0\.5!important\}/)
  assert.doesNotMatch(css(0.5), /\.cm-p1\{/)
  assert.match(css(1), /\.cm-p1\{stroke-dasharray:1 0!important\}/)
})

test('the drawing of a shader is not printed', () => {
  const doc = siteWith(
    [
      {
        ...node('sh', 'box', [text('t', 'Words')]),
        style: { base: { height: { n: 100, unit: 'px' } } },
        motion: { trigger: 'enter-view', gpu: 'contours' },
      } as Node,
    ],
    { print: true },
  )
  const r = compilePage(doc, 'home', {
    registry: createRegistry({ gpu: { enabled: true } }),
    mode: 'live',
  })
  assert.ok(r.ok)
  assert.match(r.css, /@media print\{\.culm-plane\{display:none\}\}/)
})

test('a pinned row is laid out again only where its scene moves it sideways', () => {
  const root = node('pin', 'box', [node('strip', 'row', [text('t', 'One')])])
  const strip = (to: Frame) =>
    startsUnseen(
      root,
      w =>
        w === root
          ? [
              {
                pinned: true,
                steps: [
                  { target: { id: 'strip' }, from: {}, to, durationMs: 300 },
                ],
              },
            ]
          : [],
      [],
    )[0]!.strip?.map(w => w.id)
  assert.deepEqual(strip({ xPx: -900 }), ['pin'])
  assert.deepEqual(strip({ xPercent: -50 }), ['pin'])
  assert.equal(strip({ yPx: -40 }), undefined)
})

test('a cover prints opened, and words that leave print', () => {
  const zero = { n: 0, unit: 'px' } as const
  const inset = { top: zero, right: zero, bottom: zero, left: zero }
  const over: Style = { base: { position: 'absolute', inset, bg: '#112233' } }
  const words = (id: string, says = 'Some words under it', style?: Style) => ({
    ...text(id, says),
    ...(style && { style }),
  })
  const box = (style: Style, children: Node[] = [], id = 'c') =>
    styled(node(id, 'box', children), style)
  const FADE: [Frame, Frame] = [{ opacity: 1 }, { opacity: 0 }]
  /** Whether the target `c` prints as its motion leaves it. */
  const opened = (
    kids: Node[],
    [from, to]: [Frame, Frame] = FADE,
    o: { loops?: boolean; target?: Step['target']; round?: Style } = {},
  ) => {
    const root = styled(node('root', 'box', kids), o.round ?? {})
    const [held] = startsUnseen(
      root,
      w =>
        w === root
          ? [
              {
                steps: [
                  {
                    target: o.target ?? { id: 'c' },
                    from,
                    to,
                    durationMs: 300,
                  },
                ],
                loops: o.loops,
              },
            ]
          : [],
      [],
    )
    return Object.entries(to).every(
      ([k, v]) => held!.end[k as keyof Frame] === v,
    )
  }
  const slide: [Frame, Frame] = [{ yPx: 0 }, { yPx: -26 }]
  const cases: [string, boolean, boolean][] = [
    ['a fill over words', true, opened([words('t'), box(over)])],
    ['a fill over a picture', true, opened([node('p', 'shape'), box(over)])],
    [
      'a fill drawn up over words by a margin',
      true,
      opened([
        words('t'),
        box({ base: { margin: [-40, 0, 0, 0], bg: '#112233' } }),
      ]),
    ],
    [
      'a filled section with words, drawn up over the end of the one before',
      false,
      opened([
        words('t'),
        box(
          {
            base: {
              bg: '#112233',
              width: 'fill',
              minHeight: { n: 100, unit: 'vh' },
              margin: [-24, 0, 0, 0],
            },
          },
          [words('in', 'Hello')],
        ),
      ]),
    ],
    [
      'a filled layer over a picture and a title for phones',
      false,
      opened([
        node('p', 'image'),
        box(
          {},
          [
            words('t', 'Title for phones', {
              base: { hidden: true },
              phone: { hidden: false },
            }),
          ],
          'x',
        ),
        box(over, [words('in', 'Title')]),
      ]),
    ],
    [
      'a filled layer over a title that a sheet on its side does not have',
      false,
      opened([
        words('t', 'Title when narrow', {
          base: { hidden: true },
          tablet: { hidden: false },
        }),
        box(over, [words('in', 'Title')]),
      ]),
    ],
    [
      'a fill over words that a state shows',
      true,
      opened([
        words('t', 'Shown by a state', {
          base: { hidden: true },
          when: [{ state: 'v', is: 'on', decl: { hidden: false } }],
        }),
        box(over),
      ]),
    ],
    [
      'a fill of a size in px that slides by that size',
      true,
      opened(
        [
          words('t'),
          box({
            base: {
              position: 'absolute',
              bg: '#112233',
              width: { n: 400, unit: 'px' },
              height: { n: 60, unit: 'px' },
            },
          }),
        ],
        [{ xPx: 0 }, { xPx: 400 }],
      ),
    ],
    [
      'a fill that goes up by its own height',
      true,
      opened(
        [words('t'), box({ base: { position: 'absolute', bg: '#112233' } })],
        [{ yPercent: 0 }, { yPercent: -100 }],
      ),
    ],
    [
      'a fill that is wiped away',
      true,
      opened([words('t'), box(over)], [{ clipBottom: 0 }, { clipBottom: 100 }]),
    ],
    [
      'a fill whose height goes',
      true,
      opened([words('t'), box(over)], [{ scaleY: 1 }, { scaleY: 0 }]),
    ],
    ['a fill over a chart', true, opened([node('t', 'island'), box(over)])],
    [
      'a card over another, which `print` lays out one after the other',
      false,
      opened([
        words('t', 'The card below'),
        box({ ...over, print: { position: 'relative' } }, [
          words('in', 'The card above'),
        ]),
      ]),
    ],
    [
      'a fill over a formula',
      true,
      opened([
        {
          ...node('t', 'text'),
          props: { runs: [{ math: '<math><mi>E</mi></math>' }] },
        } as Node,
        box(over),
      ]),
    ],
    [
      'a fill nudged up a little',
      false,
      opened([
        words('t'),
        box({ base: { margin: [-4, 0, 0, 0], bg: '#112233' } }),
      ]),
    ],
    [
      'slats in a layer',
      true,
      opened(
        [
          words('t'),
          box({ base: { ...over.base, bg: undefined } }, [
            box({ base: { bg: '#112233' } }, [], 's1'),
          ]),
        ],
        FADE,
        { target: { id: 's1' } },
      ),
    ],
    [
      'a filled layer with fewer words than are under it',
      true,
      opened([words('t'), box(over, [words('in', 'Hello')])]),
    ],
    [
      'a filled layer with more words than are under it',
      false,
      opened([words('t', 'Hi'), box(over, [words('in', 'A long title')])]),
    ],
    [
      'words with no fill',
      false,
      opened([
        words('t'),
        box({ base: { position: 'absolute', inset } }, [words('in', 'Hello')]),
      ]),
    ],
    [
      'a filled label over a part',
      false,
      opened([
        words('t'),
        box(
          {
            base: {
              position: 'absolute',
              inset: { top: zero, left: zero },
              bg: '#112233',
            },
          },
          [words('in', 'New')],
        ),
      ]),
    ],
    [
      'a ground under its words',
      false,
      opened([
        box(over),
        words('t', 'Over it', { base: { position: 'relative' } }),
      ]),
    ],
    ['a fill over nothing', false, opened([box(over)])],
    [
      'a fill over the picture of its block',
      true,
      opened([box(over)], FADE, {
        round: { base: { bgImage: 'a' } },
      }),
    ],
    [
      'a small thing that drifts',
      false,
      opened(
        [words('t'), box({ base: { position: 'absolute', bg: '#112233' } })],
        slide,
      ),
    ],
    [
      'a mark that pulses',
      false,
      opened(
        [words('t'), box({ base: { position: 'absolute', bg: '#112233' } })],
        FADE,
        { loops: true },
      ),
    ],
  ]
  assert.deepEqual(
    cases.filter(([, want, got]) => want !== got).map(([name]) => name),
    [],
  )
})

test('a look that a details has while it is open is outlined where its fill is left out', () => {
  const css = page(
    siteWith(
      [
        styled(
          node('band', 'box', [
            {
              ...node('d', 'details', [
                styled(text('t', 'Inside'), { base: { color: '#ffffff' } }),
              ]),
              props: { summary: 'More' },
              style: { open: { bg: '#112233' } },
            } as Node,
          ]),
          { base: { bg: '#112233' }, print: { bg: '#ffffff' } },
        ),
      ],
      { print: true, look: { ...LOOK, dark: 'light' } },
    ),
  ).css
  assert.match(css, /outline:var\(--s-pf\) solid/)
  assert.match(css, /\[open\][^{}]*\{[^}]*--s-pf:2px/)
})

test('a panel prints with the dark part of its entry on a site that is only dark, and with its width layer over the entry', () => {
  const nodes = [
    {
      ...node('set', 'column', [
        {
          ...node('tabs', 'row', [
            {
              ...node('b', 'button'),
              props: { label: 'One', tabs: 'tab' },
              on: [{ on: 'click', do: { set: 'plan', to: 'one' } }],
            } as Node,
          ]),
          props: { tabs: 'list' },
        } as Node,
        {
          ...node('p', 'column', [text('t', 'Panel')]),
          props: { tabs: 'panel' },
          style: {
            base: { hidden: true },
            tablet: { color: '#ffeecc' },
            when: [
              {
                state: 'plan',
                is: 'one',
                decl: { hidden: false, color: '#ffffff' },
                dark: { bg: '#445566' },
              },
            ],
          },
        } as Node,
      ]),
      state: [{ name: 'plan', values: ['one', 'two'], initial: 'one' }],
    } as Node,
  ]
  const more = { print: true, look: { ...LOOK, dark: 'dark' as const } }
  const css = paper(nodes, more)
  assert.match(css, /background-color:#445566!important/)
  // the width layer keeps its colour on a sheet it holds on, and gives way on a wider one
  assert.doesNotMatch(css, /(?<!-)color:#ffffff!important/)
  assert.match(
    page(siteWith(nodes, more)).css,
    /@media print and \(min-width:1025px\)\{\.c\w+\{color:#ffffff!important\}\}/,
  )
})

test('a caption drawn up by less than a line of its own does not take the place of the one before', () => {
  const left = (second: Node, texts: SiteStyles['text'] = []) => {
    const root = node('set', 'column', [text('a', 'First'), second])
    const step = (id: string, from: number, to: number): Step => ({
      target: { id },
      from: { opacity: from },
      to: { opacity: to },
      durationMs: 300,
    })
    return startsUnseen(
      root,
      w => (w === root ? [{ steps: [step('a', 1, 0), step('b', 0, 1)] }] : []),
      texts,
    )[0]!.end.opacity
  }
  const up = (
    margin: number,
    more: Style['base'] = {},
    print?: Style['print'],
  ): Node =>
    styled(text('b', 'Second'), {
      base: { margin: [margin, 0, 0, 0], ...more },
      ...(print && { print }),
    })
  const big = { id: 'big', name: 'Big', decl: { size: 40 } }
  const named = (n: Node): Node => ({
    ...n,
    props: { ...n.props, textStyle: 'big' },
  })
  assert.deepEqual(
    {
      'as much as a line': left(up(-45, { size: 28 })),
      'less than a line': left(up(-24, { size: 30 })),
      'less than a line of its text style': left(named(up(-24)), [big]),
      'a line of its text style': left(named(up(-48)), [big]),
      'less than a line of what is in it': left(
        styled(
          node('b', 'box', [styled(text('c', 'In'), { base: { size: 40 } })]),
          { base: { margin: [-24, 0, 0, 0] } },
        ),
      ),
      'no size': left(up(-20)),
      'a margin that `print` takes away': left(
        up(-45, { size: 28 }, { margin: 0 }),
      ),
      'a margin that only `print` has': left(
        up(0, {}, { margin: [-45, 0, 0, 0] }),
      ),
    },
    {
      'as much as a line': 0,
      'less than a line': 1,
      'less than a line of its text style': 1,
      'a line of its text style': 0,
      'less than a line of what is in it': 1,
      'no size': 0,
      'a margin that `print` takes away': 1,
      'a margin that only `print` has': 0,
    },
  )
})

test('a panel whose entry turns it keeps the size its base gives it', () => {
  const css = paper(
    [
      {
        ...node('set', 'column', [
          {
            ...node('tabs', 'row', [
              {
                ...node('b', 'button'),
                props: { label: 'One', tabs: 'tab' },
                on: [{ on: 'click', do: { set: 'plan', to: 'one' } }],
              } as Node,
            ]),
            props: { tabs: 'list' },
          } as Node,
          {
            ...node('p', 'column', [text('t', 'Panel')]),
            props: { tabs: 'panel' },
            style: {
              base: { hidden: true, scale: 0.9 },
              when: [
                {
                  state: 'plan',
                  is: 'one',
                  decl: { hidden: false, rotate: 2 },
                },
              ],
            },
          } as Node,
        ]),
        state: [{ name: 'plan', values: ['one', 'two'], initial: 'one' }],
      } as Node,
    ],
    { print: true },
  )
  assert.match(
    css,
    /transform:[^;}]*rotate\(2deg\)[^;}]*scale\(0?\.9\)|transform:[^;}]*scale\(0?\.9\)[^;}]*rotate\(2deg\)/,
  )
})
