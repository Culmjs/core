// A row, column, box or image takes its link from the row (`bind.link`), so a card in a list from data links to its own page.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compilePage } from '../../src/compile/index.ts'
import { createRegistry, validateSite } from '../../src/index.ts'
import type { Node } from '../../src/index.ts'
import { API_VERSION } from '../../src/registry/index.ts'
import { siteWith } from '../kit.ts'

const reg = createRegistry()
reg.use({
  name: 'pieces',
  version: 1,
  api: [API_VERSION],
  runs: ['build'],
  trust: 'declarative',
  sources: [
    {
      name: 'pieces',
      fields: { name: 'text', page: 'text', pic: 'text' },
      sample: [],
    },
  ],
})
const bind = { link: { from: 'item', field: 'page' } }
const words: Node = {
  id: 'w',
  kind: 'text',
  name: 'w',
  slot: {},
  props: { runs: [{ text: '', bind: { from: 'item', field: 'name' } }] },
} as Node
const list = (card: object, more: object = {}): Node =>
  ({
    id: 'l',
    kind: 'list',
    name: 'l',
    slot: {},
    repeat: { source: 'pieces' },
    children: [{ id: 'i', kind: 'box', name: 'i', slot: {}, children: [card] }],
    ...more,
  }) as Node
const card = (kind: string, more: object = {}) => ({
  id: 'c',
  kind,
  name: 'c',
  slot: {},
  bind,
  ...(kind === 'image'
    ? { props: { src: 'https://x.example/a.png', alt: 'A' } }
    : { children: [words] }),
  ...more,
})
const rows = [
  { name: 'Oak', page: '/pieces/oak', pic: '' },
  { name: 'Ash', page: '', pic: '' },
  { name: 'Elm', page: 'javascript:alert(1)', pic: '' },
]
const html = (node: Node, more: object = {}) => {
  const doc = siteWith([node], more)
  assert.deepEqual(validateSite(doc, reg), [])
  const r = compilePage(doc, 'home', {
    registry: reg,
    mode: 'live',
    data: { rows: { pieces: rows } },
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r.html
}

for (const kind of ['row', 'column', 'box'])
  test(`a ${kind} from data is a link to the address of its row, and plain where the row has none`, () => {
    const out = html(list(card(kind)))
    assert.equal(out.match(/<a [^>]*href="\/pieces\/oak"[^>]*>/g)?.length, 1)
    assert.doesNotMatch(out, /javascript:/)
    assert.equal(
      out.match(/<a (?![^>]*s-skip)[^>]*data-id="c~/g)?.length ?? 0,
      0,
    )
    assert.equal(out.match(/<a [^>]*href="\/pieces/g)?.length, 1)
    for (const name of ['Oak', 'Ash', 'Elm']) assert.ok(out.includes(name))
  })

test('an image from data is wrapped in a link to the address of its row', () => {
  const out = html(list(card('image')))
  assert.equal(
    out.match(/<a [^>]*href="\/pieces\/oak"[^>]*>\s*<img/g)?.length,
    1,
  )
  assert.equal(out.match(/<img/g)?.length, 3)
})

test('a linked block from data takes a focus look, and may hold no other link or control', () => {
  const ring = {
    focus: { outline: { color: '#3b82f6', width: 2 } },
  }
  html(list(card('row', { style: ring })))
  const button = {
    id: 'b',
    kind: 'button',
    name: 'b',
    slot: {},
    props: { label: 'Go', link: { url: 'https://x.example' } },
  }
  const said = validateSite(
    siteWith([list(card('row', { children: [button] }))]),
    reg,
  )
  assert.deepEqual(
    said.map(p => [p.nodeId, p.path]),
    [['c', 'bind.link']],
  )
  assert.match(said[0]!.message, /cannot hold a button/)
})

test('a linked block from data cannot itself be the item of the list', () => {
  const l = list({})
  l.children = [card('column') as never]
  assert.deepEqual(
    validateSite(siteWith([l]), reg).map(p => [p.nodeId, p.path]),
    [['c', 'bind.link']],
  )
})

test('in a live list the block and the picture are links whose address the script writes', () => {
  const live = { live: { source: 'items', load: 'view', rows: 'rows' } }
  const site = {
    backends: [{ name: 'api', url: 'https://api.example.com' }],
    liveSources: [{ name: 'items', backend: 'api', path: '/items' }],
  }
  const box = html(list(card('column'), live), site)
  assert.match(box, /<a [^>]*data-l-href="page"/)
  assert.doesNotMatch(box, /<a [^>]*data-l-href="page"[^>]* href=/)
  const pic = html(
    list(
      card('image', { bind: { ...bind, src: { from: 'item', field: 'pic' } } }),
      live,
    ),
    site,
  )
  assert.match(pic, /<a [^>]*data-l-href="page"[^>]*>\s*<img/)
  assert.doesNotMatch(pic, /<img[^>]*data-l-href/)
})
