import { asDrawn } from '../document/languages.ts'
import type { Node, SiteDocument } from '../document/index.ts'
import { resolveHas } from '../document/has.ts'
import type { Registry } from '../registry/index.ts'
import { unrollEnv, unrollInstances } from '../validate/unroll.ts'

/** The node the page's roots are siblings in, as the compile and the checks read them. */
export const shellOf = (children: Node[]): Node => ({
  id: 's-shell',
  kind: 'box',
  name: 'Shell',
  slot: {},
  children,
})

/** The page's root (when the page exists), the header and the footer, each with its component instances unrolled: the trees the page is drawn from. */
export function unrolledTrees(
  doc: SiteDocument,
  pageId: string,
  registry?: Registry,
): Node[] {
  const env = unrollEnv(doc, registry?.kinds() ?? new Map(), registry?.styles())
  const page = doc.pages.find(p => p.id === pageId)
  const { header, footer } = asDrawn(doc, page)
  const roots = [page?.root, header, footer]
    .filter((r): r is Node => !!r)
    .map(r => unrollInstances(r, doc.components, env))
  // as the compile does: the roots are siblings of one tree, and a `has` entry is merged into the base layer
  return resolveHas(shellOf(roots)).children!
}
