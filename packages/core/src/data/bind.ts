import {
  MAX_NODES,
  walk,
  type Component,
  type FontRef,
  type KindSpec,
  type Node,
  type Ref,
  type Run,
  type SiteStyles,
  type SiteValue,
} from '../document/index.ts'
import { itemStateOk } from '../document/app.ts'
import {
  UNSAFE_FIELDS,
  isObj,
  rowValue,
  VALUE_WORD_MAX,
} from '../document/rules.ts'
import { searchOf, type Search } from '../document/search.ts'
import { retarget, templateIndex } from '../document/tree.ts'
import { tagLost, tagWords } from '../document/listTools.ts'
import { keyHex } from '../registry/dataSource.ts'
import type { DataSource, Row } from '../registry/index.ts'
import {
  DEPTH_GUARD,
  unrollInstances,
  type Budget,
} from '../validate/unroll.ts'
import { readRef, rowsOf, textOf, type Data } from './query.ts'

export { unrollInstances }

/** The rows of a search list before anything is typed, and what its template holds in place of each field. */
type SearchParts = { rows: (s: Search) => Row[]; slots: Row }

// ponytail: `isObj` refuses arrays; expand has always taken an array in these places as an object whose keys are its indexes (unvalidated input only), so the sites that read keys or spread keep `|| Array.isArray`.

/** A bound value as a setting: a string, a finite number or a boolean as it is; anything else is an empty text. */
const scalar = (v: unknown): string | number | boolean =>
  typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))
    ? v
    : textOf(v)

/** A show condition is false at a missing value, null, '', false, 0 and []; any other value shows. One rule for item, site and value references. */
const hidden = (v: unknown) =>
  v == null ||
  v === '' ||
  v === false ||
  v === 0 ||
  (Array.isArray(v) && v.length === 0)

function suffix(w: Node, token: string) {
  const inside = new Set<string>()
  walk(w, x => void inside.add(x.id))
  // A button that opens a layer in the same copy follows it to the copy's new id.
  walk(w, x => {
    const o = x.props?.opens
    if (typeof o === 'string' && inside.has(o)) x.props!.opens = `${o}~${token}`
  })
  const renamed = new Map([...inside].map(id => [id, `${id}~${token}`]))
  walk(w, x => retarget(x, renamed))
  walk(w, x => void (x.id = `${x.id}~${token}`))
  return w
}

/** Whether a field of a row is `is`, or for a list holds it: what a repeat's filter and a `when` layer on a row compare. */
const fieldIs = (v: unknown, is: unknown) =>
  Array.isArray(v) ? v.includes(is) : v === is

/** `type` is the type the field had no value of; without it the field is too long. */
type Unset = { id: string; field: string; rows: number; type?: string }

type Pass = {
  data: Data
  order?: (s: string) => string
  values: Record<string, unknown>
  /** The initial of each site value that is not a secret, by name. */
  app: Record<string, unknown>
  /** Published pages: a live list keeps one row template, with its item references as marks. */
  lower: boolean
  /** Inside a live list's row template: an item reference has no row to read. */
  row: boolean
  /** The enclosing rows, innermost first. */
  items: readonly Row[]
  /** The registry's sources by name: one that declares a key names its copies by it. */
  sources?: ReadonlyMap<string, DataSource>
  seen: Budget
  search?: SearchParts
  /** Bound tags that lost a word, by node id. */
  lost: Map<string, Set<string>>
  /** The type of each site value, by name. */
  types: ReadonlyMap<string, string>
  /** Fields a click cannot set its site value from, with in how many rows and why, by node id, field and reason. */
  unset: Map<string, Unset>
}

/** Whether a reference reads the row a live list's script fills. */
const fromLiveRow = (c: Pass, r: Ref | undefined) =>
  c.row && r?.from === 'item' && !r.outer
/** A reference as the rows at hand answer it: a live list's own row is not among them. */
const held = (c: Pass, r: Ref | undefined): Ref | undefined =>
  c.row && r?.from === 'item' && r.outer ? { ...r, outer: r.outer - 1 } : r

function node(w: Node, c: Pass, depth: number): Node | null {
  if (depth > DEPTH_GUARD) return ((c.seen.over = true), null)
  // a sheet: the page's script fills it as it does a live row, and the editor draws it with the first row of its source
  if (typeof w.each === 'string')
    c = c.lower
      ? { ...c, row: true }
      : { ...c, items: [c.data.rows[w.each]?.[0] ?? {}, ...c.items] }
  const scope = {
    items: c.items,
    values: c.values,
    app: c.app,
    order: c.order,
  }
  // `showIf` and `showIfAny` together read as "or": the node goes when every one of those fields is empty.
  const conds = [w.showIf, ...(Array.isArray(w.showIfAny) ? w.showIfAny : [])]
    .filter((r): r is Ref => isObj(r) || Array.isArray(r))
    // a template has no row: a condition on one is the script's to judge for each
    .filter(r => !fromLiveRow(c, r))
  if (
    c.seen.over ||
    (conds.length && conds.every(r => hidden(readRef(held(c, r), scope))))
  )
    return null
  // Count each node as it is built, so nested repeats cannot grow past the limit before it is noticed.
  if (++c.seen.n > MAX_NODES) return ((c.seen.over = true), null)
  const out: Node = { ...w }
  delete out.repeat
  delete out.bind
  delete out.showIf
  delete out.showIfAny
  if (w.props) out.props = structuredClone(w.props)
  let off = false
  // Internal targets are renamed per copy, so each copy owns its programs.
  if (w.on) {
    out.on = structuredClone(w.on)
    // a site value set from the row: written as this row's own word, and kept as a reference in a template
    for (const t of Array.isArray(out.on) ? out.on : []) {
      const d = isObj(t) ? (t.do as { value?: unknown; to?: unknown }) : null
      if (isObj(d) && 'value' in d && isObj(d.to)) {
        const r = d.to as Ref
        if (fromLiveRow(c, r)) continue
        const type = c.types.get(String(d.value)) ?? 'text'
        const v = rowValue(type, readRef(held(c, r), scope))
        d.to = v
        if (v !== undefined && String(v).length <= VALUE_WORD_MAX) {
          if (c.lower && t.on === 'click')
            (out.rowSets ??= []).push(String(d.value))
          continue
        }
        const id = w.id.split('~')[0]!
        const key = `${id} ${r.field} ${v === undefined}`
        c.unset.set(key, {
          id,
          field: r.field,
          rows: (c.unset.get(key)?.rows ?? 0) + 1,
          ...(v === undefined && { type }),
        })
        // a cut word could be another row's; and with only the value left out, a load of the same click would send the row chosen before
        out.on = out.on.filter(x => x.on !== t.on)
        off = t.on === 'click' && w.kind === 'button'
        break
      }
    }
  }
  if (w.motion) out.motion = structuredClone(w.motion)
  if (isObj(w.bind) || Array.isArray(w.bind))
    for (const [k, ref] of Object.entries(w.bind)) {
      if (UNSAFE_FIELDS.includes(k) || k === 'runs') continue
      // a row template keeps the reference: the page's script fills the row
      if (fromLiveRow(c, ref)) {
        ;(out.bind ??= {})[k] = ref
        // a label or summary that comes from data is never a sample, whatever mark the stored node carries
        if ((k === 'label' || k === 'summary') && out.props?.sample === true)
          out.props.sample = false
        continue
      }
      const v = readRef(held(c, ref), scope)
      if (w.kind === 'field' && (k === 'value' || k === 'checked')) {
        const p = (out.props ??= {})
        // the page's follow part keeps the control at the site value
        if (ref?.from === 'value') (out.bind ??= {})[k] = ref
        // only the visitor ticks a box that asks for consent
        if (k === 'checked') p.checked = v === true && p.required !== true
        else if (p.input !== 'range') p.value = textOf(v)
        else if (Number.isFinite(v)) p.value = v as number
        continue
      }
      if (k === 'link') {
        const url = textOf(v)
        if (url || !out.props?.link) (out.props ??= {})[k] = { url } as never
      } else if (k === 'tag') {
        for (const x of tagLost(v)) {
          const id = w.id.split('~')[0]!
          if (!c.lost.has(id)) c.lost.set(id, new Set())
          c.lost.get(id)!.add(x)
        }
        ;(out.props ??= {}).tag = tagWords(v)
      } else
        (out.props ??= {})[k] = (
          k === 'tip' || w.kind === 'shape' ? textOf(v) : scalar(v)
        ) as never
      // a label or summary that comes from data is never a sample, whatever mark the stored node carries
      if ((k === 'label' || k === 'summary') && out.props?.sample === true)
        out.props.sample = false
    }
  // after the bound settings: one that is false does not switch it on again
  if (off) {
    ;(out.props ??= {}).disabled = true
    // a link has no disabled state: followed without the value, it would open a page that names the row pressed before
    delete out.props.link
    delete out.bind?.link
    delete out.rowSets
    // nor does a `when` entry switch it on
    if (out.style?.when)
      out.style = {
        ...out.style,
        when: out.style.when.map(x =>
          x.props ? { ...x, props: { ...x.props, disabled: undefined } } : x,
        ),
      }
  }
  // which `when` layers on a field of the row hold; in a template the page's script says it for each row
  const when = Array.isArray(w.style?.when) ? w.style.when : []
  if (!c.row && when.some(x => itemStateOk(x?.state)))
    out.rowLayers = when.flatMap((x, i) =>
      itemStateOk(x?.state) &&
      fieldIs(readRef({ from: 'item', field: x.state.slice(5) }, scope), x.is)
        ? [i]
        : [],
    )
  // A text with a connected value is data, whatever mark it carries.
  if (
    out.props?.sample === true &&
    Array.isArray(out.props.runs) &&
    (out.props.runs as Run[]).some(r => isObj(r) && (r.bind || r.bindHref))
  )
    out.props.sample = false
  if (out.props && Array.isArray(out.props.runs))
    out.props.runs = (out.props.runs as Run[]).map(run => {
      if (!(isObj(run) || Array.isArray(run))) return run
      const { bind: b, bindHref: bh, ...rest } = run
      const r: Run = rest
      // a count is written when the whole page is known (compile/rows.ts)
      if (b?.from === 'list') {
        r.bind = b
        r.fromData = true
      } else if (b) {
        r.text = fromLiveRow(c, b) ? '' : textOf(readRef(held(c, b), scope))
        r.fromData = true
        // published pages keep the reference as a mark: a row's field, or a site value, which the page's script writes
        if (c.lower && (b.from === 'value' || fromLiveRow(c, b))) r.bind = b
      }
      if (bh) {
        if (fromLiveRow(c, bh)) r.bindHref = bh
        else {
          const url = readRef(held(c, bh), scope)
          if (typeof url === 'string' && url) r.link = { url }
        }
      }
      return r
    })
  const kids = Array.isArray(w.children) ? w.children : []
  const build = (list: Node[]) =>
    list.map(k => node(k, c, depth + 1)).filter((k): k is Node => !!k)
  const repeat = w.repeat
  const search = searchOf(w)
  if (search && kids[0]) {
    const copy = (row: Row, token: string) => {
      const k = node(kids[0]!, { ...c, items: [row, ...c.items] }, depth + 1)
      return k ? [suffix(k, token)] : []
    }
    out.children = (c.search?.rows(search) ?? []).flatMap((r, i) =>
      copy(r, String(i)),
    )
    // the row the page's script copies for each hit, last as a live list's is
    if (c.lower && c.search) out.children.push(...copy(c.search.slots, 'q'))
    return out
  }
  if (!repeat) {
    if (Array.isArray(w.children)) out.children = build(kids)
    return out
  }
  if (repeat.marker && out.props?.marker === undefined)
    (out.props ??= {}).marker = repeat.marker
  // A table repeats its last row and keeps earlier rows as headers; otherwise the first child repeats.
  const at = templateIndex(w)
  const tpl = kids[at]
  const all: NonNullable<Node['repeated']> = { count: 0 }
  // with groups the order is of the rows in each
  if (repeat.sort && !repeat.group) all.sort = repeat.sort
  out.repeated = all
  out.children = build(kids.slice(0, at))
  if (tpl && c.lower && w.live) {
    // A live list: the script fetches the rows, so the page keeps one template (the last child) and no row.
    const copy = node(tpl, { ...c, row: true }, depth + 1)
    if (copy) {
      out.repeat = repeat
      out.children.push(copy)
    }
    return out
  }
  if (tpl) {
    const source =
      typeof repeat.source === 'string'
        ? Object.hasOwn(c.data.rows, repeat.source)
          ? c.data.rows[repeat.source]
          : []
        : readRef(repeat.source, scope)
    const rows = rowsOf(source as unknown[], repeat, scope)
    // Only a top-level, ungrouped repeat over a keyed source: elsewhere a row has no key of its own.
    const key =
      !c.row &&
      !c.items.length &&
      !repeat.group &&
      typeof repeat.source === 'string'
        ? c.sources?.get(repeat.source)?.key
        : undefined
    // One bounded copy at a time; the multiplied template list is never built.
    for (let n = 0; n < rows.length && !c.seen.over; n++) {
      if (c.seen.n >= MAX_NODES) {
        c.seen.over = true
        break
      }
      const copy = node(tpl, { ...c, items: [rows[n], ...c.items] }, depth + 1)
      if (!copy) continue
      all.count++
      const row = rows[n]
      if (c.lower)
        copy.rowOf = {
          row,
          ...(typeof repeat.source === 'string' && !repeat.group
            ? { source: repeat.source }
            : {}),
        }
      const hex = key && Object.hasOwn(row, key) ? keyHex(row[key]) : undefined
      // a missing or unusable key keeps its position; distinct keys are `checkRows(…, true)`'s to ensure, before this
      out.children.push(suffix(copy, hex === undefined ? String(n) : `k${hex}`))
    }
  }
  return out
}

/**
 * Contract: `root` and `ctx.components` have passed `validateSite`; behaviour on other input is undefined, except that a missing
 * component and a component cycle expand to nothing and that recursion is bounded: no input overflows the stack, and nesting past
 * `DEPTH_GUARD` stops with `over: true`. `ctx.kinds` are the registry's plug-in kinds.
 *
 * Unrolls instances, drops nodes whose `showIf` fields are empty, writes bound values into props and runs, and repeats list and table
 * templates over the caller's rows (ids of copies take `~n`, or `~k` and the row key in hex for a top-level, ungrouped repeat over a
 * source in `ctx.sources` that declares a key). Stops adding nodes at `MAX_NODES` and says so in `over`.
 * Rows come from `data.rows`, and a `site` reference reads `data.values` by its whole dotted name.
 */
export function expand(
  root: Node,
  ctx: {
    kinds?: ReadonlyMap<string, KindSpec>
    data: Data
    components: Component[]
    fonts: FontRef[]
    styles: SiteStyles
    /** The site's values: a `value` reference reads the initial of one that is not a secret. */
    values?: readonly SiteValue[]
    /** Published pages: a live list keeps a row template in place of rows. */
    lower?: boolean
    /** A surface passes the registry's sources; without them every copy is named by position. */
    sources?: ReadonlyMap<string, DataSource>
    /** None without it: a surface has no search list. */
    search?: SearchParts
    /** The row a page is made from: what an item reference outside every list reads. */
    row?: Row
    /** `sortKey` of the page's language; a surface passes none. */
    order?: (s: string) => string
  },
): {
  tree: Node
  count: number
  depth: number
  over: boolean
  lostTags: { id: string; words: string[] }[]
  unset: Unset[]
} {
  const lost = new Map<string, Set<string>>()
  const unset: Pass['unset'] = new Map()
  const seen: Budget = { n: 0, over: false }
  const unroll: Budget = { n: 0, over: false }
  const unrolled = unrollInstances(
    root,
    ctx.components,
    { fonts: ctx.fonts, styles: ctx.styles, kinds: ctx.kinds },
    unroll,
  )
  const top: Node = { ...unrolled }
  delete top.showIf
  delete top.showIfAny
  const tree = node(
    top,
    {
      data: ctx.data,
      order: ctx.order,
      values: ctx.data.values ?? {},
      app: Object.fromEntries(
        (ctx.values ?? []).flatMap(v =>
          v.secret ? [] : [[v.name, v.initial]],
        ),
      ),
      lower: ctx.lower === true,
      row: false,
      items: ctx.row ? [ctx.row] : [],
      sources: ctx.sources,
      search: ctx.search,
      seen,
      lost,
      types: new Map((ctx.values ?? []).map(v => [v.name, v.type])),
      unset,
    },
    1,
  )!
  seen.over ||= unroll.over
  let count = 0
  let depth = 0
  walk(tree, (_w, _p, d) => {
    count++
    depth = Math.max(depth, d + 1)
  })
  return {
    tree,
    count,
    depth,
    over: seen.over,
    lostTags: [...lost].map(([id, words]) => ({ id, words: [...words] })),
    unset: [...unset.values()],
  }
}
