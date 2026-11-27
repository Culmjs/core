import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { createRegistry, emptySite, type Data } from '@culmjs/core'
import { READ_CAP, memoryStore } from '@culmjs/core/ops'
import starter, { LOOK, STYLES } from '@culmjs/starter'
import { createMcpServer } from '../../src/mcp/server.ts'

const data: Data = { rows: {} }
const closers: (() => Promise<void>)[] = []
after(async () => {
  for (const c of closers) await c()
})

/** A browser whose probe reports each id of `wide()` that the page it loaded holds as past the screen edge; `opened` counts the pages it was asked for. */
const fakeBrowser = (wide: () => string[], opened = { n: 0 }) => {
  let html = ''
  let serve:
    ((url: string) => Promise<{ body: unknown } | undefined>) | undefined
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
      const a = await serve?.(url)
      html = typeof a?.body === 'string' ? a.body : ''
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
          wide: wide()
            .filter(id => html.includes(`id="${id}"`))
            .map(id => ({ id, by: 10 })),
        }
      return expr.includes('fonts.ready') ? true : []
    },
  }
  return {
    version: 'Fake/1',
    newPage: async () => {
      opened.n++
      return page
    },
    close: async () => {},
  }
}

async function connect(
  more: Partial<Parameters<typeof createMcpServer>[0]> = {},
  site = { ...emptySite('Ada', LOOK), styles: STYLES },
) {
  const registry = createRegistry()
  registry.use(starter)
  const store = memoryStore({ s: site })
  let wide: string[] = []
  const opened = { n: 0 }
  const server = createMcpServer({
    store,
    registry,
    site: 's',
    data,
    jsonOps: true,
    browser: fakeBrowser(() => wide, opened) as never,
    ...more,
  })
  const [a, b] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'test', version: '0' })
  await Promise.all([server.connect(b), client.connect(a)])
  closers.push(() => client.close())
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = await client.callTool({ name, arguments: args })
    const text = (r.content as { text: string }[])[0]!.text
    assert.ok(text.length <= READ_CAP, `${name} reply is ${text.length} chars`)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { error: r.isError === true, json: JSON.parse(text) as any, text }
  }
  return {
    call,
    store,
    client,
    opened,
    wide: (ids: string[]) => (wide = ids),
  }
}

const text = (id: string, t = id) => ({ kind: 'text', id, text: t })
const insert = (...nodes: object[]) =>
  nodes.map(node => ({ op: 'insert', node }))
const rows = (n: number) =>
  Array.from({ length: n }, (_, i) =>
    text(`n${String(i + 1).padStart(2, '0')}`),
  )

test('a write without measure or read replies exactly as before: revision and sections', async () => {
  const { call } = await connect()
  const r = await call('write', {
    baseRevision: 0,
    page: 'home',
    ops: insert(text('a')),
  })
  assert.equal(r.error, false, r.text)
  assert.deepEqual(Object.keys(r.json).sort(), ['cut', 'revision', 'sections'])
})

test('write {measure:true} returns the findings of measure {since: the revision before, pages: the pages written}', async () => {
  const { call, wide } = await connect()
  wide(['wid'])
  const w = await call('write', {
    baseRevision: 0,
    page: 'home',
    ops: insert(text('wid'), text('b')),
    measure: true,
  })
  assert.equal(w.error, false, w.text)
  const sep = await call('measure', { since: 0, pages: ['home'] })
  assert.equal(sep.error, false, sep.text)
  assert.ok(sep.json.findings.length > 0, 'the fake browser finds something')
  assert.deepEqual(w.json.measure.findings, sep.json.findings)
  assert.deepEqual(w.json.measure.fixed, sep.json.fixed)
  assert.equal(w.json.measure.revision, w.json.revision)
  assert.equal(w.json.measure.measured, sep.json.measured)
  assert.ok(w.json.measure.findings.every((f: { new?: true }) => f.new))
  // the second write fixes it: the same reply says so
  wide([])
  const fixed = await call('write', {
    baseRevision: w.json.revision,
    page: 'home',
    ops: [{ op: 'remove', id: 'wid' }],
    measure: true,
  })
  assert.equal(fixed.json.measure.findings.length, 0)
  assert.ok(fixed.json.measure.fixed.length > 0, fixed.text)
})

test('measure:{pages,widths,classes} restricts the measurement; the pages default to the pages written', async () => {
  const { call, wide } = await connect()
  wide(['wid'])
  const base = await call('write', {
    baseRevision: 0,
    page: 'about',
    ops: insert(text('wid')),
  })
  assert.equal(base.error, false, base.text)
  const all = await call('write', {
    baseRevision: base.json.revision,
    page: 'about',
    ops: insert(text('c')),
    measure: true,
  })
  const pagesOf = (m: { findings: { page: string }[] }) => [
    ...new Set(m.findings.map(f => f.page)),
  ]
  assert.deepEqual(pagesOf(all.json.measure), ['about'])
  assert.equal(all.json.measure.measured, 6, 'home was not measured')
  const narrow = await call('write', {
    baseRevision: all.json.revision,
    page: 'about',
    ops: insert(text('d')),
    measure: { widths: [390] },
  })
  assert.equal(narrow.json.measure.measured, 2, 'one width, light and dark')
  assert.ok(
    narrow.json.measure.findings
      .filter((f: { check: string }) => f.check === 'off-screen')
      .every((f: { at: string[] }) => f.at.every(a => a.startsWith('390'))),
  )
  const none = await call('write', {
    baseRevision: narrow.json.revision,
    page: 'about',
    ops: insert(text('e')),
    measure: { classes: [1] },
  })
  assert.equal(none.json.measure.findings.length, 0, 'off-screen is class 2')
  const other = await call('write', {
    baseRevision: none.json.revision,
    page: 'about',
    ops: insert(text('f')),
    measure: { pages: ['home'] },
  })
  assert.equal(other.json.measure.measured, 6)
  assert.ok(pagesOf(other.json.measure).every(p => p === 'home'))
})

test('a write that is refused never measures', async () => {
  const { call, opened } = await connect()
  const r = await call('write', {
    baseRevision: 0,
    page: 'home',
    ops: [{ op: 'remove', id: 'nope' }],
    measure: true,
    read: true,
  })
  assert.equal(r.error, true)
  assert.ok(!('measure' in r.json) && !('read' in r.json))
  assert.equal(opened.n, 0)
  const stale = await call('write', {
    baseRevision: 7,
    page: 'home',
    ops: insert(text('a')),
    measure: true,
  })
  assert.equal(stale.json.problems[0].code, 'REVISION_CONFLICT')
  assert.equal(opened.n, 0)
})

test('a measurement that cannot run leaves the write committed and says why in measure.error', async () => {
  const broken = {
    version: 'Fake/1',
    newPage: async () => {
      throw new Error('browser died')
    },
    close: async () => {},
  }
  const { call, store } = await connect({ browser: broken as never })
  const r = await call('write', {
    baseRevision: 0,
    page: 'home',
    ops: insert(text('a')),
    measure: true,
  })
  assert.equal(r.error, false, r.text)
  assert.equal(r.json.revision, 1)
  assert.equal(((await store.head('s')) as { revision: number }).revision, 1)
  assert.match(r.json.measure.error, /browser died/)
  assert.equal(r.json.measure.incomplete[0].page, 'home')
  assert.equal(
    r.json.measure.incomplete[0].problem.code,
    'MEASUREMENT_INCOMPLETE',
  )
  // the store no longer holds the revision measure compares with: still committed
  const noHistory = memoryStore({ s: { ...emptySite('Ada', LOOK) } })
  const get = noHistory.get.bind(noHistory)
  noHistory.get = async (s, n) => (n === 0 ? undefined : get(s, n))
  const k = await connect({ store: noHistory })
  const w = await k.call('write', {
    baseRevision: 0,
    page: 'home',
    ops: insert(text('a')),
    measure: true,
    read: true,
  })
  assert.equal(w.error, false, w.text)
  assert.equal(w.json.revision, 1)
  assert.equal(typeof w.json.measure.error, 'string')
  assert.equal(typeof w.json.read.error, 'string')
})

test('a replay returns the stored receipt; measure runs again only when it is passed again', async () => {
  const { call, store, opened } = await connect()
  const args = {
    baseRevision: 0,
    page: 'home',
    key: 'once',
    ops: insert(text('a')),
  }
  const first = await call('write', { ...args, measure: true })
  assert.equal(first.error, false, first.text)
  const before = opened.n
  const plain = await call('write', args)
  assert.equal(plain.error, false, plain.text)
  assert.ok(!('measure' in plain.json))
  assert.equal(plain.json.revision, first.json.revision)
  assert.deepEqual(plain.json.sections, first.json.sections)
  assert.equal(opened.n, before, 'a plain replay measures nothing')
  const again = await call('write', { ...args, measure: { widths: [390] } })
  assert.equal(again.error, false, again.text)
  assert.equal(again.json.revision, first.json.revision)
  assert.equal(again.json.measure.revision, 1)
  assert.equal(again.json.measure.measured, 2)
  assert.ok(opened.n > before)
  assert.equal(((await store.head('s')) as { revision: number }).revision, 1)
  // another body under the same key is still a conflict
  const other = await call('write', { ...args, ops: insert(text('z')) })
  assert.equal(other.json.problems[0].code, 'KEY_CONFLICT')
})

test('with findings for 90 nodes and a read of 30 sections the reply stays under the read cap and says it was cut', async () => {
  const { call, wide } = await connect()
  const sections = Array.from({ length: 30 }, (_, i) => ({
    kind: 'column',
    id: `c${String(i + 1).padStart(2, '0')}`,
    children: ['a', 'b', 'c'].map(k =>
      text(`c${String(i + 1).padStart(2, '0')}${k}`),
    ),
  }))
  wide(sections.flatMap(c => c.children.map(k => k.id)))
  const r = await call('write', {
    baseRevision: 0,
    page: 'home',
    ops: insert(...sections),
    measure: true,
    read: true,
  })
  assert.equal(r.error, false, r.text)
  assert.ok(r.text.length <= READ_CAP)
  assert.equal(r.json.cut, true)
  assert.equal(r.json.measure.cut, true)
  assert.ok(r.json.measure.findings.length > 0)
  assert.ok(r.json.read.length > 0)
  assert.equal(r.json.read[0].id, 'c01', 'what is kept is the first rows')
  assert.equal(r.json.sections.length, 30, 'the section ids are cut last')
  // what the read and the measurement alone would hold does not fit together
  const alone = await call('measure', { since: 0, pages: ['home'] })
  assert.ok(alone.text.length > READ_CAP / 2)
})

test('a read entry whose subtree is too large to share the reply has no node and says so', async () => {
  const { call } = await connect()
  const r = await call('write', {
    baseRevision: 0,
    page: 'home',
    ops: insert({ kind: 'column', id: 'wrap', children: rows(90) }),
    read: true,
  })
  assert.equal(r.error, false, r.text)
  assert.equal(r.json.read[0].id, 'wrap')
  assert.equal(r.json.read[0].cut, true)
  assert.ok(!('node' in r.json.read[0]))
  assert.equal(r.json.read[0].children, 90)
  assert.equal(r.json.cut, true)
})

test('findings in a write reply go through scrubFinding exactly as in measure', async () => {
  const scrub = <F extends { message: string }>(f: F): F => ({
    ...f,
    message: f.message.replace(/past the screen/g, 'SCRUBBED'),
  })
  const { call, wide } = await connect({ scrubFinding: scrub })
  wide(['wid'])
  const w = await call('write', {
    baseRevision: 0,
    page: 'home',
    ops: insert(text('wid')),
    measure: true,
  })
  const sep = await call('measure', { since: 0, pages: ['home'] })
  assert.ok(sep.json.findings[0].message.includes('SCRUBBED'))
  assert.ok(!w.text.includes('past the screen'), w.text)
  assert.deepEqual(w.json.measure.findings, sep.json.findings)
})

test('write {read:true} returns what find gives for the created nodes and the changed ones', async () => {
  const { call } = await connect()
  const w = await call('write', {
    baseRevision: 0,
    page: 'home',
    ops: insert(
      {
        kind: 'column',
        id: 'intro',
        children: [text('t1', 'Hello'), { kind: 'text', text: 'No id' }],
      },
      text('t2', 'World'),
    ),
    read: true,
  })
  assert.equal(w.error, false, w.text)
  assert.ok(!('measure' in w.json))
  assert.deepEqual(
    w.json.read.map((n: { id: string }) => n.id),
    ['intro', 't2'],
  )
  for (const n of w.json.read) {
    const f = await call('find', { id: n.id, full: true })
    assert.deepEqual(n, f.json.matches[0])
  }
  assert.equal(w.json.read[0].node.children.length, 2)
  // a changed node: its own entry, without its subtree
  const u = await call('write', {
    baseRevision: w.json.revision,
    page: 'home',
    ops: [{ op: 'update', id: 't2', text: 'Changed' }],
    read: true,
  })
  assert.deepEqual(
    u.json.read.map((n: { id: string }) => n.id),
    ['t2'],
  )
  assert.equal(u.json.read[0].text, 'Changed')
  const one = await call('find', { id: 't2' })
  assert.deepEqual(u.json.read[0], one.json.matches[0])
})

test('the read of a write is redacted as find is', async () => {
  const redact = (doc: object) =>
    JSON.parse(JSON.stringify(doc).replaceAll('PKGSECRET', '[package]'))
  const { call } = await connect({ redact })
  const w = await call('write', {
    baseRevision: 0,
    page: 'home',
    ops: insert(text('s1', 'PKGSECRET offer')),
    read: true,
  })
  assert.equal(w.error, false, w.text)
  assert.ok(!w.text.includes('PKGSECRET'), w.text)
  assert.equal(w.json.read[0].text, '[package] offer')
  const f = await call('find', { id: 's1', full: true })
  assert.deepEqual(w.json.read[0], f.json.matches[0])
})

test('measure and read accept only their types; a refusal writes nothing', async () => {
  const { call, store } = await connect()
  const ops = insert(text('a'))
  for (const bad of [
    { measure: 'yes' },
    { measure: 1 },
    { measure: { pages: 'home' } },
    { measure: { widths: ['390'] } },
    { measure: { classes: [4] } },
    { measure: { since: 0 } },
    { read: 'yes' },
    { read: { depth: 1 } },
  ]) {
    const r = await call('write', {
      baseRevision: 0,
      page: 'home',
      ops,
      ...bad,
    })
    assert.equal(r.error, true, JSON.stringify(bad))
    assert.equal(r.json.problems[0].code, 'INVALID_OPERATION')
    assert.match(r.json.problems[0].path, /^(measure|read)$/)
  }
  assert.equal(((await store.head('s')) as { revision: number }).revision, 0)
  const off = await call('write', {
    baseRevision: 0,
    page: 'home',
    ops,
    measure: false,
    read: false,
  })
  assert.equal(off.error, false, off.text)
  assert.deepEqual(Object.keys(off.json).sort(), [
    'cut',
    'revision',
    'sections',
  ])
})

test('a header edit measures the first page only; a theme change measures every page', async () => {
  const { call, wide } = await connect()
  wide(['hd'])
  const two = await call('write', {
    baseRevision: 0,
    page: 'about',
    ops: insert(text('ab')),
  })
  const r = await call('write', {
    baseRevision: two.json.revision,
    page: 'header',
    ops: insert(text('hd')),
    measure: true,
  })
  assert.equal(r.error, false, r.text)
  assert.equal(r.json.measure.measured, 6, 'one page, three widths, two themes')
  assert.deepEqual(
    [...new Set(r.json.measure.findings.map((f: { page: string }) => f.page))],
    ['home'],
  )
  const all = await call('write', {
    baseRevision: r.json.revision,
    page: 'about',
    ops: [{ op: 'theme', value: { brand: '#a04030' } }],
    measure: true,
  })
  assert.equal(all.error, false, all.text)
  assert.equal(all.json.measure.measured, 12)
  // a new font on one node is not a change to every page
  const font = await call('write', {
    baseRevision: all.json.revision,
    page: 'about',
    ops: insert({
      kind: 'text',
      id: 'fn',
      text: 'a',
      style: { font: 'Roboto' },
    }),
    measure: true,
  })
  assert.equal(font.json.measure.measured, 6)
})

test('live operations are offered only where the site starts with backends, values or live sources', async () => {
  const writeTool = async (c: Awaited<ReturnType<typeof connect>>) => {
    const t = (await c.client.listTools()).tools.find(x => x.name === 'write')!
    return JSON.stringify(t)
  }
  const bare = await connect()
  const bareText = await writeTool(bare)
  for (const word of ['setValues', 'setLiveSources', '"live"'])
    assert.ok(!bareText.includes(word), word)
  const rich = await connect({}, {
    ...emptySite('Ada', LOOK),
    backends: [{ name: 'api', url: 'https://api.example.com' }],
  } as never)
  const richText = await writeTool(rich)
  for (const word of ['setValues', 'setLiveSources', '"live"'])
    assert.ok(richText.includes(word), word)
  assert.ok(richText.length - bareText.length > 400)
  // a write that uses them on a bare site is refused, with the way out
  for (const ops of [
    [{ op: 'setValues', values: [] }],
    [{ op: 'setLiveSources', sources: [] }],
    [{ op: 'update', id: 'x', live: null }],
    insert({ kind: 'column', id: 'c', children: [{ ...text('k'), live: {} }] }),
  ]) {
    const r = await bare.call('write', { baseRevision: 0, page: 'home', ops })
    assert.equal(r.error, true, JSON.stringify(ops))
    assert.equal(r.json.problems[0].code, 'INVALID_OPERATION')
    assert.match(r.json.problems[0].message, /backend/)
  }
  // an ordinary write is not touched by it
  const ok = await bare.call('write', {
    baseRevision: 0,
    page: 'home',
    ops: insert(text('a')),
  })
  assert.equal(ok.error, false, ok.text)
})

test('scripted flow: one write {measure, read} replaces write + find + measure', async () => {
  const flow = async (one: boolean) => {
    const { call, wide } = await connect()
    wide(['wid'])
    const ops = insert({
      kind: 'column',
      id: 'sec',
      children: [text('wid'), text('b')],
    })
    const sizes: number[] = []
    if (one) {
      sizes.push(
        (
          await call('write', {
            baseRevision: 0,
            page: 'home',
            ops,
            measure: true,
            read: true,
          })
        ).text.length,
      )
    } else {
      sizes.push(
        (await call('write', { baseRevision: 0, page: 'home', ops })).text
          .length,
      )
      sizes.push((await call('find', { id: 'sec', full: true })).text.length)
      sizes.push(
        (await call('measure', { since: 0, pages: ['home'] })).text.length,
      )
    }
    return sizes
  }
  const three = await flow(false)
  const one = await flow(true)
  const sum = three.reduce((a, b) => a + b, 0)
  console.log(
    `flow: write+find+measure = ${three.join('+')} = ${sum} chars in 3 calls; write{measure,read} = ${one[0]} chars in 1 call`,
  )
  assert.equal(three.length, 3)
  assert.equal(one.length, 1)
  assert.ok(one[0]! < sum)
})
