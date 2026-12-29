import assert from 'node:assert/strict'
import test from 'node:test'
import type { Node, SiteDocument, TriggerDo } from '../../src/index.ts'
import { rowValue } from '../../src/document/rules.ts'
import { ACTIONS } from '../../src/validate/states.ts'
import { node } from '../kit.ts'
import {
  item,
  LIVE,
  LIVE_SITE,
  page,
  problems,
  trains,
  TRAINS,
} from '../rowsKit.ts'

const press = (to: unknown, value = 'train'): Node => ({
  ...node('b', 'button'),
  props: { label: 'Choose' },
  on: [{ on: 'click', do: { value, to } as TriggerDo }],
})
const site = {
  ...LIVE_SITE,
  values: [
    ...LIVE_SITE.values,
    {
      name: 'seats',
      type: 'number' as const,
      initial: 0,
      keep: 'view' as const,
    },
    {
      name: 'full',
      type: 'boolean' as const,
      initial: false,
      keep: 'view' as const,
    },
  ],
}

test('a button in a row sets a site value to its own row, written into the page as a fixed value', () => {
  for (const [value, field, want] of [
    ['train', 'to', ['Wien', '%C3%85rhus', 'Berlin']],
    ['seats', 'seats', ['0', '4', '12']],
    ['full', 'full', ['true', 'false', 'false']],
  ] as const) {
    const { html } = page([trains([press(item(field), value)])], site)
    assert.deepEqual(
      [...html.matchAll(/data-l-on="click:value:\w+:to:([^"]*)"/g)].map(
        m => m[1],
      ),
      want,
    )
  }
})

test('a trigger that reads the row is refused outside one, for a field the row lacks and for another type', () => {
  const one = (n: Node) => problems([trains([n])], site)
  assert.deepEqual(problems([press(item('code'))], site), [
    'A trigger sets a value from a field of a row, and this block is in no row: put it inside a list that repeats a source.',
  ])
  assert.deepEqual(one(press(item('colour'))), [
    'A trigger sets a value from "colour", a field the row does not have. The row has "code", "to", "status", "seats", "full", "price", "tags", "secretNote", "link", "photo", "years", "stops".',
  ])
  assert.deepEqual(one(press(item('code'), 'seats')), [
    'The value "seats" is a number and the field "code" is a text.',
  ])
  assert.deepEqual(one(press({ from: 'value', field: 'train' })), [
    'A trigger takes a value from a field of the row: write "to": { "from": "item", "field": "…" }.',
  ])
})

test('an action of a trigger is known whatever the order of its keys', () => {
  const button = (id: string, d: object): Node => ({
    ...node(id, 'button'),
    props: { label: id, type: 'button' },
    on: [{ on: 'click', do: d as TriggerDo }],
  })
  const clicks: object[] = [
    { set: 'step', to: 'b', valid: true },
    { step: 'step', by: 1, over: ['a', 'b'], valid: true },
    { toggle: 'more' },
    { scrollTo: 'h' },
    { goTo: { url: '/a' } },
    { open: 'menu' },
    { close: 'menu' },
    { play: 'film' },
    { pause: 'film' },
    { value: 'train', to: 'x' },
    { value: 'seats', by: 1 },
    { clear: 'train' },
    { load: 'live' },
    { copy: 'address' },
    { filter: 'trains', field: 'code', is: 'N1' },
    { sort: 'trains', field: 'code', dir: 'asc' },
    { more: 'trains' },
    { turn: 'trains', by: 1 },
    { scheme: 'toggle' },
  ]
  const others: [string, object][] = [
    ['scroll', { progress: 'page' }],
    ['change', { value: 'train', from: 'q' }],
    ['change', { filter: 'trains', field: 'seats', bound: 'min' }],
  ]
  assert.deepEqual(
    new Set([...clicks, ...others.map(o => o[1])].map(d => Object.keys(d)[0])),
    new Set(ACTIONS),
  )
  const turned = (d: object) => Object.fromEntries(Object.entries(d).reverse())
  const told = (turn: (d: object) => object) =>
    problems(
      [
        {
          ...node('fm', 'form', [
            ...clicks.map((d, i) => button(`b${i}`, turn(d))),
            {
              ...node('q', 'field'),
              props: { label: 'Q', post: 'q', key: 'q' },
              on: [{ on: 'change', do: turn(others[1]![1]) as TriggerDo }],
            },
            {
              ...node('least', 'field'),
              props: { label: 'Least', post: 'least', input: 'number' },
              on: [{ on: 'change', do: turn(others[2]![1]) as TriggerDo }],
            },
          ]),
          props: { formId: 'F' },
          state: [
            { name: 'step', values: ['a', 'b'], initial: 'a' },
            { name: 'more', values: 'on-off', initial: 'off' },
          ],
        },
        {
          ...node('bar', 'box'),
          on: [{ on: 'scroll', do: turn(others[0]![1]) as TriggerDo }],
        },
        { ...node('h', 'text'), props: { level: 'p', runs: [{ text: 'x' }] } },
        { ...node('film', 'video'), props: {} },
        {
          ...node('menu', 'column', [node('dv', 'divider')]),
          props: { layer: 'popover-auto' },
        },
        trains([node('tv', 'divider')], {}, { props: { chunk: 2 } }),
        {
          ...node('live', 'column', [node('lv', 'divider')]),
          live: { source: 'trains', load: 'trigger' },
        },
      ],
      site,
    )
  assert.deepEqual(
    told(turned),
    told(d => d),
  )
  assert.deepEqual(
    told(d => d),
    [],
  )
})

// Row data comes from outside: a file, a source, a backend.
const words = (to: string) => [{ ...TRAINS[0]!, code: 'N1', to }]
const arms = (html: string) =>
  [...html.matchAll(/data-l-on="([^"]*)"/g)].map(m => m[1])

test('a row whose word holds half a character builds, and its button is off: without that half it could be another row', () => {
  const r = page([trains([press(item('to'))])], site, words('a\ud800b\udc00'))
  assert.deepEqual(arms(r.html), [])
  assert.match(r.html, /<button[^>]* disabled/)
  assert.match(r.notices![0]!.message, /holds no text that can be sent exactly/)
})

test('a word of 200 characters is set whole, and one that is longer switches the button off, never cut', () => {
  const both: Node = {
    ...press(item('to')),
    on: [
      ...press(item('to')).on!,
      { on: 'click', do: { load: 'one' } },
      { on: 'hover', do: { load: 'one' } },
    ],
  }
  const one: Node = {
    ...node('one', 'column', [node('sp', 'divider')]),
    live: { source: 'trains', load: 'trigger' },
  }
  const built = (to: string) => page([trains([both]), one], site, words(to))
  const full = 'x'.repeat(198) + '\u{1f686}'
  assert.match(
    arms(built(full).html)[0]!,
    new RegExp(`^click:value:train:to:x{198}%F0%9F%9A%86 click:load:`),
  )
  // with the value left out, the load of the same click would send the row chosen before
  const long = built('x' + full)
  assert.deepEqual(arms(long.html), [])
  assert.match(long.html, /<button[^>]* disabled/)
  assert.deepEqual(
    long.notices!.map(p => [p.code, p.nodeId, p.path, p.message]),
    [
      [
        'RESOURCE_LIMIT_EXCEEDED',
        'b',
        'on',
        'In 1 row the field "to" has more than 200 characters, the most a click sets a site value to, so the actions of that click are left out there and a button is switched off. Bind a shorter field, such as an id.',
      ],
    ],
  )
})

test('an address with half a character does not stop the build', () => {
  const go: Node = {
    ...node('b', 'button'),
    props: { label: 'Go' },
    on: [{ on: 'click', do: { goTo: { url: 'https://a.example/\ud800' } } }],
  }
  assert.match(page([go]).html, /goTo:https%3A%2F%2Fa\.example%2F%EF%BF%BD/)
})

const values = [
  { name: 'train', type: 'text', initial: '', keep: 'view' },
  { name: 'seats', type: 'number', initial: 0, keep: 'view' },
  { name: 'full', type: 'boolean', initial: false, keep: 'view' },
] satisfies SiteDocument['values']

test('a row whose field holds nothing of the type of the value has its button switched off, and nothing of the click is written', () => {
  const click = (value: string, field: string): Node => ({
    ...press(item(field), value),
    bind: { disabled: item('full') },
    on: [
      ...press(item(field), value).on!,
      { on: 'click', do: { load: 'one' } },
    ],
  })
  const one: Node = {
    ...node('one', 'column', [node('sp', 'divider')]),
    live: { source: 'trains', load: 'trigger' },
  }
  const built = (value: string, field: string, rows: unknown[]) => {
    const r = page(
      [trains([click(value, field)]), one],
      { ...site, values },
      rows.map((x, i) => ({
        code: `N${i}`,
        ...(field === 'full' ? {} : { full: false }),
        ...(x === undefined ? {} : { [field]: x }),
      })),
    )
    return {
      r,
      rows: [...r.html.matchAll(/<button[^>]*>/g)].map(([b]) => [
        / disabled/.test(b),
        /data-l-on="click:value:\w+:to:(\S*) click:load:/.exec(b)?.[1],
      ]),
    }
  }
  const no = [true, undefined]
  const seats = built('seats', 'seats', [41, undefined, null, -0.5])
  assert.deepEqual(seats.rows, [[false, '41'], no, no, [false, '-0.5']])
  assert.deepEqual(
    seats.r.notices!.map(p => [p.code, p.nodeId, p.path, p.message]),
    [
      [
        'INVALID_NODE',
        'b',
        'on',
        'In 2 rows the field "seats" holds no number that can be sent exactly, and the click sets a site value to it, so the actions of that click are left out there and a button is switched off. Give each row that field, or bind another. A number past 9007199254740991 loses its last digits: write a long id as text.',
      ],
    ],
  )
  assert.deepEqual(built('full', 'full', [true, false, undefined]).rows, [
    // this one by the bound setting, which leaves the click as it is
    [true, 'true'],
    [false, 'false'],
    no,
  ])
  // an empty text is a text
  assert.deepEqual(built('train', 'to', ['Wien', '', undefined, null]).rows, [
    [false, 'Wien'],
    [false, ''],
    no,
    no,
  ])
})

test('what a field gives a site value, by the type of the value', () => {
  const no = undefined
  for (const [type, given, want] of [
    [
      'number',
      [41, ' 7 ', '-0.5', 'x', '', ' ', null, true, [1]],
      [41, 7, -0.5, no, no, no, no, no, no],
    ],
    ['boolean', [true, 'false', 'yes', 0, null], [true, false, no, no, no]],
    ['text', ['a', '', 42, false, null, {}], ['a', '', '42', 'false', no, no]],
    // what is not exactly what the row says is nothing
    [
      'number',
      [2 ** 53 - 1, 2 ** 53, '9007199254740993', '-9007199254740993', '0x10'],
      [2 ** 53 - 1, no, no, no, no],
    ],
    ['number', ['1e3', 1e-7, Infinity], [1000, 1e-7, no]],
    [
      'text',
      [
        '9007199254740993',
        2 ** 53,
        2 ** 53 - 1,
        '0x10',
        'a\ud83d',
        '\u{1f686}',
      ],
      ['9007199254740993', no, '9007199254740991', '0x10', no, '\u{1f686}'],
    ],
  ] as const)
    assert.deepEqual(
      given.map(v => rowValue(type, v)),
      want,
      type,
    )
})

test('a click that takes its row carries all its actions for the rows script, in order, and its other triggers stay', () => {
  const on: Node['on'] = [
    { on: 'click', do: { clear: 'train' } },
    { on: 'click', do: { value: 'train', to: item('code') } },
    { on: 'click', do: { value: 'seats', to: 7 } },
    { on: 'click', do: { load: 'one' } },
    { on: 'hover', do: { load: 'one' } },
  ]
  const one: Node = {
    ...node('one', 'column', [node('sp', 'divider')]),
    live: { source: 'trains', load: 'trigger' },
  }
  const { html } = page([trains([{ ...press(''), on }], {}, LIVE), one], site)
  assert.deepEqual(
    JSON.parse(
      /data-r-set="([^"]*)"/.exec(html)![1]!.replaceAll('&quot;', '"'),
    ),
    [
      'click:clear:train',
      ['train', 'code', 'text'],
      'click:value:seats:to:7',
      'click:load:w-one',
    ],
  )
  assert.deepEqual(arms(html), ['hover:load:w-one'])
})

test('a link in a row of the page brings the rows script, which hears a middle click, and a button does not', () => {
  const link = { bind: { link: item('link') } }
  const rows = [{ code: 'N1', link: '/a' }]
  const built = (more: Partial<Node>) =>
    page([trains([{ ...press(item('code')), ...more }])], site, rows).html
  assert.match(built(link), /<a [^>]*data-r-to="train"/)
  assert.match(built(link), /_culm\/rows\.js/)
  assert.doesNotMatch(built({}), /data-r-|rows\.js/)
})

test('the link of a live row is inert, as its button is off, until the rows script knows the row', () => {
  const both = [
    { ...press(item('code')), bind: { link: item('link') } },
    { ...press(item('code')), id: 'c' },
  ]
  const { html } = page([trains(both, {}, LIVE)], site)
  assert.match(html, /<a [^>]*data-r-set=[^>]* inert/)
  assert.match(html, /<button [^>]*data-r-set=[^>]* disabled/)
  // a row of the page knows its own word
  assert.doesNotMatch(
    page([trains(both)], site, [{ code: 'N1', link: '/a' }]).html,
    /<a [^>]* inert/,
  )
})

test('a button that a when entry switches off at the start keeps the click of its row, and starts with none', () => {
  const when = [
    { state: 'site.full', is: 'false', props: { disabled: true } },
  ] as NonNullable<Node['style']>['when']
  const b = { ...press(item('code')), style: { when } }
  const { html } = page([trains([b], {}, LIVE)], site)
  assert.match(html, /<button [^>]*data-r-set="[^"]*code/)
  assert.match(html, /<button [^>]* data-s-scope="none"/)
  assert.ok(
    html.includes('[&quot;s-scope&quot;,&quot;none&quot;,{&quot;d&quot;:1}]]'),
  )
  // a row of the page with no value is off whatever the entry says, and is no state of the page
  const one = page([trains([b])], site, [{ code: null }])
  assert.match(one.html, /<button [^>]* disabled/)
  assert.doesNotMatch(one.html, /data-w=|data-s-|data-l-on/)
})

test('the follow part comes for a question that the data hides, and for no other row', () => {
  const form = (style?: Node['style']): Node => ({
    ...node('fm', 'form', [
      {
        ...node('why', 'field'),
        props: { label: 'Why', post: 'why', required: true },
        ...(style && { style }),
      },
    ]),
    required: false,
    props: { formId: 'F' },
  })
  const hides = {
    when: [{ state: 'item.full', is: true, decl: { hidden: true } }],
  }
  const tables = (style: Node['style'] | undefined, rows = TRAINS, live = {}) =>
    [
      ...page([trains([form(style)], {}, live)], site, rows).html.matchAll(
        /data-w="([^"]*)"/g,
      ),
    ].map(m => JSON.parse(m[1]!.replaceAll('&quot;', '"')) as unknown)
  assert.deepEqual(tables(hides), [
    [
      ['', '', { o: 0 }],
      ['', '', { o: 1 }],
    ],
  ])
  assert.deepEqual(tables(hides, TRAINS.slice(1)), [])
  assert.deepEqual(tables(undefined), [])
  assert.deepEqual(tables(hides, TRAINS, LIVE), [
    [
      ['', '', { o: 0 }],
      ['s-_0', 'true', { o: 1 }],
    ],
  ])
})

test('the disabled layer of a button that takes its row is worn while it says that it does nothing', () => {
  const style = { disabled: { opacity: 0.5 } } as Node['style']
  const css = (n: Node) => page([trains([n])], site).html
  assert.match(
    css({ ...press(item('code')), style }),
    /:is\(:disabled,\[aria-disabled=true\]\)\)\{opacity:0?\.5/,
  )
  assert.doesNotMatch(
    css({ ...press('one'), style }),
    /\[aria-disabled=true\]\)\)/,
  )
})

test('a link whose row has no value for its click is a button that is off', () => {
  const { html } = page(
    [
      trains([
        { ...press(item('code')), bind: { link: item('link') } },
        {
          ...press(item('code')),
          id: 'c',
          props: { label: 'Fixed', link: { url: '/c' } },
        },
      ]),
    ],
    site,
    [
      { code: 'N1', link: '/a' },
      { code: null, link: '/b' },
    ],
  )
  const main = html.slice(html.indexOf('<main'))
  assert.deepEqual(
    [...main.matchAll(/<(a|button)\b[^>]*>/g)].map(([t, tag]) => [
      tag,
      / href="([^"]*)"/.exec(t)?.[1],
      / disabled/.test(t),
    ]),
    [
      ['a', '/a', false],
      ['a', '/c', false],
      ['button', undefined, true],
      ['button', undefined, true],
    ],
  )
})

test('each field a click finds nothing in is counted by itself', () => {
  const both: Node = {
    ...press(item('to')),
    on: [...press(item('to')).on!, ...press(item('seats'), 'seats').on!],
  }
  const { notices } = page([trains([both])], site, [
    { code: 'N1', to: null, seats: 1 },
    { code: 'N2', to: 'Wien', seats: null },
  ])
  assert.deepEqual(
    notices!.map(n => /^In 1 row the field "(\w+)"/.exec(n.message)?.[1]),
    ['to', 'seats'],
  )
})
