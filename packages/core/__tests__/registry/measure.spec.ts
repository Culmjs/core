import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CHECK_IDS } from '../../src/document/checkIds.ts'
import {
  API_VERSION,
  createRegistry,
  MEASURE_PROBE_MAX,
} from '../../src/registry/index.ts'
import type { Plugin } from '../../src/registry/index.ts'

const plug = (more: Partial<Plugin> = {}): Plugin => ({
  name: 'taste',
  version: 2,
  api: [API_VERSION],
  runs: ['build'],
  trust: 'declarative',
  styles: { namespace: 'taste', colors: [], shadows: [] },
  ...more,
})
const checks = () => []
const rule = { class: 2 as const, fix: 'Use one radius.' }
const measuring = (measure: unknown, more: Partial<Plugin> = {}) =>
  plug({ measure: measure as never, ...more })

const kit = (rule: string): Plugin => ({
  name: 'kit',
  version: 1,
  api: [API_VERSION],
  runs: ['build'],
  trust: 'declarative',
  blocks: [
    {
      id: 'kit.btn',
      version: 1,
      name: 'b',
      category: 'utility',
      looks: [],
      settings: [],
    },
  ],
  allow: [{ rule }] as never,
})

test('a valid measure hook round-trips through measures() and checkIds()', () => {
  const r = createRegistry()
  const code = '(doc, win, cell) => ({ n: 1 })'
  r.use(
    measuring(
      {
        probe: { code },
        rules: { 'uniform-radius': rule, x2: { class: 3 } },
        checks,
      },
      { trust: 'in-page' },
    ),
  )
  const [m, ...more] = r.measures()
  assert.equal(more.length, 0)
  assert.equal(m.plugin, 'taste')
  assert.equal(m.namespace, 'taste')
  assert.equal(m.version, 2)
  assert.equal(m.measure.probe?.code, code)
  assert.deepEqual(m.measure.rules, {
    'uniform-radius': rule,
    x2: { class: 3 },
  })
  assert.equal(m.measure.checks, checks)
  assert.deepEqual(r.checkIds(), [
    ...CHECK_IDS,
    'taste.uniform-radius',
    'taste.x2',
  ])
})

test('a declarative plug-in without a probe may measure; plug-ins without measure add no ids', () => {
  const r = createRegistry()
  r.use(plug({ name: 'plain', styles: undefined }))
  assert.deepEqual(r.measures(), [])
  assert.deepEqual(r.checkIds(), [...CHECK_IDS])
  r.use(measuring({ rules: { a: { class: 3 } }, checks }))
  assert.equal(r.measures()[0].measure.probe, undefined)
  assert.ok(r.checkIds().includes('taste.a'))
})

test('a measure hook is refused, with its message and nothing registered', () => {
  const refused = (p: Plugin, re: RegExp) => {
    const r = createRegistry()
    assert.throws(() => r.use(p), re)
    assert.deepEqual(r.plugins(), [])
    assert.deepEqual(r.measures(), [])
    assert.deepEqual(r.checkIds(), [...CHECK_IDS])
  }
  const ok = { rules: { a: { class: 2 } }, checks }
  const probed = (code: unknown) =>
    measuring({ ...ok, probe: { code } }, { trust: 'in-page' })
  refused(
    measuring(ok, { styles: undefined }),
    /Plug-in "taste": measure needs styles with a namespace\./,
  )
  for (const id of ['Bad', 'a_b', 'a.b', ''])
    refused(
      measuring({ ...ok, rules: { [id]: { class: 2 } } }),
      /Plug-in "taste": the rule id ".*" must match \[a-z0-9-\]\+\./,
    )
  for (const c of [1, 4, '2', undefined])
    refused(
      measuring({ ...ok, rules: { a: { class: c } } }),
      /Plug-in "taste": rule "a" needs class 2 or 3\./,
    )
  for (const fix of [5, 'x'.repeat(501)])
    refused(
      measuring({ ...ok, rules: { a: { class: 2, fix } } }),
      /Plug-in "taste": rule "a" fix must be text of at most 500 characters\./,
    )
  refused(
    measuring({ rules: ok.rules, checks: 'nope' }),
    /Plug-in "taste": measure needs "checks", a function\./,
  )
  for (const code of ['', 7, undefined])
    refused(
      probed(code),
      /Plug-in "taste": its measure probe needs "code", a non-empty string\./,
    )
  refused(
    probed('x'.repeat(MEASURE_PROBE_MAX + 1)),
    /Plug-in "taste": its measure probe is 24577 bytes; the most is 24576\./,
  )
  refused(
    measuring({ ...ok, probe: { code: 'x' } }, { trust: 'declarative' }),
    /Plug-in "taste": a measure probe needs "trust" to be "in-page"\./,
  )
})

test('a probe of exactly MEASURE_PROBE_MAX bytes is held; the limit counts bytes, not characters', () => {
  const r = createRegistry()
  r.use(
    measuring(
      {
        rules: { a: { class: 2 } },
        checks,
        probe: { code: 'x'.repeat(MEASURE_PROBE_MAX) },
      },
      { trust: 'in-page' },
    ),
  )
  assert.equal(r.measures().length, 1)
  assert.throws(
    () =>
      createRegistry().use(
        measuring(
          {
            rules: { a: { class: 2 } },
            checks,
            probe: { code: 'é'.repeat(MEASURE_PROBE_MAX / 2 + 1) },
          },
          { trust: 'in-page' },
        ),
      ),
    /measure probe is/,
  )
})

test('measure properties are read once: a getter cannot change what was checked', () => {
  let reads = 0
  const m = {
    get rules() {
      reads++
      return reads === 1 ? { a: { class: 2 } } : { 'BAD ID': { class: 1 } }
    },
    checks,
  }
  const r = createRegistry()
  r.use(measuring(m))
  assert.deepEqual(Object.keys(r.measures()[0].measure.rules), ['a'])
})

test('allow accepts a plug-in rule from a plug-in registered before or after, and keeps an unknown dotted id', () => {
  const before = createRegistry()
  before.use(measuring({ rules: { x: { class: 2 } }, checks }))
  before.use(kit('taste.x'))
  assert.deepEqual(before.allowed('kit.btn'), [{ rule: 'taste.x' }])
  const after = createRegistry()
  after.use(kit('taste.x'))
  after.use(measuring({ rules: { x: { class: 2 } }, checks }))
  assert.deepEqual(after.allowed('kit.btn'), [{ rule: 'taste.x' }])
  assert.ok(after.checkIds().includes('taste.x'))
  // an id nobody registers is kept too: it never matches
  const lone = createRegistry()
  lone.use(kit('nobody.y'))
  assert.deepEqual(lone.allowed('kit.btn'), [{ rule: 'nobody.y' }])
})

test('allow still refuses an unknown core id and a class 1 rule', () => {
  assert.throws(
    () => createRegistry().use(kit('nope')),
    /Plug-in "kit": allow names the unknown rule "nope"\./,
  )
  assert.throws(() => createRegistry().use(kit('invalid')), /class 1 rule/)
})

test('allow refuses a dotted id that is not <namespace>.<rule>', () => {
  for (const bad of ['a.b.c', 'A.b', 'a.', '.b', 'a b.c', 'a.b/c', 'a..b'])
    assert.throws(
      () => createRegistry().use(kit(bad)),
      /allow names the unknown rule/,
      bad,
    )
})

test('a registered measure entry is frozen, so measures() callers cannot change its namespace', () => {
  const r = createRegistry()
  r.use(measuring({ rules: { x: { class: 2 } }, checks }))
  const [m] = r.measures()
  assert.ok(Object.isFrozen(m))
  assert.throws(() => {
    ;(m as { namespace: string }).namespace = 'evil'
  }, TypeError)
  assert.equal(r.measures()[0].namespace, 'taste')
})
