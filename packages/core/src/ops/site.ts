import { ID_RE } from '../document/kinds.ts'
import { flatReplies } from '../document/app.ts'
import { walk } from '../document/tree.ts'
import { isObj } from '../document/rules.ts'
import type {
  Language,
  Page,
  Problem,
  SiteDocument,
} from '../document/index.ts'
import { checkCustomEffects } from '../validate/gpu.ts'
import { defaultSiteStyles } from '../style/index.ts'
import { nextIds } from './ids.ts'
import { trees } from './trees.ts'
import {
  bad,
  checkSafe,
  indexOk,
  isRefusal,
  lostRequired,
  merge,
  noSuch,
  ref,
  requiredRefusal,
} from './nodes.ts'
import type { Note, OpFn, OpResult } from './types.ts'

type Fields = Record<string, unknown>

const isStr = (v: unknown) => typeof v === 'string'
const isBool = (v: unknown) => typeof v === 'boolean'
const isCache = (v: unknown) => isBool(v) || typeof v === 'number'
const done = (doc: SiteDocument): OpResult => ({
  ok: true,
  doc,
  created: [],
  changed: [],
})

/** Check the submitted source now, even when unused. Cross-node references and placement
 * still belong to final batch validation. Never register site data as host effects. */
export const addCustomEffect: OpFn<'addCustomEffect'> = (doc, registry, op) => {
  const problems: Problem[] = []
  const existing = doc.customEffects ?? []
  const added = checkCustomEffects([op.effect], registry, problems, existing)
  if (problems.length)
    return {
      ok: false,
      problems: problems.map(p => ({
        ...p,
        path: p.path?.replace(/^customEffects(?:\.0)?/, 'effect'),
      })),
    }
  return done({ ...doc, customEffects: [...existing, ...added.values()] })
}

/** The refusal for the first of `fields` that is given and fails its check, else undefined. */
function checkTypes(
  o: Fields,
  fields: Record<string, (v: unknown) => boolean>,
) {
  for (const [k, ok] of Object.entries(fields))
    if (o[k] !== undefined && !ok(o[k]))
      return bad(`${k} has the wrong type.`, { path: k })
  return undefined
}

// A refusal about a page names it by `path: 'page'` and carries no `nodeId`: a page id is not a node id.
const pageOf = (doc: SiteDocument, o: Fields) =>
  doc.pages.find(p => p.id === o.page)

/** The page of the operation, or the refusal. */
function target(doc: SiteDocument, o: Fields) {
  const page = typeof o.page === 'string' ? pageOf(doc, o) : undefined
  return page ?? bad(noSuch('page', o.page), { path: 'page' })
}

const PAGE_FIELDS = {
  title: isStr,
  slug: isStr,
  on: isBool,
  inMenu: isBool,
  inFooter: isBool,
  icon: isStr,
  navLabel: isStr,
  group: isStr,
  search: isBool,
  cache: isCache,
  dnsPrefetch: isBool,
  description: isStr,
  image: isStr,
  jsonLd: (v: unknown) => isObj(v) || Array.isArray(v),
  each: isStr,
  lang: isStr,
  translationOf: isStr,
  titleOnly: (v: unknown) => v === true,
  notFound: (v: unknown) => v === true,
}
/** The page settings `null` takes away. */
const CLEARED = [
  'navLabel',
  'group',
  'search',
  'cache',
  'dnsPrefetch',
  'description',
  'image',
  'jsonLd',
  'each',
  'lang',
  'translationOf',
  'titleOnly',
  'notFound',
] as const

export const addPage: OpFn<'addPage'> = (doc, _registry, op) => {
  const o = op as unknown as Fields
  for (const k of ['title', 'slug'])
    if (typeof o[k] !== 'string')
      return bad(`${k} must be a string.`, { path: k })
  const wrong = checkTypes(o, PAGE_FIELDS)
  if (wrong) return wrong
  const unsafe = checkSafe(o, undefined, ['jsonLd'])
  if (unsafe) return unsafe
  let id = o.page
  if (id === undefined) {
    const used = new Set(doc.pages.map(p => p.id))
    let k = 1
    while (used.has(`p${k}`)) k++
    id = `p${k}`
  } else if (typeof id !== 'string' || !ID_RE.test(id))
    return bad('The page id must be 1 to 20 lowercase letters or digits.', {
      path: 'page',
    })
  else if (pageOf(doc, o))
    return bad(`The page id "${id}" is already used.`, { path: 'page' })
  const index = o.index === undefined ? doc.pages.length : o.index
  if (!indexOk(index, doc.pages.length))
    return bad(
      'The index must be a whole number from 0 to the number of pages.',
      {
        path: 'index',
      },
    )
  const rootId = nextIds(doc, { page: id as string }, 1)[0]
  const page: Page = {
    id: id as string,
    title: o.title as string,
    slug: o.slug as string,
    icon: (o.icon as string | undefined) ?? '',
    on: (o.on as boolean | undefined) ?? true,
    inMenu: (o.inMenu as boolean | undefined) ?? false,
    inFooter: (o.inFooter as boolean | undefined) ?? false,
    ...Object.fromEntries(
      CLEARED.flatMap(k => (o[k] === undefined ? [] : [[k, o[k]]])),
    ),
    root: { id: rootId, kind: 'column', name: 'Page', slot: {} },
  }
  const pages = doc.pages.slice()
  pages.splice(index, 0, page)
  return {
    ...done({ ...doc, pages }),
    created: [ref({ page: page.id }, rootId)],
  }
}

export const removePage: OpFn<'removePage'> = (doc, _registry, op) => {
  const page = target(doc, op as unknown as Fields)
  if (isRefusal(page)) return page
  if (doc.pages.length === 1)
    return bad('The last page cannot be removed.', { path: 'page' })
  const result = { ...doc, pages: doc.pages.filter(p => p !== page) }
  const lost = lostRequired(doc, result)
  if (lost) return requiredRefusal(lost)
  return done(result)
}

export const setPage: OpFn<'setPage'> = (doc, _registry, op) => {
  const o = op as unknown as Fields
  const page = target(doc, o)
  if (isRefusal(page)) return page
  const given = Object.keys(PAGE_FIELDS).filter(k => o[k] !== undefined)
  if (!given.length)
    return bad(`Give at least one of ${Object.keys(PAGE_FIELDS).join(', ')}.`)
  const wrong = checkTypes(o, {
    ...PAGE_FIELDS,
    ...Object.fromEntries(
      CLEARED.map(k => [k, (v: unknown) => v === null || PAGE_FIELDS[k](v)]),
    ),
  })
  if (wrong) return wrong
  const unsafe = checkSafe(o, undefined, ['jsonLd'])
  if (unsafe) return unsafe
  const next = { ...page }
  for (const k of given) (next as Fields)[k] = o[k]
  for (const k of CLEARED) if (o[k] === null) delete next[k]
  return done({ ...doc, pages: doc.pages.map(p => (p === page ? next : p)) })
}

/** `index` is the place among the pages once this one is out of the list: 0 to the number of pages less one. */
export const movePage: OpFn<'movePage'> = (doc, _registry, op) => {
  const o = op as unknown as Fields
  const page = target(doc, o)
  if (isRefusal(page)) return page
  if (!indexOk(o.index, doc.pages.length - 1))
    return bad(
      'The index must be a whole number from 0 to the number of pages less one.',
      { path: 'index' },
    )
  const pages = doc.pages.filter(p => p !== page)
  pages.splice(o.index, 0, page)
  return done({ ...doc, pages })
}

/** What a language holds beside its code, each with the empty value that removes it. */
const LANGUAGE_PARTS = [
  ['name', '""'],
  ['dir', '""'],
  ['labels', '{}'],
  ['overrides', '{}'],
] as const
type LanguagePart = (typeof LANGUAGE_PARTS)[number][0]
const holds = (v: unknown) =>
  v !== undefined && v !== '' && !(isObj(v) && !Object.keys(v).length)
/** Exactly the empty value of the part: any other type is for the checks of the document to refuse. */
const empties = (l: Fields, k: string) =>
  LANGUAGE_PARTS.some(
    ([part, none]) => part === k && JSON.stringify(l[k]) === none,
  )
/** At most five of them, then how many more there are. */
const some = (keys: string[], more = '') =>
  `${keys.slice(0, 5).join(', ')}${keys.length > 5 ? ` and ${keys.length - 5} more${more}` : ''}`
/** `labels (menu, skip)`, `name ("English")`: at most five of the keys. */
const partSaid = (l: Language, k: LanguagePart) => {
  const v = l[k]
  if (typeof v !== 'object') return `${k} (${JSON.stringify(v)})`
  return `${k} (${some(Object.keys(v))})`
}
/** What `was` holds and `now` has no key for, as paths down to a key of a style layer: `style.base.opacity`. */
const lostKeys = (was: Fields, now: Fields, deep = 2): string[] =>
  Object.entries(was).flatMap(([k, v]) => {
    const own = now[k]
    if (!holds(v)) return []
    if (own === undefined) return [k]
    const inside = deep && isObj(v) && isObj(own)
    return inside
      ? lostKeys(v, own, k === 'style' ? 1 : 0).map(x => `${k}.${x}`)
      : []
  })
/** A change with its words where a run has them: `text` is short for one. */
const spelled = ({ text, ...rest }: Fields): Fields =>
  text === undefined
    ? rest
    : { ...rest, props: { ...(rest.props as Fields), runs: text } }
/** What each block that keeps a change loses of it: `logo (text, style.base.color)`. */
function lessChanged(was: Fields, now: Fields): string[] {
  const out = Object.entries(was).flatMap(([id, v]) => {
    const own = now[id]
    if (!isObj(v) || !isObj(own)) return []
    const keys = lostKeys(spelled(v), spelled(own))
      .flatMap(k =>
        k === 'props'
          ? Object.keys(spelled(v).props as Fields).map(x => `props.${x}`)
          : k,
      )
      .map(k => (k === 'props.runs' ? 'text' : k))
    return keys.length ? [`${id} (${some(keys)})`] : []
  })
  return out.length ? [some(out, ' blocks')] : []
}

export const setSite: OpFn<'setSite'> = (doc, _registry, op) => {
  const o = op as unknown as Fields
  if (
    o.name === undefined &&
    o.languages === undefined &&
    o.centreMaxWidth === undefined &&
    o.navigation === undefined &&
    o.cache === undefined &&
    o.dnsPrefetch === undefined &&
    o.hideEmails === undefined &&
    o.print === undefined &&
    o.url === undefined &&
    o.redirects === undefined
  )
    return bad(
      'Give a name, languages, centreMaxWidth, navigation, cache, dnsPrefetch, hideEmails, print, url, redirects, or any of them.',
    )
  const wrong = checkTypes(o, {
    name: isStr,
    languages: Array.isArray,
    centreMaxWidth: v => v === 'all' || isBool(v),
    navigation: v => v === null || v === 'swap' || v === 'prefetch',
    cache: v => v === null || isCache(v),
    dnsPrefetch: v => v === null || isBool(v),
    hideEmails: v => v === null || isBool(v),
    print: v => v === null || isBool(v),
    url: v => v === null || isStr(v),
    redirects: v => v === null || isObj(v),
  })
  if (wrong) return wrong
  const unsafe = checkSafe(o, undefined, ['languages', 'redirects'])
  if (unsafe) return unsafe
  const notes: Note[] = []
  const next = { ...doc } as Fields
  if (o.name !== undefined) next.name = o.name
  if (o.languages !== undefined) {
    const list = o.languages as unknown[]
    for (const [i, l] of list.entries()) {
      if (!isObj(l)) continue
      const had = doc.languages?.find(x => x.code === l.code)
      const missing = LANGUAGE_PARTS.filter(
        ([k]) => l[k] === undefined && holds(had?.[k]),
      )
      if (missing.length)
        return bad(
          `The language "${l.code as string}" has ${missing.map(([k]) => partSaid(had!, k)).join(', ')} and this list leaves ${missing.length > 1 || missing[0]![0].endsWith('s') ? 'them' : 'it'} out. Write each again to keep it, or ${missing.map(([k, none]) => `${k}: ${none}`).join(', ')} to remove it.`,
          { path: `languages.${i}.${missing[0]![0]}` },
        )
    }
    next.languages = list.map(l =>
      isObj(l)
        ? Object.fromEntries(
            Object.entries(l).filter(
              ([k, v]) => v !== undefined && !empties(l, k),
            ),
          )
        : l,
    )
    for (const l of doc.languages ?? []) {
      const now = list.find(x => isObj(x) && x.code === l.code) as
        Fields | undefined
      if (now) {
        const less = (['name', 'dir'] as const).flatMap(k =>
          holds(l[k]) && empties(now, k) ? [partSaid(l, k)] : [],
        )
        for (const k of ['labels', 'overrides'] as const) {
          const given = now[k]
          const gone = Object.entries(l[k] ?? {}).filter(
            ([key]) => isObj(given) && given[key] === undefined,
          )
          if (gone.length)
            less.push(partSaid({ ...l, [k]: Object.fromEntries(gone) }, k))
        }
        if (isObj(now.overrides))
          less.push(...lessChanged({ ...l.overrides }, now.overrides))
        if (less.length)
          notes.push({
            kind: 'info',
            ids: [],
            text: `The language "${l.code}" no longer has these, which the list leaves out or empties: ${less.join(', ')}.`,
          })
        continue
      }
      const went = LANGUAGE_PARTS.filter(([k]) => holds(l[k]))
      if (went.length)
        notes.push({
          kind: 'info',
          ids: [],
          text: `The language "${l.code}" is gone, and with it its ${went.map(([k]) => partSaid(l, k)).join(', ')}.`,
        })
    }
  }
  // off is the key left out, as a folder or JSX site reads it back
  if (o.centreMaxWidth === false) delete next.centreMaxWidth
  else if (o.centreMaxWidth !== undefined)
    next.centreMaxWidth = o.centreMaxWidth
  if (o.navigation === null) delete next.navigation
  else if (o.navigation !== undefined) next.navigation = o.navigation
  for (const k of [
    'cache',
    'dnsPrefetch',
    'hideEmails',
    'print',
    'url',
    'redirects',
  ])
    if (o[k] === null) delete next[k]
    else if (o[k] !== undefined) next[k] = o[k]
  return { ...done(next as SiteDocument), ...(notes.length && { notes }) }
}

/** The whole list of `key`, replaced; an empty list takes the key away. The checks of the document judge each entry. */
const setList =
  <K extends 'values' | 'liveSources' | 'grants'>(key: K, field: string) =>
  (doc: SiteDocument, o: Fields): OpResult => {
    if (!Array.isArray(o[field]))
      return bad(`${field} must be a list.`, { path: field })
    const unsafe = checkSafe(o, undefined, [field])
    if (unsafe) return unsafe
    const next = { ...doc }
    if (o[field].length) next[key] = o[field] as SiteDocument[K]
    else delete next[key]
    return done(next)
  }
const listValues = setList('values', 'values')
const listSources = setList('liveSources', 'sources')
const listGrants = setList('grants', 'grants')

/** The site's values, replaced; an empty list takes the key away. */
export const setValues: OpFn<'setValues'> = (doc, _registry, op) =>
  listValues(doc, op as unknown as Fields)

/** The site's live sources, replaced; an empty list takes the key away. A source names a declared backend: the checks of the document say so. */
export const setLiveSources: OpFn<'setLiveSources'> = (doc, _registry, op) =>
  listSources(doc, op as unknown as Fields)

/** The grants of the site, replaced; an empty list takes the key away. The checks of the document judge each one (the island and the source must exist, and the source only reads). */
export const setGrants: OpFn<'setGrants'> = (doc, _registry, op) =>
  listGrants(doc, op as unknown as Fields)

/** The whole list of backends, replaced; an empty list takes the key away. The checks of the document judge each entry. */
export const setBackends: OpFn<'setBackends'> = (doc, _registry, op) => {
  const o = op as unknown as Fields
  if (!Array.isArray(o.backends))
    return bad('backends must be a list.', { path: 'backends' })
  const unsafe = checkSafe(o, undefined, ['backends'])
  if (unsafe) return unsafe
  const next = { ...doc }
  if (o.backends.length) next.backends = o.backends as SiteDocument['backends']
  else delete next.backends
  return done(next)
}

/** The allowed origins, replaced; `null` takes the key away, which gives back "any https: image". */
export const setOrigins: OpFn<'setOrigins'> = (doc, _registry, op) => {
  const o = op as unknown as Fields
  if (o.origins !== null && !isObj(o.origins))
    return bad('origins must be an object, or null to remove it.', {
      path: 'origins',
    })
  const unsafe = checkSafe(o, undefined, ['origins'])
  if (unsafe) return unsafe
  const next = { ...doc }
  if (o.origins === null) delete next.origins
  else next.origins = o.origins as SiteDocument['origins']
  return done(next)
}

/** Tools on or off; `null` takes the key away, which is off. The checks of the document judge the object. */
export const setAgents: OpFn<'setAgents'> = (doc, _registry, op) => {
  const o = op as unknown as Fields
  if (o.agents !== null && !isObj(o.agents))
    return bad('agents must be an object, or null to remove it.', {
      path: 'agents',
    })
  const unsafe = checkSafe(o, undefined, ['agents'])
  if (unsafe) return unsafe
  const next = { ...doc }
  if (o.agents === null) delete next.agents
  else next.agents = o.agents as SiteDocument['agents']
  return done(next)
}

export const setLook: OpFn<'setLook'> = (doc, _registry, op) => {
  const o = op as unknown as Fields
  if (!isObj(o.look)) return bad('look must be an object.', { path: 'look' })
  return (
    checkSafe(o, undefined, ['look']) ??
    done({ ...doc, look: o.look as SiteDocument['look'] })
  )
}

export const setFonts: OpFn<'setFonts'> = (doc, _registry, op) => {
  const o = op as unknown as Fields
  if (!Array.isArray(o.fonts))
    return bad('fonts must be a list.', { path: 'fonts' })
  return (
    checkSafe(o, undefined, ['fonts']) ??
    done({ ...doc, fonts: o.fonts as SiteDocument['fonts'] })
  )
}

const OPTIONAL_STYLE_KEYS = ['links', 'motion', 'textRange', 'code']
const STYLE_KEYS = [
  'colors',
  'text',
  'space',
  'shadows',
  ...OPTIONAL_STYLE_KEYS,
]

export const setSiteStyles: OpFn<'setSiteStyles'> = (doc, _registry, op) => {
  const o = op as unknown as Fields
  if (!isObj(o.styles))
    return bad('styles must be an object.', { path: 'styles' })
  const unsafe = checkSafe(o, undefined, ['styles'])
  if (unsafe) return unsafe
  const entries = Object.entries(o.styles)
  if (!entries.length)
    return bad('Give at least one key of styles.', { path: 'styles' })
  for (const [k, v] of entries) {
    if (!STYLE_KEYS.includes(k))
      return bad(`"${k}" is not a key of the site styles.`, {
        path: `styles.${k}`,
        allowed: STYLE_KEYS,
      })
    if (v === undefined || (v === null && !OPTIONAL_STYLE_KEYS.includes(k)))
      return bad(`${k} cannot be removed.`, { path: `styles.${k}` })
  }
  return done({
    ...doc,
    styles: merge(
      doc.styles ?? defaultSiteStyles(doc.look),
      o.styles,
    ) as SiteDocument['styles'],
  })
}

/** The names of the values the live nodes of a document store into, with the first node that does. */
function stored(doc: SiteDocument): Map<string, string> {
  const out = new Map<string, string>()
  for (const { root } of trees(doc))
    walk(root, n => {
      const live: unknown = n.live
      if (!isObj(live)) return
      for (const key of ['then', 'else'])
        for (const r of flatReplies(Array.isArray(live[key]) ? live[key] : []))
          if (isObj(r) && typeof r.store === 'string' && !out.has(r.store))
            out.set(r.store, n.id)
    })
  return out
}

/**
 * A refusal when the batch took away a value that a live node still stores into, naming the node; the whole batch is looked at, so
 * removing the node in the same batch is fine.
 */
export function droppedValue(
  before: SiteDocument,
  after: SiteDocument,
): Problem | undefined {
  // the new list is not checked yet: an entry may be anything
  const names = (d: SiteDocument) =>
    new Set((d.values ?? []).map((v: { name?: unknown } | null) => v?.name))
  const had = names(before)
  const has = names(after)
  for (const [name, nodeId] of stored(after))
    if (had.has(name) && !has.has(name)) {
      const r = bad(
        `The value "${name}" is removed, but a live node stores into it. Change the node first.`,
        { nodeId, path: 'values' },
      )
      return r.problems[0]
    }
  return undefined
}
