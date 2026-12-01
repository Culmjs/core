import assert from 'node:assert/strict'
import test from 'node:test'
import { ask, percentile, row, sameValues } from '../surface-spike.ts'

test('percentile is nearest rank', () => {
  const v = Array.from({ length: 100 }, (_, i) => i + 1).reverse()
  assert.equal(percentile(v, 95), 95)
  assert.equal(percentile([7], 95), 7)
  assert.throws(() => percentile([], 95))
})

test('an empty comparison is never a match', () => {
  assert.deepEqual(sameValues({}, {}), ['nothing to compare'])
  assert.deepEqual(sameValues({ a: 1, b: 2 }, { a: 1, b: 3 }), ['b'])
  assert.deepEqual(sameValues({ a: 1 }, {}), ['a'])
  assert.deepEqual(sameValues({ a: 1 }, { a: 1 }), [])
})

test('a question that throws is not answered, and says why', async () => {
  const o = await ask('q', async () => {
    throw new Error('no such API')
  })
  assert.equal(o.verdict, 'not answered')
  assert.equal(row(o), '| q | not answered: no such API |  |')
})
