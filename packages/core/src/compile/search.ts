import { langOf } from '../document/languages.ts'
import {
  isSearched,
  SEARCH_FIELDS,
  searchPages,
  SEARCH_MAX,
  type Search,
} from '../document/search.ts'
import type { Page, SiteDocument } from '../document/index.ts'
import type { Row } from '../registry/index.ts'
import { domId, labelOf, type ElementCtx } from './elementsBase.ts'
import type { HtmlNode } from './html.ts'
import { href, type Links } from './links.ts'
import { sectionsOf } from './markdown.ts'

/** One section of a page: its heading, the page's title and group, its address and all its words. */
export type SearchEntry = {
  t: string
  p: string
  g: string
  u: string
  x: string
}

export const searchPath = (lang: string): string => `_culm/search.${lang}.json`

/** The rows a search list shows before anything is typed, and with scripts off: the first pages it keeps to, in the language of the open one. */
export const searchRows =
  (doc: SiteDocument, links: Links, lang: string) =>
  (s: Search): Row[] => {
    // a host may give the language of a site whose pages name none
    const many = doc.pages.some(p => p.lang !== undefined)
    const pages = doc.pages.filter(p => !many || langOf(doc, p) === lang)
    return searchPages({ ...doc, pages }, s).map(p => ({
      title: p.title,
      page: p.title,
      group: p.group ?? '',
      text: p.description ?? '',
      url: href({ page: p.slug }, doc, links) ?? '',
    }))
  }

/** What the row template holds in place of each field: an address too, so it may stand in a link. */
export const SEARCH_SLOTS: Record<string, string> = Object.fromEntries(
  Object.entries(SEARCH_FIELDS).map(([k, v]) => [k, `/_culm/-${v}-`]),
)

/** Whether the element is a list that searches. Its row is copied for each hit, so a link or picture in it keeps an address only from `url`: a title is no address. */
export function isSearchList(e: HtmlNode): boolean {
  if (e.attrs?.['data-q'] === undefined) return false
  const walk = (x: HtmlNode | string) => {
    if (typeof x === 'string') return
    for (const k of ['href', 'src'])
      if (/^\/_culm\/-[tpgx]-/.test(String(x.attrs?.[k]))) delete x.attrs![k]
    x.children?.forEach(walk)
  }
  walk(e)
  return true
}

/** What the page's script reads from the list. */
export function searchAttr(s: Search, ctx: ElementCtx): string {
  return JSON.stringify({
    f: domId(s.field),
    m: s.max ?? SEARCH_MAX,
    ...(s.under !== undefined && {
      // the script takes the same end off the address of a hit
      u: [s.under]
        .flat()
        .map(u => ctx.links.page(u).replace(/(\/index)?\.html?$|\/+$/, '')),
    }),
    ...(s.keys && { k: s.keys }),
    s: `/${searchPath(ctx.lang ?? 'en')}`,
    c: labelOf(ctx, 'searchCount'),
    n: labelOf(ctx, 'searchNone'),
    e: labelOf(ctx, 'searchFailed'),
  })
}

/** What the index holds of one drawn page; nothing for one that is left out. */
export function searchEntries(
  page: Page,
  url: string,
  tree: HtmlNode,
): SearchEntry[] {
  if (!isSearched(page)) return []
  return sectionsOf(tree, page.title).map(s => ({
    t: s.title,
    p: page.title,
    g: page.group ?? '',
    u: s.id === undefined ? url : `${url}#${s.id}`,
    x: s.text,
  }))
}
