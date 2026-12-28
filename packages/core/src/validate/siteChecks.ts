import { checkAnchor } from './anchors.ts'
import { checkApp, imageOriginProblems } from './app.ts'
import { checkBarOff } from './disabled.ts'
import {
  checkClosedby,
  checkComposedDialogs,
  checkDialogName,
  checkRawDialog,
} from './dialogs.ts'
import type { SiteChecks } from './common.ts'
import { checkHeadingAnchors } from './headingAnchors.ts'
import { checkPageMenus } from './pageMenus.ts'
import { checkSearch } from './search.ts'
import { checkComposedMotions, checkMotion, linkedHover } from './motion.ts'
import { checkComposedRows, own, ownerOf } from './rows.ts'
import { postNameProblems, toolProblems } from './tools.ts'

/** The site's own checks. Imported by the site's entry points only (`checkedSite`, `plan`, `checkedInput`), never on a surface's path. */
export const SITE: SiteChecks = {
  checkMotion,
  checkComposedMotions,
  checkComposedRows,
  own,
  ownerOf,
  toolProblems,
  postNameProblems,
  checkApp,
  imageOriginProblems,
  checkAnchor,
  checkClosedby,
  checkDialogName,
  checkRawDialog,
  checkComposedDialogs,
  linkedHover,
  checkBarOff,
  checkHeadingAnchors,
  checkPageMenus,
  checkSearch,
}
