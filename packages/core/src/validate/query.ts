import type { Component, Decl, Node } from '../document/index.ts'
import { baseWithHas } from '../document/has.ts'
import { isObj } from '../document/rules.ts'
import { judge } from './opening.ts'
import type { Ctx, Tree } from './common.ts'

/** What an `atWidth` is refused with where no block above it sets `queryWidth`: the container query has no container to ask. */
export const NO_CONTAINER =
  'Its atWidth has no block above it with queryWidth, so it never applies: set queryWidth on the block it should follow.'

/** What a `queryWidth` is refused with on a child of a row that has no width of its own: a width container is sized by nothing inside it, so it shrinks to nothing. */
export const NO_ROOM =
  'Its queryWidth needs a width that does not come from its content: give it a width, or let it grow in its row.'

/** A node, or the patch of a look or an instance, that sets an `atWidth` or a `queryWidth`. */
const sets = (o: unknown) =>
  isObj(o) &&
  isObj(o.style) &&
  ((Array.isArray(o.style.atWidth) && o.style.atWidth.length > 0) ||
    (isObj(o.style.base) && o.style.base.queryWidth === true))

/** Whether a node lays its children out in a line: a row (unless its direction says column) or a column whose direction says row. */
const inLine = (p: Node, base: Decl | undefined) => {
  const dir = isObj(base) ? base.direction : undefined
  return (
    (p.kind === 'row' && dir !== 'column') ||
    ((p.kind === 'column' || p.kind === 'list' || p.kind === 'form') &&
      dir === 'row')
  )
}

/** Whether a flex item has a size of its own: a base width that is not `fit` (the width of its content), a grow or a basis. */
const sized = (w: Node, base: Decl | undefined) => {
  const slot = isObj(w.slot)
    ? (w.slot as { grow?: unknown; basis?: unknown })
    : {}
  return (
    (isObj(base) && base.width !== undefined && base.width !== 'fit') ||
    (typeof slot.grow === 'number' && slot.grow > 0) ||
    slot.basis !== undefined
  )
}

/**
 * Judges `atWidth` and `queryWidth` on the composed trees (a part of a component is judged where it is placed, and a component's own tree alone is not): an `atWidth`
 * with no block above it that sets `queryWidth` never applies, and a `queryWidth` on a child of a row with no width, grow or basis has no width to ask about.
 */
export function checkComposedQuery(
  c: Ctx,
  trees: Tree[],
  composed: (t: Tree) => { tree: Node; over: boolean },
  components: Component[],
): void {
  // the nodes that have a container at or above them; a node is judged against its parent's answer, so the container it is not its own
  const held = new WeakSet<Node>()
  // a `has` entry that matches merges into the base layer the compiler writes, so the checks read it merged
  const parents = new WeakMap<Node, Node | null>()
  judge(c, trees, composed, components, sets, (w, _spec, say, parent) => {
    parents.set(w, parent)
    const base = baseWithHas(w, parent)
    const above = !!parent && held.has(parent)
    const own = isObj(base) && base.queryWidth === true
    if (above || own) held.add(w)
    if (Array.isArray(w.style?.atWidth) && w.style.atWidth.length && !above)
      say(NO_CONTAINER, 'style.atWidth')
    if (
      own &&
      parent &&
      inLine(parent, baseWithHas(parent, parents.get(parent) ?? null)) &&
      !sized(w, base)
    )
      say(NO_ROOM, 'style.base.queryWidth')
  })
}
