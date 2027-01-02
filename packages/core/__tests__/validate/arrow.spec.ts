import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  compilePage,
  validateSite,
  type Node,
  type Style,
} from '../../src/index.ts'
import { checkStyle } from '../../src/style/decl.ts'
import { node, sampleRegistry, siteWith, text } from '../kit.ts'

const reg = sampleRegistry()
const arrow = (base: object = {}, more: Partial<Node> = {}): Node => ({
  ...node('ar', 'box'),
  style: {
    base: {
      arrow: true,
      width: { n: 10, unit: 'px' },
      height: { n: 10, unit: 'px' },
      bg: 'ink',
      rotate: 45,
      ...base,
    },
  },
  ...more,
})
const button = {
  ...node('b', 'button'),
  props: { label: 'Open', opens: 'p', command: 'toggle-popover' },
} as Node
const layer = (style: Style, ...kids: Node[]): Node =>
  ({
    ...node('p', 'column', [text('t', 'words'), ...kids]),
    props: { layer: 'popover-auto' },
    style,
  }) as Node
const ANCHOR = { anchor: { side: 'top' } } as const
const said = (...kids: Node[]) =>
  validateSite(siteWith([button, ...kids]), reg).map(p => [
    p.nodeId,
    p.path,
    p.message,
  ])

test('arrow is a base style of a box and a shape', () => {
  for (const kind of ['box', 'shape'] as const)
    assert.deepEqual(checkStyle(kind, { base: { arrow: true } }).problems, [])
  assert.equal(checkStyle('row', { base: { arrow: true } }).problems.length, 1)
  assert.deepEqual(checkStyle('box', { hover: { arrow: true } }).problems, [
    'style.hover.arrow applies on the base layer only',
  ])
  assert.equal(
    checkStyle('box', { base: { arrow: false as never } }).problems.length,
    1,
  )
})

test('it goes inside a popover with an anchor, however deep, and nothing else places it', () => {
  assert.deepEqual(said(layer({ base: ANCHOR }, arrow())), [])
  assert.deepEqual(
    said(layer({ base: ANCHOR }, node('in', 'box', [arrow()]))),
    [],
  )
  const NO_LAYER = [
    'ar',
    'style.base.arrow',
    'Its arrow points at the button that opens a popover, so it goes inside a popover layer with an anchor in its base style: move it there, or remove arrow.',
  ]
  assert.deepEqual(said(layer({ base: ANCHOR }), arrow()), [NO_LAYER])
  assert.deepEqual(said(layer({}, arrow())), [NO_LAYER])
  // wider than the phone such a layer opens centred, with no button to point at
  assert.deepEqual(said(layer({ phone: ANCHOR }, arrow())), [NO_LAYER])
  for (const [key, v] of Object.entries({
    position: 'absolute',
    inset: { top: { n: 0, unit: 'px' } },
    margin: 4,
    move: { x: { n: 100, unit: 'px' }, y: { n: 0, unit: 'px' } },
  }))
    assert.deepEqual(
      said(layer({ base: ANCHOR }, arrow({ [key]: v }))).filter(
        p => p[1] === 'style.base.arrow',
      ),
      [
        [
          'ar',
          'style.base.arrow',
          `Its arrow is placed at the edge of the popover, and its ${key} places it too: remove one of them.`,
        ],
      ],
      key,
    )
})

test('a block around it that moves, filters or cuts would lose the button, so it is refused', () => {
  for (const [key, style] of [
    ['scale', { base: { ...ANCHOR, scale: 0.9 }, open: { scale: 1 } }],
    ['blur', { base: { ...ANCHOR, blur: 4 } }],
    ['backdropBlur', { base: { ...ANCHOR, backdropBlur: 8 } }],
    ['clip', { base: { ...ANCHOR, clip: 'circle' } }],
    ['pulse', { base: ANCHOR, open: { pulse: { kind: 'beat', ms: 1000 } } }],
  ] as [string, Style][])
    assert.deepEqual(said(layer(style, arrow())), [
      [
        'ar',
        'style.base.arrow',
        `Its arrow is placed against the button, and the ${key} of "p" around it keeps it from there: remove that ${key}, or give it to a block beside the arrow.`,
      ],
    ])
  // a ping is drawn on a ring of its own
  assert.deepEqual(
    said(
      layer(
        { base: { ...ANCHOR, pulse: { kind: 'ping', ms: 1000 } } },
        arrow(),
      ),
    ),
    [],
  )
  // a block beside it may
  assert.deepEqual(
    said(
      layer({ base: ANCHOR }, arrow(), {
        ...node('side', 'box', [text('u', 'more')]),
        style: { base: { scale: 0.9 } },
      }),
    ),
    [],
  )
})

test('only a live page with an arrow writes its rules, and a browser without anchors hides it', () => {
  const css = (kids: Node[], mode: 'live' | 'edit' = 'live') => {
    const r = compilePage(
      siteWith([button, layer({ base: ANCHOR }, ...kids)]),
      'home',
      { registry: reg, mode },
    )
    assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
    return r.css
  }
  assert.match(
    css([arrow()]),
    /\[popover\]:has\(\.c\d+\)\{anchor-name:--s-pop;anchor-scope:--s-pop\}/,
  )
  assert.match(
    css([arrow()]),
    /@supports not \(.*?\{\.c\d+\{display:none!important\}\}/,
  )
  assert.ok(!css([]).includes('--s-pop'))
  assert.ok(!css([arrow()], 'edit').includes('--s-pop'))
})
