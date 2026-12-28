import { colourCode } from './codeColours.ts'
import { PAGE_MENU_BASE, pageMenu, pageMenuRules } from './pageMenus.ts'
import { SEARCH_SLOTS, searchAttr, searchRows } from './search.ts'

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
  searchAttr,
  searchRows,
}
export type SiteParts = typeof SITE_PARTS
