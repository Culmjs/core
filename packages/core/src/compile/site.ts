import { asDrawn, chromeRoots, langOf } from '../document/languages.ts'
import { searchOf } from '../document/search.ts'
import { href } from './links.ts'
import { pageKeys, type KeptPage, type PageReuse } from './reuse.ts'
import { searchEntries, searchPath, type SearchEntry } from './search.ts'
import { pageSource, type BuiltPage } from '../data/index.ts'
import { feedXml, FEED_PATH, type Feed } from './feed.ts'
import { pageUrl, sitemap } from './pageHead.ts'
import { redirectProblems } from '../validate/redirects.ts'
import { sectionsAsked } from '../document/sections.ts'
import { walk, type Problem, type SiteDocument } from '../document/index.ts'
import { llmsFull, llmsIndex, twinHref, twinPath } from './llms.ts'
import { writeMarkdown } from './markdown.ts'
import type { HtmlNode } from './html.ts'
import { GPU_HOST_PATH } from '../scripts/index.ts'
import { SCHEME_SCRIPT } from '../scripts/scriptsMin.ts'
import { BUDGETS, byteLength, type PageStats } from './budgets.ts'
import { beaconOf } from './beacon.ts'
import { vendorsOf } from './vendors.ts'
import { withPolicy } from './gpuPolicy.ts'
import { formSource, policyHeader, sitePolicy } from './policy.ts'
import {
  alternatesOf,
  build,
  failed,
  checkedInput,
  type CompiledPage,
  type CompileOptions,
  type OtherPages,
  partsOf,
  resolve,
  statesOf,
} from './page.ts'

export type Manifest = {
  schemaVersion: 1
  /** The files, by page. */
  pages: { id: string; path: string }[]
  /** Each script by name: its size (the largest of the pages that carry it) and the pages that carry it. */
  scripts: { name: string; bytes: number; pages: string[] }[]
  /** Each page's inline style, named by the page. */
  styles: { name: string; bytes: number; pages: string[] }[]
  /** Inert definition bytes delivered in each page that uses them, never JS prices. */
  gpuData?: ({ page: string } & NonNullable<PageStats['gpuData']>)[]
  /** Used WebAssembly modules by effect name, when any rendered live page runs one. */
  wasmModules?: {
    name: string
    sha256: string
    bytes: number
    transportBytes: number
    pages: string[]
  }[]
  /** Present only when the site opted into vendor scripts: the vendors whose origins widen the policy (`script-src` lists their hosts beside the hashes). */
  policy?: { widened: string[] }
  /** The build identity; the caller that writes a bundle sets it. `compileSite` leaves it unset. */
  build?: string
}

export type CompiledSite = {
  files: { path: string; content: string }[]
  /** The policy every page carries in its `<meta>`: what a `<meta>` can carry. `policyHeader` is the same with what only a header can. */
  policy: string
  /** Where policy violation reports go, when a backend takes them. */
  reportUri?: string
  manifest: Manifest
  /** The pages that carry a tool table, with its bytes. Not written to the manifest. */
  toolPages: {
    id: string
    tableBytes: number
    /** It loads the second tool script too. */
    more?: true
  }[]
  /** On a site with `navigation: "swap"`: how many pages are built, and those that load in full, with why. Not written to the manifest. */
  swap?: { pages: number; full: { title: string; why: string[] }[] }
  /** The page module of `@culmjs/surface`: its bytes, its ceiling and the pages that load it; absent when none does. Not written to the manifest. */
  surface?: {
    bytes: number
    limit: number
    pages: string[]
    /** The bytes and the ceiling of the script that makes page tools of it, where a page offers its act. */
    tools?: { bytes: number; limit: number }
  }
  /** The `Cache-Control` of each page whose `cache` is set, at the address `_headers` names; absent when none is. */
  cache?: { path: string; value: string }[]
  /** The index of the search in each language that has a search list: its file, its bytes and its sections. */
  search?: { path: string; bytes: number; sections: number }[]
  /** How many pages were taken from the last build as they were, when `reuse` is given. */
  reused?: number
  /** What a page draws less of than it asks for; the site is still built. */
  notices?: Problem[]
  /** Each old address with its new one, written as the site links to it: what a host is told, in its own file. */
  redirects?: { from: string; to: string }[]
  problems: Problem[]
}

type WasmModule = NonNullable<Manifest['wasmModules']>[number]

/** A search index or an `llms-full.txt` of more bytes than this is advised about. */
const FILE_ADVISED = 1_000_000

const cacheControl = (c: boolean | number) =>
  c === false
    ? 'no-store'
    : c === true
      ? 'public, max-age=0, must-revalidate'
      : `public, max-age=${c}`

/** The file a page is built to: a slug is a validated site path, so distinct slugs are distinct files. */
const htmlPath = (page: Pick<BuiltPage, 'slug' | 'notFound'>) =>
  page.notFound
    ? '404.html'
    : page.slug === '/'
      ? 'index.html'
      : `${page.slug.slice(1)}/index.html`

/**
 * One page and what the site takes of it, all of which is kept for the next build. It stands outside `compileSite`, so that it reads
 * nothing but what it is given: each argument is in the key of the page (`pageKeys`), and a new one belongs there too.
 */
export function compileOne(
  doc: SiteDocument,
  page: BuiltPage,
  options: CompileOptions,
  effects: ReturnType<typeof checkedInput>['effects'],
  others: OtherPages,
  also: { llms: boolean; searches: boolean },
): Omit<KeptPage, 'page'> & { page: CompiledPage } {
  const keep: { tree?: HtmlNode; twin?: string } =
    also.llms && !page.notFound
      ? { twin: twinHref(resolve(doc, options).links.page(page.slug), doc.url) }
      : {}
  const hashes = new Set<string>()
  const modules = new Map<string, WasmModule>()
  const r = build(
    doc,
    page,
    { ...options, mode: 'live' },
    effects,
    hashes,
    modules,
    keep,
    others,
  )
  // a twin that cannot be written is this page's problem, like any other page failure
  const tree = r.ok ? keep.tree : undefined
  const to =
    also.searches && href({ page: page.slug }, doc, resolve(doc, options).links)
  return {
    page: r,
    hashes: [...hashes],
    wasm: [...modules.values()].map(
      ({ name, sha256, bytes, transportBytes }) => ({
        name,
        sha256,
        bytes,
        transportBytes,
      }),
    ),
    ...(also.llms && tree
      ? { twin: writeMarkdown(tree, { title: page.title }) }
      : {}),
    ...(to && tree ? { search: searchEntries(page, to, tree) } : {}),
  }
}

/**
 * Every page that is on, as a file: `index.html` for the slug `/`, `<slug>/index.html` for the rest. A page that fails is left out and its problems come back
 * with the page's path in front; so do the ceilings a page that compiled passes. The site is compiled for the live site: `mode` is not an option here.
 */
export function compileSite(
  doc: SiteDocument,
  options: CompileOptions,
  more?: {
    llms?: true
    feed?: Feed
    reuse?: PageReuse
    /** Culm's own (`planTwice`): what the check of this very document with this registry gave, so it is not made again. */
    checked?: Parameters<typeof checkedInput>[3]
  },
): CompiledSite {
  const files: { path: string; content: string }[] = []
  const search: NonNullable<CompiledSite['search']> = []
  const titled: Parameters<typeof llmsIndex>[0]['pages'] = []
  const twins: Parameters<typeof llmsFull>[1] = []
  const manifest: Manifest = {
    schemaVersion: 1,
    pages: [],
    scripts: [],
    styles: [],
  }
  // All pages use the same checked factory results.
  let invalid: Problem[]
  let effects: ReturnType<typeof checkedInput>['effects']
  try {
    const checked = checkedInput(doc, options, undefined, more?.checked)
    doc = checked.doc
    effects = checked.effects
    invalid = checked.problems.length
      ? checked.problems
      : redirectProblems(doc, true)
  } catch (e) {
    invalid = failed('site', e)
  }
  if (invalid.length)
    return {
      files,
      policy: sitePolicy({ scriptHashes: [] }),
      manifest,
      toolPages: [],
      problems: invalid,
    }
  const problems: Problem[] = []
  const notices: Problem[] = []
  const live = { ...options, mode: 'live' as const }
  const hashes = new Set<string>()
  let worker = false
  let wasm = false
  let fetchSelf = false
  let loadedNav = false
  const embeds = new Set<string>()
  const formTo = new Set<string>()
  const wasmModules = new Map<string, WasmModule>()
  const assets = new Map<string, string>()
  const toolPages: CompiledSite['toolPages'] = []
  let surface: CompiledSite['surface']
  const cache: NonNullable<CompiledSite['cache']> = []
  const full: NonNullable<CompiledSite['swap']>['full'] = []
  function price(name: string, bytes: number, page: string) {
    const known = manifest.scripts.find(s => s.name === name)
    if (known) {
      known.bytes = Math.max(known.bytes, bytes)
      known.pages.push(page)
    } else manifest.scripts.push({ name, bytes, pages: [page] })
  }
  // every page draws the header and footer, so a problem at one of their nodes is said by the first page only
  const shared = new Set<string>()
  for (const tree of [doc.header, doc.footer]) walk(tree, w => shared.add(w.id))
  const said = new Set<string>()
  // and pages made from the rows of one source say a problem they share once
  const once = (id: string) => (p: Problem) => {
    const both = p.nodeId !== undefined && shared.has(p.nodeId)
    if (!both && pageSource(id) === id) return true
    const key = `${both ? '' : pageSource(id)} ${p.code} ${p.nodeId} ${p.path} ${p.message}`
    return !said.has(key) && !!said.add(key)
  }
  const urls: Parameters<typeof sitemap>[0] = []
  const { links } = resolve(doc, options)
  // the index is written only for a site with a search list
  let searches = false
  for (const tree of [
    ...chromeRoots(doc),
    ...doc.pages.map(p => p.root),
    ...doc.components.map(c => c.root),
  ])
    walk(tree, w => void (searches ||= !!searchOf(w)))
  const index = new Map<string, SearchEntry[]>()
  const searched = new Set<string>()
  const asked = sectionsAsked(doc, options.data?.rows)
  const states = statesOf(doc)
  const partAt = partsOf(doc, asDrawn)
  const also = { llms: !!more?.llms, searches }
  let reused = 0
  const keyOf =
    more?.reuse &&
    pageKeys(doc, options, links, {
      salt: more.reuse.salt,
      also,
      asked,
      states,
    })
  for (const page of doc.pages) {
    if (!page.on) continue
    let r: CompiledPage
    const key = keyOf?.(page)
    let one = key === undefined ? undefined : more!.reuse!.get(key)
    if (one) reused++
    else {
      try {
        const others = {
          asked: asked.get(page.slug),
          states,
          partAt,
        }
        const [from, how, told] = more?.reuse?.watch?.(
          page,
          doc,
          live,
          others,
        ) ?? [doc, live, others]
        const made = compileOne(from, page, how, effects, told, also)
        r = made.page
        if (made.page.ok) {
          one = { ...made, page: made.page }
          if (key !== undefined) more?.reuse?.set(key, one)
        }
      } catch (e) {
        r = { ok: false, problems: failed(page.id, e) }
      }
    }
    r = one?.page ?? r!
    const at = (p: Problem): Problem => ({
      ...p,
      path:
        p.path === undefined
          ? `pages.${pageSource(page.id)}`
          : `pages.${pageSource(page.id)}.${p.path}`,
    })
    problems.push(...r.problems.filter(once(page.id)).map(at))
    if (!r.ok || !one) continue
    one.hashes.forEach(h => hashes.add(h))
    for (const m of one.wasm) {
      const id = `${m.name}:${m.sha256}`
      const known = wasmModules.get(id)
      if (known) known.pages.push(page.id)
      else wasmModules.set(id, { ...m, pages: [page.id] })
    }
    notices.push(...(r.notices ?? []).filter(once(page.id)).map(at))
    worker ||= r.scripts.some(s => s.worker)
    wasm ||= !!r.gpu?.usesWasm
    fetchSelf ||= r.fetch === 'self'
    loadedNav ||= r.scripts.some(s => s.name === 'nav')
    r.embeds.forEach(e => embeds.add(e))
    r.formTo.forEach(f => formTo.add(f))
    const path = htmlPath(page)
    const url = page.notFound ? undefined : pageUrl(doc, page, links)
    if (url) {
      // as the page's own head has them
      const alternates = (
        options.alternates ??
        (doc.languages && alternatesOf(doc, page, options))
      )?.map(a => ({ code: a.code, href: new URL(a.href, doc.url).href }))
      urls.push({ url, ...(alternates && { alternates }) })
    }
    if (searches) {
      // the language each page asks its index in
      const lang = options.lang ?? langOf(doc, page)
      if (r.scripts.some(s => s.name === 'search')) searched.add(lang)
      if (one.search)
        index.set(lang, [...(index.get(lang) ?? []), ...one.search])
    }
    if (r.fullLoad) full.push({ title: page.title, why: r.fullLoad })
    files.push({ path, content: r.html })
    if (!page.notFound) {
      const at = twinHref(links.page(page.slug), doc.url)
      if (one.twin !== undefined)
        twins.push({ path: twinPath(path), href: at, content: one.twin })
      titled.push({
        title: page.title,
        path,
        href: at,
        description: page.description,
      })
    }
    manifest.pages.push({ id: page.id, path })
    const kept = page.cache ?? doc.cache
    // a folder's index.html is served at the address with the slash; a slug holds only a-z, 0-9 and dashes, so no host reads a character of it as a pattern
    if (kept !== undefined && !page.notFound)
      cache.push({
        path: page.slug === '/' ? '/' : `${page.slug}/`,
        value: cacheControl(kept),
      })
    if (r.stats.toolTableBytes !== undefined)
      toolPages.push({
        id: page.id,
        tableBytes: r.stats.toolTableBytes,
        ...(r.scripts.some(s => s.name === 'tool-more') && { more: true }),
      })
    if (r.stats.scriptBytes.surface)
      // one module for the whole site, so each page has the same bytes
      (surface ??= {
        bytes: r.stats.scriptBytes.surface,
        limit: BUDGETS.surface,
        pages: [],
      }).pages.push(page.id)
    const makes = r.assets?.find(
      a =>
        a.path ===
        r.scripts.find(s => s.name === 'tool-surface')?.src?.slice(1),
    )
    if (surface && makes)
      surface.tools = {
        bytes: byteLength(makes.content),
        limit: BUDGETS.surfaceTools,
      }
    if (r.stats.gpuData)
      (manifest.gpuData ??= []).push({ page: page.id, ...r.stats.gpuData })
    manifest.styles.push({
      name: page.id,
      bytes: r.stats.styleBytes,
      pages: [page.id],
    })
    // a script written into the page is priced here; one the page loads is priced as the file it is, below
    for (const s of r.scripts)
      if (s.code !== undefined) price(s.name, byteLength(s.code), page.id)
      else if ('bytes' in s && s.bytes !== undefined)
        price(s.name, s.bytes as number, page.id)
    // the scheme restore is written into the page, not listed in `scripts`
    if (r.scheme) price('scheme', byteLength(SCHEME_SCRIPT), page.id)
    for (const asset of r.assets ?? []) {
      assets.set(asset.path, asset.content)
      price(
        asset.path === GPU_HOST_PATH
          ? 'gpuHost'
          : (r.scripts.find(s => s.src === `/${asset.path}`)?.name ??
              asset.path),
        byteLength(asset.content),
        page.id,
      )
    }
  }
  if (wasmModules.size) manifest.wasmModules = [...wasmModules.values()]
  const vended = vendorsOf(options.analytics)
  // a site that opted into a vendor script says so in its manifest: its policy is no longer hashes only
  if (vended.names.length) manifest.policy = { widened: vended.names }
  const policy = sitePolicy({
    scriptHashes: hashes,
    // only a page that loaded nav can swap, and only then does a page fetch its neighbours
    navigation: loadedNav,
    fetchSelf: fetchSelf || searched.size > 0,
    worker,
    wasm,
    backends: doc.backends,
    origins: doc.origins,
    assetOrigins: options.assetOrigins,
    frameOrigins: options.frameOrigins,
    embeds: [...embeds],
    // a form with no address posts to its own page
    formAction: [formSource(options.links?.form?.()) ?? "'self'", ...formTo],
    connect: beaconOf(options.analytics).connect,
    vendorOrigins: vended.origins,
  })
  const feed =
    more?.feed &&
    feedXml(
      doc,
      more.feed,
      options.data?.rows,
      options.registry.source(more.feed.source)?.fields,
      links.page,
    )
  if (feed) {
    problems.push(...feed.problems)
    notices.push(...feed.notices)
  }
  const reporter = doc.backends?.find(b => b.reports)
  const reportUri = reporter && `${reporter.url}/csp-report`
  if (files.length) {
    for (const page of files) page.content = withPolicy(page.content, policy)
    for (const [path, content] of assets) files.push({ path, content })
    for (const lang of searched) {
      const entries = index.get(lang) ?? []
      const file = { path: searchPath(lang), content: JSON.stringify(entries) }
      const bytes = byteLength(file.content)
      files.push(file)
      search.push({ path: file.path, bytes, sections: entries.length })
      if (bytes > FILE_ADVISED)
        notices.push({
          code: 'RESOURCE_LIMIT_EXCEEDED',
          path: 'search',
          measured: bytes,
          limit: FILE_ADVISED,
          message: `The search index ${file.path} is ${bytes} bytes, which each visitor who searches loads. Give the pages nobody searches for "search": false.`,
        })
    }
    files.push({
      path: '_headers',
      content: `/*\n  Content-Security-Policy: ${policyHeader({ policy, reportUri })}\n${cache.map(c => `${c.path}\n  Cache-Control: ${c.value}\n`).join('')}`,
    })
    if (urls.length) files.push({ path: 'sitemap.xml', content: sitemap(urls) })
    if (feed?.content !== undefined)
      files.push({ path: FEED_PATH, content: feed.content })
    if (more?.llms) {
      const about = {
        name: doc.name,
        summary: titled.find(p => p.path === 'index.html')?.description,
      }
      files.push(...twins.map(({ path, content }) => ({ path, content })))
      files.push({
        path: 'llms.txt',
        content: llmsIndex({ ...about, pages: titled }),
      })
      const full = { path: 'llms-full.txt', content: llmsFull(about, twins) }
      const bytes = byteLength(full.content)
      files.push(full)
      if (bytes > FILE_ADVISED)
        notices.push({
          code: 'RESOURCE_LIMIT_EXCEEDED',
          path: 'llms',
          measured: bytes,
          limit: FILE_ADVISED,
          message: `llms-full.txt is ${bytes} bytes, which a reader that asks for it loads whole. The file of each page, listed in llms.txt, has the same words.`,
        })
    }
  }
  if (!doc.pages.some(p => p.on && p.slug === '/'))
    problems.push({
      code: 'INVALID_DOCUMENT',
      path: 'pages',
      message: 'No page that is on has the slug "/".',
    })
  return {
    files,
    policy,
    ...(reportUri && { reportUri }),
    manifest,
    toolPages,
    ...(doc.navigation === 'swap' && {
      swap: { pages: manifest.pages.length, full },
    }),
    ...(surface && { surface }),
    ...(cache.length && { cache }),
    ...(search.length && { search }),
    ...(more?.reuse && { reused }),
    ...(doc.redirects && {
      redirects: Object.entries(doc.redirects).map(([from, to]) => {
        const at = to.startsWith('/') ? to.search(/#|$/) : 0
        const full = at ? links.page(to.slice(0, at)) + to.slice(at) : to
        // a host name takes no percent escape: its letters go as punycode
        const next = /^https:\/\/[^/?#]*[^\x21-\x7e/?#]/.test(full)
          ? new URL(full).href
          : full
        return {
          from,
          // it goes into a header and a list of plain lines
          to: next.replace(/[^\x21-\x7e]+/gu, encodeURIComponent),
        }
      }),
    }),
    ...(notices.length && { notices }),
    problems,
  }
}
