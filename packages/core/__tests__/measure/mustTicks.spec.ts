// The boxes a visitor has to tick ("I agree"), compared page by page as they are drawn, before and after a change.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Node, SiteDocument } from '../../src/document/index.ts'
import { lostTicks } from '../../src/measure/mustTicks.ts'
import { plan } from '../../src/ops/plan.ts'
import type { ChangeRequest } from '../../src/ops/types.ts'
import { createRegistry } from '../../src/registry/index.ts'
import { validateSite } from '../../src/validate/index.ts'
import { text, twoPages } from '../kit.ts'

const reg = createRegistry()
type Obj = Record<string, unknown>
const box = (id: string, props: Obj = {}, more: Partial<Node> = {}): Node => ({
  id,
  kind: 'field',
  name: id,
  slot: {},
  props: {
    label: 'I agree',
    name: 'subject',
    post: id,
    input: 'checkbox',
    required: true,
    ...props,
  },
  ...more,
})
const form = (
  id: string,
  children: Node[],
  more: Partial<Node> = {},
): Node => ({
  id,
  kind: 'form',
  name: id,
  slot: {},
  children,
  ...more,
})
const use = (
  id: string,
  component: string,
  more: Partial<Node> = {},
): Node => ({
  id,
  kind: 'instance',
  name: id,
  slot: {},
  component,
  ...more,
})
const piece = (
  id: string,
  root: Node,
  variants: unknown[] = [],
  props: unknown[] = [],
) =>
  ({
    id,
    name: id,
    props,
    variants,
    root,
  }) as SiteDocument['components'][number]
const HOME = { page: 'home' }
const op = (name: string, more: Obj): Obj => ({ op: name, tree: HOME, ...more })
const props = (id: string, p: Obj, tree: unknown = HOME) =>
  op('setProps', { id, props: p, tree })

/** What the comparison says of a change that the site takes. */
function said(doc: SiteDocument, ops: Obj[]): string[] {
  assert.deepEqual(validateSite(doc, reg), [])
  const r = plan(doc, reg, {
    site: 's',
    baseRevision: 0,
    key: 'k',
    ops,
  } as unknown as ChangeRequest)
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return lostTicks(doc, r.doc, reg).map(x => x.message)
}
const lost = (...ids: string[]) => [
  `${ids.map(i => `"${i}"`).join(', ')}: ${ids.length > 1 ? 'Each' : 'It'} was a box a visitor had to tick, and the new one is not.`,
]
const page = (...children: Node[]) => twoPages(children, [text('a1', 'About')])

test('a box is told when it is made optional, another field or disabled, or its form is not checked', () => {
  const doc = page(form('fm', [box('ok'), box('sw', { input: 'switch' })]))
  assert.deepEqual(said(doc, [props('ok', { required: false })]), lost('ok'))
  assert.deepEqual(said(doc, [props('ok', { input: 'text' })]), lost('ok'))
  assert.deepEqual(said(doc, [props('ok', { disabled: true })]), lost('ok'))
  assert.deepEqual(said(doc, [props('sw', { required: false })]), lost('sw'))
  assert.deepEqual(
    said(doc, [props('fm', { validate: 'server' })]),
    lost('ok', 'sw'),
  )
  // a page that is off is compared too, since it can come back
  const off = structuredClone(doc)
  off.pages[0]!.on = false
  assert.deepEqual(said(off, [props('ok', { required: false })]), lost('ok'))
  // it still has to be ticked
  assert.deepEqual(said(doc, [props('ok', { input: 'switch' })]), [])
  assert.deepEqual(said(doc, [props('ok', { label: 'Yes' })]), [])
  // it never had to be
  const free = page(
    form('fm', [box('ok', { required: false }), box('t', { input: 'text' })]),
  )
  for (const id of ['ok', 't'])
    assert.deepEqual(
      said(free, [props(id, { required: false, disabled: true })]),
      [],
    )
  const server = page(
    form('fm', [box('ok')], { props: { validate: 'server' } }),
  )
  assert.deepEqual(said(server, [props('ok', { required: false })]), [])
})

test('a box that a state can disable from now on is told in its own words', () => {
  const root = (more: Partial<Node>): SiteDocument => {
    const doc = page(form('fm', [box('ok', {}, more)]))
    doc.pages[0]!.root.state = [
      { name: 'step', values: ['a', 'b'], initial: 'a' },
    ] as never
    return doc
  }
  const when = [{ state: 'step', is: 'b', decl: {}, props: { disabled: true } }]
  const off = root({ style: { when } as never })
  assert.deepEqual(validateSite(off, reg), [])
  assert.deepEqual(
    lostTicks(root({}), off, reg).map(x => x.message),
    [
      '"ok": It was a box a visitor had to tick, and now a state can disable it.',
    ],
  )
  assert.deepEqual(said(off, [props('ok', { required: false })]), lost('ok'))
  assert.deepEqual(lostTicks(off, root({}), reg), [])
  // grey until a state enables it: it has to be ticked then
  const on = [{ ...when[0]!, props: { disabled: false } }]
  const grey = root({ style: { when: on } as never })
  grey.pages[0]!.root.children![0]!.children![0]!.props!.disabled = true
  assert.deepEqual(validateSite(grey, reg), [])
  assert.deepEqual(said(grey, [props('ok', { required: false })]), lost('ok'))
  const shut = structuredClone(grey)
  delete shut.pages[0]!.root.children![0]!.children![0]!.style
  assert.deepEqual(
    lostTicks(grey, shut, reg).map(x => x.message),
    lost('ok'),
  )
  assert.deepEqual(
    lostTicks(root({}), grey, reg).map(x => x.message),
    [
      '"ok": It was a box a visitor had to tick, and now a state can disable it.',
    ],
  )
})

test('a box in a piece is told where it is drawn: by its own setting, an override, a look, a piece in a piece, or another look', () => {
  const root = form('cr', [box('ok')])
  const look = {
    when: { tone: 'soft' },
    patch: { ok: { props: { required: false } } },
  }
  const tone = {
    key: 'tone',
    label: 'Tone',
    type: 'choice',
    options: ['hard', 'soft'],
  }
  const doc: SiteDocument = {
    ...page(use('u', 'ask'), use('w', 'wrap')),
    components: [
      piece('ask', root, [look], [tone]),
      piece('wrap', {
        id: 'wr',
        kind: 'column',
        name: 'wr',
        slot: {},
        children: [use('in', 'ask')],
      }),
    ],
  }
  const no = { props: { required: false } }
  const set = (id: string, more: Obj) => op('setInstance', { id, ...more })
  assert.deepEqual(
    said(doc, [props('ok', { required: false }, { component: 'ask' })]),
    lost('u.ok', 'w.in.ok'),
  )
  assert.deepEqual(
    said(doc, [set('u', { overrides: { ok: no } })]),
    lost('u.ok'),
  )
  assert.deepEqual(
    said(doc, [set('u', { set: { tone: 'soft' } })]),
    lost('u.ok'),
  )
  assert.deepEqual(
    said(doc, [set('w', { overrides: { 'in.ok': no } })]),
    lost('w.in.ok'),
  )
  for (const node of [
    { kind: 'instance', component: 'ask', overrides: { ok: no } },
    { kind: 'instance', component: 'ask', set: { tone: 'soft' } },
  ])
    assert.deepEqual(
      said(doc, [op('replace', { id: 'u', node })]),
      lost('u.ok'),
    )
  assert.deepEqual(said(doc, [set('u', { set: { tone: 'hard' } })]), [])
})

/** Two languages, a page in each, and a form in the header that `en` may change. */
const chrome = (en?: Obj): SiteDocument => {
  const doc = page()
  doc.languages = [
    { code: 'fa' },
    { code: 'en', ...(en && { overrides: { ok: { props: en } } }) },
  ] as SiteDocument['languages']
  doc.pages[1]!.lang = 'en'
  doc.header.children = [form('fm', [box('ok')])]
  return doc
}
const languages = (...list: Obj[]) => ({ op: 'setSite', languages: list })
const FA = { code: 'fa' }
const FREE = { code: 'en', overrides: { ok: { props: { required: false } } } }
const inEn = lost('ok').map(s => `${s} That is on the pages in "en".`)

test('a box of the header is compared on every page, in the language of the page', () => {
  assert.deepEqual(said(chrome(), [languages(FA, FREE)]), inEn)
  const text = { code: 'en', overrides: { ok: { props: { input: 'text' } } } }
  assert.deepEqual(said(chrome(), [languages(FA, text)]), inEn)
  // in every language, no language is named
  assert.deepEqual(
    said(chrome(), [props('ok', { required: false }, 'header')]),
    lost('ok'),
  )
  // it was so already
  const free = chrome({ required: false })
  assert.deepEqual(said(free, [languages(FA, FREE)]), [])
  // a page that is drawn in the other language now, by its own setting or as the first one
  const lang = { op: 'setPage', page: 'home', lang: 'en' }
  assert.deepEqual(said(free, [lang]), lost('ok'))
  assert.deepEqual(said(free, [languages(FREE, FA)]), lost('ok'))
  const back = { op: 'setPage', page: 'about', lang: 'fa' }
  assert.deepEqual(said(free, [back]), [])
})

test('the first page in a language is compared with the header as it is written', () => {
  const alone = chrome({ required: false })
  delete alone.pages[1]!.lang
  const add = (page: string) => ({
    op: 'addPage',
    page,
    title: 'T',
    slug: `/${page}`,
    lang: 'en',
  })
  assert.deepEqual(said(alone, [add('p')]), inEn)
  // with a page in that language there already, it was told
  assert.deepEqual(said(chrome({ required: false }), [add('p')]), [])
})

test('a box under another id is found by its label and name, and counted when it is not', () => {
  const doc = page(form('fm', [box('ok'), box('two', { label: 'Terms' })]))
  const make = op('makeComponent', { id: 'fm', component: 'ask', name: 'Ask' })
  const master = { component: 'ask' }
  assert.deepEqual(said(doc, [make]), [])
  assert.deepEqual(
    said(doc, [make, props('ok', { required: false }, master)]),
    lost('fm.ok'),
  )
  const count = (had: string, has: string) => [
    `Page "home" had ${had} a visitor must tick and has ${has} now.`,
  ]
  const other = props('ok', { required: false, label: 'Hm' }, master)
  assert.deepEqual(said(doc, [make, other]), count('2 boxes', '1'))
  // the second number is of the old boxes that still have to be ticked
  assert.deepEqual(
    said(doc, [make, other, props('two', { required: false }, master)]),
    [...lost('fm.two'), ...count('2 boxes', 'none')],
  )
  // one that has to be ticked beside it does not make up for it
  const more = {
    op: 'add',
    tree: HOME,
    parent: 'homeroot',
    index: 0,
    node: form('f2', [box('new', { label: 'News' })]),
  }
  assert.deepEqual(said(doc, [make, other, more]), count('2 boxes', '1'))
  // detach gives new ids
  const used: SiteDocument = {
    ...page(use('u', 'ask')),
    components: [piece('ask', form('cr', [box('ok')]))],
  }
  const detach = op('detach', { id: 'u' })
  const r = plan(used, reg, {
    site: 's',
    baseRevision: 0,
    key: 'k',
    ops: [detach],
  } as unknown as ChangeRequest)
  assert.ok(r.ok)
  const id = r.doc.pages[0]!.root.children![0]!.children![0]!.id
  assert.notEqual(id, 'u.ok')
  assert.deepEqual(said(used, [detach]), [])
  assert.deepEqual(
    said(used, [detach, props(id, { required: false })]),
    lost(id),
  )
  assert.deepEqual(
    said(used, [detach, props(id, { required: false, label: 'Hm' })]),
    count('1 box', 'none'),
  )
})

test('a box a person let go is not told when it is taken away, unless a new field is there', () => {
  const doc = page(
    form('fm', [
      box('ok', {}, { required: false }),
      box('t', { label: 'Name', input: 'text' }),
    ]),
  )
  const remove = op('remove', { id: 'ok' })
  assert.deepEqual(said(doc, [remove]), [])
  const add = op('add', {
    parent: 'fm',
    index: 0,
    node: box('new', { label: 'News', required: false }),
  })
  assert.deepEqual(said(doc, [remove, add]), [
    'Page "home" had 1 box a visitor must tick and has none now.',
  ])
})

test('a box that went to another page is the same box, and a count is one sentence for many pages', () => {
  const doc = page(form('fm', [box('ok')]))
  const moved = structuredClone(doc)
  moved.pages[1]!.root.children!.push(moved.pages[0]!.root.children!.pop()!)
  assert.deepEqual(lostTicks(doc, moved, reg), [])
  const head = chrome()
  const other = structuredClone(head)
  other.header.children = [
    form('fm', [box('zz', { label: 'Hm', required: false })]),
  ]
  assert.deepEqual(
    lostTicks(head, other, reg).map(x => x.message),
    [
      'Pages "home", "about" each had 1 box a visitor must tick and has none now.',
    ],
  )
})
