import { walk, type Node } from '../document/index.ts'
import { openedBy } from '../document/kinds.ts'
import { itemRefs } from '../document/app.ts'
import { FILE_NAME } from './elementsText.ts'
import type { HtmlNode } from './html.ts'

/**
 * What the rows of a published page carry for the rows script: `data`, the text of a row's `data-r`, by the row's node, with only the fields
 * that a sheet its button opens reads; and `sheets`, the ids of the layers that are filled so (`each`). A live row keeps its data in memory.
 * `file` gives the address of a file of the site: a picture's field may hold its name.
 */
export function rowMarks(
  shell: Node,
  file: (id: string) => string | undefined,
): { data: ReadonlyMap<Node, string>; sheets: ReadonlySet<string> } {
  const data = new Map<Node, string>()
  /** By sheet: the fields it reads, and whether each is a picture's address. */
  const sheets = new Map<string, Map<string, boolean>>()
  walk(shell, w => {
    if (w.each === undefined) return
    const fields = new Map<string, boolean>()
    const read = (x: Node) => {
      const src = x.bind?.src
      for (const r of itemRefs(x))
        fields.set(r.field, fields.get(r.field) || r === src)
      // a live list's rows bring their own fields
      if (!(x.live && x.repeat)) x.children?.forEach(read)
    }
    read(w)
    sheets.set(w.id, fields)
  })
  const rowsIn = (w: Node, up: Map<string, boolean> | undefined) => {
    const reads = w.rowOf ? new Map<string, boolean>() : up
    if (reads)
      for (const id of openedBy(w))
        sheets.get(id)?.forEach((src, k) => reads.set(k, reads.get(k) || src))
    w.children?.forEach(k => rowsIn(k, reads))
    if (!w.rowOf || !reads?.size) return
    const { row } = w.rowOf
    data.set(
      w,
      JSON.stringify(
        Object.fromEntries(
          [...reads].flatMap(([k, src]) => {
            const v = Object.hasOwn(row, k) ? row[k] : undefined
            if (v === undefined) return []
            return [
              [
                k,
                src && typeof v === 'string' && FILE_NAME.test(v) ? file(v) : v,
              ],
            ]
          }),
        ),
      ),
    )
  }
  rowsIn(shell, undefined)
  return { data, sheets: new Set(sheets.keys()) }
}

/** What the rows script reads on a part of a row. */
const MARKS = [
  'data-r-when',
  'data-r-prop',
  'data-r-tip',
  'data-r-set',
  'data-r-open',
]

/**
 * Reads the finished element tree of a page: whether it needs the rows script. A live row that holds a mark gets an empty `data-r`, by which
 * the script knows it for a row whose data the live script keeps.
 */
export function lowerRows(site: HtmlNode): boolean {
  const visit = (e: HtmlNode | string, sheet = false): boolean => {
    if (typeof e === 'string') return false
    // a sheet is a row once it is filled, and a live list in it has rows of its own
    sheet ||= e.attrs?.['data-r'] === '' && e.tag !== 'template'
    let used = MARKS.some(k => e.attrs?.[k] !== undefined)
    for (const c of e.children ?? []) used = visit(c, sheet) || used
    const row = e.tag === 'template' && e.children?.[0]
    if ((used || sheet) && row && typeof row !== 'string')
      row.attrs = { ...row.attrs, 'data-r': '' }
    return used
  }
  return visit(site)
}
