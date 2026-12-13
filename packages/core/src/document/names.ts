import type { Node } from './types.ts'
import { orderedChildren } from './tree.ts'

const HEADING = /^h[1-6]$/

/** The first heading below `w`, in reading order. */
export function firstHeading(w: Node): Node | undefined {
  for (const c of orderedChildren(w)) {
    if (c.kind === 'text' && HEADING.test(String(c.props?.level))) return c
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
