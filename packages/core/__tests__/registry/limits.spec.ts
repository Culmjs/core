import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BUDGETS } from '../../src/compile/budgets.ts'
import {
  compilePage,
  compileSite,
  type CompileOptions,
} from '../../src/compile/index.ts'
import { optionProblems } from '../../src/compile/page.ts'
import type { Component, Node, SiteDocument } from '../../src/document/index.ts'
import { API_VERSION, createRegistry } from '../../src/registry/index.ts'
import type { HostLimits, Registry } from '../../src/registry/index.ts'
import { plan } from '../../src/ops/index.ts'
import type { ChangeRequest } from '../../src/ops/index.ts'
import { validateSite } from '../../src/validate/index.ts'
import { counter, island } from '../islandKit.ts'
import { node, siteWith, text } from '../kit.ts'
import { PROFILE, SURFACE_PLUGIN, surfaceDoc } from '../surfaceKit.ts'

const links = { page: (s: string) => s, file: (id: string) => `/f/${id}` }
const host = (limits?: HostLimits) =>
  createRegistry(limits === undefined ? {} : { limits })

/** Columns `c<from>` to `c<to>`, each holding the next, the last holding `leaf`. */
const chain = (from: number, to: number, leaf: Node): Node => {
  let inner = leaf
  for (let i = to; i >= from; i--) inner = node(`c${i}`, 'column', [inner])
  return inner
}

/** A home page whose deepest node, `leaf`, is at `levels` (the page root is level 1). */
const plain = (levels: number, leaf: Node = text('leaf', 'x')) =>
  siteWith([chain(2, levels - 1, leaf)])

/**
 * A home page `levels` deep once its one component is filled in. Written, each tree is at most `levels - 2` deep: an instance at
 * `levels - 2` stands for the component's root, a column holding a text.
 */
const built = (levels: number): SiteDocument => {
  const comp = {
    id: 'k',
    name: 'K',
    root: node('kr', 'column', [node('kc', 'column', [text('kl', 'x')])]),
    props: [],
    variants: [],
  } as unknown as Component
  const use: Node = { ...node('u1', 'instance'), component: 'k' }
  return siteWith([chain(2, levels - 3, use)], { components: [comp] })
}

const page = (doc: SiteDocument, registry: Registry) =>
  compilePage(doc, 'home', { registry, links })

const NEST =
  'Nest fewer blocks, or raise limits.depth in culm.json (createRegistry({ limits }) for a host), 32 at most.'
const tooDeep = (registry: Registry, depth: number) => ({
  code: 'RESOURCE_LIMIT_EXCEEDED',
  message: `This layout is nested more than ${depth} deep. ${NEST}`,
  nodeId: 'leaf',
})
const depthRow = (doc: SiteDocument, registry: Registry) => {
  const r = page(doc, registry)
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r.problems
    .filter(p => p.path === 'depth')
    .map(p => [p.code, p.message])
}

test('a registry holds the effective ceilings, frozen; with no limits they are the ones of beta.2', () => {
  const r = host()
  assert.deepEqual(r.limits, {
    depth: BUDGETS.depth,
    appScripts: BUDGETS.appScripts,
  })
  assert.deepEqual(r.limits, { depth: 12, appScripts: 12_202 })
  assert.ok(Object.isFrozen(r.limits))
  assert.deepEqual(host({}).limits, { depth: 12, appScripts: 12_202 })
  assert.deepEqual(host({ depth: 17 }).limits, {
    depth: 17,
    appScripts: 12_202,
  })
  assert.deepEqual(host({ appScripts: 21_000 }).limits, {
    depth: 12,
    appScripts: 21_000,
  })
  // what the registry holds is its own: a later change to the caller's object moves nothing
  const given = { depth: 17 }
  const held = createRegistry({ limits: given })
  given.depth = 32
  assert.equal(held.limits.depth, 17)
  assert.throws(() => {
    ;(held.limits as { depth: number }).depth = 20
  })
})

test('(a) with no limits, a 13-deep page is refused as in beta.2', () => {
  const r = host()
  // nested as written: the validator refuses it, at the node past the ceiling
  assert.deepEqual(validateSite(plain(12), r), [])
  assert.deepEqual(validateSite(plain(13), r), [tooDeep(r, 12)])
  const c = page(plain(13), r)
  assert.ok(!c.ok)
  assert.deepEqual(c.problems, [tooDeep(r, 12)])
  // nested once its component is filled in: the page is built, and its depth ceiling is passed
  assert.deepEqual(validateSite(built(13), r), [])
  assert.deepEqual(depthRow(built(12), r), [])
  assert.deepEqual(depthRow(built(13), r), [
    [
      'RESOURCE_LIMIT_EXCEEDED',
      'depth is 13, the ceiling is 12: nest fewer blocks, or raise it with limits.depth in culm.json (createRegistry({ limits }) for a host), 32 at most.',
    ],
  ])
})

test('(b) with depth 17, a 17-deep page has no depth problem and an 18-deep one has it', () => {
  const r = host({ depth: 17 })
  assert.deepEqual(validateSite(plain(17), r), [])
  const ok = page(plain(17), r)
  assert.ok(ok.ok, JSON.stringify(!ok.ok && ok.problems))
  assert.deepEqual(ok.problems, [])
  assert.equal(ok.stats.depth, 17)
  assert.deepEqual(validateSite(plain(18), r), [tooDeep(r, 17)])
  assert.ok(!page(plain(18), r).ok)

  assert.deepEqual(depthRow(built(17), r), [])
  assert.deepEqual(depthRow(built(18), r), [
    [
      'RESOURCE_LIMIT_EXCEEDED',
      'depth is 18, the ceiling is 17: nest fewer blocks, or raise it with limits.depth in culm.json (createRegistry({ limits }) for a host), 32 at most.',
    ],
  ])
})

test('(c) with depth 17, the checks run below level 12', () => {
  // a node with a key no node has, at level 15
  const bad = { ...text('leaf', 'x'), bogus: 1 } as unknown as Node
  const raised = validateSite(plain(15, bad), host({ depth: 17 }))
  assert.ok(
    raised.some(p => p.code === 'INVALID_NODE' && p.nodeId === 'leaf'),
    JSON.stringify(raised),
  )
  assert.ok(!raised.some(p => p.code === 'RESOURCE_LIMIT_EXCEEDED'))
  // the default registry stops at the ceiling, and says only that
  assert.deepEqual(
    validateSite(plain(15, bad), host()).map(p => p.code),
    ['RESOURCE_LIMIT_EXCEEDED'],
  )

  // a site refuses `action` at level 15 too
  const button = {
    ...node('leaf', 'button'),
    props: { label: 'Go' },
    action: { name: 'go', description: 'Go.' },
  } as unknown as Node
  assert.deepEqual(
    validateSite(plain(15, button), host({ depth: 17 })).map(p => [
      p.code,
      p.nodeId,
      p.path,
    ]),
    [['POLICY_VIOLATION', 'leaf', 'action']],
  )

  // and a surface's rules hold at level 15
  const surfaceHost = createRegistry({ limits: { depth: 17 } })
  surfaceHost.use(SURFACE_PLUGIN)
  const deepIsland = surfaceDoc(
    chain(2, 14, { ...node('leaf', 'video'), props: { src: 'https://x.y/v' } }),
  )
  const found = validateSite(deepIsland, surfaceHost, {
    ...PROFILE,
    depth: 17,
  }).map(p => [p.code, p.rule, p.nodeId])
  assert.ok(
    found.some(([, rule, id]) => rule === 'surface.src' && id === 'leaf'),
    JSON.stringify(found),
  )
})

/** A page whose one island module is 15,000 bytes. */
const islands = (limits?: HostLimits) => {
  const head = 'export default function mount(el){el.textContent="0"}\n//'
  const module = head + 'x'.repeat(15_000 - head.length)
  assert.equal(new TextEncoder().encode(module).length, 15_000)
  const r = host(limits)
  r.use({
    name: 'isl',
    version: 1,
    api: [API_VERSION],
    runs: ['build'],
    trust: 'in-page',
    islands: [counter({ module, budget: 15_000 })],
  })
  return { doc: siteWith([island('a')]), registry: r }
}

test('(d) with appScripts 21000, island modules of 15,000 bytes pass; the default registry reports them', () => {
  const raised = islands({ appScripts: 21_000 })
  const ok = page(raised.doc, raised.registry)
  assert.ok(ok.ok, JSON.stringify(!ok.ok && ok.problems))
  assert.equal(ok.stats.scriptBytes.modules, 15_000)
  assert.deepEqual(
    ok.problems.filter(p => p.path === 'appScripts'),
    [],
  )

  const plainHost = islands()
  const over = page(plainHost.doc, plainHost.registry)
  assert.ok(over.ok)
  const s = over.stats.scriptBytes
  const measured = (s.islands ?? 0) + (s.modules ?? 0)
  assert.ok(measured > 15_000)
  assert.deepEqual(
    over.problems.filter(p => p.path === 'appScripts'),
    [
      {
        code: 'RESOURCE_LIMIT_EXCEEDED',
        path: 'appScripts',
        message: `appScripts is ${measured}, the ceiling is 12202: it counts the scripts and island modules the page loads; raise it with limits.appScripts in culm.json (createRegistry({ limits }) for a host), 48000 at most.`,
        measured,
        limit: 12_202,
      },
    ],
  )
})

test('(e) a limit out of range, or not a whole number, is refused when the registry is made', () => {
  const refused = (limits: unknown, message: string) =>
    assert.throws(
      () => createRegistry({ limits: limits as HostLimits }),
      (e: unknown) => e instanceof Error && e.message === message,
      JSON.stringify(limits),
    )
  const depth =
    'Registry refused: limits.depth must be a whole number from 12 to 32.'
  const app =
    'Registry refused: limits.appScripts must be a whole number from 12202 to 48000.'
  refused({ depth: 11 }, depth)
  refused({ depth: 33 }, depth)
  refused({ depth: 12.5 }, depth)
  refused({ depth: '17' }, depth)
  refused({ depth: Number.NaN }, depth)
  refused({ appScripts: 50_000 }, app)
  refused({ appScripts: 12_201 }, app)
  refused({ appScripts: 12_202.5 }, app)
  // the ends of each range are allowed
  for (const limits of [
    { depth: 12 },
    { depth: 32 },
    { appScripts: 12_202 },
    { appScripts: 48_000 },
  ])
    assert.doesNotThrow(() => createRegistry({ limits }))
  // a key the registry does not know, or limits that are not an object
  refused(
    { css: 20_000 },
    'Registry refused: limits holds depth and appScripts only.',
  )
  for (const bad of [null, 5, 'deep', [12]])
    refused(bad, 'Registry refused: limits holds depth and appScripts only.')
})

test('(f) compilePage and compileSite honour the registry limits', () => {
  const r = host({ depth: 17, appScripts: 21_000 })
  const site = (doc: SiteDocument, registry: Registry) =>
    compileSite(doc, { registry, links })
  // 17 deep as written, and 18 once filled in
  assert.deepEqual(site(plain(17), r).problems, [])
  assert.equal(site(plain(17), r).files.length > 0, true)
  assert.deepEqual(
    site(built(18), r).problems.map(p => [p.code, p.message]),
    [
      [
        'RESOURCE_LIMIT_EXCEEDED',
        'depth is 18, the ceiling is 17: nest fewer blocks, or raise it with limits.depth in culm.json (createRegistry({ limits }) for a host), 32 at most.',
      ],
    ],
  )
  assert.deepEqual(
    site(plain(17), host()).problems.map(p => [p.code, p.message]),
    [
      [
        'RESOURCE_LIMIT_EXCEEDED',
        `This layout is nested more than 12 deep. ${NEST}`,
      ],
    ],
  )
  // the island modules too
  const raised = islands({ appScripts: 21_000 })
  assert.deepEqual(site(raised.doc, raised.registry).problems, [])
  const plainHost = islands()
  assert.deepEqual(
    site(plainHost.doc, plainHost.registry).problems.map(p => p.code),
    ['RESOURCE_LIMIT_EXCEEDED'],
  )
})

test('(g) a compile option cannot move the depth ceiling', () => {
  const registry = host()
  for (const limits of [{ depth: 17 }, { appScripts: 21_000 }])
    assert.deepEqual(
      optionProblems({
        registry,
        limits: limits as CompileOptions['limits'],
      }).map(p => p.path),
      ['limits'],
    )
  const r = compilePage(plain(13), 'home', {
    registry,
    links,
    limits: { depth: 17 } as CompileOptions['limits'],
  })
  assert.ok(!r.ok)
  assert.ok(r.problems.some(p => p.path === 'limits'))
})

/** `plan` of one `add` of a column chain `levels` deep, ending in a text, under the page root (level 1). */
const addChain = (registry: Registry, levels: number) => {
  const subtree =
    levels === 1 ? text('leaf', 'x') : chain(2, levels, text('leaf', 'x'))
  return plan(siteWith(), registry, {
    site: 's',
    baseRevision: 0,
    key: 'k',
    ops: [
      {
        op: 'add',
        tree: { page: 'home' },
        parent: 'homeroot',
        index: 0,
        node: subtree,
      },
    ],
  } as unknown as ChangeRequest)
}

test('an added subtree may be as deep as the registry allows; the default registry refuses as in beta.2', () => {
  const said = (r: ReturnType<typeof addChain>) =>
    r.ok ? 'ok' : r.problems.map(p => [p.code, p.message].join(': ')).join('; ')
  const deep32 = host({ depth: 32 })
  for (const levels of [16, 20, 31])
    assert.equal(said(addChain(deep32, levels)), 'ok', `${levels} levels`)
  assert.match(
    said(addChain(deep32, 32)),
    /^RESOURCE_LIMIT_EXCEEDED: This layout is nested more than 32 deep\. .*limits\.depth in culm\.json/,
  )
  const deep17 = host({ depth: 17 })
  assert.equal(said(addChain(deep17, 16)), 'ok')
  assert.match(
    said(addChain(deep17, 17)),
    /^RESOURCE_LIMIT_EXCEEDED: This layout is nested more than 17 deep\. .*limits\.depth in culm\.json/,
  )
  // the default registry: as in beta.2
  const plainHost = host()
  assert.equal(said(addChain(plainHost, 11)), 'ok')
  assert.match(
    said(addChain(plainHost, 12)),
    /^RESOURCE_LIMIT_EXCEEDED: This layout is nested more than 12 deep\. .*limits\.depth in culm\.json/,
  )
  for (const levels of [16, 20])
    assert.match(
      said(addChain(plainHost, levels)),
      /^INVALID_OPERATION: ".*" is nested too deep\.$/,
      `${levels} levels`,
    )
})
