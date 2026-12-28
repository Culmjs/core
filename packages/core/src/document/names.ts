import type { Node, Run } from './types.ts'
import { isObj } from './rules.ts'
import { orderedChildren } from './tree.ts'
import { shownOn } from './visibility.ts'

/** A script whose letters join: the first cannot stand apart from its word, nor can each move by itself. */
export const JOINED = /[\u0600-\u08ff\u1800-\u18af]/
/** Whether the first letter of `text` is of such a script. */
export const joinsFirst = (text: string): boolean =>
  JOINED.test(/\p{L}/u.exec(text)?.[0] ?? '')

const HEADING = /^h[1-6]$/
const LAYOUTS = ['desktop', 'tablet', 'phone'] as const

/** Whether `w` is hidden on every layout via `hide` (never drawn on a live page). */
export const hiddenEverywhere = (w: Node): boolean =>
  LAYOUTS.every(l => !shownOn(w, l))

/** Whether `w` is an untouched sample text with no run binding (dropped on a live page by `dropSamples`). */
export const droppedSampleText = (w: Node): boolean =>
  w.kind === 'text' &&
  w.props?.sample === true &&
  !(
    Array.isArray(w.props.runs) &&
    (w.props.runs as Run[]).some(r => isObj(r) && (r.bind || r.bindHref))
  )

/** The first heading below `w`, in reading order, that a live page draws (skipping all-layout-hidden subtrees and untouched sample headings). */
export function firstHeading(w: Node): Node | undefined {
  for (const c of orderedChildren(w)) {
    if (hiddenEverywhere(c)) continue
    if (
      c.kind === 'text' &&
      HEADING.test(String(c.props?.level)) &&
      !droppedSampleText(c)
    )
      return c
    const deeper = firstHeading(c)
    if (deeper) return deeper
  }
  return undefined
}

/** The id of the text that names a dialog: the one `labelledBy` says when `has` finds it on the page, else its first heading. */
export function dialogName(
  w: Node,
  has: (id: string) => boolean,
): string | undefined {
  const by = w.props?.labelledBy
  return typeof by === 'string' && has(by) ? by : firstHeading(w)?.id
}
