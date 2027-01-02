import { hasSignIn } from '../document/app.ts'
import { languageProblems } from './languages.ts'
import { checkAnchor, checkArrow } from './anchors.ts'
import { checkApp, imageOriginProblems, siteActionProblems } from './app.ts'
import { conditionedRequired } from './conditioned.ts'
import { checkBarOff } from './disabled.ts'
import {
  checkClosedby,
  checkComposedDialogs,
  checkDialogName,
  checkRawDialog,
} from './dialogs.ts'
import type { SiteChecks } from './common.ts'
import { checkComposedLayers, checkSheet } from './composedLayers.ts'
import { checkComposedStarts } from './consent.ts'
import { checkFileField } from './fileField.ts'
import { checkFollows } from './follows.ts'
import { checkHeadingAnchors } from './headingAnchors.ts'
import { nestedForms } from './nestedForms.ts'
import { checkPageMenus } from './pageMenus.ts'
import { checkRangeHandles } from './rangeHandles.ts'
import { checkSearch } from './search.ts'
import {
  checkComposedMotions,
  checkMotion,
  linkedHover,
  withEffects,
} from './motion.ts'
import { checkComposedRows, own, ownerOf } from './rows.ts'
import { allProblems } from './all.ts'
import { checkedRegistrations } from './gpu.ts'
import { checkTools } from './tools.ts'

/** The site's own checks. Imported by the site's entry points only (`checkedSite`, `plan`, `checkedInput`), never on a surface's path. */
export const SITE: SiteChecks = {
  checkMotion,
  checkComposedMotions,
  checkComposedRows,
  checkComposedLayers,
  checkSheet,
  own,
  ownerOf,
  hasSignIn,
  checkTools,
  withEffects,
  checkedRegistrations,
  allProblems,
  checkApp,
  imageOriginProblems,
  siteActionProblems,
  nestedForms,
  conditionedRequired,
  checkAnchor,
  checkArrow,
  checkClosedby,
  checkDialogName,
  checkRawDialog,
  checkComposedDialogs,
  linkedHover,
  checkBarOff,
  checkRangeHandles,
  checkFileField,
  checkHeadingAnchors,
  languageProblems,
  checkPageMenus,
  checkSearch,
  checkFollows,
  checkComposedStarts,
}
