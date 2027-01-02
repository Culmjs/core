import { createHash, randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import {
  copyFile,
  link,
  lstat,
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
} from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import type { DataSource, Problem, Registry } from '@culmjs/core'
import { rowPages, type Data } from '@culmjs/core/data'
import { drawing } from './drawing.ts'
import { readPackages } from '../packages/read.ts'
import { isObj } from '../shared.ts'
import { parseFile } from './jsonc.ts'
import { linkedFolder, linkedHistory, NO_LINK, notPlain } from './links.ts'
import { loadFiles, readFolder, type Loaded } from './load.ts'
import { loadPlugins } from './plugins.ts'
import { stamp, withFolderLock, writeAtomic } from './store.ts'

const DATA = /^data\/[\w-]{1,64}\.json$/
const SVG = /^assets\/(?:[\w-]{1,64}\/){0,3}[\w-]{1,64}\.svg$/
/** Written by `culm add icon` and by generated pictures; a disk may take these names in any case. */
const HELD = /^assets\/(?:icons|gen)\//i
/** Names Windows gives to devices, and the one a JavaScript object takes for its prototype. */
const NO_NAME = /(?:^|\/)(?:con|prn|aux|nul|com\d|lpt\d|__proto__)(?=[./])/i
export const FILE_CHARS = 65_536
/** A replaced text up to this long is in the reply too. */
const SAID = 4000
/** Where the file a write replaces is kept, under the name `<path>.<sha256>`. */
const KEPT = '.culm/replaced'

/** The copies kept of the `.json` files of a folder, the newest first. */
export async function keptFiles(dir: string, folder: string) {
  const at = `${KEPT}/${folder}`
  if (await linkedFolder(dir, at)) return []
  const names = await readdir(join(dir, at)).catch(() => [] as string[])
  const all = await Promise.all(
    names.map(async n => ({
      name: /^([\w-]+)\.json\.[0-9a-f]{64}$/.exec(n)?.[1] ?? '',
      kept: `${at}/${n}`,
      time:
        (await lstat(join(dir, at, n)).catch(() => undefined))?.mtimeMs ?? 0,
    })),
  )
  return all.filter(k => k.name).sort((a, b) => b.time - a.time)
}

/** The file at `abs`, or undefined when there is none; a link or a folder is `odd`. */
async function look(abs: string): Promise<Buffer | 'odd' | undefined> {
  const s = await lstat(abs).catch(() => undefined)
  if (!s) return undefined
  return s.isFile() ? readFile(abs, { flag: NO_LINK }) : 'odd'
}

/** Gives the file `from` the name `to` as well, all of it at once, where nothing has that name; a disk with no such links takes a copy. */
const place = (from: string, to: string) =>
  link(from, to).catch((e: NodeJS.ErrnoException) => {
    if (e.code === 'EEXIST') throw e
    return copyFile(from, to, constants.COPYFILE_EXCL)
  })

/** The name on disk of the first part of `path` that is there in other letters: a Mac or Windows takes `data/Menu.json` for `data/menu.json`, and the site reads names letter by letter. */
async function otherLetters(dir: string, path: string) {
  let at = ''
  for (const part of path.split('/')) {
    const names = await readdir(join(dir, at)).catch(() => [] as string[])
    const next = at ? `${at}/${part}` : part
    if (!names.includes(part)) {
      const near = names.find(n => n.toUpperCase() === part.toUpperCase())
      if (near !== undefined) return at ? `${at}/${near}` : near
      return (await lstat(join(dir, next)).catch(() => undefined))
        ? next
        : undefined
    }
    at = next
  }
  return undefined
}

/** The pages made from rows, by address, and what is wrong with the rows they are made from. */
function madePages({ doc, data }: Loaded) {
  const made = doc ? rowPages(doc, data.rows) : { doc, problems: [] }
  const pages = (made.doc?.pages ?? []).filter(p => p.on && 'row' in p)
  return { slugs: pages.map(p => p.slug), problems: made.problems }
}

const sample = (all: string[]) =>
  `${all.slice(0, 5).join(', ')}${all.length > 5 ? ` and ${all.length - 5} more` : ''}`

/** Where the site names a file under assets/: a file id, with or without its folder, in the pages, the rows or culm.json. */
function namedIn(path: string, { doc, data, files }: Loaded): string[] {
  const ids = [path, path.slice('assets/'.length)].map(s => JSON.stringify(s))
  const holds = (v: unknown) => {
    const text = JSON.stringify(v) ?? ''
    return ids.some(id => text.includes(id))
  }
  const own = files.find(f => f.path === 'culm.json')
  const config = own && parseFile(own.text).value
  const { pages = [], ...site } = doc ?? {}
  return [
    ...(isObj(config) && holds(config.favicon)
      ? ['the favicon of culm.json']
      : []),
    ...pages.filter(holds).map(p => `the page "${p.id}"`),
    ...(holds(site) ? ['what the pages share'] : []),
    ...Object.entries(data.rows)
      .filter(([, rows]) => holds(rows))
      .map(([name]) => `data/${name}.json`),
  ]
}

const sha = (b: Uint8Array | string) =>
  createHash('sha256').update(b).digest('hex')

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
      /** What the site loses by this write, one sentence each. */
      said: { message: string }[]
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
  if (NO_NAME.test(path))
    return no(
      `${path} has a name that Windows or JavaScript keeps for itself. Give it another name.`,
    )
  // .culm/ may come with the folder, from somebody else: nothing is read or written through a link there
  const linked = await linkedHistory(dir)
  if (linked) return { ok: false, problems: [linked] }
  let { text } = op
  // a copy kept here was a file of the site before an agent wrote over it, so it goes back as it was
  const kept0 = text === null ? undefined : `${KEPT}/${path}.${sha(text)}`
  const back =
    kept0 !== undefined &&
    !(await linkedFolder(dir, dirname(kept0))) &&
    (await look(join(dir, kept0)).catch(() => undefined))?.toString('utf8') ===
      text
  if (text !== null && !data && !back) {
    const d = drawing(text)
    if ('bad' in d)
      return no(`${path} holds ${d.bad}. An SVG written here may only draw.`)
    text = d.svg
  }
  const missing = `${path} is not in the folder.`
  const changed = (now: Buffer | undefined) =>
    no(
      now
        ? `${path} has changed since you read it. Its sha256 is now ${sha(now)}.`
        : missing,
    )
  const exists = (now: Buffer) =>
    no(
      `${path} exists. Send its sha256 as replaces to write over it: ${sha(now)}.`,
    )
  const odd = () =>
    no(`${path} is not a plain file, and nothing is written over it.`)
  const through = () =>
    no(
      `${path} is under a folder that is a symbolic link, and nothing is written through one. Make it a real folder.`,
    )
  return withFolderLock(dir, async (): Promise<FileWritten> => {
    if (await linkedFolder(dir, dirname(path))) return through()
    const near = await otherLetters(dir, path)
    if (near !== undefined)
      return no(
        `${path} is not written: the folder has ${near}, which is the same name on a Mac and on Windows. Use that name, or another one.`,
      )
    const abs = join(dir, path)
    const old = await look(abs)
    if (old === 'odd') return odd()
    const was = old && sha(old)
    if (!old && text === null) return no(missing)
    const same = text !== null && was === sha(text)
    if (old && !same && replaces !== was)
      return replaces === undefined ? exists(old) : changed(old)
    if (!old && replaces !== undefined)
      return no(`${missing} Leave replaces out to write it.`)

    const scan = await readFolder(dir)
    if (scan.unreadable) return { ok: false, problems: [scan.unreadable] }
    const before = await loadFiles(scan.files, registry, {}, scan.refused)
    let after = before
    let source: DataSource | undefined
    const said: { message: string }[] = []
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
        // what was wrong with the old file goes with it
        new Map([...scan.refused].filter(([file]) => file !== path)),
      )
      // the pages made from rows; what was wrong with them before is not this write's, or two broken files could not be put right
      const [had, has] = [madePages(before), madePages(after)]
      // without the numbers of rows: one put in front moves them all
      const which = (x: Problem) => x.message.replace(/\brow \d+/gi, 'row')
      const known = new Set(had.problems.map(which))
      const problems = [
        ...p.problems,
        ...after.problems,
        ...has.problems.filter(x => !known.has(which(x))),
      ]
      if (problems.length) return { ok: false, problems }
      if (has.problems.length)
        said.push({
          message: `culm build still stops, as before this write: ${has.problems[0]!.message}`,
        })
      source = p.registry.source(basename(path, '.json'))
      const still = new Set(has.slugs)
      const gone = had.slugs.filter(s => !still.has(s))
      if (gone.length)
        said.push({
          message: `${gone.length === 1 ? '1 page made from a row is' : `${gone.length} pages made from rows are`} gone: ${sample(gone)}.`,
        })
    }
    if (!data && text === null) {
      const at = namedIn(path, before)
      if (at.length)
        said.push({
          message: `${path} is still named by ${sample(at)}, so culm build stops until it is back or no longer named.`,
        })
    }
    const kept = `${KEPT}/${path}.${was}`
    const barred = old && !same && (await linkedFolder(dir, dirname(kept)))
    if (barred)
      return { ok: false, problems: [await notPlain(dir, barred, 'folder')] }
    if (!same) {
      const staged = `.culm/tmp/${randomUUID()}`
      const hold = join(dir, `${staged}.old`)
      // whether `hold` may be the only copy of a save by hand
      let keep = false
      // A save we tell a person to recover must survive the next sweep of <uuid>.old.
      const save = async () => {
        const saved = `${staged}.saved.old`
        return rename(hold, join(dir, saved)).then(
          () => saved,
          () => `${staged}.old`,
        )
      }
      const twice = async () =>
        no(
          `${path} was changed by hand more than once at this moment. The folder has the last change, and ${await save()} holds the save before it.`,
        )
      try {
        // all that takes time comes first, so that nearly nothing is between the last look at the file and the write
        if (text !== null) await writeAtomic(dir, staged, text)
        // shortcut: copies are never pruned, add a limit when a folder holds too many
        if (old) await writeAtomic(dir, kept, old)
        else await mkdir(dirname(abs), { recursive: true })
        if (await linkedFolder(dir, dirname(path))) return through()
        // shortcut: a save that puts a new file in this place just before the rename over it is still lost, since a rename cannot compare and swap
        const now = await look(abs)
        if (now === 'odd') return odd()
        if (old ? !now?.equals(old) : now)
          return old ? changed(now) : exists(now!)
        if (text === null) {
          // moved away first and looked at there, so a save that came between is put back and not deleted
          await mkdir(dirname(hold), { recursive: true })
          await rename(abs, hold)
          keep = true
          const moved = await look(hold)
          if (moved === 'odd') {
            await rename(hold, abs)
            keep = false
            return odd()
          }
          if (!moved?.equals(old!)) {
            // the same file again, not a copy: an editor that has it open goes on writing to it
            await place(hold, abs)
            keep = false
            return changed(moved)
          }
          keep = false
        } else if (old) {
          // a second name for the old file: a save into it after the last look is still found there, and is put back
          await link(abs, hold).catch(() => {})
          await rename(join(dir, staged), abs)
          keep = true
          const late = await look(hold)
          if (late instanceof Buffer && !late.equals(old)) {
            const top = await look(abs)
            // a second save, into the new file, is the later one
            if (!(top instanceof Buffer) || sha(top) !== sha(text))
              return twice()
            await rename(hold, abs)
            keep = false
            return changed(late)
          }
          keep = false
        } else await place(join(dir, staged), abs)
      } catch (e) {
        if (!keep) throw e
        if ((e as NodeJS.ErrnoException).code === 'EEXIST') return twice()
        return no(
          `${path} was ${text === null ? 'taken out of the folder' : 'written'}, but the file as it was at that moment could not be looked at or put back, and may hold a save by hand. It is ${await save()} now: a person looks at it.`,
        )
      } finally {
        for (const f of keep ? [join(dir, staged)] : [join(dir, staged), hold])
          await rm(f, { force: true }).catch(() => {})
      }
    }
    const oldText = old?.toString('utf8')
    if (old && !same && oldText!.length > FILE_CHARS)
      said.push({
        message: `The old file is over ${FILE_CHARS} characters, so file cannot put it back: a person copies ${kept} over the new one.`,
      })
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
              // only when these words are the file, byte for byte
              ...(oldText!.length <= SAID && Buffer.from(oldText!).equals(old)
                ? { text: oldText }
                : {}),
            },
          }
        : {}),
      ...(source ? { source } : {}),
      ...(after === before
        ? {}
        : { data: { before: before.data, after: after.data } }),
      stamps: { before: stamp(before.files), after: stamp(after.files) },
      said,
    }
  }).catch((e: NodeJS.ErrnoException) => {
    if (e.code === undefined) throw e
    // the message of the system names the whole path on this computer, and the caller may be on another
    return no(
      e.code === 'EEXIST'
        ? `${path} was made by somebody else at this moment. Read it, then write again.`
        : `${path} was not written: the folder gave ${e.code}.`,
    )
  })
}

/** Why a render may not write its picture at `path`, a path in the site folder, or undefined. */
export async function pictureRefused(
  dir: string,
  path: string,
): Promise<Problem | undefined> {
  const no = (message: string): Problem => ({
    code: 'POLICY_VIOLATION',
    message,
    path: 'out',
  })
  if (HELD.test(path.toUpperCase().toLowerCase()))
    return no(
      'out may not be in assets/icons/ or assets/gen/: they hold what culm add icon and generated pictures write. Choose another folder.',
    )
  if (NO_NAME.test(path))
    return no(
      `${path} has a name that Windows or JavaScript keeps for itself. Give it another name.`,
    )
  const linked =
    (await linkedHistory(dir)) ??
    ((await linkedFolder(dir, dirname(path)))
      ? no(
          `${path} is under a folder that is a symbolic link or a file, and nothing is written through one. Choose a real folder.`,
        )
      : undefined)
  if (linked) return linked
  const s = await lstat(join(dir, path)).catch(() => undefined)
  return s && !s.isFile()
    ? no(`${path} is not a plain file, and nothing is written over it.`)
    : undefined
}

/**
 * Writes a rendered picture at `path` by the rules of `writeFolderFile`: under the lock, through no link, and with a copy kept of the
 * file it replaces, unless that is what the last render wrote there: its hash lies beside the copies, as `<path>.drawn`.
 */
export async function writePicture(
  dir: string,
  path: string,
  bytes: Uint8Array,
): Promise<{ ok: true; kept?: string } | { ok: false; problem: Problem }> {
  const early = await pictureRefused(dir, path)
  if (early) return { ok: false, problem: early }
  return withFolderLock(dir, async () => {
    const abs = join(dir, path)
    const old = await look(abs)
    const drawn = `${KEPT}/${path}.drawn`
    const staged = `.culm/tmp/${randomUUID()}`
    try {
      await writeAtomic(dir, staged, bytes)
      let kept: string | undefined
      if (old instanceof Buffer) {
        const was = sha(old)
        const last = String(await look(join(dir, drawn)).catch(() => ''))
        if (was !== sha(bytes) && was !== last) {
          kept = `${KEPT}/${path}.${was}`
          await writeAtomic(dir, kept, old)
        }
      } else await mkdir(dirname(abs), { recursive: true })
      const problem = await pictureRefused(dir, path)
      if (problem) return { ok: false, problem }
      // shortcut: a save between this look and the rename is lost, since a rename cannot compare and swap
      const now = await look(abs)
      if (old instanceof Buffer ? !(now as Buffer)?.equals?.(old) : now)
        return {
          ok: false,
          problem: {
            code: 'REVISION_CONFLICT',
            message: `${path} was changed by somebody else at this moment, and was not written over. Render again.`,
            path: 'out',
          },
        }
      await rename(join(dir, staged), abs)
      // with no record the next render keeps one copy more
      await writeAtomic(dir, drawn, sha(bytes)).catch(() => {})
      return { ok: true, ...(kept ? { kept } : {}) }
    } finally {
      await rm(join(dir, staged), { force: true }).catch(() => {})
    }
  })
}
