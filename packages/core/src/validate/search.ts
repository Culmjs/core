import type { Node } from '../document/index.ts'
import { SEARCH_FIELDS, searchOf } from '../document/search.ts'
import {
  addComposed,
  choices,
  type Ctx,
  type Schema,
  type Tree,
} from './common.ts'

/** The row of a search list: five texts. */
export const SEARCH_ROW: Schema = Object.fromEntries(
  Object.keys(SEARCH_FIELDS).map(k => [k, 'text' as const]),
)

/** Each search list against the page it is drawn on, with the header and the footer: the field it names is there, once, and nothing repeats the list. */
export function checkSearch(
  c: Ctx,
  trees: Tree[],
  composed: (t: Tree) => { tree: Node; over: boolean },
): void {
  if (!c.searched?.size) return
  const read = (t: Tree | undefined) => {
    const lists: { t: Tree; tree: Node; w: Node; around?: Node }[] = []
    const fields = new Map<string, Node>()
    if (!t) return { lists, fields }
    const { tree, over } = composed(t)
    const visit = (w: Node, around?: Node) => {
      if (searchOf(w)) lists.push({ t, tree, w, around })
      if (w.kind === 'field') fields.set(w.id, w)
      const outer = w.repeat !== undefined || searchOf(w) ? w : around
      for (const k of w.children ?? []) visit(k, outer)
    }
    if (!over) visit(tree)
    return { lists, fields }
  }
  const strips = [read(c.header), read(c.footer)]
  const told = new Set<string>()
  for (const t of trees) {
    if (t.comp || t === c.header || t === c.footer) continue
    const all = [...strips, read(t)]
    for (const { t, tree, w, around } of all.flatMap(x => x.lists)) {
      const authored = new Map(t.entries.map(e => [e.w.id, e.w]))
      const say = (message: string) => {
        const key = `${w.id} ${message}`
        if (told.has(key)) return
        told.add(key)
        addComposed(c, t, authored, tree, w, message, 'props.search')
      }
      const { field } = searchOf(w)!
      const f = all.map(x => x.fields.get(field)).find(x => x)
      if (around)
        say(
          around.live !== undefined
            ? 'A search cannot stand in a live list.'
            : 'A search cannot stand in a list that repeats.',
        )
      else if (w.repeat !== undefined || w.live !== undefined)
        say('A search fills its own rows: remove repeat and live, or search.')
      else if (!f)
        say(
          `The search names the field ${choices([field])}, which is not on this page.`,
        )
      else if (
        f.props?.input !== undefined &&
        f.props.input !== 'search' &&
        f.props.input !== 'text'
      )
        say(
          `The search names the field ${choices([field])}, which is not a search or text field.`,
        )
    }
  }
}
