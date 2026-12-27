import { hasAddress } from './sections.ts'
import type { Page, SiteDocument } from './types.ts'

/** A language code: `fa`, `en-GB`, `zh-Hant`. */
export const LANG_RE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/

type Doc = Pick<SiteDocument, 'pages' | 'languages'>

/** The language a page is written in: its own `lang`, else the first of the site's. */
export const langOf = (doc: Doc, page: Pick<Page, 'lang'>): string =>
  page.lang ?? doc.languages?.[0]?.code ?? 'en'

/** The page in each of the site's languages, itself included, in the order the site lists them; none when it is in one language. */
export function translations(
  doc: Doc,
  page: Page,
): { code: string; name: string; page: Page }[] {
  const of = (p: Page) => p.translationOf ?? p.id
  const same = doc.pages.filter(p => hasAddress(p) && of(p) === of(page))
  if (same.length < 2 || !hasAddress(page)) return []
  return (doc.languages ?? []).flatMap(l => {
    const found = same.find(p => langOf(doc, p) === l.code)
    return found ? [{ code: l.code, name: l.name ?? l.code, page: found }] : []
  })
}
