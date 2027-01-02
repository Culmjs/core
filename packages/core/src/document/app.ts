import { asDrawn, chromeRoots } from './languages.ts'
import type { Node, Page, Ref, Run, SiteDocument } from './types.ts'
import { handDown, handed } from './components.ts'
import { UNSAFE_FIELDS, isObj } from './rules.ts'
import { walk } from './tree.ts'

/** A web service the site's pages may call. `reports` marks the one that also receives policy violation reports. */
export type Backend = { name: string; url: string; reports?: true }

/** The most backends a site declares. */
export const MAX_BACKENDS = 8
/** The most origins `origins.img` lists. */
export const MAX_ORIGINS = 16

/** The most grants a site declares. */
export const MAX_GRANTS = 64

/** The most values, and the most live sources, a site declares. */
export const MAX_VALUES = 32
export const MAX_LIVE_SOURCES = 32
/** The shortest `every`, in seconds. */
export const MIN_EVERY = 5

/** A name of a value, a live source or a field `key`: a lower-case letter, then up to 31 letters or digits. The three words that reach a prototype are refused. */
export const NAME_RE = /^[a-z][a-zA-Z0-9]{0,31}$/
export const nameOk = (v: unknown): v is string =>
  typeof v === 'string' &&
  NAME_RE.test(v) &&
  v !== '__proto__' &&
  v !== 'constructor' &&
  v !== 'prototype'
/** `site.<name>`: the state a `when` layer reads to follow a site value. */
export const siteStateOk = (v: unknown): v is string =>
  typeof v === 'string' && v.startsWith('site.') && nameOk(v.slice(5))

/** `item.<field>`: the state a `when` layer reads to follow a field of the row the block is in. */
export const itemStateOk = (v: unknown): v is string =>
  typeof v === 'string' &&
  v.length > 5 &&
  v.length <= 105 &&
  v.startsWith('item.') &&
  !UNSAFE_FIELDS.includes(v.slice(5))

/** A value that outlives a page view: it lives as long as the view, the tab, or across visits. `secret` is sent as `Authorization: Bearer <value>` to that one backend and to nothing else. */
export type SiteValue = {
  name: string
  type: 'text' | 'number' | 'boolean'
  initial: string | number | boolean
  keep: 'view' | 'tab' | 'visits'
  secret?: { backend: string }
  /** The name of the part of the page's address that gives the value: `n` for `/track?n=12`. */
  query?: string
  /** A regular expression the whole text from the address must match. */
  pattern?: string
}
/** A request a page may make: a path under a declared backend. */
export type LiveSource = {
  name: string
  backend: string
  path: string
  method?: 'GET' | 'POST'
  cookies?: true
}
/** A framed island may read this live source, through the page, and nothing else. A person's decision: an agent cannot change it. */
export type Grant = { island: string; source: string }
/** What happens with an answer: keep a field in a value, clear a value, set a state, or go to a page. */
export type Reply = (
  | { store: string; field: string }
  // a whole record at once: the name of each value, and the field of the answer it keeps
  | { store: Record<string, string>; field?: never }
  | { clear: string }
  | { show: string; is: string }
  | { close: true }
  | { goTo: string }
) & {
  /** In `else` only: runs for this status alone; 0 is no answer, or one that cannot be read. */
  status?: number
}
/** One thing a request sends: a value, a form field read at send time, or a fixed text. */
export type Sent =
  { value: string } | { field: string } | { text: string | number | boolean }
/** The replies of a list with each `store` map written out as `{ store, field }` entries, which is what the live script reads. */
export const flatReplies = (list: readonly unknown[]): unknown[] =>
  list.flatMap(r =>
    isObj(r) && isObj(r.store)
      ? Object.keys(r.store)
          .sort()
          .map(store => ({
            store,
            field: (r.store as Record<string, unknown>)[store],
          }))
      : [r],
  )
export type Live = {
  source: string
  load: 'view' | 'enter-view' | 'trigger' | 'submit' | { every: number }
  send?: Record<string, Sent>
  rows?: string
  then?: Reply[]
  else?: Reply[]
}

/**
 * Whether the site takes a sign-in: it declares a secret value, or the page (with the header and footer around it) holds a field with
 * `input: 'password'`. With no page, any page counts. A component a tree uses counts as part of it.
 */
export function hasSignIn(doc: SiteDocument, page?: Page): boolean {
  const drawn = page && asDrawn(doc, page)
  return holdsSignIn(
    doc,
    drawn
      ? [page.root, drawn.header, drawn.footer]
      : [...doc.pages.map(p => p.root), ...chromeRoots(doc)],
  )
}

/** `hasSignIn` of the trees given. A surface asks this one: its header and footer are empty, so its client leaves the languages out. */
export function holdsSignIn(doc: SiteDocument, roots: Node[]): boolean {
  if (doc.values?.some(v => v.secret !== undefined)) return true
  const seen = new Set<string>()
  const setsPassword = (patches: unknown): boolean =>
    isObj(patches) &&
    Object.values(patches).some(
      o => isObj(o) && isObj(o.props) && o.props.input === 'password',
    )
  const holds = (root: Node, given = (n: Node) => n): boolean => {
    let hit = false
    walk(root, n => {
      if (hit) return
      if (n.kind === 'field' && n.props?.input === 'password') hit = true
      else if (n.kind === 'instance') {
        if (setsPassword(n.overrides)) {
          hit = true
          return
        }
        if (typeof n.component !== 'string') return
        const c = doc.components.find(k => k.id === n.component)
        if (!c) return
        const use = given(n)
        const set = isObj(use.set) ? use.set : {}
        const choices: Record<string, unknown> = {}
        for (const p of Array.isArray(c.props) ? c.props : []) {
          if (!isObj(p) || p.type !== 'choice' || typeof p.key !== 'string')
            continue
          const given = Object.hasOwn(set, p.key) ? set[p.key] : undefined
          choices[p.key] =
            typeof given === 'string' &&
            Array.isArray(p.options) &&
            p.options.includes(given)
              ? given
              : (p.default ?? p.options?.[0])
        }
        for (const v of Array.isArray(c.variants) ? c.variants : []) {
          if (
            isObj(v) &&
            isObj(v.when) &&
            Object.entries(v.when).every(([k, val]) => choices[k] === val) &&
            setsPassword(v.patch)
          ) {
            hit = true
            return
          }
        }
        // a component is read again for each set of picks it hands to the uses inside it
        const down = handDown(c, set)
        const key = c.id + (down.size ? JSON.stringify([...down]) : '')
        if (!seen.has(key)) {
          seen.add(key)
          hit = holds(c.root, x => handed(c, set, x))
        }
      }
    })
    return hit
  }
  return roots.some(r => holds(r))
}

/** What the triggers of a node set from a field of the row. */
const fromRow = (w: Node): Ref[] =>
  (Array.isArray(w.on) ? w.on : []).flatMap(t =>
    isObj(t?.do) && 'to' in t.do && isObj(t.do.to) ? [t.do.to as Ref] : [],
  )
export const setsFromRow = (w: Node): boolean => fromRow(w).length > 0

/** Every reference of one node (not of its children) to a field of a row: its bindings, its runs, its `when` layers and what a click sets from the row. */
export function itemRefs(w: Node): Ref[] {
  const runs = Array.isArray(w.props?.runs) ? (w.props.runs as Run[]) : []
  return [
    ...Object.values(isObj(w.bind) ? w.bind : {}),
    ...runs.flatMap(r => (isObj(r) ? [r.bind, r.bindHref] : [])),
    ...(Array.isArray(w.style?.when) ? w.style.when : []).flatMap(x =>
      itemStateOk(x?.state)
        ? [{ from: 'item' as const, field: x.state.slice(5) }]
        : [],
    ),
    ...fromRow(w),
  ].filter((r): r is Ref => isObj(r) && r.from === 'item')
}

/** Whether a field does something with no form around it: a `change` trigger on a site, an `action` on a surface. */
export const usedAlone = (w: Node): boolean =>
  w.action !== undefined ||
  (Array.isArray(w.on) && w.on.some(t => isObj(t) && t.on === 'change'))
