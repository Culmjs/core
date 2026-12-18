import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import {
  chmod,
  mkdir,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises'
import { join } from 'node:path'
import { parse } from 'jsonc-parser'
import { compileSite } from '@culmjs/core'
import { apply, type Op, type SiteStore } from '@culmjs/core/ops'
import { copyFixture } from '../fixtures.ts'
import { fileStore } from '../../src/folder/store.ts'
import { edit } from '../cuj/kit.ts'
import { openProject } from '../../src/folder/project.ts'
import { buildSite } from '../../src/build/bundle.ts'
import { folderMcpOptions } from '../../src/cli/main.ts'
import { createMcpServer } from '../../src/mcp/server.ts'
import { startFake } from '../fakeSources.ts'
import { connectClient, files, serve } from './serve.ts'

const home = { page: 'home' }

test('CUJ 1 on a folder', async () => {
  const dir = await copyFixture('site-basic')
  // start: no header block and no children on the home page
  const site = await readFile(join(dir, 'site.json'), 'utf8')
  await writeFile(
    join(dir, 'site.json'),
    site.replace(
      '"header": { "block": "top" }',
      '"header": { "id": "hdr", "kind": "row", "name": "Header" }',
    ),
  )
  const homeText = await readFile(join(dir, 'pages/home.json'), 'utf8')
  const emptied = homeText.replace(
    /"children": \[[^]*\]\s*\}\s*\}\s*$/,
    '"children": []\n  }\n}\n',
  )
  assert.notEqual(emptied, homeText)
  await writeFile(join(dir, 'pages/home.json'), emptied)

  const { call } = await serve(dir)
  const d = await call('describe')
  const n = d.json.revision as number
  assert.equal(d.json.folder, true)

  const blocks = await call('catalogue', { what: 'blocks' })
  assert.equal(blocks.error, false)
  for (const b of ['top', 'hero', 'cards'])
    assert.ok(JSON.stringify(blocks.json).includes(`"${b}"`), b)
  const sources = await call('catalogue', { what: 'sources' })
  assert.ok(JSON.stringify(sources.json).includes('"menu"'))

  const ops = [
    {
      op: 'insertBlock',
      tree: 'header',
      parent: 'hdr',
      index: 0,
      block: 'top',
      look: 'plain',
      id: 'top1',
    },
    {
      op: 'insertBlock',
      tree: home,
      parent: 'homeroot',
      index: 0,
      block: 'hero',
      look: 'plain',
      id: 'hero1',
      settings: { title: 'Fresh bread' },
    },
    {
      op: 'insertBlock',
      tree: home,
      parent: 'homeroot',
      index: 1,
      block: 'cards',
      look: 'plain',
      id: 'grid1',
      settings: { heading: 'Our menu' },
    },
    {
      op: 'bindData',
      tree: home,
      id: 'grid1.list',
      repeat: { source: 'menu', max: 4 },
    },
  ]
  const planned = await call('plan', { baseRevision: n, ops })
  assert.equal(planned.error, false, JSON.stringify(planned.json))
  const applied = await call('apply', { baseRevision: n, key: 'cuj1', ops })
  assert.equal(applied.error, false, JSON.stringify(applied.json))
  assert.equal(applied.json.revision, n + 1)
  const roots = applied.json.roots as string[]
  for (const r of ['header:top1', 'home:hero1', 'home:grid1'])
    assert.ok(roots.includes(r), `roots: ${r}`)
  const made = await call('diff', { from: n, to: n + 1 })
  const created = made.json.trees.flatMap(
    (x: { tree: unknown; added: string[] }) =>
      x.added.map(id => ({ tree: x.tree, id })),
  ) as { tree: unknown; id: string }[]

  // the files: the header in site.json, the two blocks in home.json, each with a written id
  const onDisk = await files(dir)
  const header = parse(onDisk['site.json']!).header.children[0]
  const kids = parse(onDisk['pages/home.json']!).root.children
  assert.equal(kids.length, 2)
  for (const k of [header, ...kids]) {
    assert.equal(typeof k.id, 'string', JSON.stringify(k))
    assert.ok(typeof k.block === 'string' || typeof k.kind === 'string')
  }
  assert.deepEqual(
    [header.id, ...kids.map((k: { id: string }) => k.id)],
    ['top1', 'hero1', 'grid1'],
  )

  // the folder as it is now compiles within every ceiling, with the base script only
  const now = await openProject(dir)
  assert.deepEqual(now.loaded.problems, [])
  const compiled = compileSite(now.loaded.doc!, {
    registry: now.registry,
    data: now.loaded.data,
    links: now.links,
  })
  assert.deepEqual(compiled.problems, [])
  assert.deepEqual(
    compiled.manifest.scripts.map(s => s.name),
    ['base'],
  )
  const page = compiled.files.find(f => f.path === 'index.html')!.content
  for (const name of ['Sourdough', 'Croissant', 'Cinnamon bun', 'Lemon cake'])
    assert.ok(page.includes(name), name)

  // every created id is read back, and a second batch against the new revision is accepted
  for (const c of created) {
    const r = await call('read', { what: 'node', tree: c.tree, id: c.id })
    assert.equal(r.error, false, `${c.id}: ${JSON.stringify(r.json)}`)
  }
  const second = await call('apply', {
    baseRevision: n + 1,
    key: 'cuj1b',
    ops: [
      {
        op: 'setText',
        tree: home,
        id: 'hero1.title',
        text: 'Warm from the oven',
      },
      { op: 'setText', tree: home, id: 'grid1.heading', text: 'Today' },
    ],
  })
  assert.equal(second.error, false, JSON.stringify(second.json))
  assert.equal(second.json.revision, n + 2)
})

test('CUJ 2 on a folder', async () => {
  const dir = await copyFixture('site-basic')
  const { call, project } = await serve(dir)
  const cid = project.loaded.doc!.components![0]!.id
  const n = (await call('describe')).json.revision as number
  const before = await files(dir)

  const ops = [
    { op: 'addPage', title: 'News', slug: '/news', page: 'news', inMenu: true },
    {
      op: 'setText',
      tree: { component: cid },
      id: 'heading',
      text: 'Visit us today',
    },
  ]
  const first = await call('apply', { baseRevision: n, key: 'cuj2', ops })
  assert.equal(first.error, false, JSON.stringify(first.json))
  assert.equal(first.json.revision, n + 1)
  assert.deepEqual([...first.json.pages].sort(), [
    'about',
    'home',
    'menu',
    'news',
  ])
  assert.ok(first.json.changed.some((c: string) => c.endsWith(':heading')))

  // diff: the menu entry is a site-level change; the trees are the new page and the component only
  const diff = await call('diff', { from: n })
  assert.equal(diff.error, false)
  assert.deepEqual(diff.json.site, ['pages.news'])
  assert.deepEqual([...diff.json.pages].sort(), [
    'about',
    'home',
    'menu',
    'news',
  ])
  const touched = diff.json.trees.flatMap(
    (t: {
      added: string[]
      removed: string[]
      moved: string[]
      changed: { id: string }[]
    }) => [...t.added, ...t.removed, ...t.moved, ...t.changed.map(c => c.id)],
  )
  assert.deepEqual(touched.sort(), ['heading', 'n1'])
  assert.deepEqual(
    diff.json.trees.map((t: { tree: unknown }) => t.tree),
    [{ page: 'news' }, { component: cid }],
  )
  assert.deepEqual(
    diff.json.trees[1].changed.map((c: { id: string }) => c.id),
    ['heading'],
  )

  // the files: the page is new, the piece changed, the three pages that use it are untouched
  const after1 = await files(dir)
  assert.ok('pages/news.json' in after1)
  assert.notEqual(
    after1['pieces/visit-card.json'],
    before['pieces/visit-card.json'],
  )
  for (const f of ['pages/home.json', 'pages/menu.json', 'pages/about.json'])
    assert.equal(after1[f], before[f], f)

  // a second client, still at N, is refused and the files stay as they are
  const other = await serve(dir)
  const late = await other.call('apply', {
    baseRevision: n,
    key: 'late',
    ops: [{ op: 'setText', tree: home, id: 'intro', text: 'Late' }],
  })
  assert.equal(late.error, true)
  assert.equal(late.json.problems[0].code, 'REVISION_CONFLICT')
  assert.deepEqual(await files(dir), after1)

  // restore to N: revision N+2, every file as at N
  const restored = await call('restore', {
    to: n,
    baseRevision: n + 1,
    key: 'back',
  })
  assert.equal(restored.error, false, JSON.stringify(restored.json))
  assert.equal(restored.json.revision, n + 2)
  assert.deepEqual(await files(dir), before)
})

// ---- fetched fonts (a local fake of the Google Fonts endpoints; no network)
const fake = await startFake()
after(() => fake.close())
// a request to anything but this machine fails here, so no test in the file can depend on the network
const realFetch = globalThis.fetch
globalThis.fetch = (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input))
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname))
    return Promise.reject(new Error(`a unit test reached the network: ${url}`))
  return realFetch(input, init)
}
after(() => {
  globalThis.fetch = realFetch
})
const slabOps = (look: Record<string, unknown>, extra: object = {}) => [
  { op: 'setFonts', fonts: [{ google: 'Roboto Slab', ...extra }] },
  { op: 'setLook', look: { ...look, headingFont: 'up:roboto-slab' } },
]
const isDir = (p: string) =>
  stat(p).then(
    s => s.isDirectory(),
    () => false,
  )

test('apply with a google font commits up:roboto-slab; plan with the same batch fetches and commits nothing', async () => {
  const dir = await copyFixture('site-basic')
  const { call, project } = await serve(dir, undefined, { hosts: fake.hosts })
  const look = project.loaded.doc!.look as unknown as Record<string, unknown>
  const n = (await call('describe')).json.revision as number
  const planned = await call('plan', { baseRevision: n, ops: slabOps(look) })
  assert.equal(planned.error, false, JSON.stringify(planned.json))
  assert.equal((await call('describe')).json.revision, n)
  assert.ok(await isDir(join(dir, 'fonts/roboto-slab')))
  assert.ok(!(await readFile(join(dir, 'site.json'), 'utf8')).includes('up:'))
  const r = await call('apply', {
    baseRevision: n,
    key: 'f1',
    ops: slabOps(look),
  })
  assert.equal(r.error, false, JSON.stringify(r.json))
  const site = parse(await readFile(join(dir, 'site.json'), 'utf8'))
  assert.deepEqual(site.fonts, ['up:roboto-slab'])
  assert.equal(site.look.headingFont, 'up:roboto-slab')
})

test('write theme with a bare family name fetches it from Google on a folder site, and build is ok', async () => {
  const dir = await copyFixture('site-basic')
  const { call } = await serve(dir, undefined, { hosts: fake.hosts })
  const n = (await call('describe')).json.revision as number
  const w = await call('write', {
    baseRevision: n,
    theme: { headingFont: 'Lato' },
  })
  assert.equal(w.error, false, JSON.stringify(w.json))
  assert.ok(await isDir(join(dir, 'fonts/lato')))
  assert.ok((await readFile(join(dir, 'fonts/lato/font.json'), 'utf8')).length)
  const b = await call('build')
  assert.equal(b.error, false, JSON.stringify(b.json))
})

test('write theme with a bare labelFont fetches it too, and the site fonts name it', async () => {
  const dir = await copyFixture('site-basic')
  const { call } = await serve(dir, undefined, { hosts: fake.hosts })
  const n = (await call('describe')).json.revision as number
  const w = await call('write', {
    baseRevision: n,
    theme: { labelFont: 'Lato' },
  })
  assert.equal(w.error, false, JSON.stringify(w.json))
  assert.ok(await isDir(join(dir, 'fonts/lato')))
  const site = parse(await readFile(join(dir, 'site.json'), 'utf8'))
  assert.equal(site.look.labelFont, 'up:lato')
  assert.ok(site.fonts.includes('up:lato'), JSON.stringify(site.fonts))
  const b = await call('build')
  assert.equal(b.error, false, JSON.stringify(b.json))
})

test('a replaced up: font leaves the site fonts, and its files stay for a restore; one a node still names stays', async () => {
  const dir = await copyFixture('site-basic')
  const { call } = await serve(dir, undefined, { hosts: fake.hosts })
  const fontsOf = async () =>
    parse(await readFile(join(dir, 'site.json'), 'utf8')).fonts as string[]
  let n = (await call('describe')).json.revision as number
  const a = await call('write', {
    baseRevision: n,
    theme: { headingFont: 'Roboto Slab' },
  })
  assert.equal(a.error, false, JSON.stringify(a.json))
  assert.deepEqual(await fontsOf(), ['up:roboto-slab', 'sys:serif', 'sys:sans'])
  n = a.json.revision
  const b = await call('write', {
    baseRevision: n,
    theme: { headingFont: 'Lato' },
  })
  assert.equal(b.error, false, JSON.stringify(b.json))
  const now = await fontsOf()
  assert.ok(now.includes('up:lato'), JSON.stringify(now))
  assert.ok(!now.includes('up:roboto-slab'), JSON.stringify(now))
  assert.ok(now.includes('sys:sans'), 'a font still named stays')
  // the files are the history's: a restore to before needs them
  assert.ok(await isDir(join(dir, 'fonts/roboto-slab')))
  const back = await call('restore', {
    to: n,
    baseRevision: b.json.revision,
    key: 'rb',
  })
  assert.equal(back.error, false, JSON.stringify(back.json))
  assert.ok((await fontsOf()).includes('up:roboto-slab'))
  // a node that still names the old font keeps it listed
  const put = await call('write', {
    baseRevision: back.json.revision,
    page: 'home',
    ops: [
      {
        op: 'insert',
        node: {
          kind: 'text',
          id: 'slabbed',
          props: { runs: [{ text: 'Slab' }] },
          style: { font: 'up:roboto-slab' },
        },
      },
    ],
  })
  assert.equal(put.error, false, JSON.stringify(put.json))
  const c = await call('write', {
    baseRevision: put.json.revision,
    theme: { headingFont: 'Lato' },
  })
  assert.equal(c.error, false, JSON.stringify(c.json))
  assert.ok((await fontsOf()).includes('up:roboto-slab'))
})

test('a failed fetch leaves the revision as it was, and the retry against a healthy fake succeeds', async () => {
  const dir = await copyFixture('site-basic')
  const { call, project } = await serve(dir, undefined, { hosts: fake.hosts })
  const look = project.loaded.doc!.look as unknown as Record<string, unknown>
  const n = (await call('describe')).json.revision as number
  const before = await files(dir)
  fake.fail('/gh/ofl/robotoslab/OFL.txt', 'drop')
  const bad = await call('apply', {
    baseRevision: n,
    key: 'f2',
    ops: slabOps(look),
  })
  assert.equal(bad.error, true)
  assert.equal(bad.json.problems[0].code, 'FETCH_FAILED')
  assert.equal((await call('describe')).json.revision, n)
  assert.deepEqual(await files(dir), before)
  assert.ok(!(await isDir(join(dir, 'fonts'))))
  fake.heal()
  const ok = await call('apply', {
    baseRevision: n,
    key: 'f2',
    ops: slabOps(look),
  })
  assert.equal(ok.error, false, JSON.stringify(ok.json))
  assert.equal(ok.json.revision, n + 1)
})

test('apply, restore to before, apply 400 and 700: restore keeps the files, build has no problem', async () => {
  const dir = await copyFixture('site-basic')
  const { call, project } = await serve(dir, undefined, { hosts: fake.hosts })
  const look = project.loaded.doc!.look as unknown as Record<string, unknown>
  const n = (await call('describe')).json.revision as number
  const a = await call('apply', {
    baseRevision: n,
    key: 'r1',
    ops: slabOps(look, { weights: [400] }),
  })
  assert.equal(a.error, false, JSON.stringify(a.json))
  const back = await call('restore', { to: n, baseRevision: n + 1, key: 'r2' })
  assert.equal(back.error, false, JSON.stringify(back.json))
  assert.deepEqual(
    await readdir(join(dir, 'fonts/roboto-slab')),
    ['400.woff2', 'LICENSE', 'font.json'].sort(),
  )
  fake.hits.length = 0
  const b = await call('apply', {
    baseRevision: n + 2,
    key: 'r3',
    ops: slabOps(look),
  })
  assert.equal(b.error, false, JSON.stringify(b.json))
  assert.match(
    fake.hits.find(h => h.startsWith('/css2'))!,
    /wght@0,400;0,700/,
  )
  // a fetch only adds: the 400 file of the first apply stays beside the wider one
  assert.ok(
    (await readdir(join(dir, 'fonts/roboto-slab'))).includes('400-700.woff2'),
  )
  assert.deepEqual(await readdir(join(dir, 'fonts')), ['roboto-slab'])
  const built = await buildSite(await openProject(dir))
  assert.ok(built.ok, JSON.stringify(built))
})

test('a server with no fetch hook refuses a {google} entry with the folder-site sentence', async () => {
  const dir = await copyFixture('site-basic')
  const project = await openProject(dir)
  const call = await connectClient(
    createMcpServer(
      Object.assign(await folderMcpOptions(dir, project), {
        fetch: undefined,
      }),
    ),
  )
  const n = (await call('describe')).json.revision as number
  const r = await call('apply', {
    baseRevision: n,
    key: 'nf',
    ops: [{ op: 'setFonts', fonts: [{ google: 'Roboto Slab' }] }],
  })
  assert.equal(r.error, true)
  assert.match(
    JSON.stringify(r.json),
    /a folder site names a Google family as \{google\}/,
  )
  assert.ok(!(await isDir(join(dir, 'fonts'))))
})

test('a write or an apply after a hand edit is refused, a blind resend is refused too, and a resend after describe commits', async () => {
  const dir = await copyFixture('site-basic')
  const options = await folderMcpOptions(
    dir,
    await openProject(dir),
    undefined,
    undefined,
    { local: true },
  )
  const call = await connectClient(
    createMcpServer({ ...options, jsonOps: true }),
  )
  const insert = (id: string) => ({
    page: 'home',
    ops: [{ op: 'insert', node: { kind: 'text', id, text: id } }],
  })
  const first = await call('write', {
    baseRevision: (await call('describe')).json.revision,
    ...insert('one'),
  })
  assert.equal(first.error, false, JSON.stringify(first.json))
  const n = first.json.revision as number
  const about = join(dir, 'pages/about.json')
  const hand = async (title: string) =>
    writeFile(
      about,
      (await readFile(about, 'utf8')).replace(
        /"title": "[^"]*"/,
        `"title": "${title}"`,
      ),
    )
  await hand('By hand')
  const lost = await call('write', { baseRevision: n, ...insert('two') })
  assert.equal(lost.error, true)
  assert.equal(lost.json.problems[0].code, 'REVISION_CONFLICT')
  assert.equal(lost.json.problems[0].path, 'baseRevision')
  assert.equal(lost.json.problems[0].revision, n + 1)
  assert.ok(
    lost.json.problems[0].message.includes(`revision ${n + 1}`),
    lost.json.problems[0].message,
  )
  const revisions = join(dir, '.culm/revisions')
  const held = (await readdir(revisions)).length
  const blind = await call('write', {
    baseRevision: lost.json.problems[0].revision,
    ...insert('two'),
  })
  assert.equal(blind.error, true, JSON.stringify(blind.json))
  assert.equal(blind.json.problems[0].code, 'REVISION_CONFLICT')
  assert.match(await readFile(about, 'utf8'), /By hand/)
  assert.equal((await readdir(revisions)).length, held)
  const read = await call('describe')
  assert.equal(read.json.revision, n + 1)
  const again = await call('write', { baseRevision: n + 1, ...insert('two') })
  assert.equal(again.error, false, JSON.stringify(again.json))
  assert.equal(again.json.revision, n + 2)
  assert.match(await readFile(about, 'utf8'), /By hand/)
  for (const r of [lost, blind])
    assert.ok(
      !JSON.stringify(r.json).includes('send the same write'),
      JSON.stringify(r.json),
    )

  // the operation tools of the general server say the same
  const full = await connectClient(createMcpServer(options))
  await hand('By hand again')
  const ops = [{ op: 'setText', tree: home, id: 'intro', text: 'Late' }]
  const late = await full('apply', { baseRevision: n + 2, key: 'late', ops })
  assert.equal(late.error, true)
  assert.deepEqual(late.json.problems, [
    {
      code: 'REVISION_CONFLICT',
      message: `The site is at revision ${n + 3}. Nothing was written; read it again (describe or find), then send the write from revision ${n + 3}.`,
      path: 'baseRevision',
    },
  ])
})

test('the tools marked read-only leave the folder as it was, .culm/ included', async t => {
  const dir = await copyFixture('site-basic')
  const { call } = await serve(dir)
  const n = (await call('describe')).json.revision as number
  const ops = [{ op: 'setText', tree: home, id: 'intro', text: 'Changed' }]
  const first = await call('apply', { baseRevision: n, key: 'one', ops })
  assert.equal(first.error, false, JSON.stringify(first.json))
  /** Every file under the folder with its bytes and the time it was last written. */
  const tree = async (rel = ''): Promise<Record<string, string>> => {
    const out: Record<string, string> = {}
    for (const e of await readdir(join(dir, rel), { withFileTypes: true })) {
      const p = rel ? `${rel}/${e.name}` : e.name
      if (e.isDirectory()) Object.assign(out, await tree(p))
      else
        out[p] =
          `${(await stat(join(dir, p))).mtimeMs} ${(await readFile(join(dir, p))).toString('base64')}`
    }
    return out
  }
  const before = await tree()
  assert.ok(Object.keys(before).some(p => p.startsWith('.culm/')))
  for (const [name, args] of [
    ['describe', {}],
    ['read', { what: 'site' }],
    ['read', { what: 'page', page: 'home' }],
    ['find', { text: 'Changed' }],
    ['catalogue', { what: 'kinds' }],
    ['diff', { from: n }],
    ['measure', { pages: ['home'] }],
  ] as const) {
    const r = await call(name, args)
    if (
      name === 'measure' &&
      /No Chrome or Chromium/.test(JSON.stringify(r.json))
    )
      t.diagnostic('no Chrome here: measure was not run')
    else assert.equal(r.error, false, `${name} ${JSON.stringify(r.json)}`)
  }
  assert.deepEqual(await tree(), before)
})

test('measure refuses an up: font that the folder does not hold, as build does', async () => {
  const dir = await copyFixture('site-basic')
  const p = join(dir, 'site.json')
  const t = await readFile(p, 'utf8')
  const next = t
    .replace(/"headingFont": "[^"]*"/, '"headingFont": "up:lato"')
    .replace(/"fonts": \[/, '"fonts": ["up:lato", ')
  assert.notEqual(next, t)
  await writeFile(p, next)
  const { call } = await serve(dir)
  const r = await call('measure', { pages: ['home'] })
  assert.equal(r.error, true, JSON.stringify(r.json))
  assert.match(
    JSON.stringify(r.json.problems),
    /The font \\"up:lato\\" is not held/,
  )
})

test('apply with a stale base revision is REVISION_CONFLICT and fetches nothing', async () => {
  const dir = await copyFixture('site-basic')
  const { call } = await serve(dir, undefined, { hosts: fake.hosts })
  const n = (await call('describe')).json.revision as number
  fake.hits.length = 0
  const r = await call('apply', {
    baseRevision: n + 5,
    key: 'stale',
    ops: [{ op: 'setFonts', fonts: [{ google: 'Roboto Slab' }] }],
  })
  assert.equal(r.error, true)
  assert.equal(r.json.problems[0].code, 'REVISION_CONFLICT')
  assert.deepEqual(fake.hits, [])
})

test('the same apply retried with the same key after commit returns the original result, and a stale revision with a new key is still a conflict', async () => {
  const dir = await copyFixture('site-basic')
  const { call } = await serve(dir, undefined, { hosts: fake.hosts })
  const n = (await call('describe')).json.revision as number
  const ops = [{ op: 'setFonts', fonts: [{ google: 'Roboto Slab' }] }]
  const first = await call('apply', { baseRevision: n, key: 'again', ops })
  assert.equal(first.error, false, JSON.stringify(first.json))
  fake.hits.length = 0
  const retry = await call('apply', { baseRevision: n, key: 'again', ops })
  assert.equal(retry.error, false, JSON.stringify(retry.json))
  assert.deepEqual(retry.json, first.json)
  assert.deepEqual(fake.hits, [])
  const stale = await call('apply', { baseRevision: n, key: 'other', ops })
  assert.equal(stale.error, true)
  assert.equal(stale.json.problems[0].code, 'REVISION_CONFLICT')
  assert.deepEqual(fake.hits, [])
})

test('a seen key with different ops that name a new font makes no fetch and is refused; a true retry still replays with no fetch', async () => {
  const dir = await copyFixture('site-basic')
  const { call } = await serve(dir, undefined, { hosts: fake.hosts })
  const n = (await call('describe')).json.revision as number
  const slab = [{ op: 'setFonts', fonts: [{ google: 'Roboto Slab' }] }]
  const first = await call('apply', { baseRevision: n, key: 'seen', ops: slab })
  assert.equal(first.error, false, JSON.stringify(first.json))
  fake.hits.length = 0
  const other = [
    { op: 'setFonts', fonts: [{ google: 'Mono Only', weights: [400] }] },
  ]
  const r = await call('apply', { baseRevision: n, key: 'seen', ops: other })
  assert.equal(r.error, true)
  assert.match(r.json.problems[0].code, /REVISION_CONFLICT|KEY_CONFLICT/)
  assert.deepEqual(fake.hits, [])
  assert.ok(!(await readdir(join(dir, 'fonts'))).includes('mono-only'))
  const retry = await call('apply', { baseRevision: n, key: 'seen', ops: slab })
  assert.deepEqual(retry.json, first.json)
  assert.deepEqual(fake.hits, [])
})

test('a committed font apply still replays after later text needs a script the held font lacks', async () => {
  const dir = await copyFixture('site-basic')
  const { call } = await serve(dir, undefined, { hosts: fake.hosts })
  const n = (await call('describe')).json.revision as number
  const amiri = [
    { op: 'setFonts', fonts: [{ google: 'Amiri', weights: [400] }] },
  ]
  const first = await call('apply', { baseRevision: n, key: 'am', ops: amiri })
  assert.equal(first.error, false, JSON.stringify(first.json))
  const said = await call('apply', {
    baseRevision: n + 1,
    key: 'said',
    ops: [{ op: 'setText', tree: home, id: 'intro', text: 'مرحبا' }],
  })
  assert.equal(said.error, false, JSON.stringify(said.json))
  fake.hits.length = 0
  const retry = await call('apply', { baseRevision: n, key: 'am', ops: amiri })
  assert.deepEqual(retry.json, first.json)
  assert.deepEqual(fake.hits, [])
})

test('a reused key with other ops is KEY_CONFLICT at the head revision with no request and no write; a non-integer baseRevision is refused before any fetch; the true retry still replays', async () => {
  const dir = await copyFixture('site-basic')
  const { call } = await serve(dir, undefined, { hosts: fake.hosts })
  const n = (await call('describe')).json.revision as number
  const slab = [{ op: 'setFonts', fonts: [{ google: 'Roboto Slab' }] }]
  const first = await call('apply', { baseRevision: n, key: 'k9', ops: slab })
  assert.equal(first.error, false, JSON.stringify(first.json))
  fake.hits.length = 0
  const other = [
    { op: 'setFonts', fonts: [{ google: 'Mono Only', weights: [400] }] },
  ]
  const r = await call('apply', { baseRevision: n + 1, key: 'k9', ops: other })
  assert.equal(r.json.problems[0].code, 'KEY_CONFLICT')
  assert.deepEqual(fake.hits, [])
  assert.ok(!(await readdir(join(dir, 'fonts'))).includes('mono-only'))
  for (const tool of ['plan', 'apply'])
    for (const baseRevision of [0.5, -1, '3', null, undefined]) {
      const x = await call(tool, { baseRevision, key: 'k10', ops: other })
      assert.equal(x.error, true, `${tool} ${baseRevision}`)
      assert.equal(x.json.problems[0].code, 'INVALID_OPERATION')
      assert.equal(x.json.problems[0].path, 'baseRevision')
    }
  assert.deepEqual(fake.hits, [])
  assert.ok(!(await readdir(join(dir, 'fonts'))).includes('mono-only'))
  const retry = await call('apply', { baseRevision: n, key: 'k9', ops: slab })
  assert.deepEqual(retry.json, first.json)
  assert.deepEqual(fake.hits, [])
})

const ON = { op: 'setAgents', agents: { tools: true } } as const
const SETTING = ['agents'],
  MAY = { mayTurnToolsOn: true }

/**
 * Sends a change at the current revision. A hand edit (culm.json is part of a revision) makes the store refuse the next commit once as
 * a conflict; as a client would, it is sent again at the new revision.
 */
async function send(
  call: Awaited<ReturnType<typeof serve>>['call'],
  tool: 'apply' | 'restore',
  args: Record<string, unknown>,
) {
  const once = async () => {
    const d = await call('describe')
    return call(tool, { ...args, baseRevision: d.json.revision })
  }
  const r = await once()
  return r.json.problems?.[0]?.code === 'REVISION_CONFLICT' ? once() : r
}

/** The refusal of an MCP `setAgents` on, and that nothing was written. */
async function refusedOn(
  call: Awaited<ReturnType<typeof serve>>['call'],
  dir: string,
  rule = 'agents',
) {
  const before = await files(dir)
  const d = await call('describe')
  const r = await call('apply', {
    baseRevision: d.json.revision,
    key: `on-${Math.random()}`,
    ops: [ON],
  })
  assert.equal(r.error, true, JSON.stringify(r.json))
  assert.equal(r.json.problems[0].code, 'POLICY_VIOLATION')
  assert.equal(r.json.problems[0].rule, rule)
  assert.deepEqual(await files(dir), before)
}

test('MCP cannot turn tools on without the setting; with it written, the same call passes without a restart', async () => {
  const dir = await copyFixture('site-basic')
  const { call } = await serve(dir)
  await refusedOn(call, dir)
  for (const value of [
    {},
    { mayTurnToolsOn: false },
    { mayTurnToolsOn: 'true' },
  ]) {
    await edit(dir, 'culm.json', SETTING, value)
    // a value that is not a boolean is also a problem in the file, which refuses before any guard
    if (typeof value.mayTurnToolsOn !== 'string') await refusedOn(call, dir)
  }
  await edit(dir, 'culm.json', SETTING, MAY)
  const r = await send(call, 'apply', { key: 'on', ops: [ON] })
  assert.equal(r.error, false, JSON.stringify(r.json))
  assert.match(await readFile(join(dir, 'site.json'), 'utf8'), /"agents"/)
  // turning off needs no setting
  await edit(dir, 'culm.json', SETTING, undefined)
  const off = await send(call, 'apply', {
    key: 'off',
    ops: [{ op: 'setAgents', agents: null }],
  })
  assert.equal(off.error, false, JSON.stringify(off.json))
  assert.doesNotMatch(
    await readFile(join(dir, 'site.json'), 'utf8'),
    /"agents"/,
  )
})

test('the folder guard reads the setting as it is now, and anything but a readable literal true is off', async () => {
  const dir = await copyFixture('site-basic')
  const project = await openProject(dir)
  const { allow } = await folderMcpOptions(dir, project, undefined, undefined, {
    local: true,
  })
  const doc = project.loaded.doc!
  const path = join(dir, 'culm.json')
  const refused = () => allow(ON, doc)?.rule
  const on = '{"agents":{"mayTurnToolsOn":true}}'
  await writeFile(path, on)
  assert.equal(refused(), undefined)
  for (const text of [
    '',
    '{',
    on.slice(0, -1),
    '{"agents":{"mayTurnToolsOn":1}}',
    '[]',
  ]) {
    await writeFile(path, text)
    assert.equal(refused(), 'agents', text)
  }
  await rm(path)
  assert.equal(refused(), 'agents')
  // a missing or broken file does not stop what the guard does not cover
  assert.equal(allow({ op: 'setAgents', agents: null }, doc), undefined)
  await mkdir(path)
  assert.equal(refused(), 'agents')
})

test('MCP restore to a revision with tools on needs the setting; protect still refuses other backends with it on', async () => {
  const dir = await copyFixture('site-basic')
  const project = await openProject(dir)
  const store = await fileStore(dir, project.registry)
  let key = 0
  // a person's changes: no guard
  const person = async (...ops: Op[]) => {
    const head = await store.head('site')
    assert.ok(!('problems' in head))
    const r = await apply(store, project.registry, {
      site: 'site',
      baseRevision: head.revision,
      key: `p${key++}`,
      ops,
    })
    assert.ok(r.ok, JSON.stringify(r))
    return r.revision
  }
  const toolsOnly = await person(ON)
  const both = await person({
    op: 'setBackends',
    backends: [{ name: 'api', url: 'http://localhost:4000' }],
  })
  await person(
    { op: 'setAgents', agents: null },
    { op: 'setBackends', backends: [] },
  )
  const { call } = await serve(dir)
  const back = (to: number) => send(call, 'restore', { to, key: `r${key++}` })
  const first = await back(toolsOnly)
  assert.equal(first.error, true)
  assert.equal(first.json.problems[0].rule, 'agents')
  await edit(dir, 'culm.json', SETTING, MAY)
  const other = await back(both)
  assert.equal(other.error, true)
  assert.equal(other.json.problems[0].rule, 'backends')
  const ok = await back(toolsOnly)
  assert.equal(ok.error, false, JSON.stringify(ok.json))
  assert.match(await readFile(join(dir, 'site.json'), 'utf8'), /"agents"/)
  // the restore never puts an older culm.json back
  assert.match(await readFile(join(dir, 'culm.json'), 'utf8'), /mayTurnToolsOn/)
})

test('folderMcpOptions: the setting is honoured only for a local caller, and the package exports the same function', async () => {
  const dir = await copyFixture('site-basic')
  await edit(dir, 'culm.json', SETTING, MAY)
  const project = await openProject(dir)
  const doc = project.loaded.doc!
  const on = { ...doc, agents: { tools: true } } as typeof doc
  const restoreOn = { op: 'restore', to: 0 } as const
  const remote = (await folderMcpOptions(dir, project)).allow
  assert.equal(remote(ON, doc)?.rule, 'agents')
  assert.equal(remote(restoreOn, on, doc)?.rule, 'agents')
  const local = (
    await folderMcpOptions(dir, project, undefined, undefined, {
      local: true,
    })
  ).allow
  assert.equal(local(ON, doc), undefined)
  assert.equal(local(restoreOn, on, doc), undefined)
  const { folderMcpOptions: exported } = await import('@culmjs/tools')
  assert.equal(exported, folderMcpOptions)
})

test('a font fetched for a commit that lands stays, even when the store throws after landing it', async () => {
  const dir = await copyFixture('site-basic')
  const options = await folderMcpOptions(
    dir,
    await openProject(dir),
    undefined,
    { hosts: fake.hosts },
    { local: true },
  )
  const call = await connectClient(
    createMcpServer({
      ...options,
      store: {
        ...options.store,
        commit: async (s, c) => {
          await options.store.commit(s, c)
          throw new Error('cleanup failed after the head moved')
        },
      },
    }),
  )
  const n = (await call('describe')).json.revision as number
  await call('apply', {
    baseRevision: n,
    key: 'thrown',
    ops: [{ op: 'setFonts', fonts: [{ google: 'Roboto Slab' }] }],
  })
  // the edit is committed and names the font, so its files stay
  const project = await openProject(dir)
  assert.ok(project.loaded.doc!.fonts.includes('up:roboto-slab'))
  assert.ok(
    (await readdir(join(dir, 'fonts/roboto-slab'))).includes('font.json'),
  )
})

test('a font fetched again for a refused commit takes nothing away: every held file keeps its bytes, and font.json every entry', async () => {
  const dir = await copyFixture('site-basic')
  const { call } = await serve(dir, undefined, { hosts: fake.hosts })
  const n = (await call('describe')).json.revision as number
  const amiri = [
    { op: 'setFonts', fonts: [{ google: 'Amiri', weights: [400] }] },
  ]
  assert.equal(
    (await call('apply', { baseRevision: n, key: 'a', ops: amiri })).error,
    false,
  )
  const said = await call('apply', {
    baseRevision: n + 1,
    key: 'said',
    ops: [{ op: 'setText', tree: home, id: 'intro', text: 'مرحبا' }],
  })
  assert.equal(said.error, false, JSON.stringify(said.json))
  const held = join(dir, 'fonts/amiri')
  const bytes = async () =>
    Object.fromEntries(
      await Promise.all(
        (await readdir(held)).map(async f => [
          f,
          (await readFile(join(held, f))).toString('base64'),
        ]),
      ),
    )
  const before = await bytes()
  const listed = await readdir(join(dir, 'fonts'))
  const options = await folderMcpOptions(
    dir,
    await openProject(dir),
    undefined,
    { hosts: fake.hosts },
    { local: true },
  )
  const refused = connectClient(
    createMcpServer({
      ...options,
      store: {
        ...options.store,
        commit: async () => ({ ok: false, code: 'SOURCE_CONFLICT' }) as const,
      },
    }),
  )
  const r = await (
    await refused
  )('apply', {
    baseRevision: n + 2,
    key: 'b',
    ops: amiri,
  })
  assert.equal(r.error, true, JSON.stringify(r.json))
  assert.ok(
    fake.hits.some(h => /arabic|css2/.test(h)),
    'it fetched',
  )
  const after = await bytes()
  for (const [f, b] of Object.entries(before))
    if (f !== 'font.json') assert.equal(after[f], b, f)
  const entries = (t: Record<string, string>) =>
    (
      JSON.parse(Buffer.from(t['font.json']!, 'base64').toString()) as {
        files: unknown[]
      }
    ).files
  for (const e of entries(before))
    assert.deepEqual(
      entries(after).filter(x => JSON.stringify(x) === JSON.stringify(e)),
      [e],
    )
  assert.ok(
    entries(after).length > entries(before).length,
    'it added the arabic face',
  )
  assert.deepEqual(await readdir(join(dir, 'fonts')), listed)
})

/** An MCP client on `dir` whose store's commit is `commit`, given the real one. */
const servedWith = async (
  dir: string,
  commit: (
    real: SiteStore['commit'],
    ...a: Parameters<SiteStore['commit']>
  ) => ReturnType<SiteStore['commit']>,
) => {
  const options = await folderMcpOptions(
    dir,
    await openProject(dir),
    undefined,
    { hosts: fake.hosts },
    { local: true },
  )
  const real = options.store.commit.bind(options.store)
  return connectClient(
    createMcpServer({
      ...options,
      store: { ...options.store, commit: (s, c) => commit(real, s, c) },
    }),
  )
}

test('a new family is in fonts/ under its own name before the commit lands', async () => {
  const dir = await copyFixture('site-basic')
  let during: string[] = []
  const call = await servedWith(dir, async (real, s, c) => {
    // what a crash right after the commit would leave
    const r = await real(s, c)
    during = await readdir(join(dir, 'fonts/roboto-slab')).catch(() => [])
    return r
  })
  const n = (await call('describe')).json.revision as number
  const r = await call('apply', {
    baseRevision: n,
    key: 'new',
    ops: [{ op: 'setFonts', fonts: [{ google: 'Roboto Slab' }] }],
  })
  assert.equal(r.error, false, JSON.stringify(r.json))
  assert.ok(during.includes('font.json'), `${during}`)
})

test('a new family fetched for a refused commit stays in fonts/, named by no document, and nothing else is left', async () => {
  const dir = await copyFixture('site-basic')
  const call = await servedWith(
    dir,
    async () => ({ ok: false, code: 'SOURCE_CONFLICT' }) as const,
  )
  const n = (await call('describe')).json.revision as number
  const r = await call('apply', {
    baseRevision: n,
    key: 'refused',
    ops: [{ op: 'setFonts', fonts: [{ google: 'Roboto Slab' }] }],
  })
  assert.equal(r.error, true, JSON.stringify(r.json))
  assert.deepEqual(await readdir(join(dir, 'fonts')), ['roboto-slab'])
  assert.ok(
    !(await openProject(dir)).loaded.doc!.fonts.includes('up:roboto-slab'),
  )
})

test('a fonts/ that cannot be written refuses the write before its commit', async t => {
  if (process.getuid?.() === 0) return t.skip('root writes everywhere')
  const dir = await copyFixture('site-basic')
  const { call } = await serve(dir, undefined, { hosts: fake.hosts })
  const n = (await call('describe')).json.revision as number
  const fonts = join(dir, 'fonts')
  await mkdir(fonts, { recursive: true })
  await chmod(fonts, 0o555)
  try {
    const r = await call('apply', {
      baseRevision: n,
      key: 'locked',
      ops: [{ op: 'setFonts', fonts: [{ google: 'Amiri', weights: [400] }] }],
    })
    assert.equal(r.error, true, JSON.stringify(r.json))
    assert.equal((await call('describe')).json.revision, n)
  } finally {
    await chmod(fonts, 0o755)
  }
})

test('a commit that lands and then throws, with the head unreadable after it, keeps the fonts it fetched', async () => {
  const dir = await copyFixture('site-basic')
  const options = await folderMcpOptions(
    dir,
    await openProject(dir),
    undefined,
    { hosts: fake.hosts },
    { local: true },
  )
  let landed = false
  const call = await connectClient(
    createMcpServer({
      ...options,
      store: {
        ...options.store,
        head: s => {
          if (landed) throw new Error('the head cannot be read')
          return options.store.head(s)
        },
        commit: async (s, c) => {
          await options.store.commit(s, c)
          landed = true
          throw new Error('cleanup failed after the head moved')
        },
      },
    }),
  )
  const n = (await call('describe')).json.revision as number
  await call('apply', {
    baseRevision: n,
    key: 'unknown',
    ops: [{ op: 'setFonts', fonts: [{ google: 'Roboto Slab' }] }],
  }).catch(() => undefined)
  assert.ok(landed)
  assert.ok(
    (await openProject(dir)).loaded.doc!.fonts.includes('up:roboto-slab'),
  )
  assert.ok(
    (await readdir(join(dir, 'fonts/roboto-slab'))).includes('font.json'),
  )
})
