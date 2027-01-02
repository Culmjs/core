import assert from 'node:assert/strict'
import { test } from 'node:test'
import { validateSite, type Node, type Style } from '../../src/index.ts'
import { node, sampleRegistry, siteWith } from '../kit.ts'

const reg = sampleRegistry()
const RING = { x: 0, y: 0, blur: 0, spread: 3, color: '#3b82f680' } as const
const button = (id: string, style?: Style): Node => ({
  id,
  kind: 'button',
  name: id,
  slot: {},
  props: { label: id },
  style: style ?? { focus: { outline: 'none' } },
})
const group = (style: Style, ...kids: Node[]): Node => ({
  ...node('g', 'row', kids),
  style,
})
const said = (w: Node) =>
  validateSite(siteWith([w]), reg).map(p => [p.nodeId, p.path])
const NO_MARK = [['a', 'style.focus.outline']]

test('a control with no outline is marked by the focusWithin ring of a block around it', () => {
  for (const focusWithin of [
    { shadow: RING },
    { border: { width: 1, color: 'brand' } },
  ] as const) {
    assert.deepEqual(said(group({ focusWithin }, button('a'))), [])
    // however deep it sits
    assert.deepEqual(
      said(group({ focusWithin }, node('in', 'box', [button('a')]))),
      [],
    )
    // another control in the block that keeps a mark of its own is told apart
    assert.deepEqual(
      said(group({ focusWithin }, button('a'), button('b', { base: {} }))),
      [],
    )
  }
})

test('an outer ring that does not draw, or that a later layer takes, marks nothing', () => {
  for (const style of [
    { base: { shadow: RING } },
    { focusWithin: { bg: 'muted' } },
    { focusWithin: { shadow: { ...RING, color: '#00000000' } } },
    { focusWithin: { borderColor: 'brand' } },
    { focusWithin: { shadow: RING }, phone: { shadow: 'soft' } },
    {
      base: { mask: { edge: 'radial', strength: 20 } },
      focusWithin: { shadow: RING },
    },
  ] as Style[])
    assert.deepEqual(
      said(group(style, button('a'))),
      NO_MARK,
      JSON.stringify(style),
    )
  // what comes before it is painted over
  assert.deepEqual(
    said(
      group(
        { dark: { shadow: 'soft' }, focusWithin: { shadow: RING } },
        button('a'),
      ),
    ),
    [],
  )
})

test('two controls that lean on one ring look alike, so both are refused', () => {
  const focusWithin = { shadow: RING }
  const two = validateSite(
    siteWith([group({ focusWithin }, button('a'), button('b'))]),
    reg,
  )
  assert.deepEqual(
    two.map(p => [p.nodeId, p.path]),
    [
      ['a', 'style.focus.outline'],
      ['b', 'style.focus.outline'],
    ],
  )
  assert.equal(
    two[0]!.message,
    'Its focus outline is removed, and the focusWithin ring of "g" around it is all that marks keyboard focus here and on another control in "g", so nobody can tell which of them has it; give all but one of them a shadow that draws in style.focus, or keep the outline.',
  )
  // a ring nearer to one of them tells them apart
  assert.deepEqual(
    said(
      group({ focusWithin }, button('a'), {
        ...node('in', 'box', [button('b')]),
        style: { focusWithin },
      }),
    ),
    [],
  )
  // one button of a repeated row is many on the page
  const rows: Node = {
    ...node('l', 'list', [node('r', 'row', [button('a')])]),
    repeat: { source: 'projects' },
  } as Node
  assert.deepEqual(said(group({ focusWithin }, rows)), NO_MARK)
})

test('a layer is drawn away from the block it is written in, so the ring does not reach it', () => {
  assert.deepEqual(
    said(
      group({ focusWithin: { shadow: RING } }, {
        ...node('pop', 'box', [button('a')]),
        props: { layer: 'popover-auto' },
      } as Node),
    ).filter(([id]) => id === 'a'),
    NO_MARK,
  )
})

test('a details with a ring of its own is marked by that ring, which the controls in it light too', () => {
  const details = (style: Style, ...kids: Node[]): Node => ({
    ...node('d', 'details', kids),
    props: { summary: 'More', open: true },
    style,
  })
  const own = { focus: { outline: 'none' }, focusWithin: { shadow: RING } }
  const outer = (...kids: Node[]) =>
    said(group({ focusWithin: { shadow: RING } }, ...kids))
  // both rings are lit from the summary and from the button
  assert.deepEqual(outer(details(own as Style, button('a'))), [
    ['d', 'style.focus.outline'],
    ['a', 'style.focus.outline'],
  ])
  assert.deepEqual(
    outer(
      details(
        {
          ...own,
          focus: { outline: 'none', summary: { shadow: RING } },
        } as Style,
        button('a'),
      ),
    ),
    [],
  )
  // its second ring tells it from a control beside it
  assert.deepEqual(outer(details(own as Style), button('a')), [])
})
