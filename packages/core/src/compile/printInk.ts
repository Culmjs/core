// The colour of words on a printed page whose ground is not printed.
import type {
  Color,
  Decl,
  Look,
  Node,
  Run,
  SceneMark,
  SiteStyles,
  Style,
} from '../document/index.ts'
import { tabsOf } from '../document/tabs.ts'
import { effectivePlacement } from '../layout/placement.ts'
import { contrast, mix, siteColors } from '../style/colors.ts'
import { withTextStyle } from './stylesRules.ts'
import { hexOf } from './tickMark.ts'

/** The kinds a printed page has no use for. */
export const NOT_PRINTED = new Set(['button', 'menu', 'video', 'embed'])
/** WCAG 1.4.3: the least contrast of words. */
const MIN = 4.5
const WHITE = '#ffffff'

/** Whether `print` takes the page's ground away: only where the site has a light scheme whose words read on white. */
export const printsWhite = (look: Look) =>
  look.dark !== 'dark' && contrast(look.ink, WHITE) >= MIN

/** The colours a piece of ground may have; undefined where it cannot be told (a picture). */
type Ground = string[] | undefined
type Paint = { hex: string; alpha: number }
/** Rules of a block for print: what follows its class in the selector, and the declarations. */
export type InkRules = [tail: string, css: string][]
type Held = {
  /** The ground on the screen, and what is left of it in print. */
  screen: Ground
  left: Ground
  /** Whether the words may have lost their ground. */
  lost: boolean
  color: Paint | undefined
  links: Color | 'inherit'
}

const filled = (d: Decl) => !!(d.bg || d.gradient || d.bgImage)
const isPicture = (w: Node) => w.kind === 'image' || w.kind === 'shape'

/**
 * The rules that give words a colour which reads on a printed page, where the ground they had is not printed: by node id, and `<id>:run<i>` for a run or a
 * link. A ground goes with the page's own, a video or an embed behind the words, a shader, a hidden picture, or a fill that `print` replaces. Words on a
 * picture, which prints, keep their colour, and so do words that read no better on the screen.
 * shortcut: a fill or a colour of a `when`, `atWidth` or state layer is not read, and a block over another is taken to cover it; read them if a site gives its words their ground so.
 */
export function printInk(
  tree: Node,
  look: Look,
  styles: Pick<SiteStyles, 'colors' | 'text' | 'links'>,
): Map<string, InkRules> {
  const out = new Map<string, InkRules>()
  const scheme = look.dark === 'dark' ? 'dark' : 'light'
  const pal = siteColors(look)[scheme]
  const paint = (c: Color | undefined, alpha = 1): Paint | undefined => {
    const p = c && hexOf(c, look, styles.colors, scheme)
    return p && { hex: p.hex, alpha: p.alpha * alpha }
  }
  // a printed page is as wide as a tablet
  const seen = (st: Style): Decl => ({
    ...st.base,
    ...st.tablet,
    ...st.md,
    ...(scheme === 'dark' && st.dark),
  })
  /** The ground `d` makes over another. */
  const over = (under: Ground, d: Decl): Ground => {
    if (d.bgImage) return
    const lay = (g: Ground, c: Color, alpha?: number): Ground => {
      const p = paint(c, alpha)
      if (!p) return
      return p.alpha === 1 ? [p.hex] : g?.map(u => mix(u, p.hex, p.alpha))
    }
    const flat = d.bg === undefined ? under : lay(under, d.bg)
    if (!d.gradient) return flat
    const stops = d.gradient.stops.map(s => lay(flat, s.color, s.alpha))
    return stops.every(s => s) ? stops.flatMap(s => s!) : undefined
  }
  const worst = (c: Paint, g: string[]) =>
    Math.min(...g.map(u => contrast(mix(u, c.hex, c.alpha), u)))
  const place = (w: Node) => {
    const { mode } = effectivePlacement(w)
    const d = seen(w.style ?? {})
    return {
      behind: mode === 'behind' || (d.z ?? 0) < 0,
      layered:
        mode === 'front' ||
        mode === 'behind' ||
        d.position === 'absolute' ||
        d.z !== undefined,
      floats: !!d.pin || d.position === 'fixed',
    }
  }
  /** Whether a block under its siblings gives them a ground that print leaves out (`gone`) or one that cannot be told (`unknown`). */
  const gives = (w: Node): { gone: boolean; unknown: boolean } => {
    const d = seen(w.style ?? {})
    const { behind, floats } = place(w)
    const off =
      w.style?.print?.hidden ??
      (NOT_PRINTED.has(w.kind) || floats || d.hidden === true)
    const video = w.kind === 'video' || w.kind === 'embed'
    if (off)
      return {
        gone:
          (video || isPicture(w) || filled(d)) &&
          !d.hidden &&
          (!floats || behind),
        unknown: false,
      }
    if (video || isPicture(w) || d.bgImage)
      return { gone: false, unknown: true }
    const inside = (w.children ?? []).map(gives)
    return {
      gone: inside.some(x => x.gone),
      unknown: inside.some(x => x.unknown),
    }
  }
  /** The colour for words of these paints, or undefined where they keep their own. */
  const inkFor = (
    { screen, left, lost }: Held,
    words: (Paint | undefined)[],
  ): string | undefined => {
    if (!lost || !left) return
    const poor = (c: Paint | undefined) =>
      c &&
      worst(c, left) < MIN &&
      (!screen || worst(c, left) < worst(c, screen))
    if (!words.some(poor)) return
    const score = (hex: string) => worst({ hex, alpha: 1 }, left)
    const tries = [pal.ink, '#000000', WHITE]
    const best =
      tries.find(x => score(x) >= MIN) ??
      tries.reduce((a, b) => (score(b) > score(a) ? b : a))
    return best === pal.ink ? 'var(--s-ink)' : best
  }
  /** What a block's own words need. A colour is put on the words and never on what holds other blocks, which would inherit it on grounds of their own. */
  const inkOf = (w: Node, printed: Decl, h: Held, own: boolean) => {
    const rules: InkRules = []
    const colour = (tail: string, c: string | undefined) => {
      if (c) rules.push([tail, `color:${c}!important`])
    }
    const plain = own ? undefined : inkFor(h, [h.color])
    if (w.kind === 'text') {
      const { textFill: fill, textStroke: stroke, dropCap } = printed
      const list = (Array.isArray(w.props?.runs) ? w.props.runs : []) as Run[]
      const code = w.props?.level === 'code'
      const c = own
        ? undefined
        : inkFor(h, [
            ...(fill
              ? [paint(fill.from, fill.fromAlpha), paint(fill.to, fill.toAlpha)]
              : [h.color]),
            ...(stroke ? [paint(stroke.color)] : []),
            ...(code ? list.map(r => paint(r?.style?.color)) : []),
          ])
      if (c)
        rules.push([
          '',
          `color:${c}!important` +
            (fill
              ? ';background-image:none!important;-webkit-text-fill-color:currentcolor!important'
              : '') +
            (stroke ? ';-webkit-text-stroke-color:currentcolor!important' : ''),
        ])
      if (c && code) rules.push([' *', 'color:inherit!important'])
      if (typeof dropCap === 'object' && dropCap.color)
        colour('::first-letter', inkFor(h, [paint(dropCap.color)]))
      if (!code)
        for (const [i, r] of list.entries()) {
          const of =
            r?.style?.color ??
            (r?.link && h.links !== 'inherit' ? h.links : undefined)
          const c = of && !r?.style?.bg && inkFor(h, [paint(of)])
          if (c) out.set(`${w.id}:run${i}`, [['', `color:${c}!important`]])
        }
    } else if (w.kind === 'shape') {
      const marks = w.props?.marks as SceneMark[] | undefined
      const fills = (Array.isArray(marks) ? marks : []).flatMap(m =>
        m?.label === undefined ? [] : [m.fill ?? 'ink'],
      )
      const c = inkFor(
        h,
        fills.map(f => paint(f as Color)),
      )
      if (c) rules.push([' text', `fill:${c}!important;stroke:none!important`])
    } else if (w.kind === 'icon' || w.kind === 'field' || w.kind === 'button')
      colour('', plain)
    else if (w.kind === 'details') colour('>summary', plain)
    else if (w.kind === 'list')
      // the browser's own marker, and one the sheet draws; a list of two rules, as `:is()` takes no pseudo-element
      for (const tail of ['>::marker', '>::before']) colour(tail, plain)
    if (tabsOf(w) === 'panel') colour('::before', plain)
    if (rules.length) out.set(w.id, rules)
  }
  const visit = (w: Node, h: Held) => {
    const st = withTextStyle(w, styles.text)
    if (st.print?.hidden ?? (NOT_PRINTED.has(w.kind) || place(w).floats)) return
    const on = seen(st)
    const printed: Decl = { ...on, ...st.print }
    const now = { ...h }
    const shader = !!w.motion && 'gpu' in w.motion
    if (filled(on) || filled(printed)) {
      now.screen = over(h.screen, on)
      now.left = over(h.left, printed)
      // a fill nothing shows through is the words' own ground, and prints; one that `print` changes is lost
      if (st.print?.bg || st.print?.gradient) now.lost = true
      else if (JSON.stringify(now.screen) === JSON.stringify(now.left))
        now.lost = false
    }
    if (shader) {
      now.screen = undefined
      now.lost = true
    }
    if (printed.color) now.color = paint(printed.color)
    if (printed.links?.color) now.links = printed.links.color
    inkOf(w, printed, now, !!st.print?.color)
    const kids = w.children ?? []
    const at = kids.map(place)
    const layered = (i: number) => w.kind === 'free' || at[i]!.layered
    const lies = kids.some((_, i) => layered(i))
    const grounds = lies ? kids.map(gives) : []
    // a clear fill between a video and the words, which prints without the video
    const veils = kids.filter(
      (k, i) =>
        lies &&
        layered(i) &&
        !k.children?.length &&
        filled(seen(k.style ?? {})),
    )
    for (const [i, k] of kids.entries()) {
      const others = grounds.filter((_, j) => j !== i)
      if (others.some(x => x.unknown))
        visit(k, { ...now, screen: undefined, left: undefined })
      else if (others.some(x => x.gone))
        visit(k, {
          ...now,
          screen: undefined,
          left: veils
            .filter(v => v !== k)
            .reduce(
              (g, v) => over(g, { ...seen(v.style ?? {}), ...v.style?.print }),
              now.left,
            ),
          lost: true,
        })
      else visit(k, now)
    }
  }
  const white = printsWhite(look)
  visit(tree, {
    screen: [pal.bg],
    left: [white ? WHITE : pal.bg],
    lost: white,
    color: { hex: pal.ink, alpha: 1 },
    links: styles.links?.color ?? 'brand',
  })
  return out
}
