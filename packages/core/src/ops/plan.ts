import { chromeRoots } from '../document/languages.ts'
import { madeFromRow } from '../document/each.ts'
import { canonicalJson } from '../document/hash.ts'
import type {
  Problem,
  SiteDocument,
  SurfaceProfile,
} from '../document/index.ts'
import { isObj } from '../document/rules.ts'
import { hasAddress } from '../document/sections.ts'
import { find, motionsOf, stepRefs, walk } from '../document/tree.ts'
import type { Registry } from '../registry/index.ts'
import type { SiteChecks } from '../validate/common.ts'
import type { FormStep } from '../validate/conditioned.ts'
import { SITE } from '../validate/siteChecks.ts'
import { checkedCore } from '../validate/validate.ts'
import { droppedRequired } from '../validate/required.ts'
import { aliasStyles } from './aliases.ts'
import * as blocks from './blocks.ts'
import * as components from './components.ts'
import { affected, diffAll } from './diff.ts'
import * as nodes from './nodes.ts'
import * as site from './site.ts'
import { trees } from './trees.ts'
import {
  refuse,
  why,
  type Allow,
  type ChangeRequest,
  type Note,
  type Op,
  type OpFn,
  type PlanResult,
  type SurfaceOp,
  type SurfaceRequest,
  type TreeRef,
} from './types.ts'

export { why }

/** The longest text a veto's message, rule, node id or path may have in the refusal that carries it. */
const VETO_TEXT = 500
/** Most entries copied from a veto's `allowed`. */
const VETO_ALLOWED = 50
/**
 * The refusal an `allow` result becomes: POLICY_VIOLATION, with the veto's `message`, `rule`, `nodeId` and `path` when they are text
 * (cut at 500 characters; a cut message ends with an ellipsis) and its `allowed` when it is a list of texts (the first 50). Any other field, any value of the wrong type
 * and a result that cannot be read are left out; the message is then "Not allowed.". Never throws, so a hostile `allow` is still a
 * policy refusal.
 */
export function vetoProblem(veto: unknown): Problem {
  const out: Problem = { code: 'POLICY_VIOLATION', message: 'Not allowed.' }
  try {
    if (!isObj(veto)) return out
    const text = (v: unknown) =>
      typeof v === 'string' ? v.slice(0, VETO_TEXT) : undefined
    const { message, rule, nodeId, path, allowed } = veto
    // a cut message ends with an ellipsis, so the cut shows
    out.message =
      (typeof message === 'string' && message.length > VETO_TEXT
        ? `${message.slice(0, VETO_TEXT - 1)}\u2026`
        : text(message)) || out.message
    const keep = { rule: text(rule), nodeId: text(nodeId), path: text(path) }
    for (const [k, v] of Object.entries(keep))
      if (v !== undefined) (out as Record<string, unknown>)[k] = v
    if (Array.isArray(allowed) && allowed.every(a => typeof a === 'string'))
      out.allowed = allowed
        .slice(0, VETO_ALLOWED)
        .map(a => a.slice(0, VETO_TEXT))
  } catch {
    // a getter that throws: keep what was read
  }
  return out
}

export const MAX_OPS = 200
export const MAX_REQUEST_CHARS = 1_000_000

const TABLE: { [K in Op['op']]: OpFn<K> } = {
  add: nodes.add,
  remove: nodes.remove,
  replace: nodes.replace,
  move: nodes.move,
  setProps: nodes.setProps,
  setText: nodes.setText,
  setStyle: nodes.setStyle,
  setHidden: nodes.setHidden,
  setSlot: nodes.setSlot,
  setRequired: nodes.setRequired,
  bindData: nodes.bindData,
  setStates: nodes.setStates,
  setMotion: nodes.setMotion,
  setLive: nodes.setLive,
  insertBlock: blocks.insertBlock,
  setBlockSetting: blocks.setBlockSetting,
  updateBlock: blocks.updateBlock,
  makeComponent: components.makeComponent,
  setInstance: components.setInstance,
  detach: components.detach,
  removeComponent: components.removeComponent,
  addPage: site.addPage,
  removePage: site.removePage,
  setPage: site.setPage,
  movePage: site.movePage,
  setSite: site.setSite,
  setLook: site.setLook,
  setSiteStyles: site.setSiteStyles,
  setFonts: site.setFonts,
  addCustomEffect: site.addCustomEffect,
  setBackends: site.setBackends,
  setOrigins: site.setOrigins,
  setValues: site.setValues,
  setLiveSources: site.setLiveSources,
  setGrants: site.setGrants,
  setAgents: site.setAgents,
  setTool: nodes.setTool,
  setActs: nodes.setActs,
}
/** The only operations `plan` accepts with a surface profile. `setAction` and `reset` are held here, so the site's table and names stay as they are. */
const SURFACE_TABLE = {
  add: nodes.add,
  setProps: nodes.setProps,
  setText: nodes.setText,
  setStyle: nodes.setStyle,
  move: nodes.move,
  remove: nodes.remove,
  setAction: nodes.setAction,
  insertBlock: blocks.insertBlock,
  setBlockSetting: blocks.setBlockSetting,
  replace: nodes.replace,
  setStates: nodes.setStates,
  bindData: nodes.bindData,
  reset: nodes.reset,
} satisfies Record<SurfaceOp['op'], unknown>
/** The operation names in the order of the spec's table. */
export const OP_NAMES: readonly Op['op'][] = [
  'add', 'remove', 'replace', 'move', 'setProps', 'setText', 'setStyle', 'setHidden', 'setSlot', 'setRequired',
  'bindData', 'setStates', 'setMotion',
  'insertBlock', 'setBlockSetting', 'updateBlock',
  'makeComponent', 'setInstance', 'detach', 'removeComponent',
  'addPage', 'removePage', 'setPage', 'movePage', 'setSite', 'setLook', 'setSiteStyles', 'setFonts',
  'addCustomEffect', 'setBackends', 'setOrigins', 'setValues', 'setLiveSources', 'setLive', 'setGrants',
  'setAgents', 'setTool', 'setActs',
] // prettier-ignore

const fail = (
  problems: Problem[],
  op?: number,
): Extract<PlanResult, { ok: false }> => ({
  ok: false,
  problems: op === undefined ? problems : problems.map(p => ({ ...p, op })),
})
const bad = (message: string, more: Partial<Problem> = {}) =>
  fail(refuse('INVALID_OPERATION', message, more).problems)

/** Every `{ page: slug }` link inside a props object (`link`, `viewAll`, `runs[].link`). */
function propLinks(props: unknown, take: (l: unknown) => void): void {
  if (!isObj(props)) return
  take(props.link)
  take(props.viewAll)
  if (Array.isArray(props.runs))
    for (const r of props.runs) if (isObj(r)) take(r.link)
}
/** Every `{ page: slug }` link in a component property value (`{ page }` or `Run[]`). */
function valueLinks(v: unknown, take: (l: unknown) => void): void {
  take(v)
  if (Array.isArray(v)) for (const r of v) if (isObj(r)) take(r.link)
}
/** Every `{ page: slug }` link of a node, as slugs: props, run links, trigger `goTo`, and an instance's `set` and `overrides`. */
function pageLinks(n: unknown): string[] {
  const out: string[] = []
  const take = (l: unknown) => {
    if (isObj(l) && typeof l.page === 'string') out.push(l.page)
  }
  if (!isObj(n)) return out
  propLinks(n.props, take)
  const goes = (on: unknown) => {
    if (Array.isArray(on))
      for (const t of on) if (isObj(t) && isObj(t.do)) take(t.do.goTo)
  }
  goes(n.on)
  if (n.kind === 'instance') {
    if (isObj(n.set)) for (const v of Object.values(n.set)) valueLinks(v, take)
    if (isObj(n.overrides))
      for (const o of Object.values(n.overrides))
        if (isObj(o)) {
          propLinks(o.props, take)
          goes(o.on)
        }
  }
  return out
}
/** `id slug` of every page link in the document, in document order, with whether a page is at the slug (the rule of `href`). */
function linkRows(doc: SiteDocument) {
  const open = new Set(doc.pages.filter(hasAddress).map(p => p.slug))
  const live = {
    has: (slug: string) => open.has(slug) || madeFromRow(doc.pages, slug),
  }
  const rows: { id: string; slug: string; live: boolean }[] = []
  const addLink = (id: string, l: unknown) => {
    if (isObj(l) && typeof l.page === 'string')
      rows.push({ id, slug: l.page, live: live.has(l.page) })
  }
  for (const root of new Set([
    ...trees(doc).map(t => t.root),
    ...chromeRoots(doc),
  ]))
    walk(root, n => {
      for (const slug of pageLinks(n))
        rows.push({ id: n.id, slug, live: live.has(slug) })
    })
  for (const comp of doc.components) {
    for (const p of Array.isArray(comp.props) ? comp.props : [])
      if (isObj(p) && p.default !== undefined)
        valueLinks(p.default, l =>
          addLink(typeof p.part === 'string' ? p.part : comp.root.id, l),
        )
    for (const v of Array.isArray(comp.variants) ? comp.variants : [])
      if (isObj(v) && isObj(v.patch))
        for (const [partId, o] of Object.entries(v.patch))
          if (isObj(o)) propLinks(o.props, l => addLink(partId, l))
  }
  return rows
}
function brokenLinks(before: SiteDocument, after: SiteDocument): Note[] {
  const dead = new Set(
    linkRows(before)
      .filter(r => !r.live)
      .map(r => `${r.id}\0${r.slug}`),
  )
  const ids = [
    ...new Set(
      linkRows(after)
        .filter(r => !r.live && !dead.has(`${r.id}\0${r.slug}`))
        .map(r => r.id),
    ),
  ]
  return ids.length
    ? [
        {
          kind: 'info',
          ids,
          text: `These links now lead to no page: ${ids.join(', ')}.`,
        },
      ]
    : []
}

/** A page without `lang` is in the first language of the site, so another first one changes it. Read of the whole batch: a page that got its own `lang` in it stays. */
function movedPages(before: SiteDocument, after: SiteDocument): Note[] {
  const [was, now] = [before, after].map(d => d.languages?.[0]?.code)
  if (was === undefined || was === (now ?? 'en')) return []
  const had = new Set(
    before.pages.filter(p => p.lang === undefined).map(p => p.id),
  )
  const n = after.pages.filter(
    p => p.lang === undefined && had.has(p.id),
  ).length
  const keep = after.languages?.some(l => l.code === was)
  return n
    ? [
        {
          kind: 'info',
          ids: [],
          text: `The first language is now "${now ?? 'en'}", not "${was}", and that changes the language of ${n} ${n === 1 ? 'page' : 'pages'} without "lang".${keep ? ` To keep a page as it was, send setPage with lang "${was}".` : ''}`,
        },
      ]
    : []
}
/** What the batch as a whole did that no operation says of itself. */
const siteNotes = (before: SiteDocument, after: SiteDocument) => [
  ...movedPages(before, after),
  ...brokenLinks(before, after),
]

const refKey = (tree: TreeRef, id: string) =>
  `${typeof tree === 'string' ? tree : 'page' in tree ? `p:${tree.page}` : `c:${tree.component}`}:${id}`

/** Every node: tree and id, the id alone, and its `required` value (undefined when it has none). */
function requiredValues(doc: SiteDocument) {
  const out: [key: string, id: string, value: unknown][] = []
  for (const { tree, root } of trees(doc))
    walk(root, n => void out.push([refKey(tree, n.id), n.id, n.required]))
  return out
}

/** Project edits for id allocation and subsequent lookups. Intermediate references
 * may still be unresolved. Only plan/apply check a publishable batch boundary. */
function runOps(
  ops: Partial<typeof TABLE>,
  doc: SiteDocument,
  registry: Registry,
  request: ChangeRequest | SurfaceRequest,
  allow?: Allow,
  surface?: SurfaceProfile,
) {
  const ctx = surface ? { surface: true } : undefined
  const table = ops as unknown as Record<string, OpFn<Op['op']>>
  let i: number | undefined
  try {
    if (!isObj(request) || !Array.isArray(request.ops))
      return bad('ops must be a list.', { path: 'ops' })
    const { ops, key: idemKey, baseRevision } = request
    if (typeof idemKey !== 'string' || !idemKey || idemKey.length > 200)
      return bad('key must be a text of 1 to 200 characters.', { path: 'key' })
    if (!Number.isInteger(baseRevision))
      return bad('baseRevision must be a whole number.', {
        path: 'baseRevision',
      })
    if (ops.length === 0)
      return bad('ops must hold at least one operation.', { path: 'ops' })
    if (ops.length > MAX_OPS)
      return fail(
        refuse(
          'RESOURCE_LIMIT_EXCEEDED',
          `At most ${MAX_OPS} operations in one batch.`,
          { path: 'ops' },
        ).problems,
      )
    let size: number
    try {
      size = canonicalJson({ key: idemKey, baseRevision, ops }).length
    } catch {
      // Something in the request cannot be written as JSON (a cycle, a BigInt): name the first operation that cannot, if one does.
      const k = ops.findIndex(o => {
        try {
          canonicalJson(o)
          return false
        } catch {
          return true
        }
      })
      return fail(
        refuse('INVALID_OPERATION', 'The request cannot be written as JSON.', {
          path: 'ops',
        }).problems,
        k < 0 ? undefined : k,
      )
    }
    if (size > MAX_REQUEST_CHARS)
      return fail(
        refuse(
          'RESOURCE_LIMIT_EXCEEDED',
          `A request holds at most ${MAX_REQUEST_CHARS} characters.`,
        ).problems,
      )

    let work = doc
    // The operations' own created and changed lists serve one purpose here: the index of the operation to blame for a validation problem.
    const last = new Map<string, number>() // tree:id -> index of the last operation that created, changed or removed it
    const lastById = new Map<string, number>()
    const motion = new Map<string, number>()
    const motionById = new Map<string, number>()
    const notes: Note[] = []
    const steps: FormStep[] = []
    const given = surface
      ? new Map(requiredValues(doc).map(([k, , v]) => [k, v]))
      : undefined
    for (i = 0; i < ops.length; i++) {
      const op: unknown = ops[i]
      const fn =
        isObj(op) && typeof op.op === 'string' && Object.hasOwn(table, op.op)
          ? table[op.op]
          : undefined
      if (!isObj(op) || !fn)
        return fail(
          refuse(
            'INVALID_OPERATION',
            !isObj(op)
              ? 'An operation must be an object.'
              : typeof op.op === 'string'
                ? `Unknown operation "${op.op}".`
                : 'An operation needs "op", the name of the operation.',
            {
              path: 'op',
              allowed: surface ? Object.keys(SURFACE_TABLE) : OP_NAMES,
            },
          ).problems,
          i,
        )
      // a piece's own tree is closed to a surface
      if (surface && isObj(op.tree) && 'component' in op.tree)
        return fail(
          refuse(
            'POLICY_VIOLATION',
            "A surface cannot change a piece's own tree.",
            { path: 'tree', rule: 'surface.piece' },
          ).problems,
          i,
        )
      let veto: Problem | undefined
      try {
        veto = allow?.(op as Op, work)
      } catch (e) {
        veto = {
          code: 'POLICY_VIOLATION',
          message: `allow failed: ${why(e)}`,
          rule: 'allow',
        }
      }
      if (veto) return fail([vetoProblem(veto)], i)
      const r = fn(work, registry, op as Op, ctx)
      if (!r.ok) return fail(r.problems, i)
      steps.push({ op: op.op as string, from: work, to: r.doc })
      work = r.doc
      // In a surface only the product marks: no value may differ from the input document's. A node that is gone is `lostRequired`'s.
      const marked =
        given && requiredValues(work).find(([k, , v]) => given.get(k) !== v)
      if (marked) return fail(nodes.markRefusal(marked[1]).problems, i)
      for (const c of [...r.created, ...r.changed]) {
        last.set(refKey(c.tree, c.id), i)
        lastById.set(c.id, i)
      }
      for (const c of r.created) {
        motion.set(refKey(c.tree, c.id), i)
        motionById.set(c.id, i)
      }
      if (op.op === 'setMotion' && typeof op.id === 'string') {
        const tree = (op as { tree?: TreeRef }).tree
        if (tree) motion.set(refKey(tree, op.id), i)
        motionById.set(op.id, i)
      }
      if (op.op === 'remove' && typeof op.id === 'string') {
        const tree = (op as { tree?: TreeRef }).tree
        if (tree) last.set(refKey(tree, op.id), i)
        lastById.set(op.id, i)
      }
      if (r.notes) notes.push(...r.notes)
    }
    return {
      ok: true as const,
      doc: work,
      last,
      lastById,
      motion,
      motionById,
      notes,
      steps,
    }
  } catch (e) {
    return fail(refuse('INVALID_OPERATION', why(e)).problems, i)
  }
}

export function projectOps(
  doc: SiteDocument,
  registry: Registry,
  request: ChangeRequest,
):
  | { ok: true; doc: SiteDocument; notes: Note[] }
  | Extract<PlanResult, { ok: false }> {
  const r = runOps(TABLE, doc, registry, request)
  return r.ok ? { ok: true, doc: r.doc, notes: r.notes } : r
}

/** What a batch made and changed, as the diff reports it, so the two cannot disagree. */
const changesOf = (doc: SiteDocument, work: SiteDocument) => {
  const d = diffAll(doc, work)
  return { ...affected(d), pages: d.pages }
}

/** Validate the actual final projection, then diff it. Touches no store. With `surface`, the batch is for a runtime surface; the site's own checks still run. */
export function plan(
  doc: SiteDocument,
  registry: Registry,
  request: ChangeRequest | SurfaceRequest,
  allow?: Allow,
  surface?: SurfaceProfile,
): PlanResult {
  return planWith(
    surface ? SURFACE_TABLE : TABLE,
    SITE,
    site.droppedValue,
    siteNotes,
    changesOf,
    doc,
    registry,
    request,
    allow,
    surface,
  )
}

/** A plan made just before the `apply` of the same batch: what it was made from, and what its check found, which the compile of `plan.doc` takes. */
export type Ahead = {
  from: SiteDocument
  /** The operations as `canonicalJson` writes them. */
  ops: string
  plan: Extract<PlanResult, { ok: true }>
  checked: ReturnType<typeof checkedCore>
}

/** Whether two values are written as the same JSON text, the order of the keys included. */
export const sameText = (a: unknown, b: unknown): boolean => {
  if (Object.is(a, b)) return true
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const [x, y] = [Object.keys(a), Object.keys(b)]
  return (
    x.length === y.length &&
    x.every(
      (k, i) =>
        k === y[i] &&
        sameText(
          (a as Record<string, unknown>)[k],
          (b as Record<string, unknown>)[k],
        ),
    )
  )
}

/**
 * `plan` for a caller that plans one batch twice: to say what is wrong with it, and then in `apply`. `told` gets the first plan when it
 * stands; given as `ahead` to the second, it saves the check of the document and the diff, and nothing else: the operations run again and
 * `allow` is asked again, and only a result that is the same text, from the same document and operations, takes the answer.
 */
export function planTwice(
  doc: SiteDocument,
  registry: Registry,
  request: ChangeRequest,
  allow: Allow | undefined,
  { ahead, told }: { ahead?: Ahead; told?: (made: Ahead) => void },
): PlanResult {
  let checked: Ahead['checked'] | undefined
  const p = planWith(
    TABLE,
    SITE,
    site.droppedValue,
    siteNotes,
    changesOf,
    doc,
    registry,
    request,
    allow,
    undefined,
    {
      known: work =>
        ahead?.from === doc &&
        ahead.ops === canonicalJson(request.ops) &&
        sameText(work, ahead.plan.doc)
          ? ahead.plan
          : undefined,
      told: c => (checked = c),
    },
  )
  if (p.ok && checked && told)
    told({ from: doc, ops: canonicalJson(request.ops), plan: p, checked })
  return p
}

/** `plan` for a runtime surface, without the site's operations and checks and the diff, so the surface client leaves them out: a surface compares what it draws. `passes` is told the result and says whether it needs no check. */
export function planSurface(
  doc: SiteDocument,
  registry: Registry,
  request: SurfaceRequest,
  allow: Allow | undefined,
  profile: SurfaceProfile,
  passes?: (work: SiteDocument) => boolean,
): { ok: true; doc: SiteDocument } | Extract<PlanResult, { ok: false }> {
  return planWith(
    SURFACE_TABLE,
    undefined,
    undefined,
    undefined,
    undefined,
    doc,
    registry,
    request,
    allow,
    profile,
    {
      known: doc =>
        passes?.(doc)
          ? { ok: true, doc, created: [], changed: [], pages: [], notes: [] }
          : undefined,
    },
  )
}

function planWith(
  table: Partial<typeof TABLE>,
  checks: SiteChecks | undefined,
  droppedValue: typeof site.droppedValue | undefined,
  notesOf: typeof siteNotes | undefined,
  changes: typeof changesOf | undefined,
  doc: SiteDocument,
  registry: Registry,
  request: ChangeRequest | SurfaceRequest,
  allow?: Allow,
  surface?: SurfaceProfile,
  twice?: {
    known(work: SiteDocument): Ahead['plan'] | undefined
    told?(checked: Ahead['checked']): void
  },
): PlanResult {
  try {
    const r = runOps(table, doc, registry, request, allow, surface)
    if (!r.ok) return r
    const { last, lastById, motion, motionById, notes, steps } = r
    const work = aliasStyles(r.doc)
    const workTrees = trees(work)
    const blameOp = (p: Problem): number | undefined => {
      if (p.nodeId === undefined) return undefined
      const root = checks?.ownerOf?.(p)
      const match = workTrees
        .map(t => ({
          tree: t.tree,
          root: t.root,
          node: find(t.root, p.nodeId!),
        }))
        .find(x => x.node && (!root || x.root === root))
      const ownerKey = match ? refKey(match.tree, p.nodeId) : undefined
      const baseOp =
        (ownerKey !== undefined ? last.get(ownerKey) : undefined) ??
        lastById.get(p.nodeId)
      if (!p.path?.includes('motion')) return baseOp
      let opIdx =
        (ownerKey !== undefined ? motion.get(ownerKey) : undefined) ??
        motionById.get(p.nodeId) ??
        -1
      const tm = /motion\.(?:(\d+)\.)?steps\.(\d+)\.(?:target|path)/.exec(
        p.path,
      )
      const m = tm && match?.node && motionsOf(match.node)[Number(tm[1] ?? 0)]
      if (m && 'steps' in m) {
        const step = m.steps[Number(tm[2])]
        for (const [tId] of step ? stepRefs(step) : []) {
          const targetOp =
            last.get(refKey(match.tree, tId)) ?? lastById.get(tId)
          if (targetOp !== undefined) opIdx = Math.max(opIdx, targetOp)
        }
      }
      return opIdx >= 0 ? opIdx : baseOp
    }
    const known = twice?.known(work)
    if (known)
      return { ...known, notes: [...notes, ...(notesOf?.(doc, work) ?? [])] }
    // a surface cannot hold values, so no value can drop
    const dropped0 = droppedValue?.(doc, work)
    if (dropped0) return { ok: false, problems: [dropped0] }
    const checked = checkedCore(work, registry, surface, checks)
    twice?.told?.(checked)
    const first = checked.problems
    const problems =
      first.length && !surface && checks?.allProblems
        ? checks.allProblems(work, registry, {}, first).problems
        : first
    if (problems.length)
      return {
        ok: false,
        problems: problems.map(p => {
          const op = blameOp(p)
          return op === undefined ? p : { ...p, op }
        }),
      }

    // Checked once per batch: what the live page leaves out as samples depends on the whole tree, and the end state is what is published.
    // A surface refuses a required node under a condition in the document itself (`surfaceProblems`).
    const dropped =
      droppedRequired(doc, work, registry, !!surface) ??
      (surface
        ? undefined
        : checks?.conditionedRequired?.(doc, work, registry, steps))
    if (dropped) {
      const op = blameOp(dropped)
      return {
        ok: false,
        problems: [op === undefined ? dropped : { ...dropped, op }],
      }
    }

    return {
      ok: true,
      doc: work,
      ...(changes?.(doc, work) ?? { created: [], changed: [], pages: [] }),
      notes: [...notes, ...(notesOf?.(doc, work) ?? [])],
    }
  } catch (e) {
    return fail(refuse('INVALID_OPERATION', why(e)).problems)
  }
}
