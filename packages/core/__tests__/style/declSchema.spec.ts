import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Ajv2020 } from 'ajv/dist/2020.js'
import { PROPS } from '../../src/style/decl.ts'
import { DECL_SCHEMAS, declSchemas } from '../../src/style/index.ts'
import type { Decl } from '../../src/document/index.ts'

const ajv = new Ajv2020()
const schemas = declSchemas()
const keys = Object.keys(PROPS) as (keyof Decl)[]
const valid = new Map(keys.map(k => [k, ajv.compile(schemas[k])]))
const accepts = (k: keyof Decl, v: unknown) => valid.get(k)!(v)

/** Decls whose `forms` has no fixed shape, so their schema stays `{}`: none today. */
const OPEN_DECLS: (keyof Decl)[] = []

test('every decl has a schema that its example passes', () => {
  assert.deepEqual(Object.keys(DECL_SCHEMAS).sort(), [...keys].sort())
  for (const k of keys) {
    assert.ok(accepts(k, PROPS[k].example), `${k} refuses its example`)
    assert.equal(
      Object.keys(DECL_SCHEMAS[k]).length === 0,
      OPEN_DECLS.includes(k),
      k,
    )
    assert.equal(schemas[k].description, PROPS[k].forms)
    assert.deepEqual(schemas[k].examples, [PROPS[k].example])
  }
})

test('each listed option of a one-of decl passes, and another word fails', () => {
  const listed = keys.filter(k =>
    /^one of [a-z, -]+(?::|$)/.test(PROPS[k].forms),
  )
  assert.ok(listed.length >= 17, listed.join())
  for (const k of [...listed, 'sticky' as const]) {
    for (const v of PROPS[k].forms
      .replace('one of ', '')
      .split(':')[0]!
      .split(', ')) {
      assert.ok(PROPS[k].check(v) !== undefined, `check ${k} ${v}`)
      assert.ok(accepts(k, v), `schema ${k} ${v}`)
    }
    assert.equal(accepts(k, 'nope'), false, k)
  }
})

test('the shadow schema and check agree on a list of 1 to 4 layers', () => {
  const l = { x: 0, y: 1, blur: 3, spread: 0, color: '#0000001a' }
  for (const [v, ok] of [
    [[l], true],
    [[l, { style: 'xs' }, l, l], true],
    [[], false],
    [Array(5).fill(l), false],
    [[l, 'soft'], false],
    [[{ ...l, extra: 1 }], false],
  ] as const) {
    assert.equal(accepts('shadow', v), ok, JSON.stringify(v))
    assert.equal(PROPS.shadow.check(v) !== undefined, ok, JSON.stringify(v))
  }
})

/** `v` once for each number in it, that number moved a hair up. */
const nudged = (v: unknown): unknown[] =>
  typeof v === 'number'
    ? [v + 1e-10]
    : Array.isArray(v)
      ? v.flatMap((x, i) => nudged(x).map(y => v.with(i, y)))
      : v && typeof v === 'object'
        ? Object.entries(v).flatMap(([k, x]) =>
            nudged(x).map(y => ({ ...v, [k]: y })),
          )
        : []

// The schema may be looser than `check`, never stricter.
test('the schema accepts whatever check accepts', () => {
  const n = [-2000, -400, -100, -1, -0.1, 0, 0.1, 0.15, 0.35, 0.5, 1, 1.5]
  const big = [2, 4, 8, 40, 100, 160, 240, 400, 600, 999, 2000, 4000, 1e9]
  const probes: unknown[] = [
    ...n,
    ...big,
    // a computed number can be a hair off a whole one, which `check` takes
    1 + 1e-10,
    0.57 * 100,
    { what: 'all', ms: 200, ease: 'smooth', delay: 100 + 1e-10 },
    true,
    false,
    'nope',
    'fit',
    'fill',
    '#aabbcc',
    '#AABBCCDD',
    'accentSoft',
    'cat:inter',
    'gen/a.png',
    {},
    [],
    { style: 'a-1' },
    { step: '2xl' },
    { n: -100, unit: '%' },
    { n: -200, unit: 'ch' },
    { n: 0, unit: 'px' },
    [1, 2, 3, 4],
    [{ step: 'm' }, 0, { n: 5, unit: '%' }, 8],
    ['fit', { fr: 0.1 }, { n: 50, unit: '%' }],
    [{ min: 'fit', max: { n: 1, unit: 'vw' } }],
    [['.', 'a-1']],
  ]
  const refused: string[] = []
  for (const k of keys)
    for (const v of [...probes, ...nudged(PROPS[k].example)])
      if (PROPS[k].check(v) !== undefined && !accepts(k, v))
        refused.push(`${k} ${JSON.stringify(v)}`)
  assert.deepEqual(refused, [])
})
