import {
  BASE_SCRIPT,
  CALENDAR_SCRIPT,
  DAYS_SCRIPT,
  EMAIL_SCRIPT,
  FOLLOW_SCRIPT,
  SAY_SCRIPT,
  SHARE_SCRIPT,
  SHORTCUT_SCRIPT,
  TABS_SCRIPT,
  BACK_SCRIPT,
  FORM_SCRIPT,
  KEYS_SCRIPT,
  LAYER_SCRIPT,
  READ_SCRIPT,
  FILM_SCRIPT,
  OPEN_SCRIPT,
  PLAYBACK_TIMELINE_SCRIPT,
  PICTURES_SCRIPT,
  TRIGGERS_TIMELINE_SCRIPT,
  STATES_SCRIPT,
  TIMELINE_SCRIPT,
  GPU_HOST_INTEGRITY,
  GPU_LOADER_SCRIPT,
  HOVER_SCRIPT,
} from '../scripts/scriptsMin.ts'
import { integrityOf } from '../registry/island.ts'
import { writeHtml } from './html.ts'
import { sitePolicy } from './policy.ts'

/** A script written into the page (`code`, joined with its neighbours into one inline script) or a file the page loads with an integrity hash (`src`). */
export type PageScript =
  | {
      name: 'base' | 'states' | 'pictures' | 'timeline' | 'gpuLoader'
      code: string
      worker?: true
      src?: undefined
      integrity?: undefined
    }
  | {
      name:
        | 'rows'
        | 'live'
        | 'nav'
        | 'pointer'
        | 'beacon'
        | 'vendors'
        | 'page'
        | 'list-tools'
        | 'tools'
        | 'search'
        | 'tool'
        | 'tool-more'
        | 'tool-surface'
        | 'islands'
        | `islands/${string}`
      src: string
      integrity: string
      code?: undefined
      worker?: undefined
    }
  /** The one inline script of a frame document, in a `srcdoc`, or the page's island import map: only its hash goes into the policy, and the manifest prices its bytes. */
  | {
      name: `frames/${string}` | 'importmap'
      integrity: string
      bytes: number
      src?: undefined
      code?: undefined
      worker?: undefined
    }
export type InlineScript = Extract<PageScript, { code: string }>
/** The scripts that are written into the page. */
export const inlineScripts = (scripts: PageScript[]): InlineScript[] =>
  scripts.filter((s): s is InlineScript => s.code !== undefined)
/** The text of the one inline script the page carries. */
export const joinScripts = (inline: InlineScript[]) =>
  inline.map(s => s.code).join(';')

/** The parts of the base script, each on a page that uses it, in the order `build` writes them. No part starts with the whole text of another. */
export const BASE_PARTS: readonly string[] = [
  BASE_SCRIPT,
  OPEN_SCRIPT,
  EMAIL_SCRIPT,
  KEYS_SCRIPT,
  HOVER_SCRIPT,
  FORM_SCRIPT,
  LAYER_SCRIPT,
  DAYS_SCRIPT,
  FOLLOW_SCRIPT,
  SAY_SCRIPT,
  SHARE_SCRIPT,
  TABS_SCRIPT,
  BACK_SCRIPT,
  CALENDAR_SCRIPT,
  READ_SCRIPT,
  FILM_SCRIPT,
  SHORTCUT_SCRIPT,
]
/** Whether a text is parts of the base script, one or more, each at most once and in order, and not a character more. */
const baseKnown = (code: string) => {
  let at = 0
  for (const part of BASE_PARTS)
    if (code.startsWith(part, at)) at += part.length
  return at > 0 && at === code.length
}
/** Whether an inline script's text is one Culm ships. */
const KNOWN: Record<InlineScript['name'], (code: string) => boolean> = {
  base: baseKnown,
  states: code => code === STATES_SCRIPT,
  pictures: code => code === PICTURES_SCRIPT,
  timeline: code =>
    code === TIMELINE_SCRIPT ||
    code === TRIGGERS_TIMELINE_SCRIPT ||
    code === PLAYBACK_TIMELINE_SCRIPT,
  gpuLoader: code => code === GPU_LOADER_SCRIPT,
}
// one entry for each selection of known texts that a page has used
const hashes = new Map<string, string>()

/** The hashes a page's policy lists: the inline script's, only when every part of it is a script Culm ships, then the files'. */
export function executableHashes(scripts: PageScript[]): string[] {
  const files = scripts.flatMap(s => (s.integrity ? [s.integrity] : []))
  const inline = inlineScripts(scripts)
  if (!inline.length) return files
  if (inline.some(s => s.name === 'base' && !KNOWN.base(s.code)))
    throw new Error('Unknown base script.')
  if (!inline.every(s => KNOWN[s.name]?.(s.code)))
    throw new Error('Unknown script.')
  const text = joinScripts(inline)
  let hash = hashes.get(text)
  if (!hash)
    hashes.set(text, (hash = integrityOf(new TextEncoder().encode(text))))
  return inline.some(s => s.name === 'gpuLoader')
    ? [hash, GPU_HOST_INTEGRITY, ...files]
    : [hash, ...files]
}

export const policyMeta = (content: string) =>
  writeHtml({
    tag: 'meta',
    attrs: { 'http-equiv': 'Content-Security-Policy', content },
  })
/** The policy of one page that stands alone: Culm's own scripts and nothing the site declares. A host's `hostScripts` are not in `scripts`, so their hashes are not in it. */
export const pageScriptPolicy = (scripts: PageScript[], wasm = false) =>
  sitePolicy({
    scriptHashes: executableHashes(scripts),
    worker: scripts.some(s => s.worker),
    wasm,
  })

/** Insert only in the compiler-owned opening head, before any page-controlled content. */
export const withPolicy = (html: string, policy: string) =>
  html.replace('<head><meta charset="utf-8">', m => m + policyMeta(policy))
