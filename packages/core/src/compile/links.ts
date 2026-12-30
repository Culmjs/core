import { hasAddress, sectionOf } from '../document/sections.ts'
import { type Link, type SiteDocument } from '../document/index.ts'
import { urlOk } from '../document/rules.ts'

/** Every address a compiled site links to. The caller decides how pages and files are addressed. */
export type Links = {
  page(slug: string): string
  file(id: string): string | undefined
  /** Where the static form with this `formId` posts to (`Contact` for one that names none); with nothing given it posts to its own page. Asked with no id, it is the address of a site whose forms all post to one, which the policy allows on every page. */
  form?(id?: string): string | undefined
  /** The address `form()` gives is a sign-in service that expects a password: every one, or as judged for a form's id. Without it a page whose static form would post a password there is refused. */
  passwords?: boolean | ((id: string) => boolean)
  fragment?(id: string): string
  /** The id the page at `slug` gives its part `id`, for a link from another page; undefined when it has no such part. */
  section?(slug: string, id: string): string | undefined
}

/** Why a password may not be posted to the address a host gave for its forms; undefined where it may. */
export function passwordBar(to: string, expected: boolean): string | undefined {
  if (!expected)
    return 'This form would post the password to the address `links.form` gives, and the host has not said that address expects one: set `links.passwords: true` where it is a sign-in service, or make this a live form with a POST source.'
  if (!urlOk(to))
    return 'This form should post the password to the address `links.form` gives, but that address cannot be used: write it as `https://host/path`, or as a path of this site that starts with one `/`, with no space before it.'
  if (/^[#/]/.test(to)) return undefined
  try {
    const { protocol, hostname } = new URL(to)
    if (
      protocol === 'https:' ||
      (protocol === 'http:' &&
        /^(127(\.\d+){3}|\[::1\]|(.+\.)?localhost)$/.test(hostname))
    )
      return undefined
  } catch {
    // an address that cannot be read is no https one
  }
  return 'This form would post the password to an address that is not https, where others can read it on the way: give `links.form` an https address or a path of this site, or make this a live form with a POST source.'
}

/** The page in another of the site's languages: its code (one of `doc.languages`), its address, and its name written in that language. */
export type Alternate = {
  code: string
  href: string
  name: string
}

/** Inventory keys name files. Strip literal URL suffixes before interpreting
 * escapes: an encoded '?' or '#' is still part of the filename. */
export function mediaKey(
  src: unknown,
  available: { has(path: string): boolean } | undefined,
): string | undefined {
  if (
    !available ||
    typeof src !== 'string' ||
    !src.startsWith('/') ||
    src.startsWith('//')
  )
    return undefined
  const path = src.split(/[?#]/, 1)[0]
  if (available.has(path)) return path
  try {
    // Match the folder inventory's encoded spelling, segment by segment.
    const encoded = path
      .split('/')
      .map(s => encodeURIComponent(decodeURIComponent(s)))
      .join('/')
    return available.has(encoded) ? encoded : undefined
  } catch {
    return undefined
  }
}
export const knownMedia = (
  src: unknown,
  available: ReadonlySet<string> | undefined,
): boolean => mediaKey(src, available) !== undefined

/** An address of a part of one of the site's pages, with the id that page writes; any other address as it is. */
function sectionUrl(
  url: string,
  doc: Pick<SiteDocument, 'pages'>,
  links: Links,
): string {
  const s = links.section && sectionOf(url, doc.pages)
  const id = s && links.section!(s.slug, s.id)
  return s && id ? `${s.path}#${id}` : url
}

/** The address a Link points at, or undefined when its target is missing, off, or unsafe. */
export function href(
  link: Link | string,
  doc: Pick<SiteDocument, 'pages'>,
  links: Links,
): string | undefined {
  const l: Link = typeof link === 'string' ? { url: link } : link
  const out =
    'page' in l
      ? doc.pages.some(p => p.slug === l.page && hasAddress(p))
        ? links.page(l.page)
        : undefined
      : 'file' in l
        ? links.file(l.file)
        : 'email' in l
          ? `mailto:${l.email}`
          : /^[^@\s:/?#]+@[^@\s:/?#]+$/.test(l.url)
            ? `mailto:${l.url}` // a bare address is an email link
            : l.url?.startsWith('#') && links.fragment
              ? `#${links.fragment(l.url.slice(1))}`
              : sectionUrl(l.url, doc, links)
  return out !== undefined && urlOk(out) ? out : undefined
}

/** The address as words: what a link with no name shows when the drawing in it is missing. */
export const addressWords = (to: string) =>
  to.replace(/^(https?:\/\/|mailto:|tel:)/i, '').replace(/\/$/, '')

/** The two halves of a plain `mailto:user@domain` address, or null. */
export const mailParts = (to: string | undefined) => {
  const m = to && /^mailto:([^@?\s]+)@([^?\s]+)$/i.exec(to)
  return m ? { u: m[1], d: m[2] } : null
}

/** The props of an `a` for `to`: on a page that hides addresses (`mail`) a plain mailto link has no address in it. `text` reads `user [at] domain` when it is the address. */
export function linkProps(
  to: string | undefined,
  mail: { used: boolean } | undefined,
  text?: string,
) {
  const m = mail && mailParts(to)
  if (!m) return { props: { href: to }, text }
  mail.used = true
  return {
    props: { href: '#', 'data-u': m.u, 'data-d': m.d },
    // the page script puts back the words as the link has them, so these take its case
    text:
      text?.toLowerCase() === `${m.u}@${m.d}`.toLowerCase()
        ? `${m.u} [at] ${m.d}`
        : text,
  }
}

/** Why a file with such a name is not there, or nothing: the letters of the name are then not the fault. */
export const dotFile = (id: unknown) =>
  /(^|\/)\.[^./]/.test(String(id))
    ? 'It is not published: its name, or that of a folder it is in, starts with a dot. Rename it.'
    : ''
