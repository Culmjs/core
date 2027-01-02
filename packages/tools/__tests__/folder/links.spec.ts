// A site folder that somebody else supplied may hold planted symbolic links. Every link here leads to a stand-in folder made by the test.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { main } from '../../src/cli/main.ts'
import { startDev } from '../../src/dev/server.ts'
import { linkedFolder } from '../../src/folder/links.ts'
import { buildSite } from '../../src/build/bundle.ts'
import { openProject } from '../../src/folder/project.ts'
import {
  commitMark,
  withFolderLock,
  writeAtomic,
} from '../../src/folder/store.ts'
import { folderMcpOptions } from '../../src/mcp/folderOptions.ts'
import { createMcpServer } from '../../src/mcp/server.ts'
import { readLock } from '../../src/packages/lock.ts'
import { copyFixture, siteWithPlugins } from '../fixtures.ts'
import { connectClient } from '../mcp/serve.ts'

const sha = (t: string) => createHash('sha256').update(t).digest('hex')
const put = (text: string, ...at: string[]) => {
  mkdirSync(dirname(join(...at)), { recursive: true })
  writeFileSync(join(...at), text)
}
const link = (target: string, ...at: string[]) => {
  mkdirSync(dirname(join(...at)), { recursive: true })
  symlinkSync(target, join(...at))
}
/** A stand-in for a folder of the owner. */
const standIn = (t: TestContext, ...files: string[]) => {
  const dir = mkdtempSync(join(tmpdir(), 'standin-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  for (const f of files) put('MINE', dir, f)
  return dir
}
const tree = (d: string) =>
  readdirSync(d, { recursive: true, withFileTypes: true })
    .map(e => {
      const p = join(e.parentPath, e.name)
      return `${p.slice(d.length + 1)}${e.isDirectory() ? '/' : `=${readFileSync(p, 'utf8').slice(0, 24)}`}`
    })
    .sort()

const cli = async (cwd: string, ...args: string[]) => {
  let said = ''
  const add = (s: string) => void (said += s)
  const code = await main(args, { cwd, out: add, err: add })
  return `${code} ${said}`
}
const open = async (dir: string, jsonOps = true) =>
  connectClient(
    createMcpServer(
      Object.assign(await folderMcpOptions(dir, await openProject(dir)), {
        jsonOps,
      }),
    ),
  )
const edit = async (dir: string, name = 'Edited') => {
  const call = await open(dir)
  const head = (await call('describe')).json
  const r = await call('write', {
    baseRevision: head.revision ?? 1,
    ops: [{ op: 'site', name }],
  })
  return JSON.stringify([head.problems ?? '', r.json])
}
const acts = {
  mcp: async (d: string) =>
    JSON.stringify((await (await open(d))('describe')).json),
  edit: (d: string) => edit(d),
  restore: async (d: string) =>
    JSON.stringify(
      (
        await (
          await open(d, false)
        )('restore', { baseRevision: 1, to: 1, key: 'r' })
      ).json,
    ),
  build: (d: string) => cli(d, 'build'),
  check: (d: string) => cli(d, 'check'),
  schema: (d: string) => cli(d, 'schema'),
  agents: (d: string) => cli(d, 'agents', 'off'),
  async dev(d: string) {
    const dev = await startDev(d, { port: 0 })
    try {
      // a site with a problem has no page yet, and its problems are the first event
      if ((await fetch(dev.url)).ok) return ''
      const events = await fetch(new URL('/__culm/events', dev.url))
      const reader = events.body!.getReader()
      let said = ''
      while (!/^data: .*\n\n/m.test(said))
        said += new TextDecoder().decode((await reader.read()).value)
      await reader.cancel()
      return said
    } finally {
      await dev.close()
    }
  },
}
type Act = keyof typeof acts
const history = (d: string, files: Record<string, string> = {}) => {
  put('1\n', d, '.culm/head')
  put(
    JSON.stringify({ v: 1, by: 'culm', time: 1, files }),
    d,
    '.culm/revisions/1.json',
  )
}

const OPENERS: Act[] = ['mcp', 'edit', 'restore', 'build', 'check', 'agents', 'dev'] // prettier-ignore
const FULL = ['tax.txt', 'tmp/work.txt', 'blobs/b.txt', 'revisions/r.txt']
const cases: {
  what: string
  files: string[]
  plant: (d: string, t: string) => void
  acts: Act[]
  /** What each says; absent: the work is done, and only the outside matters. */
  says?: RegExp
}[] = [
  {
    what: '.culm is a link',
    files: FULL,
    plant: (d, t) => link(t, d, '.culm'),
    acts: [...OPENERS, 'schema'],
    says: /\.culm is a symbolic link, .*Remove only the link: \\?"rm \.culm\\?", with no slash at the end\. The edit history/,
  },
  ...['revisions', 'blobs', 'tmp', 'replaced'].map(n => ({
    what: `.culm/${n} is a link`,
    files: ['photo.raw', 'tax.txt'],
    plant: (d: string, t: string) => {
      if (n !== 'revisions') history(d)
      link(t, d, '.culm', n)
    },
    acts: OPENERS,
    says: new RegExp(`\\.culm/${n} is a symbolic link, .*rm \\.culm/${n}`),
  })),
  ...['head', 'journal.json', 'lock', 'lock.takeover'].map(n => ({
    what: `.culm/${n} is a link`,
    files: ['tax.txt'],
    plant: (d: string, t: string) => {
      utimesSync(join(t, 'tax.txt'), 1e6, 1e6)
      link(join(t, 'tax.txt'), d, '.culm', n)
    },
    acts: ['edit', 'build'] as Act[],
    says: new RegExp(`\\.culm/${n} is a symbolic link, .*rm \\.culm/${n}`),
  })),
  {
    what: 'culm.schema.json is a link',
    files: ['tax.txt'],
    plant: (d, t) => link(join(t, 'tax.txt'), d, 'culm.schema.json'),
    acts: ['dev', 'schema', 'build', 'edit'],
  },
  ...['.cache', '.cache/culm', '.cache/culm/pages'].map(n => ({
    what: `node_modules/${n} is a link`,
    files: ['photo.raw', 'tax.txt', 'pages/a.txt', 'culm/pages/a.txt'],
    plant: (d: string, t: string) => link(t, d, 'node_modules', n),
    acts: ['build'] as Act[],
    says: /^0 .*Built/,
  })),
]
for (const { what, files, plant, acts: on, says } of cases)
  for (const act of on)
    test(`${what}: ${act} changes nothing outside the site`, async t => {
      const dir = await copyFixture('site-basic')
      const out = standIn(t, ...files)
      plant(dir, out)
      const before = tree(out)
      const said = await acts[act](dir).catch(e => `threw ${e}`)
      assert.deepEqual(tree(out), before, said.slice(0, 300))
      if (says) assert.match(said, says)
    })

test('culm schema and culm dev put a real file where a link was, and leave no .culm', async t => {
  for (const act of ['schema', 'dev'] as const) {
    const dir = await copyFixture('site-basic')
    const out = standIn(t, 'tax.txt')
    link(join(out, 'tax.txt'), dir, 'culm.schema.json')
    await acts[act](dir)
    assert.ok(lstatSync(join(dir, 'culm.schema.json')).isFile(), act)
    assert.ok(!existsSync(join(dir, '.culm')), act)
  }
})

test('a commit under way is undone only from blobs that are plain files with the text their name says', async t => {
  const h = sha('x')
  const out = standIn(t)
  put('# SECRET of the owner\n', out, 'tax.txt')
  for (const [plant, says] of [
    [(d: string) => link(join(out, 'tax.txt'), d, '.culm/blobs', h), /is not a plain file/], // prettier-ignore
    [(d: string) => put('another text', d, '.culm/blobs', h), /is damaged/],
  ] as const) {
    const dir = await copyFixture('site-basic')
    history(dir, { 'pages/notes.md': h })
    plant(dir)
    const journal = JSON.stringify({
      paths: ['pages/notes.md'],
      sums: { 'pages/notes.md': null },
    })
    put(journal, dir, '.culm/journal.json')
    const said = await acts.mcp(dir)
    assert.ok(!existsSync(join(dir, 'pages/notes.md')))
    assert.match(said, says)
    assert.match(
      said,
      /delete \.culm to start a new history: every earlier revision and the copies of replaced files go with it/,
    )
    assert.equal(
      readFileSync(join(dir, '.culm/journal.json'), 'utf8'),
      journal,
      'the journal stays',
    )
  }
})

test('a restore takes no text from a stored file that is a link or was changed', async t => {
  const out = standIn(t)
  put('{ "name": "SECRET" }', out, 'tax.txt')
  for (const kind of ['link', 'other text']) {
    const dir = await copyFixture('site-basic')
    await edit(dir, 'One')
    const one = Number(readFileSync(join(dir, '.culm/head'), 'utf8'))
    const old = readFileSync(join(dir, 'site.json'), 'utf8')
    await edit(dir, 'Two')
    const two = readFileSync(join(dir, 'site.json'), 'utf8')
    const blob = join(dir, '.culm/blobs', sha(old))
    rmSync(blob)
    if (kind === 'link') link(join(out, 'tax.txt'), blob)
    else put(old.replace('One', 'SECRET'), blob)
    const call = await open(dir, false)
    const r = await call('restore', { baseRevision: one + 1, to: one, key: 'r' }) // prettier-ignore
    assert.ok(r.error, kind)
    assert.match(
      JSON.stringify(r.json),
      /\.culm\/blobs\/\w+ is (not a plain file|damaged)\. Nothing was changed/,
    )
    assert.doesNotMatch(JSON.stringify(r.json), /SECRET/)
    const d = await call('diff', { from: one })
    const m = await call('measure', { since: one })
    for (const { json } of [r, d, m]) {
      const said = JSON.stringify(json)
      assert.match(said, new RegExp(`revision ${one} cannot be read, and the`))
      assert.doesNotMatch(said, /delete/, 'the other revisions are whole')
    }
    assert.equal(readFileSync(join(dir, 'site.json'), 'utf8'), two, kind)
  }
})

test('an edit writes a stored text again when the file with its name holds another', async () => {
  const dir = await copyFixture('site-basic')
  history(dir)
  const first = readFileSync(join(dir, 'site.json'), 'utf8')
  put('GARBAGE', dir, '.culm/blobs', sha(first))
  await edit(dir)
  assert.notEqual(readFileSync(join(dir, 'site.json'), 'utf8'), first)
  const now = Number(readFileSync(join(dir, '.culm/head'), 'utf8'))
  const call = await open(dir, false)
  const r = await call('restore', {
    baseRevision: now,
    to: now - 1,
    key: 'r',
  })
  assert.ok(!r.error, JSON.stringify(r.json))
  assert.equal(readFileSync(join(dir, 'site.json'), 'utf8'), first)
})

test('a folder with the name of a stored text is said in words, with no path outside the site', async () => {
  const dir = await copyFixture('site-basic')
  history(dir)
  const first = readFileSync(join(dir, 'site.json'), 'utf8')
  put('MINE', dir, '.culm/blobs', sha(first), 'a.txt')
  const said = await edit(dir).catch(String)
  assert.match(said, /\.culm\/blobs\/\w+ is a folder.*Move it out/)
  assert.ok(!said.includes('EISDIR') && !said.includes(tmpdir()), said)
  assert.equal(readFileSync(join(dir, 'site.json'), 'utf8'), first)
})

test('a link with the name of a staging folder is removed, never what it leads to', async t => {
  const dir = await copyFixture('site-basic')
  const out = standIn(t, 'tax.txt', 'previous/a.txt')
  link(out, dir, '.culm/tmp/add-abcdef')
  await edit(dir)
  assert.deepEqual(tree(out), [
    'previous/',
    'previous/a.txt=MINE',
    'tax.txt=MINE',
  ])
  assert.ok(!existsSync(join(dir, '.culm/tmp')))
})

test('a revision record that is a link is a damaged history', async t => {
  const dir = await copyFixture('site-basic')
  await edit(dir)
  const head = readFileSync(join(dir, '.culm/head'), 'utf8').trim()
  const record = join(dir, `.culm/revisions/${head}.json`)
  const out = standIn(t)
  put(readFileSync(record, 'utf8'), out, 'r.json')
  rmSync(record)
  link(join(out, 'r.json'), record)
  assert.match(
    await acts.mcp(dir),
    /is missing or unreadable.*write revision \d+ into \.culm\/head to keep the rest of the history\./,
  )
})

test('files in .culm that Culm did not name stay: at the start, after an edit and after an undone commit', async () => {
  const kept = ['revisions/notes.txt', 'blobs/photo.raw', 'tmp/work.txt']
  const all = (d: string, when: string) => {
    for (const f of kept)
      assert.equal(readFileSync(join(d, '.culm', f), 'utf8'), 'MINE', when)
  }
  // no head: what a first commit that stopped left behind is cleared
  const dir = await copyFixture('site-basic')
  for (const f of kept) put('MINE', dir, '.culm', f)
  put('x', dir, '.culm/blobs', sha('x'))
  await acts.mcp(dir)
  all(dir, 'start')
  assert.ok(!existsSync(join(dir, '.culm/blobs', sha('x'))), 'a leftover goes')
  await edit(dir)
  all(dir, 'edit')
  // a journal and a record above the head
  put('{"paths":[],"sums":{}}', dir, '.culm/journal.json')
  put('{}', dir, '.culm/revisions/99999999999.json')
  await acts.mcp(dir)
  all(dir, 'undo')
  assert.ok(!existsSync(join(dir, '.culm/revisions/99999999999.json')))
  assert.ok(!existsSync(join(dir, '.culm/journal.json')))
})

test('a build deletes only page files of its own from the cache', async () => {
  const dir = await copyFixture('site-basic')
  const cache = join(dir, 'node_modules/.cache/culm/pages')
  const old = `${'a'.repeat(64)}.json`
  put('MINE', cache, 'photo.raw')
  put('MINE', cache, 'notes.json')
  put('MINE', cache, old)
  await cli(dir, 'build')
  const left = readdirSync(cache)
  assert.ok(left.includes('photo.raw') && left.includes('notes.json'))
  assert.ok(!left.includes(old))
})

test('--plugin writes its module through no link', async t => {
  const plugin = (d: string) => {
    mkdirSync(join(d, 'node_modules'), { recursive: true })
    put('{"name":"acme","version":"1.0.0","exports":"./i.js"}', d, 'plugin/package.json') // prettier-ignore
    put('export default {}', d, 'plugin/i.js')
  }
  const out = standIn(t, 'tax.txt')
  // the name of the module is made from the folder's path, which a supplier may guess
  const dir = await copyFixture('site-basic')
  plugin(dir)
  await openProject(dir, { plugins: ['plugin'] })
  const cache = join(dir, 'node_modules/.cache/culm')
  const [name] = readdirSync(cache)
  rmSync(join(cache, name!))
  link(join(out, 'tax.txt'), cache, name!)
  await openProject(dir, { plugins: ['plugin'] })
  assert.deepEqual(tree(out), ['tax.txt=MINE'])
  assert.deepEqual(readdirSync(cache), [name], 'no temporary file stays')
  // and the folder itself
  const other = await copyFixture('site-basic')
  plugin(other)
  link(out, other, 'node_modules/.cache')
  const { loaded } = await openProject(other, { plugins: ['plugin'] })
  assert.deepEqual(tree(out), ['tax.txt=MINE'])
  assert.match(
    JSON.stringify(loaded.problems),
    /node_modules\/\.cache is a symbolic link/,
  )
})

test('a culm.lock.json that leads out of the project is refused, and its text is not said', async t => {
  const out = standIn(t)
  put('SECRET of the owner', out, 'tax.txt')
  const dir = await copyFixture('site-basic')
  link(join(out, 'tax.txt'), dir, 'culm.lock.json')
  await assert.rejects(readLock(dir), e => {
    assert.match(String(e), /culm\.lock\.json is refused/)
    assert.doesNotMatch(String(e), /SECRET/)
    return true
  })
  assert.doesNotMatch(await cli(dir, 'check'), /SECRET/)
})

test('writeAtomic writes through no folder that is a link, and takes bytes', async t => {
  const dir = await copyFixture('site-basic')
  const out = standIn(t, 'tax.txt')
  link(out, dir, 'linked')
  await assert.rejects(
    withFolderLock(dir, () => writeAtomic(dir, 'linked/a/b.txt', 'x')),
    /linked is a symbolic link/,
  )
  assert.deepEqual(tree(out), ['tax.txt=MINE'])
  const bytes = new Uint8Array([0, 255, 1])
  await withFolderLock(dir, () => writeAtomic(dir, 'new/b.bin', bytes))
  assert.deepEqual(new Uint8Array(readFileSync(join(dir, 'new/b.bin'))), bytes)
  assert.equal(await linkedFolder(dir, 'new/none/x'), undefined)
  assert.equal(await linkedFolder(dir, 'new/b.bin'), 'new/b.bin')
})

test('a site reached through a link, with linked packages and a linked node_modules, works as before', async t => {
  const real = await siteWithPlugins({}, [])
  const out = standIn(t)
  const modules = standIn(t, 'pkg/index.js')
  rmSync(join(real, 'node_modules'), { recursive: true })
  link(modules, real, 'node_modules')
  link(join(out, 'elsewhere'), modules, 'workspace-pkg')
  const dir = join(out, 'site')
  link(real, dir)
  assert.match(await acts.schema(dir), /^0 Wrote/)
  assert.match(await acts.build(dir), /^0 Built/)
  assert.match(await acts.build(dir), /Reused 3 of 3 pages/)
  assert.doesNotMatch(await edit(dir, 'One'), /symbolic|INVALID/)
  const one = Number(readFileSync(join(dir, '.culm/head'), 'utf8'))
  await edit(dir, 'Two')
  const call = await open(dir, false)
  const back = await call('restore', {
    baseRevision: one + 1,
    to: one,
    key: 'r',
  })
  assert.ok(!back.error, JSON.stringify(back.json))
  assert.match(readFileSync(join(real, 'site.json'), 'utf8'), /"One"/)
})

test('the mark of a commit is never the text of a file a link leads to', async t => {
  const dir = await copyFixture('site-basic')
  const away = standIn(t, 'secret')
  link(join(away, 'secret'), dir, '.culm/head')
  assert.equal(await commitMark(dir), '')
})

test('an output folder that came to lead into the sources while the build waited is refused', async () => {
  const dir = await copyFixture('site-basic')
  mkdirSync(join(dir, 'site'))
  put('MINE', dir, 'assets/mine.txt')
  const project = await openProject(dir)
  let built: ReturnType<typeof buildSite> | undefined
  await withFolderLock(dir, async () => {
    built = buildSite(project, 'site/dist')
    // long enough to be at the lock
    await new Promise(r => setTimeout(r, 1500))
    rmSync(join(dir, 'site'), { recursive: true })
    link('assets', dir, 'site')
  })
  const r = await built!
  assert.ok(!r.ok)
  assert.match(r.problems[0]!.message, /one of its source folders/)
  assert.deepEqual(readdirSync(join(dir, 'assets')), ['mine.txt'])
})
