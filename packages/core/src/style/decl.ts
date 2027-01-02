import {
  BAND_REFUSED,
  DARK_STATE_STYLES,
  DISABLED_STYLES,
  KINDS,
  kindSpec,
  type AssetId,
  type Decl,
  type Ease,
  type Edge,
  type FontRef,
  type Kind,
  type KindSpec,
  type SiteShadowValue,
  type SiteStyles,
  type AtWidth,
  type Has,
  type Style,
  type StyleLayer,
  type When,
} from '../document/index.ts'
import { itemStateOk, siteStateOk } from '../document/app.ts'
import { choices, isObj, shown, wellFormed } from '../document/rules.ts'
import {
  STATES,
  WHEN_PARTS,
  declsOf,
  foldsOn,
  whenDecls,
  type WhenPart,
} from '../document/layers.ts'
import {
  focusScrolls,
  LINKABLE,
  scrolls,
  specFor,
  takesLayer,
} from '../document/kinds.ts'

export { STATES, declsOf }

export type StyleCtx = {
  fileUrl(id: AssetId): string | undefined
  fontFamily(ref: FontRef): string | undefined
  /** A right-to-left page: an `edgeFade` runs its gradient from the right, where the row starts. */
  rtl?: boolean
}

type Prop = {
  check(v: unknown): unknown | undefined
  css(v: never, ctx: StyleCtx): string
  /** What the value takes, in words: shown in a refusal. */
  forms: string
  /** A value that `check` accepts, shown in a refusal as JSON. */
  example: unknown
}

const num = (v: unknown, lo: number, hi: number): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi
    ? v
    : undefined
const int = (
  v: unknown,
  lo: number,
  hi: number,
  step = 1,
): number | undefined =>
  num(v, lo, hi) !== undefined &&
  Math.abs((v as number) / step - Math.round((v as number) / step)) < 1e-9
    ? (v as number)
    : undefined
const oneOf =
  <T extends string>(...xs: T[]) =>
  (v: unknown): T | undefined =>
    xs.includes(v as T) ? (v as T) : undefined
const bool = (v: unknown) => (typeof v === 'boolean' ? v : undefined)

// --- Look-token hooks (Task 4.0b): variables lookVars sets only when the look has the token, so each has a fallback.
const LOOK_COLORS: Record<string, string> = {
  accent: 'var(--s-accent,var(--s-brand))',
  'on-accent': 'var(--s-on-accent,var(--s-bg))',
  deep: 'var(--s-deep,var(--s-ink))',
  'on-deep': 'var(--s-on-deep,var(--s-bg))',
  accentSoft:
    'color-mix(in srgb,var(--s-accent,var(--s-brand)) 12%,var(--s-bg))',
}
const EDGE =
  'border:var(--s-edge-w,1px) solid var(--s-edge-c,var(--s-line));box-shadow:var(--s-shadow,none)'
const SURFACES = {
  card: `${EDGE};border-radius:var(--s-radius)`,
  button: `${EDGE};border-radius:var(--s-btn-radius,var(--s-radius))`,
}
// --- end look-token hooks

export const COLOR_NAMES = [
  'brand',
  'ink',
  'bg',
  'muted',
  'line',
  ...Object.keys(LOOK_COLORS),
]
const COLOR_FORMS = `one of ${COLOR_NAMES.join(', ')}, a "#rrggbb" or "#rrggbbaa", {"style":"<site colour id>"}, {"style":"<site colour id>","alpha":0 to 1} or {"mix":[{"style":"<id>"},{"style":"<id>"},0 to 100]}`
/** Site style ids: nothing but these characters can reach a CSS identifier. */
export const STYLE_ID_RE = /^[a-z0-9-]{1,32}$/
const ref = (v: unknown): { style: string } | undefined =>
  isObj(v) &&
  Object.keys(v).length === 1 &&
  typeof v.style === 'string' &&
  STYLE_ID_RE.test(v.style)
    ? { style: v.style }
    : undefined
type Ref = { style: string }
/** A colour: a token, a #rrggbb, a site colour, a site colour at an alpha, or a mix of two site colours (the second at a percentage). */
type C =
  string | Ref | { style: string; alpha: number } | { mix: [Ref, Ref, number] }
/** A site colour at an alpha from 0 to 1. */
const tint = (v: unknown): C | undefined => {
  const alpha = isObj(v) ? num(v.alpha, 0, 1) : undefined
  return isObj(v) &&
    Object.keys(v).length === 2 &&
    alpha !== undefined &&
    typeof v.style === 'string' &&
    STYLE_ID_RE.test(v.style)
    ? { style: v.style, alpha }
    : undefined
}
/** Two site colours and the percentage of the second in the result. */
const blend = (v: unknown): C | undefined => {
  if (!isObj(v) || Object.keys(v).length !== 1) return undefined
  const m = v.mix
  if (!Array.isArray(m) || m.length !== 3) return undefined
  const [a, b, pct] = [ref(m[0]), ref(m[1]), num(m[2], 0, 100)]
  return a && b && pct !== undefined ? { mix: [a, b, pct] } : undefined
}
const color = (v: unknown): C | undefined =>
  typeof v === 'string'
    ? COLOR_NAMES.includes(v) || /^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(v)
      ? v
      : undefined
    : (ref(v) ?? tint(v) ?? blend(v))
/** A `#rrggbbaa` colour with no alpha: nothing is drawn. */
export const CLEAR_RE = /^#[0-9a-fA-F]{6}00$/
/** Whether a colour draws nothing: `#rrggbb00`, or a site colour at alpha 0. */
export const isClear = (c: unknown): boolean =>
  typeof c === 'string'
    ? CLEAR_RE.test(c)
    : isObj(c) && c.alpha === 0 && typeof c.style === 'string'
/** A colour as a style holds it: a token, a #rrggbb, or a site colour style (fx.ts checks the colour of a letter hover with it). */
export const checkColor = color
/** The site colour ids a colour names: none for a token or a hex, one for a site colour and an alpha, two for a mix. */
export const colorStyles = (c: C): string[] =>
  typeof c === 'string'
    ? []
    : 'mix' in c
      ? [c.mix[0].style, c.mix[1].style]
      : [c.style]
/** `light` gives a site colour's light value, the fallback of its variable where a pseudo-element does not inherit it. */
export const colorCss = (
  c: C,
  light?: (id: string) => string | undefined,
): string => {
  const site = (id: string) => {
    const fallback = light?.(id)
    return `var(--s-c-${id}${fallback ? `,${fallback}` : ''})`
  }
  if (typeof c === 'string')
    return c.startsWith('#')
      ? c
      : Object.hasOwn(LOOK_COLORS, c)
        ? LOOK_COLORS[c]!
        : `var(--s-${c})`
  if ('mix' in c)
    return `color-mix(in oklab,${site(c.mix[0].style)},${site(c.mix[1].style)} ${Math.round(c.mix[2] * 100) / 100}%)`
  return 'alpha' in c && c.alpha !== 1
    ? `color-mix(in oklab,${site(c.style)} ${Math.round(c.alpha * 1e4) / 100}%,transparent)`
    : site(c.style)
}
/** A colour at a share of its strength (0 to 1), the rest transparent; absent or 1 is the colour itself, so nothing written before changes. */
const alphaCss = (c: C, a?: number) =>
  a === undefined || a === 1
    ? colorCss(c)
    : `color-mix(in srgb,${colorCss(c)} ${Math.round(a * 1e4) / 100}%,transparent)`

/** Spacing steps are a closed set; the scale itself lives in SiteStyles.space. */
export const SPACE_STEPS = ['xs', 's', 'm', 'l', 'xl', '2xl'] as const
type SpaceV =
  number | { step: (typeof SPACE_STEPS)[number] } | { n: number; unit: '%' }
const space =
  (hi: number, lo = 0) =>
  (v: unknown): SpaceV | undefined =>
    isObj(v)
      ? Object.keys(v).length === 1 && SPACE_STEPS.includes(v.step as never)
        ? { step: v.step as (typeof SPACE_STEPS)[number] }
        : only(v, ['n', 'unit']) &&
            v.unit === '%' &&
            num(v.n, lo < 0 ? -100 : 0, 100) !== undefined
          ? { n: v.n as number, unit: '%' }
          : undefined
      : num(v, lo, hi)
const spaceCss = (v: SpaceV) =>
  typeof v === 'number'
    ? `${v}px`
    : 'step' in v
      ? `var(--s-space-${v.step})`
      : `${v.n}%`

export const SIZE_RANGE = {
  px: [0, 2000],
  '%': [0, 100],
  ch: [1, 200],
  vh: [0, 100],
  vw: [0, 100],
} as const
type SizeV = 'fit' | 'fill' | { n: number; unit: keyof typeof SIZE_RANGE }
const size = (v: unknown): SizeV | undefined => {
  if (v === 'fit' || v === 'fill') return v
  if (
    !isObj(v) ||
    !only(v, ['n', 'unit']) ||
    typeof v.unit !== 'string' ||
    !Object.hasOwn(SIZE_RANGE, v.unit)
  )
    return undefined
  const [lo, hi] = SIZE_RANGE[v.unit as keyof typeof SIZE_RANGE]
  const n = num(v.n, lo, hi)
  return n === undefined
    ? undefined
    : { n, unit: v.unit as keyof typeof SIZE_RANGE }
}
/** Whether a width, height or slot basis is one the compiler can write: the one size rule, used by validation too. */
export const checkSize = size
const sizeCss = (v: SizeV) =>
  v === 'fit' ? 'fit-content' : v === 'fill' ? '100%' : `${v.n}${v.unit}`

const box4 =
  (hi: number, lo = 0) =>
  (v: unknown): number | [number, number, number, number] | undefined => {
    if (Array.isArray(v))
      return v.length === 4 && v.every(x => num(x, lo, hi) !== undefined)
        ? (v as [number, number, number, number])
        : undefined
    return num(v, lo, hi)
  }
/** Four box values (top, right, bottom, left; for a radius the corners clockwise from top-left) in their shortest CSS form. */
const shortBox = (p: string[]) => {
  const [t, r, b, l] = p
  return (
    p.length !== 4 ? p : p.slice(0, r !== l ? 4 : t !== b ? 3 : t !== r ? 2 : 1)
  ).join(' ')
}
const box4Css = (v: number | number[]) =>
  typeof v === 'number' ? `${v}px` : shortBox(v.map(x => `${x}px`))
/** Like box4, but each side may be a spacing step. */
const spaceBox =
  (hi: number, lo = 0) =>
  (v: unknown): SpaceV | SpaceV[] | undefined => {
    if (Array.isArray(v)) {
      const out = v.map(space(hi, lo))
      return v.length === 4 && out.every(x => x !== undefined)
        ? (out as SpaceV[])
        : undefined
    }
    return space(hi, lo)(v)
  }
const spaceBoxCss = (v: SpaceV | SpaceV[]) =>
  Array.isArray(v) ? shortBox(v.map(spaceCss)) : spaceCss(v)

const px = (name: string, lo: number, hi: number, example = lo) => ({
  forms: `px from ${lo} to ${hi}`,
  example,
  check: (v: unknown) => num(v, lo, hi),
  css: (v: number) => `${name}:${v}px`,
})
const sz = (name: string) => ({
  forms:
    '"fit", "fill" or {"n":number,"unit":"px"|"%"|"ch"|"vh"|"vw"} (px 0 to 2000, % 0 to 100, ch 1 to 200, vh and vw 0 to 100)',
  example: { n: 320, unit: 'px' },
  check: size,
  css: (v: SizeV) => `${name}:${sizeCss(v)}`,
})
/** A maximum: a size, `none` (no maximum), or `{ fillLess: n }` (the parent's width less `n` px). */
type MaxV = SizeV | 'none' | { fillLess: number }
const maxSize = (v: unknown): MaxV | undefined => {
  if (v === 'none') return v
  if (isObj(v) && 'fillLess' in v) {
    const n = int(v.fillLess, 0, 2000)
    return only(v, ['fillLess']) && n !== undefined
      ? { fillLess: n }
      : undefined
  }
  return size(v)
}
const maxSz = (name: string) => ({
  forms: `${sz(name).forms.replace('"fit", "fill" or', '"fit", "fill", "none", {"fillLess":whole px 0 to 2000} or')}`,
  example: { n: 320, unit: 'px' },
  check: maxSize,
  css: (v: MaxV) =>
    `${name}:${v === 'none' ? 'none' : typeof v === 'object' && 'fillLess' in v ? `calc(100% - ${v.fillLess}px)` : sizeCss(v)}`,
})
const flag = (css: string) => ({
  forms: 'true or false',
  example: true,
  check: bool,
  css: (v: boolean) => (v ? css : ''),
})
/** A key that is on or absent: a layer cannot take it back. */
const only1 = (css: string) => ({
  forms: 'true',
  example: true,
  check: (v: unknown) => (v === true ? v : undefined),
  css: () => css,
})
const map = <T extends string>(name: string, values: Record<T, string>) => ({
  forms: `one of ${Object.keys(values).join(', ')}`,
  example: Object.keys(values)[0],
  check: oneOf(...(Object.keys(values) as T[])),
  css: (v: T) => `${name}:${values[v]}`,
})

const INPUT_KEYS = [
  'bg',
  'color',
  'border',
  'radius',
  'width',
  'height',
  'size',
  'weight',
]
const SUMMARY_KEYS = [
  'padding',
  'radius',
  'bg',
  'color',
  'underline',
  'shadow',
  'gap',
  'transition',
] as const
const LEGEND_KEYS = [
  'size',
  'weight',
  'color',
  'font',
  'lineHeight',
  'letterSpacing',
] as const
const only = (o: Record<string, unknown>, keys: string[]) =>
  Object.keys(o).every(k => keys.includes(k))
/** A px offset or blur written as numbers only; colour goes through colorCss. */
const pxs = (...xs: number[]) => xs.map(x => `${x}px`).join(' ')
export const SIDES = ['top', 'right', 'bottom', 'left']
/** The sides an `inset` takes: `start` and `end` are written as left or right for the page's direction (`sided`) before any rule is. */
export const INSET_SIDES = [...SIDES, 'start', 'end']
/** A signed length for an offset: px, %, ch, vh or vw, never fit or fill. */
export const OFFSET_RANGE = {
  px: [-2000, 2000],
  '%': [-100, 100],
  ch: [-200, 200],
  vh: [-100, 100],
  vw: [-100, 100],
} as const
type OffsetV = { n: number; unit: keyof typeof OFFSET_RANGE }
const offset = (v: unknown): OffsetV | undefined => {
  if (
    !isObj(v) ||
    !only(v, ['n', 'unit']) ||
    typeof v.unit !== 'string' ||
    !Object.hasOwn(OFFSET_RANGE, v.unit)
  )
    return undefined
  const [lo, hi] = OFFSET_RANGE[v.unit as keyof typeof OFFSET_RANGE]
  const n = num(v.n, lo, hi)
  return n === undefined
    ? undefined
    : { n, unit: v.unit as keyof typeof OFFSET_RANGE }
}
const offsetCss = (v: OffsetV) => `${v.n}${v.unit}`

export const POINTS = {
  'top-left': '0% 0%',
  top: '50% 0%',
  'top-right': '100% 0%',
  left: '0% 50%',
  center: '50% 50%',
  right: '100% 50%',
  'bottom-left': '0% 100%',
  bottom: '50% 100%',
  'bottom-right': '100% 100%',
}
/** Easing names are the only way an author reaches a timing function. */
export const EASES: Record<Ease, string> = {
  smooth: 'cubic-bezier(0.4,0,0.2,1)',
  out: 'cubic-bezier(0,0,0.2,1)',
  'in-out': 'cubic-bezier(0.65,0,0.35,1)',
  spring: 'cubic-bezier(0.34,1.56,0.64,1)',
  linear: 'linear',
  // the curve of the `animate` pulse, for a transition that should match it
  sine: 'cubic-bezier(0.4,0,0.6,1)',
  // the CSS `ease` keyword, for a transition that should match a browser default
  ease: 'cubic-bezier(0.25,0.1,0.25,1)',
}
export const TRANSITIONS = {
  colour: 'color,background-color,border-color',
  // all that a focus ring or a hover changes, and nothing that takes room
  paint: 'color,background-color,border-color,box-shadow',
  transform: 'transform',
  opacity: 'opacity',
  size: 'width,height',
  all: 'all',
}
export const NAME_RE = /^[a-z][a-z0-9-]{0,15}$/
export const FILTERS = {
  brightness: [0, 2, 'brightness({})'],
  contrast: [0, 2, 'contrast({})'],
  saturate: [0, 3, 'saturate({})'],
  grayscale: [0, 1, 'grayscale({})'],
  hue: [-180, 180, 'hue-rotate({}deg)'],
} as const
export const CORNERS = ['tl', 'tr', 'br', 'bl']
const FADES = {
  top: 'to bottom',
  bottom: 'to top',
  left: 'to right',
  right: 'to left',
  // a page writes these as left or right (`sided`)
  start: 'to right',
  end: 'to left',
}
const CLIPS = {
  circle: 'clip-path:circle(50%)',
  pill: 'border-radius:9999px;overflow:hidden',
  arch: 'border-radius:9999px 9999px 0 0;overflow:hidden',
  blob: 'clip-path:ellipse(50% 42% at 50% 50%)',
}

/** Tracks and their sizes in a grid template. A minmax side takes a length or fit (min-/max-content). */
type TrackV =
  | 'fit'
  | { fr: number }
  | { n: number; unit: 'px' | '%' }
  | { min: SizeV; max: SizeV }
const trackSide = (v: unknown): SizeV | undefined => {
  const r = size(v)
  return r === 'fill' ? undefined : r
}
const track = (v: unknown): TrackV | undefined => {
  if (v === 'fit') return v
  if (!isObj(v)) return undefined
  if ('fr' in v) {
    const fr = num(v.fr, 0.1, 12)
    return only(v, ['fr']) && fr !== undefined ? { fr } : undefined
  }
  if ('min' in v) {
    const [min, max] = [trackSide(v.min), trackSide(v.max)]
    return only(v, ['min', 'max']) && min !== undefined && max !== undefined
      ? { min, max }
      : undefined
  }
  const r = size(v)
  return isObj(r) &&
    only(v, ['n', 'unit']) &&
    (r.unit === 'px' || r.unit === '%')
    ? { n: r.n, unit: r.unit }
    : undefined
}
const sideCss = (v: SizeV, fit: string) => (v === 'fit' ? fit : sizeCss(v))
const trackCss = (v: TrackV): string =>
  v === 'fit'
    ? 'max-content'
    : 'fr' in v
      ? `${v.fr}fr`
      : 'min' in v
        ? `minmax(${sideCss(v.min, 'min-content')},${sideCss(v.max, 'max-content')})`
        : `${v.n}${v.unit}`
const tracks = (max: number) => (v: unknown) => {
  if (!Array.isArray(v) || v.length < 1 || v.length > max) return undefined
  const out = v.map(track)
  return out.every(x => x !== undefined) ? out : undefined
}

export const SHADOWS = {
  soft: '0 2px 8px rgb(0 0 0 / 0.12)',
  strong: '0 8px 24px rgb(0 0 0 / 0.28)',
}
/** The box-shadow value of a named, custom or listed shadow (a list joins its layers with a comma); site shadows are written as variables holding this. */
export const shadowText = (v: NonNullable<Decl['shadow']>): string =>
  typeof v === 'string'
    ? Object.hasOwn(SHADOWS, v)
      ? SHADOWS[v as keyof typeof SHADOWS]
      : ''
    : Array.isArray(v)
      ? v.map(shadowText).join(',')
      : 'style' in v
        ? `var(--s-sh-${v.style})`
        : `${pxs(v.x, v.y, v.blur, v.spread)} ${colorCss(v.color)}`
/** The same shadow without its spread, the form `drop-shadow()` takes (a shape's filter). It is one layer: a list gives its first, and validation refuses a shape that names a longer one. */
export const dropShadowText = (v: SiteShadowValue): string => {
  const o = Array.isArray(v) ? v[0]! : v
  return typeof o === 'string'
    ? shadowText(o)
    : `${pxs(o.x, o.y, o.blur)} ${colorCss(o.color)}`
}
/** One written-out layer, or undefined. */
const shadowLayer = (v: unknown) => {
  if (!isObj(v) || !only(v, ['x', 'y', 'blur', 'spread', 'color']))
    return undefined
  const [x, y, blur, spread, c] = [
    num(v.x, -100, 100),
    num(v.y, -100, 100),
    num(v.blur, 0, 200),
    num(v.spread, -100, 100),
    color(v.color),
  ]
  return x === undefined ||
    y === undefined ||
    blur === undefined ||
    spread === undefined ||
    c === undefined
    ? undefined
    : { x, y, blur, spread, color: c }
}
export const FONT_RE = /^(sys:(sans|serif|mono)|(cat|up):[A-Za-z0-9_-]{1,64})$/
export const ASSET_RE =
  /^(?:[A-Za-z0-9_-]{1,64}|gen\/[A-Za-z0-9_-]{1,64}\.(?:png|webp|jpg))$/

// Key order here is the order declarations are written in.
const SIDE_PROPS = [
  'borderTop',
  'borderRight',
  'borderBottom',
  'borderLeft',
] as const
type Line = { width: number; style?: string; color: C }
const lineCss = (v: Line) =>
  `${v.width}px ${v.style ?? 'solid'} ${colorCss(v.color)}`
/** One line: a side's border, or the rule between text columns. */
const LINE = {
  forms: `{"width":0 to 64,"color":${COLOR_FORMS},"style"?:"solid"|"dashed"|"dotted"|"double"}`,
  example: { width: 1, color: 'line' },
  check: (v: unknown) => {
    if (!isObj(v) || !only(v, ['width', 'style', 'color'])) return undefined
    const width = num(v.width, 0, 64)
    const c = color(v.color)
    if (
      width === undefined ||
      c === undefined ||
      (v.style !== undefined &&
        !oneOf('solid', 'dashed', 'dotted', 'double')(v.style))
    )
      return undefined
    return {
      width,
      ...(v.style === undefined ? {} : { style: v.style }),
      color: c,
    }
  },
}
const sideBorder = (side: string): Prop => ({
  ...LINE,
  css: (v: Line) => `border-${side}:${lineCss(v)}`,
})

/** The words of an `anchor` (compile/anchor.ts writes each): the side of the opener, where along it, and what the layer's width follows. */
export const ANCHOR_SIDES = ['bottom', 'top', 'start', 'end'] as const
export const ANCHOR_ALIGNS = ['start', 'center', 'end'] as const
export const ANCHOR_WIDTHS = ['button', 'min-button'] as const
/** The layers an `anchor` sits in. */
export const ANCHOR_LAYERS = [
  'style.base',
  'style.tablet',
  'style.md',
  'style.sm',
  'style.phone',
]
/** The layers that may dress the start of a text: a pointer or a state does not lay its lines out again. */
const START_LAYERS = [...ANCHOR_LAYERS, 'style.dark', 'style.print']

/** The largest text, in px: a word across a wide window. A control's own text (`input.size`) keeps 240. */
export const MAX_TEXT = 600

export const PROPS = {
  width: sz('width'),
  minWidth: sz('min-width'),
  maxWidth: maxSz('max-width'),
  height: sz('height'),
  minHeight: sz('min-height'),
  maxHeight: maxSz('max-height'),
  aspect: {
    forms: 'a number from 0.25 to 4',
    example: 1.5,
    check: (v: unknown) => num(v, 0.25, 4),
    css: (v: number) => `aspect-ratio:${v}`,
  },
  padding: {
    forms:
      'a number from 0 to 400, a percentage {"n":0 to 100,"unit":"%"}, a step {"step":"xs"|"s"|"m"|"l"|"xl"|"2xl"}, or four of them [top,right,bottom,left]',
    example: 16,
    check: spaceBox(400),
    css: (v: SpaceV | SpaceV[]) => `padding:${spaceBoxCss(v)}`,
  },
  margin: {
    forms:
      'a number from -400 to 400, a percentage {"n":-100 to 100,"unit":"%"}, a step {"step":"m"}, or four of them [top,right,bottom,left]',
    example: 16,
    check: spaceBox(400, -400),
    css: (v: SpaceV | SpaceV[]) => `margin:${spaceBoxCss(v)}`,
  },
  // After margin, so it wins over the inline sides of a margin value.
  place: {
    forms:
      'one of start, center, end: where the block itself sits across its parent (align is for the blocks inside it)',
    example: 'center',
    check: oneOf('start', 'center', 'end'),
    css: (v: 'start' | 'center' | 'end') =>
      v === 'start'
        ? 'margin-inline-end:auto'
        : v === 'end'
          ? 'margin-inline-start:auto'
          : 'margin-inline:auto',
  },
  gap: {
    forms:
      'a number from 0 to 200, a percentage {"n":0 to 100,"unit":"%"}, or a step {"step":"xs"|"s"|"m"|"l"|"xl"|"2xl"}',
    example: 16,
    check: space(200),
    css: (v: SpaceV) => `gap:${spaceCss(v)}`,
  },
  // Written after `gap`, whose rows it replaces.
  rowGap: {
    forms: 'the forms of gap, for the room between rows alone',
    example: 32,
    check: space(200),
    css: (v: SpaceV) => `row-gap:${spaceCss(v)}`,
  },
  direction: map('flex-direction', { row: 'row', column: 'column' }),
  wrap: flag('flex-wrap:wrap'),
  justify: map('justify-content', {
    start: 'start',
    center: 'center',
    end: 'end',
    between: 'space-between',
    around: 'space-around',
  }),
  align: map('align-items', {
    start: 'start',
    center: 'center',
    end: 'end',
    stretch: 'stretch',
    baseline: 'baseline',
  }),
  bg: {
    forms: COLOR_FORMS,
    example: 'brand',
    check: color,
    css: (v: C) => `background-color:${colorCss(v)}`,
  },
  // Written on the dialog's `::backdrop` by compile/styles.ts, never in the block's own rule.
  backdrop: {
    forms: `${COLOR_FORMS}, or "none" for no dim`,
    example: '#00000080',
    check: (v: unknown) => (v === 'none' ? v : color(v)),
    css: () => '',
  },
  // Written by compile/styles.ts as rules after the layer's own, never in the block's own rule.
  anchor: {
    forms: `{"side":${ANCHOR_SIDES.map(w => `"${w}"`).join(' | ')},"align"?:${ANCHOR_ALIGNS.map(w => `"${w}"`).join(' | ')},"gap"?:0 to 64 whole px,"width"?:${ANCHOR_WIDTHS.map(w => `"${w}"`).join(' | ')}}`,
    example: { side: 'bottom', align: 'start', gap: 4 },
    check: (v: unknown) => {
      if (!isObj(v) || !only(v, ['side', 'align', 'gap', 'width']))
        return undefined
      const side = oneOf(...ANCHOR_SIDES)(v.side)
      if (side === undefined) return undefined
      const out: NonNullable<Decl['anchor']> = { side }
      if (v.align !== undefined) {
        const align = oneOf(...ANCHOR_ALIGNS)(v.align)
        if (align === undefined) return undefined
        out.align = align
      }
      if (v.gap !== undefined) {
        const gap = int(v.gap, 0, 64)
        if (gap === undefined) return undefined
        out.gap = gap
      }
      if (v.width !== undefined) {
        const width = oneOf(...ANCHOR_WIDTHS)(v.width)
        if (width === undefined) return undefined
        out.width = width
      }
      return out
    },
    css: () => '',
  },
  bgImage: {
    forms: 'an asset id',
    example: 'hero',
    check: (v: unknown) =>
      typeof v === 'string' && ASSET_RE.test(v) ? v : undefined,
    css: (v: string, ctx: StyleCtx) => {
      const u = ctx.fileUrl(v)
      if (!u) return ''
      return `background-image:url("${encodeURI(wellFormed(u)).replace(/"/g, '%22')}");background-size:cover`
    },
  },
  // After bg and bgImage: it clips what they paint. A later layer cannot undo it, since the one value is the only one.
  bgClip: {
    forms: 'one of padding',
    example: 'padding',
    check: oneOf('padding'),
    css: () => 'background-clip:padding-box',
  },
  color: {
    forms: COLOR_FORMS,
    example: 'ink',
    check: color,
    css: (v: C) => `color:${colorCss(v)}`,
  },
  // Look-token hook (Task 4.0b). Before border, radius and shadow, so those keys on the same widget win.
  surface: {
    forms: 'one of card, button',
    example: 'card',
    check: oneOf('card', 'button'),
    css: (v: keyof typeof SURFACES) => SURFACES[v],
  },
  border: {
    forms: `{"width":0 to 64,"color":${COLOR_FORMS},"style"?:"solid"|"dashed"|"dotted"|"double","sides"?:["top"|"right"|"bottom"|"left"]}`,
    example: { width: 1, color: 'line' },
    check: (v: unknown) => {
      if (!isObj(v) || !only(v, ['width', 'style', 'color', 'sides']))
        return undefined
      const width = num(v.width, 0, 64)
      const c = color(v.color)
      if (
        width === undefined ||
        c === undefined ||
        (v.style !== undefined &&
          !oneOf('solid', 'dashed', 'dotted', 'double')(v.style))
      )
        return undefined
      const style = v.style === undefined ? {} : { style: v.style as string }
      if (v.sides === undefined) return { width, ...style, color: c }
      const sides = v.sides
      if (
        !Array.isArray(sides) ||
        sides.length < 1 ||
        sides.length > 4 ||
        new Set(sides).size !== sides.length ||
        !sides.every(x => oneOf(...SIDES)(x))
      )
        return undefined
      return {
        width,
        ...style,
        color: c,
        sides: SIDES.filter(x => sides.includes(x)),
      }
    },
    css: (v: { width: number; style?: string; color: C; sides?: string[] }) => {
      const b = `${v.width}px ${v.style ?? 'solid'} ${colorCss(v.color)}`
      return v.sides
        ? v.sides.map(x => `border-${x}:${b}`).join(';')
        : `border:${b}`
    },
  },
  borderTop: sideBorder('top'),
  borderRight: sideBorder('right'),
  borderBottom: sideBorder('bottom'),
  borderLeft: sideBorder('left'),
  borderWidth: {
    forms: 'a number from 0 to 64, or four of them [t,r,b,l]',
    example: 2,
    check: box4(64),
    css: (v: number | number[]) => `border-width:${box4Css(v)}`,
  },
  borderColor: {
    forms: COLOR_FORMS,
    example: 'line',
    check: color,
    css: (v: C) => `border-color:${colorCss(v)}`,
  },
  radius: {
    forms:
      'a number from 0 to 999, four of them [tl,tr,br,bl], or {"n":one or four numbers from 0 to 100,"unit":"%"}',
    example: 8,
    check: (v: unknown) => {
      if (isObj(v)) {
        const n =
          Array.isArray(v.n) &&
          v.n.length === 4 &&
          v.n.every(x => num(x, 0, 100) !== undefined)
            ? v.n
            : num(v.n, 0, 100)
        return only(v, ['n', 'unit']) && v.unit === '%' && n !== undefined
          ? { n, unit: '%' }
          : undefined
      }
      return box4(999)(v)
    },
    css: (v: number | number[] | { n: number | number[]; unit: '%' }) =>
      `border-radius:${typeof v === 'object' && !Array.isArray(v) ? (Array.isArray(v.n) ? v.n : [v.n]).map(n => `${n}%`).join(' ') : box4Css(v as number | number[])}`,
  },
  // Only the control's own rule is written from this (compile/styles.ts); a colour also tints a checkbox, radio or range. A tick control or a range also takes its size (a switch's height is 8 to 96); any other control its text `size`, a variable the control's font-size reads (compile/styles.ts keeps it at 16px on a phone).
  input: {
    forms: `{"bg"?:${COLOR_FORMS},"color"?:${COLOR_FORMS},"border"?:${COLOR_FORMS},"radius"?:0 to 999,"width"?:4 to 640 (to 96 on a checkbox, radio, switch or range),"height"?:4 to 96 (8 to 96 on a switch),"size"?:8 to 240,"weight"?:100 to 900}, at least one; a field only`,
    example: { bg: 'bg', border: 'brand', radius: 8 },
    check: (v: unknown) => {
      if (!isObj(v) || !Object.keys(v).length || !only(v, INPUT_KEYS))
        return undefined
      const out: Record<string, unknown> = {}
      for (const k of INPUT_KEYS) {
        if (v[k] === undefined) continue
        const x =
          k === 'radius'
            ? num(v[k], 0, 999)
            : k === 'size'
              ? num(v[k], 8, 240)
              : k === 'width' || k === 'height'
                ? int(v[k], 4, k === 'width' ? 640 : 96)
                : k === 'weight'
                  ? int(v[k], 100, 900, 100)
                  : color(v[k])
        if (x === undefined) return undefined
        out[k] = x
      }
      return out
    },
    css: (v: {
      bg?: C
      color?: C
      border?: C
      radius?: number
      width?: number
      height?: number
      size?: number
      weight?: number
    }) =>
      [
        v.bg && `background-color:${colorCss(v.bg)}`,
        v.color &&
          `color:${colorCss(v.color)};accent-color:${colorCss(v.color)}`,
        v.border && `border-color:${colorCss(v.border)}`,
        v.radius !== undefined && `border-radius:${v.radius}px`,
        v.width !== undefined && `width:${v.width}px`,
        v.height !== undefined && `height:${v.height}px`,
        v.size !== undefined && `--s-fs:${v.size}px`,
        v.weight !== undefined && `font-weight:${v.weight}`,
      ]
        .filter(Boolean)
        .join(';'),
  },
  // Written on the `legend` of a radio group, a class of its own like the placeholder's.
  legend: {
    forms:
      '{"size"?,"weight"?,"color"?,"font"?,"lineHeight"?,"letterSpacing"?}, each in the form of its own decl, at least one; a radio field only',
    example: { size: 24, weight: 700 },
    check: (v: unknown): Record<string, unknown> | undefined => {
      if (!isObj(v) || !Object.keys(v).length || !only(v, [...LEGEND_KEYS]))
        return undefined
      const out: Record<string, unknown> = {}
      for (const k of LEGEND_KEYS) {
        if (v[k] === undefined) continue
        const x: unknown = PROPS[k].check(v[k])
        if (x === undefined) return undefined
        out[k] = x
      }
      return out
    },
    css: (v: NonNullable<Decl['legend']>, c: StyleCtx) => declCss(v as Decl, c),
  },
  // Written on the `::placeholder` of the control, a class of its own (compile/styles.ts), so each layer of it is written by the one machinery.
  placeholder: {
    forms: COLOR_FORMS,
    example: 'muted',
    check: color,
    css: (v: C) => `color:${colorCss(v)}`,
  },
  // Written on the control of a field and on a button: the scheme the browser draws its own parts in (a date's picker, a number's spin buttons, a link's focus ring).
  colorScheme: {
    forms: '"light", "dark" or "normal"',
    example: 'light',
    check: oneOf('light', 'dark', 'normal'),
    css: (v: string) => `color-scheme:${v}`,
  },
  // Written on the control of a field (compile/styles.ts): it sizes to its own text.
  fieldSizing: {
    forms: '"content"',
    example: 'content',
    check: oneOf('content'),
    css: (v: string) => `field-sizing:${v}`,
  },
  // Written on the control of a message field, a textarea (compile/styles.ts): its corner grip.
  resize: {
    forms: '"none" or "vertical"',
    example: 'none',
    check: oneOf('none', 'vertical'),
    css: (v: string) => `resize:${v}`,
  },
  // Written on the control by compile/styles.ts: the browser's own box (on a select, its arrow) is dropped, and the control's paint draws it.
  appearance: {
    forms: '"none"',
    example: 'none',
    check: oneOf('none'),
    css: () => 'appearance:none;-webkit-appearance:none',
  },
  // Written on the control's `::before` (its own class, `field-mark` and the others): the colour of the check, dot or thumb, and its size as a variable the kind rule reads; on a range it is written on the thumb of each vendor (`::-webkit-slider-thumb`, `::-moz-range-thumb`). A select's icon takes the colour as `color` and the size as `--s-mk` on its holder (compile/styles.ts).
  mark: {
    forms: `{"color"?:${COLOR_FORMS},"size"?:4 to 64}, at least one; a checkbox, radio, switch or range field, or a select with an icon`,
    example: { color: 'bg', size: 14 },
    check: (v: unknown) => {
      if (!isObj(v) || !Object.keys(v).length || !only(v, ['color', 'size']))
        return undefined
      const out: Record<string, unknown> = {}
      if (v.color !== undefined) {
        const c = color(v.color)
        if (c === undefined) return undefined
        out.color = c
      }
      if (v.size !== undefined) {
        const z = num(v.size, 4, 64)
        if (z === undefined) return undefined
        out.size = z
      }
      return out
    },
    css: (v: { color?: C; size?: number }) =>
      [
        v.color && `background-color:${colorCss(v.color)}`,
        v.size !== undefined && `--s-mk:${v.size}px`,
      ]
        .filter(Boolean)
        .join(';'),
  },
  gradient: {
    forms: `{"angle":0 to 360,"stops":[{"color":${COLOR_FORMS},"at":0 to 100,"alpha"?:0 to 1}] (2 to 4 stops),"shape"?:"linear"|"radial","at"?:a point}`,
    example: {
      angle: 135,
      stops: [
        { color: 'brand', at: 0 },
        { color: 'ink', at: 100 },
      ],
    },
    check: (v: unknown) => {
      if (!isObj(v) || !only(v, ['angle', 'stops', 'shape', 'at']))
        return undefined
      const angle = num(v.angle, 0, 360)
      if (
        angle === undefined ||
        !Array.isArray(v.stops) ||
        v.stops.length < 2 ||
        v.stops.length > 4
      )
        return undefined
      if (v.shape !== undefined && !oneOf('linear', 'radial')(v.shape))
        return undefined
      // The centre belongs to a radial gradient only.
      if (
        v.at !== undefined &&
        (v.shape !== 'radial' ||
          !oneOf(...(Object.keys(POINTS) as (keyof typeof POINTS)[]))(v.at))
      )
        return undefined
      const stops = []
      for (const x of v.stops) {
        const c =
          isObj(x) && only(x, ['color', 'at', 'alpha'])
            ? color(x.color)
            : undefined
        const at = isObj(x) ? num(x.at, 0, 100) : undefined
        const alpha =
          isObj(x) && x.alpha !== undefined ? num(x.alpha, 0, 1) : undefined
        if (
          c === undefined ||
          at === undefined ||
          (isObj(x) && x.alpha !== undefined && alpha === undefined)
        )
          return undefined
        stops.push({ color: c, at, ...(alpha === undefined ? {} : { alpha }) })
      }
      return {
        angle,
        stops,
        ...(v.shape === undefined ? {} : { shape: v.shape }),
        ...(v.at === undefined ? {} : { at: v.at }),
      }
    },
    css: (v: {
      angle: number
      stops: { color: C; at: number; alpha?: number }[]
      shape?: 'linear' | 'radial'
      at?: keyof typeof POINTS
    }) =>
      `background-image:${v.shape === 'radial' ? `radial-gradient(circle at ${POINTS[v.at ?? 'center']}` : `linear-gradient(${v.angle}deg`},${v.stops.map(x => `${alphaCss(x.color, x.alpha)} ${x.at}%`).join(',')})`,
  },
  blur: {
    forms: 'px from 0 to 40',
    example: 8,
    check: (v: unknown) => num(v, 0, 40),
    css: (v: number) =>
      `backdrop-filter:blur(${v}px);-webkit-backdrop-filter:blur(${v}px)`,
  },
  shadow: {
    forms:
      'soft, strong, {"style":"<site shadow id>"}, {"x","y","blur","spread","color"} or a list of 1 to 4 layers, each {"x",…} or {"style":…}',
    example: 'soft',
    check: (v: unknown) => {
      if (typeof v === 'string')
        return Object.hasOwn(SHADOWS, v) ? v : undefined
      const one = (x: unknown) =>
        isObj(x) && 'style' in x ? ref(x) : shadowLayer(x)
      if (Array.isArray(v)) {
        if (v.length < 1 || v.length > 4) return undefined
        const out = []
        for (const el of v as unknown[]) {
          const item = one(el)
          if (item === undefined) return undefined
          out.push(item)
        }
        return out
      }
      return one(v)
    },
    css: (v: NonNullable<Decl['shadow']>) => `box-shadow:${shadowText(v)}`,
  },
  // The focus mark, kept to the focus layers (checkStyle). A colour alone recolours the outline the element already has (core's on a button, the browser's ring on a link or a field). Width starts at 1 so a 0 can't be a hidden none; offset may be negative like a shadow's spread. Whether a node that removes it keeps a mark is judged on the applied style (validate/focusMark.ts).
  outline: {
    forms: `"none", or {"color":${COLOR_FORMS},"width"?:1 to 64,"offset"?:-100 to 100} (a colour whose alpha is not 00), in the focus or darkFocus layer of a button, icon, field or details, or a row, column or box with a link (a details writes it on its summary); "none" needs one focus layer to write a shadow that draws or a whole border, border: { width, color }, that no later layer replaces (on a details, the shadow of its summary)`,
    example: { color: 'brand' },
    check: (v: unknown) => {
      if (v === 'none') return v
      if (!isObj(v) || !only(v, ['color', 'width', 'offset'])) return undefined
      const c = color(v.color)
      // a fully transparent colour hides the mark as surely as none does
      if (c === undefined || isClear(c)) return undefined
      const [width, offset] = [
        v.width === undefined ? undefined : num(v.width, 1, 64),
        v.offset === undefined ? undefined : num(v.offset, -100, 100),
      ]
      if (
        (v.width !== undefined && width === undefined) ||
        (v.offset !== undefined && offset === undefined)
      )
        return undefined
      return {
        color: c,
        ...(width === undefined ? {} : { width }),
        ...(offset === undefined ? {} : { offset }),
      }
    },
    css: (v: 'none' | { color: C; width?: number; offset?: number }) =>
      v === 'none'
        ? 'outline:none'
        : [
            v.width === undefined
              ? `outline-color:${colorCss(v.color)}`
              : `outline:${v.width}px solid ${colorCss(v.color)}`,
            v.offset !== undefined && `outline-offset:${v.offset}px`,
          ]
            .filter(Boolean)
            .join(';'),
  },
  // Written on the summary by compile/styles.ts, never in the details' own rule: each key goes through its own decl's check and CSS (`declCss` below), so the summary's `shadow` is a ring the focus guard reads (validate/focusMark.ts).
  summary: {
    forms:
      '{"padding"?,"radius"?,"bg"?,"color"?,"underline"?,"shadow"?,"gap"?,"transition"?}, each in the form of its own decl, but a transition is {"what":"colour"|"paint"|"all","ms":0 to 2000,"ease":"smooth"|"out"|"in-out"|"spring"|"linear"|"sine","delay"?:0 to 2000} (it plays nothing else on a summary, and takes no opening); at least one; a details only',
    example: { padding: 16, shadow: 'soft' },
    check: (v: unknown): Record<string, unknown> | undefined => {
      if (!isObj(v) || !Object.keys(v).length || !only(v, [...SUMMARY_KEYS]))
        return undefined
      const out: Record<string, unknown> = {}
      for (const k of SUMMARY_KEYS) {
        if (v[k] === undefined) continue
        const x = PROPS[k].check(v[k])
        // a summary never opens or closes: its transition has no `opening`
        if (
          x === undefined ||
          (k === 'transition' && 'opening' in (x as object))
        )
          return undefined
        out[k] = x
      }
      return out
    },
    css: (v: NonNullable<Decl['summary']>, c: StyleCtx) =>
      declCss(v as Decl, c),
  },
  // The drawn marker and the native one read it (`--s-mc`); compile/stylesRules.ts writes their rules.
  markerColor: {
    forms: COLOR_FORMS,
    example: 'brand',
    check: color,
    css: (v: C) => `--s-mc:${colorCss(v)}`,
  },
  // The button's icon reads it (`--s-bi`); compile/styles.ts writes the rule that sizes the icon.
  iconSize: px('--s-bi', 4, 128, 16),
  opacity: {
    forms: '0 to 1 in steps of 0.05',
    example: 0.5,
    check: (v: unknown) => int(v, 0, 1, 0.05),
    css: (v: number) => `opacity:${v}`,
  },
  // Look-token hook (Task 4.0b). Before font, letterSpacing and upper, so those keys on the same widget win.
  label: {
    forms: 'true',
    example: true,
    check: (v: unknown) => (v === true ? v : undefined),
    css: () =>
      'font-family:var(--s-label,inherit);text-transform:var(--s-label-case,none);letter-spacing:var(--s-label-track,normal)',
  },
  // `compileStyles` writes its rule (compile/anchor.ts)
  arrow: {
    forms: 'true',
    example: true,
    check: (v: unknown) => (v === true ? v : undefined),
    css: () => '',
  },
  font: {
    forms: 'sys:sans, sys:serif, sys:mono, cat:<name> or up:<name>',
    example: 'sys:sans',
    check: (v: unknown) =>
      typeof v === 'string' && FONT_RE.test(v) ? v : undefined,
    css: (v: FontRef, ctx: StyleCtx) => {
      const f = ctx.fontFamily(v)
      return f ? `font-family:${f}` : ''
    },
  },
  size: px('font-size', 8, MAX_TEXT, 16),
  weight: {
    forms: '100 to 900 in steps of 100',
    example: 700,
    check: (v: unknown) => int(v, 100, 900, 100),
    css: (v: number) => `font-weight:${v}`,
  },
  lineHeight: {
    forms: 'a number from 0.8 to 4',
    example: 1.5,
    check: (v: unknown) => num(v, 0.8, 4),
    css: (v: number) => `line-height:${v}`,
  },
  letterSpacing: {
    forms: 'em from -0.1 to 0.5',
    example: 0.05,
    check: (v: unknown) => num(v, -0.1, 0.5),
    css: (v: number) => `letter-spacing:${v}em`,
  },
  italic: flag('font-style:italic'),
  underline: {
    forms: 'true or false',
    example: true,
    check: bool,
    css: (v: boolean) => `text-decoration:${v ? 'underline' : 'none'}`,
  },
  strike: {
    forms: 'true or false',
    example: true,
    check: bool,
    css: (v: boolean) => `text-decoration-line:${v ? 'line-through' : 'none'}`,
  },
  underlineColor: {
    forms: COLOR_FORMS,
    example: 'brand',
    check: color,
    css: (v: C) => `text-decoration-color:${colorCss(v)}`,
  },
  underlineOffset: px('text-underline-offset', 0, 20, 4),
  baseline: map('vertical-align', { super: 'super', sub: 'sub' }),
  figures: map('font-variant-numeric', {
    tabular: 'tabular-nums',
    normal: 'normal',
  }),
  smallCaps: flag('font-variant-caps:small-caps'),
  // Keeps a chip, a date or a figure on one line.
  nowrap: flag('white-space:nowrap'),
  preWrap: flag('white-space:pre-wrap'),
  textShadow: {
    forms: '{"x":-50 to 50,"y":-50 to 50,"blur":0 to 100,"color":<colour>}',
    example: { x: 0, y: 2, blur: 4, color: 'ink' },
    check: (v: unknown) => {
      if (!isObj(v) || !only(v, ['x', 'y', 'blur', 'color'])) return undefined
      const [x, y, blur, c] = [
        num(v.x, -50, 50),
        num(v.y, -50, 50),
        num(v.blur, 0, 100),
        color(v.color),
      ]
      return x === undefined ||
        y === undefined ||
        blur === undefined ||
        c === undefined
        ? undefined
        : { x, y, blur, color: c }
    },
    css: (v: { x: number; y: number; blur: number; color: C }) =>
      `text-shadow:${pxs(v.x, v.y, v.blur)} ${colorCss(v.color)}`,
  },
  // Outlined lettering. Not hollow: the stroke is painted under the fill, so it does not eat into the letters.
  textStroke: {
    forms:
      '{"width":0.5 to 4 in steps of 0.5,"color":<colour>,"hollow"?:true|false}',
    example: { width: 1, color: 'ink' },
    check: (v: unknown) => {
      if (!isObj(v) || !only(v, ['width', 'color', 'hollow'])) return undefined
      const [width, c] = [int(v.width, 0.5, 4, 0.5), color(v.color)]
      if (
        width === undefined ||
        c === undefined ||
        (v.hollow !== undefined && bool(v.hollow) === undefined)
      )
        return undefined
      return {
        width,
        color: c,
        ...(v.hollow === undefined ? {} : { hollow: v.hollow as boolean }),
      }
    },
    css: (v: { width: number; color: C; hollow?: boolean }) =>
      `-webkit-text-stroke:${v.width}px ${colorCss(v.color)};${v.hollow === false ? 'paint-order:stroke fill' : '-webkit-text-fill-color:transparent'}`,
  },
  // Only the gradient is written here (as --s-tf, so a hover or phone layer can change it). compile.ts paints it into the letters in one shared rule
  // that holds only where the browser can clip a background to text and forced colours are off, so everywhere else the plain `color` shows.
  // Beside a fill of the block (any layer) a second shared rule keeps that fill under the letters; Firefox shows the fill with plain letters.
  textFill: {
    forms:
      '{"from":<colour>,"to":<colour>,"angle":0 to 360,"fromAlpha"?:0 to 1,"toAlpha"?:0 to 1}',
    example: { from: 'brand', to: 'ink', angle: 90 },
    check: (v: unknown) => {
      if (
        !isObj(v) ||
        !only(v, ['from', 'to', 'angle', 'fromAlpha', 'toAlpha'])
      )
        return undefined
      const [from, to, angle] = [
        color(v.from),
        color(v.to),
        num(v.angle, 0, 360),
      ]
      const fromAlpha =
        v.fromAlpha === undefined ? undefined : num(v.fromAlpha, 0, 1)
      const toAlpha = v.toAlpha === undefined ? undefined : num(v.toAlpha, 0, 1)
      if (
        from === undefined ||
        to === undefined ||
        angle === undefined ||
        (v.fromAlpha !== undefined && fromAlpha === undefined) ||
        (v.toAlpha !== undefined && toAlpha === undefined)
      )
        return undefined
      return {
        from,
        to,
        angle,
        ...(fromAlpha === undefined ? {} : { fromAlpha }),
        ...(toAlpha === undefined ? {} : { toAlpha }),
      }
    },
    css: (v: {
      from: C
      to: C
      angle: number
      fromAlpha?: number
      toAlpha?: number
    }) =>
      `--s-tf:linear-gradient(${v.angle}deg,${alphaCss(v.from, v.fromAlpha)},${alphaCss(v.to, v.toAlpha)})`,
  },
  // The size itself (a share of the parent's width, from the number of characters) is written by compile.ts, which knows the words.
  fitWidth: flag('white-space:nowrap'),
  // The named container the `atWidth` rules of the blocks inside ask about; it is the same name for every block, so the nearest one above is the one asked.
  queryWidth: {
    forms: 'true',
    example: true,
    check: (v: unknown) => (v === true ? true : undefined),
    css: () => 'container:s-q/inline-size',
  },
  upper: flag('text-transform:uppercase'),
  textAlign: map('text-align', {
    start: 'start',
    center: 'center',
    end: 'end',
    justify: 'justify',
  }),
  order: {
    forms: 'a whole number from -50 to 50',
    example: 1,
    check: (v: unknown) => int(v, -50, 50),
    css: (v: number) => `order:${v}`,
  },
  // Float works in a Box (block flow): text after it wraps around it, as on many homepages.
  float: {
    forms: 'one of start, end',
    example: 'start',
    check: oneOf('start', 'end'),
    css: (v: 'start' | 'end') => `float:inline-${v}`,
  },
  sticky: {
    forms: 'top',
    example: 'top',
    check: oneOf('top'),
    css: () => 'position:sticky;top:0',
  },
  // inset/margin/width reset the browser's popover centring, so a pinned layer sits on the edge.
  pin: {
    forms: 'one of top, bottom',
    example: 'top',
    check: oneOf('top', 'bottom'),
    css: (v: 'top' | 'bottom') =>
      `position:fixed;inset:auto;${v}:0;left:0;right:0;margin:0;width:auto;max-width:none;z-index:50`,
  },
  overflow: {
    forms:
      'one of visible, clip, scroll-x, scroll-y, scroll: scroll is what CSS calls auto and clip what it calls hidden',
    example: 'clip',
    check: oneOf('visible', 'clip', 'scroll-x', 'scroll-y', 'scroll'),
    css: (v: string) =>
      v === 'scroll-x'
        ? 'overflow-x:auto'
        : v === 'scroll-y'
          ? 'overflow-y:auto;overscroll-behavior:contain'
          : v === 'scroll'
            ? 'overflow:auto;overscroll-behavior:contain'
            : `overflow:${v}`,
  },
  snap: flag('scroll-snap-type:x mandatory'),
  scrollbar: map('scrollbar-width', { none: 'none', thin: 'thin' }),
  scrollbarGutter: map('scrollbar-gutter', { stable: 'stable', auto: 'auto' }),
  scrollPadding: px('scroll-padding', 0, 200, 4),
  // over an `overflow` that holds its scroll, `auto` is written by `compileStyles` (`--s-os`)
  overscroll: map('overscroll-behavior-x', {
    contain: 'contain',
    auto: 'auto',
  }),
  // Both ends fade by a length that a scroll timeline animates from 0 to `min(12%,40px)` over the first and last 96px of the scroll; `compileStyles` writes the registered properties and the keyframes once, under `@supports`, so a browser without scroll timelines shows no fade.
  edgeFade: {
    forms: 'true or false',
    example: true,
    check: bool,
    css: (v: boolean, ctx: StyleCtx) => {
      if (!v) return ''
      const g = `linear-gradient(to ${ctx.rtl ? 'left' : 'right'},transparent 0,#000 var(--s-efs),#000 calc(100% - var(--s-efe)),transparent 100%)`
      return `-webkit-mask-image:${g};mask-image:${g};animation:s-ef-s 1ms ease-in-out both,s-ef-e 1ms ease-in-out both;animation-timeline:scroll(self inline),scroll(self inline);animation-range:0 96px,calc(100% - 96px) 100%`
    },
  },
  hidden: flag('display:none'),
  position: map('position', {
    relative: 'relative',
    absolute: 'absolute',
    fixed: 'fixed',
    sticky: 'sticky',
  }),
  inset: {
    forms:
      '{"top"?,"right"?,"bottom"?,"left"?} or, following the reading direction, {"top"?,"bottom"?,"start"?,"end"?}, each {"n":number,"unit":"px"|"%"|"ch"|"vh"|"vw"} from -2000 to 2000 px (% and vh and vw -100 to 100)',
    example: { top: { n: 0, unit: 'px' } },
    check: (v: unknown) => {
      if (!isObj(v) || !Object.keys(v).length || !only(v, INSET_SIDES))
        return undefined
      if (
        (v.start !== undefined || v.end !== undefined) &&
        (v.left !== undefined || v.right !== undefined)
      )
        return undefined
      const out: Record<string, OffsetV> = {}
      for (const k of INSET_SIDES) {
        if (v[k] === undefined) continue
        const o = offset(v[k])
        if (o === undefined) return undefined
        out[k] = o
      }
      return Object.keys(out).length ? out : undefined
    },
    css: (v: Record<string, OffsetV>) =>
      INSET_SIDES.filter(k => v[k])
        .map(
          k =>
            `${SIDES.includes(k) ? k : `inset-inline-${k}`}:${offsetCss(v[k])}`,
        )
        .join(';'),
  },
  // compile.ts adds this to the z-index it already writes for Free slots and front/behind blocks.
  z: {
    forms: 'a whole number from -10 to 100',
    example: 1,
    check: (v: unknown) => int(v, -10, 100),
    css: (v: number) => `z-index:${v}`,
  },
  // The four transform parts are written together as one `transform` by declCss.
  move: {
    forms:
      '{"x":{"n":number,"unit":"px"|"%"|"ch"|"vh"|"vw"},"y":{"n":number,"unit":"px"|"%"|"ch"|"vh"|"vw"},"physical"?:true} (x is turned around on a right-to-left page; physical keeps it)',
    example: { x: { n: 10, unit: 'px' }, y: { n: 0, unit: 'px' } },
    check: (v: unknown) => {
      if (
        !isObj(v) ||
        !only(v, ['x', 'y', 'physical']) ||
        (v.physical !== undefined && v.physical !== true)
      )
        return undefined
      const [x, y] = [offset(v.x), offset(v.y)]
      return x === undefined || y === undefined
        ? undefined
        : { x, y, ...(v.physical && { physical: true as const }) }
    },
    css: (v: { x: OffsetV; y: OffsetV }) =>
      `transform:translate(${offsetCss(v.x)},${offsetCss(v.y)})`,
  },
  rotate: {
    forms: 'degrees from -360 to 360',
    example: 45,
    check: (v: unknown) => num(v, -360, 360),
    css: (v: number) => `transform:rotate(${v}deg)`,
  },
  scale: {
    forms: 'a number from 0.1 to 3',
    example: 1.1,
    check: (v: unknown) => num(v, 0.1, 3),
    css: (v: number) => `transform:scale(${v})`,
  },
  skew: {
    forms: '{"x":-45 to 45,"y":-45 to 45} degrees',
    example: { x: 10, y: 0 },
    check: (v: unknown) => {
      if (!isObj(v) || !only(v, ['x', 'y'])) return undefined
      const [x, y] = [num(v.x, -45, 45), num(v.y, -45, 45)]
      return x === undefined || y === undefined ? undefined : { x, y }
    },
    css: (v: { x: number; y: number }) => `transform:skew(${v.x}deg,${v.y}deg)`,
  },
  // Written as part of the one `transform` (transformCss); its blur joins the `filter`.
  flip: {
    forms: '{"x"?:true,"y"?:true,"blur"?:0 to 20}, with x or y true',
    example: { x: true },
    check: (v: unknown) => {
      if (
        !isObj(v) ||
        !only(v, ['x', 'y', 'blur']) ||
        (v.x !== undefined && bool(v.x) === undefined) ||
        (v.y !== undefined && bool(v.y) === undefined)
      )
        return undefined
      const blur = v.blur === undefined ? undefined : num(v.blur, 0, 20)
      if (
        (v.blur !== undefined && blur === undefined) ||
        (v.x !== true && v.y !== true)
      )
        return undefined
      return {
        ...(v.x === true ? { x: true } : {}),
        ...(v.y === true ? { y: true } : {}),
        ...(blur ? { blur } : {}),
      }
    },
    css: (v: { x?: boolean; y?: boolean }) =>
      `transform:scale(${v.x ? -1 : 1},${v.y ? -1 : 1})`,
  },
  origin: {
    forms:
      'one of top-left, top, top-right, left, center, right, bottom-left, bottom, bottom-right',
    example: 'center',
    check: oneOf(...(Object.keys(POINTS) as (keyof typeof POINTS)[])),
    css: (v: keyof typeof POINTS) => `transform-origin:${POINTS[v]}`,
  },
  columns: {
    forms:
      'a list of 1 to 12 tracks: "fit", {"fr":0.1 to 12}, {"n","unit":"px"|"%"} or {"min","max"}',
    example: [{ fr: 1 }, { fr: 1 }],
    check: tracks(12),
    css: (v: TrackV[]) => `grid-template-columns:${v.map(trackCss).join(' ')}`,
  },
  rows: {
    forms:
      'a list of 1 to 24 tracks: "fit", {"fr":0.1 to 12}, {"n","unit":"px"|"%"} or {"min","max"}',
    example: [{ fr: 1 }],
    check: tracks(24),
    css: (v: TrackV[]) => `grid-template-rows:${v.map(trackCss).join(' ')}`,
  },
  areas: {
    forms:
      'a list of 1 to 12 rows of 1 to 12 names each, "." for an empty cell',
    example: [['a', 'b']],
    check: (v: unknown) => {
      if (!Array.isArray(v) || v.length < 1 || v.length > 12) return undefined
      const w = Array.isArray(v[0]) ? v[0].length : 0
      const ok =
        w >= 1 &&
        w <= 12 &&
        v.every(
          r =>
            Array.isArray(r) &&
            r.length === w &&
            r.every(
              c => typeof c === 'string' && (c === '.' || NAME_RE.test(c)),
            ),
        )
      return ok ? v : undefined
    },
    css: (v: string[][]) =>
      `grid-template-areas:${v.map(r => `"${r.join(' ')}"`).join(' ')}`,
  },
  filter: {
    forms:
      '{"brightness"?:0 to 2,"contrast"?:0 to 2,"saturate"?:0 to 3,"grayscale"?:0 to 1,"hue"?:-180 to 180}',
    example: { brightness: 1.2 },
    check: (v: unknown) => {
      if (!isObj(v) || !Object.keys(v).length || !only(v, Object.keys(FILTERS)))
        return undefined
      const out: Record<string, number> = {}
      for (const [k, [lo, hi]] of Object.entries(FILTERS)) {
        if (v[k] === undefined) continue
        const n = num(v[k], lo, hi)
        if (n === undefined) return undefined
        out[k] = n
      }
      return Object.keys(out).length ? out : undefined
    },
    css: (v: Record<string, number>) =>
      `filter:${Object.entries(FILTERS)
        .filter(([k]) => v[k] !== undefined)
        .map(([k, [, , f]]) => f.replace('{}', String(v[k])))
        .join(' ')}`,
  },
  backdropBlur: {
    forms: 'px from 0 to 40',
    example: 8,
    check: (v: unknown) => num(v, 0, 40),
    css: (v: number) =>
      `backdrop-filter:blur(${v}px);-webkit-backdrop-filter:blur(${v}px)`,
  },
  blend: map('mix-blend-mode', {
    multiply: 'multiply',
    screen: 'screen',
    overlay: 'overlay',
    darken: 'darken',
    lighten: 'lighten',
    'color-dodge': 'color-dodge',
    'color-burn': 'color-burn',
    difference: 'difference',
  }),
  clip: {
    forms: 'one of circle, pill, arch, blob',
    example: 'circle',
    check: oneOf('circle', 'pill', 'arch', 'blob'),
    css: (v: keyof typeof CLIPS) => CLIPS[v],
  },
  fade: {
    forms: 'one of top, right, bottom, left, start, end',
    example: 'bottom',
    check: oneOf('top', 'right', 'bottom', 'left', 'start', 'end'),
    css: (v: keyof typeof FADES) => {
      const g = `linear-gradient(${FADES[v]}, transparent, #000 45%)`
      return `-webkit-mask-image:${g};mask-image:${g}`
    },
  },
  mask: {
    forms:
      '{"edge":"top"|"right"|"bottom"|"left"|"radial","strength":5 to 100}',
    example: { edge: 'bottom', strength: 50 },
    check: (v: unknown) => {
      if (!isObj(v) || !only(v, ['edge', 'strength'])) return undefined
      const strength = int(v.strength, 5, 100)
      return oneOf('top', 'right', 'bottom', 'left', 'radial')(v.edge) &&
        strength !== undefined
        ? { edge: v.edge as Edge | 'radial', strength }
        : undefined
    },
    css: (v: { edge: Edge | 'radial'; strength: number }) => {
      const g =
        v.edge === 'radial'
          ? `radial-gradient(closest-side,#000 ${100 - v.strength}%,transparent 100%)`
          : `linear-gradient(${FADES[v.edge]}, transparent, #000 ${v.strength}%)`
      return `-webkit-mask-image:${g};mask-image:${g}`
    },
  },
  cut: {
    forms:
      '{"shape":"chamfer"|"notch","size":2 to 200,"corners"?:["tl"|"tr"|"br"|"bl"]}',
    example: { shape: 'chamfer', size: 12 },
    check: (v: unknown) => {
      if (!isObj(v) || !only(v, ['shape', 'size', 'corners'])) return undefined
      const size = num(v.size, 2, 200)
      if (!oneOf('chamfer', 'notch')(v.shape) || size === undefined)
        return undefined
      if (v.corners === undefined)
        return { shape: v.shape as 'chamfer' | 'notch', size }
      const c = v.corners
      if (
        !Array.isArray(c) ||
        c.length < 1 ||
        c.length > 4 ||
        new Set(c).size !== c.length ||
        !c.every(x => oneOf(...CORNERS)(x))
      )
        return undefined
      return {
        shape: v.shape as 'chamfer' | 'notch',
        size,
        corners: CORNERS.filter(x => c.includes(x)),
      }
    },
    css: (v: {
      shape: 'chamfer' | 'notch'
      size: number
      corners?: string[]
    }) => {
      const s = `${v.size}px`,
        e = (a: string) => `calc(100% - ${s}) ${a}`,
        f = (a: string) => `${a} calc(100% - ${s})`
      const on = (c: string) => !v.corners || v.corners.includes(c)
      const n = v.shape === 'notch'
      // clockwise from the top left; each corner is one point when square, two (a slant) or three (a bite) when cut
      const pts = [
        on('tl')
          ? n
            ? [`0 ${s}`, `${s} ${s}`, `${s} 0`]
            : [`0 ${s}`, `${s} 0`]
          : ['0 0'],
        on('tr')
          ? n
            ? [e('0'), e(s), `100% ${s}`]
            : [e('0'), `100% ${s}`]
          : ['100% 0'],
        on('br')
          ? n
            ? [f('100%'), `calc(100% - ${s}) calc(100% - ${s})`, e('100%')]
            : [f('100%'), e('100%')]
          : ['100% 100%'],
        on('bl')
          ? n
            ? [`${s} 100%`, f(s), f('0')]
            : [`${s} 100%`, f('0')]
          : ['0 100%'],
      ].flat()
      return `clip-path:polygon(${pts.join(',')})`
    },
  },
  // Only a marker is written here; the shared rule that shows the block after scrolling is written by compile.ts.
  appearAfter: {
    forms: 'px of scrolling from 10 to 400',
    example: 100,
    check: (v: unknown) => num(v, 10, 400),
    css: (v: number) => `--s-ap:${v}`,
  },
  fluidSize: {
    forms:
      '{"min":8 to 600,"max":8 to 600} px, max at least min, optional vw (0 to 100) for the preferred size',
    example: { min: 24, max: 48 },
    check: (v: unknown) => {
      if (
        !isObj(v) ||
        !only(v, ['min', 'max', 'vw']) ||
        (v.vw !== undefined && num(v.vw, 0, 100) === undefined)
      )
        return undefined
      const [min, max] = [num(v.min, 8, MAX_TEXT), num(v.max, 8, MAX_TEXT)]
      return min === undefined || max === undefined || max < min
        ? undefined
        : { min, max, ...(v.vw !== undefined ? { vw: v.vw as number } : {}) }
    },
    // Scales from the phone width (390px) to the desktop width (1280px); 890 is the difference.
    css: (v: { min: number; max: number; vw?: number }) =>
      v.vw === undefined
        ? `font-size:clamp(${v.min}px, calc(${v.min}px + (${v.max} - ${v.min}) * ((100vw - 390px) / 890)), ${v.max}px)`
        : `font-size:clamp(${v.min}px,${v.vw}vw,${v.max}px)`,
  },
  // A later layer that gives the number alone changes the count and keeps the gap and the rule.
  textColumns: {
    forms:
      'a whole number from 1 to 4, or {"count":1 to 4,"gap"?:the forms of gap,"rule"?:{"width":0 to 64,"color":<colour>,"style"?:"solid"|"dashed"|"dotted"|"double"}}',
    example: { count: 2, gap: 32, rule: { width: 1, color: 'line' } },
    check: (v: unknown) => {
      if (!isObj(v)) return int(v, 1, 4)
      if (!only(v, ['count', 'gap', 'rule'])) return undefined
      const [count, gap, rule] = [
        int(v.count, 1, 4),
        space(200)(v.gap),
        LINE.check(v.rule),
      ]
      return count === undefined ||
        (v.gap !== undefined && gap === undefined) ||
        (v.rule !== undefined && rule === undefined)
        ? undefined
        : {
            count,
            ...(gap !== undefined && { gap }),
            ...(rule !== undefined && { rule }),
          }
    },
    css: (v: number | { count: number; gap?: SpaceV; rule?: Line }) =>
      typeof v === 'number'
        ? `column-count:${v}`
        : `column-count:${v.count}${v.gap === undefined ? '' : `;column-gap:${spaceCss(v.gap)}`}${v.rule ? `;column-rule:${lineCss(v.rule)}` : ''}`,
  },
  // For a block inside text columns: it stays in one column, or goes across all of them.
  keepWhole: only1('break-inside:avoid'),
  spanColumns: only1('column-span:all'),
  clampLines: {
    forms: 'a whole number from 1 to 10',
    example: 3,
    check: (v: unknown) => int(v, 1, 10),
    css: (v: number) =>
      `display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:${v};overflow:hidden`,
  },
  // Custom properties only: the text's own `::first-letter` rule (styles.ts) reads them, and `initial` leaves each at the browser's value.
  dropCap: {
    forms: `{"lines":2 to 6,"color"?:${COLOR_FORMS},"font"?:the forms of font}, or "none"`,
    example: { lines: 3 },
    check: (v: unknown) => {
      if (v === 'none') return v
      if (!isObj(v) || !only(v, ['lines', 'color', 'font'])) return undefined
      const [lines, c, font] = [
        int(v.lines, 2, 6),
        color(v.color),
        PROPS.font.check(v.font),
      ]
      return lines === undefined ||
        (v.color !== undefined && c === undefined) ||
        (v.font !== undefined && font === undefined)
        ? undefined
        : { lines, ...(c && { color: c }), ...(font && { font }) }
    },
    css: (v: NonNullable<Decl['dropCap']>, ctx: StyleCtx): string => {
      if (v === 'none')
        return '--s-di:initial;--s-df:none;--s-dc:initial;--s-dt:initial'
      const font = v.font && ctx.fontFamily(v.font)
      return `--s-di:${v.lines};--s-df:inline-start${v.color === undefined ? '' : `;--s-dc:${colorCss(v.color)}`}${font ? `;--s-dt:${font}` : ''}`
    },
  } as Prop,
  hangQuotes: {
    forms: 'true or false',
    example: true,
    check: bool,
    css: (v: boolean) => `--s-hq:${v ? '0px' : 'auto'}`,
  },
  overflowWrap: map('overflow-wrap', {
    anywhere: 'anywhere',
    normal: 'normal',
  }),
  indent: {
    forms: 'a number from 0 to 8, in em, for the first line',
    example: 1.5,
    check: (v: unknown) => num(v, 0, 8),
    css: (v: number) => `text-indent:${v}em`,
  },
  // Before `balance`, whose `text-wrap` wins on a heading that sets both.
  hyphens: {
    forms: 'one of auto, manual',
    example: 'auto',
    check: oneOf('auto', 'manual'),
    css: (v: 'auto' | 'manual') =>
      `-webkit-hyphens:${v};hyphens:${v};text-wrap:${v === 'auto' ? 'pretty' : 'wrap'}`,
  },
  balance: flag('text-wrap:balance'),
  // Single-line ellipsis: keeps text on one line, clips overflow with an ellipsis and lets the box shrink.
  // After `hyphens` and `balance`, whose `text-wrap` would let the line break again.
  truncate: flag(
    'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0;max-width:100%',
  ),
  // Only the strength is written here; compile.ts draws the noise in one shared rule per page (a ::before under the content).
  grain: {
    forms: '0 to 1 in steps of 0.05',
    example: 0.1,
    check: (v: unknown) => int(v, 0, 1, 0.05),
    css: (v: number) => `--s-grain:${v}`,
  },
  // Only the animation is named here (as --s-pu); compile/styles.ts plays it, with its keyframes, for visitors who have not asked for less motion. A halo takes the block's text colour.
  pulse: {
    forms: '{"kind":"ping"|"beat","ms":600 to 4000, a whole number}',
    example: { kind: 'ping', ms: 1800 },
    check: (v: unknown) => {
      if (!isObj(v) || !only(v, ['kind', 'ms'])) return undefined
      const kind = oneOf('ping', 'beat')(v.kind)
      const ms = int(v.ms, 600, 4000)
      return kind === undefined || ms === undefined ? undefined : { kind, ms }
    },
    css: (v: { kind: 'ping' | 'beat'; ms: number }) =>
      `--s-pu:s-${v.kind} ${v.ms}ms ${v.kind === 'ping' ? 'cubic-bezier(0,0,.2,1)' : 'ease-in-out'} infinite`,
  },
  // Only the glow is written here (as --s-sp, which reads --px and --py from the nearest container with `track`); compile.ts draws it in one shared ::after rule under the content, centred in the box until the pointer script moves it.
  spotlight: {
    forms:
      '{"size":40 to 1600,"color":<colour>,"strength":0.05 to 1 in steps of 0.05}',
    example: { size: 300, color: 'brand', strength: 0.5 },
    check: (v: unknown) => {
      if (!isObj(v) || !only(v, ['size', 'color', 'strength'])) return undefined
      const [size, c, strength] = [
        int(v.size, 40, 1600),
        color(v.color),
        int(v.strength, 0.05, 1, 0.05),
      ]
      return size === undefined || c === undefined || strength === undefined
        ? undefined
        : { size, color: c, strength }
    },
    css: (v: { size: number; color: C; strength: number }) =>
      `--s-sp:radial-gradient(circle ${v.size}px at calc(var(--px,.5)*100%) calc(var(--py,.5)*100%),${alphaCss(v.color, v.strength)},transparent)`,
  },
  // Only a marker is written here (so the block has a class); compile.ts pins the footer in one shared rule (live pages, wide windows) because the rule reaches the footer's wrapper, not the block.
  reveal: {
    forms: 'true or false',
    example: true,
    check: bool,
    css: (v: boolean) => (v ? '--s-rv:1' : ''),
  },
  // Only a marker is written here; compile.ts lays the site out as a left column of this width on wide live pages.
  side: {
    forms:
      'a width in px, 160 to 480, or {"width":160 to 480,"foldOn":"phone"|"sm"|"md"|"tablet"}',
    example: { width: 280, foldOn: 'tablet' },
    check: (v: unknown) => {
      if (!isObj(v)) return int(v, 160, 480)
      const width = int(v.width, 160, 480)
      return only(v, ['width', 'foldOn']) &&
        width !== undefined &&
        foldsOn(v.foldOn)
        ? { width, foldOn: v.foldOn }
        : undefined
    },
    css: (v: number | { width: number }) =>
      `--s-sd:${typeof v === 'number' ? v : v.width}px`,
  },
  // The pointer script (scripts/pointerHost.ts) writes --pdx, --pdy (-1 to 1 from the middle of the nearest container with `track`) and --pin (1 while the pointer is inside); they are 0 until it does, so without it the block stands still.
  // The individual translate, rotate and scale properties join the block's own `transform`. `lag` is a CSS transition on them, so the block trails the pointer. Before `transition`, so a transition the block sets wins.
  follow: {
    forms:
      '{"x"?:-200 to 200,"y"?:-200 to 200,"rotate"?:-180 to 180,"scale"?:-0.9 to 2,"lag"?:0 to 1}, with x, y, rotate or scale not 0, inside a container with track',
    example: { x: 40, y: 24 },
    check: (v: unknown) => {
      if (!isObj(v) || !only(v, ['x', 'y', 'rotate', 'scale', 'lag']))
        return undefined
      const out: Record<string, number> = {}
      for (const [k, lo, hi] of [
        ['x', -200, 200],
        ['y', -200, 200],
        ['rotate', -180, 180],
        ['scale', -0.9, 2],
        ['lag', 0, 1],
      ] as const) {
        if (v[k] === undefined) continue
        const n = num(v[k], lo, hi)
        if (n === undefined) return undefined
        out[k] = n
      }
      return ['x', 'y', 'rotate', 'scale'].some(k => out[k]) ? out : undefined
    },
    css: (v: {
      x?: number
      y?: number
      rotate?: number
      scale?: number
      lag?: number
    }) => {
      const out: string[] = [],
        on: string[] = []
      if (v.x || v.y) {
        out.push(
          `translate:calc(var(--pdx,0)*${v.x ?? 0}px) calc(var(--pdy,0)*${v.y ?? 0}px)`,
        )
        on.push('translate')
      }
      if (v.rotate) {
        out.push(`rotate:calc(var(--pdx,0)*${v.rotate}deg)`)
        on.push('rotate')
      }
      if (v.scale) {
        out.push(`scale:calc(1 + var(--pin,0)*${v.scale})`)
        on.push('scale')
      }
      if (v.lag)
        out.push(
          `transition-property:${on.join(',')};transition-duration:${Math.round(v.lag * 700)}ms;transition-timing-function:ease-out;transition-delay:0ms`,
        )
      return out.join(';')
    },
  },
  transition: {
    forms:
      '{"what":"colour"|"paint"|"transform"|"opacity"|"size"|"all","ms":0 to 2000,"ease":"smooth"|"out"|"in-out"|"spring"|"linear"|"sine"|"ease","delay"?:0 to 2000,"opening"?:true}',
    example: { what: 'all', ms: 200, ease: 'smooth' },
    check: (v: unknown) => {
      if (
        !isObj(v) ||
        !only(v, ['what', 'ms', 'ease', 'delay', 'opening']) ||
        (v.opening !== undefined && v.opening !== true)
      )
        return undefined
      const [ms, delay] = [
        int(v.ms, 0, 2000),
        v.delay === undefined ? 0 : int(v.delay, 0, 2000),
      ]
      if (
        !oneOf(...(Object.keys(TRANSITIONS) as (keyof typeof TRANSITIONS)[]))(
          v.what,
        ) ||
        !oneOf(...(Object.keys(EASES) as Ease[]))(v.ease) ||
        ms === undefined ||
        delay === undefined
      )
        return undefined
      return {
        what: v.what as string,
        ms,
        ease: v.ease as string,
        ...(v.delay === undefined ? {} : { delay }),
        ...(v.opening === true ? { opening: true } : {}),
      }
    },
    css: (v: {
      what: keyof typeof TRANSITIONS
      ms: number
      ease: Ease
      delay?: number
    }) =>
      `transition-property:${TRANSITIONS[v.what]};transition-duration:${v.ms}ms;transition-timing-function:${EASES[v.ease]};transition-delay:${v.delay ?? 0}ms`,
  },
  // Only a marker is written here (so the block has a class); compile/styles.ts writes the animation in one shared rule per loop, for visitors who have not asked for less motion.
  animate: {
    forms: '"pulse"|"spin"|"shimmer"',
    example: 'spin',
    check: oneOf('pulse', 'spin', 'shimmer'),
    css: (v: 'pulse' | 'spin' | 'shimmer') => `--s-an:${v}`,
  },
  fit: map('object-fit', { cover: 'cover', contain: 'contain' }),
  focus: {
    forms: '{"x":0 to 100,"y":0 to 100} percent',
    example: { x: 50, y: 50 },
    check: (v: unknown) => {
      if (!isObj(v) || !only(v, ['x', 'y'])) return undefined
      const [x, y] = [num(v.x, 0, 100), num(v.y, 0, 100)]
      return x === undefined || y === undefined ? undefined : { x, y }
    },
    css: (v: { x: number; y: number }) => `object-position:${v.x}% ${v.y}%`,
  },
  // Only custom properties are written here, which the texts inside inherit; the base rule of `s-a` reads them.
  links: {
    forms: `{"color"?:"inherit"|${COLOR_FORMS},"underline"?:true|false,"hover"?:{"color"?,"underline"?}}, at least one`,
    example: { color: 'ink', hover: { color: 'brand' } },
    check: (v: unknown) => {
      const part = (x: unknown, keys: string[]) => {
        if (!isObj(x) || !Object.keys(x).length || !only(x, keys))
          return undefined
        const c = x.color === 'inherit' ? 'inherit' : color(x.color)
        if (
          (x.color !== undefined && c === undefined) ||
          (x.underline !== undefined && bool(x.underline) === undefined)
        )
          return undefined
        return {
          ...(c === undefined ? {} : { color: c }),
          ...(x.underline === undefined ? {} : { underline: x.underline }),
        }
      }
      const rest = part(v, ['color', 'underline', 'hover'])
      if (!rest || !isObj(v) || v.hover === undefined) return rest
      const hover = part(v.hover, ['color', 'underline'])
      return hover && { ...rest, hover }
    },
    css: ({ hover, ...rest }: NonNullable<Decl['links']>) => {
      const c = (x: C | 'inherit') =>
        // `--x:inherit` would inherit the variable, not the colour
        x === 'inherit' ? 'currentColor' : colorCss(x)
      const line = (x: boolean) => (x ? 'underline' : 'none')
      // a colour or a line at rest is the hover's too, so a block never keeps the hover made for the page round it
      const over = { ...rest, ...hover }
      return [
        rest.color !== undefined && `--s-lc:${c(rest.color)}`,
        over.color !== undefined && `--s-lh:${c(over.color)}`,
        rest.underline !== undefined && `--s-lu:${line(rest.underline)}`,
        over.underline !== undefined && `--s-lv:${line(over.underline)}`,
      ]
        .filter(Boolean)
        .join(';')
    },
  },
  // Only custom properties are written here; compile.ts turns them into the links' rules (a menu has no per-link style of its own).
  linkHover: {
    forms:
      '{"bg"?,"color"?,"radius"?,"underline"?,"pill"?,"lift"?,"ms"?}, at least one',
    example: { underline: true },
    check: (v: unknown) => {
      if (
        !isObj(v) ||
        !Object.keys(v).length ||
        !only(v, ['bg', 'color', 'radius', 'underline', 'pill', 'lift', 'ms'])
      )
        return undefined
      const out: Record<string, unknown> = {}
      for (const k of ['bg', 'color'])
        if (v[k] !== undefined) {
          const c = color(v[k])
          if (c === undefined) return undefined
          out[k] = c
        }
      for (const k of ['underline', 'pill'])
        if (v[k] !== undefined) {
          if (bool(v[k]) === undefined) return undefined
          out[k] = v[k]
        }
      for (const [k, lo, hi] of [
        ['radius', 0, 999],
        ['lift', -12, 12],
        ['ms', 0, 1000],
      ] as const)
        if (v[k] !== undefined) {
          const n = num(v[k], lo, hi)
          if (n === undefined) return undefined
          out[k] = n
        }
      return Object.keys(out).length ? out : undefined
    },
    css: (v: {
      bg?: C
      color?: C
      radius?: number
      underline?: boolean
      pill?: boolean
      lift?: number
      ms?: number
    }) =>
      [
        v.bg && `--s-lh-bg:${colorCss(v.bg)}`,
        v.color && `--s-lh-c:${colorCss(v.color)}`,
        v.underline !== undefined &&
          `--s-lh-u:${v.underline ? 'underline' : 'none'}`,
        v.pill
          ? '--s-lh-r:999px;--s-lh-p:.3em .8em'
          : v.radius !== undefined && `--s-lh-r:${v.radius}px`,
        v.lift !== undefined && `--s-lh-y:${v.lift}px`,
        v.ms !== undefined && `--s-lh-ms:${v.ms}ms`,
      ]
        .filter(Boolean)
        .join(';'),
  },
  // Only custom properties are written here; compile/styles.ts turns them into the rule on the split units.
  unitHover: {
    forms: '{"yPx":-40 to 40,"color"?}',
    example: { yPx: -8 },
    check: (v: unknown) => {
      if (!isObj(v) || !only(v, ['yPx', 'color'])) return undefined
      const yPx = num(v.yPx, -40, 40)
      const c = v.color === undefined ? undefined : color(v.color)
      if (yPx === undefined || (v.color !== undefined && c === undefined))
        return undefined
      return { yPx, ...(c !== undefined && { color: c }) }
    },
    css: (v: { yPx: number; color?: C }) =>
      `--s-uh-y:${v.yPx}px` + (v.color ? `;--s-uh-c:${colorCss(v.color)}` : ''),
  },
  cursor: map('cursor', {
    default: 'default',
    pointer: 'pointer',
    text: 'text',
    grab: 'grab',
    move: 'move',
    'not-allowed': 'not-allowed',
    'zoom-in': 'zoom-in',
    help: 'help',
    crosshair: 'crosshair',
  }),
  userSelect: {
    ...map('user-select', { none: 'none', text: 'text', auto: 'auto' }),
    // Safari knows the prefixed name alone
    css: (v: 'none' | 'text' | 'auto') =>
      `-webkit-user-select:${v};user-select:${v}`,
  },
  pointerEvents: map('pointer-events', { none: 'none', auto: 'auto' }),
} satisfies Record<keyof Decl, Prop>

/** `<forms>, for example <JSON>`: the end of a refusal about the property. */
export const hint = (k: keyof Decl): string => {
  // the forms of a colour are long: written out once, then named
  const [first, ...rest] = PROPS[k].forms.split(COLOR_FORMS)
  const forms = rest.length
    ? `${first}${COLOR_FORMS}${rest.join('<colour>')}`
    : first
  return `${forms}, for example ${JSON.stringify(PROPS[k].example)}`
}

/** The keys of a value that is one object, each with what it takes ('' where the form does not say) and whether it may be left out. */
function partForms(forms: string) {
  const parts = new Map<string, { form: string; optional: boolean }>()
  const f = forms.replaceAll(COLOR_FORMS, '<colour>')
  const start = f.indexOf('{')
  let depth = 0
  let last: { form: string } | undefined
  let from = 0
  for (let i = start; i >= 0 && i < f.length; i++) {
    if (f[i] === '{' || f[i] === '[') depth++
    const key =
      depth === 1 && (f[i] === '{' || f[i] === ',')
        ? /^"(\w+)"(\??)(:?)/.exec(f.slice(i + 1))
        : null
    if (f[i] === '}' || f[i] === ']') depth--
    if (last && (key || !depth)) last.form = f.slice(from, i)
    // a second object is another form of the value: which one was meant is not known
    if (!depth)
      return /^\}(,| or) (\{|a list)/.test(f.slice(i)) ? new Map() : parts
    if (!key) continue
    last = { form: '' }
    parts.set(
      key[1]!,
      Object.assign(last, { optional: key[2] === '?' }) as never,
    )
    i += key[0].length
    from = i + 1
  }
  return parts
}

/** What is wrong with a value `k` refuses: the keys of an object it can tell apart, else the whole value. */
function valueProblems(at: string, k: keyof Decl, v: unknown): string[] {
  const whole = [`${at} has a value that is not allowed; it takes ${hint(k)}`]
  const parts = partForms(PROPS[k].forms)
  // a length is judged as a whole: what n may be follows from its unit
  if (!isObj(v) || !parts.size || parts.has('unit')) return whole
  const { check } = PROPS[k]
  const keys = Object.keys(v)
  const unknown = keys.filter(x => !parts.has(x))
  if (unknown.length)
    return [
      `${at} has a key it does not take: ${choices(unknown)}; it takes ${choices(parts.keys())}, for example ${JSON.stringify(PROPS[k].example)}`,
    ]
  const missing = [...parts].flatMap(([x, p]) =>
    p.optional || v[x] !== undefined ? [] : [x],
  )
  if (missing.length)
    return [`${at} needs ${choices(missing)}; it takes ${hint(k)}`]
  // a key is wrong when no company makes it right: not alone, and not beside the keys of the example
  const wrong = keys.filter(x =>
    [{}, PROPS[k].example as object].every(
      beside => check({ ...beside, [x]: v[x] }) === undefined,
    ),
  )
  // a note on the colour stands after the object it is in
  const note = /\(a colour [^)]*\)/.exec(PROPS[k].forms)?.[0]
  const said = wrong.map(x => {
    const form =
      parts.get(x)!.form ||
      (Object.hasOwn(PROPS, x) ? hint(x as keyof Decl) : '')
    return `${at}.${x} has a value that is not allowed; it takes ${form.replace('<colour>', COLOR_FORMS)}${note && x === 'color' ? ` ${note}` : ''}`
  })
  return said.length && !wrong.includes('transition') ? said : whole
}

/** Where each property stands in the CSS. */
const PLACE = new Map(
  Object.keys(PROPS).map((k, i) => [k as keyof Decl, i] as const),
)

const TRANSFORMS: (keyof Decl)[] = ['move', 'rotate', 'scale', 'skew', 'flip']
/** One `transform` from whichever of move, rotate, scale and skew are set, in that order. */
function transformCss(d: Decl): string {
  const f: string[] = []
  if (d.move) f.push(PROPS.move.css(d.move as never).slice('transform:'.length))
  if (d.rotate !== undefined) f.push(`rotate(${d.rotate}deg)`)
  if (d.scale !== undefined) f.push(`scale(${d.scale})`)
  if (d.skew) f.push(`skew(${d.skew.x}deg,${d.skew.y}deg)`)
  if (d.flip) f.push(`scale(${d.flip.x ? -1 : 1},${d.flip.y ? -1 : 1})`)
  // a flip's blur is a filter: written here unless the block has a filter of its own, which takes it on (declCss)
  return `transform:${f.join(' ')}${d.flip?.blur && !d.filter ? `;filter:blur(${d.flip.blur}px)` : ''}`
}

/**
 * What a flag set to `false` writes on a layer after base, to undo the `true` of an earlier layer. A flag that is not here
 * (`strike`, which shares one property with `underline`; `hidden`; `fitWidth`, which does more than set `white-space`) writes nothing.
 */
const FLAG_OFF: Partial<Record<keyof Decl, string>> = {
  nowrap: 'white-space:normal',
  // the browser's own: a code text keeps its lines, any other text folds its spaces
  preWrap: 'white-space:revert',
  wrap: 'flex-wrap:nowrap',
  italic: 'font-style:normal',
  smallCaps: 'font-variant-caps:normal',
  upper: 'text-transform:none',
  snap: 'scroll-snap-type:none',
  edgeFade: '-webkit-mask-image:none;mask-image:none;animation:none',
  truncate: 'white-space:normal;overflow:visible;text-overflow:clip',
  balance: 'text-wrap-style:auto',
}

/** A context in which every file and font resolves, so `writes` asks only whether the key has CSS of its own. */
const FOUND: StyleCtx = { fileUrl: () => '/f', fontFamily: () => 'x' }

/** Whether a key set to `v` writes any CSS where a later layer writes it: a flag set to `false` has none without an off value, and `appearAfter`, `reveal`, `side`, `unitHover` and the like are written elsewhere. */
export const writes = (k: keyof Decl, v: unknown): boolean => {
  try {
    return v !== undefined && declCss({ [k]: v } as Decl, FOUND, true) !== ''
  } catch {
    return false
  }
}

/** The CSS properties a key set to `v` writes where a later layer writes it: the name before each colon of what `declCss` answers. A key that sets only a marker (`--s-an`, `--s-pu`) names the marker. */
export const propsOf = (k: keyof Decl, v: unknown): string[] => {
  try {
    return v === undefined
      ? []
      : declCss({ [k]: v } as Decl, FOUND, true)
          .split(';')
          .flatMap(d =>
            d.includes(':') ? [d.slice(0, d.indexOf(':')).trim()] : [],
          )
  } catch {
    return []
  }
}

/** `later`: the declaration is on a layer after base, where `false` on a flag is written as its off value. */
export function declCss(d: Decl, ctx: StyleCtx, later = false): string {
  const out: string[] = []
  let moved = false
  const set = (Object.keys(d) as (keyof Decl)[])
    .filter(k => d[k] !== undefined && PLACE.has(k))
    .sort((a, b) => PLACE.get(a)! - PLACE.get(b)!)
  for (const k of set) {
    if (TRANSFORMS.includes(k)) {
      if (!moved) out.push(transformCss(d))
      moved = true
      continue
    }
    let s = (PROPS[k].css as (v: unknown, c: StyleCtx) => string)(d[k], ctx)
    if (k === 'strike' && d.underline !== undefined) {
      if (d.underline && d.strike)
        s = 'text-decoration-line:underline line-through'
      else if (d.underline && d.strike === false) s = ''
      else if (!d.underline && d.strike === false && later)
        s = 'text-decoration-line:none'
    } else if (k === 'strike' && d.strike === false && !later) {
      s = ''
    }
    // ponytail: a phone borderWidth over a dashed base border draws solid; read the base layer if that matters.
    if (k === 'borderWidth' && !d.border && !SIDE_PROPS.some(x => d[x]))
      s += ';border-style:solid'
    if (k === 'filter' && d.flip?.blur) s += ` blur(${d.flip.blur}px)`
    if (k === 'truncate' && d.truncate === true) {
      if (d.minWidth !== undefined) s = s.replace(';min-width:0', '')
      if (d.maxWidth !== undefined) s = s.replace(';max-width:100%', '')
    }
    if (!s && later && d[k] === false && FLAG_OFF[k]) s = FLAG_OFF[k]!
    // a `nowrap` beside it stands: both write `white-space`
    if (k === 'preWrap' && d.preWrap === false && d.nowrap) continue
    if (k === 'truncate' && d.truncate === false) {
      if (d.nowrap || d.preWrap) s = s.replace('white-space:normal;', '')
      if (d.overflow) s = s.replace('overflow:visible;', '')
    }
    if (s) out.push(s)
  }
  return out.join(';')
}

/** Writes `<` as a CSS escape so a value can never close a style element. */
export function escapeCss(s: string): string {
  return s.replace(/</g, '\\3c ')
}

/** The layers an `outline` may sit in: at rest it would imitate focus, and in a later layer it can only hide it. */
const FOCUS_LAYERS = ['style.focus', 'style.darkFocus']
const UNIVERSAL: readonly StyleLayer[] = [
  'base',
  'tablet',
  'md',
  'sm',
  'phone',
  'hover',
  'dark',
  'darkHover',
  'print',
]
/** What a printed page has no use for: nothing moves on it and nobody points at it. */
const NOT_PRINTED: readonly string[] = [
  'transition',
  'animate',
  'cursor',
  'userSelect',
  'pointerEvents',
  'sticky',
  'pin',
  'follow',
  'anchor',
]

/** What each decl `md` and `sm` refuse would do (`BAND_REFUSED`). */
const BAND_WHAT: Partial<Record<keyof Decl, string>> = {
  z: 'stack a block',
  clampLines: 'clamp lines',
}
/** The most entries of `atWidth` and of `has`. */
export const MAX_AT_WIDTH = 4
export const MAX_HAS = 8
/** The widest and narrowest container width an `atWidth` entry asks about, in whole px. */
export const AT_WIDTH_RANGE = [120, 2000] as const

/** Names every site style a clean declaration points at that `styles` does not have. */
export function missingRefs(
  d: Decl,
  styles: Pick<SiteStyles, 'colors' | 'shadows'>,
): string[] {
  const out: string[] = []
  const walk = (v: unknown, top?: string) => {
    if (Array.isArray(v)) return v.forEach(x => walk(x, top))
    if (!isObj(v)) return
    if (
      typeof v.style === 'string' &&
      (Object.keys(v).length === 1 ||
        (Object.keys(v).length === 2 && typeof v.alpha === 'number'))
    ) {
      const list = top === 'shadow' ? styles.shadows : styles.colors
      if (!list.some(x => x.id === v.style))
        out.push(`${top === 'shadow' ? 'shadow' : 'colour'} style "${v.style}"`)
      return
    }
    for (const x of Object.values(v)) walk(x)
  }
  for (const [k, v] of Object.entries(d))
    if (k === 'summary' && isObj(v))
      for (const [k2, v2] of Object.entries(v)) walk(v2, k2)
    else walk(v, k)
  return out
}

const HAS_KEYS = ['child', 'before', 'after'] as const

/** A state's name or value: lower case, digits and dashes, so nothing typed can reach an attribute or selector. */
export const STATE_NAME = /^[a-z0-9-]{1,32}$/
export const MAX_WHEN = 16
/** Words the renderer already uses as `data-s-<word>` attributes; a state can't take them. */
export const RESERVED = new Set([
  'on',
  'enter',
  'in',
  'open',
  'theme',
  'scope',
  'pattern',
])
/** How long a state may last before it goes back to its `initial`, in ms: under 3 s nobody has read it. */
export const lastsOk = (v: unknown): v is number =>
  Number.isInteger(v) && (v as number) >= 3000 && (v as number) <= 60000
/** A state's name: the grammar, and not a reserved word. */
export const stateNameOk = (v: unknown): v is string =>
  typeof v === 'string' && STATE_NAME.test(v) && !RESERVED.has(v)
/** What a `when` layer compares a field of the row with: a text of 1 to 100 characters, a number or a boolean. */
export const rowIsOk = (v: unknown): v is When['is'] =>
  typeof v === 'boolean' ||
  (typeof v === 'number' && Number.isFinite(v)) ||
  (typeof v === 'string' && v.length > 0 && v.length <= 100)
/** CSS names of styles that have another name here. */
const CSS_NAMES: Record<string, string> = {
  background: 'bg',
  backgroundcolor: 'bg',
  fontsize: 'size',
  fontweight: 'weight',
  fontfamily: 'font',
  borderradius: 'radius',
  boxshadow: 'shadow',
  justifycontent: 'justify',
  alignitems: 'align',
  flexdirection: 'direction',
  flexwrap: 'wrap',
}
/** The style of a kind that a name of another spelling (CSS, dashes, case) stands for. */
export const styleNamed = (
  name: string,
  styles: readonly string[],
): string | undefined => {
  const k = name.replace(/-/g, '').toLowerCase()
  return styles.find(x => x.toLowerCase() === (CSS_NAMES[k] ?? k))
}
/** Declarations that apply on `style.base` only. */
const BASE_ONLY: ReadonlySet<string> = new Set([
  'appearance',
  'backdrop',
  'animate',
  'appearAfter',
  'reveal',
  'side',
  'fitWidth',
  'unitHover',
  'queryWidth',
  'arrow',
])

const CORE_ALLOWED = new Map<readonly string[], ReadonlySet<string>>()
for (const spec of Object.values(KINDS))
  if (Object.isFrozen(spec.styles))
    CORE_ALLOWED.set(spec.styles, new Set<string>(spec.styles))

const MUTABLE_ALLOWED = new WeakMap<
  readonly string[],
  { snapshot: string[]; set: ReadonlySet<string> }
>()

const sameStyles = (a: readonly string[], b: readonly string[]): boolean => {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

function allowedStyles(spec: KindSpec): ReadonlySet<string> {
  const { styles } = spec
  const core = CORE_ALLOWED.get(styles)
  if (core) return core
  if (!Array.isArray(styles)) return new Set<string>(styles)
  const cached = MUTABLE_ALLOWED.get(styles)
  if (cached && sameStyles(styles, cached.snapshot)) return cached.set
  const snapshot = [...styles]
  const set = new Set<string>(snapshot)
  MUTABLE_ALLOWED.set(styles, { snapshot, set })
  return set
}

/** With `styles`, a reference to a site colour or shadow it does not hold is a problem; without, only the shape is checked. `extraKinds` are the kinds a registry's plug-ins add. */
export function checkStyle(
  kind: Kind,
  s: unknown,
  styles?: Pick<SiteStyles, 'colors' | 'shadows'>,
  extraKinds?: ReadonlyMap<string, KindSpec>,
  /** The node carries a `link` (a row, column or box then takes the `focus` layer and the `outline` decl, see `specFor`). */
  linked = false,
  /** The part this change is for scrolls by its own style: the change then takes the `focus` layer too. */
  scrolling = false,
): { style?: Style; problems: string[] } {
  const problems: string[] = []
  const style: Style = {}
  if (!isObj(s)) return { problems: ['style must be an object'] }
  const spec = specFor(kind, linked, extraKinds, scrolling || scrolls(s))
  if (!spec) return { problems: [`${kind} is not a known kind`] }
  const allowed = allowedStyles(spec)
  for (const key of Object.keys(s))
    if (
      key !== 'when' &&
      key !== 'atWidth' &&
      key !== 'has' &&
      !(STATES as readonly string[]).includes(key)
    )
      problems.push(`style.${key.slice(0, 40)} is not a style state`)
  /** One layer's declarations: only properties the kind has, each held to its own check. */
  const layer = (label: string, d: Record<string, unknown>): Decl => {
    const clean: Record<string, unknown> = {}
    // the layer, or the `darkHover` of a `when` entry, and the light one beside it
    const darkHover = label.endsWith('.darkHover')
    const light = darkHover
      ? `${label.slice(0, -'darkHover'.length)}hover`
      : 'style.focus'
    for (const [k, v] of Object.entries(d)) {
      // An undefined value is no value (JSON drops it), as a tree built in memory may hold one.
      if (v === undefined) continue
      if (!Object.hasOwn(PROPS, k))
        problems.push(
          `${label}.${shown(k.slice(0, 40)).slice(0, 40)} is not a style property${
            styleNamed(k, spec.styles)
              ? `; write ${styleNamed(k, spec.styles)}`
              : ['grow', 'flexGrow', 'basis'].includes(k)
                ? `; inside a row or column it goes beside style, in the node's slot: "slot":${k === 'basis' ? '{"basis":{"n":100,"unit":"px"}}' : '{"grow":1}'}`
                : ''
          }`,
        )
      else if (label !== 'style.base' && BASE_ONLY.has(k))
        problems.push(`${label}.${k} applies on the base layer only`)
      else if (label === 'style.print' && NOT_PRINTED.includes(k))
        problems.push(`${label}.${k} has no use in print: remove it`)
      else if (k === 'anchor' && !ANCHOR_LAYERS.includes(label))
        problems.push(
          `${label}.anchor applies in the base, tablet, md, sm and phone layers only: move it to one of them`,
        )
      else if (
        (k === 'dropCap' || k === 'hangQuotes') &&
        allowed.has(k) &&
        !START_LAYERS.includes(label)
      )
        problems.push(
          `${label}.${k} applies in the base, tablet, md, sm, phone, dark and print layers only: move it to one of them`,
        )
      else if (!allowed.has(k))
        problems.push(
          `${label}.${k} does not apply to ${kind}` +
            (k === 'align' && allowed.has('textAlign')
              ? `; use textAlign, which takes ${hint('textAlign')}`
              : '') +
            (k === 'radius' && kind === 'shape'
              ? '; a rect shape takes props.geometry.radius'
              : ''),
        )
      else if (k === 'outline' && !FOCUS_LAYERS.includes(label))
        problems.push(
          `${label}.outline does not belong in this layer: an outline is the focus mark, so set it in style.focus (or style.darkFocus for the dark scheme)`,
        )
      else if (
        label === 'style.focusWithin' &&
        !DARK_STATE_STYLES.includes(k as keyof Decl)
      )
        problems.push(
          `${label}.${k} is not allowed: a focusWithin layer changes paint only; set ${k} in style.base`,
        )
      else if (
        (darkHover || label === 'style.darkFocus') &&
        k !== 'outline' &&
        !DARK_STATE_STYLES.includes(k as keyof Decl)
      )
        problems.push(
          `${label}.${k} is not allowed: a dark layer of a state changes paint only; set it in ${light}, which applies in dark too`,
        )
      else if (
        (label === 'style.md' || label === 'style.sm') &&
        BAND_REFUSED.includes(k as keyof Decl)
      )
        problems.push(
          `${label}.${k} is not allowed: the ${label.slice(6)} layer cannot ${BAND_WHAT[k as keyof Decl]} in a band of widths; set ${k} in style.base, style.tablet or style.phone`,
        )
      // the z-index is worked out with the block's slot and placement, by layout, so an entry has none to write
      else if (k === 'z' && label.startsWith('style.atWidth['))
        problems.push(
          `${label}.z is not allowed: an atWidth entry cannot stack a block at a width of its container; set z in style.base, style.tablet or style.phone`,
        )
      else if (
        label === 'style.disabled' &&
        !DISABLED_STYLES.includes(k as keyof Decl)
      )
        problems.push(
          `${label}.${k} is not allowed: the disabled layer changes paint and opacity only; set ${k} in style.base`,
        )
      else {
        const ok = PROPS[k as keyof Decl].check(v)
        if (ok === undefined)
          problems.push(...valueProblems(`${label}.${k}`, k as keyof Decl, v))
        // a mark's size resizes the control's own box: the layers that change paint only take its colour
        else if (
          k === 'mark' &&
          (ok as { size?: number }).size !== undefined &&
          (darkHover ||
            label === 'style.darkFocus' ||
            label === 'style.disabled')
        )
          problems.push(
            label === 'style.disabled'
              ? `${label}.mark.size is not allowed: the disabled layer changes paint and opacity only; set mark.size in style.base`
              : `${label}.mark.size is not allowed: a dark layer of a state changes paint only; set it in ${light}, which applies in dark too`,
          )
        else clean[k] = ok
      }
    }
    if (styles)
      for (const m of missingRefs(clean as Decl, styles))
        problems.push(`${label} uses a ${m} the site does not have`)
    return clean as Decl
  }
  for (const st of STATES) {
    const d = s[st]
    if (d === undefined) continue
    // darkFocus goes with the focus layer: a kind that cannot take focus has nothing for it to restyle
    if (!UNIVERSAL.includes(st) && !takesLayer(spec, st)) {
      problems.push(
        `style.${st} does not apply to ${kind}` +
          (st !== 'focus' && st !== 'darkFocus'
            ? ''
            : LINKABLE.includes(kind)
              ? ' unless it has a link or scrolls'
              : focusScrolls(kind, extraKinds)
                ? ' unless it scrolls'
                : ''),
      )
      continue
    }
    if (!isObj(d)) {
      problems.push(`style.${st} must be an object`)
      continue
    }
    style[st] = layer(`style.${st}`, d)
  }
  if (s.when !== undefined) {
    if (!Array.isArray(s.when) || s.when.length > MAX_WHEN)
      problems.push('style.when must be a list of at most 16 layers')
    else {
      const when: When[] = []
      s.when.forEach((w, i) => {
        const label = `style.when[${i}]`
        const props = isObj(w) ? w.props : undefined
        if (isObj(w) && w.decl === undefined && props === undefined)
          return void problems.push(
            whenDecls(w).length
              ? `${label} has no decl: give it one, which may be empty, as "decl": {}`
              : `${label} needs decl or props`,
          )
        if (
          !isObj(w) ||
          Object.keys(w).some(
            k =>
              k !== 'state' &&
              k !== 'is' &&
              k !== 'props' &&
              !WHEN_PARTS.includes(k as WhenPart),
          ) ||
          !(isObj(w.decl) || (w.decl === undefined && isObj(props)))
        )
          return void problems.push(
            `${label} is not a state, a value and a style`,
          )
        for (const k of [...WHEN_PARTS, 'props'])
          if (w[k] !== undefined && !isObj(w[k]))
            return void problems.push(`${label}.${k} must be an object`)
        const row = itemStateOk(w.state)
        if (
          row
            ? !rowIsOk(w.is)
            : !(stateNameOk(w.state) || siteStateOk(w.state)) ||
              typeof w.is !== 'string' ||
              !STATE_NAME.test(w.is)
        )
          return void problems.push(
            `${label} has a state name or value that is not allowed`,
          )
        when.push({
          state: w.state as string,
          is: w.is as When['is'],
          decl: {},
          ...Object.fromEntries(
            whenDecls(w).map(([k, d]) => [
              k,
              layer(`${label}.${k}`, d as Record<string, unknown>),
            ]),
          ),
          ...(isObj(props) && { props }),
        })
      })
      style.when = when
    }
  }
  if (s.atWidth !== undefined) {
    if (!Array.isArray(s.atWidth) || s.atWidth.length > MAX_AT_WIDTH)
      problems.push(
        `style.atWidth must be a list of at most ${MAX_AT_WIDTH} layers`,
      )
    else {
      const list: AtWidth[] = []
      s.atWidth.forEach((w, i) => {
        const label = `style.atWidth[${i}]`
        if (
          !isObj(w) ||
          Object.keys(w).some(k => k !== 'min' && k !== 'decl') ||
          !Number.isInteger(w.min) ||
          (w.min as number) < AT_WIDTH_RANGE[0] ||
          (w.min as number) > AT_WIDTH_RANGE[1] ||
          !isObj(w.decl)
        )
          return void problems.push(
            `${label} is not a width from ${AT_WIDTH_RANGE[0]} to ${AT_WIDTH_RANGE[1]} px and a style`,
          )
        list.push({
          min: w.min as number,
          decl: layer(`${label}.decl`, w.decl),
        })
      })
      style.atWidth = list
    }
  }
  if (s.has !== undefined) {
    if (!Array.isArray(s.has) || s.has.length > MAX_HAS)
      problems.push(`style.has must be a list of at most ${MAX_HAS} layers`)
    else {
      const list: Has[] = []
      s.has.forEach((w, i) => {
        const label = `style.has[${i}]`
        const on = isObj(w) ? HAS_KEYS.filter(k => Object.hasOwn(w, k)) : []
        if (
          !isObj(w) ||
          on.length !== 1 ||
          Object.keys(w).some(k => k !== 'decl' && k !== on[0]) ||
          typeof w[on[0]!] !== 'string' ||
          w[on[0]!] === '' ||
          !isObj(w.decl)
        )
          return void problems.push(
            `${label} is not one of child, before or after naming a kind, and a style`,
          )
        const name = w[on[0]!] as string
        // every use is replaced by its component's tree before an entry is matched
        if (name === 'instance')
          return void problems.push(
            `${label} names an instance, which is drawn as its component's top block: name the kind of that block`,
          )
        if (!kindSpec(name as Kind, extraKinds))
          return void problems.push(
            `${label} names a kind this site does not have`,
          )
        list.push({
          [on[0]!]: name,
          decl: layer(`${label}.decl`, w.decl),
        } as unknown as Has)
      })
      style.has = list
    }
  }
  return problems.length ? { problems } : { style, problems }
}
