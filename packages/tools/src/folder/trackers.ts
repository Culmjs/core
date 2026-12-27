import type { Feed } from '@culmjs/core/compile'
import {
  VENDORS,
  type Analytics as PageViews,
  type HtmlNode,
  type VendorName,
} from '@culmjs/core'
import { isObj } from '../shared.ts'
import type { JsonPath } from './jsonc.ts'

/** The vendors a site can name by ID, and what each ID looks like: the pattern is core's (`VENDORS`), the sentence is for a person. A person types the ID only. */
export const VENDOR_IDS: Record<VendorName, { pattern: RegExp; what: string }> =
  {
    ga4: {
      pattern: new RegExp(VENDORS.ga4.re),
      what: 'a Google Analytics measurement ID: "G-" and then 4 to 20 capital letters or digits, like "G-ABCD123456"',
    },
    gtm: {
      pattern: new RegExp(VENDORS.gtm.re),
      what: 'a Google Tag Manager container ID: "GTM-" and then 4 to 12 capital letters or digits, like "GTM-ABCD123"',
    },
    metaPixel: {
      pattern: new RegExp(VENDORS.metaPixel.re),
      what: 'a Meta Pixel ID: 6 to 20 digits written as text, like "123456789012345"',
    },
    fathom: {
      pattern: new RegExp(VENDORS.fathom.re),
      what: 'a Fathom site ID: 4 to 12 capital letters, like "ABCDEFGH"',
    },
    cloudflare: {
      pattern: new RegExp(VENDORS.cloudflare.re),
      what: 'a Cloudflare Web Analytics token: 32 lower-case hexadecimal digits',
    },
  }
export type { VendorName }

/**
 * What culm.json says of analytics, as read: every default is applied here, once. `plausible.api` and `umami.api` are origins, `umami.path`
 * starts with a slash, `consent` is `"ask"` when `vendors` names any (and is left out when it does not name any and the file says nothing).
 * `plausible`, `umami`, `vendors` and `widenPolicy` (only a person's `true`: the opt-in that lets `vendors` widen the site's policy) are core's `Analytics`;
 * `consent` is core's too (`"ask"`: Culm's cookie prompt, vendors load after Accept; `"none"`: they load at once).
 */
export type Analytics = PageViews & {
  consent?: 'ask' | 'none'
}

/**
 * The tracker options every caller of `compileSite` takes: `head` and `analytics` are compile options. The compiler acts on
 * `analytics.plausible` and `analytics.umami` (the page-view beacon); the other keys are carried as read.
 */
export type TrackerOptions = { head?: HtmlNode[]; analytics?: Analytics }

/**
 * The one place the analytics and head options of a folder site are made, from what culm.json says. Build, `culm dev`, measure
 * (`culm check`), the MCP server and render spread its result into their compile options, so none can differ from another.
 */
export const trackerOptions = (
  c: TrackerOptions & { features?: { feed?: Feed } },
): TrackerOptions => ({
  ...(c.head || c.features?.feed
    ? {
        head: [
          ...(c.head ?? []),
          // a reader finds the feed by this link
          ...(c.features?.feed
            ? [
                {
                  tag: 'link',
                  attrs: {
                    rel: 'alternate',
                    type: 'application/rss+xml',
                    href: '/feed.xml',
                  },
                },
              ]
            : []),
        ],
      }
    : {}),
  ...(c.analytics ? { analytics: c.analytics } : {}),
})

/** The vendors `analytics` opted into with `widenPolicy`, in table order, and the origins each adds to the policy; empty when none did. */
export function widenedVendors(a: Analytics | undefined) {
  if (a?.widenPolicy !== true) return []
  return (Object.keys(VENDORS) as VendorName[])
    .filter(n => {
      const id = a.vendors?.[n]
      return typeof id === 'string' && VENDOR_IDS[n].pattern.test(id)
    })
    .map(n => ({ vendor: n, origins: VENDORS[n] }))
}

/**
 * The one notice `culm build`, `culm dev` and `culm check` print, and `describe` carries, when the site loads a vendor script: which vendors widened the
 * policy, to which origins (`imagesListed`: the site declared `origins.img`, so `img-src` lists origins and the vendors' join it; otherwise it allows every
 * `https:` image and gains nothing), and that Culm's claim that every script is listed by hash no longer holds. Undefined when nothing widened it.
 */
export function widenedNotice(
  a: Analytics | undefined,
  imagesListed: boolean,
): string | undefined {
  const held = widenedVendors(a)
  if (!held.length) return undefined
  const all = (k: 'script' | 'connect' | 'img' | 'frame') => [
    ...new Set(held.flatMap(h => h.origins[k])),
  ]
  const lists = (
    [
      ['script-src', all('script')],
      ['connect-src', all('connect')],
      ['img-src', imagesListed ? all('img') : []],
      ['frame-src', all('frame')],
    ] as const
  )
    .filter(([, o]) => o.length)
    .map(([d, o]) => `${d} lists ${o.join(', ')}`)
  const names = held.map(h => h.vendor)
  return [
    `The site policy is widened for ${names.join(', ')}: ${lists.join('; ')}. Culm's claim that every script is listed by hash no longer holds for this site: those hosts can serve it any script they choose.`,
    ...(names.includes('gtm')
      ? [
          "Google Tag Manager runs only its built-in tag templates: custom HTML tags, custom JavaScript variables and any other vendor's script it loads are blocked by the policy, and Culm adds no 'unsafe-inline', 'unsafe-eval' or 'strict-dynamic' for them, so only the Google Analytics origins are open to it.",
        ]
      : []),
    ...(names.includes('metaPixel')
      ? [
          'Meta publishes no list of origins; the ones listed for metaPixel are third-party guidance.',
        ]
      : []),
    ...(a?.consent === 'none'
      ? [
          'Visitors in the EU may need to give consent before these scripts load, and this site has set consent to "none", so they load at once and Culm asks nobody.',
        ]
      : []),
  ].join(' ')
}

type Bad = (message: string, path: JsonPath) => void

const named = (path: JsonPath) =>
  path
    .map((k, i) => (typeof k === 'number' ? `[${k}]` : i ? `.${k}` : k))
    .join('')
// the key a person wrote is cut and printed as text, so a long or odd one cannot fill a line
const cut = (k: string) => JSON.stringify(k.slice(0, 40)).slice(1, -1)

const HOST =
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/
export const UMAMI_WEBSITE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
export const UMAMI_PATH = /^\/[a-z0-9_-]+(?:\/[a-z0-9_-]+)*$/

/** `https://host[:port]`, or `http://localhost[:port]`: an origin, with nothing after it, that the URL parser gives back as written. */
const apiOk = (v: unknown): v is string => {
  if (typeof v !== 'string' || v.length > 200) return false
  try {
    const u = new URL(v)
    return (
      u.origin === v &&
      HOST.test(u.hostname) &&
      (u.protocol === 'https:' ||
        (u.protocol === 'http:' && u.hostname === 'localhost'))
    )
  } catch {
    return false
  }
}

/** A set of settings: every key is judged, and an unknown one is a problem at its place. */
function keysOf(
  value: Record<string, unknown>,
  at: JsonPath,
  allowed: string[],
  no: Bad,
) {
  for (const k of Object.keys(value))
    if (!allowed.includes(k))
      no(
        `"${named([...at, cut(k)])}" is not a setting; "${named(at)}" holds ${allowed.join(', ')}. Remove it or fix its spelling.`,
        [...at, k],
      )
}

/** `analytics` of culm.json, or undefined when it holds a problem (each is reported through `bad`) or sets nothing. */
export function readAnalytics(value: unknown, bad: Bad): Analytics | undefined {
  let failed = false
  const no: Bad = (m, p) => {
    failed = true
    bad(m, p)
  }
  const top: JsonPath = ['analytics']
  if (!isObj(value)) {
    no(
      '"analytics" must be an object, like { "plausible": { "domain": "example.com" } }.',
      top,
    )
    return undefined
  }
  const out: Analytics = {}
  keysOf(
    value,
    top,
    ['plausible', 'umami', 'vendors', 'widenPolicy', 'consent'],
    no,
  )

  const { plausible, umami, vendors, widenPolicy, consent } = value
  if (plausible !== undefined) {
    const at: JsonPath = [...top, 'plausible']
    if (!isObj(plausible))
      no(
        '"analytics.plausible" must be an object, like { "domain": "example.com" }.',
        at,
      )
    else {
      keysOf(plausible, at, ['domain', 'api'], no)
      const { domain, api } = plausible
      if (
        typeof domain !== 'string' ||
        domain.length > 253 ||
        !HOST.test(domain)
      )
        no(
          '"analytics.plausible.domain" must be the host name you added to Plausible, like "example.com": lower-case letters, digits, dots and dashes, with no https:// and no path.',
          domain === undefined ? at : [...at, 'domain'],
        )
      if (api !== undefined && !apiOk(api))
        no(
          '"analytics.plausible.api" must be an origin like "https://stats.example.com", with no path and no trailing slash (http://localhost is allowed for testing). Remove it to use https://plausible.io.',
          [...at, 'api'],
        )
      if (!failed)
        out.plausible = {
          domain: domain as string,
          api: (api as string | undefined) ?? 'https://plausible.io',
        }
    }
  }
  if (umami !== undefined) {
    const at: JsonPath = [...top, 'umami']
    if (!isObj(umami))
      no(
        '"analytics.umami" must be an object, like { "website": "<the website ID>" }.',
        at,
      )
    else {
      const before = failed
      keysOf(umami, at, ['website', 'api', 'path'], no)
      const { website, api, path } = umami
      if (typeof website !== 'string' || !UMAMI_WEBSITE.test(website))
        no(
          '"analytics.umami.website" must be the website ID Umami shows, a lower-case UUID like "123e4567-e89b-42d3-a456-426614174000".',
          website === undefined ? at : [...at, 'website'],
        )
      if (api !== undefined && !apiOk(api))
        no(
          '"analytics.umami.api" must be an origin like "https://umami.example.com", with no path and no trailing slash (http://localhost is allowed for testing). Remove it to use https://gateway.umami.is.',
          [...at, 'api'],
        )
      if (
        path !== undefined &&
        (typeof path !== 'string' || path.length > 64 || !UMAMI_PATH.test(path))
      )
        no(
          '"analytics.umami.path" must start with a slash and hold lower-case letters, digits, dashes and underscores between slashes, at most 64 characters, like "/api/send". Remove it to use /api/send.',
          [...at, 'path'],
        )
      if (failed === before)
        out.umami = {
          website: website as string,
          api: (api as string | undefined) ?? 'https://gateway.umami.is',
          path: (path as string | undefined) ?? '/api/send',
        }
    }
  }
  if (widenPolicy !== undefined && typeof widenPolicy !== 'boolean')
    no('"analytics.widenPolicy" must be true or false.', [
      ...top,
      'widenPolicy',
    ])
  if (vendors !== undefined) {
    const at: JsonPath = [...top, 'vendors']
    if (!isObj(vendors))
      no(
        '"analytics.vendors" must be an object of vendor IDs, like { "ga4": "G-ABCD123456" }.',
        at,
      )
    else {
      keysOf(vendors, at, Object.keys(VENDOR_IDS), no)
      const held: Analytics['vendors'] = {}
      for (const name of Object.keys(VENDOR_IDS) as VendorName[]) {
        const id = vendors[name]
        if (id === undefined) continue
        if (typeof id === 'string' && VENDOR_IDS[name].pattern.test(id))
          held[name] = id
        else
          no(
            `"analytics.vendors.${name}" must be ${VENDOR_IDS[name].what}. Fix it or remove the key.`,
            [...at, name],
          )
      }
      if (Object.keys(held).length) {
        if (widenPolicy !== true)
          no(
            '"analytics.vendors" loads scripts from other sites, which widens the site\'s content policy. Add "widenPolicy": true to "analytics" to accept that, or remove "vendors".',
            at,
          )
        out.vendors = held
      }
    }
  }
  if (consent !== undefined && consent !== 'ask' && consent !== 'none')
    no('"analytics.consent" must be "ask" or "none".', [...top, 'consent'])
  if (failed) return undefined
  if (widenPolicy === true) out.widenPolicy = true
  if (consent === 'ask' || consent === 'none') out.consent = consent
  else if (out.vendors) out.consent = 'ask'
  return Object.keys(out).length ? out : undefined
}

/** `head` of culm.json as the compile option: a list of `meta` tags, or undefined when it holds a problem or lists none. */
export function readHead(value: unknown, bad: Bad): HtmlNode[] | undefined {
  let failed = false
  const no: Bad = (m, p) => {
    failed = true
    bad(m, p)
  }
  if (!Array.isArray(value) || value.length > 20) {
    no(
      '"head" must be a list of at most 20 entries, like [{ "meta": { "name": "google-site-verification", "content": "…" } }].',
      ['head'],
    )
    return undefined
  }
  const out: HtmlNode[] = []
  for (const [i, entry] of value.entries()) {
    const at: JsonPath = ['head', i]
    if (!isObj(entry)) {
      no(
        `"${named(at)}" must be an object, like { "meta": { "name": "…", "content": "…" } }.`,
        at,
      )
      continue
    }
    for (const k of Object.keys(entry))
      if (k !== 'meta')
        no(
          `"${named([...at, cut(k)])}" is not allowed: a head entry holds only a "meta" tag, like { "meta": { "name": "…", "content": "…" } }. Remove it.`,
          [...at, k],
        )
    const meta = entry.meta
    const here: JsonPath = [...at, 'meta']
    if (!isObj(meta)) {
      if (!Object.keys(entry).some(k => k !== 'meta') || meta !== undefined)
        no(
          `"${named(here)}" must be an object with a name and a content, like { "name": "…", "content": "…" }.`,
          entry.meta === undefined ? at : here,
        )
      continue
    }
    keysOf(meta, here, ['name', 'content'], no)
    const { name, content } = meta
    if (typeof name !== 'string' || !/^[A-Za-z0-9._:-]{1,100}$/.test(name))
      no(
        `"${named([...here, 'name'])}" must be the tag's name, up to 100 letters, digits, dots, dashes, underscores or colons, like "google-site-verification".`,
        name === undefined ? here : [...here, 'name'],
      )
    else if (name.toLowerCase() === 'viewport')
      no(
        `"${named([...here, 'name'])}" cannot be "viewport": Culm writes the page's own viewport tag, so a second one would fight it. Remove this entry.`,
        [...here, 'name'],
      )
    if (
      typeof content !== 'string' ||
      !content.length ||
      content.length > 500 ||
      /[\x00-\x1f\x7f]/.test(content)
    )
      no(
        `"${named([...here, 'content'])}" must be text of 1 to 500 characters on one line.`,
        content === undefined ? here : [...here, 'content'],
      )
    if (!failed)
      out.push({
        tag: 'meta',
        attrs: { name: name as string, content: content as string },
      })
  }
  return failed || !out.length ? undefined : out
}
