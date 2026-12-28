import type { Node } from '../src/document/index.ts'
import { SITE_PARTS } from '../src/compile/siteParts.ts'
import { prepareStyles } from '../src/compile/styles.ts'

/** The styles of one tree as a page has them, with the parts only a site draws. */
export function compileStyles(
  t: Node,
  ctx: Parameters<typeof prepareStyles>[1],
) {
  const p = prepareStyles(t, { parts: SITE_PARTS, ...ctx })
  return { classOf: p.classOf, ...p.sheet() }
}
