// Which buttons are the choices of a state. The cases are those of real sites; where it cannot be told, nothing is said.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { choiceInfo } from '../../src/document/choices.ts'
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
