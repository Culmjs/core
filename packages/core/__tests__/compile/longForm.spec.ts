import assert from 'node:assert/strict'
import test from 'node:test'
import { compileSite, type Node } from '../../src/index.ts'
import { node, sampleRegistry, siteWith, text } from '../kit.ts'

const row = (id: string, ...cells: string[]): Node =>
  node(
    id,
    'table-row',
    cells.map((c, i) =>
      node(`${id}c${i}`, 'table-cell', [text(`${id}t${i}`, c)]),
    ),
  )
const table = (props: NonNullable<Node['props']>, rows: Node[]): Node => ({
  ...node('tb', 'table', rows),
  props,
})
function page(...nodes: Node[]) {
  const r = compileSite(
    siteWith(nodes),
    { registry: sampleRegistry() },
    { llms: true },
  )
  assert.deepEqual(r.problems, [])
  const of = (path: string) => r.files.find(f => f.path === path)!.content
  const html = of('index.html')
  return {
    html,
    // the tags alone, so a test reads the shape
    shape: (/<table[\s\S]*<\/table>/.exec(html)?.[0] ?? '')
      .replace(/ (class|id|style)="[^"]*"/g, '')
      .replace(/<\/?p>/g, ''),
    md: of('index.html.md'),
  }
}
const rows = () => [row('r1', 'Plan', 'Price'), row('r2', 'Solo', '9')]

test('a header row is the table’s head, and names its columns', () => {
  const { shape, html, md } = page(table({ header: true }, rows()))
  assert.equal(
    shape,
    '<table><thead><tr><th scope="col">Plan</th><th scope="col">Price</th></tr></thead><tbody><tr><td>Solo</td><td>9</td></tr></tbody></table>',
  )
  assert.match(html, /:where\(th,caption\)\{text-align:inherit\}/)
  assert.match(md, /\| Plan \| Price \|\n\| --- \| --- \|\n\| Solo \| 9 \|/)
})

test('rowHeader names each row by its first cell, and caption the table', () => {
  const { shape, md } = page(
    table({ header: true, rowHeader: true, caption: 'Plans & prices' }, rows()),
  )
  assert.equal(
    shape,
    '<table><caption>Plans &amp; prices</caption><thead><tr><th scope="col">Plan</th><th scope="col">Price</th></tr></thead><tbody><tr><th scope="row">Solo</th><td>9</td></tr></tbody></table>',
  )
  assert.match(md, /Plans &?[^\n]*prices\n\n\| Plan/)
})

test('a table with neither is written as before', () => {
  const { shape, html } = page(table({}, rows()))
  assert.match(shape, /^<table><tbody><tr><td>Plan/)
  assert.doesNotMatch(html, /<th|thead|text-align:inherit\}/)
})

test('a figure, its caption and a quote keep their tags', () => {
  const box = (id: string, as: string, children: Node[]): Node => ({
    ...node(id, 'box', children),
    props: { as },
  })
  const { html, md } = page(
    box('f', 'figure', [
      text('w', 'Picture'),
      box('fc', 'figcaption', [text('c', 'A caption')]),
    ]),
    box('q', 'blockquote', [text('q1', 'One'), text('q2', 'Two')]),
  )
  assert.match(
    html,
    /<figure[^>]*>[\s\S]*<figcaption[^>]*>[\s\S]*A caption[\s\S]*<\/figcaption><\/figure>/,
  )
  assert.match(html, /<blockquote[^>]*>/)
  assert.match(html, /:where\(blockquote\)\{margin:0\}/)
  assert.match(md, /^> One\n>\n> Two$/m)
})
