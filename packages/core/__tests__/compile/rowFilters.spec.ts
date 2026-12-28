import assert from 'node:assert/strict'
import test from 'node:test'
import type { Node } from '../../src/index.ts'
import { node } from '../kit.ts'
import {
  item,
  LIVE,
  LIVE_SITE,
  page,
  problems,
  said,
  trains,
} from '../rowsKit.ts'

const list = (more: Partial<Node> = {}) => trains([said('t', 'code')], {}, more)
const press = (id: string, d: object): Node => ({
  ...node(id, 'button'),
  props: { label: id },
  on: [{ on: 'click', do: d as never }],
})
const field = (id: string, props: object, d: object): Node => ({
  ...node(id, 'field'),
  props: { label: id, ...props },
  on: [{ on: 'change', do: d as never }],
})
const cell = (id: string, kids: Node[]): Node => node(id, 'table-cell', kids)
const table = (head: Node[], more: Partial<Node> = {}): Node => ({
  ...node('trains', 'table', [
    node('hr', 'table-row', head),
    node('tr', 'table-row', [cell('td', [said('t', 'code')])]),
  ]),
  props: { header: true },
  repeat: { source: 'trains' },
  ...more,
})
const count: Node = {
  ...node('n', 'text'),
  props: {
    level: 'p',
    runs: [
      { text: '', bind: { from: 'list', list: 'trains', field: 'shown' } },
      { text: ' of ' },
      { text: '', bind: { from: 'list', list: 'trains', field: 'total' } },
    ],
  },
}

test('a filter by a field sends its rows only the fields it reads', () => {
  const { html, assets } = page([
    field(
      'find',
      { input: 'search' },
      { filter: 'trains', field: ['code', 'to'] },
    ),
    press('all', { filter: 'trains', field: 'status' }),
    press('late', { filter: 'trains', field: 'status', is: 'Delayed' }),
    list(),
  ])
  assert.match(
    html,
    /data-r="{&quot;code&quot;:&quot;N1&quot;,&quot;to&quot;:&quot;Wien&quot;,&quot;status&quot;:&quot;Delayed&quot;}"/,
  )
  assert.ok(!html.includes('note 0'))
  const id = /<ul[^>]* id="([^"]+)"/.exec(html)![1]!
  assert.ok(
    html.includes(
      `[[&quot;filter&quot;,&quot;${id}&quot;,{&quot;field&quot;:&quot;status&quot;,&quot;is&quot;:&quot;Delayed&quot;}]]`,
    ),
  )
  assert.deepEqual(
    [...html.matchAll(/<button[^>]*aria-pressed="(\w+)"/g)].map(m => m[1]),
    ['true', 'false'],
  )
  assert.ok(assets!.some(a => a.path === '_culm/rows.js'))
  // nothing of it is an action of the list tools
  assert.ok(!html.includes('data-s-on'))
})

test('a table is worked on by its body, and says the order it was built in', () => {
  const { html } = page([
    table([cell('th', [press('by', { sort: 'trains', field: 'price' })])], {
      props: { header: true, chunk: 2 },
      repeat: { source: 'trains', sort: { field: 'price', dir: 'desc' } },
    }),
    press('more', { more: 'trains' }),
  ])
  assert.match(html, /<th[^>]* aria-sort="descending"/)
  const id =
    /<tbody id="([^"]+-rows)" data-s-chunk="2" data-r-by="price desc"/.exec(
      html,
    )![1]!
  assert.ok(html.includes(`click:more:${id}`))
})

test('a count is written by the build, and a piece used twice counts its own list', () => {
  const { html } = page([count, list({ props: { chunk: 2, showFirst: true } })])
  assert.match(
    html,
    /<p[^>]* role="status"[^>]*><span data-r-n="[^"]+:shown">2<\/span> of <span data-r-n="[^"]+:total">3<\/span>/,
  )
  const piece = {
    id: 'board',
    name: 'Board',
    root: node('root', 'box', [count, list()]),
    props: [],
    variants: [],
  }
  const use = (id: string): Node => ({
    ...node(id, 'instance'),
    component: 'board',
  })
  const twice = page([use('a'), use('b')], {
    components: [piece] as never,
  }).html
  const ids = [...twice.matchAll(/<ul[^>]* id="([^"]+)"/g)].map(m => m[1])
  assert.equal(new Set(ids).size, 2)
  for (const id of ids) assert.ok(twice.includes(`data-r-n="${id}:shown">3<`))
})

const refused = (what: Node[], message: string | RegExp, site = {}) => {
  const got = problems(what, site)
  assert.ok(
    got.some(m =>
      typeof message === 'string' ? m.includes(message) : message.test(m),
    ),
    `${message}\n${got.join('\n')}`,
  )
}

test('what a filter does not take is said in one sentence', () => {
  const by = (props: object, d: object = {}) => [
    field('f', props, { filter: 'trains', ...d }),
    list(),
  ]
  refused(
    by({ input: 'email' }),
    'Only a search, text, number, range, date, select, radio, checkbox or switch filters a list.',
  )
  refused(
    by({ input: 'range', min: 0, max: 9 }, { field: 'price' }),
    'A range filters up to or from its number: write "bound": "max" or "min".',
  )
  refused(
    by({ input: 'number' }, { field: 'to', bound: 'max' }),
    'The field "to" is a text, and a bound compares numbers. Use a number field.',
  )
  refused(
    by({ input: 'checkbox' }, { field: 'cost' }),
    'The row has no field "cost"',
  )
  refused(
    by({ input: 'checkbox' }, { field: 'status' }),
    'The field "status" is a text',
  )
  refused(
    by({ input: 'search' }, { is: 'x' }),
    '"is" goes with a button or a tick box',
  )
  assert.deepEqual(problems(by({ input: 'checkbox' }, { field: 'full' })), [])
  assert.deepEqual(
    problems(by({ input: 'date' }, { field: 'status', bound: 'min' })),
    [],
  )
  refused(
    [press('b', { filter: 'trains', field: 'code' }), list(LIVE)],
    'A live list is filtered by its backend',
    LIVE_SITE,
  )
  refused(
    [press('b', { filter: 'trains' }), table([cell('th', [])])],
    'A table filters by a field',
  )
  refused(
    [
      press('b', { sort: 'trains', field: 'code' }),
      table([cell('th', [])], { props: {} }),
    ],
    'This table has fixed rows above the one it repeats',
  )
})

test('what a sort does not take is said in one sentence', () => {
  refused(
    [press('b', { sort: 'trains', field: 'cheap' }), list()],
    'The row has no field "cheap" to sort by; it has ',
  )
  refused(
    [press('b', { sort: 'trains' }), list()],
    'A sort button names the field it sorts by',
  )
  refused(
    [press('b', { sort: 'trains', field: 'code' }), list(LIVE)],
    'A live list is sorted by its backend',
    LIVE_SITE,
  )
  const pick = (value: string) => [
    field(
      'by',
      {
        input: 'select',
        placeholder: 'As built',
        options: [{ label: 'x', value }],
      },
      { sort: 'trains' },
    ),
    list(),
  ]
  assert.deepEqual(problems(pick('price desc')), [])
  refused(pick('cheap'), 'The option "cheap" is no field of the row.')
})

test('a count goes in a run of a text and reads a list of the page', () => {
  const run = (bind: object): Node => ({
    ...node('n', 'text'),
    props: { level: 'p', runs: [{ text: '', bind: bind as never }] },
  })
  refused(
    [run({ from: 'list', list: 'gone', field: 'shown' }), list()],
    'A count reads a list, a table or a grid',
  )
  refused(
    [run({ from: 'list', list: 'trains', field: 'code' }), list()],
    'has a count that is not allowed',
  )
  refused(
    [
      {
        ...node('i', 'text'),
        props: { level: 'p', runs: [{ text: 'x' }] },
        bind: {
          runs: { from: 'list', list: 'trains', field: 'shown' },
        } as never,
      },
      list(),
    ],
    /./,
  )
})

test('what works on a list inside a row, or counts it, sits in that row: from anywhere else it would name none', () => {
  const stops: Node = {
    ...node('stops', 'list', [
      { ...node('stop', 'column', [said('sn', 'name')]) },
    ]),
    repeat: { source: item('stops') },
  }
  const works: Node[] = [
    {
      ...node('fb', 'button'),
      props: { label: 'A' },
      on: [{ on: 'click', do: { filter: 'stops', field: 'name', is: 'a' } }],
    },
    {
      ...node('fs', 'field'),
      props: { input: 'search', label: 'Find' },
      on: [{ on: 'change', do: { filter: 'stops', field: 'name' } }],
    },
    {
      ...node('sb', 'button'),
      props: { label: 'Name' },
      on: [{ on: 'click', do: { sort: 'stops', field: 'name' } }],
    },
    {
      ...node('n', 'text'),
      props: {
        level: 'p',
        runs: [
          { text: '', bind: { from: 'list', list: 'stops', field: 'total' } },
        ],
      },
    },
  ]
  const no =
    'It names a list that is inside a row, and there is one of those for each row: put this block in the same row, or take the list out of the row.'
  for (const w of works) {
    assert.deepEqual(problems([w, trains([stops])]), [no], w.id)
    assert.deepEqual(problems([trains([w, stops])]), [], w.id)
    if (w.kind === 'field') continue
    // the header of a table is in the table, and in no row of it
    const table = (head: Node[], row: Node[]): Node => ({
      ...node('tb', 'table', [
        node('hr', 'table-row', [cell('hc', head)]),
        node('br', 'table-row', [cell('bc', row)]),
      ]),
      props: { header: true },
      repeat: { source: 'trains' },
    })
    assert.deepEqual(problems([table([w], [stops])]), [no], w.id)
    assert.deepEqual(problems([table([said0('x')], [w, stops])]), [], w.id)
  }
})
const said0 = (id: string): Node => ({
  ...node(id, 'text'),
  props: { level: 'p', runs: [{ text: 'Train' }] },
})

test('a turn on a table needs its chunk, and only a search compares several fields', () => {
  const turn = press('next', { turn: 'trains', by: 1 })
  assert.deepEqual(problems([table([]), turn]), [
    'A turn button moves a table by its rows, so the table needs a chunk: how many it shows at a time.',
  ])
  assert.deepEqual(
    problems([table([], { props: { header: true, chunk: 2 } }), turn]),
    [],
  )
  const many = (d: object) => ({ filter: 'trains', field: ['to'], ...d })
  for (const w of [
    press('b', many({ is: 'Wien' })),
    field(
      's',
      { input: 'select', options: [{ label: 'a', value: 'a' }] },
      many({}),
    ),
  ])
    assert.deepEqual(problems([list(), w]), [
      'Only a search or a text field compares a list of fields: write one, "field": "…".',
    ])
})

test('a list with showFirst that a field filters is not read out whole when a text counts its rows', () => {
  const few = list({ props: { chunk: 2, showFirst: true } })
  const find = field('find', { input: 'search' }, { filter: 'trains' })
  const loud = (nodes: Node[]) =>
    /<ul[^>]* aria-live="polite"/.test(page(nodes).html)
  assert.equal(loud([few, find]), true)
  assert.equal(loud([few, count]), true)
  assert.equal(loud([few, find, count]), false)
})

test('a tag filter, a more or a turn on a list inside a row, from outside that row, is named by the build and refused by nothing', () => {
  const stops: Node = {
    ...node('stops', 'list', [
      { ...node('stop', 'column', [said('sn', 'name')]) },
    ]),
    props: { chunk: 1 },
    repeat: { source: item('stops') },
  }
  const rows = [{ code: 'N1', stops: [{ name: 'a' }, { name: 'b' }] }]
  const no = 'does nothing: put the button in the same row'
  for (const act of [
    { filter: 'stops' },
    { more: 'stops' },
    { turn: 'stops', by: 1 },
  ] as const) {
    const b: Node = {
      ...node('b', 'button'),
      props: { label: 'A', ...('filter' in act && { tag: 'x' }) },
      on: [{ on: 'click', do: act }],
    }
    const outside = page([b, trains([stops])], {}, rows).notices
    assert.deepEqual(
      outside?.map(n => [n.nodeId, n.path, n.message.includes(no)]),
      [['b', 'on.0', true]],
      JSON.stringify(act),
    )
    assert.equal(page([trains([b, stops])], {}, rows).notices, undefined)
    // a list that no row shows is not there at all
    const hidden = { ...stops, showIf: item('full') }
    assert.equal(page([b, trains([hidden])], {}, rows).notices, undefined)
    // once, however many rows the button is in
    const other: Node = {
      ...node('other', 'list', [node('orow', 'column', [b])]),
      repeat: { source: 'trains' },
    }
    assert.equal(
      page([other, trains([stops])], {}, [...rows, ...rows]).notices?.length,
      1,
    )
  }
})

test('a screen reader hears a new count once: as a status, or as a text that is announced', () => {
  const tag = (more: object) =>
    /<p [^>]*>3 of 3|<p [^>]*>/.exec(
      page([
        { ...count, props: { ...count.props, ...more } },
        press('late', { filter: 'trains', field: 'status', is: 'Delayed' }),
        list(),
      ]).html,
    )![0]
  assert.match(tag({}), /role="status"/)
  assert.doesNotMatch(tag({}), /data-say/)
  assert.match(tag({ announce: true }), / data-say/)
  assert.doesNotMatch(tag({ announce: true }), /role=/)
})
