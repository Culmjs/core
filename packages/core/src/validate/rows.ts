import type { Component, Node, Problem } from '../document/index.ts'
import { ROW_FILLED } from '../document/kinds.ts'
import { isObj } from '../document/rules.ts'
import { openingPlan } from '../document/openingPlan.ts'
import { templateIndex } from '../document/tree.ts'
import { partsOf } from './components.ts'
import { TOGGLE } from './surface.ts'
import {
  add,
  addComposed,
  specOf,
  type Ctx,
  type Tree,
  type Which,
} from './common.ts'

/**
 * What a published page cannot honour, refused at the edit rather than dropped when it is written. Site-only (`SITE`), so these sentences
 * never reach a surface's client (but for the menu toggle's, which a surface refuses in the same words, `surface.toggle`): a top block's show condition, a menu's `toggle` where the menu does not fold on phone, and what a live list's row, which the page script copies and fills, cannot realise.
 */
const UC = 'UNSUPPORTED_CAPABILITY'
const WHO: Record<Which, string> = {
  page: "This page's top block",
  header: "The header's top block",
  footer: "The footer's top block",
  component: "The component's top block",
}
const fromItem = (r: unknown) => isObj(r) && r.from === 'item'
const fromValue = (r: unknown) => isObj(r) && r.from === 'value'
const runsHave = (runs: unknown, fn: (r: Record<string, unknown>) => boolean) =>
  Array.isArray(runs) && runs.some(r => isObj(r) && fn(r))
const hasRunValue = (v: unknown) =>
  runsHave(v, r => fromValue(r.bind) || fromValue(r.bindHref))
const hasPatchInterest = (patch: unknown): boolean =>
  isObj(patch) &&
  Object.values(patch).some(
    o =>
      isObj(o) &&
      isObj(o.props) &&
      (o.props.toggle !== undefined ||
        o.props.level === 'code' ||
        hasRunValue(o.props.runs)),
  )
const hasNodeInterest = (w: Node): boolean => {
  if (w.live !== undefined && w.repeat !== undefined) return true
  const p = isObj(w.props) ? w.props : {}
  if (w.kind === 'menu' && p.toggle !== undefined) return true
  if (hasRunValue(p.runs)) return true
  if (isObj(w.bind) && Object.values(w.bind).some(fromValue)) return true
  return (
    w.kind === 'instance' &&
    (hasPatchInterest(w.overrides) ||
      (isObj(w.set) && Object.values(w.set).some(hasRunValue)))
  )
}
const defaultValues = (comp: Component): Record<string, unknown> => {
  const values: Record<string, unknown> = {}
  for (const p of Array.isArray(comp.props) ? comp.props : []) {
    if (!isObj(p) || typeof p.key !== 'string') continue
    values[p.key] =
      p.type === 'choice'
        ? (p.default ?? (Array.isArray(p.options) ? p.options[0] : undefined))
        : p.default
  }
  return values
}
const liveRowParts = (root: Node): Set<Node> => {
  const out = new Set<Node>()
  const walkRow = (w: Node, row: boolean) => {
    if (row) out.add(w)
    const tpl =
      w.live !== undefined && w.repeat !== undefined
        ? w.children?.[templateIndex(w)]
        : undefined
    for (const k of w.children ?? []) walkRow(k, row || k === tpl)
  }
  walkRow(root, false)
  return out
}
const ROW_CONDITION =
  'This block has a show condition on a field of the row, but a live list copies every row without judging it, so the condition would be ignored. Remove the condition and let the source return only the rows that should show.'
const ROW_CODE =
  'This code block shows a field of the row, but a live list writes row fields into paragraph text only, so the code would stay empty. Use a paragraph for the field.'
const ROW_STATE =
  'A live list copies its row after the page scripts have run, so a row cannot hold its own state. Move the state to a block outside the list.'
/** The trigger verbs of `data-s-on` that the list tools do not own (a list action in a row is refused by `checkComposedLive`). */
const WIRED_ONCE = [
  'set',
  'toggle',
  'step',
  'goTo',
  'scrollTo',
  'open',
  'close',
  'play',
  'pause',
]
const ROW_OPENING =
  'Its transition opening would play again each time the list reloads, because a live list draws its rows anew: remove opening, or move the block out of the list.'
const rowTrigger = (verb: string) =>
  `A live list copies its row after the page scripts have run, so a trigger in a row (${verb}) would never run. Move the control outside the list, or use the row's link for navigation.`
const rowBind = (k: string) =>
  `This block binds "${k}" to a field of the row, but a live list fills only a button's label and link, an image's source and the words of a paragraph, so "${k}" would stay empty. Remove the binding and write "${k}" on the block instead.`
const valueBind = (k: string) =>
  `This block reads a site value into "${k}", but the page sets it once when it loads and never updates it. Bind the words of a paragraph instead, which the page keeps current, or remove the binding.`

/** The tree root each problem of `checkTree` came from, so a refusal can name the operation on that tree when two trees share a local id. */
const roots = new WeakMap<Problem, Node>()
export const own = (out: Problem[], from: number, root: Node): void =>
  out.slice(from).forEach(p => roots.set(p, root))
export const ownerOf = (p: Problem): Node | undefined => roots.get(p)

export function checkComposedRows(
  c: Ctx,
  trees: Tree[],
  composed: (t: Tree) => { tree: Node; over: boolean },
): void {
  // Check components bottom-up before pages so a defect owned by a component master or variant is reported once on the component.
  const compOrder: Tree[] = []
  const seenComp = new Set<Tree>()
  const visitComp = (t: Tree) => {
    if (seenComp.has(t)) return
    seenComp.add(t)
    for (const { w } of t.entries)
      if (w.kind === 'instance' && typeof w.component === 'string') {
        const used = c.compTrees.get(w.component)
        if (used) visitComp(used)
      }
    compOrder.push(t)
  }
  for (const t of trees) if (t.comp) visitComp(t)
  const ordered = [...compOrder, ...trees.filter(t => !t.comp)]

  // Recursive gate: compose a tree only when it, or a component it uses, holds a live list, menu toggle, or value binding.
  const memo = new Map<Tree, boolean>()
  const needs = (t: Tree): boolean => {
    if (!memo.has(t)) {
      memo.set(t, false)
      memo.set(
        t,
        (t.comp?.variants.some(v => isObj(v) && hasPatchInterest(v.patch)) ??
          false) ||
          (Array.isArray(t.comp?.props) &&
            t.comp.props.some(p => isObj(p) && hasRunValue(p.default))) ||
          t.entries.some(({ w }) => {
            if (hasNodeInterest(w)) return true
            const used =
              w.kind === 'instance' && typeof w.component === 'string'
                ? c.compTrees.get(w.component)
                : undefined
            return used !== undefined && needs(used)
          }),
      )
    }
    return memo.get(t)!
  }

  // Issues already reported on a component's own tree or variant (`<compId>|<localPartId>|<tag>`), so plain uses don't repeat them.
  const compIssues = new Set<string>()

  for (const t of ordered) {
    const before = c.out.length
    try {
      const r = t.root
      const top =
        r.showIf !== undefined || r.showIfAny !== undefined
          ? r
          : r.kind === 'instance'
            ? (() => {
                const x = composed(t)
                return x.over ? r : x.tree
              })()
            : r
      if (top.showIf !== undefined || top.showIfAny !== undefined)
        add(
          c,
          r,
          `${WHO[t.which]} has a show condition, but a top block cannot hide itself, so the condition would be ignored and the content would still be published. Remove the condition from this block, put the content inside one new block, and put the condition on that new block.`,
          top.showIf !== undefined ? 'showIf' : 'showIfAny',
          UC,
        )

      // a value on a prop only a text run keeps current is frozen at its initial: a use's prop is judged by the part it fills
      const reportedValue = new Set<string>()
      for (const { w } of t.entries)
        for (const [k, ref] of Object.entries(isObj(w.bind) ? w.bind : {})) {
          if (!fromValue(ref)) continue
          const comp =
            w.kind === 'instance'
              ? c.comps.get(w.component as string)
              : undefined
          const p = comp
            ? (comp.props as unknown[]).filter(isObj).find(x => x.key === k)
            : undefined
          const part =
            comp && p && typeof p.part === 'string'
              ? partsOf(c, comp).get(p.part)
              : undefined
          if (
            w.kind !== 'instance' ||
            (p &&
              p.field !== 'hidden' &&
              (p.field !== 'text' || part?.props?.level === 'code'))
          ) {
            add(c, w, valueBind(k), `bind.${k}`, UC)
            if (comp && p && typeof p.part === 'string') {
              const instId =
                t.comp && w !== t.root ? `${t.root.id}.${w.id}` : w.id
              const cid =
                p.part === comp.root.id ? instId : `${instId}.${p.part}`
              if (p.field === 'text') reportedValue.add(`code:${cid}`)
              else if (p.field === 'link' && typeof p.run === 'number')
                reportedValue.add(`link:${cid}:${p.run}`)
            }
          }
        }

      // Non-default variants of a component are not active in its default composed tree, so inspect their patches directly.
      if (t.comp && Array.isArray(t.comp.variants) && t.comp.variants.length) {
        const comp = t.comp
        const vals = defaultValues(comp)
        const parts = partsOf(c, comp)
        const inRow = liveRowParts(t.root)
        const defRuns = new Map<string, unknown>()
        for (const p of Array.isArray(comp.props) ? comp.props : [])
          if (
            isObj(p) &&
            typeof p.part === 'string' &&
            p.field === 'text' &&
            p.run === undefined &&
            (Array.isArray(p.default) || typeof p.default === 'string')
          )
            defRuns.set(
              p.part,
              Array.isArray(p.default) ? p.default : [{ text: p.default }],
            )
        comp.variants.forEach((v, vi) => {
          if (!isObj(v) || !isObj(v.patch)) return
          const active =
            isObj(v.when) &&
            Object.entries(v.when).every(([k, val]) => vals[k] === val)
          if (active) return
          for (const [partId, o] of Object.entries(v.patch)) {
            const part = parts.get(partId)
            if (!part || !isObj(o) || !isObj(o.props)) continue
            const rawProps = isObj(part.props) ? part.props : {}
            const bp: Record<string, unknown> = defRuns.has(partId)
              ? { ...rawProps, runs: defRuns.get(partId) }
              : rawProps
            const op = o.props
            const mp: Record<string, unknown> = { ...bp, ...op }
            const at = `variants.${vi}.patch.${partId.slice(0, 40)}`
            if (
              part.kind === 'menu' &&
              mp.toggle !== undefined &&
              mp.foldOn !== 'phone' &&
              !(bp.toggle !== undefined && bp.foldOn !== 'phone')
            ) {
              add(c, t.root, TOGGLE, `${at}.props.toggle`, UC)
              compIssues.add(`${comp.id}|${partId}|toggle`)
            }
            if (
              op.runs !== undefined &&
              runsHave(op.runs, x => fromValue(x.bindHref))
            ) {
              add(c, t.root, valueBind('link'), `${at}.props.runs`, UC)
              compIssues.add(`${comp.id}|${partId}|val-href`)
            }
            if (
              mp.level === 'code' &&
              runsHave(mp.runs, x => fromValue(x.bind)) &&
              !(
                bp.level === 'code' && runsHave(bp.runs, x => fromValue(x.bind))
              )
            ) {
              add(c, t.root, valueBind('text'), `${at}.props.runs`, UC)
              compIssues.add(`${comp.id}|${partId}|val-code`)
            }
            if (
              inRow.has(part) &&
              mp.level === 'code' &&
              runsHave(
                mp.runs,
                x => fromItem(x.bind) || fromItem(x.bindHref),
              ) &&
              !(
                bp.level === 'code' &&
                runsHave(bp.runs, x => fromItem(x.bind) || fromItem(x.bindHref))
              )
            ) {
              add(c, t.root, ROW_CODE, `${at}.props.runs`, UC)
              compIssues.add(`${comp.id}|${partId}|row-code`)
            }
          }
        })
      }

      if (!needs(t)) continue
      let tree = t.root
      if (t.comp || t.entries.some(e => e.w.kind === 'instance')) {
        const x = composed(t)
        if (x.over) continue
        tree = x.tree
      }
      const authored = new Map(t.entries.map(e => [e.w.id, e.w]))
      const say = (w: Node, message: string, path: string, tag: string) => {
        const localId =
          t.comp && w !== tree ? w.id.slice(tree.id.length + 1) : w.id
        let ownerId = localId
        while (!authored.has(ownerId) && ownerId.includes('.'))
          ownerId = ownerId.slice(0, ownerId.lastIndexOf('.'))
        const owner = authored.get(ownerId)
        if (owner?.kind === 'instance' && typeof owner.component === 'string') {
          const comp = c.comps.get(owner.component)
          if (comp) {
            const partId =
              localId === ownerId
                ? comp.root.id
                : localId.slice(ownerId.length + 1)
            if (compIssues.has(`${comp.id}|${partId}|${tag}`)) {
              if (t.comp) compIssues.add(`${t.comp.id}|${localId}|${tag}`)
              return
            }
          }
        }
        if (t.comp) compIssues.add(`${t.comp.id}|${localId}|${tag}`)
        if (tree === t.root) add(c, w, message, path, UC)
        else addComposed(c, t, authored, tree, w, message, path, UC)
      }
      const go = (w: Node, row: boolean) => {
        const p = isObj(w.props) ? w.props : {}
        // the compiler draws the toggle glyph only on a menu that folds on phone
        if (w.kind === 'menu' && p.toggle !== undefined && p.foldOn !== 'phone')
          say(w, TOGGLE, 'props.toggle', 'toggle')
        if (Array.isArray(p.runs))
          (p.runs as unknown[]).forEach((x, ri) => {
            if (!isObj(x)) return
            if (fromValue(x.bindHref)) {
              if (!reportedValue.has(`link:${w.id}:${ri}`))
                say(w, valueBind('link'), 'props.runs', 'val-href')
            } else if (
              p.level === 'code' &&
              fromValue(x.bind) &&
              !reportedValue.has(`code:${w.id}`)
            )
              say(w, valueBind('text'), 'props.runs', 'val-code')
          })
        if (row) {
          if (fromItem(w.showIf)) say(w, ROW_CONDITION, 'showIf', 'row-showIf')
          if (Array.isArray(w.showIfAny))
            w.showIfAny.forEach((x, i) => {
              if (fromItem(x))
                say(w, ROW_CONDITION, `showIfAny.${i}`, `row-showIfAny.${i}`)
            })
          for (const [k, x] of Object.entries(isObj(w.bind) ? w.bind : {}))
            if (
              fromItem(x) &&
              !(
                Object.hasOwn(ROW_FILLED, w.kind) &&
                ROW_FILLED[w.kind]!.includes(k)
              )
            )
              say(w, rowBind(k), `bind.${k}`, `row-bind.${k}`)
          if (
            p.level === 'code' &&
            runsHave(p.runs, x => fromItem(x.bind) || fromItem(x.bindHref))
          )
            say(w, ROW_CODE, 'props.runs', 'row-code')
          if (Array.isArray(w.state) && w.state.length)
            say(w, ROW_STATE, 'state', 'row-state')
          // a block a state shows is drawn anew with each load, and a block that is new starts from its starting rule; a details has none, and a layer opens only when told to
          const spec = specOf(c, w.kind)
          const play = spec
            ? openingPlan(w.kind, w.props, w.style, spec.styles, c.centre)
            : undefined
          if (play?.plays && !play.layer && w.kind !== 'details')
            say(w, ROW_OPENING, 'style.base.transition', 'row-opening')
          if (Array.isArray(w.on))
            w.on.forEach((x, i) => {
              const d = isObj(x) ? x.do : undefined
              // what the states script wires once at load; value, clear and load go to the live script, which scans each copy
              const verb = isObj(d) ? WIRED_ONCE.find(v => v in d) : undefined
              if (verb) say(w, rowTrigger(verb), `on.${i}`, `row-on.${i}`)
            })
        }
        const list = w.live !== undefined && w.repeat !== undefined
        const tpl = list ? w.children?.[templateIndex(w)] : undefined
        for (const k of w.children ?? []) go(k, row || k === tpl)
      }
      go(tree, false)
    } finally {
      c.site?.own?.(c.out, before, t.origRoot ?? t.root)
    }
  }
}
