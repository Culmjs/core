import assert from 'node:assert/strict'
import test from 'node:test'
import type { Node, TriggerDo } from '../../src/index.ts'
import { node } from '../kit.ts'
import { item, LIVE_SITE, page, problems, trains } from '../rowsKit.ts'

const press = (to: unknown, value = 'train'): Node => ({
  ...node('b', 'button'),
  props: { label: 'Choose' },
  on: [{ on: 'click', do: { value, to } as TriggerDo }],
})
const site = {
  ...LIVE_SITE,
  values: [
    ...LIVE_SITE.values,
    {
      name: 'seats',
      type: 'number' as const,
      initial: 0,
      keep: 'view' as const,
    },
    {
      name: 'full',
      type: 'boolean' as const,
      initial: false,
      keep: 'view' as const,
    },
  ],
}

test('a button in a row sets a site value to its own row, written into the page as a fixed value', () => {
  for (const [value, field, want] of [
    ['train', 'to', ['Wien', '%C3%85rhus', 'Berlin']],
    ['seats', 'seats', ['0', '4', '12']],
    ['full', 'full', ['true', 'false', 'false']],
  ] as const) {
    const { html } = page([trains([press(item(field), value)])], site)
    assert.deepEqual(
      [...html.matchAll(/data-l-on="click:value:\w+:to:([^"]*)"/g)].map(
        m => m[1],
      ),
      want,
    )
  }
})

test('a trigger that reads the row is refused outside one, for a field the row lacks and for another type', () => {
  const one = (n: Node) => problems([trains([n])], site)
  assert.deepEqual(problems([press(item('code'))], site), [
    'A trigger sets a value from a field of a row, and this block is in no row: put it inside a list that repeats a source.',
  ])
  assert.deepEqual(one(press(item('colour'))), [
    'A trigger sets a value from "colour", a field the row does not have. The row has "code", "to", "status", "seats", "full", "price", "tags", "secretNote", "link", "photo", "stops".',
  ])
  assert.deepEqual(one(press(item('code'), 'seats')), [
    'The value "seats" is a number and the field "code" is a text.',
  ])
  assert.deepEqual(one(press({ from: 'value', field: 'train' })), [
    'A trigger takes a value from a field of the row: write "to": { "from": "item", "field": "…" }.',
  ])
})
