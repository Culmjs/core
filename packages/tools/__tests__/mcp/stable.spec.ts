import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parse } from 'jsonc-parser'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import {
  API_VERSION,
  createRegistry,
  emptySite,
  type BlockDef,
  type Data,
} from '@culmjs/core'
import { memoryStore } from '@culmjs/core/ops'
import { LOOK } from '../../src/cli/blank.ts'
import { createMcpServer } from '../../src/mcp/server.ts'
import chrome from '../fixtures/chrome-pkg/index.js'

const data: Data = { rows: {} }
const siteBlocks = ['cards', 'hero', 'top'].map(name => {
  const block = parse(
    readFileSync(
      new URL(`../fixtures/site-basic/blocks/${name}.json`, import.meta.url),
      'utf8',
    ),
  )
  delete block.$schema
  return block as BlockDef
})
/** `chrome-pkg` and the three blocks of site-basic. */
function fixtureRegistry() {
  const registry = createRegistry()
  registry.use(chrome)
  registry.use({
    name: 'local',
    version: 1,
    api: [API_VERSION],
    runs: ['build'],
    trust: 'declarative',
    blocks: siteBlocks,
  })
  return registry
}
async function connect() {
  const registry = fixtureRegistry()
  const store = memoryStore({ s: emptySite('Ada', LOOK) })
  const server = createMcpServer({ store, registry, site: 's', data })
  const [a, b] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'test', version: '0' })
  await Promise.all([server.connect(b), client.connect(a)])
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = await client.callTool({ name, arguments: args })
    return (r.content as { text: string }[])[0]!.text
  }
  return { client, call }
}

test('tools/list is byte-identical between two calls and between two servers', async () => {
  const a = await connect()
  const b = await connect()
  const one = JSON.stringify(await a.client.listTools())
  assert.equal(JSON.stringify(await a.client.listTools()), one)
  assert.equal(JSON.stringify(await b.client.listTools()), one)
})

test('each catalogue list reply is byte-identical at revisions 0 and 1 of a site whose first page did not change; the fixture blocks list is at most 1,500 characters', async () => {
  const { call } = await connect()
  const before = {} as Record<string, string>
  for (const what of [
    'guide',
    'kinds',
    'operations',
    'recipes',
    'blocks',
    'sources',
  ])
    before[what] = await call('catalogue', { what })
  assert.ok(before.blocks!.length <= 1500, `${before.blocks!.length}`)
  assert.equal(before.blocks!.length, 602)
  const r = JSON.parse(
    await call('apply', {
      baseRevision: 0,
      key: 'k1',
      ops: [{ op: 'setSite', name: 'Other' }],
    }),
  )
  assert.equal(r.revision, 1)
  for (const what of Object.keys(before))
    assert.equal(await call('catalogue', { what }), before[what], what)
})

// Ruled 29 November 2026 (stage 7a): the cap on the whole first read is 11,500 characters.
test('the five list replies guide, kinds, operations, recipes and blocks on the fixture registry total at most 11,500 characters', async () => {
  const { call } = await connect()
  let total = 0
  for (const what of ['guide', 'kinds', 'operations', 'recipes', 'blocks'])
    total += (await call('catalogue', { what })).length
  assert.ok(total <= 11500, `${total}`)
  // 98 more than before beta.11: setSite takes `redirects`, a page `group` and `search`, and a menu lists pages in three more ways; 23 for the settings of forms, won back by shorter type names; 66 fewer, with the layers of a style written without quotes
  // beta.11: setSite names hideEmails, print and the word all, setSiteStyles names links
  // and setMotion takes a list, a video `autoplay` and `playing`: 28 more; the legend is written without spaces, and V says less
  assert.equal(total, 10_510)
})

test('the tools README states the real tool counts', async () => {
  const count = async (jsonOps: boolean, sections = false) => {
    const registry = fixtureRegistry()
    const server = createMcpServer({
      store: memoryStore({ s: emptySite('Ada', LOOK) }),
      registry,
      site: 's',
      data,
      jsonOps,
      sections,
    })
    const [a, b] = InMemoryTransport.createLinkedPair()
    const client = new Client({ name: 'test', version: '0' })
    await Promise.all([server.connect(b), client.connect(a)])
    return (await client.listTools()).tools.length
  }
  const readme = readFileSync(
    new URL('../../README.md', import.meta.url),
    'utf8',
  )
  assert.match(readme, new RegExp(`serve ${await count(true)} JSON tools`))
  assert.match(readme, new RegExp(`all ${await count(false)} tools`))
  assert.match(
    readme,
    new RegExp(`--sections serves ${await count(true, true)} tools`),
  )
})

test('the tools README lists every export, and how many', async () => {
  const names = Object.keys(await import('../../src/index.ts'))
  const readme = readFileSync(
    new URL('../../README.md', import.meta.url),
    'utf8',
  )
  const line = readme.match(/^`@culmjs\/tools` exports (\w+) names: .*$/m)!
  assert.equal(line[1], 'thirteen')
  assert.equal(names.length, 13)
  for (const n of names) assert.ok(line[0].includes(`\`${n}\``), n)
})
