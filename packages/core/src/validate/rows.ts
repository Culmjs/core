import type {
  Component,
  FontRef,
  Node,
  Override,
  Problem,
} from '../document/index.ts'
import { ROW_FILLED } from '../document/kinds.ts'
import { isObj } from '../document/rules.ts'
import { openingPlan } from '../style/openingPlan.ts'
import { templateIndex } from '../document/tree.ts'
import { partsOf } from './components.ts'
import { TOGGLE } from './surface.ts'
import { unrollInstances } from './unroll.ts'
import {
  add,
  addComposed,
  innerFirst,
  placeOf,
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
/** Whether a block of a row would play its opening again with each load. */
const replays = (c: Ctx, w: Node): boolean => {
  const spec = specOf(c, w.kind)
  const play = spec && openingPlan(w.kind, w.props, w.style, spec.styles)
  return !!play?.plays && !play.layer && w.kind !== 'details'
}
type Wrong = { tag: string; message: string; path: string }
/** What a page cannot honour of a composed block's own props and style: what an override or a look can write. `row` is whether it sits in a live list's row. */
const wrongs = (c: Ctx, w: Node, row: boolean): Wrong[] => {
  const p = isObj(w.props) ? w.props : {}
  const out: Wrong[] = []
  const say = (tag: string, message: string, path: string) =>
    void out.push({ tag, message, path })
  // the compiler draws the toggle glyph only on a menu that folds on phone
  if (w.kind === 'menu' && p.toggle !== undefined && p.foldOn !== 'phone')
    say('toggle', TOGGLE, 'props.toggle')
  if (Array.isArray(p.runs))
    (p.runs as unknown[]).forEach((x, ri) => {
      if (!isObj(x)) return
      if (fromValue(x.bindHref))
        say(`val-href.${ri}`, valueBind('link'), 'props.runs')
      else if (p.level === 'code' && fromValue(x.bind))
        say('val-code', valueBind('text'), 'props.runs')
    })
  if (!row) return out
  if (
    p.level === 'code' &&
    runsHave(p.runs, x => fromItem(x.bind) || fromItem(x.bindHref))
  )
    say('row-code', ROW_CODE, 'props.runs')
  // a block a state shows is drawn anew with each load, and a block that is new starts from its starting rule; a details has none, and a layer opens only when told to
  if (replays(c, w)) say('row-opening', ROW_OPENING, 'style.base.transition')
  return out
}
/** Whether anything a part, its looks or its properties write could be wrong (`wrongs`), so a component with nothing to judge composes no look. */
const mayBeWrong = (parts: (Node | Override)[], defaults: unknown[]) => {
  const props = parts.map(o => (isObj(o.props) ? o.props : {}))
  const runs = [...props.map(p => p.runs), ...defaults]
  return (
    props.some(p => p.toggle !== undefined) ||
    runs.some(r => runsHave(r, x => fromValue(x.bindHref))) ||
    (props.some(p => p.level === 'code') &&
      runs.some(r => runsHave(r, x => !!x.bind || !!x.bindHref))) ||
    parts.some(o => o.style?.base?.transition?.opening === true)
  )
}
/**
 * What the looks of a component make wrong in its part `partId`, by the look's index. The part is composed alone, as a page would compose it: a look is
 * judged with every look that applies beside it, and the one it is not wrong without is named. What is wrong in the component's default form is left to its own tree.
 */
const lookWrongs = (
  c: Ctx,
  comp: Component,
  partId: string,
  part: Node,
  row: boolean,
): (Wrong & { vi: number })[] => {
  const own = comp.variants.map(v => ({
    when: v.when,
    patch: Object.hasOwn(v.patch, partId) ? { [partId]: v.patch[partId]! } : {},
  }))
  const props = comp.props.filter(p => p.type === 'choice' || p.part === partId)
  if (
    !mayBeWrong(
      [part, ...own.flatMap(v => Object.values(v.patch))],
      props.map(p => p.default),
    )
  )
    return []
  const alone = { ...comp, root: { ...part, children: [] }, props }
  const env = {
    fonts: [...c.fonts] as FontRef[],
    styles: c.styles,
    kinds: c.kinds,
  }
  const memo = new Map<string, Wrong[]>()
  const judge = (set: Record<string, string>, without?: number): Wrong[] => {
    const key = JSON.stringify([set, without])
    let hit = memo.get(key)
    if (!hit) {
      const variants = own.map((v, i) =>
        i === without ? { ...v, patch: {} } : v,
      )
      const use: Node = {
        id: 'u',
        kind: 'instance',
        name: '',
        slot: {},
        component: comp.id,
        set,
      }
      hit = wrongs(c, unrollInstances(use, [{ ...alone, variants }], env), row)
      memo.set(key, hit)
    }
    return hit
  }
  const vals = defaultValues(comp)
  const applies = (when: object, values: Record<string, unknown>) =>
    Object.entries(when).every(([k, x]) => values[k] === x)
  const byDefault = new Set(judge({}).map(x => x.tag))
  const out = new Map<string, Wrong & { vi: number }>()
  for (const { when, patch } of own) {
    if (!Object.keys(patch).length) continue
    const found = judge(when).filter(x => !byDefault.has(x.tag))
    if (!found.length) continue
    const beside = own.flatMap((v, i) =>
      Object.keys(v.patch).length &&
      applies(v.when, { ...vals, ...when }) &&
      !applies(v.when, vals)
        ? [i]
        : [],
    )
    for (const x of found) {
      const vi =
        beside.find(i => !judge(when, i).some(y => y.tag === x.tag)) ??
        beside.at(-1)!
      out.set(`${vi}|${x.tag}`, { ...x, vi })
    }
  }
  return [...out.values()].sort((a, b) => a.vi - b.vi)
}
/** Whether a use binds the show-or-hide property of its component's top part. */
const bindsTop = (c: Ctx, w: Node): boolean => {
  const comp =
    w.kind === 'instance' ? c.comps.get(w.component as string) : undefined
  return (
    !!comp &&
    comp.props.some(
      p =>
        p.field === 'hidden' &&
        p.part === comp.root.id &&
        isObj(w.bind) &&
        w.bind[p.key] !== undefined,
    )
  )
}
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

  for (const t of innerFirst(c, trees)) {
    const before = c.out.length
    try {
      const r = t.root
      // a use on top hides through a property of its component's top part; unrolling drops that condition, so it is read off the use
      const shown = r.showIf !== undefined || bindsTop(c, r)
      if (shown || r.showIfAny !== undefined)
        add(
          c,
          r,
          `${WHO[t.which]} has a show condition, but a top block cannot hide itself, so the condition would be ignored and the content would still be published. Remove the condition from this block, put the content inside one new block, and put the condition on that new block.`,
          shown ? 'showIf' : 'showIfAny',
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
              const at = p.part === comp.root.id ? w.id : `${w.id}.${p.part}`
              if (p.field === 'text') reportedValue.add(`${at}|val-code`)
              else if (p.field === 'link' && typeof p.run === 'number')
                reportedValue.add(`${at}|val-href.${p.run}`)
            }
          }
        }

      // Non-default variants of a component are not active in its default composed tree, so inspect their patches directly.
      if (t.comp && Array.isArray(t.comp.variants) && t.comp.variants.length) {
        const comp = t.comp
        const parts = partsOf(c, comp)
        const inRow = liveRowParts(t.root)
        for (const partId of new Set(
          comp.variants.flatMap(v => Object.keys(v.patch)),
        )) {
          const part = parts.get(partId)
          if (!part || part.kind === 'instance') continue
          const said = new Set<string>()
          for (const x of lookWrongs(c, comp, partId, part, inRow.has(part))) {
            compIssues.add(`${comp.id}|${partId}|${x.tag}`)
            const path = `variants.${x.vi}.patch.${partId.slice(0, 40)}.${x.path}`
            if (!said.has(path + x.message)) add(c, t.root, x.message, path, UC)
            said.add(path + x.message)
          }
        }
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
        const at = placeOf(c, t, authored, tree, w)
        const onUsed = compIssues.has(`${at.used}|${tag}`)
        if (at.own) compIssues.add(`${at.own}|${tag}`)
        if (onUsed || reportedValue.has(`${at.local}|${tag}`)) return
        if (tree === t.root) add(c, w, message, path, UC)
        else addComposed(c, t, authored, tree, w, message, path, UC)
      }
      const go = (w: Node, row: boolean) => {
        for (const x of wrongs(c, w, row)) say(w, x.message, x.path, x.tag)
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
          if (Array.isArray(w.state) && w.state.length)
            say(w, ROW_STATE, 'state', 'row-state')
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
