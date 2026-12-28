import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { createRegistry, emptySite, type SiteDocument } from '@culmjs/core'
import { memoryStore } from '@culmjs/core/ops'
import { LOOK, STYLES } from '../../src/cli/blank.ts'
import { createMcpServer } from '../../src/mcp/server.ts'

type Obj = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
const closers: (() => Promise<void>)[] = []
after(async () => {
  for (const c of closers) await c()
})
const HI = { text: 'Hi', style: { base: { color: '#111111' } } }

/** A site in two languages; the English one changes the text `logo` of the header. */
async function connect(jsonOps: boolean) {
  const doc = {
    ...emptySite('Ada', LOOK),
    styles: STYLES,
    languages: [
      { code: 'fa', name: 'فارسی', dir: 'rtl' },
      { code: 'en', labels: { menu: 'Menu' }, overrides: { logo: HI } },
    ],
  } as SiteDocument
  const text = (id: string) => ({
    id,
    kind: 'text' as const,
    name: id,
    slot: {},
    props: { runs: [{ text: 'Salam' }] },
  })
  doc.header.children = [text('logo'), text('tag')]
  const store = memoryStore({ s: doc })
  const server = createMcpServer({
    store,
    registry: createRegistry(),
    site: 's',
    data: { rows: {} },
    jsonOps,
  })
  const [a, b] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'test', version: '0' })
  await Promise.all([server.connect(b), client.connect(a)])
  closers.push(() => client.close())
  const send = async (name: string, args: Obj, refused = false) => {
    const r = await client.callTool({ name, arguments: args })
    const json = JSON.parse((r.content as { text: string }[])[0]!.text) as Obj
    assert.equal(r.isError === true, refused, JSON.stringify(json))
    return json
  }
  const languages = async () => {
    const h = await store.head('s')
    assert.ok('doc' in h)
    return h.doc.languages
  }
  return { send, languages }
}

test('an agent sees what a language changes in the header', async () => {
  const compact = await connect(true)
  assert.deepEqual((await compact.send('describe', {})).languages, [
    { code: 'fa', name: 'فارسی' },
    { code: 'en', overrides: ['logo'] },
  ])
  const full = await connect(false)
  for (const { send } of [compact, full]) {
    const { matches } = await send('find', { tree: 'header', kind: 'text' })
    assert.deepEqual(
      matches.map((m: Obj) => m.languages),
      [{ en: { logo: HI } }, undefined],
    )
  }
  const site = await full.send('read', { what: 'site' })
  assert.deepEqual(site.languages, [
    { code: 'fa', dir: 'rtl', name: 'فارسی' },
    { code: 'en' },
  ])
  assert.deepEqual(site.rows.slice(1), [
    { language: 'en', labels: { menu: 'Menu' } },
    { language: 'en', override: 'logo', change: HI },
  ])
})

test('the op language changes and removes what a language changes, and leaves the rest of it', async () => {
  const { send, languages } = await connect(true)
  const write = (revision: number, ops: Obj[], refused = false) =>
    send('write', { baseRevision: revision, page: 'header', ops }, refused)
  const op = (overrides: unknown, code: unknown = 'en') => ({
    op: 'language',
    code,
    overrides,
  })
  const r = await write(0, [
    op({ logo: { text: 'Hello' }, tag: { text: 'Rooms' } }),
  ])
  assert.match(
    JSON.stringify(r),
    /The language \\"en\\" no longer gives these settings of \\"logo\\": style\. Write them again if they should stay\./,
  )
  const labels = { menu: 'Menu' }
  assert.deepEqual((await languages())![1], {
    code: 'en',
    labels,
    overrides: { logo: { text: 'Hello' }, tag: { text: 'Rooms' } },
  })
  // a block a language changes: the refusal says what to send, and that works
  const no = await write(1, [{ op: 'remove', id: 'logo' }], true)
  assert.equal(
    no.problems[0].message,
    'The language "en" changes "logo", which is no block of the header or the footer. Write the id of one, or take it out of its overrides. {"op":"language","code":"en","overrides":{"logo":null}} in the same write does.',
  )
  await write(1, [op({ logo: null }), { op: 'remove', id: 'logo' }])
  await write(2, [{ op: 'remove', id: 'tag' }, op({ tag: null })])
  assert.deepEqual((await languages())![1], { code: 'en', labels })

  for (const [bad, said] of [
    [op({}, 'de'), /^The site has no language "de"; it has fa, en\.$/],
    [op(undefined), /^overrides is an object/],
    [op('x'), /^overrides is an object/],
    [op({ nav: { text: 'x' } }), /^The language "en" changes "nav", which is/],
    [{ ...op({}), name: 'x' }, /^Unknown field "name"/],
  ] as const)
    assert.match((await write(3, [bad], true)).problems[0].message, said)
})

test('with apply, a header block a language changes goes with setSite in the same batch', async () => {
  const { send } = await connect(false)
  const remove = { op: 'remove', tree: 'header', id: 'logo' }
  const apply = (ops: Obj[], refused: boolean) =>
    send('apply', { baseRevision: 0, key: 'k', ops }, refused)
  assert.equal(
    (await apply([remove], true)).problems[0].message,
    'The language "en" changes "logo", which is no block of the header or the footer. Write the id of one, or take it out of its overrides. setSite with languages, in the same apply, does.',
  )
  const languages = [{ code: 'fa' }, { code: 'en', overrides: {} }]
  await apply([remove, { op: 'setSite', languages }], false)
})
