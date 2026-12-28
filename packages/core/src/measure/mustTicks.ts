import { expand, pageSource, rowPages, type Data } from '../data/index.ts'
import type { Node, SiteDocument } from '../document/index.ts'
import { inLanguage, langOf } from '../document/languages.ts'
import { isRequired } from '../document/required.ts'
import { choices, shown } from '../document/rules.ts'
import type { Registry } from '../registry/index.ts'
import { asksTick } from '../validate/consent.ts'
import { unrollEnv, unrollInstances } from '../validate/unroll.ts'

/** A site at one moment. Without `data` it is compared as it is written: a list by its template, a page made from rows once. */
export type SiteAt = { doc: SiteDocument; data?: Data }

/** Whether a visitor has to tick a field: always, unless a state disables it, or not. */
type Must = 2 | 1 | 0
type Field = {
  must: Must
  label: string
  /** What tells it from the other fields when a piece or a copy gives it another id. */
  words: string
  /** Whether a person allowed it to be taken away. */
  released: boolean
  /** The header or the footer, for a field of one. */
  part?: string
  /** The form it is sent with, by its id in the document: the forms of a list's rows are one. */
  form?: string
}
type Fields = Map<string, Field>
/** The fields of a tree, and its forms in their order: one that lost all its fields is still there. */
type Tree = { fields: Fields; forms: Set<string> }

/** An id without the rows its copies were made for. */
const template = (id: string) => id.replace(/~[^.]*/g, '')

/** A field in a form the browser does not check asks for nothing, nor does a disabled one, unless a state enables it. */
const mustOf = (w: Node, form: Node | undefined): Must => {
  if (!asksTick(w) || form?.props?.validate === 'server') return 0
  const off = w.props?.disabled === true
  if (w.style?.when?.some(x => x.props?.disabled === !off)) return 1
  return off ? 0 : 2
}

const both = (a: Tree | undefined, b: Tree): Tree => ({
  fields: new Map([...(a?.fields ?? []), ...b.fields]),
  forms: new Set([...(a?.forms ?? []), ...b.forms]),
})

/** The fields of a site as its pages draw them. Each tree is read once: a page's own, and the header and footer once for each language. */
function fieldsOf({ doc, data }: SiteAt, registry: Registry) {
  const kinds = registry.kinds()
  const env = unrollEnv(doc, kinds, registry.styles())
  const pieces = new Map(doc.components.map(c => [c.id, c.root]))
  const asked = new Map<string, boolean>()
  /** Whether a tree can draw a form: only then is it worth unrolling. */
  const holds = (n: Node): boolean => {
    if (n.kind === 'field' || n.kind === 'form') return true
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
  /** `row` is the row a page is made from, and `end` what tells the ids of that page from those of the others. */
  const read = (
    root: Node,
    { row, end = '', part }: { row?: object; end?: string; part?: string } = {},
  ): Tree => {
    const out: Tree = { fields: new Map(), forms: new Set() }
    const go = (w: Node, form?: Node): void => {
      if (w.kind === 'form') out.forms.add(template(w.id))
      if (w.kind === 'field')
        out.fields.set(w.id + end, {
          must: mustOf(w, form),
          label: String(w.props?.label ?? ''),
          words: JSON.stringify([w.props?.label, w.props?.name]),
          released: !isRequired(w, form),
          part,
          form: form && template(form.id),
        })
      w.children?.forEach(c => go(c, w.kind === 'form' ? w : form))
    }
    if (holds(root))
      go(
        data
          ? expand(root, {
              kinds,
              data,
              components: doc.components,
              fonts: env.fonts,
              styles: env.styles,
              values: doc.values,
              lower: true,
              row: row as Record<string, unknown> | undefined,
            }).tree
          : unrollInstances(root, doc.components, env),
      )
    return out
  }
  const chrome = new Map<string | undefined, Tree>()
  // a page made from a row is the one at its address: a row put before its own changes its place, and no visitor's page
  const taken = new Map<string, number>()
  const pages = data
    ? rowPages(doc, data.rows).doc.pages.map(p => {
        if (!('row' in p)) return p
        const id = `${pageSource(p.id)}~${p.slug}`
        const n = taken.get(id) ?? 0
        taken.set(id, n + 1)
        // two rows with one address are refused by the build, and are two pages here, so neither hides the other's box
        return { ...p, id: n ? `${id}~${n}` : id }
      })
    : doc.pages
  return {
    pages: new Map(
      pages.map(p => [
        p.id,
        {
          own: read(p.root, {
            row: 'row' in p ? (p.row as object) : undefined,
            end: p.id.slice(pageSource(p.id).length),
          }),
          lang: langOf(doc, p),
          on: p.on,
        },
      ]),
    ),
    /** The header and the footer in `lang`, or as they are written. */
    chrome: (lang?: string): Tree => {
      let hit = chrome.get(lang)
      if (!hit) {
        const d = lang === undefined ? doc : inLanguage(doc, lang)
        hit = both(
          read(d.header, { part: 'header' }),
          read(d.footer, { part: 'footer' }),
        )
        chrome.set(lang, hit)
      }
      return hit
    },
  }
}

/** Whether a site holds a field anywhere. */
const hasField = (doc: SiteDocument): boolean => {
  const go = (n: Node): boolean => n.kind === 'field' || !!n.children?.some(go)
  return [
    ...doc.pages.map(p => p.root),
    doc.header,
    doc.footer,
    ...doc.components.map(c => c.root),
  ].some(go)
}

/** Whether `lostTicks` has to know the data for a write: `before` holds a field, and it or what is written draws something by a row or a value. */
export const drawsData = (before: SiteDocument, written: unknown): boolean =>
  hasField(before) &&
  /"(?:repeat|showIf|showIfAny|bind|each)":/.test(
    JSON.stringify([before, written]),
  )

/** Words of the site inside a sentence of a reply: one line, cut at 40 characters, with no quote that could end the name and go on as the reply. */
const name = (s: string) =>
  `"${shown(
    s
      .slice(0, 400)
      .replace(/\s+/g, ' ')
      .replace(/["\u201c-\u201f\u00ab\u00bb\uff02]/g, "'")
      .trim(),
  ).replace(/^(.{39}).{2,}$/su, '$1…')}"`
const list = (names: Iterable<string>) => {
  const all = [...names]
  return `${all.slice(0, 3).map(name).join(', ')}${all.length > 3 ? ` and ${all.length - 3} more` : ''}`
}
/** An id as the document has it: without the row a copy was made for. */
const written = (ids: Iterable<string>) =>
  new Set([...ids].map(id => id.split('~')[0]!))
const named = (label: string, ids: Iterable<string>) => {
  const all = written(ids)
  return `${label.trim() ? name(label) : 'a box without a label'} (${all.size > 1 ? 'ids' : 'id'} ${list(all)})`
}
const on = (pages: ReadonlySet<string>) =>
  `on ${pages.size > 1 ? 'pages' : 'page'} ${list(pages)}`

type Told = {
  label: string
  ids: Set<string>
  pages: Set<string>
  parts: Set<string>
  /** For a box that went to another form: the forms that are sent without it. */
  forms: Set<string>
  /** Only a state takes the tick away. */
  state: boolean
  lost: Set<string>
  kept: Set<string>
}
/** The old boxes of a page, those still to be ticked, and by label those not found. */
type Count = {
  all: Set<string>
  kept: Set<string>
  gone: Map<string, Set<string>>
}

/** How many boxes with these words have to be ticked to send a form. */
const asks = (t: Tree, form: string | undefined, words: string) =>
  [...t.fields.values()].filter(
    f => f.must && f.form === form && f.words === words,
  ).length

/**
 * What a form of `before` is in `after`: itself while it can be sent, else the new form with the most of its other fields. Undefined when it
 * is gone, or when a form was split so that it cannot be said which half it is.
 */
function heirs(
  before: Tree,
  after: Tree,
  known: ReadonlySet<string>,
  sent: ReadonlySet<string>,
) {
  const gone = [...before.forms].filter(f => !sent.has(f))
  const fresh = [...after.forms].filter(f => !known.has(f))
  const others = (t: Tree, form: string) =>
    [...t.fields].filter(([, f]) => f.form === form && !f.must)
  return (form: string | undefined): string | undefined => {
    if (form === undefined || sent.has(form)) return form
    const old = others(before, form)
    const like = fresh.map(
      f =>
        others(after, f).filter(([id, x]) =>
          old.some(([was, y]) => was === id || y.words === x.words),
        ).length,
    )
    const most = Math.max(0, ...like)
    if (!most) return undefined
    const best = fresh.filter((_, i) => like[i] === most)
    if (best.length === 1) return best[0]
    // forms that ask the same, each with a new id: they stand in their old order
    const nth = fresh[gone.indexOf(form)]!
    return gone.length > 1 && best.includes(nth) ? nth : undefined
  }
}

/** Adds what `now` lost of `was`: the boxes that need no tick by their id, and for each page how many are not found. */
function compare(
  was: ReturnType<typeof fieldsOf>,
  now: ReturnType<typeof fieldsOf>,
  told: Map<string, Told>,
  counts: Map<string, Count>,
) {
  const spoken = new Set([...was.pages.values()].map(p => p.lang))
  // a page that was taken away, or switched off, is compared last: what it held can be on another page now
  const left = [...was.pages].filter(
    ([id, p]) => !now.pages.has(id) || (p.on && !now.pages.get(id)!.on),
  )
  const off = new Set(left.map(([id]) => id))
  const live = [...now.pages].filter(
    ([id, p]) => !off.has(id) && (p.on || was.pages.has(id)),
  )
  /** Where each field of a page's own tree is now: one that moved to another page is no new one. */
  const placed: Fields = new Map(live.flatMap(([, p]) => [...p.own.fields]))
  const known = new Set(
    [...was.pages.values()].flatMap(p => [...p.own.fields.keys()]),
  )
  const loose = left.length
    ? [...placed].filter(([id]) => !known.has(id))
    : undefined
  /** The forms a visitor can still send, and those there were. */
  const sent = new Set(
    live.flatMap(([, p]) => [...p.own.forms, ...now.chrome(p.lang).forms]),
  )
  const forms = new Set(
    [...was.pages.values()].flatMap(p => [
      ...p.own.forms,
      ...was.chrome(p.lang).forms,
    ]),
  )
  const found = new Map<string, Count>()
  for (const [page, own, lang] of [
    ...live.map(([id, p]) => [id, p.own, p.lang] as const),
    ...left.map(([id, p]) => [id, undefined, p.lang] as const),
  ]) {
    const old = was.pages.get(page)
    // a new page has the header of its language, whose changes were told where a page of it was there already
    if (!old && spoken.has(lang)) continue
    const before = both(old?.own, was.chrome(old?.lang))
    const after = both(own, now.chrome(lang))
    const had = before.fields
    const has = after.fields
    const fresh = own ? [...has].filter(([id]) => !had.has(id)) : loose!
    const some = fresh.length > 0
    const at = pageSource(page)
    const count = found.get(at) ?? {
      all: new Set(),
      kept: new Set(),
      gone: new Map<string, Set<string>>(),
    }
    found.set(at, count)
    const heir = heirs(before, after, forms, sent)
    const partner = new Map<string, readonly [string, Field]>()
    // a new box in the same form first: two forms can ask for a tick in the same words
    for (const near of [true, false])
      for (const [id, box] of had) {
        if (!box.must || partner.has(id)) continue
        const same = has.get(id) ?? placed.get(id)
        if (same) {
          partner.set(id, [id, same])
          continue
        }
        const form = near ? heir(box.form) : undefined
        const i = fresh.findIndex(
          ([, f]) => f.words === box.words && (!near || f.form === form),
        )
        if (i < 0) continue
        const [hit] = fresh.splice(i, 1) as [[string, Field]]
        partner.set(id, hit)
        // found once: it is not the partner of a box of a page that is gone too
        const j = loose?.findIndex(([x]) => x === hit[0]) ?? -1
        if (j >= 0) loose!.splice(j, 1)
      }
    for (const [id, box] of had) {
      if (!box.must) continue
      const [to, here] = partner.get(id) ?? [id, undefined]
      if (!here) {
        if (box.released && !some) continue
        count.all.add(id)
        const ids = count.gone.get(box.label) ?? new Set()
        count.gone.set(box.label, ids.add(id))
        continue
      }
      count.all.add(id)
      const less = here.must < box.must
      if (!less) count.kept.add(id)
      const key = to.split('~')[0]!
      const tell = (at: string): Told => {
        const t = told.get(at) ?? {
          label: box.label,
          ids: new Set(),
          pages: new Set(),
          parts: new Set(),
          forms: new Set(),
          state: true,
          lost: new Set(),
          kept: new Set(),
        }
        told.set(at, t)
        return t
      }
      const t = tell(key)
      ;(less ? t.lost : t.kept).add(lang)
      const form = heir(box.form)
      const left =
        !less &&
        form !== undefined &&
        form !== here.form &&
        asks(after, form, box.words) < asks(before, box.form, box.words)
      if (!less && !left) continue
      const one = left ? tell(`${key} ${form}`) : t
      if (left) one.forms.add(form)
      one.lost.add(lang)
      one.state &&= here.must === 1
      // a copy for a row stands for its template
      if (to !== key) one.ids.delete(key)
      one.ids.add(to)
      if (box.part) one.parts.add(box.part)
      else one.pages.add(at)
    }
  }
  for (const [page, c] of found) if (c.gone.size) counts.set(page, c)
}

/**
 * The boxes a visitor had to tick in `before` and need not in `after`, each told once: "I agree" made optional, disabled, put in a form the
 * browser does not check, or not drawn any more, by whatever wrote it. Every page is compared as it is drawn, in its own language, since a
 * piece, a look, a language or a row changes pages that no operation names. A box whose id is gone is looked for by its label and name among
 * the new fields of the page; one that is not found is counted, which can be a false alarm and is never silence. A box a person let go
 * (`"required": false`) and that is taken away without a new field beside it is not told. A box that is in another form now is told while the
 * form it was in can still be sent: that one is sent without it.
 *
 * With the data of both moments the pages are compared a second time with their rows, so the same document with other data is compared too.
 */
export function lostTicks(
  before: SiteAt,
  after: SiteAt,
  registry: Registry,
): { nodeId?: string; message: string }[] {
  if (!hasField(before.doc)) return []
  const told = new Map<string, Told>()
  const counts = new Map<string, Count>()
  // as written first: it tells of a list that has no rows today
  if (before.doc !== after.doc)
    compare(
      fieldsOf({ doc: before.doc }, registry),
      fieldsOf({ doc: after.doc }, registry),
      told,
      counts,
    )
  if (before.data && after.data)
    compare(fieldsOf(before, registry), fieldsOf(after, registry), told, counts)
  // a piece can hold the box on hundreds of pages, each with an id of its own: one sentence for all
  const lost = new Map<string, Told & { nodeId: string; end: string }>()
  for (const [id, t] of told) {
    if (!t.lost.size) continue
    const langs = [...t.lost].filter(l => !t.kept.has(l))
    const end = `${t.state ? 'now a state can disable it' : 'need not now'}.${t.kept.size && langs.length ? ` That is on the pages in ${list(langs)}.` : ''}`
    const key = JSON.stringify([t.label, end, t.forms.size > 0])
    const one = lost.get(key)
    if (!one) lost.set(key, { ...t, nodeId: id.split(' ')[0]!, end })
    else
      for (const k of ['ids', 'pages', 'parts', 'forms'] as const)
        t[k].forEach(x => one[k].add(x))
  }
  const gone = new Map<string, { gone: Count['gone']; pages: Set<string> }>()
  for (const [page, c] of counts) {
    const said = `${c.all.size} ${c.all.size === 1 ? 'box' : 'boxes'} a visitor must tick and ${c.kept.size ? `has ${c.kept.size}` : 'has none'} now`
    const key = JSON.stringify([said, ...c.gone.keys()])
    const one = gone.get(key) ?? { gone: new Map(), pages: new Set() }
    gone.set(key, one)
    one.pages.add(page)
    for (const [label, ids] of c.gone)
      one.gone.set(label, new Set([...(one.gone.get(label) ?? []), ...ids]))
  }
  const out = [
    ...[...lost.values()].map(t => ({
      nodeId: t.nodeId,
      message: `${named(t.label, t.ids).replace(/^a/, 'A')} ${[
        ...(t.parts.size ? [`in the ${[...t.parts].join(' and the ')}`] : []),
        ...(t.pages.size ? [on(t.pages)] : []),
      ].join(
        ' and ',
      )}: a visitor had to tick ${t.ids.size > 1 ? `these ${t.ids.size} boxes` : 'this box'}${t.forms.size ? ` to send ${t.forms.size > 1 ? 'the forms' : 'the form'} ${list(t.forms)}, which ${t.forms.size > 1 ? 'are' : 'is'} sent without ${t.ids.size > 1 ? 'them' : 'it'} now.` : `, and ${t.end}`}`,
    })),
    ...[...gone].map(([key, g]) => {
      const all = [...g.gone].map(([label, ids]) => named(label, ids))
      return {
        message: `${g.pages.size > 1 ? `Pages ${list(g.pages)} each` : `Page ${list(g.pages)}`} had ${(JSON.parse(key) as string[])[0]}. Not found: ${all.slice(0, 3).join(', ')}${all.length > 3 ? ` and ${all.length - 3} more` : ''}.`,
      }
    }),
  ]
  if (out.length < 4) return out
  // a reply is cut from its end, so the whole is said first
  const ids = new Set([
    ...[...lost.values()].flatMap(t => [...t.ids]),
    ...[...gone.values()].flatMap(g =>
      [...g.gone.values()].flatMap(x => [...x]),
    ),
  ])
  const places = new Set([
    ...[...lost.values()].flatMap(t => [...t.pages]),
    ...[...gone.values()].flatMap(g => [...g.pages]),
  ])
  const parts = new Set([...lost.values()].flatMap(t => [...t.parts]))
  const where = [
    ...(parts.size ? [`in the ${[...parts].join(' and the ')}`] : []),
    ...(places.size ? [`on these pages: ${choices(places)}`] : []),
  ].join(' and ')
  return [
    {
      message: `${ids.size} boxes a visitor had to tick need no tick now or are gone, ${where}.`,
    },
    ...out,
  ]
}
