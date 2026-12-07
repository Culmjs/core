import {
  API_VERSION,
  createRegistry,
  ISLAND_NAME,
  SCHEMA_VERSION,
} from '@culmjs/core'
import type { IslandDef, Problem } from '@culmjs/core'
import { isObj } from '../shared.ts'
import { loadIslands } from '../folder/islands.ts'
import { loadFiles } from '../folder/load.ts'
import { parseFile, type JsonPath } from '../folder/jsonc.ts'
import type { Located } from '../folder/plugins.ts'
import {
  computeFacts,
  isNpmFile,
  NPM_FILE,
  short,
  type Facts,
  type Files,
} from './facts.ts'

/** A source's name, as core judges one (not exported by core). */
export const nameOk = (v: unknown): v is string =>
  typeof v === 'string' &&
  /^[a-z][a-zA-Z0-9]{0,31}$/.test(v) &&
  !['__proto__', 'constructor', 'prototype'].includes(v)
/** A plain token: an option value of a package island's select, and the name of an act. */
const OPTION_VALUE = /^[A-Za-z0-9_.-]{1,40}$/
export const MANIFEST_FILE = 'culm-package.json'
/** A package's name, and the folder it is copied to. */
export const PACKAGE_NAME = /^[a-z][a-z0-9-]{0,31}$/
export const PACKAGES_DIR = 'packages'
const VERSION = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]{1,32})?$/
const MAX_SOURCES = 32
const MAX_SETTINGS = 32
const KEYS = [
  '$schema',
  'name',
  'version',
  'schema',
  'components',
  'islands',
  'sources',
  'note',
]

/** `culm-package.json`. It is data: core reads it and runs nothing of the package. */
export type PackageManifest = {
  name: string
  version: string
  schema: number
  components: {
    name: string
    file: string
    settings?: { key: string; label: string; type: string }[]
  }[]
  islands?: { name: string; file: string }[]
  sources?: { name: string; guide?: string }[]
  note?: string
}

/** A path inside the package: relative, no `.` or `..` part, no backslash or control character. */
export const safePath = (p: unknown): p is string =>
  typeof p === 'string' &&
  p.length > 0 &&
  p.length <= 200 &&
  !p.startsWith('/') &&
  !p.endsWith('/') &&
  !/[\\\u0000-\u001f\u007f]/.test(p) &&
  p.split('/').every(s => s !== '' && s !== '.' && s !== '..')

/**
 * A path git would read as a repository: a `.git` file or folder at any depth (or the short name Windows gives one), or a file named
 * `HEAD`, which with `objects/` and `refs/` beside it makes any folder a repository. Its `config` names programs that git runs for
 * anyone who types a git command in that folder, so no package holds one. Any case: a disk that ignores case opens each spelling.
 */
export const gitPath = (p: string): boolean => {
  const parts = p.toLowerCase().split('/')
  return (
    parts.some(s => /^(?:\.git|git~\d+)$/.test(s)) || parts.at(-1) === 'head'
  )
}
export const GIT_PATH_REFUSED =
  "is part of a git repository (.git, or HEAD); a package holds none, since git runs what a repository's config names"
/** `.gitattributes` and `.gitmodules`, at any depth: they tell the git of the site's own repository how to treat the package's files. */
export const isGitFile = (p: string): boolean =>
  /(?:^|\/)\.git(?:attributes|modules)$/i.test(p)

const dec = new TextDecoder()
const textOf = (files: Files, path: string) =>
  dec.decode(files.get(path) ?? new Uint8Array())

/** Every JSON file a package holds that Culm reads as a piece, a descriptor or the manifest: not npm's own `package.json`. */
const jsonFiles = (files: Files) =>
  [...files.keys()].filter(p => /\.json$/i.test(p) && !isNpmFile(p))

/**
 * The problems of a package, found from its files alone: the manifest, every piece against a registry (core's, with the package's
 * islands as framed ones), and that no piece carries an address or a tool. `add`, `approve` and `culm check` ask the same question.
 */
export async function validatePackage(
  files: Files,
): Promise<{ problems: Located[]; manifest?: PackageManifest; facts?: Facts }> {
  const problems: Located[] = []
  const parsed = new Map<string, ReturnType<typeof parseFile>>()
  const parse = (file: string) => {
    let f = parsed.get(file)
    if (!f) parsed.set(file, (f = parseFile(textOf(files, file), 1)))
    return f
  }
  const bad = (
    code: Problem['code'],
    message: string,
    file: string,
    path: JsonPath = [],
    more: Partial<Problem> = {},
  ) => {
    const at = parse(file).at(path)
    problems.push({
      code,
      message,
      file,
      line: at?.line ?? 1,
      column: at?.column ?? 1,
      ...more,
    })
  }

  // asked of the files on disk too: a copy that was added before this was refused, or edited by hand, is not approved
  for (const file of files.keys())
    if (gitPath(file))
      problems.push({
        code: 'POLICY_VIOLATION',
        message: `"${short(file, 60)}" ${GIT_PATH_REFUSED}.`,
        file,
        line: 1,
        column: 1,
      })
  if (problems.length) return { problems }
  if (!files.has(MANIFEST_FILE)) {
    bad('INVALID_DOCUMENT', `${MANIFEST_FILE} is missing.`, MANIFEST_FILE)
    return { problems }
  }
  // JSON syntax: one problem for a file, and nothing is loaded from a broken package
  for (const file of jsonFiles(files)) {
    const e = parse(file).errors[0]
    if (e)
      problems.push({
        code: 'INVALID_DOCUMENT',
        message: `Invalid JSON: ${e.message}.`,
        file,
        line: e.line,
        column: e.column,
      })
  }
  if (problems.length) return { problems }

  const manifest = readManifest(files, parse, bad)
  // no address of any kind in a piece or a descriptor: the site that uses the package binds each source to its own backend.
  // No tool either: a package must not put one on a site unseen, and core judges only the tools of pages.
  // shortcut: any key "tool" at any depth, so a component setting of that name is refused too; narrow it if a package needs one
  for (const file of jsonFiles(files)) {
    if (file === MANIFEST_FILE) continue
    const walk = (v: unknown, path: JsonPath) => {
      if (Array.isArray(v)) v.forEach((x, i) => walk(x, [...path, i]))
      else if (isObj(v))
        for (const [k, x] of Object.entries(v)) {
          const here = [...path, k]
          if (['backends', 'liveSources', 'origins'].includes(k))
            bad(
              'POLICY_VIOLATION',
              'A package carries no addresses.',
              file,
              here,
            )
          else if (k === 'tool')
            bad(
              'POLICY_VIOLATION',
              `The piece "${short(file, 80)}" carries a tool; a package cannot offer one.`,
              file,
              here,
            )
          else if (
            k === 'live' &&
            isObj(x) &&
            (typeof x.source !== 'string' || x.backend !== undefined)
          )
            bad(
              'POLICY_VIOLATION',
              'A package carries no addresses.',
              file,
              x.backend !== undefined ? [...here, 'backend'] : here,
            )
          walk(x, here)
        }
    }
    walk(parse(file).value, [])
  }
  const facts = computeFacts(files)
  // a workspace glob over packages/* links this folder, and npm then runs what these name
  const runs = (message: string, file: string, path: JsonPath = []) =>
    bad(
      'UNSUPPORTED_CAPABILITY',
      `A data package runs nothing: remove ${message}.`,
      file,
      path,
    )
  const npmFiles = [...files.keys()].filter(isNpmFile)
  if (facts.dependencies.length)
    bad(
      'UNSUPPORTED_CAPABILITY',
      'Packages inside packages are not supported.',
      npmFiles[0]!,
    )
  for (const file of npmFiles) {
    // read as npm reads it (the decoder drops a byte order mark): what is not an object here is not judged, so it is refused
    let npm: unknown
    try {
      npm = JSON.parse(textOf(files, file))
    } catch {
      bad('INVALID_DOCUMENT', 'Invalid JSON: npm cannot read it.', file)
      continue
    }
    if (!isObj(npm)) {
      bad('INVALID_DOCUMENT', `${file} must be an object.`, file)
      continue
    }
    // the key's presence, whatever it holds
    for (const k of ['scripts', 'devDependencies', 'bin', 'gypfile'])
      if (Object.hasOwn(npm, k)) runs(`"${k}" from package.json`, file, [k])
    if (isObj(npm.directories) && Object.hasOwn(npm.directories, 'bin'))
      runs('"directories.bin" from package.json', file, ['directories', 'bin'])
  }
  // npm builds it with no script; a disk that ignores case finds it under any case
  if ([...files.keys()].some(p => p.toLowerCase() === 'binding.gyp'))
    runs('binding.gyp', 'binding.gyp')
  // `npm rebuild` runs the scripts of what is bundled there
  for (const file of files.keys()) {
    const parts = file.toLowerCase().split('/')
    if (parts.includes('node_modules')) runs('node_modules', file)
    // below the root, or as a folder, refused whatever it holds: a wider glob links it, and npm fails on a folder (EISDIR)
    else if (parts.length > 1 && parts.includes(NPM_FILE)) runs(file, file)
  }
  for (const s of facts.sources)
    if (!nameOk(s))
      bad(
        'INVALID_DOCUMENT',
        `"${short(s)}" is not a source name: a lower-case letter, then up to 31 letters or digits.`,
        MANIFEST_FILE,
        ['sources'],
      )
  if (!manifest) return { problems, facts }

  // every piece against a registry, as a project would hold it
  problems.push(...(await loadPieces(files, manifest, facts)))
  return { problems, manifest, facts }
}

function readManifest(
  files: Files,
  parse: (file: string) => ReturnType<typeof parseFile>,
  bad: (
    code: Problem['code'],
    message: string,
    file: string,
    path?: JsonPath,
  ) => void,
): PackageManifest | undefined {
  const v = parse(MANIFEST_FILE).value
  const f = (message: string, ...path: JsonPath) =>
    bad('INVALID_DOCUMENT', message, MANIFEST_FILE, path)
  if (!isObj(v)) return void f(`${MANIFEST_FILE} must be an object.`)
  let ok = true
  const fail = (message: string, ...path: JsonPath) => {
    ok = false
    f(message, ...path)
  }
  for (const k of Object.keys(v))
    if (!KEYS.includes(k))
      fail(
        `${MANIFEST_FILE} has no "${short(k)}"; it holds ${KEYS.slice(1).join(', ')}.`,
        k,
      )
  if (typeof v.name !== 'string' || !PACKAGE_NAME.test(v.name))
    fail(
      'The "name" is 1 to 32 lower-case letters, digits and dashes, starting with a letter.',
      'name',
    )
  if (typeof v.version !== 'string' || !VERSION.test(v.version))
    fail('The "version" is x.y.z, for example 1.0.0.', 'version')
  if (!Number.isInteger(v.schema) || (v.schema as number) < 1)
    fail('The "schema" is the whole number of the schema version.', 'schema')
  else if ((v.schema as number) > SCHEMA_VERSION)
    fail(
      `This package is written for schema ${v.schema as number}; this Culm reads up to ${SCHEMA_VERSION}. Upgrade @culmjs/tools to use it.`,
      'schema',
    )
  if (v.note !== undefined && typeof v.note !== 'string')
    fail('The "note" must be text.', 'note')

  const names = new Set<string>()
  const list = (key: string, size: number) => {
    const a = v[key]
    if (a === undefined && key !== 'components') return []
    if (!Array.isArray(a) || a.length > size) {
      fail(`"${key}" must be a list of at most ${size}.`, key)
      return []
    }
    return a as unknown[]
  }
  names.clear()
  for (const [i, c] of list('components', 64).entries()) {
    const at: JsonPath = ['components', i]
    if (!isObj(c)) {
      fail('A component is an object: name, file, settings.', ...at)
      continue
    }
    if (typeof c.name !== 'string' || !PACKAGE_NAME.test(c.name))
      fail(
        'A component name is 1 to 32 lower-case letters, digits and dashes.',
        ...at,
        'name',
      )
    else if (names.has(c.name))
      fail(`The component "${c.name}" is listed twice.`, ...at, 'name')
    else names.add(c.name)
    if (!safePath(c.file) || !c.file.endsWith('.json'))
      fail(
        'A component "file" is a path to a .json file inside the package.',
        ...at,
        'file',
      )
    else if (
      !files.has(c.file) ||
      isNpmFile(c.file) ||
      c.file === MANIFEST_FILE
    )
      fail(
        `The component file "${short(c.file, 80)}" does not exist in the package.`,
        ...at,
        'file',
      )
    if (c.settings !== undefined) {
      if (!Array.isArray(c.settings) || c.settings.length > MAX_SETTINGS)
        fail(
          `"settings" must be a list of at most ${MAX_SETTINGS}.`,
          ...at,
          'settings',
        )
      else
        for (const [j, s] of c.settings.entries())
          if (
            !isObj(s) ||
            typeof s.key !== 'string' ||
            typeof s.label !== 'string' ||
            typeof s.type !== 'string'
          )
            fail(
              'A setting has a text "key", "label" and "type".',
              ...at,
              'settings',
              j,
            )
    }
  }
  names.clear()
  for (const [i, c] of list('islands', 16).entries()) {
    const at: JsonPath = ['islands', i]
    if (!isObj(c)) {
      fail('An island is an object: name, file.', ...at)
      continue
    }
    if (typeof c.name !== 'string' || !ISLAND_NAME.test(c.name))
      fail(
        'An island name is 1 to 32 lower-case letters, digits and dashes.',
        ...at,
        'name',
      )
    else if (names.has(c.name))
      fail(`The island "${c.name}" is listed twice.`, ...at, 'name')
    else names.add(c.name)
    if (!safePath(c.file) || !c.file.endsWith('.js'))
      fail(
        'An island "file" is a path to its .js module inside the package.',
        ...at,
        'file',
      )
    // its descriptor must not be a file that is read as something else: the facts would skip what it declares
    else if (
      [NPM_FILE, MANIFEST_FILE].includes(
        c.file.replace(/\.js$/, '.json').toLowerCase(),
      )
    )
      fail(
        `The island file "${short(c.file, 80)}" cannot be used: its descriptor would be ${c.file.replace(/\.js$/, '.json')}.`,
        ...at,
        'file',
      )
    else if (!files.has(c.file))
      fail(
        `The island module "${short(c.file, 80)}" does not exist in the package.`,
        ...at,
        'file',
      )
    else if (!files.has(c.file.replace(/\.js$/, '.json')))
      fail(
        `The island needs its descriptor, ${short(c.file.replace(/\.js$/, '.json'), 80)}, beside the module.`,
        ...at,
        'file',
      )
  }
  names.clear()
  for (const [i, s] of list('sources', MAX_SOURCES).entries()) {
    const at: JsonPath = ['sources', i]
    if (!isObj(s) || !nameOk(s.name))
      fail(
        'A source is {name, guide?}; the name is a lower-case letter, then up to 31 letters or digits.',
        ...at,
      )
    else if (names.has(s.name as string))
      fail(`The source "${s.name}" is listed twice.`, ...at, 'name')
    else names.add(s.name as string)
    if (
      isObj(s) &&
      s.guide !== undefined &&
      (typeof s.guide !== 'string' || s.guide.length > 300)
    )
      fail(
        'A source "guide" is text of at most 300 characters.',
        ...at,
        'guide',
      )
  }
  return ok ? (v as unknown as PackageManifest) : undefined
}

/**
 * The pieces and islands of a package, loaded as a project would load them: the pieces under `pieces/`, the islands registered by
 * a plug-in named like the package, which is framed (a package's island is never an in-page one, not even here), and a placeholder
 * backend with one live source for each source the package asks for, so a piece that uses a source is judged on what it does.
 */
async function loadPieces(
  files: Files,
  manifest: PackageManifest,
  facts: Facts,
): Promise<Located[]> {
  const problems: Located[] = []
  const virtual = new Map<string, string>()
  const real = new Map<string, string>()
  const put = (v: string, r: string, t: string) => {
    virtual.set(v, t)
    real.set(v, r)
  }
  const isle = new Map((manifest.islands ?? []).map(i => [i.file, i.name]))
  const descriptors = new Set(
    (manifest.islands ?? []).map(i => i.file.replace(/\.js$/, '.json')),
  )
  for (const path of jsonFiles(files))
    if (path !== MANIFEST_FILE && !descriptors.has(path))
      put(`pieces/${path}`, path, textOf(files, path))
  for (const [file, name] of isle) {
    put(`islands/${name}.js`, file, textOf(files, file))
    const d = file.replace(/\.js$/, '.json')
    put(`islands/${name}.json`, d, textOf(files, d))
  }
  virtual.set('culm.json', '{}')
  virtual.set(
    'site.json',
    JSON.stringify({
      name: manifest.name,
      pages: [],
      backends: [{ name: 'pkg', url: 'https://package.invalid' }],
      liveSources: facts.sources.map(name => ({
        name,
        backend: 'pkg',
        path: '/',
      })),
    }),
  )
  const back = (file: string | undefined) =>
    file === undefined ? MANIFEST_FILE : (real.get(file) ?? MANIFEST_FILE)
  const reads = new Map<string, ReturnType<typeof parseFile>>()
  const read = (file: string) => {
    let f = reads.get(file)
    if (!f) reads.set(file, (f = parseFile(virtual.get(file) ?? '')))
    const g = f
    return {
      value: g.value,
      at: g.at,
      bad: (
        code: Problem['code'],
        message: string,
        path: JsonPath = [],
        more: Partial<Problem> = {},
      ) => {
        const at = g.at(path)
        problems.push({
          code,
          message,
          file: back(file),
          line: at?.line,
          column: at?.column,
          ...more,
        })
      },
    }
  }
  const defs: IslandDef[] = loadIslands(
    new Map([...virtual].filter(([k]) => k.startsWith('islands/'))),
    read,
    problems,
  )
  // a select's values and the acts' names are plain tokens: an agent and the approving person read them as they are, so they
  // cannot hold sentences (the labels and descriptions are labelled)
  for (const d of defs) {
    const { bad: say } = read(`islands/${d.name}.json`)
    d.settings?.forEach((st, i) =>
      ((st as { options?: { value?: unknown }[] }).options ?? []).forEach(
        (o, j) => {
          if (typeof o.value !== 'string' || !OPTION_VALUE.test(o.value))
            say(
              'INVALID_DOCUMENT',
              `The option ${j + 1} of the setting "${short(st.key, 32)}" has a value that is not a plain token: 1 to 40 letters, digits, . _ or -.`,
              ['settings', i, 'options', j, 'value'],
            )
        },
      ),
    )
    d.acts?.forEach((a, i) => {
      if (!OPTION_VALUE.test(a.name))
        say(
          'INVALID_DOCUMENT',
          `The act ${i + 1} has a name that is not a plain token: 1 to 40 letters, digits, . _ or -.`,
          ['acts', i, 'name'],
        )
    })
  }
  const registry = createRegistry({ packages: [{ name: manifest.name }] })
  if (defs.length)
    registry.use({
      name: manifest.name,
      version: 1,
      api: [API_VERSION],
      runs: ['build', 'browser'],
      trust: 'framed',
      islands: defs,
    })
  const loaded = await loadFiles(virtual, registry, {
    alreadyReported: true,
    pieceSchema: manifest.schema,
  })
  for (const p of loaded.problems) problems.push({ ...p, file: back(p.file) })
  return problems
}
