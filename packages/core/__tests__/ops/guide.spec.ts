import assert from 'node:assert/strict'
import { test } from 'node:test'
import { catalogue } from '../../src/ops/catalogue.ts'
import { GUIDE, TOOLS_GUIDE } from '../../src/ops/guide.ts'
import { kitRegistry, siteWith, text } from '../kit.ts'
import { counter, registryWith } from '../islandKit.ts'

const reg = kitRegistry()
const LIVE = ['setValues', 'setLiveSources', 'setLive', 'setGrants']
const read = (
  what: 'guide' | 'operations',
  doc = siteWith([text('t', 'Hi')]),
) => {
  const r = catalogue(reg, { what, site: { doc, revision: 0 } }) as {
    ok: true
    rows: string[]
  }
  assert.equal(r.ok, true)
  return r.rows
}

test('the tuned shape and composition sentences are the stage 3 wording', () => {
  const all = GUIDE.join('\n')
  for (const s of [
    'Plain stacked blocks read flat; alternate section backgrounds between bg, ink and brand, padding 80-120.',
    'A group holds up to 32 parts at slot {x,y,w,h} in its view; marks holds up to 256 primitives with repeat. label makes a shape an image; otherwise it is decoration.',
    'avoid an outline ring: a stroke is cut at the box edge',
    '(a band, a glow, a blob)',
    'Put a plain bg under it for text contrast.',
    'rotate 45 for diamond frames',
    'balance true so a heading never ends on one word',
    'so a heading never ends on one word), a muted lead below',
  ])
    assert.ok(all.includes(s), s)
})

test('a site without backends, live sources or values has no live operation rows in the guide or the operations list', () => {
  const g = read('guide').join('\n')
  for (const op of LIVE) {
    assert.ok(!g.includes(`${op} `), op)
    assert.ok(!read('operations').some(o => o.startsWith(`${op}(`)), op)
  }
})

test('each of backends, live sources and values brings the live rows back, before the last guide row', () => {
  for (const key of [
    { backends: [{ name: 'api', url: 'https://api.example.com' }] },
    { liveSources: [{ name: 'l', backend: 'api', path: '/x' }] },
    { values: [{ name: 'v', type: 'text', initial: '', keep: 'view' }] },
  ]) {
    const doc = { ...siteWith([text('t', 'Hi')]), ...key } as never
    const g = read('guide', doc)
    for (const op of LIVE) {
      assert.ok(
        g.some(r => r.startsWith(`${op} `)),
        op,
      )
      assert.ok(
        read('operations', doc).some(o => o.startsWith(`${op}(`)),
        op,
      )
    }
    assert.equal(g.at(-1), GUIDE.at(-1))
  }
})

test('a live operation is still found by id on a site without live data', () => {
  const r = catalogue(reg, {
    what: 'operations',
    id: 'setLive',
    site: { doc: siteWith([text('t', 'Hi')]), revision: 0 },
  }) as { ok: boolean }
  assert.equal(r.ok, true)
})

const HIDDEN = [...LIVE, 'setBackends', 'setOrigins']

test('setBackends and setOrigins are listed with the live operations, and every one of the six is found by id on a bare site', () => {
  const bare = siteWith([text('t', 'Hi')])
  assert.ok(
    HIDDEN.every(
      o => !read('operations', bare).some(r => r.startsWith(`${o}(`)),
    ),
  )
  const doc = {
    ...bare,
    backends: [{ name: 'api', url: 'https://api.example.com' }],
  } as never
  assert.ok(
    HIDDEN.every(o => read('operations', doc).some(r => r.startsWith(`${o}(`))),
  )
  for (const id of HIDDEN) {
    const r = catalogue(reg, {
      what: 'operations',
      id,
      site: { doc: bare, revision: 0 },
    })
    assert.equal(r.ok, true, id)
  }
})

test('the island kind is listed only when the registry has an island, and is found by id either way', () => {
  const kinds = (r: typeof reg) =>
    (catalogue(r, { what: 'kinds' }) as { rows: string[] }).rows
  assert.ok(!kinds(reg).some(k => k.startsWith('island(')))
  assert.ok(kinds(registryWith(counter())).some(k => k.startsWith('island(')))
  for (const r of [reg, registryWith(counter())])
    assert.equal(catalogue(r, { what: 'kinds', id: 'island' }).ok, true)
})

const TOOL_OPS = ['setAgents', 'setTool', 'setActs']
const bareDoc = () => siteWith([text('t', 'Hi')])
const withTool = () =>
  siteWith([{ ...text('t', 'Hi'), tool: { name: 'go', description: 'Goes.' } }])

test('a site without agents or a tool lists no tool operation, in the guide or the operations list', () => {
  for (const op of TOOL_OPS) {
    assert.ok(!read('guide', bareDoc()).join('\n').includes(`${op} `), op)
    assert.ok(
      !read('operations', bareDoc()).some(o => o.startsWith(`${op}(`)),
      op,
    )
    const r = catalogue(reg, {
      what: 'operations',
      id: op,
      site: { doc: bareDoc(), revision: 0 },
    })
    assert.equal(r.ok, true, op)
  }
})

test('agents or any tool brings the tool operations and one guide row, before the last row', () => {
  const header = bareDoc()
  header.header.tool = { name: 'go', description: 'Goes.' }
  for (const doc of [
    { ...bareDoc(), agents: { tools: true as const } },
    withTool(),
    header,
  ]) {
    const g = read('guide', doc)
    assert.equal(g.length, GUIDE.length + 1)
    assert.equal(g.at(-1), GUIDE.at(-1))
    assert.equal(g.at(-2), TOOLS_GUIDE[0])
    for (const op of TOOL_OPS) {
      assert.ok(g.at(-2)!.includes(`${op} `), op)
      assert.ok(
        read('operations', doc).some(o => o.startsWith(`${op}(`)),
        op,
      )
    }
  }
})
