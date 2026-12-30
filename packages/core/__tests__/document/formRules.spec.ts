// The rules around a form that the browser specs do not reach: what the compiler writes for it, and what validation says of a mistake.
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  compilePage,
  compileSite,
  compileSurface,
  validateSite,
  type Node,
  type SiteDocument,
} from '../../src/index.ts'
import { expand } from '../../src/data/index.ts'
import { isOff } from '../../src/document/kinds.ts'
import { nodeSizes } from '../../src/document/required.ts'
import { refsTo } from '../../src/document/tree.ts'
import { nodeFonts } from '../../src/style/fonts.ts'
import { defaultSiteStyles } from '../../src/style/index.ts'
import {
  LOOK,
  itemsRegistry,
  node,
  sampleRegistry,
  siteWith,
  text,
} from '../kit.ts'
import { PROFILE, surfaceDoc, surfaceRegistry } from '../surfaceKit.ts'

const registry = sampleRegistry()
const field = (id: string, props: object = {}, more: object = {}): Node =>
  ({
    ...node(id, 'field'),
    props: { label: id, post: id, ...props },
    ...more,
  }) as Node
const options = ['yes', 'no'].map(value => ({ value, label: value }))
const shownAt = (state: string, is: string) => ({
  base: { hidden: true },
  when: [{ state, is, decl: { hidden: false } }],
})
const ASKED = {
  name: 'asked',
  values: ['none', 'yes', 'no'],
  initial: 'none',
  follows: 'q',
}
const form = (children: Node[], more: object = {}): Node =>
  ({
    ...node('fm', 'form', children),
    required: false,
    props: { formId: 'F' },
    ...more,
  }) as Node
const html = (
  nodes: Node[],
  more: object = {},
  mode: 'live' | 'edit' = 'live',
) => {
  const r = compilePage(
    siteWith(nodes, more as Partial<SiteDocument>),
    'home',
    {
      registry,
      mode,
    },
  )
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r.html
}
const said = (nodes: Node[], more: object = {}) =>
  validateSite(siteWith(nodes, more as Partial<SiteDocument>), registry).map(
    p => p.message,
  )
const TEXT = { type: 'text', initial: '', keep: 'tab' }

test('a required field in a block that an answer hides is required by the script alone', () => {
  const page = html([
    form(
      [
        field('q', { input: 'radio', options }),
        {
          ...node('b', 'column', [field('in', { required: true })]),
          style: shownAt('asked', 'yes'),
        } as Node,
        field('out', { required: true }),
      ],
      { state: [ASKED] },
    ),
  ])
  assert.match(page, /<input name="in"[^>]* data-req/)
  assert.ok(!/<input name="in"[^>]* required/.test(page))
  assert.match(page, /<input name="out"[^>]* required/)
})

test('in the editor a question keeps the choice made in advance', () => {
  const nodes = [
    form(
      [
        field('q', { input: 'radio', options }),
        field(
          'c',
          { input: 'checkbox', checked: true },
          { style: shownAt('asked', 'yes') },
        ),
      ],
      { state: [ASKED] },
    ),
  ]
  assert.match(html(nodes, {}, 'edit'), /name="c"[^>]* checked/)
  assert.ok(!/name="c"[^>]* checked/.test(html(nodes)))
})

test('a state in a component follows the field of its own copy', () => {
  const root = form([field('q', { input: 'radio', options })], {
    state: [ASKED],
  })
  const use = (id: string): Node =>
    ({ ...node(id, 'instance'), component: 'cm' }) as Node
  const page = html([use('u1'), use('u2')], {
    components: [{ id: 'cm', name: 'Part', root, props: [], variants: [] }],
  })
  for (const id of ['u1.q', 'u2.q']) {
    assert.ok(page.includes(`data-sf="asked:${id}:none.yes.no"`), id)
    assert.ok(page.includes(`data-fo="${id}"`), id)
  }
})

test('what a state follows counts as used', () => {
  const root = form([field('q'), field('other')], { state: [ASKED] })
  assert.deepEqual(
    refsTo(root, 'q').map(w => w.id),
    ['fm'],
  )
  assert.deepEqual(refsTo(root, 'other'), [])
})

test('the font of a legend is one the page loads, and the runs of a when entry have their sizes checked', () => {
  const legend = field(
    'q',
    { input: 'radio', options },
    {
      style: { base: { legend: { font: 'sys:mono' } } },
    },
  )
  assert.deepEqual(nodeFonts({ styles: undefined }, legend), ['sys:mono'])
  const t = {
    ...text('t', 'x'),
    style: {
      when: [
        {
          state: 's',
          is: 'on',
          props: { runs: [{ text: 'y', style: { size: 5 } }] },
        },
      ],
    },
  } as Node
  assert.ok(
    [...nodeSizes(t)].some(
      s => s.size === 5 && s.path.startsWith('style.when.0.props.runs.0.style'),
    ),
    JSON.stringify([...nodeSizes(t)]),
  )
})

test('the Markdown of a page has the words of a text, and none it takes for a state', () => {
  const r = compileSite(
    siteWith([
      {
        ...node('h', 'column', [
          {
            ...text('t', 'Ten a month'),
            style: {
              when: [
                {
                  state: 's',
                  is: 'on',
                  props: { runs: [{ text: 'Ninety a year' }] },
                },
              ],
            },
          } as Node,
        ]),
        state: [{ name: 's', values: 'on-off', initial: 'off' }],
      },
    ]),
    { registry: itemsRegistry(), mode: 'live', data: { rows: {} } },
    { llms: true },
  )
  assert.deepEqual(r.problems, [])
  const md = r.files.find(f => f.path === 'index.html.md')!.content as string
  assert.ok(md.includes('Ten a month'))
  assert.ok(!md.includes('Ninety'), md)
})

test('a store map reaches the live script as single entries, for an answer and for a refusal', () => {
  const page = html(
    [
      form(
        [
          {
            ...node('who', 'field'),
            props: { label: 'Who', key: 'who' },
          } as Node,
        ],
        {
          props: {},
          live: {
            source: 'save',
            load: 'submit',
            send: { who: { field: 'who' } },
            then: [{ store: { a: 'x', b: 'y' } }],
            else: [{ store: { b: 'z' } }],
          },
        },
      ),
    ],
    {
      backends: [{ name: 'api', url: 'https://api.example' }],
      liveSources: [
        { name: 'save', backend: 'api', path: '/save', method: 'POST' },
      ],
      values: [
        { name: 'a', ...TEXT },
        { name: 'b', ...TEXT },
      ],
    },
  )
  const live = JSON.parse(
    / data-l="([^"]*)"/.exec(page)![1]!.replaceAll('&quot;', '"'),
  )
  assert.deepEqual(live.then, [
    { store: 'a', field: 'x' },
    { store: 'b', field: 'y' },
  ])
  assert.deepEqual(live.else, [{ store: 'b', field: 'z' }])
})

test('data ticks a box, but never one that asks for consent', () => {
  const tick = (required: boolean) => {
    const out = expand(
      field(
        'c',
        { input: 'checkbox', required },
        { bind: { checked: { from: 'value', field: 'ok' } } },
      ),
      {
        data: { rows: {} },
        components: [],
        fonts: [],
        styles: defaultSiteStyles(LOOK),
        values: [{ name: 'ok', type: 'boolean', initial: true, keep: 'tab' }],
      } as never,
    ) as unknown as { tree?: Node } & Node
    return (out.tree ?? out).props?.checked
  }
  assert.equal(tick(false), true)
  assert.equal(tick(true), false)
})

test('a button that a state switches on is not off for good', () => {
  const b = (style?: object) =>
    ({
      ...node('b', 'button'),
      props: { label: 'x', disabled: true },
      ...(style && { style }),
    }) as Node
  assert.equal(isOff(b()), true)
  const at = (disabled: boolean) =>
    b({ when: [{ state: 's', is: 'on', props: { disabled } }] })
  assert.equal(isOff(at(false)), false)
  assert.equal(isOff(at(true)), true)
})

test('a tab list takes no link in the words a text has for a state', () => {
  const tab = (id: string): Node =>
    ({
      ...node(id, 'button'),
      props: { label: id, tabs: 'tab' },
      on: [{ on: 'click', do: { set: 'tab', to: id } }],
    }) as Node
  const panel = (id: string): Node =>
    ({
      ...node(`p${id}`, 'column', [text(`t${id}`, id)]),
      props: { tabs: 'panel' },
      style: shownAt('tab', id),
    }) as Node
  const at = (run: object) =>
    said([
      {
        ...node('h', 'column', [
          {
            ...node('tl', 'row', [
              tab('x'),
              tab('y'),
              {
                ...text('note', 'n'),
                style: {
                  when: [{ state: 'tab', is: 'y', props: { runs: [run] } }],
                },
              } as Node,
            ]),
            props: { tabs: 'list' },
          },
          panel('x'),
          panel('y'),
        ]),
        state: [{ name: 'tab', values: ['x', 'y'], initial: 'x' }],
      },
    ])
  assert.deepEqual(at({ text: 'z' }), [])
  assert.deepEqual(at({ text: 'z', link: { url: 'https://a.example' } }), [
    'A tab list can only hold tabs, with no other buttons or links.',
  ])
})

test('a field that follows a site value may start elsewhere than its state', () => {
  const at = (bind?: object) =>
    said(
      [
        form([field('q', { input: 'checkbox' }, bind && { bind })], {
          state: [
            { name: 'agreed', values: 'on-off', initial: 'on', follows: 'q' },
          ],
        }),
      ],
      {
        values: [{ name: 'ok', type: 'boolean', initial: true, keep: 'tab' }],
      },
    )
  assert.deepEqual(at({ checked: { from: 'value', field: 'ok' } }), [])
  assert.deepEqual(at(), [
    'The state "agreed" starts as "on", but its field starts as "off".',
  ])
})

test('announce and query are for a page that runs: not a surface, not the editor', () => {
  const words = {
    ...text('t', 'x'),
    props: { level: 'p', runs: [{ text: 'x' }], announce: true },
  } as Node
  const values = [{ name: 'p', ...TEXT, query: 'n', pattern: 'a' }]
  assert.match(html([words], { values }), / data-say/)
  assert.match(html([words], { values }), / data-share=/)
  assert.ok(!/ data-say| data-share=/.test(html([words], { values }, 'edit')))
  const r = compileSurface(surfaceDoc(words), {
    registry: surfaceRegistry(),
    profile: PROFILE,
  })
  assert.deepEqual(!r.ok && r.problems.map(p => p.message), [
    'A surface announces its own changes: remove announce.',
  ])
})

test('each mistake has its own sentence', () => {
  const has = (list: string[], message: string) =>
    assert.ok(list.includes(message), JSON.stringify(list))
  has(
    said([], {
      values: [
        { name: 'a', ...TEXT, query: 'n', pattern: 'a' },
        { name: 'b', ...TEXT, query: 'n', pattern: 'a' },
      ],
    }),
    'Two values take "n" from the address: give each its own name.',
  )
  const values = [{ name: 'a', ...TEXT }]
  has(
    said(
      [
        form([
          field('q', {}, { bind: { checked: { from: 'value', field: 'a' } } }),
        ]),
      ],
      { values },
    ),
    'Only a checkbox and a switch bind "checked": bind "value".',
  )
  has(
    said([
      form([field('q', { input: 'radio', options })], {
        state: [{ ...ASKED, lasts: 3000 }],
      }),
    ]),
    'The state "asked" follows a field, so it cannot also have lasts.',
  )
  has(
    said([
      form([field('q', {}, { style: { base: { legend: { size: 20 } } } })]),
    ]),
    'legend styles the question of a radio: on this field use size.',
  )
  for (const input of ['checkbox', 'radio', 'switch', 'range'])
    has(
      said([form([field('q', { input, dir: 'ltr' })])]),
      'This control has no text of its own: set the direction on its block.',
    )
  has(
    said(
      [
        {
          ...node('h', 'column', [
            {
              ...node('b', 'button'),
              props: { label: 'x' },
              bind: { disabled: { from: 'value', field: 'a' } },
              style: {
                when: [{ state: 's', is: 'on', props: { disabled: true } }],
              },
            } as Node,
          ]),
          state: [{ name: 's', values: 'on-off', initial: 'off' }],
        },
      ],
      { values },
    ),
    'Both bind and a when entry set disabled: keep one.',
  )
})
