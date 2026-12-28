import type { HtmlNode } from './html.ts'

/** What the rows script reads on a part of a row. */
const MARKS = ['data-r-when', 'data-r-prop', 'data-r-tip', 'data-r-set']

/**
 * Reads the finished element tree of a page: whether it needs the rows script. A live row that holds a mark gets an empty `data-r`, by which
 * the script knows it for a row whose data the live script keeps.
 */
export function lowerRows(site: HtmlNode): boolean {
  const visit = (e: HtmlNode | string): boolean => {
    if (typeof e === 'string') return false
    let used = MARKS.some(k => e.attrs?.[k] !== undefined)
    for (const c of e.children ?? []) used = visit(c) || used
    const row = e.tag === 'template' && e.children?.[0]
    if (used && row && typeof row !== 'string')
      row.attrs = { ...row.attrs, 'data-r': '' }
    return used
  }
  return visit(site)
}
