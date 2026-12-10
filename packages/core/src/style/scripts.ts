import type { FontRef, Node } from '../document/index.ts'
import { heldFont, type SiteFont, type SiteFonts } from './fonts.ts'

/**
 * The scripts a Google family comes split into besides latin, in the order of the stylesheet's subsets: the text each one is for, and one
 * letter of it that a face's `unicode-range` must hold for the face to cover it.
 */
const SCRIPTS: Record<string, [text: RegExp, probe: number]> = {
  'latin-ext': [/[Ā-ɏḀ-ỿⱠ-Ɀ꜠-ꟿ]/, 0x141],
  vietnamese: [/[ĂăĐđĨĩŨũƠơƯưẠ-ỹ]/, 0x1ea1],
  cyrillic: [/[Ѐ-ӿ]/, 0x416],
  greek: [/[Ͱ-Ͽ]/, 0x3b1],
  arabic: [/[؀-ۿݐ-ݿﭐ-﷿ﹰ-ﻼ]/, 0x627],
  hebrew: [/[֐-׿]/, 0x5d0],
  devanagari: [/[ऀ-ॿ]/, 0x905],
  thai: [/[฀-๿]/, 0xe01],
}

/** What a text or button node says. */
export const textOf = (n: Node): string =>
  n.kind === 'button'
    ? String(n.props?.label ?? '')
    : Array.isArray(n.props?.runs)
      ? (n.props.runs as { text?: string }[]).map(r => r.text ?? '').join('')
      : ''

/** The scripts other than latin that a text touches. */
export const scriptsIn = (text: string): string[] =>
  Object.keys(SCRIPTS).filter(s => SCRIPTS[s]![0].test(text))

const hex = (s: string, fill: string) => parseInt(s.replaceAll('?', fill), 16)

/** True when a face of the font has a `unicode-range` that holds the script. A face with none is latin. */
export const coversScript = (font: SiteFont, script: string): boolean => {
  const probe = SCRIPTS[script]?.[1] ?? -1
  return font.files.some(f =>
    f.range?.split(',').some(r => {
      const [lo, hi] = r.trim().slice(2).split('-') as [string, string?]
      return hex(lo, '0') <= probe && probe <= hex(hi ?? lo, 'F')
    }),
  )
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
