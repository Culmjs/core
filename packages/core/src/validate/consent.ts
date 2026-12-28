import type { Component, Node } from '../document/index.ts'
import type { Ctx, Tree } from './common.ts'
import { judge } from './opening.ts'

const isTick = (w: Node) =>
  w.kind === 'field' &&
  (w.props?.input === 'checkbox' || w.props?.input === 'switch')

/** Why a field of a site may not start as it does: a required box is a consent, which only the visitor gives, and a password is typed. */
export function startBad(w: Node): [string, string] | undefined {
  if (isTick(w) && w.props?.required === true && w.bind?.checked)
    return [
      'bind.checked',
      'Only the visitor ticks a required box: remove the binding.',
    ]
  if (w.kind === 'field' && w.props?.input === 'password' && w.bind?.value)
    return ['bind.value', 'A password field takes no value.']
}

/** The same of a field that a look, a property or an override makes so: what is wrong as it is written is told there, and only there. */
export function checkComposedStarts(
  c: Ctx,
  trees: Tree[],
  composed: (t: Tree) => { tree: Node; over: boolean },
  components: Component[],
): void {
  const told = new Set(
    trees.flatMap(t => t.entries.flatMap(e => (startBad(e.w) ? [e.w.id] : []))),
  )
  judge(
    c,
    trees,
    composed,
    components,
    o => typeof (o as Node | undefined)?.props?.input === 'string',
    (w, _spec, say) => {
      const bad = startBad(w)
      if (bad && !told.has(w.id.slice(w.id.lastIndexOf('.') + 1)))
        say(bad[1], bad[0])
    },
  )
}
