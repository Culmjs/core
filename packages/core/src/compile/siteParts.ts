import { colourCode } from './codeColours.ts'
import { PAGE_MENU_BASE, pageMenu, pageMenuRules } from './pageMenus.ts'
import { SEARCH_SLOTS, searchRows } from './search.ts'
import {
  builtOrder,
  currentAttrs,
  firstRows,
  ghost,
  pageAttrs,
  plate,
  toolsApart,
  embed,
  finish,
  languageMenu,
  missing,
  onHover,
  siteForm,
  siteStarts,
  skips,
  startsHidden,
  startsOf,
} from './siteElements.ts'
import { sortKey } from '../data/sortKey.ts'
import { arrowRule } from './anchor.ts'
import { valueChoices } from '../document/choices.ts'
import { followIn } from '../document/follows.ts'
import { rowMarks } from './rows.ts'
import { fit, FIT_CSS, fitExact, wordsLater } from './fitExact.ts'
import { printedColours } from './motion.ts'
import { motionRefs } from './motionTracks.ts'
import { backdropFade, backdropFill, holdLayer } from './opening.ts'
import { sitePrint } from './sitePrint.ts'
import { siteIsland } from './islands.ts'
import { mathRun } from './math.ts'
import {
  anchored,
  appearPulses,
  editorWidths,
  scrollRules,
} from './siteStyleRules.ts'

/**
 * What only a site draws. A page and the editor's part of one pass it to `prepare`; a surface passes none, and the code they share
 * takes the type alone, so the client bundle leaves these files out.
 */
export const SITE_PARTS = {
  colourCode,
  PAGE_MENU_BASE,
  pageMenu,
  pageMenuRules,
  SEARCH_SLOTS,
  searchRows,
  sortKey,
  builtOrder,
  currentAttrs,
  firstRows,
  ghost,
  pageAttrs,
  plate,
  toolsApart,
  valueChoices,
  followIn,
  rowMarks,
  mathRun,
  fit,
  FIT_CSS,
  fitExact,
  wordsLater,
  motionRefs,
  printedColours,
  sitePrint,
  siteIsland,
  anchored,
  arrowRule,
  appearPulses,
  backdropFade,
  backdropFill,
  holdLayer,
  editorWidths,
  scrollRules,
  embed,
  finish,
  languageMenu,
  missing,
  onHover,
  siteForm,
  siteStarts,
  skips,
  startsHidden,
  startsOf,
}
export type SiteParts = typeof SITE_PARTS
