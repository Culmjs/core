import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { createRegistry, emptySite, find } from '@culmjs/core'
import type { BlockDef } from '@culmjs/core'
import { READ_CAP, memoryStore } from '@culmjs/core/ops'
import { LOOK, STYLES } from '../../src/cli/blank.ts'
import { editSchema } from '../../src/mcp/json-authoring.ts'
import { createMcpServer } from '../../src/mcp/server.ts'
import { DEMO, DEMO_PLUGIN, demoTree } from '../../../core/__tests__/kit.ts'

// the shared demo block, written as data (no setting fn), with a second look
const DATA: BlockDef = {
  ...DEMO,
  settings: DEMO.settings.filter(x => x.fn === undefined),
}
const BLOCK: BlockDef = {
  ...DATA,
  looks: [...DEMO.looks, { id: 'wide', name: 'Wide', tree: demoTree() }],
}

const closers: (() => Promise<void>)[] = []
after(async () => {
  for (const c of closers) await c()
})

async function connect(
  withBlocks = true,
  extra: BlockDef[] = [],
  settingFns = DEMO_PLUGIN.settingFns,
) {
  const store = memoryStore({
    s: { ...emptySite('Ada', LOOK), styles: STYLES },
  })
  const registry = createRegistry()
  if (withBlocks)
    registry.use({ ...DEMO_PLUGIN, settingFns, blocks: [BLOCK, ...extra] })
  const server = createMcpServer({
    store,
    registry,
    site: 's',
    data: { rows: {} },
    jsonOps: true,
  })
  const [a, b] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'test', version: '0' })
  await Promise.all([server.connect(b), client.connect(a)])
  closers.push(() => client.close())
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = await client.callTool({ name, arguments: args })
    const text = (r.content as { text: string }[])[0]!.text
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { error: r.isError === true, json: JSON.parse(text) as any, text }
  }
  /** The node `id` of the stored site, searched in the home page and the header. */
  const stored = async (id: string, tree: 'home' | 'header' = 'home') => {
    const head = await store.head('s')
    if (!('doc' in head)) throw new Error('no site')
    const doc = head.doc
    const root = tree === 'header' ? doc.header : doc.pages[0]!.root
    return find(root, id)
  }
  return { call, stored, client }
}

test('compact insert: use, look, id and set make a block with that look and setting', async () => {
  const { call, stored } = await connect()
  const w = await call('write', {
    baseRevision: 0,
    ops: [
      {
        op: 'insert',
        use: 'demo',
        id: 'b1',
        look: 'wide',
        set: { heading: 'Hi' },
      },
    ],
  })
  assert.equal(w.error, false, w.text)
  const b = await stored('b1')
  assert.deepEqual(b?.origin, { block: 'demo', version: 1, look: 'wide' })
  const runs = (await stored('b1.title'))?.props?.runs as { text: string }[]
  assert.equal(runs[0]?.text, 'Hi')
})

test('compact insert: use without look takes the first look', async () => {
  const { call, stored } = await connect()
  const w = await call('write', {
    baseRevision: 0,
    ops: [{ op: 'insert', use: 'demo', id: 'b1' }],
  })
  assert.equal(w.error, false, w.text)
  assert.equal((await stored('b1'))?.origin?.look, 'default')
})

test('compact insert: an unknown block is refused at ops[0].use', async () => {
  const { call } = await connect()
  const w = await call('write', {
    baseRevision: 0,
    ops: [{ op: 'insert', use: 'nope' }],
  })
  assert.equal(w.error, true)
  assert.equal(w.json.problems[0].path, 'ops[0].use')
  assert.equal(
    w.json.problems[0].message,
    'Unknown block "nope". Send {op:"insert",node:{...}} to create a custom section.',
  )
})

test('compact insert: a block after removePage of its page is refused, and nothing commits', async () => {
  const { call } = await connect()
  const a = await call('write', {
    baseRevision: 0,
    ops: [{ op: 'addPage', page: 'about', title: 'About', slug: '/about' }],
  })
  assert.equal(a.error, false, a.text)
  const w = await call('write', {
    baseRevision: a.json.revision,
    page: 'about',
    ops: [
      { op: 'removePage', page: 'about' },
      { op: 'insert', use: 'demo', id: 'b1' },
    ],
  })
  assert.equal(w.error, true, w.text)
  assert.equal(w.json.problems[0].path, 'ops[1]')
  const f = await call('find', { query: 'about' })
  assert.match(f.text, /about/)
})

test('compact insert: node and use together are refused, naming both forms', async () => {
  const { call } = await connect()
  const w = await call('write', {
    baseRevision: 0,
    ops: [
      {
        op: 'insert',
        use: 'demo',
        node: { kind: 'column', id: 'x', children: [] },
      },
    ],
  })
  assert.equal(w.error, true)
  assert.equal(w.json.problems[0].path, 'ops[0]')
  assert.match(
    w.json.problems[0].message,
    /\{node\}.*\{use,look\?,id\?,set\?\}/,
  )
})

test('compact insert: a block on page header lands in the header tree', async () => {
  const { call, stored } = await connect()
  const w = await call('write', {
    baseRevision: 0,
    page: 'header',
    ops: [{ op: 'insert', use: 'demo', id: 'hb' }],
  })
  assert.equal(w.error, false, w.text)
  assert.equal((await stored('hb', 'header'))?.origin?.block, 'demo')
  assert.equal(await stored('hb', 'home'), undefined)
})

test('the write schema lists use, look, id and set on insert, with neither required, as node or use', () => {
  const insert = (
    editSchema(false, false, false, false, true).items.oneOf as {
      properties: Record<string, { const?: string }>
      required: string[]
      oneOf?: unknown
    }[]
  ).find(o => o.properties.op?.const === 'insert')!
  assert.deepEqual(
    ['use', 'look', 'id', 'set'].filter(k => !(k in insert.properties)),
    [],
  )
  assert.deepEqual(insert.required, ['op'])
  assert.equal(insert.oneOf, undefined)
})

test('compact insert: neither node nor use is refused', async () => {
  const { call } = await connect()
  const w = await call('write', { baseRevision: 0, ops: [{ op: 'insert' }] })
  assert.equal(w.error, true)
  assert.equal(w.json.problems[0].path, 'ops[0].node')
})

test('a registry with no blocks lists no use form and no block clause', async () => {
  const { client } = await connect(false)
  const write = (await client.listTools()).tools.find(t => t.name === 'write')!
  assert.ok(!JSON.stringify(write.inputSchema).includes('"use"'))
  assert.ok(!write.description!.includes('registered block'))
  const { client: withBlocks } = await connect()
  const w = (await withBlocks.listTools()).tools.find(t => t.name === 'write')!
  assert.ok(JSON.stringify(w.inputSchema).includes('"use"'))
  assert.ok(w.description!.includes('registered block'))
})

test('describe lists each block with its looks and setting keys', async () => {
  const { call } = await connect()
  const d = await call('describe')
  assert.equal(d.error, false, d.text)
  assert.deepEqual(d.json.blocks, [
    'Blocks (insert {use}):',
    'demo: looks default, wide; set heading, limit, hidenote',
  ])
  assert.ok(d.text.includes('Blocks (insert {use}):'))
})

test('describe with no blocks is the same reply, with no blocks section', async () => {
  const none = await (await connect(false)).call('describe')
  const some = await (await connect()).call('describe')
  assert.ok(!('blocks' in none.json))
  assert.ok(!none.text.includes('Blocks (insert'))
  // the block list is the only difference between the two replies
  delete some.json.blocks
  assert.equal(JSON.stringify(some.json), none.text)
})

test('describe with many blocks stays within the read cap, cutting the list last', async () => {
  const many = Array.from({ length: 3000 }, (_, i) => ({
    ...DATA,
    id: `block${i}`,
  }))
  const { call } = await connect(true, many)
  const d = await call('describe')
  assert.equal(d.error, false, d.text)
  assert.ok(d.text.length <= READ_CAP, `${d.text.length}`)
  assert.equal(d.json.cut, true)
  assert.equal(d.json.blocks[0], 'Blocks (insert {use}):')
})

// a block whose onInsert is plug-in code: the compact write never runs it
let codeCalls = 0
const CODE: BlockDef = {
  ...DEMO,
  id: 'coded',
  onInsert: () => {
    codeCalls++
    return demoTree()
  },
}

/** DEMO's setting fns, counting every read and apply. */
const counted = () => {
  const upper = DEMO_PLUGIN.settingFns!.upper!
  const n = { calls: 0 }
  const fns = {
    upper: {
      read: (r: Parameters<typeof upper.read>[0]) => {
        n.calls++
        return upper.read(r)
      },
      apply: (
        r: Parameters<typeof upper.apply>[0],
        v: Parameters<typeof upper.apply>[1],
      ) => {
        n.calls++
        return upper.apply(r, v)
      },
    },
  }
  return { n, fns }
}

test('compact insert: a block that runs plug-in code is refused before it runs, and describe does not list it', async () => {
  const { call } = await connect(true, [CODE])
  codeCalls = 0
  const w = await call('write', {
    baseRevision: 0,
    ops: [{ op: 'insert', use: 'coded', id: 'c1' }],
  })
  assert.equal(w.error, true, w.text)
  assert.equal(w.json.problems[0].path, 'ops[0].use')
  assert.match(w.json.problems[0].message, /plug-in code.*--full/)
  assert.equal(codeCalls, 0)
  const d = await call('describe', {})
  assert.ok(!JSON.stringify(d.json.blocks).includes('coded'), d.text)
})

test('a registry whose only blocks run plug-in code lists no use form', async () => {
  const registry = createRegistry()
  registry.use({ ...DEMO_PLUGIN, blocks: [CODE] })
  const server = createMcpServer({
    store: memoryStore({ s: { ...emptySite('Ada', LOOK), styles: STYLES } }),
    registry,
    site: 's',
    data: { rows: {} },
    jsonOps: true,
  })
  const [a, b] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'test', version: '0' })
  await Promise.all([server.connect(b), client.connect(a)])
  closers.push(() => client.close())
  const { tools } = await client.listTools()
  const write = tools.find(t => t.name === 'write')!
  assert.ok(!JSON.stringify(write.inputSchema).includes('"use"'))
  assert.ok(!write.description!.includes('registered block'))
})

test('--full: the ordered write still inserts a block that runs plug-in code', async () => {
  const registry = createRegistry()
  registry.use({ ...DEMO_PLUGIN, blocks: [BLOCK, CODE] })
  const server = createMcpServer({
    store: memoryStore({ s: { ...emptySite('Ada', LOOK), styles: STYLES } }),
    registry,
    site: 's',
    data: { rows: {} },
  })
  const [a, b] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'test', version: '0' })
  await Promise.all([server.connect(b), client.connect(a)])
  closers.push(() => client.close())
  const r = await client.callTool({
    name: 'write',
    arguments: {
      baseRevision: 0,
      ops: [{ op: 'insert', use: 'coded', id: 'c1' }],
    },
  })
  const text = (r.content as { text: string }[])[0]!.text
  assert.equal(r.isError === true, false, text)
})

test('compact update: a set on a coded block node this write introduced is refused before it runs', async () => {
  // the demo block with its `upper` fn setting, under another id
  const coded: BlockDef = { ...DEMO, id: 'upperdemo' }
  const tree = demoTree()
  const inner = {
    ...tree.children![0]!,
    id: 'inner',
    origin: { block: 'upperdemo', version: 1, look: 'default' },
  }
  const outer: BlockDef = {
    ...DATA,
    id: 'outer',
    settings: [
      {
        key: 'mode',
        label: 'Mode',
        type: 'select',
        options: [
          { label: 'Plain', value: 'plain' },
          { label: 'Nested', value: 'nested' },
        ],
        actions: [
          {
            do: 'choose',
            default: 'plain',
            options: {
              plain: {},
              nested: { write: { '$root.children': [inner] } },
            },
          },
        ],
      },
    ],
  }
  const { call } = await connect(true, [coded, outer])
  const w = await call('write', {
    baseRevision: 0,
    ops: [
      { op: 'insert', use: 'outer', id: 'o1', set: { mode: 'nested' } },
      { op: 'update', id: 'inner', set: { upper: 'x' } },
    ],
  })
  assert.equal(w.error, true, w.text)
  assert.equal(w.json.problems[0].path, 'ops[1].set')
  assert.match(w.json.problems[0].message, /plug-in code/)
})

test("compact update: reusing a removed node's id for a coded block node does not pass as already there", async () => {
  const coded: BlockDef = { ...DEMO, id: 'upperdemo' }
  const tree = demoTree()
  const inner = {
    ...tree.children![0]!,
    id: 'inner',
    origin: { block: 'upperdemo', version: 1, look: 'default' },
  }
  const outer: BlockDef = {
    ...DATA,
    id: 'outer',
    settings: [
      {
        key: 'mode',
        label: 'Mode',
        type: 'select',
        options: [
          { label: 'Plain', value: 'plain' },
          { label: 'Nested', value: 'nested' },
        ],
        actions: [
          {
            do: 'choose',
            default: 'plain',
            options: {
              plain: {},
              nested: { write: { '$root.children': [inner] } },
            },
          },
        ],
      },
    ],
  }
  const { n, fns } = counted()
  const { call } = await connect(true, [coded, outer], fns)
  const first = await call('write', {
    baseRevision: 0,
    ops: [
      { op: 'insert', node: { kind: 'column', id: 'inner', children: [] } },
    ],
  })
  assert.equal(first.error, false, first.text)
  const w = await call('write', {
    baseRevision: first.json.revision,
    ops: [
      { op: 'remove', id: 'inner' },
      { op: 'insert', use: 'outer', id: 'o1', set: { mode: 'nested' } },
      { op: 'update', id: 'inner', set: { upper: 'x' } },
    ],
  })
  assert.equal(w.error, true, w.text)
  assert.equal(w.json.problems[0].path, 'ops[2].set', w.text)
  assert.equal(n.calls, 0)
})

test('compact update: any set on a coded node already in the site is refused, and neither its read nor its apply runs', async () => {
  let calls = 0
  const upper = DEMO_PLUGIN.settingFns!.upper!
  const counting = {
    upper: {
      read: (root: Parameters<typeof upper.read>[0]) => {
        calls++
        return upper.read(root)
      },
      apply: (
        root: Parameters<typeof upper.apply>[0],
        v: Parameters<typeof upper.apply>[1],
      ) => {
        calls++
        return upper.apply(root, v)
      },
    },
  }
  const coded: BlockDef = { ...DEMO, id: 'upperdemo' }
  const inner = {
    ...demoTree(),
    id: 'inner',
    origin: { block: 'upperdemo', version: 1, look: 'default' },
  }
  const outer: BlockDef = {
    ...DATA,
    id: 'outer',
    settings: [
      {
        key: 'mode',
        label: 'Mode',
        type: 'select',
        options: [
          { label: 'Plain', value: 'plain' },
          { label: 'Nested', value: 'nested' },
        ],
        actions: [
          {
            do: 'choose',
            default: 'plain',
            options: {
              plain: {},
              nested: { write: { '$root.children': [inner] } },
            },
          },
        ],
      },
    ],
  }
  const { call } = await connect(true, [coded, outer], counting)
  const first = await call('write', {
    baseRevision: 0,
    ops: [{ op: 'insert', use: 'outer', id: 'o1', set: { mode: 'nested' } }],
  })
  assert.equal(first.error, false, first.text)
  const w = await call('write', {
    baseRevision: first.json.revision,
    ops: [{ op: 'update', id: 'inner', set: { upper: 'x' } }],
  })
  assert.equal(w.error, true, w.text)
  assert.equal(w.json.problems[0].path, 'ops[0].set')
  assert.equal(calls, 0)
  // a declarative key too: setting it reads the block's other settings, the fn one included
  const decl = await call('write', {
    baseRevision: first.json.revision,
    ops: [{ op: 'update', id: 'inner', set: { heading: 'Hi' } }],
  })
  assert.equal(decl.error, true, decl.text)
  assert.equal(decl.json.problems[0].path, 'ops[0].set')
  assert.equal(calls, 0)
})

test('compact update: a declarative set on a block with only onInsert commits, and onInsert does not run', async () => {
  let inserts = 0
  const only: BlockDef = {
    ...DATA,
    id: 'onlyinsert',
    onInsert: () => {
      inserts++
      return demoTree()
    },
  }
  const inner = {
    ...demoTree(),
    id: 'inner',
    origin: { block: 'onlyinsert', version: 1, look: 'default' },
  }
  const outer: BlockDef = {
    ...DATA,
    id: 'outer',
    settings: [
      {
        key: 'mode',
        label: 'Mode',
        type: 'select',
        options: [
          { label: 'Plain', value: 'plain' },
          { label: 'Nested', value: 'nested' },
        ],
        actions: [
          {
            do: 'choose',
            default: 'plain',
            options: {
              plain: {},
              nested: { write: { '$root.children': [inner] } },
            },
          },
        ],
      },
    ],
  }
  const { call } = await connect(true, [only, outer])
  const first = await call('write', {
    baseRevision: 0,
    ops: [{ op: 'insert', use: 'outer', id: 'o1', set: { mode: 'nested' } }],
  })
  assert.equal(first.error, false, first.text)
  const w = await call('write', {
    baseRevision: first.json.revision,
    ops: [{ op: 'update', id: 'inner', set: { heading: 'Hi' } }],
  })
  assert.equal(w.error, false, w.text)
  assert.equal(inserts, 0)
})
