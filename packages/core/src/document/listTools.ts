/** The list tools' actions (scripts/toolsHost.ts). A page loads that script only when a trigger uses one of them. */
export const LIST_TOOLS = [
  'copy',
  'progress',
  'filter',
  'more',
  'turn',
  'scheme',
  'sort',
] as const
export type ListTool = (typeof LIST_TOOLS)[number]

export const isListTool = (v: unknown): v is ListTool =>
  (LIST_TOOLS as readonly unknown[]).includes(v)

/** What `scheme` takes. */
export const SCHEMES = ['light', 'dark', 'auto', 'toggle']

/** The one event each takes: scrolling sizes a progress bar; the rest are clicks. */
export const toolEvent = (verb: ListTool) =>
  verb === 'progress' ? 'scroll' : 'click'

/** The word an action takes in place of a node: `copy` the page's own address, `progress` the whole page. */
export const TOOL_WORD: Partial<Record<ListTool, string>> = {
  copy: 'address',
  progress: 'page',
}

/** The actions that name a node by id, unless they hold their own word (`TOOL_WORD`). */
export const TOOL_TARGETS = [
  'copy',
  'progress',
  'filter',
  'more',
  'turn',
  'sort',
] as const

/** The two that compare the data of the rows, which the rows script does (scripts/rowsHost.ts): every sort, and a filter by a field or on one. */
export const byData = (on: unknown, d: object): boolean =>
  'sort' in d || ('filter' in d && ('field' in d || on === 'change'))

/** Whether `v` is the action's own word rather than a node's id. */
export const toolWord = (verb: string, v: unknown) =>
  TOOL_WORD[verb as ListTool] === v

const TAG_WORD = /^[a-z0-9-]{1,32}$/
/** Every word of a tag value, lower-cased: a text split on spaces and commas, a finite number, or each text or finite number of a list as it is. */
const tagParts = (v: unknown): string[] =>
  (Array.isArray(v)
    ? v
    : typeof v === 'string'
      ? v.split(/[\s,]+/)
      : typeof v === 'number'
        ? [v]
        : []
  )
    .filter(
      x =>
        typeof x === 'string' || (typeof x === 'number' && Number.isFinite(x)),
    )
    .map(x => String(x).toLowerCase().trim())
    .filter(Boolean)
/** A tag as the words `filter` matches by: a text or a list of texts, lower-cased, anything that is not a plain word dropped, at most 12. */
export const tagWords = (v: unknown): string =>
  tagParts(v)
    .filter(x => TAG_WORD.test(x))
    .slice(0, 12)
    .join(' ')
/** The words `tagWords` leaves out: not a plain word, or past the twelfth. */
export const tagLost = (v: unknown): string[] => {
  const all = tagParts(v)
  const ok = all.filter(x => TAG_WORD.test(x))
  return [...all.filter(x => !TAG_WORD.test(x)), ...ok.slice(12)]
}
