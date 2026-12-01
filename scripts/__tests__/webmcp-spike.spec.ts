import assert from 'node:assert/strict'
import test from 'node:test'
import { LIMIT, priceScript } from '../webmcp-spike.ts'

test('a script is priced in UTF-8 bytes, not string length', () => {
  const p = priceScript('a="é"', LIMIT)
  assert.equal('a="é"'.length, 5)
  assert.equal(p.bytes, 6)
})

test('3,000 bytes is within the limit and 3,001 is over', () => {
  assert.deepEqual(priceScript('x'.repeat(3000), LIMIT), {
    bytes: 3000,
    over: false,
  })
  assert.deepEqual(priceScript('x'.repeat(3001), LIMIT), {
    bytes: 3001,
    over: true,
  })
  // one two-byte character takes 2,999 ASCII bytes over the line
  assert.equal(priceScript('é' + 'x'.repeat(2999), LIMIT).over, true)
})
