import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Node, Problem, SiteDocument } from '../../src/document/index.ts'
import {
  MAX_OPS,
  MAX_REQUEST_CHARS,
  OP_NAMES,
  plan,
} from '../../src/ops/plan.ts'
import * as projection from '../../src/ops/projection.ts'
import type {
  Allow,
  ChangeRequest,
  Op,
  PlanResult,
} from '../../src/ops/types.ts'
import { validateSite } from '../../src/validate/index.ts'
import { OPERATIONS } from '../../src/ops/catalogue.ts'
import { diffAll } from '../../src/ops/diff.ts'
import {
  bigPage,
  kitRegistry,
  node,
  sampleRegistry,
  siteWith,
  text,
  twoPages,
} from '../kit.ts'
import { examplesFixture } from '../islandKit.ts'
import { card } from '../validate/helpers.ts'
import { API_VERSION } from '../../src/registry/index.ts'
import {
  mark,
  marker,
  markerRegistry,
  n as surfaceNode,
  PROFILE,
  surfaceDoc,
  surfaceRegistry,
} from '../surfaceKit.ts'

const reg = sampleRegistry()
const T = { page: 'home' }
const base = (): SiteDocument =>
  twoPages(
    [text('t1', 'One'), text('t2', 'Two'), node('b', 'box')],
    [text('a1', 'About')],
  )
const req = (ops: unknown[], more: object = {}): ChangeRequest =>
  ({ site: 's', baseRevision: 0, key: 'k', ops, ...more }) as ChangeRequest
const run = (
  ops: unknown[],
  doc = base(),
  allow?: Allow,
  more: object = {},
): PlanResult => plan(doc, reg, req(ops, more), allow)
const ok = (r: PlanResult) => {
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r
}
const refused = (r: PlanResult): Problem[] => {
  assert.ok(!r.ok, 'expected a refusal')
  return r.problems
}
const setText = (id: string, t: string, tree: object = T) => ({
  op: 'setText',
  tree,
  id,
  text: t,
})

test('a later operation uses an id an earlier one created', () => {
  const r = ok(
    run([
      {
        op: 'add',
        tree: T,
        parent: 'homeroot',
        index: 0,
        node: { kind: 'box', id: 'x1' },
      },
      {
        op: 'add',
        tree: T,
        parent: 'x1',
        index: 0,
        node: { kind: 'box', id: 'x2' },
      },
    ]),
  )
  assert.deepEqual(r.created, [
    { tree: T, id: 'x1' },
    { tree: T, id: 'x2' },
  ])
})

test('two pages swap slugs in one batch', () => {
  const r = ok(
    run([
      { op: 'setPage', page: 'home', slug: '/tmp' },
      { op: 'setPage', page: 'about', slug: '/' },
      { op: 'setPage', page: 'home', slug: '/about' },
    ]),
  )
  assert.deepEqual(
    r.doc.pages.map(p => p.slug),
    ['/about', '/'],
  )
})

test('a batch that ends invalid returns no document, and the problem carries the index of the last operation that changed its node', () => {
  // a text node given a level the kind does not allow
  const r = run([
    setText('t2', 'a'),
    setText('t1', 'b'),
    { op: 'setProps', tree: T, id: 't1', props: { level: 'h9' } },
    setText('t2', 'c'),
  ])
  const ps = refused(r)
  const hit = ps.find(p => p.nodeId === 't1')
  assert.ok(hit, JSON.stringify(ps))
  assert.equal(hit.op, 2)
})

test('bindData of showIf on homeroot is refused with op 0', () => {
  const ps = refused(
    run([
      {
        op: 'bindData',
        tree: T,
        id: 'homeroot',
        showIf: { from: 'site', field: 'open' },
      },
    ]),
  )
  assert.deepEqual(
    ps.map(p => [p.code, p.nodeId, p.path, p.op]),
    [['UNSUPPORTED_CAPABILITY', 'homeroot', 'showIf', 0]],
  )
})

test('a problem that names no node carries no index', () => {
  const ps = refused(
    run([
      { op: 'addPage', title: 'X', slug: '/dup' },
      { op: 'addPage', title: 'Y', slug: '/dup' },
    ]),
  )
  const dup = ps.filter(p => p.nodeId === undefined)
  assert.ok(dup.length > 0, JSON.stringify(ps))
  for (const p of dup) assert.equal(p.op, undefined)
})

test('a refusal stops the batch and carries its index', () => {
  const ps = refused(
    run([
      setText('t1', 'a'),
      setText('t2', 'b'),
      { op: 'remove', tree: T, id: 'nope' },
      setText('t1', 'c'),
    ]),
  )
  assert.equal(ps[0].op, 2)
  assert.ok(ps.every(p => p.op === 2))
})

test('201 operations: RESOURCE_LIMIT_EXCEEDED; 200 are planned', () => {
  const ops = (n: number) =>
    Array.from({ length: n }, (_, i) => setText('t1', `v${i}`))
  assert.equal(MAX_OPS, 200)
  const ps = refused(run(ops(201)))
  assert.equal(ps[0].code, 'RESOURCE_LIMIT_EXCEEDED')
  ok(run(ops(200)))
})

test('a request over 1,000,000 characters: RESOURCE_LIMIT_EXCEEDED', () => {
  assert.equal(MAX_REQUEST_CHARS, 1_000_000)
  // the surface's stream reads its line cap from the internal entry
  assert.equal(projection.MAX_REQUEST_CHARS, MAX_REQUEST_CHARS)
  const ps = refused(run([setText('t1', 'x'.repeat(1_000_001))]))
  assert.equal(ps[0].code, 'RESOURCE_LIMIT_EXCEEDED')
  // a cycle cannot be measured: refused, not thrown
  const loop: Record<string, unknown> = {}
  loop.me = loop
  assert.equal(refused(run([loop]))[0].code, 'INVALID_OPERATION')
})

const deepFreeze = <T>(v: T): T => {
  if (typeof v === 'object' && v !== null && !Object.isFrozen(v)) {
    Object.freeze(v)
    for (const x of Object.values(v)) deepFreeze(x)
  }
  return v
}
test('plan never changes its input', () => {
  const doc = deepFreeze(base())
  const before = structuredClone(doc)
  const request = deepFreeze(
    req([
      { op: 'setText', tree: T, id: 't1', text: 'z' },
      {
        op: 'insertBlock',
        tree: T,
        parent: 'homeroot',
        index: 0,
        block: 'demo',
        look: 'default',
        id: 'blk',
      },
      { op: 'makeComponent', tree: T, id: 'b', component: 'box1', name: 'Box' },
      { op: 'addPage', title: 'New', slug: '/new' },
    ]),
  )
  const reqBefore = structuredClone(request)
  ok(plan(doc, reg, request))
  assert.deepEqual(doc, before)
  assert.deepEqual(request, reqBefore)
})

test('allow is called once per operation with the working copy, and its problem becomes POLICY_VIOLATION with the given rule and the index', () => {
  const seen: [string, string][] = []
  const allow: Allow = (op, doc) => {
    const page = doc.pages[0]
    const t = (page.root.children ?? []).find(c => c.id === 't1')
    seen.push([(op as Op).op, JSON.stringify(t?.props)])
    if (seen.length === 2)
      return { code: 'INVALID_NODE', message: 'no way', rule: 'frozen' }
    return undefined
  }
  const ps = refused(
    run(
      [setText('t1', 'first'), setText('t1', 'second'), setText('t1', 'third')],
      base(),
      allow,
    ),
  )
  assert.equal(seen.length, 2)
  assert.ok(seen[1][1].includes('first'), 'second call sees the first result')
  assert.ok(!seen[0][1].includes('first'))
  assert.deepEqual(
    [ps[0].code, ps[0].rule, ps[0].message, ps[0].op],
    ['POLICY_VIOLATION', 'frozen', 'no way', 1],
  )
  // an allow that throws refuses
  const thrown = refused(
    run([setText('t1', 'a')], base(), () => {
      throw new Error('host bug')
    }),
  )
  assert.deepEqual(
    [thrown[0].code, thrown[0].rule, thrown[0].op],
    ['POLICY_VIOLATION', 'allow', 0],
  )
})

test('pages lists the affected pages', () => {
  assert.deepEqual(ok(run([setText('a1', 'x', { page: 'about' })])).pages, [
    'about',
  ])
  assert.deepEqual(
    ok(run([setText('t1', 'x'), setText('a1', 'y', { page: 'about' })])).pages,
    ['home', 'about'],
  )
})

test('created and changed are merged without duplicates, by tree and id', () => {
  const r = ok(
    run([
      setText('t1', 'a'),
      setText('t1', 'b'),
      {
        op: 'add',
        tree: T,
        parent: 'homeroot',
        index: 0,
        node: { kind: 'box', id: 'x1' },
      },
      { op: 'setProps', tree: T, id: 'x1', props: {}, name: 'Named' },
      {
        op: 'add',
        tree: T,
        parent: 'homeroot',
        index: 0,
        node: { kind: 'box', id: 'x2' },
      },
      { op: 'remove', tree: T, id: 'x2' },
      { op: 'remove', tree: T, id: 't2' },
    ]),
  )
  const key = (l: { tree: unknown; id: string }[]) => l.map(x => x.id)
  assert.ok(key(r.created).includes('x1'))
  assert.ok(!key(r.created).includes('x2'))
  assert.ok(!key(r.changed).includes('x1'), 'created, so not changed')
  assert.ok(!key(r.changed).includes('x2'))
  assert.ok(
    !key(r.changed).includes('t2'),
    'removed nodes are in the diff, not here',
  )
  assert.equal(key(r.changed).filter(i => i === 't1').length, 1)
})

const linked = (): SiteDocument => {
  const doc = base()
  doc.pages[0].root.children!.push(
    node('lk', 'box', [
      {
        ...text('lt', 'go'),
        props: { level: 'p', runs: [{ text: 'go', link: { page: '/about' } }] },
      },
    ]),
  )
  return doc
}
test('a link that now leads to no page is reported once, by node id', () => {
  const textOf = (r: PlanResult) => {
    const n = ok(r).notes.filter(x =>
      x.text.startsWith('These links now lead to no page'),
    )
    return n
  }
  const gone = textOf(run([{ op: 'removePage', page: 'about' }], linked()))
  assert.equal(gone.length, 1)
  assert.deepEqual(gone[0].ids, ['lt'])
  assert.equal(gone[0].kind, 'info')
  assert.equal(
    textOf(run([{ op: 'setPage', page: 'about', slug: '/other' }], linked()))
      .length,
    1,
  )
  assert.equal(
    textOf(run([{ op: 'setPage', page: 'about', on: false }], linked())).length,
    1,
  )
  assert.equal(textOf(run([setText('t1', 'x')], linked())).length, 0)
  const both = run(
    [
      { op: 'setPage', page: 'about', slug: '/other' },
      {
        op: 'setProps',
        tree: T,
        id: 'lt',
        props: { runs: [{ text: 'go', link: { page: '/other' } }] },
      },
    ],
    linked(),
  )
  assert.equal(textOf(both).length, 0)
})

const level = (tree: object, l: string) => ({
  op: 'setProps',
  tree,
  id: 'title',
  props: { level: l },
})
const shared = (...ids: string[]): SiteDocument => {
  const doc = base()
  doc.pages[0].root.children!.push(text('title', 'Title'))
  for (const id of ids) doc.components.push(card(id))
  return doc
}
test('a refusal names the operation that broke the node when a page and a component share a local id', () => {
  const C = { component: 'c1' }
  const opOf = (ops: unknown[]) =>
    refused(run(ops, shared('c1'))).filter(p => p.nodeId === 'title')
  assert.deepEqual(
    opOf([level(T, 'h2'), level(C, 'h9')]).map(p => p.op),
    [1],
  )
  assert.deepEqual(
    opOf([level(C, 'h9'), level(T, 'h2')]).map(p => p.op),
    [0],
  )
})
test('a refusal names the operation that broke the node when two components share a local id', () => {
  const c1 = { component: 'c1' }
  const c2 = { component: 'c2' }
  const opOf = (ops: unknown[]) =>
    refused(run(ops, shared('c1', 'c2'))).filter(p => p.nodeId === 'title')
  assert.deepEqual(
    opOf([level(c1, 'h2'), level(c2, 'h9')]).map(p => p.op),
    [1],
  )
  assert.deepEqual(
    opOf([level(c2, 'h9'), level(c1, 'h2')]).map(p => p.op),
    [0],
  )
})
test('a composed-check refusal names the operation on the right tree when a page and a component share a local id (even with effects projected)', () => {
  const doc = base()
  // put a motion effect on the page so `project(t.root)` replaces `t.root` before composed checks
  const pageMenu: Node = {
    ...node('m1', 'menu'),
    props: { which: 'menu', foldOn: 'phone' },
    motion: { trigger: 'load', effect: 'rise' } as never,
  }
  doc.pages[0].root.children!.push(pageMenu)
  const compMenu: Node = {
    ...node('m1', 'menu'),
    props: { which: 'menu' },
  }
  doc.components.push({
    id: 'c1',
    name: 'C1',
    props: [],
    variants: [],
    root: node('c1root', 'column', [compMenu]),
  })
  const C = { component: 'c1' }
  const opOf = (ops: unknown[]) =>
    refused(run(ops, doc)).filter(p => p.nodeId === 'm1')
  const validPage = {
    op: 'setProps',
    tree: T,
    id: 'm1',
    props: { toggle: 'icon' },
  }
  const badComp = {
    op: 'setProps',
    tree: C,
    id: 'm1',
    props: { toggle: 'icon' },
  }
  assert.deepEqual(
    opOf([validPage, badComp]).map(p => p.op),
    [1],
  )
  assert.deepEqual(
    opOf([badComp, validPage]).map(p => p.op),
    [0],
  )
})

const menuLinked = (): SiteDocument => {
  const doc = base()
  doc.pages[0].root.children!.push({
    ...node('mn', 'menu'),
    props: { which: 'menu', viewAll: { page: '/about' } },
  })
  return doc
}
const dead = (r: PlanResult) =>
  ok(r).notes.filter(x => x.text.startsWith('These links now lead to no page'))
test("a menu's view-all link that now leads to no page is reported by node id", () => {
  for (const op of [
    { op: 'removePage', page: 'about' },
    { op: 'setPage', page: 'about', slug: '/other' },
    { op: 'setPage', page: 'about', on: false },
  ]) {
    const n = dead(run([op], menuLinked()))
    assert.equal(n.length, 1, JSON.stringify(op))
    assert.deepEqual(n[0].ids, ['mn'])
  }
  assert.equal(dead(run([setText('t1', 'x')], menuLinked())).length, 0)
})
test('page links in instance set, instance overrides, component prop defaults and variant patches are reported when a page goes away', () => {
  const doc = base()
  doc.components.push({
    id: 'cta',
    name: 'CTA',
    props: [
      {
        key: 'go',
        label: 'Go',
        type: 'link',
        part: 'btn',
        field: 'link',
        default: { page: '/about' },
      },
      {
        key: 'copy',
        label: 'Copy',
        type: 'text',
        part: 'txt',
        field: 'text',
      },
      {
        key: 'look',
        label: 'Look',
        type: 'choice',
        options: ['a', 'b'],
      },
    ],
    variants: [
      {
        when: { look: 'b' },
        patch: {
          altbtn: { props: { link: { page: '/about' } } },
        },
      },
    ],
    root: node('ctaroot', 'column', [
      { ...node('btn', 'button'), props: { label: 'Go' } },
      { ...node('altbtn', 'button'), props: { label: 'Alt' } },
      text('txt', 'Hi'),
    ]),
  })
  doc.pages[0].root.children!.push(
    {
      id: 'uset',
      kind: 'instance',
      name: 'uset',
      slot: {},
      component: 'cta',
      set: {
        go: { page: '/about' },
        copy: [{ text: 'Read', link: { page: '/about' } }],
      },
    } as Node,
    {
      id: 'uov',
      kind: 'instance',
      name: 'uov',
      slot: {},
      component: 'cta',
      overrides: {
        btn: { props: { link: { page: '/about' } } },
      },
    } as Node,
  )
  for (const op of [
    { op: 'removePage', page: 'about' },
    { op: 'setPage', page: 'about', slug: '/other' },
    { op: 'setPage', page: 'about', on: false },
  ]) {
    const n = dead(run([op], doc))
    assert.equal(n.length, 1, JSON.stringify(op))
    assert.deepEqual(n[0].ids, ['uset', 'uov', 'btn', 'altbtn'])
  }
})
test("a menu's view-all link retargeted in the same batch is not reported", () => {
  const r = run(
    [
      { op: 'setPage', page: 'about', slug: '/other' },
      {
        op: 'setProps',
        tree: T,
        id: 'mn',
        props: { viewAll: { page: '/other' } },
      },
    ],
    menuLinked(),
  )
  assert.equal(dead(r).length, 0)
})
test('a run link and a view-all link to the missing page are reported together, once each', () => {
  const doc = linked()
  doc.pages[0].root.children!.push({
    ...node('mn', 'menu'),
    props: { which: 'menu', viewAll: { page: '/about' } },
  })
  const n = dead(run([{ op: 'removePage', page: 'about' }], doc))
  assert.equal(n.length, 1)
  assert.deepEqual(n[0].ids, ['lt', 'mn'])
})

test('a valid document stays valid after every accepted batch', () => {
  const batches: unknown[][] = [
    [setText('t1', 'x')],
    [
      {
        op: 'add',
        tree: T,
        parent: 'homeroot',
        index: 1,
        node: { kind: 'box' },
      },
    ],
    [{ op: 'move', tree: T, id: 't2', parent: 'b', index: 0 }],
    [{ op: 'remove', tree: T, id: 't2' }],
    [{ op: 'setHidden', tree: T, id: 't1', layout: 'phone', hidden: true }],
    [
      {
        op: 'insertBlock',
        tree: T,
        parent: 'homeroot',
        index: 0,
        block: 'demo',
        look: 'default',
      },
    ],
    [{ op: 'makeComponent', tree: T, id: 'b', component: 'box1', name: 'Box' }],
    [{ op: 'addPage', title: 'N', slug: '/n' }],
    [{ op: 'movePage', page: 'about', index: 0 }],
    [{ op: 'setSite', name: 'Other' }],
    [{ op: 'setProps', tree: T, id: 't1', props: {}, name: 'Renamed' }],
    [{ op: 'setPage', page: 'about', title: 'Other title' }],
    [{ op: 'removePage', page: 'about' }],
  ]
  for (const ops of batches) {
    const r = ok(run(ops))
    assert.deepEqual(validateSite(r.doc, reg), [], JSON.stringify(ops))
  }
})

for (const bad of [
  { op: 'paint' },
  { op: 'remove' },
  { op: 'remove', tree: { page: 'nope' }, id: 'x' },
  {
    op: 'add',
    tree: { page: 'home' },
    parent: 'homeroot',
    index: -1,
    node: {},
  },
  {
    op: 'add',
    tree: { page: 'home' },
    parent: 'homeroot',
    index: 1.5,
    node: {},
  },
  null,
  7,
  'remove',
  [],
])
  test(`malformed operation ${JSON.stringify(bad)} is INVALID_OPERATION with op 0 and no throw`, () => {
    const ps = refused(run([bad]))
    assert.equal(ps[0].code, 'INVALID_OPERATION')
    assert.equal(ps[0].op, 0)
    assert.ok(!/\n\s+at /.test(ps[0].message), 'no stack trace')
  })

test('OP_NAMES lists the operations in table order, each once', () => {
  assert.deepEqual(
    [...OP_NAMES],
    [
      'add',
      'remove',
      'replace',
      'move',
      'setProps',
      'setText',
      'setStyle',
      'setHidden',
      'setSlot',
      'setRequired',
      'bindData',
      'setStates',
      'setMotion',
      'insertBlock',
      'setBlockSetting',
      'updateBlock',
      'makeComponent',
      'setInstance',
      'detach',
      'removeComponent',
      'addPage',
      'removePage',
      'setPage',
      'movePage',
      'setSite',
      'setLook',
      'setSiteStyles',
      'setFonts',
      'addCustomEffect',
      'setBackends',
      'setOrigins',
      'setValues',
      'setLiveSources',
      'setLive',
      'setGrants',
      'setAgents',
      'setTool',
      'setActs',
    ],
  )
  assert.equal(new Set(OP_NAMES).size, OP_NAMES.length)
})

test('a refusal carries problems and no document, whichever step refused', () => {
  const veto: Allow = () => ({ code: 'POLICY_VIOLATION', message: 'no' })
  for (const r of [
    run([], base(), undefined, { ops: 'x' }), // the shape of the request
    run([{ op: 'paint' }]), // an unknown operation
    run([setText('nope', 'x')]), // an operation refuses
    run([setText('t1', 'ok')], base(), veto), // allow refuses
    run([{ op: 'setProps', tree: T, id: 't1', props: { level: 'h9' } }]), // validation refuses at the end
  ]) {
    assert.ok(!r.ok)
    assert.equal('doc' in r, false)
    assert.ok(r.problems.length > 0)
  }
})

test('an unknown operation name lists the allowed names', () => {
  assert.equal(OP_NAMES.length, 38)
  const ps = refused(run([{ op: 'paint' }]))
  assert.deepEqual(ps[0].allowed, OP_NAMES)
})

test('ops that is not a list, a missing key, a fractional baseRevision: INVALID_OPERATION, no throw', () => {
  for (const r of [
    run([], base(), undefined, { ops: 'x' }),
    run([], base(), undefined, { key: undefined }),
    run([], base(), undefined, { key: '' }),
    run([], base(), undefined, { key: 'k'.repeat(201) }),
    run([], base(), undefined, { baseRevision: 1.5 }),
    plan(base(), reg, null as unknown as ChangeRequest),
  ])
    assert.equal(refused(r)[0].code, 'INVALID_OPERATION')
  ok(run([setText('t1', 'x')], base(), undefined, { key: 'k'.repeat(200) }))
})

test('hostile input is refused through plan with the operation index', () => {
  // a payload holding a function
  const fn = refused(
    run([
      setText('t1', 'ok'),
      {
        op: 'add',
        tree: T,
        parent: 'homeroot',
        index: 0,
        node: { kind: 'box', props: { f: () => 1 } },
      },
    ]),
  )
  assert.deepEqual([fn[0].code, fn[0].op], ['INVALID_OPERATION', 1])
  // a malformed style.when in the input document
  const doc = base()
  ;(doc.pages[0].root.children![0] as Node).style = { when: 'x' } as never
  const when = refused(
    run(
      [
        {
          op: 'setStyle',
          tree: T,
          id: 't1',
          layer: { when: { state: 's', is: 'v' } },
          decl: { gap: 1 },
        },
      ],
      doc,
    ),
  )
  assert.deepEqual([when[0].code, when[0].op], ['INVALID_OPERATION', 0])
})

test('planning 50 operations on a 2,000-node page', t => {
  const doc = bigPage(2000)
  const ops = Array.from({ length: 50 }, (_, i) =>
    setText(`t${i}x0`, `new ${i}`),
  )
  const t0 = performance.now()
  const r = plan(doc, reg, req(ops))
  const ms = Math.round(performance.now() - t0)
  t.diagnostic(`plan50: ${ms} ms`)
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems.slice(0, 2)))
})

const hostile: [string, () => unknown][] = [
  [
    'a Proxy whose getPrototypeOf throws',
    () =>
      new Proxy(
        {},
        {
          getPrototypeOf() {
            throw new Error('trap')
          },
          get() {
            throw new Error('trap')
          },
        },
      ),
  ],
  [
    'an Error whose message getter throws',
    () =>
      Object.defineProperty(new Error('x'), 'message', {
        get() {
          throw new Error('inner')
        },
      }),
  ],
  [
    'an Error whose message is an object',
    () => Object.assign(new Error('x'), { message: { a: 1 } }),
  ],
  ['null', () => null],
  ['a Symbol', () => Symbol('s')],
]
for (const [name, make] of hostile)
  test(`a thrown ${name} is refused with a string message`, () => {
    const viaOp = refused(
      run([
        {
          get op(): string {
            throw make()
          },
        },
      ]),
    )
    const viaAllow = refused(
      run([setText('t1', 'a')], base(), () => {
        throw make()
      }),
    )
    for (const p of [viaOp[0], viaAllow[0]]) {
      assert.equal(typeof p.message, 'string')
      assert.ok(p.message.length > 0 && p.message.length <= 400)
    }
    assert.equal(viaAllow[0].op, 0)
    assert.equal(viaOp[0].code, 'INVALID_OPERATION')
    assert.equal(viaAllow[0].code, 'POLICY_VIOLATION')
  })

test('the note lists every new dead link, not one that was dead before', () => {
  const dead = (r: PlanResult) =>
    ok(r)
      .notes.filter(x => x.text.startsWith('These links now lead'))
      .flatMap(x => x.ids)
  const retarget = (slug: string) => ({
    op: 'setProps',
    tree: T,
    id: 'lt',
    props: { runs: [{ text: 'go', link: { page: slug } }] },
  })
  // retargeted to a missing slug
  assert.deepEqual(dead(run([retarget('/nowhere')], linked())), ['lt'])
  // a new node with a link to a missing page
  assert.deepEqual(
    dead(
      run([
        {
          op: 'add',
          tree: T,
          parent: 'homeroot',
          index: 0,
          node: {
            kind: 'text',
            id: 'nw',
            props: {
              level: 'p',
              runs: [{ text: 'x', link: { page: '/gone' } }],
            },
          },
        },
      ]),
    ),
    ['nw'],
  )
  // already dead before the batch: not listed
  const before = linked()
  before.pages[1].on = false
  assert.deepEqual(dead(run([setText('t1', 'x')], before)), [])
})

test('after plan, created and changed are the ids of the diff, for every operation', () => {
  const fixture = examplesFixture()
  const { registry } = fixture
  const pair = (t: unknown, id: string) => `${JSON.stringify(t)}|${id}`
  let { doc } = fixture
  let seen = 0
  for (const [i, entry] of OPERATIONS.entries()) {
    const r = plan(doc, registry, req([entry.example], { key: `k${i}` }))
    assert.ok(r.ok, `${entry.op}: ${JSON.stringify(!r.ok && r.problems)}`)
    const d = diffAll(doc, r.doc)
    const added = d.trees.flatMap(t => t.added.map(id => pair(t.tree, id)))
    const other = d.trees.flatMap(t =>
      [...t.moved, ...t.changed.map(c => c.id)].map(id => pair(t.tree, id)),
    )
    const created = r.created.map(c => pair(c.tree, c.id))
    const changed = r.changed.map(c => pair(c.tree, c.id))
    assert.deepEqual(
      [...created].sort(),
      [...added].sort(),
      `${entry.op}: created`,
    )
    assert.deepEqual(
      [...changed].sort(),
      [...new Set(other)].filter(x => !added.includes(x)).sort(),
      `${entry.op}: changed`,
    )
    // a removed node is in neither list, and no node is in both
    for (const t of d.trees)
      for (const id of t.removed) {
        assert.ok(!created.includes(pair(t.tree, id)), entry.op)
        assert.ok(!changed.includes(pair(t.tree, id)), entry.op)
      }
    assert.ok(!changed.some(c => created.includes(c)), entry.op)
    seen += created.length + changed.length
    doc = r.doc
  }
  assert.ok(
    seen > 20,
    'the chain must change nodes for the test to mean something',
  )
})

test('setMotion replaces the whole value, validates the final batch, and null unsets', () => {
  const doc = deepFreeze(base())
  const at = { op: 'setMotion', tree: T, id: 't1' }
  const motion = { trigger: 'hover', effect: 'rise', settings: { distance: 8 } }
  const r = ok(
    run(
      [
        { ...at, motion: {} },
        { ...at, motion },
      ],
      doc,
    ),
  )
  assert.deepEqual(r.changed, [{ tree: T, id: at.id }])
  const stored = r.doc.pages[0].root.children![0].motion
  assert.deepEqual(stored, motion)
  motion.settings.distance = 200
  assert.equal(
    stored.settings.distance,
    8,
    'the request no longer owns the value',
  )
  assert.equal(Object.hasOwn(doc.pages[0].root.children![0], 'motion'), false)
  assert.equal(
    Object.hasOwn(
      ok(run([{ ...at, motion: null }], r.doc)).doc.pages[0].root.children![0],
      'motion',
    ),
    false,
  )
  for (const bad of [at, { ...at, motion: [] }])
    assert.equal(refused(run([bad], r.doc))[0].code, 'INVALID_OPERATION')
})

test('a bad setMotion on a 41-character block descendant identifies its exact node, field and operation', () => {
  const rootId = 'a'.repeat(20)
  const id = `${rootId}.${'b'.repeat(20)}`
  const doc = siteWith([
    {
      ...node(rootId, 'column', [text(id, 'Title')]),
      origin: { block: 'demo', version: 1, look: 'default' },
    },
    text('other', 'Other'),
  ])
  assert.deepEqual(validateSite(doc, reg), [])
  const ps = refused(
    run(
      [
        setText('other', 'New'),
        {
          op: 'setMotion',
          tree: T,
          id,
          motion: {
            trigger: 'load',
            steps: [
              {
                target: 'self',
                from: { opacity: 0 },
                to: { opacity: 1 },
                durationMs: -1,
              },
            ],
          },
        },
        setText('other', 'Last'),
      ],
      doc,
    ),
  )
  assert.deepEqual(
    ps.map(p => [p.nodeId, p.path, p.op]),
    [[id, 'motion.steps.0.durationMs', 1]],
  )
  const malformed = 'X'.repeat(41)
  const custom = sampleRegistry()
  custom.use({
    name: 'policies',
    version: 1,
    api: [API_VERSION],
    runs: ['build'],
    trust: 'declarative',
    rules: [
      {
        name: 'caption',
        check: () => [
          { code: 'POLICY_VIOLATION', message: 'Caption locked.', nodeId: id },
        ],
      },
    ],
  })
  assert.deepEqual(
    refused(
      plan(doc, custom, req([setText('other', 'First'), setText(id, 'Title')])),
    ).map(p => [p.nodeId, p.op, p.rule]),
    [[id, 1, 'caption']],
  )
  assert.equal(
    validateSite(siteWith([text(malformed, 'Bad')]), reg).find(
      p => p.path === 'id',
    )?.nodeId,
    malformed.slice(0, 40),
  )
})

test('add does not report the parent as changed, and remove names no id (the diff has it under removed)', () => {
  const add = ok(
    run([
      {
        op: 'add',
        tree: T,
        parent: 'homeroot',
        index: 0,
        node: { kind: 'box', id: 'x1' },
      },
    ]),
  )
  assert.deepEqual(add.created, [{ tree: T, id: 'x1' }])
  assert.deepEqual(add.changed, [])
  const rm = ok(run([{ op: 'remove', tree: T, id: 't1' }]))
  assert.deepEqual(rm.created, [])
  assert.deepEqual(rm.changed, [])
  // a text set to the same words changes nothing, and the diff is empty
  const same = ok(run([setText('t1', 'One')]))
  assert.deepEqual(same.changed, [])
  assert.deepEqual(same.pages, [])
})

test('an operation that cannot be written as JSON is refused with its own index, not without one', () => {
  const cyc: Record<string, unknown> = {}
  cyc.self = cyc
  for (const bad of [cyc, { n: 1n }]) {
    const ps = refused(
      run([
        setText('t1', 'a'),
        setText('t2', 'b'),
        { op: 'setText', tree: T, id: 't1', text: bad },
      ]),
    )
    assert.deepEqual([ps[0].code, ps[0].op], ['INVALID_OPERATION', 2])
  }
})

test('a veto from allow is bound: only text fields are copied, a hostile result is still POLICY_VIOLATION', () => {
  const boom = {
    toString() {
      throw new Error('hostile')
    },
  }
  const one = (veto: unknown) =>
    refused(run([setText('t1', 'a')], base(), () => veto as never))[0]
  // fields of the wrong type are dropped, a text message is kept
  assert.deepEqual(
    one({
      code: 'INVALID_NODE',
      message: 'no way',
      rule: 'frozen',
      nodeId: 't1',
      path: 'props',
      allowed: ['a', 'b'],
      extra: 'dropped',
    }),
    {
      code: 'POLICY_VIOLATION',
      message: 'no way',
      rule: 'frozen',
      nodeId: 't1',
      path: 'props',
      allowed: ['a', 'b'],
      op: 0,
    },
  )
  assert.deepEqual(
    one({ message: 'm', rule: 5, nodeId: {}, path: [], allowed: 'x' }),
    {
      code: 'POLICY_VIOLATION',
      message: 'm',
      op: 0,
    },
  )
  // a message that is no text, an object whose toString throws, a getter that throws, a value that is no object
  for (const veto of [
    { message: boom },
    { message: 7 },
    { message: undefined },
    true,
    'no',
    {
      get message() {
        throw new Error('getter')
      },
    },
  ])
    assert.deepEqual(one(veto), {
      code: 'POLICY_VIOLATION',
      message: 'Not allowed.',
      op: 0,
    })
  // a long text is cut
  assert.ok(one({ message: 'x'.repeat(5000) }).message.length <= 500)
  // and a cut message ends with an ellipsis, so the cut shows; one that fits is kept whole
  const cut = one({ message: 'x'.repeat(5000) }).message
  assert.equal(cut.length, 500)
  assert.ok(cut.endsWith('\u2026'))
  assert.equal(one({ message: 'y'.repeat(500) }).message, 'y'.repeat(500))
})

test('an allow that throws a value with no message says so in words', () => {
  for (const thrown of [{}, undefined, null, Object.create(null)]) {
    const p = refused(
      run([setText('t1', 'a')], base(), () => {
        throw thrown
      }),
    )[0]
    assert.deepEqual([p.code, p.rule, p.op], ['POLICY_VIOLATION', 'allow', 0])
    assert.equal(p.message, 'allow failed: unknown error')
  }
})

test('setStyle align center on a text is accepted and stored as textAlign center', () => {
  const r = ok(
    run([
      {
        op: 'setStyle',
        tree: T,
        id: 't1',
        layer: 'base',
        decl: { align: 'center' },
      },
    ]),
  )
  assert.deepEqual(r.doc.pages[0].root.children![0].style, {
    base: { textAlign: 'center' },
  })
})

test('setStyle align stretch on a text is refused with the textAlign hint: one of start, center, end, justify, for example "start"', () => {
  const p = refused(
    run([
      {
        op: 'setStyle',
        tree: T,
        id: 't1',
        layer: 'base',
        decl: { align: 'stretch' },
      },
    ]),
  )
  assert.ok(
    p.some(x =>
      x.message.includes(
        'use textAlign, which takes one of start, center, end, justify, for example "start"',
      ),
    ),
    JSON.stringify(p),
  )
})

test('moving a motion target outside its owner blames the move op index', () => {
  const p = refused(
    run([
      {
        op: 'move',
        tree: T,
        id: 't1',
        parent: 'b',
        index: 0,
      },
      {
        op: 'setMotion',
        tree: T,
        id: 'b',
        motion: {
          trigger: 'load',
          steps: [
            {
              target: { id: 't1' },
              from: { opacity: 0 },
              to: { opacity: 1 },
              durationMs: 200,
            },
          ],
        },
      },
      {
        op: 'move',
        tree: T,
        id: 't1',
        parent: 'root',
        index: 0,
      },
    ]),
  )
  assert.equal(p[0]?.op, 2)
})

test('an empty batch is refused', () => {
  const p = refused(run([]))
  assert.equal(p[0].code, 'INVALID_OPERATION')
  assert.equal(p[0].path, 'ops')
})

test('setTool is held to the tool name grammar', () => {
  const doc = siteWith([
    {
      id: 'go',
      kind: 'button',
      name: 'go',
      slot: {},
      props: { label: 'Go' },
      on: [{ on: 'click', do: { scrollTo: 't' } }],
    },
    text('t', 'x'),
  ])
  const named = (name: string) =>
    run(
      [
        {
          op: 'setTool',
          tree: T,
          id: 'go',
          tool: { name, description: 'Goes.' },
        },
      ],
      doc,
    )
  ok(named('go.now'))
  assert.match(refused(named('go now'))[0].message, /^A tool name is 1 to 128/)
})

const tree = { page: 'home' }
const act = { name: 'go', description: 'Go.' }
const surf = (ops: unknown[], doc = surfaceDoc()) =>
  plan(doc, surfaceRegistry(), req(ops), undefined, PROFILE)
const addButton = {
  op: 'add',
  tree,
  parent: 'homeroot',
  index: 0,
  node: { id: 'b', kind: 'button', props: { label: 'x' } },
}

test('setAction works with a profile and is unknown without one', () => {
  const r = ok(
    surf([addButton, { op: 'setAction', tree, id: 'b', action: act }]),
  )
  assert.deepEqual(r.doc.pages[0].root.children![0].action, act)
  const plain = refused(
    plan(
      surfaceDoc(),
      surfaceRegistry(),
      req([{ op: 'setAction', tree, id: 'b', action: act }]),
    ),
  )
  assert.equal(plain[0].code, 'INVALID_OPERATION')
  assert.deepEqual(plain[0].allowed, OP_NAMES)
  assert.equal(OP_NAMES.includes('setAction' as never), false)
})

test('a surface batch is judged by the surface rules, and blames its op', () => {
  const p = refused(
    surf([
      addButton,
      { op: 'setProps', tree, id: 'b', props: { command: 'close' } },
    ]),
  )
  assert.ok(
    p.some(x => x.rule === 'surface.overlay' && x.nodeId === 'b' && x.op === 1),
  )
})

test('no batch may create a node that carries required, by add or from a block', () => {
  for (const op of [
    {
      op: 'add',
      tree,
      parent: 'homeroot',
      index: 0,
      node: { id: 'fm', kind: 'form', required: true },
    },
    {
      op: 'add',
      tree,
      parent: 'homeroot',
      index: 0,
      node: {
        id: 'c',
        kind: 'column',
        children: [{ id: 'fm', kind: 'form', required: false }],
      },
    },
    {
      op: 'insertBlock',
      tree,
      parent: 'homeroot',
      index: 0,
      block: 'locked',
      look: 'default',
    },
  ]) {
    const p = refused(surf([op]))
    assert.deepEqual(
      [p[0].code, p[0].rule, p[0].op],
      ['POLICY_VIOLATION', 'surface.required', 0],
    )
  }
  ok(
    surf([
      {
        op: 'insertBlock',
        tree,
        parent: 'homeroot',
        index: 0,
        block: 'plainform',
        look: 'default',
      },
    ]),
  )
})

test('no batch may add or change a required value, by a block setting either', () => {
  const run = (ops: unknown[], doc = surfaceDoc()) =>
    plan(doc, markerRegistry(), req(ops), undefined, PROFILE)
  const insert = {
    op: 'insertBlock',
    tree,
    parent: 'homeroot',
    index: 0,
    block: 'marker',
    look: 'default',
    id: 'm',
  }
  const cases: [unknown[], SiteDocument, number][] = [
    [[insert, mark('m', true)], surfaceDoc(), 1],
    [[mark('m', true)], surfaceDoc(marker()), 0],
    [[mark('m', false)], surfaceDoc(marker()), 0],
    [[mark('m', true)], surfaceDoc(marker(false)), 0],
  ]
  for (const [ops, doc, op] of cases) {
    const p = refused(run(ops, doc))
    assert.deepEqual(
      [p[0].code, p[0].rule, p[0].nodeId, p[0].op],
      ['POLICY_VIOLATION', 'surface.required', 'm.fm', op],
    )
  }
  // taking a value away is a change too
  const unmark = { ...mark('m', true), key: 'unmark' }
  for (const required of [false, true]) {
    const p = refused(run([unmark], surfaceDoc(marker(required))))
    assert.deepEqual(
      [p[0].rule, p[0].nodeId, p[0].op, p[0].message],
      [
        'surface.required',
        'm.fm',
        0,
        'A surface batch cannot set "required" on "m.fm".',
      ],
    )
  }
  ok(run([unmark], surfaceDoc(marker())))
  // a document's own marks, untouched or written again with the same value, stay accepted
  ok(run([mark('m', true)], surfaceDoc(marker(true))))
  ok(run([addButton], surfaceDoc(marker(true))))
  ok(run([addButton], surfaceDoc(marker(false))))
})

const SURFACE_OPS = [
  'add',
  'setProps',
  'setText',
  'setStyle',
  'move',
  'remove',
  'setAction',
  'insertBlock',
  'setBlockSetting',
  'replace',
  'setStates',
  'bindData',
  'reset',
]

test('a renamed site lists every page in the receipt', () => {
  const r = ok(run([{ op: 'setSite', name: 'X' }]))
  assert.deepEqual(r.pages, ['home', 'about'])
})

test('with a profile only the surface operations exist', () => {
  const doc = surfaceDoc(surfaceNode('fm', 'form', { required: true }))
  for (const ops of [
    [
      { op: 'setRequired', tree, id: 'fm', required: false },
      { op: 'remove', tree, id: 'fm' },
    ],
    [{ op: 'updateBlock', tree, id: 'fm' }],
    [{ op: 'setSite', name: 'Other' }],
  ]) {
    const p = refused(surf(ops, doc))
    assert.deepEqual([p[0].code, p[0].op], ['INVALID_OPERATION', 0])
    assert.deepEqual(p[0].allowed, SURFACE_OPS)
  }
})

test('a marked form cannot be moved where it may not be drawn', () => {
  const form = surfaceNode('fm', 'form', { required: true, children: [] })
  const list = surfaceNode('l', 'list', {
    repeat: { source: 'tasks' },
    children: [surfaceNode('row', 'column', { children: [] })],
  })
  const column = surfaceNode('c', 'column', {
    showIf: { from: 'site', field: 'open' },
    children: [],
  })
  for (const [target, parent] of [
    [list, 'row'],
    [column, 'c'],
  ] as const) {
    const doc = surfaceDoc(target, form)
    assert.deepEqual(validateSite(doc, surfaceRegistry(), PROFILE), [])
    const p = refused(
      surf([{ op: 'move', tree, id: 'fm', parent, index: 0 }], doc),
    )
    assert.deepEqual(
      p.map(x => [x.code, x.rule, x.nodeId, x.op]),
      [['POLICY_VIOLATION', 'surface.required', 'fm', 0]],
    )
  }
})

test('a null profile is no profile', () => {
  const run = (ops: unknown[], doc = base()) =>
    plan(doc, reg, req(ops), undefined, null as never)
  ok(run([{ op: 'setRequired', tree: T, id: 't1', required: true }]))
  assert.deepEqual(
    refused(run([{ op: 'setAction', tree: T, id: 't1', action: act }]))[0]
      .allowed,
    OP_NAMES,
  )
  const site = surfaceDoc(surfaceNode('fm', 'form', { children: [] }))
  const gone = refused(
    plan(
      site,
      surfaceRegistry(),
      req([{ op: 'remove', tree, id: 'fm' }]),
      undefined,
      null as never,
    ),
  )
  assert.equal(gone[0].rule, 'required')
  // validation, too: a form hidden on a site stays a problem
  const hidden = surfaceDoc(
    surfaceNode('fm', 'form', { hide: { phone: true }, children: [] }),
  )
  const as = validateSite(hidden, surfaceRegistry())
  assert.equal(as[0]?.rule, 'required')
  assert.deepEqual(validateSite(hidden, surfaceRegistry(), null as never), as)
})

test('an entry of setValues that is not an object, and an op name that is not text, are refused with a path and no engine error', () => {
  const run = (op: unknown) =>
    plan(twoPages([], []), sampleRegistry(), {
      site: 's',
      baseRevision: 0,
      key: 'k',
      ops: [op],
    } as Parameters<typeof plan>[2])
  for (const values of [[null], [1]]) {
    const r = run({ op: 'setValues', values })
    assert.ok(!r.ok)
    assert.equal(r.problems[0].code, 'INVALID_DOCUMENT', JSON.stringify(r))
    assert.ok(r.problems[0].path, JSON.stringify(r))
  }
  const r = run({ op: { toString: 1 } })
  assert.ok(!r.ok)
  assert.equal(
    r.problems[0].message,
    'An operation needs "op", the name of the operation.',
  )
  assert.equal(r.problems[0].path, 'op')
  assert.equal(r.problems[0].op, 0)
})

test('another first language is told with the number of pages it changes, once for the batch', () => {
  const two = (...codes: string[]) => codes.map(code => ({ code }))
  const said = (was: string[], now: string[], more: unknown[] = []) =>
    ok(
      run([{ op: 'setSite', languages: two(...now) }, ...more], {
        ...base(),
        languages: two(...was),
      }),
    ).notes.map(n => n.text)
  const moved = (now: string, pages: string) =>
    `The first language is now "${now}", not "fa", and that changes the language of ${pages} without "lang".`
  const keep = ' To keep a page as it was, send setPage with lang "fa".'
  assert.deepEqual(said(['fa', 'en'], ['en', 'fa']), [
    moved('en', '2 pages') + keep,
  ])
  // dropped, there is no way to keep it
  assert.deepEqual(said(['fa', 'en'], ['en']), [moved('en', '2 pages')])
  assert.deepEqual(said(['fa'], []), [moved('en', '2 pages')])
  // a page with a language of its own is not counted, also when the batch gives it one
  const own = { op: 'setPage', page: 'home', lang: 'fa' }
  assert.deepEqual(said(['fa', 'en'], ['en', 'fa'], [own]), [
    moved('en', '1 page') + keep,
  ])
  const about = { ...own, page: 'about' }
  assert.deepEqual(said(['fa', 'en'], ['en', 'fa'], [own, about]), [])
  // the first one stays, or there was none to change
  assert.deepEqual(said(['fa', 'en'], ['fa', 'de', 'en']), [])
  assert.deepEqual(said([], ['fa', 'en']), [])
})

test('a refusal of what is left out, or is of another type, says so and shows no JavaScript word', () => {
  const messages = (op: object) => {
    const r = plan(base(), kitRegistry({ gpu: { enabled: true } }), req([op]))
    assert.ok(!r.ok, JSON.stringify(op))
    return r.problems.map(p => p.message)
  }
  const node = { kind: 'text', props: { runs: [{ text: 'x' }] } }
  for (const v of [undefined, { x: 1 }, { toString: 1 }]) {
    for (const op of [
      { op: 'add', tree: T, parent: v, index: 0, node },
      { op: 'move', tree: T, id: 't1', parent: v, index: 0 },
      { op: 'insertBlock', tree: T, parent: v, index: 0 },
    ])
      assert.deepEqual(messages(op), [
        'The operation needs "parent", the id of a block, as a text.',
      ])
    for (const op of ['setPage', 'removePage', 'movePage'])
      assert.deepEqual(messages({ op, page: v, index: 0 }), [
        'The operation needs "page", the id of a page, as a text.',
      ])
    assert.deepEqual(messages({ op: 'removeComponent', component: v }), [
      'The operation needs "component", the id of a component, as a text.',
    ])
    assert.deepEqual(
      messages({
        op: 'addCustomEffect',
        effect: { name: 'glow', settings: {}, source: v },
      }),
      ['A GPU effect needs "source", its shader as a text.'],
    )
  }
  assert.deepEqual(messages({ op: 'removePage', page: 'nope' }), [
    'No page "nope".',
  ])
})
