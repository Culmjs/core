import type { Color, Decl, Look, SiteStyles, Style } from '../document/index.ts'
import {
  contrast,
  darkOf,
  lineOf,
  luminance,
  mix,
  mutedOf,
  siteColors,
} from '../style/colors.ts'
import { SITE_HEX, onAccent } from '../style/look.ts'

/** WCAG 1.4.11: the least contrast of a graphic that says a state. */
const MIN = 3
const MARKS = ['bg', 'brand', 'ink'] as const
type Mark = (typeof MARKS)[number]

/** A colour as a hex and its strength in one scheme; undefined for a site colour that cannot be read. */
export function hexOf(
  c: Color,
  look: Look,
  colours: SiteStyles['colors'],
  scheme: 'light' | 'dark',
): { hex: string; alpha: number } | undefined {
  const pal = siteColors(look)[scheme]
  const site = (id: string) => {
    const c = colours.find(x => x.id === id)
    if (!c || !SITE_HEX.test(c.value)) return
    return scheme === 'light' ? c.value : (c.darkValue ?? darkOf(look, c.value))
  }
  const deep = luminance(pal.ink) < luminance(pal.bg)
  const accent = look.accent ?? pal.brand
  const named: Record<string, string> = {
    ...pal,
    muted: mutedOf(pal),
    line: lineOf(pal),
    accent,
    'on-accent': look.accent ? onAccent(look) : pal.bg,
    accentSoft: mix(pal.bg, accent, 0.12),
    deep: deep ? pal.ink : pal.bg,
    'on-deep': deep ? pal.bg : pal.ink,
  }
  let hex: string | undefined
  let alpha = 1
  if (typeof c === 'string') hex = c.startsWith('#') ? c : named[c]
  else if ('mix' in c) {
    const [a, b] = [site(c.mix[0].style), site(c.mix[1].style)]
    hex = a && b && mix(a, b, c.mix[2] / 100)
  } else {
    hex = site(c.style)
    if ('alpha' in c) alpha = c.alpha
  }
  if (!hex) return
  if (hex.length === 9) alpha *= parseInt(hex.slice(7), 16) / 255
  return { hex: hex.slice(0, 7), alpha }
}

/**
 * The colour of a drawn control's mark where its author sets none and the kind's own (`own`) would not show on the fill the ticked control has: the
 * `checked` fill, or the `base` one, and in dark the `dark` one, which is written after both. `light` goes with the fill it is for, `dark` is for the
 * dark scheme; absent where the mark already shows. shortcut: a fill of another layer (a width, hover, an `atWidth` entry) or a gradient is not read; the caller asks again for the fill of a `when` entry, read them if a kit tints a ticked box so.
 */
export function markColours(
  st: Style,
  own: Mark,
  look: Look,
  colours: SiteStyles['colors'],
): { light?: Mark; dark?: Mark } {
  const fillOf = (d: Decl | undefined): Color | undefined =>
    d?.input?.bg ?? d?.bg
  const set = (d: Decl | undefined) => d?.mark?.color !== undefined
  const light = fillOf(st.checked) ?? fillOf(st.base)
  const dark = fillOf(st.dark) ?? light
  if (set(st.base) || set(st.checked) || (!light && !dark)) return {}
  const palette = siteColors(look)
  /** The contrast of a mark on a fill in one scheme; a fill that cannot be read counts as one the mark shows on. */
  const shows = (
    mark: Mark,
    fill: Color | undefined,
    scheme: 'light' | 'dark',
  ) => {
    const pal = palette[scheme]
    const paint = hexOf(
      fill ?? (own === 'bg' ? 'brand' : 'bg'),
      look,
      colours,
      scheme,
    )
    if (!paint) return MIN
    return contrast(pal[mark], mix(pal.bg, paint.hex, paint.alpha))
  }
  const order = [own, ...MARKS.filter(m => m !== own)]
  const best = (score: (m: Mark) => number) =>
    order.find(m => score(m) >= MIN) ??
    order.reduce((a, b) => (score(b) > score(a) ? b : a))
  const inLight = (m: Mark) => shows(m, light, 'light')
  const inDark = (m: Mark) => shows(m, dark, 'dark')
  // one colour for both schemes where one shows in both, so the dark layer stays empty
  const both = order.find(m => inLight(m) >= MIN && inDark(m) >= MIN)
  const l = inLight(own) >= MIN ? own : (both ?? best(inLight))
  const d = inDark(l) >= MIN ? l : best(inDark)
  return {
    ...(l !== own && { light: l }),
    ...(d !== l && !set(st.dark) && { dark: d }),
  }
}
