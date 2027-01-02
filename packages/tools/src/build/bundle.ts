import { pageSource, rowPages } from '@culmjs/core/data'
import {
  copyFile,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { basename, dirname, join, posix, resolve, sep } from 'node:path'
import {
  FONTS,
  buildIdentity,
  compileSite,
  policyHeader,
  walk,
  chromeRoots,
} from '@culmjs/core'
import type {
  PageReuse,
  Problem,
  CompiledSite,
  Manifest,
  Node,
  SiteDocument,
  SiteFonts,
} from '@culmjs/core'
import { ownPath } from '@culmjs/core/internal/projection'
import { silentLosses } from '@culmjs/core/measure'
import { SOURCES, mediaAddresses, mediaPictures } from '../shared.ts'
import {
  fileDigest,
  inside,
  media,
  refusal,
  type MediaFile,
} from '../folder/files.ts'
import { islandHashes } from '../folder/islands.ts'
import { linkedHistory } from '../folder/links.ts'
import {
  commitMark,
  journalDamaged,
  journalFile,
  plainText,
  processAlive,
  withFolderLock,
} from '../folder/store.ts'
import { inFileOrder, type Loaded } from '../folder/load.ts'
import type { Located } from '../folder/plugins.ts'
import { openProject, type Project } from '../folder/project.ts'
import { trackerOptions } from '../folder/trackers.ts'
import { LOCK_FILE } from '../packages/lock.ts'
import { fileHashes as packageHashes } from '../packages/facts.ts'
import { readPackages } from '../packages/read.ts'
import { packagesOf } from '../packages/view.ts'
import { pagesOnDisk } from './pageCache.ts'

export const MANIFEST_FILE = 'culm-manifest.json'
/** The absolute output path and the process staging it. */
const STAGING_FILE = '.culm-staging'

const exists = (p: string) =>
  lstat(p).then(
    () => true,
    () => false,
  )

/** True when `<target>/culm-manifest.json` is a JSON object whose `build` is a 64-character lower-case hex string: only then is the folder one Culm wrote and may clear. */
export async function ownsOutput(target: string): Promise<boolean> {
  try {
    const m: { build?: unknown } | null = JSON.parse(
      await readFile(join(target, MANIFEST_FILE), 'utf8'),
    )
    return (
      typeof m === 'object' &&
      m !== null &&
      typeof m.build === 'string' &&
      /^[0-9a-f]{64}$/.test(m.build)
    )
  } catch {
    return false
  }
}

/** Only after the new output is in place can we discard a stopped build's `previous`. */
async function removeOldStaging(target: string, old: string) {
  if (!(await lstat(old)).isDirectory()) return
  const marker = await plainText(join(old, STAGING_FILE))
  if (marker === target) {
    // Older builds wrote only the path. Leave an unrecognised backup alone.
    const previous = join(old, 'previous')
    if ((await exists(previous)) && !(await ownsOutput(previous))) return
  } else {
    // Projects sharing an output have separate locks. A stalled holder can also lose its lock while alive.
    const owner = JSON.parse(marker)
    if (
      owner?.target !== target ||
      !Number.isInteger(owner.pid) ||
      owner.pid <= 0 ||
      processAlive(owner.pid)
    )
      return
  }
  await rm(old, { recursive: true, force: true })
}

/**
 * What a build hashes of the project's files: the files it ships from assets/ and fonts/ with each used font's font.json (see `hashed`), every
 * islands/*.js and every file of each package the site uses, each as a project-relative path with its SHA-256, in path order within each. `culm check` and `measure` take their build identity from this,
 * so it is the one of `culm build`. The compiled pages say which fonts are used. Links that leave the project are not read.
 */
export async function buildFiles(
  project: Pick<Project, 'dir' | 'registry' | 'config' | 'links' | 'loaded'> & {
    held: Pick<Project['held'], 'fonts' | 'icons'>
  },
  doc: SiteDocument,
  data: Loaded['data'],
  // the media of the snapshot a request works from; read now when none is given
  given?: MediaFile[],
  // the site compiled with those same media by buildPreflight
  compiled?: CompiledSite,
) {
  const hashes = given ?? (await media(project.dir)).hashes
  const site = compiled ?? compileSite(doc, siteOptions(project, hashes, data))
  return [
    ...hashed(site.files, hashes, project.held.fonts),
    ...(await islandHashes(project.dir, project.registry)),
    ...packageInputs(doc, project.loaded, project.registry),
  ]
}

/** Every file of each package the site uses, as an input of the build identity: another approved version is another build. */
const packageInputs = (
  doc: SiteDocument,
  loaded: Loaded,
  registry: Project['registry'],
) => {
  const held = packagesOf(registry)
  return [...usedPackages(doc, loaded, registry, held)].flatMap(name =>
    Object.entries(packageHashes(held.get(name)?.files ?? new Map())).map(
      ([path, sha256]) => ({ path: `packages/${name}/${path}`, sha256 }),
    ),
  )
}

/** The options `compileSite` gets for a folder site: build, the dev server and `buildFiles` compile alike. */
const siteOptions = (
  project: Pick<Project, 'registry' | 'config' | 'links'> & {
    held: Pick<Project['held'], 'fonts' | 'icons'>
  },
  hashes: MediaFile[],
  data: Loaded['data'],
) => ({
  registry: project.registry,
  data,
  links: project.links,
  availableMedia: mediaAddresses(hashes),
  pictures: mediaPictures(hashes),
  fonts: project.held.fonts,
  icons: project.held.icons,
  ...(project.config.limits ? { limits: project.config.limits } : {}),
  ...(project.config.favicon ? { favicon: project.config.favicon } : {}),
  ...trackerOptions(project.config),
})

// Reserve the same source directory names on all platforms, including when
// the output does not exist yet or the project moves between file systems.
const fold = (p: string) => p.toLowerCase()
const within = (inner: string, outer: string) =>
  fold(inner) === fold(outer) || inside(fold(outer), fold(inner))
/** The real path of a path that may not exist yet: the nearest existing ancestor's real path plus the missing segments. */
const realish = async (p: string): Promise<string> => {
  const rest: string[] = []
  for (let cur = resolve(p); ; cur = dirname(cur)) {
    try {
      return join(await realpath(cur), ...rest)
    } catch {
      if (dirname(cur) === cur) return resolve(p)
      rest.unshift(basename(cur))
    }
  }
}
/** True when the output folder, by real path, is not strictly inside the project folder or lies inside one of its source folders. */
async function outRefused(dir: string, target: string): Promise<boolean> {
  const out = await realish(target)
  const root = await realish(dir)
  if (!inside(fold(root), fold(out))) return true
  for (const name of SOURCES) {
    const src = join(root, name)
    if (within(out, src) || within(out, await realish(src))) return true
  }
  return false
}

const outProblem = (target: string): Located =>
  bad(
    `The output folder "${target}" is, holds or lies inside the project folder or one of its source folders.`,
  )

/** A folder that changed while a request read it: nothing was used, and the request is to be made again. */
export const staleRead: Located = {
  code: 'REVISION_CONFLICT',
  message: 'The folder changed while it was read; run it again.',
}
/** A commit journal that is not JSON or does not list its paths: not a commit in flight, so running the request again changes nothing. */
export const damagedJournal: Located = {
  code: 'INVALID_DOCUMENT',
  file: '.culm/journal.json',
  message:
    'The commit journal .culm/journal.json is damaged and cannot be read, so the folder was not read. Check that your files are as you want them, delete that file, then run it again.',
}
/** A commit journal that stays: its writer crashed halfway, or takes very long. */
const halfWritten: Located = {
  code: 'REVISION_CONFLICT',
  file: '.culm/journal.json',
  message:
    'A write to this folder stopped halfway or has not finished, so the files may hold half of an edit, and nothing was built or checked. Run it again. If it says the same, let your agent read the site over culm mcp, which puts the files back as they were before that write, or check that the files are as you want them and delete .culm/journal.json.',
}
/** Why the folder's `.culm/` stops a build or a check: a link in it, or a damaged journal. */
const historyProblem = async (dir: string): Promise<Located | undefined> =>
  (await linkedHistory(dir)) ??
  ((await journalDamaged(dir)) ? damagedJournal : undefined)
/** How long a build or a check tries to read the folder between two writes. */
const WHOLE_MS = 5000
/**
 * `openProject` for `culm build` and `culm check`, read again until no commit touched the folder meanwhile, so the project is of one
 * revision. It takes no lock and does not undo a write that stopped: only what reads the history changes the site's files.
 */
export async function openWhole(
  dir: string,
  options?: Parameters<typeof openProject>[1],
): Promise<Project | { problems: Located[] }> {
  const until = performance.now() + WHOLE_MS
  for (;;) {
    const history = await historyProblem(dir)
    if (history) return { problems: [history] }
    const mark = await commitMark(dir)
    if (mark !== undefined) {
      const project = await openProject(dir, options)
      if (mark === (await commitMark(dir))) return project
    }
    if (performance.now() > until)
      return { problems: [mark === undefined ? halfWritten : staleRead] }
    await new Promise(r => setTimeout(r, 20))
  }
}
/** Whether two reads list the same files, in the same order, with the same bytes. */
export const sameMedia = (
  a: { path: string; sha256: string }[],
  b: { path: string; sha256: string }[],
) =>
  a.length === b.length &&
  a.every((h, i) => h.path === b[i]!.path && h.sha256 === b[i]!.sha256)

const bad = (message: string, extra: Partial<Located> = {}): Located => ({
  code: 'INVALID_DOCUMENT',
  message,
  ...extra,
})

/** The packages the document uses: one of its components is used (by a page, the header or the footer, or by a component that is), or one of its islands is drawn. */
export function usedPackages(
  doc: SiteDocument,
  loaded: Loaded,
  registry: Project['registry'],
  held: ReadonlyMap<string, unknown>,
): Set<string> {
  const comps = new Map(doc.components.map(c => [c.id, c]))
  const seen = new Set<string>()
  const used = new Set<string>()
  // an island is named by a node, an instance's overrides, or a component's variant patches (the same three as `buildIdentity`)
  const named = (o: { props?: Record<string, unknown> } | undefined) => {
    const owner =
      typeof o?.props?.island === 'string'
        ? registry.island(o.props.island)?.plugin
        : undefined
    if (owner !== undefined && held.has(owner)) used.add(owner)
  }
  const visit = (root: Node): void =>
    walk(root, n => {
      if (n.kind === 'island') named(n)
      // an override belongs to its instance, so it is read for every use, not once for the component
      if (n.kind === 'instance')
        for (const o of Object.values(n.overrides ?? {})) named(o)
      if (n.kind !== 'instance' || !n.component || seen.has(n.component)) return
      seen.add(n.component)
      const at = /^packages\/([^/]+)\//.exec(
        loaded.map.pieceFile(n.component) ?? '',
      )
      if (at) used.add(at[1]!)
      const c = comps.get(n.component)
      if (!c) return
      for (const v of c.variants ?? [])
        for (const o of Object.values(v.patch ?? {})) named(o)
      visit(c.root)
    })
  for (const p of doc.pages) visit(p.root)
  chromeRoots(doc).forEach(visit)
  return used
}

/** The first part of the paths build writes for itself. */
const WRITTEN = [
  'assets',
  '_fonts',
  '_culm',
  '_headers',
  '_redirects',
  'sitemap.xml',
  'feed.xml',
  '404.html',
  'vercel.json',
  'firebase.json',
  '.nojekyll',
  MANIFEST_FILE,
]

/** A page that is on may not take a path build writes. Shared with the dev server. */
export function slugProblems(doc: SiteDocument, loaded: Loaded): Located[] {
  const problems: Located[] = []
  for (const p of rowPages(doc, loaded.data?.rows).doc.pages) {
    const top = p.slug.split('/')[1]
    if (p.on && WRITTEN.includes(top!))
      problems.push(
        loaded.map.locateProblem(
          bad(`The slug "${p.slug}" is a path the build writes ("${top}").`, {
            path: `pages.${pageSource(p.id)}.slug`,
          }),
        ),
      )
  }
  return problems
}

/** The file that stands at an old address where the host is told of no redirect. */
const oldFile = (from: string) => {
  const path = decodeURIComponent(from.slice(1))
  return /\.html?$/i.test(path) ? path : `${path}/index.html`
}
/** A path as a disk that ignores case, or how an accent is written, reads it. */
const onDisk = (path: string) =>
  path.toLowerCase().toUpperCase().normalize('NFC').toLowerCase()
/** The hosts that read redirects from a file of their own; any other gets a page at each old address. */
const TOLD: Project['config']['host'][] = [
  'vercel',
  'firebase',
  'netlify',
  'cloudflare',
]

/** An old address may not be a path build writes, nor its file another file of the site. Shared with the dev server. */
export function redirectFileProblems(
  doc: SiteDocument,
  loaded: Loaded,
  { host, features }: Pick<Project['config'], 'host' | 'features'>,
): Located[] {
  const olds = Object.keys(doc.redirects ?? {})
  if (!olds.length) return []
  // a page's file, and its Markdown twin
  const files = new Map(
    rowPages(doc, loaded.data?.rows).doc.pages.flatMap(p => {
      if (!p.on || p.notFound) return []
      const file = `${p.slug}/index.html`.replace(/^\/+/, '')
      return [
        [file, p.slug] as const,
        [`${file}.md`, `${p.slug}, in Markdown`] as const,
      ]
    }),
  )
  return olds.flatMap(from => {
    const say = (message: string) => [
      loaded.map.locateProblem(bad(message, { path: `redirects.${from}` })),
    ]
    const told = TOLD.includes(host)
    const first = from.split('/')[1]!
    const top = told ? first : onDisk(decodeURIComponent(first))
    if (
      WRITTEN.includes(top) ||
      (doc.pages.length && top === 'llms.txt') ||
      (features?.llms && top === 'llms-full.txt')
    )
      return say(
        `The redirect "${from}" starts at a path the build writes ("${top}").`,
      )
    if (told) return []
    const file = onDisk(oldFile(from))
    const other =
      files.get(file) ??
      [...files].find(
        ([f]) => f.startsWith(`${file}/`) || file.startsWith(`${f}/`),
      )?.[1]
    files.set(file, from)
    return other === undefined
      ? []
      : say(
          `"${from}" and "${other}" would be one file, and this site has no host that reads redirects from a list. Remove one, or name the host under "host" in culm.json (vercel, firebase, netlify or cloudflare).`,
        )
  })
}

/** The redirects to a full address on the site's own `url` where Culm knows nothing: another app, or a misspelt address. One note for all. */
function strayRedirects(
  { redirects, url }: SiteDocument,
  site: CompiledSite,
  media: string[],
): Problem[] {
  const known = new Set([
    MANIFEST_FILE,
    ...site.files.map(f => f.path),
    ...media.map(f => (f.startsWith('fonts/') ? `_${f}` : f)),
    ...Object.keys(redirects ?? {}).map(f => decodeURIComponent(f.slice(1))),
  ])
  const stray = Object.entries(redirects ?? {}).filter(([, to]) => {
    const path = ownPath(to, url)?.slice(1)
    return (
      path !== undefined &&
      !known.has(path) &&
      !known.has(path ? `${path}/index.html` : 'index.html')
    )
  })
  if (!stray.length) return []
  const more = stray.length - 3
  return [
    bad(
      `Culm knows no page or file at ${stray
        .slice(0, 3)
        .map(([, to]) => `"${to.slice(0, 200)}"`)
        .join(
          ', ',
        )}${more > 0 ? ` and ${more} more` : ''}, where a redirect leads. Check the spelling, unless another app answers there.`,
      { path: `redirects.${stray[0]![0]}` },
    ),
  ]
}

/** The redirects from `/a.html` that a host may give a visitor of `/a`, where `/a` is a page or leads elsewhere: a note for each. */
function hidingRedirects(doc: SiteDocument, site: CompiledSite): Problem[] {
  const all = doc.redirects ?? {}
  const page = (to: string) =>
    to.startsWith('/') ? to.split('#')[0] : (ownPath(to, doc.url) ?? to)
  return Object.entries(all).flatMap(([from, to]) => {
    const at = from.replace(/\.html$/i, '')
    const right =
      all[at] ?? (site.files.some(f => f.path === oldFile(at)) ? at : undefined)
    return at === from ||
      right === undefined ||
      [at, page(right)].includes(page(to))
      ? []
      : [
          bad(
            `"${from}" leads to "${to.slice(0, 200)}", and some hosts answer "${at}" with the file at "${from}", so a visitor of "${at}" could land there too. Give both one new address, or name the host under "host" in culm.json (vercel, firebase, netlify or cloudflare).`,
            { path: `redirects.${from}` },
          ),
        ]
  })
}

/**
 * The new address with its last slash where a page of the site, or of another redirect, stands: a host may answer `/about` with
 * `about.html`, and that page would then lead to itself.
 */
const withSlash = (to: string, files: Set<string>, url?: string) => {
  const at = to.search(/[?#]|$/)
  const path = to.startsWith('/')
    ? decodeURIComponent(to.slice(0, at))
    : ownPath(to, url)
  return path !== undefined &&
    to[at - 1] !== '/' &&
    files.has(`${path.slice(1)}/index.html`)
    ? `${to.slice(0, at)}/${to.slice(at)}`
    : to
}

const escaped = (s: string) =>
  s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)
/** A page at an old address: it leads on at once, tells a search engine where the page is, and holds a link for a browser that stays. */
const oldPage = (to: string, files: Set<string>, url = '') => {
  const at = escaped(withSlash(to, files, url))
  const full = escaped(to.startsWith('/') ? url + to : to)
  return `<!doctype html><html><head><meta charset="utf-8"><title>${at}</title><meta name="robots" content="noindex"><link rel="canonical" href="${full}"><meta http-equiv="refresh" content="0;url=${at}"><meta name="viewport" content="width=device-width"></head><body><a href="${at}">${at}</a></body></html>\n`
}

/** How the policy reaches the visitor on a host: in a response header, or only in the `<meta>` of each page (which cannot carry `frame-ancestors` or `report-uri`). */
export type PolicyDelivery = 'header' | 'meta-only'
export const policyDelivery = (
  host: Project['config']['host'],
): PolicyDelivery => (host === 'github-pages' ? 'meta-only' : 'header')

/** Cloudflare Pages reads this many rules of `_headers`; the policy is one of them. */
const CLOUDFLARE_RULES = 100

/** What a host cannot do with the site's `cache` settings. Shared with the dev server. */
export function cacheProblems(
  doc: SiteDocument,
  loaded: Loaded,
  host: Project['config']['host'],
): Located[] {
  const problem = (message: string, path: string) =>
    loaded.map.locateProblem(bad(message, { path }))
  if (host === 'github-pages')
    return [
      ...(doc.cache === undefined ? [] : ['cache']),
      ...doc.pages.flatMap((p, i) =>
        p.cache === undefined ? [] : [`pages.${i}.cache`],
      ),
    ].map(path =>
      problem(
        'GitHub Pages sends its own Cache-Control and takes none from a site, so cache does nothing there. Remove it, or serve the site from another host and name it under "host" in culm.json.',
        path,
      ),
    )
  const rules = rowPages(doc, loaded.data?.rows).doc.pages.filter(
    p => p.on && !p.notFound && (p.cache ?? doc.cache) !== undefined,
  ).length
  return host === 'cloudflare' && rules >= CLOUDFLARE_RULES
    ? [
        problem(
          `cache is set for ${rules} pages, each a rule of _headers, and Cloudflare Pages reads at most ${CLOUDFLARE_RULES - 1} beside the policy. Set cache on fewer pages and not on the site, or remove it and set a Cache Rule in the Cloudflare dashboard.`,
          doc.cache === undefined ? 'pages' : 'cache',
        ),
      ]
    : []
}

/** The files a host needs besides `_headers` (which Netlify and Cloudflare Pages read): its own file for the policy header and the redirects, or what makes it serve the output as it is. */
export function hostFiles(
  host: Project['config']['host'],
  site: CompiledSite,
  /** Where the site is published, for the canonical link of a page at an old address. */
  url?: string,
): { path: string; content: string }[] {
  const redirects = site.redirects ?? []
  const header = { key: 'Content-Security-Policy', value: policyHeader(site) }
  const cached = (source: (path: string) => string) =>
    (site.cache ?? []).map(c => ({
      source: source(c.path),
      headers: [{ key: 'Cache-Control', value: c.value }],
    }))
  const json = (v: unknown) => JSON.stringify(v, null, 2) + '\n'
  if (host === 'vercel')
    return [
      {
        path: 'vercel.json',
        content: json({
          // Vercel serves a page with and without the last slash, and a source matches one exact path
          headers: [
            { source: '/(.*)', headers: [header] },
            ...cached(path => path.replace(/(?<=.)\/$/, '{/}?')),
          ],
          ...(redirects.length && {
            redirects: redirects.map(({ from, to }) => ({
              source: `${from}{/}?`,
              // Vercel reads these as a pattern
              destination: to.replace(
                /[(){}*]|:(?=\w*[A-Za-z_])/g,
                c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
              ),
              permanent: true,
            })),
          }),
        }),
      },
    ]
  if (host === 'firebase')
    return [
      {
        path: 'firebase.json',
        content: json({
          hosting: {
            public: '.',
            ignore: ['firebase.json', '**/.*', '**/node_modules/**'],
            headers: [
              { source: '**', headers: [header] },
              ...cached(path => path),
            ],
            ...(redirects.length && {
              redirects: redirects.map(({ from, to }) => ({
                source: `${from}{,/}`,
                destination: to,
                type: 301,
              })),
            }),
          },
        }),
      },
    ]
  if (host === 'netlify' || host === 'cloudflare')
    return redirects.length
      ? [
          {
            path: '_redirects',
            // Netlify reads an address with and without its last slash as one; Cloudflare Pages does not
            content: redirects
              .flatMap(({ from, to }) => [
                `${from} ${to} 301\n`,
                ...(host === 'cloudflare' ? [`${from}/ ${to} 301\n`] : []),
              ])
              .join(''),
          },
        ]
      : []
  const files = new Set([
    ...site.files.map(f => f.path),
    ...redirects.map(r => oldFile(r.from)),
  ])
  const pages = redirects.map(({ from, to }) => ({
    path: oldFile(from),
    content: oldPage(to, files, url),
  }))
  // GitHub Pages' branch deploy runs Jekyll, which leaves out `_culm/` and `_fonts/` unless this file is there
  return host === 'github-pages'
    ? [{ path: '.nojekyll', content: '' }, ...pages]
    : pages
}

/** The font files the compiled pages ask for, relative to fonts/ (the @font-face rules of the fonts actually used). */
const wantedFonts = (files: { path: string; content: string }[]) =>
  new Set(
    files
      .filter(f => /(^|\/)(index|404)\.html$/.test(f.path))
      .flatMap(f =>
        [
          ...(
            f.content.match(/<style>([\s\S]*?)<\/style>/)?.[1] ?? ''
          ).matchAll(/@font-face\{[^}]*\/_fonts\/([^)"']+)\)/g),
        ].map(m => m[1]!),
      ),
  )

/** What the build hashes and copies: every file under assets/, and of fonts/ the files the pages ask for plus the licence beside them. Orphan files, locks and fetch folders stay out. */
const shipped = <T extends { path: string }>(
  files: { path: string; content: string }[],
  hashes: T[],
): T[] => {
  const wanted = wantedFonts(files)
  const dirs = new Set([...wanted].map(f => posix.dirname(f)))
  return hashes.filter(({ path }) => {
    if (!path.startsWith('fonts/')) return true
    const rel = path.slice(6)
    return (
      wanted.has(rel) ||
      (dirs.has(posix.dirname(rel)) &&
        /^(licen[cs]e|ofl|copying)(\.\w+)?$/i.test(posix.basename(rel)))
    )
  })
}

/**
 * What the build identity hashes of assets/ and fonts/: what it ships, and the font.json of each used family, which is not shipped but writes the @font-face rules.
 * A held font.json is hashed as the project read it, the value the rules were written from, not as the file reads now.
 */
const hashed = (
  files: { path: string; content: string }[],
  hashes: MediaFile[],
  fonts: SiteFonts,
): MediaFile[] => {
  const dirs = new Set([...wantedFonts(files)].map(f => posix.dirname(f)))
  return [
    ...shipped(files, hashes),
    ...hashes
      .filter(
        ({ path }) =>
          path.startsWith('fonts/') &&
          posix.basename(path) === 'font.json' &&
          dirs.has(posix.dirname(path.slice(6))),
      )
      .map(({ path, sha256 }) => {
        const f = fonts[posix.dirname(path.slice(6))]
        return {
          path,
          sha256: f
            ? createHash('sha256').update(JSON.stringify(f)).digest('hex')
            : sha256,
        }
      }),
  ]
}

/** The file and line of the first source file whose text holds `needle`. */
const whereIn = (loaded: Pick<Loaded, 'files'>) => (needle: string) => {
  for (const f of loaded.files) {
    const i = f.text.split('\n').findIndex(l => l.includes(needle))
    if (i >= 0) return { file: f.path, line: i + 1 }
  }
  return {}
}

/** An `up:` font the site lists that the folder does not hold (no font.json that reads, or a file it lists is missing): it would draw the fallback font without a word. `culm build`, `culm dev`, `culm check` and MCP `measure` all refuse it. */
export const unheldFonts = (
  loaded: { doc?: { fonts?: unknown } | undefined; files: Loaded['files'] },
  held: object,
): Located[] =>
  (Array.isArray(loaded.doc?.fonts)
    ? (loaded.doc.fonts as unknown[])
    : []
  ).flatMap((f, i) =>
    typeof f === 'string' &&
    f.startsWith('up:') &&
    !Object.hasOwn(held, f.slice(3))
      ? [
          bad(
            `The font "${f}" is not held: fonts/${f.slice(3)}/font.json is missing or invalid, or it lists a file that is not in that folder. Fetch it with culm add font "<Family>" (or name the family in setFonts as { google: "<Family>" }), or choose another font.`,
            { path: `fonts.${i}`, ...whereIn(loaded)(`"${f}"`) },
          ),
        ]
      : [],
  )

/** The font files the compiled pages ask for (the @font-face rules of the fonts actually used) must be in fonts/. Shared with the dev server. */
export function fontProblems(
  files: { path: string; content: string }[],
  hashes: { path: string }[],
  loaded: Loaded,
  held: object = {},
): Located[] {
  const problems: Located[] = []
  const where = whereIn(loaded)
  problems.push(...unheldFonts(loaded, held))
  const have = new Set(hashes.map(h => h.path))
  const wanted = wantedFonts(files)
  for (const file of [...wanted].sort())
    if (!have.has(`fonts/${file}`)) {
      const id = Object.keys(FONTS).find(k =>
        FONTS[k]!.files.some(f => f.file === file),
      )
      problems.push(
        bad(
          id
            ? `The font file fonts/${file} is missing. Culm ships no font files: put that file in fonts/ with its licence, or fetch it with its licence (culm add font "${FONTS[id]!.family}", or setFonts with { google: "${FONTS[id]!.family}" }) and use "up:${id}".`
            : `The font file fonts/${file} is missing.`,
          id ? where(`"cat:${id}"`) : {},
        ),
      )
    }
  return problems
}

/** What the site's tools ship. `script` names its plug-in by npm name. */
export type ShippedTools = {
  script?: {
    plugin: string
    bytes: number
    /** The bytes of the second script, when a page loads it. */
    more?: number
  }
  largestTable: number
  /** The site's tools are on and no listed plug-in supplies the script. */
  unshipped: boolean
  /** The tools are on, a script is registered and no page shipped a table. */
  noPage?: true
}

function shippedTools(
  doc: SiteDocument,
  { registry, plugins }: Project,
  { toolPages }: CompiledSite,
): ShippedTools {
  const script = registry.toolScript()
  const plugin = plugins.loaded.find(p => p.toolScript)?.name
  return {
    ...(script &&
      plugin && {
        script: {
          plugin,
          bytes: script.bytes,
          ...(toolPages.some(p => p.more) && { more: script.more!.bytes }),
        },
      }),
    largestTable: Math.max(0, ...toolPages.map(p => p.tableBytes)),
    unshipped: doc.agents?.tools === true && !script,
    ...(doc.agents?.tools === true &&
      script &&
      !toolPages.length && { noPage: true }),
  }
}

/** Whether something is at `target` that a build may not replace: a file, or a folder that is neither empty nor a Culm output. */
async function foreign(target: string): Promise<boolean> {
  if (!(await exists(target))) return false
  const st = await lstat(target)
  return (
    !st.isDirectory() ||
    ((await readdir(target)).length > 0 && !(await ownsOutput(target)))
  )
}
const foreignProblem = (target: string) =>
  bad(
    `The output folder "${target}" was not written by Culm (its ${MANIFEST_FILE} is missing or is not a Culm manifest); it was left as it is. Set "out" in culm.json to an empty folder.`,
  )

/** What the package files say now against what was loaded: any that differs from its approval, or is gone, is a problem. */
async function packageDrift(
  dir: string,
  held: ReturnType<typeof packagesOf>,
  checking = false,
): Promise<Located[]> {
  const now = await readPackages(dir)
  const out: Located[] = [...now.problems]
  for (const p of now.states.values())
    if (p.status === 'changed' || p.status === 'invalid')
      out.push(...p.problems)
  for (const [name, was] of held) {
    const p = now.states.get(name)
    if (
      was.status === 'approved' &&
      (p?.status !== 'approved' || p.current !== was.current)
    )
      out.push({
        code: 'POLICY_VIOLATION',
        message: checking
          ? `The package "${name}" changed after culm check loaded it (loaded ${was.current}, now ${p?.current ?? 'gone'}); nothing was measured. Run culm check again once the package is as you want it.`
          : `The package "${name}" changed while the build was starting (loaded ${was.current}, now ${p?.current ?? 'gone'}); nothing was built.`,
        file: LOCK_FILE,
        line: 1,
        column: 1,
      })
  }
  return out
}

/**
 * Everything `buildSite` refuses before it writes, and what it compiled to find out; it writes nothing. The folder at `opts.out`
 * is looked at only when given (`culm check` has no output to replace). The caller has checked that the project loaded.
 */
export async function buildPreflight(
  project: Project,
  opts?: { out?: string; checking?: true; reuse?: PageReuse },
): Promise<{
  problems: Located[]
  site: CompiledSite
  hashes: Awaited<ReturnType<typeof media>>['hashes']
  media: Awaited<ReturnType<typeof media>>['files']
}> {
  const { dir, loaded, registry } = project
  const doc = loaded.doc!
  const target = resolve(dir, opts?.out ?? project.config.out)
  const problems: Located[] = []
  const history = await historyProblem(dir)
  if (history) problems.push(history)

  // the folder build may clear is never the project folder or one that holds it
  if (await outRefused(dir, target)) problems.push(outProblem(target))
  if (opts?.out !== undefined && !problems.length && (await foreign(target)))
    problems.push(foreignProblem(target))

  problems.push(...slugProblems(doc, loaded))
  problems.push(...cacheProblems(doc, loaded, project.config.host))
  problems.push(...redirectFileProblems(doc, loaded, project.config))

  // The package files are read again, now: what is built is what was loaded, and it is what a person approved. A package that
  // differs on disk from the approval fails the build whether or not the site uses it.
  problems.push(
    ...(await packageDrift(dir, packagesOf(registry), opts?.checking === true)),
  )

  const { files, refused, hashes } = await media(dir)
  for (const [rel, why] of refused) problems.push(refusal(rel, why))
  const site = compileSite(doc, siteOptions(project, hashes, loaded.data), {
    ...project.config.features,
    ...(opts?.reuse && { reuse: opts.reuse }),
  })
  problems.push(...site.problems.map(p => loaded.map.locateProblem(p)))
  if (!problems.length) {
    const sent = shipped(site.files, hashes).map(f => f.path)
    const said = [
      ...strayRedirects(doc, site, sent),
      ...(TOLD.includes(project.config.host) ? [] : hidingRedirects(doc, site)),
    ]
    if (said.length) site.notices = [...(site.notices ?? []), ...said]
  }
  problems.push(...fontProblems(site.files, hashes, loaded, project.held.fonts))
  return { problems, site, hashes, media: files }
}

/**
 * The problems of a project that did not load, with what only a compile finds (a size, a file that is missing) in the rest of the site.
 * The compiled pages are thrown away.
 */
export async function everyProblem(project: Project): Promise<Located[]> {
  const { loaded } = project
  const { rest, problems } = loaded
  if (!rest || !problems.length) return problems
  const more = await buildPreflight(
    { ...project, loaded: { ...loaded, doc: rest.doc, problems: [] } },
    { checking: true },
  )
  const key = (p: Located) => `${p.file}|${p.line}|${p.nodeId}|${p.message}`
  const told = new Set(problems.map(key))
  return inFileOrder([
    ...problems,
    ...more.problems.filter(p => !told.has(key(p)) && !rest.follows(p)),
  ])
}

/** A language after the first that no page is in: its direction and its labels are used nowhere. */
const unusedLanguages = (doc: SiteDocument): Problem[] =>
  (doc.languages ?? []).flatMap((l, i) =>
    i === 0 || doc.pages.some(p => p.lang === l.code)
      ? []
      : [
          bad(
            `No page is in "${l.code}", so no page is built with its direction and labels. Give a page "lang": "${l.code}".`,
            { path: `languages.${i}` },
          ),
        ],
  )

/** What the site asks for and its pages leave out or cut: said by a build and a check, and no reason to fail either. */
export const lossNotices = (
  { loaded, links, held }: Project,
  site: { notices?: Problem[] },
): Located[] =>
  [
    ...silentLosses(loaded.doc!, loaded.data, links, held.icons),
    ...unusedLanguages(loaded.doc!),
    ...(site.notices ?? []),
  ].map(p => loaded.map.locateProblem(p))

/**
 * Writes one file of the output, below `dir` whatever sent its path: a path that leads out of the folder, or to the folder itself, is
 * refused before anything is written. Every file of a build goes through here.
 */
export async function writeOutput(
  dir: string,
  path: string,
  write: (to: string) => Promise<void>,
): Promise<void> {
  const to = resolve(dir, path)
  if (!to.startsWith(resolve(dir) + sep))
    throw new Error(`the file "${path}" is outside the output folder.`)
  await mkdir(dirname(to), { recursive: true })
  await write(to)
}

/**
 * Stages a complete bundle before replacing `out` (default: the project's `out`). Only a missing,
 * empty or previously built destination can be replaced.
 */
export async function buildSite(
  project: Project,
  out?: string,
  // the media the caller's snapshot hashed: a build that finds others refuses, as nothing it was asked to build is on disk any more
  opts?: {
    hashes?: { path: string; sha256: string }[]
    /** Compile every page: take none from the last build. */
    fresh?: boolean
  },
): Promise<
  | {
      ok: true
      out: string
      manifest: Manifest
      files: string[]
      policyDelivery: PolicyDelivery
      /** What the build says without failing: a package that is waiting for approval and is not used, and, where the host is not named, more cache rules than Cloudflare Pages reads. */
      notices: Located[]
      tools: ShippedTools
      swap?: CompiledSite['swap']
      search?: CompiledSite['search']
      /** How many of the site's pages were taken from the last build, when any was. */
      reused?: { pages: number; of: number }
      surface?: CompiledSite['surface']
    }
  | { ok: false; problems: Located[] }
> {
  const { dir, loaded, registry } = project
  const history = await historyProblem(dir)
  if (history) return { ok: false, problems: [history] }
  const target = resolve(dir, out ?? project.config.out)
  const doc = loaded.doc
  if (!doc || loaded.problems.length)
    return {
      ok: false,
      problems: loaded.problems.length
        ? await everyProblem(project)
        : [bad('The project could not be loaded.')],
    }

  const reuse = await pagesOnDisk(project)
  const {
    problems,
    site,
    hashes,
    media: media_,
  } = await buildPreflight(project, {
    out: target,
    ...(reuse && {
      reuse: opts?.fresh ? { ...reuse, get: () => undefined } : reuse,
    }),
  })
  const held = packagesOf(registry)
  if (opts?.hashes && !sameMedia(hashes, opts.hashes))
    return { ok: false, problems: [staleRead] }
  if (problems.length) return { ok: false, problems }
  // the copied set; the hashed set adds each used font's font.json
  const sent = shipped(site.files, hashes)

  const manifest: Manifest = {
    ...site.manifest,
    // the islands' modules are files of the project the page loads: they are inputs of the build as fonts and assets are
    // the trackers, head tags and favicon change every page, the policy or _culm/, so they are inputs of the build too
    build: await buildIdentity(
      doc,
      loaded.data,
      registry,
      await buildFiles(project, doc, loaded.data, hashes, site),
      undefined,
      {
        ...trackerOptions(project.config),
        ...(project.config.favicon ? { favicon: project.config.favicon } : {}),
      },
    ),
  }
  const written = [
    ...site.files,
    ...hostFiles(project.config.host, site, doc.url),
  ]
  // Builds of one project take turns under its folder lock.
  // the body catches its own errors and a failed release is not one, so an error that reaches the outer catch came from taking the lock
  let locked = false
  const failed = await withFolderLock<
    { ok: false; problems: Located[] } | undefined
  >(dir, async () => {
    locked = true
    let staging: string | undefined
    let backup: string | undefined
    try {
      // run again under the folder lock: a `culm add` or an interrupted commit can land while the build waits for it
      const damaged = await historyProblem(dir)
      if (damaged) return { ok: false, problems: [damaged] }
      // no commit is under way while this build holds the lock
      if (await exists(journalFile(dir)))
        return { ok: false, problems: [halfWritten] }
      if (await outRefused(dir, target))
        return { ok: false, problems: [outProblem(target)] }
      const late = await packageDrift(dir, held)
      if (late.length) return { ok: false, problems: late }
      const parent = dirname(target)
      await mkdir(parent, { recursive: true })
      const prefix = `.${basename(target)}-build-`
      const older = (await readdir(parent).catch(() => [])).filter(
        n =>
          n.startsWith(prefix) &&
          /^[A-Za-z0-9]{6}$/.test(n.slice(prefix.length)),
      )
      staging = await mkdtemp(join(parent, prefix))
      await writeFile(
        join(staging, STAGING_FILE),
        JSON.stringify({ target, pid: process.pid }),
      )
      const next = join(staging, 'next')
      await mkdir(next)
      for (const f of written)
        await writeOutput(next, f.path, to => writeFile(to, f.content))
      // regular files only: a link in the project is copied as the file it names, never written as a link
      for (const { path: rel, sha256 } of sent) {
        let same = false
        await writeOutput(
          next,
          rel.startsWith('fonts/') ? `_${rel}` : rel,
          async to => {
            await copyFile(media_.get(rel)!, to)
            same = (await fileDigest(to)) === sha256
          },
        )
        if (!same)
          return {
            ok: false,
            problems: [
              bad(
                `The file "${rel}" changed during the build; the output was left as it is.`,
                { file: rel },
              ),
            ],
          }
      }
      await writeOutput(next, MANIFEST_FILE, to =>
        writeFile(to, JSON.stringify(manifest, null, 2) + '\n'),
      )
      // checked again here: what is at the output now is what the swap replaces
      if (await foreign(target))
        return { ok: false, problems: [foreignProblem(target)] }
      if (await exists(target)) {
        const previous = join(staging, 'previous')
        await rename(target, previous)
        backup = previous
      }
      await rename(next, target)
      backup = undefined
      // A missing or unreadable marker proves nothing. Cleanup cannot fail a published build.
      for (const name of older)
        await removeOldStaging(target, join(parent, name)).catch(() => {})
    } catch (e) {
      if (backup && staging) {
        try {
          await rename(backup, target)
          backup = undefined
        } catch {
          // This backup is for a person to recover at the path reported below.
          await rm(join(staging, STAGING_FILE), { force: true }).catch(() => {})
        }
      }
      return {
        ok: false,
        problems: [
          bad(
            `The build could not write "${target}": ${e instanceof Error ? e.message : String(e)}${backup ? ` The previous output is at "${backup}".` : ''}`,
          ),
        ],
      }
    } finally {
      if (staging && !backup)
        await rm(staging, { recursive: true, force: true }).catch(() => {})
    }
    return undefined
  }).catch((e: unknown): { ok: false; problems: Located[] } => {
    const msg = e instanceof Error ? e.message : String(e)
    return {
      ok: false,
      problems: [
        bad(
          locked
            ? `The build could not write "${target}": ${msg}`
            : `The build could not take the project's lock "${join(dir, '.culm', 'lock')}" (a build writes it, so it needs write access to the project folder): ${msg}`,
        ),
      ],
    }
  })
  if (failed) return failed
  await reuse?.keep()

  return {
    ok: true,
    out: target,
    manifest,
    policyDelivery: policyDelivery(project.config.host),
    notices: [
      ...loaded.notices.filter(
        n =>
          n.file === LOCK_FILE ||
          n.path === 'inMenu' ||
          n.path === 'link' ||
          n.file?.startsWith('islands/'),
      ),
      ...lossNotices(project, site),
      // a named host is not Cloudflare: that one refused above
      ...((!project.config.host || project.config.host === 'other') &&
      (site.cache?.length ?? 0) >= CLOUDFLARE_RULES
        ? [
            bad(
              `cache is set for ${site.cache!.length} pages, each a rule of _headers. If you serve this site from Cloudflare Pages, it reads at most ${CLOUDFLARE_RULES - 1} beside the policy: set cache on fewer pages.`,
            ),
          ]
        : []),
    ],
    tools: shippedTools(doc, project, site),
    ...(site.swap && { swap: site.swap }),
    ...(site.search && { search: site.search }),
    ...(site.reused && {
      reused: { pages: site.reused, of: site.manifest.pages.length },
    }),
    ...(site.surface && { surface: site.surface }),
    files: [
      ...written.map(f => f.path),
      ...sent.map(h => (h.path.startsWith('fonts/') ? `_${h.path}` : h.path)),
      MANIFEST_FILE,
    ],
  }
}
