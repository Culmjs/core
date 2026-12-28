import type {
  Decl,
  FontRef,
  Node,
  Problem,
  SiteDocument,
} from '../document/index.ts'
import { STATES, whenDecls } from '../document/layers.ts'
import { runLists } from '../document/whenProps.ts'
import { isObj } from '../document/rules.ts'

export const SYSTEM_STACKS: Record<'sans' | 'serif' | 'mono', string> = {
  sans: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  serif: 'Georgia, "Times New Roman", serif',
  mono: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
}

export type FontEntry = {
  family: string
  kind: 'serif' | 'sans' | 'mono' | 'display'
  fallback: FontRef
  files: {
    weight: number | [number, number]
    style: 'normal' | 'italic'
    file: string
    bytes: number
  }[]
}

// Culm ships none of these files: a site that names `cat:<id>` puts the file, by this name, in its `fonts/` folder.
// The sizes are those of the Latin subset in woff2. Variable families have one upright file.
export const FONTS: Record<string, FontEntry> = {
  roboto: {
    family: 'Roboto',
    kind: 'sans',
    fallback: 'sys:sans',
    files: [
      {
        weight: [100, 900],
        style: 'normal',
        file: 'roboto.woff2',
        bytes: 52252,
      },
    ],
  },
  inter: {
    family: 'Inter',
    kind: 'sans',
    fallback: 'sys:sans',
    files: [
      {
        weight: [100, 900],
        style: 'normal',
        file: 'inter.woff2',
        bytes: 68504,
      },
    ],
  },
  'open-sans': {
    family: 'Open Sans',
    kind: 'sans',
    fallback: 'sys:sans',
    files: [
      {
        weight: [300, 800],
        style: 'normal',
        file: 'open-sans.woff2',
        bytes: 53628,
      },
    ],
  },
  lato: {
    family: 'Lato',
    kind: 'sans',
    fallback: 'sys:sans',
    files: [
      { weight: 400, style: 'normal', file: 'lato-400.woff2', bytes: 42228 },
      { weight: 400, style: 'italic', file: 'lato-400i.woff2', bytes: 43712 },
      { weight: 700, style: 'normal', file: 'lato-700.woff2', bytes: 41768 },
    ],
  },
  montserrat: {
    family: 'Montserrat',
    kind: 'sans',
    fallback: 'sys:sans',
    files: [
      {
        weight: [100, 900],
        style: 'normal',
        file: 'montserrat.woff2',
        bytes: 58832,
      },
    ],
  },
  'source-sans-3': {
    family: 'Source Sans 3',
    kind: 'sans',
    fallback: 'sys:sans',
    files: [
      {
        weight: [200, 900],
        style: 'normal',
        file: 'source-sans-3.woff2',
        bytes: 50528,
      },
    ],
  },
  'ibm-plex-sans': {
    family: 'IBM Plex Sans',
    kind: 'sans',
    fallback: 'sys:sans',
    files: [
      {
        weight: [100, 700],
        style: 'normal',
        file: 'ibm-plex-sans.woff2',
        bytes: 47448,
      },
    ],
  },
  'jetbrains-mono': {
    family: 'JetBrains Mono',
    kind: 'mono',
    fallback: 'sys:mono',
    files: [
      {
        weight: [100, 800],
        style: 'normal',
        file: 'jetbrains-mono.woff2',
        bytes: 40460,
      },
    ],
  },
  raleway: {
    family: 'Raleway',
    kind: 'sans',
    fallback: 'sys:sans',
    files: [
      {
        weight: [100, 900],
        style: 'normal',
        file: 'raleway.woff2',
        bytes: 62016,
      },
    ],
  },
  merriweather: {
    family: 'Merriweather',
    kind: 'serif',
    fallback: 'sys:serif',
    files: [
      {
        weight: [300, 900],
        style: 'normal',
        file: 'merriweather.woff2',
        bytes: 206068,
      },
    ],
  },
  'noto-sans': {
    family: 'Noto Sans',
    kind: 'sans',
    fallback: 'sys:sans',
    files: [
      {
        weight: [100, 900],
        style: 'normal',
        file: 'noto-sans.woff2',
        bytes: 56656,
      },
    ],
  },
  lora: {
    family: 'Lora',
    kind: 'serif',
    fallback: 'sys:serif',
    files: [
      { weight: [400, 700], style: 'normal', file: 'lora.woff2', bytes: 37208 },
    ],
  },
  'source-serif-4': {
    family: 'Source Serif 4',
    kind: 'serif',
    fallback: 'sys:serif',
    files: [
      {
        weight: [200, 900],
        style: 'normal',
        file: 'source-serif-4.woff2',
        bytes: 85592,
      },
    ],
  },
  poppins: {
    family: 'Poppins',
    kind: 'sans',
    fallback: 'sys:sans',
    files: [
      { weight: 400, style: 'normal', file: 'poppins-400.woff2', bytes: 8732 },
      { weight: 400, style: 'italic', file: 'poppins-400i.woff2', bytes: 9544 },
      { weight: 700, style: 'normal', file: 'poppins-700.woff2', bytes: 8636 },
    ],
  },
  'ibm-plex-mono': {
    family: 'IBM Plex Mono',
    kind: 'mono',
    fallback: 'sys:mono',
    files: [
      {
        weight: 400,
        style: 'normal',
        file: 'ibm-plex-mono-400.woff2',
        bytes: 15388,
      },
      {
        weight: 400,
        style: 'italic',
        file: 'ibm-plex-mono-400i.woff2',
        bytes: 17460,
      },
      {
        weight: 700,
        style: 'normal',
        file: 'ibm-plex-mono-700.woff2',
        bytes: 15796,
      },
    ],
  },
  oswald: {
    family: 'Oswald',
    kind: 'display',
    fallback: 'sys:sans',
    files: [
      {
        weight: [200, 700],
        style: 'normal',
        file: 'oswald.woff2',
        bytes: 28204,
      },
    ],
  },
  'playfair-display': {
    family: 'Playfair Display',
    kind: 'display',
    fallback: 'sys:sans',
    files: [
      {
        weight: [400, 900],
        style: 'normal',
        file: 'playfair-display.woff2',
        bytes: 52564,
      },
    ],
  },
  'roboto-slab': {
    family: 'Roboto Slab',
    kind: 'serif',
    fallback: 'sys:serif',
    files: [
      {
        weight: [100, 900],
        style: 'normal',
        file: 'roboto-slab.woff2',
        bytes: 48180,
      },
    ],
  },
  'space-grotesk': {
    family: 'Space Grotesk',
    kind: 'sans',
    fallback: 'sys:sans',
    files: [
      {
        weight: [300, 700],
        style: 'normal',
        file: 'space-grotesk.woff2',
        bytes: 26468,
      },
    ],
  },
  newsreader: {
    family: 'Newsreader',
    kind: 'serif',
    fallback: 'sys:serif',
    files: [
      {
        weight: [200, 800],
        style: 'normal',
        file: 'newsreader.woff2',
        bytes: 61632,
      },
    ],
  },
  'dm-sans': {
    family: 'DM Sans',
    kind: 'sans',
    fallback: 'sys:sans',
    files: [
      {
        weight: [100, 1000],
        style: 'normal',
        file: 'dm-sans.woff2',
        bytes: 41220,
      },
    ],
  },
  barlow: {
    family: 'Barlow',
    kind: 'sans',
    fallback: 'sys:sans',
    files: [
      { weight: 400, style: 'normal', file: 'barlow-400.woff2', bytes: 23836 },
      { weight: 400, style: 'italic', file: 'barlow-400i.woff2', bytes: 26948 },
      { weight: 700, style: 'normal', file: 'barlow-700.woff2', bytes: 24588 },
    ],
  },
  'pt-serif': {
    family: 'PT Serif',
    kind: 'serif',
    fallback: 'sys:serif',
    files: [
      {
        weight: 400,
        style: 'normal',
        file: 'pt-serif-400.woff2',
        bytes: 32888,
      },
      {
        weight: 400,
        style: 'italic',
        file: 'pt-serif-400i.woff2',
        bytes: 34720,
      },
      {
        weight: 700,
        style: 'normal',
        file: 'pt-serif-700.woff2',
        bytes: 29348,
      },
    ],
  },
  'pt-sans': {
    family: 'PT Sans',
    kind: 'sans',
    fallback: 'sys:sans',
    files: [
      { weight: 400, style: 'normal', file: 'pt-sans-400.woff2', bytes: 45864 },
      {
        weight: 400,
        style: 'italic',
        file: 'pt-sans-400i.woff2',
        bytes: 43092,
      },
      { weight: 700, style: 'normal', file: 'pt-sans-700.woff2', bytes: 47628 },
    ],
  },
  literata: {
    family: 'Literata',
    kind: 'serif',
    fallback: 'sys:serif',
    files: [
      {
        weight: [200, 900],
        style: 'normal',
        file: 'literata.woff2',
        bytes: 76268,
      },
    ],
  },
  bitter: {
    family: 'Bitter',
    kind: 'serif',
    fallback: 'sys:serif',
    files: [
      {
        weight: [100, 900],
        style: 'normal',
        file: 'bitter.woff2',
        bytes: 43676,
      },
    ],
  },
  'atkinson-hyperlegible': {
    family: 'Atkinson Hyperlegible',
    kind: 'sans',
    fallback: 'sys:sans',
    files: [
      {
        weight: 400,
        style: 'normal',
        file: 'atkinson-hyperlegible-400.woff2',
        bytes: 16884,
      },
      {
        weight: 400,
        style: 'italic',
        file: 'atkinson-hyperlegible-400i.woff2',
        bytes: 18052,
      },
      {
        weight: 700,
        style: 'normal',
        file: 'atkinson-hyperlegible-700.woff2',
        bytes: 17292,
      },
    ],
  },
  'fira-code': {
    family: 'Fira Code',
    kind: 'mono',
    fallback: 'sys:mono',
    files: [
      {
        weight: [300, 700],
        style: 'normal',
        file: 'fira-code.woff2',
        bytes: 38788,
      },
    ],
  },
  'titillium-web': {
    family: 'Titillium Web',
    kind: 'sans',
    fallback: 'sys:sans',
    files: [
      {
        weight: 400,
        style: 'normal',
        file: 'titillium-web-400.woff2',
        bytes: 12616,
      },
      {
        weight: 400,
        style: 'italic',
        file: 'titillium-web-400i.woff2',
        bytes: 14180,
      },
      {
        weight: 700,
        style: 'normal',
        file: 'titillium-web-700.woff2',
        bytes: 12032,
      },
    ],
  },
  rubik: {
    family: 'Rubik',
    kind: 'sans',
    fallback: 'sys:sans',
    files: [
      {
        weight: [300, 900],
        style: 'normal',
        file: 'rubik.woff2',
        bytes: 37632,
      },
    ],
  },
}

export function isFontRef(v: unknown): v is FontRef {
  return (
    typeof v === 'string' &&
    /^(sys:(sans|serif|mono)|(cat|up):[A-Za-z0-9_-]{1,64})$/.test(v)
  )
}

/** A font the site's folder holds (`fonts/<slug>/font.json`), read by the tools and handed to the compile. */
export type SiteFont = {
  family: string
  kind: 'serif' | 'sans' | 'mono' | 'display'
  licence: string
  source: string
  files: {
    weight: number | [number, number]
    style: 'normal' | 'italic'
    file: string
    /** The face's CSS `unicode-range`; a face with none is the latin one. */
    range?: string
  }[]
}
export type SiteFonts = Record<string, SiteFont>

/** The name of a held font: the family in lower case, every run of other characters one dash. */
export const fontSlug = (family: string): string =>
  family
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/
const FILE = /^\d{1,4}(-\d{1,4})?(-[a-z]+)*\.woff2$/
const RANGE = /^(U\+[\dA-F?]{1,6}(-[\dA-F]{1,6})?(, ?(?=U)|$))+$/i
const isW = (n: unknown): n is number =>
  typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 1000

/** Where a `font.json` is not one Culm reads, and why; undefined for one it does. `path` is inside the file, and empty for all of it. */
export function siteFontProblem(
  v: unknown,
): { path: string; message: string } | undefined {
  const no = (path: string, message: string) => ({ path, message })
  const shown = (x: unknown) => `"${String(x).slice(0, 80)}"`
  if (typeof v !== 'object' || v === null || Array.isArray(v))
    return no('', 'It is not the object a font.json holds.')
  const { family, kind, licence, source, files } = v as Record<string, unknown>
  if (typeof family !== 'string' || !/^[A-Za-z0-9 ]{1,64}$/.test(family))
    return no(
      'family',
      'Its family must be 1 to 64 letters without accents, digits and spaces.',
    )
  if (!['serif', 'sans', 'mono', 'display'].includes(kind as string))
    return no('kind', 'Its kind must be serif, sans, mono or display.')
  if (typeof licence !== 'string' || !/^[A-Za-z0-9.+ -]{1,40}$/.test(licence))
    return no(
      'licence',
      'Its licence must be a short name, for example OFL-1.1.',
    )
  if (
    typeof source !== 'string' ||
    !/^https?:\/\/[^\s"'<>()\\{}`]{1,290}$/.test(source)
  )
    return no('source', 'Its source must be the web address it comes from.')
  // 9 weights, upright and italic, in latin and each of the 8 other subsets a fetch can keep
  if (!Array.isArray(files) || files.length < 1 || files.length > 162)
    return no('files', 'Its files must be a list of 1 to 162.')
  for (const [i, f] of files.entries()) {
    const at = `files.${i}`
    if (typeof f !== 'object' || f === null)
      return no(at, 'A file must be an object with weight, style and file.')
    const { weight, style, file, range } = f as Record<string, unknown>
    if (
      !isW(weight) &&
      !(
        Array.isArray(weight) &&
        weight.length === 2 &&
        isW(weight[0]) &&
        isW(weight[1]) &&
        weight[0] <= weight[1]
      )
    )
      return no(
        `${at}.weight`,
        'A weight must be a whole number from 1 to 1000, or two of them from low to high.',
      )
    if (style !== 'normal' && style !== 'italic')
      return no(`${at}.style`, 'A style must be normal or italic.')
    if (typeof file !== 'string' || !FILE.test(file))
      return no(
        `${at}.file`,
        `The file name ${shown(file)} is not one Culm reads: write the weights, for example 200-900.woff2 or 400-italic.woff2.`,
      )
    if (
      range !== undefined &&
      (typeof range !== 'string' || !RANGE.test(range))
    )
      return no(
        `${at}.range`,
        'A range must be a CSS unicode-range, for example U+0000-00FF.',
      )
  }
  return undefined
}

/**
 * A held font as the file says it, or undefined. The family goes into CSS and the file name into a URL, so both are held to a plain
 * grammar (`siteFontProblem`); the result is built again from the fields it knows.
 */
export function checkSiteFont(v: unknown): SiteFont | undefined {
  if (siteFontProblem(v)) return undefined
  const { family, kind, licence, source, files } = v as SiteFont
  return {
    family,
    kind,
    licence,
    source,
    files: files.map(({ weight, style, file, range }) => ({
      weight: Array.isArray(weight) ? [weight[0], weight[1]] : weight,
      style,
      file,
      ...(range ? { range } : {}),
    })),
  }
}

/** The fonts one layer names: its own, its drop cap's and its legend's. */
export const declFonts = (d: Decl): FontRef[] =>
  [
    d.font,
    isObj(d.dropCap) ? d.dropCap.font : undefined,
    isObj(d.legend) ? d.legend.font : undefined,
  ].filter((f): f is FontRef => typeof f === 'string')

/** The fonts a block names itself: in its style's states and `when` rules, its text style, its runs and its marks. */
export function nodeFonts(
  doc: Pick<SiteDocument, 'styles'>,
  w: Node,
): FontRef[] {
  const fonts: FontRef[] = []
  const s = w.style
  const add = (d?: Decl) => {
    if (d) fonts.push(...declFonts(d))
  }
  for (const k of STATES) add(s?.[k])
  for (const x of s?.when ?? []) for (const [, d] of whenDecls(x)) add(d)
  for (const x of [...(s?.atWidth ?? []), ...(s?.has ?? [])]) add(x.decl)
  const ts =
    w.kind === 'text'
      ? doc.styles?.text.find(x => x.id === w.props?.textStyle)?.decl.font
      : undefined
  if (ts) fonts.push(ts)
  for (const [, runs] of runLists(w))
    for (const r of runs)
      if (r && typeof r === 'object' && 'text' in r && r.style?.font)
        fonts.push(r.style.font)
  const marks = w.props?.marks
  if (Array.isArray(marks))
    for (const m of marks)
      if (
        m &&
        typeof m === 'object' &&
        'font' in m &&
        typeof m.font === 'string'
      )
        fonts.push(m.font as FontRef)
  return fonts
}

export const heldFont = (ref: FontRef, fonts?: SiteFonts) => {
  const slug = ref.slice(3)
  return ref.startsWith('up:') &&
    fonts &&
    SLUG.test(slug) &&
    Object.hasOwn(fonts, slug)
    ? { slug, font: checkSiteFont(fonts[slug]) }
    : undefined
}

/** The kind a held font's file says, also when the rest of it cannot be read: its text then keeps the system font of that kind. */
const heldKind = (ref: FontRef, fonts?: SiteFonts) => {
  const h = heldFont(ref, fonts)
  return h && (fonts![h.slug] as Partial<SiteFont> | null)?.kind
}

/** What the fonts in use lack: each is drawn as a system font, or not loaded. */
export function fontNotices(
  refs: FontRef[],
  base: string | undefined,
  fonts?: SiteFonts,
): Problem[] {
  const out: Problem[] = []
  const say = (path: string, message: string) =>
    out.push({ code: 'UNSUPPORTED_CAPABILITY', path, message })
  for (const ref of refs) {
    if (ref.startsWith('sys:')) continue
    if (ref.startsWith('up:')) {
      const h = heldFont(ref, fonts)
      const slug = ref.slice(3)
      const why = h && siteFontProblem(fonts![slug])
      if (!h) {
        say(
          `fonts.${slug}`,
          `The font "${ref}" is used and is not in fonts, so the system font is drawn. ${
            SLUG.test(slug)
              ? `Pass its font.json as fonts.${slug}, with fontBase.`
              : 'Its name can hold only lower case letters, digits and single dashes: rename it here and in fonts.'
          }`,
        )
        continue
      }
      if (why) {
        say(
          ['fonts', slug, why.path].filter(Boolean).join('.'),
          `${why.message} The system font is drawn.`,
        )
        continue
      }
    }
    if (base === undefined)
      say(
        'fontBase',
        `The font "${ref}" is used and there is no fontBase, so its file is not loaded.`,
      )
  }
  return out
}

const entry = (ref: FontRef) => {
  const id = ref.slice(4)
  return ref.startsWith('cat:') && Object.hasOwn(FONTS, id)
    ? FONTS[id]
    : undefined
}

export function fontFamily(
  ref: FontRef,
  fonts?: SiteFonts,
): string | undefined {
  if (ref.startsWith('sys:')) {
    const k = ref.slice(4)
    return Object.hasOwn(SYSTEM_STACKS, k)
      ? SYSTEM_STACKS[k as keyof typeof SYSTEM_STACKS]
      : undefined
  }
  const h = heldFont(ref, fonts)
  if (h) {
    const k = heldKind(ref, fonts)
    const own = k === 'serif' || k === 'mono' ? SYSTEM_STACKS[k] : undefined
    return h.font
      ? `"${h.font.family}", ${own ?? SYSTEM_STACKS.sans}`
      : (own ?? (k === 'sans' ? SYSTEM_STACKS.sans : undefined))
  }
  const e = entry(ref)
  return e && `"${e.family}", ${fontFamily(e.fallback)}`
}

export function fontKind(ref: FontRef, fonts?: SiteFonts): 'serif' | 'sans' {
  return ref === 'sys:serif' ||
    entry(ref)?.kind === 'serif' ||
    heldKind(ref, fonts) === 'serif'
    ? 'serif'
    : 'sans'
}

const face = (
  family: string,
  url: string,
  w: string | number,
  style: string,
  range?: string,
) =>
  `@font-face{font-family:"${family}";src:url(${url}) format("woff2");font-weight:${w};font-style:${style}${range ? `;unicode-range:${range}` : ''};font-display:swap}`

export function fontFaceCss(
  refs: FontRef[],
  base: string,
  fonts?: SiteFonts,
): string {
  const seen = new Set<string>()
  let css = ''
  base = base.replace(/\/+$/, '')
  for (const ref of refs) {
    const h = heldFont(ref, fonts)
    if (h?.font) {
      for (const f of h.font.files) {
        const url = `${base}/${h.slug}/${f.file}`
        const w = Array.isArray(f.weight) ? f.weight.join(' ') : f.weight
        const key = `${url}|${f.style}|${w}|${f.range}`
        if (seen.has(key)) continue
        seen.add(key)
        css += face(h.font.family, url, w, f.style, f.range)
      }
      continue
    }
    const e = entry(ref)
    if (!e) continue
    for (const f of e.files) {
      if (seen.has(f.file)) continue
      seen.add(f.file)
      css += face(
        e.family,
        `${base}/${f.file}`,
        Array.isArray(f.weight) ? f.weight.join(' ') : f.weight,
        f.style,
      )
    }
  }
  return css
}
