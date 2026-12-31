import { idsOn, sectionsNamed } from '../document/sections.ts'
import { asDrawn } from '../document/languages.ts'
import { isObj } from '../document/rules.ts'
import type { SiteDocument } from '../document/index.ts'
import type { BuiltPage } from '../data/index.ts'
import { sha256BytesHex } from '../registry/sha256.ts'
import { SCRIPTS_DIGEST } from '../scripts/scriptsMin.ts'
import { FRAMEWORK_VERSION } from './identity.ts'
import type { Links } from './links.ts'
import { lives } from '../validate/effects.ts'
import type {
  CompiledPage,
  CompileOptions,
  OtherPages,
  SiteStates,
} from './page.ts'
import type { SearchEntry } from './search.ts'

/** What the compile of one page gives the site, as plain data: it can be written as JSON and read back. */
export type KeptPage = {
  page: Extract<CompiledPage, { ok: true }>
  /** The policy hashes of its scripts, in order. */
  hashes: string[]
  /** The WASM modules it uses. */
  wasm: {
    name: string
    sha256: string
    bytes: number
    transportBytes: number
  }[]
  twin?: string
  search?: SearchEntry[]
}

/** Where a build finds the pages of the last one. A page is asked for by a key of everything its compile reads. */
export type PageReuse = {
  /** What a key cannot read from the options: what the functions of `links` answer beside the address of a page, the code of the plug-ins, and Culm's own when it may change with no new version. */
  salt: string
  get(key: string): KeptPage | undefined
  set(key: string, page: KeptPage): void
  /**
   * For tests: what the compile of `page` is given in place of the site, its options and what it is told of the other pages, so a test
   * can notice a read that is not in the key (`__tests__/reuseGuard.ts`).
   */
  watch?(
    page: BuiltPage,
    doc: SiteDocument,
    options: CompileOptions,
    others: OtherPages,
  ): [SiteDocument, CompileOptions, OtherPages]
}

const hash = (s: string) => sha256BytesHex(new TextEncoder().encode(s))

/** Any option as text: a map, a set, bytes and a function too, which JSON would write as nothing. */
const written = (v: unknown): string =>
  JSON.stringify(v, (_, x: unknown) =>
    typeof x === 'function'
      ? ['function', String(x)]
      : x instanceof Map
        ? ['map', ...x]
        : x instanceof Set
          ? ['set', ...x]
          : x instanceof Uint8Array
            ? ['bytes', sha256BytesHex(x)]
            : typeof x === 'number' && !Number.isFinite(x)
              ? ['number', String(x)]
              : x,
  ) ?? ''

/** What a page is always told of the others: which there are, and where. */
export const TOLD = [
  'id',
  'slug',
  'on',
  'notFound',
  'each',
  'translationOf',
  'lang',
] as const
/** Whether blocks, as `written` puts them, may draw more of the pages than that: a menu and a search list show their words. */
export const drawsPages = (blocks: string): boolean =>
  /"kind":"menu"|"search":\{/.test(blocks)

const toolsRead = (doc: SiteDocument) => {
  const { nodes, loads } = lives(doc)
  return [nodes.map(n => [n.id, n.live, n.repeat]), loads]
}

/**
 * The key of each page of a site: a SHA-256 of the page, the rows of every source it can name, the rest of the site without the other
 * pages' blocks, the options, the plug-ins and this version of Culm. What other pages say of themselves, as a title, is in it only when the page can draw it (`drawsPages`). Two answers come from the blocks of other pages, so they are in it
 * as answers: which parts of this page others link to, and whether the parts this one links to are there.
 */
export function pageKeys(
  doc: SiteDocument,
  options: CompileOptions,
  links: Pick<Links, 'page' | 'form'>,
  more: {
    salt: string
    /** What else a kept page depends on. */
    also: unknown
    asked: ReadonlyMap<string, ReadonlySet<string>>
    states: SiteStates
  },
): (page: BuiltPage) => string {
  const { registry: r, data, links: given, ...rest } = options
  const rows = isObj(data?.rows) ? data.rows : {}
  const ids = new Map<string, ReturnType<typeof idsOn>>()
  /** Each part of a page of the site that `v` names, and what is there. */
  const answers = (v: unknown) =>
    [...sectionsNamed(v, doc.pages)].flatMap(([slug, named]) => {
      const on = ids.get(slug) ?? idsOn(doc, slug, asDrawn)
      ids.set(slug, on)
      return [...named].sort().map(id => [slug, id, on.get(id) ?? ''])
    })
  const { pages, header, footer, components, ...site } = doc
  // a language changes what the header and the footer draw, and may name a source there
  const strips = written([header, footer, components, site.languages])
  const tool = r.toolScript()
  const shared = hash(
    written([
      FRAMEWORK_VERSION,
      SCRIPTS_DIGEST,
      more.salt,
      more.also,
      strips,
      site,
      pages.map(p => [TOLD.map(k => p[k]), links.page(p.slug)]),
      links.form?.(),
      given,
      rest,
      data?.values,
      // what a tool says of itself follows what live blocks anywhere on the site do (`quiet`, `sendsAlone`)
      doc.agents?.tools === true && toolsRead(doc),
      answers([header, footer, components, site, rows, data?.values]),
      { ...more.states, held: [...more.states.held].sort() },
      [
        r.plugins(),
        r.kinds(),
        // a folder's rows are the sample of their source too; no compile reads it
        r.sources().map(s => ({ ...s, sample: undefined })),
        r.effects(),
        r.islands(),
        r.styles(),
        // not the whole of it: the integrity is made from the code, and a registry of `@culmjs/surface/client` has none
        [tool?.plugin, tool?.code, tool?.more?.code],
        r.limits,
        r.gpu,
      ],
    ]),
  )
  const everyPage = drawsPages(strips)
  const words = hash(
    written(
      pages.map((p: BuiltPage) => ({ ...p, root: undefined, row: undefined })),
    ),
  )
  const sources = Object.entries(rows).map(([name, list]) => ({
    name: JSON.stringify(name),
    rows: hash(written(list)),
  }))
  return page => {
    const own = written(page)
    return hash(
      written([
        shared,
        own,
        (everyPage || drawsPages(own)) && words,
        answers(page.root),
        [...(more.asked.get(page.slug) ?? [])].sort(),
        sources.filter(s => own.includes(s.name) || strips.includes(s.name)),
      ]),
    )
  }
}
