import assert from 'node:assert/strict'
import test from 'node:test'
import {
  compilePage,
  compileSite,
  compileSubtree,
  validateSite,
  type Node,
  type SiteDocument,
} from '../../src/index.ts'
import { SEARCH_SCRIPT } from '../../src/scripts/scriptsMin.ts'
import { itemsRegistry, node, siteWith, text } from '../kit.ts'
import { n, PROFILE, surfaceDoc, surfaceRegistry } from '../surfaceKit.ts'

const registry = itemsRegistry()
const at = (field: string) => ({
  text: '',
  bind: { from: 'item' as const, field },
})
const row = (fields = ['title', 'group', 'text']): Node =>
  node('hit', 'column', [
    {
      ...text('hitt', ''),
      props: {
        level: 'p',
        runs: [{ ...at(fields[0]!), bindHref: { from: 'item', field: 'url' } }],
      },
    },
    ...fields.slice(1).map((f, i) => ({
      ...text(`hit${i}`, ''),
      props: { level: 'p', runs: [at(f)] },
    })),
  ])
const field: Node = {
  ...node('q', 'field'),
  props: { input: 'search', label: 'Search the docs' },
}
const list = (search: object, child = row()): Node => ({
  ...node('hits', 'list', [child]),
  props: { search } as Node['props'],
})
const heading = (id: string, level: string, words: string, anchor?: string) =>
  ({
    ...text(id, words),
    props: { level, runs: [{ text: words }], ...(anchor && { anchor }) },
  }) as Node

function docs(
  search: object = { field: 'q' },
  more: Node[] = [],
): SiteDocument {
  const doc = siteWith([field, list(search), ...more])
  const home = doc.pages[0]!
  const page = (id: string, slug: string, title: string, kids: Node[]) => ({
    ...home,
    id,
    slug,
    title,
    root: node(`r${id}`, 'column', kids),
  })
  doc.pages = [
    home,
    {
      ...page('sync', '/docs/sync', 'Sync', [
        heading('s1', 'h1', 'Sync'),
        text('s2', 'Two devices agree.'),
        heading('s3', 'h2', 'Merge', 'merge'),
        text('s4', 'The later edit wins.'),
        heading('s5', 'h2', 'No address'),
        node('s6', 'row', [text('s7', 'left'), text('s8', 'right')]),
      ]),
      group: 'Guide',
      description: 'How devices agree.',
    },
    { ...page('old', '/docs/old', 'Old', [text('o1', 'gone')]), search: false },
    page('blog', '/blog', 'Blog', [text('b1', 'news')]),
    { ...page('none', '/none', 'None', [text('n1', 'lost')]), notFound: true },
  ]
  return doc
}
const build = (doc: SiteDocument, llms?: true) =>
  compileSite(doc, { registry }, llms && { llms })
const file = (s: ReturnType<typeof build>, path: string) =>
  s.files.find(f => f.path === path)?.content
const says = (doc: SiteDocument) =>
  validateSite(doc, registry).map(p => p.message)

test('a site with a search list writes one index, a section for each heading with an address, header and footer out', () => {
  const s = build(docs({ field: 'q', under: '/docs' }))
  assert.deepEqual(s.problems, [])
  const index = JSON.parse(file(s, '_culm/search.en.json')!) as {
    t: string
    u: string
  }[]
  assert.deepEqual(
    index.filter(e => e.u.startsWith('/docs')),
    [
      {
        t: 'Sync',
        p: 'Sync',
        g: 'Guide',
        u: '/docs/sync',
        x: 'Two devices agree.',
      },
      {
        t: 'Merge',
        p: 'Sync',
        g: 'Guide',
        u: '/docs/sync#merge',
        x: 'The later edit wins. No address left right',
      },
    ],
  )
  // the page that says `search: false` and the one for a missing address are out, and the list of hits is no text of its own page
  assert.deepEqual(
    index.map(e => e.t),
    ['Home', 'Sync', 'Merge', 'Blog'],
  )
  assert.doesNotMatch(JSON.stringify(index[0]), /_culm|How devices/)
  assert.deepEqual(s.search, [
    {
      path: '_culm/search.en.json',
      bytes: Buffer.byteLength(file(s, '_culm/search.en.json')!),
      sections: 4,
    },
  ])
})

test('the page holds the first pages as links, the row as a template, its settings, and the script; the policy lets the page fetch', () => {
  const s = build(docs({ field: 'q', under: '/docs', max: 7, keys: ['mod+k'] }))
  const html = file(s, 'index.html')!
  assert.match(html, /<input id="w-q"[^>]*type="search"/)
  const ul = /<ul[^>]*data-q=.*?<\/ul>/s.exec(html)![0]
  assert.match(
    ul,
    /^<ul[^>]*><li[^>]*>.*?<a href="\/docs\/sync">Sync<\/a>.*?Guide.*?How devices agree\..*?<\/li><template><li/s,
  )
  assert.equal(ul.match(/<li/g)!.length, 2)
  assert.match(ul, /<template>.*href="\/_culm\/-u-">\/_culm\/-t-</s)
  assert.deepEqual(
    JSON.parse(/data-q="([^"]*)"/.exec(ul)![1]!.replaceAll('&quot;', '"')),
    {
      f: 'w-q',
      m: 7,
      u: ['/docs'],
      k: ['mod+k'],
      s: '/_culm/search.en.json',
      c: 'Results',
      n: 'No results',
      e: 'The search did not load. Type again to retry.',
    },
  )
  assert.match(html, /<script defer src="\/_culm\/search\.js"/)
  assert.match(s.policy, /connect-src 'self'/)
  assert.equal(file(s, '_culm/search.js'), SEARCH_SCRIPT)
  // no other page loads it
  assert.doesNotMatch(file(s, 'docs/sync/index.html')!, /search\.js/)
  const r = compilePage(docs(), 'home', { registry, mode: 'live' })
  assert.ok(r.ok)
  assert.equal(r.stats.scriptBytes.search, Buffer.byteLength(SEARCH_SCRIPT))
})

test('a site with no search list has no index and no self connect; the canvas draws the pages and no template', () => {
  const doc = docs()
  doc.pages[0]!.root.children = [text('a', 'Hello')]
  const s = build(doc)
  assert.ok(!s.files.some(f => f.path.includes('search')))
  assert.match(s.policy, /connect-src 'none'/)
  const r = compilePage(docs(), 'home', { registry, mode: 'edit' })
  assert.ok(r.ok)
  assert.match(r.html, />Sync</)
  assert.doesNotMatch(r.html, /<template|data-q=|_culm\/-/)
})

test('each language has its own index and its own first pages', () => {
  const doc = docs()
  doc.languages = [
    { code: 'en' },
    { code: 'fa', dir: 'rtl', labels: { searchCount: 'نتیجه' } },
  ]
  doc.pages.forEach((p, i) => (p.lang = i === 3 ? 'fa' : 'en'))
  doc.pages[3]!.root.children = [
    { ...field, id: 'q2' },
    { ...list({ field: 'q2' }, { ...row(), id: 'hit2' }), id: 'hits2' },
  ]
  // ids are of one site
  let i = 0
  const fresh = (w: Node) => {
    w.id = `f${i++}`
    w.children?.forEach(fresh)
  }
  doc.pages[3]!.root.children[1]!.children!.forEach(fresh)
  const s = build(doc)
  assert.deepEqual(s.problems, [])
  assert.deepEqual(
    s.search!.map(x => [x.path, x.sections]),
    [
      ['_culm/search.en.json', 3],
      ['_culm/search.fa.json', 1],
    ],
  )
  assert.match(file(s, 'blog/index.html')!, /&quot;c&quot;:&quot;نتیجه&quot;/)
  assert.doesNotMatch(file(s, 'blog/index.html')!, />Sync</)
})

test('what a search list refuses', () => {
  assert.deepEqual(says(docs({ field: 'qq' })).slice(0, 1), [
    'Nothing uses this field: put it in a form, name it in a search list, or give it a change trigger.',
  ])
  const one = (search: object, wrap?: (w: Node) => Node) => {
    const doc = docs()
    const l = list(search)
    doc.pages[0]!.root.children = [
      node('form', 'form', [field]),
      wrap ? wrap(l) : l,
    ]
    return says(doc)
  }
  assert.deepEqual(one({ field: 'qq' }), [
    'The search names the field "qq", which is not on this page.',
  ])
  assert.match(one({ field: 'q', max: 51 })[0]!, /from 1 to 50/)
  assert.match(one({ field: 'q', keys: ['k'] })[0]!, /a list of "\/", "mod\+k"/)
  assert.match(one({ field: 'q', under: 'docs' })[0]!, /address of the site/)
  assert.match(one({ name: 'q' })[0]!, /"field"/)
  assert.deepEqual(
    one({ field: 'q' }, l => ({ ...l, repeat: { source: 'items' } })),
    ['A search fills its own rows: remove repeat and live, or search.'],
  )
  assert.deepEqual(
    one({ field: 'q' }, l => ({
      ...node('outer', 'list', [node('in', 'column', [l])]),
      repeat: { source: 'items' },
    })),
    ['A search cannot stand in a list that repeats.'],
  )
  const doc = docs()
  doc.pages[0]!.root.children![1]!.children!.push(
    node('two', 'column', [text('t2', 'x')]),
  )
  assert.deepEqual(says(doc), ['A search list has one child, the row.'])
  const bad = docs()
  bad.pages[0]!.root.children = [field, list({ field: 'q' }, row(['name']))]
  assert.match(
    says(bad)[0]!,
    /The row has no field "name"; it has title, page, group, text, url\./,
  )
  const kind = docs()
  kind.pages[0]!.root.children![0] = {
    ...field,
    props: { input: 'checkbox', label: 'x' },
  }
  assert.match(says(kind)[0]!, /not a search or text field/)
})

test('a surface refuses a search list', () => {
  assert.ok(
    validateSite(
      surfaceDoc(
        n('hits', 'list', {
          children: [row()],
          props: { search: { field: 'q' } },
        }),
      ),
      surfaceRegistry(),
      PROFILE,
    ).some(
      p => p.message === 'A surface has no pages to search: remove search.',
    ),
  )
})

test('a search list and its field may be parts of a component', () => {
  const doc = docs()
  doc.components = [
    {
      id: 'finder',
      name: 'Finder',
      root: node('box', 'column', [
        { ...field, id: 'cq' },
        { ...list({ field: 'cq' }), id: 'chits' },
      ]),
      props: [],
      variants: [],
    } as never,
  ]
  doc.pages[0]!.root.children = [
    { ...node('use', 'instance'), component: 'finder' } as Node,
  ]
  assert.deepEqual(says(doc), [])
  const html = file(build(doc), 'index.html')!
  assert.match(html, /&quot;f&quot;:&quot;w-use\.cq&quot;/)
  assert.match(html, /<input id="w-use\.cq"/)
})

test('the twins hold neither the row template nor its slots', () => {
  const md = file(build(docs(), true), 'index.html.md')!
  assert.doesNotMatch(md, /_culm/)
})

test('a site whose values an address may give shares no mark with a search list', () => {
  const doc = siteWith([text('t1', 'Words of the page')])
  doc.values = [
    { name: 'parcel', type: 'text', initial: '', keep: 'tab', query: 'n' },
  ] as unknown as typeof doc.values
  const r = compileSite(doc, { registry: itemsRegistry() }, { llms: true })
  assert.deepEqual(r.problems, [])
  const of = (path: string) =>
    String(r.files.find(f => f.path === path)?.content)
  assert.match(of('index.html'), / data-share=/)
  assert.doesNotMatch(of('index.html'), /_culm\/search\.js/)
  assert.match(of('index.html.md'), /Words of the page/)
})

test('a page compiled alone lets the page fetch the index', () => {
  const r = compilePage(docs(), 'home', { registry, mode: 'live' })
  assert.ok(r.ok)
  assert.match(r.html, /connect-src &#39;self&#39;/)
  const none = docs()
  none.pages[0]!.root.children = [text('a', 'Hello')]
  const other = compilePage(none, 'home', { registry, mode: 'live' })
  assert.ok(other.ok)
  assert.match(other.html, /connect-src &#39;none&#39;/)
})

test('a language the host gives names the index the pages ask for, with its first pages', () => {
  const s = compileSite(docs(), { registry, lang: 'fa' })
  assert.deepEqual(s.problems, [])
  assert.deepEqual(
    s.search!.map(x => [x.path, x.sections]),
    [['_culm/search.fa.json', 4]],
  )
  const html = file(s, 'index.html')!
  assert.match(html, /&quot;s&quot;:&quot;\/_culm\/search\.fa\.json&quot;/)
  assert.match(html, />Sync</)
})

test('an address that ends in a file name keeps its part of the site, and an anchor is the one its author gave', () => {
  const doc = docs({ field: 'q', under: ['/docs', '/blog'] })
  // a link to the heading gives it an id of its own beside its anchor
  doc.pages[0]!.root.children!.push({
    ...node('go', 'button'),
    props: { label: 'Go' },
    on: [{ on: 'click', do: { scrollTo: 'h2' } }],
  } as Node)
  doc.pages[0]!.root.children!.push(heading('h2', 'h2', 'Prices', 'pricing'))
  const s = compileSite(doc, {
    registry,
    links: {
      page: slug => (slug === '/' ? '' : slug) + '/index.html',
      file: () => undefined,
    },
  })
  const html = file(s, 'index.html')!
  assert.match(html, /&quot;u&quot;:\[&quot;\/docs&quot;,&quot;\/blog&quot;\]/)
  assert.match(html, /<h2[^>]*id="w-h2"[^>]*><span id="pricing">/)
  const index = JSON.parse(file(s, '_culm/search.en.json')!) as { u: string }[]
  assert.ok(index.some(e => e.u === '/index.html#pricing'))
})

test('a page with live data, a search and the page and list tools fits, and changes in place where it did', () => {
  const act = (id: string, act: object): Node =>
    ({
      ...node(id, 'button'),
      props: { label: id },
      on: [{ on: 'click', do: act }],
    }) as Node
  const more = act('more', { more: 'still' })
  const copy = act('copy', { copy: 'address' })
  const scheme = act('scheme', { scheme: 'toggle' })
  const scripts = (...tools: Node[]) => {
    const doc = docs({ field: 'q' }, [
      {
        ...node('near', 'list', [node('cell', 'column', [text('name', 'x')])]),
        repeat: { source: 'items', max: 5 },
        live: { source: 'things', load: 'view' },
      } as Node,
      {
        ...node('still', 'list', [
          node('cell2', 'column', [text('name2', 'x')]),
        ]),
        props: { chunk: 1 },
        repeat: { source: 'items' },
      } as Node,
      ...tools,
    ])
    doc.navigation = 'swap'
    doc.backends = [{ name: 'api', url: 'https://api.example.com' }]
    doc.liveSources = [{ name: 'things', backend: 'api', path: '/things' }]
    const r = compilePage(doc, 'home', { registry, mode: 'live' })
    assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
    return [...r.html.matchAll(/ src="\/_culm\/([a-z-]+)\.js/g)]
      .map(x => x[1])
      .sort()
  }
  assert.deepEqual(scripts(more, copy), ['live', 'search', 'tools'])
  assert.deepEqual(scripts(more, scheme), ['live', 'search', 'tools'])
  assert.deepEqual(scripts(copy), ['live', 'nav', 'page', 'search'])
})

test('a link in the row of a hit keeps an address from `url` alone, in every search list of a page', () => {
  const linked = (id: string, field: string) => ({
    ...text(id, ''),
    props: {
      level: 'p',
      runs: [{ ...at('title'), bindHref: { from: 'item', field } }],
    },
  })
  const find = (n: number): Node => ({
    ...list(
      { field: 'q' },
      node(`hit${n}`, 'column', [
        linked(`good${n}`, 'url'),
        node(`deep${n}`, 'box', [linked(`bad${n}`, 'title')] as Node[]),
      ] as Node[]),
    ),
    id: `hits${n}`,
  })
  const doc = docs()
  doc.pages[0]!.root.children = [
    field,
    find(1),
    node('outer', 'box', [node('mid', 'row', [node('in', 'box', [find(2)])])]),
  ]
  const s = compileSite(doc, { registry })
  assert.deepEqual(s.problems, [])
  const page = compilePage(doc, 'home', { registry, mode: 'live' })
  assert.ok(page.ok)
  for (const html of [file(s, 'index.html')!, page.html]) {
    const rows = [...html.matchAll(/<template>.*?<\/template>/gs)]
    assert.equal(rows.length, 2)
    for (const [row] of rows) {
      assert.match(row, /href="\/_culm\/-u-"/)
      assert.doesNotMatch(row, /href="\/_culm\/-[^u]-/)
    }
  }
  // the editor draws the first pages and no row to copy
  for (const id of ['hits1', 'outer', 'hits2']) {
    const part = compileSubtree(doc, 'home', id, { registry })
    assert.ok(part.ok)
    assert.match(part.html, /data-id="hits\d"/)
    assert.doesNotMatch(part.html, /\/_culm\/-/)
  }
})

test('a list is built in the order of the language of its page', () => {
  const doc = docs()
  doc.languages = [{ code: 'de' }, { code: 'sv' }]
  doc.pages = ['de', 'sv'].map(lang => ({
    ...doc.pages[0]!,
    id: lang,
    slug: `/${lang}`,
    lang,
    root: node(`r${lang}`, 'column', [
      {
        ...node(`l${lang}`, 'list', [
          node(`c${lang}`, 'column', [
            {
              ...text(`t${lang}`, ''),
              props: { level: 'p', runs: [at('title')] },
            } as Node,
          ]),
        ]),
        repeat: { source: 'items', sort: { field: 'title', dir: 'asc' } },
      } as Node,
    ]),
  }))
  doc.pages.push({ ...docs().pages[0]!, lang: 'de' })
  const s = compileSite(doc, {
    registry,
    data: { rows: { items: ['Zorn', 'Ärta', 'Bo'].map(title => ({ title })) } },
  })
  assert.deepEqual(s.problems, [])
  const order = (lang: string) =>
    file(s, `${lang}/index.html`)!.match(/Zorn|Ärta|Bo(?=<)/g)
  assert.deepEqual(order('de'), ['Ärta', 'Bo', 'Zorn'])
  assert.deepEqual(order('sv'), ['Bo', 'Zorn', 'Ärta'])
})
