import assert from 'node:assert/strict'
import test from 'node:test'
import {
  compileSite,
  type CompileOptions,
  type Page,
  type SiteDocument,
} from '../../src/index.ts'
import { node, sampleRegistry, siteWith, text } from '../kit.ts'

/** An English home and About, and the same two in Persian; every page is in the header menu. */
function site(more: Partial<SiteDocument> = {}): SiteDocument {
  const doc = siteWith([text('t', 'Home')], {
    languages: [
      { code: 'en', name: 'English' },
      {
        code: 'fa',
        name: 'فارسی',
        dir: 'rtl',
        labels: { siteMenu: 'منوی سایت' },
      },
    ],
    ...more,
  })
  const home = doc.pages[0]!
  home.inMenu = true
  const add = (id: string, title: string, slug: string, o: Partial<Page>) =>
    doc.pages.push({
      ...home,
      id,
      title,
      slug,
      root: node(`${id}root`, 'column', [text(`${id}t`, title)]),
      ...o,
    })
  add('about', 'About', '/about', {})
  add('fahome', 'خانه', '/fa', { lang: 'fa', translationOf: 'home' })
  add('faabout', 'درباره', '/fa/about', { lang: 'fa', translationOf: 'about' })
  add('faonly', 'اخبار', '/fa/news', { lang: 'fa' })
  doc.header.children = [
    node('m', 'menu'),
    { ...node('lm', 'menu'), props: { which: 'languages' } },
  ]
  return doc
}
const build = (doc: SiteDocument, more: Partial<CompileOptions> = {}) =>
  compileSite(doc, { registry: sampleRegistry(), ...more })
const page = (doc: SiteDocument, path: string) => {
  const r = build(doc)
  assert.deepEqual(r.problems, [])
  const html = r.files.find(f => f.path === path)!.content
  const header = html.slice(html.indexOf('<header'), html.indexOf('</header>'))
  return { html, header, open: /<html[^>]*>/.exec(html)![0] }
}
const alternates = (html: string) =>
  [
    ...html.matchAll(/<link rel="alternate" hreflang="(\w+)" href="([^"]*)">/g),
  ].map(m => [m[1], m[2]])
const said = (doc: SiteDocument) =>
  build(doc).problems.map(p => `${p.path}: ${p.message}`)

test('the sitemap names a page in each of its languages, as its head does, and is as before without any', () => {
  const map = (doc: SiteDocument) =>
    build(doc).files.find(f => f.path === 'sitemap.xml')!.content
  const url = 'https://a.example'
  const both =
    '<xhtml:link rel="alternate" hreflang="en" href="https://a.example/about"/>' +
    '<xhtml:link rel="alternate" hreflang="fa" href="https://a.example/fa/about"/>'
  const said = map(site({ url }))
  assert.match(
    said,
    /<urlset [^>]*xmlns:xhtml="http:\/\/www\.w3\.org\/1999\/xhtml">/,
  )
  assert.ok(said.includes(`<url><loc>${url}/about</loc>${both}</url>`), said)
  assert.ok(said.includes(`<url><loc>${url}/fa/about</loc>${both}</url>`))
  // in one language only
  assert.ok(said.includes(`<url><loc>${url}/fa/news</loc></url>`))
  const one = site({ url })
  for (const p of one.pages) delete p.translationOf
  assert.doesNotMatch(map(one), /xhtml/)
})

test('a page is written in its own language, direction and labels', () => {
  const fa = page(site(), 'fa/index.html')
  assert.match(fa.open, /lang="fa" dir="rtl"/)
  assert.match(fa.header, /aria-label="منوی سایت"/)
  const en = page(site(), 'index.html')
  assert.match(en.open, /lang="en"/)
  assert.doesNotMatch(en.open, /dir=/)
  assert.doesNotMatch(en.header, /منوی سایت/)
})

test('two pages that translate each other name each other, in the head and in the languages menu', () => {
  for (const path of ['about/index.html', 'fa/about/index.html']) {
    const { html, header } = page(site(), path)
    assert.deepEqual(alternates(html), [
      ['en', '/about'],
      ['fa', '/fa/about'],
    ])
    assert.match(header, /<a[^>]*href="\/fa\/about"[^>]*>فارسی<\/a>/)
    assert.match(header, /<a[^>]*href="\/about"[^>]*>English<\/a>/)
  }
  assert.deepEqual(
    alternates(
      page(site({ url: 'https://example.org' }), 'fa/index.html').html,
    ),
    [
      ['en', 'https://example.org/'],
      ['fa', 'https://example.org/fa'],
    ],
  )
  // a page in one language has no other to name
  const only = page(site(), 'fa/news/index.html')
  assert.deepEqual(alternates(only.html), [])
  assert.doesNotMatch(only.header, /English/)
})

test('a menu lists the pages of its own language, and every page when none says one', () => {
  const links = (header: string) =>
    [...header.split('</nav>')[0]!.matchAll(/href="([^"]*)"/g)].map(m => m[1])
  assert.deepEqual(links(page(site(), 'index.html').header), ['/', '/about'])
  assert.deepEqual(links(page(site(), 'fa/index.html').header), [
    '/fa',
    '/fa/about',
    '/fa/news',
  ])
  const plain = site()
  for (const p of plain.pages) {
    delete p.lang
    delete p.translationOf
  }
  assert.equal(links(page(plain, 'index.html').header).length, 5)
})

test('a page that is off is no translation', () => {
  const doc = site()
  doc.pages[3]!.on = false
  assert.deepEqual(alternates(page(doc, 'about/index.html').html), [])
})

test('what the host says of a page’s language wins', () => {
  const r = build(site(), { lang: 'en', alternates: [] })
  assert.deepEqual(r.problems, [])
  const fa = r.files.find(f => f.path === 'fa/index.html')!.content
  assert.match(/<html[^>]*>/.exec(fa)![0], /lang="en"/)
  assert.deepEqual(alternates(fa), [])
})

test('what is wrong with lang and translationOf is said there', () => {
  const wrong = (i: number, o: Partial<Page>, more?: Partial<SiteDocument>) => {
    const doc = site(more)
    Object.assign(doc.pages[i]!, o)
    return said(doc).join('\n')
  }
  assert.match(wrong(2, { lang: 'de' }), /^pages\.2\.lang: .*\(en, fa\)/m)
  assert.match(
    wrong(2, {}, { languages: undefined }),
    /pages\.2\.lang: .*lists none/,
  )
  assert.match(
    wrong(2, { translationOf: 'gone' }),
    /^pages\.2\.translationOf: .*id of another page/m,
  )
  assert.match(
    wrong(2, { translationOf: 'fahome' }),
    /^pages\.2\.translationOf: .*id of another page/m,
  )
  assert.match(
    wrong(4, { translationOf: 'faabout' }),
    /^pages\.4\.translationOf: .*itself a translation.*"about"/m,
  )
  assert.match(
    wrong(4, { translationOf: 'about' }),
    /^pages\.4\.translationOf: .*in this language already/m,
  )
  assert.match(
    wrong(1, { translationOf: 'home' }),
    /^pages\.1\.translationOf: .*in this language already/m,
  )
  assert.match(
    wrong(0, {}, { languages: [{ code: 'en', name: '' }, { code: 'fa' }] }),
    /^languages\.0:/m,
  )
})

test('a text, a run and a button may be in a language of their own', () => {
  const doc = siteWith([
    { ...text('a', 'سلام'), props: { ...text('a', 'سلام').props, lang: 'fa' } },
    {
      ...node('b', 'text'),
      props: {
        runs: [
          { text: 'He said ' },
          { text: 'سلام', lang: 'fa' },
          { text: 'code', lang: 'fa', code: true },
          { text: 'link', lang: 'en-GB', link: { url: 'https://a.example/' } },
        ],
      },
    },
    {
      ...node('c', 'button'),
      props: { label: 'فارسی', lang: 'fa', link: { page: '/' } },
    },
  ])
  const { html } = page(doc, 'index.html')
  assert.match(html, /<p[^>]* lang="fa"[^>]*>سلام<\/p>/)
  assert.match(
    html,
    /He said <span lang="fa">سلام<\/span><code[^>]* lang="fa">code<\/code><a[^>]* lang="en-GB"[^>]*>link<\/a>/,
  )
  assert.match(html, /<a[^>]* lang="fa"[^>]*>فارسی<\/a>/)
  for (const [i, path] of [
    [0, 'props.lang'],
    [1, 'props.runs'],
    [2, 'props.lang'],
  ] as const) {
    const bad = structuredClone(doc)
    const props = bad.pages[0]!.root.children![i]!.props as {
      lang?: string
      runs?: { lang?: string }[]
    }
    if (i === 1) props.runs![1]!.lang = 'x" onload="'
    else props.lang = 'x" onload="'
    const { problems } = build(bad)
    assert.deepEqual(
      problems.map(p => p.path?.split('.').slice(-2).join('.')),
      [path],
      JSON.stringify(problems),
    )
  }
})
