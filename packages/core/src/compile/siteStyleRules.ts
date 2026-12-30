import { declsOf } from '../document/layers.ts'
import type { Decl, Node } from '../document/index.ts'
import { declCss, type StyleCtx } from '../style/decl.ts'
import {
  APPEAR_SUPPORT,
  APPEAR_PART,
  appearFrames,
  appearProduct,
  appearRange,
  appearTrack,
} from './appear.ts'
import { ANCHORED, anchorRules, type Fit } from './anchor.ts'
import { SAFE_ID } from './elementsBase.ts'

/** The rules only a site has: a layer beside its button, what scrolling or the pointer moves, and the widths the editor shows. */

/** The widths a style layer sets of its own, for the anchor to leave alone. */
const ownWidths = (d: Decl | undefined) =>
  [
    d?.width !== undefined && 'width',
    d?.minWidth !== undefined && 'min-width',
  ].filter(x => x !== false)

/**
 * What an anchor may hold to the content's width: nothing where the width comes from elsewhere (`other`: a ratio and a height, a width container) or
 * a layer outside the base and the width layers (a state, an `atWidth`) sets one, which the anchor would not follow.
 */
const contentWide = (
  st: NonNullable<Node['style']>,
  other: boolean,
  ctx: StyleCtx,
): Fit | undefined => {
  const set = ANCHORED.map(l => st[l])
  const elsewhere = declsOf(st).filter(d => !set.includes(d))
  if (other || elsewhere.some(d => d.width !== undefined)) return undefined
  const said: Fit = {
    width: {},
    max: {},
    maxElsewhere: elsewhere.some(d => d.maxWidth !== undefined),
  }
  for (const l of ANCHORED) {
    const { width, maxWidth } = st[l] ?? {}
    if (width !== undefined) said.width[l] = width === 'fit'
    if (maxWidth !== undefined)
      said.max[l] = declCss({ maxWidth }, ctx).slice('max-width:'.length)
  }
  return said
}

/** A popover's `anchor`: its opener's name and its place against it. */
export function anchored(
  w: Node,
  st: NonNullable<Node['style']>,
  other: boolean,
  ctx: StyleCtx,
) {
  const layer = w.props?.layer
  if (
    (layer !== 'popover-auto' && layer !== 'popover-manual') ||
    !SAFE_ID.test(w.id) ||
    !ANCHORED.some(l => st[l]?.anchor)
  )
    return undefined
  return anchorRules(
    Object.fromEntries(ANCHORED.map(l => [l, st[l]?.anchor])),
    {
      tablet: ownWidths(st.tablet),
      md: ownWidths(st.md),
      sm: ownWidths(st.sm),
      phone: ownWidths(st.phone),
    },
    contentWide(st, other, ctx),
  )
}

type Rules = (
  layer: 'tablet' | 'md' | 'sm' | 'phone',
  at: (c: string) => string,
  summary: (c: string) => string,
) => string
/** The width layers on the editor's canvas, which says the width by a class. */
export const editorWidths = (rules: Rules): string =>
  rules(
    'tablet',
    c => `:where(.s-site--tablet, .s-site--phone) .${c}`,
    c => `:where(.s-site--tablet, .s-site--phone) .${c}>summary`,
  ) +
  // the tablet view is 834 px wide, wider than md and sm
  rules(
    'md',
    c => `:where(.s-site--phone) .${c}`,
    c => `:where(.s-site--phone) .${c}>summary`,
  ) +
  rules(
    'sm',
    c => `:where(.s-site--phone) .${c}`,
    c => `:where(.s-site--phone) .${c}>summary`,
  ) +
  rules(
    'phone',
    c => `:where(.s-site--phone) .${c}`,
    c => `:where(.s-site--phone) .${c}>summary`,
  )

/** The rules of the blocks that react to the page's scroll, and of those that light up under the pointer. */
export function scrollRules({
  appearing,
  revealed,
  sided,
  spotty,
  classOf,
  clsOf,
  faded,
}: {
  appearing: ReadonlyMap<number, string[]>
  revealed: string[]
  sided: { id: string; w: number; min: number }[]
  spotty: string[]
  classOf: ReadonlyMap<string, string>
  clsOf: (ids: string[]) => string[]
  /** a motion of the page's script fades one of them */
  faded: boolean
}): string {
  let css = ''
  // appearAfter: hidden until the page has scrolled that far, only where the browser can tie an animation to the page's scroll and the visitor has not asked for less motion; everywhere else the block simply shows.
  if (appearing.size)
    css += `@media (prefers-reduced-motion: no-preference){@supports ${APPEAR_SUPPORT}{${appearFrames('s-appear', faded ? APPEAR_PART : undefined)}${[
      ...appearing,
    ]
      .map(
        ([vh, ids]) =>
          `${clsOf(ids)
            .map(c => `.${c}`)
            .join(
              ',',
            )}{animation:${appearTrack()};animation-timeline:scroll(root);animation-range:${appearRange(vh)}${faded ? ';' + appearProduct : ''}}`,
      )
      .join('')}}}`
  // reveal: the footer's wrapper stays at the foot of the window and the page, opaque and above it, scrolls off to uncover it. Wide and tall windows only: a footer taller than the window could not be read.
  if (revealed.length)
    css += `@media (min-width:601px) and (min-height:561px){${revealed.map(id => `.s-site:has(.${classOf.get(id)})`).join(',')}{isolation:isolate}${revealed.map(id => `.s-site:has(.${classOf.get(id)})>.s-footer`).join(',')}{position:sticky;bottom:0;z-index:-1;background-color:var(--s-bg)}${revealed.map(id => `.s-site:has(.${classOf.get(id)})>main`).join(',')}{position:relative;background-color:var(--s-bg)}}`
  // side: from its `min` up (901 px, or past the layer `foldOn` names) the header is a sticky left column and the page and footer stack beside it; narrower, the header stays the bar it is.
  // A column covers nothing above an anchor, so the page's scroll-padding for a header bar is taken back.
  for (const at of new Set(sided.map(s => s.min)))
    css += `@media (min-width:${at}px){${sided
      .filter(s => s.min === at)
      .map(({ id, w }) => {
        const c = `:has(.${classOf.get(id)})`
        const s = `.s-site${c}`
        return `html${c}{scroll-padding-top:0}${s}{display:grid;grid-template-columns:${w}px minmax(0,1fr);grid-template-rows:1fr auto}${s}>.s-header{grid-row:1/3;grid-column:1;position:sticky;top:0;height:100vh;height:100dvh;overflow:auto;align-self:start}${s}>.s-header>*{height:100%}${s}>main{grid-column:2;grid-row:1}${s}>.s-footer{grid-column:2;grid-row:2}`
      })
      .join('')}}`
  // spotlight sits in a ::after under the content, as grain does in a ::before (the glow itself is --s-sp, written by the block's layers)
  if (spotty.length) {
    const g = clsOf(spotty)
    css += `:where(${g.map(c => `.${c}`).join(',')}){position:relative;isolation:isolate}${g.map(c => `.${c}::after`).join(',')}{content:"";position:absolute;inset:0;z-index:-1;pointer-events:none;border-radius:inherit;background:var(--s-sp)}`
  }
  return css
}

/** `appearAfter` and `pulse` on one block: the two animations in one rule. */
export function appearPulses(
  appearing: ReadonlyMap<number, string[]>,
  pulseClasses: ReadonlySet<string>,
  clsOf: (ids: string[]) => string[],
): string {
  const both = [...appearing].flatMap(([vh, ids]) => {
    const cls = clsOf(ids).filter(c => pulseClasses.has(c))
    return cls.length ? [{ vh, cls }] : []
  })
  return !both.length
    ? ''
    : `@media (prefers-reduced-motion: no-preference){@supports ${APPEAR_SUPPORT}{${both
        .map(
          ({ vh, cls }) =>
            `${cls.map(c => `.${c}`).join(',')}{animation:var(--s-pu,none),${appearTrack()};animation-timeline:auto,scroll(root);animation-range:normal,${appearRange(vh)}}`,
        )
        .join('')}}}`
}
