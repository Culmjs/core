import { itemStateOk, siteStateOk, type SiteValue } from './app.ts'
import { isObj } from './rules.ts'
import { walk } from './tree.ts'
import type { Node, StateDecl } from './types.ts'

const FIELD_BLOCKS: readonly string[] = ['form', 'row', 'column', 'grid', 'box']
/** Whether a state may follow a node of this kind. */
export const followable = (w: Node): boolean =>
  w.kind === 'field' || FIELD_BLOCKS.includes(w.kind)
/** What a followed field gives its state: an option's value (`pick`), whether it is ticked (`tick`), or whether it and what is in it are filled and right (`right`). */
export const followedAs = (w: Node): 'pick' | 'tick' | 'right' =>
  w.kind !== 'field'
    ? 'right'
    : ['radio', 'select'].includes(w.props?.input as string)
      ? 'pick'
      : ['checkbox', 'switch'].includes(w.props?.input as string)
        ? 'tick'
        : 'right'

/** The states that hide or show a node, by name. */
export const hides = (w: Node): string[] =>
  (Array.isArray(w.style?.when) ? w.style.when : []).flatMap(x =>
    isObj(x) && isObj(x.decl) && x.decl.hidden !== undefined
      ? [String(x.state)]
      : [],
  )

/** The values of a state, its first one first. */
export const valuesOf = (s: StateDecl): string[] => {
  const all = s.values === 'on-off' ? ['on', 'off'] : s.values
  return [s.initial, ...all.filter(v => v !== s.initial)]
}

/** Whether a layer on a field of the row can hide a question of the block, or show it: in a copy of a row only what that row decides. */
const rowHides = (w: Node): boolean => {
  const at = (w.style?.when ?? []).flatMap((x, i) =>
    itemStateOk(x.state) && x.decl?.hidden !== undefined ? [i] : [],
  )
  if (!at.length) return false
  if (
    w.rowLayers &&
    w.style?.base?.hidden !== true &&
    !at.some(i => w.rowLayers!.includes(i))
  )
    return false
  let asks = false
  walk(w, x => void (asks ||= x.kind === 'field'))
  return asks
}

type Held = { s: StateDecl; field?: Node }
type Row = [string, string, Record<string, 0 | 1>]
/** What the page's forms part reads and what its styles select by, by node id. Every id is the drawn one. */
export type Follow = {
  /** The nodes a state follows. */
  followed: Set<string>
  /** What a holder says of its states that follow a field: `<state>:<node>:<value>.<value>…`, the value of "none" first. */
  holds: Map<string, string>
  /** For a node inside: the selector of a holder whose state follows a choice, by `<state>=<value>`. */
  at: Map<string, Map<string, string>>
  /** `disabled` (d), `current` (c) and being hidden (o) of a node, for each `when` entry that says so, its own first. */
  tables: Map<string, Row[]>
  /** The fields of a block, or the field, that such a state hides. */
  asked: Set<string>
  /** For an island: when it offers which of its acts. */
  acts: Map<string, [string, string, object, string][]>
  /** The acts that are not offered at the start. */
  held: Set<string>
}

/** Where a holder's state that follows a choice has a value, told by the control itself, so that it holds with no script. */
function holderAt({ s, field }: Held & { field: Node }, is: string): string {
  const at = `[data-s-${s.name}]`
  // a control the script switched off with its question gives no answer (what is checked in a select is its option)
  const off = field.props?.input === 'select' ? '[data-no] *' : '[data-no]'
  const has = (value: string) =>
    `:has([data-fo="${field.id}"] ${value}:checked:not(${off}))`
  if (followedAs(field) === 'tick')
    return is === 'on' ? at + has('') : `${at}:not(${has('')})`
  if (is !== s.initial) return at + has(`[value="${is}"]`)
  const others = valuesOf(s).slice(1)
  return `${at}:not(${has(`:is(${others.map(v => `[value="${v}"]`).join()})`)})`
}

/** The acts an island offers for a state or a value only, by the name the page gives them. */
export const offers = (w: Node) =>
  (Array.isArray(w.acts) ? w.acts : []).flatMap(a =>
    isObj(a) && isObj(a.when) ? [{ act: a.name ?? a.act, when: a.when }] : [],
  )

/**
 * What follows a field in a drawn tree: the states that do, and the `disabled` and `current` that a `when` entry sets. The tree comes back with
 * what those entries give at the start, and nothing else changed; undefined when nothing does. `site`: the top block of the header, whose states every tree reads.
 */
export function followIn(
  shell: Node,
  site: Node | undefined,
  values: readonly SiteValue[] = [],
): { tree: Node; follow: Follow } | undefined {
  let any = false
  walk(shell, w => {
    any ||=
      !!w.state?.some(s => s.follows !== undefined) ||
      !!w.style?.when?.some(
        x => x.props && ('disabled' in x.props || 'current' in x.props),
      ) ||
      offers(w).length > 0 ||
      rowHides(w)
  })
  if (!any) return
  const follow: Follow = {
    followed: new Set(),
    holds: new Map(),
    at: new Map(),
    tables: new Map(),
    asked: new Set(),
    acts: new Map(),
    held: new Set(),
  }
  const holding = (w: Node, scope: ReadonlyMap<string, Held>) => {
    if (!w.state?.length) return scope
    const own = new Map(scope)
    const said: string[] = []
    for (const s of w.state) {
      let field: Node | undefined
      if (s.follows !== undefined)
        walk(w, x => {
          if (x.id === s.follows && /^[a-z0-9.~]+$/.test(x.id)) field = x
        })
      own.set(s.name, { s, ...(field && { field }) })
      if (!field) continue
      follow.followed.add(field.id)
      said.push(`${s.name}:${field.id}:${valuesOf(s).join('.')}`)
    }
    if (said.length) follow.holds.set(w.id, said.join(' '))
    return own
  }
  const visit = (
    w: Node,
    above: ReadonlyMap<string, Held>,
    hidden: boolean,
  ): Node => {
    const scope = w === site ? above : holding(w, above)
    const at = new Map<string, string>()
    const rows: Row[] = []
    const when = w.style?.when ?? []
    const heldBy = (state: string) =>
      siteStateOk(state) ? undefined : scope.get(state)
    const sets = (k: 'disabled' | 'current') =>
      when.some(x => x.props?.[k] !== undefined)
    const [d, c] = [sets('disabled'), sets('current')]
    const o =
      when.some(x => x.decl?.hidden !== undefined && heldBy(x.state)?.field) ||
      rowHides(w)
    if (d || c || o)
      rows.push([
        '',
        '',
        {
          ...(d && { d: w.props?.disabled === true ? 1 : 0 }),
          ...(c && { c: w.props?.current === true ? 1 : 0 }),
          ...(o && { o: w.style?.base?.hidden === true ? 1 : 0 }),
        },
      ])
    /** What the attribute of a state or a site value is called, and what it starts as. */
    const read = (state: string): [string, string] => {
      const value = siteStateOk(state)
        ? values.find(v => v.name === state.slice(5))
        : undefined
      return siteStateOk(state)
        ? [
            `v-${state.slice(5)}`,
            value?.secret ? 'unset' : String(value?.initial),
          ]
        : [`s-${state}`, scope.get(state)?.s.initial ?? 'loading']
    }
    for (const { act, when: x } of offers(w)) {
      const [name, start] = read(x.state)
      follow.acts.set(w.id, [
        ...(follow.acts.get(w.id) ?? []),
        [name, String(x.is), {}, act],
      ])
      if (start !== x.is) follow.held.add(act)
    }
    const now: Record<string, 0 | 1> = { ...rows[0]?.[2] }
    // `disabled` that waits for a field to be right is the script's alone to write, or with scripts off nothing would ever be sent
    let late = false
    for (const [i, x] of when.entries()) {
      // a layer on a field of the row was decided as the row was built; in a template the rows script says it, on the block itself
      const ofRow = itemStateOk(x.state)
      if (ofRow && w.rowLayers && !w.rowLayers.includes(i)) continue
      const held = heldBy(x.state)
      if (held?.field && followedAs(held.field) !== 'right')
        at.set(
          `${x.state}=${x.is}`,
          holderAt(held as Held & { field: Node }, String(x.is)),
        )
      const to: Record<string, 0 | 1> = {
        ...(x.props?.disabled !== undefined && { d: x.props.disabled ? 1 : 0 }),
        ...(x.props?.current !== undefined && { c: x.props.current ? 1 : 0 }),
        ...(o && x.decl?.hidden !== undefined && { o: x.decl.hidden ? 1 : 0 }),
      }
      if (!Object.keys(to).length) continue
      const is = ofRow ? (w.rowLayers ? '' : 'true') : String(x.is)
      // no name: it holds always
      const [name, start] = ofRow
        ? [w.rowLayers ? '' : `s-_${i}`, '']
        : read(x.state)
      rows.push([name, is, to])
      late ||= 'd' in to && !!held?.field && followedAs(held.field) === 'right'
      if (start === is) Object.assign(now, to)
    }
    if (at.size) follow.at.set(w.id, at)
    if (rows.length) follow.tables.set(w.id, rows)
    const inside = hidden || o
    if (inside && w.kind === 'field') follow.asked.add(w.id)
    const children = w.children?.map(x => visit(x, scope, inside))
    const same = !children || children.every((x, i) => x === w.children![i])
    if (same && !d && !c) return w
    return {
      ...w,
      ...(children && { children }),
      ...((d || c) && {
        props: {
          ...w.props,
          ...(d && { disabled: !late && now.d === 1 }),
          ...(c && { current: now.c === 1 }),
        },
      }),
    }
  }
  return {
    tree: visit(shell, site ? holding(site, new Map()) : new Map(), false),
    follow,
  }
}
