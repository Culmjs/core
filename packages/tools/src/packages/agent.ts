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
    // a component of a package, or one the package uses inside itself (its file is in the package)
    const file = map.pieceFile(c.id) ?? ''
    const ref =
      map.packageRef(file) ?? (file.startsWith('packages/') ? file : undefined)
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
        package: ref.split('/')[ref.startsWith('packages/') ? 1 : 0],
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

/**
 * The name of every node in every component of an approved package, the components a package uses inside itself and the parts that take
 * the children of a use included: what an author called things, which a finding may quote (it names a node, and the part it sits in).
 */
export function packageNames(doc: SiteDocument, map: SourceMap): string[] {
  const names = new Set<string>()
  for (const c of doc.components)
    if (map.pieceFile(c.id)?.startsWith('packages/'))
      walk(c.root, n => {
        if (typeof n.name === 'string' && n.name !== '') names.add(n.name)
      })
  return [...names]
}

/** The text with each of `names` that is quoted in it (`"name"`, as a measurement writes a node) as the author's note, cut short. */
export function scrubQuoted(text: string, names: string[]): string {
  let out = text
  for (const n of [...names].sort((a, b) => b.length - a.length))
    if (out.includes(`"${n}"`))
      out = out.split(`"${n}"`).join(`"${labelled(n, 40)}"`)
  return out
}

/**
 * A finding as an agent reads it: in its `message` and `fix`, every quoted name of a node of a package is the author's note, cut short.
 * Only those two fields of a finding change, and no other reply: a node of the site that has the same name is labelled in a finding too,
 * which costs nothing, while no text of the site is touched anywhere else.
 */
export const scrubFinding =
  (names: () => string[]) =>
  <F extends { message: string; fix?: string }>(f: F): F => {
    const own = names()
    if (!own.length) return f
    return {
      ...f,
      message: scrubQuoted(f.message, own),
      ...(f.fix !== undefined ? { fix: scrubQuoted(f.fix, own) } : {}),
    }
  }
