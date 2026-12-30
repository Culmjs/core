import type { Feed } from '@culmjs/core/compile'
import { readFileSync, realpathSync } from 'node:fs'
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  API_VERSION,
  checkRows,
  checkSiteStyles,
  createRegistry,
  defaultSiteStyles,
  emptySite,
  HOST_LIMITS,
  validateSite,
} from '@culmjs/core'
import type {
  BlockDef,
  DataSource,
  Node,
  PackageEntry,
  Plugin,
  Problem,
  Registry,
  Row,
  Limits,
  HostLimits,
} from '@culmjs/core'
import { ID_RE, PLAIN, SOURCES, isObj } from '../shared.ts'
import { IMAGE_PROVIDERS, type ImageConfig } from '../image/providers.ts'
import { loadIslands, surfacePage } from './islands.ts'
import { loadPluginFolder, type PluginFolder } from './pluginFolder.ts'
import { LOCK_FILE } from '../packages/lock.ts'
import { nameOk } from '../packages/manifest.ts'
import { short } from '../packages/facts.ts'
import { packagePlugin, readPackages, type Packages } from '../packages/read.ts'
import { setPackages, type PackageState } from '../packages/view.ts'
import { parseFile, type JsonPath } from './jsonc.ts'
import { readAnalytics, readHead, type TrackerOptions } from './trackers.ts'

/** The files loadPlugins reads, and so owns the problems of: culm.json, the top-level blocks/ and data/ files and the files of islands/. */
export const readByPlugins = (file: string): boolean =>
  /^(culm\.json|culm\.lock\.json|(blocks|data)\/[^/]+\.json|islands\/[^/]+\.(js|json)|packages\/[^/]+\/culm-package\.json)$/.test(
    file,
  )

const LOCAL = {
  name: 'local',
  version: 1,
  api: [API_VERSION],
  runs: ['load', 'edit', 'build'],
  trust: 'declarative',
} as const satisfies Plugin
/** Project sources: an output folder may not be one of these or lie inside one. */
export const RESERVED = new RegExp(
  `^(${SOURCES.map(n => n.replaceAll('.', '\\.')).join('|')})([\\\\/]|$)`,
  'i',
)
export const NAME_RE = /^(@[a-z0-9._~-]+\/)?[a-z0-9._~-]+$/
const FEED_TEXTS = ['source', 'title', 'link', 'description', 'date']
/** What is wrong with `features.feed`, or undefined. */
const feedWrong = (v: unknown): string | undefined =>
  isObj(v) &&
  Object.entries(v).every(
    ([k, x]) =>
      FEED_TEXTS.includes(k) && typeof x === 'string' && x && x.length <= 300,
  ) &&
  ['source', 'title', 'link'].every(k => v[k] !== undefined)
    ? undefined
    : 'features.feed must be { "source", "title", "link", "description"?, "date"? }: the name of a data source, and texts that name fields of its rows, as in { "source": "articles", "title": "{title}", "link": "/articles/{slug}", "date": "{date}" }.'

/** One part of a plug-in's subpath: the characters of a package name, and no leading `.` (so no `.` or `..`). */
const SUB_PART_RE = /^[a-z0-9_~-][a-z0-9._~-]*$/
const SCALARS = ['text', 'number', 'boolean', 'list']
const validType = (t: unknown): boolean =>
  SCALARS.includes(t as string) ||
  (isObj(t) && isObj(t.rows) && Object.values(t.rows).every(validType))

/** The path of a node in a block's tree. */
const partPath = (tree: Node, id: string): JsonPath | undefined => {
  if (tree.id === id) return []
  for (const [i, k] of (Array.isArray(tree.children)
    ? tree.children
    : []
  ).entries()) {
    const below = isObj(k) ? partPath(k, id) : undefined
    if (below) return ['children', i, ...below]
  }
  return undefined
}

const SETTING_TYPES = [
  'number',
  'switch',
  'select',
  'text',
  'textarea',
  'color',
  'link',
  'asset',
]
const optional = (v: unknown, type: string) =>
  v === undefined || typeof v === type
const UNSAFE_SEGMENTS = new Set(['__proto__', 'constructor', 'prototype'])
const UNSAFE_PATH_FIELDS = new Set([
  '__proto__',
  'constructor',
  'prototype',
  'id',
  'kind',
  'origin',
  'component',
])
const safeNode = (v: unknown): boolean =>
  typeof v === 'string' && v !== '' && !UNSAFE_SEGMENTS.has(v)
const safePath = (v: unknown): boolean => {
  if (typeof v !== 'string' || v === '') return false
  const parts = v.split('.')
  return (
    !UNSAFE_SEGMENTS.has(parts[0]!) &&
    parts.slice(1).every(k => !UNSAFE_PATH_FIELDS.has(k))
  )
}
const pathOk = (v: unknown) =>
  safePath(v) || (Array.isArray(v) && v.length > 0 && v.every(safePath))
/** What an action lacks, by the shape core's `Action` and its readers expect; undefined when it is fine. */
function actionProblem(a: unknown): string | undefined {
  if (!isObj(a)) return 'is an object'
  switch (a.do) {
    case 'set':
      return pathOk(a.path) &&
        optional(a.unsetWhenEmpty, 'boolean') &&
        (a.as === undefined ||
          (isObj(a.as) &&
            ['px', '%', 'ch', 'vh', 'vw'].includes(a.as.unit as string))) &&
        (a.readWhen === undefined ||
          (isObj(a.readWhen) &&
            typeof a.readWhen.path === 'string' &&
            a.readWhen.path !== '' &&
            !a.readWhen.path.split('.').some(k => UNSAFE_SEGMENTS.has(k))))
        ? undefined
        : 'is a "set" with a "path" (text or a list of text), and "as" and "readWhen" in their shapes'
    case 'choose':
      return isObj(a.options) &&
        typeof a.default === 'string' &&
        !UNSAFE_SEGMENTS.has(a.default) &&
        Object.keys(a.options).every(k => !UNSAFE_SEGMENTS.has(k)) &&
        Object.values(a.options).every(
          o =>
            isObj(o) &&
            (o.write === undefined ||
              (isObj(o.write) && Object.keys(o.write).every(safePath))) &&
            (o.remove === undefined ||
              (Array.isArray(o.remove) && o.remove.every(safePath))) &&
            (o.parts === undefined ||
              (Array.isArray(o.parts) && o.parts.every(safeNode))),
        )
        ? undefined
        : 'is a "choose" with "options" (each with "write" an object, "remove" a list of text and "parts" a list of text) and a "default"'
    case 'show':
      return Array.isArray(a.nodes) &&
        a.nodes.every(safeNode) &&
        (a.when === undefined ||
          (Array.isArray(a.when) && a.when.every(safeNode))) &&
        (a.emptyIs === undefined ||
          a.emptyIs === 'hidden' ||
          a.emptyIs === 'shown')
        ? undefined
        : 'is a "show" with "nodes" (a list of text), and "when" and "emptyIs" in their shapes'
    case 'filter':
      return pathOk(a.list) &&
        typeof a.field === 'string' &&
        (a.empty === undefined ||
          a.empty === 'remove' ||
          (isObj(a.empty) && 'is' in a.empty))
        ? undefined
        : 'is a "filter" with a "list" (text or a list of text), a "field" and "empty" in its shape'
    default:
      return 'has "do" set, choose, show or filter'
  }
}

/** What a declarative setting lacks, by the shape core's `Setting` and its readers expect: [what, path inside the setting]. */
function settingProblems(s: Record<string, unknown>): [string, JsonPath][] {
  const out: [string, JsonPath][] = []
  const need = (ok: boolean, what: string, path: JsonPath) => {
    if (!ok) out.push([what, path])
  }
  need(
    typeof s.key === 'string' && s.key !== '' && !UNSAFE_SEGMENTS.has(s.key),
    'a "key"',
    ['key'],
  )
  need(typeof s.label === 'string', 'a "label"', ['label'])
  need(
    SETTING_TYPES.includes(s.type as string),
    `a "type" (${SETTING_TYPES.join(', ')})`,
    ['type'],
  )
  need(
    optional(s.min, 'number') && optional(s.max, 'number'),
    '"min" and "max" as numbers',
    ['min'],
  )
  need(optional(s.invert, 'boolean'), '"invert" as true or false', ['invert'])
  need(
    s.type !== 'select' ||
      (Array.isArray(s.options) &&
        s.options.every(
          o =>
            isObj(o) &&
            typeof o.label === 'string' &&
            typeof o.value === 'string',
        )),
    '"options" as a list of labels and values',
    ['options'],
  )
  if (!Array.isArray(s.actions)) need(false, '"actions" as a list', ['actions'])
  else
    for (const [j, a] of s.actions.entries()) {
      const what = actionProblem(a)
      if (what) out.push([`an action that ${what}`, ['actions', j]])
    }
  return out
}

// Same registry, plus the project's own data sources, so a block can repeat over them.
const withSources = (r: Registry, local: DataSource[]): Registry => ({
  ...r,
  source: n => r.source(n) ?? local.find(x => x.name === n),
  sources: () => [...r.sources(), ...local],
})

// First of import, node, default; nested condition objects allowed.
function pick(target: unknown): string | undefined {
  if (typeof target === 'string') return target
  if (!isObj(target)) return undefined
  for (const c of ['import', 'node', 'default']) {
    const t = pick(target[c])
    if (t !== undefined) return t
  }
  return undefined
}

// The one resolver of both sides of a path test: `native` gives the case the disk stores, so no case is folded.
const realOf = realpathSync.native

// An agent can write in the project, so code is loaded from there only out of its own node_modules.
// The segments are compared whole: `..x` is a folder inside the project, not a way out of it.
function insideProject(dir: string, real: string): boolean {
  const rel = relative(realOf(dir), real)
  const first = rel.split(sep)[0]
  return !isAbsolute(rel) && first !== '..' && first !== 'node_modules'
}

/**
 * The file to import for a package installed in `<dir>/node_modules`, with the package's real root and the `version` its
 * package.json holds; never looks in a parent folder.
 */
function entryOf(
  dir: string,
  name: string,
): { entry: string; root: string; version: unknown } | { error: string } {
  // `<pkg>` or `<pkg>/<sub>`: a scoped package takes two parts of the name, any other one
  const parts = name.split('/')
  const pkgName = parts.slice(0, name.startsWith('@') ? 2 : 1).join('/')
  const sub = parts.slice(pkgName.split('/').length)
  if (
    !NAME_RE.test(pkgName) ||
    pkgName.startsWith('.') ||
    pkgName.split('/').some(part => /^@?\.{1,2}$/.test(part))
  )
    return { error: `"${name}" is not a package name.` }
  if (sub.some(part => !SUB_PART_RE.test(part)))
    return {
      error: `"${name}" is not a package subpath. Write the package name, a "/" and a subpath its "exports" lists; each part is made of lower-case letters, digits, "-", "_", "~" and ".", and does not start with ".".`,
    }
  const root = join(dir, 'node_modules', pkgName)
  let pkg: unknown
  try {
    pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  } catch {
    return { error: `package ${pkgName} is not installed in node_modules` }
  }
  return entryIn(root, name, isObj(pkg) ? pkg : {}, pkgName, sub)
}

/** The file to import for the package in `root`, by its package.json `p`. */
export function entryIn(
  root: string,
  name: string,
  p: Record<string, unknown>,
  pkgName = name,
  sub: string[] = [],
): { entry: string; root: string; version: unknown } | { error: string } {
  const ex = p.exports
  // a subpath is only what exports names for it: no main, no guessing at a file of the package
  // shortcut: an exact key only, so "./features/*" patterns are not followed; add them when a kit needs one
  const key = `./${sub.join('/')}`
  if (sub.length && !(isObj(ex) && Object.hasOwn(ex, key)))
    return {
      error: `package ${pkgName} does not export "${key}". Name a subpath that its package.json "exports" lists, or the package alone.`,
    }
  const fromExports = sub.length
    ? (ex as Record<string, unknown>)[key]
    : isObj(ex) && '.' in ex
      ? ex['.']
      : isObj(ex) && !Object.keys(ex).some(k => k.startsWith('.'))
        ? ex
        : typeof ex === 'string'
          ? ex
          : undefined
  const rel =
    ex !== undefined
      ? pick(fromExports)
      : typeof p.main === 'string'
        ? p.main
        : 'index.js'
  if (rel === undefined)
    return { error: `package ${name} has no entry for import` }
  try {
    const entry = realOf(resolve(root, rel))
    const realRoot = realOf(root)
    const inside = relative(realRoot, entry)
    if (inside.startsWith('..') || isAbsolute(inside))
      return { error: `package ${name} has an entry outside its folder` }
    return { entry, root: realRoot, version: p.version }
  } catch {
    return { error: `package ${name} has no entry for import` }
  }
}

export type Located = Problem & {
  file?: string
  line?: number
  column?: number
}
/** Where the built site is served, which decides how its policy is delivered. */
export const HOSTS = [
  'netlify',
  'cloudflare',
  'vercel',
  'firebase',
  'github-pages',
  'other',
] as const
/** What culm.json says of a package: a person's words, read from the file and written by no operation. */
export type PackageConfig = {
  /** The package may run its islands in the page. Only a person writes it, and only an approved package is ever given it. */
  trusted?: true
  /** The package's own name for a live source -> the name of the site's source it is bound to. */
  sources?: Record<string, string>
}
/** Whether culm.json may name this as the site's icon: a picture under assets/, by a plain path. */
export const isFavicon = (x: unknown): x is string =>
  typeof x === 'string' &&
  /^assets\/[^?#%\\\x00-\x1f\x7f]+\.(?:ico|svg|png)$/.test(x) &&
  x.split('/').every(s => s !== '' && s !== '.' && s !== '..')
export const FAVICON_SAYS =
  '"favicon" must be a file under assets/ ending in .ico, .svg or .png, like "assets/favicon.ico".'

export type ProjectConfig = {
  plugins: string[]
  out: string
  images?: ImageConfig
  host?: (typeof HOSTS)[number]
  packages?: Record<string, PackageConfig>
  /** A person's word that an agent may turn the site's declared tools on. */
  agents?: { mayTurnToolsOn?: boolean }
  /** `llms`: write llms.txt. `feed`: write feed.xml. (`gpu` is read into the registry, not kept here.) */
  features?: { llms?: true; feed?: Feed }
  /** The CSS ceiling of a page, when the site moves it: a whole number from 1, or `false` for none. */
  limits?: Limits
  /** The depth and app-script ceilings of a page, when the site raises them: they go to the registry. */
  hostLimits?: HostLimits
  /** The favicon, as the file id under assets/ that compile options take: culm.json's `assets/favicon.ico` is `favicon.ico`. */
  favicon?: string
  /** Where each static form posts to, by its `formId`; `passwords` where that address is a sign-in service. */
  forms?: Map<string, { to: string; passwords?: true }>
} & TrackerOptions // `head` and `analytics`, as read: every caller takes them through `trackerOptions`

/**
 * The one reader of that setting, given the text of culm.json: true only when the whole text parses and holds the literal `true`.
 * A text with a parse error is off even where the parser recovers a value from it.
 */
export function agentsMayTurnToolsOn(text: string): boolean {
  try {
    const { value, errors } = parseFile(text)
    return (
      !errors.length &&
      isObj(value) &&
      isObj(value.agents) &&
      value.agents.mayTurnToolsOn === true
    )
  } catch {
    return false
  }
}

/** The listed plug-ins, by what became of each; the built-in ones are in neither list. */
export type PluginRecord = {
  loaded: {
    name: string
    npmVersion: string
    root: string
    /** This one supplied the site's tool script: the registry holds it under the declared name, the commands print this one. */
    toolScript?: true
    /** Loaded from a folder of the command line (`--plugin`): the hash of its code. */
    hash?: string
  }[]
  refused: { name: string; reason: string }[]
}

/** The one rule for the `limits` of culm.json that a build and a store's `limitsAt` both use: what the site changes (`css`), `{}` when it sets none, `undefined` when `css` is not a whole number from 1 or `false`. */
export function readLimits(value: unknown): Limits | undefined {
  if (value === undefined) return {}
  if (!isObj(value)) return undefined
  const css = value.css
  if (css === undefined) return {}
  return css === false ||
    (typeof css === 'number' && Number.isInteger(css) && css >= 1)
    ? { css }
    : undefined
}

export async function loadPlugins(
  dir: string,
  files: ReadonlyMap<string, string>,
  packages?: Packages,
  /** Folders of plug-ins being written, which a person's command line named: they stand in for a listed plug-in of the same name, and are added after the listed ones otherwise. */
  folders: readonly string[] = [],
): Promise<{
  registry: Registry
  config: ProjectConfig
  problems: Located[]
  notices: Located[]
  plugins: PluginRecord
}> {
  // the packages are read before anything is registered: the registry has to know every package's name, so a plug-in that is
  // named like one is held to framed whatever it declares
  const pk = packages ?? (await readPackages(dir))
  let registry = createRegistry({
    packages: [...pk.states.keys()].map(name => ({ name })),
  })
  const config: ProjectConfig = { plugins: [], out: 'dist' }
  const problems: Located[] = [...pk.problems]
  const notices: Located[] = []
  const record: PluginRecord = { loaded: [], refused: [] }
  let gpu = false
  const local = new Map<string, PluginFolder>()
  const failed = new Set<string>()
  for (const folder of folders) {
    const r = await loadPluginFolder(dir, folder)
    if ('problem' in r) {
      problems.push(r.problem)
      failed.add(r.name)
    } else local.set(r.name, r)
  }
  const use = (
    name: string,
    plugin: Plugin,
    from: { root: string; version: unknown; hash?: string },
  ) => {
    const had = registry.toolScript()
    registry.use(plugin)
    const v = from.version
    record.loaded.push({
      name,
      npmVersion:
        typeof v === 'string' && /^[0-9A-Za-z.+-]{1,40}$/.test(v)
          ? v
          : 'unknown',
      root: from.root,
      ...(!had && registry.toolScript() && { toolScript: true }),
      ...(from.hash && { hash: from.hash }),
    })
  }

  // Reads one JSON file; every problem it reports carries the file and, where the path is known, the line.
  const read = (file: string) => {
    const f = parseFile(files.get(file) ?? '')
    const bad = (
      code: Problem['code'],
      message: string,
      path: JsonPath = [],
      more: Partial<Problem> = {},
    ) => {
      const at = f.at(path)
      problems.push({
        code,
        message,
        file,
        line: at?.line,
        column: at?.column,
        ...more,
      })
    }
    // one problem for a file: the first error
    const e = f.errors[0]
    if (e)
      problems.push({
        code: 'INVALID_DOCUMENT',
        message: `Invalid JSON: ${e.message}.`,
        file,
        line: e.line,
        column: e.column,
      })
    return { value: f.value, bad, at: f.at }
  }

  if (!files.has('culm.json'))
    problems.push({
      code: 'INVALID_DOCUMENT',
      message: 'culm.json is missing.',
      file: 'culm.json',
    })
  else {
    const syntax = problems.length
    const { value, bad } = read('culm.json')
    if (problems.length > syntax) {
      // a broken culm.json is one problem; its recovered fields are not used
    } else if (!isObj(value))
      bad('INVALID_DOCUMENT', 'culm.json must be an object.')
    else {
      const {
        plugins,
        out,
        images,
        features,
        host,
        agents,
        limits,
        favicon,
        forms,
        analytics,
        head,
      } = value
      if (agents !== undefined) {
        if (
          isObj(agents) &&
          (agents.mayTurnToolsOn === undefined ||
            typeof agents.mayTurnToolsOn === 'boolean')
        )
          config.agents = {
            mayTurnToolsOn: agentsMayTurnToolsOn(files.get('culm.json')!),
          }
        else
          bad(
            'INVALID_DOCUMENT',
            '"agents" must be an object; its "mayTurnToolsOn" is true or false.',
            ['agents'],
          )
      }
      if (host !== undefined) {
        if (!HOSTS.includes(host as never))
          bad(
            'INVALID_DOCUMENT',
            `"host" must be one of ${HOSTS.join(', ')}.`,
            ['host'],
          )
        else config.host = host as (typeof HOSTS)[number]
      }
      if (features !== undefined) {
        if (!isObj(features))
          bad('INVALID_DOCUMENT', 'features must be an object.', ['features'])
        else {
          for (const key of Object.keys(features))
            if (!['gpu', 'llms', 'feed'].includes(key))
              bad('INVALID_DOCUMENT', 'Unknown feature.', ['features', key])
          if (features.llms === true) config.features = { llms: true }
          else if (features.llms !== undefined && features.llms !== false)
            bad('INVALID_DOCUMENT', 'features.llms must be a boolean.', [
              'features',
              'llms',
            ])
          if (features.feed !== undefined) {
            const wrong = feedWrong(features.feed)
            if (wrong) bad('INVALID_DOCUMENT', wrong, ['features', 'feed'])
            else
              config.features = {
                ...config.features,
                feed: features.feed as Feed,
              }
          }
          if (features.gpu === true) gpu = true
          else if (features.gpu !== undefined && features.gpu !== false)
            bad('INVALID_DOCUMENT', 'features.gpu must be a boolean.', [
              'features',
              'gpu',
            ])
        }
      }
      if (limits !== undefined) {
        if (!isObj(limits))
          bad('INVALID_DOCUMENT', 'limits must be an object.', ['limits'])
        else {
          const host: { depth?: number; appScripts?: number } = {}
          for (const key of Object.keys(limits))
            if (key !== 'css' && !Object.hasOwn(HOST_LIMITS, key))
              bad(
                'INVALID_DOCUMENT',
                'Unknown limit. A site can change css, depth and appScripts.',
                ['limits', key],
              )
          for (const key of ['depth', 'appScripts'] as const) {
            const v = limits[key]
            const { from, to } = HOST_LIMITS[key]
            if (
              Number.isInteger(v) &&
              (v as number) >= from &&
              (v as number) <= to
            )
              host[key] = v as number
            else if (v !== undefined)
              bad(
                'INVALID_DOCUMENT',
                `limits.${key} must be a whole number from ${from} to ${to}. ${
                  typeof v == 'number' && v < from
                    ? `A limit can only be raised: raise it to at least ${from} or remove it.`
                    : `Use a whole number in that range or remove it.`
                }`,
                ['limits', key],
              )
          }
          if (Object.keys(host).length) config.hostLimits = host
          const read = readLimits(limits)
          if (read?.css !== undefined) config.limits = read
          else if (!read)
            bad(
              'INVALID_DOCUMENT',
              'limits.css must be a whole number from 1, or false for no ceiling.',
              ['limits', 'css'],
            )
        }
      }
      if (favicon !== undefined) {
        if (isFavicon(favicon)) config.favicon = favicon.slice('assets/'.length)
        else bad('INVALID_DOCUMENT', FAVICON_SAYS, ['favicon'])
      }
      if (forms !== undefined) {
        if (!isObj(forms))
          bad(
            'INVALID_DOCUMENT',
            '"forms" must be an object: the formId of a form, and the address it posts to.',
            ['forms'],
          )
        else
          for (const [id, v] of Object.entries(forms)) {
            const at: JsonPath = ['forms', id]
            const own = isObj(v) ? v : { to: v }
            const extra = Object.keys(own).find(
              k => k !== 'to' && k !== 'passwords',
            )
            if (extra !== undefined)
              bad(
                'INVALID_DOCUMENT',
                `A form's address has no "${extra.slice(0, 40)}" setting; it holds to and passwords.`,
                [...at, extra],
              )
            else if (
              own.passwords !== undefined &&
              typeof own.passwords !== 'boolean'
            )
              bad(
                'INVALID_DOCUMENT',
                '"passwords" is true where the address is a sign-in service that expects a password.',
                [...at, 'passwords'],
              )
            else if (typeof own.to !== 'string' || !postable(own.to))
              bad(
                'INVALID_DOCUMENT',
                `The address of the form "${id.slice(0, 60)}" must be https://host/path, or a path of this site that starts with one "/" (http://localhost for a test).`,
                isObj(v) ? [...at, 'to'] : at,
              )
            else
              (config.forms ??= new Map()).set(id, {
                to: own.to,
                ...(own.passwords ? { passwords: true as const } : {}),
              })
          }
      }
      // every key of these two is judged, none is dropped; the compile step judges the head tags again
      if (analytics !== undefined) {
        const read = readAnalytics(analytics, (m, p) =>
          bad('INVALID_DOCUMENT', m, p),
        )
        if (read) config.analytics = read
      }
      if (head !== undefined) {
        const read = readHead(head, (m, p) => bad('INVALID_DOCUMENT', m, p))
        if (read) config.head = read
      }
      if (images !== undefined) {
        if (!isObj(images))
          bad('INVALID_DOCUMENT', '"images" must be an object.', ['images'])
        else {
          const img: ImageConfig = {}
          if (images.provider !== undefined) {
            if (
              typeof images.provider !== 'string' ||
              !IMAGE_PROVIDERS.includes(images.provider as never)
            )
              bad(
                'INVALID_DOCUMENT',
                `"images.provider" must be one of ${IMAGE_PROVIDERS.join(', ')}.`,
                ['images', 'provider'],
              )
            else img.provider = images.provider as ImageConfig['provider']
          }
          if (images.model !== undefined) {
            if (typeof images.model !== 'string' || !images.model.trim())
              bad('INVALID_DOCUMENT', '"images.model" must be text.', [
                'images',
                'model',
              ])
            else img.model = images.model.trim()
          }
          if (images.endpoint !== undefined) {
            if (
              typeof images.endpoint !== 'string' ||
              !endpointOk(images.endpoint)
            )
              bad(
                'INVALID_DOCUMENT',
                '"images.endpoint" must be an https:// URL (http:// only for this machine).',
                ['images', 'endpoint'],
              )
            else img.endpoint = images.endpoint
          }
          config.images = img
        }
      }
      // what a person says of the packages of the project: every key and value is judged, none is dropped
      const entries: PackageEntry[] = [...pk.states.keys()].map(name => ({
        name,
      }))
      if (value.packages !== undefined) {
        if (!isObj(value.packages))
          bad(
            'INVALID_DOCUMENT',
            '"packages" must be an object with a key for each package.',
            ['packages'],
          )
        else
          for (const [name, c] of Object.entries(value.packages)) {
            const at: JsonPath = ['packages', name]
            const held = pk.states.get(name)
            if (!held) {
              bad(
                'INVALID_DOCUMENT',
                `culm.json has settings for the package "${name.slice(0, 40)}", which culm.lock.json does not list.`,
                at,
              )
              continue
            }
            if (!isObj(c)) {
              bad(
                'INVALID_DOCUMENT',
                'The settings of a package are an object: trusted, sources.',
                at,
              )
              continue
            }
            const own: PackageConfig = {}
            for (const k of Object.keys(c))
              if (k !== 'trusted' && k !== 'sources')
                bad(
                  'INVALID_DOCUMENT',
                  `A package has no "${k.slice(0, 40)}" setting; it holds trusted and sources.`,
                  [...at, k],
                )
            if (c.trusted === true) own.trusted = true
            else if (c.trusted !== undefined)
              bad('INVALID_DOCUMENT', '"trusted" is true or left out.', [
                ...at,
                'trusted',
              ])
            if (c.sources !== undefined) {
              if (!isObj(c.sources))
                bad(
                  'INVALID_DOCUMENT',
                  '"sources" is an object: the name the package gives a source, and the name of the site\'s source it is bound to.',
                  [...at, 'sources'],
                )
              else {
                own.sources = {}
                for (const [from, to] of Object.entries(c.sources)) {
                  const here: JsonPath = [...at, 'sources', from]
                  if (!nameOk(from) || typeof to !== 'string' || !nameOk(to))
                    bad(
                      'INVALID_DOCUMENT',
                      'A source is bound by names: a lower-case letter, then up to 31 letters or digits, on each side.',
                      here,
                    )
                  else if (!held.entry.facts.sources.includes(from))
                    bad(
                      'INVALID_DOCUMENT',
                      `The package "${name}" does not ask for a source called "${from}".`,
                      here,
                    )
                  else own.sources[from] = to
                }
              }
            }
            ;(config.packages ??= {})[name] = own
          }
      }
      // only an approved package is ever trusted, and only by what this file says
      const entry = (e: PackageEntry): PackageEntry => {
        const own = config.packages?.[e.name]
        const ok = pk.states.get(e.name)?.status === 'approved'
        return {
          name: e.name,
          ...(ok && own?.trusted === true ? { trusted: true as const } : {}),
          ...(own?.sources ? { sources: own.sources } : {}),
        }
      }
      registry = createRegistry({
        ...(gpu ? { gpu: { enabled: true } } : {}),
        ...(config.hostLimits ? { limits: config.hostLimits } : {}),
        packages: entries.map(entry),
      })
      if (plugins !== undefined && !Array.isArray(plugins))
        bad('INVALID_DOCUMENT', '"plugins" must be a list of package names.', [
          'plugins',
        ])
      else
        for (const [i, name] of (plugins ?? ([] as unknown[])).entries()) {
          if (typeof name !== 'string' || !name) {
            bad('INVALID_DOCUMENT', 'A plug-in must be a package name.', [
              'plugins',
              i,
            ])
            continue
          }
          config.plugins.push(name)
          const refuse = (code: Problem['code'], why: string) => {
            // the name and what plug-in code throws are author text: one line, nothing that moves a terminal
            const reason = short(why, 5000)
            bad(code, reason, ['plugins', i])
            record.refused.push({ name, reason })
          }
          // its folder has said why already
          if (failed.has(name)) continue
          const own = local.get(name)
          if (own) {
            local.delete(name)
            try {
              use(name, own.plugin, own)
            } catch (e) {
              refuse(
                'INVALID_DOCUMENT',
                `Plug-in "${name}" was refused: ${e instanceof Error ? e.message : String(e)}`,
              )
            }
            continue
          }
          const found = entryOf(dir, name)
          if ('error' in found) {
            refuse('INVALID_DOCUMENT', found.error)
            continue
          }
          // The entry too: a package root above the project can name a file inside it, and then the path shown is that file.
          const within = [found.root, found.entry].find(path =>
            insideProject(dir, path),
          )
          if (within !== undefined) {
            refuse(
              'POLICY_VIOLATION',
              `Plug-in "${name}" is inside the project (${within}). A code plug-in is loaded only from node_modules. While you write it, run: culm dev --plugin ${relative(realOf(dir), found.root).replace(/^(?!\.\.?([\\/]|$))/, './')}`,
            )
            continue
          }
          try {
            const mod = (await import(pathToFileURL(found.entry).href)) as {
              default?: Plugin
            }
            use(name, mod.default as Plugin, found)
          } catch (e) {
            refuse(
              'INVALID_DOCUMENT',
              `Plug-in "${name}" was refused: ${e instanceof Error ? e.message : String(e)}`,
            )
          }
        }
      for (const [name, own] of local) {
        config.plugins.push(name)
        try {
          use(name, own.plugin, own)
        } catch (e) {
          const reason = short(e instanceof Error ? e.message : String(e), 5000)
          problems.push({
            code: 'INVALID_DOCUMENT',
            message: `Plug-in "${name}" was refused: ${reason}`,
          })
          record.refused.push({ name, reason })
        }
      }
      if (out !== undefined) {
        const ok =
          typeof out === 'string' &&
          !out.includes('\0') &&
          !isAbsolute(out) &&
          !/^(\.\.([\\/]|$))/.test(relative(dir, resolve(dir, out))) &&
          relative(dir, resolve(dir, out)) !== '' &&
          !RESERVED.test(relative(dir, resolve(dir, out)))
        if (ok) config.out = out as string
        else
          bad(
            'POLICY_VIOLATION',
            '"out" must be a folder inside the project.',
            ['out'],
          )
      }
    }
  }

  // The local plug-in: blocks/*.json and the fields of data/*.json.
  const names = (dirName: 'blocks' | 'data') =>
    [...files.keys()]
      .filter(k => k.startsWith(`${dirName}/`) && readByPlugins(k))
      .sort()
  const sources: DataSource[] = []
  // A data file that failed is already one problem; the blocks that name its source are not told again.
  let lostSource = false
  for (const file of names('data')) {
    const syntax = problems.length
    const { value, bad } = read(file)
    if (problems.length > syntax) {
      lostSource = true
      continue
    }
    if (!isObj(value) || !isObj(value.fields)) {
      bad('INVALID_DOCUMENT', 'A data file needs "fields".')
      lostSource = true
      continue
    }
    const types = Object.entries(value.fields).filter(([, t]) => !validType(t))
    for (const [k] of types)
      bad(
        'INVALID_DOCUMENT',
        `Field "${k.slice(0, 40)}" has an unknown type: it is "text", "number", "boolean", "list" (of texts), or { "rows": { … } } with fields of its own. A picture or a link is "text".`,
        ['fields', k],
      )
    if (types.length) {
      lostSource = true
      continue
    }
    const source: DataSource = {
      name: basename(file, '.json'),
      fields: value.fields as DataSource['fields'],
      sample: [],
    }
    const rows = value.rows ?? []
    // The rows are the loader's to report (loadFiles); a source whose rows fail is declared without them.
    sources.push({
      ...source,
      sample: checkRows(source, rows).length ? [] : (rows as Row[]),
    })
  }
  const blocks: BlockDef[] = []
  const siteFile = files.has('site.json')
    ? parseFile(files.get('site.json')!).value
    : undefined
  // styles that do not check are site.json's problem, told there
  const siteStyles =
    isObj(siteFile) && isObj(siteFile.styles)
      ? checkSiteStyles(
          { ...defaultSiteStyles(PLAIN), ...siteFile.styles },
          new Set(registry.styles().colors.map(c => c.id)),
        ).styles
      : undefined
  const owner = new Map<string, string>()
  for (const file of names('blocks')) {
    const before = problems.length
    const { value, bad, at } = read(file)
    if (problems.length > before) continue
    if (!isObj(value)) {
      bad('INVALID_DOCUMENT', 'A block file must be an object.')
      continue
    }
    if ('onInsert' in value)
      bad(
        'POLICY_VIOLATION',
        'A block file cannot name a function: "onInsert".',
        ['onInsert'],
      )
    if (Array.isArray(value.settings))
      for (const [i, s] of value.settings.entries()) {
        const here: JsonPath = ['settings', i]
        if (!isObj(s)) {
          bad('INVALID_DOCUMENT', 'A setting must be an object.', here)
        } else if ('fn' in s)
          bad(
            'POLICY_VIOLATION',
            'A block file cannot name a function: "fn".',
            [...here, 'fn'],
          )
        else
          for (const [what, path] of settingProblems(s))
            bad('INVALID_DOCUMENT', `A setting needs ${what}.`, [
              ...here,
              ...(path[0]! in s ? path : []),
            ])
      }
    const need = (ok: boolean, what: string, path: JsonPath) => {
      if (!ok) bad('INVALID_DOCUMENT', `A block needs ${what}.`, path)
    }
    need(
      typeof value.id === 'string' && ID_RE.test(value.id),
      'an "id" of 1 to 20 lower-case letters and digits',
      ['id'],
    )
    need(
      Number.isInteger(value.version) && (value.version as number) >= 1,
      'a positive integer "version"',
      ['version'],
    )
    need(typeof value.name === 'string' && value.name !== '', 'a "name"', [
      'name',
    ])
    need(typeof value.category === 'string', 'a "category"', ['category'])
    need(Array.isArray(value.settings), '"settings" as a list', ['settings'])
    if (!Array.isArray(value.looks) || !value.looks.length)
      bad('INVALID_DOCUMENT', 'A block needs "looks" as a non-empty list.', [
        'looks',
      ])
    else
      for (const [i, l] of value.looks.entries()) {
        const here: JsonPath = ['looks', i]
        if (!isObj(l) || typeof l.id !== 'string' || !isObj(l.tree)) {
          bad('INVALID_DOCUMENT', 'A look needs an "id" and a "tree".', here)
          continue
        }
        const doc = emptySite('x', PLAIN)
        doc.pages[0]!.root = l.tree as Node
        // the block goes on the site's pages, so it may use the site's styles
        if (siteStyles) doc.styles = siteStyles
        for (const p of validateSite(doc, withSources(registry, sources))) {
          if (lostSource && p.code === 'UNKNOWN_SOURCE') continue
          const part = p.nodeId && partPath(l.tree as Node, p.nodeId)
          const rest = (p.path ?? '')
            .replace(/^pages\.0\.root\.?/, '')
            .split('.')
            .filter(Boolean)
          const path: JsonPath = [
            ...here,
            'tree',
            ...(part || []),
            ...rest.map(x => (/^\d+$/.test(x) ? +x : x)),
          ]
          let n = path.length
          while (n > here.length + 1 && !at(path.slice(0, n))) n--
          bad(
            p.code,
            `In block "${String(value.id).slice(0, 40)}": ${p.message.replace(
              /^The top block of a page, header or footer cannot be `([^`]*)`\.$/,
              'its top block cannot be `$1`, only a container such as a box or a column. Put it in one, or make it a component: a file in pieces/ may be a text alone.',
            )}`,
            path.slice(0, n),
          )
        }
      }
    if (problems.length > before) continue
    const id = (value as unknown as BlockDef).id
    const taken = owner.get(id)
    if (taken || registry.block(id)) {
      bad(
        'INVALID_DOCUMENT',
        `Block "${id}" is already defined${taken ? ` in ${taken}` : ' by a plug-in'}.`,
        ['id'],
      )
      continue
    }
    owner.set(id, file)
    blocks.push(value as unknown as BlockDef)
  }
  try {
    registry.use({
      ...LOCAL,
      blocks,
      sources,
    })
  } catch (e) {
    problems.push({
      code: 'INVALID_DOCUMENT',
      message: `Local blocks and data were refused: ${e instanceof Error ? e.message : String(e)}`,
    })
  }
  // The islands of the folder are the person's own files: they run in the page, so they are a plug-in of their own, in-page.
  const islands = loadIslands(files, read, problems, notices, name =>
    surfacePage(dir, name),
  )
  if (islands.length)
    try {
      registry.use({
        name: 'local-islands',
        version: 1,
        api: [API_VERSION],
        runs: ['build', 'browser'],
        trust: 'in-page',
        islands,
      })
    } catch (e) {
      problems.push({
        code: 'INVALID_DOCUMENT',
        message: `Local islands were refused: ${e instanceof Error ? e.message : String(e)}`,
      })
    }
  // The packages, last: the person's own plug-ins and islands come first, so a package can never take a name from them. Each approved
  // package is registered here, by the loader, as a plug-in named like its folder (the lock's key) and `framed`: nothing the package
  // says of itself decides its name or its trust, its manifest is data and none of its code runs here.
  const view = new Map<string, PackageState>()
  for (const [name, h] of pk.states) {
    const { entry, problems: own, ...state } = h
    void entry
    const sources = config.packages?.[name]?.sources ?? {}
    let now: PackageState = { ...state, sources }
    problems.push(...own)
    if (h.status === 'unapproved')
      notices.push({
        code: 'POLICY_VIOLATION',
        message: `The package "${name}" is waiting for approval; it is not used until a person runs: culm approve ${name}`,
        file: LOCK_FILE,
        line: 1,
        column: 1,
      })
    if (h.status === 'approved')
      try {
        registry.use(
          packagePlugin(name, h.files!, h.manifest!, sources, problems),
        )
      } catch (e) {
        now = { ...now, status: 'invalid' }
        problems.push({
          code: 'INVALID_DOCUMENT',
          message: `The package "${name}" was refused: ${e instanceof Error ? e.message : String(e)}`,
          file: LOCK_FILE,
          line: 1,
          column: 1,
        })
      }
    view.set(name, now)
  }
  setPackages(registry, view)
  return { registry, config, problems, notices, plugins: record }
}

/** An address a form may post to: one the page's policy can also name, which `http://127.0.0.1` is not. */
const postable = (to: string): boolean =>
  /^\/(?![/\\])[^\\\x00-\x20\x7f]*$/.test(to) ||
  (/^https?:\/\/[^\\\x00-\x20\x7f]+$/i.test(to) &&
    endpointOk(to) &&
    /^https:\/\/[a-z0-9.-]+(:\d+)?$|^http:\/\/localhost(:\d+)?$/.test(
      new URL(to).origin,
    ))

const endpointOk = (raw: string): boolean => {
  try {
    const u = new URL(raw)
    return (
      !u.username &&
      !u.password &&
      (u.protocol === 'https:' ||
        (u.protocol === 'http:' &&
          ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname)))
    )
  } catch {
    return false
  }
}
