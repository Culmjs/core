// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the window carries the test seam, which no type names
type J = any

/**
 * The page-view beacon. It ships as `(hostBeacon)(document,window)` minified by `npm run gen:scripts`, as a file of its own
 * (`_culm/beacon.js`, with an integrity hash), on every page of a site whose `culm.json` names Plausible or Umami. Its settings are
 * `data-` attributes on its own `<script>` tag, so no inline script text is needed: `data-plausible` (the domain) and
 * `data-plausible-api` (the full address of Plausible's event endpoint), `data-umami` (the website ID) and `data-umami-api` (the
 * full address of Umami's collect endpoint). It sends one page view when it loads (its referrer without any `#fragment`) and one on each `culm:nav` that the navigation
 * script dispatches on `document` after a swap (a click, back or forward), when the new page's address and title are in place.
 * Each is one `fetch` with `keepalive` and `credentials: 'omit'`; no cookie, storage or identifier is read or written. On an empty hostname (`file://`),
 * `localhost`, `*.localhost`, `0.0.0.0`, `127.x` and `::1` / `[::1]` it does nothing, unless a test has set `window.__culmBeaconLocal`: that property is
 * the one seam, and no page sets it. A refused or failed request is dropped. Keep it plain: the script is sent on every page of a site that counts page views.
 */
export function hostBeacon(d: Document, w: Window & typeof globalThis): void {
  const L = w.location,
    h = L.hostname,
    s = d.currentScript!,
    a = (k: string) => s.getAttribute('data-' + k),
    send = (to: string | null, type: string, body: object) =>
      to &&
      w
        .fetch(to, {
          method: 'POST',
          keepalive: true,
          credentials: 'omit',
          headers: { 'content-type': type },
          body: JSON.stringify(body),
        })
        .catch(() => 0)
  if (
    /^(|0\.0\.0\.0|127(\.\d+){3}|\[?::1\]?|(.+\.)?localhost)$/.test(h) &&
    !(w as J).__culmBeaconLocal
  )
    return
  let from = d.referrer.split('#')[0]
  const view = () => {
    const path = L.pathname + L.search,
      url = L.origin + path
    send(a('plausible-api'), 'text/plain', {
      name: 'pageview',
      url,
      domain: a('plausible'),
      referrer: from,
    })
    send(a('umami-api'), 'application/json', {
      type: 'event',
      payload: {
        hostname: h,
        language: w.navigator.language,
        referrer: from,
        screen: w.screen.width + 'x' + w.screen.height,
        title: d.title,
        url: path,
        website: a('umami'),
      },
    })
    from = url
  }
  view()
  d.addEventListener('culm:nav', view)
}
