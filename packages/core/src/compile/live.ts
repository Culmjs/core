import type { SiteDocument } from '../document/index.ts'
import { isObj } from '../document/rules.ts'
import { BUDGETS } from './budgets.ts'
import type { HtmlNode } from './html.ts'

/**
 * What the live script reads from `<script type="application/json" id="culm-live">`:
 * - `b`: backend name to its address, no trailing slash;
 * - `s`: each live source the page loads, `[backend, path, method, cookies]`;
 * - `v`: each site value, `[type, initial, keep, secretBackend?]`; a secret's `initial` is always `''`, the page never holds it;
 * - `pages`: the address of each page a `goTo` reply names, by page id;
 * - `g`: the grant table, the live sources each framed island of the page may read (only when the page has a frame with a grant).
 */
export type LiveConfig = {
  b: Record<string, string>
  s: Record<string, [string, string, string, 0 | 1]>
  v: Record<string, [string, unknown, string, string?]>
  pages: Record<string, string>
  g?: Record<string, string[]>
}

/**
 * The elements a page carries. A `<template>` counts as one: its contents are not in the document until the script copies a row.
 * An icon glyph counts its drawing tags, and `rows` counts a template's contents as well (the size of one row).
 */
export const countElements = (e: HtmlNode | string, rows = false): number =>
  typeof e === 'string'
    ? 0
    : 1 +
      (e.raw?.kind === 'icon'
        ? (e.raw.content.match(/<[a-z]/g)?.length ?? 0)
        : 0) +
      (e.tag === 'template' && !rows
        ? 0
        : (e.children ?? []).reduce<number>(
            (n, c) => n + countElements(c, rows),
            0,
          ))

/** The site values an address may give, as the share part of the page script reads them; nothing when there are none. */
export function addressValues(doc: SiteDocument): string | undefined {
  const list = (doc.values ?? []).flatMap(v =>
    v.query === undefined
      ? []
      : [
          [
            v.name,
            v.query,
            v.type[0],
            v.keep === 'visits' ? 'local' : 'session',
            ...(v.pattern === undefined ? [] : [v.pattern]),
          ],
        ],
  )
  return list.length ? JSON.stringify(list) : undefined
}

/** The attributes that make a page need the live script. */
const LIVE_ATTRS = ['data-l', 'data-l-on', 'data-v-text', 'data-r-set']
/** The live source an element asks. */
export const sourceOf = (e: HtmlNode): string | undefined => {
  const l = e.attrs?.['data-l']
  const source = typeof l === 'string' ? parse(l).source : undefined
  return typeof source === 'string' ? source : undefined
}
/** Whether an element makes its page need the live script. */
export const isLive = (e: HtmlNode): boolean =>
  LIVE_ATTRS.some(k => e.attrs?.[k] !== undefined)

/** What Task 7 adds: islands with their own sources. */
export type LiveExtra = {
  /** The page needs the script for another reason (a style reads a site value; later, an island that fetches). */
  used?: boolean
  /** Names of live sources that something other than a live node loads. */
  sources?: Iterable<string>
  /** The sources a framed island of the page may read, by island; each also counts as a source the page loads. */
  grants?: ReadonlyMap<string, readonly string[]>
  /** The address of a page, by slug; nothing for a page that is off or whose address is not safe. */
  pageHref?: (slug: string) => string | undefined
}

/** A live list's row template: a child of the list, or of the `<tbody>` a table keeps its rows in. */
function templateIn(e: HtmlNode): HtmlNode | undefined {
  for (const c of e.children ?? []) {
    if (typeof c === 'string') continue
    if (c.tag === 'template') return c
    if (c.tag === 'tbody') {
      const t = templateIn(c)
      if (t) return t
    }
  }
}

/**
 * Reads the finished element tree of a page: whether it needs the live script, the config that script reads, and the room
 * left for rows. It also sets the row ceiling `data-l-max` on each live list (the smaller of the list's own `repeat.max`
 * and its share of the elements the page has left), and lists the ones that get fewer rows than they ask for.
 *
 * `staticElements` is every element of the document as sent, a `<template>` counted as one: the page's own, and the scripts the page adds.
 * The rows the script writes may fill what is left of `BUDGETS.elements`; lists share it equally, and what one does not ask for goes to
 * the others.
 */
export function lowerLive(
  site: HtmlNode,
  doc: SiteDocument,
  staticElements: number,
  extra: LiveExtra = {},
): {
  used: boolean
  config: LiveConfig
  rowBudget: number
  short: { source: string; asked: number; shown: number }[]
} {
  let used = extra.used === true
  const sources = new Set(extra.sources)
  const goTos = new Set<string>()
  const lists: { el: HtmlNode; row: number; own: number; source: string }[] = []
  const visit = (e: HtmlNode | string) => {
    if (typeof e === 'string') return
    const a = e.attrs ?? {}
    if (isLive(e)) used = true
    const source = sourceOf(e)
    if (source) sources.add(source)
    if (typeof a['data-l'] === 'string') {
      const live = parse(a['data-l'])
      for (const key of ['then', 'else'])
        for (const r of Array.isArray(live[key]) ? live[key] : [])
          if (isObj(r) && typeof r.goTo === 'string') goTos.add(r.goTo)
      const row = templateIn(e)
      if (row)
        lists.push({
          el: e,
          own: Number(a['data-l-max'] ?? Infinity),
          source: String(live.source),
          row: Math.max(
            (row.children ?? []).reduce<number>(
              (n, c) => n + countElements(c, true),
              0,
            ),
            1,
          ),
        })
    }
    for (const c of e.children ?? []) visit(c)
  }
  visit(site)

  const rowBudget = Math.max(0, BUDGETS.elements - staticElements)
  const short: { source: string; asked: number; shown: number }[] = []
  // the smallest wish first: what it leaves of its share is the others'
  let left = rowBudget
  const wishes = [...lists].sort((a, b) =>
    a.own === b.own ? a.row - b.row : a.own * a.row - b.own * b.row,
  )
  for (const [i, { el, row, own, source }] of wishes.entries()) {
    const share = Math.floor(left / (wishes.length - i))
    const shown = Math.min(own, Math.floor(share / row))
    left -= shown * row
    el.attrs = { ...el.attrs, 'data-l-max': shown }
    if (own !== Infinity && shown < own)
      short.push({ source, asked: own, shown })
  }

  const config: LiveConfig = { b: {}, s: {}, v: {}, pages: {} }
  const backends = new Map((doc.backends ?? []).map(b => [b.name, b.url]))
  const backend = (name: string) => {
    const url = backends.get(name)
    if (url !== undefined) config.b[name] = url.replace(/\/+$/, '')
  }
  for (const s of doc.liveSources ?? [])
    if (sources.has(s.name)) {
      config.s[s.name] = [
        s.backend,
        s.path,
        s.method ?? 'GET',
        s.cookies ? 1 : 0,
      ]
      backend(s.backend)
    }
  for (const v of doc.values ?? []) {
    config.v[v.name] = v.secret
      ? [v.type, '', v.keep, v.secret.backend]
      : [v.type, v.initial, v.keep]
    if (v.secret) backend(v.secret.backend)
  }
  for (const p of doc.pages) {
    const to = goTos.has(p.id)
      ? (extra.pageHref ?? (s => s))(p.slug)
      : undefined
    if (to !== undefined) config.pages[p.id] = to
  }
  if (extra.grants?.size)
    config.g = Object.fromEntries(
      [...extra.grants].map(([island, list]) => [island, [...list]]),
    )
  return { used, config, rowBudget, short }
}

function parse(json: string): Record<string, unknown> {
  try {
    const v: unknown = JSON.parse(json)
    return isObj(v) ? v : {}
  } catch {
    return {}
  }
}
