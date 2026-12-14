/* eslint-disable prefer-rest-params, prefer-spread -- the stubs of gtag and fbq push and forward an `arguments` object, which is what the vendors' scripts read */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the window carries the vendors' own globals, which no type names
type J = any

/**
 * The vendor loader. It ships as `(hostVendors)(document,window)` minified by `npm run gen:scripts`, as a file of its own (`_culm/vendors.js`, with an
 * integrity hash), on every page of a site whose `culm.json` names a vendor and opts into the widened policy. Its settings are `data-` attributes on its
 * own `<script>` tag, so no inline script text is needed (an inline script of a host would turn page swaps off): `data-ga4`, `data-gtm`,
 * `data-meta-pixel`, `data-fathom` and `data-cloudflare`, each holding the vendor's ID, which core has checked against the row of `VENDORS`.
 * Each vendor has one start function that writes the vendor's documented bootstrap (`dataLayer` and `gtag`, `fbq`) and inserts the vendor's own
 * `<script>`, from the host `script-src` lists for it. The start functions are called together by the one line at the end, which is where a consent
 * check goes. A swap re-runs nothing here: GA4, the Pixel, Fathom and Cloudflare count history page views themselves (GTM counts one only if the container has a History Change trigger). On `localhost`, `127.0.0.1`,
 * `[::1]` and `*.localhost` it starts nothing, unless a test has set `window.__culmBeaconLocal`, the one seam the page-view beacon has too.
 * Keep it plain: the minified text must stay at its `vendorsScript` ceiling.
 */
export function hostVendors(d: Document, w: Window & typeof globalThis): void {
  const W = w as J,
    s = d.currentScript!,
    a = (k: string) => s.getAttribute('data-' + k),
    load = (src: string, attrs: Record<string, string> = {}) => {
      const e = d.createElement('script')
      e.async = true
      e.src = src
      for (const k in attrs) e.setAttribute(k, attrs[k]!)
      d.head.appendChild(e)
    },
    // GA4, as Google documents it: gtag pushes its `arguments` object, which gtag.js reads and an array it ignores
    ga4 = (id: string) => {
      W.dataLayer = W.dataLayer || []
      W.gtag = function () {
        W.dataLayer.push(arguments)
      }
      W.gtag('js', new Date())
      W.gtag('config', id)
      load('https://www.googletagmanager.com/gtag/js?id=' + id)
    },
    gtm = (id: string) => {
      ;(W.dataLayer = W.dataLayer || []).push({
        'gtm.start': Date.now(),
        event: 'gtm.js',
      })
      load('https://www.googletagmanager.com/gtm.js?id=' + id)
    },
    // Meta's base code: the stub queues calls until fbevents.js replaces it (callMethod)
    meta = (id: string) => {
      const n: J = (W.fbq = function () {
        if (n.callMethod) n.callMethod.apply(n, arguments)
        else n.queue.push(arguments)
      })
      if (!W._fbq) W._fbq = n
      n.push = n
      n.loaded = true
      n.version = '2.0'
      n.queue = []
      n('init', id)
      n('track', 'PageView')
      load('https://connect.facebook.net/en_US/fbevents.js')
    },
    fathom = (id: string) =>
      load('https://cdn.usefathom.com/script.js', {
        'data-site': id,
        'data-spa': 'auto',
      }),
    cloudflare = (token: string) =>
      load('https://static.cloudflareinsights.com/beacon.min.js', {
        'data-cf-beacon': JSON.stringify({ token }),
      }),
    start: Record<string, (id: string) => void> = {
      ga4,
      gtm,
      'meta-pixel': meta,
      fathom,
      cloudflare,
    }
  if (
    /^(127\.0\.0\.1|\[::1\]|(.+\.)?localhost)$/.test(w.location.hostname) &&
    !W.__culmBeaconLocal
  )
    return
  // the consent check goes in front of this loop
  for (const k in start) {
    const id = a(k)
    if (id) start[k]!(id)
  }
}
