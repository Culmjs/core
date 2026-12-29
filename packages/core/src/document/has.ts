import { isObj } from './rules.ts'
import type { Decl, Node } from './types.ts'

/** A node counts as a neighbour of its kind unless its base layer hides it: `display:none` draws nothing, so nothing is made of it. */
const counts = (x: Node, kind: string) =>
  x.kind === kind && !x.style?.base?.hidden

/** The base layer of a block, with each `has` entry that matches the block's place in its parent merged over it, in order, so a later entry wins. */
export function baseWithHas(
  w: Node,
  p: Node | null,
  /** Its children with their own entries resolved, where the caller has them. */
  resolved?: Node[],
): Decl | undefined {
  const st = w.style
  if (!isObj(st) || !Array.isArray(st.has)) return st?.base
  const sibs = p?.children ?? []
  const at = sibs.indexOf(w)
  const kids =
    resolved ??
    (st.has.some(h => isObj(h) && h.child !== undefined)
      ? w.children?.map(c => resolveHas(c, w))
      : undefined)
  return st.has.reduce<Decl>(
    (d, h) =>
      isObj(h) &&
      isObj(h.decl) &&
      (h.child !== undefined
        ? kids?.some(c => counts(c, h.child!))
        : h.before !== undefined
          ? sibs.slice(0, Math.max(at, 0)).some(c => counts(c, h.before!))
          : at >= 0 && sibs.slice(at + 1).some(c => counts(c, h.after!)))
        ? { ...d, ...h.decl }
        : d,
    st.base ?? {},
  )
}

/**
 * The tree with every `has` entry resolved: a node's matching entries are merged over its base layer and its `has` list is gone, so each reader of the
 * tree (the compiler, the measure, the checks) sees one base. Children are matched as their own entries leave them; siblings, which may each ask of the other, in the tree given, hidden by their base layer as `counts` says.
 * A tree with no `has` comes back as the very same tree.
 */
export function resolveHas(root: Node, parent: Node | null = null): Node {
  const kids = Array.isArray(root.children)
    ? root.children.map(c => resolveHas(c, root))
    : undefined
  const same = !kids || kids.every((c, i) => c === (root.children as Node[])[i])
  if (!isObj(root.style) || !Array.isArray(root.style.has))
    return same ? root : { ...root, children: kids }
  const style = { ...root.style }
  delete style.has
  return {
    ...root,
    style: { ...style, base: baseWithHas(root, parent, kids) },
    ...(kids && { children: kids }),
  }
}
