import type {
  CompiledSite,
  Look,
  Picture,
  Registry,
  SiteStyles,
} from '@culmjs/core'

/** The deployment header applies to every output path, including navigable media.
 * An invalid site with no output grants no executable sources. */
export const NO_SCRIPTS = "script-src 'none'; worker-src 'none'"
export function deploymentPolicy(site: CompiledSite): string {
  return (
    /^\/\*\n  Content-Security-Policy: ([^\r\n]+)\n/.exec(
      site.files.find(f => f.path === '_headers')?.content ?? '',
    )?.[1] ?? NO_SCRIPTS
  )
}

/** Media known to this compile, addressed as on the static site. Only add literal
 * spellings that still address the same file (a literal #, e.g., starts a fragment). */
export function mediaAddresses(files: readonly { path: string }[]) {
  const urls = new Set<string>()
  for (const { path } of files)
    if (path.startsWith('assets/')) {
      urls.add('/' + path.split('/').map(encodeURIComponent).join('/'))
      if (!/[%#?\\\u0000-\u001f]/u.test(path)) urls.add('/' + path)
    }
  return urls
}

type Sized = { path: string; width?: number; height?: number }

/**
 * The pictures of `assets/` whose size is known, by address, each with the smaller copies kept beside it: `photo-800w.jpg` is a copy of
 * `photo.jpg` when it is narrower and has the same shape. The width offered is the file's own, whatever its name says.
 */
export function mediaPictures(files: readonly Sized[]) {
  const pictures = new Map<string, Picture>()
  const copies = new Map<string, Required<Sized>[]>()
  const sized = files.filter(
    (f): f is Required<Sized> =>
      f.path.startsWith('assets/') && !!f.width && !!f.height,
  )
  for (const f of sized) {
    const of = f.path.replace(/-\d+w(\.\w+)$/, '$1')
    if (of !== f.path) copies.set(of, [...(copies.get(of) ?? []), f])
  }
  const url = (path: string) =>
    '/' + path.split('/').map(encodeURIComponent).join('/')
  for (const f of sized) {
    const offered = new Map([[f.width, f.path]])
    for (const c of copies.get(f.path) ?? [])
      if (
        c.width < f.width &&
        // a copy's height is rounded to a whole pixel, which a small one feels more
        Math.abs(c.height - (c.width * f.height) / f.width) <=
          Math.max(1, c.height / 100)
      )
        offered.set(c.width, c.path)
    const picture: Picture = {
      width: f.width,
      height: f.height,
      ...(offered.size > 1
        ? {
            srcset: [...offered]
              .sort(([a], [b]) => a - b)
              .map(([w, path]) => `${url(path)} ${w}w`)
              .join(', '),
          }
        : {}),
    }
    for (const address of mediaAddresses([f])) pictures.set(address, picture)
  }
  return pictures
}

/** Decodes one segment if it holds a valid %HH escape, falling back to the raw segment on URIError (e.g. mixed literal `%` and `%HH`). */
const decodeSegment = (s: string): string => {
  if (!/%[0-9A-Fa-f]{2}/.test(s)) return s
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}

/** Decodes a `/`-separated URL path per segment, refusing malformed escapes or any segment that decodes to `/`, `\` or NUL. */
export function decodePathSegments(raw: string): string | undefined {
  const out: string[] = []
  for (const seg of raw.split('/')) {
    let decoded: string
    try {
      decoded = decodeURIComponent(seg)
    } catch {
      return undefined
    }
    if (
      decoded.includes('/') ||
      decoded.includes('\\') ||
      decoded.includes('\0')
    )
      return undefined
    out.push(decoded)
  }
  return out.join('/')
}

/** The address of the file with id `id` (its path under assets/). A segment that already holds a %HH escape is read as written
 * before this scheme: decoded once, then encoded. A file whose own name holds %HH is addressed by its escaped form (`a%2520b.svg`). */
export const assetUrl = (id: string): string | undefined => {
  try {
    const parts = id.split('/').map(decodeSegment)
    // an empty, `.` or `..` segment, or one that decodes to a separator or control character, would leave assets/: no file
    if (
      parts.some(
        s =>
          s === '' || s === '.' || s === '..' || /[/\\\x00-\x1f\x7f]/.test(s),
      )
    )
      return undefined
    return '/assets/' + parts.map(encodeURIComponent).join('/')
  } catch {
    return undefined // a lone surrogate: no file (Links.file may return undefined)
  }
}

/** A plain JSON object (not null, not an array). */
export const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

// core's id rule, not exported by core
export const ID_RE = /^[a-z0-9]{1,20}$/
export const descriptorPattern = '^effects/[a-z][a-z0-9_-]{0,63}\\.json$'

/** The look a site gets when it declares none. */
export const PLAIN: Look = {
  id: 'plain',
  name: 'Plain',
  family: 'Minimal',
  brand: '#2255aa',
  ink: '#111111',
  bg: '#ffffff',
  headingFont: 'sys:serif',
  bodyFont: 'sys:sans',
  corners: 4,
  dark: 'auto',
}

/** Project sources: the names an output folder may not be, or lie inside. */
export const SOURCES = [
  'assets',
  'fonts',
  'pages',
  'pieces',
  'effects',
  'islands',
  'packages',
  'blocks',
  'data',
  'node_modules',
  '.culm',
  'site.json',
  'culm.json',
  'culm.lock.json',
]

/** Media types of the files a site serves, by lower-case extension. */
export const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.txt': 'text/plain; charset=utf-8',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.pdf': 'application/pdf',
}

/** Merges plugin colours and shadows into `site` styles for unrolling, without mutating `site`. A list the site lacks is left out, for validation to report. */
export function withPluginStyles(
  site: SiteStyles,
  plugin: ReturnType<Registry['styles']>,
): SiteStyles {
  const merge = <T extends { id: string }>(own: T[], more: T[]): T[] => {
    if (!Array.isArray(own) || !more.length) return own
    const have = new Set(own.map(x => (x as Partial<T> | null)?.id))
    const extra = more.filter(x => !have.has(x.id))
    return extra.length ? [...own, ...extra] : own
  }
  const colors = merge(site.colors, plugin.colors)
  const shadows = merge(site.shadows, plugin.shadows)
  return colors === site.colors && shadows === site.shadows
    ? site
    : { ...site, colors, shadows }
}
