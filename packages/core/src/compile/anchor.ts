import type { Decl } from '../document/index.ts'

/** What a browser needs to place a layer against a named anchor and to flip it; where it lacks any, nothing is written and the layer opens centred, as without an `anchor`. */
const SUPPORT =
  '(position-area:block-end) and (position-try-fallbacks:flip-block) and (anchor-name:--a) and (position-anchor:--a)'
/** The layer's `position-area` for each side and align: logical, so a right-to-left page swaps `start` and `end`. */
const AREAS = {
  bottom: ['block-end', 'span-inline-end', 'span-inline-start'],
  top: ['block-start', 'span-inline-end', 'span-inline-start'],
  end: ['inline-end', 'span-block-end', 'span-block-start'],
  start: ['inline-start', 'span-block-end', 'span-block-start'],
} as const
/** The margin of the layer that faces the button: the flips swap it with its opposite, so the gap is always between the two. */
const FACING = {
  bottom: 'margin-block-start',
  top: 'margin-block-end',
  end: 'margin-inline-start',
  start: 'margin-inline-end',
} as const
const FLIPS =
  'position-try-fallbacks:flip-block,flip-inline,flip-block flip-inline'
const SIZE = '(width:anchor-size(width))'
const WIDTH = { button: 'width', 'min-button': 'min-width' } as const

type Anchor = NonNullable<Decl['anchor']>
/** The anchor of each layer that may hold one. */
export type Anchors = Partial<
  Record<'base' | 'tablet' | 'md' | 'sm' | 'phone', Anchor>
>
/** The widths a layer's own style sets (`width`, `min-width`) in each width layer: a width reset never overrides one of these. */
export type OwnWidths = Partial<
  Record<'tablet' | 'md' | 'sm' | 'phone', readonly string[]>
>
/** The width layers narrowest last: a width layer's anchor follows the wider anchors and leaves alone the own widths of its layer and the wider ones. */
const WIDTHS = ['tablet', 'md', 'sm', 'phone'] as const
type Width = (typeof WIDTHS)[number]
/** The layers an anchor sits in, in the order they are written. */
export const ANCHORED = ['base', ...WIDTHS] as const

/** The custom name of a layer's anchor: its page-unique id, with the dots of an unrolled id and the tilde of a repeat made safe for a name (neither is in an id, so two ids never meet). */
const nameOf = (id: string) =>
  `--s-a-${id.replace(/\./g, '_').replace(/~/g, '-')}`

/** The one rule of one layer: all four margins, the area, the flips, and what the width follows (a wider layer's width is taken back first, unless an own width of this layer or a wider one sets it). */
const rule = (
  cls: string,
  id: string,
  a: Anchor,
  wider: readonly Anchor[],
  owned: readonly string[],
) => {
  const own = a.width && WIDTH[a.width]
  const back = (['button', 'min-button'] as const)
    .filter(
      w =>
        w !== a.width &&
        wider.some(x => x.width === w) &&
        !owned.includes(WIDTH[w]),
    )
    .map(w => `${WIDTH[w]}:auto`)
  const [side, ...ends] = AREAS[a.side]
  const align = a.align === 'start' ? ends[0] : a.align === 'end' ? ends[1] : ''
  return (
    `.${cls}{margin:0${a.gap ? `;${FACING[a.side]}:${a.gap}px` : ''};position-anchor:${nameOf(id)};` +
    `position-area:${side}${align && ` ${align}`};${FLIPS}` +
    `${[...back, ...(own ? [`${own}:anchor-size(width)`] : [])].map(d => `;${d}`).join('')}}`
  )
}
const support = (a: Anchor | undefined) =>
  `@supports ${SUPPORT}${a?.width ? ` and ${SIZE}` : ''}`

/**
 * What a popover layer with an `anchor` writes besides its own rule (docs/overview.md): the name of its opener, and its placement against it, under `@supports`.
 * `base` follows the layer's base rule; `tablet`, `md`, `sm` and `phone` follow that width layer's own rule inside its media query (the caller wraps it), so a narrower layer's anchor
 * beats a wider layer's own `width` and a wider layer's anchor loses to a narrower layer's own.
 * The opener is every button that opens the layer by `toggle-popover` or `show-popover` (validation leaves one), found by its `commandfor`, which the compiler writes beside the layer's DOM id.
 */
export function anchorRules(
  domId: string,
  id: string,
  a: Anchors,
  own: OwnWidths = {},
) {
  const name = `[commandfor="${domId}"]:is([command="toggle-popover"],[command="show-popover"]){anchor-name:${nameOf(id)}}`
  const at = (layer: Width) => (cls: string) => {
    const x = a[layer]
    const reach = WIDTHS.slice(0, WIDTHS.indexOf(layer) + 1)
    return x
      ? `${support(x)}{${rule(
          cls,
          id,
          x,
          [a.base, ...reach.slice(0, -1).map(l => a[l])].filter(
            y => y !== undefined,
          ),
          reach.flatMap(l => own[l] ?? []),
        )}}`
      : ''
  }
  return {
    key: JSON.stringify([id, a.base, a.tablet, a.md, a.sm, a.phone, own]),
    base: (cls: string) =>
      `${support(a.base)}{${name}${a.base ? rule(cls, id, a.base, [], []) : ''}}`,
    tablet: at('tablet'),
    md: at('md'),
    sm: at('sm'),
    phone: at('phone'),
  }
}
