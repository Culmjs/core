import type { HtmlNode } from '@culmjs/core'
import type { PatchElement } from './types.ts'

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
