import type { Decl, Look, Node, Style } from '../document/index.ts'
import { itemStateOk } from '../document/app.ts'
import { whenDecls, WIDTH_LAYERS, type WidthLayer } from '../document/layers.ts'
import { shownOn, wrapping, type LayoutFlag } from './placement.ts'

export type Layer = 'base' | WidthLayer
/** The layers from the widest down: each inherits the one before it. */
const DOWN: readonly Layer[] = ['base', ...WIDTH_LAYERS]
type Align = NonNullable<Decl['align']>

export const interactiveLayers = [
  'hover',
  'pressed',
  'focus',
  'current',
  'open',
  'expanded',
  'checked',
  'invalid',
] as const

/** An aligned column of list rows shares a single grid track. Dropping that alignment restores flex. */
export function listDisplay(
  w: Node,
  layer: Layer,
  style: Style = w.style ?? {},
): { display: 'grid' | 'flex'; align: Align } | undefined {
  if (w.kind !== 'list' && !(w.kind === 'column' && w.repeat)) return
  const at = <K extends 'align' | 'direction'>(v: Layer, k: K): Decl[K] =>
    DOWN.slice(0, DOWN.indexOf(v) + 1)
      .reverse()
      .map(l => style[l]?.[k])
      .find(x => x !== undefined)
  const grid = (v: Layer) =>
    (at(v, 'align') === 'center' || at(v, 'align') === 'end') &&
    at(v, 'direction') !== 'row'
  const align = at(layer, 'align') ?? 'stretch'
  if (grid(layer)) return { display: 'grid', align }
  if (layer !== 'base' && grid(DOWN[DOWN.indexOf(layer) - 1]!))
    return { display: 'flex', align }
}

export const orderedBox = (w: Node, layout: LayoutFlag): boolean =>
  w.kind === 'box' &&
  !!layout &&
  !!w.children?.some(
    c =>
      c.style?.tablet?.order !== undefined ||
      (layout === true &&
        (c.style?.md?.order !== undefined ||
          c.style?.sm?.order !== undefined ||
          c.style?.phone?.order !== undefined)),
  )

/** A change in the placement/order of children can write a visible display for their parent. */
export function childLayoutDisplay(
  w: Node,
  layout: LayoutFlag,
): 'wrap' | 'ordered' | 'restore' | undefined {
  const tablet = layout === 'tablet'
  if (w.children?.some(c => wrapping(c, layout) && (!tablet || !wrapping(c))))
    return 'wrap'
  if (orderedBox(w, layout)) return 'ordered'
  if (
    layout &&
    w.children?.some(
      c =>
        wrapping(c, layout === true ? 'tablet' : false) && !wrapping(c, layout),
    )
  )
    return 'restore'
}

/** The widths a block can look different at, widest first: the three layouts, and the bands of `md` (640 to 767 px) and `sm` (601 to 639 px) between a tablet and a phone. */
export const WIDTHS = ['desktop', ...WIDTH_LAYERS] as const

/** Possible display at each width in this theme, before the late state visibility
 * rules. Keep the breakpoints distinct: a phone reset mustn't also reveal tablet. */
export function layoutDisplays(
  w: Node,
  dark: boolean,
  stateClamp = false,
  hovered = false,
): Record<(typeof WIDTHS)[number], boolean> {
  const s = w.style,
    base = s?.base?.hidden,
    tablet = s?.tablet?.hidden
  // the phone layout is inside sm and md too: the nearest of them that says, and what the layers above it say
  const bands = ['phone', 'sm', 'md'] as const
  const own = bands.findIndex(l => s?.[l]?.hidden !== undefined)
  const phone = own < 0 ? undefined : s![bands[own]!]!.hidden
  const above =
    [...bands.slice(own + 1), 'tablet' as const]
      .map(l => s?.[l]?.hidden)
      .find(h => h !== undefined) ?? base
  let visible = !base && !w.hide?.desktop
  // State layers precede dark and the breakpoint rules. Clamping supplies its own display.
  // :hover can change an existing box, but it can't supply the very first
  // box to hit-test. Count independent layout/state reveals before allowing it.
  if (
    s &&
    interactiveLayers.some(k => (k !== 'hover' || hovered) && s[k]?.clampLines)
  )
    visible = true
  if (dark && s?.dark?.hidden === true) visible = false
  if (dark && (s?.dark?.clampLines || (base && s?.dark?.hidden === false)))
    visible = true
  if (stateClamp) visible = true
  const desktop = visible
  if (base && tablet === false) visible = true
  if (tablet) visible = false
  if (
    s?.tablet?.clampLines ||
    listDisplay(w, 'tablet') ||
    childLayoutDisplay(w, 'tablet')
  )
    visible = true
  if (w.hide?.tablet) visible = false
  const onTablet = visible
  // a band keeps what the layer above it shows, unless it says
  const band = (l: 'md' | 'sm', wider: boolean, above: boolean | undefined) => {
    const own = s?.[l]?.hidden
    if (own === undefined || (dark && s?.dark?.hidden)) return wider
    return !own && (!!above || wider)
  }
  const md = band('md', onTablet, tablet ?? base)
  const sm = band('sm', md, s?.md?.hidden ?? tablet ?? base)
  if (
    w.hide?.desktop ||
    w.hide?.tablet ||
    s?.phone?.clampLines ||
    listDisplay(w, 'phone') ||
    childLayoutDisplay(w, true)
  )
    visible = true
  if (
    phone ??
    (tablet !== undefined ? tablet : s?.dark?.hidden !== false && base)
  )
    visible = false
  else if (phone === false && above) visible = true
  return {
    desktop,
    tablet: onTablet,
    md,
    sm,
    phone: visible && !w.hide?.phone,
  }
}

/** State shows/hides come last. A later hide for the same value wins; covering
 * every value with hides means the underlying layout display can never show. */
export function stateDisplay(
  w: Node,
  values: (name: string) => readonly string[] | 'cut' | undefined,
  clampCanShow: () => boolean,
): boolean | 'cut' | undefined {
  const whens = w.style?.when
  if (!whens?.length) return
  // a hover, dark or darkHover of an entry may show it: how many schemes and pointers hide it again is not worked out
  if (
    whens.some(x =>
      // some row may show it
      itemStateOk(x.state)
        ? whenDecls(x).some(([, d]) => d.hidden === false)
        : values(x.state) !== 'cut' &&
          values(x.state)?.includes(String(x.is)) &&
          whenDecls(x).some(([k, d]) => k !== 'decl' && d.hidden === false),
    )
  )
    return true
  const later = new Map<string, Set<string>>()
  for (let i = whens.length - 1; i >= 0; i--) {
    const { state, decl = {} } = whens[i]
    const is = String(whens[i].is)
    if (decl.hidden === undefined) continue
    const allowed = values(state)
    if (allowed === 'cut') return 'cut'
    if (!allowed?.includes(is)) continue
    const blocked = later.get(state) ?? new Set<string>()
    if (blocked.has(is)) continue
    if (!decl.hidden) return true
    blocked.add(is)
    if (blocked.size === allowed.length) return false
    later.set(state, blocked)
  }
  // A when clamp writes display before the breakpoint layers. It can supply
  // a box only if its value survives every later hide and some layout allows it.
  if (whens.some(x => x.decl?.clampLines) && clampCanShow()) {
    for (const { decl = {}, state, is: value } of whens) {
      const is = String(value)
      if (!decl.clampLines || later.get(state)?.has(is)) continue
      const allowed = values(state)
      if (allowed === 'cut') return 'cut'
      if (allowed?.includes(is)) return true
    }
  }
}

/** Pin validation and emission must agree on which rendered child can ever
 * be visible, including displays restored by a layout or declared state. */
export function visualChild(
  w: Node,
  scheme: Look['dark'],
  values: (name: string) => readonly string[] | 'cut' | undefined,
) {
  if (!(['desktop', 'tablet', 'phone'] as const).some(l => shownOn(w, l)))
    return false
  // written after every other display, so nothing hides it again
  if (w.style?.atWidth?.some(x => x.decl.hidden === false)) return true
  const canShow = (clamp: boolean) =>
    // `md` and `sm` hold from 601 to 767 px, which no layout below stands for
    w.style?.md?.hidden === false ||
    w.style?.sm?.hidden === false ||
    (scheme === 'auto' ? [false, true] : [scheme === 'dark']).some(dark =>
      Object.values(layoutDisplays(w, dark, clamp)).some(Boolean),
    )
  const ordinary = canShow(false)
  return stateDisplay(w, values, () => !ordinary && canShow(true)) ?? ordinary
}
