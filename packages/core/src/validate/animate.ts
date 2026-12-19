import type { Component, Decl, Node } from '../document/index.ts'
import { declPaths, declsOf } from '../document/layers.ts'
import { isObj } from '../document/rules.ts'
import { propsOf } from '../style/decl.ts'
import { judge } from './opening.ts'
import type { Ctx, Tree } from './common.ts'

/** What a `shimmer` is refused with on a block that shows no letters. */
export const SHIMMER_ONLY =
  'Its animate shimmer paints letters, so it applies to a text or a button only: use pulse or spin here.'

/** What an `animate` is refused with beside another decl that writes the block's `animation` or the letters' background (`other` names it). */
export const keepOne = (other: string) =>
  `Its animate and its ${other} both animate or paint the block: keep one.`

/** What an `edgeFade` is refused with beside another decl that writes the block's mask or `animation` (`other` names it, `what` says which). */
export const keepOneEdge = (other: string, what: string) =>
  `Its edgeFade and its ${other} both write the block's ${what}: keep one.`

/** What a `bgClip` is refused with beside a `textFill`, whose shared rule clips the block's fill to its letters after every layer. */
export const CLIP_BESIDE_FILL =
  "Its bgClip and its textFill both write the block's background clip: keep one."

/** The decls that write what an `edgeFade` writes, and what that is (an `animate` is judged with the loops). */
const EDGE_RIVALS = {
  mask: 'mask',
  fade: 'mask',
  pulse: 'animation',
  appearAfter: 'animation',
} as const

/** What a loop drives on its block, in a plain word, and the CSS properties it owns besides `animation`, which every loop owns. */
const OWNS = {
  spin: { what: 'rotation', owns: (p: string) => p === 'rotate' },
  pulse: { what: 'opacity', owns: (p: string) => p === 'opacity' },
  shimmer: {
    what: 'background',
    owns: (p: string) =>
      /^(-webkit-)?background(-|$)/.test(p) || p === '-webkit-text-fill-color',
  },
} as const

/** What an `animate` is refused with where `paths` (style keys of the same block) also write what its loop drives, and `what` names it. */
const drives = (loop: string, what: string, paths: string[]) =>
  `Its animate ${loop} drives the block's ${what}, which its ${paths.join(', ')} also set${paths.length === 1 ? 's' : ''}, so one of them would not show: remove one, or put the ${loop} on a block inside it or around it.`

/** A node, or the patch of a look or an instance, that sets an `animate`. */
const sets = (o: unknown) =>
  isObj(o) &&
  isObj(o.style) &&
  isObj(o.style.base) &&
  o.style.base.animate !== undefined

/**
 * `animate` on the composed trees (a part of a component is judged where it is used): a `shimmer` on a block that is no text or button,
 * an `animate` beside a `pulse` (on any layer), an `appearAfter` or a `textFill`, which write the same `animation` or the letters' background,
 * and one sentence for every style key of any layer that compiles to a property the loop owns (the compiler is asked per key, `propsOf`).
 */
export function checkAnimates(
  c: Ctx,
  trees: Tree[],
  composed: (t: Tree) => { tree: Node; over: boolean },
  components: Component[],
): void {
  // an `edgeFade` on any layer, beside a mask or an animation of the same block on any layer
  judge(
    c,
    trees,
    composed,
    components,
    o =>
      isObj(o) && declsOf(o.style as never).some(d => d.edgeFade !== undefined),
    (w, _spec, say) => {
      const all = declPaths(w.style as never)
      for (const [layer, d] of all)
        if (d.edgeFade !== undefined)
          for (const [k, what] of Object.entries(EDGE_RIVALS))
            if (all.some(([, x]) => x[k as keyof Decl] !== undefined))
              say(keepOneEdge(k, what), `${layer}.edgeFade`)
    },
  )
  // a `bgClip` on any layer of a block whose base (or a `has` entry, merged into it) sets a `textFill`
  judge(
    c,
    trees,
    composed,
    components,
    o =>
      isObj(o) && declsOf(o.style as never).some(d => d.bgClip !== undefined),
    (w, _spec, say) => {
      const all = declPaths(w.style as never)
      if (
        !all.some(
          ([at, d]) =>
            d.textFill !== undefined &&
            (at === 'style.base' || at.startsWith('style.has')),
        )
      )
        return
      for (const [at, d] of all)
        if (d.bgClip !== undefined) say(CLIP_BESIDE_FILL, `${at}.bgClip`)
    },
  )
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
    const paths: string[] = []
    const what = new Set<string>()
    // a text's runs are spans inside the block: a run's own fill is painted over the block's clipped gradient
    // the compiler writes no run style on a code block, so none is a clash there
    const runs: unknown[] =
      Array.isArray(w.props?.runs) && w.props.level !== 'code'
        ? w.props.runs
        : []
    const decls: [string, Record<string, unknown>][] = [
      ...declPaths(style as never),
      ...runs.flatMap((r, i): [string, Record<string, unknown>][] =>
        isObj(r) && isObj(r.style) ? [[`props.runs[${i}].style`, r.style]] : [],
      ),
    ]
    for (const [layer, d] of decls)
      for (const k of Object.keys(d)) {
        // a base opacity is the pulse's resting value; a details' `summary` styles its summary, another element
        if (
          k === 'animate' ||
          k === 'summary' ||
          (loop === 'pulse' && layer === 'style.base' && k === 'opacity')
        )
          continue
        const props = propsOf(k as keyof Decl, d[k])
        const hit = props.some(p => /^animation(-|$)/.test(p))
          ? 'animation'
          : props.some(OWNS[loop].owns)
            ? OWNS[loop].what
            : undefined
        if (!hit) continue
        paths.push(`${layer}.${k}`)
        what.add(hit)
      }
    if (paths.length)
      say(drives(loop, [...what].join(' and '), paths), 'style.base.animate')
  })
}
