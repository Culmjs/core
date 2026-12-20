import type { Component, Decl, Node } from '../document/index.ts'
import { baseWithHas } from '../document/has.ts'
import { declPaths } from '../document/layers.ts'
import { isObj } from '../document/rules.ts'
import { anchorsOf, judge } from './opening.ts'
import type { Ctx, Tree } from './common.ts'

/** What an `atWidth` is refused with where no block above it sets `queryWidth`: the container query has no container to ask. */
export const NO_CONTAINER =
  'Its atWidth has no block above it with queryWidth, so it never applies: set queryWidth on the block it should follow.'

/** What a `queryWidth` is refused with on a child of a row that has no width of its own: a width container is sized by nothing inside it, so it shrinks to nothing. */
export const NO_ROOM =
  'Its queryWidth needs a width that does not come from its content: give it a width, or let it grow in its row.'

/** What `"fit"` is refused with on a width container, in any layer: the width of its content is nothing. */
export const NO_FIT = (key: string) =>
  `Its queryWidth cannot go with ${key} "fit", the width of its content, which a width container does not have: give it a width, or remove ${key} to fill its parent.`
/** What a popover is refused with: it has no parent to fill, only the window. */
export const POPOVER_WIDTH =
  'Its queryWidth needs a width on a popover, which has no parent to fill: set width in style.base, or anchor width "button" in every layer that sets an anchor.'
/** What a `pin` undone by a `position` or a `sticky` is refused with: the pin has taken the width back, and they take the edges it fills between. */
export const PIN_POSITION =
  'Its queryWidth cannot go with a pin that a position or sticky undoes, which leaves it no width: remove one of them.'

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

/** Whether a flex item has a size of its own: a grow, a basis, or a base width; a `fit` is the width of its content, and a basis wins over a width. */
const sized = (w: Node, base: Decl | undefined) => {
  const slot = isObj(w.slot)
    ? (w.slot as { grow?: unknown; basis?: unknown })
    : {}
  if (typeof slot.grow === 'number' && slot.grow > 0) return true
  return slot.basis === undefined
    ? isObj(base) && base.width !== undefined
    : slot.basis !== 'fit'
}

/** The simple cases the default width of a width container (compile/styles.ts) cannot mean, each read on the block itself. */
function checkOwnWidth(
  w: Node,
  base: Decl,
  say: (message: string, path: string) => void,
) {
  const decls = declPaths(w.style)
  for (const [at, d] of decls)
    for (const k of ['width', 'maxWidth'] as const)
      if (d[k] === 'fit') say(NO_FIT(k), `${at}.${k}`)
  const moves = (d: Decl) => !!d.position && d.position !== 'fixed'
  if (
    decls.some(
      ([at, d]) =>
        (d.pin && moves(d)) ||
        (base.pin && at !== 'style.base' && (d.sticky || moves(d))),
    )
  )
    say(PIN_POSITION, 'style.base.queryWidth')
  if (!`${w.props?.layer}`.startsWith('popover')) return
  // a narrower anchor with no width takes a wider one's back
  const anchors = anchorsOf(w).map(l => w.style?.[l]?.anchor?.width)
  const lost = anchors.some((a, i) => !a && anchors[i - 1] === 'button')
  const held = base.width || base.pin || base.anchor?.width === 'button'
  if (lost || !held) say(POPOVER_WIDTH, 'style.base.queryWidth')
}

/**
 * Judges `atWidth` and `queryWidth` on the composed trees (a part of a component is judged where it is placed, and a component's own tree alone is not): an `atWidth`
 * with no block above it that sets `queryWidth` never applies, and a `queryWidth` on a child of a row needs a width, a grow or a basis; elsewhere the compiler gives it the width of its parent.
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
    if (!own) return
    checkOwnWidth(w, base, say)
    if (
      parent &&
      inLine(parent, baseWithHas(parent, parents.get(parent) ?? null)) &&
      !sized(w, base)
    )
      say(NO_ROOM, 'style.base.queryWidth')
  })
}
