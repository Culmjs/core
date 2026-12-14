/**
 * The vendor scripts a site may opt into, one fixed row each: the person types an ID, never an origin. `re` is the pattern the ID must match
 * (it ends up in a script address and an attribute). `script` is the host the vendor's script loads from, and `connect`, `img` and `frame` are the
 * origins its requests need; they go into the site's policy as written, wildcards included, which is why they come from this table and nowhere else.
 * Public, so a host reads the same rows; frozen, with every row, because the policy is built from them and a changed row would widen every page.
 */
export type VendorName = 'ga4' | 'gtm' | 'metaPixel' | 'fathom' | 'cloudflare'
export type VendorSpec = {
  name: string
  re: string
  script: readonly string[]
  connect: readonly string[]
  img: readonly string[]
  frame: readonly string[]
}

// a pure call, so a bundle that never reads the table does not carry it
const row = (r: VendorSpec): Readonly<VendorSpec> =>
  Object.freeze({
    ...r,
    script: Object.freeze([...r.script]),
    connect: Object.freeze([...r.connect]),
    img: Object.freeze([...r.img]),
    frame: Object.freeze([...r.frame]),
  })

// Google's GA4 without Ads/Signals lists (https://developers.google.com/tag-platform/security/guides/csp):
// Ads and Google Signals hosts (`*.google.com`, `*.google.<TLD>`, `*.g.doubleclick.net`) are not here.
// Both `https://analytics.google.com` and `https://*.analytics.google.com` are listed because CSP's `*.analytics.google.com`
// matches regional hosts (like `region1.analytics.google.com`) and not the bare `analytics.google.com` host.
// Google Tag Manager gets the same rows: a tag it fires for another vendor is blocked, and says so in the docs.
const GOOGLE = {
  script: ['https://www.googletagmanager.com'],
  connect: [
    'https://www.googletagmanager.com',
    'https://*.google-analytics.com',
    'https://analytics.google.com',
    'https://*.analytics.google.com',
  ],
  img: [
    'https://www.googletagmanager.com',
    'https://*.google-analytics.com',
    'https://analytics.google.com',
    'https://*.analytics.google.com',
  ],
  frame: [],
}

export const VENDORS: Readonly<Record<VendorName, Readonly<VendorSpec>>> =
  /*#__PURE__*/ Object.freeze({
    ga4: /*#__PURE__*/ row({
      name: 'Google Analytics 4',
      re: '^G-[A-Z0-9]{4,20}$',
      ...GOOGLE,
    }),
    gtm: /*#__PURE__*/ row({
      name: 'Google Tag Manager',
      re: '^GTM-[A-Z0-9]{4,12}$',
      ...GOOGLE,
    }),
    // Meta publishes no list of origins: these are third-party guidance (the pixel's own base code and what guides on content security policies report), not Meta's documentation.
    metaPixel: /*#__PURE__*/ row({
      name: 'Meta Pixel',
      re: '^[0-9]{6,20}$',
      script: ['https://connect.facebook.net'],
      connect: ['https://www.facebook.com'],
      img: ['https://www.facebook.com'],
      frame: [],
    }),
    fathom: /*#__PURE__*/ row({
      name: 'Fathom',
      re: '^[A-Z]{4,12}$',
      script: ['https://cdn.usefathom.com'],
      connect: ['https://cdn.usefathom.com'],
      // observed, not documented: Fathom may send a page view as an image request to its own host, which a declared origins.img would otherwise refuse
      img: ['https://cdn.usefathom.com'],
      frame: [],
    }),
    cloudflare: /*#__PURE__*/ row({
      name: 'Cloudflare Web Analytics',
      re: '^[a-f0-9]{32}$',
      script: ['https://static.cloudflareinsights.com'],
      connect: ['https://cloudflareinsights.com'],
      img: [],
      frame: [],
    }),
  })
