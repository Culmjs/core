import assert from 'node:assert/strict'
import { hiddenByRow } from '../../src/document/visibility.ts'
import test from 'node:test'
import { plan, type Node } from '../../src/index.ts'
import { node, siteWith } from '../kit.ts'
import { item, page, problems, registry, said, trains } from '../rowsKit.ts'

const DELAYED = {
  state: 'item.status',
  is: 'Delayed',
  decl: { bg: '#ffeeee' as const },
}
const NONE = { state: 'item.seats', is: 0, decl: { opacity: 0.5 } }
const dressed = (when: unknown[]): Partial<Node> => ({
  style: { base: { bg: '#ffffff' }, when: when as never },
})
const openTags = (html: string, cls: RegExp) =>
  [...html.matchAll(/<li [^>]*>/g)].map(m => m[0]).filter(t => cls.test(t))

test('a row is dressed by its data: the layers that hold are listed on it, and every row shares one class', () => {
  const { html, css } = page([
    trains([said('t', 'to')], dressed([DELAYED, NONE])),
  ])
  const rows = openTags(html, /./)
  assert.deepEqual(
    rows.map(r => /data-row="([^"]*)"/.exec(r)?.[1]),
    ['0 1', undefined, undefined],
  )
  assert.equal(new Set(rows.map(r => /class="([^"]*)"/.exec(r)![1])).size, 1)
  assert.match(css, /:where\(\[data-row~="0"\]\)\{background-color:#ffeeee\}/)
  assert.match(css, /:where\(\[data-row~="1"\]\)\{opacity:0\.5\}/)
  assert.ok(!css.includes('Delayed'))
  assert.ok(!/<script[^>]*_culm/.test(html))
})

test('a list field holds a value, a boolean is compared as one, and a part inside the row follows it too', () => {
  const { html } = page([
    trains([
      said('t', 'to', {
        style: {
          when: [
            { state: 'item.tags', is: 'seat', decl: { hidden: true } },
            { state: 'item.full', is: false, decl: { italic: true } },
          ],
        },
      }),
    ]),
  ])
  assert.deepEqual(
    [...html.matchAll(/<p [^>]*data-row="([^"]*)"/g)].map(m => m[1]),
    ['0', '1', '1'],
  )
})

test('the control of a field follows the row of its own block, not of one around it', () => {
  const when = [
    { state: 'item.full', is: true, decl: { input: { bg: '#eeeeee' } } },
  ]
  const { css } = page([
    trains([
      node('fm', 'form', [
        {
          ...node('f', 'field'),
          props: { label: 'Note' },
          style: { when } as never,
        },
      ]),
    ]),
  ])
  assert.match(
    css,
    /:where\(\[data-row~="0"\]>\*,\[data-row~="0"\]>:not\(\[data-row\]\)>\*\)\{background-color:#eeeeee/,
  )
})

test('a button takes disabled and current from its row', () => {
  const button = (bind: Node['bind']): Node => ({
    ...node('b', 'button'),
    props: { label: 'Choose' },
    bind,
  })
  const off = page([trains([button({ disabled: item('full') })])]).html
  assert.equal(off.match(/<button [^>]* disabled/g)?.length, 1)
  const cur = page([trains([button({ current: item('full') })])]).html
  assert.equal(cur.match(/aria-current="page"/g)?.length, 1)
  assert.deepEqual(problems([trains([button({ disabled: item('to') })])]), [
    'Its binding for "disabled" needs a field that is true or false.',
  ])
  assert.deepEqual(
    problems([
      trains([
        {
          ...button({ disabled: item('full') }),
          props: { label: 'Go', link: { url: 'https://example.com' } },
        },
      ]),
    ]),
    [
      'Its disabled cannot hold on a link, which has no disabled state: remove the link, or remove the binding for "disabled".',
    ],
  )
})

test('a layer on a field the row lacks, on no row and on a value of another type are each refused', () => {
  const one = (x: object, row = true) =>
    problems(
      row
        ? [trains([said('t', 'to')], dressed([x]))]
        : [{ ...node('c', 'column'), ...dressed([x]) }],
    )
  assert.deepEqual(one({ ...DELAYED, state: 'item.colour' }), [
    'Its style reacts to "item.colour", a field the row does not have. The row has "code", "to", "status", "seats", "full", "price", "tags", "secretNote", "link", "photo".',
  ])
  assert.deepEqual(one({ ...DELAYED, state: 'item.stops' }), [
    'Its style reacts to "item.stops", a field that holds rows and is compared with nothing. The row has "code", "to", "status", "seats", "full", "price", "tags", "secretNote", "link", "photo".',
  ])
  assert.deepEqual(one(DELAYED, false), [
    'Its style reacts to a field of a row, and this block is in no row: put it inside a list that repeats a source.',
  ])
  assert.deepEqual(one({ ...NONE, is: '0' }), [
    'The field "seats" is a number, so `is` is a number too.',
  ])
  assert.deepEqual(one({ ...DELAYED, is: '' }), [
    'Its style.when[0] has a state name or value that is not allowed.',
  ])
  // a state still takes a word
  assert.equal(one({ state: 'x', is: 3, decl: {} }).length, 1)
})

test('setStyle writes and removes a layer on a field of the row, by its number', () => {
  const doc = siteWith([trains([said('t', 'to')])])
  const at = { tree: { page: 'home' }, id: 'row' }
  const set = (d: typeof doc, decl: object) => {
    const r = plan(d, registry, {
      key: 'k',
      baseRevision: 0,
      site: 's',
      ops: [
        {
          op: 'setStyle',
          ...at,
          layer: { when: { state: 'item.seats', is: 0 } },
          decl,
        },
      ],
    } as never)
    assert.ok(r.ok, JSON.stringify(r))
    return r.doc
  }
  const row = (d: typeof doc) => d.pages[0]!.root.children![0]!.children![0]!
  const on = set(doc, { opacity: 0.5 })
  assert.deepEqual(row(on).style?.when, [NONE])
  assert.equal(row(set(on, { opacity: null })).style, undefined)
})

test('a layer on a field of the row changes the style only', () => {
  assert.deepEqual(
    problems([
      trains([
        {
          ...node('b', 'button'),
          props: { label: 'Choose' },
          style: {
            when: [
              { state: 'item.full', is: true, props: { disabled: true } },
            ] as never,
          },
        },
      ]),
    ]),
    [
      'A when entry on a field of the row changes the style only: bind disabled to the field, or show one of two blocks with hidden.',
    ],
  )
})

test('a question that follows a choice is also hidden by its row, in every row by itself', () => {
  const { html } = page([
    trains([
      {
        ...node('fm', 'form', [
          {
            ...node('ask', 'field'),
            props: {
              label: 'Seat?',
              post: 'ask',
              input: 'radio',
              options: ['yes', 'no'].map(value => ({ value, label: value })),
            },
          },
          {
            ...node('where', 'field'),
            props: { label: 'Where', post: 'where' },
            style: {
              base: { hidden: true },
              when: [
                { state: 'seat', is: 'yes', decl: { hidden: false } },
                { state: 'item.full', is: true, decl: { hidden: true } },
              ],
            },
          },
        ]),
        required: false,
        props: { formId: 'F' },
        state: [
          {
            name: 'seat',
            values: ['none', 'yes', 'no'],
            initial: 'none',
            follows: 'ask',
          },
        ],
      } as Node,
    ]),
  ])
  const tables = [...html.matchAll(/ data-w="([^"]*)"/g)].map(m =>
    JSON.parse(m[1]!.replaceAll('&quot;', '"')),
  )
  const own = [
    ['', '', { o: 1 }],
    ['s-seat', 'yes', { o: 0 }],
  ]
  // the train that is full says "always", after the choice
  assert.deepEqual(tables, [[...own, ['', '', { o: 1 }]], own, own])
})

test('what a row hides: its last layer that holds decides, and nothing is said where another state can show it', () => {
  const layer = (state: string, hidden: boolean) => ({
    state,
    is: 'on',
    decl: { hidden },
  })
  const a = layer('item.a', true),
    b = layer('item.b', false)
  const cases: [
    when: object[],
    held: number[] | undefined,
    base: boolean,
    is: boolean,
  ][] = [
    [[a, b], [0], false, true],
    [[a, b], [0, 1], false, false],
    [[b, a], [0, 1], false, true],
    [[a], [], false, false],
    [[b], [], true, true],
    [[b], [0], true, false],
    // a template, whose row is not known
    [[a], undefined, false, false],
    // no layer of the row
    [[layer('more', true)], [], true, false],
    [[a, layer('more', false)], [0], false, false],
    [[a, layer('more', true)], [0], false, true],
  ]
  for (const [when, rowLayers, hidden, is] of cases)
    assert.equal(
      hiddenByRow({
        ...node('f', 'field'),
        style: { base: { hidden }, when },
        ...(rowLayers && { rowLayers }),
      } as Node),
      is,
      JSON.stringify([when, rowLayers, hidden]),
    )
})
