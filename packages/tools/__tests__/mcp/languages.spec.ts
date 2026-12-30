import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { createRegistry, emptySite, type SiteDocument } from '@culmjs/core'
import { memoryStore } from '@culmjs/core/ops'
import { LOOK, STYLES } from '../../src/cli/blank.ts'
import { protect } from '../../src/mcp/protect.ts'
import { createMcpServer } from '../../src/mcp/server.ts'

type Obj = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
const closers: (() => Promise<void>)[] = []
after(async () => {
  for (const c of closers) await c()
})
const HI = { text: 'Hi', style: { base: { color: '#111111' } } }

/** A site in two languages; the English one changes the text `logo` of the header. */
async function connect(
  jsonOps: boolean,
  en: Obj = { logo: HI },
  more: (doc: SiteDocument) => object = () => ({}),
) {
  const doc = {
    ...emptySite('Ada', LOOK),
    styles: STYLES,
    languages: [
      { code: 'fa', name: 'فارسی', dir: 'rtl' },
      { code: 'en', labels: { menu: 'Menu' }, overrides: en },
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
  const options = more(doc)
  const store = memoryStore({ s: doc })
  const server = createMcpServer({
    store,
    registry: createRegistry(),
    site: 's',
    data: { rows: {} },
    jsonOps,
    // as `culm mcp` has it
    allow: protect,
    ...options,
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
  const full = await connect(false)
  for (const { send, languages } of [compact, full]) {
    assert.deepEqual((await send('describe', {})).languages, [
      { code: 'fa', name: 'فارسی' },
      { code: 'en', changes: 'logo (text, style)' },
    ])
    const all = await languages()
    const ask = async (languages: unknown) =>
      (await send('describe', { languages })).languages
    assert.deepEqual(await ask(true), all)
    assert.deepEqual(await ask('en'), [all![1]])
    const no = await send('describe', { languages: 'de' }, true)
    assert.equal(no.problems[0].message, 'Give true, or one of fa, en.')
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

test('what is too long for a line is a count, and what is too long for a reply is never cut', async () => {
  const many = (words: string) =>
    Object.fromEntries(
      Array.from({ length: 60 }, (_, i) => [`block${i}`, { text: words }]),
    )
  for (const jsonOps of [true, false]) {
    const { send, languages } = await connect(jsonOps, many('Hi'))
    const said = '60 blocks: describe {languages:"en"} shows them'
    assert.equal((await send('describe', {})).languages[1].changes, said)
    const all = await send('describe', { languages: true })
    assert.deepEqual(all.languages, await languages())
    const big = await connect(jsonOps, many('x'.repeat(300)))
    const r = await big.send('describe', { languages: true })
    assert.equal(r.languages[1].changes, said)
    assert.match(r.hint, /languages:"<code>"/)
    assert.match(
      (await big.send('describe', { languages: 'en' })).hint,
      /find \{tree:"header"/,
    )
  }
})

test('the op site takes what one language changes, or the whole list, and a block a language changes goes with it', async () => {
  const { send, languages } = await connect(true)
  const write = (revision: number, ops: Obj[], refused = false) =>
    send('write', { baseRevision: revision, page: 'header', ops }, refused)
  const { languages: list } = await send('describe', { languages: true })
  const site = (en: Obj) => ({ op: 'site', languages: [list[0], en] })
  const { overrides, ...bare } = list[1]
  assert.ok(overrides)
  const remove = { op: 'remove', id: 'logo' }
  const says = async (ops: Obj[]) =>
    (await write(0, ops, true)).problems[0].message
  assert.equal(
    await says([remove]),
    'The language "en" changes "logo", which is no block of the header or the footer. Write the id of one, or take it out of its overrides. Send op site first, in the same write, with languages:[{code,overrides}]: the overrides describe {languages:true} gives and that change taken out.',
  )
  assert.match(
    await says([site(bare)]),
    /Write each again to keep it, or overrides: \{\} to remove it/,
  )
  assert.match(
    await says([{ op: 'site', languages: list, name: 5 }]),
    /name must be a text/,
  )
  const tag = { tag: { text: 'Rooms' } }
  // the language and its overrides are enough, and the rest of it stays
  const small = (overrides: Obj) => ({
    op: 'site',
    languages: [{ code: 'en', overrides }],
  })
  const less = await write(0, [small(tag), remove])
  assert.equal(less.warningCount, 1)
  assert.match(
    JSON.stringify(less.warning),
    /The language \\"en\\" no longer has these, which the list leaves out or empties: overrides \(logo\)\./,
  )
  assert.deepEqual(await languages(), [list[0], { ...bare, overrides: tag }])
  await write(1, [small({})])
  assert.deepEqual(await languages(), [list[0], bare])
  // the list as describe gives it
  await write(2, [site({ ...bare, overrides: tag })])
  assert.deepEqual(await languages(), [list[0], { ...bare, overrides: tag }])
})

test('with apply, a header block a language changes goes with setSite in the same batch', async () => {
  const { send } = await connect(false)
  const remove = { op: 'remove', tree: 'header', id: 'logo' }
  const apply = (ops: Obj[], refused: boolean) =>
    send('apply', { baseRevision: 0, key: 'k', ops }, refused)
  assert.equal(
    (await apply([remove], true)).problems[0].message,
    'The language "en" changes "logo", which is no block of the header or the footer. Write the id of one, or take it out of its overrides. Send setSite first, in the same apply, with the languages describe {languages:true} gives and that change taken out.',
  )
  const fa = { code: 'fa', name: '', dir: '' }
  const languages = [fa, { code: 'en', labels: {}, overrides: {} }]
  const r = await apply([remove, { op: 'setSite', languages }], false)
  assert.match(r.notes[0].text, /"fa" no longer has these, .*: name .*, dir /)
  assert.match(
    r.notes[1].text,
    /"en" no longer has these, .*: labels \(menu\), overrides \(logo\)/,
  )
})

test('a header text a language changes becomes a button once the language gives the change up, in the order the refusal names', async () => {
  const node = { kind: 'button', props: { label: 'Home', link: { page: '/' } } }
  // each change is wrong on a button in its own way: the words, a setting, a style of a text
  const changes: [Obj, RegExp][] = [
    [{ text: 'Hi' }, /The language "en" gives "logo" a "text"/],
    [{ props: { textStyle: 'body' } }, /language "en"/],
    [{ style: { base: { columns: 2 } } }, /language "en"/],
  ]
  for (const jsonOps of [true, false])
    for (const [change, says] of changes) {
      const { send, languages } = await connect(jsonOps, {
        logo: change,
        tag: HI,
      })
      const replace = { op: 'replace', id: 'logo', node }
      const write = (ops: Obj[], refused = false) =>
        jsonOps
          ? send('write', { baseRevision: 0, page: 'header', ops }, refused)
          : send(
              'apply',
              {
                baseRevision: 0,
                key: 'k',
                ops: ops.map(o =>
                  o.op === 'replace' ? { ...o, tree: 'header' } : o,
                ),
              },
              refused,
            )
      const { message } = (await write([replace], true)).problems[0]
      assert.match(message, says)
      assert.match(
        message,
        jsonOps
          ? /Send op site first, in the same write, with languages:/
          : /Send setSite first, in the same apply, with the languages/,
      )
      // what the refusal says to send, from what describe gives
      const { languages: list } = await send('describe', { languages: true })
      const less = list.map((l: Obj) =>
        l.code === 'en' ? { ...l, overrides: { tag: HI } } : l,
      )
      const first = jsonOps
        ? { op: 'site', languages: less }
        : { op: 'setSite', languages: less }
      await write([first, replace])
      assert.deepEqual((await languages())![1]!.overrides, { tag: HI })
      // a write that gives the languages itself is told what is wrong in them, and not to send them
      const own = await connect(jsonOps, { tag: HI })
      const wrong = { ...first, languages: list }
      const said = await own.send(
        jsonOps ? 'write' : 'apply',
        jsonOps
          ? { baseRevision: 0, page: 'header', ops: [wrong, replace] }
          : {
              baseRevision: 0,
              key: 'k',
              ops: [wrong, { ...replace, tree: 'header' }],
            },
        true,
      )
      assert.doesNotMatch(said.problems[0].message, /first, in the same/)
    }
})

test('what a shorter list takes out of one block is named by block and key, in one line', async () => {
  const style = { base: { color: '#111111', opacity: 0.5 }, hover: {} }
  const full = {
    logo: { props: { textStyle: 'body' }, text: 'Hi', style },
    tag: HI,
  }
  const cases: [Obj, string | undefined][] = [
    [
      { ...full, logo: { ...full.logo, style: { base: { opacity: 0.5 } } } },
      'logo (style.base.color)',
    ],
    [{ ...full, tag: { style: HI.style } }, 'tag (text)'],
    [
      { logo: { text: 'Hi' } },
      'overrides (tag), logo (props.textStyle, style)',
    ],
    // another value, or the same words as runs, takes nothing away
    [
      {
        ...full,
        tag: {
          props: { runs: [{ text: 'Ho' }] },
          style: { base: { color: '#222222' } },
        },
      },
      undefined,
    ],
  ]
  for (const jsonOps of [true, false])
    for (const [overrides, gone] of cases) {
      const { send } = await connect(jsonOps, full)
      const { languages: list } = await send('describe', { languages: true })
      const languages = [list[0], { ...list[1], overrides }]
      const r = jsonOps
        ? await send('write', {
            baseRevision: 0,
            page: 'header',
            ops: [{ op: 'site', languages }],
          })
        : await send('apply', {
            baseRevision: 0,
            key: 'k',
            ops: [{ op: 'setSite', languages }],
          })
      assert.equal(
        jsonOps ? r.warning : r.notes?.map((n: Obj) => n.text).join(),
        gone &&
          `The language "en" no longer has these, which the list leaves out or empties: ${gone}.`,
      )
    }
  // a long list is cut to a count
  const wide = { minWidth: 1, maxWidth: 900, opacity: 0.5, size: 20 }
  const base = { ...wide, color: '#111111', weight: 700, radius: 4 }
  const { send } = await connect(true, { logo: { style: { base } } })
  const overrides = { logo: { style: { base: { color: '#111111' } } } }
  const r = await send('write', {
    baseRevision: 0,
    page: 'header',
    ops: [{ op: 'site', languages: [{ code: 'en', overrides }] }],
  })
  assert.match(
    r.warning,
    /: logo \(style\.base\.minWidth, (style\.base\.\w+, ){3}style\.base\.weight and 1 more\)\.$/,
  )
})

test('only the empty value of the right type removes what a language has', async () => {
  const fa = { code: 'fa', name: 'فارسی', dir: 'rtl' }
  const en = { code: 'en', labels: { menu: 'Menu' }, overrides: { logo: HI } }
  for (const jsonOps of [true, false]) {
    const { send, languages } = await connect(jsonOps)
    const before = await languages()
    const set = (list: Obj[], refused: boolean) =>
      jsonOps
        ? send(
            'write',
            {
              baseRevision: 0,
              page: 'header',
              ops: [{ op: 'site', languages: list }],
            },
            refused,
          )
        : send(
            'apply',
            {
              baseRevision: 0,
              key: 'k',
              ops: [{ op: 'setSite', languages: list }],
            },
            refused,
          )
    const wrong = async (list: Obj[], path: RegExp) => {
      const { problems } = await set(list, true)
      assert.match(problems[0].path, path, JSON.stringify(problems))
      assert.deepEqual(await languages(), before)
    }
    for (const overrides of ['', null, 0, []])
      await wrong([fa, { ...en, overrides }], /languages/)
    if (!jsonOps) {
      for (const labels of ['', null, []])
        await wrong([fa, { ...en, labels }], /languages/)
      for (const none of [{}, null, [], 0]) {
        await wrong([{ ...fa, name: none }, en], /languages/)
        await wrong([{ ...fa, dir: none }, en], /languages/)
      }
    }
    const r = await set([fa, { ...en, overrides: {} }], false)
    assert.match(
      jsonOps ? r.warning : r.notes[0].text,
      /"en" no longer has these, .*: overrides \(logo\)\.$/,
    )
  }
})

test('a page write is told to send setSite in an apply of its own, and that way works', async () => {
  const { send } = await connect(false)
  const json = {
    kind: 'Header',
    children: [{ kind: 'text', id: 'tag', text: 'Salam' }],
  }
  const { message } = (
    await send('write', { baseRevision: 0, json }, true)
  ).problems.at(0)
  assert.match(
    message,
    /The language "en" changes "logo", .* Send setSite first, in an apply of its own, .*; then send this write again from the new revision\.$/,
  )
  const { languages } = await send('describe', { languages: true })
  const list = [languages[0], { ...languages[1], overrides: {} }]
  await send('apply', {
    baseRevision: 0,
    key: 'k',
    ops: [{ op: 'setSite', languages: list }],
  })
  await send('write', { baseRevision: 1, json })
})

test('a part of a piece that a language changes goes once the language gives the change up', async () => {
  const text = (id: string) => ({
    id,
    kind: 'text' as const,
    name: id,
    slot: {},
    props: { runs: [{ text: 'Salam' }] },
  })
  const { send } = await connect(false, { 'nav.ti': HI }, doc => {
    const children = [text('ti'), text('su')]
    const root = { id: 'cr', kind: 'column', name: 'cr', slot: {}, children }
    doc.components = [
      { id: 'card', name: 'Card', props: [], variants: [], root },
    ] as SiteDocument['components']
    const use = { id: 'nav', kind: 'instance', name: 'nav', slot: {} } as const
    doc.header.children!.push({ ...use, component: 'card' })
    return {}
  })
  const remove = { op: 'remove', tree: { component: 'card' }, id: 'ti' }
  const apply = (ops: Obj[], refused = false) =>
    send('apply', { baseRevision: 0, key: 'k', ops }, refused)
  const { problems } = await apply([remove], true)
  assert.match(
    problems[0].message,
    /^Its change to "ti" names a part the component does not have: .* the language "en"\. Send setSite first, in the same apply, /,
  )
  const { languages } = await send('describe', { languages: true })
  const list = [languages[0], { ...languages[1], overrides: {} }]
  await apply([{ op: 'setSite', languages: list }, remove])
})

test('the sections profile, which has no apply, names no operation it does not take', async () => {
  const { send } = await connect(false, { logo: HI }, () => ({
    sections: true,
  }))
  const json = { kind: 'Header', children: [] }
  const r = await send('write', { baseRevision: 0, json }, true)
  assert.match(
    r.problems[0].message,
    /First a person takes that change out of site\.json, or culm mcp --full does with setSite\.$/,
  )
})

test('a language, a page write or a restore that makes a box optional says so', async () => {
  const props = {
    label: 'I agree',
    name: 'subject',
    input: 'checkbox',
    required: true,
  }
  const at = { kind: 'field' as const, name: 'ok', slot: {}, props }
  const TICK =
    '"I agree" (id "ok") in the header: a visitor had to tick this box, and need not now.'
  const start = (jsonOps: boolean) =>
    connect(jsonOps, { logo: HI }, doc => {
      const form = { kind: 'form' as const, name: 'fm', slot: {} }
      doc.header.children!.push({
        ...form,
        id: 'fm',
        children: [{ ...at, id: 'ok' }],
      })
      doc.pages.push({
        ...structuredClone(doc.pages[0]!),
        id: 'en',
        slug: '/en',
        lang: 'en',
        root: { ...doc.pages[0]!.root, id: 'enroot', children: [] },
      })
      return {}
    })
  const free = { logo: HI, ok: { props: { required: false } } }
  const compact = await start(true)
  const op = { op: 'site', languages: [{ code: 'en', overrides: free }] }
  const r = await compact.send('write', {
    baseRevision: 0,
    page: 'header',
    ops: [op],
  })
  assert.equal(r.warning, `${TICK} That is on the pages in "en".`)

  const full = await start(false)
  const { languages } = await full.send('describe', { languages: true })
  const list = [languages[0], { ...languages[1], overrides: free }]
  const set = (languages: Obj[], baseRevision: number) =>
    full.send('apply', {
      baseRevision,
      key: `k${baseRevision}`,
      ops: [{ op: 'setSite', languages }],
    })
  assert.equal(
    (await set(list, 0)).warning,
    `${TICK} That is on the pages in "en".`,
  )
  // as it was, then back to where it was optional
  assert.equal((await set(languages, 1)).warning, undefined)
  const back = await full.send('restore', { baseRevision: 2, key: 'r', to: 1 })
  assert.equal(back.warning, `${TICK} That is on the pages in "en".`)
  const patch = [{ id: 'ok', props: { disabled: true } }]
  const page = await full.send('write', {
    baseRevision: 3,
    page: 'header',
    patch,
  })
  assert.ok(JSON.stringify(page).includes(JSON.stringify(TICK).slice(1, -1)))
})
