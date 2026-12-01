import assert from 'node:assert/strict'
import test from 'node:test'
import {
  ask,
  compileFragment,
  diffEntries,
  fixture,
  percentile,
  row,
  sameValues,
  toEntries,
} from '../surface-spike.ts'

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

test('the fixture compiles to exactly the element count asked for', () => {
  for (const n of [100, 200, 300])
    assert.equal(compileFragment(fixture(n)).elements, n)
})

test('entries are keyed by data-id, with inner elements inline', () => {
  const e = toEntries(compileFragment(fixture()).tree)
  assert.equal(e[''].tag, 'div')
  assert.equal(e.form.tag, 'form')
  assert.ok(e.mixed.content.some(c => typeof c === 'string'))
})

test('a removed node leaves no reference behind', () => {
  const f = fixture()
  const next = structuredClone(f.doc)
  next.pages[0].root.children = next.pages[0].root.children!.filter(
    n => n.id !== 'title',
  )
  const before = toEntries(compileFragment(f).tree)
  const changed = diffEntries(before, toEntries(compileFragment(f, next).tree))
  assert.ok(Object.keys(changed).length > 0)
  const merged = { ...before, ...changed }
  assert.ok(!JSON.stringify(merged.homeroot.content).includes('"id":"title"'))
})
