import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { createRegistry, emptySite } from '@culmjs/core'
import { memoryStore } from '@culmjs/core/ops'
import { LOOK, STYLES } from '../../src/cli/blank.ts'
import { createMcpServer } from '../../src/mcp/server.ts'

type Obj = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
const closers: (() => Promise<void>)[] = []
after(async () => {
  for (const c of closers) await c()
})

async function connect(jsonOps = false) {
  const server = createMcpServer({
    store: memoryStore({ s: { ...emptySite('Ada', LOOK), styles: STYLES } }),
    registry: createRegistry(),
    site: 's',
    data: { rows: {} },
    jsonOps,
  })
  const [a, b] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'test', version: '0' })
  await Promise.all([server.connect(b), client.connect(a)])
  closers.push(() => client.close())
  let revision = 0
  /** Sends one change and gives its warnings, as one text. */
  return async (name: 'write' | 'apply', args: Obj): Promise<string> => {
    const r = await client.callTool({
      name,
      arguments: { baseRevision: revision, ...args },
    })
    const json = JSON.parse((r.content as { text: string }[])[0]!.text) as Obj
    assert.notEqual(r.isError, true, JSON.stringify(json))
    revision = json.revision
    return (
      json.warning ??
      ((json.warnings ?? []) as Obj[]).map(w => w.message).join('\n')
    )
  }
}

const BUTTON: Obj = {
  kind: 'button',
  id: 'cta',
  label: 'Order',
  link: 'https://example.com',
  style: { bg: '#111111' },
  hover: { opacity: 0.8 },
  motion: { effect: 'rise', trigger: 'load' },
  on: [{ on: 'click', do: { scrollTo: 'top' } }],
}
const page = (...children: Obj[]) => ({
  page: 'home',
  json: { kind: 'column', id: 'top', style: { queryWidth: true }, children },
})

const GONE = ['on', 'motion', 'link', 'style', 'style.hover']
/** The settings a warning names, or none when there is no warning. */
const gone = (said: string) => {
  const m =
    /^"cta" was replaced \((.+?)\), .* gone: (.+?)\. Write them again/m.exec(
      said,
    )
  return m ? [m[1], m[2]!.split(', ').sort()] : said
}

test('a write that changes the kind of a block names the settings the new block does not give', async () => {
  const ways: [string, boolean, Obj][] = [
    [
      'the op replace',
      true,
      {
        page: 'home',
        ops: [{ op: 'replace', id: 'cta', node: { kind: 'text', text: 'Go' } }],
      },
    ],
    ['a JSON page', false, page({ kind: 'text', id: 'cta', text: 'Go' })],
    [
      'a JSX page',
      false,
      {
        page: 'home',
        jsx: '<Column id="top"><Text id="cta" level="p">Go</Text></Column>',
      },
    ],
  ]
  for (const [way, jsonOps, change] of ways) {
    const send = await connect(jsonOps)
    await send(
      'write',
      jsonOps
        ? { page: 'home', ops: [{ op: 'insert', node: page(BUTTON).json }] }
        : page(BUTTON),
    )
    assert.deepEqual(
      gone(await send('write', change)),
      ['button to text', [...GONE].sort()],
      way,
    )
  }
})

test('no warning when nothing is lost: given again, given another way, taken away on purpose, or set later in the write', async () => {
  const atWidth = [{ min: 448, decl: { gap: 4 } }]
  const cases: [string, Obj, Obj][] = [
    [
      'the words of a button are those of the text',
      { kind: 'button', id: 'cta', label: 'Go', link: '/' },
      {
        kind: 'text',
        id: 'cta',
        props: { runs: [{ text: 'Go', link: { page: '/' } }] },
      },
    ],
    [
      'a layout setting of the old kind',
      { kind: 'grid', id: 'cta', cols: 3 },
      { kind: 'row', id: 'cta' },
    ],
    [
      'given with other values',
      { ...BUTTON },
      {
        kind: 'column',
        id: 'cta',
        style: { gap: 8 },
        hover: { bg: '#222222' },
        motion: { effect: 'rise', trigger: 'enter-view' },
        on: [],
        link: '/',
        children: [{ kind: 'text', text: 'Order' }],
      },
    ],
    [
      'an empty list',
      { kind: 'column', id: 'cta', style: { base: { gap: 4 }, atWidth } },
      { kind: 'row', id: 'cta', style: { base: { gap: 4 }, atWidth: [] } },
    ],
  ]
  for (const [name, was, now] of cases) {
    const send = await connect()
    await send('write', page(was))
    assert.equal(await send('write', page(now)), '', name)
  }
  // later in the same write
  const send = await connect(true)
  await send('write', {
    page: 'home',
    ops: [{ op: 'insert', node: page({ ...BUTTON, on: [] }).json }],
  })
  const later = await send('write', {
    page: 'home',
    ops: [
      {
        op: 'replace',
        id: 'cta',
        node: {
          kind: 'text',
          props: { runs: [{ text: 'Order', link: { page: '/' } }] },
          style: { size: 20 },
        },
      },
      {
        op: 'update',
        id: 'cta',
        motion: BUTTON.motion,
        hover: { opacity: 0.8 },
      },
    ],
  })
  assert.equal(later, '')
})

test('the ordered op and the core operation name a label and a width rule that go', async () => {
  const node = {
    ...BUTTON,
    style: { base: { gap: 4 }, atWidth: [{ min: 448, decl: { gap: 8 } }] },
  }
  const top = page(node).json
  const send = await connect(true)
  await send('write', { page: 'home', ops: [{ op: 'insert', node: top }] })
  const op = { op: 'replace', id: 'cta', node: { kind: 'row' } }
  const names = [...GONE, 'label', 'style.atWidth'].sort()
  assert.deepEqual(gone(await send('write', { page: 'home', ops: [op] })), [
    'button to row',
    names,
  ])
  const core = await connect()
  await core('write', { page: 'home', json: top })
  assert.deepEqual(
    gone(
      await core('apply', {
        key: 'k',
        ops: [{ ...op, tree: { page: 'home' } }],
      }),
    ),
    ['button to row', names],
  )
})
