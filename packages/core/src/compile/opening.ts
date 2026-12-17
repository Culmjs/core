import type { Decl } from '../document/index.ts'
import { STYLE_GROUPS } from '../document/kinds.ts'
import { EASES, TRANSITIONS, declCss, type StyleCtx } from '../style/decl.ts'

/** The rules of `transition.opening` (docs/overview.md): a block that goes from `display:none` to shown plays its transition on the way in and on the way out. */
export type Opening = NonNullable<Decl['transition']>

/** The open layer's tail, as the state layers write it. */
const OPEN = ':where([open], :popover-open)'

/**
 * What a block starts from as it opens: the base values of the keys its open layer sets. A key the base does not set has no value to
 * restate and shows at once; `hidden`, `z` and `transition` are never restated. A layer that sets part of a transform restates all of base's.
 */
export function starting(
  base: Decl | undefined,
  layer: Decl | undefined,
  keys: readonly (keyof Decl)[],
  ctx: StyleCtx,
): string {
  const set = Object.keys(layer ?? {}).filter(
    k =>
      keys.includes(k as keyof Decl) &&
      k !== 'z' &&
      k !== 'hidden' &&
      k !== 'transition',
  ) as (keyof Decl)[]
  const moved = set.some(k => STYLE_GROUPS.TRANSFORM.includes(k))
  const from: Record<string, unknown> = {}
  for (const k of [
    ...set.filter(k => !STYLE_GROUPS.TRANSFORM.includes(k)),
    ...(moved ? STYLE_GROUPS.TRANSFORM : []),
  ])
    if (base?.[k] !== undefined) from[k] = base[k]
  return declCss(from as Decl, ctx, true)
}

/** A layer (a dialog or a popover): the starting rule of its open layer, and, where the browser keeps a closing layer in the top layer (`overlay`), the transition of its display and overlay. Elsewhere it closes at once, as it did. */
export const layerRules = (cls: string, t: Opening, start: string) =>
  (start ? `@starting-style{.${cls}${OPEN}{${start}}}` : '') +
  `@supports (overlay:auto){.${cls}{transition-property:${TRANSITIONS[t.what]},display,overlay;transition-behavior:allow-discrete}}`

/**
 * A block a state shows and hides: its transition holds `display` (`transition-behavior:allow-discrete`), and each layer that shows it starts from the base look. `shows` holds the selector and starting declarations of each layer that shows it, in order.
 * A layer (a dialog or a popover) that a state also hides is held by its `@supports (overlay:auto)` rule alone: holding `display` where the browser has no `overlay` would draw a closing modal out of the top layer.
 */
export const stateRules = (
  cls: string,
  t: Opening,
  shows: { sel: string; start: string }[],
  hold = true,
) =>
  (hold
    ? `.${cls}{transition-property:${TRANSITIONS[t.what]},display;transition-behavior:allow-discrete}`
    : '') +
  shows
    .filter(x => x.start)
    .map(x => `@starting-style{${x.sel}{${x.start}}}`)
    .join('')

/** A details: its content's height slides from 0 to the content's, and the content stays drawn while it closes. Only for a visitor who has not asked for less motion (`::details-content` is no element the page's `transition:none` reaches), and only where the browser has the pseudo-element. `display:flow-root` contains a floated child, which `overflow:clip` alone lets out of a zero-height box (the kit's accordion floats its answer). */
export const slideRules = (cls: string, t: Opening) =>
  `@media (prefers-reduced-motion:no-preference){@supports selector(::details-content){.${cls}{interpolate-size:allow-keywords}.${cls}::details-content{display:flow-root;height:0;overflow:clip;transition:height ${t.ms}ms ${EASES[t.ease]} ${t.delay ?? 0}ms,content-visibility ${t.ms}ms allow-discrete}.${cls}[open]::details-content{height:auto}}}`
