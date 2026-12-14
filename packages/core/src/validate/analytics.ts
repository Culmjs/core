import type { Problem } from '../document/index.ts'
import { originOk } from '../document/rules.ts'
import { VENDORS } from '../document/vendors.ts'

/** Site-only (`SITE`): the sentences never reach a surface's client, which has no analytics. */
const HOST =
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/
const WEBSITE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const PATH = /^\/[a-z0-9_-]+(?:\/[a-z0-9_-]+)*$/
const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
// the key a person wrote is cut and printed as text, so a long or odd one cannot fill a line
const cut = (k: string) => JSON.stringify(k.slice(0, 40)).slice(1, -1)

const bad = (message: string, path: string): Problem => ({
  code: 'INVALID_DOCUMENT',
  message,
  path,
})
const extraKeys = (
  o: Record<string, unknown>,
  at: string,
  allowed: readonly string[],
) =>
  Object.keys(o)
    .filter(k => !allowed.includes(k))
    .map(k =>
      bad(
        `${at}.${cut(k)} is not a setting; ${at} holds ${allowed.join(', ')}. Remove it or fix its spelling.`,
        `${at}.${cut(k)}`,
      ),
    )

/**
 * What `analytics` holds that the compiler cannot write into a page; each is a problem at its place. `plausible`, `umami`, `vendors`,
 * `widenPolicy` and `consent` are read here.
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
  const out: Problem[] = extraKeys(a, 'analytics', [
    'plausible',
    'umami',
    'vendors',
    'widenPolicy',
    'consent',
  ])
  const origin = (v: unknown, path: string) =>
    typeof v === 'string' && originOk(v)
      ? []
      : [
          bad(
            `${path} must be an origin like https://stats.example.com, with no path and no trailing slash (http://localhost[:port] is allowed for a test).`,
            path,
          ),
        ]
  const { plausible: p, umami: u, vendors: v, widenPolicy: w, consent: c } = a
  if (c !== undefined && c !== 'ask' && c !== 'none')
    out.push(
      bad(
        'analytics.consent must be "ask" (Culm asks the visitor before a vendor script loads) or "none" (it loads at once).',
        'analytics.consent',
      ),
    )
  if (w !== undefined && typeof w !== 'boolean')
    out.push(
      bad(
        'analytics.widenPolicy must be true or false.',
        'analytics.widenPolicy',
      ),
    )
  if (v !== undefined)
    if (!isObj(v))
      out.push(
        bad(
          'analytics.vendors must be an object of vendor IDs, like { ga4: "G-ABCD123456" }.',
          'analytics.vendors',
        ),
      )
    else {
      for (const [k, id] of Object.entries(v)) {
        const row = Object.hasOwn(VENDORS, k)
          ? VENDORS[k as keyof typeof VENDORS]
          : undefined
        if (!row)
          out.push(
            bad(
              `analytics.vendors.${cut(k)} is not a vendor Culm knows; they are ${Object.keys(VENDORS).join(', ')}. Remove it or fix its spelling.`,
              `analytics.vendors.${cut(k)}`,
            ),
          )
        else if (typeof id !== 'string' || !new RegExp(row.re).test(id))
          out.push(
            bad(
              `analytics.vendors.${k} must be the ID of ${row.name} written as text and matching ${row.re}.`,
              `analytics.vendors.${k}`,
            ),
          )
      }
      if (Object.keys(v).length && w !== true)
        out.push(
          bad(
            "analytics.vendors loads scripts from other sites, which widens the site's content policy. Set analytics.widenPolicy to true to accept that, or remove analytics.vendors.",
            'analytics.vendors',
          ),
        )
    }
  if (p !== undefined)
    if (!isObj(p))
      out.push(
        bad(
          'analytics.plausible must be { domain, api }.',
          'analytics.plausible',
        ),
      )
    else {
      out.push(...extraKeys(p, 'analytics.plausible', ['domain', 'api']))
      if (
        typeof p.domain !== 'string' ||
        p.domain.length > 253 ||
        !HOST.test(p.domain)
      )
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
      out.push(...extraKeys(u, 'analytics.umami', ['website', 'api', 'path']))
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
