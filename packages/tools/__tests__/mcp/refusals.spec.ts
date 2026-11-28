import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import {
  createRegistry,
  emptySite,
  type Data,
  type Node,
  type SiteDocument,
} from '@culmjs/core'
import { memoryStore } from '@culmjs/core/ops'
import starter, { LOOK, STYLES } from '@culmjs/starter'
import { createMcpServer } from '../../src/mcp/server.ts'

const data: Data = { rows: {} }
const closers: (() => Promise<void>)[] = []
after(async () => {
  for (const c of closers) await c()
})

const node = (id: string, kind: string, children: Node[] = [], extra = {}) =>
  ({ id, kind, name: id, slot: {}, children, ...extra }) as unknown as Node
/** The blank site an agent starts from: no pages, a header and a footer whose nodes carry dotted ids. */
const blank = (): SiteDocument => {
  const site = { ...emptySite('Ada', LOOK), styles: STYLES, pages: [] }
  site.header = node(
    'header',
    'column',
    [
      node('header.bar', 'row', [
        node('header.name', 'text', [], { props: { runs: [{ text: 'New' }] } }),
        node('header.button', 'button', [], { props: { label: 'Go' } }),
      ]),
    ],
    { origin: { block: 'hero', version: 2, look: 'plain' } },
  )
  site.footer = node(
    'footer',
    'column',
    [
      node('footer.note', 'text', [], { props: { runs: [{ text: 'Foot' }] } }),
      node('footer.nav', 'menu'),
    ],
    { origin: { block: 'hero', version: 2, look: 'plain' } },
  )
  return site as SiteDocument
}

async function connect(site: SiteDocument = blank(), jsonOps = true) {
  const registry = createRegistry()
  registry.use(starter)
  const store = memoryStore({ s: site })
  const server = createMcpServer({
    store,
    registry,
    site: 's',
    data,
    jsonOps,
  })
  const [a, b] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'test', version: '0' })
  await Promise.all([server.connect(b), client.connect(a)])
  closers.push(() => client.close())
  let rev = 0
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = await client.callTool({ name, arguments: args })
    const text = (r.content as { text: string }[])[0]!.text
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const json = JSON.parse(text) as any
    return { error: r.isError === true, json, text }
  }
  /** A write at the head the last write left; the reply's revision is kept. */
  const write = async (ops: unknown[], page?: string) => {
    const r = await call('write', {
      baseRevision: rev,
      ...(page ? { page } : {}),
      ops,
    })
    if (!r.error) rev = r.json.revision
    return r
  }
  const doc = async () => ((await store.head('s')) as { doc: SiteDocument }).doc
  return { call, write, doc, store }
}
const messages = (r: { json: { problems?: { message: string }[] } }) =>
  (r.json.problems ?? []).map(p => p.message)
const text = (id: string, t = id) => ({ kind: 'text', id, text: t })
const insert = (...nodes: object[]) =>
  nodes.map(n => ({ op: 'insert', node: n }))

// Replayed from out-t6-t4 build-01.culm.1, build-02.culm.2: three pages and the chrome edits in one write
test('a chrome id in a page write is refused with the page to pass', async () => {
  const { write } = await connect()
  const r = await write([
    { op: 'addPage', slug: '/', title: 'Home', inMenu: true },
    { op: 'addPage', slug: '/repairs', title: 'Repairs', inMenu: true },
    { op: 'update', id: 'header.name', text: 'Spoke and Chain' },
    { op: 'remove', id: 'header.button' },
    { op: 'remove', id: 'footer.nav' },
    { op: 'update', id: 'footer.note', text: 'Mended, not replaced.' },
  ])
  assert.equal(r.error, true)
  const all = messages(r)
  for (const id of [
    'header.name',
    'header.button',
    'footer.nav',
    'footer.note',
  ])
    assert.ok(
      all.some(
        m =>
          m.includes(`"${id}"`) &&
          m.includes('Pass page:"header" (or "footer") for that id.'),
      ),
      `${id}: ${JSON.stringify(all)}`,
    )
  // the hint is not added where the id belongs
  const ok = await write(
    [{ op: 'update', id: 'header.name', text: 'Hi' }],
    'header',
  )
  assert.equal(ok.error, false, ok.text)
})

// Replayed from build-01.culm.1[1], build-02.culm.2[1]: the agent wrote to "home" after addPage gave the page another id
test('a write to "home" over a site whose "/" is another page lists the pages instead of a slug clash', async () => {
  const { write } = await connect()
  const made = await write([
    { op: 'addPage', slug: '/', title: 'Home', inMenu: true },
    { op: 'addPage', slug: '/repairs', title: 'Repairs', inMenu: true },
  ])
  assert.equal(made.error, false, made.text)
  const r = await write(insert(text('homehero')), 'home')
  assert.equal(r.error, true)
  const [p] = r.json.problems
  assert.match(p.message, /^No page "home"; pages: p1 \/, p2 \/repairs\./)
  assert.doesNotMatch(p.message, /same slug/)
  assert.equal(r.json.problems.length, 1, r.text)
  assert.equal(p.code, 'INVALID_DOCUMENT', 'the stable code')
  // the receipt named the ids, and a write to one of them lands
  const to = made.json.pages[0].id
  const ok = await write(insert(text('homehero')), to)
  assert.equal(ok.error, false, ok.text)
})

test('the receipt names the pages an addPage created, and only then', async () => {
  const { write, call } = await connect()
  const a = await write([
    { op: 'addPage', slug: '/', title: 'Home' },
    { op: 'addPage', page: 'about', slug: '/about', title: 'About' },
  ])
  assert.deepEqual(a.json.pages, [
    { id: 'p1', slug: '/' },
    { id: 'about', slug: '/about' },
  ])
  const b = await write(insert(text('x')), 'about')
  assert.deepEqual(Object.keys(b.json), ['cut', 'revision', 'sections'])
  // the same write at its original revision replays the same receipt
  const again = await call('write', {
    baseRevision: 0,
    ops: [
      { op: 'addPage', slug: '/', title: 'Home' },
      { op: 'addPage', page: 'about', slug: '/about', title: 'About' },
    ],
  })
  assert.deepEqual(again.json.pages, a.json.pages)
})

// Replayed from build-05.culm.2[1] and build-01.culm.2[0]: colours and fonts inside theme
test('theme.colors and theme.fonts are applied, with a warning', async () => {
  const { write, doc } = await connect()
  const r = await write([
    { op: 'addPage', title: 'Home', slug: '/', inMenu: true },
    {
      op: 'theme',
      value: {
        colors: {
          background: '#f4f0e6',
          ink: '#202d29',
          brand: '#b84c35',
          sand: '#e9e1d1',
        },
        fonts: { heading: 'sys:serif', body: 'sys:sans' },
      },
    },
  ])
  assert.equal(r.error, false, r.text)
  assert.ok(r.json.warningCount >= 1)
  assert.match(r.json.warning, /theme\.colors was applied/)
  const d = await doc()
  assert.equal(d.look.brand, '#b84c35')
  assert.equal(d.look.ink, '#202d29')
  assert.equal(d.look.headingFont, 'sys:serif')
  for (const [id, value] of [
    ['sand', '#e9e1d1'],
    ['background', '#f4f0e6'],
  ])
    assert.ok(
      d.styles?.colors.some(c => c.id === id && c.value === value),
      id,
    )
})

test('a theme with colors and a person-only key is still refused', async () => {
  const { write } = await connect()
  const r = await write([
    {
      op: 'theme',
      value: { colors: { brand: '#b84c35' }, backends: [{ id: 'x' }] },
    },
  ])
  assert.equal(r.error, true)
  assert.ok(
    messages(r).some(m => /backends/.test(m)),
    r.text,
  )
})

test('under the full profile setLook with colors is still refused', async () => {
  const { call, doc } = await connect(blank(), false)
  const look = { ...(await doc()).look, colors: { brand: '#b84c35' } }
  const r = await call('apply', {
    baseRevision: 0,
    key: 'k',
    ops: [{ op: 'setLook', look }],
  })
  assert.equal(r.error, true)
  assert.match(r.text, /look has a field this version does not know: colors/)
})

// Replayed from out-stage-5 edit-03: a section copied from find carries its block tag in origin
test('a copied block tag in origin is dropped with a warning, and a CSS transform-origin is mapped', async () => {
  const { write, doc } = await connect()
  await write([{ op: 'addPage', page: 'kit', slug: '/kit', title: 'Kit' }])
  const r = await write(
    insert({
      kind: 'column',
      id: 'kithero',
      origin: { block: 'hero', version: 2, look: 'plain' },
      children: [
        { kind: 'column', id: 'a', style: { origin: 'top left' } },
        { kind: 'column', id: 'b', style: { transformOrigin: '50% 50%' } },
        { kind: 'column', id: 'c', style: { base: { origin: 'left' } } },
        { kind: 'column', id: 'd', style: { origin: 'center center' } },
      ],
    }),
    'kit',
  )
  assert.equal(r.error, false, r.text)
  assert.ok(r.json.warningCount >= 1)
  const d = await doc()
  const kit = d.pages.find(p => p.id === 'kit')!.root.children![0]!
  assert.equal(kit.origin, undefined, 'the tag was not written')
  const origin = (id: string) =>
    (
      kit.children!.find(c => c.id === id)!.style as {
        base: { origin: string }
      }
    ).base.origin
  assert.deepEqual(['a', 'b', 'c', 'd'].map(origin), [
    'top-left',
    'center',
    'left',
    'center',
  ])
})

test('an origin that is not one of the nine points is refused and the message lists them', async () => {
  const { write } = await connect()
  await write([{ op: 'addPage', page: 'kit', slug: '/kit', title: 'Kit' }])
  const r = await write(
    insert({ kind: 'column', id: 'a', style: { origin: 'left 20px' } }),
    'kit',
  )
  assert.equal(r.error, true)
  assert.match(messages(r)[0]!, /top-left, top, top-right/)
})

// Replayed from out-t6-base build-04.culm.1: the same section id on every page
test('an id another page already holds names the rule and a free page-prefixed id', async () => {
  const { write } = await connect()
  await write([
    { op: 'addPage', page: 'home', slug: '/', title: 'Home' },
    { op: 'addPage', page: 'about', slug: '/about', title: 'About' },
  ])
  assert.equal((await write(insert(text('hero')), 'home')).error, false)
  const r = await write(insert(text('hero')), 'about')
  assert.equal(r.error, true)
  assert.equal(r.json.problems[0].code, 'INVALID_OPERATION')
  assert.match(
    messages(r)[0]!,
    /The id "hero" is already used; ids are site-wide, so use a page prefix such as "abouthero"\./,
  )
  // the suggestion is checked: when it is taken the message does not offer it
  assert.equal((await write(insert(text('abouthero')), 'about')).error, false)
  const again = await write(insert(text('hero')), 'about')
  assert.doesNotMatch(messages(again)[0]!, /abouthero/)
  assert.match(messages(again)[0]!, /ids are site-wide/)
})

// Replayed from out-stage-5b edit-05, out-t6-base edit-05: render
test('render refusals name their fix', async () => {
  const { write, call } = await connect()
  await write([{ op: 'addPage', page: 'home', slug: '/', title: 'Home' }])
  await write(
    insert({
      kind: 'column',
      id: 'homehero',
      children: [
        { kind: 'shape', id: 'art', props: { geometry: { type: 'rect' } } },
      ],
    }),
    'home',
  )
  const noOut = await call('render', { page: 'home', size: '1280x900' })
  assert.equal(noOut.error, true)
  assert.match(
    messages(noOut)[0]!,
    /out is required for png and webp: pass out:"<name>\.png" \(a path in the project\), or format:"svg"/,
  )
  const section = await call('render', {
    page: 'home',
    id: 'homehero',
    format: 'svg',
  })
  assert.match(
    messages(section)[0]!,
    /use format:"png" with out for a section or a page/,
  )
  const noId = await call('render', { page: 'home', format: 'svg' })
  assert.match(
    messages(noId)[0]!,
    /use format:"png" with out for a section or a page/,
  )
})

// Replayed from out-stage-5b edit-05: a shape inside a block, asked for by its dotted id
test('render of a dotted id says why, and names the ids near it', async () => {
  const site = blank()
  const root = node('homeroot', 'column', [
    node(
      'homehero',
      'column',
      [
        node('homehero.art', 'shape', [], {
          props: { geometry: { type: 'rect' } },
        }),
        node('homehero.copy', 'text'),
      ],
      { origin: { block: 'hero', version: 2, look: 'plain' } },
    ),
  ])
  site.pages = [
    {
      id: 'home',
      title: 'Home',
      slug: '/',
      icon: 'home',
      on: true,
      inMenu: true,
      inFooter: false,
      root,
    },
  ] as never
  const { call } = await connect(site)
  const r = await call('render', {
    page: 'home',
    id: 'homehero.art',
    format: 'svg',
  })
  assert.equal(r.error, true)
  const m = messages(r)[0]!
  assert.match(
    m,
    /^Its id "homehero\.art" must be 1 to 20 lowercase letters and digits\./,
  )
  assert.match(
    m,
    /Ids near it on "home": homehero, homehero\.art, homehero\.copy;/,
  )
  assert.match(m, /format:"png" with out/)
})

// The real payload of out-t6-t4 build-05.culm.2: Georgia and Arial are Google families, so the write names them
test('the real build-05 theme payload commits', async () => {
  const { write } = await connect()
  const r = await write([
    { op: 'addPage', title: 'Home', slug: '/', inMenu: true },
    {
      op: 'theme',
      value: {
        colors: { background: '#f4f0e6', ink: '#202d29', brand: '#b84c35' },
        fonts: { heading: 'Georgia', body: 'Arial' },
      },
    },
  ])
  assert.equal(r.error, false, r.text)
  assert.ok(r.json.warningCount >= 1)
})

const real = (corners: string, extra = {}) => ({
  op: 'theme',
  value: {
    brand: '#415b38',
    ink: '#25362a',
    bg: '#f5f3e9',
    headingFont: 'Georgia',
    bodyFont: 'Arial',
    corners,
    ...extra,
  },
})

// The refused theme payloads of out-t6-t5 build-03.culm.1 ("soft"), build-04.culm.1 ("rounded"), build-01.culm.2 (fonts "sans")
test('corners words are converted with a labelled warning, and the forms the look takes stay silent', async () => {
  for (const [word, px] of [
    ['soft', 8],
    ['rounded', 12],
  ] as const) {
    const { write, doc } = await connect()
    const r = await write([real(word)])
    assert.equal(r.error, false, `${word} ${r.text}`)
    assert.equal(
      r.json.warning,
      `theme.value.corners "${word}" was set as ${px}px; next time use a number or "8px".`,
    )
    assert.equal((await doc()).look.corners, px, word)
  }
  for (const [v, px] of [
    ['8px', 8],
    ['square', 0],
    [4, 4],
    ['12px', 12],
  ] as const) {
    const { write, doc } = await connect()
    const r = await write([real(v as string)])
    assert.equal(r.error, false, `${v} ${r.text}`)
    assert.equal(r.json.warning, undefined, String(v))
    assert.equal((await doc()).look.corners, px)
  }
})

test('any other corners word, and a name from Object.prototype, is refused with the forms listed', async () => {
  for (const word of [
    'bubbly',
    'pill',
    'round',
    'sharp',
    'none',
    'constructor',
    '__proto__',
    'toString',
  ]) {
    const { write } = await connect()
    const r = await write([real(word)])
    assert.equal(r.error, true, word)
    assert.match(
      messages(r)[0]!,
      /^look\.corners needs a nonnegative radius: "square", a number, "8px", or soft, rounded\.$/,
      word,
    )
    assert.equal(r.json.problems[0].code, 'INVALID_OPERATION')
  }
})

test('a contrast refusal of the look says how to fix it', async () => {
  const { write } = await connect()
  // out-t6-t5 build-01.culm.1: brand #cf4e2f on bg #f5f2e9
  const r = await write([
    {
      op: 'theme',
      value: { brand: '#cf4e2f', ink: '#1c302c', bg: '#f5f2e9' },
    },
  ])
  assert.equal(r.error, true)
  assert.match(
    messages(r)[0]!,
    /^In light, the brand colour is too faint on the background\. It needs a contrast of at least 4\.5 to 1: pick a darker colour or a lighter background/,
  )
  // the other profiles keep the core text, byte for byte
  const full = await connect(blank(), false)
  const f = await full.call('write', {
    baseRevision: 0,
    ops: [
      {
        op: 'theme',
        value: { brand: '#cf4e2f', ink: '#1c302c', bg: '#f5f2e9' },
      },
    ],
  })
  assert.equal(f.error, true)
  assert.equal(
    messages(f)[0],
    'In light, the brand colour is too faint on the background.',
  )
})

test('converted theme keys reach the site colours and text presets, not only the look', async () => {
  const { write, doc } = await connect()
  const r = await write([
    {
      op: 'theme',
      value: {
        colors: { brand: '#415b38', ink: '#25362a', bg: '#f5f3e9' },
        fonts: { heading: 'sys:serif', body: 'sys:sans' },
      },
    },
  ])
  assert.equal(r.error, false, r.text)
  const d = await doc()
  assert.equal(d.look.brand, '#415b38')
  const colour = (id: string) => d.styles!.colors.find(c => c.id === id)?.value
  assert.equal(colour('brand'), '#415b38')
  assert.equal(colour('ink'), '#25362a')
  assert.equal(colour('canvas'), '#f5f3e9')
  const font = (id: string) =>
    (d.styles!.text.find(t => t.id === id)!.decl as { font?: string }).font
  assert.equal(font('h1'), 'sys:serif')
})

test('each conversion says what it did', async () => {
  const { write } = await connect()
  await write([{ op: 'addPage', page: 'kit', slug: '/kit', title: 'Kit' }])
  const say = async (op: unknown, page?: string) =>
    (await write([op], page)).json.warning as string | undefined
  assert.match(
    (await say({
      op: 'theme',
      value: { colors: { brand: '#415b38' } },
    }))!,
    /^theme\.colors was applied \(brand, ink, bg, accent to the look/,
  )
  assert.match(
    (await say({
      op: 'theme',
      value: { fonts: { heading: 'sys:serif' } },
    }))!,
    /^theme\.fonts was applied as the site fonts/,
  )
  assert.match(
    (await say(
      {
        op: 'insert',
        node: { kind: 'column', id: 'o1', style: { origin: 'top left' } },
      },
      'kit',
    ))!,
    /origin "top left" was set as "top-left"/,
  )
  assert.match(
    (await say(
      {
        op: 'insert',
        node: {
          kind: 'column',
          id: 'o2',
          origin: { block: 'hero', version: 2, look: 'plain' },
        },
      },
      'kit',
    ))!,
    /origin is the block tag the server writes; it was dropped/,
  )
})

test('theme {brand} next to colors {brand} keeps both and says so', async () => {
  const { write, doc } = await connect()
  const r = await write([
    {
      op: 'theme',
      value: { brand: '#415b38', colors: { brand: '#25362a' } },
    },
  ])
  assert.equal(r.error, false, r.text)
  assert.match(
    r.json.warning,
    /theme\.colors\.brand stayed a site colour because theme\.brand already sets the look/,
  )
  const d = await doc()
  assert.equal(d.look.brand, '#415b38')
  assert.equal(d.styles!.colors.find(c => c.id === 'brand')?.value, '#25362a')
})

test('a colour with no name is refused cleanly', async () => {
  const { write } = await connect()
  const r = await write([{ op: 'theme', value: { colors: { '': '#ffffff' } } }])
  assert.equal(r.error, true)
  assert.equal(r.json.problems[0].code, 'INVALID_OPERATION')
  assert.match(messages(r)[0]!, /A colour needs a name/)
  assert.doesNotMatch(r.text, /toUpperCase|failed:/)
})

// The conversions belong to the compact write: --full refuses these inputs as it did
test('the full profile still refuses every converted value', async () => {
  const { call, doc } = await connect(blank(), false)
  const site = await doc()
  const page = site.pages.length
  assert.equal(page, 0)
  const attempt = async (ops: unknown[], baseRevision = 0) =>
    call('write', { baseRevision, ops })
  const colors = await attempt([
    { op: 'theme', value: { colors: { brand: '#415b38' } } },
  ])
  assert.equal(colors.error, true)
  assert.match(
    colors.text,
    /look has a field this version does not know: colors/,
  )
  const corners = await attempt([real('soft')])
  assert.equal(corners.error, true)
  assert.match(corners.text, /look\.corners needs a nonnegative radius, e\.g\./)
  await attempt([{ op: 'addPage', page: 'kit', slug: '/kit', title: 'Kit' }])
  const origin = await call('write', {
    baseRevision: 1,
    page: 'kit',
    ops: [
      {
        op: 'insert',
        node: { kind: 'column', id: 'o1', style: { origin: 'top left' } },
      },
    ],
  })
  assert.equal(origin.error, true)
  assert.match(origin.text, /origin has a value that is not allowed/)
  const tag = await call('write', {
    baseRevision: 1,
    page: 'kit',
    ops: [
      {
        op: 'insert',
        node: {
          kind: 'column',
          id: 'o2',
          origin: { block: 'hero', version: 2, look: 'plain' },
        },
      },
    ],
  })
  assert.equal(tag.error, true)
})

test('a conversion that changed nothing says nothing, and two warnings show together', async () => {
  const none = await connect()
  const a = await none.write([
    { op: 'theme', value: { fonts: {}, colors: {}, corners: 6 } },
  ])
  assert.equal(a.error, false, a.text)
  assert.equal(a.json.warningCount, undefined, a.text)
  const same = await connect()
  const b = await same.write([
    {
      op: 'theme',
      value: { headingFont: 'sys:serif', fonts: { heading: 'sys:serif' } },
    },
  ])
  assert.equal(b.json.warningCount, undefined, b.text)
  const two = await connect()
  const c = await two.write([
    {
      op: 'theme',
      value: {
        colors: { brand: '#415b38' },
        fonts: { heading: 'sys:serif' },
      },
    },
  ])
  assert.equal(c.json.warningCount, 2)
  assert.match(
    c.json.warning,
    /theme\.colors was applied.* theme\.fonts was applied/,
  )
  assert.ok(c.json.warning.length <= 220)
})
