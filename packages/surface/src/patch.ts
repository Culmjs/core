import type { HtmlNode } from '@culmjs/core'
import type { Patch, PatchElement } from './types.ts'

/** One entry per element with a `data-id`, and '' for the root, as JSON text. Throws on a repeated id or any `raw`. */
export function entries(tree: HtmlNode): Map<string, string> {
  const out = new Map<string, string>()
  const entry = (e: HtmlNode): PatchElement => {
    if (e.raw) throw new Error(`A patch cannot hold raw ${e.raw.kind}.`)
    const attrs: Record<string, string> = Object.create(null) as Record<
      string,
      string
    >
    // as `writeHtml` writes them
    for (const [name, v] of Object.entries(e.attrs ?? {}))
      if (v !== false && v !== undefined)
        attrs[name] = v === true ? '' : String(v)
    return {
      tag: e.tag,
      attrs,
      content: (e.children ?? []).map(c => {
        if (typeof c === 'string') return c
        const id = c.attrs?.['data-id']
        if (typeof id !== 'string') return entry(c)
        add(id, c)
        return { id }
      }),
    }
  }
  const add = (id: string, e: HtmlNode) => {
    if (out.has(id)) throw new Error(`Two elements have id "${id}".`)
    // taken before the children: keeps the tree's order, and catches an id repeated inside itself
    out.set(id, '')
    out.set(id, JSON.stringify(entry(e)))
  }
  add('', tree)
  return out
}

/** The entries of `next` that `prev` lacks or holds as different text, parsed fresh. */
export function changed(
  prev: ReadonlyMap<string, string>,
  next: ReadonlyMap<string, string>,
): Record<string, PatchElement> {
  return Object.fromEntries(
    [...next]
      .filter(([id, text]) => prev.get(id) !== text)
      .map(([id, text]) => [id, JSON.parse(text) as PatchElement]),
  )
}

/** What the mount of 0.0.1-beta.10 refuses, and a drawing can do without: a page that was open over the server's update runs it. An attribute or a tag that the mount learns later goes here too. */
const NEW_ATTRS = new Set(
  'aria-describedby aria-invalid aria-pressed aria-sort clip-rule data-i data-i-c data-row fill-opacity fill-rule filterunits max min opacity scope step stroke-dasharray stroke-miterlimit stroke-opacity transform'.split(
    ' ',
  ),
)
/** `data-s-<name>`, but for what the compiler writes under the same prefix (as in mountHost.ts). */
export const isState = (n: string) =>
  /^data-s-(?!(on|pattern|open)$)[a-z0-9-]+$/.test(n)
const OLD_TAG: Record<string, string> = {
  blockquote: 'div',
  caption: 'div',
  figcaption: 'div',
  figure: 'div',
  polyline: 'g',
  slot: 'div',
  thead: 'tbody',
}
/** Stands in `nodes` for a control that mount would report wrong or never: its tag is one no mount draws, so the old one refuses the whole patch, keeps what it shows, and the page can reload. The control's own attributes are not enough: beta.10 draws a plain checkbox, and reports it as ticked. */
const NEEDS_NEWER: PatchElement = {
  tag: 'needs-newer-mount',
  attrs: {},
  content: [],
}
/** What that mount would report wrong or never. */
const isNewControl = (e: PatchElement): boolean =>
  /^(select|fieldset)$/.test(e.tag) ||
  (e.tag === 'input' && /^(checkbox|radio|range)$/.test(e.attrs.type ?? '')) ||
  ('data-a' in e.attrs && !/^(form|button)$/.test(e.tag)) ||
  (e.tag === 'button' && ('value' in e.attrs || 'data-move' in e.attrs)) ||
  e.content.some(c => typeof c !== 'string' && 'tag' in c && isNewControl(c))
const older = (e: PatchElement): PatchElement => ({
  tag: OLD_TAG[e.tag] ?? e.tag,
  attrs: Object.fromEntries(
    Object.entries(e.attrs).filter(
      ([name]) =>
        !NEW_ATTRS.has(name) && !(e.tag === 'slot' && name === 'name'),
    ),
  ),
  content: e.content.map(c =>
    typeof c !== 'string' && 'tag' in c ? older(c) : c,
  ),
})

/** The entries as `nodes` and `newer` of a patch. */
export function forMounts(
  all: Record<string, PatchElement>,
): Pick<Patch, 'nodes' | 'newer'> {
  const nodes: [string, PatchElement][] = []
  const newer: [string, PatchElement][] = []
  for (const [id, e] of Object.entries(all)) {
    const old = isNewControl(e) ? NEEDS_NEWER : older(e)
    const same = JSON.stringify(old) === JSON.stringify(e)
    nodes.push([id, same ? e : old])
    if (!same) newer.push([id, e])
  }
  return {
    nodes: Object.fromEntries(nodes),
    ...(newer.length && { newer: Object.fromEntries(newer) }),
  }
}
