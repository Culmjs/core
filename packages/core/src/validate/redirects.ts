import type { Problem, SiteDocument } from '../document/index.ts'
import { isObj } from '../document/rules.ts'

const MAX_REDIRECTS = 1000
/** An old address: plain segments, so no host reads a character of it as a pattern, and no line or file name is broken by one. */
const FROM = /^(?:\/(?!\.\.?(?:\/|$))(?:[A-Za-z0-9._~-]|%[0-9A-Fa-f]{2})+)+$/
const oldOk = (from: string) => {
  if (from.length > 200 || !FROM.test(from)) return false
  try {
    // it may also be written as a file: no percent escape hides a slash or a character no file name has
    return !/%(?:2f|5c|[01][0-9a-f]|7f)/i.test(from) && !!decodeURI(from)
  } catch {
    return false
  }
}
const outside = (to: string) => {
  if (/[\s\\]/.test(to)) return false
  try {
    return new URL(to).protocol === 'https:'
  } catch {
    return false
  }
}
/** The page an old or a new address names: `/a/index.html` is `/a`. */
const pageOf = (path: string) => path.replace(/\/index\.html$/, '') || '/'

/**
 * The site's `redirects`. `whole` is the site with a page for each row of a page made from rows: before that, whether an address is one
 * of those pages is not known, and is not said.
 */
export function redirectProblems(
  doc: Pick<SiteDocument, 'redirects'> & { pages: unknown },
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
  for (const [from, to] of Object.entries(redirects as object)) {
    const said = from.slice(0, 200)
    if (!oldOk(from))
      add(
        `"${said}" is not an address a redirect can start from: write a path such as "/guide/setup", of letters, digits, ".", "_", "~", "-" and percent escapes, with no slash at its end.`,
        said,
      )
    else if (slugs.has(pageOf(from)))
      add(`"${from}" is a page: a redirect cannot start there.`, from)
    else if (typeof to !== 'string' || to.length > 2000)
      add(
        `The new address of "${from}" must be text: a page, with or without a section, or an https: address.`,
        from,
      )
    else if (to.startsWith('/') && !to.startsWith('//')) {
      const [, path = '', section] = /^([^#]*)(?:#(.*))?$/s.exec(to)!
      if (Object.hasOwn(redirects as object, path))
        add(
          `"${from}" leads to "${path}", which is a redirect too: point it at ${path === from ? 'a page' : `"${String((redirects as Record<string, unknown>)[path]).slice(0, 200)}"`}.`,
          from,
        )
      else if (section !== undefined && !/^[^\s"<>\\]{1,200}$/.test(section))
        add(`"${to.slice(0, 200)}" names no section after its "#".`, from)
      else if (!slugs.has(path) && !unsure)
        add(`"${to.slice(0, 200)}" is no page of the site.`, from)
    } else if (!outside(to))
      add(
        `"${to.slice(0, 200)}" is neither a page of the site nor an https: address.`,
        from,
      )
  }
  return out
}
