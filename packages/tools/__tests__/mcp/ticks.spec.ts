// The boxes a visitor has to tick ("I agree"), as the replies of a folder site tell them.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { copyFixture } from '../fixtures.ts'
import { folderMcpOptions } from '../../src/cli/main.ts'
import { openProject } from '../../src/folder/project.ts'
import { createMcpServer } from '../../src/mcp/server.ts'
import { connectClient } from './serve.ts'

const sha = (t: string) => createHash('sha256').update(t).digest('hex')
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
  const call = await connectClient(createMcpServer({ ...options, jsonOps }))
  let revision = (await call(jsonOps ? 'find' : 'describe')).json
    .revision as number
  return {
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

test('a data file that takes a box away says so, and so does putting an old file back', async () => {
  const { send } = await folder(true)
  const rows = (...names: string[]) =>
    JSON.stringify({
      fields: { name: 'text', must: 'boolean' },
      rows: names.map(name => ({ name, must: true })),
    })
  const file = (text: string, was?: string) =>
    send('write', {
      ops: [
        {
          ...{ op: 'file', path: 'data/consent.json', text },
          ...(was === undefined ? {} : { replaces: sha(was) }),
        },
      ],
    })
  const one = rows('Terms')
  const two = rows('Terms', 'Privacy')
  await file(two)
  const list = block('ls', 'list', {
    repeat: { source: 'consent' },
    children: [block('one', 'column', { children: [box('ok')] })],
  })
  const { slot: _s, ...node } = form(
    block('in', 'column', { children: [list] }),
  )
  void _s
  await send('write', { page: 'about', ops: [{ op: 'insert', node }] })
  const fewer = await file(one, two)
  assert.ok(fewer.startsWith(gone('about', '2 boxes', '1')), fewer)
  assert.equal(await file(two, one), '')
  // `one` was the file before: this puts it back.
  assert.equal(await file(one, two), fewer)
  await file(two, one)
  const none = await file(rows(), two)
  assert.ok(none.startsWith(gone('about', '2 boxes')), none)
})
