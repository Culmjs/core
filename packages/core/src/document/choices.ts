import type { Node } from './types.ts'
import { isObj } from './rules.ts'
import { tabSets, tabsOf } from './tabs.ts'
import { walk } from './tree.ts'

/**
 * The buttons that are the choices of one state, by node id, with whether each is the one the page starts on: two or more buttons side by
 * side that each set the same state, one to every value it takes (the value it starts on may have none, as when nothing is chosen yet).
 * A lone button, or the Back and Next of a step, only moves on: "pressed" would say nothing true of it.
 */
export function choiceInfo(root: Node): Map<string, boolean> {
  const out = new Map<string, boolean>()
  const parents = new Map<Node, Node | null>()
  walk(root, (w, p) => void parents.set(w, p))
  for (const [w] of parents) {
    const groups = new Map<string, { w: Node; to: string }[]>()
    for (const c of w.children ?? []) {
      const s =
        c.kind === 'button' &&
        tabsOf(c) !== 'tab' &&
        c.props?.link === undefined &&
        c.bind?.link === undefined &&
        c.props?.command === undefined
          ? tabSets(c)
          : undefined
      if (s)
        groups.set(s.state, [
          ...(groups.get(s.state) ?? []),
          { w: c, to: s.to },
        ])
    }
    for (const [name, group] of groups) {
      let held: { values: unknown; initial: unknown } | undefined
      for (let a: Node | null | undefined = w; a && !held; a = parents.get(a))
        held = (Array.isArray(a.state) ? a.state : []).find(
          x => isObj(x) && x.name === name,
        )
      if (!held) continue
      const values: unknown[] = Array.isArray(held.values)
        ? held.values
        : ['on', 'off']
      const set = new Set<unknown>(group.map(g => g.to))
      const { initial } = held
      if (set.size > 1 && values.every(v => set.has(v) || v === initial))
        for (const g of group) out.set(g.w.id, g.to === initial)
    }
  }
  return out
}
