import type { FontRef, Node } from '../document/index.ts'
import { runLists, wordings } from '../document/whenProps.ts'
import { heldFont, type SiteFont, type SiteFonts } from './fonts.ts'

const hex = (s: string, fill: string) => parseInt(s.replaceAll('?', fill), 16)
/** True when the code point is in a CSS `unicode-range` list. */
const inRange = (ranges: string, cp: number): boolean =>
  ranges.split(',').some(r => {
    const [lo, hi] = r.trim().slice(2).split('-') as [string, string?]
    return hex(lo, '0') <= cp && cp <= hex(hi ?? lo, 'F')
  })

// The `unicode-range` of Google's `latin` and `latin-ext` blocks (copied from a css2 reply). The two overlap (U+0131, U+0152-0153 and more are in
// latin), so text needs latin-ext only for what is in its range and not in latin's.
const LATIN =
  'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD'
const LATIN_EXT =
  'U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF'
const ext = (text: string) =>
  [...text].some(c => {
    const cp = c.codePointAt(0)!
    return inRange(LATIN_EXT, cp) && !inRange(LATIN, cp)
  })
const within = (re: RegExp) => (text: string) => re.test(text)

/**
 * The scripts a Google family comes split into besides latin, in the order of the stylesheet's subsets: whether a text touches it, and one
 * letter of it that a face's `unicode-range` must hold for the face to cover it.
 */
const SCRIPTS: Record<
  string,
  [touches: (text: string) => boolean, probe: number]
> = {
  'latin-ext': [ext, 0x141],
  vietnamese: [
    within(
      /[\u0102\u0103\u0110\u0111\u0128\u0129\u0168\u0169\u01A0\u01A1\u01AF\u01B0\u1EA0-\u1EF9]/,
    ),
    0x1ea1,
  ],
  cyrillic: [within(/[\u0400-\u04FF]/), 0x416],
  greek: [within(/[\u0370-\u03FF]/), 0x3b1],
  arabic: [
    within(
      /[\u0600-\u06FF\u0750-\u077F\u0870-\u08FF\uFB50-\uFDFF\uFE70-\uFEFC]/,
    ),
    0x627,
  ],
  hebrew: [within(/[\u0590-\u05FF]/), 0x5d0],
  devanagari: [within(/[\u0900-\u097F]/), 0x905],
  thai: [within(/[\u0E00-\u0E7F]/), 0xe01],
}

/**
 * Every text a node shows, joined by spaces: a text's runs, a button's label and the words it shows while it works and once done, the words either has for a state, a field's
 * label, placeholder, choices and the groups of the choices, a details block's summary, and the strings an instance sets. An icon's or a shape's label is only read aloud.
 */
export const textOf = (n: Node): string => {
  const p = n.props ?? {}
  return [
    ...runLists(n).map(([, runs]) =>
      (runs as { text?: string }[]).map(r => r.text ?? '').join(''),
    ),
    ...wordings(n).map(x => x.label),
    n.kind === 'icon' || n.kind === 'shape' ? '' : p.label, // an icon's or a shape's label is read aloud (aria-label), not drawn
    p.placeholder,
    p.busy,
    p.done,
    p.summary,
    ...(Array.isArray(p.options)
      ? (p.options as { label?: unknown; group?: unknown }[]).flatMap(o => [
          o?.group,
          o?.label,
        ])
      : []),
    ...(n.kind === 'instance' ? Object.values(n.set ?? {}) : []),
  ]
    .filter(s => typeof s === 'string' && s)
    .join(' ')
}

/** The scripts other than latin that a text touches. Decomposed letters (NFD) are read as the letters they make. */
export const scriptsIn = (text: string): string[] => {
  const t = text.normalize('NFC')
  return Object.keys(SCRIPTS).filter(s => SCRIPTS[s]![0](t))
}

/** True when a face of the font has a `unicode-range` that holds the script. A face with none is latin. */
export const coversScript = (font: SiteFont, script: string): boolean => {
  const probe = SCRIPTS[script]?.[1] ?? -1
  return font.files.some(f => f.range && inRange(f.range, probe))
}

/** True when a held font among the refs covers the script. */
export const refsCover = (
  refs: FontRef[],
  fonts: SiteFonts | undefined,
  script: string,
): boolean =>
  refs.some(r => {
    const f = heldFont(r, fonts)?.font
    return !!f && coversScript(f, script)
  })
