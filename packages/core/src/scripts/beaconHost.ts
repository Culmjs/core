// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the window carries the test seam, which no type names
type J = any

/**
 * The page-view beacon. It ships as `(hostBeacon)(document,window)` minified by `npm run gen:scripts`, as a file of its own
 * (`_culm/beacon.js`, with an integrity hash), on every page of a site whose `culm.json` names Plausible or Umami. Its settings are
 * `data-` attributes on its own `<script>` tag, so no inline script text is needed: `data-plausible` (the domain) and
 * `data-plausible-api` (the full address of Plausible's event endpoint), `data-umami` (the website ID) and `data-umami-api` (the
 * full address of Umami's collect endpoint). It sends one page view when it loads and one on each `culm:nav` that the navigation
 * script dispatches on `document` after a swap (a click, back or forward), when the new page's address and title are in place.
 * Each is one `fetch` with `keepalive`; no cookie, storage or identifier is read or written. On `localhost`, `127.0.0.1`, `[::1]` and
 * `*.localhost` it does nothing, unless a test has set `window.__culmBeaconLocal`: that property is the one seam, and no page sets it.
 * A refused or failed request is dropped. Keep it plain: the minified text must stay at its `beaconScript` ceiling.
 */
export function hostBeacon(d: Document, w: Window & typeof globalThis): void {
  const L = w.location,
    s = d.currentScript!,
    a = (k: string) => s.getAttribute('data-' + k),
    send = (to: string | null, type: string, body: object) =>
      to &&
      w
        .fetch(to, {
          method: 'POST',
          keepalive: true,
          headers: { 'content-type': type },
          body: JSON.stringify(body),
        })
        .catch(() => 0)
  if (
    /^(127\.0\.0\.1|\[::1\]|(.+\.)?localhost)$/.test(L.hostname) &&
    !(w as J).__culmBeaconLocal
  )
    return
  let from = d.referrer
  const view = () => {
    const path = L.pathname + L.search
    send(a('plausible-api'), 'text/plain', {
      name: 'pageview',
      url: L.origin + path,
      domain: a('plausible'),
      referrer: from,
    })
    send(a('umami-api'), 'application/json', {
      type: 'event',
      payload: {
        hostname: L.hostname,
        language: w.navigator.language,
        referrer: from,
        screen: w.screen.width + 'x' + w.screen.height,
        title: d.title,
        url: path,
        website: a('umami'),
      },
    })
    from = L.href
  }
  view()
  d.addEventListener('culm:nav', view)
}
