import type { Node } from '../document/index.ts'
import { walk } from '../document/tree.ts'
import { byteLength } from './budgets.ts'
import { ruleList } from './shareRules.ts'

/** @internal Off writes the text as it came: a test compares the two. */
export const shortening = { on: true }

const LIVE = ':where(.s-site--live) '
/** A transition written by its four longhands, one time and one curve for every property. */
const TRANSITION =
  /transition-property:([^;{}]+);transition-duration:(\d+ms);transition-timing-function:([a-z-]+|cubic-bezier\([^()]*\)|steps\([^()]*\)|linear\([^()]*\));transition-delay:(\d+ms)(?=;|$)/g
const FONT = /font-family:((?!var\(|inherit)[^;{}]+)(?=[;}])/g

/** The parts of a selector list, split at its own commas. */
function selectors(head: string): string[] {
  const out: string[] = []
  let depth = 0
  let from = 0
  for (let i = 0; i < head.length; i++) {
    const ch = head[i]
    if (ch === '\\') i++
    else if (ch === '(' || ch === '[') depth++
    else if (ch === ')' || ch === ']') depth--
    else if (ch === ',' && !depth) {
      out.push(head.slice(from, i))
      from = i + 1
    }
  }
  return [...out, head.slice(from)]
}

/** Each style rule of the text, also inside at-rules, as `write` gives it back; an at-rule left empty goes. */
function eachRule(
  css: string,
  write: (head: string, body: string) => string,
): string {
  return ruleList(css)
    .map(({ head, body }) => {
      if (!body.includes('{')) return write(head, body)
      const inner = eachRule(body, write)
      return inner && `${head}{${inner}}`
    })
    .join('')
}

const classesOf = (head: string) => head.match(/\.[A-Za-z][\w-]*/g) ?? []

function shortTransitions(css: string): string {
  // the shorthand resets `transition-behavior`, so an element that has one keeps the longhands in every rule that may reach it
  const holds = new Set<string>()
  let everywhere = false
  if (css.includes('transition-behavior'))
    eachRule(css, (head, body) => {
      if (body.includes('transition-behavior')) {
        const own = classesOf(head)
        everywhere ||= !own.length
        for (const c of own) holds.add(c)
      }
      return ''
    })
  if (everywhere) return css
  return eachRule(css, (head, body) => {
    const long = `${head}{${body}}`
    if (!body.includes('transition-delay:')) return long
    const own = classesOf(head)
    if (holds.size && (!own.length || own.some(c => holds.has(c)))) return long
    return `${head}{${body.replace(
      TRANSITION,
      (_, what: string, ms, curve, delay) => {
        const how = [
          ms,
          ...(curve === 'ease' ? [] : [curve]),
          ...(delay === '0ms' ? [] : [delay]),
        ].join(' ')
        return what.includes(',')
          ? `transition:${how};transition-property:${what}`
          : `transition:${what} ${how}`
      },
    )}}`
  })
}

/**
 * The CSS of a published page in fewer bytes, with every value a browser computes from it unchanged.
 * - A width rule needs no `.s-site--live` before it: that is for the editor, and every page written here has the class.
 * - A transition of one time and curve is written with the shorthand.
 * - `scheme` is the one the site is written with, given when nothing on the page can change it: the rules for the others go.
 * - A font list used three times or more is named once.
 */
export function shortCss(css: string, scheme?: 'light' | 'dark' | 'auto') {
  if (!shortening.on) return css
  let out = css.replaceAll(LIVE, '')
  out = shortTransitions(out)
  if (scheme) {
    const never =
      scheme === 'auto'
        ? /\.s-scheme-(dark|light)/
        : new RegExp(`\\.s-scheme-(?!${scheme})`)
    out = eachRule(out, (head, body) => {
      if (!never.test(head)) return `${head}{${body}}`
      const left = selectors(head).filter(s => !never.test(s))
      return left.length ? `${left.join(',')}{${body}}` : ''
    })
  }
  const uses = new Map<string, number>()
  for (const [, list] of out.matchAll(FONT))
    uses.set(list!, (uses.get(list!) ?? 0) + 1)
  const names = new Map<string, string>()
  for (const [list, n] of uses)
    if (n > 2 && list.length > 12) names.set(list, `--s-f${names.size}`)
  if (!names.size) return out
  return (
    `.s-site{${[...names].map(([list, name]) => `${name}:${list}`).join(';')}}` +
    out.replace(FONT, (whole, list: string) =>
      names.has(list) ? `font-family:var(${names.get(list)})` : whole,
    )
  )
}

/** The three blocks whose own rules take the most bytes, as words for a refusal. A rule several blocks share counts for the first. */
export function heaviest(
  css: string,
  [root, ...shell]: Node[],
  classOf: ReadonlyMap<string, string>,
): string {
  // the page's sections: past a block that holds everything
  let top = root!
  while (top.children?.length === 1) top = top.children[0]!
  const blocks = [...(top.children?.length ? top.children : [top]), ...shell]
  const owner = new Map<string, Node>()
  const part = new Map<string, string[]>()
  for (const [key, cls] of classOf) {
    const id = key.split(':')[0]!
    part.set(id, [...(part.get(id) ?? []), `.${cls}`])
  }
  for (const b of blocks)
    walk(b, w => {
      for (const c of part.get(w.id) ?? []) if (!owner.has(c)) owner.set(c, b)
    })
  const bytes = new Map<Node, number>()
  eachRule(css, (head, body) => {
    const by = classesOf(head)
      .map(c => owner.get(c))
      .find(b => b)
    if (by) bytes.set(by, (bytes.get(by) ?? 0) + byteLength(head + body) + 2)
    return ''
  })
  const most = [...bytes].sort((a, b) => b[1] - a[1]).slice(0, 3)
  if (!most.length) return ''
  const said = most.map(([b, n]) => `"${(b.name || b.id).slice(0, 40)}" (${n})`)
  const last = said.pop()
  return ` The most is from ${said.length ? `${said.join(', ')} and ` : ''}${last}. Blocks with the same style share their rules.`
}
