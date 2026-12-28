import { followedAs, hides } from '../document/follows.ts'
import { isObj } from '../document/rules.ts'
import { walk } from '../document/tree.ts'
import type { Component, Node, StateDecl } from '../document/index.ts'
import type { Ctx, Tree } from './common.ts'
import { judge } from './opening.ts'

/** A state that follows a node, where it is held. */
type Held = {
  s: StateDecl
  /** What it reads: for each state that hides or disables a field of that, the field. */
  reads: Map<Held, Node>
  /** The choice it follows, when an answer hides or shows that. */
  asked?: Node
}

const sets = (o: unknown) =>
  isObj(o) &&
  Array.isArray(o.state) &&
  o.state.some(s => isObj(s) && s.follows !== undefined)

/** The states of a tree that follow a node, by holder, each with the ones that change what it reads. */
function heldIn(tree: Node, header: Node | undefined): Map<Node, Held[]> {
  const all = new Map<Node, Held[]>()
  const parents = new Map<Node, Node | null>()
  walk(tree, (w, parent) => {
    parents.set(w, parent)
    if (sets(w))
      all.set(
        w,
        w
          .state!.filter(s => s.follows !== undefined)
          .map((s): Held => ({ s, reads: new Map() })),
      )
  })
  const up = function* (w: Node) {
    for (let a: Node | null = w; a; a = parents.get(a) ?? null) yield a
  }
  const find = (w: Node, name: string) => {
    for (const a of up(w))
      if (a.state?.some(s => s.name === name))
        return all.get(a)?.find(h => h.s.name === name)
  }
  for (const [holder, states] of all)
    for (const h of states)
      walk(holder, target => {
        if (target.id !== h.s.follows) return
        const choice = target.kind === 'field' && followedAs(target) !== 'right'
        for (const a of choice ? up(target) : [])
          for (const name of hides(a))
            if (
              find(a, name) ||
              header?.state?.some(s => s.name === name && s.follows)
            )
              h.asked = target
        walk(target, field => {
          if (field.kind !== 'field') return
          const off = choice
            ? []
            : (field.style?.when ?? []).flatMap(x =>
                x.props?.disabled !== undefined ? [x.state] : [],
              )
          for (const a of up(field))
            for (const name of [...hides(a), ...(a === field ? off : [])]) {
              const by = find(a, name)
              if (by && !h.reads.has(by)) h.reads.set(by, field)
            }
        })
      })
  return all
}

/** The field a state reads and changes, and the state it does so through (itself, when there is no other). */
function circle(h: Held): { field: Node; by: Held } | undefined {
  for (const [by, field] of h.reads) {
    const seen = new Set<Held>()
    const todo = [by]
    for (let x = todo.pop(); x; x = todo.pop()) {
      if (x === h) return { field, by }
      if (!seen.has(x)) {
        seen.add(x)
        todo.push(...x.reads.keys())
      }
    }
  }
}

/** A state that hides or disables a field it reads, itself or through others: it would never settle. Judged on the composed trees, as the page's script meets them. */
export function checkFollows(
  c: Ctx,
  trees: Tree[],
  composed: (t: Tree) => { tree: Node; over: boolean },
  components: Component[],
): void {
  let held = new Map<Node, Held[]>()
  judge(c, trees, composed, components, sets, (w, _spec, say, parent) => {
    if (!parent) held = heldIn(w, c.header?.root)
    for (const h of held.get(w) ?? []) {
      const { name, follows, initial } = h.s
      const p = h.asked?.props
      const tick = p?.checked === true
      if (tick ? initial === 'on' : p && p.value === initial)
        say(
          `The state "${name}" starts as "${initial}", but its field is asked only after another answer, so it starts with nothing chosen: ${tick ? 'start the state at "off"' : 'give the state one more value for that, and start there'}.`,
          'state',
        )
      const at = circle(h)
      if (!at) continue
      const own = at.field.id === follows
      say(
        `The state "${name}" waits for "${follows}", and hides or disables ${own ? 'it' : `"${at.field.id}" in it`}${
          at.by === h ? '' : ` through the state "${at.by.s.name}"`
        }, so it would switch for ever: ${own ? '' : `move "${at.field.id}" out of "${follows}", or `}show ${own ? `"${follows}"` : 'it'} by another state.`,
        'state',
      )
    }
  })
}
