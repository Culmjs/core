import type { Node, SiteDocument } from '../document/index.ts'
import { changesChrome, langOf } from '../document/languages.ts'
import { ANCHOR_RE, isHeading, oneSpelling } from '../document/sections.ts'
import { addComposed, type Ctx, type Tree } from './common.ts'

const SHAPE =
  'Its anchor must be 1 to 64 lower-case letters, digits and single dashes, such as "old-history", and not "top", "main" or a word that starts with "w-" or "culm-".'

/** A heading's `anchor`, judged on each page as it is drawn, with the header and the footer: it is an address, so it names one place there. */
export function checkHeadingAnchors(
  c: Ctx,
  trees: Tree[],
  composed: (t: Tree) => { tree: Node; over: boolean },
  doc: SiteDocument,
): void {
  // a page whose language changes the header is judged with the header of that language, by `languageProblems`
  const changed = (doc.languages ?? []).filter(changesChrome)
  const later = new Set(
    doc.pages
      .filter(p => changed.some(l => l.code === langOf(doc, p)))
      .map(p => p.id),
  )
  const read = (t: Tree | undefined) => {
    const found: { t: Tree; tree: Node; w: Node; repeats: boolean }[] = []
    const ids = new Set<string>()
    if (!t) return { found, ids }
    const { tree, over } = composed(t)
    const visit = (w: Node, repeats: boolean) => {
      const inRow = repeats || w.repeat !== undefined
      ids.add(w.id)
      if (w.props?.anchor !== undefined)
        found.push({ t, tree, w, repeats: inRow })
      for (const k of w.children ?? []) visit(k, inRow)
    }
    if (!over) visit(tree, false)
    return { found, ids }
  }
  const strips = [read(c.header), read(c.footer)]
  const told = new Set<string>()
  for (const t of trees) {
    if (t.comp || t === c.header || t === c.footer || later.has(t.page!))
      continue
    const all = [...strips, read(t)]
    const first = new Map<string, Node>()
    for (const { t, tree, w, repeats } of all.flatMap(x => x.found)) {
      const authored = new Map(t.entries.map(e => [e.w.id, e.w]))
      const say = (message: string) => {
        const key = `${w.id} ${message}`
        if (told.has(key)) return
        told.add(key)
        addComposed(c, t, authored, tree, w, message, 'props.anchor')
      }
      const given = w.props!.anchor
      const anchor = typeof given === 'string' ? oneSpelling(given) : given
      if (typeof anchor !== 'string' || !ANCHOR_RE.test(anchor)) say(SHAPE)
      else if (!isHeading(w.props!.level))
        say('Only a heading (level h1 to h6) has an anchor.')
      else if (repeats)
        say('It is inside a repeating node, so its anchor would repeat.')
      else if (first.has(anchor))
        say(
          `"${first.get(anchor)!.id}" has the anchor "${anchor}" on this page already, and an anchor names one place.`,
        )
      else if (anchor !== w.id && all.some(x => x.ids.has(anchor)))
        say(
          `A block on this page has the id "${anchor}", so a link to #${anchor} would mean two places. Choose another anchor.`,
        )
      else first.set(anchor, w)
    }
  }
}
