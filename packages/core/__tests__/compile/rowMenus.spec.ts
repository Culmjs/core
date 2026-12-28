import assert from 'node:assert/strict'
import test from 'node:test'
import type { Node } from '../../src/index.ts'
import { node } from '../kit.ts'
import { LIVE, LIVE_SITE, page, problems, said, trains } from '../rowsKit.ts'

const opener = (more: Node['props'] = {}): Node => ({
  ...node('more', 'button'),
  props: { label: 'More', opens: 'menu', command: 'toggle-popover', ...more },
})
const menu = (more: Node['props'] = {}, style: Node['style'] = {}): Node => ({
  ...node('menu', 'column', [said('m', 'code')]),
  props: { layer: 'popover-auto', ...more },
  style,
})
const anchored: Node['style'] = { base: { anchor: { side: 'bottom' } } }
const comp = {
  id: 'cell',
  name: 'Cell',
  props: [],
  variants: [],
  root: node('root', 'column', [
    opener(),
    { ...menu({}, anchored), children: [] },
  ]),
}

test('a layer sits in each row of a list, with a button of its own', () => {
  const { html } = page([trains([opener(), menu({}, anchored)])])
  const to = [...html.matchAll(/commandfor="([^"]+)"/g)].map(m => m[1])
  assert.deepEqual(to, ['w-menu~0', 'w-menu~1', 'w-menu~2'])
  for (const id of to) assert.ok(html.includes(` id="${id}"`), id)
  const use: Node = { ...node('u', 'instance'), component: 'cell' }
  assert.deepEqual(problems([trains([use])], { components: [comp] }), [])
})

test('a layer in a row is refused where it would start open, where its button is in no row with it, and in a live list', () => {
  assert.deepEqual(
    problems([
      trains([opener(), menu({ layer: 'popover-manual', open: true })]),
    ]).filter(m => m.startsWith('A layer')),
    ["A layer inside a list can't start open."],
  )
  const far =
    'It opens a layer inside a list, and there is one of those for each row: put this button in the same row, or move the layer out of the list.'
  assert.deepEqual(problems([opener(), trains([menu()])]), [far])
  const click: Node = {
    ...node('b', 'button'),
    props: { label: 'Open' },
    on: [{ on: 'click', do: { open: 'menu' } }],
  }
  assert.deepEqual(problems([click, trains([menu()])]), [far])
  assert.deepEqual(
    problems([trains([opener(), menu()], {}, LIVE)], LIVE_SITE),
    [
      'A live list copies its row, so a layer in it would repeat its id. Put one layer outside the list, give it "each": "trains", and open it from the row\'s button.',
    ],
  )
})

test('an anchored layer still needs one button: two in its row, or one in each row for a layer outside, are more', () => {
  const many =
    'Its anchor needs one button to open against, and more than one button opens this layer with toggle-popover or show-popover: keep one of them, or remove anchor.'
  assert.deepEqual(
    problems([
      trains([opener(), { ...opener(), id: 'more2' }, menu({}, anchored)]),
    ]),
    [many],
  )
  assert.deepEqual(
    problems([trains([opener()]), { ...menu({}, anchored), children: [] }]),
    [many],
  )
})
