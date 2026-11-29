import assert from 'node:assert/strict'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { buildSite } from '../../src/build/bundle.ts'
import { RESERVED } from '../../src/folder/plugins.ts'
import { openProject } from '../../src/folder/project.ts'
import { addTarball } from '../../src/packages/add.ts'
import { readLock, writeLock, type Lock } from '../../src/packages/lock.ts'
import { SOURCES } from '../../src/shared.ts'
import { copyFixture } from '../fixtures.ts'
import { files, serve } from '../mcp/serve.ts'
import { fixtureFiles, project, tgz } from './kit.ts'

const facts = {
  scriptBytes: 0,
  hasJs: false,
  addresses: [],
  forms: 0,
  frames: 0,
  outsideLinks: 0,
  fixedOverlays: 0,
  sources: [],
  dependencies: [],
}
const entry = (from: string) => ({
  from,
  version: '1.0.0',
  fingerprint: 'sha256-' + 'a'.repeat(64),
  files: { 'a.json': 'b'.repeat(64) },
  facts,
})

test('no lock is an empty lock, and a lock round-trips in name order with an approval as it was', async () => {
  const dir = await project()
  assert.deepEqual(await readLock(dir), { packages: {} })
  const lock: Lock = {
    packages: {
      zeta: entry('zeta@1.0.0'),
      alpha: {
        ...entry('alpha@1.0.0'),
        approved: { fingerprint: 'sha256-' + 'c'.repeat(64), at: 'then' },
      },
    },
  }
  await writeLock(dir, lock)
  const text = await readFile(join(dir, 'culm.lock.json'), 'utf8')
  assert.ok(text.indexOf('"alpha"') < text.indexOf('"zeta"'))
  assert.ok(text.endsWith('}\n'))
  // facts written before acts existed carry no list of them, and load as they are
  assert.deepEqual(await readLock(dir), lock)
  // a key the lock holds that this version does not know is written back
  const more = { ...lock, note: 'kept' } as Lock
  await writeLock(dir, more)
  assert.equal(((await readLock(dir)) as Lock & { note: string }).note, 'kept')
})

test('a lock that is not a lock is an error and is never replaced', async () => {
  for (const text of [
    '',
    '{ nope',
    '[]',
    '{}',
    '{"packages":[]}',
    '{"packages":{"a":{"from":"x"}}}',
    JSON.stringify({
      packages: { a: { ...entry('a@1.0.0'), approved: { fingerprint: 1 } } },
    }),
  ]) {
    const dir = await project()
    await writeFile(join(dir, 'culm.lock.json'), text)
    await assert.rejects(readLock(dir), /culm\.lock\.json/, text)
    const r = await addTarball(dir, await tgz(await fixtureFiles()), {
      from: 'shop@1.0.0',
    })
    assert.equal(r.ok, false, text)
    assert.equal(await readFile(join(dir, 'culm.lock.json'), 'utf8'), text)
    assert.deepEqual((await readdir(dir)).sort(), [
      'culm.json',
      'culm.lock.json',
    ])
  }
})

test('packages and culm.lock.json are project sources: no output folder may be, or lie in, either', async () => {
  for (const name of ['packages', 'culm.lock.json']) {
    assert.ok(SOURCES.includes(name), name)
    assert.ok(RESERVED.test(name), name)
  }
  assert.ok(RESERVED.test('packages/out'))
  // the dot is a dot
  assert.ok(!RESERVED.test('culmXlockXjson'))
  const dir = await copyFixture('site-basic')
  const r = await buildSite(await openProject(dir), join(dir, 'packages/dist'))
  assert.equal(r.ok, false)
  assert.match(JSON.stringify(!r.ok && r.problems), /source folders/)
})

const held = async (dir: string) =>
  Object.fromEntries(
    Object.entries(await files(dir)).filter(
      ([f]) => f.startsWith('packages/') || f === 'culm.lock.json',
    ),
  )

test('no operation reaches packages/ or culm.lock.json: a batch of changes, then a restore, leave both byte for byte as they were', async () => {
  const dir = await copyFixture('site-basic')
  const added = await addTarball(dir, await tgz(await fixtureFiles()), {
    from: 'shop@1.0.0',
  })
  assert.ok(added.ok)
  const first = await held(dir)
  assert.ok(Object.keys(first).includes('packages/shop/price-table.json'))
  assert.ok(Object.keys(first).includes('culm.lock.json'))
  const { call } = await serve(dir)
  const start = (await call('describe')).json.revision
  const apply = async (key: string, ops: unknown[]) => {
    const r = await call('apply', {
      baseRevision: (await call('describe')).json.revision,
      key,
      ops,
    })
    assert.equal(r.error, false, JSON.stringify(r.json))
  }
  await apply('rename', [{ op: 'setSite', name: 'Renamed' }])
  // a person edits a package file by hand between two revisions
  await writeFile(join(dir, 'packages/shop/more.txt'), 'by hand')
  await apply('page', [
    {
      op: 'addPage',
      title: 'Third',
      slug: '/third',
      page: 'third',
      inMenu: false,
    },
  ])
  await apply('gone', [{ op: 'removePage', page: 'third' }])
  const now = await held(dir)
  assert.deepEqual(now, { ...first, 'packages/shop/more.txt': 'by hand' })
  const back = await call('restore', {
    to: start,
    baseRevision: (await call('describe')).json.revision,
    key: 'back',
  })
  assert.equal(back.error, false, JSON.stringify(back.json))
  assert.deepEqual(await held(dir), now)
  // nothing the store keeps names them
  for (const f of await readdir(join(dir, '.culm'), { recursive: true }))
    try {
      const t = await readFile(join(dir, '.culm', f), 'utf8')
      assert.ok(!t.includes('packages/') && !t.includes('culm.lock.json'), f)
    } catch {
      // a folder
    }
})
