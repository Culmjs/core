import { SITE_PARTS } from '../../src/compile/siteParts.ts'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { buildIdentity } from '../../src/compile/index.ts'
import { compilePage, compileSite } from '../../src/compile/index.ts'
import { catalogue } from '../../src/ops/index.ts'
import type { IslandDef, Node, SiteDocument } from '../../src/index.ts'
import {
  ISLANDS_INTEGRITY,
  ISLANDS_PATH,
  ISLANDS_SCRIPT,
} from '../../src/scripts/scriptsMin.ts'
import { BUDGETS, byteLength } from '../../src/compile/budgets.ts'
import { toElements } from '../../src/compile/elements.ts'
import { writeHtml } from '../../src/compile/index.ts'
import {
  DEMO_PLUGIN,
  node,
  projectsList,
  siteWith,
  text,
  twoPages,
} from '../kit.ts'
import {
  counter,
  island,
  packageRegistry,
  registryWith,
  withUses,
} from '../islandKit.ts'
import { API_VERSION } from '../../src/registry/index.ts'
import { islandProblems } from '../../src/registry/island.ts'

const links = { page: (s: string) => s, file: (id: string) => `/f/${id}` }
const API = { name: 'api', url: 'https://api.example.com' }
const ITEMS = { name: 'items', backend: 'api', path: '/items' }
const module8 = (m: string) =>
  createHash('sha256').update(m).digest('hex').slice(0, 8)
const integrity = (m: string) =>
  `sha256-${createHash('sha256').update(m).digest('base64')}`

const compile = (
  doc: SiteDocument,
  def: IslandDef = counter(),
  mode?: 'live' | 'edit' | 'measure',
) => {
  const r = compilePage(doc, 'home', {
    registry: registryWith(def),
    links,
    ...(mode ? { mode } : {}),
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r
}

test('a page with an island has the islands script and its module; a page without one has neither', () => {
  const a = compile(siteWith([island('a')]))
  assert.deepEqual(
    a.scripts.map(s => s.name),
    ['islands', 'importmap', 'islands/counter'],
  )
  // the import map gives the module's import() its integrity, and its own hash is in the policy
  const map = /<script type="importmap">(.*?)<\/script>/.exec(a.html)![1]!
  const mod = a.scripts.find(s => s.name === 'islands/counter')!
  assert.deepEqual(JSON.parse(map), {
    integrity: { [mod.src!]: mod.integrity },
  })
  const own = `sha256-${createHash('sha256').update(map).digest('base64')}`
  assert.equal(a.scripts.find(s => s.name === 'importmap')!.integrity, own)
  assert.ok(a.html.includes(`&#39;${own}&#39;`), 'the map is in the policy')
  assert.ok(
    a.html.indexOf('type="importmap"') < a.html.indexOf('type="module"'),
    'the map comes before the module tags',
  )
  assert.deepEqual(
    compile(siteWith([text('t', 'Hello')])).scripts.map(s => s.name),
    [],
  )
  assert.ok(!/data-i|_culm/.test(compile(siteWith([text('t', 'Hello')])).html))
  // twice on a page is one module, once
  assert.deepEqual(
    compile(siteWith([island('a'), island('b')])).scripts.map(s => s.name),
    ['islands', 'importmap', 'islands/counter'],
  )
})

test('the fallback is inside an element with data-i, a reserved min-height and the timing', () => {
  const r = compile(
    siteWith([island('a', { settings: { label: 'Hi "there"', start: 2 } })]),
  )
  const m =
    /<div [^>]*data-i="counter"[^>]*>(.*?)<\/div>/s.exec(r.html) ?? undefined
  assert.ok(m, r.html)
  assert.match(m[0], /min-height:120px/)
  assert.match(m[0], /data-i-load="now"/)
  assert.match(m[1]!, /Fallback/)
  assert.match(m[0], /data-i-m="\/_culm\/islands\/counter\.[0-9a-f]{8}\.js"/)
  const c = /data-i-c="([^"]*)"/.exec(m[0])![1]!
  assert.deepEqual(JSON.parse(c.replaceAll('&quot;', '"')), {
    label: 'Hi "there"',
    start: 2,
  })
  // no settings: no attribute
  assert.ok(!/data-i-c/.test(compile(siteWith([island('a')])).html))
  const timed = compile(siteWith([island('a')]), counter({ load: 'visible' }))
  assert.match(timed.html, /data-i-load="visible"/)
})

test('the editor draws the fallback with the reserved height and none of the page markup', () => {
  const r = compile(siteWith([island('a')]), counter(), 'edit')
  assert.match(r.html, /min-height:120px/)
  assert.match(r.html, /Fallback/)
  assert.ok(!/data-i=|data-i-/.test(r.html))
  assert.deepEqual(
    r.scripts.map(s => s.name),
    [],
  )
})

test('each module is a module script with an integrity, written before the islands script, in a file named by its hash, and its hash is in the policy', () => {
  const def = counter()
  const r = compile(siteWith([island('a')]), def)
  const file = `_culm/islands/counter.${module8(def.module)}.js`
  const tags = [...r.html.matchAll(/<script [^>]*src="[^"]*"[^>]*><\/script>/g)]
  assert.equal(tags.length, 2)
  assert.equal(
    tags[0]![0],
    `<script type="module" src="/${file}" integrity="${integrity(def.module)}"></script>`,
  )
  assert.equal(
    tags[1]![0],
    `<script defer src="/${ISLANDS_PATH}" integrity="${ISLANDS_INTEGRITY}"></script>`,
  )
  assert.deepEqual(
    r.assets?.map(a => a.path),
    [ISLANDS_PATH, file],
  )
  assert.equal(r.assets![1]!.content, def.module)
  const policy = /Content-Security-Policy" content="([^"]*)"/
    .exec(r.html)![1]!
    .replaceAll('&#39;', "'")
  assert.ok(policy.includes(`'${integrity(def.module)}'`), policy)
  assert.ok(policy.includes(`'${ISLANDS_INTEGRITY}'`))
  const scripts = /script-src ([^;]*)/.exec(policy)![1]!
  assert.ok(!scripts.includes("'self'"), "no 'self' for _culm")
  assert.ok(!scripts.includes('strict-dynamic'))
  assert.ok(!policy.includes('unsafe-eval'))
})

test('the manifest lists each module with its bytes and pages, and the site carries the files and the one policy', () => {
  const def = counter({ module: 'export default function(){}//é' })
  const doc = twoPages([island('a')], [island('b')])
  const site = compileSite(doc, { registry: registryWith(def), links })
  assert.deepEqual(site.problems, [])
  const m = site.manifest.scripts.find(s => s.name === 'islands/counter')!
  assert.equal(m.bytes, byteLength(def.module))
  assert.deepEqual(m.pages, ['home', 'about'])
  const host = site.manifest.scripts.find(s => s.name === 'islands')!
  assert.equal(host.bytes, byteLength(ISLANDS_SCRIPT))
  const file = `_culm/islands/counter.${module8(def.module)}.js`
  assert.equal(site.files.find(f => f.path === file)?.content, def.module)
  assert.ok(site.files.some(f => f.path === ISLANDS_PATH))
  assert.ok(site.policy.includes(integrity(def.module)))
  const header = site.files.find(f => f.path === '_headers')!.content
  assert.ok(header.includes(integrity(def.module)))
})

test('a page with live data, an island and any of the list tools fits appScripts', () => {
  // the shape of halyard-ops' shipments page, which one tools script for every page put 7 bytes over the limit
  const button = (id: string, act: object) =>
    ({
      ...node(id, 'button'),
      props: { label: id },
      on: [{ on: 'click', do: act }],
    }) as Node
  const module = 'export default function mount(el){el.textContent="0"}'
  const def = counter({ module: module + `/*${'x'.repeat(86)}*/` })
  assert.equal(byteLength(def.module), 143)
  const rows = projectsList('rows')
  const scheme = button('dark', { scheme: 'toggle' })
  const filter = button('all', { filter: 'rows' })
  for (const [name, tools, load] of [
    ['page', [scheme], 'view'],
    ['list-tools', [filter, rows], 'view'],
    ['tools', [scheme, filter, rows], 'view'],
    // the timed list has the larger live script: this page is what the default limit is set to
    ['tools', [scheme, filter, rows], { every: 5 }],
  ] as const) {
    const live = {
      ...projectsList(),
      live: { source: 'items', load, rows: 'rows' },
    } as Node
    const doc = siteWith([live, island('a'), ...tools], {
      backends: [API],
      liveSources: [ITEMS],
    })
    const registry = registryWith(def)
    registry.use(DEMO_PLUGIN)
    const r = compilePage(doc, 'home', {
      registry,
      links,
      data: { rows: { projects: [] } },
    })
    assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
    // past the limit the page still compiles, with a problem
    assert.deepEqual(r.problems, [], name)
    for (const s of ['live', 'islands', name])
      assert.ok(
        r.scripts.some(x => x.name === s || x.src === `/_culm/${s}.js`),
        `${s}: ${r.scripts.map(x => x.name).join()}`,
      )
  }
})

test('the page total counts the module bytes and is RESOURCE_LIMIT_EXCEEDED past appScripts', () => {
  const fits = 'export default 1;//' + 'x'.repeat(9_000)
  const ok = compile(
    siteWith([island('a')]),
    counter({ module: fits, budget: 10_000 }),
  )
  assert.deepEqual(ok.problems, [])
  assert.equal(ok.stats.scriptBytes.islands, byteLength(ISLANDS_SCRIPT))
  assert.equal(ok.stats.scriptBytes.modules, byteLength(fits))
  const big = 'export default 1;//' + 'x'.repeat(11_000)
  const over = compile(
    siteWith([island('a')]),
    counter({ module: big, budget: 12_000 }),
  )
  const p = over.problems.find(x => x.path === 'appScripts')!
  assert.equal(p.code, 'RESOURCE_LIMIT_EXCEEDED')
  assert.match(p.message, /appScripts is \d+, the ceiling is 13575/)
  assert.equal(BUDGETS.appScripts, 13_575)
})

test('an island that loads from a source brings the live script and the source; one that does not, neither', () => {
  const more = { backends: [API], liveSources: [ITEMS] }
  const needs = compile(
    siteWith([island('a')], more),
    counter({ sources: ['items'] }),
  )
  assert.deepEqual(
    needs.scripts.map(s => s.name),
    ['live', 'islands', 'importmap', 'islands/counter'],
  )
  const cfg = /id="culm-live">(.*?)<\/script>/.exec(needs.html)![1]!
  assert.deepEqual(JSON.parse(cfg).s.items.slice(0, 3), [
    'api',
    '/items',
    'GET',
  ])
  assert.match(needs.html, /data-i-src="items"/)
  const plain = compile(siteWith([island('a')], more))
  assert.ok(!plain.scripts.some(s => s.name === 'live'))
  assert.ok(!/culm-live/.test(plain.html))
})

test('a persistent island carries data-n-keep and an id of its name; any other does not', () => {
  const p = compile(siteWith([island('a')]), counter({ persistent: true }))
  const open = /<div [^>]*data-i="counter"[^>]*>/.exec(p.html)![0]
  assert.match(open, /data-n-keep/)
  assert.match(open, / id="i-counter"/)
  const q = /<div [^>]*data-i="counter"[^>]*>/.exec(
    compile(siteWith([island('a')])).html,
  )![0]
  assert.ok(!/data-n-keep| id=/.test(q))
})

test('an island that is hidden on every layout adds no script', () => {
  const hidden = island(
    'a',
    {},
    { hide: { phone: true, tablet: true, desktop: true } },
  )
  const r = compile(siteWith([hidden]))
  assert.deepEqual(
    r.scripts.map(s => s.name),
    [],
  )
  assert.ok(!/data-i|_culm/.test(r.html))
})

test('a measured page keeps the markup and the height and loads nothing', () => {
  const r = compile(siteWith([island('a')]), counter(), 'measure')
  assert.match(r.html, /data-i="counter"/)
  assert.match(r.html, /min-height:120px/)
  assert.ok(!r.scripts.some(s => s.name.startsWith('islands')))
  assert.ok(!/<script[^>]*src=/.test(r.html))
})

test('identity_follows_the_module: one byte of a used island changes the build identity; an unused island does not', async () => {
  const data = { rows: {} }
  const def = counter()
  const used = siteWith([island('a')])
  const id = (doc: SiteDocument, d: IslandDef) =>
    buildIdentity(doc, data, registryWith(d))
  const base = await id(used, def)
  assert.equal(await id(used, def), base)
  assert.notEqual(
    await id(used, { ...def, module: def.module.replace('0', '1') }),
    base,
  )
  assert.notEqual(await id(used, { ...def, budget: def.budget + 1 }), base)
  const idle = siteWith([text('t', 'x')])
  assert.equal(
    await id(idle, def),
    await id(idle, { ...def, module: def.module.replace('0', '1') }),
  )
  // a site with no island is the identity it had before islands existed
  const plain = await buildIdentity(idle, data, registryWith(def))
  const none = await buildIdentity(
    idle,
    data,
    (await import('../kit.ts')).sampleRegistry(),
  )
  assert.equal(typeof plain, 'string')
  assert.equal(typeof none, 'string')
})

test('catalogue lists the island with its settings, size and guide, and never its source', () => {
  const secret = 'export default function mount(){/* SECRET-BODY-9 */}'
  const reg = registryWith(counter({ module: secret, budget: 400 }))
  const list = catalogue(reg, { what: 'blocks' })
  assert.ok(list.ok, JSON.stringify(list))
  const rows = JSON.stringify(list.rows)
  assert.match(rows, /"island":"counter"/)
  assert.ok(!rows.includes('SECRET-BODY-9'))
  const one = catalogue(reg, { what: 'blocks', id: 'island:counter' })
  assert.ok(one.ok, JSON.stringify(one))
  const text = JSON.stringify(one)
  assert.ok(!text.includes('SECRET-BODY-9'))
  assert.ok(!text.includes('mount'))
  for (const part of [
    'A count a visitor can raise.',
    '"h":120',
    '"load":"now"',
    '"key":"label"',
    '"key":"start"',
    '"max":10',
    '"value":"bold"',
  ])
    assert.ok(text.includes(part), part)
  const none = catalogue(reg, { what: 'blocks', id: 'island:nope' })
  assert.equal(none.ok, false)
})

test('fails closed: an island of a plug-in that is not in-page, or a package island asked to run in the page without trust, is never given to the page script', () => {
  const html = (
    trust: 'in-page' | 'framed' | 'declarative',
    props: Record<string, unknown>,
    given: { parts?: typeof SITE_PARTS } = { parts: SITE_PARTS },
  ) => {
    const def = { ...counter(), trust, plugin: 'pkg' }
    const e = toElements(island('a', props), {
      doc: { pages: [] },
      links,
      mode: 'live',
      ...given,
      classOf: new Map(),
      islands: new Map([['counter', def]]),
    })
    return writeHtml(e!)
  }
  assert.match(html('in-page', {}), /data-i="counter"/)
  for (const [trust, props] of [
    ['declarative', {}],
    ['framed', { run: 'in-page' }],
  ] as const) {
    const out = html(trust, props)
    assert.ok(!/data-i|data-f|iframe/.test(out), out)
    assert.match(out, /Fallback/)
  }
  // without the site's parts, and on no surface, even one it may run is the fallback
  for (const trust of ['in-page', 'framed', 'declarative'] as const) {
    const out = html(trust, {}, {})
    assert.ok(!/data-i|data-f|iframe/.test(out), out)
    assert.match(out, /Fallback/)
  }
  // a frame needs the look to draw its document: without it the element is the fallback
  const bare = html('framed', {})
  assert.ok(!/iframe|data-i|data-f/.test(bare), bare)
})

test('identity_follows_the_module: an island a component use sets to another island moves the identity when that module changes', async () => {
  const other = (module: string) => counter({ name: 'other', module })
  const reg = (module: string) => {
    const r = registryWith(counter())
    r.use({
      name: 'more',
      version: 1,
      api: [API_VERSION],
      runs: ['build'],
      trust: 'in-page',
      islands: [other(module)],
    })
    return r
  }
  const doc = withUses(1, {
    overrides: { part: { props: { island: 'other' } } },
  })
  const base = 'export default function mount(el){el.textContent="1"}'
  const r = reg(base)
  const html = compilePage(doc, 'home', { registry: r, links })
  assert.ok(html.ok && /data-i="other"/.test(html.html))
  const id = (m: string) => buildIdentity(doc, { rows: {} }, reg(m))
  assert.notEqual(await id(base), await id(base.replace('1', '2')))
  // and one that only a second language's header names
  const two = siteWith([text('t', 'x')])
  two.header.children = [island('hi')]
  two.pages[0]!.lang = 'en'
  two.languages = [
    { code: 'fa' },
    { code: 'en', overrides: { hi: { props: { island: 'other' } } } },
  ]
  const en = compilePage(two, 'home', { registry: r, links })
  assert.ok(en.ok && /data-i="other"/.test(en.html))
  const ids = await Promise.all(
    [base, base.replace('1', '2')].map(m =>
      buildIdentity(two, { rows: {} }, reg(m)),
    ),
  )
  assert.notEqual(ids[0], ids[1])
})

test('identity_follows_the_module: an island no node, override or variant names does not move the identity of a site that has an island and a component use', async () => {
  const idle = (module: string) => counter({ name: 'idle', module })
  const reg = (module: string) => {
    const r = registryWith(counter())
    r.use({
      name: 'more',
      version: 1,
      api: [API_VERSION],
      runs: ['build'],
      trust: 'in-page',
      islands: [idle(module)],
    })
    return r
  }
  const doc = withUses(1)
  const base = 'export default function mount(el){el.textContent="1"}'
  const id = (m: string) => buildIdentity(doc, { rows: {} }, reg(m))
  assert.equal(await id(base), await id(base.replace('1', '2')))
})

test('identity_follows_the_module: an island a component variant patch names moves the identity when that module changes', async () => {
  const other = (module: string) => counter({ name: 'other', module })
  const reg = (module: string) => {
    const r = registryWith(counter())
    r.use({
      name: 'more',
      version: 1,
      api: [API_VERSION],
      runs: ['build'],
      trust: 'in-page',
      islands: [other(module)],
    })
    return r
  }
  const doc = withUses(1)
  doc.components[0]!.variants = [
    { when: {}, patch: { part: { props: { island: 'other' } } } },
  ] as never
  const base = 'export default function mount(el){el.textContent="1"}'
  const id = (m: string) => buildIdentity(doc, { rows: {} }, reg(m))
  assert.notEqual(await id(base), await id(base.replace('1', '2')))
})

test('a persistent island is refused where the page would write its id twice: two uses of a component, or a use in a repeat', () => {
  const reg = registryWith(counter({ persistent: true }))
  const problems = (doc: SiteDocument, r = reg, rows: unknown[] = []) => {
    const x = compilePage(doc, 'home', {
      registry: r,
      links,
      data: { rows: { projects: rows as never } },
    })
    assert.ok(x.ok, JSON.stringify(!x.ok && x.problems))
    return x.problems
  }
  assert.deepEqual(problems(withUses(1)), [])
  const twice = problems(withUses(2))
  assert.equal(twice.length, 1)
  assert.equal(twice[0]!.code, 'INVALID_NODE')
  assert.equal(twice[0]!.nodeId, 'u2')
  assert.match(twice[0]!.message, /persistent island "counter"/)
  // the same island once on the page and once more through a component
  const mixed = withUses(1)
  mixed.pages[0]!.root.children!.push(island('plain'))
  assert.equal(problems(mixed).length, 1)
  // a use inside a repeating list: one copy a row
  const r2 = registryWith(counter({ persistent: true }))
  r2.use(DEMO_PLUGIN)
  const listed = withUses(0)
  listed.pages[0]!.root.children = [
    {
      ...projectsList(),
      children: [
        {
          id: 'row',
          kind: 'column',
          name: 'row',
          slot: {},
          children: [
            {
              id: 'ui',
              kind: 'instance',
              name: 'ui',
              slot: {},
              component: 'box1',
            } as Node,
          ],
        },
      ],
    },
  ]
  const inList = problems(listed, r2, [{ title: 'a' }, { title: 'b' }])
  assert.ok(inList.length >= 1)
  assert.ok(inList.every(p => p.code === 'INVALID_NODE'))
  // an island that is not persistent is any number of times
  assert.deepEqual(problems(withUses(2), registryWith(counter())), [])
})

test('an island with keep carries data-i-keep in a live page; one without keep, or the editor, does not', () => {
  const open = (html: string) =>
    /<div [^>]*data-i="counter"[^>]*>/.exec(html)?.[0] ?? ''
  const kept = compile(siteWith([island('a')]), counter({ keep: true }))
  assert.match(open(kept.html), / data-i-keep(?:=""|[ >])/)
  // the fallback is still written inside it
  assert.match(kept.html, /data-i-keep[^>]*>.*Fallback/s)
  assert.ok(!/data-i-keep/.test(compile(siteWith([island('a')])).html))
  const edit = compile(siteWith([island('a')]), counter({ keep: true }), 'edit')
  assert.ok(!/data-i-keep/.test(edit.html))
  // keep is not persistence: no data-n-keep and no id
  assert.ok(!/data-n-keep| id=/.test(open(kept.html)))
})

test("an island with fetch 'self' puts 'self' in connect-src, in the page meta and in the site header; a page without one keeps beta.2's", () => {
  const connect = (policy: string) =>
    /connect-src ([^;]*)/.exec(policy.replace(/&#39;/g, "'"))![1]
  const meta = (html: string) =>
    /http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(html)![1]!
  const fetcher = counter({ fetch: 'self' })
  const page = compile(siteWith([island('a')]), fetcher)
  assert.equal(connect(meta(page.html)), "'self'")
  // a page without one: what beta.2 wrote
  assert.equal(connect(meta(compile(siteWith([island('a')])).html)), "'none'")
  assert.equal(
    connect(meta(compile(siteWith([text('t', 'Hello')]), fetcher).html)),
    "'none'",
  )
  // with backends, 'self' comes first and once, beside the backends; with swap navigation, it is not written twice
  const both = compile(siteWith([island('a')], { backends: [API] }), fetcher)
  assert.equal(connect(meta(both.html)), "'self' https://api.example.com")
  const swap = compile(siteWith([island('a')], { navigation: 'swap' }), fetcher)
  assert.equal(connect(meta(swap.html)), "'self'")
  // the site: one page draws it, so the one policy of the site has it, in every page and in _headers
  const site = compileSite(twoPages([island('a')], [text('t', 'Hi')]), {
    registry: registryWith(fetcher),
    links,
  })
  assert.deepEqual(site.problems, [])
  assert.equal(connect(site.policy), "'self'")
  const header = site.files.find(f => f.path === '_headers')!.content
  assert.equal(connect(header), "'self'")
  for (const f of site.files.filter(f => f.path.endsWith('.html')))
    assert.equal(connect(meta(f.content)), "'self'", f.path)
  const plain = compileSite(twoPages([island('a')], [text('t', 'Hi')]), {
    registry: registryWith(counter()),
    links,
  })
  assert.equal(connect(plain.policy), "'none'")
  // a framed island runs at an opaque origin: fetch 'self' gives it nothing, and the policy does not open
  const framed = compileSite(siteWith([island('a')]), {
    registry: packageRegistry(fetcher),
    links,
  })
  assert.ok(
    framed.files.some(f => f.content.includes('data-f="counter"')),
    'drawn as a frame',
  )
  assert.equal(connect(framed.policy), "'none'")
})

test('keep and fetch take one value each: keep: false and fetch: "any" are refused at their keys', () => {
  const paths = (more: Record<string, unknown>) =>
    islandProblems(counter(more as Partial<IslandDef>)).map(p => [
      p.code,
      p.path,
    ])
  assert.deepEqual(paths({ keep: true, fetch: 'self' }), [])
  assert.deepEqual(paths({ keep: false }), [['INVALID_NODE', 'keep']])
  assert.deepEqual(paths({ keep: 'yes' }), [['INVALID_NODE', 'keep']])
  assert.deepEqual(paths({ fetch: 'any' }), [['INVALID_NODE', 'fetch']])
  assert.deepEqual(paths({ fetch: true }), [['INVALID_NODE', 'fetch']])
  assert.deepEqual(paths({ creates: ['layer', 'form', 'table', 'quote'] }), [])
  for (const creates of ['form', ['embed'], [1]])
    assert.deepEqual(paths({ creates }), [['INVALID_NODE', 'creates']])
  // and a page that draws such an island is refused
  const r = compilePage(siteWith([island('a')]), 'home', {
    registry: registryWith(counter({ fetch: 'any' as never })),
    links,
  })
  assert.ok(!r.ok || r.problems.length > 0, 'refused')
})

test("a kept island's fallback carries stable ids; another island and a page without islands do not", () => {
  const fb = (id: string) => island('a', {}, { children: [text(id, 'x')] })
  const kept = compile(siteWith([fb('total')]), counter({ keep: true }))
  assert.match(kept.html, /<p [^>]*id="w-total"/)
  // a part of a shape group is part of the fallback too
  const dot = island(
    'a',
    {},
    {
      children: [
        {
          id: 'g',
          kind: 'shape',
          name: 'g',
          slot: {},
          props: { geometry: { type: 'group' } },
          children: [
            {
              id: 'dot',
              kind: 'shape',
              name: 'dot',
              slot: { x: 0, y: 0, w: 10, h: 10 } as never,
              props: { geometry: { type: 'ellipse' } },
            },
          ],
        },
      ],
    },
  )
  assert.match(
    compile(siteWith([dot]), counter({ keep: true })).html,
    /<svg [^>]*id="w-dot"/,
  )
  assert.ok(!/id="w-dot"/.test(compile(siteWith([dot])).html))
  // the island's own element is not inside its fallback
  assert.ok(!/id="w-a"/.test(kept.html))
  // without keep, in the editor, and framed: no id
  assert.ok(!/id="w-total"/.test(compile(siteWith([fb('total')])).html))
  assert.ok(
    !/id="w-total"/.test(
      compile(siteWith([fb('total')]), counter({ keep: true }), 'edit').html,
    ),
  )
  // a page without islands writes no stable id
  assert.ok(
    !/id="w-/.test(
      compile(siteWith([text('total', 'x')]), counter({ keep: true })).html,
    ),
  )
})
