import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { parse, type ParseError } from 'jsonc-parser'
import { buildSync, transformSync, type BuildFailure } from 'esbuild'
import { BUDGETS, ISLAND_NAME, islandProblems } from '@culmjs/core'
import type { IslandDef, Problem, Registry } from '@culmjs/core'
import { isObj } from '../shared.ts'
import { fileDigest, walkFiles } from './files.ts'
import type { JsonPath } from './jsonc.ts'
import type { Located } from './plugins.ts'

/** `islands/<name>.js`: an island's module text, which the loader reads as text and never runs. Not `._<name>.js`, which macOS makes (load.ts). */
export const islandModule = (file: string): boolean =>
  /^islands\/(?!\._)[^/]+\.js$/.test(file)
/** The files an island is made of. */
export const islandFile = (file: string): boolean =>
  /^islands\/(?!\._)[^/]+\.(js|json)$/.test(file)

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
  'creates',
  'guide',
  'acts',
]
/** The one module an island can name in place of a file of its own. */
const SURFACE_PAGE = '@culmjs/surface/page'
/** The script that makes page tools of a surface. */
const SURFACE_TOOLS = '@culmjs/surface/page-tools'
/** What the module decides itself, or has no use for. */
const NOT_SURFACE = ['budget', 'keep', 'fetch']
/** The text of the page module as the project has it installed, read and never run; undefined when it is not. `name`: another file of the package. */
export function surfacePage(
  dir: string,
  name = SURFACE_PAGE,
): string | undefined {
  try {
    return readFileSync(
      createRequire(join(dir, 'culm.json')).resolve(name),
      'utf8',
    ).replace(/^\/\/ Generated .*\n/, '')
  } catch {
    return undefined
  }
}
const here = (path: string): JsonPath =>
  path
    .split('.')
    .filter(Boolean)
    .map(x => (/^\d+$/.test(x) ? +x : x))

/** Whether the text of a descriptor names a module: asked before it is read, since a module of its own may then be missing. */
const namesModule = (text: string) => {
  const errors: ParseError[] = []
  const v: unknown = parse(text, errors, { allowTrailingComma: true })
  return isObj(v) && Object.hasOwn(v, 'module')
}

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

/** Whether the module looks at whether there is a `require`, or passes it on. esbuild renames only the real ones, so words in a comment or a string do not count. */
const guardsRequire = (text: string) =>
  /\b__culm_require\b(?!\()|\btypeof __culm_module\b|\.require\b/.test(
    transformSync(text, {
      target: 'esnext',
      legalComments: 'none',
      define: {
        require: '__culm_require',
        module: '__culm_module',
        exports: '__culm_module',
      },
    }).code,
  )

/** Whether what follows `before` on a printed line runs as soon as the module does: the line starts a statement of the module itself, with no condition, function or open bracket on the way. In doubt, no. */
const runsFirst = (before: string) =>
  /^[\w$(]/.test(before) &&
  !/\?|&&|\|\||=>|\b(function|class|if|else|for|while|switch|try|do)\b/.test(
    before,
  ) &&
  !/[{[]/.test(before.replace(/\{[^{}]*\}|\[[^[\]]*\]/g, ''))

/**
 * The modules this text asks for by a bare name (`lit`), which no browser can find; none when the text does not parse.
 * `fails` is the first that is sure to fail: an import, or a `require()` the module runs first thing. `may` is every one of them, for when none is.
 */
export function bareImports(text: string): { fails?: string; may: string[] } {
  if (!/\b(import|export|require)\b/.test(text)) return { may: [] }
  try {
    buildSync({
      // printed again, so only a statement of the module itself starts its line
      stdin: {
        contents: transformSync(text, {
          target: 'esnext',
          legalComments: 'none',
        }).code,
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
    return { may: [] }
  } catch (e) {
    // esbuild lets by an import() whose failure the module catches
    const found = ((e as Partial<BuildFailure>).errors ?? []).flatMap(x => {
      const name = /^Could not resolve "(.*)"$/.exec(x.text)?.[1]
      if (!name || /^(?!node:)[a-z][a-z0-9+.-]*:/i.test(name)) return []
      const { lineText = '', column = 0 } = x.location ?? {}
      return [{ name, before: lineText.slice(0, column) }]
    })
    const guarded = found.length > 0 && guardsRequire(text)
    const fails = found.find(
      ({ before }) =>
        !/\brequire\($/.test(before) || (!guarded && runsFirst(before)),
    )
    return {
      ...(fails && { fails: fails.name }),
      may: [...new Set(found.map(x => x.name))],
    }
  }
}

/**
 * The islands of a folder: `islands/<name>.js` is the module and `islands/<name>.json` what the page needs to know of it
 * (`budget`, `size`, `load`, and `settings`, `sources`, `persistent`, `keep`, `fetch`, `creates`, `guide`, `acts` when it has them). A file of a pair that is missing, a
 * descriptor that is wrong and a module over its budget are each a problem located at the file. The module is held minified, and its budget counts
 * the minified bytes. Of its own text only an import by a bare name is judged: a syntax error leaves it as it is, shows when the page mounts it, and the page keeps its fallback.
 */
export function loadIslands(
  files: ReadonlyMap<string, string>,
  read: Read,
  problems: Located[],
  notices?: Located[],
  // the project's own islands alone: one of a package runs in a frame, where no surface can
  page?: (name?: string) => string | undefined,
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
    const named = page && files.has(json) && namesModule(files.get(json)!)
    if (!files.has(js) && !named) {
      report(json, `${json} needs its module, ${js}, beside it.`)
      continue
    }
    if (!files.has(json)) {
      report(js, `${js} needs its descriptor, ${json}, beside it.`)
      continue
    }
    const bare = named ? { may: [] } : bareImports(files.get(js)!)
    if (bare.fails === undefined && bare.may.length)
      notices?.push({
        code: 'UNSUPPORTED_CAPABILITY',
        message: `${js} may call ${bare.may.map(x => `require("${x.slice(0, 60)}")`).join(', ')}, which a browser does not have. If it runs there, bundle the module into this one file.`,
        file: js,
        line: 1,
        column: 1,
      })
    if (bare.fails !== undefined) {
      report(
        js,
        `${js} imports "${bare.fails.slice(0, 60)}" by name, which a browser cannot find. Bundle the module into this one file, for example with esbuild --bundle --format=esm.`,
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
    if (named) {
      if (value.module !== SURFACE_PAGE)
        bad(
          'INVALID_DOCUMENT',
          `The only module an island can name is "${SURFACE_PAGE}". Or put the module in ${js}.`,
          ['module'],
        )
      else if (files.has(js))
        bad(
          'INVALID_DOCUMENT',
          `${json} names a module and ${js} is one. Keep one.`,
          ['module'],
        )
      else if (!Array.isArray(value.sources) || value.sources.length !== 1)
        bad(
          'INVALID_DOCUMENT',
          `"${SURFACE_PAGE}" needs one live source in sources.`,
          value.sources === undefined ? [] : ['sources'],
        )
      // each act is a press on the server: one that said it only reads would be let through while a form waits for the visitor
      const { acts } = value
      if (
        acts !== undefined &&
        !(
          Array.isArray(acts) &&
          acts.length === 1 &&
          acts[0]?.changes === true &&
          acts[0].class === 'send'
        )
      )
        bad(
          'INVALID_DOCUMENT',
          `"${SURFACE_PAGE}" has one act, with "changes": true and "class": "send": it stands for what the surface offers now.`,
          ['acts'],
        )
      for (const k of NOT_SURFACE)
        if (Object.hasOwn(value, k))
          bad(
            'INVALID_DOCUMENT',
            `An island with the module "${SURFACE_PAGE}" has no ${k}.`,
            [k],
          )
    }
    for (const k of Object.keys(value))
      if (!KEYS.includes(k) && !(named && k === 'module'))
        bad(
          'INVALID_DOCUMENT',
          `An island file has no "${k.slice(0, 40)}"; its name is the file's, and its module is ${js}.`,
          [k],
        )
    if (problems.length > before) continue
    const own = { ...value }
    const surface = named ? page!() : undefined
    if (named && surface === undefined) {
      bad(
        'INVALID_DOCUMENT',
        `"${SURFACE_PAGE}" is not installed. Run npm install @culmjs/surface@beta.`,
        ['module'],
      )
      continue
    }
    const tools = named && value.acts ? page!(SURFACE_TOOLS) : undefined
    // another version of the package has none, or one that is not made for this Culm
    if (
      named &&
      value.acts &&
      !(tools && Buffer.byteLength(tools) <= BUDGETS.surfaceTools)
    ) {
      bad(
        'INVALID_DOCUMENT',
        'Its acts need the @culmjs/surface of the same version as Culm.',
        ['acts'],
      )
      continue
    }
    delete own.$schema // the editor's pointer to culm.schema.json, as in a page or data file
    const def = {
      ...own,
      name,
      ...(surface === undefined
        ? { module: minifyModule(files.get(js)!) }
        : {
            module: surface,
            budget: BUDGETS.surface,
            // its children show until the server has answered
            keep: true,
            surface: true,
            ...(tools && { tools }),
          }),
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

/** The SHA-256 of every `islands/*.js` of the project (project-relative paths), in path order, and of the page module when an island names it: passed to the build identity beside the fonts and assets. */
export async function islandHashes(
  dir: string,
  registry: Pick<Registry, 'islands'>,
) {
  const { files } = await walkFiles(dir, ['islands'], islandModule, true)
  const surfaces = registry.islands().filter(i => i.surface)
  const own = await Promise.all(
    [...files]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(async ([path, real]) => ({ path, sha256: await fileDigest(real) })),
  )
  return [
    ...own,
    ...[
      { path: SURFACE_PAGE, text: surfaces[0]?.module },
      { path: SURFACE_TOOLS, text: surfaces.find(i => i.tools)?.tools },
    ].flatMap(({ path, text }) =>
      text === undefined
        ? []
        : { path, sha256: createHash('sha256').update(text).digest('hex') },
    ),
  ]
}
