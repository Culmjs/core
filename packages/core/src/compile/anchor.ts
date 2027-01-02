import type { Decl } from '../document/index.ts'
import type { HtmlNode } from './html.ts'

/** What a browser needs to place a layer against a named anchor and to flip it; where it lacks any, nothing is written and the layer opens centred, as without an `anchor`. */
const SUPPORT =
  '(position-area:block-end) and (position-try-fallbacks:flip-block) and (anchor-name:--a) and (position-anchor:--a)'
/**
 * The rule of a block with `arrow`: its middle is held between the layer's two edges and the middle of the button, on both axes, so it stands on the edge that faces the
 * button whichever side the browser opened the layer on. The layer gets a name that only the blocks in it see. A browser that cannot do this hides the block, whatever a later layer shows.
 */
export const arrowRule = (cls: string) => {
  const on = `${SUPPORT} and (anchor-scope:--a)`
  const hold = (from: string, to: string) =>
    `clamp(anchor(--s-pop ${from}),anchor(var(--s-a) center),anchor(--s-pop ${to}))`
  return (
    `@supports ${on}{[popover]:has(.${cls}){anchor-name:--s-pop;anchor-scope:--s-pop}` +
    `.${cls}{position:fixed;position-anchor:var(--s-a);inset:auto;margin:0;left:${hold('left', 'right')};top:${hold('top', 'bottom')};translate:-50% -50%}}` +
    `@supports not (${on}){.${cls}{display:none!important}}`
  )
}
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
/** What a layer's own style says of its width, in each layer that says it: whether it is its content's (`fit`), and its `max-width` as css. */
export type Fit = {
  width: Partial<Record<Layer, boolean>>
  max: Partial<Record<Layer, string>>
  /** A layer that is not the base or a width layer sets a maximum: it is written before the width layers, which then write none. */
  maxElsewhere: boolean
}
/** The width layers narrowest last: a width layer's anchor follows the wider anchors and leaves alone the own widths of its layer and the wider ones. */
const WIDTHS = ['tablet', 'md', 'sm', 'phone'] as const
type Width = (typeof WIDTHS)[number]
/** The layers an anchor sits in, in the order they are written. */
export const ANCHORED = ['base', ...WIDTHS] as const
type Layer = (typeof ANCHORED)[number]

/** The custom name of a layer's anchor: its page-unique id, with the dots of an unrolled id and the tilde of a repeat made safe for a name (neither is in an id, so two ids never meet). */
const nameOf = (id: string) =>
  `--s-a-${id.replace(/\./g, '_').replace(/~/g, '-')}`

/**
 * Writes an anchored layer's name on its own elements: on every button that opens it by `toggle-popover` or `show-popover`, or on hover alone (validation leaves one),
 * and on the layer as `--s-a`, which its rule reads. In no rule, so layers of one look share a class and its rules, however many rows have one.
 */
export function nameAnchors(
  site: HtmlNode,
  anchored: ReadonlyMap<string, string>,
) {
  const walk = (e: HtmlNode | string) => {
    if (typeof e === 'string') return
    const a = e.attrs
    const own = a?.popover !== undefined && anchored.get(String(a.id))
    const opens = anchored.get(
      ['toggle-popover', 'show-popover'].includes(String(a?.command))
        ? String(a!.commandfor)
        : // a link or a submit that opens it on hover names it here
          String(a?.['data-hover']),
    )
    for (const css of [
      own && `--s-a:${nameOf(own)}`,
      opens && `anchor-name:${nameOf(opens)}`,
    ])
      if (css) a!.style = `${a!.style ? `${a!.style};` : ''}${css}`
    e.children?.forEach(walk)
  }
  if (anchored.size) walk(site)
}

const CONTENT = ';width:max-content'
/** The sides whose `position-area` alone is as wide as the window: there the room beside the button squeezes no layer. */
const roomy = (a: Anchor) =>
  (a.side === 'bottom' || a.side === 'top') &&
  (a.align === undefined || a.align === 'center')

/**
 * What a layer as wide as its content adds to its rule, for each layer that changes it. A popover shrinks to the room beside its button, down to a
 * letter a line, so it would always fit and never flip. It keeps its content's width instead and flips when that does not fit. Where it fits on
 * neither side it opens under the button (over it for `top`), as wide as the window lets it: the last position, `@position-try`, where a long text
 * wraps. Its maximum, its own or none, is held to the window less the gap, for a layer that does not fit even there; `min()` takes no `fit-content`,
 * which is left as it is. A width of its own, in the layers that set one, stands as without this.
 */
const contentWidth = (a: Anchors, fit: Fit | undefined) => {
  const out = new Map<Layer, { hold: string; last: string }>()
  if (!fit || ANCHORED.every(l => !a[l] || roomy(a[l]))) return out
  let content = true,
    max = 'none',
    anchor: Anchor | undefined,
    held = false,
    owned = false,
    button = false
  for (const l of ANCHORED) {
    const x = a[l]
    content = fit.width[l] ?? content
    max = fit.max[l] ?? max
    if (l !== 'base') owned ||= fit.width[l] !== undefined
    // the anchor's own width, and the width a narrower anchor takes back
    if (x?.width === 'button') content = false
    else if (x && button && !owned) content = true
    button ||= x?.width === 'button'
    anchor = x ?? anchor
    if (!anchor || !(x || l in fit.width || l in fit.max)) continue
    const gap = anchor.gap ? `${anchor.gap}px` : '',
      room = gap ? `calc(100vw - ${gap})` : '100vw',
      most = (v: string) =>
        max === 'fit-content' || (fit.maxElsewhere && l !== 'base')
          ? ''
          : `;max-width:${v}`
    if (content) {
      const side = anchor.side === 'top' ? 'top' : 'bottom',
        // named by what it says (`--s-b4`: the bottom, a gap of 4), so the layers that say the same share one; never longer than a name of the layer's own
        name = `--s-${side[0]}${anchor.gap || ''}`
      out.set(l, {
        hold: `${CONTENT}${most(max === 'none' ? room : `min(${max},${room})`)};${FLIPS},${name},${name} flip-block`,
        last: `@position-try ${name}{position-area:${AREAS[side][0]};margin:0${gap && `;${FACING[side]}:${gap}`};width:fit-content}`,
      })
    } else if (held) out.set(l, { hold: `${most(max)};${FLIPS}`, last: '' })
    held ||= content
  }
  return out
}

/** The one rule of one layer: all four margins, the area, the flips, and what the width follows (a wider layer's width is taken back first, unless an own width of this layer or a wider one sets it). */
const rule = (
  cls: string,
  a: Anchor,
  wider: readonly Anchor[],
  owned: readonly string[],
  hold: string,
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
    // the content's width, stated whole, takes back any other
    .filter(d => !(hold.startsWith(CONTENT) && d === 'width:auto'))
  const [side, ...ends] = AREAS[a.side]
  const align = a.align === 'start' ? ends[0] : a.align === 'end' ? ends[1] : ''
  return (
    `.${cls}{position-anchor:var(--s-a);margin:0${a.gap ? `;${FACING[a.side]}:${a.gap}px` : ''};` +
    `position-area:${side}${align && ` ${align}`}${hold ? '' : `;${FLIPS}`}` +
    `${[...back, ...(own ? [`${own}:anchor-size(width)`] : [])].map(d => `;${d}`).join('')}${hold}}`
  )
}
const support = (a: Anchor | undefined) =>
  `@supports ${SUPPORT}${a?.width ? ` and ${SIZE}` : ''}`

/**
 * What a popover layer with an `anchor` writes besides its own rule (docs/overview.md): its placement against its opener, under `@supports`. `nameAnchors` says which that is.
 * `base` follows the layer's base rule; `tablet`, `md`, `sm` and `phone` follow that width layer's own rule inside its media query (the caller wraps it), so a narrower layer's anchor
 * beats a wider layer's own `width` and a wider layer's anchor loses to a narrower layer's own.
 */
export function anchorRules(a: Anchors, own: OwnWidths = {}, fit?: Fit) {
  const widths = contentWidth(a, fit)
  const at = (layer: Width) => (cls: string) => {
    const x = a[layer]
    const { hold = '', last = '' } = widths.get(layer) ?? {}
    // a width of the layer's own changes what a wider layer's anchor holds
    if (!x)
      return hold && `${support(undefined)}{.${cls}{${hold.slice(1)}}${last}}`
    const reach = WIDTHS.slice(0, WIDTHS.indexOf(layer) + 1)
    const wider = [a.base, ...reach.slice(0, -1).map(l => a[l])]
    return `${support(x)}{${rule(
      cls,
      x,
      wider.filter(y => y !== undefined),
      reach.flatMap(l => own[l] ?? []),
      hold,
    )}${last}}`
  }
  return {
    key: JSON.stringify([
      a.base,
      a.tablet,
      a.md,
      a.sm,
      a.phone,
      own,
      [...widths],
    ]),
    base: (cls: string) =>
      a.base
        ? `${support(a.base)}{${rule(cls, a.base, [], [], widths.get('base')?.hold ?? '')}${widths.get('base')?.last ?? ''}}`
        : '',
    tablet: at('tablet'),
    md: at('md'),
    sm: at('sm'),
    phone: at('phone'),
  }
}
