/**
 * The services whose page views Culm's own beacon (`_culm/beacon.js`) counts: no script of theirs is loaded, so the site's policy
 * keeps `script-src` to hashes and only `connect-src` opens, to the one origin each names. `api` is an origin (`https:`, or
 * `http://localhost[:port]` for a test) with nothing after it; Culm adds the service's own path.
 */
export type Analytics = {
  plausible?: { domain: string; api: string }
  umami?: { website: string; api: string; path: string }
}

/** The settings on the beacon's script tag, and the origins `connect-src` opens to; both empty when nothing here needs the beacon. */
export function beaconOf(a: Analytics | undefined): {
  attrs: Record<string, string>
  connect: string[]
} {
  const attrs: Record<string, string> = {}
  const connect: string[] = []
  if (a?.plausible) {
    attrs['data-plausible'] = a.plausible.domain
    attrs['data-plausible-api'] = `${a.plausible.api}/api/event`
    connect.push(a.plausible.api)
  }
  if (a?.umami) {
    attrs['data-umami'] = a.umami.website
    attrs['data-umami-api'] = a.umami.api + a.umami.path
    connect.push(a.umami.api)
  }
  return { attrs, connect }
}
