import assert from 'node:assert/strict'
import test from 'node:test'
import {
  compilePage,
  compileSite,
  type CompileOptions,
  type Page,
  type SiteDocument,
} from '../../src/index.ts'
import { silentLosses } from '../../src/measure/index.ts'
import { node, sampleRegistry, siteWith, text } from '../kit.ts'

const URL = 'https://example.org'
/** A home page and an About page, which holds `about`. */
function site(
  about: Partial<Page> = {},
  more: Partial<SiteDocument> = {},
): SiteDocument {
  const doc = siteWith([text('t', 'Home')], more)
  doc.pages.push({
    ...doc.pages[0]!,
    id: 'about',
    title: 'About us',
    slug: '/about',
    root: node('aroot', 'column', [text('a', 'About')]),
    ...about,
  })
  return doc
}
const build = (doc: SiteDocument, more: Partial<CompileOptions> = {}) =>
  compileSite(doc, { registry: sampleRegistry(), ...more })
const file = (
  doc: SiteDocument,
  path: string,
  more?: Partial<CompileOptions>,
) => {
  const r = build(doc, more)
  assert.deepEqual(r.problems, [])
  return r.files.find(f => f.path === path)?.content
}
const head = (html: string) => html.slice(0, html.indexOf('<style'))
const media = {
  links: { page: (s: string) => s, file: (id: string) => `/assets/${id}` },
  availableMedia: new Set(['/assets/share.png']),
}
const said = (doc: SiteDocument) =>
  build(doc).problems.map(p => `${p.path}: ${p.message}`)

test('a page says what it is: description, address, share card and structured data', () => {
  const doc = site(
    {
      description: 'Who "we" are',
      image: 'share.png',
      jsonLd: { '@type': 'Organization', name: '</script><b>' },
    },
    { url: URL },
  )
  const html = head(file(doc, 'about/index.html', media)!)
  for (const tag of [
    '<meta name="description" content="Who &quot;we&quot; are">',
    '<link rel="canonical" href="https://example.org/about">',
    '<meta property="og:title" content="About us">',
    '<meta property="og:url" content="https://example.org/about">',
    '<meta name="twitter:card" content="summary_large_image">',
  ])
    assert.ok(html.includes(tag), `${tag}\n${html}`)
  assert.match(
    html,
    /<meta property="og:image" content="https:\/\/example\.org\/[^"]*share\.png">/,
  )
  // the words of the data cannot end its script
  assert.equal(html.split('</script>').length, 2)
  const data = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(
    html,
  )!
  assert.deepEqual(JSON.parse(data[1]!), doc.pages[1]!.jsonLd)
  // the other page has its address, and nothing of this one
  const home = head(file(doc, 'index.html', media)!)
  assert.ok(home.includes('<link rel="canonical" href="https://example.org/">'))
  assert.ok(!home.includes('description') && !home.includes('ld+json'))
})

test('a site that sets none of it is written as before', () => {
  const r = build(site())
  assert.ok(!r.files.some(f => f.path === 'sitemap.xml'))
  for (const f of r.files.filter(f => f.path.endsWith('.html')))
    assert.doesNotMatch(head(f.content), /og:|canonical|twitter:|description/)
})

test('a tag the host writes is the host’s alone', () => {
  const html = head(
    file(site({ description: 'Ours' }, { url: URL }), 'about/index.html', {
      head: [
        { tag: 'meta', attrs: { name: 'description', content: 'Theirs' } },
        {
          tag: 'link',
          attrs: { rel: 'canonical', href: 'https://a.example/' },
        },
      ],
    })!,
  )
  assert.equal(html.split('name="description"').length, 2)
  assert.ok(html.includes('Theirs'))
  assert.equal(html.split('rel="canonical"').length, 2)
  assert.ok(html.includes('og:description'))
})

test('titleOnly leaves the name of the site out of the browser title', () => {
  const title = (about: Partial<Page>) =>
    /<title>(.*?)<\/title>/.exec(file(site(about), 'about/index.html')!)![1]
  assert.match(title({})!, /^About us · ./)
  assert.equal(title({ titleOnly: true }), 'About us')
})

test('sitemap.xml lists the pages that are on, but not the not-found page', () => {
  const doc = site({}, { url: URL })
  const page = doc.pages[1]!
  doc.pages.push(
    {
      ...page,
      id: 'off',
      slug: '/off',
      on: false,
      root: node('oroot', 'column'),
    },
    {
      ...page,
      id: 'lost',
      slug: '/lost',
      notFound: true,
      root: node('lroot', 'column', [text('l', 'Lost')]),
    },
  )
  assert.deepEqual(
    [...file(doc, 'sitemap.xml')!.matchAll(/<loc>(.*?)<\/loc>/g)].map(
      m => m[1],
    ),
    ['https://example.org/', 'https://example.org/about'],
  )
  const lost = file(doc, '404.html')!
  assert.match(head(lost), /<meta name="robots" content="noindex">/)
  assert.doesNotMatch(head(lost), /canonical|og:/)
  assert.equal(file(doc, 'lost/index.html'), undefined)
})

test('with llms on, each page names its Markdown twin, and llms.txt and llms-full.txt hold what the pages say of themselves', () => {
  const doc = (url?: string) => {
    const d = site({ description: 'Who we are' }, url ? { url } : {})
    d.pages[0]!.description = 'Bread, *daily*'
    d.pages.push({
      ...d.pages[1]!,
      id: 'lost',
      slug: '/lost',
      notFound: true,
      root: node('lroot', 'column', [text('l', 'Lost')]),
    })
    return d
  }
  const twins = (html: string) =>
    [
      ...html.matchAll(
        /<link rel="alternate" type="text\/markdown" href="([^"]*)">/g,
      ),
    ].map(m => m[1])
  for (const [url, at] of [
    [undefined, '/'],
    [URL, `${URL}/`],
  ] as const) {
    const on = compileSite(
      doc(url),
      { registry: sampleRegistry() },
      { llms: true },
    )
    assert.deepEqual(on.problems, [])
    const get = (path: string) => on.files.find(f => f.path === path)!.content
    assert.deepEqual(twins(get('index.html')), [`${at}index.html.md`])
    assert.deepEqual(twins(get('about/index.html')), [
      `${at}about/index.html.md`,
    ])
    // it has no twin
    assert.deepEqual(twins(get('404.html')), [])
    const llms = get('llms.txt')
    assert.match(llms, /^# [^\n]*\n\n> Bread, \\\*daily\\\*\n\n## Pages\n/)
    assert.ok(
      llms.includes(`- [About us](${at}about/index.html.md): Who we are\n`),
      llms,
    )
    const full = get('llms-full.txt')
    for (const f of on.files.filter(f => f.path.endsWith('.md')))
      assert.ok(full.includes(`<!-- ${at}${f.path} -->\n\n${f.content}`), full)
    assert.ok(full.indexOf('# Home') < full.indexOf('# About us'))
    assert.ok(!full.includes('Lost'))
    // with it off, a page is what it is without that link
    const off = build(doc(url))
    assert.deepEqual(
      off.files,
      on.files.flatMap(f =>
        /\.md$|^llms/.test(f.path)
          ? []
          : [
              {
                ...f,
                content: f.content.replace(
                  /<link rel="alternate" type="text\/markdown"[^>]*>/,
                  '',
                ),
              },
            ],
      ),
    )
  }
})

test('a twin is named beside the address the host gives its page, and a long llms-full.txt is advised about', () => {
  const doc = site({ description: 'Who' }, { url: URL })
  const at = (page: (slug: string) => string) => {
    const r = compileSite(
      doc,
      { registry: sampleRegistry(), links: { page, file: id => `/f/${id}` } },
      { llms: true },
    )
    assert.deepEqual([...r.problems, ...(r.notices ?? [])], [])
    const get = (path: string) => r.files.find(f => f.path === path)!.content
    const href =
      /<link rel="alternate" type="text\/markdown" href="([^"]*)">/.exec(
        get('about/index.html'),
      )![1]!
    assert.ok(get('llms.txt').includes(`](${href}): Who`), get('llms.txt'))
    assert.ok(get('llms-full.txt').includes(`<!-- ${href} -->`))
    return href
  }
  assert.equal(
    at(s => s),
    `${URL}/about/index.html.md`,
  )
  assert.equal(
    at(s => `/docs${s}`),
    `${URL}/docs/about/index.html.md`,
  )
  assert.equal(
    at(s => `/docs${s}/`),
    `${URL}/docs/about/index.html.md`,
  )
  assert.equal(
    at(s => `/docs${s}/index.html`),
    `${URL}/docs/about/index.html.md`,
  )
  const long = site()
  long.pages[0]!.root.children = Array.from({ length: 210 }, (_, i) =>
    text(`p${i}`, 'word '.repeat(990)),
  )
  const r = compileSite(long, { registry: sampleRegistry() }, { llms: true })
  const n = (r.notices ?? []).filter(n => n.path === 'llms')
  assert.equal(n.length, 1, JSON.stringify(r.problems.slice(0, 2)))
  assert.match(n[0]!.message, /^llms-full\.txt is \d+ bytes, /)
})

test('a page whose address the host does not give, or gives with a query or a part, has no twin link and is built', () => {
  for (const to of [undefined, '/view?p=/about', '/#about'])
    for (const url of [undefined, URL]) {
      const r = compileSite(
        site({}, url ? { url } : {}),
        {
          registry: sampleRegistry(),
          links: {
            page: slug => (slug === '/about' ? to : slug) as string,
            file: id => `/f/${id}`,
          },
        },
        { llms: true },
      )
      assert.deepEqual(r.problems, [])
      const get = (path: string) => r.files.find(f => f.path === path)!.content
      assert.doesNotMatch(get('about/index.html'), /text\/markdown/)
      assert.match(get('index.html'), /text\/markdown/)
      // the lists name the file itself
      assert.match(get('llms.txt'), /\]\(\/about\/index\.html\.md\)/)
      assert.match(get('llms-full.txt'), /<!-- \/about\/index\.html\.md -->/)
    }
})

test('nothing links to the not-found page, and a link to it is reported', () => {
  const doc = site({ notFound: true, inMenu: true })
  doc.pages[0]!.root.children!.push(node('m', 'menu'), {
    ...node('b', 'button'),
    props: { label: 'Lost', link: { page: '/about' } },
  })
  const html = file(doc, 'index.html')!
  assert.doesNotMatch(html, /href="\/about"/)
  assert.match(
    silentLosses(doc)
      .map(p => `${p.nodeId} ${p.message}`)
      .join('\n'),
    /^b .*\/about/m,
  )
  delete doc.pages[1]!.notFound
  assert.equal(file(doc, 'index.html')!.split('href="/about"').length, 3)
})

test('a share picture that is not there fails the build, and one with no full address is reported', () => {
  const doc = site({ image: 'gone.png' })
  const r = build(doc, media)
  assert.deepEqual(
    r.problems.map(p => p.path),
    ['pages.about.image'],
  )
  assert.match(r.problems[0]!.message, /"gone\.png" is not among/)
  assert.deepEqual(
    silentLosses(doc).map(p => p.path),
    ['pages.about.image'],
  )
  assert.deepEqual(silentLosses({ ...doc, url: URL }), [])
  const far = site({ image: 'https://cdn.example/x.png' })
  assert.deepEqual(silentLosses(far), [])
  assert.ok(
    head(file(far, 'about/index.html')!).includes(
      'content="https://cdn.example/x.png"',
    ),
  )
})

test('what is wrong with each key is said at that key', () => {
  for (const url of [
    'http://example.org',
    `${URL}/`,
    `${URL}/a`,
    'example.org',
    '',
    'https://a@b.c',
  ])
    assert.match(said(site({}, { url })).join(), /^url: url must be/, url)
  for (const [bad, message] of [
    [{ description: ' ' }, /^pages\.1\.description:/],
    [{ description: 'x'.repeat(301) }, /^pages\.1\.description:/],
    [{ image: 'http://a.example/x.png' }, /^pages\.1\.image:/],
    [{ image: 'javascript:alert(1)' }, /^pages\.1\.image:/],
    [{ image: '//a.example/x.png' }, /^pages\.1\.image:/],
    [{ jsonLd: [] }, /^pages\.1\.jsonLd:/],
    [{ jsonLd: 'x' }, /^pages\.1\.jsonLd:/],
    [{ jsonLd: { a: 'x'.repeat(20001) } }, /^pages\.1\.jsonLd:/],
    [{ titleOnly: false }, /^pages\.1\.titleOnly:/],
    [{ notFound: false }, /^pages\.1\.notFound:/],
    [{ slug: '/', notFound: true }, /home page cannot be/],
  ] as const)
    assert.match(
      said(site(bad as never)).join('\n'),
      message,
      JSON.stringify(bad).slice(0, 60),
    )
  const two = site({ notFound: true })
  two.pages.push({
    ...two.pages[1]!,
    id: 'more',
    slug: '/more',
    root: node('mroot', 'column'),
  })
  assert.match(said(two).join(), /^pages\.2\.notFound: A site has one/)
})

test('compilePage writes the same head as the site build', () => {
  const doc = site({ description: 'Ours' }, { url: URL })
  const r = compilePage(doc, 'about', { registry: sampleRegistry() })
  assert.ok(r.ok)
  assert.equal(
    head(r.html).split('<title>')[1],
    head(file(doc, 'about/index.html')!).split('<title>')[1],
  )
})

test('a share picture may be written by its address, as an image takes it', () => {
  const doc = site({ image: '/assets/share.png' }, { url: URL })
  assert.ok(
    head(file(doc, 'about/index.html', media)!).includes(
      `content="${URL}/assets/share.png"`,
    ),
  )
  assert.deepEqual(
    build(site({ image: '/assets/gone.png' }), media).problems.map(p => p.path),
    ['pages.about.image'],
  )
})
