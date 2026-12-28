import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import {
  API_VERSION,
  createRegistry,
  emptySite,
  type Node,
  type Plugin,
} from '@culmjs/core'
import { memoryStore } from '@culmjs/core/ops'
import { LOOK, STYLES } from '../../src/cli/blank.ts'
import { createMcpServer } from '../../src/mcp/server.ts'

type Obj = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
const closers: (() => Promise<void>)[] = []
after(async () => {
  for (const c of closers) await c()
})

async function connect(
  jsonOps = false,
  kids?: Obj[],
  components?: Obj[],
  plugin?: Plugin,
) {
  const site = { ...emptySite('Ada', LOOK), styles: STYLES }
  if (components) site.components = components as never
  if (kids) site.pages[0]!.root.children = kids as Node[]
  const registry = createRegistry()
  if (plugin) registry.use(plugin)
  const server = createMcpServer({
    store: memoryStore({ s: site }),
    registry,
    site: 's',
    data: { rows: {} },
    jsonOps,
  })
  const [a, b] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'test', version: '0' })
  await Promise.all([server.connect(b), client.connect(a)])
  closers.push(() => client.close())
  let revision = 0
  /** Sends one change and gives its warnings, as one text; with `refused`, the sentences of its refusal. */
  return async (
    name: 'write' | 'apply' | 'plan',
    args: Obj,
    refused = false,
  ): Promise<string> => {
    const r = await client.callTool({
      name,
      arguments: { baseRevision: revision, ...args },
    })
    const json = JSON.parse((r.content as { text: string }[])[0]!.text) as Obj
    assert.equal(r.isError === true, refused, JSON.stringify(json))
    if (refused) return (json.problems as Obj[]).map(p => p.message).join('\n')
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

test('the ordered op and the core operation name a label that goes', async () => {
  const top = page(BUTTON).json
  const send = await connect(true)
  await send('write', { page: 'home', ops: [{ op: 'insert', node: top }] })
  const op = { op: 'replace', id: 'cta', node: { kind: 'row' } }
  const names = [...GONE, 'label'].sort()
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

test('no way to write loses a width rule or a has list by leaving it out, and an empty list takes it away', async () => {
  const atWidth = [{ min: 448, decl: { gap: 8 } }]
  const has = [{ child: 'text', decl: { gap: 8 } }]
  const was = {
    kind: 'column',
    id: 'cta',
    style: { base: { gap: 4 }, atWidth, has },
    children: [
      { kind: 'column', id: 'in', style: { base: { gap: 4 }, atWidth } },
    ],
  }
  const T = { page: 'home' }
  const said = ['atWidth', 'has'].map(
    k =>
      `"cta" has ${k} and this write leaves it out. Write the list again to keep it, or ${k}: [] to remove it.`,
  )
  const op = (node: Obj) => ({ op: 'replace', id: 'cta', node })
  const base = { base: { gap: 4 } }
  const none = { style: { ...base, atWidth: [], has: [] } }
  const ways: [string, boolean, 'write' | 'apply', (node: Obj) => Obj][] = [
    ['op', true, 'write', n => ({ page: 'home', ops: [op(n)] })],
    ['core', false, 'apply', n => ({ key: 'k', ops: [{ ...op(n), tree: T }] })],
    ['page', false, 'write', n => page({ id: 'cta', ...n })],
  ]
  for (const [way, jsonOps, name, change] of ways) {
    const send = await connect(jsonOps)
    await send(
      'write',
      jsonOps
        ? { page: 'home', ops: [{ op: 'insert', node: page(was).json }] }
        : page(was),
    )
    const kids = way === 'page' ? { children: was.children } : {}
    const row = { kind: 'row', style: base, ...kids }
    assert.deepEqual(
      (await send(name, change(row), true)).split('\n'),
      said,
      way,
    )
    if (name === 'apply')
      assert.deepEqual(
        (await send('plan', change(row), true)).split('\n'),
        said,
      )
    // a block inside that is written again keeps to the rule too
    const inner = {
      kind: 'row',
      ...none,
      children: [{ kind: 'column', id: 'in' }],
    }
    assert.match(
      await send(name, change(inner), true),
      /^"in" has atWidth/,
      way,
    )
    assert.equal(await send(name, change({ ...row, ...none })), '', way)
  }
  // another op of the same write may take the list away
  const send = await connect(true)
  await send('write', {
    page: 'home',
    ops: [{ op: 'insert', node: page(was).json }],
  })
  const clear = { op: 'update', id: 'cta', atWidth: null, has: null }
  assert.equal(
    await send('write', {
      page: 'home',
      ops: [clear, op({ kind: 'row', style: base })],
    }),
    '',
  )
})

test('an agreement does not become optional without a word, and a block inside that is written again says what it lost', async () => {
  const agree = {
    kind: 'field',
    id: 'cta',
    label: 'I agree',
    input: 'checkbox',
    name: 'subject',
    required: true,
  }
  const other = { kind: 'field', label: 'Something' }
  const form = (...children: Obj[]) =>
    page({ kind: 'form', id: 'fm', children })
  const op = await connect(true)
  await op('write', {
    page: 'home',
    ops: [{ op: 'insert', node: form(agree).json }],
  })
  const swap = (id: string, node: Obj) => ({
    page: 'home',
    ops: [{ op: 'replace', id, node }],
  })
  const TICK =
    'on page "home": a visitor had to tick this box, and need not now.'
  const less = await op('write', swap('cta', other))
  assert.deepEqual(gone(less.replace(`"I agree" (id "cta") ${TICK} `, '')), [
    'field to field',
    ['input', 'name', 'required'],
  ])
  assert.ok(less.startsWith(`"I agree" (id "cta") ${TICK}`), less)
  // a page write that leaves them out keeps the block, and says it as well
  const json = await connect()
  await json('write', form(agree))
  assert.equal(
    await json('write', form({ ...other, id: 'cta' })),
    `"I agree" (id "cta") ${TICK}\n"cta" is written without these settings it had, so they are gone: input, name, required. Write them again if they should stay.`,
  )
  // a box that is made optional in so many words is told in words too, and one that stays is not
  const said = await connect()
  await said('write', form(agree))
  assert.equal(await said('write', form({ ...agree, label: 'Yes' })), '')
  assert.equal(
    await said('write', form({ ...agree, required: false })),
    `"Yes" (id "cta") ${TICK}`,
  )
  // written again inside a form that is replaced
  const inner = await connect(true)
  await inner('write', {
    page: 'home',
    ops: [{ op: 'insert', node: form(agree).json }],
  })
  const deep = await inner(
    'write',
    swap('fm', { kind: 'form', children: [{ ...agree, required: false }] }),
  )
  assert.ok(deep.includes(`"I agree" (id "cta") ${TICK}`), deep)
  // inside a block that is replaced
  const box = await connect(true)
  await box('write', {
    page: 'home',
    ops: [
      {
        op: 'insert',
        node: page({ kind: 'column', id: 'box', children: [BUTTON] }).json,
      },
    ],
  })
  const { kind, id, label, link } = BUTTON
  assert.equal(
    await box(
      'write',
      swap('box', {
        kind: 'row',
        children: [{ kind, id, label, link }],
      }),
    ),
    'Blocks inside "box" were written again without settings they had, so those are gone: "cta" (motion, on, style, style.hover). Write them again if they should stay.',
  )
})

test('a box a visitor had to tick is told before the settings that went, so a long list does not cut it away', async () => {
  const box = (required: boolean) => ({
    kind: 'form',
    id: 'fm',
    children: [
      {
        ...{ kind: 'field', id: 'ok', label: 'I agree', input: 'checkbox' },
        ...{ name: 'subject', required },
      },
    ],
  })
  const many = (n: number, node: (id: string) => Obj) =>
    Array.from({ length: n }, (_, i) => node(`b${i}`))
  const button = (id: string) => ({ ...BUTTON, id })
  const words = (id: string) => ({ kind: 'text', id, text: 'In' })
  const TICK =
    '"I agree" (id "ok") on page "home": a visitor had to tick this box'
  const ops = await connect(true)
  await ops('write', {
    page: 'home',
    ops: [{ op: 'insert', node: page(box(true), ...many(12, button)).json }],
  })
  const said = await ops('write', {
    page: 'home',
    ops: [
      { op: 'update', id: 'ok', props: { required: false } },
      ...many(12, id => ({ op: 'replace', id, node: words(id) })),
    ],
  })
  assert.match(said, /And \d+ more/)
  assert.ok(said.startsWith(TICK), said)
  const full = await connect()
  await full('write', page(box(true), ...many(12, button)))
  const applied = await full('apply', {
    key: 'k',
    ops: [
      {
        ...{ op: 'setProps', tree: { page: 'home' }, id: 'ok' },
        props: { required: false },
      },
      ...many(12, id => ({
        ...{ op: 'replace', tree: { page: 'home' }, id },
        node: { kind: 'text', props: { runs: [{ text: 'In' }] } },
      })),
    ],
  })
  assert.match(applied, /And \d+ more/)
  assert.ok(applied.startsWith(TICK), applied)
  const pages = await connect()
  await pages('write', page(box(true), ...many(60, button)))
  const cut = await pages('write', page(box(false), ...many(60, words)))
  assert.ok(cut.startsWith(TICK), cut)
})

test('a child that stays in a replaced block is not said to be gone with what it accepts', async () => {
  const accept = { contrast: 'On purpose.' }
  const t1 = { kind: 'text', id: 't1', text: 'In' }
  const slot = { grow: 0, align: 'stretch' }
  const kept = { id: 't1', kind: 'text', name: 't1', slot, accept }
  const lost = async (node: Obj, jsonOps: boolean) => {
    const children = [{ ...kept, props: { runs: [{ text: 'In' }] } }]
    const box = { kind: 'column', id: 'box', name: 'box', slot, accept }
    const send = await connect(jsonOps, [{ ...box, children }])
    const op = { op: 'replace', id: 'box', node }
    return jsonOps
      ? send('write', { page: 'home', ops: [op] })
      : send('apply', { key: 'k', ops: [{ ...op, tree: { page: 'home' } }] })
  }
  // a block of another kind is not the one the reason was given for
  const box = '"box" no longer accepts these findings of culm check: contrast.'
  const t = { kind: 'text', props: { runs: [{ text: 'In' }] } }
  for (const jsonOps of [true, false]) {
    const again = jsonOps ? t1 : { ...t, id: 't1' }
    assert.equal(await lost({ kind: 'row' }, jsonOps), box)
    // written again under its id as it was, it is the same block
    assert.equal(await lost({ kind: 'row', children: [again] }, jsonOps), box)
    const icon = { kind: 'divider', id: 't1' }
    const other = await lost({ kind: 'row', children: [icon] }, jsonOps)
    assert.match(other, /"t1" no longer accepts these .*: contrast\./)
    assert.doesNotMatch(other, /is gone/)
    // with other words it is not
    const said = await lost(
      {
        kind: 'row',
        children: [
          jsonOps
            ? { ...t1, text: 'Out' }
            : { ...t, id: 't1', props: { runs: [{ text: 'Out' }] } },
        ],
      },
      jsonOps,
    )
    assert.equal(said, `${box} ${box.replace('"box"', '"t1"')}`)
    assert.equal(
      await lost({ kind: 'row', children: [] }, jsonOps),
      `${box} "t1" is gone, and with it the findings it accepted (contrast): leave "children" out to keep the blocks inside as they are.`,
    )
  }
})

test('a page that leaves a block out of one it writes as another kind tells once what it accepted', async () => {
  const slot = { grow: 0, align: 'stretch' }
  const t1 = { id: 't1', kind: 'text', name: 't1', slot }
  const props = { runs: [{ text: 'In' }] }
  const box = { kind: 'column', id: 'box', name: 'box', slot }
  const send = await connect(false, [
    { ...box, children: [{ ...t1, props, accept: { contrast: 'Faint.' } }] },
  ])
  const said = await send('write', {
    page: 'home',
    jsx: '<Row id="box"><Text>Other</Text></Row>',
  })
  assert.equal(said.match(/the findings it accepted/g)?.length, 1, said)
})

test('a block inside that is written again as the same kind is said to lose a switch, a number or a choice', async () => {
  const at = { slot: { grow: 0, align: 'stretch' } }
  const words = { runs: [{ text: 'In' }] }
  const t = { ...at, id: 't', name: 't', kind: 'text' }
  const kids = [
    {
      ...{ ...at, id: 'c', name: 'c', kind: 'column', props: { as: 'main' } },
      children: [
        {
          ...{ ...at, id: 'in', name: 'in', kind: 'column' },
          props: { as: 'section' },
          children: [{ ...t, props: { ...words, level: 'h2' } }],
        },
      ],
    },
  ]
  const inside = { id: 't', kind: 'text', props: words }
  const again = (inner: Obj) => ({
    kind: 'row',
    children: [{ id: 'in', ...inner, children: [inside] }],
  })
  const lost = (names: string) =>
    `Blocks inside "c" were written again without settings they had, so those are gone: ${names}. Write them again if they should stay.`
  for (const jsonOps of [true, false]) {
    const says = async (node: Obj) => {
      const send = await connect(jsonOps, kids)
      const op = { op: 'replace', id: 'c', node }
      return jsonOps
        ? send('write', { page: 'home', ops: [op] })
        : send('apply', { key: 'k', ops: [{ ...op, tree: { page: 'home' } }] })
    }
    assert.equal(
      await says(again({ kind: 'column' })),
      lost('"in" (as), "t" (level)'),
    )
    // of another kind, that is how the old one was laid out
    assert.equal(await says(again({ kind: 'grid' })), lost('"t" (level)'))
    assert.match(
      await says({ kind: 'column', children: [] }),
      /^"c" was replaced \(column to column\), .* gone: as\./,
    )
  }
})

test('a live block in a replace is told that the site has no live data, as in an insert', async () => {
  const send = await connect(true)
  const live = { source: 'orders', load: 'open' }
  const node = { kind: 'column', children: [{ kind: 'column', live }] }
  await send('write', {
    page: 'home',
    ops: [{ op: 'insert', node: { kind: 'column', id: 'cta' } }],
  })
  for (const op of [
    { op: 'insert', node },
    { op: 'replace', id: 'cta', node },
  ])
    assert.match(
      await send('write', { page: 'home', ops: [op] }, true),
      /declares no backends, values or live sources/,
      op.op,
    )
})

test('a move names what the new parent does not take of a slot, and keeps the rest', async () => {
  const text = (id: string, slot: Obj) => ({
    ...{ id, kind: 'text', name: id, slot },
    props: { runs: [{ text: id }] },
  })
  const flow = { grow: 0, align: 'stretch' }
  const kids = (slot: Obj) => [
    ...[
      { id: 'from', kind: 'column', children: [text('t1', slot)] },
      { id: 'side', kind: 'row' },
      {
        id: 'cells',
        kind: 'grid',
        children: [text('g', { cols: 1, rows: 1 })],
      },
    ].map(n => ({ name: n.id, slot: flow, ...n })),
  ]
  const gone = (keys: string) =>
    `"t1" moved into "cells" (grid), which does not take these settings of its slot, so they are gone: ${keys}.`
  const cases: [Obj, Obj, string][] = [
    [{ grow: 3, align: 'center' }, { parent: 'side' }, ''],
    [{ grow: 3, align: 'center' }, { parent: 'cells' }, gone('grow, align')],
    // the usual slot says nothing
    [flow, { parent: 'cells' }, ''],
  ]
  for (const [slot, to, said] of cases)
    for (const jsonOps of [true, false]) {
      const send = await connect(jsonOps, kids(slot))
      const op = { op: 'move', id: 't1', index: 0, ...to }
      assert.equal(
        jsonOps
          ? await send('write', { page: 'home', ops: [op] })
          : await send('apply', {
              key: 'k',
              ops: [{ ...op, tree: { page: 'home' } }],
            }),
        said,
      )
    }
  // the write that says what the slot is loses nothing
  const send = await connect(true, kids({ grow: 3 }))
  const ops = [
    { op: 'move', id: 't1', index: 0, parent: 'cells' },
    { op: 'update', id: 't1', slot: { cols: 2 } },
  ]
  assert.equal(await send('write', { page: 'home', ops }), '')
})

test('a box that had to be ticked and no longer must is told on every way of writing, once', async () => {
  const TICK =
    'on page "home": a visitor had to tick this box, and need not now.'
  const slot = { grow: 0, align: 'stretch' }
  const field = (props: Obj = {}) => ({
    id: 'yes',
    kind: 'field',
    name: 'yes',
    slot,
    props: {
      label: 'I agree',
      name: 'subject',
      input: 'checkbox',
      required: true,
      ...props,
    },
  })
  const form = (child: Obj) => ({
    id: 'fm',
    kind: 'form',
    name: 'fm',
    slot,
    children: [child],
  })
  const tree = { page: 'home' }
  const ways: [boolean, 'write' | 'apply', (props: Obj) => Obj][] = [
    [
      true,
      'write',
      props => ({ page: 'home', ops: [{ op: 'update', id: 'yes', props }] }),
    ],
    [false, 'write', props => ({ patch: [{ id: 'yes', props }] })],
    [
      false,
      'apply',
      props => ({
        key: 'k',
        ops: [{ op: 'setProps', tree, id: 'yes', props }],
      }),
    ],
  ]
  for (const [jsonOps, tool, args] of ways) {
    const said = async (props: Obj, child = field()) =>
      (await connect(jsonOps, [form(child)]))(tool, args(props))
    assert.equal(
      await said({ required: false }),
      `"I agree" (id "yes") ${TICK}`,
    )
    assert.equal(await said({ input: 'text' }), `"I agree" (id "yes") ${TICK}`)
    // it still must be ticked, or never had to
    assert.equal(await said({ label: 'Yes' }), '')
    assert.equal(await said({ label: 'Yes' }, field({ required: false })), '')
    assert.equal(await said({ required: false }, field({ input: 'text' })), '')
  }
  // in one use of a piece
  const use = { id: 'u', kind: 'instance', name: 'u', slot, component: 'ask' }
  const piece = { id: 'ask', name: 'Ask', props: [], variants: [] }
  const send = await connect(
    false,
    [use],
    [{ ...piece, root: { ...form(field()), slot: {} } }],
  )
  const set = (props: Obj) => ({
    key: JSON.stringify(props),
    ops: [{ op: 'setInstance', tree, id: 'u', overrides: { yes: { props } } }],
  })
  assert.equal(await send('apply', set({ label: 'Yes' })), '')
  assert.equal(
    await send('apply', set({ required: false })),
    `"Yes" (id "u.yes") ${TICK}`,
  )
  // and in the piece itself
  const own = { op: 'setProps', tree: { component: 'ask' }, id: 'yes' }
  const piece2 = await connect(
    false,
    [use, { ...use, id: 'v' }],
    [{ ...piece, root: { ...form(field()), slot: {} } }],
  )
  assert.equal(
    await piece2('apply', {
      key: 'own',
      ops: [{ ...own, props: { required: false } }],
    }),
    `"I agree" (ids "u.yes", "v.yes") ${TICK.replace('this box', 'these 2 boxes')}`,
  )
})

test('a block setting or a new version of a block that makes such a box optional says it too', async () => {
  const slot = { grow: 0, align: 'stretch' }
  const form = (id: string, required: boolean, more: Obj): Obj => ({
    id,
    kind: 'form',
    name: 'Ask',
    ...more,
    children: [
      {
        id: id === 'root' ? 'yes' : `${id}.yes`,
        kind: 'field',
        name: 'yes',
        slot,
        props: {
          label: 'I agree',
          name: 'subject',
          input: 'checkbox',
          required,
        },
      },
    ],
  })
  const said = async (version: number, op: Obj) => {
    const must = {
      key: 'must',
      label: 'Must agree',
      type: 'switch' as const,
      actions: [{ do: 'set' as const, path: 'yes.props.required' }],
    }
    const plugin: Plugin = {
      name: 'ask',
      version: 1,
      api: [API_VERSION],
      runs: ['build'],
      trust: 'declarative',
      blocks: [
        {
          id: 'ask',
          version,
          name: 'Ask',
          category: 'utility',
          looks: [
            {
              id: 'default',
              name: 'Default',
              tree: form('root', version === 1, { slot: {} }) as Node,
            },
          ],
          // version 2 has no such setting, and its box is optional
          settings: version === 1 ? [must] : [],
        },
      ],
    }
    const origin = { block: 'ask', version: 1, look: 'default' }
    const send = await connect(
      false,
      [form('b1', true, { slot, origin })],
      undefined,
      plugin,
    )
    const tree = { page: 'home' }
    return send('apply', { key: 'k', ops: [{ ...op, tree, id: 'b1' }] })
  }
  const TICK =
    '"I agree" (id "b1.yes") on page "home": a visitor had to tick this box, and need not now.'
  const set = { op: 'setBlockSetting', key: 'must' }
  assert.equal(await said(1, { ...set, value: false }), TICK)
  assert.equal(await said(1, { ...set, value: true }), '')
  assert.equal(await said(2, { op: 'updateBlock' }), TICK)
})

test('a caption replaced by a button does not hand on what a person accepted for the caption', async () => {
  const slot = { grow: 0, align: 'stretch' }
  const caption = {
    id: 't',
    kind: 'text',
    name: 't',
    slot,
    props: { runs: [{ text: 'Photo by Ada' }] },
    accept: { contrast: 'The grey caption is wanted.' },
  }
  const style = { base: { color: '#8a8a8a', bg: '#ffffff' } }
  const label = 'Pay now'
  const link = 'https://example.com'
  const op = { op: 'replace', id: 't' }
  const compact = await connect(true, [caption])
  const full = await connect(false, [caption])
  const said = [
    await compact('write', {
      page: 'home',
      ops: [
        { ...op, node: { kind: 'button', label, link, style: style.base } },
      ],
    }),
    await full('apply', {
      key: 'k',
      ops: [
        {
          ...op,
          tree: { page: 'home' },
          node: {
            kind: 'button',
            props: { label, link: { url: link } },
            style,
          },
        },
      ],
    }),
  ]
  for (const s of said)
    assert.match(
      s,
      /"t" no longer accepts these findings of culm check: contrast\./,
    )
})

test('a container replaced by one that places its children in another way names what goes of their slots', async () => {
  const slot = { grow: 0, align: 'stretch' }
  const t = (id: string, more: Obj) => ({
    id,
    kind: 'text',
    name: id,
    slot: { ...slot, ...more },
    props: { runs: [{ text: id }] },
  })
  const kids = [
    t('a', { grow: 3, basis: { n: 200, unit: 'px' } }),
    t('b', { align: 'center' }),
    t('c', {}),
  ]
  const said = async (kind: string, jsonOps: boolean, more: Obj = {}) => {
    const box = { id: 'box', kind: 'row', name: 'box', slot, children: kids }
    const send = await connect(jsonOps, [box])
    const op = { op: 'replace', id: 'box', node: { kind, ...more } }
    return jsonOps
      ? send('write', { page: 'home', ops: [op] })
      : send('apply', { key: 'k', ops: [{ ...op, tree: { page: 'home' } }] })
  }
  for (const jsonOps of [true, false]) {
    for (const kind of ['grid', 'box'])
      assert.equal(
        await said(kind, jsonOps),
        `The blocks in "box" (${kind} now) lost settings of their slot, which it does not take: "a" (grow, basis), "b" (align).`,
      )
    assert.equal(await said('column', jsonOps), '')
    assert.equal(await said('grid', jsonOps, { children: [] }), '')
  }
})
