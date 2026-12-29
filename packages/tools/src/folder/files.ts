import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { lstat, readdir, readFile, realpath, stat } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import {
  basename,
  dirname,
  extname,
  isAbsolute,
  join,
  posix,
  relative,
  resolve,
  sep,
} from 'node:path'
import { MIME } from '../shared.ts'
import { imageSize } from './imageSize.ts'

/** True when `real` is a path strictly inside `root` (both real paths). */
export const inside = (root: string, real: string) => {
  const r = relative(root, real)
  return r !== '' && !(r === '..' || r.startsWith(`..${sep}`) || isAbsolute(r))
}

const PROMPT = /^assets\/gen\/[^/]+\.json$/i
const posixPath = (root: string, abs: string) =>
  relative(root, abs).split(sep).join('/')

/** True for a name in assets/ or fonts/ that is no part of the site: a dotfile, one in a dot folder, and the prompt kept beside a generated picture. */
const notServed = (root: string, abs: string) => {
  const rel = posixPath(root, abs)
  return /^(assets|fonts)\/(.*\/)?\./i.test(rel) || PROMPT.test(rel)
}

/**
 * True for a real file that no other name makes part of the site, be it a link or another spelling of an address: a dotfile, a prompt, and what
 * is in a dot folder, but for a picture, a font or a video there by its own ending, which is published by the name a link gives it.
 */
const secret = (root: string, real: string) =>
  notServed(root, real) &&
  (basename(real).startsWith('.') ||
    !/^(image|font|video)\//.test(MIME[extname(real).toLowerCase()] ?? ''))

/** Project-relative path (`/` separators) to its real path, and to the reason a link was refused. */
export type Walked = {
  files: Map<string, string>
  refused: Map<string, string>
}

/**
 * The one reader of project files. Lists the regular files under `roots` (files or folders of the project), following nothing whose
 * real path leaves the project root: such a link is listed in `refused` (not read), and a link inside the project to a file counts
 * as that file. A link to a folder is skipped (everywhere: here, in `resolveFile`, in dev and in measure). `keep` filters by
 * project-relative path. With `own`, a file below a root is used only when its real path is inside the real path of that same root
 * folder (`assets/`, `fonts/`); a link to another project file, or to one of them that is not served, is refused. A folder that cannot be read is refused.
 */
export async function walkFiles(
  dir: string,
  roots: string[],
  keep: (rel: string) => boolean = () => true,
  own = false,
): Promise<Walked> {
  const root = await realpath(dir)
  const files = new Map<string, string>()
  const refused = new Map<string, string>()
  const one = async (rel: string): Promise<void> => {
    const abs = join(dir, rel)
    let info
    try {
      info = await lstat(abs)
    } catch {
      return
    }
    if (info.isSymbolicLink()) {
      let real: string
      try {
        real = await realpath(abs)
      } catch {
        refused.set(rel, 'its target cannot be read')
        return
      }
      const top = rel.split('/')[0]!
      // the root itself may point anywhere inside the project (and is then skipped as a folder link); a file below it stays in it
      const limit =
        own && rel !== top
          ? await realpath(join(dir, top)).catch(() => '')
          : root
      if (!inside(limit || root, real)) {
        refused.set(
          rel,
          own && rel !== top && inside(root, real)
            ? `it is a symbolic link that leaves ${top}/`
            : 'it is a symbolic link that leaves the project',
        )
        return
      }
      if (own && !notServed(dir, abs) && secret(root, real)) {
        refused.set(
          rel,
          'it is a symbolic link to a file that is not published (a dotfile, a file in a dot folder that is no picture, font or video, or the prompt of a generated picture). Remove the link, or put a copy of the file there under an ordinary name',
        )
        return
      }
      if ((await stat(real)).isFile() && keep(rel)) files.set(rel, real)
      return
    }
    if (info.isDirectory()) {
      let names: string[]
      try {
        names = (await readdir(abs)).sort()
      } catch {
        refused.set(rel, 'it cannot be read')
        return
      }
      for (const name of names) await one(posix.join(rel, name))
    } else if (info.isFile() && keep(rel)) files.set(rel, abs)
  }
  for (const rel of roots) await one(rel)
  return { files, refused }
}

/** The SHA-256 of a file, read as a stream: a video is larger than one buffer holds. */
export const fileDigest = async (path: string) => {
  const hash = createHash('sha256')
  await pipeline(createReadStream(path), hash)
  return hash.digest('hex')
}

/** A project file with the SHA-256 of its bytes and, for a picture, its size. The size follows from the bytes, so no identity counts it. */
export type MediaFile = {
  path: string
  sha256: string
  width?: number
  height?: number
}

/** Every file under assets/ and fonts/ that the site may serve, with the SHA-256 of its bytes (and a picture's size), in path order; the links refused. */
export async function media(dir: string) {
  const { files, refused } = await walkFiles(
    dir,
    ['fonts', 'assets'],
    rel => !notServed(dir, join(dir, rel)),
    true,
  )
  // one at a time: each digest holds an open file
  const hashes: MediaFile[] = []
  for (const [path, real] of [...files].sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0,
  ))
    hashes.push({
      path,
      sha256: await fileDigest(real),
      ...(await imageSize(real)),
    })
  return { files, refused, hashes }
}

/**
 * The real path of `rest` under the project folder `base` (`assets`, `fonts`), or undefined. The lexical path stays inside `base`;
 * the real path must be a regular file inside the real `base` folder, with no folder link on the way, and neither may be one that is not served. Checked on every call: a link can change while a server runs.
 */
export async function resolveFile(
  dir: string,
  base: string,
  rest: string,
): Promise<string | undefined> {
  try {
    const from = resolve(dir, base)
    const abs = resolve(from, rest)
    if (!inside(from, abs) || notServed(resolve(dir), abs)) return undefined
    // the folder itself and every folder on the way are real folders (a folder link is skipped, as the walker skips it)
    const realFrom = join(await realpath(dir), base)
    if ((await realpath(from)) !== realFrom) return undefined
    if (
      (await realpath(dirname(abs))) !==
      join(realFrom, relative(from, dirname(abs)))
    )
      return undefined
    const real = await realpath(abs)
    if (
      !inside(realFrom, real) ||
      secret(dirname(realFrom), real) ||
      !(await stat(real)).isFile()
    )
      return undefined
    return real
  } catch {
    return undefined
  }
}

/** The bytes of a project file `assets/…` or `fonts/…` by the rule of `resolveFile`, or undefined. */
export async function readAsset(dir: string, path: string) {
  const [base, ...rest] = path.split('/')
  if (base !== 'assets' && base !== 'fonts') return undefined
  const real = await resolveFile(dir, base, rest.join('/'))
  return real ? readFile(real).catch(() => undefined) : undefined
}

/** The text of a refusal, as the loader words it. */
export const refusal = (rel: string, why: string) => ({
  code: 'POLICY_VIOLATION' as const,
  message: `${rel} is refused: ${why}.`,
  file: rel,
  line: 1,
  column: 1,
})
