import { MATH_ATTRS, MATH_TAG, MATH_TAGS, mathOk } from '../validate/tree.ts'
import { el, type Attrs } from './elementsBase.ts'
import { type HtmlNode } from './html.ts'

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
}

/** Text with its character references resolved (the writer escapes it again), or null for a reference it does not know. */
function decode(s: string): string | null {
  let ok = true
  const out = s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (_, e: string) => {
    const code =
      e[0] === '#'
        ? e[1] === 'x' || e[1] === 'X'
          ? parseInt(e.slice(2), 16)
          : parseInt(e.slice(1), 10)
        : NaN
    const bad =
      e[0] === '#'
        ? !(code >= 1 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff))
        : !Object.hasOwn(ENTITIES, e)
    if (bad) ok = false
    return bad ? '' : e[0] === '#' ? String.fromCodePoint(code) : ENTITIES[e]
  })
  return ok ? out : null
}

/**
 * MathML from temml that `mathOk` passed, as elements. Every `<` opens a tag from the same allow-list, so nothing else can appear;
 * tags that do not nest, or a character reference outside the five and the numeric ones, write nothing.
 */
export function parseMath(src: string): HtmlNode[] | null {
  const root: HtmlNode = { tag: 'math-root', children: [] }
  const open: HtmlNode[] = [root]
  const top = () => open[open.length - 1].children!
  for (let i = 0; i < src.length;) {
    const lt = src.indexOf('<', i)
    const chunk = src.slice(i, lt < 0 ? undefined : lt)
    if (chunk) {
      const t = decode(chunk)
      if (t === null) return null
      top().push(t)
    }
    if (lt < 0) break
    const m = MATH_TAG.exec(src.slice(lt, lt + 2000))
    if (!m || !MATH_TAGS.has(m[2])) return null
    i = lt + m[0].length
    if (m[1]) {
      if (open.pop()?.tag !== m[2] || !open.length) return null
      continue
    }
    const attrs: Attrs = {}
    for (const a of m[3].matchAll(/([A-Za-z]+)=(?:"([^"<>]*)"|'([^'<>]*)')/g)) {
      const v = decode(a[2] ?? a[3])
      if (v === null || !MATH_ATTRS.has(a[1])) return null
      attrs[a[1]] = v
    }
    const e: HtmlNode = { tag: m[2], attrs, children: [] }
    top().push(e)
    if (!m[4]) open.push(e)
  }
  return open.length === 1 ? (root.children as HtmlNode[]) : null
}

/** A run of maths, or null when it is not plain MathML. */
export function mathRun(src: string): HtmlNode | null {
  const m = mathOk(src) ? parseMath(src) : null
  return m && el('span', {}, m)
}
