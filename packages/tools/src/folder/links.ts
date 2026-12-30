import { constants } from 'node:fs'
import { lstat } from 'node:fs/promises'
import { join } from 'node:path'
import type { Located } from './plugins.ts'

/** The flag to open a file that was just seen to be a plain one: a link put there since is not followed. Windows has no such flag, and 0 is none. */
export const NO_LINK = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0)

/**
 * The first folder of the relative path `rel` (`/` separators, a folder itself) that is there and is not a real folder: a symbolic
 * link, wherever it points, or a file. Undefined when each is a real folder or is not there yet. `dir` itself is not looked at: a
 * person may reach the site through a link.
 */
export async function linkedFolder(
  dir: string,
  rel: string,
): Promise<string | undefined> {
  let at = ''
  for (const part of rel.split('/')) {
    if (part === '.' || part === '') continue
    at = at ? `${at}/${part}` : part
    const s = await lstat(join(dir, at)).catch(() => undefined)
    if (!s) return undefined
    if (!s.isDirectory()) return at
  }
  return undefined
}

const FOLDERS = ['revisions', 'blobs', 'tmp', 'replaced']
const KEPT =
  'The edit history cannot be read without what it leads to: if you made the link yourself, move that here in its place.'
/** What goes with a link that is removed. */
const LOST: Record<string, string> = {
  '.culm':
    'The edit history it leads to is then no longer used and a new one starts; if you made the link yourself and want to keep the history, move the folder it leads to here in its place.',
  '.culm/revisions': KEPT,
  '.culm/blobs': KEPT,
  '.culm/head': KEPT,
  '.culm/replaced':
    'The copies of replaced files it leads to are then no longer in the site; if you made the link yourself, move that folder here in its place.',
}
const FILES = ['head', 'journal.json', 'lock', 'lock.takeover']

/** What is wrong with `file`, a name in `.culm/` that is a link or is not a `kind`, and how to remove a link without what it leads to. */
export async function notPlain(
  dir: string,
  file: string,
  kind: string,
): Promise<Located> {
  const link = (
    await lstat(join(dir, file)).catch(() => undefined)
  )?.isSymbolicLink()
  // no slash at the end: with one, a recursive removal empties the folder the link leads to
  return {
    code: 'POLICY_VIOLATION',
    message: link
      ? `${file} is a symbolic link, and Culm does not use its history through a link, as it could lead to files outside the site. Remove only the link: "rm ${file}", with no slash at the end. ${LOST[file.replace(/^(\.culm\/replaced)\/.*/, '$1')] ?? 'No history is lost with it.'}`
      : `${file} is not a ${kind}, and Culm needs that name for a ${kind} of its own. Move it out of the site or give it another name.`,
    file,
  }
}

/**
 * Why `.culm/` may not be used: it, or a folder or file Culm keeps in it, is a link or is of another kind. A site folder may come from
 * somebody else, and Culm reads, writes and deletes by fixed names in there. Asked before anything in `.culm/` is touched.
 */
export async function linkedHistory(dir: string): Promise<Located | undefined> {
  const no = (file: string, kind: string) => notPlain(dir, file, kind)
  for (const name of FOLDERS) {
    const at = await linkedFolder(dir, `.culm/${name}`)
    if (at) return no(at, 'folder')
  }
  for (const name of FILES) {
    const s = await lstat(join(dir, '.culm', name)).catch(() => undefined)
    if (s && !s.isFile()) return no(`.culm/${name}`, 'file')
  }
  return undefined
}

/** `linkedHistory` for a writer that has no reply to put a problem in. */
export async function refuseLinkedHistory(dir: string): Promise<void> {
  const linked = await linkedHistory(dir)
  if (linked) throw new Error(linked.message)
}
