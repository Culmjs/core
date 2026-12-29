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
  When,
} from '../document/index.ts'
import { panelLooks, tabsOf } from '../document/tabs.ts'
import { gpuMotion, walk } from '../document/tree.ts'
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
  /** The ground on the screen (undefined over a video or a shader as well), and what is left of it in print. */
  screen: Ground
  left: Ground
  color: Paint | undefined
  links: Color | 'inherit'
  /** The value each state has here (a width a container has), where a layer that paints reads it: two layers of one state hold together. */
  is: ReadonlyMap<string, string | number | boolean>
}
/** A block in one of the looks its layers can give it. */
type View = Held & { printed: Decl }
/** The most looks a block is read in. */
const MOST = 64
/** The name under which `Held.is` holds which width layers apply: 2 for `tablet` and `md` (a sheet stood up), 1 for `tablet`, any other for none (one on its side). */
const SHEET = '@sheet'
/** What a layer can say that matters here. */
const PAINTS = [
  'bg',
  'gradient',
  'bgImage',
  'color',
  'links',
  'textFill',
  'textStroke',
  'dropCap',
  'hidden',
] as const
const paints = (d: Decl | undefined) =>
  !!d && PAINTS.some(k => d[k] !== undefined)
/** The state layers a printed page can be in; a hover, a press and a focus pass. */
export const LASTING = [
  'current',
  'open',
  'expanded',
  'checked',
  'invalid',
  'disabled',
] as const

export const hasFill = (d: Decl) => !!(d.bg || d.gradient || d.bgImage)
const isPicture = (w: Node) => w.kind === 'image' || w.kind === 'shape'

/**
 * The rules that give words a colour which reads on a printed page, where the ground they had is not printed: by node id, and `<id>:run<i>` for a run or a
 * link. A ground goes with the page's own, a video or an embed behind the words, a shader, a hidden picture, or a fill that `print` replaces. Words on a
 * picture, which prints, keep their colour, and so do words that read no better on the screen.
 * A block is read in each look its `when`, `atWidth` and state layers give it. Its words get one colour that reads in all of them; where none does, the
 * fill those layers change is left out of print, so the words have one ground.
 * shortcut: a block over another is taken to cover it whatever its state, two state layers of one block are not read together, and past `MOST` looks the
 * rest are not read; read them if a site gives words their ground so.
 */
export function printInk(
  tree: Node,
  look: Look,
  styles: Pick<SiteStyles, 'colors' | 'text' | 'links'>,
  scheme: 'light' | 'dark' = look.dark === 'dark' ? 'dark' : 'light',
  /** The colours motions leave blocks in, by node id. */
  moved?: ReadonlyMap<string, Decl>,
): { rules: Map<string, InkRules>; bare: ReadonlySet<string> } {
  const out = new Map<string, InkRules>()
  const pal = siteColors(look)[scheme]
  const paint = (c: Color | undefined, alpha = 1): Paint | undefined => {
    const p = c && hexOf(c, look, styles.colors, scheme)
    return p && { hex: p.hex, alpha: p.alpha * alpha }
  }
  const dark = scheme === 'dark'
  // the values a layer that paints asks of each state, and the widths
  const asked = new Map<string, Set<string | number | boolean>>([
    [SHEET, new Set([1, 2])],
  ])
  const panels = panelLooks(tree)
  const ask = (k: string, v: string | number | boolean) =>
    asked.set(k, (asked.get(k) ?? new Set()).add(v))
  const whens = (st: Style) => (Array.isArray(st.when) ? st.when : [])
  const widths = (st: Style) => (Array.isArray(st.atWidth) ? st.atWidth : [])
  const whenPaints = (x: When) => paints(x.decl) || (dark && paints(x.dark))
  walk(tree, w => {
    const st = withTextStyle(w, styles.text)
    for (const x of whens(st)) if (whenPaints(x)) ask(x.state, x.is)
    for (const x of widths(st)) if (paints(x.decl)) ask('', x.min)
  })
  const seen = (
    st: Style,
    layer?: (typeof LASTING)[number],
    is?: Held['is'],
  ): Decl => {
    const sheet = is?.get(SHEET) ?? 2
    return Object.assign(
      {},
      st.base,
      layer !== 'disabled' && layer && st[layer],
      dark && st.dark,
      layer === 'disabled' && st.disabled,
      ...whens(st).flatMap(x =>
        is?.get(x.state) === x.is ? [x.decl, dark && x.dark] : [],
      ),
      ...widths(st).map(x => x.min <= Number(is?.get('') ?? 0) && x.decl),
      (sheet === 1 || sheet === 2) && st.tablet,
      sheet === 2 && st.md,
    )
  }
  /** The looks of a block in one look of what is round it. */
  const looks = (w: Node, st: Style, h: Held): [Decl, Held][] => {
    const is = new Map(h.is)
    for (const s of w.state ?? []) is.delete(s.name)
    if (st.base?.queryWidth) is.delete('')
    for (const [name, value] of panels.get(w.id) ?? []) is.set(name, value)
    let all = [is]
    const fork = (k: string) => {
      const values = [k ? 'any other' : 0, ...asked.get(k)!]
      if (all[0]!.has(k) || all.length * values.length > MOST) return
      all = all.flatMap(m => values.map(v => new Map(m).set(k, v)))
    }
    for (const x of whens(st)) if (whenPaints(x)) fork(x.state)
    if (widths(st).some(x => paints(x.decl))) fork('')
    if (paints(st.tablet) || paints(st.md)) fork(SHEET)
    const layers = LASTING.filter(l => paints(st[l]))
    return all.flatMap(m =>
      [undefined, ...layers].map((l): [Decl, Held] => [
        seen(st, l, m),
        { ...h, is: m },
      ]),
    )
  }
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
          (video || isPicture(w) || hasFill(d)) &&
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
  /** The blocks round the words whose fill is not one in every look, and those of them that lose it. */
  const varied: string[] = []
  const bare = new Set<string>()
  const fresh = new Set<string>()
  /** The colour that reads on the grounds of every look, or reads best. */
  const bestOn = (views: View[]) => {
    const grounds = views.flatMap(v => v.left ?? [])
    const score = (hex: string) => worst({ hex, alpha: 1 }, grounds)
    const tries = [pal.ink, '#000000', WHITE]
    const best =
      tries.find(x => score(x) >= MIN) ??
      tries.reduce((a, b) => (score(b) > score(a) ? b : a))
    return {
      css: best === pal.ink ? 'var(--s-ink)' : best,
      reads: score(best) >= MIN,
    }
  }
  /** The colour for words of these paints, or undefined where they keep their own. */
  const inkFor = (
    views: View[],
    words: (v: View) => (Paint | undefined)[],
  ): string | undefined => {
    const poor = (v: View) =>
      words(v).some(
        c =>
          c &&
          v.left &&
          worst(c, v.left) < MIN &&
          (!v.screen || worst(c, v.left) < worst(c, v.screen)),
      )
    if (!views.some(poor)) return
    const { css, reads } = bestOn(views)
    const lose = !reads && varied.findLast(id => !bare.has(id))
    if (lose) fresh.add(lose)
    return css
  }
  /** What a block's own words need. A colour is put on the words and never on what holds other blocks, which would inherit it on grounds of their own. */
  const inkOf = (w: Node, views: View[], own: boolean) => {
    const rules: InkRules = bare.has(w.id)
      ? // the look that has the fill is outlined (`--s-pf`), or nothing would say which it is
        [
          [
            '',
            `background:none!important;outline:var(--s-pf) solid ${bestOn(views).css}!important;outline-offset:-2px!important`,
          ],
        ]
      : []
    const colour = (tail: string, c: string | undefined) => {
      if (c) rules.push([tail, `color:${c}!important`])
    }
    const plain = own ? undefined : inkFor(views, v => [v.color])
    if (w.kind === 'text') {
      const has = (k: 'textFill' | 'textStroke') =>
        views.some(v => v.printed[k])
      const list = (Array.isArray(w.props?.runs) ? w.props.runs : []) as Run[]
      const code = w.props?.level === 'code'
      const c = own
        ? undefined
        : inkFor(views, ({ printed: d, color }) => [
            ...(d.textFill
              ? [
                  paint(d.textFill.from, d.textFill.fromAlpha),
                  paint(d.textFill.to, d.textFill.toAlpha),
                ]
              : [color]),
            ...(d.textStroke ? [paint(d.textStroke.color)] : []),
            ...(code
              ? list.map(r =>
                  paint(dark && r?.dark ? (r.dark as Color) : r?.style?.color),
                )
              : []),
          ])
      if (c)
        rules.push([
          '',
          `color:${c}!important` +
            (has('textFill')
              ? ';background-image:none!important;background-clip:border-box!important;-webkit-text-fill-color:currentcolor!important'
              : '') +
            (has('textStroke')
              ? ';-webkit-text-stroke-color:currentcolor!important'
              : ''),
        ])
      if (c && code) rules.push([' *', 'color:inherit!important'])
      colour(
        '::first-letter',
        inkFor(views, ({ printed: { dropCap } }) => [
          typeof dropCap === 'object' ? paint(dropCap.color) : undefined,
        ]),
      )
      if (!code)
        for (const [i, r] of list.entries()) {
          const c =
            !r?.style?.bg &&
            inkFor(views, ({ links }) => [
              paint(
                r?.style?.color ??
                  (r?.link && links !== 'inherit' ? links : undefined),
              ),
            ])
          if (c) out.set(`${w.id}:run${i}`, [['', `color:${c}!important`]])
        }
    } else if (w.kind === 'shape') {
      const marks = w.props?.marks as SceneMark[] | undefined
      const fills = (Array.isArray(marks) ? marks : []).flatMap(m =>
        m?.label === undefined ? [] : [m.fill ?? 'ink'],
      )
      const c = inkFor(views, () => fills.map(f => paint(f as Color)))
      if (c) rules.push([' text', `fill:${c}!important;stroke:none!important`])
    } else if (w.kind === 'icon' || w.kind === 'field' || w.kind === 'button')
      colour('', plain)
    else if (w.kind === 'details') colour('>summary', plain)
    else if (w.kind === 'list')
      // the browser's own marker, and one the sheet draws; a list of two rules, as `:is()` takes no pseudo-element
      for (const tail of ['>::marker', '>::before']) colour(tail, plain)
    // nobody sees a panel's name on the screen: it is judged by the sheet alone
    if (tabsOf(w) === 'panel' && !own)
      colour(
        '::before',
        inkFor(
          views.map(v => ({ ...v, screen: undefined })),
          v => [v.color],
        ),
      )
    if (rules.length) out.set(w.id, rules)
  }
  const visit = (w: Node, held: Held[]) => {
    const st = withTextStyle(w, styles.text)
    if (st.print?.hidden ?? (NOT_PRINTED.has(w.kind) || place(w).floats)) return
    const shader = !!gpuMotion(w)
    // a panel of tabs prints whatever hides it
    const shown = st.print?.hidden === false || !!tabsOf(w)
    const views = new Map<string, View>()
    const fills = new Set<string>()
    for (const h of held)
      for (const [on, at] of looks(w, st, h)) {
        if (on.hidden && !shown) continue
        const printed: Decl = { ...on, ...moved?.get(w.id), ...st.print }
        const now: View = { ...at, printed }
        if (hasFill(on) || hasFill(printed)) {
          now.screen = over(h.screen, on)
          now.left = bare.has(w.id) ? h.left : over(h.left, printed)
        }
        // the layers do not say what a motion leaves behind the words on the screen
        if (shader || moved?.get(w.id)?.bg) now.screen = undefined
        if (printed.color) now.color = paint(printed.color)
        if (printed.links?.color) now.links = printed.links.color
        fills.add(
          JSON.stringify([printed.bg, printed.gradient, printed.bgImage]),
        )
        // looks that differ in nothing are one
        views.set(
          JSON.stringify([
            now.screen,
            now.left,
            now.color,
            now.links,
            [...now.is],
            PAINTS.map(k => printed[k]),
          ]),
          now,
        )
      }
    if (!views.size) return
    const list = [...views.values()].slice(0, MOST)
    if (fills.size > 1) varied.push(w.id)
    inkOf(w, list, !!st.print?.color)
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
        hasFill(seen(k.style ?? {})),
    )
    for (const [i, k] of kids.entries()) {
      const others = grounds.filter((_, j) => j !== i)
      if (others.some(x => x.unknown))
        visit(
          k,
          list.map(v => ({ ...v, screen: undefined, left: undefined })),
        )
      else if (others.some(x => x.gone))
        visit(
          k,
          list.map(v => ({
            ...v,
            screen: undefined,
            left: veils
              .filter(x => x !== k)
              .reduce(
                (g, x) =>
                  over(g, { ...seen(x.style ?? {}), ...x.style?.print }),
                v.left,
              ),
          })),
        )
      else visit(k, list)
    }
    if (fills.size > 1) varied.pop()
  }
  // again without the fills no colour could go with
  do {
    for (const id of fresh) bare.add(id)
    fresh.clear()
    out.clear()
    visit(tree, [
      {
        screen: [pal.bg],
        left: [printsWhite(look) ? WHITE : pal.bg],
        color: { hex: pal.ink, alpha: 1 },
        links: styles.links?.color ?? 'brand',
        is: new Map(),
      },
    ])
  } while (fresh.size)
  return { rules: out, bare }
}
