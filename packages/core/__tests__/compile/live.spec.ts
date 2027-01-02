import { brotliCompressSync } from 'node:zlib'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import {
  BUDGETS,
  byteLength,
  checkBudgets,
  type PageStats,
} from '../../src/compile/budgets.ts'
import { compilePage, compileSite } from '../../src/compile/index.ts'
import { lowerLive } from '../../src/compile/live.ts'
import { KINDS } from '../../src/document/index.ts'
import { API_VERSION } from '../../src/registry/index.ts'
import { validateSite } from '../../src/validate/index.ts'
import type { HtmlNode } from '../../src/compile/html.ts'
import type {
  Live,
  LiveSource,
  Node,
  SiteDocument,
  SiteValue,
} from '../../src/document/index.ts'
import {
  LIVE_INTEGRITY,
  LIVE_PATH,
  LIVE_SCRIPT,
  POLLING_SCRIPT,
  BACK_SCRIPT,
} from '../../src/scripts/scriptsMin.ts'
import {
  agentRegistry,
  DEMO_PLUGIN,
  node,
  pressTool,
  projectsList,
  sampleRegistry,
  siteWith,
  text,
  twoPages,
} from '../kit.ts'

const registry = sampleRegistry()
registry.use({
  name: 'flags',
  version: 1,
  api: [API_VERSION],
  runs: ['build'],
  trust: 'declarative',
  sources: [
    { name: 'flags', fields: { title: 'text', on: 'boolean' }, sample: [] },
  ],
})
const API = { name: 'api', url: 'https://api.example.com' }
const ITEMS: LiveSource = { name: 'items', backend: 'api', path: '/items' }
const LOGIN: LiveSource = {
  name: 'login',
  backend: 'api',
  path: '/login',
  method: 'POST',
  cookies: true,
}
const TOKEN: SiteValue = {
  name: 'token',
  type: 'text',
  initial: 'x9',
  keep: 'view',
  secret: { backend: 'api' },
}
const THEME: SiteValue = {
  name: 'theme',
  type: 'text',
  initial: 'light',
  keep: 'tab',
}
const links = {
  page: (slug: string) => slug,
  file: (id: string) => `/f/${id}`,
  form: () => '/_forms',
  // the plain forms below hold a password field
  passwords: true,
}
const liveList = (more: Partial<Live> = {}): Node => ({
  ...projectsList(),
  live: { source: 'items', load: 'view', rows: 'rows', ...more },
})
const withApp = (
  children: Node[],
  more: Partial<SiteDocument> = {},
): SiteDocument =>
  siteWith(children, {
    backends: [API],
    liveSources: [ITEMS, LOGIN],
    values: [THEME],
    ...more,
  })
const field = (id: string, key: string, input?: string): Node => ({
  id,
  kind: 'field',
  name: id,
  slot: {},
  props: { key, ...(input ? { input } : {}) },
})
const compile = (
  doc: SiteDocument,
  mode?: 'live' | 'edit' | 'measure',
  rows: unknown[] = [],
) => {
  const r = compilePage(doc, 'home', {
    registry,
    links,
    ...(mode ? { mode } : {}),
    data: { rows: { projects: rows as never } },
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r
}
const names = (doc: SiteDocument, mode?: 'live' | 'measure') =>
  compile(doc, mode).scripts.map(s => s.name)
const configOf = (html: string) => {
  const m =
    /<script type="application\/json" id="culm-live">(.*?)<\/script>/s.exec(
      html,
    )
  return m ? JSON.parse(m[1]!) : undefined
}
const attr = (html: string, name: string) =>
  [...html.matchAll(new RegExp(`${name}="([^"]*)"`, 'g'))].map(m =>
    m[1]!.replaceAll('&quot;', '"').replaceAll('&amp;', '&'),
  )

test('no_feature_page_is_unchanged: a page with no live node has the same scripts and no stage 5 markup', () => {
  // the fixture home page's HTML digest is pinned by packages/tools/__tests__/build/policy.spec.ts, which core cannot import
  assert.deepEqual(names(siteWith([text('a', 'Hello')])), [])
  const r = compile(siteWith([text('a', 'Hello')]))
  assert.ok(!/culm-live|data-l|data-v|<template/.test(r.html))
  assert.deepEqual(
    names(
      siteWith([
        {
          ...text('b', 'x'),
          state: [{ name: 'k', values: ['a', 'b'], initial: 'a' }],
        },
      ]),
    ),
    ['states'],
  )
  // declared values and sources alone write nothing
  assert.deepEqual(names(withApp([text('a', 'Hello')])), [])
})

test('a timed list on the next page chooses one live script for the whole site', () => {
  const timed: Node = {
    ...projectsList('timed'),
    live: { source: 'items', load: { every: 5 }, rows: 'rows' },
  }
  const doc = twoPages([liveList()], [timed], {
    navigation: 'swap',
    backends: [API],
    liveSources: [ITEMS],
  })
  const s = compileSite(doc, { registry, links })
  assert.deepEqual(s.problems, [])
  assert.deepEqual(
    s.files.filter(f => f.path === LIVE_PATH).map(f => f.content),
    [POLLING_SCRIPT],
  )
  const hash =
    'sha256-' + createHash('sha256').update(POLLING_SCRIPT).digest('base64')
  for (const path of ['index.html', 'about/index.html']) {
    const html = s.files.find(f => f.path === path)!.content
    // the preload and the script tag name the same file
    assert.equal(html.split(`live.js" integrity="${hash}"`).length, 3)
  }
  assert.equal(compile(doc).stats.scriptBytes.live, byteLength(POLLING_SCRIPT))
  assert.ok(brotliCompressSync(POLLING_SCRIPT).length <= 3000)
  assert.ok(byteLength(LIVE_SCRIPT) < byteLength(POLLING_SCRIPT))
})

test('live_page_adds_one_script', () => {
  const r = compile(withApp([liveList()]))
  // the integrity the page carries is the hash of the file it ships, however the script is produced
  const computed = `sha256-${createHash('sha256').update(LIVE_SCRIPT).digest('base64')}`
  assert.equal(LIVE_INTEGRITY, computed)
  assert.ok(r.html.includes(`integrity="${computed}"`))
  assert.deepEqual(
    r.scripts.map(s => s.name),
    ['base', 'states', 'live'],
  )
  // the site keeps a value for longer than the view, so a page the browser held for Back asks again
  assert.equal(r.scripts[0]!.code, BACK_SCRIPT)
  const live = r.scripts[2]!
  assert.deepEqual(live, {
    name: 'live',
    src: `/${LIVE_PATH}`,
    integrity: LIVE_INTEGRITY,
  })
  assert.ok(
    r.html.includes(
      `<script defer src="/${LIVE_PATH}" integrity="${LIVE_INTEGRITY}"></script>`,
    ),
  )
  assert.deepEqual(r.assets, [{ path: LIVE_PATH, content: LIVE_SCRIPT }])
  // the head names it too, so the browser need not read to the end of the page to find it
  assert.ok(
    r.html
      .slice(0, r.html.indexOf('<style>'))
      .includes(
        `<link rel="preload" as="script" href="/${LIVE_PATH}" integrity="${LIVE_INTEGRITY}">`,
      ),
  )
  assert.equal(r.stats.scriptBytes.live, byteLength(LIVE_SCRIPT))
  // the inline script stays what it was: no live code in it
  assert.equal(r.html.match(/<script>/g)?.length, 1)

  const doc = twoPages([liveList()], [text('t', 'About')], {
    backends: [API],
    liveSources: [ITEMS],
  })
  const s = compileSite(doc, { registry, links })
  assert.deepEqual(s.problems, [])
  const entry = s.manifest.scripts.find(x => x.name === 'live')
  assert.deepEqual(entry, {
    name: 'live',
    bytes: byteLength(LIVE_SCRIPT),
    pages: ['home'],
  })
  assert.equal(s.files.filter(f => f.path === LIVE_PATH).length, 1)
  const about = s.files.find(f => f.path === 'about/index.html')!.content
  assert.ok(!about.includes('culm-live') && !about.includes('/_culm/live.js'))
  // the site policy carries the script's hash and the backend
  assert.ok(s.policy.includes(`'${LIVE_INTEGRITY}'`))
  assert.match(s.policy, /connect-src https:\/\/api\.example\.com/)
})

test('rows_are_a_template', () => {
  const r = compile(withApp([liveList()]), 'live', [
    { title: 'SAMPLE ROW ONE', kind: 'a' },
    { title: 'SAMPLE ROW TWO', kind: 'b' },
  ])
  assert.equal(r.html.match(/<template>/g)?.length, 1)
  assert.ok(!r.html.includes('SAMPLE ROW'))
  assert.match(
    r.html,
    /<template><li[^>]*><p[^>]*><span data-l-text="title"><\/span><\/p><\/li><\/template>/,
  )
  const [live] = attr(r.html, 'data-l')
  assert.deepEqual(JSON.parse(live!), {
    source: 'items',
    load: 'view',
    rows: 'rows',
  })
  assert.deepEqual(attr(r.html, 'data-s-live'), ['loading'])
  assert.equal(attr(r.html, 'data-l-max').length, 1)
  // the editor keeps repeating over sample rows
  const edit = compile(withApp([liveList()]), 'edit', [{ title: 'Row A' }])
  assert.ok(edit.html.includes('Row A'))
  assert.ok(!edit.html.includes('<template'))
})

test('rows_are_a_template: a bound link and image, and a repeat.max, are marks on the row', () => {
  const row = node('row', 'column', [
    text('rt', '', {
      props: {
        level: 'p',
        runs: [
          {
            text: '',
            bind: { from: 'item', field: 'title' },
            bindHref: { from: 'item', field: 'kind' },
          },
        ],
      },
    }),
    {
      id: 'pic',
      kind: 'image',
      name: 'pic',
      slot: {},
      props: { alt: '' },
      bind: { src: { from: 'item', field: 'title' } },
    },
    {
      id: 'go',
      kind: 'button',
      name: 'go',
      slot: {},
      props: { label: 'Open' },
      bind: {
        label: { from: 'item', field: 'title' },
        link: { from: 'item', field: 'kind' },
      },
    },
  ])
  const list: Node = {
    ...projectsList(),
    repeat: { source: 'projects', max: 5 },
    children: [row],
    live: { source: 'items', load: 'view' },
  }
  const r = compile(withApp([list]))
  const tpl = /<template>(.*)<\/template>/s.exec(r.html)![1]!
  // a run bound to a field and an address; a button bound to a label and an address; a picture bound to a source
  assert.match(
    tpl,
    /<p[^>]*><a data-l-text="title" data-l-href="kind"><\/a><\/p>/,
  )
  assert.match(tpl, /<img [^>]*data-l-src="title"/)
  assert.ok(!/<img [^>]* src=/.test(tpl))
  assert.match(tpl, /<a [^>]*data-l-text="title" data-l-href="kind">Open<\/a>/)
  assert.deepEqual(attr(r.html, 'data-l-max'), ['5'])
})

test('a live-row image with bind.src and no fallback src keeps its width, height and link', () => {
  const row = node('row', 'column', [
    {
      id: 'pic',
      kind: 'image',
      name: 'pic',
      slot: {},
      props: {
        alt: 'Cover',
        width: 320,
        height: 180,
        link: { url: 'https://example.com' },
      },
      bind: { src: { from: 'item', field: 'title' } },
    },
  ])
  const list: Node = {
    ...projectsList(),
    repeat: { source: 'projects', max: 5 },
    children: [row],
    live: { source: 'items', load: 'view' },
  }
  const r = compile(withApp([list]))
  const tpl = /<template>(.*)<\/template>/s.exec(r.html)![1]!
  assert.match(
    tpl,
    /<a href="https:\/\/example\.com"[^>]*style="display:contents"><img [^>]*data-l-src="title"[^>]*alt="Cover"[^>]*width="320"[^>]*height="180"[^>]*><\/a>/,
  )
  assert.ok(!/<img [^>]* src=/.test(tpl))
})

test('every row binding is marked in the template or refused by validation', () => {
  let marked = 0
  for (const [kind, spec] of Object.entries(KINDS))
    for (const key of spec.bindable) {
      // a field stands in a form: `boundFields.spec.ts` holds its refusal
      if (!Object.hasOwn(spec.props, key) || kind === 'field') continue
      const flag = ['pressed', 'current', 'disabled'].includes(key)
      const bound: Node = {
        ...node('b', kind as Node['kind']),
        props: Object.fromEntries(
          ['label', 'alt', 'summary', 'src'].flatMap(k =>
            // a picture with no source draws nothing to link
            Object.hasOwn(spec.props, k) && (k !== 'src' || key === 'link')
              ? [[k, { alt: '', src: 'https://x.example/a.png' }[k] ?? 'x']]
              : [],
          ),
        ),
        bind: { [key]: { from: 'item', field: flag ? 'on' : 'title' } },
      } as Node
      if (kind === 'shape') bound.props!.geometry = { type: 'rect' }
      if (key === 'tip') {
        // a cell, a menu and a field stand only in a table, a header and a form, and an embed needs a provider
        if (['free', 'table-cell', 'menu', 'field', 'embed'].includes(kind))
          continue
        const cell = node('e', 'table-cell', [node('g', 'box')])
        bound.children =
          kind === 'table'
            ? [node('d', 'table-row', [cell])]
            : kind === 'list' || kind === 'details'
              ? [node('d', 'box')]
              : kind === 'form'
                ? [{ ...node('d', 'button'), props: { label: 'x' } }]
                : undefined
        if (kind === 'icon') bound.props!.name = 'mail'
      }
      const list: Node = {
        ...liveList(),
        repeat: { source: 'flags' },
        children: [node('row', 'column', [bound])],
      }
      const doc = withApp([list])
      const refused = validateSite(doc, registry).some(
        p =>
          p.nodeId === 'b' &&
          p.path === `bind.${key}` &&
          p.code === 'UNSUPPORTED_CAPABILITY',
      )
      if (refused) continue
      const tpl = /<template>(.*)<\/template>/s.exec(compile(doc).html)![1]!
      assert.match(
        tpl,
        flag
          ? /data-r-prop=/
          : key === 'tip'
            ? /data-r-tip="title"/
            : /data-l-(text|href|src)="title"/,
        `${kind}.${key}`,
      )
      if (key !== 'tip') marked++
    }
  // an image's source and link, a button's label, link and three settings, and the link of a row, a column and a box
  assert.equal(marked, 10)
})

test('row_budget', () => {
  const li = (n: number): HtmlNode => ({
    tag: 'li',
    children: Array.from({ length: n - 1 }, () => ({ tag: 'span' })),
  })
  const list = (): HtmlNode => ({
    tag: 'ul',
    attrs: { 'data-l': JSON.stringify({ source: 'items', load: 'view' }) },
    children: [{ tag: 'template', children: [li(10)] }],
  })
  const doc = withApp([])
  const site: HtmlNode = { tag: 'div', children: [list()] }
  const out = lowerLive(site, doc, 1900)
  assert.equal(out.used, true)
  assert.equal(out.rowBudget, 100)
  assert.equal((site.children![0] as HtmlNode).attrs!['data-l-max'], 10)
  // a smaller repeat.max stays; two lists share what is left
  const a = list(),
    b = list()
  b.attrs!['data-l-max'] = 3
  lowerLive({ tag: 'div', children: [a, b] }, doc, 1900)
  // the list that asks for less leaves the rest to the other
  assert.equal(a.attrs!['data-l-max'], 7)
  assert.equal(b.attrs!['data-l-max'], 3)
  // a list that is shown fewer rows than it asks for is said
  const c = list(),
    d = list()
  c.attrs!['data-l-max'] = 40
  d.attrs!['data-l-max'] = 1
  const cut = lowerLive({ tag: 'div', children: [c, d] }, doc, 1900)
  assert.equal(c.attrs!['data-l-max'], 9)
  assert.deepEqual(cut.short, [{ source: 'items', asked: 40, shown: 9 }])
  // no room: no rows
  const none = list()
  lowerLive({ tag: 'div', children: [none] }, doc, 2000)
  assert.equal(none.attrs!['data-l-max'], 0)
})

test('row_budget: the page passes the whole document, so a full page leaves exactly the rows that fit', () => {
  const r = compile(withApp([liveList()]))
  const max = Number(attr(r.html, 'data-l-max')[0])
  const dom = (html: string) =>
    (html.match(/<[a-z][a-z0-9-]*[ >]/g) ?? []).length
  // static elements outside the template, plus the rows the script may add, stay at the ceiling
  const tplOnly = /<template>(.*)<\/template>/s.exec(r.html)![1]!
  const inside = (tplOnly.match(/<[a-z][a-z0-9-]*[ >]/g) ?? []).length
  const outside = dom(r.html) - inside
  assert.ok(max >= 1)
  assert.ok(
    outside + max * inside <= BUDGETS.elements,
    `${outside}+${max}*${inside}`,
  )
  assert.ok(outside + (max + 1) * inside > BUDGETS.elements)
})

test('row_budget: the skip link and the cookie prompt stay inside the document the cap keeps at the ceiling', () => {
  const doc = withApp([liveList()])
  doc.header = { ...doc.header, children: [node('mn', 'menu')] }
  const r = compilePage(doc, 'home', {
    registry,
    links,
    mode: 'live',
    analytics: { vendors: { ga4: 'G-ABCD123456' }, widenPolicy: true },
    data: { rows: { projects: [] as never } },
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  assert.ok(r.html.includes('s-skip') && r.html.includes('s-consent'))
  const max = Number(attr(r.html, 'data-l-max')[0])
  const dom = (html: string) =>
    (html.match(/<[a-z][a-z0-9-]*[ >]/g) ?? []).length
  const tplOnly = /<template>(.*)<\/template>/s.exec(r.html)![1]!
  const inside = (tplOnly.match(/<[a-z][a-z0-9-]*[ >]/g) ?? []).length
  const outside = dom(r.html) - inside
  assert.ok(max >= 1)
  assert.ok(
    outside + max * inside <= BUDGETS.elements,
    `${outside}+${max}*${inside}`,
  )
  assert.ok(outside + (max + 1) * inside > BUDGETS.elements)
})

test('secret_never_in_html', () => {
  const gate: Node = {
    ...text('gate', 'Members'),
    style: {
      when: [
        { state: 'site.token', is: 'set', decl: { color: 'brand' } },
        { state: 'site.token', is: 'unset', decl: { color: 'ink' } },
      ],
    },
  }
  const r = compile(
    withApp([gate, liveList()], {
      values: [TOKEN, THEME],
    }),
  )
  assert.ok(!r.html.includes('x9'), 'the secret initial is in the HTML')
  assert.ok(!r.css.includes('x9'))
  assert.deepEqual(configOf(r.html).v.token, ['text', '', 'view', 'api'])
  assert.deepEqual(configOf(r.html).v.theme, ['text', 'light', 'tab'])
  assert.match(r.html, /<html [^>]*data-v-token="unset"/)
})

test('a store map is written out as single entries, which the live script reads', () => {
  const node = (then: unknown[]) =>
    ({
      ...liveList(),
      live: { source: 'items', load: 'view', rows: 'rows', then },
    }) as Node
  const values = [THEME, { ...THEME, name: 'eta' }]
  const last = { clear: 'theme' }
  assert.equal(
    compile(
      withApp([node([{ store: { theme: 'a', eta: 'b' } }, last])], { values }),
    ).html,
    compile(
      withApp(
        [
          node([
            // in the order of the names, whatever the order in the map
            { store: 'eta', field: 'b' },
            { store: 'theme', field: 'a' },
            last,
          ]),
        ],
        { values },
      ),
    ).html,
  )
})

test('form_has_no_action', () => {
  const form: Node = {
    id: 'f',
    kind: 'form',
    name: 'f',
    slot: {},
    live: {
      source: 'login',
      load: 'submit',
      send: { email: { field: 'email' }, password: { field: 'password' } },
      then: [{ store: 'token', field: 'token' }],
    },
    children: [
      field('em', 'email', 'email'),
      field('pw', 'password', 'password'),
    ],
  }
  const doc = withApp([form], { values: [TOKEN] })
  const r = compile(doc)
  const tag = /<form[^>]*>/.exec(r.html)![0]
  assert.ok(!tag.includes('action'), tag)
  // a native submit (scripts off, or the script not yet run) is a no-op: it posts nothing and does not navigate
  assert.match(tag, /method="dialog"/)
  const body = r.html.slice(r.html.indexOf(tag))
  const live = body.slice(0, body.indexOf('</form>'))
  assert.ok(!/name="form"/.test(live), 'the static form id is in a live form')
  assert.deepEqual(attr(live, 'name'), ['website'], 'only the trap is named')
  assert.match(r.html, /<input[^>]*data-key="email"[^>]*type="email"/)
  assert.match(
    r.html,
    /<input[^>]*data-key="password"[^>]*type="password"[^>]*autocomplete="current-password"/,
  )
  // a plain form keeps its action
  const plain = compile(siteWith([{ ...form, live: undefined }]))
  assert.match(/<form[^>]*>/.exec(plain.html)![0], /action="\/_forms"/)
  assert.match(/<form[^>]*>/.exec(plain.html)![0], /method="post"/)
  assert.match(plain.html, /<input[^>]*name="form"[^>]*value="Contact"/)
  assert.match(plain.html, /<input[^>]*name="name"[^>]*data-key="email"/)
  // the five input types
  const types = (
    ['text', 'email', 'password', 'search', 'number'] as const
  ).map((input, i) => field(`f${i}`, `k${i}`, input))
  const t = compile(siteWith([{ ...form, live: undefined, children: types }]))
  assert.deepEqual(
    [...t.html.matchAll(/<input[^>]*data-key="k\d"[^>]*>/g)].map(
      m => /type="(\w+)"/.exec(m[0])?.[1],
    ),
    [undefined, 'email', 'password', 'search', 'number'],
  )
  assert.equal(
    attr(t.html, 'autocomplete').filter(a => a === 'current-password').length,
    1,
  )
})

test('measure_mode_runs_nothing', () => {
  const doc = withApp([liveList()])
  const live = compile(doc)
  assert.ok(live.scripts.some(s => s.name === 'live'))
  const m = compile(doc, 'measure')
  assert.ok(!m.scripts.some(s => s.name === 'live'))
  assert.ok(!m.html.includes('culm-live'))
  assert.ok(!m.html.includes('live.js'))
  assert.equal(m.assets, undefined)
  assert.deepEqual(attr(m.html, 'data-s-live'), ['loading'])
  // it runs nothing, and reports the live script a build of it ships
  assert.equal(m.stats.scriptBytes.live, live.stats.scriptBytes.live)
})

test('over_ceiling', () => {
  const ok: PageStats = {
    bytes: 1,
    styleBytes: 1,
    scriptBytes: { base: 1, states: 1 },
    elements: 1,
    depth: 1,
  }
  const at = (scriptBytes: Partial<PageStats['scriptBytes']>) =>
    checkBudgets({ ...ok, scriptBytes: { ...ok.scriptBytes, ...scriptBytes } })
  assert.deepEqual(BUDGETS.appScripts, 13_508)
  // live, nav and islands are held to appScripts together; the shared scripts never count in it
  assert.deepEqual(at({ live: 6000, nav: 2500, islands: 3500 }), [])
  assert.deepEqual(at({ live: 13_508 }), [])
  assert.deepEqual(
    at({ live: 13_508, nav: 1 }).map(p => [p.code, p.path]),
    [['RESOURCE_LIMIT_EXCEEDED', 'appScripts']],
  )
  assert.deepEqual(
    at({ base: 10_000, states: 6_193, timeline: 8_192, live: 6000 }),
    [],
  )
})

test('values_and_whens: a when layer on a site value is a root-scoped rule, its first paint is the initial', () => {
  const themed: Node = {
    ...text('t', 'Hi'),
    style: {
      when: [{ state: 'site.theme', is: 'dark', decl: { color: 'brand' } }],
    },
  }
  const r = compile(withApp([themed]))
  assert.match(r.css, /:where\(:root\[data-v-theme="dark"\]\) \.[a-z0-9]+\{/)
  assert.match(r.html, /<html [^>]*data-v-theme="light"/)
  // only this layer needs the script: no live node, but the values are in the config
  assert.deepEqual(
    r.scripts.map(s => s.name),
    ['base', 'live'],
  )
  assert.deepEqual(configOf(r.html).v, { theme: ['text', 'light', 'tab'] })
  // a page that reads no value carries nothing
  assert.ok(!compile(withApp([text('p', 'x')])).css.includes('data-v-'))
})

test('values_and_whens: the reserved live state has a layer', () => {
  const n: Node = {
    ...liveList(),
    style: {
      when: [{ state: 'live', is: 'error', decl: { color: 'brand' } }],
    },
  }
  const r = compile(withApp([n]))
  assert.match(r.css, /\[data-s-live="error"\]/)
})

test('values_and_whens: a text bound to a value shows its initial and is marked', () => {
  const t = text('vt', '', {
    props: {
      level: 'p',
      runs: [{ text: '', bind: { from: 'value', field: 'theme' } }],
    },
  })
  const r = compile(withApp([t]))
  assert.match(r.html, /<[a-z]+ [^>]*data-v-text="theme">light<\//)
  assert.deepEqual(
    r.scripts.map(s => s.name),
    ['base', 'live'],
  )
})

test('triggers: value, clear and load arms go to data-l-on and never to data-s-on', () => {
  const btn = (id: string, on: Node['on']): Node => ({
    id,
    kind: 'button',
    name: id,
    slot: {},
    props: { label: id },
    on,
  })
  const feed = liveList()
  const q: SiteValue = { name: 'q', type: 'text', initial: '', keep: 'view' }
  const n: SiteValue = { name: 'n', type: 'number', initial: 0, keep: 'view' }
  const doc = withApp(
    [
      btn('set', [{ on: 'click', do: { value: 'q', to: 'a b:c' } }]),
      btn('step', [{ on: 'click', do: { value: 'n', by: -1 } }]),
      btn('clear', [{ on: 'click', do: { clear: 'token' } }]),
      btn('reload', [{ on: 'click', do: { load: feed.id } }]),
      {
        id: 'sf',
        kind: 'form',
        name: 'sf',
        slot: {},
        on: [{ on: 'submit', do: { value: 'q', from: 'term' } }],
        children: [field('term', 'term', 'search')],
      },
      feed,
    ],
    { values: [TOKEN, q, n] },
  )
  const r = compile(doc)
  const on = attr(r.html, 'data-l-on')
  assert.deepEqual(on, [
    'click:value:q:to:a%20b%3Ac',
    'click:value:n:by:-1',
    'click:clear:token',
    `click:load:w-${feed.id}`,
    'submit:value:q:from:term',
  ])
  assert.deepEqual(attr(r.html, 'data-s-on'), [])
  assert.match(r.html, new RegExp(`<ul[^>]* id="w-${feed.id}"`))
})

test('live node: the config lists what the page uses', () => {
  const r = compile(withApp([liveList()], { values: [TOKEN, THEME] }))
  const c = configOf(r.html)
  assert.deepEqual(c.b, { api: 'https://api.example.com' })
  assert.deepEqual(c.s, { items: ['api', '/items', 'GET', 0] })
  assert.deepEqual(c.pages, {})
  // a source the page never loads is not in its config
  const login = compile(
    withApp([liveList({ source: 'login' })], { values: [] }),
  )
  assert.deepEqual(configOf(login.html).s, {
    login: ['api', '/login', 'POST', 1],
  })
})

test('live node: goTo replies carry their page address in the config', () => {
  const doc = twoPages(
    [liveList({ then: [{ goTo: 'about' }] })],
    [text('t', 'About')],
    { backends: [API], liveSources: [ITEMS] },
  )
  const r = compile(doc)
  assert.deepEqual(configOf(r.html).pages, { about: '/about' })
})

test('a reload trigger follows its target into a component', () => {
  const reload: Node = {
    id: 'rb',
    kind: 'button',
    name: 'rb',
    slot: {},
    props: { label: 'Again' },
    on: [{ on: 'click', do: { load: 'fl2' } }],
  }
  const card = {
    id: 'card',
    name: 'Card',
    props: [],
    variants: [],
    root: node('cardroot', 'column', [
      reload,
      { ...liveList(), id: 'fl2', children: projectsList('p2').children },
    ]),
  }
  const use: Node = {
    id: 'use',
    kind: 'instance',
    name: 'use',
    slot: {},
    component: 'card',
  }
  const c = compile(withApp([use], { components: [card] }))
  const [on] = attr(c.html, 'data-l-on')
  const target = on!.replace('click:load:', '')
  assert.match(c.html, new RegExp(`<ul[^>]* id="${target}"`))
})

test('a live table keeps its row template in the tbody and gets a row ceiling', () => {
  const table: Node = {
    id: 'tbl',
    kind: 'table',
    name: 'tbl',
    slot: {},
    repeat: { source: 'projects' },
    live: { source: 'items', load: 'view' },
    children: [
      node('tr', 'table-row', [
        node('td', 'table-cell', [
          text('tt', '', {
            props: {
              level: 'p',
              runs: [{ text: '', bind: { from: 'item', field: 'title' } }],
            },
          }),
        ]),
      ]),
    ],
  }
  const r = compile(withApp([table]), 'live', [{ title: 'SAMPLE ROW' }])
  assert.ok(!r.html.includes('SAMPLE ROW'))
  assert.match(
    r.html,
    /<table[^>]* data-l-max="\d+"[^>]*><tbody><template><tr[^>]*><td[^>]*>.*<\/td><\/tr><\/template><\/tbody><\/table>/,
  )
  const [max] = attr(r.html, 'data-l-max').map(Number)
  const dom = (h: string) => (h.match(/<[a-z][a-z0-9-]*[ >]/g) ?? []).length
  const tpl = /<template>(.*)<\/template>/s.exec(r.html)![1]!
  assert.ok(dom(r.html) - dom(tpl) + max! * dom(tpl) <= BUDGETS.elements)
  assert.ok(dom(r.html) - dom(tpl) + (max! + 1) * dom(tpl) > BUDGETS.elements)
})

test('live node: a goTo to a page that is off has no address in the config', () => {
  const doc = twoPages(
    [liveList({ then: [{ goTo: 'about' }] })],
    [text('t', 'About')],
    { backends: [API], liveSources: [ITEMS] },
  )
  doc.pages[1]!.on = false
  assert.deepEqual(configOf(compile(doc).html).pages, {})
})

test('a page with a tool table leaves its live lists two elements fewer', () => {
  // the two boxes bring the page to where two elements more take a row
  const doc = withApp(
    [liveList(), pressTool('go'), node('x', 'box'), node('y', 'box')],
    { agents: { tools: true } },
  )
  const [without, withTools] = [undefined, 'void 0'].map(code => {
    const r = agentRegistry(code)
    r.use(DEMO_PLUGIN)
    const c = compilePage(doc, 'home', { registry: r, links })
    assert.ok(c.ok)
    return c
  })
  assert.equal(withTools!.stats.elements, without!.stats.elements + 2)
  // a row of this list is three elements (li, p, span): two fewer elements are one row fewer here
  assert.deepEqual(attr(without!.html, 'data-l-max'), ['660'])
  assert.deepEqual(attr(withTools!.html, 'data-l-max'), ['659'])
})

test('a live table whose template row is omitted by showIf keeps its header row outside template', () => {
  const header = node('hr', 'table-row', [
    node('hc', 'table-cell', [text('ht', 'Name')]),
  ])
  const row: Node = {
    ...node('tr', 'table-row', [
      node('tc', 'table-cell', [
        text('tt', '', {
          props: {
            level: 'p',
            runs: [{ text: '', bind: { from: 'item', field: 'title' } }],
          },
        }),
      ]),
    ]),
    showIf: { from: 'site', field: 'missing' },
  }
  const table: Node = {
    id: 'tbl',
    kind: 'table',
    name: 'tbl',
    slot: {},
    props: { header: true },
    repeat: { source: 'projects' },
    live: { source: 'items', load: 'view' },
    children: [header, row],
  }
  const r = compile(withApp([table]))
  assert.match(
    r.html,
    /<thead><tr[^>]*><th[^>]*><p[^>]*>Name<\/p><\/th><\/tr><\/thead>/,
  )
  assert.doesNotMatch(r.html, /<template>/)
  assert.deepEqual(attr(r.html, 'data-l-max'), [])
})

test('a live-row button with bind.label puts data-l-text on its inner span when it has an icon, iconOnly, or shapes', () => {
  const iconBtn: Node = {
    id: 'b1',
    kind: 'button',
    name: 'b1',
    slot: {},
    props: { label: 'Open', icon: 'arrow-right' },
    bind: {
      label: { from: 'item', field: 'title' },
      link: { from: 'item', field: 'kind' },
    },
  }
  const iconOnlyBtn: Node = {
    id: 'b2',
    kind: 'button',
    name: 'b2',
    slot: {},
    props: { label: 'Open', icon: 'arrow-right', iconOnly: true },
    bind: { label: { from: 'item', field: 'title' } },
  }
  const shapeBtn: Node = {
    id: 'b3',
    kind: 'button',
    name: 'b3',
    slot: {},
    props: { label: 'Open' },
    bind: { label: { from: 'item', field: 'title' } },
    children: [
      {
        id: 'sh',
        kind: 'shape',
        name: 'sh',
        slot: {},
        placement: { mode: 'behind' },
        props: { geometry: { type: 'ellipse' }, fill: 'brand' },
      },
    ],
  }
  const list: Node = {
    ...projectsList(),
    repeat: { source: 'projects', max: 5 },
    children: [node('row', 'column', [iconBtn, iconOnlyBtn, shapeBtn])],
    live: { source: 'items', load: 'view' },
  }
  const r = compile(withApp([list]))
  const tpl = /<template>(.*)<\/template>/s.exec(r.html)![1]!
  // icon button: data-l-href on outer <a>, data-l-text on inner <span> next to <svg>
  assert.match(
    tpl,
    /<a [^>]*data-l-href="kind"><svg[^>]*>.*?<\/svg><span data-l-text="title">Open<\/span><\/a>/,
  )
  assert.doesNotMatch(tpl, /<a [^>]*data-l-text=/)
  // iconOnly button: preserves .s-vh and <svg>
  assert.match(
    tpl,
    /<button [^>]*><svg[^>]*>.*?<\/svg><span class="s-vh" data-l-text="title">Open<\/span><\/button>/,
  )
  assert.doesNotMatch(tpl, /<button [^>]*data-l-text=/)
  // shape button: preserves background shape and puts data-l-text on inner <span>
  assert.match(
    tpl,
    /<button [^>]*><svg[^>]*><ellipse[^>]*><\/ellipse><\/svg><span data-l-text="title">Open<\/span><\/button>/,
  )
})

test('a favicon link in head counts toward the static elements in lowerLive', () => {
  const doc = withApp([liveList()])
  const r = compilePage(doc, 'home', {
    registry: sampleRegistry(),
    links: { page: s => s, file: id => `/assets/${id}` },
    favicon: 'favicon.ico',
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  const [max] = attr(r.html, 'data-l-max').map(Number)
  const dom = (h: string) => (h.match(/<[a-z][a-z0-9-]*[ >]/g) ?? []).length
  const tpl = /<template>(.*)<\/template>/s.exec(r.html)![1]!
  assert.ok(dom(r.html) - dom(tpl) + max! * dom(tpl) <= BUDGETS.elements)
  assert.ok(dom(r.html) - dom(tpl) + (max! + 1) * dom(tpl) > BUDGETS.elements)
})

test('the dnsPrefetch tags count toward the static elements in lowerLive', () => {
  const doc = withApp([
    liveList(),
    ...[1, 2, 3].map(i => ({
      ...node(`out${i}`, 'button'),
      props: { label: 'Go', link: { url: `https://h${i}.example.com/` } },
    })),
  ])
  doc.dnsPrefetch = true
  const r = compilePage(doc, 'home', { registry: sampleRegistry() })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  assert.equal(r.html.match(/rel="dns-prefetch"/g)!.length, 3)
  const [max] = attr(r.html, 'data-l-max').map(Number)
  const dom = (h: string) => (h.match(/<[a-z][a-z0-9-]*[ >]/g) ?? []).length
  const tpl = /<template>(.*)<\/template>/s.exec(r.html)![1]!
  assert.ok(dom(r.html) - dom(tpl) + max! * dom(tpl) <= BUDGETS.elements)
  assert.ok(dom(r.html) - dom(tpl) + (max! + 1) * dom(tpl) > BUDGETS.elements)
})
