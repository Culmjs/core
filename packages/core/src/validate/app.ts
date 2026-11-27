import { walk, type Problem, type SiteDocument } from '../document/index.ts'
import { MAX_BACKENDS, MAX_ORIGINS } from '../document/app.ts'
import { backendUrlOk, isObj, originOk } from '../document/rules.ts'

const NAME_RE = /^[a-z][a-zA-Z0-9]{0,31}$/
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

/** The problems of the `backends` and `origins` keys. `out` is the checker's list. */
export function checkApp(doc: Record<string, unknown>, out: Problem[]) {
  const add = (code: Problem['code'], message: string, path: string) =>
    void out.push({ code, message, path })
  const { backends, origins } = doc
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
        if (typeof b.name !== 'string' || !NAME_RE.test(b.name))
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
            'A backend address is https://host[:port][/base], or http://localhost[:port], with no user name, query, fragment or wildcard.',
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
  const roots = [
    doc.header,
    doc.footer,
    ...doc.pages.map(p => p.root),
    ...doc.components.map(c => c.root),
  ]
  for (const root of roots)
    walk(root, n => {
      const o = n.kind === 'image' ? remote(n.props?.src) : undefined
      if (o !== undefined && !allowed.includes(o))
        out.push({
          code: 'POLICY_VIOLATION',
          message: `The image address is outside the origins the site declares for images (${o}).`,
          nodeId: n.id,
          path: 'props.src',
        })
    })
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
