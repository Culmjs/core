import { checkApp, imageOriginProblems } from './app.ts'
import type { SiteChecks } from './common.ts'
import { checkComposedMotions, checkMotion } from './motion.ts'
import { checkComposedRows } from './rows.ts'
import { postNameProblems, toolProblems } from './tools.ts'

/** The site's own checks. Imported by the site's entry points only (`checkedSite`, `plan`, `checkedInput`), never on a surface's path. */
export const SITE: SiteChecks = {
  checkMotion,
  checkComposedMotions,
  checkComposedRows,
  toolProblems,
  postNameProblems,
  checkApp,
  imageOriginProblems,
}
