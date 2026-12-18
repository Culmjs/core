import type { Component, Node } from '../document/index.ts'
import { declsOf } from '../document/layers.ts'
import { isObj } from '../document/rules.ts'
import { judge } from './opening.ts'
import type { Ctx, Tree } from './common.ts'

/** What a `shimmer` is refused with on a block that shows no letters. */
export const SHIMMER_ONLY =
  'Its animate shimmer paints letters, so it applies to a text or a button only: use pulse or spin here.'

/** What an `animate` is refused with beside another decl that writes the block's `animation` or the letters' background (`other` names it). */
export const keepOne = (other: string) =>
  `Its animate and its ${other} both animate or paint the block: keep one.`

/** A node, or the patch of a look or an instance, that sets an `animate`. */
const sets = (o: unknown) =>
  isObj(o) &&
  isObj(o.style) &&
  isObj(o.style.base) &&
  o.style.base.animate !== undefined

/**
 * `animate` on the composed trees (a part of a component is judged where it is used): a `shimmer` on a block that is no text or button,
 * and an `animate` beside a `pulse` (on any layer), an `appearAfter` or a `textFill`, which write the same `animation` or the letters' background.
 */
export function checkAnimates(
  c: Ctx,
  trees: Tree[],
  composed: (t: Tree) => { tree: Node; over: boolean },
  components: Component[],
): void {
  judge(c, trees, composed, components, sets, (w, spec, say) => {
    const style = isObj(w.style) ? w.style : undefined
    const base = isObj(style?.base) ? style.base : undefined
    const loop = base?.animate
    if (loop !== 'pulse' && loop !== 'spin' && loop !== 'shimmer') return
    // the kinds that take textFill are the ones that show letters (a text and a button)
    if (loop === 'shimmer' && !spec.styles.includes('textFill'))
      say(SHIMMER_ONLY, 'style.base.animate')
    const rivals = [
      declsOf(style as never).some(d => d.pulse !== undefined) && 'pulse',
      base?.appearAfter !== undefined && 'appearAfter',
      base?.textFill !== undefined && 'textFill',
    ]
    for (const r of rivals) if (r) say(keepOne(r), 'style.base.animate')
  })
}
