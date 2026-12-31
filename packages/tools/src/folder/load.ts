import { createHash } from 'node:crypto'
import { isUtf8 } from 'node:buffer'
import { readFile } from 'node:fs/promises'
import { posix, resolve } from 'node:path'
import { ID_RE, PLAIN, isObj } from '../shared.ts'
import { refusal, walkFiles } from './files.ts'
import {
  SCHEMA_VERSION,
  TARGET_KEYS,
  applySetting,
  checkRows,
  chromeRoots,
  defaultSiteStyles,
  insertBlock,
  kindSpec,
  migrate,
  motionsOf,
  stepRefs,
  targetOf,
  walk,
  languageTarget,
} from '@culmjs/core'
import type {
  Component,
  ComponentProp,
  Data,
  DataSource,
  Look,
  Node,
  Page,
  Problem,
  PropValue,
  Registry,
  Row,
  SiteDocument,
  Slot,
  TreeRef,
} from '@culmjs/core'
import {
  notUsable,
  packageFile,
  packagesOf,
  type PackageState,
} from '../packages/view.ts'
import {
  allProblems,
  ownerOf,
  validateOnce,
} from '@culmjs/core/internal/projection'
import { derivedId } from './ids.ts'
import { parseFile, type JsonPath } from './jsonc.ts'
import { islandFile, islandModule } from './islands.ts'
import {
  MD_PIECES,
  MD_TEXT,
  isMarkdown,
  mdSlug,
  readFront,
  readMarkdown,
  type Front,
  type MdPiece,
  type MdSite,
} from './markdown.ts'
import { readByPlugins, type Located } from './plugins.ts'
import { makeSourceMap, treeKey } from './sourceMap.ts'
import {
  loadShaders,
  parseDescriptor,
  readShaderFiles,
  type ShaderFiles,
} from './shaders.ts'
import {
  longForm,
  longOverrides,
  writtenAt,
  type Long,
  type Refused,
} from './short.ts'
import type { Origin, SourceMap } from './sourceMap.ts'

export type { Origin, SourceMap } from './sourceMap.ts'

export type LoadOptions = {
  /**
   * The caller holds the problems of `loadPlugins` (culm.json, blocks/, the fields of data/), so a syntax error in one of those files
   * is not reported again; the load still returns no document. Alone, `loadFiles` reports every broken file once.
   */
  alreadyReported?: boolean
  /** The schema version the pieces of this load were written for; older than core's, they are brought up in memory first. Packages carry theirs in the manifest. */
  pieceSchema?: number
  /** The registry is not whole (a plug-in failed), so what the site says of it cannot be told: the first problems only, as one run finds them. */
  registryFailed?: boolean
  /** The data files `loadPlugins` refused, by the name of their source: what names one is not told again. */
  lostSources?: readonly string[]
}

export type Loaded = {
  /** Absent when a file could not be read into a document; present, with problems, when only validation failed. */
  doc: SiteDocument | undefined
  map: SourceMap
  data: Data
  /** every file read, project-relative, in path order */
  files: { path: string; sha256: string; text: string }[]
  notices: Located[]
  problems: Located[]
  /** With problems: the site without what they refuse, to compile for what only a compile finds. Never to be written or served. */
  rest?: { doc: SiteDocument; follows: (p: Problem) => boolean }
}
/** By file, then line; what has no line comes first. */
export const inFileOrder = <T extends Located>(problems: T[]): T[] =>
  [...problems].sort(
    (a, b) =>
      Number(a.line !== undefined) - Number(b.line !== undefined) ||
      (a.file ?? '').localeCompare(b.file ?? '', 'en') ||
      (a.line ?? 0) - (b.line ?? 0) ||
      (a.column ?? 0) - (b.column ?? 0),
  )
/** The notices of a load that belong beside the findings of a check. */
export const checkNotices = (l: Loaded): Located[] =>
  l.notices.filter(
    n =>
      n.path === 'accept' ||
      n.path === 'inMenu' ||
      n.path === 'link' ||
      n.file?.startsWith('islands/'),
  )

/** Only a menu of the site's pages reads inMenu. A piece counts where it is used. */
function usesSiteMenu(doc: SiteDocument): boolean {
  const pieces = new Map(doc.components.map(c => [c.id, c.root]))
  const hasMenu = (n: Node): boolean => {
    if (n.kind === 'menu') return (n.props?.which ?? 'menu') === 'menu'
    if (n.kind === 'instance' && n.component) {
      const root = pieces.get(n.component)
      if (root) {
        pieces.delete(n.component)
        if (hasMenu(root)) return true
      }
    }
    return n.children?.some(hasMenu) ?? false
  }
  return (
    chromeRoots(doc).some(hasMenu) ||
    doc.pages.some(p => p.on && hasMenu(p.root))
  )
}

// ---------------------------------------------------------------- reading

type Scan = {
  files: Map<string, string>
  refused: Map<string, string>
  /** The folder could not be read at all: the one problem, and no files. */
  unreadable?: Located
}

/** Whether macOS made the file: on a disk that keeps no extended attributes (exFAT, FAT) those of `home.json` go in `._home.json`. */
const attributes = (rel: string) => /(^|\/)\._[^/]*$/.test(rel)

/** Reads project JSON, the Markdown pages and referenced local shader pairs. Refused links are never read. */
export async function readFolder(dir: string): Promise<Scan> {
  let walked
  let islandsWalked
  try {
    walked = await walkFiles(
      dir,
      ['culm.json', 'site.json', 'pages', 'pieces', 'blocks', 'data'],
      rel => !attributes(rel) && (rel.endsWith('.json') || isMarkdown(rel)),
    )
    // islands/<name>.js is the module text: read as text for its hash, never run; kept inside islands/ to match islandHashes
    islandsWalked = await walkFiles(
      dir,
      ['islands'],
      rel => !attributes(rel) && islandFile(rel),
      true,
    )
  } catch (e) {
    return {
      files: new Map(),
      refused: new Map(),
      unreadable: {
        code: 'INVALID_DOCUMENT',
        message: `The folder "${dir}" cannot be read: ${e instanceof Error ? e.message : String(e)}`,
      },
    }
  }
  const files = new Map([...walked.files, ...islandsWalked.files])
  const refused = new Map([...walked.refused, ...islandsWalked.refused])
  const texts = new Map<string, string>()
  await Promise.all(
    [...files].map(async ([rel, abs]) => {
      try {
        const bytes = await readFile(abs)
        // Culm edits a file from its text, so bytes that text cannot hold would be lost. The code of an island is never written.
        if (!isUtf8(bytes) && !islandModule(rel))
          refused.set(rel, 'it is not UTF-8 text. Save it as UTF-8')
        else texts.set(rel, bytes.toString('utf8'))
      } catch {
        refused.set(rel, 'it could not be read')
      }
    }),
  )
  await readShaderFiles(dir, texts, refused)
  return {
    files: new Map([...texts].sort(([a], [b]) => (a < b ? -1 : 1))),
    refused,
  }
}

/** Project sources, including referenced effects/, as project-relative paths to text. */
export async function readProject(dir: string): Promise<Map<string, string>> {
  return (await readFolder(dir)).files
}

// ---------------------------------------------------------------- loading

export const defaultSlot = (parent: string | undefined): Slot =>
  parent === 'free'
    ? { x: 0, y: 0, w: 6, h: 4, z: 0 }
    : parent === 'row' || parent === 'column'
      ? { grow: 0, align: 'stretch' }
      : parent === 'grid'
        ? { cols: 1, rows: 1 }
        : {}

/** Said by the loader and the writer alike. */
export const USE_TOOL =
  'A piece use cannot carry a tool itself. Write it in "overrides", under the id of the part that runs it.'

export const INSTANCE_FIELDS = new Set([
  'slot',
  'placement',
  'hide',
  'showIf',
  'showIfAny',
  'locked',
  'overrides',
  'bind',
  'children',
])

export function folderFingerprint(
  files: ReadonlyMap<string, string>,
  refused: ReadonlyMap<string, string> = new Map(),
): string {
  const h = createHash('sha256')
  for (const [p, t] of [...files].sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0,
  ))
    h.update(`F:${p.length}:${p}:${t.length}:${t}\0`)
  for (const [p, r] of [...refused].sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0,
  ))
    h.update(`R:${p.length}:${p}:${r.length}:${r}\0`)
  return h.digest('hex')
}

// the list tools' actions, the last of core's TARGET_KEYS
const TOOL_KEYS = new Set<string>(
  TARGET_KEYS.slice(TARGET_KEYS.indexOf('copy')),
)
/** `<package>/<component>`: how a piece of an approved package is used. A piece file's path always ends in `.json`, so the two never meet. */
const PACKAGE_REF = /^([a-z][a-z0-9-]{0,31})\/([a-z][a-z0-9-]{0,31})$/

/** The value with each live source a package names by its own name replaced by the site's source it is bound to. */
function rebound(v: unknown, bind: Record<string, string>): unknown {
  if (Array.isArray(v)) return v.map(x => rebound(x, bind))
  if (!isObj(v)) return v
  return Object.fromEntries(
    Object.entries(v).map(([k, x]) => [
      k,
      k === 'live' &&
      isObj(x) &&
      typeof x.source === 'string' &&
      Object.hasOwn(bind, x.source)
        ? { ...(rebound(x, bind) as object), source: bind[x.source] }
        : rebound(x, bind),
    ]),
  )
}

async function build(
  files: ReadonlyMap<string, string>,
  registry: Registry,
  refused: ReadonlyMap<string, string>,
  opts: LoadOptions,
): Promise<Loaded> {
  const problems: Located[] = []
  const notices: Located[] = []
  const parsed = new Map<string, ReturnType<typeof parseFile>>()
  // The approved packages of the project, as the loader that built `registry` read them: their files are not project files
  // (nothing here lists, writes or hashes them), they are read through the registry and only from `packages/<name>/`.
  const pkgs = packagesOf(registry)
  const dec = new TextDecoder()
  const pkgText = (file: string): string | undefined => {
    const at = packageFile(file)
    const p = at && pkgs.get(at.name)
    const bytes =
      at && p?.status === 'approved' ? p.files?.get(at.file) : undefined
    return bytes === undefined ? undefined : dec.decode(bytes)
  }
  const pkgOf = (file: string): PackageState | undefined => {
    const at = packageFile(file)
    const p = at && pkgs.get(at.name)
    return p?.status === 'approved' ? p : undefined
  }
  const parse = (file: string) => {
    let f = parsed.get(file)
    if (!f) {
      const text = files.get(file) ?? pkgText(file) ?? ''
      parsed.set(
        file,
        (f = file.startsWith('effects/')
          ? parseDescriptor(text)
          : parseFile(text, 1)),
      )
    }
    return f
  }
  const origins = new Map<string, Origin>()
  const trees = new Map<string, TreeRef[]>()
  const pageFiles = new Map<string, string>()
  const pieceFiles = new Map<string, string>()
  const refs = new Map<string, string>()
  const shaders: ShaderFiles[] = []
  const uses = new Map<string, Origin[]>()
  const map = makeSourceMap({
    origins,
    trees,
    pages: pageFiles,
    pieces: pieceFiles,
    refs,
    shaders,
    uses,
    at: (file, path) => parse(file).at(path),
  })
  const record = (tree: TreeRef, id: string, o: Origin) => {
    const owner = pkgOf(o.file)
    const at = `${treeKey(tree)}|${id}`
    uses.set(at, [...(uses.get(at) ?? []), o])
    origins.set(
      at,
      owner
        ? { ...o, package: { name: owner.name, version: owner.version } }
        : o,
    )
    const list = trees.get(id) ?? []
    const key = treeKey(tree)
    if (!list.some(t => treeKey(t) === key)) {
      if (typeof tree !== 'string' && 'component' in tree) list.push(tree)
      else {
        const firstComp = list.findIndex(
          t => typeof t !== 'string' && 'component' in t,
        )
        if (firstComp >= 0) list.splice(firstComp, 0, tree)
        else list.push(tree)
      }
      trees.set(id, list)
    }
  }

  const say = (
    list: Located[],
    code: Problem['code'],
    message: string,
    file: string,
    path: JsonPath,
    more: Partial<Problem> = {},
  ) => {
    const at = parse(file).at(path)
    list.push({
      code,
      message,
      ...more,
      file,
      // a problem about a whole file is at line 1
      line: at?.line ?? (path.length ? undefined : 1),
      column: at?.column ?? (path.length ? undefined : 1),
    })
  }
  const bad = (
    message: string,
    file: string,
    path: JsonPath,
    code: Problem['code'] = 'INVALID_DOCUMENT',
    more: Partial<Problem> = {},
  ) => say(problems, code, message, file, path, more)

  const finish = (
    doc: SiteDocument | undefined,
    data: Data = { rows: {} },
  ): Loaded => ({
    doc,
    map,
    data,
    files: [...files]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([path, text]) => ({
        path,
        text,
        sha256: createHash('sha256').update(text).digest('hex'),
      })),
    notices,
    problems,
  })

  // What could not be read, for the checks to leave out what is wrong only because of it.
  const lostBlocks = new Set<string>()
  const badUses = new Set<string>()
  const lost = new Set<string>(opts.lostSources)
  /** The ids in a text that was not read: a link or a trigger to one is no second problem. */
  const lose = (text: string) => {
    for (const m of text.matchAll(/"(?:id|slug)"\s*:\s*"([^"]+)"/g))
      lost.add(m[1]!)
  }

  // A JSON syntax error in a page, a piece or a data file is that file's problem, and the rest is read without it; in any other file
  // it means no document. Each file has one owner of its problems: loadPlugins reports the files readByPlugins names; this reports
  // every other file (and the rows of data/).
  const unread = new Set<string>()
  let broken = false
  for (const [file] of files) {
    if (file.endsWith('.frag') || islandModule(file) || isMarkdown(file))
      continue
    const e = parse(file).errors[0]
    if (!e) continue
    if (/^(pages|pieces|data)\/.+\.json$/.test(file) && !opts.registryFailed) {
      unread.add(file)
      lose(files.get(file)!)
      lost.add(posix.basename(file, '.json'))
    } else broken = true
    if (!opts.alreadyReported || !readByPlugins(file))
      problems.push({
        code: 'INVALID_DOCUMENT',
        message: `Invalid JSON: ${e.message}.`,
        file,
        line: e.line,
        column: e.column,
      })
  }
  if (broken) return finish(undefined)

  // data/*.json -> rows
  const data: Data = { rows: {} }
  for (const file of files.keys()) {
    const m = /^data\/([^/]+)\.json$/.exec(file)
    if (!m || unread.has(file) || lost.has(m[1]!)) continue
    const v = parse(file).value
    if (!isObj(v) || !isObj(v.fields)) continue // loadPlugins reports a data file without fields
    const source: DataSource = {
      name: m[1]!,
      fields: v.fields as DataSource['fields'],
      sample: [],
    }
    const rows = v.rows ?? []
    const found = checkRows(source, rows)
    for (const p of found) {
      // "<name>.<row>.<field>" -> ['rows', row, field]
      const rest = (p.path ?? '').split('.').slice(1)
      const path: JsonPath = [
        'rows',
        ...rest.map(x => (/^\d+$/.test(x) ? +x : x)),
      ]
      bad(p.message, file, parse(file).at(path) ? path : ['rows'], p.code)
    }
    if (!found.length) data.rows[source.name] = rows as Row[]
    else lost.add(source.name)
  }

  // symbolic links the reader refused: reported where something refers to them, or at the link
  const refusalOf = (rel: string) => {
    for (const [p, why] of refused)
      if (rel === p || rel.startsWith(p + '/'))
        return [p, `${p} is refused: ${why}.`] as const
    return undefined
  }
  const reported = new Set<string>()
  const refer = (rel: string, file: string, path: JsonPath): boolean => {
    const hit = refusalOf(rel)
    if (!hit) return false
    reported.add(hit[0])
    bad(hit[1], file, path, 'POLICY_VIOLATION')
    return true
  }

  const written = (
    file: string,
    path: JsonPath,
    raw: Record<string, unknown>,
  ) => {
    if (raw.id === undefined) return undefined
    if (typeof raw.id === 'string' && raw.id !== '') return raw.id
    bad('"id" must be text.', file, [...path, 'id'])
    return undefined
  }
  const noted = (id: string, file: string, path: JsonPath) =>
    say(
      notices,
      'INVALID_NODE',
      `Node ${id} has no written id; its id is derived from its place in the file.`,
      file,
      path,
      { nodeId: id },
    )

  /** The fonts site.json lists, set once it is read. */
  let siteFonts: ReadonlySet<string> = new Set()
  const pieces = new Map<string, Component>()
  const attemptedPieces = new Set<string>()
  const stack: string[] = []

  /** The package names whose pieces were not loaded: their problems are already reported, once. */
  const blocked = new Set<string>()

  function loadPiece(rel: string): Component | undefined {
    const existing = pieces.get(rel)
    if (existing) return existing
    if (attemptedPieces.has(rel)) return undefined
    attemptedPieces.add(rel)
    if (unread.has(rel)) return undefined
    const owner = pkgOf(rel)
    const parsedPiece = parse(rel)
    if (owner && parsedPiece.errors[0]) {
      const e = parsedPiece.errors[0]
      problems.push({
        code: 'INVALID_DOCUMENT',
        message: `Invalid JSON: ${e.message}.`,
        file: rel,
        line: e.line,
        column: e.column,
      })
      return undefined
    }
    // a package asks for live sources by its own names; the project's culm.json says which of its own each one is
    const v = owner
      ? rebound(parsedPiece.value, owner.sources)
      : parsedPiece.value
    let id = derivedId(rel, [])
    if (!isObj(v) || !isObj(v.root)) {
      bad('A piece file needs a "root".', rel, [])
      return undefined
    }
    if (v.id !== undefined) {
      if (typeof v.id === 'string' && ID_RE.test(v.id)) id = v.id
      else {
        bad('A piece "id" is 1 to 20 lowercase letters and digits.', rel, [
          'id',
        ])
        return undefined
      }
    }
    const twin = [...pieces.entries()].find(([, c]) => c.id === id)
    if (twin) {
      bad(`The piece id "${id}" is also used by ${twin[0]}.`, rel, ['id'])
      bad(`The piece id "${id}" is also used by ${rel}.`, twin[0], ['id'])
      return undefined
    }
    // written wrongly, an empty list would hide the mistake and refuse what each use gives instead
    if (v.settings !== undefined && !Array.isArray(v.settings)) {
      bad('"settings" must be a list of the settings a use may give.', rel, [
        'settings',
      ])
      return undefined
    }
    if (v.variants !== undefined && !Array.isArray(v.variants)) {
      bad('"variants" must be a list of what each choice changes.', rel, [
        'variants',
      ])
      return undefined
    }
    if (v.name !== undefined && typeof v.name !== 'string')
      bad('"name" must be text.', rel, ['name'])
    let comp: Component = {
      id,
      name: typeof v.name === 'string' && v.name ? v.name : rel,
      root: undefined as unknown as Node,
      props: (v.settings ?? []) as ComponentProp[],
      variants: (v.variants ?? []) as Component['variants'],
    }
    pieceFiles.set(id, rel)
    stack.push(rel)
    const root = nodeOf(rel, ['root'], v.root, undefined, { component: id })
    stack.pop()
    comp.root = root
    // a package does not decide what this site's check lets pass
    if (owner)
      walk(root, n => {
        if (n.accept === undefined) return
        delete n.accept
        say(
          notices,
          'POLICY_VIOLATION',
          `The package "${owner.name}" accepts findings of culm check on "${n.id}"; only the site may, so they count.`,
          rel,
          ['root'],
          { nodeId: n.id, path: 'accept' },
        )
      })
    if (owner) {
      const at = packageFile(rel)!
      const name = owner.manifest?.components.find(
        c => c.file === at.file,
      )?.name
      if (name) refs.set(rel, `${owner.name}/${name}`)
    }
    // a piece written for an older schema is brought up in memory, as a document would be; its file is never touched
    const schema = owner?.manifest?.schema ?? opts.pieceSchema ?? SCHEMA_VERSION
    if (schema < SCHEMA_VERSION) {
      const m = migrate({
        schemaVersion: schema,
        name: '',
        pages: [],
        components: [comp],
      })
      if (!m.ok) {
        bad(m.problem.message, rel, [])
        return undefined
      }
      comp = m.doc.components[0] as Component
    }
    pieces.set(rel, comp)
    return comp
  }

  /** The piece file of `<package>/<component>`, or undefined with the reason reported. */
  function packageRel(
    name: string,
    component: string,
    file: string,
    key: JsonPath,
  ): string | undefined {
    const p = pkgs.get(name)
    if (!p) {
      bad(
        `There is no package "${name}" in culm.lock.json; culm add puts one there.`,
        file,
        key,
      )
      return undefined
    }
    if (p.status !== 'approved') {
      bad(notUsable(p), file, key, 'POLICY_VIOLATION')
      return undefined
    }
    const c = p.manifest?.components.find(x => x.name === component)
    if (!c) {
      bad(
        `The package "${name}" has no component "${component.slice(0, 40)}".`,
        file,
        key,
        'INVALID_NODE',
        { allowed: (p.manifest?.components ?? []).map(x => x.name) },
      )
      return undefined
    }
    return blocked.has(name) ? undefined : `packages/${name}/${c.file}`
  }

  /** What a short form is refused for, at its place in the file. */
  const refuseShort = (
    refused: Refused[],
    file: string,
    path: JsonPath,
    nodeId: string,
  ) => {
    for (const r of refused)
      bad(r.message, file, [...path, ...r.path], 'INVALID_NODE', { nodeId })
  }

  /** The piece file `target` names, or undefined with the reason reported at `key` of `file`. A path is read from the folder of `from`. */
  function pieceRel(
    target: string,
    file: string,
    key: JsonPath,
    from = file,
  ): string | undefined {
    // inside a package, a use stays in that package's own files
    const home = packageFile(file)?.name
    let rel: string
    const ref = PACKAGE_REF.exec(target)
    if (ref) {
      if (home) {
        bad(
          'A piece of a package uses only the files of its own package.',
          file,
          key,
          'POLICY_VIOLATION',
        )
        return undefined
      }
      const found = packageRel(ref[1]!, ref[2]!, file, key)
      if (!found) return undefined
      rel = found
    } else {
      rel = posix.normalize(posix.join(posix.dirname(from), target))
      if (posix.isAbsolute(target) || rel === '..' || rel.startsWith('../')) {
        bad(
          `"${target}" is outside the project.`,
          file,
          key,
          'POLICY_VIOLATION',
        )
        return undefined
      }
      const into = packageFile(rel)?.name
      if (into !== home && (home || into)) {
        bad(
          home
            ? 'A piece of a package uses only the files of its own package.'
            : `"${target}" is inside packages/: a component of a package is used as "<package>/<component>".`,
          file,
          key,
          'POLICY_VIOLATION',
        )
        return undefined
      }
      if (refer(rel, file, key)) return undefined
      if (
        !(files.has(rel) || (home && pkgText(rel) !== undefined)) ||
        rel.endsWith('.frag') ||
        isMarkdown(rel)
      ) {
        bad(`The piece file ${rel} is missing.`, file, key)
        return undefined
      }
    }
    if (stack.includes(rel)) {
      bad(
        `${rel} uses itself: ${[...stack.slice(stack.indexOf(rel)), rel].join(' > ')}.`,
        file,
        key,
      )
      return undefined
    }
    return rel
  }

  function useOf(
    file: string,
    path: JsonPath,
    raw: Record<string, unknown>,
    parent: string | undefined,
    tree: TreeRef,
  ): Node | undefined {
    const target = raw.use
    const key = [...path, 'use']
    if (typeof target !== 'string' || target === '') {
      bad('"use" must be the path of a piece file.', file, key)
      return undefined
    }
    const rel = pieceRel(target, file, key)
    const comp = rel === undefined ? undefined : loadPiece(rel)
    if (rel === undefined || !comp) return undefined
    const id = written(file, path, raw)
    const nodeId = id ?? derivedId(file, path)
    const set: Record<string, PropValue> = {}
    let useName: string | undefined
    let useSlot: Slot | undefined
    let useChildren: Node[] | undefined
    const nodeExtra: Record<string, unknown> = {}
    let short: Long['short'] = []
    for (const [k, v] of Object.entries(raw)) {
      if (k === 'use' || k === 'id') continue
      if (k === 'name' && !comp.props.some(p => p.key === 'name')) {
        if (typeof v === 'string' && v) useName = v
        else bad('"name" must be text.', file, [...path, k])
        continue
      }
      if (INSTANCE_FIELDS.has(k) && !comp.props.some(p => p.key === k)) {
        if (k === 'slot') {
          if (isObj(v)) useSlot = v as Slot
          else bad('"slot" must be an object.', file, [...path, k])
        } else if (k === 'children') {
          if (Array.isArray(v))
            useChildren = v.map((c, i) =>
              nodeOf(file, [...path, 'children', i], c, 'instance', tree),
            )
          else bad('"children" must be a list.', file, [...path, k])
        } else if (k === 'overrides') {
          const long = longOverrides(v)
          nodeExtra[k] = long.overrides
          short = long.short
          refuseShort(long.refused, file, path, nodeId)
        } else {
          nodeExtra[k] = v
        }
        continue
      }
      if (k === 'tool' && !comp.props.some(p => p.key === k)) {
        bad(USE_TOOL, file, [...path, k], 'INVALID_NODE', { nodeId })
        badUses.add(nodeId)
        continue
      }
      if (!comp.props.some(p => p.key === k)) {
        bad(
          `${rel} has no setting "${k.slice(0, 40)}".`,
          file,
          [...path, k],
          'INVALID_NODE',
          {
            nodeId,
            allowed: comp.props.map(p => p.key),
          },
        )
        badUses.add(nodeId)
        continue
      }
      set[k] = v as PropValue
    }
    record(tree, nodeId, {
      file,
      path,
      form: 'use',
      written: id !== undefined,
      ...(short.length && { short }),
    })
    if (id === undefined) noted(nodeId, file, path)
    return {
      id: nodeId,
      kind: 'instance',
      name:
        useName ?? kindSpec('instance', registry.kinds())?.label ?? 'Component',
      slot: useSlot ?? defaultSlot(parent),
      component: comp.id,
      ...(Object.keys(set).length ? { set } : {}),
      ...(nodeExtra as object),
      ...(useChildren !== undefined ? { children: useChildren } : {}),
    }
  }

  function shortOf(
    file: string,
    path: JsonPath,
    raw: Record<string, unknown>,
    parent: string | undefined,
    tree: TreeRef,
  ): Node | undefined {
    const id = written(file, path, raw)
    const rootId = id ?? derivedId(file, path)
    const blockId = String(raw.block)
    const block = registry.block(blockId)
    if (raw.look !== undefined && typeof raw.look !== 'string')
      bad('"look" must be text: the id of a look of the block.', file, [
        ...path,
        'look',
      ])
    const lookId = typeof raw.look === 'string' ? raw.look : block?.looks[0]?.id
    const made = insertBlock(registry, blockId, lookId ?? '', rootId)
    if (!made.ok) {
      for (const p of made.problems)
        bad(p.message, file, [...path, block ? 'look' : 'block'], p.code, {
          allowed: p.allowed,
        })
      return undefined
    }
    let root = made.root
    for (const [k, v] of Object.entries(raw)) {
      if (k === 'block' || k === 'look' || k === 'id') continue
      const r = applySetting(registry, root, k, v as PropValue)
      if (r.ok) root = r.root
      else
        for (const p of r.problems)
          bad(p.message, file, [...path, k], p.code, {
            nodeId: rootId,
            allowed: p.allowed,
          })
    }
    root.slot = defaultSlot(parent)
    const plugin = registry.pluginOf(blockId)
    const from = `the block "${blockId}"${plugin ? ` of the plug-in "${plugin}"` : ''}`
    walk(root, (n, p) =>
      record(tree, n.id, {
        file,
        path,
        form: p ? 'in-short' : 'short',
        ...(p ? { block: from } : {}),
        written: !p && id !== undefined,
      }),
    )
    if (id === undefined) noted(rootId, file, path)
    return root
  }

  /** A block that could not be read is an empty box with its id, so what is around it is still checked. */
  function nodeOf(
    file: string,
    path: JsonPath,
    raw: unknown,
    parent: string | undefined,
    tree: TreeRef,
  ): Node {
    const node = readNode(file, path, raw, parent, tree)
    if (node) return node
    lose(JSON.stringify(raw) ?? '')
    const own = isObj(raw) && typeof raw.id === 'string' ? raw.id : ''
    const id = own || derivedId(file, path)
    lostBlocks.add(id)
    record(tree, id, { file, path, form: 'node', written: own !== '' })
    return {
      id,
      kind:
        parent === 'table'
          ? 'table-row'
          : parent === 'table-row'
            ? 'table-cell'
            : 'column',
      name: 'Not read',
      slot: defaultSlot(parent),
    }
  }

  function readNode(
    file: string,
    path: JsonPath,
    raw: unknown,
    parent: string | undefined,
    tree: TreeRef,
  ): Node | undefined {
    if (!isObj(raw)) {
      bad('A node must be an object.', file, path)
      return undefined
    }
    if ('block' in raw) return shortOf(file, path, raw, parent, tree)
    if ('use' in raw) return useOf(file, path, raw, parent, tree)
    if (typeof raw.kind !== 'string') {
      bad('A node needs a "kind", a "block" or a "use".', file, path)
      return undefined
    }
    const id = written(file, path, raw)
    const nodeId = id ?? derivedId(file, path)
    const spec = kindSpec(raw.kind, registry.kinds())
    const long = longForm(raw, raw.kind, spec, siteFonts)
    refuseShort(long.refused, file, path, nodeId)
    const { name, slot, children } = raw
    if (name !== undefined && typeof name !== 'string')
      bad('"name" must be text.', file, [...path, 'name'])
    if (slot !== undefined && !isObj(slot))
      bad('"slot" must be an object.', file, [...path, 'slot'])
    const rest = { ...long.node }
    for (const k of ['id', 'kind', 'name', 'slot', 'children']) delete rest[k]
    const node: Node = {
      id: nodeId,
      kind: raw.kind,
      name: typeof name === 'string' ? name : (spec?.label ?? raw.kind),
      slot: (isObj(slot) ? slot : defaultSlot(parent)) as Slot,
      ...(rest as object),
    }
    if (Array.isArray(children))
      node.children = children.map((c, i) =>
        nodeOf(file, [...path, 'children', i], c, raw.kind as string, tree),
      )
    else if (children !== undefined)
      bad('"children" must be a list.', file, [...path, 'children'])
    const isPiece = typeof tree !== 'string' && 'component' in tree
    record(tree, nodeId, {
      file,
      path,
      form: isPiece ? 'in-piece' : 'node',
      written: id !== undefined,
      ...(long.short.length && { short: long.short }),
    })
    if (id === undefined) noted(nodeId, file, path)
    return node
  }

  // ---- site.json
  if (!files.has('site.json')) {
    if (!refer('site.json', 'site.json', []))
      bad('site.json is missing.', 'site.json', [])
    return finish(undefined, data)
  }
  const site = parse('site.json').value
  if (!isObj(site)) {
    bad('site.json must be an object.', 'site.json', [])
    return finish(undefined, data)
  }
  siteFonts = new Set(
    (Array.isArray(site.fonts) ? site.fonts : []).filter(
      f => typeof f === 'string',
    ),
  )
  // A folder states its schema in site.json, and one that states none is at the current schema. No step brings a folder forward yet,
  // so only the current number loads; a newer one is refused here, before its pages are read as if they were of this schema.
  const stated = site.schemaVersion
  if (stated !== undefined && stated !== SCHEMA_VERSION) {
    bad(
      !Number.isInteger(stated) || (stated as number) < 1
        ? '"schemaVersion" must be a whole number, from 1.'
        : (stated as number) > SCHEMA_VERSION
          ? `This site is written for schema ${stated as number}; this Culm reads up to ${SCHEMA_VERSION}. Upgrade @culmjs/tools to open it.`
          : `A folder site at schema ${stated as number} cannot be read by this Culm, which reads schema ${SCHEMA_VERSION}; "schemaVersion" is ${SCHEMA_VERSION} or left out.`,
      'site.json',
      ['schemaVersion'],
    )
    return finish(undefined, data)
  }

  // Every component of every approved package is part of the document, whether a page uses it or not, so the set of components never
  // depends on which pages use one (a change that removes the last use leaves the document, and what the files load to, the same).
  // The sources a package asks for must each be bound, in culm.json, to a source site.json declares.
  const declared = new Set(
    (Array.isArray(site.liveSources) ? site.liveSources : []).map(x =>
      isObj(x) ? x.name : undefined,
    ),
  )
  const near = (path: JsonPath): JsonPath => {
    for (let n = path.length; n > 0; n--)
      if (parse('culm.json').at(path.slice(0, n))) return path.slice(0, n)
    return []
  }
  for (const p of pkgs.values()) {
    if (p.status !== 'approved' || !p.manifest) continue
    let unbound = false
    for (const asked of p.asks) {
      const to = Object.hasOwn(p.sources, asked) ? p.sources[asked] : undefined
      const at: JsonPath = ['packages', p.name, 'sources', asked]
      if (to === undefined) {
        unbound = true
        bad(
          `The package "${p.name}" asks for the live source "${asked}"; bind it to one of the site's sources in culm.json, under packages.${p.name}.sources.`,
          'culm.json',
          near(at),
          'UNKNOWN_SOURCE',
        )
      } else if (!declared.has(to)) {
        unbound = true
        bad(
          `culm.json binds the source "${asked}" of the package "${p.name}" to "${to}", which site.json does not declare.`,
          'culm.json',
          near(at),
          'UNKNOWN_SOURCE',
        )
      }
    }
    if (unbound) blocked.add(p.name)
    else
      for (const c of p.manifest.components)
        loadPiece(`packages/${p.name}/${c.file}`)
  }

  const names = Array.isArray(site.pages) ? site.pages : []
  if (site.pages !== undefined && !Array.isArray(site.pages))
    bad('"pages" must be a list of file names.', 'site.json', ['pages'])
  // left out, each has a default; written wrongly, the default would hide the mistake
  if (site.name !== undefined && typeof site.name !== 'string')
    bad('"name" must be text: the name of the site.', 'site.json', ['name'])
  if (site.look !== undefined && !isObj(site.look))
    bad('"look" must be an object.', 'site.json', ['look'])
  if (site.fonts !== undefined && !Array.isArray(site.fonts))
    bad('"fonts" must be a list of fonts.', 'site.json', ['fonts'])
  if (site.styles !== undefined && !isObj(site.styles))
    bad('"styles" must be an object.', 'site.json', ['styles'])
  if (site.languages !== undefined && !Array.isArray(site.languages))
    bad('"languages" must be a list of languages.', 'site.json', ['languages'])
  if (
    site.centreMaxWidth !== undefined &&
    site.centreMaxWidth !== 'all' &&
    typeof site.centreMaxWidth !== 'boolean'
  )
    bad('"centreMaxWidth" must be true, false or "all".', 'site.json', [
      'centreMaxWidth',
    ])
  // ---- the Markdown pages: how the site draws them, and the lines between `---` of each, which say the address of the page
  const markdown = isObj(site.markdown) ? site.markdown : {}
  if (site.markdown !== undefined && !isObj(site.markdown))
    bad('"markdown" must be an object.', 'site.json', ['markdown'])
  for (const k of Object.keys(markdown))
    if (k !== 'text' && !MD_PIECES.some(p => p === k))
      bad(
        `"markdown" has no key "${k.slice(0, 40)}".`,
        'site.json',
        ['markdown', k],
        'INVALID_DOCUMENT',
        { allowed: [...MD_PIECES, 'text'] },
      )
  const mdText = isObj(markdown.text) ? markdown.text : {}
  if (markdown.text !== undefined && !isObj(markdown.text))
    bad('"text" must be an object.', 'site.json', ['markdown', 'text'])
  for (const [k, v] of Object.entries(mdText))
    if (!MD_TEXT.includes(k) || typeof v !== 'string')
      bad(
        'A key of "text" is one of these, and its value is the id of a text style of the site.',
        'site.json',
        ['markdown', 'text', k],
        'INVALID_DOCUMENT',
        { allowed: MD_TEXT },
      )
  /** The piece that draws a part of a Markdown page; its path is read from the project folder, wherever the page is. */
  function mdPiece(
    part: (typeof MD_PIECES)[number],
    target: unknown,
    file: string,
    key: JsonPath,
  ): MdPiece | undefined {
    if (target === undefined) return undefined
    if (typeof target !== 'string' || target === '') {
      bad(`"${part}" must be the path of a piece file.`, file, key)
      return undefined
    }
    const rel = pieceRel(target, file, key, 'site.json')
    const comp = rel === undefined ? undefined : loadPiece(rel)
    if (rel === undefined || !comp) return undefined
    if (part === 'tab') {
      const label = comp.props.find(p => p.key === 'label')
      if (
        comp.root.kind !== 'button' ||
        label?.type !== 'text' ||
        label.part !== comp.root.id
      ) {
        bad(
          `The tab ${rel} must be a button with a text setting "label" of its own.`,
          file,
          key,
        )
        return undefined
      }
    } else if (!comp.props.some(p => p.type === 'slot')) {
      bad(
        `The ${part} ${rel} has no slot for the words of the page.`,
        file,
        key,
      )
      return undefined
    }
    return {
      file: rel,
      props: comp.props,
      root: comp.root,
      ...(PACKAGE_REF.test(target) ? { ref: target } : {}),
    }
  }
  const drawn = Object.fromEntries(
    MD_PIECES.map(k => [
      k,
      mdPiece(k, markdown[k], 'site.json', ['markdown', k]),
    ]),
  ) as Pick<MdSite, (typeof MD_PIECES)[number]>
  const fronts = new Map<string, Front>()
  const slugs = new Map<string, string>()
  const stems = new Map<string, number>()
  /** The letters and digits of a Markdown page's path. */
  const stemOf = (file: string) =>
    mdSlug(file)
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '') || 'home'
  for (const name of names) {
    const file =
      typeof name === 'string' && posix.normalize(posix.join('pages', name))
    if (!file || !files.has(file) || slugs.has(file)) continue
    if (isMarkdown(file)) {
      const front = readFront(files.get(file)!)
      fronts.set(file, front)
      parsed.set(file, {
        value: undefined,
        errors: [],
        at: path => ({
          offset: 0,
          line: front.fields.get(String(path[0]))?.line ?? 1,
          column: 1,
        }),
      })
      stems.set(stemOf(file), (stems.get(stemOf(file)) ?? 0) + 1)
    }
    const of = (key: 'id' | 'slug') =>
      isMarkdown(file)
        ? fronts.get(file)!.fields.get(key)?.value
        : (parse(file).value as Record<string, unknown> | undefined)?.[key]
    const slug = of('slug') ?? (isMarkdown(file) ? mdSlug(file) : undefined)
    if (typeof slug === 'string') slugs.set(file, slug)
    const id = of('id')
    if (typeof id === 'string') stems.set(id, (stems.get(id) ?? 0) + 1)
  }
  const addresses = new Set(slugs.values())
  const redirects = isObj(site.redirects) ? site.redirects : {}
  /** Puts what a Markdown page says where `parse` finds it, as the object its JSON file would hold. False when it was refused. */
  function markdownPage(file: string): boolean {
    const front = fronts.get(file)!
    const own = front.fields.get('layout')
    const layout = own
      ? mdPiece('layout', own.value, file, ['layout'])
      : drawn.layout
    const stem = stemOf(file)
    const read = readMarkdown(file, front, {
      ...drawn,
      layout,
      text: mdText,
      // the path says who it is, unless another page has the same letters
      ...(ID_RE.test(stem) &&
      stem !== 'header' &&
      stem !== 'footer' &&
      stems.get(stem) === 1
        ? { id: stem }
        : {}),
      slugOf: f => slugs.get(f),
      hasPage: slug => addresses.has(slug),
      answers: href => {
        const path = href.split(/[?#]/)[0]!.replace(/(?<=.)\/$/, '')
        return (
          addresses.has(path) ||
          /\.[^/]*$/.test(path) ||
          Object.hasOwn(redirects, path)
        )
      },
    })
    parsed.set(file, read.parsed)
    for (const p of read.problems)
      problems.push({
        code: 'INVALID_DOCUMENT',
        message: p.message,
        file,
        line: p.line,
        column: 1,
      })
    for (const n of read.notes)
      notices.push({
        code: 'INVALID_DOCUMENT',
        path: 'link',
        message: n.message,
        file,
        line: n.line,
        column: 1,
      })
    return !read.problems.length && !(own && !layout)
  }

  const listed = new Set<string>()
  const pages: Page[] = []
  const missingInMenu: string[] = []
  for (const [i, name] of names.entries()) {
    const at: JsonPath = ['pages', i]
    if (typeof name !== 'string') {
      bad('A page must be a file name.', 'site.json', at)
      continue
    }
    const file = posix.normalize(posix.join('pages', name))
    if (!file.startsWith('pages/')) {
      bad(
        `"${name}" is outside the pages folder.`,
        'site.json',
        at,
        'POLICY_VIOLATION',
      )
      continue
    }
    listed.add(file)
    if (refer(file, 'site.json', at)) {
      lost.add(posix.basename(file, '.json'))
      continue
    }
    if (!files.has(file) || file.endsWith('.frag')) {
      bad(`The page file ${file} is missing.`, 'site.json', at)
      lost.add(posix.basename(file, '.json'))
      continue
    }
    if (unread.has(file)) continue
    if (isMarkdown(file) && !markdownPage(file)) continue
    const v = parse(file).value
    if (!isObj(v)) {
      bad('A page file must be an object.', file, [])
      lost.add(posix.basename(file, '.json'))
      continue
    }
    const id = typeof v.id === 'string' ? v.id : ''
    // Before beta.11 a missing inMenu meant true. Only JSON pages existed then.
    if (
      v.inMenu === undefined &&
      !isMarkdown(file) &&
      v.on !== false &&
      !v.notFound &&
      v.each === undefined
    )
      missingInMenu.push(id)
    const tree: TreeRef = { page: id }
    pageFiles.set(id, file)
    const root = nodeOf(file, ['root'], v.root, undefined, tree)
    const fields = { ...v }
    delete fields.$schema
    delete fields.root
    pages.push({
      icon: '',
      on: true,
      inMenu: false,
      inFooter: false,
      ...fields,
      root,
    } as Page)
  }
  for (const file of files.keys())
    if (
      /^pages\/.+\.(json|md)$/.test(file) &&
      !listed.has(file) &&
      !refused.has(file)
    )
      bad(`${file} is not in the "pages" list of site.json.`, file, [])

  const chrome = (key: 'header' | 'footer', label: string): Node => {
    if (site[key] === undefined)
      return {
        id: key,
        kind: 'column',
        name: label,
        slot: {},
      }
    return nodeOf('site.json', [key], site[key], undefined, key)
  }
  const header = chrome('header', 'Header')
  const footer = chrome('footer', 'Footer')
  const customEffects =
    site.customEffects === undefined
      ? undefined
      : loadShaders(site.customEffects, files, shaders, parse, refer, bad)

  for (const file of files.keys())
    if (
      /^pieces\/.+\.json$/.test(file) &&
      !refused.has(file) &&
      !pieces.has(file) &&
      !attemptedPieces.has(file)
    )
      loadPiece(file)

  for (const rel of refused.keys())
    if (!reported.has(rel)) problems.push(refusal(rel, refused.get(rel)!))

  // ---- a trigger, opens, labelledBy or motion step that names a node whose id is not written in the file
  const docTrees: [TreeRef, Node][] = [
    ...pages.map(p => [{ page: p.id }, p.root] as [TreeRef, Node]),
    ['header', header],
    ['footer', footer],
    ...[...pieces.values()].map(
      c => [{ component: c.id }, c.root] as [TreeRef, Node],
    ),
  ]
  for (const [tree, root] of docTrees)
    walk(root, n => {
      const here = origins.get(`${treeKey(tree)}|${n.id}`)
      if (!here) return
      const use = here.form === 'use'
      if (!use && here.form !== 'node' && here.form !== 'in-piece') return
      const refs: [string, JsonPath][] = []
      const take = (o: Pick<Node, 'props' | 'on'>, at: JsonPath) => {
        for (const k of ['opens', 'labelledBy'])
          if (typeof o.props?.[k] === 'string')
            refs.push([o.props[k] as string, [...at, 'props', k]])
        for (const [i, t] of (Array.isArray(o.on) ? o.on : []).entries()) {
          const d = (t?.do ?? {}) as Record<string, unknown>
          const k = TARGET_KEYS.find(x => targetOf({ [x]: d[x] }))
          if (k) refs.push([d[k] as string, [...at, 'on', i, 'do', k]])
        }
      }
      if (use) {
        // a value may name a block as well: what the setting it is for sets is not asked, since a derived id is no word of a text
        for (const [k, v] of Object.entries(n.set ?? {}))
          if (typeof v === 'string') refs.push([v, [k]])
        for (const [k, o] of Object.entries(
          isObj(n.overrides) ? n.overrides : {},
        ))
          if (isObj(o)) take(o, ['overrides', k])
      } else take(n, [])
      for (const [j, m] of motionsOf(n).entries())
        for (const [i, s] of ('steps' in m ? m.steps : []).entries())
          for (const [id, at] of stepRefs(s))
            refs.push([
              id,
              [
                'motion',
                ...(Array.isArray(n.motion) ? [j] : []),
                'steps',
                i,
                ...at,
              ],
            ])
      for (const [target, rel] of refs) {
        // only the list tools are held to the header and footer too: a folder may already name those otherwise
        const there =
          origins.get(`${treeKey(tree)}|${target}`) ??
          (rel.at(-4) === 'on' && TOOL_KEYS.has(rel.at(-1) as string)
            ? (origins.get(`${treeKey('header')}|${target}`) ??
              origins.get(`${treeKey('footer')}|${target}`))
            : undefined)
        if (there && there.form !== 'in-short' && !there.written)
          bad(
            `${n.id} refers to ${target}, which has no written id; write an "id" on it.`,
            here.file,
            [...here.path, ...writtenAt(here.short, rel)],
            'INVALID_NODE',
            { nodeId: n.id },
          )
      }
    })

  for (const [i, l] of (Array.isArray(site.languages)
    ? site.languages
    : []
  ).entries())
    for (const key of Object.keys(
      isObj(l) && isObj(l.overrides) ? l.overrides : {},
    )) {
      const id = languageTarget({ header, footer }, key)
      const there =
        id === undefined
          ? undefined
          : (origins.get(`${treeKey('header')}|${id}`) ??
            origins.get(`${treeKey('footer')}|${id}`))
      if (there && there.form !== 'in-short' && !there.written)
        bad(
          `languages.${i}.overrides refers to ${id}, which has no written id; write an "id" on it.`,
          'site.json',
          ['languages', i, 'overrides', key],
        )
    }

  // a part of site.json that is no list or object at all leaves nothing to check the pages against
  const unusable =
    site.pages !== undefined && !Array.isArray(site.pages)
      ? true
      : [site.look, site.styles].some(v => v !== undefined && !isObj(v)) ||
        [site.fonts, site.languages].some(
          v => v !== undefined && !Array.isArray(v),
        )
  if (problems.length && (opts.registryFailed || unusable))
    return finish(undefined, data)

  // ---- the document
  const look = (isObj(site.look) ? site.look : PLAIN) as Look
  const doc: SiteDocument = {
    schemaVersion: SCHEMA_VERSION,
    name: typeof site.name === 'string' ? site.name : '',
    pages,
    header,
    footer,
    components: [...pieces.values()],
    ...(customEffects !== undefined ? { customEffects } : {}),
    fonts: (Array.isArray(site.fonts)
      ? site.fonts
      : [
          ...new Set([
            look.headingFont,
            look.bodyFont,
            ...(look.labelFont ? [look.labelFont] : []),
          ]),
        ]) as SiteDocument['fonts'],
    look,
    ...(isObj(site.styles)
      ? { styles: { ...defaultSiteStyles(look), ...site.styles } }
      : {}),
    ...(site.centreMaxWidth === true || site.centreMaxWidth === 'all'
      ? { centreMaxWidth: site.centreMaxWidth }
      : {}),
    ...(Array.isArray(site.languages)
      ? { languages: site.languages as SiteDocument['languages'] }
      : {}),
    // carried as written: validateOnce below judges them, so a bad value is a located problem and never dropped
    ...(site.backends !== undefined
      ? { backends: site.backends as SiteDocument['backends'] }
      : {}),
    ...(site.origins !== undefined
      ? { origins: site.origins as SiteDocument['origins'] }
      : {}),
    ...(site.values !== undefined
      ? { values: site.values as SiteDocument['values'] }
      : {}),
    ...(site.liveSources !== undefined
      ? { liveSources: site.liveSources as SiteDocument['liveSources'] }
      : {}),
    ...(site.grants !== undefined
      ? { grants: site.grants as SiteDocument['grants'] }
      : {}),
    ...(site.agents !== undefined
      ? { agents: site.agents as SiteDocument['agents'] }
      : {}),
    ...(site.navigation !== undefined
      ? { navigation: site.navigation as SiteDocument['navigation'] }
      : {}),
    ...(site.cache !== undefined
      ? { cache: site.cache as SiteDocument['cache'] }
      : {}),
    ...(site.dnsPrefetch !== undefined
      ? { dnsPrefetch: site.dnsPrefetch as SiteDocument['dnsPrefetch'] }
      : {}),
    ...(site.hideEmails !== undefined
      ? { hideEmails: site.hideEmails as SiteDocument['hideEmails'] }
      : {}),
    ...(site.print !== undefined
      ? { print: site.print as SiteDocument['print'] }
      : {}),
    ...(site.url !== undefined ? { url: site.url as SiteDocument['url'] } : {}),
    ...(site.redirects !== undefined
      ? { redirects: site.redirects as SiteDocument['redirects'] }
      : {}),
  }
  const treeOf = new Map<Node, TreeRef>([
    [doc.header, 'header'],
    [doc.footer, 'footer'],
    ...doc.pages.map(p => [p.root, { page: p.id }] as [Node, TreeRef]),
    ...doc.components.map(
      c => [c.root, { component: c.id }] as [Node, TreeRef],
    ),
  ])
  // the refusals of one id come in the order of its uses
  const repeated = new Map<string, number>()
  // the build that follows takes this answer, so the document may not change after this
  const read = !problems.length && !opts.lostSources?.length
  const first = validateOnce(doc, registry)
  if (read && !first.length && missingInMenu.length && usesSiteMenu(doc))
    say(
      notices,
      'INVALID_DOCUMENT',
      `${missingInMenu.join(', ')}: no inMenu, so not in the menu`,
      'site.json',
      ['pages'],
      { path: 'inMenu' },
    )
  const all =
    opts.registryFailed || (read && !first.length)
      ? undefined
      : allProblems(
          doc,
          registry,
          { blocks: lostBlocks, uses: badUses, names: lost },
          first,
        )
  const told = new Set(problems.map(p => `${p.file}|${p.line}|${p.message}`))
  for (const p of all?.problems ?? first) {
    const root = ownerOf(p)
    const owner = root && treeOf.get(root)
    const key = `${owner && treeKey(owner)}|${p.nodeId}`
    const nth = repeated.get(key) ?? 0
    if (p.path === 'id') repeated.set(key, nth + 1)
    const at = map.locateProblem(p, owner, nth)
    if (!told.has(`${at.file}|${at.line}|${at.message}`)) problems.push(at)
  }
  if (!all) return finish(doc, data)
  return {
    // a document with a block that was not read is not what the files say
    ...finish(read ? doc : undefined, data),
    problems: inFileOrder(problems),
    ...(all.sound && { rest: { doc: all.sound, follows: all.follows } }),
  }
}

export const loadFiles = (
  files: ReadonlyMap<string, string>,
  registry: Registry,
  opts: LoadOptions = {},
  refused: ReadonlyMap<string, string> = new Map(),
): Promise<Loaded> => build(files, registry, refused, opts)

const cloneLoaded = (l: Loaded): Loaded => ({
  ...l,
  doc: l.doc === undefined ? undefined : structuredClone(l.doc),
  data: structuredClone(l.data),
  problems: [...l.problems],
  notices: [...l.notices],
  files: [...l.files],
})

const folderCache = new Map<
  string,
  {
    fp: string
    registry: Registry
    alreadyReported: boolean
    loaded: Loaded
  }
>()

/** Keeps what a commit loaded to check the files it then wrote, which it gives away: the next `loadFolder` that reads these very files takes it. */
export function keepFolder(
  dir: string,
  registry: Registry,
  files: ReadonlyMap<string, string>,
  loaded: Loaded,
) {
  folderCache.set(resolve(dir), {
    fp: folderFingerprint(files),
    registry,
    alreadyReported: false,
    loaded,
  })
}

export async function loadFolder(
  dir: string,
  registry: Registry,
  opts: LoadOptions = {},
): Promise<Loaded> {
  const { files, refused, unreadable } = await readFolder(dir)
  if (unreadable) {
    const loaded = await build(files, registry, refused, opts)
    loaded.problems.unshift(unreadable)
    return loaded
  }
  const abs = resolve(dir)
  const fp = folderFingerprint(files, refused)
  const alreadyReported = Boolean(opts.alreadyReported)
  const cached = folderCache.get(abs)
  if (
    cached &&
    cached.fp === fp &&
    cached.registry === registry &&
    cached.alreadyReported === alreadyReported
  )
    return cloneLoaded(cached.loaded)
  const loaded = await build(files, registry, refused, opts)
  folderCache.set(abs, {
    fp,
    registry,
    alreadyReported,
    loaded: cloneLoaded(loaded),
  })
  return loaded
}
