/** What a call sets off beside its own request: by the triggers of the fields it fills, and by the blocks that move when its rows are drawn. */
import { walk, type Node, type SiteDocument } from '../document/index.ts'
import { flatReplies, type Live, type Reply } from '../document/app.ts'
import { isObj } from '../document/rules.ts'

/** A node of a composed page, with what is around it. */
export type Spot = { node: Node; up: Spot | null }
/** A page as composed, and the site it is of. */
type On = { doc: SiteDocument; spots: Spot[] }

export const chain = (s: Spot | null): Spot[] => {
  const out: Spot[] = []
  for (; s; s = s.up) out.push(s)
  return out
}
export const triggers = (n: Node) =>
  Array.isArray(n.on) ? n.on.filter(isObj) : []
export const isFormSpot = (s: Spot) => s.node.kind === 'form'
export const waits = ({ node }: Spot) =>
  node.kind === 'form' && node.tool?.confirm === 'visitor'
/** The site value a field follows until the visitor changes it (`bind`). */
export const followed = ({ kind, bind }: Node) => {
  const ref = kind === 'field' ? (bind?.value ?? bind?.checked) : undefined
  return ref?.from === 'value' ? ref.field : undefined
}

const posts = (live: Live, doc: SiteDocument) =>
  doc.liveSources?.find(s => s.name === live.source)?.method === 'POST'
const flat = (list: Reply[] = []) =>
  flatReplies(list) as Exclude<Reply, { store: Record<string, string> }>[]
const replies = (live: Live) => [...flat(live.then), ...flat(live.else)]
const names = (live: Live, value: string) =>
  Object.values(live.send ?? {}).some(
    x => isObj(x) && 'value' in x && x.value === value,
  )

/** Whether a live node asks with `GET`, and its replies keep, clear and open nothing. */
export const onlyReads = ({ live }: Node, doc: SiteDocument) => {
  const source = doc.liveSources?.find(s => s.name === live!.source)
  return (
    !!source &&
    (source.method ?? 'GET') === 'GET' &&
    !replies(live!).some(r => 'store' in r || 'clear' in r || 'goTo' in r)
  )
}

/** Whether a call of a live node can hide a form that waits for the visitor: by a reply that shows or closes something, or, around that form, by its own live state. */
export const putsAway = (node: Node, spots: Spot[]) =>
  replies(node.live!).some(r => 'show' in r || 'close' in r) ||
  spots.some(s => waits(s) && chain(s).some(a => a.node === node))

/** The live nodes of the whole site, and the events that load each: a value lives on when its page is left. */
function lives(doc: SiteDocument) {
  const nodes: (Node & { live: Live })[] = []
  const loads: { id: unknown; on: string }[] = []
  for (const root of [
    doc.header,
    doc.footer,
    ...doc.pages.map(p => p.root),
    ...doc.components.map(c => c.root),
  ])
    walk(root, n => {
      if (isObj(n.live)) nodes.push(n as Node & { live: Live })
      // a use can give its parts triggers of their own
      const parts = Object.values(n.overrides ?? {}) as Node[]
      for (const t of [n, ...parts].flatMap(triggers))
        if (isObj(t.do) && 'load' in t.do)
          loads.push({ id: t.do.load, on: t.on })
    })
  return { nodes, loads }
}

/** Whether a state (`site.<name>` for a value) dresses a form that waits, something in it or something around it. */
const dresses = (state: string, { spots }: On) =>
  spots.some(
    s =>
      Array.isArray(s.node.style?.when) &&
      s.node.style.when.some(x => x.state === state) &&
      spots.some(
        f => waits(f) && (chain(f).includes(s) || chain(s).includes(f)),
      ),
  )

/** Whether a call that fills `field` changes a state that follows it, or a block it is in, and that dresses a form that waits. */
export const turns = (field: Node, on: On) => {
  const around = chain(on.spots.find(s => s.node === field)!)
  return on.spots.some(s =>
    s.node.state?.some(
      x =>
        around.some(a => a.node.id === x.follows) &&
        around.includes(s) &&
        dresses(x.name, on),
    ),
  )
}

const quietLoad = (n: Node | undefined, on: On) =>
  !n?.live || (onlyReads(n, on.doc) && !putsAway(n, on.spots))

/**
 * Whether it is certain that a trigger's action writes nothing, changes nothing that a write or a waiting form sends, and does not touch a
 * form that waits. In doubt it is not.
 */
export function quiet(d: unknown, on: On): boolean {
  if (!isObj(d)) return true
  const { doc, spots } = on
  if ('load' in d)
    return quietLoad(spots.find(s => s.node.id === d.load)?.node, on)
  const value = d.value ?? d.clear
  if (typeof value === 'string')
    return (
      // a secret goes with every request to its backend
      doc.values?.find(v => v.name === value)?.secret === undefined &&
      !lives(doc).nodes.some(
        n =>
          names(n.live, value) &&
          (n.live.load === 'submit' || posts(n.live, doc)),
      ) &&
      // an island hears of it, and may do anything
      !spots.some(s => s.node.kind === 'island') &&
      !dresses(`site.${value}`, on) &&
      // a field that follows it is sent with its form, and a state may follow the field
      !spots.some(
        s =>
          followed(s.node) === value &&
          (chain(s).some(waits) || turns(s.node, on)),
      ) &&
      // these ask again
      spots.every(
        s =>
          !s.node.live || !names(s.node.live, value) || quietLoad(s.node, on),
      )
    )
  const state = d.set ?? d.toggle ?? d.step
  if (typeof state === 'string') return !dresses(state, on)
  return [
    'filter',
    'sort',
    'more',
    'turn',
    'scrollTo',
    'scheme',
    'play',
    'pause',
    'progress',
  ].some(k => k in d)
}

/** Events that need no press: rows that a call draws move the page, so a block comes into sight, leaves it, or comes under the mouse. */
const MOVED = ['enter-view', 'leave-view', 'hover']

/** Whether moving the page can set off something that is not `quiet`. */
export const stirs = (on: On) =>
  on.spots.some(
    ({ node }) =>
      triggers(node).some(t => MOVED.includes(t.on) && !quiet(t.do, on)) ||
      (node.live?.load === 'enter-view' && !quietLoad(node, on)),
  )

/**
 * Whether a trigger's action leads to a `POST` with no press, of the block it loads or of one that sends a value it changes, or signs the
 * visitor out: it, or a reply of such a block, clears a secret. A store in `else` clears too: the page empties the value before it writes it.
 * A reply for a 401 of the secret's own backend does not count, as the session is over then, nor a store in `then`, which renews it. Unlike `quiet`
 * it leaves islands out, on purpose: one that hears of a value is the site's own code, and must not send it while a form waits (a written
 * limit). To refuse every waiting form beside an island would hit ordinary sites.
 */
export function sendsAlone(d: unknown, { doc, spots }: On): boolean {
  const all = lives(doc)
  const seen = new Set<unknown>()
  const secret = (name: string) =>
    doc.values?.find(v => v.name === name)?.secret
  const answer = (live: Live) => {
    const backend = doc.liveSources?.find(s => s.name === live.source)?.backend
    return (['then', 'else'] as const).some(key =>
      flat(live[key]).some(r => {
        const name = 'store' in r ? r.store : 'clear' in r ? r.clear : undefined
        if (name === undefined) return false
        const its = secret(name)
        return (
          (its !== undefined &&
            ('clear' in r || key === 'else') &&
            !(r.status === 401 && its.backend === backend)) ||
          value(name)
        )
      }),
    )
  }
  const value = (name: string): boolean => {
    if (seen.has(name)) return false
    seen.add(name)
    return all.nodes.some(n => {
      const { live } = n
      if (!names(live, name)) return false
      // a press is the visitor's, or a call of a tool that says it sends; a trigger can load a form too
      const alone =
        !['trigger', 'submit'].includes(live.load as string) ||
        all.loads.some(
          l => l.id === n.id && !['click', 'submit'].includes(l.on),
        )
      if (posts(live, doc)) return alone
      // a form does not ask again when a value changes
      return (live.load !== 'submit' || alone) && answer(live)
    })
  }
  if (!isObj(d)) return false
  if ('load' in d) {
    const live = spots.find(s => s.node.id === d.load)?.node.live
    return !!live && (posts(live, doc) || answer(live))
  }
  const name = d.value ?? d.clear
  return (
    typeof name === 'string' &&
    // a secret signs in or out with no request at all
    (secret(name) !== undefined || value(name))
  )
}
