import { VENDORS, type VendorName } from '../document/vendors.ts'
import type { Analytics } from './beacon.ts'

/**
 * The vendor scripts a site opted into: the settings on the tag of `_culm/vendors.js` (`data-ga4`, `data-gtm`, `data-meta-pixel`, `data-fathom`,
 * `data-cloudflare`, each holding the ID), the names in table order, and the origins the policy gains. All empty when no vendor is named or the
 * opt-in is missing, so a site that did not ask is what it was. Site-only, like the beacon: a surface's client carries none of it.
 */
export function vendorsOf(a: Analytics | undefined): {
  attrs: Record<string, string>
  names: VendorName[]
  origins: {
    script: string[]
    connect: string[]
    img: string[]
    frame: string[]
  }
} {
  const attrs: Record<string, string> = {}
  const names: VendorName[] = []
  const origins = {
    script: [] as string[],
    connect: [] as string[],
    img: [] as string[],
    frame: [] as string[],
  }
  for (const name of Object.keys(VENDORS) as VendorName[]) {
    const id = a?.vendors?.[name]
    if (
      a?.widenPolicy !== true ||
      typeof id !== 'string' ||
      !new RegExp(VENDORS[name].re).test(id)
    )
      continue
    names.push(name)
    attrs['data-' + name.replace(/[A-Z]/g, c => '-' + c.toLowerCase())] = id
    for (const k of Object.keys(origins) as (keyof typeof origins)[])
      for (const o of VENDORS[name][k])
        if (!origins[k].includes(o)) origins[k].push(o)
  }
  return { attrs, names, origins }
}
