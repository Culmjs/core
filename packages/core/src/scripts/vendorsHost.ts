/* eslint-disable prefer-rest-params, prefer-spread -- the stubs of gtag and fbq push and forward an `arguments` object, which is what the vendors' scripts read */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the window carries the vendors' own globals, which no type names
type J = any

/**
 * The vendor loader. It ships as `(hostVendors)(document,window)` minified by `npm run gen:scripts`, as a file of its own (`_culm/vendors.js`, with an
 * integrity hash), on every page of a site whose `culm.json` names a vendor and opts into the widened policy. Its settings are `data-` attributes on its
 * own `<script>` tag, so no inline script text is needed (an inline script of a host would turn page swaps off): `data-ga4`, `data-gtm`,
 * `data-meta-pixel`, `data-fathom` and `data-cloudflare`, each holding the vendor's ID, which core has checked against the row of `VENDORS`.
 * Each vendor has one start function that writes the vendor's documented bootstrap (`dataLayer` and `gtag`, `fbq`) and inserts the vendor's own
 * `<script>`, from the host `script-src` lists for it. The start functions are called together by `go`, once per document. Without `data-consent="ask"` on
 * its tag (a site with `consent: "none"`) `go` runs at once. With it (the default) the page holds Culm's cookie prompt (`.s-consent`, hidden), and the loader
 * runs `go` only after the visitor has accepted, at once if the stored choice (`localStorage['culm-consent']`) is `granted`: see `pick` and `paint`. A swap
 * re-runs nothing here but shows the new body's prompt again while there is no choice: GA4, the Pixel, Fathom and Cloudflare count history page views
 * themselves (GTM counts one only if the container has a History Change trigger). On an empty hostname (`file://`), `localhost`, `*.localhost`,
 * `0.0.0.0`, `127.x` and `::1` / `[::1]` `go` starts nothing (the prompt still works there, so the owner can see it), unless a test has set
 * `window.__culmBeaconLocal`, the one seam the page-view beacon has too. Keep it plain: the script is loaded on every page of a site that names a vendor.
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
  const go = () => {
    // a start function is called once per document (Accept, a stored choice or no consent at all), and never on a local address
    if (
      /^(|0\.0\.0\.0|127(\.\d+){3}|\[?::1\]?|(.+\.)?localhost)$/.test(
        w.location.hostname || '',
      ) &&
      !W.__culmBeaconLocal
    )
      return
    for (const k in start) {
      const id = a(k)
      if (id) start[k]!(id)
    }
  }
  if (a('consent') != 'ask') return go()
  // The cookie prompt (`.s-consent`, written hidden on every page): shown while the visitor has not chosen. The choice is kept in `localStorage`; storage
  // that throws holds it for this document only, so the prompt asks again after a reload but not on every swap. A `culm:nav` brings a new body with a new hidden prompt.
  const K = 'culm-consent',
    ok = (v: unknown): v is string => v == 'granted' || v == 'denied'
  let c = '',
    on = 0,
    S: J
  try {
    S = W.localStorage
    c = S.getItem(K) || ''
  } catch {
    /* no storage: no choice */
  }
  const run = () => {
    if (!on) {
      on = 1
      go()
    }
  }
  // while the bar shows, the root keeps its height free below the page and scrolls a focused element in above the bar, not under it (WCAG 2.4.11)
  const pad = () => {
    const b = d.querySelector('.s-consent') as HTMLElement | null,
      r = d.documentElement.style
    r.paddingBottom = r.scrollPaddingBottom =
      b && !b.hidden ? b.offsetHeight + 'px' : ''
  }
  const paint = () => {
    const b = d.querySelector('.s-consent') as HTMLElement | null,
      m = d.querySelector('main') as HTMLElement | null,
      f = b && b.contains(d.activeElement)
    if (b) b.hidden = !!c
    pad()
    // a closed prompt must not leave focus on nothing: it goes to the page, as after a swap
    if (f && c && m) {
      m.setAttribute('tabindex', '-1')
      m.focus({ preventScroll: true })
    }
  }
  const pick = (v: string, save?: number) => {
    c = v
    if (save)
      try {
        if (v) S.setItem(K, v)
        else S.removeItem(K)
      } catch {
        /* held for this document */
      }
    // vendors that already ran cannot be stopped: withdrawing consent loads the page again without them
    if (v == 'denied' && on) return w.location.reload()
    if (v == 'granted') run()
    paint()
  }
  pick(ok(c) ? c : '')
  d.addEventListener('culm:nav', paint)
  w.addEventListener('resize', pad)
  const F = d.fonts
  if (F && F.ready) F.ready.then(pad, () => 0)
  w.addEventListener('storage', (e: J) => {
    const a = e.storageArea
    if ((a && S && a != S) || (e.key != null && e.key != K)) return
    pick(ok(e.newValue) ? e.newValue : '')
  })
  // the prompt's own buttons, and a link to #culm-consent anywhere on the site: the visitor's way to change their mind
  d.addEventListener('click', (e: J) => {
    const t =
        e.target.closest &&
        e.target.closest('[data-culm-consent],a[href="#culm-consent"]'),
      v = t && t.getAttribute('data-culm-consent')
    if (!t) return
    if (v != null) return ok(v) && pick(v, 1)
    e.preventDefault()
    pick('', 1)
    const first = d.querySelector('.s-consent button') as HTMLElement | null
    if (first) first.focus()
  })
}
