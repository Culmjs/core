import assert from 'node:assert/strict'
import test from 'node:test'
import type { Node, SiteDocument } from '../../src/index.ts'
import { node } from '../kit.ts'
import { comp } from './helpers.ts'
import { LIVE, LIVE_SITE, page, problems, trains } from '../rowsKit.ts'

const values = [{ name: 'q', type: 'text', initial: '', keep: 'view' }]
const site = { values } as Partial<SiteDocument>
const field = (props: Node['props'], more: Partial<Node> = {}): Node => ({
  ...node('f', 'field'),
  props: { label: 'Search', key: 'q', ...props },
  on: [{ on: 'change', do: { value: 'q', from: 'q' } }],
  ...more,
})
const radio = field({
  input: 'radio',
  options: [
    { value: 'a', label: 'A' },
    { value: 'b', label: 'B' },
  ] as never,
})

test('a field with a change trigger stands outside a form, posts nothing and copies itself', () => {
  const { html } = page([field({ input: 'search', name: 'subject' })], site)
  const tag = /<input[^>]*type="search"[^>]*>/.exec(html)![0]
  assert.ok(!/ name=/.test(tag), tag)
  assert.match(tag, /data-key="q"/)
  assert.match(html, /data-l-on="input:value:q:from:q"/)
})

test('a piece that is one such field counts as one', () => {
  const use: Node = { ...node('u', 'instance'), component: 'find' }
  const at = (root: Node) =>
    problems([use], {
      ...site,
      components: [{ ...comp('find', root), props: [] }] as never,
    })
  assert.deepEqual(at(field({ input: 'search' })), [])
  assert.equal(at(field({ input: 'search' }, { on: undefined })).length, 1)
})

test('a radio group outside a form is named by its field, and in a repeated row by the row too', () => {
  const names = (nodes: Node[]) => [
    ...new Set(
      [...page(nodes, site).html.matchAll(/<input[^>]*>/g)].flatMap(
        m => / name="([^"]*)"/.exec(m[0])?.[1] ?? [],
      ),
    ),
  ]
  assert.deepEqual(names([radio]), ['r-f'])
  assert.deepEqual(names([trains([radio])]), ['r-f~0', 'r-f~1', 'r-f~2'])
})

test('a field nothing uses is refused outside a form, and so is one that would post, copy another field or keep a password', () => {
  const said = (n: Node) => problems([n], site)
  assert.deepEqual(said(field({ input: 'text' }, { on: undefined })), [
    'Nothing uses this field: put it in a form, give it a change trigger, or name it in the search of a list.',
  ])
  assert.deepEqual(said(field({ input: 'text', post: 'q' })), [
    'Nothing posts this field: remove post, or put it in a form.',
  ])
  assert.deepEqual(said(field({ input: 'text', key: 'other' })), [
    'A trigger copies a field only inside a form; a field outside one copies itself, by its own key.',
  ])
  assert.deepEqual(said(field({ input: 'password' })), [
    'A password is never copied into a value that is kept.',
  ])
  assert.deepEqual(
    problems([trains([radio], {}, LIVE)], {
      ...LIVE_SITE,
      values: [...LIVE_SITE.values, ...values] as never,
    }),
    [
      "A live row repeats this group's name, so a choice in one row would clear the others: use a select, or put the radio in a form.",
    ],
  )
})
