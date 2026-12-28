import assert from 'node:assert/strict'
import test from 'node:test'
import { expand, type Node } from '../../src/index.ts'
import { node } from '../kit.ts'
import { LIVE, LIVE_SITE, page, problems, said, TRAINS } from '../rowsKit.ts'

const grid = (more: Partial<Node> = {}, kids?: Node[]): Node => ({
  ...node('g', 'grid', kids ?? [node('row', 'box', [said('t', 'code')])]),
  props: { cols: 3 },
  repeat: { source: 'trains' },
  ...more,
})
const row: Node = node('tr', 'table-row', [
  node('td', 'table-cell', [said('t', 'code')]),
])

test('a grid repeats its one child as the items of a list, in the page and live', () => {
  const { html } = page([grid()])
  assert.match(html, /<ul[^>]*><li[^>]*><p>N1<\/p><\/li><li/)
  assert.equal([...html.matchAll(/<li/g)].length, 3)
  assert.match(html, /list-style:none/)
  assert.match(
    page([grid(LIVE)], LIVE_SITE).html,
    /<ul[^>]* data-l=[^>]*><template><li/,
  )
  // one that does not repeat stays what it was
  assert.match(
    page([
      {
        ...grid(),
        repeat: undefined,
        children: [node('row', 'box', [node('d', 'divider')])],
      },
    ]).html,
    /<div[^>]*><div[^>]*><hr/,
  )
})

test('a grid and a table draw their first rows with chunk and showFirst, and a table says it on its body', () => {
  const few = { chunk: 2, showFirst: true }
  const g = page([grid({ props: { cols: 3, ...few } })]).html
  assert.equal([...g.matchAll(/ hidden/g)].length, 1)
  assert.match(g, /<ul[^>]* data-s-chunk="2"[^>]* aria-live="polite"/)
  const t = page([
    { ...node('tb', 'table', [row]), props: few, repeat: { source: 'trains' } },
  ]).html
  assert.match(t, /<tbody data-s-chunk="2" aria-live="polite"/)
  assert.ok(!/<table[^>]*data-s-chunk/.test(t))
  assert.equal([...t.matchAll(/<tr hidden/g)].length, 1)
})

test('a repeating grid holds one item, and is not itself an item', () => {
  const one =
    'A repeating grid holds exactly 1 node, "box", "row", "column", "grid": put what it repeats in one.'
  assert.deepEqual(problems([grid({}, [said('t', 'code')])]), [one])
  assert.deepEqual(problems([grid({}, [node('a', 'box'), node('b', 'box')])]), [
    one,
  ])
  assert.deepEqual(problems([{ ...node('l', 'list', [grid({ slot: {} })]) }]), [
    'A grid that repeats is a list of its own, so it cannot be the item of another: put it in a box.',
  ])
})

test('how many rows a block has is counted as they are drawn', () => {
  const { tree } = expand(grid(), {
    data: { rows: { trains: TRAINS as never } },
    components: [],
    fonts: [],
    styles: {} as never,
  })
  assert.deepEqual(tree.repeated, { count: 3 })
})
