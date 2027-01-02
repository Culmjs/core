// A range whose `value` is a list has one handle for each number; `orientation` stands a range up.
import '../asWritten.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { compilePage, validateSite, type Node } from '../../src/index.ts'
import { found, surfaceDoc } from '../surfaceKit.ts'
import { node, sampleRegistry, siteWith } from '../kit.ts'

const reg = sampleRegistry()
const DRAWN = { base: { appearance: 'none' } }
const range = (
  props: object,
  style: object | null = DRAWN,
  more: object = {},
): Node =>
  ({
    ...node('f', 'field'),
    props: {
      name: 'name',
      label: 'Price',
      post: 'price',
      input: 'range',
      ...props,
    },
    ...(style && { style }),
    ...more,
  }) as Node
const form = (f: Node, more: object = {}): Node =>
  ({ ...node('fm', 'form', [f]), ...more }) as Node
const said = (f: Node) =>
  validateSite(siteWith([form(f)]), reg)
    .filter(p => p.nodeId === 'f')
    .map(p => p.path)
const html = (f: Node, mode: 'live' | 'edit' = 'live') => {
  const r = compilePage(siteWith([form(f)]), 'home', { registry: reg, mode })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r.html
}

/** What a surface says to the range, in a form it takes as it is. */
const onSurface = (props: object) => {
  const f = range(props)
  delete f.props!.post
  return found(surfaceDoc(form(f)))
}

test('a list as value draws one slider for each number, in one named group, and posts them under one name', () => {
  const page = html(range({ value: [20, 80], min: 0, max: 100, step: 5 }))
  const group = /<div[^>]*role="group"[^>]*>.*?<\/div>/s.exec(page)![0]
  assert.match(group, /aria-label="Price"/)
  const inputs = group.match(/<input[^>]*>/g)!
  assert.equal(inputs.length, 2)
  for (const [i, value] of ['20', '80'].entries()) {
    assert.match(inputs[i]!, / type="range"/)
    assert.match(inputs[i]!, new RegExp(` value="${value}"`))
    assert.match(inputs[i]!, / name="price"/)
    assert.match(inputs[i]!, / min="0" max="100" step="5"/)
    assert.match(inputs[i]!, new RegExp(` aria-label="Price ${i + 1}/2"`))
  }
  // one id for the two would be no id
  const ids = inputs.flatMap(i => / id="([^"]*)"/.exec(i)?.[1] ?? [])
  assert.equal(new Set(ids).size, ids.length)
  // the page pays for the rules of the handles only when it has some
  assert.ok(page.includes('.s-many'))
  assert.ok(!html(range({ value: 20 })).includes('.s-many'))
})

test('its numbers are checked as one number is, and each stands after the one before it', () => {
  assert.deepEqual(said(range({ value: [20, 80] })), [])
  assert.deepEqual(said(range({ value: [20, 20, 30] })), [])
  for (const value of [
    [],
    [1],
    ['1', '2'],
    [1, null],
    // built in code: `every` passes over a place with nothing in it
    Array(2),
    [80, 20],
    [-1, 20],
    [20, 101],
    Array.from({ length: 11 }, (_, i) => i),
  ])
    assert.deepEqual(
      said(range({ value })),
      ['props.value'],
      JSON.stringify(value),
    )
  assert.deepEqual(said(range({ value: [1, 2], input: 'number' }, null)), [
    'props.value',
  ])
  // the browser's own slider draws its line over the handles below it
  assert.deepEqual(said(range({ value: [20, 80] }, null)), ['props.value'])
})

test('a list is refused where one number is read', () => {
  const two = { value: [20, 80] }
  const tool = { name: 'go', description: 'Goes.' }
  assert.ok(
    validateSite(siteWith([form(range(two), { tool })]), reg).some(p =>
      p.message.includes('more than one handle'),
    ),
  )
  assert.deepEqual(
    validateSite(siteWith([form(range({ value: 20 }), { tool })]), reg),
    [],
  )
  assert.deepEqual(onSurface({ value: 20 }), [])
  assert.deepEqual(
    onSurface(two).map(([, rule, id]) => [rule, id]),
    [['surface.range', 'f']],
  )
})

test('orientation stands a range up, and belongs to a range', () => {
  const page = html(range({ orientation: 'vertical' }))
  assert.match(page, /writing-mode:vertical-lr;direction:rtl/)
  assert.ok(
    !html(range({ orientation: 'horizontal' })).includes('writing-mode:'),
  )
  assert.deepEqual(said(range({ orientation: 'vertical' }, null)), [])
  assert.deepEqual(
    said(range({ orientation: 'vertical', input: 'number' }, null)),
    ['props.orientation'],
  )
  assert.deepEqual(
    said(
      range(
        { orientation: 'vertical' },
        { base: { appearance: 'none', direction: 'row' } },
      ),
    ),
    ['style.base.direction'],
  )
  // across a range that stands up, the thickness is a width
  assert.deepEqual(
    said(
      range(
        { orientation: 'vertical' },
        {
          base: { appearance: 'none', input: { height: 8 } },
          phone: { input: { height: 6 } },
        },
      ),
    ),
    ['style.base.input.height', 'style.phone.input.height'],
  )
  // a surface draws the flat one, which a range is without it too
  assert.deepEqual(onSurface({ orientation: 'horizontal' }), [])
  assert.deepEqual(
    onSurface({ orientation: 'vertical' }).map(([, rule, id]) => [rule, id]),
    [['surface.range', 'f']],
  )
})
