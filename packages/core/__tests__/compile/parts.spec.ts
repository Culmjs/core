import assert from 'node:assert/strict'
import test from 'node:test'
import { compilePage, type Node, type SiteDocument } from '../../src/index.ts'
import { BASE_PARTS } from '../../src/compile/gpuPolicy.ts'
import * as sources from '../../src/scripts/base.ts'
import * as scripts from '../../src/scripts/scriptsMin.ts'
import { counter, island, registryWith } from '../islandKit.ts'
import { node, sampleRegistry, siteWith, text } from '../kit.ts'
import { mail, openPopover } from './fixtures.ts'

const field = (id: string, props: object = {}, more: object = {}): Node =>
  ({
    ...node(id, 'field'),
    props: { label: id, post: id, ...props },
    ...more,
  }) as Node
const form = (fields: Node[], more: object = {}): Node =>
  ({
    ...node('fm', 'form', fields),
    props: { formId: 'F' },
    required: false,
    ...more,
  }) as Node
const button = (props: object, more: object = {}): Node =>
  ({ ...node('b', 'button'), props: { label: 'b', ...props }, ...more }) as Node
const popover = (props: object = {}): Node =>
  ({
    ...node('pop', 'box', [text('in', 'x')]),
    props: { layer: 'popover-auto', ...props },
  }) as Node
const dialog = {
  ...node('dlg', 'box', [text('dt', 'x')]),
  props: { layer: 'dialog', labelledBy: 'dt' },
} as Node
const needed = field('f', { required: true })
const value = (keep: string, more: object = {}) =>
  ({
    values: [{ name: 'q', type: 'text', initial: '', keep, ...more }],
  }) as Partial<SiteDocument>
const shown = {
  ...node('s', 'text'),
  props: {
    level: 'p',
    runs: [{ text: '', bind: { from: 'value', field: 'q' } }],
  },
} as Node
const onOff = (more: object = {}) => ({
  name: 'st',
  values: 'on-off',
  initial: 'off',
  ...more,
})
const hiddenBy = {
  base: { hidden: true },
  when: [{ state: 'st', is: 'on', decl: { hidden: false } }],
}
const click = { on: [{ on: 'click', do: { set: 'st', to: 'on' } }] }

/** For each part of the base script, pages that do not work without it. A new part needs a line here. */
const NEEDS: Record<string, [Node[], Partial<SiteDocument>?][]> = {
  OPEN: [[[openPopover()]]],
  EMAIL: [[[mail()]]],
  KEYS: [
    [
      [
        {
          ...node('k', 'row', [button({})]),
          props: { keys: 'arrows' },
        } as Node,
      ],
    ],
  ],
  SHORTCUT: [[[button({ shortcut: 'mod+b' })]]],
  HOVER: [
    [
      [
        button({ opens: 'pop', command: 'toggle-popover', openOn: 'hover' }),
        popover(),
      ],
    ],
  ],
  FORM: [
    [
      [
        {
          ...form([
            field(
              'f',
              { required: true },
              { style: hiddenBy, required: false },
            ),
            button({}, click),
          ]),
          state: [onOff()],
        } as Node,
      ],
    ],
    // a layer in the form, and its language's own words for a field that is empty or wrong
    ...[popover(), dialog].map((n): [Node[]] => [[form([needed, n])]]),
    ...['missing', 'wrong'].map((k): [Node[], Partial<SiteDocument>] => [
      [form([needed])],
      { languages: [{ code: 'en', labels: { [k]: 'Oh' } }] },
    ]),
  ],
  LAYER: [
    [
      [
        {
          ...node('h', 'column', [button({}, { ...click, style: hiddenBy })]),
          state: [onOff()],
        } as Node,
      ],
    ],
    // a menu folded into a details, and a dialog opened from a popover
    [[{ ...node('n', 'menu'), props: { as: 'dropdown' } } as Node]],
    [
      [
        {
          ...popover(),
          children: [button({ opens: 'dlg', command: 'show-modal' })],
        } as Node,
        dialog,
      ],
    ],
  ],
  FOLLOW: [
    // a state that follows a field, a `when` entry that marks a button, a bound field
    [[form([field('f')], { state: [onOff({ follows: 'f' })] })]],
    [
      [
        {
          ...node('h', 'column', [
            button(
              {},
              {
                style: {
                  when: [{ state: 'st', is: 'on', props: { current: true } }],
                },
              },
            ),
          ]),
          state: [onOff()],
        } as Node,
      ],
    ],
    [
      [
        form([
          field('f', {}, { bind: { value: { from: 'value', field: 'q' } } }),
        ]),
      ],
      value('view'),
    ],
  ],
  SAY: [
    [
      [{ ...shown, props: { ...shown.props, announce: true } } as Node],
      value('view'),
    ],
    [
      [
        {
          ...node('h', 'column', [button({}, click)]),
          state: [onOff({ lasts: 3000 })],
        } as Node,
      ],
    ],
  ],
  SHARE: [[[shown], value('tab', { query: 'n' })]],
  TABS: [[[shown], value('visits')]],
  BACK: [
    [[shown], value('visits')],
    [[shown], value('tab')],
    [
      [shown],
      {
        backends: [{ name: 'api', url: '/api' }],
        ...value('view'),
        values: [
          ...value('view').values!,
          {
            name: 'k',
            type: 'text',
            initial: '',
            keep: 'view',
            secret: { backend: 'api' },
          },
        ],
      } as Partial<SiteDocument>,
    ],
    // no value at all: a live block, and an island, whose source sends cookies
    ...[
      form([{ ...field('f'), props: { label: 'f', key: 'f' } } as Node], {
        props: {},
        live: { source: 'items', load: 'submit', send: { f: { field: 'f' } } },
      }),
      island('i'),
    ].map((n): [Node[], Partial<SiteDocument>] => [
      [n],
      {
        backends: [{ name: 'api', url: '/api' }],
        liveSources: [
          { name: 'items', backend: 'api', path: '/items', cookies: true },
        ],
      } as Partial<SiteDocument>,
    ]),
  ],
  DAYS: [[[form([field('f', { input: 'date', min: 'today' })])]]],
  READ: [
    [[text('part', 'x'), button({ current: 'auto', link: { url: '#part' } })]],
  ],
  FILM: [
    [
      [
        {
          ...node('reel', 'video'),
          props: { assetId: 'walk.mp4', muted: true, autoplay: true },
        } as Node,
      ],
    ],
  ],
  CALENDAR: [[[form([field('f', { input: 'date', calendar: 'persian' })])]]],
}

const code = (nodes: Node[], more: Partial<SiteDocument> = {}) => {
  const r = compilePage(siteWith(nodes, more), 'home', {
    registry: nodes.some(n => n.kind === 'island')
      ? registryWith(counter({ sources: ['items'] }))
      : sampleRegistry(),
    links: {
      page: s => s,
      file: id => `/f/${id}`,
      form: () => '/_forms',
    },
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return {
    html: r.html,
    base: r.scripts.find(s => s.name === 'base')?.code ?? '',
  }
}
const min = scripts as unknown as Record<string, string>

test('each part of the base script is on every kind of page that needs it, and on no plain one', () => {
  const plain = code([text('t', 'x')])
  for (const [name, pages] of Object.entries(NEEDS)) {
    const part = min[`${name}_SCRIPT`]!
    assert.ok(part, `${name}_SCRIPT is made`)
    assert.ok(!plain.html.includes(part), `${name} on a plain page`)
    for (const [i, [nodes, more]] of pages.entries()) {
      const r = code(nodes, more)
      assert.ok(
        r.base.includes(part),
        `${name} is missing on its page ${i + 1}`,
      )
      assert.ok(
        r.html.includes(part),
        `${name} is not in the HTML of page ${i + 1}`,
      )
    }
  }
})

test('no part is left out of the list above or of the policy', () => {
  const names = Object.keys(sources)
    .filter(k => k.endsWith('_SOURCE') && k !== 'BASE_SOURCE')
    .map(k => k.slice(0, -7))
  // the hover part is written in a file of its own (hoverHost.ts)
  assert.deepEqual([...names, 'HOVER'].sort(), Object.keys(NEEDS).sort())
  assert.deepEqual(
    // the first is the pattern script, on a page with a pattern alone
    BASE_PARTS.slice(1).sort(),
    Object.keys(NEEDS)
      .map(n => min[`${n}_SCRIPT`])
      .sort(),
  )
})
