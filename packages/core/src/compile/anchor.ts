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
const WIDE = [
  ['tablet', 1024],
  ['phone', 600],
] as const

type Anchor = NonNullable<Decl['anchor']>
/** The anchor of each layer that may hold one. */
export type Anchors = { base?: Anchor; tablet?: Anchor; phone?: Anchor }

/** The custom name of a layer's anchor: its page-unique id, with the dots of an unrolled id and the tilde of a repeat made safe for a name (neither is in an id, so two ids never meet). */
const nameOf = (id: string) =>
  `--s-a-${id.replace(/\./g, '_').replace(/~/g, '-')}`

/** The one rule of one layer: all four margins, the area, the flips, and what the width follows (a wider layer's width is taken back first). */
const rule = (cls: string, id: string, a: Anchor, wider: readonly Anchor[]) => {
  const own = a.width && WIDTH[a.width]
  const back = (['button', 'min-button'] as const)
    .filter(w => w !== a.width && wider.some(x => x.width === w))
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
 * `base` follows the layer's base rule; `widths` is written with the layers that react to a state and before the layer's own width rules, so a width layer's own `width` still wins.
 * The opener is every button that opens the layer by `toggle-popover` or `show-popover` (validation leaves one), found by its `commandfor`, which the compiler writes beside the layer's DOM id.
 */
export function anchorRules(domId: string, id: string, a: Anchors) {
  const name = `[commandfor="${domId}"]:is([command="toggle-popover"],[command="show-popover"]){anchor-name:${nameOf(id)}}`
  return {
    key: JSON.stringify([id, a.base, a.tablet, a.phone]),
    base: (cls: string) =>
      `${support(a.base)}{${name}${a.base ? rule(cls, id, a.base, []) : ''}}`,
    widths: (cls: string) =>
      WIDE.map(([layer, px], i) => {
        const x = a[layer]
        return x
          ? `@media (max-width: ${px}px){${support(x)}{${rule(
              cls,
              id,
              x,
              [a.base, ...WIDE.slice(0, i).map(([l]) => a[l])].filter(
                y => y !== undefined,
              ),
            )}}}`
          : ''
      }).join(''),
  }
}
