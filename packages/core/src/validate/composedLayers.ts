/** Sheets (`each`), and which layer a block of a piece opens or closes, judged where the piece is used. Site-only (`SITE`): a surface has no `each` and composes no pieces. */
import { openedBy, opensOnHover } from '../document/kinds.ts'
import type { Code, Node } from '../document/index.ts'
import { isObj } from '../document/rules.ts'
import { walk } from '../document/tree.ts'
import {
  addComposed,
  OTHER_ROW,
  otherRow,
  sheetBad,
  type Ctx,
  type Entry,
  type TCtx,
  type Tree,
} from './common.ts'
import { triggers } from './effects.ts'
import { NO_LAYER } from './live.ts'

/** A block with `each`: a layer, in no list, of a source there is. */
export function checkSheet(
  c: Ctx,
  e: Entry,
  say: (message: string, path?: string, code?: Code) => void,
) {
  const { w } = e
  if (typeof w.each !== 'string' || !c.reg.source(w.each))
    say(
      `Source "${String(w.each).slice(0, 40)}" is not registered.`,
      'each',
      'UNKNOWN_SOURCE',
    )
  if (!isObj(w.props) || w.props.layer === undefined)
    say(
      'each fills a dialog or popover from the row that opened it: give this block a layer, or repeat the source in a list.',
      'each',
    )
  for (let a = e.parent; a; a = a.parent)
    if (a.w.repeat !== undefined) {
      say(
        'each fills one layer for every row, so the layer sits outside the list: move it out, or remove each and give each row its own.',
        'each',
      )
      break
    }
}

export function checkComposedLayers(
  c: Ctx,
  trees: Tree[],
  composed: (t: Tree) => { tree: Node; over: boolean },
): void {
  // composing every tree would cost a site of many pieces its time for nothing
  const any = trees.some(t =>
    t.entries.some(
      ({ w }) =>
        (t.comp &&
          (w.props?.command !== undefined ||
            opensOnHover(w) ||
            w.live !== undefined ||
            triggers(w).length > 0)) ||
        (w.kind === 'instance' && w.overrides !== undefined),
    ),
  )
  if (!any) return
  for (const t of trees) {
    if (!t.entries.some(e => e.w.kind === 'instance')) continue
    const { tree, over } = composed(t)
    if (over) continue
    const authored = new Map(t.entries.map(e => [e.w.id, e.w]))
    const entryOf = new Map<Node, Entry>()
    walk(tree, (w, up) => {
      const parent = (up && entryOf.get(up)) ?? null
      entryOf.set(w, { w, parent, depth: 0, items: [] })
    })
    const entries = [...entryOf.values()]
    const here = new Map(entries.map(e => [e.w.id, e.w]))
    const targets = new Map(here)
    if (!t.comp)
      for (const x of [c.header, c.footer])
        for (const { w } of x?.entries ?? [])
          if (!targets.has(w.id)) targets.set(w.id, w)
    const whole: TCtx = { ...t, entries, here, targets, closers: new Set() }
    /** The block of this tree that a composed one is, or came with. */
    const owner = (composedId: string) => {
      let id =
        t.comp && composedId !== tree.id
          ? composedId.slice(tree.id.length + 1)
          : composedId
      while (!authored.has(id) && id.includes('.'))
        id = id.slice(0, id.lastIndexOf('.'))
      return id
    }
    for (const e of entries) {
      const { w } = e
      // a block written in this tree was judged with it
      if ((authored.get(owner(w.id))?.kind ?? 'instance') !== 'instance')
        continue
      const say = (message: string, path: string) => {
        const { length } = c.out
        addComposed(c, t, authored, tree, w, message, path)
        const { nodeId } = c.out[length]!
        // the use's own trigger, told with the triggers
        if (
          c.out
            .slice(0, length)
            .some(p => p.nodeId === nodeId && p.message === message)
        )
          c.out.length = length
      }
      for (const id of new Set(openedBy(w))) {
        // two blocks of one piece were judged in it
        if (owner(id) === owner(w.id)) continue
        const no = otherRow(c, whole, e, id)
          ? OTHER_ROW
          : sheetBad(whole, e, id)
        const on = triggers(w).findIndex(
          ({ do: d }) => 'open' in d && d.open === id,
        )
        if (no) say(no, on < 0 ? 'props.opens' : `on.${on}`)
      }
      // a piece may leave the layer to its use
      if (t.comp || !isObj(w.live)) continue
      let a: Entry | null = e
      while (a && a.w.props?.layer === undefined) a = a.parent
      if (!a)
        for (const key of ['then', 'else']) {
          const list: unknown = (w.live as Record<string, unknown>)[key]
          if (Array.isArray(list))
            list.forEach((r, i) => {
              if (isObj(r) && 'close' in r)
                say(NO_LAYER, `live.${key}.${i}.close`)
            })
        }
    }
  }
}
