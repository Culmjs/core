import { createHash, randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { mkdir, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { Plugin } from '@culmjs/core'
import { build, type BuildFailure } from 'esbuild'
import { short } from '../packages/facts.ts'
import { isObj } from '../shared.ts'
import { linkedFolder } from './links.ts'
import { entryIn, NAME_RE, type Located } from './plugins.ts'

export type PluginFolder = {
  /** The name of its package.json, else the folder as it was typed. */
  name: string
  version: unknown
  root: string
  /** Of the code it was loaded from and the files beside it, which it may read: another one after an edit. */
  hash: string
  /** What the module exports as its default: not judged yet. */
  plugin: Plugin
}

/** The path, size and time of each file under a folder, without `node_modules` and what starts with a dot. */
async function stampOf(dir: string): Promise<string[]> {
  const list = await readdir(dir, { withFileTypes: true }).catch(() => [])
  const parts = await Promise.all(
    list
      .filter(e => e.name !== 'node_modules' && !e.name.startsWith('.'))
      .map(async e => {
        const path = join(dir, e.name)
        if (e.isDirectory()) return stampOf(path)
        const s = await stat(path).catch(() => undefined)
        return [`${path} ${s?.size} ${s?.mtimeMs}`]
      }),
  )
  return parts.flat().sort()
}

/**
 * A plug-in being written, from a folder a person named on the command line (`--plugin`): its entry, which may be TypeScript, as one
 * file in the project's `node_modules/.cache/culm/`, imported from there. Packages it imports stay outside that file, so they are the
 * project's. It runs with the rights of the process, so nothing but a command line may name the folder: no file of the site, no operation.
 */
export async function loadPluginFolder(
  dir: string,
  folder: string,
): Promise<PluginFolder | { name: string; problem: Located }> {
  let name = folder
  const refuse = (message: string, at: Partial<Located> = {}) => ({
    name,
    problem: {
      code: 'INVALID_DOCUMENT' as const,
      // what a plug-in throws is author text: one line, nothing that moves a terminal
      message: short(message, 5000),
      ...at,
    },
  })
  if (!existsSync(join(dir, 'node_modules')))
    return refuse(
      '--plugin needs a node_modules folder in the project: run npm install.',
    )
  const root = resolve(dir, folder)
  let pkg: unknown
  try {
    pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  } catch {
    // said below, with a package.json that names no entry
  }
  const found = isObj(pkg) ? entryIn(root, folder, pkg) : undefined
  if (!isObj(pkg) || !found || 'error' in found)
    return refuse(`${folder} has no package.json with an entry.`)
  if (typeof pkg.name === 'string' && NAME_RE.test(pkg.name)) name = pkg.name
  try {
    const { outputFiles } = await build({
      entryPoints: [found.entry],
      absWorkingDir: resolve(dir),
      bundle: true,
      packages: 'external',
      platform: 'node',
      format: 'esm',
      // shortcut: every file of the plug-in gets the address of its entry; give each its own when one reads a file beside itself from a subfolder
      define: {
        'import.meta.url': JSON.stringify(pathToFileURL(found.entry).href),
      },
      write: false,
      logLevel: 'silent',
    })
    const code = outputFiles[0]!.contents
    const hash = createHash('sha256')
      .update(code)
      .update((await stampOf(found.root)).join('\n'))
      .digest('hex')
      .slice(0, 16)
    const cache = join(dir, 'node_modules/.cache/culm')
    // one file for each folder; the query makes an edited one a new module
    const file = join(
      cache,
      `plugin-${createHash('sha256').update(found.root).digest('hex').slice(0, 16)}.mjs`,
    )
    const linked = await linkedFolder(join(dir, 'node_modules'), '.cache/culm')
    if (linked)
      return refuse(
        `--plugin writes to node_modules/.cache/culm, and node_modules/${linked} is a symbolic link or is not a folder. Make it a real folder.`,
      )
    await mkdir(cache, { recursive: true })
    // a rename replaces a link that has the file's name, and never writes through it
    const tmp = join(cache, randomUUID())
    try {
      await writeFile(tmp, code, { flag: 'wx' })
      await rename(tmp, file)
    } finally {
      await rm(tmp, { force: true })
    }
    const mod = (await import(`${pathToFileURL(file).href}?${hash}`)) as {
      default?: Plugin
    }
    return {
      name,
      version: found.version,
      root: found.root,
      hash,
      plugin: mod.default as Plugin,
    }
  } catch (e) {
    const first = (e as Partial<BuildFailure>).errors?.[0]
    const at = first?.location
    return refuse(
      `The plug-in in ${folder} was refused: ${first?.text ?? (e instanceof Error ? e.message : String(e))}`,
      at ? { file: at.file, line: at.line, column: at.column + 1 } : {},
    )
  }
}
