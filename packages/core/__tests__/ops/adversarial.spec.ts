import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  apply,
  memoryStore,
  plan,
  type BlockDef,
  type SiteDocument,
} from '../../src/index.ts'
import { diffAll } from '../../src/ops/diff.ts'
import { setBlockSetting } from '../../src/ops/blocks.ts'
import { setFonts } from '../../src/ops/site.ts'
import { API_VERSION, createRegistry } from '../../src/registry/index.ts'
import { node, sampleRegistry, siteWith, text } from '../kit.ts'

const reg = sampleRegistry()

test('multi-op batch atomicity: a failing second op leaves input document and memoryStore untouched', async () => {
  const initial = siteWith([text('t1', 'Hello')])
  const frozenBefore = structuredClone(initial)
  const store = memoryStore({ s: initial })

  // Op 0 mutates t1, Op 1 fails on unknown node
  const r1 = await apply(store, reg, {
    site: 's',
    baseRevision: 0,
    key: 'k-atomic-1',
    ops: [
      { op: 'setText', tree: { page: 'home' }, id: 't1', text: 'Changed' },
      { op: 'setText', tree: { page: 'home' }, id: 'missing', text: 'Nope' },
    ],
  })
  assert.equal(r1.ok, false)

  // Op 0 mutates t1, Op 1 fails final validation (duplicate page slug)
  const r2 = await apply(store, reg, {
    site: 's',
    baseRevision: 0,
    key: 'k-atomic-2',
    ops: [
      { op: 'setText', tree: { page: 'home' }, id: 't1', text: 'Changed' },
      { op: 'addPage', title: 'Dup', slug: '/' },
    ],
  })
  assert.equal(r2.ok, false)

  // Op 0 mutates t1, Op 1 is vetoed by allow
  const r3 = await apply(
    store,
    reg,
    {
      site: 's',
      baseRevision: 0,
      key: 'k-atomic-3',
      ops: [
        { op: 'setText', tree: { page: 'home' }, id: 't1', text: 'Changed' },
        { op: 'setSite', name: 'Vetoed' },
      ],
    },
    op =>
      op.op === 'setSite'
        ? { code: 'POLICY_VIOLATION', message: 'nope', rule: 'lock' }
        : undefined,
  )
  assert.equal(r3.ok, false)

  // Store revision must still be 0 and doc completely unchanged
  const head = await store.head('s')
  assert.ok('doc' in head)
  assert.equal(head.revision, 0)
  assert.deepEqual(head.doc, frozenBefore)
  assert.deepEqual(initial, frozenBefore)
})

test('apply revision conflicts and idempotency replay vs key conflict', async () => {
  const store = memoryStore({ s: siteWith([text('t1', 'Start')]) })
  const req = {
    site: 's',
    baseRevision: 0,
    key: 'idem-1',
    ops: [
      {
        op: 'setText' as const,
        tree: { page: 'home' } as const,
        id: 't1',
        text: 'Updated',
      },
    ],
  }
  const first = await apply(store, reg, req)
  assert.equal(first.ok, true)
  if (!first.ok) return
  assert.equal(first.revision, 1)

  // Exact same key + same request replays cached result without advancing revision
  const replay = await apply(store, reg, req)
  assert.deepEqual(replay, first)
  const head = await store.head('s')
  assert.ok('doc' in head && head.revision === 1)

  // Same key + different payload returns KEY_CONFLICT
  const conflict = await apply(store, reg, {
    ...req,
    ops: [
      {
        op: 'setText',
        tree: { page: 'home' },
        id: 't1',
        text: 'Different',
      },
    ],
  })
  assert.equal(conflict.ok, false)
  if (!conflict.ok) assert.equal(conflict.problems[0]!.code, 'KEY_CONFLICT')

  // New key with stale baseRevision returns REVISION_CONFLICT
  const stale = await apply(store, reg, {
    ...req,
    key: 'idem-2',
    baseRevision: 0,
  })
  assert.equal(stale.ok, false)
  if (!stale.ok) assert.equal(stale.problems[0]!.code, 'REVISION_CONFLICT')
})

test('prototype-polluting keys are refused across site and node operations including setFonts', () => {
  const doc = siteWith([text('t1', 'Hi')])
  const poison = JSON.parse('{"__proto__":{"polluted":true}}')
  const ctorPoison = JSON.parse('{"constructor":{"prototype":{"x":1}}}')

  // setFonts directly and through plan
  const f1 = setFonts(doc, reg, { op: 'setFonts', fonts: [poison] as never })
  assert.equal(f1.ok, false)
  if (!f1.ok) assert.equal(f1.problems[0]!.code, 'INVALID_OPERATION')

  const badOps: unknown[] = [
    { op: 'setFonts', fonts: [poison] },
    { op: 'setLook', look: poison },
    { op: 'setSite', languages: [ctorPoison] },
    { op: 'setSiteStyles', styles: { colors: [poison] } },
    { op: 'setValues', values: [poison] },
    { op: 'setBackends', backends: [poison] },
    { op: 'setOrigins', origins: poison },
    { op: 'setAgents', agents: poison },
    {
      op: 'setProps',
      tree: { page: 'home' },
      id: 't1',
      props: { extra: poison },
    },
    {
      op: 'setStyle',
      tree: { page: 'home' },
      id: 't1',
      layer: 'base',
      decl: poison,
    },
    {
      op: 'add',
      tree: { page: 'home' },
      parent: 'homeroot',
      index: 0,
      node: { kind: 'box', props: poison },
    },
  ]
  for (const op of badOps) {
    const res = plan(doc, reg, {
      site: 's',
      baseRevision: 0,
      key: 'k-proto',
      ops: [op as never],
    })
    assert.equal(res.ok, false, JSON.stringify(op))
    if (!res.ok) assert.equal(res.problems[0]!.code, 'INVALID_OPERATION')
  }
  assert.equal(({} as Record<string, unknown>).polluted, undefined)
})

test('plan + diffAll roundtrip reports exact created, changed and affected pages', () => {
  const doc = siteWith([node('b1', 'box', [text('t1', 'Old')])])
  const res = plan(doc, reg, {
    site: 's',
    baseRevision: 0,
    key: 'k-diff',
    ops: [
      { op: 'setText', tree: { page: 'home' }, id: 't1', text: 'New' },
      {
        op: 'add',
        tree: { page: 'home' },
        parent: 'b1',
        index: 1,
        node: { id: 't2', kind: 'text', props: { runs: [{ text: 'Added' }] } },
      },
    ],
  })
  assert.equal(res.ok, true, JSON.stringify(!res.ok && res.problems))
  if (!res.ok) return
  const d = diffAll(doc, res.doc)
  assert.deepEqual(res.pages, ['home'])
  assert.deepEqual(d.pages, ['home'])
  assert.deepEqual(d.trees[0]!.added, ['t2'])
  assert.deepEqual(
    d.trees[0]!.changed.map(c => c.id),
    ['t1'],
  )
})

test('setBlockSetting ignores key-order-only differences when reporting changed nodes', () => {
  const r = createRegistry()
  const block: BlockDef = {
    id: 'demo',
    name: 'Demo',
    category: 'content',
    version: 1,
    looks: [
      {
        id: 'plain',
        name: 'Plain',
        tree: {
          id: 'root',
          kind: 'box',
          name: 'Demo',
          slot: {},
          style: { base: { padding: 8, bg: 'bg' } },
        },
      },
    ],
    settings: [{ key: 'noop', label: 'Noop', type: 'switch', fn: 'flipKeys' }],
  }
  r.use({
    name: 'demo-plugin',
    version: 1,
    api: [API_VERSION],
    runs: ['build'],
    trust: 'declarative',
    blocks: [block],
    settingFns: {
      flipKeys: {
        read: () => true,
        apply: root => ({
          ...root,
          // Identical values, opposite key order
          style: { base: { bg: 'bg', padding: 8 } },
        }),
      },
    },
  })
  const doc: SiteDocument = siteWith([
    {
      id: 'b1',
      kind: 'box',
      name: 'Demo',
      slot: {},
      origin: { block: 'demo', look: 'plain', version: 1 },
      style: { base: { padding: 8, bg: 'bg' } },
    },
  ])
  const res = setBlockSetting(doc, r, {
    op: 'setBlockSetting',
    tree: { page: 'home' },
    id: 'b1',
    key: 'noop',
    value: true,
  })
  assert.equal(res.ok, true)
  if (res.ok) assert.deepEqual(res.changed, [])
})
