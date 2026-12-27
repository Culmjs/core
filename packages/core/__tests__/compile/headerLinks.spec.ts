// A header made of buttons: the one that links to the open page says so, and two links or more get the skip link a menu gets.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compilePage, type Node } from '../../src/index.ts'
import { node, sampleRegistry, siteWith } from '../kit.ts'

const link = (id: string, to: object, more: object = {}): Node => ({
  ...node(id, 'button'),
  props: { label: id, link: to },
  ...more,
})
const html = (header: Node[], body: Node[] = []) => {
  const doc = siteWith(body)
  doc.header.children = header
  const r = compilePage(doc, 'home', {
    registry: sampleRegistry(),
    mode: 'live',
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r.html
}
const tag = (page: string, words: string) =>
  new RegExp(`<a [^>]*>${words}`).exec(page)![0]
const home = { page: '/' }
const out = { url: 'https://x.example/' }

test('a header button that links to the open page is marked, as page when it has a look for it; one in the page is not', () => {
  const page = html(
    [
      link('logo', home),
      link('nav', home, { style: { base: {}, current: { opacity: 0.5 } } }),
      link('away', out),
    ],
    [link('body', home)],
  )
  assert.match(tag(page, 'logo'), / aria-current="true"/)
  assert.match(tag(page, 'nav'), / aria-current="page"/)
  assert.doesNotMatch(tag(page, 'away'), /aria-current/)
  assert.doesNotMatch(tag(page, 'body'), /aria-current/)
})

test('a header with two links has a skip link, a lone logo has none', () => {
  assert.doesNotMatch(html([link('logo', home)]), /s-skip/)
  assert.match(
    html([node('row', 'row', [link('a', home), link('b', out)])]),
    /<a [^>]*class="s-skip"[^>]*>/,
  )
})
