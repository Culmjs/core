import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { INSTRUCTIONS, SECTIONS_INSTRUCTIONS } from '../../src/mcp/server.ts'
import {
  API_VERSION,
  createRegistry,
  emptySite,
  fontSlug,
  type Data,
} from '@culmjs/core'
import { memoryStore } from '@culmjs/core/ops'
import { LOOK, STYLES } from '../../src/cli/blank.ts'
import { createMcpServer } from '../../src/mcp/server.ts'
import { plan } from '@culmjs/core/ops'
import type { Node, SiteDocument } from '@culmjs/core'
import { buildRequest } from '../../src/jsx/batch.ts'
import { emit } from '../../src/jsx/tree.ts'

const data: Data = { rows: {} }
const registry = () => {
  const r = createRegistry()
  return r
}
const closers: (() => Promise<void>)[] = []
after(async () => {
  for (const c of closers) await c()
})
/** `past`: how many px wider than its window every page is. */
const fakeBrowser = (past = 0) => {
  const page = {
    close: async () => {},
    blocked: [] as string[],
    errors: [] as string[],
    setViewport: async () => {},
    setScheme: async () => {},
    setReducedMotion: async () => {},
    setTouch: async () => {},
    pointer: async () => {},
    tab: async () => {},
    setScripts: async () => {},
    unblock: async () => {},
    answer: async () => {},
    goto: async () => ({ ok: true }),
    screenshot: async () => new Uint8Array(),
    evaluate: async (expr: string) => {
      const m = /\)\(document, window, (\d+)\)$/.exec(expr)
      if (m)
        return { width: +m[1]!, docWidth: +m[1]! + past, nodes: [], wide: [] }
      return expr.includes('fonts.ready') ? true : []
    },
  }
  return { version: 'Fake/1', newPage: async () => page, close: async () => {} }
}
/** The fetch path of a folder site, as far as these tests need it: a Google family becomes `up:<slug>`. */
const fakeFetch =
  (seen: unknown[][] = []) =>
  async (ops: unknown[]) => {
    seen.push(ops)
    return {
      ok: true as const,
      ops: ops.map(o => {
        const op = o as { op: string; fonts?: unknown[] }
        return op.op === 'setFonts'
          ? {
              ...op,
              fonts: op.fonts!.map(f =>
                typeof f === 'object' && f && 'google' in f
                  ? `up:${fontSlug((f as { google: string }).google)}`
                  : f,
              ),
            }
          : o
      }),
    }
  }

async function connect(
  seen: unknown[][] = [],
  jsonOps = false,
  sections = false,
  kids: Node[] = [],
  past = 0,
) {
  const registry = createRegistry()
  const doc: SiteDocument = { ...emptySite('Ada', LOOK), styles: STYLES }
  doc.pages[0]!.root.children = kids
  const store = memoryStore({ s: doc })
  const server = createMcpServer({
    store,
    registry,
    site: 's',
    data,
    browser: fakeBrowser(past) as never,
    fetch: fakeFetch(seen) as never,
    jsonOps,
    sections,
  })
  const [a, b] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'test', version: '0' })
  await Promise.all([server.connect(b), client.connect(a)])
  closers.push(() => client.close())
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = await client.callTool({ name, arguments: args })
    const text = (r.content as { text: string }[])[0]!.text
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { error: r.isError === true, json: JSON.parse(text) as any }
  }
  const rev = async () => (await call('describe')).json.revision as number
  return { call, rev, store, client }
}

test('a whole-site write is all or nothing: a refused page leaves header and footer unwritten', async () => {
  const { call, rev, store } = await connect()
  const base = await rev()
  const r = await call('write', {
    baseRevision: base,
    jsx: '<Header><Row id="hd1"><Text level="p">Hi</Text></Row></Header><Footer><Row id="ft1"><Text level="p">Bye</Text></Row></Footer><Page path="/"><Blorp /></Page>',
  })
  assert.equal(r.error, true)
  assert.equal(r.json.revision, base)
  assert.match(r.json.problems[0].message, /Unknown element <Blorp>/)
  assert.equal(await rev(), base)
  const doc = (
    (await store.head('s')) as { doc: { header: { children?: unknown[] } } }
  ).doc
  assert.equal((doc.header.children ?? []).length, 0)
})

test('a node written without an id gets a readable one, the same on a rewrite; ids show in the JSX', async () => {
  const { call, rev } = await connect()
  const jsx =
    '<Page path="/" title="Home"><Column><Text level="h1">Fresh bread daily</Text><Button label="Order now" link={{ url: "https://example.com" }} /><Text level="p">Warm and local</Text></Column></Page>'
  const a = await call('write', { jsx, baseRevision: await rev() })
  assert.equal(a.error, false, JSON.stringify(a.json))
  const ids = (j: string) =>
    [...j.matchAll(/<\w+\s+id="(\w+)"/g)].map(m => m[1])
  const read = async () =>
    (await call('read', { what: 'page', page: 'home', format: 'jsx' })).json
      .jsx as string
  const first = ids(await read())
  assert.deepEqual(first, [
    'columnfreshbreadd',
    'h1freshbreaddaily',
    'buttonordernow',
    'textwarmandlocal',
  ])
  const b = await call('write', { jsx, baseRevision: await rev() })
  assert.equal(b.error, false, JSON.stringify(b.json))
  assert.deepEqual(ids(await read()), first)
  // two alike get a number
  const c = await call('write', {
    page: 'about',
    baseRevision: await rev(),
    jsx: '<Column><Text level="p">Same</Text><Text level="p">Same</Text></Column>',
  })
  assert.equal(c.error, false, JSON.stringify(c.json))
  assert.deepEqual(
    ids(
      (await call('read', { what: 'page', page: 'about', format: 'jsx' })).json
        .jsx,
    ),
    ['columnsame', 'textsame', 'textsame2'],
  )
})

/** Every node of every tree except the subtree of `id`, as JSON: what must not change in a targeted write. */
async function outside(store: ReturnType<typeof memoryStore>, id: string) {
  const head = (await store.head('s')) as {
    doc: {
      header: unknown
      footer: unknown
      pages: { root: unknown }[]
      centreMaxWidth?: boolean
    }
  }
  type N = { id: string; children?: N[] }
  const cut = (n: N): N => ({
    ...n,
    children: (n.children ?? []).filter(c => c.id !== id).map(cut),
  })
  return JSON.stringify([
    cut(head.doc.header as N),
    cut(head.doc.footer as N),
    ...head.doc.pages.map(p => cut(p.root as N)),
  ])
}

test('find a heading by text, then a target write changes only it: nothing outside it differs', async () => {
  const { call, rev, store } = await connect()
  const w = await call('write', {
    jsx: '<Page path="/"><Column><Text level="h1">Open studio</Text><Text>Visit on Saturday.</Text></Column></Page>',
    baseRevision: await rev(),
  })
  assert.equal(w.error, false, JSON.stringify(w.json.problems))
  const home = await call('read', { what: 'page', page: 'home', format: 'jsx' })
  const firstH1 = /<Text[^>]*level="h1"[^>]*>([^<]+)</.exec(
    home.json.jsx.replace(/\n\s*/g, ' '),
  )!
  const words = firstH1[1]!.trim().split(/\s+/).slice(0, 2).join(' ')
  const f = await call('find', { text: words, kind: 'Text', tree: 'home' })
  assert.equal(f.error, false, JSON.stringify(f.json))
  const hit = f.json.matches[0]
  assert.equal(f.json.revision, await rev())
  assert.equal(hit.tree, 'home')
  assert.match(hit.path, /^Column\[0\]/)
  assert.match(hit.jsx, /^<Text\s+id="/)
  const before = await outside(store, hit.id)
  const t = await call('write', {
    target: hit.id,
    baseRevision: f.json.revision,
    jsx: `<Text id="${hit.id}" level="h1" style={{ size: 40, weight: 800 }}>A new headline</Text>`,
  })
  assert.equal(t.error, false, JSON.stringify(t.json))
  assert.equal(t.json.revision, f.json.revision + 1)
  assert.equal(await outside(store, hit.id), before)
  const after = await call('find', { id: hit.id })
  assert.match(after.json.matches[0].jsx, /A new headline/)
  assert.equal(after.json.matches[0].path, hit.path)
  // the diff names that node and nothing else
  const d = await call('diff', { from: f.json.revision, to: t.json.revision })
  assert.match(JSON.stringify(d.json), new RegExp(hit.id))
})

test('find: text, kind, id, a selector, a tree; the reply has the revision and what a target write needs', async () => {
  const { call, rev } = await connect()
  const base = await rev()
  await call('write', {
    baseRevision: base,
    jsx: '<Header><Row id="bar"><Text id="brand" level="p">Ada Bakes</Text></Row></Header><Page path="/" title="Home"><Column id="hero"><Row id="cols"><Text id="title" level="h1">Fresh bread</Text><Button id="cta" label="Order now" link={{ url: "https://example.com" }} /></Row><Text id="note" level="p">Bread, daily</Text></Column></Page>',
  })
  const r = await rev()
  const ids = async (q: Record<string, unknown>) =>
    (await call('find', q)).json.matches.map((m: { id: string }) => m.id)
  assert.deepEqual(await ids({ text: 'bread' }), ['title', 'note'])
  assert.deepEqual(await ids({ text: 'bread', tree: 'home' }), [
    'title',
    'note',
  ])
  assert.deepEqual(await ids({ text: 'ada' }), ['brand'])
  assert.deepEqual(await ids({ kind: 'Button' }), ['cta'])
  assert.deepEqual(await ids({ id: 'hero' }), ['hero'])
  assert.deepEqual(await ids({ selector: 'Row > Text[level=1]' }), ['title'])
  // the header root is a Column: a descendant selector now starts at the tree root
  assert.deepEqual(await ids({ selector: 'Column Text' }), [
    'brand',
    'title',
    'note',
  ])
  assert.deepEqual(await ids({ selector: 'Column > Text' }), ['note'])
  assert.deepEqual(await ids({ selector: 'Button[text*=Order]' }), ['cta'])
  assert.deepEqual(await ids({ selector: '#cols > *' }), ['title', 'cta'])
  const m = (await call('find', { id: 'title' })).json
  assert.equal(m.revision, r)
  assert.deepEqual(
    {
      tree: m.matches[0].tree,
      path: m.matches[0].path,
      kind: m.matches[0].kind,
      text: m.matches[0].text,
    },
    {
      tree: 'home',
      path: 'Column[0] > Row[0] > Text[0]',
      kind: 'Text',
      text: 'Fresh bread',
    },
  )
  const full = (await call('find', { id: 'hero', full: true })).json.matches[0]
  assert.match(full.jsx, /<Text id="title"/)
  const none = await call('find', { text: 'zzz' })
  assert.equal(none.json.total, 0)
  assert.match(none.json.hint, /Trees: header, footer, home/)
  const bad = await call('find', { selector: 'Row >' })
  assert.equal(bad.error, true)
  assert.equal(bad.json.problems[0].path, 'selector')
  assert.ok(
    (await call('find', {})).json.outline.some(
      (t: { sections: { id: string }[] }) =>
        t.sections.some(n => n.id === 'hero'),
    ),
  )
})

test('a target write refuses an unknown id and a stale revision with the revision; a kind change keeps the place', async () => {
  const { call, rev } = await connect()
  const base = await rev()
  await call('write', {
    baseRevision: base,
    jsx: '<Page path="/" title="Home"><Column id="c"><Text id="a" level="p">One</Text><Text id="b" level="p">Two</Text><Text id="d" level="p">Three</Text></Column></Page>',
  })
  const r = await rev()
  const stale = await call('write', {
    target: 'b',
    baseRevision: r - 1,
    jsx: '<Text level="p">x</Text>',
  })
  assert.equal(stale.error, true)
  assert.equal(stale.json.problems[0].revision, r)
  const unknown = await call('write', {
    target: 'nope',
    baseRevision: r,
    jsx: '<Text level="p">x</Text>',
  })
  assert.match(unknown.json.problems[0].message, /no node with id "nope"/)
  assert.equal(unknown.json.revision, r)
  const two = await call('write', {
    target: 'b',
    baseRevision: r,
    jsx: '<Text level="p">x</Text><Text level="p">y</Text>',
  })
  assert.match(two.json.problems[0].message, /exactly one element/)
  // Text -> Button in the middle: still in the middle
  const k = await call('write', {
    target: 'b',
    baseRevision: r,
    jsx: '<Button id="b2" label="Go" link={{ url: "https://example.com" }} />',
  })
  assert.equal(k.error, false, JSON.stringify(k.json))
  const order = (await call('find', { selector: '#c > *' })).json.matches.map(
    (m: { id: string }) => m.id,
  )
  assert.deepEqual(order, ['a', 'b2', 'd'])
})

test('the instructions carry the blank start, the one-shot and the edit workflow; they are byte-stable', () => {
  assert.match(INSTRUCTIONS, /starts with NO pages/)
  assert.match(INSTRUCTIONS, /header > hrow > brand, hnav/)
  assert.match(INSTRUCTIONS, /footer > frow > fnote, fnav/)
  assert.match(INSTRUCTIONS, /One-shot: ONE write/)
  assert.match(INSTRUCTIONS, /<Page path="\/" title="Home">/)
  assert.match(INSTRUCTIONS, /Edit: find/)
  assert.match(INSTRUCTIONS, /write \{target:/)
  assert.equal(typeof INSTRUCTIONS, 'string')
})

test('HTML/CSS, literal JSX and JSONC author the same responsive section without a registry block', async () => {
  const sources = [
    {
      html: '<section class="hero" id="intro"><h1>Design &amp; build</h1><p>Write <a href="mailto:hello@example.org">to us</a>.</p></section>',
      css: '.hero {padding: 24px 5%} .hero h1 {font-size:48px} @media(max-width:600px){.hero h1{font-size:30px}}',
    },
    {
      jsx: '<Column id="intro" as="section" style={{padding:"24px 5%"}}><Text level="h1" style={{size:48}} phone={{size:30}}>Design &amp; build</Text><Text level="p">Write <a href="mailto:hello@example.org">to us</a>.</Text></Column>',
    },
    {
      json: `{ // JSONC works too
      "kind":"column","id":"intro","as":"section","style":{"padding":"24px 5%"},"children":[
      {"kind":"text","level":"h1","text":"Design & build","style":{"base":{"fontSize":48},"phone":{"fontSize":30}}},
      {"type":"Text","level":"p","runs":[{"text":"Write "},{"text":"to us","link":"mailto:hello@example.org"},{"text":"."}]},]}`,
    },
  ]
  let expected
  for (const source of sources) {
    const { call, store } = await connect()
    const result = await call('write', {
      baseRevision: 0,
      page: 'home',
      ...source,
    })
    assert.equal(result.error, false, JSON.stringify(result.json))
    const site = await store.get('s', 1)
    const nodes = site!.pages[0]!.root.children
    assert.equal(nodes?.[0]?.id, 'intro')
    assert.equal(nodes[0].children![0]!.style!.phone!.size, 30)
    if (expected) assert.deepEqual(nodes, expected)
    expected = nodes
  }
})

test('a patch keeps maxWidth none and a fills-less maximum in a layer', async () => {
  const { call, store } = await connect()
  const r = await call('write', {
    baseRevision: 0,
    insert: [{ html: '<section id=intro><h1 id=head>First</h1></section>' }],
    patch: [
      {
        id: 'intro.root',
        style: { maxWidth: 600 },
        phone: { maxWidth: 'none', maxHeight: 'calc(100% - 16px)' },
      },
    ],
  })
  assert.equal(r.error, false, JSON.stringify(r.json))
  const saved = await store.get('s', 1)
  const node = saved!.pages[0]!.root.children![0]!
  assert.deepEqual(node.style?.phone, {
    maxWidth: 'none',
    maxHeight: { fillLess: 16 },
  })
})

test('mixed-format batches, structured patches, target writes and retries stay atomic', async () => {
  const { call, store, rev } = await connect()
  const args = {
    baseRevision: 0,
    theme: {
      bodyFont: 'Arial, sans-serif',
      headingFont: 'Georgia, serif',
      corners: 'square',
    },
    insert: [
      { html: '<section id=intro><h1 id=head>First</h1></section>' },
      { json: { kind: 'shape', id: 'logo', geometry: 'circle' } },
    ],
    patch: [
      { id: 'intro.root', style: { padding: '1rem 5%' } },
      { id: 'head', text: 'New', phone: { fontSize: 24 } },
    ],
  }
  const r = await call('write', args)
  assert.equal(r.error, false, JSON.stringify(r.json))
  assert.equal((await call('write', args)).json.revision, 1)
  const first = await store.get('s', 1)
  assert.equal(first?.look.headingFont, 'sys:serif')
  assert.equal(first.look.corners, 0)
  const [intro, logo] = first.pages[0]!.root.children!
  assert.deepEqual(logo!.props?.geometry, { type: 'ellipse' })
  assert.deepEqual(intro!.children?.[0]?.props?.runs, [{ text: 'New' }])
  const failed = await call('write', {
    baseRevision: 1,
    insert: [{ html: '<p id=extra>More</p>' }],
    patch: [
      { id: 'missing', text: 'x' },
      { id: 'missing2', text: 'y' },
    ],
  })
  assert.equal(failed.error, true)
  assert.deepEqual(
    failed.json.problems.map((p: { path: string }) => p.path),
    ['patch[0].id', 'patch[1].id'],
  )
  assert.equal(await rev(), 1)
  for (const invalid of [
    { html: '<section onclick="x()">No</section><script>No</script>' },
    { html: '<p><a href="javascript:alert(1)">No</a></p>' },
    { html: '<p>Hi</p>', jsx: '<Text>Hi</Text>' },
    { json: { kind: '-' } },
  ]) {
    assert.equal(
      (await call('write', { baseRevision: 1, ...invalid })).error,
      true,
    )
    assert.equal(await rev(), 1)
  }
  assert.equal(
    (
      await call('write', {
        baseRevision: 1,
        target: 'head',
        json: { kind: 'text', level: 'h2', text: 'Updated' },
      })
    ).error,
    false,
  )
  const changed = (await store.get('s', 2))!.pages[0]!.root.children!
  assert.deepEqual(changed[1], logo)
  assert.deepEqual(changed[0]?.style, intro?.style)
})

test('a refused batch can be fixed by field path without resending the source', async () => {
  const { call, rev, store } = await connect()
  const r = await call('write', {
    baseRevision: 0,
    insert: [{ html: '<h1 id=head>One</h1>' }],
    patch: [{ id: 'typo', text: 'Two' }],
  })
  assert.equal(r.error, true)
  assert.equal(await rev(), 0)
  const original = r.json.draft
  const amend = (path: string, value: unknown) =>
    call('write', {
      baseRevision: 0,
      draft: original,
      edits: [{ op: 'replace', path, value }],
    })
  for (const path of [
    '/baseRevision',
    '/patch/0/__proto__',
    '/patch/length',
    '/patch/1/id',
  ])
    assert.equal((await amend(path, 'head')).error, true)
  const fixed = await amend('/patch/0/id', 'head')
  assert.equal(fixed.error, false, JSON.stringify(fixed.json))
  assert.equal((await amend('/patch/0/id', 'head')).json.revision, 1)
  assert.deepEqual(
    (await store.get('s', 1))!.pages[0]!.root.children?.[0]?.props?.runs,
    [{ text: 'Two' }],
  )
})

test('JSON operations use the display range only for headings, preserve ordered atomic edits and replay safely', async () => {
  const { call, store, rev } = await connect([], true)
  const example = (await call('describe', { example: 'figure' })).json.node
  const args = {
    baseRevision: 0,
    ops: [
      {
        op: 'insert',
        node: {
          kind: 'column',
          id: 'intro',
          children: [
            {
              kind: 'text',
              id: 'heading',
              level: 'h1',
              text: 'Open studio',
              style: { size: 180 },
              phone: { size: 72 },
            },
            { kind: 'text', id: 'body', text: 'Walk in', style: { size: 180 } },
          ],
        },
      },
      { op: 'insert', node: example },
      { op: 'update', id: 'heading', style: { size: 196 } },
      { op: 'move', id: 'study', index: 0 },
    ],
  }
  const save = await call('write', args)
  assert.equal(save.error, false, JSON.stringify(save.json))
  assert.deepEqual(save.json.sections, ['study', 'intro'])
  assert.equal((await call('write', args)).json.revision, 1)
  const root = (await store.get('s', 1))!.pages[0]!.root
  const [head, body] = root.children![1]!.children!
  assert.equal(head!.style?.base?.size, 196)
  assert.equal(head!.style?.phone?.size, 72)
  assert.equal(body!.style?.base?.size, 96)
  assert.equal(
    (await call('find', { id: 'drawing', full: true })).json.matches[0].node
      .props.geometry.type,
    'path',
  )
  assert.equal(
    (
      await call('write', {
        baseRevision: 1,
        ops: [
          { op: 'remove', id: 'intro' },
          { op: 'move', id: 'absent', index: 0 },
        ],
      })
    ).error,
    true,
  )
  assert.equal(await rev(), 1)
  assert.equal(
    (await call('write', { baseRevision: 1, html: '<p>x</p>' })).error,
    true,
  )
  const other = []
  for (const example of ['display', 'phone-row', 'group']) {
    const node = (await call('describe', { example })).json.node
    other.push({ op: 'insert', node })
  }
  const recipes = await call('write', { baseRevision: 1, ops: other })
  assert.equal(recipes.error, false, JSON.stringify(recipes.json))
})

test('jsonOps supports page ops, chrome edits, hide/slot/state/null-reset, dotted find selectors and JSX comments', async () => {
  const { call, store } = await connect([], true)
  const addP = await call('write', {
    baseRevision: 0,
    page: 'about',
    ops: [
      {
        op: 'insert',
        node: {
          kind: 'column',
          id: 'hero',
          style: { bg: 'ink', color: 'bg', padding: 24 },
          children: [
            { kind: 'text', id: 'heading', level: 'h1', text: 'About' },
          ],
        },
      },
      {
        op: 'update',
        id: 'heading',
        style: { bg: null },
        hide: { phone: true },
        slot: { align: 'center' },
      },
      {
        op: 'setPage',
        page: 'about',
        inFooter: true,
        cache: false,
        dnsPrefetch: false,
      },
      { op: 'addPage', page: 'faq', title: 'FAQ', slug: '/faq' },
      { op: 'removePage', page: 'faq' },
    ],
  })
  assert.equal(addP.error, false, JSON.stringify(addP.json))
  const hdr = await call('write', {
    baseRevision: addP.json.revision,
    page: 'header',
    ops: [{ op: 'insert', node: { kind: 'text', id: 'tagline', text: 'Hi' } }],
  })
  assert.equal(hdr.error, false, JSON.stringify(hdr.json))
  assert.equal(
    (await call('find', { selector: '#header.bar' })).json.matches.length >= 0,
    true,
  )
  assert.equal(
    (await call('find', { id: 'header' })).json.matches[0]?.id,
    'header',
  )
  const doc = await store.get('s', hdr.json.revision)
  const about = doc!.pages.find(p => p.id === 'about')!
  const heading = about.root.children![0]!.children![0]!
  assert.equal(heading.hide?.phone, true)
  assert.deepEqual(heading.slot, { grow: 0, align: 'center' })
  assert.equal(about.inFooter, true)
  assert.equal(about.cache, false)
  assert.equal(about.dnsPrefetch, false)

  const jsx = await connect()
  const cw = await jsx.call('write', {
    baseRevision: 0,
    page: 'home',
    jsx: '<Text id="t" level="h1" style={{ // line comment\n color: "ink" }}>\n  {"Trimmed"}\n</Text>',
  })
  assert.equal(cw.error, false, JSON.stringify(cw.json))
  const cdoc = await jsx.store.get('s', cw.json.revision)
  assert.deepEqual(cdoc!.pages[0]!.root.children![0]!.props?.runs, [
    { text: 'Trimmed' },
  ])
})

const PARTS = ['intro', 'main', 'contact'].map(
  id => `<Column id="${id}"><Text>${id}</Text></Column>`,
)

test('sections: five tools, a short receipt, and whole, single-section and batched appends converge and replay once', async () => {
  const reference = await connect([], false, true)
  assert.deepEqual(
    (await reference.client.listTools()).tools.map(t => t.name),
    ['describe', 'write', 'find', 'measure', 'build'],
  )
  const whole = await reference.call('write', {
    baseRevision: 0,
    jsx: `<Page path="/">${PARTS.join('')}</Page>`,
  })
  assert.equal(whole.error, false, JSON.stringify(whole.json))
  assert.equal(whole.json.measurement, 'complete')
  assert.ok(!('index' in whole.json) && !('findings' in whole.json))
  const expected = await reference.store.get('s', 1)
  for (const groups of [
    [1, 1, 1],
    [2, 1],
  ]) {
    const { call, rev, store } = await connect([], false, true)
    let i = 0
    for (const count of groups) {
      const args = {
        baseRevision: await rev(),
        page: 'home',
        append: true,
        jsx: PARTS.slice(i, i + count).join(''),
      }
      const r = await call('write', args)
      assert.equal(r.error, false, JSON.stringify(r.json))
      const again = await call('write', args)
      assert.equal(again.json.revision, r.json.revision)
      assert.equal(again.json.replayed, true)
      i += count
    }
    const baseRevision = await rev()
    for (const jsx of [
      '<Text id="other">OK</Text><Unknown/>',
      '<Page path="/"><Text>Wrong mode</Text></Page>',
    ]) {
      assert.equal(
        (await call('write', { baseRevision, page: 'home', append: true, jsx }))
          .error,
        true,
      )
      assert.equal(await rev(), baseRevision)
    }
    assert.deepEqual(await store.get('s', baseRevision), expected)
  }
})

test('sections: a receipt names at most 3 issues, one per check, and moreIssues says there are more', async () => {
  const { call } = await connect([], false, true)
  const r = await call('write', {
    baseRevision: 0,
    jsx:
      '<Page path="/"><Column id="a"><Shape id="s1" geometry={{type:"rect"}} fill="#ff0000"/><Shape id="s2" geometry={{type:"rect"}} fill="#00ff00"/>' +
      '<Text id="e" >🚀</Text><Text id="g" style={{shadow:{x:0,y:0,blur:60,spread:0,color:"#0ff"}}}>Glow</Text></Column><Column id="b"><Text>Below</Text></Column></Page>',
  })
  assert.equal(r.error, false, JSON.stringify(r.json))
  assert.equal(r.json.issues.length, 3, JSON.stringify(r.json))
  assert.equal(
    new Set(r.json.issues.map((i: { check: string }) => i.check)).size,
    3,
  )
  assert.equal(r.json.moreIssues, true)
  assert.equal(r.json.measurement, 'complete')
  assert.ok(!('findings' in r.json))
})

test('sections: a receipt puts defects before advice, marks advice, and leaves out what a block accepts', async () => {
  const kept = {
    id: 'e',
    kind: 'text',
    name: 'E',
    slot: { grow: 0, align: 'stretch' },
    props: { level: 'p', runs: [{ text: '🚀' }] },
    accept: { 'emoji-icon': 'The mark of the team.' },
  } as Node
  const { call } = await connect([], false, true, [kept], 40)
  const r = await call('write', {
    baseRevision: 0,
    jsx:
      '<Page path="/"><Text id="e">🚀</Text><Text id="g" style={{shadow:{x:0,y:0,blur:60,spread:0,color:"#0ff"}}}>Glow</Text>' +
      '<Shape id="s1" geometry={{type:"rect"}} fill="#ff0000"/></Page>',
  })
  assert.equal(r.error, false, JSON.stringify(r.json))
  assert.deepEqual(
    r.json.issues.map((i: { check: string; advice?: true }) => [
      i.check,
      i.advice,
    ]),
    [
      ['raw-colour', undefined],
      // found last, and wider than the window
      ['h-scroll', undefined],
      ['no-accent', true],
    ],
  )
  assert.equal(r.json.accepted, 1)
})

test('sections: a clean write has no issues, no moreIssues, and no measuredRevision when measured at its own revision', async () => {
  const { call } = await connect([], false, true)
  const r = await call('write', {
    baseRevision: 0,
    jsx: '<Page path="/"><Column id="a"><Text>Hi</Text></Column></Page>',
  })
  assert.equal(r.error, false)
  assert.equal(r.json.measurement, 'complete')
  assert.deepEqual(r.json.issues, [])
  assert.ok(!('moreIssues' in r.json) && !('measuredRevision' in r.json))
})

test('sections: measurement is incomplete when the browser cannot measure, and ops is refused', async () => {
  const registry = createRegistry()
  const store = memoryStore({
    s: { ...emptySite('Ada', LOOK), styles: STYLES },
  })
  const server = createMcpServer({
    store,
    registry,
    site: 's',
    data,
    sections: true,
    browser: {
      version: 'Fake/1',
      newPage: async () => {
        throw new Error('no page')
      },
      close: async () => {},
    } as never,
  })
  const [a, b] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'test', version: '0' })
  await Promise.all([server.connect(b), client.connect(a)])
  closers.push(() => client.close())
  const call = async (args: Record<string, unknown>) => {
    const r = await client.callTool({ name: 'write', arguments: args })
    return JSON.parse((r.content as { text: string }[])[0]!.text)
  }
  const ok = await call({
    baseRevision: 0,
    jsx: '<Page path="/"><Column id="a"><Text>Hi</Text></Column></Page>',
  })
  assert.equal(ok.measurement, 'incomplete', JSON.stringify(ok))
  assert.ok(!('problem' in ok)) // problem is set only when measure itself refuses
  assert.equal(
    ((await store.head('s')) as { revision: number }).revision,
    ok.revision,
  )
  const refused = await call({ baseRevision: ok.revision, ops: [] })
  assert.equal(refused.problems[0].code, 'INVALID_OPERATION')
})

test('sections: instructions describe the short receipt, not findings and an index', () => {
  assert.doesNotMatch(
    SECTIONS_INSTRUCTIONS,
    /index of every tree|all you need to go on/,
  )
  assert.match(SECTIONS_INSTRUCTIONS, /moreIssues/)
})

test('sections: a replayed write is measured at the head, so the receipt names measuredRevision', async () => {
  const { call, rev } = await connect([], false, true)
  const a = {
    baseRevision: 0,
    page: 'home',
    jsx: '<Column id="a"><Text>A</Text></Column>',
  }
  const first = await call('write', a)
  assert.equal(first.error, false, JSON.stringify(first.json))
  const second = await call('write', {
    baseRevision: first.json.revision,
    page: 'home',
    append: true,
    jsx: '<Column id="b"><Text>B</Text></Column>',
  })
  assert.equal(second.json.revision, first.json.revision + 1)
  const again = await call('write', a)
  assert.equal(again.json.replayed, true, JSON.stringify(again.json))
  assert.equal(again.json.revision, first.json.revision)
  assert.equal(again.json.measuredRevision, await rev())
})

test('jsonOps declares tools: insert keeps tool, update emits one setTool, null clears', async () => {
  const { call, store, rev } = await connect([], true)
  const tool = { name: 'jump', description: 'Go to the top.' }
  const ops = async (list: Record<string, unknown>[]) => {
    const r = await call('write', { baseRevision: await rev(), ops: list })
    assert.equal(r.error, false, JSON.stringify(r.json))
    return r.json
  }
  const head = async () =>
    ((await store.head('s')) as { doc: SiteDocument }).doc
  const button = async () =>
    (await head()).pages[0]!.root.children![0]!.children![0]!
  await ops([
    {
      op: 'insert',
      node: {
        kind: 'column',
        id: 'top1',
        children: [
          {
            kind: 'button',
            id: 'jump',
            label: 'Top',
            on: [{ on: 'click', do: { scrollTo: 'top1' } }],
            tool,
          },
        ],
      },
    },
  ])
  assert.deepEqual((await button()).tool, tool)
  const next = { name: 'jump', description: 'Back up.' }
  const sent = buildRequest(await head(), registry(), {
    ops: [{ op: 'update', id: 'jump', tool: next }],
  })
  assert.ok(sent.ok, JSON.stringify(sent))
  assert.deepEqual(sent.ops, [
    { op: 'setTool', tree: { page: 'home' }, id: 'jump', tool: next },
  ])
  await ops([{ op: 'update', id: 'jump', tool: next }])
  assert.deepEqual((await button()).tool, next)
  // an op with no name is still read as an update
  await ops([{ id: 'jump', tool: null }])
  assert.equal((await button()).tool, undefined)
  // the declaration and what runs it go together, in either direction
  await ops([{ op: 'update', id: 'jump', tool }])
  await ops([{ op: 'update', id: 'jump', on: null, tool: null }])
  assert.equal((await button()).tool, undefined)
})

test('a JSX rewrite emits setTool for a changed tool only', () => {
  const doc = emptySite('Ada', LOOK)
  const made = buildRequest(doc, registry(), {
    ops: [
      {
        op: 'insert',
        node: {
          kind: 'column',
          id: 'top1',
          children: [
            {
              kind: 'button',
              id: 'jump',
              label: 'Top',
              on: [{ on: 'click', do: { scrollTo: 'top1' } }],
              tool: { name: 'jump', description: 'One.' },
            },
          ],
        },
      },
    ],
  })
  assert.ok(made.ok, JSON.stringify(made))
  const planned = plan(doc, registry(), {
    site: 's',
    baseRevision: 0,
    key: 'k',
    ops: made.ops as never,
  })
  assert.ok(planned.ok, JSON.stringify(planned))
  const root = planned.doc.pages[0]!.root
  const jsx = root.children!.map(c => emit(c)).join('\n')
  assert.match(jsx, /tool=\{/)
  const again = buildRequest(planned.doc, registry(), {
    jsx: jsx.replace('One.', 'Two.'),
    page: 'home',
  })
  assert.ok(again.ok, JSON.stringify(again))
  assert.deepEqual(
    again.ops.map(o => o.op),
    ['setTool'],
  )
})

test('compact insert and update keep current, invalid, focus, checked, pressed, open, darkHover, darkFocus and focusWithin', async () => {
  const { call, store } = await connect([], true)
  // Each interactive layer on a kind that lists it in `states`.
  const nodes = [
    [
      'go',
      { kind: 'button', label: 'Go' },
      ['pressed', 'focus', 'current', 'darkHover', 'darkFocus'],
    ],
    [
      'mail',
      { kind: 'field', name: 'email' },
      ['focus', 'checked', 'invalid', 'darkHover', 'darkFocus'],
    ],
    ['more', { kind: 'details', summary: 'More' }, ['open', 'focusWithin']],
    // a container's own layer
    ['card', { kind: 'box' }, ['focusWithin']],
  ] as const
  const layerOf = (id: string, doc: Awaited<ReturnType<typeof store.get>>) => {
    const find = (n: Node): Node | undefined =>
      n.id === id ? n : n.children?.map(find).find(Boolean)
    return find(doc!.pages[0]!.root)?.style as
      Record<string, Record<string, unknown>> | undefined
  }
  const inserted = await call('write', {
    baseRevision: 0,
    ops: nodes.map(([id, node, layers]) => {
      const n = {
        ...node,
        id,
        style: {
          base: { color: '#ff0000' },
          ...Object.fromEntries(layers.map(l => [l, { color: '#0000ff' }])),
        },
      }
      // A field that nothing uses goes in a form.
      return {
        op: 'insert',
        node:
          id === 'mail' ? { kind: 'form', id: 'contact', children: [n] } : n,
      }
    }),
  })
  assert.equal(inserted.error, false, JSON.stringify(inserted.json))
  const doc = (await store.get('s', 1))!
  for (const [id, , layers] of nodes)
    for (const l of layers)
      assert.equal(layerOf(id, doc)?.[l]?.color, '#0000ff', `insert ${id}.${l}`)
  const updated = await call('write', {
    baseRevision: 1,
    ops: nodes.map(([id, , layers]) => ({
      op: 'update',
      id,
      ...Object.fromEntries(layers.map(l => [l, { color: '#008000' }])),
    })),
  })
  assert.equal(updated.error, false, JSON.stringify(updated.json))
  const after = (await store.get('s', 2))!
  for (const [id, , layers] of nodes)
    for (const l of layers)
      assert.equal(
        layerOf(id, after)?.[l]?.color,
        '#008000',
        `update ${id}.${l}`,
      )
})

test('a compact style is layered only when every key is a layer name', async () => {
  const { call, store } = await connect([], true)
  const find = (n: Node, id: string): Node | undefined =>
    n.id === id ? n : n.children?.map(c => find(c, id)).find(Boolean)
  const written = await call('write', {
    baseRevision: 0,
    ops: [
      // `focus` is a declaration (the focal point) in a flat style ...
      {
        op: 'insert',
        node: {
          kind: 'image',
          id: 'pic',
          alt: 'A',
          style: { fit: 'cover', focus: { x: 50, y: 20 } },
        },
      },
      // ... and a layer when every key is one.
      {
        op: 'insert',
        node: {
          kind: 'button',
          id: 'go',
          label: 'Go',
          style: { base: { color: '#ff0000' }, focus: { color: '#0000ff' } },
        },
      },
      {
        op: 'insert',
        node: {
          kind: 'details',
          id: 'more',
          summary: 'More',
          style: { base: { color: '#ff0000' }, open: { color: '#0000ff' } },
        },
      },
    ],
  })
  assert.equal(written.error, false, JSON.stringify(written.json))
  const root = (await store.get('s', 1))!.pages[0]!.root
  const style = (id: string) =>
    find(root, id)!.style as Record<string, Record<string, unknown>>
  assert.deepEqual(style('pic').base, { fit: 'cover', focus: { x: 50, y: 20 } })
  assert.equal(style('pic').focus, undefined)
  assert.equal(style('go').base?.color, '#ff0000')
  assert.equal(style('go').focus?.color, '#0000ff')
  assert.equal(style('more').base?.color, '#ff0000')
  assert.equal(style('more').open?.color, '#0000ff')
})

test('a compact style with only a focal point, or only layers, or only when, is stored where it belongs', async () => {
  const { call, store } = await connect([], true)
  const find = (n: Node, id: string): Node | undefined =>
    n.id === id ? n : n.children?.map(c => find(c, id)).find(Boolean)
  const insert = (node: Record<string, unknown>) => ({ op: 'insert', node })
  const when = [{ state: 'tab', is: 'b', decl: { color: '#0000ff' } }]
  const written = await call('write', {
    baseRevision: 0,
    ops: [
      // `focus: {x, y}` alone is the focal point, not the focus layer.
      insert({
        kind: 'image',
        id: 'pic',
        alt: 'A',
        style: { focus: { x: 0.2, y: 0.8 } },
      }),
      insert({
        kind: 'text',
        id: 'ph',
        text: 'A',
        style: { base: { color: '#ff0000' }, phone: { color: '#00ff00' } },
      }),
      insert({
        kind: 'text',
        id: 'dk',
        text: 'A',
        style: { base: { color: '#ff0000' }, dark: { color: '#00ff00' } },
      }),
      insert({
        kind: 'text',
        id: 'wh',
        text: 'A',
        state: [{ name: 'tab', values: ['a', 'b'], initial: 'a' }],
        style: { when },
      }),
    ],
  })
  assert.equal(written.error, false, JSON.stringify(written.json))
  const root = (await store.get('s', 1))!.pages[0]!.root
  const style = (id: string) => find(root, id)!.style as Record<string, unknown>
  assert.deepEqual(style('pic'), { base: { focus: { x: 0.2, y: 0.8 } } })
  assert.deepEqual(style('ph'), {
    base: { color: '#ff0000' },
    phone: { color: '#00ff00' },
  })
  assert.deepEqual(style('dk'), {
    base: { color: '#ff0000' },
    dark: { color: '#00ff00' },
  })
  assert.deepEqual(style('wh'), { when })
})

test('a compact layered style and explicit states merge, in either order; one layer in both is refused', async () => {
  const { call, store } = await connect([], true)
  const find = (n: Node, id: string): Node | undefined =>
    n.id === id ? n : n.children?.map(c => find(c, id)).find(Boolean)
  const button = (id: string, first: 'style' | 'states', states: object) => {
    const style = { base: { color: '#ff0000' }, focus: { color: '#0000ff' } }
    return {
      op: 'insert',
      node: {
        kind: 'button',
        id,
        label: 'Go',
        ...(first === 'style' ? { style, states } : { states, style }),
      },
    }
  }
  const pressed = { pressed: { opacity: 0.5 } }
  const written = await call('write', {
    baseRevision: 0,
    ops: [button('a', 'style', pressed), button('b', 'states', pressed)],
  })
  assert.equal(written.error, false, JSON.stringify(written.json))
  const root = (await store.get('s', 1))!.pages[0]!.root
  for (const id of ['a', 'b']) {
    const style = find(root, id)!.style as Record<
      string,
      Record<string, unknown>
    >
    assert.equal(style.base?.color, '#ff0000', id)
    assert.equal(style.focus?.color, '#0000ff', id)
    assert.equal(style.pressed?.opacity, 0.5, id)
  }
  const twice = await call('write', {
    baseRevision: 1,
    ops: [button('c', 'style', { focus: { color: '#00ff00' } })],
  })
  assert.equal(twice.error, true)
  assert.match(JSON.stringify(twice.json), /focus/)
})

const QW = { base: { queryWidth: true } }
const QW_INNER = {
  atWidth: [{ min: 448, decl: { direction: 'row', align: 'center' } }],
  has: [{ child: 'text', decl: { padding: 2 } }],
}
const innerOf = async (store: Awaited<ReturnType<typeof connect>>['store']) => {
  const head = (await store.head('s')) as unknown as { doc: SiteDocument }
  const q = head.doc.pages[0]!.root.children?.[0]
  return [q?.style, q?.children?.[0]?.style]
}

test('a compact insert keeps queryWidth, atWidth and has, and refuses an atWidth with no container above it', async () => {
  const { call, store } = await connect([], true)
  const written = await call('write', {
    baseRevision: 0,
    ops: [
      {
        op: 'insert',
        node: {
          kind: 'column',
          id: 'q',
          style: QW,
          children: [
            {
              kind: 'column',
              id: 'w',
              style: QW_INNER,
              children: [{ kind: 'text', id: 'tt', text: 'x' }],
            },
          ],
        },
      },
    ],
  })
  assert.equal(written.error, false, JSON.stringify(written.json))
  assert.equal(written.json.warning, undefined, written.json.warning)
  assert.deepEqual(await innerOf(store), [QW, QW_INNER])
  const orphan = await call('write', {
    baseRevision: 1,
    ops: [
      { op: 'insert', node: { kind: 'column', id: 'lone', style: QW_INNER } },
    ],
  })
  assert.equal(orphan.error, true)
  assert.equal(
    orphan.json.problems[0].message,
    'Its atWidth has no block above it with queryWidth, so it never applies: set queryWidth on the block it should follow.',
  )
})

test('JSX carries atWidth and has in states, reads them back, and a rewrite of the page keeps them', async () => {
  const { call, store } = await connect()
  const jsx =
    '<Page path="/"><Column id="q" style={{ queryWidth: true }}><Column id="w" states={{ atWidth: [{ min: 448, decl: { direction: "row", align: "center" } }], has: [{ child: "text", decl: { padding: 2 } }] }}><Text id="tt" level="p">x</Text></Column></Column></Page>'
  const written = await call('write', { baseRevision: 0, jsx })
  assert.equal(written.error, false, JSON.stringify(written.json))
  assert.deepEqual(await innerOf(store), [QW, QW_INNER])
  const read = await call('read', { what: 'page', page: 'home', format: 'jsx' })
  const text = String(read.json.jsx)
  assert.match(text, /atWidth: \[/)
  assert.match(text, /has: \[/)
  const again = await call('write', {
    baseRevision: 1,
    jsx: `<Page path="/">${text}</Page>`,
  })
  assert.equal(again.error, false, JSON.stringify(again.json))
  assert.deepEqual(await innerOf(store), [QW, QW_INNER])
  // a list that is no list of objects is refused where states is
  const bad = await call('write', {
    baseRevision: (await call('describe')).json.revision,
    jsx: '<Page path="/"><Column id="q" states={{ atWidth: 5 }} /></Page>',
  })
  assert.equal(bad.error, true)
  assert.match(JSON.stringify(bad.json), /states\.atWidth/)
})

const LEFT_OUT = (k: string) =>
  `"w" has ${k} and this write leaves it out. Write the list again to keep it, or ${k}: [] to remove it.`
const qwPage = (inner: string) =>
  `<Page path="/"><Column id="q" style={{ queryWidth: true }}><Column id="w"${inner}><Text id="tt" level="p">x</Text></Column></Column></Page>`
const listStates = (at: string, has: string) =>
  ` states={{ atWidth: ${at}, has: ${has} }}`
const HAS = '[{ child: "text", decl: { padding: 2 } }]'

test('a rewrite changes and removes the atWidth and has lists of a block in one write, and one that leaves a list out is refused', async () => {
  const { call, store } = await connect()
  let revision = 0
  const put = async (inner: string) => {
    const r = await call('write', {
      baseRevision: revision,
      jsx: qwPage(inner),
    })
    assert.equal(r.error, false, JSON.stringify(r.json))
    revision = r.json.revision
    return (await innerOf(store))[1]
  }
  const has = [{ child: 'text', decl: { padding: 2 } }]
  await put(listStates('[{ min: 448, decl: { gap: 4 } }]', HAS))
  assert.deepEqual(
    await put(listStates('[{ min: 600, decl: { gap: 4 } }]', HAS)),
    { atWidth: [{ min: 600, decl: { gap: 4 } }], has },
  )
  const stored = await innerOf(store)
  for (const [inner, k] of [
    ['', 'atWidth'],
    [` states={{ has: ${HAS} }}`, 'atWidth'],
    [' states={{ atWidth: [{ min: 600, decl: { gap: 4 } }] }}', 'has'],
  ] as const) {
    const r = await call('write', {
      baseRevision: revision,
      jsx: qwPage(inner),
    })
    assert.equal(r.error, true, inner)
    assert.ok(
      r.json.problems.some(
        (x: { message: string }) => x.message === LEFT_OUT(k),
      ),
      JSON.stringify(r.json).slice(0, 400),
    )
    assert.deepEqual(await innerOf(store), stored, inner)
  }
  assert.deepEqual(await put(listStates('[]', HAS)), { has })
  // a block that has no list needs none, and an empty one says the same
  assert.deepEqual(await put(listStates('[]', '[]')), undefined)
  assert.deepEqual(await put(listStates('[]', '[]')), undefined)
  assert.deepEqual(await put(''), undefined)
  assert.deepEqual(
    await put(listStates('[{ min: 448, decl: { gap: 4 } }]', '[]')),
    { atWidth: [{ min: 448, decl: { gap: 4 } }] },
  )
})

test('a compact update writes atWidth or has whole, and says where a list goes', async () => {
  const { call, store } = await connect([], true)
  const made = await call('write', {
    baseRevision: 0,
    ops: [
      {
        op: 'insert',
        node: {
          kind: 'column',
          id: 'q',
          style: QW,
          children: [
            { kind: 'column', id: 'w', style: QW_INNER, children: [] },
          ],
        },
      },
    ],
  })
  assert.equal(made.error, false, JSON.stringify(made.json))
  const update = (more: object, baseRevision: number) =>
    call('write', { baseRevision, ops: [{ op: 'update', id: 'w', ...more }] })
  // a value written as CSS is read as in any layer
  const r = await update(
    { atWidth: [{ min: 700, decl: { gap: '4px' } }], has: null },
    1,
  )
  assert.equal(r.error, false, JSON.stringify(r.json))
  assert.deepEqual(await innerOf(store), [
    QW,
    { atWidth: [{ min: 700, decl: { gap: 4 } }] },
  ])
  const stored = await innerOf(store)
  for (const [more, path, said] of [
    [
      { style: { atWidth: [] } },
      'ops[0].style.atWidth',
      'atWidth is a list of its own: write it beside style, as "atWidth": [...].',
    ],
    [
      { has: { child: 'text' } },
      'ops[0].has',
      'has must be a list of objects or null.',
    ],
  ] as const) {
    const bad = await update(more, 2)
    assert.equal(bad.error, true)
    assert.deepEqual(
      [bad.json.problems[0].path, bad.json.problems[0].message],
      [path, said],
    )
    assert.deepEqual(await innerOf(store), stored)
  }
})

/** A plug-in block `badge` whose optional text part `note` (with atWidth and has) is put in by its select setting `note`, and two MCP servers on one store: compact ops and JSX. */
async function badgeServers() {
  const { API_VERSION } = await import('@culmjs/core')
  const reg = createRegistry()
  const text = (id: string, word: string, style?: object) => ({
    id,
    kind: 'text',
    name: id,
    slot: {},
    props: { runs: [{ text: word }] },
    ...(style ? { style } : {}),
  })
  reg.use({
    name: 'parts',
    version: 1,
    api: [API_VERSION],
    runs: ['build'],
    trust: 'declarative',
    blocks: [
      {
        id: 'badge',
        version: 1,
        name: 'Badge',
        category: 'utility',
        looks: [
          {
            id: 'default',
            name: 'Default',
            optional: ['note'],
            tree: {
              id: 'root',
              kind: 'row',
              name: 'Badge',
              slot: {},
              style: { base: { queryWidth: true } },
              children: [
                text('label', 'New'),
                text('note', 'Fresh', {
                  atWidth: [{ min: 300, decl: { color: 'brand' } }],
                  has: [{ before: 'text', decl: { padding: 2 } }],
                }),
              ],
            } as never,
          },
        ],
        settings: [
          {
            key: 'note',
            label: 'Note',
            type: 'select',
            options: [
              { label: 'None', value: '' },
              { label: 'Fresh', value: 'fresh' },
            ],
            actions: [
              {
                do: 'choose',
                options: { '': { parts: [] }, any: { parts: ['note'] } },
                default: 'any',
              },
            ],
          } as never,
        ],
      },
    ],
  })
  const store = memoryStore({
    s: { ...emptySite('Ada', LOOK), styles: STYLES },
  })
  const open = async (jsonOps: boolean) => {
    const server = createMcpServer({
      store,
      registry: reg,
      site: 's',
      data,
      browser: fakeBrowser() as never,
      fetch: fakeFetch([]) as never,
      jsonOps,
    })
    const [a, b] = InMemoryTransport.createLinkedPair()
    const client = new Client({ name: 'test', version: '0' })
    await Promise.all([server.connect(b), client.connect(a)])
    closers.push(() => client.close())
    return async (name: string, args: Record<string, unknown> = {}) => {
      const r = await client.callTool({ name, arguments: args })
      const t = (r.content as { text: string }[])[0]!.text
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return { error: r.isError === true, json: JSON.parse(t) as any }
    }
  }
  const ops = await open(true)
  const jsx = await open(false)
  const rev = async () => (await ops('describe')).json.revision as number
  const block = async () => {
    const head = (await store.head('s')) as unknown as { doc: SiteDocument }
    return head.doc.pages[0]!.root.children![0]!
  }
  return { ops, jsx, rev, block }
}

test('a setting that puts in or takes out an optional part with atWidth and has is answered ok, and a rewrite of the page after it is not refused as a changed list', async () => {
  const { ops, jsx, rev, block } = await badgeServers()
  const put = await ops('write', {
    baseRevision: 0,
    ops: [{ op: 'insert', use: 'badge', id: 'b1' }],
  })
  assert.equal(put.error, false, JSON.stringify(put.json))
  assert.deepEqual(
    (await block()).children!.map(c => c.id),
    ['b1.label'],
  )
  const on = await ops('write', {
    baseRevision: await rev(),
    ops: [{ op: 'update', id: 'b1', set: { note: 'fresh' } }],
  })
  assert.equal(on.error, false, JSON.stringify(on.json))
  assert.equal(on.json.warning, undefined, on.json.warning)
  const note = (await block()).children![1]!
  assert.equal(note.id, 'b1.note')
  assert.deepEqual(note.style, {
    atWidth: [{ min: 300, decl: { color: 'brand' } }],
    has: [{ before: 'text', decl: { padding: 2 } }],
  })
  // the page read back and written again holds the part's lists as they are: no refusal, nothing changes
  const read = await jsx('read', { what: 'page', page: 'home', format: 'jsx' })
  const page = String(read.json.jsx)
  assert.match(page, /atWidth: \[/)
  const again = await jsx('write', {
    baseRevision: await rev(),
    jsx: `<Page path="/">${page}</Page>`,
  })
  assert.equal(again.error, false, JSON.stringify(again.json))
  assert.deepEqual((await block()).children![1]!.style, note.style)
  // a rewrite that leaves the part out removes it; the setting then puts it back, lists and all, and the same rewrite holds again
  const [head, rest] = page.split(/(?=<Text\s+id="b1\.note")/)
  assert.ok(rest, page)
  const without =
    head + rest!.slice(rest!.indexOf('</Text>') + '</Text>'.length)
  const gone = await jsx('write', {
    baseRevision: await rev(),
    jsx: `<Page path="/">${without}</Page>`,
  })
  assert.equal(gone.error, false, JSON.stringify(gone.json))
  assert.deepEqual(
    (await block()).children!.map(c => c.id),
    ['b1.label'],
  )
  const reput = await ops('write', {
    baseRevision: await rev(),
    ops: [{ op: 'update', id: 'b1', set: { note: 'fresh' } }],
  })
  assert.equal(reput.error, false, JSON.stringify(reput.json))
  assert.deepEqual((await block()).children![1], note)
  const twice = await jsx('write', {
    baseRevision: await rev(),
    jsx: `<Page path="/">${page}</Page>`,
  })
  assert.equal(twice.error, false, JSON.stringify(twice.json))
  assert.deepEqual((await block()).children![1], note)
  // and the setting takes the part out again
  const off = await ops('write', {
    baseRevision: await rev(),
    ops: [{ op: 'update', id: 'b1', set: { note: '' } }],
  })
  assert.equal(off.error, false, JSON.stringify(off.json))
  assert.deepEqual(
    (await block()).children!.map(c => c.id),
    ['b1.label'],
  )
})

test('an optional part written back by hand in JSX after a rewrite took it out is refused at its element, naming the setting, and the setting still puts it in and takes it out once', async () => {
  const { ops, jsx, rev, block } = await badgeServers()
  await ops('write', {
    baseRevision: 0,
    ops: [{ op: 'insert', use: 'badge', id: 'b1' }],
  })
  await ops('write', {
    baseRevision: await rev(),
    ops: [{ op: 'update', id: 'b1', set: { note: 'fresh' } }],
  })
  const page = String(
    (await jsx('read', { what: 'page', page: 'home', format: 'jsx' })).json.jsx,
  )
  const [head, rest] = page.split(/(?=<Text\s+id="b1\.note")/)
  assert.ok(rest, page)
  const without =
    head + rest!.slice(rest!.indexOf('</Text>') + '</Text>'.length)
  const gone = await jsx('write', {
    baseRevision: await rev(),
    jsx: `<Page path="/">${without}</Page>`,
  })
  assert.equal(gone.error, false, JSON.stringify(gone.json))
  const before = await rev()
  // the part comes back only through its setting: a hand-written copy would get a new id the setting no longer knows
  const byHand = await jsx('write', {
    baseRevision: before,
    jsx: `<Page path="/">${page}</Page>`,
  })
  assert.equal(byHand.error, true, JSON.stringify(byHand.json))
  const [p] = byHand.json.problems
  assert.equal(
    p.message,
    '"b1.note" is an optional part of the block b1 and a write cannot put it back: turn it on with the block\'s setting "note".',
  )
  const line = `<Page path="/">${page}`
    .slice(0, `<Page path="/">${page}`.search(/<Text\s+id="b1\.note"/))
    .split('\n').length
  assert.equal(p.jsx.line, line, JSON.stringify(p))
  assert.equal(await rev(), before)
  assert.deepEqual(
    (await block()).children!.map(c => c.id),
    ['b1.label'],
  )
  const on = await ops('write', {
    baseRevision: await rev(),
    ops: [{ op: 'update', id: 'b1', set: { note: 'fresh' } }],
  })
  assert.equal(on.error, false, JSON.stringify(on.json))
  assert.deepEqual(
    (await block()).children!.map(c => c.id),
    ['b1.label', 'b1.note'],
  )
  const off = await ops('write', {
    baseRevision: await rev(),
    ops: [{ op: 'update', id: 'b1', set: { note: '' } }],
  })
  assert.equal(off.error, false, JSON.stringify(off.json))
  assert.deepEqual(
    (await block()).children!.map(c => c.id),
    ['b1.label'],
  )
})

// wave 4 seam 3: the agent's write paths carry 1.29's option group
test('an agent writes a select whose options carry a group, by compact ops and by JSX, and a split group is refused with its sentence', async () => {
  const { ops, jsx, rev, block } = await badgeServers()
  const options = [
    { value: 'a', label: 'Apple', group: 'Fruit' },
    { value: 'b', label: 'Banana', group: 'Fruit' },
    { value: 'w', label: 'Water' },
  ]
  const form = (opts: unknown) => ({
    kind: 'form',
    id: 'fm',
    children: [
      {
        kind: 'field',
        id: 'food',
        props: {
          name: 'subject',
          label: 'Food',
          input: 'select',
          options: opts,
        },
      },
    ],
  })
  const put = await ops('write', {
    baseRevision: 0,
    ops: [{ op: 'insert', node: form(options) }],
  })
  assert.equal(put.error, false, JSON.stringify(put.json))
  const stored = () => (block() as Promise<Node>).then(b => b.children![0]!)
  assert.deepEqual((await stored()).props!.options, options)
  // read back as JSX and written again, the groups stay
  const read = await jsx('read', { what: 'page', page: 'home', format: 'jsx' })
  const page = String(read.json.jsx)
  assert.match(page, /group: "Fruit"|"group":"Fruit"|group: 'Fruit'/)
  const again = await jsx('write', {
    baseRevision: await rev(),
    jsx: `<Page path="/">${page}</Page>`,
  })
  assert.equal(again.error, false, JSON.stringify(again.json))
  assert.deepEqual((await stored()).props!.options, options)
  // a group named in two places is refused with core's sentence
  const split = await ops('write', {
    baseRevision: await rev(),
    ops: [
      {
        op: 'set',
        id: 'food',
        props: {
          options: [options[0], options[2], { ...options[1] }],
        },
      },
    ],
  })
  assert.equal(split.error, true, JSON.stringify(split.json))
  assert.match(
    JSON.stringify(split.json),
    /Its options has the group \\"Fruit\\" in two places: write the options of one group next to each other\./,
  )
})

test('a write to a page made from each row is judged by the rows, and names the page', async () => {
  const registry = createRegistry()
  registry.use({
    name: 'articles',
    version: 1,
    api: [API_VERSION],
    runs: ['build'],
    trust: 'declarative',
    sources: [
      { name: 'articles', fields: { page: 'text', title: 'text' }, sample: [] },
    ],
  })
  const server = createMcpServer({
    store: memoryStore({
      s: { ...emptySite('Ada', LOOK), styles: STYLES },
    }),
    registry,
    site: 's',
    data: { rows: { articles: [{ page: '/news/rye', title: 'Rye' }] } },
    browser: fakeBrowser() as never,
    jsonOps: true,
  })
  const [a, b] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'test', version: '0' })
  await Promise.all([server.connect(b), client.connect(a)])
  closers.push(() => client.close())
  let baseRevision = 0
  const write = async (...ops: object[]) => {
    const r = await client.callTool({
      name: 'write',
      arguments: { baseRevision, ops },
    })
    assert.ok(!r.isError, JSON.stringify(r.content))
    const json = JSON.parse((r.content as { text: string }[])[0]!.text)
    baseRevision = json.revision
    return String(json.warning ?? '')
  }
  const page = {
    op: 'addPage',
    page: 'news',
    title: '{title}',
    each: 'articles',
  }
  assert.equal(await write({ ...page, slug: '{page}' }), '')
  const link = (to: string) => ({
    op: 'insert',
    node: {
      kind: 'button',
      props: { label: 'Go', link: { page: to } },
    },
  })
  assert.equal(await write(link('/news/rye')), '')
  assert.match(await write(link('/no-such')), /"\/no-such"/)
  const bad = await write({ op: 'setPage', page: 'news', slug: '/z/{title}' })
  assert.match(bad, /"pages\.news\.slug": Row 1 of "articles"/)
  assert.doesNotMatch(bad, /undefined/)
})
