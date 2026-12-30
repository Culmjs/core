import { fieldsNamed, fillFields } from '../document/each.ts'
import type { Problem, SiteDocument } from '../document/index.ts'
import { urlOk } from '../document/rules.ts'
import { hasAddress, pathOf } from '../document/sections.ts'
import { readRef, textOf } from '../data/query.ts'
import type { Data } from '../data/index.ts'
import type { Links } from './links.ts'
import { xml } from './pageHead.ts'

/** The site's feed: one item for each row of `source`, whose texts name fields of the row (`"/articles/{slug}"`). */
export type Feed = {
  source: string
  title: string
  link: string
  description?: string
  /** A day (`2026-12-26`) or a moment (`2026-12-26T09:00:00Z`); the newest comes first. */
  date?: string
}
export const FEED_PATH = 'feed.xml'
/** The most items a feed holds: a reader asks for the newest. */
export const MAX_FEED = 50

const el = (tag: string, text: string) => `<${tag}>${xml(text)}</${tag}>`

/** The moment `text` names, as a day or as a time with its zone, or NaN: `Date.parse` also reads other forms, some by the computer's own zone. */
function moment(text: string): number {
  const m =
    /^(\d{4}-\d\d-\d\d)(T\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d))?$/.exec(
      text,
    )
  const day = m ? Date.parse(m[1]!) : NaN
  // 31 February is read as a day of March
  return m &&
    !Number.isNaN(day) &&
    new Date(day).toISOString().startsWith(m[1]!)
    ? Date.parse(text)
    : NaN
}

/** `feed.xml`, as RSS 2.0, or why it cannot be written. `doc` holds the pages as they are built. */
export function feedXml(
  doc: SiteDocument,
  feed: Feed,
  rows: Data['rows'] = {},
  /** The fields a row of the source may have. */
  fields: object = {},
  /** The address each page is written at. */
  page: Links['page'] = slug => slug,
): { content?: string; problems: Problem[]; notices: Problem[] } {
  const problems: Problem[] = []
  const notices: Problem[] = []
  const say = (list: Problem[], message: string, key: string) =>
    void list.push({
      code: 'INVALID_DOCUMENT',
      message,
      path: `features.feed${key}`,
    })
  const { url } = doc
  if (url === undefined)
    say(
      problems,
      'A feed is read outside the site, so it needs full addresses: set url in site.json to where the site is published, such as "https://example.org".',
      '',
    )
  if (!Object.hasOwn(rows, feed.source))
    say(
      problems,
      `The feed reads the rows of "${feed.source}", and the site has no data of that name.`,
      '.source',
    )
  if (problems.length) return { problems, notices }
  for (const key of ['title', 'link', 'description', 'date'] as const)
    for (const f of fieldsNamed(feed[key]))
      if (!Object.hasOwn(fields, f))
        say(
          problems,
          `The feed names the field "${f.slice(0, 40)}", and "${feed.source}" has ${Object.keys(fields).join(', ') || 'none'}.`,
          `.${key}`,
        )
  if (problems.length) return { problems, notices }
  const open = new Set(doc.pages.filter(hasAddress).map(p => p.slug))
  const items = rows[feed.source]!.map((row, n) => {
    const { title, link, description, date } = fillFields(
      { ...feed, source: '' },
      field =>
        textOf(readRef({ from: 'item', field }, { items: [row], values: {} })),
    )
    const wrong = (message: string, key: string) =>
      say(problems, `Row ${n + 1} of "${feed.source}" ${message}`, key)
    const at = date ? moment(date) : undefined
    if (!title.trim()) wrong('gives the feed an empty title.', '.title')
    if (
      !/^(\/(?!\/)|https:\/\/)/.test(link) ||
      !urlOk(link) ||
      !URL.canParse(link, url)
    )
      wrong(
        `gives the feed the link "${link.slice(0, 80)}", which is neither an address of the site, such as "/articles/oak", nor an https address.`,
        '.link',
      )
    else if (link[0] === '/' && !open.has(pathOf(link)))
      say(
        notices,
        `Row ${n + 1} of "${feed.source}" links the feed to "${link}", and the site has no such page.`,
        '.link',
      )
    if (at !== undefined && Number.isNaN(at))
      wrong(
        `gives the feed the date "${date!.slice(0, 40)}": write a real day as 2026-12-26, or a time with its zone as 2026-12-26T09:00:00Z.`,
        '.date',
      )
    return { title, link, description, at }
  })
  if (problems.length) return { problems, notices }
  const full = (to: string) => {
    const path = pathOf(to)
    return new URL(
      open.has(path)
        ? page(path) + to.slice(to.split(/[?#]/, 1)[0]!.length)
        : to,
      url,
    ).href
  }
  const home = doc.pages.find(p => p.slug === '/')?.description
  const written = items
    // a row with no date comes after those that have one, in the order of the data
    .sort((a, b) => (b.at ?? -Infinity) - (a.at ?? -Infinity) || 0)
    .slice(0, MAX_FEED)
    .map(
      i =>
        `<item>${el('title', i.title)}${el('link', full(i.link))}${el('guid', full(i.link))}${i.description ? el('description', i.description) : ''}${i.at === undefined ? '' : el('pubDate', new Date(i.at).toUTCString())}</item>\n`,
    )
  return {
    content: `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel>\n${el('title', doc.name)}${el('link', full('/'))}${el('description', home || doc.name)}<atom:link href="${xml(full(`/${FEED_PATH}`))}" rel="self" type="application/rss+xml"/>\n${written.join('')}</channel></rss>\n`,
    problems,
    notices,
  }
}
