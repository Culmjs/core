// The boxes a visitor has to tick ("I agree"), as the replies of a folder site tell them.
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { parse } from 'jsonc-parser'
import { copyFixture } from '../fixtures.ts'
import { folderMcpOptions } from '../../src/cli/main.ts'
import { openProject } from '../../src/folder/project.ts'
import { createMcpServer } from '../../src/mcp/server.ts'
import { connectClient } from './serve.ts'

type Obj = Record<string, unknown>
const slot = { grow: 0, align: 'stretch' }
const block = (id: string, kind: string, more: Obj): Obj => ({
  ...{ id, kind, name: id, slot },
  ...more,
})
const box = (id: string, props: Obj = {}, more: Obj = {}) =>
  block(id, 'field', {
    props: {
      ...{ label: 'I agree', name: 'subject', input: 'checkbox' },
      ...{ required: true, ...props },
    },
    ...more,
  })
const form = (...children: Obj[]) => block('fm', 'form', { children })
const ABOUT = { page: 'about' }
const add = (node: Obj, tree: unknown = ABOUT, parent = 'aboutroot') => ({
  ...{ op: 'add', tree, parent, index: 0, node },
})
const gone = (page: string, had = '1 box', has = 'none') =>
  `Page "${page}" had ${had} a visitor must tick and has ${has} now. Not found: "I agree" (id "ok").`

/** The folder over MCP: each call is made on the revision before and gives its warning. */
async function folder(jsonOps: boolean) {
  const dir = await copyFixture('site-basic')
  const options = await folderMcpOptions(
    dir,
    await openProject(dir),
    undefined,
    undefined,
    { local: true },
  )
  const reads = { get: 0, snapshot: 0 }
  // the getters of the options (`data`) stay getters
  const counted = Object.create(options, {
    jsonOps: { value: jsonOps },
    store: {
      value: {
        ...options.store,
        get: (site: string, n: number) => (
          reads.get++,
          options.store.get(site, n)
        ),
      },
    },
    snapshot: {
      value: (h: Parameters<typeof options.snapshot>[0]) => (
        reads.snapshot++,
        options.snapshot(h)
      ),
    },
  }) as Parameters<typeof createMcpServer>[0]
  const call = await connectClient(createMcpServer(counted))
  let revision = (await call(jsonOps ? 'find' : 'describe')).json
    .revision as number
  return {
    dir,
    reads,
    at: () => revision,
    send: async (name: string, args: Obj): Promise<string> => {
      const r = await call(name, { baseRevision: revision, ...args })
      assert.equal(r.error, false, JSON.stringify(r.json))
      revision = r.json.revision
      return r.json.warning ?? ''
    },
  }
}

test('restore says that a box is gone when the older revision has no field, or not its page', async () => {
  const { at, send } = await folder(false)
  let n = 0
  const apply = (...ops: Obj[]) => send('apply', { key: `k${n++}`, ops })
  const back = (to: number) => send('restore', { key: `k${n++}`, to })
  const plain = at()
  await apply(add(form(box('ok'))))
  const boxed = at()
  assert.equal(await back(plain), gone('about'))
  assert.equal(await back(boxed), '')
  await back(plain)
  const page = { op: 'addPage', page: 'two', title: 'Two', slug: '/two' }
  await apply(page)
  await send('write', {
    page: 'two',
    json: { kind: 'column', children: [form(box('ok'))] },
  })
  assert.equal(await back(plain), gone('two'))
})

test('a page that goes with a box a person let go is told when the box is elsewhere without its tick', async () => {
  for (const [required, want] of [
    [
      false,
      '"I agree" (id "ok") on page "about": a visitor had to tick this box, and need not now.',
    ],
    [true, ''],
  ] as const) {
    const { send } = await folder(false)
    const free = (props: Obj) => ({
      ...form(box('ok', props)),
      required: false,
    })
    await send('apply', { key: 'a', ops: [add(free({}))] })
    const said = await send('apply', {
      key: 'b',
      ops: [
        { op: 'removePage', page: 'about' },
        add(free({ required }), { page: 'home' }, 'homeroot'),
      ],
    })
    assert.equal(said, want)
  }
})

test('a list drawn from a data file is compared with its rows', async () => {
  const list = (props: Obj = {}, max = 6) =>
    block('ls', 'list', {
      repeat: { source: 'menu', max },
      children: [block('one', 'column', { children: [box('ok', props)] })],
    })
  const inside = (l: Obj) => form(block('in', 'column', { children: [l] }))
  const full = await folder(false)
  await full.send('apply', { key: 'a', ops: [add(inside(list()))] })
  const fewer = { op: 'replace', tree: ABOUT, id: 'ls' }
  const { id: _, name: _n, slot: _s, ...less } = list({}, 2)
  assert.ok(
    (
      await full.send('apply', { key: 'b', ops: [{ ...fewer, node: less }] })
    ).startsWith(gone('about', '4 boxes', '2')),
  )
  const compact = await folder(true)
  const { slot: _x, ...node } = inside(list())
  void [_, _n, _s, _x]
  await compact.send('write', {
    page: 'about',
    ops: [{ op: 'insert', node }],
  })
  assert.equal(
    await compact.send('write', {
      page: 'about',
      ops: [{ op: 'update', id: 'ok', props: { required: false } }],
    }),
    '"I agree" (id "ok") on page "about": a visitor had to tick these 4 boxes, and need not now.',
  )
})

test('a data file changed by hand between two writes is seen, and a write reads nothing twice', async () => {
  const list = block('ls', 'list', {
    repeat: { source: 'menu', max: 6 },
    children: [block('one', 'column', { children: [box('ok')] })],
  })
  const node = form(block('in', 'column', { children: [list] }))
  const free = { required: false }
  for (const jsonOps of [false, true]) {
    const { dir, reads, send } = await folder(jsonOps)
    const plain: Obj = { ...node }
    delete plain.slot
    await send(
      jsonOps ? 'write' : 'apply',
      jsonOps
        ? { page: 'about', ops: [{ op: 'insert', node: plain }] }
        : { key: 'a', ops: [add(node)] },
    )
    const file = join(dir, 'data/menu.json')
    const { rows, ...rest } = parse(await readFile(file, 'utf8'))
    await writeFile(
      file,
      JSON.stringify({ ...rest, rows: rows.slice(0, 3) }, null, 2),
    )
    Object.assign(reads, { get: 0, snapshot: 0 })
    const said = await send(
      jsonOps ? 'write' : 'apply',
      jsonOps
        ? { page: 'about', ops: [{ op: 'update', id: 'ok', props: free }] }
        : {
            key: 'b',
            ops: [{ op: 'setProps', tree: ABOUT, id: 'ok', props: free }],
          },
    )
    assert.match(said, /had to tick these 3 boxes/)
    // the one read is of the revision just written
    assert.ok(reads.get <= 1, JSON.stringify(reads))
    assert.equal(reads.snapshot, 0)
  }
  const { reads, send } = await folder(false)
  Object.assign(reads, { get: 0, snapshot: 0 })
  await send('write', { page: 'two', json: { kind: 'column', children: [] } })
  // the snapshot is of the measurement in the reply of a full write
  assert.deepEqual(reads, { get: 1, snapshot: 1 })
})
