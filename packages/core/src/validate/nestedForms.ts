import { slotOf } from '../document/components.ts'
import type { Node, Problem, SiteDocument } from '../document/index.ts'
import { own } from './rows.ts'

/** A form around a block: its id, the piece that holds it, and the use whose slot the block was given to. */
type Around = { id: string; piece?: string; use?: string }
/** What a piece brings: a form it holds, with the piece that has it, and the form around each of its slots. */
type Brings = {
  form?: { id: string; piece?: string }
  slots: Map<string, Around>
}

const formSaid = (f: { id: string; piece?: string }) =>
  `the form "${f.id}"${f.piece === undefined ? '' : ` of the piece "${f.piece}"`}`

/**
 * A form inside a form, however it gets there: HTML has none, so the browser ends the outer form where the inner one ends, and what stands
 * after it is sent by neither. Each tree is read once, a piece before its uses: a look or an override changes no kind and moves no block.
 * Assumes a well-formed document.
 */
export function nestedForms(doc: SiteDocument): Problem[] {
  const out: Problem[] = []
  const pieces = new Map(doc.components.map(c => [c.id, c]))
  const memo = new Map<string, Brings>()
  const brings = (id: string): Brings => {
    const known = memo.get(id)
    if (known) return known
    const c = pieces.get(id)
    const b: Brings = { slots: new Map() }
    memo.set(id, b)
    if (!c) return b
    const slots = c.props.filter(p => p.type === 'slot')
    b.form = read(c.root, id, (w, around) => {
      for (const p of slots) {
        if (p.part !== w.id) continue
        const inner =
          p.setting !== undefined && w.kind === 'instance'
            ? brings(w.component!).slots.get(p.setting)
            : undefined
        const form = inner ?? around
        if (form) b.slots.set(p.key, { piece: id, ...form })
      }
    })
    return b
  }
  /** Reads one tree, tells the forms inside forms in it, and gives the first form it holds. */
  const read = (
    root: Node,
    piece: string | undefined,
    each?: (w: Node, around?: Around) => void,
  ): Brings['form'] => {
    let first: Brings['form']
    const from = out.length
    const visit = (w: Node, around?: Around) => {
      const use = w.kind === 'instance' ? brings(w.component!) : undefined
      const form = w.kind === 'form' ? { id: w.id, piece } : use?.form
      first ??= form
      if (form && around) {
        const via =
          use && form.piece !== w.component
            ? `, which the piece "${w.component}" uses,`
            : ''
        out.push({
          code: 'INVALID_NODE',
          message: `A form cannot hold a form: ${formSaid(use ? form : { id: w.id })}${via} is inside ${formSaid(around)}. Move "${w.id}" ${around.use === undefined ? 'outside the form' : `out of "${around.use}"`}.`,
          nodeId: w.id,
          path: 'kind',
        })
      }
      const inside = w.kind === 'form' ? { id: w.id } : around
      each?.(w, inside)
      const c = use && pieces.get(w.component!)
      for (const k of w.children ?? []) {
        const slot = c && slotOf(c, k)
        const wraps = slot && use!.slots.get(slot.key)
        visit(k, wraps ? { ...wraps, use: w.id } : inside)
      }
    }
    visit(root)
    own(out, from, root)
    return first
  }
  for (const c of doc.components) brings(c.id)
  for (const root of [doc.header, doc.footer, ...doc.pages.map(p => p.root)])
    read(root, undefined)
  return out
}
