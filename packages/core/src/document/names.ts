import type { Node } from './types.ts'
import { orderedChildren } from './tree.ts'

const HEADING = /^h[1-6]$/

/** The id of the first heading below `w`, in reading order. */
export function firstHeading(w: Node): string | undefined {
  for (const c of orderedChildren(w)) {
    if (c.kind === 'text' && HEADING.test(String(c.props?.level))) return c.id
    const deeper = firstHeading(c)
    if (deeper) return deeper
  }
  return undefined
}

/** The id of the text that names a dialog: the one `labelledBy` says, else its first heading. */
export function dialogName(w: Node): string | undefined {
  const by = w.props?.labelledBy
  return typeof by === 'string' ? by : firstHeading(w)
}
