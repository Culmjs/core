import '../asWritten.ts'
import assert from 'node:assert/strict'
import { withPattern } from '../withPattern.ts'
import { createHash } from 'node:crypto'
import test from 'node:test'
import {
  compilePage,
  compileSite,
  type CompiledSite,
  type Node,
  type SiteDocument,
} from '../../src/index.ts'
import { itemsRegistry, node, siteWith, text, twoPages } from '../kit.ts'
import {
  NAV_INTEGRITY,
  SCHEME_INTEGRITY,
} from '../../src/scripts/scriptsMin.ts'

const registry = itemsRegistry()
const btn = (id: string, d: object): Node => ({
  ...node(id, 'button'),
  props: { label: id },
  on: [{ on: 'click', do: d }] as Node['on'],
})
// a tracked container: the pointer script wires it only as the page loads
const tracked = (id: string): Node => ({
  ...node(id, 'box', [text(`${id}t`, 'x')]),
  props: { track: true },
})
const swap = (nodes: Node[]) => siteWith(nodes, { navigation: 'swap' })
const page = (doc: SiteDocument) => {
  const r = compilePage(doc, 'home', { registry, mode: 'live' })
  assert.ok(r.ok, JSON.stringify(r.problems))
  return r
}
const files = (s: CompiledSite) => s.files.map(f => f.path)
const file = (s: CompiledSite, path: string) =>
  s.files.find(f => f.path === path)!.content
const NAV = '<script defer src="/_culm/nav.js"'
const sha = (s: string) => createHash('sha256').update(s).digest('hex')
// beta.9 Task 9.16: the nav script changed (culm:nav), so its integrity did; with the new integrity put back to the old one this
// page's HTML is still e9809966ba783d6575adc1bcd7696070405dddb8a55b3ce39312e29b1d978607, the parent commit's
// beta.9 audit hardening: navHost hardened (validates swap targets before mutating, uses location.replace after pushState/popstate, catches v.finished, targets Culm style, reloads on tracker data-* changes; 2,423 to 2,497 bytes), so its integrity changed; markup and CSS outside the nav integrity hash are unchanged; was a71eb6f66b827cf0960e6fb1f850b67d45672c28a53c4aae57978390344f81f2
// beta.10 Task 2.7: nav.js finds Culm's own style in both pages (2,497 to 2,489 bytes), so its integrity changed and nothing else; was 78cb48f94ec957fa2a047abc1382b954b46c371711daf1518f951032022d4556
// beta.11: nav.js may add the page tools' files and runs every inline script of a page (2,489 to 2,478 bytes); with the old integrity put back the page is still 1f30c493ca212ae78ecd17b9b0016252ebdbf38476888748790a71b3ff8d86d2
// beta.11: nav.js may add the search's file (2,478 to 2,485 bytes); with the old integrity put back the page is still 616788016da433c057eca1c55d72bbe7fe271404d0ed059782ddca8264371b32
// beta.11: nav.js may add the agents' tool scripts and asks again for a file that failed (2,485 to 2,497 bytes); with the old integrity put back the page is still 7b8379a78d48ed16c85bf8fdb1f99b3725d929a2dd7c8388aae89e129cc90d11
// beta.11: nav.js keeps the state of the history entry (2,497 to 2,499 bytes); with the old integrity put back the page is still a7992f0c43d6a92498abcd9e97d207009f9b0bcac2ad0c1ebf7f9b3c6b6b56c6
// beta.11: the two lines above meet in one nav.js (2,496 bytes); with the old integrity put back the page is still 018f0c8adea2291570bb6dcaf8b224720937dea03bb9409ebe9b97a5905adb45
// nav.js keeps the scroll place and loads the page after a failed step (2,496 to 2,499 bytes); with the old integrity put back the page is still 98dffc38999544d9ab0659760cc01b76d17e29f46081cad9e78087019d9f010a
// nav.js shares no names (#90; 2,499 to 2,701 bytes, and 1,334 to 1,277 with Brotli); with the old integrity put back the page is still 61e073b4a02e2eabf70656e22ce78b66b4ccc8860b959c719b440fdb6704e06d
const PLAIN_SWAP_SHA =
  'c71d5f1d56a53fb2e3ab608f1e64b6b6e1c5a18a59f602d374a49c7a07979a75'

test('a page that loads in full (a tracked container) loads no nav.js', () => {
  const r = page(swap([tracked('b')]))
  assert.match(r.html, /<html[^>]* data-n="0"/)
  assert.ok(!r.html.includes('nav.js'))
  assert.ok(!r.assets?.some(a => a.path === '_culm/nav.js'))
  assert.ok(!r.scripts.some(s => s.name === 'nav'))
  assert.equal(r.stats.scriptBytes.nav, undefined)
})

test('a plain page of a swap site still loads nav.js, and its HTML is the parent commit', () => {
  const r = page(swap([text('a', 'Hello')]))
  assert.match(r.html, /<html[^>]* data-n="1"/)
  assert.ok(r.html.includes(NAV))
  // with the names of the agents' scripts and the second try of a file that failed
  assert.equal(r.stats.scriptBytes.nav, 2701)
  assert.equal(sha(withPattern(r.html)), PLAIN_SWAP_SHA)
})

test('one page can swap: nav.js, its hash and connect-src stay, on that page only', () => {
  const doc = twoPages([text('a', 'Hello')], [tracked('c')], {
    navigation: 'swap',
  })
  const s = compileSite(doc, { registry })
  assert.deepEqual(s.problems, [])
  assert.ok(files(s).includes('_culm/nav.js'))
  assert.match(file(s, '_headers'), /connect-src 'self'/)
  assert.ok(file(s, '_headers').includes(`'sha256-`))
  assert.ok(file(s, 'index.html').includes(NAV))
  assert.ok(!file(s, 'about/index.html').includes('nav.js'))
  assert.match(file(s, 'about/index.html'), /data-n="0"/)
})

test('no page can swap: no nav.js, no nav hash, connect-src none', () => {
  const doc = twoPages(
    [tracked('b'), btn('s', { scheme: 'toggle' })],
    [tracked('c')],
    { navigation: 'swap' },
  )
  const s = compileSite(doc, { registry })
  assert.deepEqual(s.problems, [])
  assert.ok(!files(s).includes('_culm/nav.js'))
  assert.ok(!s.manifest.scripts.some(x => x.name === 'nav'))
  assert.match(file(s, '_headers'), /connect-src 'none'/)
  for (const f of s.files) assert.ok(!f.content.includes('nav.js'), f.path)
  // the nav hash is the one thing a swap site adds to script-src
  const swapping = compileSite(
    twoPages([text('a', 'Hi')], [tracked('c')], {
      navigation: 'swap',
    }),
    { registry },
  )
  const hashes = (s: CompiledSite) =>
    new Set(file(s, '_headers').match(/'sha256-[^']+'/g))
  assert.ok(hashes(swapping).has(`'${NAV_INTEGRITY}'`))
  assert.ok(!hashes(s).has(`'${NAV_INTEGRITY}'`))
  assert.ok(hashes(s).has(`'${SCHEME_INTEGRITY}'`))
  // and a scheme button adds two: the restore script and page.js
  assert.equal(hashes(swapping).size + 1, hashes(s).size)
})

test('a page of a swap site that loads in full says every reason, and a site counts its pages', () => {
  const why = (doc: SiteDocument, more: object = {}) => {
    const r = compilePage(doc, 'home', { registry, mode: 'live', ...more })
    assert.ok(r.ok, JSON.stringify(r.problems))
    return r.fullLoad
  }
  assert.equal(why(swap([text('a', 'Hello')])), undefined)
  assert.deepEqual(why(swap([tracked('b')]), { hostScripts: ['window.x=1'] }), [
    'pointer tracking',
    'a script of a plug-in',
  ])
  // a site that does not swap has nothing to say
  assert.equal(why(siteWith([tracked('b')])), undefined)
  assert.equal(
    compileSite(siteWith([tracked('b')]), { registry }).swap,
    undefined,
  )
  const small = {
    ...registry,
    limits: { ...registry.limits, appScripts: 2000 },
  }
  assert.deepEqual(why(swap([text('a', 'Hello')]), { registry: small }), [
    'its scripts and nav.js pass limits.appScripts',
  ])
  const doc = twoPages([text('a', 'Hello')], [tracked('c')], {
    navigation: 'swap',
  })
  const s = compileSite(doc, { registry })
  assert.deepEqual(s.swap, {
    pages: 2,
    full: [{ title: doc.pages[1]!.title, why: ['pointer tracking'] }],
  })
  assert.ok(!('swap' in s.manifest))
})

test('a sticky header sets scroll-padding-top', () => {
  const css = (doc: SiteDocument) =>
    page(doc).html.match(/<style[^>]*>([\s\S]*?)<\/style>/)![1]!
  const headed = siteWith([text('t', 'x')], {
    header: node('hd', 'row', [text('hx', 'Nav')]),
  })
  // a focused field or an anchor scrolls into view below the header (6em covers the 57-84 px headers of the examples)
  assert.ok(css(headed).includes('html{scroll-padding-top:6em}'))
  assert.ok(!css(siteWith([text('t', 'x')])).includes('scroll-padding'))
  // a side header is a column from 901 px up, not a bar over the page, so it takes the allowance back there
  const sided = css(
    siteWith([text('t', 'x')], {
      header: {
        ...node('hd', 'column', [text('hx', 'Nav')]),
        style: { base: { side: 240 } },
      },
    }),
  )
  assert.match(
    sided,
    /@media \(min-width:901px\)\{[^@]*html:has\(\.[\w-]+\)\{scroll-padding-top:0\}/,
  )
  assert.ok(!css(headed).includes('scroll-padding-top:0'))
})

test('prefetch marks the links to the other pages of the site and writes one rule text, which the policy lists by hash', () => {
  const to = (id: string, link: object): Node => ({
    ...node(id, 'button'),
    props: { label: id, link },
  })
  const doc = twoPages(
    [
      to('page', { page: '/about' }),
      to('typed', { url: '/about?a=1#part' }),
      to('self', { page: '/' }),
      to('part', { url: '#part' }),
      to('host', { url: '/sign-out' }),
      to('away', { url: 'https://example.com/about' }),
    ],
    [text('a', 'No link here')],
    { navigation: 'prefetch' },
  )
  const links = { page: (s: string) => (s === '/' ? s : `${s}/`) }
  const made = (d: SiteDocument) => {
    const s = compileSite(d, { registry, links: { ...links, file: () => '' } })
    assert.deepEqual(s.problems, [])
    return s
  }
  const s = made(doc)
  const home = file(s, 'index.html')
  const marked = [...home.matchAll(/<a [^>]*data-own[^>]*>/g)].map(
    m => /href="([^"]*)"/.exec(m[0])![1],
  )
  assert.deepEqual(marked, ['/about/', '/about?a=1#part'])
  const rules = (html: string) =>
    /<script type="speculationrules">([^<]*)<\/script>/.exec(html)?.[1]
  const text1 = rules(home)!
  assert.deepEqual(JSON.parse(text1), {
    prefetch: [
      { where: { selector_matches: 'a[data-own]' }, eagerness: 'conservative' },
    ],
  })
  assert.ok(
    file(s, '_headers').includes(
      `'sha256-${createHash('sha256').update(text1).digest('base64')}'`,
    ),
  )
  // a page with no link to another page has no rules, and no other value writes any
  assert.equal(rules(file(s, 'about/index.html')), undefined)
  for (const navigation of [undefined, 'swap'] as const)
    for (const f of made({ ...doc, navigation }).files)
      assert.doesNotMatch(f.content, /speculationrules|data-own/, f.path)
  // the editor and a measured page fetch nothing early
  for (const mode of ['edit', 'measure'] as const) {
    const r = compilePage(doc, 'home', { registry, mode })
    assert.ok(r.ok)
    assert.doesNotMatch(r.html, /speculationrules|data-own/, mode)
  }
})

test('prefetch takes a page for its query where the host tells pages apart by it, and leaves out a link a live row fills in', () => {
  const marked = (html: string) =>
    [...html.matchAll(/<a [^>]*data-own[^>]*>/g)].map(
      m => /href="([^"]*)"/.exec(m[0])![1],
    )
  const to = (id: string, link: object, more: object = {}): Node => ({
    ...node(id, 'button'),
    props: { label: id, link },
    ...more,
  })
  const home = (nodes: Node[], page: (slug: string) => string, more = {}) => {
    const r = compilePage(
      twoPages(nodes, [], { navigation: 'prefetch', ...more }),
      'home',
      { registry, links: { page, file: () => undefined } },
    )
    assert.ok(r.ok, JSON.stringify(r.problems))
    return r.html
  }
  assert.deepEqual(
    marked(
      home(
        [
          to('about', { page: '/about' }),
          to('self', { page: '/' }),
          to('out', { url: '/view?signout=1' }),
        ],
        slug => `/view?page=${slug === '/' ? 'home' : 'about'}`,
      ),
    ),
    ['/view?page=about'],
  )
  const live = home(
    [
      {
        ...node('l', 'list', [
          node('row', 'column', [
            to(
              'b',
              { page: '/about' },
              { bind: { link: { from: 'item', field: 'title' } } },
            ),
          ]),
        ]),
        live: { source: 'items', load: 'view', rows: 'rows' },
        repeat: { source: 'items' },
      } as Node,
    ],
    slug => slug,
    {
      backends: [{ name: 'api', url: 'https://api.example.com' }],
      liveSources: [{ name: 'items', backend: 'api', path: '/items' }],
    },
  )
  assert.match(live, /data-l-href="/)
  assert.doesNotMatch(live, /data-own|speculationrules/)
})
