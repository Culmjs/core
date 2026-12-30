import { randomBytes, randomUUID } from 'node:crypto'
import {
  link,
  mkdir,
  readFile,
  realpath,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { inside } from './files.ts'

/**
 * The key this account signs with what Culm keeps in a project and trusts later (kept pages, the journal of a write), made at the first
 * use, in `~/.cache/culm/`: never in the project, whose files may come from somebody else. Undefined when the home folder cannot be
 * written, or is the project or lies in it.
 */
export async function signingKey(project: string): Promise<string | undefined> {
  try {
    const home = await realpath(homedir())
    const root = await realpath(project)
    if (home === root || inside(root, home)) return undefined
    const file = join(home, '.cache', 'culm', 'pages.key')
    const held = async () => {
      const text = await readFile(file, 'utf8').catch(() => '')
      return /^[0-9a-f]{64}$/.test(text) ? text : undefined
    }
    const had = await held()
    if (had) return had
    await mkdir(dirname(file), { recursive: true })
    const key = randomBytes(32).toString('hex')
    const tmp = `${file}.${randomUUID()}`
    try {
      await writeFile(tmp, key, { flag: 'wx', mode: 0o600 })
      try {
        // of two processes that start at once the first makes the key: what it has signed stays good
        await link(tmp, file)
      } catch {
        const theirs = await held()
        if (theirs) return theirs
        // a damaged file, or a disk with no such links
        await rename(tmp, file)
      }
    } finally {
      await rm(tmp, { force: true })
    }
    return key
  } catch {
    return undefined
  }
}
