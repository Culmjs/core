import '../asWritten.ts'
import assert from 'node:assert/strict'
import { withPattern } from '../withPattern.ts'
import { createHash } from 'node:crypto'
import test from 'node:test'
import {
  compilePage,
  compileSite,
  compileSubtree,
  type CompileOptions,
  type HtmlNode,
  type Node,
} from '../../src/index.ts'
import {
  projectsList,
  sampleRegistry,
  siteWith,
  text,
  twoPages,
} from '../kit.ts'
import { FIXTURES } from './fixtures.ts'

const registry = sampleRegistry()
const doc = siteWith([text('t', 'Hello')])
const metaOf = (html: string) =>
  /<meta http-equiv="Content-Security-Policy" content="([^"]*)">/
    .exec(html)![1]
    .replaceAll('&#39;', "'")
const sha = (s: string) =>
  `sha256-${createHash('sha256').update(s).digest('base64')}`
const page = (more: Partial<CompileOptions>) =>
  compilePage(doc, 'home', { registry, ...more })
const html = (more: Partial<CompileOptions>) => {
  const r = page(more)
  assert.ok(r.ok, JSON.stringify(r.problems))
  return r.html
}
const refused = (more: Partial<CompileOptions>, path: string) => {
  const r = page(more)
  assert.equal(r.ok, false, `${path} was accepted`)
  assert.ok(
    r.problems.some(p => p.code === 'INVALID_DOCUMENT' && p.path === path),
    JSON.stringify(r.problems),
  )
}

test('head tags are written once in <head>, after the title and before the style, and JSON-LD cannot close its tag', () => {
  const head: HtmlNode[] = [
    { tag: 'link', attrs: { rel: 'canonical', href: 'https://a.example/' } },
    {
      tag: 'script',
      attrs: { type: 'application/ld+json' },
      raw: { kind: 'json', content: '{"a":"</script>"}' },
    },
  ]
  for (const mode of ['live', 'edit', 'measure'] as const) {
    const h = html({ head, mode })
    const link = '<link rel="canonical" href="https://a.example/">'
    assert.equal(h.split(link).length, 2, mode)
    const at = h.indexOf(link)
    assert.ok(h.indexOf('</title>') < at, mode)
    assert.ok(at < h.indexOf('<style>'), mode)
    assert.ok(at < h.indexOf('</head>'), mode)
    const ld = h.indexOf('<script type="application/ld+json">')
    assert.ok(at < ld && ld < h.indexOf('<style>'), mode)
    assert.ok(!h.includes('</script>"'), mode)
  }
})

test('a host title is the page title in every mode, escaped; without one it is "<page title> · <site name>"', () => {
  for (const mode of ['live', 'edit', 'measure'] as const) {
    const t = (title?: string) =>
      /<title>(.*?)<\/title>/.exec(html({ title, mode }))![1]
    assert.equal(t('Yuki Tanaka'), 'Yuki Tanaka', mode)
    assert.equal(t(undefined), 'Home · Ada', mode)
    assert.equal(t('A <b> & c'), 'A &lt;b&gt; &amp; c', mode)
    assert.equal(t('x'.repeat(200)), 'x'.repeat(200), mode)
    assert.equal(t('a\u00a0b'), 'a\u00a0b', mode)
  }
})

test('compileSite gives every page the given title', () => {
  const site = compileSite(twoPages([text('a', 'A')], [text('b', 'B')]), {
    registry,
    title: 'Yuki Tanaka',
  })
  assert.deepEqual(site.problems, [])
  const pages = site.files.filter(f => f.path.endsWith('index.html'))
  assert.equal(pages.length, 2)
  for (const p of pages)
    assert.ok(p.content.includes('<title>Yuki Tanaka</title>'), p.path)
})

test('a host title that is not plain text of 1 to 200 characters is refused', () => {
  for (const title of [
    '',
    'x'.repeat(201),
    'a\nb',
    'a\0b',
    'a\x7fb',
    'a\u0080b',
    'a\u0085b',
    'a\u009bb',
    'a\u009fb',
    'a\u2028b',
    'a\u2029b',
    7,
    null,
  ])
    for (const mode of ['live', 'edit', 'measure'] as const) {
      const r = page({ title: title as string, mode })
      assert.equal(r.ok, false, `${JSON.stringify(title)} ${mode}`)
      assert.ok(
        r.problems.some(
          p =>
            p.code === 'INVALID_DOCUMENT' &&
            p.path === 'title' &&
            p.message === 'title must be plain text of 1 to 200 characters.',
        ),
        JSON.stringify(r.problems),
      )
    }
})

test('a head tag that is not a link, a meta or a JSON-LD script is refused', () => {
  const bad: unknown[] = [
    { tag: 'script' },
    { tag: 'base', attrs: { href: '/' } },
    { tag: 'meta', attrs: { 'http-equiv': 'refresh' } },
    { tag: 'meta', attrs: { 'HTTP-EQUIV': 'refresh' } },
    {
      tag: 'script',
      attrs: { type: 'module' },
      raw: { kind: 'json', content: '{}' },
    },
    {
      tag: 'script',
      attrs: { type: 'application/ld+json', TYPE: 'module' },
      raw: { kind: 'json', content: '{}' },
    },
    {
      tag: 'script',
      attrs: { type: 'application/ld+json', src: '/x.js' },
      raw: { kind: 'json', content: '{}' },
    },
    {
      tag: 'script',
      attrs: { type: 'application/ld+json' },
      raw: { kind: 'script', content: '{}' },
    },
    { tag: 'link', attrs: { rel: 'canonical', onload: 'x()' } },
    { tag: 'link', attrs: { rel: 'canonical', href: {} } },
    { tag: 'link', attrs: { rel: 'canonical' }, children: ['x'] },
    {
      tag: 'link',
      attrs: { rel: 'stylesheet', href: 'https://a.example/s.css' },
    },
    { tag: 'link', attrs: { rel: 'preconnect', href: 'https://a.example' } },
    { tag: 'link', attrs: { rel: 'modulepreload', href: '/m.js' } },
    { tag: 'link', attrs: { href: 'https://a.example/' } },
    { tag: 'meta', attrs: { charset: 'utf-8' } },
    { tag: 'meta', attrs: { name: 'viewport', content: 'width=1' } },
    { tag: 'meta', attrs: { name: 'VIEWPORT', content: 'width=1' } },
    { tag: 'meta', raw: { kind: 'json', content: '{}' } },
    'link',
    null,
  ]
  for (const tag of bad) refused({ head: [tag as HtmlNode] }, 'head.0')
  refused({ head: 'x' as unknown as HtmlNode[] }, 'head')
})

test('a link of a listed rel and a plain meta are accepted', () => {
  const ok: HtmlNode[] = [
    { tag: 'link', attrs: { rel: 'canonical', href: 'https://a.example/' } },
    {
      tag: 'link',
      attrs: { rel: 'alternate', hreflang: 'fr', href: 'https://a.example/fr' },
    },
    { tag: 'link', attrs: { rel: 'icon', href: '/i.png' } },
    { tag: 'meta', attrs: { property: 'og:title', content: 'Ada' } },
  ]
  const h = html({ head: ok })
  assert.ok(h.includes('<meta property="og:title" content="Ada">'))
  assert.ok(h.includes('<link rel="alternate" hreflang="fr"'))
})

test('a host script is its own <script> after Culm’s, listed in script-src by hash, and counted apart', () => {
  for (const mode of ['live', 'measure'] as const) {
    const r = page({ hostScripts: ['window.a=1'], mode })
    assert.ok(r.ok, JSON.stringify(r.problems))
    assert.ok(r.html.includes('<script>window.a=1</script></body>'), mode)
    assert.equal(
      r.html.lastIndexOf('<script'),
      r.html.indexOf('<script>window.a=1'),
      mode,
    )
    assert.ok(metaOf(r.html).includes(`'${sha('window.a=1')}'`), mode)
    assert.equal(r.stats.scriptBytes.host, 10, mode)
    assert.ok(
      r.problems.every(p => p.path !== 'appScripts'),
      JSON.stringify(r.problems),
    )
  }
})

test('edit mode writes no host script, and a page with none reports no host bytes', () => {
  const r = page({ hostScripts: ['window.a=1'], mode: 'edit' })
  assert.ok(r.ok, JSON.stringify(r.problems))
  assert.ok(!r.html.includes('window.a=1'))
  assert.equal(r.stats.scriptBytes.host, undefined)
  const none = page({})
  assert.ok(none.ok)
  assert.equal(none.stats.scriptBytes.host, undefined)
})

test('a host script that could close its tag is refused before anything is written', () => {
  refused({ hostScripts: ['x="</script>"'] }, 'hostScripts.0')
  refused({ hostScripts: ['ok', '</SCRIPT'] }, 'hostScripts.1')
  // the parser rewrites these before the browser hashes the text, so the hash would not match
  refused({ hostScripts: ['a="<!--"'] }, 'hostScripts.0')
  refused({ hostScripts: ['a=1\r\nb=2'] }, 'hostScripts.0')
  refused({ hostScripts: ['a="\u0000"'] }, 'hostScripts.0')
  refused({ hostScripts: [1 as unknown as string] }, 'hostScripts.0')
  refused({ hostScripts: 'x' as unknown as string[] }, 'hostScripts')
})

test('a frame origin goes into frame-src; anything that is not an https origin or a local dev origin is refused', () => {
  assert.match(
    metaOf(html({ frameOrigins: ['https://w.example'] })),
    /frame-src https:\/\/w\.example;/,
  )
  for (const o of [
    'http://w.example',
    'https://w.example/path',
    '*',
    'http://example.com',
    'http://localhost.evil.com',
    'http://widgets.localhost:4321/x',
    'http://user@localhost',
    'http://localhost:4321/',
    'http://LOCALHOST:4321',
    'http://Widgets.localhost',
    'http://localhost:80',
    'http://localhost:99999',
    'http://.localhost',
    'http://localhost?x',
    'http://localhost#x',
  ])
    refused({ frameOrigins: [o] }, 'frameOrigins.0')
  refused({ frameOrigins: 'x' as unknown as string[] }, 'frameOrigins')
})

test('a local dev origin is a frame origin too, and reaches frame-src on the page and in _headers', () => {
  const dev = [
    'http://localhost:4321',
    'http://widgets.localhost:4321',
    'http://localhost',
    'http://a.b-2.localhost:8080',
  ]
  const policy = metaOf(html({ frameOrigins: dev }))
  assert.match(policy, new RegExp(`frame-src ${dev.join(' ')};`))
  const site = compileSite(twoPages([text('a', 'A')], [text('b', 'B')]), {
    registry,
    frameOrigins: dev,
  })
  assert.deepEqual(site.problems, [])
  const headers = site.files.find(f => f.path === '_headers')!.content
  const pages = site.files.filter(f => f.path.endsWith('index.html'))
  for (const p of [headers, ...pages.map(p => metaOf(p.content))])
    assert.ok(p.includes(`frame-src ${dev.join(' ')};`), p)
})

test('compileSite carries host script hashes and frame origins into _headers and every page', () => {
  const site = compileSite(twoPages([text('a', 'A')], [text('b', 'B')]), {
    registry,
    hostScripts: ['window.a=1'],
    frameOrigins: ['https://w.example'],
  })
  assert.deepEqual(site.problems, [])
  const headers = site.files.find(f => f.path === '_headers')!.content
  const pages = site.files.filter(f => f.path.endsWith('index.html'))
  assert.equal(pages.length, 2)
  for (const policy of [headers, ...pages.map(p => metaOf(p.content))]) {
    assert.ok(policy.includes(`'${sha('window.a=1')}'`), policy)
    assert.match(policy, /frame-src https:\/\/w\.example;/)
  }
  for (const p of pages)
    assert.ok(p.content.includes('<script>window.a=1</script></body>'))
})

test('with no host option, every fixture page is byte for byte what it was', () => {
  const all = FIXTURES.map(([name, d, o]) => {
    const r = compilePage(d, 'home', o)
    assert.ok(r.ok, name)
    return withPattern(r.html)
  }).join('\n')
  assert.equal(
    createHash('sha256').update(all).digest('hex'),
    // beta.9: the form fixture's dialog holds an h2 its aria-labelledby names (a dialog needs a name); was bf820dd85d41758525480819bab3dd9d89216630f85bab8cc250f3b7335689fe
    // beta.9: the states script is the one state write with tab keys and a roving tabindex (R03, 3.8): its text is in every fixture page that has states, and a tab list keeps one tab stop when no tab is selected; was bb16d57b8f5096952b32ecccf1dec4d4759ce17509dd8d968d55a3109341232b
    // beta.9 fix round 1: a tab key held with Alt, Ctrl or Meta is left to the browser, so the states script text changed again (2,312 to 2,348 bytes); was 61eea529d249990bb42c27e153325329f9fbe820d1def79ffd29c4cbb00c6288
    // beta.9 audit hardening: statesHost hardened (prototype form calls, file: goTo guard, visible/enabled tab stops, Shift modifier, Escape stopPropagation and invoking-toggle focus, focusout containment; 2,348 to 3,011 bytes); markup and CSS outside scripts/CSP hashes unchanged; was 1b380cd7b10c789c925ec72012afbb79349c3374d8d2f57425eb72f35d80ff30
    // beta.9 audit hardening round 2: statesHost keeps hover active while pointer or focus remains inside the trigger and compacts track/stop/hover (3,011 to 2,991 bytes); markup and CSS outside scripts/CSP hashes unchanged; was a0c93da269eae98a23ed75cb83565de0fa80ecc700656d0908233b0595c23b14
    // beta.9 hidden-tab-list stop fix (owner ruling 2026-12-14): a selected tab in a hidden tab list keeps the stop (2,991 to 3,104 bytes); was 22bd9012c0e859e90e70cef6549795f78cdae5cd30887ab720b5fcf63c2c8274
    // beta.10: a submit trigger that changes a state lets a form with an address post (3,104 to 3,122 bytes); was 6f44aa3e7fc96738f626164e8b50e32532b3d141f51d8d3cf958011558eec9a3
    // beta.10: a close verb lets a link or a submit button shut its dialog (3,122 to 3,205 bytes); was 05796f55b8233d91b1307c6d0caeaff9378dc0cab0ec8d8453c1d64da2efec78
    // beta.10 Task 1.33: rules of one body in one layer share a selector list, so the CSS of the pages shrinks; scripts unchanged; was 8f61f6910e98e0a6d1ce3d2d2ee60b55939c56e4e2d383fdaffb37aea016974c
    // beta.10 Task 2.7: the states script closes one thing for one Escape and ranks a tab list's tabs for its stop (3,205 to 3,453 bytes); markup and CSS unchanged; was e784564ea2ea565de6579ff9738d1a2c03fdc0714c42714564fa99eeefd2ed9a
    // beta.10: a form's trap label is inert, so a dialog never gives it the focus; nothing else changed; was eb2dfdac4989aa5bac4a49a0c4ec21bec76f8c0f88dc267be5add969d7cc527d
    // beta.11: a menu with no links writes no landmark; nothing else changed; was e4837714a3f2792a4ea549d436b6a52e21a3c5f6ecf51079313f571470ffbdc5
    // beta.11: the states script keeps `aria-pressed` on the choices of a state (3,453 to 3,539 bytes); markup and CSS unchanged; was 21b46999ddd44fd672e6778edf9261faf966f4e8fccc36d933c38351431a91cc
    // beta.11: the states script says the choice of a button a patch draws, and reads the first state a click sets (3,539 to 3,676 bytes); markup and CSS unchanged; was b288d9594dab02752c34a4661cb06d451a0b4d69781f83a6d0854085e5f8bead
    // beta.11: the states script follows a button with `pressed` (3,676 to 3,930 bytes); markup and CSS unchanged; was 8b9110bfe1ec72c4234f8fd5afc1b4b681da7ff4b4b179f972791abce88bca07
    // beta.11: the email script puts the words of a hidden address right as the page loads (277 to 397 bytes); with the old script text the pages are as before; was 9d495f355fab65dddda75a1cf71f4dc0ffc68d4e7503b21bbf26d261571bbb9a
    // after beta.11: the scripts share no names (#90); with the old script text the pages are as before; was 1aecd975714eb6f25b2d5f21a8ad934320a8a5a6c7210272ac7b3ed02c19c400
    '7c0ba33b4f32f97d608616e898e1bf71a6db9a1ffe0dbe83ec4dda5af26a92b5',
  )
})

test('under swap navigation, a page with host scripts is loaded in full', () => {
  const swap = siteWith([text('t', 'Hello')], { navigation: 'swap' })
  const opts = { registry, hostScripts: ['window.a=1'] }
  const r = compilePage(swap, 'home', opts)
  assert.ok(r.ok, JSON.stringify(r.problems))
  assert.match(r.html, /<html[^>]* data-n="0"/)
  const plain = compilePage(swap, 'home', { registry })
  assert.ok(plain.ok)
  assert.match(plain.html, /<html[^>]* data-n="1"/)
})

test('host head tags, alternates and scripts count toward neither the page elements nor a live list row budget', () => {
  const list: Node = {
    ...projectsList(),
    live: { source: 'items', load: 'view', rows: 'rows' },
  }
  const app = siteWith([list], {
    backends: [{ name: 'api', url: 'https://api.example.com' }],
    liveSources: [{ name: 'items', backend: 'api', path: '/items' }],
    languages: [{ code: 'en' }],
  })
  const compile = (more: Partial<CompileOptions>) => {
    const r = compilePage(app, 'home', {
      registry,
      data: { rows: { projects: [] } },
      ...more,
    })
    assert.ok(r.ok, JSON.stringify(r.problems))
    return r
  }
  const max = (h: string) => /data-l-max="(\d+)"/.exec(h)?.[1]
  const bare = compile({})
  const host = compile({
    hostScripts: ['window.a=1', 'window.b=2'],
    head: [{ tag: 'meta', attrs: { name: 'author', content: 'Ada' } }],
    alternates: [{ code: 'en', href: '/', name: 'English' }],
  })
  assert.ok(host.html.includes('hreflang="en"'))
  assert.ok(max(bare.html))
  assert.equal(max(host.html), max(bare.html))
  assert.equal(host.stats.elements, bare.stats.elements)
})

const langs = siteWith(
  [
    {
      id: 'lm',
      kind: 'menu',
      name: 'Languages',
      slot: {},
      props: { which: 'languages' },
    },
  ],
  { languages: [{ code: 'en' }, { code: 'ja' }] },
)
const alternates: NonNullable<CompileOptions['alternates']> = [
  { code: 'en', href: '/', name: 'English' },
  { code: 'ja', href: '/ja/', name: '日本語' },
]
const inLangs = (more: Partial<CompileOptions>) =>
  compilePage(langs, 'home', { registry, ...more })
const navOf = (h: string) => /<nav[^>]*>.*?<\/nav>/s.exec(h)?.[0]

test('alternates are written as alternate links in <head>, after the host head tags and before the style, in every mode', () => {
  const head: HtmlNode[] = [
    { tag: 'meta', attrs: { name: 'author', content: 'Ada' } },
  ]
  for (const mode of ['live', 'edit', 'measure'] as const) {
    const r = inLangs({ alternates, head, mode })
    assert.ok(r.ok, JSON.stringify(r.problems))
    const en = '<link rel="alternate" hreflang="en" href="/">'
    const ja = '<link rel="alternate" hreflang="ja" href="/ja/">'
    assert.equal(r.html.split(en).length, 2, mode)
    assert.equal(r.html.split(ja).length, 2, mode)
    const meta = r.html.indexOf('<meta name="author"')
    assert.ok(meta < r.html.indexOf(en), mode)
    assert.ok(r.html.indexOf(en) < r.html.indexOf(ja), mode)
    assert.ok(r.html.indexOf(ja) < r.html.indexOf('<style>'), mode)
  }
})

test('a languages menu links each alternate with its lang and hreflang, and marks the one in the page language', () => {
  const r = inLangs({ alternates })
  assert.ok(r.ok, JSON.stringify(r.problems))
  const nav = navOf(r.html)
  assert.ok(nav, r.html)
  assert.equal(nav.match(/<a /g)?.length, 2, nav)
  assert.match(
    nav,
    /<a href="\/" lang="en" hreflang="en" aria-current="page">English<\/a>/,
  )
  assert.match(nav, /<a href="\/ja\/" lang="ja" hreflang="ja">日本語<\/a>/)
  // the page's lang decides which one is current, so the two never disagree
  const ja = inLangs({ alternates, lang: 'ja' })
  assert.ok(ja.ok, JSON.stringify(ja.problems))
  assert.match(ja.html, /<html lang="ja"/)
  const jaNav = navOf(ja.html)!
  assert.match(jaNav, /<a href="\/" lang="en" hreflang="en">English<\/a>/)
  assert.match(
    jaNav,
    /<a href="\/ja\/" lang="ja" hreflang="ja" aria-current="page">日本語<\/a>/,
  )
})

test('with no alternate in the page language, no link is current and a dropdown reads the plain label', () => {
  const drop = siteWith(
    [
      {
        id: 'lm',
        kind: 'menu',
        name: 'Languages',
        slot: {},
        props: { which: 'languages', as: 'dropdown' },
      },
    ],
    { languages: [{ code: 'en' }, { code: 'ja' }] },
  )
  const r = compilePage(drop, 'home', {
    registry,
    lang: 'ja',
    alternates: [{ code: 'en', href: '/', name: 'English' }],
  })
  assert.ok(r.ok, JSON.stringify(r.problems))
  const nav = navOf(r.html)!
  assert.ok(!nav.includes('aria-current'), nav)
  assert.match(nav, /<summary>Languages<\/summary>/)
})

test('a language link whose direction differs from the page carries its own dir, both ways', () => {
  const both = siteWith(
    [
      {
        id: 'lm',
        kind: 'menu',
        name: 'Languages',
        slot: {},
        props: { which: 'languages' },
      },
    ],
    { languages: [{ code: 'en' }, { code: 'ar', dir: 'rtl' }] },
  )
  const alts = [
    { code: 'en', href: '/', name: 'English' },
    { code: 'ar', href: '/ar/', name: 'العربية' },
  ]
  for (const mode of ['live', 'edit'] as const) {
    const en = compilePage(both, 'home', { registry, alternates: alts, mode })
    assert.ok(en.ok, JSON.stringify(en.problems))
    const enNav = navOf(en.html)!
    assert.match(enNav, /<a [^>]*lang="ar" dir="rtl"[^>]*>العربية<\/a>/, mode)
    assert.match(
      enNav,
      /<a [^>]*lang="en"(?![^>]*dir=)[^>]*>English<\/a>/,
      mode,
    )
    // on a right-to-left page, the left-to-right language says so, or it would inherit rtl
    const ar = compilePage(both, 'home', {
      registry,
      alternates: alts,
      mode,
      lang: 'ar',
    })
    assert.ok(ar.ok, JSON.stringify(ar.problems))
    assert.match(ar.html, /<html lang="ar" dir="rtl">/, mode)
    const arNav = navOf(ar.html)!
    assert.match(arNav, /<a [^>]*lang="en" dir="ltr"[^>]*>English<\/a>/, mode)
    assert.match(
      arNav,
      /<a [^>]*lang="ar"(?![^>]*dir=)[^>]*>العربية<\/a>/,
      mode,
    )
  }
})

test("a language's labels name the menus, links and skip link; other languages keep the English words", () => {
  const AR = {
    siteMenu: 'قائمة الموقع',
    footerMenu: 'قائمة التذييل',
    menu: 'القائمة',
    languages: 'اللغات',
    breadcrumb: 'مسار التنقل',
    skip: 'انتقل إلى المحتوى',
  }
  const RU = { siteMenu: 'Меню сайта', footerMenu: 'Меню в подвале' }
  const m = (id: string, props: Node['props']): Node => ({
    id,
    kind: 'menu',
    name: id,
    slot: {},
    props,
  })
  const base = siteWith(
    [
      m('s1', { which: 'menu' }),
      m('s2', { which: 'menu', half: 'second' }),
      m('f1', { which: 'footer' }),
      m('d1', { which: 'menu', as: 'dropdown' }),
      m('l1', { which: 'languages', as: 'dropdown' }),
      m('l2', { which: 'languages' }),
      {
        id: 'bc',
        kind: 'row',
        name: 'bc',
        slot: {},
        props: { as: 'breadcrumb' },
      },
    ],
    {
      languages: [
        { code: 'en' },
        { code: 'ar', dir: 'rtl', labels: AR },
        { code: 'ru', labels: RU },
        { code: 'ja' },
      ],
    },
  )
  const doc = {
    ...base,
    // a menu with no links is not written, and `half` needs two
    pages: ['', '2'].flatMap(n =>
      base.pages.map(p => ({
        ...p,
        id: p.id + n,
        slug: n ? '/two' : p.slug,
        inMenu: true,
        inFooter: true,
        root: n ? { ...p.root, id: 'root2', children: [] } : p.root,
      })),
    ),
    header: { ...base.header, children: [m('hm', { which: 'menu' })] },
  }
  const alts = [{ code: 'ar', href: '/ar/', name: 'العربية' }]
  for (const mode of ['live', 'edit'] as const) {
    const ar = compilePage(doc, 'home', {
      registry,
      mode,
      lang: 'ar',
      alternates: alts,
    })
    assert.ok(ar.ok, JSON.stringify(ar.problems))
    assert.match(ar.html, /<html lang="ar" dir="rtl">/, mode)
    assert.ok(ar.html.includes('aria-label="قائمة الموقع"'), mode)
    assert.ok(ar.html.includes('aria-label="قائمة الموقع (2)"'), mode)
    assert.ok(ar.html.includes('aria-label="قائمة التذييل"'), mode)
    assert.ok(ar.html.includes('aria-label="مسار التنقل"'), mode)
    assert.ok(ar.html.includes('<summary>القائمة</summary>'), mode)
    assert.ok(ar.html.includes('aria-label="اللغات"'), mode)
    assert.ok(!/Site menu|Footer menu|Breadcrumb|>Menu</.test(ar.html), mode)
    if (mode === 'live')
      assert.ok(
        ar.html.includes(
          '<a class="s-skip" href="#main">انتقل إلى المحتوى</a>',
        ),
      )
    else assert.ok(!ar.html.includes('s-skip'))
  }
  // Cyrillic, with no dir: the words not given stay English
  const ru = compilePage(doc, 'home', { registry, lang: 'ru' })
  assert.ok(ru.ok, JSON.stringify(ru.problems))
  assert.ok(!ru.html.includes(' dir='), 'ru has no dir')
  assert.ok(ru.html.includes('aria-label="Меню сайта"'))
  assert.ok(ru.html.includes('aria-label="Меню сайта (2)"'))
  assert.ok(ru.html.includes('aria-label="Меню в подвале"'))
  assert.ok(ru.html.includes('<summary>Menu</summary>'))
  assert.ok(ru.html.includes('Skip to main content'))
  assert.ok(ru.html.includes('aria-label="Breadcrumb"'))
  // a language without labels, and one that is not listed, keep the English words
  for (const lang of ['ja', 'en', 'xx']) {
    const r = compilePage(doc, 'home', { registry, lang })
    assert.ok(r.ok, JSON.stringify(r.problems))
    assert.ok(r.html.includes('aria-label="Site menu"'), lang)
    assert.ok(r.html.includes('aria-label="Site menu (2)"'), lang)
    assert.ok(r.html.includes('aria-label="Footer menu"'), lang)
    assert.ok(r.html.includes('Skip to main content'), lang)
  }
  // a site with no labels at all is byte-identical to one whose language lists none
  const bare = { ...doc, languages: [{ code: 'en' }] }
  const same = { ...doc, languages: [{ code: 'en', labels: {} }] }
  const [a, b] = [same, bare].map(d => compilePage(d, 'home', { registry }))
  assert.ok(a!.ok && b!.ok)
  assert.equal(a!.html, b!.html)
})

test('in edit mode the languages menu still draws its links, without addresses', () => {
  const r = inLangs({ alternates, mode: 'edit' })
  assert.ok(r.ok, JSON.stringify(r.problems))
  const nav = navOf(r.html)
  assert.ok(nav, r.html)
  assert.equal(nav.match(/<a /g)?.length, 2, nav)
  assert.ok(!nav.includes('href'), nav)
  assert.ok(nav.includes('lang="ja"'), nav)
  assert.ok(nav.includes('English'), nav)
})

test('a languages menu as a dropdown is named by the current language, in that language', () => {
  const drop = siteWith(
    [
      {
        id: 'lm',
        kind: 'menu',
        name: 'Languages',
        slot: {},
        props: { which: 'languages', as: 'dropdown' },
      },
    ],
    { languages: [{ code: 'en' }, { code: 'ja' }] },
  )
  const r = compilePage(drop, 'home', { registry, lang: 'ja', alternates })
  assert.ok(r.ok, JSON.stringify(r.problems))
  assert.match(r.html, /<summary lang="ja">日本語<\/summary>/)
})

test('a languages menu with no alternates draws nothing, and the compile stays ok', () => {
  for (const mode of ['live', 'edit'] as const) {
    const r = inLangs({ mode })
    assert.ok(r.ok, JSON.stringify(r.problems))
    assert.equal(navOf(r.html), undefined, mode)
    assert.ok(!r.html.includes('hreflang'), mode)
  }
})

test('an alternate whose address is not a local path or https, or whose code the site does not list, is refused', () => {
  const at = (a: unknown, path: string, d = langs) => {
    const r = compilePage(d, 'home', {
      registry,
      alternates: [a] as CompileOptions['alternates'],
    })
    assert.equal(r.ok, false, `${path} was accepted`)
    assert.ok(
      r.problems.some(p => p.code === 'INVALID_DOCUMENT' && p.path === path),
      JSON.stringify(r.problems),
    )
  }
  for (const href of [
    'javascript:x',
    'http://a.example/',
    '//a.example/',
    '/\\a.example',
    'mailto:a@a.example',
    '#ja',
    'ja/',
    'https:ja/',
    7,
  ])
    at({ code: 'ja', href, name: '日本語' }, 'alternates.0.href')
  at({ code: 'fr', href: '/fr/', name: 'Français' }, 'alternates.0.code')
  at({ code: 1, href: '/fr/', name: 'Français' }, 'alternates.0.code')
  // a site with no languages cannot pass alternates
  at({ code: 'en', href: '/', name: 'English' }, 'alternates.0.code', doc)
  at({ code: 'ja', href: '/ja/', name: '' }, 'alternates.0.name')
  at({ code: 'ja', href: '/ja/', name: 'x'.repeat(41) }, 'alternates.0.name')
  at({ code: 'ja', href: '/ja/' }, 'alternates.0.name')
  // which alternate is current follows from the page's lang, so an alternate cannot say it
  at({ code: 'ja', href: '/ja/', name: 'J', current: true }, 'alternates.0')
  at({ code: 'ja', href: '/ja/', name: 'J', current: false }, 'alternates.0')
  at({ code: 'ja', href: '/ja/', name: 'J', extra: 1 }, 'alternates.0')
  at('ja', 'alternates.0')
  at(null, 'alternates.0')
  const r = compilePage(langs, 'home', {
    registry,
    alternates: 'x' as unknown as CompileOptions['alternates'],
  })
  assert.equal(r.ok, false)
  assert.ok(r.problems.some(p => p.path === 'alternates'))
})

test('alternates name each language once', () => {
  const twice = inLangs({
    alternates: [
      { code: 'en', href: '/', name: 'English' },
      { code: 'en', href: '/en/', name: 'English' },
    ],
  })
  assert.equal(twice.ok, false)
  assert.ok(twice.problems.some(p => p.path === 'alternates.1.code'))
})

test('an alternate of 40 characters at an https address is accepted', () => {
  const r = inLangs({
    alternates: [
      { code: 'en', href: 'https://a.example/', name: 'x'.repeat(40) },
    ],
  })
  assert.ok(r.ok, JSON.stringify(r.problems))
})

test('compileSite writes the same alternates on every page', () => {
  const two = {
    ...twoPages([text('a', 'A')], [text('b', 'B')]),
    languages: [{ code: 'en' }, { code: 'ja' }],
  }
  const site = compileSite(two, { registry, alternates })
  assert.deepEqual(site.problems, [])
  const pages = site.files.filter(f => f.path.endsWith('index.html'))
  assert.equal(pages.length, 2)
  for (const p of pages)
    assert.ok(
      p.content.includes('<link rel="alternate" hreflang="ja" href="/ja/">'),
    )
})

test('compileSubtree checks alternates, and a languages menu in it draws its links without addresses', () => {
  const sub = (more: Partial<CompileOptions>) =>
    compileSubtree(langs, 'home', 'lm', { registry, ...more })
  const r = sub({ alternates })
  assert.ok(r.ok, JSON.stringify(r.problems))
  assert.equal(r.html.match(/<a /g)?.length, 2, r.html)
  assert.ok(!r.html.includes('href'), r.html)
  // with no alternates the menu is not drawn, so there is no element for it
  const none = sub({})
  assert.ok(none.ok, JSON.stringify(none.problems))
  assert.equal(none.html, '')
  const bad = sub({
    alternates: [{ code: 'ja', href: 'javascript:x', name: 'J' }],
  })
  assert.equal(bad.ok, false)
  assert.ok(bad.problems.some(p => p.path === 'alternates.0.href'))
})
