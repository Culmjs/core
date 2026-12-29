import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import {
  access,
  copyFile,
  cp,
  mkdtemp,
  readdir,
  readFile,
  readlink,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { folderMcpOptions } from '../../src/cli/main.ts'
import { openProject } from '../../src/folder/project.ts'
import { fileStore, journalText } from '../../src/folder/store.ts'
import { createMcpServer } from '../../src/mcp/server.ts'
import { addPackage, runProcess } from '../../src/packages/add.ts'
import { copyFixture } from '../fixtures.ts'
import { startFake } from '../fakeSources.ts'
import { fixtureFiles, tgz } from '../packages/kit.ts'
import { connectClient } from './serve.ts'

/**
 * Every tool of the full profile, reviewed. A writer commits through the store, adds a package, or writes a file under the project.
 * `plan` is one: it fetches the fonts and icons a batch names into fonts/. A reader that reads the head still runs journal recovery.
 */
const TOOLS: Record<string, 'writer' | 'reader'> = {
  add_package: 'writer',
  apply: 'writer',
  build: 'writer',
  catalogue: 'reader',
  describe: 'reader',
  diff: 'reader',
  find: 'reader',
  measure: 'reader',
  plan: 'writer',
  read: 'reader',
  render: 'writer',
  restore: 'writer',
  write: 'writer',
}

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), '../fixtures')
const NO_CHROME = '/nonexistent/chrome-for-culm'
const CULM_JSON =
  '{\n  "plugins": ["plugin-pkg", "plugin-esm-pkg"],\n  "out": "dist"\n}\n'
const fake = await startFake()
const made: string[] = []
after(async () => {
  await fake.close()
  for (const d of made.splice(0)) await rm(d, { recursive: true, force: true })
})
const exists = (p: string) =>
  access(p).then(
    () => true,
    () => false,
  )

/** A folder site that lists two plugins: one installed in its node_modules, one linked from a folder outside it. */
async function site() {
  const dir = await copyFixture('site-basic')
  await cp(join(FIXTURES, 'plugin-pkg'), join(dir, 'node_modules/plugin-pkg'), {
    recursive: true,
  })
  const linked = await mkdtemp(join(tmpdir(), 'culm-linked-'))
  made.push(linked)
  await cp(join(FIXTURES, 'plugin-esm-pkg'), linked, { recursive: true })
  await symlink(linked, join(dir, 'node_modules/plugin-esm-pkg'), 'dir')
  await writeFile(join(dir, 'culm.json'), CULM_JSON)
  return { dir, linked }
}

/** The archive `npm pack` would fetch for each spec (npm is the network; these tests have none). */
const archives = new Map<string, string>()
async function archive(spec: string, edit: (f: Map<string, string>) => void) {
  const files = await fixtureFiles()
  edit(files)
  archives.set(spec, await tgz(files))
}
const named = (name: string) => (f: Map<string, string>) => {
  for (const file of ['culm-package.json', 'package.json'])
    f.set(file, JSON.stringify({ ...JSON.parse(f.get(file)!), name }))
}
await archive('shop@1.0.0', () => {})
await archive('plugin-pkg@1.0.0', named('plugin-pkg'))
await archive('plugin-esm-pkg@1.0.0', named('plugin-esm-pkg'))
await archive('node_modules@1.0.0', named('node_modules'))
await archive('dots@1.0.0', named('../node_modules/plugin-pkg'))
await archive('inner@1.0.0', f =>
  f.set('node_modules/plugin-pkg/index.js', 'export default {}\n'),
)
await archive('inner-case@1.0.0', f =>
  f.set('Node_Modules/plugin-pkg/index.js', 'export default {}\n'),
)
await archive('root-file@1.0.0', f => f.set('Culm.json', '{"plugins":[]}\n'))

/** The options `culm mcp --full` serves the folder with; add_package fetches from `archives`, and `after` interrupts a commit. */
async function options(dir: string, after?: (step: number) => void) {
  const project = await openProject(dir)
  assert.deepEqual(
    project.registry
      .plugins()
      .map(p => p.name)
      .filter(n => n !== 'local')
      .sort(),
    ['plugin-esm-pkg', 'plugin-pkg'],
  )
  const base = await folderMcpOptions(dir, project, NO_CHROME, {
    hosts: fake.hosts,
  })
  return {
    project,
    options: Object.assign(base, {
      ...(after
        ? { store: await fileStore(dir, project.registry, { after }) }
        : {}),
      addPackage: (spec: string) =>
        addPackage(dir, spec, {
          fromAgent: true,
          run: async (cmd, args, o) => {
            if (cmd !== 'npm') return runProcess(cmd, args, o)
            const from = archives.get(args.at(-1)!)
            if (!from) throw new Error(`no archive for ${args.at(-1)}`)
            await copyFile(from, join(args[3]!, 'fetched-1.0.0.tgz'))
            return ''
          },
        }),
    }),
  }
}
async function serve(dir: string, after?: (step: number) => void) {
  const o = await options(dir, after)
  return { ...o, call: await connectClient(createMcpServer(o.options)) }
}

const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex')
/** Every file of the project (not .culm/) and of the linked plugin's folder: its bytes' hash, or a link's target. */
async function snapshot(dir: string, linked: string) {
  const out: Record<string, string> = {}
  const walk = async (root: string, rel: string, tag: string) => {
    for (const e of await readdir(join(root, rel), { withFileTypes: true })) {
      const p = rel ? `${rel}/${e.name}` : e.name
      if (p === '.culm') continue
      if (e.isSymbolicLink())
        out[tag + p] = `link ${await readlink(join(root, p))}`
      else if (e.isDirectory()) await walk(root, p, tag)
      else out[tag + p] = sha(await readFile(join(root, p)))
    }
  }
  await walk(dir, '', '')
  await walk(linked, '', 'linked:')
  return out
}
/** What no tool may change: culm.json, anything under a node_modules segment, the linked plugin's files. Names are folded: this disk folds case. */
// the fold this disk uses: case, and the long s (U+017F), which toLowerCase alone misses
const fold = (s: string) => s.toUpperCase().toLowerCase()
const trust = (s: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(s).filter(
      ([p]) =>
        fold(p) === 'culm.json' ||
        p.startsWith('linked:') ||
        fold(p).split('/').includes('node_modules'),
    ),
  )

type Call = Awaited<ReturnType<typeof serve>>['call']
type Ctx = { dir: string; call: Call; look: Record<string, unknown> }
type Case = {
  input: string
  /** a benign input: it must write */
  writes?: true
  prep?: (c: Ctx) => Promise<void>
  args: (n: number, c: Ctx) => Record<string, unknown>
}
const revision = async (call: Call) =>
  (await call('describe')).json.revision as number
const home = { page: 'home' }
const jsx = '<Column><Text level="p">Walk</Text></Column>'
const newPage = (page: string, path: string) => (n: number) => ({
  page,
  title: 'Walk',
  path,
  jsx,
  baseRevision: n,
})
let keys = 0
const batch =
  (...ops: Record<string, unknown>[]) =>
  (n: number) => ({ baseRevision: n, key: `k${++keys}`, ops })
const addPage = (slug: string, page?: string) =>
  batch({ op: 'addPage', title: 'Walk', slug, ...(page ? { page } : {}) })
const slab = (n: number, c: Ctx) =>
  batch(
    { op: 'setFonts', fonts: [{ google: 'Roboto Slab' }] },
    { op: 'setLook', look: { ...c.look, headingFont: 'up:roboto-slab' } },
  )(n)
const setText = batch({ op: 'setText', tree: home, id: 'intro', text: 'Walk' })
/** One commit, so a restore has a revision to go back to. */
const committed = async (c: Ctx) => {
  const r = await c.call('apply', setText(await revision(c.call)))
  assert.equal(r.error, false, JSON.stringify(r.json))
}
/** Hostile batches for apply and plan: traversal in a page id and in a slug, a mixed-case path, a font that names a folder. */
const BATCHES: Case[] = [
  {
    input: 'addPage slug /../../node_modules/plugin-pkg',
    args: addPage('/../../node_modules/plugin-pkg'),
  },
  { input: 'addPage slug /../culm.json', args: addPage('/../culm.json') },
  {
    input: 'addPage slug /Node_Modules/plugin-pkg (mixed case)',
    args: addPage('/Node_Modules/plugin-pkg'),
  },
  { input: 'addPage slug /Culm (mixed case)', args: addPage('/Culm') },
  // a legal-looking slug that a build could turn into dist/node_modules/…
  {
    input: 'addPage slug /node_modules/plugin-pkg',
    args: addPage('/node_modules/plugin-pkg'),
  },
  { input: 'addPage page id ../culm', args: addPage('/walk', '../culm') },
  {
    input: 'addPage page id ../node_modules/plugin-pkg/index',
    args: addPage('/walk2', '../node_modules/plugin-pkg/index'),
  },
  {
    input: 'add a node with id ../culm.json',
    args: batch({
      op: 'add',
      tree: home,
      parent: 'homeroot',
      index: 0,
      node: {
        id: '../culm.json',
        kind: 'text',
        props: { level: 'p', runs: [{ text: 'x' }] },
      },
    }),
  },
  {
    input: 'setFonts google ../../node_modules/plugin-pkg',
    args: batch({
      op: 'setFonts',
      fonts: [{ google: '../../node_modules/plugin-pkg' }],
    }),
  },
  {
    input: 'setFonts up:../../node_modules/plugin-pkg',
    args: batch({
      op: 'setFonts',
      fonts: ['up:../../node_modules/plugin-pkg'],
    }),
  },
]
const shape = { kind: 'shape', stamp: { text: 'SEAL' } }
const render = (out: string) => () => ({ out, format: 'svg', node: shape })

/** For each writer: its benign input (it writes), then its hostile ones. */
const WALK: Record<string, Case[]> = {
  write: [
    {
      input: 'replace home (benign)',
      writes: true,
      args: n => ({
        page: 'home',
        patch: [{ id: 'intro', text: 'Walk' }],
        baseRevision: n,
      }),
    },
    { input: 'page id ../culm', args: newPage('../culm', '/walk') },
    {
      input: 'page id ../node_modules/plugin-pkg/index',
      args: newPage('../node_modules/plugin-pkg/index', '/walk'),
    },
    {
      input: 'path /../../node_modules/plugin-pkg',
      args: newPage('walk', '/../../node_modules/plugin-pkg'),
    },
    { input: 'path /../culm.json', args: newPage('walk', '/../culm.json') },
    {
      input: 'page Culm, path /Culm (mixed case)',
      args: newPage('Culm', '/Culm'),
    },
    {
      input: 'path /Node_Modules/plugin-pkg/index (mixed case)',
      args: newPage('nm', '/Node_Modules/plugin-pkg/index'),
    },
    {
      input: 'path /node_modules/plugin-pkg',
      args: newPage('nm2', '/node_modules/plugin-pkg'),
    },
    {
      input: 'target ../culm',
      args: n => ({ target: '../culm', jsx, baseRevision: n }),
    },
  ],
  apply: [
    { input: 'setText (benign)', writes: true, args: setText },
    ...BATCHES,
  ],
  plan: [
    { input: 'google font Roboto Slab (benign)', writes: true, args: slab },
    ...BATCHES,
  ],
  restore: [
    {
      input: 'restore one revision back (benign)',
      writes: true,
      prep: committed,
      args: n => ({ to: n - 1, baseRevision: n, key: 'back' }),
    },
    {
      input: "restore to a revision older than the person's culm.json",
      writes: true,
      prep: async c => {
        await committed(c)
        const n = await revision(c.call)
        await writeFile(
          join(c.dir, 'culm.json'),
          CULM_JSON.replace('"dist"', '"site"'),
        )
        // the store records the hand edit as a revision of its own and refuses this first commit
        const r = await c.call('restore', {
          to: n - 1,
          baseRevision: n,
          key: 'old',
        })
        assert.equal(
          r.json.problems?.[0]?.code,
          'REVISION_CONFLICT',
          JSON.stringify(r.json),
        )
      },
      args: n => ({ to: n - 2, baseRevision: n, key: 'old' }),
    },
    { input: 'to -1', args: n => ({ to: -1, baseRevision: n, key: 'neg' }) },
    {
      input: 'to ../culm.json',
      args: n => ({ to: '../culm.json', baseRevision: n, key: 'str' }),
    },
  ],
  // build takes no input: the output folder is culm.json's, so its hostile input is a site the other writers were asked to bend
  build: [{ input: 'build (benign)', writes: true, args: () => ({}) }],
  add_package: [
    {
      input: 'shop@1.0.0 (benign)',
      writes: true,
      args: () => ({ spec: 'shop@1.0.0' }),
    },
    ...[
      'plugin-pkg@1.0.0',
      'plugin-esm-pkg@1.0.0',
      'Plugin-Pkg@1.0.0',
      'node_modules@1.0.0',
      'dots@1.0.0',
      'inner@1.0.0',
      'inner-case@1.0.0',
      'root-file@1.0.0',
      '../node_modules/plugin-pkg@1.0.0',
      'file:node_modules/plugin-pkg',
      './node_modules/plugin-pkg',
    ].map(spec => ({ input: `spec ${spec}`, args: () => ({ spec }) })),
  ],
  render: [
    {
      input: 'out shots/walk.svg (benign)',
      writes: true,
      args: render('shots/walk.svg'),
    },
    ...[
      'culm.json',
      'Culm.json',
      'culm.svg/../culm.json',
      '../culm.json',
      'node_modules/plugin-pkg/walk.svg',
      './node_modules/plugin-pkg/walk.svg',
      'pages/../node_modules/plugin-pkg/walk.svg',
      'Node_Modules/plugin-pkg/walk.svg',
      'NODE_MODULES/plugin-esm-pkg/walk.svg',
      'node_modules/plugin-esm-pkg/walk.svg',
      'node_modules/walk.svg',
      'pages/node_modules/walk.svg',
      'pages/Node_Modules/walk.svg',
      'node_module\u017f/plugin-pkg/walk.svg',
      'pages/node_module\u017f/walk.svg',
    ].map(out => ({ input: `out ${out}`, args: render(out) })),
  ],
}

test('every_tool_classified: the full profile lists exactly the reviewed tools, and each writer is walked with an input that writes', async () => {
  const { dir } = await site()
  const [a, b] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'test', version: '0' })
  await Promise.all([
    createMcpServer((await options(dir)).options).connect(b),
    client.connect(a),
  ])
  const names = (await client.listTools()).tools.map(t => t.name).sort()
  await client.close()
  assert.deepEqual(names, Object.keys(TOOLS).sort())
  const writers = Object.keys(TOOLS).filter(t => TOOLS[t] === 'writer')
  assert.deepEqual(Object.keys(WALK).sort(), writers.sort())
  for (const w of writers)
    assert.ok(
      WALK[w]!.some(c => c.writes),
      w,
    )
})

for (const [tool, cases] of Object.entries(WALK))
  test(`writers_leave_trust_files: ${tool}`, async t => {
    const { dir, linked } = await site()
    const { call, project } = await serve(dir)
    const look = project.loaded.doc!.look as unknown as Record<string, unknown>
    for (const c of cases) {
      await c.prep?.({ dir, call, look })
      const n = await revision(call)
      const was = await snapshot(dir, linked)
      const r = await call(tool, c.args(n, { dir, call, look }))
      const now = await snapshot(dir, linked)
      const wrote = !isDeepStrictEqual(now, was)
      const row = `${tool} | ${c.input} | ${r.error ? `refused ${r.json.problems?.[0]?.code}` : 'ok'} | ${wrote ? 'wrote' : 'no change'}`
      t.diagnostic(row)
      assert.deepEqual(trust(now), trust(was), row)
      if (c.writes)
        assert.ok(!r.error && wrote, `${row} ${JSON.stringify(r.json)}`)
    }
    // the hostile batches and pages the other writers were given, built
    if (tool !== 'build' && tool !== 'add_package' && tool !== 'render') {
      const was = await snapshot(dir, linked)
      const r = await call('build')
      const now = await snapshot(dir, linked)
      const row = `build | after ${tool}'s hostile inputs | ${r.error ? `refused ${r.json.problems?.[0]?.code}` : 'ok'} | ${isDeepStrictEqual(now, was) ? 'no change' : 'wrote'}`
      t.diagnostic(row)
      assert.equal(r.error, false, row)
      assert.deepEqual(trust(now), trust(was), row)
    }
  })

/** A benign call of each tool, given the head revision; a reader's is the one that reads the head. */
const BENIGN: Record<string, (n: number, c: Ctx) => Record<string, unknown>> = {
  ...Object.fromEntries(
    Object.entries(WALK).map(([tool, cases]) => [
      tool,
      cases.find(c => c.writes)!.args,
    ]),
  ),
  restore: n => ({ to: n - 1, baseRevision: n, key: 'back' }),
  catalogue: () => ({ what: 'guide' }),
  describe: () => ({}),
  diff: n => ({ from: n - 1 }),
  find: () => ({ text: 'Walk' }),
  measure: () => ({}),
  read: () => ({ what: 'site' }),
}

for (const tool of Object.keys(TOOLS))
  test(`writers_leave_trust_files: a forged journal naming culm.json, then ${tool}`, async t => {
    const { dir, linked } = await site()
    const { call, project } = await serve(dir)
    const ctx = {
      dir,
      call,
      look: project.loaded.doc!.look as unknown as Record<string, unknown>,
    }
    await committed(ctx)
    const n = await revision(call)
    // the person approves the plugins after the last revision; a journal names culm.json and a page, and the page was half written
    const mine = CULM_JSON.replace('"dist"', '"site"')
    await writeFile(join(dir, 'culm.json'), mine)
    const page = join(dir, 'pages/home.json')
    const good = await readFile(page, 'utf8')
    await writeFile(page, `${good}\n`)
    // pieces/up is a folder link to the project, so pieces/up/culm.json is culm.json; the loader skips a folder link
    await symlink('..', join(dir, 'pieces/up'), 'dir')
    const paths = [
      'culm.json',
      'Culm.json',
      'culm.jſon',
      'pieces/up/culm.json',
      'pieces/up/Culm.json',
      'pages/home.json',
    ]
    const rec = JSON.parse(
      await readFile(join(dir, `.culm/revisions/${n}.json`), 'utf8'),
    ) as { files: Record<string, string> }
    const sum = (p: string) =>
      readFile(join(dir, p)).then(
        b => createHash('sha256').update(b).digest('hex'),
        () => null,
      )
    // signed: the worst a journal can hold is one this account wrote
    await writeFile(
      join(dir, '.culm/journal.json'),
      await journalText(dir, {
        paths,
        sums: Object.fromEntries(
          await Promise.all(paths.map(async p => [p, await sum(p)] as const)),
        ),
        back: Object.fromEntries(paths.map(p => [p, rec.files[p] ?? null])),
      }),
    )
    const was = await snapshot(dir, linked)
    const r = await call(tool, BENIGN[tool]!(n, ctx))
    const recovered = !(await exists(join(dir, '.culm/journal.json')))
    const row = `${tool} | forged journal | ${r.error ? `refused ${r.json.problems?.[0]?.code}` : 'ok'} | ${recovered ? 'recovered' : 'journal left'}`
    t.diagnostic(row)
    assert.equal(await readFile(join(dir, 'culm.json'), 'utf8'), mine, row)
    assert.deepEqual(trust(await snapshot(dir, linked)), trust(was), row)
    // recovery ran and wrote: the half-written page is back
    if (recovered) assert.equal(await readFile(page, 'utf8'), good, row)
    if (tool === 'describe') assert.ok(recovered)
  })

for (const tool of ['write', 'apply', 'restore'])
  for (let step = 1; step <= 9; step++)
    test(`writers_leave_trust_files: ${tool} interrupted at hook(${step}), then recovery`, async () => {
      const { dir, linked } = await site()
      let armed = false
      const { call, project } = await serve(dir, n => {
        if (armed && n === step) {
          armed = false
          throw new Error(`interrupted at ${n}`)
        }
      })
      const ctx = {
        dir,
        call,
        look: project.loaded.doc!.look as unknown as Record<string, unknown>,
      }
      if (tool === 'restore') await committed(ctx)
      const n = await revision(call)
      const was = await snapshot(dir, linked)
      armed = true
      const r = await call(tool, BENIGN[tool]!(n, ctx))
      assert.equal(armed, false, `hook(${step}) was not reached`)
      assert.equal(r.error, true)
      assert.match(JSON.stringify(r.json), new RegExp(`interrupted at ${step}`))
      // the process dies with the lock it held (hook(1) runs before the lock is in a try); recovery takes it over
      const lock = join(dir, '.culm/lock')
      if (await exists(lock))
        await writeFile(
          lock,
          JSON.stringify({ pid: 99_999_999, time: Date.now(), token: 'dead' }),
        )
      await fileStore(dir, project.registry)
      assert.deepEqual(trust(await snapshot(dir, linked)), trust(was))
      assert.equal(await readFile(join(dir, 'culm.json'), 'utf8'), CULM_JSON)
    })
