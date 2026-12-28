import {
  find,
  kindSpec,
  parentOf,
  walk,
  type Node,
  type Problem,
  type Registry,
  type SiteDocument,
} from '@culmjs/core'
import { listSaid, WHOLE_LISTS, type Entry } from '../jsx/tree.ts'
import { isObj } from '../shared.ts'
import { rootOf } from './protect.ts'

/** What a replaced block keeps, what is told apart (`accept`, `required`), and what is read part by part. A setting that is not here is named when it goes. */
const APART = [
  'id',
  'kind',
  'name',
  'slot',
  'children',
  'component',
  'origin',
  'accept',
  'required',
  'props',
  'style',
]
/** Settings that say the same thing on two kinds: a button's label is a text's words. */
const SAME: Record<string, string> = { label: 'text', src: 'assetId' }
const same = (k: string) => SAME[k] ?? k
const holds = (v: unknown) =>
  Array.isArray(v)
    ? v.length > 0
    : isObj(v)
      ? Object.keys(v).length > 0
      : v !== undefined && v !== null && v !== '' && v !== false

type Part = Partial<Pick<Node, 'props' | 'style' | 'bind'>>

/** The names of what a block says, in the words an author writes. */
const said = (n: Part): string[] => [
  ...Object.keys(n).filter(k => !APART.includes(k)),
  ...Object.keys(n.props ?? {}).map(k => (k === 'runs' ? 'text' : k)),
  ...(Array.isArray(n.props?.runs) &&
  (n.props.runs as unknown[]).some(r => isObj(r) && r.link !== undefined)
    ? ['link']
    : []),
  ...Object.keys(n.style ?? {}).map(k =>
    k === 'base' ? 'style' : `style.${k}`,
  ),
]

type Obj = Record<string, unknown>
const isReplace = (op: unknown): op is Obj => isObj(op) && op.op === 'replace'

/** The refusals for the width rules and `has` lists a `replace` would lose by leaving them out: what a page write is refused with. An operation of the same batch that sets the list has said what becomes of it. */
export function lostLists(
  entries: { op: unknown; want?: Entry['want'] }[],
  before: SiteDocument,
): Problem[] {
  const out: Problem[] = []
  for (const [i, { op, want }] of entries.entries()) {
    if (!isReplace(op)) continue
    const root = rootOf(before, op.tree)
    const was = root && find(root, String(op.id))
    if (!was) continue
    const check = (n: unknown, id: unknown) => {
      if (!isObj(n)) return
      const old = typeof id === 'string' ? find(was, id) : undefined
      // what was written still holds an empty list, which the operation made of it does not
      const style = n.layers ?? n.style
      for (const k of WHOLE_LISTS)
        if (
          old?.style?.[k]?.length &&
          !(isObj(style) && style[k]) &&
          !entries.some(
            ({ op: o }) =>
              isObj(o) && o.op === 'setStyle' && o.id === id && o.layer === k,
          )
        )
          out.push({
            code: 'INVALID_OPERATION',
            message: listSaid(k, old.id),
            nodeId: old.id,
            op: i,
          })
      if (Array.isArray(n.children))
        for (const c of n.children) check(c, isObj(c) && c.id)
    }
    check(want ?? op.node, was.id)
  }
  return out
}

/** The settings `was` had that `now`, or what was written for it, does not give. */
function lostSettings(
  was: Node,
  now: Node,
  written: unknown[],
  registry: Registry,
): string[] {
  // an empty value is how a write says the block has none, so what was written counts beside what is stored
  const given = new Set(
    [now, ...(written as Part[])]
      .flatMap(n => [...said(n), ...Object.keys(n.bind ?? {})])
      .map(same),
  )
  const fields = kindSpec(was.kind, registry.kinds())?.props ?? {}
  // what moved into a block inside is not gone: a button's label is the text of a row's child
  const inside = new Set<string>()
  walk(now, n => {
    const { runs, ...rest } = n.props ?? {}
    for (const v of [runs, ...Object.values(rest)])
      inside.add(JSON.stringify(v))
    for (const r of Array.isArray(runs) ? (runs as unknown[]) : [])
      if (isObj(r))
        for (const v of [r.text, r.link]) inside.add(JSON.stringify(v))
  })
  // a number, a switch or a choice is how a kind is laid out, not what it says: it goes with the kind. On a field it is what a visitor must give
  const content = Object.entries(was.props ?? {}).filter(([k, v]) =>
    was.kind === 'field'
      ? !(k === 'input' && v === 'text')
      : ['number', 'switch', 'select'].includes(fields[k]?.type ?? '')
        ? was.kind === now.kind
        : !inside.has(JSON.stringify(v)),
  )
  const full = (o: object | undefined) =>
    Object.fromEntries(Object.entries(o ?? {}).filter(([, v]) => holds(v)))
  const gone = said({
    ...full(was),
    props: full(Object.fromEntries(content)) as Node['props'],
    // `lostLists` refuses to lose these: one that is gone was taken away on purpose
    style: full({ ...was.style, atWidth: undefined, has: undefined }),
  }).filter(k => !given.has(same(k)))
  return [...new Set(gone)]
}

/** A written element as the parts of a block. */
const partsOf = (n: Obj): Obj =>
  isObj(n.layers)
    ? { ...(n.extras as Obj), props: n.props, style: n.layers }
    : n
/** A box a visitor cannot send the form without: "I agree". */
const mustTick = (n: Node) =>
  n.kind === 'field' &&
  n.props?.input === 'checkbox' &&
  n.props.required === true
/** The operations, beside `replace`, that can make such a box optional: on the field, on a block with fields in it, or on a use of a piece. */
const UNTICKS = ['setProps', 'setInstance', 'setBlockSetting', 'updateBlock']
export const comparable = (op: Obj): boolean =>
  ['replace', 'move', ...UNTICKS].includes(op.op as string)
/** Every field in a block by id, those of the pieces it uses among them, and whether it is such a box. */
// shortcut: a use is read with its own overrides, not with its looks or a piece inside the piece; read it unrolled if a look ever sets `required`
const boxes = (doc: SiteDocument, block: Node): Map<string, boolean> => {
  const out = new Map<string, boolean>()
  walk(block, n => {
    if (n.kind === 'field') out.set(n.id, mustTick(n))
    if (n.kind !== 'instance') return
    const piece = doc.components.find(c => c.id === n.component)
    if (piece)
      walk(piece.root, p => {
        if (p.kind !== 'field') return
        const props = { ...p.props, ...n.overrides?.[p.id]?.props }
        out.set(`${n.id}.${p.id}`, mustTick({ ...p, props }))
      })
  })
  return out
}
/** The usual slot: losing one of these changes nothing. */
const USUAL: Obj = { grow: 0, align: 'stretch', cols: 1, rows: 1, z: 0 }
/** What a block had of its slot that its new parent does not take. */
const lostSlot = (was: Node, now: Node): string[] =>
  Object.entries(was.slot)
    .filter(([k, v]) => v !== USUAL[k] && !Object.hasOwn(now.slot, k))
    .map(([k]) => k)
/** The findings a block accepted that it does not accept now. */
const lostAccept = (was: Node, now?: Node): string[] =>
  Object.keys(was.accept ?? {}).filter(
    k => !Object.hasOwn(now?.accept ?? {}, k),
  )
/** How many blocks inside a replaced one a warning names. */
const NAMED = 5
const named = (blocks: string[]) =>
  `${blocks.slice(0, NAMED).join(', ')}${blocks.length > NAMED ? ` and ${blocks.length - NAMED} more blocks` : ''}`
const AGAIN = 'Write them again if they should stay.'
const UNTICKED = 'It was a box a visitor had to tick, and the new one is not.'

/**
 * What a write took from the blocks it kept, by comparing them before and after: the one place for it. (What a language of the site loses
 * is a note of `setSite`.) One warning for each block these operations replaced, naming the settings it had that the new block does not
 * give, and one for the blocks inside that were written again with less; the findings they no longer accept; and what a new parent does
 * not take of a slot. A field a page write leaves without its `required`, `input` or `name` is named too, and a box that no longer must
 * be ticked is told in words.
 */
export function writeLosses(
  entries: Pick<Entry, 'op' | 'want'>[],
  before: SiteDocument,
  after: SiteDocument,
  registry: Registry,
): { nodeId: string; message: string }[] {
  const at = (doc: SiteDocument, op: Entry['op']) => {
    const root = rootOf(doc, op.tree)
    return root && find(root, op.id as string)
  }
  const out = new Map<string, string>()
  const replaced = new Set(
    entries.filter(e => isReplace(e.op)).map(e => e.op.id),
  )
  for (const { op, want } of entries) {
    // a page write gives each block its slot
    if (op.op === 'move' && !want) {
      const was = at(before, op)
      const now = at(after, op)
      const root = rootOf(after, op.tree)
      const parent = root && now && parentOf(root, now.id)
      const given =
        op.slot !== undefined ||
        entries.some(
          ({ op: o }) => o.op === 'setSlot' && o.id === op.id && o.slot,
        )
      const gone = was && now && !given ? lostSlot(was, now) : []
      if (parent && gone.length)
        out.set(
          `${now!.id} slot`,
          `"${now!.id}" moved into "${parent.id}" (${parent.kind}), which does not take these settings of its slot, so they are gone: ${gone.join(', ')}.`,
        )
      continue
    }
    if (op.op !== 'replace' && !UNTICKS.includes(op.op as string)) continue
    const was = at(before, op)
    const now = at(after, op)
    if (!was || !now) continue
    if (op.op !== 'replace' && !(op.op === 'setProps' && want)) {
      const still = boxes(after, now)
      for (const [id, must] of boxes(before, was))
        if (must && still.get(id) === false && !out.has(id))
          out.set(id, `"${id}": ${UNTICKED}`)
      continue
    }
    const written = want
      ? [partsOf(want as unknown as Obj), op.node]
      : [op.node]
    const gone = lostSettings(was, now, written.filter(isObj), registry)
    const tick = mustTick(was) && !mustTick(now) ? ` ${UNTICKED}` : ''
    if (op.op === 'setProps') {
      const asks = gone.filter(k => ['required', 'input', 'name'].includes(k))
      if (was.kind === 'field' && asks.length)
        out.set(
          was.id,
          `"${was.id}" is written without these settings it had, so they are gone: ${asks.join(', ')}. ${AGAIN}${tick}`,
        )
      else if (tick) out.set(was.id, `"${was.id}":${tick}`)
      continue
    }
    if (gone.length)
      out.set(
        was.id,
        `"${was.id}" was replaced (${was.kind} to ${now.kind}), and the new block does not give these settings of the old one, so they are gone: ${gone.join(', ')}. ${AGAIN}${tick}`,
      )
    else if (tick) out.set(was.id, `"${was.id}":${tick}`)
    // the block of a page that took the place of one of another kind is told by the write itself
    if (isObj(op.node) && op.node.accept !== null) {
      // without new children the old ones stay, or have an operation of their own
      const drops = op.node.children !== undefined
      const root = rootOf(after, op.tree)!
      const less = drops
        ? []
        : (was.children ?? []).flatMap(c => {
            const here = now.children?.find(x => x.id === c.id)
            const lost = here ? lostSlot(c, here) : []
            return lost.length ? [`"${c.id}" (${lost.join(', ')})`] : []
          })
      if (less.length)
        out.set(
          `${was.id} slots`,
          `The blocks in "${was.id}" (${now.kind} now) lost settings of their slot, which it does not take: ${named(less)}.`,
        )
      walk(was, n => {
        const here = find(root, n.id)
        const accept = n === was || drops ? lostAccept(n, here) : []
        if (accept.length)
          out.set(
            `${n.id} accept`,
            here
              ? `"${n.id}" no longer accepts these findings of culm check: ${accept.join(', ')}.`
              : `"${n.id}" is gone, and with it the findings it accepted (${accept.join(', ')}): leave "children" out to keep the blocks inside as they are.`,
          )
      })
    }
    const less: string[] = []
    const inner = (n: unknown) => {
      if (!isObj(n) || !Array.isArray(n.children)) return
      for (const c of n.children) {
        const old = isObj(c) && typeof c.id === 'string' && find(was, c.id)
        const here = old && find(now, old.id)
        if (old && here && !replaced.has(old.id)) {
          const lost = lostSettings(old, here, [partsOf(c)], registry)
          if (lost.length) less.push(`"${old.id}" (${lost.join(', ')})`)
          if (mustTick(old) && !mustTick(here))
            out.set(old.id, `"${old.id}": ${UNTICKED}`)
        }
        inner(c)
      }
    }
    inner(want ?? op.node)
    if (less.length)
      out.set(
        `${was.id} inside`,
        `Blocks inside "${was.id}" were written again without settings they had, so those are gone: ${named(less)}. ${AGAIN}`,
      )
  }
  return [...out].map(([id, message]) => ({
    nodeId: id.split(' ')[0]!,
    message,
  }))
}
