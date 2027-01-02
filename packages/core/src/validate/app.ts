import { slowPattern } from './slowPattern.ts'
import { MAX_JSON_LD } from '../document/each.ts'
import { fieldsNamed, imageBad, ROW_TEXTS } from '../document/each.ts'
import { scalar } from './data.ts'
import {
  walk,
  type Node,
  type Problem,
  type SiteDocument,
} from '../document/index.ts'
import { chromeRoots } from '../document/languages.ts'
import {
  MAX_BACKENDS,
  MAX_GRANTS,
  MAX_LIVE_SOURCES,
  MAX_ORIGINS,
  MAX_VALUES,
  nameOk,
} from '../document/app.ts'
import {
  backendUrlOk,
  isInt,
  isObj,
  isNum,
  originOk,
} from '../document/rules.ts'
import type { Registry } from '../registry/index.ts'
import { idOf } from './common.ts'
import { redirectProblems } from './redirects.ts'
import { eachNode } from './surface.ts'

const VALUE_KEYS = new Set([
  'name',
  'type',
  'initial',
  'keep',
  'secret',
  'query',
  'pattern',
])
const SOURCE_KEYS = new Set(['name', 'backend', 'path', 'method', 'cookies'])
/** A path of a live source: plain segments under the backend, no query, fragment, `//`, `.` or `..`. */
const PATH_RE = /^\/(?:[A-Za-z0-9._~-]+(?:\/[A-Za-z0-9._~-]+)*\/?)?$/
export const pathOk = (p: unknown): p is string =>
  typeof p === 'string' &&
  p.length <= 200 &&
  PATH_RE.test(p) &&
  !p.split('/').some(x => x === '.' || x === '..')
const BACKEND_KEYS = new Set(['name', 'url', 'reports'])

/** Hosts that anyone can put a service on: a backend there is valid, but the person is told what it means. */
const SHARED_HOSTS = [
  'vercel.app',
  'workers.dev',
  'supabase.co',
  'netlify.app',
  'pages.dev',
  'herokuapp.com',
  'onrender.com',
  'fly.dev',
  'web.app',
  'firebaseapp.com',
  'github.io',
]

/** A year, the longest a cache is asked to keep anything. */
const MAX_CACHE = 31536000

/** The site's `cache` and `dnsPrefetch`, and each page's. */
function checkDelivery(doc: Record<string, unknown>, out: Problem[]) {
  const pages = Array.isArray(doc.pages) ? doc.pages : []
  const holders = [
    { of: doc, at: '' },
    ...pages.map((of: unknown, i) => ({ of, at: `pages.${i}.` })),
  ]
  for (const { of, at } of holders) {
    if (!isObj(of)) continue
    const { cache, dnsPrefetch } = of
    if (
      cache !== undefined &&
      typeof cache !== 'boolean' &&
      !isInt(cache, 1, MAX_CACHE)
    )
      out.push({
        code: 'INVALID_DOCUMENT',
        message: `cache must be true, false or a whole number of seconds from 1 to ${MAX_CACHE}.${cache === 0 ? ' Instead of 0 write true: a copy is kept and checked with the host before each use.' : ''}`,
        path: `${at}cache`,
      })
    if (dnsPrefetch !== undefined && typeof dnsPrefetch !== 'boolean')
      out.push({
        code: 'INVALID_DOCUMENT',
        message: 'dnsPrefetch must be true or false, or left out.',
        path: `${at}dnsPrefetch`,
      })
  }
}

/** The site's `url`, and what each page says of itself: `description`, `image`, `jsonLd` and `notFound`. */
function checkAbout(
  doc: Record<string, unknown>,
  out: Problem[],
  registry?: Registry,
) {
  const add = (
    message: string,
    path: string,
    code: Problem['code'] = 'INVALID_DOCUMENT',
  ) => void out.push({ code, message, path })
  const { url } = doc
  if (url !== undefined) {
    let origin: string | undefined
    try {
      const u = new URL(String(url))
      if (u.protocol === 'https:') origin = u.origin
    } catch {
      // not an address: told below
    }
    if (typeof url !== 'string' || url !== origin)
      add(
        'url must be where the site is published, as "https://example.org": https, the host, and nothing after it.',
        'url',
      )
  }
  let missing = false
  const pages = (Array.isArray(doc.pages) ? doc.pages : []).filter(isObj)
  const codes = (Array.isArray(doc.languages) ? doc.languages : []).flatMap(
    (l: unknown) => (isObj(l) ? [l.code] : []),
  )
  const spoken = (p: Record<string, unknown>) => p.lang ?? codes[0]
  const taken = new Set<string>()
  for (const [i, p] of (Array.isArray(doc.pages) ? doc.pages : []).entries()) {
    if (!isObj(p)) continue
    const at = `pages.${i}.`
    const { description, image, jsonLd, titleOnly, notFound } = p
    if (
      description !== undefined &&
      (typeof description !== 'string' ||
        !description.trim() ||
        description.length > 300)
    )
      add(
        'description must be text of 1 to 300 characters.',
        `${at}description`,
      )
    if (image !== undefined && imageBad(image))
      add(
        'image must name a file of the site, such as "share.png", or be an https address.',
        `${at}image`,
      )
    if (jsonLd !== undefined) {
      const list = Array.isArray(jsonLd) ? jsonLd : [jsonLd]
      if (!list.length || list.length > 20 || !list.every(isObj))
        add(
          'jsonLd must be an object, or a list of 1 to 20 objects.',
          `${at}jsonLd`,
        )
      else if (JSON.stringify(list).length > MAX_JSON_LD)
        add(
          `jsonLd holds at most ${MAX_JSON_LD.toLocaleString('en')} characters.`,
          `${at}jsonLd`,
        )
    }
    const { lang, translationOf, each } = p
    if (each !== undefined) {
      const fields =
        typeof each === 'string' ? registry?.source(each)?.fields : undefined
      if (typeof each !== 'string' || (registry && !fields))
        add(
          `each must name a source of data, such as the "articles" of data/articles.json, and ${JSON.stringify(each)?.slice(0, 60)} is none.`,
          `${at}each`,
          'UNKNOWN_SOURCE',
        )
      if (typeof p.slug === 'string' && !fieldsNamed(p.slug).length)
        add(
          'The slug of a page made from each row must name a field of the row, as in "/articles/{slug}", so that each page has an address of its own.',
          `${at}slug`,
        )
      for (const k of ROW_TEXTS)
        for (const f of fields ? fieldsNamed(p[k]) : [])
          if (!Object.hasOwn(fields!, f) || !scalar(fields![f]))
            add(
              `Its ${k} names the field "${f.slice(0, 40)}", and a row of "${String(each)}" has no text or number of that name. It has ${
                Object.keys(fields!)
                  .filter(x => scalar(fields![x]))
                  .join(', ') || 'none'
              }.`,
              `${at}${k}`,
              'UNKNOWN_SOURCE',
            )
      if (notFound !== undefined)
        add(
          'The not-found page is one page: it cannot be made from each row.',
          `${at}notFound`,
        )
      if (translationOf !== undefined)
        add(
          'A page made from each row cannot be a translation of another: the rows of two sources are not paired.',
          `${at}translationOf`,
        )
    }
    if (lang !== undefined && !codes.includes(lang))
      add(
        `lang must be the code of one of the site's languages${codes.length ? ` (${codes.join(', ')})` : ', and the site lists none: add it to languages in site.json'}.`,
        `${at}lang`,
      )
    if (translationOf !== undefined) {
      const first = pages.find(x => x.id === translationOf)
      const key = `${String(translationOf)} ${String(spoken(p))}`
      if (!first || first === p || first.each !== undefined)
        add(
          'translationOf must be the id of another page of the site, and not of one made from each row.',
          `${at}translationOf`,
        )
      else if (first.translationOf !== undefined)
        add(
          `"${String(translationOf)}" is itself a translation: name the page it is a translation of, "${String(first.translationOf)}".`,
          `${at}translationOf`,
        )
      else if (spoken(first) === spoken(p) || taken.has(key))
        add(
          `"${String(translationOf)}" has a page in this language already. Give this page the lang it is written in.`,
          `${at}translationOf`,
        )
      taken.add(key)
    }
    if (titleOnly !== undefined && titleOnly !== true)
      add('titleOnly is true, or left out.', `${at}titleOnly`)
    if (notFound !== undefined && notFound !== true)
      add('notFound is true, or left out.', `${at}notFound`)
    if (notFound === true && p.on === true) {
      if (p.slug === '/')
        add('The home page cannot be the not-found page.', `${at}notFound`)
      else if (missing)
        add(
          'A site has one not-found page, and another page is it.',
          `${at}notFound`,
        )
      missing = true
    }
  }
}

/** The problems of the `backends` and `origins` keys. `out` is the checker's list. */
export function checkApp(
  doc: Record<string, unknown>,
  out: Problem[],
  registry?: Registry,
) {
  const add = (code: Problem['code'], message: string, path: string) =>
    void out.push({ code, message, path })
  const { backends, origins } = doc
  checkValues(doc, out)
  checkGrants(doc, out, registry)
  checkDelivery(doc, out)
  checkAbout(doc, out, registry)
  out.push(...redirectProblems(doc as Parameters<typeof redirectProblems>[0]))
  if (![undefined, 'swap', 'prefetch'].includes(doc.navigation as string))
    add(
      'INVALID_DOCUMENT',
      'navigation must be "swap" or "prefetch".',
      'navigation',
    )
  if (backends !== undefined) {
    if (!Array.isArray(backends))
      add('INVALID_DOCUMENT', 'The backends must be a list.', 'backends')
    else if (backends.length > MAX_BACKENDS)
      add(
        'RESOURCE_LIMIT_EXCEEDED',
        `A site declares at most ${MAX_BACKENDS} backends.`,
        'backends',
      )
    else {
      const names = new Set<unknown>()
      backends.forEach((b: unknown, i) => {
        const at = `backends.${i}`
        if (!isObj(b))
          return add('INVALID_DOCUMENT', 'A backend must be an object.', at)
        for (const k of Object.keys(b))
          if (!BACKEND_KEYS.has(k))
            add(
              'INVALID_DOCUMENT',
              `A backend has a field this version does not know: ${k.slice(0, 40)}.`,
              `${at}.${k.slice(0, 40)}`,
            )
        if (!nameOk(b.name))
          add(
            'INVALID_DOCUMENT',
            'A backend name is a lower-case letter and then up to 31 letters or digits.',
            `${at}.name`,
          )
        else if (names.has(b.name))
          add(
            'INVALID_DOCUMENT',
            'Two backends have the same name.',
            `${at}.name`,
          )
        else names.add(b.name)
        if (typeof b.url !== 'string' || !backendUrlOk(b.url))
          add(
            'POLICY_VIOLATION',
            'A backend address is https://host[:port][/base], http://localhost[:port], or a path of this site such as /api, with no user name, query, fragment or wildcard.',
            `${at}.url`,
          )
        if (b.reports !== undefined && b.reports !== true)
          add('INVALID_DOCUMENT', 'reports must be true.', `${at}.reports`)
      })
    }
  }
  if (origins !== undefined) {
    if (!isObj(origins))
      add('INVALID_DOCUMENT', 'The origins must be an object.', 'origins')
    else {
      for (const k of Object.keys(origins))
        if (k !== 'img')
          add(
            'INVALID_DOCUMENT',
            `The origins have a field this version does not know: ${k.slice(0, 40)}.`,
            `origins.${k.slice(0, 40)}`,
          )
      const img = origins.img
      if (img !== undefined) {
        if (!Array.isArray(img))
          add('INVALID_DOCUMENT', 'origins.img must be a list.', 'origins.img')
        else if (img.length > MAX_ORIGINS)
          add(
            'RESOURCE_LIMIT_EXCEEDED',
            `origins.img lists at most ${MAX_ORIGINS} origins.`,
            'origins.img',
          )
        else
          img.forEach((o: unknown, i) => {
            if (typeof o !== 'string' || !originOk(o))
              add(
                'POLICY_VIOLATION',
                'An origin is https://host[:port], or http://localhost[:port], with no path or wildcard.',
                `origins.img.${i}`,
              )
          })
      }
    }
  }
}

/** The origin of an image `src` that names another site, or undefined for a local address. */
const remote = (src: unknown): string | undefined => {
  if (typeof src !== 'string' || !/^https?:/i.test(src)) return undefined
  try {
    return new URL(src).origin
  } catch {
    return src
  }
}

/** With `origins.img` declared, an image that names an address outside it. Run on a document whose trees are sound. */
export function imageOriginProblems(doc: SiteDocument): Problem[] {
  const allowed = doc.origins?.img
  if (!allowed) return []
  const out: Problem[] = []
  const checkSrc = (src: unknown, nodeId: string, path: string) => {
    const o = remote(src)
    if (o !== undefined && !allowed.includes(o))
      out.push({
        code: 'POLICY_VIOLATION',
        message: `The image address is outside the origins the site declares for images (${o}).`,
        nodeId,
        path,
      })
  }
  const roots = [
    doc.header,
    doc.footer,
    ...doc.pages.map(p => p.root),
    ...doc.components.map(c => c.root),
  ]
  for (const root of roots)
    walk(root, n => {
      if (n.kind === 'image') checkSrc(n.props?.src, n.id, 'props.src')
      if (n.kind === 'instance' && isObj(n.overrides))
        for (const [part, ov] of Object.entries(n.overrides))
          if (isObj(ov) && isObj(ov.props))
            checkSrc(ov.props.src, n.id, `overrides.${part}.props.src`)
    })
  for (const comp of doc.components)
    for (const [vi, v] of (comp.variants ?? []).entries())
      if (isObj(v) && isObj(v.patch))
        for (const [part, ov] of Object.entries(v.patch))
          if (isObj(ov) && isObj(ov.props))
            checkSrc(
              ov.props.src,
              comp.root.id,
              `variants.${vi}.patch.${part}.props.src`,
            )
  return out
}

/** One notice for each backend on a host that anyone can put a service on. */
export function sharedHostNotices(doc: SiteDocument): string[] {
  const out: string[] = []
  for (const b of doc.backends ?? []) {
    let host = ''
    try {
      host = new URL(b.url).hostname
    } catch {
      continue
    }
    const shared = SHARED_HOSTS.find(h => host === h || host.endsWith(`.${h}`))
    if (shared)
      out.push(
        `The backend "${b.name}" is on ${host}, a host (${shared}) where anyone can publish a service. Check that the address is yours.`,
      )
  }
  return out
}

/** The names of the backends a list holds, whatever else is wrong with it. */
const backendNames = (backends: unknown): Set<unknown> =>
  new Set(
    Array.isArray(backends) ? backends.filter(isObj).map(b => b.name) : [],
  )

/** What `query` and `pattern` of a value may be. */
function checkAddress(
  v: Record<string, unknown>,
  at: string,
  queries: Set<unknown>,
  add: (code: Problem['code'], message: string, path: string) => void,
) {
  const { query, pattern } = v
  if (query !== undefined) {
    if (typeof query !== 'string' || !/^[\w-]{1,32}$/.test(query))
      add(
        'INVALID_DOCUMENT',
        'query is 1 to 32 letters, digits, dashes and underscores: the name before the = in the address.',
        `${at}.query`,
      )
    else if (queries.has(query))
      add(
        'INVALID_DOCUMENT',
        `Two values take "${query}" from the address: give each its own name.`,
        `${at}.query`,
      )
    queries.add(query)
    if (v.secret !== undefined)
      add(
        'POLICY_VIOLATION',
        'A secret cannot come from the address.',
        `${at}.query`,
      )
    else if (v.keep === 'view')
      add(
        'INVALID_DOCUMENT',
        'A value from the address is kept: set keep to "tab" or "visits".',
        `${at}.keep`,
      )
  }
  if (pattern === undefined) return
  const say = (message: string) =>
    add('INVALID_DOCUMENT', message, `${at}.pattern`)
  if (query === undefined)
    say('A pattern checks a value from the address: add query.')
  else if (v.type !== 'text')
    say(
      'A pattern checks a text: a number or a boolean from the address is checked already.',
    )
  else if (
    typeof pattern !== 'string' ||
    !pattern ||
    pattern.length > 200 ||
    !patternOk(pattern)
  )
    say(
      `The pattern of ${String(v.name).slice(0, 32)} is not a regular expression.`,
    )
  else if (slowPattern(pattern))
    say(
      `The pattern of ${String(v.name).slice(0, 32)} can hold the page up for minutes on a text that does not match, and a link can bring that text: do not repeat a group that itself repeats, as in (a+)+, unless each round starts or ends with a character of its own, as in (-[a-z]+)*; write what a part may not hold, as in [^,]*, instead of .*; and read a group again, as in \\1, at most once and in no repeat.`,
    )
}
/** As the page script builds it. */
const patternOk = (p: string) => {
  try {
    return !!new RegExp(`^(?:${p})$`, 'u') && !!new RegExp(p, 'u')
  } catch {
    return false
  }
}

/** One notice for each text that any link can write where the site shows it: a value with `query`, no `pattern`, and a binding that reads it. */
export function linkTextNotices(doc: SiteDocument): string[] {
  const shown = new Set<unknown>()
  const visit = (x: unknown): void => {
    if (Array.isArray(x)) x.forEach(visit)
    else if (isObj(x)) {
      if (x.from === 'value') shown.add(x.field)
      Object.values(x).forEach(visit)
    }
  }
  visit([
    doc.header,
    doc.footer,
    doc.pages.map(p => p.root),
    doc.components.map(c => [c.root, c.variants]),
  ])
  return (doc.values ?? [])
    .filter(
      v =>
        v.type === 'text' &&
        v.query !== undefined &&
        v.pattern === undefined &&
        shown.has(v.name),
    )
    .map(v => `Anyone can write this text in a link: give ${v.name} a pattern.`)
}

/** One notice for each field that sets a kept value a request sends, and does not show it: after a new load the field is empty and the old words are sent. */
export function unshownValueNotices(doc: SiteDocument): string[] {
  const kept = new Map(
    (doc.values ?? []).flatMap(v =>
      v.keep === 'view' || v.secret ? [] : [[v.name, v] as const],
    ),
  )
  const sent = new Set<unknown>()
  const fields: Node[] = []
  const see = (w: Node) => {
    if (w.kind === 'field') fields.push(w)
    if (isObj(w.live?.send))
      for (const s of Object.values(w.live.send))
        if (isObj(s) && 'value' in s) sent.add(s.value)
  }
  if (kept.size)
    for (const root of [
      ...chromeRoots(doc),
      ...doc.pages.map(p => p.root),
      ...doc.components.map(c => c.root),
    ])
      walk(root, see)
  const out = new Set<string>()
  for (const w of fields)
    for (const t of Array.isArray(w.on) ? w.on : []) {
      const d = t?.do as { value?: string; from?: unknown } | undefined
      const v = d?.from !== undefined && sent.has(d.value) && kept.get(d.value!)
      if (!v) continue
      const prop = v.type === 'boolean' ? 'checked' : 'value'
      if (w.bind?.[prop]?.field === v.name) continue
      out.add(
        `The field "${w.id}" sets "${v.name}", which the browser keeps, and does not show it: after a new load the field is empty and the old answer is still sent. Give ${
          // a box may mean consent, and only the visitor ticks one
          prop === 'checked'
            ? ''
            : `the field "bind": { "value": { "from": "value", "field": "${v.name}" } }, or `
        }the value "keep": "view".`,
      )
    }
  return [...out]
}

/** The problems of the `values` and `liveSources` keys. Run after the backends are known to be a list. */
function checkValues(doc: Record<string, unknown>, out: Problem[]) {
  const add = (code: Problem['code'], message: string, path: string) =>
    void out.push({ code, message, path })
  const backends = backendNames(doc.backends)
  const { values, liveSources } = doc
  if (values !== undefined) {
    if (!Array.isArray(values))
      add('INVALID_DOCUMENT', 'The values must be a list.', 'values')
    else if (values.length > MAX_VALUES)
      add(
        'RESOURCE_LIMIT_EXCEEDED',
        `A site declares at most ${MAX_VALUES} values.`,
        'values',
      )
    else {
      const names = new Set<unknown>()
      const queries = new Set<unknown>()
      values.forEach((v: unknown, i) => {
        const at = `values.${i}`
        if (!isObj(v))
          return add('INVALID_DOCUMENT', 'A value must be an object.', at)
        for (const k of Object.keys(v))
          if (!VALUE_KEYS.has(k))
            add(
              'INVALID_DOCUMENT',
              `A value has a field this version does not know: ${k.slice(0, 40)}.`,
              `${at}.${k.slice(0, 40)}`,
            )
        if (!nameOk(v.name))
          add(
            'INVALID_DOCUMENT',
            'A value name is a lower-case letter and then up to 31 letters or digits.',
            `${at}.name`,
          )
        else if (names.has(v.name))
          add(
            'INVALID_DOCUMENT',
            'Two values have the same name.',
            `${at}.name`,
          )
        else names.add(v.name)
        if (v.type !== 'text' && v.type !== 'number' && v.type !== 'boolean')
          add(
            'INVALID_DOCUMENT',
            'A value is text, a number or a boolean.',
            `${at}.type`,
          )
        else if (
          !(v.type === 'text'
            ? typeof v.initial === 'string' && v.initial.length <= 200
            : v.type === 'number'
              ? isNum(v.initial, -1e12, 1e12)
              : typeof v.initial === 'boolean')
        )
          add(
            'INVALID_DOCUMENT',
            `The start of a ${v.type} value must be a ${v.type === 'text' ? 'text of at most 200 characters' : v.type === 'number' ? 'number' : 'boolean'}.`,
            `${at}.initial`,
          )
        if (v.keep !== 'view' && v.keep !== 'tab' && v.keep !== 'visits')
          add(
            'INVALID_DOCUMENT',
            'A value is kept for the view, the tab or across visits.',
            `${at}.keep`,
          )
        if (v.secret !== undefined) {
          const s = v.secret
          if (!isObj(s) || Object.keys(s).some(k => k !== 'backend'))
            add('INVALID_DOCUMENT', 'A secret is { backend }.', `${at}.secret`)
          else if (!backends.has(s.backend))
            add(
              'UNKNOWN_SOURCE',
              'A secret names a backend the site has not declared.',
              `${at}.secret.backend`,
            )
          if (v.keep === 'visits' || v.type !== 'text')
            add(
              'POLICY_VIOLATION',
              'A secret is text kept for the view or the tab, never across visits.',
              at,
            )
        }
        checkAddress(v, at, queries, add)
      })
    }
  }
  if (liveSources !== undefined) {
    if (!Array.isArray(liveSources))
      add('INVALID_DOCUMENT', 'The liveSources must be a list.', 'liveSources')
    else if (liveSources.length > MAX_LIVE_SOURCES)
      add(
        'RESOURCE_LIMIT_EXCEEDED',
        `A site declares at most ${MAX_LIVE_SOURCES} live sources.`,
        'liveSources',
      )
    else {
      const names = new Set<unknown>()
      liveSources.forEach((s: unknown, i) => {
        const at = `liveSources.${i}`
        if (!isObj(s))
          return add('INVALID_DOCUMENT', 'A live source must be an object.', at)
        for (const k of Object.keys(s))
          if (!SOURCE_KEYS.has(k))
            add(
              'INVALID_DOCUMENT',
              `A live source has a field this version does not know: ${k.slice(0, 40)}.`,
              `${at}.${k.slice(0, 40)}`,
            )
        if (!nameOk(s.name))
          add(
            'INVALID_DOCUMENT',
            'A live source name is a lower-case letter and then up to 31 letters or digits.',
            `${at}.name`,
          )
        else if (names.has(s.name))
          add(
            'INVALID_DOCUMENT',
            'Two live sources have the same name.',
            `${at}.name`,
          )
        else names.add(s.name)
        if (!backends.has(s.backend))
          add(
            'UNKNOWN_SOURCE',
            'A live source names a backend the site has not declared.',
            `${at}.backend`,
          )
        if (!pathOk(s.path))
          add(
            'POLICY_VIOLATION',
            'A live source path begins with one slash and holds plain segments: no query, fragment, "//", "." or "..".',
            `${at}.path`,
          )
        if (s.method !== undefined && s.method !== 'GET' && s.method !== 'POST')
          add('INVALID_DOCUMENT', 'method is GET or POST.', `${at}.method`)
        if (s.cookies !== undefined && s.cookies !== true)
          add('INVALID_DOCUMENT', 'cookies must be true.', `${at}.cookies`)
      })
    }
  }
}

const GRANT_KEYS = new Set(['island', 'source'])

/**
 * The problems of the `grants` key: a list of `{ island, source }`, each naming an island the registry holds and a live source the site
 * declares, and the source one that only reads. A framed island reads; it never changes data.
 */
function checkGrants(
  doc: Record<string, unknown>,
  out: Problem[],
  registry?: Registry,
) {
  const add = (code: Problem['code'], message: string, path: string) =>
    void out.push({ code, message, path })
  const { grants, liveSources } = doc
  if (grants === undefined) return
  if (!Array.isArray(grants))
    return add('INVALID_DOCUMENT', 'The grants must be a list.', 'grants')
  if (grants.length > MAX_GRANTS)
    return add(
      'RESOURCE_LIMIT_EXCEEDED',
      `A site declares at most ${MAX_GRANTS} grants.`,
      'grants',
    )
  const sources = new Map(
    (Array.isArray(liveSources) ? liveSources : [])
      .filter(isObj)
      .map(s => [s.name, s]),
  )
  const pairs = new Set<string>()
  grants.forEach((g: unknown, i) => {
    const at = `grants.${i}`
    if (
      !isObj(g) ||
      Object.keys(g).some(k => !GRANT_KEYS.has(k)) ||
      typeof g.island !== 'string' ||
      typeof g.source !== 'string'
    )
      return add(
        'INVALID_DOCUMENT',
        'A grant is { island, source }, both names, and nothing else.',
        at,
      )
    const key = `${g.island}\0${g.source}`
    if (pairs.has(key))
      return add('INVALID_DOCUMENT', 'Two grants are the same.', at)
    pairs.add(key)
    if (registry && !registry.island(g.island))
      add(
        'UNKNOWN_SOURCE',
        `A grant names the island "${g.island.slice(0, 40)}", which no plug-in registers.`,
        `${at}.island`,
      )
    const s = sources.get(g.source)
    if (!s)
      add(
        'UNKNOWN_SOURCE',
        `A grant names the source "${g.source.slice(0, 40)}", which the site has not declared.`,
        `${at}.source`,
      )
    else if (s.method === 'POST')
      add(
        'POLICY_VIOLATION',
        'A framed island reads; it does not change data. A POST source cannot be granted.',
        `${at}.source`,
      )
  })
}

/** `action` belongs to runtime surfaces. */
export function siteActionProblems(
  doc: SiteDocument,
  registry: Registry,
): Problem[] {
  const out: Problem[] = []
  eachNode(doc, registry.limits.depth, w => {
    if (w.action !== undefined)
      out.push({
        code: 'POLICY_VIOLATION',
        message: 'Only a runtime surface can have an action.',
        rule: 'surface.action',
        nodeId: idOf(w),
        path: 'action',
      })
  })
  return out
}
