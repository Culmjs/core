import assert from 'node:assert/strict'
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
// beta.11 R3-3: nav.js keeps the history entry's state (2,489 to 2,505 bytes), so its integrity changed, in the policy and on the script tag, and nothing else; was 1f30c493ca212ae78ecd17b9b0016252ebdbf38476888748790a71b3ff8d86d2
const PLAIN_SWAP_SHA =
  '9594640378de8ba0a0f5da0496c6852add14fcdf7eba2d80febed37973b2efd1'

test('a page that loads in full (a scheme button) loads no nav.js', () => {
  const r = page(swap([btn('b', { scheme: 'toggle' })]))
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
  assert.equal(r.stats.scriptBytes.nav, 2505)
  assert.equal(sha(r.html), PLAIN_SWAP_SHA)
})

test('one page can swap: nav.js, its hash and connect-src stay, on that page only', () => {
  const doc = twoPages([text('a', 'Hello')], [btn('c', { copy: 'address' })], {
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
    [btn('b', { scheme: 'toggle' })],
    [btn('c', { copy: 'address' })],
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
    twoPages([text('a', 'Hi')], [btn('c', { copy: 'address' })], {
      navigation: 'swap',
    }),
    { registry },
  )
  const hashes = (s: CompiledSite) =>
    new Set(file(s, '_headers').match(/'sha256-[^']+'/g))
  // the scheme page's restore script adds its own hash where the swap site adds nav's, so the two sets are as large
  assert.ok(hashes(swapping).has(`'${NAV_INTEGRITY}'`))
  assert.ok(!hashes(s).has(`'${NAV_INTEGRITY}'`))
  assert.ok(hashes(s).has(`'${SCHEME_INTEGRITY}'`))
  assert.equal(hashes(swapping).size, hashes(s).size)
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
