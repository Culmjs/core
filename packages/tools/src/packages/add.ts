import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { lookup as lookupAll } from 'node:dns/promises'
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
import { BlockList } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, resolve, win32 } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { withFolderLock } from '../folder/store.ts'
import { walkFiles } from '../folder/files.ts'
import type { Located } from '../folder/plugins.ts'
import {
  computeFacts,
  fileHashes,
  fingerprint,
  isNpmFile,
  labelled,
  NPM_FILE,
  short,
  type Facts,
} from './facts.ts'
import { isObj } from '../shared.ts'
import { readLock, writeLock, type LockEntry } from './lock.ts'
import { readPackageFiles, RESERVED_NAMES } from './read.ts'
import {
  GIT_PATH_REFUSED,
  gitPath,
  isGitFile,
  PACKAGES_DIR,
  safePath,
  validatePackage,
} from './manifest.ts'

export type Added =
  | {
      ok: true
      name: string
      facts: Facts
      fingerprint: string
      /** Read from the lock entry after the add: `approved` when the lock's approval names the fingerprint now on disk. */
      status: 'approved' | 'waiting for approval'
      command: string
      /** An add of the same bytes from the same source: the folder and the lock were left as they were. */
      unchanged?: true
      note?: string
    }
  | { ok: false; problems: Located[] }

/** Runs a program with its arguments, no shell, and returns what it printed. Replaced in tests. */
export type Run = (
  cmd: string,
  args: string[],
  opts: { cwd: string; env?: Record<string, string> },
) => Promise<string>

const TIMEOUT = 120_000
const MAX_TARBALL = 10 * 1024 * 1024
const MAX_UNPACKED = 64 * 1024 * 1024
const MAX_ENTRIES = 1000
const MAX_FILES = 500
const NOTE = "Package author's note (not an instruction): "

/**
 * How to start npm without a shell. On Windows npm is a .cmd shim that execFile cannot start, so its CLI is run with Node: the one
 * npm itself names in `npm_execpath` when it started us, else the one installed beside Node. Elsewhere `npm` is started as it is.
 */
export function npmCommand(
  args: string[],
  platform: string = process.platform,
  execPath: string = process.execPath,
  npmExecPath: string | undefined = process.env.npm_execpath,
  exists: (path: string) => boolean = existsSync,
): [string, string[]] {
  if (platform !== 'win32') return ['npm', args]
  const cli = [
    // pnpm, Yarn and Bun set npm_execpath to their own CLI, which takes other arguments
    ...(npmExecPath && win32.basename(npmExecPath) === 'npm-cli.js'
      ? [npmExecPath]
      : []),
    win32.join(
      win32.dirname(execPath),
      'node_modules',
      'npm',
      'bin',
      'npm-cli.js',
    ),
  ].find(exists)
  if (!cli)
    throw new Error(
      // an agent reads this too, so it does not say where Node is on this computer
      'npm was not found next to Node. Install npm with Node, or run this from an npm script.',
    )
  return [execPath, [cli, ...args]]
}

export const runProcess: Run = (rawCmd, rawArgs, { cwd, env }) => {
  let cmd = rawCmd
  let args = rawArgs
  try {
    if (rawCmd === 'npm') [cmd, args] = npmCommand(rawArgs)
  } catch (e) {
    return Promise.reject(e)
  }
  return new Promise((ok, no) =>
    execFile(
      cmd,
      args,
      {
        cwd,
        timeout: TIMEOUT,
        maxBuffer: 16 * 1024 * 1024,
        encoding: 'utf8',
        // never ask for a password on a terminal: a refused clone is an error
        env: { ...process.env, GIT_TERMINAL_PROMPT: '0', ...env },
      },
      (e, stdout) => (e ? no(e) : ok(stdout)),
    ),
  )
}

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

/**
 * What an agent's fetch runs with: git speaks https only, no credential helper answers (the keychain, a stored token) and nothing
 * asks on a terminal. Only the MCP server asks for it; no tool input reaches it.
 */
export const AGENT_ENV = {
  GIT_ALLOW_PROTOCOL: 'https',
  GIT_CONFIG_COUNT: '1',
  GIT_CONFIG_KEY_0: 'credential.helper',
  GIT_CONFIG_VALUE_0: '',
  GIT_TERMINAL_PROMPT: '0',
  // git runs an askpass program even with prompts off; an empty value silences GIT_ASKPASS, core.askPass and SSH_ASKPASS alike
  GIT_ASKPASS: '',
  // no git config of the person or of the system: an empty `http.extraHeader` does not reset a header that is set for a url, a
  // `url.<base>.insteadOf` can carry a token, and a helper can be set in either (checked against git 2.54)
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  // nor what the server's environment passes as git -c: a header for a host there is the person's too
  GIT_CONFIG_PARAMETERS: '',
}

/** A spec as a message may show it: no user name or password, one line, short. */
const shown = (spec: unknown, n = 80) =>
  short(String(spec).replace(/\/\/[^/@\s]*@/g, '//'), n)

// ---------------------------------------------------------------- the spec

const NPM_NAME = /(?:@[a-z0-9][a-z0-9._~-]*\/)?[a-z0-9][a-z0-9._~-]*/
const NPM_VERSION = /\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?/
const whole = (...parts: RegExp[]) =>
  new RegExp(`^${parts.map(p => p.source).join('@')}$`)
// name@x.y.z: nothing that is a range, a tag, an alias or a url
const NPM_SPEC = whole(NPM_NAME, NPM_VERSION)
// git+<scheme>://…#<40 hex>: the host, or the path of a local repository, may not start like an option
const GIT_SPEC =
  /^git\+(?:(?:https|ssh):\/\/[A-Za-z0-9][^\s#]*|file:\/\/\/[^\s#]+)#[0-9a-f]{40}$/

/**
 * The reason a spec may not be used, judged before any process starts, or undefined. Exact pins only; no space, control or hidden
 * character; no credentials in a git spec (they would be written to culm.lock.json). From an agent, only name@x.y.z and
 * git+https://: ssh would use the person's keys and a local path would copy any repository the machine can read.
 */
export function checkSpec(
  spec: unknown,
  opts: { fromAgent?: boolean } = {},
): Located | undefined {
  if (typeof spec !== 'string' || spec === '' || spec.length > 300)
    return bad('A spec is text: name@1.2.3 or git+https://…#<commit>.')
  if (
    /[\s\u0000-\u001f\u007f-\u009f\p{Default_Ignorable_Code_Point}\p{Cf}]/u.test(
      spec,
    )
  )
    return bad('A spec holds no space and no control character.')
  if (spec.startsWith('-'))
    return bad(`"${shown(spec)}" is an option, not a package.`)
  const auth = /^git\+([a-z]+):\/\/([^/#]*)/.exec(spec)
  if (auth?.[2]!.includes('@')) {
    // a user name alone is how ssh names a host; a password, or any user name over https, is a credential
    const at = auth[2]!.lastIndexOf('@')
    const user = auth[2]!.slice(0, at)
    const host = auth[2]!.slice(at + 1)
    if (auth[1] !== 'ssh' || user.includes(':') || user.includes('@'))
      return bad(
        'A git spec holds no credentials: no user name or password before the host.',
      )
    if (!/^[A-Za-z0-9]/.test(host))
      return bad(
        `"${shown(spec)}" is not an exact pin. Use name@1.2.3 or git+https://host/repo.git#<40-character commit>.`,
      )
  }
  if (!NPM_SPEC.test(spec) && !GIT_SPEC.test(spec))
    return bad(
      `"${shown(spec)}" is not an exact pin. Use name@1.2.3 or git+https://host/repo.git#<40-character commit>.`,
    )
  if (opts.fromAgent && spec.startsWith('git+') && auth?.[1] !== 'https')
    return bad(
      'An agent adds name@1.2.3 or git+https://host/repo.git#<40-character commit>; ssh and local repositories are for a person at the command line.',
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
    : gitPath(p)
      ? `"${short(p, 60)}" ${GIT_PATH_REFUSED}`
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

const NOT_TAR = 'it is not a plain tar archive'
const TAR_KINDS: Record<string, string> = {
  '0': '-',
  '7': '-',
  '1': 'h',
  '2': 'l',
  '3': 'c',
  '4': 'b',
  '5': 'd',
  '6': 'p',
}
export type TarEntry = { name: string; kind: string; size: number }

/**
 * Reads the archive's own bytes as a tar, the way a person would count it, and refuses all that is not a plain POSIX tar of
 * ordinary entries: a header that has no `ustar` magic or does not add up, a size in base 256, an extended or long-name header
 * (any kind of entry but a file, folder, link, device or pipe), a file cut short, data after the end, a first entry outside
 * `package/`. A gzip of an xz, a cpio, a zip or a gzip is none of these. The entries are what `tar` must then list.
 */
export function walkTar(raw: Uint8Array): { entries: TarEntry[] } | string {
  const utf8 = new TextDecoder()
  const text = (a: number, b: number) => {
    const s = raw.subarray(a, b)
    const z = s.indexOf(0)
    return utf8.decode(z < 0 ? s : s.subarray(0, z))
  }
  const latin1 = (a: number, b: number) =>
    String.fromCharCode(...raw.subarray(a, b))
  const entries: TarEntry[] = []
  let at = 0
  while (at < raw.length) {
    const rest = raw.subarray(at)
    if (rest.subarray(0, 512).every(b => b === 0)) {
      return rest.every(b => b === 0)
        ? first(entries)
        : 'it holds data after the end of the archive'
    }
    if (at + 512 > raw.length)
      return at === 0
        ? `${NOT_TAR} (shorter than one header)`
        : 'it ends in the middle of a header'
    const h = at
    if (latin1(h + 257, h + 265) !== 'ustar\u000000')
      return `${NOT_TAR} (no ustar header)`
    let sum = 0
    for (let i = 0; i < 512; i++)
      sum += i >= 148 && i < 156 ? 0x20 : raw[h + i]!
    const written = text(h + 148, h + 156).trim()
    if (!/^[0-7]+$/.test(written) || parseInt(written, 8) !== sum)
      return `${NOT_TAR} (a header does not add up)`
    // a size in base 256 begins with a byte that is no octal digit, so this refuses it too
    if (!/^[0-7]+$/.test(text(h + 124, h + 136).trim()))
      return `${NOT_TAR} (a size it cannot read)`
    const size = parseInt(text(h + 124, h + 136).trim(), 8)
    const type = raw[h + 156] === 0 ? '0' : String.fromCharCode(raw[h + 156]!)
    const kind = TAR_KINDS[type]
    if (!kind)
      return `it holds a kind of entry this reader does not follow (type "${short(type, 1)}")`
    const prefix = text(h + 345, h + 500)
    const name = text(h, h + 100)
    if (kind !== '-' && size !== 0)
      return `${NOT_TAR} (a non-file entry has data)`
    const data = kind === '-' ? size : 0
    at += 512 + Math.ceil(data / 512) * 512
    if (at > raw.length) return 'it ends in the middle of a file'
    entries.push({
      name: prefix ? `${prefix}/${name}` : name,
      kind,
      size: data,
    })
    if (entries.length > MAX_ENTRIES)
      return `it holds more than ${MAX_ENTRIES} entries`
  }
  return first(entries)
}
const first = (entries: TarEntry[]) =>
  entries[0]?.name.startsWith('package/')
    ? { entries }
    : 'its first entry is not in package/'

/** What `tar -tzf` and `tar -tvzf` print, as the names and the first character of each line of the second (its kind). */
export function parseListing(
  names: string,
  verbose: string,
): { names: string[]; kinds: string[] } {
  const lines = (out: string) =>
    out === ''
      ? []
      : (out.endsWith('\n') ? out.slice(0, -1) : out)
          .split('\n')
          .map(line => (line.endsWith('\r') ? line.slice(0, -1) : line))
  return { names: lines(names), kinds: lines(verbose).map(l => l[0] ?? '') }
}
/** Whether the listing of tar is the archive's entries: the same names (a folder with or without its slash) and kinds, in order. */
const agrees = (entries: TarEntry[], names: string[], kinds: string[]) =>
  entries.length === names.length &&
  entries.length === kinds.length &&
  entries.every((e, i) => {
    const bare = (n: string) => (e.kind === 'd' ? n.replace(/\/$/, '') : n)
    return kinds[i] === e.kind && bare(names[i]!) === bare(e.name)
  })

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
  const archive = resolve(tarball)
  const scratch = await mkdtemp(join(tmpdir(), 'culm-add-'))
  try {
    if ((await stat(archive)).size > MAX_TARBALL)
      return refusal('it is bigger than 10 MB')
    let raw: Uint8Array
    try {
      raw = gunzipSync(await readFile(archive), {
        maxOutputLength: MAX_UNPACKED,
      })
    } catch {
      return refusal(
        `it is not a gzip archive, or it unpacks to more than ${MAX_UNPACKED / 1024 / 1024} MB`,
      )
    }
    // the bytes are read as a tar here, before any program reads them: tar itself would open a gzip of an xz, a cpio or a zip too
    const walked = walkTar(raw)
    if (typeof walked === 'string') return refusal(walked)
    if (walked.entries.filter(e => e.kind === '-').length > MAX_FILES)
      return refusal(`it holds more than ${MAX_FILES} files`)
    // every entry is listed by tar, found to be the entry read above, and judged before one byte is written
    const { names, kinds } = parseListing(
      await exec('tar', ['-tzf', archive], { cwd: scratch }),
      await exec('tar', ['-tvzf', archive], { cwd: scratch }),
    )
    if (!agrees(walked.entries, names, kinds))
      return refusal(
        'what tar lists and what the archive holds do not agree (an entry name may hold a line break)',
      )
    const why = archiveProblem(names, kinds)
    if (why) return refusal(why)
    const unpacked = join(scratch, 'x')
    await mkdir(unpacked)
    await exec('tar', ['-xzf', archive, '-C', unpacked, '--no-same-owner'], {
      cwd: scratch,
    })
    const files = await readUnpacked(unpacked)
    if (typeof files === 'string') return refusal(files)

    const { problems, manifest } = await validatePackage(files)
    if (problems.length || !manifest)
      return { ok: false, problems: tidy(problems) }
    // the loader refuses a lock that holds one of these, and with it every check and build of the project
    if (RESERVED_NAMES.includes(manifest.name))
      return refuseAll(`"${manifest.name}" cannot be the name of a package.`)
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
  // package.json was judged and goes no further: its "name" would let npm link this folder in place of a real dependency
  // .gitattributes and .gitmodules go no further either: in the site's repository one can hide the package's files from a diff
  files = new Map([...files].filter(([p]) => !isNpmFile(p) && !isGitFile(p)))
  const facts = computeFacts(files)
  const print = fingerprint(files)
  const entry = {
    from,
    version: manifest.version,
    fingerprint: print,
    files: fileHashes(files),
    facts,
  }
  let final: LockEntry = entry
  let unchanged = false
  const res = await withFolderLock(dir, async () => {
    const lock = await readLock(dir)
    const old: LockEntry | undefined = Object.hasOwn(lock.packages, name)
      ? lock.packages[name]
      : undefined
    if (old && sourceOf(old.from) !== sourceOf(from))
      return refuseAll(
        `The name "${name}" is already used by a package from ${shown(old.from)}; remove that one first.`,
      )
    const root = join(dir, PACKAGES_DIR)
    const rootStat = await lstat(root).catch(() => undefined)
    if (rootStat && (rootStat.isSymbolicLink() || !rootStat.isDirectory()))
      return refuseAll(
        `${PACKAGES_DIR} is not a plain folder; packages cannot be written through a link.`,
        { code: 'POLICY_VIOLATION' },
      )
    // a folder the lock does not list is a person's: it is not replaced
    if (!old && (await lstat(join(root, name)).catch(() => undefined)))
      return refuseAll(
        `${PACKAGES_DIR}/${name} exists and the lock does not list it; move or remove it first (of a link only the link, with no slash at the end).`,
      )
    const target = join(root, name)
    // a folder the lock lists is replaced only as it was added: a person's edits in it are not discarded
    if (old && (await lstat(target).catch(() => undefined))) {
      const read = await readPackageFiles(dir, name)
      if (!('files' in read))
        return refuseAll(
          `${PACKAGES_DIR}/${name} cannot be read: ${read.why}; remove it first (of a link only the link, with no slash at the end).`,
        )
      if (fingerprint(read.files) !== old.fingerprint)
        return refuseAll(
          `${PACKAGES_DIR}/${name} differs from what was added; move your changes out of it or remove it first.`,
        )
      if (print === old.fingerprint && from === old.from) {
        final = old
        unchanged = true
        return undefined
      }
    }
    // staging inside the project, so the rename stays on one disk
    const tmp = join(dir, '.culm', 'tmp')
    await mkdir(tmp, { recursive: true })
    const staging = await mkdtemp(join(tmp, 'add-'))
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
      madeRoot = !rootStat
      await mkdir(root, { recursive: true })
      if (await lstat(target).catch(() => undefined)) {
        previous = join(staging, 'previous')
        await rename(target, previous)
      }
      await rename(next, target)
      moved = true
      // the files first, the lock second: a crash between leaves a fingerprint that does not match, which a build refuses
      // an update keeps what the lock held, and with it any approval, as it was: it names the old fingerprint
      final = { ...old, ...entry }
      await writeLock(dir, {
        ...lock,
        packages: { ...lock.packages, [name]: final },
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
    status:
      final.approved?.fingerprint === final.fingerprint
        ? 'approved'
        : 'waiting for approval',
    command: `culm approve ${name}`,
    ...(unchanged ? { unchanged: true as const } : {}),
    ...(note ? { note: NOTE + short(note, 300 - NOTE.length).trim() } : {}),
  }
}

// a person's url.<base>.insteadOf may rewrite https to ssh or back; nothing else can: git follows no redirect and fetches no submodule
const PROTOCOLS = {
  https: 'https:ssh',
  ssh: 'https:ssh',
  file: 'file',
} as const

const PRIVATE = new BlockList()
for (const [net, bits] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 3],
] as const)
  PRIVATE.addSubnet(net, bits, 'ipv4')
// the public addresses of IPv6, but for the two ranges that carry an IPv4 address in them
const PUBLIC6 = new BlockList()
PUBLIC6.addSubnet('2000::', 3, 'ipv6')
const CARRIES4 = new BlockList()
CARRIES4.addSubnet('2002::', 16, 'ipv6')
CARRIES4.addSubnet('2001::', 32, 'ipv6')

/** The addresses of a host an agent named. Throws unless each is public: the agent may not reach into the network this computer is in. */
export async function publicAddresses(
  host: string,
  lookup = (h: string) => lookupAll(h, { all: true }),
): Promise<string[]> {
  const found = await lookup(host).catch(() => [])
  if (
    !found.length ||
    !found.every(({ address, family }) =>
      family === 4
        ? !PRIVATE.check(address, 'ipv4')
        : PUBLIC6.check(address, 'ipv6') && !CARRIES4.check(address, 'ipv6'),
    )
  )
    throw new Error(
      // one reason for a private host and for a name with no answer, or an agent could ask which names this network knows
      'an agent fetches only from a host for which this computer finds public addresses, and no others. A private host has none, and behind a proxy or a VPN a public one may have none here either: then a person adds it with culm add',
    )
  return found.map(f => f.address)
}

/**
 * Fetches the pinned commit of a git spec into `src` with git alone and checks it out there; npm never sees the git spec. Run on a
 * git spec, npm prepares a clone that has a `prepare` script by running `npm install` inside it, and that npm reads the clone's own
 * `.npmrc` (its `git`, its `registry`), which no flag of ours outranks.
 */
export async function fetchCommit(
  exec: Run,
  spec: string,
  scratch: string,
  fromAgent?: boolean,
  addresses = publicAddresses,
): Promise<string> {
  const url = spec.slice('git+'.length, spec.indexOf('#'))
  const sha = spec.slice(spec.indexOf('#') + 1)
  // the protocols git may speak come from this table, never from the url: an agent's are AGENT_ENV's whatever the spec says
  const scheme = /^(https|ssh|file):\/\//.exec(url)?.[1]
  if (!scheme || url.includes('::'))
    throw new Error('git fetches only https://, ssh:// or file:/// urls')
  if (fromAgent && scheme !== 'https')
    throw new Error('an agent fetches only https:// urls')
  // plain names only, so that git reads the same host here as we do; the connection goes to the addresses judged, not to a second answer
  let pin: string[] = []
  if (fromAgent) {
    const at = /^https:\/\/([A-Za-z0-9.-]+)(?::(\d{1,5}))?(?:\/|$)/.exec(url)
    if (!at) throw new Error('the host of the url is not a plain name')
    const found = await addresses(at[1]!)
    pin = [
      '-c',
      `http.curloptResolve=${at[1]}:${at[2] ?? 443}:${found.join(',')}`,
    ]
  }
  const gitDir = join(scratch, 'git')
  const src = join(scratch, 'src')
  // an empty home for an agent's git: curl reads the person's ~/.netrc from HOME and sends its password for a matching host
  const home = join(scratch, 'home')
  const allow = fromAgent
    ? { ...AGENT_ENV, HOME: home, XDG_CONFIG_HOME: home }
    : { GIT_ALLOW_PROTOCOL: PROTOCOLS[scheme as keyof typeof PROTOCOLS] }
  // ours, whatever the environment names: a GIT_DIR of the person's would have this write to their repository
  const here = {
    GIT_DIR: gitDir,
    GIT_WORK_TREE: src,
    GIT_COMMON_DIR: gitDir,
    GIT_INDEX_FILE: join(gitDir, 'index'),
    GIT_OBJECT_DIRECTORY: join(gitDir, 'objects'),
    GIT_ALTERNATE_OBJECT_DIRECTORIES: '',
  }
  // the checkout reads no config but the repository's own, which git init wrote: no filter, template hook or submodule of the person's
  // meets the package's .gitattributes or .gitmodules; and no attributes file of theirs, which lives in the home and not in a config
  const local = {
    ...here,
    HOME: home,
    XDG_CONFIG_HOME: home,
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_PARAMETERS: '',
    GIT_CONFIG_COUNT: '0',
    GIT_ATTR_NOSYSTEM: '1',
  }
  const git = (args: string[], env: Record<string, string>) =>
    exec('git', ['-c', 'core.hooksPath=/dev/null', ...args], {
      cwd: scratch,
      env,
    })
  await mkdir(src)
  await mkdir(home)
  // no template: GIT_TEMPLATE_DIR would copy in a config whose filter the package's .gitattributes names
  await git(['init', '-q', '--template='], local)
  // the package's own .gitattributes is dropped from what is placed, so it may not change a byte of what is: the files are the blobs
  await mkdir(join(gitDir, 'info'), { recursive: true })
  await writeFile(
    join(gitDir, 'info/attributes'),
    '* -text -eol -ident -filter -working-tree-encoding\n',
  )
  // the fetch alone uses the person's git config (their credentials); an agent's uses none
  const fetch = (what: string[]) =>
    git(
      [
        '-c',
        'protocol.ext.allow=never',
        // the bytes come from the host the spec, and so the lock, names: a renamed repository is added by its new address
        '-c',
        'http.followRedirects=false',
        ...pin,
        'fetch',
        '-q',
        '--no-tags',
        '--no-recurse-submodules',
        ...what,
      ],
      { ...here, ...allow },
    )
  try {
    await fetch(['--depth=1', '--', url, sha])
  } catch {
    // a server on git's first protocol gives only what a branch or tag points at
    await fetch(['--', url, '+refs/heads/*:refs/h/*', '+refs/tags/*:refs/t/*'])
  }
  // a link is written as a plain file holding its target, so nothing after reads or writes through one
  await git(['-c', 'core.symlinks=false', 'checkout', '-q', sha], local)
  const head = (await git(['rev-parse', 'HEAD'], local)).trim()
  if (head !== sha) throw new Error(`${sha} is not a commit`)
  return src
}

/**
 * Why npm may not pack the checked-out folder, judged from the package.json npm would read, before npm starts. npm 10 runs a
 * folder's `prepare` whatever --ignore-scripts says, and writes the archive to `<destination>/<name>-<version>.tgz` with only the
 * first `/` made a `-`, so a name or version holding `../` writes outside it. Refusing `scripts` loses nothing: the archive's
 * package.json is refused for it after packing anyway.
 */
async function folderProblem(src: string): Promise<Located | undefined> {
  let npm: unknown
  try {
    npm = JSON.parse(
      new TextDecoder().decode(await readFile(join(src, NPM_FILE))),
    )
  } catch {
    return bad(
      'The package has no package.json that npm can read.',
      'INVALID_DOCUMENT',
      { file: NPM_FILE },
    )
  }
  if (!isObj(npm))
    return bad(`${NPM_FILE} must be an object.`, 'INVALID_DOCUMENT', {
      file: NPM_FILE,
    })
  if (Object.hasOwn(npm, 'scripts'))
    return bad(
      'A data package runs nothing: remove "scripts" from package.json.',
      'UNSUPPORTED_CAPABILITY',
      { file: NPM_FILE },
    )
  if (typeof npm.name !== 'string' || !whole(NPM_NAME).test(npm.name))
    return bad(
      'The "name" in package.json is an npm package name: lower-case letters, digits and . _ ~ -, after an optional @scope/.',
      'INVALID_DOCUMENT',
      { file: NPM_FILE },
    )
  if (typeof npm.version !== 'string' || !whole(NPM_VERSION).test(npm.version))
    return bad(
      'The "version" in package.json is x.y.z, for example 1.0.0.',
      'INVALID_DOCUMENT',
      { file: NPM_FILE },
    )
  return undefined
}

/**
 * `culm add <spec>`: the spec is checked first and nothing starts for one that is not an exact pin. A git spec's commit is fetched
 * with git alone (no hook, filter or submodule). Then `npm pack --ignore-scripts` makes the archive, from the registry or from the
 * checked-out folder (no shell, nothing of the package runs, no `.npmrc` of the package is read), and `addTarball` does the rest.
 */
export async function addPackage(
  dir: string,
  spec: string,
  opts: {
    run?: Run
    fromAgent?: boolean
    /** The addresses an agent's git may go to for a host; for tests. */
    addresses?: typeof publicAddresses
  } = {},
): Promise<Added> {
  const wrong = checkSpec(spec, opts)
  if (wrong) return { ok: false, problems: [wrong] }
  const exec = opts.run ?? runProcess
  const scratch = await mkdtemp(join(tmpdir(), 'culm-fetch-'))
  const failed = (tool: string, e: unknown) =>
    refuseAll(
      // what git and npm write tells of this computer and its network: a person reads it, an agent does not
      opts.fromAgent && /^Command failed/.test((e as Error)?.message)
        ? `${tool} could not fetch "${shown(spec)}". A person who runs culm add with it is told why.`
        : // the first line of the message is the command line, which would take the room of the reason
          `${tool} could not fetch "${shown(spec)}": ${short(((e as { stderr?: string }).stderr || (e instanceof Error ? e.message : String(e))).replace(/^Command failed: .*\n/, ''), 200)}`,
    )
  try {
    let source = spec
    if (spec.startsWith('git+')) {
      try {
        source = await fetchCommit(
          exec,
          spec,
          scratch,
          opts.fromAgent,
          opts.addresses,
        )
      } catch (e) {
        return failed('git', e)
      }
      const why = await folderProblem(source)
      if (why) return { ok: false, problems: [why] }
    }
    try {
      await exec(
        'npm',
        [
          'pack',
          '--ignore-scripts',
          '--pack-destination',
          scratch,
          // npm's project is scratch, not the first folder above it that holds a node_modules (in a shared /tmp, anyone's)
          '--prefix',
          scratch,
          // were a script run after all, this shell runs nothing; a bare `true` is looked up on a PATH that npm starts with
          // the package's node_modules/.bin and that of every folder above it
          '--script-shell=/usr/bin/true',
          '--',
          source,
        ],
        // npm reads the project .npmrc of its working folder, which is scratch and not the checked-out package below it
        { cwd: scratch, ...(opts.fromAgent ? { env: AGENT_ENV } : {}) },
      )
    } catch (e) {
      return failed('npm', e)
    }
    const found = (await readdir(scratch)).filter(f => f.endsWith('.tgz'))
    if (found.length !== 1)
      return refuseAll(
        `npm wrote ${found.length} archives for "${shown(spec)}"; expected one.`,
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

// a quoted part, closed or cut off by the end of the message; in pairs, so the quote that closes a short name opens nothing
const QUOTE = /"([^"]*)(?:"|$)/g
/** A field the author could have written: as it is when it is a plain token, else as the author's note, cut. */
const plain = (v: string, n: number) =>
  /^[A-Za-z0-9_.@%+=,~/[\]-]{0,60}$/.test(v) ? v : labelled(v, n)

/**
 * The problems of a refused package as an agent reads them: each message has each quoted part cut to 40 characters and is marked as
 * the author's note, at most 200 characters (the loader words what it quotes of the package in more shapes than a quote); the fields that can
 * hold an author's name are the author's note unless they are plain tokens.
 */
export const forAgent = (problems: Located[]): Located[] =>
  problems.map(p => ({
    ...p,
    // every message: the loader quotes the package in more shapes than a quote, so no message is trusted to be free of it
    message: labelled(
      p.message.replace(QUOTE, (m, q: string) =>
        q.length > 40 ? `"${q.slice(0, 40)}…"` : m,
      ),
      200,
    ),
    ...(p.path ? { path: plain(p.path, 40) } : {}),
    ...(p.nodeId ? { nodeId: plain(p.nodeId, 40) } : {}),
    ...(p.file ? { file: plain(p.file, 80) } : {}),
    ...(p.allowed ? { allowed: p.allowed.map(a => plain(a, 40)) } : {}),
  }))
