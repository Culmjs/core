import type { SiteChecks } from './common.ts'

/** The site's own checks. Imported by the site's entry points only (`checkedSite`, `plan`, `checkedInput`), never on a surface's path. */
export const SITE: SiteChecks = {}
