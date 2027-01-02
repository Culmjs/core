import type { Component, Node } from '../document/index.ts'
import { add, type Ctx, type Tree } from './common.ts'
import { judge } from './opening.ts'

const TICKED =
  'Only the visitor ticks a required box: remove checked, or make the box not required.'

const isTick = (w: Node) =>
  w.kind === 'field' &&
  (w.props?.input === 'checkbox' || w.props?.input === 'switch')

/** A box a visitor cannot send the form without: "I agree". */
export const asksTick = (w: Node) => isTick(w) && w.props?.required === true

/** Why a field, of a site or of a surface, may not start as it does: a required box is a consent, which only the visitor gives, a password is typed and a file is chosen. */
export function startBad(w: Node): [string, string] | undefined {
  if (asksTick(w)) {
    if (w.bind?.checked)
      return [
        'bind.checked',
        'Only the visitor ticks a required box: remove the binding.',
      ]
    if (w.props?.checked === true) return ['props.checked', TICKED]
  }
  const input = w.kind === 'field' && w.props?.input
  if ((input === 'password' || input === 'file') && w.bind?.value)
    return ['bind.value', `A ${input} field takes no value.`]
}

/** The same of a field that a look, a property or an override makes so: what is wrong as it is written is told there, and only there. */
export function checkComposedStarts(
  c: Ctx,
  trees: Tree[],
  composed: (t: Tree) => { tree: Node; over: boolean },
  components: Component[],
): void {
  const told = new Set<string>()
  for (const t of trees)
    for (const { w } of t.entries) {
      const bad = startBad(w)
      if (!bad) continue
      told.add(w.id)
      // a wrong binding is told with the other bindings (validate/data.ts)
      if (bad[1] === TICKED) add(c, w, bad[1], bad[0])
    }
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
