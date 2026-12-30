import test from 'node:test'
import assert from 'node:assert/strict'
import {
  access,
  mkdtemp,
  readdir,
  readFile,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { copyFixture } from '../fixtures.ts'
import { loadFolder } from '../../src/folder/load.ts'
import { openProject } from '../../src/folder/project.ts'

test('openProject returns registry, document, map, data and links, and creates no .culm/', async () => {
  const dir = await copyFixture('site-basic')
  const before = (await readdir(dir)).sort()
  const p = await openProject(dir)
  assert.equal(p.dir, dir)
  assert.deepEqual(p.loaded.problems, [])
  assert.ok(p.loaded.doc)
  assert.ok(p.loaded.map)
  assert.ok(p.loaded.data)
  assert.equal(p.config.out, 'dist')
  assert.equal(typeof p.registry.plugins, 'function')
  assert.equal(p.links.page('/about'), '/about')
  assert.deepEqual((await readdir(dir)).sort(), before)
  await assert.rejects(access(join(dir, '.culm')))
})

test('links.file("loaf.svg") is "/assets/loaf.svg"', async () => {
  const p = await openProject(await copyFixture('site-basic'))
  assert.equal(p.links.file('loaf.svg'), '/assets/loaf.svg')
})

test('links.file encodes each segment once and keeps pre-encoded ids', async () => {
  const { file } = (await openProject(await copyFixture('site-basic'))).links
  for (const [id, url] of [
    ['hero#1.svg', '/assets/hero%231.svg'],
    ['my pic.svg', '/assets/my%20pic.svg'],
    ['café.svg', '/assets/caf%C3%A9.svg'],
    ['100%.svg', '/assets/100%25.svg'],
    ['my%20pic.svg', '/assets/my%20pic.svg'],
    ['a%2520b.svg', '/assets/a%2520b.svg'],
    ['a%3fb', '/assets/a%3Fb'],
    ['gen/x.webp', '/assets/gen/x.webp'],
    ['\ud800.svg', undefined],
  ] as const)
    assert.equal(file(id), url, id)
})

test('a piece linked outside the project is a located refusal through openProject', async () => {
  const dir = await copyFixture('site-basic')
  const outside = await mkdtemp(join(tmpdir(), 'culm-outside-'))
  try {
    await writeFile(
      join(outside, 's.json'),
      '{ "root": { "id": "s", "kind": "box" } }',
    )
    await symlink(join(outside, 's.json'), join(dir, 'pieces/x.json'))
    const p = await openProject(dir)
    assert.equal(p.loaded.doc, undefined)
    const hit = p.loaded.problems.find(q => q.file === 'pieces/x.json')
    assert.ok(hit, JSON.stringify(p.loaded.problems))
    assert.equal(hit.line, 1)
    assert.match(hit.message, /leaves the project/)
  } finally {
    await rm(outside, { recursive: true, force: true })
  }
})

test('a missing folder is a problem that names the folder, through openProject and loadFolder', async () => {
  const dir = join(tmpdir(), 'culm-no-such-folder-xyz')
  const p = await openProject(dir)
  assert.equal(p.loaded.doc, undefined)
  assert.ok(
    p.loaded.problems.some(q => q.message.includes(dir)),
    JSON.stringify(p.loaded.problems),
  )
  await assert.doesNotReject(loadFolder(dir, p.registry))
  const l = await loadFolder(dir, p.registry)
  assert.equal(l.doc, undefined)
  assert.ok(
    l.problems.some(q => q.message.includes(dir)),
    JSON.stringify(l.problems),
  )
})

test('a caller that changes config.out, config.packages or loaded.files does not change the next openProject of the unchanged folder', async () => {
  const dir = await copyFixture('site-basic')
  const scribble = (p: Awaited<ReturnType<typeof openProject>>) => {
    p.config.out = 'preview'
    ;(p.config.packages ??= {}).shop = { trusted: true }
    p.loaded.files[0]!.text = 'changed'
  }
  const first = await openProject(dir)
  const files = structuredClone(first.loaded.files)
  assert.equal(first.config.out, 'dist')
  assert.equal(first.config.packages, undefined)
  scribble(first)
  // the second open is a cache hit
  const second = await openProject(dir)
  assert.equal(second.config.out, 'dist')
  assert.equal(second.config.packages, undefined)
  assert.deepEqual(second.loaded.files, files)
  scribble(second)
  const third = await openProject(dir)
  assert.equal(third.config.out, 'dist')
  assert.equal(third.config.packages, undefined)
  assert.deepEqual(third.loaded.files, files)
})

test('an asset address never leaves assets/: an empty, dot or dot-dot segment, plain or escaped, has no address', async () => {
  const { assetUrl } = await import('../../src/shared.ts')
  for (const id of [
    '../culm-manifest.json',
    '%2e%2e/culm-manifest.json',
    'a/./b.svg',
    'a//b.svg',
    '',
    'a%2fb.svg',
    'a%5cb.svg',
    'a%00.svg',
  ])
    assert.equal(assetUrl(id), undefined, id)
  assert.equal(assetUrl('img/a b.svg'), '/assets/img/a%20b.svg')
  assert.equal(assetUrl('a%2520b.svg'), '/assets/a%2520b.svg')
  // mixed literal `%` and `%HH` falls back to encoding the raw segment; lone surrogates still return undefined
  assert.equal(assetUrl('50%_off_%20.png'), '/assets/50%25_off_%2520.png')
  assert.equal(assetUrl('\ud800%_off_%20.png'), undefined)

  const { decodePathSegments } = await import('../../src/shared.ts')
  assert.equal(
    decodePathSegments('/assets/sub/a%20b.png'),
    '/assets/sub/a b.png',
  )
  assert.equal(
    decodePathSegments('/assets/50%25_off_%2520.png'),
    '/assets/50%_off_%20.png',
  )
  for (const bad of [
    '/assets/sub%2Fpic.png',
    '/assets/sub%2fpic.png',
    '/assets/sub%5Cpic.png',
    '/assets/sub%5cpic.png',
    '/assets/a%00b.png',
    '/assets/%ZZ.png',
  ])
    assert.equal(decodePathSegments(bad), undefined, bad)
})

test('openProject bounds projectCache with LRU eviction and honours cache: false', async () => {
  const firstDir = await copyFixture('site-basic')
  const a1 = await openProject(firstDir)
  const a2 = await openProject(firstDir)
  assert.equal(a1.registry, a2.registry, 'second open is a cache hit')

  const uncachedDir = await copyFixture('site-basic')
  const u1 = await openProject(uncachedDir, { cache: false })
  const u2 = await openProject(uncachedDir, { cache: false })
  assert.notEqual(u1.registry, u2.registry, 'cache: false does not store entry')

  // Opening 33 other folders evicts the oldest cached project (firstDir)
  for (let i = 0; i < 33; i++) {
    const d = await copyFixture('site-basic')
    await openProject(d)
  }
  const a3 = await openProject(firstDir)
  assert.notEqual(a1.registry, a3.registry, 'oldest entry evicted from cache')
})

test('a block file is judged by the styles site.json has now, not by those it had when the project was first opened', async () => {
  const dir = await copyFixture('site-basic')
  const site = await readFile(join(dir, 'site.json'), 'utf8')
  const block = await readFile(join(dir, 'blocks/top.json'), 'utf8')
  const colours = (colors: object[]) =>
    writeFile(
      join(dir, 'site.json'),
      site.replace(
        '"styles": {',
        `"styles": { "colors": ${JSON.stringify(colors)},`,
      ),
    )
  const said = async () =>
    (await openProject(dir)).loaded.problems.map(p => p.file)
  await colours([{ id: 'sand', name: 'Sand', value: '#ddccaa' }])
  await writeFile(
    join(dir, 'blocks/top.json'),
    block.replace(
      '"name": "Top bar",\n        "slot": {},',
      '"name": "Top bar",\n        "slot": {}, "style": { "base": { "bg": { "style": "sand" } } },',
    ),
  )
  assert.deepEqual(await said(), [])
  await colours([])
  assert.ok((await said()).includes('blocks/top.json'))
  await colours([{ id: 'sand', name: 'Sand', value: '#ddccaa' }])
  assert.deepEqual(await said(), [])
})
