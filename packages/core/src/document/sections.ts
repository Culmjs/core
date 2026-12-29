import type { asDrawn } from './languages.ts'
import { isObj } from './rules.ts'
import type { Node, SiteDocument } from './types.ts'

/** Whether a page is at its slug: it is on, and is neither the page for an address the site does not have nor one that is made into a page for each row. */
export const hasAddress = (p: {
  on?: unknown
  notFound?: unknown
  each?: unknown
}): boolean => p.on === true && p.notFound !== true && p.each === undefined

/** The slug an address of the site asks for: with no query, part or last slash. */
export function pathOf(url: string): string {
  const path = url.split(/[?#]/, 1)[0]!
  // a loop: a pattern for the last slashes tries every slash of a long text
  let end = path.length
  while (end > 1 && path[end - 1] === '/') end--
  return path.slice(0, end)
}

/** What one writer types and another leaves out of the same word: vowel points, accents that are no part of a letter, tatweel, joiners and direction marks. The vowel signs of Hindi or Thai are letters of the word, and stay. */
const OPTIONAL =
  /(?=\p{M})[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Inherited}]|[\p{Cf}ـ]/gu
/** A heading's address in its one spelling, as the page writes it: two that look the same are the same. */
export const oneSpelling = (anchor: string): string =>
  anchor.normalize('NFC').replace(OPTIONAL, '')

/** What stands after the `#` of a link, as the page writes the address of a heading: decoded, in its one spelling. What can be no such address, or needs no decoding (plain a-z), stays as it is: a surface, whose parts all have such names, leaves this out of its client. */
export function partNamed(part: string): string {
  try {
    const id = oneSpelling(decodeURIComponent(part))
    return /\P{ASCII}/u.test(id) && ANCHOR_RE.test(id) ? id : part
  } catch {
    return part
  }
}

/** The page and the part of it an address names (`/guide#signing`), when the page is one of the site's that is on. `#top`, a filter (`#tag=living`), an address Culm answers itself (`#culm-consent`), a link within the page and an address elsewhere name none. `w-signing`, the id the page writes, means the block `signing`. */
export function sectionOf(
  url: unknown,
  pages: SiteDocument['pages'],
): { slug: string; id: string; path: string } | undefined {
  const m =
    typeof url === 'string' && /^(\/(?!\/)[^#?]*)(\?[^#]*)?#([^=]+)$/.exec(url)
  if (!m || m[3] === 'top' || m[3]!.startsWith('culm-')) return undefined
  const slug = pathOf(m[1]!)
  if (!pages.some(p => hasAddress(p) && p.slug === slug)) return undefined
  return {
    slug,
    id: partNamed(m[3]!).replace(/^w-/, ''),
    path: m[1]! + (m[2] ?? ''),
  }
}

/** A heading's own address: lower-case letters, digits and single dashes, of any script. A page writes a block's id as `w-<id>`, so none starts with `w-`; `main` is the page's own content, which the skip link names. */
export const ANCHOR_RE =
  /^(?!w-|culm-|(?:top|main)$)[\p{Ll}\p{Lo}\p{Lm}\p{M}\p{N}]+(?:-[\p{Ll}\p{Lo}\p{Lm}\p{M}\p{N}]+)*$/u
export const isHeading = (level: unknown): boolean =>
  typeof level === 'string' && /^h[1-6]$/.test(level)

/** The blocks a page writes once: what is inside a repeat is written for each row, with no id. */
function written(w: Node, fn: (w: Node) => void): void {
  fn(w)
  if (!w.repeat) for (const c of w.children ?? []) written(c, fn)
}

/** What a link may name on a page, with the header and the footer `draws` gives it (`asDrawn`; none on a surface, where both are empty): the ids of its blocks (`block`) and the addresses of its headings (`anchor`), the header's and the footer's with them. */
export function idsOn(
  doc: Pick<SiteDocument, 'pages' | 'header' | 'footer' | 'languages'>,
  slug: string,
  draws: typeof asDrawn | undefined,
): Map<string, 'block' | 'anchor'> {
  const ids = new Map<string, 'block' | 'anchor'>()
  const page = doc.pages.find(p => hasAddress(p) && p.slug === slug)
  const { header, footer } = draws?.(doc, page) ?? doc
  for (const root of [page?.root, header, footer])
    if (root)
      written(root as Node, w => {
        ids.set(w.id, 'block')
        // an instance may set the address of a heading inside its component
        for (const p of [
          w.props,
          ...Object.values(w.overrides ?? {}).map(o => o?.props),
        ])
          if (typeof p?.anchor === 'string')
            ids.set(oneSpelling(p.anchor), 'anchor')
      })
  return ids
}

/** The parts of the site's pages that the strings in `v` name by their address, by the slug of the page. */
export function sectionsNamed(
  v: unknown,
  pages: SiteDocument['pages'],
): Map<string, Set<string>> {
  const asked = new Map<string, Set<string>>()
  const read = (v: unknown): void => {
    if (typeof v === 'string') {
      const s = v.includes('#') ? sectionOf(v, pages) : undefined
      if (!s) return
      const ids = asked.get(s.slug)
      if (ids) ids.add(s.id)
      else asked.set(s.slug, new Set([s.id]))
    } else if (Array.isArray(v)) v.forEach(read)
    else if (isObj(v)) Object.values(v).forEach(read)
  }
  read(v)
  return asked
}

/** For each page, the parts of it that some page of the site links to by the page's address: that page gives them an id. `rows` is the data a link may come from. */
export const sectionsAsked = (
  doc: SiteDocument,
  rows?: unknown,
): Map<string, Set<string>> =>
  sectionsNamed(
    [
      // pages made from rows share one tree
      [...new Set(doc.pages.map(p => p.root))],
      doc.header,
      doc.footer,
      doc.components,
      doc.languages,
      rows,
    ],
    doc.pages,
  )
