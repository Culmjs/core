import type { Component, KindSpec, Node } from '../document/index.ts'
import { openingPlan } from '../style/openingPlan.ts'
import { isObj } from '../document/rules.ts'
import { walk } from '../document/tree.ts'
import { add, addComposed, specOf, type Ctx, type Tree } from './common.ts'

/** What `transition.opening` is refused with on a block that has no layer, no details and no state that shows it. */
export const OPENING_ONLY =
  'Its transition opening plays only on a layer, a details or a block a state shows and hides: remove opening, or give the block one of them.'

/** What `transition.opening` is refused with on a layer or a state-shown block whose open look changes nothing the base layer sets. */
export const OPENING_NOTHING =
  'Its transition opening has nothing to play: the open look changes no value the base layer sets. Give base the closed value of what the open look changes, or remove opening.'

/** What `transition.opening` is refused with on a block that base shows and a state hides. */
export const OPENING_HIDES =
  'Its transition opening plays on a block that the base layer hides and a state shows; this block is shown in base and a state hides it. Hide it in base and show it with the state, which can start on, or remove opening.'

const WHY = {
  ineligible: OPENING_ONLY,
  nothing: OPENING_NOTHING,
  hides: OPENING_HIDES,
}

/** A node, or the patch of a look or an instance, that sets `transition.opening` on its base layer. */
const sets = (o: unknown) =>
  isObj(o) &&
  isObj(o.style) &&
  isObj(o.style.base) &&
  isObj(o.style.base.transition) &&
  o.style.base.transition.opening !== undefined

/** What `backdrop` is refused with on a block that is no dialog: the dim it paints is the browser's dim behind a modal dialog. */
export const BACKDROP_ONLY =
  'Its backdrop paints the dim behind a dialog, so it applies to a dialog layer only: remove it, or make the block a dialog.'
/** What `props.closedby` is refused with on a block that is no dialog. */
export const CLOSEDBY_ONLY =
  'Its closedby says how a visitor closes a dialog, so it applies to a dialog layer only: remove it, or make the block a dialog.'

/** A node, or the patch of a look or an instance, that sets a `backdrop` or a `closedby`. */
const setsLayer = (o: unknown) =>
  isObj(o) &&
  ((isObj(o.style) &&
    isObj(o.style.base) &&
    o.style.base.backdrop !== undefined) ||
    (isObj(o.props) && o.props.closedby !== undefined))

type Say = (message: string, path: string) => void
/** `parent` is the node's parent in the tree judged, or null at the root. */
type Visit = (w: Node, spec: KindSpec, say: Say, parent: Node | null) => void

/**
 * Judges what a node of the style compile applies: a tree of a page, header or footer, with every instance unrolled (master, looks, `set`, overrides)
 * and `visit` asked of each node. One problem is reported at the authored node that holds what is judged, or at the instance that causes it
 * (`parts.<id>.<path>`); a component that nothing uses is not judged, since a look an instance picks may be what gives a part its layer or its open look.
 * `sets` says which nodes and patches are worth the unrolling.
 */
export function judge(
  c: Ctx,
  trees: Tree[],
  composed: (t: Tree) => { tree: Node; over: boolean },
  components: Component[],
  sets: (o: unknown) => boolean,
  visit: Visit,
): void {
  const memo = new Map<Tree, boolean>()
  const compNeeds = (comp: Component | undefined) =>
    !!comp &&
    (comp.variants ?? []).some(v =>
      Object.values(isObj(v.patch) ? v.patch : {}).some(sets),
    )
  const needs = (t: Tree): boolean => {
    if (!memo.has(t)) {
      memo.set(t, false)
      memo.set(
        t,
        t.entries.some(({ w }) => {
          if (sets(w)) return true
          if (w.kind !== 'instance' || typeof w.component !== 'string')
            return false
          if (isObj(w.overrides) && Object.values(w.overrides).some(sets))
            return true
          const used = c.compTrees.get(w.component)
          return (
            compNeeds(components.find(x => x.id === w.component)) ||
            (used !== undefined && needs(used))
          )
        }),
      )
    }
    return memo.get(t)!
  }
  for (const t of trees) {
    if (t.comp || !needs(t)) continue
    let tree = t.root
    if (t.entries.some(e => e.w.kind === 'instance')) {
      const x = composed(t)
      if (x.over) continue
      tree = x.tree
    }
    const before = c.out.length
    const authored = new Map(t.entries.map(e => [e.w.id, e.w]))
    walk(tree, (w, parent) => {
      const spec = specOf(c, w.kind)
      if (!spec) return
      visit(
        w,
        spec,
        (message, path) =>
          tree === t.root
            ? add(c, w, message, path)
            : addComposed(c, t, authored, tree, w, message, path),
        parent,
      )
    })
    c.site?.own?.(c.out, before, t.origRoot ?? t.root)
  }
}

/** Judges `transition.opening` on the style compile applies, with `openingPlan`, the same answer the compiler writes from. */
export function checkOpenings(
  c: Ctx,
  trees: Tree[],
  composed: (t: Tree) => { tree: Node; over: boolean },
  components: Component[],
): void {
  judge(c, trees, composed, components, sets, (w, spec, say) => {
    if (!isObj(w.style)) return
    const p = openingPlan(w.kind, w.props, w.style, spec.styles, c.centre)
    if (!p.plays && p.why) say(WHY[p.why], 'style.base.transition')
  })
}

/**
 * A `backdrop` or a `closedby` on a block that is no dialog. Asked of a block of a page, header or footer as it is written (a part of a component is no dialog until an instance says so)
 * and of every node of a composed tree (a look or an override may give a part its layer, its backdrop or its closedby).
 */
export function checkLayerOnly(w: Node, spec: KindSpec, say: Say): void {
  if (isObj(w.props) && w.props.layer === 'dialog') return
  if (
    spec.styles.includes('backdrop') &&
    isObj(w.style) &&
    isObj(w.style.base) &&
    w.style.base.backdrop !== undefined
  )
    say(BACKDROP_ONLY, 'style.base.backdrop')
  if (
    'closedby' in spec.props &&
    isObj(w.props) &&
    w.props.closedby !== undefined
  )
    say(CLOSEDBY_ONLY, 'props.closedby')
}

/**
 * Judges the two things only a dialog has, on the composed trees: its `backdrop` (the dim behind it) and its `closedby`. A block that is no dialog is refused
 * (`checkLayerOnly`), and a dialog Escape does not close (`closedby: 'none'`) is a site rule (`checkClosedby`: it must hold the control that closes it, which an instance may bring).
 */
export function checkLayerDecls(
  c: Ctx,
  trees: Tree[],
  composed: (t: Tree) => { tree: Node; over: boolean },
  components: Component[],
): void {
  judge(c, trees, composed, components, setsLayer, (w, spec, say) => {
    checkLayerOnly(w, spec, say)
    if (
      isObj(w.props) &&
      w.props.layer === 'dialog' &&
      w.props.closedby === 'none'
    )
      c.site?.checkClosedby?.(w, say)
  })
}
