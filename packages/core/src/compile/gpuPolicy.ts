import {
  BASE_SCRIPT,
  EMAIL_SCRIPT,
  KEYS_SCRIPT,
  OPEN_SCRIPT,
  PLAYBACK_TIMELINE_SCRIPT,
  INLINE_HASHES,
  GPU_HOST_INTEGRITY,
} from '../scripts/scriptsMin.ts'
import { writeHtml } from './html.ts'
import { sitePolicy } from './policy.ts'

/** A script written into the page (`code`, joined with its neighbours into one inline script) or a file the page loads with an integrity hash (`src`). */
export type PageScript =
  | {
      name: 'base' | 'states' | 'timeline' | 'gpuLoader'
      code: string
      worker?: true
      src?: undefined
      integrity?: undefined
    }
  | {
      name:
        | 'live'
        | 'nav'
        | 'pointer'
        | 'beacon'
        | 'vendors'
        | 'tools'
        | 'tool'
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
const bases = [
  BASE_SCRIPT,
  BASE_SCRIPT + OPEN_SCRIPT,
  BASE_SCRIPT + EMAIL_SCRIPT,
  BASE_SCRIPT + OPEN_SCRIPT + EMAIL_SCRIPT,
  // the same four with the keys script last: INLINE_HASHES holds them after the first 48
  BASE_SCRIPT + KEYS_SCRIPT,
  BASE_SCRIPT + OPEN_SCRIPT + KEYS_SCRIPT,
  BASE_SCRIPT + EMAIL_SCRIPT + KEYS_SCRIPT,
  BASE_SCRIPT + OPEN_SCRIPT + EMAIL_SCRIPT + KEYS_SCRIPT,
]

/** Hash addresses from the same finite script selection used by gen:scripts. */
export function executableHashes(scripts: PageScript[]): string[] {
  const files = scripts.flatMap(s => (s.integrity ? [s.integrity] : []))
  const inline = inlineScripts(scripts)
  if (!inline.length) return files
  const base = bases.indexOf(inline[0].code)
  if (base < 0) throw new Error('Unknown base script.')
  const has = (name: PageScript['name']) => scripts.some(s => s.name === name)
  const gpu = has('gpuLoader')
  const playback = scripts.some(
    s => s.name === 'timeline' && s.code === PLAYBACK_TIMELINE_SCRIPT,
  )
  const hash =
    INLINE_HASHES[
      (base >= 4 ? 48 : 0) +
        (base % 4) +
        (has('states') ? 4 : 0) +
        (playback ? 32 : has('timeline') ? 8 : 0) +
        (gpu ? (playback ? 8 : 16) : 0)
    ]
  return gpu ? [hash, GPU_HOST_INTEGRITY, ...files] : [hash, ...files]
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
