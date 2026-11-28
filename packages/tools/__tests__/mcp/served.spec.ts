import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { createRegistry, emptySite, type Data } from '@culmjs/core'
import { memoryStore } from '@culmjs/core/ops'
import starter, { LOOK, STYLES } from '@culmjs/starter'
import { createMcpServer, servedText } from '../../src/mcp/server.ts'

const data: Data = { rows: {} }
const closers: (() => Promise<void>)[] = []
after(async () => {
  for (const c of closers) await c()
})

/** A browser whose pages hold nothing past the screen edge: enough for `measure` to run. */
const fakeBrowser = () => {
  let serve: ((url: string) => Promise<unknown>) | undefined
  const page = {
    close: async () => {},
    blocked: [] as string[],
    errors: [] as string[],
    setViewport: async () => {},
    setScheme: async () => {},
    setReducedMotion: async () => {},
    setTouch: async () => {},
    tab: async () => {},
    setScripts: async () => {},
    unblock: async () => {},
    answer: async (f: typeof serve) => {
      serve = f
    },
    goto: async (url: string) => {
      await serve?.(url)
      return { ok: true }
    },
    screenshot: async () => new Uint8Array(),
    evaluate: async (expr: string) => {
      const m = /\)\(document, window, (\d+)\)$/.exec(expr)
      if (m)
        return {
          width: +m[1]!,
          docWidth: +m[1]!,
          nodes: [],
          wide: [],
        }
      return expr.includes('fonts.ready') ? true : []
    },
  }
  return {
    version: 'Fake/1',
    newPage: async () => page,
    close: async () => {},
  }
}

const NAME = 'Zorbquux Bakery'
const ID = 'site-id-q7x'

/** A compact server over a folder-like stub, so all 7 tools are offered. */
async function connect(name = NAME) {
  const registry = createRegistry()
  registry.use(starter)
  const server = createMcpServer({
    store: memoryStore({ [ID]: { ...emptySite(name, LOOK), styles: STYLES } }),
    registry,
    site: ID,
    data,
    jsonOps: true,
    browser: fakeBrowser() as never,
    addPackage: async () => {
      throw new Error('not called')
    },
    build: async () => ({
      ok: true,
      manifest: { pages: [], scripts: [], styles: [] } as never,
    }),
  })
  const [a, b] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'test', version: '0' })
  await Promise.all([server.connect(b), client.connect(a)])
  closers.push(() => client.close())
  return client
}

const call = (client: Client, name: string, args = {}) =>
  client.callTool({ name, arguments: args })
const served = async (client: Client) =>
  JSON.stringify([(await client.listTools()).tools, client.getInstructions()])

test('compact_bytes_stable: tools/list and instructions are byte-identical between calls, servers and revisions', async () => {
  const a = await connect()
  const b = await connect()
  const one = await served(a)
  assert.equal(await served(a), one, 'second call')
  assert.equal(await served(b), one, 'second server')
  const w = await call(a, 'write', {
    baseRevision: 0,
    page: 'home',
    ops: [{ op: 'insert', node: { kind: 'text', id: 't', text: 'Hi' } }],
  })
  assert.equal(w.isError, undefined, JSON.stringify(w.content))
  assert.equal(await served(a), one, 'revision 1')
})

test('compact_bytes_free_of_state: the served texts hold no site name, revision or site id', async () => {
  const text = await served(await connect())
  assert.ok(!text.includes(NAME), 'site name')
  assert.ok(!text.includes(ID), 'site id')
  assert.doesNotMatch(text, /revision \d|"revision":\d|\brevision=\d/i)
})

test('no_structured_content: no tool has an outputSchema and no reply carries structuredContent', async () => {
  const client = await connect()
  for (const t of (await client.listTools()).tools)
    assert.equal(t.outputSchema, undefined, t.name)
  const w = await call(client, 'write', {
    baseRevision: 0,
    page: 'home',
    ops: [{ op: 'insert', node: { kind: 'text', id: 't', text: 'Hi' } }],
  })
  for (const [name, r] of [
    ['describe', await call(client, 'describe')],
    ['find', await call(client, 'find')],
    ['write', w],
    ['measure', await call(client, 'measure')],
    ['build', await call(client, 'build')],
  ] as const) {
    assert.equal(r.isError, undefined, `${name} ${JSON.stringify(r.content)}`)
    assert.equal(r.structuredContent, undefined, name)
  }
})

test('served_budget: the characters served to an agent match the pinned numbers; each later task lowers the pin it changes', async () => {
  const client = await connect()
  const s = servedText({
    tools: (await client.listTools()).tools,
    instructions: client.getInstructions() ?? '',
  })
  // Measured at 6293901, a site with no live data and `add_package` offered.
  assert.deepEqual(s, {
    instructions: 2528,
    perTool: {
      describe: { description: 118, schema: 156 },
      write: { description: 803, schema: 3174 },
      find: { description: 132, schema: 239 },
      measure: { description: 139, schema: 269 },
      build: { description: 63, schema: 61 },
      add_package: { description: 241, schema: 105 },
      render: { description: 187, schema: 394 },
    },
    codexListing: 23791,
  })
})
