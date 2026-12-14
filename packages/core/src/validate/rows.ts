import type { Node, Problem } from '../document/index.ts'
import { ROW_FILLED } from '../document/kinds.ts'
import { isObj } from '../document/rules.ts'
import { TOGGLE } from './surface.ts'
import { add, addComposed, type Ctx, type Tree, type Which } from './common.ts'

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
  for (const t of trees) {
    const r = t.root
    const key = r.showIf !== undefined ? 'showIf' : 'showIfAny'
    if (r.showIf !== undefined || r.showIfAny !== undefined)
      add(
        c,
        r,
        `${WHO[t.which]} has a show condition, but a top block cannot hide itself, so the condition would be ignored and the content would still be published. Remove the condition from this block, put the content inside one new block, and put the condition on that new block.`,
        key,
        UC,
      )
    // a run's address from a value is fixed at build, and a code run has no mark for one
    for (const { w } of t.entries) {
      const p = isObj(w.props) ? w.props : {}
      // the compiler draws the toggle glyph only on a menu that folds on phone
      if (w.kind === 'menu' && p.toggle !== undefined && p.foldOn !== 'phone')
        add(c, w, TOGGLE, 'props.toggle', UC)
      if (Array.isArray(p.runs))
        for (const r of p.runs as unknown[])
          if (isObj(r)) {
            if (isObj(r.bindHref) && r.bindHref.from === 'value')
              add(c, w, valueBind('link'), 'props.runs', UC)
            else if (
              p.level === 'code' &&
              isObj(r.bind) &&
              r.bind.from === 'value'
            )
              add(c, w, valueBind('text'), 'props.runs', UC)
          }
    }
    // a value on a prop only a text run keeps current is frozen at its initial: a use's prop is judged by the part it fills
    for (const { w } of t.entries)
      for (const [k, ref] of Object.entries(isObj(w.bind) ? w.bind : {})) {
        if (!(isObj(ref) && ref.from === 'value')) continue
        const p =
          w.kind === 'instance'
            ? (c.comps.get(w.component as string)?.props as unknown[])
                ?.filter(isObj)
                .find(x => x.key === k)
            : undefined
        if (
          w.kind !== 'instance' ||
          (p && p.field !== 'text' && p.field !== 'hidden')
        )
          add(c, w, valueBind(k), `bind.${k}`, UC)
      }
    if (
      !t.entries.some(({ w }) => w.live !== undefined && w.repeat !== undefined)
    )
      continue
    const { tree, over } = composed(t)
    if (over) continue
    const authored = new Map(t.entries.map(e => [e.w.id, e.w]))
    const say = (w: Node, message: string, path: string) =>
      addComposed(c, t, authored, tree, w, message, path, UC)
    // a list authored in this tree: a part of a component is judged in the component's own tree
    const own = (w: Node) =>
      authored.has(t.comp && w !== tree ? w.id.slice(tree.id.length + 1) : w.id)
    const go = (w: Node, row: boolean) => {
      if (row) {
        if (fromItem(w.showIf)) say(w, ROW_CONDITION, 'showIf')
        if (Array.isArray(w.showIfAny))
          w.showIfAny.forEach((x, i) => {
            if (fromItem(x)) say(w, ROW_CONDITION, `showIfAny.${i}`)
          })
        for (const [k, x] of Object.entries(isObj(w.bind) ? w.bind : {}))
          if (
            fromItem(x) &&
            !(
              Object.hasOwn(ROW_FILLED, w.kind) &&
              ROW_FILLED[w.kind]!.includes(k)
            )
          )
            say(w, rowBind(k), `bind.${k}`)
        const p = isObj(w.props) ? w.props : {}
        if (
          p.level === 'code' &&
          Array.isArray(p.runs) &&
          (p.runs as unknown[]).some(
            x => isObj(x) && (fromItem(x.bind) || fromItem(x.bindHref)),
          )
        )
          say(w, ROW_CODE, 'props.runs')
        if (Array.isArray(w.state) && w.state.length) say(w, ROW_STATE, 'state')
        if (Array.isArray(w.on))
          w.on.forEach((x, i) => {
            const d = isObj(x) ? x.do : undefined
            // what the states script wires once at load; value, clear and load go to the live script, which scans each copy
            const verb = isObj(d) ? WIRED_ONCE.find(v => v in d) : undefined
            if (verb) say(w, rowTrigger(verb), `on.${i}`)
          })
      }
      const list = w.live !== undefined && w.repeat !== undefined && own(w)
      for (const k of w.children ?? [])
        go(k, row || (list && k === w.children!.at(-1)))
    }
    go(tree, false)
  }
}
