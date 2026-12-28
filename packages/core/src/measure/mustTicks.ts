import type { Node, SiteDocument } from '../document/index.ts'
import { inLanguage, langOf } from '../document/languages.ts'
import { isRequired } from '../document/required.ts'
import type { Registry } from '../registry/index.ts'
import { asksTick } from '../validate/consent.ts'
import { unrollEnv, unrollInstances } from '../validate/unroll.ts'

/** Whether a visitor has to tick a field: always, unless a state disables it, or not. */
type Must = 2 | 1 | 0
type Field = {
  must: Must
  /** What tells it from the other fields when a piece or a copy gives it another id. */
  words: string
  /** Whether a person allowed it to be taken away. */
  released: boolean
}
type Fields = Map<string, Field>

/** A disabled field, and one in a form the browser does not check, asks for nothing. */
const mustOf = (w: Node, form: Node | undefined): Must => {
  if (!asksTick(w) || form?.props?.validate === 'server') return 0
  const off = w.props?.disabled === true
  if (w.style?.when?.some(x => x.props?.disabled === !off)) return 1
  return off ? 0 : 2
}

/** The fields of a site as its pages draw them. Each tree is read once: a page's own, and the header and footer once for each language. */
function fieldsOf(doc: SiteDocument, registry: Registry) {
  const env = unrollEnv(doc, registry.kinds(), registry.styles())
  const pieces = new Map(doc.components.map(c => [c.id, c.root]))
  const asked = new Map<string, boolean>()
  /** Whether a tree can draw a field: only then is it worth unrolling. */
  const holds = (n: Node): boolean => {
    if (n.kind === 'field') return true
    const id = n.kind === 'instance' ? n.component : undefined
    const root = id === undefined ? undefined : pieces.get(id)
    if (id !== undefined && root && !asked.has(id)) {
      asked.set(id, false)
      asked.set(id, holds(root))
    }
    return (
      (id !== undefined && asked.get(id) === true) || !!n.children?.some(holds)
    )
  }
  const read = (roots: Node[]): Fields => {
    const out: Fields = new Map()
    const go = (w: Node, form?: Node): void => {
      if (w.kind === 'field')
        out.set(w.id, {
          must: mustOf(w, form),
          words: JSON.stringify([w.props?.label, w.props?.name]),
          released: !isRequired(w, form),
        })
      w.children?.forEach(c => go(c, w.kind === 'form' ? w : form))
    }
    for (const root of roots)
      if (holds(root)) go(unrollInstances(root, doc.components, env))
    return out
  }
  const chrome = new Map<string | undefined, Fields>()
  return {
    pages: new Map(
      doc.pages.map(p => [p.id, { own: read([p.root]), lang: langOf(doc, p) }]),
    ),
    /** The header and the footer in `lang`, or as they are written. */
    chrome: (lang?: string): Fields => {
      let hit = chrome.get(lang)
      if (!hit) {
        const d = lang === undefined ? doc : inLanguage(doc, lang)
        chrome.set(lang, (hit = read([d.header, d.footer])))
      }
      return hit
    },
  }
}

/** Whether a site holds a field anywhere. */
export const hasField = (doc: SiteDocument): boolean => {
  const go = (n: Node): boolean => n.kind === 'field' || !!n.children?.some(go)
  return [
    ...doc.pages.map(p => p.root),
    doc.header,
    doc.footer,
    ...doc.components.map(c => c.root),
  ].some(go)
}

const list = (names: Iterable<string>) => {
  const all = [...names].map(n => `"${n}"`)
  return `${all.slice(0, 3).join(', ')}${all.length > 3 ? ` and ${all.length - 3} more` : ''}`
}

/**
 * The boxes a visitor had to tick in `before` and need not in `after`, each told once: "I agree" made optional, disabled, or put in a form
 * the browser does not check, by whatever wrote it. Every page is compared as it is drawn, in its own language, since a piece, a look or a
 * language changes pages that no operation names. A box whose id is gone is looked for by its label and name among the new fields of the
 * page; one that is not found is counted, which can be a false alarm and is never silence. A box a person let go (`"required": false`) and
 * that is taken away without a new field beside it is not told.
 */
export function lostTicks(
  before: SiteDocument,
  after: SiteDocument,
  registry: Registry,
): { nodeId?: string; message: string }[] {
  if (!hasField(before) || !hasField(after)) return []
  const was = fieldsOf(before, registry)
  const now = fieldsOf(after, registry)
  const spoken = new Set([...was.pages.values()].map(p => p.lang))
  /** Where each field of a page's own tree is now: one that moved to another page is no new one. */
  const placed = new Map([...now.pages.values()].flatMap(p => [...p.own]))
  type Told = { state: boolean; lost: Set<string>; kept: Set<string> }
  const told = new Map<string, Told>()
  const counts = new Map<string, string[]>()
  for (const [page, { own, lang }] of now.pages) {
    const old = was.pages.get(page)
    // a new page has the header of its language, whose changes were told where a page of it was there already
    if (!old && spoken.has(lang)) continue
    const had: Fields = new Map([...(old?.own ?? []), ...was.chrome(old?.lang)])
    const has: Fields = new Map([...own, ...now.chrome(lang)])
    const fresh = [...has].filter(([id]) => !had.has(id))
    const some = fresh.length > 0
    let all = 0
    let kept = 0
    let missing = false
    for (const [id, box] of had) {
      if (!box.must) continue
      all++
      let to = id
      let here = has.get(id) ?? placed.get(id)
      if (!here) {
        const i = fresh.findIndex(([, f]) => f.words === box.words)
        if (i >= 0) [[to, here]] = fresh.splice(i, 1) as [[string, Field]]
      }
      if (!here) {
        if (box.released && !some) all--
        else missing = true
        continue
      }
      const less = here.must < box.must
      if (!less) kept++
      const t = told.get(to) ?? {
        state: here.must === 1,
        lost: new Set(),
        kept: new Set(),
      }
      told.set(to, t)
      ;(less ? t.lost : t.kept).add(lang)
    }
    if (missing) {
      const key = `${all} ${all === 1 ? 'box' : 'boxes'} a visitor must tick and ${kept ? `has ${kept}` : 'has none'} now.`
      counts.set(key, [...(counts.get(key) ?? []), page])
    }
  }
  // a piece can hold the box on hundreds of pages, each with an id of its own: one sentence for all
  const lost = new Map<string, string[]>()
  for (const [id, t] of told)
    if (t.lost.size) {
      const end = `${t.state ? 'now a state can disable it' : 'the new one is not'}.${t.kept.size ? ` That is on the pages in ${list(t.lost)}.` : ''}`
      lost.set(end, [...(lost.get(end) ?? []), id])
    }
  return [
    ...[...lost].map(([end, ids]) => ({
      nodeId: ids[0]!,
      message: `${list(ids)}: ${ids.length > 1 ? 'Each' : 'It'} was a box a visitor had to tick, and ${end}`,
    })),
    ...[...counts].map(([said, pages]) => ({
      message: `${pages.length > 1 ? `Pages ${list(pages)} each` : `Page ${list(pages)}`} had ${said}`,
    })),
  ]
}
