import type { Node, StateDecl } from './types.ts'
import { isOff } from './kinds.ts'
import { whenDecls } from './layers.ts'
import { isObj } from './rules.ts'
import { tabsOf } from './tabs.ts'
import { walk } from './tree.ts'

const clicks = (w: Node) =>
  (Array.isArray(w.on) ? w.on : []).flatMap(t =>
    isObj(t) && t.on === 'click' && isObj(t.do)
      ? [t.do as Record<string, unknown>]
      : [],
  )

/** The state a button's click sets or toggles, the first, as the states script reads it, and the value on which the button is pressed. */
function follows(w: Node): { state: string; to: string } | undefined {
  const d = clicks(w).find(x => 'set' in x || 'toggle' in x)
  if (typeof d?.toggle === 'string') return { state: d.toggle, to: 'on' }
  return typeof d?.set === 'string' && typeof d.to === 'string'
    ? { state: d.set, to: d.to }
    : undefined
}

/** The state and value a button's click sets. None for one that says something else of itself. */
function picks(w: Node): { state: string; to: string } | undefined {
  if (
    w.kind !== 'button' ||
    tabsOf(w) === 'tab' ||
    w.props?.link !== undefined ||
    w.bind?.link !== undefined ||
    w.props?.command !== undefined
  )
    return undefined
  return clicks(w).some(
    d => 'toggle' in d || 'filter' in d || 'scheme' in d || 'sort' in d,
  )
    ? undefined
    : follows(w)
}

/** The values of a state on which a layer of the block hides it (`true`) or shows it (`false`). */
const seenOn = (w: Node, state: string): { is: unknown; hidden: unknown }[] =>
  (Array.isArray(w.style?.when) ? w.style.when : []).flatMap(x =>
    isObj(x) && x.state === state
      ? whenDecls(x).flatMap(([, d]) =>
          d.hidden === undefined ? [] : [{ is: x.is, hidden: d.hidden }],
        )
      : [],
  )

/**
 * The buttons that are the choices of one state, by node id, with whether each is the one the page starts on: two or more buttons side by
 * side that each set the same state, one to every value it takes. The value it starts on may have none, as when nothing is chosen yet, and
 * a disabled button that sets nothing stands for a value that is sold out. "Pressed" would be false of a lone button, of the Back and Next
 * of a step, of buttons the state itself hides, and of those that each open a panel, so nothing is said of these.
 * A button with `pressed` that sets or toggles a state is there too, whatever is beside it, also when the header's root holds the state (`site`).
 */
export function choiceInfo(
  root: Node,
  site: StateDecl[] = [],
): Map<string, boolean> {
  const out = new Map<string, boolean>()
  const parents = new Map<Node, Node | null>()
  walk(root, (w, p) => void parents.set(w, p))
  const stateOf = (w: Node, name: string) =>
    (Array.isArray(w.state) ? w.state : []).find(
      x => isObj(x) && x.name === name,
    )
  const holderOf = (w: Node, name: string) => {
    let a: Node | null | undefined = w
    while (a && !stateOf(a, name)) a = parents.get(a)
    return a
  }
  for (const [w] of parents) {
    const own = w.props?.pressed === undefined ? undefined : follows(w)
    const at = own && holderOf(w, own.state)
    const from = at
      ? stateOf(at, own!.state)
      : site.find(x => x.name === own?.state)
    if (own && from) out.set(w.id, own.to === from.initial)
    const groups = new Map<string, { w: Node; to: string }[]>()
    for (const c of w.children ?? []) {
      const s = picks(c)
      if (s)
        groups.set(s.state, [
          ...(groups.get(s.state) ?? []),
          { w: c, to: s.to },
        ])
    }
    for (const [name, group] of groups) {
      const set = new Set<unknown>(group.map(g => g.to))
      const holder = set.size > 1 ? holderOf(w, name) : undefined
      const held = holder && stateOf(holder, name)
      if (!held) continue
      const { initial } = held
      const values: unknown[] = Array.isArray(held.values)
        ? held.values
        : ['on', 'off']
      const soldOut = (w.children ?? []).filter(
        c => c.kind === 'button' && isOff(c) && !c.on?.length,
      ).length
      if (values.filter(v => !set.has(v) && v !== initial).length > soldOut)
        continue
      const around: Node[] = group.map(g => g.w)
      for (let a: Node | null | undefined = w; a; a = parents.get(a)) {
        around.push(a)
        if (a === holder) break
      }
      if (around.some(a => seenOn(a, name).length)) continue
      if (
        !set.has(initial) &&
        [...parents.keys()].some(
          a =>
            !!a.children?.length &&
            seenOn(a, name).some(x => x.hidden === false && set.has(x.is)) &&
            holderOf(a, name) === holder,
        )
      )
        continue
      for (const g of group) out.set(g.w.id, g.to === initial)
    }
  }
  return out
}
