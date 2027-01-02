// `each` on a page: one template and one row for each article, and the build writes a page for every row.
import { madeFromRow } from '../../src/document/each.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  compilePage,
  compileSite,
  compileSubtree,
} from '../../src/compile/index.ts'
import { createRegistry, validateSite } from '../../src/index.ts'
import type { Node, SiteDocument } from '../../src/index.ts'
import { silentLosses } from '../../src/measure/silent.ts'
import { API_VERSION } from '../../src/registry/index.ts'
import { siteWith } from '../kit.ts'

const reg = createRegistry()
reg.use({
  name: 'articles',
  version: 1,
  api: [API_VERSION],
  runs: ['build'],
  trust: 'declarative',
  sources: [
    {
      name: 'articles',
      fields: {
        slug: 'text',
        title: 'text',
        dek: 'text',
        photo: 'text',
        tags: { rows: { value: 'text' } },
        words: 'list',
        page: 'text',
      },
      sample: [],
    },
  ],
})
const item = (field: string, outer?: number) => ({
  from: 'item',
  field,
  ...(outer ? { outer } : {}),
})
const text = (id: string, bind: object, level = 'p') => ({
  id,
  kind: 'text',
  name: id,
  slot: {},
  props: { level, runs: [{ text: '', bind }] },
})
const rows = [
  {
    slug: 'oak',
    title: 'Oak & ash',
    dek: 'On oak',
    photo: 'https://x.example/oak.jpg',
    tags: [{ value: 'wood' }, { value: 'tree' }],
    page: '/articles/oak',
  },
  {
    slug: 'elm',
    title: 'Elm',
    dek: '',
    photo: '',
    tags: [],
    page: '/articles/elm',
  },
]
const site = (
  page: object = {},
  more: object = {},
  children?: object[],
): SiteDocument => {
  const doc = siteWith(
    [
      {
        id: 'l',
        kind: 'list',
        name: 'l',
        slot: {},
        repeat: { source: 'articles' },
        children: [
          {
            id: 'li0',
            kind: 'box',
            name: 'li0',
            slot: {},
            children: [text('lt', item('title'))],
          },
        ],
      } as Node,
    ],
    { url: 'https://example.org', ...more },
  )
  doc.pages.push({
    id: 'article',
    title: '{title}',
    slug: '/articles/{slug}',
    each: 'articles',
    description: '{dek}',
    image: '{photo}',
    jsonLd: { '@type': 'Article', headline: '{title}', at: ['{slug}'] },
    icon: '',
    on: true,
    inMenu: true,
    inFooter: true,
    root: {
      id: 'aroot',
      kind: 'column',
      name: 'Article',
      slot: {},
      children: children ?? [
        text('at', item('title'), 'h1'),
        { ...text('ad', item('dek')), showIf: item('dek') },
        {
          id: 'al',
          kind: 'list',
          name: 'al',
          slot: {},
          repeat: { source: item('tags') },
          children: [
            {
              id: 'ai',
              kind: 'box',
              name: 'ai',
              slot: {},
              children: [
                text('ag', item('value')),
                text('ao', item('slug', 1)),
              ],
            },
          ],
        },
      ],
    },
    ...page,
  } as never)
  return doc
}
const build = (doc: SiteDocument, list: unknown[] = rows) =>
  compileSite(
    doc,
    { registry: reg, data: { rows: { articles: list as never } } },
    { llms: true },
  )
const said = (doc: SiteDocument) =>
  validateSite(doc, reg).map(p => [p.path, p.message])

test('a page with each is written once for each row, with the row in its address, head and blocks', () => {
  const doc = site()
  assert.deepEqual(validateSite(doc, reg), [])
  const r = build(doc)
  assert.deepEqual(r.problems, [])
  const file = (path: string) => r.files.find(f => f.path === path)?.content
  const oak = file('articles/oak/index.html')!
  const elm = file('articles/elm/index.html')!
  assert.match(oak, /<title>Oak &amp; ash · /)
  assert.match(oak, /<h1[^>]*>Oak &amp; ash<\/h1>/)
  assert.match(oak, /name="description" content="On oak"/)
  assert.match(
    oak,
    /property="og:image" content="https:\/\/x\.example\/oak\.jpg"/,
  )
  assert.match(
    oak,
    /rel="canonical" href="https:\/\/example\.org\/articles\/oak"/,
  )
  assert.match(oak, /"at":\["oak"\],"headline":"Oak (?:&|\\u0026) ash"/)
  // a list inside the page reads its own row, and the page's one level out
  assert.match(oak, />wood<[\s\S]*>oak<[\s\S]*>tree<[\s\S]*>oak</)
  assert.match(elm, /<h1[^>]*>Elm<\/h1>/)
  assert.doesNotMatch(elm, /name="description"|og:image"|On oak/)
  assert.equal(
    r.files.filter(f => /^articles\/.*\.html$/.test(f.path)).length,
    2,
  )
  assert.match(file('sitemap.xml')!, /articles\/oak[\s\S]*articles\/elm/)
  assert.match(file('llms.txt')!, /Oak/)
  assert.ok(file('articles/oak/index.html.md')?.includes('# Oak'))
  assert.doesNotMatch(JSON.stringify(r.files), /\{(title|slug|dek|photo)\}/)
  assert.deepEqual(
    r.manifest.pages.map(p => p.path),
    ['index.html', 'articles/oak/index.html', 'articles/elm/index.html'],
  )
})

test('a link to the address of a row lands, and no menu lists the pages', () => {
  const doc = site()
  doc.pages[0]!.root.children!.push(
    {
      id: 'go',
      kind: 'button',
      name: 'go',
      slot: {},
      props: { label: 'Go', link: { page: '/articles/oak' } },
    } as Node,
    {
      id: 'no',
      kind: 'button',
      name: 'no',
      slot: {},
      props: { label: 'No', link: { page: '/articles/yew' } },
    } as Node,
    { id: 'm', kind: 'menu', name: 'm', slot: {}, props: {} } as Node,
  )
  const home = build(doc).files.find(f => f.path === 'index.html')!.content
  assert.equal(home.match(/href="\/articles\/oak"/g)?.length, 1)
  assert.doesNotMatch(home, /articles\/yew|articles\/elm/)
  const lost = (data?: object) =>
    silentLosses(doc, data as never)
      .filter(p => p.path === 'props.link')
      .map(p => p.nodeId)
  assert.deepEqual(lost({ rows: { articles: rows } }), ['no'])
  // a write has no rows: an address the page could have is not called missing
  assert.deepEqual(lost(), [])
})

test('a field may hold the whole address, and a card that takes its link from it reaches the page', () => {
  const doc = site({ slug: '{page}' })
  doc.pages[0]!.root.children = [
    {
      id: 'l',
      kind: 'list',
      name: 'l',
      slot: {},
      repeat: { source: 'articles' },
      children: [
        {
          id: 'i',
          kind: 'box',
          name: 'i',
          slot: {},
          children: [
            {
              id: 'c',
              kind: 'column',
              name: 'c',
              slot: {},
              bind: { link: item('page') },
              children: [text('ct', item('title'))],
            },
          ],
        },
      ],
    } as Node,
  ]
  assert.deepEqual(said(doc), [])
  const r = build(doc)
  assert.deepEqual(r.problems, [])
  assert.ok(r.files.some(f => f.path === 'articles/oak/index.html'))
  const home = r.files.find(f => f.path === 'index.html')!.content
  assert.match(home, /<a [^>]*href="\/articles\/oak"/)
  assert.match(home, /<a [^>]*href="\/articles\/elm"/)
})

test('the header and the footer do not read the row, and the page named by its own id is its first', () => {
  const doc = site()
  const one = compilePage(doc, 'article', {
    registry: reg,
    data: { rows: { articles: rows } },
  })
  assert.ok(one.ok && one.html.includes('Oak &amp; ash'))
  const part = compileSubtree(doc, 'article', 'at', {
    registry: reg,
    data: { rows: { articles: rows } },
  })
  assert.ok(part.ok && part.html.includes('Oak &amp; ash'))
  doc.header.children = [text('h', item('title')) as Node]
  assert.deepEqual(
    validateSite(doc, reg).map(p => p.nodeId),
    ['h'],
  )
})

test('a source with no rows builds no page and is told', () => {
  const doc = site()
  const r = build(doc, [])
  assert.deepEqual(r.problems, [])
  assert.equal(r.files.filter(f => /^articles/.test(f.path)).length, 0)
  assert.doesNotMatch(
    r.files.find(f => f.path === 'sitemap.xml')!.content,
    /articles/,
  )
  assert.deepEqual(
    silentLosses(doc, { rows: { articles: [] } }).map(p => p.path),
    ['pages.article.each'],
  )
})

test('an address a row cannot have is refused with the row: a path out of the site, one taken, one used twice', () => {
  const row = (slug: string, title = 'T') => ({ ...rows[0], slug, title })
  const doc = site()
  doc.pages[0]!.slug = '/'
  doc.pages.push({
    ...structuredClone(doc.pages[0]!),
    id: 'about',
    slug: '/articles/about',
    root: { id: 'r3', kind: 'column', name: '', slot: {} } as Node,
  })
  const wrong = build(doc, [
    row('../../etc'),
    row('about'),
    row('a'),
    row('a'),
    row(''),
    row('b', ''),
  ])
  assert.equal(wrong.files.length, 0)
  assert.deepEqual(
    wrong.problems.map(p => [p.path, p.message.slice(0, 75)]),
    [
      [
        'pages.article.slug',
        'Row 1 of "articles" gives the address "/articles/../../etc": an address hol',
      ],
      [
        'pages.article.slug',
        'Row 2 of "articles" gives the address "/articles/about", which the page "ab',
      ],
      [
        'pages.article.slug',
        'Row 4 of "articles" gives the address "/articles/a", which row 3 of "articl',
      ],
      [
        'pages.article.slug',
        'Row 5 of "articles" gives the address "/articles/": an address holds lower-',
      ],
      [
        'pages.article.title',
        'Row 6 of "articles" gives a title that is empty or over 200 characters.',
      ],
    ],
  )
  assert.match(
    build(
      site(),
      Array.from({ length: 1001 }, (_, i) => row(`a${i}`)),
    ).problems[0]!.message,
    /has 1001 rows.*at most 1000/,
  )
})

test('a problem every row shares is told once, at the page', () => {
  const doc = site({}, {}, [
    {
      id: 'pic',
      kind: 'image',
      name: 'pic',
      slot: {},
      props: { assetId: 'none.jpg', alt: '' },
    },
  ])
  const r = build(doc)
  const at = [...r.problems, ...(r.notices ?? [])].filter(
    p => p.nodeId === 'pic',
  )
  assert.ok(at.length <= 1, JSON.stringify(at))
})

test('what a page made from each row cannot be is refused at its own key', () => {
  const only = (page: object) => said(site(page)).map(([path]) => path)
  assert.deepEqual(only({ each: 'nothing' })[0], 'pages.1.each')
  assert.deepEqual(only({ slug: '/articles' }), ['pages.1.slug'])
  assert.deepEqual(only({ slug: '/articles/{Slug}' }), ['pages.1.slug'])
  assert.deepEqual(only({ slug: '/Articles/{slug}' }), ['pages.1.slug'])
  assert.deepEqual(only({ title: '{words}' }), ['pages.1.title'])
  assert.deepEqual(only({ notFound: true }), ['pages.1.notFound'])
  assert.deepEqual(
    only({ translationOf: 'home' }).includes('pages.1.translationOf'),
    true,
  )
  // braces are only words on a page of its own
  const plain = site({ each: undefined, slug: '/a', title: '{x}' }, {}, [])
  delete plain.pages[1]!.each
  assert.deepEqual(said(plain), [])
})

test('a live list on the page reads the page row through outer, and its own row from the answer', () => {
  const doc = site(
    {},
    {
      backends: [{ name: 'api', url: 'https://api.example.com' }],
      liveSources: [{ name: 'items', backend: 'api', path: '/items' }],
    },
    [
      {
        id: 'live',
        kind: 'list',
        name: 'live',
        slot: {},
        repeat: { source: 'articles' },
        live: { source: 'items', load: 'view', rows: 'rows' },
        children: [
          {
            id: 'li',
            kind: 'box',
            name: 'li',
            slot: {},
            children: [
              text('own', item('title')),
              text('out', item('slug', 1)),
            ],
          },
        ],
      },
    ],
  )
  assert.deepEqual(validateSite(doc, reg), [])
  const r = compilePage(doc, 'article', {
    registry: reg,
    mode: 'live',
    data: { rows: { articles: rows } },
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  const tpl = /<template>(.*?)<\/template>/s.exec(r.html)![1]!
  assert.match(tpl, /data-l-text="title"/)
  assert.doesNotMatch(tpl, /data-l-text="slug"/)
  assert.match(tpl, />oak</)
})

test('an address is matched to a slug with fields in one pass, however many fields it has', () => {
  const may = (made: string, slug: string) =>
    madeFromRow([{ on: true, each: 'a', slug: made }] as never, slug)
  for (const [made, slug, ok] of [
    ['/a/{x}', '/a/b', true],
    ['/a/{x}', '/a/b/c', true],
    ['/a/{x}', '/a/', false],
    ['/a/{x}', '/b/c', false],
    ['{x}', '/a', true],
    ['/{x}-{y}/z', '/a-b-c/z', true],
    ['/{x}-{y}/z', '/a-/z', false],
    ['/{x}{y}', '/a', false],
    ['/{x}{y}', '/ab', true],
    ['/{x}a', '/a', false],
  ] as const)
    assert.equal(may(made, slug), ok, `${made} ${slug}`)
  const began = performance.now()
  assert.equal(may(`/${'{a}'.repeat(60)}/z`, `/${'a'.repeat(190)}`), false)
  assert.ok(performance.now() - began < 200)
})

test('each text a row fills is held to its own rule', () => {
  const paths = (page: object, row: object) =>
    compileSite(site(page), {
      registry: reg,
      data: { rows: { articles: [{ ...rows[0]!, ...row }] } },
    }).problems.map(p => p.path)
  assert.deepEqual(paths({ image: '{photo}' }, {}), [])
  assert.deepEqual(paths({ image: '{photo}' }, { photo: 'javascript:x' }), [
    'pages.article.image',
  ])
  assert.deepEqual(paths({}, { dek: 'a'.repeat(301) }), [
    'pages.article.description',
  ])
  assert.deepEqual(paths({}, { slug: 'a'.repeat(200) }), ['pages.article.slug'])
  assert.deepEqual(
    paths(
      { jsonLd: { '@type': 'Article', name: '{title}', a: '{dek}' } },
      { title: 'T', dek: 'a'.repeat(20_000) },
    ),
    ['pages.article.description', 'pages.article.jsonLd'],
  )
})

test('a description of spaces is left out', () => {
  const r = compileSite(site(), {
    registry: reg,
    data: { rows: { articles: [{ ...rows[0]!, dek: '   ' }] } },
  })
  const html = r.files.find(f => f.path === 'articles/oak/index.html')!.content
  assert.doesNotMatch(html, /name="description"/)
})

test('a page that is off does not read its rows', () => {
  const r = compileSite(site({ on: false }), {
    registry: reg,
    data: { rows: { articles: [{ slug: 'Not An Address' }] } },
  })
  assert.deepEqual(r.problems, [])
})

test('a card from data that links to a part of a page gives that part its id', () => {
  const card = {
    ...text('c', item('title')),
    kind: 'box',
    props: {},
    children: [text('ct', item('title'))],
    bind: { link: item('page') },
  }
  const doc = site()
  const list = doc.pages[0]!.root.children![0]!
  list.children = [{ ...list.children![0]!, children: [card as never] }]
  doc.pages.push({
    ...structuredClone(doc.pages[0]!),
    id: 'guide',
    slug: '/guide',
    title: 'Guide',
    root: {
      id: 'gr',
      kind: 'column',
      name: 'G',
      slot: {},
      children: [text('part', item('title'), 'p')],
    } as never,
  })
  Object.assign(doc.pages.at(-1)!.root.children![0]!.props!, {
    runs: [{ text: 'Part' }],
  })
  const r = compileSite(doc, {
    registry: reg,
    data: { rows: { articles: [{ ...rows[0]!, page: '/guide#part' }] } },
  })
  assert.deepEqual(r.problems, [])
  assert.match(
    r.files.find(f => f.path === 'guide/index.html')!.content,
    /id="w-part"/,
  )
})

test('navigation "prefetch" marks a link to a page made from a row, and not the link of that page to itself', () => {
  const to = (id: string, link: object) => ({
    id,
    kind: 'button',
    name: id,
    slot: {},
    props: { label: id, link },
  })
  const doc = site({}, { navigation: 'prefetch' }, [
    to('oak', { page: '/articles/oak' }),
    to('elm', { page: '/articles/elm' }),
  ])
  doc.pages[0]!.root.children!.push(
    to('first', { page: '/articles/oak' }) as Node,
  )
  const r = compileSite(doc, {
    registry: reg,
    data: { rows: { articles: rows } },
  })
  assert.deepEqual(r.problems, [])
  const marked = (path: string) =>
    [
      ...r.files
        .find(f => f.path === path)!
        .content.matchAll(/<a [^>]*data-own[^>]*>/g),
    ].map(m => /href="([^"]*)"/.exec(m[0])![1])
  assert.deepEqual(
    [marked('index.html'), marked('articles/oak/index.html')].map(l => [
      ...new Set(l),
    ]),
    [['/articles/oak'], ['/articles/elm']],
  )
})
