import { lstat } from 'node:fs/promises'
import { join } from 'node:path'
import type { Located } from './plugins.ts'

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
const FILES = ['head', 'journal.json', 'lock', 'lock.takeover']

/**
 * Why `.culm/` may not be used: it, or a folder or file Culm keeps in it, is a link or is of another kind. A site folder may come from
 * somebody else, and Culm reads, writes and deletes by fixed names in there. Asked before anything in `.culm/` is touched.
 */
export async function linkedHistory(dir: string): Promise<Located | undefined> {
  const no = (file: string, kind: string): Located => ({
    code: 'POLICY_VIOLATION',
    message: `${file} is a symbolic link or is not a ${kind}, and Culm reads, writes and deletes nothing through one. Delete it, or put a real ${kind} in its place, then run this again.`,
    file,
  })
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
