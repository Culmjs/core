import type { HtmlNode } from './html.ts'

/**
 * Author text as Markdown that a parser reads as that text and nothing else: no link, image, heading, list, quote, code, table,
 * autolink or raw HTML. Every ASCII punctuation character is backslash-escaped (CommonMark allows it for each), `:` and `@` are
 * written as character references so no literal autolink (`https://`, `a@b.co`) is left in the source, and each run of whitespace,
 * newlines included, is one space with none leading or trailing. Text is not escaped in a `pre` (`fence`) and in a `code` (`codeSpan`):
 * each makes it literal, so a parser reads it as code and nothing in it acts.
 */
export function escapeMarkdown(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[!-/:-@[-`{-~]/g, c =>
      c === ':' || c === '@' ? `&#${c.charCodeAt(0)};` : `\\${c}`,
    )
}

type Child = HtmlNode | string
const SKIP = new Set('input select textarea script style svg'.split(' '))
const INLINE = new Set(
  'a span b i em strong small code abbr mark sub sup time u s br img'.split(
    ' ',
  ),
)
const CELLS = new Set(['td', 'th'])
const attr = (e: HtmlNode, k: string) => {
  const v = e.attrs?.[k]
  return v === undefined || v === false ? undefined : String(v)
}
const kids = (e: HtmlNode): Child[] =>
  Array.isArray(e.children) ? e.children : []
const isEl = (c: unknown): c is HtmlNode =>
  typeof c === 'object' && c !== null && typeof (c as HtmlNode).tag === 'string'
const hidden = (e: HtmlNode) =>
  e.raw !== undefined ||
  SKIP.has(e.tag) ||
  // the skip link points at an anchor Markdown does not have
  (e.tag === 'a' && attr(e, 'class') === 's-skip') ||
  (e.tag === 'dialog' && attr(e, 'open') === undefined) ||
  attr(e, 'data-tw-hidden') !== undefined ||
  // the words a state puts in place of a text's own
  /\bs-w[1-9]/.test(attr(e, 'class') ?? '') ||
  attr(e, 'aria-hidden') === 'true' ||
  // a row `more` shows later is read: the chunk hides it from the page, not from the text
  (attr(e, 'hidden') !== undefined && attr(e, 'data-tw-more') === undefined)
/** A string child, escaped; a space at either end is kept as one space so words next to inline tags stay apart. */
const text = (s: string) =>
  (/^\s/.test(s) ? ' ' : '') + escapeMarkdown(s) + (/\s$/.test(s) ? ' ' : '')
const isA = (c: unknown): boolean => isEl(c) && c.tag === 'a'
const isInline = (c: unknown): boolean => isEl(c) && INLINE.has(c.tag)
/** One space before a link that follows a link, so `[A](x)[B](y)` is not run together. Inside one text the runs (styled spans, links)
 * may be the pieces of a word, so nothing else is parted there. */
const gap = (cs: Child[], i: number) =>
  isA(cs[i]) && isA(cs[i - 1]) ? ' ' : ''
/** Two pieces of a line, a space between two backticks that would meet: they would read as one longer run, and what a code span holds would be out of it. Read from the text written so far, since an empty child or a wrapper may stand between two spans. */
const join = (a: string, b: string) =>
  a + (a.endsWith('`') && b.startsWith('`') ? ' ' : '') + b
/** One space before an inline element that follows one among the children of a block: they are separate nodes (two `span` texts side by side), not runs of one text. */
const apart = (cs: Child[], i: number) =>
  isInline(cs[i]) && isInline(cs[i - 1]) ? ' ' : ''
const tidy = (s: string) => s.replace(/ {2,}/g, ' ').trim()
const dest = (href: string) =>
  `<${href.replace(/[<>\s\\|]/g, encodeURIComponent)}>`

/** What an element is written as whatever its children, or undefined. */
function special(e: HtmlNode): string | undefined {
  const v = attr(e, 'data-v-text')
  if (v !== undefined) return `Site value: ${escapeMarkdown(v)}`
  if (e.tag === 'img') {
    const alt = escapeMarkdown(attr(e, 'alt') ?? '')
    return alt ? `Image: ${alt}` : ''
  }
}

/** The text of a node and everything in it, on one line. */
function line(c: Child, inLink = false): string {
  if (typeof c === 'string') return text(c)
  if (!isEl(c) || hidden(c) || c.tag === 'template') return ''
  const sp = special(c)
  if (sp !== undefined) return ` ${sp} `
  const ks = kids(c)
  const inner = ks
    .map((k, i) => gap(ks, i) + line(k, inLink || c.tag === 'a'))
    .reduce(join, '')
  if (c.tag === 'br') return ' '
  if (c.tag === 'code') return codeSpan(rawText(c))
  if (c.tag === 'a') {
    if (inLink || attr(c, 'data-u') !== undefined) return inner
    const href = attr(c, 'href')
    const t = tidy(inner)
    return href === undefined || !t ? inner : `[${t}](${dest(href)})`
  }
  return INLINE.has(c.tag) ? inner : ` ${inner} `
}

/** The text of a node's children on one line, a space between two links. */
const inline = (e: HtmlNode) =>
  kids(e)
    .map((k, i, ks) => gap(ks, i) + line(k))
    .reduce(join, '')

/** The strings under a node as they are (line breaks `\n`), without hidden, raw or template elements. */
function rawText(e: HtmlNode): string {
  return kids(e)
    .map(c =>
      typeof c === 'string'
        ? c
        : isEl(c) && !hidden(c) && c.tag !== 'template'
          ? c.tag === 'br'
            ? '\n'
            : rawText(c)
          : '',
    )
    .join('')
    .replace(/\r\n?/g, '\n')
}

/** The longest run of backticks in a text. */
const ticks = (s: string) =>
  (s.match(/`+/g) ?? []).reduce((m, r) => Math.max(m, r.length), 0)

/** Words of code on one line, between backticks one longer than its longest run of them, so nothing in it can end the span. */
function codeSpan(code: string): string {
  const s = code.replace(/\s+/g, ' ')
  if (!s.trim()) return s
  // in a table a bar is escaped, and parsers differ on a backslash before it: such code is written as words
  if (s.includes('\\|')) return text(s)
  const f = '`'.repeat(ticks(s) + 1)
  const pad = /^`|`$/.test(s) ? ' ' : ''
  return f + pad + s + pad + f
}

/** `code` in a fence one backtick longer than its longest run of backticks (three at least), so nothing in it can end the fence. */
function fence(code: string): string {
  // not `Math.max(...)`: a long text has more runs than a call takes arguments
  const n = Math.max(ticks(code), 2) + 1
  const f = '`'.repeat(n)
  return `${f}\n${code.replace(/\n+$/, '')}\n${f}`
}

function rowsOf(e: HtmlNode, rows: HtmlNode[] = []): HtmlNode[] {
  for (const c of kids(e))
    if (isEl(c) && !hidden(c))
      if (c.tag === 'tr') rows.push(c)
      else if (/^t(head|body|foot)$/.test(c.tag)) rowsOf(c, rows)
  return rows
}

function table(e: HtmlNode): string {
  const rows = rowsOf(e).map(r =>
    kids(r)
      .filter(c => isEl(c) && CELLS.has(c.tag) && !hidden(c))
      // text escapes its own bars; one in a code span would part the cell
      .map(c => tidy(line(c)).replace(/(?<!\\)\|/g, '\\|')),
  )
  // not `Math.max(...)`: a long table has more rows than a call takes arguments
  const n = rows.reduce((m, r) => Math.max(m, r.length), 0)
  if (!n) return ''
  const row = (r: string[]) =>
    `| ${Array.from({ length: n }, (_, i) => r[i] ?? '').join(' | ')} |`
  return [
    row(rows[0]!),
    row(Array(n).fill('---')),
    ...rows.slice(1).map(row),
  ].join('\n')
}

/** The `source` of a live node's `data-l`, or undefined when there is none or the JSON is not readable. */
function source(e: HtmlNode): string | undefined {
  try {
    const s = (JSON.parse(attr(e, 'data-l') ?? '') as { source?: unknown })
      ?.source
    return typeof s === 'string' ? s : undefined
  } catch {
    return undefined
  }
}

function list(e: HtmlNode, out: string[]) {
  const mark = e.tag === 'ol' ? '1. ' : '- '
  const tpl = kids(e).some(c => isEl(c) && c.tag === 'template' && !hidden(c))
  const items = kids(e).flatMap(c => {
    // a row the page hides is not read; a row `more` shows later (`data-tw-more`) is not "hidden" here, so it is
    if (isEl(c) && (c.tag === 'template' || hidden(c))) return []
    const sub = blocks(isEl(c) && c.tag === 'li' ? kids(c) : [c], undefined)
    if (!sub.length) return []
    const pad = ' '.repeat(mark.length)
    return [mark + sub.join('\n\n').replace(/\n(?=.)/g, `\n${pad}`)]
  })
  if (items.length) out.push(items.join('\n'))
  // a live list keeps its row template as its last child
  const s = source(e)
  if (tpl && s !== undefined) out.push(`Live content: ${escapeMarkdown(s)}`)
}

/** The paragraphs of some children; `src` is the `source` of the node with `data-l` they are the children of. */
function blocks(cs: Child[], src: string | undefined): string[] {
  const out: string[] = []
  let run = ''
  const flush = () => {
    if (tidy(run)) out.push(tidy(run))
    run = ''
  }
  for (const [i, c] of cs.entries()) {
    if (typeof c === 'string') run += text(c)
    else if (!isEl(c) || c.raw !== undefined) continue
    else if (c.tag === 'template') {
      if (src !== undefined && !hidden(c)) {
        flush()
        out.push(`Live content: ${escapeMarkdown(src)}`)
      }
    } else if (hidden(c)) continue
    else if (INLINE.has(c.tag)) run = join(run, apart(cs, i) + line(c))
    else {
      flush()
      const sp = special(c)
      const h = /^h([1-6])$/.exec(c.tag)
      if (sp !== undefined) out.push(sp)
      else if (h) {
        const t = tidy(inline(c))
        if (t) out.push(`${'#'.repeat(Number(h[1]))} ${t}`)
      } else if (c.tag === 'ul' || c.tag === 'ol') list(c, out)
      else if (c.tag === 'blockquote') {
        const t = blocks(kids(c), source(c)).join('\n\n')
        if (t) out.push(t.replace(/^/gm, '> ').replace(/ +$/gm, ''))
      } else if (c.tag === 'table') {
        for (const k of kids(c))
          if (isEl(k) && k.tag === 'caption')
            out.push(...blocks([k], undefined))
        const t = table(c)
        if (t) out.push(t)
        // a live table keeps its row template in its tbody
        const s = source(c)
        if (s !== undefined) out.push(`Live content: ${escapeMarkdown(s)}`)
      } else if (c.tag === 'pre') {
        const t = rawText(c)
        if (t.trim()) out.push(fence(t))
      } else if (
        c.tag === 'p' ||
        c.tag === 'button' ||
        c.tag === 'label' ||
        c.tag === 'caption'
      ) {
        const t = tidy(inline(c))
        if (t) out.push(t)
      } else out.push(...blocks(kids(c), source(c)))
    }
  }
  flush()
  return out
}

/**
 * The page's element tree as Markdown: `# title`, then its paragraphs, lists, tables, code blocks and links. Syntax comes only
 * from the tags; every string is escaped by `escapeMarkdown`, except the text of a `pre`, which a fence makes literal. `raw` nodes (styles, scripts, icons, data) and anything hidden are not
 * written. Reads any tree of the depth a page has (recursion, no depth guard).
 */
export function writeMarkdown(tree: HtmlNode, o: { title: string }): string {
  const head = `# ${escapeMarkdown(o.title)}`
  const top = isEl(tree) ? [tree] : []
  return `${[head, ...blocks(top, undefined)].join('\n\n')}\n`
}
