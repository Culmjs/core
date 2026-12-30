import { randomUUID } from 'node:crypto'
import {
  link,
  lstat,
  mkdir,
  mkdtemp,
  open,
  readdir,
  readFile,
  rename,
  rm,
  rmdir,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import {
  basename,
  dirname,
  join,
  resolve,
  sep,
  toNamespacedPath,
} from 'node:path'
import type { Problem } from '@culmjs/core'
import { BLANK_SITE } from './blank.ts'
import { openProject } from '../folder/project.ts'
import { authoringSchema } from '../schema/authoring.ts'

const PACKAGES = ['core', 'tools'] as const

export function compareTarballs(a: string, b: string, prefix: string): number {
  const ver = (f: string) => {
    const m = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?\.tgz$/.exec(
      f.slice(prefix.length),
    )
    return m
      ? {
          nums: [+m[1]!, +m[2]!, +m[3]!],
          pre: m[4] ?? '',
        }
      : undefined
  }
  const va = ver(a)
  const vb = ver(b)
  if (!va || !vb) return a < b ? -1 : a > b ? 1 : 0
  for (let i = 0; i < 3; i++)
    if (va.nums[i]! !== vb.nums[i]!) return vb.nums[i]! - va.nums[i]!
  if (va.pre !== vb.pre) {
    if (!va.pre) return -1
    if (!vb.pre) return 1
    // semver 11.4: dot-separated identifiers, numbers numerically and below words, a longer list newer
    const pa = va.pre.split('.')
    const pb = vb.pre.split('.')
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const x = pa[i]
      const y = pb[i]
      if (x === y) continue
      if (x === undefined) return 1
      if (y === undefined) return -1
      const nx = /^\d+$/.test(x)
      const ny = /^\d+$/.test(y)
      if (nx && ny) return +y - +x
      if (nx !== ny) return nx ? 1 : -1
      return x < y ? 1 : -1
    }
  }
  return a < b ? -1 : a > b ? 1 : 0
}

const refuse = (message: string): { ok: false; problems: Problem[] } => ({
  ok: false,
  problems: [{ code: 'INVALID_OPERATION', message }],
})

/** Writes the files of the blank site into `dir`. */
async function writeBlank(dir: string) {
  for (const [file, text] of Object.entries(BLANK_SITE)) {
    await mkdir(dirname(join(dir, file)), { recursive: true })
    await writeFile(join(dir, file), text)
  }
}

/** The schema file for the blank site, made the way `culm schema` makes it. */
async function schemaFor() {
  const tmp = await mkdtemp(join(tmpdir(), 'culm-init-'))
  try {
    await writeBlank(tmp)
    const p = await openProject(tmp, { cache: false })
    if (p.loaded.problems.length)
      throw new Error(
        `The blank site does not load: ${p.loaded.problems[0]!.message}`,
      )
    return `${JSON.stringify(authoringSchema(p.registry), null, 2)}\n`
  } finally {
    await rm(tmp, { recursive: true, force: true })
  }
}

/** Writes a new site into `dir`: the blank site, a package.json, a .gitignore, a .gitattributes and culm.schema.json. Installs nothing. */
export async function init(
  dir: string,
  options: {
    from?: string
    /** @internal A test acts here as another writer, after the emptiness check. */
    afterCheck?: () => Promise<void>
    /** @internal A test edits `file` here, or throws to fail the init after it. */
    afterWrite?: (file: string) => Promise<void>
  } = {},
): Promise<
  | { ok: true; files: string[]; notice?: string }
  | { ok: false; problems: Problem[] }
> {
  const target = resolve(dir)
  let found: string[] = []
  try {
    found = await readdir(target)
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT')
      return refuse(`${target} cannot be used as a folder for a new site.`)
  }
  // what `npm install` of Culm leaves in an empty folder
  const others = found.filter(
    f => !['package.json', 'package-lock.json', 'node_modules'].includes(f),
  )
  const kept = found.includes('package.json')
  if (others.length) {
    const shown = found.sort().slice(0, 5).join(', ')
    return refuse(
      `${target} is not empty (it holds ${shown}${found.length > 5 ? ', ...' : ''}). Run culm init in a new or empty folder.`,
    )
  }
  await options.afterCheck?.()

  const version: string = JSON.parse(
    await readFile(new URL('../../package.json', import.meta.url), 'utf8'),
  ).version
  const dependencies: Record<string, string> = {}
  if (options.from === undefined)
    for (const n of PACKAGES) dependencies[`@culmjs/${n}`] = version
  else {
    const from = resolve(options.from)
    const names = await readdir(from).catch(() => [] as string[])
    for (const n of PACKAGES) {
      const prefix = `culmjs-${n}-`
      const tar = names
        .filter(f => f.startsWith(prefix) && f.endsWith('.tgz'))
        .sort((a, b) => compareTarballs(a, b, prefix))[0]
      if (!tar)
        return refuse(
          `${from} holds no tarball for @culmjs/${n} (culmjs-${n}-*.tgz).`,
        )
      dependencies[`@culmjs/${n}`] = `file:${join(from, tar)}`
    }
  }

  // init removes on failure only the files it made (written exclusively, still unchanged) and the folders it made, if empty
  const created = new Map<string, string>()
  const madeDirs: string[] = []
  const mkdirs = async (d: string) => {
    const first = await mkdir(d, { recursive: true })
    if (first === undefined) return
    // On Windows mkdir can return a namespaced path. Track only a confirmed
    // chain of new folders, and never walk beyond the root.
    const chain: string[] = []
    for (let p = d; p !== dirname(p); p = dirname(p)) {
      chain.push(p)
      if (toNamespacedPath(p) === toNamespacedPath(first)) {
        madeDirs.push(...chain)
        break
      }
    }
  }
  /** Removes a file init made, only while `ours` says it still holds init's text. It is moved aside first, so a save to its name after that makes a new file, which stays. */
  const unmake = async (path: string, ours: (now: string) => boolean) => {
    // a folder or link someone put in its place is theirs: it stays where it is
    if (!(await lstat(path).catch(() => undefined))?.isFile()) return
    const aside = `${path}.culm-init-${randomUUID()}`
    try {
      await rename(path, aside)
    } catch {
      return
    }
    const now = await readFile(aside, 'utf8').catch(() => undefined)
    if (now !== undefined && ours(now))
      return void (await rm(aside, { force: true }).catch(() => {}))
    // edited before it was moved aside: put it back, unless a new file took its name (then the edit stays under the aside name)
    await link(aside, path).then(
      () => rm(aside, { force: true }),
      () => {},
    )
  }
  const put = async (file: string, text: string) => {
    const path = join(target, file)
    await mkdirs(dirname(path))
    // the exclusive open makes the file init's; a write that then fails leaves a prefix of its text, removed here
    const fh = await open(path, 'wx')
    try {
      await fh.writeFile(text)
      await fh.close()
    } catch (e) {
      await fh.close().catch(() => {})
      await unmake(path, now => text.startsWith(now))
      throw e
    }
    created.set(path, text)
    await options.afterWrite?.(file)
  }
  try {
    const schema = await schemaFor()
    await mkdirs(target)
    // culm.json goes first: of two inits racing on one folder, only the one that creates it writes anything more
    for (const [file, text] of Object.entries(BLANK_SITE)) await put(file, text)
    const name =
      basename(target)
        .toLowerCase()
        .replace(/[^a-z0-9._-]+/g, '-')
        .replace(/^[._-]+/, '') || 'my-site'
    if (!kept)
      await put(
        'package.json',
        `${JSON.stringify(
          {
            name,
            private: true,
            type: 'module',
            scripts: {
              dev: 'culm dev',
              build: 'culm build',
              check: 'culm check',
              mcp: 'culm mcp',
            },
            dependencies,
          },
          null,
          2,
        )}\n`,
      )
    await put('.gitignore', 'node_modules\ndist\n.dist-build-*\n.culm/\n')
    // an approval is of a package's bytes, so git must not convert its line endings on a checkout (core.autocrlf)
    await put('.gitattributes', 'packages/** -text\n')
    await put('culm.schema.json', schema)
    const files = (
      await readdir(target, { recursive: true, withFileTypes: true })
    )
      .filter(e => e.isFile())
      .map(e => join(e.parentPath, e.name).slice(target.length + 1))
      .filter(f => created.has(join(target, f)))
      .map(f => f.split(sep).join('/'))
      .sort()
    return {
      ok: true,
      files,
      ...(kept
        ? {
            notice: `package.json was here and is as it was. It needs "type": "module" and the dependencies ${Object.entries(
              dependencies,
            )
              .map(([n, v]) => `"${n}": "${v}"`)
              .join(
                ' and ',
              )}; the commands are culm dev, culm build, culm check and culm mcp.`,
          }
        : {}),
    }
  } catch (e) {
    for (const [path, text] of created) await unmake(path, now => now === text)
    for (const d of madeDirs.sort((a, b) => b.length - a.length))
      await rmdir(d).catch(() => {})
    // another writer made a name init wanted: the folder was not empty after all
    if ((e as NodeJS.ErrnoException).code === 'EEXIST')
      return refuse(
        `Something else wrote ${(e as NodeJS.ErrnoException).path} while culm init ran. Run culm init in a new or empty folder.`,
      )
    throw e
  }
}
