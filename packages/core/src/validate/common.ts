import { settingEnd } from '../document/components.ts'
import {
  kindSpec,
  type Code,
  type LiveSource,
  type SiteValue,
  type Component,
  type KindSpec,
  type Motion,
  type Node,
  type Problem,
  type ShaderSettings,
  type SiteStyles,
  type StateDecl,
} from '../document/index.ts'
import { isObj } from '../document/rules.ts'
import { ID_RE } from '../document/kinds.ts'
import { templateIndex } from '../document/tree.ts'
import { type FieldType, type Registry } from '../registry/index.ts'
import type {
  checkApp,
  imageOriginProblems,
  siteActionProblems,
} from './app.ts'
import type { conditionedRequired } from './conditioned.ts'
import type { hasSignIn } from '../document/app.ts'
import type { checkAnchor, checkArrow } from './anchors.ts'
import type { checkBarOff } from './disabled.ts'
import type { checkRangeHandles } from './rangeHandles.ts'
import type { checkFileField } from './fileField.ts'
import type { checkComposedStarts } from './consent.ts'
import type { checkFollows } from './follows.ts'
import type { checkHeadingAnchors } from './headingAnchors.ts'
import type { nestedForms } from './nestedForms.ts'
import type { checkPageMenus } from './pageMenus.ts'
import type { checkSearch } from './search.ts'
import type {
  checkComposedDialogs,
  checkClosedby,
  checkDialogName,
  checkRawDialog,
} from './dialogs.ts'
import type {
  checkComposedMotions,
  checkMotion,
  linkedHover,
  withEffects,
} from './motion.ts'
import type { checkComposedLayers, checkSheet } from './composedLayers.ts'
import type { checkComposedRows, own, ownerOf } from './rows.ts'
import type { allProblems } from './all.ts'
import type { checkedRegistrations } from './gpu.ts'
import type { checkTools } from './tools.ts'

export type Obj = Record<string, unknown>
export const isStr = (v: unknown, max = 200): v is string =>
  typeof v === 'string' && v.length <= max

// The allowed field lists are typed against the document types, so a field added there fails to compile until it is listed here.
export { choices, fieldsOf, isInt, isNum, oneOf } from '../document/rules.ts'

export type Schema = Record<string, FieldType>
export type Refs = ((r: unknown) => 'ok' | 'shape' | 'unknown' | 'secret') & {
  /** Why a reference that reached nothing did, with the fields there are. */
  missing?: (r: unknown) => string
}
/** What a live node and a trigger may name: the site's values, its live sources and its page ids. */
export type AppScope = {
  values: ReadonlyMap<string, SiteValue>
  sources: ReadonlyMap<string, LiveSource>
  pages: ReadonlySet<string>
  /** Whether pages change in place (`navigation: 'swap'`), so a value kept for the view outlives a `goTo`. */
  swap: boolean
}
export type Bad = { message: string; code?: Code; path?: string }
export const bad = (message: string, code?: Code, path?: string): Bad => ({
  message,
  code,
  path,
})
export type Which = 'page' | 'header' | 'footer' | 'component'
export type Entry = {
  w: Node
  parent: Entry | null
  depth: number
  items: readonly Schema[]
  /** The id of the block root this node sits in, for dotted ids. */
  ns?: unknown
}
export type Tree = {
  which: Which
  root: Node
  /** The caller's original un-projected root reference, preserved when `effects` projects `root`. */
  origRoot?: Node
  entries: Entry[]
  comp?: Component
  /** The id of the page whose tree this is. */
  page?: string
}
/** The checks only a site runs. Its entry points pass `SITE` (`siteChecks.ts`); a surface passes none, so the client bundle leaves them out. */
import type { languageProblems } from './languages.ts'
export type SiteChecks = {
  checkMotion?: typeof checkMotion
  checkComposedMotions?: typeof checkComposedMotions
  checkComposedRows?: typeof checkComposedRows
  checkComposedLayers?: typeof checkComposedLayers
  checkSheet?: typeof checkSheet
  own?: typeof own
  hasSignIn?: typeof hasSignIn
  ownerOf?: typeof ownerOf
  checkTools?: typeof checkTools
  withEffects?: typeof withEffects
  checkedRegistrations?: typeof checkedRegistrations
  /** Every problem of a site that has some, not only those of the first stage that finds one. */
  allProblems?: typeof allProblems
  checkApp?: typeof checkApp
  imageOriginProblems?: typeof imageOriginProblems
  siteActionProblems?: typeof siteActionProblems
  nestedForms?: typeof nestedForms
  conditionedRequired?: typeof conditionedRequired
  checkAnchor?: typeof checkAnchor
  checkArrow?: typeof checkArrow
  checkClosedby?: typeof checkClosedby
  checkDialogName?: typeof checkDialogName
  checkRawDialog?: typeof checkRawDialog
  checkComposedDialogs?: typeof checkComposedDialogs
  linkedHover?: typeof linkedHover
  checkBarOff?: typeof checkBarOff
  checkRangeHandles?: typeof checkRangeHandles
  checkFileField?: typeof checkFileField
  checkHeadingAnchors?: typeof checkHeadingAnchors
  languageProblems?: typeof languageProblems
  checkPageMenus?: typeof checkPageMenus
  checkSearch?: typeof checkSearch
  checkFollows?: typeof checkFollows
  checkComposedStarts?: typeof checkComposedStarts
}
export const MAX_TRIGGERS = 8
export type Ctx = {
  /** The fields a search list of the site names, which then need no form. */
  searched?: ReadonlySet<string>
  reg: Registry
  site?: SiteChecks
  /** The site's `centreMaxWidth`, which a surface does not honour. */
  centre: boolean
  effects: Map<Node, Motion | Motion[]>
  gpuSettings: ReadonlyMap<string, ShaderSettings>
  kinds: ReadonlyMap<string, KindSpec>
  styles: SiteStyles
  fonts: ReadonlySet<string>
  app: AppScope
  out: Problem[]
  header?: Tree
  footer?: Tree
  pages: Tree[]
  /** The components whose trees could be read, by id. */
  comps: Map<string, Component>
  compTrees: Map<string, Tree>
  /** The components that use themselves, or use one that does. */
  cyclic: Set<string>
  layerMemo: Map<string, string | null>
  /** Whether the pages a tree is drawn on have sign-in: the page of a page tree, any page for a header, footer or component. */
  signIn: (root: Node) => boolean
  /** Each component's states through its nested masters, computed once. */
  /** Each component's parts by id, computed once. */
  partMemo: Map<string, Map<string, Node>>
  stateMemo: Map<string, { list: StateDecl[]; names: ReadonlySet<string> }>
}

/** What the checks of a single value need: the kinds, the site styles and the fonts. */
export type Checks = Pick<Ctx, 'kinds' | 'styles' | 'fonts'>

export const only = (o: Obj, keys: readonly string[]) =>
  Object.keys(o).every(k => keys.includes(k))
export const diagnosticId = (id: string) => {
  // A full block id plus a full local id is 41 characters including the dot.
  if (
    id.length === 41 &&
    id[20] === '.' &&
    ID_RE.test(id.slice(0, 20)) &&
    ID_RE.test(id.slice(21))
  )
    return id
  return id.slice(0, 40)
}
export const idOf = (w: unknown) =>
  isObj(w) && typeof w.id === 'string' ? diagnosticId(w.id) : undefined

export const specOf = (c: Checks, kind: unknown): KindSpec | undefined =>
  typeof kind === 'string' ? kindSpec(kind, c.kinds) : undefined

/** A tree with what its nodes are checked against. */
export type TCtx = Tree & {
  /** What a command may point at: this tree, and for the site's own trees the header and footer too. */
  targets: Map<string, Node>
  /** The ids of the buttons that close a layer: an open bar needs one. */
  closers: Set<unknown>
  /** This tree's own nodes by id: a native open or close needs its layer here. */
  here: Map<string, Node>
}

/** What opens or closes a layer of a row from outside that row: each row has its own, so the name finds none. */
export const OTHER_ROW =
  'It opens a layer inside a list, and there is one of those for each row: put this button in the same row, or move the layer out of the list.'
/** The same for what works on the rows of a list, or counts them. */
export const OTHER_LIST =
  'It names a list that is inside a row, and there is one of those for each row: put this block in the same row, or take the list out of the row.'
/** Whether the node `id` is in a repeated row that `e` is not in. */
export const otherRow = (c: Ctx, t: TCtx, e: Entry, id: string): boolean => {
  const around = new Set<Node>()
  for (let a: Entry | null = e; a; a = a.parent) around.add(a.w)
  if (!t.targets.has(id)) return false
  const at = [t, c.header, c.footer]
    .flatMap(x => x?.entries ?? [])
    .find(x => x.w.id === id)
  // the row, not the list: a table's header is in the table and in none of its rows
  for (let a = at; a?.parent; a = a.parent) {
    const list = a.parent.w
    if (
      list.repeat !== undefined &&
      list.children?.[templateIndex(list)] === a.w &&
      !around.has(a.w)
    )
      return true
  }
  return false
}

/** Why `e` cannot open the node `id` when that is a sheet (`each`): it is in no row of the sheet's source, so there is no row to show. */
export const sheetBad = (t: TCtx, e: Entry, id: string): string | undefined => {
  const source = t.targets.get(id)?.each
  if (source === undefined) return undefined
  let at = e
  while (at.parent && at.parent.w.repeat === undefined) at = at.parent
  const list = at.parent?.w
  if (
    list?.repeat?.source === source &&
    !list.repeat.group &&
    list.children?.[templateIndex(list)] === at.w
  )
    return undefined
  return `This button opens "${id.slice(0, 40)}", which shows a row of "${String(source).slice(0, 40)}", but the button is in no row of "${String(source).slice(0, 40)}".`
}

export const add = (
  c: Ctx,
  w: Node,
  message: string,
  path?: string,
  code: Code = 'INVALID_NODE',
) =>
  void c.out.push({
    code,
    message,
    nodeId: idOf(w),
    ...(path === undefined ? {} : { path }),
  })

/** The setting of a use that gave this composed button what it opens, as a path of the use. */
export function givesOpens(
  c: Ctx,
  t: Tree,
  authored: ReadonlyMap<string, Node>,
  tree: Node,
  w: Node,
): string | undefined {
  const { local, used } = placeOf(c, t, authored, tree, w)
  if (!used) return undefined
  let id = local
  while (!authored.has(id)) id = id.slice(0, id.lastIndexOf('.'))
  const use = authored.get(id)!
  const part = used.slice(used.indexOf('|') + 1)
  const comp = c.comps.get(use.component as string)!
  const key = comp.props.find(p => {
    const end = settingEnd(c.comps, comp, p)
    return end?.id === part && end.prop.field === 'opens'
  })?.key
  return key !== undefined && use.set?.[key] !== undefined
    ? `set.${key}`
    : undefined
}

/** A path in the `on` or `tool` of a part as the use wrote it, when the use's overrides gave the part that. */
function givesOwn(
  c: Ctx,
  use: Node | undefined,
  part: string,
  path = '',
): string | undefined {
  const field = path.split('.')[0]
  if (use?.kind !== 'instance' || (field !== 'on' && field !== 'tool'))
    return undefined
  const top = c.comps.get(use.component as string)?.root.id
  const own = Object.entries(use.overrides ?? {}).filter(([, o]) => o?.[field])
  const key = (own.find(([k]) => k === (part || top)) ??
    // the top part of a use inside goes by the id of that use
    own.find(([k]) => k.startsWith(`${part || top}.`)))?.[0]
  return key && `overrides.${key}.${path}`
}

/** Map a problem found on a composed unrolled node back to the authored node (or enclosing component instance) that contributed it. */
export function addComposed(
  c: Ctx,
  t: Tree,
  authored: ReadonlyMap<string, Node>,
  tree: Node,
  w: Node,
  message: string,
  path?: string,
  code: Code = 'INVALID_NODE',
): void {
  const before = c.out.length
  const localId = t.comp && w !== tree ? w.id.slice(tree.id.length + 1) : w.id
  let id = localId
  while (!authored.has(id) && id.includes('.'))
    id = id.slice(0, id.lastIndexOf('.'))
  const resolvedPath =
    path === undefined
      ? undefined
      : id === localId
        ? path
        : `parts.${localId.slice(id.length + 1)}.${path}`
  add(
    c,
    authored.get(id) ?? w,
    message,
    (path === 'props.opens' && givesOpens(c, t, authored, tree, w)) ||
      givesOwn(c, authored.get(id), localId.slice(id.length + 1), path) ||
      resolvedPath,
    code,
  )
  c.site?.own?.(c.out, before, t.origRoot ?? t.root)
}

/** The trees with every component after the ones it uses and before the pages, so a component's own problem is told on it before any use is judged. */
export function innerFirst(c: Ctx, trees: Tree[]): Tree[] {
  const out = new Set<Tree>()
  const seen = new Set<Tree>()
  const visit = (t: Tree) => {
    if (seen.has(t)) return
    seen.add(t)
    for (const { w } of t.entries) {
      const used =
        w.kind === 'instance'
          ? c.compTrees.get(w.component as string)
          : undefined
      if (used) visit(used)
    }
    out.add(t)
  }
  for (const t of trees) if (t.comp) visit(t)
  return [...out, ...trees.filter(t => !t.comp)]
}

/**
 * Where a composed node sits: `local`, its id in the tree judged, and its names (`<component id>|<part id>`) in a list of problems already told,
 * as the part of the component a use brought it from (`used`) and as a part of the component judged (`own`).
 */
export function placeOf(
  c: Ctx,
  t: Tree,
  authored: ReadonlyMap<string, Node>,
  tree: Node,
  w: Node,
): { local: string; used?: string; own?: string } {
  const local = t.comp && w !== tree ? w.id.slice(tree.id.length + 1) : w.id
  let id = local
  while (!authored.has(id) && id.includes('.'))
    id = id.slice(0, id.lastIndexOf('.'))
  const owner = authored.get(id)
  const comp =
    owner?.kind === 'instance'
      ? c.comps.get(owner.component as string)
      : undefined
  return {
    local,
    used:
      comp &&
      `${comp.id}|${local === id ? comp.root.id : local.slice(id.length + 1)}`,
    own: t.comp && `${t.comp.id}|${local}`,
  }
}

/** Whether a problem of a composed node was told on the component it came from. Either way it is marked on the component judged, so a use of that one does not tell it again. */
export function toldBefore(
  told: Set<string>,
  at: { used?: string; own?: string },
): boolean {
  const hit = [at.used, at.own].some(k => k !== undefined && told.has(k))
  if (at.own) told.add(at.own)
  return hit
}
