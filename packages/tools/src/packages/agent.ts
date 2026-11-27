import { walk } from '@culmjs/core'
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

/** The names of every node inside the components of approved packages: what an author called the parts, which a measurement quotes. */
export function packageNames(doc: SiteDocument, map: SourceMap): Set<string> {
  const names = new Set<string>()
  for (const c of doc.components)
    if (map.packageRef(map.pieceFile(c.id) ?? ''))
      walk(c.root, n => {
        if (typeof n.name === 'string' && n.name !== '') names.add(n.name)
      })
  return names
}

/**
 * The value with each of `names` that is quoted in a text of it (`"name"`, as a measurement writes a node) replaced by the same
 * name as the author's note, cut short: so a finding about a package node still says which kind of node, and never the author's words.
 */
export function scrubNames(value: unknown, names: Iterable<string>): unknown {
  const list = [...names].sort((a, b) => b.length - a.length)
  if (!list.length) return value
  const one = (s: string) => {
    let out = s
    for (const n of list)
      if (out.includes(`"${n}"`))
        out = out.split(`"${n}"`).join(`"${labelled(n, 40)}"`)
    return out
  }
  const go = (v: unknown): unknown =>
    typeof v === 'string'
      ? one(v)
      : Array.isArray(v)
        ? v.map(go)
        : typeof v === 'object' && v !== null
          ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, go(x)]))
          : v
  return go(value)
}
