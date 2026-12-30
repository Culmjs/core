import { isObj } from './rules.ts'
import type { SiteDocument } from './types.ts'

/** A field of the row in the words of a page made from each row: `/articles/{slug}`. */
const FIELD = /\{([^{}]+)\}/g

/** `v` with every `{field}` in its texts, at any depth, written by `value`. */
export const fillFields = <T>(v: T, value: (field: string) => string): T =>
  (typeof v === 'string'
    ? v.replace(FIELD, (_, f: string) => value(f))
    : Array.isArray(v)
      ? v.map(x => fillFields(x, value))
      : isObj(v)
        ? Object.fromEntries(
            Object.entries(v).map(([k, x]) => [k, fillFields(x, value)]),
          )
        : v) as T

/** The fields the texts of `v` name. */
export function fieldsNamed(v: unknown): string[] {
  const out = new Set<string>()
  fillFields(v, f => (out.add(f), ''))
  return [...out]
}

/** The most characters the structured data of one page holds. */
export const MAX_JSON_LD = 20000

/** The texts of a page that may name a field of its row. */
export const ROW_TEXTS = [
  'slug',
  'title',
  'description',
  'image',
  'jsonLd',
] as const

/** Whether `slug` is `made` with one character or more for each field. A scan, not a pattern: many fields in a row would make a pattern try every split. */
function fits(made: string, slug: string): boolean {
  const [first, ...rest] = fillFields(made, () => '\0').split('\0')
  const last = rest.pop()
  if (last === undefined) return slug === first
  if (!slug.startsWith(first!)) return false
  let at = first!.length
  for (const part of rest) {
    const next = slug.indexOf(part, at + 1)
    if (next < 0) return false
    at = next + part.length
  }
  return slug.length - last.length > at && slug.endsWith(last)
}

/** Whether an address may be one of a page made from each row, for a reader that has no rows. */
export const madeFromRow = (
  pages: SiteDocument['pages'],
  slug: string,
): boolean =>
  pages.some(p => p.on && p.each !== undefined && fits(p.slug, slug))

/** Whether a page's `image` is neither a file of the site nor an https address. */
export const imageBad = (v: unknown): boolean =>
  typeof v !== 'string' ||
  !v ||
  v.length > 2000 ||
  (/^[a-z][a-z0-9+.-]*:|^\/\//i.test(v) &&
    !(v.startsWith('https://') && URL.canParse(v)))
