import { createHash } from 'node:crypto'
import { lstat, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import type { DataSource, Problem, Registry } from '@culmjs/core'
import type { Data } from '@culmjs/core/data'
import { drawing } from './drawing.ts'
import { readPackages } from '../packages/read.ts'
import { loadFiles, readFolder } from './load.ts'
import { loadPlugins } from './plugins.ts'
import { stamp, withFolderLock, writeAtomic } from './store.ts'

const DATA = /^data\/[\w-]{1,64}\.json$/
const SVG = /^assets\/(?:[\w-]{1,64}\/){0,3}[\w-]{1,64}\.svg$/
/** Written by `culm add icon` and by generated pictures; a disk may take these names in any case. */
const HELD = /^assets\/(?:icons|gen)\//i
export const FILE_CHARS = 65_536
/** A replaced text up to this long is in the reply too. */
const SAID = 4000
/** Where the file a write replaces is kept, under the name `<path>.<sha256>`. */
const KEPT = '.culm/replaced'

const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex')

export type FileWritten =
  | {
      ok: true
      file: { path: string; sha256: string | null; bytes: number }
      replaced?: { sha256: string; kept: string; text?: string }
      /** The text files of the folder as they were before this write and as they are after it. */
      stamps: { before: string; after: string }
      /** What a data file now declares. */
      source?: DataSource
      /** The rows the pages were drawn with before a data file changed, and are now. */
      data?: { before: Data; after: Data }
    }
  | { ok: false; problems: Problem[] }

/**
 * Writes one file an agent sends, `data/<name>.json` or `assets/…/<name>.svg`, or deletes it (`text: null`). The history of the folder
 * does not cover these files, so a file that is there is replaced only by the one who knows its SHA-256, and a copy of it is kept.
 */
export async function writeFolderFile(
  dir: string,
  registry: Registry,
  op: { path: string; text: string | null; replaces?: string },
): Promise<FileWritten> {
  const { path, replaces } = op
  const no = (message: string): FileWritten => ({
    ok: false,
    problems: [{ code: 'INVALID_OPERATION', message, path: 'ops' } as Problem],
  })
  const data = DATA.test(path)
  if ((!data && !SVG.test(path)) || HELD.test(path))
    return no(
      'file writes data/<name>.json and assets/<name>.svg. Put other files in the folder by hand.',
    )
  let { text } = op
  // a copy kept here was a file of the site before an agent wrote over it, so it goes back as it was
  const back =
    text !== null &&
    (await readFile(join(dir, `${KEPT}/${path}.${sha(text)}`), 'utf8').catch(
      () => undefined,
    )) === text
  if (text !== null && !data && !back) {
    const d = drawing(text)
    if ('bad' in d)
      return no(`${path} holds ${d.bad}. An SVG written here may only draw.`)
    text = d.svg
  }
  return withFolderLock(dir, async () => {
    let at = dir
    for (const part of dirname(path).split('/')) {
      at = join(at, part)
      const s = await lstat(at).catch(() => undefined)
      if (s && !s.isDirectory())
        return no(
          `${path} is under a folder that is a symbolic link, and nothing is written through one. Make it a real folder.`,
        )
    }
    const abs = join(dir, path)
    const there = await lstat(abs).catch(() => undefined)
    if (there && !there.isFile())
      return no(`${path} is not a plain file, and nothing is written over it.`)
    const old = there ? await readFile(abs) : undefined
    const was = old && sha(old)
    if (!old && text === null) return no(`${path} is not in the folder.`)
    const same = text !== null && was === sha(text)
    if (was && !same && replaces !== was)
      return no(
        replaces === undefined
          ? `${path} exists. Send its sha256 as replaces to write over it: ${was}.`
          : `${path} has changed since you read it. Its sha256 is now ${was}.`,
      )
    if (!was && replaces !== undefined)
      return no(`${path} is not in the folder. Leave replaces out to write it.`)

    const scan = await readFolder(dir)
    if (scan.unreadable) return { ok: false, problems: [scan.unreadable] }
    const before = await loadFiles(scan.files, registry, {}, scan.refused)
    let after = before
    let source: DataSource | undefined
    if (data && !same) {
      const next = new Map(scan.files)
      if (text === null) next.delete(path)
      else next.set(path, text)
      // read as a new session would, so its fields and the blocks that name it are checked too
      const p = await loadPlugins(dir, next, await readPackages(dir))
      after = await loadFiles(
        next,
        p.registry,
        { alreadyReported: true },
        scan.refused,
      )
      const problems = [...p.problems, ...after.problems]
      if (problems.length) return { ok: false, problems }
      source = p.registry.source(basename(path, '.json'))
    }
    const kept = `${KEPT}/${path}.${was}`
    if (old && !same) {
      // shortcut: copies are never pruned, add a limit when a folder holds too many
      await mkdir(dirname(join(dir, kept)), { recursive: true })
      await writeFile(join(dir, kept), old)
    }
    if (text === null) await rm(abs)
    else if (!same) await writeAtomic(dir, path, text)
    const oldText = old?.toString('utf8')
    return {
      ok: true,
      file: {
        path,
        sha256: text === null ? null : sha(text),
        bytes: text === null ? 0 : Buffer.byteLength(text),
      },
      ...(old && !same
        ? {
            replaced: {
              sha256: was!,
              kept,
              ...(oldText!.length <= SAID ? { text: oldText } : {}),
            },
          }
        : {}),
      ...(source ? { source } : {}),
      ...(after === before
        ? {}
        : { data: { before: before.data, after: after.data } }),
      stamps: { before: stamp(before.files), after: stamp(after.files) },
    }
  })
}
