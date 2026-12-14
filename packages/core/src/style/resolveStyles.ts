import type { Look, SiteStyles } from '../document/index.ts'
import { lookStylesOk } from './look.ts'

type Named = { id: string }
// a site list that skipped validation (not an array, or with a null entry) is left as it is, as with no plug-in: the validator says why
const withExtra = <T extends Named>(own: T[], more: T[]): T[] => {
  if (!Array.isArray(own)) return own
  const have = new Set(own.map(x => (x as Partial<T> | null)?.id))
  const extra = more.filter(x => !have.has(x.id))
  return extra.length ? [...own, ...extra] : own
}

/**
 * The styles a page resolves against. For one id the site's entry wins, then the look's, then the plug-in's; ids only the site has keep
 * their order and the plug-in's follow. The look only sets the value of an id a plug-in declares (it has no names to add entries with),
 * and its colour pair replaces the plug-in's whole, so a plug-in's dark value never lingers under a look's light one.
 * A site no plug-in adds to comes back as it is.
 */
export function resolveStyles(
  site: SiteStyles,
  look: Look,
  plugin: Pick<SiteStyles, 'colors' | 'shadows'>,
): SiteStyles {
  // a look whose styles fail the shape check adds nothing, so a stored value that skipped validation is never written
  const st = lookStylesOk(look.styles) ? look.styles : undefined
  const lc = st?.colors,
    ls = st?.shadows
  const colors = withExtra(
    site.colors,
    lc
      ? plugin.colors.map(c => {
          const v = lc.find(x => x.id === c.id)
          return v
            ? {
                id: c.id,
                name: c.name,
                value: v.value,
                ...(v.darkValue === undefined
                  ? {}
                  : { darkValue: v.darkValue }),
              }
            : c
        })
      : plugin.colors,
  )
  const shadows = withExtra(
    site.shadows,
    ls
      ? plugin.shadows.map(s => {
          const v = ls.find(x => x.id === s.id)
          return v ? { ...s, value: v.value } : s
        })
      : plugin.shadows,
  )
  return colors === site.colors && shadows === site.shadows
    ? site
    : { ...site, colors, shadows }
}
