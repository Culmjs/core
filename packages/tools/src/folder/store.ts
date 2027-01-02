import { createHash, createHmac, randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import {
  access,
  link,
  lstat,
  mkdir,
  open,
  readdir,
  readFile,
  readlink,
  realpath,
  rename,
  rm,
  rmdir,
  stat,
  utimes,
} from 'node:fs/promises'
import { hostname } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import type { Limits, Registry, SiteDocument } from '@culmjs/core'
import type { ApplyResult, SiteStore } from '@culmjs/core/ops'
import { keepFolder, loadFiles, loadFolder, readFolder } from './load.ts'
import type { Loaded } from './load.ts'
import { readLimits, type Located } from './plugins.ts'
import { parseFile } from './jsonc.ts'
import { isMarkdown } from './markdown.ts'
import { fileEdits } from './write.ts'
import { isObj } from '../shared.ts'
import { shaderInput, shaderParentOk, shaderPath } from './shaders.ts'
import { inside, resolveFile } from './files.ts'
import {
  linkedFolder,
  linkedHistory,
  NO_LINK,
  refuseLinkedHistory,
} from './links.ts'
import { signingKey } from './signingKey.ts'

// After a look change the loader re-derives the look-derived `fonts` and site `styles` from the new look (load.ts:731-735, siteStyles.ts:50-55) and the plan keeps the old ones, so only then are those two left out; an unchanged look compares everything.
// The blocks of a Markdown page follow its file: a new title is its heading too, and a new address is in the links of other pages. `fileEdits` has refused every other change of them, so they are left out as well.
const sameDoc = (
  a: SiteDocument,
  b: SiteDocument,
  lookChanged: boolean,
  fileOf: (page: string) => string | undefined,
) => {
  const skip = lookChanged ? { styles: undefined, fonts: undefined } : {}
  const part = (d: SiteDocument) => ({
    ...d,
    ...skip,
    pages: d.pages.map(p =>
      isMarkdown(fileOf(p.id)) ? { ...p, root: undefined } : p,
    ),
  })
  return isDeepStrictEqual(part(a), part(b))
}

export const KEPT_REVISIONS = 200
export const LOCK_STALE_MS = 60_000
const EMPTY_LOCK_GRACE_MS = 500
const LOCK_NOTICE_MS = 3000
/** Where a commit in flight records what it will rename, from before its first rename until the commit is done. */
export const journalFile = (dir: string) => join(dir, '.culm', 'journal.json')
/**
 * What a reader takes before and after its reads to know that no commit touched the folder between them, or undefined while a commit's
 * journal is present. A commit writes its journal before it renames a file, writes the head (`.culm/head`, which a first commit
 * creates) before it removes the journal, and holds the lock throughout: a commit that began or ended between two marks left the
 * journal at one of them or changed the head. A commit that is rolled back writes the same head again, as a new file, so the mark
 * holds which file it is too.
 */
export const commitMark = async (dir: string) => {
  const there = await access(journalFile(dir)).then(
    () => true,
    () => false,
  )
  if (there) return undefined
  const head = join(dir, '.culm', 'head')
  try {
    const { ino, mtimeNs } = await lstat(head, { bigint: true })
    return `${ino} ${mtimeNs} ${await plainText(head)}`
  } catch {
    return ''
  }
}

/** Whether `.culm/journal.json` is there and is not a journal: not JSON, or not an object that lists `paths`. A commit writes its journal whole, so this is damage, not a commit under way; recovery does not guess at it and a commit's next journal replaces it. */
export const journalDamaged = async (dir: string) => {
  let text: string
  try {
    text = await plainText(journalFile(dir))
  } catch (e) {
    return code(e) !== 'ENOENT' && code(e) !== 'ENOTDIR'
  }
  try {
    const raw: unknown = JSON.parse(text)
    return !isObj(raw) || !Array.isArray(raw.paths)
  } catch {
    return true
  }
}

/** What a commit is about to write: the hash of each file after it (`sums`) and before it (`back`), null for no file. */
type Journal = {
  paths: string[]
  sums: Record<string, string | null>
  back: Record<string, string | null>
}
/** The signature of a journal, made with a key outside the project: a `.culm/` may come with a folder from somebody else. Undefined when this account can keep no key. */
const journalMac = async (dir: string, j: Record<keyof Journal, unknown>) => {
  const key = await signingKey(dir)
  return (
    key &&
    createHmac('sha256', key)
      .update(`journal\n${JSON.stringify([j.paths, j.sums, j.back])}`)
      .digest('hex')
  )
}
/** The text of `.culm/journal.json`. */
export const journalText = async (dir: string, j: Journal) =>
  JSON.stringify({ ...j, mac: await journalMac(dir, j) })

/** The format of a revision record. A record with no `v` was written before the number, and is 1. */
const REC_VERSION = 1
type Rec = {
  v?: number
  files: Record<string, string>
  by: 'culm' | 'outside'
  key?: string
  request?: string
  receipt?: Parameters<SiteStore['commit']>[1]['receipt']
  result?: ApplyResult
  time: number
}
type Records = Map<number, Rec>
type State =
  | { kind: 'fresh'; stale?: true }
  | { kind: 'ok'; revision: number; rec: Rec }
  | { kind: 'bad'; problem: Located }
type Refusal = {
  ok: false
  code: 'REVISION_CONFLICT' | 'KEY_CONFLICT' | 'SOURCE_CONFLICT'
  problems?: Located[]
}

/** Revisions hold referenced shader pairs alongside the site's JSON files. */
const covered = (p: string) =>
  p === 'culm.json' ||
  p === 'site.json' ||
  /^(pages|pieces|blocks)\//.test(p) ||
  shaderPath(p)
/** A path a record or journal may name: covered, relative, no `..`, backslash or null byte. */
const plain = (p: string) =>
  !p.includes('..') && !p.includes('\\') && !p.includes('\0') && !isAbsolute(p)
const safe = (p: string) => covered(p) && plain(p)
const sha = (t: string) => createHash('sha256').update(t).digest('hex')
/** The files of a read, as one comparable text. */
export const stamp = (files: Loaded['files']) =>
  sha(JSON.stringify(files.map(f => [f.path, f.sha256])))
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const code = (e: unknown) => (e as NodeJS.ErrnoException | undefined)?.code
const HEX = /^[0-9a-f]{64}$/
const RECORD = /^(\d+)\.json$/
/** Temporary writes, the old file held by `writeFolderFile`, and staging for `culm add`. */
const TEMPORARY = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}(?:\.old)?$/
const STAGING = /^add-\w{6}$/
const isPlain = (path: string) =>
  lstat(path).then(
    s => s.isFile(),
    () => false,
  )
/** Read a plain file without following a link. */
export async function plainText(path: string) {
  if (!(await lstat(path)).isFile())
    throw new Error(`${path} is not a plain file.`)
  return readFile(path, { encoding: 'utf8', flag: NO_LINK })
}

/** What a culm.json text says beside `limits.css` and `favicon`, the two settings a commit may write; undefined when it does not parse. */
const personsPart = (text: string) => {
  const { value, errors } = parseFile(text)
  if (errors.length || !isObj(value)) return undefined
  const limits = isObj(value.limits) ? value.limits : {}
  return {
    ...value,
    favicon: undefined,
    limits: { ...limits, css: undefined },
  }
}

/** A kept link's current bytes are no witness for the restored revision if a
 * rename or removal can change its resolution. Check the final physical write
 * set (after adoption), including mutations to intermediate file links. */
async function restoreLinksSafe(
  dir: string,
  kept: Iterable<string>,
  paths: string[],
  was: ReadonlyMap<string, string>,
) {
  const changed = new Set(paths)
  const held = [...kept].filter(p => shaderPath(p) && !changed.has(p))
  if (!held.length || !paths.some(p => was.has(p))) return true
  const identity = ({ dev, ino }: { dev: bigint; ino: bigint }) =>
    `${dev}:${ino}`
  try {
    if (!(await shaderParentOk(dir))) return false
    const root = await realpath(dir)
    const dependencies = new Set<string>()
    for (const p of held) {
      let path = join(root, p)
      let entry = await lstat(path, { bigint: true })
      if (!entry.isSymbolicLink()) continue
      if (!(await resolveFile(dir, 'effects', p.slice('effects/'.length))))
        return false
      for (let hops = 0; entry.isSymbolicLink(); hops++) {
        if (hops === 64) return false
        const link = await readlink(path)
        // Resolve the parent as the filesystem sees it (link/.. need not be
        // the lexical parent). Inspect only directory entries inside the site.
        const raw = isAbsolute(link) ? link : `${dirname(path)}${sep}${link}`
        const parent = await realpath(dirname(raw))
        if (parent !== root && !inside(root, parent)) return false
        path = join(parent, basename(raw))
        entry = await lstat(path, { bigint: true })
        dependencies.add(identity(entry))
      }
      if (!entry.isFile() || !inside(join(root, 'effects'), path)) return false
    }
    if (!dependencies.size) return true
    for (const p of changed) {
      if (!was.has(p)) continue // an absent destination cannot be on an existing link chain
      const parent = await realpath(dirname(join(root, p)))
      if (parent !== root && !inside(root, parent)) return false
      // Rename/unlink mutates the entry, not its ultimate referent. Removing
      // an independent symlink to the same backing file is harmless.
      if (
        dependencies.has(
          identity(await lstat(join(parent, basename(p)), { bigint: true })),
        )
      )
        return false
    }
    return true
  } catch {
    return false
  }
}

/** Treat an unknown or inaccessible process as alive. */
export const processAlive = (pid: unknown) => {
  if (typeof pid !== 'number') return true
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return code(e) !== 'ESRCH'
  }
}

/** A folder lock this process took. */
type Lock = {
  /** Whether it is still this holder's: one that was stopped for longer than LOCK_STALE_MS may have lost it to another writer. */
  held(): Promise<boolean>
  release(): Promise<void>
}
/** Asked directly before each change a commit or a recovery makes, so a holder that lost its lock changes nothing more. */
const stillHeld = async (lock: Lock) => {
  if (!(await lock.held()))
    throw new Error(
      'This write was stopped for so long that another one took the folder lock over.',
    )
}

/** With `lock`, the file is put in place only while that lock is held. */
async function putAtomic(
  culm: string,
  path: string,
  body: string | Uint8Array,
  lock?: Lock,
) {
  const old = await lstat(path).catch(e => {
    if (code(e) !== 'ENOENT') throw e
  })
  const mode = old?.isFile() ? old.mode & 0o777 : undefined
  if (mode !== undefined && (mode & 0o222) === 0)
    // named from the site's folder: an agent reads this, maybe on another computer
    throw new Error(
      `Cannot overwrite ${relative(dirname(culm), path).split(sep).join('/')} because it is read-only.`,
    )

  const tmp = join(culm, 'tmp', randomUUID())
  await mkdir(dirname(tmp), { recursive: true })
  await mkdir(dirname(path), { recursive: true })
  const fh = await open(tmp, 'wx', mode)
  try {
    try {
      await fh.writeFile(body)
      // The umask may have removed permissions when the file was created.
      if (mode !== undefined) await fh.chmod(mode)
    } finally {
      await fh.close()
    }
    // after the temporary file is there: a writer that takes the lock over from now on removes it first (`acquireLock`), so this
    // rename is done before that writer reads anything, or it fails
    if (lock) await stillHeld(lock)
    await rename(tmp, path)
  } catch (e) {
    await rm(tmp, { force: true }).catch(() => {})
    throw e
  }
}

/** Where a process id means something: a container, or Linux inside Windows (which has the host name of Windows), has ids of its own. */
const host = () => `${process.platform} ${hostname()}`

/** If writing fails, remove only the file we opened. Another writer may have taken over. */
async function createLockFile(path: string, payload: string) {
  const fh = await open(path, 'wx')
  try {
    await fh.writeFile(payload)
    await fh.close()
  } catch (e) {
    const mine = await fh.stat({ bigint: true }).catch(() => undefined)
    await fh.close().catch(() => {})
    const onDisk = await lstat(path, { bigint: true }).catch(() => undefined)
    if (
      mine && onDisk
        ? mine.dev === onDisk.dev && mine.ino === onDisk.ino
        : payload.startsWith(await readFile(path, 'utf8').catch(() => 'x'))
    )
      await rm(path, { force: true }).catch(() => {})
    throw e
  }
}

/** Publish the complete file where possible. On disks without hard links, open exclusively before writing. */
async function linkLock(from: string, path: string, payload?: string) {
  try {
    await link(from, path)
  } catch (e) {
    if (!['ENOTSUP', 'EOPNOTSUPP', 'ENOSYS', 'EPERM'].includes(code(e) ?? ''))
      throw e
    await createLockFile(path, payload ?? (await readFile(from, 'utf8')))
  }
}

/** Only a takeover under the gate may replace an existing file. */
async function writeLock(
  path: string,
  now: () => number,
  token: string,
  mode: 'create' | 'replace',
) {
  const tmp = join(dirname(path), `lock.${token}`)
  const payload = JSON.stringify({
    pid: process.pid,
    host: host(),
    time: now(),
    token,
  })
  await createLockFile(tmp, payload)
  try {
    if (mode === 'replace') await rename(tmp, path)
    else await linkLock(tmp, path, payload)
  } finally {
    await rm(tmp, { force: true }).catch(() => {})
  }
}

function lockStale(
  cur: string,
  touched: number,
  now: number,
  unchanged: number,
) {
  // Older writers and disks without hard links open the lock before filling it.
  if (cur === '') return unchanged >= EMPTY_LOCK_GRACE_MS
  let info: { pid?: unknown; host?: unknown; time?: number }
  try {
    info = JSON.parse(cur)
  } catch {
    info = {}
  }
  const time = Math.max(info?.time ?? 0, touched)
  return (
    now - time > LOCK_STALE_MS ||
    unchanged >= LOCK_STALE_MS ||
    // a process that is not found here may live on another host; a lock of an older Culm names none and is taken for one of ours
    ((info?.host ?? host()) === host() && !processAlive(info?.pid))
  )
}

/** Wait for a stale lock and return its text, or undefined if it went away.
 * With no poll interval, recheck once under the takeover lock without waiting. */
function watchLock(path: string, now: () => number) {
  const start = performance.now()
  let reported = false
  let last: { cur: string; touched: number; since: number } | undefined
  return async (pollMs = 0) => {
    for (;;) {
      const cur = await readFile(path, 'utf8').catch(() => undefined)
      if (cur === undefined) return
      const touched = await stat(path).then(
        s => s.mtimeMs,
        () => undefined,
      )
      if (touched === undefined) return
      const at = performance.now()
      // A live holder refreshes mtime. If the pid is reused and the clock goes
      // back, elapsed time still bounds the wait for an unchanged lock.
      if (last?.cur !== cur || last.touched !== touched)
        last = { cur, touched, since: at }
      if (lockStale(cur, touched, now(), at - last.since)) return cur
      if (!pollMs) return
      if (!reported && at - start >= LOCK_NOTICE_MS) {
        console.error(
          `Waiting for the folder lock at ${path} to be released or expire.`,
        )
        reported = true
      }
      await sleep(pollMs)
    }
  }
}

/** Serializes stale lock takeovers and lock releases under `.culm/lock.takeover` so an active successor lock is never transiently absent. */
async function withTakeoverLock<T>(
  culm: string,
  now: () => number,
  fn: () => Promise<T>,
  options: { missingOk?: boolean } = {},
): Promise<T | undefined> {
  const path = join(culm, 'lock.takeover')
  const stale = watchLock(path, now)
  let missed = 0
  for (;;) {
    const token = randomUUID()
    let acquired = false
    try {
      await writeLock(path, now, token, 'create')
      acquired = true
    } catch (e) {
      if (code(e) !== 'EEXIST') {
        const going = code(e) === 'ENOENT' || code(e) === 'EINVAL'
        if (options.missingOk && going) return undefined
        if (going && !options.missingOk && ++missed <= 50) {
          await sleep(10)
          continue
        }
        throw e
      }
    }
    if (acquired) {
      try {
        return await fn()
      } finally {
        const cur = await readFile(path, 'utf8').catch(() => '')
        if (cur.includes(token)) await rm(path, { force: true }).catch(() => {})
      }
    }
    missed = 0
    const cur = await stale(10)
    if (cur === undefined) continue
    const gone = join(culm, `lock.${randomUUID()}`)
    try {
      await rename(path, gone)
    } catch {
      continue
    }
    const moved = await readFile(gone, 'utf8').catch(() => undefined)
    if (moved !== cur) await linkLock(gone, path, moved).catch(() => undefined)
    await rm(gone, { force: true })
  }
}

/** Makes `.culm`. A recursive mkdir that finds it (EEXIST) looks again, and a holder may remove it between the two: ENOENT then means it just went, and the lock loop opens again. */
const makeCulm = (culm: string) =>
  mkdir(culm, { recursive: true }).catch(e => {
    if (code(e) !== 'ENOENT') throw e
  })

async function acquireLock(culm: string, now: () => number): Promise<Lock> {
  const lockPath = join(culm, 'lock')
  const stale = watchLock(lockPath, now)
  await makeCulm(culm)
  const hold = (token: string): Lock => {
    // a live holder keeps its lock fresh, so only a holder that died or hung is ever taken over as stale. It only touches the
    // file's time, never replaces it: a holder that stalled and was taken over then keeps its successor's lock fresh, which is
    // harmless, and can never put its own lock in the successor's place
    let beat = Promise.resolve()
    const refresh = () =>
      utimes(lockPath, new Date(now()), new Date(now())).catch(() => {})
    const fresh = setInterval(
      () => void (beat = beat.then(refresh)),
      LOCK_STALE_MS / 3,
    )
    fresh.unref()
    const held = async () => {
      try {
        return (await readFile(lockPath, 'utf8')).includes(token)
      } catch (e) {
        if (code(e) === 'ENOENT') return false
        throw e
      }
    }
    const release = async () => {
      clearInterval(fresh)
      // a refresh under way would write the lock back after it is removed
      await beat
      const cur = await readFile(lockPath, 'utf8').catch(() => '')
      if (!cur.includes(token)) return
      await withTakeoverLock(
        culm,
        now,
        async () => {
          const latest = await readFile(lockPath, 'utf8').catch(() => '')
          if (latest.includes(token)) await rm(lockPath, { force: true })
        },
        { missingOk: true },
      )
    }
    return { held, release }
  }
  /**
   * The lock just taken, once no temporary file of an earlier holder is left: that holder may only be stopped, about to rename one,
   * and without the file it can put nothing over what is written from here on. Not the `.old` files and staging folders, which can be
   * the only copy of something. Undefined when this process was itself stopped meanwhile and lost the lock: the files are then the
   * next holder's. A file that cannot be removed refuses the lock, now and to whoever asks next.
   */
  const enter = async (token: string): Promise<Lock | undefined> => {
    const lock = hold(token)
    const tmp = join(culm, 'tmp')
    try {
      const names = await readdir(tmp).catch(e => {
        if (code(e) === 'ENOENT' || code(e) === 'ENOTDIR') return [] as string[]
        throw e
      })
      for (const n of names) {
        const path = join(tmp, n)
        if (!TEMPORARY.test(n) || n.endsWith('.old')) continue
        // not `isPlain`: a file that cannot be looked at may still be there
        const at = await lstat(path).catch(e => {
          if (code(e) === 'ENOENT') return undefined
          throw e
        })
        if (!at?.isFile()) continue
        if (!(await lock.held())) break
        await rm(path, { force: true })
      }
      if (await lock.held()) return lock
    } catch (e) {
      await lock.release().catch(() => {})
      throw e
    }
    await lock.release()
    return undefined
  }
  let missed = 0
  for (;;) {
    const token = randomUUID()
    let made = false
    try {
      await writeLock(lockPath, now, token, 'create')
      made = true
    } catch (e) {
      if (code(e) !== 'EEXIST') {
        // a holder that made `.culm` removes it on release; a waiter's open fails while it goes (ENOENT, or EINVAL on macOS).
        // Both are retried, after 10 ms, even when `.culm` is back: a third holder may have made it again in between. A run of 50
        // in a row (about half a second) is not a holder going: it is thrown
        const going = code(e) === 'ENOENT' || code(e) === 'EINVAL'
        if (going && ++missed > 50) throw e
        if (going) await sleep(10)
        if (
          !going &&
          (await access(culm).then(
            () => true,
            () => false,
          ))
        )
          throw e
        await makeCulm(culm)
        continue
      }
    }
    if (made) {
      const lock = await enter(token)
      if (lock) return lock
      continue
    }
    missed = 0
    const cur = await stale(20)
    if (cur === undefined) continue
    // Atomically replace the stale lock under the takeover gate so a fresh successor lock is never moved aside or left absent.
    const taken = await withTakeoverLock(
      culm,
      now,
      async () => {
        if ((await stale()) !== cur) return false
        try {
          await writeLock(lockPath, now, token, 'replace')
          return true
        } catch (e) {
          if (
            code(e) === 'EPERM' ||
            code(e) === 'EACCES' ||
            code(e) === 'ENOENT'
          )
            return false
          throw e
        }
      },
      { missingOk: true },
    )
    if (taken) {
      const lock = await enter(token)
      if (lock) return lock
    }
  }
}

/** Runs `fn` while holding `.culm/lock`. Removes `.culm` again if it held nothing but a lock beforehand and is empty when done. */
export async function withFolderLock<T>(
  dir: string,
  fn: () => Promise<T>,
): Promise<T> {
  const culm = join(dir, '.culm')
  await refuseLinkedHistory(dir)
  // a `.culm` holding only another holder's lock and tmp is one that holder made, not the site's
  const hadCulm = (await readdir(culm).catch(() => [] as string[])).some(
    n => n !== 'lock' && n !== 'tmp' && !n.startsWith('lock.'),
  )
  const lock = await acquireLock(culm, Date.now)
  try {
    return await fn()
  } finally {
    // only an empty tmp: every holder removes its own entries, and a holder whose lock was taken over as stale (LOCK_STALE_MS)
    // still runs this, so anything left in tmp may be the new holder's staging, the only copy of what it replaces
    if (!hadCulm) await rmdir(join(culm, 'tmp')).catch(() => {})
    // the work is done (a build's output is already swapped): a lock that cannot be removed is no longer refreshed, so the next
    // holder takes it over as stale after LOCK_STALE_MS; failing here would report finished work as failed
    await lock.release().catch(() => {})
    // only if empty: a waiting holder may already have made its lock in it
    if (!hadCulm) await rmdir(culm).catch(() => {})
  }
}

/** Atomically writes `relPath` under `dir` via `.culm/tmp` and rename, through no folder that is a link. The caller holds the folder lock, which removes a `.culm/` made for this. */
export async function writeAtomic(
  dir: string,
  relPath: string,
  body: string | Uint8Array,
): Promise<void> {
  await refuseLinkedHistory(dir)
  const linked = await linkedFolder(dir, dirname(relPath))
  if (linked)
    throw new Error(
      `${relPath} was not written: ${linked} is a symbolic link or is not a folder. Make it a real folder.`,
    )
  await putAtomic(join(dir, '.culm'), join(dir, relPath), body)
}

/**
 * The history of a folder site in `.culm/` (spec item 44), behind the `SiteStore` interface. A folder is one site, so the site name
 * is ignored. Only `commit`, and recovery of an interrupted commit when the store is opened, write to `.culm/`.
 * `options.after(step)` runs after each of commit's nine steps (a test throws from it to simulate a crash; step 6's runs after the
 * first of the file renames); `options.now` replaces the clock.
 * `commit` refuses with SOURCE_CONFLICT (and the problems) when `fileEdits` cannot make an edit, and with REVISION_CONFLICT (and
 * the problems) when the folder does not load or `.culm/` is damaged. A restore of a revision the store holds writes that revision's
 * files back as they were; any other change is planned by `fileEdits`.
 * A reader does not take the lock, so `head` can see a folder halfway through a commit. A measure, render, describe or build does not rely on it: `folderMcpOptions` hands each a snapshot, which reads the folder again and refuses (`REVISION_CONFLICT`) when its files are not the head's.
 */
/** A commit that also writes one file of the server's own, edited from its text under the lock (`undefined`: the text cannot take the edit, and nothing is written). */
type OwnCommit = Parameters<SiteStore['commit']>[1] & {
  /** The `readStamp` of the files the caller last read at `expected`, when that is a hand edit: the commit is refused (`REVISION_CONFLICT`) if the files have changed since. Absent: the files `head` named first. */
  saw?: string
  /** The caller has not read revision `expected`: refused (`REVISION_CONFLICT`) when that head is a hand edit. Absent: as before. */
  blind?: true
  own?: { path: string; edit(text: string): string | undefined }
  /** Builds the stored replay receipt text for the revision `commit` actually assigns (which may exceed `expected + 1` after an undone hand edit). */
  receiptFor?: (revision: number) => string
}
export type FileStore = SiteStore & {
  /** Why a revision the history holds cannot be read with the folder as it is now, such as a data file it needs that is gone; empty when it can, or is not held. */
  problemsAt(revision: number): Promise<Located[]>
  commit(site: string, c: OwnCommit): ReturnType<SiteStore['commit']>
}

export async function fileStore(
  dir: string,
  registry: Registry,
  options: {
    after?(step: number): void
    now?(): number
    onHead?(loaded: Loaded): Located | void
  } = {},
): Promise<FileStore> {
  const now = options.now ?? Date.now
  const hook = (n: number) => options.after?.(n)
  const culm = join(dir, '.culm')
  const journalPath = journalFile(dir)
  /** The highest revision number this instance has reported or committed; a new history always starts above it. */
  let last = -1
  /** The number, and the files, that `head` reported for a folder with no history yet, until the first commit creates it. */
  let pending: { n: number; files: Record<string, string> } | undefined
  /** Whether the files of that folder changed after a number was named for them: the number then names an edit nobody here has read, until the first commit records it. */
  let editedFresh = false
  /** The number, and the files, that `head` named for a hand edit over revision `over`, until the next commit records it. A number names one set of files only: a later save is named anew. */
  let outside:
    { n: number; files: Record<string, string>; over: number } | undefined
  /** Each number this store named for a hand edit, with its files. Another store may commit other files under one, so a head revision this store named for other files is named anew. */
  const namedFor = new Map<number, Record<string, string>>()
  /** Whether revision `n` holds `files` as far as this store named it. */
  const heldAs = (n: number, files: Record<string, string>) =>
    sameFiles(namedFor.get(n) ?? files, files)
  /** What a blind commit over a hand edit gets. */
  const unreadEdit: Refusal = {
    ok: false,
    code: 'REVISION_CONFLICT',
    problems: [
      {
        code: 'REVISION_CONFLICT',
        message:
          'The folder was changed outside this session since it was read. Nothing was written; read it (describe or find), then write from that revision.',
        path: 'baseRevision',
      },
    ],
  }
  const seen = (n: number) => (last = Math.max(last, n))
  /** The journal this store wrote last: its own, also where no key can be kept. */
  let wrote: string | undefined
  /**
   * The number of a folder with no history: when its files last changed, so two servers that read the same files name them alike.
   * The change time, not the modified time: a copy or a restore can bring an old modified time. A folder's own tells of a file removed from it.
   * shortcut: whole seconds, so two changes in one second share a number across servers, and a top folder removed whole is not seen; within one server `pending` tells both.
   */
  const fresh = async (loaded: Loaded) => {
    const times = await Promise.all(
      [
        ...new Set(
          loaded.files.flatMap(f =>
            // not the site's own folder: a build and `.culm/` change that
            dirname(f.path) === '.' ? [f.path] : [f.path, dirname(f.path)],
          ),
        ),
      ].map(p =>
        stat(join(dir, p)).then(
          s => s.ctimeMs,
          () => 0,
        ),
      ),
    )
    return Math.max(
      Math.floor(Math.min(now(), Math.max(0, ...times)) / 1000),
      last + 1,
    )
  }

  const bad = (
    file: string,
    what: string,
    advice = 'delete .culm to start a new history: every earlier revision and the copies of replaced files go with it',
  ): State => ({
    kind: 'bad',
    problem: {
      code: 'INVALID_DOCUMENT',
      message: `${file} ${what}. Nothing was changed; ${advice}.`,
      file,
    },
  })
  const exists = (p: string) =>
    access(p).then(
      () => true,
      () => false,
    )
  /** Writes through a temporary name and a rename. */
  const put = (lock: Lock, path: string, body: string) =>
    putAtomic(culm, path, body, lock)
  /** The loader skips a folder that is a symbolic link, so the store never writes or removes through one, wherever it points. A folder not there yet is made as a real one. */
  const realFolders = async (path: string) =>
    !(await linkedFolder(dir, dirname(path)))
  /** The text at `p` now, through a link too: null when nothing can be read there, undefined when it is no file. A pipe or a device is opened without waiting and never read. */
  async function textAt(p: string) {
    const f = await open(
      join(dir, p),
      constants.O_RDONLY | (constants.O_NONBLOCK ?? 0),
    ).catch(() => undefined)
    if (!f) return null
    try {
      return (await f.stat()).isFile() ? await f.readFile('utf8') : undefined
    } catch {
      return null
    } finally {
      await f.close()
    }
  }
  /** A file's text as it is now: null when it is not there, undefined when it is no file, or a shader the loader would refuse. */
  async function current(p: string) {
    if (!shaderPath(p)) return textAt(p)
    const r = await shaderInput(dir, p)
    return r && 'why' in r ? undefined : (r?.text ?? null)
  }
  /** `own`: the server's own edit of culm.json (the limits op), which recovery leaves as it is, like any culm.json.
   * `to` differs from `path` only in the spelling of the same page file. */
  async function projectFile(
    lock: Lock,
    path: string,
    body?: string,
    own = false,
    to = path,
  ) {
    if (!own && (await isCulmJson(path)))
      throw new Error('Cannot write or remove culm.json through the store.')
    if (!(await realFolders(path)))
      throw new Error(
        `Cannot write or remove ${path} through a folder that is a symbolic link.`,
      )
    if (shaderPath(path) && !(await shaderParentOk(dir)))
      throw new Error(
        'Cannot publish shader files through an unsafe effects/ folder.',
      )
    const file = join(dir, path)
    if (body === undefined) {
      await stillHeld(lock)
      await rm(file, { force: true })
    } else {
      await put(lock, file, body)
      // APFS keeps the old spelling when a temporary file replaces an entry.
      if (to !== path) {
        await stillHeld(lock)
        await rename(file, join(dir, to))
      }
    }
  }
  const recPath = (n: number) => join(culm, 'revisions', `${n}.json`)
  /** The names in a folder of `.culm/` that are of the form Culm gives there; any other file is a person's and is not touched. */
  const names = async (sub: string, form: RegExp) =>
    (await readdir(join(culm, sub)).catch(() => [] as string[])).filter(n =>
      form.test(n),
    )
  /** Deletes a file of `.culm/`: a link or a folder that has its name stays. */
  const drop = async (lock: Lock, path: string) => {
    if (!(await isPlain(path))) return
    await stillHeld(lock)
    await rm(path, { force: true })
  }
  /** Deletes what writes that stopped left in `.culm/tmp/`, and the folder when nothing else is in it. */
  const sweep = async (lock: Lock) => {
    for (const n of await names('tmp', TEMPORARY))
      await drop(lock, join(culm, 'tmp', n))
    for (const n of await names('tmp', STAGING)) {
      await stillHeld(lock)
      // `rm` removes a link itself, never what it names
      await rm(join(culm, 'tmp', n), { recursive: true, force: true })
    }
    await rmdir(join(culm, 'tmp')).catch(() => {})
  }
  const numbers = async () =>
    (await names('revisions', RECORD))
      .map(f => RECORD.exec(f)?.[1])
      .filter((n): n is string => n !== undefined)
      .map(Number)
      .sort((a, b) => a - b)

  async function readRec(
    n: number,
    records?: Records,
  ): Promise<Rec | undefined> {
    const held = records?.get(n)
    if (held) return held
    try {
      const r = JSON.parse(await plainText(recPath(n))) as Rec
      const ok =
        typeof r === 'object' &&
        r !== null &&
        (r.v === undefined || r.v === REC_VERSION) &&
        (r.by === 'culm' || r.by === 'outside') &&
        typeof r.time === 'number' &&
        typeof r.files === 'object' &&
        r.files !== null &&
        Object.entries(r.files).every(
          ([p, h]) => safe(p) && typeof h === 'string' && HEX.test(h),
        )
      if (!ok) return undefined
      records?.set(n, r)
      return r
    } catch {
      return undefined
    }
  }

  const upgrade = 'upgrade @culmjs/tools to use this history'
  /** A record that `readRec` refused may belong to a later Culm. */
  async function newer(n: number) {
    const r = await plainText(recPath(n))
      .then(t => JSON.parse(t) as Partial<Record<keyof Rec, unknown>> | null)
      .catch(() => null)
    const paths =
      typeof r?.files === 'object' && r.files !== null
        ? Object.keys(r.files)
        : []
    return (
      typeof r === 'object' &&
      r !== null &&
      paths.every(plain) &&
      ((typeof r.v === 'number' && r.v > REC_VERSION) ||
        (typeof r.by === 'string' && r.by !== 'culm' && r.by !== 'outside') ||
        !paths.every(covered))
    )
  }

  const whole = async (rec: Rec) => {
    for (const h of Object.values(rec.files))
      if ((await blobText(h).catch(() => undefined)) === undefined) return false
    return true
  }
  async function headAdvice() {
    for (const n of (await numbers()).reverse()) {
      const rec = await readRec(n)
      if (!rec) {
        // Recovery removes records above the head, so never point past a newer format.
        if (await newer(n))
          return `revision ${n} was written by a newer Culm, so ${upgrade}`
      } else if (await whole(rec))
        return `write revision ${n} into .culm/head to keep the rest of the history`
    }
    return undefined
  }

  async function refused(n: number, isHead = false): Promise<State> {
    const file = `.culm/revisions/${n}.json`
    return (await newer(n))
      ? bad(file, 'was written by a newer Culm', upgrade)
      : bad(
          file,
          'is missing or unreadable',
          isHead
            ? await headAdvice()
            : `delete ${file} to keep the rest of the history`,
        )
  }

  /** Why the stored text `h` cannot be used; its content is looked at only with `read`. */
  async function badBlob(
    h: string,
    read: boolean,
    advice: () => string | Promise<string | undefined>,
  ) {
    const file = `.culm/blobs/${h}`
    if (!(await isPlain(join(dir, file))))
      return bad(
        file,
        (await lstat(join(dir, file)).catch(() => undefined))
          ? 'is not a plain file'
          : 'is missing',
        await advice(),
      )
    if (read && (await blobText(h).catch(() => undefined)) === undefined)
      return bad(file, 'is damaged', await advice())
    return undefined
  }

  async function state(records?: Records): Promise<State> {
    const linked = await linkedHistory(dir)
    if (linked) return { kind: 'bad', problem: linked }
    let text: string
    try {
      text = await plainText(join(culm, 'head'))
    } catch (e) {
      if (code(e) !== 'ENOENT')
        return bad(
          '.culm/head',
          'cannot be read',
          (await headAdvice()) ??
            'make .culm/head readable to keep the rest of the history',
        )
      // no history, or a history that lost its head: the second is damage, never a new start
      const recs = await names('revisions', RECORD)
      const left = recs.length + (await names('blobs', HEX)).length
      if (!left) return { kind: 'fresh' }
      // An interrupted first commit (blobs, and at most the one first record, no journal) is not damage: the project files are
      // still wholly old, and recovery removes the leftovers. Anything more is a history that lost its head.
      return recs.length <= 1 && !(await exists(journalPath))
        ? { kind: 'fresh', stale: true }
        : bad('.culm/head', 'is missing', await headAdvice())
    }
    if (!/^\d+$/.test(text.trim()))
      return bad(
        '.culm/head',
        'is empty or not a revision number',
        await headAdvice(),
      )
    const revision = Number(text.trim())
    const rec = await readRec(revision, records)
    if (!rec) return refused(revision, true)
    // a journal means these texts may go back into the site's files now, so they are read as well: all are whole, or none is used
    const undoing = await exists(journalPath)
    for (const h of Object.values(rec.files)) {
      const wrong = await badBlob(h, undoing, headAdvice)
      if (wrong) return wrong
    }
    for (const n of await numbers())
      if (n < revision && !(await readRec(n, records))) return refused(n)
    return { kind: 'ok', revision, rec }
  }

  // ------------------------------------------------------------ the lock
  const takeLock = () => acquireLock(culm, now)

  // ------------------------------------------------------- revisions, writes
  const hashes = (texts: Map<string, string>) =>
    Object.fromEntries([...texts].map(([p, t]) => [p, sha(t)]))
  async function blobs(lock: Lock, texts: Map<string, string>) {
    for (const t of texts.values()) {
      const h = sha(t)
      // a file that has the name and holds another text is written again
      const held = await blobText(h).catch(() => undefined)
      if (held !== undefined) continue
      const file = join(culm, 'blobs', h)
      if ((await lstat(file).catch(() => undefined))?.isDirectory())
        throw new Error(
          `.culm/blobs/${h} is a folder, and Culm keeps a text under that name. Move it out of the site.`,
        )
      await put(lock, file, t)
    }
  }
  async function record(
    lock: Lock,
    n: number,
    texts: Map<string, string>,
    by: Rec['by'],
  ) {
    await blobs(lock, texts)
    const rec: Rec = { v: REC_VERSION, files: hashes(texts), by, time: now() }
    await put(lock, recPath(n), JSON.stringify(rec))
    await put(lock, join(culm, 'head'), `${n}\n`)
  }
  const mineOf = (loaded: Loaded) =>
    new Map(
      loaded.files.filter(f => covered(f.path)).map(f => [f.path, f.text]),
    )
  const sameFiles = (a: Record<string, string>, b: Record<string, string>) => {
    const ka = Object.keys(a)
    return ka.length === Object.keys(b).length && ka.every(k => a[k] === b[k])
  }
  /** The text whose hash is `h`; throws when the file is not a plain one or holds another text. */
  async function blobText(h: string) {
    const text = await plainText(join(culm, 'blobs', h))
    if (sha(text) !== h) throw new Error(`.culm/blobs/${h} is damaged.`)
    return text
  }
  /** The site of a record, read with the packages and data files of now; undefined when a text of it is gone. */
  async function loadedAt(rec: Rec): Promise<Loaded | undefined> {
    try {
      const files = new Map<string, string>()
      for (const [p, h] of Object.entries(rec.files))
        files.set(p, await blobText(h))
      return await loadFiles(files, registry)
    } catch {
      return undefined
    }
  }

  async function docAt(revision: number, rec: Rec | undefined) {
    // another process committed other files under a number this store named: not the document its reader chose
    if (!rec || !heldAs(revision, rec.files)) return undefined
    const loaded = await loadedAt(rec)
    return loaded?.problems.length ? undefined : loaded?.doc
  }

  async function prune(lock: Lock, head: number, records: Records) {
    const all = (await numbers()).filter(n => n <= head)
    // nothing is deleted while a record cannot be read: its blobs are unknown
    for (const n of all) if (!(await readRec(n, records))) return
    for (const n of all.slice(0, Math.max(0, all.length - KEPT_REVISIONS)))
      await drop(lock, recPath(n))
    const keep = new Set<string>()
    for (const n of all.slice(-KEPT_REVISIONS))
      for (const h of Object.values(records.get(n)!.files)) keep.add(h)
    for (const h of await names('blobs', HEX))
      if (!keep.has(h)) await drop(lock, join(culm, 'blobs', h))
  }

  // ---------------------------------------------------------------- recovery
  /**
   * On open, and when `head` or `commit` finds a journal: records numbered above `head` are deleted, and the files a journal names are put back from the head revision's blobs.
   * This is the one place besides `commit` that writes to `.culm/`. A corrupt `.culm/` is left as it is. Returns what `undo` leaves to a person.
   */
  const clear = async (lock: Lock) => {
    for (const [d, form] of [
      ['revisions', RECORD],
      ['blobs', HEX],
    ] as const) {
      for (const n of await names(d, form)) await drop(lock, join(culm, d, n))
      await rmdir(join(culm, d)).catch(() => {})
    }
    await sweep(lock)
  }
  /** Runs `fn` under the lock, and from its start again when another writer took the lock over meanwhile. */
  async function underLock<T>(fn: (lock: Lock) => Promise<T>): Promise<T> {
    for (;;) {
      const lock = await takeLock()
      try {
        return await fn(lock)
      } catch (e) {
        if (await lock.held()) throw e
      } finally {
        await lock.release()
      }
    }
  }
  async function recover(): Promise<Located | undefined> {
    const st = await state()
    if (st.kind === 'fresh' && st.stale) {
      return underLock(async lock => {
        if ((await state()).kind === 'fresh') await clear(lock)
        return undefined
      })
    }
    if (st.kind !== 'ok') return
    const pending = async () =>
      (await exists(journalPath)) ||
      (await numbers()).some(n => n > st.revision)
    if (!(await pending())) return
    return underLock(lock => undo(lock))
  }
  /** Whether `p` lands on the project's culm.json: through a folder link, or in a spelling this disk folds (case, and the long s). */
  async function isCulmJson(p: string) {
    const fold = (s: string) => s.toUpperCase().toLowerCase()
    const parent = await realpath(dirname(join(dir, p))).catch(() => '')
    return (
      fold(basename(p)) === 'culm.json' &&
      fold(parent) === fold(await realpath(dir))
    )
  }
  /**
   * Rolls back a half-written commit. The caller holds the lock. `only`: the paths a commit refused during its renames had renamed already.
   * A journal this account did not sign writes nothing: when it would change a file it stays, and the problem returned names the files.
   * So does one of ours that names what is no file now.
   */
  async function undo(
    lock: Lock,
    records?: Records,
    only?: Set<string>,
  ): Promise<Located | undefined> {
    const now2 = await state(records)
    if (now2.kind !== 'ok') return
    for (const n of await numbers())
      if (n > now2.revision) await drop(lock, recPath(n))
    if (await exists(journalPath)) {
      let raw: unknown
      let own: boolean
      try {
        const text = await plainText(journalPath)
        raw = JSON.parse(text)
        own = text === wrote
      } catch {
        return // a journal that does not parse is not guessed at
      }
      if (!isObj(raw) || !Array.isArray(raw.paths)) return
      const { paths, sums, back, mac } = raw
      own ||=
        typeof mac === 'string' &&
        mac === (await journalMac(dir, { paths, sums, back }))
      const left: string[] = []
      if (
        paths.some(p => typeof p === 'string' && shaderPath(p)) &&
        !(await shaderParentOk(dir))
      )
        throw new Error(
          'Cannot recover shader files through an unsafe effects/ folder.',
        )
      for (const p of paths) {
        if (typeof p !== 'string' || !safe(p) || (only && !only.has(p)))
          continue
        const h = now2.rec.files[p]
        const cfg = await isCulmJson(p)
        // culm.json is the person's (it says which plugins run): recovery never removes it, and a journal with no sums never puts it back
        if (cfg && (p !== 'culm.json' || !h)) continue
        const held = await textAt(p)
        if (held === undefined) {
          if (await realFolders(p)) left.push(p)
          continue
        }
        // a file is put back only while it holds what the commit wrote (sums: its hash, or null for a removal), so a save since is kept
        if (
          typeof sums === 'object' && sums !== null
            ? (sums as Record<string, unknown>)[p] !==
              (held === null ? null : sha(held))
            : cfg
        )
          continue
        if (!(await realFolders(p))) continue
        // the signature covers what each file held: a history changed since names another text, and one whose head moved on has nothing to put back
        if (own && (h ?? null) !== (back as Journal['back'])[p]) continue
        const text = h ? await blobText(h) : undefined
        // .culm/ may come with the folder, from somebody else: it never says which plug-ins run, who is trusted or what an agent may do
        if (cfg) {
          const now = personsPart((await current(p)) ?? '')
          if (!now || !isDeepStrictEqual(now, personsPart(text!))) continue
        }
        if (own) {
          // The journal names the page as it was before the restore.
          const from = text === undefined ? p : await pageSpelling(p)
          await projectFile(lock, from, text, cfg, p)
        } else if ((await current(p)) !== (text ?? null)) left.push(p)
      }
      if (left.length) {
        // the names are the folder's own text
        const names = left.slice(0, 5).map(p => JSON.stringify(p.slice(0, 200)))
        const more = left.length > 5 ? ` and ${left.length - 5} more` : ''
        return {
          code: 'INVALID_DOCUMENT',
          file: '.culm/journal.json',
          message: `${
            own
              ? `.culm/journal.json is of a write that stopped halfway, and not all of it could be undone: no plain file is at ${names.join(', ')}${more}.`
              : `.culm/journal.json says that a write stopped halfway, and nothing shows that Culm wrote it for this account: it may have come with the folder, be of an older Culm, or be written where ~/.cache/culm cannot be. Nothing was changed. It would change ${names.join(', ')}${more}.`
          } Check that these files are as you want them, then delete .culm/journal.json. If the write was yours, a restore of revision ${now2.revision} after that brings back what was there before it.`,
        }
      }
      // a reader that began before this write and ends after it must see that files changed meanwhile (`commitMark`)
      const head = join(culm, 'head')
      await put(lock, head, await plainText(head))
      await stillHeld(lock)
      await rm(journalPath, { force: true })
    }
    await sweep(lock)
  }

  /**
   * A restore (the request is core's `{ baseRevision, restore }`) whose document is exactly the one stored at `to`: the files of
   * `to` written back as they were, comments and layout included. Anything else returns undefined, and `fileEdits` plans it.
   */
  async function restoreEdits(
    c: { doc: unknown; request: string },
    head: number,
    mine: Map<string, string>,
    records: Records,
  ) {
    let to: unknown
    try {
      const r = JSON.parse(c.request) as Record<string, unknown>
      if (Object.keys(r).sort().join() !== 'baseRevision,restore') return
      to = r.restore
    } catch {
      return
    }
    if (
      typeof to !== 'number' ||
      !Number.isSafeInteger(to) ||
      to < 0 ||
      to > head
    )
      return
    const rec = await readRec(to, records)
    const old = await docAt(to, rec)
    if (!rec || !old || !isDeepStrictEqual(old, c.doc)) return
    const write: Record<string, string> = {}
    const remove: string[] = []
    for (const [p, h] of Object.entries(rec.files)) {
      // culm.json is the person's: a revision remembers it, a restore never puts it back (it may say who is trusted)
      if (p === 'culm.json') continue
      const t = await blobText(h)
      if (mine.get(p) !== t) write[p] = t
    }
    for (const p of mine.keys())
      if (!Object.hasOwn(rec.files, p) && p !== 'culm.json') remove.push(p)
    return { write, remove, notes: [], problems: [] }
  }

  /** The spelling of this page on disk, where the file system folds case. */
  async function pageSpelling(p: string) {
    if (!p.startsWith('pages/')) return p
    const path = join(dir, p)
    // A link to the page is a separate entry, even with the same realpath.
    if (!(await isPlain(path))) return p
    const actual = await realpath(path)
    const from = `${dirname(p)}/${basename(actual)}`
    return from.toLowerCase() === p.toLowerCase() ? from : p
  }

  /** A restore can write About.json and remove about.json. Where both names
   * address one entry, check and journal it once under its current name, then
   * publish the replacement under the stored name. Keep the logical edits intact. */
  async function pageRenames(
    writes: Record<string, string>,
    remove: Set<string>,
    mine: ReadonlyMap<string, string>,
  ) {
    const renameTo = new Map<string, string>()
    for (const p of Object.keys(writes)) {
      if (!remove.size) break
      if (mine.has(p)) continue
      const from = await pageSpelling(p).catch(() => p)
      if (from === p || !remove.has(from)) continue
      remove.delete(from)
      renameTo.set(from, p)
      writes[from] = writes[p]
      delete writes[p]
    }
    return renameTo
  }

  /** What the history holds for the commit's key, up to revision `upTo`: the first receipt for the same request, or a key conflict for another. */
  async function storedKey(c: OwnCommit, upTo: number, records: Records) {
    for (const n of (await numbers()).filter(n => n <= upTo)) {
      const rec = await readRec(n, records)
      if (rec?.key !== c.key || !rec.result) continue
      return rec.request === c.request &&
        !(
          c.receipt &&
          rec.receipt &&
          c.receipt.identity !== rec.receipt.identity
        )
        ? {
            ok: true as const,
            revision: n,
            result: structuredClone(rec.result),
          }
        : ({ ok: false, code: 'KEY_CONFLICT' } satisfies Refusal)
    }
    return undefined
  }

  // ------------------------------------------------------------------- store
  const store: FileStore = {
    async head() {
      if (await exists(journalPath)) {
        const stuck = await recover() // another process's half-written commit
        if (stuck) return { problems: [stuck] }
      }
      const st = await state()
      if (st.kind === 'bad') return { problems: [st.problem] }
      const loaded = await loadFolder(dir, registry)
      const issue = options.onHead?.(loaded)
      if (!loaded.doc || loaded.problems.length)
        return { problems: loaded.problems }
      if (issue) return { problems: [issue] }
      const readSet = registry.gpu?.enabled
        ? { readStamp: stamp(loaded.files) }
        : {}
      if (st.kind === 'ok') {
        pending = undefined
        const files = hashes(mineOf(loaded))
        // kept while a record can hold the number: `get` checks them too
        const oldest = Math.min(st.revision, ...(await numbers()))
        for (const n of namedFor.keys()) if (n < oldest) namedFor.delete(n)
        if (sameFiles(files, st.rec.files) && heldAs(st.revision, files)) {
          outside = undefined
          seen(st.revision)
          return { revision: st.revision, doc: loaded.doc, ...readSet }
        }
        // a hand edit: named by a number above the head, which the next commit records; nothing is written here
        if (outside?.over !== st.revision || !sameFiles(files, outside.files))
          outside = {
            n: Math.max(st.revision, last) + 1,
            files,
            over: st.revision,
          }
        namedFor.set(outside.n, files)
        seen(outside.n)
        // stamped even without the GPU: a commit that failed on a later save records it under this number, and a second reader of this edit must not pass
        return {
          revision: outside.n,
          doc: loaded.doc,
          readStamp: stamp(loaded.files),
        }
      }
      // a file changed since this number was named (culm.json by the limits op, or a hand edit): name the next one, as commit expects
      const files = hashes(mineOf(loaded))
      if (!pending || !sameFiles(files, pending.files)) {
        if (pending) editedFresh = true
        pending = { n: await fresh(loaded), files }
      }
      namedFor.set(pending.n, files)
      seen(pending.n)
      return { revision: pending.n, doc: loaded.doc, ...readSet }
    },

    async get(_site, revision) {
      if (!Number.isSafeInteger(revision) || revision < 0) return undefined
      const st = await state()
      if (st.kind === 'bad') return undefined
      if (st.kind === 'fresh') {
        if (revision !== pending?.n) return undefined
        const h = await store.head('')
        return 'doc' in h && h.revision === revision ? h.doc : undefined
      }
      if (revision === outside?.n && outside.over === st.revision) {
        // the files may have changed again, or gone back, since head named this number
        const h = await store.head('')
        return 'doc' in h && h.revision === revision ? h.doc : undefined
      }
      if (revision > st.revision) return undefined
      return docAt(revision, await readRec(revision))
    },

    async problemsAt(revision) {
      const rec = await readRec(revision)
      return (rec && (await loadedAt(rec))?.problems) ?? []
    },

    async damaged(_site, revision) {
      const rec = await readRec(revision)
      for (const h of Object.values(rec?.files ?? {})) {
        // only what uses this text is lost, so never the advice to delete the history
        const wrong = await badBlob(
          h,
          true,
          () =>
            `revision ${revision} cannot be read, and the revisions that do not use this file are not affected`,
        )
        if (wrong?.kind === 'bad') return wrong.problem
      }
      return undefined
    },

    async limitsAt(_site, revision) {
      if (!Number.isSafeInteger(revision) || revision < 0) return undefined
      const st = await state()
      if (st.kind === 'bad') return undefined
      /** The limits of this culm.json text, as `loadPlugins` reads them. */
      const of = (text: string): Limits | undefined => {
        const f = parseFile(text)
        return f.errors.length === 0 && isObj(f.value)
          ? readLimits(f.value.limits)
          : undefined
      }
      const named =
        st.kind === 'fresh'
          ? revision === pending?.n
          : revision === outside?.n && outside.over === st.revision
      if (named) {
        // a number head named for what is on disk: culm.json is that revision's only while it is the file head named
        const want = namedFor.get(revision)?.['culm.json']
        const disk = await readFile(join(dir, 'culm.json'), 'utf8').catch(
          () => undefined,
        )
        if (want === undefined) return disk === undefined ? {} : undefined
        return disk !== undefined && sha(disk) === want ? of(disk) : undefined
      }
      if (st.kind === 'fresh' || revision > st.revision) return undefined
      const rec = await readRec(revision)
      // another process committed other files under a number this store named: not the revision its reader chose
      if (!rec || !heldAs(revision, rec.files)) return undefined
      const h = rec.files['culm.json']
      if (h === undefined) return {}
      try {
        return of(await blobText(h))
      } catch {
        return undefined
      }
    },

    async replay(_site, key) {
      const st = await state()
      if (st.kind !== 'ok') return undefined
      for (const n of (await numbers()).filter(n => n <= st.revision)) {
        const rec = await readRec(n)
        if (rec?.key === key && rec.request !== undefined && rec.result)
          return {
            request: rec.request,
            result: rec.result,
            ...(rec.receipt ? { receipt: rec.receipt } : {}),
          }
      }
      return undefined
    },

    async commit(_site, c: OwnCommit) {
      const linked = await linkedHistory(dir)
      if (linked)
        return { ok: false, code: 'REVISION_CONFLICT', problems: [linked] }
      const lock = await takeLock()
      /** The answer once the head is written: from then on the write is saved, whatever happens to this process. */
      let saved: { ok: true; revision: number; result: ApplyResult } | undefined
      hook(1)
      /** Step 9's hook for a commit that ends early, then the lock is released. */
      const end = <T>(r: T): T => (hook(9), r)
      try {
        // Only this holder can add revisions. Readers outside the lock always read from disk.
        const records: Records = new Map()
        const stuck = (await exists(journalPath)) && (await undo(lock, records))
        if (stuck)
          return end<Refusal>({
            ok: false,
            code: 'REVISION_CONFLICT',
            problems: [stuck],
          })
        const st = await state(records)
        if (st.kind === 'bad')
          return end<Refusal>({
            ok: false,
            code: 'REVISION_CONFLICT',
            problems: [st.problem],
          })
        // 2. load the folder; a hand edit becomes an outside revision
        const loaded = await loadFolder(dir, registry)
        // Compare with the specific head used for this projection, not a shared
        // "last read": another reader can observe a hand save at the same revision.
        if (
          c.readStamp !== undefined &&
          (st.kind === 'fresh' || st.revision === c.expected) &&
          c.readStamp !== stamp(loaded.files)
        )
          return end<Refusal>({ ok: false, code: 'SOURCE_CONFLICT' })
        if (!loaded.doc || loaded.problems.length)
          return end<Refusal>({
            ok: false,
            code: 'REVISION_CONFLICT',
            problems: loaded.problems,
          })
        const mine = mineOf(loaded)
        let head: number
        if (st.kind === 'fresh') {
          if (st.stale) await clear(lock)
          const f = hashes(mine)
          // the files changed since `head` reported this number: the same rule as for a later revision
          if (pending && !sameFiles(f, pending.files)) {
            pending = undefined
            editedFresh = true
            return end<Refusal>({ ok: false, code: 'REVISION_CONFLICT' })
          }
          // a caller that never read this edit must not write over it, as for a folder with history
          if (c.blind && editedFresh) return end<Refusal>(unreadEdit)
          head = pending?.n ?? (await fresh(loaded))
          // before the folder is recorded: a refused write must not turn an edit nobody here read into a revision of ours
          if (c.expected !== head)
            return end<Refusal>({ ok: false, code: 'REVISION_CONFLICT' })
          await record(lock, head, mine, 'culm')
          pending = undefined
          editedFresh = false
        } else {
          head = st.revision
          // a retry of a write that already committed gets its receipt, as the replay gives it, whatever the folder has become since
          const stored = await storedKey(c, st.revision, records)
          if (stored) return end(stored)
          const f = hashes(mine)
          let named: typeof outside
          const edited = !sameFiles(f, st.rec.files) || !heldAs(st.revision, f)
          const hand = edited || st.rec.by === 'outside'
          // a caller that never read this edit must not write over it, even when a later try names the edit again
          if (c.blind && hand) return end<Refusal>(unreadEdit)
          if (edited) {
            named = outside?.over === st.revision ? outside : undefined
            outside = undefined
            head =
              named && sameFiles(f, named.files)
                ? named.n
                : Math.max(st.revision, last) + 1
            await record(lock, head, mine, 'outside')
          }
          // the files changed since the caller read them (`saw`; also on a retry, once the edit is recorded), or again after `head` named the edit: the caller read an older document
          if (
            c.saw !== undefined
              ? c.saw !== stamp(loaded.files)
              : named && head !== named.n
          )
            return end<Refusal>({
              ok: false,
              code: 'REVISION_CONFLICT',
              problems: [
                {
                  code: 'REVISION_CONFLICT',
                  message:
                    'The folder changed again after it was read; read it again.',
                  path: 'baseRevision',
                },
              ],
            })
          outside = undefined
        }
        seen(head)
        hook(2)
        // 3. the key, then the revision
        const stored = await storedKey(c, head, records)
        if (stored) return end(stored)
        if (c.expected !== head)
          return end<Refusal>({ ok: false, code: 'REVISION_CONFLICT' })
        hook(3)
        // 4. the edits, and the files as they are now
        const restored = await restoreEdits(c, head, mine, records)
        const edits = restored ?? fileEdits(loaded.doc, c.doc, loaded, registry)
        if (edits.problems.length)
          return end<Refusal>({
            ok: false,
            code: 'SOURCE_CONFLICT',
            problems: edits.problems,
          })
        const writes = { ...edits.write }
        const remove = new Set(edits.remove)
        const renameTo = restored && (await pageRenames(writes, remove, mine))
        const was = new Map(loaded.files.map(f => [f.path, f.text]))
        // a file the server writes itself (culm.json by the limits op): edited from its text as loaded here, under the lock, and checked like any other write below
        const own = c.own && c.own.edit(was.get(c.own.path) ?? '')
        if (c.own) {
          if (own === undefined)
            return end<Refusal>({ ok: false, code: 'SOURCE_CONFLICT' })
          writes[c.own.path] = own
        }
        if (registry.gpu?.enabled) {
          const scan = await readFolder(dir)
          if (
            scan.unreadable ||
            scan.refused.size ||
            !sameFiles(hashes(scan.files), hashes(was))
          )
            return end<Refusal>({ ok: false, code: 'SOURCE_CONFLICT' })
        }
        /** Each shader path that is a link as this check reads it, with its text: the renames below may let only such a link read a renamed file's new text. */
        const linkAt = new Map<string, string>()
        for (const p of [...Object.keys(writes), ...remove]) {
          let now1
          if (shaderPath(p)) {
            const l = await readlink(join(dir, p)).catch(() => undefined)
            if (l !== undefined) linkAt.set(p, l)
            const r = await shaderInput(dir, p)
            if (r && 'why' in r)
              return end<Refusal>({ ok: false, code: 'SOURCE_CONFLICT' })
            now1 = r?.text ?? null
            // A hand save can unlist a shader pair without deleting its files.
            // Adopt exact target bytes on restore only. Never journal an adopted
            // path: rollback to the unreferenced head must leave it on disk.
            if (restored && !was.has(p) && now1 === writes[p]) {
              delete writes[p]
              continue
            }
          } else now1 = await current(p)
          if (now1 !== (was.get(p) ?? null))
            return end<Refusal>({ ok: false, code: 'SOURCE_CONFLICT' })
        }
        const paths = [...Object.keys(writes), ...remove]
        for (const p of paths)
          if (!(await realFolders(p)))
            return end<Refusal>({
              ok: false,
              code: 'SOURCE_CONFLICT',
              problems: [
                {
                  code: 'SOURCE_CONFLICT',
                  message: `${p} is under a folder that is a symbolic link, and nothing is written through one. Make it a real folder.`,
                  file: p,
                },
              ],
            })
        const next = new Map(mine)
        for (const [p, t] of Object.entries(edits.write)) next.set(p, t)
        if (c.own) next.set(c.own.path, own!)
        for (const p of edits.remove) next.delete(p)
        if (restored && !(await restoreLinksSafe(dir, next.keys(), paths, was)))
          return end<Refusal>({ ok: false, code: 'SOURCE_CONFLICT' })
        const verifyMap = new Map(next)
        for (const f of loaded.files)
          if (!covered(f.path)) verifyMap.set(f.path, f.text)
        const verified = await loadFiles(verifyMap, registry)
        // the files are JSON, so compare the plan as JSON too (-0 and undefined-valued keys do not survive a write)
        const planned = JSON.parse(JSON.stringify(c.doc)) as SiteDocument
        if (
          !verified.doc ||
          verified.problems.length ||
          !sameDoc(
            verified.doc,
            planned,
            !isDeepStrictEqual(loaded.doc.look, planned.look),
            verified.map.pageFile,
          )
        )
          return end<Refusal>({
            ok: false,
            code: 'SOURCE_CONFLICT',
            problems: verified.problems.length
              ? verified.problems
              : [
                  {
                    code: 'SOURCE_CONFLICT',
                    message:
                      'The files that were written do not load to the planned document.',
                  },
                ],
          })
        hook(4)
        // above every number this store named too: one it named for a save since undone never comes to mean other files
        const revision = Math.max(head, last) + 1
        const result: ApplyResult = c.result.ok
          ? {
              ...c.result,
              revision,
              notes: [...c.result.notes, ...edits.notes],
            }
          : c.result
        try {
          // 5. the journal
          const steps: [string, string | undefined][] = [
            ...Object.entries(writes),
            ...Array.from(remove, p => [p, undefined] as [string, undefined]),
          ]
          const sums = Object.fromEntries(
            steps.map(([p, t]) => [p, t === undefined ? null : sha(t)]),
          )
          const before = hashes(mine)
          const back = Object.fromEntries(
            paths.map(p => [p, before[p] ?? null]),
          )
          wrote = await journalText(dir, { paths, sums, back })
          await put(lock, journalPath, wrote)
          hook(5)
          // 6. blobs, then each file through a temporary name and a rename
          await blobs(lock, next)
          let hooked = false
          /** What culm.json holds now: as loaded, or this commit's own edit once it is renamed. */
          let cfg = was.get('culm.json') ?? null
          const done = new Set<string>()
          const at = (p: string) =>
            realpath(join(dir, p)).catch(() => undefined)
          /** Where each shader path ended when this loop began, and which of them were the same links when the files were checked: only
           * such a link that ended where a file this commit renamed did, and still ends at it, may read that file's new text; a link
           * made or changed since is a person's save. */
          const start = new Map<string, string | undefined>()
          const links = new Set<string>()
          for (const [p] of steps)
            if (shaderPath(p)) {
              start.set(p, await at(p))
              const l = linkAt.get(p)
              if (
                l !== undefined &&
                (await readlink(join(dir, p)).catch(() => undefined)) === l
              )
                links.add(p)
            }
          const expected = async (p: string) => {
            // still the same link: one pointed elsewhere since is a person's save
            const same =
              links.has(p) &&
              (await readlink(join(dir, p)).catch(() => undefined)) ===
                linkAt.get(p)
            const now0 = same && start.get(p) ? await at(p) : undefined
            if (now0)
              for (const d of done)
                if (
                  writes[d] !== undefined &&
                  start.get(d) === start.get(p) &&
                  (await at(d)) === now0
                )
                  return writes[d]
            return was.get(p) ?? null
          }
          for (const [p, t] of steps) {
            // A save since the load, of this file or of culm.json (which may withdraw a consent the change rests on), refuses the
            // commit: what it renamed already is put back, the save is kept. shortcut: a save between this read and the rename is
            // still lost, since a rename cannot compare and swap; an editor that saves through a lock Culm can take would close it.
            if (
              (await current(p)) !== (await expected(p)) ||
              (await current('culm.json')) !== cfg
            ) {
              await undo(lock, records, done)
              return end<Refusal>({ ok: false, code: 'SOURCE_CONFLICT' })
            }
            await projectFile(lock, p, t, p === c.own?.path, renameTo?.get(p))
            done.add(p)
            if (p === 'culm.json') cfg = t ?? null
            if (!hooked) {
              hooked = true
              hook(6)
            }
          }
          if (!hooked) hook(6)
          // 7. the revision record
          const receipt =
            c.receipt && c.receiptFor
              ? { ...c.receipt, text: c.receiptFor(revision) }
              : c.receipt
          const rec: Rec = {
            v: REC_VERSION,
            files: hashes(next),
            by: 'culm',
            key: c.key,
            request: c.request,
            ...(receipt ? { receipt } : {}),
            result,
            time: now(),
          }
          await put(lock, recPath(revision), JSON.stringify(rec))
          hook(7)
          // 8. head: the commit
          await put(lock, join(culm, 'head'), `${revision}\n`)
          saved = { ok: true, revision, result }
          seen(revision)
          hook(8)
        } catch (e) {
          // Roll back now, under the lock, so this store serves the last good site. The original error wins if undo also fails.
          await undo(lock, records).catch(() => {})
          throw e
        }
        // 9. journal, pruning, lock
        await stillHeld(lock)
        await rm(journalPath, { force: true })
        keepFolder(dir, registry, verifyMap, verified)
        await prune(lock, revision, records)
        await sweep(lock)
        return end(saved)
      } catch (e) {
        if (await lock.held()) throw e
        // Another writer took the lock over while this one was stopped. If that one did not undo what this one left (a build does
        // not, and nobody else can where no key is kept), it is undone now, under a lock taken anew.
        await lock.release()
        if (saved) {
          await recover().catch(() => {})
          return end(saved)
        }
        const stuck = await recover()
        return end<Refusal>({
          ok: false,
          code: 'REVISION_CONFLICT',
          problems: [
            stuck ?? {
              code: 'REVISION_CONFLICT',
              message:
                'This write was stopped for so long that another one took its place. Nothing was saved; read the site again and send the change from its revision.',
              path: 'baseRevision',
            },
          ],
        })
      } finally {
        await lock.release()
      }
    },
  }
  await recover()
  return store
}
