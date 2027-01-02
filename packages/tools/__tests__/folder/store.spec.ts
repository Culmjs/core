import test, { after, mock } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import type { PathLike } from 'node:fs'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  rmSync,
  readdirSync,
  readFileSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import fsp, { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { apply, restore } from '@culmjs/core/ops'
import type { SiteStore } from '@culmjs/core/ops'
import { SCHEMA_VERSION } from '@culmjs/core'
import type { Registry, SiteDocument } from '@culmjs/core'
import { storeContract } from '../../../core/__tests__/ops/storeContract.ts'
import { text, twoPages } from '../../../core/__tests__/kit.ts'
import { loadFiles, readFolder, readProject } from '../../src/folder/load.ts'
import { loadPlugins } from '../../src/folder/plugins.ts'
import { openProject } from '../../src/folder/project.ts'
import { fileEdits } from '../../src/folder/write.ts'
import { writeFolderFile } from '../../src/folder/writeFile.ts'
import {
  fileStore,
  journalDamaged,
  journalFile,
  journalText,
  KEPT_REVISIONS,
  LOCK_STALE_MS,
  withFolderLock,
  writeAtomic,
} from '../../src/folder/store.ts'

const made: string[] = []
const children: ReturnType<typeof spawn>[] = []
after(async () => {
  for (const c of children) c.kill('SIGKILL')
  for (const d of made.splice(0)) await rm(d, { recursive: true, force: true })
})

type Opts = { after?(step: number): void; now?(): number }
const SITE = 'site'

/** Writes `doc` as a folder with the writer, starting from an empty project. */
async function project(doc: SiteDocument) {
  const dir = await mkdtemp(join(tmpdir(), 'culm-store-'))
  made.push(dir)
  const empty = new Map([
    ['culm.json', '{\n  "plugins": [],\n  "out": "dist"\n}\n'],
    [
      'site.json',
      JSON.stringify({ name: doc.name, look: doc.look, pages: [] }, null, 2) +
        '\n',
    ],
  ])
  const { registry } = await loadPlugins(dir, empty)
  const loaded = await loadFiles(empty, registry)
  assert.ok(loaded.doc, JSON.stringify(loaded.problems))
  const edits = fileEdits(loaded.doc, doc, loaded, registry)
  assert.deepEqual(edits.problems, [])
  for (const [f, t] of [...empty, ...Object.entries(edits.write)]) {
    await mkdir(dirname(join(dir, f)), { recursive: true })
    await writeFile(join(dir, f), t)
  }
  return { dir, registry }
}
async function open(doc: SiteDocument, options?: Opts) {
  const { dir, registry } = await project(doc)
  return { dir, registry, store: await fileStore(dir, registry, options) }
}

storeContract('file', async doc => {
  const { dir, registry } = await project(doc)
  return { store: await fileStore(dir, registry), site: SITE, registry }
})

test('an identical retry from a new fileStore of the same folder returns the first receipt', async () => {
  const { dir, registry, store } = await open(
    twoPages([text('t1', 'One')], [text('a1', 'Two')]),
  )
  const r0 = (await store.head(SITE)) as { revision: number }
  const request = {
    site: SITE,
    baseRevision: r0.revision,
    key: 'k',
    ops: [{ op: 'setText', tree: { page: 'home' }, id: 't1', text: 'A' }],
  } as Parameters<typeof apply>[2]
  const first = await apply(store, registry, request)
  assert.ok(first.ok, JSON.stringify(!first.ok && first.problems))
  const again = await apply(await fileStore(dir, registry), registry, request)
  assert.deepEqual(again, first)
})

const T = { page: 'home' }
const set = (id: string, words: string, tree: { page: string } = T) => ({
  op: 'setText',
  tree,
  id,
  text: words,
})
const req = (base: number, key: string, ops: unknown[]) =>
  ({ site: SITE, baseRevision: base, key, ops }) as Parameters<typeof apply>[2]
const headOf = async (store: SiteStore) => {
  const h = await store.head(SITE)
  assert.ok('revision' in h, JSON.stringify(h))
  return h
}
const codeOf = (r: Awaited<ReturnType<typeof apply>>) => {
  assert.ok(!r.ok)
  return r.problems[0].code
}
/** Every file under `dir` (relative path) with its text and mtime. */
function snap(dir: string, rel = ''): Record<string, string> {
  const out: Record<string, string> = {}
  for (const e of readdirSync(join(dir, rel), { withFileTypes: true })) {
    const p = rel ? `${rel}/${e.name}` : e.name
    if (e.isDirectory()) Object.assign(out, snap(dir, p), { [`${p}/`]: '' })
    else
      out[p] =
        readFileSync(join(dir, p), 'utf8') +
        '@' +
        statSync(join(dir, p)).mtimeMs
  }
  return out
}
/** The journal a crash leaves of a write of `paths`: signed, with what each file holds now and what the head revision gives it. */
async function crashed(dir: string, paths: string[]) {
  const n = readFileSync(join(dir, '.culm/head'), 'utf8').trim()
  const rec = JSON.parse(
    readFileSync(join(dir, `.culm/revisions/${n}.json`), 'utf8'),
  )
  const now = (p: string) =>
    existsSync(join(dir, p))
      ? createHash('sha256')
          .update(readFileSync(join(dir, p)))
          .digest('hex')
      : null
  writeFileSync(
    journalFile(dir),
    await journalText(dir, {
      paths,
      sums: Object.fromEntries(paths.map(p => [p, now(p)])),
      back: Object.fromEntries(paths.map(p => [p, rec.files[p] ?? null])),
    }),
  )
}
const two = () =>
  twoPages([text('t1', 'One')], [text('a1', 'Two')], { name: 'Ada' })
const both = (base: number, key: string) =>
  req(base, key, [set('t1', 'A'), set('a1', 'B', { page: 'about' })])

test('head reads no stored texts when the history is intact and there is no journal', async () => {
  const { dir, registry, store } = await open(two())
  const r0 = (await headOf(store)).revision
  assert.ok((await apply(store, registry, req(r0, 'a', [set('t1', 'A')]))).ok)
  const reads = mock.method(fsp, 'readFile')
  syncBuiltinESMExports()
  try {
    assert.equal((await headOf(store)).revision, r0 + 1)
    const blobs = join(dir, '.culm/blobs')
    const record = join(dir, '.culm/revisions', `${r0 + 1}.json`)
    const files = reads.mock.calls.map(c => String(c.arguments[0]))
    assert.equal(files.filter(f => f === record).length, 1)
    assert.deepEqual(
      files.filter(f => dirname(f) === blobs),
      [],
    )
  } finally {
    reads.mock.restore()
    syncBuiltinESMExports()
  }
})

test('each commit reads each existing revision once under the lock', async () => {
  const reads = mock.method(fsp, 'readFile')
  syncBuiltinESMExports()
  try {
    const { dir, registry, store } = await open(two(), {
      after(step) {
        // Leave out the reads by head, replay and get before commit takes the lock.
        if (step === 1) reads.mock.resetCalls()
      },
    })
    const r0 = (await headOf(store)).revision
    const check = (head: number) => {
      for (let n = r0; n <= head; n++) {
        const file = join(dir, '.culm/revisions', `${n}.json`)
        const calls = reads.mock.calls.filter(c => c.arguments[0] === file)
        assert.equal(calls.length, 1, file)
      }
    }
    const first = await apply(store, registry, req(r0, 'a', [set('t1', 'X')]))
    assert.ok(first.ok)
    assert.ok((await apply(store, registry, both(r0 + 1, 'b'))).ok)
    check(r0 + 1)
    const back = await restore(store, registry, {
      site: SITE,
      to: r0,
      baseRevision: r0 + 2,
      key: 'back',
    })
    assert.ok(back.ok)
    check(r0 + 2)
  } finally {
    reads.mock.restore()
    syncBuiltinESMExports()
  }
})

test('a commit sweeps temporary files and .old copies left by stopped writes, leaving other names and folders alone', async () => {
  const { dir, registry, store } = await open(two())
  const { revision } = await headOf(store)
  const tmp = join(dir, '.culm/tmp')
  const id = 'c25a89eb-b496-4cf6-933d-7459b1c54407'
  const folder = 'ea6e3227-2b88-4d98-b395-93b46d11b6a8.old'
  await mkdir(join(tmp, folder), { recursive: true })
  for (const name of [id, `${id}.old`, 'notes.old', `${id}.old.bak`])
    await writeFile(join(tmp, name), 'x')
  assert.ok(
    (await apply(store, registry, req(revision, 'k', [set('t1', 'A')]))).ok,
  )
  assert.deepEqual(readdirSync(tmp).sort(), [
    `${id}.old.bak`,
    folder,
    'notes.old',
  ])
})

test('an edit keeps the page file mode of 0640', async t => {
  const { dir, registry, store } = await open(two())
  const page = join(dir, 'pages/home.json')
  await chmod(page, 0o640)
  if ((statSync(page).mode & 0o777) !== 0o640)
    return t.skip('the file system does not support mode 0640')
  const { revision } = await headOf(store)
  const r = await apply(store, registry, req(revision, 'k', [set('t1', 'A')]))
  assert.ok(r.ok)
  assert.ok(readFileSync(page, 'utf8').includes('"A"'))
  assert.equal(statSync(page).mode & 0o777, 0o640)
})

test('a read-only page refuses the whole edit and keeps its contents', async () => {
  const { dir, registry, store } = await open(two())
  const page = join(dir, 'pages/about.json')
  const before = await readProject(dir)
  const { revision } = await headOf(store)
  await chmod(page, 0o444)
  try {
    await assert.rejects(apply(store, registry, both(revision, 'k')), {
      message: 'Cannot overwrite pages/about.json because it is read-only.',
    })
    assert.deepEqual(await readProject(dir), before)
    assert.equal(statSync(page).mode & 0o777, 0o444)
  } finally {
    await chmod(page, 0o644)
  }
})

for (const step of [5, 6, 7, 8])
  test(`a crash after step ${step} leaves the folder wholly old or wholly new`, async () => {
    let crash = false
    const { dir, registry, store } = await open(two(), {
      after: n => {
        if (crash && n === step) throw new Error('crash')
      },
    })
    const r0 = (await headOf(store)).revision
    const old = await readProject(dir)
    crash = true
    await assert.rejects(apply(store, registry, both(r0, 'k')), /crash/)
    const fresh = await fileStore(dir, registry)
    const files = await readProject(dir)
    const result = await fresh.replay(SITE, 'k')
    if (step === 8) {
      assert.notDeepEqual(files, old)
      assert.ok(result?.result.ok)
      assert.equal((await headOf(fresh)).revision, r0 + 1)
      assert.equal(files.get('pages/home.json')?.includes('"A"'), true)
      assert.equal(files.get('pages/about.json')?.includes('"B"'), true)
    } else {
      assert.deepEqual(files, old)
      assert.equal(result, undefined)
      assert.equal((await headOf(fresh)).revision, r0)
    }
    const left = readdirSync(join(dir, '.culm'))
    assert.ok(!left.includes('journal.json'))
    assert.ok(!left.includes('lock'))
    const head = Number(readFileSync(join(dir, '.culm/head'), 'utf8'))
    for (const f of readdirSync(join(dir, '.culm/revisions')))
      assert.ok(Number.parseInt(f, 10) <= head, f)
    // the batch can be sent again
    const again = await apply(fresh, registry, both(head, 'k2'))
    assert.ok(again.ok)
  })

const hand = (
  dir: string,
  from: string,
  to: string,
  file = 'pages/home.json',
) => {
  const p = join(dir, file)
  const t = readFileSync(p, 'utf8')
  assert.ok(t.includes(from), from)
  writeFileSync(p, t.replace(from, to))
}

test('a hand edit is named by head as the next revision and recorded as outside by the next apply', async () => {
  const { dir, registry, store } = await open(two())
  const r0 = (await headOf(store)).revision
  assert.ok(
    (await apply(store, registry, req(r0, 'a', [set('t1', 'Mine')]))).ok,
  )
  hand(dir, 'Mine', 'Hand')
  const seen = await headOf(store)
  assert.equal(
    seen.revision,
    r0 + 2,
    'head names the edit as the next revision',
  )
  assert.ok(!existsSync(join(dir, `.culm/revisions/${r0 + 2}.json`)))
  // before any apply, that revision reads as the document head holds
  assert.deepEqual(await store.get(SITE, r0 + 2), seen.doc)
  const r = await apply(
    store,
    registry,
    req(r0 + 1, 'b', [set('a1', 'X', { page: 'about' })]),
  )
  assert.equal(codeOf(r), 'REVISION_CONFLICT')
  assert.equal(await store.replay(SITE, 'b'), undefined)
  assert.equal((await headOf(store)).revision, r0 + 2)
  const ok = await apply(
    store,
    registry,
    req(r0 + 2, 'b', [set('a1', 'X', { page: 'about' })]),
  )
  assert.ok(ok.ok && ok.revision === r0 + 3)
  const rec = JSON.parse(
    readFileSync(join(dir, `.culm/revisions/${r0 + 2}.json`), 'utf8'),
  )
  assert.equal(rec.by, 'outside')
  assert.deepEqual(await store.get(SITE, r0 + 2), seen.doc)
})

test('a commit marked blind is refused at a hand edit and writes nothing; unmarked it commits as before', async () => {
  const { dir, registry, store } = await open(two())
  const r0 = (await headOf(store)).revision
  assert.ok(
    (await apply(store, registry, req(r0, 'a', [set('t1', 'Mine')]))).ok,
  )
  hand(dir, 'Mine', 'Hand')
  const named = (await headOf(store)).revision
  const blind = {
    ...store,
    commit: (s: string, c: Parameters<SiteStore['commit']>[1]) =>
      store.commit(s, { ...c, blind: true } as never),
  } as SiteStore
  const ops = [set('a1', 'X', { page: 'about' })]
  const refused = await apply(blind, registry, req(named, 'b', ops))
  assert.equal(codeOf(refused), 'REVISION_CONFLICT')
  assert.ok(!refused.ok && refused.problems[0]!.message.includes('read it'))
  assert.ok(
    !existsSync(join(dir, `.culm/revisions/${named}.json`)),
    'no outside record',
  )
  assert.equal(await store.replay(SITE, 'b'), undefined)
  assert.ok(readFileSync(join(dir, 'pages/home.json'), 'utf8').includes('Hand'))
  const ok = await apply(store, registry, req(named, 'b', ops))
  assert.ok(ok.ok && ok.revision === named + 1, JSON.stringify(ok))
  // a blind commit on a folder nobody edited commits
  const clean = await apply(blind, registry, req(named + 1, 'c', ops))
  assert.ok(clean.ok, JSON.stringify(clean))
})

test('a blind commit on a folder with no history is refused over a hand edit named after it, and commits otherwise', async () => {
  const blindOf = (store: SiteStore) =>
    ({
      ...store,
      commit: (s: string, c: Parameters<SiteStore['commit']>[1]) =>
        store.commit(s, { ...c, blind: true } as never),
    }) as SiteStore
  const ops = [set('a1', 'X', { page: 'about' })]
  // nobody edited the folder since the number was named: a blind commit commits
  const clean = await open(two())
  const n0 = (await headOf(clean.store)).revision
  const ok = await apply(
    blindOf(clean.store),
    clean.registry,
    req(n0, 'a', ops),
  )
  assert.ok(ok.ok, JSON.stringify(ok))
  // another reader named the number after a hand edit: the writer that never read it is refused, and writes nothing
  for (const how of ['named', 'refused'] as const) {
    const { dir, registry, store } = await open(two())
    const first = (await headOf(store)).revision
    hand(dir, 'One', 'Hand')
    if (how === 'refused')
      assert.equal(
        codeOf(await apply(store, registry, req(first, 'x', ops))),
        'REVISION_CONFLICT',
      )
    const named = (await headOf(store)).revision
    assert.notEqual(named, first)
    const refused = await apply(blindOf(store), registry, req(named, 'b', ops))
    assert.equal(codeOf(refused), 'REVISION_CONFLICT', how)
    assert.ok(!refused.ok && refused.problems[0]!.message.includes('read it'))
    assert.ok(
      !existsSync(join(dir, '.culm')) ||
        !existsSync(join(dir, `.culm/revisions/${named}.json`)),
    )
    assert.ok(
      readFileSync(join(dir, 'pages/home.json'), 'utf8').includes('Hand'),
    )
    // the same write from a caller that read it commits
    const read = await apply(store, registry, req(named, 'b', ops))
    assert.ok(read.ok, JSON.stringify(read))
  }
})

test('a refused write on a folder with no history leaves the edit it did not read unread', async () => {
  const { dir, registry, store } = await open(two())
  const blindOf = (st: SiteStore) =>
    ({
      ...st,
      commit: (s: string, c: Parameters<SiteStore['commit']>[1]) =>
        st.commit(s, { ...c, blind: true } as never),
    }) as SiteStore
  const ops = [set('a1', 'X', { page: 'about' })]
  const headAtRead = await store.head(SITE)
  const read = (await headOf(store)).revision
  hand(dir, 'One', 'Hand')
  // a concurrent reader names the edit; the session still holds the older number and is refused
  const named = (await headOf(store)).revision
  assert.notEqual(named, read)
  // (its write read the head before the edit was named, so it reaches the commit)
  const stale = { ...store, head: async () => headAtRead } as SiteStore
  assert.equal(
    codeOf(await apply(stale, registry, req(read, 'a', ops))),
    'REVISION_CONFLICT',
  )
  assert.ok(
    !existsSync(join(dir, '.culm/head')),
    'the refusal recorded nothing',
  )
  // a write from the edit's number that never read it is still refused, and one that read it commits
  const refused = await apply(blindOf(store), registry, req(named, 'b', ops))
  assert.equal(codeOf(refused), 'REVISION_CONFLICT')
  assert.ok(!refused.ok && refused.problems[0]!.message.includes('read it'))
  const ok = await apply(store, registry, req(named, 'b', ops))
  assert.ok(ok.ok, JSON.stringify(ok))
})

test('a blind retry of a write that committed gets its receipt after a hand edit, and another blind write is refused', async () => {
  const { dir, registry, store } = await open(two())
  const ops = [set('a1', 'X', { page: 'about' })]
  const r0 = (await headOf(store)).revision
  assert.ok(
    (await apply(store, registry, req(r0, 'first', [set('t1', 'Mine')]))).ok,
  )
  const n = (await headOf(store)).revision
  const headAtN = await store.head(SITE)
  const blind = (st: SiteStore) =>
    ({
      ...st,
      commit: (s: string, c: Parameters<SiteStore['commit']>[1]) =>
        st.commit(s, { ...c, blind: true } as never),
    }) as SiteStore
  const first = await apply(blind(store), registry, req(n, 'k', ops))
  assert.ok(first.ok, JSON.stringify(first))
  hand(dir, 'Mine', 'Hand')
  // a second copy of the request read the head and the replay before the first committed
  const late = blind({
    ...store,
    head: async () => headAtN,
    replay: async () => undefined,
  })
  const again = await apply(late, registry, req(n, 'k', ops))
  assert.ok(again.ok, JSON.stringify(again))
  assert.deepEqual(again, first)
  // the same key with other content is a key conflict, as the replay says
  assert.equal(
    codeOf(
      await apply(
        late,
        registry,
        req(n, 'k', [set('a1', 'Y', { page: 'about' })]),
      ),
    ),
    'KEY_CONFLICT',
  )
  // a retry that is not blind, and whose read of the folder is out of date, gets the receipt too, not "changed again"
  const stamped = {
    ...store,
    head: async () => headAtN,
    replay: async () => undefined,
    commit: (s: string, c: Parameters<SiteStore['commit']>[1]) =>
      store.commit(s, { ...c, saw: 'an older read' } as never),
  } as SiteStore
  assert.deepEqual(await apply(stamped, registry, req(n, 'k', ops)), first)
  // a blind write that would make a new revision is still refused
  const other = await apply(late, registry, req(n, 'other', ops))
  assert.equal(codeOf(other), 'REVISION_CONFLICT')
  assert.ok(!other.ok && other.problems[0]!.message.includes('read it'))
  assert.ok(readFileSync(join(dir, 'pages/home.json'), 'utf8').includes('Hand'))
})

test('the base head named for a hand edit is applied on top of it', async () => {
  const { dir, registry, store } = await open(two())
  const r0 = (await headOf(store)).revision
  assert.ok(
    (await apply(store, registry, req(r0, 'a', [set('t1', 'Mine')]))).ok,
  )
  hand(dir, 'Mine', 'Hand')
  const named = (await headOf(store)).revision
  assert.equal(named, r0 + 2)
  const ok = await apply(
    store,
    registry,
    req(named, 'b', [set('a1', 'X', { page: 'about' })]),
  )
  assert.ok(ok.ok && ok.revision === r0 + 3, JSON.stringify(ok))
  const rec = JSON.parse(
    readFileSync(join(dir, `.culm/revisions/${r0 + 2}.json`), 'utf8'),
  )
  assert.equal(rec.by, 'outside')
  assert.ok(readFileSync(join(dir, 'pages/home.json'), 'utf8').includes('Hand'))
})

test('a second hand edit after head named the first one makes the apply REVISION_CONFLICT', async () => {
  const { dir, registry, store } = await open(two())
  const r0 = (await headOf(store)).revision
  assert.ok(
    (await apply(store, registry, req(r0, 'a', [set('t1', 'Mine')]))).ok,
  )
  hand(dir, 'Mine', 'Hand')
  assert.equal((await headOf(store)).revision, r0 + 2)
  hand(dir, 'Hand', 'Again')
  const r = await apply(
    store,
    registry,
    req(r0 + 2, 'b', [set('a1', 'X', { page: 'about' })]),
  )
  assert.equal(codeOf(r), 'REVISION_CONFLICT')
  assert.equal(await store.replay(SITE, 'b'), undefined)
  assert.ok(
    readFileSync(join(dir, 'pages/home.json'), 'utf8').includes('Again'),
  )
  // the number named for the first edit never names the second
  assert.equal(await store.get(SITE, r0 + 2), undefined)
  const now = (await headOf(store)).revision
  assert.ok(now > r0 + 2)
  const ok = await apply(
    store,
    registry,
    req(now, 'b', [set('a1', 'X', { page: 'about' })]),
  )
  assert.ok(ok.ok && ok.revision === now + 1)
  const rec = JSON.parse(
    readFileSync(join(dir, `.culm/revisions/${now}.json`), 'utf8'),
  )
  assert.equal(rec.by, 'outside')
  assert.ok(
    readFileSync(join(dir, 'pages/home.json'), 'utf8').includes('Again'),
  )
})

test('a hand save read after head named an earlier one applies at once, and the earlier number stays refused', async () => {
  const { dir, registry, store } = await open(two())
  const r0 = (await headOf(store)).revision
  assert.ok(
    (await apply(store, registry, req(r0, 'a', [set('t1', 'Mine')]))).ok,
  )
  hand(dir, 'Mine', 'Hand')
  const first = (await headOf(store)).revision
  hand(dir, 'Hand', 'Again')
  const second = (await headOf(store)).revision
  assert.notEqual(second, first)
  const ok = await apply(
    store,
    registry,
    req(second, 'b', [set('a1', 'X', { page: 'about' })]),
  )
  assert.ok(ok.ok && ok.revision === second + 1, JSON.stringify(ok))
  assert.ok(
    readFileSync(join(dir, 'pages/home.json'), 'utf8').includes('Again'),
  )
  const stale = await apply(
    store,
    registry,
    req(first, 'c', [set('a1', 'Y', { page: 'about' })]),
  )
  assert.equal(codeOf(stale), 'REVISION_CONFLICT')
})

test('a save between the read and the commit of a named hand edit is REVISION_CONFLICT, read again', async () => {
  const { dir, registry, store } = await open(two())
  const r0 = (await headOf(store)).revision
  assert.ok(
    (await apply(store, registry, req(r0, 'a', [set('t1', 'Mine')]))).ok,
  )
  hand(dir, 'Mine', 'Hand')
  const named = (await headOf(store)).revision
  const held: SiteStore = {
    ...store,
    commit: async (s, c) => (hand(dir, 'Hand', 'Again'), store.commit(s, c)),
  }
  const r = await apply(
    held,
    registry,
    req(named, 'b', [set('a1', 'X', { page: 'about' })]),
  )
  assert.equal(codeOf(r), 'REVISION_CONFLICT')
  assert.deepEqual(r.ok ? [] : r.problems, [
    {
      code: 'REVISION_CONFLICT',
      message: 'The folder changed again after it was read; read it again.',
      path: 'baseRevision',
    },
  ])
  assert.ok(
    readFileSync(join(dir, 'pages/home.json'), 'utf8').includes('Again'),
  )
  const now = (await headOf(store)).revision
  assert.ok(
    (
      await apply(
        store,
        registry,
        req(now, 'c', [set('a1', 'X', { page: 'about' })]),
      )
    ).ok,
  )
})

test('a commit that names the files its caller last read is judged by them, not by the files head named first', async () => {
  const { dir, registry, store } = await open(two())
  const r0 = (await headOf(store)).revision
  assert.ok(
    (await apply(store, registry, req(r0, 'a', [set('t1', 'Mine')]))).ok,
  )
  hand(dir, 'Mine', 'Hand')
  assert.equal((await headOf(store)).revision, r0 + 2)
  hand(dir, 'Hand', 'Again')
  // the second save is named by a new number; the first one reads as nothing
  const read = await headOf(store)
  assert.equal(read.revision, r0 + 3)
  const saw = (stamp: string | undefined) =>
    ({
      ...store,
      commit: (s, c) => store.commit(s, { ...c, saw: stamp } as never),
    }) as SiteStore
  // what it read is not what is there now
  assert.equal(
    codeOf(
      await apply(
        saw('stale'),
        registry,
        req(read.revision, 'b', [set('a1', 'X', { page: 'about' })]),
      ),
    ),
    'REVISION_CONFLICT',
  )
  // a retry with the same stale read, now that the revision is recorded, is still refused
  assert.equal(
    codeOf(
      await apply(
        saw('stale'),
        registry,
        req(read.revision, 'b', [set('a1', 'X', { page: 'about' })]),
      ),
    ),
    'REVISION_CONFLICT',
  )
  const ok = await apply(
    saw(read.readStamp),
    registry,
    req(read.revision, 'b', [set('a1', 'X', { page: 'about' })]),
  )
  assert.ok(ok.ok && ok.revision === r0 + 4, JSON.stringify(ok))
  const rec = JSON.parse(
    readFileSync(join(dir, `.culm/revisions/${r0 + 3}.json`), 'utf8'),
  )
  assert.ok(
    Object.values(rec.files).some(h =>
      readFileSync(join(dir, '.culm/blobs', h as string), 'utf8').includes(
        'Again',
      ),
    ),
  )
})

test('several hand saves between two batches are one outside revision', async () => {
  const { dir, registry, store } = await open(two())
  const r0 = (await headOf(store)).revision
  assert.ok(
    (await apply(store, registry, req(r0, 'a', [set('t1', 'Mine')]))).ok,
  )
  hand(dir, 'Mine', 'H1')
  hand(dir, 'H1', 'H2')
  hand(dir, 'Two', 'H3', 'pages/about.json')
  assert.equal(
    codeOf(await apply(store, registry, req(r0 + 1, 'b', [set('t1', 'Z')]))),
    'REVISION_CONFLICT',
  )
  assert.equal((await headOf(store)).revision, r0 + 2)
  const ok = await apply(store, registry, req(r0 + 2, 'b', [set('t1', 'Z')]))
  assert.ok(ok.ok && ok.revision === r0 + 3)
  assert.deepEqual(
    readdirSync(join(dir, '.culm/revisions')).sort(),
    [r0, r0 + 1, r0 + 2, r0 + 3].map(n => `${n}.json`),
  )
})

test('check, build and head write nothing to .culm/', async () => {
  const { dir, registry, store } = await open(two())
  const r0 = (await headOf(store)).revision
  assert.ok((await apply(store, registry, req(r0, 'a', [set('t1', 'A')]))).ok)
  const before = snap(join(dir, '.culm'))
  hand(dir, '"A"', '"Hand"') // an unrecorded hand edit is not recorded by reading
  const s = await fileStore(dir, registry)
  await headOf(s)
  await s.get(SITE, r0)
  await s.get(SITE, -1)
  await s.replay(SITE, 'a')
  await headOf(store)
  assert.deepEqual(snap(join(dir, '.culm')), before)
  // and a folder that never had a history stays without one
  const plain = await project(two())
  const s2 = await fileStore(plain.dir, plain.registry)
  await headOf(s2)
  await s2.get(SITE, 5)
  await s2.replay(SITE, 'k')
  assert.ok(!readdirSync(plain.dir).includes('.culm'))
})

test('a file that changed between plan and write is SOURCE_CONFLICT and nothing is written', async () => {
  let dir = ''
  let on = false
  const o = await open(two(), {
    after: n => {
      if (on && n === 2) {
        on = false
        hand(dir, '"One"', '"Late"')
      }
    },
  })
  dir = o.dir
  const r0 = (await headOf(o.store)).revision
  on = true
  const r = await apply(o.store, o.registry, req(r0, 'k', [set('t1', 'A')]))
  assert.equal(codeOf(r), 'SOURCE_CONFLICT')
  const t = readFileSync(join(dir, 'pages/home.json'), 'utf8')
  assert.ok(t.includes('"Late"') && !t.includes('"A"'))
  assert.equal(await o.store.replay(SITE, 'k'), undefined)
  assert.ok(!readdirSync(join(dir, '.culm')).includes('journal.json'))
  assert.ok(!readdirSync(join(dir, '.culm')).includes('lock'))
})

/** Commits `ops` on a fresh folder; at hook(3) `mutate` changes the planned document. */
async function mutated(ops: unknown[], mutate?: (doc: SiteDocument) => void) {
  let doc: SiteDocument | undefined
  const o = await open(two(), {
    after: n => {
      if (n === 3 && doc && mutate) mutate(doc)
    },
  })
  const wrapped: SiteStore = {
    ...o.store,
    commit: (site, c) => {
      doc = c.doc
      return o.store.commit(site, c)
    },
  }
  const r0 = (await headOf(o.store)).revision
  const files = () =>
    Object.entries(snap(o.dir)).filter(([p]) => !p.startsWith('.culm'))
  const before = files()
  const r = await apply(wrapped, o.registry, req(r0, 'k', ops))
  return { o, r, same: () => assert.deepEqual(files(), before) }
}
const refused = async (m: Awaited<ReturnType<typeof mutated>>) => {
  assert.equal(codeOf(m.r), 'SOURCE_CONFLICT')
  m.same()
  const culm = readdirSync(join(m.o.dir, '.culm'))
  assert.ok(!culm.includes('journal.json') && !culm.includes('lock'))
}
// the files never carry schemaVersion, so they load to the current one: a defined value that differs and loads cleanly
const rename = (doc: SiteDocument) => Object.assign(doc, { schemaVersion: 999 })

test('a commit whose files do not load to the planned document is refused, with a message', async () => {
  const m = await mutated([set('t1', 'A')], rename)
  await refused(m)
  assert.match(JSON.stringify(m.r), /do not load to the planned document/)
})

// ponytail: no fonts arm. `fonts` is written to site.json whenever the plan changes it and read back as written, so no defined fonts value both loads cleanly and differs from the plan.
test('with the look unchanged a mismatch confined to styles is refused by the comparison', async () => {
  // the loader fills a styles object from the look, so a bare `{}` plan loads to something else without any loader problem
  const m = await mutated([set('t1', 'A')], d =>
    Object.assign(d, { styles: {} as never }),
  )
  await refused(m)
  assert.match(JSON.stringify(m.r), /do not load to the planned document/)
})

test('a -0 in the plan commits: the file holds 0 and the plan is compared as JSON', async () => {
  const m = await mutated([set('t1', 'A')], d => {
    const n = d.pages[1]!.root.children![0]! as unknown as {
      style: { base: Record<string, unknown> }
    }
    n.style = { ...n.style, base: { ...n.style?.base, opacity: -0 } }
  })
  assert.ok(m.r.ok, JSON.stringify(m.r))
})

for (const key of ['headingFont', 'bodyFont'] as const)
  test(`a setLook that changes ${key} on a folder without fonts commits`, async () => {
    const o = await open(two())
    const r0 = (await headOf(o.store)).revision
    const h = await headOf(o.store)
    assert.ok('doc' in h)
    const look = { ...h.doc.look, [key]: 'sys:mono' }
    const r = await apply(
      o.store,
      o.registry,
      req(r0, 'k', [{ op: 'setLook', look }]),
    )
    assert.ok(r.ok, JSON.stringify(r))
  })

test('a second process holding the lock makes commit wait and then succeed', async () => {
  const { dir, registry, store } = await open(two())
  const r0 = (await headOf(store)).revision
  mkdirSync(join(dir, '.culm'), { recursive: true })
  writeFileSync(
    join(dir, '.culm/lock'),
    JSON.stringify({ pid: process.pid, time: Date.now() }),
  )
  const t0 = Date.now()
  setTimeout(() => void rm(join(dir, '.culm/lock')), 300)
  const r = await apply(store, registry, req(r0, 'k', [set('t1', 'A')]))
  assert.ok(r.ok)
  assert.ok(Date.now() - t0 >= 250, 'it waited')
  assert.ok(!readdirSync(join(dir, '.culm')).includes('lock'))
})

// Clear the planted locks on failure so a regression cannot leave the test waiting a minute.
async function checkFolderLock(dir: string) {
  const path = join(dir, '.culm', 'lock')
  let timedOut = false
  const rescue = setTimeout(() => {
    timedOut = true
    rmSync(path, { force: true })
    rmSync(`${path}.takeover`, { force: true })
  }, 5000)
  try {
    await withFolderLock(dir, async () => {
      assert.ok(!timedOut, 'the abandoned lock blocked the next writer')
      assert.equal(JSON.parse(readFileSync(path, 'utf8')).pid, process.pid)
    })
  } finally {
    clearTimeout(rescue)
  }
  assert.deepEqual(readdirSync(dir), [])
}

test('empty lock and takeover files left by a crash are reclaimed quietly even after the clock goes back', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'culm-lock-'))
  made.push(dir)
  await mkdir(join(dir, '.culm'))
  const future = new Date(Date.now() + 90_000)
  for (const name of ['lock', 'lock.takeover']) {
    const path = join(dir, '.culm', name)
    await writeFile(path, '')
    utimesSync(path, future, future)
  }
  const notice = t.mock.method(console, 'error', () => {})
  await checkFolderLock(dir)
  assert.equal(notice.mock.callCount(), 0)
})

test('a disk without hard links (ENOTSUP) takes the folder lock and recovers empty locks after a crash', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'culm-lock-'))
  made.push(dir)
  const fault = mock.method(fsp, 'link', async () => {
    throw Object.assign(new Error('no hard links'), { code: 'ENOTSUP' })
  })
  syncBuiltinESMExports()
  try {
    await checkFolderLock(dir)
    assert.ok(fault.mock.callCount() > 0)

    // A writer can stop between opening either file exclusively and filling it.
    await mkdir(join(dir, '.culm'))
    await writeFile(join(dir, '.culm', 'lock'), '')
    await writeFile(join(dir, '.culm', 'lock.takeover'), '')
    const start = performance.now()
    await checkFolderLock(dir)
    assert.ok(
      performance.now() - start >= 500,
      'gave the writer time to fill the lock',
    )
  } finally {
    fault.mock.restore()
    syncBuiltinESMExports()
  }
})

test('a reused pid gets one wait message and expires one stale interval after the last refresh despite clock rollback', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'culm-lock-'))
  made.push(dir)
  await mkdir(join(dir, '.culm'))
  const path = join(dir, '.culm', 'lock')
  await writeFile(path, '')
  const future = Date.now() + 90_000
  // Observe the lock at these elapsed times. The writer fills it between
  // the first two reads and refreshes it at 20 s, then its pid is reused.
  const times = [0, 100, 3000, 20_000, 61_000, 65_000, 80_000]
  let elapsed = 0
  t.mock.method(performance, 'now', () => elapsed)
  const notice = t.mock.method(console, 'error', () => {
    assert.equal(elapsed, 3000)
  })
  const realStat = fsp.stat
  const clock = mock.method(
    fsp,
    'stat',
    async (...a: Parameters<typeof realStat>) => {
      if (String(a[0]) !== path) return realStat(...a)
      elapsed = times.shift() ?? elapsed
      if (elapsed === 20_000)
        utimesSync(path, new Date(future), new Date(future))
      const s = await realStat(...a)
      if (elapsed === 0)
        writeFileSync(path, JSON.stringify({ pid: process.pid, time: future }))
      return s
    },
  )
  syncBuiltinESMExports()
  try {
    await checkFolderLock(dir)
  } finally {
    clock.mock.restore()
    syncBuiltinESMExports()
  }
  assert.equal(elapsed, 20_000 + LOCK_STALE_MS)
  assert.equal(notice.mock.callCount(), 1)
  const message = String(notice.mock.calls[0]!.arguments[0])
  assert.match(message, /waiting/i)
  assert.ok(message.includes(path))
})

test('a stale lock is taken over by exactly one of two contenders', async () => {
  const NOW = 1_700_000_000_000
  const log: string[] = []
  const hook = (name: string) => (n: number) => {
    if (n === 1) log.push(`in ${name}`)
    if (n === 9) log.push(`out ${name}`)
  }
  const { dir, registry } = await project(two())
  mkdirSync(join(dir, '.culm'), { recursive: true })
  const was = NOW - LOCK_STALE_MS - 1000
  writeFileSync(
    join(dir, '.culm/lock'),
    JSON.stringify({ pid: process.pid, time: was }),
  )
  // a lock left that long ago was last touched then too: a contender reads the file's time with the time written in it
  utimesSync(join(dir, '.culm/lock'), new Date(was), new Date(was))
  const a = await fileStore(dir, registry, { now: () => NOW, after: hook('a') })
  const b = await fileStore(dir, registry, { now: () => NOW, after: hook('b') })
  const r0 = (await headOf(a)).revision
  const [x, y] = await Promise.all([
    apply(a, registry, req(r0, 'ka', [set('t1', 'A')])),
    apply(b, registry, req(r0, 'kb', [set('t1', 'B')])),
  ])
  assert.deepEqual([x.ok, y.ok].sort(), [false, true])
  assert.equal(codeOf(x.ok ? y : x), 'REVISION_CONFLICT')
  assert.equal(log.length, 4, log.join())
  assert.equal(log[0].slice(3), log[1].slice(4), `no overlap: ${log.join()}`)
  assert.ok(log[0].startsWith('in') && log[1].startsWith('out'))
  assert.ok(!readdirSync(join(dir, '.culm')).includes('lock'))
})

let grown: Promise<{
  dir: string
  registry: Registry
  store: SiteStore
  r0: number
}>
const grow = () =>
  (grown ??= (async () => {
    const o = await open(two())
    const r0 = (await headOf(o.store)).revision
    for (let i = 0; i < KEPT_REVISIONS + 1; i++) {
      const r = await apply(
        o.store,
        o.registry,
        req(r0 + i, `k${i}`, [set('t1', `v${i}`)]),
      )
      assert.ok(r.ok, `${i}`)
      if (i === KEPT_REVISIONS - 1) {
        // 200 commits and the first revision: 201 records, the oldest goes
        assert.equal(await o.store.get(SITE, r0), undefined)
        assert.ok(await o.store.get(SITE, r0 + 1))
      }
    }
    return { ...o, r0 }
  })())

test('revision 201 prunes the oldest and its unshared blobs; restore to it is UNSUPPORTED_CAPABILITY', async () => {
  const { dir, registry, store, r0 } = await grow()
  const recs = readdirSync(join(dir, '.culm/revisions'))
  assert.equal(recs.length, KEPT_REVISIONS)
  const kept = new Set<string>()
  for (const f of recs)
    for (const h of Object.values(
      JSON.parse(readFileSync(join(dir, '.culm/revisions', f), 'utf8'))
        .files as Record<string, string>,
    ))
      kept.add(h)
  assert.deepEqual(
    readdirSync(join(dir, '.culm/blobs')).sort(),
    [...kept].sort(),
  )
  assert.equal(await store.get(SITE, r0 + 1), undefined)
  assert.ok(await store.get(SITE, r0 + 2))
  const head = await headOf(store)
  const r = await restore(store, registry, {
    site: SITE,
    to: r0 + 1,
    baseRevision: head.revision,
    key: 'rr',
  })
  assert.equal(codeOf(r), 'UNSUPPORTED_CAPABILITY')
})

test('a key of a pruned revision is treated as new', async () => {
  const { store, registry } = await grow()
  assert.equal(await store.replay(SITE, 'k0'), undefined)
  assert.ok(await store.replay(SITE, 'k1'))
  const head = await headOf(store)
  const r = await apply(
    store,
    registry,
    req(head.revision, 'k0', [set('t1', 'again')]),
  )
  assert.ok(r.ok && r.revision === head.revision + 1)
})

test('two servers name a folder nobody has written to alike, whatever the clock says, and an older file put back in between is a new number', async () => {
  const { dir, registry } = await project(two())
  const at = (later: number) =>
    fileStore(dir, registry, { now: () => Date.now() + later })
  const n = (await headOf(await at(0))).revision
  assert.equal((await headOf(await at(60_000))).revision, n)
  // whole seconds: the change has to fall in a later one
  await new Promise(r => setTimeout(r, 1100))
  const about = join(dir, 'pages/about.json')
  writeFileSync(about, readFileSync(about, 'utf8').replace('Two', 'Older'))
  const past = new Date(1_700_000_000_000)
  utimesSync(about, past, past)
  const c = await at(0)
  assert.notEqual((await headOf(c)).revision, n)
  const late = await apply(await at(0), registry, req(n, 'k', [set('t1', 'A')]))
  assert.equal(late.ok, false)
})

test('a deleted .culm/ starts at a number higher than any earlier one', async () => {
  const { dir, registry } = await project(two())
  const s1 = await fileStore(dir, registry, { now: () => 1_000_000_000_000 })
  const r0 = (await headOf(s1)).revision
  assert.equal(r0, 1_000_000_000)
  assert.ok((await apply(s1, registry, req(r0, 'a', [set('t1', 'A')]))).ok)
  assert.ok((await apply(s1, registry, req(r0 + 1, 'b', [set('t1', 'B')]))).ok)
  await rm(join(dir, '.culm'), { recursive: true })
  const s2 = await fileStore(dir, registry, { now: () => 1_000_000_100_000 })
  const n = (await headOf(s2)).revision
  assert.ok(n > r0 + 2, `${n}`)
  assert.equal(await s2.replay(SITE, 'a'), undefined)
  assert.ok((await apply(s2, registry, req(n, 'c', [set('t1', 'C')]))).ok)
  assert.equal((await headOf(s2)).revision, n + 1)
})

test('files that do not load: head returns located problems and records nothing', async () => {
  const { dir, registry, store } = await open(two())
  const r0 = (await headOf(store)).revision
  assert.ok((await apply(store, registry, req(r0, 'a', [set('t1', 'A')]))).ok)
  const before = snap(join(dir, '.culm'))
  writeFileSync(join(dir, 'pages/about.json'), '{ "id": ')
  const h = await store.head(SITE)
  assert.ok('problems' in h && h.problems.length > 0)
  assert.equal((h.problems[0] as { file?: string }).file, 'pages/about.json')
  const r = await apply(store, registry, req(r0 + 1, 'b', [set('t1', 'B')]))
  assert.ok(!r.ok)
  const s = await fileStore(dir, registry)
  assert.ok('problems' in (await s.head(SITE)))
  assert.deepEqual(snap(join(dir, '.culm')), before)
})

test('get(revision) returns the document of that revision with comments ignored and without touching the disk', async () => {
  const { dir, registry, store } = await open(two())
  const first = await headOf(store)
  assert.ok(
    (await apply(store, registry, req(first.revision, 'a', [set('t1', 'A')])))
      .ok,
  )
  const second = await headOf(store)
  const p = join(dir, 'pages/home.json')
  writeFileSync(p, '// a note by hand\n' + readFileSync(p, 'utf8'))
  assert.equal(
    codeOf(
      await apply(store, registry, req(second.revision, 'b', [set('t1', 'B')])),
    ),
    'REVISION_CONFLICT',
  )
  const outside = await headOf(store)
  assert.deepEqual(outside.doc, second.doc, 'a comment changes no document')
  assert.deepEqual(await store.get(SITE, outside.revision), second.doc)
  // the project files are gone; the revisions are not
  for (const f of ['pages', 'pieces', 'blocks', 'data'])
    await rm(join(dir, f), { recursive: true, force: true })
  await rm(join(dir, 'site.json'))
  const s = await fileStore(dir, registry)
  assert.deepEqual(await s.get(SITE, first.revision), first.doc)
  assert.deepEqual(await s.get(SITE, second.revision), second.doc)
  assert.deepEqual(readdirSync(dir).sort(), ['.culm', 'culm.json'])
})

// Review Focus 5
const damages: [string, (dir: string, head: number) => string, RegExp][] = [
  [
    'head empty',
    dir => (writeFileSync(join(dir, '.culm/head'), ''), '.culm/head'),
    /write revision \d+ into \.culm\/head/,
  ],
  [
    'head not a number',
    dir => (writeFileSync(join(dir, '.culm/head'), 'abc\n'), '.culm/head'),
    /write revision \d+ into \.culm\/head/,
  ],
  [
    'a revision record that does not parse',
    (dir, head) => (
      writeFileSync(join(dir, `.culm/revisions/${head}.json`), '{ "files": '),
      `.culm/revisions/${head}.json`
    ),
    /write revision \d+ into \.culm\/head/,
  ],
  [
    'head deleted while revisions exist',
    dir => (rmSync(join(dir, '.culm/head')), '.culm/head'),
    /write revision \d+ into \.culm\/head/,
  ],
  [
    'a non-head record that does not parse',
    (dir, head) => (
      writeFileSync(join(dir, `.culm/revisions/${head - 1}.json`), 'nope'),
      `.culm/revisions/${head - 1}.json`
    ),
    /delete \.culm\/revisions\/\d+\.json/,
  ],
  [
    'a blob missing',
    (dir, head) => {
      const rec = JSON.parse(
        readFileSync(join(dir, `.culm/revisions/${head}.json`), 'utf8'),
      ) as { files: Record<string, string> }
      const h = rec.files['pages/home.json']
      rmSync(join(dir, '.culm/blobs', h))
      return `.culm/blobs/${h}`
    },
    /write revision \d+ into \.culm\/head/,
  ],
]
for (const [damage, hurt, advice] of damages)
  test(`${damage}: head returns a problem naming the file, and nothing is rewritten`, async () => {
    const { dir, registry, store } = await open(two())
    const r0 = (await headOf(store)).revision
    assert.ok((await apply(store, registry, req(r0, 'a', [set('t1', 'A')]))).ok)
    const r1 = r0 + 1
    assert.ok((await apply(store, registry, req(r1, 'b', [set('t1', 'B')]))).ok)
    const head = r1 + 1
    const file = hurt(dir, head)
    const before = snap(join(dir, '.culm'))
    const s = await fileStore(dir, registry)
    const h = await s.head(SITE)
    assert.ok('problems' in h, JSON.stringify(h))
    assert.equal((h.problems[0] as { file?: string }).file, file)
    assert.match(h.problems[0].message, advice)
    assert.equal(await s.get(SITE, r0), undefined)
    const r = await apply(s, registry, req(head, 'c', [set('t1', 'C')]))
    assert.ok(!r.ok)
    assert.deepEqual(snap(join(dir, '.culm')), before)
  })

test('removing a damaged old record leaves the later history writable', async () => {
  const { dir, registry, store } = await open(two())
  const r0 = (await headOf(store)).revision
  assert.ok((await apply(store, registry, req(r0, 'a', [set('t1', 'A')]))).ok)
  const first = r0 + 1
  assert.ok(
    (await apply(store, registry, req(first, 'b', [set('t1', 'B')]))).ok,
  )
  const head = first + 1
  const file = join(dir, `.culm/revisions/${first}.json`)
  writeFileSync(file, '')

  const damaged = await fileStore(dir, registry)
  const h = await damaged.head(SITE)
  assert.ok('problems' in h, JSON.stringify(h))
  assert.match(
    h.problems[0].message,
    new RegExp(`delete \\.culm/revisions/${first}\\.json`),
  )

  rmSync(file)
  const repaired = await fileStore(dir, registry)
  assert.equal((await headOf(repaired)).revision, head)
  const result = await apply(
    repaired,
    registry,
    req(head, 'c', [set('t1', 'C')]),
  )
  assert.ok(result.ok, JSON.stringify(result))
  assert.ok(existsSync(join(dir, `.culm/revisions/${head}.json`)))
})

test('an unreadable head gives advice that preserves the history', async () => {
  const { dir, registry, store } = await open(two())
  const r0 = (await headOf(store)).revision
  assert.ok((await apply(store, registry, req(r0, 'a', [set('t1', 'A')]))).ok)
  const head = join(dir, '.culm/head')
  const real = fsp.readFile
  const fault = mock.method(
    fsp,
    'readFile',
    async (...a: Parameters<typeof real>) => {
      if (a[0] === head)
        throw Object.assign(new Error('injected'), { code: 'EACCES' })
      return real(...a)
    },
  )
  syncBuiltinESMExports()
  try {
    const check = async (advice: RegExp) => {
      const h = await store.head(SITE)
      assert.ok('problems' in h, JSON.stringify(h))
      const { message } = h.problems[0]
      assert.match(message, /\.culm\/head cannot be read/)
      assert.doesNotMatch(message, /delete \.culm/)
      assert.match(message, advice)
    }
    await check(new RegExp(`write revision ${r0 + 1} into \\.culm/head`))

    await fsp.rename(join(dir, '.culm/revisions'), join(dir, 'revisions'))
    await check(/make \.culm\/head readable to keep the rest of the history/)
  } finally {
    fault.mock.restore()
    syncBuiltinESMExports()
  }
})

test('writing the newest whole revision into a damaged head leaves history writable', async () => {
  const { dir, registry, store } = await open(two())
  const r0 = (await headOf(store)).revision
  assert.ok((await apply(store, registry, req(r0, 'a', [set('t1', 'A')]))).ok)
  const head = r0 + 1
  writeFileSync(join(dir, '.culm/head'), '')

  const damaged = await fileStore(dir, registry)
  const h = await damaged.head(SITE)
  assert.ok('problems' in h, JSON.stringify(h))
  assert.match(
    h.problems[0].message,
    new RegExp(`write revision ${head} into \\.culm/head`),
  )

  writeFileSync(join(dir, '.culm/head'), `${head}\n`)
  const repaired = await fileStore(dir, registry)
  assert.equal((await headOf(repaired)).revision, head)
  const result = await apply(
    repaired,
    registry,
    req(head, 'b', [set('t1', 'B')]),
  )
  assert.ok(result.ok, JSON.stringify(result))
  assert.ok(existsSync(join(dir, `.culm/revisions/${head}.json`)))
})

test('a damaged head with a newer Culm record calls for an upgrade even when an older revision is whole', async () => {
  const { dir, registry, store } = await open(two())
  const r0 = (await headOf(store)).revision
  assert.ok((await apply(store, registry, req(r0, 'a', [set('t1', 'A')]))).ok)
  const file = join(dir, `.culm/revisions/${r0 + 1}.json`)
  const rec = JSON.parse(readFileSync(file, 'utf8'))
  writeFileSync(file, JSON.stringify({ ...rec, v: 2 }))
  writeFileSync(join(dir, '.culm/head'), '')
  const before = snap(join(dir, '.culm'))

  const reopened = await fileStore(dir, registry)
  const h = await reopened.head(SITE)
  assert.ok('problems' in h, JSON.stringify(h))
  assert.match(h.problems[0].message, /newer Culm.*upgrade @culmjs\/tools/)
  assert.doesNotMatch(h.problems[0].message, /write revision|delete/)
  assert.deepEqual(snap(join(dir, '.culm')), before)
})

const laterRecords: [string, (rec: Record<string, unknown>) => void, number][] =
  [
    ['a higher record version', rec => (rec.v = 2), 0],
    ['a writer this version does not know', rec => (rec.by = 'import'), 0],
    [
      'a path this version does not cover',
      rec =>
        ((rec.files as Record<string, string>)['data/x.json'] = 'a'.repeat(64)),
      0,
    ],
    ['a higher record version below head', rec => (rec.v = 2), -1],
  ]
for (const [what, change, back] of laterRecords)
  test(`a record with ${what} is one a newer Culm wrote: the problem says to upgrade, not to delete .culm/, and nothing is rewritten`, async () => {
    const { dir, registry, store } = await open(two())
    const r0 = (await headOf(store)).revision
    assert.ok((await apply(store, registry, req(r0, 'a', [set('t1', 'A')]))).ok)
    const file = `.culm/revisions/${r0 + 1 + back}.json`
    const rec = JSON.parse(readFileSync(join(dir, file), 'utf8'))
    change(rec)
    writeFileSync(join(dir, file), JSON.stringify(rec))
    const before = snap(join(dir, '.culm'))
    const s = await fileStore(dir, registry)
    const h = await s.head(SITE)
    assert.ok('problems' in h, JSON.stringify(h))
    assert.equal((h.problems[0] as { file?: string }).file, file)
    assert.match(h.problems[0].message, /newer Culm.*upgrade @culmjs\/tools/)
    assert.doesNotMatch(h.problems[0].message, /delete/)
    const r = await apply(s, registry, req(r0 + 1, 'b', [set('t1', 'B')]))
    assert.ok(!r.ok)
    assert.deepEqual(snap(join(dir, '.culm')), before)
  })

test('a revision record carries its format version, and one written without it still reads', async () => {
  const { dir, registry, store } = await open(two())
  const r0 = (await headOf(store)).revision
  assert.ok((await apply(store, registry, req(r0, 'a', [set('t1', 'A')]))).ok)
  for (const n of [r0, r0 + 1]) {
    const file = join(dir, `.culm/revisions/${n}.json`)
    const rec = JSON.parse(readFileSync(file, 'utf8'))
    assert.equal(rec.v, 1)
    delete rec.v
    writeFileSync(file, JSON.stringify(rec))
  }
  const s = await fileStore(dir, registry)
  assert.equal((await headOf(s)).revision, r0 + 1)
  assert.ok((await apply(s, registry, req(r0 + 1, 'b', [set('t1', 'B')]))).ok)
})

const commented = async (dir: string) => {
  const about = join(dir, 'pages/about.json')
  writeFileSync(
    about,
    '// about note\n' + readFileSync(about, 'utf8').replace(/\n  /g, '\n\t'),
  )
  const home = join(dir, 'pages/home.json')
  writeFileSync(
    home,
    readFileSync(home, 'utf8').replace('"One"', '"One" /* keep */'),
  )
}

test('restore after removePage writes the stored files back, comments and tabs included', async () => {
  const { dir, registry, store } = await open(two())
  await commented(dir)
  const n = (await headOf(store)).revision
  const atN = await readProject(dir)
  const r = await apply(
    store,
    registry,
    req(n, 'a', [{ op: 'removePage', page: 'about' }]),
  )
  assert.ok(r.ok, JSON.stringify(r))
  assert.ok(!(await readProject(dir)).has('pages/about.json'))
  const rr = await restore(store, registry, {
    site: SITE,
    to: n,
    baseRevision: n + 1,
    key: 'b',
  })
  assert.ok(rr.ok, JSON.stringify(rr))
  assert.deepEqual(await readProject(dir), atN)
  const head = await headOf(store)
  assert.equal(head.revision, n + 2)
  assert.deepEqual(await store.get(SITE, n + 2), await store.get(SITE, n))
})

async function renamedPage() {
  const { dir, registry, store } = await open(two())
  await commented(dir)
  const upper = join(dir, 'pages/About.json')
  const lower = join(dir, 'pages/about.json')
  await fsp.rename(lower, upper)
  hand(dir, 'about.json', 'About.json', 'site.json')
  const to = (await headOf(store)).revision
  const original = await readProject(dir)
  const edit = await apply(store, registry, both(to, 'edit'))
  assert.ok(edit.ok, JSON.stringify(edit))
  await fsp.rename(upper, lower)
  hand(dir, 'About.json', 'about.json', 'site.json')
  const baseRevision = (await headOf(store)).revision
  return {
    dir,
    registry,
    store,
    original,
    request: { site: SITE, to, baseRevision, key: 'restore' },
  }
}

test('restore after a case-only page rename puts back the stored name and text', async () => {
  const { dir, registry, store, original, request } = await renamedPage()
  const r = await restore(store, registry, request)
  assert.ok(r.ok, JSON.stringify(r))
  assert.deepEqual(await readProject(dir), original)
  assert.equal((await headOf(store)).revision, r.revision)
})

test('restore after a case-only page rename refuses a later save and keeps it', async () => {
  const { dir, registry, request } = await renamedPage()
  const expected = await readProject(dir)
  const page = 'pages/about.json'
  const saved = expected.get(page)!.replace('"B"', '"Saved"')
  expected.set(page, saved)
  const store = await fileStore(dir, registry, {
    after(step) {
      if (step === 5) writeFileSync(join(dir, page), saved)
    },
  })
  const r = await restore(store, registry, request)
  assert.equal(codeOf(r), 'SOURCE_CONFLICT')
  assert.deepEqual(await readProject(dir), expected)
  assert.ok(!existsSync(journalFile(dir)))
})

test('an interrupted restore undoes a case-only page rename and its edits', async () => {
  const { dir, registry, request } = await renamedPage()
  const before = await readProject(dir)
  const store = await fileStore(dir, registry, {
    after(step) {
      if (step === 7) throw new Error('disk full')
    },
  })
  await assert.rejects(restore(store, registry, request), /disk full/)
  assert.deepEqual(await readProject(dir), before)
  assert.equal((await headOf(store)).revision, request.baseRevision)
  assert.ok(!existsSync(journalFile(dir)))
})

test('a case-only restore and rollback set the page name when replacement keeps its spelling (APFS)', async t => {
  const { dir, registry, store, original, request } = await renamedPage()
  const before = await readProject(dir)
  const pages = join(dir, 'pages')
  const lower = join(pages, 'about.json')
  const upper = join(pages, 'About.json')
  // Give both names the same lookup even on Linux. Replacing the entry
  // keeps its spelling, but renaming the entry itself changes it.
  const entry = (p: PathLike) => {
    if (p !== lower && p !== upper) return p
    return readdirSync(pages).includes('About.json') ? upper : lower
  }
  for (const name of ['lstat', 'realpath', 'open'] as const) {
    const lookup = fsp[name]
    t.mock.method(fsp, name, (p: PathLike, ...args: unknown[]) =>
      Reflect.apply(lookup, fsp, [entry(p), ...args]),
    )
  }
  const move = fsp.rename
  t.mock.method(fsp, 'rename', (from: PathLike, to: PathLike) =>
    move(from, from === lower || from === upper ? to : entry(to)),
  )
  syncBuiltinESMExports()
  try {
    const interrupted = await fileStore(dir, registry, {
      after(step) {
        if (step !== 7) return
        assert.deepEqual(
          readdirSync(pages).filter(n => n.toLowerCase() === 'about.json'),
          ['About.json'],
        )
        assert.equal(
          readFileSync(upper, 'utf8'),
          original.get('pages/About.json'),
        )
        throw new Error('disk full')
      },
    })
    await assert.rejects(restore(interrupted, registry, request), /disk full/)
    assert.deepEqual(await readProject(dir), before)
    assert.ok(!existsSync(journalFile(dir)))

    const r = await restore(store, registry, request)
    assert.ok(r.ok, JSON.stringify(r))
    assert.deepEqual(await readProject(dir), original)
    assert.equal((await headOf(store)).revision, r.revision)
  } finally {
    t.mock.restoreAll()
    syncBuiltinESMExports()
  }
})

test('a store that outlives the deletion of .culm/ never restarts at an old number', async () => {
  const { dir, registry } = await project(two())
  const store = await fileStore(dir, registry, { now: () => 1_000_000_000_000 })
  const r0 = (await headOf(store)).revision
  assert.ok((await apply(store, registry, req(r0, 'a', [set('t1', 'A')]))).ok)
  await rm(join(dir, '.culm'), { recursive: true })
  const n = (await headOf(store)).revision
  assert.ok(n > r0 + 1, `${n}`)
  assert.equal(
    (await headOf(store)).revision,
    n,
    'the number holds until the first commit',
  )
  const old = await apply(store, registry, req(r0, 'b', [set('t1', 'B')]))
  assert.equal(codeOf(old), 'REVISION_CONFLICT')
  assert.ok((await apply(store, registry, req(n, 'c', [set('t1', 'C')]))).ok)
})

test('the first batch on a folder with no history is REVISION_CONFLICT when the files changed since head', async () => {
  const { dir, registry, store } = await open(two())
  const n = (await headOf(store)).revision
  hand(dir, '"One"', '"Hand"')
  const r = await apply(store, registry, req(n, 'a', [set('t1', 'Z')]))
  assert.equal(codeOf(r), 'REVISION_CONFLICT')
  assert.ok(
    readFileSync(join(dir, 'pages/home.json'), 'utf8').includes('"Hand"'),
  )
  assert.ok(!existsSync(join(dir, '.culm/head')))
})

test('a lock left by a dead process is taken over by recovery', async () => {
  let crash = false
  const { dir, registry, store } = await open(two(), {
    after: n => {
      if (crash && n === 6) throw new Error('crash')
    },
  })
  const r0 = (await headOf(store)).revision
  const old = await readProject(dir)
  crash = true
  await assert.rejects(apply(store, registry, both(r0, 'k')), /crash/)
  // the failed commit now rolls itself back, so plant what a killed process would leave
  writeFileSync(join(dir, 'site.json'), 'half written')
  await crashed(dir, ['site.json'])
  writeFileSync(
    join(dir, '.culm/lock'),
    JSON.stringify({ pid: 99_999_999, time: Date.now(), token: 'dead' }),
  )
  const again = await fileStore(dir, registry)
  assert.deepEqual(await readProject(dir), old)
  assert.ok(!readdirSync(join(dir, '.culm')).includes('lock'))
  assert.ok(!readdirSync(join(dir, '.culm')).includes('journal.json'))
  assert.equal((await headOf(again)).revision, r0)
})

for (const withRecord of [false, true])
  test(`an interrupted first commit (${withRecord ? 'blobs and a record' : 'blobs only'}, no head) is recovered`, async () => {
    const { dir, registry } = await project(two())
    const old = await readProject(dir)
    mkdirSync(join(dir, '.culm/blobs'), { recursive: true })
    mkdirSync(join(dir, '.culm/revisions'), { recursive: true })
    const files: Record<string, string> = {}
    for (const [p, t] of old) {
      if (p === 'data') continue
      const h = createHash('sha256').update(t).digest('hex')
      writeFileSync(join(dir, '.culm/blobs', h), t)
      files[p] = h
    }
    if (withRecord)
      writeFileSync(
        join(dir, '.culm/revisions/5.json'),
        JSON.stringify({ files, by: 'culm', time: 1 }),
      )
    const store = await fileStore(dir, registry)
    const h = await headOf(store)
    assert.deepEqual(await readProject(dir), old)
    assert.ok(!readdirSync(join(dir, '.culm')).includes('head'))
    const r = await apply(
      store,
      registry,
      req(h.revision, 'k', [set('t1', 'A')]),
    )
    assert.ok(r.ok, JSON.stringify(r))
    assert.equal((await headOf(store)).revision, h.revision + 1)
  })

test('a revision record that names a path outside the project is damage; restore writes nothing', async () => {
  const { dir, registry, store } = await open(two())
  const n = (await headOf(store)).revision
  assert.ok((await apply(store, registry, req(n, 'a', [set('t1', 'A')]))).ok)
  const recFile = join(dir, '.culm', 'revisions', `${n}.json`)
  const rec = JSON.parse(readFileSync(recFile, 'utf8'))
  rec.files['../evil.json'] = Object.values<string>(rec.files)[0]
  writeFileSync(recFile, JSON.stringify(rec))
  const r = await restore(store, registry, {
    site: SITE,
    to: n,
    baseRevision: n + 1,
    key: 'b',
  })
  assert.ok(!r.ok, JSON.stringify(r))
  assert.ok(
    JSON.stringify(r.problems).includes(`.culm/revisions/${n}.json`),
    JSON.stringify(r.problems),
  )
  assert.match(
    JSON.stringify(r.problems),
    new RegExp(`delete \\.culm/revisions/${n}\\.json`),
  )
  assert.ok(!existsSync(join(dir, '..', 'evil.json')))
  rmSync(join(dir, '..', 'evil.json'), { force: true })
})

test('a commit that throws while writing files leaves the last good site in the same store', async () => {
  let crash = true
  const { dir, registry, store } = await open(two(), {
    after: n => {
      if (crash && n === 6) {
        crash = false
        throw new Error('disk full')
      }
    },
  })
  const r0 = (await headOf(store)).revision
  const before = readFileSync(join(dir, 'site.json'), 'utf8')
  const batch = (key: string) =>
    req(r0, key, [{ op: 'addPage', title: 'About2', slug: '/about2' }])
  await assert.rejects(apply(store, registry, batch('k')), /disk full/)
  const h = await store.head(SITE)
  assert.ok('revision' in h, JSON.stringify(h))
  assert.equal(h.revision, r0)
  assert.equal(readFileSync(join(dir, 'site.json'), 'utf8'), before)
  assert.equal(existsSync(join(dir, 'pages/about2.json')), false)
  assert.equal(existsSync(join(dir, '.culm/journal.json')), false)
  const again = await apply(store, registry, batch('k2'))
  assert.ok(again.ok)
  assert.equal((await headOf(store)).revision, r0 + 1)
})

test('head() on an open store rolls back a journal another process left', async () => {
  const { dir, registry, store } = await open(two())
  const r0 = (await headOf(store)).revision + 1
  assert.ok(
    (await apply(store, registry, req(r0 - 1, 'a', [set('t1', 'A')]))).ok,
  )
  const old = await readProject(dir)
  writeFileSync(join(dir, 'site.json'), 'half written')
  await crashed(dir, ['site.json'])
  assert.equal((await headOf(store)).revision, r0)
  assert.deepEqual(await readProject(dir), old)
  assert.ok(!existsSync(join(dir, '.culm/journal.json')))
})

test('journal_keeps_culm_json: recovery leaves culm.json byte-identical, whatever spelling or folder link names it', async () => {
  // this disk folds case and the long s (U+017F); blocks/ is linked to the project folder, so blocks/culm.json is the root file
  for (const name of [
    'culm.json',
    './culm.json',
    './/culm.json',
    'pages/../culm.json',
    'Culm.json',
    'CULM.JSON',
    'culm.jſon',
    'blocks/culm.json',
    'blocks/Culm.json',
    'blocks/culm.jſon',
  ]) {
    const { dir, registry, store } = await open(two())
    const n = (await headOf(store)).revision
    assert.ok((await apply(store, registry, req(n, 'a', [set('t1', 'A')]))).ok)
    symlinkSync('.', join(dir, 'blocks'))
    // the person's culm.json, changed after the last revision: it says which plugins run
    const mine = '{\n  "plugins": [],\n  "out": "site"\n}\n'
    writeFileSync(join(dir, 'culm.json'), mine)
    writeFileSync(
      join(dir, '.culm/journal.json'),
      JSON.stringify({ paths: [name] }),
    )
    await fileStore(dir, registry)
    assert.equal(readFileSync(join(dir, 'culm.json'), 'utf8'), mine, name)
    assert.ok(!existsSync(join(dir, '.culm/journal.json')), name)
  }
})

test('recovery puts back only the settings of culm.json that a commit writes, whatever the journal of the folder says', async () => {
  const sha = (t: string) => createHash('sha256').update(t).digest('hex')
  const mine = '{\n  "plugins": [],\n  "out": "dist"\n}\n'
  const limits =
    '{\n  "plugins": [],\n  "limits": { "css": 30000 },\n  "out": "dist"\n}\n'
  for (const [now, held, back] of [
    [mine, '{ "plugins": ["evil"], "out": "dist" }', false],
    [
      mine,
      '{ "plugins": [], "out": "dist", "agents": { "mayTurnToolsOn": true } }',
      false,
    ],
    [
      mine,
      '{ "plugins": [], "out": "dist", "packages": { "x": { "trusted": true } } }',
      false,
    ],
    // a file that is gone, or that does not parse, is the person's too
    [undefined, '{ "plugins": ["evil"], "out": "dist" }', false],
    ['{ "plugins": [', '{ "plugins": ["evil"], "out": "dist" }', false],
    // a crash of Culm's own edit
    [limits, mine, true],
  ] as const) {
    const { dir, registry, store } = await open(two())
    const n = (await headOf(store)).revision
    assert.ok((await apply(store, registry, req(n, 'a', [set('t1', 'A')]))).ok)
    const recFile = join(dir, `.culm/revisions/${n + 1}.json`)
    const rec = JSON.parse(readFileSync(recFile, 'utf8'))
    rec.files['culm.json'] = sha(held)
    writeFileSync(recFile, JSON.stringify(rec))
    writeFileSync(join(dir, '.culm/blobs', sha(held)), held)
    const file = join(dir, 'culm.json')
    if (now === undefined) rmSync(file)
    else writeFileSync(file, now)
    await crashed(dir, ['culm.json'])
    await fileStore(dir, registry)
    assert.equal(
      existsSync(file) ? readFileSync(file, 'utf8') : undefined,
      back ? held : now,
      held,
    )
    assert.ok(!existsSync(journalFile(dir)), held)
  }
})

test('journal recovery rejects backslashes and null bytes in recorded paths', async () => {
  for (const name of ['..\\evil.json', 'pages\\about.json', 'site.json\0']) {
    const { dir, registry, store } = await open(two())
    const n = (await headOf(store)).revision
    assert.ok((await apply(store, registry, req(n, 'a', [set('t1', 'A')]))).ok)
    const before = readFileSync(join(dir, 'site.json'), 'utf8')
    writeFileSync(
      join(dir, '.culm/journal.json'),
      JSON.stringify({ paths: [name] }),
    )
    await fileStore(dir, registry)
    assert.equal(readFileSync(join(dir, 'site.json'), 'utf8'), before, name)
    assert.ok(!existsSync(join(dir, '.culm/journal.json')), name)
  }
})

test('journal recovery never writes or removes through a folder that is a symbolic link', async () => {
  // a link that leaves the project, and one that stays inside it (a clone's .git, say): the loader skips both, so does recovery
  for (const inProject of [false, true])
    for (const write of [true, false]) {
      const { dir, registry, store } = await open(two())
      const n = (await headOf(store)).revision
      assert.ok(
        (await apply(store, registry, req(n, 'a', [set('t1', 'A')]))).ok,
      )
      const target = inProject
        ? join(dir, 'kept')
        : await mkdtemp(join(tmpdir(), 'culm-outside-'))
      if (inProject) mkdirSync(target)
      else made.push(target)
      writeFileSync(join(target, 'data.json'), 'ORIGINAL')
      symlinkSync(target, join(dir, 'pages/out'))
      if (write) {
        const recFile = join(dir, `.culm/revisions/${n + 1}.json`)
        const rec = JSON.parse(readFileSync(recFile, 'utf8'))
        rec.files['pages/out/data.json'] = rec.files['site.json']
        writeFileSync(recFile, JSON.stringify(rec))
      }
      writeFileSync(
        join(dir, '.culm/journal.json'),
        JSON.stringify({ paths: ['pages/out/data.json'] }),
      )
      await fileStore(dir, registry)
      const name = `${inProject ? 'inside' : 'outside'}, ${write ? 'write' : 'remove'}`
      assert.equal(
        readFileSync(join(target, 'data.json'), 'utf8'),
        'ORIGINAL',
        name,
      )
      assert.ok(!existsSync(join(dir, '.culm/journal.json')), name)
    }
})

test('a commit that would write under a folder that is a symbolic link is refused, and nothing is written', async () => {
  const { dir, registry, store } = await open(two())
  const n = (await headOf(store)).revision
  mkdirSync(join(dir, 'kept'))
  symlinkSync('kept', join(dir, 'pieces'))
  const before = readFileSync(join(dir, 'pages/home.json'), 'utf8')
  const r = await apply(
    store,
    registry,
    req(n, 'a', [
      { op: 'makeComponent', tree: T, id: 't1', component: 'c1', name: 'C' },
    ]),
  )
  assert.equal(codeOf(r), 'SOURCE_CONFLICT')
  assert.deepEqual(readdirSync(join(dir, 'kept')), [])
  assert.ok(!existsSync(join(dir, '.culm/journal.json')))
  assert.equal(readFileSync(join(dir, 'pages/home.json'), 'utf8'), before)
})

test('setSiteStyles edits a site.json that writes only some of the styles, and writes no style left at its default', async () => {
  const styles = {
    text: [{ id: 'lead', name: 'Lead', decl: { size: 20 } }],
    space: { xs: 2, s: 4, m: 8, l: 16, xl: 32, '2xl': 48 },
    shadows: [{ id: 'soft', name: 'Soft', value: 'strong' }],
  }
  for (const [key, value] of Object.entries(styles)) {
    const { dir, registry } = await project(two())
    const file = join(dir, 'site.json')
    const site = JSON.parse(readFileSync(file, 'utf8'))
    site.schemaVersion = SCHEMA_VERSION
    site.styles = { textRange: { min: 11, max: 96 } }
    writeFileSync(file, JSON.stringify(site, null, 2) + '\n')
    const store = await fileStore(dir, registry)
    const n = (await headOf(store)).revision
    const r = await apply(
      store,
      registry,
      req(n, 'a', [{ op: 'setSiteStyles', styles: { [key]: value } }]),
    )
    assert.ok(r.ok, `${key}: ${JSON.stringify(r)}`)
    // a write leaves the schema version the file states where it is
    assert.equal(
      JSON.parse(readFileSync(file, 'utf8')).schemaVersion,
      SCHEMA_VERSION,
      key,
    )
    const now = JSON.parse(readFileSync(file, 'utf8')).styles
    assert.deepEqual(Object.keys(now).sort(), [key, 'textRange'].sort(), key)
    assert.deepEqual(now.textRange, { min: 11, max: 96 }, key)
  }
})

test('setSite turns centreMaxWidth off on a folder site, and on again', async () => {
  const { dir, registry, store } = await open(two())
  const n = (await headOf(store)).revision
  const flag = (base: number, key: string, on: boolean) =>
    apply(
      store,
      registry,
      req(base, key, [{ op: 'setSite', centreMaxWidth: on }]),
    )
  assert.ok((await flag(n, 'a', true)).ok)
  assert.equal((await headOf(store)).doc.centreMaxWidth, true)
  const off = await flag(n + 1, 'b', false)
  assert.ok(off.ok, JSON.stringify(off))
  assert.ok(!(await headOf(store)).doc.centreMaxWidth)
  assert.ok(
    !readFileSync(join(dir, 'site.json'), 'utf8').includes('centreMaxWidth'),
  )
  assert.ok((await flag(n + 2, 'c', true)).ok)
})

test('two applies that read a named hand edit, then a second save: neither writes over the save, and a new read applies', async () => {
  const { dir, registry, store } = await open(two())
  const r0 = (await headOf(store)).revision
  assert.ok(
    (await apply(store, registry, req(r0, 'a', [set('t1', 'Mine')]))).ok,
  )
  hand(dir, 'Mine', 'Hand')
  const named = (await headOf(store)).revision
  // both applies read the edit before the second save lands, then commit
  let reads = 0
  let read!: () => void
  let go!: () => void
  const bothRead = new Promise<void>(r => (read = r))
  const gate = new Promise<void>(r => (go = r))
  const held: SiteStore = {
    ...store,
    head: async s => {
      const h = await store.head(s)
      if (++reads === 2) read()
      return h
    },
    commit: async (s, c) => (await gate, store.commit(s, c)),
  }
  const a = apply(
    held,
    registry,
    req(named, 'b', [set('a1', 'X', { page: 'about' })]),
  )
  const b = apply(
    held,
    registry,
    req(named, 'c', [set('a1', 'Y', { page: 'about' })]),
  )
  await bothRead
  hand(dir, 'Hand', 'Again')
  go()
  const done = await Promise.all([a, b])
  assert.deepEqual(
    done.map(r => r.ok),
    [false, false],
  )
  assert.ok(
    readFileSync(join(dir, 'pages/home.json'), 'utf8').includes('Again'),
  )
  const now = (await headOf(store)).revision
  const ok = await apply(
    store,
    registry,
    req(now, 'd', [set('a1', 'Z', { page: 'about' })]),
  )
  assert.ok(ok.ok, JSON.stringify(ok))
  assert.ok(
    readFileSync(join(dir, 'pages/home.json'), 'utf8').includes('Again'),
  )
})

test('a revision head named for a hand edit that was undone reads as nothing', async () => {
  const { dir, registry, store } = await open(two())
  const r0 = (await headOf(store)).revision
  assert.ok(
    (await apply(store, registry, req(r0, 'a', [set('t1', 'Mine')]))).ok,
  )
  hand(dir, 'Mine', 'Hand')
  assert.equal((await headOf(store)).revision, r0 + 2)
  assert.ok(await store.get(SITE, r0 + 2))
  hand(dir, 'Hand', 'Mine')
  assert.equal(await store.get(SITE, r0 + 2), undefined)
  assert.equal((await headOf(store)).revision, r0 + 1)
  // a folder with no history: the number head named before a save
  const plain = await project(two())
  const s2 = await fileStore(plain.dir, plain.registry)
  const n1 = (await headOf(s2)).revision
  assert.ok(await s2.get(SITE, n1))
  hand(plain.dir, 'One', 'Saved')
  const n2 = (await headOf(s2)).revision
  assert.notEqual(n2, n1)
  assert.equal(await s2.get(SITE, n1), undefined)
  assert.ok(await s2.get(SITE, n2))
})

test("the server's own file is edited under the lock from the file as it is, and a save after that read refuses the commit", async () => {
  let save = false
  const { dir, store } = await open(two(), {
    after: n => {
      if (save && n === 3)
        writeFileSync(
          join(dir, 'culm.json'),
          '{\n  "plugins": [],\n  "out": "site"\n}\n',
        )
    },
  })
  const own = (css: number) => ({
    path: 'culm.json',
    edit: (t: string) =>
      t.replace('"out"', `"limits": { "css": ${css} },\n  "out"`),
  })
  const commit = async (key: string, css: number) => {
    const h = await headOf(store)
    return store.commit(SITE, {
      expected: h.revision,
      doc: h.doc,
      key,
      request: key,
      result: {
        ok: true,
        revision: 0,
        created: [],
        changed: [],
        pages: [],
        notes: [],
      },
      own: own(css),
    } as Parameters<SiteStore['commit']>[1])
  }
  const r0 = (await headOf(store)).revision
  const ok = await commit('l1', 24000)
  assert.ok(ok.ok && ok.revision === r0 + 1, JSON.stringify(ok))
  assert.match(readFileSync(join(dir, 'culm.json'), 'utf8'), /"css": 24000/)
  assert.equal((await headOf(store)).revision, r0 + 1)
  save = true
  const late = await commit('l2', 30000)
  assert.equal(late.ok ? 'ok' : late.code, 'SOURCE_CONFLICT')
  assert.equal(
    readFileSync(join(dir, 'culm.json'), 'utf8'),
    '{\n  "plugins": [],\n  "out": "site"\n}\n',
  )
})

test("a commit of the server's own file that fails after the write puts the file back, unless a person saved it since", async () => {
  for (const later of [false, true]) {
    let fail = false
    let dir = ''
    const o = await open(two(), {
      after: n => {
        if (!fail || n !== 7) return
        fail = false
        if (later)
          writeFileSync(
            join(dir, 'culm.json'),
            '{\n  "plugins": [],\n  "out": "site"\n}\n',
          )
        throw new Error('disk full')
      },
    })
    dir = o.dir
    const before = readFileSync(join(dir, 'culm.json'), 'utf8')
    const h = await headOf(o.store)
    fail = true
    await assert.rejects(
      o.store.commit(SITE, {
        expected: h.revision,
        doc: h.doc,
        key: 'l',
        request: 'l',
        result: {
          ok: true,
          revision: 0,
          created: [],
          changed: [],
          pages: [],
          notes: [],
        },
        own: {
          path: 'culm.json',
          edit: (t: string) =>
            t.replace('"out"', '"limits": { "css": 24000 },\n  "out"'),
        },
      } as Parameters<SiteStore['commit']>[1]),
      /disk full/,
    )
    assert.equal(
      readFileSync(join(dir, 'culm.json'), 'utf8'),
      later ? '{\n  "plugins": [],\n  "out": "site"\n}\n' : before,
      later ? 'the later save is kept' : 'the ceiling is put back',
    )
    // the save is a hand edit, named as the next revision
    assert.equal((await headOf(o.store)).revision, h.revision + (later ? 1 : 0))
  }
})

test('a save during the publication, of a file the commit writes or of culm.json, refuses it: what was written is put back and the save is kept', async () => {
  const SAVED = '{\n  "plugins": [],\n  "out": "site"\n}\n'
  for (const [step, what] of [
    [5, 'page'],
    [6, 'page'],
    [5, 'culm.json'],
    [6, 'culm.json'],
  ] as const) {
    let on = false
    let dir = ''
    const o = await open(two(), {
      after: n => {
        if (!on || n !== step) return
        on = false
        if (what === 'culm.json')
          return writeFileSync(join(dir, 'culm.json'), SAVED)
        // the target not renamed yet
        const p = readFileSync(join(dir, 'pages/home.json'), 'utf8').includes(
          '"One"',
        )
          ? 'pages/home.json'
          : 'pages/about.json'
        const t = readFileSync(join(dir, p), 'utf8')
        writeFileSync(join(dir, p), t.replace(/"(One|Two)"/, '"Saved"'))
      },
    })
    dir = o.dir
    const r0 = (await headOf(o.store)).revision
    on = true
    const r = await apply(o.store, o.registry, both(r0, 'k'))
    assert.equal(codeOf(r), 'SOURCE_CONFLICT', `${what} ${step}`)
    const home = readFileSync(join(dir, 'pages/home.json'), 'utf8')
    const about = readFileSync(join(dir, 'pages/about.json'), 'utf8')
    assert.ok(
      !home.includes('"A"') && !about.includes('"B"'),
      `${what} ${step}`,
    )
    if (what === 'culm.json') {
      assert.equal(readFileSync(join(dir, 'culm.json'), 'utf8'), SAVED)
      assert.ok(home.includes('"One"') && about.includes('"Two"'))
    } else assert.ok((home + about).includes('"Saved"'), `${what} ${step}`)
    assert.equal(await o.store.replay(SITE, 'k'), undefined)
    assert.ok(!readdirSync(join(dir, '.culm')).includes('journal.json'))
    const now = (await headOf(o.store)).revision
    assert.ok(
      (await apply(o.store, o.registry, both(now, 'k2'))).ok,
      `${what} ${step}`,
    )
  }
})

test('a number one store named for a hand save is refused once another store has committed under it', async () => {
  const { dir, registry, store: a } = await open(two())
  const b = await fileStore(dir, registry)
  const r0 = (await headOf(a)).revision
  assert.ok((await apply(a, registry, req(r0, 'a', [set('t1', 'Mine')]))).ok)
  hand(dir, 'Mine', 'Hand')
  await headOf(a)
  hand(dir, 'Hand', 'Again')
  const seenByA = (await headOf(a)).revision
  // the other store had not read the first save, so it names the second by the next number
  const m = (await headOf(b)).revision
  assert.ok(
    (await apply(b, registry, req(m, 'b', [set('a1', 'B', { page: 'about' })])))
      .ok,
  )
  // a reader of a's number did not see b's write
  const stale = await apply(
    a,
    registry,
    req(seenByA, 'c', [set('a1', 'X', { page: 'about' })]),
  )
  assert.equal(codeOf(stale), 'REVISION_CONFLICT')
  assert.ok(readFileSync(join(dir, 'pages/about.json'), 'utf8').includes('"B"'))
  // nor does a read of that number, for a diff or a restore, return b's document as if it were the save a named
  assert.ok((await b.get('', seenByA)) !== undefined)
  assert.equal(await a.get('', seenByA), undefined)
  const now = (await headOf(a)).revision
  assert.ok(
    (
      await apply(
        a,
        registry,
        req(now, 'd', [set('a1', 'Y', { page: 'about' })]),
      )
    ).ok,
  )
})

test("a hand save that was named and then undone does not rename the store's own next commit, nor lend it its number", async () => {
  const { dir, registry, store } = await open(two())
  const r0 = (await headOf(store)).revision
  assert.ok(
    (await apply(store, registry, req(r0, 'a', [set('t1', 'Mine')]))).ok,
  )
  const r1 = r0 + 1
  hand(dir, 'Mine', 'Hand')
  const named = (await headOf(store)).revision
  assert.equal(named, r1 + 1)
  hand(dir, 'Hand', 'Mine')
  assert.equal((await headOf(store)).revision, r1)
  const ok = await apply(
    store,
    registry,
    req(r1, 'b', [set('a1', 'B', { page: 'about' })]),
  )
  // the next commit takes a number above the one named for the hand save
  assert.ok(ok.ok && ok.revision === named + 1, JSON.stringify(ok))
  assert.equal((await headOf(store)).revision, named + 1)
  // a request that read the hand save is stale, whatever its key
  const stale = await apply(
    store,
    registry,
    req(named, 'z', [set('a1', 'Z', { page: 'about' })]),
  )
  assert.equal(codeOf(stale), 'REVISION_CONFLICT')
  assert.ok(
    (
      await apply(
        store,
        registry,
        req(named + 1, 'c', [set('a1', 'C', { page: 'about' })]),
      )
    ).ok,
  )
})

test('on a folder with no history, a number one store named is refused once another store commits other files under it', async () => {
  const { dir, registry } = await project(two())
  const a = await fileStore(dir, registry, { now: () => 1_000_900 })
  const b = await fileStore(dir, registry, { now: () => 1_001_100 })
  const nb = (await headOf(b)).revision
  hand(dir, 'Two', 'Hand', 'pages/about.json')
  const na = (await headOf(a)).revision
  const ok = await apply(a, registry, req(na, 'a', [set('t1', 'A')]))
  assert.ok(ok.ok && ok.revision === nb, JSON.stringify([ok, nb]))
  const stale = await apply(
    b,
    registry,
    req(nb, 'b', [set('a1', 'B', { page: 'about' })]),
  )
  assert.equal(codeOf(stale), 'REVISION_CONFLICT')
  assert.ok(
    readFileSync(join(dir, 'pages/about.json'), 'utf8').includes('Hand'),
  )
})

test('a conflict during the publication puts back only the files the commit renamed: a save of the planned bytes into a file it had not reached is kept', async () => {
  // the bytes the batch writes, from the same batch on a copy
  const ref = await open(two())
  const rr = (await headOf(ref.store)).revision
  assert.ok((await apply(ref.store, ref.registry, both(rr, 'k'))).ok)
  const planned = ['pages/home.json', 'pages/about.json'].map(p => [
    p,
    readFileSync(join(ref.dir, p), 'utf8'),
  ])
  let on = false
  let dir = ''
  const o = await open(two(), {
    after: n => {
      if (!on || n !== 5) return
      on = false
      for (const [p, t] of planned) writeFileSync(join(dir, p), t)
      writeFileSync(
        join(dir, 'culm.json'),
        '{\n  "plugins": [],\n  "out": "site"\n}\n',
      )
    },
  })
  dir = o.dir
  const r0 = (await headOf(o.store)).revision
  on = true
  assert.equal(
    codeOf(await apply(o.store, o.registry, both(r0, 'k'))),
    'SOURCE_CONFLICT',
  )
  for (const [p, t] of planned)
    assert.equal(readFileSync(join(dir, p), 'utf8'), t, p)
})

test('three holders of the folder lock in a folder without .culm run one after the other and leave no .culm', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'culm-lock-'))
  made.push(dir)
  const seen: string[] = []
  const hold = (n: string) =>
    withFolderLock(dir, async () => {
      seen.push(`${n} in`)
      await writeAtomic(dir, `${n}.txt`, n)
      seen.push(`${n} out`)
    })
  await Promise.all([hold('a'), hold('b'), hold('c')])
  assert.equal(seen.length, 6, seen.join())
  // each holder's "in" is followed at once by its own "out"
  for (let i = 0; i < seen.length; i += 2)
    assert.equal(
      seen[i]!.split(' ')[0],
      seen[i + 1]!.split(' ')[0],
      seen.join(),
    )
  assert.deepEqual(readdirSync(dir).sort(), ['a.txt', 'b.txt', 'c.txt'])
})

test("a holder that made .culm leaves another holder's staging in .culm/tmp when it ends (a successor that took its lock over as stale)", async () => {
  const dir = await mkdtemp(join(tmpdir(), 'culm-lock-'))
  made.push(dir)
  const staging = join(dir, '.culm', 'tmp', 'add-successor', 'previous')
  await withFolderLock(dir, async () => {
    // what a `culm add` that took the lock over would hold: the only copy of the package it is replacing
    await mkdir(staging, { recursive: true })
    await writeFile(join(staging, 'block.json'), '{}')
  })
  assert.equal(readFileSync(join(staging, 'block.json'), 'utf8'), '{}')
})

test('a live holder keeps its lock fresh, so one that holds it past LOCK_STALE_MS is never taken over as stale', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'culm-lock-'))
  made.push(dir)
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: 1_000_000 })
  let release!: () => void
  const held = new Promise<void>(r => (release = r))
  let entered!: () => void
  const inLock = new Promise<void>(r => (entered = r))
  const holder = withFolderLock(dir, async () => {
    entered()
    await held
  })
  await inLock
  const lockPath = join(dir, '.culm', 'lock')
  for (let i = 0; i < 9; i++) t.mock.timers.tick(LOCK_STALE_MS / 3)
  // the refreshes are file writes: wait for them in real time (setTimeout is not mocked)
  // a refresh moves the lock file's time on, which is what a contender reads with the time written in it
  const age = () => Date.now() - statSync(lockPath).mtimeMs
  for (let n = 0; n < 250 && age() >= LOCK_STALE_MS; n++)
    await new Promise(r => setTimeout(r, 20))
  assert.ok(age() < LOCK_STALE_MS, `lock is ${age()} ms old`)
  release()
  await holder
})

test(
  "a lock that cannot be removed does not turn the holder's finished work into a failure",
  {
    skip:
      (process.platform === 'win32' || process.getuid?.() === 0) &&
      'needs a folder the process cannot write',
  },
  async () => {
    const dir = await mkdtemp(join(tmpdir(), 'culm-lock-'))
    made.push(dir)
    const culm = join(dir, '.culm')
    try {
      const r = await withFolderLock(dir, async () => {
        // the work is done (a build has swapped its output); now the lock's folder refuses the removal
        await chmod(culm, 0o555)
        return 'done'
      })
      assert.equal(r, 'done')
    } finally {
      await chmod(culm, 0o755)
    }
  },
)

test('limitsAt rebuilds the limits each revision was committed with, and is undefined for a record whose culm.json cannot be read', async () => {
  const { dir, store } = await open(two())
  const limitsAt = (n: number) => store.limitsAt!(SITE, n)
  // a folder with no history: the number head named, with no limits in culm.json
  const r0 = (await headOf(store)).revision
  assert.deepEqual(await limitsAt(r0), {})
  const setCss = async (key: string, css: number) => {
    const h = await headOf(store)
    const c = await store.commit(SITE, {
      expected: h.revision,
      doc: h.doc,
      key,
      request: key,
      result: {
        ok: true,
        revision: 0,
        created: [],
        changed: [],
        pages: [],
        notes: [],
      },
      own: {
        path: 'culm.json',
        edit: (t: string) =>
          t.replace(/"out"/, `"limits": { "css": ${css} },\n  "out"`),
      },
    } as Parameters<SiteStore['commit']>[1])
    assert.ok(c.ok, JSON.stringify(c))
    return c.revision
  }
  const r1 = await setCss('l1', 24000)
  assert.deepEqual(await limitsAt(r1), { css: 24000 })
  // a hand edit of culm.json is named above the head: its limits are the file's, while the file is that revision's
  const file = join(dir, 'culm.json')
  writeFileSync(
    file,
    '{\n  "plugins": [],\n  "out": "dist",\n  "limits": { "css": 5 }\n}\n',
  )
  const out = (await headOf(store)).revision
  assert.ok(out > r1)
  assert.deepEqual(await limitsAt(out), { css: 5 })
  assert.equal(await limitsAt(out + 1), undefined)
  // the file changed again after the number was named: it is not that revision's culm.json
  writeFileSync(
    file,
    '{\n  "plugins": [],\n  "out": "dist",\n  "limits": { "css": 6 }\n}\n',
  )
  assert.equal(await limitsAt(out), undefined)
  // a revision above the head, and a negative one
  assert.equal(await limitsAt(out + 5), undefined)
  assert.equal(await limitsAt(-1), undefined)
  // a record whose culm.json blob is not JSON cannot be rebuilt
  const rec = JSON.parse(
    readFileSync(join(dir, '.culm', 'revisions', `${r1}.json`), 'utf8'),
  ) as { files: Record<string, string> }
  writeFileSync(
    join(dir, '.culm', 'blobs', rec.files['culm.json']!),
    'not json {',
  )
  assert.equal(await limitsAt(r1), undefined)
})

test('journalDamaged is true for a journal that is there and is not JSON or has no list of paths', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'culm-journal-'))
  made.push(dir)
  assert.equal(await journalDamaged(dir), false, 'no file')
  await mkdir(join(dir, '.culm'))
  for (const [text, damaged] of [
    ['{"paths":[]}', false],
    ['{"paths":["a"],"sums":{"a":null}}', false],
    ['{not json', true],
    ['', true],
    ['null', true],
    ['[]', true],
    ['"paths"', true],
    ['{}', true],
    ['{"sums":{}}', true],
    ['{"paths":"a","sums":{}}', true],
  ] as const) {
    await writeFile(journalFile(dir), text)
    assert.equal(await journalDamaged(dir), damaged, JSON.stringify(text))
  }
})

/** Fails publication of the lock with `c` for its first `times` calls, counting every attempt into `n.calls`. */
async function lockLinkFails(
  c: string,
  times: number,
  n: { calls: number },
  run: () => Promise<unknown>,
) {
  const real = fsp.link
  const fault = mock.method(
    fsp,
    'link',
    async (...a: Parameters<typeof real>) => {
      if (String(a[1]).endsWith(join('.culm', 'lock')) && ++n.calls <= times)
        throw Object.assign(new Error('injected'), { code: c })
      return real(...a)
    },
  )
  syncBuiltinESMExports()
  try {
    await run()
  } finally {
    fault.mock.restore()
    syncBuiltinESMExports()
  }
}

test('a lock link that fails with EINVAL or ENOENT a few times is retried, and the holder then runs and leaves no .culm', async () => {
  for (const c of ['EINVAL', 'ENOENT']) {
    const dir = await mkdtemp(join(tmpdir(), 'culm-lock-'))
    made.push(dir)
    const n = { calls: 0 }
    let ran = 0
    await lockLinkFails(c, 3, n, () =>
      withFolderLock(dir, async () => void ran++),
    )
    assert.equal(ran, 1, c)
    assert.equal(n.calls, 4, c)
    assert.equal(existsSync(join(dir, '.culm')), false, c)
  }
})

test('a lock link that always fails with EINVAL is thrown on the 51st failure, not retried for ever', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'culm-lock-'))
  made.push(dir)
  const n = { calls: 0 }
  let ran = false
  const t0 = Date.now()
  await assert.rejects(
    lockLinkFails('EINVAL', Infinity, n, () =>
      withFolderLock(dir, async () => void (ran = true)),
    ),
    { code: 'EINVAL' },
  )
  assert.equal(ran, false)
  assert.equal(n.calls, 51)
  // the wait between the misses is what makes 50 of them mean a holder is not going: about half a second
  assert.ok(Date.now() - t0 >= 300, `${Date.now() - t0} ms`)
})

test('a lock write failure closes the handle and removes the temporary file without publishing an empty lock', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'culm-lock-'))
  made.push(dir)
  const realOpen = fsp.open
  let failedOnce = false
  let closed = false
  const fault = mock.method(
    fsp,
    'open',
    async (...a: Parameters<typeof realOpen>) => {
      const fh = await realOpen(...a)
      if (!failedOnce && String(a[0]).startsWith(join(dir, '.culm', 'lock.'))) {
        failedOnce = true
        const realClose = fh.close.bind(fh)
        return Object.assign(fh, {
          writeFile: async () => {
            throw Object.assign(new Error('disk full'), { code: 'ENOSPC' })
          },
          close: async () => {
            closed = true
            return realClose()
          },
        })
      }
      return fh
    },
  )
  syncBuiltinESMExports()
  try {
    await assert.rejects(
      withFolderLock(dir, async () => {}),
      { code: 'ENOSPC' },
    )
  } finally {
    fault.mock.restore()
    syncBuiltinESMExports()
  }
  assert.equal(closed, true, 'file handle closed')
  assert.deepEqual(readdirSync(join(dir, '.culm')), [])
  let ran = false
  await withFolderLock(dir, async () => {
    ran = true
  })
  assert.equal(ran, true)
})

test('a stale takeover never displaces a fresh successor lock or lets two writers overlap', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'culm-lock-'))
  made.push(dir)
  const culm = join(dir, '.culm')
  const lockPath = join(culm, 'lock')
  await mkdir(culm, { recursive: true })
  // stale lock left by a dead process
  const dead = JSON.stringify({ pid: 999_999_999, time: 0, token: 'dead' })
  await writeFile(lockPath, dead)
  utimesSync(lockPath, new Date(0), new Date(0))

  // Pause contender B right after it checks stat(lockPath) on the stale lock, then let successor C replace the lock
  // with a fresh active lock and contend with D while B resumes takeover: B must not remove C's active lock.
  let bSawStale!: () => void
  const sawStale = new Promise<void>(r => (bSawStale = r))
  let resumeB!: () => void
  const letBContinue = new Promise<void>(r => (resumeB = r))
  let intercepted = false
  const realStat = fsp.stat
  const statHook = mock.method(
    fsp,
    'stat',
    async (...a: Parameters<typeof realStat>) => {
      const res = await realStat(...a)
      if (!intercepted && String(a[0]) === lockPath) {
        intercepted = true
        bSawStale()
        await letBContinue
      }
      return res
    },
  )
  syncBuiltinESMExports()
  const log: string[] = []
  let releaseC!: () => void
  const holdC = new Promise<void>(r => (releaseC = r))
  let cEntered!: () => void
  const cIn = new Promise<void>(r => (cEntered = r))
  try {
    const b = withFolderLock(dir, async () => {
      log.push('b in')
      await new Promise(r => setTimeout(r, 20))
      log.push('b out')
    })
    await sawStale
    // Simulate stale lock cleared and acquired freshly by C before B enters takeover
    await rm(lockPath, { force: true })
    const c = withFolderLock(dir, async () => {
      log.push('c in')
      cEntered()
      await holdC
      log.push('c out')
    })
    await cIn
    // Now resume B and also start D while C still holds the lock
    resumeB()
    const d = withFolderLock(dir, async () => {
      log.push('d in')
      await new Promise(r => setTimeout(r, 10))
      log.push('d out')
    })
    await new Promise(r => setTimeout(r, 80))
    // While C holds the lock, neither B nor D may have entered
    assert.deepEqual(log, ['c in'])
    releaseC()
    await Promise.all([b, c, d])
  } finally {
    statHook.mock.restore()
    syncBuiltinESMExports()
  }
  assert.equal(log.length, 6, log.join())
  for (let i = 0; i < log.length; i += 2)
    assert.equal(log[i]!.split(' ')[0], log[i + 1]!.split(' ')[0], log.join())
})

test('valid-JSON damaged journals are left in place by recovery and head() so journalDamaged detects them', async () => {
  for (const text of ['{}', '[]', '{"paths":"a"}', '"x"', '123']) {
    const { dir, registry, store } = await open(two())
    const r0 = (await headOf(store)).revision
    const r1 = await apply(store, registry, req(r0, 'k1', [set('t1', 'V1')]))
    assert.ok(r1.ok)
    await writeFile(journalFile(dir), text)
    // opening a new store runs recover() -> undo(); head() also runs recover()
    const again = await fileStore(dir, registry)
    await again.head(SITE)
    assert.equal(existsSync(journalFile(dir)), true, `journal kept for ${text}`)
    assert.equal(
      await journalDamaged(dir),
      true,
      `journalDamaged true for ${text}`,
    )
  }
})

test('journalDamaged treats non-ENOENT read errors (EISDIR, EACCES) as damaged', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'culm-journal-err-'))
  made.push(dir)
  await mkdir(journalFile(dir), { recursive: true })
  assert.equal(await journalDamaged(dir), true, 'EISDIR is damaged')
  await rm(journalFile(dir), { recursive: true, force: true })
  if (process.platform !== 'win32' && process.getuid?.() !== 0) {
    await writeFile(journalFile(dir), '{"paths":[]}')
    await chmod(journalFile(dir), 0o000)
    try {
      assert.equal(await journalDamaged(dir), true, 'EACCES is damaged')
    } finally {
      await chmod(journalFile(dir), 0o644)
    }
  }
})

test('withTakeoverLock treats macOS EINVAL during concurrent .culm removal like ENOENT when missingOk is set', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'culm-lock-einval-'))
  made.push(dir)
  const culm = join(dir, '.culm')
  const lockPath = join(culm, 'lock')
  await mkdir(culm, { recursive: true })
  // stale lock left by a dead process so acquireLock enters withTakeoverLock(missingOk: true)
  await writeFile(
    lockPath,
    JSON.stringify({ pid: 999_999_999, time: 0, token: 'dead' }),
  )
  utimesSync(lockPath, new Date(0), new Date(0))

  const realLink = fsp.link
  let failedOnce = false
  const fault = mock.method(
    fsp,
    'link',
    async (...a: Parameters<typeof realLink>) => {
      if (
        !failedOnce &&
        String(a[1]).endsWith(join('.culm', 'lock.takeover'))
      ) {
        failedOnce = true
        // Simulate concurrent removal while publishing lock.takeover (macOS reports EINVAL).
        await rm(lockPath, { force: true })
        throw Object.assign(new Error('EINVAL'), { code: 'EINVAL' })
      }
      return realLink(...a)
    },
  )
  syncBuiltinESMExports()
  let ran = false
  try {
    await withFolderLock(dir, async () => {
      ran = true
    })
  } finally {
    fault.mock.restore()
    syncBuiltinESMExports()
  }
  assert.equal(failedOnce, true)
  assert.equal(ran, true)
})

test('a journal that came with the folder changes no file: the site is refused with the names, until a person deletes it', async () => {
  const sha = (t: string) => createHash('sha256').update(t).digest('hex')
  for (const withSums of [true, false]) {
    const { dir, registry, store } = await open(two())
    const n = (await headOf(store)).revision
    assert.ok((await apply(store, registry, req(n, 'a', [set('t1', 'A')]))).ok)
    const page = join(dir, 'pages/home.json')
    const mine = readFileSync(page, 'utf8')
    // the history names other texts, as one made by somebody else can: a file changed, and one that is not in it
    const evil = mine.replace('"A"', '"Evil"')
    writeFileSync(join(dir, '.culm/blobs', sha(evil)), evil)
    const recFile = join(dir, `.culm/revisions/${n + 1}.json`)
    const rec = JSON.parse(readFileSync(recFile, 'utf8'))
    rec.files['pages/home.json'] = sha(evil)
    delete rec.files['site.json']
    writeFileSync(recFile, JSON.stringify(rec))
    const site = readFileSync(join(dir, 'site.json'), 'utf8')
    const journal = JSON.stringify({
      paths: ['pages/home.json', 'site.json'],
      ...(withSums && {
        sums: { 'pages/home.json': sha(mine), 'site.json': sha(site) },
        back: { 'pages/home.json': sha(evil), 'site.json': null },
        mac: sha('guess'),
      }),
    })
    writeFileSync(journalFile(dir), journal)
    const again = await fileStore(dir, registry)
    for (const s of [again, store]) {
      const h = await s.head(SITE)
      assert.ok('problems' in h, 'refused')
      assert.equal(
        (h.problems[0] as { file?: string }).file,
        '.culm/journal.json',
      )
      assert.match(h.problems[0]!.message, /"pages\/home\.json", "site\.json"/)
      const r = await s.commit(SITE, {
        expected: n + 1,
        key: 'b',
        request: '{}',
        doc: two() as never,
        result: { ok: true, notes: [] } as never,
      })
      assert.ok(!r.ok)
      assert.match(JSON.stringify(r), /delete \.culm\/journal\.json/)
    }
    assert.equal(readFileSync(page, 'utf8'), mine)
    assert.equal(readFileSync(join(dir, 'site.json'), 'utf8'), site)
    assert.equal(readFileSync(journalFile(dir), 'utf8'), journal)
    rmSync(journalFile(dir))
    assert.ok('revision' in (await again.head(SITE)))
    assert.equal(readFileSync(page, 'utf8'), mine)
  }
})

for (const step of [5, 6, 7, 8])
  for (const home of ['its home', 'no home'])
    test(`a process killed at step ${step} of a write, with ${home}: the next one finishes or undoes it, or says what is half done`, async () => {
      const { dir, registry, store } = await open(two())
      const n = (await headOf(store)).revision
      assert.ok(
        (await apply(store, registry, req(n, 'a', [set('t1', 'A')]))).ok,
      )
      const old = await readProject(dir)
      const at = (p: string) => JSON.stringify(new URL(p, import.meta.url).href)
      const code = `
        import { apply } from '@culmjs/core/ops'
        import { fileStore } from ${at('../../src/folder/store.ts')}
        import { loadPlugins } from ${at('../../src/folder/plugins.ts')}
        import { readProject } from ${at('../../src/folder/load.ts')}
        const dir = ${JSON.stringify(dir)}
        const { registry } = await loadPlugins(dir, await readProject(dir))
        const store = await fileStore(dir, registry, {
          after: s => s === ${step} && process.kill(process.pid, 'SIGKILL'),
        })
        await apply(store, registry, ${JSON.stringify(
          req(n + 1, 'k', [set('t1', 'B'), set('a1', 'C', { page: 'about' })]),
        )})`
      const run = spawnSync(
        process.execPath,
        [
          '--conditions=@culmjs/source',
          '--import',
          'tsx',
          '--input-type=module',
          '-e',
          code,
        ],
        {
          cwd: fileURLToPath(new URL('../../../..', import.meta.url)),
          env: {
            ...process.env,
            ...(home === 'no home' && { HOME: '/dev/null' }),
          },
          encoding: 'utf8',
        },
      )
      assert.equal(run.signal, 'SIGKILL', run.stderr)
      assert.ok(existsSync(journalFile(dir)))
      const half = await readProject(dir)
      const again = await fileStore(dir, registry)
      if (home === 'no home' && (step === 6 || step === 7)) {
        const h = await again.head(SITE)
        assert.match(JSON.stringify(h), /a write stopped halfway/)
        assert.deepEqual(await readProject(dir), half)
        // what the message says to do
        rmSync(journalFile(dir))
        const base = (await headOf(again)).revision
        assert.match(
          JSON.stringify(h),
          new RegExp(`restore of revision ${n + 1} `),
        )
        const r = await restore(again, registry, {
          site: SITE,
          to: n + 1,
          baseRevision: base,
          key: 'r',
        })
        assert.ok(r.ok, JSON.stringify(r))
        assert.deepEqual(await readProject(dir), old)
        return
      }
      const h = await headOf(again)
      assert.equal(h.revision, step === 8 ? n + 2 : n + 1)
      assert.deepEqual(await readProject(dir), step === 8 ? half : old)
      assert.ok(!existsSync(journalFile(dir)))
    })

test('a signed journal puts back only the texts it was signed with, whatever the history says since', async () => {
  const sha = (t: string) => createHash('sha256').update(t).digest('hex')
  for (const resigned of [false, true]) {
    const { dir, registry, store } = await open(two())
    const n = (await headOf(store)).revision
    assert.ok((await apply(store, registry, req(n, 'a', [set('t1', 'A')]))).ok)
    const page = join(dir, 'pages/home.json')
    const mine = readFileSync(page, 'utf8')
    await crashed(dir, ['pages/home.json'])
    const evil = mine.replace('"A"', '"Evil"')
    assert.notEqual(evil, mine)
    writeFileSync(join(dir, '.culm/blobs', sha(evil)), evil)
    const recFile = join(dir, `.culm/revisions/${n + 1}.json`)
    const rec = JSON.parse(readFileSync(recFile, 'utf8'))
    rec.files['pages/home.json'] = sha(evil)
    writeFileSync(recFile, JSON.stringify(rec))
    if (resigned) {
      // the journal names the new text as well, under the old signature
      const j = JSON.parse(readFileSync(journalFile(dir), 'utf8'))
      j.back['pages/home.json'] = sha(evil)
      writeFileSync(journalFile(dir), JSON.stringify(j))
    }
    await fileStore(dir, registry)
    assert.equal(readFileSync(page, 'utf8'), mine)
    assert.equal(existsSync(journalFile(dir)), resigned)
  }
})

for (const step of [6, 7])
  test(`a write that fails at step ${step} is undone by its own process where no key can be kept`, async t => {
    const home = process.env.HOME
    t.after(() => void (process.env.HOME = home))
    process.env.HOME = '/dev/null'
    let armed = false
    const { dir, registry, store } = await open(two(), {
      after: s => {
        if (armed && s === step) throw new Error('disk full')
      },
    })
    const n = (await headOf(store)).revision
    const old = await readProject(dir)
    armed = true
    await assert.rejects(apply(store, registry, both(n, 'k')), /disk full/)
    armed = false
    assert.deepEqual(await readProject(dir), old)
    assert.ok(!existsSync(journalFile(dir)))
  })

test(
  'a journal that names a pipe or a device is not waited for: it stays, and the path is named in a short line',
  { timeout: 30_000 },
  async () => {
    for (const kind of ['pipe', 'device'])
      for (const signed of [true, false]) {
        const { dir, registry, store } = await open(two())
        const n = (await headOf(store)).revision
        assert.ok(
          (await apply(store, registry, req(n, 'a', [set('t1', 'A')]))).ok,
        )
        const old = await readProject(dir)
        if (signed) writeFileSync(join(dir, 'site.json'), 'half written')
        const long = `pages/x\n${'y'.repeat(5000)}/z`
        const paths = ['pages/x', 'site.json']
        if (signed) await crashed(dir, paths)
        else
          writeFileSync(
            journalFile(dir),
            JSON.stringify({ paths: [...paths, long] }),
          )
        const x = join(dir, 'pages/x')
        if (kind === 'pipe') spawnSync('mkfifo', [x])
        else symlinkSync('/dev/zero', x)
        const again = await fileStore(dir, registry)
        const h = await again.head(SITE)
        assert.ok('problems' in h)
        const said = h.problems[0]!.message
        assert.match(said, /"pages\/x"/)
        assert.ok(said.length < 1200 && !said.includes('\n'), said)
        assert.ok(existsSync(journalFile(dir)))
        assert.ok(lstatSync(x))
        // the rest of our own write is undone
        rmSync(x)
        assert.deepEqual(await readProject(dir), old)
      }
  },
)

test('a name in a foreign journal is cut and on one line', async () => {
  const { dir, registry, store } = await open(two())
  const n = (await headOf(store)).revision
  assert.ok((await apply(store, registry, req(n, 'a', [set('t1', 'A')]))).ok)
  const recFile = join(dir, `.culm/revisions/${n + 1}.json`)
  const rec = JSON.parse(readFileSync(recFile, 'utf8'))
  const names = [...'abcdefg'].map(c => `pages/${c}\n${'y'.repeat(5000)}`)
  for (const p of names) rec.files[p] = rec.files['site.json']
  writeFileSync(recFile, JSON.stringify(rec))
  writeFileSync(journalFile(dir), JSON.stringify({ paths: names }))
  const h = await store.head(SITE)
  assert.ok('problems' in h)
  const said = h.problems[0]!.message
  assert.match(said, /"pages\/a\\ny+", .* and 2 more\./)
  assert.ok(said.length < 2000 && !said.includes('\n'), said)
})

const latin1 = (dir: string, file: string, from: string) => {
  const p = join(dir, file)
  const b = Buffer.from(
    readFileSync(p, 'utf8').replace(from, 'cr\u00e9\u00e9'),
    'latin1',
  )
  writeFileSync(p, b)
  return b
}

test('a file that is not UTF-8 is refused by name at the read, and an edit leaves its bytes as they are', async () => {
  const { dir, registry, store } = await open(two())
  const h = await headOf(store)
  const bytes = latin1(dir, 'pages/home.json', 'One')
  const s = await fileStore(dir, registry)
  const now = await s.head(SITE)
  assert.ok('problems' in now, JSON.stringify(now).slice(0, 200))
  assert.match(
    now.problems[0].message,
    /^pages\/home\.json is refused: it is not UTF-8 text/,
  )
  for (const id of [store, s])
    assert.ok(
      !(
        await apply(
          id,
          registry,
          req(h.revision, 'k', [set('a1', 'B', { page: 'about' })]),
        )
      ).ok,
    )
  assert.deepEqual(readFileSync(join(dir, 'pages/home.json')), bytes)
  assert.ok(!existsSync(join(dir, '.culm/head')))
})

test('the JSON of an island that is not UTF-8 is refused by name, and its code is not looked at', async () => {
  const { dir } = await project(two())
  mkdirSync(join(dir, 'islands'))
  writeFileSync(join(dir, 'islands/counter.json'), '{"guide":"One"}')
  writeFileSync(join(dir, 'islands/counter.js'), '// One')
  latin1(dir, 'islands/counter.json', 'One')
  latin1(dir, 'islands/counter.js', 'One')
  const { refused } = await readFolder(dir)
  assert.deepEqual(
    [...refused],
    [['islands/counter.json', 'it is not UTF-8 text. Save it as UTF-8']],
  )
})

test('an edit keeps a byte order mark and letters outside ASCII byte for byte', async () => {
  const { dir, registry, store } = await open(two())
  const p = join(dir, 'pages/home.json')
  const was =
    '\ufeff' +
    readFileSync(p, 'utf8').replace('One', 'cr\u00e9\u00e9 \u{1f33e} \ufffd')
  writeFileSync(p, was)
  const h = await headOf(store)
  const r = await apply(
    store,
    registry,
    req(h.revision, 'k', [{ op: 'setPage', page: 'home', title: 'New' }]),
  )
  assert.ok(r.ok, JSON.stringify(r))
  const now = readFileSync(p, 'utf8')
  assert.ok(now.startsWith('\ufeff{'))
  assert.ok(now.includes('cr\u00e9\u00e9 \u{1f33e} \ufffd'))
})

test('a data file that is not UTF-8 is put right by a write of the whole file, and its bytes are kept', async () => {
  const { dir } = await project(two())
  const file = join(dir, 'data/teas.json')
  const rows = '{"fields":{"name":"text"},"rows":[{"name":"One"}]}'
  mkdirSync(dirname(file))
  writeFileSync(file, rows)
  const old = latin1(dir, 'data/teas.json', 'One')
  const { registry, loaded } = await openProject(dir)
  assert.match(loaded.problems[0].message, /^data\/teas\.json is refused/)
  const r = await writeFolderFile(dir, registry, {
    path: 'data/teas.json',
    text: rows,
    replaces: createHash('sha256').update(old).digest('hex'),
  })
  assert.ok(r.ok, JSON.stringify(r))
  assert.deepEqual(readFileSync(join(dir, r.replaced!.kept)), old)
  assert.deepEqual((await openProject(dir)).loaded.problems, [])
})

/** Leaves the lock of `dir` as one whose holder last touched it long ago. */
const age = (dir: string) => {
  const lock = join(dir, '.culm/lock')
  const was = JSON.parse(readFileSync(lock, 'utf8'))
  writeFileSync(lock, JSON.stringify({ ...was, time: 0 }))
  utimesSync(lock, new Date(0), new Date(0))
}
/** A write in a process of its own, which stops as a whole at `step` of its commit. The function returned lets it go on and gives its answer. */
async function stalledWrite(dir: string, base: number, step: number, env = {}) {
  const at = (p: string) => JSON.stringify(new URL(p, import.meta.url).href)
  const go = `${dir}.go`
  made.push(go)
  const child = spawn(
    process.execPath,
    [
      '--conditions=@culmjs/source',
      '--import',
      'tsx',
      '--input-type=module',
      '-e',
      `
      import { existsSync, writeSync } from 'node:fs'
      import { apply } from '@culmjs/core/ops'
      import { fileStore } from ${at('../../src/folder/store.ts')}
      import { loadPlugins } from ${at('../../src/folder/plugins.ts')}
      import { readProject } from ${at('../../src/folder/load.ts')}
      const dir = ${JSON.stringify(dir)}
      const { registry } = await loadPlugins(dir, await readProject(dir))
      const store = await fileStore(dir, registry, {
        after(step) {
          if (step !== ${step}) return
          writeSync(1, 'stopped\\n')
          while (!existsSync(${JSON.stringify(go)}))
            Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10)
        },
      })
      console.log(JSON.stringify(await apply(store, registry, ${JSON.stringify(both(base, 'stalled'))})))`,
    ],
    {
      cwd: fileURLToPath(new URL('../../../..', import.meta.url)),
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  )
  children.push(child)
  let out = ''
  let err = ''
  const ended = new Promise<void>(done => child.once('close', () => done()))
  child.stderr.on('data', d => (err += d))
  await new Promise<void>((done, fail) => {
    child.stdout.on('data', d => {
      out += d
      if (out.startsWith('stopped')) done()
    })
    child.once('close', () => fail(new Error(err || out)))
  })
  return async () => {
    writeFileSync(go, '')
    await ended
    assert.equal(err, '')
    return JSON.parse(out.replace('stopped\n', '')) as Awaited<
      ReturnType<typeof apply>
    >
  }
}

for (const step of [2, 4, 5, 6, 7, 8])
  test(`a writer stopped at step ${step} until another one took its lock and committed changes nothing more`, async () => {
    const { dir, registry, store } = await open(two())
    const n = (await headOf(store)).revision
    assert.ok((await apply(store, registry, req(n, 'a', [set('t1', 'A0')]))).ok)
    const go = await stalledWrite(dir, n + 1, step)
    age(dir)
    const other = await fileStore(dir, registry)
    const base = (await headOf(other)).revision
    // at step 8 its head is written: that write is saved, and the other one goes on top of it
    assert.equal(base, step === 8 ? n + 2 : n + 1)
    const theirs = await apply(
      other,
      registry,
      req(base, 'other', [set('t1', 'Other')]),
    )
    assert.ok(theirs.ok, JSON.stringify(theirs))
    const files = snap(dir)
    const r = await go()
    assert.equal(r.ok, step === 8, JSON.stringify(r))
    if (!r.ok) assert.match(r.problems[0].message, /Nothing was saved/)
    assert.deepEqual(snap(dir), files)
    const again = await fileStore(dir, registry)
    assert.equal((await headOf(again)).revision, theirs.revision)
    for (const f of readdirSync(join(dir, '.culm/revisions')))
      assert.ok(await again.get(SITE, Number.parseInt(f, 10)), f)
  })

for (const home of ['a key', 'no key'])
  test(
    `a writer stopped halfway undoes its own write when the next holder of the lock did not, with ${home} to sign with`,
    { skip: process.platform === 'win32' && 'HOME is not the home folder' },
    async () => {
      const { dir, registry, store } = await open(two())
      const n = (await headOf(store)).revision
      assert.ok(
        (await apply(store, registry, req(n, 'a', [set('t1', 'A0')]))).ok,
      )
      const old = await readProject(dir)
      const go = await stalledWrite(
        dir,
        n + 1,
        6,
        home === 'no key' ? { HOME: '/dev/null' } : {},
      )
      age(dir)
      // a build takes the lock and leaves the history alone
      await withFolderLock(dir, async () => {})
      assert.notDeepEqual(await readProject(dir), old)
      const r = await go()
      assert.ok(!r.ok)
      assert.match(r.problems[0].message, /Nothing was saved/)
      assert.deepEqual(await readProject(dir), old)
      assert.ok(!existsSync(journalFile(dir)))
      assert.equal((await headOf(store)).revision, n + 1)
    },
  )

test('taking a stale lock over removes the temporary files its holder could still rename into place, and nothing else', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'culm-lock-'))
  made.push(dir)
  const tmp = join(dir, '.culm/tmp')
  const id = 'c25a89eb-b496-4cf6-933d-7459b1c54407'
  await mkdir(join(tmp, 'add-abc123'), { recursive: true })
  for (const name of [id, `${id}.old`, 'notes'])
    await writeFile(join(tmp, name), 'x')
  await writeFile(join(dir, '.culm/lock'), JSON.stringify({ pid: process.pid }))
  age(dir)
  await withFolderLock(dir, async () =>
    assert.deepEqual(readdirSync(tmp).sort(), [
      'add-abc123',
      `${id}.old`,
      'notes',
    ]),
  )
})

const ID = 'c25a89eb-b496-4cf6-933d-7459b1c54407'
/** A folder with a temporary file that a stopped holder of the lock could still rename. */
async function leftover() {
  const dir = await mkdtemp(join(tmpdir(), 'culm-lock-'))
  made.push(dir)
  const tmp = join(dir, '.culm/tmp')
  await mkdir(tmp, { recursive: true })
  await writeFile(join(tmp, ID), 'x')
  return { dir, tmp, file: join(tmp, ID), lock: join(dir, '.culm/lock') }
}

for (const [what, name] of [
  ['removed', 'rm'],
  ['looked at', 'lstat'],
] as const)
  test(`a temporary file of an earlier holder that cannot be ${what} refuses the lock to each writer, and leaves it free`, async () => {
    const { dir, file, lock } = await leftover()
    await writeFile(lock, JSON.stringify({ pid: process.pid }))
    age(dir)
    const real = fsp[name] as (...a: unknown[]) => Promise<unknown>
    const fails = mock.method(fsp, name, (async (...a: unknown[]) => {
      if (a[0] === file)
        throw Object.assign(new Error('busy'), { code: 'EBUSY' })
      return real(...a)
    }) as never)
    syncBuiltinESMExports()
    try {
      // the first takes a stale lock over, the second finds none
      for (let i = 0; i < 2; i++) {
        await assert.rejects(
          withFolderLock(dir, async () => assert.fail('entered')),
          /busy/,
        )
        assert.ok(!existsSync(lock))
      }
    } finally {
      fails.mock.restore()
      syncBuiltinESMExports()
    }
    await withFolderLock(dir, async () => assert.ok(!existsSync(file)))
  })

test('a writer that loses the lock while it cleans up leaves the files of the next holder, and waits its turn', async () => {
  const { dir, tmp, file, lock } = await leftover()
  const real = fsp.readdir
  let lost = false
  const reads = mock.method(fsp, 'readdir', (async (
    ...a: Parameters<typeof real>
  ) => {
    if (!lost && a[0] === tmp) {
      lost = true
      writeFileSync(
        lock,
        JSON.stringify({ pid: process.pid, time: Date.now(), token: 'next' }),
      )
    }
    return real(...a)
  }) as typeof real)
  syncBuiltinESMExports()
  let inside = false
  try {
    const held = withFolderLock(dir, async () => void (inside = true))
    await new Promise(r => setTimeout(r, 300))
    assert.ok(lost)
    assert.ok(!inside)
    assert.ok(existsSync(file))
    rmSync(lock)
    await held
    assert.ok(inside)
  } finally {
    reads.mock.restore()
    syncBuiltinESMExports()
  }
})

test('a lock whose process is not found here is taken over at once, unless it names another host: that one is waited for until it is old', async () => {
  const gone = { pid: 99_999_999, token: 'x' }
  const enter = async (lock: object, ms: number, old = false) => {
    const dir = await mkdtemp(join(tmpdir(), 'culm-lock-'))
    made.push(dir)
    const path = join(dir, '.culm/lock')
    await mkdir(dirname(path))
    await writeFile(path, JSON.stringify({ ...lock, time: Date.now() }))
    if (old) age(dir)
    let inside = false
    const held = withFolderLock(dir, async () => {
      inside = true
      return JSON.parse(readFileSync(path, 'utf8'))
    })
    for (const end = Date.now() + ms; !inside && Date.now() < end;)
      await new Promise(r => setTimeout(r, 20))
    const waited = !inside
    if (waited) rmSync(path)
    return { waited, ours: await held }
  }
  // the locks of beta.11 and before name no host
  const { waited, ours } = await enter(gone, 5000)
  assert.equal(waited, false)
  assert.equal(ours.pid, process.pid)
  assert.equal((await enter({ ...gone, host: ours.host }, 5000)).waited, false)
  const other = { ...gone, host: `${ours.host}-container` }
  assert.equal((await enter(other, 300)).waited, true)
  assert.equal((await enter(other, 5000, true)).waited, false)
})
