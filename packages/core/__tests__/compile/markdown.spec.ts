// No Markdown parser checked this. micromark and micromark-extension-gfm are not installed in this repository and the npm
// registry is unreachable, so this is the brief's fallback: every ASCII punctuation character of the input must come out
// backslash-escaped or as a character reference, the output must be one line with no leading space, and undoing the escapes
// must give back the input with its whitespace collapsed. Replace it with a parse of the output (one <p>, no <a, <img, <h, <ul,
// <ol, <blockquote, <pre, <code, <table or raw tag) when the parser is allowed in.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { escapeMarkdown } from '../../src/compile/markdown.ts'

const INPUTS = [
  'a\n# b',
  'a\n- b',
  'a\n1. b',
  'a\n> b',
  'a\n```\nb',
  '<script>x</script>',
  'https://x.y',
  'www.x.y',
  'a@b.co',
  '&amp; &#x41;',
  '[a]: https://x',
  '[a](b)',
  '![a](b)',
  'a | b',
  '    code',
  '*a* _b_ `c`',
  '+ x\n= y\n---',
]

/** The text a parser reads from the escaped source, for a source made only of backslash escapes and numeric references. */
const read = (s: string) =>
  s.replace(/\\([!-/:-@[-`{-~])|&#(\d+);/g, (_, c, n) =>
    c !== undefined ? c : String.fromCharCode(Number(n)),
  )

for (const input of INPUTS)
  test(`escapeMarkdown reads back as the same text: ${JSON.stringify(input)}`, () => {
    const out = escapeMarkdown(input)
    assert.ok(!/[\r\n]/.test(out) && !out.startsWith(' ') && !/ {2}/.test(out))
    // what is left once escapes and references are removed holds no punctuation a parser could act on
    const bare = out.replace(/\\[!-/:-@[-`{-~]|&#\d+;/g, '')
    assert.ok(!/[!-/:-@[-`{-~]/.test(bare), bare)
    assert.equal(read(out), input.replace(/\s+/g, ' ').trim())
    // a literal autolink needs these in the source as they are
    assert.ok(!/:\/\/|@/.test(out) && !/www\./i.test(out))
  })

test('escapeMarkdown of nothing but space is empty', () => {
  assert.equal(escapeMarkdown(' \n\t '), '')
})
