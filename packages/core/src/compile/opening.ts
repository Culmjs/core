import type { Decl } from '../document/index.ts'
import { ENDS, type WidthLayer } from '../document/layers.ts'
import { sharing } from './shareRules.ts'
import { restated } from '../style/openingPlan.ts'
import {
  EASES,
  TRANSITIONS,
  colorCss,
  declCss,
  type StyleCtx,
} from '../style/decl.ts'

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
  const at = { ...base, ...over } as Decl
  const from: Record<string, unknown> = {}
  for (const k of restated(at, layer, keys)) from[k] = at[k]
  return declCss(from as Decl, ctx, true)
}

/** The properties a transition holds so `display` (and, for a layer, `overlay`) changes at its end: a layer's are written only where the browser knows `overlay`, since a modal held without it would be drawn out of the top layer as it closes. */
const HELD = ',display'
const HELD_LAYER = ',display,overlay'

/**
 * The hold of a layer's or a state-shown block's own transition, written right after its base rule so that every later layer that sets its own `transition` wins over it (and carries the hold itself, see `held`).
 */
export const holdRules = (cls: string, t: Opening) =>
  `.${cls}{transition-property:${TRANSITIONS[t.what]}${HELD};transition-behavior:allow-discrete}`

/** `holdRules` of a dialog or a popover. `own`: some layer of its style sets its own `transition`, which reads the held names from `--s-hold`. */
export const holdLayer = (cls: string, t: Opening, own: boolean) =>
  `@supports (overlay:auto){.${cls}{transition-property:${TRANSITIONS[t.what]}${HELD_LAYER};transition-behavior:allow-discrete${own ? `;--s-hold:${HELD_LAYER}` : ''}}}`

/** A layer's own transition, with the held names added to its property list: the last `transition-property`, since a `follow` with a `lag` writes one of its own before it. */
export const held = (css: string, layer: boolean) => {
  const at = css.lastIndexOf('transition-property:')
  if (at < 0) return css
  const end = css.indexOf(';', at)
  const to = end < 0 ? css.length : end
  return `${css.slice(0, to)}${layer ? ' var(--s-hold,)' : HELD}${css.slice(to)}`
}

/** One selector for each class, the same but for the class, as one list. */
const each = (classes: string[]) => (tail: string) =>
  classes.map(c => `.${c}${tail}`).join(',')

/** What a class writes after its own base rules, for itself or for several classes at once. */
export type Late = (classes: string[]) => string

/**
 * The late rules each class writes: classes whose late rules are the same but for the class write them once, at the last one's place.
 * Down, not up: a class's late rules must follow its own base rule, which sets a `transition` too, and they follow its own `hold` rule as well, so they name what it holds. They pass only base rules of other classes, none of which writes a transition, a `::details-content` or a `::backdrop` for another details or dialog.
 */
export const lateRules = (
  all: readonly { cls: string; extra?: { late?: Late } }[],
): Map<string, { classes: string[]; write: Late }> => {
  const groups = new Map<string, { classes: string[]; write: Late }>()
  for (const { cls, extra } of all) {
    const late = extra?.late
    if (!late) continue
    const key = sharing.on ? late(['']) : cls
    const g = groups.get(key) ?? { classes: [], write: late }
    groups.set(key, g)
    g.classes.push(cls)
  }
  return new Map([...groups.values()].map(g => [g.classes.at(-1)!, g]))
}

/**
 * A details: its content's height slides from 0 to the content's, and the content stays drawn while it closes (`content-visibility` has the transition's delay too, so it is not skipped before the height reaches 0).
 * The content is clipped while it is closed or sliding, and only then: an open details at rest has `overflow:visible`, so a focus ring, a shadow or a tooltip at its edge is not cut. `overflow` flips to visible when the slide ends (a transition with no duration and a delay of the whole slide) and to `clip` at once on closing.
 * Only for a visitor who has not asked for less motion (`::details-content` is no element the page's `transition:none` reaches) and only where the browser has both the pseudo-element and `interpolate-size`; one that has the pseudo-element alone takes `rowRules`, and any other has the details as it was.
 * `display:flow-root` contains a floated child, which `overflow:clip` alone would let out of a zero-height box (the kit's accordion floats its answer).
 */
export const slideRules = (
  classes: string[],
  t: Opening,
  fold?: WidthLayer | 'never',
  /** A state shows and hides the details, so its `display` moves too (`held`). */
  shown = false,
) => {
  const s = each(classes)
  const delay = t.delay ?? 0
  const slide = `height ${t.ms}ms ${EASES[t.ease]} ${delay}ms,content-visibility ${t.ms}ms allow-discrete ${delay}ms`
  return `@media (prefers-reduced-motion:no-preference){@supports selector(::details-content) and (interpolate-size:allow-keywords){${s('')}{interpolate-size:allow-keywords}${s('::details-content')}{display:flow-root;height:0;overflow:clip;transition:${slide}}${s('[open]::details-content')}{height:auto;overflow:visible;transition:${slide},overflow 0s allow-discrete ${delay + t.ms}ms}${s(':has(:target)::details-content')}{transition:none}}}${rowRules(s, t, fold, shown)}`
}

/**
 * The same slide where the browser has no `interpolate-size` (Safari, Firefox): the content is a grid of one row, the wrapper `details` in elementsForm.ts writes round what it holds, and the row goes from 0fr to 1fr.
 * The browser's own `content-visibility:hidden` stays on a closed details, so find-in-page opens it and nothing in it takes focus or is read out. WebKit stops drawing the content the moment that value applies, whatever its transition, so a style query on `--s-do` keeps it off until the row has reached 0.
 * An address inside (`:target`) opens it at once: the browser scrolls there before the slide has made room.
 * `align-items:start` keeps the wrapper at its own height, so a child of `height:100%` is measured as in a block.
 */
const rowRules = (
  s: ReturnType<typeof each>,
  t: Opening,
  fold: WidthLayer | 'never' | undefined,
  shown: boolean,
) => {
  if (fold === 'never') return ''
  const delay = t.delay ?? 0
  const end = delay + t.ms
  const slide = `grid-template-rows ${t.ms}ms ${EASES[t.ease]} ${delay}ms`
  // these lists replace the class's own, so a `display` held there is named here too
  const [prop, dur, wait, how] = shown
    ? [',display', `,${t.ms}ms`, `,${delay}ms`, ',allow-discrete']
    : ['', '', '', '']
  // one entry for each property: CSS repeats a shorter list from its start, which would give `--s-do` the time of another
  const names = TRANSITIONS[t.what]
  const times = (v: string) => names.replace(/[^,]+/g, v)
  const own = `--s-do:0;transition-property:${names},--s-do${prop};transition-duration:${times(`${t.ms}ms`)},0s${dur};transition-delay:${times(`${delay}ms`)},${end}ms${wait};transition-behavior:${times('normal')},allow-discrete${how}`
  // past its width a fold shows the content whatever is open
  return `@media (prefers-reduced-motion:no-preference)${fold ? ` and (max-width:${ENDS[fold]}px)` : ''}{@supports selector(::details-content) and (not (interpolate-size:allow-keywords)){${s('')}{${own}}${s(':where([open])')}{--s-do:1;transition-delay:${times(`${delay}ms`)},0s${wait}}${s('::details-content')}{display:grid;grid-template:0fr/100%;align-items:start;overflow:clip;transition:${slide}}@container style(--s-do:1){${s('::details-content')}{content-visibility:visible}}${s('[open]::details-content')}{grid-template-rows:1fr;overflow:visible;transition:${slide},overflow 0s allow-discrete ${end}ms}${s('>div')}{min-height:0}${s(':has(:target)::details-content')}{transition:none}}}`
}

/**
 * A dialog's `::backdrop`: the fill its `backdrop` decl names (`none` is no dim), and, where the dialog's own opening plays, a fade of the backdrop's opacity that takes its ms, ease and delay from the dialog (`inherit`), so a layer that sets its own `transition` moves the backdrop with the panel.
 * The fade is held and stopped as the panel's is (the held names under the same `@supports`), and sits inside the reduced-motion query, since `:where(.s-site) *` does not match a pseudo-element: with less motion asked for, the fill shows at once.
 * A style id's variable reaches the backdrop only by inheriting it from the dialog, so its light value is the fallback where a browser does not.
 */
export const backdropFill = (
  cls: string,
  fill: NonNullable<Decl['backdrop']>,
  light?: (id: string) => string | undefined,
) =>
  `.${cls}::backdrop{background:${fill === 'none' ? 'transparent' : colorCss(fill, light)}}`

export const backdropFade: Late = classes => {
  const s = each(classes)
  return `@media (prefers-reduced-motion:no-preference){${s('::backdrop')}{opacity:0;transition-property:opacity;transition-duration:inherit;transition-timing-function:inherit;transition-delay:inherit}@supports (overlay:auto){${s('::backdrop')}{transition-property:opacity${HELD_LAYER};transition-behavior:allow-discrete}}${s('[open]::backdrop')}{opacity:1}@starting-style{${s('[open]::backdrop')}{opacity:0}}}`
}
