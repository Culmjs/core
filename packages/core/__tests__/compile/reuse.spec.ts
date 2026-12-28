import assert from 'node:assert/strict'
import test from 'node:test'
import { validateOnce } from '../../src/ops/projection.ts'
import {
  compileSite,
  type Data,
  type KeptPage,
  type Node,
  type SiteDocument,
} from '../../src/index.ts'
import { itemsRegistry, node, siteWith, text } from '../kit.ts'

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
