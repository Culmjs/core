import type { Node } from '../document/index.ts'
import type { ListTool } from '../document/listTools.ts'
import { choices, isObj } from '../document/rules.ts'
import {
  only,
  oneOf,
  OTHER_LIST,
  otherRow,
  type Ctx,
  type Entry,
  type Obj,
  type Schema,
  type TCtx,
} from './common.ts'
import { filterType, rowOf, scalar } from './data.ts'

/** The actions that compare the data of the rows, which the rows script does (scripts/rowsHost.ts), and the target every list action shares. */

const ROWS = ['list', 'table', 'grid']
const at = (message: string) => ({ message, path: 'do' })
type Bad = string | { message: string; path: string } | null

/** What is wrong with the list, table or grid an action names, beyond that it is not one (`says`), or null. */
export function rowsBad(
  verb: ListTool,
  d: Obj,
  node: Node | undefined,
  says: string,
): Bad {
  if (!node || !ROWS.includes(node.kind) || node.repeat === undefined)
    return at(says)
  if (node.live !== undefined)
    return at(
      verb === 'filter'
        ? 'A live list is filtered by its backend: keep the choice in a site value and name it in send.'
        : verb === 'sort'
          ? 'A live list is sorted by its backend: set a site value that its send carries, and say the order with sorted on the header cell.'
          : says,
    )
  if (node.kind !== 'table') return null
  const above = (node.children?.length ?? 0) - 1
  if (above > 1 || (above === 1 && node.props?.header !== true))
    return at(
      'This table has fixed rows above the one it repeats, which would be sorted and hidden with the rest: make the first one its header, or remove them.',
    )
  if (verb === 'filter' && !('field' in d))
    return at('A table filters by a field: write "field" and "is".')
  if (verb === 'turn' && node.props?.chunk === undefined)
    return at(
      'A turn button moves a table by its rows, so the table needs a chunk: how many it shows at a time.',
    )
  return null
}

/** The fields of the row a list repeats, where they are known here. */
const rowIn = (c: Ctx, t: TCtx, node: Node): Schema | undefined =>
  isObj(node.repeat)
    ? rowOf(
        c,
        node.repeat,
        t.entries.find(e => e.w === node)?.items ?? [],
        true,
      )
    : undefined

const a = (type: string) => (type === 'boolean' ? 'true or false' : `a ${type}`)
const missing = (field: unknown, row: Schema) =>
  `The row has no field ${choices([String(field).slice(0, 40)])}; it has ${choices(Object.keys(row).filter(k => filterType(row, k)))}.`

const BOUNDED: Record<string, string> = {
  number: 'A number',
  range: 'A range',
  date: 'A date',
}
const FILTERS = [
  'search',
  'text',
  ...Object.keys(BOUNDED),
  'select',
  'radio',
  'checkbox',
  'switch',
]

export function filterBad(
  c: Ctx,
  t: TCtx,
  e: Entry,
  on: unknown,
  d: Obj,
  node: Node | undefined,
): Bad {
  const { w } = e
  const p = isObj(w.props) ? w.props : {}
  const input = on === 'change' ? p.input : undefined
  if (on === 'change' && !oneOf(input, FILTERS))
    return at(
      'Only a search, text, number, range, date, select, radio, checkbox or switch filters a list.',
    )
  if (on === 'change' && Array.isArray(p.value))
    return at(
      'A range with more than one handle does not filter a list: use one range with "bound": "min" and one with "max".',
    )
  const no = rowsBad(
    'filter',
    { ...d, field: d.field ?? '' },
    node,
    'A filter names a list, a table or a grid of this page that repeats its rows.',
  )
  if (no) return no
  if (otherRow(c, t, e, node!.id)) return at(OTHER_LIST)
  if (!only(d, ['filter', 'field', 'is', 'bound']))
    return at('A filter takes "field", "is" and "bound", and nothing else.')
  const row = rowIn(c, t, node!)
  if (!row) return null
  const words = input === 'search' || input === 'text'
  const tick = input === 'checkbox' || input === 'switch'
  const bounded = BOUNDED[input as string]
  if (d.is !== undefined && on === 'change' && !tick)
    return at(
      '"is" goes with a button or a tick box: another field is compared by what the visitor writes or picks. Remove it.',
    )
  if (d.bound !== undefined && !bounded)
    return at('"bound" goes with a number, a range or a date: remove it.')
  if (bounded && !oneOf(d.bound, ['min', 'max']))
    return at(
      `${bounded} filters up to or from its ${input === 'date' ? 'day' : 'number'}: write "bound": "max" or "min".`,
    )
  if (d.field === undefined)
    return words
      ? null
      : at(
          'A filter that is not a search names the field of the row it compares: write "field".',
        )
  const fields = words && Array.isArray(d.field) ? d.field : [d.field]
  if (fields.length < 1 || fields.length > 8)
    return at('A search reads 1 to 8 fields of the row.')
  if (Array.isArray(d.field) && !words)
    return at(
      'Only a search or a text field compares a list of fields: write one, "field": "…".',
    )
  const wrong = fields.find(
    f => typeof f !== 'string' || !filterType(row, f),
  ) as unknown
  if (wrong !== undefined) return at(missing(wrong, row))
  if (words) return null
  const field = d.field as string
  const type = filterType(row, field)!
  if (bounded) {
    const want = input === 'date' ? 'text' : 'number'
    if (row[field] !== want)
      return at(
        want === 'number'
          ? `The field "${field}" is ${a(type)}, and a bound compares numbers. Use a number field.`
          : `The field "${field}" is ${a(type)}, and a date is compared with a text such as 2026-12-31. Use a text field.`,
      )
    return null
  }
  const is = d.is ?? (tick ? true : undefined)
  if (is !== undefined && typeof is !== (type === 'text' ? 'string' : type))
    return at(
      `The field "${field}" is ${a(type)}, so \`is\` is ${a(type)} too.`,
    )
  return null
}

export function sortBad(
  c: Ctx,
  t: TCtx,
  e: Entry,
  on: unknown,
  d: Obj,
  node: Node | undefined,
): Bad {
  const { w } = e
  const p = isObj(w.props) ? w.props : {}
  if (on === 'change' && p.input !== 'select')
    return at('A button or a select sorts a list, not another field.')
  const no = rowsBad(
    'sort',
    d,
    node,
    'A sort names a list, a table or a grid of this page that repeats its rows.',
  )
  if (no) return no
  if (otherRow(c, t, e, node!.id)) return at(OTHER_LIST)
  const row = rowIn(c, t, node!)
  if (!row) return null
  const can = Object.keys(row).filter(k => scalar(row[k]))
  if (on === 'change') {
    if (!only(d, ['sort']))
      return at(
        'A select that sorts names the field in its options: remove "field" and "dir".',
      )
    for (const o of Array.isArray(p.options) ? (p.options as unknown[]) : []) {
      const v = isObj(o) ? o.value : undefined
      if (typeof v !== 'string' || !v) continue
      if (!can.includes(v.replace(/ desc$/, '')))
        return at(
          `The option "${v.slice(0, 40)}" is no field of the row. Write a field, or a field and " desc": the row has ${choices(can)}.`,
        )
    }
    return null
  }
  if (
    !only(d, ['sort', 'field', 'dir']) ||
    (d.dir !== undefined && !oneOf(d.dir, ['asc', 'desc']))
  )
    return at(
      'A sort is { "sort": "<list>", "field": "<field>" }, and "dir": "asc" or "desc" for one fixed way.',
    )
  return can.includes(d.field as string)
    ? null
    : at(
        d.field === undefined
          ? `A sort button names the field it sorts by: write "field". The row has ${choices(can)}.`
          : `The row has no field "${String(d.field).slice(0, 40)}" to sort by; it has ${choices(can)}.`,
      )
}
