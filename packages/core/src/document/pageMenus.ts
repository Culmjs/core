import { langOf } from './languages.ts'
import { hasAddress } from './sections.ts'
import type { Page, SiteDocument } from './types.ts'

/** What a menu can list beside the site's own menus: the pages that have a `group`, the pages beside the open one, and the headings of the open one. */
export const PAGE_MENUS = ['groups', 'next', 'page']
/** The settings of a menu that are for a list of plain links to pages (`menu`, `footer`, `languages`). */
export const LIST_ONLY = [
  'half',
  'limit',
  'viewAll',
  'viewAllLabel',
  'icons',
  'rows',
  'numbers',
]

/** Whether a page is at or below an address, or one of a list of them; every page is below none and below `/`. */
export const isUnder = (slug: string, under: unknown): boolean =>
  under === undefined ||
  [under]
    .flat()
    .some(u => u === '/' || slug === u || slug.startsWith(`${String(u)}/`))

/** The pages with a `group` at or below `under`, in one language: the groups in the order of their first page, the pages of each in page order. */
export function groupedPages(
  doc: Pick<SiteDocument, 'pages' | 'languages'>,
  under: unknown,
  lang?: string,
): { group: string; pages: Page[] }[] {
  const many = doc.pages.some(p => p.lang !== undefined)
  const groups = new Map<string, Page[]>()
  for (const p of doc.pages) {
    if (
      p.group === undefined ||
      !hasAddress(p) ||
      !isUnder(p.slug, under) ||
      (many && lang !== undefined && langOf(doc, p) !== lang)
    )
      continue
    const of = groups.get(p.group)
    if (of) of.push(p)
    else groups.set(p.group, [p])
  }
  return [...groups].map(([group, pages]) => ({ group, pages }))
}
