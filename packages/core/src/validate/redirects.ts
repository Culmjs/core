import type { Problem, SiteDocument } from '../document/index.ts'
import { isObj } from '../document/rules.ts'

const MAX_REDIRECTS = 1000
/** An old address: plain segments, so no host reads a character of it as a pattern, and no line or file name is broken by one. */
const FROM = /^(?:\/(?!\.\.?(?:\/|$))(?:[A-Za-z0-9._~-]|%[0-9A-Fa-f]{2})+)+$/
/** An old address with each percent escape read once, or nothing where that is no plain path: it may be written as a file. */
const read = (from: string) => {
  try {
    const path = decodeURIComponent(from)
    // an escape that hides a slash, dots, a second escape or a line
    return from.length <= 200 &&
      FROM.test(from) &&
      !/%(?:2f|25)/i.test(from) &&
      !/\/\.\.?(?:\/|$)|[\\\p{Cc}\p{Zl}\p{Zp}]/u.test(path)
      ? path
      : undefined
  } catch {
    return undefined
  }
}
/** The one way to write an old address: no escape of a character that needs none. */
const plainly = (from: string) =>
  from.replace(/%[0-9a-f]{2}/gi, e => {
    const c = String.fromCharCode(parseInt(e.slice(1), 16))
    return /[A-Za-z0-9._~-]/.test(c) ? c : e
  })
const outside = (to: string) => {
  if (!/^https:\/\/[^\s\\\p{Cc}]+$/iu.test(to)) return false
  try {
    return new URL(to).protocol === 'https:'
  } catch {
    return false
  }
}
const decoded = (path: string) => {
  try {
    return decodeURIComponent(path)
  } catch {
    return path
  }
}
/** The path of a new address that names the site itself in full, with no query or section; nothing for any other address. */
export const ownPath = (to: string, site: unknown): string | undefined => {
  if (typeof site !== 'string' || !outside(to)) return undefined
  const { origin, pathname } = new URL(to)
  // a host may end in a dot
  const host = (s: string) => s.replace(/\.(?=:|$)/, '')
  return host(origin) === host(site)
    ? decoded(pathname)
        .replace(/\/{2,}/g, '/')
        .replace(/(?<=.)\/$/, '')
    : undefined
}
/** The page an old or a new address names: `/a/index.html` is `/a`. */
const pageOf = (path: string) => path.replace(/\/index\.html$/, '') || '/'

/**
 * The site's `redirects`. `whole` is the site with a page for each row of a page made from rows: before that, whether an address is one
 * of those pages is not known, and is not said.
 */
export function redirectProblems(
  doc: Pick<SiteDocument, 'redirects' | 'url'> & { pages: unknown },
  whole = false,
): Problem[] {
  const { redirects } = doc
  if (redirects === undefined) return []
  const out: Problem[] = []
  const add = (message: string, from?: string) =>
    void out.push({
      code: 'INVALID_DOCUMENT',
      message,
      path: from === undefined ? 'redirects' : `redirects.${from}`,
    })
  if (!isObj(redirects))
    add('redirects must be an object: each old address with its new one.')
  else if (Object.keys(redirects).length > MAX_REDIRECTS)
    add(
      `A site has at most ${MAX_REDIRECTS} redirects, and this has ${Object.keys(redirects).length}.`,
    )
  if (out.length) return out
  const pages = (Array.isArray(doc.pages) ? doc.pages : []).filter(isObj)
  const slugs = new Set(
    pages.filter(p => p.on && !p.notFound).map(p => String(p.slug)),
  )
  const unsure = !whole && pages.some(p => p.each !== undefined)
  // each old address by the path it is, whichever way it is written
  const olds = new Map<string, string>()
  for (const from of Object.keys(redirects as object)) {
    const path = read(from)
    if (path !== undefined && !olds.has(path)) olds.set(path, from)
  }
  // the redirect each one leads on to, whichever way that address is written
  const next = new Map<string, string>()
  for (const [from, to] of Object.entries(redirects as object)) {
    if (typeof to !== 'string') continue
    const path = to.startsWith('/')
      ? decoded(to.split(/[?#]/)[0]!)
      : ownPath(to, doc.url)
    if (path === undefined) continue
    const on =
      olds.get(path) ??
      olds.get(pageOf(path)) ??
      olds.get(`${path === '/' ? '' : path}/index.html`)
    if (on !== undefined) next.set(from, on)
  }
  /** Whether a visitor of this old address never arrives. */
  const endless = (from: string) => {
    const seen = new Set<string>()
    for (let at: string | undefined = from; at !== undefined; at = next.get(at))
      if (seen.has(at)) return true
      else seen.add(at)
    return false
  }
  for (const [from, to] of Object.entries(redirects as object)) {
    const said = from.slice(0, 200)
    const path = read(from)
    if (path === undefined)
      add(
        `"${said}" is not an address a redirect can start from: write a path such as "/guide/setup", of letters, digits, ".", "_", "~", "-" and percent escapes, with no slash at its end.`,
        said,
      )
    else if (slugs.has(pageOf(path)))
      add(
        `"${from}" is ${path === from ? 'a page' : `the page "${pageOf(path)}"`}: a redirect cannot start there.`,
        from,
      )
    else if (plainly(from) !== from)
      add(
        `"${from}" has a percent escape that is not needed: write it as "${plainly(from)}".`,
        from,
      )
    else if (olds.get(path) !== from)
      add(`"${from}" and "${olds.get(path)}" are one address: keep one.`, from)
    else if (typeof to !== 'string' || to.length > 2000)
      add(
        `The new address of "${from}" must be text: a page, with or without a section, or an https: address.`,
        from,
      )
    else if (/^\/(?!\/)/.test(to)) {
      const [, path = '', section] = /^([^#]*)(?:#(.*))?$/s.exec(to)!
      const on = next.get(from)
      if (on !== undefined)
        add(
          `"${from}" leads to "${path}", which is a redirect too: point it at ${endless(on) ? 'a page' : `"${String((redirects as Record<string, unknown>)[on]).slice(0, 200)}"`}.`,
          from,
        )
      else if (section !== undefined && !/^[^\s"<>\\]{1,200}$/.test(section))
        add(`"${to.slice(0, 200)}" names no section after its "#".`, from)
      else if (!slugs.has(path) && !unsure)
        add(
          `"${to.slice(0, 200)}" is no page of the site. To name a file or another app, write its full address (https:).`,
          from,
        )
    } else if (!outside(to))
      add(
        `"${to.slice(0, 200)}" is neither a page of the site nor an https: address.`,
        from,
      )
    else if (endless(from))
      add(
        `"${from}" leads to "${to.slice(0, 200)}", and from there the redirects go round and never end: point it at a page.`,
        from,
      )
  }
  return out
}
