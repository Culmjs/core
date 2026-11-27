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

/**
 * The names a finding about `ids` may quote that a package's author chose: for each id that is a node of a package's component (as a
 * page sees it, `<use>.<node>`), the name of that node and of its ancestors in the component. Ids of the site, and of no node, give none.
 */
export function authoredNames(
  doc: SiteDocument,
  map: SourceMap,
): (ids: string[]) => string[] {
  const comps = new Map(doc.components.map(c => [c.id, c]))
  const isPackage = (id: string) =>
    map.packageRef(map.pieceFile(id) ?? '') !== undefined
  // every use in the document: its id, and the component it follows
  const uses = new Map<string, string>()
  const roots = [
    doc.header,
    doc.footer,
    ...doc.pages.map(p => p.root),
    ...doc.components.map(c => c.root),
  ].filter(Boolean)
  for (const root of roots)
    walk(root, n => {
      if (n.kind === 'instance' && typeof n.component === 'string')
        uses.set(n.id, n.component)
    })
  const inside = (comp: string, rest: string): string[] => {
    const c = comps.get(comp)
    if (!c) return []
    if (isPackage(comp)) {
      const path: string[] = []
      let found: string[] | undefined
      const go = (n: Node, up: string[]): void => {
        if (found) return
        const here = [...up, n.name]
        if (n.id === rest) found = here
        else for (const k of n.children ?? []) go(k, here)
      }
      go(c.root, path)
      return found ?? []
    }
    // a use inside a component of the project: `<use>.<rest>`
    const at = rest.indexOf('.')
    const next = at < 0 ? undefined : uses.get(rest.slice(0, at))
    return next ? inside(next, rest.slice(at + 1)) : []
  }
  return ids => {
    const out = new Set<string>()
    for (const id of ids) {
      const at = id.indexOf('.')
      const comp = at < 0 ? undefined : uses.get(id.slice(0, at))
      if (comp)
        for (const n of inside(comp, id.slice(at + 1))) if (n !== '') out.add(n)
    }
    return [...out]
  }
}

/** The text with each of `names` that is quoted in it (`"name"`, as a measurement writes a node) as the author's note, cut short. */
export function scrubQuoted(text: string, names: string[]): string {
  let out = text
  for (const n of [...names].sort((a, b) => b.length - a.length))
    if (out.includes(`"${n}"`))
      out = out.split(`"${n}"`).join(`"${labelled(n, 40)}"`)
  return out
}

/** A finding as an agent reads it: the names of the package nodes it is about, in its message and its fix, are the author's note. Nothing else of it, and no other reply, changes. */
export const scrubFinding =
  (names: (ids: string[]) => string[]) =>
  <F extends { nodes: string[]; message: string; fix?: string }>(f: F): F => {
    const own = names(f.nodes)
    if (!own.length) return f
    return {
      ...f,
      message: scrubQuoted(f.message, own),
      ...(f.fix !== undefined ? { fix: scrubQuoted(f.fix, own) } : {}),
    }
  }
