import type { Component, Node } from '../document/index.ts'
import { openingPlan } from '../document/openingPlan.ts'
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

/**
 * Judges `transition.opening` on the style compile applies: a tree of a page, header or footer, with every instance unrolled (master, looks, `set`, overrides)
 * and `openingPlan`, the same answer the compiler writes from, asked of each node. One problem is reported at the authored node that holds the
 * `opening`, or at the instance that causes it (`parts.<id>.style.base.transition`); a component that nothing uses is not judged, since a look an instance picks may be what gives a part its open look.
 */
export function checkOpenings(
  c: Ctx,
  trees: Tree[],
  composed: (t: Tree) => { tree: Node; over: boolean },
  components: Component[],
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
    walk(tree, w => {
      const spec = specOf(c, w.kind)
      if (!spec || !isObj(w.style)) return
      const p = openingPlan(w.kind, w.props, w.style, spec.styles, c.centre)
      if (p.plays || !p.why) return
      if (tree === t.root) add(c, w, WHY[p.why], 'style.base.transition')
      else
        addComposed(
          c,
          t,
          authored,
          tree,
          w,
          WHY[p.why],
          'style.base.transition',
        )
    })
    c.site?.own?.(c.out, before, t.origRoot ?? t.root)
  }
}
