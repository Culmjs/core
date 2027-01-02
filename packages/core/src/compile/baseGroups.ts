import type { BaseGroup, BasePart } from '../style/baseCss.ts'
import type { HtmlNode } from './html.ts'

// `:where(.s-pattern)` is in the pattern group but triggers only on `data-s-pattern`, never on the class, since core has no emitter of that class.
const CLASS_GROUPS: Record<string, BaseGroup> = {
  's-embed': 'embed',
  's-embed-go': 'embed',
  's-placeholder': 'placeholder',
  's-mk-none': 'marker',
  's-mk-end': 'marker',
  's-trap': 'form',
  's-many': 'handles',
  's-hint': 'help',
  's-to': 'help',
  's-error': 'help',
  's-skip': 'skip',
  's-code': 'code',
  's-lb': 'label',
  's-a': 'link',
  's-pic': 'picture',
  's-pic-w': 'picture',
  's-two': 'two',
}

// what a script's text shows of the elements it makes; Culm's own classes are written by Culm only, so no script needs those groups
const MADE: readonly (readonly [BaseGroup, RegExp])[] = [
  ['layer', /<dialog\b|["'`]dialog["'`]|showModal|popover/i],
  ['form', /<form\b|["'`]form["'`]/i],
  ['table', /<(th|caption)\b|["'`](th|caption)["'`]/i],
  ['quote', /<blockquote\b|["'`]blockquote["'`]/i],
]
/** The base rule groups of the elements a script makes, as far as its text shows. */
export const scriptGroups = (text: string): BaseGroup[] =>
  MADE.flatMap(([group, made]) => (made.test(text) ? [group] : []))

/** The base rule groups the markup uses: a page writes the rules of these and no others. A `template` is walked as the elements it holds, since a script copies them into the page. */
export function baseGroups(tree: HtmlNode | HtmlNode[]): Set<BaseGroup> {
  const used = new Set<BaseGroup>()
  const walk = (n: HtmlNode | string): void => {
    if (typeof n === 'string' || n.raw) return
    const { tag, attrs } = n
    if (attrs?.['data-s-pattern'] !== undefined) used.add('pattern')
    if (attrs?.['data-cal'] !== undefined) used.add('calendar')
    if (attrs?.type === 'file') used.add('file')
    if (attrs?.['data-read'] !== undefined) used.add('read')
    if (tag === 'dialog' || attrs?.popover !== undefined) used.add('layer')
    if (tag === 'form') used.add('form')
    if (tag === 'th' || tag === 'caption') used.add('table')
    if (tag === 'blockquote') used.add('quote')
    if (typeof attrs?.class === 'string')
      for (const c of attrs.class.split(/\s+/)) {
        const g = Object.hasOwn(CLASS_GROUPS, c) ? CLASS_GROUPS[c] : undefined
        if (g) used.add(g)
      }
    n.children?.forEach(walk)
  }
  ;[tree].flat().forEach(walk)
  return used
}

const TAG_PARTS: Record<string, BasePart> = {
  a: 'link',
  img: 'media',
  video: 'media',
  header: 'nav',
  nav: 'nav',
  button: 'button',
  input: 'input',
  select: 'input',
  textarea: 'input',
}

/** What the elements of a surface need of the rules that every page writes. */
export function baseParts(tree: HtmlNode): Set<BasePart> {
  const used = new Set<BasePart>()
  const walk = ({ tag, attrs, children }: HtmlNode): void => {
    if (Object.hasOwn(TAG_PARTS, tag)) used.add(TAG_PARTS[tag]!)
    if (/^h[1-6]$/.test(tag)) used.add('heading')
    if (/^(p|h[1-6]|span|a|li|td|th|figure)$/.test(tag)) used.add('text')
    if (attrs?.['aria-current'] === 'page') used.add('current')
    if (/(^|\s)s-vh(\s|$)/.test(String(attrs?.class))) used.add('hidden-text')
    for (const c of children ?? []) if (typeof c !== 'string') walk(c)
  }
  walk(tree)
  return used
}

/** Clips `.s-trap` in place inside an explicit `dir` container so opposite or nested scrolling containers gain no off-screen scroll range. */
export const DIRECTED_TRAP_CSS =
  ':where(.s-site :is([dir=ltr],[dir=rtl]) .s-trap){inset:0;clip-path:inset(50%);white-space:nowrap}'

/** Returns `DIRECTED_TRAP_CSS` only when a `.s-trap` sits inside an explicit `dir="ltr"` or `dir="rtl"` container in `tree`. */
export function directedTrapCss(tree: HtmlNode): string {
  const walk = (n: HtmlNode | string, directed: boolean): boolean => {
    if (typeof n === 'string' || n.raw) return false
    if (directed && /(^|\s)s-trap(\s|$)/.test(String(n.attrs?.class)))
      return true
    const inside = directed || n.attrs?.dir === 'ltr' || n.attrs?.dir === 'rtl'
    return !!n.children?.some(c => walk(c, inside))
  }
  return walk(tree, false) ? DIRECTED_TRAP_CSS : ''
}
