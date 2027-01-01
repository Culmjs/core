// The order of the keys in a document is no part of it: a tool that rewrites the JSON gets the same page.
import assert from 'node:assert/strict'
import test from 'node:test'
import { API_VERSION, compilePage, createRegistry } from '../../src/index.ts'
import type { Node, SiteDocument } from '../../src/index.ts'
import { counter, island } from '../islandKit.ts'
import { node, projectsList, siteWith, text } from '../kit.ts'

const reversed = <T>(v: T): T =>
  (Array.isArray(v)
    ? v.map(reversed)
    : v && typeof v === 'object'
      ? Object.fromEntries(
          Object.entries(v)
            .reverse()
            .map(([k, x]) => [k, reversed(x)]),
        )
      : v) as T

const html = (doc: SiteDocument, trust: 'in-page' | 'framed') => {
  const registry = createRegistry({ gpu: { enabled: true } })
  registry.use({
    name: 'isl',
    version: 1,
    api: [API_VERSION],
    runs: ['build', 'browser'],
    trust,
    islands: [counter()],
    sources: [
      { name: 'projects', fields: { title: 'text', kind: 'text' }, sample: [] },
    ],
  })
  const r = compilePage(doc, 'home', {
    registry,
    data: { rows: { projects: [{ title: 'one', kind: '/a' }] } },
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r.html
}

const settings = { label: 'Cups', start: 3, loud: true, tone: 'calm' }
const list: Node = {
  ...projectsList(),
  children: [
    node('row', 'column', [
      {
        id: 'go',
        kind: 'button',
        name: 'go',
        slot: {},
        props: { label: 'Open' },
        bind: {
          label: { from: 'item', field: 'title' },
          link: { from: 'item', field: 'kind' },
        },
      },
    ]),
  ],
  live: {
    source: 'items',
    load: 'view',
    send: { q: { value: 'term' }, a: { text: 'x' } },
    rows: 'rows',
    then: [{ store: { term: 'title', again: 'kind' } }],
    else: [{ clear: 'term' }],
  },
}
const fx: Node = {
  ...node('fx', 'box', [text('fxt', 'Heading')]),
  motion: {
    trigger: 'enter-view',
    gpu: 'mist',
    poster: 'static.png',
    settings: { speed: 0.4, tint: '#102030' },
  },
}
const doc = siteWith([list, island('i', { settings }), fx], {
  backends: [{ name: 'api', url: 'https://api.example.com' }],
  liveSources: [{ name: 'items', backend: 'api', path: '/items' }],
  values: [
    { name: 'term', type: 'text', initial: 'x', keep: 'view' },
    { name: 'again', type: 'text', initial: 'y', keep: 'view' },
  ],
  customEffects: [
    {
      name: 'mist',
      source: 'vec4 shade(vec2 uv){return vec4(u_set_tint,u_set_speed);}',
      settings: {
        speed: { type: 'number', min: 0, max: 1, default: 0.5 },
        tint: { type: 'color', default: '#ffffff' },
      },
    },
  ],
})

// a sort by the data of the rows, on a list the build fills
const drawn: Node = {
  ...node('rows1', 'list', [
    node('rowbox', 'column', [
      text('rt', '', {
        props: {
          level: 'p',
          runs: [{ text: '', bind: { from: 'item', field: 'title' } }],
        },
      }),
    ]),
  ]),
  repeat: { source: 'projects' },
}
const sorter: Node = {
  id: 'sorter',
  kind: 'button',
  name: 'sorter',
  slot: {},
  props: { label: 'Sort' },
  on: [{ on: 'click', do: { sort: 'rows1', field: 'title', dir: 'asc' } }],
}
doc.pages[0]!.root.children!.push(drawn, sorter)
doc.pages[0]!.jsonLd = { '@type': 'Organization', name: 'Oak' }

test('a document with its keys in another order compiles to the same bytes', () => {
  for (const trust of ['in-page', 'framed'] as const) {
    const page = html(doc, trust)
    for (const part of [
      'data-l=',
      'data-l-href=',
      'id="culm-gpu"',
      'data-r-do=',
      'application/ld+json',
      trust === 'framed' ? 'data-f-c=' : 'data-i-c=',
    ])
      assert.ok(page.includes(part), `the page holds ${part}`)
    assert.equal(html(reversed(doc), trust), page)
  }
})
