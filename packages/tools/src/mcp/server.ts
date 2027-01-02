// SDK 1.32.2, names as installed (all as the spec has them):
//   Server                        from '@modelcontextprotocol/sdk/server/index.js'
//   StdioServerTransport          from '@modelcontextprotocol/sdk/server/stdio.js'
//   InMemoryTransport             from '@modelcontextprotocol/sdk/inMemory.js'
//   StreamableHTTPServerTransport from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { AsyncLocalStorage } from 'node:async_hooks'
import { isDeepStrictEqual } from 'node:util'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js'
import {
  API_VERSION,
  BUDGETS,
  compileSite,
  type Limits,
  FRAMEWORK_VERSION,
  MAX_NODES,
  MEASURE_PROFILE,
  SCHEMA_VERSION,
  find as findNode,
  languageTarget,
  migrate,
  type Data,
  type Look,
  type Manifest,
  type Node,
  type Problem,
  type Registry,
  type SiteDocument,
  walk,
} from '@culmjs/core'
import {
  READ_CAP,
  apply,
  catalogue,
  createdRoots,
  diffSites,
  pageOutline,
  plan,
  readNode,
  restore,
  search,
  siteOutline,
  treeKey,
  type Allow,
  type ApplyResult,
  type NodeRef,
  type SiteStore,
} from '@culmjs/core/ops'
import type { Browser } from '../measure/browser.ts'
import { rowPages } from '@culmjs/core/data'
import { drawsData, lostTicks } from '@culmjs/core/internal/mustTicks'
import { silentLosses, type Finding } from '@culmjs/core/measure'
import { locateFinding } from '../folder/locateFinding.ts'
import { FILE_CHARS, type FileWritten } from '../folder/writeFile.ts'
import { measureSince, runMeasure } from '../measure/run.ts'
import { measureReply, said } from './measureReply.ts'
import { createHash } from 'node:crypto'
import {
  canonicalJson,
  choices,
  json,
  type Ahead,
} from '@culmjs/core/internal/projection'
import { emit } from '../jsx/tree.ts'
import { lostLists, writeLosses } from './replaced.ts'
import { contrastHint, diagnose, locate as locateJsx } from '../jsx/write.ts'
import { MAX_OPS, buildRequest, dataOnly } from '../jsx/batch.ts'
import { buildFiles, unheldFonts } from '../build/bundle.ts'
import { pagesInMemory } from '../build/pageCache.ts'
import { checkNotices } from '../folder/load.ts'
import { lookUp } from './lookup.ts'
import { nameHint } from '../cli/blank.ts'
import type { FolderSnapshot } from './snapshot.ts'
import { writeDrafts } from './drafts.ts'
import {
  clip,
  findNodes,
  indexOf,
  pathIndex,
  textOf,
  treesOf,
  type Hit,
} from '../jsx/find.ts'
import {
  editSchema,
  examples,
  JSON_GUIDE,
  MCP_POINTER,
  jsonEditSchema,
  oneOpSchema,
} from './json-authoring.ts'
import { isObj } from '../shared.ts'
import type { fetchFor } from '../folder/fetch.ts'
import type { readHeld } from '../folder/held.ts'
import {
  widenedNotice,
  widenedVendors,
  type TrackerOptions,
} from '../folder/trackers.ts'
import { checkSpec, forAgent, type Added } from '../packages/add.ts'
import { agentFacts, short } from '../packages/facts.ts'
import type { ImageConfig, ImageProvider } from '../image/providers.ts'
import { renderImage, SIZE_PRESETS } from '../render/render.ts'

/** An op that writes one key of culm.json. */
type OwnEdit<T> = (
  next: T,
  head: {
    revision: number
    doc: SiteDocument
    readStamp?: string
    /** The files this session last read at this revision (`readStamp` of its read). */
    saw?: string
  },
  /** The session has not read `head.revision`: refused when that revision is a hand edit. */
  blind?: true,
  /** Caller-supplied idempotency metadata when the write has a `key`. */
  idempotency?: { key: string; request: string; identity: string },
) => Promise<
  { ok: true; revision: number } | { ok: false; problems: Problem[] }
>
export type McpOptions = {
  store: SiteStore
  registry: Registry
  site: string
  data: Data
  allow?: Allow
  browser?: Browser
  /** The Chrome `measure` opens when no `browser` is given. */
  executable?: string
  out?: string
  /** Folder sites: the SHA-256 of the files `culm build` ships and hashes, for the document measured, read for each measure (the build identity), with the held fonts it measured when given; absent: none. */
  files?(
    doc: SiteDocument,
    held?: Awaited<ReturnType<typeof readHeld>>,
  ): Promise<{ path: string; sha256: string }[]>
  /** Folder sites: the bytes of a project file the measured page asks for (`assets/…`, `fonts/…`), or undefined. */
  assets?(path: string): Promise<Uint8Array | undefined>
  /** Folder sites: adds file and line to a problem. */
  locate?<P extends Problem>(p: P): P
  /** Folder sites: the file of a page, for a finding whose node cannot be placed. */
  pageFile?(page: string): string | undefined
  /** Folder sites: the file of a component. */
  pieceFile?(component: string): string | undefined
  /** Folder sites: fetches what a batch names (a Google family) into the folder and returns the batch with it written as `up:<name>`. Absent: nothing is fetched. */
  fetch?(
    ops: unknown[],
    doc: SiteDocument,
    offline?: boolean,
    /** Supply a publish callback so final validation can precede asset writes. */
    defer?: boolean,
  ): ReturnType<typeof fetchFor>
  /** Folder sites: what the folder holds (fonts), read again for each measure. */
  held?(): ReturnType<typeof readHeld>
  /** Folder sites: one read of the folder for a head (its rows, ceilings, favicon, held fonts and file hashes), or `{problems}` when the folder changed while it was read. Measure, render, describe and build work from it. Absent: they read the options below. */
  snapshot?(h: {
    revision: number
    doc: SiteDocument
  }): Promise<FolderSnapshot | { problems: Problem[] }>
  /** The ceilings culm.json moves, for a host with no `snapshot`. */
  limits?: Limits
  /** Folder sites: writes `limits.css` into culm.json (comments kept) and answers ok. Absent: the `limits` op is refused with UNSUPPORTED_CAPABILITY. */
  setLimits?: OwnEdit<{ css: number }>
  /** Folder sites: writes `favicon` into culm.json (null takes it away). Absent: as `setLimits`. */
  setFavicon?: OwnEdit<string | null>
  /** Folder sites: writes `data/<name>.json` or `assets/<name>.svg`. Absent: as `setLimits`. */
  writeFile?(op: {
    path: string
    text: string | null
    replaces?: string
  }): Promise<FileWritten>
  /** Folder sites: why a revision the history holds cannot be read with the folder as it is now; undefined when it can, or is not held. */
  whyNotRead?(revision: number): Promise<string | undefined>
  /** Folder sites: the favicon culm.json names, as a file id under assets/. */
  favicon?: string
  /** Folder sites: the `head` and `analytics` of culm.json, made by `trackerOptions`. */
  trackers?: TrackerOptions
  /** Absent: `build` returns UNSUPPORTED_CAPABILITY. Given the request's snapshot, it builds that. */
  build?(
    s?: FolderSnapshot,
  ): Promise<
    { ok: true; manifest: Manifest } | { ok: false; problems: Problem[] }
  >
  folder?: boolean
  /** Project directory for standalone `render` output containment and held assets. */
  cwd?: string
  /** Optional image generation config from `culm.json`. */
  images?: ImageConfig
  /** Optional image generation provider override (used by tests or embedded hosts). */
  imageProvider?: ImageProvider
  /** Folder sites: the code plug-ins that loaded; `describe` names them. */
  plugins?: { name: string; npmVersion: string }[]
  /** Compact JSON-only operation writer with explicit rather than per-write browser measurement. */
  jsonOps?: boolean
  /** Five tools (describe, write, find, measure, build); each write replies with a short receipt: at most 3 issues and a measurement status. */
  sections?: boolean
  /** Folder sites: copies a package into the project and waits for a person to approve it. Absent: `add_package` is not offered. */
  addPackage?(spec: string): Promise<Added>
  /** Folder sites: the document as an agent may read it (what a package's author wrote is not shown). Writes and builds use the document whole. */
  redact?(doc: SiteDocument): SiteDocument
  /** Folder sites: a finding as an agent may read it (its message quotes node names, which a package's author chose). */
  scrubFinding?<F extends { message: string; fix?: string }>(f: F): F
}

type Obj = Record<string, unknown>
type Result = { content: { type: 'text'; text: string }[]; isError?: true }
type OrderedWrite = {
  identity: string
  response(
    doc: SiteDocument | undefined,
    revision: number,
    over: Problem[],
  ): Result
}
class AssetRefusal extends Error {
  constructor(readonly problems: Problem[]) {
    super('Asset fetch refused.')
  }
}
type Head = Exclude<
  Awaited<ReturnType<SiteStore['head']>>,
  { problems: Problem[] }
>
type Tree = Parameters<typeof pageOutline>[1]

const bad = (message: string, path?: string): Problem => ({
  code: 'INVALID_OPERATION',
  message,
  ...(path ? { path } : {}),
})
/** The cursor of a call: absent, or a text. Anything else is a refusal. */
const badCursor = (a: Obj): Result | undefined =>
  a.cursor !== undefined && typeof a.cursor !== 'string'
    ? refuse([bad('cursor must be a text.', 'cursor')])
    : undefined
const why = (e: unknown) =>
  (e instanceof Error ? e.message : String(e)).slice(0, 300)
/** A `find` match as the compact profile shows it; `full` adds the node and its subtree as JSON. */
const compactHit = (doc: SiteDocument, h: Hit, full: boolean) => {
  const { tree, id, kind, path, text, children, tool } = h
  const root = full
    ? treesOf(doc).find(([key]) => key === tree)?.[1]
    : undefined
  return {
    tree,
    id,
    kind,
    path,
    ...(text ? { text } : {}),
    children,
    ...(tool ? { tool } : {}),
    ...(root ? { node: findNode(root, id) } : {}),
  }
}
/** What the languages of the site change at a block of the header or the footer, as `overrides` holds it. */
const inLanguages = (doc: SiteDocument, { tree, id }: Hit) => {
  if (tree !== 'header' && tree !== 'footer') return {}
  const all = (doc.languages ?? []).flatMap(l => {
    const own = Object.entries(l.overrides ?? {}).filter(
      ([k]) => languageTarget(doc, k) === id,
    )
    return own.length ? [[l.code, Object.fromEntries(own)]] : []
  })
  return all.length ? { languages: Object.fromEntries(all) as Obj } : {}
}
/** Longer than this, what a language changes is a count. */
const LINE = 300
/** The languages of the site, each with one short line of what it changes in the header and the footer: the ids of the blocks and the keys. */
const languageLines = (doc: Pick<SiteDocument, 'languages'>) =>
  (doc.languages ?? []).map(l => {
    const all = Object.entries(l.overrides ?? {})
    const line = all
      .map(([id, o]) => `${id} (${Object.keys(o).join(', ')})`)
      .join(', ')
    return {
      code: l.code,
      ...(l.name ? { name: l.name } : {}),
      ...(all.length && {
        changes:
          line.length > LINE
            ? `${all.length} blocks: describe {languages:"${l.code}"} shows them`
            : line,
      }),
    }
  })
/** `pages`, `widths` and `classes` of a measure (or of a write's `measure`) are lists of the right kind, and `states` is a boolean. */
const badLists = (a: Obj, path?: string): Problem | undefined => {
  const lists = (k: string, ok: (v: unknown) => boolean) =>
    a[k] === undefined || (Array.isArray(a[k]) && (a[k] as unknown[]).every(ok))
  if (a.states !== undefined && typeof a.states !== 'boolean')
    return bad('states must be true or false.', path ?? 'states')
  return lists('pages', v => typeof v === 'string') &&
    lists('widths', v => typeof v === 'number') &&
    lists('classes', v => v === 1 || v === 2 || v === 3)
    ? undefined
    : bad(
        'pages must be a list of page ids, widths and classes lists of numbers (classes 1, 2 or 3).',
        path,
      )
}
/** Whether a list of compact operations uses what only a site with live data needs: values, live sources, `live` on a node (including compact op synonyms and node lists). */
const usesLive = (ops: unknown): boolean => {
  const live = (n: unknown): boolean =>
    Array.isArray(n)
      ? n.some(live)
      : isObj(n) &&
        ('live' in n || (Array.isArray(n.children) && n.children.some(live)))
  return (
    Array.isArray(ops) &&
    ops.some(op => {
      if (!isObj(op)) return false
      const name = typeof op.op === 'string' ? op.op.toLowerCase() : undefined
      return (
        op.op === 'setValues' ||
        op.op === 'setLiveSources' ||
        ((name === 'update' || name === 'set' || name === undefined) &&
          'live' in op) ||
        ((name === 'insert' ||
          name === 'replace' ||
          name === 'add' ||
          name === undefined) &&
          live(op.node))
      )
    })
  )
}

// ---- the tools: a name, a line for the agent, and the arguments it takes (core decides the rest)
const num = { type: 'number' }
const str = { type: 'string' }
const bool = { type: 'boolean' }
const schema = (properties: Obj = {}, required: string[] = []) => ({
  type: 'object' as const,
  properties,
  ...(required.length ? { required } : {}),
  additionalProperties: true,
})
const batch = (key: Obj) =>
  schema(
    {
      baseRevision: num,
      ...key,
      ops: {
        type: 'array',
        maxItems: 200,
        items: {
          type: 'object',
          properties: { op: str },
          required: ['op'],
          additionalProperties: true,
        },
      },
    },
    ['baseRevision', 'ops'],
  )
const READ_ONLY = ['describe', 'read', 'find', 'catalogue', 'measure', 'diff']
const TOOLS = [
  [
    'describe',
    'Versions, site name, revision, pages, ceilings, read cap, required node count, text range, folder or host. kind, style, example, look, or languages looks one up.',
    schema({
      kind: str,
      style: str,
      example: { enum: Object.keys(examples) },
      look: str,
      languages: { type: ['boolean', 'string'] },
    }),
  ],
  [
    'read',
    'Read the site. what: site | page | node | search. page: a page id (or tree: "header" | "footer" | {component}), depth (1-2 is enough), from, id (node), text, kind, block (search), cursor. Rows are flat with depth; read only what you must change. format: "jsx" (with page: an id, "header" or "footer") returns that tree as JSX for write.',
    schema(
      {
        what: { enum: ['site', 'page', 'node', 'search'] },
        page: str,
        tree: {},
        id: str,
        depth: num,
        from: str,
        text: str,
        kind: str,
        block: str,
        cursor: str,
        format: { enum: ['json', 'jsx'] },
      },
      ['what'],
    ),
  ],
  [
    'write',
    'Write html + optional css, literal jsx, or json nodes ({kind,text?,style?,children?}). No templates required. A page fragment replaces page; append:true adds siblings; target replaces one node. HTML documents or JSX/JSON Page/Header/Footer wrappers can write whole sites. Optional theme. For small edits use patch:[{id,text?,props?,style?,phone?}]; insert appends ordered {html,css?}, {jsx}, {json}, or registered {use,id,look?,set?} items. One checked revision per write.',
    schema(
      {
        page: str,
        jsx: str,
        ops: jsonEditSchema,
        html: str,
        css: str,
        json: {},
        theme: { type: 'object' },
        insert: { type: 'array', items: { type: 'object' } },
        patch: { type: 'array', items: { type: 'object' } },
        draft: str,
        edits: {
          type: 'array',
          items: {
            type: 'object',
            properties: { op: { const: 'replace' }, path: str, value: {} },
            required: ['op', 'path', 'value'],
          },
        },
        target: str,
        append: { type: 'boolean' },
        baseRevision: num,
        key: str,
        title: str,
        path: str,
      },
      ['baseRevision'],
    ),
  ],
  [
    'find',
    'Find the part to change. text (substring), kind (Text, Button ...), id, or selector ("Row > Text[level=1]", "Button[text*=Order]", "#hero"); tree: "header", "footer" or a page id to limit it; full: true for the whole subtree as JSX; limit (50 at most), offset (matches to skip). Each match has its id, tree, element path and small JSX, and the reply has the revision: write {target: id, jsx, baseRevision} replaces just that part.',
    schema({
      text: str,
      kind: str,
      id: str,
      selector: str,
      tree: str,
      full: { type: 'boolean' },
      limit: num,
      offset: num,
    }),
  ],
  [
    'catalogue',
    "What can be built. what: guide | kinds | operations | recipes | blocks | sources | effects | looks; id for one entry (an operation's example, a block's settings and insert, a recipe's batch, an effect's tier, numeric settings and example, or a plug-in look's whole object); cursor.",
    schema(
      {
        what: {
          enum: [
            'guide',
            'kinds',
            'operations',
            'recipes',
            'blocks',
            'sources',
            'effects',
            'looks',
          ],
        },
        id: str,
        cursor: str,
      },
      ['what'],
    ),
  ],
  [
    'plan',
    'Check a batch without saving it. Optional: apply checks as plan does.',
    batch({ key: str }),
  ],
  [
    'apply',
    'Save a batch of operations as the next revision. key makes a retry safe.',
    { ...batch({ key: str }), required: ['baseRevision', 'key', 'ops'] },
  ],
  [
    'measure',
    'Render the pages and report layout findings. pages, widths (1280, 834, 390), classes (1, 2, 3), states (false: only as a page opens), since (a revision to compare with), cursor.',
    schema({
      pages: { type: 'array', items: str },
      widths: { type: 'array', items: num },
      classes: { type: 'array', items: num },
      states: bool,
      since: num,
      cursor: str,
    }),
  ],
  [
    'diff',
    'What differs between two revisions. from, to (default: the head), cursor.',
    schema({ from: num, to: num, cursor: str }, ['from']),
  ],
  [
    'restore',
    'Make an earlier revision the new head, keeping the history.',
    schema({ to: num, baseRevision: num, key: str }, [
      'to',
      'baseRevision',
      'key',
    ]),
  ],
  [
    'build',
    'Build the site to its output folder and summarise the manifest.',
    schema(),
  ],
  [
    'add_package',
    'Add a package at an exact version or commit: spec is name@1.2.3 or git+https://host/repo.git#<40-hex commit>. Its files are copied into packages/ and its facts returned. It cannot be used until a person approves it with the command returned.',
    schema({ spec: str }, ['spec']),
  ],
  [
    'render',
    `Export any standalone JSON node/shape or existing site node/page as PNG, WebP, or SVG with automatic measure checks. size presets: ${Object.keys(SIZE_PRESETS).join(', ')} or "WIDTHxHEIGHT".`,
    schema({
      out: str,
      node: { type: 'object' },
      page: str,
      id: str,
      size: {},
      width: num,
      height: num,
      scale: num,
      format: { enum: ['png', 'webp', 'svg'] },
      transparent: { type: 'boolean' },
      dark: { type: 'boolean' },
      look: { type: 'object' },
      fonts: { type: 'array' },
    }),
  ],
].map(([name, description, inputSchema]) => ({
  name,
  description,
  inputSchema,
  // What a host may run without asking: these read the site (measure in a browser that reaches no network) and write nothing.
  // Every other tool writes; the hints it leaves out keep their MCP defaults (it may replace what is there, and may fetch).
  annotations: READ_ONLY.includes(name as string)
    ? { readOnlyHint: true, openWorldHint: false }
    : { readOnlyHint: false },
}))

/** How long a measure goes on looking at other states: a client gives a call 60 s by default, and the server reports no progress. */
const STATES_MS = 40_000

/** The warnings of a write, each whole, up to about 2,000 characters; then how many more there are. */
export const warningText = (ws: { message: string }[]) => {
  let out = ''
  for (const [i, w] of ws.entries()) {
    if (i && out.length + w.message.length > 2000)
      return `${out} And ${ws.length - i} more.`
    out += (i ? ' ' : '') + w.message
  }
  return out
}

/** Whole replies only: one text item of JSON, `cut` set, never over READ_CAP. A refusal is `{ problems }` with `isError`. */
function reply(body: Obj): Result {
  const text = json({ cut: false, ...body })
  if (text.length <= READ_CAP) return { content: [{ type: 'text', text }] }
  return refuse([
    {
      code: 'RESOURCE_LIMIT_EXCEEDED',
      message: 'The reply could not be made to fit.',
    },
  ])
}
function refuse(problems: Problem[], locate?: McpOptions['locate']): Result {
  const ps = problems.slice(0, 20).map(p => (locate ? locate(p) : p))
  return refuseMany(ps, {}, problems.length)
}

/** A refusal with every problem that fits the cap, in the order given (by place in the JSX); `more` counts the ones left out. */
function refuseMany(
  problems: Problem[],
  extra: Obj = {},
  total = problems.length,
): Result {
  for (let n = problems.length; ; n = Math.floor(n * 0.8)) {
    const body = {
      ...extra,
      problems: problems.slice(0, n),
      ...(n < total ? { more: total - n } : {}),
    }
    let text = json(body)
    if (n <= 1 && text.length > READ_CAP) {
      // One oversized diagnostic (e.g. an invalid setting name) or oversized extra metadata.
      // Shorten fields, never slice the serialized JSON in the middle of a string, and always terminate.
      const first = problems[0]
      const summary: Obj = {}
      if (first)
        for (const [key, v] of Object.entries(first)) {
          if (typeof v === 'string') summary[key] = v.slice(0, 160)
          else if (typeof v === 'number') summary[key] = v
        }
      text = json({
        ...body,
        problems: first ? [summary] : [],
        cut: true,
      })
      if (text.length > READ_CAP)
        text = json({
          problems: first
            ? [
                {
                  code: first.code,
                  message: String(first.message ?? '').slice(0, 160),
                },
              ]
            : [],
          ...(total > 1 ? { more: total - 1 } : {}),
          cut: true,
        })
      return { content: [{ type: 'text', text }], isError: true }
    }
    if (text.length <= READ_CAP)
      return {
        content: [{ type: 'text', text }],
        isError: true,
      }
  }
}

/** Cuts the longest of `lists` until the reply fits (with `inOrder`, the first of them that is not empty); `cut` says whether any was. */
function fit(body: Obj, lists: string[], inOrder = false): Obj {
  const o = { ...body }
  let cut = false
  const n = (k: string) =>
    Array.isArray(o[k]) ? (o[k] as unknown[]).length : 0
  while (json({ cut, ...o }).length > READ_CAP) {
    const k = inOrder
      ? (lists.find(n) ?? lists[0]!)
      : lists.reduce((a, b) => (n(b) > n(a) ? b : a))
    if (!n(k)) break
    o[k] = (o[k] as unknown[]).slice(0, Math.floor(n(k) * 0.8))
    cut = true
  }
  return { ...o, cut }
}

/** One page of `rows`: as many as fit the cap (always at least one), and a cursor `"<revision>:<offset>:<tag>"` for the rest. */
function pageOf<R>(
  rows: R[],
  revision: number,
  cursor: unknown,
  tag: string,
  wrap: (rows: R[], cut: boolean) => Obj,
): Obj | Problem {
  let from = 0
  if (cursor !== undefined) {
    const m =
      typeof cursor === 'string' ? /^(\d+):(\d+):([^]*)$/.exec(cursor) : null
    if (!m || m[3] !== tag || +m[2]! > rows.length)
      return bad(
        'This cursor belongs to another read. Start again without a cursor.',
        'cursor',
      )
    if (+m[1]! !== revision)
      return {
        code: 'REVISION_CONFLICT',
        message: `The cursor was made for revision ${m[1]}, not ${revision}.`,
        path: 'cursor',
      }
    from = +m[2]!
  }
  const one = (k: number) => {
    const cut = from + k < rows.length
    return {
      ...wrap(rows.slice(from, from + k), cut),
      ...(cut ? { cursor: `${revision}:${from + k}:${tag}` } : {}),
    }
  }
  const fits = (k: number) => json(one(k)).length <= READ_CAP
  let hi = rows.length - from
  if (fits(hi)) return one(hi)
  let lo = 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (fits(mid)) lo = mid
    else hi = mid
  }
  return one(lo)
}

/** Ids listed per list of an apply or plan reply; `more` counts the rest. */
const LISTED = 20

/** Counts, the created roots and the changed nodes as "<tree>:<id>" (at most LISTED each), the pages and notes. All ids are in `read` or `diff`. */
const summary = (
  r: Pick<
    Extract<ApplyResult, { ok: true }>,
    'created' | 'changed' | 'pages' | 'notes'
  >,
  doc: SiteDocument | undefined,
  extra: Obj = {},
) => {
  const roots = doc ? createdRoots(doc, r.created) : []
  const changed = r.changed.map(c => `${treeKey(c.tree)}:${c.id}`)
  const more = {
    ...(roots.length > LISTED ? { roots: roots.length - LISTED } : {}),
    ...(changed.length > LISTED ? { changed: changed.length - LISTED } : {}),
  }
  return fit(
    {
      ...extra,
      counts: {
        created: r.created.length,
        changed: r.changed.length,
        pages: r.pages.length,
        notes: r.notes.length,
      },
      roots: roots.slice(0, LISTED),
      ...(changed.length ? { changed: changed.slice(0, LISTED) } : {}),
      ...(Object.keys(more).length ? { more } : {}),
      pages: r.pages,
      ...(r.notes.length ? { notes: r.notes } : {}),
    },
    ['pages', 'notes'],
  )
}
const HINT = 'All ids: read, or diff(from, to).'

const JSX_INSTRUCTIONS = [
  'Culm builds a site from HTML/CSS, literal JSX or JSON nodes. Write {baseRevision,page,html,css?}, {baseRevision,page,json:{kind:"text",text:"Hello"}}, or JSX as below. No registered block is needed. An empty site starts with NO pages; culm init writes a one-page blank site: header > hrow > brand, hnav; footer > frow > fnote, fnav (brand, fnote are Text, "My site" and "My site."; hnav, fnav are Menu); fonts sys:sans, text sizes 11 to 96 (displayMax 240). Call describe once for pages and the revision, then write.',
  'One-shot: ONE write {jsx, baseRevision} holding the whole site: <Site fonts colors look /> <Header>...</Header> <Footer>...</Footer> <Page path="/" title="Home">...</Page> (one <Page> per page; no page argument). It is applied in one batch, all or nothing. The reply is all you need to go on: the new revision, findings (each with node id and JSX path), warnings, and an index of every tree (top-level sections with id, kind, first words). Fix the findings with write {target: "<node id>", jsx, baseRevision: <revision of the reply>}: only that part is replaced, the rest is not resent. Give id="..." to the parts you may change later (hero, pricing); a node without one gets a readable id (h1freshbread). An optional part of a block (an id with a dot, such as b1.note) comes back only through the block\'s setting, not written by hand.',
  'Edit: find {text | kind | id | selector such as "Row > Text[level=1]" or "Button[text*=Order]", tree?} returns each match as small JSX with its id, tree, path and the revision; then write {target: id, jsx: the ONE element that replaces it, baseRevision}. No read, no resend of the other parts. page + jsx writes one whole tree (page id, "header" or "footer"), as before.',
  'CSS-style values are converted, not refused: width "100%" (fill) or "50%", "24px", "1.5rem", padding "8px 16px", rgba(...) and named colours, a CSS box-shadow string, letterSpacing in px, a font-family name (the Google font is fetched), a text size outside the site range (clamped). A setting that does not apply is moved to where it does (bg on a Shape is its fill, color on a Divider its line, justify on a Box makes it a Column); anything else is refused, all named (pasted html: warned). Conversions are listed in warnings with its path, line and column; write Culm forms to avoid the warnings.',
  'Elements are the kinds: Box Row Column Grid Free List Table TableRow TableCell Text Image Icon Button Divider Video Menu Form Field Details Embed Shape. Values are literals only: "text", {12}, {true}, {{object}}, {[array]}; no variables, calls or spread.',
  'Words go between the tags: <Text level="h1">Hello</Text>, <Button label="Go" link={{url:"https://x.com"}} /> (or link={{page:"/about"}}). Settings are attributes by their names: Text level (h1-h6, p, span), Image src alt fit, Icon name="lucide:github" (or a built-in like star), Row/Column as, Grid cols, Shape geometry={{type:"rect",radius:24}} fill="brand" (or {{from:"brand",to:"ink",angle:135}}), Menu which, Button label link.',
  'Style: style={{...}} with Culm names: bg color (brand ink bg muted line or #hex), size weight lineHeight letterSpacing textAlign, padding margin (number or [top,right,bottom,left]), gap, width height (fill, fit or {n:1100,unit:"px"}), maxWidth, align justify wrap, radius, border {width,color}, overflow ("clip"), balance, rotate (degrees; rotate 45 for diamond frames, on a Shape, Box or Icon). A block with a maxWidth is centred in its parent unless you give its slot an align. Layers: tablet={{...}} phone={{...}} hover={{...}} dark={{...}}; md and sm (below 768 and 640 px) and focusWithin (a container, paint only, while anything in it has focus) go in states={{ md: {...}, sm: {...}, focusWithin: {...} }}. Placement: slot={{grow:1,align:"center"}} in a row or column, placement={{mode:"behind"}} for a decorative Shape. Node name: nodeName.',
  '<Site fonts={{heading:"google:Roboto Slab",body:"google:Open Sans"}} colors={{accent:"#c2410c"}} look={{brand:"#1d4ed8"}} /> may come first in a write: it sets the site fonts (a Google family is fetched), named colours and the look.',
  'Example: <Column id="hero" style={{bg:"ink",color:"bg",overflow:"clip",align:"center",padding:[96,16,96,16]}} phone={{padding:[64,16,64,16]}}><Shape placement={{mode:"behind"}} geometry={{type:"rect"}} fill={{from:"brand",to:"ink",angle:135}} /><Row slot={{align:"center"}} style={{width:"fill",maxWidth:{n:1100,unit:"px"},gap:48,wrap:true,align:"center"}}><Column slot={{grow:1}} style={{gap:20}}><Text level="h1" style={{size:56,weight:800,balance:true}}>Fresh bread daily</Text><Button label="Order" link={{url:"https://example.com"}} style={{bg:"bg",color:"ink",radius:999,padding:[14,32,14,32]}} /></Column></Row></Column>',
  'The header and footer (header > hrow > brand, hnav; footer > frow > fnote, fnav) are PLACEHOLDERS: rewrite them in <Header> and <Footer> (or write page "header" / "footer") to match the design, or make them minimal (one slim bar, one line) when the design has none. The first element you write IS the bar (root padding, rule and centring are removed on a write). The Menu hnav (which="menu") is not required: delete it when the design has no nav of its pages, or replace it with your own links. A header as a left sidebar at 901px and wider: style={{side:280,...}} on that top element (it is a bar again on narrower windows); height:"fill" on the bar fills the sidebar.',
  'Copy the design, do not invent: add the shadows, rings, gradients, toggles and icons you see (shadow, gradient, Icon); keep an alternating image-text row alternating and give it phone={{order:-1}} on the image so it comes first on a phone; a Field with only a placeholder needs no label (omit it); two columns of equal width are <Grid cols={2}> or slot={{grow:1}}, not two width:"fill" blocks; give a Grid phoneCols and a cell a phone span; upper:true for capitals; prefer fa6-solid or fa6-brands for filled glyphs; Fields may sit side by side in a Row inside the Form; <Grid divide>, <List divide>, <Row divide>, <Column divide> draw a line between items (a ruled grid: gap 0, padding on the items); shadow, radius and border work on Image (an avatar is radius 999 plus a shadow); a header gradient is style={{gradient:{angle:180,stops:[{color:"#fff",at:0},{color:"#e9ecef",at:100}]}}}; a logo shape is a Shape with geometry={{type:"path",d:"..."}}; the square menu button on a phone is <Menu foldOn="phone" toggle="box"/> (or "outline"); a link inside a header or footer has no underline unless you write <u>.',
  'A refused write returns problems, the revision, and a draft when available. Fix a field without resending the page: write {baseRevision,draft,edits:[{op:"replace",path:"/patch/0/id",value:"intro"}]}.',
].join(' ')

/** The sections profile: the one-shot text, with the receipt it really returns in place of the full findings and index. */
export const SECTIONS_INSTRUCTIONS = JSX_INSTRUCTIONS.replace(
  /The reply is all you need to go on:.*?Fix the findings with/,
  'The reply is a short receipt: revision, roots (the written parts), issues (at most 3, one per check, each with node id and fix), moreIssues (true when more findings exist: call measure), measurement (complete, partial or incomplete), measuredRevision (when the measurement ran at another revision), replayed and a warning count. Fix the issues with',
)

/** What the client reads once at initialize: the working order, in the order an agent should use it. The JSX route first; the operations after it, still available. */
export const INSTRUCTIONS =
  JSX_INSTRUCTIONS +
  ' The operation tools (apply, plan, catalogue) stay available for what JSX does not say. ' +
  'To declare a tool on a site that has none, read the catalogue entry for setTool. ' +
  'Culm builds a site through checked operations. Work in this order. 1. Read catalogue guide once: it has the setup batch and the shortest shape batch, so no catalogue lookups are needed after it. 2. Set the design first in one batch: setLook, setFonts, addPage. A Google family goes in setFonts as {google:"Name",weights:[400,700]} and is then named up:<name in lower case, dashes>; an icon may be any Iconify set:name. 3. Compose each section from kinds (column, row, grid, text, image, button, shape) with add, setStyle and setProps. Give every section at least one decorative shape or a recipe from catalogue recipes (hero, split, cta-band, card, divider, buttons): its ops go to apply as they are, then setText. 4. Send many operations in one apply; apply checks them as plan does, so skip plan for routine batches. Save a section you repeat with makeComponent. 5. End with measure, and repair what it reports. Fix each finding once on each node; if the same finding comes back on that node, try the other way its fix names once, then move on.'

/** The characters an agent is served: the `instructions`, each tool's description and schema, and a proxy for Codex's `ALL_TOOLS` (every tool's description plus the instructions plus its schema). Used by tests and `scripts/`. */
export const servedText = (o: {
  tools: { name: string; description?: string; inputSchema: unknown }[]
  instructions: string
}) => {
  const perTool: Record<string, { description: number; schema: number }> = {}
  let codexListing = 0
  for (const t of o.tools) {
    const description = (t.description ?? '').length
    const schema = JSON.stringify(t.inputSchema).length
    perTool[t.name] = { description, schema }
    codexListing += description + 2 + o.instructions.length + schema
  }
  return { instructions: o.instructions.length, perTool, codexListing }
}

export function createMcpServer(o: McpOptions): Server {
  const { registry, site, allow, locate } = o
  /** What this session last read of the folder: a hand edit it names is judged by those files, so another session's read never stands for this one's. A write from a revision it has not read is blind. */
  let lastRead: { n: number; stamp?: string } | undefined
  const sawOf = (n: number) => (lastRead?.n === n ? lastRead.stamp : undefined)
  const blindAt = (n: number) => lastRead?.n !== n
  // every method runs on the store given, so a class store's private fields stay readable
  const store: SiteStore = {
    head: s => o.store.head(s),
    get: (s, n) => o.store.get(s, n),
    ...(o.store.damaged ? { damaged: (s, n) => o.store.damaged!(s, n) } : {}),
    ...(o.store.limitsAt
      ? { limitsAt: (s, n) => o.store.limitsAt!(s, n) }
      : {}),
    replay: (s, k) => o.store.replay(s, k),
    commit: (s, c) => {
      const saw = sawOf(c.expected)
      return o.store.commit(s, {
        ...c,
        ...(saw !== undefined ? { saw } : {}),
        ...(blindAt(c.expected) ? { blind: true as const } : {}),
      })
    },
  }
  const sectionTools = [
    'describe',
    'find',
    'write',
    'measure',
    'build',
    'render',
    'add_package',
  ]
  const sectionsTools = ['describe', 'write', 'find', 'measure', 'build']
  const profile = o.sections
    ? sectionsTools
    : o.jsonOps
      ? sectionTools
      : undefined
  const compact = o.jsonOps && !o.sections
  /** The ops that write a file of the project rather than the site; each is the only op of its write. */
  const projectOps = [
    ...(o.setLimits ? ['limits'] : []),
    ...(o.setFavicon ? ['favicon'] : []),
    ...(o.writeFile ? ['file'] : []),
  ]
  const gpu = registry.gpu?.enabled === true
  const blocks = registry.blocks().some(dataOnly)
  /** Whether the site the server started with declares backends, values or live sources: only then are the live operations listed and accepted. Read once. */
  let started: Promise<boolean> | undefined
  const hasLive = (h: { doc: SiteDocument } | { problems: Problem[] }) =>
    !('doc' in h) ||
    [h.doc.backends, h.doc.values, h.doc.liveSources].some(x => x?.length)
  const withLive = () =>
    (started ??= store.head(site).then(hasLive, () => true))
  const projectText = o.writeFile
    ? ' file writes data/<name>.json or assets/<name>.svg (text null deletes; replaces: the sha256 of the file it writes over); favicon names a picture under assets/; each is written alone.'
    : ''
  const listed = (live: boolean) =>
    o.sections
      ? TOOLS.filter(t => sectionsTools.includes(String(t.name))).map(t =>
          t.name === 'write'
            ? {
                ...t,
                description: `${t.description} Replies with a short receipt: revision, roots, at most 3 issues (moreIssues when there are more), and measurement: complete, partial or incomplete. Use find and measure for the rest. ops holds one op: site${projectOps.map(x => `, ${x}`).join('')}.${projectText}`,
                inputSchema: {
                  ...(t.inputSchema as { properties: Obj }),
                  properties: {
                    ...(t.inputSchema as { properties: Obj }).properties,
                    ops: oneOpSchema(projectOps),
                  },
                },
              }
            : t,
        )
      : compact
        ? TOOLS.filter(t => sectionTools.includes(String(t.name))).map(t =>
            t.name === 'write'
              ? {
                  ...t,
                  description: `Commit 1–32 ordered insert/update/replace/move/remove/theme/site/addPage/removePage/setPage${gpu ? '/addCustomEffect' : ''}${live ? '/setValues/setLiveSources' : ''} operations atomically. One write edits one page: page:"header"|"footer" for chrome. Give addPage a page id and write to it. Ids are site-wide: prefix with the page id (abouthero). theme.value keys: brand, ink, bg, headingFont, bodyFont, labelFont ("google:Family"; a bare name too on a folder site), corners (px number or "square"), dark. Each insert.node is one JSON section;${blocks ? ' insert takes {use,look?,id?,set?} for a registered block;' : ''} update merges fields (props, set, slot, placement, hide, state, on, style, phone, tablet, md, sm, hover, dark, focusWithin, motion, tool) on an id. Give motion as {trigger,effect,settings?}, {trigger,steps}${gpu ? ', or {trigger:"enter-view",gpu:"mist"} after addCustomEffect {effect:{name,source,settings}}' : ''}; update.motion:null clears it. site takes name, or languages:[{code,overrides}]: all that a language of the site changes in the header or footer (describe {languages:true} gives it).${live ? ' update.live {source,load,send?,then?,else?} (null clears), setValues and setLiveSources add site values and live sources.' : ''}${projectText} Move defaults to the page root. Returns revision and section ids; measure:true (or {pages,widths,classes,states}) adds the findings, new and fixed, for the pages written, or for every page (8 at most, the rest in skipped) after a header, footer, menu, theme or site change; read:true adds the nodes written.`,
                  inputSchema: schema(
                    {
                      baseRevision: num,
                      page: str,
                      key: str,
                      ops: editSchema(live, gpu, true, projectOps, blocks),
                      measure: { anyOf: [bool, { type: 'object' }] },
                      read: bool,
                    },
                    ['baseRevision', 'ops'],
                  ),
                }
              : t.name === 'describe'
                ? {
                    ...t,
                    description:
                      'Authoring guide, revision, pages, display range and section outline (as find with no filters). Optional, one of: kind or style (looks one up), look, languages (true or a code), example (state, figure, group, phone-row, display, motion, tabs, dialog, chart, diagram or poster).',
                  }
                : t.name === 'find'
                  ? {
                      ...t,
                      description:
                        'Without filters, outline the actual section ids. Use tree, text, kind, id, selector, limit, offset or full:true to inspect individual nodes.',
                    }
                  : t,
          )
        : gpu && !projectOps.length
          ? TOOLS
          : TOOLS.map(t => {
              if (t.name !== 'write') return t
              const s = t.inputSchema as { properties: Obj }
              return {
                ...t,
                inputSchema: {
                  ...s,
                  properties: {
                    ...s.properties,
                    ops: editSchema(true, gpu, false, projectOps),
                  },
                },
              }
            })
  // `add_package` is offered where there is a project folder to add to, and in no profile where there is none
  const exposed = (live: boolean) =>
    listed(live).filter(t => t.name !== 'add_package' || o.addPackage)
  const server = new Server(
    { name: 'culm', version: FRAMEWORK_VERSION },
    {
      capabilities: { tools: {} },
      instructions: o.sections
        ? SECTIONS_INSTRUCTIONS
        : compact
          ? MCP_POINTER
          : INSTRUCTIONS,
    },
  )
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: exposed(!compact || (await withLive())),
  }))

  /** `ops`: what was sent, when the problems are about that; `page`: they came from a page write, which cannot carry setSite. */
  const fail = (problems: Problem[], ops?: unknown, page?: boolean) =>
    refuse(
      problems.map(p => byHand(p, ops, page)),
      locate,
    )
  /** Core says how to release what must stay; here that is a person's to do, in the file. */
  const byHand = (p: Problem, ops?: unknown, page?: boolean): Problem => {
    // the block was changed, and what a language changes in it was not
    const sent =
      Array.isArray(ops) &&
      ops.some(op => isObj(op) && op.languages !== undefined)
    if (/^languages\.\d+\.overrides\b/.test(p.path ?? '') && !sent)
      return {
        ...p,
        message: `${p.message} ${
          compact
            ? 'Send op site first, in the same write, with languages:[{code,overrides}]: the overrides describe {languages:true} gives and that change taken out.'
            : o.sections
              ? 'First a person takes that change out of site.json, or culm mcp --full does with setSite.'
              : `Send setSite first, in ${page ? 'an apply of its own' : 'the same apply'}, with the languages describe {languages:true} gives and that change taken out${page ? '; then send this write again from the new revision' : ''}.`
        }`,
      }
    const m = /^(.*?) (?:To allow that, (.*)|Release it first: .*)$/s.exec(
      p.message,
    )
    if (!m) return p
    const c = /\bin (?:the )?component "([^"]+)"/.exec(p.message)?.[1]
    const { file } = (locate?.(p) ?? p) as { file?: string }
    return {
      ...p,
      message: `${m[1]} Do not release it yourself: a person can allow that by editing ${(c && o.pieceFile?.(c)) ?? file ?? 'the site'}: ${m[2] ?? 'remove "required": true from it, or write "required": false on a form or a field.'}`,
    }
  }
  const drafts = writeDrafts()
  /** The limits a revision was judged with, when the store keeps them per revision; else the ones this server was given. */
  const limitsOf = async (revision: number) =>
    (await store.limitsAt?.(site, revision)) ?? o.limits
  /**
   * The pages of a written document that pass a ceiling, which `culm build` refuses: a write is kept, so its reply says it. Judged by the
   * limits of revision `n`, without the project's files: the fonts and icons a write fetches are held by then. The pages `ops` write come
   * first; three are said whole and the rest named, so a site with many does not fill every reply. A page that is as the last write left
   * it is not compiled again.
   */
  const keptPages = pagesInMemory()
  const overLimits = async (
    doc: SiteDocument | undefined,
    n: number,
    ops: unknown = [],
    checked?: Ahead['checked'],
  ): Promise<Problem[]> => {
    if (!doc) return []
    const limits = await limitsOf(n)
    const held = o.held ? await o.held() : undefined
    const pages = new Map<string, Problem[]>()
    for (const p of compileSite(
      doc,
      {
        registry,
        data: o.data,
        ...(held ? { fonts: held.fonts, icons: held.icons } : {}),
        ...(limits ? { limits } : {}),
      },
      // no links are given, and the plug-ins of a session are fixed
      {
        reuse: keptPages({ config: {}, plugins: { loaded: [] } }),
        ...(checked && { checked }),
      },
    ).problems) {
      const page = /^pages\.([^.]+)\./.exec(p.path ?? '')?.[1]
      if (p.code !== 'RESOURCE_LIMIT_EXCEEDED' || !page) continue
      pages.set(page, [
        ...(pages.get(page) ?? []),
        {
          ...p,
          message: `The page "${page}" is over a limit and does not build: ${p.message}${compact && o.setLimits && p.path!.endsWith('.css') ? ' The limits op changes it too.' : ''}`,
        },
      ])
    }
    const wrote = new Set(
      (Array.isArray(ops) ? ops : []).map(op =>
        isObj(op) ? (isObj(op.tree) ? op.tree.page : op.page) : undefined,
      ),
    )
    const all = [...pages].sort(
      ([x], [y]) => Number(wrote.has(y)) - Number(wrote.has(x)),
    )
    const rest = all.slice(3)
    return [
      ...all.slice(0, 3).flatMap(([, ps]) => ps),
      ...(rest.length
        ? [
            {
              code: 'RESOURCE_LIMIT_EXCEEDED' as const,
              message: `${rest.length} more ${rest.length === 1 ? 'page is' : 'pages are'} over a limit: ${choices(rest.map(([id]) => id))}.`,
            },
          ]
        : []),
    ]
  }
  /** What `written` read and found over a limit, for the tool that called it: a site is read and compiled once for one write. */
  const wrote = new WeakMap<Result, { doc?: SiteDocument; over: Problem[] }>()
  /**
   * The reply of `apply` and `restore`. `head` is what this request read before it wrote, which `from` names; `quiet` leaves the warnings to the
   * caller. `o.data` is of that same read: a folder's head brings its rows with it.
   */
  const written = async (
    r: Extract<ApplyResult, { ok: true }>,
    from: unknown,
    ops?: unknown,
    head?: Head,
    quiet?: boolean,
  ): Promise<Result> => {
    const doc = await store.get(site, r.revision)
    const over = await overLimits(doc, r.revision, ops)
    const sent = Array.isArray(ops) ? (ops as Obj[]) : []
    const before =
      quiet || !doc
        ? undefined
        : head?.revision === from
          ? head!.doc
          : await store.get(site, from as number)
    const data = before && drawsData(before, doc) ? o.data : undefined
    const warns = [
      // first: a long list is cut from its end
      ...(before && doc
        ? lostTicks({ doc: before, data }, { doc, data }, registry)
        : []),
      ...over,
      ...(before && doc
        ? writeLosses(
            sent.map(op => ({ op })),
            before,
            doc,
            registry,
          )
        : []),
    ]
    const out = reply(
      summary(r, doc, {
        revision: r.revision,
        from,
        hint: HINT,
        ...(warns.length ? { warning: warningText(warns) } : {}),
      }),
    )
    wrote.set(out, { doc, over })
    return out
  }
  /** The one read of the folder a request works from: a refusal, the snapshot, or nothing for a host without a folder (its options are read as they are). */
  const snapshotOf = async (h: {
    revision: number
    doc: SiteDocument
  }): Promise<FolderSnapshot | Result | undefined> => {
    if (!o.snapshot) return undefined
    const s = await o.snapshot({ revision: h.revision, doc: h.doc })
    return 'problems' in s ? fail(s.problems) : s
  }
  const readOf = (h: { revision: number; readStamp?: string }) => ({
    n: h.revision,
    ...(h.readStamp !== undefined ? { stamp: h.readStamp } : {}),
  })
  /** The call a tool runs in: its cancellation, which only what opens Chrome looks at (a write is never cut short), and for a reading tool what was there before it began, and the head it read. */
  const calls = new AsyncLocalStorage<{
    signal: AbortSignal
    before: typeof lastRead
    head?: Head
  }>()
  /** A head the folder options refused because this session's trackers or GPU grant no longer match culm.json: only a restart reads them again. */
  const mustRestart = (h: unknown): h is { problems: Problem[] } =>
    isObj(h) &&
    Array.isArray(h.problems) &&
    h.problems.some(
      (p: Problem) =>
        p.code === 'POLICY_VIOLATION' || p.code === 'UNSUPPORTED_CAPABILITY',
    )
  const headOf = async (reading = false): Promise<Head | Result> => {
    const h = await store.head(site)
    const call = calls.getStore()
    if (reading && call && 'revision' in h) call.head = h
    return 'problems' in h ? fail(h.problems) : h
  }
  /** The head as an agent reads it. */
  const readable = <H extends { doc: SiteDocument }>(h: H): H =>
    o.redact ? { ...h, doc: o.redact(h.doc) } : h
  const readHead = async (): Promise<Head | Result> => {
    const h = await headOf(true)
    return 'content' in h ? h : readable(h)
  }
  /** A core reply: a refusal, or the reply itself. */
  const pass = (r: unknown): Result =>
    isObj(r) && r.ok === false ? fail(r.problems as Problem[]) : reply(r as Obj)
  const treeOf = (a: Obj): Tree | undefined =>
    (a.tree ?? (typeof a.page === 'string' ? { page: a.page } : undefined)) as
      Tree | undefined
  const request = (a: Obj, ops: unknown = a.ops) => ({
    site,
    baseRevision: a.baseRevision as number,
    key: a.key as string,
    ops: ops as never,
  })
  const entriesOf = (a: Obj) =>
    Array.isArray(a.ops) ? a.ops.map((op: unknown) => ({ op })) : []
  /** baseRevision is required and a non-negative integer; anything else is refused before any fetch. */
  const badBase = (a: Obj): Result | undefined =>
    Number.isInteger(a.baseRevision) && (a.baseRevision as number) >= 0
      ? undefined
      : fail([
          bad('baseRevision must be a non-negative integer.', 'baseRevision'),
        ])
  /** The batch with what it names fetched into the folder (`plan` and `apply` agree on it); a refusal, or the ops to run. */
  const fetched = async (a: Obj, doc: SiteDocument, offline = false) => {
    if (!o.fetch || !Array.isArray(a.ops)) return { ops: a.ops }
    const r = await o.fetch(a.ops, doc, offline, !offline)
    return r.ok
      ? { ops: r.ops, publish: r.publish }
      : { refusal: fail(r.problems) }
  }
  // `measure` continues from the report it made, not a second run
  let last: { key: string; rows: Obj[]; meta: Obj } | undefined

  const replayReceipt = (
    receipt: { identity: string; text: string },
    identity: string,
    shape: 'sections' | 'limits' | 'favicon' = 'sections',
  ): Result => {
    if (receipt.identity !== identity)
      return fail([
        {
          code: 'KEY_CONFLICT',
          message: 'This key was used for other content; use another key.',
          path: 'key',
        },
      ])
    try {
      if (typeof receipt.text === 'string' && receipt.text.length <= READ_CAP) {
        const body: unknown = JSON.parse(receipt.text)
        if (
          isObj(body) &&
          typeof body.cut === 'boolean' &&
          Number.isSafeInteger(body.revision) &&
          (shape === 'limits'
            ? isObj(body.limits) && Number.isInteger(body.limits.css)
            : shape === 'favicon'
              ? 'favicon' in body
              : Array.isArray(body.sections))
        )
          return { content: [{ type: 'text', text: json(body) }] }
      }
    } catch {
      /* A damaged store receipt is not an MCP response. */
    }
    return fail([
      {
        code: 'INVALID_DOCUMENT',
        message: 'The stored write receipt cannot be read.',
      },
    ])
  }

  const tools: Record<
    string,
    (
      a: Obj,
      snapshot?: Head,
      ordered?: OrderedWrite,
      /** The operations come from a write that has checked them itself. */
      checked?: boolean,
      /** The plan that check made, of the head it read. */
      ahead?: Ahead,
    ) => Promise<Result>
  > = {
    async describe(a) {
      const h = await headOf(true)
      if ('content' in h) return h
      const asked = (
        ['kind', 'style', 'example', 'look', 'languages'] as const
      ).filter(k => a[k] !== undefined)
      if (asked.length > 1)
        return fail([
          bad('Give one of kind, style, example, look or languages.', asked[1]),
        ])
      const what = asked[0]
      if (what === 'kind' || what === 'style') {
        const r =
          typeof a[what] === 'string'
            ? lookUp(registry, what, a[what])
            : { ok: false as const, message: `${what} must be a name.` }
        return r.ok
          ? reply({ revision: h.revision, ...r.found })
          : fail([bad(r.message, what)])
      }
      if (a.example !== undefined) {
        if (
          typeof a.example !== 'string' ||
          !Object.hasOwn(examples, a.example)
        )
          return fail([
            bad(`Choose ${Object.keys(examples).join(', ')}.`, 'example'),
          ])
        return reply({
          revision: h.revision,
          example: a.example,
          node: examples[a.example as keyof typeof examples],
        })
      }
      if (a.languages !== undefined) {
        const { doc } = readable(h)
        const all = doc.languages ?? []
        const asked = all.filter(
          l => a.languages === true || l.code === a.languages,
        )
        if (!asked.length)
          return fail([
            bad(
              all.length
                ? `Give true, or one of ${all.map(l => l.code).join(', ')}.`
                : 'The site names no languages.',
              'languages',
            ),
          ])
        const whole = { revision: h.revision, languages: asked }
        // never a list with a language or a change left out: sent back, it would remove them
        return json(whole).length < READ_CAP - 100
          ? reply(whole)
          : reply({
              revision: h.revision,
              languages: languageLines({ ...doc, languages: asked }),
              hint:
                asked.length > 1
                  ? 'Too large for one reply: describe {languages:"<code>"} gives one whole.'
                  : 'Too large for one reply: find {tree:"header", id:"<id>"} gives what it changes at one block.',
            })
      }
      if (a.look !== undefined) {
        const l = registry.looks().find(x => x.id === a.look)
        return l
          ? reply({ revision: h.revision, look: l })
          : fail([
              bad(
                registry.looks().length
                  ? `Choose ${registry
                      .looks()
                      .map(x => x.id)
                      .join(', ')}.`
                  : 'No plug-in of this site gives a look; look names one of those.',
                'look',
              ),
            ])
      }
      // picked field by field: a path or a refusal reason is never served
      const plugins = (o.plugins ?? []).map(({ name, npmVersion }) => ({
        name,
        npmVersion,
      }))
      // a plug-in's looks, named here; `look` gives one whole, to pass as `setLook` (--full) or as the compact `theme`
      const looks = registry.looks().map(({ id, name }) => ({ id, name }))
      // the raw head, never the redacted one: the snapshot is of the document that was read
      const snap = await snapshotOf(h)
      if (snap && 'content' in snap) return snap
      const css = (snap ? snap.limits : o.limits)?.css
      // read-only: a site that loads a vendor script says so here, so an agent does not mistake its wider policy for a fault to fix
      const analytics = (snap ? snap.trackers : o.trackers)?.analytics
      const notice = widenedNotice(analytics, h.doc.origins?.img !== undefined)
      const widened = notice
        ? {
            policy: {
              widened: widenedVendors(analytics).map(w => w.vendor),
              notice,
            },
          }
        : {}
      const hint = nameHint(h.doc.name)
      const unnamed = hint ? { nameHint: hint } : {}
      /** The limits an agent plans for; both profiles report this object. */
      const ceilings = () => ({
        page: {
          ...BUDGETS,
          // Culm's own module and script, which no write changes: JSON leaves them out
          surface: undefined,
          surfaceTools: undefined,
          depth: registry.limits.depth,
          appScripts: registry.limits.appScripts,
          // what culm.json says about the CSS ceiling, so an agent plans for it; false: none
          ...(css === undefined ? {} : { css }),
        },
        nodes: MAX_NODES,
        treeDepth: registry.limits.depth,
        operations: 200,
        requestChars: 1_000_000,
      })
      // the guide is served here once: `fit` counts it but trims only the outline, then the pages, then the block list
      if (compact) {
        const { doc } = readable(h)
        return reply(
          fit(
            {
              revision: h.revision,
              name: doc.name,
              ...unnamed,
              ...(gpu ? { features: { gpu: true } } : {}),
              ...(doc.styles?.textRange
                ? { textRange: doc.styles.textRange }
                : {}),
              // this profile's only writer, the compact write, takes at most 32 edits, not a batch's 200 operations
              ceilings: { ...ceilings(), operations: MAX_OPS },
              plugins,
              ...widened,
              ...(looks.length
                ? {
                    looks,
                    lookHint:
                      'describe {look: id} returns the whole look; pass it as the value of a theme op.',
                  }
                : {}),
              pages: doc.pages.map(p => ({ id: p.id, path: p.slug })),
              ...(doc.languages?.length
                ? {
                    languages: languageLines(doc),
                  }
                : {}),
              outline: indexOf(doc),
              guide: JSON_GUIDE,
              ...(blocks
                ? {
                    // no guides here: they can run to 500 characters each
                    blocks: [
                      'Blocks (insert {use}):',
                      ...registry
                        .blocks()
                        .filter(dataOnly)
                        .map(
                          b =>
                            `${b.id}: looks ${b.looks.map(l => l.id).join(', ')}${b.settings?.length ? `; set ${b.settings.map(x => x.key).join(', ')}` : ''}`,
                        ),
                    ],
                  }
                : {}),
            },
            ['outline', 'pages', 'blocks', 'looks', 'languages'],
            true,
          ),
        )
      }
      const s = siteOutline(h)
      if (!s.ok) return fail(s.problems)
      // the pages are the one list of this reply: on a site with more than fit, they are cut
      return reply(
        fit(
          {
            framework: FRAMEWORK_VERSION,
            schema: SCHEMA_VERSION,
            pluginApi: API_VERSION,
            measureProfile: MEASURE_PROFILE,
            site,
            name: s.name,
            ...unnamed,
            revision: h.revision,
            ceilings: ceilings(),
            readCap: READ_CAP,
            required: s.required,
            textRange: s.textRange ?? null,
            folder: o.folder === true,
            plugins,
            ...widened,
            ...(looks.length ? { looks } : {}),
            ...(o.out ? { out: o.out } : {}),
            pages: h.doc.pages.map(p => ({ id: p.id, path: p.slug })),
            ...(h.doc.languages?.length
              ? { languages: languageLines(h.doc) }
              : {}),
          },
          ['pages', 'looks', 'languages'],
        ),
      )
    },

    async read(a) {
      const c = badCursor(a)
      if (c) return c
      const h = await readHead()
      if ('content' in h) return h
      if (a.format !== undefined && a.format !== 'json' && a.format !== 'jsx')
        return fail([bad('format must be json or jsx.', 'format')])
      if (a.format === 'jsx') {
        const t = a.tree ?? a.page
        const root =
          t === 'header' || t === 'footer'
            ? h.doc[t]
            : h.doc.pages.find(p => p.id === (isObj(t) ? (t as Obj).page : t))
                ?.root
        if (!root)
          return fail([
            bad('page must be a page id, "header" or "footer".', 'page'),
          ])
        try {
          return reply({
            revision: h.revision,
            page: isObj(t) ? (t as Obj).page : t,
            jsx: (root.children ?? [])
              .map(c => emit(c, '', registry))
              .join('\n'),
          })
        } catch (e) {
          return fail([
            bad(
              `This tree cannot be shown as JSX (${why(e)}). Use format json.`,
              'page',
            ),
          ])
        }
      }
      const cursor = typeof a.cursor === 'string' ? { cursor: a.cursor } : {}
      switch (a.what) {
        case 'site':
          return pass(siteOutline(h, cursor))
        case 'page':
          return pass(
            pageOutline(h, treeOf(a) as Tree, {
              ...cursor,
              ...(a.depth !== undefined ? { depth: a.depth as number } : {}),
              ...(a.from !== undefined ? { from: a.from as string } : {}),
            }),
          )
        case 'node':
          return pass(
            readNode(h, treeOf(a) as Tree, a.id as string, cursor, registry),
          )
        case 'search':
          return pass(
            search(h, {
              text: a.text,
              kind: a.kind,
              block: a.block,
              ...cursor,
            } as never),
          )
        default:
          return fail([bad('what must be site, page, node or search.', 'what')])
      }
    },

    async catalogue(a) {
      const c = badCursor(a)
      if (c) return c
      const h = await readHead()
      if ('content' in h) return h
      return pass(
        catalogue(registry, {
          what: a.what,
          ...(a.id !== undefined ? { id: a.id } : {}),
          ...(a.cursor !== undefined ? { cursor: a.cursor } : {}),
          site: h,
        } as Parameters<typeof catalogue>[1]),
      )
    },

    async plan(a) {
      const badRev = badBase(a)
      if (badRev) return badRev
      const h = await headOf()
      if ('content' in h) return h
      if (Number.isInteger(a.baseRevision) && a.baseRevision !== h.revision)
        return fail([
          {
            code: 'REVISION_CONFLICT',
            message: `The site is at revision ${h.revision}, not ${a.baseRevision}. Nothing was checked; read it again (describe or find), then send the plan from revision ${h.revision}.`,
            path: 'baseRevision',
          },
        ])
      // apply migrates an older head before it plans; plan must agree
      let head = h.doc
      if (head.schemaVersion < SCHEMA_VERSION) {
        const m = migrate(head)
        if (!m.ok) return fail([m.problem])
        head = m.doc
      }
      const lists = lostLists(entriesOf(a), head)
      if (lists.length) return fail(lists)
      const f = await fetched(a, head)
      if (f.refusal) return f.refusal
      const r = plan(
        head,
        registry,
        {
          ...request(a, f.ops),
          key: typeof a.key === 'string' ? a.key : 'plan',
        },
        allow,
      )
      if (!r.ok) return fail(r.problems, a.ops)
      const problems = await f.publish?.(true)
      return problems?.length
        ? fail(problems)
        : reply(summary(r, r.doc, { revision: h.revision }))
    },

    async apply(a, snapshot, ordered, checked, made) {
      const badRev = badBase(a)
      if (badRev) return badRev
      const h = snapshot ?? (await headOf())
      if ('content' in h) return h
      // a key already committed is replayed by core, whatever the revision is now; the fetch still runs (held files: no request)
      const seen =
        typeof a.key === 'string' ? await store.replay(site, a.key) : undefined
      if (ordered && seen?.receipt)
        return replayReceipt(seen.receipt, ordered.identity)
      // A seen key resolves from held files only, with no request: a true replay needs nothing new. A batch that would fetch is not a replay.
      const offline = seen ? await fetched(a, h.doc, true) : undefined
      // a reused key whose batch is not what it committed is a key conflict, before any request
      if (seen && offline?.refusal)
        return fail([
          {
            code: 'KEY_CONFLICT',
            message: 'This key was used for other content; use another key.',
            path: 'key',
          },
        ])
      if (
        !seen &&
        Number.isInteger(a.baseRevision) &&
        a.baseRevision !== h.revision
      )
        return fail([
          {
            code: 'REVISION_CONFLICT',
            message: `The site is at revision ${h.revision}. Nothing was written; read it again (describe or find), then send the write from revision ${h.revision}.`,
            path: 'baseRevision',
          },
        ])
      const lists = seen || checked ? [] : lostLists(entriesOf(a), h.doc)
      if (lists.length) return fail(lists)
      const f = offline && !offline.refusal ? offline : await fetched(a, h.doc)
      if (f.refusal) return f.refusal
      // the head was read again, so the plan stands only for a document that is the same all through
      const ahead =
        made && isDeepStrictEqual(made.from, h.doc) ? made : undefined
      // Keep the same optimistic source read through fetch, compact projection
      // and core's plan. Even another head read on this server cannot replace it.
      // once the commit has been tried the snapshot has served: a refused commit reads the head as it is now
      let tried = false
      let over: Problem[] | undefined
      const transaction: SiteStore =
        h.readStamp === undefined && !f.publish && !ordered
          ? store
          : {
              head: s =>
                tried || (h.readStamp === undefined && !ordered)
                  ? store.head(s)
                  : Promise.resolve(ahead ? { ...h, doc: ahead.from } : h),
              replay: (s, k) => store.replay(s, k),
              get: (s, n) => store.get(s, n),
              commit: async (s, c) => {
                tried = true
                const problems = await f.publish?.()
                if (problems?.length) throw new AssetRefusal(problems)
                const passed = ordered
                  ? (over = await overLimits(
                      c.doc,
                      c.expected,
                      f.ops,
                      ahead && c.doc === ahead.plan.doc
                        ? ahead.checked
                        : undefined,
                    ))
                  : []
                const receipt = ordered && {
                  identity: ordered.identity,
                  text: ordered.response(c.doc, c.expected + 1, passed)
                    .content[0]!.text,
                }
                const receiptFor = ordered
                  ? (revision: number) =>
                      revision === c.expected + 1
                        ? receipt!.text
                        : ordered.response(c.doc, revision, passed).content[0]!
                            .text
                  : undefined
                return store.commit(
                  s,
                  receipt
                    ? ({ ...c, receipt, receiptFor } as Parameters<
                        SiteStore['commit']
                      >[1])
                    : c,
                )
              },
            }
      const r = await apply(
        transaction,
        registry,
        request(a, f.ops),
        allow,
        ahead,
      ).catch((e: unknown) => {
        if (e instanceof AssetRefusal)
          return { ok: false as const, problems: e.problems }
        throw e
      })
      if (r.ok && ordered) {
        // The winning receipt is authoritative even if a simultaneous request
        // projected to the same core ops. Older external stores may not keep it.
        const saved = await store.replay(site, a.key as string)
        if (saved?.receipt)
          return replayReceipt(saved.receipt, ordered.identity)
        const doc = await store.get(site, r.revision)
        return ordered.response(
          doc,
          r.revision,
          over ?? (await overLimits(doc, r.revision, f.ops)),
        )
      }
      return r.ok
        ? written(r, a.baseRevision, f.ops, seen ? undefined : h, checked)
        : fail(r.problems, a.ops, checked)
    },

    async write(a) {
      const badRev = badBase(a)
      if (badRev) return badRev
      if (compact) {
        const extra = Object.keys(a).filter(
          k => !['baseRevision', 'page', 'key', 'ops'].includes(k),
        )
        if (extra.length)
          return fail([
            bad(
              `write does not take ${extra
                .slice(0, 5)
                .map(k => `"${k.slice(0, 40)}"`)
                .join(
                  ', ',
                )}. It takes baseRevision, ops, page, key, measure and read.`,
              extra[0]!.slice(0, 40),
            ),
          ])
        if (!Array.isArray(a.ops))
          return fail([
            bad(
              'Use baseRevision and ops in the JSON operations profile; page, key, measure and read are optional.',
              'ops',
            ),
          ])
      }
      if (a.draft !== undefined || a.edits !== undefined) {
        const amended = drafts.amend(a)
        if ('error' in amended) return fail([bad(amended.error, 'draft')])
        a = amended.input
        if (writesProject(a.ops)) return writeProject(a)
      }
      if (
        o.sections &&
        a.ops !== undefined &&
        !(
          Array.isArray(a.ops) &&
          a.ops.length === 1 &&
          isObj(a.ops[0]) &&
          a.ops[0].op === 'site'
        )
      )
        return fail([
          bad(
            'In --sections, ops takes one of site, limits, favicon or file. Write content as json, html or jsx.',
            'ops',
          ),
        ])
      if (a.append !== undefined && typeof a.append !== 'boolean')
        return fail([bad('append must be true or false.', 'append')])
      for (const k of ['page', 'key', 'title', 'path', 'target'])
        if (a[k] !== undefined && typeof a[k] !== 'string')
          return fail([bad(`${k} must be a text.`, k)])
      const base = a.baseRevision as number
      const moved = (revision: number) =>
        ({
          code: 'REVISION_CONFLICT',
          message: `The site is at revision ${revision}. Nothing was written; read it again (describe or find), then send the write from revision ${revision}.`,
          path: 'baseRevision',
          revision,
        }) as Problem
      // a retry with the same content has the same key, so core replays it
      const key =
        (a.key as string | undefined) ??
        `write-${createHash('sha256')
          .update(
            JSON.stringify([
              a.page,
              a.target,
              base,
              a.jsx,
              a.title,
              a.path,
              ...(a.append ? ['append'] : []),
              ...(
                [
                  'html',
                  'css',
                  'json',
                  'theme',
                  'insert',
                  'patch',
                  'ops',
                ] as const
              )
                .filter(k => a[k] !== undefined)
                .map(k => [k, a[k]]),
            ]),
          )
          .digest('hex')
          .slice(0, 40)}`
      let seen = await store.replay(site, key)
      const identity =
        a.ops === undefined
          ? undefined
          : createHash('sha256')
              .update(canonicalJson({ ...a, key: undefined }))
              .digest('hex')
      if (identity && seen?.receipt)
        return replayReceipt(seen.receipt, identity)
      const h = await headOf()
      if ('content' in h) return h
      // A concurrent caller may have won this key between the miss and the
      // head read. Resolve that win before refusing the base or projecting edits.
      if (!seen && base !== h.revision) {
        seen = await store.replay(site, key)
        if (identity && seen?.receipt)
          return replayReceipt(seen.receipt, identity)
        if (!seen) return fail([moved(h.revision)])
      }
      // the operations are built against the revision the caller read, so a retry builds the same ones
      const original = base === h.revision ? h.doc : await store.get(site, base)
      if (!original && identity)
        return fail([
          {
            code: 'UNSUPPORTED_CAPABILITY',
            path: 'key',
            message:
              'This store holds neither the original ordered-write receipt nor its base revision.',
          },
        ])
      const doc = original ?? h.doc
      const b = buildRequest(doc, registry, a as never, {
        // the one op of a sections write is read as the compact write reads it
        convert: compact || (o.sections && a.ops !== undefined),
        live: !compact || (await withLive()),
        gpu,
        project: projectOps,
        fetchFonts: !!o.fetch,
      })
      const at = { revision: h.revision, baseRevision: h.revision }
      // the look this write would leave, for the contrast refusal's suggestion
      const lookWritten = () =>
        (b.ok
          ? (b.ops.findLast(o => o.op === 'setLook') as
              { look: typeof doc.look } | undefined)
          : undefined
        )?.look ?? doc.look
      const rejected = (problems: Problem[]) =>
        refuseMany(
          problems.map(p => {
            const q = byHand(p, a.ops, true)
            if (!compact) return q
            return contrastHint(q, lookWritten())
          }),
          {
            ...at,
            ...(!compact ? drafts.remember(a) : {}),
          },
        )
      if (!b.ok) return rejected(b.problems)
      const added = (committed?: SiteDocument) =>
        b.ops.some(op => op.op === 'addPage')
          ? (committed?.pages ?? [])
              .filter(p => !doc.pages.some(q => q.id === p.id))
              .map(p => ({ id: p.id, slug: p.slug, root: p.root.id }))
          : []
      /** What was converted, then what this write asks for and the page leaves out: what was so before is not said again. */
      // shortcut: a live list cut short is known only once a page is compiled, so `culm build` says that one
      // a page made from each row is judged by its rows: the folder is read for them only when the site has such a page
      const made =
        doc.pages.some(p => p.each !== undefined) ||
        b.ops.some(op => 'each' in op && typeof op.each === 'string')
      const read = made
        ? await o.snapshot?.({ revision: h.revision, doc })
        : undefined
      const rows = !made
        ? undefined
        : read
          ? 'problems' in read
            ? undefined
            : read.data.rows
          : o.data.rows
      // the head above brought the rows of the same read with it
      const data = drawsData(doc, b.ops) ? o.data : undefined
      const lost = (site: SiteDocument) => [
        // a site value nobody supplies is for the build to say
        ...silentLosses(site, rows && { rows, values: null }),
        ...(rows ? rowPages(site, rows).problems : []),
      ]
      const warned = (committed?: SiteDocument, over: Problem[] = []) => {
        const key = (p: Problem) => `${p.nodeId} ${p.path} ${p.message}`
        const before = new Set(lost(doc).map(key))
        return [
          ...(committed
            ? lostTicks({ doc, data }, { doc: committed, data }, registry)
            : []),
          ...over,
          ...(committed
            ? writeLosses(b.plan.entries, doc, committed, registry)
            : []),
          ...b.warnings,
          ...(committed ? lost(committed) : [])
            .filter(p => !before.has(key(p)))
            .map(p => ({
              ...p,
              message: `"${p.nodeId ?? p.path}": ${p.message}`,
            })),
        ]
      }
      const ordered: OrderedWrite | undefined = identity
        ? {
            identity,
            response: (committed, revision, over) => {
              const warnings = warned(committed, over)
              const addedPage = b.ops.find(op => op.op === 'addPage') as
                { page?: string; slug?: string } | undefined
              const homeTouched = b.ops.some(
                op => isObj(op.tree) && (op.tree as Obj).page === 'home',
              )
              const pageId =
                a.page ??
                (homeTouched ? 'home' : undefined) ??
                addedPage?.page ??
                (addedPage?.slug &&
                  committed?.pages.find(p => p.slug === addedPage.slug)?.id) ??
                (b.ops.find(op => op.op === 'setPage')?.page as
                  string | undefined) ??
                'home'
              const treeRoot =
                pageId === 'header'
                  ? committed?.header
                  : pageId === 'footer'
                    ? committed?.footer
                    : committed?.pages.find(p => p.id === pageId)?.root
              return reply(
                fit(
                  {
                    revision,
                    sections: treeRoot?.children?.map(n => n.id) ?? [],
                    // the ids and slugs of the pages this write created, so the next write can name them
                    ...(added(committed).length
                      ? { pages: added(committed) }
                      : {}),
                    ...(warnings.length
                      ? {
                          warningCount: warnings.length,
                          warning: warningText(warnings),
                        }
                      : {}),
                  },
                  ['sections'],
                ),
              )
            },
          }
        : undefined
      let ahead: Ahead | undefined
      // every problem in the JSX at once, before anything is saved or fetched
      if (!seen) {
        // a page write has said it already, at the element
        const lists = lostLists(b.plan.entries, doc).filter(
          p => !b.errors.some(e => e.message === p.message),
        )
        const found = [
          ...lists.map(p => locateJsx(b, p)),
          ...diagnose(b, doc, registry, allow, made => (ahead = made)),
        ]
        if (found.length) return rejected(found)
      }
      let sum: Obj
      let done: { doc?: SiteDocument; over: Problem[] } | undefined
      if (!b.ops.length && !seen && ordered)
        return ordered.response(
          h.doc,
          h.revision,
          await overLimits(h.doc, h.revision),
        )
      if (!b.ops.length && !seen)
        sum = { revision: h.revision, from: base, ops: 0, noop: true }
      else {
        const res = await tools.apply(
          { baseRevision: base, key, ops: b.ops },
          h.readStamp === undefined ? undefined : h,
          ordered,
          true,
          ahead,
        )
        const j = JSON.parse(res.content[0]!.text) as Obj
        if (res.isError) {
          const problems = (j.problems as Problem[]) ?? []
          // the head moved between this write's read and its commit: the reply carries the revision the site is at now
          const lost = problems.some(p => p.code === 'REVISION_CONFLICT')
          const now = lost ? await store.head(site) : h
          const revision = 'revision' in now ? now.revision : h.revision
          return refuseMany(
            problems.map(p => {
              if (
                p.code === 'REVISION_CONFLICT' &&
                p.path === 'baseRevision' &&
                revision !== base
              )
                return moved(revision)
              const located = locateJsx(b, p)
              return compact ? contrastHint(located, lookWritten()) : located
            }),
            { revision, baseRevision: revision },
          )
        }
        if (ordered) return res
        done = wrote.get(res)
        sum = {
          revision: j.revision,
          from: base,
          ops: b.ops.length,
          counts: j.counts,
          roots: j.roots,
          pages: j.pages,
          ...(j.notes ? { notes: j.notes } : {}),
        }
      }
      // the report of the page just written; the write is kept whatever it says
      const committed =
        done?.doc ??
        (await store.get(site, sum.revision as number)) ??
        ((await store.head(site)) as { doc?: SiteDocument }).doc
      const over =
        done?.over ??
        (await overLimits(committed, sum.revision as number, b.ops))
      const warnings = warned(committed, over)
      if (o.sections) {
        const first = committed?.pages[0]?.id
        const written = b.trees.flatMap(t =>
          typeof t === 'object' ? [t.page] : [],
        )
        const pages = written.length ? written : first ? [first] : []
        const mr = await tools.measure({
          ...(pages.length ? { pages } : {}),
          classes: [1, 2],
          states: false,
        })
        const m = JSON.parse(mr.content[0]!.text) as Obj
        // a finding a plug-in allows or a node accepts is not an issue to repair: the receipt counts it apart
        // and a page over a limit is said in `warning`
        const findings = ((m.findings ?? []) as Obj[]).filter(
          f =>
            !f.allowedBy &&
            f.accepted === undefined &&
            !(
              f.check === 'invalid' &&
              over!.some(
                p =>
                  p.path?.startsWith(`pages.${f.page as string}.`) &&
                  p.message.includes(f.message as string),
              )
            ),
        )
        // advice waits behind what is broken: three rows are all the receipt shows
        findings.sort((a, b) => +!!a.advice - +!!b.advice)
        const issues: Obj[] = []
        for (const f of findings) {
          if (issues.some(i => i.check === f.check)) continue
          issues.push({
            check: f.check,
            page: f.page,
            node: (f.nodes as string[])?.[0],
            at: (f.at as string[])?.[0],
            fix: String(f.fix ?? f.message).slice(0, 220),
            ...(f.advice ? { advice: true } : {}),
          })
          if (issues.length === 3) break
        }
        return reply({
          revision: sum.revision,
          ...(seen ? { replayed: true } : {}),
          ...(m.revision !== undefined && m.revision !== sum.revision
            ? { measuredRevision: m.revision }
            : {}),
          roots: sum.roots ?? [],
          issues,
          ...(m.allowed ? { allowed: m.allowed } : {}),
          ...(m.accepted ? { accepted: m.accepted } : {}),
          ...(findings.length > issues.length || m.cut
            ? { moreIssues: true }
            : {}),
          measurement:
            mr.isError ||
            (m.incomplete as unknown[])?.length ||
            (m.blocked as unknown[])?.length
              ? 'incomplete'
              : m.cut
                ? 'partial'
                : 'complete',
          ...(mr.isError
            ? { problem: (m.problems as Problem[])[0]?.message.slice(0, 220) }
            : {}),
          ...(warnings.length
            ? {
                warningCount: warnings.length,
                warning: warningText(warnings),
              }
            : {}),
        })
      }
      if (warnings.length) sum.warnings = warnings
      if (seen) sum.replayed = true
      const docAtRevision =
        committed ?? ((await store.head(site)) as { doc?: SiteDocument }).doc
      const first = docAtRevision?.pages[0]?.id
      const written = b.trees.flatMap(t =>
        typeof t === 'object' ? [t.page] : [],
      )
      const pages = written.length ? written : first ? [first] : []
      const mr = await tools.measure({
        ...(pages.length ? { pages } : {}),
        classes: [1, 2],
        states: false,
      })
      const m = JSON.parse(mr.content[0]!.text) as Obj
      const paths = docAtRevision
        ? pathIndex(docAtRevision)
        : new Map<string, string>()
      if (docAtRevision) sum.index = indexOf(docAtRevision)
      sum.hint =
        'Nothing needs a read: index lists what exists, findings name the node id and its path. Fix with write {target: id, jsx or json}; to find another part use find.'
      const body: Obj = mr.isError
        ? { ...sum, measure: 'failed', problems: m.problems, complete: false }
        : {
            ...sum,
            measured: m.measured,
            // a write answers quickly: only `measure` looks at the other states
            skipped: [...(m.skipped as string[]), 'states'],
            complete:
              (m.incomplete as unknown[]).length === 0 &&
              (m.blocked as unknown[]).length === 0,
            findings: (m.findings as Obj[]).map(f => {
              const jsx = ((f.nodes as string[]) ?? []).flatMap(id =>
                paths.has(id) ? [`${id} = ${paths.get(id)}`] : [],
              )
              return jsx.length ? { ...f, jsx } : f
            }),
            ...(m.allowed ? { allowed: m.allowed } : {}),
            ...(m.accepted ? { accepted: m.accepted } : {}),
            incomplete: m.incomplete,
            blocked: m.blocked,
            ...(m.cursor ? { cursor: m.cursor } : {}),
          }
      const out = fit(body, [
        'findings',
        'warnings',
        'incomplete',
        'blocked',
        'index',
        'roots',
        'pages',
      ])
      if (out.cut && !m.cut) {
        delete out.cursor
        out.hint = 'More findings: call measure.'
      }
      return reply(out)
    },

    async find(a) {
      for (const k of ['text', 'kind', 'id', 'selector', 'tree'])
        if (a[k] !== undefined && typeof a[k] !== 'string')
          return fail([bad(`${k} must be a text.`, k)])
      if (a.full !== undefined && typeof a.full !== 'boolean')
        return fail([bad('full must be true or false.', 'full')])
      if (a.limit !== undefined && !Number.isInteger(a.limit))
        return fail([bad('limit must be a whole number.', 'limit')])
      if (
        a.offset !== undefined &&
        !(Number.isInteger(a.offset) && (a.offset as number) >= 0)
      )
        return fail([
          bad('offset must be a whole number, 0 or more.', 'offset'),
        ])
      const h = await readHead()
      if ('content' in h) return h
      const bare = ['text', 'kind', 'id', 'selector'].every(
        k => a[k] === undefined,
      )
      if (bare && !a.full) {
        const outline = indexOf(h.doc).filter(
          t => a.tree === undefined || a.tree === t.tree,
        )
        return reply(
          fit(
            {
              revision: h.revision,
              outline,
              hint: 'Use a section id, or full:true to list node ids.',
            },
            ['outline'],
          ),
        )
      }
      const r = findNodes(h.doc, registry, a as never)
      if ('error' in r) return fail([bad(r.error, 'selector')])
      const trees = ['header', 'footer', ...h.doc.pages.map(p => p.id)]
      const offset = (a.offset as number | undefined) ?? 0
      const MORE = ' More matches: find again with offset: '
      const LARGE =
        ' A match with cut: true is too large to show whole: find {selector: "#<id> > *"} lists its children.'
      const hint = r.total
        ? compact
          ? 'Use the returned id in an update, move or remove operation.'
          : 'write {target: <id>, jsx: <the one element that replaces it>, baseRevision: revision}. A match is a node of the tree named; its path is Name[index] > ... below the tree root.'
        : `Nothing matches. Trees: ${trees.join(', ')}.`
      // sized with the longest hint it may end with, so the hint that is sent always fits
      const page = (matches: unknown[], large = '') =>
        fit(
          {
            revision: h.revision,
            total: r.total,
            matches,
            hint: `${hint}${large}${MORE}${r.total}.`,
          },
          ['matches'],
        )
      let large = ''
      let body = page(
        r.hits.map(x => ({
          ...(compact ? compactHit(h.doc, x, !!a.full && !bare) : x),
          ...inLanguages(h.doc, x),
        })),
      )
      // one subtree larger than a reply: the match without it, not an empty list
      if (r.hits[0] && !(body.matches as unknown[]).length) {
        large = LARGE
        body = page(
          [{ ...compactHit(h.doc, r.hits[0], false), cut: true }],
          large,
        )
      }
      const next = offset + (body.matches as unknown[]).length
      const more = next < r.total
      return reply({
        ...body,
        hint: `${hint}${large}${more ? `${MORE}${next}.` : ''}`,
        cut: more || large !== '',
      })
    },

    async restore(a) {
      let head: Head | undefined
      const r = await restore(
        {
          ...store,
          head: async s => {
            const h = await store.head(s)
            if ('doc' in h) head = h
            return h
          },
        },
        registry,
        {
          site,
          to: a.to as number,
          baseRevision: a.baseRevision as number,
          key: a.key as string,
        },
        allow,
      )
      if (r.ok) return written(r, a.baseRevision, undefined, head)
      const [p] = r.problems
      const why =
        p?.code === 'UNSUPPORTED_CAPABILITY' && p.path === 'to'
          ? await o.whyNotRead?.(a.to as number)
          : undefined
      return fail(why ? [{ ...p!, message: why }] : r.problems)
    },

    async diff(a) {
      const c = badCursor(a)
      if (c) return c
      if (
        !Number.isInteger(a.from) ||
        (a.to !== undefined && !Number.isInteger(a.to))
      )
        return fail([
          bad(
            'from and to must be revision numbers.',
            Number.isInteger(a.from) ? 'to' : 'from',
          ),
        ])
      const h = await headOf()
      if ('content' in h) return h
      const to = a.to === undefined ? h.revision : a.to
      const doc = async (n: unknown) => {
        const d = Number.isInteger(n)
          ? await store.get(site, n as number)
          : undefined
        return d && o.redact ? o.redact(d) : d
      }
      const [from, now] = [await doc(a.from), await doc(to)]
      if (!from || !now)
        return fail([
          (await store.damaged?.(site, (from ? to : a.from) as number)) ?? {
            code: 'UNSUPPORTED_CAPABILITY',
            message:
              (await o.whyNotRead?.((from ? to : a.from) as number)) ??
              `The store does not hold revision ${from ? to : a.from} of "${site}".`,
            path: from ? 'to' : 'from',
          },
        ])
      return pass(
        diffSites(
          from,
          now,
          typeof a.cursor === 'string' ? { cursor: a.cursor } : {},
        ),
      )
    },

    async measure(a) {
      const until = performance.now() + STATES_MS
      const c = badCursor(a)
      if (c) return c
      const lists = badLists(a)
      if (lists) return fail([lists])
      if (a.since !== undefined && !Number.isInteger(a.since))
        return fail([bad('since must be a revision number.', 'since')])
      const h = await headOf()
      if ('content' in h) return h
      const tag = JSON.stringify([
        a.pages,
        a.widths,
        a.classes,
        a.states !== false,
        a.since,
      ])
      const key = `${h.revision}|${tag}`
      if (a.cursor !== undefined && last?.key !== key)
        return fail([
          bad(
            'That report is no longer held; run measure again without a cursor.',
            'cursor',
          ),
        ])
      if (a.cursor === undefined) {
        const signal = calls.getStore()?.signal
        const s = await snapshotOf(h)
        if (s && 'content' in s) return s
        const held = s ? s.held : o.held ? await o.held() : undefined
        // as `culm build` refuses it: the findings would not say the font cannot load
        const unheld =
          held && unheldFonts({ doc: h.doc, files: [] }, held.fonts)
        if (unheld?.length) return fail(unheld)
        const limits = s ? s.limits : await limitsOf(h.revision)
        const favicon = s ? s.favicon : o.favicon
        const trackers = s ? s.trackers : o.trackers
        const input = {
          registry,
          data: s ? s.data : o.data,
          ...(a.pages ? { pages: a.pages as string[] } : {}),
          ...(a.widths ? { widths: a.widths as number[] } : {}),
          ...(a.classes ? { classes: a.classes as (1 | 2 | 3)[] } : {}),
          states: a.states !== false,
          until,
          signal,
          ...(o.browser ? { browser: o.browser } : {}),
          ...(o.executable ? { executable: o.executable } : {}),
          // the fonts just read, so the identity is of the fonts measured even when a fetch writes meanwhile
          ...(s
            ? { files: await buildFiles(s.project, s.doc, s.data, s.hashes) }
            : o.files
              ? { files: await o.files(h.doc, held) }
              : {}),
          ...(held ? held : {}),
          ...(limits ? { limits } : {}),
          ...(favicon ? { favicon } : {}),
          ...(trackers ? { trackers } : {}),
          ...(o.assets ? { assets: o.assets } : {}),
        }
        const m =
          a.since === undefined
            ? {
                ok: true as const,
                report: await runMeasure({
                  ...input,
                  doc: h.doc,
                  revision: h.revision,
                }),
                comparison: undefined,
              }
            : await measureSince({
                ...input,
                store,
                site,
                since: a.since as number,
                // the head read above, before the held fonts: a write committed since adds fonts this one does not name
                head: h,
              })
        // a cut-short report is not held for a cursor
        signal?.throwIfAborted()
        if (!m.ok) return fail(m.problems)
        // folder sites: each finding names its file and line
        const at = (f: Finding): Finding => {
          const placed = locate
            ? locateFinding(f, locate, id => o.pageFile?.(id))
            : f
          return o.scrubFinding ? o.scrubFinding(placed) : placed
        }
        const r = { ...m.report, findings: m.report.findings.map(at) }
        const c = m.comparison && {
          was: m.comparison.was.map(w => ({ ...w, finding: at(w.finding) })),
          added: m.comparison.added.map(at),
        }
        const x = measureReply(
          r,
          c,
          'notCompared' in m ? m.notCompared : undefined,
        ) as Obj & {
          findings: Obj[]
          allowed?: number
          accepted?: number
          fixed?: Obj[]
          notCompared?: 'limits'
          incomplete: Obj[]
          blocked: unknown[]
        }
        // what `culm check` says beside its findings
        const left = s ? checkNotices(s.project.loaded) : []
        last = {
          key,
          meta: {
            revision: x.revision,
            // the build this measure was of: what `build` names when it builds the same folder
            ...(r.build ? { build: r.build } : {}),
            measured: x.measured,
            ...(x.states ? { states: x.states } : {}),
            skipped: x.skipped,
            ...(x.unchecked !== undefined ? { unchecked: x.unchecked } : {}),
            ...(x.allowed ? { allowed: x.allowed } : {}),
            ...(x.accepted ? { accepted: x.accepted } : {}),
            ...(x.notCompared ? { notCompared: x.notCompared } : {}),
            ...(x.surface ? { surface: x.surface } : {}),
            ...(left.length ? { warning: warningText(left) } : {}),
          },
          rows: [
            ...x.findings.map(finding => ({ finding })),
            ...x.incomplete.map(incomplete => ({ incomplete })),
            ...x.blocked.map(blocked => ({ blocked })),
            ...(x.fixed ?? []).map(fixed => ({ fixed })),
          ],
        }
      }
      const { rows, meta } = last!
      const pick = (rs: Obj[], k: string) =>
        rs.flatMap(r => (k in r ? [r[k]] : []))
      const p = pageOf(rows, h.revision, a.cursor, tag, (rs, cut) => ({
        ...meta,
        findings: pick(rs, 'finding'),
        incomplete: pick(rs, 'incomplete'),
        blocked: pick(rs, 'blocked'),
        ...(a.since !== undefined ? { fixed: pick(rs, 'fixed') } : {}),
        cut,
      }))
      return 'code' in p ? fail([p as Problem]) : reply(p)
    },

    async build() {
      if (!o.build)
        return fail([
          {
            code: 'UNSUPPORTED_CAPABILITY',
            message:
              'This site has no output folder, so it cannot be built here.',
          },
        ])
      // a folder whose head cannot be read is built as before: the build says why; a session that must start again (its trackers or GPU grant changed by hand) is not
      const h = await store.head(site).catch(() => undefined)
      if (mustRestart(h)) return fail(h.problems)
      const s = h && 'doc' in h ? await snapshotOf(h) : undefined
      if (s && 'content' in s) return s
      const r = await o.build(s)
      if (!r.ok) return fail(r.problems)
      const { pages, scripts, styles, build } = r.manifest
      return reply(
        fit(
          {
            ok: true,
            ...(build ? { build } : {}),
            counts: {
              pages: pages.length,
              scripts: scripts.length,
              styles: styles.length,
            },
            pages,
            scripts,
            styles,
          },
          ['pages', 'scripts', 'styles'],
        ),
      )
    },

    async add_package(a) {
      if (!o.addPackage)
        return fail([
          {
            code: 'POLICY_VIOLATION',
            rule: 'package',
            message:
              'This server does not add packages; a person runs `culm add` on the project.',
          },
        ])
      if (typeof a.spec !== 'string')
        return fail([bad('spec must be text.', 'spec')])
      // a spec that is refused quotes only what the agent sent: Culm's own sentence, not the author's note
      const wrong = checkSpec(a.spec, { fromAgent: true })
      if (wrong) return fail([wrong])
      const r = await o.addPackage(a.spec)
      if (!r.ok) return fail(forAgent(r.problems))
      // facts and a short, labelled note; there is no approve tool and no trust tool: a person runs the command
      return reply({
        status: r.status,
        facts: agentFacts(r.facts),
        // an approved package needs no person to approve it
        ...(r.status === 'approved' ? {} : { command: r.command }),
        ...(r.note ? { note: r.note } : {}),
      })
    },

    async render(a) {
      if (a.out !== undefined && typeof a.out !== 'string')
        return fail([bad('out must be a file path.', 'out')])
      for (const k of ['page', 'id', 'format'])
        if (a[k] !== undefined && typeof a[k] !== 'string')
          return fail([bad(`${k} must be a text.`, k)])
      for (const k of ['width', 'height', 'scale'])
        if (a[k] !== undefined && typeof a[k] !== 'number')
          return fail([bad(`${k} must be a number.`, k)])
      for (const k of ['transparent', 'dark'])
        if (a[k] !== undefined && typeof a[k] !== 'boolean')
          return fail([bad(`${k} must be true or false.`, k)])
      if (a.look !== undefined && !isObj(a.look))
        return fail([bad('look must be an object.', 'look')])
      if (a.fonts !== undefined && !Array.isArray(a.fonts))
        return fail([bad('fonts must be a list.', 'fonts')])
      if (!o.cwd && a.out !== undefined)
        return fail([
          {
            code: 'UNSUPPORTED_CAPABILITY',
            message:
              'This server has no project folder to write image files into. Omit out with format:"svg" or run from a folder site.',
          },
        ])
      const h =
        a.node === undefined || a.page !== undefined || a.id !== undefined
          ? await headOf()
          : await store.head(site).catch(() => undefined)
      if (mustRestart(h)) return fail(h.problems)
      if (h && 'content' in h) return h
      const doc = h && 'doc' in h ? h.doc : undefined
      const s = h && 'doc' in h ? await snapshotOf(h) : undefined
      if (s && 'content' in s) return s
      const held = s ? s.held : o.held ? await o.held() : undefined
      const limits = s
        ? s.limits
        : h && 'doc' in h
          ? await limitsOf(h.revision)
          : o.limits
      const favicon = s ? s.favicon : o.favicon
      const trackers = s ? s.trackers : o.trackers
      const res = await renderImage(
        {
          ...(a.out !== undefined ? { out: a.out as string } : {}),
          ...(a.node !== undefined ? { node: a.node } : {}),
          ...(a.page !== undefined ? { page: a.page as string } : {}),
          ...(a.id !== undefined ? { id: a.id as string } : {}),
          ...(a.size !== undefined ? { size: a.size as string } : {}),
          ...(a.width !== undefined ? { width: a.width as number } : {}),
          ...(a.height !== undefined ? { height: a.height as number } : {}),
          ...(a.scale !== undefined ? { scale: a.scale as number } : {}),
          ...(a.format !== undefined
            ? { format: a.format as 'png' | 'webp' | 'svg' }
            : {}),
          ...(a.transparent !== undefined
            ? { transparent: a.transparent as boolean }
            : {}),
          ...(a.dark !== undefined ? { dark: a.dark as boolean } : {}),
          ...(isObj(a.look) ? { look: a.look as Partial<Look> } : {}),
          ...(Array.isArray(a.fonts) ? { fonts: a.fonts } : {}),
        },
        {
          cwd: o.cwd,
          containInDir: true,
          lenient: compact,
          doc,
          registry,
          data: s ? s.data : o.data,
          ...(held ? { fonts: held.fonts, icons: held.icons } : {}),
          ...(limits ? { limits } : {}),
          ...(favicon ? { favicon } : {}),
          ...(trackers ? { trackers } : {}),
          ...(o.assets ? { assets: o.assets } : {}),
          ...(o.browser ? { browser: o.browser } : {}),
          ...(o.executable ? { executable: o.executable } : {}),
          signal: calls.getStore()?.signal,
          images: o.images,
          imageProvider: o.imageProvider,
        },
      )
      if (!res.ok) return fail(res.problems)
      return reply(
        fit(
          {
            ok: true,
            ...(res.out ? { out: res.out } : {}),
            format: res.format,
            width: res.width,
            height: res.height,
            scale: res.scale,
            ...(res.layout ? { layout: res.layout } : {}),
            bytes: res.bytes,
            sha256: res.sha256,
            ...(res.svg && !res.out ? { svg: res.svg } : {}),
            ...(res.note ? { note: res.note } : {}),
            findings: res.findings.map(f => {
              const g = o.scrubFinding ? o.scrubFinding(f) : f
              return {
                check: g.check,
                nodes: g.nodes,
                message: said(g),
                ...(g.fix ? { fix: g.fix } : {}),
                ...(g.allowedBy ? { allowedBy: g.allowedBy } : {}),
                ...(g.advice ? { advice: g.advice } : {}),
                ...(g.accepted !== undefined
                  ? { accepted: short(g.accepted, 200) }
                  : {}),
              }
            }),
            // counted apart, and only when there are some, as `measure` does
            ...(res.findings.some(f => f.allowedBy)
              ? { allowed: res.findings.filter(f => f.allowedBy).length }
              : {}),
            ...(res.findings.some(f => !f.allowedBy && f.accepted !== undefined)
              ? {
                  accepted: res.findings.filter(
                    f => !f.allowedBy && f.accepted !== undefined,
                  ).length,
                }
              : {}),
          },
          ['findings'],
        ),
      )
    },
  }

  /** The most pages a write measures by itself; the rest are listed as skipped. */
  const MEASURED_PAGES = 8
  /** What a write changed between two documents: the pages to measure for it, the nodes it created and the ones it changed (header, footer and page trees). */
  const changesOf = (
    before: SiteDocument,
    after: SiteDocument,
    ops: unknown,
  ) => {
    const site: string[] = []
    const dirty = new Set<string>()
    const created: NodeRef[] = []
    const changed: NodeRef[] = []
    let cursor: string | undefined
    // a long batch spans several pages of the diff
    for (let i = 0; i < 20; i++) {
      const d = diffSites(before, after, cursor ? { cursor } : {})
      if (!d.ok) break
      site.push(...d.site)
      for (const t of d.trees) {
        if (typeof t.tree === 'object' && 'component' in t.tree) continue
        dirty.add(treeKey(t.tree))
        for (const id of t.added) created.push({ tree: t.tree, id })
        for (const id of [...t.moved, ...t.changed.map(c => c.id)])
          if (!t.added.includes(id)) changed.push({ tree: t.tree, id })
      }
      if (!d.cursor) break
      cursor = d.cursor
    }
    const own = new Set(site.flatMap(k => /^pages\.([^.]+)/.exec(k)?.[1] ?? []))
    const has = (...names: string[]) =>
      Array.isArray(ops) &&
      ops.some(op => isObj(op) && names.includes(String(op.op)))
    // The pages whose own content changed; every page when the batch reaches them all (the menu, the look, values, sources, effects); and when no page tree changed, which is what a header or footer edit does, every page too, because header-edge and heading-order read the page.
    const written = after.pages
      .map(p => p.id)
      .filter(id => dirty.has(id) || own.has(id))
    const every = has(
      'theme',
      'site',
      'setValues',
      'setLiveSources',
      'addCustomEffect',
      'addPage',
      'setPage',
      'removePage',
    )
    const on = after.pages.filter(p => p.on).map(p => p.id)
    const pages = every ? [...new Set([...written, ...on])] : written
    return { pages: pages.length ? pages : on, created, changed }
  }

  /** The reply of a committed compact write with what it asked for: `measure` (the measure tool's reply since the revision before, for the pages written) and `read` (find's match for each created and changed node). It always fits the read cap: `read` shrinks first, then the measurement's lists, then the section ids, and `cut` says so. */
  const withExtras = async (
    res: Result,
    a: Obj,
    m: unknown,
    r: unknown,
  ): Promise<Result> => {
    const body = JSON.parse(res.content[0]!.text) as Obj
    const revision = body.revision
    if (!Number.isInteger(revision)) return res
    const base = a.baseRevision as number
    // the write is committed: a store that cannot say what it changed costs the extras, not the receipt
    const before = await store.get(site, base).catch(() => undefined)
    const after =
      (await store.get(site, revision as number).catch(() => undefined)) ??
      ((await store.head(site)) as { doc?: SiteDocument }).doc
    const found = before && after ? changesOf(before, after, a.ops) : undefined
    const gone = found ? undefined : `The store does not hold revision ${base}.`
    const ask = isObj(m) ? m : {}
    let measure: Obj | undefined
    if (m) {
      const named = (ask.pages as string[] | undefined)?.length
        ? (ask.pages as string[])
        : undefined
      const every = named ?? found?.pages ?? []
      const pages = named ? every : every.slice(0, MEASURED_PAGES)
      const left = named ? [] : every.slice(MEASURED_PAGES)
      const fails = (
        message: string,
        problem: Problem = {
          code: 'MEASUREMENT_INCOMPLETE',
          message,
        },
      ) => ({
        error: message.slice(0, 220),
        incomplete: pages.map(page => ({ page, problem })),
      })
      if (gone) measure = fails(gone)
      else
        try {
          const mr = await tools.measure!({
            pages,
            ...(ask.widths ? { widths: ask.widths } : {}),
            ...(ask.classes ? { classes: ask.classes } : {}),
            states: ask.states === true,
            since: base,
          })
          const j = JSON.parse(mr.content[0]!.text) as Obj
          delete j.cursor
          if (mr.isError) {
            const p = (j.problems as Problem[])[0]!
            measure = fails(p.message, p)
          } else {
            // a page this write added has nothing to be fixed in: measure {since} reports the page missing before
            if (Array.isArray(j.fixed))
              j.fixed = j.fixed.filter((f: { page: string }) =>
                before!.pages.some(p => p.id === f.page),
              )
            if (ask.states !== true)
              j.skipped = [...((j.skipped as string[]) ?? []), 'states']
            if (left.length) {
              j.skipped = [
                ...((j.skipped as string[]) ?? []),
                ...left.map(p => `page:${p}`),
              ]
              j.partial = true
            }
            const inc = j.incomplete as { problem: Problem }[] | undefined
            // a measurement of nothing is never a clean report
            measure =
              // class 1 alone needs no browser and measures nothing
              j.measured === 0 &&
              !(ask.classes as number[])?.every(c => c === 1)
                ? {
                    error: (
                      inc?.[0]?.problem.message ?? 'No page was measured.'
                    ).slice(0, 220),
                    ...j,
                  }
                : j
          }
        } catch (e) {
          measure = fails(why(e))
        }
    }
    let nodes: Obj[] | undefined
    let more = false
    if (r && !gone) {
      const view = after && o.redact ? o.redact(after) : after
      const roots = view && found ? createdRoots(view, found.created) : []
      const want = [
        ...roots.map(k => ({
          tree: k.slice(0, k.indexOf(':')),
          id: k.slice(k.indexOf(':') + 1),
          full: true,
        })),
        ...(found?.changed ?? []).map(c => ({
          tree: treeKey(c.tree),
          id: c.id,
          full: false,
        })),
      ]
      more = want.length > LISTED
      nodes = []
      for (const w of want.slice(0, LISTED)) {
        const hit =
          view && findNodes(view, registry, { id: w.id, tree: w.tree })
        const h = hit && 'hits' in hit ? hit.hits[0] : undefined
        if (!h) continue
        nodes.push(compactHit(view!, h, w.full))
      }
    }
    // The reply as it will be sent is what is sized: the lists that can be cut are `read`, the measurement's lists and the section ids.
    const lists = ['findings', 'fixed', 'incomplete', 'blocked', 'skipped']
    const full: Record<string, unknown[]> = {}
    if (nodes) full.read = nodes
    if (Array.isArray(body.sections)) full.sections = body.sections
    for (const k of lists)
      if (Array.isArray(measure?.[k])) full[`m_${k}`] = measure![k] as unknown[]
    const kept = { ...full }
    const trimmed = (k: string) => kept[k]!.length < full[k]!.length
    const shape = (): Obj => {
      const lifted: Obj = {}
      for (const k of lists) if (`m_${k}` in kept) lifted[k] = kept[`m_${k}`]
      const measureCut = lists.some(k => `m_${k}` in kept && trimmed(`m_${k}`))
      return {
        ...body,
        ...(kept.sections ? { sections: kept.sections } : {}),
        cut: !!(
          body.cut ||
          more ||
          measure?.cut ||
          measure?.partial ||
          nodes?.some(n => n.cut) ||
          Object.keys(kept).some(trimmed)
        ),
        ...(measure
          ? {
              measure: {
                ...measure,
                ...lifted,
                ...(measureCut ? { cut: true } : {}),
              },
            }
          : {}),
        ...(kept.read ? { read: kept.read } : {}),
        ...(r && gone ? { read: { error: gone } } : {}),
      }
    }
    // What does not fit whole is listed: the largest block first, each as its ids, then with fewer rows.
    const over = () => json(shape()).length > READ_CAP
    while (nodes && over()) {
      const size = (n: Obj) => ('node' in n ? json(n).length : 0)
      const at = nodes.reduce<number>(
        (big, n, i) => (size(n) > size(nodes[big]!) ? i : big),
        0,
      )
      if (!nodes[at] || !size(nodes[at])) break
      const { node, ...hit } = nodes[at]
      const list: unknown[] = []
      walk(node as Node, n => {
        const words = textOf(n).trim()
        list.push([n.id, n.kind, ...(words ? [clip(words, 24)] : [])])
      })
      nodes[at] = {
        ...hit,
        cut: true,
        nodes: list,
        more: `find {id: "${hit.id as string}", full: true}`,
      }
    }
    while (over()) {
      const n = (nodes ?? [])
        .filter(x => (x.nodes as unknown[] | undefined)?.length)
        .sort((x, y) => json(y.nodes).length - json(x.nodes).length)[0]
      if (!n) break
      const list = n.nodes as unknown[]
      const keep = Math.floor(list.length * 0.8)
      n.left = ((n.left as number | undefined) ?? 0) + list.length - keep
      n.nodes = list.slice(0, keep)
    }
    for (;;) {
      if (json(shape()).length <= READ_CAP) break
      const left = Object.keys(kept).filter(k => kept[k]!.length)
      const k = left.includes('read')
        ? 'read'
        : (left
            .filter(x => x !== 'sections')
            .sort((x, y) => kept[y]!.length - kept[x]!.length)[0] ?? left[0])
      if (!k) break
      kept[k] = kept[k]!.slice(0, Math.floor(kept[k]!.length * 0.8))
    }
    const text = json(shape())
    // never an error for a write that is committed
    return text.length <= READ_CAP
      ? { content: [{ type: 'text', text }] }
      : reply({
          revision,
          cut: true,
          ...(measure
            ? {
                measure: {
                  error:
                    'The reply could not hold the measurement; call measure.',
                  incomplete: [],
                },
              }
            : {}),
        })
  }

  /** Refuses unknown extra arguments on a compact `write` (for both normal ops and the ones that write a project file). */
  const badCompactExtra = (a: Obj): Result | undefined => {
    const extra = Object.keys(a).filter(
      k => !['baseRevision', 'page', 'key', 'ops'].includes(k),
    )
    if (!extra.length) return undefined
    return fail([
      bad(
        `write does not take ${extra
          .slice(0, 5)
          .map(k => `"${k.slice(0, 40)}"`)
          .join(
            ', ',
          )}. It takes baseRevision, ops, page, key, measure and read.`,
        extra[0]!.slice(0, 40),
      ),
    ])
  }

  /** What an op that writes a project file asks for, or why it is refused. */
  const projectOp = (op: Obj): { value: unknown } | { problem: Problem } => {
    const no = (message: string) => ({ problem: bad(message, 'ops') })
    const only = (...keys: string[]) =>
      Object.keys(op).every(k => k === 'op' || keys.includes(k))
    if (op.op === 'limits') {
      if (!only('css') || op.css === false)
        return {
          problem: {
            code: 'POLICY_VIOLATION',
            rule: 'limits',
            message:
              "Removing the CSS ceiling, and the depth and app-script ceilings, are a person's change to culm.json.",
            path: 'ops',
          } as Problem,
        }
      const css = op.css
      if (typeof css !== 'number' || !Number.isInteger(css) || css < 1)
        return no('limits.css must be a whole number of 1 or more.')
      return { value: { css } }
    }
    if (op.op === 'favicon')
      return only('file') && (op.file === null || typeof op.file === 'string')
        ? { value: op.file }
        : no(
            'favicon takes file: a picture under assets/, or null to have none.',
          )
    if (
      !only('path', 'text', 'replaces') ||
      typeof op.path !== 'string' ||
      (op.text !== null && typeof op.text !== 'string') ||
      (op.replaces !== undefined && typeof op.replaces !== 'string')
    )
      return no(
        'file takes path, text (null deletes the file) and replaces, the sha256 of the file it writes over.',
      )
    if (typeof op.text === 'string' && op.text.length > FILE_CHARS)
      return no(
        `file takes at most ${FILE_CHARS} characters of text; this has ${op.text.length}. Put a larger file in the folder by hand.`,
      )
    return {
      value: { path: op.path, text: op.text, replaces: op.replaces },
    }
  }

  /** The ops `limits`, `favicon` and `file`: each writes a file of the project, so it is the only op of its write. */
  const writeProject = async (a: Obj): Promise<Result> => {
    const badRev = badBase(a)
    if (badRev) return badRev
    if (
      a.key !== undefined &&
      (typeof a.key !== 'string' || a.key.length < 1 || a.key.length > 200)
    )
      return fail([bad('key must be a text of 1 to 200 characters.', 'key')])
    if (a.page !== undefined && typeof a.page !== 'string')
      return fail([bad('page must be a text.', 'page')])
    const ops = a.ops as unknown[]
    const op = ops.find(isProjectOp)!
    const name = op.op as 'limits' | 'favicon' | 'file'
    const other = Object.keys(a).find(
      k => !['baseRevision', 'page', 'key', 'ops'].includes(k),
    )
    if (ops.length !== 1 || other)
      return fail([
        bad(
          `${name} is written alone: it changes ${name === 'file' ? 'a file of the folder' : 'culm.json'}, not the site.`,
          other ?? 'ops',
        ),
      ])
    const asked = projectOp(op)
    if ('problem' in asked) return fail([asked.problem])
    if (!projectOps.includes(name))
      return fail([
        {
          code: 'UNSUPPORTED_CAPABILITY',
          message: `This server cannot change ${name === 'file' ? 'the files of the site' : 'culm.json'}.`,
          path: 'ops',
        },
      ])
    const h = await headOf()
    if ('content' in h) return h
    const key = name !== 'file' && typeof a.key === 'string' ? a.key : undefined
    const identity =
      key !== undefined
        ? createHash('sha256')
            .update(canonicalJson({ ...a, key: undefined }))
            .digest('hex')
        : undefined
    if (key !== undefined && identity !== undefined && name !== 'file') {
      const seen = await store.replay(site, key)
      if (seen)
        return seen.receipt
          ? replayReceipt(seen.receipt, identity, name)
          : fail([
              {
                code: 'KEY_CONFLICT',
                message:
                  'This key was used for other content; use another key.',
                path: 'key',
              },
            ])
    }
    if (h.revision !== a.baseRevision)
      return fail([
        {
          code: 'REVISION_CONFLICT',
          message: `The site is at revision ${h.revision}. Nothing was written; read it again (describe or find), then send the write from revision ${h.revision}.`,
          path: 'baseRevision',
          revision: h.revision,
        } as Problem,
      ])
    if (name === 'file') {
      const w = await o.writeFile!(
        asked.value as Parameters<NonNullable<typeof o.writeFile>>[0],
      )
      if (!w.ok) return fail(w.problems)
      // the file this session wrote is one it has read; a save of a person's it has not read stays unread
      if (lastRead?.stamp !== undefined && lastRead.stamp === w.stamps.before)
        lastRead = { ...lastRead, stamp: w.stamps.after }
      last = undefined
      const ticks = w.data
        ? lostTicks(
            { doc: h.doc, data: w.data.before },
            { doc: h.doc, data: w.data.after },
            registry,
          )
        : []
      const lost = [...ticks, ...w.said]
      return reply({
        revision: h.revision,
        file: w.file,
        ...(lost.length ? { warning: warningText(lost) } : {}),
        ...(w.replaced ? { replaced: w.replaced } : {}),
      })
    }
    const said = { [name]: asked.value }
    const saw = sawOf(h.revision)
    const idempotency =
      key !== undefined && identity !== undefined
        ? {
            key,
            request: canonicalJson({ baseRevision: a.baseRevision, ...said }),
            identity,
          }
        : undefined
    const at = saw === undefined ? h : { ...h, saw }
    const blind = blindAt(h.revision) ? true : undefined
    if (name === 'favicon') {
      const file = asked.value as string | null
      const done = await o.setFavicon!(file, at, blind, idempotency)
      if (!done.ok) return fail(done.problems)
      if (!o.snapshot) o.favicon = file?.slice('assets/'.length)
      return reply({ revision: done.revision, ...said })
    }
    const limits = asked.value as { css: number }
    const done = await o.setLimits!(limits, at, blind, idempotency)
    if (!done.ok) return fail(done.problems)
    // culm.json holds the ceiling now: the next snapshot reads it from there; a host with no snapshot has only these options to say it
    if (!o.snapshot) o.limits = { ...o.limits, ...limits }
    const over = await overLimits(h.doc, done.revision)
    return reply({
      revision: done.revision,
      ...said,
      ...(over.length ? { warning: warningText(over) } : {}),
    })
  }
  const isProjectOp = (op: unknown): op is Obj =>
    isObj(op) && ['limits', 'favicon', 'file'].includes(String(op.op))
  const writesProject = (ops: unknown) =>
    Array.isArray(ops) && ops.some(isProjectOp)

  // The compact write also takes `measure` and `read`; they are not part of what a write is (its key and replay), so they are taken off first.
  const writeOps = tools.write!
  tools.write = async a => {
    if (!compact) return writesProject(a.ops) ? writeProject(a) : writeOps(a)
    const { measure: m, read: r, ...rest } = a
    const refused =
      (m !== undefined &&
        typeof m !== 'boolean' &&
        (!isObj(m) ||
        Object.keys(m).some(
          k => !['pages', 'widths', 'classes', 'states'].includes(k),
        )
          ? bad(
              'measure must be true or {pages, widths, classes, states}.',
              'measure',
            )
          : badLists(m, 'measure'))) ||
      (r !== undefined && typeof r !== 'boolean'
        ? bad('read must be true or false.', 'read')
        : undefined)
    if (refused) return fail([refused])
    const badExtra = badCompactExtra(rest)
    if (badExtra) return badExtra
    const project = writesProject(rest.ops)
    if (!project && usesLive(rest.ops) && !(await withLive())) {
      // a person may have declared a backend since the session started
      const now = await store.head(site).catch(() => undefined)
      if (now && 'doc' in now && hasLive(now)) started = Promise.resolve(true)
      else
        return fail([
          bad(
            'This site declares no backends, values or live sources, so values, live sources and live are not offered. A person declares a backend in site.json; then write again.',
            'ops',
          ),
        ])
    }
    // a project write changes no node, so a measure it asks for reaches every page
    const res = await (project ? writeProject(rest) : writeOps(rest))
    return res.isError || !(m || r) ? res : withExtras(res, rest, m, r)
  }

  server.setRequestHandler(
    CallToolRequestSchema,
    async (req, { signal }): Promise<Result> => {
      const { name, arguments: args } = req.params
      const run = Object.hasOwn(tools, name) ? tools[name] : undefined
      if (!run || (profile && !profile.includes(name)))
        return fail([
          bad(
            run && name !== 'add_package'
              ? `The tool "${name}" is not in this profile; ${sectionTools.includes(name) ? 'culm mcp without --sections' : 'culm mcp --full'} serves it.`
              : `There is no tool "${name}".`,
          ),
        ])
      try {
        // a reading tool counts as a read once its reply is not a refusal, and not over a read of a newer head that finished meanwhile. Two reads of one revision keep the first finisher's stamp; a stale stamp only makes a later write ask for a read
        const call: {
          signal: AbortSignal
          before: typeof lastRead
          head?: Head
        } = { signal, before: lastRead }
        const r = await calls.run(call, () => run(isObj(args) ? args : {}))
        if (
          !r.isError &&
          call.head &&
          (lastRead === call.before ||
            (lastRead !== undefined && lastRead.n < call.head.revision))
        )
          lastRead = readOf(call.head)
        return r
      } catch (e) {
        // a store that throws, a browser that dies: a refusal, never a protocol error
        return fail([bad(`The tool "${name}" failed: ${why(e)}`)])
      }
    },
  )
  return server
}
