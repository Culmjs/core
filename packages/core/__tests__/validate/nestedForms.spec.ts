// HTML has no form in a form: the inner end tag ends the outer form, and what stood after it is sent by neither.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Node, SiteDocument } from '../../src/document/index.ts'
import { createRegistry } from '../../src/registry/index.ts'
import { validateSite } from '../../src/validate/index.ts'
import { twoPages } from '../kit.ts'

const reg = createRegistry()
const node = (
  id: string,
  kind: string,
  children?: Node[],
  more: object = {},
): Node =>
  ({
    id,
    kind,
    name: id,
    slot: {},
    ...(children && { children }),
    ...more,
  }) as Node
const form = (id: string, ...children: Node[]) =>
  node(id, 'form', [
    node(`${id}t`, 'field', undefined, {
      props: { label: 'Name', input: 'text', name: 'name' },
    }),
    ...children,
  ])
const col = (id: string, ...children: Node[]) => node(id, 'column', children)
const use = (id: string, component: string, children?: Node[], more = {}) =>
  node(id, 'instance', children, { component, ...more })
type Piece = SiteDocument['components'][number]
const piece = (id: string, root: Node, props: object[] = [], variants = []) =>
  ({ id, name: id, props, variants, root }) as Piece
const hole = (part: string, more: object = {}) => ({
  ...{ key: 'body', label: 'Body', type: 'slot', part },
  ...more,
})
const site = (page: Node[], ...components: Piece[]): SiteDocument => ({
  ...twoPages(page, []),
  components,
})
const said = (doc: SiteDocument) =>
  validateSite(doc, reg).map(p => [p.code, p.nodeId, p.path, p.message])
const refused = (id: string, inner: string, outer: string, how: string) => [
  [
    'INVALID_NODE',
    id,
    'kind',
    `A form cannot hold a form: ${inner} is inside ${outer}. Move "${id}" ${how}.`,
  ],
]
const FM = 'the form "fm"'
const OUT = 'outside the form'

const card = piece('card', col('cr', form('g')))
const shell = piece('shell', col('sr', col('in')), [hole('in')])
const wrap = piece('wrap', col('wr', form('w', col('in'))), [hole('in')])

test('a form anywhere under a form is refused, not only right under it', () => {
  assert.deepEqual(
    said(site([form('fm', col('c', form('g')))])),
    refused('g', 'the form "g"', FM, OUT),
  )
  assert.deepEqual(said(site([form('fm'), col('c', form('g'))])), [])
  for (const at of ['header', 'footer'] as const) {
    const doc = site([])
    doc[at].children = [form('fm', col('c', form('g')))]
    assert.deepEqual(said(doc), refused('g', 'the form "g"', FM, OUT), at)
  }
})

test('a form that a piece brings into a form is refused at the use, with the piece named', () => {
  const inCard = 'the form "g" of the piece "card"'
  assert.deepEqual(
    said(site([form('fm', use('u', 'card'))], card)),
    refused('u', inCard, FM, OUT),
  )
  assert.deepEqual(
    said(site([form('fm', col('c', use('u', 'card')))], card)),
    refused('u', inCard, FM, OUT),
  )
  // the top block of the piece is the form
  assert.deepEqual(
    said(
      site([form('fm', col('c', use('u', 'top')))], piece('top', form('g'))),
    ),
    refused('u', 'the form "g" of the piece "top"', FM, OUT),
  )
  // a piece in a piece
  const outer = piece('outer', col('or', use('i', 'card')))
  assert.deepEqual(
    said(site([form('fm', use('u', 'outer'))], outer, card)),
    refused(
      'u',
      'the form "g" of the piece "card", which the piece "outer" uses,',
      FM,
      OUT,
    ),
  )
  // in a piece itself: told once, whoever uses it
  const both = piece('both', col('br', form('fm', use('i', 'card'))))
  assert.deepEqual(
    said(site([use('u', 'both'), use('v', 'both')], both, card)),
    refused('i', inCard, 'the form "fm"', OUT),
  )
  // a piece that nothing uses, too
  assert.deepEqual(
    said(site([], both, card)),
    refused('i', inCard, 'the form "fm"', OUT),
  )
  // beside a form, or many times
  assert.deepEqual(
    said(site([form('fm'), use('u', 'card'), use('v', 'outer')], outer, card)),
    [],
  )
})

test('what is given to a slot is where the piece draws it', () => {
  // the slot of a use inside a form
  assert.deepEqual(
    said(site([form('fm', use('u', 'shell', [form('g')]))], shell)),
    refused('g', 'the form "g"', FM, OUT),
  )
  // the piece has the slot in a form of its own
  const w = 'the form "w" of the piece "wrap"'
  assert.deepEqual(
    said(site([use('u', 'wrap', [form('g')])], wrap)),
    refused('g', 'the form "g"', w, 'out of "u"'),
  )
  assert.deepEqual(
    said(site([use('u', 'wrap', [col('c', use('x', 'card'))])], wrap, card)),
    refused('x', 'the form "g" of the piece "card"', w, 'out of "u"'),
  )
  assert.deepEqual(said(site([use('u', 'shell', [form('g')])], shell)), [])
  // a slot handed on to a piece inside, which has it in a form
  const on = piece('on', col('hr', use('i', 'wrap')), [
    { key: 'text', label: 'Text', type: 'slot', part: 'i', setting: 'body' },
  ])
  assert.deepEqual(
    said(site([use('u', 'on', [form('g')])], on, wrap)),
    refused('g', 'the form "g"', w, 'out of "u"'),
  )
  // and handed on twice
  const far = piece('far', col('ar', use('j', 'on')), [
    { key: 'main', label: 'Main', type: 'slot', part: 'j', setting: 'text' },
  ])
  assert.deepEqual(
    said(site([use('u', 'far', [form('g')])], far, on, wrap)),
    refused('g', 'the form "g"', w, 'out of "u"'),
  )
  // a piece that gives a use inside a form of its own
  const gives = piece('gives', col('vr', use('i', 'shell', [form('g')])))
  assert.deepEqual(
    said(site([form('fm', use('u', 'gives'))], gives, shell)),
    refused('u', 'the form "g" of the piece "gives"', FM, OUT),
  )
  // of two slots, the one the child names
  const two = piece('two', col('tr', form('w', col('a')), col('b')), [
    hole('a', { key: 'one' }),
    hole('b', { key: 'other' }),
  ])
  const into = (key: string) => {
    const g = form('g')
    g.slot = { into: key } as never
    return said(site([use('u', 'two', [g])], two))
  }
  assert.deepEqual(into('other'), [])
  assert.deepEqual(
    into('one'),
    refused(
      'g',
      'the form "g"',
      'the form "w" of the piece "two"',
      'out of "u"',
    ),
  )
})

test('a look or an override does not hide a form from the rule', () => {
  const looks = piece(
    'looks',
    col('cr', form('g')),
    [{ key: 'look', label: 'Look', type: 'choice', options: ['a', 'b'] }],
    [
      { when: { look: 'b' }, patch: { cr: { props: { as: 'section' } } } },
    ] as never,
  )
  for (const more of [
    { set: { look: 'b' } },
    { overrides: { cr: { props: { as: 'section' } } } },
  ])
    assert.deepEqual(
      said(site([form('fm', use('u', 'looks', undefined, more))], looks)),
      refused('u', 'the form "g" of the piece "looks"', FM, OUT),
    )
})

test('the refusal of a form right in a form names that form, and the piece that is one', () => {
  const holds =
    'A form cannot hold a form. It holds "field", "button", "text", "free", "row", "column", "grid", "box".'
  const top = piece('top', form('g'))
  const open = piece('open', form('w'), [hole('w')])
  for (const [doc, id, end] of [
    [site([form('fm', form('g'))]), 'g', 'Move it outside the form "fm".'],
    [
      site([form('fm', use('u', 'top'))], top),
      'u',
      'The piece "top" is a form. Move it outside the form "fm".',
    ],
    [
      site([use('u', 'open', [form('g')])], open),
      'g',
      'Move it outside the form "w" of the piece "open".',
    ],
  ] as const)
    assert.deepEqual(said(doc), [
      ['INVALID_NODE', id, 'kind', `${holds} ${end}`],
    ])
})
