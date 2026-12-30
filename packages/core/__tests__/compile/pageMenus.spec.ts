import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compilePage, compileSite, validateSite } from '../../src/index.ts'
import type { Node, SiteDocument } from '../../src/document/index.ts'
import { silentLosses } from '../../src/measure/silent.ts'
import { node, sampleRegistry, siteWith } from '../kit.ts'

const registry = sampleRegistry()
const menu = (props: object, id = 'm'): Node => ({
  ...node(id, 'menu'),
  props: props as Node['props'],
})
const heading = (
  id: string,
  level: string,
  words: string,
  more = {},
): Node => ({
  ...node(id, 'text'),
  props: { level, anchor: id, runs: [{ text: words }] },
  ...more,
})
type P = [slug: string, group?: string, more?: object]
/** A site with `menus` in its header, and a page for each entry; the first is the home page. */
function site(pages: P[], menus: Node[], more: Partial<SiteDocument> = {}) {
  const d = siteWith([])
  const home = d.pages[0]!
  d.header = { ...d.header, children: menus }
  d.pages = pages.map(([slug, group, own], i) => ({
    ...home,
    id: `p${i}`,
    title: slug.slice(1) || 'home',
    slug,
    inMenu: false,
    ...(group === undefined ? {} : { group }),
    root: { ...home.root, id: `r${i}`, children: [] },
    ...own,
  }))
  return { ...d, ...more } as SiteDocument
}
const nav = (d: SiteDocument, page: string, lang?: string) => {
  const r = compilePage(d, page, { registry, ...(lang ? { lang } : {}) })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  const m = /<nav[^>]*>.*?<\/nav>/s.exec(r.html)?.[0]
  return {
    html: r.html,
    css: r.css,
    nav: m
      ?.replace(/ (class|data-\w+)="[^"]*"/g, '')
      .replace(/ data-read\b/g, ''),
  }
}
const DOCS: P[] = [
  ['/'],
  ['/docs/a', 'Start'],
  ['/docs/b', 'Guide'],
  ['/docs/c', 'Start', { navLabel: 'See' }],
  ['/docsx', 'Guide'],
  ['/docs/off', 'Guide', { on: false }],
  ['/v1/a', 'Old'],
]
const said = (d: SiteDocument) =>
  validateSite(d, registry).map(p => [p.path, p.message])

test('groups: each group in the order of its first page, its pages in page order, the open page marked', () => {
  const d = site(DOCS, [menu({ which: 'groups', under: '/docs' })])
  assert.deepEqual(said(d), [])
  assert.equal(
    nav(d, 'p3').nav,
    '<nav aria-label="Pages"><div><p>Start</p><ul><li><a href="/docs/a">docs/a</a></li><li><a href="/docs/c" aria-current="page">See</a></li></ul></div>' +
      '<div><p>Guide</p><ul><li><a href="/docs/b">docs/b</a></li></ul></div></nav>',
  )
  // a list of addresses, and every page
  const slugs = (under?: unknown) =>
    [
      ...nav(
        site(DOCS, [menu({ which: 'groups', ...(under ? { under } : {}) })]),
        'p0',
      ).nav!.matchAll(/href="([^"]+)"/g),
    ].map(m => m[1])
  assert.deepEqual(slugs(['/v1', '/docsx']), ['/docsx', '/v1/a'])
  assert.equal(slugs().length, 5)
  assert.equal(slugs('/').length, 5)
})

test('next: the page before and after in the order of the groups, one at an end, none on a page with no group', () => {
  const d = site(DOCS, [menu({ which: 'next', under: '/docs' })])
  const middle = nav(d, 'p3')
  assert.equal(
    middle.nav,
    '<nav aria-label="Previous, Next"><a href="/docs/a" rel="prev"><span>Previous</span> docs/a</a><a href="/docs/b" rel="next"><span>Next</span> docs/b</a></nav>',
  )
  assert.match(
    middle.html,
    /<head>.*<link rel="prev" href="\/docs\/a"><link rel="next" href="\/docs\/b">.*<\/head>/s,
  )
  assert.match(nav(d, 'p1').nav!, /^<nav[^>]*><a href="\/docs\/c" rel="next">/)
  assert.doesNotMatch(nav(d, 'p2').html, /rel="next"/)
  assert.equal(nav(d, 'p0').nav, undefined)
  assert.equal(nav(d, 'p6').nav, undefined)
})

test('each language has its own pages and words, and the arrows turn on a right-to-left page', () => {
  const d = site(
    [
      ['/', 'A'],
      ['/two', 'A'],
      ['/fa', 'ب', { lang: 'fa' }],
      ['/fa/two', 'ب', { lang: 'fa' }],
    ],
    [menu({ which: 'next' })],
    {
      languages: [
        { code: 'en' },
        { code: 'fa', dir: 'rtl', labels: { next: 'بعدی', previous: 'قبلی' } },
      ],
    },
  )
  assert.deepEqual(said(d), [])
  const [en, fa] = [nav(d, 'p0', 'en'), nav(d, 'p2', 'fa')]
  assert.match(en.nav!, /href="\/two" rel="next"><span>Next/)
  assert.doesNotMatch(en.nav!, /fa/)
  assert.match(
    fa.nav!,
    /aria-label="قبلی, بعدی"><a href="\/fa\/two" rel="next"><span>بعدی/,
  )
  assert.ok(en.css.includes('\\a0\\2192') && fa.css.includes('\\a0\\2190'))
})

test('page: the headings with an anchor, nested by level, those of a component among them', () => {
  const d = site(DOCS, [menu({ which: 'page' })], {
    components: [
      {
        id: 'part',
        name: 'Part',
        props: [],
        variants: [],
        root: heading('deep', 'h3', 'Deep'),
      },
    ] as never,
  })
  d.pages[0]!.root.children = [
    heading('top1', 'h1', 'Title'),
    heading('one', 'h2', 'One'),
    { ...node('use', 'instance'), component: 'part' } as Node,
    heading('two', 'h2', 'Two & <b>'),
    heading('four', 'h4', 'Four'),
    heading('gone', 'h2', 'Gone', {
      hide: { desktop: true, tablet: true, phone: true },
    }),
    {
      ...heading('plain', 'h2', 'Plain'),
      props: { level: 'h2', runs: [{ text: 'Plain' }] },
    },
  ]
  assert.deepEqual(said(d), [])
  const { nav: first, html } = nav(d, 'p0')
  assert.equal(
    first,
    '<nav aria-label="On this page"><ul><li><a href="#one">One</a><ul><li><a href="#deep">Deep</a></li></ul></li><li><a href="#two">Two &#38; &#60;b&#62;</a></li></ul></nav>'
      .replaceAll('&#38;', '&amp;')
      .replaceAll('&#60;', '&lt;')
      .replaceAll('&#62;', '&gt;'),
  )
  assert.match(html, /<a href="#one" data-read>/)
  // every link leads to an element
  for (const [, id] of html.matchAll(/href="#([a-z]+)"/g))
    if (id !== 'main') assert.ok(html.includes(` id="${id}"`), id)
  // a page with none has no nav, and a deeper heading before a higher one keeps its place
  assert.equal(nav(d, 'p1').nav, undefined)
  d.header.children = [menu({ which: 'page', levels: [2, 3, 4] })]
  d.pages[1]!.root.children = [
    heading('b1', 'h4', 'B1'),
    heading('b2', 'h2', 'B2'),
    heading('b3', 'h4', 'B3'),
    heading('b4', 'h3', 'B4'),
  ]
  assert.equal(
    nav(d, 'p1').nav!.replace(/ href="[^"]*"/g, ''),
    '<nav aria-label="On this page"><ul><li><a>B1</a></li><li><a>B2</a><ul><li><a>B3</a></li><li><a>B4</a></li></ul></li></ul></nav>',
  )
})

test('page: a heading is named by its own words, and one in a dialog is left out', () => {
  const d = site(DOCS, [menu({ which: 'page' })])
  d.pages[0]!.root.children = [
    heading('one', 'h2', 'Monthly', {
      style: {
        when: [{ state: 'v', is: 'b', props: { runs: [{ text: 'Yearly' }] } }],
      },
    }),
    {
      ...node('dlg', 'box', [heading('two', 'h2', 'In a dialog')]),
      props: { layer: 'dialog' },
    },
  ]
  d.pages[0]!.root.state = [{ name: 'v', values: ['a', 'b'], initial: 'a' }]
  assert.equal(
    nav(d, 'p0').nav,
    '<nav aria-label="On this page"><ul><li><a href="#one">Monthly</a></li></ul></nav>',
  )
})

test('a menu is refused where its settings do not fit it, and where no page has a group', () => {
  const bad = (props: object, pages = DOCS) => said(site(pages, [menu(props)]))
  assert.deepEqual(bad({ which: 'groups', under: '/doc' }), [
    ['props.under', 'No page under "/doc" has a group.'],
  ])
  assert.deepEqual(bad({ which: 'next' }, [['/']]), [
    [
      'props.which',
      'No page has a group: give the pages it is to list a group.',
    ],
  ])
  assert.deepEqual(bad({ which: 'menu', levels: [2] }), [
    [
      'props.levels',
      '"levels" is for a menu of this page: set which to "page".',
    ],
  ])
  assert.deepEqual(bad({ which: 'page', under: '/docs' }), [
    ['props.under', '"under" is for a menu of "groups" or "next".'],
  ])
  assert.deepEqual(bad({ which: 'groups', limit: 3 }), [
    ['props.limit', 'Its limit is not for a menu of "groups": remove it.'],
  ])
  assert.deepEqual(bad({ which: 'next', as: 'dropdown' }), [
    ['props.as', 'Its as is not for a menu of "next": remove it.'],
  ])
  for (const levels of [[], [1], [2, 2], ['2'], 2, [2.5]])
    assert.match(
      bad({ which: 'page', levels })[0]![1]!,
      /^Its levels is not a list of heading levels/,
    )
  for (const under of [
    'docs',
    '//x',
    '',
    [],
    ['/a', 1],
    '/a?b',
    'https://e.org',
  ])
    assert.match(
      bad({ which: 'groups', under })[0]![1]!,
      /^Its under is not an address/,
    )
  for (const group of ['', ' a', 'a'.repeat(61), 3])
    assert.match(
      said(site([['/', group as string]], []))[0]![1]!,
      /^A page group is 1 to 60 characters/,
    )
})

test('a menu of a page that has no such heading is reported, not refused', () => {
  const d = site([['/']], [menu({ which: 'page' })])
  assert.deepEqual(said(d), [])
  const lost = () => silentLosses(d).map(p => p.message)
  assert.deepEqual(lost(), [
    'This menu is empty: give the headings of level 2, 3 an anchor.',
  ])
  d.pages[0]!.root.children = [heading('one', 'h2', 'One')]
  assert.deepEqual(lost(), [])
})

test('pages made from rows stand in the group of their page', () => {
  const d = site(
    [['/'], ['/posts/{kind}', 'Posts', { each: 'projects', title: '{title}' }]],
    [menu({ which: 'groups', under: '/posts' })],
  )
  assert.deepEqual(said(d), [])
  const r = compileSite(d, {
    registry,
    data: {
      rows: {
        projects: [
          { kind: 'a', title: 'Ant' },
          { kind: 'b', title: 'Bee' },
        ],
      },
    } as never,
  })
  assert.deepEqual(r.problems, [])
  assert.match(
    r.files.find(f => f.path === 'posts/a/index.html')!.content,
    /<p>Posts<\/p><ul><li><a href="\/posts\/a\/?" aria-current="page">Ant<\/a><\/li><li><a href="\/posts\/b\/?">Bee/,
  )
})
