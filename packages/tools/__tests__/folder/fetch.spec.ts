import test, { after, mock } from 'node:test'
import assert from 'node:assert/strict'
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises'
import fsp from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { syncBuiltinESMExports } from 'node:module'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import {
  API_VERSION,
  KINDS,
  checkSiteFont,
  createRegistry,
  defaultSiteStyles,
  emptySite,
  validateSite,
} from '@culmjs/core'
import { copyFixture } from '../fixtures.ts'
import { startFake } from '../fakeSources.ts'
import {
  fetchFor,
  fontLock,
  makeGet,
  subsetFaces,
} from '../../src/folder/fetch.ts'
import { readHeld } from '../../src/folder/held.ts'
import { openProject } from '../../src/folder/project.ts'
import { folderMcpOptions } from '../../src/mcp/folderOptions.ts'
import { buildRequest } from '../../src/jsx/batch.ts'
import { buildWrite } from '../../src/jsx/write.ts'

const fake = await startFake()
after(() => fake.close())

async function site() {
  const dir = await copyFixture('site-basic')
  const doc = (await openProject(dir)).loaded.doc!
  fake.heal()
  fake.hits.length = 0
  return { dir, doc, o: { hosts: fake.hosts } }
}
const set = (...fonts: unknown[]) => [{ op: 'setFonts', fonts }]
const slab = (extra: object = {}) => ({ google: 'Roboto Slab', ...extra })
const fontsDir = async (dir: string) =>
  (await readdir(join(dir, 'fonts')).catch(() => [] as string[])).sort()
const ofType = (hits: string[], re: RegExp) => hits.filter(h => re.test(h))

test('setFonts [{google:"Roboto Slab"}] fetches 400 and 700 once, writes font.json, LICENSE and one woff2, and the op becomes ["up:roboto-slab"]', async () => {
  const { dir, doc, o } = await site()
  const r = await fetchFor(dir, doc, set(slab()), o)
  assert.ok(r.ok)
  assert.deepEqual(r.ops, set('up:roboto-slab'))
  assert.deepEqual(await fontsDir(dir), ['roboto-slab'])
  assert.deepEqual((await readdir(join(dir, 'fonts/roboto-slab'))).sort(), [
    '400-700.woff2',
    'LICENSE',
    'font.json',
  ])
  assert.equal(ofType(fake.hits, /^\/css2/).length, 1)
  assert.equal(ofType(fake.hits, /woff2$/).length, 1)
  assert.match(
    await readFile(join(dir, 'fonts/roboto-slab/LICENSE'), 'utf8'),
    /OPEN FONT LICENSE/,
  )
})

test('the stored font.json passes checkSiteFont and names licence OFL-1.1, kind serif and the css2 source URL', async () => {
  const { dir, doc, o } = await site()
  await fetchFor(dir, doc, set(slab()), o)
  const j = JSON.parse(
    await readFile(join(dir, 'fonts/roboto-slab/font.json'), 'utf8'),
  )
  const f = checkSiteFont(j)
  assert.ok(f)
  assert.equal(f.licence, 'OFL-1.1')
  assert.equal(f.kind, 'serif')
  assert.equal(f.family, 'Roboto Slab')
  assert.equal(
    f.source,
    `${fake.hosts.css}/css2?family=Roboto+Slab:ital,wght@0,400;0,700&display=swap`,
  )
  assert.deepEqual(f.files, [
    { weight: [400, 700], style: 'normal', file: '400-700.woff2' },
  ])
})

test('only the latin block is kept', async () => {
  const { dir, doc, o } = await site()
  await fetchFor(dir, doc, set(slab({ italic: true })), o)
  assert.equal(ofType(fake.hits, /cyr-/).length, 0)
  assert.equal(ofType(fake.hits, /lat-/).length, 2)
  assert.deepEqual((await readdir(join(dir, 'fonts/roboto-slab'))).sort(), [
    '400-700-italic.woff2',
    '400-700.woff2',
    'LICENSE',
    'font.json',
  ])
})

/** The site's first page with one more text on it. */
const saying = (doc: Awaited<ReturnType<typeof site>>['doc'], said: string) => {
  const d = structuredClone(doc)
  d.pages[0]!.root.children = [
    ...(d.pages[0]!.root.children ?? []),
    {
      id: 'said',
      kind: 'text',
      name: 'said',
      slot: {},
      props: { runs: [{ text: said }] },
    },
  ]
  return d
}

test('arabic text gets its subset: the arabic face carries its unicode-range and the latin one none', async () => {
  const { dir, doc, o } = await site()
  const r = await fetchFor(
    dir,
    saying(doc, 'مرحبا بالعالم'),
    set({ google: 'Amiri', weights: [400, 700] }),
    o,
  )
  assert.ok(r.ok, JSON.stringify(r))
  const j = checkSiteFont(
    JSON.parse(await readFile(join(dir, 'fonts/amiri/font.json'), 'utf8')),
  )!
  assert.deepEqual(
    j.files.map(f => [f.weight, f.style, f.file, f.range?.slice(0, 11)]),
    [
      [400, 'normal', '400-arabic.woff2', 'U+0600-06FF'],
      [400, 'normal', '400.woff2', undefined],
      [700, 'normal', '700-arabic.woff2', 'U+0600-06FF'],
      [700, 'normal', '700.woff2', undefined],
    ],
  )
  assert.deepEqual((await readdir(join(dir, 'fonts/amiri'))).sort(), [
    '400-arabic.woff2',
    '400.woff2',
    '700-arabic.woff2',
    '700.woff2',
    'LICENSE',
    'font.json',
  ])
  assert.equal(ofType(fake.hits, /woff2$/).length, 4)
})

test('a repeat bound to data/items.json counts the row text: a Cyrillic title fetches the cyrillic subset', async () => {
  const { dir, doc, o } = await site()
  await writeFile(
    join(dir, 'data/items.json'),
    JSON.stringify({ fields: { title: 'text' }, rows: [{ title: 'Привет' }] }),
  )
  const d = structuredClone(doc)
  d.pages[0]!.root.children = [
    ...(d.pages[0]!.root.children ?? []),
    {
      id: 'items',
      kind: 'list',
      name: 'items',
      slot: {},
      repeat: { source: 'items' },
      children: [
        {
          id: 'item',
          kind: 'text',
          name: 'item',
          slot: {},
          props: {
            runs: [{ text: '', bind: { from: 'item', field: 'title' } }],
          },
        },
      ],
    },
  ]
  const r = await fetchFor(dir, d, set(slab()), o)
  assert.ok(r.ok, JSON.stringify(r))
  assert.ok(
    (await readdir(join(dir, 'fonts/roboto-slab'))).some(f =>
      /cyrillic/.test(f),
    ),
  )
})

test('words an override or a look writes beside a colour or on a kind of a plug-in count: their Cyrillic fetches the cyrillic subset', async () => {
  const registry = createRegistry()
  registry.use({
    name: 'kit',
    version: 1,
    api: [API_VERSION],
    runs: ['build'],
    trust: 'declarative',
    kinds: { callout: { ...KINDS.text, label: 'Callout' } },
    styles: {
      namespace: 'kit',
      colors: [{ id: 'kit-ink', name: 'Ink', value: '#112233' }],
    },
  })
  const words = { props: { runs: [{ text: 'Привет' }] } }
  const inked = {
    ...words,
    style: { base: { color: { style: 'kit-ink' } } },
  }
  const look = { key: 'look', label: 'L', type: 'choice', options: ['a', 'b'] }
  const use = (more: object) => ({
    id: 'u',
    kind: 'instance',
    name: 'u',
    slot: {},
    component: 'c',
    ...more,
  })
  for (const [what, kind, more, variants] of [
    ['an override', 'text', { overrides: { t: inked } }, []],
    ['a kind', 'callout', { overrides: { t: words } }, []],
    [
      'a look',
      'text',
      { set: { look: 'b' } },
      [{ when: { look: 'b' }, patch: { t: inked } }],
    ],
  ] as [string, string, object, object[]][]) {
    const { dir, doc, o } = await site()
    const d = emptySite('x', doc.look)
    d.components = [
      {
        id: 'c',
        name: 'c',
        props: [look],
        variants,
        root: {
          id: 't',
          kind,
          name: 't',
          slot: {},
          props: { level: 'p', runs: [{ text: 'Hi' }] },
        },
      },
    ] as never
    d.pages[0]!.root.children = [use(more)] as never
    assert.deepEqual(validateSite(d, registry), [], what)
    // what an MCP server of the folder passes is the project's registry
    const project = { ...(await openProject(dir)), registry }
    const served = await folderMcpOptions(dir, project, undefined, o)
    const r = await served.fetch(set(slab()), d)
    assert.ok(r.ok, JSON.stringify(r))
    assert.ok(
      (await readdir(join(dir, 'fonts/roboto-slab'))).some(f =>
        /cyrillic/.test(f),
      ),
      what,
    )
  }
})

test('a stored site whose styles lack a list is fetched for, so its check can say what is wrong', async () => {
  const registry = createRegistry()
  registry.use({
    name: 'kit',
    version: 1,
    api: [API_VERSION],
    runs: ['build'],
    trust: 'declarative',
    styles: {
      namespace: 'kit',
      colors: [{ id: 'kit-ink', name: 'Ink', value: '#112233' }],
      shadows: [
        {
          id: 'kit-low',
          name: 'Low',
          value: { x: 0, y: 1, blur: 2, spread: 0, color: 'ink' },
        },
      ],
    },
  })
  for (const list of ['colors', 'shadows'] as const) {
    const { dir, doc, o } = await site()
    const d = structuredClone(doc)
    d.styles = structuredClone(defaultSiteStyles(d.look))
    delete (d.styles as Partial<typeof d.styles>)[list]
    const r = await fetchFor(dir, d, set(slab()), { ...o, registry })
    assert.ok(r.ok, JSON.stringify(r))
    assert.ok(
      validateSite(d, registry).some(p => p.path === 'styles'),
      list,
    )
  }
})

test('text behind an empty showIf counts, since the batch may clear the condition: its Cyrillic words fetch the cyrillic subset', async () => {
  const { dir, doc, o } = await site()
  const d = structuredClone(doc)
  d.pages[0]!.root.children = [
    ...(d.pages[0]!.root.children ?? []),
    {
      id: 'hid',
      kind: 'text',
      name: 'hid',
      slot: {},
      showIf: { from: 'site', field: 'nope' },
      props: { runs: [{ text: 'Новости' }] },
    } as never,
  ]
  const ops = [...set(slab()), { op: 'bindData', id: 'hid', showIf: null }]
  const r = await fetchFor(dir, d, ops, o)
  assert.ok(r.ok, JSON.stringify(r))
  assert.ok(
    (await readdir(join(dir, 'fonts/roboto-slab'))).some(f =>
      /cyrillic/.test(f),
    ),
  )
})

test("a live list's template, which a published page keeps when it has no local rows, counts: its Cyrillic words fetch the cyrillic subset", async () => {
  const { dir, doc, o } = await site()
  const d = structuredClone(doc)
  d.pages[0]!.root.children = [
    ...(d.pages[0]!.root.children ?? []),
    {
      id: 'items',
      kind: 'list',
      name: 'items',
      slot: {},
      repeat: { source: 'news' },
      live: { source: 'news', load: 'view', rows: 'data' },
      children: [
        {
          id: 'item',
          kind: 'text',
          name: 'item',
          slot: {},
          props: { runs: [{ text: 'Новости: ' }] },
        },
      ],
    } as never,
  ]
  const r = await fetchFor(dir, d, set(slab()), o)
  assert.ok(r.ok, JSON.stringify(r))
  assert.ok(
    (await readdir(join(dir, 'fonts/roboto-slab'))).some(f =>
      /cyrillic/.test(f),
    ),
  )
})

test('a large malformed data file does not stall the fetch and gives no rows', async () => {
  const { dir, doc, o } = await site()
  await writeFile(
    join(dir, 'data/junk.json'),
    '{"rows":[' + '1 2 '.repeat(100_000),
  )
  const t = Date.now()
  const r = await fetchFor(dir, doc, set(slab()), o)
  assert.ok(r.ok, JSON.stringify(r))
  // 200,001 parse errors took about 20 s when each was given a position
  assert.ok(Date.now() - t < 5000, `${Date.now() - t} ms`)
})

test('text in no other script than latin fetches the latin face alone, and latin-ext only when the text touches it', async () => {
  const { dir, doc, o } = await site()
  await fetchFor(dir, doc, set({ google: 'Amiri', weights: [400] }), o)
  assert.deepEqual((await readdir(join(dir, 'fonts/amiri'))).sort(), [
    '400.woff2',
    'LICENSE',
    'font.json',
  ])
  const again = await site()
  await fetchFor(
    again.dir,
    saying(again.doc, 'Łódź'),
    set({ google: 'Amiri', weights: [400] }),
    again.o,
  )
  assert.deepEqual((await readdir(join(again.dir, 'fonts/amiri'))).sort(), [
    '400-latin-ext.woff2',
    '400.woff2',
    'LICENSE',
    'font.json',
  ])
})

test("the batch's own text counts: setFonts and an addPage with an Arabic title in one batch, on a site with no such text, fetch the arabic subset", async () => {
  const { dir, doc, o } = await site()
  const r = await fetchFor(
    dir,
    doc,
    [
      ...set({ google: 'Amiri', weights: [400] }),
      { op: 'addPage', title: 'من نحن', slug: 'about' },
    ],
    o,
  )
  assert.ok(r.ok)
  assert.deepEqual((await readdir(join(dir, 'fonts/amiri'))).sort(), [
    '400-arabic.woff2',
    '400.woff2',
    'LICENSE',
    'font.json',
  ])
})

test("a page's menu label and title already in the site count, in a batch that only sets the font", async () => {
  for (const k of ['title', 'navLabel'] as const) {
    const { dir, doc, o } = await site()
    const d = structuredClone(doc)
    d.pages[0]![k] = 'من نحن'
    const r = await fetchFor(
      dir,
      d,
      set({ google: 'Amiri', weights: [400] }),
      o,
    )
    assert.ok(r.ok, k)
    assert.ok(
      (await readdir(join(dir, 'fonts/amiri'))).includes('400-arabic.woff2'),
      k,
    )
  }
})

test('a held latin-only font is fetched again when the text now needs another script, and left alone when it already has it', async () => {
  const { dir, doc, o } = await site()
  await fetchFor(dir, doc, set({ google: 'Amiri', weights: [400] }), o)
  const said = saying(doc, 'مرحبا')
  fake.hits.length = 0
  const r = await fetchFor(
    dir,
    said,
    set({ google: 'Amiri', weights: [400] }),
    o,
  )
  assert.ok(r.ok)
  assert.ok(
    (await readdir(join(dir, 'fonts/amiri'))).includes('400-arabic.woff2'),
  )
  fake.hits.length = 0
  const r2 = await fetchFor(
    dir,
    said,
    set({ google: 'Amiri', weights: [400] }),
    o,
  )
  assert.ok(r2.ok)
  assert.equal(ofType(fake.hits, /^\/css2/).length, 0)
})

test('a css2 src on another host, a file without wOF2, a 3 MB file and a dropped connection are FETCH_FAILED with op, and fonts/ holds no new folder', async () => {
  const cases: [string, (f: typeof fake) => void][] = [
    ['another host', f => f.fail('/css2', 'foreign')],
    ['not woff2', f => f.fail('/gstatic', 'notfont')],
    ['3 MB', f => f.fail('/gstatic', 'huge')],
    [
      'dropped after the files',
      f => f.fail('/gh/ofl/robotoslab/OFL.txt', 'drop'),
    ],
    ['dropped css', f => f.fail('/css2', 'drop')],
    ['404 file', f => f.fail('/gstatic', 404)],
  ]
  for (const [name, arm] of cases) {
    const { dir, doc, o } = await site()
    arm(fake)
    const r = await fetchFor(dir, doc, [{ op: 'noop' }, ...set(slab())], o)
    assert.ok(!r.ok, name)
    assert.equal(r.problems[0]!.code, 'FETCH_FAILED', name)
    assert.equal(r.problems[0]!.op, 1, name)
    assert.match(r.problems[0]!.message, /Roboto Slab/, name)
    assert.deepEqual(await fontsDir(dir), [], name)
  }
})

test('a request that never answers is FETCH_FAILED once the timeout passes', async () => {
  const { dir, doc } = await site()
  fake.fail('/css2', 'slow')
  const r = await fetchFor(dir, doc, set(slab()), {
    hosts: fake.hosts,
    get: makeGet(150),
  })
  assert.ok(!r.ok)
  assert.equal(r.problems[0]!.code, 'FETCH_FAILED')
  assert.deepEqual(await fontsDir(dir), [])
})

test('an italic the family lacks is FETCH_FAILED naming the family and status 400', async () => {
  const { dir, doc, o } = await site()
  const r = await fetchFor(
    dir,
    doc,
    set({ google: 'Mono Only', italic: true }),
    o,
  )
  assert.ok(!r.ok)
  assert.equal(r.problems[0]!.code, 'FETCH_FAILED')
  assert.match(r.problems[0]!.message, /Mono Only/)
  assert.match(r.problems[0]!.message, /400/)
  assert.deepEqual(await fontsDir(dir), [])
})

test('an italic Culm asked for itself (autoItalic) on a family with none keeps the upright faces', async () => {
  const { dir, doc, o } = await site()
  const r = await fetchFor(
    dir,
    doc,
    set({ google: 'Mono Only', italic: true, autoItalic: true }),
    o,
  )
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  assert.deepEqual(r.ops, set('up:mono-only'))
  assert.deepEqual(await fontsDir(dir), ['mono-only'])
})

test('italic text in a family with no italic face still writes: the italic the compiler infers is automatic', async () => {
  const { dir, doc, o } = await site()
  const opts = { convert: true, fetchFonts: true }
  const jsx = '<Text style={{ font: "Mono Only", italic: true }}>d</Text>'
  const registry = createRegistry()
  const added = buildWrite(doc, registry, { page: 'home', jsx }, opts)
  // a theme role names the family too, so the two requests are merged into one
  const merged = buildWrite(
    doc,
    registry,
    { page: 'home', jsx, theme: { headingFont: 'Mono Only' } },
    opts,
  )
  const text = doc.pages
    .find(p => p.id === 'home')!
    .root.children!.flatMap(function all(n): (typeof n)[] {
      return [n, ...(n.children ?? []).flatMap(all)]
    })
    .find(n => n.kind === 'text')!
  const updated = buildRequest(
    doc,
    registry,
    {
      page: 'home',
      ops: [
        {
          op: 'update',
          id: text.id,
          style: { font: 'Mono Only', italic: true },
        },
      ],
    },
    opts,
  )
  for (const b of [added, merged, updated]) {
    assert.ok(b.ok, JSON.stringify(!b.ok && b.problems))
    const r = await fetchFor(
      dir,
      doc,
      b.ops.filter(x => x.op === 'setFonts'),
      o,
    )
    assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  }
})

test('a held family is not fetched again; asking 300 adds the file that has it beside the held one', async () => {
  const { dir, doc, o } = await site()
  await fetchFor(dir, doc, set(slab()), o)
  fake.hits.length = 0
  const again = await fetchFor(dir, doc, set(slab()), o)
  assert.ok(again.ok)
  assert.deepEqual(again.ops, set('up:roboto-slab'))
  assert.deepEqual(fake.hits, [])
  const more = await fetchFor(dir, doc, set(slab({ weights: [300] })), o)
  assert.ok(more.ok)
  assert.match(ofType(fake.hits, /^\/css2/)[0]!, /wght@0,300;0,400;0,700/)
  const f = checkSiteFont(
    JSON.parse(
      await readFile(join(dir, 'fonts/roboto-slab/font.json'), 'utf8'),
    ),
  )!
  assert.deepEqual(
    f.files.map(x => x.weight),
    [
      [400, 700],
      [300, 700],
    ],
  )
  assert.deepEqual(await fontsDir(dir), ['roboto-slab'])
})

test('up:missing in setFonts is INVALID_OPERATION naming the {google} form; five families in one batch is RESOURCE_LIMIT_EXCEEDED', async () => {
  const { dir, doc, o } = await site()
  const r = await fetchFor(dir, doc, set('up:missing'), o)
  assert.ok(!r.ok)
  assert.equal(r.problems[0]!.code, 'INVALID_OPERATION')
  assert.match(r.problems[0]!.message, /\{google/)
  const five = await fetchFor(
    dir,
    doc,
    set(...['A', 'B', 'C', 'D', 'E'].map(google => ({ google }))),
    o,
  )
  assert.ok(!five.ok)
  assert.equal(five.problems[0]!.code, 'RESOURCE_LIMIT_EXCEEDED')
  assert.deepEqual(fake.hits, [])
})

test('a family name or weights that are not plain are refused before any request, and the licence falls back to Apache', async () => {
  const { dir, doc, o } = await site()
  for (const bad of [
    { google: '../x' },
    { google: 'A"b' },
    { google: 'Roboto Slab', weights: [450] },
    {
      google: 'Roboto Slab',
      weights: [100, 200, 300, 400, 500, 600, 700, 800, 900, 400],
    },
    { google: 'Roboto Slab', italic: 'yes' },
  ]) {
    const r = await fetchFor(dir, doc, set(bad), o)
    assert.ok(!r.ok, JSON.stringify(bad))
    assert.equal(r.problems[0]!.code, 'INVALID_OPERATION')
  }
  assert.deepEqual(fake.hits, [])
  const m = await fetchFor(
    dir,
    doc,
    set({ google: 'Mono Only', weights: [400] }),
    o,
  )
  assert.ok(m.ok)
  const f = checkSiteFont(
    JSON.parse(await readFile(join(dir, 'fonts/mono-only/font.json'), 'utf8')),
  )!
  assert.equal(f.licence, 'Apache-2.0')
  assert.equal(f.kind, 'mono')
})

test('a fonts folder that is a link out of the project is refused and nothing is written there', async () => {
  const { dir, doc, o } = await site()
  const out = await copyFixture('site-basic')
  await symlink(out, join(dir, 'fonts'))
  const r = await fetchFor(dir, doc, set(slab()), o)
  assert.ok(!r.ok)
  assert.equal(r.problems[0]!.code, 'FETCH_FAILED')
  assert.deepEqual(
    await readdir(out).then(n => n.includes('roboto-slab')),
    false,
  )
})

test('a redirect to another host is refused on every endpoint, that host is never reached, and nothing is written', async () => {
  for (const path of [
    '/css2',
    '/gstatic',
    '/gh/ofl/robotoslab/OFL.txt',
    '/gh/ofl/robotoslab/METADATA.pb',
  ]) {
    const { dir, doc, o } = await site()
    fake.leaked.length = 0
    fake.fail(path, 'redirect')
    const r = await fetchFor(dir, doc, set(slab()), o)
    assert.ok(!r.ok, path)
    assert.equal(r.problems[0]!.code, 'FETCH_FAILED', path)
    assert.deepEqual(fake.leaked, [], path)
    assert.deepEqual(await fontsDir(dir), [], path)
  }
})

test('a fonts/<slug> that is a link is refused on write and not read as held', async () => {
  const { dir, doc, o } = await site()
  const real = await copyFixture('site-basic')
  await mkdir(join(dir, 'fonts'))
  await symlink(real, join(dir, 'fonts/roboto-slab'))
  const r = await fetchFor(dir, doc, set(slab()), o)
  assert.ok(!r.ok)
  assert.equal(r.problems[0]!.code, 'FETCH_FAILED')
  assert.deepEqual(
    await readdir(real).then(n => n.includes('font.json')),
    false,
  )
  // a held font whose font.json is a link to another font's file is not held
  const { dir: d2, doc: doc2, o: o2 } = await site()
  await fetchFor(d2, doc2, set(slab()), o2)
  await fetchFor(d2, doc2, set({ google: 'Mono Only', weights: [400] }), o2)
  await rm(join(d2, 'fonts/mono-only/font.json'))
  await symlink(
    join(d2, 'fonts/roboto-slab/font.json'),
    join(d2, 'fonts/mono-only/font.json'),
  )
  assert.deepEqual(Object.keys((await readHeld(d2)).fonts), ['roboto-slab'])
})

test('a hostile font.json is not held: paths, quotes and a name that leaves the folder', async () => {
  const dir = (await site()).dir
  await mkdir(join(dir, 'fonts/evil'), { recursive: true })
  await writeFile(join(dir, 'fonts/evil/400.woff2'), 'wOF2')
  for (const bad of [
    {
      family: 'Evil',
      files: [{ weight: 400, style: 'normal', file: '../../x.woff2' }],
    },
    {
      family: 'Evil";}body{x:y',
      files: [{ weight: 400, style: 'normal', file: '400.woff2' }],
    },
    {
      family: 'Other',
      files: [{ weight: 400, style: 'normal', file: '400.woff2' }],
    },
  ]) {
    await writeFile(
      join(dir, 'fonts/evil/font.json'),
      JSON.stringify({
        kind: 'sans',
        licence: 'MIT',
        source: 'https://x.example/a',
        ...bad,
      }),
    )
    assert.deepEqual((await readHeld(dir)).fonts, {}, bad.family)
  }
})

// ---- icons ----

const T = { page: 'home' }
const addIcon = (id: string, props: object, kind = 'icon') => ({
  op: 'add',
  tree: T,
  parent: 'homeroot',
  index: 0,
  node: { id, kind, props },
})
const nested = (name: string) => ({
  op: 'add',
  tree: T,
  parent: 'homeroot',
  index: 0,
  node: {
    id: 'o1',
    kind: 'column',
    children: [
      {
        id: 'o2',
        kind: 'box',
        children: [{ id: 'o3', kind: 'icon', props: { name } }],
      },
    ],
  },
})
const svgs = async (dir: string) =>
  (
    await readdir(join(dir, 'assets/icons'), { recursive: true }).catch(
      () => [] as string[],
    )
  )
    .filter(f => f.endsWith('.svg'))
    .sort()

test('add with an icon lucide:camera nested two deep writes LICENSE then camera.svg, and the op is unchanged', async () => {
  const { dir, doc, o } = await site()
  const ops = [nested('lucide:camera')]
  const r = await fetchFor(dir, doc, ops, o)
  assert.ok(r.ok, JSON.stringify(r))
  assert.deepEqual(r.ops, ops)
  assert.deepEqual(await svgs(dir), ['lucide/camera.svg'])
  const lic = await readFile(join(dir, 'assets/icons/lucide/LICENSE'), 'utf8')
  assert.match(lic, /ISC/)
  assert.match(lic, /Lucide/)
  assert.ok(lic.includes(`Source: ${fake.hosts.icons}/lucide.json`))
  const held = (await readHeld(dir)).icons
  assert.deepEqual(Object.keys(held), ['lucide:camera'])
  assert.match(
    held['lucide:camera']!,
    /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 24 24"><g /,
  )
})

test('an icon of the block a replace gives is fetched', async () => {
  const { dir, doc, o } = await site()
  const { node } = nested('lucide:camera')
  assert.ok(
    (await fetchFor(dir, doc, [{ op: 'replace', id: 'x', node }], o)).ok,
  )
  assert.deepEqual(await svgs(dir), ['lucide/camera.svg'])
})

test('the LICENSE of an ISC, MIT or Apache-2.0 set holds the licence text and the holder; a CC-BY set holds the attribution only', async () => {
  const { dir, doc, o } = await site()
  const r = await fetchFor(
    dir,
    doc,
    [
      addIcon('i1', { name: 'lucide:camera' }),
      addIcon('i2', { name: 'tabler:home' }),
      addIcon('i3', { name: 'mdi:home' }),
      addIcon('i4', { name: 'fa6-brands:github' }),
    ],
    o,
  )
  assert.ok(r.ok, JSON.stringify(r))
  const lic = async (set: string) =>
    (await readFile(join(dir, `assets/icons/${set}/LICENSE`), 'utf8')).replace(
      /\s+/g,
      ' ',
    )
  const isc = await lic('lucide')
  assert.ok(isc.includes('Copyright (c) Someone'))
  assert.ok(
    isc.includes(
      'Permission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby granted, provided that the above copyright notice and this permission notice appear in all copies.',
    ),
  )
  assert.ok(isc.includes('THE AUTHOR DISCLAIMS ALL WARRANTIES'))
  const mit = await lic('tabler')
  assert.ok(mit.includes('Copyright (c) Someone'))
  assert.ok(
    mit.includes(
      'The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.',
    ),
  )
  assert.ok(mit.includes('WITHOUT WARRANTY OF ANY KIND'))
  const apache = await lic('mdi')
  assert.ok(apache.includes('Apache License Version 2.0, January 2004'))
  assert.ok(
    apache.includes(
      'TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION',
    ),
  )
  assert.ok(apache.includes('9. Accepting Warranty or Additional Liability.'))
  assert.ok(apache.includes('END OF TERMS AND CONDITIONS'))
  const cc = await lic('fa6-brands')
  assert.ok(cc.includes('Licence: CC-BY-4.0'))
  assert.ok(cc.includes('Author: Someone'))
  assert.ok(
    cc.trimEnd().endsWith(`Source: ${fake.hosts.icons}/fa6-brands.json`),
  )
})

test('a button icon fa6-brands:github takes its width and height from the icon', async () => {
  const { dir, doc, o } = await site()
  const r = await fetchFor(
    dir,
    doc,
    [addIcon('b1', { label: 'x', icon: 'fa6-brands:github' }, 'button')],
    o,
  )
  assert.ok(r.ok, JSON.stringify(r))
  assert.match(
    (await readHeld(dir)).icons['fa6-brands:github']!,
    /viewBox="0 0 496 512"/,
  )
})

test('two icons of one set are one request; a held icon is not fetched again', async () => {
  const { dir, doc, o } = await site()
  const two = [
    addIcon('i1', { name: 'lucide:camera' }),
    addIcon('i2', { name: 'lucide:a1' }),
  ]
  assert.ok((await fetchFor(dir, doc, two, o)).ok)
  assert.equal(ofType(fake.hits, /^\/iconify\/lucide\.json/).length, 1)
  assert.deepEqual(await svgs(dir), ['lucide/a1.svg', 'lucide/camera.svg'])
  fake.hits.length = 0
  assert.ok((await fetchFor(dir, doc, two, o)).ok)
  assert.equal(fake.hits.length, 0)
})

test('a set licensed GPL-3.0 is POLICY_VIOLATION rule icon-licence, and nothing is written', async () => {
  const { dir, doc, o } = await site()
  const r = await fetchFor(dir, doc, [addIcon('i1', { name: 'bad:thing' })], o)
  assert.ok(!r.ok)
  assert.equal(r.problems[0]!.code, 'POLICY_VIOLATION')
  assert.equal(r.problems[0]!.rule, 'icon-licence')
  assert.equal(r.problems[0]!.op, 0)
  assert.deepEqual(await readdir(join(dir, 'assets')).catch(() => []), [])
  assert.equal(ofType(fake.hits, /bad\.json/).length, 0)
})

test('an alias, a missing name and each evil icon are FETCH_FAILED by name, and no svg is written', async () => {
  for (const name of [
    'lucide:photo',
    'lucide:nothing',
    'evil:script',
    'evil:onload',
    'evil:href',
    'evil:url',
    'evil:red',
  ]) {
    const { dir, doc, o } = await site()
    // a good icon in the same batch is not kept either
    const r = await fetchFor(
      dir,
      doc,
      [addIcon('g', { name: 'lucide:camera' }), addIcon('i1', { name })],
      o,
    )
    assert.ok(!r.ok, name)
    assert.equal(r.problems[0]!.code, 'FETCH_FAILED', name)
    assert.equal(r.problems[0]!.op, 1, name)
    assert.ok(r.problems[0]!.message.includes(name), name)
    assert.deepEqual(await svgs(dir), [], name)
  }
})

test('setProps name on an icon fetches; setProps name on a field does not', async () => {
  const { dir, doc: d0, o } = await site()
  const doc = structuredClone(d0)
  doc.pages[0]!.root.children!.push(
    { id: 'ic', kind: 'icon', name: 'ic', slot: {} },
    { id: 'fl', kind: 'field', name: 'fl', slot: {} },
  )
  const sp = (id: string) => ({
    op: 'setProps',
    tree: T,
    id,
    props: { name: 'lucide:camera' },
  })
  assert.ok((await fetchFor(dir, doc, [sp('fl')], o)).ok)
  assert.equal(fake.hits.length, 0)
  assert.ok((await fetchFor(dir, doc, [sp('ic')], o)).ok)
  assert.deepEqual(await svgs(dir), ['lucide/camera.svg'])
  // an icon added earlier in the same batch
  const b = await site()
  assert.ok(
    (
      await fetchFor(
        b.dir,
        b.doc,
        [addIcon('n1', {}), { ...sp('n1'), props: { name: 'lucide:a2' } }],
        b.o,
      )
    ).ok,
  )
  assert.deepEqual(await svgs(b.dir), ['lucide/a2.svg'])
})

test('an icon a use of a piece names is fetched, in set and in overrides, and words that look like one are not', async () => {
  const part = (id: string, kind: string, more: object) =>
    ({ id, kind, name: id, slot: {}, ...more }) as never
  const go = part('go', 'button', {
    props: { label: 'Go' },
    showIf: { from: 'item', field: 'open' },
  })
  const setting = (key: string, more: object) => ({
    key,
    label: key,
    type: 'text' as const,
    ...more,
  })
  const pieces = [
    {
      id: 'act',
      name: 'Act',
      root: part('top', 'row', { children: [go, part('ic', 'icon', {})] }),
      props: [
        setting('picture', { part: 'go', field: 'icon' }),
        setting('words', { part: 'go', field: 'label' }),
      ],
      variants: [],
    },
    // a piece whose setting is handed to the use inside
    {
      id: 'outer',
      name: 'Outer',
      root: part('box', 'column', {
        children: [part('in', 'instance', { component: 'act' })],
      }),
      props: [setting('sign', { part: 'in', setting: 'picture' })],
      variants: [],
    },
  ]
  const use = (component: string, more: object) => ({
    op: 'add',
    tree: { page: 'home' },
    parent: 'root',
    index: 0,
    node: { id: 'u1', kind: 'instance', component, ...more },
  })
  const over = { overrides: { ic: { props: { name: 'lucide:camera' } } } }
  const held = part('u0', 'instance', { component: 'act' })
  const cases: [string, object, string[]][] = [
    [
      'set',
      use('act', { set: { picture: 'lucide:camera' } }),
      ['lucide/camera.svg'],
    ],
    [
      'handed on',
      use('outer', { set: { sign: 'lucide:camera' } }),
      ['lucide/camera.svg'],
    ],
    ['overrides', use('act', over), ['lucide/camera.svg']],
    [
      'setInstance',
      {
        op: 'setInstance',
        tree: { page: 'home' },
        id: 'u0',
        set: { picture: 'lucide:camera' },
      },
      ['lucide/camera.svg'],
    ],
    [
      'one language',
      {
        op: 'setSite',
        languages: [
          {
            code: 'de',
            overrides: { u0: { set: { picture: 'lucide:camera' } } },
          },
        ],
      },
      ['lucide/camera.svg'],
    ],
    ['words', use('act', { set: { words: 'lucide:camera' } }), []],
  ]
  for (const [name, op, want] of cases) {
    const { dir, doc, o } = await site()
    doc.components = pieces
    doc.pages[0]!.root.children = [held]
    const r = await fetchFor(dir, doc, [op], o)
    assert.ok(r.ok, `${name}: ${JSON.stringify(r)}`)
    assert.deepEqual(await svgs(dir), want, name)
  }
})

test("an icon and words that only one language's header has are fetched", async () => {
  const { dir, doc: d0, o } = await site()
  const doc = structuredClone(d0)
  doc.header.children = [
    { id: 'ic', kind: 'icon', name: 'ic', slot: {} },
    { id: 'tx', kind: 'text', name: 'tx', slot: {}, props: { runs: [] } },
  ]
  const languages = [
    { code: 'en' },
    {
      code: 'ru',
      overrides: {
        ic: { props: { name: 'lucide:camera' } },
        tx: { text: 'Привет' },
      },
    },
  ]
  assert.ok((await fetchFor(dir, doc, [{ op: 'setSite', languages }], o)).ok)
  assert.deepEqual(await svgs(dir), ['lucide/camera.svg'])
  // the words are the site's by now, and the batch only names the font
  doc.languages = languages
  assert.ok((await fetchFor(dir, doc, set(slab()), o)).ok)
  const held = await readdir(join(dir, 'fonts/roboto-slab'))
  assert.ok(held.some(f => /cyrillic/.test(f)))
})

test('a connection dropped after the licence was read leaves nothing; the retry writes LICENSE and the svg', async () => {
  const { dir, doc, o } = await site()
  fake.fail('/iconify/lucide.json', 'drop')
  const ops = [addIcon('i1', { name: 'lucide:camera' })]
  const r = await fetchFor(dir, doc, ops, o)
  assert.ok(!r.ok)
  assert.equal(r.problems[0]!.code, 'FETCH_FAILED')
  assert.ok(r.problems[0]!.message.includes('lucide:camera'))
  assert.deepEqual(await svgs(dir), [])
  await assert.rejects(readdir(join(dir, 'assets/icons/lucide')))
  assert.deepEqual(Object.keys((await readHeld(dir)).icons), [])
  fake.heal()
  assert.ok((await fetchFor(dir, doc, ops, o)).ok)
  assert.deepEqual(await svgs(dir), ['lucide/camera.svg'])
  assert.deepEqual((await readdir(join(dir, 'assets/icons/lucide'))).sort(), [
    'LICENSE',
    'camera.svg',
  ])
})

test('61 icons in one batch is RESOURCE_LIMIT_EXCEEDED; 60 are fetched', async () => {
  const { dir, doc, o } = await site()
  const many = (n: number) =>
    Array.from({ length: n }, (_, i) =>
      addIcon(`m${i}`, { name: `lucide:a${i}` }),
    )
  const r = await fetchFor(dir, doc, many(61), o)
  assert.ok(!r.ok)
  assert.equal(r.problems[0]!.code, 'RESOURCE_LIMIT_EXCEEDED')
  assert.equal(fake.hits.length, 0)
  assert.ok((await fetchFor(dir, doc, many(60), o)).ok)
  assert.equal((await svgs(dir)).length, 60)
})

test('a redirect on the iconify endpoints is refused, and an icons folder that is a link is refused', async () => {
  const a = await site()
  fake.fail('/iconify/collection', 'redirect')
  const r = await fetchFor(
    a.dir,
    a.doc,
    [addIcon('i', { name: 'lucide:camera' })],
    a.o,
  )
  assert.ok(!r.ok)
  assert.equal(r.problems[0]!.code, 'FETCH_FAILED')
  assert.equal(fake.leaked.length, 0)
  fake.heal()
  const b = await site()
  const out = join(b.dir, '..', `elsewhere-${Date.now()}`)
  await mkdir(out, { recursive: true })
  await mkdir(join(b.dir, 'assets'), { recursive: true })
  await symlink(out, join(b.dir, 'assets/icons'))
  const r2 = await fetchFor(
    b.dir,
    b.doc,
    [addIcon('i', { name: 'lucide:camera' })],
    b.o,
  )
  assert.ok(!r2.ok)
  assert.deepEqual(await readdir(out), [])
  await rm(out, { recursive: true, force: true })
})

test('a hand-written svg is held only with its LICENSE and when siteIcon accepts it', async () => {
  const { dir } = await site()
  const good =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M0 0h1"/></svg>'
  const w = async (rel: string, text: string) => {
    await mkdir(join(dir, rel, '..'), { recursive: true })
    await writeFile(join(dir, rel), text)
  }
  await w('assets/icons/mine/ok.svg', good)
  await w('assets/icons/mine/LICENSE', 'x')
  await w('assets/icons/mine/bad.svg', good.replace('<path', '<script/><path'))
  await w('assets/icons/nolic/ok.svg', good)
  assert.deepEqual(Object.keys((await readHeld(dir)).icons), ['mine:ok'])
})

test('a weight the family lacks is skipped, not refused: Lato has no 600, Lora has no 100; the weights it has are stored', async () => {
  const lato = await site()
  const a = await fetchFor(
    lato.dir,
    lato.doc,
    set({ google: 'Lato', weights: [300, 400, 600, 700] }),
    lato.o,
  )
  assert.ok(a.ok, JSON.stringify(a))
  assert.deepEqual(a.ops, set('up:lato'))
  const fl = JSON.parse(
    await readFile(join(lato.dir, 'fonts/lato/font.json'), 'utf8'),
  )
  assert.deepEqual(
    fl.files.map((f: { weight: number }) => f.weight).sort(),
    [300, 400, 700],
  )
  const lora = await site()
  const b = await fetchFor(
    lora.dir,
    lora.doc,
    set({ google: 'Lora', weights: [100, 400, 700] }),
    lora.o,
  )
  assert.ok(b.ok, JSON.stringify(b))
  const fo = JSON.parse(
    await readFile(join(lora.dir, 'fonts/lora/font.json'), 'utf8'),
  )
  assert.deepEqual(
    fo.files.map((f: { weight: number }) => f.weight).sort(),
    [400, 700],
  )
})

test('a family with none of the weights asked is still refused', async () => {
  const s = await site()
  const r = await fetchFor(
    s.dir,
    s.doc,
    set({ google: 'Lora', weights: [100, 200] }),
    s.o,
  )
  assert.equal(r.ok, false)
})

type Deferred = {
  publish?: () => Promise<unknown[]>
  settle?: (landed: boolean) => Promise<void>
}

test('two writes that read the same held family both keep their faces, whichever stores last', async () => {
  const { dir, doc, o } = await site()
  await fetchFor(dir, doc, set({ google: 'Lato', weights: [400] }), o)
  const held = (await openProject(dir)).loaded.doc!
  // both read the held 400 before either stores
  const a = (await fetchFor(
    dir,
    held,
    set({ google: 'Lato', weights: [700] }),
    o,
    true,
  )) as Deferred
  const b = (await fetchFor(
    dir,
    held,
    set({ google: 'Lato', weights: [900] }),
    o,
    true,
  )) as Deferred
  assert.deepEqual(await a.publish!(), [])
  await a.settle?.(true)
  assert.deepEqual(await b.publish!(), [])
  await b.settle?.(true)
  const f = checkSiteFont(
    JSON.parse(await readFile(join(dir, 'fonts/lato/font.json'), 'utf8')),
  )!
  assert.deepEqual(
    [...new Set(f.files.map(x => x.weight))].sort(),
    [400, 700, 900],
  )
  for (const x of f.files) await readFile(join(dir, 'fonts/lato', x.file)) // every entry has its file
})

test('a fetch for a held family adds files and entries; a file the family holds keeps its bytes and its entry', async () => {
  const { dir, doc, o } = await site()
  await fetchFor(dir, doc, set({ google: 'Amiri', weights: [400] }), o)
  const at = join(dir, 'fonts/amiri')
  // a file replaced by hand, with the range its author gave it
  await writeFile(join(at, '400.woff2'), 'wOF2 by hand')
  const j = JSON.parse(await readFile(join(at, 'font.json'), 'utf8'))
  j.files[0].range = 'U+0000-00FF, U+0600-06FF'
  await writeFile(join(at, 'font.json'), JSON.stringify(j))
  const r = await fetchFor(
    dir,
    saying(doc, 'Ελληνικά'),
    set({ google: 'Amiri', weights: [400, 700] }),
    o,
  )
  assert.ok(r.ok, JSON.stringify(r))
  assert.equal(await readFile(join(at, '400.woff2'), 'utf8'), 'wOF2 by hand')
  const f = checkSiteFont(
    JSON.parse(await readFile(join(at, 'font.json'), 'utf8')),
  )!
  assert.deepEqual(
    f.files.find(x => x.file === '400.woff2'),
    j.files[0],
  )
  assert.ok(f.files.some(x => x.weight === 700))
})

test('a held family is fetched again when an asked weight has the script only in another weight', async () => {
  const { dir, doc, o } = await site()
  const said = saying(doc, 'مرحبا')
  await fetchFor(dir, said, set({ google: 'Amiri', weights: [400] }), o)
  await fetchFor(dir, doc, set({ google: 'Amiri', weights: [700] }), o)
  const r = await fetchFor(
    dir,
    said,
    set({ google: 'Amiri', weights: [700] }),
    o,
  )
  assert.ok(r.ok, JSON.stringify(r))
  assert.ok(
    (await readdir(join(dir, 'fonts/amiri'))).includes('700-arabic.woff2'),
    `${await readdir(join(dir, 'fonts/amiri'))}`,
  )
})

test('writes to one family at the same time keep every entry in font.json', async () => {
  for (let round = 0; round < 5; round++) {
    const { dir, doc, o } = await site()
    await fetchFor(dir, doc, set({ google: 'Lato', weights: [400] }), o)
    const held = (await openProject(dir)).loaded.doc!
    const asks = [[100], [300], [700], [900]]
    const ds = (await Promise.all(
      asks.map(weights =>
        fetchFor(dir, held, set({ google: 'Lato', weights }), o, true),
      ),
    )) as Deferred[]
    // every publish reads font.json while the others are writing it
    await Promise.all(ds.map(d => d.publish!()))
    const f = checkSiteFont(
      JSON.parse(await readFile(join(dir, 'fonts/lato/font.json'), 'utf8')),
    )!
    assert.deepEqual(
      [...new Set(f.files.map(x => x.weight))].sort((a, b) => +a - +b),
      [100, 300, 400, 700, 900],
      `round ${round}`,
    )
  }
})

test("a family's lock is never taken over: the write is refused naming it, and says whether its process still runs", async () => {
  const tries = fontLock.tries
  fontLock.tries = 3
  try {
    const at = async (pid: string) => {
      const { dir, doc, o } = await site()
      await fetchFor(dir, doc, set({ google: 'Lato', weights: [400] }), o)
      const lock = join(dir, 'fonts/.lock-lato')
      await writeFile(lock, pid)
      const r = await fetchFor(
        dir,
        doc,
        set({ google: 'Lato', weights: [700] }),
        o,
      )
      assert.ok(!r.ok, JSON.stringify(r))
      const f = checkSiteFont(
        JSON.parse(await readFile(join(dir, 'fonts/lato/font.json'), 'utf8')),
      )!
      assert.deepEqual(
        f.files.map(x => x.weight),
        [400],
      )
      assert.equal(await readFile(lock, 'utf8'), pid, 'the lock stays')
      return JSON.stringify(r.problems)
    }
    const live = await at(String(process.pid))
    assert.match(live, /fonts\/\.lock-lato/)
    assert.match(live, /still running/)
    assert.doesNotMatch(live, /delete/)
    const gone = await at(String(spawnSync(process.execPath, ['-e', '0']).pid))
    assert.match(gone, /fonts\/\.lock-lato/)
    assert.match(gone, /not running.*delete the file to go on/)
    assert.match(await at('?'), /cannot be read.*delete the file to go on/)
  } finally {
    fontLock.tries = tries
  }
})

test('two writers to one family wait for each other and keep both entries', async () => {
  const tries = fontLock.tries
  fontLock.tries = 100
  try {
    const { dir, doc, o } = await site()
    await fetchFor(dir, doc, set({ google: 'Lato', weights: [400] }), o)
    const held = (await openProject(dir)).loaded.doc!
    const rs = await Promise.all(
      [[700], [900]].map(weights =>
        fetchFor(dir, held, set({ google: 'Lato', weights }), o),
      ),
    )
    for (const r of rs) assert.ok(r.ok, JSON.stringify(r))
    const f = checkSiteFont(
      JSON.parse(await readFile(join(dir, 'fonts/lato/font.json'), 'utf8')),
    )!
    assert.deepEqual(
      [...new Set(f.files.map(x => x.weight))].sort(),
      [400, 700, 900],
    )
    assert.ok(!(await readdir(join(dir, 'fonts'))).includes('.lock-lato'))
  } finally {
    fontLock.tries = tries
  }
})

test('subsetFaces accepts font-weight: 100 1000 and a 50 900 file', () => {
  const css = `/* latin */\n@font-face {\n  font-family: 'X';\n  font-style: normal;\n  font-weight: 100 1000;\n  src: url(https://fonts.gstatic.com/s/x/v1/a.woff2) format('woff2');\n}\n`
  const faces = subsetFaces(
    css,
    'https://fonts.gstatic.com/s/x/',
    new Set(['latin']),
  )
  assert.ok(Array.isArray(faces))
  assert.deepEqual([faces[0]!.lo, faces[0]!.hi], [100, 1000])
})

test('two concurrent fetches of a new family both succeed and keep the union of the faces in one font.json', async () => {
  const { dir, doc, o } = await site()
  const slug = join(dir, 'fonts/roboto-slab')
  // hold both writers at the rename of the family's folder, each having seen no family: one wins, the other must merge
  let arrived = 0
  let release!: () => void
  const both = new Promise<void>(r => (release = r))
  const real = fsp.rename
  const gate = mock.method(fsp, 'rename', async (from: string, to: string) => {
    if (to === slug) {
      if (++arrived === 2) release()
      await both
    }
    return real(from, to)
  })
  syncBuiltinESMExports()
  try {
    const rs = await Promise.all([
      fetchFor(dir, doc, set(slab()), o),
      fetchFor(dir, doc, set(slab({ italic: true })), o),
    ])
    for (const r of rs) assert.ok(r.ok, JSON.stringify(r))
    assert.equal(arrived, 2, 'both reached the rename')
  } finally {
    gate.mock.restore()
    syncBuiltinESMExports()
  }
  const f = checkSiteFont(
    JSON.parse(await readFile(join(slug, 'font.json'), 'utf8')),
  )!
  assert.deepEqual(f.files.map(x => x.file).sort(), [
    '400-700-italic.woff2',
    '400-700.woff2',
  ])
  assert.deepEqual((await readdir(slug)).sort(), [
    '400-700-italic.woff2',
    '400-700.woff2',
    'LICENSE',
    'font.json',
  ])
  assert.deepEqual(await fontsDir(dir), ['roboto-slab'])
})

/** Windows refuses a directory rename onto an existing one with EPERM where POSIX says ENOTEMPTY. The first rename onto `slug` runs `before`, then fails EPERM. */
const eperm = (slug: string, before: () => Promise<unknown>) => {
  const real = fsp.rename
  let seen = false
  const gate = mock.method(fsp, 'rename', async (from: string, to: string) => {
    if (to === slug && !seen) {
      seen = true
      await before()
      throw Object.assign(new Error('EPERM'), { code: 'EPERM' })
    }
    return real(from, to)
  })
  syncBuiltinESMExports()
  return () => {
    gate.mock.restore()
    syncBuiltinESMExports()
  }
}

test('a rename that fails EPERM onto an existing family folder merges like ENOTEMPTY', async () => {
  const { dir, doc, o } = await site()
  const slug = join(dir, 'fonts/roboto-slab')
  // the second writer saw no family; the first stores it before the second's rename, which Windows then refuses
  const restore = eperm(slug, async () => {
    const w = await fetchFor(dir, doc, set(slab({ italic: true })), o)
    assert.ok(w.ok, JSON.stringify(w))
  })
  try {
    const r = await fetchFor(dir, doc, set(slab()), o)
    assert.ok(r.ok, JSON.stringify(r))
  } finally {
    restore()
  }
  assert.deepEqual((await readdir(slug)).sort(), [
    '400-700-italic.woff2',
    '400-700.woff2',
    'LICENSE',
    'font.json',
  ])
})

test('EPERM when the folder is absent still throws', async () => {
  const { dir, doc, o } = await site()
  const restore = eperm(join(dir, 'fonts/roboto-slab'), async () => {})
  try {
    const r = await fetchFor(dir, doc, set(slab()), o)
    assert.ok(
      !r.ok &&
        /FETCH_FAILED/.test(JSON.stringify(r)) &&
        /EPERM/.test(JSON.stringify(r)),
      JSON.stringify(r),
    )
  } finally {
    restore()
  }
})

test('re-fetching a held static family as variable adds no overlapping faces', async () => {
  const { dir, doc, o } = await site()
  await fetchFor(dir, doc, set(slab()), o)
  const at = join(dir, 'fonts/roboto-slab')
  // a family held as two static files, as a hand-made folder or an older fetch left it
  const j = JSON.parse(await readFile(join(at, 'font.json'), 'utf8'))
  j.files = [400, 700].map(w => ({
    weight: w,
    style: 'normal',
    file: `${w}.woff2`,
  }))
  for (const w of [400, 700]) await writeFile(join(at, `${w}.woff2`), 'wOF2')
  await rm(join(at, '400-700.woff2'))
  await writeFile(join(at, 'font.json'), JSON.stringify(j))
  const r = await fetchFor(dir, doc, set(slab({ weights: [300] })), o)
  assert.ok(r.ok, JSON.stringify(r))
  const f = checkSiteFont(
    JSON.parse(await readFile(join(at, 'font.json'), 'utf8')),
  )!
  assert.deepEqual(
    f.files.map(x => x.weight),
    [[300, 700]],
  )
})

test('ENOTEMPTY or EEXIST when fonts/<slug> became a symlink refuses and writes nothing outside fonts/', async () => {
  for (const errCode of ['ENOTEMPTY', 'EEXIST'] as const) {
    const { dir, doc, o } = await site()
    const outside = await mkdtemp(join(tmpdir(), 'culm-font-link-'))
    const slug = join(dir, 'fonts/roboto-slab')
    const real = fsp.rename
    let seen = false
    const gate = mock.method(
      fsp,
      'rename',
      async (from: string, to: string) => {
        if (to === slug && !seen) {
          seen = true
          await symlink(outside, slug)
          throw Object.assign(new Error(errCode), { code: errCode })
        }
        return real(from, to)
      },
    )
    syncBuiltinESMExports()
    try {
      const r = await fetchFor(dir, doc, set(slab()), o)
      assert.equal(r.ok, false, errCode)
      assert.match(JSON.stringify(r), /is not a plain folder/, errCode)
      assert.deepEqual(await readdir(outside), [], errCode)
    } finally {
      gate.mock.restore()
      syncBuiltinESMExports()
      await rm(outside, { recursive: true, force: true })
    }
  }
})

test('a font lock holder whose lock file was replaced by a successor does not remove the successor lock', async () => {
  const { dir, doc, o } = await site()
  await fetchFor(dir, doc, set({ google: 'Lato', weights: [400] }), o)
  const held = (await openProject(dir)).loaded.doc!
  const lockPath = join(dir, 'fonts/.lock-lato')
  const successor = `${process.pid}:successor-token`
  const realReaddir = fsp.readdir
  let swapped = false
  const hook = mock.method(
    fsp,
    'readdir',
    async (...a: Parameters<typeof realReaddir>) => {
      const res = await realReaddir(...a)
      if (!swapped && String(a[0]) === join(dir, 'fonts/lato')) {
        const heldLock = await readFile(lockPath, 'utf8').catch(() => undefined)
        if (heldLock !== undefined) {
          swapped = true
          // lock is held while merging LICENSE/woff2; simulate an operator clearing it and a successor taking it
          assert.match(heldLock, new RegExp(`^${process.pid}:`))
          await writeFile(lockPath, successor)
        }
      }
      return res
    },
  )
  syncBuiltinESMExports()
  try {
    const r = await fetchFor(
      dir,
      held,
      set({ google: 'Lato', weights: [700] }),
      o,
    )
    assert.ok(r.ok, JSON.stringify(r))
  } finally {
    hook.mock.restore()
    syncBuiltinESMExports()
  }
  assert.equal(swapped, true)
  assert.equal(await readFile(lockPath, 'utf8'), successor)
})

test('a store failure on the second family in a multi-family batch blames that family and its op', async () => {
  const { dir, doc, o } = await site()
  const outside = await mkdtemp(join(tmpdir(), 'culm-font-second-'))
  try {
    await mkdir(join(dir, 'fonts'), { recursive: true })
    await symlink(outside, join(dir, 'fonts/lato'))
    const r = await fetchFor(
      dir,
      doc,
      [
        { op: 'setFonts', fonts: [{ google: 'Roboto Slab', weights: [400] }] },
        { op: 'setFonts', fonts: [{ google: 'Lato', weights: [400] }] },
      ],
      o,
    )
    assert.equal(r.ok, false)
    assert.equal(r.problems[0]?.code, 'FETCH_FAILED')
    assert.match(r.problems[0]!.message, /"Lato"/)
    assert.doesNotMatch(r.problems[0]!.message, /"Roboto Slab"/)
    assert.equal(r.problems[0]?.op, 1)
  } finally {
    await rm(outside, { recursive: true, force: true })
  }
})

test('a batch with no Google font requests skips the text-usage search while keeping held checks, component icons, images and offline parity', async () => {
  const { dir, doc: d0, o } = await site()
  assert.ok((await fetchFor(dir, d0, set(slab()), o)).ok)
  await writeFile(
    join(dir, 'data/items.json'),
    JSON.stringify({ fields: { title: 'text' }, rows: [{ title: 'Привет' }] }),
  )
  const doc = structuredClone(d0)
  let textReads = 0
  let metaReads = 0
  let rowReads = 0
  const saidNode = { id: 'said', kind: 'text', name: 'said', slot: {} }
  Object.defineProperty(saidNode, 'props', {
    enumerable: true,
    get() {
      textReads++
      return { runs: [{ text: 'Привет' }] }
    },
  })
  doc.pages[0]!.root.children = [
    ...(doc.pages[0]!.root.children ?? []),
    saidNode as never,
  ]
  Object.defineProperty(doc.pages[0]!, 'navLabel', {
    enumerable: true,
    get() {
      metaReads++
      return 'Новости'
    },
  })
  const part = (id: string, kind: string, more: object) =>
    ({ id, kind, name: id, slot: {}, ...more }) as never
  doc.components = [
    {
      id: 'act',
      name: 'Act',
      root: part('top', 'row', {
        children: [
          part('go', 'button', {
            props: { label: 'Go' },
            showIf: { from: 'item', field: 'open' },
          }),
        ],
      }),
      props: [
        {
          key: 'picture',
          label: 'picture',
          type: 'text',
          part: 'go',
          field: 'icon',
        },
      ],
      variants: [],
    },
  ]
  const realReadFile = fsp.readFile
  const readSpy = mock.method(
    fsp,
    'readFile',
    async (...a: Parameters<typeof realReadFile>) => {
      if (String(a[0]).endsWith('items.json')) rowReads++
      return realReadFile(...a)
    },
  )
  syncBuiltinESMExports()
  try {
    fake.hits.length = 0
    const heldOp = set('up:roboto-slab')
    const rHeld = await fetchFor(dir, doc, heldOp, o)
    assert.ok(rHeld.ok, JSON.stringify(rHeld))
    assert.deepEqual(rHeld.ops, heldOp)
    assert.deepEqual([textReads, metaReads, rowReads], [0, 0, 0])
    assert.deepEqual(fake.hits, [])

    const useIcon = [
      {
        op: 'add',
        tree: T,
        parent: 'homeroot',
        index: 0,
        node: {
          id: 'u1',
          kind: 'instance',
          component: 'act',
          set: { picture: 'lucide:camera' },
        },
      },
    ]
    const rIcon = await fetchFor(dir, doc, useIcon, o)
    assert.ok(rIcon.ok, JSON.stringify(rIcon))
    assert.deepEqual([textReads, metaReads, rowReads], [0, 0, 0])
    assert.deepEqual(Object.keys((await readHeld(dir)).icons), [
      'lucide:camera',
    ])

    fake.hits.length = 0
    const rHeldIcon = await fetchFor(dir, doc, useIcon, o, true)
    assert.ok(rHeldIcon.ok, JSON.stringify(rHeldIcon))
    assert.equal(rHeldIcon.publish, undefined)
    assert.deepEqual([textReads, metaReads, rowReads], [0, 0, 0])
    assert.deepEqual(fake.hits, [])

    const rImg = await fetchFor(
      dir,
      doc,
      [
        {
          op: 'add',
          tree: T,
          parent: 'homeroot',
          index: 0,
          node: {
            id: 'im1',
            kind: 'image',
            props: { generate: 'a quiet harbor' },
          },
        },
      ],
      { ...o, offline: true },
    )
    assert.equal(rImg.ok, false)
    assert.equal(rImg.problems[0]?.code, 'FETCH_FAILED')
    assert.deepEqual([textReads, metaReads, rowReads], [0, 0, 0])

    fake.hits.length = 0
    const rOff = await fetchFor(dir, doc, set(slab()), { ...o, offline: true })
    assert.ok(rOff.ok, JSON.stringify(rOff))
    assert.deepEqual(fake.hits, [])

    textReads = 0
    metaReads = 0
    rowReads = 0
    fake.hits.length = 0
    const rFont = await fetchFor(dir, doc, set(slab()), o)
    assert.ok(rFont.ok, JSON.stringify(rFont))
    assert.ok(textReads > 0 && metaReads > 0 && rowReads > 0)
    assert.ok(
      (await readdir(join(dir, 'fonts/roboto-slab'))).some(f =>
        /cyrillic/.test(f),
      ),
    )
  } finally {
    readSpy.mock.restore()
    syncBuiltinESMExports()
  }
})
