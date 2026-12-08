import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import {
  compilePage,
  compileSite,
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

test('a frame origin goes into frame-src; anything that is not an https origin is refused', () => {
  assert.match(
    metaOf(html({ frameOrigins: ['https://w.example'] })),
    /frame-src https:\/\/w\.example;/,
  )
  for (const o of [
    'http://w.example',
    'https://w.example/path',
    '*',
    'http://localhost:3000',
  ])
    refused({ frameOrigins: [o] }, 'frameOrigins.0')
  refused({ frameOrigins: 'x' as unknown as string[] }, 'frameOrigins')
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
    return r.html
  }).join('\n')
  assert.equal(
    createHash('sha256').update(all).digest('hex'),
    'bfb489a8437168e933cfd1e47f5eaeb68b7e456e01acb5c4d755fe3f5f806a6a',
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

test('host head tags and scripts count toward neither the page elements nor a live list row budget', () => {
  const list: Node = {
    ...projectsList(),
    live: { source: 'items', load: 'view', rows: 'rows' },
  }
  const app = siteWith([list], {
    backends: [{ name: 'api', url: 'https://api.example.com' }],
    liveSources: [{ name: 'items', backend: 'api', path: '/items' }],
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
  })
  assert.ok(max(bare.html))
  assert.equal(max(host.html), max(bare.html))
  assert.equal(host.stats.elements, bare.stats.elements)
})
