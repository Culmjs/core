import assert from 'node:assert/strict'
import test from 'node:test'
import { API_VERSION, hasSignIn, validateSite } from '../../src/index.ts'
import type {
  Live,
  LiveSource,
  Node,
  SiteDocument,
  SiteValue,
} from '../../src/index.ts'
import { card } from './helpers.ts'
import {
  node,
  projectsList,
  sampleRegistry,
  siteWith,
  text,
  twoPages,
} from '../kit.ts'

const reg = sampleRegistry()
const API = { name: 'api', url: 'https://api.example.com' }
const TOKEN: SiteValue = {
  name: 'token',
  type: 'text',
  initial: '',
  keep: 'tab',
  secret: { backend: 'api' },
}
const LOGIN: LiveSource = {
  name: 'login',
  backend: 'api',
  path: '/login',
  method: 'POST',
}
const field = (id: string, key?: string, input?: string): Node => ({
  id,
  kind: 'field',
  name: id,
  slot: {},
  props: { ...(key ? { key } : {}), ...(input ? { input } : {}) },
})
const SIGN_IN: Live = {
  source: 'login',
  load: 'submit',
  send: { email: { field: 'email' }, password: { field: 'password' } },
  then: [{ store: 'token', field: 'token' }, { goTo: 'home' }],
}
const form = (live?: unknown, kids?: Node[]): Node => ({
  id: 'f',
  kind: 'form',
  name: 'f',
  slot: {},
  ...(live === undefined ? {} : { live: live as Live }),
  children: kids ?? [
    field('em', 'email', 'email'),
    field('pw', 'password', 'password'),
  ],
})
const site = (
  children: Node[] = [form(SIGN_IN)],
  more: Partial<SiteDocument> = {},
) =>
  siteWith(children, {
    backends: [API],
    values: [TOKEN],
    liveSources: [LOGIN],
    ...more,
  })
const found = (doc: SiteDocument) =>
  validateSite(doc, reg).map(p => [p.code, p.nodeId, p.path])
const one = (
  doc: SiteDocument,
  code: string,
  path: string,
  nodeId?: string,
) => {
  const ps = validateSite(doc, reg)
  assert.equal(ps.length, 1, JSON.stringify(ps))
  assert.equal(ps[0]!.code, code)
  assert.equal(ps[0]!.path, path)
  if (nodeId) assert.equal(ps[0]!.nodeId, nodeId)
  return ps[0]!
}
const withLive = (live: unknown) => site([form(live)])

test('a sign-in site passes, and has sign-in', () => {
  assert.deepEqual(found(site()), [])
  assert.equal(hasSignIn(site()), true)
})

test('hasSignIn: a secret value or a password field, nothing else', () => {
  const plain = siteWith([form(undefined, [field('em', 'email', 'email')])])
  assert.equal(hasSignIn(plain), false)
  const pw = siteWith([form(undefined, [field('pw', 'password', 'password')])])
  assert.equal(hasSignIn(pw), true)
  assert.equal(hasSignIn(pw, pw.pages[0]), true)
  const two = twoPages(
    [text('a', 'x')],
    [form(undefined, [field('p', 'p', 'password')])],
  )
  assert.equal(hasSignIn(two, two.pages[0]), false)
  assert.equal(hasSignIn(two, two.pages[1]), true)
  assert.equal(hasSignIn(two), true)
  const secret = siteWith([], { backends: [API], values: [TOKEN] })
  assert.equal(hasSignIn(secret), true)
  const open = siteWith([], { values: [{ ...TOKEN, secret: undefined }] })
  delete open.values![0]!.secret
  assert.equal(hasSignIn(open), false)
})

test('a field key and input are checked', () => {
  one(
    site([form(undefined, [field('a', 'Email')])]),
    'INVALID_NODE',
    'props.key',
    'a',
  )
  one(
    site([form(undefined, [field('a', 'a', 'colour')])]),
    'INVALID_NODE',
    'props.input',
    'a',
  )
  one(
    site([form(undefined, [field('a', '__proto__')])]),
    'INVALID_NODE',
    'props.key',
    'a',
  )
})

test('two fields with one key in one form are INVALID_NODE; one key in two forms is fine', () => {
  one(
    site([form(undefined, [field('a', 'q'), field('b', 'q')])]),
    'INVALID_NODE',
    'props.key',
    'b',
  )
  const two: Node = { ...form(undefined, [field('c', 'q')]), id: 'g' }
  assert.deepEqual(found(site([form(undefined, [field('a', 'q')]), two])), [])
})

test('an unknown backend in a source is UNKNOWN_SOURCE at liveSources.0.backend', () => {
  one(
    site([form()], {
      liveSources: [{ ...LOGIN, backend: 'nope' }],
      values: [],
    }),
    'UNKNOWN_SOURCE',
    'liveSources.0.backend',
  )
})

for (const path of [
  '//evil.com',
  '/a?x=1#y',
  '/a?x=1',
  '/a#y',
  'login',
  '/a/../b',
  '/a b',
  '/a\\b',
])
  test(`the source path ${path} is POLICY_VIOLATION at liveSources.0.path`, () => {
    one(
      site([form()], { liveSources: [{ ...LOGIN, path }] }),
      'POLICY_VIOLATION',
      'liveSources.0.path',
    )
  })

test('a source takes a plain path, GET or POST and cookies:true only', () => {
  const s = (more: object) =>
    site([form()], { liveSources: [{ ...LOGIN, ...more }] })
  assert.deepEqual(
    found(s({ path: '/items/list', method: 'GET', cookies: true })),
    [],
  )
  one(s({ method: 'PUT' }), 'INVALID_DOCUMENT', 'liveSources.0.method')
  one(s({ cookies: false }), 'INVALID_DOCUMENT', 'liveSources.0.cookies')
  one(s({ name: 'Login' }), 'INVALID_DOCUMENT', 'liveSources.0.name')
  one(s({ extra: 1 }), 'INVALID_DOCUMENT', 'liveSources.0.extra')
  one(
    site([form()], { liveSources: [LOGIN, { ...LOGIN, path: '/b' }] }),
    'INVALID_DOCUMENT',
    'liveSources.1.name',
  )
})

test('a secret value is text kept for the view or the tab, for a declared backend', () => {
  const v = (more: object) =>
    site([form()], { values: [{ ...TOKEN, ...more }] })
  one(v({ keep: 'visits' }), 'POLICY_VIOLATION', 'values.0')
  one(v({ type: 'number', initial: 0 }), 'POLICY_VIOLATION', 'values.0')
  one(v({ type: 'boolean', initial: false }), 'POLICY_VIOLATION', 'values.0')
  one(
    v({ secret: { backend: 'nope' } }),
    'UNKNOWN_SOURCE',
    'values.0.secret.backend',
  )
  assert.deepEqual(found(v({ keep: 'tab' })), [])
})

test('a value has a name, a type, a start and a lifetime', () => {
  const v = (more: object, extra: object[] = []) =>
    site([form()], {
      values: [
        ...extra,
        { name: 'count', type: 'number', initial: 0, keep: 'tab', ...more },
      ] as SiteValue[],
    })
  assert.deepEqual(found(v({})), [])
  one(v({ name: 'Count' }), 'INVALID_DOCUMENT', 'values.0.name')
  for (const name of ['__proto__', 'constructor', 'prototype'])
    one(v({ name }), 'INVALID_DOCUMENT', 'values.0.name')
  one(v({ type: 'list' }), 'INVALID_DOCUMENT', 'values.0.type')
  one(v({ initial: 'x' }), 'INVALID_DOCUMENT', 'values.0.initial')
  one(v({ initial: Infinity }), 'INVALID_DOCUMENT', 'values.0.initial')
  one(v({ keep: 'forever' }), 'INVALID_DOCUMENT', 'values.0.keep')
  one(v({ extra: 1 }), 'INVALID_DOCUMENT', 'values.0.extra')
  one(v({ name: 'token' }, [TOKEN]), 'INVALID_DOCUMENT', 'values.1.name')
})

test('more than 32 values or 32 sources is RESOURCE_LIMIT_EXCEEDED', () => {
  const values = Array.from({ length: 33 }, (_, i) => ({
    name: `v${i}`,
    type: 'text' as const,
    initial: '',
    keep: 'view' as const,
  }))
  const sources = Array.from({ length: 33 }, (_, i) => ({
    ...LOGIN,
    name: `s${i}`,
  }))
  assert.deepEqual(
    found(siteWith([], { backends: [API], values: values.slice(0, 32) })),
    [],
  )
  assert.deepEqual(
    found(siteWith([], { backends: [API], liveSources: sources.slice(0, 32) })),
    [],
  )
  one(siteWith([], { values }), 'RESOURCE_LIMIT_EXCEEDED', 'values')
  one(
    siteWith([], { backends: [API], liveSources: sources }),
    'RESOURCE_LIMIT_EXCEEDED',
    'liveSources',
  )
})

test('navigation is swap, prefetch or absent', () => {
  for (const navigation of ['swap', 'prefetch'] as const)
    assert.deepEqual(found(siteWith([], { navigation })), [])
  one(
    siteWith([], { navigation: 'fade' as never }),
    'INVALID_DOCUMENT',
    'navigation',
  )
})

test('a live node names a known source and has a shape', () => {
  one(
    withLive({ ...SIGN_IN, source: 'nope' }),
    'UNKNOWN_SOURCE',
    'live.source',
    'f',
  )
  one(withLive({ ...SIGN_IN, extra: 1 }), 'INVALID_NODE', 'live.extra', 'f')
  one(withLive('login'), 'INVALID_NODE', 'live', 'f')
  one(withLive({ ...SIGN_IN, load: 'now' }), 'INVALID_NODE', 'live.load', 'f')
  one(withLive({ ...SIGN_IN, rows: 'a.b' }), 'INVALID_NODE', 'live.rows', 'f')
})

test('load submit belongs to a form', () => {
  const n: Node = {
    ...text('t', 'x'),
    live: { source: 'login', load: 'submit' },
  }
  one(site([n]), 'INVALID_NODE', 'live.load', 't')
  assert.deepEqual(
    found(site([{ ...n, live: { source: 'login', load: 'view' } }])),
    [],
  )
})

test('every is in seconds, at least 5', () => {
  const p = one(
    withLive({ ...SIGN_IN, load: { every: 2 } }),
    'INVALID_NODE',
    'live.load.every',
  )
  assert.equal(p.limit, 5)
  assert.deepEqual(found(withLive({ ...SIGN_IN, load: { every: 5 } })), [])
  one(
    withLive({ ...SIGN_IN, load: { every: NaN } }),
    'INVALID_NODE',
    'live.load.every',
  )
  one(
    withLive({ ...SIGN_IN, load: { every: 5, x: 1 } }),
    'INVALID_NODE',
    'live.load.x',
  )
})

test('a goTo names a page of the site; at most one in a list', () => {
  one(
    withLive({
      ...SIGN_IN,
      then: [{ store: 'token', field: 'token' }, { goTo: 'https://x.com' }],
    }),
    'INVALID_NODE',
    'live.then.1.goTo',
    'f',
  )
  one(
    withLive({
      ...SIGN_IN,
      then: [{ store: 'token', field: 'token' }, { goTo: 'gone' }],
    }),
    'INVALID_NODE',
    'live.then.1.goTo',
  )
  one(
    withLive({ ...SIGN_IN, else: [{ goTo: 'home' }, { goTo: 'home' }] }),
    'INVALID_NODE',
    'live.else.1.goTo',
  )
  assert.deepEqual(
    found(withLive({ ...SIGN_IN, else: [{ goTo: 'home' }] })),
    [],
  )
})

test('a list that stores into a view value and then goes to a page needs navigation swap: a full load would drop the value', () => {
  const view = { values: [{ ...TOKEN, keep: 'view' as const }] }
  const p = one(
    site([form(SIGN_IN)], view),
    'INVALID_NODE',
    'live.then.0.store',
    'f',
  )
  assert.match(p.message, /tab/)
  assert.match(p.message, /swap/)
  // with pages that change in place the value survives, and a store with no goTo never leaves the page
  assert.deepEqual(
    found(site([form(SIGN_IN)], { ...view, navigation: 'swap' })),
    [],
  )
  assert.deepEqual(
    found(
      site(
        [form({ ...SIGN_IN, then: [{ store: 'token', field: 'token' }] })],
        view,
      ),
    ),
    [],
  )
  // the two lists are judged apart: only one of them runs
  assert.deepEqual(
    found(
      site(
        [
          form({
            ...SIGN_IN,
            then: [{ store: 'token', field: 'token' }],
            else: [{ goTo: 'home' }],
          }),
        ],
        view,
      ),
    ),
    [],
  )
})

test('a reply stores into, or clears, a declared value; show sets a state it can reach', () => {
  one(
    withLive({ ...SIGN_IN, then: [{ store: 'nope', field: 'token' }] }),
    'INVALID_NODE',
    'live.then.0.store',
  )
  one(
    withLive({ ...SIGN_IN, then: [{ clear: 'nope' }] }),
    'INVALID_NODE',
    'live.then.0.clear',
  )
  assert.deepEqual(
    found(withLive({ ...SIGN_IN, then: [{ clear: 'token' }] })),
    [],
  )
  one(
    withLive({ ...SIGN_IN, then: [{ store: 'token' }] }),
    'INVALID_NODE',
    'live.then.0',
  )
  one(
    withLive({
      ...SIGN_IN,
      then: [{ store: 'token', field: 'a', clear: 'b' }],
    }),
    'INVALID_NODE',
    'live.then.0',
  )
  one(
    withLive({ ...SIGN_IN, then: [{ show: 'panel', is: 'on' }] }),
    'INVALID_NODE',
    'live.then.0.show',
  )
  const withState: Node = {
    ...form(SIGN_IN),
    state: [{ name: 'panel', values: 'on-off', initial: 'off' }],
    live: { ...SIGN_IN, then: [{ show: 'panel', is: 'on' }] },
  }
  assert.deepEqual(found(site([withState])), [])
  one(
    site([
      {
        ...withState,
        live: { ...SIGN_IN, then: [{ show: 'panel', is: 'half' }] },
      },
    ]),
    'INVALID_NODE',
    'live.then.0.is',
  )
  const long = Array.from({ length: 9 }, () => ({ clear: 'token' }))
  one(
    withLive({ ...SIGN_IN, then: long }),
    'RESOURCE_LIMIT_EXCEEDED',
    'live.then',
  )
})

test('a store map keeps a whole record, and is refused where it is unclear', () => {
  const values = [
    TOKEN,
    ...['status', 'eta'].map((name): SiteValue => ({
      name,
      type: 'text',
      initial: '',
      keep: 'view',
    })),
  ]
  const sends = (then: unknown[], key = 'then') =>
    site([form({ ...SIGN_IN, then: [], [key]: then })], { values })
  const map = { store: { status: 'status', eta: 'arrives' } }
  assert.deepEqual(found(sends([map])), [])
  assert.deepEqual(found(sends([map], 'else')), [])
  const bad = (then: unknown[], path: string, words: RegExp, key?: string) => {
    const ps = validateSite(sends(then, key), reg)
    assert.deepEqual(
      ps.map(p => [p.code, p.path]),
      [['INVALID_NODE', path]],
    )
    assert.match(ps[0]!.message, words)
  }
  bad([{ ...map, field: 'x' }], 'live.then.0.field', /remove field/)
  bad([{ store: {} }], 'live.then.0', /1 to 32/)
  const many = (n: number) =>
    Object.fromEntries(Array.from({ length: n }, (_, i) => [`v${i}`, 'x']))
  bad([{ store: many(33) }], 'live.then.0', /1 to 32/)
  bad([{ store: { nope: 'x' } }], 'live.then.0.store.nope', /not declared/)
  bad([{ store: { eta: '__proto__' } }], 'live.then.0.store.eta', /field/)
  bad([map, { store: 'eta', field: 'b' }], 'live.then.1.store', /"eta" twice/)
  bad([{ ...map, status: 401 }], 'live.else.0.status', /one value/, 'else')
  // a value kept for the view is lost by a full load, in a map as in a single entry
  bad([map, { goTo: 'home' }], 'live.then.0.store.status', /full/)
})

test('send takes a value, a field or a text; a field only on a form with that key', () => {
  const n: Node = {
    ...text('t', 'x'),
    live: { source: 'login', load: 'view', send: { a: { field: 'email' } } },
  }
  one(site([n]), 'INVALID_NODE', 'live.send.a.field', 't')
  one(
    withLive({ ...SIGN_IN, send: { a: { field: 'missing' } } }),
    'INVALID_NODE',
    'live.send.a.field',
    'f',
  )
  assert.deepEqual(
    found(
      withLive({
        ...SIGN_IN,
        send: { a: { text: 'x' }, b: { text: 1 }, c: { text: true } },
      }),
    ),
    [],
  )
  one(
    withLive({ ...SIGN_IN, send: { a: { value: 'nope' } } }),
    'INVALID_NODE',
    'live.send.a.value',
  )
  one(
    withLive({ ...SIGN_IN, send: { a: { value: 'token' } } }),
    'POLICY_VIOLATION',
    'live.send.a.value',
  )
  one(withLive({ ...SIGN_IN, send: { a: {} } }), 'INVALID_NODE', 'live.send.a')
  one(
    withLive({ ...SIGN_IN, send: { a: { text: 'x', field: 'email' } } }),
    'INVALID_NODE',
    'live.send.a',
  )
  one(
    withLive({ ...SIGN_IN, send: { A: { text: 'x' } } }),
    'INVALID_NODE',
    'live.send.A',
  )
})

test('a site value is bound by from:value, and a secret is never bound', () => {
  const bound = (v: string): Node =>
    text('t', '', {
      props: {
        level: 'p',
        runs: [{ text: '', bind: { from: 'value', field: v } }],
      },
    })
  const open: SiteValue = {
    name: 'who',
    type: 'text',
    initial: 'you',
    keep: 'tab',
  }
  assert.deepEqual(found(site([bound('who')], { values: [TOKEN, open] })), [])
  const p = one(site([bound('token')]), 'POLICY_VIOLATION', 'props.runs')
  assert.equal(p.nodeId, 't')
  one(site([bound('nope')]), 'UNKNOWN_SOURCE', 'props.runs', 't')
  const viaBind: Node = {
    ...text('t', 'x'),
    bind: { runs: { from: 'value', field: 'token' } },
  }
  assert.equal(
    validateSite(site([viaBind]), reg).some(
      p => p.code === 'POLICY_VIOLATION' || p.code === 'INVALID_NODE',
    ),
    true,
  )
  // a show condition is decided when the page is written, so it cannot read a value (a when layer does)
  assert.deepEqual(
    found(
      site([{ ...text('t', 'x'), showIf: { from: 'value', field: 'token' } }]),
    ),
    [['INVALID_NODE', 't', 'showIf']],
  )
})

const liveList = (
  more: object = {},
  live: unknown = { source: 'login', load: 'view' },
): Node => ({
  ...projectsList('pl'),
  live: live as Live,
  ...more,
})

test('a live list keeps repeat.max and refuses what only a build-time list does', () => {
  assert.deepEqual(
    found(site([liveList({ repeat: { source: 'projects', max: 5 } })])),
    [],
  )
  for (const key of ['sort', 'filter', 'exclude', 'group', 'skip']) {
    const repeat: Record<string, unknown> = {
      source: 'projects',
      sort: { field: 'title', dir: 'asc' },
      filter: { field: 'kind', is: 'a' },
      exclude: { field: 'kind', is: 'b' },
      group: { field: 'kind' },
      skip: 1,
    }
    for (const k of ['sort', 'filter', 'exclude', 'group', 'skip'])
      if (k !== key) delete repeat[k]
    // a grouped row has other fields, so the template's own binding may be refused too: the refusal of the setting is what is asserted
    const hit = validateSite(site([liveList({ repeat })]), reg).filter(
      p => p.code === 'UNSUPPORTED_CAPABILITY',
    )
    assert.deepEqual(
      hit.map(p => [p.nodeId, p.path]),
      [['pl', `repeat.${key}`]],
      key,
    )
  }
})

test('a live list names a registered source, not a field of an enclosing row, and binds only fields it has', () => {
  const unknown = validateSite(
    site([liveList({ repeat: { source: 'nope' } })]),
    reg,
  )
  assert.deepEqual(
    [unknown[0]!.code, unknown[0]!.path, unknown[0]!.nodeId],
    ['UNKNOWN_SOURCE', 'repeat.source', 'pl'],
  )
  const bad = liveList()
  bad.children![0]!.children![0]!.props = {
    level: 'p',
    runs: [{ text: '', bind: { from: 'item', field: 'nofield' } }],
  }
  const ps = validateSite(site([bad]), reg)
  assert.equal(ps[0]!.code, 'UNKNOWN_SOURCE', JSON.stringify(ps))
  const nested = liveList({}, { source: 'login', load: 'view' })
  const outer = liveList({}, undefined)
  delete (outer as { live?: unknown }).live
  outer.children![0]!.children = [
    {
      ...nested,
      id: 'inner',
      repeat: { source: { from: 'item', field: 'tags' } },
    },
  ]
  const q = validateSite(site([outer]), reg)
  assert.ok(q.length > 0)
})

test('a live list inside a repeat, or a repeat inside a live list, is UNSUPPORTED_CAPABILITY', () => {
  const inner = liveList()
  inner.id = 'inner'
  inner.children![0]!.id = 'innerrow'
  inner.children![0]!.children![0]!.id = 'innertitle'
  const outer = projectsList('out')
  delete (outer as { live?: unknown }).live
  outer.children![0]!.children = [inner]
  const ps = validateSite(site([outer]), reg)
  assert.ok(
    ps.some(p => p.code === 'UNSUPPORTED_CAPABILITY' && p.nodeId === 'inner'),
    JSON.stringify(ps),
  )
  // through a component the list is used in
  const comp = {
    id: 'cl',
    name: 'Live',
    props: [],
    variants: [],
    root: { ...liveList(), id: 'clroot' },
  }
  comp.root.children![0]!.id = 'clrow'
  comp.root.children![0]!.children![0]!.id = 'cltitle'
  const use: Node = {
    id: 'use',
    kind: 'instance',
    name: 'use',
    slot: {},
    component: 'cl',
  }
  const host = projectsList('host')
  host.children![0]!.children = [use]
  const doc = site([host], { components: [comp] })
  const qs = validateSite(doc, reg)
  assert.ok(
    qs.some(p => p.code === 'UNSUPPORTED_CAPABILITY'),
    JSON.stringify(qs),
  )
  assert.deepEqual(found(site([], { components: [comp] })), [])
})

test('when reads a site value; a secret reads as set or unset only', () => {
  const styled = (state: string, is: string): Node => ({
    ...text('t', 'x'),
    style: { when: [{ state, is, decl: { bg: 'brand' } }] },
  })
  const open: SiteValue = {
    name: 'who',
    type: 'text',
    initial: 'you',
    keep: 'tab',
  }
  const flag: SiteValue = {
    name: 'on',
    type: 'boolean',
    initial: false,
    keep: 'tab',
  }
  const vs = { values: [TOKEN, open, flag] }
  assert.deepEqual(found(site([styled('site.token', 'set')], vs)), [])
  assert.deepEqual(found(site([styled('site.token', 'unset')], vs)), [])
  const p = one(
    site([styled('site.token', 'abc')], vs),
    'INVALID_NODE',
    'style.when',
    't',
  )
  assert.deepEqual(p.allowed, ['set', 'unset'])
  assert.deepEqual(found(site([styled('site.who', 'abc')], vs)), [])
  assert.deepEqual(found(site([styled('site.on', 'true')], vs)), [])
  one(site([styled('site.on', 'maybe')], vs), 'INVALID_NODE', 'style.when', 't')
  one(site([styled('site.nope', 'x')], vs), 'INVALID_NODE', 'style.when', 't')
})

test('a live node holds the state live: loading, ready, empty, error', () => {
  const inner = (is: string): Node => ({
    ...text('t', 'x'),
    style: { when: [{ state: 'live', is, decl: { bg: 'brand' } }] },
  })
  const host = (kid: Node): Node => ({
    ...form(undefined, [kid]),
    live: { source: 'login', load: 'view' },
  })
  for (const is of ['loading', 'ready', 'empty', 'error'])
    assert.deepEqual(found(site([host(inner(is))])), [], is)
  one(site([host(inner('half'))]), 'INVALID_NODE', 'style.when', 't')
  one(site([inner('ready')]), 'INVALID_NODE', 'style.when', 't')
  const own: Node = {
    ...host(inner('ready')),
    state: [{ name: 'live', values: 'on-off', initial: 'on' }],
  }
  assert.ok(validateSite(site([own]), reg).length > 0)
})

test('a trigger sets, steps, copies or clears a value, or loads a live node', () => {
  const on = (d: unknown, kind: Node['kind'] = 'button'): Node => ({
    id: 'b',
    kind,
    name: 'b',
    slot: {},
    props: kind === 'button' ? { label: 'Go' } : {},
    on: [{ on: 'click', do: d as never }],
  })
  const vs: SiteValue[] = [
    TOKEN,
    { name: 'who', type: 'text', initial: '', keep: 'tab' },
    { name: 'n', type: 'number', initial: 0, keep: 'tab' },
    { name: 'on', type: 'boolean', initial: false, keep: 'tab' },
  ]
  const ok = (d: unknown) =>
    assert.deepEqual(
      found(site([on(d)], { values: vs })),
      [],
      JSON.stringify(d),
    )
  const no = (d: unknown, code = 'INVALID_NODE') => {
    const ps = validateSite(site([on(d)], { values: vs }), reg)
    assert.equal(ps.length, 1, JSON.stringify([d, ps]))
    assert.equal(ps[0]!.code, code, JSON.stringify(d))
    assert.equal(ps[0]!.path, 'on.0', JSON.stringify(d))
  }
  ok({ value: 'who', to: 'x' })
  ok({ value: 'n', to: 3 })
  ok({ value: 'on', to: true })
  ok({ value: 'n', by: 1 })
  ok({ value: 'n', by: -1 })
  ok({ clear: 'who' })
  ok({ clear: 'token' })
  no({ value: 'who', to: 3 })
  no({ value: 'n', to: 'x' })
  no({ value: 'who', by: 1 })
  no({ value: 'n', by: 2 })
  no({ value: 'nope', to: 'x' })
  no({ clear: 'nope' })
  no({ value: 'token', to: 'x' }, 'POLICY_VIOLATION')
  no({ value: 'who', to: 'x', extra: 1 })
  no({ load: 'nowhere' })
  // from reads a field of the form around
  const sub: Node = {
    ...form(undefined, [field('q', 'search', 'search')]),
    on: [{ on: 'submit', do: { value: 'who', from: 'search' } }],
  }
  assert.deepEqual(found(site([sub], { values: vs })), [])
  const miss: Node = {
    ...sub,
    on: [{ on: 'submit', do: { value: 'who', from: 'zzz' } }],
  }
  one(site([miss], { values: vs }), 'INVALID_NODE', 'on.0', 'f')
  // a live node can be loaded by a trigger
  const target: Node = {
    ...text('tgt', 'x'),
    live: { source: 'login', load: 'trigger' },
  }
  assert.deepEqual(
    found(site([target, on({ load: 'tgt' })], { values: vs })),
    [],
  )
})

// ---- fix round 1

const cardWith = (variants: unknown[] = []) => ({
  id: 'card',
  name: 'Card',
  props: [],
  variants: variants as never,
  root: node('cardroot', 'column', [text('cr', 'x')]),
})
const useWith = (overrides?: unknown): Node => ({
  id: 'use',
  kind: 'instance',
  name: 'use',
  slot: {},
  component: 'card',
  ...(overrides === undefined ? {} : { overrides: overrides as never }),
})
const whenOf = (state: string, is: string) => ({
  style: { when: [{ state, is, decl: { bg: 'brand' } }] },
})
const THEME: SiteValue = {
  name: 'theme',
  type: 'text',
  initial: 'a',
  keep: 'tab',
}

test('a component use cannot read a secret, or an undeclared value, through an override', () => {
  const doc = (o: unknown, variants?: unknown[]) =>
    site([useWith(o)], {
      values: [TOKEN, THEME],
      components: [cardWith(variants)],
    })
  const p = one(
    doc({ cr: whenOf('site.token', 'abc') }),
    'INVALID_NODE',
    'overrides.cr.style.when',
    'use',
  )
  assert.deepEqual(p.allowed, ['set', 'unset'])
  one(
    doc({ cr: whenOf('site.nope', 'x') }),
    'INVALID_NODE',
    'overrides.cr.style.when',
    'use',
  )
  assert.deepEqual(found(doc({ cr: whenOf('site.theme', 'dark') })), [])
  assert.deepEqual(found(doc({ cr: whenOf('site.token', 'set') })), [])
})

test('a component look cannot read a secret, or an undeclared value, in its patch', () => {
  const doc = (state: string, is: string) =>
    site([], {
      values: [TOKEN, THEME],
      components: [cardWith([{ when: {}, patch: { cr: whenOf(state, is) } }])],
    })
  const p = one(
    doc('site.token', 'abc'),
    'INVALID_NODE',
    'variants.0.patch.cr.style.when',
    'cardroot',
  )
  assert.deepEqual(p.allowed, ['set', 'unset'])
  one(
    doc('site.nope', 'x'),
    'INVALID_NODE',
    'variants.0.patch.cr.style.when',
    'cardroot',
  )
  assert.deepEqual(
    doc('site.theme', 'dark') && found(doc('site.theme', 'dark')),
    [],
  )
})

test('a form may not copy a password field into a value', () => {
  const sub = (key: string, input: string): Node => ({
    ...form(undefined, [field('q', key, input)]),
    on: [{ on: 'submit', do: { value: 'who', from: key } }],
  })
  const who: SiteValue = { name: 'who', type: 'text', initial: '', keep: 'tab' }
  assert.deepEqual(
    found(site([sub('search', 'search')], { values: [who] })),
    [],
  )
  one(
    site([sub('pass', 'password')], { values: [who] }),
    'POLICY_VIOLATION',
    'on.0',
    'f',
  )
})

test('a password field never reaches a URL: sending it to a GET source is refused, a POST source is fine', () => {
  const get: LiveSource = { ...LOGIN, name: 'lookup', method: undefined }
  delete get.method
  const explicit: LiveSource = { ...LOGIN, name: 'explicit', method: 'GET' }
  const doc = (live: Live, more: Partial<SiteDocument> = {}) =>
    site([form(live)], { liveSources: [LOGIN, get, explicit], ...more })
  // POST: the password is in the body
  assert.deepEqual(found(doc(SIGN_IN)), [])
  for (const source of ['lookup', 'explicit']) {
    const p = one(
      doc({ ...SIGN_IN, source }),
      'POLICY_VIOLATION',
      'live.send.password.field',
      'f',
    )
    assert.match(p.message, /password/i)
  }
  // another field of a GET is fine
  assert.deepEqual(
    found(
      doc({
        ...SIGN_IN,
        source: 'lookup',
        send: { email: { field: 'email' } },
      }),
    ),
    [],
  )
  // through a component: the whole form inside one, and a password field that a component supplies to the form
  const comp = {
    id: 'cf',
    name: 'Form',
    props: [],
    variants: [],
    root: { ...form({ ...SIGN_IN, source: 'lookup' }), id: 'cfroot' },
  }
  comp.root.children![0]!.id = 'cfe'
  comp.root.children![1]!.id = 'cfp'
  const use = (id: string, component: string): Node => ({
    id,
    kind: 'instance',
    name: id,
    slot: {},
    component,
  })
  const inComp = site([use('use', 'cf')], {
    liveSources: [LOGIN, get],
    components: [comp],
  })
  assert.ok(
    validateSite(inComp, reg).some(p => p.code === 'POLICY_VIOLATION'),
    JSON.stringify(validateSite(inComp, reg)),
  )
  const pwComp = {
    id: 'cp',
    name: 'Pw',
    props: [],
    variants: [],
    root: field('cproot', 'password', 'password'),
  }
  const fromComp = site(
    [
      form({ ...SIGN_IN, source: 'lookup' }, [
        field('em', 'email', 'email'),
        use('usepw', 'cp'),
      ]),
    ],
    { liveSources: [LOGIN, get], components: [pwComp] },
  )
  assert.ok(
    validateSite(fromComp, reg).some(p => p.code === 'POLICY_VIOLATION'),
    JSON.stringify(validateSite(fromComp, reg)),
  )
  const okComp = site(
    [
      form({ ...SIGN_IN, source: 'login' }, [
        field('em', 'email', 'email'),
        use('usepw', 'cp'),
      ]),
    ],
    { components: [pwComp] },
  )
  assert.deepEqual(found(okComp), [])
})

test('rows and a stored field refuse the names that reach a prototype', () => {
  for (const name of ['__proto__', 'constructor', 'prototype']) {
    one(withLive({ ...SIGN_IN, rows: name }), 'INVALID_NODE', 'live.rows', 'f')
    one(
      withLive({ ...SIGN_IN, then: [{ store: 'token', field: name }] }),
      'INVALID_NODE',
      'live.then.0',
      'f',
    )
  }
  assert.deepEqual(found(withLive({ ...SIGN_IN, rows: 'items' })), [])
})

// ---- showIf on a site value

test('showIf and showIfAny refuse a value reference, secret or not; the other references and a when layer pass', () => {
  const gated = (extra: Partial<Node>): Node => ({
    ...text('g', 'Members'),
    ...extra,
  })
  const doc = (n: Node) => site([n], { values: [TOKEN, THEME] })
  for (const [key, ref] of [
    ['showIf', { from: 'value', field: 'token' }],
    ['showIf', { from: 'value', field: 'theme' }],
  ] as const) {
    const p = one(doc(gated({ [key]: ref })), 'INVALID_NODE', key, 'g')
    assert.match(p.message, /when/)
    assert.match(p.message, /site\./)
  }
  one(
    doc(gated({ showIfAny: [{ from: 'value', field: 'token' }] })),
    'INVALID_NODE',
    'showIfAny.0',
    'g',
  )
  // a site reference (the caller's values) still passes
  assert.deepEqual(
    found(doc(gated({ showIf: { from: 'site', field: 'flag' } }))),
    [],
  )
  // the alternative: a layer on the value, with hidden
  const layered = gated({
    style: {
      base: { hidden: true },
      when: [{ state: 'site.token', is: 'set', decl: { hidden: false } }],
    },
  })
  assert.deepEqual(found(doc(layered)), [])
})

// ---- fix round 2: a use's toggle bind is a show condition

test('a use binds its show-or-hide property to a value only through a when layer; other props may bind a value', () => {
  const label = text('lbl', 'x')
  const comp = {
    id: 'badge',
    name: 'Badge',
    props: [
      {
        key: 'shown',
        label: 'Shown',
        type: 'toggle',
        part: 'lbl',
        field: 'hidden',
      },
      {
        key: 'words',
        label: 'Words',
        type: 'text',
        part: 'lbl',
        field: 'text',
      },
    ],
    variants: [],
    root: node('badgeroot', 'column', [label]),
  } as unknown as SiteDocument['components'][number]
  const use = (bind: unknown): Node =>
    ({
      id: 'u',
      kind: 'instance',
      name: 'u',
      slot: {},
      component: 'badge',
      bind,
    }) as Node
  const doc = (bind: unknown) =>
    site([use(bind)], { values: [TOKEN, THEME], components: [comp] })
  const ref = (field: string) => ({ from: 'value', field })
  // a non-secret value on the toggle is refused, with the same hint as showIf
  const p = one(doc({ shown: ref('theme') }), 'INVALID_NODE', 'bind.shown', 'u')
  assert.match(p.message, /when layer on site\./)
  // a secret stays refused (and keeps its code)
  one(doc({ shown: ref('token') }), 'POLICY_VIOLATION', 'bind.shown', 'u')
  // a site or item reference on the toggle passes, and a text prop may bind a value
  assert.deepEqual(found(doc({ shown: { from: 'site', field: 'flag' } })), [])
  assert.deepEqual(found(doc({ words: ref('theme') })), [])
})

test('showIfAny refuses a non-secret value too', () => {
  const n: Node = {
    ...text('g', 'x'),
    showIfAny: [
      { from: 'site', field: 'a' },
      { from: 'value', field: 'theme' },
    ],
  }
  one(site([n], { values: [TOKEN, THEME] }), 'INVALID_NODE', 'showIfAny.1', 'g')
})

test('a list tool refuses a live list, whose rows arrive after the tools script has wired the page', () => {
  const list = liveList({
    repeat: { source: 'projects' },
    props: { chunk: 2 },
  })
  const btn = (d: object): Node => ({
    ...node('b', 'button'),
    props: { label: 'Go' },
    on: [{ on: 'click', do: d }] as Node['on'],
  })
  for (const d of [{ filter: 'pl' }, { more: 'pl' }, { turn: 'pl', by: 1 }])
    assert.deepEqual(
      found(site([list, btn(d)])),
      [['INVALID_NODE', 'b', 'on.0.do']],
      JSON.stringify(d),
    )
})

// ---- what a live list's row cannot realise: the script fills only a run's words and address, an image's source and a button's label and link

const item = (field: string) => ({ from: 'item', field })
const inRow = (row: Node, more: Partial<SiteDocument> = {}) =>
  site([liveList({ children: [node('row', 'column', [row])] })], more)
const UNSUPPORTED = 'UNSUPPORTED_CAPABILITY'
const bound = (id: string, kind: string, props: object, bind: object): Node =>
  ({ id, kind, name: id, slot: {}, props, bind }) as Node

test("a live list's row refuses a condition on a row field, alone or mixed with a site field", () => {
  const site1 = { from: 'site', field: 'vis' }
  const row = (more: object) => text('r', 'x', more as Partial<Node>)
  assert.deepEqual(found(inRow(row({ showIf: item('kind') }))), [
    [UNSUPPORTED, 'r', 'showIf'],
  ])
  assert.deepEqual(found(inRow(row({ showIfAny: [item('kind')] }))), [
    [UNSUPPORTED, 'r', 'showIfAny.0'],
  ])
  assert.deepEqual(
    found(inRow(row({ showIf: site1, showIfAny: [site1, item('kind')] }))),
    [[UNSUPPORTED, 'r', 'showIfAny.1']],
  )
  const p = validateSite(inRow(row({ showIf: item('kind') })), reg)[0]!
  assert.match(p.message, /source return only the rows that should show/)
  // a site field alone, and the same condition in a list that is not live, are fine
  assert.deepEqual(found(inRow(row({ showIf: site1 }))), [])
  const plain = {
    ...projectsList('pl'),
    children: [node('row', 'column', [row({ showIf: item('kind') })])],
  }
  assert.deepEqual(found(site([plain])), [])
})

test("a live list's row refuses alt, fallback, summary, tag and icon link bound to a row field", () => {
  const cases: [Node, string][] = [
    [bound('x', 'image', { alt: '' }, { alt: item('title') }), 'bind.alt'],
    [
      bound('x', 'image', { alt: '' }, { fallback: item('title') }),
      'bind.fallback',
    ],
    [
      bound('x', 'details', { summary: 's' }, { summary: item('title') }),
      'bind.summary',
    ],
    [bound('x', 'button', { label: 'b' }, { tag: item('title') }), 'bind.tag'],
    [bound('x', 'box', {}, { tag: item('title') }), 'bind.tag'],
    [bound('x', 'icon', {}, { link: item('kind') }), 'bind.link'],
  ]
  for (const [row, path] of cases)
    assert.deepEqual(found(inRow(row)), [[UNSUPPORTED, 'x', path]], path)
  // what the script does fill stays accepted
  for (const row of [
    bound('x', 'image', { alt: '' }, { src: item('title') }),
    bound(
      'x',
      'button',
      { label: 'b' },
      { label: item('title'), link: item('kind') },
    ),
  ])
    assert.deepEqual(found(inRow(row)), [])
  const p = validateSite(inRow(cases[0]![0]), reg)[0]!
  assert.match(p.message, /binds "alt" to a field of the row/)
  assert.match(p.message, /write "alt" on the block instead/)
})

test("a live list's row refuses a code run bound to a row field; a paragraph run is accepted", () => {
  const run = (level: string, r: object) =>
    text('r', '', { props: { level, runs: [r] } } as never)
  assert.deepEqual(
    found(inRow(run('code', { text: '', bind: item('title') }))),
    [[UNSUPPORTED, 'r', 'props.runs']],
  )
  assert.deepEqual(
    found(inRow(run('code', { text: '', bindHref: item('kind') }))),
    [[UNSUPPORTED, 'r', 'props.runs']],
  )
  assert.deepEqual(found(inRow(run('code', { text: 'plain' }))), [])
  assert.deepEqual(
    found(inRow(run('p', { text: '', bind: item('title') }))),
    [],
  )
})

test("a live list's row refuses a block a state shows with opening, because every load draws it anew; a static list, a details and a block without opening are accepted", () => {
  const opening = { what: 'opacity', ms: 200, ease: 'smooth', opening: true }
  const shownBy = (state: string): Node =>
    ({
      ...node('shown', 'column', [text('t', 'x')]),
      style: {
        base: { hidden: true, opacity: 0, transition: opening },
        when: [{ state, is: 'on', decl: { hidden: false, opacity: 1 } }],
      },
    }) as never
  const plan = {
    name: 'plan',
    type: 'text' as const,
    initial: 'on',
    keep: 'view' as const,
  }
  const STATE = [{ name: 'e', values: 'on-off', initial: 'off' }]
  const REFUSED =
    'Its transition opening would play again each time the list reloads, because a live list draws its rows anew: remove opening, or move the block out of the list.'
  const verdict = (doc: SiteDocument) =>
    validateSite(doc, reg).map(p => [p.code, p.nodeId, p.path, p.message])
  const refused = [[UNSUPPORTED, 'shown', 'style.base.transition', REFUSED]]
  // a state held outside the list
  const outer = {
    ...node('wrap', 'box', [
      liveList({ children: [node('row', 'column', [shownBy('e')])] }),
    ]),
    state: STATE,
  } as Node
  assert.deepEqual(verdict(site([outer])), refused)
  // a site value
  assert.deepEqual(
    verdict(inRow(shownBy('site.plan'), { values: [TOKEN, plan] })),
    refused,
  )
  // a block with no opening, a details with it, and a static list are not refused
  const plain = shownBy('e')
  plain.style!.base!.transition = { ...opening, opening: undefined } as never
  assert.deepEqual(
    verdict(
      site([
        {
          ...node('wrap', 'box', [
            liveList({ children: [node('row', 'column', [plain])] }),
          ]),
          state: STATE,
        } as Node,
      ]),
    ),
    [],
  )
  const details = {
    ...node('acc', 'details', [text('t2', 'y')]),
    props: { summary: 'Q' },
    style: { base: { transition: opening } },
  } as Node
  assert.deepEqual(verdict(inRow(details)), [])
  const staticList = {
    ...node('wrap', 'box', [
      {
        ...projectsList('pl'),
        children: [node('row', 'column', [shownBy('e')])],
      },
    ]),
    state: STATE,
  } as Node
  assert.deepEqual(verdict(site([staticList])), [])
})

test("a block a site value shows inside a component that a live list's row uses is refused at the use", () => {
  const part: Node = {
    ...node('shown', 'column', [text('t', 'x')]),
    style: {
      base: {
        hidden: true,
        opacity: 0,
        transition: { what: 'opacity', ms: 200, ease: 'smooth', opening: true },
      },
      when: [
        {
          state: 'site.plan',
          is: 'on',
          decl: { hidden: false, opacity: 1 },
        },
      ],
    },
  } as never
  const use = { ...node('i1', 'instance'), component: 'card' } as Node
  const plan = {
    name: 'plan',
    type: 'text' as const,
    initial: 'on',
    keep: 'view' as const,
  }
  const ps = validateSite(
    inRow(use, {
      values: [TOKEN, plan],
      components: [
        card('card', node('root', 'box', [text('title', 'x'), part])),
      ],
    } as never),
    reg,
  )
  assert.deepEqual(
    ps.map(p => [p.code, p.nodeId, p.path]),
    [[UNSUPPORTED, 'i1', 'parts.shown.style.base.transition']],
  )
  assert.equal(
    ps[0]!.message,
    'Its transition opening would play again each time the list reloads, because a live list draws its rows anew: remove opening, or move the block out of the list.',
  )
})

test("a live list's row refuses its own state and a trigger that sets state", () => {
  const state = [{ name: 'pane', values: 'on-off', initial: 'off' }]
  const toggle = { on: 'click', do: { toggle: 'pane' } }
  const btn: Node = {
    ...node('r', 'button'),
    props: { label: 'x' },
    on: [toggle],
  } as never
  const own = { ...node('row', 'column', [btn]), state } as Node
  const ps = validateSite(site([liveList({ children: [own] })]), reg)
  assert.deepEqual(
    ps.map(p => [p.code, p.nodeId, p.path]),
    [
      [UNSUPPORTED, 'row', 'state'],
      [UNSUPPORTED, 'r', 'on.0'],
    ],
  )
  assert.match(ps[0]!.message, /Move the state to a block outside the list\./)
  // a trigger that sets a state held outside the list is not wired on a copy either
  const list = liveList({ children: [node('row', 'column', [btn])] })
  const outer = { ...node('wrap', 'box', [list]), state } as Node
  assert.deepEqual(found(site([outer])), [[UNSUPPORTED, 'r', 'on.0']])
  // the same state and trigger outside a row are fine
  const free = { ...node('wrap', 'box', [btn]), state } as Node
  assert.deepEqual(found(site([free])), [])
})

test("a live list's row refuses a trigger the page scripts wire only at load; a value trigger is accepted", () => {
  const rowWith = (on: object[]) => {
    const btn = { ...node('r', 'button'), props: { label: 'x' }, on } as Node
    const list = liveList({ children: [node('row', 'column', [btn])] })
    const wrap = {
      ...node('wrap', 'box', [list]),
      state: [{ name: 'pane', values: 'on-off', initial: 'off' }],
    } as Node
    const layer = {
      ...node('dlg', 'column'),
      props: { layer: 'dialog', labelledBy: 'other' },
    } as Node
    const video = {
      ...node('v', 'video'),
      props: { assetId: 'img1' },
    } as Node
    return site([wrap, text('other', 'x'), layer, video], {
      values: [TOKEN, THEME],
    })
  }
  const click = (d: object) => [{ on: 'click', do: d }]
  const refusedAs = (d: object, verb: string) => {
    const ps = validateSite(rowWith(click(d)), reg)
    assert.deepEqual(
      ps.map(p => [p.code, p.nodeId, p.path]),
      [[UNSUPPORTED, 'r', 'on.0']],
      verb,
    )
    assert.match(ps[0]!.message, new RegExp(`trigger in a row \\(${verb}\\)`))
    assert.match(ps[0]!.message, /use the row's link for navigation/)
  }
  refusedAs({ goTo: { page: '/' } }, 'goTo')
  refusedAs({ open: 'dlg' }, 'open')
  refusedAs({ close: 'dlg' }, 'close')
  refusedAs({ scrollTo: 'other' }, 'scrollTo')
  refusedAs({ play: 'v' }, 'play')
  refusedAs({ pause: 'v' }, 'pause')
  refusedAs({ set: 'pane', to: 'on' }, 'set')
  for (const d of [{ value: 'theme', to: 'b' }, { clear: 'theme' }])
    assert.deepEqual(
      found(rowWith(click(d))).filter(([, id]) => id === 'r'),
      [],
      JSON.stringify(d),
    )
})

test('a component used inside a live row is refused on the authored node', () => {
  const comp = {
    id: 'pic',
    name: 'Pic',
    props: [
      { key: 'alt', label: 'Alt', type: 'text', part: 'img', field: 'alt' },
    ],
    variants: [],
    root: node('picroot', 'column', [bound('img', 'image', { alt: '' }, {})]),
  } as unknown as SiteDocument['components'][number]
  const use = {
    id: 'u',
    kind: 'instance',
    name: 'u',
    slot: {},
    component: 'pic',
    bind: { alt: item('title') },
  } as unknown as Node
  assert.deepEqual(found(inRow(use, { components: [comp] })), [
    [UNSUPPORTED, 'u', 'parts.img.bind.alt'],
  ])
})

test('a site value bound to a prop the page never updates is refused; a text run is accepted', () => {
  const val = { from: 'value', field: 'theme' }
  const withTheme = (n: Node, more: Partial<SiteDocument> = {}) =>
    site([n], { values: [TOKEN, THEME], ...more })
  const btn = bound('b', 'button', { label: 'x' }, { label: val })
  assert.deepEqual(found(withTheme(btn)), [[UNSUPPORTED, 'b', 'bind.label']])
  assert.match(
    validateSite(withTheme(btn), reg)[0]!.message,
    /reads a site value into "label", but the page sets it once when it loads and never updates it/,
  )
  const run = text('t', '', {
    props: { level: 'p', runs: [{ text: '', bind: val }] },
  } as never)
  assert.deepEqual(found(withTheme(run)), [])
  const comp = (field: string) =>
    ({
      id: 'badge',
      name: 'Badge',
      props: [{ key: 'words', label: 'W', type: 'text', part: 'p', field }],
      variants: [],
      root: node('badgeroot', 'column', [
        field === 'label'
          ? bound('p', 'button', { label: 'x' }, {})
          : text('p', 'x'),
      ]),
    }) as unknown as SiteDocument['components'][number]
  const use = {
    id: 'u',
    kind: 'instance',
    name: 'u',
    slot: {},
    component: 'badge',
    bind: { words: val },
  } as unknown as Node
  assert.deepEqual(found(withTheme(use, { components: [comp('text')] })), [])
  assert.deepEqual(found(withTheme(use, { components: [comp('label')] })), [
    [UNSUPPORTED, 'u', 'bind.words'],
  ])
})

test('a site value bound to a run address or to a code run is refused', () => {
  const val = { from: 'value', field: 'theme' }
  const runs = (level: string, r: object) =>
    site([text('t', '', { props: { level, runs: [r] } } as never)], {
      values: [TOKEN, THEME],
    })
  assert.deepEqual(found(runs('p', { text: 'x', bindHref: val })), [
    [UNSUPPORTED, 't', 'props.runs'],
  ])
  assert.deepEqual(found(runs('code', { text: '', bind: val })), [
    [UNSUPPORTED, 't', 'props.runs'],
  ])
  assert.match(
    validateSite(runs('code', { text: '', bind: val }), reg)[0]!.message,
    /reads a site value into "text", but the page sets it once/,
  )
  // a paragraph's words from a value stay accepted
  assert.deepEqual(found(runs('p', { text: '', bind: val })), [])
})

test('a page or header root instance that binds a hidden prop onto the top block is refused', () => {
  const comp = {
    id: 'wrap',
    name: 'Wrap',
    props: [
      {
        key: 'shown',
        label: 'S',
        type: 'toggle',
        part: 'wroot',
        field: 'hidden',
      },
    ],
    variants: [],
    root: node('wroot', 'column', [text('t', 'Hi')]),
  } as unknown as SiteDocument['components'][number]
  const rootInst = {
    id: 'home',
    kind: 'instance',
    name: 'home',
    slot: {},
    component: 'wrap',
    bind: { shown: { from: 'site', field: 'flag' } },
  } as unknown as Node
  const d = site([], { components: [comp] })
  d.pages[0]!.root = rootInst
  assert.deepEqual(found(d), [[UNSUPPORTED, 'home', 'showIf']])
  // works for header root too
  const d2 = site([], { components: [comp] })
  d2.header = { ...rootInst, id: 'hdr' }
  assert.deepEqual(found(d2), [[UNSUPPORTED, 'hdr', 'showIf']])
})

test('instance overrides and component variants refuse menu toggle without foldOn, value bindHref, and code value runs', () => {
  const val = { from: 'value' as const, field: 'theme' }
  const look = { key: 'look', label: 'L', type: 'choice', options: ['a', 'b'] }
  const menuComp = (
    menuProps: Node['props'],
    variants: object[] = [],
  ): SiteDocument['components'][number] =>
    ({
      id: 'nav',
      name: 'Nav',
      props: variants.length ? [look] : [],
      variants,
      root: node('navroot', 'column', [
        { ...node('m', 'menu'), props: menuProps },
      ]),
    }) as unknown as SiteDocument['components'][number]
  const useNav = (more: object = {}) =>
    ({
      id: 'u',
      kind: 'instance',
      name: 'u',
      slot: {},
      component: 'nav',
      ...more,
    }) as unknown as Node

  // override sets toggle without foldOn -> refused; with foldOn 'phone' -> passes
  assert.deepEqual(
    found(
      site([useNav({ overrides: { m: { props: { toggle: 'icon' } } } })], {
        components: [menuComp({ which: 'menu' })],
      }),
    ),
    [[UNSUPPORTED, 'u', 'parts.m.props.toggle']],
  )
  assert.deepEqual(
    found(
      site(
        [
          useNav({
            overrides: { m: { props: { toggle: 'icon', foldOn: 'phone' } } },
          }),
        ],
        {
          components: [menuComp({ which: 'menu' })],
        },
      ),
    ),
    [],
  )
  // non-default variant (even unused) sets toggle without foldOn
  assert.deepEqual(
    found(
      site([], {
        components: [
          menuComp({ which: 'menu' }, [
            {
              when: { look: 'b' },
              patch: { m: { props: { toggle: 'icon' } } },
            },
          ]),
        ],
      }),
    ),
    [[UNSUPPORTED, 'navroot', 'variants.0.patch.m.props.toggle']],
  )
  // text overrides & variants: value bindHref and code value runs
  const textComp = (
    tProps: Node['props'],
    variants: object[] = [],
  ): SiteDocument['components'][number] =>
    ({
      id: 'card',
      name: 'Card',
      props: variants.length ? [look] : [],
      variants,
      root: node('cardroot', 'column', [
        { ...node('t', 'text'), props: tProps },
      ]),
    }) as unknown as SiteDocument['components'][number]
  const useCard = (more: object = {}) =>
    ({
      id: 'u',
      kind: 'instance',
      name: 'u',
      slot: {},
      component: 'card',
      ...more,
    }) as unknown as Node
  // override puts value bindHref
  assert.deepEqual(
    found(
      site(
        [
          useCard({
            overrides: {
              t: { props: { runs: [{ text: 'go', bindHref: val }] } },
            },
          }),
        ],
        {
          values: [TOKEN, THEME],
          components: [textComp({ level: 'p', runs: [{ text: 'hi' }] })],
        },
      ),
    ),
    [[UNSUPPORTED, 'u', 'parts.t.props.runs']],
  )
  // override flips value-bound text to code
  assert.deepEqual(
    found(
      site([useCard({ overrides: { t: { props: { level: 'code' } } } })], {
        values: [TOKEN, THEME],
        components: [textComp({ level: 'p', runs: [{ text: '', bind: val }] })],
      }),
    ),
    [[UNSUPPORTED, 'u', 'parts.t.props.runs']],
  )
  // non-default variant puts value bindHref and flips value-bound run to code
  assert.deepEqual(
    found(
      site([], {
        values: [TOKEN, THEME],
        components: [
          textComp({ level: 'p', runs: [{ text: '', bind: val }] }, [
            { when: { look: 'b' }, patch: { t: { props: { level: 'code' } } } },
          ]),
        ],
      }),
    ),
    [[UNSUPPORTED, 'cardroot', 'variants.0.patch.t.props.level']],
  )
  assert.deepEqual(
    found(
      site([], {
        values: [TOKEN, THEME],
        components: [
          textComp({ level: 'p', runs: [{ text: 'x' }] }, [
            {
              when: { look: 'b' },
              patch: {
                t: { props: { runs: [{ text: 'go', bindHref: val }] } },
              },
            },
          ]),
        ],
      }),
    ),
    [[UNSUPPORTED, 'cardroot', 'variants.0.patch.t.props.runs']],
  )
})

test('a component text prop targeting a code part refuses a site value binding', () => {
  const val = { from: 'value', field: 'theme' }
  const comp = {
    id: 'codebox',
    name: 'Codebox',
    props: [
      { key: 'words', label: 'W', type: 'text', part: 'p', field: 'text' },
    ],
    variants: [],
    root: node('croot', 'column', [
      { ...node('p', 'text'), props: { level: 'code', runs: [{ text: 'x' }] } },
    ]),
  } as unknown as SiteDocument['components'][number]
  const use = {
    id: 'u',
    kind: 'instance',
    name: 'u',
    slot: {},
    component: 'codebox',
    bind: { words: val },
  } as unknown as Node
  assert.deepEqual(
    found(site([use], { values: [TOKEN, THEME], components: [comp] })),
    [[UNSUPPORTED, 'u', 'bind.words']],
  )
  // also refused when the part is a paragraph in the master and an override flips it to code
  const pComp = {
    ...comp,
    root: node('croot', 'column', [text('p', 'x')]),
  } as unknown as SiteDocument['components'][number]
  const useOver = {
    ...use,
    overrides: { p: { props: { level: 'code' } } },
  } as unknown as Node
  assert.deepEqual(
    found(site([useOver], { values: [TOKEN, THEME], components: [pComp] })),
    [[UNSUPPORTED, 'u', 'parts.p.props.runs']],
  )
})

test('a component-hosted live list refuses slotted row state/triggers and overrides or variants turning row text to code', () => {
  const state = [{ name: 'pane', values: 'on-off', initial: 'off' }]
  const headerRow = node('hr', 'table-row', [
    node('hc', 'table-cell', [text('ht', 'Title')]),
  ])
  const tblComp = {
    id: 'ltbl',
    name: 'Ltbl',
    props: [{ key: 'rows', label: 'Rows', type: 'slot', part: 'troot' }],
    variants: [],
    root: {
      ...node('troot', 'table', [headerRow]),
      props: { header: true },
      repeat: { source: 'projects' },
      live: { source: 'login', load: 'view' },
    },
  } as unknown as SiteDocument['components'][number]
  const slottedBtn: Node = {
    ...node('sb', 'button'),
    props: { label: 'x' },
    on: [{ on: 'click', do: { toggle: 'pane' } }],
  } as never
  const slottedRow = {
    ...node('sr', 'table-row', [node('sc', 'table-cell', [slottedBtn])]),
    state,
  } as Node
  const useTbl = {
    id: 'u',
    kind: 'instance',
    name: 'u',
    slot: {},
    component: 'ltbl',
    children: [slottedRow],
  } as unknown as Node
  assert.deepEqual(found(site([useTbl], { components: [tblComp] })), [
    [UNSUPPORTED, 'sr', 'state'],
    [UNSUPPORTED, 'sb', 'on.0'],
  ])

  // override or non-default variant flipping a component-hosted live-row text to code
  const look = { key: 'look', label: 'L', type: 'choice', options: ['a', 'b'] }
  const listComp = (variants: object[] = []) =>
    ({
      id: 'llist',
      name: 'Llist',
      props: variants.length ? [look] : [],
      variants,
      root: node('lroot', 'column', [
        liveList({
          id: 'ml',
          children: [
            node('mr', 'column', [
              {
                ...node('mt', 'text'),
                props: {
                  level: 'p',
                  runs: [{ text: '', bind: { from: 'item', field: 'title' } }],
                },
              },
            ]),
          ],
        }),
      ]),
    }) as unknown as SiteDocument['components'][number]
  const useList = (more: object = {}) =>
    ({
      id: 'ul',
      kind: 'instance',
      name: 'ul',
      slot: {},
      component: 'llist',
      ...more,
    }) as unknown as Node
  assert.deepEqual(
    found(
      site([useList({ overrides: { mt: { props: { level: 'code' } } } })], {
        components: [listComp()],
      }),
    ),
    [[UNSUPPORTED, 'ul', 'parts.mt.props.runs']],
  )
  assert.deepEqual(
    found(
      site([], {
        components: [
          listComp([
            {
              when: { look: 'b' },
              patch: { mt: { props: { level: 'code' } } },
            },
          ]),
        ],
      }),
    ),
    [[UNSUPPORTED, 'lroot', 'variants.0.patch.mt.props.level']],
  )
})

test('repeatable plug-in containers validate their first child (templateIndex) as the live row template', () => {
  const r = sampleRegistry()
  r.use({
    name: 'rep-plugin',
    version: 1,
    api: [API_VERSION],
    runs: ['build'],
    trust: 'declarative',
    kinds: {
      deck: {
        role: 'container',
        parents: ['column', 'box'],
        children: { min: 0, max: 10 },
        repeatable: true,
        tag: () => 'div',
        display: () => 'block',
        props: {},
        styles: [],
        states: [],
        bindable: [],
        label: 'Deck',
        icon: 'layout',
      },
    },
  })
  const state = [{ name: 'pane', values: 'on-off', initial: 'off' }]
  const copyBtn = (id: string): Node => ({
    ...node(id, 'button'),
    props: { label: 'Copy' },
    on: [{ on: 'click', do: { copy: 'address' } }] as Node['on'],
  })
  const deck = (first: Node, second: Node): Node => ({
    ...node('dk', 'deck' as Node['kind'], [first, second]),
    repeat: { source: 'projects' },
    live: { source: 'login', load: 'view' },
  })
  // children[0] is the template row: state and list tool there are refused
  const badFirst = site([
    deck(
      { ...node('r0', 'column', [copyBtn('b0')]), state } as Node,
      node('r1', 'column', [text('ok', 'Static')]),
    ),
  ])
  const ps1 = validateSite(badFirst, r).map(p => [p.code, p.nodeId, p.path])
  assert.deepEqual(ps1, [
    ['INVALID_NODE', 'b0', 'on.0.do'],
    [UNSUPPORTED, 'r0', 'state'],
  ])
  // children[1] is NOT the template row for a non-table repeatable container: state and list tool there are not treated as row template
  const badSecond = site([
    deck(
      node('r0', 'column', [
        text('t0', '', {
          props: { level: 'p', runs: [{ text: '', bind: item('title') }] },
        } as never),
      ]),
      { ...node('r1', 'column', [copyBtn('b1')]), state } as Node,
    ),
  ])
  assert.deepEqual(
    validateSite(badSecond, r).map(p => [p.code, p.nodeId, p.path]),
    [],
  )
})

test('instance.set and component.props[].default value-bound runs are refused without bypassing the rows gate', () => {
  const val = { from: 'value', field: 'theme' }
  const look = { key: 'look', label: 'L', type: 'choice', options: ['a', 'b'] }
  const makeComp = (
    level: 'p' | 'code',
    def?: unknown,
    variants: object[] = [],
  ) =>
    ({
      id: 'txtc',
      name: 'Txtc',
      props: [
        ...(variants.length ? [look] : []),
        {
          key: 'words',
          label: 'W',
          type: 'text',
          part: 't',
          field: 'text',
          ...(def !== undefined ? { default: def } : {}),
        },
      ],
      variants,
      root: node('croot', 'column', [
        { ...node('t', 'text'), props: { level, runs: [{ text: 'x' }] } },
      ]),
    }) as unknown as SiteDocument['components'][number]
  const use = (set?: object) =>
    ({
      id: 'u',
      kind: 'instance',
      name: 'u',
      slot: {},
      component: 'txtc',
      ...(set ? { set } : {}),
    }) as unknown as Node

  // instance.set supplying a value-bound bindHref on a paragraph prop -> refused
  assert.deepEqual(
    found(
      site([use({ words: [{ text: 'go', bindHref: val }] })], {
        values: [TOKEN, THEME],
        components: [makeComp('p')],
      }),
    ),
    [[UNSUPPORTED, 'u', 'parts.t.props.runs']],
  )
  // instance.set supplying a value-bound run on a code prop -> refused; on a paragraph prop -> accepted
  assert.deepEqual(
    found(
      site([use({ words: [{ text: '', bind: val }] })], {
        values: [TOKEN, THEME],
        components: [makeComp('code')],
      }),
    ),
    [[UNSUPPORTED, 'u', 'parts.t.props.runs']],
  )
  assert.deepEqual(
    found(
      site([use({ words: [{ text: '', bind: val }] })], {
        values: [TOKEN, THEME],
        components: [makeComp('p')],
      }),
    ),
    [],
  )
  // component.props[].default supplying a value-bound bindHref -> refused once (not duplicated on use)
  assert.deepEqual(
    found(
      site([use()], {
        values: [TOKEN, THEME],
        components: [makeComp('p', [{ text: 'go', bindHref: val }])],
      }),
    ),
    [[UNSUPPORTED, 't', 'props.runs']],
  )
  // component.props[].default supplying a value-bound run on a code part -> refused
  assert.deepEqual(
    found(
      site([], {
        values: [TOKEN, THEME],
        components: [makeComp('code', [{ text: '', bind: val }])],
      }),
    ),
    [[UNSUPPORTED, 't', 'props.runs']],
  )
  // component.props[].default supplying a value-bound run on a paragraph part + non-default variant setting level: 'code' -> refused once
  const varComp = makeComp(
    'p',
    [{ text: '', bind: val }],
    [{ when: { look: 'b' }, patch: { t: { props: { level: 'code' } } } }],
  )
  assert.deepEqual(
    found(site([], { values: [TOKEN, THEME], components: [varComp] })),
    [[UNSUPPORTED, 'croot', 'variants.0.patch.t.props.level']],
  )
  assert.deepEqual(
    found(
      site([use({ look: 'b' })], {
        values: [TOKEN, THEME],
        components: [varComp],
      }),
    ),
    [[UNSUPPORTED, 'croot', 'variants.0.patch.t.props.level']],
  )
})

const use = (id: string, component: string, more: object = {}) =>
  ({ ...node(id, 'instance'), component, ...more }) as unknown as Node
const comp = (id: string, children: Node[], more: object = {}) =>
  ({
    id,
    name: id,
    props: [],
    variants: [],
    root: node(`${id}root`, 'column', children),
    ...more,
  }) as unknown as SiteDocument['components'][number]
const choice = (key: string) => ({
  key,
  label: key,
  type: 'choice',
  options: ['a', 'b'],
})

test("a component whose top block is a use that binds that component's top part to a condition is refused", () => {
  const wrap = comp('wrap', [text('t', 'Hi')], {
    props: [
      {
        key: 'shown',
        label: 'S',
        type: 'toggle',
        part: 'wraproot',
        field: 'hidden',
      },
    ],
  })
  const bind = { shown: { from: 'site', field: 'flag' } }
  const top = { ...comp('top', []), root: use('toproot', 'wrap', { bind }) }
  const doc = site([use('u', 'top')], { components: [top, wrap] })
  assert.deepEqual(found(doc), [[UNSUPPORTED, 'toproot', 'showIf']])
  assert.match(
    validateSite(doc, reg)[0]!.message,
    /^The component's top block has a show condition, but a top block cannot hide itself/,
  )
  // below the top block the condition holds
  assert.deepEqual(
    found(
      site([use('u', 'low')], {
        components: [comp('low', [use('i', 'wrap', { bind })]), wrap],
      }),
    ),
    [],
  )
})

test("a look that makes a block of the component's own live row play its opening is refused at the look, used or not", () => {
  const opens = {
    style: {
      base: {
        hidden: true,
        opacity: 0,
        transition: { what: 'opacity', ms: 200, ease: 'smooth', opening: true },
      },
      when: [
        { state: 'site.theme', is: 'on', decl: { hidden: false, opacity: 1 } },
      ],
    },
  }
  const listed = (patch: object) =>
    comp(
      'feed',
      [liveList({ children: [node('row', 'column', [node('x', 'box')])] })],
      {
        props: [choice('look')],
        variants: [{ when: { look: 'b' }, patch: { x: patch } }],
      },
    )
  const withFeed = (kids: Node[], patch: object = opens) =>
    found(site(kids, { values: [TOKEN, THEME], components: [listed(patch)] }))
  const told = [
    [UNSUPPORTED, 'feedroot', 'variants.0.patch.x.style.base.transition'],
  ]
  const set = { set: { look: 'b' } }
  assert.deepEqual(withFeed([]), told)
  assert.deepEqual(withFeed([use('u', 'feed', set), use('v', 'feed')]), told)
  assert.deepEqual(
    withFeed([use('u', 'feed', set)], { style: { base: { opacity: 0.5 } } }),
    [],
  )
})

test('a site value frozen by a use inside a component is told at that use only, and two looks are judged together', () => {
  const val = { from: 'value', field: 'theme' }
  const values = [TOKEN, THEME]
  const inner = (level: string, field: string, run?: number) =>
    comp(
      'b',
      [{ ...node('t', 'text'), props: { level, runs: [{ text: 'x' }] } }],
      {
        props: [
          {
            key: 'k',
            label: 'K',
            type: field,
            part: 't',
            field,
            ...(run === undefined ? {} : { run }),
          },
        ],
      },
    )
  const bound = use('i', 'b', { bind: { k: val } })
  for (const b of [inner('p', 'link', 0), inner('code', 'text')])
    for (const a of [comp('a', [bound]), { ...comp('a', []), root: bound }])
      assert.deepEqual(
        found(site([use('u', 'a')], { values, components: [a, b] })),
        [[UNSUPPORTED, 'i', 'bind.k']],
      )

  const looks = comp('c', [text('t', 'x')], {
    props: [choice('x'), choice('y')],
    variants: [
      { when: { x: 'b' }, patch: { t: { props: { level: 'code' } } } },
      {
        when: { y: 'b' },
        patch: { t: { props: { runs: [{ text: '', bind: val }] } } },
      },
    ],
  })
  const both = site([use('u', 'c', { set: { x: 'b', y: 'b' } })], {
    values,
    components: [looks],
  })
  assert.deepEqual(found(both), [[UNSUPPORTED, 'u', 'parts.t.props.runs']])
})

test('a disabled, a row and a state-word problem in nested components are each told once at a use, at their own path', () => {
  const flag = (name: string) => ({
    state: [{ name, values: 'on-off', initial: 'off' }],
  })
  const part = { ...node('x', 'box'), props: { tag: 'ai' } }
  const held = {
    ...node('off', 'row', [
      { ...node('go', 'button'), props: { label: 'Go' } } as Node,
    ]),
    props: { disabled: true },
  }
  const wrap = comp('wrap', [text('t', 'Hi')], {
    props: [
      {
        key: 'shown',
        label: 'S',
        type: 'toggle',
        part: 'wraproot',
        field: 'hidden',
      },
    ],
  })
  const bind = { shown: { from: 'site', field: 'flag' } }
  // `outer` uses `mid`, whose top block is a use of `wrap`, and holds a state round its use of `low`
  const components = [
    comp('outer', [
      use('m', 'mid'),
      {
        ...node('w', 'column', [use('l', 'low')]),
        ...flag('tag'),
      } as unknown as Node,
    ]),
    { ...comp('mid', []), root: use('midroot', 'wrap', { bind }) },
    comp('low', [held, part]),
    wrap,
  ]
  const told = (uses: Node[], cs = components) =>
    validateSite(site(uses, { components: cs }), reg)
      .map(p => `${p.nodeId} ${p.path}`)
      .sort()
  const inComponents = ['l parts.x.props.tag', 'midroot showIf']
  // the row and the state word are told on the component nearest to them; disabled on the page's use, which could disable the button too
  assert.deepEqual(told([use('u', 'outer')]), [
    ...inComponents,
    'u parts.l.off.props.disabled',
  ])
  assert.deepEqual(
    told([
      use('u', 'outer', {
        overrides: { 'l.go': { props: { disabled: true } } },
      }),
    ]),
    inComponents,
  )

  // a page use that brings two of them to a component that is right by itself, two levels down
  const fine = [
    comp('outer', [
      { ...node('w', 'column', [use('l', 'low')]), ...flag('tag') } as Node,
    ]),
    comp('low', [
      { ...held, props: {} },
      { ...part, props: {} },
    ]),
  ]
  assert.deepEqual(told([use('u', 'outer')], fine), [])
  assert.deepEqual(
    told(
      [
        use('u', 'outer', {
          overrides: {
            'l.off': { props: { disabled: true } },
            'l.x': { props: { tag: 'ai' } },
          },
        }),
        use('v', 'outer'),
      ],
      fine,
    ),
    ['u parts.l.off.props.disabled', 'u parts.l.x.props.tag'],
  )
})

test('a look that plays an opening in a live row is judged with the looks that apply beside it', () => {
  const move = { what: 'opacity', ms: 200, ease: 'smooth' }
  const base = { hidden: true, opacity: 0 }
  const when = [
    { state: 'site.theme', is: 'on', decl: { hidden: false, opacity: 1 } },
  ]
  const style = (s: object) => ({ x: { style: s } })
  const opens = style({
    base: { ...base, transition: { ...move, opening: true } },
    when,
  })
  const still = style({ base: { transition: move } })
  const look = (pick: object, patch: object) => ({ when: pick, patch })
  const feed = (variants: object[], kids: Node[] = [], x: object = {}) =>
    found(
      site(kids, {
        values: [TOKEN, THEME],
        components: [
          comp(
            'feed',
            [
              liveList({
                children: [
                  node('row', 'column', [{ ...node('x', 'box'), ...x }]),
                ],
              }),
            ],
            { props: [choice('look'), choice('move')], variants },
          ),
        ],
      }),
    )
  const pick = (set: object) => use('u', 'feed', { set })
  const at = (n: number) => [
    [UNSUPPORTED, 'feedroot', `variants.${n}.patch.x.style.base.transition`],
  ]

  // a look beside it takes the opening away: the default one of another choice, or a later one of the same choice
  for (const beside of [{ move: 'a' }, { look: 'b' }])
    assert.deepEqual(
      feed(
        [look({ look: 'b' }, opens), look(beside, still)],
        [pick({ look: 'b' })],
      ),
      [],
    )
  // a look beside it gives the rest: refused used or not
  const shown = look({ move: 'a' }, style({ when }))
  const turnsOn = look(
    { look: 'b' },
    style({ base: { transition: { ...move, opening: true } } }),
  )
  for (const kids of [[], [pick({ look: 'b' })]])
    assert.deepEqual(feed([shown, turnsOn], kids, { style: { base } }), at(1))
  // of two looks of one pick, the one that opens is named, once
  const faint = look({ look: 'b' }, style({ base: { bg: '#ffffff' } }))
  assert.deepEqual(feed([faint, look({ look: 'b' }, opens)]), at(1))
  assert.deepEqual(
    feed([look({ look: 'b' }, opens), look({ look: 'b' }, opens)]),
    at(1),
  )
  // two looks that open only together are told at the use that picks both
  const pair = [look({ move: 'b' }, style({ when })), turnsOn]
  assert.deepEqual(feed(pair, [], { style: { base } }), [])
  assert.deepEqual(
    feed(pair, [pick({ look: 'b', move: 'b' })], { style: { base } }),
    [[UNSUPPORTED, 'u', 'parts.x.style.base.transition']],
  )
})

test("a site value in one run's link does not hide the same problem in another run", () => {
  const val = { from: 'value', field: 'theme' }
  const inner = comp(
    'b',
    [{ ...node('t', 'text'), props: { level: 'p', runs: [{ text: 'x' }] } }],
    {
      props: [
        {
          key: 'k',
          label: 'K',
          type: 'link',
          part: 't',
          field: 'link',
          run: 0,
        },
      ],
    },
  )
  const outer = comp('a', [use('i', 'b', { bind: { k: val } })])
  const runs = [{ text: 'x' }, { text: 'y', bindHref: val }]
  assert.deepEqual(
    found(
      site([use('u', 'a', { overrides: { 'i.t': { props: { runs } } } })], {
        values: [TOKEN, THEME],
        components: [outer, inner],
      }),
    ),
    [
      [UNSUPPORTED, 'i', 'bind.k'],
      [UNSUPPORTED, 'u', 'parts.i.t.props.runs'],
    ],
  )
})

test('a look on a menu or a text is judged with the looks that apply beside it', () => {
  const val = { from: 'value', field: 'theme' }
  const cell = { from: 'item', field: 'title' }
  const said = [{ text: '', bind: val }]
  const pick = { look: 'b' }
  type Look = [when: object, props: object]
  const judged = (part: Node, looks: Look[], set?: object, row = false) =>
    found(
      site(set ? [use('u', 'c', { set })] : [], {
        values: [TOKEN, THEME],
        components: [
          comp(
            'c',
            [
              row
                ? liveList({ children: [node('row', 'column', [part])] })
                : part,
            ],
            {
              props: [choice('look'), choice('other')],
              variants: looks.map(([when, props]) => ({
                when,
                patch: { t: { props } },
              })),
            },
          ),
        ],
      }),
    )
  const menu = (props: object = {}): Node => ({
    ...node('t', 'menu'),
    props: { which: 'menu', ...props },
  })
  const words = (level: string, runs: object[] = [{ text: 'x' }]): Node =>
    ({ ...node('t', 'text'), props: { level, runs } }) as Node
  const at = (n: number, key: string) => [
    [UNSUPPORTED, 'croot', `variants.${n}.patch.t.props.${key}`],
  ]
  const href = [{ text: 'x', bindHref: val }]

  // each look is wrong on its own, and right with the look that applies beside it: the default one of another choice, or one of the same pick
  const rows: [string, Node, object, object, string, boolean?][] = [
    ['toggle', menu(), { toggle: 'icon' }, { foldOn: 'phone' }, 'toggle'],
    ['code', words('p', said), { level: 'code' }, { level: 'p' }, 'level'],
    ['words', words('code'), { runs: said }, { level: 'p' }, 'runs'],
    ['link', words('p'), { runs: href }, { runs: [{ text: 'y' }] }, 'runs'],
    [
      'row code',
      words('p', [{ text: '', bind: cell }]),
      { level: 'code' },
      { level: 'p' },
      'level',
      true,
    ],
  ]
  for (const [what, part, wrong, right, key, row] of rows) {
    for (const beside of [{ other: 'a' }, pick])
      for (const set of [undefined, pick])
        assert.deepEqual(
          judged(
            part,
            [
              [pick, wrong],
              [beside, right],
            ],
            set,
            row,
          ),
          [],
          what,
        )
    // alone, or beside a look that does not apply, it is refused, used or not, once
    for (const set of [undefined, pick])
      for (const more of [[], [[{ other: 'b' }, right]]] as Look[][])
        assert.deepEqual(
          judged(part, [[pick, wrong], ...more], set, row),
          at(0, key),
          what,
        )
  }

  // a look that is wrong only with the default look beside it
  assert.deepEqual(
    judged(words('p'), [
      [{ other: 'a' }, { level: 'code' }],
      [pick, { runs: said }],
    ]),
    at(1, 'runs'),
  )
  // two looks that are wrong only together, at the use that picks both
  const pair: Look[] = [
    [pick, { runs: said }],
    [{ other: 'b' }, { level: 'code' }],
  ]
  assert.deepEqual(judged(words('p'), pair, pick), [])
  assert.deepEqual(judged(words('p'), pair, { look: 'b', other: 'b' }), [
    [UNSUPPORTED, 'u', 'parts.t.props.runs'],
  ])
  // two looks of one part, each wrong, are each told
  assert.deepEqual(
    judged(menu(), [
      [pick, { toggle: 'icon' }],
      [{ other: 'b' }, { toggle: 'box' }],
    ]),
    [...at(0, 'toggle'), ...at(1, 'toggle')],
  )
  // a look with two frozen links says so once
  assert.deepEqual(
    judged(words('p'), [[pick, { runs: [...href, ...href] }]]),
    at(0, 'runs'),
  )
})

test('a look is named by a field it sets', () => {
  const val = { from: 'value', field: 'theme' }
  const said = [{ text: '', bind: val }]
  const judged = (part: Node, looks: [object, object][], row = false) =>
    found(
      site([], {
        values: [TOKEN, THEME],
        components: [
          comp(
            'c',
            [
              row
                ? liveList({ children: [node('row', 'column', [part])] })
                : part,
            ],
            {
              props: [choice('look'), choice('other')],
              variants: looks.map(([when, t]) => ({ when, patch: { t } })),
            },
          ),
        ],
      }),
    ).map(p => p[2])
  const words = { ...node('t', 'text'), props: { level: 'p', runs: said } }
  const pick = { look: 'b' }
  assert.deepEqual(
    judged(words as Node, [[pick, { props: { level: 'code' } }]]),
    ['variants.0.patch.t.props.level'],
  )
  assert.deepEqual(
    judged(words as Node, [[pick, { props: { level: 'code', runs: said } }]]),
    ['variants.0.patch.t.props.runs'],
  )
  // an opening that needs two looks is told at the one with the transition, or at the style of the one that brings the rest
  const base = { hidden: true, opacity: 0 }
  const opening = {
    style: {
      base: {
        ...base,
        transition: { what: 'opacity', ms: 200, ease: 'smooth', opening: true },
      },
    },
  }
  const shown = {
    style: {
      when: [
        { state: 'site.theme', is: 'on', decl: { hidden: false, opacity: 1 } },
      ],
    },
  }
  const box = node('t', 'box')
  assert.deepEqual(
    judged(
      box,
      [
        [pick, shown],
        [{ ...pick, other: 'b' }, opening],
      ],
      true,
    ),
    ['variants.1.patch.t.style.base.transition'],
  )
  assert.deepEqual(
    judged(
      box,
      [
        [{ other: 'a' }, opening],
        [pick, shown],
      ],
      true,
    ),
    ['variants.1.patch.t.style'],
  )
  // a look that only fades a text whose master has the frozen link, which the default look rewrites
  const linked = {
    ...words,
    props: { level: 'p', runs: [{ text: 'x', bindHref: val }] },
  }
  const rewrites = { props: { runs: [{ text: 'y' }] } }
  for (const [other, path] of [
    [{ style: { base: { opacity: 0.5 } } }, 'style'],
    [{ hide: { phone: true } }, 'hide'],
  ] as [object, string][])
    assert.deepEqual(
      judged(linked as Node, [
        [{ look: 'a' }, rewrites],
        [pick, other],
      ]),
      [`variants.1.patch.t.${path}`],
    )
})

test('past the cap on naming, the last look that writes the field is named', () => {
  const href = [{ text: 'x', bindHref: { from: 'value', field: 'theme' } }]
  const pick = { look: 'b' }
  const looks = { props: [choice('look'), choice('other')] }
  // one part wrong under each look, more than a site names by trial
  const many = Array.from({ length: 1001 }, (_, i) => `f${i}`)
  const filler = comp(
    'a',
    many.map(id => text(id, 'x')),
    {
      ...looks,
      variants: [
        {
          when: pick,
          patch: Object.fromEntries(
            many.map(id => [id, { props: { runs: href } }]),
          ),
        },
      ],
    },
  )
  const last = (first: object) =>
    comp('z', [text('t', 'x')], {
      ...looks,
      variants: [
        { when: first, patch: { t: { props: { runs: [{ text: 'ok' }] } } } },
        { when: pick, patch: { t: { props: { runs: href } } } },
      ],
    })
  for (const before of [[], [filler]])
    for (const first of [pick, { ...pick, other: 'b' }])
      assert.deepEqual(
        found(
          site([], {
            values: [TOKEN, THEME],
            components: [...before, last(first)],
          }),
        ).filter(p => p[1] === 'zroot'),
        [[UNSUPPORTED, 'zroot', 'variants.1.patch.t.props.runs']],
        `${before.length} before`,
      )
})

test('naming the look at fault takes bounded time, however many looks apply together', () => {
  const href = (text: string) => [
    { text, bindHref: { from: 'value', field: 'theme' } },
  ]
  const plain = [{ text: 'x' }]
  const N = 100
  const keys = Array.from({ length: 31 }, (_, i) => `k${i}`)
  const patch = (runs: object[]) =>
    Object.fromEntries(
      Array.from({ length: N }, (_, i) => [`t${i}`, { props: { runs } }]),
    )
  // `when` of look i; a last look, which applies by default, makes every text right or says nothing of its words
  const doc = (when: (i: number) => object, right: boolean) =>
    site([], {
      values: [TOKEN, THEME],
      components: [
        comp(
          'c',
          Array.from({ length: N }, (_, i) => text(`t${i}`, 'x')),
          {
            props: [...keys, 'last'].map(choice),
            variants: [
              ...keys.map((_, i) => ({
                when: when(i),
                patch: patch(href(`l${i}`)),
              })),
              {
                when: { last: 'a' },
                patch: right
                  ? patch(plain)
                  : Object.fromEntries(
                      Object.keys(patch(plain)).map(id => [
                        id,
                        { props: { level: 'p' } },
                      ]),
                    ),
              },
            ],
          },
        ),
      ],
    })
  const took = (d: SiteDocument, wrong: boolean) => {
    // CPU time of this process, not the clock: other work on the machine stretches the clock
    const t0 = process.cpuUsage()
    const ps = validateSite(d, reg)
    const used = process.cpuUsage(t0)
    const ms = (used.user + used.system) / 1000
    assert.equal(
      new Set(ps.map(p => p.path!.split('.')[3])).size,
      wrong ? N : 0,
      JSON.stringify(ps[0]),
    )
    return ms
  }
  const picked = (ks: string[]) => Object.fromEntries(ks.map(k => [k, 'b']))
  const shapes: [string, (i: number) => object][] = [
    ['nested', i => picked(keys.slice(0, i + 1))],
    [
      'half shared, half apart',
      i => picked(i < 15 ? [keys[0]!] : [keys[0]!, keys[i]!]),
    ],
    [
      'half apart, half shared',
      i => picked(i < 15 ? [keys[30]!, keys[i]!] : [keys[30]!]),
    ],
  ]
  for (const [what, when] of shapes) {
    // the same looks with nothing wrong, measured in the same run, so the ratio holds on a loaded machine
    const right = doc(when, true)
    const wrong = doc(when, false)
    took(right, false)
    const best = (d: SiteDocument, w: boolean) =>
      Math.min(...[1, 2, 3, 4].map(() => took(d, w)))
    const base = best(right, false)
    const named = best(wrong, true)
    assert.ok(
      named < base * 5,
      `${what}: ${Math.round(named)} ms to name, ${Math.round(base)} ms with nothing wrong`,
    )
  }
})

test('a reply in else may name one status; then takes none', () => {
  const ok = {
    ...SIGN_IN,
    else: [
      { status: 401, clear: 'token' },
      { status: 0, clear: 'token' },
      { status: 401, goTo: 'home' },
      { status: 403, goTo: 'home' },
    ],
  }
  assert.deepEqual(found(withLive(ok)), [])
  for (const status of [200, 600, 401.5, '401', null])
    one(
      withLive({ ...SIGN_IN, else: [{ clear: 'token', status }] }),
      'INVALID_NODE',
      'live.else.0.status',
      'f',
    )
  one(
    withLive({ ...SIGN_IN, then: [{ clear: 'token', status: 401 }] }),
    'INVALID_NODE',
    'live.then.0.status',
  )
  // a goTo for every status and one for 401 would both run
  for (const list of [
    [{ goTo: 'home' }, { goTo: 'home', status: 401 }],
    [{ goTo: 'home', status: 401 }, { goTo: 'home' }],
    [
      { goTo: 'home', status: 401 },
      { goTo: 'home', status: 401 },
    ],
  ])
    one(
      withLive({ ...SIGN_IN, else: list }),
      'INVALID_NODE',
      'live.else.1.goTo',
    )
})

test('a close reply needs a dialog or a popover around the node', () => {
  const f = form({ ...SIGN_IN, then: [{ close: true }] })
  one(site([f]), 'INVALID_NODE', 'live.then.0.close', 'f')
  const box = (layer: string): Node => ({
    ...node('box', 'column', [text('h', 'Sign in'), f]),
    props: { layer, labelledBy: 'h' },
  })
  const about = (doc: SiteDocument) =>
    found(doc).filter(p => String(p[2]).startsWith('live'))
  assert.deepEqual(about(site([box('dialog')])), [])
  assert.deepEqual(about(site([box('popover')])), [])
  // in a piece only its use can tell
  const uses = (layer?: string) => {
    const u = { ...node('u', 'instance'), component: 'card' }
    const doc = site([
      layer ? { ...box(layer), children: [text('h', 'Sign in'), u] } : u,
    ])
    doc.components = [
      {
        id: 'card',
        name: 'Card',
        root: node('c', 'column', [f]),
        props: [],
        variants: [],
      },
    ]
    return found(doc).filter(p => String(p[2]).includes('live'))
  }
  assert.deepEqual(uses('dialog'), [])
  assert.deepEqual(uses(), [['INVALID_NODE', 'u', 'parts.f.live.then.0.close']])
  one(
    withLive({ ...SIGN_IN, then: [{ close: 'box' }] }),
    'INVALID_NODE',
    'live.then.0',
  )
})

test('change goes on a field, and sets a value, clears one or loads a live node', () => {
  const on = (kind: Node, d: unknown) =>
    found(
      site(
        [form(SIGN_IN, [{ ...kind, on: [{ on: 'change', do: d }] as never }])],
        {
          values: [
            TOKEN,
            { name: 'n', type: 'number', initial: 0, keep: 'view' },
          ],
          liveSources: [LOGIN],
        },
      ),
    ).filter(p => String(p[2]).startsWith('on'))
  const range = field('n', 'n', 'range')
  assert.deepEqual(on(range, { value: 'n', from: 'n' }), [])
  assert.deepEqual(on(range, { load: 'f' }), [])
  assert.equal(on(range, { scrollTo: 'f' }).length, 1)
  assert.equal(on(text('t', 'x'), { value: 'n', from: 'n' }).length, 1)
})
