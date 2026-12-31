import { randomUUID } from 'node:crypto'
import {
  lstat,
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises'
import { basename, join } from 'node:path'
import {
  checkSiteFont,
  coversScript,
  defaultSiteStyles,
  expand,
  fontSlug,
  ICON_LICENCES,
  ICON_NAME_RE,
  scriptsIn,
  siteIcon,
  textOf,
  walk,
  type Data,
  type Node,
  type Problem,
  type Registry,
  type SiteDocument,
  type SiteFont,
  chromeRoots,
} from '@culmjs/core'
import { isObj, withPluginStyles } from '../shared.ts'
import { resolveImagesFor } from '../image/generate.ts'
import type { ImageConfig, ImageProvider } from '../image/providers.ts'
import { walkFiles } from './files.ts'
import { readHeld } from './held.ts'
import { parseFile } from './jsonc.ts'
import { APACHE_2_TEXT, ISC_TEXT, MIT_TEXT } from './licenceTexts.ts'

export type FetchHosts = {
  css: string
  files: string
  licence: string
  icons: string
}
export const HOSTS: FetchHosts = {
  css: 'https://fonts.googleapis.com',
  files: 'https://fonts.gstatic.com',
  licence: 'https://raw.githubusercontent.com/google/fonts/main',
  icons: 'https://api.iconify.design',
}
export type Get = (
  url: string,
  max: number,
) => Promise<{ status: number; url: string; bytes: Uint8Array }>
export type FetchOptions = {
  hosts?: FetchHosts
  get?: Get
  images?: ImageConfig
  imageProvider?: ImageProvider
  offline?: boolean
  /** The site's registry: without it, a change of a component use that names a plug-in's colour, shadow or kind is not read, nor are its words. */
  registry?: Registry
}

const MAX_FAMILIES = 4
const MAX_ICONS = 60
const MAX_FONT = 2 * 1024 * 1024
const MAX_TEXT = 256 * 1024
// Google sends woff2 only to a current desktop browser.
const AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

/** The default `Get`: global fetch, `timeout` ms per request, stops reading at `max` bytes (more is an error). */
export function makeGet(timeout = 15000): Get {
  return async (url, max) => {
    const res = await fetch(url, {
      headers: { 'user-agent': AGENT },
      // a redirect would send the request to a host nobody checked
      redirect: 'error',
      signal: AbortSignal.timeout(timeout),
    })
    const chunks: Uint8Array[] = []
    let n = 0
    const reader = res.body?.getReader()
    for (;;) {
      const r = await reader?.read()
      if (!r || r.done) break
      n += r.value.length
      if (n > max) {
        await reader!.cancel()
        throw new Error(`the reply is larger than ${max} bytes`)
      }
      chunks.push(r.value)
    }
    const bytes = new Uint8Array(n)
    let at = 0
    for (const c of chunks) {
      bytes.set(c, at)
      at += c.length
    }
    return { status: res.status, url: res.url, bytes }
  }
}

const inv = (message: string, op: number, path?: string): Problem => ({
  code: 'INVALID_OPERATION',
  message,
  op,
  ...(path ? { path } : {}),
})
class Refused extends Error {}
const refuse = (m: string): never => {
  throw new Refused(m)
}

/** True when `url` is on the same origin as `base` and below its path (so a redirect or a `..` cannot leave the host). */
function under(url: string, base: string): boolean {
  try {
    const u = new URL(url)
    const b = new URL(base.endsWith('/') ? base : `${base}/`)
    return (
      u.origin === b.origin &&
      !u.username &&
      !u.password &&
      u.pathname.startsWith(b.pathname)
    )
  } catch {
    return false
  }
}

type Face = {
  style: 'normal' | 'italic'
  lo: number
  hi: number
  url: string
  subset: string
  /** The block's `unicode-range`; none on latin. */
  range?: string
}
type Pair = [ital: 0 | 1, weight: number]

/** The `@font-face` blocks of a css2 reply for the subsets in `need`. Anything it cannot read as such is a refusal. */
export function subsetFaces(
  css: string,
  files: string,
  need: ReadonlySet<string>,
): Face[] {
  const out: Face[] = []
  let blocks = 0
  for (const m of css.matchAll(
    /\/\*\s*([a-z0-9-]+)\s*\*\/\s*@font-face\s*\{([^}]*)\}/g,
  )) {
    blocks++
    const subset = m[1]!
    if (!need.has(subset)) continue
    const body = m[2]!
    const style = /font-style:\s*(normal|italic)\s*;/.exec(body)?.[1]
    const w = /font-weight:\s*(\d{1,4})(?:\s+(\d{1,4}))?\s*;/.exec(body)
    const url =
      /src:[^;]*?url\(\s*([^)\s'"]+)\s*\)\s*format\(\s*['"]woff2['"]\s*\)/.exec(
        body,
      )?.[1]
    if (!style || !w || !url)
      return refuse('its stylesheet has a block Culm cannot read')
    if (!under(url, files))
      return refuse('its stylesheet points at a file on another host')
    const range = /unicode-range:\s*([^;]+);/.exec(body)?.[1]?.trim()
    out.push({
      style: style as Face['style'],
      lo: +w[1]!,
      hi: +(w[2] ?? w[1]!),
      url,
      subset,
      ...(subset !== 'latin' && range ? { range } : {}),
    })
  }
  if (!blocks) return refuse('its stylesheet has no font blocks')
  if (!out.some(f => f.subset === 'latin'))
    return refuse('it has no latin subset')
  return out
}

const covers = (f: SiteFont, [i, w]: Pair) =>
  f.files.some(
    x =>
      (x.style === 'italic') === (i === 1) &&
      (Array.isArray(x.weight)
        ? x.weight[0] <= w && w <= x.weight[1]
        : x.weight === w),
  )
const heldPairs = (f: SiteFont): Pair[] =>
  f.files.flatMap(x =>
    (Array.isArray(x.weight) ? x.weight : [x.weight]).map(
      w => [x.style === 'italic' ? 1 : 0, w] as Pair,
    ),
  )

type Fetched = {
  slug: string
  font: SiteFont
  licence: Uint8Array
  woff2: Map<string, Uint8Array>
}

async function fetchFamily(
  family: string,
  asked: Pair[],
  held: SiteFont | undefined,
  need: ReadonlySet<string>,
  hosts: FetchHosts,
  get: Get,
): Promise<Fetched | undefined> {
  // each face asked has every script in a file of its own weight and style
  const face = (f: SiteFont, p: Pair) => ({
    ...f,
    files: f.files.filter(x => covers({ ...f, files: [x] }, p)),
  })
  if (
    held &&
    asked.every(
      p =>
        covers(held, p) &&
        [...need].every(s => s === 'latin' || coversScript(face(held, p), s)),
    )
  )
    return undefined
  const pairs = new Map<string, Pair>()
  for (const p of [...asked, ...(held ? heldPairs(held) : [])])
    pairs.set(p.join(','), p)
  let sorted = [...pairs.values()].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const sourceOf = (ps: Pair[]) =>
    `${hosts.css}/css2?family=${family.replaceAll(' ', '+')}:ital,wght@${ps.map(p => p.join(',')).join(';')}&display=swap`
  const one = async (url: string, max: number) => {
    const r = await get(url, max)
    if (r.status !== 200) refuse(`${url} answered ${r.status}`)
    return r
  }
  let css = await get(sourceOf(sorted), MAX_TEXT)
  // Google answers 400 for the whole request when one weight does not exist: ask for each alone and keep the ones it has
  if (css.status === 400 && sorted.length > 1) {
    const have: Pair[] = []
    for (const p of sorted)
      if ((await get(sourceOf([p]), MAX_TEXT)).status === 200) have.push(p)
    // an italic the family lacks stays a refusal; only weights are skipped
    if (
      have.length &&
      [0, 1].every(
        i => !sorted.some(p => p[0] === i) || have.some(p => p[0] === i),
      )
    ) {
      sorted = have
      css = await get(sourceOf(sorted), MAX_TEXT)
    }
  }
  if (css.status !== 200)
    return refuse(
      `Google Fonts answered ${css.status} for that family and those styles`,
    )
  if (!under(css.url, hosts.css))
    refuse('its stylesheet came from another host')
  const faces = subsetFaces(
    new TextDecoder().decode(css.bytes),
    hosts.files,
    need,
  )
  // a weight the family lacks is skipped (the browser then uses the nearest face); the family is refused only when none matches
  const has = (p: Pair) =>
    faces.some(
      f =>
        (f.style === 'italic') === (p[0] === 1) && f.lo <= p[1] && p[1] <= f.hi,
    )
  if (!sorted.some(has))
    refuse(`it has no latin file for any of the weights asked`)
  const group = new Map<string, Face>()
  for (const f of faces) {
    const k = `${f.style}|${f.subset}|${f.url}`
    const g = group.get(k)
    group.set(
      k,
      g ? { ...g, lo: Math.min(g.lo, f.lo), hi: Math.max(g.hi, f.hi) } : f,
    )
  }
  const woff2 = new Map<string, Uint8Array>()
  const files: SiteFont['files'] = []
  const bytesOf = new Map<string, Uint8Array>()
  for (const f of group.values()) {
    const file = `${f.lo}${f.hi === f.lo ? '' : `-${f.hi}`}${f.style === 'italic' ? '-italic' : ''}${f.subset === 'latin' ? '' : `-${f.subset}`}.woff2`
    if (woff2.has(file)) return refuse('two files would have the same name')
    let bytes = bytesOf.get(f.url)
    if (!bytes) {
      const r = await one(f.url, MAX_FONT)
      if (!under(r.url, hosts.files))
        return refuse('a file was served from another host')
      if (new TextDecoder('latin1').decode(r.bytes.subarray(0, 4)) !== 'wOF2')
        return refuse('a file is not woff2')
      bytes = r.bytes
      bytesOf.set(f.url, bytes)
    }
    woff2.set(file, bytes)
    files.push({
      weight: f.lo === f.hi ? f.lo : [f.lo, f.hi],
      style: f.style,
      file,
      ...(f.range ? { range: f.range } : {}),
    })
  }
  // licence and kind sit in the folder of the family in the Google Fonts repository
  const dir = family.toLowerCase().replace(/[^a-z0-9]/g, '')
  let licence: SiteFont['licence'] | undefined
  let text: Uint8Array | undefined
  let where = ''
  for (const [folder, file, id] of [
    ['ofl', 'OFL.txt', 'OFL-1.1'],
    ['apache', 'LICENSE.txt', 'Apache-2.0'],
    ['ufl', 'UFL.txt', 'UFL-1.0'],
  ] as const) {
    const r = await get(`${hosts.licence}/${folder}/${dir}/${file}`, MAX_TEXT)
    if (r.status === 404) continue
    if (r.status !== 200 || !under(r.url, hosts.licence))
      return refuse(`its licence answered ${r.status}`)
    ;[licence, text, where] = [id, r.bytes, folder]
    break
  }
  if (!licence || !text)
    return refuse(
      /^source sans pro$/i.test(family)
        ? 'its licence was not found: the family was renamed, try "Source Sans 3"'
        : 'its licence was not found',
    )
  const meta = await get(
    `${hosts.licence}/${where}/${dir}/METADATA.pb`,
    MAX_TEXT,
  )
  if (meta.status === 200 && !under(meta.url, hosts.licence))
    return refuse('its metadata came from another host')
  const category =
    meta.status === 200
      ? /^category:\s*"([A-Z_ ]+)"/m.exec(
          new TextDecoder().decode(meta.bytes),
        )?.[1]
      : undefined
  const kind =
    category === 'SERIF'
      ? 'serif'
      : category === 'MONOSPACE'
        ? 'mono'
        : category === 'DISPLAY' || category === 'HANDWRITING'
          ? 'display'
          : 'sans'
  const font = checkSiteFont({
    family,
    kind,
    licence,
    source: sourceOf(sorted),
    files,
  })
  if (!font) return refuse('what it sent cannot be stored as a font')
  return { slug: fontSlug(family), font, licence: text, woff2 }
}

const plain = async (p: string) => {
  try {
    const s = await lstat(p)
    return s.isDirectory() && !s.isSymbolicLink()
  } catch {
    return undefined
  }
}

/** How many 20 ms waits before a family's lock is looked at as maybe left behind; a test makes it small. */
export const fontLock = { tries: 500 }

/**
 * Runs `fn` holding the lock file `at`, created with its holder's pid in one step. Only its holder deletes it: a write that has
 * waited `fontLock.tries` times is refused, naming the lock and saying whether its process still runs.
 */
async function locked(at: string, fn: () => Promise<void>) {
  const token = randomUUID()
  const payload = `${process.pid}:${token}`
  for (let tries = 0; ; tries++)
    try {
      await writeFile(at, payload, { flag: 'wx' })
      break
    } catch (e) {
      if ((e as { code?: string }).code !== 'EEXIST') throw e
      if (tries >= fontLock.tries) {
        const name = `fonts/${basename(at)}`
        const raw = await readFile(at, 'utf8').catch(() => '')
        const head = raw.split(':')[0]?.trim() ?? ''
        const pid = /^\d+$/.test(head) ? Number(head) : NaN
        if (!Number.isInteger(pid) || pid <= 0)
          refuse(
            `${name} is held, and its process cannot be read: if no write is running, delete the file to go on`,
          )
        let running = true
        try {
          process.kill(pid, 0)
        } catch (k) {
          running = (k as { code?: string }).code !== 'ESRCH'
        }
        refuse(
          running
            ? `${name} is held by process ${pid}, which is still running`
            : `${name} is held by process ${pid}, which is not running: delete the file to go on`,
        )
      }
      await new Promise(r => setTimeout(r, 20))
    }
  try {
    await fn()
  } finally {
    const cur = await readFile(at, 'utf8').catch(() => '')
    if (cur === payload) await rm(at, { force: true })
  }
}

/**
 * Writes the fetched families: a new family is built whole in a temporary folder and renamed in; a held one gains the files it
 * lacks, and font.json gains their entries. No file in fonts/ is replaced or removed; font.json loses only the entries of static
 * faces a new variable face covers, so a write refused after this, or one that read the family before another stored to it,
 * takes no file away.
 */
async function store(
  dir: string,
  got: Fetched[],
  onFamily?: (g: Fetched) => void,
): Promise<void> {
  const root = join(dir, 'fonts')
  if ((await plain(root)) === false) refuse('fonts/ is not a plain folder')
  await mkdir(root, { recursive: true })
  if ((await plain(root)) !== true) refuse('fonts/ is not a plain folder')
  /** Writes `bytes` to `to` by rename, so a reader never sees half a file. */
  const put = async (to: string, bytes: string | Uint8Array) => {
    const tmp = join(root, `.fetch-${randomUUID()}`)
    try {
      await writeFile(tmp, bytes)
      await rename(tmp, to)
    } finally {
      await rm(tmp, { force: true })
    }
  }
  const json = (f: SiteFont) => `${JSON.stringify(f, null, 2)}\n`
  for (const g of got) {
    onFamily?.(g)
    const to = join(root, g.slug)
    const held = await plain(to)
    if (held === false) refuse(`fonts/${g.slug} is not a plain folder`)
    if (!held) {
      const tmp = join(root, `.fetch-${randomUUID()}`)
      try {
        await mkdir(tmp)
        await writeFile(join(tmp, 'LICENSE'), g.licence)
        for (const [name, bytes] of g.woff2)
          await writeFile(join(tmp, name), bytes)
        await writeFile(join(tmp, 'font.json'), json(g.font))
        await rename(tmp, to)
        continue
      } catch (e) {
        // another write stored this family first: merge into its folder under the lock, below, only if `to` is a plain folder
        const code = (e as { code?: string }).code
        if (code !== 'ENOTEMPTY' && code !== 'EEXIST' && code !== 'EPERM')
          throw e
        const ok = await plain(to)
        if (ok === false) refuse(`fonts/${g.slug} is not a plain folder`)
        if (ok !== true) throw e
      } finally {
        await rm(tmp, { recursive: true, force: true })
      }
    }
    // under the family's lock, so two writes to one family keep each other's files and entries
    await locked(join(root, `.lock-${g.slug}`), async () => {
      if ((await plain(to)) !== true)
        refuse(`fonts/${g.slug} is not a plain folder`)
      const has = new Set(await readdir(to))
      const now = checkSiteFont(
        await readFile(join(to, 'font.json'), 'utf8')
          .then(t => JSON.parse(t) as unknown)
          .catch(() => undefined),
      )
      // a file a person made or linked is theirs to change
      if (
        has.has('font.json') &&
        (!now || !(await lstat(join(to, 'font.json'))).isFile())
      )
        refuse(
          `fonts/${g.slug}/font.json is there and is ${now ? 'a link' : 'not a font this can read'}: correct it or delete it, then do this again`,
        )
      if (!has.has('LICENSE')) await put(join(to, 'LICENSE'), g.licence)
      for (const [name, bytes] of g.woff2)
        if (!has.has(name)) await put(join(to, name), bytes)
      const held = now?.files ?? []
      // one spelling of "no range" for both comparisons below
      const range = (f: SiteFont['files'][number]) => f.range || ''
      const key = (f: SiteFont['files'][number]) =>
        `${f.style}|${[f.weight].flat().join('-')}|${range(f)}`
      const seen = new Set([...held.map(f => f.file), ...held.map(key)])
      // a variable face covers the static faces of its style and range inside its weights
      const covers = (v: SiteFont['files'][number], f: typeof v) =>
        Array.isArray(v.weight) &&
        !Array.isArray(f.weight) &&
        v.style === f.style &&
        range(v) === range(f) &&
        v.weight[0] <= f.weight &&
        f.weight <= v.weight[1]
      const adds = g.font.files.filter(
        f => !seen.has(f.file) && !seen.has(key(f)),
      )
      // a covered static face leaves font.json; its file stays
      const files = [
        ...held.filter(h => !adds.some(a => covers(a, h))),
        ...adds.filter(a => !held.some(h => covers(h, a))),
      ]
      await put(join(to, 'font.json'), json({ ...(now ?? g.font), files }))
    })
  }
}

// ---- icons ----

type NodeLike = {
  id?: unknown
  kind?: unknown
  props?: unknown
  children?: unknown
  component?: unknown
  set?: unknown
  overrides?: unknown
}
/** The icon names a node names, by the prop its kind reads: an icon's `name`, a button's `icon`. */
const iconProp = (kind: unknown) =>
  kind === 'icon' ? 'name' : kind === 'button' ? 'icon' : undefined

/** Every `set:name` the batch gives to an icon or a button: in an `add` (at any depth), in a `setProps` of one (held or added earlier), or in a use of a piece it writes. */
function iconNames(
  doc: SiteDocument,
  ops: unknown[],
  /** A use with the parts of its piece filled in. */
  fill: (use: Node) => Node,
): Map<string, number> {
  const out = new Map<string, number>()
  const kinds = new Map<string, Set<string>>()
  const uses = new Map<string, NodeLike>()
  const note = (n: NodeLike, id = n.id) => {
    if (typeof id !== 'string' || typeof n.kind !== 'string') return
    kinds.set(id, (kinds.get(id) ?? new Set()).add(n.kind))
    if (n.kind === 'instance') uses.set(id, n)
  }
  const walk = (n: unknown, fn: (n: NodeLike) => void, depth = 0) => {
    if (!isObj(n) || depth > 64) return
    fn(n)
    if (Array.isArray(n.children))
      for (const c of n.children) walk(c, fn, depth + 1)
  }
  const roots = [
    ...doc.pages.map(p => p.root),
    doc.header,
    doc.footer,
    ...(doc.components ?? []).map(c => c.root),
  ]
  for (const r of roots) walk(r, n => note(n))
  const take = (kind: unknown, props: unknown, op: number) => {
    const key = iconProp(kind)
    if (!key || !isObj(props)) return
    const v = props[key]
    if (
      typeof v === 'string' &&
      v.length <= 80 &&
      ICON_NAME_RE.test(v) &&
      !out.has(v)
    )
      out.set(v, op)
  }
  /** The icons of a use as the page draws it, so a value is an icon only where its setting ends at one. */
  const takeUse = (n: NodeLike, op: number, given = n) => {
    const both = (k: 'set' | 'overrides') => ({
      ...(isObj(n[k]) ? n[k] : {}),
      ...(isObj(given[k]) ? given[k] : {}),
    })
    try {
      const tree = fill({
        id: 'use',
        kind: 'instance',
        name: '',
        slot: {},
        component: n.component as string,
        set: both('set') as Node['set'],
        overrides: both('overrides') as Node['overrides'],
      })
      walk(tree, x => take(x.kind, x.props, op))
    } catch {
      // a use that cannot be filled in is for `plan` to refuse, with its place
    }
  }
  ops.forEach((op, i) => {
    if (!isObj(op)) return
    if (op.op === 'add' || op.op === 'replace')
      walk(op.node, n => {
        note(n, n.id ?? op.id)
        take(n.kind, n.props, i)
        if (n.kind === 'instance') takeUse(n, i)
      })
    else if (op.op === 'setInstance' && uses.has(op.id as string))
      takeUse(uses.get(op.id as string)!, i, op)
    else if (op.op === 'setProps' && typeof op.id === 'string')
      for (const k of kinds.get(op.id) ?? []) take(k, op.props, i)
    else if (op.op === 'setSite' && Array.isArray(op.languages))
      for (const l of op.languages)
        for (const [id, o] of Object.entries(
          isObj(l) && isObj(l.overrides) ? l.overrides : {},
        )) {
          for (const k of kinds.get(id) ??
            kinds.get(id.split('.').at(-1)!) ??
            [])
            take(k, isObj(o) && o.props, i)
          if (isObj(o) && isObj(o.set) && uses.has(id))
            takeUse(uses.get(id)!, i, o)
        }
  })
  return out
}

type Icon = { set: string; name: string; svg: string }

const clean = (v: unknown, max = 200) =>
  typeof v === 'string'
    ? v
        .replace(/[^\x20-\x7e]/g, ' ')
        .trim()
        .slice(0, max)
    : ''
const url = (v: unknown) =>
  /^https:\/\/[A-Za-z0-9._~:/?#@!$&'()*+,;=%-]+$/.test(clean(v, 300))
    ? clean(v, 300)
    : ''

class Policy extends Error {}
/** A refusal about one icon, by its `set:name`. */
class IconError extends Refused {
  readonly full: string
  constructor(full: string, m: string) {
    super(m)
    this.full = full
  }
}

type IconSet = { set: string; licence: string; icons: Icon[] }

/** One set: the licence check (refused unless allowed), the text of its LICENSE and the wanted icons as svg text. Nothing is written here. */
async function fetchSet(
  set: string,
  names: string[],
  hosts: FetchHosts,
  get: Get,
): Promise<IconSet> {
  const info = await get(
    `${hosts.icons}/collection?prefix=${set}&info=true`,
    MAX_TEXT,
  )
  if (info.status !== 200)
    refuse(`Iconify answered ${info.status} for the set ${set}`)
  if (!under(info.url, hosts.icons))
    refuse('Iconify answered from another host')
  const meta = parse(info.bytes)
  const lic =
    isObj(meta) && isObj(meta.info) && isObj(meta.info.license)
      ? meta.info.license
      : undefined
  const spdx = lic && typeof lic.spdx === 'string' ? lic.spdx : ''
  if (!ICON_LICENCES.includes(spdx))
    throw new Policy(
      `The icon set ${set} is licensed ${clean(spdx, 40) || 'unknown'}; Culm fetches only ${ICON_LICENCES.join(', ')}.`,
    )
  const about = isObj(meta) && isObj(meta.info) ? meta.info : {}
  const author = isObj(about.author) ? about.author : {}
  const name = clean(about.name, 80) || set
  const holder = clean(author.name, 80)
  // MIT, ISC and Apache-2.0 ask that their text goes with every copy; for CC-BY the lines above it are the attribution
  const notice = `Copyright (c) ${holder || `the authors of ${name}`}`
  const text =
    spdx === 'MIT'
      ? ['', 'MIT License', '', notice, '', MIT_TEXT]
      : spdx === 'ISC'
        ? ['', 'ISC License', '', notice, '', ISC_TEXT]
        : spdx === 'Apache-2.0'
          ? ['', APACHE_2_TEXT]
          : ['']
  const licence = [
    `Set: ${name}`,
    `Author: ${holder || 'unknown'}`,
    `Licence: ${spdx}`,
    `Title: ${clean(lic!.title, 80) || spdx}`,
    `URL: ${url(lic!.url) || 'none given'}`,
    `Source: ${hosts.icons}/${set}.json`,
    ...text,
  ].join('\n')
  const r = await get(
    `${hosts.icons}/${set}.json?icons=${names.join(',')}`,
    MAX_TEXT,
  )
  if (r.status !== 200) refuse(`Iconify answered ${r.status} for ${set}`)
  if (!under(r.url, hosts.icons)) refuse('Iconify answered from another host')
  const data = parse(r.bytes)
  if (!isObj(data) || !isObj(data.icons)) return refuse('Iconify sent no icons')
  const aliases = isObj(data.aliases) ? data.aliases : {}
  const num = (v: unknown, d: number) =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 4096 ? v : d
  const icons = names.map(name => {
    const full = `${set}:${name}`
    const bad = (m: string): never => {
      throw new IconError(full, m)
    }
    const icon = Object.hasOwn(data.icons as object, name)
      ? (data.icons as Record<string, unknown>)[name]
      : undefined
    if (!icon && Object.hasOwn(aliases, name)) {
      const a = (aliases as Record<string, unknown>)[name]
      const to = isObj(a) ? `${set}:${String(a.parent)}` : ''
      return bad(
        `${full} is an alias; name the icon it points at${ICON_NAME_RE.test(to) ? `, ${to}` : ''}`,
      )
    }
    if (!isObj(icon) || typeof icon.body !== 'string')
      return bad(`${full} is not in the set`)
    if (icon.rotate || icon.hFlip || icon.vFlip)
      return bad(`${full} uses something Culm does not draw`)
    const w = num(icon.width, num(data.width, 16))
    const h = num(icon.height, num(data.height, w))
    const left = num(icon.left, num(data.left, 0))
    const top = num(icon.top, num(data.top, 0))
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${left} ${top} ${w} ${h}">${icon.body}</svg>`
    if (!siteIcon(svg)) return bad(`${full} uses something Culm does not draw`)
    return { set, name, svg }
  })
  return { set, licence, icons }
}

const parse = (b: Uint8Array): unknown => {
  try {
    return JSON.parse(new TextDecoder().decode(b))
  } catch {
    return undefined
  }
}

/** `assets/icons/<set>`, each step a plain folder (a link or a file in the way is refused). */
async function iconDir(dir: string, set: string): Promise<string> {
  let at = dir
  for (const part of ['assets', 'icons', set]) {
    at = join(at, part)
    if ((await plain(at)) === false)
      refuse(`${at.slice(dir.length + 1)} is not a plain folder`)
    await mkdir(at, { recursive: true })
    if ((await plain(at)) !== true)
      refuse(`${at.slice(dir.length + 1)} is not a plain folder`)
  }
  return at
}

/** Writes through a temporary name and a rename, so a reader never sees half a file. */
async function writeAtomic(path: string, data: string): Promise<void> {
  const tmp = `${path}.fetch-${randomUUID()}`
  try {
    await writeFile(tmp, data, { flag: 'wx' })
    await rename(tmp, path)
  } finally {
    await rm(tmp, { force: true })
  }
}

/** Whether the drawing is there already, as two writes at once may store one icon. Any other file, or a link, is a person's: refused. */
async function iconThere(dir: string, i: Icon): Promise<boolean> {
  const rel = `assets/icons/${i.set}/${i.name}.svg`
  const there = await lstat(join(dir, rel)).catch(() => undefined)
  if (
    there &&
    (!there.isFile() ||
      (await readFile(join(dir, rel), 'utf8').catch(() => '')) !== i.svg)
  )
    refuse(
      `${rel} is there and is not the set's own drawing, so it was kept: use it if Culm can draw it, or move or delete it and do this again`,
    )
  return !!there
}

/** Refuses what a person's files stand in the way of, before anything is written: a LICENSE beside their drawing would make it the set's. */
async function checkIcons(
  dir: string,
  sets: IconSet[],
  onIcon: (i: Icon) => void,
): Promise<void> {
  for (const s of sets) {
    onIcon(s.icons[0]!)
    const rel = `assets/icons/${s.set}/LICENSE`
    const { files, refused } = await walkFiles(dir, [rel], undefined, true)
    if (!files.has(rel) && (await lstat(join(dir, rel)).catch(() => undefined)))
      refuse(
        `${rel} is there and is not used: ${refused.get(rel) ?? 'it is not a file'}. Correct it or delete it, then do this again`,
      )
    for (const i of s.icons) {
      onIcon(i)
      await iconThere(dir, i)
    }
  }
}

/** Each set's LICENSE, then its icons: an icon is never there without its licence. */
async function storeIcons(
  dir: string,
  sets: IconSet[],
  onIcon: (i: Icon) => void,
): Promise<void> {
  for (const s of sets) {
    onIcon(s.icons[0]!)
    const d = await iconDir(dir, s.set)
    if (!(await readdir(d)).includes('LICENSE'))
      await writeAtomic(join(d, 'LICENSE'), s.licence)
    for (const i of s.icons) {
      onIcon(i)
      if (!(await iconThere(dir, i)))
        await writeAtomic(
          join(await iconDir(dir, i.set), `${i.name}.svg`),
          i.svg,
        )
    }
  }
}

type Want = {
  op: number
  index: number
  family: string
  weights: number[]
  italic: boolean
  /** The italic is Culm's own request (`autoItalic`), not the author's. */
  auto: boolean
}

/** The rows of `data/*.json`, by source name; a file that is not JSON or holds no rows is left out (the loader reports it). */
async function readRows(dir: string): Promise<Data['rows']> {
  const rows: Data['rows'] = {}
  const { files } = await walkFiles(
    dir,
    ['data'],
    rel => /^data\/[^/]+\.json$/.test(rel),
    true,
  ).catch(() => ({ files: new Map<string, string>() }))
  for (const [rel, real] of files) {
    const v = parseFile(await readFile(real, 'utf8').catch(() => ''), 1).value
    if (isObj(v) && Array.isArray(v.rows))
      rows[rel.slice(5, -5)] = v.rows as Data['rows'][string]
  }
  return rows
}

/**
 * Before core sees a batch of operations on a folder site: fetches what it names (a Google family in `setFonts`), stores it in the
 * folder, and returns the operations with each such entry written as `up:<name>`.
 * With `defer`, only normalize and inspect held files; the returned `publish()`
 * performs the ordinary fetch and returns its problems after the caller checks the normalized batch.
 */
export async function fetchFor(
  dir: string,
  doc: SiteDocument,
  ops: unknown[],
  o: FetchOptions = {},
  defer = false,
): Promise<
  | {
      ok: true
      ops: unknown[]
      publish?: (planOnly?: boolean) => Promise<Problem[]>
    }
  | { ok: false; problems: Problem[] }
> {
  const hosts = o.hosts ?? HOSTS
  const get = o.get ?? makeGet()
  const heldAll = await readHeld(dir)
  const held = heldAll.fonts
  const wants: Want[] = []
  const problems: Problem[] = []
  const names = new Set(Object.keys(held))
  // pass 1: what the batch asks for, checked
  ops.forEach((op, i) => {
    if (!isObj(op) || op.op !== 'setFonts' || !Array.isArray(op.fonts)) return
    op.fonts.forEach((f: unknown, j: number) => {
      const path = `fonts.${j}`
      if (typeof f === 'string' && f.startsWith('up:')) {
        if (
          !names.has(f.slice(3)) &&
          !wants.some(w => `up:${fontSlug(w.family)}` === f)
        )
          problems.push(
            inv(
              `${f.slice(0, 80)} is not held by this site; name the family as {google:"Name"} to fetch it.`,
              i,
              path,
            ),
          )
        return
      }
      if (!isObj(f) || !('google' in f)) return
      const { google, weights = [400, 700], italic = false } = f
      if (
        typeof google !== 'string' ||
        !/^[A-Za-z0-9 ]{1,64}$/.test(google) ||
        !fontSlug(google)
      )
        return void problems.push(
          inv(
            'google must be a family name: letters, digits and spaces, at most 64.',
            i,
            `${path}.google`,
          ),
        )
      if (
        !Array.isArray(weights) ||
        weights.length < 1 ||
        weights.length > 9 ||
        !weights.every(
          w => Number.isInteger(w) && w >= 100 && w <= 900 && w % 100 === 0,
        )
      )
        return void problems.push(
          inv(
            'weights must be 1 to 9 numbers from 100 to 900 in steps of 100.',
            i,
            `${path}.weights`,
          ),
        )
      if (typeof italic !== 'boolean')
        return void problems.push(
          inv('italic must be true or false.', i, `${path}.italic`),
        )
      wants.push({
        op: i,
        index: j,
        family: google,
        weights: weights as number[],
        italic,
        auto: italic && f.autoItalic === true,
      })
    })
  })
  if (problems.length) return { ok: false, problems }
  const families = new Map<string, Want[]>()
  for (const w of wants)
    families.set(fontSlug(w.family), [
      ...(families.get(fontSlug(w.family)) ?? []),
      w,
    ])
  if (families.size > MAX_FAMILIES)
    return {
      ok: false,
      problems: [
        {
          code: 'RESOURCE_LIMIT_EXCEEDED',
          message: `A batch fetches at most ${MAX_FAMILIES} font families; this one names ${families.size}.`,
          op: wants[0]!.op,
        },
      ],
    }
  const base = doc.styles ?? defaultSiteStyles(doc.look)
  const styles = o.registry ? withPluginStyles(base, o.registry.styles()) : base
  const need = new Set(['latin'])
  if (families.size) {
    // latin always; the other subsets only where the text of the site or of this batch touches them (text written later is for `culm check`)
    const said: string[] = []
    const data = { rows: await readRows(dir) }
    for (const r of [
      ...doc.pages.map(p => p.root),
      ...chromeRoots(doc),
      ...(doc.components ?? []).map(c => c.root),
    ]) {
      // the page as the compiler draws it: a bound value, a repeat's rows and an instance's parts included, and, as a published page does, a live list's template
      for (const lower of [false, true]) {
        const { tree } = expand(r, {
          data,
          components: doc.components ?? [],
          fonts: doc.fonts,
          styles,
          kinds: o.registry?.kinds(),
          values: doc.values,
          lower,
        })
        walk(tree, n => said.push(textOf(n)))
      }
      // and the tree as stored: expansion drops a block behind an empty `showIf`, which this batch may clear
      walk(r, n => said.push(textOf(n)))
    }
    // a menu draws each page's label, or its title, and its group
    for (const p of doc.pages) {
      said.push(p.title ?? '', p.navLabel ?? '', p.group ?? '')
      // a page made from each row draws the words of every row
      if (p.each !== undefined)
        said.push(JSON.stringify(data.rows[p.each] ?? []))
    }
    // the batch's own words too (a first batch sets the fonts and adds the pages together); any string in it, so a recipe's copy counts
    said.push(JSON.stringify(ops))
    // a replay (offline) asks only what its commit asked: text written since does not make it fetch
    if (!o.offline) for (const s of scriptsIn(said.join(' '))) need.add(s)
  }
  // a part shown only for some data, or once for each row, is drawn as well
  const pieces = (doc.components ?? []).map(c => {
    const root = structuredClone(c.root)
    walk(root, n => {
      delete n.repeat
      delete n.showIf
      delete n.showIfAny
    })
    return { ...c, root }
  })
  const wantIcons = [
    ...iconNames(
      doc,
      ops,
      use =>
        expand(use, {
          data: { rows: {} },
          components: pieces,
          fonts: doc.fonts,
          styles,
          kinds: o.registry?.kinds(),
        }).tree,
    ),
  ].filter(([n]) => !Object.hasOwn(heldAll.icons, n))
  if (wantIcons.length > MAX_ICONS)
    return {
      ok: false,
      problems: [
        {
          code: 'RESOURCE_LIMIT_EXCEEDED',
          message: `A batch fetches at most ${MAX_ICONS} icons; this one names ${wantIcons.length}.`,
          op: wantIcons[0]![1],
        },
      ],
    }
  const normalized = ops.map((op, i) =>
    wants.some(w => w.op === i) && isObj(op) && Array.isArray(op.fonts)
      ? {
          ...op,
          fonts: op.fonts.map((f: unknown, j: number) => {
            const w = wants.find(x => x.op === i && x.index === j)
            return w ? `up:${fontSlug(w.family)}` : f
          }),
        }
      : op,
  )
  const imgRes = await resolveImagesFor(dir, normalized, heldAll.generated, {
    config: o.images,
    provider: o.imageProvider,
    offline: o.offline,
  })
  if (!imgRes.ok) return imgRes
  const generate = imgRes.generate
  if (!imgRes.pending && !wantIcons.length && !families.size)
    return { ok: true, ops: imgRes.ops }
  if (defer) return { ok: true, ops: imgRes.ops, publish }
  const failed = await publish()
  return failed.length
    ? { ok: false, problems: failed }
    : { ok: true, ops: imgRes.final() }

  // All I/O that can publish held assets (including icon licences) follows
  // normalization. MCP can check these exact ops before it runs this phase.
  // `planOnly`: `plan` keeps its font and icon fetches but never pays for an image
  async function publish(planOnly = false): Promise<Problem[]> {
    const made = planOnly ? [] : await generate()
    if (made.length) return made
    const got: Fetched[] = []
    for (const [slug, ws] of families) {
      const asked = new Map<string, Pair>()
      for (const w of ws)
        for (const wt of w.weights)
          for (const i of w.italic ? [0, 1] : [0])
            asked.set(`${i},${wt}`, [i as 0 | 1, wt])
      const ask = (ps: Pair[]) =>
        fetchFamily(
          ws[0]!.family,
          ps,
          Object.hasOwn(held, slug) ? held[slug] : undefined,
          need,
          hosts,
          get,
        )
      try {
        let g: Fetched | undefined
        try {
          g = await ask([...asked.values()])
        } catch (e) {
          // an italic Culm asked for itself, on a family with none, is dropped; the author's own is refused
          if (!ws.every(w => !w.italic || w.auto)) throw e
          const upright = [...asked.values()].filter(p => p[0] === 0)
          if (upright.length === asked.size) throw e
          g = await ask(upright)
        }
        if (g) got.push(g)
      } catch (e) {
        return [
          {
            code: 'FETCH_FAILED',
            message: `Could not fetch the font "${ws[0]!.family}": ${(e instanceof Error ? e.message : String(e)).slice(0, 200)}`,
            op: ws[0]!.op,
          },
        ]
      }
    }
    const icons: IconSet[] = []
    const sets = new Map<string, [name: string, op: number][]>()
    for (const [n, op] of wantIcons) {
      const [set, name] = n.split(':') as [string, string]
      sets.set(set, [...(sets.get(set) ?? []), [name, op]])
    }
    for (const [set, ns] of sets) {
      let op = Math.min(...ns.map(x => x[1]))
      const list = ns
        .map(x => `${set}:${x[0]}`)
        .join(', ')
        .slice(0, 120)
      try {
        icons.push(
          await fetchSet(
            set,
            ns.map(x => x[0]),
            hosts,
            get,
          ),
        )
      } catch (e) {
        const m = (e instanceof Error ? e.message : String(e)).slice(0, 200)
        if (e instanceof IconError)
          op = wantIcons.find(([n]) => n === e.full)?.[1] ?? op
        return [
          e instanceof Policy
            ? { code: 'POLICY_VIOLATION', message: m, rule: 'icon-licence', op }
            : {
                code: 'FETCH_FAILED',
                message: `Could not fetch the icon ${list}: ${m}`,
                op,
              },
        ]
      }
    }
    let storingFont: Fetched | undefined
    let storingIcon: Icon | undefined
    const onIcon = (i: Icon) => {
      storingIcon = i
    }
    try {
      await checkIcons(dir, icons, onIcon)
      storingIcon = undefined
      if (got.length)
        await store(dir, got, g => {
          storingFont = g
        })
      storingFont = undefined
      await storeIcons(dir, icons, onIcon)
    } catch (e) {
      const target = storingFont
        ? `the font "${storingFont.font.family}"`
        : storingIcon
          ? `the icon ${storingIcon.set}:${storingIcon.name}`
          : got[0]
            ? `the font "${got[0].font.family}"`
            : `the icon ${wantIcons[0]?.[0] ?? ''}`
      const op = storingFont
        ? (wants.find(w => fontSlug(w.family) === storingFont!.slug)?.op ??
          wants[0]?.op ??
          0)
        : storingIcon
          ? (wantIcons.find(
              ([n]) => n === `${storingIcon!.set}:${storingIcon!.name}`,
            )?.[1] ??
            wantIcons[0]?.[1] ??
            0)
          : (wants[0]?.op ?? wantIcons[0]?.[1] ?? 0)
      return [
        {
          code: 'FETCH_FAILED',
          message: `Could not store ${target}: ${(e instanceof Error ? e.message : String(e)).slice(0, 200)}`,
          op,
        },
      ]
    }
    return []
  }
}
