import type { Node, SiteDocument } from '@culmjs/core'
import type { SourceMap } from '../folder/sourceMap.ts'
import { labelled } from './read.ts'

/**
 * The document as an agent may read it. A component of an approved package is the package's: what its author wrote (names, texts, labels,
 * every node) does not reach an agent. In its place is a reference to it, `{ use, package, name, settings }`, whose author text is the
 * name and the labels of its settings, each marked as the author's note and cut short. A person's own tools read the document whole.
 */
export function opaquePackages(
  doc: SiteDocument,
  map: SourceMap,
): SiteDocument {
  let any = false
  const components = doc.components.map(c => {
    const ref = map.packageRef(map.pieceFile(c.id) ?? '')
    if (!ref) return c
    any = true
    const settings = c.props.map(p => ({
      key: p.key,
      type: p.type,
      label: labelled(p.label, 40),
    }))
    const root: Node = {
      id: c.root.id,
      kind: 'column',
      name: ref,
      slot: {},
      props: {
        use: ref,
        package: ref.split('/')[0],
        name: labelled(c.name, 40),
        settings,
      } as unknown as Node['props'],
    }
    return {
      ...c,
      name: labelled(c.name, 40),
      props: settings as unknown as typeof c.props,
      variants: [],
      root,
    }
  })
  return any ? { ...doc, components } : doc
}
