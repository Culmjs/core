import type { SiteDocument } from '../document/index.ts'
import { isUnder, LIST_ONLY, PAGE_MENUS } from '../document/pageMenus.ts'
import { isObj } from '../document/rules.ts'
import { add, choices, oneOf, type Ctx, type Tree } from './common.ts'

/** A menu's settings against its `which`, and whether the site has a page for a menu of `groups` or `next`. */
export function checkPageMenus(c: Ctx, trees: Tree[], doc: SiteDocument): void {
  for (const { w } of trees.flatMap(t => t.entries)) {
    if (w.kind !== 'menu' || !isObj(w.props)) continue
    const p = w.props
    const say = (message: string, key: string) =>
      add(c, w, message, `props.${key}`)
    const pages = p.which === 'groups' || p.which === 'next'
    if (p.levels !== undefined && p.which !== 'page')
      say('"levels" is for a menu of this page: set which to "page".', 'levels')
    if (p.under !== undefined && !pages)
      say('"under" is for a menu of "groups" or "next".', 'under')
    if (!oneOf(p.which, PAGE_MENUS)) continue
    for (const k of [
      ...LIST_ONLY,
      ...(p.which === 'next' ? ['as', 'drop', 'foldOn', 'toggle'] : []),
    ])
      if (p[k] !== undefined)
        say(
          `Its ${k} is not for a menu of ${choices([p.which])}: remove it.`,
          k,
        )
    // a page made from rows is not at its slug, and the pages made from it are below what stands before the first field
    if (
      pages &&
      !doc.pages.some(
        x => x.group !== undefined && x.on && isUnder(x.slug, p.under),
      )
    )
      say(
        p.under === undefined
          ? 'No page has a group: give the pages it is to list a group.'
          : `No page under ${choices([p.under].flat().map(String))} has a group.`,
        p.under === undefined ? 'which' : 'under',
      )
  }
}
