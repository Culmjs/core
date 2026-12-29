// Optional ordered inserts and field edits. Project onto a detached document
// for later ids; the caller commits the entire operation list exactly once.
import {
  find,
  LAYER_NAMES,
  type Registry,
  type SiteDocument,
  type Problem,
  type TreeRef,
} from '@culmjs/core'
import { OP_NAMES, projectOps } from '@culmjs/core/internal/projection'
import { isObj } from '../shared.ts'
import type { BlockDef } from '@culmjs/core'
import { safeData, start, type Source } from './formats.ts'
import { JsxError, MAX_JSX_CHARS } from './parse.ts'
import { linkValue, normalise, splitLost, type FontNeed } from './normalise.ts'
import { canon, inJson, NO_ACCEPT, WHOLE_LISTS, type Want } from './tree.ts'
import {
  buildWrite,
  italicFonts,
  locate,
  previewOps,
  type Built,
} from './write.ts'

type Obj = Record<string, unknown>
type Input = Parameters<typeof buildWrite>[2] & {
  insert?: unknown
  patch?: unknown
  ops?: unknown
}
type Good = Extract<Built, { ok: true }>
export const MAX_OPS = 32
/** Operations `mcp/protect.ts` keeps for a person, in every profile. */
const PERSONS: readonly unknown[] = [
  'setBackends',
  'setOrigins',
  'setGrants',
  'setAgents',
]
/** A block written as data: no `onInsert` and no setting `fn`, so inserting it runs no plug-in code. The compact write inserts only these. */
export const dataOnly = (b: BlockDef) =>
  !b.onInsert && !b.settings.some(x => x.fn !== undefined)
const CHROME_HINT = 'Pass page:"header" (or "footer") for that id.'
/** The ops a write takes, as its schema lists them: the GPU and live ones only where they are offered. */
const opsMessage = (
  live: boolean,
  gpu: boolean,
  site: boolean,
  project: readonly string[],
) => {
  const names = [
    'insert',
    'update',
    'replace',
    'move',
    'remove',
    'theme',
    'addPage',
    'removePage',
    'setPage',
    ...(site ? ['site'] : []),
    ...project,
    ...(gpu ? ['addCustomEffect'] : []),
    ...(live ? ['setValues', 'setLiveSources'] : []),
  ]
  return `Use ${names.slice(0, -1).join(', ')} or ${names.at(-1)}.`
}
const INSERT_HINT =
  'Insert appends to the page; place it with {op:"move",id,parent,index} after it.'
const MOVE_HINT =
  'Move takes the id, the parent and the index among its children: {op:"move",id:"intro",parent:"home",index:0}.'
/** What the compact write reads: the words an agent gives an op, and the fields it spells another way. */
const OP_WORDS: Record<string, string> = {
  add: 'insert',
  set: 'update',
  delete: 'remove',
}
const PAGE_FIELDS = { id: 'page', path: 'slug', name: 'title' }
const ALIASES: Record<string, Record<string, string>> = {
  addPage: PAGE_FIELDS,
  setPage: PAGE_FIELDS,
  removePage: { id: 'page' },
  move: { parentId: 'parent' },
  insert: { parentId: 'parent' },
}
/** `style` is the base layer; every other layer of the document keeps its own name. */
const LAYER_KEYS = ['style', ...LAYER_NAMES.filter(k => k !== 'base')]
const UPDATE_KEYS = [
  'props',
  'motion',
  'live',
  'tool',
  'text',
  'set',
  'slot',
  'placement',
  'hide',
  'state',
  'on',
  ...LAYER_KEYS,
  ...WHOLE_LISTS,
]
/** The site's languages with the `overrides` these entries give, or why not: the rest of a language is a person's, or for `setSite` of the full mode. An entry may repeat what the language has, as `describe` gives it. */
function withOverrides(
  all: NonNullable<SiteDocument['languages']>,
  list: unknown,
): Obj[] | string {
  const no = (why: string) =>
    `${why} This op changes only the overrides of the languages the site has. For the rest a person edits site.json, or culm mcp --full takes setSite.`
  if (!Array.isArray(list) || !list.length)
    return no('languages is a list of {code, overrides}.')
  const next: Obj[] = all.map(l => ({ ...l }))
  let last = -1
  for (const l of list as unknown[]) {
    if (!isObj(l)) return no('languages is a list of {code, overrides}.')
    const at = all.findIndex(x => x.code === l.code)
    if (at < 0)
      return no(
        `The site has no language "${String(l.code).slice(0, 40)}"${all.length ? `; it has ${all.map(x => x.code).join(', ')}` : ''}.`,
      )
    if (at <= last)
      return no(
        `Give each language once, in the order of the site: ${all.map(x => x.code).join(', ')}.`,
      )
    last = at
    const other = Object.keys(l).find(
      k => k !== 'overrides' && canon(l[k]) !== canon((all[at] as Obj)[k]),
    )
    if (other)
      return no(
        `"${other.slice(0, 40)}" of the language "${all[at]!.code}" cannot change here.`,
      )
    // left out where there are some: core refuses it
    next[at]!.overrides = l.overrides
    if (l.overrides === undefined) delete next[at]!.overrides
  }
  // entries of a language and its overrides alone are a small change; anything else is the list, and one it lacks was taken out
  const small = (list as Obj[]).every(
    l => Object.keys(l).length === 2 && l.overrides !== undefined,
  )
  const lacks = all.filter(x => !(list as Obj[]).some(l => l.code === x.code))
  if (!small && lacks.length)
    return no(
      `The list leaves out ${lacks.map(x => `"${x.code}"`).join(', ')}, and a language cannot be removed here. Give all of them, or only {code, overrides} of those that change.`,
    )
  return next
}
/** A node that arrived as nothing: null, or a list of nulls. */
const emptyNode = (n: unknown) =>
  n === null || n === undefined || (Array.isArray(n) && n.every(x => x == null))
const bad = (path: string, message: string): Problem => ({
  code: 'INVALID_OPERATION',
  path,
  message,
})
export function buildRequest(
  doc: SiteDocument,
  registry: Registry,
  a: Input,
  /** `convert`: the compact write, which turns values the full profile refuses into the ones it accepts, with a warning. `live` and `gpu`: false where the write is not offered those ops, so a refusal does not name them. */
  opts: {
    convert?: boolean
    live?: boolean
    gpu?: boolean
    /** The ops that write a project file (`limits`, `favicon`, `file`), where the write is offered them. */
    project?: readonly string[]
    /** A folder site fetches Google families: a bare family name is written as `google:`. */
    fetchFonts?: boolean
  } = {},
): Built {
  const OPS_MESSAGE = opsMessage(
    opts.live !== false,
    opts.gpu !== false,
    !!opts.convert,
    opts.project ?? [],
  )
  const hasSource =
    a.jsx !== undefined || a.json !== undefined || a.html !== undefined
  const ordered = a.ops !== undefined
  if (
    ordered &&
    (!Array.isArray(a.ops) ||
      a.ops.length < 1 ||
      a.ops.length > MAX_OPS ||
      [a.insert, a.patch, a.theme].some(x => x !== undefined))
  )
    return {
      ok: false,
      problems: [
        bad(
          'ops',
          'Supply 1–32 ordered JSON edits in ops, without insert, patch or theme alongside them.',
        ),
      ],
    }
  const batched = ordered || a.insert !== undefined || a.patch !== undefined
  if (!batched && (hasSource || a.theme === undefined))
    return buildWrite(doc, registry, a, opts)
  if (!batched) {
    if (a.target !== undefined || a.append || a.css !== undefined)
      return {
        ok: false,
        problems: [
          bad('theme', 'A theme alone cannot append or replace a node.'),
        ],
      }
    return buildWrite(doc, registry, { jsx: '', theme: a.theme }, opts)
  }
  if (
    hasSource ||
    a.target !== undefined ||
    a.append !== undefined ||
    a.css !== undefined
  )
    return {
      ok: false,
      problems: [
        bad(
          'insert',
          'Place html, json or jsx inside insert items when batching; target and append belong to a single-source write.',
        ),
      ],
    }
  const out: Good = {
    ok: true,
    ops: [],
    trees: [],
    plan: { entries: [], byId: new Map(), kinds: new Map() },
    offset: 0,
    errors: [],
    warnings: [],
  }
  const page = a.page ?? 'home',
    tree: TreeRef = page === 'header' || page === 'footer' ? page : { page }
  const error = (path: string, message: string) =>
    out.errors.push(bad(path, message))
  for (const [k, v] of [
    ['insert', a.insert],
    ['patch', a.patch],
  ] as const)
    if (v !== undefined && (!Array.isArray(v) || v.length > 128))
      error(k, `${k} takes an array of at most 128 items.`)
  if (out.errors.length) return { ok: false, problems: out.errors }
  const inserts = (a.insert ?? []) as unknown[],
    patches = (a.patch ?? []) as unknown[]
  const edits = (a.ops ?? []) as unknown[]
  if (
    !edits.length &&
    !inserts.length &&
    !patches.length &&
    a.theme === undefined
  )
    return { ok: false, problems: [bad('insert', 'No edits supplied.')] }
  const values = [a.theme, inserts, patches, edits]
  if (JSON.stringify(values).length > MAX_JSX_CHARS)
    return {
      ok: false,
      problems: [bad('insert', 'Batch exceeds the write size limit.')],
    }
  let editIndex: number | undefined
  try {
    if (ordered)
      for (const [i, edit] of edits.entries()) {
        editIndex = i
        safeData(edit, `ops[${i}]`)
      }
    else safeData(values, 'write')
  } catch (e) {
    if (e instanceof JsxError)
      return {
        ok: false,
        problems: [
          {
            ...bad(e.path ?? 'write', e.message),
            ...(editIndex === undefined ? {} : { op: editIndex }),
          },
        ],
      }
    throw e
  }
  /** The refusals a first-time author hits most, with the way out: a chrome id on a page write, an id another page already holds. */
  const refine = (p: Problem): Problem => {
    const chrome = /^No node "((?:header|footer)\.[^"]*)"/.exec(p.message)
    if (chrome && page !== chrome[1]!.split('.')[0])
      return { ...p, message: `${p.message} ${CHROME_HINT}` }
    const used = /^The id "([^"]+)" is already used\.$/.exec(p.message)
    if (!used) return p
    const free = (page + used[1]!).slice(0, 20)
    const ok =
      /^[a-z0-9]{1,20}$/.test(free) &&
      ![doc.header, doc.footer, ...doc.pages.map(x => x.root)].some(r =>
        find(r, free),
      )
    return {
      ...p,
      message: `The id "${used[1]}" is already used; ids are site-wide, so ${ok ? `use a page prefix such as "${free}"` : 'give it an id no node has'}.`,
    }
  }
  const project = (ops: Obj[], path: string, b?: Good) => {
    if (!ops.length) return
    const r = projectOps(doc, registry, {
      site: 'x',
      key: 'x',
      baseRevision: 0,
      ops: previewOps(ops) as never,
    })
    if (!r.ok) {
      out.errors.push(
        ...r.problems.map(p => ({
          ...refine(b ? locate(b, p) : p),
          path: path + (p.path ? '.' + p.path : ''),
        })),
      )
      return
    }
    doc = r.doc
    out.ops.push(...ops)
    out.plan.entries.push(
      ...(b?.plan.entries ?? ops.map(op => ({ op }))).map(e => ({
        ...e,
        editPath: path,
      })),
    )
    b?.plan.byId.forEach((v, k) => out.plan.byId.set(k, v))
    b?.plan.kinds.forEach((v, k) => out.plan.kinds.set(k, v))
    return r.notes
  }
  // a theme edit keeps a font that a later edit of the batch uses
  const batch = JSON.stringify(a)
  const add = (input: Parameters<typeof buildWrite>[2], path: string) => {
    const b = buildWrite(doc, registry, input, { ...opts, batch })
    if (!b.ok) {
      out.errors.push(...b.problems.map(p => ({ ...p, path })))
      return
    }
    out.warnings.push(...b.warnings)
    out.errors.push(...b.errors.map(p => ({ ...p, path })))
    project(b.ops, path, b)
  }
  if (a.theme !== undefined) add({ jsx: '', theme: a.theme }, 'theme')
  const root = () =>
    page === 'header'
      ? doc.header
      : page === 'footer'
        ? doc.footer
        : doc.pages.find(p => p.id === page)?.root
  const fromEdit = (index: number, emit: () => void) => {
    const firstEntry = out.plan.entries.length
    const firstError = out.errors.length
    emit()
    for (const e of out.plan.entries.slice(firstEntry)) e.editIndex = index
    for (const p of out.errors.slice(firstError)) p.op = index
  }
  const isInsertOp = (e: unknown): boolean =>
    isObj(e) &&
    (e.op === 'insert' ||
      (opts.convert === true &&
        ((typeof e.op === 'string' && e.op.toLowerCase() === 'add') ||
          (e.op === undefined && 'node' in e))))
  const firstInsert = edits.findIndex(isInsertOp)
  const createsPage =
    firstInsert > 0 &&
    edits.slice(0, firstInsert).some(e => {
      if (!isObj(e) || e.op !== 'addPage') return false
      if (e.page === page) return true
      return opts.convert === true && !('page' in e) && e.id === page
    })
  if (
    typeof tree !== 'string' &&
    !root() &&
    !createsPage &&
    (inserts.length || firstInsert !== -1)
  ) {
    const addPage = () =>
      project(
        [
          {
            op: 'addPage',
            page,
            title: a.title ?? page,
            slug: a.path ?? (page === 'home' ? '/' : `/${page}`),
            inMenu: true,
          },
        ],
        'page',
      )
    // A new page is projected before the batch, on behalf of its first insert.
    const slug = a.path ?? (page === 'home' ? '/' : `/${page}`)
    if (doc.pages.some(x => x.slug === slug)) {
      // the page the write names is not there, and its slug is held by another: say which pages exist
      const list = doc.pages.map(x => `${x.id} ${x.slug}`)
      out.errors.push({
        code: 'INVALID_DOCUMENT',
        path: 'page',
        message: `No page "${page}"; pages: ${list.slice(0, 8).join(', ')}${list.length > 8 ? ' …' : ''}. Write to one of these ids, or addPage with a page id first.`,
        ...(firstInsert !== -1 ? { op: firstInsert } : {}),
      })
      // the inserts would only be refused again, for a slug clash that is not the cause
      return { ok: false, problems: out.errors }
    } else if (firstInsert !== -1) fromEdit(firstInsert, addPage)
    else addPage()
  }
  const fields = (
    item: Obj,
    allowed: string[],
    path: string,
    hint?: string,
  ) => {
    for (const k of Object.keys(item))
      if (!allowed.includes(k))
        error(
          `${path}.${k}`,
          `Unknown field "${k}". Expected ${allowed.join(', ')}.${hint ? ` ${hint}` : ''}`,
        )
  }
  const settings = (block: string | undefined, v: unknown, path: string) => {
    if (v === undefined) return {}
    if (!isObj(v)) {
      error(path, 'set must be an object.')
      return {}
    }
    return Object.fromEntries(
      Object.entries(v).map(([k, value]) => [
        k,
        block &&
        registry.block(block)?.settings.find(s => s.key === k)?.type === 'link'
          ? linkValue(value)
          : value,
      ]),
    )
  }
  const insertUse = (
    item: Obj,
    path: string,
    custom = 'Supply html, json or jsx to create a custom section.',
  ) => {
    fields(item, ['use', 'look', 'id', 'set'], path)
    const b = typeof item.use === 'string' && registry.block(item.use)
    if (!b) {
      error(`${path}.use`, `Unknown block "${String(item.use)}". ${custom}`)
      return
    }
    const r = root()
    // an earlier edit in this write removed the page: refuse, or the write would commit without the block
    if (!r)
      return void error(path, `No page "${page}" to insert the block into.`)
    project(
      [
        {
          op: 'insertBlock',
          tree,
          parent: r.id,
          index: r.children?.length ?? 0,
          block: item.use,
          look: item.look ?? b.looks[0]?.id,
          ...(item.id !== undefined ? { id: item.id } : {}),
          settings: settings(b.id, item.set, path + '.set'),
        },
      ],
      path,
    )
  }
  inserts.forEach((item, i) => {
    const path = `insert[${i}]`
    if (!isObj(item)) {
      error(path, 'Expected {html}, {json}, {jsx}, or {use,id}.')
      return
    }
    if (item.use !== undefined) {
      insertUse(item, path)
    } else {
      fields(item, ['html', 'css', 'jsx', 'json'], path)
      add({ ...(item as Source), page, append: true }, path)
    }
  })
  const patchItem = (p: unknown, path: string) => {
    if (!isObj(p) || typeof p.id !== 'string') {
      error(path + '.id', 'Name the node to change.')
      return
    }
    if (
      [p.accept, isObj(p.props) ? p.props.accept : undefined].some(
        x => x !== undefined && typeof x !== 'string',
      )
    )
      return void error(`${path}.accept`, NO_ACCEPT)
    fields(p, ['id', ...UPDATE_KEYS], path)
    const r = root(),
      n =
        r &&
        (find(r, p.id) ??
          (p.id.endsWith('.root') ? find(r, p.id.slice(0, -5)) : undefined))
    if (!n) {
      error(
        path + '.id',
        `No node "${p.id}" on "${page}". Use find for its id.` +
          (/^(header|footer)\./.test(p.id) && page !== p.id.split('.')[0]
            ? ` ${CHROME_HINT}`
            : ''),
      )
      return
    }
    const scope = { tree, id: n.id }
    const w: Want = {
      id: n.id,
      kind: n.kind,
      at: start,
      path,
      props: {},
      layers: {},
      extras: {},
      children: [],
    }
    for (const k of ['props', ...LAYER_KEYS])
      if (p[k] !== undefined) {
        if (!isObj(p[k])) {
          error(`${path}.${k}`, `${k} must be an object.`)
          continue
        }
        if (k === 'props') w.props = { ...p[k] }
        else {
          const { ...layer } = p[k]
          // a list is no key of a layer: say where it goes, and leave it out
          for (const list of WHOLE_LISTS)
            if (list in layer) {
              error(
                `${path}.${k}.${list}`,
                `${list} is a list of its own: write it beside ${k}, as "${list}": [...].`,
              )
              delete layer[list]
            }
          w.layers[k === 'style' ? 'base' : k] = layer
        }
      }
    for (const k of WHOLE_LISTS)
      if (p[k] !== undefined) {
        if (p[k] === null || (Array.isArray(p[k]) && p[k].every(isObj)))
          w.layers[k] = p[k] ?? []
        else error(`${path}.${k}`, `${k} must be a list of objects or null.`)
      }
    const needs = new Map<string, FontNeed | 'cat'>()
    const warns: Good['warnings'] = []
    const inheritedLevel =
      w.props.level === undefined && n.props?.level !== undefined
    if (inheritedLevel) w.props.level = n.props!.level
    // new marks are drawn in the scene that is there, not in a scene of the default view
    const inheritedScene =
      w.props.marks !== undefined &&
      w.props.geometry === undefined &&
      (n.props?.geometry as Obj | undefined)?.type === 'scene'
    if (inheritedScene) w.props.geometry = n.props!.geometry
    normalise([w], {
      doc,
      registry,
      siteRefs: new Set(),
      needs,
      warns,
      convert: opts.convert,
      fetchFonts: opts.fetchFonts,
      fixedKind: true,
    })
    if (inheritedLevel) delete w.props.level
    if (inheritedScene) delete w.props.geometry
    const lost = splitLost(
      warns.map(x => ({ ...x, message: inJson(x.message) })),
    )
    out.warnings.push(...lost.warnings)
    out.errors.push(...lost.problems.map(x => ({ ...x, path })))
    const ops: Obj[] = []
    if (needs.size)
      ops.push({
        op: 'setFonts',
        fonts: [
          ...doc.fonts,
          ...[...needs].map(([ref, v]) =>
            v === 'cat'
              ? ref
              : {
                  google: v.family,
                  weights: [...v.weights],
                  ...(v.italic ? { italic: true, autoItalic: true } : {}),
                },
          ),
        ],
      })
    if (p.set !== undefined) {
      if (n.kind === 'instance') {
        if (!isObj(p.set)) error(`${path}.set`, 'set must be an object.')
        else ops.push({ op: 'setInstance', ...scope, set: p.set })
      } else if (n.origin?.block) {
        const owner = registry.block(n.origin.block)
        // the compact write runs no plug-in code: setting any key of a block with a fn setting runs it (apply, or read for the others) during projection, before the host's allow check
        if (
          opts.convert === true &&
          owner?.settings.some(x => x.fn !== undefined)
        )
          return void error(
            `${path}.set`,
            `Block "${owner!.id}" runs plug-in code in its settings; the compact write runs no block callbacks. Use culm mcp --full to set it.`,
          )
        for (const [key, value] of Object.entries(
          settings(n.origin.block, p.set, path + '.set'),
        ))
          ops.push({ op: 'setBlockSetting', ...scope, key, value })
      } else {
        error(
          `${path}.set`,
          `${n.id} is neither a block root nor an instance; use props or text instead.`,
        )
      }
    }
    if (p.text !== undefined)
      ops.push(
        n.kind === 'button'
          ? { op: 'setProps', ...scope, props: { label: p.text } }
          : { op: 'setText', ...scope, text: p.text },
      )
    if (Object.keys(w.props).length)
      ops.push({ op: 'setProps', ...scope, props: w.props })
    if (p.motion !== undefined)
      ops.push({ op: 'setMotion', ...scope, motion: p.motion })
    if (p.live !== undefined)
      ops.push({ op: 'setLive', ...scope, live: p.live })
    if (p.tool !== undefined)
      ops.push({ op: 'setTool', ...scope, tool: p.tool })
    for (const [layer, decl] of Object.entries(w.layers))
      if (isObj(decl) && Object.keys(decl).length)
        ops.push({ op: 'setStyle', ...scope, layer, decl })
      else if (Array.isArray(decl))
        ops.push({ op: 'setStyle', ...scope, layer, list: decl })
    if (p.slot !== undefined || p.placement !== undefined || w.extras.slot) {
      let nextSlot: Obj | undefined
      if (p.slot !== undefined || w.extras.slot) {
        if (p.slot !== undefined && !isObj(p.slot))
          error(`${path}.slot`, 'slot must be an object.')
        else {
          nextSlot = { ...(n.slot as Obj), ...(w.extras.slot as Obj) }
          if (isObj(p.slot))
            for (const [k, v] of Object.entries(p.slot))
              if (v === null) delete nextSlot[k]
              else nextSlot[k] = v
        }
      }
      if (
        p.placement !== undefined &&
        p.placement !== null &&
        !isObj(p.placement)
      )
        error(`${path}.placement`, 'placement must be an object or null.')
      else if (nextSlot !== undefined || p.placement !== undefined)
        ops.push({
          op: 'setSlot',
          ...scope,
          ...(nextSlot !== undefined ? { slot: nextSlot } : {}),
          ...(p.placement !== undefined ? { placement: p.placement } : {}),
        })
    }
    if (p.hide !== undefined) {
      if (p.hide === null) {
        for (const layout of ['desktop', 'tablet', 'phone'] as const)
          if (n.hide?.[layout])
            ops.push({ op: 'setHidden', ...scope, layout, hidden: false })
      } else if (!isObj(p.hide))
        error(`${path}.hide`, 'hide must be an object or null.')
      else {
        for (const [layout, v] of Object.entries(p.hide)) {
          if (!['desktop', 'tablet', 'phone'].includes(layout))
            error(
              `${path}.hide.${layout}`,
              'hide keys must be desktop, tablet or phone.',
            )
          else if (typeof v !== 'boolean' && v !== null)
            error(
              `${path}.hide.${layout}`,
              'hide values must be true, false or null.',
            )
          else
            ops.push({
              op: 'setHidden',
              ...scope,
              layout,
              hidden: Boolean(v),
            })
        }
      }
    }
    if (p.state !== undefined || p.on !== undefined) {
      if (p.state !== undefined && p.state !== null && !Array.isArray(p.state))
        error(`${path}.state`, 'state must be an array or null.')
      if (p.on !== undefined && p.on !== null && !Array.isArray(p.on))
        error(`${path}.on`, 'on must be an array or null.')
      ops.push({
        op: 'setStates',
        ...scope,
        ...(p.state !== undefined ? { state: p.state } : {}),
        ...(p.on !== undefined ? { on: p.on } : {}),
      })
    }
    project(ops, path)
  }
  patches.forEach((p, i) => patchItem(p, `patch[${i}]`))
  const said = new Set<string>()
  /** The compact write's conversions are listed once each, so a four-page batch does not repeat itself. */
  const say = (message: string, path: string) => {
    if (said.has(message)) return
    said.add(message)
    out.warnings.push({
      message,
      jsx: { path, line: start.line, column: start.col },
    })
  }
  /** An op the compact write could not name or spell as the schema does: the obvious reading, with a warning; anything else is left for the refusal. */
  const convertOp = (edit: Obj, path: string): Obj => {
    let e = edit
    const op = typeof e.op === 'string' ? e.op : undefined
    const synonym =
      op !== undefined && Object.hasOwn(OP_WORDS, op.toLowerCase())
        ? OP_WORDS[op.toLowerCase()]
        : undefined
    if (op === undefined) {
      const read =
        'node' in e
          ? 'insert'
          : typeof e.id === 'string' && UPDATE_KEYS.some(k => k in e)
            ? 'update'
            : undefined
      if (!read) return e
      say(`An op had no name; read as ${read}. Write op:"${read}".`, path)
      e = { ...e, op: read }
    } else if (synonym) {
      say(`op "${op.toLowerCase()}" read as ${synonym}.`, path)
      e = { ...e, op: synonym }
    } else if (
      op === 'site' &&
      (typeof e.name === 'string' ||
        (isObj(e.value) && typeof e.value.name === 'string'))
    ) {
      // a name beside op is the compact write's own form; only the value form is a guess
      if ('value' in e)
        say('op "site" takes name beside op; read value.name.', path)
      // every other key stays, so the check on `site` refuses what is not the name instead of dropping it
      const { value, ...beside } = e
      const inner = isObj(value) ? value : undefined
      // one name: two (or a value that is not an object) are left as they came, and the unknown `value` is refused
      if (inner && typeof e.name !== 'string')
        return { ...beside, ...inner, op: 'site', name: inner.name }
      return { ...e, op: 'site' }
    }
    if (!Object.hasOwn(ALIASES, String(e.op))) return e
    const map = ALIASES[String(e.op)]!
    const r = { ...e }
    const renamed: string[] = []
    for (const [from, to] of Object.entries(map))
      if (from in r && !(to in r)) {
        r[to] = r[from]
        delete r[from]
        renamed.push(`${from} as ${to}`)
      }
    if (
      r.op === 'insert' &&
      typeof r.id === 'string' &&
      isObj(r.node) &&
      r.node.id === undefined
    ) {
      r.node = { ...r.node, id: r.id }
      delete r.id
      renamed.push('id as node.id')
    }
    if (renamed.length)
      say(
        `${String(e.op)}: read ${renamed.join(', ')}. Spell them as the schema does.`,
        path,
      )
    return r
  }
  /** The pages the `addPage`s since the last insert made, and each block a write that names no page inserted after them, with those pages. */
  let made: string[] = []
  let used = false
  const strays = new Map<string, string[]>()
  const there = (id: string) => id !== page && doc.pages.some(p => p.id === id)
  const inserted = () => {
    const id = root()?.children?.at(-1)?.id
    made = made.filter(there)
    used = true
    if (a.page === undefined && made.length && id) strays.set(id, made)
  }
  /** Ops the compact write adds by reading one op as several; with the ops sent they stay within what the write takes. */
  let extra = 0
  const grow = (n: number, path: string) => {
    if (edits.length + extra + n > MAX_OPS) {
      if (!out.errors.some(e => e.path === 'ops'))
        out.errors.push(
          bad(
            'ops',
            `A write takes at most ${MAX_OPS} ops, and ${path} reads as ${n + 1} (a list of nodes is one insert each; an insert with a parent or index is an insert and a move). Send fewer per write.`,
          ),
        )
      return false
    }
    extra += n
    return true
  }
  const orderedItem = (raw: unknown, path: string): void => {
    if (!isObj(raw))
      return void error(path, 'Expected a JSON operation object.')
    const edit = opts.convert ? convertOp(raw, path) : raw
    if (opts.convert && edit.op === 'insert') {
      const { node, parent, index, ...rest } = edit
      // an array of sections is one insert each
      if (
        Array.isArray(node) &&
        node.length > 1 &&
        node.every(isObj) &&
        parent === undefined &&
        index === undefined
      ) {
        if (rest.id !== undefined)
          return void error(
            `${path}.id`,
            'An id beside a list of nodes would give every node the same id; put the id inside each node.',
          )
        if (!grow(node.length - 1, path)) return
        say('insert.node was a list; each section was inserted in turn.', path)
        for (const [j, n] of node.entries())
          orderedItem({ ...rest, node: n }, `${path}.node[${j}]`)
        return
      }
      // the section goes where the agent put it: insert, then move, as the schema says
      if (
        (typeof parent === 'string' || typeof index === 'number') &&
        isObj(node) &&
        typeof node.id === 'string'
      ) {
        // its place in the parent is what the parent takes, so it is written after the move, which gives the usual one
        const { slot, ...placed } = node
        if (!grow(1, path)) return
        const before = out.errors.length
        orderedItem({ ...rest, node: placed }, path)
        if (out.errors.length > before) return
        say('insert had parent/index; applied as insert then move.', path)
        const home = root()
        const into = typeof parent === 'string' ? parent : home?.id
        const at =
          typeof index === 'number'
            ? index
            : (home &&
                into &&
                find(home, into)?.children?.filter(c => c.id !== node.id)
                  .length) ||
              0
        const stray = strays.get(node.id)
        orderedItem({ op: 'move', id: node.id, parent: into, index: at }, path)
        // a parent is a block of the page: whoever names it knows which page this is; an index alone says nothing of it
        if (stray && parent === undefined) strays.set(node.id, stray)
        if (slot !== undefined)
          orderedItem({ op: 'update', id: node.id, slot }, path)
        return
      }
    }
    switch (edit.op) {
      case 'addCustomEffect':
        fields(edit, ['op', 'effect'], path)
        project([edit], path)
        break
      case 'setValues':
        fields(edit, ['op', 'values'], path)
        project([edit], path)
        break
      case 'setLiveSources':
        fields(edit, ['op', 'sources'], path)
        project([edit], path)
        break
      case 'insert': {
        if (edit.use !== undefined) {
          if (edit.node !== undefined)
            return void error(
              path,
              'Insert takes {node} for a custom section or {use,look?,id?,set?} for a registered block, not both.',
            )
          const coded = typeof edit.use === 'string' && registry.block(edit.use)
          // plug-in code would run while the write is projected, before the host's allow check: only --full (convert false) reaches it
          if (opts.convert === true && coded && !dataOnly(coded))
            return void error(
              `${path}.use`,
              `Block "${edit.use}" runs plug-in code (onInsert or a setting fn); the compact write inserts only blocks written as data. Use culm mcp --full for it.`,
            )
          const rest = { ...edit }
          delete rest.op
          insertUse(
            rest,
            path,
            'Send {op:"insert",node:{...}} to create a custom section.',
          )
          return inserted()
        }
        fields(edit, ['op', 'node'], path, INSERT_HINT)
        if (
          !isObj(edit.node) ||
          ['site', 'header', 'footer', 'page', 'instance'].includes(
            String(edit.node.kind ?? edit.node.type).toLowerCase(),
          )
        )
          return void error(
            `${path}.node`,
            emptyNode(edit.node)
              ? 'The node arrived empty (null). Resend it with the whole section: {op:"insert",node:{kind:"column",id:"intro",children:[...]}}; for a long page send one section per insert.'
              : 'Insert takes one custom JSON node with optional children.',
          )
        add({ page, append: true, json: edit.node }, path)
        inserted()
        break
      }
      case 'replace': {
        fields(edit, ['op', 'id', 'node'], path)
        const r = root()
        const old = r && typeof edit.id === 'string' && find(r, edit.id)
        if (!old)
          return void error(
            `${path}.id`,
            `No node "${String(edit.id)}" on "${page}". Use find for its id.`,
          )
        const { node } = edit
        if (
          !isObj(node) ||
          (node.use === undefined &&
            ['site', 'header', 'footer', 'page', 'instance'].includes(
              String(node.kind ?? node.type).toLowerCase(),
            ))
        )
          return void error(
            `${path}.node`,
            'Replace takes the one block that comes in its place: {op:"replace",id,node:{kind:"row"}}. Without children, those of the block stay.',
          )
        if (node.id !== undefined && node.id !== old.id)
          return void error(
            `${path}.node.id`,
            `The block keeps its id "${old.id}": leave the id of node out.`,
          )
        if (node.use === undefined) {
          add({ page, replace: { id: old.id }, json: node }, path)
          break
        }
        // a use of a piece: only what it holds is written as other blocks are
        fields(
          node,
          [
            'use',
            'id',
            'name',
            'slot',
            'set',
            'overrides',
            'children',
            'atWidth',
            'has',
          ],
          `${path}.node`,
        )
        const { use, set, overrides, ...json } = node
        add(
          {
            page,
            json: { ...json, kind: 'column' },
            replace: {
              id: old.id,
              use: {
                kind: 'instance',
                component: use,
                ...(set !== undefined && { set }),
                ...(overrides !== undefined && { overrides }),
              },
            },
          },
          path,
        )
        break
      }
      case 'site':
        if (opts.convert) {
          const asked = { ...(isObj(edit.value) ? edit.value : {}), ...edit }
          const elsewhere = ['cache', 'dnsPrefetch', 'url', 'redirects'].filter(
            k => Object.hasOwn(asked, k),
          )
          for (const k of elsewhere)
            error(
              `${path}.${k}`,
              `This op sets the site's name and what its languages change in the header and footer. Write ${k} in site.json, or send the core operation setSite to a server that takes it${k === 'redirects' ? '' : '; for one page, use setPage here'}.`,
            )
          if (elsewhere.length) return
        }
        if (
          !opts.convert ||
          (typeof edit.name !== 'string' && edit.languages === undefined)
        )
          return void error(`${path}.op`, OPS_MESSAGE)
        {
          const before = out.errors.length
          fields(edit, ['op', 'name', 'languages'], path)
          // nothing else is set: any other key is refused, not dropped
          if (out.errors.length > before) return
        }
        const changed =
          edit.languages === undefined
            ? undefined
            : withOverrides(doc.languages ?? [], edit.languages)
        if (typeof changed === 'string')
          return void error(`${path}.languages`, changed)
        const name = edit.name as string | undefined
        if (name !== undefined && typeof name !== 'string')
          return void error(`${path}.name`, 'name must be a text.')
        if (name !== undefined && (!name.trim() || name.length > 200))
          return void error(
            `${path}.name`,
            name.trim()
              ? 'The site name is too long: 200 characters at most.'
              : 'name must not be empty.',
          )
        const notes = project(
          [
            {
              op: 'setSite',
              ...(name !== undefined && { name }),
              ...(changed && { languages: changed }),
            },
          ],
          path,
        )
        // this profile's receipt has no notes: what a language loses is a warning
        for (const { text } of notes ?? [])
          out.warnings.push({
            message: text,
            jsx: { path, line: start.line, column: start.col },
          })
        break
      case 'update': {
        const p = { ...edit }
        delete p.op
        patchItem(p, path)
        break
      }
      case 'theme':
        fields(edit, ['op', 'value'], path)
        if (!isObj(edit.value))
          return void error(`${path}.value`, 'Expected theme fields.')
        add({ jsx: '', theme: edit.value }, path)
        break
      case 'move':
      case 'remove': {
        const move = edit.op === 'move'
        strays.delete(String(edit.id))
        if (
          typeof edit.id === 'string' &&
          /^(header|footer)\./.test(edit.id) &&
          page !== edit.id.split('.')[0] &&
          !(root() && find(root()!, edit.id))
        )
          return void error(
            `${path}.id`,
            `No node "${edit.id}" on "${page}". Use find for its id. ${CHROME_HINT}`,
          )
        fields(
          edit,
          move ? ['op', 'id', 'parent', 'index'] : ['op', 'id'],
          path,
          move ? MOVE_HINT : undefined,
        )
        project(
          [
            {
              op: edit.op,
              tree,
              id: edit.id,
              ...(move
                ? { parent: edit.parent ?? root()?.id, index: edit.index }
                : {}),
            },
          ],
          path,
        )
        break
      }
      case 'addPage': {
        fields(
          edit,
          [
            'op',
            'page',
            'title',
            'slug',
            'index',
            'on',
            'inMenu',
            'inFooter',
            'icon',
            'navLabel',
            'group',
            'search',
            'cache',
            'dnsPrefetch',
            'description',
            'image',
            'jsonLd',
            'lang',
            'translationOf',
            'each',
            'titleOnly',
            'notFound',
          ],
          path,
        )
        project([{ ...edit }], path)
        const id = doc.pages.find(p => p.slug === edit.slug)?.id
        if (used) made = []
        used = false
        if (id !== undefined) made = [...made, id]
        break
      }
      case 'removePage': {
        fields(edit, ['op', 'page'], path)
        project([{ op: 'removePage', page: edit.page }], path)
        break
      }
      case 'setPage': {
        fields(
          edit,
          [
            'op',
            'page',
            'title',
            'slug',
            'on',
            'inMenu',
            'inFooter',
            'icon',
            'navLabel',
            'group',
            'search',
            'cache',
            'dnsPrefetch',
            'description',
            'image',
            'jsonLd',
            'lang',
            'translationOf',
            'each',
            'titleOnly',
            'notFound',
          ],
          path,
        )
        project([{ ...edit }], path)
        break
      }
      default:
        error(
          `${path}.op`,
          PERSONS.includes(edit.op)
            ? `${edit.op as string} is a person's change to the project: ask them for it.${edit.op === 'setAgents' ? ' culm mcp --full takes it only where culm.json lets an agent turn tools on.' : ''}`
            : (OP_NAMES as readonly unknown[]).includes(edit.op)
              ? `${OPS_MESSAGE} ${edit.op as string} is an operation of apply, which culm mcp --full serves.`
              : OPS_MESSAGE,
        )
    }
  }
  edits.forEach((edit, i) => fromEdit(i, () => orderedItem(edit, `ops[${i}]`)))
  const left = [...strays]
    .map(([id, pages]) => [id, pages.filter(there)] as const)
    .filter(([, pages]) => pages.length)
  if (left.length) {
    // the page a block was most likely meant for, where one page was made before it
    const by = new Map<string, string[]>()
    for (const [id, [to, more]] of left)
      if (more === undefined) by.set(to!, [...(by.get(to!) ?? []), `"${id}"`])
    const meant = [...by].map(([to, ids]) => `${ids.join(', ')}: page:"${to}"`)
    say(
      `This write names no page, so ${left.map(([id]) => `"${id}"`).join(', ')} went to the page "${page}": addPage does not choose the page that is written. To have ${left.length > 1 ? 'them' : 'it'} on a new page, remove ${left.length > 1 ? 'them' : 'it'} here and insert again in a write with page beside ops${meant.length ? ` (${meant.join('; ')})` : ''}.`,
      'ops',
    )
  }
  // one note per font role for the whole write, not one per node
  const roles = new Set<string>()
  out.warnings = out.warnings.filter(w => {
    const role = /: (font "(?:heading|body)" is a role)/.exec(w.message)
    return !role || (!roles.has(role[1]!) && !!roles.add(role[1]!))
  })
  out.trees.push(tree)
  // once, on the document after the whole batch: every op of the batch is seen
  if (opts.fetchFonts) italicFonts(out.ops, doc)
  return out.errors.length ? { ok: false, problems: out.errors } : out
}
