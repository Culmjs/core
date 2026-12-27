import type { Page, Problem, SiteDocument } from '../document/index.ts'
import {
  fillFields,
  imageBad,
  MAX_JSON_LD,
  ROW_TEXTS,
} from '../document/each.ts'
import { SLUG_RE, isObj } from '../document/rules.ts'
import type { Row } from '../registry/index.ts'
import { readRef, textOf, type Data } from './query.ts'

/** The most pages one page may be made into. */
export const MAX_ROW_PAGES = 1000

/** A page as it is built: one made from a row holds that row, which its blocks read. */
export type BuiltPage = Page & { row?: Row }

/** The page `id` names: itself, or the first of those made from it. */
export const builtPage = (
  pages: readonly BuiltPage[],
  id: string,
): BuiltPage | undefined =>
  pages.find(p => p.id === id) ?? pages.find(p => p.id.startsWith(`${id}~`))

/** The id of the page in the document that a built page comes from. */
export const pageSource = (id: string): string => id.split('~')[0]!

/**
 * The site as it is built: each page with `each` gives way to one page for each row of that source, with the row's fields in its slug, title,
 * description, image and structured data, and the id `<page>~<n>`. None is listed in a menu. A page whose source has no rows stays, off.
 * `doc` has passed `validateSite`; the values of the rows have not, so each is held to the rule of the text it fills.
 */
export function rowPages(
  doc: SiteDocument,
  rows: Data['rows'] = {},
): { doc: SiteDocument; problems: Problem[] } {
  if (!doc.pages.some(p => p.each !== undefined)) return { doc, problems: [] }
  const problems: Problem[] = []
  const taken = new Map<string, string>()
  for (const p of doc.pages)
    if (p.each === undefined) taken.set(p.slug, `the page "${p.id}"`)
  const pages = doc.pages.flatMap((page): BuiltPage[] => {
    if (page.each === undefined) return [page]
    // switched off, its rows are not read: they may be what is being put right
    if (!page.on) return [page]
    const { each, ...rest } = page
    const given: unknown = Object.hasOwn(rows, each) ? rows[each] : []
    const list = (Array.isArray(given) ? given : []).filter(isObj)
    if (!list.length) return [{ ...page, on: false }]
    const bad = (message: string, key: string, code: Problem['code']) =>
      void problems.push({ code, message, path: `pages.${page.id}.${key}` })
    if (list.length > MAX_ROW_PAGES) {
      bad(
        `"${each}" has ${list.length} rows, and a page is made from at most ${MAX_ROW_PAGES}.`,
        'each',
        'RESOURCE_LIMIT_EXCEEDED',
      )
      return []
    }
    return list.map((row, n) => {
      const made: BuiltPage = {
        ...rest,
        id: `${page.id}~${n}`,
        inMenu: false,
        inFooter: false,
        row,
      }
      const texts = made as Record<string, unknown>
      for (const k of ROW_TEXTS) {
        if (texts[k] === undefined) continue
        texts[k] = fillFields(texts[k], field =>
          textOf(
            readRef({ from: 'item', field }, { items: [row], values: {} }),
          ),
        )
        // a row with no words for these leaves them out
        if ((k === 'description' || k === 'image') && !String(texts[k]).trim())
          delete texts[k]
      }
      const say = (key: string, message: string) =>
        bad(
          `Row ${n + 1} of "${each}" gives ${message}`,
          key,
          'INVALID_DOCUMENT',
        )
      const { slug, title, description, image } = made
      const holder = taken.get(slug)
      if (slug.length > 200 || !SLUG_RE.test(slug))
        say(
          'slug',
          `the address "${slug.slice(0, 80)}": an address holds lower-case letters, digits and dashes. Give the rows a field for it, such as "slug".`,
        )
      else if (holder)
        say('slug', `the address "${slug}", which ${holder} has already.`)
      else taken.set(slug, `row ${n + 1} of "${each}"`)
      if (!title.trim() || title.length > 200)
        say('title', 'a title that is empty or over 200 characters.')
      if (description !== undefined && description.length > 300)
        say('description', 'a description of over 300 characters.')
      if (image !== undefined && imageBad(image))
        say(
          'image',
          'an image that is neither a file of the site nor an https address.',
        )
      if (JSON.stringify(made.jsonLd ?? '').length > MAX_JSON_LD)
        say(
          'jsonLd',
          `structured data of over ${MAX_JSON_LD.toLocaleString('en')} characters.`,
        )
      return made
    })
  })
  return { doc: { ...doc, pages }, problems }
}
