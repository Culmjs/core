import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'
import { validateOnce } from '../../src/ops/projection.ts'
import {
  compileSite,
  type Data,
  type KeptPage,
  type Node,
  type SiteDocument,
} from '../../src/index.ts'
import { pageKeys } from '../../src/compile/reuse.ts'
import { compileOne } from '../../src/compile/site.ts'
import { idsOn } from '../../src/document/sections.ts'
import { examplesFixture } from '../islandKit.ts'
import {
  agentRegistry,
  itemsRegistry,
  node,
  pressTool,
  siteWith,
  text,
} from '../kit.ts'
import { guarded } from '../reuseGuard.ts'
import {
  details,
  said,
  sheet,
  trains,
  TRAINS,
  trainsRegistry,
} from '../rowsKit.ts'
import { FIXTURES } from './fixtures.ts'

type Site = {
  doc: SiteDocument
  options: Parameters<typeof compileSite>[1]
  more: NonNullable<Parameters<typeof compileSite>[2]>
  salt: string
}

const link = (id: string, to: object): Node =>
  ({ ...node(id, 'button'), props: { label: id, link: to } }) as Node
const heading = (id: string, words: string): Node =>
  ({
    ...text(id, words),
    props: { level: 'h2', runs: [{ text: words }], anchor: id },
  }) as Node
const bound = (id: string, from: object): Node =>
  ({
    ...text(id, ''),
    props: { level: 'p', runs: [{ text: '', bind: from }] },
  }) as Node

/** Pages that read all there is to read: a piece, rows, a section of another page, the other pages' titles, a search, a language, a picture. */
function site(): Site {
  const doc = siteWith([
    text('h1', 'Home'),
    link('tomerge', { url: '/sync#merge' }),
  ])
  const home = doc.pages[0]!
  const page = (id: string, kids: Node[], more = {}) => ({
    ...home,
    id,
    slug: `/${id}`,
    title: id,
    root: node(`r${id}`, 'column', kids),
    ...more,
  })
  doc.languages = [
    { code: 'en', name: 'English' },
    { code: 'fr', name: 'Français' },
  ] as SiteDocument['languages']
  doc.components = [
    {
      id: 'card',
      name: 'Card',
      props: [],
      variants: [],
      root: node('cr', 'column', [text('ct', 'A')]),
    },
  ] as SiteDocument['components']
  doc.header.children = [
    { ...node('nav', 'menu'), props: { which: 'menu' } } as Node,
  ]
  doc.pages = [
    home,
    page('sync', [heading('merge', 'Merge'), text('s1', 'one two')], {
      group: 'Guide',
    }),
    page('piece', [
      { ...node('i1', 'instance'), component: 'card' } as Node,
      node('pic', 'image', undefined),
    ]),
    page('rows', [
      {
        ...node('l1', 'list', [
          node('li', 'column', [bound('lt', { from: 'item', field: 'title' })]),
        ]),
        repeat: { source: 'items' },
      } as Node,
    ]),
    page('find', [
      { ...node('q', 'field'), props: { input: 'search', label: 'Find' } },
      {
        ...node('hits', 'list', [
          node('hit', 'column', [
            bound('ht', { from: 'item', field: 'title' }),
          ]),
        ]),
        props: { search: { field: 'q' } },
      },
    ] as Node[]),
    page('icon', [
      { ...node('ic', 'icon'), props: { name: 'lucide:camera' } } as Node,
    ]),
    page('deux', [text('d1', 'Deux')], { lang: 'fr' }),
  ]
  const data: Data = { rows: { items: [{ title: 'First', themes: [] }] } }
  return {
    doc,
    options: { registry: itemsRegistry(), data },
    more: { llms: true },
    salt: '',
  }
}

const build = (s: Site, kept?: Map<string, KeptPage>, next = kept) => {
  const { reused, ...out } = compileSite(s.doc, s.options, {
    ...s.more,
    ...(kept && {
      reuse: {
        salt: s.salt,
        // as from a disk: a kept page is data
        get: k =>
          kept.has(k)
            ? (JSON.parse(JSON.stringify(kept.get(k))) as KeptPage)
            : undefined,
        set: (k, p) => void next!.set(k, p),
      },
    }),
  })
  return { reused, text: JSON.stringify(out), out }
}
const pageAt = (s: Site, id: string) => s.doc.pages.find(p => p.id === id)!
const PAGES = 7

test('a site built again with nothing changed takes every page, and writes the same bytes', () => {
  const kept = new Map<string, KeptPage>()
  const fresh = build(site())
  assert.deepEqual(fresh.out.problems, [])
  assert.equal(fresh.reused, undefined)
  assert.equal(build(site(), kept).reused, 0)
  const again = build(site(), kept)
  assert.equal(again.reused, PAGES)
  assert.equal(again.text, fresh.text)
})

/** Each kind of input that can change, and how many pages it leaves as they were. */
const EDITS: [string, number, (s: Site) => void][] = [
  [
    'a word',
    PAGES - 1,
    s => void (pageAt(s, 'sync').root.children![1] = text('s1', 'three')),
  ],
  ['a slug', 0, s => void (pageAt(s, 'rows').slug = '/lines')],
  ['a title', 0, s => void (pageAt(s, 'rows').title = 'Lines')],
  ['a group', 0, s => void (pageAt(s, 'rows').group = 'Guide')],
  [
    'the anchor another page links to',
    PAGES - 2,
    s => {
      pageAt(s, 'sync').root.children![0]!.props = {
        level: 'h2',
        runs: [{ text: 'Merge' }],
      } as Node['props']
    },
  ],
  [
    'a link to a part of another page, which then writes its id',
    PAGES - 2,
    s =>
      void pageAt(s, 'deux').root.children!.push(
        link('tos1', { url: '/sync#s1' }),
      ),
  ],
  ['the header', 0, s => void s.doc.header.children!.push(text('hh', 'Hi'))],
  ['the footer', 0, s => void (s.doc.footer.children = [text('ff', 'End')])],
  [
    'a piece',
    0,
    s => void (s.doc.components[0]!.root.children = [text('ct', 'B')]),
  ],
  [
    'a data row',
    PAGES - 1,
    s =>
      void (s.options.data = {
        rows: { items: [{ title: 'Second', themes: [] }] },
      }),
  ],
  [
    'the fonts of the folder',
    0,
    s => void (s.options.fonts = {} as Site['options']['fonts']),
  ],
  [
    'an icon of the folder',
    0,
    s =>
      void (s.options.icons = {
        'lucide:camera':
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M0 0h9v9z"/></svg>',
      }),
  ],
  ['the look', 0, s => void (s.doc.look = { ...s.doc.look, ink: '#222222' })],
  [
    'a language',
    0,
    s =>
      void (s.doc.languages = [
        ...s.doc.languages!,
        { code: 'de', name: 'Deutsch' },
      ] as SiteDocument['languages']),
  ],
  [
    'what a language changes in the header',
    0,
    s =>
      void (s.doc.languages![1]!.overrides = {
        nav: { hide: { phone: true } },
      }),
  ],
  [
    'a plug-in',
    0,
    s =>
      s.options.registry.use({
        name: 'more',
        version: 1,
        api: [2],
        runs: ['build'],
        trust: 'declarative',
        sources: [{ name: 'other', fields: { title: 'text' }, sample: [] }],
      } as never),
  ],
  [
    'the code of a plug-in or of Culm, which the caller tells',
    0,
    s => void (s.salt = 'other'),
  ],
  ['a limit', 0, s => void (s.options.limits = { css: 30_000 })],
  ['the media', 0, s => void (s.options.availableMedia = new Set(['/a.png']))],
  [
    'where a form posts',
    0,
    s =>
      void (s.options.links = {
        page: x => x,
        file: x => x,
        form: () => 'https://forms.example/f',
      }),
  ],
  ['the twins', 0, s => void delete s.more.llms],
  [
    'the favicon',
    0,
    s =>
      Object.assign(s.options, {
        favicon: 'favicon.ico',
        links: { page: (x: string) => x, file: (x: string) => `/assets/${x}` },
        availableMedia: new Set(['/assets/favicon.ico']),
      }),
  ],
  ['swap', 0, s => void (s.doc.navigation = 'swap')],
  [
    'a state another page holds',
    0,
    s =>
      void (pageAt(s, 'deux').root.state = [
        { name: 'busy', values: 'on-off', initial: 'off' },
      ] as Node['state']),
  ],
  [
    'the search list, without which no page is indexed',
    0,
    s => void (pageAt(s, 'find').root.children = [text('nn', 'none')]),
  ],
]
for (const [what, left, edit] of EDITS)
  test(`after a change of ${what}, a build that reuses pages is byte-equal to a fresh one`, () => {
    const kept = new Map<string, KeptPage>()
    build(site(), kept)
    const changed = site()
    edit(changed)
    const fresh = build(changed)
    assert.deepEqual(fresh.out.problems, [])
    const again = build(changed, kept)
    assert.equal(again.text, fresh.text)
    assert.equal(again.reused, left)
  })

/** The words of the other pages, and who draws them: how many pages a new one leaves as they were. */
const DRAWN: [string, number, (s: Site) => void][] = [
  // the page itself, and the one with a search list
  ['no page has a menu', PAGES - 2, () => {}],
  [
    'one page has a menu',
    PAGES - 3,
    s =>
      void pageAt(s, 'icon').root.children!.push({
        ...node('m1', 'menu'),
        props: { which: 'groups' },
      } as Node),
  ],
  [
    'a component has a menu',
    0,
    s =>
      void s.doc.components[0]!.root.children!.push({
        ...node('m1', 'menu'),
        props: { which: 'menu' },
      } as Node),
  ],
  [
    'the footer has a menu',
    0,
    s =>
      void (s.doc.footer.children = [
        { ...node('m1', 'menu'), props: { which: 'footer' } } as Node,
      ]),
  ],
]
for (const [who, left, put] of DRAWN)
  test(`new words of a page compile only the pages that draw them: ${who}`, () => {
    const start = () => {
      const s = site()
      s.doc.header.children = [text('hh', 'Top')]
      put(s)
      return s
    }
    const guard = guarded()
    compileSite(start().doc, start().options, { llms: true, reuse: guard })
    assert.deepEqual(guard.reads, [])
    assert.equal(guard.pages, PAGES)
    for (const words of [
      { title: 'New words' },
      { navLabel: 'New words' },
      { description: 'New words' },
      { group: 'New words' },
      { inMenu: false, inFooter: true },
      { search: false },
    ]) {
      const kept = new Map<string, KeptPage>()
      build(start(), kept)
      const changed = start()
      Object.assign(pageAt(changed, 'rows'), words)
      const fresh = build(changed)
      assert.deepEqual(fresh.out.problems, [])
      const again = build(changed, kept)
      assert.equal(again.text, fresh.text)
      assert.equal(again.reused, left, JSON.stringify(words))
    }
  })

test('one edit compiles one page', () => {
  const kept = new Map<string, KeptPage>()
  build(site(), kept)
  const changed = site()
  pageAt(changed, 'sync').root.children![1] = text('s1', 'three')
  const made = new Map<string, KeptPage>()
  build(changed, kept, made)
  assert.equal(made.size, 1)
})

test('a check that crosses pages runs for a kept page too', () => {
  const kept = new Map<string, KeptPage>()
  build(site(), kept)
  const changed = site()
  // the id of a block of a page that did not change
  pageAt(changed, 'sync').root.children!.push(text('d1', 'again'))
  const { out } = build(changed, kept)
  assert.deepEqual(out.problems, build(changed).out.problems)
  assert.ok(out.problems.some(p => p.nodeId === 'd1'))
})

test('a tool says that it sends once a block of another page sends what it sets', () => {
  const hinted = (kept: Map<string, KeptPage>, posts: boolean) => {
    const go = pressTool('go', {
      on: [
        {
          on: 'click',
          do: { value: 'chosen', to: { from: 'item', field: 'title' } },
        },
      ],
    } as Partial<Node>)
    const doc = siteWith(
      [
        {
          ...node('rows', 'list', [node('row', 'column', [go])]),
          repeat: { source: 'items' },
        } as Node,
      ],
      {
        agents: { tools: true },
        backends: [{ name: 'api', url: 'https://api.example' }],
        liveSources: [
          { name: 'save', backend: 'api', path: '/s', method: 'POST' },
        ],
        values: [{ name: 'chosen', type: 'text', initial: '', keep: 'view' }],
      } as Partial<SiteDocument>,
    )
    const sends = {
      source: 'save',
      load: 'view',
      send: { t: { value: 'chosen' } },
    }
    doc.pages.push({
      ...doc.pages[0]!,
      id: 'two',
      slug: '/two',
      root: {
        ...node('r2', 'column', [text('t2', 'Two')]),
        ...(posts && { live: sends }),
      } as Node,
    })
    const { out } = build(
      {
        doc,
        options: {
          registry: itemsRegistry(agentRegistry('0')),
          data: { rows: { items: [{ title: 'First', themes: [] }] } },
        },
        more: {},
        salt: '',
      },
      kept,
    )
    assert.deepEqual(out.problems, [])
    return out.files[0]!.content.includes('consequentialHint')
  }
  const kept = new Map<string, KeptPage>()
  assert.equal(hinted(kept, false), false)
  assert.equal(hinted(kept, true), true)
})

test('the document a loader has just checked is not checked again, and any other is', () => {
  const s = site()
  let read = 0
  const rules = s.options.registry.rules
  s.options.registry = Object.assign(Object.create(null), s.options.registry, {
    rules: () => (read++, rules()),
  }) as Site['options']['registry']
  const freeze = (v: unknown): unknown => {
    if (v && typeof v === 'object' && !Object.isFrozen(v)) {
      Object.freeze(v)
      Object.values(v).forEach(freeze)
    }
    return v
  }
  assert.deepEqual(validateOnce(s.doc, s.options.registry), [])
  freeze(s.doc)
  const checks = read
  const once = build(s)
  assert.equal(read, checks)
  // a copy is another object, which nobody has checked
  const other = build({ ...s, doc: structuredClone(s.doc) })
  assert.ok(read > checks)
  assert.equal(once.text, other.text)
})

/** Sites with what `site()` has not: a new feature that reads something of the site belongs in one of these. */
const MORE: [string, () => Pick<Site, 'doc' | 'options'>][] = [
  [
    'a header that a language changes, with a part only that language names',
    () => {
      const doc = siteWith([link('to', { url: '/fr#haut' })])
      doc.languages = [
        { code: 'en', name: 'English' },
        {
          code: 'fr',
          name: 'Français',
          overrides: { crown: { text: 'Haut', props: { anchor: 'haut' } } },
        },
      ] as SiteDocument['languages']
      doc.header.children = [heading('crown', 'Top')]
      doc.pages.push({
        ...doc.pages[0]!,
        id: 'fr',
        slug: '/fr',
        lang: 'fr',
        root: node('rfr', 'column', [text('tfr', 'Bonjour')]),
      })
      return { doc, options: { registry: itemsRegistry() } }
    },
  ],
  [
    'pages made from rows, beside a source no page names',
    () => {
      const doc = siteWith([text('h1', 'Home')])
      doc.pages.push({
        ...doc.pages[0]!,
        id: 'item',
        slug: '/items/{title}',
        title: '{title}',
        each: 'items',
        root: node('ir', 'column', [
          bound('it', { from: 'item', field: 'title' }),
        ]),
      } as never)
      const registry = itemsRegistry()
      registry.use({
        name: 'more',
        version: 1,
        api: [2],
        runs: ['build'],
        trust: 'declarative',
        sources: [{ name: 'unnamed', fields: { title: 'text' }, sample: [] }],
      } as never)
      const rows = {
        items: [
          { title: 'oak', themes: [] },
          { title: 'elm', themes: [] },
        ],
        unnamed: [{ title: 'x' }],
      }
      return { doc, options: { registry, data: { rows } } }
    },
  ],
  [
    'the menus of a set of pages, code, states and a swap',
    () => {
      const doc = siteWith([text('h1', 'Home')], { navigation: 'swap' })
      const menu = (id: string, which: string) =>
        ({ ...node(id, 'menu'), props: { which } }) as Node
      doc.header.children = [menu('all', 'groups')]
      for (const id of ['a', 'b'])
        doc.pages.push({
          ...doc.pages[0]!,
          id,
          slug: `/${id}`,
          group: 'Guide',
          root: {
            ...node(`r${id}`, 'column', [
              heading(`h${id}`, 'Part'),
              menu(`n${id}`, 'next'),
              menu(`p${id}`, 'page'),
              link(`l${id}`, { url: '/a#ha' }),
              text(`c${id}`, 'const a = 1', {
                props: {
                  level: 'code',
                  language: 'js',
                  runs: [{ text: 'const a = 1' }],
                },
              }),
            ]),
            state: [{ name: `s${id}`, values: 'on-off', initial: 'off' }],
          } as Node,
        })
      return { doc, options: { registry: itemsRegistry() } }
    },
  ],
  [
    'a form whose question follows a choice, and rows that are counted, filtered and open a sheet',
    () => {
      const press = (id: string, d: object): Node => ({
        ...node(id, 'button'),
        props: { label: id },
        on: [{ on: 'click', do: d as never }],
      })
      const doc = siteWith([
        bound('count', { from: 'list', list: 'trains', field: 'shown' }),
        press('late', { filter: 'trains', field: 'status', is: 'Delayed' }),
        press('cheap', { sort: 'trains', field: 'price' }),
        trains([said('t', 'code'), details()]),
        sheet([said('s', 'status')], {
          props: { layer: 'dialog', closedBy: 'any', labelledBy: 's' },
        }),
      ])
      doc.pages.push({
        ...doc.pages[0]!,
        id: 'ask',
        slug: '/ask',
        root: node('rask', 'column', [
          {
            ...node('fm', 'form', [
              {
                ...node('seat', 'field'),
                props: { label: 'Seat?', post: 'seat', input: 'checkbox' },
              },
              {
                ...node('where', 'field'),
                props: { label: 'Where', post: 'where' },
                style: {
                  base: { hidden: true },
                  when: [{ state: 'more', is: 'on', decl: { hidden: false } }],
                },
              },
            ]),
            required: false,
            props: { formId: 'F' },
            state: [
              {
                name: 'more',
                values: 'on-off',
                initial: 'off',
                follows: 'seat',
              },
            ],
          } as Node,
        ]),
      })
      return {
        doc,
        options: {
          registry: trainsRegistry(),
          data: { rows: { trains: TRAINS as never } },
        },
      }
    },
  ],
  [
    'a form and an island',
    () => {
      const { registry, doc } = examplesFixture()
      doc.pages.push({
        ...doc.pages[0]!,
        id: 'two',
        slug: '/two',
        root: node('r2', 'column', [text('t2', 'Two')]),
      })
      return { doc, options: { registry } }
    },
  ],
  [
    'tools',
    () => {
      const doc = siteWith([pressTool('go')], { agents: { tools: true } })
      doc.pages.push({
        ...doc.pages[0]!,
        id: 'two',
        slug: '/two',
        root: node('r2', 'column', [pressTool('on')]),
      })
      return { doc, options: { registry: agentRegistry('0') } }
    },
  ],
]

test('no page reads what its key leaves out', () => {
  const sites: [string, Omit<Site, 'salt'>][] = [
    ['the site', site()],
    ...EDITS.map(([what, , edit]): [string, Site] => {
      const s = site()
      edit(s)
      return [what, s]
    }),
    ...MORE.map(([what, make]): [string, Omit<Site, 'salt'>] => [
      what,
      { ...make(), more: { llms: true } },
    ]),
    // each document of the page tests, with a page beside it
    ...FIXTURES.map(([what, doc, options]): [string, Omit<Site, 'salt'>] => [
      what,
      {
        doc: {
          ...doc,
          pages: [
            ...doc.pages,
            {
              ...doc.pages[0]!,
              id: 'beside',
              slug: '/beside',
              root: node('besideroot', 'column', [text('besidetext', 'x')]),
            },
          ],
        },
        options,
        more: { llms: true },
      },
    ]),
  ]
  for (const [what, s] of sites) {
    const reuse = guarded()
    const { reused, ...out } = compileSite(s.doc, s.options, {
      ...s.more,
      reuse,
    })
    assert.deepEqual(reuse.reads, [], what)
    assert.equal(reused, 0, `${what}: ${JSON.stringify(out.problems)}`)
    assert.ok(reuse.pages > 1, what)
    // and what is taken away changes nothing
    assert.deepEqual(out, compileSite(s.doc, s.options, s.more), what)
    assert.deepEqual(
      out.problems.filter(p => p.message.includes('compiled')),
      [],
      what,
    )
  }
})

test('a link finds a part that only the language of its page gives the header', () => {
  const { doc, options } = MORE[0]![1]()
  const html = compileSite(doc, options).files.find(
    f => f.path === 'index.html',
  )!.content
  assert.match(String(html), /href="\/fr#haut"/)
})

test('a page is compiled from six things, each in its key', () => {
  // the guard cannot see a new one: put it in the key first (`pageKeys` in compile/reuse.ts), or an old page is published
  assert.equal(compileOne.length, 6)
})

test('the guard notices a read of another page, of rows and of the registry that is not in the key', () => {
  const s = site()
  // with no menu and no search list, not the words of another page either
  s.doc.header.children = []
  const [page] = s.doc.pages
  const g = guarded()
  const others = {
    asked: new Set<string>(),
    states: { held: new Set<string>(), swaps: false, polling: false },
    partAt: () => 'block' as const,
  }
  const [doc, options, told] = g.watch!(page!, s.doc, s.options, others)
  assert.equal(doc.pages[0], page)
  for (const read of [
    () => doc.pages[1]!.root,
    () => idsOn(doc, doc.pages[1]!.slug, undefined),
    () => (doc.pages[1] as { row?: unknown }).row,
    () => doc.pages[1]!.title,
    () => doc.pages[1]!.navLabel,
    () => options.data!.rows.items,
    () => options.registry.source('items')!.sample,
    () => options.registry.rules(),
    // the first is a part no link of this page or of the site names
    () => told.partAt('/deux', 'd1'),
    () => told.partAt('/nowhere', 'x'),
    () => g.watch!(page!, s.doc, s.options, { ...others, more: 1 } as never),
  ])
    assert.throws(read, /is not in the key of the page/)
  assert.equal(g.reads.length, 11)
  // its own parts, and one that a link of the site names
  assert.equal(told.partAt(page!.slug, 'any'), 'block')
  assert.equal(told.partAt('/sync', 'merge'), 'block')
})

type Keys = Parameters<typeof pageKeys>
/** The key of the page `sync`, for a site changed by `change`. */
function key(change: (k: Keys) => void = () => {}, keys = pageKeys): string {
  const { doc, options } = site()
  // the site has a value, two parts of `sync` to name, and rows of a source `sync` does not name
  options.data = { rows: options.data!.rows, values: { open: 'yes' } }
  const k: Keys = [
    doc,
    options,
    { page: x => x, form: () => 'https://forms.example/f' },
    {
      salt: 's',
      also: [true],
      asked: new Map([['/sync', new Set(['merge'])]]),
      states: { held: new Set(['a']), swaps: false, polling: false },
    },
  ]
  change(k)
  return keys(...k)(k[0].pages[1]!)
}
/** A registry that answers `name` in another way. */
const answers =
  (name: string, value: unknown) =>
  ([, options]: Keys) =>
    void (options.registry = Object.create(options.registry, {
      [name]: { value },
    }) as typeof options.registry)
/** The key of `sync` changes when the part of `deux` that `where` links to goes. */
const gone = (where: (d: SiteDocument, o: Keys[1]) => void) => {
  const at = (there: boolean) =>
    key(k => {
      where(k[0], k[1])
      const { root } = k[0].pages.find(p => p.id === 'deux')!
      root.children = [there ? heading('part', 'Deux') : text('d1', 'Deux')]
    })
  assert.notEqual(at(true), at(false))
}

test('the key of a page holds each thing its compile reads', () => {
  assert.equal(key(), key())
  const changes: Record<string, (k: Keys) => void> = {
    salt: k => void (k[3].salt = 't'),
    also: k => void (k[3].also = [false]),
    asked: k => void (k[3].asked = new Map([['/sync', new Set(['s1'])]])),
    'a held state': k =>
      void (k[3].states = { ...k[3].states, held: new Set() }),
    'a state that swaps': k =>
      void (k[3].states = { ...k[3].states, swaps: true }),
    'a timed load on another page': k =>
      void (k[3].states = { ...k[3].states, polling: true }),
    'whatever else is said of the states of the site': k =>
      void (k[3].states = { ...k[3].states, more: 1 } as never),
    'a site value': k => void (k[1].data!.values = { open: 'no' }),
    'the address of a page': k => void (k[2].page = x => `/docs${x}`),
    'what the links answer': k =>
      void (k[1].links = { page: x => x, file: x => `/f/${x}` }),
    'where forms post': k => void (k[2].form = () => undefined),
    'an option': k => void (k[1].lang = 'fr'),
    'a part of the site': k => void (k[0].name = 'Other'),
    'the title of another page': k => void (k[0].pages[2]!.title = 'Other'),
    plugins: answers('plugins', () => [{ name: 'x', version: 1 }]),
    kinds: answers('kinds', () => new Map([['x-kind', {}]])),
    sources: answers('sources', () => []),
    effects: answers('effects', () => [{ name: 'x' }]),
    islands: answers('islands', () => [{ name: 'x' }]),
    styles: answers('styles', () => ({ colors: [], shadows: [{ id: 'x' }] })),
    toolScript: answers('toolScript', () => ({ code: '1' })),
    limits: answers('limits', { css: 1 }),
    gpu: answers('gpu', { enabled: true, x: 1 }),
  }
  for (const [what, change] of Object.entries(changes))
    assert.notEqual(key(change), key(), what)
  const second = (code: string) =>
    key(answers('toolScript', () => ({ code: '1', more: { code } })))
  assert.notEqual(second('1'), second('2'))
  // what it does not read leaves it: the blocks of another page, and rows no block of it names
  assert.equal(
    key(k => void (k[0].pages[2]!.root.children = [])),
    key(),
  )
  assert.equal(
    key(k => void (k[1].data!.rows = { items: [] })),
    key(),
  )
})

test('the key holds whether a part of another page is there, whoever links to it', () => {
  const to = { url: '/deux#part' }
  gone(d => void d.header.children!.push(link('hl', to)))
  gone(d => void (d.footer.children = [link('fl', to)]))
  gone(d => void (d.components[0]!.root.children = [link('cl', to)]))
  gone(d => void d.pages[1]!.root.children!.push(link('pl', to)))
  gone(
    (_, o) =>
      void (o.data = { rows: { other: [{ url: to.url }] }, values: {} }),
  )
  gone((_, o) => void (o.data!.values = { at: to.url }))
  gone(d => void ((d as { extra?: unknown }).extra = to))
})

test('the key holds the version of Culm and the digest of its scripts', async () => {
  for (const [file, name] of [
    ['identity', 'FRAMEWORK_VERSION'],
    ['scriptsMin', 'SCRIPTS_DIGEST'],
  ]) {
    // the same module, with another constant
    const hook = registerHooks({
      resolve: (at, context, next) =>
        at.endsWith(`/${file}.ts`) && context.parentURL?.endsWith(`?${file}`)
          ? {
              url: `data:text/javascript,export const ${name} = 'other'`,
              shortCircuit: true,
            }
          : next(at, context),
    })
    try {
      const other = (await import(
        `${new URL('../../src/compile/reuse.ts', import.meta.url).href}?${file}`
      )) as { pageKeys: typeof pageKeys }
      assert.notEqual(key(undefined, other.pageKeys), key(), name)
    } finally {
      hook.deregister()
    }
  }
  const same = (await import(
    `${new URL('../../src/compile/reuse.ts', import.meta.url).href}?same`
  )) as { pageKeys: typeof pageKeys }
  assert.equal(key(undefined, same.pageKeys), key())
})
