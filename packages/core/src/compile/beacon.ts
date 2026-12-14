import type { VendorName } from '../document/vendors.ts'

/**
 * The services whose page views Culm's own beacon (`_culm/beacon.js`) counts: no script of theirs is loaded, so the site's policy
 * keeps `script-src` to hashes and only `connect-src` opens, to the one origin each names. `api` is an origin (`https:`, or
 * `http://localhost[:port]` for a test) with nothing after it; Culm adds the service's own path.
 */
export type Analytics = {
  plausible?: { domain: string; api: string }
  umami?: { website: string; api: string; path: string }
  /**
   * The vendor scripts of core's `VENDORS` table, each by the ID its owner gave. Unlike the services above, a vendor's own script is loaded from its
   * host, so `script-src` lists that host beside the hashes and Culm's claim that every script is listed by hash no longer holds: `widenPolicy` must be
   * `true`, or the compile is refused.
   */
  vendors?: Partial<Record<VendorName, string>>
  /** The person's explicit opt-in to what `vendors` widens. */
  widenPolicy?: true
  /**
   * What the page does before a vendor script loads: `"ask"` (the default when `vendors` names any) writes Culm's cookie prompt and loads the vendors
   * only after the visitor accepts; `"none"` loads them at once. Plausible and Umami never wait.
   */
  consent?: 'ask' | 'none'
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
