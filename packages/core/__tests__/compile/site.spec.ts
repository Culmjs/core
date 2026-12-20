import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compilePage, compileSite } from '../../src/compile/index.ts'
import { byteLength } from '../../src/compile/budgets.ts'
import type { KindSpec } from '../../src/document/index.ts'
import { validateSite } from '../../src/validate/index.ts'
import { createRegistry } from '../../src/registry/index.ts'
import { BASE_SCRIPT, STATES_SCRIPT } from '../../src/scripts/index.ts'
import { SCHEME_SCRIPT } from '../../src/scripts/scriptsMin.ts'
import {
  agentRegistry,
  DEMO_PLUGIN,
  itemsRegistry,
  node,
  pressTool,
  projectsList,
  sampleRegistry,
  siteWith,
  stateful,
  text,
  twoPages,
} from '../kit.ts'

const registry = sampleRegistry()

test('the manifest charges just the page that delivers the universal timeline', () => {
  const doc = twoPages(
    [text('plain', 'Plain')],
    [text('css', 'CSS', { motion: { trigger: 'load', effect: 'rise' } })],
  )
  doc.pages.push({
    ...doc.pages[1],
    id: 'scene',
    slug: '/scene',
    root: node('sceneroot', 'column', [
      text('intro', 'Scene', {
        motion: {
          trigger: 'scroll',
          scrollFallback: 'timeline',
          effect: 'rise',
        },
      }),
    ]),
  })
  const out = compileSite(doc, { registry })
  assert.deepEqual(out.problems, [])
  const p = compilePage(doc, 'scene', { registry })
  assert.ok(p.ok)
  assert.equal(
    byteLength(p.html.match(/<script>([\s\S]*?)<\/script>/)![1]),
    p.stats.scriptBytes.base + out.manifest.scripts[1].bytes,
  )
  assert.deepEqual(
    out.manifest.scripts.map(s => [s.name, s.pages]),
    [
      ['base', ['home', 'about', 'scene']],
      ['timeline', ['scene']],
    ],
  )
  assert.equal(
    out.manifest.scripts[1].bytes,
    Buffer.byteLength(p.scripts[1].code!),
  )
})

test('a problem at a node of the header or footer is said once, not once for every page that draws it', () => {
  const pic = (id: string) => ({
    ...node(id, 'image'),
    props: { assetId: 'Hero.svg', alt: 'A' },
  })
  const doc = twoPages([pic('one')], [pic('two')])
  doc.footer = { ...doc.footer, children: [pic('foot')] }
  const out = compileSite(doc, {
    registry,
    links: { page: s => s, file: id => `/assets/${id}` },
    availableMedia: new Set(['/assets/hero.svg']),
  })
  assert.deepEqual(
    out.problems.map(p => [p.nodeId, p.path]),
    [
      ['one', 'pages.home.props.assetId'],
      ['foot', 'pages.home.props.assetId'],
      ['two', 'pages.about.props.assetId'],
    ],
  )
})

test('compileSite writes one file per page that is on, and a manifest of scripts by page', () => {
  const out = compileSite(twoPages([text('t', 'Home')], [stateful()]), {
    registry,
  })
  assert.deepEqual(out.problems, [])
  assert.deepEqual(
    out.files.map(f => f.path),
    ['index.html', 'about/index.html', '_headers'],
  )
  assert.ok(out.files[0].content.startsWith('<!doctype html>'))
  assert.ok(out.files[0].content.includes('Home'))
  assert.deepEqual(
    out.manifest.scripts.map(s => [s.name, s.pages]),
    [
      ['base', ['home', 'about']],
      ['states', ['about']],
    ],
  )
  assert.equal(out.manifest.scripts[0].bytes, byteLength(BASE_SCRIPT))
  assert.equal(out.manifest.scripts[1].bytes, byteLength(STATES_SCRIPT))
})

test('the manifest names the schema version, each page with its file, and each page style with its size', () => {
  const out = compileSite(twoPages([text('t', 'Home')], [text('u', 'About')]), {
    registry,
  })
  assert.equal(out.manifest.schemaVersion, 1)
  assert.deepEqual(out.manifest.pages, [
    { id: 'home', path: 'index.html' },
    { id: 'about', path: 'about/index.html' },
  ])
  assert.deepEqual(
    out.manifest.styles.map(s => [s.name, s.pages]),
    [
      ['home', ['home']],
      ['about', ['about']],
    ],
  )
  for (const s of out.manifest.styles) assert.ok(s.bytes > 0)
})

test('files lie at the slug: / is index.html, /a/b is a/b/index.html', () => {
  const doc = twoPages([text('t', 'Home')], [text('u', 'Deep')])
  doc.pages[1].slug = '/a/b'
  const out = compileSite(doc, { registry })
  assert.deepEqual(
    out.files.map(f => f.path),
    ['index.html', 'a/b/index.html', '_headers'],
  )
})

test('no file path can climb out of the output: valid slugs give clean paths, a traversal slug gives no file', () => {
  const doc = twoPages([text('t', 'Home')], [text('u', 'Deep')])
  doc.pages[1].slug = '/a-b/c1'
  const ok = compileSite(doc, { registry })
  assert.equal(ok.files.length, 3)
  for (const { path } of ok.files) {
    assert.ok(!path.includes('..') && !path.includes('\\'), path)
    assert.ok(!path.startsWith('/') && !path.includes('//'), path)
  }
  for (const slug of ['/../x', '/a/../b', '/./x']) {
    doc.pages[1].slug = slug
    const out = compileSite(doc, { registry })
    assert.deepEqual(out.files, [], slug)
    assert.equal(out.problems[0]?.code, 'INVALID_DOCUMENT', slug)
  }
})

test('two slugs that would have shared a file are refused before any file is written', () => {
  for (const slug of ['', 'about', '/about/', '//', 'about/']) {
    const doc = twoPages([text('t', 'Home')], [text('u', 'About')])
    doc.pages[1].slug = slug
    const out = compileSite(doc, { registry })
    assert.deepEqual(out.files, [], slug)
    assert.equal(out.problems[0]?.path, 'pages.1.slug', slug)
  }
})

test('the pages link to each other as the files lie: the home page at /, the others under their slug', () => {
  const link = node('lk', 'button')
  link.props = { label: 'About', link: { page: '/about' } }
  const back = node('bk', 'button')
  back.props = { label: 'Home', link: { page: '/' } }
  const out = compileSite(twoPages([link], [back]), { registry })
  assert.deepEqual(out.problems, [])
  assert.ok(out.files[1].content.includes('href="/"'))
  assert.ok(out.files[0].content.includes('href="/about"'))
})

test('a page that is off is not written', () => {
  const doc = twoPages([text('t', 'Home')], [text('u', 'About')])
  doc.pages[1].on = false
  const out = compileSite(doc, { registry })
  assert.deepEqual(
    out.files.map(f => f.path),
    ['index.html', '_headers'],
  )
  assert.deepEqual(
    out.manifest.pages.map(p => p.id),
    ['home'],
  )
})

test('a page that fails is left out and its problems come back under its path', () => {
  const boom: KindSpec = {
    role: 'container',
    parents: 'any',
    tag: () => {
      throw new Error('outside code failed')
    },
    display: () => 'block',
    props: {},
    styles: [],
    states: [],
    bindable: [],
    repeatable: true,
    label: 'Boom',
    icon: 'x',
  }
  const reg = createRegistry()
  reg.use({ ...DEMO_PLUGIN, kinds: { boom } })
  const out = compileSite(twoPages([text('t', 'Home')], [node('b', 'boom')]), {
    registry: reg,
  })
  assert.deepEqual(
    out.files.map(f => f.path),
    ['index.html', '_headers'],
  )
  assert.deepEqual(
    out.manifest.pages.map(p => p.id),
    ['home'],
  )
  assert.equal(out.problems.length, 1)
  assert.equal(out.problems[0].code, 'INVALID_DOCUMENT')
  assert.equal(out.problems[0].path, 'pages.about')
})

test('the problems of a page that compiled are returned too, under its path', () => {
  const many = Array.from({ length: 900 }, (_, i) => ({
    ...node(`n${i}`, 'column'),
    style: { base: { width: { n: i + 1, unit: 'px' as const } } },
  }))
  const out = compileSite(twoPages([text('t', 'Home')], many), { registry })
  assert.equal(out.files.length, 3)
  assert.deepEqual(
    out.problems.map(p => [p.code, p.path]),
    [['RESOURCE_LIMIT_EXCEEDED', 'pages.about.css']],
  )
})

test('an invalid document compiles no file and returns its problems', () => {
  const out = compileSite(siteWith([node('x', 'frame')]), { registry })
  assert.deepEqual(out.files, [])
  assert.deepEqual(out.manifest.pages, [])
  assert.ok(out.problems.length > 0)
  assert.doesNotThrow(() => compileSite(null as never, { registry }))
})

test('rows that break a source schema are reported once, under their own path', () => {
  const doc = twoPages([projectsList()], [projectsList('other')])
  const out = compileSite(doc, {
    registry,
    data: { rows: { projects: [{ title: 3 } as never] } },
  })
  assert.deepEqual(out.files, [])
  assert.equal(out.problems.length, 1)
  assert.ok(out.problems[0].path?.startsWith('projects.0'))
})

test('missing options return a problem and do not throw', () => {
  for (const o of [undefined, null, {}, { registry: null }])
    assert.doesNotThrow(() => {
      const out = compileSite(siteWith([text('t', 'x')]), o as never)
      assert.deepEqual(out.files, [])
      assert.ok(out.problems.length > 0)
    })
})

test('a font address that could bend the font rules is refused once for the site', () => {
  const doc = twoPages([text('t', 'x')], [text('u', 'y')])
  const out = compileSite(doc, { registry, fontBase: '/_fonts);x{}' })
  assert.deepEqual(out.files, [])
  assert.deepEqual(
    out.problems.map(p => p.path),
    ['fontBase'],
  )
})

test('compileSite compiles for the live site whatever the options say about the editor', () => {
  const out = compileSite(siteWith([text('t', 'x')]), {
    registry,
    mode: 'edit',
  })
  assert.ok(out.files[0].content.includes('<script>'))
  assert.ok(!out.files[0].content.includes('data-id='))
})

test('a site with no page at "/" is reported and still compiled', () => {
  const doc = twoPages([text('t', 'Home')], [text('a', 'About')])
  doc.pages[0].slug = '/home'
  const out = compileSite(doc, { registry })
  const p = out.problems.filter(x => x.path === 'pages')
  assert.deepEqual(p, [
    {
      code: 'INVALID_DOCUMENT',
      path: 'pages',
      message: 'No page that is on has the slug "/".',
    },
  ])
  assert.ok(out.files.length > 0)
  assert.equal(out.manifest.pages.length, 2)
  assert.equal(out.manifest.build, undefined)
})

test('a page at "/" that is off counts as none', () => {
  const doc = twoPages([text('t', 'Home')], [text('a', 'About')])
  doc.pages[0].on = false
  const out = compileSite(doc, { registry })
  assert.equal(out.problems.filter(x => x.path === 'pages').length, 1)
  assert.deepEqual(
    out.files.map(f => f.path),
    ['about/index.html', '_headers'],
  )
})

test('compilePage and validateSite do not report it', () => {
  const doc = twoPages([text('t', 'Home')], [text('a', 'About')])
  doc.pages[0].slug = '/home'
  assert.deepEqual(compilePage(doc, 'about', { registry }).problems, [])
  assert.deepEqual(validateSite(doc, registry), [])
})

test('the tool script is one manifest row with the pages that carry it; the pages with a table are returned, not written', () => {
  const registry = agentRegistry('void 0')
  const doc = twoPages([pressTool('go')], [text('t', 'Hi')], {
    agents: { tools: true },
  })
  const s = compileSite(doc, {
    registry,
    links: { page: p => p, file: f => f },
  })
  assert.deepEqual(s.problems, [])
  assert.deepEqual(
    s.manifest.scripts.filter(x => x.name === 'tool'),
    [{ name: 'tool', bytes: 6, pages: ['home'] }],
  )
  assert.equal(s.toolPages.length, 1)
  assert.equal(s.toolPages[0]!.id, 'home')
  assert.ok(s.toolPages[0]!.tableBytes > 0)
  assert.ok(!('toolPages' in s.manifest))
  assert.ok(!JSON.stringify(s.manifest).includes('tableBytes'))
  // a site that is refused carries an empty list too
  const bad = compileSite({ ...doc, pages: [] }, { registry })
  assert.ok(bad.problems.length)
  assert.deepEqual(bad.toolPages, [])
})

test('the manifest counts the inline scheme script, on the page that has one', () => {
  const doc = twoPages(
    [
      {
        ...node('sw', 'button'),
        props: { label: 'Theme' },
        on: [{ on: 'click', do: { scheme: 'toggle' } }],
      },
    ],
    [text('plain', 'Plain')],
  )
  const out = compileSite(doc, { registry: itemsRegistry() })
  assert.deepEqual(out.problems, [])
  const scheme = out.manifest.scripts.filter(s => s.name === 'scheme')
  assert.deepEqual(
    scheme.map(s => [s.bytes, s.pages]),
    [[byteLength(SCHEME_SCRIPT), [doc.pages[0].id]]],
  )
})

const headersOf = (doc: Parameters<typeof compileSite>[0]) =>
  compileSite(doc, { registry }).files.find(f => f.path === '_headers')!.content

test('cache writes one _headers rule for each page at the address it is served at, after the policy rule, and nothing when unset', () => {
  const doc = twoPages([text('a', 'A')], [text('b', 'B')])
  const policy = headersOf(doc)
  assert.match(policy, /^\/\*\n {2}Content-Security-Policy: [^\n]+\n$/)
  for (const [cache, value] of [
    [false, 'no-store'],
    [true, 'public, max-age=0, must-revalidate'],
    [600, 'public, max-age=600'],
  ] as const) {
    assert.equal(
      headersOf({ ...doc, cache }),
      `${policy}/\n  Cache-Control: ${value}\n/about/\n  Cache-Control: ${value}\n`,
    )
    const one = structuredClone(doc)
    one.pages[1]!.cache = cache
    assert.equal(
      headersOf(one),
      `${policy}/about/\n  Cache-Control: ${value}\n`,
    )
  }
})

test('a page cache wins over the site cache, false included, and a page that is off has no rule', () => {
  const doc = twoPages([text('a', 'A')], [text('b', 'B')], { cache: 60 })
  doc.pages[1]!.cache = false
  doc.pages[1]!.slug = '/de/a-b/c'
  doc.pages.push({
    ...structuredClone(doc.pages[1]!),
    id: 'off',
    slug: '/off',
    on: false,
    root: node('offroot', 'column', []),
  })
  const rules = headersOf(doc).split('\n').slice(2).join('\n')
  assert.equal(
    rules,
    '/\n  Cache-Control: public, max-age=60\n/de/a-b/c/\n  Cache-Control: no-store\n',
  )
})
