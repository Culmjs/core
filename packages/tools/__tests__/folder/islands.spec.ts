import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { buildIdentity } from '@culmjs/core'
import { buildSite } from '../../src/build/bundle.ts'
import { RESERVED } from '../../src/folder/plugins.ts'
import { openProject } from '../../src/folder/project.ts'
import { copyFixture } from '../fixtures.ts'
import { SOURCES } from '../../src/shared.ts'
import { islandWrites } from '../../src/folder/islands.ts'
import { files, serve } from '../mcp/serve.ts'

const JS = 'export default function mount(el, s) { el.textContent = s.label }\n'
const DESCRIPTOR = {
  budget: 300,
  size: { h: 100 },
  load: 'visible',
  settings: [{ key: 'label', label: 'Label', type: 'text' }],
  guide: 'A label.',
}
const sha = (t: string) => createHash('sha256').update(t).digest('hex')

/** A copy of the fixture site with `islands/<name>.js` and `.json`, and an island node on the about page. */
async function withIsland(
  js: string | null = JS,
  descriptor: unknown = DESCRIPTOR,
  name = 'counter',
) {
  const dir = await copyFixture('site-basic')
  await mkdir(join(dir, 'islands'))
  if (js !== null) await writeFile(join(dir, `islands/${name}.js`), js)
  if (descriptor !== null)
    await writeFile(
      join(dir, `islands/${name}.json`),
      typeof descriptor === 'string'
        ? descriptor
        : JSON.stringify(descriptor, null, 2),
    )
  return dir
}
const useOnAbout = async (dir: string) => {
  const about = join(dir, 'pages/about.json')
  const t = await readFile(about, 'utf8')
  await writeFile(
    about,
    t.replace(
      '"children": [',
      `"children": [
      { "id": "isl", "kind": "island", "name": "Counter", "props": { "island": "counter", "settings": { "label": "Hi" } },
        "children": [{ "id": "fb", "kind": "text", "name": "Fallback", "props": { "level": "p", "runs": [{ "text": "Fallback words" }] } }] },`,
    ),
  )
}

test('islands/counter.js beside islands/counter.json load and register as a local in-page island', async () => {
  const dir = await withIsland()
  const p = await openProject(dir)
  assert.deepEqual(p.loaded.problems, [])
  const isl = p.registry.island('counter')
  assert.ok(isl)
  assert.equal(isl.trust, 'in-page')
  assert.equal(isl.module, JS)
  assert.deepEqual(isl.size, { h: 100 })
  assert.equal(isl.load, 'visible')
  assert.equal(isl.guide, 'A label.')
  assert.ok(p.registry.plugins().some(x => x.name === 'local-islands'))
  // a folder with none registers no plug-in for them: the build identity of such a site is what it was
  const plain = await openProject(await copyFixture('site-basic'))
  assert.deepEqual(plain.registry.islands(), [])
  assert.ok(!plain.registry.plugins().some(x => x.name === 'local-islands'))
})

test('a .json without its .js is a located problem at the .json', async () => {
  const dir = await withIsland(null)
  const p = await openProject(dir)
  const hit = p.loaded.problems.filter(x => x.file === 'islands/counter.json')
  assert.equal(hit.length, 1, JSON.stringify(p.loaded.problems))
  assert.equal(hit[0]!.line, 1)
  assert.match(hit[0]!.message, /islands\/counter\.js/)
  assert.equal(p.registry.island('counter'), undefined)
})

test('a .js without its .json is a located problem at the .js', async () => {
  const dir = await withIsland(JS, null)
  const p = await openProject(dir)
  const hit = p.loaded.problems.filter(x => x.file === 'islands/counter.js')
  assert.equal(hit.length, 1, JSON.stringify(p.loaded.problems))
  assert.match(hit[0]!.message, /islands\/counter\.json/)
})

test('a syntax error in the .js is not judged at load, and the module is never run', async () => {
  const marker = join(await copyFixture('site-basic'), 'ran')
  const dir = await withIsland(
    `import('node:fs').then(f => f.writeFileSync(${JSON.stringify(marker)}, 'x'))\nexport default function ((((`,
  )
  const p = await openProject(dir)
  assert.deepEqual(p.loaded.problems, [])
  assert.ok(p.registry.island('counter'))
  await assert.rejects(readFile(marker))
})

test('a descriptor that is wrong is a located problem at its field, and the island is not registered', async () => {
  const bad = async (descriptor: unknown, at: RegExp) => {
    const p = await openProject(await withIsland(JS, descriptor))
    const hit = p.loaded.problems.filter(x => x.file === 'islands/counter.json')
    assert.ok(hit.length >= 1, JSON.stringify(p.loaded.problems))
    assert.match(hit.map(x => x.message).join(' '), at)
    assert.ok(hit[0]!.line! >= 1)
    assert.equal(p.registry.island('counter'), undefined)
    return hit
  }
  await bad({ ...DESCRIPTOR, size: {} }, /size/)
  await bad({ ...DESCRIPTOR, load: 'sometime' }, /loads/)
  await bad('{ "budget": ', /JSON/)
  const over = await bad({ ...DESCRIPTOR, budget: 25_000 }, /budget/)
  assert.equal(over[0]!.code, 'RESOURCE_LIMIT_EXCEEDED')
  assert.equal(over[0]!.measured, 25_000)
  assert.equal(over[0]!.limit, 20_000)
  const big = await bad({ ...DESCRIPTOR, budget: 10 }, /module/)
  assert.equal(big[0]!.measured, Buffer.byteLength(JS))
  await bad({ ...DESCRIPTOR, name: 'other' }, /name/)
})

test('a file name that is not an island name is a located problem', async () => {
  const dir = await withIsland(JS, DESCRIPTOR, 'Bad_Name')
  const p = await openProject(dir)
  assert.ok(
    p.loaded.problems.some(
      x =>
        x.file === 'islands/Bad_Name.js' || x.file === 'islands/Bad_Name.json',
    ),
    JSON.stringify(p.loaded.problems),
  )
})

test('islands is a source folder: an output folder may not be it or lie in it, for build and for the project file', async () => {
  assert.ok(SOURCES.includes('islands'))
  assert.ok(RESERVED.test('islands'))
  assert.ok(RESERVED.test('islands/out'))
  const dir = await withIsland()
  const r = await buildSite(await openProject(dir), join(dir, 'islands/dist'))
  assert.equal(r.ok, false)
  assert.match(JSON.stringify(!r.ok && r.problems), /source folders/)
})

test('a page uses the island: it validates against the loaded registry and builds with the module as a file', async () => {
  const dir = await withIsland()
  await useOnAbout(dir)
  const p = await openProject(dir)
  assert.deepEqual(p.loaded.problems, [])
  const r = await buildSite(p)
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  const entry = r.manifest.scripts.find(s => s.name === 'islands/counter')
  assert.ok(entry)
  assert.deepEqual(entry.pages, ['about'])
  assert.equal(entry.bytes, Buffer.byteLength(JS))
  const file = r.files.find(f =>
    /^_culm\/islands\/counter\.[0-9a-f]{8}\.js$/.test(f),
  )
  assert.ok(file, r.files.join())
  assert.equal(file, `_culm/islands/counter.${sha(JS).slice(0, 8)}.js`)
  assert.equal(await readFile(join(r.out, file), 'utf8'), JS)
  assert.ok(r.files.includes('_culm/islands.js'))
})

test('identity_follows_the_module through buildSite: a byte of the module is another build, and the island files are passed with their hashes', async () => {
  const dir = await withIsland()
  await useOnAbout(dir)
  const first = await buildSite(await openProject(dir), join(dir, 'o1'))
  assert.ok(first.ok)
  const again = await buildSite(await openProject(dir), join(dir, 'o2'))
  assert.ok(again.ok)
  assert.equal(again.manifest.build, first.manifest.build)
  const project = await openProject(dir)
  // the same inputs by hand: the project's islands/*.js and their hashes are in the list, as fonts and assets are
  assert.equal(
    first.manifest.build,
    await buildIdentity(
      project.loaded.doc!,
      project.loaded.data,
      project.registry,
      [{ path: 'islands/counter.js', sha256: sha(JS) }],
    ),
  )
  await writeFile(join(dir, 'islands/counter.js'), JS.replace('label', 'name'))
  const changed = await buildSite(await openProject(dir), join(dir, 'o3'))
  assert.ok(changed.ok)
  assert.notEqual(changed.manifest.build, first.manifest.build)
})

test('an MCP write leaves the files of islands/ as they were', async () => {
  const dir = await withIsland()
  await useOnAbout(dir)
  const { call } = await serve(dir)
  const before = await files(dir)
  const head = (await call('describe')).json
  const r = await call('apply', {
    baseRevision: head.revision,
    key: 'rename',
    ops: [{ op: 'setSite', name: 'Renamed' }],
  })
  assert.equal(r.error, false, JSON.stringify(r.json))
  const after = await files(dir)
  for (const f of ['islands/counter.js', 'islands/counter.json'])
    assert.equal(after[f], before[f], f)
  assert.deepEqual(
    Object.keys(after).filter(f => f.startsWith('islands/')),
    ['islands/counter.js', 'islands/counter.json'],
  )
})

test('a revision that would write, change or remove a file of islands/ is POLICY_VIOLATION, located at the file', () => {
  const hit = islandWrites([
    'pages/home.json',
    'islands/counter.js',
    'islands/new.json',
    'islands',
  ])
  assert.deepEqual(
    hit.map(h => [h.code, h.file, h.line]),
    [
      ['POLICY_VIOLATION', 'islands/counter.js', 1],
      ['POLICY_VIOLATION', 'islands/new.json', 1],
      ['POLICY_VIOLATION', 'islands', 1],
    ],
  )
  assert.deepEqual(
    islandWrites(['pages/a.json', 'site.json', 'effects/m.frag']),
    [],
  )
})
