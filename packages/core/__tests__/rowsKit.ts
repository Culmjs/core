// Trains as rows, for the specs of what a row of data does: how it is dressed, what its buttons send, and how a list is filtered and sorted.
import assert from 'node:assert/strict'
import {
  API_VERSION,
  compilePage,
  createRegistry,
  validateSite,
  type Node,
  type Registry,
  type SiteDocument,
} from '../src/index.ts'
import { node, siteWith } from './kit.ts'

export const TRAINS = [
  {
    code: 'N1',
    to: 'Wien',
    status: 'Delayed',
    seats: 0,
    full: true,
    price: 90,
  },
  {
    code: 'N2',
    to: 'Århus',
    status: 'On time',
    seats: 4,
    full: false,
    price: 30,
  },
  {
    code: 'N3',
    to: 'Berlin',
    status: 'On time',
    seats: 12,
    full: false,
    price: 60,
  },
].map((t, i) => ({
  ...t,
  tags: i ? ['sleeper'] : ['sleeper', 'seat'],
  secretNote: `note ${i}`,
}))

export function trainsRegistry(): Registry {
  const r = createRegistry()
  r.use({
    name: 'trains',
    version: 1,
    api: [API_VERSION],
    runs: ['build'],
    trust: 'declarative',
    sources: [
      {
        name: 'trains',
        key: 'code',
        fields: {
          code: 'text',
          to: 'text',
          status: 'text',
          seats: 'number',
          full: 'boolean',
          price: 'number',
          tags: 'list',
          secretNote: 'text',
          link: 'text',
          photo: 'text',
          years: 'text',
          stops: { rows: { name: 'text' } },
        },
        sample: [],
      },
    ],
  })
  return r
}
export const registry = trainsRegistry()
export const item = (field: string) => ({ from: 'item' as const, field })
export const said = (
  id: string,
  field: string,
  more: Partial<Node> = {},
): Node => ({
  ...node(id, 'text'),
  props: { level: 'p', runs: [{ text: '', bind: item(field) }] },
  ...more,
})
/** A list of trains (or, with `kind`, a grid) of one column `row` that holds `children`. */
export const trains = (
  children: Node[],
  row: Partial<Node> = {},
  list: Partial<Node> = {},
): Node => ({
  ...node('trains', 'list', [{ ...node('row', 'column', children), ...row }]),
  repeat: { source: 'trains' },
  ...list,
})
/** A dialog outside the list, filled from the row of the button that opens it. */
export const sheet = (children: Node[], more: Partial<Node> = {}): Node => ({
  ...node('sheet', 'column', children),
  each: 'trains',
  props: { layer: 'dialog', closedBy: 'any' },
  ...more,
})
export const details = (more: Partial<Node> = {}): Node => ({
  ...node('details', 'button'),
  props: { label: 'Details', opens: 'sheet', command: 'show-modal' },
  ...more,
})
/** The same list filled in the page, by a live source. */
export const LIVE_SITE = {
  backends: [{ name: 'api', url: 'https://api.example.com' }],
  liveSources: [
    { name: 'trains', backend: 'api', path: '/trains' },
    { name: 'book', backend: 'api', path: '/book', method: 'POST' },
  ],
  values: [{ name: 'train', type: 'text', initial: '', keep: 'view' }],
} satisfies Partial<SiteDocument>
export const LIVE: Partial<Node> = { live: { source: 'trains', load: 'view' } }

export const problems = (children: Node[], more: Partial<SiteDocument> = {}) =>
  validateSite(siteWith(children, more), registry).map(p => p.message)
/** Compiles a page that must be valid. */
export const page = (
  children: Node[],
  more: Partial<SiteDocument> = {},
  rows: readonly object[] = TRAINS,
) => {
  const doc = siteWith(children, more)
  assert.deepEqual(validateSite(doc, registry), [])
  const r = compilePage(doc, 'home', {
    registry,
    mode: 'live',
    data: { rows: { trains: rows as never } },
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r
}
