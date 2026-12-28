// Which buttons are the choices of a state. The cases are those of real sites; where it cannot be told, nothing is said.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { choiceInfo, valueChoices } from '../../src/document/choices.ts'
import type { Node } from '../../src/document/types.ts'

const n = (id: string, kind: string, more: object = {}): Node =>
  ({ id, kind, name: id, slot: {}, ...more }) as Node
const sets = (id: string, pairs: [string, string][], more: object = {}) =>
  n(id, 'button', {
    props: { label: id },
    on: pairs.map(([set, to]) => ({ on: 'click', do: { set, to } })),
    ...more,
  })
const held = (name: string, values: string[], ...children: Node[]) =>
  n('h', 'column', { state: [{ name, values, initial: values[0] }], children })
const said = (root: Node) => Object.fromEntries(choiceInfo(root))
const hidden = (state: string, is: string, hide: boolean) => ({
  style: {
    base: { hidden: !hide },
    when: [{ state, is, decl: { hidden: hide } }],
  },
})

test('a pair that swaps places is not a choice', () => {
  const root = held(
    'tide',
    ['out', 'in'],
    sets('replay', [['tide', 'in']], hidden('tide', 'in', true)),
    sets('undo', [['tide', 'out']], hidden('tide', 'in', false)),
  )
  assert.deepEqual(said(root), {})
})

test('buttons that each open a panel are not choices when nothing is open at first', () => {
  const panel = (id: string) =>
    n(`${id}p`, 'column', {
      ...hidden('menu', id, false),
      children: [n(`${id}t`, 'text')],
    })
  const root = held(
    'menu',
    ['none', 'products', 'company'],
    n('bar', 'row', {
      children: [
        sets('products', [['menu', 'products']]),
        sets('company', [['menu', 'company']]),
      ],
    }),
    panel('products'),
    panel('company'),
  )
  assert.deepEqual(said(root), {})
})

test('accept and decline are not choices when the answer puts their prompt away', () => {
  const root = held(
    'ask',
    ['ask', 'yes', 'no'],
    n('prompt', 'row', {
      style: {
        when: ['yes', 'no'].map(is => ({
          state: 'ask',
          is,
          decl: { hidden: true },
        })),
      },
      children: [
        sets('accept', [['ask', 'yes']]),
        sets('decline', [['ask', 'no']]),
      ],
    }),
  )
  assert.deepEqual(said(root), {})
})

test('sizes with none chosen are choices, with one sold out and a price that changes with the size', () => {
  const root = held(
    'size',
    ['none', 's', 'm', 'l', 'xl'],
    n('row', 'row', {
      children: [
        sets('s', [['size', 's']]),
        n('m', 'button', { props: { label: 'M', disabled: true } }),
        sets('l', [['size', 'l']]),
        sets('xl', [['size', 'xl']]),
      ],
    }),
    n('price', 'text', hidden('size', 'xl', false)),
  )
  assert.deepEqual(said(root), { s: false, l: false, xl: false })
})

test('colours that also clear the size are choices of the colour', () => {
  const root = n('h', 'column', {
    state: [
      { name: 'colour', values: ['rust', 'moss'], initial: 'rust' },
      { name: 'size', values: ['none', 's'], initial: 'none' },
    ],
    children: ['rust', 'moss'].map(c =>
      sets(c, [
        ['colour', c],
        ['size', 'none'],
      ]),
    ),
  })
  assert.deepEqual(said(root), { rust: true, moss: false })
})

test('a panel for each choice, the first one open, is a choice', () => {
  const root = held(
    'mode',
    ['road', 'rail'],
    sets('road', [['mode', 'road']]),
    sets('rail', [['mode', 'rail']]),
    n('p', 'column', {
      ...hidden('mode', 'rail', false),
      children: [n('t', 'text')],
    }),
  )
  assert.deepEqual(said(root), { road: true, rail: false })
})

const puts = (id: string, to: unknown, more: object = {}, value = 'show') =>
  n(id, 'button', {
    props: { label: id },
    on: [{ on: 'click', do: { value, to } }],
    ...more,
  })
const also = (id: string, to: string, d: object) =>
  puts(id, to, {
    on: [
      { on: 'click', do: { value: 'show', to } },
      { on: 'click', do: d },
    ],
  })
const values = [
  { name: 'show', type: 'text' as const, initial: '', keep: 'view' as const },
]
const chosen = (...children: Node[]) => [
  ...valueChoices(n('r', 'row', { children }), values),
]

test('buttons side by side that set one site value to different words are its choices', () => {
  assert.deepEqual(chosen(puts('a', 'late'), puts('b', 'due')), ['a', 'b'])
  assert.deepEqual(chosen(puts('a', true), puts('b', false)), ['a', 'b'])
  // what is chosen may be asked for in the same click
  assert.deepEqual(
    chosen(also('a', 'late', { load: 'l' }), also('b', 'due', { load: 'l' })),
    ['a', 'b'],
  )
})

test('nothing is said of value buttons that are no choice', () => {
  for (const [why, ...kids] of [
    ['one alone', puts('a', 'late')],
    ['one word twice', puts('a', 'late'), puts('b', 'late')],
    ['two values', puts('a', 'late'), puts('b', 'due', {}, 'other')],
    ['numbers, as Back and Next', puts('a', 1), puts('b', 2)],
    [
      'not side by side',
      puts('a', 'late'),
      n('x', 'box', { children: [puts('b', 'due')] }),
    ],
    [
      'they lead away',
      also('a', 'late', { goTo: { page: 'p' } }),
      also('b', 'due', { goTo: { page: 'p' } }),
    ],
    [
      'they open a dialog',
      also('a', 'late', { open: 'd' }),
      also('b', 'due', { open: 'd' }),
    ],
    [
      'a state says it',
      also('a', 'late', { set: 's', to: 'x' }),
      also('b', 'due', { set: 's', to: 'y' }),
    ],
    [
      'the value hides one',
      puts('a', 'late', hidden('site.show', 'late', true)),
      puts('b', 'due'),
    ],
    [
      'each opens a panel and none is open at first',
      puts('a', 'late'),
      puts('b', 'due'),
      n('p', 'column', hidden('site.show', 'late', false)),
    ],
    [
      'the row of a live list',
      n('l', 'list', {
        live: { source: 's', load: 'view' },
        repeat: { source: 's' },
        children: [
          n('x', 'row', { children: [puts('a', 'late'), puts('b', 'due')] }),
        ],
      }),
    ],
  ] as [string, ...Node[]][])
    assert.deepEqual(chosen(...kids), [], why)
})

test('a value button that says something of itself keeps its own answer', () => {
  const b = puts('b', 'due')
  for (const more of [
    { props: { label: 'a', pressed: false } },
    {
      style: {
        when: [{ state: 'site.show', is: 'late', props: { current: true } }],
      },
    },
  ])
    assert.deepEqual(
      chosen(puts('a', 'late', more), b),
      ['b'],
      JSON.stringify(more),
    )
  // the open page is marked for good, so nothing beside it is said to be chosen
  assert.deepEqual(
    chosen(puts('a', 'late', { props: { label: 'a', current: true } }), b),
    [],
  )
})
