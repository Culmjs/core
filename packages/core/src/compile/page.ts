import type { SiteParts } from './siteParts.ts'
import { pageParts, schemeTurns } from './schemeTurns.ts'
import {
  asDrawn,
  chromeRoots,
  inLanguage,
  langOf,
  translations,
} from '../document/languages.ts'
import { pageTags, shareImage } from './pageHead.ts'
import { SAFE_ID, domId } from './elementsBase.ts'
import { hasAddress, idsOn, sectionsAsked } from '../document/sections.ts'
import { gpuMotion, stepMotions } from '../document/tree.ts'
import {
  walk,
  type Node,
  type Problem,
  type SiteDocument,
  type SurfaceProfile,
} from '../document/index.ts'
import { choiceInfo } from '../document/choices.ts'
import { dropSamples } from '../document/samples.ts'
import { resolveHas } from '../document/has.ts'
import { nodeCanShow } from '../document/visibility.ts'
import {
  choices,
  frameOriginOk,
  isObj,
  originOk,
  urlOk,
  VALUE_WORD_MAX,
} from '../document/rules.ts'
import { isListTool } from '../document/listTools.ts'
import {
  builtPage,
  expand,
  rowPages,
  type BuiltPage,
  type Data,
} from '../data/index.ts'
import {
  checkRows,
  type DataSource,
  type Registry,
  type Row,
} from '../registry/index.ts'
import { integrityOf } from '../registry/island.ts'
import {
  PRINT_LIGHT_CSS,
  PRINT_CSS,
  SKIP_CSS,
  baseCss,
} from '../style/baseCss.ts'
import { darkOnScreen } from './shareRules.ts'
import { resolveStyles } from '../style/resolveStyles.ts'
import { stylesOf } from '../style/siteStyles.ts'
import type { SiteIcons } from './siteIcon.ts'
import { whenDecls } from '../document/layers.ts'
import {
  fontFaceCss,
  fontFamily,
  nodeFonts,
  type SiteFonts,
} from '../style/fonts.ts'
import type { FontRef } from '../document/index.ts'
import {
  BACK_SCRIPT,
  BASE_SCRIPT,
  CALENDAR_SCRIPT,
  DAYS_SCRIPT,
  EMAIL_SCRIPT,
  FOLLOW_SCRIPT,
  FORM_SCRIPT,
  KEYS_SCRIPT,
  LAYER_SCRIPT,
  READ_SCRIPT,
  FILM_SCRIPT,
  OPEN_SCRIPT,
  SAY_SCRIPT,
  SHARE_SCRIPT,
  SHORTCUT_SCRIPT,
  STATES_SCRIPT,
  TABS_SCRIPT,
  TIMELINE_SCRIPT,
  GPU_HOST_SCRIPT,
  GPU_LOADER_SCRIPT,
  GPU_HOST_PATH,
} from '../scripts/index.ts'
import { checkedCore, judgedAlready } from '../validate/validate.ts'
import type { SiteChecks } from '../validate/common.ts'
import { SITE } from '../validate/siteChecks.ts'
import {
  BUDGETS,
  byteLength,
  checkBudgets,
  type Limits,
  type PageStats,
} from './budgets.ts'
import {
  BEACON_INTEGRITY,
  BEACON_PATH,
  BEACON_SCRIPT,
  LIVE_INTEGRITY,
  LIVE_PATH,
  LIVE_SCRIPT,
  POLLING_SCRIPT,
  POLLING_INTEGRITY,
  ROWS_INTEGRITY,
  ROWS_PATH,
  ROWS_SCRIPT,
  NAV_INTEGRITY,
  NAV_PATH,
  NAV_SCRIPT,
  ISLANDS_SCRIPT,
  FRAME_SCRIPT,
  POINTER_INTEGRITY,
  POINTER_PATH,
  POINTER_SCRIPT,
  SCHEME_INTEGRITY,
  SCHEME_SCRIPT,
  PAGE_INTEGRITY,
  PAGE_PATH,
  PAGE_SCRIPT,
  LIST_INTEGRITY,
  LIST_PATH,
  LIST_SCRIPT,
  TOOLS_INTEGRITY,
  SEARCH_INTEGRITY,
  SEARCH_PATH,
  SEARCH_SCRIPT,
  TOOLS_PATH,
  TOOLS_SCRIPT,
  VENDORS_INTEGRITY,
  VENDORS_PATH,
  VENDORS_SCRIPT,
  PLAYBACK_TIMELINE_SCRIPT,
  TRIGGERS_TIMELINE_SCRIPT,
  HOVER_SCRIPT,
  PICTURES_SCRIPT,
} from '../scripts/scriptsMin.ts'
import { analyticsProblems } from '../validate/analytics.ts'
import { beaconOf, type Analytics } from './beacon.ts'
import { CONSENT_CSS, consentPrompt, vendorsOf } from './vendors.ts'
import { nameAnchors } from './anchor.ts'
import { baseGroups, directedTrapCss, scriptGroups } from './baseGroups.ts'
import { heaviest, shortCss } from './shortCss.ts'
import { el, labelOf, refusable } from './elementsBase.ts'
import {
  stateAttrs,
  toElements,
  pageTargets,
  type ElementCtx,
} from './elements.ts'
import { writeHtml, type HtmlNode } from './html.ts'
import {
  dotFile,
  href,
  knownMedia,
  type Alternate,
  type Links,
} from './links.ts'
import { planPictures, type Picture } from './pictures.ts'
import { prepareStyles } from './styles.ts'
import { SEARCH_CSS, TOOLS_CSS, type classNames } from './stylesRules.ts'
import { lowerRows, writeCounts } from './rows.ts'
import { motionCss } from './motion.ts'
import { lowerGpu } from './gpu.ts'
import { printsWhite } from './printInk.ts'
import type { CheckedEffect } from '../validate/gpu.ts'
import {
  executableHashes,
  joinScripts,
  inlineScripts,
  withPolicy,
  type PageScript,
} from './gpuPolicy.ts'
import {
  addressValues,
  countElements,
  isLive,
  lowerLive,
  sourceOf,
} from './live.ts'
import {
  islandAssets,
  islandScripts,
  islandTags,
  persistentProblems,
  usedFrames,
  usedIslands,
  type IslandUse,
} from './islands.ts'
import { siteStateOk } from '../document/app.ts'
import { formSource, sitePolicy } from './policy.ts'
import { lowerTools, toolMarks } from './tools.ts'
import { toolPlans } from '../validate/index.ts'
import { withWordings } from '../document/whenProps.ts'
import { offers } from '../document/follows.ts'

export type CompileOptions = {
  registry: Registry
  data?: Data
  /** `measure` is live plus a `data-id` on every node, for the probe; it is never written to a site. */
  mode?: 'live' | 'edit' | 'measure'
  links?: Links
  /** Confirmed local media pathnames. A missing poster keeps the authored background.
   * Without an inventory, posters use the checked local Links.file result. */
  availableMedia?: ReadonlySet<string>
  /** The size of each picture file, by the address the page names it with, and the `srcset` of one with smaller copies. A published
   * page then holds a picture's place while it loads and offers the copies. Core opens no file: the tools read these from the headers. */
  pictures?: ReadonlyMap<string, Picture>
  lang?: string
  fontBase?: string
  /** The fonts the site's folder holds (`up:<name>`), read by the tools; core opens no file. */
  fonts?: SiteFonts
  /** The icons the site's folder holds (`set:name`), read by the tools; core opens no file. */
  icons?: SiteIcons
  /** Origins of a host that serves the site's own files from elsewhere. They are added to the policy for images, fonts and media. */
  assetOrigins?: string[]
  /** The site's own ceilings, from `culm.json`; absent: the defaults in `BUDGETS`. */
  limits?: Limits
  /** The file the pages name as their icon, as a `Links.file` id: `favicon.ico` is `/assets/favicon.ico` on a folder site. It must be a local address and, with `availableMedia`, a file in it. */
  favicon?: string
  /** Tags a host adds to <head>, in every mode, after the title and before the style. Only these are taken: a `link` whose
   * `rel` is `canonical`, `alternate`, `icon`, `apple-touch-icon`, `me`, `author`, `license`, `privacy-policy` or
   * `terms-of-service`; a `meta`, unless it has `charset` or `http-equiv` or is `name="viewport"`; or a `script` whose only
   * attribute is `type: 'application/ld+json'` and whose content is a `json` raw. Attribute names are lower case and none
   * starts with `on`. No tag can run a script or change the policy, but some change page-wide behaviour: a `rel="icon"`
   * link can override Culm's favicon link, and a `meta` named `referrer` or `color-scheme` applies to the whole page. */
  head?: HtmlNode[]
  /** The page's `<title>`, as the host words it. Absent: `<page title> · <site name>`. Plain text of 1 to 200 characters
   * with no control characters (none of U+0000 to U+001F, U+007F to U+009F, U+2028 or U+2029), written escaped, in every mode. */
  title?: string
  /** Scripts a host runs, each written as its own inline <script> at the end of <body>, after Culm's own, and listed in
   * `script-src` by hash. Written in live and measure modes only; the editing canvas runs none. A text containing `</script`
   * (in any case), `<!--`, a carriage return or a NUL is refused. Under `navigation: "swap"`, a page with host scripts is
   * always loaded in full. */
  hostScripts?: string[]
  /** Origins a host's frames load from, added to `frame-src`: `https:` origins, and for development `http://localhost[:port]`
   * or `http://<labels>.localhost[:port]`. Origin form only: no path, query, fragment or credentials. */
  frameOrigins?: string[]
  /** The page in each of the site's languages: written as `<link rel="alternate" hreflang>` in <head>, and listed by a
   * `languages` menu. The current one is not passed: it is the alternate whose `code` is the page's `lang`. */
  alternates?: Alternate[]
  /** The services whose page views the page-view beacon counts (Plausible, Umami). With any, every live page loads `_culm/beacon.js`
   * (its hash in `script-src`) and `connect-src` opens to the origin of each service, and nothing else changes in the policy. Without,
   * or `{}`, no page changes. The editing canvas and a measured page load no script, so they send nothing.
   * `vendors` (GA4, Tag Manager, Meta Pixel, Fathom, Cloudflare), with `widenPolicy: true`, make every live page load `_culm/vendors.js`
   * (its hash in `script-src`), and the policy lists each vendor's origins from `VENDORS`: `script-src` is then no longer hashes only. */
  analytics?: Analytics
}

export type CompiledAsset = { path: string; content: string }
export type CompiledPage =
  | {
      ok: true
      html: string
      css: string
      scripts: PageScript[]
      assets?: CompiledAsset[]
      gpu?: { usesWasm: boolean }
      /** Present when the page writes the scheme restore script inline, which `scripts` does not list. */
      scheme?: true
      /** The embed providers the page uses. */
      embeds: string[]
      /** The `form-action` sources of the addresses its static forms post to. */
      formTo: string[]
      /** Present when the page draws an in-page island that reads its own site: the site policy then has `'self'` in `connect-src`. */
      fetch?: 'self'
      /** On a site with `navigation: "swap"`: why this page loads in full. Absent on a page that changes in place. */
      fullLoad?: string[]
      stats: PageStats
      problems: Problem[]
      /** What the page draws less of than it asks for; it is still built. */
      notices?: Problem[]
    }
  | { ok: false; problems: Problem[] }

/** The problem for a compile step that threw: the layout and style code can throw on a value that passed the checks. */
export const failed = (pageId: string, e: unknown): Problem[] => {
  let why = 'unknown error'
  try {
    // a thrown value can itself throw when read or printed
    why = `${e instanceof Error ? e.message : String(e)}`.slice(0, 300)
  } catch {}
  return [
    {
      code: 'INVALID_DOCUMENT',
      message: `Page "${pageId}" could not be compiled: ${why}`,
    },
  ]
}

/** Problems with the options, the document, or the rows supplied for a registered source; empty when the compile may go on. Every entry point checks through here. With `surface`, the document is judged as a runtime surface and each row of a keyed source needs its own key. */
export function checkedInput(
  doc: SiteDocument,
  options: CompileOptions,
  surface?: SurfaceProfile,
  known?: ReturnType<typeof checkedCore>,
) {
  // site-only, like `SITE`: a surface never reaches this function, so the sentences stay out of its client
  const analytics = analyticsProblems(options.analytics)
  const checked = checkedInputWith(
    doc,
    options,
    surface,
    SITE,
    surface ? undefined : (known ?? judgedAlready(doc, options.registry)),
    {
      problems: [
        ...optionProblems(options),
        ...alternateProblems(options.alternates, doc),
      ],
      rows: rowPages,
    },
  )
  return analytics.length
    ? { doc, problems: [...analytics, ...checked.problems] }
    : checked
}

/** `checkedInput` with the site's checks given, and the answer they gave where one is known: `compileSurface` passes neither, and naming `SITE` here would put every site check in its client. */
export function checkedInputWith(
  doc: SiteDocument,
  options: CompileOptions,
  surface: SurfaceProfile | undefined,
  site: SiteChecks | undefined,
  known?: ReturnType<typeof checkedCore>,
  /** What a page alone has: the problems of its own options, and the step that makes a page of each row. */
  page?: { problems: Problem[]; rows: typeof rowPages },
) {
  const { registry, data } = options
  const bad = page?.problems ?? fontBaseProblems(options.fontBase)
  const checked = known ?? checkedCore(doc, registry, surface, site)
  const problems = [...bad, ...checked.problems]
  if (problems.length || !checked.doc) return { doc, problems }
  const rows =
    isObj(data) && (isObj(data.rows) || Array.isArray(data.rows))
      ? data.rows
      : {}
  const wrong = registry
    .sources()
    .flatMap(s =>
      Object.hasOwn(rows, s.name) ? checkRows(s, rows[s.name], !!surface) : [],
    )
  // a page made from each row is those pages from here on
  const made =
    wrong.length || !page
      ? { doc: checked.doc, problems: wrong }
      : page.rows(checked.doc, rows as Data['rows'])
  return {
    doc: made.doc,
    effects: checked.effects,
    problems: made.problems,
  }
}

/** The problem for a page that expansion cut at the element or depth limit: the same for every entry point. `depth` is the registry's. */
export const cutProblems = (over: boolean, depth: number): Problem[] =>
  over
    ? [
        {
          code: 'RESOURCE_LIMIT_EXCEEDED',
          path: 'elements',
          message: `The page was cut at ${BUDGETS.elements} elements or ${depth} levels.`,
        },
      ]
    : []

/** One INVALID_NODE problem for each node whose bound tag loses words, so a Cyrillic or accented tag is not silently the untagged one. */
export const lostTagProblems = (
  lost: { id: string; words: string[] }[],
): Problem[] =>
  lost.map(({ id, words }) => ({
    code: 'INVALID_NODE',
    nodeId: id,
    path: 'bind.tag',
    message: `Its bound tag loses "${words
      .slice(0, 3)
      .map(x => x.slice(0, 20))
      .join(
        '", "',
      )}": a tag word is 1 to 32 of a-z, 0-9 and "-", at most 12 words. Change the field's words to plain ones, or bind another field.`,
  }))

/** A font address is written bare into `url(...)`: it must be a plain path or address. */
const fontBaseProblems = (f: unknown): Problem[] =>
  f === undefined ||
  (typeof f === 'string' && urlOk(f) && !/["'()\\;{}<>\s]/.test(f))
    ? []
    : [
        {
          code: 'INVALID_DOCUMENT',
          message: 'fontBase must be a plain path or web address.',
          path: 'fontBase',
        },
      ]
export function optionProblems(o: CompileOptions): Problem[] {
  const bad = (message: string, path: string): Problem => ({
    code: 'INVALID_DOCUMENT',
    message,
    path,
  })
  return [
    ...(o.mode === undefined ||
    o.mode === 'live' ||
    o.mode === 'edit' ||
    o.mode === 'measure'
      ? []
      : [bad('mode must be "live", "edit" or "measure".', 'mode')]),
    ...fontBaseProblems(o.fontBase),
    ...(o.assetOrigins === undefined ||
    (Array.isArray(o.assetOrigins) && o.assetOrigins.every(originOk))
      ? []
      : [
          bad(
            'assetOrigins must be a list of origins, like https://cdn.example.com.',
            'assetOrigins',
          ),
        ]),
    ...(o.limits === undefined ||
    (isObjLimit(o.limits) &&
      Object.keys(o.limits).every(k => k === 'css') &&
      (o.limits.css === undefined ||
        o.limits.css === false ||
        (Number.isInteger(o.limits.css) && o.limits.css >= 1)))
      ? []
      : [
          bad(
            'limits must be {} or { css } with css a whole number from 1, or false.',
            'limits',
          ),
        ]),
    ...(o.favicon === undefined || faviconHref(o)
      ? []
      : [
          bad(
            `favicon must name a file the site holds, at a local address. ${dotFile(o.favicon)}`.trim(),
            'favicon',
          ),
        ]),
    ...(o.title === undefined ||
    (typeof o.title === 'string' &&
      [...o.title].length <= 200 &&
      /^[^\x00-\x1f\x7f-\x9f\u2028\u2029]+$/.test(o.title))
      ? []
      : [bad('title must be plain text of 1 to 200 characters.', 'title')]),
    ...listProblems(
      o.head,
      'head',
      headTagOk,
      'head must be a list of link (canonical, alternate, icon, apple-touch-icon, me, author, license, privacy-policy, terms-of-service), meta (not http-equiv, charset or viewport) or application/ld+json script tags.',
    ),
    ...listProblems(
      o.hostScripts,
      'hostScripts',
      // `</script` is the rule `writeHtml` enforces, checked here so it never throws on host input. After `<!--`, a
      // `<script` puts the parser in its double-escaped state, where a later `</script>` (Culm's closing tag included) does
      // not end the element. The parser turns a `\r` into a line feed and a NUL into U+FFFD, so the hash would not match.
      s => typeof s === 'string' && !/<\/script|<!--|[\r\0]/i.test(s),
      'hostScripts must be a list of script texts, none containing </script, <!--, a carriage return or a NUL.',
    ),
    ...listProblems(
      o.frameOrigins,
      'frameOrigins',
      f => typeof f === 'string' && frameOriginOk(f),
      'frameOrigins must be a list of https origins, like https://widgets.example.com, or local development origins, like http://localhost:4321 or http://widgets.localhost:4321.',
    ),
  ]
}
const ALTERNATE_KEYS: ReadonlySet<string> = new Set(['code', 'href', 'name'])
/** Each alternate names one of the site's languages, once, at a local path or an `https:` address. Which one is current
 * follows from the page's `lang`, so an alternate cannot say it. The document is not checked yet here, so its languages
 * are read with care. */
function alternateProblems(v: unknown, doc: SiteDocument): Problem[] {
  if (v === undefined) return []
  const bad = (message: string, path: string): Problem => ({
    code: 'INVALID_DOCUMENT',
    message,
    path,
  })
  if (!Array.isArray(v))
    return [
      bad('alternates must be a list of { code, href, name }.', 'alternates'),
    ]
  const listed: unknown = isObj(doc) ? doc.languages : undefined
  const codes = new Set(
    Array.isArray(listed)
      ? listed.flatMap(l =>
          isObj(l) && typeof l.code === 'string' ? [l.code] : [],
        )
      : [],
  )
  const seen = new Set<string>()
  return v.flatMap((a: unknown, i): Problem[] => {
    const at = `alternates.${i}`
    if (!isObj(a) || Object.keys(a).some(k => !ALTERNATE_KEYS.has(k)))
      return [bad('An alternate is { code, href, name }.', at)]
    const out: Problem[] = []
    if (typeof a.code !== 'string' || !codes.has(a.code))
      out.push(
        bad(
          "An alternate's code must be one of the site's languages.",
          `${at}.code`,
        ),
      )
    else if (seen.has(a.code))
      out.push(bad('A language has one alternate.', `${at}.code`))
    else seen.add(a.code)
    const h = a.href
    if (
      typeof h !== 'string' ||
      !urlOk(h) ||
      !(h.startsWith('/') || /^https:\/\//i.test(h))
    )
      out.push(
        bad(
          "An alternate's href must be a local path or an https address.",
          `${at}.href`,
        ),
      )
    if (typeof a.name !== 'string' || a.name.length < 1 || a.name.length > 40)
      out.push(bad("An alternate's name is 1 to 40 characters.", `${at}.name`))
    return out
  })
}
/** The problems of an optional list option: one at the option when it is not a list, else one per entry that fails `ok`. */
const listProblems = (
  v: unknown,
  path: string,
  ok: (x: unknown) => boolean,
  message: string,
): Problem[] =>
  v === undefined
    ? []
    : !Array.isArray(v)
      ? [{ code: 'INVALID_DOCUMENT', message, path }]
      : v.flatMap((x, i) =>
          ok(x)
            ? []
            : [{ code: 'INVALID_DOCUMENT', message, path: `${path}.${i}` }],
        )
/** Lower-case names only: the browser reads names in any case, so `HTTP-EQUIV` or a second `TYPE` must not slip past. */
const ATTR_NAME = /^[a-z][a-z0-9:-]*$/
/** The link relations a host may add: each names a document or an icon, and none loads a style or a script. */
const HEAD_RELS: ReadonlySet<unknown> = new Set([
  'canonical',
  'alternate',
  'icon',
  'apple-touch-icon',
  'me',
  'author',
  'license',
  'privacy-policy',
  'terms-of-service',
])
/** A head tag a host may add: none runs a script or changes the policy (a link of a listed `rel`, a meta that is not
 * `http-equiv`, `charset` or `viewport`, or JSON-LD), and `writeHtml` writes each without throwing. */
function headTagOk(n: unknown): boolean {
  if (!isObj(n) || n.children !== undefined) return false
  const attrs = n.attrs === undefined ? {} : n.attrs
  if (!isObj(attrs)) return false
  const names = Object.keys(attrs)
  if (
    !names.every(k => ATTR_NAME.test(k) && !k.startsWith('on')) ||
    !Object.values(attrs).every(v =>
      ['string', 'number', 'boolean', 'undefined'].includes(typeof v),
    )
  )
    return false
  if (n.tag === 'link') return n.raw === undefined && HEAD_RELS.has(attrs.rel)
  if (n.tag === 'meta')
    return (
      n.raw === undefined &&
      !('http-equiv' in attrs) &&
      !('charset' in attrs) &&
      String(attrs.name).toLowerCase() !== 'viewport'
    )
  return (
    n.tag === 'script' &&
    names.length === 1 &&
    attrs.type === 'application/ld+json' &&
    isObj(n.raw) &&
    n.raw.kind === 'json' &&
    typeof n.raw.content === 'string'
  )
}
/** The favicon's address, or undefined when it is not a local file the site holds: the policy lets the page load images from its own origin only. */
const faviconHref = (o: CompileOptions) => {
  const f = typeof o.favicon === 'string' ? o.links?.file(o.favicon) : undefined
  return f !== undefined &&
    urlOk(f) &&
    f.startsWith('/') &&
    !f.startsWith('//') &&
    (!o.availableMedia || knownMedia(f, o.availableMedia))
    ? f
    : undefined
}
const isObjLimit = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

/** The page in the site's other languages, from what each page says of itself. */
export function alternatesOf(
  doc: SiteDocument,
  page: SiteDocument['pages'][number],
  o: CompileOptions,
): Alternate[] | undefined {
  const all = translations(doc, page).flatMap(
    ({ code, name, page: { slug } }) => {
      const href = o.links ? o.links.page(slug) : slug
      return href !== undefined && urlOk(href) ? [{ code, href, name }] : []
    },
  )
  return all.length > 1 ? all : undefined
}

/** Defaults and what follows from the document: a page is at its slug. */
export function resolve(doc: SiteDocument, o: CompileOptions) {
  const L = o.links
  const lang = o.lang ?? doc.languages?.[0]?.code ?? 'en'
  return {
    // measure is live in every branch but two: `ids`, and pulse and drift hold still (`still` in prepare)
    mode: o.mode === 'edit' ? ('edit' as const) : ('live' as const),
    ids: o.mode === 'measure',
    availableMedia: o.availableMedia,
    pictures: o.pictures,
    links: {
      // wrapped, not spread: a class instance keeps its prototype methods and their `this`
      page: (slug: string) => (L ? L.page(slug) : slug),
      ...(L?.form ? { form: (id?: string) => L.form!(id) } : {}),
      ...(L?.passwords === true || typeof L?.passwords === 'function'
        ? {
            passwords:
              L.passwords === true
                ? true
                : (id: string) =>
                    (L.passwords as (id: string) => boolean)(id) === true,
          }
        : {}),
      // checked once here, so image, video and background image all get undefined for an unsafe address
      file: (id: string) => {
        const f = L?.file(id)
        return f !== undefined && urlOk(f) ? f : undefined
      },
    } satisfies Links,
    lang,
    rtl: doc.languages?.find(l => l.code === lang)?.dir === 'rtl',
    alternates: o.alternates,
    fontBase: o.fontBase ?? '/_fonts',
    fonts: o.fonts,
    icons: o.icons,
    data: o.data ?? { rows: {} },
    kinds: o.registry.kinds(),
    islands: new Map(o.registry.islands().map(i => [i.name, i])),
  }
}

const SHELL = 's-shell'

/** Expands the roots, then compiles them as one tree so they share a style block and its classes. */
export function prepare(
  doc: SiteDocument,
  roots: Node[],
  o: CompileOptions,
  prefix?: string,
  surface?: {
    sources: ReadonlyMap<string, DataSource>
    layout?: SurfaceProfile['layout']
    named?: ReturnType<typeof classNames>
  },
  /** The row the page, the first of the roots, is made from. */
  row?: Row,
  /** `SITE_PARTS` for a page; a surface passes none. */
  parts?: SiteParts,
) {
  const r = resolve(doc, o)
  const plugin = o.registry.styles()
  const styles = resolveStyles(stylesOf(doc), doc.look, plugin)
  // one for the page, so its lists share the keys, and they go with it
  const order = parts?.sortKey(r.lang ?? 'en')
  const done = roots.map((root, i) =>
    expand(root, {
      kinds: r.kinds,
      data: r.data,
      components: doc.components,
      fonts: doc.fonts,
      styles,
      values: doc.values,
      // a published page keeps one template for a live list; the editor draws sample rows
      lower: r.mode === 'live',
      sources: surface?.sources,
      search: parts && {
        rows: parts.searchRows(doc, r.links, r.lang ?? 'en'),
        slots: parts.SEARCH_SLOTS,
      },
      row: i === 0 ? row : undefined,
      order,
    }),
  )
  // A published page leaves out untouched sample content; the editor keeps it, it says what to write.
  if (r.mode === 'live') for (const d of done) d.tree = dropSamples(d.tree)
  // a `has` entry is resolved once here, over the whole page, so every reader of the tree sees one base layer
  const worded = withWordings(
    resolveHas({
      id: SHELL,
      kind: 'box',
      name: 'Shell',
      slot: {},
      children: done.map(d => d.tree),
    }),
  )
  const following = parts?.followIn(worded, worded.children![1], doc.values)
  const shell = following?.tree ?? worded
  const follow = following?.follow
  parts?.colourCode(shell, doc.look, styles)
  writeCounts(shell)
  const apart = (r.mode === 'live' && parts?.toolsApart(shell)) || []
  const valueChoices =
    r.mode === 'live' ? parts?.valueChoices(shell, doc.values) : undefined
  let chosen: Set<string> | undefined
  const stylesForPage = prepareStyles(shell, {
    chosen:
      r.mode === 'live'
        ? () =>
            (chosen ??= new Set([
              ...(valueChoices ?? []),
              ...shell.children!.flatMap(t => [
                ...choiceInfo(t, doc.header?.state).keys(),
              ]),
            ]))
        : undefined,
    look: doc.look,
    centre: doc.centreMaxWidth,
    exactFit: !surface,
    print: doc.print,
    moved:
      doc.print && r.mode === 'live'
        ? parts?.printedColours(shell, o.registry, {
            rtl: r.rtl,
            texts: doc.styles?.text,
          })
        : undefined,
    mode: r.mode,
    still: r.ids && !surface,
    styles: doc.styles,
    plugin,
    dir: r.rtl ? 'rtl' : undefined,
    kinds: r.kinds,
    parts,
    ...(follow && { follow }),
    prefix,
    named: surface?.named,
    style: {
      fileUrl: r.links.file,
      fontFamily: ref => fontFamily(ref, r.fonts),
    },
  })
  stylesForPage.classOf.delete(SHELL)
  return {
    ...r,
    surface: !!surface,
    layout: surface?.layout,
    parts,
    shell,
    ...(follow && { follow }),
    ...(r.mode === 'live' &&
      parts && {
        rows: parts.rowMarks(shell, r.links.file, o.registry.sources()),
        valueChoices,
      }),
    trees: shell.children!,
    ...stylesForPage,
    depth: Math.max(...done.map(d => d.depth)),
    over: done.some(d => d.over),
    lostTags: done.flatMap(d => d.lostTags),
    unset: done.flatMap(d => d.unset),
    apart,
  }
}

/** Every font the look, the styles and the runs of the trees name, once each. */
export function fontsOf(doc: SiteDocument, shell: Node): FontRef[] {
  const fonts = new Set<FontRef>([doc.look.headingFont, doc.look.bodyFont])
  if (doc.look.labelFont) fonts.add(doc.look.labelFont)
  walk(shell, w => {
    for (const f of nodeFonts(doc, w)) fonts.add(f)
  })
  return [...fonts]
}

/** The attributes only the list tools read (scripts/toolsHost.ts), which do not need the states script. */
const TOOL_ATTRS = new Set([
  'data-s-tag',
  'data-s-chunk',
  'data-s-done',
  'data-s-busy',
  'data-s-label',
])
/** Whether a `data-s-on` entry (`<event>:<verb>:...`) is a list tool's, which the tools script reads and the states script ignores. */
const toolEntry = (entry: string) => isListTool(entry.split(':')[1])

const anyElement = (
  e: HtmlNode | string,
  f: (e: HtmlNode) => boolean,
): boolean =>
  typeof e !== 'string' &&
  (f(e) || (e.children ?? []).some(c => anyElement(c, f)))

/** The script that makes page tools of a surface, where one on the page offers its act: every surface of a site has the same. */
function surfaceTools(site: HtmlNode, islands: IslandUse[]) {
  const code = islands.find(
    ({ def }) =>
      def.tools &&
      anyElement(
        site,
        e => e.attrs?.['data-i'] === def.name && !!e.attrs?.['data-tm'],
      ),
  )?.def.tools
  if (!code) return []
  const data = new TextEncoder().encode(code)
  return [
    {
      path: '_culm/surface-tools.js',
      integrity: integrityOf(data),
      bytes: data.length,
      code,
    },
  ]
}

/**
 * Speculation rules of a site with `navigation: "prefetch"`: a link to another of its pages is fetched as it is pressed. One text for
 * every page, so the policy of the site lists one hash. Never `/*` in place of the mark: that is also each file and sign-out address of the host.
 */
const PREFETCH_RULES =
  '{"prefetch":[{"where":{"selector_matches":"a[data-own]"},"eagerness":"conservative"}]}'

/** Marks the links to the site's other pages for `PREFETCH_RULES`. Whether there is one. */
function markOwn(
  site: HtmlNode,
  pages: SiteDocument['pages'],
  here: string,
  links: Links,
): boolean {
  // with no part, and no last slash before the query
  const bare = (to: string) =>
    to.replace(/#.*/, '').replace(/(.)\/+(?=\?|$)/, '$1')
  // a host may tell its pages apart by the query alone, so only an address without one takes a link that adds one
  const own = new Set(
    pages
      .filter(p => p.slug !== here && hasAddress(p))
      .map(p => bare(links.page(p.slug))),
  )
  let found = false
  anyElement(site, e => {
    const to = e.tag === 'a' && e.attrs?.href
    if (
      typeof to === 'string' &&
      // a live row writes this address in the browser
      e.attrs!['data-l-href'] === undefined &&
      (own.has(bare(to)) || own.has(bare(to).replace(/\?.*/, '')))
    ) {
      e.attrs = { ...e.attrs, 'data-own': true }
      found = true
    }
    return false
  })
  return found
}

/** An IP address (the parser writes v4 as four numbers and v6 in brackets) or this machine: no DNS server is asked for it. */
const NO_LOOKUP = /^\[|^[\d.]+$|(?:^|\.)localhost$/
const hostOf = (url: unknown) => {
  try {
    const { protocol, hostname } = new URL(String(url))
    return /^https?:$/.test(protocol) ? hostname : ''
  } catch {
    return '' // a path, or nothing: no host
  }
}
const MAX_DNS = 8
/** The outside hosts the written page links to, each once, in document order. `own`: addresses of the site itself. */
function linkedHosts(site: HtmlNode, own: unknown[]): string[] {
  const not = new Set(['', ...own.map(hostOf)])
  const hosts = new Set<string>()
  anyElement(site, e => {
    const host = e.tag === 'a' ? hostOf(e.attrs?.href) : ''
    if (!not.has(host) && !NO_LOOKUP.test(host)) hosts.add(host)
    return hosts.size === MAX_DNS
  })
  return [...hosts]
}

/** A published header or footer with nothing in it, or hidden, draws no strip. The editor always keeps both, so there is somewhere to drop blocks. */
const shows = (w: Node, mode: 'edit' | 'live') =>
  mode === 'edit' ||
  (!!w.children?.length && (nodeCanShow(w) || w.style?.print?.hidden === false))

type Prepared = ReturnType<typeof prepare>

/** The site wrapper with the three trees in it, as the page and the editor's subtrees both draw it. */
export function siteElement(
  doc: SiteDocument,
  page: SiteDocument['pages'][number],
  p: Prepared,
  mail: { used: boolean },
  rendered?: Map<Node, HtmlNode>,
  marks?: ReturnType<typeof toolMarks>,
  missingMedia?: Map<string, Problem>,
  barred?: Problem[],
  formTo?: Set<string>,
  others?: Pick<OtherPages, 'asked' | 'partAt'>,
): HtmlNode {
  const [root, header, footer] = p.trees
  const { mode } = p
  const partAt = others?.partAt ?? partsOf(doc)
  const plan =
    mode === 'live' && !p.surface
      ? planPictures(root, header, footer, p.ids, doc.values)
      : undefined
  const ctx: ElementCtx = {
    classOf: p.classOf,
    linkStyle: p.linkStyle,
    fits: p.fits,
    rendered,
    doc,
    links: {
      ...p.links,
      section: (slug, id) =>
        partAt(slug, id) === 'anchor'
          ? id
          : SAFE_ID.test(id) && (id.includes('.') || partAt(slug, id))
            ? domId(id)
            : undefined,
    },
    ...(p.alternates ? { alternates: p.alternates } : {}),
    lang: p.lang,
    rtl: p.rtl,
    ...(p.fonts ? { fonts: p.fonts } : {}),
    availableMedia: p.availableMedia,
    ...(p.pictures ? { pictures: p.pictures } : {}),
    ...(plan ? { picturePlans: plan.plans, pictureMarks: plan.marks } : {}),
    ...(p.follow ? { follow: p.follow } : {}),
    ...(missingMedia ? { missingMedia } : {}),
    ...(barred ? { barred } : {}),
    ...(formTo ? { formTo } : {}),
    ...(p.icons ? { icons: p.icons } : {}),
    mode,
    ...(p.ids ? { ids: true } : {}),
    kinds: p.kinds,
    islands: p.islands,
    look: doc.look,
    ...(p.surface ? { surface: true, layout: p.layout } : {}),
    parts: p.parts,
    // the editor shows the address as written; its page has no script to join it, and nor has a surface
    ...(mode === 'live' && !p.surface && doc.hideEmails !== false
      ? { mail }
      : {}),
    current: page.id,
    pageTree: root,
    ...(p.rows ? { rows: p.rows, valueChoices: p.valueChoices } : {}),
    targets: pageTargets([header, root, footer], others?.asked),
    ...marks,
  }
  const strip = (tag: string, cls: string, tree: Node, holds?: true) =>
    el(tag, { class: cls }, [
      toElements(tree, holds ? { ...ctx, holds, header: true } : ctx),
    ])
  const skip =
    ctx.parts &&
    mode === 'live' &&
    shows(header, mode) &&
    ctx.parts.skips(header)
  return el(
    'div',
    {
      class: `s-site s-scheme-${doc.look.dark}${mode === 'live' ? ' s-site--live' : ''}`,
      // The header root's states are site-wide, so they sit on this wrapper; the page and footer hold their own where they are.
      ...stateAttrs(header),
      'data-sf': p.follow?.holds.get(header.id),
      'data-share':
        mode === 'live' && !p.surface ? addressValues(doc) : undefined,
    },
    [
      ctx.parts &&
        skip &&
        el('a', { class: 's-skip', href: '#main' }, [labelOf(ctx, 'skip')]),
      shows(header, mode) && strip('header', 's-header', header, true),
      // a surface is a part of someone's page, which has a `main` of its own
      el(p.surface ? 'div' : 'main', skip ? { id: 'main' } : {}, [
        toElements(root, ctx),
      ]),
      shows(footer, mode) && strip('footer', 's-footer', footer),
    ],
  )
}

export function compilePage(
  doc: SiteDocument,
  pageId: string,
  options: CompileOptions,
): CompiledPage {
  try {
    const { doc: projected, effects, problems } = checkedInput(doc, options)
    if (problems.length) return { ok: false, problems }
    const page = builtPage(projected.pages, pageId)
    if (!page)
      return {
        ok: false,
        problems: [
          {
            code: 'INVALID_DOCUMENT',
            message: `There is no page "${pageId.slice(0, 40)}". Name a page by its id: ${choices(projected.pages.map(p => p.id))}.`,
            path: 'pages',
          },
        ],
      }
    return build(projected, page, options, effects)
  } catch (e) {
    return { ok: false, problems: failed(pageId, e) }
  }
}

/** What the blocks of the whole site say that each page's scripts are chosen by. */
export type SiteStates = {
  /** The names some block of the site holds as a state: `data-s-<name>` is then that state's attribute wherever it is written, as before the list tools. */
  held: ReadonlySet<string>
  /** A button that a `when` hides or shows, itself or with the block around it, may hide itself. */
  swaps: boolean
  /** All pages use the same live.js, also when a swap brings in the first timed list. */
  polling: boolean
}
export function statesOf(doc: SiteDocument): SiteStates {
  const held = new Set<string>()
  const pressable = (w: Node): boolean =>
    (w.kind === 'button' && !!w.on?.length) || !!w.children?.some(pressable)
  let swaps = false,
    polling = false
  // pages made from rows share one tree
  for (const t of new Set([
    ...chromeRoots(doc),
    ...doc.pages.map(x => x.root),
    ...doc.components.map(x => x.root),
  ]))
    walk(t, w => {
      polling ||= typeof w.live?.load === 'object'
      swaps ||=
        Array.isArray(w.style?.when) &&
        w.style.when.some(x =>
          whenDecls(x).some(([, d]) => d.hidden !== undefined),
        ) &&
        pressable(w)
      for (const x of Array.isArray(w.state) ? w.state : [])
        if (isObj(x) && typeof x.name === 'string') held.add(x.name)
    })
  return { held, swaps, polling }
}

/**
 * All that the compile of a page is told of the blocks of other pages, as answers: each is in the key of the page (`compile/reuse.ts`).
 * Never hand it the site itself, which a test could not tell from the page's own part of it.
 */
export type OtherPages = {
  /** The parts of this page that links from other pages name (`sectionsAsked`). */
  asked?: ReadonlySet<string>
  states: SiteStates
  /** What the page at this address has by this name. */
  partAt(slug: string, id: string): 'block' | 'anchor' | undefined
}
/** `draws` gives a page the header and the footer of its language; a surface has neither, and passes nothing. */
export const partsOf = (
  doc: SiteDocument,
  draws?: typeof asDrawn,
): OtherPages['partAt'] => {
  const known = new Map<string, ReturnType<typeof idsOn>>()
  return (slug, id) => {
    const ids = known.get(slug) ?? idsOn(doc, slug, draws)
    known.set(slug, ids)
    return ids.get(id)
  }
}

export function build(
  doc: SiteDocument,
  page: BuiltPage,
  options: CompileOptions,
  effects: ReadonlyMap<string, CheckedEffect> | undefined,
  siteHashes?: Set<string>,
  siteWasm?: Map<
    string,
    {
      name: string
      sha256: string
      bytes: number
      transportBytes: number
      pages: string[]
    }
  >,
  /** `tree` is given back; `twin` is the address of the page's Markdown twin, when the build writes one. */
  keep?: { tree?: HtmlNode; twin?: string },
  others: OtherPages = {
    asked: sectionsAsked(doc, options.data?.rows).get(page.slug),
    states: statesOf(doc),
    partAt: partsOf(doc, asDrawn),
  },
): CompiledPage {
  // what the host says wins: one that keeps a document for each language knows its pages' languages
  options = {
    ...options,
    lang: options.lang ?? page.lang,
    alternates: options.alternates ?? alternatesOf(doc, page, options),
  }
  // the header and footer of the language it is in, for everything below
  doc = inLanguage(doc, options.lang ?? langOf(doc, page))
  const p = prepare(
    doc,
    [page.root, doc.header, doc.footer],
    options,
    undefined,
    undefined,
    page.row,
    pageParts(doc, page.id, options),
  )
  const { mode } = p
  const mail = { used: false }
  let hasGpu = false,
    hasSteps = false
  const embeds = new Set<string>()
  // the site values a style layer reads: the page root carries each as `data-v-<name>`
  const readValues = new Set<string>()
  if (mode === 'live')
    for (const tree of p.trees)
      walk(tree, w => {
        for (const x of w.style?.when ?? [])
          if (siteStateOk(x.state)) readValues.add(x.state.slice(5))
        // what is left of a field's binding once the page is filled reads a site value
        if (w.kind === 'field')
          for (const r of [w.bind?.value, w.bind?.checked])
            if (r?.from === 'value') readValues.add(r.field)
        if (w.kind === 'embed' && typeof w.props?.provider === 'string')
          embeds.add(w.props.provider)
        if (gpuMotion(w)) hasGpu = page.on
        if (stepMotions(w).length) hasSteps = true
      })
  const rendered = hasGpu || hasSteps ? new Map<Node, HtmlNode>() : undefined
  // tools ship on a published page of a site that turns them on, when a plug-in supplies the script
  const asked =
    mode === 'live' && doc.agents?.tools === true
      ? options.registry.toolScript()
      : undefined
  const agent = p.ids ? undefined : asked
  if (agent)
    for (const tree of p.trees)
      walk(tree, w => {
        for (const { when } of offers(w))
          if (siteStateOk(when.state)) readValues.add(when.state.slice(5))
      })
  const plans = agent && toolPlans(doc, options.registry, page.id)
  const missingMedia = new Map<string, Problem>()
  const barred: Problem[] = []
  const formTo = new Set<string>()
  const site = siteElement(
    doc,
    page,
    p,
    mail,
    rendered,
    plans && toolMarks(plans),
    missingMedia,
    barred,
    formTo,
    others,
  )
  nameAnchors(site, p.anchors)
  // the editor still opens the page: it is told, and the form has no address
  if (barred.length && mode === 'live') return { ok: false, problems: barred }
  // The vendor loader: a file every live page of a site loads that opted into a vendor script. Unless the site says `consent: "none"`, each of
  // those pages holds Culm's cookie prompt, just after the skip link (hidden until the loader finds no choice), so a swap never meets a page without one.
  const vended = vendorsOf(options.analytics)
  const vendors = mode === 'live' && !p.ids && vended.names.length > 0
  const asks = vendors && options.analytics?.consent !== 'none'
  const kids = site.children ?? []
  const skipAt = kids.findIndex(
    c => typeof c !== 'string' && c.attrs?.class === 's-skip',
  )
  // what Culm adds for the visitor (the skip link, the cookie prompt) the page's element ceiling does not count, as its css ceiling does not
  let exemptElements = skipAt < 0 ? 0 : 1
  if (asks) {
    // the skip link stays the first thing a keyboard visitor reaches (WCAG 2.4.1); the bar is fixed at the foot, so its place in the tree is not its place on the screen
    const prompt = consentPrompt(
      vended.names,
      doc.languages?.find(l => l.code === p.lang)?.labels,
    )
    exemptElements += countElements(prompt)
    site.children = [
      ...kids.slice(0, skipAt + 1),
      prompt,
      ...kids.slice(skipAt + 1),
    ]
  }
  const motion =
    hasSteps && rendered
      ? motionCss(p.trees, site, rendered, options.registry, {
          ...p,
          print: doc.print,
          texts: doc.styles?.text,
        })
      : undefined
  if (motion?.problems.length) return { ok: false, problems: motion.problems }
  // Pin meters, their table/list wrappers and compound path geometry are now
  // in the emitted tree. GPU lowering only adds attributes to this subtree.
  const siteCount = countElements(site) - exemptElements
  const gpu =
    hasGpu && rendered && effects
      ? lowerGpu(
          site,
          rendered,
          p,
          effects,
          BUDGETS.elements - siteCount,
          options.availableMedia,
          options.registry.gpu,
        )
      : undefined
  const tools =
    plans &&
    lowerTools(
      site,
      plans,
      labelOf({ doc, lang: p.lang }, 'trap'),
      p.follow?.held,
    )
  if (agent && tools?.more && !agent.more)
    return {
      ok: false,
      problems: [
        {
          code: 'UNSUPPORTED_CAPABILITY',
          message: `The page "${page.id}" has a tool that needs the second tool script, and plug-in "${agent.plugin}" has none.`,
        },
      ],
    }
  if (keep) keep.tree = site
  // The islands the page draws, from what was written. An island that loads from a source needs the live script and its config.
  const islands = mode === 'live' && !p.ids ? usedIslands(site, p.islands) : []
  // the second one stands first, so its tools are there when the first one looks; the one of a surface wraps what the second one set
  const agentFiles =
    tools && agent
      ? [
          ...(tools.more ? [agent.more!] : []),
          agent,
          ...surfaceTools(site, islands),
        ]
      : []
  // a frame is granted the sources a person wrote for it, and no more: the page's grant table and the sources the live script then knows
  const frames = mode === 'live' && !p.ids ? usedFrames(site, p.islands) : []
  const grants = new Map(
    frames.flatMap(f => {
      const mine = (doc.grants ?? [])
        .filter(g => g.island === f.def.name)
        .map(g => g.source)
      return mine.length ? [[f.def.name, mine] as const] : []
    }),
  )
  const hasIslands = islands.length > 0 || frames.length > 0
  // only an island in the page can read the site: a frame's origin is opaque
  const fetchSelf = islands.some(u => u.def.fetch === 'self')
  const islandSources = [
    ...islands.flatMap(u => u.def.sources ?? []),
    ...[...grants.values()].flat(),
  ]
  // the page needs the live script for more than what is written on it
  const liveUsed = readValues.size > 0 || islandSources.length > 0
  const scripts: PageScript[] = []
  const timeline =
    motion?.profile === 'playback'
      ? PLAYBACK_TIMELINE_SCRIPT
      : motion?.profile === 'triggers'
        ? TRIGGERS_TIMELINE_SCRIPT
        : TIMELINE_SCRIPT
  if (mode === 'live') {
    const open = anyElement(site, e => e.attrs?.['data-s-open'] !== undefined)
    // a container with `keys` (not `data-s-`: that prefix is a state's and loads the states script)
    const keys = anyElement(site, e => e.attrs?.['data-keys'] !== undefined)
    // a button that opens its layer on hover
    const hover = anyElement(site, e => e.attrs?.['data-hover'] !== undefined)
    // Decided from what was written, not from the source trees: a node that is not drawn writes nothing for the script to read.
    // Every `data-s-*` attribute is the script's (a state, or `data-s-on`) except the pattern cursor (the base script), `open`, and what
    // only the list tools read: their settings, and a `data-s-on` whose every entry is a list tool's.
    const { held, swaps } = others.states
    const states = anyElement(site, e =>
      Object.entries(e.attrs ?? {}).some(
        ([k, v]) =>
          k.startsWith('data-s-') &&
          k !== 'data-s-pattern' &&
          k !== 'data-s-open' &&
          !(TOOL_ATTRS.has(k) && !held.has(k.slice(7))) &&
          v !== undefined &&
          v !== false &&
          !(k === 'data-s-on' && String(v).split(' ').every(toolEntry)),
      ),
    )
    const moves = anyElement(site, e =>
      /:(set|toggle|step):/.test(String(e.attrs?.['data-s-on'] ?? '')),
    )
    // a form whose tool waits for the visitor: a press leads them to words they have not seen, the way it leads them to a wrong field
    const waits = new Set(
      plans?.filter(p => p.confirm === 'visitor').map(p => p.name),
    )
    // a form with a field a browser may refuse, on a page whose controls show and hide things or with its language's own words for it
    const forms = anyElement(
      site,
      e =>
        e.tag === 'form' &&
        (e.attrs?.novalidate === undefined ||
          waits.has(`${e.attrs['data-t']}`)) &&
        (moves ||
          anyElement(
            e,
            x =>
              x.tag === 'dialog' ||
              x.tag === 'details' ||
              x.attrs?.popover !== undefined,
          ) ||
          e.attrs?.['data-missing'] !== undefined ||
          e.attrs?.['data-wrong'] !== undefined) &&
        (waits.has(`${e.attrs?.['data-t']}`) || anyElement(e, refusable)),
    )
    // what would lose the keyboard's place: a dialog opened from a popover, a menu folded into a details, a button that a `when` hides or shows
    const layers =
      anyElement(
        site,
        e =>
          (e.attrs?.popover !== undefined &&
            anyElement(e, x => x.attrs?.command === 'show-modal')) ||
          e.attrs?.class === 's-dd',
      ) || swaps
    // a state that follows a field, what a `when` entry switches off or marks, and a field that follows a site value
    const follows = anyElement(site, e =>
      ['data-sf', 'data-w', 'data-vf'].some(k => e.attrs?.[k] !== undefined),
    )
    const says = anyElement(
      site,
      e => !!e.attrs?.['data-say'] || !!e.attrs?.['data-ls'],
    )
    // on a page whose live script holds the site's values: one that is kept between visits, and one that a page the browser keeps for Back may show too long, as it may what a source answered to the visitor's cookies
    const holds = !p.ids && (liveUsed || anyElement(site, isLive))
    const tabs =
      holds && !!doc.values?.some(v => v.keep === 'visits' && !v.secret)
    const cookied = new Set(
      doc.liveSources?.flatMap(s => (s.cookies ? [s.name] : [])),
    )
    const back =
      holds &&
      (!!doc.values?.some(v => v.keep !== 'view' || v.secret) ||
        islandSources.some(s => cookied.has(s)) ||
        anyElement(site, e => cookied.has(sourceOf(e) ?? '')))
    const days = anyElement(site, e => !!e.attrs?.['data-day'])
    const calendar = anyElement(site, e => !!e.attrs?.['data-cal'])
    const pattern = anyElement(
      site,
      e => e.attrs?.['data-s-pattern'] !== undefined,
    )
    const reads = anyElement(site, e => e.attrs?.['data-read'] !== undefined)
    const films = anyElement(site, e => e.attrs?.['data-auto'] !== undefined)
    const shortcuts = anyElement(
      site,
      e => e.attrs?.['aria-keyshortcuts'] !== undefined,
    )
    const code =
      (pattern ? BASE_SCRIPT : '') +
      (open ? OPEN_SCRIPT : '') +
      (mail.used ? EMAIL_SCRIPT : '') +
      (keys ? KEYS_SCRIPT : '') +
      (hover ? HOVER_SCRIPT : '') +
      (forms ? FORM_SCRIPT : '') +
      (layers ? LAYER_SCRIPT : '') +
      // the follow part reads a date as this one has judged it
      (days ? DAYS_SCRIPT : '') +
      (follows ? FOLLOW_SCRIPT : '') +
      (says ? SAY_SCRIPT : '') +
      (site.attrs?.['data-share'] ? SHARE_SCRIPT : '') +
      (tabs ? TABS_SCRIPT : '') +
      (back ? BACK_SCRIPT : '') +
      (calendar ? CALENDAR_SCRIPT : '') +
      (reads ? READ_SCRIPT : '') +
      (films ? FILM_SCRIPT : '') +
      (shortcuts ? SHORTCUT_SCRIPT : '')
    if (code) scripts.push({ name: 'base', code })
    if (states) scripts.push({ name: 'states', code: STATES_SCRIPT })
    // a picture that waits in a block that scrolls or opens; a measured page has none
    const pictures = anyElement(
      site,
      e =>
        e.attrs?.['data-near'] !== undefined ||
        e.attrs?.['data-opens'] !== undefined ||
        (e.attrs?.loading === 'lazy' && e.attrs.fetchpriority === 'low'),
    )
    if (pictures) scripts.push({ name: 'pictures', code: PICTURES_SCRIPT })
    if (motion?.timeline) scripts.push({ name: 'timeline', code: timeline })
    if (gpu)
      scripts.push({
        name: 'gpuLoader',
        code: GPU_LOADER_SCRIPT,
        ...(gpu.worker && { worker: true }),
      })
  }

  const inline = inlineScripts(scripts)
  // a host's scripts run on a page with a policy (live and measure); the editor's canvas runs none
  const hostScripts = mode === 'live' ? (options.hostScripts ?? []) : []
  // A site that swaps its pages in place: a page with a timeline or a GPU effect is loaded in full, and says so.
  const nav = mode === 'live' && !p.ids && doc.navigation === 'swap'
  // A tracked container: the pointer script writes the pointer's place on it. Decided from what was written, as the states script is.
  const pointer =
    mode === 'live' &&
    !p.ids &&
    anyElement(site, e => e.attrs?.['data-track'] !== undefined)
  // The page-view beacon: a file every live page of a site with analytics loads, so a swap never meets a page that needs one this page lacks.
  const counted = beaconOf(options.analytics)
  const beacon = mode === 'live' && !p.ids && counted.connect.length > 0
  // The actions of the page tools (scheme, copy, progress) and of the list tools (filter, more, turn). Decided from what was written, as the states script is.
  const acts = new Set<string>()
  if (mode === 'live' && !p.ids)
    anyElement(site, e => {
      const on = e.attrs?.['data-s-on']
      if (typeof on === 'string')
        for (const s of on.split(' '))
          if (toolEntry(s)) acts.add(s.split(':')[1]!)
      return false
    })
  const listActs = ['filter', 'more', 'turn'].filter(a => acts.has(a)).length
  // the one file that holds what the page uses
  const toolFile = !acts.size
    ? undefined
    : !listActs
      ? {
          name: 'page' as const,
          path: PAGE_PATH,
          content: PAGE_SCRIPT,
          integrity: PAGE_INTEGRITY,
        }
      : listActs === acts.size
        ? {
            name: 'list-tools' as const,
            path: LIST_PATH,
            content: LIST_SCRIPT,
            integrity: LIST_INTEGRITY,
          }
        : {
            name: 'tools' as const,
            path: TOOLS_PATH,
            content: TOOLS_SCRIPT,
            integrity: TOOLS_INTEGRITY,
          }
  // A list that searches the site: its own file, and the index it fetches when the field gets the focus.
  const search =
    mode === 'live' &&
    !p.ids &&
    anyElement(site, e => e.attrs?.['data-q'] !== undefined)
  // A scheme button: a small inline script right after the site puts the visitor's last choice on the page before it paints.
  const scheme = acts.has('scheme')
  // What a swap can take over, before its size is known (`swaps`).
  const cannotSwap = [
    motion?.timeline && 'motion on a timeline',
    gpu && 'an effect on the graphics card',
    pointer && 'pointer tracking',
    hostScripts.length && 'a script of a plug-in',
  ].filter(why => typeof why === 'string')
  const canSwap = nav && !cannotSwap.length
  // The live script and what it reads. A measured page has the markup and none of it: no script, no config.
  const siteValues = new Map((doc.values ?? []).map(v => [v.name, v]))
  const favicon = faviconHref(options)
  const prefetch =
    mode === 'live' && !p.ids
      ? (page.dnsPrefetch ?? doc.dnsPrefetch)
      : undefined
  // the links of a menu of `next`, said in the head too, so a browser or a reader knows the order
  const near: HtmlNode[] = []
  if (mode === 'live' && !p.ids)
    anyElement(site, e => {
      const { rel, href } = e.attrs ?? {}
      if (
        e.tag === 'a' &&
        (rel === 'prev' || rel === 'next') &&
        !near.some(l => l.attrs!.rel === rel)
      )
        near.push({ tag: 'link', attrs: { rel, href } })
      return near.length === 2
    })
  const early =
    mode === 'live' &&
    !p.ids &&
    doc.navigation === 'prefetch' &&
    markOwn(site, doc.pages, page.slug, p.links)
  const dns: HtmlNode[] =
    prefetch === undefined
      ? []
      : prefetch
        ? linkedHosts(site, [
            p.links.page(page.slug),
            doc.url,
            options.alternates?.find(a => a.code === p.lang)?.href,
            ...(options.head ?? [])
              .filter(t => t.attrs?.rel === 'canonical')
              .map(t => t.attrs!.href),
          ]).map(host => ({
            tag: 'link',
            attrs: { rel: 'dns-prefetch', href: `https://${host}` },
          }))
        : [
            {
              tag: 'meta',
              attrs: { 'http-equiv': 'x-dns-prefetch-control', content: 'off' },
            },
          ]
  if (!shareImage(doc, page, p.links, p.availableMedia).known)
    missingMedia.set('share image', {
      code: 'INVALID_DOCUMENT',
      message: `The file "${page.image}" is not among the site's files. ${dotFile(page.image) || 'A file name matches letter for letter: capitals and accents count.'}`,
      path: 'image',
    })
  const about = pageTags(doc, page, p.links, options.head, p.availableMedia)
  if (keep?.twin)
    about.push({
      tag: 'link',
      attrs: { rel: 'alternate', type: 'text/markdown', href: keep.twin },
    })
  // before the live script's own reading: its template is marked here, also on a measured page, whose rows a measure fills
  const marked = mode === 'live' && lowerRows(site)
  const rows = !p.ids && (marked || (mode === 'live' && !!tools?.rows))
  const live =
    mode === 'live' && !p.ids
      ? lowerLive(
          site,
          doc,
          // the document as sent (the skip link and the prompt included, they are real elements at run time): html, head, two metas, the title, the style, the body and the policy meta, then the page and what the page adds
          8 +
            Number(!!favicon) +
            dns.length +
            Number(early) +
            near.length +
            about.length +
            siteCount +
            exemptElements +
            (gpu ? countElements(gpu.element) : 0) +
            Number(!!gpu?.worker) +
            Number(inline.length > 0) +
            Number(canSwap) +
            Number(pointer) +
            Number(beacon) +
            Number(vendors) +
            Number(!!toolFile) +
            Number(search) +
            // the rows script and its preload
            (rows ? 2 : 0) +
            Number(scheme) +
            // the tool table and the tag of each tool script
            (tools ? 1 : 0) +
            agentFiles.length +
            // the islands script, the import map and a module tag for each island
            (hasIslands ? islands.length + (islands.length ? 2 : 1) : 0) +
            // the config, the script tag and its preload
            3,
          {
            used: liveUsed,
            sources: islandSources,
            grants,
            pageHref: slug => href({ page: slug }, doc, p.links),
          },
        )
      : undefined
  // Only a page that can be swapped to loads the nav script: a page loaded in full never swaps, so it needs none. A page
  // whose scripts would pass the ceiling with it is loaded in full. So is a page with a tool and no room for one more element:
  // 12 is more than the script tags a page gets beside one for each island.
  const toolBytes =
    (toolFile ? byteLength(toolFile.content) : 0) +
    (scheme ? byteLength(SCHEME_SCRIPT) : 0)
  const moduleBytes =
    islands.reduce((n, u) => n + (u.def.surface ? 0 : u.file.bytes), 0) +
    frames.reduce((n, f) => n + f.script.module, 0)
  const liveScript = others.states.polling ? POLLING_SCRIPT : LIVE_SCRIPT
  const liveIntegrity = others.states.polling
    ? POLLING_INTEGRITY
    : LIVE_INTEGRITY
  const roomForNav =
    !(toolFile || search || tools) ||
    siteCount + islands.length + 12 < BUDGETS.elements
  const surfaceBytes = islands.find(u => u.def.surface)?.file.bytes
  const swaps =
    canSwap &&
    roomForNav &&
    toolBytes +
      (search ? byteLength(SEARCH_SCRIPT) : 0) +
      moduleBytes +
      byteLength(NAV_SCRIPT) +
      (live?.used ? byteLength(liveScript) : 0) +
      (hasIslands ? byteLength(ISLANDS_SCRIPT) : 0) +
      frames.length * byteLength(FRAME_SCRIPT) <=
      options.registry.limits.appScripts
  if (rows)
    scripts.push({
      name: 'rows',
      src: `/${ROWS_PATH}`,
      integrity: ROWS_INTEGRITY,
    })
  if (live?.used)
    scripts.push({
      name: 'live',
      src: `/${LIVE_PATH}`,
      integrity: liveIntegrity,
    })
  if (swaps)
    scripts.push({
      name: 'nav',
      src: `/${NAV_PATH}`,
      integrity: NAV_INTEGRITY,
    })
  if (pointer)
    scripts.push({
      name: 'pointer',
      src: `/${POINTER_PATH}`,
      integrity: POINTER_INTEGRITY,
    })
  if (beacon)
    scripts.push({
      name: 'beacon',
      src: `/${BEACON_PATH}`,
      integrity: BEACON_INTEGRITY,
    })
  if (vendors)
    scripts.push({
      name: 'vendors',
      src: `/${VENDORS_PATH}`,
      integrity: VENDORS_INTEGRITY,
    })
  if (toolFile)
    scripts.push({
      name: toolFile.name,
      src: `/${toolFile.path}`,
      integrity: toolFile.integrity,
    })
  if (search)
    scripts.push({
      name: 'search',
      src: `/${SEARCH_PATH}`,
      integrity: SEARCH_INTEGRITY,
    })
  for (const f of agentFiles)
    scripts.push({
      name:
        f === agent ? 'tool' : f === agent!.more ? 'tool-more' : 'tool-surface',
      src: `/${f.path}`,
      integrity: f.integrity,
    })
  if (hasIslands) scripts.push(...islandScripts(islands, frames))

  // an island in the page, a host script or a plug-in's tool script may add elements the page does not hold; a frame is a document of its own
  const groups = new Set([
    ...baseGroups(site),
    ...[
      ...islands.map(u => u.def.module),
      ...hostScripts,
      ...agentFiles.map(f => f.code),
    ].flatMap(scriptGroups),
    ...islands.flatMap(u => u.def.creates ?? []),
  ])
  // a printed page is light where the site has a light scheme
  const light = doc.print && doc.look.dark !== 'dark'
  const short = (css: string) =>
    mode === 'live'
      ? shortCss(
          light ? darkOnScreen(css) : css,
          schemeTurns(p.shell, options, !!tools) ? undefined : doc.look.dark,
        )
      : css
  const css =
    fontFaceCss(fontsOf(doc, p.shell), p.fontBase, p.fonts) +
    // the cookie prompt's rule, on a page that has the prompt (not in the base rules, so the surface client carries none of it)
    (asks ? CONSENT_CSS : '') +
    short(
      (p.rtl
        ? // what stands off the page stands off its end, where nothing scrolls to it
          baseCss(groups).replace('left:-9999px', 'right:-9999px')
        : baseCss(groups)) +
        (groups.has('form') ? directedTrapCss(site) : '') +
        // the live header is sticky, so a focused field or an anchor scrolls in below it; its height is the content's, known only at run time, so 6em covers a usual header (57 to 84 px in the examples)
        (p.mode === 'live' && shows(p.trees[1], p.mode)
          ? 'html{scroll-padding-top:6em}'
          : '') +
        p.sheet(motion?.inlineClasses, motion?.hostAlpha).css +
        (toolFile ? TOOLS_CSS : '') +
        (search ? SEARCH_CSS : '') +
        (motion?.css ?? '') +
        // a printed page has the block's own ground in place of the drawing
        (gpu?.css && doc.print
          ? `@media screen{${gpu.css}}@media print{.culm-plane{display:none}}`
          : (gpu?.css ?? '')),
    ) +
    (doc.print ? PRINT_CSS : '') +
    (doc.print && printsWhite(doc.look) ? PRINT_LIGHT_CSS : '')
  const body: HtmlNode[] = [site]
  if (scheme)
    body.push({
      tag: 'script',
      raw: { kind: 'script', content: SCHEME_SCRIPT },
    })
  if (early)
    body.push({
      tag: 'script',
      attrs: { type: 'speculationrules' },
      raw: { kind: 'script', content: PREFETCH_RULES },
    })
  if (gpu) body.push(gpu.element)
  const written = joinScripts(inline)
  if (inline.length)
    body.push({ tag: 'script', raw: { kind: 'script', content: written } })
  // before the live script: a row it draws must find this one at work
  if (rows)
    body.push({
      tag: 'script',
      attrs: { defer: true, src: `/${ROWS_PATH}`, integrity: ROWS_INTEGRITY },
      raw: { kind: 'script', content: '' },
    })
  if (live?.used)
    body.push(
      {
        tag: 'script',
        attrs: { type: 'application/json', id: 'culm-live' },
        raw: { kind: 'json', content: JSON.stringify(live.config) },
      },
      {
        tag: 'script',
        attrs: {
          defer: true,
          src: `/${LIVE_PATH}`,
          integrity: liveIntegrity,
        },
        raw: { kind: 'script', content: '' },
      },
    )
  if (swaps)
    body.push({
      tag: 'script',
      attrs: { defer: true, src: `/${NAV_PATH}`, integrity: NAV_INTEGRITY },
      raw: { kind: 'script', content: '' },
    })
  if (pointer)
    body.push({
      tag: 'script',
      attrs: {
        defer: true,
        src: `/${POINTER_PATH}`,
        integrity: POINTER_INTEGRITY,
      },
      raw: { kind: 'script', content: '' },
    })
  if (beacon)
    body.push({
      tag: 'script',
      attrs: {
        defer: true,
        src: `/${BEACON_PATH}`,
        integrity: BEACON_INTEGRITY,
        ...counted.attrs,
      },
      raw: { kind: 'script', content: '' },
    })
  if (vendors)
    body.push({
      tag: 'script',
      attrs: {
        defer: true,
        src: `/${VENDORS_PATH}`,
        integrity: VENDORS_INTEGRITY,
        ...vended.attrs,
        ...(asks ? { 'data-consent': 'ask' } : {}),
      },
      raw: { kind: 'script', content: '' },
    })
  if (toolFile)
    body.push({
      tag: 'script',
      attrs: {
        defer: true,
        src: `/${toolFile.path}`,
        integrity: toolFile.integrity,
      },
      raw: { kind: 'script', content: '' },
    })
  if (search)
    body.push({
      tag: 'script',
      attrs: {
        defer: true,
        src: `/${SEARCH_PATH}`,
        integrity: SEARCH_INTEGRITY,
      },
      raw: { kind: 'script', content: '' },
    })
  // on a page that changes in place the table is a part of what is changed: the old one goes with its page
  if (tools && swaps) site.children = [...(site.children ?? []), tools.node]
  if (tools)
    body.push(
      ...(swaps ? [] : [tools.node]),
      ...agentFiles.map((f): HtmlNode => ({
        tag: 'script',
        attrs: { defer: true, src: `/${f.path}`, integrity: f.integrity },
        raw: { kind: 'script', content: '' },
      })),
    )
  if (hasIslands) body.push(...islandTags(islands))
  for (const content of hostScripts)
    body.push({ tag: 'script', raw: { kind: 'script', content } })
  let html = `<!doctype html>${writeHtml({
    tag: 'html',
    attrs: {
      lang: p.lang,
      dir: p.rtl ? 'rtl' : undefined,
      // a page with host scripts, which a swap would not run, loads in full; so does one with a tracked container, which its script wires only as the page loads
      'data-n': nav ? (swaps ? '1' : '0') : undefined,
      // first paint of a style that reads a site value, before the script mirrors the real one; a secret is only ever set or unset
      ...Object.fromEntries(
        [...readValues].flatMap(name => {
          const v = siteValues.get(name)
          return v
            ? [[`data-v-${name}`, v.secret ? 'unset' : String(v.initial)]]
            : []
        }),
      ),
    },
    children: [
      {
        tag: 'head',
        children: [
          { tag: 'meta', attrs: { charset: 'utf-8' } },
          {
            tag: 'meta',
            attrs: {
              name: 'viewport',
              content: 'width=device-width, initial-scale=1',
            },
          },
          {
            tag: 'title',
            children: [
              options.title ??
                (page.titleOnly ? page.title : `${page.title} · ${doc.name}`),
            ],
          },
          ...(favicon
            ? [{ tag: 'link', attrs: { rel: 'icon', href: favicon } }]
            : []),
          ...near,
          ...dns,
          ...about,
          ...(options.head ?? []),
          // Culm's own, after the host's tags, in every mode
          ...(options.alternates ?? []).map(a => ({
            tag: 'link',
            attrs: {
              rel: 'alternate',
              hreflang: a.code,
              // a search engine asks for the full address
              href: doc.url ? new URL(a.href, doc.url).href : a.href,
            },
          })),
          // found at the end of the page otherwise, and the first request of a live page waits for them; they run in the order of their tags
          ...(live?.used
            ? [
                ...(rows ? [[ROWS_PATH, ROWS_INTEGRITY]] : []),
                [LIVE_PATH, liveIntegrity],
              ].map(([path, integrity]) => ({
                tag: 'link',
                attrs: {
                  rel: 'preload',
                  as: 'script',
                  href: `/${path}`,
                  integrity,
                },
              }))
            : []),
          { tag: 'style', raw: { kind: 'style', content: css } },
        ],
      },
      { tag: 'body', children: body },
    ],
  })}`
  if (mode === 'live') {
    const hashes = [
      ...executableHashes(scripts),
      ...hostScripts.map(s => integrityOf(new TextEncoder().encode(s))),
      ...(scheme ? [SCHEME_INTEGRITY] : []),
      ...(early ? [integrityOf(new TextEncoder().encode(PREFETCH_RULES))] : []),
    ]
    if (siteHashes) hashes.forEach(h => siteHashes.add(h))
    else
      html = withPolicy(
        html,
        sitePolicy({
          scriptHashes: hashes,
          navigation: swaps,
          fetchSelf: fetchSelf || search,
          worker: gpu?.worker,
          wasm: gpu?.usesWasm,
          backends: doc.backends,
          origins: doc.origins,
          assetOrigins: options.assetOrigins,
          frameOrigins: options.frameOrigins,
          embeds: [...embeds],
          // a form with no address posts to its own page
          formAction: [formSource(p.links.form?.()) ?? "'self'", ...formTo],
          connect: counted.connect,
          vendorOrigins: vended.origins,
        }),
      )
  }
  if (siteWasm && gpu?.wasmModules.length) {
    for (const m of gpu.wasmModules) {
      const key = `${m.name}:${m.sha256}`
      const known = siteWasm.get(key)
      if (known) known.pages.push(page.id)
      else siteWasm.set(key, { ...m, pages: [page.id] })
    }
  }

  // a measured page holds still and loads no script; it reports the css and scripts a build of it ships, which only building it gives exactly
  const twin = p.ids
    ? build(doc, page, { ...options, mode: 'live' }, effects)
    : undefined
  // the live build failed where the measured one did not: its problems (the live page's) are what culm build would refuse
  if (twin && !twin.ok) return twin
  // what Culm adds for the visitor (the skip link, the cookie prompt) and the page's `css` limit does not count
  const exempt = [SKIP_CSS, CONSENT_CSS, PRINT_CSS, PRINT_LIGHT_CSS].reduce(
    (n, r) => n + (css.includes(r) ? byteLength(r) : 0),
    0,
  )
  const stats: PageStats = {
    bytes: byteLength(html),
    styleBytes: byteLength(css),
    ...(exempt && { styleExempt: exempt }),
    // Preserve the original base joins. The GPU loader pays for its own separator.
    scriptBytes: {
      base: inline.length
        ? byteLength(inline.find(s => s.name === 'base')?.code ?? '') +
          inline.length -
          1 -
          Number(!!gpu && inline.length > 1)
        : 0,
      states: byteLength(scripts.find(s => s.name === 'states')?.code ?? ''),
      ...(scripts.some(s => s.name === 'pictures') && {
        pictures: byteLength(PICTURES_SCRIPT),
      }),
      ...(motion?.timeline && { timeline: byteLength(timeline) }),
      ...(gpu && {
        gpuLoader: byteLength(GPU_LOADER_SCRIPT) + Number(inline.length > 1),
        gpuHost: byteLength(GPU_HOST_SCRIPT),
      }),
      ...(live?.used && { live: byteLength(liveScript) }),
      ...(rows && { rows: byteLength(ROWS_SCRIPT) }),
      ...(swaps && { nav: byteLength(NAV_SCRIPT) }),
      ...(pointer && { pointer: byteLength(POINTER_SCRIPT) }),
      ...(beacon && { beacon: byteLength(BEACON_SCRIPT) }),
      ...(vendors && { vendors: byteLength(VENDORS_SCRIPT) }),
      // the scheme restore is the tools' own, so it is priced with them
      ...(toolBytes && { tools: toolBytes }),
      ...(search && { search: byteLength(SEARCH_SCRIPT) }),
      ...(hasIslands && {
        islands: byteLength(ISLANDS_SCRIPT),
        // each frame counts the text of its module and its own copy of the runtime (`frame`)
        modules: moduleBytes,
      }),
      ...(surfaceBytes && { surface: surfaceBytes }),
      ...(frames.length && { frame: frames.length * byteLength(FRAME_SCRIPT) }),
      ...(agentFiles.length && {
        tool: agentFiles.reduce((n, f) => n + f.bytes, 0),
      }),
      ...(hostScripts.length && {
        host: hostScripts.reduce((n, s) => n + byteLength(s), 0),
      }),
    },
    ...(tools && { toolTableBytes: tools.bytes }),
    // Site + inert/executable body scripts, plus one reserved live display slot.
    // the host's scripts are its own, like its head tags: neither counts
    elements:
      siteCount + body.length - 1 - hostScripts.length + Number(!!gpu?.worker),
    depth: p.depth,
    ...(gpu && { gpuData: gpu.stats }),
  }
  if (twin)
    Object.assign(stats, {
      styleBytes: twin.stats.styleBytes,
      styleExempt: twin.stats.styleExempt,
      scriptBytes: twin.stats.scriptBytes,
      elements: twin.stats.elements,
    })
  return {
    ok: true,
    html,
    css,
    scripts,
    ...(scheme && { scheme: true as const }),
    embeds: [...embeds],
    formTo: [...formTo],
    ...(fetchSelf && { fetch: 'self' as const }),
    ...(nav &&
      !swaps && {
        fullLoad: cannotSwap.length
          ? cannotSwap
          : [
              roomForNav
                ? 'its scripts and nav.js pass limits.appScripts'
                : `its elements come close to the limit of ${BUDGETS.elements}`,
            ],
      }),
    ...(gpu && { gpu: { usesWasm: gpu.usesWasm } }),
    ...((gpu ||
      rows ||
      live?.used ||
      swaps ||
      pointer ||
      beacon ||
      vendors ||
      toolFile ||
      search ||
      tools ||
      hasIslands) && {
      assets: [
        ...(gpu ? [{ path: GPU_HOST_PATH, content: GPU_HOST_SCRIPT }] : []),
        ...(rows ? [{ path: ROWS_PATH, content: ROWS_SCRIPT }] : []),
        ...(live?.used ? [{ path: LIVE_PATH, content: liveScript }] : []),
        ...(swaps ? [{ path: NAV_PATH, content: NAV_SCRIPT }] : []),
        ...(pointer ? [{ path: POINTER_PATH, content: POINTER_SCRIPT }] : []),
        ...(beacon ? [{ path: BEACON_PATH, content: BEACON_SCRIPT }] : []),
        ...(vendors ? [{ path: VENDORS_PATH, content: VENDORS_SCRIPT }] : []),
        ...(toolFile
          ? [{ path: toolFile.path, content: toolFile.content }]
          : []),
        ...(search ? [{ path: SEARCH_PATH, content: SEARCH_SCRIPT }] : []),
        ...agentFiles.map(f => ({ path: f.path, content: f.code })),
        ...(hasIslands ? islandAssets(islands) : []),
      ],
    }),
    stats,
    ...((live?.short.length ||
      (rows && swaps) ||
      p.unset.length ||
      p.apart.length ||
      gpu?.blends.length) && {
      notices: [
        ...(gpu?.blends ?? []).map(({ id, path, region, held, top }) => ({
          code: 'UNSUPPORTED_CAPABILITY' as const,
          nodeId: id,
          path,
          message: held
            ? `Its blend is in a block that is a layer of its own and does not hold the shader of "${region}". In Chrome and Edge that keeps both; in Safari and Firefox the shader then shows its own background all the same.`
            : `Its blend can reach the shader of "${region}", which shows its own background for as long: a blend could turn a small change of light into a flash. ${top ? 'Take the blend off: an open popover or dialog lies above the page, and no block around it holds its blend.' : 'Take the blend off, or put it in a block that is a layer of its own and does not hold the shader: one of kind "free" or with "grain". In Chrome and Edge that keeps both; in Safari and Firefox the shader then shows its own background all the same.'}`,
        })),
        ...p.apart.map(({ id, path, list }) => ({
          code: 'INVALID_NODE' as const,
          nodeId: id,
          path,
          message: `This button works on "${list}", a list inside a row, and there is one of those for each row, so it does nothing: put the button in the same row, or take the list out of the row.`,
        })),
        ...p.unset.map(({ id, field, rows, type }) => ({
          code: type
            ? ('INVALID_NODE' as const)
            : ('RESOURCE_LIMIT_EXCEEDED' as const),
          nodeId: id,
          path: 'on',
          message: `In ${rows} ${rows === 1 ? 'row' : 'rows'} the field "${field}" ${
            type
              ? `holds no ${type} that can be sent exactly, and the click sets a site value to it, so the actions of that click are left out there and a button is switched off. Give each row that field, or bind another. A number past 9007199254740991 loses its last digits: write a long id as text.`
              : `has more than ${VALUE_WORD_MAX} characters, the most a click sets a site value to, so the actions of that click are left out there and a button is switched off. Bind a shorter field, such as an id.`
          }`,
        })),
        ...(rows && swaps
          ? [
              {
                code: 'UNSUPPORTED_CAPABILITY' as const,
                path: 'navigation',
                message:
                  'This page dresses, filters, sorts or counts rows by their data, or has a tool that does, which takes the script rows.js. A page change in place cannot add that script, so the first step to such a page loads it in full; after it, pages change in place again.',
              },
            ]
          : []),
        ...(live?.short ?? []).map(({ source, asked, shown }) => ({
          code: 'RESOURCE_LIMIT_EXCEEDED' as const,
          path: 'elements',
          measured: asked,
          limit: shown,
          message: `The live list of "${source}" asks for ${asked} rows and shows at most ${shown}: that is the room the page has left of its ${BUDGETS.elements} elements. Set repeat.max to ${shown} or less and ask the server for pages of that size, or draw fewer elements in a row.`,
        })),
      ],
    }),
    problems: [
      ...cutProblems(p.over, options.registry.limits.depth),
      ...missingMedia.values(),
      ...barred,
      ...lostTagProblems(p.lostTags),
      ...(mode === 'live' ? persistentProblems(p.trees, p.islands) : []),
      // a cut page already says so: its elements ceiling is the same cause
      ...checkBudgets(stats, options.limits, options.registry)
        .filter(b => !(p.over && b.path === 'elements'))
        .map(b =>
          b.path === 'css'
            ? { ...b, message: b.message + heaviest(css, p.trees, p.classOf) }
            : b,
        ),
    ],
  }
}
