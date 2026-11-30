import assert from 'node:assert/strict'
import test from 'node:test'
import { API_VERSION, createRegistry, validateSite } from '../../src/index.ts'
import type { Node, SiteDocument } from '../../src/index.ts'
import { apply } from '../../src/ops/apply.ts'
import { memoryStore } from '../../src/ops/memoryStore.ts'
import { kitRegistry, siteWith, text } from '../kit.ts'
import { counter, island, packageRegistry, registryWith } from '../islandKit.ts'

const API = { name: 'api', url: 'https://api.example.com' }
const ITEMS = { name: 'items', backend: 'api', path: '/items' }
const SAVE = { name: 'save', backend: 'api', path: '/save', method: 'POST' }
const TOKEN = {
  name: 'token',
  type: 'text',
  initial: '',
  keep: 'view',
  secret: { backend: 'api' },
}
const site = (children: Node[], more: Partial<SiteDocument> = {}) =>
  siteWith(children, { backends: [API], liveSources: [ITEMS, SAVE], ...more })
const codes = (doc: SiteDocument, reg = packageRegistry(counter())) =>
  validateSite(doc, reg).map(p => [p.code, p.path])

test('an island of a package runs framed, and an island of a local plug-in can be asked to', () => {
  assert.deepEqual(
    validateSite(site([island('a')]), packageRegistry(counter())),
    [],
  )
  assert.deepEqual(
    validateSite(
      site([island('a', { run: 'framed' })]),
      registryWith(counter()),
    ),
    [],
  )
})

test('run in-page on an island of an untrusted package is POLICY_VIOLATION naming the package, and says so when the page has sign-in', () => {
  const doc = site([island('a', { run: 'in-page' })])
  const [p, ...rest] = validateSite(doc, packageRegistry(counter()))
  assert.equal(rest.length, 0)
  assert.equal(p!.code, 'POLICY_VIOLATION')
  assert.equal(p!.nodeId, 'a')
  assert.match(p!.message, /"pkg"/)
  assert.doesNotMatch(p!.message, /sign-in/)
  // a secret value is sign-in
  const signed = validateSite(
    site([island('a', { run: 'in-page' })], { values: [TOKEN] as never }),
    packageRegistry(counter()),
  )
  assert.equal(signed.length, 1)
  assert.match(signed[0]!.message, /this page has sign-in/)
  assert.match(signed[0]!.message, /"pkg"/)
  // so is a password field on the page
  const field: Node = {
    id: 'pw',
    kind: 'field',
    name: 'pw',
    slot: {},
    props: { key: 'password', input: 'password' } as never,
  }
  const form: Node = {
    id: 'f',
    kind: 'form',
    name: 'f',
    slot: {},
    children: [field],
  }
  const viaField = validateSite(
    site([island('a', { run: 'in-page' }), form]),
    packageRegistry(counter()),
  )
  assert.match(viaField[0]!.message, /this page has sign-in/)
})

test('the same node passes when the package is trusted, and a trusted package still runs framed unless asked', () => {
  const reg = packageRegistry(counter(), { trusted: true })
  assert.deepEqual(
    validateSite(site([island('a', { run: 'in-page' })]), reg),
    [],
  )
  assert.deepEqual(validateSite(site([island('a')]), reg), [])
})

test('a plug-in named like a package of the project is a package: declaring in-page does not make it trusted', () => {
  const reg = packageRegistry(counter(), {}, { trust: 'in-page' })
  assert.equal(reg.island('counter')?.trust, 'framed')
  assert.equal(
    codes(site([island('a', { run: 'in-page' })]), reg)[0]![0],
    'POLICY_VIOLATION',
  )
  // a plug-in of another name with in-page trust is the person's own
  const local = registryWith(counter())
  assert.equal(local.island('counter')?.trust, 'in-page')
})

test('an island of a declarative plug-in does not run anywhere', () => {
  for (const props of [{}, { run: 'framed' }]) {
    const ps = validateSite(
      site([island('a', props)]),
      registryWith(counter(), 'declarative'),
    )
    assert.equal(ps.length, 1)
    assert.equal(ps[0]!.code, 'POLICY_VIOLATION')
  }
})

test('a framed island cannot be persistent: UNSUPPORTED_CAPABILITY, however the node came to be framed', () => {
  const kept = counter({ persistent: true })
  assert.deepEqual(codes(site([island('a')]), packageRegistry(kept)), [
    ['UNSUPPORTED_CAPABILITY', 'props.island'],
  ])
  assert.deepEqual(
    codes(site([island('a', { run: 'framed' })]), registryWith(kept)),
    [['UNSUPPORTED_CAPABILITY', 'props.island']],
  )
  // in the page it is still allowed
  assert.deepEqual(validateSite(site([island('a')]), registryWith(kept)), [])
})

test('a framed module has to say what it mounts: no default export is INVALID_NODE', () => {
  const reg = packageRegistry(counter({ module: 'console.log(1)' }))
  assert.deepEqual(codes(site([island('a')]), reg), [
    ['INVALID_NODE', 'props.island'],
  ])
  for (const module of [
    'export default function mount(el){}',
    'function m(){}\nexport { m as default }',
    'const m=()=>{};export{m as default};',
  ])
    assert.deepEqual(
      validateSite(site([island('a')]), packageRegistry(counter({ module }))),
      [],
      module,
    )
})

test('an island a component use sets to a package island is checked as it is put together', () => {
  const reg = createRegistry({ packages: [{ name: 'pkg' }] })
  reg.use({
    name: 'isl',
    version: 1,
    api: [API_VERSION],
    runs: ['build'],
    trust: 'in-page',
    islands: [counter()],
  })
  reg.use({
    name: 'pkg',
    version: 1,
    api: [API_VERSION],
    runs: ['build'],
    trust: 'framed',
    islands: [counter({ name: 'foreign' })],
  })
  const doc = site([
    {
      id: 'use',
      kind: 'instance',
      name: 'use',
      slot: {},
      component: 'box1',
    } as Node,
  ])
  doc.components = [
    { id: 'box1', name: 'Box', root: island('part'), props: [], variants: [] },
  ] as never
  const via = (props: Record<string, unknown>) => {
    const d = structuredClone(doc)
    ;(d.pages[0]!.root.children![0] as Node).overrides = {
      part: { props },
    } as never
    return validateSite(d, reg)
  }
  assert.deepEqual(via({ island: 'foreign' }), [])
  assert.equal(
    via({ island: 'foreign', run: 'in-page' })[0]!.code,
    'POLICY_VIOLATION',
  )
  assert.deepEqual(via({ run: 'framed' }), [])
})

test('grants: a grant naming an unknown island or source is UNKNOWN_SOURCE', () => {
  const reg = packageRegistry(counter())
  const ok = site([island('a')], {
    grants: [{ island: 'counter', source: 'items' }],
  })
  assert.deepEqual(validateSite(ok, reg), [])
  for (const [grant, path] of [
    [{ island: 'nope', source: 'items' }, 'grants.0.island'],
    [{ island: 'counter', source: 'nope' }, 'grants.0.source'],
  ] as const) {
    const ps = validateSite(site([island('a')], { grants: [grant] }), reg)
    assert.equal(ps.length, 1)
    assert.equal(ps[0]!.code, 'UNKNOWN_SOURCE')
    assert.equal(ps[0]!.path, path)
  }
})

test('grants: a source that changes data cannot be granted to a framed island', () => {
  const ps = validateSite(
    site([island('a')], { grants: [{ island: 'counter', source: 'save' }] }),
    packageRegistry(counter()),
  )
  assert.equal(ps.length, 1)
  assert.equal(ps[0]!.code, 'POLICY_VIOLATION')
  assert.equal(ps[0]!.path, 'grants.0.source')
  assert.match(
    ps[0]!.message,
    /A framed island reads; it does not change data\./,
  )
})

test('grants: the list is a list of { island, source } with nothing else, no pair twice, at most 64', () => {
  const reg = packageRegistry(counter())
  const bad = (grants: unknown) =>
    validateSite(site([island('a')], { grants: grants as never }), reg).map(
      p => p.code,
    )
  assert.deepEqual(bad('x'), ['INVALID_DOCUMENT'])
  assert.deepEqual(bad([1]), ['INVALID_DOCUMENT'])
  assert.deepEqual(bad([{ island: 'counter', source: 'items', x: 1 }]), [
    'INVALID_DOCUMENT',
  ])
  assert.deepEqual(
    bad([
      { island: 'counter', source: 'items' },
      { island: 'counter', source: 'items' },
    ]),
    ['INVALID_DOCUMENT'],
  )
  assert.deepEqual(
    bad(
      Array.from({ length: 65 }, () => ({
        island: 'counter',
        source: 'items',
      })),
    ),
    ['RESOURCE_LIMIT_EXCEEDED'],
  )
})

test('setGrants replaces the list, an empty list takes the key away, and the checks of the document judge it', async () => {
  const reg = kitRegistry()
  reg.use({
    name: 'pkg',
    version: 1,
    api: [API_VERSION],
    runs: ['build'],
    trust: 'framed',
    islands: [counter()],
  })
  const store = memoryStore({ s: site([text('t', 'Hi')]) })
  const go = (baseRevision: number, key: string, grants: unknown) =>
    apply(store, reg, {
      site: 's',
      baseRevision,
      key,
      ops: [{ op: 'setGrants', grants } as never],
    })
  const a = await go(0, 'a', [{ island: 'counter', source: 'items' }])
  assert.ok(a.ok, JSON.stringify(a))
  assert.deepEqual(
    ((await store.head('s')) as { doc: SiteDocument }).doc.grants,
    [{ island: 'counter', source: 'items' }],
  )
  const post = await go(1, 'b', [{ island: 'counter', source: 'save' }])
  assert.equal(!post.ok && post.problems[0]!.code, 'POLICY_VIOLATION')
  const none = await go(1, 'c', [])
  assert.ok(none.ok)
  assert.equal(
    ((await store.head('s')) as { doc: SiteDocument }).doc.grants,
    undefined,
  )
  const notList = await go(2, 'd', 'x')
  assert.equal(!notList.ok && notList.problems[0]!.code, 'INVALID_OPERATION')
})
