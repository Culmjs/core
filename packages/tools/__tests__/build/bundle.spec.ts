import '../../../core/__tests__/asWritten.ts'
import test, { after, mock } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { createHash } from 'node:crypto'
import fsp, {
  chmod,
  cp,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, dirname, join, sep } from 'node:path'
import { buildIdentity } from '@culmjs/core'
import { apply } from '@culmjs/core/ops'
import { copyFixture, toolButton, toolSite } from '../fixtures.ts'
import { attachedGpuFolder, invalid, mist } from '../fixtures/shader.ts'
import { main } from '../../src/cli/main.ts'
import { CLIENT_MARKER } from '../../src/dev/client.ts'
import { startFake } from '../fakeSources.ts'
import { fetchFor } from '../../src/folder/fetch.ts'
import { media } from '../../src/folder/files.ts'
import { openProject } from '../../src/folder/project.ts'
import { fileStore, withFolderLock } from '../../src/folder/store.ts'
import {
  buildFiles,
  buildPreflight,
  buildSite,
  MANIFEST_FILE,
  openWhole,
  usedPackages,
} from '../../src/build/bundle.ts'
import { withUses } from '../../../core/__tests__/islandKit.ts'
import { withPattern } from '../../../core/__tests__/withPattern.ts'
import { edit } from '../cuj/kit.ts'

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"/>'
const IMG = `{ "id": "loafpic", "kind": "image", "name": "Loaf", "props": { "assetId": "loaf.svg", "alt": "A loaf" } },`

/** A copy of the fixture with assets/loaf.svg and an image of it on the about page. */
async function site() {
  const dir = await copyFixture('site-basic')
  await mkdir(join(dir, 'assets'))
  await writeFile(join(dir, 'assets/loaf.svg'), SVG)
  const about = join(dir, 'pages/about.json')
  const t = await readFile(about, 'utf8')
  assert.ok(t.includes('"children": ['))
  await writeFile(about, t.replace('"children": [', `"children": [\n${IMG}`))
  return dir
}
const exists = (p: string) =>
  stat(p).then(
    () => true,
    () => false,
  )
const all = async (dir: string): Promise<string[]> =>
  (await readdir(dir, { recursive: true }))
    .map(n => n.replaceAll(sep, '/'))
    .sort()

test('build writes index.html, menu/index.html, about/index.html, assets/ and culm-manifest.json with a 64-character `build`', async () => {
  const dir = await site()
  const r = await buildSite(await openProject(dir))
  assert.ok(r.ok)
  assert.equal(r.out, join(dir, 'dist'))
  const names = await all(r.out)
  for (const n of [
    'index.html',
    'menu/index.html',
    'about/index.html',
    'assets/loaf.svg',
    MANIFEST_FILE,
  ])
    assert.ok(names.includes(n), n)
  const m = JSON.parse(await readFile(join(r.out, MANIFEST_FILE), 'utf8'))
  assert.match(m.build, /^[0-9a-f]{64}$/)
  assert.deepEqual(m, r.manifest)
  for (const f of r.files) assert.ok(await exists(join(r.out, f)), f)
})

test('dotfiles and the prompts of generated pictures stay out of the output and of its hash', async () => {
  const dir = await site()
  await mkdir(join(dir, 'assets/gen'), { recursive: true })
  await writeFile(join(dir, 'assets/gen/kiln.png'), 'P')
  const before = await buildSite(await openProject(dir))
  assert.ok(before.ok)
  await mkdir(join(dir, 'assets/.git'))
  for (const f of ['.env', '.DS_Store', '.git/config', 'gen/kiln.json'])
    await writeFile(join(dir, 'assets', f), 'SECRET')
  const r = await buildSite(await openProject(dir))
  assert.ok(r.ok)
  assert.equal(r.manifest.build, before.manifest.build)
  assert.deepEqual(await readdir(join(r.out, 'assets/gen')), ['kiln.png'])
  assert.ok(!(await all(r.out)).some(f => /(^|\/)\./.test(f)))
})

test('a picture whose assetId differs from the file name in letter case is refused, on every file system', async () => {
  const dir = await site()
  const about = join(dir, 'pages/about.json')
  await writeFile(
    about,
    (await readFile(about, 'utf8')).replace('"loaf.svg"', '"Loaf.svg"'),
  )
  const r = await buildSite(await openProject(dir))
  assert.ok(!r.ok)
  assert.deepEqual(
    r.problems.map(p => [p.code, p.file]),
    [['INVALID_NODE', 'pages/about.json']],
  )
  assert.match(r.problems[0]!.message, /Loaf\.svg/)
  assert.ok(!(await exists(join(dir, 'dist'))))
})

test('a build killed between the two renames leaves staging only until the next successful build', async () => {
  const outer = await copyFixture('site-basic')
  const dir = join(outer, 'nested')
  await cp(await copyFixture('site-basic'), dir, { recursive: true })
  const target = join(dir, 'dist')
  const staging = () =>
    readdirSync(dir).filter(n => n.startsWith('.dist-build-'))
  assert.ok((await buildSite(await openProject(dir))).ok)

  // Pause after moving the old output aside, before moving the new one into place.
  const at = (p: string) => JSON.stringify(new URL(p, import.meta.url).href)
  const code = `
    import fs from 'node:fs/promises'
    import { syncBuiltinESMExports } from 'node:module'
    const rename = fs.rename
    fs.rename = async (from, to) => {
      await rename(from, to)
      if (from === ${JSON.stringify(target)}) {
        process.send(to)
        await new Promise(resolve => process.once('message', resolve))
      }
    }
    syncBuiltinESMExports()
    const { openProject } = await import(${at('../../src/folder/project.ts')})
    const { buildSite } = await import(${at('../../src/build/bundle.ts')})
    await buildSite(await openProject(${JSON.stringify(dir)}))`
  const child = spawn(
    process.execPath,
    [
      '--conditions=@culmjs/source',
      '--import',
      'tsx',
      '--input-type=module',
      '-e',
      code,
    ],
    { stdio: ['ignore', 'ignore', 'inherit', 'ipc'], timeout: 30_000 },
  )
  const exited = once(child, 'exit')
  try {
    const [previous] = await Promise.race([once(child, 'message'), exited])
    assert.equal(typeof previous, 'string')
    assert.equal(existsSync(target), false)
    assert.deepEqual(staging(), [basename(dirname(previous))])
    // A second project can build to the same output under a different lock.
    assert.ok((await buildSite(await openProject(outer), target)).ok)
    assert.ok(existsSync(join(previous, MANIFEST_FILE)))
    assert.ok(existsSync(join(dirname(previous), 'next', MANIFEST_FILE)))
  } finally {
    child.kill('SIGKILL')
    await exited
  }
  assert.equal(child.signalCode, 'SIGKILL')
  assert.equal(staging().length, 1)
  assert.ok((await buildSite(await openProject(dir))).ok)
  assert.ok(existsSync(join(target, MANIFEST_FILE)))
  assert.deepEqual(staging(), [])
})

test('what an interrupted build left beside the output, marked for it, is removed by the next build; a kept previous output and unmarked folders are not', async () => {
  const dir = await site()
  const target = join(dir, 'dist')
  const left = join(dir, '.dist-build-Ab12Cd')
  const swapped = join(dir, '.dist-build-Aa22Bb')
  const kept = join(dir, '.dist-build-Zz99Yy')
  const unmarked = join(dir, '.dist-build-Qq11Ww')
  const elsewhere = join(dir, '.dist-build-Ee55Ff')
  const other = join(dir, '.dist-build-notes')
  await mkdir(join(left, 'next/assets'), { recursive: true })
  await writeFile(join(left, 'next/assets/half.mp4'), 'half')
  await writeFile(join(left, '.culm-staging'), target)
  // A path-only marker from an older release, with a complete Culm output.
  await mkdir(join(swapped, 'previous'), { recursive: true })
  await writeFile(join(swapped, '.culm-staging'), target)
  await writeFile(
    join(swapped, 'previous', MANIFEST_FILE),
    JSON.stringify({ build: 'a'.repeat(64) }),
  )
  // the folder a failed swap names as the only copy of the earlier output
  await mkdir(join(kept, 'previous'), { recursive: true })
  await writeFile(join(kept, 'previous/index.html'), 'earlier')
  await writeFile(join(kept, '.culm-staging'), target)
  await mkdir(join(unmarked, 'next'), { recursive: true })
  // staging made for another output
  await mkdir(join(elsewhere, 'next'), { recursive: true })
  await writeFile(join(elsewhere, '.culm-staging'), join(dir, 'other/dist'))
  await mkdir(other)
  const r = await buildSite(await openProject(dir))
  assert.ok(r.ok)
  assert.deepEqual(
    (await readdir(dir)).filter(n => n.startsWith('.dist-build-')).sort(),
    [
      '.dist-build-Ee55Ff',
      '.dist-build-Qq11Ww',
      '.dist-build-Zz99Yy',
      '.dist-build-notes',
    ],
  )
  assert.equal(
    await readFile(join(kept, 'previous/index.html'), 'utf8'),
    'earlier',
  )
})

test('buildPreflight reports what buildSite refuses and writes nothing', async () => {
  const dir = await copyFixture('site-basic')
  const file = join(dir, 'pages/about.json')
  writeFileSync(
    file,
    readFileSync(file, 'utf8').replace('"slug": "/about"', '"slug": "/assets"'),
  )
  const project = await openProject(dir)
  const before = readdirSync(dir).sort()
  const pre = await buildPreflight(project)
  assert.ok(pre.problems.length)
  assert.match(
    pre.problems[0]!.message,
    /The slug "\/assets" is a path the build writes \("assets"\)/,
  )
  const built = await buildSite(project)
  assert.ok(!built.ok)
  assert.deepEqual(
    pre.problems.map(p => p.message),
    built.problems.map(p => p.message),
  )
  assert.deepEqual(readdirSync(dir).sort(), before)
  // a folder at out that Culm did not write is build's refusal, and only when the output is asked for
  mkdirSync(join(dir, 'dist'))
  writeFileSync(join(dir, 'dist/x.txt'), 'x')
  writeFileSync(file, readFileSync(file, 'utf8').replace('/assets', '/about'))
  const fixed = await openProject(dir)
  assert.deepEqual((await buildPreflight(fixed)).problems, [])
  const owned = await buildPreflight(fixed, { out: 'dist' })
  assert.match(owned.problems[0]!.message, /was not written by Culm/)
})

test('a sibling folder that only looks like staging is kept', async () => {
  const dir = await copyFixture('site-basic')
  const mine = join(dir, '.dist-build-photos')
  mkdirSync(mine)
  writeFileSync(join(mine, 'a.jpg'), 'x')
  assert.ok((await buildSite(await openProject(dir))).ok)
  assert.equal(readFileSync(join(mine, 'a.jpg'), 'utf8'), 'x')
})

test('staging a stopped build left, marked for this output, is removed', async () => {
  const dir = await copyFixture('site-basic')
  const old = join(dir, '.dist-build-abc123')
  mkdirSync(old)
  writeFileSync(join(old, '.culm-staging'), join(dir, 'dist'))
  assert.ok((await buildSite(await openProject(dir))).ok)
  assert.equal(existsSync(old), false)
})

test('two builds of one project started together both succeed, dist holds one whole build, and nothing outside it is left changed', async () => {
  const dir = await site()
  await mkdir(join(dir, '.dist-build-photos'))
  await writeFile(join(dir, '.dist-build-photos/a.jpg'), 'x')
  // every file outside dist, with its text
  const rest = async () => {
    const out: Record<string, string> = {}
    for (const n of await all(dir))
      if (n !== 'dist' && !n.startsWith('dist/'))
        out[n] = (await stat(join(dir, n))).isFile()
          ? await readFile(join(dir, n), 'utf8')
          : '/'
    return out
  }
  const before = await rest()
  const results = await Promise.all([
    buildSite(await openProject(dir)),
    buildSite(await openProject(dir)),
  ])
  // the folder lock runs them one after the other, so neither loses its staging to the other
  for (const r of results) assert.ok(r.ok, JSON.stringify(r))
  const m = JSON.parse(await readFile(join(dir, 'dist', MANIFEST_FILE), 'utf8'))
  assert.ok(results.some(r => r.ok && r.manifest.build === m.build))
  for (const f of (results[1] as { files: string[] }).files)
    assert.ok(await exists(join(dir, 'dist', f)), f)
  assert.deepEqual(await rest(), before)
})

test('a build waits for the folder lock before it stages or writes', async () => {
  const dir = await site()
  const project = await openProject(dir)
  // `config.host` is first read just before the build takes the lock
  let reached!: () => void
  const nearLock = new Promise<void>(r => (reached = r))
  const config = Object.defineProperty({ ...project.config }, 'host', {
    get: () => (reached(), project.config.host),
    enumerable: true,
  })
  let release!: () => void
  const held = new Promise<void>(r => (release = r))
  let entered!: () => void
  const inLock = new Promise<void>(r => (entered = r))
  const holder = withFolderLock(dir, async () => {
    entered()
    await held
  })
  await inLock
  let settled = false
  const build = buildSite({ ...project, config }).finally(() => {
    settled = true
  })
  try {
    await nearLock
    // a build that did not wait would stage within a few turns; one that waits never does, however many it is given
    const staged = () =>
      readdirSync(dir).some(n => n.startsWith('.dist-build-'))
    for (let i = 0; i < 2_000 && !settled && !staged(); i++)
      await new Promise(setImmediate)
    assert.equal(staged(), false)
    assert.equal(settled, false)
    assert.equal(existsSync(join(dir, 'dist')), false)
  } finally {
    release()
    await holder
    await build.catch(() => {})
  }
  const r = await build
  assert.ok(r.ok, JSON.stringify(r))
  assert.ok(existsSync(join(dir, 'dist', MANIFEST_FILE)))
})

test('the manifest build equals buildIdentity(doc, data, registry, buildFiles), with an unused family and an orphan font file in fonts/', async () => {
  const dir = await site()
  const p = await openProject(dir)
  const r = await buildSite(p, join(dir, 'elsewhere'))
  assert.ok(r.ok)
  const identity = async (project: typeof p) =>
    buildIdentity(
      project.loaded.doc!,
      project.loaded.data,
      project.registry,
      await buildFiles(project, project.loaded.doc!, project.loaded.data),
    )
  assert.equal(r.manifest.build, await identity(p))
  assert.deepEqual(
    (await buildFiles(p, p.loaded.doc!, p.loaded.data)).map(h => h.path),
    ['assets/loaf.svg'],
  )
  // the same, for a site that uses a held family: an orphan beside its files and a family nobody uses change nothing
  const slab = await withSlab(true)
  const q = await openProject(slab)
  const built = await buildSite(q, join(slab, 'elsewhere'))
  assert.ok(built.ok, JSON.stringify(built))
  const was = await identity(q)
  assert.equal(built.manifest.build, was)
  for (const f of [
    'fonts/inter/400.woff2',
    'fonts/roboto-slab/400.woff2',
    'fonts/.lock-roboto-slab',
  ]) {
    await mkdir(dirname(join(slab, f)), { recursive: true })
    await writeFile(join(slab, f), 'x')
  }
  const q2 = await openProject(slab)
  assert.equal(await identity(q2), was)
  const again = await buildSite(q2, join(slab, 'elsewhere'))
  assert.ok(again.ok)
  assert.equal(again.manifest.build, was)
})

test('a non-empty out folder with no manifest is refused and left untouched', async () => {
  const dir = await site()
  await mkdir(join(dir, 'dist'))
  await writeFile(join(dir, 'dist/keep.txt'), 'mine')
  const r = await buildSite(await openProject(dir))
  assert.equal(r.ok, false)
  assert.deepEqual(await all(join(dir, 'dist')), ['keep.txt'])
  assert.equal(await readFile(join(dir, 'dist/keep.txt'), 'utf8'), 'mine')
  // the project folder itself is no output folder
  assert.equal((await buildSite(await openProject(dir), dir)).ok, false)
  assert.ok(await exists(join(dir, 'pages/home.json')))
})

test('an out folder with a manifest is cleared first: a stale page file is gone', async () => {
  const dir = await site()
  const p = await openProject(dir)
  assert.ok((await buildSite(p)).ok)
  await mkdir(join(dir, 'dist/old'))
  await writeFile(join(dir, 'dist/old/index.html'), 'stale')
  await writeFile(join(dir, 'dist/stale.txt'), 'stale')
  assert.ok((await buildSite(p)).ok)
  assert.equal(await exists(join(dir, 'dist/old')), false)
  assert.equal(await exists(join(dir, 'dist/stale.txt')), false)
  assert.ok(await exists(join(dir, 'dist/index.html')))
})

test('a site with no page at "/" writes nothing', async () => {
  const dir = await site()
  const home = join(dir, 'pages/home.json')
  await writeFile(
    home,
    (await readFile(home, 'utf8')).replace('"slug": "/"', '"slug": "/home"'),
  )
  const r = await buildSite(await openProject(dir))
  assert.equal(r.ok, false)
  assert.equal(
    r.ok ? '' : r.problems[0]!.message,
    'No page that is on has the slug "/".',
  )
  assert.equal(await exists(join(dir, 'dist')), false)
})

test('a file removed between compile and copy cannot partially replace a published bundle', async () => {
  const dir = await site()
  const project = await openProject(dir)
  const original = await buildSite(project)
  assert.ok(original.ok)
  const artifact = async () =>
    Promise.all(original.files.map(f => readFile(join(original.out, f))))
  const before = await artifact()
  const r = await buildSite({
    ...project,
    links: {
      ...project.links,
      file: id => {
        if (id === 'loaf.svg')
          rmSync(join(dir, 'assets/loaf.svg'), { force: true })
        return project.links.file(id)
      },
    },
  })
  assert.ok(!r.ok)
  assert.deepEqual(await artifact(), before)
})

test('a generator refreshing a readable image between hashing and staging keeps the prior bundle', async () => {
  const dir = await site(),
    project = await openProject(dir)
  const first = await buildSite(project)
  assert.ok(first.ok)
  const snapshot = () =>
    Promise.all(first.files.map(f => readFile(join(first.out, f))))
  const before = await snapshot()
  const next = await buildSite({
    ...project,
    links: {
      ...project.links,
      file: id => {
        if (id === 'loaf.svg')
          writeFileSync(
            join(dir, 'assets/loaf.svg'),
            SVG.replace('width="4"', 'width="8"'),
          )
        return project.links.file(id)
      },
    },
  })
  assert.ok(!next.ok)
  assert.ok(next.problems.some(p => p.file === 'assets/loaf.svg'))
  assert.deepEqual(await snapshot(), before)
})

test('a folder that appears at the output during the build, not written by Culm, is left as it is', async () => {
  const dir = await site(),
    project = await openProject(dir)
  // A build that cannot publish must leave earlier staging alone too.
  const old = '.dist-build-Ab12Cd'
  await mkdir(join(dir, old))
  await writeFile(join(dir, old, '.culm-staging'), join(dir, 'dist'))
  const r = await buildSite({
    ...project,
    links: {
      ...project.links,
      file: id => {
        // after the first check of the output, before the swap
        mkdirSync(join(dir, 'dist'), { recursive: true })
        writeFileSync(join(dir, 'dist/notes.txt'), 'mine')
        return project.links.file(id)
      },
    },
  })
  assert.ok(!r.ok)
  assert.match(r.problems[0]!.message, /was not written by Culm/)
  assert.deepEqual(await readdir(join(dir, 'dist')), ['notes.txt'])
  assert.deepEqual(
    (await readdir(dir)).filter(n => n.startsWith('.dist-build-')),
    [old],
  )
})

test('a build that cannot take the folder lock says so and writes nothing', async t => {
  const dir = await site()
  await writeFile(join(dir, '.culm'), 'not a folder')
  const file = await buildSite(await openProject(dir))
  assert.ok(!file.ok)
  assert.match(
    file.problems[0]!.message,
    /^\.culm is not a folder, .* Move it out/,
  )
  await rm(join(dir, '.culm'))
  if (process.platform === 'win32' || process.getuid?.() === 0)
    return t.skip('a folder is always writable here')
  await chmod(dir, 0o555)
  const r = await buildSite(await openProject(dir)).finally(() =>
    chmod(dir, 0o755),
  )
  assert.ok(!r.ok)
  assert.match(
    r.problems[0]!.message,
    /^The build could not take the project's lock ".*\/\.culm\/lock" \(a build writes it, so it needs write access to the project folder\): /,
  )
  assert.ok(!(await exists(join(dir, 'dist'))))
})

test('any problem writes nothing and comes back with file and line', async () => {
  const dir = await site()
  const about = join(dir, 'pages/about.json')
  await writeFile(
    about,
    (await readFile(about, 'utf8')).replace('"kind": "text"', '"kind": "nope"'),
  )
  const r = await buildSite(await openProject(dir))
  assert.ok(!r.ok)
  assert.ok(r.problems.length > 0)
  assert.ok(
    r.problems.some(
      p => p.file === 'pages/about.json' && typeof p.line === 'number',
    ),
  )
  assert.equal(await exists(join(dir, 'dist')), false)
})

test('a page whose slug collides with what build writes is a problem with file and line', async () => {
  for (const slug of [
    '/assets',
    '/_fonts',
    '/_culm/gpu',
    '/_headers',
    `/${MANIFEST_FILE}`,
  ]) {
    const dir = await site()
    const about = join(dir, 'pages/about.json')
    await writeFile(
      about,
      (await readFile(about, 'utf8')).replace('"/about"', `"${slug}"`),
    )
    const r = await buildSite(await openProject(dir))
    assert.ok(!r.ok, slug)
    const hit = r.problems.find(p => p.file === 'pages/about.json')
    assert.ok(hit?.line, slug)
    assert.equal(await exists(join(dir, 'dist')), false)
  }
})

test('build publishes the priced host and policy; shader comments are not font requests and a refusal retains the previous files', async () => {
  const dir = await site()
  await attachedGpuFolder(dir)
  const shader = join(dir, 'effects/mist.frag')
  await writeFile(
    shader,
    '// @font-face{src:url(/_fonts/unused.woff2)}\n' + mist.source,
  )
  const built = await buildSite(await openProject(dir))
  assert.ok(built.ok, JSON.stringify(built))
  const delivered = async () =>
    Promise.all(
      ['index.html', '_culm/gpu.js', '_headers', MANIFEST_FILE].map(f =>
        readFile(join(built.out, f), 'utf8'),
      ),
    )
  const good = await delivered()
  assert.equal(
    built.manifest.scripts.find(s => s.name === 'gpuHost')?.bytes,
    Buffer.byteLength(good[1]),
  )
  assert.match(good[0], /data-culm-gpu=/)
  assert.match(
    good[2],
    /Content-Security-Policy: default-src 'none'; script-src 'sha256-/,
  )
  await writeFile(shader, invalid)
  assert.equal((await buildSite(await openProject(dir))).ok, false)
  assert.deepEqual(await delivered(), good)
})

test('an image address in a built page resolves to a file in the output', async () => {
  const dir = await site()
  const r = await buildSite(await openProject(dir))
  assert.ok(r.ok)
  const html = await readFile(join(r.out, 'about/index.html'), 'utf8')
  const src = /<img[^>]*\ssrc="([^"]+)"/.exec(html)?.[1]
  assert.equal(src, '/assets/loaf.svg')
  assert.ok(await exists(join(r.out, src.slice(1))))
})

test('ids with #, %, a space and Unicode build to the right bytes', async () => {
  const dir = await site()
  const names = [
    'hero',
    'hero#1.svg',
    'my pic.svg',
    '100%.svg',
    'café.svg',
    'السلام.svg',
    'Привет.svg',
  ]
  const img = (id: string, i: number) =>
    `{ "id": "p${i}", "kind": "image", "name": "P${i}", "props": { "assetId": ${JSON.stringify(id)}, "alt": "P${i}" } },`
  // the legacy pre-encoded spelling of a file whose name holds a space
  const ids = [...names, 'a%20b.svg']
  const bytes = (n: string) =>
    `<svg xmlns="http://www.w3.org/2000/svg"><title>${n}</title></svg>`
  for (const n of [...names, 'a b.svg'])
    await writeFile(join(dir, 'assets', n), bytes(n))
  const about = join(dir, 'pages/about.json')
  await writeFile(
    about,
    (await readFile(about, 'utf8')).replace(
      '"children": [',
      `"children": [\n${ids.map(img).join('\n')}`,
    ),
  )
  const r = await buildSite(await openProject(dir))
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  const html = await readFile(join(r.out, 'about/index.html'), 'utf8')
  const srcs = [...html.matchAll(/<img[^>]*\ssrc="([^"]+)"/g)].map(m => m[1])
  const want = [
    'hero',
    'hero%231.svg',
    'my%20pic.svg',
    '100%25.svg',
    'caf%C3%A9.svg',
    ...names.slice(5).map(encodeURIComponent),
    'a%20b.svg',
  ].map(n => `/assets/${n}`)
  for (const w of want) assert.ok(srcs.includes(w), `${w} in ${srcs.join(' ')}`)
  for (const s of srcs.filter(s => s !== '/assets/loaf.svg')) {
    const file = decodeURIComponent(s.slice('/assets/'.length))
    assert.equal(
      await readFile(join(r.out, 'assets', file), 'utf8'),
      bytes(file),
      s,
    )
  }
})

test('a catalogue font whose file is missing from fonts/ is a problem', async () => {
  const dir = await site()
  const sj = join(dir, 'site.json')
  await writeFile(
    sj,
    (await readFile(sj, 'utf8')).replace(
      '"headingFont": "sys:serif"',
      '"headingFont": "cat:inter"',
    ),
  )
  const r = await buildSite(await openProject(dir))
  assert.ok(!r.ok)
  const hit = r.problems.find(p => p.message.includes('inter.woff2'))
  assert.equal(hit?.file, 'site.json')
  assert.ok(hit?.line)
  // Culm ships no font file, so the problem says where one comes from
  assert.ok(hit.message.includes('{ google: "Inter" }'), hit.message)
  assert.ok(hit.message.includes('culm add font "Inter"'), hit.message)
  assert.ok(hit.message.includes('up:inter'), hit.message)
  assert.equal(await exists(join(dir, 'dist')), false)
  await mkdir(join(dir, 'fonts'))
  await writeFile(join(dir, 'fonts/inter.woff2'), 'font')
  const ok = await buildSite(await openProject(dir))
  assert.ok(ok.ok, JSON.stringify(!ok.ok && ok.problems))
  assert.ok(await exists(join(dir, 'dist/_fonts/inter.woff2')))
})

test('no built file contains "data-id=" or the dev client marker', async () => {
  const dir = await site()
  const r = await buildSite(await openProject(dir))
  assert.ok(r.ok)
  for (const f of await all(r.out)) {
    if (!(await stat(join(r.out, f))).isFile()) continue
    const t = await readFile(join(r.out, f), 'utf8')
    assert.ok(!t.includes('data-id='), f)
    assert.ok(!t.includes(CLIENT_MARKER), f)
  }
})

test('an out inside a source folder, a parent folder or a symlink is refused and nothing throws', async () => {
  const dir = await site()
  const p = await openProject(dir)
  await mkdir(join(dir, 'pieces/sub'), { recursive: true })
  await writeFile(join(dir, 'pieces/sub', MANIFEST_FILE), '{}')
  await mkdir(join(dir, 'real'))
  await symlink(join(dir, 'real'), join(dir, 'link'))
  for (const out of [
    join(dir, 'assets/dist'),
    join(dir, 'fonts'),
    join(dir, 'pieces'),
    join(dir, 'pieces/sub'),
    join(dir, 'site.json/sub'),
    join(dir, '..'),
    join(dir, 'link'),
  ]) {
    const r = await buildSite(p, out)
    assert.equal(r.ok, false, out)
  }
  assert.ok(await exists(join(dir, 'pieces/visit-card.json')))
  assert.deepEqual(await all(join(dir, 'assets')), ['loaf.svg'])
  assert.deepEqual(await all(join(dir, 'real')), [])
})

test('a symlinked out folder that leads into a source folder is refused', async () => {
  const dir = await site()
  await symlink(join(dir, 'pages'), join(dir, 'dist'))
  const r = await buildSite(await openProject(dir))
  assert.equal(r.ok, false)
  assert.match(
    r.ok ? '' : r.problems[0]!.message,
    /holds or lies inside the project folder or one of its source folders/,
  )
  assert.ok(await exists(join(dir, 'pages/home.json')))
})

test('usedPackages counts a package whose island an instance override names, and one a component variant names', () => {
  const registry = {
    island: (n: string) => ({ plugin: n === 'stock' ? 'shop' : 'base' }),
  }
  const loaded = { map: { pieceFile: () => undefined } }
  const used = (doc: ReturnType<typeof withUses>) =>
    usedPackages(
      doc,
      loaded as never,
      registry as never,
      new Map([['shop', {}]]) as never,
    )
  const named = { part: { props: { island: 'stock' } } }
  assert.deepEqual(used(withUses(1, { overrides: named })), new Set(['shop']))
  const viaVariant = withUses(1)
  viaVariant.components[0]!.variants = [{ when: {}, patch: named }] as never
  assert.deepEqual(used(viaVariant), new Set(['shop']))
  // and one that only another language names, in the header
  const inEnglish = withUses(1)
  inEnglish.header = {
    id: 'header',
    kind: 'row',
    name: 'Header',
    slot: {},
    children: [{ id: 'live', kind: 'island', name: 'Live', slot: {} }],
  }
  inEnglish.languages = [
    { code: 'fa' },
    { code: 'en', overrides: { live: { props: { island: 'stock' } } } },
  ]
  assert.deepEqual(used(inEnglish), new Set(['shop']))
  assert.deepEqual(used(withUses(1)), new Set())
})

test('culm.json cannot name an out inside assets/ or fonts/', async () => {
  const dir = await site()
  await writeFile(join(dir, 'culm.json'), '{ "out": "assets/dist" }')
  const p = await openProject(dir)
  assert.ok(p.loaded.problems.some(x => x.file === 'culm.json'))
})

test('a text that merely contains "cat:inter" is not a missing font', async () => {
  const dir = await site()
  const about = join(dir, 'pages/about.json')
  await writeFile(
    about,
    (await readFile(about, 'utf8')).replace(
      'A small bakery on a corner.',
      'cat:inter is a font ref',
    ),
  )
  const r = await buildSite(await openProject(dir))
  assert.ok(r.ok)
})

test('an out is checked by its real path: other case, a symlinked parent', async () => {
  const dir = await site()
  await mkdir(join(dir, 'fonts'))
  await symlink(join(dir, 'assets'), join(dir, 'al'))
  const p = await openProject(dir)
  for (const out of [
    join(dir, 'Assets/dist'),
    join(dir, 'FONTS'),
    join(dir, 'al/dist'),
  ]) {
    const r = await buildSite(p, out)
    assert.equal(r.ok, false, out)
  }
  assert.deepEqual(await all(join(dir, 'assets')), ['loaf.svg'])
  assert.deepEqual(await all(join(dir, 'fonts')), [])
})

test('culm.json out in another case is refused', async () => {
  const dir = await site()
  await writeFile(join(dir, 'culm.json'), '{ "out": "Assets/dist" }')
  const p = await openProject(dir)
  assert.ok(p.loaded.problems.some(x => x.file === 'culm.json'))
})

test('a font url outside an @font-face rule is not a missing font', async () => {
  const dir = await site()
  const about = join(dir, 'pages/about.json')
  await writeFile(
    about,
    (await readFile(about, 'utf8')).replace(
      'A small bakery on a corner.',
      'see /_fonts/zzz.woff2) here',
    ),
  )
  const r = await buildSite(await openProject(dir))
  assert.ok(r.ok)
})

test('assets linked outside the project: build refuses with a located problem and writes nothing', async () => {
  const dir = await copyFixture('site-basic')
  const outside = await mkdtemp(join(tmpdir(), 'culm-outside-'))
  try {
    await writeFile(join(outside, 'a.svg'), SVG)
    await symlink(outside, join(dir, 'assets'))
    const r = await buildSite(await openProject(dir))
    assert.ok(!r.ok)
    assert.ok(
      r.problems.some(
        p => p.file === 'assets' && /leaves the project/.test(p.message),
      ),
      JSON.stringify(r.problems),
    )
    assert.ok(!(await exists(join(dir, 'dist'))))
  } finally {
    await rm(outside, { recursive: true, force: true })
  }
})

test('a font or asset linked outside, inside assets/ or fonts/, is refused; a link to a file inside the project is a copied file in the identity', async () => {
  const dir = await site()
  await mkdir(join(dir, 'fonts'))
  const outside = await mkdtemp(join(tmpdir(), 'culm-outside-'))
  try {
    await writeFile(join(outside, 'f.woff2'), 'font')
    await symlink(join(outside, 'f.woff2'), join(dir, 'fonts/out.woff2'))
    let r = await buildSite(await openProject(dir))
    assert.ok(!r.ok)
    assert.ok(
      r.problems.some(p => p.file === 'fonts/out.woff2'),
      JSON.stringify(r.problems),
    )
    assert.ok(!(await exists(join(dir, 'dist'))))
    await rm(join(dir, 'fonts/out.woff2'))
    await symlink(join(dir, 'assets/loaf.svg'), join(dir, 'assets/same.svg'))
    assert.deepEqual(
      (await media(dir)).hashes.map(h => h.path),
      ['assets/loaf.svg', 'assets/same.svg'],
    )
    r = await buildSite(await openProject(dir))
    assert.ok(r.ok, JSON.stringify(r))
    const copy = join(r.out, 'assets/same.svg')
    assert.ok(!(await lstat(copy)).isSymbolicLink())
    assert.equal(await readFile(copy, 'utf8'), SVG)
    assert.ok(r.files.includes('assets/same.svg'))
  } finally {
    await rm(outside, { recursive: true, force: true })
  }
})

test('an asset or font linked to a project source file is refused by build, which writes nothing', async () => {
  const dir = await site()
  await mkdir(join(dir, 'fonts'))
  await symlink(join(dir, 'site.json'), join(dir, 'assets/x.json'))
  await symlink(join(dir, 'culm.json'), join(dir, 'fonts/c.woff2'))
  const r = await buildSite(await openProject(dir))
  assert.ok(!r.ok)
  for (const f of ['assets/x.json', 'fonts/c.woff2'])
    assert.ok(
      r.problems.some(p => p.file === f),
      f,
    )
  assert.ok(!(await exists(join(dir, 'dist'))))
})

test('a link to a picture of a dot folder is published under its own name; the file named by itself is refused for its dot', async () => {
  const dir = await site()
  await mkdir(join(dir, 'assets/.src'))
  await writeFile(join(dir, 'assets/.src/logo.svg'), SVG)
  await symlink('.src/logo.svg', join(dir, 'assets/logo.svg'))
  const r = await buildSite(await openProject(dir))
  assert.ok(r.ok, JSON.stringify(r))
  assert.equal(await readFile(join(r.out, 'assets/logo.svg'), 'utf8'), SVG)
  assert.ok(!(await exists(join(r.out, 'assets/.src'))))

  const about = join(dir, 'pages/about.json')
  const text = await readFile(about, 'utf8')
  for (const id of ['.src/logo.svg', '.logo.svg']) {
    await writeFile(about, text.replace('"loaf.svg"', JSON.stringify(id)))
    const no = await buildSite(await openProject(dir))
    assert.ok(!no.ok)
    assert.match(no.problems[0]!.message, /starts with a dot. Rename it/, id)
  }
  await writeFile(about, text)
  for (const [f, key, value] of [
    ['culm.json', 'favicon', 'assets/.src/logo.svg'],
    ['pages/about.json', 'image', '.src/logo.svg'],
  ] as const) {
    const was = await readFile(join(dir, f), 'utf8')
    await writeFile(
      join(dir, f),
      was.replace('{', `{ "${key}": ${JSON.stringify(value)},`),
    )
    const no = await buildSite(await openProject(dir))
    assert.ok(!no.ok, f)
    assert.ok(
      no.problems.some(p => /starts with a dot. Rename it/.test(p.message)),
      JSON.stringify(no.problems),
    )
    await writeFile(join(dir, f), was)
  }
})

test('a link to a dotfile or to the prompt of a picture is refused by build, which writes nothing', async () => {
  const dir = await site()
  await mkdir(join(dir, 'assets/gen'))
  await writeFile(join(dir, 'assets/.env'), 'SECRET')
  await writeFile(join(dir, 'assets/gen/kiln.json'), 'SECRET')
  await symlink('.env', join(dir, 'assets/x.txt'))
  await symlink('x.txt', join(dir, 'assets/twice.txt'))
  await symlink('gen/kiln.json', join(dir, 'assets/kiln.txt'))
  for (const d of ['.git', '.src/.culm', '.aws']) {
    await mkdir(join(dir, 'assets', d), { recursive: true })
    await writeFile(join(dir, 'assets', d, 'config'), 'SECRET')
  }
  await symlink('.git/config', join(dir, 'assets/git.txt'))
  // the ending of the file counts, not that of the link
  await symlink('.aws/config', join(dir, 'assets/aws.svg'))
  await symlink('.src/.culm/config', join(dir, 'assets/culm.txt'))
  const r = await buildSite(await openProject(dir))
  assert.ok(!r.ok)
  for (const f of [
    'x.txt',
    'twice.txt',
    'kiln.txt',
    'git.txt',
    'culm.txt',
    'aws.svg',
  ])
    assert.ok(
      r.problems.some(
        p =>
          p.file === `assets/${f}` &&
          /Remove the link, or put a copy/.test(p.message),
      ),
      f,
    )
  assert.ok(!(await exists(join(dir, 'dist'))))
})

// ---- fetched fonts
const fake = await startFake()
after(() => fake.close())
async function withSlab(use: boolean) {
  const dir = await copyFixture('site-basic')
  const r = await fetchFor(
    dir,
    (await openProject(dir)).loaded.doc!,
    [{ op: 'setFonts', fonts: [{ google: 'Roboto Slab' }] }],
    { hosts: fake.hosts },
  )
  assert.ok(r.ok)
  if (use) {
    const p = join(dir, 'site.json')
    const t = await readFile(p, 'utf8')
    const next = t
      .replace(/"headingFont": "[^"]*"/, '"headingFont": "up:roboto-slab"')
      .replace(/"fonts": \[/, '"fonts": ["up:roboto-slab", ')
    assert.notEqual(next, t)
    await writeFile(p, next)
  }
  return dir
}

test('build writes _fonts/roboto-slab/ with its woff2 and LICENSE, and the page @font-face points at it', async () => {
  const dir = await withSlab(true)
  const r = await buildSite(await openProject(dir))
  assert.ok(r.ok, JSON.stringify(r))
  const names = await all(r.out)
  for (const n of [
    '_fonts/roboto-slab/400-700.woff2',
    '_fonts/roboto-slab/LICENSE',
  ])
    assert.ok(names.includes(n), n)
  const html = await readFile(join(r.out, 'index.html'), 'utf8')
  assert.match(
    html,
    /@font-face\{font-family:"Roboto Slab";src:url\(\/_fonts\/roboto-slab\/400-700\.woff2\)/,
  )
  assert.match(html, /--s-head:"Roboto Slab", Georgia/)
})

test('dist/_fonts holds only the files of the families the site uses, and their licences', async () => {
  const dir = await withSlab(true)
  const put = async (rel: string, text = 'x') => {
    await mkdir(dirname(join(dir, rel)), { recursive: true })
    await writeFile(join(dir, rel), text)
  }
  const before = await buildSite(await openProject(dir))
  assert.ok(before.ok, JSON.stringify(before))
  // a family nobody uses, an orphan file inside a used family (font.json does not list it), a lock and a leftover fetch folder
  await put('fonts/inter/400.woff2')
  await put('fonts/inter/LICENSE')
  await put('fonts/roboto-slab/400.woff2')
  await put('fonts/.lock-roboto-slab', '1')
  await put('fonts/.fetch-abc/400.woff2')
  const after = await buildSite(await openProject(dir))
  assert.ok(after.ok, JSON.stringify(after))
  assert.deepEqual(
    (await all(after.out)).filter(n => n.startsWith('_fonts/')),
    [
      '_fonts/roboto-slab',
      '_fonts/roboto-slab/400-700.woff2',
      '_fonts/roboto-slab/LICENSE',
    ],
  )
  assert.deepEqual(
    after.files.filter(n => n.startsWith('_fonts/')),
    ['_fonts/roboto-slab/400-700.woff2', '_fonts/roboto-slab/LICENSE'],
  )
  // what is not shipped is not an input of the build
  assert.equal(after.manifest.build, before.manifest.build)
})

test("a used font's font.json is an input of the build, though it is not shipped", async () => {
  const dir = await withSlab(true)
  const before = await buildSite(await openProject(dir))
  assert.ok(before.ok, JSON.stringify(before))
  // a face's range writes another @font-face rule from the same woff2
  const p = join(dir, 'fonts/roboto-slab/font.json')
  const meta = JSON.parse(await readFile(p, 'utf8'))
  meta.files[0].range = 'U+0000-00FF'
  await writeFile(p, JSON.stringify(meta))
  const project = await openProject(dir)
  const after = await buildSite(project)
  assert.ok(after.ok, JSON.stringify(after))
  assert.notEqual(after.manifest.build, before.manifest.build)
  assert.ok(!after.files.some(n => n.endsWith('font.json')))
  assert.equal(
    after.manifest.build,
    await buildIdentity(
      project.loaded.doc!,
      project.loaded.data,
      project.registry,
      await buildFiles(project, project.loaded.doc!, project.loaded.data),
    ),
  )
})

test('the build identity hashes the font.json the CSS was written from, not a copy read later', async () => {
  const dir = await withSlab(true)
  const before = await buildSite(await openProject(dir))
  assert.ok(before.ok, JSON.stringify(before))
  // font.json changes after the project read it: the build writes the CSS of the font it read, under that font's identity
  const project = await openProject(dir)
  const p = join(dir, 'fonts/roboto-slab/font.json')
  const meta = JSON.parse(await readFile(p, 'utf8'))
  meta.files[0].range = 'U+0000-00FF'
  await writeFile(p, JSON.stringify(meta))
  const after = await buildSite(project)
  assert.ok(after.ok, JSON.stringify(after))
  assert.equal(after.manifest.build, before.manifest.build)
})

test('an up: font with no font.json is refused with the family name', async () => {
  const dir = await copyFixture('site-basic')
  const p = join(dir, 'site.json')
  const t = await readFile(p, 'utf8')
  const next = t
    .replace(/"headingFont": "[^"]*"/, '"headingFont": "up:lato"')
    .replace(/"fonts": \[/, '"fonts": ["up:lato", ')
  assert.notEqual(next, t)
  await writeFile(p, next)
  const r = await buildSite(await openProject(dir))
  assert.ok(!r.ok)
  const hit = r.problems.find(x => x.message.includes('up:lato'))
  assert.ok(hit, JSON.stringify(r.problems))
  assert.equal(hit.file, 'site.json')
  assert.equal(await exists(join(dir, 'dist')), false)
})

test('a site that names no fetched font builds byte for byte as before the folder held one', async () => {
  const plain = await buildSite(
    await openProject(await copyFixture('site-basic')),
  )
  const held = await buildSite(await openProject(await withSlab(false)))
  assert.ok(plain.ok && held.ok)
  const pages = (await all(plain.out)).filter(n => /\.(html|css|js)$/.test(n))
  assert.ok(pages.length > 0)
  for (const n of pages)
    assert.equal(
      await readFile(join(held.out, n), 'utf8'),
      await readFile(join(plain.out, n), 'utf8'),
      n,
    )
})

test('the result says how many pages are on, that one with a tool changes in place too, and what tools ship: the script by npm name, the largest table', async () => {
  const dir = await toolSite()
  await edit(
    dir,
    'pages/about.json',
    ['root', 'children', -1],
    toolButton('jump', 'abouttitle'),
  )
  await edit(dir, 'pages/menu.json', ['on'], false)
  await edit(dir, 'site.json', ['navigation'], 'swap')
  const build = async () => {
    const r = await buildSite(await openProject(dir))
    assert.ok(r.ok, JSON.stringify(r))
    return { ...r.tools, swap: r.swap }
  }
  const swap = { pages: 2, full: [] }

  const off = await build()
  assert.deepEqual(off.swap, swap)
  assert.equal(off.largestTable, 0)
  assert.equal(off.unshipped, false)

  await edit(dir, 'site.json', ['agents'], { tools: true })
  const on = await build()
  assert.deepEqual(on.swap, swap)
  assert.equal(on.script?.plugin, 'culm-tool-fixture')
  assert.ok(on.script!.bytes > 0 && on.largestTable > 0)
  assert.equal(on.unshipped, false)

  await writeFile(join(dir, 'culm.json'), '{ "plugins": [] }')
  const unlisted = await build()
  assert.deepEqual(unlisted, {
    swap,
    largestTable: 0,
    unshipped: true,
  })
})

// sha256 of every file the build lists, keys sorted: the method of fixtures/site-basic.hashes.json
async function hashed(dir: string, files: string[]) {
  const out: Record<string, string> = {}
  for (const f of [...files].sort()) {
    const content = await readFile(join(dir, ...f.split('/')))
    out[f] = createHash('sha256')
      // beta.11: only a page with a pattern has the pattern script
      .update(f.endsWith('.html') ? withPattern(String(content)) : content)
      .digest('hex')
  }
  return out
}
async function built(culm?: string) {
  const dir = await copyFixture('site-basic')
  if (culm !== undefined) await writeFile(join(dir, 'culm.json'), culm)
  const r = await buildSite(await openProject(dir))
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return { dir, r, hashes: await hashed(r.out, r.files) }
}
// The page files and the manifest's lists are unchanged since beta.9; only the manifest's `build` field moves, with SCRIPTS_DIGEST
// (it is hashed into the build identity). b1fb3e61 changed the beacon script, so the digest and this one hash moved.
// beta.11: the search script joined the scripts and nav.js leaves a page with a search list alone; with the digest of before, the hash is the one of before.
// beta.10 Task 1.33: rules of one body in one layer share a selector list, so each page's CSS, and the style sizes in the manifest, moved.
// beta.11: the email and hover scripts changed and the reading script came, so the digest moved `build`, and nothing else in the manifest.
// beta.11: the script a field that follows a value runs puts it back after a refused tool call; with the digest of before, the hash is the one of before.
// beta.11: the live, rows and search scripts changed; with the digest of before, the hash is the one of before.
// beta.11: the source of the split text changed for the room in a mask; with the digest of before, the hash is the one of before.
// beta.11: the date, follow, form, film and rows scripts changed, so the digest moved `build` and nothing else in the manifest.
// The live polling fix changes the scripts digest and only `build` in the manifest.
// The GPU script checks for a refused canvas context; with the digest of before, the hash is the one of before.
// The live row focus change moves only the manifest's build field through the scripts digest.
// The navigation and live scripts changed; with the scripts of before, the hash is the one of before.
// The scripts share no names (#90); with the scripts of before, the hash is the one of before.
// beta.12: the live script sends the handles of a range as a list, so the digest moved `build` again.
// beta.12: the shortcut script came, so the digest moved `build` again.
const BEFORE = JSON.parse(
  readFileSync(
    new URL('./fixtures/site-basic.hashes.json', import.meta.url),
    'utf8',
  ),
) as Record<string, string>

test('llms off: the site-basic build is byte-equal to the build before the setting existed', async () => {
  assert.deepEqual((await built()).hashes, BEFORE)
  for (const features of [
    '{ "llms": false }',
    '{ "llms": false, "gpu": false }',
  ])
    assert.deepEqual(
      (await built(`{ "plugins": [], "out": "dist", "features": ${features} }`))
        .hashes,
      BEFORE,
      features,
    )
})

test('llms on: llms.txt, llms-full.txt and a twin per page, which its page names, and the manifest byte-equal', async () => {
  const { r, hashes, dir } = await built(
    '{ "plugins": [], "out": "dist", "features": { "llms": true } }',
  )
  const { 'llms.txt': llms, 'llms-full.txt': full, ...withTwins } = hashes
  assert.ok(llms && full)
  const twins = Object.keys(withTwins).filter(f => f.endsWith('.html.md'))
  assert.deepEqual(twins, [
    'about/index.html.md',
    'index.html.md',
    'menu/index.html.md',
  ])
  const rest = Object.fromEntries(
    Object.entries(withTwins).filter(([f]) => !twins.includes(f)),
  )
  // a page has one link more, and is else as before
  for (const f of Object.keys(rest).filter(f => f.endsWith('.html')))
    if (twins.includes(`${f}.md`)) {
      const html = await readFile(join(r.out, f), 'utf8')
      const link = `<link rel="alternate" type="text/markdown" href="/${f}.md">`
      assert.equal(html.split(link).length, 2, f)
      rest[f] = createHash('sha256')
        .update(withPattern(html.replace(link, '')))
        .digest('hex')
    }
  assert.deepEqual(rest, BEFORE)
  assert.equal(hashes['culm-manifest.json'], BEFORE['culm-manifest.json'])
  const text = await readFile(join(r.out, 'llms.txt'), 'utf8')
  assert.ok(
    text.includes('## Pages') && text.includes('(/about/index.html.md)'),
  )
  assert.ok(dir)
})

test('"llms": "yes" is refused with a problem at features.llms', async () => {
  const dir = await copyFixture('site-basic')
  await writeFile(
    join(dir, 'culm.json'),
    '{\n  "features": { "llms": "yes" }\n}',
  )
  const p = await openProject(dir)
  const hit = p.loaded.problems.find(x => x.file === 'culm.json')
  assert.ok(hit, JSON.stringify(p.loaded.problems))
  assert.equal(hit.line, 2)
  assert.match(hit.message, /features\.llms/)
})

/** A copy of site-basic whose about page holds 1,400 text nodes, each with a colour of its own: over 40,000 bytes of CSS. */
async function heavy(culm?: string) {
  const dir = await copyFixture('site-basic')
  const nodes = Array.from({ length: 1_400 }, (_, i) => {
    const c = (0x100000 + i * 997).toString(16).padStart(6, '0').slice(-6)
    return `{ "id": "heavy${i}", "kind": "text", "name": "Heavy", "props": { "level": "p", "runs": [{ "text": "x" }] }, "style": { "base": { "color": "#${c}" } } },`
  })
  const about = join(dir, 'pages/about.json')
  const t = await readFile(about, 'utf8')
  await writeFile(
    about,
    t.replace('"children": [', `"children": [\n${nodes.join('\n')}`),
  )
  if (culm !== undefined) await writeFile(join(dir, 'culm.json'), culm)
  return dir
}

test('a page over the CSS ceiling is refused, and builds when culm.json raises or removes the ceiling', async () => {
  const refused = await buildSite(await openProject(await heavy()))
  assert.equal(refused.ok, false)
  assert.ok(
    !refused.ok &&
      refused.problems.some(
        p =>
          p.code === 'RESOURCE_LIMIT_EXCEEDED' &&
          /^css is \d+, the ceiling is 40000: .*limits\.css in culm\.json/.test(
            p.message,
          ),
      ),
    JSON.stringify(!refused.ok && refused.problems),
  )
  for (const limits of ['{ "css": 500000 }', '{ "css": false }']) {
    const ok = await buildSite(
      await openProject(
        await heavy(`{ "plugins": [], "out": "dist", "limits": ${limits} }`),
      ),
    )
    assert.ok(ok.ok, `${limits}: ${JSON.stringify(!ok.ok && ok.problems)}`)
  }
  // a ceiling below the page is still a ceiling
  const low = await buildSite(
    await openProject(
      await heavy(
        '{ "plugins": [], "out": "dist", "limits": { "css": 20000 } }',
      ),
    ),
  )
  assert.equal(low.ok, false)
  assert.ok(
    !low.ok && low.problems.some(p => /the ceiling is 20000: /.test(p.message)),
  )
})

/** A copy of site-basic whose about page holds a chain of `levels` nested boxes inside its first child list. */
async function deep(levels: number, culm?: string) {
  const dir = await copyFixture('site-basic')
  let node =
    '{ "id": "leaf", "kind": "text", "name": "Leaf", "props": { "level": "p", "runs": [{ "text": "x" }] } }'
  for (let i = 0; i < levels; i++)
    node = `{ "id": "d${i}", "kind": "box", "name": "Box", "children": [${node}] }`
  const about = join(dir, 'pages/about.json')
  const t = await readFile(about, 'utf8')
  await writeFile(about, t.replace('"children": [', `"children": [\n${node},`))
  if (culm !== undefined) await writeFile(join(dir, 'culm.json'), culm)
  return dir
}

test('a page nested past the depth ceiling is refused, and builds when culm.json raises limits.depth', async () => {
  // deep(16) makes the page 18 deep: refused at 12 and at 17, built at 18
  const refused = await buildSite(await openProject(await deep(16)))
  assert.equal(refused.ok, false)
  assert.ok(
    !refused.ok &&
      refused.problems.some(
        p =>
          p.code === 'RESOURCE_LIMIT_EXCEEDED' &&
          /nested more than 12 deep/.test(p.message),
      ),
    JSON.stringify(!refused.ok && refused.problems),
  )
  const one = await buildSite(
    await openProject(
      await deep(
        16,
        '{ "plugins": [], "out": "dist", "limits": { "depth": 17 } }',
      ),
    ),
  )
  assert.equal(one.ok, false)
  const ok = await buildSite(
    await openProject(
      await deep(
        16,
        '{ "plugins": [], "out": "dist", "limits": { "depth": 18 } }',
      ),
    ),
  )
  assert.ok(ok.ok, JSON.stringify(!ok.ok && ok.problems))
})

test('a favicon in culm.json is one icon link in every page head and its file is in the output; a missing file is refused', async () => {
  const dir = await site()
  await writeFile(join(dir, 'assets/favicon.ico'), 'ico')
  await writeFile(
    join(dir, 'culm.json'),
    JSON.stringify({ plugins: [], out: 'dist', favicon: 'assets/favicon.ico' }),
  )
  const r = await buildSite(await openProject(dir))
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  const { out } = r
  for (const f of ['index.html', 'menu/index.html', 'about/index.html']) {
    const html = await readFile(join(out, f), 'utf8')
    const head = html.slice(html.indexOf('<head>'), html.indexOf('</head>'))
    assert.equal(head.match(/<link rel="icon"/g)?.length, 1, f)
    assert.ok(head.includes('<link rel="icon" href="/assets/favicon.ico">'), f)
  }
  assert.equal(await readFile(join(out, 'assets/favicon.ico'), 'utf8'), 'ico')

  await rm(join(dir, 'assets/favicon.ico'))
  const missing = await buildSite(await openProject(dir))
  assert.equal(missing.ok, false)
  assert.ok(
    !missing.ok && missing.problems.some(p => /favicon/.test(p.message)),
    JSON.stringify(!missing.ok && missing.problems),
  )
})

test('buildSite refuses out escaping the project through a symlinked parent or outside path, and culm.json rejects null bytes in out', async () => {
  const dir = await site()
  const outside = await mkdtemp(join(tmpdir(), 'culm-escape-out-'))
  try {
    await symlink(outside, join(dir, 'escape'))
    await writeFile(
      join(dir, 'culm.json'),
      JSON.stringify({ plugins: [], out: 'escape/sub' }),
    )
    const r1 = await buildSite(await openProject(dir))
    assert.equal(r1.ok, false)
    assert.deepEqual(await readdir(outside), [])

    const r2 = await buildSite(await openProject(dir), join(outside, 'direct'))
    assert.equal(r2.ok, false)
    assert.deepEqual(await readdir(outside), [])

    await writeFile(
      join(dir, 'culm.json'),
      JSON.stringify({ plugins: [], out: 'dist\0bad' }),
    )
    const p = await openProject(dir)
    assert.ok(
      p.loaded.problems.some(
        x => x.file === 'culm.json' && x.code === 'POLICY_VIOLATION',
      ),
    )
  } finally {
    await rm(outside, { recursive: true, force: true })
  }
})

test('an output folder whose culm-manifest.json is not a Culm manifest is left as it is', async () => {
  const dir = await copyFixture('site-basic')
  const out = join(dir, 'dist')
  mkdirSync(out)
  writeFileSync(join(out, MANIFEST_FILE), 'my notes')
  writeFileSync(join(out, 'keep.txt'), 'mine')
  const r = await buildSite(await openProject(dir))
  assert.equal(r.ok, false)
  if (!r.ok) {
    assert.match(r.problems[0]!.message, /was not written by Culm/)
    assert.match(r.problems[0]!.message, /"out" in culm\.json/)
    assert.doesNotMatch(r.problems[0]!.message, /--out/)
  }
  assert.equal(readFileSync(join(out, 'keep.txt'), 'utf8'), 'mine')
  assert.equal(readFileSync(join(out, MANIFEST_FILE), 'utf8'), 'my notes')
})

test('an output folder holding the manifest of a real build is replaced by the next build', async () => {
  const dir = await copyFixture('site-basic')
  assert.equal((await buildSite(await openProject(dir))).ok, true)
  const out = join(dir, 'dist')
  writeFileSync(join(out, 'stale.txt'), 'old')
  assert.equal((await buildSite(await openProject(dir))).ok, true)
  assert.equal(existsSync(join(out, 'stale.txt')), false)
})

test('changing analytics, head or favicon in culm.json changes manifest.build even when assets are unchanged', async () => {
  const dir = await site()
  await writeFile(join(dir, 'assets/icon.svg'), SVG)
  const buildWith = async (extra: Record<string, unknown>) => {
    await writeFile(
      join(dir, 'culm.json'),
      JSON.stringify({ plugins: [], out: 'dist', ...extra }),
    )
    const r = await buildSite(await openProject(dir))
    assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
    return r.manifest.build
  }
  const base = await buildWith({})
  const withPlausible = await buildWith({
    analytics: { plausible: { domain: 'example.com' } },
  })
  const withHead = await buildWith({
    head: [{ meta: { name: 'google-site-verification', content: 'abc' } }],
  })
  const withFavicon = await buildWith({ favicon: 'assets/icon.svg' })
  assert.notEqual(withPlausible, base)
  assert.notEqual(withHead, base)
  assert.notEqual(withFavicon, base)
  assert.equal(new Set([base, withPlausible, withHead, withFavicon]).size, 4)
})

test('buildSite and buildPreflight refuse a damaged .culm/journal.json and write nothing', async () => {
  for (const content of ['not-json{', '{}']) {
    const dir = await site()
    await mkdir(join(dir, '.culm'), { recursive: true })
    await writeFile(join(dir, '.culm/journal.json'), content)
    const project = await openProject(dir)
    const pre = await buildPreflight(project)
    assert.ok(
      pre.problems.some(
        p => p.file === '.culm/journal.json' && /damaged/.test(p.message),
      ),
      content,
    )
    const built = await buildSite(project)
    assert.equal(built.ok, false, content)
    if (!built.ok)
      assert.ok(
        built.problems.some(
          p => p.file === '.culm/journal.json' && /damaged/.test(p.message),
        ),
        content,
      )
    assert.equal(existsSync(join(dir, 'dist')), false, content)
  }
})

/** A site with one stored revision, the words of its two pages, and a write of both that has renamed only the first. */
async function halfway() {
  const dir = await site()
  const { registry } = await openProject(dir)
  const write = async (word: string, after?: (step: number) => void) => {
    const store = await fileStore(dir, registry, { after })
    const head = await store.head('site')
    assert.ok('doc' in head, JSON.stringify(head))
    const r = await apply(store, registry, {
      site: 'site',
      baseRevision: head.revision,
      key: word,
      ops: ['home', 'about'].map(page => ({
        op: 'setPage',
        page,
        title: `${page} ${word}`,
      })),
    } as Parameters<typeof apply>[2])
    assert.ok(r.ok, JSON.stringify(r))
  }
  const files = async () =>
    Promise.all(
      ['home', 'about'].map(async page => ({
        file: join(dir, `pages/${page}.json`),
        text: await readFile(join(dir, `pages/${page}.json`), 'utf8'),
      })),
    )
  const words = (p: Awaited<ReturnType<typeof openWhole>>) => {
    assert.ok(!('problems' in p), JSON.stringify(p))
    return p.loaded
      .doc!.pages.filter(x => ['home', 'about'].includes(x.id))
      .map(x => x.title.split(' ')[1])
  }
  await write('old')
  return { dir, write, files, words, registry }
}

test('a build or a check beside a writer reads the pages of one write, also when the write begins and ends during the read', async () => {
  const { dir, write, words } = await halfway()
  const real = fsp.readFile
  let begun = false
  const reads = mock.method(fsp, 'readFile', (async (
    ...a: Parameters<typeof real>
  ) => {
    // the pages are read at the same time: this one only after a whole write, the other as it was before it
    if (!begun && a[0] === join(dir, 'pages', 'about.json')) {
      begun = true
      await write('new')
    }
    return real(...a)
  }) as typeof real)
  syncBuiltinESMExports()
  try {
    assert.deepEqual(words(await openWhole(dir)), ['new', 'new'])
    assert.ok(begun)
  } finally {
    reads.mock.restore()
    syncBuiltinESMExports()
  }
})

test('a build or a check reads again when a write failed and was rolled back during the read', async () => {
  const { dir, write, files, words } = await halfway()
  const old = await files()
  let half: typeof old = []
  const fail = () =>
    assert.rejects(
      write('new', step => {
        if (step !== 6) return
        half = old.map(o => ({ ...o, text: readFileSync(o.file, 'utf8') }))
        throw new Error('stopped')
      }),
      /stopped/,
    )
  await fail()
  assert.deepEqual(await files(), old)
  const changed = half.find((h, i) => h.text !== old[i]!.text)!
  const real = fsp.readFile
  let begun = false
  const reads = mock.method(fsp, 'readFile', (async (
    ...a: Parameters<typeof real>
  ) => {
    if (begun || a[0] !== changed.file) return real(...a)
    begun = true
    await fail()
    // what this read would have seen halfway through that write
    return a[1] ? changed.text : Buffer.from(changed.text)
  }) as typeof real)
  syncBuiltinESMExports()
  try {
    assert.deepEqual(words(await openWhole(dir)), ['old', 'old'])
    assert.ok(begun)
  } finally {
    reads.mock.restore()
    syncBuiltinESMExports()
  }
})

test('a write that stopped halfway is never built or checked: both wait for it, then refuse, until it is undone or finished', async () => {
  const { dir, write, files, words, registry } = await halfway()
  const journal = join(dir, '.culm/journal.json')
  const old = await files()
  // what a killed write leaves: its journal, and one page of the two renamed
  let left = ''
  let half: typeof old = []
  await write('new', step => {
    if (step === 5) left = readFileSync(journal, 'utf8')
    if (step === 6)
      half = old.map(o => ({ ...o, text: readFileSync(o.file, 'utf8') }))
  })
  assert.equal(half.filter((h, i) => h.text === old[i]!.text).length, 1)
  const whole = await files()
  const put = (all: typeof old) =>
    Promise.all(all.map(f => writeFile(f.file, f.text)))
  const head = join(dir, '.culm/head')
  const n = Number(readFileSync(head, 'utf8'))
  const crash = async () => {
    await writeFile(head, `${n - 1}\n`)
    await put(half)
    await writeFile(journal, left)
  }
  await crash()

  // under way: it is waited for
  setTimeout(async () => {
    await put(whole)
    await writeFile(head, `${n}\n`)
    await rm(journal)
  }, 200)
  assert.deepEqual(words(await openWhole(dir)), ['new', 'new'])

  // left: refused, and no file is touched
  await crash()
  const run = async (...args: string[]) => {
    let err = ''
    const code = await main(args, {
      cwd: dir,
      out: () => {},
      err: s => void (err += s),
    })
    return { code, err }
  }
  for (const r of await Promise.all([
    run('build'),
    run('check', '--classes', '1'),
  ])) {
    assert.equal(r.code, 1)
    assert.match(r.err, /^\.culm\/journal\.json .*stopped halfway/)
  }
  const direct = await buildSite(await openProject(dir))
  assert.ok(!direct.ok)
  assert.equal(direct.problems[0]!.file, '.culm/journal.json')
  assert.equal(await exists(join(dir, 'dist')), false)
  assert.equal(await readFile(journal, 'utf8'), left)
  assert.deepEqual(await files(), half)

  // what culm mcp does when it opens the folder
  await fileStore(dir, registry)
  assert.deepEqual(await files(), old)
  assert.equal((await run('build')).code, 0)
  assert.deepEqual(words(await openWhole(dir)), ['old', 'old'])
})

test('a build says what a page asks for and leaves out, at its file and line, and still builds', async () => {
  const dir = await site()
  const about = join(dir, 'pages/about.json')
  const t = await readFile(about, 'utf8')
  await writeFile(
    about,
    t.replace(
      '"children": [',
      `"children": [
{ "id": "nowhere", "kind": "button", "name": "Go", "props": { "label": "Go", "icon": "truck", "link": { "page": "/nowhere" } } },
`,
    ),
  )
  const r = await buildSite(await openProject(dir))
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  const said = r.notices.filter(n => n.nodeId === 'nowhere')
  assert.deepEqual(
    said.map(n => [n.file, n.path]),
    [
      ['pages/about.json', 'props.icon'],
      ['pages/about.json', 'props.link'],
    ],
  )
  assert.ok(said.every(n => n.line! > 1))
})
