import { KINDS } from '../document/kinds.ts'
import { declsOf } from '../document/layers.ts'
import { isObj } from '../document/rules.ts'
import type { Node, SiteDocument } from '../document/index.ts'
import { visibleText } from '../validate/required.ts'
import { sameText } from './plan.ts'

/** Whether two objects have the same keys, in one order, and hold the same values but for `but`, which both have. */
const sameBut = (a: object, b: object, but: string) => {
  const keys = Object.keys(a)
  const now = Object.keys(b)
  return (
    keys.length === now.length &&
    keys.includes(but) &&
    keys.every(
      (k, i) =>
        k === now[i] &&
        (k === but ||
          sameText(
            (a as Record<string, unknown>)[k],
            (b as Record<string, unknown>)[k],
          )),
    )
  )
}

/** The words of a text that is one run with nothing else on it. */
const oneRun = (w: Node): string | undefined => {
  const runs: unknown = w.props?.runs
  if (!Array.isArray(runs) || runs.length !== 1) return undefined
  const run: unknown = runs[0]
  return isObj(run) &&
    Object.keys(run).length === 1 &&
    typeof run.text === 'string'
    ? run.text
    : undefined
}

/**
 * The words of one plain text of a surface, when nothing else differs between `was`, which was checked and drawn, and `now`, made from it by
 * operations. A check or a compile of a surface asks of such words only how long they are and whether there are any to see, both held here,
 * and how `fitWidth`, `dropCap` and `hangQuotes` dress them, which are left out: so `now` passes and draws as `was` did, but for the words.
 * Plug-in rules and kinds are functions that may read them: the caller asks about those. Code that reads a text's words for anything more
 * belongs here too (words.spec.ts of the surface compares the two ways).
 */
export function reworded(
  was: SiteDocument,
  now: SiteDocument,
): { id: string; from: string; to: string } | undefined {
  if (!sameBut(was, now, 'pages') || now.pages.length !== 1) return undefined
  const [page, next] = [was.pages[0]!, now.pages[0]!]
  if (!sameBut(page, next, 'root')) return undefined
  let [a, b] = [page.root, next.root]
  while (a.children && b.children && sameBut(a, b, 'children')) {
    const kids = a.children
    const other = b.children.filter((c, i) => c !== kids[i])
    if (kids.length !== b.children.length || other.length !== 1)
      return undefined
    a = kids[b.children.indexOf(other[0]!)]!
    b = other[0]!
  }
  if (
    b.kind !== 'text' ||
    !sameBut(a, b, 'props') ||
    !sameBut(a.props!, b.props!, 'runs')
  )
    return undefined
  const [from, to] = [oneRun(a), oneRun(b)]
  return from !== undefined &&
    to !== undefined &&
    visibleText(from) &&
    visibleText(to) &&
    to.length <= KINDS.text.props.runs!.maxLength! &&
    !declsOf(b.style).some(d => d.fitWidth || d.dropCap || d.hangQuotes)
    ? { id: b.id, from, to }
    : undefined
}
