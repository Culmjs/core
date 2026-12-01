/** What differs between a site and a runtime surface: `checkDocument` runs one of these two. */
import { MAX_DEPTH, MAX_NODES } from '../document/index.ts'
import type {
  Node,
  Problem,
  SiteDocument,
  SurfaceProfile,
} from '../document/index.ts'
import { isObj } from '../document/rules.ts'
import type { Registry } from '../registry/index.ts'
import { idOf } from './common.ts'

/** The surface rules: none yet. */
export function surfaceProblems(
  doc: SiteDocument,
  registry: Registry,
  profile: SurfaceProfile,
): Problem[] {
  void [doc, registry, profile]
  return []
}

/** `action` belongs to runtime surfaces. This may run on trees `checkTrees` has refused, so it assumes no shape and bounds its depth and the nodes it visits. */
export function siteActionProblems(doc: SiteDocument): Problem[] {
  const out: Problem[] = []
  for (const root of [
    doc.header,
    doc.footer,
    ...doc.pages.map(p => p.root),
    ...doc.components.map(c => c.root),
  ]) {
    const stack: [unknown, number][] = [[root, 1]]
    for (let seen = 0; stack.length && seen < MAX_NODES; seen++) {
      const [w, depth] = stack.pop()!
      if (!isObj(w) || depth > MAX_DEPTH) continue
      const { action, children } = w as Partial<Node>
      if (action !== undefined)
        out.push({
          code: 'POLICY_VIOLATION',
          message: 'Only a runtime surface can have an action.',
          rule: 'surface.action',
          nodeId: idOf(w),
          path: 'action',
        })
      if (Array.isArray(children) && children.length <= MAX_NODES)
        for (let i = children.length - 1; i >= 0; i--)
          stack.push([children[i], depth + 1])
    }
  }
  return out
}
