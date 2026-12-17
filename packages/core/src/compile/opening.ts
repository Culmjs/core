import type { Decl } from '../document/index.ts'
import { STYLE_GROUPS } from '../document/kinds.ts'
import { NOT_RESTATED } from '../document/layers.ts'
import { EASES, TRANSITIONS, declCss, type StyleCtx } from '../style/decl.ts'

/** The rules of `transition.opening` (docs/overview.md): a block that goes from `display:none` to shown plays its transition on the way in and on the way out. */
export type Opening = NonNullable<Decl['transition']>

/** The open layer's tail, as the state layers write it. */
export const OPEN = ':where([open], :popover-open)'

/**
 * What a block starts from as it opens: the base values of the keys its open look sets. A key the base does not set has no value to
 * restate and shows at once; `hidden`, `z` and `transition` are never restated. A layer that sets part of a transform restates all of base's.
 * `over` is a layer that wins over base where the starting rule is written (the dark scheme): its values stand in for base's.
 */
export function starting(
  base: Decl | undefined,
  layer: Decl | undefined,
  keys: readonly (keyof Decl)[],
  ctx: StyleCtx,
  over?: Decl,
): string {
  const set = Object.keys(layer ?? {}).filter(
    k => keys.includes(k as keyof Decl) && !NOT_RESTATED.includes(k),
  ) as (keyof Decl)[]
  const moved = set.some(k => STYLE_GROUPS.TRANSFORM.includes(k))
  const at = { ...base, ...over } as Decl
  const from: Record<string, unknown> = {}
  for (const k of [
    ...set.filter(k => !STYLE_GROUPS.TRANSFORM.includes(k)),
    ...(moved ? STYLE_GROUPS.TRANSFORM : []),
  ])
    if (at[k] !== undefined) from[k] = at[k]
  return declCss(from as Decl, ctx, true)
}

/** The properties a transition holds so `display` (and, for a layer, `overlay`) changes at its end: a layer's are written only where the browser knows `overlay`, since a modal held without it would be drawn out of the top layer as it closes. */
const HELD = ',display'
const HELD_LAYER = ',display,overlay'

/**
 * The hold of a layer's or a state-shown block's own transition, written right after its base rule so that every later layer that sets its own `transition` wins over it (and carries the hold itself, see `held`).
 * `layer`: a dialog or a popover. `own`: some layer sets its own `transition`, which reads the held names from `--s-hold`.
 */
export const holdRules = (
  cls: string,
  t: Opening,
  layer: boolean,
  own: boolean,
) =>
  layer
    ? `@supports (overlay:auto){.${cls}{transition-property:${TRANSITIONS[t.what]}${HELD_LAYER};transition-behavior:allow-discrete${own ? `;--s-hold:${HELD_LAYER}` : ''}}}`
    : `.${cls}{transition-property:${TRANSITIONS[t.what]}${HELD};transition-behavior:allow-discrete}`

/** A layer's own transition, with the held names added to its property list. */
export const held = (css: string, layer: boolean) =>
  css.replace(
    /transition-property:([^;]+)/,
    (_, p: string) =>
      `transition-property:${p}${layer ? ' var(--s-hold,)' : HELD}`,
  )

/**
 * A details: its content's height slides from 0 to the content's, and the content stays drawn while it closes (`content-visibility` has the transition's delay too, so it is not skipped before the height reaches 0).
 * The content is clipped while it is closed or sliding, and only then: an open details at rest has `overflow:visible`, so a focus ring, a shadow or a tooltip at its edge is not cut. `overflow` flips to visible when the slide ends (a transition with no duration and a delay of the whole slide) and to `clip` at once on closing.
 * Only for a visitor who has not asked for less motion (`::details-content` is no element the page's `transition:none` reaches) and only where the browser has both the pseudo-element and `interpolate-size`; elsewhere the details is as it was.
 * `display:flow-root` contains a floated child, which `overflow:clip` alone would let out of a zero-height box (the kit's accordion floats its answer).
 */
export const slideRules = (cls: string, t: Opening) => {
  const delay = t.delay ?? 0
  const slide = `height ${t.ms}ms ${EASES[t.ease]} ${delay}ms,content-visibility ${t.ms}ms allow-discrete ${delay}ms`
  return `@media (prefers-reduced-motion:no-preference){@supports selector(::details-content) and (interpolate-size:allow-keywords){.${cls}{interpolate-size:allow-keywords}.${cls}::details-content{display:flow-root;height:0;overflow:clip;transition:${slide}}.${cls}[open]::details-content{height:auto;overflow:visible;transition:${slide},overflow 0s allow-discrete ${delay + t.ms}ms}}}`
}
