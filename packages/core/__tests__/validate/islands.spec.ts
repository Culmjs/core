import assert from 'node:assert/strict'
import test from 'node:test'
import {
  API_VERSION,
  catalogue,
  compileSite,
  createRegistry,
  islandProblems,
  validateSite,
} from '../../src/index.ts'
import type { Node, Registry, SiteDocument } from '../../src/index.ts'
import { siteWith, text, twoPages } from '../kit.ts'
import { counter, island, registryWith, withUses } from '../islandKit.ts'

const check = (doc: SiteDocument, reg: Registry) =>
  validateSite(doc, reg).map(p => [p.code, p.nodeId, p.path])
const one = (doc: SiteDocument, reg: Registry) => {
  const ps = validateSite(doc, reg)
  assert.equal(ps.length, 1, JSON.stringify(ps))
  return ps[0]!
}

test('a registered island node validates, and the registry keeps the trust of its plug-in', () => {
  const reg = registryWith(counter())
  assert.deepEqual(
    validateSite(
      siteWith([
        island('a', { settings: { label: 'Hi', start: 3, loud: true } }),
      ]),
      reg,
    ),
    [],
  )
  assert.equal(reg.island('counter')?.trust, 'in-page')
  assert.deepEqual(
    reg.islands().map(i => i.name),
    ['counter'],
  )
  // a copy: the plug-in's own object changing afterwards changes nothing
  const def = counter()
  const r2 = registryWith(def)
  def.size.h = 9
  assert.equal(r2.island('counter')?.size.h, 120)
  assert.throws(
    () =>
      r2.use({
        name: 'other',
        version: 1,
        api: [API_VERSION],
        runs: ['build'],
        trust: 'in-page',
        islands: [counter()],
      }),
    /Duplicate island "counter"/,
  )
})

test('an island node that names an unregistered island is UNKNOWN_BLOCK and lists what there is', () => {
  const ps = validateSite(
    siteWith([island('a', { island: 'nope' })]),
    registryWith(counter()),
  )
  assert.equal(ps.length, 1)
  assert.equal(ps[0]!.code, 'UNKNOWN_BLOCK')
  assert.equal(ps[0]!.nodeId, 'a')
  assert.deepEqual(ps[0]!.allowed, ['counter'])
})

test('a module larger than its budget, or a budget above the ceiling, is RESOURCE_LIMIT_EXCEEDED with measured and limit', () => {
  const big = 'export default 1;//' + 'x'.repeat(500)
  const over = one(
    siteWith([island('a')]),
    registryWith(counter({ module: big, budget: 400 })),
  )
  assert.equal(over.code, 'RESOURCE_LIMIT_EXCEEDED')
  assert.equal(over.measured, big.length)
  assert.equal(over.limit, 400)
  const ceil = one(
    siteWith([island('a')]),
    registryWith(counter({ budget: 25_000 })),
  )
  assert.equal(ceil.code, 'RESOURCE_LIMIT_EXCEEDED')
  assert.equal(ceil.measured, 25_000)
  assert.equal(ceil.limit, 20_000)
  // exactly at its budget passes
  const exact = counter().module
  assert.deepEqual(
    validateSite(
      siteWith([island('a')]),
      registryWith(counter({ budget: exact.length })),
    ),
    [],
  )
})

test('the module is counted in bytes, not characters', () => {
  const m = 'export default 1;//é'
  assert.equal(m.length + 1, new TextEncoder().encode(m).length)
  const p = one(
    siteWith([island('a')]),
    registryWith(counter({ module: m, budget: m.length })),
  )
  assert.equal(p.measured, m.length + 1)
})

test('a missing size.h is INVALID_NODE', () => {
  const def = counter({ size: {} as never })
  const p = one(siteWith([island('a')]), registryWith(def))
  assert.equal(p.code, 'INVALID_NODE')
  assert.equal(p.nodeId, 'a')
  assert.match(p.message, /size/)
})

test('an unknown setting key or a wrong type is INVALID_NODE at the setting', () => {
  const reg = registryWith(counter())
  for (const [settings, key] of [
    [{ nope: 1 }, 'nope'],
    [{ start: 'three' }, 'start'],
    [{ start: 11 }, 'start'],
    [{ loud: 'yes' }, 'loud'],
    [{ tone: 'loudest' }, 'tone'],
    [{ label: 5 }, 'label'],
  ] as const) {
    const p = one(siteWith([island('a', { settings })]), reg)
    assert.equal(p.code, 'INVALID_NODE', key)
    assert.equal(p.path, `props.settings.${key}`)
  }
  // `__proto__` is no setting
  assert.ok(
    check(
      siteWith([
        island('a', { settings: JSON.parse('{"__proto__": {"x": 1}}') }),
      ]),
      reg,
    ).every(x => x[0] === 'INVALID_NODE'),
  )
})

test('an island of a declarative plug-in does not run, and one of a framed plug-in runs in a frame, not in the page', () => {
  const p = one(siteWith([island('a')]), registryWith(counter(), 'declarative'))
  assert.equal(p.code, 'POLICY_VIOLATION')
  assert.match(p.message, /declarative/)
  // framed (a package) is a frame; asked to run in the page it is refused (frames.spec.ts has the cases)
  assert.deepEqual(
    validateSite(siteWith([island('a')]), registryWith(counter(), 'framed')),
    [],
  )
  const asked = one(
    siteWith([island('a', { run: 'in-page' })]),
    registryWith(counter(), 'framed'),
  )
  assert.equal(asked.code, 'POLICY_VIOLATION')
  assert.equal(asked.path, 'props.run')
})

test('an island that loads from a source needs the site to have declared it', () => {
  const reg = registryWith(counter({ sources: ['items'] }))
  const p = one(siteWith([island('a')]), reg)
  assert.equal(p.code, 'UNKNOWN_SOURCE')
  assert.deepEqual(
    validateSite(
      siteWith([island('a')], {
        backends: [{ name: 'api', url: 'https://api.example.com' }],
        liveSources: [{ name: 'items', backend: 'api', path: '/items' }],
      }),
      reg,
    ),
    [],
  )
})

test('an island holds the fallback, not another island', () => {
  const p = one(
    siteWith([island('a', {}, { children: [island('b')] })]),
    registryWith(counter()),
  )
  assert.equal(p.nodeId, 'b')
  assert.match(p.message, /inside another island/)
})

test('a persistent island: no trigger inside, one to a page, not in a repeat', () => {
  const reg = registryWith(counter({ persistent: true }))
  assert.deepEqual(validateSite(siteWith([island('a')]), reg), [])
  const on = [{ on: 'click', do: { set: 'x', to: 'y' } }] as never
  const persistentOnly = (doc: SiteDocument) =>
    validateSite(doc, reg).filter(p => /persistent/.test(p.message))
  const button: Node = {
    id: 't',
    kind: 'button',
    name: 't',
    slot: {},
    props: { label: 'x' },
    on,
  }
  const t = persistentOnly(siteWith([island('a', {}, { children: [button] })]))
  assert.equal(t.length, 1)
  assert.equal(t[0]!.code, 'INVALID_NODE')
  assert.equal(persistentOnly(siteWith([island('a', {}, { on })])).length, 1)
  // twice on one page, and once in the page with once in the footer
  assert.match(
    one(siteWith([island('a'), island('b')]), reg).message,
    /used twice/,
  )
  const withFooter = siteWith([island('a')])
  withFooter.footer = { ...withFooter.footer, children: [island('f')] }
  assert.match(one(withFooter, reg).message, /used twice/)
  // the same island on two different pages is the point of it
  assert.deepEqual(
    validateSite(twoPages([island('a')], [island('b')]), reg),
    [],
  )
  // a repeat holds copies
  const list = (child: Node): Node => ({
    id: 'r',
    kind: 'list',
    name: 'r',
    slot: {},
    repeat: { source: 'projects' },
    children: [child],
  })
  const inRepeat = persistentOnly(
    siteWith([
      list({
        id: 'c',
        kind: 'column',
        name: 'c',
        slot: {},
        children: [island('a')],
      }),
    ]),
  )
  assert.equal(inRepeat.length, 1)
  assert.match(inRepeat[0]!.message, /repeating/)
})

test('a non-persistent island may be used any number of times', () => {
  assert.deepEqual(
    validateSite(siteWith([island('a'), island('b')]), registryWith(counter())),
    [],
  )
})

test('createRegistry keeps the packages a person approved, as copies', () => {
  const src = { items: 'x' }
  const pk = { name: '@a/b', trusted: true as const, sources: src }
  const r = createRegistry({ packages: [pk] })
  src.items = 'changed'
  assert.deepEqual(r.package('@a/b'), {
    name: '@a/b',
    trusted: true,
    sources: { items: 'x' },
  })
  assert.equal(r.package('nope'), undefined)
  assert.equal(createRegistry().package('@a/b'), undefined)
})

// a component's island part, and a use that sets it to another island: the part is checked as the use puts it together
const withUse = (set: Record<string, unknown>) => {
  const doc = siteWith([
    {
      id: 'use',
      kind: 'instance',
      name: 'use',
      slot: {},
      component: 'box1',
      set,
    } as Node,
  ])
  doc.components = [
    {
      id: 'box1',
      name: 'Box',
      root: island('part'),
      props: [],
      variants: [],
    },
  ] as never
  return doc
}

test('an island a component use sets to another island is checked as the use puts it together', () => {
  const reg = createRegistry()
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
  assert.deepEqual(validateSite(withUse({}), reg), [])
  const overridden = (props: Record<string, unknown>) => {
    const doc = withUse({})
    ;(doc.pages[0]!.root.children![0] as Node).overrides = {
      part: { props },
    } as never
    return validateSite(doc, reg)
  }
  // a package's island runs framed, so naming it is fine; asking it to run in the page is not
  assert.deepEqual(overridden({ island: 'foreign' }), [])
  const asked = overridden({ island: 'foreign', run: 'in-page' })
  assert.deepEqual(
    asked.map(p => [p.code, p.path]),
    [['POLICY_VIOLATION', 'props.run']],
  )
  assert.equal(asked[0]!.nodeId, 'use')
  assert.equal(overridden({ island: 'nope' })[0]!.code, 'UNKNOWN_BLOCK')
  assert.deepEqual(overridden({ run: 'framed' }), [])
  assert.equal(overridden({ settings: { start: 99 } })[0]!.code, 'INVALID_NODE')
  assert.deepEqual(overridden({ settings: { start: 3 } }), [])
})

test('acts are refused anywhere but an in-page island that declares them', () => {
  const acting = registryWith(
    counter({
      acts: [{ name: 'total', description: 'Read the total.', class: 'read' }],
    }),
  )
  const refused = (doc: SiteDocument, id: string) =>
    assert.deepEqual(check(doc, acting), [['INVALID_NODE', id, 'acts']])
  const page = (n: Node) => siteWith([n])
  const acts = ['total']
  refused(page(text('t', 'x', { acts })), 't')
  refused(page(island('i', { run: 'framed' }, { acts })), 'i')
  refused(
    page(island('i', {}, { acts, tool: { name: 'a', description: 'b' } })),
    'i',
  )
  refused(page(island('i', {}, { acts: ['nope'] })), 'i')
  refused(page(island('i', {}, { acts: [{ act: 'nope' }] })), 'i')
  refused(page(island('i', {}, { acts: [] })), 'i')
  refused(page(island('i', {}, { acts: 'total' as never })), 'i')
  refused(withUses(1, { acts }), 'u1')
  assert.deepEqual(validateSite(page(island('i', {}, { acts })), acting), [])
  const own = { act: 'total', name: 'sum', description: 'Read the sum.' }
  assert.deepEqual(
    validateSite(page(island('i', {}, { acts: [own] })), acting),
    [],
  )
  for (const [entry, path, message] of [
    [
      { ...own, when: 1 },
      'acts.0',
      /its name, or \{ act, name, description, when: /,
    ],
    [{ ...own, name: 'a b' }, 'acts.0.name', /A tool name is/],
    [{ ...own, name: 5 }, 'acts.0.name', /A tool name is/],
    [{ ...own, description: '<b>' }, 'acts.0.description', /plain text/],
  ] as const) {
    const [first, ...rest] = validateSite(
      page(island('i', {}, { acts: [entry as never] })),
      acting,
    )
    assert.equal(first!.path, path)
    assert.match(first!.message, message)
    assert.deepEqual(rest, [])
  }

  // a use may frame the island a part names, acts and all
  const framed = withUses(1, {
    overrides: { part: { props: { run: 'framed' } } },
  })
  framed.components[0]!.root.acts = acts
  assert.deepEqual(check(framed, acting), [['INVALID_NODE', 'u1', 'acts']])
})

test('a persistent island duplicated across header and footer is refused even when no page carries it', () => {
  const reg = registryWith(counter({ persistent: true }))
  const doc = siteWith([text('t', 'Hi')])
  doc.header = { ...doc.header, children: [island('h')] }
  doc.footer = { ...doc.footer, children: [island('f')] }
  const ps = validateSite(doc, reg)
  assert.equal(ps.length, 1)
  assert.equal(ps[0]!.nodeId, 'f')
  assert.match(ps[0]!.message, /used twice/)
})

test('an island nested inside another island fallback through a component use is refused', () => {
  const reg = registryWith(counter())
  const doc = withUses(0)
  doc.pages[0]!.root.children = [
    island(
      'outer',
      {},
      {
        children: [
          {
            id: 'u1',
            kind: 'instance',
            name: 'u1',
            slot: {},
            component: 'box1',
          } as Node,
        ],
      },
    ),
  ]
  const ps = validateSite(doc, reg)
  assert.equal(ps.length, 1)
  assert.match(ps[0]!.message, /inside another island/)
})

test('an island the host of a surface draws is refused on a page, and takes nothing of a module', () => {
  const host = (more: object = {}) =>
    ({ name: 'map', drawn: 'host', size: { h: 320 }, ...more }) as never
  const p = one(
    siteWith([island('a', { island: 'map' })]),
    registryWith(host()),
  )
  assert.deepEqual(
    [p.message, p.path],
    [
      'The island "map" is drawn by the host of a surface; a page has none.',
      'props.island',
    ],
  )
  for (const [more, path, message] of [
    [
      { module: 'x' },
      'module',
      'An island the host draws has no module, budget or load.',
    ],
    [
      { budget: 1 },
      'budget',
      'An island the host draws has no module, budget or load.',
    ],
    [
      { load: 'now' },
      'load',
      'An island the host draws has no module, budget or load.',
    ],
    [{ sources: ['a'] }, 'sources', 'An island the host draws has no sources.'],
    [{ acts: [] }, 'acts', 'An island the host draws has no acts.'],
    [
      { size: {} },
      'size.h',
      'Its size needs "h", the pixels it reserves (1 to 4000).',
    ],
  ] as const)
    assert.deepEqual(islandProblems(host(more))[0], {
      code: 'INVALID_NODE',
      message,
      path,
    })
  assert.ok(
    islandProblems({ ...counter(), drawn: 'page' }).some(
      x => x.path === 'drawn',
    ),
  )
  // and a compile that skips validation writes only the fallback
  const page = compileSite(siteWith([island('a', { island: 'map' })]), {
    registry: registryWith(host()),
  })
  assert.ok(!page.files.some(f => /islands/.test(f.path)))
  // an agent of the site is not offered it
  const offered = (what: 'blocks' | 'kinds') =>
    JSON.stringify(catalogue(registryWith(host()), { what }))
  assert.doesNotMatch(offered('blocks'), /"map"/)
  assert.doesNotMatch(offered('kinds'), /"island"/)
  assert.deepEqual(
    one(siteWith([island('a', { island: 'nope' })]), registryWith(host()))
      .allowed,
    [],
  )
})
