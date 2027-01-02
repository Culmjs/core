import { createHash, createHmac } from 'node:crypto'
import { existsSync, lstatSync, readFileSync } from 'node:fs'
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { KeptPage, PageReuse } from '@culmjs/core'
import { linkedFolder } from '../folder/links.ts'
import type { Project } from '../folder/project.ts'
import { signingKey } from '../folder/signingKey.ts'

const sha256 = (s: string | Buffer) =>
  createHash('sha256').update(s).digest('hex')

type Salted = {
  config: Pick<Project['config'], 'forms'>
  plugins: Pick<Project['plugins'], 'loaded'>
}
/** What culm.json gives the links, which are functions, and the code plug-ins with the code of each that is being written. */
const saltOf = (project: Salted) =>
  JSON.stringify([
    [...(project.config.forms ?? [])],
    project.plugins.loaded.map(p => [p.name, p.npmVersion, p.hash]),
  ])

/** The pages of the last build of one program, held in memory: it has loaded each listed plug-in once, so its code cannot change meanwhile. */
export function pagesInMemory(): (project: Salted) => PageReuse {
  let last = new Map<string, KeptPage>()
  let used = new Map<string, KeptPage>()
  return project => {
    // a build that stopped before its pages asked for none, and leaves the pages of the one before
    if (used.size) last = used
    used = new Map()
    return {
      salt: saltOf(project),
      get(key) {
        const page = last.get(key)
        if (page) used.set(key, page)
        return page
      },
      set: (key, page) => void used.set(key, page),
    }
  }
}

/** The code of core as one hash: two builds of Culm may have one version. */
export async function coreHash(
  root = dirname(fileURLToPath(import.meta.resolve('@culmjs/core'))),
): Promise<string> {
  const names = (await readdir(root, { recursive: true }))
    .filter(n => /\.[jt]s$/.test(n) && !n.endsWith('.d.ts'))
    .sort()
  const texts = await Promise.all(names.map(n => readFile(join(root, n))))
  return sha256(texts.map((t, i) => `${names[i]} ${sha256(t)}`).join('\n'))
}

/**
 * The pages of the last `culm build`, a file each in `node_modules/.cache/culm/pages/`. None for a project with no `node_modules`, or
 * with a code plug-in, whose code can change with no new version, or whose cache folder is or lies in a link (`node_modules` itself may
 * be one). Each file is signed with a key outside the project, so one that came with the folder, or from another computer, is a page to
 * compile, as is one that is missing or damaged.
 */
export async function pagesOnDisk(
  project: Project,
): Promise<(PageReuse & { keep(): Promise<void> }) | undefined> {
  const modules = join(project.dir, 'node_modules')
  if (project.plugins.loaded.length || !existsSync(modules)) return undefined
  if (await linkedFolder(modules, '.cache/culm/pages')) return undefined
  const secret = await signingKey(project.dir)
  if (!secret) return undefined
  // the name is signed too: a page moved to the name of another is not that page
  const sign = (key: string, body: string) =>
    createHmac('sha256', secret).update(`${key}\n${body}`).digest('hex')
  const dir = join(modules, '.cache', 'culm', 'pages')
  const used = new Set<string>()
  const made = new Map<string, KeptPage>()
  return {
    salt: `${saltOf(project)} ${await coreHash()}`,
    get(key) {
      try {
        const file = join(dir, `${key}.json`)
        if (!lstatSync(file).isFile()) return undefined
        const text = readFileSync(file, 'utf8')
        const at = text.indexOf('\n')
        const body = text.slice(at + 1)
        if (text.slice(0, at) !== sign(key, body)) return undefined
        const page = JSON.parse(body) as KeptPage
        used.add(`${key}.json`)
        return page
      } catch {
        return undefined
      }
    },
    set: (key, page) => void made.set(key, page),
    /** Writes the new pages and removes those this build did not use. A folder that cannot be written keeps nothing, and the build stands. */
    async keep() {
      let staging: string | undefined
      if (await linkedFolder(modules, '.cache/culm/pages')) return
      try {
        await mkdir(dir, { recursive: true })
        staging = await mkdtemp(join(dirname(dir), 'pages-'))
        for (const [key, page] of made) {
          const body = JSON.stringify(page)
          const file = join(staging, key)
          await writeFile(file, `${sign(key, body)}\n${body}`)
          await rename(file, join(dir, `${key}.json`))
          used.add(`${key}.json`)
        }
        for (const e of await readdir(dir, { withFileTypes: true }))
          if (
            e.isFile() &&
            /^[0-9a-f]{64}\.json$/.test(e.name) &&
            !used.has(e.name)
          )
            await rm(join(dir, e.name), { force: true })
      } catch {
        // the next build compiles these pages
      } finally {
        if (staging)
          await rm(staging, { recursive: true, force: true }).catch(() => {})
      }
    },
  }
}
