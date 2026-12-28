import assert from 'node:assert/strict'
import test from 'node:test'
import type { Node } from '../../src/index.ts'
import { node } from '../kit.ts'
import { page, problems, said } from '../rowsKit.ts'

const SITE = {
  values: [
    {
      name: 'order',
      type: 'text' as const,
      initial: 'eta',
      keep: 'view' as const,
    },
  ],
}
const table = (sorted: unknown, header = true, kids: Node[] = []): Node => ({
  ...node('trains', 'table', [
    node('hr', 'table-row', [
      { ...node('th', 'table-cell', kids), props: { sorted } as never },
    ]),
    node('tr', 'table-row', [node('td', 'table-cell', [said('t', 'code')])]),
  ]),
  props: header ? { header: true } : {},
  repeat: { source: 'trains' },
})
const files = (r: ReturnType<typeof page>) => (r.assets ?? []).map(a => a.path)

test('a header cell says a fixed order with no script', () => {
  const r = page([table('desc')])
  assert.match(r.html, /<th[^>]* aria-sort="descending"/)
  assert.ok(!files(r).includes('_culm/rows.js'))
})

test('a header cell follows a site value, and is built as the value starts', () => {
  const r = page([table({ value: 'order', asc: 'eta', desc: 'late' })], SITE)
  assert.match(
    r.html,
    /<th[^>]* aria-sort="ascending" data-r-sort="\[&quot;order&quot;,&quot;eta&quot;,&quot;late&quot;\]"/,
  )
  assert.ok(files(r).includes('_culm/rows.js'))
  assert.ok(
    !page([table({ value: 'order', desc: 'late' })], SITE).html.includes(
      'aria-sort',
    ),
  )
})

test('sorted is refused where it says nothing true', () => {
  const button: Node = {
    ...node('b', 'button'),
    props: { label: 'Code' },
    on: [{ on: 'click', do: { sort: 'trains', field: 'code' } }],
  }
  assert.deepEqual(problems([table('desc', true, [button])]), [
    "This cell's own sort button already says the order: remove sorted.",
  ])
  assert.deepEqual(problems([table('desc', false)]), [
    'Only a cell of the header row of a table says how the table is sorted: remove sorted, or give the table header.',
  ])
  assert.match(
    problems([table({ value: 'gone', asc: 'eta' })])[0]!,
    /^Its sorted follows "gone", which is not a text value of the site/,
  )
  assert.match(
    problems([table({ value: 'order' })], SITE)[0]!,
    /at least one of the two/,
  )
})
