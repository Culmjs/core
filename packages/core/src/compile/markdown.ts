/**
 * Author text as Markdown that a parser reads as that text and nothing else: no link, image, heading, list, quote, code, table,
 * autolink or raw HTML. Every ASCII punctuation character is backslash-escaped (CommonMark allows it for each), `:` and `@` are
 * written as character references so no literal autolink (`https://`, `a@b.co`) is left in the source, and each run of whitespace,
 * newlines included, is one space with none leading or trailing.
 */
export function escapeMarkdown(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[!-/:-@[-`{-~]/g, c =>
      c === ':' || c === '@' ? `&#${c.charCodeAt(0)};` : `\\${c}`,
    )
}
