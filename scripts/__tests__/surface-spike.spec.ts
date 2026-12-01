import assert from 'node:assert/strict'
import test from 'node:test'
import {
  ask,
  compileFragment,
  diffEntries,
  FEATURES,
  fixture,
  forLayout,
  percentile,
  row,
  sameValues,
  toEntries,
  withNode,
  within,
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

const css =
  '.a{x:1}@media (max-width: 1024px){.a{x:2}}@media (max-width: 600px){.a{x:3}}'

test('each layout keeps only the blocks true at its width, unwrapped', () => {
  assert.equal(forLayout(css, 'desktop'), '.a{x:1}')
  assert.equal(forLayout(css, 'tablet'), '.a{x:1}.a{x:2}')
  assert.equal(forLayout(css, 'phone'), '.a{x:1}.a{x:2}.a{x:3}')
})

test('a term that is not a width survives', () => {
  const mixed = '@media (min-width:601px) and (min-height:561px){.a{x:1}}'
  assert.equal(
    forLayout(mixed, 'desktop'),
    '@media (min-height:561px){.a{x:1}}',
  )
  assert.equal(forLayout(mixed, 'phone'), '')
  const dark = '@media (prefers-color-scheme: dark){.a{x:1}}'
  assert.equal(forLayout(dark, 'phone'), dark)
})

test('a width block inside @supports is handled', () => {
  const s = '@supports selector(a){@media (min-width:601px){.a{x:1}}}'
  assert.equal(forLayout(s, 'desktop'), '@supports selector(a){.a{x:1}}')
})

test('a query list passes through unless it names a width', () => {
  const list =
    '@media (prefers-reduced-motion: reduce),(pointer: coarse){.a{x:1}}'
  const quoted = '.a::after{content:"} @media (max-width: 1px){"}'
  assert.equal(forLayout(list + quoted, 'phone'), list + quoted)
  assert.throws(() =>
    forLayout('@media (max-width:600px),(pointer: coarse){.a{x:1}}', 'phone'),
  )
})

test('every layout feature is a valid document and core writes it', () => {
  for (const { name, node, emits } of FEATURES) {
    assert.ok(compileFragment(withNode(node)).css.includes(emits), name)
    assert.ok(!compileFragment(fixture()).css.includes(emits), name)
  }
})

test('the ceiling names the largest size within it', () => {
  assert.equal(
    within([
      [100, 3],
      [200, 8],
      [300, 8.1],
    ]),
    '200',
  )
  assert.equal(
    within([
      [100, 9],
      [200, 20],
    ]),
    'none at 100',
  )
})
