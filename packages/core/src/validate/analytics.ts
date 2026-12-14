import type { Problem } from '../document/index.ts'
import { originOk } from '../document/rules.ts'

/** Site-only (`SITE`): the sentences never reach a surface's client, which has no analytics. */
const HOST = /^[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?$/
const WEBSITE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const PATH = /^\/[a-z0-9_-]+(?:\/[a-z0-9_-]+)*$/
const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

const bad = (message: string, path: string): Problem => ({
  code: 'INVALID_DOCUMENT',
  message,
  path,
})

/**
 * What `analytics` holds that the compiler cannot write into a page; each is a problem at its place. Only `plausible` and `umami` are read
 * here: a key the folder loader judged and this compile step does not act on yet is carried along and left alone.
 */
export function analyticsProblems(a: unknown): Problem[] {
  if (a === undefined) return []
  if (!isObj(a))
    return [
      bad(
        'analytics must be an object, like { plausible: { domain, api } }.',
        'analytics',
      ),
    ]
  const out: Problem[] = []
  const origin = (v: unknown, path: string) =>
    typeof v === 'string' && originOk(v)
      ? []
      : [
          bad(
            `${path} must be an origin like https://stats.example.com, with no path and no trailing slash (http://localhost[:port] is allowed for a test).`,
            path,
          ),
        ]
  const { plausible: p, umami: u } = a
  if (p !== undefined)
    if (!isObj(p))
      out.push(
        bad(
          'analytics.plausible must be { domain, api }.',
          'analytics.plausible',
        ),
      )
    else {
      if (typeof p.domain !== 'string' || !HOST.test(p.domain))
        out.push(
          bad(
            'analytics.plausible.domain must be a host name in lower case, like example.com.',
            'analytics.plausible.domain',
          ),
        )
      out.push(...origin(p.api, 'analytics.plausible.api'))
    }
  if (u !== undefined)
    if (!isObj(u))
      out.push(
        bad(
          'analytics.umami must be { website, api, path }.',
          'analytics.umami',
        ),
      )
    else {
      if (typeof u.website !== 'string' || !WEBSITE.test(u.website))
        out.push(
          bad(
            'analytics.umami.website must be a lower-case UUID.',
            'analytics.umami.website',
          ),
        )
      out.push(...origin(u.api, 'analytics.umami.api'))
      if (
        typeof u.path !== 'string' ||
        u.path.length > 64 ||
        !PATH.test(u.path)
      )
        out.push(
          bad(
            'analytics.umami.path must start with a slash and hold lower-case letters, digits, dashes and underscores between slashes, like /api/send.',
            'analytics.umami.path',
          ),
        )
    }
  return out
}
