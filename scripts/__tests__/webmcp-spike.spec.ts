import assert from 'node:assert/strict'
import test from 'node:test'
import { priceScript, scriptText } from '../webmcp-spike.ts'

test('a script is priced in UTF-8 bytes, not string length', () => {
  const p = priceScript('a="é"', 2500)
  assert.equal('a="é"'.length, 5)
  assert.equal(p.bytes, 6)
})

test('2,500 bytes is within the limit and 2,501 is over', () => {
  assert.deepEqual(priceScript('x'.repeat(2500), 2500), {
    bytes: 2500,
    over: false,
  })
  assert.deepEqual(priceScript('x'.repeat(2501), 2500), {
    bytes: 2501,
    over: true,
  })
  // one two-byte character takes 2,499 ASCII bytes over the line
  assert.equal(priceScript('é' + 'x'.repeat(2499), 2500).over, true)
})

test('the readable source becomes one call, then is minified', () => {
  const { wrapped, minified } = scriptText(
    'export function hostAgent(d: Document, w: Window) {\n  const n: number = 1\n  w.name = String(n) + d.title\n}\n',
  )
  assert.match(wrapped, /^\(function\(d, w\) \{/)
  assert.match(wrapped, /\}\)\(document,window\)$/)
  assert.doesNotMatch(minified, /\s$/)
  assert.doesNotMatch(minified, /: number/)
})
