import { createHash, randomUUID } from 'node:crypto'
import {
  mkdir,
  readFile,
  realpath,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import {
  basename,
  isAbsolute,
  dirname,
  extname,
  join,
  relative,
  resolve,
  sep,
} from 'node:path'
import {
  compileFrame,
  compilePage,
  createRegistry,
  defaultSiteStyles,
  emptySite,
  builtPage,
  expand,
  rowPages,
  find,
  fontSlug,
  walk,
  type Data,
  type FontRef,
  type Limits,
  type Look,
  type Node,
  type Problem,
  type Registry,
  type SiteDocument,
  type SiteFonts,
  type SiteIcons,
  type SiteStyles,
} from '@culmjs/core'
import {
  PROBE_SCRIPT,
  runChecks,
  type Finding,
  type LayoutRaw,
} from '@culmjs/core/measure'
import { plan } from '@culmjs/core/ops'
import { ownsOutput } from '../build/bundle.ts'
import { inside, readAsset } from '../folder/files.ts'
import { fetchFor } from '../folder/fetch.ts'
import { readHeld } from '../folder/held.ts'
import { parseFile } from '../folder/jsonc.ts'
import { pictureRefused, writePicture } from '../folder/writeFile.ts'
import type { TrackerOptions } from '../folder/trackers.ts'
import type { ImageConfig, ImageProvider } from '../image/providers.ts'
import { buildRequest } from '../jsx/batch.ts'
import { previewOps } from '../jsx/write.ts'
import {
  openBrowser,
  SEALED,
  type Answer,
  type Browser,
  type Page,
} from '../measure/browser.ts'
import { contrastOf } from '../measure/contrast.ts'
import {
  assetUrl,
  decodePathSegments,
  isObj,
  MIME,
  withPluginStyles,
} from '../shared.ts'

export const SIZE_PRESETS: Record<string, [number, number]> = {
  square: [1080, 1080],
  og: [1200, 630],
  poster: [1080, 1350],
  story: [1080, 1920],
  wide: [1600, 900],
  icon: [512, 512],
}

export type RenderInput = {
  out?: string
  node?: unknown
  page?: string
  id?: string
  size?: string | [number, number]
  width?: number
  height?: number
  scale?: number
  format?: 'png' | 'webp' | 'svg'
  transparent?: boolean
  dark?: boolean
  look?: Partial<Look>
  fonts?: unknown[]
}

export type RenderResult =
  | {
      ok: true
      out?: string
      format: 'png' | 'webp' | 'svg'
      width: number
      height: number
      scale: number
      /** The width layer it was drawn in; a shape as SVG has none. */
      layout?: LayoutRaw['layout']
      bytes: number
      sha256: string
      svg?: string
      findings: Finding[]
      /** The compact profile: what was converted (nothing written, svg read as png). Or where the file a picture replaced is kept. */
      note?: string
    }
  | { ok: false; problems: Problem[] }

export type RenderEnv = {
  cwd?: string
  containInDir?: boolean
  /** A person's own command may put a picture in the output of a build; an agent's call may not. */
  intoBuild?: boolean
  doc?: SiteDocument
  registry?: Registry
  data?: Data
  fonts?: SiteFonts
  icons?: SiteIcons
  /** The site's own ceilings, from culm.json. */
  limits?: Limits
  /** The favicon from culm.json, as a file id under assets/. */
  favicon?: string
  /** The `head` and `analytics` of culm.json, made by `trackerOptions`. */
  trackers?: TrackerOptions
  assets?(path: string): Promise<Uint8Array | undefined>
  browser?: Browser
  executable?: string
  /** Ends the Chrome opened for the picture (`OpenOptions.signal`). */
  signal?: AbortSignal
  images?: ImageConfig
  imageProvider?: ImageProvider
  /** The compact profile: a scratch path outside the project, a missing `out`, or svg for a page renders and checks without writing, and says so in `note`. */
  lenient?: boolean
}

const ORIGIN = 'https://frame.culm.invalid'
const LOAD_MS = 15000
const FONTS_MS = 5000

const DEFAULT_LOOK: Look = {
  id: 'render',
  name: 'Render',
  family: 'Minimal',
  brand: '#b45309',
  ink: '#1c1917',
  bg: '#fafaf9',
  headingFont: 'sys:sans',
  bodyFont: 'sys:sans',
  corners: 8,
  dark: 'light',
}

const bad = (
  code: Problem['code'],
  message: string,
  path?: string,
): Problem => ({ code, message, ...(path ? { path } : {}) })

export function resolveDimensions(
  input: RenderInput,
):
  | { ok: true; width: number; height: number }
  | { ok: false; problem: Problem } {
  let w = input.width
  let h = input.height
  if (input.size !== undefined) {
    if (typeof input.size === 'string') {
      const key = input.size.trim().toLowerCase()
      const preset = Object.hasOwn(SIZE_PRESETS, key)
        ? SIZE_PRESETS[key]
        : undefined
      if (preset) {
        w ??= preset[0]
        h ??= preset[1]
      } else {
        const m = /^(\d{2,4})x(\d{2,4})$/.exec(key)
        if (!m)
          return {
            ok: false,
            problem: bad(
              'INVALID_OPERATION',
              `size must be one of ${Object.keys(SIZE_PRESETS).join(', ')} or "WIDTHxHEIGHT".`,
              'size',
            ),
          }
        w ??= Number(m[1])
        h ??= Number(m[2])
      }
    } else if (
      Array.isArray(input.size) &&
      input.size.length === 2 &&
      typeof input.size[0] === 'number' &&
      typeof input.size[1] === 'number'
    ) {
      w ??= input.size[0]
      h ??= input.size[1]
    } else {
      return {
        ok: false,
        problem: bad(
          'INVALID_OPERATION',
          'size must be a preset name, "WxH", or [w, h].',
          'size',
        ),
      }
    }
  }
  const width = Math.round(w ?? 1200)
  const height = Math.round(h ?? 630)
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width < 16 ||
    height < 16 ||
    width > 4096 ||
    height > 4096
  )
    return {
      ok: false,
      problem: bad(
        'INVALID_OPERATION',
        'width and height must be 16 to 4096 pixels.',
        'size',
      ),
    }
  return { ok: true, width, height }
}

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

// installed packages live in a node_modules folder at any depth; the fold matches what this disk folds (case, and the long s)
const fold = (s: string) => s.toUpperCase().toLowerCase()
const inNodeModules = (rel: string) =>
  rel.split('/').some(s => fold(s) === 'node_modules')
const imageOut = (rel: string): { ok: false; problem: Problem } | undefined =>
  /\.(svg|png|webp)$/i.test(rel) &&
  !/^(\.culm|islands|packages)(\/|$)/.test(fold(rel)) &&
  !inNodeModules(rel)
    ? undefined
    : {
        ok: false,
        problem: bad(
          'POLICY_VIOLATION',
          'out must be an image file (.svg, .png, .webp) outside .culm, node_modules, islands and packages.',
          'out',
        ),
      }

const OUT_HINT = 'use a relative path such as out:"shots/home.png".'
const outsideProject = (): Problem =>
  bad(
    'POLICY_VIOLATION',
    `out path must stay inside the project folder; ${OUT_HINT}`,
    'out',
  )
/** True when an absolute path lies in a scratch folder (`/tmp`, `/var/tmp`, the system temp folder): where an agent expects to leave a screenshot. */
async function inScratch(abs: string): Promise<boolean> {
  const real = await realish(abs)
  for (const t of new Set(['/tmp', '/var/tmp', tmpdir()]))
    if (inside(await realish(t), real)) return true
  return false
}

/** The output of `culm build` a path is in, if any: the next build replaces that folder whole. `first`: also the folder culm.json names for it, before the first build, which refuses one that holds a file. */
async function builtOut(root: string, rel: string, first: boolean) {
  const text =
    first && (await readFile(join(root, 'culm.json'), 'utf8').catch(() => ''))
  const config = text ? parseFile(text).value : undefined
  const out = isObj(config)
    ? resolve(root, typeof config.out === 'string' ? config.out : 'dist')
    : undefined
  for (let at = dirname(rel); at !== '.'; at = dirname(at))
    if (
      (out && fold(join(root, at)) === fold(out)) ||
      (await ownsOutput(join(root, at)))
    )
      return at
  return undefined
}

async function resolveOutPath(
  cwd: string | undefined,
  out: string,
  contain: boolean,
  lenient = false,
  intoBuild = false,
): Promise<
  | { ok: true; abs: string; rel: string; root?: string; built?: string }
  | { ok: true; scratch: true }
  | { ok: false; problem: Problem }
> {
  const base = cwd ?? process.cwd()
  if (!out || /[\0]/.test(out))
    return {
      ok: false,
      problem: bad('INVALID_OPERATION', 'out must be a file path.', 'out'),
    }
  const abs = resolve(base, out)
  if (contain) {
    const rootReal = await realish(base)
    const outReal = await realish(abs)
    if (!inside(rootReal, outReal))
      return lenient && isAbsolute(out) && (await inScratch(abs))
        ? { ok: true, scratch: true }
        : { ok: false, problem: outsideProject() }
    const posix = (p: string) => p.split(sep).join('/')
    // as it was named, links not followed, so that a link on the way is seen; a path that comes in from outside has only its real name
    const root = [resolve(base), rootReal].find(r => inside(r, abs))
    const rel = posix(root ? relative(root, abs) : relative(rootReal, outReal))
    const no = imageOut(posix(relative(rootReal, outReal))) ?? imageOut(rel)
    if (no) return no
    const built = await builtOut(rootReal, rel, !intoBuild)
    if (built && !intoBuild)
      return {
        ok: false,
        problem: bad(
          'POLICY_VIOLATION',
          `out may not be in ${built}/, which culm build writes; ${OUT_HINT}`,
          'out',
        ),
      }
    const problem = await pictureRefused(rootReal, rel)
    return problem
      ? { ok: false, problem }
      : { ok: true, abs: outReal, rel, root: rootReal, built }
  }
  return { ok: true, abs, rel: out }
}

async function writeAtomicFile(
  abs: string,
  bytes: Uint8Array | string,
): Promise<void> {
  await mkdir(dirname(abs), { recursive: true })
  const tmp = `${abs}.render-${randomUUID()}`
  try {
    await writeFile(tmp, bytes)
    await rename(tmp, abs)
  } finally {
    await rm(tmp, { force: true }).catch(() => {})
  }
}

function frameAnswers(html: string, slug: string, assets: RenderEnv['assets']) {
  return async (url: string): Promise<Answer | undefined> => {
    let u: URL
    try {
      u = new URL(url)
    } catch {
      return undefined
    }
    if (u.origin !== ORIGIN) return undefined
    if (u.pathname === slug)
      return { type: 'text/html; charset=utf-8', body: html }
    const m = /^\/(assets|_fonts)\/(.+)$/.exec(u.pathname)
    if (!m || !assets) return undefined
    const rest = decodePathSegments(m[2]!)
    if (rest === undefined || /(^|\/)\.\.?(\/|$)/.test(rest)) return undefined
    const body = await assets(
      `${m[1] === '_fonts' ? 'fonts' : 'assets'}/${rest}`,
    ).catch(() => undefined)
    if (!body) return undefined
    return {
      type: MIME[extname(rest).toLowerCase()] ?? 'application/octet-stream',
      body,
    }
  }
}

/** The refusals of an SVG export of a node: say what an id is, which ids are near, and that a section or page goes out as png. */
function nearIds(
  p: Problem,
  doc: SiteDocument,
  pageId: string,
  id: string,
): Problem {
  if (/SVG export requires a shape root node/.test(p.message))
    return {
      ...p,
      message: p.message.replace(
        /use png or webp for layout frames\.$/,
        'use format:"png" with out for a section or a page.',
      ),
    }
  if (!/must be 1 to 20 lowercase letters and digits/.test(p.message)) return p
  const root = id.split('.')[0]!
  const tree =
    pageId === 'header'
      ? doc.header
      : pageId === 'footer'
        ? doc.footer
        : doc.pages.find(x => x.id === pageId)?.root
  const near: string[] = []
  const walk = (n: Node) => {
    if (n.id.startsWith(root) && near.length < 6) near.push(n.id)
    n.children?.forEach(walk)
  }
  if (tree) walk(tree)
  return {
    ...p,
    message: `${p.message} An id with a dot is inside a block and cannot be exported on its own: ids are 1 to 20 lowercase letters and digits, and SVG needs a shape root node. Ids near it on "${pageId}": ${near.join(', ') || 'none'}; export a section or a page as format:"png" with out.`,
  }
}

function pickNode(
  doc: SiteDocument,
  pageId: string,
  nodeId: string,
): Node | undefined {
  const tree =
    pageId === 'header'
      ? doc.header
      : pageId === 'footer'
        ? doc.footer
        : doc.pages.find(p => p.id === pageId)?.root
  return tree ? find(tree, nodeId) : undefined
}

/**
 * `--id x`: x and what is inside it, or undefined when no tree of the page holds x. A block's children are stored as `block.id`, so they are
 * descendants here; an instance's parts (`x.part`) and a repeat's rows (`x~n`) exist only unrolled, so such an id is held when the node it is
 * unrolled from is, and what is inside it is read from the trees as the page draws them. A dot in a finding's id is scoping, under x itself
 * or under any instance inside it. The measurements name a repeated row's nodes by their template's id, so a row is held as its template
 * too; `renderImage` leaves the template's other rows out of the measurements, so those findings are the row's own.
 */
export function nodesWithin(
  doc: SiteDocument,
  pageId: string,
  id: string,
  data: Data = { rows: {} },
  registry?: Registry,
): Set<string> | undefined {
  const within = new Set([id])
  let held = false
  const baseStyles = doc.styles ?? defaultSiteStyles(doc.look)
  const styles = registry
    ? withPluginStyles(baseStyles, registry.styles())
    : baseStyles
  const kinds = registry?.kinds()
  const page = builtPage(rowPages(doc, data.rows).doc.pages, pageId)
  for (const t of [page?.root, doc.header, doc.footer]) {
    if (!t) continue
    if (find(t, id.split(/[.~]/)[0]!)) held = true
    const { tree } = expand(t, {
      ...(kinds ? { kinds } : {}),
      data,
      components: doc.components ?? [],
      fonts: doc.fonts,
      styles,
      values: doc.values,
      row: t === page?.root ? page?.row : undefined,
    })
    for (const x of [t, tree]) {
      const hit = find(x, id)
      if (hit) walk(hit, w => void within.add(w.id))
    }
  }
  for (const w of [...within]) within.add(w.replace(/~[^.~]+/g, ''))
  return held ? within : undefined
}

export async function renderImage(
  input: RenderInput,
  env: RenderEnv = {},
): Promise<RenderResult> {
  let format =
    input.format ??
    (input.out?.toLowerCase().endsWith('.svg')
      ? 'svg'
      : input.out?.toLowerCase().endsWith('.webp')
        ? 'webp'
        : 'png')
  if (!['png', 'webp', 'svg'].includes(format))
    return {
      ok: false,
      problems: [
        bad('INVALID_OPERATION', 'format must be png, webp, or svg.', 'format'),
      ],
    }

  const scale = input.scale ?? 1
  if (!Number.isInteger(scale) || scale < 1 || scale > 4)
    return {
      ok: false,
      problems: [
        bad('INVALID_OPERATION', 'scale must be 1, 2, 3, or 4.', 'scale'),
      ],
    }

  const dims = resolveDimensions(input)
  if (!dims.ok) return { ok: false, problems: [dims.problem] }
  const { width, height } = dims

  let outInfo: { abs: string; rel: string; root?: string } | undefined
  let note: string | undefined
  if (input.out !== undefined) {
    const o = await resolveOutPath(
      env.cwd,
      input.out,
      env.containInDir ?? true,
      env.lenient,
      env.intoBuild,
    )
    if (!o.ok) return { ok: false, problems: [o.problem] }
    if ('scratch' in o)
      note = `Nothing written: ${input.out.slice(0, 120)} is outside the project; ${OUT_HINT}`
    else {
      if (o.root && extname(o.rel).toLowerCase() !== `.${format}`)
        return {
          ok: false,
          problems: [
            bad(
              'INVALID_OPERATION',
              `out ends in ${extname(o.rel)} and the picture is ${format}: name it .${format}, or set format to match.`,
              'out',
            ),
          ],
        }
      outInfo = { abs: o.abs, rel: o.rel, root: o.root }
      if (o.built)
        note = `The next culm build replaces ${o.built}/, this picture with it.`
    }
  } else if (format !== 'svg') {
    if (!env.lenient)
      return {
        ok: false,
        problems: [
          bad(
            'INVALID_OPERATION',
            'out is required for png and webp: pass out:"<name>.png" (a path in the project), or format:"svg" for a shape node.',
            'out',
          ),
        ],
      }
    note = 'Nothing written: pass out:"shots/home.png" to keep the image.'
  }

  /** Writes the picture where one was asked for: the problem, when it was not written. */
  const put = async (bytes: Uint8Array): Promise<Problem | undefined> => {
    if (!outInfo) return undefined
    if (!outInfo.root) return void (await writeAtomicFile(outInfo.abs, bytes))
    const w = await writePicture(outInfo.root, outInfo.rel, bytes)
    if (!w.ok) return w.problem
    if (w.kept)
      note = `${note ? `${note} ` : ''}The file that was there is kept as ${w.kept}.`
    return undefined
  }

  const registry = env.registry ?? createRegistry()
  let doc: SiteDocument
  let html: string
  let compileProblems: Problem[] = []
  let pageId = input.page ?? 'home'
  let fonts = env.fonts
  let icons = env.icons
  const assets =
    env.assets ?? (env.cwd ? (p: string) => readAsset(env.cwd!, p) : undefined)

  if (input.node !== undefined) {
    if (!isObj(input.node))
      return {
        ok: false,
        problems: [bad('INVALID_OPERATION', 'node must be an object.', 'node')],
      }
    const shipped =
      isObj(input.look) && typeof input.look.id === 'string'
        ? registry.looks().find(l => l.id === input.look!.id)
        : undefined
    const baseLook: Look = {
      ...(shipped ?? env.doc?.look ?? DEFAULT_LOOK),
      ...(isObj(input.look) ? (input.look as Partial<Look>) : {}),
      dark: input.dark ? 'dark' : 'light',
    }
    const seedDoc = emptySite('Frame', baseLook)
    if (env.doc?.styles) seedDoc.styles = env.doc.styles
    if (env.doc?.fonts?.length) seedDoc.fonts = [...env.doc.fonts]
    for (const f of [
      baseLook.headingFont,
      baseLook.bodyFont,
      baseLook.labelFont,
    ])
      if (
        typeof f === 'string' &&
        /^(?:sys|cat|up):/.test(f) &&
        !seedDoc.fonts.includes(f as FontRef)
      )
        seedDoc.fonts.push(f as FontRef)

    // a layout node cannot go out as svg: refuse before anything is fetched
    if (
      format === 'svg' &&
      env.lenient &&
      String(input.node.kind ?? input.node.type).toLowerCase() !== 'shape'
    )
      return {
        ok: false,
        problems: [
          bad(
            'INVALID_DOCUMENT',
            'SVG export requires a shape root node; use png or webp for layout frames.',
          ),
        ],
      }
    const built = buildRequest(seedDoc, registry, {
      page: 'home',
      ops: [{ op: 'insert', node: input.node }],
    })
    if (!built.ok) return { ok: false, problems: built.problems }
    if (built.errors.length) return { ok: false, problems: built.errors }

    let ops = built.ops
    if (Array.isArray(input.fonts) && input.fonts.length)
      ops = [
        { op: 'setFonts', fonts: [...seedDoc.fonts, ...input.fonts] },
        ...ops,
      ]

    // a render that writes nothing fetches no font and pays for no image: it uses what the project already holds
    if (env.cwd && (note !== undefined || (env.lenient && !outInfo))) {
      const held = await readHeld(env.cwd)
      fonts = { ...fonts, ...held.fonts }
      icons = { ...icons, ...held.icons }
      const lacking = [
        ...new Set(
          ops.flatMap(o =>
            o.op === 'setFonts' && Array.isArray(o.fonts)
              ? (o.fonts as unknown[]).flatMap(f =>
                  isObj(f) &&
                  typeof f.google === 'string' &&
                  !Object.hasOwn(held.fonts, fontSlug(f.google))
                    ? [f.google.slice(0, 40)]
                    : [],
                )
              : [],
          ),
        ),
      ]
      if (lacking.length)
        note = `${note ? `${note} ` : ''}Fonts not held: ${lacking.slice(0, 3).join(', ')}${lacking.length > 3 ? ' …' : ''} (rendered with the fallback; a write fetches them).`
      ops = previewOps(ops)
    } else if (env.cwd) {
      const f = await fetchFor(env.cwd, seedDoc, ops, {
        images: env.images,
        imageProvider: env.imageProvider,
        registry,
      })
      if (!f.ok) return { ok: false, problems: f.problems }
      ops = f.ops as typeof ops
      const held = await readHeld(env.cwd)
      fonts = { ...fonts, ...held.fonts }
      icons = { ...icons, ...held.icons }
    } else {
      ops = previewOps(ops)
    }

    const planned = plan(seedDoc, registry, {
      site: 'frame',
      baseRevision: 0,
      key: 'frame',
      ops: ops as never,
    })
    if (!planned.ok) return { ok: false, problems: planned.problems }
    const inserted = planned.doc.pages[0]?.root.children?.[0]
    if (!inserted)
      return {
        ok: false,
        problems: [
          bad(
            'INVALID_OPERATION',
            'node produced no renderable element.',
            'node',
          ),
        ],
      }

    const frame = compileFrame(
      {
        node: inserted,
        width,
        height,
        look: planned.doc.look,
        fonts: planned.doc.fonts as FontRef[],
        styles: planned.doc.styles as SiteStyles | undefined,
        transparent: input.transparent,
        dark: input.dark,
        format: format === 'svg' ? 'svg' : 'html',
      },
      {
        registry,
        data: env.data,
        mode: 'measure',
        links: { page: slug => slug, file: assetUrl },
        ...(fonts ? { fonts } : {}),
        ...(icons ? { icons } : {}),
        ...(env.limits ? { limits: env.limits } : {}),
        ...(env.favicon ? { favicon: env.favicon } : {}),
        ...env.trackers,
      },
    )
    if (!frame.ok) return { ok: false, problems: frame.problems }
    if (format === 'svg') {
      const svg = frame.svg!
      const bytes = Buffer.from(svg, 'utf8')
      const unwritten = await put(bytes)
      if (unwritten) return { ok: false, problems: [unwritten] }
      const svgFindings = frame.problems.length
        ? runChecks({
            revision: 0,
            page: 'home',
            dir: 'ltr',
            layouts: [],
            contrast: [],
            doc: frame.doc,
            registry,
            loaded: { fonts: true, assets: true },
            problems: frame.problems,
          }).filter(f => f.check === 'invalid')
        : []
      return {
        ok: true,
        ...(outInfo ? { out: outInfo.rel } : {}),
        format: 'svg',
        width,
        height,
        scale: 1,
        bytes: bytes.length,
        sha256: createHash('sha256').update(bytes).digest('hex'),
        svg,
        findings: svgFindings,
        ...(note ? { note } : {}),
      }
    }
    doc = frame.doc
    html = frame.html!
    compileProblems = frame.problems
    pageId = 'home'
  } else {
    if (!env.doc)
      return {
        ok: false,
        problems: [
          bad(
            'INVALID_OPERATION',
            'Supply a node or open a Culm site.',
            'node',
          ),
        ],
      }
    doc = env.doc
    // a page or a section is not a shape: the compact profile checks it as a png, as the refusal would have told the agent to
    if (
      format === 'svg' &&
      env.lenient &&
      !outInfo &&
      input.out === undefined
    ) {
      const n = input.id ? pickNode(doc, pageId, input.id) : undefined
      if (!input.id || (n && n.kind !== 'shape')) {
        format = 'png'
        note =
          'format:"svg" needs a shape node; checked as a png. Nothing written.'
      }
    }
    if (format === 'svg') {
      if (!input.id)
        return {
          ok: false,
          problems: [
            bad(
              'INVALID_OPERATION',
              'SVG export requires a shape node or id; use format:"png" with out for a section or a page.',
              'format',
            ),
          ],
        }
      const found = pickNode(doc, pageId, input.id)
      if (!found)
        return {
          ok: false,
          problems: [
            bad(
              'INVALID_OPERATION',
              `No node "${input.id}" on "${pageId}".`,
              'id',
            ),
          ],
        }
      const frame = compileFrame(
        {
          node: found,
          width,
          height,
          look: doc.look,
          fonts: doc.fonts,
          styles: doc.styles,
          transparent: input.transparent,
          dark: input.dark,
          format: 'svg',
        },
        {
          registry,
          data: env.data,
          links: { page: slug => slug, file: assetUrl },
          ...(fonts ? { fonts } : {}),
          ...(icons ? { icons } : {}),
          ...(env.limits ? { limits: env.limits } : {}),
          ...(env.favicon ? { favicon: env.favicon } : {}),
          ...env.trackers,
        },
      )
      if (!frame.ok)
        return {
          ok: false,
          problems: frame.problems.map(p => nearIds(p, doc, pageId, input.id!)),
        }
      const svg = frame.svg!
      const bytes = Buffer.from(svg, 'utf8')
      const unwritten = await put(bytes)
      if (unwritten) return { ok: false, problems: [unwritten] }
      const svgFindings = frame.problems.length
        ? runChecks({
            revision: 0,
            page: pageId,
            dir: 'ltr',
            layouts: [],
            contrast: [],
            doc: frame.doc,
            registry,
            loaded: { fonts: true, assets: true },
            problems: frame.problems,
          }).filter(f => f.check === 'invalid')
        : []
      return {
        ok: true,
        ...(outInfo ? { out: outInfo.rel } : {}),
        format: 'svg',
        width,
        height,
        scale: 1,
        bytes: bytes.length,
        sha256: createHash('sha256').update(bytes).digest('hex'),
        svg,
        findings: svgFindings,
        ...(note ? { note } : {}),
      }
    }

    const compiled = compilePage(doc, pageId, {
      registry,
      data: env.data,
      mode: 'measure',
      links: { page: slug => slug, file: assetUrl },
      ...(fonts ? { fonts } : {}),
      ...(icons ? { icons } : {}),
      ...(env.limits ? { limits: env.limits } : {}),
      ...(env.favicon ? { favicon: env.favicon } : {}),
      ...env.trackers,
    })
    if (!compiled.ok) return { ok: false, problems: compiled.problems }
    html = compiled.html
    compileProblems = compiled.problems
    if (input.transparent) {
      html = html.replace(
        '</style>',
        'html,body,.s-site,.s-site main{background:transparent!important}</style>',
      )
    }
  }

  let browser = env.browser
  let ownBrowser = false
  if (!browser) {
    const opened = await openBrowser({
      addArgs: SEALED,
      executable: env.executable,
      signal: env.signal,
    })
    if (!opened.ok) return { ok: false, problems: opened.problems }
    browser = opened.browser
    ownBrowser = true
  }

  const slug =
    builtPage(rowPages(doc, env.data?.rows).doc.pages, pageId)?.slug ?? '/'
  const layoutName =
    width <= 600 ? 'phone' : width <= 1024 ? 'tablet' : 'desktop'
  let page: Page | undefined
  let clip: { x: number; y: number; w: number; h: number } | undefined
  let findings: Finding[]
  let bytes: Uint8Array
  try {
    page = await browser.newPage()
    await page.setViewport(width, height)
    await page.setScheme(input.dark ? 'dark' : 'light')
    await page.setReducedMotion(true)
    await page.answer(frameAnswers(html, slug, assets))
    const went = await page.goto(ORIGIN + slug, LOAD_MS)
    if (!went.ok)
      return {
        ok: false,
        problems: [
          bad(
            'MEASUREMENT_INCOMPLETE',
            `Render failed to load: ${went.problem ?? 'unknown error'}`,
          ),
        ],
      }
    await page.evaluate<boolean>(
      `Promise.race([Promise.all([document.fonts.ready, ...[...document.images].map(i=>i.complete?null:new Promise(r=>{i.onload=r;i.onerror=r}))]).then(()=>true), new Promise(r=>setTimeout(()=>r(false), ${FONTS_MS}))])`,
    )

    if (input.id) {
      const box = await page.evaluate<{
        x: number
        y: number
        w: number
        h: number
      } | null>(
        `(() => { const want = ${JSON.stringify(input.id)}; const el = Array.from(document.querySelectorAll('[data-id]')).find(e => e.getAttribute('data-id') === want); if (!el) return null; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 ? { x: Math.max(0, r.left + window.scrollX), y: Math.max(0, r.top + window.scrollY), w: Math.ceil(r.width), h: Math.ceil(r.height) } : null; })()`,
      )
      if (!box)
        return {
          ok: false,
          problems: [
            bad(
              'INVALID_OPERATION',
              `Node "${input.id}" was not rendered or has zero size.`,
              'id',
            ),
          ],
        }
      clip = box
      // a repeated row: the measurements name its nodes by their template's id, so the other copies of the row's nodes, and of its parents, are left out of them
      if (input.id.includes('~'))
        await page.evaluate(
          `(() => { const n = e => e.getAttribute('data-id').replace(/~[^.~]+/g, ''); const all = Array.from(document.querySelectorAll('[data-id]')); const row = all.find(e => e.getAttribute('data-id') === ${JSON.stringify(input.id)}); const keep = new Set([row, ...row.querySelectorAll('[data-id]')]); for (let a = row.parentElement?.closest('[data-id]'); a; a = a.parentElement?.closest('[data-id]')) keep.add(a); const mine = new Set([...keep].map(n)); for (const e of all) if (!keep.has(e) && mine.has(n(e))) for (const x of [e, ...e.querySelectorAll('[data-id]')]) x.setAttribute('data-culm-skip', '') })()`,
        )
    }

    const scheme = input.dark ? 'dark' : 'light'
    const probeRaw = await page.evaluate<Omit<LayoutRaw, 'layout'>>(
      `(${PROBE_SCRIPT})(document, window, ${width})`,
    )
    const seen = await contrastOf(page, scheme, width)
    const FRAME_CHECKS = new Set([
      'invalid',
      'off-screen',
      'overflow',
      'broken-word',
      'h-scroll',
      'overlap',
      'contrast',
      'tap-target',
      'shape-covers',
      'shape-complex',
      'crowded-phone-row',
      'cut-label',
      'cut-layer',
    ])
    let within: Set<string> | undefined
    if (input.id) {
      within = nodesWithin(doc, pageId, input.id, env.data, registry)
      // in the page but in none of its trees: no finding could be kept, so say so rather than report none
      if (!within)
        return {
          ok: false,
          problems: [
            bad(
              'INVALID_OPERATION',
              `No node "${input.id}" on "${pageId}".`,
              'id',
            ),
          ],
        }
    }
    findings = runChecks({
      revision: 0,
      page: pageId,
      dir: 'ltr',
      layouts: [{ layout: layoutName, ...probeRaw }],
      ...seen,
      theme: scheme,
      doc,
      registry,
      loaded: { fonts: true, assets: true },
      problems: compileProblems,
      ...(fonts ? { fonts } : {}),
    }).filter(f =>
      input.node !== undefined || input.id !== undefined
        ? FRAME_CHECKS.has(f.check) &&
          // a finding naming no node (a page budget) is not any node's
          (!within ||
            f.nodes.some(
              n =>
                within.has(n) || [...within].some(w => n.startsWith(`${w}.`)),
            ))
        : f.class <= 2,
    )

    bytes = await page.capture({
      format: format as 'png' | 'webp',
      clip,
      scale,
      transparent: input.transparent,
    })
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e)
    return {
      ok: false,
      problems: [bad('MEASUREMENT_INCOMPLETE', `Render failed: ${reason}`)],
    }
  } finally {
    await page?.close().catch(() => {})
    if (ownBrowser) await browser.close().catch(() => {})
  }

  const unwritten = await put(bytes)
  if (unwritten) return { ok: false, problems: [unwritten] }
  return {
    ok: true,
    ...(outInfo ? { out: outInfo.rel } : {}),
    format,
    width: clip ? clip.w : width,
    height: clip ? clip.h : height,
    scale,
    layout: layoutName,
    bytes: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    findings,
    ...(note ? { note } : {}),
  }
}
