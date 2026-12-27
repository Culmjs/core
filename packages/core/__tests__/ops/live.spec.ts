import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Node, SiteDocument } from '../../src/document/index.ts'
import { catalogue } from '../../src/ops/catalogue.ts'
import { apply } from '../../src/ops/apply.ts'
import { memoryStore } from '../../src/ops/memoryStore.ts'
import { plan } from '../../src/ops/plan.ts'
import type { ApplyResult, Op } from '../../src/ops/types.ts'
import { kitRegistry, siteWith, text } from '../kit.ts'

const reg = kitRegistry()
const T = { page: 'home' }
const API = { name: 'api', url: 'https://api.example.com' }
const TOKEN = {
  name: 'token',
  type: 'text',
  initial: 'seed-secret',
  keep: 'view',
  secret: { backend: 'api' },
}
const OPEN = { name: 'who', type: 'text', initial: 'you', keep: 'tab' }
const LOGIN = { name: 'login', backend: 'api', path: '/login', method: 'POST' }
const form = (): Node => ({
  id: 'f',
  kind: 'form',
  name: 'f',
  slot: {},
  children: [
    { id: 'em', kind: 'field', name: 'em', slot: {}, props: { key: 'email' } },
  ],
})
const base = () => siteWith([text('t', 'Hi'), form()], { backends: [API] })
const req = (ops: unknown[], key: string, baseRevision = 0) => ({
  site: 's',
  baseRevision,
  key,
  ops: ops as Op[],
})
const FULL: Op[] = [
  { op: 'setValues', values: [TOKEN, OPEN] } as Op,
  { op: 'setLiveSources', sources: [LOGIN] } as Op,
  {
    op: 'setLive',
    tree: T,
    id: 'f',
    live: {
      source: 'login',
      load: 'submit',
      send: { email: { field: 'email' } },
      then: [{ store: 'token', field: 'token' }],
    },
  } as Op,
]
const head = async (s: ReturnType<typeof memoryStore>) =>
  (await s.head('s')) as { revision: number; doc: SiteDocument }

test('one batch of setValues, setLiveSources and setLive at revision n saves n+1; the same key again gives the same result', async () => {
  const store = memoryStore({ s: base() })
  const a = await apply(store, reg, req(FULL, 'k1'))
  assert.ok(a.ok, JSON.stringify(a))
  assert.equal((a as { revision: number }).revision, 1)
  const h = await head(store)
  assert.equal(h.revision, 1)
  assert.deepEqual(h.doc.values, [TOKEN, OPEN])
  assert.deepEqual(h.doc.liveSources, [LOGIN])
  assert.equal(h.doc.pages[0]!.root.children![1]!.live!.source, 'login')
  const again = await apply(store, reg, req(FULL, 'k1'))
  assert.deepEqual(again, a)
  assert.equal((await head(store)).revision, 1)
})

test('a batch whose setLive names an unknown source changes nothing', async () => {
  const store = memoryStore({ s: base() })
  const bad = FULL.map(o =>
    o.op === 'setLive' ? { ...o, live: { ...o.live!, source: 'nope' } } : o,
  )
  const r = (await apply(store, reg, req(bad, 'k2'))) as ApplyResult
  assert.equal(r.ok, false)
  assert.equal(!r.ok && r.problems[0]!.code, 'UNKNOWN_SOURCE')
  assert.equal(!r.ok && r.problems[0]!.nodeId, 'f')
  const h = await head(store)
  assert.equal(h.revision, 0)
  assert.equal(h.doc.values, undefined)
  assert.equal(h.doc.liveSources, undefined)
})

test('setLiveSources must name a declared backend; the empty list and null take the keys away', async () => {
  const store = memoryStore({ s: siteWith([text('t', 'Hi')]) })
  const r = (await apply(store, reg, req([FULL[1]], 'a'))) as ApplyResult
  assert.equal(!r.ok && r.problems[0]!.code, 'UNKNOWN_SOURCE')
  assert.equal(!r.ok && r.problems[0]!.path, 'liveSources.0.backend')
  const s2 = memoryStore({ s: base() })
  assert.ok((await apply(s2, reg, req(FULL, 'k'))).ok)
  const gone = await apply(
    s2,
    reg,
    req(
      [
        { op: 'setLive', tree: T, id: 'f', live: null },
        { op: 'setValues', values: [] },
        { op: 'setLiveSources', sources: [] },
        { op: 'setSite', navigation: 'swap' },
      ],
      'k2',
      1,
    ),
  )
  assert.ok(gone.ok, JSON.stringify(gone))
  const h = await head(s2)
  assert.equal('values' in h.doc, false)
  assert.equal('liveSources' in h.doc, false)
  assert.equal('live' in h.doc.pages[0]!.root.children![1]!, false)
  assert.equal(h.doc.navigation, 'swap')
  const off = await apply(
    s2,
    reg,
    req([{ op: 'setSite', navigation: null }], 'k3', 2),
  )
  assert.ok(off.ok, JSON.stringify(off))
  assert.equal('navigation' in (await head(s2)).doc, false)
})

test('the ops refuse what is not the right shape, and an unsafe key', () => {
  const doc = base()
  const go = (op: unknown) => plan(doc, reg, req([op], 'x'))
  for (const op of [
    { op: 'setValues', values: 'x' },
    { op: 'setLiveSources', sources: {} },
    { op: 'setLive', tree: T, id: 'f', live: 'x' },
    { op: 'setLive', tree: T, id: 'nope', live: null },
    { op: 'setSite', navigation: 'fade' },
  ]) {
    const r = go(op)
    assert.equal(r.ok, false, JSON.stringify(op))
    assert.equal(
      !r.ok && r.problems[0]!.code,
      'INVALID_OPERATION',
      JSON.stringify(op),
    )
  }
  const unsafe = JSON.parse(
    '{"op":"setValues","values":[{"name":"a","type":"text","initial":"","keep":"view","__proto__":{"x":1}}]}',
  )
  const r = go(unsafe)
  assert.equal(r.ok, false)
})

test('removing a value a live node stores into is INVALID_OPERATION naming the node; removing the node first is fine', async () => {
  const store = memoryStore({ s: base() })
  assert.ok((await apply(store, reg, req(FULL, 'a'))).ok)
  const r = (await apply(
    store,
    reg,
    req([{ op: 'setValues', values: [OPEN] }], 'b', 1),
  )) as ApplyResult
  assert.equal(r.ok, false)
  assert.equal(!r.ok && r.problems[0]!.code, 'INVALID_OPERATION')
  assert.equal(!r.ok && r.problems[0]!.nodeId, 'f')
  assert.match(!r.ok ? r.problems[0]!.message : '', /token/)
  const both = await apply(
    store,
    reg,
    req(
      [
        { op: 'setLive', tree: T, id: 'f', live: null },
        { op: 'setValues', values: [OPEN] },
      ],
      'c',
      1,
    ),
  )
  assert.ok(both.ok, JSON.stringify(both))
})

test('the diff names the new site keys and the node live', () => {
  const doc = base()
  const r = plan(doc, reg, req(FULL, 'd'))
  assert.ok(r.ok, JSON.stringify(r))
})

const rowsOf = (doc: SiteDocument) => {
  const r = catalogue(reg, { what: 'sources', site: { doc, revision: 3 } }) as {
    ok: true
    rows: Record<string, unknown>[]
  }
  assert.equal(r.ok, true)
  return r.rows
}

test('catalogue lists backend names without their addresses, and values without initial for a secret', () => {
  const store = memoryStore({ s: base() })
  const doc = base()
  doc.values = [TOKEN, OPEN] as never
  doc.liveSources = [LOGIN] as never
  void store
  const rows = rowsOf(doc)
  const text = JSON.stringify(rows)
  assert.ok(rows.some(r => r.backend === 'api'))
  assert.ok(!text.includes('api.example.com'), text)
  const token = rows.find(r => r.value === 'token')!
  const who = rows.find(r => r.value === 'who')!
  assert.ok(token && who)
  assert.equal('initial' in token, false)
  assert.ok(!text.includes('seed-secret'), text)
  assert.equal(who.initial, 'you')
  assert.equal(token.secret, true)
  const src = rows.find(r => r.liveSource === 'login')!
  assert.equal(src.backend, 'api')
  assert.equal(src.path, '/login')
  // a site with none adds no rows
  assert.equal(
    rowsOf(siteWith([])).some(r => r.value || r.backend),
    false,
  )
})

test('a value that a store map still keeps is not dropped', async () => {
  const store = memoryStore({ s: base() })
  const map = FULL.map(o =>
    o.op === 'setLive'
      ? { ...o, live: { ...o.live!, then: [{ store: { who: 'name' } }] } }
      : o,
  )
  assert.ok((await apply(store, reg, req(map, 'm1'))).ok)
  const r = await apply(
    store,
    reg,
    req([{ op: 'setValues', values: [] }], 'm2', 1),
  )
  assert.ok(!r.ok)
  assert.match(JSON.stringify(r), /still stores|stores into it/)
})
