import { buildSync, transformSync, type BuildFailure } from 'esbuild'
import { ISLAND_NAME, islandProblems } from '@culmjs/core'
import type { IslandDef, Problem } from '@culmjs/core'
import { isObj } from '../shared.ts'
import { fileDigest, walkFiles } from './files.ts'
import type { JsonPath } from './jsonc.ts'
import type { Located } from './plugins.ts'

/** `islands/<name>.js`: an island's module text, which the loader reads as text and never runs. */
export const islandModule = (file: string): boolean =>
  /^islands\/[^/]+\.js$/.test(file)
/** The files an island is made of. */
export const islandFile = (file: string): boolean =>
  /^islands\/[^/]+\.(js|json)$/.test(file)

/** What one JSON file reports through: a problem at a path of the file, and where a path is in it. */
type Read = (file: string) => {
  value: unknown
  bad: (
    code: Problem['code'],
    message: string,
    path?: JsonPath,
    more?: Partial<Problem>,
  ) => void
  at: (path: JsonPath) => { line: number; column: number } | undefined
}

const KEYS = [
  '$schema',
  'budget',
  'size',
  'load',
  'settings',
  'sources',
  'persistent',
  'keep',
  'fetch',
  'guide',
  'acts',
]
const here = (path: string): JsonPath =>
  path
    .split('.')
    .filter(Boolean)
    .map(x => (/^\d+$/.test(x) ? +x : x))

/** A module's text minified, comments of a licence kept; the text itself when it does not parse, since a module is never judged at load. */
export function minifyModule(text: string): string {
  try {
    return transformSync(text, {
      minify: true,
      format: 'esm',
      target: 'esnext',
      legalComments: 'inline',
    }).code
  } catch {
    return text
  }
}

/**
 * The first module this text imports by a bare name (`lit`), which no browser can find; undefined when there is none, or the text does not parse.
 * `fails` is false for a `require()` that may never run: only one the module runs first thing, with no look at whether there is a `require`, is sure to fail.
 */
export function bareImport(
  text: string,
): { name: string; fails: boolean } | undefined {
  if (!/\b(import|export|require)\b/.test(text)) return undefined
  const guarded =
    /\btypeof\s+(require|module|exports)\b|\brequire\s*[^\s(\w]/.test(text)
  try {
    buildSync({
      // printed again, so only a statement of the module itself starts its line
      stdin: {
        contents: transformSync(text, { target: 'esnext' }).code,
        loader: 'js',
      },
      bundle: true,
      external: ['./*', '../*', '/*'],
      format: 'esm',
      target: 'esnext',
      write: false,
      logLevel: 'silent',
      logLimit: 0,
    })
    return undefined
  } catch (e) {
    // esbuild lets by an import() whose failure the module catches
    const found = ((e as Partial<BuildFailure>).errors ?? []).flatMap(x => {
      const name = /^Could not resolve "(.*)"$/.exec(x.text)?.[1]
      if (!name || /^(?!node:)[a-z][a-z0-9+.-]*:/i.test(name)) return []
      const { lineText = '', column = 0 } = x.location ?? {}
      const before = lineText.slice(0, column)
      const fails =
        !/\brequire\($/.test(before) ||
        (!guarded && /^((const|let|var) [^=]+= )?require\($/.test(before))
      return [{ name, fails }]
    })
    return found.find(x => x.fails) ?? found[0]
  }
}

/**
 * The islands of a folder: `islands/<name>.js` is the module and `islands/<name>.json` what the page needs to know of it
 * (`budget`, `size`, `load`, and `settings`, `sources`, `persistent`, `keep`, `fetch`, `guide`, `acts` when it has them). A file of a pair that is missing, a
 * descriptor that is wrong and a module over its budget are each a problem located at the file. The module is held minified, and its budget counts
 * the minified bytes. Of its own text only an import by a bare name is judged: a syntax error leaves it as it is, shows when the page mounts it, and the page keeps its fallback.
 */
export function loadIslands(
  files: ReadonlyMap<string, string>,
  read: Read,
  problems: Located[],
  notices?: Located[],
): IslandDef[] {
  const names = new Set<string>()
  for (const f of files.keys())
    if (islandFile(f)) names.add(f.slice('islands/'.length, f.lastIndexOf('.')))
  const out: IslandDef[] = []
  const report = (file: string, message: string) =>
    problems.push({
      code: 'INVALID_DOCUMENT',
      message,
      file,
      line: 1,
      column: 1,
    })
  for (const name of [...names].sort()) {
    const js = `islands/${name}.js`
    const json = `islands/${name}.json`
    if (!ISLAND_NAME.test(name)) {
      report(
        files.has(json) ? json : js,
        `"${name.slice(0, 40)}" is not an island name: 1 to 32 lower-case letters, digits and dashes, starting with a letter.`,
      )
      continue
    }
    if (!files.has(js)) {
      report(json, `${json} needs its module, ${js}, beside it.`)
      continue
    }
    if (!files.has(json)) {
      report(js, `${js} needs its descriptor, ${json}, beside it.`)
      continue
    }
    const bare = bareImport(files.get(js)!)
    if (bare && !bare.fails)
      notices?.push({
        code: 'UNSUPPORTED_CAPABILITY',
        message: `${js} may call require("${bare.name.slice(0, 60)}"), which a browser does not have. If it runs there, bundle the module into this one file.`,
        file: js,
        line: 1,
        column: 1,
      })
    if (bare?.fails) {
      report(
        js,
        `${js} imports "${bare.name.slice(0, 60)}" by name, which a browser cannot find. Bundle the module into this one file, for example with esbuild --bundle --format=esm.`,
      )
      continue
    }
    const before = problems.length
    const { value, bad, at } = read(json)
    if (problems.length > before) continue
    if (!isObj(value)) {
      bad('INVALID_DOCUMENT', 'An island file must be an object.')
      continue
    }
    for (const k of Object.keys(value))
      if (!KEYS.includes(k))
        bad(
          'INVALID_DOCUMENT',
          `An island file has no "${k.slice(0, 40)}"; its name is the file's, and its module is ${js}.`,
          [k],
        )
    if (problems.length > before) continue
    const own = { ...value }
    delete own.$schema // the editor's pointer to culm.schema.json, as in a page or data file
    const def = {
      ...own,
      name,
      module: minifyModule(files.get(js)!),
    } as IslandDef
    for (const p of islandProblems(def)) {
      // the module is a file of its own; what it is held to is the budget the descriptor declares
      let path = here(p.path === 'module' ? 'budget' : p.path)
      while (path.length && !at(path)) path = path.slice(0, -1)
      bad(p.code, p.message, path, {
        ...(p.measured === undefined ? {} : { measured: p.measured }),
        ...(p.limit === undefined ? {} : { limit: p.limit }),
      })
    }
    if (problems.length === before) out.push(def)
  }
  return out
}

/** The SHA-256 of every `islands/*.js` of the project (project-relative paths), in path order: passed to the build identity beside the fonts and assets. */
export async function islandHashes(dir: string) {
  const { files } = await walkFiles(dir, ['islands'], islandModule, true)
  return Promise.all(
    [...files]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(async ([path, real]) => ({ path, sha256: await fileDigest(real) })),
  )
}
