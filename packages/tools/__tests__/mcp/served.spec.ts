import test, { after } from 'node:test'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { createRegistry, emptySite, type Data } from '@culmjs/core'
import { memoryStore } from '@culmjs/core/ops'
import starter, { LOOK, STYLES } from '@culmjs/starter'
import { createMcpServer, servedText } from '../../src/mcp/server.ts'
import { JSON_GUIDE, MCP_POINTER } from '../../src/mcp/json-authoring.ts'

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

// the `describe {}` reply of the test site, characters (the guide is JSON-escaped inside it; the outline is the empty site's header, footer and home)
const DESCRIBE_REPLY = 3236
const NAME = 'Zorbquux Bakery'
const ID = 'site-id-q7x'

/** A compact server over a folder-like stub, so all 7 tools are offered. */
async function connect(
  name = NAME,
  more: Partial<Parameters<typeof createMcpServer>[0]> = {},
  doc: object = {},
) {
  const registry = createRegistry()
  registry.use(starter)
  const server = createMcpServer({
    store: memoryStore({
      [ID]: { ...emptySite(name, LOOK), styles: STYLES, ...doc },
    }),
    registry,
    site: ID,
    data,
    jsonOps: true,
    ...more,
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

const describeReply = async (client: Client) =>
  (
    (await call(client, 'describe')).content as { type: string; text: string }[]
  )[0]!.text

test('pointer_only: the compact instructions are the pointer, at most 200 characters, naming describe and write', async () => {
  const client = await connect()
  assert.equal(client.getInstructions(), MCP_POINTER)
  assert.ok(MCP_POINTER.length <= 200, `${MCP_POINTER.length}`)
  assert.match(MCP_POINTER, /\bdescribe\b/)
  assert.match(MCP_POINTER, /\bwrite\b/)
  assert.doesNotMatch(MCP_POINTER, /first/i, 'it must not order the agent')
})

test('guide_once: the shorthand sentence is served once, in the describe reply', async () => {
  const client = await connect()
  const all = [
    client.getInstructions() ?? '',
    ...(await client.listTools()).tools.map(t => t.description ?? ''),
    await describeReply(client),
  ].join('\n')
  const sentence = 'Visuals: shape accepts compact shorthands'
  assert.equal(all.split(sentence).length - 1, 1)
})

test('guide_whole: describe returns every sentence of the guide, and the reply carries the reading note', async () => {
  const client = await connect()
  const r = JSON.parse(await describeReply(client))
  assert.equal(r.guide, JSON_GUIDE)
  for (const sentence of JSON_GUIDE.split('. '))
    assert.ok(r.guide.includes(sentence), sentence)
  assert.ok(
    JSON_GUIDE.includes(
      'Every reply is one JSON text in content[0].text; read that, not the whole result.',
    ),
  )
  assert.deepEqual(Object.keys(r).slice(0, 2), ['cut', 'revision'])
  assert.ok(
    Object.keys(r).indexOf('guide') > Object.keys(r).indexOf('pages'),
    'guide follows pages',
  )
})

test('guide_never_cut: a site with many pages loses pages from the describe reply, not the guide', async () => {
  const site = { ...emptySite(NAME, LOOK), styles: STYLES }
  const home = site.pages[0]!
  site.pages = Array.from({ length: 4000 }, (_, i) => ({
    ...home,
    id: `page${i}`,
    slug: `/page-number-${i}`,
  }))
  const registry = createRegistry()
  registry.use(starter)
  const server = createMcpServer({
    store: memoryStore({ [ID]: site }),
    registry,
    site: ID,
    data,
    jsonOps: true,
  })
  const [a, b] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'test', version: '0' })
  await Promise.all([server.connect(b), client.connect(a)])
  closers.push(() => client.close())
  const r = JSON.parse(await describeReply(client))
  assert.equal(r.guide, JSON_GUIDE)
  assert.ok(r.pages.length < 4000, `${r.pages.length}`)
})

test('each_text_under_2000: instructions and every tool description are at most 2,000 characters', async () => {
  for (const live of [false, true]) {
    const client = await connect(NAME, {}, live ? { values: [{}] } : {})
    assert.ok((client.getInstructions() ?? '').length <= 2000)
    for (const t of (await client.listTools()).tools)
      assert.ok((t.description ?? '').length <= 2000, t.name)
  }
})

const sha = (text: string) => createHash('sha256').update(text).digest('hex')
// Taken at 6293901 from a clean checkout (`full` again when its write schema gained `tool`): JSON.stringify([tools/list tools, instructions]) of a folder-like server.
const OTHER_PROFILES = {
  full: '3e0a3df867060709a83d43cff809dbb2d4d426fa6b53a11880ea738786e1593a',
  sections: '7efcd42ee14d556dc0d59b1dcf00f10399b168d382437d27aec1b3ded1c35cfc',
}
test('other_profiles_unchanged: the --full and --sections instructions and tools/list match their bytes at 6293901', async () => {
  for (const [name, more] of [
    ['full', { jsonOps: false }],
    ['sections', { jsonOps: true, sections: true }],
  ] as const) {
    const registry = createRegistry()
    registry.use(starter)
    const server = createMcpServer({
      store: memoryStore({ s: { ...emptySite('Ada', LOOK), styles: STYLES } }),
      registry,
      site: 's',
      data,
      addPackage: async () => {
        throw new Error('not called')
      },
      ...more,
    })
    const [a, b] = InMemoryTransport.createLinkedPair()
    const client = new Client({ name: 'test', version: '0' })
    await Promise.all([server.connect(b), client.connect(a)])
    closers.push(() => client.close())
    assert.equal(sha(await served(client)), OTHER_PROFILES[name], name)
  }
})

test('served_budget: the characters served to an agent match the pinned numbers; each later task lowers the pin it changes', async () => {
  const client = await connect()
  const s = servedText({
    tools: (await client.listTools()).tools,
    instructions: client.getInstructions() ?? '',
  })
  // Measured at Task 6 (Task 4: codexListing 6907, write 803, describe 118; Task 5: 7087, 966, 135; Task 6: 7208, 1037, 185; `tool`: 7292, 1043, 185), a site with no live data and `add_package` offered. At 6293901 it was instructions 2528, codexListing 23791.
  assert.deepEqual(s, {
    instructions: 116,
    perTool: {
      describe: { description: 185, schema: 156 },
      write: { description: 1043, schema: 3252 },
      find: { description: 132, schema: 239 },
      measure: { description: 139, schema: 269 },
      build: { description: 63, schema: 61 },
      add_package: { description: 241, schema: 105 },
      render: { description: 187, schema: 394 },
    },
    codexListing: 7292,
  })
  // the one place the guide is read: the `describe {}` reply, a tool result
  assert.equal((await describeReply(client)).length, DESCRIBE_REPLY)
})

test('first_write_facts: the write description says what a first write needs, and describe says it holds the guide', async () => {
  const tools = (await (await connect()).listTools()).tools
  const text = (name: string) => tools.find(t => t.name === name)!.description!
  assert.match(text('describe'), /^Authoring guide, /)
  assert.match(text('describe'), /section outline \(as find with no filters\)/)
  const write = text('write')
  assert.match(write, /One write edits one page/)
  assert.match(write, /page:"header"\|"footer" for chrome/)
  assert.match(write, /header\.\*, footer\.\*/)
  assert.match(write, /Give addPage a page id and write to it/)
  assert.match(
    write,
    /Ids are site-wide: prefix with the page id \(abouthero\)/,
  )
  assert.match(
    write,
    /theme\.value keys: brand, ink, bg, headingFont, bodyFont, corners \(px number or "square"\), dark\./,
  )
})
