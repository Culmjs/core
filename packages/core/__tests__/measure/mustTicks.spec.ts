// The boxes a visitor has to tick ("I agree"), compared page by page as they are drawn, before and after a change.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { walk, type Node, type SiteDocument } from '../../src/document/index.ts'
import { drawsData, lostTicks as compare } from '../../src/measure/mustTicks.ts'
import { plan } from '../../src/ops/plan.ts'
import type { ChangeRequest } from '../../src/ops/types.ts'
import { API_VERSION, createRegistry } from '../../src/registry/index.ts'
import { validateSite } from '../../src/validate/index.ts'
import { text, twoPages } from '../kit.ts'

const reg = createRegistry()
reg.use({
  name: 'terms',
  version: 1,
  api: [API_VERSION],
  runs: ['build'],
  trust: 'declarative',
  sources: [
    { name: 'terms', fields: { t: 'text', off: 'boolean' }, sample: [] },
  ],
} as never)
const lostTicks = (a: SiteDocument, b: SiteDocument, r = reg) =>
  compare({ doc: a }, { doc: b }, r)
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
const named = (ids: string[], label = 'I agree') =>
  `"${label}" (${ids.length > 1 ? 'ids' : 'id'} ${ids.map(i => `"${i}"`).join(', ')})`
const NOT = 'a visitor had to tick this box, and need not now.'
const lost = (...ids: string[]) => [
  `${named(ids)} on page "home": ${ids.length > 1 ? NOT.replace('this box', `these ${ids.length} boxes`) : NOT}`,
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
      `${named(['ok'])} on page "home": a visitor had to tick this box, and now a state can disable it.`,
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
      `${named(['ok'])} on page "home": a visitor had to tick this box, and now a state can disable it.`,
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
const inHead = [`${named(['ok'])} in the header: ${NOT}`]
const inEn = inHead.map(s => `${s} That is on the pages in "en".`)

test('a box of the header is compared on every page, in the language of the page', () => {
  assert.deepEqual(said(chrome(), [languages(FA, FREE)]), inEn)
  const text = { code: 'en', overrides: { ok: { props: { input: 'text' } } } }
  assert.deepEqual(said(chrome(), [languages(FA, text)]), inEn)
  // in every language, no language is named
  assert.deepEqual(
    said(chrome(), [props('ok', { required: false }, 'header')]),
    inHead,
  )
  // it was so already
  const free = chrome({ required: false })
  assert.deepEqual(said(free, [languages(FA, FREE)]), [])
  // a page that is drawn in the other language now, by its own setting or as the first one
  const lang = { op: 'setPage', page: 'home', lang: 'en' }
  assert.deepEqual(said(free, [lang]), inHead)
  assert.deepEqual(said(free, [languages(FREE, FA)]), inHead)
  const back = { op: 'setPage', page: 'about', lang: 'fa' }
  assert.deepEqual(said(free, [back]), [])
})

test('a box that one language disables for good and another by a state is told as one that need not be ticked', () => {
  const doc = chrome()
  doc.footer.children = doc.header.children
  doc.header.children = []
  const at = `${named(['ok'])} in the footer:`
  assert.deepEqual(said(doc, [props('ok', { required: false }, 'footer')]), [
    `${at} ${NOT}`,
  ])
  const after = change(doc, d => {
    walk(d.footer, n => {
      if (n.id === 'ok')
        n.style = {
          when: [{ state: 's', is: 'b', decl: {}, props: { disabled: true } }],
        } as never
    })
    d.languages = [
      { code: 'fa', overrides: { ok: { props: { required: false } } } },
      { code: 'en' },
    ] as never
  })
  assert.deepEqual(says(doc, after), [`${at} ${NOT}`])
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
    `Page "home" had ${had} a visitor must tick and has ${has} now. Not found: ${named(['ok'])}.`,
  ]
  const other = props('ok', { required: false, label: 'Hm' }, master)
  assert.deepEqual(said(doc, [make, other]), count('2 boxes', '1'))
  // the second number is of the old boxes that still have to be ticked
  assert.deepEqual(
    said(doc, [make, other, props('two', { required: false }, master)]),
    [
      `${named(['fm.two'], 'Terms')} on page "home": ${NOT}`,
      ...count('2 boxes', 'none'),
    ],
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
    count('1 box', 'none').map(s => s.replace('"ok"', '"u.ok"')),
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
    'Page "home" had 1 box a visitor must tick and has none now. Not found: "I agree" (id "ok").',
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
      'Pages "home", "about" each had 1 box a visitor must tick and has none now. Not found: "I agree" (id "ok").',
    ],
  )
})

const change = (doc: SiteDocument, fn: (d: SiteDocument) => void) => {
  const d = structuredClone(doc)
  fn(d)
  return d
}
const says = (a: SiteDocument, b: SiteDocument) =>
  lostTicks(a, b).map(x => x.message)
const none = (page: string, id = 'ok') =>
  `Page "${page}" had 1 box a visitor must tick and has none now. Not found: ${named([id])}.`

test('a box is told when the site has no field after it, or its page is gone or off', () => {
  const empty = page()
  assert.deepEqual(says(page(form('fm', [box('ok')])), empty), [none('home')])
  assert.deepEqual(
    says(
      chrome(),
      change(chrome(), d => void (d.header.children = [])),
    ),
    [
      'Pages "home", "about" each had 1 box a visitor must tick and has none now. Not found: "I agree" (id "ok").',
    ],
  )
  for (const home of [[], [form('f', [box('t', { input: 'text' })])]]) {
    const two = twoPages(home, [form('fm', [box('ok')])])
    assert.deepEqual(
      says(
        two,
        change(two, d => void d.pages.pop()),
      ),
      [none('about')],
    )
    const off = change(two, d => void (d.pages[1]!.on = false))
    assert.deepEqual(says(two, off), [none('about')])
    // off already, and on again
    assert.deepEqual(says(off, off), [])
    assert.deepEqual(says(off, two), [])
  }
  // the box of the footer is still there on the other pages
  const foot = change(chrome(), d => {
    d.footer.children = d.header.children
    d.header.children = []
  })
  assert.deepEqual(
    says(
      foot,
      change(foot, d => void d.pages.pop()),
    ),
    [],
  )
})

test('a box a person let go is told when its page goes and the box is on another page without its tick', () => {
  const free = (required: boolean, id = 'ok') =>
    form('fm', [box(id, { required }, { required: false })])
  const two = twoPages([], [free(true)])
  const gone = change(two, d => void d.pages.pop())
  assert.deepEqual(says(two, gone), [])
  for (const [id, required, want] of [
    ['ok', false, [`${named(['ok'])} on page "about": ${NOT}`]],
    ['new', false, [`${named(['new'])} on page "about": ${NOT}`]],
    ['ok', true, []],
    ['new', true, []],
  ] as const)
    assert.deepEqual(
      says(
        two,
        change(
          gone,
          d => void (d.pages[0]!.root.children = [free(required, id)]),
        ),
      ),
      want,
      `${id} ${required}`,
    )
})

test('one new box is the partner of one old box, not of two', () => {
  const two = twoPages([form('fm', [box('ok')])], [form('f2', [box('b')])])
  const after = change(two, d => {
    d.pages.pop()
    d.pages[0]!.root.children = [form('fm', [box('new')])]
  })
  assert.deepEqual(says(two, after), [none('about', 'b')])
})

/** What is said of a box when a form sends, without it, what was sent with it. */
const sent = (where: string, fm = 'fm', id = 'ok') =>
  `${named([id])} ${where}: a visitor had to tick this box to send what the form "${fm}" sends without it now.`
const AT = 'on page "home"'
const send = (id: string): Node =>
  ({
    ...{ id, kind: 'button', name: id, slot: {} },
    props: { label: 'Send' },
  }) as Node
const typed = (id: string, label = 'Name') => box(id, { label, input: 'text' })
const move = (id: string, parent: string, more: Obj = {}) =>
  op('move', { id, parent, index: 0, ...more })

test('a box that goes to another form is told while its own form is still there', () => {
  for (const free of [{}, { required: false }]) {
    const fm = form('fm', [box('ok', {}, free), typed('n')])
    const f3 = form('f3', [typed('n3')])
    const doc = page(fm, f3)
    assert.deepEqual(said(doc, [move('ok', 'f3')]), [sent(AT)])
    // it loses its tick on the way: that is said, once
    assert.deepEqual(
      said(doc, [move('ok', 'f3'), props('ok', { required: false })]),
      lost('ok'),
    )
    // under a new id
    const again = change(doc, d => {
      const [a, b] = d.pages[0]!.root.children!
      a!.children!.shift()
      b!.children!.push(box('new'))
    })
    assert.deepEqual(says(doc, again), [sent(AT, 'fm', 'new')])
    // the form goes along with its box, or away
    assert.deepEqual(
      says(
        doc,
        change(doc, d => {
          const [a, b] = d.pages[0]!.root.children!
          d.pages[0]!.root.children = [b!]
          b!.children!.push(a!.children!.shift()!)
        }),
      ),
      [],
    )
    // inside its form
    assert.deepEqual(said(doc, [move('ok', 'fm', { index: 1 })]), [])
    // to the form of another page
    const two = twoPages([fm], [f3])
    const away = change(two, d => {
      const [a, b] = d.pages.map(p => p.root.children![0]!)
      b!.children!.push(a!.children!.shift()!)
    })
    assert.deepEqual(says(two, away), [sent(AT)])
    assert.deepEqual(
      says(
        two,
        change(away, d => void d.pages[0]!.root.children!.pop()),
      ),
      [],
    )
    // the form is on the other page now, and its box is not in it
    const swapped = change(away, d => {
      d.pages[1]!.root.children!.push(d.pages[0]!.root.children!.pop()!)
    })
    assert.deepEqual(says(two, swapped), [sent(AT)])
  }
})

test('a form that held nothing but its box is still a form without it', () => {
  const two = twoPages(
    [form('fm', [box('ok'), send('s')])],
    [form('f3', [typed('n3')])],
  )
  const after = change(two, d => {
    const [a, b] = d.pages.map(p => p.root.children![0]!)
    b!.children!.push(a!.children!.shift()!)
  })
  assert.deepEqual(says(two, after), [sent(AT)])
  // the form of the header, which every page has
  const head = change(chrome(), d => {
    d.header.children![0]!.children!.push(send('s'))
  })
  const own = change(head, d => {
    const ok = d.header.children![0]!.children!.shift()!
    d.pages[0]!.root.children = [form('own', [ok])]
  })
  assert.deepEqual(says(head, own), [sent('in the header')])
})

test('a form that is joined to another or has a new id with its box is no loss, and one that is split is, for the part without it', () => {
  const fm = form('fm', [box('ok'), typed('n'), typed('m', 'Mail')])
  const doc = page(fm)
  const forms = (...list: Node[]) =>
    change(doc, d => void (d.pages[0]!.root.children = list))
  for (const [name, want, ...list] of [
    ['a new id', [], form('f1', fm.children!)],
    [
      'every id new',
      [],
      form('f1', [box('a'), typed('b'), typed('c', 'Mail')]),
    ],
    [
      'a new form with fields of its own',
      [],
      fm,
      form('f2', [typed('x'), typed('y', 'Mail')]),
    ],
    [
      'split, the old id stays with the box',
      [sent(AT, 'f2')],
      form('fm', [box('ok'), typed('n')]),
      form('f2', [typed('m', 'Mail')]),
    ],
    [
      'split in two new forms',
      [sent(AT, 'f1')],
      form('f1', [typed('m', 'Mail')]),
      form('f2', [box('ok'), typed('n')]),
    ],
    [
      'split, each with a box',
      [],
      form('f1', [box('k'), typed('m', 'Mail')]),
      form('f2', [box('ok'), typed('n')]),
    ],
  ] as [string, string[], ...Node[]][])
    assert.deepEqual(says(doc, forms(...list)), want, name)
  // two forms are one, with both boxes
  const two = forms(fm, form('f2', [box('b'), typed('n2')]))
  const one = forms(form('fm', [...fm.children!, box('b'), typed('n2')]))
  assert.deepEqual(says(two, one), [])
  assert.deepEqual(
    said(doc, [op('makeComponent', { id: 'fm', component: 'c', name: 'C' })]),
    [],
  )
  // the form has a new id, and its box is in another one
  const other = form('f3', [typed('n3')])
  assert.deepEqual(
    says(
      forms(fm, other),
      forms(
        form('f1', [typed('n'), typed('m', 'Mail')]),
        form('f3', [box('ok'), typed('n3')]),
      ),
    ),
    [sent(AT, 'f1')],
  )
  // two forms that ask the same: the first is still the first
  const same = forms(form('a', [box('ok'), typed('n')]), other)
  const fresh = (...box1: Node[][]) =>
    forms(
      form('x', [...box1[0]!, typed('p')]),
      form('y', [...box1[1]!, typed('q')]),
    )
  assert.deepEqual(says(same, fresh([box('k')], [])), [])
  assert.deepEqual(says(same, fresh([], [box('k')])), [sent(AT, 'x', 'k')])
})

test('a box that stays while the fields of its form go to another one is told', () => {
  for (const free of [{}, { required: false }]) {
    const doc = page(
      form('fm', [
        text('t', 'Sign up'),
        box('ok', {}, free),
        typed('n'),
        send('s'),
      ]),
    )
    const add = op('add', {
      parent: 'homeroot',
      index: 0,
      node: form('nf', [send('s2')]),
    })
    const ops = [add, move('n', 'nf'), move('s', 'nf')]
    assert.deepEqual(said(doc, ops), [sent(AT, 'nf')])
    // the button stays, or goes in a write of its own: the field is what is sent
    assert.deepEqual(said(doc, ops.slice(0, 2)), [sent(AT, 'nf')])
    assert.deepEqual(said(doc, [add, move('s', 'nf')]), [])
    assert.deepEqual(said(doc, [...ops, move('ok', 'nf')]), [])
  }
})

test('a form of another page is looked at with its own box, and a new field there counts whatever it stands for', () => {
  const two = twoPages(
    [form('fm', [box('ok'), typed('n'), typed('m', 'Mail')])],
    [form('f3', [box('b'), typed('n3')])],
  )
  const over = (d: SiteDocument) => {
    const [a, b] = d.pages.map(p => p.root.children![0]!)
    b!.children!.push(a!.children!.pop()!)
  }
  assert.deepEqual(says(two, change(two, over)), [])
  const bare = change(two, d => {
    d.pages[1]!.root.children![0]!.children!.shift()
  })
  assert.deepEqual(says(bare, change(bare, over)), [sent(AT, 'f3')])
  // a released box goes with its page while a field elsewhere is written anew
  const free = change(two, d => {
    d.pages[1]!.root.children![0]!.children![0]!.required = false
  })
  const gone = change(free, d => {
    d.pages.pop()
    d.pages[0]!.root.children![0]!.children![1] = typed('n9')
  })
  assert.deepEqual(says(free, gone), [none('about', 'b')])
})

test('two forms with a box of the same words each keep their own', () => {
  const doc = page(
    form('fm', [box('ok'), typed('n')]),
    form('f3', [box('b'), typed('n3')]),
  )
  const without = change(
    doc,
    d => void d.pages[0]!.root.children![0]!.children!.shift(),
  )
  assert.deepEqual(says(doc, without), [
    `Page "home" had 2 boxes a visitor must tick and has 1 now. Not found: ${named(['ok'])}.`,
  ])
  assert.deepEqual(said(doc, [move('ok', 'f3')]), [sent(AT)])
  // each has one still
  assert.deepEqual(said(doc, [move('ok', 'f3'), move('b', 'fm')]), [])
  const add = op('add', { parent: 'fm', index: 0, node: box('new') })
  assert.deepEqual(said(doc, [move('ok', 'f3'), add]), [])
  // one of two in a form is not the other
  const both = page(
    form('fm', [box('ok'), box('c'), typed('n')]),
    form('f3', [typed('n3')]),
  )
  assert.deepEqual(said(both, [move('ok', 'f3')]), [sent(AT)])
  // new ids, the second without its box
  const again = change(doc, d => {
    d.pages[0]!.root.children = [
      form('x', [typed('p')]),
      form('y', [box('k'), typed('q')]),
    ]
  })
  assert.deepEqual(says(doc, again), [
    `Page "home" had 2 boxes a visitor must tick and has 1 now. Not found: ${named(['ok'])}.`,
  ])
})

test('a box that leaves a form of the header, the footer, a piece or a row is told once', () => {
  const pair = () => [
    form('fm', [box('ok'), typed('n')]),
    form('f3', [typed('n3')]),
  ]
  const over = (root: Node) => {
    const [a, b] = root.children!
    b!.children!.push(a!.children!.shift()!)
  }
  for (const part of ['header', 'footer'] as const) {
    const doc = change(chrome(), d => {
      d.header.children = []
      d[part].children = pair()
    })
    assert.deepEqual(
      says(
        doc,
        change(doc, d => over(d[part])),
      ),
      [sent(`in the ${part}`)],
    )
    // into a page, and the form of the header stays
    assert.deepEqual(
      says(
        doc,
        change(doc, d => {
          const ok = d[part].children![0]!.children!.shift()!
          d.pages[0]!.root.children = [form('own', [ok])]
        }),
      ),
      [sent(`in the ${part}`)],
    )
  }
  const root: Node = {
    ...{ id: 'cr', kind: 'column', name: 'cr', slot: {} },
    children: pair(),
  }
  const used: SiteDocument = {
    ...twoPages([use('u', 'ask')], [use('v', 'ask')]),
    components: [piece('ask', root)],
  }
  assert.deepEqual(
    says(
      used,
      change(used, d => over(d.components[0]!.root)),
    ),
    [
      `${named(['u.ok', 'v.ok'])} on pages "home", "about": a visitor had to tick these 2 boxes to send what the forms "u.fm", "v.fm" send without them now.`,
    ],
  )
  const rows = page({
    ...{ id: 'ls', kind: 'list', name: 'ls', slot: {} },
    repeat: { source: 'terms', max: 9 },
    children: [root],
  } as Node)
  const at = (doc: SiteDocument) => ({
    doc,
    data: { rows: { terms: [{ t: 'a' }, { t: 'b' }] } },
  })
  const after = change(rows, d =>
    over(d.pages[0]!.root.children![0]!.children![0]!),
  )
  const [one, ...rest] = compare(at(rows), at(after), reg)
  assert.deepEqual(rest, [])
  assert.match(one!.message, /to send what the form "fm" sends without/)
  // rows in another order: each form is one of the list
  const some = change(rows, d => {
    const ok = d.pages[0]!.root.children![0]!.children![0]!.children![0]!
    Object.assign(ok.children![0]!, { showIf: { from: 'item', field: 'off' } })
  })
  const flags = (...list: boolean[]) => ({
    doc: some,
    data: { rows: { terms: list.map(off => ({ t: 'a', off })) } },
  })
  assert.deepEqual(compare(flags(true, false), flags(false, true), reg), [])
})

test('the label is a text of the site: cut, on one line, and never the end of its quotes', () => {
  const told = (label: unknown) => {
    const a = page(form('fm', [box('ok', { label })]))
    return says(
      a,
      change(
        a,
        d =>
          void (d.pages[0]!.root.children![0]!.children![0]!.props!.required = false),
      ),
    )
  }
  const end = ` (id "ok") on page "home": ${NOT}`
  assert.deepEqual(told('I "agree".\n\nAll is \u201cwell\u201d'), [
    `"I 'agree'. All is 'well'"${end}`,
  ])
  assert.deepEqual(told('a\u202eb'), [`"a\\u{202e}b"${end}`])
  const [long] = told('word '.repeat(50))
  assert.equal(long, `"${'word '.repeat(7)}word…"${end}`)
  assert.deepEqual(told(' '), [`A box without a label${end}`])
})

test('many boxes are first told as one number with their pages', () => {
  const boxes = (at: string, required = true) =>
    Array.from({ length: 5 }, (_, i) =>
      box(`${at}${i}`, { required, label: `${at} ${i}` }),
    )
  const site = (required: boolean) =>
    twoPages(
      [form('f', boxes('a', required))],
      [form('g', boxes('b', required))],
    )
  const said = says(site(true), site(false))
  assert.equal(said.length, 11)
  assert.equal(
    said[0],
    '10 boxes a visitor had to tick need no tick now or are gone, on these pages: "home", "about".',
  )
})

test('with the data of both moments, a box that a row or a value no longer draws is told', () => {
  type Rows = Record<string, unknown>[]
  const at = (doc: SiteDocument, rows: Rows, values = {}) => ({
    doc,
    data: { rows: { terms: rows }, values },
  })
  const said = (doc: SiteDocument, a: Rows, b: Rows, after = doc) =>
    compare(at(doc, a), at(after, b), reg).map(x => x.message)
  const list = (...children: Node[]): Node => ({
    id: 'ls',
    kind: 'list',
    name: 'ls',
    slot: {},
    repeat: { source: 'terms', max: 9 },
    children: children.map(c => col('one', c)),
  })
  const col = (id: string, ...children: Node[]): Node => ({
    id,
    kind: 'column',
    name: id,
    slot: {},
    children,
  })
  const [A, B] = [{ t: 'a' }, { t: 'b' }]
  const rows = page(form('fm', [col('in', list(box('ok')))]))
  assert.deepEqual(validateSite(rows, reg), [])
  assert.deepEqual(said(rows, [A, B], [A, B]), [])
  assert.deepEqual(said(rows, [A], [A, B]), [])
  assert.deepEqual(said(rows, [], [A]), [])
  const count = (had: string, has: string) => [
    `Page "home" had ${had} a visitor must tick and has ${has} now. Not found: ${named(['ok'])}.`,
  ]
  assert.deepEqual(said(rows, [A, B, A], [A, B]), count('3 boxes', '2'))
  assert.deepEqual(said(rows, [A], []), count('1 box', 'none'))
  // the document changes: with rows, and with none today
  const free = change(rows, d => {
    walk(d.pages[0]!.root, n => {
      if (n.id === 'ok') n.props!.required = false
    })
  })
  assert.deepEqual(said(rows, [], [], free), lost('ok'))
  assert.deepEqual(said(rows, [A, B], [A, B], free), [
    `${named(['ok'])} on page "home": ${NOT.replace('this box', 'these 2 boxes')}`,
  ])
  // a row draws a box or leaves it out: it cannot disable one, or say that it need not be ticked
  const when = [
    { state: 'item.off', is: true, decl: {}, props: { disabled: true } },
  ]
  const from = { from: 'item', field: 'off' }
  for (const more of [
    { style: { when } },
    { bind: { disabled: from } },
    { bind: { required: from } },
  ])
    assert.equal(
      validateSite(
        page(form('fm', [col('in', list(box('ok', {}, more as never)))])),
        reg,
      ).length,
      1,
    )
  // a condition on a field of the list's row
  const inRow = page(
    list({
      ...form('fm', [box('ok')]),
      showIf: { from: 'item', field: 'off' },
    } as Node),
  )
  assert.deepEqual(validateSite(inRow, reg), [])
  const [yes, not] = [
    { t: 'a', off: true },
    { t: 'b', off: false },
  ]
  assert.deepEqual(said(inRow, [yes, yes], [yes, not]), count('2 boxes', '1'))
  assert.deepEqual(
    said(inRow, [yes, yes], [not, not]),
    count('2 boxes', 'none'),
  )
  assert.deepEqual(said(inRow, [yes, not], [yes, not]), [])
  assert.deepEqual(said(inRow, [not, not], [yes, not]), [])
  // a condition on a value of the site
  const shown = page({
    ...form('fm', [box('ok')]),
    showIf: { from: 'site', field: 'open' },
  } as Node)
  assert.deepEqual(
    compare(
      at(shown, [], { open: true }),
      at(shown, [], { open: false }),
      reg,
    ).map(x => x.message),
    [none('home')],
  )
  // a page for each row
  const each = change(twoPages([], [form('fm', [box('ok')])]), d => {
    Object.assign(d.pages[1]!, {
      each: 'terms',
      slug: '/t/{t}',
      title: '{t}',
      inMenu: false,
    })
  })
  assert.deepEqual(validateSite(each, reg), [])
  assert.deepEqual(said(each, [A, B], [A, B]), [])
  assert.deepEqual(said(each, [A], [A, B]), [])
  assert.deepEqual(said(each, [], [A]), [])
  assert.deepEqual(said(each, [A, B], [A]), [
    `Page "about" had 2 boxes a visitor must tick and has 1 now. Not found: ${named(['ok'])}.`,
  ])
  assert.deepEqual(said(each, [A], []), [none('about')])
  // what its blocks read of that row
  const some = change(each, d => {
    Object.assign(d.pages[1]!.root.children![0]!, {
      showIf: { from: 'item', field: 'off' },
    })
  })
  assert.deepEqual(
    said(some, [{ t: 'a', off: true }], [{ t: 'a', off: false }]),
    [none('about')],
  )
  // a page is the one at its address, wherever its row stands
  const [on, no] = [true, false].map(off => (t: string) => ({ t, off }))
  assert.deepEqual(said(some, [on!('d')], [on!('c'), no!('d')]), [
    none('about'),
  ])
  assert.deepEqual(
    said(some, [on!('d'), no!('e')], [no!('e'), no!('f'), on!('d')]),
    [],
  )
  // two rows with one address do not hide each other
  assert.deepEqual(said(some, [on!('d')], [no!('d'), on!('d')]), [
    `Page "about" had 1 box a visitor must tick and has none now. Not found: ${named(['ok'])}.`,
  ])
  assert.deepEqual(said(some, [on!('d'), on!('d')], [on!('d')]), [
    `Page "about" had 2 boxes a visitor must tick and has 1 now. Not found: ${named(['ok'])}.`,
  ])
  // only a site with a box, and only what a row or a value draws, needs the data
  assert.equal(drawsData(some, []), true)
  assert.equal(drawsData(shown, []), true)
  const plain = page(form('fm', [box('ok')]))
  assert.equal(drawsData(plain, plain), false)
  assert.equal(drawsData(page(), rows), false)
  // the write puts the box in a list
  assert.equal(drawsData(plain, rows), true)
  assert.deepEqual(said(plain, [], [], rows), [none('home')])
})
