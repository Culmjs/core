import type { Node } from '../document/index.ts'
import { hiddenEverywhere } from '../document/names.ts'
import { groupedPages } from '../document/pageMenus.ts'
import { ANCHOR_RE, isHeading, oneSpelling } from '../document/sections.ts'
import { orderedChildren } from '../document/tree.ts'
import type { WordRun } from '../document/whenProps.ts'
import { el, labelOf, type Build, type Inner } from './elementsBase.ts'
import type { HtmlNode } from './html.ts'
import { href } from './links.ts'

type Heading = { level: number; id: string; words: string }
/** The headings of a drawn page that have an address, in order. One in a tab the page does not show at first is among them; one in a dialog or a popover, or in the row a live list copies, is not. */
function headings(root: Node, levels: readonly number[]): Heading[] {
  const out: Heading[] = []
  const visit = (w: Node) => {
    if (hiddenEverywhere(w) || w.props?.layer !== undefined) return
    const p = w.props ?? {}
    if (
      w.kind === 'text' &&
      isHeading(p.level) &&
      typeof p.anchor === 'string' &&
      ANCHOR_RE.test(oneSpelling(p.anchor))
    ) {
      const level = Number((p.level as string)[1])
      const words = ((Array.isArray(p.runs) ? p.runs : []) as WordRun[])
        // its own words, not those of a `when` entry
        .filter(r => !r?.w)
        .map(r => (r?.br ? ' ' : (r?.text ?? '')))
        .join('')
        .trim()
      if (levels.includes(level) && words)
        out.push({ level, id: oneSpelling(p.anchor), words })
    }
    for (const k of orderedChildren(w))
      if (!(w.live && w.repeat && k === w.children!.at(-1))) visit(k)
  }
  visit(root)
  return out
}

/** Links to the headings, each deeper one in a list inside the entry above it. */
function nested(list: Heading[], link: (h: Heading) => HtmlNode): HtmlNode {
  const top = el('ul', {}, [])
  // the open lists, from the outside in, each with the level of its entries
  const open: { level: number; ul: HtmlNode }[] = []
  for (const h of list) {
    while (open.length > 1 && open.at(-2)!.level >= h.level) open.pop()
    const at = open.at(-1)
    // the first entry was a deeper one: those after it stand beside it
    if (at && at.level > h.level) at.level = h.level
    if (!at) open.push({ level: h.level, ul: top })
    else if (at.level < h.level) {
      const ul = el('ul', {}, [])
      ;(at.ul.children!.at(-1) as HtmlNode).children!.push(ul)
      open.push({ level: h.level, ul })
    }
    open.at(-1)!.ul.children!.push(el('li', {}, [link(h)]))
  }
  return top
}

/** The `nav` of a menu with `which` as `groups`, `next` or `page`: its contents and its name, or null when there is nothing to list. */
export function pageMenu(
  p: Build['p'],
  ctx: Inner,
): { items: HtmlNode[]; name: string } | null {
  const { doc, links, mode } = ctx
  const live = mode === 'live'
  if (p.which === 'page') {
    const levels = Array.isArray(p.levels) ? (p.levels as number[]) : [2, 3]
    const list = ctx.pageTree ? headings(ctx.pageTree, levels) : []
    if (!list.length) return null
    return {
      items: [
        nested(list, h =>
          // `data-read`: the script of `current: "auto"` says which part is being read
          el('a', live ? { href: `#${h.id}`, 'data-read': true } : {}, [
            h.words,
          ]),
        ),
      ],
      name: labelOf(ctx, 'onThisPage'),
    }
  }
  const groups = groupedPages(doc, p.under, ctx.lang).flatMap(g => {
    const pages = g.pages.flatMap(pg => {
      const to = href({ page: pg.slug }, doc, links)
      return to === undefined ? [] : [{ pg, to }]
    })
    return pages.length ? [{ group: g.group, pages }] : []
  })
  if (p.which === 'groups')
    return groups.length
      ? {
          items: groups.map(g =>
            el('div', {}, [
              el('p', {}, [g.group]),
              el(
                'ul',
                {},
                g.pages.map(({ pg, to }) =>
                  el('li', {}, [
                    el(
                      'a',
                      {
                        href: live ? to : undefined,
                        'aria-current':
                          pg.id === ctx.current ? 'page' : undefined,
                      },
                      [pg.navLabel ?? pg.title],
                    ),
                  ]),
                ),
              ),
            ]),
          ),
          name: labelOf(ctx, 'pages'),
        }
      : null
  const all = groups.flatMap(g => g.pages)
  const at = all.findIndex(x => x.pg.id === ctx.current)
  if (at < 0) return null
  const items = (
    [
      ['prev', 'previous', all[at - 1]],
      ['next', 'next', all[at + 1]],
    ] as const
  ).flatMap(([rel, label, x]) =>
    x
      ? [
          el('a', { href: live ? x.to : undefined, rel }, [
            el('span', {}, [labelOf(ctx, label)]),
            // a space for a reader that joins the two
            ' ',
            x.pg.navLabel ?? x.pg.title,
          ]),
        ]
      : [],
  )
  return items.length
    ? { items, name: `${labelOf(ctx, 'previous')}, ${labelOf(ctx, 'next')}` }
    : null
}

/** What the three menus are drawn with, before the block's own style. */
export const PAGE_MENU_BASE: Record<string, string> = {
  groups: 'flex-direction:column;flex-wrap:nowrap',
  page: 'flex-direction:column;flex-wrap:nowrap',
  next: 'justify-content:space-between',
}
/** Their rules for the class of the block. */
export const pageMenuRules = (which: string, rtl: boolean) => (cls: string) => {
  if (which !== 'next')
    return (
      `.${cls} ul{display:grid;gap:.5em;margin:0;padding:0;list-style:none}` +
      (which === 'groups'
        ? `.${cls} p{margin:0 0 .5em;font-weight:600}`
        : `.${cls} ul ul{margin-top:.5em;padding-inline-start:1em}`)
    )
  // the arrow is drawn, not read, and points the way the page is read
  const arrow = (rel: string, side: string, c: string) =>
    `.${cls} [rel=${rel}] span::${side}{content:"${c}";content:"${c}" / ""}`
  const [back, on] = rtl
    ? ['\\2192\\a0', '\\a0\\2190']
    : ['\\2190\\a0', '\\a0\\2192']
  return (
    `.${cls} a{display:grid;gap:.2em}.${cls} span{font-size:.85em}.${cls} [rel=next]{margin-inline-start:auto;text-align:end}` +
    arrow('prev', 'before', back) +
    arrow('next', 'after', on)
  )
}
