import type { Look, SiteStyles } from '../document/index.ts'

type Named = { id: string }
const withExtra = <T extends Named>(own: T[], more: T[]): T[] => {
  const have = new Set(own.map(x => x.id))
  const extra = more.filter(x => !have.has(x.id))
  return extra.length ? [...own, ...extra] : own
}

/**
 * The styles a page resolves against. For one id the site's entry wins, then the look's, then the plug-in's; ids only the site has keep
 * their order and the plug-in's follow. A site no plug-in adds to comes back as it is. The look adds no entries yet.
 */
export function resolveStyles(
  site: SiteStyles,
  _look: Look,
  plugin: Pick<SiteStyles, 'colors' | 'shadows'>,
): SiteStyles {
  const colors = withExtra(site.colors, plugin.colors)
  const shadows = withExtra(site.shadows, plugin.shadows)
  return colors === site.colors && shadows === site.shadows
    ? site
    : { ...site, colors, shadows }
}
