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
  's-hint': 'help',
  's-to': 'help',
  's-error': 'help',
  's-skip': 'skip',
  's-code': 'code',
  's-lb': 'label',
  's-pic': 'picture',
  's-pic-w': 'picture',
}

/** The base rule groups the markup uses: a page writes the rules of these and no others. A `template` is walked as the elements it holds, since a script copies them into the page. */
export function baseGroups(tree: HtmlNode | HtmlNode[]): Set<BaseGroup> {
  const used = new Set<BaseGroup>()
  const walk = (n: HtmlNode | string): void => {
    if (typeof n === 'string' || n.raw) return
    const { tag, attrs } = n
    if (attrs?.['data-s-pattern'] !== undefined) used.add('pattern')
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
