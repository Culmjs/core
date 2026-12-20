import type { SurfaceProfile } from '../document/index.ts'
import { ruleList } from './shareRules.ts'

/** The width each layout of a runtime surface is drawn at. */
export const LAYOUT_WIDTH = { desktop: 1200, tablet: 800, phone: 390 } as const

/** The sheet with its width queries already answered for one layout. A block with nothing left is dropped. */
export function forLayout(
  css: string,
  layout: SurfaceProfile['layout'],
): string {
  const width = LAYOUT_WIDTH[layout]
  const rules = ruleList(css)
  // `ruleList` silently leaves out what follows the last block (`core` writes no `@x;` statement or comment between blocks)
  const read = rules.reduce((n, r) => n + r.head.length + r.body.length + 2, 0)
  if (read !== css.length) throw new Error('the css does not end with a block')
  return rules
    .map(({ head, body }) => {
      const media = head.startsWith('@media')
      if (!media && !head.startsWith('@supports')) return `${head}{${body}}`
      const inner = forLayout(body, layout)
      if (!inner) return ''
      const query = media ? head.slice('@media'.length).trim() : ''
      if (!/(min|max)-width/.test(query)) return `${head}{${inner}}`
      // `core` writes query lists, but none with a width term
      if (query.includes(',') || /\bnot\b/.test(query))
        throw new Error(`cannot rewrite "${head}"`)
      const rest: string[] = []
      for (const term of query.split(/\s+and\s+/)) {
        if (!/(min|max)-width/.test(term)) {
          rest.push(term)
          continue
        }
        const m = /^\((min|max)-width:\s*(\d+)px\)$/.exec(term)
        if (!m) throw new Error(`cannot rewrite "${head}"`)
        if (m[1] === 'max' ? width > Number(m[2]) : width < Number(m[2]))
          return ''
      }
      return rest.length ? `@media ${rest.join(' and ')}{${inner}}` : inner
    })
    .join('')
}

// a quoted string or a url() (matched to be passed over), or a viewport-width length
const VW =
  /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|url\(\s*(?:(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')\s*|(?!["'\s])[^)]*)\)|(?<![\w.#\\-])([+-]?\d*\.?\d+(?:e[+-]?\d+)?)[sld]?vw(?![\w-])/gi

/** CSS text, or one style attribute, with every `vw` length written as pixels of `width`. */
export function vwToPx(text: string, width: number): string {
  return text.replace(VW, (all, n?: string) =>
    n === undefined ? all : `${Math.round(Number(n) * width * 100) / 1e4}px`,
  )
}

/**
 * The rule that cuts a surface off from the host page's styles. `all` leaves custom properties alone, so each one the texts read with a
 * fallback is reset by name; one the surface's own CSS sets weighs more than `:where` and still applies.
 */
export function surfaceReset(texts: string[], rtl: boolean): string {
  const names = new Set<string>()
  for (const text of texts)
    for (const [, name] of text.matchAll(/var\(\s*(--[\w-]+)\s*,/g))
      names.add(name!)
  return `:where(.s-site){all:initial;visibility:inherit;pointer-events:inherit;direction:${rtl ? 'rtl' : 'ltr'}${[...names].map(n => `;${n}:initial`).join('')}}`
}

/** The declarations of a style attribute, split at the `;` that sits outside quotes and parentheses (a `url(data:...;base64,...)` stays whole). */
export function declarations(style: string): string[] {
  const out: string[] = []
  let depth = 0
  let quote = ''
  let from = 0
  for (let i = 0; i <= style.length; i++) {
    const c = style[i]
    if (quote) {
      if (c === '\\') i++
      else if (c === quote) quote = ''
    } else if (c === '"' || c === "'") quote = c
    else if (c === '(') depth++
    else if (c === ')') depth = Math.max(0, depth - 1)
    else if ((c === ';' && depth === 0) || c === undefined) {
      const d = style.slice(from, i).trim()
      if (d) out.push(d)
      from = i + 1
    }
  }
  return out
}
