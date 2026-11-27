import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import type { IslandDef, Problem } from '@culmjs/core'
import { loadIslands } from '../folder/islands.ts'
import { walkFiles } from '../folder/files.ts'
import { parseFile, type JsonPath } from '../folder/jsonc.ts'
import type { Located } from '../folder/plugins.ts'
import { fingerprint, short, type Facts, type Files } from './facts.ts'
import {
  LOCK_FILE,
  parseLock,
  readLockText,
  type Lock,
  type LockEntry,
} from './lock.ts'
import {
  MANIFEST_FILE,
  PACKAGE_NAME,
  PACKAGES_DIR,
  validatePackage,
  type PackageManifest,
} from './manifest.ts'
import type { PackageState } from './view.ts'

/** Names a package may not have: the plug-ins the project itself registers. */
export const RESERVED_NAMES = ['local', 'local-islands']
// the limits `add` holds a package to
const MAX_FILES = 500
const MAX_BYTES = 64 * 1024 * 1024

/** Every file of `packages/<name>/` as bytes, each read once: nothing is left out (a folder of its own, a dot file), and a link is a failure. */
export async function readPackageFiles(
  dir: string,
  name: string,
): Promise<{ files: Map<string, Uint8Array> } | { why: string }> {
  const root = `${PACKAGES_DIR}/${name}`
  try {
    const { files, refused } = await walkFiles(dir, [root])
    for (const [rel, why] of refused)
      return { why: `${short(rel, 80)} is refused: ${why}` }
    if (files.size > MAX_FILES)
      return { why: `it holds more than ${MAX_FILES} files` }
    const out = new Map<string, Uint8Array>()
    let total = 0
    for (const [rel, abs] of [...files].sort(([a], [b]) => (a < b ? -1 : 1))) {
      const bytes = new Uint8Array(await readFile(abs))
      total += bytes.length
      if (total > MAX_BYTES) return { why: 'it is too big' }
      out.set(rel.slice(root.length + 1), bytes)
    }
    return { files: out }
  } catch (e) {
    return {
      why: `it cannot be read: ${short(e instanceof Error ? e.message : e, 120)}`,
    }
  }
}

/** The checks of a package, once for each set of bytes: the files do not change, so neither does the answer. */
const checked = new Map<string, ReturnType<typeof validatePackage>>()
const validated = (files: Files, print: string) => {
  let r = checked.get(print)
  if (!r) {
    if (checked.size > 64) checked.clear()
    checked.set(print, (r = validatePackage(files)))
  }
  return r
}

export type Held = PackageState & {
  entry: LockEntry
  problems: Located[]
}
export type Packages = {
  states: Map<string, Held>
  /** The lock could not be read, or a name in it is not a package name. */
  problems: Located[]
  /** The lock's text and the bytes of every package, as one digest: the same key means the same packages. */
  key: string
}

const sha = (t: string) => createHash('sha256').update(t).digest('hex')

/** The packages of a project folder as they stand now: the lock, and each package's bytes read once and fingerprinted. */
export async function readPackages(dir: string): Promise<Packages> {
  const states = new Map<string, Held>()
  const problems: Located[] = []
  const at = (text: string, path: JsonPath) => {
    const p = parseFile(text).at(path)
    return { line: p?.line ?? 1, column: p?.column ?? 1 }
  }
  let text: string | undefined
  let lock: Lock = { packages: {} }
  try {
    text = await readLockText(dir)
    if (text !== undefined) lock = parseLock(text)
  } catch (e) {
    problems.push({
      code: 'INVALID_DOCUMENT',
      message: e instanceof Error ? e.message : String(e),
      file: LOCK_FILE,
      line: 1,
      column: 1,
    })
    return { states, problems, key: `bad:${sha(problems[0]!.message)}` }
  }
  if (text === undefined) return { states, problems, key: 'none' }
  const digest = createHash('sha256').update(text)
  for (const [name, entry] of Object.entries(lock.packages).sort(([a], [b]) =>
    a < b ? -1 : 1,
  )) {
    if (!PACKAGE_NAME.test(name) || RESERVED_NAMES.includes(name)) {
      problems.push({
        code: 'INVALID_DOCUMENT',
        message: `"${short(name)}" cannot be the name of a package.`,
        file: LOCK_FILE,
        ...at(text, ['packages', name]),
      })
      continue
    }
    const root = `${PACKAGES_DIR}/${name}`
    const read = await readPackageFiles(dir, name)
    const files = 'files' in read ? read.files : undefined
    const current = files ? fingerprint(files) : ''
    digest.update(`\0${name}\0${current}`)
    const base = {
      name,
      version: entry.version,
      current,
      ...(entry.approved ? { approved: entry.approved.fingerprint } : {}),
      asks: [] as string[],
      sources: {},
      entry,
      problems: [] as Located[],
    }
    const where = at(text, ['packages', name])
    if (!entry.approved) {
      states.set(name, { ...base, status: 'unapproved' })
      continue
    }
    if (
      !files ||
      entry.approved.fingerprint !== entry.fingerprint ||
      entry.fingerprint !== current
    ) {
      states.set(name, {
        ...base,
        status: 'changed',
        ...(!files && 'why' in read ? { why: read.why } : {}),
        problems: [
          {
            code: 'POLICY_VIOLATION',
            message: `The package "${name}" is not the one that was approved: approved ${entry.approved.fingerprint}, now ${current || 'unreadable'}${'why' in read ? ` (${read.why})` : ''}. A person approves what is there now with: culm approve ${name}`,
            file: LOCK_FILE,
            ...where,
          },
        ],
      })
      continue
    }
    // approved, and the bytes are the approved bytes: they must still pass the checks, with the name the lock gives them
    const v = await validated(files, current)
    const found: Located[] = v.problems.map(p => ({
      ...p,
      file: p.file ? `${root}/${p.file}` : LOCK_FILE,
    }))
    if (!found.length && v.manifest?.name !== name)
      found.push({
        code: 'INVALID_DOCUMENT',
        message: `The package folder and the lock call it "${name}"; its manifest says "${short(v.manifest?.name)}".`,
        file: `${root}/${MANIFEST_FILE}`,
        line: 1,
        column: 1,
      })
    if (found.length) {
      states.set(name, { ...base, status: 'invalid', problems: found })
      continue
    }
    states.set(name, {
      ...base,
      status: 'approved',
      manifest: v.manifest as PackageManifest,
      files,
      asks: (v.facts as Facts).sources,
    })
  }
  return { states, problems, key: digest.digest('hex') }
}

/**
 * The islands of an approved package as definitions: its manifest names each module and the descriptor beside it, the loader reads both
 * from the bytes it already holds and runs nothing. The sources an island asks for are the package's own names; `bind` turns them into
 * the names of the site's sources.
 */
export function packageIslands(
  name: string,
  files: Files,
  manifest: PackageManifest,
  bind: Record<string, string>,
  problems: Located[],
): IslandDef[] {
  const dec = new TextDecoder()
  const virtual = new Map<string, string>()
  const real = new Map<string, string>()
  for (const i of manifest.islands ?? []) {
    const json = i.file.replace(/\.js$/, '.json')
    virtual.set(`islands/${i.name}.js`, dec.decode(files.get(i.file)))
    virtual.set(`islands/${i.name}.json`, dec.decode(files.get(json)))
    real.set(`islands/${i.name}.js`, i.file)
    real.set(`islands/${i.name}.json`, json)
  }
  const back = (f: string | undefined) =>
    `${PACKAGES_DIR}/${name}/${real.get(f ?? '') ?? MANIFEST_FILE}`
  const parsed = new Map<string, ReturnType<typeof parseFile>>()
  const own: Located[] = []
  const read = (file: string) => {
    let f = parsed.get(file)
    if (!f) parsed.set(file, (f = parseFile(virtual.get(file) ?? '')))
    const g = f
    return {
      value: g.value,
      at: g.at,
      bad: (
        code: Problem['code'],
        message: string,
        path: JsonPath = [],
        more: Partial<Problem> = {},
      ) => {
        const p = g.at(path)
        own.push({
          code,
          message,
          file: file,
          line: p?.line,
          column: p?.column,
          ...more,
        })
      },
    }
  }
  const defs = loadIslands(virtual, read, own)
  problems.push(...own.map(p => ({ ...p, file: back(p.file) })))
  return defs.map(d =>
    d.sources ? { ...d, sources: d.sources.map(s => bind[s] ?? s) } : d,
  )
}
