import type { Backend } from '../document/index.ts'
import { EMBEDS } from '../document/embed.ts'
import {
  backendUrlOk,
  frameOriginOk,
  originOk,
  urlOk,
} from '../document/rules.ts'

export type PolicyInput = {
  /** The hashes of every script the site runs; a frame's script hash goes here too, because a `srcdoc` frame inherits this policy. */
  scriptHashes: Iterable<string>
  worker?: boolean
  wasm?: boolean
  backends?: Backend[]
  /** With `img`, images may come only from these origins; without it, from any `https:` address. */
  origins?: { img?: string[] }
  /** Origins of a host that serves the site's own files from elsewhere: added to images, fonts and media. */
  assetOrigins?: string[]
  /** Origins a host's frames load from (`https:`, or a local development origin: `http://localhost` or `http://*.localhost`, with an optional port): added to `frame-src`. */
  frameOrigins?: string[]
  /** The embed providers the site uses. */
  embeds?: string[]
  /** Origins a page may connect to and nothing else (`connect-src`): where the page-view beacon sends to. Not `backends`, which also opens `form-action`. */
  connect?: string[]
  /**
   * The origins of the vendor scripts the site opted into, from core's `VENDORS` table (never from a person's text, so wildcards are written as they are):
   * `script` is added to `script-src` beside the hashes, `connect` to `connect-src`, `img` to `img-src` only when the site declared `origins.img` (it
   * allows every `https:` image otherwise), `frame` to `frame-src`. Nothing else of the policy moves, and no keyword is added.
   */
  vendorOrigins?: {
    script: string[]
    connect: string[]
    img: string[]
    frame: string[]
  }
  /** Where the forms post to: an origin, or `'self'`; a list when they do not all post to one. */
  formAction?: string | readonly string[]
  /** True when the pages fetch each other (body swap). */
  navigation?: boolean
  /** True when a page draws an in-page island that reads its own site (`fetch: 'self'`). */
  fetchSelf?: boolean
}

const unique = (xs: (string | undefined)[]) => [
  ...new Set(xs.filter((x): x is string => x !== undefined)),
]
/** An origin the policy may carry, or undefined: the text must already be a plain origin. */
/** A vendor's origin as the vendor table writes it: `https://` and a host, with at most a leading `*.`; anything else (a `;`, a quote, a line break, a keyword) is left out. */
const VENDOR_ORIGIN = /^https:\/\/(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)+$/
const vendorList = (l: readonly string[] | undefined) =>
  (l ?? []).filter(o => VENDOR_ORIGIN.test(o))
const plain = (o: string | undefined) =>
  o !== undefined && originOk(o) ? o : undefined
const list = (sources: string[], none = "'none'") =>
  sources.length ? sources.join(' ') : none

/**
 * The one policy of a site, starting from nothing and opening each resource kind to the origins the site declares. It is the text of
 * the `<meta>` in every page; `policyHeader` adds what only a header can carry.
 */
export function sitePolicy(input: PolicyInput): string {
  const backends = unique(
    (input.backends ?? []).map(b =>
      !backendUrlOk(b.url)
        ? undefined
        : b.url.startsWith('/')
          ? "'self'"
          : new URL(b.url).origin,
    ),
  )
  const assets = unique((input.assetOrigins ?? []).map(plain))
  const used = unique(input.embeds ?? []).filter(e => Object.hasOwn(EMBEDS, e))
  const frames = unique([
    ...used.map(e => new URL(EMBEDS[e].src).origin),
    ...(input.frameOrigins ?? []).map(f => (frameOriginOk(f) ? f : undefined)),
  ])
  const posters = unique(
    used.map(e => {
      const p = EMBEDS[e].poster
      return p ? new URL(p).origin : undefined
    }),
  )
  const hashes = unique([...input.scriptHashes])
    .filter(h => /^sha(?:256|384|512)-[A-Za-z0-9+/]+={0,2}$/.test(h))
    .map(h => `'${h}'`)
  if (input.wasm) hashes.push("'wasm-unsafe-eval'")
  const vendor = input.vendorOrigins
  const images = input.origins?.img
  const imageSources =
    images === undefined
      ? ['https:']
      : unique([...images.map(plain), ...posters, ...vendorList(vendor?.img)])
  const formAction = unique([
    ...[input.formAction].flat().map(f => (f === "'self'" ? f : plain(f))),
    ...backends,
  ])
  return [
    "default-src 'none'",
    `script-src ${list([...hashes, ...unique(vendorList(vendor?.script))])}`,
    "style-src 'unsafe-inline'",
    `img-src ${unique(["'self'", 'data:', ...imageSources, ...assets]).join(' ')}`,
    `font-src ${["'self'", ...assets].join(' ')}`,
    `media-src ${["'self'", ...assets].join(' ')}`,
    `frame-src ${list(unique([...frames, ...vendorList(vendor?.frame)]))}`,
    `connect-src ${list(unique([input.navigation || input.fetchSelf ? "'self'" : undefined, ...backends, ...(input.connect ?? []).map(plain), ...vendorList(vendor?.connect)]))}`,
    `form-action ${list(formAction, "'self'")}`,
    `worker-src ${input.worker ? 'blob:' : "'none'"}`,
    "base-uri 'none'",
    "object-src 'none'",
  ].join('; ')
}

/** The policy as a response header: it adds `frame-ancestors`, which a `<meta>` ignores, and a `report-uri` when a backend takes reports. */
export function policyHeader(site: { policy: string; reportUri?: string }) {
  return `${site.policy}; frame-ancestors 'self'${site.reportUri && /^(?:https?:\/\/|\/(?!\/))[^\s\x00-\x1f\x7f;,]+$/.test(site.reportUri) ? `; report-uri ${site.reportUri}` : ''}`
}

/** The `form-action` source for the address a form posts to: `'self'` for an address on this site, the origin for another, nothing for one that is not allowed. */
export function formSource(to: string | undefined): string | undefined {
  if (to === undefined || !urlOk(to)) return undefined
  if (to.startsWith('/')) return "'self'"
  try {
    return plain(new URL(to).origin)
  } catch {
    return undefined
  }
}
