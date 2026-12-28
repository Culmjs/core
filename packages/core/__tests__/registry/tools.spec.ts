import assert from 'node:assert/strict'
import { test } from 'node:test'
import { originsOf, toolsOf, validateSite } from '../../src/index.ts'
import type { Node, SiteDocument, TriggerDo } from '../../src/index.ts'
import { counter, island, registryWith } from '../islandKit.ts'
import {
  DEMO_PLUGIN,
  node,
  projectsList,
  siteWith,
  text,
  twoPages,
} from '../kit.ts'

const reg = registryWith(
  counter({
    acts: [
      {
        name: 'highlight',
        description: 'Highlight one bar.',
        class: 'page',
        input: [{ key: 'index', label: 'Bar number', type: 'number' }],
      },
      { name: 'total', description: 'Read the total.', class: 'read' },
    ],
  }),
)
const more = {
  backends: [{ name: 'api', url: 'https://api.example.com' }],
  values: [
    { name: 'q', type: 'text' as const, initial: '', keep: 'view' as const },
  ],
  liveSources: [
    { name: 'read', backend: 'api', path: '/r' },
    { name: 'write', backend: 'api', path: '/w', method: 'POST' as const },
  ],
}
const site = (kids: Node[], extra: Partial<SiteDocument> = {}) =>
  siteWith(kids, { ...more, ...extra })

const tool = (name: string) => ({ name, description: `Does ${name}.` })
const field = (id: string, props: Record<string, unknown>): Node => ({
  id,
  kind: 'field',
  name: id,
  slot: {},
  props: props as never,
})
const form = (id: string, kids: Node[], x: Partial<Node> = {}): Node => ({
  id,
  kind: 'form',
  name: id,
  slot: {},
  children: kids,
  ...x,
})
const button = (id: string, x: Partial<Node> = {}): Node => ({
  id,
  kind: 'button',
  name: id,
  slot: {},
  props: { label: id },
  ...x,
})
const column = (id: string, kids: Node[], x: Partial<Node> = {}): Node => ({
  ...node(id, 'column', kids),
  ...x,
})
const EVERYWHERE = { desktop: true as const, phone: true as const }
const HIDDEN = { base: { hidden: true } }

const list = (doc: SiteDocument, page = doc.pages[0]!.id) =>
  toolsOf(doc, reg, page)
/** The declared tool list of a document that today's validation accepts. */
const accepted = (doc: SiteDocument) => {
  assert.deepEqual(validateSite(doc, reg), [])
  return list(doc)
}
const reasons = (doc: SiteDocument) =>
  originsOf(doc, reg, doc.pages[0]!.id).map(f => [
    f.node.id,
    'reason' in f ? f.reason : f.origin.kind,
  ])
const str = (description: string) => ({ type: 'string', description })

test("a live form's parameters follow send, under the names send gives", () => {
  const doc = site([
    form(
      'f',
      [
        field('a', {
          key: 'mail',
          description: 'Your address',
          label: 'Email',
          required: true,
        }),
        field('b', { key: 'age', input: 'number', label: 'Age' }),
        field('c', { key: 'unread', label: 'Not sent' }),
        field('d', { label: 'No key' }),
        {
          ...field('e', { key: 'gone', label: 'Hidden' }),
          style: HIDDEN,
          required: false,
        },
      ],
      {
        tool: { ...tool('save'), confirm: 'visitor' },
        live: {
          source: 'write',
          load: 'submit',
          send: {
            who: { field: 'mail' },
            years: { field: 'age' },
            secretly: { field: 'gone' },
            fixed: { text: 'x' },
          },
        },
      },
    ),
  ])
  assert.deepEqual(accepted(doc), [
    {
      name: 'save',
      description: 'Does save.',
      class: 'send',
      node: 'f',
      confirm: 'visitor',
      input: {
        type: 'object',
        properties: {
          who: str('Your address'),
          years: { type: 'number', description: 'Age', multipleOf: 1 },
        },
        required: ['who'],
      },
    },
  ])
})

test("a static form's parameters follow posted names, with the description falling back", () => {
  const doc = site([
    form(
      'f',
      [
        field('a', { name: 'email', label: 'Email' }),
        field('b', { name: 'message', placeholder: 'Say hello' }),
        field('c', {
          name: 'subject',
          description: 'What it is about',
          label: 'Subject',
        }),
        {
          ...field('d', { name: 'name', label: 'x' }),
          hide: EVERYWHERE,
          required: false,
        },
      ],
      { tool: tool('contact') },
    ),
  ])
  const [t, ...rest] = accepted(doc)
  assert.equal(rest.length, 0)
  // no `website` trap and no hidden `form` input: neither is a node
  assert.deepEqual(t!.input, {
    type: 'object',
    properties: {
      email: { ...str('Email'), format: 'email' },
      message: str('Say hello'),
      subject: { ...str('What it is about'), maxLength: 200 },
    },
  })
  assert.equal(t!.class, 'send')
})

test('a trigger-loaded tool records fire, and is read only for a GET with quiet replies', () => {
  const doc = (source: string, then?: unknown[]) =>
    site([
      form(
        'f',
        [
          field('a', { key: 'term', label: 'Term' }),
          button('go', {
            on: [{ on: 'click', do: { load: 'f' } }],
          }),
        ],
        {
          tool: tool('find'),
          state: [{ name: 'seen', values: 'on-off', initial: 'off' }],
          live: {
            source,
            load: 'trigger',
            send: { q: { field: 'term' } },
            ...(then ? { then: then as never } : {}),
          },
        },
      ),
    ])
  assert.deepEqual(accepted(doc('read')), [
    {
      name: 'find',
      description: 'Does find.',
      class: 'read',
      node: 'f',
      fire: 'go',
      input: { type: 'object', properties: { q: str('Term') } },
    },
  ])
  assert.equal(accepted(doc('write'))[0]!.class, 'send')
  // a state it shows may hide a form that waits
  assert.equal(
    accepted(doc('read', [{ show: 'seen', is: 'on' }]))[0]!.class,
    'page',
  )
  // `confirm` belongs to a form tool: here it is not carried over
  const confirmed = doc('read')
  confirmed.pages[0]!.root.children![0]!.tool!.confirm = 'visitor'
  assert.equal('confirm' in list(confirmed)[0]!, false)
  for (const reply of [
    { store: 'q', field: 'q' },
    { clear: 'q' },
    { goTo: 'home' },
  ])
    assert.equal(accepted(doc('read', [reply]))[0]!.class, 'send')
  const failed = doc('read')
  failed.pages[0]!.root.children![0]!.live!.else = [{ clear: 'q' }]
  assert.equal(accepted(failed)[0]!.class, 'send')
})

test('a submit trigger on a form can fire a trigger-loaded node', () => {
  const doc = site([
    form('f', [field('a', { key: 'term', label: 'Term' })], {
      on: [{ on: 'submit', do: { load: 'out' } }],
    }),
    column('out', [], {
      tool: tool('refresh'),
      live: { source: 'read', load: 'trigger' },
    }),
  ])
  const [t] = accepted(doc)
  assert.deepEqual([t!.node, t!.fire, t!.class], ['out', 'f', 'read'])
})

test('a declaration on a use inside a component is reported once', () => {
  const use = (id: string, component: string): Node => ({
    id,
    kind: 'instance',
    name: id,
    slot: {},
    component,
  })
  const card = (id: string, root: Node) => ({
    id,
    name: id,
    root,
    props: [],
    variants: [],
  })
  const doc = site([use('u1', 'outer'), use('u2', 'outer')], {
    components: [
      card(
        'outer',
        column('o', [{ ...use('in', 'leaf'), tool: tool('lost') }]),
      ),
      card('leaf', text('l', 'x')),
    ],
  })
  assert.deepEqual(reasons(doc), [['in', 'noOrigin']])
})

test('a click trigger that changes the page has an empty input', () => {
  const doc = site([
    column(
      'box',
      [
        button('set', {
          tool: tool('a'),
          on: [{ on: 'click', do: { set: 'tab', to: 'two' } }],
        }),
        button('toggle', {
          tool: tool('b'),
          on: [{ on: 'click', do: { toggle: 'menu' } }],
        }),
        button('step', {
          tool: tool('c'),
          on: [
            {
              on: 'click',
              do: { step: 'tab', by: 1, over: ['one', 'two'] },
            },
          ],
        }),
        button('scroll', {
          tool: tool('d'),
          on: [{ on: 'click', do: { scrollTo: 'box' } }],
        }),
        button('open', {
          tool: tool('e'),
          on: [{ on: 'click', do: { open: 'layer' } }],
        }),
        button('close', {
          tool: tool('f'),
          on: [{ on: 'click', do: { close: 'layer' } }],
        }),
        column('layer', [text('t', 'x')], { props: { layer: 'popover-auto' } }),
      ],
      {
        state: [
          { name: 'tab', values: ['one', 'two'], initial: 'one' },
          { name: 'menu', values: 'on-off', initial: 'off' },
        ],
      },
    ),
  ])
  const tools = accepted(doc)
  assert.deepEqual(
    tools.map(t => [t.name, t.node, t.class]),
    [
      ['a', 'set', 'page'],
      ['b', 'toggle', 'page'],
      ['c', 'step', 'page'],
      ['d', 'scroll', 'page'],
      ['e', 'open', 'page'],
      ['f', 'close', 'page'],
    ],
  )
  for (const t of tools)
    assert.deepEqual(t.input, { type: 'object', properties: {} })
})

test('open and close count only where the browser runs the command itself', () => {
  const doc = site([
    button('b', {
      tool: tool('a'),
      props: { label: 'b', command: 'show-modal', opens: 'layer' },
      on: [{ on: 'click', do: { open: 'layer' } }],
    }),
    button('c', {
      tool: tool('c'),
      on: [{ on: 'click', do: { open: 'plain' } }],
    }),
    column('layer', [], { props: { layer: 'dialog' } }),
    column('plain', []),
  ])
  assert.deepEqual(reasons(doc), [
    ['b', 'notOffered'],
    ['c', 'notOffered'],
  ])
})

/** A list of three-row chunks, with `x` as the one button that has a tool. */
const withList = (x: Partial<Node>) =>
  site([
    { ...projectsList('pl'), props: { chunk: 3 } },
    button('b1', { tool: tool('b1'), ...x }),
  ])
const known = registryWith(counter(), 'in-page', {
  sources: DEMO_PLUGIN.sources,
})

test('filter, more, turn and scheme buttons are page tools; copy is not', () => {
  const dos: TriggerDo[] = [
    { filter: 'pl' },
    { more: 'pl' },
    { turn: 'pl', by: 1 },
    { scheme: 'toggle' },
  ]
  for (const d of dos) {
    const doc = withList({ on: [{ on: 'click', do: d }] })
    const [f] = originsOf(doc, known, doc.pages[0]!.id)
    assert.equal(f!.node.id, 'b1')
    assert.equal('origin' in f! && f.origin.kind, 'clickTrigger', String(d))
    assert.deepEqual(validateSite(doc, known), [])
    assert.deepEqual(toolsOf(doc, known, doc.pages[0]!.id), [
      {
        name: 'b1',
        description: 'Does b1.',
        class: 'page',
        node: 'b1',
        input: { type: 'object', properties: {} },
      },
    ])
  }
  for (const copy of ['address', 'pl']) {
    const doc = withList({ on: [{ on: 'click', do: { copy } }] })
    assert.deepEqual(reasons(doc).slice(-1), [['b1', 'notOffered']])
    assert.deepEqual(
      validateSite(doc, known).map(p => [p.nodeId, p.message]),
      [
        [
          'b1',
          'Its triggers or form setting cannot run a tool: that takes a click trigger that only changes the page (a set, toggle, step, scrollTo, goTo, filter, more, turn, sort or scheme), a link, a button that opens or closes a layer, or a form that posts with no submit trigger or live part.',
        ],
      ],
    )
  }
})

test('a filter button is refused when hidden or when it has a link', () => {
  const on = [{ on: 'click' as const, do: { filter: 'pl' } }]
  const hidden = withList({ on, style: HIDDEN })
  assert.deepEqual(
    validateSite(hidden, known).map(p => [p.nodeId, p.message]),
    [['b1', 'It is hidden on every layout, so it offers nothing.']],
  )
  const linked = withList({
    on,
    props: { label: 'b1', link: { url: 'https://x.org' } },
  })
  assert.deepEqual(
    originsOf(linked, known, linked.pages[0]!.id).map(f =>
      'reason' in f ? f.reason : f.origin.kind,
    ),
    ['secondTrigger'],
  )
})

test('an offered act takes its words and class from the island', () => {
  const doc = site([island('chart', {}, { acts: ['highlight', 'total'] })])
  assert.deepEqual(accepted(doc), [
    {
      name: 'highlight',
      description: 'Highlight one bar.',
      class: 'page',
      node: 'chart',
      input: {
        type: 'object',
        properties: { index: { type: 'number', description: 'Bar number' } },
      },
    },
    {
      name: 'total',
      description: 'Read the total.',
      class: 'read',
      node: 'chart',
      input: { type: 'object', properties: {} },
    },
  ])
})

test('header and footer tools appear on every page, whether or not tools are on', () => {
  const press = (id: string) =>
    button(id, {
      tool: tool(id),
      on: [{ on: 'click', do: { scrollTo: id } }],
    })
  const doc = twoPages([press('home1')], [press('about1')])
  doc.header.children = [press('head')]
  doc.footer.children = [press('foot')]
  const names = (page: string) => list(doc, page).map(t => t.name)
  assert.deepEqual(validateSite(doc, reg), [])
  assert.deepEqual(names(doc.pages[0]!.id), ['head', 'home1', 'foot'])
  assert.deepEqual(names('about'), ['head', 'about1', 'foot'])
  assert.deepEqual(names('nope'), [])
  assert.deepEqual(list({ ...doc, agents: { tools: true } }), list(doc))
})

test('a component part is found under its composed id, with its uses, repeat and hiding', () => {
  const use = (id: string): Node => ({
    id,
    kind: 'instance',
    name: id,
    slot: {},
    component: 'card',
  })
  const part = button('go', {
    tool: tool('go'),
    on: [{ on: 'click', do: { scrollTo: 'go' } }],
  })
  const own = (id: string) =>
    button(id, {
      tool: tool(id),
      on: [{ on: 'click', do: { scrollTo: id } }],
    })
  const doc = site(
    [
      use('u1'),
      use('u2'),
      column('rep', [own('inrep')], { repeat: { source: 'x' } }),
      column('gone', [own('hid')], { style: HIDDEN }),
      { ...own('some'), hide: { phone: true } },
      { ...use('u3'), component: 'one' },
      { ...use('u4'), tool: tool('lost') },
    ],
    {
      components: [
        { id: 'card', name: 'Card', root: part, props: [], variants: [] },
        { id: 'one', name: 'One', root: own('solo'), props: [], variants: [] },
      ],
    },
  )
  const found = originsOf(doc, reg, doc.pages[0]!.id)
  assert.deepEqual(
    found.map(f => [f.node.id, f.uses, f.inRepeat, f.hidden]),
    [
      // a tool written on a use is dropped by the unroll, so it is reported
      ['u4', 1, false, false],
      ['u1', 3, false, false],
      ['u2', 3, false, false],
      ['inrep', 1, true, false],
      ['hid', 1, false, true],
      ['some', 1, false, false],
      ['u3', 1, false, false],
      ['u4', 3, false, false],
    ],
  )
  assert.equal((found[0] as { reason: string }).reason, 'noOrigin')
})

test('each declaration with no single origin has its reason, is left out, and nothing throws', () => {
  const click = (to: string) => ({ on: 'click' as const, do: { scrollTo: to } })
  const loads = (id: string) => ({ on: 'click' as const, do: { load: id } })
  const lazy = (id: string, x: Partial<Node> = {}) =>
    column(id, [], {
      tool: tool(id),
      live: { source: 'read', load: 'trigger' },
      ...x,
    })
  const doc = site([
    text('plain', 'x', { tool: tool('a') }),
    button('away', {
      tool: tool('b'),
      on: [{ on: 'click', do: { goTo: { url: 'https://x.org/' } } }],
    }),
    button('twice', {
      tool: tool('c'),
      on: [click('plain'), click('away')],
    }),
    button('both', {
      tool: tool('d'),
      on: [click('plain')],
      live: { source: 'read', load: 'trigger' },
    }),
    button('fb', { on: [loads('both')] }),
    lazy('nofire'),
    lazy('many'),
    button('m1', { on: [loads('many')] }),
    button('m2', { on: [loads('many')] }),
    lazy('second'),
    button('s1', { on: [loads('second'), click('plain')] }),
    form('posted', [], {
      tool: tool('e'),
      on: [{ on: 'submit', do: { value: 'q', to: 'x' } }],
    }),
    form(
      'shared',
      [
        field('x1', { name: 'name', label: 'First' }),
        field('x2', { label: 'Last' }),
      ],
      { tool: tool('f') },
    ),
    form('twin', [field('z1', { key: 'k', label: 'Name' })], {
      tool: tool('k'),
      live: {
        source: 'write',
        load: 'submit',
        send: { first: { field: 'k' }, second: { field: 'k' } },
      },
    }),
    form('bare', [field('y1', { name: 'email' })], { tool: tool('g') }),
    form(
      'signin',
      [
        field('p1', { name: 'email', label: 'Email' }),
        column('inner', [
          field('p2', { input: 'password', label: 'Password' }),
        ]),
        button('peek', { tool: tool('i'), on: [click('plain')] }),
      ],
      { tool: tool('h') },
    ),
    island('noisland', { island: 'nope' }, { acts: ['total'] }),
    column('notisland', [], { acts: ['total'] }),
    island('beside', {}, { acts: ['total'], tool: tool('j') }),
    island('unknown', {}, { acts: ['nope'] }),
  ])
  assert.deepEqual(reasons(doc), [
    ['plain', 'noOrigin'],
    ['away', 'linkAway'],
    ['twice', 'secondTrigger'],
    ['both', 'manyOrigins'],
    ['nofire', 'noFire'],
    ['many', 'manyFires'],
    ['second', 'fireSecondTrigger'],
    ['posted', 'notOffered'],
    ['shared', 'sharedName'],
    ['twin', 'sharedControl'],
    ['bare', 'undescribed'],
    ['signin', 'password'],
    ['peek', 'password'],
    ['noisland', 'actsNotIsland'],
    ['notisland', 'actsNotIsland'],
    ['beside', 'actsAndTool'],
    ['unknown', 'actUndeclared'],
  ])
  const fields = originsOf(doc, reg, doc.pages[0]!.id).flatMap(f =>
    'reason' in f && f.field ? [[f.node.id, f.field.id]] : [],
  )
  assert.deepEqual(fields, [
    ['shared', 'x2'],
    ['twin', 'z1'],
    ['bare', 'y1'],
    ['signin', 'p2'],
    ['peek', 'p2'],
  ])
  assert.deepEqual(list(doc), [])
  const broken = site([
    { ...text('t', 'x'), tool: null as never },
    button('n', { tool: tool('n'), on: [null as never] }),
  ])
  assert.deepEqual(list(broken), [])
  assert.deepEqual(toolsOf({} as never, reg, 'home'), [])
})

test('an island whose acts are declared wrongly offers none', () => {
  const bad = registryWith(counter({ acts: 'all' as never }))
  const doc = site([island('chart', {}, { acts: ['highlight'] })])
  const [f] = originsOf(doc, bad, doc.pages[0]!.id)
  assert.equal((f as { reason: string }).reason, 'badIsland')
  assert.deepEqual(toolsOf(doc, bad, doc.pages[0]!.id), [])
})

// ---- a second action beside the tool

const scroll = { on: 'click' as const, do: { scrollTo: 'x' } }
const lazyOut = () =>
  column('out', [], {
    tool: tool('refresh'),
    live: { source: 'read', load: 'trigger' },
  })
const fireButton = (x: Partial<Node>) =>
  button('go', { on: [{ on: 'click', do: { load: 'out' } }], ...x })
/** Props, or a binding, that make a click on a button do something of its own. */
const SECOND: Partial<Node>[] = [
  { props: { label: 'b', link: { url: 'https://x.org' } } },
  { bind: { link: { from: 'site', field: 'url' } } },
  { props: { label: 'b', command: 'show-modal', opens: 'layer' } },
]
const layer = () => column('layer', [], { props: { layer: 'dialog' } })
/** Refused with a reason, and not listed. */
const refused = (doc: SiteDocument, expected: unknown[]) => {
  assert.deepEqual(reasons(doc), expected)
  assert.deepEqual(list(doc), [])
}

test('an offered button with a link or a command of its own is refused', () => {
  for (const x of SECOND)
    refused(
      site([
        button('b', { tool: tool('a'), on: [scroll], ...x }),
        text('x', 'x'),
        layer(),
      ]),
      [['b', 'secondTrigger']],
    )
})

test('a fire button with a link or a command of its own is refused', () => {
  for (const x of SECOND)
    refused(site([fireButton(x), lazyOut(), layer()]), [
      ['out', 'fireSecondTrigger'],
    ])
})

test('a live form with a submit trigger of its own is refused', () => {
  refused(
    site([
      form('f', [], {
        tool: tool('save'),
        live: { source: 'write', load: 'submit' },
        on: [{ on: 'submit', do: { goTo: { page: '/' } } }],
      }),
    ]),
    [['f', 'secondTrigger']],
  )
})

test("a password in the fire node's form refuses the tool", () => {
  const password = field('pw', { input: 'password', label: 'Password' })
  const signin = form('signin', [password], {
    on: [{ on: 'submit', do: { load: 'out' } }],
  })
  const inside = form('signin', [password, fireButton({})])
  // two fire nodes as well: the password is what is reported
  const twice = [signin, fireButton({}), lazyOut()]
  for (const kids of [[signin, lazyOut()], [inside, lazyOut()], twice]) {
    const doc = site(kids)
    refused(doc, [['out', 'password']])
    const [f] = originsOf(doc, reg, doc.pages[0]!.id)
    assert.equal((f as { field?: Node }).field?.id, 'pw')
  }
})

test('nested forms: any enclosing password refuses; parameters still come from the nearest form', () => {
  const nest = (first: Node) =>
    site([
      form('outer', [
        first,
        column('col', [
          form('f', [field('a', { name: 'email', label: 'Email' })], {
            tool: tool('save'),
          }),
        ]),
      ]),
    ])
  refused(nest(field('pw', { input: 'password', label: 'Password' })), [
    ['f', 'password'],
  ])
  assert.deepEqual(
    list(nest(field('o', { name: 'other', label: 'Other' }))).map(t =>
      Object.keys(t.input.properties),
    ),
    [['email']],
  )
})

test('a fire form that runs its own live load on submit is refused', () => {
  const doc = site([
    form('f', [], {
      live: { source: 'write', load: 'submit' },
      on: [{ on: 'submit', do: { load: 'out' } }],
    }),
    lazyOut(),
  ])
  assert.deepEqual(
    validateSite(doc, reg).map(p => [p.code, p.nodeId]),
    [['INVALID_NODE', 'out']],
  )
  refused(doc, [['out', 'fireSecondTrigger']])
})
