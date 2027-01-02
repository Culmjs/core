/** Rules several layers share, each written once here, in the lowest layer that needs it. */

/** A plain object: not null, not an array. */
export const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

/** A JSON-style record, including a null-prototype map. Excludes class instances. */
export function isRecord(v: unknown): v is Record<string, unknown> {
  if (!isObj(v)) return false
  const proto = Object.getPrototypeOf(v)
  return proto === null || Object.getPrototypeOf(proto) === null
}

export const fieldsOf = <T>(all: Record<keyof T, true>) =>
  new Set(Object.keys(all))
export const isInt = (v: unknown, lo: number, hi: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi
export const isNum = (v: unknown, lo: number, hi: number): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi
export const oneOf = (v: unknown, list: readonly string[]): v is string =>
  typeof v === 'string' && list.includes(v)

/**
 * A text a person can trust on a screen: every control, direction, zero-width and other character that is not shown is written as
 * `\u{hex}`, a line break too. A zero-width non-joiner between two letters of the Arabic script stays, since Persian spells with it.
 */
export const shown = (text: string): string =>
  text
    .split(/(?<=\p{scx=Arabic})\u200c(?=\p{scx=Arabic})/u)
    .map(part =>
      part.replace(
        /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/gu,
        c => `\\u{${c.codePointAt(0)!.toString(16)}}`,
      ),
    )
    .join('\u200c')

/** What a refusal may choose from, in words: each in quotes and cut at 40 characters, the first 24, then how many more. */
export const choices = (all: Iterable<unknown>): string => {
  // an entry with no id or key has a refusal of its own
  const xs = [...all].filter(x => x !== undefined)
  const said = xs.slice(0, 24).map(
    x =>
      // cut before too, so a long value is not escaped whole
      `"${shown((typeof x === 'object' ? JSON.stringify(x) : String(x)).slice(0, 40)).slice(0, 40)}"`,
  )
  if (xs.length > 24) said.push(`and ${xs.length - 24} more`)
  return said.join(', ') || 'none'
}

/** Field names that must never be read from or written to by a path from outside. */
export const UNSAFE_FIELDS: readonly string[] = [
  '__proto__',
  'constructor',
  'prototype',
]

export const hasControl = (v: string) =>
  [...v].some(ch => ch.charCodeAt(0) < 32 || ch === '\x7f')

/** A text with each half of a surrogate pair that stands alone replaced, as a file writes it: `encodeURIComponent` throws on one. */
export const wellFormed = (s: string) => s.replace(/\p{Cs}/gu, '\ufffd')

/** The most characters a click sets a text value to. */
export const VALUE_WORD_MAX = 200

/** What a click sets a site value of `type` to from a field of a row; undefined where the field holds nothing of that type. The rows script reads a live row by the same rule, but sends a text as it came. */
export const rowValue = (type: string, v: unknown) => {
  if (v == null || typeof v === 'object') return undefined
  const s = String(v)
  // a number past 2^53 has lost its last digits, and would name another row
  if (
    (type === 'number' || typeof v === 'number') &&
    !(s.trim() && !/[xob]/i.test(s) && Math.abs(+s) < 2 ** 53)
  )
    return undefined
  if (type === 'number') return +s
  if (type === 'boolean')
    return s === 'true' || (s === 'false' ? false : undefined)
  // half a character cannot be written, and the text without it could be another row's
  return /\p{Cs}/u.test(s) ? undefined : s
}

/** Safe address schemes only; a leading `//`, a backslash or a control character can escape to another host. Used before an address is saved and before it is written. */
export const urlOk = (v: string) =>
  !hasControl(v) &&
  !v.includes('\\') &&
  /^(https?:|mailto:|#|\/(?!\/))/i.test(v)

/** A site path: `/` for the home page, else `/a` or `/a/b`; segments of lower-case letters, digits and dashes (the page-link characters), so no two slugs name one file and every slug can be linked. */
export const SLUG_RE = /^\/(?:[a-z0-9-]+(?:\/[a-z0-9-]+)*)?$/

/** The name that groups details elements so only one is open. */
export const DETAILS_NAME = /^[a-z0-9-]{1,32}$/

/** A host name the policy may carry: lower-case letters, digits, dots and dashes, so no wildcard, bracket, `;` or space reaches it. */
const HOST_RE = /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/

/**
 * A plain origin: `https://host[:port]`, or `http://localhost[:port]`. The text is parsed, and it is accepted only when the parse gives back the
 * same text, so nothing the author wrote reaches a policy that the parser did not itself produce.
 */
export function originOk(url: string): boolean {
  if (typeof url !== 'string' || url.length > 200) return false
  try {
    const u = new URL(url)
    return (
      u.origin === url &&
      HOST_RE.test(u.hostname) &&
      (u.protocol === 'https:' ||
        (u.protocol === 'http:' && u.hostname === 'localhost'))
    )
  } catch {
    return false
  }
}

/** A local development origin: `http://localhost` or `http://<labels>.localhost`, with an optional port and nothing after it. */
const DEV_ORIGIN_RE = /^http:\/\/(?:[a-z0-9-]+\.)*localhost(?::[0-9]{1,5})?$/

/**
 * An origin a host's frames may load from: an `https:` origin, or a local development origin (`http://localhost[:port]` or
 * `http://<labels>.localhost[:port]`, labels of lower-case letters, digits and dashes). Origin form only: no path, query,
 * fragment or credentials, and the parse must give back the same text.
 */
export function frameOriginOk(url: string): boolean {
  if (typeof url !== 'string' || url.length > 200) return false
  if (originOk(url) && url.startsWith('https:')) return true
  if (!DEV_ORIGIN_RE.test(url)) return false
  try {
    return new URL(url).origin === url
  } catch {
    return false
  }
}

/** A backend address: an origin, then an optional base path of plain segments (no trailing slash, query or fragment), or such a path alone, for a backend on the site's own address. */
export function backendUrlOk(url: string): boolean {
  if (typeof url !== 'string' || url.length > 200) return false
  if (url.startsWith('/'))
    return /^(?:\/(?!\.\.?(?:\/|$))[A-Za-z0-9._~-]+)+$/.test(url)
  try {
    const u = new URL(url)
    return (
      originOk(u.origin) &&
      url === u.origin + (u.pathname === '/' ? '' : u.pathname) &&
      /^(?:\/[A-Za-z0-9._~-]+)*$/.test(u.pathname === '/' ? '' : u.pathname)
    )
  } catch {
    return false
  }
}
