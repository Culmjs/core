import assert from 'node:assert/strict'
import test from 'node:test'
import { compilePage, type Node, type SiteDocument } from '../../src/index.ts'
import { node, siteWith } from '../kit.ts'
import {
  details,
  item,
  LIVE,
  LIVE_SITE,
  page,
  problems,
  registry,
  said,
  sheet,
  trains,
} from '../rowsKit.ts'

const title: Node = {
  ...node('sh', 'text'),
  props: {
    level: 'h2',
    runs: [{ text: 'To ' }, { text: '', bind: item('to') }],
  },
}

test('a sheet outside the list is filled from the row whose button opens it: a row carries what the sheet reads and nothing else', () => {
  const { html, stats } = page([
    trains([said('t', 'code'), details()]),
    sheet([title, said('s', 'status')]),
  ])
  const said1 = html
    .match(/data-r="(\{[^"]*\})"/)![1]!
    .replaceAll('&quot;', '"')
  assert.deepEqual(JSON.parse(said1), { to: 'Wien', status: 'Delayed' })
  assert.ok(!html.includes('note 0'))
  // the browser's own command waits in a mark, so with no script no empty sheet opens
  assert.ok(!html.includes('command="show-modal"'))
  assert.match(html, /data-r-open="[^"]*w-sheet[^"]*show-modal/)
  assert.match(html, /<dialog[^>]* data-r=""/)
  assert.ok(stats.scriptBytes.rows)
  // the same list with no sheet carries none of it
  const plain = page([trains([said('t', 'code')])])
  assert.ok(!plain.html.includes('data-r'))
  assert.equal(plain.stats.scriptBytes.rows, undefined)
})

test('a live row opens a sheet, and a live list may sit in one', () => {
  const inside: Node = {
    ...trains([said('p', 'code')], { id: 'inrow' }),
    id: 'inner',
    live: { source: 'trains', load: 'trigger' },
  }
  const r = page(
    [trains([details()], {}, LIVE), sheet([title, inside])],
    LIVE_SITE,
  )
  assert.equal([...r.html.matchAll(/<template><li[^>]* data-r=""/g)].length, 2)
})

test('each is refused where nothing would fill the layer, and a sheet where it would stay empty', () => {
  const at = (nodes: Node[], more: Partial<SiteDocument> = {}) =>
    problems(nodes, more)
  assert.deepEqual(at([sheet([title], { props: {} })]), [
    'each fills a dialog or popover from the row that opened it: give this block a layer, or repeat the source in a list.',
  ])
  assert.deepEqual(
    at([
      sheet([{ ...title, props: { level: 'h2', runs: [{ text: 'A' }] } }], {
        each: 'boats',
      }),
    ])[0],
    'Source "boats" is not registered.',
  )
  const far =
    'This button opens "sheet", which shows a row of "trains", but the button is in no row of "trains".'
  assert.deepEqual(
    at([trains([said('t', 'code')]), details(), sheet([title])]),
    [far],
  )
  assert.deepEqual(
    at([
      trains([said('t', 'code')]),
      details({
        props: { label: 'Open' },
        on: [{ on: 'click', do: { open: 'sheet' } }],
      }),
      sheet([title]),
    ]),
    [far],
  )
  // a close is allowed anywhere
  assert.deepEqual(
    at([
      trains([details()]),
      sheet([
        title,
        details({
          id: 'x',
          props: { label: 'Close', opens: 'sheet', command: 'close' },
        }),
      ]),
    ]),
    [],
  )
  const inside = (n: Node) => at([trains([details()]), sheet([title, n])])
  assert.deepEqual(
    inside({
      ...node('l', 'list', [node('b', 'box')]),
      repeat: { source: item('stops') },
    }),
    [
      'A sheet is filled when it opens, so it cannot repeat a list of its row. Set a site value from the row and load a live list with it.',
    ],
  )
  assert.deepEqual(inside(said('i', 'code', { showIf: item('full') })), [
    'A sheet is filled when it opens, so a show condition on the row is not judged. Hide the block with a when layer on item.<field> that sets hidden.',
  ])
  assert.match(
    inside({ ...node('f', 'image'), bind: { fallback: item('code') } })[0]!,
    /^This block binds "fallback" to a field of the row, but a sheet fills only/,
  )
  // each row has a button for it, so it has no one button to stand beside
  assert.deepEqual(
    at([
      trains([
        details({
          props: { label: 'Open', opens: 'sheet', command: 'show-popover' },
        }),
      ]),
      sheet([title], {
        style: { base: { anchor: { side: 'bottom' } } },
        props: { layer: 'popover-auto' },
      }),
    ]).length,
    1,
  )
})

test('a mail address in the data of a row is not in the page in the clear, as a link to one is not', () => {
  const link: Node = {
    ...node('m', 'text'),
    props: { level: 'p', runs: [{ text: 'Write', bindHref: item('link') }] },
  }
  const { html } = page(
    [
      trains([link, details()]),
      sheet([title, { ...link, id: 'm2' }, said('s', 'to')]),
    ],
    {},
    [{ code: 'N1', to: 'ada@example.com', link: 'mailto:ada@example.com' }],
  )
  const data = html.match(/data-r="(\{[^"]*\})"/)![1]!
  assert.ok(!html.includes('mailto:ada@'))
  assert.ok(!data.includes('@'), data)
  assert.deepEqual(JSON.parse(data.replaceAll('&quot;', '"')), {
    to: 'ada@example.com',
    link: 'mailto:ada@example.com',
  })
})

test('a sheet does not open on hover, and a popover of the row does', () => {
  const over = (opens: string) =>
    details({
      props: {
        label: 'Details',
        opens,
        command: 'toggle-popover',
        openOn: 'hover',
      },
    })
  const pop = { layer: 'popover-auto' }
  assert.deepEqual(
    problems([trains([over('sheet')]), sheet([title], { props: pop })]),
    [
      '"sheet" is filled from the row when its button is pressed, so it does not open on hover: remove openOn, or put a popover of its own in the row.',
    ],
  )
  assert.deepEqual(
    problems([
      trains([over('own'), { ...node('own', 'box', [title]), props: pop }]),
    ]),
    [],
  )
})

test("a sheet's button is in the row that repeats: not in a table's header, nor in a grouped list", () => {
  const far =
    'This button opens "sheet", which shows a row of "trains", but the button is in no row of "trains".'
  const row = (id: string, children: Node[]) =>
    node(id, 'table-row', [node(`${id}c`, 'table-cell', children)])
  const table = (head: Node[], body: Node[]): Node => ({
    ...node('tb', 'table', [row('h', head), row('b', body)]),
    props: { header: true },
    repeat: { source: 'trains' },
  })
  const with0 = (n: Node) => problems([n, sheet([title])])
  assert.deepEqual(with0(table([], [details()])), [])
  assert.deepEqual(with0(table([details()], [said('t', 'to')])), [far])
  assert.deepEqual(
    with0(
      trains(
        [details()],
        {},
        {
          repeat: { source: 'trains', group: { field: 'status' } },
        },
      ),
    ),
    [far],
  )
})

test("a picture's field that names a file of the site is written as the address of the file", () => {
  const picture: Node = {
    ...node('ph', 'image'),
    bind: { src: item('photo'), alt: item('to') },
  }
  const doc = siteWith([
    trains([said('t', 'photo'), details()]),
    sheet([title, picture]),
  ])
  const r = compilePage(doc, 'home', {
    registry,
    mode: 'live',
    links: { page: s => s, file: f => `/files/${f}` },
    data: {
      rows: {
        trains: [
          { code: 'N1', to: 'Wien', photo: 'wien.jpg' },
          { code: 'N2', to: 'Rome', photo: 'https://example.com/rome.jpg' },
        ],
      },
    },
  })
  assert.ok(r.ok)
  assert.deepEqual(
    [...r.html.matchAll(/data-r="(\{[^"]*\})"/g)].map(
      m => JSON.parse(m[1]!.replaceAll('&quot;', '"')).photo,
    ),
    ['/files/wien.jpg', 'https://example.com/rome.jpg'],
  )
})

test('in a sheet, as in a live row, only a click takes a value from the row', () => {
  const book: Node = {
    ...node('book', 'column', [node('sp', 'divider')]),
    live: {
      source: 'book',
      load: 'trigger',
      send: { code: { value: 'train' } },
    },
  }
  const act = (on: string): Node => ({
    ...node('b', 'button'),
    props: { label: 'Book' },
    on: [
      { on, do: { value: 'train', to: item('code') } },
      { on, do: { load: 'book' } },
    ] as Node['on'],
  })
  const inSheet = (on: string) =>
    problems([trains([details()]), sheet([title, act(on)]), book], LIVE_SITE)
  assert.deepEqual(inSheet('click'), [])
  for (const on of ['hover', 'enter-view', 'leave-view'])
    assert.deepEqual(
      inSheet(on),
      [
        'In a sheet, only a click takes a value from the row it shows: write "on": "click", or a fixed value in to.',
      ],
      on,
    )
})

const piece = (id: string, root: Node, props: object[] = []) =>
  ({ id, name: id, root, props, variants: [] }) as never
const use = (id: string, component: string, more: object = {}): Node => ({
  ...node(id, 'instance'),
  component,
  ...more,
})
const FAR =
  'This button opens "sheet", which shows a row of "trains", but the button is in no row of "trains".'
const ROW =
  'It opens a layer inside a list, and there is one of those for each row: put this button in the same row, or move the layer out of the list.'

test('a sheet in the footer, or opened from inside a piece, needs a row as well', () => {
  const footer = sheet([title])
  assert.deepEqual(problems([details()], { footer }), [FAR])
  assert.deepEqual(problems([trains([details()])], { footer }), [])
  // a layer in a row of the footer has no one name for the page
  const plain: Node = {
    ...node('sheet', 'column', [node('in', 'text')]),
    props: { layer: 'popover-auto' },
  }
  plain.children![0]!.props = { level: 'p', runs: [{ text: 'x' }] }
  const show = details({
    props: { label: 'A', opens: 'sheet', command: 'show-popover' },
  })
  const inRow = trains([node('cell', 'box', [plain])])
  assert.deepEqual(problems([show], { footer: inRow }), [ROW])
  // a button of a piece, told what it opens by the use
  const opener = piece(
    'opener',
    { ...details(), props: { label: 'A', command: 'show-modal' } },
    [
      {
        key: 'to',
        label: 'To',
        type: 'text',
        part: 'details',
        field: 'opens',
      },
    ],
  )
  const u = use('u', 'opener', { set: { to: 'sheet' } })
  const components = [opener]
  assert.deepEqual(problems([u, sheet([title])], { components }), [FAR])
  assert.deepEqual(problems([trains([u]), sheet([title])], { components }), [])
  const pop = piece(
    'opener',
    { ...details(), props: { label: 'A', command: 'show-popover' } },
    [
      {
        key: 'to',
        label: 'To',
        type: 'text',
        part: 'details',
        field: 'opens',
      },
    ],
  )
  assert.deepEqual(problems([u, inRow], { components: [pop] }), [ROW])
  // a whole menu in a piece, judged once, where it was written
  const menu = piece(
    'menu',
    node('m', 'column', [trains([details()]), sheet([title])]),
  )
  assert.deepEqual(problems([use('u', 'menu')], { components: [menu] }), [])
  const lost = piece('menu', node('m', 'column', [details(), sheet([title])]))
  assert.deepEqual(problems([use('u', 'menu')], { components: [lost] }), [FAR])
})

test('a sheet may stand in a sheet, of the same source or another', () => {
  const inner = sheet([{ ...title, id: 'sh2' }], { id: 'two' })
  assert.deepEqual(problems([trains([details()]), sheet([title, inner])]), [])
})

test('a sheet in a sheet does not read the row of the one around it, which would stay empty', () => {
  const out = (field: string) => ({ ...item(field), outer: 1 })
  const nested = (inner: Node) =>
    problems([
      trains([details()]),
      sheet([title, sheet([{ ...title, id: 'sh2' }, inner], { id: 'two' })]),
    ])
  const refused = [
    'This sheet stands in another, whose row is not known when the page is written, so a field of that row would stay empty. Return the field with the rows that open this sheet, and read it without outer.',
  ]
  const words = { text: '', bind: out('code') }
  assert.deepEqual(
    nested({ ...node('w', 'text'), props: { level: 'p', runs: [words] } }),
    refused,
  )
  assert.deepEqual(
    nested({
      ...node('i', 'image'),
      props: { alt: 'A' },
      bind: { src: out('photo') },
    }),
    refused,
  )
  assert.deepEqual(nested(said('w', 'code')), [])
})

test('a use that names what a button deep in a piece opens names it by its whole path', () => {
  const go: Node = {
    ...details({ id: 'go' }),
    props: { label: 'A', command: 'show-modal' },
  }
  const inner = piece('inner', node('box', 'column', [go]), [
    { key: 'to', label: 'To', type: 'text', part: 'go', field: 'opens' },
  ])
  const outer = piece(
    'outer',
    node('out', 'column', [
      use('in', 'inner'),
      { ...details({ id: 'go' }), props: { label: 'B' } },
    ]),
    [{ key: 'to', label: 'To', type: 'text', part: 'in', setting: 'to' }],
  )
  const plain: Node = {
    ...node('sheet', 'column', [
      { ...title, props: { level: 'h2', runs: [{ text: 'A' }] } },
    ]),
    props: { layer: 'dialog' },
  }
  const at = (more: object) =>
    problems([use('u', 'outer', more), plain], { components: [inner, outer] })
  const opens = { props: { opens: 'sheet' } }
  const needs =
    '"to" is not set, and the button "in.go" has a command that needs it. Give the id of the block it opens.'
  assert.deepEqual(at({ set: { to: 'sheet' } }), [])
  assert.deepEqual(at({ overrides: { 'in.go': opens } }), [])
  assert.deepEqual(at({}), [needs])
  assert.ok(
    at({
      overrides: { go: { props: { ...opens.props, command: 'show-modal' } } },
    }).includes(needs),
  )
})
