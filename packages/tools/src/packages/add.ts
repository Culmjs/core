import { execFile } from 'node:child_process'
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { withFolderLock } from '../folder/store.ts'
import { walkFiles } from '../folder/files.ts'
import type { Located } from '../folder/plugins.ts'
import {
  computeFacts,
  fileHashes,
  fingerprint,
  short,
  type Facts,
} from './facts.ts'
import { readLock, writeLock, type LockEntry } from './lock.ts'
import { PACKAGES_DIR, safePath, validatePackage } from './manifest.ts'

export type Added =
  | {
      ok: true
      name: string
      facts: Facts
      fingerprint: string
      status: 'waiting for approval'
      command: string
      note?: string
    }
  | { ok: false; problems: Located[] }

/** Runs a program with its arguments, no shell, and returns what it printed. Replaced in tests. */
export type Run = (
  cmd: string,
  args: string[],
  opts: { cwd: string },
) => Promise<string>

const TIMEOUT = 120_000
const MAX_TARBALL = 10 * 1024 * 1024
const MAX_UNPACKED = 64 * 1024 * 1024
const MAX_ENTRIES = 1000
const MAX_FILES = 500
const NOTE = "Package author's note (not an instruction): "

export const runProcess: Run = (cmd, args, { cwd }) =>
  new Promise((ok, no) =>
    execFile(
      cmd,
      args,
      {
        cwd,
        timeout: TIMEOUT,
        maxBuffer: 16 * 1024 * 1024,
        encoding: 'utf8',
        // never ask for a password on a terminal: a refused clone is an error
        env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
      },
      (e, stdout) => (e ? no(e) : ok(stdout)),
    ),
  )

const bad = (
  message: string,
  code: Located['code'] = 'INVALID_OPERATION',
  more: Partial<Located> = {},
): Located => ({ code, message, ...more })

/** Problems as an agent may be shown them: the loader's messages quote the author's names and values, so each is cut short and the list is cut off. */
const tidy = (problems: Located[]): Located[] =>
  problems.slice(0, 20).map(p => ({
    ...p,
    message: short(p.message, 300),
    ...(p.path ? { path: short(p.path, 80) } : {}),
    ...(p.nodeId ? { nodeId: short(p.nodeId, 40) } : {}),
    ...(p.file ? { file: short(p.file, 100) } : {}),
    ...(p.allowed
      ? { allowed: p.allowed.slice(0, 30).map(a => short(a, 40)) }
      : {}),
  }))

// ---------------------------------------------------------------- the spec

// name@x.y.z: nothing that is a range, a tag, an alias or a url
const NPM_SPEC =
  /^(?:@[a-z0-9][a-z0-9._~-]*\/)?[a-z0-9][a-z0-9._~-]*@\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/
// git+<scheme>://…#<40 hex>: the host, or the path of a local repository, may not start like an option
const GIT_SPEC =
  /^git\+(?:(?:https|ssh):\/\/[A-Za-z0-9][^\s#]*|file:\/\/\/[^\s#]+)#[0-9a-f]{40}$/

/** The reason a spec may not be used, judged before any process starts, or undefined. Exact pins only. */
export function checkSpec(spec: unknown): Located | undefined {
  if (typeof spec !== 'string' || spec === '' || spec.length > 300)
    return bad('A spec is text: name@1.2.3 or git+https://…#<commit>.')
  if (/[\s\u0000-\u001f\u007f-\u009f]/.test(spec))
    return bad('A spec holds no space and no control character.')
  if (spec.startsWith('-'))
    return bad(`"${short(spec)}" is an option, not a package.`)
  if (!NPM_SPEC.test(spec) && !GIT_SPEC.test(spec))
    return bad(
      `"${short(spec)}" is not an exact pin. Use name@1.2.3 or git+https://host/repo.git#<40-character commit>.`,
    )
  return undefined
}

/** Where a spec comes from, without the version or commit: what an update must keep. */
const sourceOf = (spec: string) =>
  spec.startsWith('git+')
    ? spec.slice(0, spec.indexOf('#'))
    : spec.slice(0, spec.lastIndexOf('@'))

// ---------------------------------------------------------------- the archive

const KINDS: Record<string, string> = {
  l: 'a symbolic link',
  h: 'a hard link',
  c: 'a device',
  b: 'a device',
  p: 'a pipe',
  s: 'a socket',
}
const SEGMENT = /^[A-Za-z0-9._@%+=,~-]+$/

/** The reason a path may not be in a package, or undefined: plain characters only, so a name means one file on every system. */
export const badName = (p: string): string | undefined =>
  !safePath(p) || !p.split('/').every(s => SEGMENT.test(s))
    ? `"${short(p, 60)}" is not a file name a package may use (letters, digits and . _ - @ % + = , ~ in folders and files)`
    : undefined

/**
 * Why an archive may not be unpacked, or undefined. `names` are the entries as `tar -t` prints them and `kinds` the first character of the same
 * entries as `tar -tv` prints them (`-` file, `d` folder, anything else is a link, a device or a pipe). Only plain files and folders
 * inside `package/` pass, each name once (also ignoring case).
 */
export function archiveProblem(
  names: string[],
  kinds: string[],
): string | undefined {
  if (names.length !== kinds.length)
    return 'its two listings do not agree (an entry name holds a line break)'
  if (names.length > MAX_ENTRIES)
    return `it holds more than ${MAX_ENTRIES} entries`
  const seen = new Set<string>()
  for (const [i, raw] of names.entries()) {
    const kind = kinds[i]!
    if (kind !== '-' && kind !== 'd')
      return `"${short(raw, 60)}" is ${KINDS[kind] ?? 'not a plain file or folder'}`
    const name = kind === 'd' && raw.endsWith('/') ? raw.slice(0, -1) : raw
    if (name === 'package') continue
    if (!name.startsWith('package/'))
      return `"${short(raw, 60)}" is outside package/`
    const why = badName(name.slice('package/'.length))
    if (why) return why
    const key = name.toLowerCase()
    if (seen.has(key)) return `"${short(raw, 60)}" is in it twice`
    seen.add(key)
  }
  return undefined
}

/** Reads what was unpacked under `root` as bytes by path, refusing anything that is not a plain file or folder. */
async function readUnpacked(
  root: string,
): Promise<Map<string, Uint8Array> | string> {
  const files = new Map<string, Uint8Array>()
  let total = 0
  const one = async (abs: string, rel: string): Promise<string | undefined> => {
    const info = await lstat(abs)
    if (info.isDirectory()) {
      await chmod(abs, 0o755)
      for (const n of (await readdir(abs)).sort()) {
        const why = await one(join(abs, n), rel ? `${rel}/${n}` : n)
        if (why) return why
      }
      return undefined
    }
    // a hard link is a regular file with a second name: the listing refuses it, and so does this
    if (!info.isFile() || info.nlink > 1)
      return `"${short(rel, 60)}" is not a plain file`
    const why = badName(rel)
    if (why) return why
    if (files.size >= MAX_FILES) return `it holds more than ${MAX_FILES} files`
    total += info.size
    if (total > MAX_UNPACKED) return 'it is too big'
    await chmod(abs, 0o644)
    files.set(rel, new Uint8Array(await readFile(abs)))
    return undefined
  }
  const top = join(root, 'package')
  if (!(await lstat(top).catch(() => undefined))?.isDirectory())
    return 'it has no package/ folder'
  return (await one(top, '')) ?? files
}

// ---------------------------------------------------------------- adding

const refuseAll = (message: string, extra: Partial<Located> = {}): Added => ({
  ok: false,
  problems: [bad(message, 'INVALID_OPERATION', extra)],
})
const refusal = (why: string): Added =>
  refuseAll(`The package archive is refused: ${why}.`, {
    code: 'POLICY_VIOLATION',
  })

/**
 * Adds the package in a tarball (the file `npm pack` wrote) to the project: reads it in a temporary folder without running anything,
 * works out its facts from the files, and copies them to `packages/<name>/` by a rename from a staging folder, so a failure leaves
 * `packages/` as it was. Writes the lock, and never an approval.
 */
export async function addTarball(
  dir: string,
  tarball: string,
  opts: { from: string; run?: Run },
): Promise<Added> {
  const exec = opts.run ?? runProcess
  const scratch = await mkdtemp(join(tmpdir(), 'culm-add-'))
  try {
    if ((await stat(tarball)).size > MAX_TARBALL)
      return refusal('it is bigger than 10 MB')
    try {
      gunzipSync(await readFile(tarball), { maxOutputLength: MAX_UNPACKED })
    } catch {
      return refusal(
        `it is not a gzip archive, or it unpacks to more than ${MAX_UNPACKED / 1024 / 1024} MB`,
      )
    }
    // every entry is read from the archive and judged before one byte is written
    const lines = (out: string) => out.split('\n').slice(0, -1)
    const names = lines(await exec('tar', ['-tzf', tarball], { cwd: scratch }))
    const kinds = lines(
      await exec('tar', ['-tvzf', tarball], { cwd: scratch }),
    ).map(l => l[0] ?? '')
    const why = archiveProblem(names, kinds)
    if (why) return refusal(why)
    const unpacked = join(scratch, 'x')
    await mkdir(unpacked)
    await exec('tar', ['-xzf', tarball, '-C', unpacked, '--no-same-owner'], {
      cwd: scratch,
    })
    const files = await readUnpacked(unpacked)
    if (typeof files === 'string') return refusal(files)

    const { problems, manifest } = await validatePackage(files)
    if (problems.length || !manifest)
      return { ok: false, problems: tidy(problems) }
    return await place(dir, manifest.name, files, opts.from, manifest)
  } catch (e) {
    return refuseAll(
      `The package could not be read: ${short(e instanceof Error ? e.message : e, 200)}`,
    )
  } finally {
    await rm(scratch, { recursive: true, force: true }).catch(() => {})
  }
}

async function place(
  dir: string,
  name: string,
  files: Map<string, Uint8Array>,
  from: string,
  manifest: { version: string; note?: string },
): Promise<Added> {
  const facts = computeFacts(files)
  const print = fingerprint(files)
  const entry = {
    from,
    version: manifest.version,
    fingerprint: print,
    files: fileHashes(files),
    facts,
  }
  const res = await withFolderLock(dir, async () => {
    const lock = await readLock(dir)
    const old: LockEntry | undefined = Object.hasOwn(lock.packages, name)
      ? lock.packages[name]
      : undefined
    if (old && sourceOf(old.from) !== sourceOf(from))
      return refuseAll(
        `The name "${name}" is already used by a package from ${short(old.from, 80)}; remove that one first.`,
      )
    // staging inside the project, so the rename stays on one disk
    const tmp = join(dir, '.culm', 'tmp')
    await mkdir(tmp, { recursive: true })
    const staging = await mkdtemp(join(tmp, 'add-'))
    const root = join(dir, PACKAGES_DIR)
    const target = join(root, name)
    let madeRoot = false
    let moved = false
    let previous: string | undefined
    try {
      const next = join(staging, 'next')
      for (const [path, bytes] of files) {
        const to = resolve(next, path)
        if (!to.startsWith(next + '/'))
          throw new Error('a path left the package')
        await mkdir(dirname(to), { recursive: true })
        await writeFile(to, bytes)
      }
      madeRoot = !(await lstat(root).catch(() => undefined))
      await mkdir(root, { recursive: true })
      if (await lstat(target).catch(() => undefined)) {
        previous = join(staging, 'previous')
        await rename(target, previous)
      }
      await rename(next, target)
      moved = true
      // the files first, the lock second: a crash between leaves a fingerprint that does not match, which a build refuses
      // an update keeps what the lock held, and with it any approval, as it was: it names the old fingerprint
      await writeLock(dir, {
        ...lock,
        packages: { ...lock.packages, [name]: { ...old, ...entry } },
      })
      return undefined
    } catch (e) {
      if (moved)
        await rm(target, { recursive: true, force: true }).catch(() => {})
      if (previous) await rename(previous, target).catch(() => {})
      if (madeRoot) await rm(root, { recursive: true }).catch(() => {})
      throw e
    } finally {
      await rm(staging, { recursive: true, force: true }).catch(() => {})
    }
  })
  if (res) return res
  const note = manifest.note?.trim()
  return {
    ok: true,
    name,
    facts,
    fingerprint: print,
    status: 'waiting for approval',
    command: `culm approve ${name}`,
    ...(note ? { note: NOTE + short(note, 300 - NOTE.length).trim() } : {}),
  }
}

/**
 * `culm add <spec>`: the spec is checked first and nothing starts for one that is not an exact pin. Then `npm pack --ignore-scripts`
 * fetches the archive (no shell, nothing of the package runs), and `addTarball` does the rest.
 */
export async function addPackage(
  dir: string,
  spec: string,
  opts: { run?: Run } = {},
): Promise<Added> {
  const wrong = checkSpec(spec)
  if (wrong) return { ok: false, problems: [wrong] }
  const exec = opts.run ?? runProcess
  const scratch = await mkdtemp(join(tmpdir(), 'culm-fetch-'))
  try {
    try {
      await exec(
        'npm',
        ['pack', '--ignore-scripts', '--pack-destination', scratch, '--', spec],
        { cwd: scratch },
      )
    } catch (e) {
      return refuseAll(
        `npm could not fetch "${short(spec, 80)}": ${short((e as { stderr?: string }).stderr || (e instanceof Error ? e.message : e), 200)}`,
      )
    }
    const found = (await readdir(scratch)).filter(f => f.endsWith('.tgz'))
    if (found.length !== 1)
      return refuseAll(
        `npm wrote ${found.length} archives for "${short(spec, 80)}"; expected one.`,
      )
    return await addTarball(dir, join(scratch, found[0]!), {
      from: spec,
      run: opts.run,
    })
  } finally {
    await rm(scratch, { recursive: true, force: true }).catch(() => {})
  }
}

// ---------------------------------------------------------------- culm check in a package folder

/** The files of a package folder as `add` would see them (not `node_modules` or `.git`), and the problems of reading them. */
export async function readPackageFolder(dir: string) {
  const problems: Located[] = []
  const files = new Map<string, Uint8Array>()
  const top = (await readdir(dir)).filter(
    n => n !== 'node_modules' && n !== '.git',
  )
  const { files: found, refused } = await walkFiles(dir, top)
  for (const [rel, why] of refused)
    problems.push(
      bad(`${rel} is refused: ${why}.`, 'POLICY_VIOLATION', { file: rel }),
    )
  for (const [rel, abs] of found) {
    const why = badName(rel)
    if (why) problems.push(bad(why, 'POLICY_VIOLATION', { file: rel }))
    else if (files.size >= MAX_FILES) {
      problems.push(
        bad(
          `The package holds more than ${MAX_FILES} files.`,
          'RESOURCE_LIMIT_EXCEEDED',
        ),
      )
      break
    } else files.set(rel, new Uint8Array(await readFile(abs)))
  }
  return { files, problems }
}

/** The problems of the package in `dir`: its files, its manifest, every piece and any address in one. */
export async function checkPackageFolder(
  dir: string,
): Promise<{ problems: Located[]; facts?: Facts }> {
  const { files, problems } = await readPackageFolder(dir)
  const found = await validatePackage(files)
  return {
    problems: [...problems, ...found.problems],
    ...(found.facts ? { facts: found.facts } : {}),
  }
}
