import { hasAddress } from './sections.ts'
import { isUnder } from './pageMenus.ts'
import { isObj } from './rules.ts'
import type { Node, Page, SiteDocument } from './types.ts'

/** The fields of a row of a search list, each with the letter the page's script and the index know it by. */
export const SEARCH_FIELDS = {
  title: 't',
  page: 'p',
  group: 'g',
  text: 'x',
  url: 'u',
} as const
export const SEARCH_KEYS = ['/', 'mod+k']
export const SEARCH_MAX = 10

export type Search = {
  field: string
  max?: number
  under?: string | string[]
  keys?: string[]
}

/** The `search` of a list, or undefined. */
export const searchOf = (
  w: Pick<Node, 'kind' | 'props'>,
): Search | undefined =>
  w.kind === 'list' && isObj(w.props?.search)
    ? (w.props!.search as Search)
    : undefined

/** What the row template holds in place of each field: an address too, so it may stand in a link. */
export const SEARCH_SLOTS: Record<string, string> = Object.fromEntries(
  Object.entries(SEARCH_FIELDS).map(([k, v]) => [k, `/_culm/-${v}-`]),
)

/** Whether a page is in the index of the search. */
export const isSearched = (p: Page): boolean =>
  hasAddress(p) && !p.notFound && p.search !== false

/** The pages a search list shows before anything is typed. */
export const searchPages = (doc: SiteDocument, s: Search): Page[] =>
  doc.pages
    .filter(p => isSearched(p) && isUnder(p.slug, s.under))
    .slice(0, s.max ?? SEARCH_MAX)
