import { walk, type Node, type Run } from '../document/index.ts'
import { byData } from '../document/listTools.ts'
import { isObj } from '../document/rules.ts'
import { openedBy } from '../document/kinds.ts'
import { itemRefs } from '../document/app.ts'
import type { RowMarks } from './elementsBase.ts'
import { FILE_NAME } from './elementsText.ts'
import type { HtmlNode } from './html.ts'

/**
 * What the rows of a published page carry for the rows script: `data`, the text of a row's `data-r`, by the row's node, with only the fields
 * that a filter or a sort of its list compares, or that a sheet its button opens reads; `sheets`, the ids of the layers that are filled so (`each`), with the key of their source; `sorted`, the lists something sorts; and `counted`, those a filter works on and a text counts. A live row keeps its data in memory.
 * `file` gives the address of a file of the site: a picture's field may hold its name.
 */
export function rowMarks(
  shell: Node,
  file: (id: string) => string | undefined,
  sources: readonly { name: string; key?: string }[],
): RowMarks {
  const data = new Map<Node, string>()
  /** By sheet: the fields it reads, and whether each is a picture's address. */
  const sheets = new Map<string, Map<string, boolean>>()
  const keys = new Map<string, string | undefined>()
  walk(shell, w => {
    if (w.each === undefined) return
    keys.set(w.id, sources.find(s => s.name === w.each)?.key)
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
  /** By list: the fields a filter or a sort compares. */
  const compared = new Map<string, Set<string>>()
  const sorted = new Set<string>()
  const filtered = new Set<string>()
  const counts = new Set<string>()
  walk(shell, w => {
    for (const r of Array.isArray(w.props?.runs) ? (w.props.runs as Run[]) : [])
      if (isObj(r) && r.bind?.from === 'list') counts.add(r.bind.list)
    for (const t of Array.isArray(w.on) ? w.on : []) {
      if (!isObj(t?.do) || !byData(t.on, t.do)) continue
      const d = t.do as { filter?: string; sort?: string; field?: unknown }
      const id = d.filter ?? d.sort!
      const fields = compared.get(id) ?? new Set<string>()
      compared.set(id, fields)
      if (d.sort !== undefined) sorted.add(id)
      else filtered.add(id)
      // a select that sorts names the fields in its options
      const options =
        d.sort !== undefined && t.on === 'change'
          ? (w.props?.options as { value?: string }[] | undefined)
          : undefined
      for (const f of options?.map(o => o.value?.replace(/ desc$/, '')) ??
        [d.field].flat())
        if (typeof f === 'string' && f) fields.add(f)
    }
  })
  const rowsIn = (
    w: Node,
    up: Map<string, boolean> | undefined,
    list?: Node,
  ) => {
    const reads = w.rowOf
      ? new Map([...(compared.get(list!.id) ?? [])].map(k => [k, false]))
      : up
    if (reads)
      for (const id of openedBy(w))
        sheets.get(id)?.forEach((src, k) => reads.set(k, reads.get(k) || src))
    w.children?.forEach(k => rowsIn(k, reads, w))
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
        // no mail address in the clear: a link's is kept in two halves (compile/links.ts), and JSON has this spelling for the sign between them
      ).replaceAll('@', '\\u0040'),
    )
  }
  rowsIn(shell, undefined)
  return {
    data,
    sheets: keys,
    sorted,
    counted: new Set([...filtered].filter(id => counts.has(id))),
  }
}

/** Writes the counts of the page's lists into the runs that show them: as the page is drawn, with no script. */
export function writeCounts(shell: Node): void {
  const lists = new Map<string, Node>()
  walk(shell, w => void (w.repeated && lists.set(w.id, w)))
  walk(shell, w => {
    for (const r of Array.isArray(w.props?.runs) ? (w.props.runs as Run[]) : [])
      if (isObj(r) && r.bind?.from === 'list') {
        const list = lists.get(r.bind.list)
        const total = list?.repeated?.count ?? 0
        const few = list?.props?.showFirst === true && list.props.chunk
        r.text = String(
          r.bind.field === 'shown' && typeof few === 'number'
            ? Math.min(few, total)
            : total,
        )
      }
  })
}

/** What the rows script reads on a part of a row, or on what works on the rows of a list. */
const MARKS = [
  'data-r-when',
  'data-r-prop',
  'data-r-tip',
  'data-r-set',
  'data-r-open',
  'data-r-do',
  'data-r-n',
  'data-r-sort',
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
    let used =
      MARKS.some(k => e.attrs?.[k] !== undefined) ||
      // the live script does not hear a middle click, which opens a link in a new tab
      (e.tag === 'a' && e.attrs?.['data-r-to'] !== undefined)
    for (const c of e.children ?? []) used = visit(c, sheet) || used
    const row = e.tag === 'template' && e.children?.[0]
    if ((used || sheet) && row && typeof row !== 'string')
      row.attrs = { ...row.attrs, 'data-r': '' }
    return used
  }
  const used = visit(site)
  if (!used) bare(site)
  return used
}

/** A page with no rows script carries no mark for it. */
const bare = (e: HtmlNode | string): void => {
  if (typeof e === 'string') return
  if (e.attrs?.['data-r-to'] !== undefined) delete e.attrs['data-r-to']
  e.children?.forEach(bare)
}
