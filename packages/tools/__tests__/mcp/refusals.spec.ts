import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { parse } from 'jsonc-parser'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import {
  API_VERSION,
  createRegistry,
  emptySite,
  type BlockDef,
  type Data,
  type Node,
  type SiteDocument,
} from '@culmjs/core'
import { memoryStore } from '@culmjs/core/ops'
import { LOOK, STYLES } from '../../src/cli/blank.ts'
import { createMcpServer, warningText } from '../../src/mcp/server.ts'

const data: Data = { rows: {} }
// core refuses an `origin.block` that is not registered, and these documents say `hero`
const hero: BlockDef & { $schema?: string } = parse(
  await readFile(
    new URL('../fixtures/site-basic/blocks/hero.json', import.meta.url),
    'utf8',
  ),
)
delete hero.$schema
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
  registry.use({
    name: 'local',
    version: 1,
    api: [API_VERSION],
    runs: ['build'],
    trust: 'declarative',
    blocks: [hero],
  })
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
    { id: 'p1', slug: '/', root: 'n1' },
    { id: 'about', slug: '/about', root: 'n2' },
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

// Replayed from out-stage-5b edit-05, out-t6-base edit-05: render. The compact profile now renders these (__browser__/render.spec.ts); the full profile still refuses them.
test('render refusals name their fix', async () => {
  const { write, call } = await connect(blank(), false)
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
    /^In light, the brand colour is too faint on the background: #cf4e2f on #f5f2e9 is \d\.\d+ to 1, and it needs 4\.5\. Pick a darker colour or a lighter background/,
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
  assert.match(
    messages(f)[0]!,
    /^In light, the brand colour is too faint on the background: .* it needs 4\.5\.$/,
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

test('theme.text merges the text presets by id, and removes one no block uses', async () => {
  const { write, doc } = await connect()
  const theme = (text: unknown, more = {}) => ({
    op: 'theme',
    value: { ...more, text },
  })
  const presets = async () => (await doc()).styles!.text
  const before = (await presets()).map(t => t.id)
  const made = await write([
    theme(
      [
        { id: 'deck', name: 'Deck', decl: { size: 22, lineHeight: 1.4 } },
        { id: before[0], decl: { size: 51 } },
      ],
      { bodyFont: 'sys:serif' },
    ),
    { op: 'insert', node: { kind: 'text', id: 'p2', text: 'A' } },
    { op: 'insert', node: { kind: 'text', id: 'p3', text: 'B' } },
    { op: 'update', id: 'p2', props: { textStyle: 'deck' } },
    { op: 'update', id: 'p3', props: { textStyle: 'deck' } },
  ])
  assert.equal(made.error, false, made.text)
  let now = await presets()
  assert.deepEqual(
    now.map(t => t.id),
    [...before, 'deck'],
  )
  assert.equal(now[0]!.decl.size, 51)
  assert.equal((await doc()).look.bodyFont, 'sys:serif')

  const cleared = await write([
    theme([{ id: 'deck', decl: { lineHeight: null, weight: 600 } }]),
  ])
  assert.equal(cleared.error, false, cleared.text)
  now = await presets()
  assert.deepEqual(now.at(-1), {
    id: 'deck',
    name: 'Deck',
    decl: { size: 22, weight: 600 },
  })

  const refused = async (text: unknown) =>
    messages(await write([theme(text)]))[0]
  assert.equal(
    await refused([{ id: 'deck', decl: null }]),
    'Text style "deck" is used by 2 blocks (p2, p3). Change them first.',
  )
  assert.equal(
    await refused([{ id: 'other', decl: { size: 20 } }]),
    '"other" is a new text style: give it a name and a decl.',
  )
  assert.match((await refused([{ id: 'deck', decl: { bg: 'ink' } }]))!, /deck/)
  assert.match((await refused([]))!, /^theme\.text takes a list/)

  const gone = await write([
    { op: 'update', id: 'p2', props: { textStyle: null } },
    { op: 'update', id: 'p3', props: { textStyle: null } },
    theme([{ id: 'deck', decl: null }]),
  ])
  assert.equal(gone.error, false, gone.text)
  assert.deepEqual(
    (await presets()).map(t => t.id),
    before,
  )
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

test('theme takes a colour with darkValue: written as a site colour with its dark value, and a bad one is refused', async () => {
  const { write, doc } = await connect()
  const r = await write([
    {
      op: 'theme',
      value: {
        colors: {
          accent: { value: '#112233', darkValue: '#DDEEFF' },
          sand: { value: '#e9e1d1' },
          plain: '#445566',
        },
      },
    },
  ])
  assert.equal(r.error, false, r.text)
  const d = await doc()
  const c = (id: string) => d.styles!.colors.find(x => x.id === id)
  assert.equal(c('accent')?.value, '#112233')
  assert.equal(c('accent')?.darkValue, '#ddeeff')
  assert.equal(c('sand')?.value, '#e9e1d1')
  assert.equal(c('sand')?.darkValue, undefined)
  assert.equal(c('plain')?.value, '#445566')
  for (const bad of [
    { darkValue: '#ddeeff' },
    { value: '#112233', darkValue: 5 },
    { value: '#112233', extra: 1 },
  ]) {
    const x = await write([{ op: 'theme', value: { colors: { accent: bad } } }])
    assert.equal(x.error, true, JSON.stringify(bad))
    assert.match(messages(x)[0]!, /colors\.accent/)
  }
})

test('text presets follow their own font role: a shared font does not tie the body to the heading, and a bodyFont-only theme leaves the headings', async () => {
  const { write, doc } = await connect()
  const font = (d: Awaited<ReturnType<typeof doc>>, id: string) =>
    (d.styles!.text.find(t => t.id === id)!.decl as { font?: string }).font
  const a = await write([
    { op: 'theme', value: { headingFont: 'sys:serif', bodyFont: 'sys:serif' } },
  ])
  assert.equal(a.error, false, a.text)
  const before = await doc()
  const b = await write([{ op: 'theme', value: { headingFont: 'sys:mono' } }])
  assert.equal(b.error, false, b.text)
  const d = await doc()
  assert.equal(d.look.bodyFont, 'sys:serif')
  for (const id of ['h1', 'h2', 'h3']) assert.equal(font(d, id), 'sys:mono', id)
  for (const id of ['lead', 'body', 'eyebrow'])
    assert.equal(font(d, id), font(before, id), id)
  // a bodyFont-only theme moves the body presets and leaves the headings
  const c = await write([{ op: 'theme', value: { bodyFont: 'sys:sans' } }])
  assert.equal(c.error, false, c.text)
  const e = await doc()
  for (const id of ['h1', 'h2', 'h3']) assert.equal(font(e, id), 'sys:mono', id)
  for (const id of ['lead', 'body', 'eyebrow'])
    assert.equal(font(e, id), 'sys:sans', id)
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
    {
      op: 'theme',
      value: { fonts: {}, colors: {}, corners: 6, bg: '#fafaf9' },
    },
  ])
  assert.equal(a.error, false, a.text)
  assert.equal(a.json.warningCount, undefined, a.text)
  const same = await connect()
  const b = await same.write([
    {
      op: 'theme',
      value: {
        bg: '#fafaf9',
        headingFont: 'sys:serif',
        fonts: { heading: 'sys:serif' },
      },
    },
  ])
  assert.equal(b.json.warningCount, undefined, b.text)
  const two = await connect()
  const c = await two.write([
    {
      op: 'theme',
      value: {
        bg: '#fafaf9',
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
  // whole, not cut in the middle
  assert.equal(
    warningText([{ message: 'a'.repeat(1500) }, { message: 'b'.repeat(900) }]),
    `${'a'.repeat(1500)} And 1 more.`,
  )
})

// Replayed from out-g-head (google/gemini-4-hydrogen): build-01.culm.1[0], build-01.culm.2[0], build-01.culm.3[0], build-04.culm.3[0], build-02.culm.1[0]
test('addPage with id, path and name is read as page, slug and title, with one warning', async () => {
  for (const pages of [
    [
      { title: 'Home', path: '/', id: 'home', op: 'addPage' },
      { title: 'Repairs', op: 'addPage', id: 'repairs', path: '/repairs' },
    ],
    [
      { id: 'home', op: 'addPage', path: '/', name: 'Home' },
      { name: 'Repairs', op: 'addPage', id: 'repairs', path: '/repairs' },
    ],
    [
      { slug: '/', name: 'Home', id: 'home', op: 'addPage' },
      { slug: '/repairs', id: 'repairs', op: 'addPage', name: 'Repairs' },
    ],
    [
      { name: 'Home', page: 'home', path: '/', op: 'addPage' },
      { name: 'Repairs', page: 'repairs', path: '/repairs', op: 'addPage' },
    ],
  ]) {
    const { write, doc } = await connect()
    const r = await write(pages)
    assert.equal(r.error, false, r.text)
    assert.deepEqual(r.json.pages, [
      { id: 'home', slug: '/', root: 'n1' },
      { id: 'repairs', slug: '/repairs', root: 'n2' },
    ])
    assert.equal((await doc()).pages[1]!.title, 'Repairs')
    // the same spelling twice is one warning, not one per page
    assert.equal(r.json.warningCount, 1, r.text)
    assert.match(r.json.warning, /^addPage: read .* as (page|slug|title)/)
  }
})

test('an alias never overwrites the field the schema names, and setPage reads the same words', async () => {
  const { write, doc } = await connect()
  // page and id both given: the id is not guessed at, the schema's list is shown
  const r = await write([
    { op: 'addPage', page: 'home', id: 'x', slug: '/', title: 'Home' },
  ])
  assert.equal(r.error, true)
  assert.match(
    messages(r)[0]!,
    /Unknown field "id". Expected op, page, title, slug/,
  )
  const ok = await write([
    { op: 'addPage', page: 'home', slug: '/', title: 'Home' },
  ])
  assert.equal(ok.error, false, ok.text)
  const set = await write([{ op: 'setPage', id: 'home', name: 'Start' }])
  assert.equal(set.error, false, set.text)
  assert.equal((await doc()).pages[0]!.title, 'Start')
})

// Replayed from build-02.culm.1[0], build-04.culm.2[0], build-03.culm.3[1]
test('op "site" with a name sets the site name; anything else is still an unknown op', async () => {
  // the compact write lists `site`, so a name beside op is the documented form and draws no warning
  {
    const { write, doc } = await connect()
    const r = await write([{ op: 'site', name: 'Lakeside Pool' }])
    assert.equal(r.error, false, r.text)
    assert.equal((await doc()).name, 'Lakeside Pool')
    assert.equal(r.json.warning, undefined)
  }
  {
    const { write, doc } = await connect()
    const r = await write([{ op: 'site', value: { name: 'Lakeside Pool' } }])
    assert.equal(r.error, false, r.text)
    assert.equal((await doc()).name, 'Lakeside Pool')
    assert.match(r.json.warning, /^op "site" takes name beside op/)
  }
  const { write } = await connect()
  const bad = await write([{ op: 'site', value: { colour: 'red' } }])
  assert.equal(bad.error, true)
  assert.match(
    messages(bad)[0]!,
    /^Use insert, update, replace, move, remove, theme/,
  )
  // setSite is not an op of this profile, only the conversion reaches it
  const direct = await write([{ op: 'setSite', name: 'X' }])
  assert.equal(direct.error, true)
  const alias = await write([{ op: 'toString' }])
  assert.match(messages(alias)[0]!, /^Use insert/)
})

// Replayed from build-03.culm.3[3] (an insert with no op) and edit-04: set/delete/add
test('an op with no name, or a plain synonym, is read as insert, update or remove with a warning', async () => {
  const { write, doc } = await connect()
  await write([{ op: 'addPage', page: 'home', slug: '/', title: 'Home' }])
  const a = await write(
    [{ node: { kind: 'column', id: 'homehero', children: [text('homeh1')] } }],
    'home',
  )
  assert.equal(a.error, false, a.text)
  assert.match(a.json.warning, /^An op had no name; read as insert\./)
  const b = await write(
    [
      { id: 'homeh1', style: { size: 40 } },
      { op: 'set', id: 'homeh1', text: 'Hi' },
    ],
    'home',
  )
  assert.equal(b.error, false, b.text)
  assert.match(b.json.warning, /An op had no name; read as update\./)
  assert.match(b.json.warning, /op "set" read as update\./)
  const c = await write([{ op: 'delete', id: 'homeh1' }], 'home')
  assert.equal(c.error, false, c.text)
  assert.equal(
    (await doc()).pages[0]!.root.children![0]!.children?.length ?? 0,
    0,
  )
  // a name-less op that could be several things is still refused
  const d = await write([{ id: 'homehero' }], 'home')
  assert.equal(d.error, true)
  assert.match(messages(d)[0]!, /^Use insert/)
})

// Replayed from build-05.culm.1[7], build-06.culm.3[9]: node arrived as null, or [null]
test('an insert whose node is empty says so and shows the shape', async () => {
  const { write } = await connect()
  await write([{ op: 'addPage', page: 'home', slug: '/', title: 'Home' }])
  for (const node of [null, [null]]) {
    const r = await write([{ op: 'insert', node }], 'home')
    assert.equal(r.error, true)
    assert.equal(r.json.problems[0].code, 'INVALID_OPERATION')
    assert.match(
      messages(r)[0]!,
      /^The node arrived empty \(null\)\. Resend it with the whole section: \{op:"insert",node:\{kind:"column",id:"intro",children:\[\.\.\.\]\}\}; for a long page send one section per insert\.$/,
    )
  }
  // a node of the wrong kind keeps the old message
  const kind = await write([{ op: 'insert', node: { kind: 'site' } }], 'home')
  assert.match(messages(kind)[0]!, /^Insert takes one custom JSON node/)
})

test('an insert whose node is a list of sections inserts each, in order', async () => {
  const { write, doc } = await connect()
  await write([{ op: 'addPage', page: 'home', slug: '/', title: 'Home' }])
  const r = await write(
    [{ op: 'insert', node: [text('homea'), text('homeb')] }],
    'home',
  )
  assert.equal(r.error, false, r.text)
  assert.match(r.json.warning, /^insert\.node was a list; each section/)
  assert.deepEqual(
    (await doc()).pages[0]!.root.children!.map(c => c.id),
    ['homea', 'homeb'],
  )
})

// Replayed from build-01.culm.3, build-03.culm.2, build-02.culm.3, build-06.culm.1: insert with a parent, an index, or an id at op level
test('an insert with a parent or an index is an insert then a move, with a warning', async () => {
  const { write, doc } = await connect()
  await write([{ op: 'addPage', page: 'home', slug: '/', title: 'Home' }])
  await write(
    insert(
      node('homehero', 'column', [node('homeold', 'text')]),
      node('homeband', 'column'),
    ),
    'home',
  )
  const r = await write(
    [
      { op: 'insert', parent: 'homehero', node: text('homeh1') },
      { op: 'insert', parentId: 'homehero', index: 0, node: text('homelead') },
      { op: 'insert', index: 0, node: node('homefirst', 'column') },
    ],
    'home',
  )
  assert.equal(r.error, false, r.text)
  assert.match(
    r.json.warning,
    /insert had parent\/index; applied as insert then move\./,
  )
  const root = (await doc()).pages[0]!.root
  assert.deepEqual(
    root.children!.map(c => c.id),
    ['homefirst', 'homehero', 'homeband'],
  )
  assert.deepEqual(
    root.children![1]!.children!.map(c => c.id),
    ['homelead', 'homeold', 'homeh1'],
  )
  // the id at op level is the node's id when the node has none
  const id = await write(
    [{ op: 'insert', id: 'homeextra', node: { kind: 'column', name: 'x' } }],
    'home',
  )
  assert.equal(id.error, false, id.text)
  assert.equal((await doc()).pages[0]!.root.children!.at(-1)!.id, 'homeextra')
})

test('an insert that cannot be placed says what to do, and a failed insert is not moved', async () => {
  const { write, call } = await connect()
  await write([{ op: 'addPage', page: 'home', slug: '/', title: 'Home' }])
  // build-04.culm.3: placement:{before}
  const r = await write(
    [{ op: 'insert', placement: { before: 'x' }, node: text('homea') }],
    'home',
  )
  assert.equal(r.error, true)
  assert.match(
    messages(r)[0]!,
    /^Unknown field "placement"\. Expected op, node\. Insert appends to the page; place it with \{op:"move",id,parent,index\} after it\.$/,
  )
  // a bad node: one problem, no second one from the move
  const bad = await write(
    [{ op: 'insert', parent: 'home', node: { kind: 'nonsense', id: 'homeb' } }],
    'home',
  )
  assert.equal(bad.error, true)
  assert.equal(bad.json.problems.length, 1, bad.text)
  // build-05.culm.2, edit-04: move with to, before, parentId
  const mv = await write([{ op: 'move', id: 'homea', to: 'x' }], 'home')
  assert.match(messages(mv)[0]!, /Move takes the id, the parent and the index/)
  await call('describe')
})

test('move reads parentId as parent', async () => {
  const { write, doc } = await connect()
  await write([{ op: 'addPage', page: 'home', slug: '/', title: 'Home' }])
  await write(insert(node('homea', 'column'), node('homeb', 'column')), 'home')
  const r = await write(
    [{ op: 'move', id: 'homeb', index: 0, parentId: 'homea' }],
    'home',
  )
  assert.equal(r.error, false, r.text)
  assert.deepEqual(
    (await doc()).pages[0]!.root.children![0]!.children!.map(c => c.id),
    ['homeb'],
  )
})

test('the full profile refuses every spelling the compact write reads', async () => {
  const { call } = await connect(blank(), false)
  const attempt = (ops: unknown[]) => call('write', { baseRevision: 0, ops })
  const a = await attempt([{ op: 'addPage', id: 'home', path: '/', name: 'H' }])
  assert.equal(a.error, true)
  assert.match(messages(a)[0]!, /Unknown field "id"/)
  const b = await attempt([{ op: 'site', name: 'X' }])
  assert.match(messages(b)[0]!, /^Use insert/)
  const c = await attempt([{ node: { kind: 'column' } }])
  assert.match(messages(c)[0]!, /^Use insert/)
  const d = await attempt([{ op: 'add', node: { kind: 'column' } }])
  assert.match(messages(d)[0]!, /^Use insert/)
  const e = await attempt([
    { op: 'insert', index: 0, node: { kind: 'column' } },
  ])
  assert.match(messages(e)[0]!, /Unknown field "index"/)
})

// Replayed from build-03.culm.3[3], build-04.culm.3[2], build-05.culm.2[2], build-06.culm.3
test('font "heading" and "body" are roles: left out with a warning, not fetched from Google', async () => {
  const { write } = await connect()
  const r = await write(
    [
      {
        op: 'update',
        id: 'header.name',
        style: { weight: 700, font: 'heading', color: 'ink' },
      },
      { op: 'update', id: 'header.bar', style: { gap: 20 } },
    ],
    'header',
  )
  assert.equal(r.error, false, r.text)
  assert.match(
    r.json.warning,
    /font "heading" is a role, not a family; left out\. A node cannot name a font role: name a family, or set theme headingFont and bodyFont\./,
  )
  const b = await write(
    [{ op: 'update', id: 'footer.note', style: { font: 'Body', size: 15 } }],
    'footer',
  )
  assert.equal(b.error, false, b.text)
  assert.match(b.json.warning, /font "body" is a role/)
})

// G1 fix round
test('op "site" sets the name, what a language changes, and nothing else: every other key is refused, not dropped', async () => {
  const extras: Record<string, unknown>[] = [
    { op: 'site', name: 'Lakeside', backends: [{ id: 'b' }] },
    { op: 'site', name: 'Lakeside', origins: { img: ['https://x.test'] } },
    { op: 'site', name: 'Lakeside', values: [{ id: 'v' }] },
    { op: 'site', name: 'Lakeside', navigation: 'swap' },
    { op: 'site', value: { name: 'Lakeside', navigation: 'swap' } },
    { op: 'site', value: { name: 'Lakeside' }, centreMaxWidth: false },
  ]
  for (const op of extras) {
    const { write, doc } = await connect()
    const before = await doc()
    const r = await write([op])
    assert.equal(r.error, true, JSON.stringify(op))
    assert.match(
      messages(r)[0]!,
      /^Unknown field "\w+"\. Expected op, name, languages\.$/,
    )
    assert.deepEqual(await doc(), before, JSON.stringify(op))
  }
  // the name alone still lands, and only the name
  const { write, doc } = await connect()
  const before = await doc()
  const ok = await write([{ op: 'site', value: { name: 'Lakeside' } }])
  assert.equal(ok.error, false, ok.text)
  const after = await doc()
  assert.equal(after.name, 'Lakeside')
  assert.deepEqual({ ...after, name: before.name }, before)
})

test('op "site" changes only the overrides of the languages the site has', async () => {
  const fa = {
    code: 'fa',
    name: 'فارسی',
    dir: 'rtl',
    labels: { menu: 'فهرست' },
  }
  const en = { code: 'en' }
  const tail =
    ' This op changes only the overrides of the languages the site has. For the rest a person edits site.json, or culm mcp --full takes setSite.'
  const cases: [string, unknown, string][] = [
    ['add', [fa, en, { code: 'fr' }], 'no language "fr"; it has fa, en.'],
    ['add alone', [{ code: 'fr', overrides: {} }], 'no language "fr"'],
    ['remove', [en], 'leaves out "fa", and a language cannot be removed here'],
    ['remove all', [], 'a list of {code, overrides}'],
    ['reorder', [en, fa], 'in the order of the site: fa, en.'],
    ['twice', [fa, fa, en], 'Give each language once'],
    ['rename', [{ ...fa, name: 'Farsi' }, en], '"name" of the language "fa"'],
    [
      'name it',
      [fa, { ...en, name: 'English' }],
      '"name" of the language "en"',
    ],
    ['direction', [fa, { ...en, dir: 'rtl' }], '"dir" of the language "en"'],
    ['labels', [{ ...fa, labels: {} }, en], '"labels" of the language "fa"'],
    ['cookie', [fa, { ...en, labels: { accept: 'No' } }], '"labels" of'],
    ['a new field', [fa, { ...en, x: 1 }], '"x" of the language "en"'],
    ['no list', { code: 'en' }, 'a list of {code, overrides}'],
    ['no language', [null], 'a list of {code, overrides}'],
  ]
  for (const [name, languages, said] of cases)
    for (const op of [
      { op: 'site', languages },
      { op: 'site', value: { name: 'Lakeside', languages } },
    ]) {
      const site = { ...blank(), languages: [fa, en] } as SiteDocument
      const { write, doc } = await connect(site)
      const before = await doc()
      const r = await write([op])
      assert.equal(r.error, true, name)
      const [message] = messages(r)
      assert.ok(message!.includes(said) && message!.endsWith(tail), message)
      assert.deepEqual(await doc(), before, name)
    }
  // a site that names no language has none to change
  const { write } = await connect()
  const r = await write([
    { op: 'site', value: { name: 'Lakeside', languages: [{ code: 'fr' }] } },
  ])
  assert.match(messages(r)[0]!, /^The site has no language "fr"\. This op/)
})

test('op "site" with cache or dnsPrefetch is refused with where the value goes', async () => {
  for (const key of ['cache', 'dnsPrefetch'])
    for (const op of [
      { op: 'site', name: 'Lakeside', [key]: false },
      { op: 'site', [key]: false },
      { op: 'site', value: { [key]: false } },
      { op: 'site', value: { name: 'Lakeside', [key]: false } },
    ]) {
      const { write, doc } = await connect()
      const before = await doc()
      const r = await write([op])
      assert.equal(r.error, true, JSON.stringify(op))
      assert.deepEqual(
        messages(r),
        [
          `This op sets the site's name and what its languages change in the header and footer. Write ${key} in site.json, or send the core operation setSite to a server that takes it; for one page, use setPage here.`,
        ],
        JSON.stringify(op),
      )
      assert.deepEqual(await doc(), before, JSON.stringify(op))
    }
})

test('ops that a conversion multiplies count against the 32-op cap', async () => {
  const { write, doc } = await connect()
  await write([{ op: 'addPage', page: 'home', slug: '/', title: 'Home' }])
  const sections = (n: number) =>
    Array.from({ length: n }, (_, i) => node(`homes${i}`, 'column'))
  // a 40-node list in one op
  const list = await write([{ op: 'insert', node: sections(40) }], 'home')
  assert.equal(list.error, true)
  assert.match(
    messages(list)[0]!,
    /^A write takes at most 32 ops, and ops\[0\] reads as 40 \(a list of nodes is one insert each; an insert with a parent or index is an insert and a move\)\. Send fewer per write\.$/,
  )
  assert.equal(list.json.problems.length, 1)
  // 17 inserts with a parent are 34 ops; 16 are exactly 32
  const withParent = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      op: 'insert',
      parent: 'homeroot',
      node: node(`homep${i}`, 'column'),
    }))
  const root = (await doc()).pages[0]!.root.id
  const many = await write(
    withParent(17).map(o => ({ ...o, parent: root })),
    'home',
  )
  assert.equal(many.error, true)
  assert.match(messages(many)[0]!, /^A write takes at most 32 ops/)
  const fit = await write(
    withParent(16).map(o => ({ ...o, parent: root })),
    'home',
  )
  assert.equal(fit.error, false, fit.text)
  // 32 plain ops are still fine and the plain 33 keeps the core message
  const exact = await write(insert(...sections(32)), 'home')
  assert.equal(exact.error, false, exact.text)
  const over = await write(insert(...sections(33)), 'home')
  assert.match(messages(over)[0]!, /^Supply 1–32 ordered JSON edits/)
})

test('an insert with the page root as parent and no index lands at the end, and an id beside a list is refused', async () => {
  const { write, doc } = await connect()
  await write([{ op: 'addPage', page: 'home', slug: '/', title: 'Home' }])
  await write(insert(node('homea', 'column'), node('homeb', 'column')), 'home')
  const root = (await doc()).pages[0]!.root.id
  const r = await write(
    [{ op: 'insert', parent: root, node: node('homec', 'column') }],
    'home',
  )
  assert.equal(r.error, false, r.text)
  assert.deepEqual(
    (await doc()).pages[0]!.root.children!.map(c => c.id),
    ['homea', 'homeb', 'homec'],
  )
  const list = await write(
    [
      {
        op: 'insert',
        id: 'homex',
        node: [node('homed', 'column'), node('homee', 'column')],
      },
    ],
    'home',
  )
  assert.equal(list.error, true)
  assert.equal(list.json.problems.length, 1, list.text)
  assert.match(
    messages(list)[0]!,
    /^An id beside a list of nodes would give every node the same id; put the id inside each node\.$/,
  )
})

test('conversion notes are listed once: op words in any case, and a font role named by several nodes', async () => {
  const { write } = await connect()
  await write([{ op: 'addPage', page: 'home', slug: '/', title: 'Home' }])
  await write(insert(text('homea'), text('homeb')), 'home')
  const r = await write(
    [
      { op: 'Set', id: 'homea', text: 'A' },
      { op: 'SET', id: 'homeb', text: 'B' },
      { op: 'set', id: 'homea', style: { font: 'heading' } },
      { op: 'update', id: 'homeb', style: { font: 'Heading' } },
      { op: 'update', id: 'homeb', style: { font: 'body' } },
    ],
    'home',
  )
  assert.equal(r.error, false, r.text)
  assert.equal(r.json.warningCount, 3, r.text)
  assert.match(r.json.warning, /^op "set" read as update\./)
})

test('op "site" refuses a value that is not an object, a second name, an empty name and a name that is too long', async () => {
  for (const [op, message] of [
    [
      { op: 'site', name: 'L', value: 'str' },
      /^Unknown field "value"\. Expected op, name, languages\.$/,
    ],
    [
      { op: 'site', name: 'L', value: { name: 'M' } },
      /^Unknown field "value"\. Expected op, name, languages\.$/,
    ],
    [{ op: 'site', name: '' }, /^name must not be empty\.$/],
    [{ op: 'site', value: { name: '   ' } }, /^name must not be empty\.$/],
    [
      { op: 'site', name: 'x'.repeat(201) },
      /^The site name is too long: 200 characters at most\.$/,
    ],
  ] as const) {
    const { write, doc } = await connect()
    const before = await doc()
    const r = await write([op])
    assert.equal(r.error, true, JSON.stringify(op).slice(0, 80))
    assert.match(messages(r)[0]!, message)
    assert.deepEqual(await doc(), before)
  }
  const { write, doc } = await connect()
  assert.equal(
    (await write([{ op: 'site', name: 'x'.repeat(200) }])).error,
    false,
  )
  assert.equal((await doc()).name.length, 200)
})

// Replayed from the 2026-12-05 Astro-benchmark rerun (motion.waterline, motion.atelier): refusals an agent paid a whole page for
test('a contrast refusal offers a colour that passes, and it passes', async () => {
  const { write } = await connect()
  const bad = { brand: '#cf4e2f', ink: '#1c302c', bg: '#f5f2e9' }
  const r = await write([{ op: 'theme', value: bad }])
  assert.equal(r.error, true)
  const m = /For example brand (#[0-9a-f]{6}) on #f5f2e9\./.exec(
    messages(r)[0]!,
  )
  assert.ok(m, messages(r)[0])
  const again = await write([{ op: 'theme', value: { ...bad, brand: m[1] } }])
  assert.equal(again.error, false, again.text)
})

test('the words system, sans and mono name the system fonts, not Google families', async () => {
  const { write, doc } = await connect()
  const r = await write([
    { op: 'theme', value: { headingFont: 'system', bodyFont: 'mono' } },
  ])
  assert.equal(r.error, false, r.text)
  const d = await doc()
  assert.equal(d.look.headingFont, 'sys:sans')
  assert.equal(d.look.bodyFont, 'sys:mono')
})

test('a mark takes a colour alone as its stroke', async () => {
  const { write, doc } = await connect()
  await write([{ op: 'addPage', page: 'kit', slug: '/kit', title: 'Kit' }])
  const r = await write(
    insert({
      kind: 'shape',
      id: 'kitring',
      props: {
        marks: [
          { circle: [250, 210, 157], fill: 'none', stroke: '#a9aaa2' },
          { line: [40, 210, 460, 210], stroke: 'ink' },
        ],
      },
    }),
    'kit',
  )
  assert.equal(r.error, false, r.text)
  const s = JSON.stringify(await doc())
  assert.match(s, /"stroke":\{"color":"#a9aaa2","width":1\}/)
  assert.match(s, /"stroke":\{"color":"ink","width":1\}/)
})

test('an unknown op is answered with the ops this site takes, and no other', async () => {
  const { write } = await connect()
  const plain = await write([{ op: 'frobnicate' }])
  assert.equal(plain.error, true)
  assert.equal(
    messages(plain)[0],
    'Use insert, update, replace, move, remove, theme, addPage, removePage, setPage or site.',
  )
  // a site with live data is offered the live operations, so its list names them
  const live = await connect({ ...blank(), values: [{}] } as never)
  const named = await live.write([{ op: 'frobnicate' }])
  assert.equal(
    messages(named)[0],
    'Use insert, update, replace, move, remove, theme, addPage, removePage, setPage, site, setValues or setLiveSources.',
  )
})

test('a key the write does not take is refused by its name, at that key', async () => {
  const { call, doc } = await connect()
  const r = await call('write', {
    baseRevision: 0,
    pages: 'header',
    target: 'header.name',
    ops: [{ op: 'update', id: 'header.name', text: 'Changed' }],
  })
  assert.equal(r.error, true)
  assert.equal(r.json.problems[0].code, 'INVALID_OPERATION')
  assert.equal(r.json.problems[0].path, 'pages')
  assert.match(r.json.problems[0].message, /"pages", "target"/)
  assert.match(
    r.json.problems[0].message,
    /baseRevision, ops, page, key, measure/,
  )
  assert.ok(!JSON.stringify(await doc()).includes('Changed'))
  // ops that is not a list is still a refusal at ops
  const none = await call('write', { baseRevision: 0 })
  assert.equal(none.json.problems[0].path, 'ops')
})

test('a write reply says what the page leaves out, once, and a site colour written as a bare name is refused with its form', async () => {
  const { write } = await connect()
  await write([{ op: 'addPage', page: 'home', slug: '/', title: 'Home' }])
  const icon = { kind: 'icon', id: 'van', props: { name: 'truck' } }
  const a = await write(insert(icon), 'home')
  assert.equal(a.error, false, a.text)
  assert.match(a.json.warning, /"van": Its icon "truck" is not one Culm has/)
  const b = await write(insert(text('later')), 'home')
  assert.equal(b.error, false, b.text)
  assert.doesNotMatch(b.json.warning ?? '', /truck/)
  const c = await write(
    insert({ kind: 'column', id: 'c1', style: { bg: 'canvas' } }),
    'home',
  )
  assert.match(messages(c).join(), /write \{ style: "canvas" \}/)
})

test('a refusal of plan or apply that is cut says how many problems it leaves out', async () => {
  const site = emptySite('Ada', LOOK)
  const ids = Array.from({ length: 40 }, (_, i) => `c${i}`)
  site.pages[0]!.root.children = ids.map(id => ({
    id,
    kind: 'column',
    name: id,
    slot: { grow: 0, align: 'stretch' },
  }))
  const { call } = await connect(site, false)
  const wrong = (ids: string[]) => ({
    baseRevision: 0,
    key: 'k',
    ops: ids.map(id => ({
      op: 'setProps',
      tree: { page: site.pages[0]!.id },
      id,
      props: { wrong: 1 },
    })),
  })
  for (const name of ['plan', 'apply']) {
    const { json } = await call(name, wrong(ids))
    assert.deepEqual([json.problems.length, json.more], [20, 20], name)
    const few = await call(name, wrong(ids.slice(0, 20)))
    assert.deepEqual([few.json.problems.length, few.json.more], [20, undefined])
  }
})
