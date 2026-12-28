import { KINDS } from '../../src/document/kinds.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Layout, Node, SiteDocument } from '../../src/document/index.ts'
import type { Problem } from '../../src/document/problems.ts'
import { ADVICE_CHECKS, CLASS_1_CHECKS } from '../../src/document/checkIds.ts'
import {
  CLASS,
  FIX,
  failsCheck,
  findingKey,
  runChecks,
  THRESHOLDS,
  meetsFloor,
} from '../../src/measure/checks.ts'
import { isAccent, resolveColour } from '../../src/measure/designDoc.ts'
import { RECIPES } from '../../src/ops/recipes.ts'
import type {
  ContrastRaw,
  CoveredRaw,
  Finding,
  LayoutRaw,
  MeasuredBox,
  NodeRaw,
} from '../../src/measure/types.ts'
import { defaultSiteStyles } from '../../src/style/index.ts'
import { search } from '../../src/ops/read.ts'
import {
  API_VERSION,
  createRegistry,
  insertBlock,
} from '../../src/registry/index.ts'
import type { PluginAllow } from '../../src/document/index.ts'
import type { BlockDef, Registry } from '../../src/registry/index.ts'
import { checkSiteFont, type SiteFonts } from '../../src/style/fonts.ts'
import { LOOK, node, sampleRegistry, siteWith, text } from '../kit.ts'

type Box = MeasuredBox
const b = (x: number, y: number, w: number, h: number): Box => ({ x, y, w, h })
const nr = (
  id: string,
  box: Box | null,
  more: Partial<NodeRaw> = {},
): NodeRaw => ({
  id,
  tag: 'div',
  box,
  visible: true,
  bg: null,
  clip: false,
  fixedOrSticky: false,
  ...more,
})
const layout = (
  l: Layout,
  width: number,
  nodes: NodeRaw[],
  wide: LayoutRaw['wide'] = [],
  docWidth = width,
): LayoutRaw => ({ layout: l, width, docWidth, nodes, wide })
const heading = (id: string, words: string, level = 'h2') =>
  text(id, words, { props: { level, runs: [{ text: words }] } })
type Kind =
  | 'row'
  | 'column'
  | 'box'
  | 'text'
  | 'button'
  | 'list'
  | 'instance'
  | 'shape'
  | 'icon'
  | 'menu'
  | 'form'
const w = (
  kind: Kind,
  id: string,
  children?: Node[],
  more: Partial<Node> = {},
): Node => ({ ...node(id, kind, children), ...more })
const page = (...children: Node[]): Node => w('column', 'root', children)

type Extra = {
  contrast?: ContrastRaw[]
  fonts?: boolean
  held?: SiteFonts
  problems?: Problem[]
  covered?: CoveredRaw[]
  doc?: SiteDocument
  registry?: Registry
  dir?: 'ltr' | 'rtl'
}
const docOf = (root: Node, more: Partial<SiteDocument> = {}): SiteDocument => {
  // a site that holds fonts sets its text in the first, as a built site's look does
  const f = more.fonts?.[0]
  const d = siteWith([], {
    ...(f ? { look: { ...LOOK, headingFont: f, bodyFont: f } } : {}),
    ...more,
  })
  d.pages[0]!.root = root
  return d
}
const run = (layouts: LayoutRaw[], root: Node, x: Extra = {}) =>
  runChecks({
    revision: 7,
    page: 'home',
    dir: x.dir ?? 'ltr',
    layouts,
    contrast: x.contrast ?? [],
    doc: x.doc ?? docOf(root),
    registry: x.registry ?? sampleRegistry(),
    loaded: { fonts: x.fonts ?? true, assets: true },
    ...(x.held ? { fonts: x.held } : {}),
    ...(x.problems ? { problems: x.problems } : {}),
    ...(x.covered ? { covered: x.covered } : {}),
  })
/** [class, width, nodes] of the findings of one check. */
const only = (f: Finding[], check: string) =>
  f.filter(x => x.check === check).map(x => [x.class, x.width, x.nodes])
const one = (f: Finding[], check: string) => {
  const hits = f.filter(x => x.check === check)
  assert.equal(hits.length, 1)
  return hits[0]
}

test('a box past the phone edge is an off-screen finding with its id, and its children are not repeated', () => {
  const root = page(w('row', 'row1', [w('button', 'btn')], { name: 'links' }))
  const f = run(
    [
      layout(
        'phone',
        390,
        [nr('row1', b(0, 0, 512, 40)), nr('btn', b(400, 0, 100, 40))],
        [
          { id: 'row1', by: 122 },
          { id: 'btn', by: 110 },
        ],
      ),
    ],
    root,
  )
  assert.deepEqual(only(f, 'off-screen'), [[2, 390, ['row1']]])
  const x = one(f, 'off-screen')
  assert.equal(
    x.message,
    'Row "links" is 512 px wide on phone (122 past the screen).',
  )
  assert.equal(x.observed, 122)
  assert.equal(x.expected, 'the block ends within the 390 px window')
  assert.equal(x.theme, 'light')
})

test('a document wider than the window is a horizontal scroll finding', () => {
  const root = page()
  const f = run([layout('phone', 390, [], [], 512)], root)
  assert.deepEqual(only(f, 'h-scroll'), [[2, 390, []]])
  const x = one(f, 'h-scroll')
  assert.equal(x.observed, 122)
  assert.equal(x.expected, 'the page is at most 390 px wide')
  assert.deepEqual(
    only(run([layout('phone', 390, [], [], 390)], root), 'h-scroll'),
    [],
  )
})

test('a child wider than its parent is an overflow finding unless the parent clips; a coloured card is no exception', () => {
  const root = page(w('column', 'sec', [w('box', 'kid')]))
  const nodes = (kid: Partial<NodeRaw>, sec: Partial<NodeRaw> = {}) => [
    nr('sec', b(80, 0, 1120, 400), sec),
    nr('kid', b(60, 0, 1200, 100), kid),
  ]
  const f = run([layout('desktop', 1280, nodes({}))], root)
  assert.deepEqual(only(f, 'overflow'), [[2, 1280, ['kid']]])
  assert.equal(one(f, 'overflow').observed, 60)
  assert.deepEqual(
    only(
      run([layout('desktop', 1280, nodes({}, { clip: true }))], root),
      'overflow',
    ),
    [],
  )
  assert.deepEqual(
    only(
      run([layout('desktop', 1280, nodes({ bg: '#eeeeee' }))], root),
      'overflow',
    ),
    [[2, 1280, ['kid']]],
  )
})

test('body text at 2.1:1 is a contrast finding tagged with its theme and width; large text needs only 3:1', () => {
  const f = run([], page(), {
    contrast: [
      {
        id: 't1',
        scheme: 'dark',
        width: 834,
        ratio: 2.1,
        large: false,
        sampled: false,
      },
      {
        id: 't2',
        scheme: 'light',
        width: 390,
        ratio: 3.2,
        large: true,
        sampled: false,
      },
      {
        id: 't3',
        scheme: 'light',
        width: 390,
        ratio: 4.6,
        large: false,
        sampled: true,
      },
    ],
  })
  assert.deepEqual(only(f, 'contrast'), [[2, 834, ['t1']]])
  const x = one(f, 'contrast')
  assert.equal(x.theme, 'dark')
  assert.equal(x.observed, 2.1)
  assert.equal(x.expected, 'at least 4.5:1')
  const large = run([], page(), {
    contrast: [
      {
        id: 't',
        scheme: 'light',
        width: 390,
        ratio: 2.5,
        large: true,
        sampled: false,
      },
    ],
  })
  assert.equal(one(large, 'contrast').expected, 'at least 3:1')
})

test('section gaps 48, 48, 96, 48 give one rhythm finding on the 96 gap', () => {
  const root = page(
    w('box', 's1'),
    w('box', 's2'),
    w('box', 's3'),
    w('box', 's4'),
    w('box', 's5'),
  )
  const ys = [0, 248, 496, 792, 1040]
  const f = run(
    [
      layout(
        'desktop',
        1280,
        ys.map((y, i) => nr(`s${i + 1}`, b(80, y, 1120, 200))),
      ),
    ],
    root,
  )
  assert.deepEqual(only(f, 'rhythm'), [[3, 1280, ['s3', 's4']]])
  const x = one(f, 'rhythm')
  assert.equal(x.observed, 96)
  assert.equal(x.expected, 'within 25% of the usual gap (48 px)')
  // A section with a background is a reason for its own gaps.
  const bg = run(
    [
      layout(
        'desktop',
        1280,
        ys.map((y, i) =>
          nr(
            `s${i + 1}`,
            b(80, y, 1120, 200),
            i === 3 ? { bg: '#f0f0f0' } : {},
          ),
        ),
      ),
    ],
    root,
  )
  assert.deepEqual(only(bg, 'rhythm'), [])
})

test('left edges 120 and 126 in one section are an alignment finding; 120 and 123 are not', () => {
  const root = page(w('column', 'sec', [w('text', 'a'), w('text', 'b')]))
  const at = (x: number) => [
    nr('sec', b(80, 0, 1120, 400)),
    nr('a', b(120, 0, 400, 40)),
    nr('b', b(x, 60, 400, 40)),
  ]
  const f = run([layout('desktop', 1280, at(126))], root)
  assert.deepEqual(only(f, 'alignment'), [[3, 1280, ['a', 'b']]])
  assert.equal(one(f, 'alignment').observed, 6)
  assert.equal(
    one(f, 'alignment').expected,
    'left edges within 4 px of the usual edge (120 px)',
  )
  assert.deepEqual(
    only(run([layout('desktop', 1280, at(123))], root), 'alignment'),
    [],
  )
})

test('a block placed in the centre with margins 100 and 110 is a symmetry finding; left-aligned text with margins 40 and 47 is not', () => {
  const center = { style: { base: { place: 'center' as const } } }
  const root = page(
    w('column', 'sec', [w('box', 'c', [], center), w('text', 't')]),
  )
  const nodes = (cRight: number) => [
    nr('sec', b(80, 0, 1120, 400)),
    nr('c', b(180, 0, 1120 - 100 - cRight, 100)),
    nr('t', b(120, 200, 1120 - 40 - 47, 40)),
  ]
  const f = run([layout('desktop', 1280, nodes(110))], root)
  assert.deepEqual(only(f, 'symmetry'), [[3, 1280, ['c']]])
  assert.equal(one(f, 'symmetry').observed, 10)
  assert.equal(one(f, 'symmetry').expected, 'margins within 4 px of each other')
  assert.deepEqual(
    only(run([layout('desktop', 1280, nodes(102))], root), 'symmetry'),
    [],
  )
  // A parent that centres its children makes them centred too.
  const byParent = page(
    w('column', 'sec', [w('box', 'c'), w('text', 't')], {
      style: { base: { align: 'center' } },
    }),
  )
  assert.deepEqual(
    only(run([layout('desktop', 1280, nodes(110))], byParent), 'symmetry'),
    [
      [3, 1280, ['c']],
      [3, 1280, ['t']],
    ],
  )
})

test('a fill-width child at 40 next to a block at 46 is an alignment finding', () => {
  const root = page(w('column', 'sec', [w('text', 'fill'), w('text', 'b')]))
  const nodes = [
    nr('sec', b(0, 0, 1280, 400)),
    nr('fill', b(40, 0, 1200, 40)),
    nr('b', b(46, 60, 400, 40)),
  ]
  assert.deepEqual(
    only(run([layout('desktop', 1280, nodes)], root), 'alignment'),
    [[3, 1280, ['fill', 'b']]],
  )
})

test('a row of equal items with unequal widths is a symmetry finding', () => {
  const root = page(
    w('row', 'cards', [
      w('box', 'k1', [], { name: 'Card' }),
      w('box', 'k2', [], { name: 'Card' }),
    ]),
  )
  const cards = [
    nr('cards', b(80, 500, 1120, 200)),
    nr('k1', b(80, 500, 540, 200)),
    nr('k2', b(640, 500, 560, 200)),
  ]
  const f = run([layout('desktop', 1280, cards)], root)
  assert.deepEqual(only(f, 'symmetry'), [[3, 1280, ['k1', 'k2']]])
  assert.equal(one(f, 'symmetry').observed, 20)
  assert.equal(one(f, 'symmetry').expected, 'widths within 4 px of each other')
})

// wrap(): a full-width outer column around a centred 1120 px column with 40 px side padding.
const wrapped = (id: string, inner = true) =>
  w('column', id, [
    inner
      ? w('column', `${id}c`, [w('text', `${id}t`)], {
          style: { base: { place: 'center' } },
        })
      : w('text', `${id}t`),
  ])
const wrapNodes = (
  id: string,
  y: number,
  h: number,
  inner = true,
  width = 1280,
  more: Partial<NodeRaw> = {},
) => {
  const col = Math.min(1120, width)
  const x = (width - col) / 2
  return inner
    ? [
        nr(id, b(0, y, width, h), more),
        nr(`${id}c`, b(x, y, col, h)),
        nr(`${id}t`, b(x + 40, y + 48, col - 80, h - 96)),
      ]
    : [
        nr(id, b(0, y, width, h), more),
        nr(`${id}t`, b(0, y + 48, width, h - 96)),
      ]
}

test('a wrap()-shaped section has no column finding; a fill column with no inner constraint does', () => {
  const root = page(wrapped('s1'), wrapped('s2', false))
  const f = run(
    [
      layout('desktop', 1280, [
        ...wrapNodes('s1', 0, 300),
        ...wrapNodes('s2', 300, 300, false),
      ]),
    ],
    root,
  )
  assert.deepEqual(only(f, 'column'), [[3, 1280, ['s2']]])
  assert.equal(one(f, 'column').observed, 1280)
  assert.equal(one(f, 'column').expected, '1120 px, within 4 px')
  const tablet = run(
    [layout('tablet', 834, [...wrapNodes('s1', 0, 300, true, 834)])],
    page(wrapped('s1')),
  )
  assert.deepEqual(only(tablet, 'column'), [])
})

test('a side-header root narrower than 1280 is the main column for normal sections', () => {
  const root = page(wrapped('s1'))
  const nodes = [
    nr('root', b(280, 0, 1000, 600)),
    nr('s1', b(280, 0, 1000, 300)),
    nr('s1c', b(280, 0, 1000, 300)),
    nr('s1t', b(320, 48, 920, 204)),
  ]
  assert.deepEqual(
    only(run([layout('desktop', 1280, nodes)], root), 'column'),
    [],
  )
})

test('rhythm across wrap()-shaped sections uses the gaps between their visible content', () => {
  const root = page(wrapped('s1'), wrapped('s2'), wrapped('s3'), wrapped('s4'))
  // The outer boxes touch; the text inside is 96, 96 and (with s4's text pushed down) 192 px apart.
  const nodes = [
    ...wrapNodes('s1', 0, 300),
    ...wrapNodes('s2', 300, 300),
    ...wrapNodes('s3', 600, 300),
    ...wrapNodes('s4', 900, 300),
  ]
  nodes.find(n => n.id === 's4t')!.box!.y += 96
  const f = run([layout('desktop', 1280, nodes)], root)
  assert.deepEqual(only(f, 'rhythm'), [[3, 1280, ['s3', 's4']]])
  assert.equal(one(f, 'rhythm').observed, 192)
  // A section with a background is a reason for the gaps around it.
  const bg = [
    ...wrapNodes('s1', 0, 300),
    ...wrapNodes('s2', 300, 300),
    ...wrapNodes('s3', 600, 300, true, 1280, { bg: '#f0f0f0' }),
    ...wrapNodes('s4', 900, 300),
  ]
  bg.find(n => n.id === 's4t')!.box!.y += 96
  assert.deepEqual(only(run([layout('desktop', 1280, bg)], root), 'rhythm'), [])
})

test('an empty 120 px tall box with nothing visible is an empty band; a 40 px one is not', () => {
  const root = page(w('box', 'e', [w('box', 'inner')]))
  const f = run(
    [
      layout('desktop', 1280, [
        nr('e', b(80, 0, 1120, 120), { visible: false }),
        nr('inner', b(80, 0, 1120, 120), { visible: false }),
      ]),
    ],
    root,
  )
  assert.deepEqual(only(f, 'empty-band'), [[3, 1280, ['e']]])
  assert.equal(one(f, 'empty-band').observed, 120)
  assert.equal(
    one(f, 'empty-band').expected,
    'a block taller than 48 px shows something',
  )
  assert.equal(one(f, 'empty-band').cause, undefined)
  assert.deepEqual(
    only(
      run(
        [
          layout('desktop', 1280, [
            nr('e', b(80, 0, 1120, 40), { visible: false }),
          ]),
        ],
        root,
      ),
      'empty-band',
    ),
    [],
  )
})

test('a paragraph with lines over 90 characters on desktop is a line-length finding', () => {
  const root = page(w('text', 'p'))
  const at = (longest: number) => [
    nr('p', b(80, 0, 1120, 100), {
      tag: 'p',
      text: { lines: 3, longest, last: longest, size: 16, weight: 400 },
    }),
  ]
  const f = run([layout('desktop', 1280, at(120))], root)
  assert.deepEqual(only(f, 'line-length'), [[3, 1280, ['p']]])
  assert.equal(one(f, 'line-length').observed, 120)
  assert.equal(one(f, 'line-length').expected, 'at most 90 characters per line')
  assert.deepEqual(
    only(run([layout('desktop', 1280, at(80))], root), 'line-length'),
    [],
  )
})

test('h1 then h3 is a heading-order finding; two h1 on a page is one too', () => {
  const root = page(
    heading('a', 'Name', 'h1'),
    heading('b', 'Bio', 'h3'),
    heading('c', 'Again', 'h1'),
  )
  const f = run(
    [
      layout('desktop', 1280, [
        nr('a', b(80, 0, 400, 40), { tag: 'h1' }),
        nr('b', b(80, 100, 400, 40), { tag: 'h3' }),
        nr('c', b(80, 200, 400, 40), { tag: 'h1' }),
      ]),
    ],
    root,
  )
  assert.deepEqual(only(f, 'heading-order'), [
    [3, 1280, ['a', 'b']],
    [3, 1280, ['a', 'c']],
  ])
  const hits = f.filter(x => x.check === 'heading-order')
  assert.equal(hits[0].observed, 'h1 then h3')
  assert.equal(
    hits[0].expected,
    'a heading is at most one level below the one before it',
  )
  assert.equal(hits[1].observed, 2)
  assert.equal(hits[1].expected, 'one h1 on the page')
  const fine = run(
    [
      layout('desktop', 1280, [
        nr('a', b(80, 0, 400, 40), { tag: 'h1' }),
        nr('b', b(80, 100, 400, 40), { tag: 'h2' }),
      ]),
    ],
    page(heading('a', 'Name', 'h1'), heading('b', 'Bio', 'h2')),
  )
  assert.deepEqual(only(fine, 'heading-order'), [])
})

test('heading order is judged in document order, not by position', () => {
  // the h3 sits above the h1 on the screen, so the visual pass sees h3 then h1; a screen reader reads h1 then h3
  const root = page(heading('a', 'Name', 'h1'), heading('b', 'Bio', 'h3'))
  const f = run(
    [
      layout('desktop', 1280, [
        nr('a', b(80, 100, 400, 40), { tag: 'h1' }),
        nr('b', b(80, 0, 400, 40), { tag: 'h3' }),
      ]),
    ],
    root,
  )
  assert.deepEqual(only(f, 'heading-order'), [[3, 1280, ['a', 'b']]])
  assert.equal(one(f, 'heading-order').observed, 'h1 then h3 in page order')
  // the header is read before the page, the footer after it
  const doc = docOf(page(heading('p', 'Page', 'h2')))
  doc.header = { ...doc.header, children: [heading('hd', 'Top', 'h1')] }
  doc.footer = { ...doc.footer, children: [heading('ft', 'End', 'h4')] }
  const g = run(
    [
      layout('desktop', 1280, [
        nr('hd', b(0, 0, 400, 40), { tag: 'h1' }),
        nr('p', b(0, 100, 400, 40), { tag: 'h2' }),
        nr('ft', b(0, 200, 400, 40), { tag: 'h4' }),
      ]),
    ],
    doc.pages[0]!.root,
    { doc },
  )
  assert.deepEqual(only(g, 'heading-order'), [[3, 1280, ['p', 'ft']]])
  // with no header the page is still read before the footer: an h4 on the page then an h2 in the footer is no skip (read the other way it would be)
  const bare = docOf(page(heading('p', 'Page', 'h4')))
  delete (bare as { header?: unknown }).header
  bare.footer = { ...bare.footer, children: [heading('ft', 'End', 'h2')] }
  const h = run(
    [
      layout('desktop', 1280, [
        nr('p', b(0, 0, 400, 40), { tag: 'h4' }),
        nr('ft', b(0, 200, 400, 40), { tag: 'h2' }),
      ]),
    ],
    bare.pages[0]!.root,
    { doc: bare },
  )
  assert.deepEqual(only(h, 'heading-order'), [])
})

test('a heading in a dialog or popover is not part of the page outline', () => {
  const root = page(
    heading('a', 'Name', 'h1'),
    w('box', 'dlg', [heading('d', 'Deep', 'h5')], {
      props: { layer: 'dialog' },
    }),
    heading('b', 'Bio', 'h2'),
  )
  const f = run(
    [
      layout('desktop', 1280, [
        nr('a', b(80, 0, 400, 40), { tag: 'h1' }),
        nr('b', b(80, 100, 400, 40), { tag: 'h2' }),
      ]),
    ],
    root,
  )
  assert.deepEqual(only(f, 'heading-order'), [])
})

test('a pair the visual pass reports is not reported twice', () => {
  const root = page(heading('a', 'Name', 'h1'), heading('b', 'Bio', 'h3'))
  const f = run(
    [
      layout('desktop', 1280, [
        nr('a', b(80, 0, 400, 40), { tag: 'h1' }),
        nr('b', b(80, 100, 400, 40), { tag: 'h3' }),
      ]),
    ],
    root,
  )
  assert.deepEqual(only(f, 'heading-order'), [[3, 1280, ['a', 'b']]])
  assert.equal(one(f, 'heading-order').observed, 'h1 then h3')
})

test('two headings with the same words one after another are a duplicate', () => {
  const root = page(
    heading('a', 'Short bio'),
    heading('b', 'short  BIO!'),
    heading('c', 'Education'),
  )
  const nodes = ['a', 'b', 'c'].map((id, i) =>
    nr(id, b(80, i * 100, 400, 40), { tag: 'h2' }),
  )
  const f = run([layout('desktop', 1280, nodes)], root)
  assert.deepEqual(only(f, 'duplicate-heading'), [[3, 1280, ['a', 'b']]])
  assert.equal(one(f, 'duplicate-heading').observed, 'short bio')
  assert.equal(
    one(f, 'duplicate-heading').expected,
    'consecutive headings say different words',
  )
})

test('a 30 x 30 phone link is a tap-target finding; a 44 x 44 one is not', () => {
  const root = page(w('button', 'l1'), w('button', 'l2'))
  const nodes = [
    nr('l1', b(0, 0, 30, 30), { tag: 'a', tap: { w: 30, h: 30 } }),
    nr('l2', b(0, 40, 44, 44), { tag: 'a', tap: { w: 44, h: 44 } }),
  ]
  const f = run([layout('phone', 390, nodes)], root)
  assert.deepEqual(only(f, 'tap-target'), [[2, 390, ['l1']]])
  assert.equal(one(f, 'tap-target').observed, '30 x 30')
  assert.equal(one(f, 'tap-target').expected, 'at least 44 x 44 px')
  assert.deepEqual(
    only(run([layout('desktop', 1280, nodes)], root), 'tap-target'),
    [],
  )
})

test('a section narrower than 1120 with no background is a column finding; one with a background is not', () => {
  const root = page(w('box', 's1'), w('box', 's2'))
  const f = run(
    [
      layout('desktop', 1280, [
        nr('s1', b(240, 0, 800, 200)),
        nr('s2', b(240, 300, 800, 200), { bg: '#f0f0f0' }),
      ]),
    ],
    root,
  )
  assert.deepEqual(only(f, 'column'), [[3, 1280, ['s1']]])
  assert.equal(one(f, 'column').observed, 800)
})

test('a see-through full-width wrapper is judged by the sections inside it', () => {
  const root = page(w('column', 'wrap', [w('column', 's1'), w('column', 's2')]))
  const nodes = [
    nr('wrap', b(0, 0, 1280, 500)),
    nr('s1', b(80, 0, 1120, 200), { visible: true }),
    nr('s2', b(80, 248, 1120, 200), { visible: true }),
  ]
  assert.deepEqual(
    only(run([layout('desktop', 1280, nodes)], root), 'column'),
    [],
  )
})

test('a row whose children each take the full width at desktop is a stacked-row finding', () => {
  const root = page(w('row', 'r', [w('button', 'x'), w('button', 'y')]))
  const nodes = [
    nr('r', b(80, 0, 1120, 100)),
    nr('x', b(80, 0, 1120, 40)),
    nr('y', b(80, 50, 1120, 40)),
  ]
  const f = run([layout('desktop', 1280, nodes)], root)
  assert.deepEqual(only(f, 'stacked-row'), [[3, 1280, ['r']]])
  assert.equal(one(f, 'stacked-row').observed, 2)
  assert.equal(
    one(f, 'stacked-row').expected,
    'the blocks of a row do not each take its full width',
  )
})

test('overlapping boxes are a finding unless layered front or behind', () => {
  const over = (placement?: Node['placement']) =>
    page(w('box', 'a'), w('box', 'b', [], placement ? { placement } : {}))
  const nodes = [nr('a', b(80, 0, 600, 300)), nr('b', b(400, 100, 600, 300))]
  const f = run([layout('desktop', 1280, nodes)], over())
  assert.deepEqual(only(f, 'overlap'), [[2, 1280, ['a', 'b']]])
  assert.equal(one(f, 'overlap').observed, '280 x 200')
  assert.deepEqual(
    only(
      run([layout('desktop', 1280, nodes)], over({ mode: 'front' })),
      'overlap',
    ),
    [],
  )
  assert.deepEqual(
    only(
      run(
        [
          layout('desktop', 1280, [
            nodes[0],
            { ...nodes[1], fixedOrSticky: true },
          ]),
        ],
        over(),
      ),
      'overlap',
    ),
    [],
  )
  // a list's parts are each the union of every row, so their boxes cross without any row overlapping
  assert.deepEqual(
    only(
      run(
        [layout('desktop', 1280, [{ ...nodes[0], merged: true }, nodes[1]])],
        over(),
      ),
      'overlap',
    ),
    [],
  )
})

test('a heading that moves away from its content on phone is a phone-order finding', () => {
  const sec = (phoneFirst: string) =>
    page(
      w(
        'column',
        'sec',
        ['h', 'p', 'q'].map(id => ({
          ...(id === 'h' ? heading('h', 'Bio') : w('text', id)),
          ...(id === phoneFirst ? { style: { phone: { order: -1 } } } : {}),
        })),
      ),
    )
  const nodes = [
    nr('h', b(80, 0, 400, 40), { tag: 'h2' }),
    nr('p', b(80, 50, 400, 40)),
    nr('q', b(80, 100, 400, 40)),
  ]
  const both = (root: Node) =>
    run([layout('desktop', 1280, nodes), layout('phone', 390, [])], root)
  // Phone order q, h, p keeps the heading next to its paragraph; p, h, q splits them.
  assert.deepEqual(only(both(sec('q')), 'phone-order'), [])
  const f = both(sec('p'))
  assert.deepEqual(only(f, 'phone-order'), [[3, 390, ['h', 'p']]])
  assert.equal(one(f, 'phone-order').observed, 'q')
  assert.equal(
    one(f, 'phone-order').expected,
    'the block after the heading on desktop (p) follows it on phone',
  )
})

test('a blank page has no findings', () => {
  assert.deepEqual(run([layout('desktop', 1280, [])], page()), [])
})

test('rhythm needs at least 3 gaps and a usual gap of 8 px: gaps 0 and 468, or 0, 0 and 468, are no finding', () => {
  const root = page(
    w('box', 's1'),
    w('box', 's2'),
    w('box', 's3'),
    w('box', 's4'),
  )
  const at = (ys: number[]) =>
    run(
      [
        layout(
          'desktop',
          1280,
          ys.map((y, i) => nr(`s${i + 1}`, b(80, y, 1120, 200))),
        ),
      ],
      root,
    )
  assert.deepEqual(only(at([0, 200, 868]), 'rhythm'), [])
  assert.deepEqual(only(at([0, 200, 400, 1068]), 'rhythm'), [])
})

test('an empty band made by a list with no items yet says so in its cause, with no column finding; an empty box has none', () => {
  const list: Node = {
    ...w('list', 'lst', [w('text', 'item')]),
    repeat: { source: 'awards' },
  }
  const root = page(
    w('column', 'sec', [w('column', 'col', [list])]),
    w('column', 'plain', [w('box', 'gap')]),
  )
  const nodes = [
    nr('sec', b(0, 0, 1280, 96), { visible: false }),
    nr('col', b(80, 0, 1120, 0), { visible: false }),
    nr('plain', b(0, 200, 1280, 120), { visible: false }),
    nr('gap', b(80, 200, 1120, 120), { visible: false }),
  ]
  const f = run([layout('desktop', 1280, nodes)], root)
  assert.deepEqual(only(f, 'empty-band'), [
    [3, 1280, ['sec']],
    [3, 1280, ['plain']],
  ])
  const sec = f.find(x => x.nodes[0] === 'sec')!
  assert.match(sec.message, /\(no items yet\)/)
  assert.equal(sec.cause, 'no items yet')
  assert.equal(f.find(x => x.nodes[0] === 'plain')!.cause, undefined)
  assert.deepEqual(only(f, 'column'), [])
})

test("a row's align: center centres vertically, so a wrapped row has no symmetry finding from it; justify does, and on phone the row stacks and align does", () => {
  const kids = () => [w('text', 'name'), w('box', 'menu')]
  const desk = [
    nr('hdr', b(0, 0, 1280, 100)),
    nr('name', b(0, 0, 272, 40)),
    nr('menu', b(1040, 60, 240, 40)),
  ]
  assert.deepEqual(
    only(
      run(
        [layout('desktop', 1280, desk)],
        page(w('row', 'hdr', kids(), { style: { base: { align: 'center' } } })),
      ),
      'symmetry',
    ),
    [],
  )
  assert.equal(
    only(
      run(
        [layout('desktop', 1280, desk)],
        page(
          w('row', 'hdr', kids(), { style: { base: { justify: 'center' } } }),
        ),
      ),
      'symmetry',
    ).length,
    2,
  )
  const phone = [
    nr('hdr', b(0, 0, 390, 100)),
    nr('name', b(0, 0, 272, 40)),
    nr('menu', b(0, 60, 240, 40)),
  ]
  assert.deepEqual(
    only(
      run(
        [layout('phone', 390, phone)],
        page(w('row', 'hdr', kids(), { style: { base: { align: 'center' } } })),
      ),
      'symmetry',
    ),
    [
      [3, 390, ['name']],
      [3, 390, ['menu']],
    ],
  )
})

test('an empty menu beside the name in a header row is no alignment or symmetry finding', () => {
  const root = page(
    w('row', 'hdr', [w('text', 'name'), w('box', 'menu')], {
      style: { base: { align: 'center' } },
    }),
  )
  const f = run(
    [
      layout('desktop', 1280, [
        nr('hdr', b(0, 0, 1280, 64)),
        nr('name', b(120, 12, 272, 40)),
        nr('menu', b(1160, 32, 0, 0)),
      ]),
    ],
    root,
  )
  assert.deepEqual([...only(f, 'alignment'), ...only(f, 'symmetry')], [])
})

test('an overflow finding at phone names the node, the overflow in pixels and the condition', () => {
  const root = page(w('column', 'sec', [w('text', 'title')]))
  const f = run(
    [
      layout('phone', 390, [
        nr('sec', b(16, 0, 100, 200)),
        nr('title', b(16, 0, 312, 40)),
      ]),
    ],
    root,
  )
  const x = one(f, 'overflow')
  assert.equal(x.class, 2)
  assert.equal(x.width, 390)
  assert.deepEqual(x.nodes, ['title'])
  assert.equal(x.observed, 212)
  assert.equal(x.expected, 'a block reaches at most 1 px past its parent')
})

test('a compile problem becomes a class 1 finding', () => {
  const f = run([], page(), {
    problems: [{ code: 'INVALID_OPERATION', message: 'nope', nodeId: 'title' }],
  })
  assert.equal(f.length, 1)
  assert.equal(f[0].check, 'invalid')
  assert.equal(f[0].class, 1)
  assert.deepEqual(f[0].nodes, ['title'])
  assert.equal(f[0].observed, 'INVALID_OPERATION')
  assert.equal(f[0].expected, 'no compile problems')
  assert.equal(f[0].message, 'nope')
})

test('findingKey is the same for two runs and differs by width, theme, direction and node', () => {
  const k = {
    check: 'overflow',
    page: 'home',
    nodes: ['b', 'a'],
    width: 390,
    theme: 'light' as const,
    dir: 'ltr' as const,
  }
  assert.equal(findingKey(k), 'overflow|home|a,b|390|light|ltr')
  assert.equal(findingKey({ ...k }), findingKey(k))
  const keys = new Set([
    findingKey(k),
    findingKey({ ...k, width: 834 }),
    findingKey({ ...k, theme: 'dark' }),
    findingKey({ ...k, dir: 'rtl' }),
    findingKey({ ...k, nodes: ['a'] }),
  ])
  assert.equal(keys.size, 5)
  const root = page(w('column', 'sec', [w('text', 'title')]))
  const lay = () => [
    layout('phone', 390, [
      nr('sec', b(16, 0, 100, 200)),
      nr('title', b(16, 0, 312, 40)),
    ]),
  ]
  assert.equal(
    one(run(lay(), root), 'overflow').key,
    one(run(lay(), root), 'overflow').key,
  )
  assert.notEqual(
    one(run(lay(), root), 'overflow').key,
    one(run(lay(), root, { dir: 'rtl' }), 'overflow').key,
  )
})

test('fonts: false is carried into every finding of the call', () => {
  const root = page(w('column', 'sec', [w('text', 'title')]))
  const f = run(
    [
      layout(
        'phone',
        390,
        [nr('sec', b(16, 0, 100, 200)), nr('title', b(16, 0, 312, 40))],
        [],
        512,
      ),
    ],
    root,
    {
      fonts: false,
      contrast: [
        {
          id: 't',
          scheme: 'light',
          width: 390,
          ratio: 2,
          large: false,
          sampled: false,
        },
      ],
    },
  )
  assert.ok(f.length >= 3)
  assert.ok(f.every(x => x.fonts === false && x.assets === true))
  assert.ok(
    run([layout('phone', 390, [], [], 512)], root).every(x => x.fonts === true),
  )
})

const heldFont = (...ranges: (string | undefined)[]): SiteFonts => ({
  amiri: {
    family: 'Amiri',
    kind: 'serif',
    licence: 'OFL-1.1',
    source: 'https://fonts.googleapis.com/css2?family=Amiri',
    files: ranges.map((range, i) => ({
      weight: 400,
      style: 'normal' as const,
      file: range ? `400-${'abcdefgh'[i]}.woff2` : '400.woff2',
      ...(range ? { range } : {}),
    })),
  },
})

test('check names text no held face covers: Latin-only fonts and Arabic text is a fonts finding that names the script, once, with the nodes', () => {
  const root = page(
    text('a', 'مرحبا بالعالم'),
    text('b', 'مرحبا مرة أخرى'),
    text('c', 'Plain English'),
  )
  const doc = docOf(root, { fonts: ['up:amiri'] })
  const f = run([], root, { doc, held: heldFont(undefined) })
  const hit = one(f, 'fonts')
  assert.equal(hit.class, 2)
  assert.deepEqual([...hit.nodes].sort(), ['a', 'b'])
  assert.match(hit.message, /arabic/)
  // the check reads font.json, not the file: it says what the site declares
  assert.match(
    hit.message,
    /the font it is set in declares no face \(`range` in `font\.json`\) for it/,
  )
  assert.equal(hit.expected, 'a font that declares a face for arabic')
  assert.match(hit.fix ?? '', /setFonts/)
  assert.match(hit.fix ?? '', /`range`/)
})

test('fonts finding: none when a held face with no suffix declares a range that holds the script', () => {
  const root = page(text('a', 'مرحبا'))
  const held = heldFont(undefined)
  held.amiri!.files[0]!.range = 'U+0000-00FF, U+0600-06FF'
  assert.deepEqual(
    only(
      run([], root, { doc: docOf(root, { fonts: ['up:amiri'] }), held }),
      'fonts',
    ),
    [],
  )
})

test("fonts finding: French text, whose letters Google's latin block holds, gives none on a latin font; a letter only latin-ext holds does", () => {
  const at = (said: string) => {
    const root = page(text('a', said))
    return only(
      run([], root, {
        doc: docOf(root, { fonts: ['up:amiri'] }),
        held: heldFont(undefined),
      }),
      'fonts',
    )
  }
  assert.deepEqual(at('cœur, œuvre et l\u2019été'), [])
  assert.deepEqual(at('Łódź'), [[2, 1280, ['a']]])
})

test('fonts finding: a summary and a busy or done label each make the check ask for greek; a shape label, only read aloud, does not', () => {
  const greek = 'Ελλάδα'
  const shown: [string, object][] = [
    ['details', { summary: greek }],
    ['button', { label: 'Go', busy: greek }],
    ['button', { label: 'Go', done: greek }],
  ]
  for (const [kind, props] of shown) {
    const root = page(w(kind as Kind, 'a', [], { props: props as never }))
    const hit = one(
      run([], root, {
        doc: docOf(root, { fonts: ['up:amiri'] }),
        held: heldFont(undefined),
      }),
      'fonts',
    )
    assert.deepEqual(hit.nodes, ['a'], JSON.stringify(props))
    assert.match(hit.message, /greek/)
  }
  const shape = page(w('shape', 'a', [], { props: { label: greek } as never }))
  assert.deepEqual(
    only(
      run([], shape, {
        doc: docOf(shape, { fonts: ['up:amiri'] }),
        held: heldFont(undefined),
      }),
      'fonts',
    ),
    [],
  )
})

test('fonts finding: none when a held face covers the script, when the site holds no font of its own, or when the text is Latin', () => {
  const root = page(text('a', 'مرحبا'))
  const arabic = heldFont(undefined, 'U+0600-06FF, U+0750-077F')
  const doc = docOf(root, { fonts: ['up:amiri'] })
  // the fixture is a font the check reads, not one it drops before looking
  assert.ok(checkSiteFont(arabic.amiri))
  assert.deepEqual(only(run([], root, { doc, held: arabic }), 'fonts'), [])
  assert.deepEqual(
    only(run([], root, { doc: docOf(root, { fonts: ['sys:sans'] }) }), 'fonts'),
    [],
  )
  const latin = page(text('a', 'Hello'))
  assert.deepEqual(
    only(
      run([], latin, {
        doc: docOf(latin, { fonts: ['up:amiri'] }),
        held: heldFont(undefined),
      }),
      'fonts',
    ),
    [],
  )
})

test('the thresholds keep their old values, and add the design ones', () => {
  assert.deepEqual(THRESHOLDS, {
    align: 4,
    symmetry: 4,
    rhythm: 0.25,
    emptyBand: 48,
    lineChars: 90,
    tap: 44,
    column: 1120,
    contrastBody: 4.5,
    contrastLarge: 3,
    largePx: 24,
    largeBoldPx: 19,
    shapeParts: 16,
    shapePath: 3000,
    accentHue: 20,
    accentText: 20,
    chroma: 32,
    stripeSide: 2,
    stripeFlat: 3,
    stripeEdge: [3, 12],
    emojiCount: 3,
    stretchShare: 0.8,
    stretchMin: 400,
    stretchLabel: 2.5,
    charEm: 0.55,
    heroInk: 0.75,
    heroOut: 0.25,
    visualArea: 0.04,
    coverShare: 0.9,
    orphanShare: 0.25,
    loneShare: 0.5,
    gutter: 56,
    sharedGutter: 32,
    longForm: 0.7,
    labelPx: 9,
    textOver: 0.4,
    textCover: 0.3,
    pictureCover: 0.5,
    controlCover: 0.3,
  })
})

test('contrast observed rounds down, so 4.46 never reads as 4.5', () => {
  const f = run([], page(), {
    contrast: [
      {
        id: 't',
        scheme: 'light',
        width: 390,
        ratio: 4.46,
        large: false,
        sampled: false,
      },
    ],
  })
  assert.equal(one(f, 'contrast').observed, 4.4)
})

test('an overflow inside the header and inside a component instance is found, with the node ids the page draws', () => {
  const lay = (ids: string[]) => [
    layout('phone', 390, [
      ...ids.flatMap(id => [
        nr(`${id}.row`, b(16, 0, 100, 40)),
        nr(`${id}.title`, b(16, 0, 400, 40)),
      ]),
    ]),
  ]
  const strip = (id: string) =>
    w('column', id, [w('row', `${id}.row`, [w('text', `${id}.title`)])])
  const header = strip('hdr')
  const doc = docOf(page(), { header })
  const f = run(lay(['hdr']), page(), { doc })
  const hit = f.filter(x => x.check === 'overflow')
  assert.deepEqual(
    hit.map(x => x.nodes),
    [['hdr.title']],
  )
  const comp = {
    id: 'c1',
    name: 'C',
    root: strip('cr'),
    props: [],
    variants: [],
  }
  const inst = w('instance', 'inst', undefined, { component: 'c1' })
  const withInst = docOf(page(inst), { components: [comp] })
  const g = run(lay(['inst.cr']), page(inst), { doc: withInst })
  assert.deepEqual(
    g.filter(x => x.check === 'overflow').map(x => x.nodes),
    [['inst.cr.title']],
  )
})

// Task 4: shape findings and `fix`.
const shapeNode = (
  id: string,
  props: Record<string, unknown>,
  more: Partial<Node> = {},
  children?: Node[],
): Node =>
  ({
    id,
    kind: 'shape',
    name: id,
    slot: {},
    props,
    ...(children ? { children } : {}),
    ...more,
  }) as Node
const rect = { geometry: { type: 'rect' } }
const req = (id: string, words: string, more: Partial<Node> = {}): Node => ({
  ...heading(id, words),
  required: true,
  ...more,
})
const textBox = (id: string, bx: Box) =>
  nr(id, bx, {
    tag: 'h2',
    text: { lines: 1, longest: 10, last: 10, size: 24, weight: 700 },
  })

test('a front shape over a required heading is shape-covers at each layout where the boxes meet, and not where they do not', () => {
  const root = page(
    req('h', 'Welcome'),
    shapeNode('s', rect, { placement: { mode: 'front' } }),
  )
  const at = (l: Layout, wd: number, sx: number) =>
    layout(l, wd, [
      textBox('h', b(0, 0, 200, 40)),
      nr('s', b(sx, 10, 100, 100)),
    ])
  const f = run(
    [at('desktop', 1280, 50), at('tablet', 834, 50), at('phone', 390, 400)],
    root,
  )
  assert.deepEqual(only(f, 'shape-covers'), [
    [2, 1280, ['s', 'h']],
    [2, 834, ['s', 'h']],
  ])
})

test('the same shape behind, or over a text that is not required, gives no shape-covers', () => {
  const boxes = [textBox('h', b(0, 0, 200, 40)), nr('s', b(50, 10, 100, 100))]
  const behind = page(
    req('h', 'Welcome'),
    shapeNode('s', rect, { placement: { mode: 'behind' } }),
  )
  assert.deepEqual(
    only(run([layout('desktop', 1280, boxes)], behind), 'shape-covers'),
    [],
  )
  const loose = page(
    heading('h', 'Welcome'),
    shapeNode('s', rect, { placement: { mode: 'front' } }),
  )
  assert.deepEqual(
    only(run([layout('desktop', 1280, boxes)], loose), 'shape-covers'),
    [],
  )
})

test('a text inside a required column counts as required', () => {
  const root = page(
    w('column', 'c', [heading('h', 'Welcome')], { required: true }),
    shapeNode('s', rect, { placement: { mode: 'front' } }),
  )
  const f = run(
    [
      layout('desktop', 1280, [
        nr('c', b(0, 0, 300, 60)),
        textBox('h', b(0, 0, 200, 40)),
        nr('s', b(50, 10, 100, 100)),
      ]),
    ],
    root,
  )
  assert.deepEqual(only(f, 'shape-covers'), [[2, 1280, ['s', 'h']]])
})

test('a root shape of 17 parts, or with 3,001 characters of path, is one shape-complex finding at 1280 light; 16 and 3,000 are not', () => {
  const parts = (n: number) =>
    shapeNode(
      'g',
      { geometry: { type: 'group' } },
      {},
      Array.from({ length: n }, (_, i) => shapeNode(`p${i}`, rect)),
    )
  const path = (n: number) =>
    shapeNode('p', { geometry: { type: 'path', d: 'M'.padEnd(n, '0') } })
  const found = (n: Node) =>
    only(run([layout('desktop', 1280, [])], page(n)), 'shape-complex')
  assert.deepEqual(found(parts(17)), [[2, 1280, ['g']]])
  assert.deepEqual(found(parts(16)), [])
  assert.deepEqual(found(path(3001)), [[2, 1280, ['p']]])
  assert.deepEqual(found(path(3000)), [])
  assert.equal(THRESHOLDS.shapeParts, 16)
  assert.equal(THRESHOLDS.shapePath, 3000)
})

test('a linked picture with no alt, an icon-only button with no label and a linked icon with no label are each one unnamed-link finding; a name, a binding or no link gives none', () => {
  const found = (kind: 'image' | 'button' | 'icon', more: Partial<Node>) =>
    only(
      run(
        [layout('desktop', 1280, [])],
        page({ ...node('n', kind as never), ...more }),
      ),
      'unnamed-link',
    )
  const hit = [[2, 1280, ['n']]]
  const link = { page: '/about' }
  assert.deepEqual(found('image', { props: { assetId: 'a.png', link } }), hit)
  assert.deepEqual(
    found('image', { props: { assetId: 'a.png', link, alt: ' ' } }),
    hit,
  )
  assert.deepEqual(
    found('image', { props: { assetId: 'a.png', link, alt: 'Our logo' } }),
    [],
  )
  assert.deepEqual(
    found('image', {
      props: { assetId: 'a.png', link },
      bind: { alt: { field: 'title' } as never },
    }),
    [],
  )
  // no link: an empty alt is a decoration's
  assert.deepEqual(found('image', { props: { assetId: 'a.png' } }), [])
  const iconOnly = { icon: 'star', iconOnly: true, link }
  assert.deepEqual(found('button', { props: { ...iconOnly, label: '' } }), hit)
  assert.deepEqual(found('button', { props: iconOnly }), hit)
  assert.deepEqual(
    found('button', { props: { ...iconOnly, label: 'Favourites' } }),
    [],
  )
  assert.deepEqual(
    found('button', {
      props: iconOnly,
      bind: { label: { field: 'title' } as never },
    }),
    [],
  )
  assert.deepEqual(found('icon', { props: { name: 'star', link } }), hit)
  assert.deepEqual(
    found('icon', {
      props: { name: 'star' },
      bind: { link: { field: 'url' } as never },
    }),
    hit,
  )
  assert.deepEqual(
    found('icon', { props: { name: 'star', link, label: 'Favourites' } }),
    [],
  )
  assert.deepEqual(
    found('icon', { props: { name: 'star', link, tip: 'Favourites' } }),
    [],
  )
  assert.deepEqual(found('icon', { props: { name: 'star' } }), [])
  assert.equal(
    FIX['unnamed-link'],
    'Give the picture an alt, or the button or icon a label, that says where the link goes.',
  )
})

test('a shape with a #ff0000 fill, gradient stop or stroke is one raw-colour finding; site colours give none', () => {
  const found = (props: Record<string, unknown>) =>
    only(
      run(
        [layout('desktop', 1280, [])],
        page(shapeNode('s', { ...rect, ...props })),
      ),
      'raw-colour',
    )
  const one1 = [[2, 1280, ['s']]]
  assert.deepEqual(found({ fill: '#ff0000' }), one1)
  assert.deepEqual(found({ fill: { from: 'brand', to: '#ff0000' } }), one1)
  assert.deepEqual(
    found({ fill: '#ff0000', stroke: { color: '#00ff00', width: 2 } }),
    one1,
  )
  assert.deepEqual(found({ stroke: { color: '#00ff00', width: 2 } }), one1)
  assert.deepEqual(
    found({ fill: 'brand', stroke: { color: 'ink', width: 2 } }),
    [],
  )
})

test('every class 2 finding carries the fix of decision 11', () => {
  const root = page(
    w('box', 'a'),
    w('box', 'b'),
    heading('h', 'Hi'),
    shapeNode(
      's',
      { ...rect, fill: '#ff0000' },
      { placement: { mode: 'front' } },
    ),
  )
  const f = run(
    [
      layout(
        'phone',
        390,
        [
          nr('a', b(0, 0, 500, 300)),
          nr('b', b(100, 100, 100, 100), { tap: { w: 30, h: 30 } }),
          textBox('h', b(0, 0, 10, 10)),
        ],
        [{ id: 'a', by: 110 }],
        500,
      ),
    ],
    root,
    {
      contrast: [
        {
          id: 'h',
          scheme: 'light',
          width: 390,
          ratio: 2,
          large: false,
          sampled: false,
        },
      ],
    },
  )
  const FIX: Record<string, string> = {
    'off-screen': 'Let it wrap, or give it a smaller width on phone.',
    overflow: 'Let its row wrap, or shrink it to fit its parent.',
    'h-scroll':
      'Find the widest block at this width and let it wrap or shrink.',
    overlap: 'Space the two blocks apart, or place one behind.',
    'tap-target': 'Give it at least 44 px each way, with padding.',
    contrast: 'Use a site colour with more contrast, or change the background.',
    'shape-covers': 'Place the shape behind, or move it off the text.',
    'shape-complex': 'Use a preset geometry or fewer parts.',
    'raw-colour': 'Use a site colour by name, so dark mode follows.',
    'no-accent':
      'Use the brand colour once below the hero: on a large heading, a divider, a short bar above a heading, or a button.',
  }
  const seen = new Set<string>()
  for (const x of f) {
    if (x.class !== 2) continue
    seen.add(x.check)
    assert.equal(x.fix, FIX[x.check], x.check)
  }
  for (const c of ['off-screen', 'h-scroll', 'tap-target', 'contrast'])
    assert.ok(seen.has(c), c)
  for (const x of f) if (x.class !== 2) assert.equal(x.fix, undefined)
  const o = run(
    [
      layout('desktop', 1280, [
        nr('a', b(0, 0, 100, 100)),
        nr('b', b(50, 50, 100, 100)),
      ]),
    ],
    page(w('box', 'a'), w('box', 'b')),
  )
  assert.equal(one(o, 'overlap').fix, FIX.overlap)
})

test('a labelled shape has no text in the probe and is not found by search text', () => {
  const root = page(
    req('h', ''),
    shapeNode('s', { ...rect, label: 'Welcome' }, { name: 'Wave' }),
  )
  const hits = search({ doc: docOf(root), revision: 1 }, { text: 'Welcome' })
  assert.ok(hits.ok)
  assert.deepEqual(
    hits.rows.filter(r => r.kind === 'shape'),
    [],
  )
})

// Document design findings: no-accent and the AI tells.
const hsl = (h: number) => {
  const f = (n: number) => {
    const k = (n + h / 30) % 12
    return Math.round(
      255 * (0.5 - 0.35 * Math.max(-1, Math.min(k - 3, 9 - k, 1))),
    )
  }
  return `#${[f(0), f(8), f(4)].map(x => x.toString(16).padStart(2, '0')).join('')}`
}
const DOC_FIND = [
  'no-accent',
  'chrome-as-inserted',
  'side-stripe',
  'gradient-text',
  'glow',
  'emoji-icon',
]
const designOf = (root: Node, more: Partial<SiteDocument> = {}) =>
  run([], root, { doc: docOf(root, more) }).filter(f =>
    DOC_FIND.includes(f.check),
  )
const sect = (
  id: string,
  base: Record<string, unknown> = {},
  kids: Node[] = [],
) =>
  w('column', id, [heading(`${id}h`, 'Words'), ...kids], {
    style: { base },
  } as Partial<Node>)
const plain = (...extra: Node[]) =>
  page(sect('s1'), sect('s2'), sect('s3'), ...extra)
const kinds = (f: Finding[]) => f.map(x => x.check)
const BORDER = (width: number, color: string, side: string) => ({
  border: { width, style: 'solid', color, sides: [side] },
})
const card = (base: Record<string, unknown>, id = 'card') =>
  page(
    sect('s1'),
    sect('s2', {}, [
      w('box', id, [text(`${id}t`, 'hi')], {
        style: { base },
      } as Partial<Node>),
    ]),
  )

test('no-accent fires on a page whose sections below the first and footer carry no accent paint; nodes [root]', () => {
  const f = designOf(plain())
  assert.deepEqual(only(f, 'no-accent'), [[2, 1280, ['root']]])
  assert.equal(one(f, 'no-accent').fix?.includes('brand colour'), true)
})

test('no-accent clears with a brand bg block, a 2 px brand border, a shape with no fill, or a brand h2; not with a brand 16 px p or a brand menu', () => {
  const base = (b: Record<string, unknown>, kids: Node[] = []) =>
    page(sect('s1'), sect('s2', b, kids), sect('s3'))
  const clears = (r: Node) => assert.deepEqual(kinds(designOf(r)), [])
  clears(base({ bg: 'brand' }))
  clears(base({ border: { width: 2, style: 'solid', color: 'brand' } }))
  clears(
    base({}, [
      w('shape', 'sh', undefined, { props: { geometry: { type: 'rect' } } }),
    ]),
  )
  clears(
    base({}, [
      text('h', 'Hello', {
        props: { level: 'h2', runs: [{ text: 'Hello' }] },
        style: { base: { color: 'brand' } },
      }),
    ]),
  )
  const fires = (r: Node) => assert.deepEqual(kinds(designOf(r)), ['no-accent'])
  fires(
    base({}, [
      text('p', 'Body', { style: { base: { color: 'brand', size: 16 } } }),
    ]),
  )
  fires(
    base({}, [
      w('menu', 'm', undefined, {
        style: { base: { color: 'brand', size: 30 } },
      }),
    ]),
  )
  fires(base({ border: { width: 1, style: 'solid', color: 'brand' } }))
})

test('no-accent clears with a link in running text below the hero, unless it is drawn in a colour of its own', () => {
  const linkIn = (
    links?: object,
    run?: object,
    site: Partial<SiteDocument> = {},
  ) =>
    kinds(
      designOf(
        page(
          sect('s1'),
          sect('s2', links ? { links } : {}, [
            text('p', 'Read the guide', {
              props: {
                level: 'p',
                runs: [
                  { text: 'Read ' },
                  {
                    text: 'the guide',
                    link: { url: '#s1' },
                    ...(run ? { style: run } : {}),
                  },
                ],
              },
            }),
          ]),
          sect('s3'),
        ),
        site,
      ),
    )
  assert.deepEqual(linkIn(), [])
  assert.deepEqual(linkIn({ color: '#666666' }), ['no-accent'])
  assert.deepEqual(linkIn({ color: 'inherit' }), ['no-accent'])
  assert.deepEqual(linkIn({ color: '#666666' }, { color: 'brand' }), [])
  assert.deepEqual(linkIn(undefined, { color: '#666666' }), ['no-accent'])
  assert.deepEqual(
    linkIn(undefined, undefined, {
      styles: { ...defaultSiteStyles(LOOK), links: { color: 'ink' } },
    }),
    ['no-accent'],
  )
})

test('a site colour within 20 degrees of the brand hue counts as accent; 21 degrees does not; look.accent equal to ink stands down', () => {
  const brandHue = 217.5
  const tint = (deg: number) =>
    page(sect('s1'), sect('s2', { bg: hsl(brandHue + deg) }), sect('s3'))
  assert.deepEqual(kinds(designOf(tint(19))), [])
  assert.deepEqual(kinds(designOf(tint(-19))), [])
  assert.deepEqual(kinds(designOf(tint(22))), ['no-accent'])
  assert.deepEqual(kinds(designOf(tint(-22))), ['no-accent'])
  const look = { ...docOf(plain()).look, accent: '#111111' as const }
  assert.deepEqual(kinds(designOf(plain(), { look })), [])
})

test('a page with one section gives no no-accent', () => {
  assert.deepEqual(kinds(designOf(page(sect('s1')))), [])
})

test('side-stripe: left 2 px brand border on a card fires; 1 px, a line-coloured side, a full border, a page section and a button do not; radius 0 needs 3 px', () => {
  const fires = (base: Record<string, unknown>, n = 1) =>
    assert.equal(
      kinds(designOf(card(base))).filter(c => c === 'side-stripe').length,
      n,
    )
  fires({ radius: 8, ...BORDER(2, 'brand', 'left') })
  fires({ radius: 8, ...BORDER(1, 'brand', 'left') }, 0)
  fires({ radius: 8, ...BORDER(2, 'line', 'left') }, 0)
  fires({ radius: 8, border: { width: 2, style: 'solid', color: 'brand' } }, 0)
  fires({ radius: 0, ...BORDER(2, 'brand', 'left') }, 0)
  fires({ radius: 0, ...BORDER(3, 'brand', 'left') })
  fires({ radius: 8, ...BORDER(2, 'brand', 'right') })
  const sec = page(
    sect('s1'),
    sect('s2', { radius: 8, ...BORDER(4, 'brand', 'left') }),
  )
  assert.equal(kinds(designOf(sec)).includes('side-stripe'), false)
  const btn = sect('s2', {}, [
    w('button', 'b', undefined, {
      style: { base: { radius: 8, ...BORDER(4, 'brand', 'left') } },
    } as Partial<Node>),
  ])
  assert.equal(
    kinds(designOf(page(sect('s1'), btn))).includes('side-stripe'),
    false,
  )
})

test('side-stripe top or bottom fires at 3 to 12 px on a block with bg or radius, not at 2 or 13', () => {
  const at = (width: number, extra: Record<string, unknown>) =>
    kinds(
      designOf(card({ ...extra, ...BORDER(width, 'brand', 'top') })),
    ).includes('side-stripe')
  assert.equal(at(3, { bg: 'bg' }), true)
  assert.equal(at(12, { radius: 6 }), true)
  assert.equal(at(2, { radius: 6 }), false)
  assert.equal(at(13, { radius: 6 }), false)
  assert.equal(at(4, {}), false)
})

test('gradient-text fires on a text or a button with textFill at any layout', () => {
  const fill = { from: 'brand', to: 'ink', angle: 90 }
  const t = text('g', 'Loud', {
    style: { phone: { textFill: fill } },
  } as Partial<Node>)
  const bt = w('button', 'gb', undefined, {
    style: { base: { textFill: fill } },
  } as Partial<Node>)
  const f = designOf(page(sect('s1'), sect('s2', {}, [t, bt])))
  assert.deepEqual(
    only(f, 'gradient-text').map(x => x[2]),
    [['g'], ['gb']],
  )
})

test('glow fires on look.shadow glow (nodes []) and on a zero-offset blurred brand shadow; a soft offset shadow and a zero-offset grey one do not', () => {
  const look = { ...docOf(plain()).look, shadow: 'glow' as const }
  assert.deepEqual(only(designOf(plain(), { look }), 'glow'), [[2, 1280, []]])
  const sh = (s: unknown) =>
    only(designOf(card({ shadow: s })), 'glow').map(x => x[2])
  assert.deepEqual(sh({ x: 0, y: 0, blur: 24, spread: 0, color: 'brand' }), [
    ['card'],
  ])
  assert.deepEqual(sh({ x: 0, y: 4, blur: 24, spread: 0, color: 'brand' }), [])
  assert.deepEqual(
    sh({ x: 0, y: 0, blur: 24, spread: 0, color: '#888888' }),
    [],
  )
  assert.deepEqual(sh('soft'), [])
  const tx = designOf(
    card({ textShadow: { x: 0, y: 0, blur: 8, color: '#ff00aa' } }),
  )
  assert.deepEqual(
    only(tx, 'glow').map(x => x[2]),
    [['card']],
  )
})

test('glow reads every layer of a shadow list, and of the site shadow a layer names', () => {
  const warm = { x: 0, y: 1, blur: 3, spread: 0, color: '#00000033' }
  const glow = { x: 0, y: 0, blur: 24, spread: 0, color: 'brand' }
  const sh = (s: unknown, more: Partial<SiteDocument> = {}) =>
    only(designOf(card({ shadow: s }), more), 'glow').map(x => x[2])
  assert.deepEqual(sh([warm, glow]), [['card']], 'second layer is found')
  assert.deepEqual(sh([warm, { ...glow, y: 4 }]), [])
  const styles = {
    ...docOf(plain()).styles,
    colors: [],
    text: [],
    space: { xs: 4, s: 8, m: 12, l: 20, xl: 32, '2xl': 48 },
    shadows: [{ id: 'ring', name: 'Ring', value: [warm, glow] }],
  } as unknown as SiteDocument['styles']
  assert.deepEqual(sh({ style: 'ring' }, { styles }), [['card']])
  assert.deepEqual(sh([{ style: 'ring' }], { styles }), [['card']])
})

// A plug-in's colours and shadows are the site's own for the design findings, with the compiler's precedence.
const kitRegistry = () => {
  const r = sampleRegistry()
  r.use({
    name: 'kit',
    version: 1,
    api: [API_VERSION],
    runs: ['build'],
    trust: 'declarative',
    styles: {
      namespace: 'kit',
      colors: [{ id: 'kit-brand', name: 'Brand', value: LOOK.brand as never }],
      shadows: [
        {
          id: 'kit-glow',
          name: 'Glow',
          value: {
            x: 0,
            y: 0,
            blur: 24,
            spread: 0,
            color: { style: 'kit-brand' },
          },
        },
      ],
    },
  })
  return r
}
const designWith = (root: Node, registry: Registry) =>
  run([], root, { doc: docOf(root), registry }).filter(f =>
    DOC_FIND.includes(f.check),
  )

test('a plug-in colour counts for no-accent and side-stripe, and a plug-in glow shadow for glow', () => {
  const kit = kitRegistry()
  const plain0 = sampleRegistry()
  const accent = page(
    sect('s1'),
    sect('s2', { bg: { style: 'kit-brand' } }),
    sect('s3'),
  )
  assert.deepEqual(kinds(designWith(accent, kit)), [])
  assert.deepEqual(kinds(designWith(accent, plain0)), ['no-accent'])
  const stripe = card(BORDER(3, { style: 'kit-brand' } as never, 'left'))
  assert.equal(kinds(designWith(stripe, kit)).includes('side-stripe'), true)
  assert.equal(kinds(designWith(stripe, plain0)).includes('side-stripe'), false)
  const glow = card({ shadow: { style: 'kit-glow' } })
  assert.deepEqual(
    only(designWith(glow, kit), 'glow').map(x => x[2]),
    [['card']],
  )
  assert.deepEqual(only(designWith(glow, plain0), 'glow'), [])
})

test('a site with no plug-in style gets the same design findings with and without a plug-in registered', () => {
  const r = page(
    sect('s1'),
    sect('s2', { bg: 'brand' }, [
      w('box', 'c', [], {
        style: {
          base: { shadow: { x: 0, y: 0, blur: 24, spread: 0, color: 'brand' } },
        },
      } as Partial<Node>),
    ]),
    sect('s3'),
  )
  assert.deepEqual(
    designWith(r, kitRegistry()),
    designWith(r, sampleRegistry()),
  )
  assert.equal(designWith(r, sampleRegistry()).length > 0, true)
})

test('emoji-icon fires on a text whose words are only emoji and on each text of a page with 3 emoji; two emoji in a sentence do not', () => {
  const t = (id: string, words: string) => text(id, words)
  const on = (...ts: Node[]) =>
    only(designOf(page(sect('s1'), sect('s2', {}, ts))), 'emoji-icon').map(
      x => x[2],
    )
  assert.deepEqual(on(t('a', '🚀 ✨')), [['a']])
  assert.deepEqual(on(t('a', 'Fast 🚀 and new ✨')), [])
  assert.deepEqual(on(t('a', 'Fast 🚀'), t('b', 'New ✨'), t('c', 'Hot 🔥')), [
    ['a'],
    ['b'],
    ['c'],
  ])
  assert.deepEqual(on(t('a', 'Fast 🚀'), t('b', 'New ✨')), [])
})

test('each design finding is class 2 and carries the fix of decision 14', () => {
  const look = { ...docOf(plain()).look, shadow: 'glow' as const }
  const fill = { from: 'brand', to: 'ink', angle: 90 }
  const r = page(
    sect('s1'),
    sect('s2', {}, [
      text('g', '🚀', { style: { base: { textFill: fill } } } as Partial<Node>),
      w('box', 'c', [], {
        style: { base: { radius: 6, ...BORDER(3, 'brand', 'left') } },
      } as Partial<Node>),
    ]),
  )
  const f = designOf(r, { look })
  assert.deepEqual([...new Set(kinds(f))].sort(), [
    'emoji-icon',
    'glow',
    'gradient-text',
    'side-stripe',
  ])
  for (const x of f) {
    assert.equal(x.class, 2)
    assert.ok(x.fix && x.fix.length > 20, x.check)
  }
  assert.equal(
    one(f, 'glow').fix,
    'Use a shadow with an offset, such as soft, or none.',
  )
})

test('document design rows come once per direction at 1280 light, the same in ltr and rtl', () => {
  const r = page(sect('s1'), sect('s2', {}, [text('g', '🚀')]), sect('s3'))
  const rows = (dir: 'ltr' | 'rtl') =>
    run([], r, { doc: docOf(r), dir })
      .filter(f => DOC_FIND.includes(f.check))
      .map(f => [f.check, f.width, f.theme, f.nodes, f.observed])
  assert.deepEqual(rows('ltr'), rows('rtl'))
  assert.ok(rows('ltr').length >= 2)
  assert.ok(rows('ltr').every(x => x[1] === 1280 && x[2] === 'light'))
  const all = run([layout('desktop', 1280, []), layout('phone', 390, [])], r, {
    doc: docOf(r),
  })
  assert.equal(all.filter(f => f.check === 'no-accent').length, 1)
})

// ---- probe design findings (stage 3b task 3)
const tx = (
  id: string,
  box: Box,
  more: Partial<NodeRaw> = {},
  lines = 1,
  size = 16,
): NodeRaw =>
  nr(id, box, {
    tag: 'p',
    text: { lines, longest: 20, last: 10, size, weight: 400 },
    ...more,
  })
const desk = (nodes: NodeRaw[], width = 1280) =>
  layout(width === 1280 ? 'desktop' : 'tablet', width, nodes)
const ids = (f: Finding[], check: string) =>
  f.filter(x => x.check === check).map(x => x.nodes.join())

test('stretched-button: 1120 px for a 12-character label at 1280 fires; at 390 not; inside a form not; 399 px not; 0.79 of the parent not', () => {
  const btn = () =>
    w('button', 'b', undefined, { props: { label: 'Visit a shop' } })
  const at = (tapW: number, parentW: number, lw = 1280) => {
    const nodes = [
      nr('c', b(80, 0, parentW, 100)),
      tx('b', b(80, 0, tapW, 48), { tap: { w: tapW, h: 48 } }),
    ]
    return layout(
      lw === 390 ? 'phone' : lw === 1280 ? 'desktop' : 'tablet',
      lw,
      nodes,
    )
  }
  const root = (inner: Node) => page(w('column', 'c', [inner]))
  const f = run([at(1120, 1120)], root(btn()))
  const hit = one(f, 'stretched-button')
  assert.deepEqual(hit.nodes, ['b'])
  assert.equal(hit.observed, 1120)
  assert.equal(hit.class, 2)
  assert.equal(
    hit.fix,
    'Set its slot align to start or center, or its width to fit, so it is as wide as its label.',
  )
  assert.equal(
    only(run([at(700, 700, 834)], root(btn())), 'stretched-button').length,
    1,
  )
  assert.deepEqual(
    only(run([at(300, 300, 390)], root(btn())), 'stretched-button'),
    [],
  )
  assert.deepEqual(
    only(
      run([at(1120, 1120)], page(w('form', 'c', [btn()]))),
      'stretched-button',
    ),
    [],
  )
  assert.deepEqual(
    only(run([at(399, 399)], root(btn())), 'stretched-button'),
    [],
  )
  assert.deepEqual(
    only(run([at(1185, 1500)], root(btn())), 'stretched-button'),
    [],
  )
})

test('a button whose words come from data is named by the words it shows, with its id; a crowded row names its blocks as every finding does', () => {
  const small = { tap: { w: 57, h: 27 } }
  const pick = w('button', 'pick', undefined, {
    name: 'Button',
    props: { label: '' },
    bind: { label: { from: 'item', field: 'id' } },
  } as Partial<Node>)
  const shown = tx('pick', b(16, 0, 57, 27), small)
  shown.text!.said = 'HLY-4801'
  const tap = run([layout('phone', 390, [shown])], page(pick))
  assert.match(
    one(tap, 'tap-target').message,
    /^Button "HLY-4801" \(id "pick"\) is 57 x 27 px/,
  )
  const row = w(
    'row',
    'r1',
    [
      w('button', 'go', undefined, {
        name: 'Button',
        props: { label: 'Plan a visit' },
      }),
      w('button', 'no', undefined, { props: { label: 'No' } }),
    ],
    { name: 'Visit actions' },
  )
  const crowded = run(
    [
      layout('phone', 390, [
        nr('r1', b(0, 0, 390, 100)),
        tx('go', b(0, 0, 90, 100), {}, 3),
        tx('no', b(100, 0, 280, 48)),
      ]),
    ],
    page(row),
  )
  assert.equal(
    one(crowded, 'crowded-phone-row').message,
    'At 390px Button "Plan a visit" is 90px wide and wraps to 3 lines beside another item in Row "Visit actions".',
  )
})

test('stretched-button: a menu button of a side header that folded to a bar is meant to fill it; one of a header with no side is judged', () => {
  const header = (side?: number) =>
    w(
      'column',
      'head',
      [w('button', 'b', undefined, { props: { label: 'Overview' } })],
      side ? { style: { base: { side } } } : {},
    )
  const at = layout('tablet', 834, [
    nr('head', b(0, 0, 834, 200)),
    tx('b', b(16, 0, 802, 48), { tap: { w: 802, h: 48 } }),
  ])
  const found = (h: Node) =>
    ids(
      run([at], page(), { doc: docOf(page(), { header: h }) }),
      'stretched-button',
    )
  assert.deepEqual(found(header(224)), [])
  assert.deepEqual(found(header()), ['b'])
  assert.deepEqual(
    found(w('row', 'bar', [header(224)])),
    [],
    'side on a top block of the header',
  )
})

/** A header 'hd' with one text 'hl', and two sections with one text each, at the given left edges. */
const edges = (
  header: [number, number],
  secs: [number, number],
  width = 1280,
) => {
  const root = page(
    w('column', 's1', [text('t1', 'One')]),
    w('column', 's2', [text('t2', 'Two')]),
  )
  const doc = docOf(root, {
    header: w('row', 'hd', [text('hl', 'Logo')]),
  })
  const nodes = [
    nr('root', b(0, 100, width, 600)),
    nr('s1', b(0, 100, width, 200)),
    tx('t1', b(secs[0], 100, 300, 40)),
    nr('s2', b(0, 300, width, 200)),
    tx('t2', b(secs[1], 300, 300, 40)),
    nr('hd', b(0, 0, width, 60)),
    tx('hl', b(header[0], 10, header[1], 40)),
  ]
  return { doc, nodes, root }
}

test('header-edge: header ink at 16 against sections at 32 fires at 1280 and 834; 35 does not; a centred header does not; one section sharing no edge skips', () => {
  const go = (header: [number, number], secs: [number, number]) => {
    const e = edges(header, secs)
    const e2 = edges(header, secs, 834)
    return run([desk(e.nodes), desk(e2.nodes, 834)], e.root, { doc: e.doc })
  }
  const f = go([16, 200], [32, 32])
  assert.deepEqual(
    f
      .filter(x => x.check === 'header-edge')
      .map(x => [x.width, x.nodes, x.observed]),
    [
      [1280, ['hd'], 16],
      [834, ['hd'], 16],
    ],
  )
  assert.equal(
    one(
      f.filter(x => x.width === 1280),
      'header-edge',
    ).fix,
    'Give it the side padding of the sections, or hold its content in a centred column with their max width.',
  )
  assert.deepEqual(ids(go([35, 200], [32, 32]), 'header-edge'), [])
  const c = edges([490, 300], [32, 32])
  assert.deepEqual(
    ids(run([desk(c.nodes)], c.root, { doc: c.doc }), 'header-edge'),
    [],
  )
  assert.deepEqual(ids(go([16, 200], [32, 40]), 'header-edge'), [])
})

test('header-edge in rtl compares right edges', () => {
  // sections end at 1248; the header text starts where they do and ends at 1264
  const e = edges([948, 316], [948, 948])
  assert.deepEqual(
    ids(
      run([desk(e.nodes)], e.root, { doc: e.doc, dir: 'rtl' }),
      'header-edge',
    ),
    ['hd'],
  )
  assert.deepEqual(
    ids(run([desk(e.nodes)], e.root, { doc: e.doc }), 'header-edge'),
    [],
  )
})

test('the footer is judged as the header is', () => {
  const root = page(
    w('column', 's1', [text('t1', 'One')]),
    w('column', 's2', [text('t2', 'Two')]),
  )
  const doc = docOf(root, { footer: w('row', 'ft', [text('fl', 'Foot')]) })
  const nodes = [
    nr('s1', b(0, 100, 1280, 200)),
    tx('t1', b(32, 100, 300, 40)),
    nr('s2', b(0, 300, 1280, 200)),
    tx('t2', b(32, 300, 300, 40)),
    nr('ft', b(0, 600, 1280, 60)),
    tx('fl', b(16, 610, 200, 40)),
  ]
  assert.deepEqual(ids(run([desk(nodes)], root, { doc }), 'header-edge'), [
    'ft',
  ])
})

test('hero-bare: text ink 54% of the column with nothing on the right fires; a shape on the right of 4% area clears; a full-cover behind shape does not; bgImage clears; no h1 in secs[0] skips', () => {
  const hero = (kids: Node[], more: Partial<Node> = {}) =>
    page(
      w('column', 's1', [heading('h', 'Welcome', 'h1'), ...kids], more),
      w('column', 's2', [text('t2', 'x')]),
    )
  const base = [
    nr('s1', b(0, 0, 1280, 600), { bg: '#fafafa' }),
    tx('h', b(80, 100, 604, 80), { tag: 'h1' }),
    nr('s2', b(0, 600, 1280, 100)),
    tx('t2', b(80, 600, 300, 40)),
  ]
  const shape = (id: string, box: Box, mode?: 'behind') =>
    w('shape', id, undefined, {
      props: { geometry: { type: 'rect' } },
      ...(mode ? { placement: { mode } } : {}),
    })
  const f = run([desk(base)], hero([]))
  const hit = one(f, 'hero-bare')
  assert.deepEqual(hit.nodes, ['s1'])
  assert.equal(hit.observed, '54%')
  assert.equal(
    hit.fix,
    'Give the hero a visual on its empty side: an image, shapes placed on that side, or a split into two columns.',
  )
  // a shape on the right: 300 x 104 is 4.06% of the 1280 x 600 section
  assert.deepEqual(
    ids(
      run(
        [desk([...base, nr('sh', b(780, 100, 300, 104))])],
        hero([shape('sh', b(0, 0, 0, 0))]),
      ),
      'hero-bare',
    ),
    [],
  )
  // a full-cover shape behind is a background, not a visual
  assert.deepEqual(
    ids(
      run(
        [desk([...base, nr('sh', b(0, 0, 1280, 600))])],
        hero([shape('sh', b(0, 0, 0, 0), 'behind')]),
      ),
      'hero-bare',
    ),
    ['s1'],
  )
  // a group behind that covers the hero draws its own parts, so it is a visual
  assert.deepEqual(
    ids(
      run(
        [desk([...base, nr('sh', b(0, 0, 1280, 600))])],
        hero([
          w('shape', 'sh', undefined, {
            props: { geometry: { type: 'group' } },
            placement: { mode: 'behind' },
          }),
        ]),
      ),
      'hero-bare',
    ),
    [],
  )
  // a shape of 3% area does not count as a visual
  assert.deepEqual(
    ids(
      run(
        [desk([...base, nr('sh', b(780, 100, 300, 76))])],
        hero([shape('sh', b(0, 0, 0, 0))]),
      ),
      'hero-bare',
    ),
    ['s1'],
  )
  assert.deepEqual(
    ids(
      run(
        [desk(base)],
        hero([], { style: { base: { bgImage: 'photo' } } } as Partial<Node>),
      ),
      'hero-bare',
    ),
    [],
  )
  const noH1 = page(
    w('column', 's1', [heading('h', 'Welcome', 'h2')]),
    w('column', 's2', [text('t2', 'x')]),
  )
  assert.deepEqual(
    ids(
      run(
        [
          desk([
            ...base.slice(0, 1),
            tx('h', b(80, 100, 604, 80), { tag: 'h2' }),
            ...base.slice(2),
          ]),
        ],
        noH1,
      ),
      'hero-bare',
    ),
    [],
  )
})

test('broken-word: a text whose word is split across lines fires with its two-device fix; a whole-word text does not', () => {
  const at = (broken: boolean) =>
    run(
      [
        desk([
          nr('h', b(80, 0, 400, 100), {
            tag: 'p',
            text: {
              lines: 2,
              longest: 10,
              last: 1,
              broken,
              size: 16,
              weight: 400,
            },
          }),
        ]),
      ],
      page(heading('h', 'Permissions', 'h2')),
    )
  const hit = one(at(true), 'broken-word')
  assert.equal(hit.class, 2)
  assert.deepEqual(hit.nodes, ['h'])
  assert.equal(
    hit.fix,
    'Give the column more room, or use a smaller size on phone.',
  )
  assert.deepEqual(ids(at(false), 'broken-word'), [])
})

test('orphan-heading: last line one word fires; last 5 of longest 21 fires; last 6 of 21 with two words does not; one line does not; h3 does not', () => {
  const at = (words: string, last: number, lines = 3, tag = 'h2') =>
    run(
      [
        desk([
          nr('h', b(80, 0, 400, 100), {
            tag,
            text: { lines, longest: 21, last, size: 32, weight: 700 },
          }),
        ]),
      ],
      page(heading('h', words, tag)),
    )
  const hit = one(at('abcdefghij abcdefghij abcdef', 6), 'orphan-heading')
  assert.equal(hit.observed, 6)
  assert.deepEqual(hit.nodes, ['h'])
  assert.equal(
    hit.fix,
    'Set balance on the heading, or change its max width or its words, so the last line holds more than one word.',
  )
  assert.deepEqual(
    ids(at('abcdefghij abcdefghij ab cd', 5), 'orphan-heading'),
    ['h'],
  )
  assert.deepEqual(
    ids(at('abcdefghij abcdefghij ab cde', 6), 'orphan-heading'),
    [],
  )
  assert.deepEqual(
    ids(at('abcdefghij abcdefghij ab', 2, 1), 'orphan-heading'),
    [],
  )
  assert.deepEqual(
    ids(at('abcdefghij abcdefghij abcdef', 1, 3, 'h3'), 'orphan-heading'),
    [],
  )
})

test('bleed-gutter: a bleed section with text at 32 px fires; at 56 not; a non-bleed section never; column and bleed-gutter never name one section', () => {
  const at = (x: number, bg: string | null) => {
    const f = run(
      [
        desk([
          nr('s1', b(0, 0, 1280, 300), { bg }),
          tx('t', b(x, 40, 400, 40)),
        ]),
      ],
      page(w('column', 's1', [text('t', 'Words')])),
    )
    return f
  }
  const f = at(32, '#eeeeee')
  const hit = one(f, 'bleed-gutter')
  assert.deepEqual(hit.nodes, ['s1'])
  assert.equal(hit.observed, 32)
  assert.equal(
    hit.fix,
    'Hold the content in an inner column of max width 1120, centred, or give the section at least 56 px of side padding.',
  )
  assert.deepEqual(ids(f, 'column'), [])
  assert.deepEqual(ids(at(56, '#eeeeee'), 'bleed-gutter'), [])
  assert.deepEqual(ids(at(32, null), 'bleed-gutter'), [])
})

test('bleed-gutter clips ink to a scroll-x ancestor', () => {
  const at = (scroll: boolean, x = 0) =>
    run(
      [
        desk([
          nr('s1', b(0, 0, 1280, 300), { bg: '#eeeeee' }),
          nr('sc', b(56, 20, 1168, 100), scroll ? { scroll: true } : {}),
          tx('t', b(x, 40, 2000, 40)),
        ]),
      ],
      page(w('column', 's1', [w('row', 'sc', [text('t', 'Words')])])),
    )
  // a row that scrolls sideways: the part of its words past the box is not on the page
  assert.deepEqual(ids(at(true), 'bleed-gutter'), [])
  assert.deepEqual(ids(at(false), 'bleed-gutter'), ['s1'])
  // words inside the scroller that start before its box are cut at the box
  assert.deepEqual(ids(at(true, 20), 'bleed-gutter'), [])
})

test('all-stacked: a page of stacked sections fires with nodes [root]; one split row clears; a row of buttons or a nav row does not clear; a long-form page skips', () => {
  const sec = (id: string, kids?: Node[]) =>
    w('column', id, kids ?? [heading(`${id}h`, 'Head'), text(`${id}p`, 'Body')])
  const stacked = (y: number) => [
    nr(`s${y}`, b(0, y * 200, 1280, 200), { bg: '#fafafa' }),
    tx(`s${y}h`, b(80, y * 200, 400, 40), { tag: 'h2' }),
    tx(`s${y}p`, b(80, y * 200 + 60, 400, 40)),
  ]
  const base = [...stacked(0), ...stacked(1)]
  const f = run([desk(base)], page(sec('s0'), sec('s1')))
  const hit = one(f, 'all-stacked')
  assert.deepEqual(hit.nodes, ['root'])
  assert.equal(hit.observed, 2)
  assert.equal(
    hit.fix,
    'Set one section as two columns: a grid with the heading beside its text, or text beside an image or a shape.',
  )
  // one row with two items side by side clears
  const split = [
    nr('s0', b(0, 0, 1280, 200), { bg: '#fafafa' }),
    tx('s0h', b(80, 0, 400, 40), { tag: 'h2' }),
    tx('s0p', b(700, 0, 400, 40)),
    ...stacked(1),
  ]
  assert.deepEqual(
    ids(run([desk(split)], page(sec('s0'), sec('s1'))), 'all-stacked'),
    [],
  )
  // buttons beside each other are not a split
  const buttons = (as?: string) => [
    nr('s0', b(0, 0, 1280, 200), { bg: '#fafafa' }),
    tx('s0h', b(80, 0, 400, 40), { tag: 'h2' }),
    nr('r', b(80, 60, 400, 48)),
    tx('b1', b(80, 60, 150, 48)),
    tx('b2', b(250, 60, 150, 48)),
    ...stacked(1),
    ...(as ? [] : []),
  ]
  assert.deepEqual(
    ids(
      run(
        [desk(buttons())],
        page(
          sec('s0', [
            heading('s0h', 'Head'),
            w('row', 'r', [w('button', 'b1'), w('button', 'b2')]),
          ]),
          sec('s1'),
        ),
      ),
      'all-stacked',
    ),
    ['root'],
  )
  assert.deepEqual(
    ids(
      run(
        [desk(buttons())],
        page(
          sec('s0', [
            heading('s0h', 'Head'),
            w('row', 'r', [text('b1', 'Home'), text('b2', 'Work')], {
              props: { as: 'nav' },
            }),
          ]),
          sec('s1'),
        ),
      ),
      'all-stacked',
    ),
    ['root'],
  )
  // a page of long paragraphs is long form
  const long = [
    nr('s0', b(0, 0, 1280, 800), { bg: '#fafafa' }),
    tx('s0h', b(80, 0, 400, 40), { tag: 'h2' }),
    tx('s0p', b(80, 60, 600, 700), {}, 8),
    ...stacked(1).slice(0, 1),
    tx('s1h', b(80, 800, 400, 40), { tag: 'h2' }),
    tx('s1p', b(80, 860, 400, 40)),
  ]
  assert.deepEqual(
    ids(run([desk(long)], page(sec('s0'), sec('s1'))), 'all-stacked'),
    [],
  )
  // fewer than two sections: nothing to compare
  assert.deepEqual(
    ids(run([desk(stacked(0))], page(sec('s0'))), 'all-stacked'),
    [],
  )
})

test('header-edge fires on a header with its end button shown and on a full-width footer note, against sections at 32', () => {
  const root = page(
    w('column', 's1', [text('t1', 'One')]),
    w('column', 's2', [text('t2', 'Two')]),
  )
  const secs = [
    nr('s1', b(0, 100, 1280, 200)),
    tx('t1', b(32, 100, 300, 40)),
    nr('s2', b(0, 300, 1280, 200)),
    tx('t2', b(32, 300, 300, 40)),
  ]
  const head = docOf(root, {
    header: w('row', 'hd', [
      text('hl', 'Logo'),
      w('button', 'hb', undefined, { props: { label: 'Order' } }),
    ]),
  })
  const f = run(
    [
      desk([
        ...secs,
        nr('hd', b(0, 0, 1280, 60)),
        tx('hl', b(16, 10, 200, 40)),
        tx('hb', b(1114, 10, 150, 40), { tag: 'a' }),
      ]),
    ],
    root,
    { doc: head },
  )
  assert.deepEqual(ids(f, 'header-edge'), ['hd'])
  const foot = docOf(root, { footer: w('row', 'ft', [text('fl', 'Foot')]) })
  const g = run(
    [
      desk([
        ...secs,
        nr('ft', b(0, 600, 1280, 60)),
        tx('fl', b(16, 610, 1248, 40)),
      ]),
    ],
    root,
    { doc: foot },
  )
  assert.deepEqual(ids(g, 'header-edge'), ['ft'])
})

test('header-edge reads an end button by its drawn letters: a header centred at 90 to 1190 does not fire, whatever the font', () => {
  const root = page(
    w('column', 's1', [text('t1', 'One')]),
    w('column', 's2', [text('t2', 'Two')]),
  )
  const doc = docOf(root, {
    header: w('row', 'hd', [
      text('hl', 'Logo'),
      w('button', 'hb', undefined, { props: { label: 'Order' } }),
    ]),
  })
  // a font wider than 0.55 em a letter: the 5 letters take 51 px, so the 91 px button is all label and padding
  const header = (text?: { x0: number; x1: number }) =>
    run(
      [
        desk([
          nr('s1', b(0, 100, 1280, 200)),
          tx('t1', b(0, 100, 1280, 40)),
          nr('s2', b(0, 300, 1280, 200)),
          tx('t2', b(0, 300, 1280, 40)),
          nr('hd', b(0, 0, 1280, 60)),
          tx('hl', b(90, 10, 76, 40)),
          tx('hb', b(1099, 10, 91, 40), {
            tag: 'a',
            text: {
              lines: 1,
              longest: 5,
              last: 5,
              size: 16,
              weight: 400,
              ...text,
            },
          }),
        ]),
      ],
      root,
      { doc },
    )
  assert.deepEqual(ids(header({ x0: 1119, x1: 1170 }), 'header-edge'), [])
  // read from the label's length instead, the ink ends 7 px short of the button and the header looks off centre
  assert.deepEqual(ids(header(), 'header-edge'), ['hd'])
})

test('hero-bare reads a stretched button as its label: it fires before and after the button is narrowed', () => {
  const hero = page(
    w('column', 's1', [
      heading('h', 'Welcome', 'h1'),
      w('button', 'bt', undefined, { props: { label: 'Visit a shop' } }),
    ]),
    w('column', 's2', [text('t2', 'x')]),
  )
  const at = (bw: number) =>
    run(
      [
        desk([
          nr('s1', b(0, 0, 1280, 600), { bg: '#fafafa' }),
          tx('h', b(80, 100, 604, 80), { tag: 'h1' }),
          tx('bt', b(80, 200, bw, 48), { tag: 'a', tap: { w: bw, h: 48 } }),
          nr('s2', b(0, 600, 1280, 100)),
          tx('t2', b(80, 600, 300, 40)),
        ]),
      ],
      hero,
    )
  assert.deepEqual(ids(at(1120), 'hero-bare'), ['s1'])
  assert.deepEqual(ids(at(150), 'hero-bare'), ['s1'])
})

test('all-stacked: text beside a shape of visual size clears it; beside a 64 x 4 bar it does not', () => {
  const sec = (id: string, bar: Box) => [
    nr(id, b(0, id === 's0' ? 0 : 300, 1280, 300), { bg: '#fafafa' }),
    tx(`${id}h`, b(80, id === 's0' ? 0 : 300, 400, 40), { tag: 'h2' }),
    nr(`${id}s`, bar),
  ]
  const root = page(
    w('column', 's0', [heading('s0h', 'Head'), w('shape', 's0s')]),
    w('column', 's1', [heading('s1h', 'Head'), text('s1p', 'Body')]),
  )
  const more = [tx('s1p', b(80, 360, 400, 40))]
  const art = (bar: Box) => [
    ...sec('s0', bar),
    ...sec('s1', b(0, 0, 0, 0)).slice(0, 2),
    ...more,
  ]
  assert.deepEqual(
    ids(run([desk(art(b(700, 0, 240, 240)))], root), 'all-stacked'),
    [],
  )
  assert.deepEqual(
    ids(run([desk(art(b(700, 0, 64, 4)))], root), 'all-stacked'),
    ['root'],
  )
})

// Review Focus 2: a fix names devices, never a colour, a geometry or a font, so repaired sites do not converge on one look.
test('every design fix names two devices of its row in DEVICES, names only recipes in RECIPES, and holds no #hex, no geometry type and no font id', () => {
  const DEVICES: Record<string, string[]> = {
    'stretched-button': ['slot align', 'width'],
    'header-edge': ['side padding', 'centred column'],
    'hero-bare': ['image', 'split'],
    'orphan-heading': ['balance', 'max width'],
    'bleed-gutter': ['inner column', 'side padding'],
    'all-stacked': ['grid', 'image'],
    'no-accent': ['divider', 'button'],
    'chrome-as-inserted': ['Edit the block', 'remove it'],
    'side-stripe': ['tint', 'hairline'],
    'gradient-text': ['weight', 'shape behind'],
    glow: ['offset', 'none'],
    'emoji-icon': ['icon kind', 'small shape'],
  }
  const ids = new Set(RECIPES.map(r => r.id))
  for (const [check, devices] of Object.entries(DEVICES)) {
    const fix = FIX[check as keyof typeof FIX]!
    for (const d of devices) assert.ok(fix.includes(d), `${check}: ${d}`)
    for (const m of fix.matchAll(/recipe ([a-z-]+)/g))
      assert.ok(ids.has(m[1]!), `${check}: ${m[1]}`)
    assert.doesNotMatch(
      fix,
      /#[0-9a-f]{3,6}|\b(rect|ellipse|polygon|star|blob|path)\b|sys:/i,
      check,
    )
  }
})

test('side-stripe fires on a card with borderLeft {width:3,color:"brand"} and not with borderLeft line-coloured', () => {
  const n = (c: string) =>
    kinds(
      designOf(card({ radius: 8, borderLeft: { width: 3, color: c } })),
    ).filter(k => k === 'side-stripe').length
  assert.equal(n('brand'), 1)
  assert.equal(n('line'), 0)
})

test('no-accent clears with borderBottom {width:2,color:"brand"} and with borderColor brand and borderWidth 2', () => {
  const base = (b: Record<string, unknown>) =>
    page(sect('s1'), sect('s2', b), sect('s3'))
  assert.deepEqual(
    kinds(designOf(base({ borderBottom: { width: 2, color: 'brand' } }))),
    [],
  )
  assert.deepEqual(
    kinds(designOf(base({ borderColor: 'brand', borderWidth: 2 }))),
    [],
  )
  assert.deepEqual(kinds(designOf(base({ borderColor: 'brand' }))), [
    'no-accent',
  ])
})

test("isAccent takes any colour that is not grey on a site whose brand is grey, a colour of the accent's hue, and no other hue; and resolveColour handles null", () => {
  const greyDoc = docOf(plain(), {
    look: { ...docOf(plain()).look, brand: '#333333' as const },
  })
  assert.equal(isAccent('#ff0000', greyDoc), true)
  assert.equal(isAccent('#777777', greyDoc), false)
  const two = docOf(plain(), {
    look: { ...greyDoc.look, brand: '#1d4ed8', accent: '#ffd100' },
  })
  assert.equal(isAccent('#ffcc00', two), true)
  assert.equal(isAccent('#ff0000', two), false)
  assert.equal(isAccent('brand', greyDoc), true)
  assert.equal(resolveColour(null as never, greyDoc), null)
})

test('no-accent clears with multi-stop shape gradients and scene mark accent fills', () => {
  const withShape = (props: Record<string, unknown>) =>
    page(
      sect('s1'),
      sect('s2', {}, [w('shape', 'sh', undefined, { props } as Partial<Node>)]),
      sect('s3'),
    )
  assert.deepEqual(
    kinds(
      designOf(
        withShape({
          geometry: { type: 'rect' },
          fill: {
            stops: [
              { color: 'ink', at: 0 },
              { color: 'brand', at: 100 },
            ],
          },
        }),
      ),
    ),
    [],
  )
  assert.deepEqual(
    kinds(
      designOf(
        withShape({
          geometry: { type: 'scene', view: [100, 100] },
          fill: 'none',
          marks: [{ rect: [0, 0, 50, 50], fill: 'brand' }],
        }),
      ),
    ),
    [],
  )
})

test('overflow counts only what the clipping and scrolling ancestors leave visible', () => {
  const root = page(
    w('column', 'outer', [w('column', 'sec', [w('box', 'kid')])]),
  )
  const go = (outer: Box, more: Partial<NodeRaw>, sec = {}) =>
    run(
      [
        layout('desktop', 1280, [
          nr('outer', outer, more),
          nr('sec', b(80, 0, 1120, 400), sec),
          nr('kid', b(60, 0, 1200, 100)),
        ]),
      ],
      root,
    )
  // a clipping grandparent that cuts the whole spill
  assert.deepEqual(
    only(go(b(80, 0, 1120, 400), { clip: true }), 'overflow'),
    [],
  )
  // a larger one leaves it visible
  const f = go(b(0, 0, 1280, 400), { clip: true })
  assert.deepEqual(only(f, 'overflow'), [[2, 1280, ['kid']]])
  assert.equal(one(f, 'overflow').observed, 60)
  // a scrolling box counts as clipping
  assert.deepEqual(
    only(go(b(0, 0, 1280, 400), {}, { scroll: true }), 'overflow'),
    [],
  )
  // nothing left to see
  assert.deepEqual(
    only(go(b(1300, 0, 100, 400), { clip: true }), 'overflow'),
    [],
  )
})

test('header-edge counts a shape or icon mark before the brand, and not a backdrop or a band', () => {
  const brand = (...marks: Node[]) => {
    const root = page(
      w('column', 's1', [text('t1', 'One')]),
      w('column', 's2', [text('t2', 'Two')]),
    )
    const doc = docOf(root, {
      header: w('row', 'hd', [...marks, text('hl', 'Brand')]),
    })
    return (boxes: NodeRaw[]) =>
      run(
        [
          desk([
            nr('s1', b(0, 100, 1280, 200)),
            tx('t1', b(60, 100, 300, 40)),
            nr('s2', b(0, 300, 1280, 200)),
            tx('t2', b(60, 300, 300, 40)),
            nr('hd', b(0, 0, 1280, 60)),
            tx('hl', b(92, 10, 200, 40)),
            ...boxes,
          ]),
        ],
        root,
        { doc },
      )
  }
  const mark = nr('mk', b(60, 19, 22, 22))
  assert.deepEqual(ids(brand(w('shape', 'mk'))([mark]), 'header-edge'), [])
  assert.deepEqual(
    ids(
      brand(w('row', 'lock', [w('icon', 'mk')]))([
        nr('lock', b(60, 19, 22, 22)),
        mark,
      ]),
      'header-edge',
    ),
    [],
  )
  const bare = brand()([])
  assert.deepEqual(ids(bare, 'header-edge'), ['hd'])
  assert.equal(one(bare, 'header-edge').observed, 92)
  // neither a backdrop nor a window-wide band is where the header starts
  const behind = w('shape', 'bg', undefined, {
    placement: { mode: 'behind' },
  })
  for (const [shape, box] of [
    [behind, b(0, 0, 600, 60)],
    [w('shape', 'bg'), b(0, 0, 1280, 8)],
  ] as const)
    assert.deepEqual(
      ids(brand(shape, w('shape', 'mk'))([nr('bg', box), mark]), 'header-edge'),
      [],
    )
})

test('header-edge reads no mark under a floating ancestor, and still reads one in a plain wrapper', () => {
  const root = page(
    w('column', 's1', [text('t1', 'One')]),
    w('column', 's2', [text('t2', 'Two')]),
  )
  const edge = (wrap: Node) => {
    const doc = docOf(root, {
      header: w('row', 'hd', [wrap, text('hl', 'Brand')]),
    })
    return ids(
      run(
        [
          desk([
            nr('s1', b(0, 100, 1280, 200)),
            tx('t1', b(60, 100, 300, 40)),
            nr('s2', b(0, 300, 1280, 200)),
            tx('t2', b(60, 300, 300, 40)),
            nr('hd', b(0, 0, 1280, 60)),
            tx('hl', b(60, 10, 200, 40)),
            nr('wrap', b(0, 0, 22, 22)),
            nr('mk', b(0, 19, 22, 22)),
          ]),
        ],
        root,
        { doc },
      ),
      'header-edge',
    )
  }
  const mark = [w('row', 'lock', [w('shape', 'mk')])]
  assert.deepEqual(
    edge(w('box', 'wrap', mark, { placement: { mode: 'behind' } })),
    [],
  )
  assert.deepEqual(edge(w('box', 'wrap', mark)), ['hd'])
})

test('orphan-heading: a one-word last line as long as the longest line is not an orphan', () => {
  const at = (words: string, last: number, longest: number) =>
    run(
      [
        desk([
          nr('h', b(80, 0, 400, 100), {
            tag: 'h2',
            text: { lines: 2, longest, last, size: 32, weight: 700 },
          }),
        ]),
      ],
      page(heading('h', words)),
    )
  assert.deepEqual(
    ids(at('PASSES & REGISTRATION', 12, 12), 'orphan-heading'),
    [],
  )
  assert.deepEqual(ids(at("KINETIK '26", 3, 7), 'orphan-heading'), ['h'])
})

/** The same page mirrored for a right-to-left reader: x becomes W - right. */
const mirror = (nodes: NodeRaw[], width = 1280): NodeRaw[] =>
  nodes.map(n =>
    n.box ? { ...n, box: { ...n.box, x: width - n.box.x - n.box.w } } : n,
  )

test('rtl twin reports what ltr reports', () => {
  const both = (root: Node, nodes: NodeRaw[], check: string) => [
    ids(run([desk(nodes)], root), check),
    ids(run([desk(mirror(nodes))], root, { dir: 'rtl' }), check),
  ]
  // alignment: start edges 120 and 126 differ by 6, 120 and 123 by 3, whatever the widths
  const align = page(w('column', 'sec', [w('text', 'a'), w('text', 'b')]))
  const at = (x: number) => [
    nr('sec', b(80, 0, 1120, 400)),
    nr('a', b(120, 0, 400, 40)),
    nr('b', b(x, 60, 300, 40)),
  ]
  assert.deepEqual(both(align, at(126), 'alignment'), [['a,b'], ['a,b']])
  assert.deepEqual(both(align, at(123), 'alignment'), [[], []])
  // heading-order: two headings on one row are read from the start side
  const heads = page(heading('a', 'Name', 'h1'), heading('b', 'Bio', 'h3'))
  const row = [
    nr('a', b(80, 0, 400, 40), { tag: 'h1' }),
    nr('b', b(700, 0, 400, 40), { tag: 'h3' }),
  ]
  assert.deepEqual(both(heads, row, 'heading-order'), [['a,b'], ['a,b']])
})

test('a heading with vowel marks is judged on its code points, as the probe counts them', () => {
  // the probe counts a mark with its letter: "الْمُسْتَشْفَى" is 14, "إِلَى الْبَيْتِ" is 15
  const at = (words: string, last: number) =>
    run(
      [
        desk([
          nr('h', b(80, 0, 400, 100), {
            tag: 'h2',
            text: { lines: 3, longest: 36, last, size: 32, weight: 700 },
          }),
        ]),
      ],
      page(heading('h', words)),
      { dir: 'rtl' },
    )
  const head = 'ذَهَبَ الْوَلَدُ إِلَى الْمَدْرَسَةِ الْكَبِيرَةِ فِي الصَّبَاحِ'
  assert.deepEqual(ids(at(head + ' الْمُسْتَشْفَى', 14), 'orphan-heading'), ['h'])
  assert.deepEqual(ids(at(head + ' عَادَ إِلَى الْبَيْتِ', 15), 'orphan-heading'), [])
})

test('fonts findings for two scripts in one node have two keys', () => {
  const root = page(text('a', 'مرحبا שלום'))
  const doc = docOf(root, { fonts: ['up:amiri'] })
  const f = run([], root, { doc, held: heldFont(undefined) }).filter(
    x => x.check === 'fonts',
  )
  assert.equal(f.length, 2)
  assert.equal(new Set(f.map(x => x.key)).size, 2)
})

test('thai body text in a display font without thai is a finding even when labelFont has thai', () => {
  const thai = heldFont(undefined)
  thai.amiri!.files[0]!.range = 'U+0E01-0E5B'
  const held: SiteFonts = {
    ...heldFont(undefined),
    thai: { ...thai.amiri!, family: 'Noto Thai' },
  }
  const root = page(
    text('body', 'สวัสดีชาวโลก'),
    w('button', 'btn', [], {
      props: { label: 'สวัสดี' },
      on: [{ on: 'click', do: { set: 's', to: 'b' } }],
      state: [{ name: 's', values: ['a', 'b'], initial: 'a' }],
    }),
    text('own', 'สวัสดีชาวโลก', { style: { base: { font: 'up:thai' } } }),
    heading('head', 'สวัสดีชาวโลก'),
  )
  const doc = docOf(root, {
    fonts: ['up:amiri', 'up:thai'],
    look: {
      ...LOOK,
      headingFont: 'up:amiri',
      bodyFont: 'up:amiri',
      labelFont: 'up:thai',
    },
  })
  const hit = one(run([], root, { doc, held }), 'fonts')
  // the button (label font) and the node that names thai itself are fine; the body text and the heading are not
  assert.deepEqual([...hit.nodes].sort(), ['body', 'head'])
})

// a held body font with no thai, and a held label font with thai
const thaiLabelDoc = (root: Node, more: Partial<SiteDocument> = {}) =>
  docOf(root, {
    fonts: ['up:amiri', 'up:thai'],
    look: {
      ...LOOK,
      headingFont: 'up:amiri',
      bodyFont: 'up:amiri',
      labelFont: 'up:thai',
    },
    ...more,
  })
const thaiHeld = (): SiteFonts => {
  const thai = heldFont(undefined)
  thai.amiri!.files[0]!.range = 'U+0E01-0E5B'
  return {
    ...heldFont(undefined),
    thai: { ...thai.amiri!, family: 'Noto Thai' },
  }
}

test('fonts finding: labelFont goes to a button drawn as a <button> (one with no link, a state change, a form submit), not to a link-button, which inherits', () => {
  const words = 'สวัสดี'
  const set = [{ on: 'click', do: { set: 's', to: 'b' } }]
  const state = [{ name: 's', values: ['a', 'b'], initial: 'a' }]
  const link = { props: { label: words, link: { url: '/a' } } }
  const root = page(
    w('button', 'linked', [], link),
    w('button', 'plain', [], { props: { label: words } }),
    w('button', 'sets', [], {
      props: { label: words },
      on: set as never,
      state: state as never,
    }),
    w('form', 'fm', [w('button', 'submit', [], { props: { label: words } })]),
    w('form', 'fm2', [w('button', 'sub-link', [], link)]),
  )
  const hit = one(
    run([], root, { doc: thaiLabelDoc(root), held: thaiHeld() }),
    'fonts',
  )
  // a link is an <a> and reads the body font; a button with no link is a <button> and reads the label font
  assert.deepEqual([...hit.nodes].sort(), ['linked', 'sub-link'])
})

test('fonts finding: a site with no styles has the default title and heading text styles, which set the heading font', () => {
  const held = thaiHeld()
  const ids = (look: Partial<SiteDocument['look']>) => {
    const root = page(
      text('t', 'สวัสดี', {
        props: { runs: [{ text: 'สวัสดี' }], textStyle: 'title' },
      }),
    )
    const doc = docOf(root, {
      fonts: ['up:amiri', 'up:thai'],
      look: { ...LOOK, bodyFont: 'up:amiri', ...look },
    })
    assert.equal(doc.styles, undefined)
    return only(run([], root, { doc, held }), 'fonts')
  }
  // the heading font has thai: no finding, though the body font has none
  assert.deepEqual(ids({ headingFont: 'up:thai' }), [])
  // and the other way round it is one
  assert.deepEqual(ids({ headingFont: 'up:amiri' }), [[2, 1280, ['t']]])
})

test('fonts finding: a hover or when font does not set the block, and is not passed to its children', () => {
  const words = 'สวัสดีชาวโลก'
  const state = [{ name: 's', values: ['a', 'b'], initial: 'a' }]
  const root = page(
    text('hover', words, { style: { hover: { font: 'up:thai' } } }),
    text('when', words, {
      state: state as never,
      style: { when: [{ state: 's', is: 'b', decl: { font: 'up:thai' } }] },
    }),
    w('box', 'box', [text('kid', words)], {
      style: { focus: { font: 'up:thai' } },
    }),
    text('base', words, { style: { base: { font: 'up:thai' } } }),
  )
  const hit = one(
    run([], root, { doc: thaiLabelDoc(root), held: thaiHeld() }),
    'fonts',
  )
  // only the base font sets the block: the hover, when and focus fonts cover nothing
  assert.deepEqual([...hit.nodes].sort(), ['hover', 'kid', 'when'])
})

test("fonts finding: a block's own font overrides its text style's, which then covers nothing", () => {
  const words = 'สวัสดี'
  const root = page(
    text('over', words, {
      props: { runs: [{ text: words }], textStyle: 'title' },
      style: { base: { font: 'up:amiri' } },
    }),
    text('kept', words, {
      props: { runs: [{ text: words }], textStyle: 'title' },
    }),
  )
  const doc = docOf(root, {
    fonts: ['up:amiri', 'up:thai'],
    look: { ...LOOK, headingFont: 'up:thai', bodyFont: 'up:amiri' },
  })
  assert.deepEqual(only(run([], root, { doc, held: thaiHeld() }), 'fonts'), [
    [2, 1280, ['over']],
  ])
})

test('fonts finding: each run is read in the font that sets it, a run with none in the block font', () => {
  const doc = (root: Node) =>
    docOf(root, {
      fonts: ['up:amiri', 'up:thai'],
      look: { ...LOOK, headingFont: 'up:thai', bodyFont: 'up:thai' },
    })
  const runs = (r: object[]) =>
    page(text('t', '', { props: { level: 'p', runs: r } as never }))
  // a thai run in the thai body font, a latin run in amiri: nothing to say
  const fine = runs([
    { text: 'สวัสดี' },
    { text: ' Hello', style: { font: 'up:amiri' } },
  ])
  assert.deepEqual(
    only(run([], fine, { doc: doc(fine), held: thaiHeld() }), 'fonts'),
    [],
  )
  // the thai run set in amiri is
  const bad = runs([
    { text: 'Hello ' },
    { text: 'สวัสดี', style: { font: 'up:amiri' } },
  ])
  assert.deepEqual(
    only(run([], bad, { doc: doc(bad), held: thaiHeld() }), 'fonts'),
    [[2, 1280, ['t']]],
  )
})

test('fonts finding: code text with no font of its own is set in the system monospace, which the check leaves alone', () => {
  const greek = 'Ελλάδα'
  const code = (more: Partial<Node> = {}) =>
    text('c', greek, {
      props: { level: 'code', runs: [{ text: greek }] },
      ...more,
    })
  const doc = (root: Node) =>
    docOf(root, {
      fonts: ['up:amiri'],
      look: { ...LOOK, bodyFont: 'up:amiri' },
    })
  const plain = page(code())
  assert.deepEqual(
    only(
      run([], plain, { doc: doc(plain), held: heldFont(undefined) }),
      'fonts',
    ),
    [],
  )
  const own = page(code({ style: { base: { font: 'up:amiri' } } }))
  assert.deepEqual(
    only(run([], own, { doc: doc(own), held: heldFont(undefined) }), 'fonts'),
    [[2, 1280, ['c']]],
  )
})

test('fonts finding: adjacent runs in the same font are read together, so a mark split from its letter still makes it; a font change, a line break or a math run parts them', () => {
  const doc = (root: Node) =>
    docOf(root, {
      fonts: ['up:amiri', 'up:thai'],
      look: { ...LOOK, bodyFont: 'up:amiri' },
    })
  const runs = (r: object[]) =>
    page(text('t', '', { props: { level: 'p', runs: r } as never }))
  const got = (r: object[]) => {
    const root = runs(r)
    return only(run([], root, { doc: doc(root), held: thaiHeld() }), 'fonts')
  }
  // a + combining dot below is ạ (vietnamese) once joined
  assert.deepEqual(got([{ text: 'a' }, { text: '̣' }]), [[2, 1280, ['t']]])
  assert.deepEqual(got([{ text: 'a' }, { br: true }, { text: '̣' }]), [])
  // MathML is drawn between them, so they are not adjacent text
  assert.deepEqual(
    got([{ text: 'a' }, { math: '<math><mi>x</mi></math>' }, { text: '̣' }]),
    [],
  )
  // an empty math run renders an empty span: nothing is drawn between them
  assert.deepEqual(got([{ text: 'a' }, { math: '' }, { text: '̣' }]), [
    [2, 1280, ['t']],
  ])
  assert.deepEqual(
    got([{ text: 'a' }, { text: '̣', style: { font: 'up:thai' } }]),
    [],
  )
})

// Plug-in check exceptions: plug-in `k` has a 36 px button block and a card block; plug-in `j` has a button block too.
const kitBtn: BlockDef = {
  id: 'kit.btn',
  version: 1,
  name: 'Btn',
  category: 'utility',
  looks: [
    {
      id: 'default',
      name: 'Default',
      tree: w('button', 'btn', [], { props: { label: 'Go' } }),
    },
  ],
  settings: [
    {
      key: 'label',
      label: 'Label',
      type: 'text',
      actions: [{ do: 'set', path: '$root.props.label' }],
    },
  ],
}
const kitCard: BlockDef = {
  ...kitBtn,
  id: 'kit.card',
  looks: [
    {
      id: 'default',
      name: 'Default',
      tree: w('column', 'card', [
        text('title', 'Title'),
        text('desc', 'Muted words'),
      ]),
    },
  ],
  settings: [],
}
const jetBtn: BlockDef = { ...kitBtn, id: 'jet.btn' }
const pluginsWith = (allow: PluginAllow[]): Registry => {
  const r = createRegistry()
  const base = {
    version: 1,
    api: [API_VERSION],
    runs: ['build' as const],
    trust: 'declarative' as const,
  }
  r.use({ name: 'k', ...base, blocks: [kitBtn, kitCard], allow })
  r.use({ name: 'j', ...base, blocks: [jetBtn] })
  return r
}
const inserted = (r: Registry, block: string, id: string): Node => {
  const x = insertBlock(r, block, 'default', id)
  assert.ok(x.ok)
  // placing a block in a column gives its root the column's slot, as `insert` and the folder loader do
  return { ...x.root, slot: { grow: 0, align: 'stretch' } }
}
const tap36 = (id: string) =>
  nr(id, b(0, 0, 36, 36), { tag: 'a', tap: { w: 36, h: 36 } })
const phone = (id: string) => layout('phone', 390, [tap36(id)])
const runWith = (
  r: Registry,
  root: Node,
  layouts: LayoutRaw[],
  x: Extra = {},
) => run(layouts, root, { ...x, registry: r, doc: docOf(root) })

test('a tap-target finding on an as-inserted block of a plug-in that allows it is marked allowed', () => {
  const r = pluginsWith([{ rule: 'tap-target' }])
  const root = page(inserted(r, 'kit.btn', 'b1'))
  const f = runWith(r, root, [phone('b1')])
  assert.equal(one(f, 'tap-target').allowedBy, 'k')
  // class and key are those of the same finding without the exception, so baselines still match
  const plain = runWith(pluginsWith([]), root, [phone('b1')])
  assert.equal(one(plain, 'tap-target').allowedBy, undefined)
  assert.equal(one(f, 'tap-target').key, one(plain, 'tap-target').key)
  assert.equal(one(f, 'tap-target').class, 2)
  // only the named rule: another finding on the same node stays a finding
  const wide = runWith(r, root, [
    layout(
      'phone',
      390,
      [nr('b1', b(380, 0, 100, 36))],
      [{ id: 'b1', by: 90 }],
    ),
  ])
  assert.equal(one(wide, 'off-screen').allowedBy, undefined)
})

test('a site that uses no plug-in exception marks nothing', () => {
  const root = page(w('button', 'l1'))
  const f = run([phone('l1')], root)
  assert.ok(f.every(x => !('allowedBy' in x)))
})

test('after a style edit the same finding is not allowed', () => {
  const r = pluginsWith([{ rule: 'tap-target' }])
  const block = inserted(r, 'kit.btn', 'b1')
  block.style = { base: { gap: 3 } }
  const f = runWith(r, page(block), [phone('b1')])
  assert.equal(one(f, 'tap-target').allowedBy, undefined)
})

test('a node added to the block ends the exception', () => {
  const r = pluginsWith([{ rule: 'contrast', block: 'kit.card', part: 'desc' }])
  const block = inserted(r, 'kit.card', 'c1')
  block.children!.push(text('extra', 'More'))
  const f = runWith(r, page(block), [], {
    contrast: [contrastRaw('c1.desc')],
  })
  assert.equal(one(f, 'contrast').allowedBy, undefined)
})

test('a text edit keeps the exception', () => {
  const r = pluginsWith([{ rule: 'tap-target' }])
  const block = inserted(r, 'kit.btn', 'b1')
  block.props!.label = 'Changed'
  const f = runWith(r, page(block), [phone('b1')])
  assert.equal(one(f, 'tap-target').allowedBy, 'k')
})

const contrastRaw = (id: string): ContrastRaw => ({
  id,
  scheme: 'light',
  width: 390,
  ratio: 4.3,
  large: false,
  sampled: false,
})

test('part limits the exception to one node of the block; block limits it to one block', () => {
  const r = pluginsWith([{ rule: 'contrast', block: 'kit.card', part: 'desc' }])
  const root = page(inserted(r, 'kit.card', 'c1'))
  const f = runWith(r, root, [], {
    contrast: [contrastRaw('c1.desc'), contrastRaw('c1.title')],
  })
  const by = Object.fromEntries(
    f.filter(x => x.check === 'contrast').map(x => [x.nodes[0], x.allowedBy]),
  )
  assert.deepEqual(by, { 'c1.desc': 'k', 'c1.title': undefined })
  // the block root itself is not the part
  const rootHit = runWith(r, root, [], { contrast: [contrastRaw('c1')] })
  assert.equal(one(rootHit, 'contrast').allowedBy, undefined)
  // a block entry names one block: kit.btn is not covered by an entry for kit.card
  const other = runWith(
    pluginsWith([{ rule: 'tap-target', block: 'kit.card' }]),
    page(inserted(pluginsWith([]), 'kit.btn', 'b1')),
    [phone('b1')],
  )
  assert.equal(one(other, 'tap-target').allowedBy, undefined)
})

test("another plug-in's blocks and plain nodes are not covered", () => {
  const r = pluginsWith([{ rule: 'tap-target' }])
  const root = page(inserted(r, 'jet.btn', 'b1'), w('button', 'b2'))
  const f = runWith(r, root, [layout('phone', 390, [tap36('b1'), tap36('b2')])])
  assert.deepEqual(
    f.filter(x => x.check === 'tap-target').map(x => [x.nodes[0], x.allowedBy]),
    [
      ['b1', undefined],
      ['b2', undefined],
    ],
  )
})

test('a block whose version is not the registered one is not as inserted, so nothing is allowed', () => {
  const r = pluginsWith([{ rule: 'tap-target' }])
  const block = inserted(r, 'kit.btn', 'b1')
  block.origin!.version = 0
  const f = runWith(r, page(block), [phone('b1')])
  assert.equal(one(f, 'tap-target').allowedBy, undefined)
})

test('a header block with a has layer, as inserted on a site with its own content, is chrome-as-inserted; a changed has is not', () => {
  const r = createRegistry()
  const bar = {
    ...kitCard,
    id: 'kit.bar',
    looks: [
      {
        id: 'default',
        name: 'Default',
        tree: w('row', 'bar', [text('bt', 'Logo')], {
          style: { base: {}, has: [{ child: 'text', decl: { gap: 8 } }] },
        } as Partial<Node>),
      },
    ],
  }
  r.use({
    name: 'k',
    version: 1,
    api: [API_VERSION],
    runs: ['build' as const],
    trust: 'declarative' as const,
    blocks: [bar],
  })
  const header = inserted(r, 'kit.bar', 'hd')
  const fired = (h: Node) =>
    run([], page(sect('s1')), {
      registry: r,
      doc: docOf(page(sect('s1')), { header: h }),
    }).some(f => f.check === 'chrome-as-inserted')
  assert.equal(fired(header), true)
  const changed = {
    ...header,
    style: { ...header.style, has: [{ child: 'text', decl: { gap: 20 } }] },
  } as Node
  assert.equal(fired(changed), false)
})

test('class 1 findings are never marked allowed', () => {
  const r = pluginsWith([{ rule: 'tap-target' }])
  const f = runWith(r, page(inserted(r, 'kit.btn', 'b1')), [], {
    problems: [{ code: 'INVALID_OPERATION', message: 'bad', nodeId: 'b1' }],
  })
  assert.ok(f.some(x => x.class === 1))
  assert.ok(f.every(x => x.class !== 1 || x.allowedBy === undefined))
})

test('every class 1 rule the registry refuses to allow is class 1 here, and no other', () => {
  assert.deepEqual(
    Object.entries(CLASS)
      .filter(([, c]) => c === 1)
      .map(([id]) => id),
    [...CLASS_1_CHECKS],
  )
})

test("an exception covers a finding only when every node it names is the plug-in's own as-inserted block", () => {
  const r = pluginsWith([{ rule: 'overlap' }])
  const L = (a: string, c: string) =>
    layout('desktop', 1280, [
      nr(a, b(80, 0, 600, 300)),
      nr(c, b(400, 100, 600, 300)),
    ])
  // the plug-in's button over the site's own text: the site's node is not covered
  const mixed = runWith(
    r,
    page(inserted(r, 'kit.btn', 'b1'), text('t1', 'Site words')),
    [L('b1', 't1')],
  )
  assert.equal(one(mixed, 'overlap').allowedBy, undefined)
  // the site's node first: nothing is covered either
  const first = runWith(
    r,
    page(text('t1', 'Site words'), inserted(r, 'kit.btn', 'b1')),
    [L('t1', 'b1')],
  )
  assert.equal(one(first, 'overlap').allowedBy, undefined)
  // two blocks of the same plug-in: covered
  const both = runWith(
    r,
    page(inserted(r, 'kit.btn', 'b1'), inserted(r, 'kit.btn', 'b2')),
    [L('b1', 'b2')],
  )
  assert.equal(one(both, 'overlap').allowedBy, 'k')
  // a block of another plug-in is not the allowing plug-in's
  const other = runWith(
    r,
    page(inserted(r, 'kit.btn', 'b1'), inserted(r, 'jet.btn', 'j1')),
    [L('b1', 'j1')],
  )
  assert.equal(one(other, 'overlap').allowedBy, undefined)
})

test('a part entry has to fit every node of a multi-node finding', () => {
  const r = pluginsWith([{ rule: 'overlap', block: 'kit.card', part: 'title' }])
  const L = (a: string, c: string) =>
    layout('desktop', 1280, [
      nr(a, b(80, 0, 600, 300)),
      nr(c, b(400, 100, 600, 300)),
    ])
  const root = page(inserted(r, 'kit.card', 'c1'))
  assert.equal(
    one(runWith(r, root, [L('c1.title', 'c1.desc')]), 'overlap').allowedBy,
    undefined,
  )
})

test('a contrast exception stops at 3:1: a site colour that drops the text lower is a finding', () => {
  const r = pluginsWith([{ rule: 'contrast', block: 'kit.card', part: 'desc' }])
  const root = page(inserted(r, 'kit.card', 'c1'))
  const at = (ratio: number) =>
    one(
      runWith(r, root, [], {
        contrast: [{ ...contrastRaw('c1.desc'), ratio }],
      }),
      'contrast',
    ).allowedBy
  assert.equal(at(4.3), 'k')
  assert.equal(at(3.1), 'k')
  assert.equal(at(2.9), undefined)
  assert.equal(at(1.4), undefined)
})

test('a tap-target exception stops at 24 px on the smaller side', () => {
  const r = pluginsWith([{ rule: 'tap-target' }])
  const root = page(inserted(r, 'kit.btn', 'b1'))
  const at = (w: number, h: number) =>
    one(
      runWith(r, root, [
        layout('phone', 390, [
          nr('b1', b(0, 0, w, h), { tag: 'a', tap: { w, h } }),
        ]),
      ]),
      'tap-target',
    ).allowedBy
  assert.equal(at(36, 36), 'k')
  assert.equal(at(120, 24), 'k')
  assert.equal(at(120, 20), undefined)
  assert.equal(at(20, 20), undefined)
})

test('an observed value that does not read as a number never meets a floor', () => {
  for (const observed of [
    '20x20',
    '20×20',
    '20px x 30px',
    '36 x 36 x 36',
    '4.3:1',
    undefined,
    'Infinity x 24',
    '0x20 x 0x20',
    '1e2 x 1e2',
    ['24 x 24'],
  ])
    assert.equal(
      meetsFloor({
        check:
          observed === '4.3:1' || observed === undefined
            ? 'contrast'
            : 'tap-target',
        observed,
      } as never),
      false,
      String(observed),
    )
  assert.equal(
    meetsFloor({ check: 'tap-target', observed: '36 x 36' } as never),
    true,
  )
  assert.equal(meetsFloor({ check: 'contrast', observed: 3.1 } as never), true)
  for (const observed of [
    Infinity,
    -Infinity,
    'Infinity',
    '0x10',
    '1e3',
    ' 4 ',
    '',
    null,
    true,
    false,
    [4],
    { valueOf: () => 5 },
    NaN,
  ])
    assert.equal(
      meetsFloor({ check: 'contrast', observed } as never),
      false,
      String(observed),
    )
  for (const observed of [
    '',
    null,
    true,
    false,
    'Infinity x Infinity',
    `${'9'.repeat(310)} x ${'9'.repeat(310)}`,
    `${'9'.repeat(310)} x 24`,
    '23.9 x 30',
    { toString: () => '36 x 36' },
  ])
    assert.equal(
      meetsFloor({ check: 'tap-target', observed } as never),
      false,
      String(observed),
    )
  assert.equal(
    meetsFloor({ check: 'tap-target', observed: '24.5 x 24' } as never),
    true,
  )
  assert.equal(meetsFloor({ check: 'overlap', observed: 'x' } as never), true)
})

test("a tap-target allow's floor lowers the side it covers, for that entry only", () => {
  const sizeAt = (allow: PluginAllow[], w: number, h: number) => {
    const r = pluginsWith(allow)
    return one(
      runWith(r, page(inserted(r, 'kit.btn', 'b1')), [
        layout('phone', 390, [
          nr('b1', b(0, 0, w, h), { tag: 'a', tap: { w, h } }),
        ]),
      ]),
      'tap-target',
    ).allowedBy
  }
  const at20 = [{ rule: 'tap-target', floor: 20 } as const]
  assert.equal(sizeAt(at20, 38, 22), 'k')
  assert.equal(sizeAt(at20, 358, 20), 'k')
  assert.equal(sizeAt(at20, 38, 19), undefined)
  assert.equal(sizeAt(at20, 16, 16), undefined)
  assert.equal(sizeAt([{ rule: 'tap-target', floor: 16 }], 16, 16), 'k')
  assert.equal(sizeAt([{ rule: 'tap-target', floor: 16 }], 15, 40), undefined)
  // no floor is the 24 px of before; a floor of 24 says the same
  assert.equal(sizeAt([{ rule: 'tap-target' }], 38, 22), undefined)
  assert.equal(sizeAt([{ rule: 'tap-target', floor: 24 }], 38, 22), undefined)
  assert.equal(sizeAt([{ rule: 'tap-target', floor: 24 }], 38, 24), 'k')
  // the entry that names the block and part carries its own floor; another entry's floor does not leak
  assert.equal(
    sizeAt(
      [
        { rule: 'tap-target', block: 'kit.card', floor: 16 },
        { rule: 'tap-target', block: 'kit.btn' },
      ],
      38,
      22,
    ),
    undefined,
  )
  assert.equal(
    sizeAt(
      [
        { rule: 'tap-target', block: 'kit.btn' },
        { rule: 'tap-target', floor: 20 },
      ],
      38,
      22,
    ),
    'k',
  )
})

test("a floor on one part covers that part and not the block's others", () => {
  const r = pluginsWith([
    { rule: 'tap-target', block: 'kit.card', part: 'title', floor: 20 },
  ])
  const root = page(inserted(r, 'kit.card', 'c1'))
  const small = (id: string) =>
    nr(id, b(0, 0, 38, 22), { tag: 'a', tap: { w: 38, h: 22 } })
  const f = runWith(r, root, [
    layout('phone', 390, [small('c1.title'), small('c1.desc')]),
  ])
  assert.deepEqual(
    f.filter(x => x.check === 'tap-target').map(x => [x.nodes[0], x.allowedBy]),
    [
      ['c1.title', 'k'],
      ['c1.desc', undefined],
    ],
  )
})

test('contrast exception with part "$root" covers the block root itself (and not its children)', () => {
  const r = pluginsWith([
    { rule: 'contrast', block: 'kit.btn', part: '$root' },
    { rule: 'contrast', block: 'kit.card', part: '$root' },
  ])
  const btn = inserted(r, 'kit.btn', 'b1')
  const card = inserted(r, 'kit.card', 'c1')
  const root = page(btn, card)
  const f = runWith(r, root, [], {
    contrast: [
      contrastRaw('b1'),
      { ...contrastRaw('b1'), ratio: 2.5 },
      contrastRaw('c1'),
      contrastRaw('c1.desc'),
    ],
  })
  const hits = f.filter(x => x.check === 'contrast')
  assert.deepEqual(
    hits.map(x => [x.nodes[0], x.observed, x.allowedBy]),
    [
      ['b1', 4.3, 'k'],
      ['b1', 2.5, undefined],
      ['c1', 4.3, 'k'],
      ['c1.desc', 4.3, undefined],
    ],
  )
})

test('desktop heading-order ignores phone-only headings hidden on desktop', () => {
  const phoneOnlyHide: Node = {
    ...heading('ph1', 'Mobile only', 'h3'),
    hide: { desktop: true },
  }
  const phoneOnlyStyle: Node = {
    ...heading('ph2', 'Mobile styled', 'h3'),
    style: { base: { hidden: true }, phone: { hidden: false } },
  }
  const untouchedSample: Node = {
    ...heading('sm1', 'Sample heading', 'h3'),
    props: { level: 'h3', sample: true, runs: [{ text: 'Sample heading' }] },
  }
  const root = page(
    heading('a', 'Title', 'h1'),
    phoneOnlyHide,
    phoneOnlyStyle,
    untouchedSample,
    heading('b', 'Section', 'h2'),
  )
  const f = run(
    [
      layout('desktop', 1280, [
        nr('a', b(80, 0, 400, 40), { tag: 'h1' }),
        nr('b', b(80, 100, 400, 40), { tag: 'h2' }),
      ]),
    ],
    root,
  )
  assert.deepEqual(only(f, 'heading-order'), [])
  // A sample heading that carries a run binding is drawn on live pages and still checked
  const boundSample: Node = {
    ...heading('sm2', 'Bound heading', 'h3'),
    props: {
      level: 'h3',
      sample: true,
      runs: [{ text: '', bind: { from: 'site', field: 'name' } }],
    },
  }
  const boundRoot = page(heading('a', 'Title', 'h1'), boundSample)
  const g = run(
    [layout('desktop', 1280, [nr('a', b(80, 0, 400, 40), { tag: 'h1' })])],
    boundRoot,
  )
  assert.deepEqual(only(g, 'heading-order'), [[3, 1280, ['a', 'sm2']]])
})

test('runChecks does not throw on malformed doc.styles even when a plug-in ships styles and the site uses a held font', () => {
  const r = createRegistry()
  r.use({
    name: 'kit',
    version: 1,
    api: [API_VERSION],
    runs: ['build'],
    trust: 'declarative',
    styles: {
      namespace: 'kit',
      colors: [{ id: 'kit-accent', name: 'Accent', value: '#2244aa' }],
      shadows: [{ id: 'kit-sm', name: 'Small', value: 'soft' }],
    },
  })
  const compRoot = w('box', 'cr', [heading('t', 'Hi', 'h2')])
  const root = page(
    w('instance', 'inst', [], {
      component: 'c1',
      overrides: { t: { style: { base: { color: { style: 'kit-accent' } } } } },
    }),
  )
  for (const badStyles of [
    { colors: [null], text: [null], shadows: [null], space: null },
    { colors: 'not-array', text: 'bad', shadows: 5 },
    'invalid',
  ]) {
    const doc = {
      ...docOf(root),
      fonts: ['cat:inter'],
      components: [
        { id: 'c1', name: 'Card', root: compRoot, props: [], variants: [] },
      ],
      styles: badStyles,
    } as unknown as SiteDocument
    assert.doesNotThrow(() =>
      run([layout('desktop', 1280, [])], root, { doc, registry: r }),
    )
  }
  // Valid doc.styles referencing a plug-in colour is kept during runChecks/docDesign/unrollEnv
  const validWithPluginRef = {
    ...docOf(root),
    fonts: ['cat:inter'],
    components: [
      { id: 'c1', name: 'Card', root: compRoot, props: [], variants: [] },
    ],
    styles: {
      colors: [],
      text: [
        {
          id: 'accent',
          name: 'Accent',
          decl: { color: { style: 'kit-accent' } },
        },
      ],
      space: { xs: 4, s: 8, m: 12, l: 20, xl: 32, '2xl': 48 },
      shadows: [
        {
          id: 'ring',
          name: 'Ring',
          value: {
            x: 0,
            y: 1,
            blur: 2,
            spread: 0,
            color: { style: 'kit-accent' },
          },
        },
      ],
    },
  } as unknown as SiteDocument
  assert.doesNotThrow(() =>
    run([layout('desktop', 1280, [])], root, {
      doc: validWithPluginRef,
      registry: r,
    }),
  )
})

// ---- beta.11: what is laid out on purpose is no fault, and a real fault of the same kind still is
const lines = (
  id: string,
  box: Box,
  rects: [number, number, number, number][],
  more: Partial<NodeRaw> = {},
) =>
  nr(id, box, {
    tag: 'p',
    text: {
      lines: rects.length,
      longest: 40,
      last: 20,
      rects,
      size: 16,
      weight: 400,
    },
    ...more,
  })

test('overlap: a float, a wrapped picture and text columns are judged by the lines drawn, not by their boxes', () => {
  // the picture at the right, 240 wide; the paragraph's box spans it and its lines stop before it
  const beside: [number, number, number, number][] = [
    [80, 0, 340, 20],
    [80, 24, 340, 20],
  ]
  const under: [number, number, number, number][] = [[80, 0, 600, 20]]
  const at = (img: Partial<Node>, rects: typeof beside) =>
    only(
      run(
        [
          desk([
            nr('i', b(440, 0, 240, 240)),
            lines('t', b(80, 0, 600, 400), rects),
          ]),
        ],
        page(w('box', 'c', [w('shape', 'i', undefined, img), text('t', 'x')])),
      ),
      'overlap',
    )
  const wrap: Partial<Node> = { placement: { mode: 'wrap-end' } }
  const float = { style: { base: { float: 'end' } } } as Partial<Node>
  assert.deepEqual(at(wrap, beside), [])
  assert.deepEqual(at(float, beside), [])
  // still found: a line that runs under the picture, and a picture that does not float at all
  assert.deepEqual(at(wrap, under), [[2, 1280, ['i', 't']]])
  assert.deepEqual(at(float, under), [[2, 1280, ['i', 't']]])
  assert.deepEqual(at({}, beside), [[2, 1280, ['i', 't']]])

  // a drop cap of tight leading: its letter's box is taller than the block the lines go round
  const cap = (y: number) =>
    only(
      run(
        [
          desk([
            lines('d', b(80, 0, 70, 100), [[80, -20, 70, 150]]),
            lines('t', b(80, 0, 600, 200), [
              [150, 0, 500, 20],
              [80, y, 570, 20],
            ]),
          ]),
        ],
        page(
          w('box', 'c', [
            text('d', 'T', { style: { base: { float: 'start' } } }),
            text('t', 'x'),
          ]),
        ),
      ),
      'overlap',
    )
  assert.deepEqual(cap(102), [])
  assert.deepEqual(cap(80), [[2, 1280, ['d', 't']]])

  const columns = (second: [number, number, number, number]) =>
    only(
      run(
        [
          desk([
            lines('a', b(80, 0, 620, 200), [
              [80, 0, 300, 20],
              [400, 0, 300, 20],
            ]),
            lines('z', b(400, 0, 300, 200), [second]),
          ]),
        ],
        page(
          w('box', 'c', [text('a', 'x'), text('z', 'y')], {
            style: { base: { textColumns: 2 } },
          } as Partial<Node>),
        ),
      ),
      'overlap',
    )
  assert.deepEqual(columns([400, 24, 300, 20]), [])
  assert.deepEqual(columns([400, 5, 300, 20]), [[2, 1280, ['a', 'z']]])
})

test('overlap: a block with position absolute is over its siblings on purpose, unless its words land on theirs or it hides them', () => {
  const at = (
    badge: [number, number, number, number],
    covered: { id: string; by: string; width: number }[] = [],
  ) =>
    only(
      run(
        [
          desk([
            lines('t', b(80, 0, 400, 100), [[80, 60, 300, 20]]),
            nr('bd', b(80, 0, 90, 90), { bg: '#ffd100' }),
            lines('bt', b(80, badge[1], 90, 20), [badge]),
          ]),
        ],
        page(
          w('box', 'c', [
            text('t', 'x'),
            w('box', 'bd', [text('bt', 'New')], {
              style: { base: { position: 'absolute' } },
            }),
          ]),
        ),
        { covered },
      ),
      'overlap',
    )
  assert.deepEqual(at([84, 4, 40, 20]), [])
  assert.deepEqual(at([84, 62, 40, 20]), [[2, 1280, ['t', 'bd']]])
  // its fill is painted over them, as the browser says at that width; what it is painted under is no matter
  const hit = { id: 't', by: 'bd', width: 1280 }
  assert.deepEqual(at([84, 4, 40, 20], [hit]), [[2, 1280, ['t', 'bd']]])
  assert.deepEqual(at([84, 4, 40, 20], [{ ...hit, width: 390 }]), [])
  assert.deepEqual(at([84, 4, 40, 20], [{ ...hit, id: 'z' }]), [])
})

test('a site with one colour scheme has no raw-colour finding; one with a scheme button has', () => {
  const shape = shapeNode('s', { ...rect, fill: '#7c3f33' })
  const at = (dark: 'light' | 'dark' | 'auto', kids: Node[] = []) => {
    const r = page(shape, ...kids)
    return ids(
      run([], r, { doc: docOf(r, { look: { ...LOOK, dark } }) }),
      'raw-colour',
    )
  }
  assert.deepEqual(at('light'), [])
  assert.deepEqual(at('dark'), [])
  assert.deepEqual(at('auto'), ['s'])
  assert.deepEqual(
    at('light', [
      w('button', 'sw', undefined, {
        on: [{ on: 'click', do: { scheme: 'toggle' } }],
      }),
    ]),
    ['s'],
  )
})

test('geometry findings carry the scheme that was measured', () => {
  const f = runChecks({
    revision: 1,
    page: 'home',
    dir: 'ltr',
    layouts: [layout('phone', 390, [], [], 512)],
    contrast: [],
    theme: 'dark',
    doc: docOf(page()),
    registry: sampleRegistry(),
    loaded: { fonts: true, assets: true },
  })
  assert.deepEqual(
    f.map(x => x.theme),
    f.map(() => 'dark'),
  )
  assert.ok(f.length)
})

test('orphan-heading: a last word of half the longest line or more is a line; two or three balanced words have no better break', () => {
  const at = (said: string, last: number, longest: number, balance = false) =>
    ids(
      run(
        [
          desk([
            nr('h', b(80, 0, 400, 100), {
              tag: 'h1',
              text: { lines: 2, longest, last, size: 32, weight: 700 },
            }),
          ]),
        ],
        page(
          text('h', said, {
            props: { level: 'h1', runs: [{ text: said }] },
            ...(balance ? { style: { base: { balance: true } } } : {}),
          }),
        ),
      ),
      'orphan-heading',
    )
  assert.deepEqual(at('Pavement tables', 6, 8), [])
  assert.deepEqual(at('Working with conflicts', 9, 12), [])
  assert.deepEqual(at('Internationalisation now', 3, 20), ['h'])
  assert.deepEqual(at('Internationalisation now', 3, 20, true), [])
  assert.deepEqual(at('A long heading that ends on it', 2, 27, true), ['h'])
})

test('header-edge: a picture that bleeds, a painted mark and a card are read as the eye reads them; a header off every edge is still found', () => {
  const at = (
    head: NodeRaw[],
    sec: (n: number) => NodeRaw[],
    header: Node,
    kids: (n: number) => Node[],
  ) => {
    const root = page(w('column', 's1', kids(1)), w('column', 's2', kids(2)))
    return ids(
      run(
        [
          desk([
            nr('s1', b(0, 100, 1280, 200)),
            nr('s2', b(0, 300, 1280, 200)),
            ...sec(1),
            ...sec(2),
            ...head,
          ]),
        ],
        root,
        { doc: docOf(root, { header }) },
      ),
      'header-edge',
    )
  }
  const plainSec = (n: number) => [tx(`t${n}`, b(56, n * 200 - 80, 300, 40))]
  const plainKids = (n: number) => [text(`t${n}`, 'Words')]
  const img = (id: string) => ({ ...node(id, 'box'), kind: 'image' }) as Node
  // a window-wide picture above the words
  const band = w('column', 'hd', [img('pic'), text('hl', 'Shop')])
  const words = (x: number) => [
    nr('hd', b(0, 0, 1280, 90)),
    nr('pic', b(0, 0, 1280, 40)),
    tx('hl', b(x, 50, 300, 20)),
  ]
  assert.deepEqual(at(words(56), plainSec, band, plainKids), [])
  assert.deepEqual(at(words(16), plainSec, band, plainKids), ['hd'])
  // a painted mark before the name
  const marked = w('row', 'hd', [w('box', 'mk'), text('hl', 'Shop')])
  const mark = (x: number) => [
    nr('hd', b(0, 0, 1280, 60)),
    nr('mk', b(x, 10, 32, 32), { bg: '#c4451f' }),
    tx('hl', b(x + 42, 10, 100, 32)),
  ]
  assert.deepEqual(at(mark(56), plainSec, marked, plainKids), [])
  assert.deepEqual(at(mark(20), plainSec, marked, plainKids), ['hd'])
  // sections that hold cards: the card stands on the edge, not its words
  const cards = (n: number) => [
    nr(`c${n}`, b(60, n * 200 - 90, 400, 120), { bg: '#ffffff' }),
    tx(`t${n}`, b(88, n * 200 - 80, 300, 40)),
  ]
  const cardKids = (n: number) => [
    w('column', `c${n}`, [text(`t${n}`, 'Words')]),
  ]
  const named = w('row', 'hd', [text('hl', 'Shop')])
  const name = (x: number) => [
    nr('hd', b(0, 0, 1280, 60)),
    tx('hl', b(x, 10, 100, 32)),
  ]
  assert.deepEqual(at(name(60), cards, named, cardKids), [])
  assert.deepEqual(at(name(20), cards, named, cardKids), ['hd'])
})

test('hero-bare: a form is not a hero, and a drawing behind the words is a visual', () => {
  const at = (extra: Node[], raw: NodeRaw[] = []) =>
    ids(
      run(
        [
          desk([
            nr('s1', b(0, 0, 1280, 600), { bg: '#fafafa' }),
            tx('h', b(80, 100, 400, 80), { tag: 'h1' }),
            nr('s2', b(0, 600, 1280, 100)),
            ...raw,
          ]),
        ],
        page(
          w('column', 's1', [heading('h', 'Sign in', 'h1'), ...extra]),
          w('column', 's2'),
        ),
      ),
      'hero-bare',
    )
  assert.deepEqual(at([]), ['s1'])
  assert.deepEqual(at([w('form', 'f')], [nr('f', b(80, 200, 400, 200))]), [])
  const scene = (marks: unknown[]) =>
    w('shape', 'sc', undefined, {
      props: { geometry: { type: 'rect' }, marks },
      placement: { mode: 'behind' },
    } as Partial<Node>)
  const full = [nr('sc', b(0, 0, 1280, 600))]
  assert.deepEqual(at([scene([{ circle: [1, 1, 1] }])], full), [])
  assert.deepEqual(at([scene([])], full), ['s1'])
})

test('bleed-gutter: words only, a band that reaches the window, a gutter the header does not share, and no marquee', () => {
  const img = (id: string) => ({ ...node(id, 'box'), kind: 'image' }) as Node
  const at = (
    kids: Node[],
    raw: NodeRaw[],
    sec: Partial<NodeRaw> = {},
    headAt?: number,
  ) => {
    const root = page(w('column', 's1', kids))
    return ids(
      run(
        [
          desk([
            nr('s1', b(0, 100, 1280, 300), { bg: '#eeeeee', ...sec }),
            ...raw,
            ...(headAt === undefined
              ? []
              : [
                  nr('hd', b(0, 0, 1280, 60)),
                  tx('hl', b(headAt, 10, 1280 - 2 * headAt, 32)),
                ]),
          ]),
        ],
        root,
        {
          doc: docOf(
            root,
            headAt === undefined
              ? {}
              : { header: w('row', 'hd', [text('hl', 'Shop')]) },
          ),
        },
      ),
      'bleed-gutter',
    )
  }
  const pic = nr('pic', b(0, 100, 640, 300))
  // a picture that bleeds beside words 80 px in, and beside words at the edge
  assert.deepEqual(
    at([img('pic'), text('t', 'x')], [pic, tx('t', b(720, 120, 480, 40))]),
    [],
  )
  assert.deepEqual(
    at([img('pic'), text('t', 'x')], [pic, tx('t', b(660, 120, 610, 40))]),
    ['s1'],
  )
  // a wide block that stands inside the page margin is no band
  assert.deepEqual(
    at([text('t', 'x')], [tx('t', b(44, 120, 400, 40))], {
      box: b(40, 100, 1200, 300),
      bg: null,
      clip: true,
    }),
    [],
  )
  // the header keeps the same 40 px; at 16 px it is too near all the same
  const words = (x: number) => [tx('t', b(x, 120, 400, 40))]
  assert.deepEqual(at([text('t', 'x')], words(40), {}, 40), [])
  assert.deepEqual(at([text('t', 'x')], words(40), {}, 80), ['s1'])
  assert.deepEqual(at([text('t', 'x')], words(55.7)), [])
  assert.deepEqual(at([text('t', 'x')], words(55.4)), ['s1'])
  assert.deepEqual(at([text('t', 'x')], words(16), {}, 16), ['s1'])
  // a run of words the band clips is meant to pass the edge; the words beside it are still read
  const still = w('row', 'rn', [text('m1', 'x'), text('m2', 'y')])
  const run2 = {
    ...still,
    motion: {
      trigger: 'load',
      repeat: 'loop',
      steps: [
        {
          target: 'self',
          from: { xPercent: 0 },
          to: { xPercent: -50 },
          durationMs: 9000,
        },
      ],
    },
  } as Node
  const ran = [
    nr('rn', b(0, 120, 2900, 40)),
    tx('m1', b(0, 120, 1400, 40)),
    tx('m2', b(1450, 120, 1400, 40)),
  ]
  const clip = { clip: true }
  assert.deepEqual(at([run2], ran, clip), [])
  // with nothing to move or scroll it, what the band cuts is never seen
  assert.deepEqual(at([still], ran, clip), ['s1'])
  assert.deepEqual(at([still], ran, { scroll: true }), [])
  assert.deepEqual(at([run2, text('t', 'x')], [...ran, ...words(20)], clip), [
    's1',
  ])
})

test('pinned-clip: a pinned row that motion alone can show whole is said, and a scrolling one is not', () => {
  const row = w('row', 'track', [text('r1', 'x'), text('r2', 'y')])
  const at = (
    motion: Record<string, unknown>,
    more: Partial<NodeRaw> = { clip: true },
  ) =>
    run(
      [
        desk([
          nr('run', b(0, 0, 1280, 800)),
          nr('win', b(0, 0, 1280, 800), more),
          nr('track', b(0, 0, 2560, 800)),
          tx('r1', b(0, 0, 1280, 40)),
          tx('r2', b(1280, 0, 1280, 40)),
        ]),
      ],
      page({ ...w('box', 'run', [w('box', 'win', [row])]), motion } as Node),
    ).filter(f => f.check === 'pinned-clip')
  const slide = (from: object, to: object) => ({
    trigger: 'scroll',
    pinPx: 900,
    steps: [{ target: { id: 'track' }, from, to, durationMs: 9 }],
  })
  const sideways = slide({ xPercent: 0 }, { xPercent: -50 })
  const [hit, ...rest] = at(sideways)
  assert.deepEqual([hit?.nodes, rest.length, hit?.advice], [['win'], 0, true])
  assert.match(hit!.message, /^Without motion, what .* its overflow is clip\.$/)
  assert.match(hit!.fix!, /scroll-x/)
  assert.deepEqual(at(sideways, { clip: true, scroll: true }), [])
  assert.deepEqual(at(slide({ opacity: 0 }, { opacity: 1 })), [])
  assert.deepEqual(at({ ...sideways, pinPx: undefined }), [])
})

test('all-stacked: a sticky block beside an article is beside it', () => {
  const at = (x: number) =>
    ids(
      run(
        [
          desk([
            nr('s1', b(0, 0, 1280, 200), { bg: '#fafafa' }),
            nr('s2', b(0, 200, 1280, 600), { bg: '#fafafa' }),
            nr('f', b(80, 200, 300, 200), { fixedOrSticky: true }),
            tx('t', b(x, x === 80 ? 420 : 200, 600, 60)),
          ]),
        ],
        page(
          w('column', 's1'),
          w('row', 's2', [
            w('column', 'f', [], {
              style: { base: { position: 'sticky' } },
            } as Partial<Node>),
            text('t', 'x'),
          ]),
        ),
      ),
      'all-stacked',
    )
  assert.deepEqual(at(480), [])
  assert.deepEqual(at(80), ['root'])
})

test('chart-label: the charts of a page with no label are one line of advice, which leaves out one that accepts it', () => {
  const chart = (id: string, more: Partial<Node> = {}) => ({
    ...shapeNode(id, {
      geometry: { type: 'chart', chart: 'spark', series: [{ values: [1] }] },
      ...more.props,
    } as never),
    ...(more.accept && { accept: more.accept }),
    ...(more.bind && { bind: more.bind }),
  })
  const at = (...charts: Node[]) =>
    run([layout('phone', 390, [])], page(...charts)).filter(
      f => f.check === 'chart-label',
    )
  const accept = { 'chart-label': 'The text beside it says it.' }
  const [one, ...none] = at(chart('a'), chart('b', { props: { label: ' ' } }))
  assert.deepEqual(none, [])
  assert.deepEqual(one!.nodes, ['a', 'b'])
  assert.equal(one!.advice, true)
  assert.equal(failsCheck(one!), false)
  assert.match(one!.message, /"a".*"b".*are charts with no label.*"accept"/)
  // one that accepts it is not named beside one that does not
  assert.deepEqual(
    at(chart('a', { accept }), chart('b')).map(f => [f.nodes, f.accepted]),
    [[['b'], undefined]],
  )
  assert.deepEqual(
    at(chart('a', { accept })).map(f => f.accepted),
    ['The text beside it says it.'],
  )
  assert.deepEqual(
    at(
      chart('a', { props: { label: 'Sales rose' } }),
      shapeNode('s', { ...rect, fill: 'brand' }),
    ),
    [],
  )
  // in a group the chart's own label counts, and the group's does not say what the chart shows
  const group = (label: string | undefined, c: Node) => ({
    ...shapeNode('g', { label, geometry: { type: 'group' } } as never),
    children: [c],
  })
  assert.deepEqual(
    at(group(undefined, chart('a', { props: { label: 'Up' } }))),
    [],
  )
  const [inside] = at(group('Group', chart('a')))
  assert.deepEqual(inside!.nodes, ['a'])
  assert.match(inside!.message, /does not say what it shows/)
})

test('chart-language: a chart that writes numbers in a language Culm does not know is one line of advice', () => {
  const chart = (id: string, more: object) =>
    shapeNode(id, {
      geometry: {
        type: 'chart',
        chart: 'bar',
        series: [{ values: [1] }],
        ...more,
      },
    } as never)
  const at = (lang: string, ...charts: Node[]) => {
    const r = page(...charts)
    return run([layout('phone', 390, [])], r, {
      doc: docOf(r, { languages: [{ code: lang }] }),
    }).filter(f => f.check === 'chart-language')
  }
  const [one, ...none] = at('wo', chart('a', {}))
  assert.deepEqual(none, [])
  assert.equal(one!.advice, true)
  assert.match(one!.message, /as English does .*"wo", the language of the page/)
  assert.ok(one!.fix)
  assert.deepEqual(
    at('wo', chart('a', {}), chart('b', { chart: 'donut', labels: ['x'] })).map(
      f => f.nodes,
    ),
    [['a', 'b']],
  )
  const accept = { 'chart-language': 'English numbers are usual there.' }
  assert.deepEqual(
    at('wo', { ...chart('a', {}), accept }, chart('b', {})).map(f => [
      f.nodes,
      f.accepted,
    ]),
    [[['b'], undefined]],
  )
  assert.deepEqual(
    at('wo', { ...chart('a', {}), accept }).map(f => f.accepted),
    ['English numbers are usual there.'],
  )
  // none of these writes a number
  assert.deepEqual(
    at(
      'wo',
      chart('a', { grid: false }),
      chart('b', { chart: 'spark' }),
      chart('c', { chart: 'donut' }),
    ),
    [],
  )
  assert.deepEqual(at('ja', chart('a', {})), [])
})

test("small-label, cut-label and cut-layer: a drawing's label under 9 px, one its view cuts, and a layer's words a block clips", () => {
  const at = (more: Partial<NodeRaw>, doc: Partial<SiteDocument> = {}) => {
    const r = page(shapeNode('s', { ...rect, fill: 'brand' }))
    return run([layout('phone', 390, [nr('s', b(0, 0, 328, 140), more)])], r, {
      doc: docOf(r, doc),
    }).filter(f => /^(small|cut)-/.test(f.check))
  }
  assert.deepEqual(at({ smallLabel: { size: 9, said: 'Mon' } }), [])
  const small = at({ smallLabel: { size: 5.6, said: 'Mon' } })
  assert.deepEqual(only(small, 'small-label'), [[2, 390, ['s']]])
  assert.match(small[0]!.message, /"Mon" at 5\.6 px on phone/)
  assert.ok(small[0]!.fix)
  // a site whose own text range starts lower keeps its own floor
  assert.deepEqual(
    at(
      { smallLabel: { size: 8, said: 'Mon' } },
      {
        styles: { ...defaultSiteStyles(LOOK), textRange: { min: 8, max: 96 } },
      },
    ),
    [],
  )
  assert.deepEqual(
    only(at({ cutLabel: { by: 40, said: 'start' } }), 'cut-label'),
    [[2, 390, ['s']]],
  )
  assert.deepEqual(only(at({ cut: 12 }), 'cut-layer'), [[2, 390, ['s']]])
  const [layer] = at({ cut: 12 })
  const [label] = at({ cutLabel: { by: 4, said: 'x' } })
  assert.ok(layer!.fix && label!.fix)
  // a small label and a cut layer may be meant; a cut label is not
  assert.deepEqual([small[0]!, layer!, label!].map(failsCheck), [
    false,
    false,
    true,
  ])
})

test('advice is class 2 with a fix and does not fail; a defect does', () => {
  const r = page(sect('s1'), sect('s2'))
  const f = designOf(r)
  assert.equal(one(f, 'no-accent').advice, true)
  assert.equal(failsCheck(one(f, 'no-accent')), false)
  const o = run([layout('phone', 390, [], [], 512)], page())
  assert.equal(one(o, 'h-scroll').advice, undefined)
  assert.equal(failsCheck(one(o, 'h-scroll')), true)
  for (const c of ADVICE_CHECKS) assert.equal(CLASS[c], 2, c)
})

test('accept: a node keeps a finding with its reason; a pair needs one of the two, a list of blocks each of them, and the finding is still there', () => {
  const why = { accept: { overlap: 'The stamp sits on the card.' } }
  const pair = (more: Partial<Node>, other: Partial<Node> = {}) =>
    one(
      run(
        [desk([nr('a', b(0, 0, 100, 100)), nr('z', b(50, 50, 100, 100))])],
        page(w('box', 'a', [], other), w('box', 'z', [], more)),
      ),
      'overlap',
    )
  assert.equal(pair({}).accepted, undefined)
  assert.equal(pair(why).accepted, 'The stamp sits on the card.')
  assert.equal(failsCheck(pair(why)), false)
  assert.equal(pair({}, why).accepted, 'The stamp sits on the card.')
  // another name accepts nothing here
  assert.equal(pair({ accept: { overflow: 'no' } }).accepted, undefined)
  assert.equal(pair(why).key, pair({}).key)

  // one line per script names every block in it: a reason on one does not speak for the other
  const thai = (more: Partial<Node>, other: Partial<Node>) => {
    const r = page(text('t1', 'สวัสดี', more), text('t2', 'สวัสดี', other))
    return run([], r, {
      doc: docOf(r, { fonts: ['up:amiri'] }),
      held: heldFont(undefined),
    }).filter(f => f.check === 'fonts')
  }
  const ok = { accept: { fonts: 'The browser has a Thai font.' } }
  assert.equal(thai(ok, ok)[0]!.accepted, ok.accept.fonts)
  assert.equal(thai(ok, {})[0]!.accepted, undefined)
})

test('accept on a part inside a component holds for every use of it', () => {
  const root = page(
    ...['u1', 'u2'].map(
      id => ({ ...node(id, 'instance'), component: 'card' }) as Node,
    ),
  )
  const doc = docOf(root, {
    components: [
      {
        id: 'card',
        name: 'Card',
        props: [],
        variants: [],
        root: w('column', 'c', [
          w('box', 'wide', [], { accept: { overflow: 'It hangs out.' } }),
        ]),
      },
    ],
  })
  const at = ['u1', 'u2'].flatMap((id, i) => [
    nr(id, b(0, i * 200, 300, 100)),
    nr(`${id}.wide`, b(0, i * 200, 400, 50)),
  ])
  const f = run([desk(at)], root, { doc }).filter(x => x.check === 'overflow')
  assert.deepEqual(
    f.map(x => [x.nodes[0], x.accepted]),
    [
      ['u1.wide', 'It hangs out.'],
      ['u2.wide', 'It hangs out.'],
    ],
  )
})

test('accept never covers text under 3:1, a target under 24 px or a page that does not build', () => {
  const at = (ratio: number, tap: number) => {
    const accept = {
      contrast: 'Faint on purpose.',
      'tap-target': 'Small.',
      // the validator refuses these two; the check does not trust it
      invalid: 'No.',
      'unnamed-link': 'No.',
    }
    const r = page(w('button', 'z', [], { accept }))
    return run(
      [
        layout('phone', 390, [
          nr('z', b(0, 0, tap, tap), { tap: { w: tap, h: tap } }),
        ]),
      ],
      r,
      {
        contrast: [
          {
            id: 'z',
            scheme: 'light',
            width: 390,
            ratio,
            large: false,
            sampled: false,
          },
        ],
        problems: [{ code: 'INVALID_NODE', message: 'm', nodeId: 'z' }],
      },
    )
  }
  const mild = at(3.4, 30)
  assert.equal(one(mild, 'contrast').accepted, 'Faint on purpose.')
  assert.equal(one(mild, 'tap-target').accepted, 'Small.')
  const bad = at(2.9, 20)
  assert.ok(failsCheck(one(bad, 'contrast')))
  assert.ok(failsCheck(one(bad, 'tap-target')))
  assert.ok(failsCheck(one(bad, 'invalid')))
  // an icon alone, with no name for a screen reader
  const bare = page(
    w('button', 'z', [], {
      props: { icon: 'star', iconOnly: true, link: { url: '/x' } },
      accept: { 'unnamed-link': 'No.' },
    }),
  )
  assert.ok(failsCheck(one(run([desk([])], bare), 'unnamed-link')))
  // 23.6 is read as it is, not as 24
  const near = one(at(3.4, 23.6), 'tap-target')
  assert.equal(near.observed, '23 x 23')
  assert.ok(failsCheck(near))
})

test('a finding names a block nobody named by its words, else by its id, and a part of a component use by the component', () => {
  const wide = (root: Node, id: string, more: Partial<SiteDocument> = {}) =>
    one(
      run([desk([nr(id, b(80, 0, 2000, 40))])], root, {
        problems: [],
        doc: docOf(root, more),
        contrast: [
          {
            id,
            scheme: 'light',
            width: 1280,
            ratio: 1.2,
            large: false,
            sampled: false,
          },
        ],
      }),
      'contrast',
    ).message
  const button = (name: string) =>
    page(
      w('button', 'go', undefined, { name, props: { label: 'Get started' } }),
    )
  assert.match(wide(button('Button'), 'go'), /Button "Get started"/)
  assert.match(wide(button('Main action'), 'go'), /Button "Main action"/)
  // a design finding names it the same way
  const faded = text('gt', 'Tide tables', {
    name: KINDS.text.label,
    style: { base: { textFill: { from: 'brand', to: 'ink', angle: 90 } } },
  } as Partial<Node>)
  assert.match(
    one(run([], page(faded)), 'gradient-text').message,
    /^Text "Tide tables" is set in a gradient/,
  )
  const column = page(w('column', 'col', [], { name: KINDS.column.label }))
  assert.match(wide(column, 'col'), /id "col"/)
  const use = page(
    w('instance', 'u1', undefined, { name: 'Component', component: 'c1' }),
  )
  const components = [
    {
      id: 'c1',
      name: 'Doc link',
      props: [],
      variants: [],
      root: w('column', 'top', []),
    },
  ] as never
  assert.match(wide(use, 'u1', { components }), /"Doc link" \(id "u1"\)/)
})

test('a finding of another state names it, once, where it says the layout or at its end, and keeps the key of the opening state', () => {
  const root = page(w('column', 's', [w('button', 'l1')]))
  const layouts = [
    layout('phone', 390, [
      nr('root', b(0, 0, 390, 800)),
      nr('s', b(0, 0, 390, 800)),
      nr('l1', b(10, 10, 30, 30), { tap: { w: 30, h: 30 } }),
    ]),
  ]
  const input = {
    revision: 7,
    page: 'home',
    dir: 'ltr' as const,
    layouts,
    contrast: [
      {
        id: 'l1',
        scheme: 'light' as const,
        width: 390,
        ratio: 2,
        large: false,
        sampled: false,
      },
    ],
    doc: docOf(root),
    registry: sampleRegistry(),
    loaded: { fonts: true, assets: true },
  }
  const state = { token: 'open:cmd', words: 'with "cmd" open' }
  const at = one(runChecks({ ...input, state }), 'tap-target')
  assert.equal(at.state, 'open:cmd')
  assert.match(
    at.message,
    / is 30 x 30 px on phone with "cmd" open; a tap target needs 44 x 44\.$/,
  )
  const contrast = one(runChecks({ ...input, state }), 'contrast')
  assert.match(contrast.message, /needs 4\.5:1 \(with "cmd" open\)\.$/)
  const opening = one(runChecks(input), 'tap-target')
  assert.equal(opening.state, 'default')
  assert.equal(opening.key, at.key)
  assert.doesNotMatch(opening.message, /open/)
})
