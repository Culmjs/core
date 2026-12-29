import type { Color, Decl, Node, Run, SiteDocument } from '../document/index.ts'
import { WIDTH_LAYERS } from '../document/layers.ts'
import { walk } from '../document/tree.ts'
import { isAsInserted } from '../registry/block.ts'
import type { Registry } from '../registry/index.ts'
import { resolveStyles } from '../style/resolveStyles.ts'
import { darkOf, siteColors } from '../style/colors.ts'
import { checkSiteStyles, stylesOf } from '../style/siteStyles.ts'
import { THRESHOLDS } from './checks.ts'
import { shellOf } from './unrolled.ts'

export type DocCheck =
  | 'no-accent'
  | 'chrome-as-inserted'
  | 'side-stripe'
  | 'gradient-text'
  | 'glow'
  | 'emoji-icon'
export type DocHit = {
  check: DocCheck
  nodes: string[]
  observed: number | string
  expected: string
  message: string
}

const rgb = (hex: string): [number, number, number] | null => {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(hex)
  if (!m) return null
  let h = m[1]!
  if (h.length === 3) h = [...h].map(c => c + c).join('')
  return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)) as [
    number,
    number,
    number,
  ]
}
const range = (c: [number, number, number]) => Math.max(...c) - Math.min(...c)
/** Hue in HSL degrees. */
const hue = ([r, g, b]: [number, number, number]) => {
  const d = Math.max(r, g, b) - Math.min(r, g, b)
  if (!d) return 0
  const m = Math.max(r, g, b)
  const h =
    m === r ? ((g - b) / d) % 6 : m === g ? (b - r) / d + 2 : (r - g) / d + 4
  return (h * 60 + 360) % 360
}
/** Distance between two hues on the circle. */
const apart = (a: number, b: number) => {
  const d = Math.abs(a - b) % 360
  return Math.min(d, 360 - d)
}

/**
 * A colour as hex: as written, from the look, or from the site's colours. Neutral colours (muted, line, deep, on-deep, on-accent) and unknown
 * styles are null. In `dark` the look's colours and the site styles are the ones the compiler writes for the dark scheme (a written hex stays).
 */
export function resolveColour(
  c: Color,
  doc: SiteDocument,
  theme: 'light' | 'dark' = 'light',
): `#${string}` | null {
  const { look } = doc
  const dark = theme === 'dark' ? siteColors(look).dark : look
  if (typeof c === 'object' && c !== null) {
    // a colour computed from others has no one hex: the checks take it as unknown
    if (!('style' in c) || 'alpha' in c) return null
    const s = doc.styles?.colors.find(x => x.id === c.style)
    if (!s) return null
    return dark === look
      ? s.value
      : ((s.darkValue ?? darkOf(look, s.value)) as `#${string}`)
  }
  switch (c) {
    case 'brand':
      return dark.brand as `#${string}`
    case 'ink':
      return dark.ink as `#${string}`
    case 'bg':
      return dark.bg as `#${string}`
    case 'accent':
    case 'accentSoft':
      return (look.accent ?? dark.brand) as `#${string}`
    case 'muted':
    case 'line':
    case 'deep':
    case 'on-deep':
    case 'on-accent':
      return null
    default:
      return c
  }
}

/** A colour that reads as a chromatic one: its RGB range is at least `chroma`. */
const chromatic = (c: Color, doc: SiteDocument) => {
  const v = rgb(resolveColour(c, doc) ?? '')
  return !!v && range(v) >= THRESHOLDS.chroma
}

/** The brand, the accent, or a colour of the hue of either (within `accentHue` degrees) that is not grey. A site whose brand is grey has no hue to keep to, so any colour that is not grey is its accent. */
export function isAccent(c: Color, doc: SiteDocument): boolean {
  if (c === 'brand' || c === 'accent' || c === 'accentSoft') return true
  const v = rgb(resolveColour(c, doc) ?? '')
  if (!v || range(v) < THRESHOLDS.chroma) return false
  const hues = [doc.look.brand, doc.look.accent]
    .map(x => rgb(x ?? ''))
    .filter(x => !!x && range(x) >= THRESHOLDS.chroma)
  return (
    !hues.length ||
    hues.some(x => apart(hue(v), hue(x!)) <= THRESHOLDS.accentHue)
  )
}

const layers = (n: Node): Decl[] =>
  (['base', ...WIDTH_LAYERS] as const)
    .map(k => n.style?.[k])
    .filter((d): d is Decl => !!d)
const wordsOf = (n: Node): string => {
  const runs = Array.isArray(n.props?.runs)
    ? (n.props.runs as { text?: string }[])
    : []
  return n.kind === 'button'
    ? String(n.props?.label ?? '')
    : runs.map(r => r.text ?? '').join('')
}
const EMOJI = /\p{Extended_Pictographic}/gu
const EMOJI_WORD = /^[\p{Extended_Pictographic}‍️\u{1f3fb}-\u{1f3ff}]+$/u

function noAccent(
  doc: SiteDocument,
  page: Node,
  footer: Node | undefined,
): DocHit | null {
  const { look } = doc
  if (
    (look.accent ?? '').toLowerCase() === look.ink.toLowerCase() ||
    (page.children?.length ?? 0) < 2
  )
    return null
  const accent = (c: Color | undefined) => !!c && isAccent(c, doc)
  const painted = (n: Node): boolean => {
    if (n.kind === 'menu') return false
    const style = doc.styles?.text.find(t => t.id === n.props?.textStyle)?.decl
    const big =
      /^h[1-4]$/.test(String(n.props?.level)) ||
      Math.max(
        ...layers(n).map(d => d.size ?? 0),
        typeof style?.size === 'number' ? style.size : 0,
      ) >= THRESHOLDS.accentText
    if (n.kind === 'text' && big && accent(style?.color)) return true
    if (n.kind === 'shape') {
      const paintHasAccent = (f: unknown): boolean => {
        if (typeof f === 'object' && f && 'style' in f)
          return accent(f as Color)
        if (typeof f === 'object' && f) {
          const g = f as {
            from?: Color
            to?: Color
            stops?: { color?: Color }[]
          }
          return (
            accent(g.from) ||
            accent(g.to) ||
            (Array.isArray(g.stops) && g.stops.some(s => accent(s?.color)))
          )
        }
        return f !== undefined && f !== 'none' && accent(f as Color)
      }
      const { fill, stroke, marks } = (n.props ?? {}) as {
        fill?: unknown
        stroke?: { color?: Color }
        marks?: unknown
      }
      if (fill === undefined) return true
      if (paintHasAccent(fill) || accent(stroke?.color)) return true
      if (
        Array.isArray(marks) &&
        marks.some(
          m =>
            !!m &&
            typeof m === 'object' &&
            (paintHasAccent((m as { fill?: unknown }).fill) ||
              accent((m as { stroke?: { color?: Color } }).stroke?.color)),
        )
      )
        return true
    }
    return layers(n).some(
      d =>
        accent(d.bg) ||
        d.gradient?.stops.some(s => accent(s.color)) ||
        (d.border &&
          (d.border.width >= 2 || n.kind === 'divider') &&
          accent(d.border.color)) ||
        SIDE_KEYS.some(k => {
          const s = d[k]
          return !!s && s.width >= 2 && accent(s.color)
        }) ||
        (d.borderColor !== undefined &&
          accent(d.borderColor) &&
          Math.max(...[d.borderWidth ?? d.border?.width ?? 0].flat()) >= 2) ||
        (n.kind === 'text' && big && accent(d.color)),
    )
  }
  // a link is drawn in its own colour, else in that of the nearest block with a `links` style, else in the site's or the brand
  const linked = (n: Node, up: Color | 'inherit'): boolean => {
    const color = n.style?.base?.links?.color ?? up
    const drawn = (c: Color | 'inherit') => c !== 'inherit' && accent(c)
    return (
      (n.kind === 'text' &&
        Array.isArray(n.props?.runs) &&
        (n.props.runs as Run[]).some(
          r => r?.link && drawn(r.style?.color ?? color),
        )) ||
      (n.children ?? []).some(c => linked(c, color))
    )
  }
  const links = doc.styles?.links?.color ?? 'brand'
  let found = false
  for (const t of [...(page.children?.slice(1) ?? []), footer])
    if (t) {
      walk(t, n => void (found ||= painted(n)))
      found ||= linked(
        t,
        (t !== footer && page.style?.base?.links?.color) || links,
      )
    }
  if (found) return null
  return {
    check: 'no-accent',
    nodes: [page.id],
    observed: 'none',
    expected: 'the brand colour once below the hero',
    message: `Nothing below the hero of this page uses the brand colour: no brand background, border, divider, shape, link or large heading.`,
  }
}

const SIDE_KEYS = [
  'borderTop',
  'borderRight',
  'borderBottom',
  'borderLeft',
] as const
/** The one border a layer draws on a single side: a `border` with one side, or exactly one side property. */
function oneSide(
  d: Decl,
): { width: number; color: Color; side: string } | undefined {
  if (d.border?.sides?.length === 1)
    return { ...d.border, side: d.border.sides[0]! }
  const keys = SIDE_KEYS.filter(k => d[k])
  if (keys.length !== 1 || (d.border && !d.border.sides)) return undefined
  const k = keys[0]!
  return { ...d[k]!, side: k.slice(6).toLowerCase() }
}

const radiusOf = (d: Decl): boolean =>
  typeof d.radius === 'number'
    ? d.radius > 0
    : Array.isArray(d.radius)
      ? d.radius.some(r => r > 0)
      : !!d.radius &&
        (Array.isArray(d.radius.n)
          ? d.radius.n.some(n => n > 0)
          : d.radius.n > 0)

function tells(
  doc: SiteDocument,
  roots: Node[],
  sections: Set<string>,
  label: (id: string) => string,
): DocHit[] {
  const out: DocHit[] = []
  const T = THRESHOLDS
  const rootIds = new Set(roots.map(r => r.id))
  // Every written-out layer of a shadow: a list's layers, and the site shadow a layer names (one level, so a bad document cannot loop).
  const shadowLayers = (s: unknown, site = true): unknown[] =>
    Array.isArray(s)
      ? s.flatMap(x => shadowLayers(x, site))
      : s && typeof s === 'object' && 'style' in s
        ? site
          ? shadowLayers(
              doc.styles?.shadows.find(
                x => x.id === (s as { style: string }).style,
              )?.value,
              false,
            )
          : []
        : [s]
  const seen = new Set<string>()
  const hit = (h: DocHit) => {
    const k = `${h.check}|${h.nodes.join()}`
    if (!seen.has(k)) {
      seen.add(k)
      out.push(h)
    }
  }
  if (doc.look.shadow === 'glow')
    hit({
      check: 'glow',
      nodes: [],
      observed: 'glow',
      expected: 'a shadow with an offset, or none',
      message: 'The look sets its shadow to glow.',
    })
  const emoji: Node[] = []
  let emojiCount = 0
  for (const root of roots)
    walk(root, n => {
      const ds = layers(n)
      for (const d of ds) {
        // side-stripe
        const b = oneSide(d)
        if (
          b &&
          !rootIds.has(n.id) &&
          !sections.has(n.id) &&
          !['button', 'menu', 'divider'].includes(n.kind) &&
          chromatic(b.color, doc)
        ) {
          const side = b.side
          const base = n.style?.base ?? {}
          const round = radiusOf(d) || radiusOf(base)
          const [lo, hi] = T.stripeEdge
          if (
            side === 'left' || side === 'right'
              ? b.width >= (round ? T.stripeSide : T.stripeFlat)
              : b.width >= lo && b.width <= hi && (d.bg || base.bg || round)
          )
            hit({
              check: 'side-stripe',
              nodes: [n.id],
              observed: `${b.width} px ${side}`,
              expected: 'no one-sided coloured border',
              message: `${label(n.id)} has a ${b.width} px coloured border on its ${side} side only.`,
            })
        }
        // glow
        for (const s of [...shadowLayers(d.shadow), d.textShadow] as (
          | { x: number; y: number; blur: number; color?: Color }
          | string
          | undefined
        )[])
          if (
            s &&
            typeof s === 'object' &&
            s.x === 0 &&
            s.y === 0 &&
            s.blur > 0 &&
            s.color !== undefined &&
            chromatic(s.color, doc)
          )
            hit({
              check: 'glow',
              nodes: [n.id],
              observed: `${s.blur} px blur`,
              expected: 'a shadow with an offset, or none',
              message: `${label(n.id)} has a coloured shadow with no offset and ${s.blur} px of blur, a glow.`,
            })
        // gradient-text
        if (d.textFill && ['text', 'button'].includes(n.kind))
          hit({
            check: 'gradient-text',
            nodes: [n.id],
            observed: 'textFill',
            expected: 'text in one colour',
            message: `${label(n.id)} is set in a gradient.`,
          })
      }
      if (n.kind === 'text' || n.kind === 'button') {
        const said = wordsOf(n)
        const words = said.split(/\s+/).filter(Boolean)
        if (words.length && words.every(w => EMOJI_WORD.test(w)))
          hit({
            check: 'emoji-icon',
            nodes: [n.id],
            observed: said.trim(),
            expected: 'an icon or a shape, not an emoji',
            message: `${label(n.id)} holds only emoji (${said.trim()}).`,
          })
        const c = said.match(EMOJI)?.length ?? 0
        if (c) {
          emojiCount += c
          emoji.push(n)
        }
      }
    })
  if (emojiCount >= T.emojiCount)
    for (const n of emoji)
      hit({
        check: 'emoji-icon',
        nodes: [n.id],
        observed: emojiCount,
        expected: `fewer than ${T.emojiCount} emoji on a page`,
        message: `${label(n.id)} holds emoji, one of ${emojiCount} on this page.`,
      })
  return out
}

/** The document with the plug-in colours and shadows counted as the site's own, in the compiler's precedence; a site with none reads as written. */
export function withPluginStyles(
  site: SiteDocument,
  registry: Registry,
): SiteDocument {
  const plugin = registry.styles()
  const extra = plugin.colors.length
    ? new Set(plugin.colors.map(c => c.id))
    : undefined
  const clean =
    site.styles === undefined
      ? undefined
      : checkSiteStyles(site.styles, extra).styles
  return plugin.colors.length || plugin.shadows.length
    ? {
        ...site,
        styles: resolveStyles(
          stylesOf({ styles: clean, look: site.look }),
          site.look,
          plugin,
        ),
      }
    : site.styles === undefined
      ? site
      : { ...site, styles: clean }
}

/**
 * The document-only design findings of one page: the page root, then the header and footer, each with its component instances unrolled
 * (`trees` as `unrolledTrees` returns them; a tree is told apart by its id). Nothing here reads a layout.
 */
export function docDesign(
  site: SiteDocument,
  page: string,
  trees: Node[],
  registry: Registry,
  /** how a message names a block */
  label: (id: string) => string,
): DocHit[] {
  const doc = withPluginStyles(site, registry)
  const pageRoot = doc.pages.find(p => p.id === page)?.root.id
  const root = trees.find(t => t.id === pageRoot)
  const footer = trees.find(t => t.id === doc.footer?.id && t !== root)
  const out: DocHit[] = []
  const na = root && noAccent(doc, root, footer)
  if (na) out.push(na)
  const sections = new Set(trees.flatMap(t => t.children?.map(c => c.id) ?? []))
  out.push(...tells(doc, trees, sections, label))
  // A header or footer block, still as inserted, on a site where the person has added nothing of their own.
  const pristine = doc.pages.every(p => {
    let ok = true
    const go = (n: Node, top: boolean) => {
      if (n.origin || n.kind === 'instance') return
      if (!top) ok = false
      for (const c of n.children ?? []) go(c, false)
    }
    go(p.root, true)
    return ok
  })
  const shell = shellOf(trees)
  if (!pristine)
    for (const t of trees)
      if (
        [doc.header?.id, doc.footer?.id].includes(t.id) &&
        t.origin &&
        isAsInserted(registry, t, shell)
      )
        out.push({
          check: 'chrome-as-inserted',
          nodes: [t.id],
          observed: t.origin.block,
          expected: 'a header and footer made the site’s own',
          message:
            'A header or footer block is still as inserted, on a site with its own content.',
        })
  return out
}
