import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Ajv2020 } from 'ajv/dist/2020.js'
import { walk } from '../../src/document/tree.ts'
import { toolPlans, toolsOf, validateSite } from '../../src/index.ts'
import { defaultSiteStyles } from '../../src/style/siteStyles.ts'
import { unseenValues } from '../../src/validate/sentValues.ts'
import type { Node, SiteDocument } from '../../src/index.ts'
import { SITE } from '../../src/validate/siteChecks.ts'
import { counter, island, registryWith } from '../islandKit.ts'
import { DEMO_PLUGIN, node, siteWith, text, twoPages } from '../kit.ts'

const reg = registryWith(
  counter({
    acts: [{ name: 'total', description: 'Read the total.', class: 'read' }],
  }),
)
/** Knows the `projects` source: with an unknown one the tool checks never run. */
const known = registryWith(counter(), 'in-page', {
  sources: DEMO_PLUGIN.sources,
})
const site = (kids: Node[], extra: Partial<SiteDocument> = {}) =>
  siteWith(kids, {
    backends: [{ name: 'api', url: 'https://api.example.com' }],
    liveSources: [{ name: 'read', backend: 'api', path: '/r' }],
    ...extra,
  })
const without = (o: object, ...keys: string[]) =>
  Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)))
/** `toolPlans`, held on every page to be `toolsOf` with how each is performed added. */
const plansOf = (doc: SiteDocument, registry = reg) =>
  doc.pages.flatMap(p => {
    const plans = toolPlans(doc, registry, p.id)
    assert.deepEqual(
      plans.map(p =>
        without(
          p,
          'kind',
          'live',
          'params',
          'state',
          'act',
          'values',
          'goes',
          'asks',
          'verb',
          'rows',
        ),
      ),
      toolsOf(doc, registry, p.id),
    )
    return plans
  })
const found = (doc: SiteDocument) => {
  plansOf(doc)
  return validateSite(doc, reg).map(p => [p.code, p.nodeId])
}
const bad = (id: string) => ['INVALID_NODE', id]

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
const scroll = { on: 'click' as const, do: { scrollTo: 'x' } }
const loads = { on: 'click' as const, do: { load: 'out' } }
const button = (id: string, x: Partial<Node> = {}): Node => ({
  id,
  kind: 'button',
  name: id,
  slot: {},
  props: { label: id },
  ...x,
})
/** An accepted click-trigger tool; `x` is what a test breaks. */
const press = (id: string, x: Partial<Node> = {}) =>
  button(id, {
    tool: tool(id),
    on: [{ on: 'click', do: { scrollTo: id } }],
    ...x,
  })
const lazy = (x: Partial<Node> = {}): Node => ({
  ...node('out', 'column', []),
  tool: tool('refresh'),
  live: { source: 'read', load: 'trigger' },
  ...x,
})
const use = (id: string, x: Partial<Node> = {}): Node => ({
  id,
  kind: 'instance',
  name: id,
  slot: {},
  component: 'card',
  ...x,
})
const card = (root: Node) => ({
  components: [{ id: 'card', name: 'Card', root, props: [], variants: [] }],
})
const x = text('x', 'x')

test('each origin is accepted', () => {
  const email = () => field('a', { key: 'a', name: 'email', label: 'Email' })
  const doc = site([
    x,
    form('live', [email()], {
      tool: { ...tool('save'), confirm: 'visitor' },
      live: { source: 'read', load: 'submit', send: { q: { field: 'a' } } },
    }),
    form('posted', [field('c', { name: 'email', label: 'Email' })], {
      tool: { ...tool('contact'), confirm: 'visitor' },
    }),
    lazy(),
    button('go', { on: [loads] }),
    press('b'),
    island('chart', {}, { acts: ['total'] }),
    use('u1'),
  ])
  Object.assign(doc, card(press('part')))
  assert.deepEqual(found(doc), [])
})

test('a declaration with no single origin is refused, on its node', () => {
  const cases: [Node[], string][] = [
    [[text('t', 'x', { tool: tool('a') })], 't'],
    [[press('b', { live: { source: 'read', load: 'trigger' } }), lazy()], 'b'],
    [
      [
        press('b', {
          on: [{ on: 'click', do: { goTo: { url: 'https://x.org/' } } }],
        }),
      ],
      'b',
    ],
    [[press('b', { on: [scroll, scroll] })], 'b'],
    [[lazy()], 'out'],
    [
      [lazy(), button('g', { on: [loads] }), button('h', { on: [loads] })],
      'out',
    ],
    [[lazy(), button('g', { on: [loads, scroll] })], 'out'],
    [[use('u1', { tool: tool('lost') })], 'u1'],
  ]
  for (const [kids, id] of cases) {
    const doc = site([x, ...kids], card(text('part', 'x')))
    // a button that is both a click tool and a live node has its own live problems
    const got = found(doc).filter(p => p[1] === id)
    assert.deepEqual(got, [bad(id)], JSON.stringify(kids))
  }
})

test('a static form whose visible fields share a posted name is refused', () => {
  const fields = [field('a', { label: 'First' }), field('b', { label: 'Last' })]
  assert.deepEqual(found(site([form('f', fields, { tool: tool('f') })])), [
    bad('b'),
  ])
})

test('a parameter with no description, label or placeholder is refused', () => {
  const doc = site([
    form('f', [field('a', { name: 'email' })], { tool: tool('f') }),
  ])
  assert.deepEqual(found(doc), [bad('a')])
})

test('a password in the form is a policy violation, on whichever node carries the tool', () => {
  const doc = site([
    x,
    form(
      'f',
      [field('p', { input: 'password', label: 'Password' }), press('peek')],
      { tool: tool('signin') },
    ),
  ])
  assert.deepEqual(found(doc), [
    ['POLICY_VIOLATION', 'f'],
    ['POLICY_VIOLATION', 'peek'],
  ])
  const fired = site([
    form('f', [field('p', { input: 'password', label: 'Password' })], {
      on: [{ on: 'submit', do: { load: 'out' } }],
    }),
    lazy(),
  ])
  assert.deepEqual(found(fired), [['POLICY_VIOLATION', 'out']])
})

const agree = (props: Record<string, unknown> = {}) =>
  field('c', { key: 'c', input: 'checkbox', label: 'Agree', ...props })
const told = (doc: SiteDocument) =>
  validateSite(doc, reg).map(p => `${p.nodeId} ${p.path} ${p.message}`)

test('an optional checkbox and switch are a boolean and a radio is one of its values; in a form that waits the radio is not required', () => {
  const rooms = [
    { value: 'bar', label: 'The bar' },
    { value: 'hall', label: 'hall' },
  ]
  const doc = (confirm?: 'visitor') =>
    site([
      x,
      form(
        'f',
        [
          agree(),
          field('s', {
            name: 'subject',
            input: 'switch',
            label: 'News',
            checked: true,
          }),
          field('r', {
            name: 'message',
            input: 'radio',
            label: 'Room',
            required: true,
            value: 'hall',
            options: rooms,
          }),
          press('peek'),
        ],
        { tool: { ...tool('go'), ...(confirm && { confirm }) } },
      ),
    ])
  assert.deepEqual(found(doc()), [])
  const input = toolsOf(doc(), reg, 'home')[0]!.input
  assert.deepEqual(input, {
    type: 'object',
    properties: {
      name: { type: 'boolean', description: 'Agree', default: false },
      subject: { type: 'boolean', description: 'News', default: true },
      message: {
        type: 'string',
        // a label that is the value is not said twice
        description: 'Room (bar = The bar)',
        enum: ['bar', 'hall'],
        default: 'hall',
      },
    },
    required: ['message'],
  })
  assert.deepEqual(found(doc('visitor')), [])
  const waits = toolsOf(doc('visitor'), reg, 'home')[0]!.input
  assert.equal(waits.required, undefined)
  assert.equal(
    waits.properties.message!.description,
    'Room (bar = The bar) Left out, the visitor chooses.',
  )
  // a disabled one is no parameter
  const off = doc()
  walk(off.pages[0]!.root, n => {
    if (n.kind === 'field') n.props!.disabled = true
  })
  assert.deepEqual(toolsOf(off, reg, 'home')[0]!.input.properties, {})
})

test('a required checkbox or switch is the visitor’s: the form must wait, and its tool names the box and has no parameter for it', () => {
  const live = { source: 'read', load: 'submit', send: { c: { field: 'c' } } }
  for (const part of ['checkbox', 'switch'])
    for (const kind of [{}, { live }] as Partial<Node>[]) {
      const doc = (confirm: object, props = {}) =>
        site([
          form(
            'f',
            [
              agree({ input: part, required: true, ...props }),
              field('m', { key: 'm', name: 'email', label: 'Mail' }),
            ],
            { ...kind, tool: { ...tool('go'), ...confirm } },
          ),
        ])
      const said = told(doc({}))
      assert.equal(said.length, 1)
      assert.match(
        said[0]!,
        /^f tool .*required checkbox or switch.*confirm: "visitor".*\(field "Agree", id "c"\)\.$/,
      )
      assert.deepEqual(toolsOf(doc({}), reg, 'home'), [])

      // the label, also when a description stands in for it elsewhere
      const waits = doc({ confirm: 'visitor' }, { description: 'Tick this.' })
      assert.deepEqual(found(waits), [])
      const { input } = toolsOf(waits, reg, 'home')[0]!
      assert.equal(
        input.description,
        'Only the visitor can set, on the page: "Agree".',
      )
      assert.ok(!JSON.stringify(input.properties).includes('boolean'))
      assert.equal(input.required, undefined)
      // a disabled one asks nothing
      assert.deepEqual(found(doc({}, { disabled: true })), [])
    }
})

test('a trigger-loaded tool whose form holds a required checkbox is refused: it cannot wait', () => {
  const inside = form('f', [
    agree({ required: true }),
    lazy(),
    button('go', { on: [loads] }),
  ])
  assert.match(
    told(site([inside])).join(),
    /^out tool .*\(field "Agree", id "c"\)\.$/,
  )
  const by = form('f', [agree({ required: true }), button('b')], {
    on: [{ on: 'submit', do: { load: 'out' } }],
  })
  assert.match(
    told(site([lazy(), by])).join(),
    /^out tool .*\(field "Agree", id "c"\)\.$/,
  )
  // a plain click on a button of another form does not ask the form
  const apart = form('f', [
    agree({ required: true }),
    button('go', { on: [loads], props: { label: 'go', type: 'button' } }),
  ])
  assert.deepEqual(found(site([lazy(), apart])), [])
})

test('a live form with a required field outside send builds and says the visitor sets it; a radio is refused unless the form waits or it starts with a value', () => {
  const doc = (props: object, confirm = {}) =>
    site([
      form(
        'f',
        [
          field('m', { key: 'm', label: 'Mail' }),
          field('n', { key: 'n', label: 'Name', required: true, ...props }),
        ],
        {
          tool: { ...tool('go'), ...confirm },
          live: { source: 'read', load: 'submit', send: { m: { field: 'm' } } },
        },
      ),
    ])
  const says = (d: SiteDocument) =>
    toolsOf(d, reg, 'home')[0]!.input.description
  const options = [{ value: 'a', label: 'A' }]
  for (const props of [{}, { input: 'select', options }, { input: 'number' }]) {
    assert.deepEqual(found(doc(props)), [], JSON.stringify(props))
    assert.equal(
      says(doc(props)),
      'Only the visitor can set, on the page: "Name".',
    )
  }
  // one with no words of its own still builds
  for (const confirm of [{}, { confirm: 'visitor' }]) {
    assert.deepEqual(told(doc({ label: '' }, confirm)), [])
    assert.equal(says(doc({ label: '' }, confirm)), undefined)
  }
  const radio = { input: 'radio', options }
  assert.match(
    told(doc(radio)).join(),
    /^f tool .*add it to live\.send.*confirm: "visitor".*\(field "Name", id "n"\)\.$/,
  )
  for (const props of [
    { value: 'x' },
    { ...radio, value: 'a' },
    { required: false },
    { disabled: true },
    { input: 'range' },
  ])
    assert.deepEqual(found(doc(props)), [], JSON.stringify(props))
  const waits = doc(radio, { confirm: 'visitor' })
  assert.deepEqual(found(waits), [])
  assert.equal(says(waits), 'Only the visitor can set, on the page: "Name".')
})

test('a subject says the length the browser holds a visitor to', () => {
  const doc = site([
    form('f', [field('s', { name: 'subject', label: 'Subject' })], {
      tool: tool('go'),
    }),
  ])
  assert.equal(
    toolsOf(doc, reg, 'home')[0]!.input.properties.subject!.maxLength,
    200,
  )
})

test('a select says the words of its choices and their groups, and a field the value it starts with and an address its format', () => {
  const doc = site([
    x,
    form(
      'f',
      [
        field('s', {
          input: 'select',
          label: 'Table',
          value: 'b',
          options: [
            { value: 'a', label: 'The counter', group: 'Lamp Room' },
            { value: 'b', label: 'b' },
          ],
        }),
        field('e', { name: 'email', label: 'Email' }),
        field('n', {
          name: 'subject',
          input: 'number',
          label: 'Guests',
          min: 1,
          value: '2',
        }),
        field('m', { name: 'message', input: 'email', label: 'Copy to' }),
      ],
      { tool: tool('go') },
    ),
  ])
  assert.deepEqual(found(doc), [])
  assert.deepEqual(toolsOf(doc, reg, 'home')[0]!.input.properties, {
    name: {
      type: 'string',
      description: 'Table (a = Lamp Room: The counter)',
      enum: ['', 'a', 'b'],
      default: 'b',
    },
    email: { type: 'string', description: 'Email', format: 'email' },
    subject: {
      type: 'number',
      description: 'Guests',
      minimum: 1,
      multipleOf: 1,
      default: 2,
    },
    message: { type: 'string', description: 'Copy to', format: 'email' },
  })
})

test('a slider with no value says where the browser puts it', () => {
  const starts = (props: Record<string, unknown>) => {
    const doc = site([
      form('f', [field('s', { input: 'range', label: 'Size', ...props })], {
        tool: tool('go'),
      }),
    ])
    assert.deepEqual(found(doc), [])
    return toolsOf(doc, reg, 'home')[0]!.input.properties.name!.default
  }
  // each as Chrome writes it
  assert.equal(starts({}), 50)
  assert.equal(starts({ value: 7 }), 7)
  assert.equal(starts({ min: 1, max: 4 }), 3)
  assert.equal(starts({ min: 0, max: 10, step: 4 }), 4)
  assert.equal(starts({ min: 0, max: 5, step: 4 }), 4)
  assert.equal(starts({ min: 0, max: 0.7, step: 0.1 }), 0.4)
  assert.equal(starts({ min: 0, max: 3, step: 5 }), 0)
})

test('a password still refuses the tool; a select and a number keep their choices and bounds', () => {
  // a password beside a checkbox still says password
  const both = site([
    x,
    form(
      'f',
      [
        field('c', { input: 'checkbox', name: 'subject', label: 'Agree' }),
        field('p', { input: 'password', label: 'Password' }),
      ],
      { tool: tool('go') },
    ),
  ])
  assert.deepEqual(
    validateSite(both, reg).map(p => p.code),
    ['POLICY_VIOLATION'],
  )
  const ok = site([
    x,
    form(
      'f',
      [
        field('s', {
          name: 'subject',
          input: 'select',
          label: 'Topic',
          options: [
            { value: 'a', label: 'A' },
            { value: 'b', label: 'B' },
          ],
        }),
        field('n', {
          name: 'message',
          input: 'number',
          label: 'Count',
          min: 1,
          max: 9,
        }),
        field('d', { input: 'date', label: 'Day', min: '2026-01-01' }),
      ],
      { tool: tool('go') },
    ),
  ])
  assert.deepEqual(found(ok), [])
  const input = toolsOf(ok, reg, 'home')[0]!.input as {
    properties: Record<string, Record<string, unknown>>
  }
  // an optional select can be cleared with the blank value, as a visitor clears it
  assert.deepEqual(input.properties.subject!.enum, ['', 'a', 'b'])
  const must = structuredClone(ok)
  walk(must.pages[0]!.root, n => {
    if (n.id === 's') n.props!.required = true
  })
  assert.deepEqual(
    (toolsOf(must, reg, 'home')[0]!.input as typeof input).properties.subject!
      .enum,
    ['a', 'b'],
  )
  assert.deepEqual(input.properties.message, {
    type: 'number',
    description: 'Count',
    minimum: 1,
    maximum: 9,
    multipleOf: 1,
  })
  assert.deepEqual(Object.keys(input.properties.name!), [
    'type',
    'description',
    'format',
  ])
})

test('a form tool schema types a field by its input, and states a date format and a step', () => {
  const props = {
    n: { input: 'number', label: 'N', step: 0.5 },
    m: { input: 'number', label: 'M', min: 0.25, max: 5, step: 0.5 },
    d: { input: 'date', label: 'Day', min: '2026-01-01', max: '2026-12-31' },
    e: { input: 'date', label: 'End' },
  }
  const doc = site([
    x,
    form(
      'f',
      Object.entries(props).map(([id, p], i) =>
        field(id, { ...p, name: ['name', 'email', 'message', 'subject'][i] }),
      ),
      { tool: tool('go') },
    ),
  ])
  assert.deepEqual(found(doc), [])
  const input = toolsOf(doc, reg, 'home')[0]!.input as {
    properties: Record<string, Record<string, unknown>>
  }
  const { name: a, email: b, message: c, subject: d } = input.properties
  assert.deepEqual(a, { type: 'number', description: 'N', multipleOf: 0.5 })
  // HTML counts steps from `min`, so multipleOf would refuse 0.75
  assert.deepEqual(b, {
    type: 'number',
    description: 'M (steps of 0.5 from 0.25)',
    minimum: 0.25,
    maximum: 5,
  })
  assert.deepEqual(c, {
    type: 'string',
    format: 'date',
    description: 'Day (from 2026-01-01 to 2026-12-31)',
  })
  assert.deepEqual(d, { type: 'string', format: 'date', description: 'End' })
  const ajv = new Ajv2020({ strict: false })
  const ok = ajv.compile(toolsOf(doc, reg, 'home')[0]!.input as object)
  assert.equal(ok({ name: 1.5 }), true)
  assert.equal(ok({ name: 1.2 }), false)
})

test('a number or a date with a step and a value but no min counts its steps from the value, as the browser does', () => {
  const doc = site([
    x,
    form(
      'f',
      [
        field('a', { input: 'number', label: 'A', step: 10, value: '5' }),
        field('b', {
          name: 'email',
          input: 'number',
          label: 'B',
          step: 10,
          value: '20',
        }),
        field('c', {
          name: 'message',
          input: 'date',
          label: 'C',
          step: 7,
          value: '2026-01-05',
        }),
      ],
      { tool: tool('go') },
    ),
  ])
  assert.deepEqual(found(doc), [])
  const p = toolsOf(doc, reg, 'home')[0]!.input.properties
  assert.deepEqual(p.name, {
    type: 'number',
    description: 'A (steps of 10 from 5)',
    default: 5,
  })
  assert.deepEqual(p.email, {
    type: 'number',
    description: 'B',
    multipleOf: 10,
    default: 20,
  })
  assert.equal(p.message!.description, 'C (every 7 days from 2026-01-05)')
})

test('a step binary cannot hold is described, not a multipleOf, and one-sided date bounds read as one', () => {
  const doc = site([
    x,
    form(
      'f',
      [
        field('a', { name: 'name', input: 'number', label: 'A', step: 0.1 }),
        field('b', { name: 'email', input: 'number', label: 'B', step: 0.01 }),
        field('c', {
          name: 'message',
          input: 'date',
          label: 'C',
          min: '2026-01-01',
        }),
        field('d', {
          name: 'subject',
          input: 'date',
          label: 'D',
          max: '2026-12-31',
        }),
      ],
      { tool: tool('go') },
    ),
  ])
  assert.deepEqual(found(doc), [])
  // the public type names format and multipleOf: no cast
  const schema = toolsOf(doc, reg, 'home')[0]!.input
  const { name: a, email: b, message: c, subject: d } = schema.properties
  assert.deepEqual(a, { type: 'number', description: 'A (steps of 0.1)' })
  assert.equal(b!.description, 'B (steps of 0.01)')
  assert.equal(b!.multipleOf, undefined)
  assert.equal(c!.format, 'date')
  assert.equal(c!.description, 'C (from 2026-01-01)')
  assert.equal(d!.description, 'D (to 2026-12-31)')
  const ok = new Ajv2020({ strict: false }).compile(schema as object)
  assert.equal(ok({ name: 0.3, email: 19.99 }), true)
})

test('a date step is stated from its min, or from 1970-01-01', () => {
  const date = (props: Record<string, unknown>) => {
    const doc = site([
      x,
      form('f', [field('a', { input: 'date', label: 'Day', ...props })], {
        tool: tool('go'),
      }),
    ])
    assert.deepEqual(found(doc), [])
    return toolsOf(doc, reg, 'home')[0]!.input.properties!.name!.description
  }
  assert.equal(
    date({ min: '2026-01-05', max: '2026-12-31', step: 7 }),
    'Day (every 7 days from 2026-01-05 to 2026-12-31)',
  )
  assert.equal(date({ step: 14 }), 'Day (every 14 days from 1970-01-01)')
  assert.equal(
    date({ step: 3, max: '2026-12-31' }),
    'Day (every 3 days from 1970-01-01 to 2026-12-31)',
  )
  // a step of 1 is the default, and no step is nothing to state
  assert.equal(date({ step: 1, min: '2026-01-01' }), 'Day (from 2026-01-01)')
  assert.equal(date({ min: '2026-01-01' }), 'Day (from 2026-01-01)')
})

const six = ['first', 'last', 'phone', 'city', 'zip', 'note']
const posting = (posts: (string | undefined)[], tools = true) =>
  site([
    x,
    form(
      'f',
      posts.map((post, i) =>
        field(`p${i}`, { label: `F${i}`, ...(post ? { post } : {}) }),
      ),
      tools ? { tool: tool('go') } : {},
    ),
  ])

test('a static form tool takes more than four fields when each has a post name', () => {
  const doc = posting(six)
  assert.deepEqual(found(doc), [])
  const input = toolsOf(doc, reg, 'home')[0]!.input
  assert.deepEqual(Object.keys(input.properties!), six)
  assert.equal(
    new Ajv2020({ strict: false }).compile(input as object)({ first: 'a' }),
    true,
  )
  assert.deepEqual(found(posting(six.map(() => undefined))), [bad('p1')])
})

test('two fields of one static form may not post under the same explicit post name', () => {
  const say = (doc: SiteDocument) =>
    validateSite(doc, reg).map(p => [p.code, p.nodeId, p.path])
  // refused with no tool, and for plain text inputs
  assert.deepEqual(say(posting(['a', 'a'], false)), [
    ['INVALID_NODE', 'p0', 'props.post'],
    ['INVALID_NODE', 'p1', 'props.post'],
  ])
  // a post name equal to another field's role name
  const clash = site([
    x,
    form('f', [
      field('e', { name: 'email', label: 'E' }),
      field('p', { label: 'P', post: 'email' }),
    ]),
  ])
  assert.deepEqual(say(clash), [['INVALID_NODE', 'p', 'props.post']])
  // the same post name in two different forms is fine
  const two = site([
    x,
    form('f', [field('a', { label: 'A', post: 'a' })]),
    form('g', [field('b', { label: 'B', post: 'a' })]),
  ])
  assert.deepEqual(say(two), [])
  // two default text fields without a post name still compile
  assert.deepEqual(say(posting([undefined, undefined], false)), [])
  // the message says what to do
  assert.match(
    validateSite(posting(['a', 'a'], false), reg)[0]!.message,
    /post name/,
  )
})

test('a field posts under its post name, not its key', () => {
  const doc = site([
    x,
    form(
      'f',
      [
        field('a', { name: 'email', key: 'ordemail', label: 'E' }),
        field('b', { key: 'ignored', post: 'phone', label: 'P' }),
      ],
      { tool: tool('go') },
    ),
  ])
  assert.deepEqual(found(doc), [])
  assert.deepEqual(
    Object.keys(toolsOf(doc, reg, 'home')[0]!.input.properties!),
    ['email', 'phone'],
  )
})

test('a post name that is not a lower-case letter then up to 31 letters or digits is refused', () => {
  for (const post of [
    'First',
    'a_b',
    'a-b',
    '1a',
    'a'.repeat(33),
    '__proto__',
    'x y',
    5,
    '',
  ]) {
    const doc = site([
      x,
      form('f', [field('a', { label: 'A', post: post as never })]),
    ])
    // a value too long for the setting is also told by the generic length check
    assert.deepEqual(
      [
        ...new Set(
          validateSite(doc, reg).map(p => `${p.code} ${p.nodeId} ${p.path}`),
        ),
      ],
      ['INVALID_NODE a props.post'],
      String(post),
    )
  }
  const doc = site([
    x,
    form('f', [field('a', { label: 'A', post: 'a'.repeat(32) })]),
  ])
  assert.deepEqual(validateSite(doc, reg), [])
})

test('a message field with its own input is accepted, and a password one still refuses the tool', () => {
  const msg = (input: string) =>
    site([
      x,
      form('f', [field('m', { name: 'message', input, label: 'M' })], {
        tool: tool('go'),
      }),
    ])
  for (const input of ['email', 'search', 'number', 'text'])
    assert.deepEqual(found(msg(input)), [], input)
  assert.deepEqual(found(msg('password')), [['POLICY_VIOLATION', 'f']])
})

test('a password in any enclosing form refuses the tool, through nested forms', () => {
  // a site with a form in a form is refused before its tools are judged, so the rule is asked with that check off
  const { nestedForms } = SITE
  const asked = (doc: SiteDocument) => {
    assert.deepEqual(found(doc), [bad('f')])
    SITE.nestedForms = undefined
    try {
      return found(doc)
    } finally {
      SITE.nestedForms = nestedForms
    }
  }
  const password = field('p', { input: 'password', label: 'Password' })
  const outer = (kids: Node[]) =>
    form('outer', [password, node('col', 'column', kids)])
  const nested = site([
    x,
    outer([form('f', [press('peek')], { tool: tool('inner') })]),
  ])
  assert.deepEqual(asked(nested), [
    ['POLICY_VIOLATION', 'f'],
    ['POLICY_VIOLATION', 'peek'],
  ])
  const fired = site([
    outer([form('f', [], { on: [{ on: 'submit', do: { load: 'out' } }] })]),
    lazy(),
  ])
  assert.deepEqual(asked(fired), [['POLICY_VIOLATION', 'out']])
})

test('a tool in a repeat, in a component used twice, or hidden on every layout is refused', () => {
  // the source must be known and the button in a row, or the tool checks never run
  const repeated = site([
    x,
    {
      ...node('rep', 'list', [node('row', 'column', [press('b')])]),
      repeat: { source: 'projects' },
    },
  ])
  assert.deepEqual(
    validateSite(repeated, known).map(p => [p.code, p.nodeId, p.message]),
    [
      [
        'INVALID_NODE',
        'b',
        'It is inside a repeating node, so its name would repeat: move it out, or let the button set a site value from its row.',
      ],
    ],
  )
  const twice = site([x, use('u1'), use('u2')], card(press('part')))
  assert.deepEqual(found(twice), [bad('u1'), bad('u2')])
  const hidden = site([x, press('b', { style: { base: { hidden: true } } })])
  assert.deepEqual(found(hidden), [bad('b')])
  const some = site([x, press('b', { hide: { phone: true } })])
  assert.deepEqual(found(some), [])
})

test('a disabled button refuses the tool it would press, and the one it would load', () => {
  const off = { label: 'Go', disabled: true }
  const says = (...kids: Node[]) =>
    validateSite(site(kids), reg).map(p => [p.nodeId, p.path, p.message])
  assert.deepEqual(says(press('b', { props: off })), [
    ['b', 'tool', 'It is a disabled button, so a tool has nothing to press.'],
  ])
  assert.deepEqual(says(lazy(), button('g', { on: [loads], props: off })), [
    [
      'out',
      'tool',
      'The button that loads it is disabled, so a tool has nothing to press.',
    ],
  ])
})

test('a tool that sends a form is refused while every submit button of the form is disabled, and not when one is enabled or there is none', () => {
  const WHY =
    'Every submit button of the form it would send is disabled, so no visitor can send it: enable one, or remove the tool.'
  const q = field('q', { key: 'q', label: 'Search' })
  const sb = (id: string, props: object = {}, x: Partial<Node> = {}) =>
    button(id, { props: { label: id, ...props } as never, ...x })
  const off = { disabled: true }
  const says = (doc: SiteDocument) =>
    validateSite(doc, reg).map(p => [p.nodeId, p.path, p.message])
  // how the form is sent: by its address, by a live load, and by a submit that loads another node
  const ways: [string, (kids: Node[]) => Node[]][] = [
    ['f', kids => [form('f', [q, ...kids], { tool: tool('a') })]],
    [
      'f',
      kids => [
        form('f', [q, ...kids], {
          tool: tool('a'),
          live: {
            source: 'read',
            load: 'submit',
            send: { q: { field: 'q' } },
          },
        }),
      ],
    ],
    [
      'out',
      kids => [
        lazy(),
        form('f', [q, ...kids], {
          on: [{ on: 'submit', do: { load: 'out' } }],
        }),
      ],
    ],
  ]
  for (const [id, way] of ways) {
    const on = (...kids: Node[]) => says(site([x, ...way(kids)]))
    const refused = [[id, 'tool', WHY]]
    assert.deepEqual(on(sb('s', off)), refused)
    assert.deepEqual(
      on(node('r', 'row', [sb('s', off), sb('s2', off)])),
      refused,
    )
    assert.deepEqual(on(sb('s')), [])
    assert.deepEqual(on(sb('s', off), sb('s2')), [])
    assert.deepEqual(on(), [])
    // these submit nothing, enabled or not
    assert.deepEqual(on(sb('s', off), sb('c', { type: 'button' })), refused)
    assert.deepEqual(on(sb('s', off), sb('c', {}, { on: [scroll] })), refused)
    assert.deepEqual(
      on(sb('s', off), sb('c', { link: { url: 'https://x.org/' } })),
      refused,
    )
    assert.deepEqual(on(sb('s'), sb('c', { type: 'button', ...off })), [])
  }
  // a component use turns the button off
  const used = (overrides?: object) => {
    const doc = site([
      form('f', [q, use('u1', { overrides } as never)], { tool: tool('a') }),
    ])
    Object.assign(doc, card(node('root', 'box', [sb('s')])))
    return says(doc)
  }
  assert.deepEqual(used(), [])
  assert.deepEqual(used({ s: { props: off } }), [['f', 'tool', WHY]])
})

test('a firing node that repeats or is never shown refuses the tool', () => {
  const g = (x: Partial<Node> = {}) => button('g', { on: [loads], ...x })
  const around = (x: Partial<Node>, kid = g()) => ({
    ...node('wrap', 'column', [kid]),
    ...x,
  })
  const part = (x: Partial<Node> = {}) =>
    card(node('root', 'column', [lazy(), g(x)]))
  const none: Partial<Node> = { style: { base: { hidden: true } } }
  const repeat: Partial<Node> = { repeat: { source: 'projects' } }
  const judged = (kids: Node[], extra: Partial<SiteDocument> = {}) => {
    const doc = site([x, ...kids], extra)
    plansOf(doc, known)
    return {
      said: validateSite(doc, known)
        .filter(p => p.nodeId === 'out' || p.nodeId === 'u1')
        .map(p => [p.code, p.message]),
      offered: toolsOf(doc, known, doc.pages[0]!.id).map(t => t.name),
    }
  }
  const refused = (why: string) => ({
    said: [['INVALID_NODE', why]],
    offered: [],
  })
  const inRepeat = refused('Its firing node is inside a repeating node.')
  const never = refused('Its firing node is hidden on every layout.')
  const list = (kid: Node) => ({
    ...node('rep', 'list', [node('row', 'column', [kid])]),
    ...repeat,
  })
  assert.deepEqual(judged([lazy(), list(g())]), inRepeat)
  assert.deepEqual(judged([lazy(), g(none)]), never)
  assert.deepEqual(
    judged([lazy(), g({ hide: { desktop: true, phone: true } })]),
    never,
  )
  // a has entry that matches hides it as its base layer would
  assert.deepEqual(
    judged([
      lazy(),
      text('beside', 'Beside'),
      g({ style: { has: [{ before: 'text', decl: { hidden: true } }] } }),
    ]),
    never,
  )
  assert.deepEqual(judged([lazy(), around(none)]), never)
  assert.deepEqual(judged([lazy(), g({ hide: { phone: true } })]), {
    said: [],
    offered: ['refresh'],
  })
  // a firing node that is a component part: judged where the use puts it
  assert.deepEqual(judged([use('u1')], part()), {
    said: [],
    offered: ['refresh'],
  })
  assert.deepEqual(judged([use('u1')], part(none)), never)
  // the live node repeats or is hidden too: the message is about it
  // it still has an origin, so `toolsOf` lists it as it does any misplaced declaration
  const own = (why: string) => ({ ...refused(why), offered: ['refresh'] })
  const itRepeats = own(
    'It is inside a repeating node, so its name would repeat: move it out, or let the button set a site value from its row.',
  )
  const itHides = own('It is hidden on every layout, so it offers nothing.')
  assert.deepEqual(
    judged([list(node('both', 'column', [lazy(), g()]))]),
    itRepeats,
  )
  assert.deepEqual(
    judged([around(none, node('both', 'column', [lazy(), g()]))]),
    itHides,
  )
  // what is around the use is around its parts
  const gone = use('u1', { hide: { desktop: true, phone: true } })
  assert.deepEqual(judged([gone], part()), itHides)
  assert.deepEqual(judged([around(none, use('u1'))], part()), itHides)
  assert.deepEqual(judged([list(use('u1'))], part()), itRepeats)
  // a page node in a use's slot keeps its id but sits inside the component
  const slotted = (x: Partial<Node> = {}, hole: Partial<Node> = {}) =>
    judged([lazy(), use('u1', { children: [g()], ...x })], {
      components: [
        {
          id: 'card',
          name: 'Card',
          root: node('root', 'column', [
            { ...node('hole', 'column', []), ...hole },
          ]),
          props: [{ key: 'body', label: 'Body', type: 'slot', part: 'hole' }],
          variants: [],
        },
      ],
    })
  assert.deepEqual(slotted(), { said: [], offered: ['refresh'] })
  assert.deepEqual(slotted({ hide: { desktop: true, phone: true } }), never)
  assert.deepEqual(slotted({}, none), never)
  const rows: Partial<Node> = {
    kind: 'list',
    children: [node('tpl', 'column', [])],
    repeat: { source: 'projects' },
  }
  const row = { children: [node('row', 'column', [g()])] }
  assert.deepEqual(slotted(row, rows), inRepeat)
})

test('a link, or a click that goes to a page, is a tool when it leads to a page of the site', () => {
  const linked = (link: unknown, more: Partial<Node> = {}) =>
    site([
      x,
      button('b', {
        tool: tool('b'),
        props: { label: 'b', ...(link ? { link } : {}) } as never,
        ...more,
      }),
    ])
  const goes = (goTo: unknown) =>
    linked(undefined, { on: [{ on: 'click', do: { goTo } as never }] })
  const says = (doc: SiteDocument) =>
    validateSite(doc, reg)
      .filter(p => p.path === 'tool')
      .map(p => p.message)
  for (const link of [
    { page: '/' },
    { url: '#w-x' },
    { url: '/#w-x' },
    { url: '/' },
  ])
    for (const doc of [linked(link), goes(link)]) {
      assert.deepEqual(says(doc), [], JSON.stringify(link))
      const [plan] = plansOf(doc)
      assert.deepEqual(
        [plan!.class, plan!.kind, plan!.goes, plan!.input.properties],
        ['page', 'click', true, {}],
      )
    }
  const away = [
    'A tool can follow a link to a page of this site only, not a file, an email or another site.',
  ]
  for (const link of [
    { url: 'https://x.org/' },
    { url: '/files/a.pdf' },
    { url: 'mailto:a@b.org' },
    { email: 'a@b.org' },
  ]) {
    assert.deepEqual(says(linked(link)), away, JSON.stringify(link))
    assert.deepEqual(says(goes(link)), away, JSON.stringify(link))
  }
  assert.deepEqual(
    says(
      linked(undefined, {
        props: { label: 'b', link: { page: '/' }, disabled: true } as never,
      }),
    ),
    ['It is a disabled button, so a tool has nothing to press.'],
  )
  // no address at all, refused before the tool is looked at
  assert.notDeepEqual(validateSite(linked({ url: '//x.org/' }), reg), [])
  assert.deepEqual(
    says(linked(undefined, { bind: { link: { from: 'site', field: 'url' } } })),
    [
      'Its link comes from data, so a tool cannot say where it goes: give it a page.',
    ],
  )
  // a link beside a click trigger, and two clicks, are more than one thing
  const click = { on: 'click' as const, do: { goTo: { page: '/' } } }
  for (const more of [
    { on: [click] },
    { on: [{ ...click, do: { scrollTo: 'x' } }] },
    { props: { label: 'b', link: { page: '/' }, command: 'close' } as never },
  ])
    assert.ok(
      validateSite(linked({ page: '/' }, more), reg).some(
        p => p.nodeId === 'b',
      ),
      JSON.stringify(more),
    )
  assert.match(
    says(linked(undefined, { on: [click, click] }))[0]!,
    /more than the one/,
  )
})

test('a button whose command opens or closes a layer is a tool, also when it opens on hover', () => {
  const doc = (props: Record<string, unknown>, more: Partial<Node> = {}) =>
    site([
      x,
      {
        ...node('menu', 'column', [text('mt', 'x')]),
        props: { layer: 'popover-auto' },
      },
      button('b', {
        tool: tool('b'),
        props: { label: 'b', opens: 'menu', ...props } as never,
        ...more,
      }),
    ])
  for (const props of [
    { command: 'toggle-popover' },
    { command: 'show-popover' },
    { command: 'hide-popover' },
    { command: 'toggle-popover', openOn: 'hover' },
  ]) {
    assert.deepEqual(found(doc(props)), [], JSON.stringify(props))
    const [plan] = plansOf(doc(props))
    assert.deepEqual(
      [plan!.class, plan!.kind, plan!.goes],
      ['page', 'click', undefined],
    )
  }
  const command = 'toggle-popover'
  for (const broken of [
    doc({ command, link: { page: '/' } }),
    doc({ command, type: 'submit' }),
    doc({ command }, { on: [{ on: 'click', do: { scrollTo: 'x' } }] }),
  ])
    assert.ok(
      validateSite(broken, reg).some(p => p.nodeId === 'b'),
      JSON.stringify(broken.pages[0]!.root.children!.at(-1)),
    )
})

test('a form that asks the visitor to confirm is refused where anything but their press could send it', () => {
  const pay = (kids: Node[] = [], x: Partial<Node> = {}) =>
    form('pay', [field('a', { key: 'a', label: 'A' }), ...kids], {
      tool: { ...tool('pay'), confirm: 'visitor' },
      live: { source: 'save', load: 'submit', send: { a: { field: 'a' } } },
      ...x,
    })
  const at = (...kids: Node[]) =>
    validateSite(
      site(kids, {
        liveSources: [
          { name: 'read', backend: 'api', path: '/r' },
          { name: 'save', backend: 'api', path: '/s', method: 'POST' },
        ],
      }),
      reg,
    ).map(p => [p.nodeId, p.path, p.message.slice(0, 60)])
  const alone = [
    [
      'pay',
      'tool',
      'It asks the visitor to confirm, but it can be sent without t',
    ],
  ]
  const when = (on: 'enter-view' | 'click' | 'change', load: string): Node => ({
    ...node('by', on === 'change' ? 'field' : 'column', []),
    ...(on === 'change' && { props: { key: 'b', label: 'B' } }),
    ...(on === 'click' && { kind: 'button', props: { label: 'B' } }),
    on: [{ on, do: { load } }],
  })
  // the visitor's own press of another button is theirs
  assert.deepEqual(at(pay(), when('click', 'pay')), [])
  // what opening a layer brings into view, or a value the agent writes
  assert.deepEqual(at(pay(), when('enter-view', 'pay')), alone)
  assert.deepEqual(at(pay([when('change', 'pay')])), alone)
})

test('confirm on a tool that is not a form’s is refused', () => {
  const confirmed = { ...tool('a'), confirm: 'visitor' as const }
  assert.deepEqual(found(site([x, press('b', { tool: confirmed })])), [
    bad('b'),
  ])
  assert.deepEqual(
    found(site([lazy({ tool: confirmed }), button('g', { on: [loads] })])),
    [bad('out')],
  )
})

test('returns: "text" is for a live form and for a trigger-loaded node', () => {
  const opted = { ...tool('a'), returns: 'text' as const }
  const fire = button('g', { on: [loads] })
  const liveForm = (load: 'submit' | 'trigger', t: Node['tool'] = opted) =>
    form('f', [], { tool: t, live: { source: 'read', load } })
  const press2 = button('g', { on: [{ on: 'click', do: { load: 'f' } }] })
  const post = {
    liveSources: [
      { name: 'read', backend: 'api', path: '/r', method: 'POST' as const },
    ],
  }
  for (const make of [
    (t: Node['tool']) => site([lazy({ tool: t }), fire]),
    (t: Node['tool']) => site([lazy({ tool: t }), fire], post),
    (t: Node['tool']) => site([liveForm('submit', t)]),
    (t: Node['tool']) => site([liveForm('submit', t)], post),
    (t: Node['tool']) => site([liveForm('trigger', t), press2]),
  ]) {
    assert.deepEqual(found(make(opted)), [])
    const [before] = toolsOf(make(tool('a')), reg, 'home')
    assert.ok(!('returns' in before!))
    assert.deepEqual(toolsOf(make(opted), reg, 'home'), [
      { ...before!, returns: 'text' },
    ])
  }
  // beside `confirm` the call stays open, and says so before it is made
  const waits = site([liveForm('submit', { ...opted, confirm: 'visitor' })])
  assert.deepEqual(found(waits), [])
  assert.equal(
    toolsOf(waits, reg, 'home')[0]!.input.description,
    'The call stays open until the visitor sends the form, at most 5 minutes.',
  )
  const cases: [SiteDocument, string, string][] = [
    [
      site([x, press('b', { tool: opted })]),
      'b',
      'Its returns can only be on a live form or on a node a trigger loads: remove it.',
    ],
    [
      site([form('f', [], { tool: opted })]),
      'f',
      'A form that posts to an address leaves the page, so there is no answer to return: make it a live form, or remove returns.',
    ],
    ...['html', [], [1], ['why', 'why'], [...'abcdefghi']].map(
      (returns): [SiteDocument, string, string] => [
        site([
          lazy({ tool: { ...tool('a'), returns: returns as never } }),
          fire,
        ]),
        'out',
        'Its returns is "text", or a list of 1 to 8 site values that the node\'s then or else stores.',
      ],
    ),
  ]
  for (const [doc, id, says] of cases)
    assert.deepEqual(
      validateSite(doc, reg)
        .filter(p => p.nodeId === id)
        .map(p => [p.code, p.message, p.path?.endsWith('tool.returns')]),
      [['INVALID_NODE', says, true]],
      JSON.stringify(doc.pages[0]!.root),
    )
})

test('returns names the site values the reply stores, each with the reply that stores it, and never a secret', () => {
  const doc = (returns: string[]) =>
    site(
      [
        form('f', [], {
          tool: { ...tool('a'), returns },
          live: {
            source: 'read',
            load: 'submit',
            then: [
              { store: 'ref', field: 'id' },
              { store: 'token', field: 't' },
              { clear: 'why' },
            ],
            else: [{ store: 'why', field: 'reason' }],
          },
        }),
      ],
      {
        values: [
          ...['ref', 'why', 'other'].map(name => ({
            name,
            type: 'text' as const,
            initial: '',
            keep: 'view' as const,
          })),
          {
            name: 'token',
            type: 'text',
            initial: '',
            keep: 'tab',
            secret: { backend: 'api' },
          },
        ],
      },
    )
  const says = (returns: string[]) =>
    validateSite(doc(returns), reg).flatMap(p =>
      p.path?.endsWith('tool.returns') ? [p.message] : [],
    )
  assert.deepEqual(says(['why', 'ref']), [])
  assert.deepEqual(plansOf(doc(['why', 'ref']))[0]!.values, [['ref'], ['why']])
  assert.deepEqual(says(['ref', 'other']), [
    'Its returns names "other", which neither then nor else of this node stores.',
  ])
  assert.deepEqual(says(['token']), [
    'Its returns names "token", a secret: an agent never reads one.',
  ])
})

test('a reply that stores several values at once counts as one entry for each', () => {
  const get = (map: Record<string, string>, returns?: string[]) => {
    const kids = search()
    Object.assign(kids[0]!, {
      tool: { ...tool('search'), ...(returns && { returns }) },
      live: { ...kids[0]!.live, then: [{ store: map }] },
    })
    const doc = app([waiting([says('code')]), ...kids])
    assert.deepEqual(problems(doc), [])
    return plansOf(doc).find(p => p.name === 'search')!
  }
  assert.deepEqual(get({ code: 'x', other: 'y' }, ['other']).values, [
    ['other'],
    [],
  ])
  // it keeps something, as a single store does
  assert.equal(get({ other: 'x' }).class, 'send')
})

test('a tool is a plain name and description, and nothing else', () => {
  for (const t of [
    null,
    'save',
    { name: '', description: 'd' },
    { name: ' ', description: 'd' },
    { name: 5, description: 'd' },
    { name: '<b>', description: 'd' },
    { name: 'a' },
    { name: 'a', description: '' },
    { name: 'a', description: 'a <i>b</i>' },
    { name: 'a', description: 'd', confirm: 'never' },
    { name: 'a', description: 'd', extra: 1 },
  ])
    assert.deepEqual(
      found(site([x, press('b', { tool: t as never })])),
      [bad('b')],
      JSON.stringify(t),
    )
})

test('one name is declared once on a page, over tools, acts, the header and the footer', () => {
  const doc = site([x, press('b', { tool: tool('one') }), press('one')])
  assert.deepEqual(found(doc), [bad('one')])
  const act = site([
    x,
    press('total'),
    island('chart', {}, { acts: ['total'] }),
  ])
  assert.deepEqual(found(act), [bad('chart')])
  const two = twoPages([press('b', { tool: tool('top') })], [x])
  two.header.children = [press('h', { tool: tool('top') })]
  assert.deepEqual(found(two), [bad('b')])
  // the same name on two pages is no clash, and a header's problem is told once
  const apart = twoPages(
    [press('p1', { tool: tool('same') })],
    [press('p2', { tool: tool('same') }), x],
  )
  assert.deepEqual(found(apart), [])
  apart.header.children = [text('h', 'x', { tool: tool('a') })]
  assert.deepEqual(found(apart), [bad('h')])
})

test('a node that does more than run the tool is refused', () => {
  const second: Partial<Node>[] = [
    { props: { label: 'b', link: { url: 'https://x.org' } } },
    { bind: { link: { from: 'site', field: 'url' } } },
    { props: { label: 'b', command: 'show-modal', opens: 'layer' } },
  ]
  const layer = node('layer', 'column', [
    {
      ...node('lh', 'text'),
      props: { level: 'h2', runs: [{ text: 'Layer' }] },
    },
  ])
  layer.props = { layer: 'dialog' }
  const submit = { on: 'submit' as const, do: { goTo: { page: '/' } } }
  const save = { source: 'read', load: 'submit' as const }
  const cases: [Node[], string][] = [
    ...second.flatMap((s): [Node[], string][] => [
      [[press('b', s)], 'b'],
      [[lazy(), button('g', { on: [loads], ...s })], 'out'],
    ]),
    [[form('f', [], { tool: tool('f'), live: save, on: [submit] })], 'f'],
    [
      [
        lazy(),
        form('g', [], { live: save, on: [{ on: 'submit', do: loads.do }] }),
      ],
      'out',
    ],
    // a static form the page's scripts would intercept
    [[form('f', [], { tool: tool('f'), on: [submit] })], 'f'],
    [
      [
        form(
          'f',
          [
            {
              ...node('in', 'column', []),
              live: { source: 'read', load: 'view' },
            },
          ],
          {
            tool: tool('f'),
          },
        ),
      ],
      'f',
    ],
  ]
  for (const [kids, id] of cases) {
    const got = found(site([layer, ...kids]))
    assert.deepEqual(
      got.filter(p => p[1] === id),
      [bad(id)],
      JSON.stringify([kids, got]),
    )
  }
})

const NAME_RULE =
  'A tool name is 1 to 128 characters from A-Z, a-z, 0-9, _, - and the full stop.'

test("a tool name follows Culm's grammar", () => {
  const named = (name: unknown) =>
    validateSite(
      site([press('p', { tool: { ...tool('p'), name: name as string } })]),
      reg,
    ).map(p => [p.code, p.nodeId, p.message])
  for (const name of ['a', 'a'.repeat(128), 'a_b-c.d', 'A9'])
    assert.deepEqual(named(name), [], name)
  // `null`, `true` and `['a']` would pass a bare `RegExp.test`
  for (const name of [
    '',
    'a'.repeat(129),
    'a b',
    'é',
    'a\n',
    null,
    true,
    ['a'],
  ])
    assert.deepEqual(
      named(name),
      [['INVALID_NODE', 'p', NAME_RULE]],
      JSON.stringify(name),
    )
})

/** What a plan adds to the tool's entry. */
const how = (kids: Node[]) =>
  plansOf(site([x, ...kids])).map(p =>
    without(p, 'description', 'input', 'node', 'fire', 'confirm'),
  )
const clicking = { kind: 'click', class: 'page', live: false, params: [] }

test('a click plan names the state it changes, and none for another action', () => {
  const doing = (id: string, does: object) =>
    press(id, {
      // a trigger of another event sits beside the offered one
      on: [
        { on: 'hover', do: { toggle: 'other' } },
        { on: 'click', do: does as never },
      ],
    })
  assert.deepEqual(
    how([
      doing('a', { set: 'tab', to: 'two' }),
      doing('b', { toggle: 'open' }),
      doing('c', { step: 'slide', by: 1, over: ['1', '2'] }),
      doing('d', { scrollTo: 'x' }),
    ]),
    [
      { name: 'a', ...clicking, state: 'tab' },
      { name: 'b', ...clicking, state: 'open' },
      { name: 'c', ...clicking, state: 'slide' },
      { name: 'd', ...clicking },
    ],
  )
})

test('a live form’s fields are found by key, a static form’s by posted name', () => {
  const email = field('a', { key: 'a', name: 'email', label: 'Email' })
  const live = {
    source: 'read',
    load: 'submit' as const,
    send: { q: { field: 'a' } },
  }
  assert.deepEqual(how([form('f', [email], { tool: tool('save'), live })]), [
    {
      name: 'save',
      kind: 'form',
      class: 'send',
      live: true,
      params: [{ name: 'q', by: 'key', value: 'a' }],
    },
  ])
  const posted = field('c', { key: 'c', name: 'email', label: 'Email' })
  assert.deepEqual(how([form('g', [posted], { tool: tool('contact') })]), [
    {
      name: 'contact',
      kind: 'form',
      class: 'send',
      live: false,
      params: [{ name: 'email', by: 'name', value: 'email' }],
    },
  ])
})

test('a trigger-loaded plan is live and carries its firing node', () => {
  const q = field('a', { key: 'a', label: 'Search' })
  const out = lazy({
    live: { source: 'read', load: 'trigger', send: { q: { field: 'a' } } },
  })
  const doc = site([form('f', [q, out, button('go', { on: [loads] })])])
  const [plan, ...rest] = plansOf(doc)
  assert.deepEqual(rest, [])
  assert.deepEqual(
    [plan!.kind, plan!.live, plan!.node, plan!.fire, plan!.params],
    ['trigger', true, 'out', 'go', [{ name: 'q', by: 'key', value: 'a' }]],
  )
})

test('each act of an island is a plan of its own, on the one node', () => {
  const two = registryWith(
    counter({
      acts: [
        { name: 'total', description: 'Read the total.', class: 'read' },
        { name: 'reset', description: 'Start again.', class: 'page' },
      ],
    }),
  )
  const doc = site([x, island('chart', {}, { acts: ['total', 'reset'] })])
  assert.deepEqual(
    plansOf(doc, two).map(p => [p.name, p.kind, p.node, p.live, p.params]),
    [
      ['total', 'act', 'chart', false, []],
      ['reset', 'act', 'chart', false, []],
    ],
  )
})

test('an act has another name and description on a page, so two uses of one island do not clash', () => {
  const doc = (acts: Node['acts']) =>
    site([
      x,
      island('chart', {}, { acts: ['total'] }),
      island('second', {}, { acts }),
    ])
  const named = doc([
    { act: 'total', name: 'sum', description: 'Read the sum.' },
  ])
  assert.deepEqual(found(named), [])
  assert.deepEqual(
    plansOf(named).map(p => [p.name, p.description, p.act]),
    [
      ['total', 'Read the total.', 'total'],
      ['sum', 'Read the sum.', 'total'],
    ],
  )
  // the clash says the way out
  assert.deepEqual(
    validateSite(doc(['total']), reg).map(p => [p.nodeId, p.message]),
    [
      [
        'second',
        'The name "total" is already used by a tool or act on this page (the header and footer count). Give this one its own: { "act": "total", "name": "…" }.',
      ],
    ],
  )
})

test('an act that changes stands for the tools of the moment, and owns the names that start with its own', () => {
  const live = registryWith(
    counter({
      acts: [
        { name: 'total', description: 'Read the total.', class: 'read' },
        {
          name: 'now',
          description: 'What it can do now.',
          class: 'send',
          changes: true,
        },
      ],
    }),
  )
  const doc = (acts: Node['acts'], ...more: Node[]) =>
    site([x, ...more, island('chart', {}, { acts })])
  const says = (d: SiteDocument) =>
    validateSite(d, live).map(p => [p.nodeId, p.path])
  const good = doc(['total', { act: 'now', name: 'quiz' }])
  assert.deepEqual(says(good), [])
  assert.deepEqual(
    plansOf(good, live).map(p => [p.name, p.changes, p.act]),
    [
      ['total', undefined, 'total'],
      ['quiz', true, 'now'],
    ],
  )
  // whichever comes first
  assert.deepEqual(says(doc(['now'], press('p', { tool: tool('now.go') }))), [
    ['chart', 'acts'],
  ])
  const after = doc(['now'])
  after.footer.children = [press('p', { tool: tool('now.go') })]
  assert.deepEqual(says(after), [['p', 'tool']])
  assert.deepEqual(
    says(doc(['now'], press('p', { tool: tool('nowhere') }))),
    [],
  )
})

test('a document too broken to read has no plans', () => {
  assert.deepEqual(toolPlans({} as never, reg, 'home'), [])
})

test('header and footer tools are validated even when the site has no pages, and whitespace-only field descriptions are refused', () => {
  const noPages = site([])
  noPages.pages = []
  noPages.header = {
    ...noPages.header,
    children: [text('badtool', 'x', { tool: tool('nope') })],
  }
  assert.deepEqual(
    validateSite(noPages, reg).map(p => [p.code, p.nodeId]),
    [bad('badtool')],
  )
  const wsField = site([
    form('f', [field('a', { name: 'email', description: '   ' })], {
      tool: tool('f'),
    }),
  ])
  assert.deepEqual(found(wsField), [bad('a')])
})

// An act's input schema lists a select's values and a number's bounds.
const picking = (input: object[], name = 'pick') =>
  registryWith(
    counter({
      acts: [
        { name, description: 'Picks.', class: 'page', input: input as never },
      ],
    }),
  )
const pickDoc = () => site([island('chart', {}, { acts: ['pick'] })])
const inputOf = (input: object[]) => {
  const doc = pickDoc()
  return toolsOf(doc, picking(input), doc.pages[0]!.id)[0]!.input
}
const settings = counter().settings!

test('an act input gives a select its values and a number its bounds', () => {
  const [, start, , tone] = settings
  assert.deepEqual(inputOf([tone!, start!]), {
    type: 'object',
    properties: {
      tone: { type: 'string', description: 'Tone', enum: ['calm', 'bold'] },
      start: { type: 'number', description: 'Start', minimum: 0, maximum: 10 },
    },
  })
})

test('an act number without bounds and a text input carry neither key', () => {
  assert.deepEqual(
    inputOf([
      { key: 'row', label: 'Row number, from 0', type: 'number' },
      { key: 'label', label: 'Label', type: 'text' },
    ]),
    {
      type: 'object',
      properties: {
        row: { type: 'number', description: 'Row number, from 0' },
        label: { type: 'string', description: 'Label' },
      },
    },
  )
})

test('a tool that can put a form away is not one that reads, and is no more than a change of the page', () => {
  const one = (
    then: object[],
    more: Partial<Node> = {},
    other: object[] = [],
  ) =>
    site([
      x,
      {
        ...node('holder', 'column', [
          lazy({
            live: {
              source: 'read',
              load: 'trigger',
              then,
              else: other,
            } as never,
            ...more,
          }),
        ]),
        props: { layer: 'popover-auto' },
        state: [{ name: 'view', values: ['on', 'off'], initial: 'on' }],
      } as Node,
      button('go', { on: [loads] }),
    ])
  const is = (doc: SiteDocument) => {
    assert.deepEqual(found(doc), [])
    return plansOf(doc)[0]!.class
  }
  const show = { show: 'view', is: 'off' }
  assert.equal(is(one([])), 'read')
  assert.equal(is(one([show])), 'page')
  assert.equal(is(one([], {}, [show])), 'page')
  assert.equal(is(one([{ close: true }])), 'page')
  assert.equal(is(one([], {}, [{ close: true }])), 'page')
  // it still asks its own questions
  const asks = {
    tool: {
      ...tool('refresh'),
      fields: [{ key: 'day', input: 'text', label: 'Day' }],
    },
  } as never
  assert.equal(is(one([show], asks)), 'page')
  assert.ok(plansOf(one([show], asks))[0]!.asks)
  // what it reads can hide the form in it for as long as it loads
  const around = (confirm?: 'visitor') => ({
    children: [
      form('f', [field('c', { name: 'email', label: 'Email' })], {
        tool: { ...tool('contact'), ...(confirm && { confirm }) },
      }),
    ],
  })
  assert.equal(plansOf(one([], around('visitor')))[0]!.class, 'page')
  assert.equal(plansOf(one([], around()))[0]!.class, 'read')
})

test("a tool that only reads asks questions of its own, each checked as a field and described by a field's code", () => {
  const reads = (
    fields: unknown,
    more: Partial<Node> = {},
    extra: Partial<SiteDocument> = {},
  ) =>
    site(
      [
        lazy({
          live: {
            source: 'read',
            load: 'trigger',
            send: { guests: { text: 2 } },
          },
          tool: { ...tool('days'), fields: fields as never },
          ...more,
        }),
        button('g', { on: [loads] }),
      ],
      extra,
    )
  const good = [
    {
      key: 'day',
      input: 'date',
      label: 'The day',
      min: '2026-12-01',
      required: true,
    },
    { key: 'guests', input: 'number', label: 'How many', min: 1, max: 12 },
    {
      key: 'room',
      input: 'select',
      label: 'Where',
      options: [{ value: 'bar', label: 'The bar' }],
    },
    { key: 'late', input: 'switch', label: 'Late' },
    { key: 'note', label: 'Note', description: 'A wish' },
  ]
  const doc = reads(good)
  assert.deepEqual(found(doc), [])
  const [plan] = plansOf(doc)
  assert.deepEqual(plan!.input, {
    type: 'object',
    properties: {
      day: {
        type: 'string',
        description: 'The day (from 2026-12-01)',
        format: 'date',
      },
      guests: {
        type: 'number',
        description: 'How many',
        minimum: 1,
        maximum: 12,
        multipleOf: 1,
      },
      room: {
        type: 'string',
        description: 'Where (bar = The bar)',
        enum: ['', 'bar'],
      },
      // no default: left out, the list sends what it always does
      late: { type: 'boolean', description: 'Late' },
      note: { type: 'string', description: 'A wish', maxLength: 1000 },
    },
    required: ['day'],
  })
  assert.deepEqual(JSON.parse(JSON.stringify(plan!.asks)), {
    day: { type: 'date', required: true, min: '2026-12-01' },
    guests: { type: 'number', min: 1, max: 12 },
    room: {},
    late: {},
    note: { type: 'text' },
  })
  const says = (d: SiteDocument) =>
    validateSite(d, reg)
      .filter(p => p.path?.startsWith('tool'))
      .map(p => [p.path, p.message])
  const q = { key: 'a', label: 'A' }
  const cases: [unknown, string, RegExp][] = [
    [[], 'tool.fields', /1 to 12 questions/],
    ['day', 'tool.fields', /1 to 12 questions/],
    [
      Array.from({ length: 13 }, (_, i) => ({ ...q, key: `k${i}` })),
      'tool.fields',
      /1 to 12/,
    ],
    [[null], 'tool.fields.0', /A question of a tool is/],
    [[{ ...q, name: 'x' }], 'tool.fields.0', /A question of a tool is/],
    [[{ label: 'A' }], 'tool.fields.0.key', /Its key is missing/],
    [[{ key: 'a' }], 'tool.fields.0.label', /Its label is missing/],
    [[q, q], 'tool.fields.1.key', /Two of its questions have the key "a"\./],
    [
      [{ ...q, input: 'password' }],
      'tool.fields.0.input',
      /Its input is not one of/,
    ],
    [[{ ...q, input: 'number', min: 'x' }], 'tool.fields.0.min', /Its min/],
    [
      [{ ...q, input: 'number', min: 3, max: 1 }],
      'tool.fields.0.min',
      /min is above its max/,
    ],
    [[{ ...q, input: 'select' }], 'tool.fields.0.options', /it needs them/],
    [[{ ...q, input: 'date', step: 0 }], 'tool.fields.0.step', /not above 0/],
    [
      [{ ...q, input: 'date', min: 'today' }],
      'tool.fields.0.min',
      /knows the visitor's day/,
    ],
  ]
  for (const [fields, path, message] of cases) {
    const [first, ...rest] = says(reads(fields))
    assert.equal(first?.[0], path, JSON.stringify(fields))
    assert.match(first![1]!, message)
    assert.deepEqual(rest, [], JSON.stringify(fields))
  }
  assert.deepEqual(
    validateSite(reads([{ ...q, input: 'file' }]), reg)[0]!.allowed,
    ['text', 'email', 'number', 'date', 'time', 'select', 'switch'],
  )
  // a form asks with its fields, and a request that writes asks nothing the visitor does not see
  const only = [
    [
      'tool.fields',
      'Only a tool that reads a list can ask questions of its own; a form asks with its fields.',
    ],
  ]
  assert.deepEqual(
    says(site([x, press('b', { tool: { ...tool('b'), fields: [q] } })])),
    only,
  )
  assert.deepEqual(
    says(
      reads(
        [q],
        {},
        {
          liveSources: [
            { name: 'read', backend: 'api', path: '/r', method: 'POST' },
          ],
        },
      ),
    ),
    only,
  )
  // a form that is loaded by a button: its field already fills that name
  assert.deepEqual(
    says(
      site([
        form('out', [field('i', { key: 'day', label: 'Day' })], {
          live: {
            source: 'read',
            load: 'trigger',
            send: { day: { field: 'day' } },
          },
          tool: { ...tool('days'), fields: [{ key: 'day', label: 'Day' }] },
        }),
        button('g', { on: [loads] }),
      ]),
    ),
    [['tool.fields.0', '"day" is already filled from a field of the form.']],
  )
})

test('a tool on a button of a row takes the field the button sets a site value from', () => {
  const pick = {
    on: 'click' as const,
    do: { value: 'chosen', to: { from: 'item' as const, field: 'title' } },
  }
  const rows = (
    on: Node['on'],
    more: Partial<Node> = {},
    list: Partial<Node> = {},
  ): Node => ({
    ...node('rows', 'list', [
      node('row', 'column', [
        button('go', {
          tool: { name: 'choose', description: 'Choose one.' },
          on,
          ...more,
        }),
      ]),
    ]),
    repeat: { source: 'projects' },
    ...list,
  })
  const out = (method: 'GET' | 'POST', more: Partial<Node> = {}): Node => ({
    ...node('out', 'column', [text('said', 'x')]),
    live: {
      source: method === 'GET' ? 'read' : 'save',
      load: 'trigger',
      send: { t: { value: 'chosen' } },
    },
    ...more,
  })
  const at = (kids: Node[]) =>
    site(kids, {
      liveSources: [
        { name: 'read', backend: 'api', path: '/r' },
        { name: 'save', backend: 'api', path: '/s', method: 'POST' },
      ],
      values: [{ name: 'chosen', type: 'text', initial: '', keep: 'view' }],
    })
  const said = (kids: Node[]) =>
    validateSite(at(kids), known).map(p => [p.path, p.message])

  const input = {
    type: 'object',
    properties: {
      title: { type: 'string', description: 'Which row: its title' },
    },
    required: ['title'],
  }
  const plan = {
    name: 'choose',
    description: 'Choose one.',
    class: 'page',
    node: 'go',
    input,
    kind: 'act',
    live: false,
    params: [],
    rows: { list: 'rows', field: 'title' },
  }
  assert.deepEqual(said([rows([pick])]), [])
  assert.deepEqual(plansOf(at([rows([pick])]), known), [plan])
  assert.deepEqual(said([rows([pick, loads]), out('GET')]), [])
  assert.deepEqual(plansOf(at([rows([pick, loads]), out('GET')]), known), [
    plan,
  ])
  // what it loads writes, or leaves something behind
  for (const block of [
    out('POST'),
    out('GET', {
      live: { source: 'read', load: 'trigger', then: [{ clear: 'chosen' }] },
    }),
  ])
    assert.deepEqual(plansOf(at([rows([pick, loads]), block]), known), [
      { ...plan, class: 'send' },
    ])
  // the value alone sets off a write, or only a read
  const now = (id: string, source: string, value: string, more = {}): Node => ({
    ...node(id, 'column', [text(id + 't', 'x')]),
    live: { source, load: 'view', send: { t: { value } }, ...more },
  })
  const second = {
    ...at([]).values![0]!,
    name: 'second',
  }
  for (const [kids, sort] of [
    [[now('a', 'save', 'chosen')], 'send'],
    [
      [
        now('a', 'read', 'chosen', {
          then: [{ store: 'second', from: 'title' }],
        }),
        now('b', 'save', 'second'),
      ],
      'send',
    ],
    [
      [
        form('a', [button('as', { props: { label: 'Send' } })], {
          live: {
            source: 'save',
            load: 'submit',
            send: { t: { value: 'chosen' } },
          },
        }),
      ],
      'page',
    ],
    [[now('a', 'read', 'chosen')], 'page'],
  ] as const) {
    const doc = at([rows([pick]), ...kids])
    doc.values!.push(second)
    assert.deepEqual(plansOf(doc, known)[0], { ...plan, class: sort })
  }

  const twice = [
    'tool',
    'It does more than the one thing the tool runs: a second trigger on the event, a link or a command of its own (on a live form, any submit trigger).',
  ]
  assert.deepEqual(said([x, rows([pick, scroll])]), [twice])
  assert.deepEqual(
    said([rows([pick], { props: { label: 'Go', disabled: true } })]),
    [['tool', 'It is a disabled button, so a tool has nothing to press.']],
  )
  // a block with a field in its form would send what the visitor typed, unread; a form with a load of its own is not the row's to send
  const typed = (props: Record<string, unknown>) =>
    form('around', [
      out('GET'),
      field('f1', { key: 'f1', label: 'F', ...props }),
    ])
  for (const block of [
    typed({}),
    typed({ input: 'checkbox', required: true }),
    typed({ input: 'password' }),
    typed({ disabled: true }),
    form('out', [], { live: { source: 'save', load: 'submit' } }),
    form('out', [field('f1', { key: 'f1', label: 'F' })], {
      live: { source: 'save', load: 'trigger' },
    }),
  ])
    assert.deepEqual(
      said([rows([pick, loads]), block]).map(([path, m]) => [
        path,
        m!.slice(0, 74),
      ]),
      [
        [
          'tool',
          'Its click may load only a block with live.load: "trigger" and no field in ',
        ],
      ],
    )
  // any other tool in a row
  assert.deepEqual(said([x, rows([scroll])]), [
    [
      'tool',
      'It is inside a repeating node, so its name would repeat: move it out, or let the button set a site value from its row.',
    ],
  ])
})

const says = (value: string): Node => ({
  ...text('said', ''),
  props: {
    level: 'p',
    runs: [{ text: '', bind: { from: 'value', field: value } }],
  },
})
const STYLES = { ...defaultSiteStyles(siteWith([]).look), colors: [] }
const POSTS = {
  backends: [{ name: 'api', url: 'https://api.example.com' }],
  liveSources: [
    { name: 'read', backend: 'api', path: '/r' },
    { name: 'save', backend: 'api', path: '/s', method: 'POST' as const },
  ],
  values: [
    { name: 'code', type: 'text' as const, initial: '', keep: 'tab' as const },
    { name: 'other', type: 'text' as const, initial: '', keep: 'tab' as const },
    {
      name: 'flag',
      type: 'boolean' as const,
      initial: false,
      keep: 'tab' as const,
    },
  ],
}
/** A form that waits and sends its field `a` and, `sent`, the value `code`; `inside` it. */
const waiting = (inside: Node[], sent = true, x: Partial<Node> = {}) =>
  form('f', [field('a', { key: 'a', label: 'Name' }), ...inside], {
    tool: { ...tool('book'), confirm: 'visitor' },
    live: {
      source: 'save',
      load: 'submit',
      send: { a: { field: 'a' }, ...(sent && { sent: { value: 'code' } }) },
    },
    ...x,
  })
const app = (kids: Node[]) => siteWith(kids, POSTS)
const problems = (doc: SiteDocument) =>
  validateSite(doc, reg).map(p => `${p.nodeId} ${p.path} ${p.message}`)
/** Accepted, but for the value the waiting form sends and does not show. */
const unseen = (doc: SiteDocument) => {
  const all = problems(doc)
  assert.deepEqual(
    all.filter(m => !/waits for the visitor and sends/.test(m)),
    [],
  )
  return all.length > 0
}

/** A field that follows the site value `code`. */
const follower = (id = 'b', x: Partial<Node> = {}, prop = 'value') =>
  ({
    ...field(id, {
      key: id,
      label: id,
      required: false,
      ...(prop === 'checked' && { input: 'checkbox' }),
    }),
    required: false,
    bind: {
      [prop]: { from: 'value', field: prop === 'checked' ? 'flag' : 'code' },
    },
    ...x,
  }) as never
const B = { a: { field: 'a' }, b: { field: 'b' } }
const sending = (send: object): Partial<Node> => ({
  live: { source: 'save', load: 'submit', send } as never,
})

test('a field that follows a site value in a form that waits is itself the proof, unless something can hide it', () => {
  const hidden = {
    style: { when: [{ state: 's', is: 'one', decl: { hidden: true } }] },
  } as Partial<Node>
  const steps = {
    state: [{ name: 's', values: ['one', 'two'], initial: 'one' }],
  } as Partial<Node>
  const inStep = (...kids: Node[]) => ({
    ...node('p2', 'column', kids),
    ...hidden,
  })
  const form_ = (kids: Node[], x: Partial<Node> = sending(B)) =>
    problems(app([waiting(kids, false, { ...steps, ...x })]))
  for (const prop of ['value', 'checked']) {
    const b = follower('b', {}, prop)
    const said = says(prop === 'checked' ? 'flag' : 'code')
    assert.deepEqual(form_([b]), [], prop)
    assert.equal(form_([inStep(b)]).length, 1, prop)
    // a text outside the steps shows it as well
    assert.deepEqual(form_([inStep(b), said]), [], prop)
    assert.equal(form_([inStep(b, said)]).length, 1, prop)
  }
  assert.match(
    form_([inStep(follower())])[0]!,
    /^b bind The field .*follows the site value "code" in the form "f".*Move the field out of the steps.*or add a text/,
  )
  // by its own style
  assert.equal(form_([follower('b', hidden)]).length, 1)
  // a low control in a card that clips holds its words itself; one that clips them is no proof
  const low = { height: { n: 44, unit: 'px' } }
  const card = (b: object) => ({
    ...node('card', 'column', [follower('b', { style: { base: b } as never })]),
    style: { base: { overflow: 'clip', radius: 12 } } as never,
  })
  assert.deepEqual(form_([card(low)]), [])
  assert.equal(form_([card({ ...low, overflow: 'clip' })]).length, 1)
  assert.deepEqual(form_([card({ aspect: 4 })]), [])
  // the words of a tick or a choice stand beside its box and run out of a low one
  const options = [{ value: 'x', label: 'X' }]
  for (const [props, prop] of [
    [{ input: 'radio', options }, 'value'],
    [{ input: 'checkbox' }, 'checked'],
    [{ input: 'switch' }, 'checked'],
  ] as const)
    for (const [style, cut] of [
      [{ height: { n: 10, unit: 'px' } }, true],
      [{ maxHeight: { n: 10, unit: 'px' } }, true],
      [{}, false],
    ] as const) {
      const b = card(style)
      const f = b.children![0]!
      f.props = { ...f.props, ...props } as never
      f.bind = {
        [prop]: { from: 'value', field: prop === 'value' ? 'code' : 'flag' },
      } as never
      const said = form_([b]).filter(m => m.startsWith('b bind '))
      assert.equal(
        said.length,
        Number(cut),
        `${props.input} ${JSON.stringify(style)}`,
      )
    }
  // a static form posts every field, a live one those it names
  assert.match(
    form_([inStep(follower())], { live: undefined }).at(-1)!,
    /^b bind /,
  )
  assert.deepEqual(form_([inStep(follower())], sending({ a: B.a })), [])
  // what no agent starts is the visitor's own form
  assert.deepEqual(
    form_([inStep(follower())], { ...sending(B), tool: undefined }),
    [],
  )
})

test('a tool that sets a value which a field of a waiting form follows is not a read one', () => {
  const look = (d: object) =>
    form(
      'g',
      [
        {
          ...field('q', { key: 'q', label: 'Q' }),
          on: [{ on: 'change', do: d }] as never,
        },
        button('gb', {
          props: { label: 'S', type: 'button' },
          on: [{ on: 'click', do: { load: 'g' } }],
        } as never),
      ],
      {
        tool: tool('look'),
        live: {
          source: 'read',
          load: 'trigger',
          send: { q: { field: 'q' } },
        } as never,
      },
    )
  const cls = (doc: SiteDocument) => {
    assert.deepEqual(problems(doc), [])
    return plansOf(doc).find(p => p.name === 'look')!.class
  }
  const set = { value: 'code', from: 'q' }
  const f = waiting([follower()], false, sending(B))
  assert.equal(cls(app([f, look(set)])), 'send')
  assert.equal(cls(app([f, look({ clear: 'code' })])), 'send')
  // another value, and a form that does not wait
  assert.equal(cls(app([f, look({ ...set, value: 'other' })])), 'read')
  assert.equal(cls(app([{ ...f, tool: tool('book') }, look(set)])), 'read')
  // the value fills a field outside the form, a state follows the field and hides the form
  const holder = (when: boolean): Node => ({
    ...node('hold', 'column', [
      follower('b', {
        on: [{ on: 'change', do: { value: 'other', from: 'b' } }],
      } as never),
      waiting(
        [],
        false,
        when
          ? ({
              required: false,
              style: {
                when: [{ state: 'st', is: 'off', decl: { hidden: true } }],
              },
            } as never)
          : {},
      ),
    ]),
    state: [
      { name: 'st', values: 'on-off', initial: 'on', follows: 'b' },
    ] as never,
  })
  assert.equal(cls(app([holder(true), look(set)])), 'send')
  assert.equal(cls(app([holder(false), look(set)])), 'read')
})

test('a form that waits shows each site value it sends, whoever sets it', () => {
  // nothing on the page sets it: another page, another tab or the visit before may have
  const doc = app([waiting([])])
  assert.ok(unseen(doc))
  assert.match(
    problems(doc)[0]!,
    /^f live\.send\.sent The form "f".*"code".*Add a text/,
  )
  assert.ok(!unseen(app([waiting([says('code')])])))
  assert.ok(!unseen(app([waiting([], false)])))
  // outside the form it may be out of sight when the visitor presses
  assert.ok(unseen(app([waiting([]), says('code')])))
  assert.ok(unseen(app([waiting([says('other')])])))
  // a form that does not wait sends at the call
  assert.ok(!unseen(app([waiting([], true, { tool: tool('book') })])))
  // a field that sets the value starts empty on the next page, while the value lives on
  const sets = waiting([])
  sets.children![0]!.on = [{ on: 'change', do: { value: 'code', from: 'a' } }]
  assert.ok(unseen(app([sets])))
})

test('a value that a block stores by itself, also on another page, must be shown', () => {
  for (const load of ['view', { every: 60 }]) {
    const doc = app([waiting([])])
    const there = app([
      block('b', 'read', { load, then: [{ store: 'code', field: 'c' }] }),
    ]).pages[0]!
    doc.pages.push({
      ...there,
      id: 'there',
      slug: '/there',
      title: 'There',
      root: { ...there.root, id: 'thereroot' },
    })
    assert.ok(unseen(doc), JSON.stringify(load))
    doc.pages[0]!.root.children![0]!.children!.push(says('code'))
    assert.ok(!unseen(doc), JSON.stringify(load))
  }
})

test('a label is no proof, also one that is hidden only in the dark or on a phone', () => {
  const label = (id: string, is: string, hidden: object): Node => ({
    ...text(id, id),
    style: {
      ...hidden,
      when: [{ state: 'site.code', is, decl: { hidden: true } }],
    },
  })
  for (const hidden of [
    {},
    { dark: { hidden: true } },
    { phone: { hidden: true } },
  ])
    assert.ok(
      unseen(
        app([
          waiting([label('yes', 'no', hidden), label('no', 'yes', hidden)]),
        ]),
      ),
    )
})

test('the form and what is around it do not cut the text off', () => {
  const px = (n: number) => ({ n, unit: 'px' })
  const cases: [object, boolean][] = [
    [{ base: { height: px(90), overflow: 'clip' } }, true],
    [{ base: { overflow: 'clip' }, phone: { maxHeight: px(90) } }, true],
    [{ base: { clip: 'circle' } }, true],
    [{ base: { cut: { shape: 'notch', size: 20 } } }, true],
    [{ base: { mask: { edge: 'bottom', strength: 50 } } }, true],
    [{ dark: { fade: 'bottom' } }, true],
    // a card with round corners, and a box that scrolls
    [{ base: { overflow: 'clip' } }, false],
    [{ base: { height: px(90) } }, false],
    [{ base: { maxHeight: px(90), overflow: 'scroll-y' } }, false],
  ]
  for (const [style, cuts] of cases) {
    const f = waiting([says('code')])
    const around = { ...node('h', 'column', [f]), style: style as never }
    assert.equal(unseen(app([around])), cuts, `around ${JSON.stringify(style)}`)
    const on = waiting([says('code')], true, { style: style as never })
    assert.equal(unseen(app([on])), cuts, `on ${JSON.stringify(style)}`)
  }
})

test('no state replaces the words of a text that shows a value', () => {
  // so the value stands there in every state, and the rule for a waiting form need not look at other wordings
  for (const runs of [
    [{ text: 'Too late' }],
    [{ text: '', bind: { from: 'value', field: 'code' } }],
  ])
    assert.match(
      problems(
        app([
          {
            ...node('o', 'column', [
              waiting([
                {
                  ...says('code'),
                  style: {
                    when: [{ state: 'late', is: 'on', props: { runs } }],
                  } as never,
                },
              ]),
            ]),
            state: [{ name: 'late', values: 'on-off', initial: 'off' }],
          },
        ]),
      )[0]!,
      /These words come from data/,
    )
})

test('a language that changes the words of a form in the header must show the value too', () => {
  const doc = app([])
  doc.header.children = [waiting([says('code')])]
  assert.ok(!unseen(doc))
  doc.languages = [
    { code: 'en' },
    {
      code: 'de',
      overrides: { said: { props: { runs: [{ text: 'Zug' }] } } },
    },
  ] as never
  doc.pages[0]!.lang = 'de'
  assert.ok(unseen(doc))
})

test('a motion of a list, and one that cuts, moves along a line or fades the colour, can leave the text unseen', () => {
  // both frames name the same things
  const FROM = (x: object) => ({ ...x, ...('opacity' in x && { opacity: 0 }) })
  const plays = (...to: object[]) =>
    app([
      waiting([
        {
          ...says('code'),
          motion: to.map(x => ({
            trigger: 'load',
            steps: [{ target: 'self', from: FROM(x), to: x, durationMs: 200 }],
          })) as never,
        },
      ]),
    ])
  assert.ok(!unseen(plays({ opacity: 1 })))
  for (const x of [
    { clipRight: 100 },
    { yPercent: -200 },
    { scaleY: 0 },
    { color: '#11223300' },
  ])
    assert.ok(
      problems(plays(x)).some(m => /waits for the visitor and sends/.test(m)),
      JSON.stringify(x),
    )
  assert.ok(
    problems(plays({ opacity: 1 }, { yPx: -400 })).some(m =>
      /waits for the visitor and sends/.test(m),
    ),
  )
})

test('a tool whose field a state follows is of class page where that state dresses a form that waits', () => {
  const doc = (wrap: boolean) => {
    const search = {
      ...form('s', [field('kind', { key: 'kind', label: 'Kind' })], {
        tool: tool('search'),
        live: {
          source: 'read',
          load: 'trigger',
          send: { kind: { field: 'kind' } },
        },
      }),
    }
    search.children!.push({
      ...node('go', 'button'),
      props: { label: 'Go', type: 'button' },
      on: [{ on: 'click', do: { load: 's' } }],
    })
    const form2 = waiting([says('code')])
    return [
      {
        ...node('o', 'column', [
          search,
          {
            ...node('b', 'column', wrap ? [form2] : []),
            style: {
              when: [{ state: 'k', is: 'on', decl: { opacity: 0.6 } }],
            } as never,
          },
          ...(wrap ? [] : [form2]),
        ]),
        state: [
          { name: 'k', values: 'on-off', initial: 'off', follows: 'kind' },
        ] as never,
      },
    ]
  }
  assert.equal(classOf(doc(true), 'search'), 'page')
  assert.equal(classOf(doc(false), 'search'), 'read')
})

test('a clip cuts the text off where any block from it to the text has a limited height', () => {
  const tall = { height: { n: 90, unit: 'px' } }
  const clip = { overflow: 'clip' }
  /** `outer` around the form, `on` it, `stack` in it and `line` on the text. */
  const page = (
    outer: object,
    on: object = {},
    stack: object = {},
    line: object = {},
  ) =>
    app([
      {
        ...node('o', 'column', [
          waiting(
            [
              {
                ...node('st', 'column', [
                  { ...says('code'), style: line as never },
                ]),
                style: stack as never,
              },
            ],
            true,
            { style: on as never },
          ),
        ]),
        style: outer as never,
      },
    ])
  const cases: [string, SiteDocument, boolean][] = [
    ['height on the form', page({ base: clip }, { base: tall }), true],
    ['on a stack in it', page({ base: clip }, {}, { base: tall }), true],
    ['on the text', page({ base: clip }, {}, {}, { base: tall }), true],
    ['clip on the form', page({}, { base: clip }, { base: tall }), true],
    ['clip on a phone', page({ phone: clip }, { base: tall }), true],
    ['height in the dark', page({ base: clip }, { dark: tall }), true],
    ['height above the clip', page({ base: tall }, { base: clip }), false],
    ['fills', page({ base: { ...clip, height: 'fill' } }), true],
    [
      'a round card in it',
      page({}, {}, { base: { ...clip, radius: 12 } }),
      false,
    ],
    ['a round card around', page({ base: { ...clip, radius: 12 } }), false],
    ['a low card in it', page({}, {}, { base: { ...clip, ...tall } }), true],
    ['fills, with no clip', page({ base: { height: 'fill' } }), false],
    ['a shape', page({}, {}, { base: { ...clip, aspect: 4 } }), true],
    ['a shape, with no clip', page({}, {}, { base: { aspect: 4 } }), false],
    // out of the flow, the clip does not grow with it
    [
      'absolute',
      page({ base: clip }, {}, { base: { position: 'absolute' } }),
      true,
    ],
    [
      'a fixed text',
      page({}, {}, { base: clip }, { phone: { position: 'fixed' } }),
      true,
    ],
    [
      'relative',
      page({ base: clip }, {}, { base: { position: 'relative' } }),
      false,
    ],
    ['float', page({ base: clip }, {}, { base: { float: 'start' } }), true],
    ['pin', page({ base: clip }, {}, { base: { pin: 'top' } }), true],
    // a panel at the side that is itself out of the flow grows with its words
    [
      'a fixed panel',
      page({ base: { ...clip, radius: 12, position: 'fixed' } }),
      false,
    ],
    ['a pinned panel', page({ base: { ...clip, pin: 'top' } }), false],
    ['a floating panel', page({ base: { ...clip, float: 'start' } }), false],
    [
      'an absolute text in a fixed panel',
      page(
        { base: { ...clip, position: 'fixed' } },
        {},
        {},
        { base: { position: 'absolute' } },
      ),
      true,
    ],
    ...(['fixed', 'absolute'] as const).flatMap(position => {
      const side = { ...clip, position }
      const [top, bottom] = [
        { top: { n: 0, unit: 'px' } },
        { bottom: { n: 0, unit: 'px' } },
      ]
      return [
        [
          `${position}, held`,
          page({ base: { ...side, inset: { ...top, ...bottom } } }),
          true,
        ],
        [
          `${position}, held on a phone`,
          page({ base: { ...side, inset: top }, phone: { inset: bottom } }),
          true,
        ],
        [
          `${position} in the dark`,
          page({
            base: { ...clip, inset: { ...top, ...bottom } },
            dark: { position },
          }),
          true,
        ],
        [
          `${position}, by its top`,
          page({ base: { ...side, inset: top } }),
          false,
        ],
        [
          `${position}, by its bottom`,
          page({ base: { ...side, inset: bottom } }),
          false,
        ],
        [
          `${position}, held and scrolls`,
          page({
            base: {
              ...side,
              overflow: 'scroll-y',
              inset: { ...top, ...bottom },
            },
          }),
          false,
        ],
      ] as [string, SiteDocument, boolean][]
    }),
    [
      'a low fixed panel',
      page({ base: { ...clip, ...tall, position: 'fixed' } }),
      true,
    ],
  ]
  for (const [what, doc, cuts] of cases) assert.equal(unseen(doc), cuts, what)
  const rows = (row: unknown) =>
    app([
      {
        ...node('o', 'column', [
          waiting([
            {
              ...node('g', 'grid', [says('code')]),
              style: {
                base: { columns: [{ fr: 1 }], rows: [row] },
              } as never,
            },
          ]),
        ]),
        style: { base: clip } as never,
      },
    ])
  assert.ok(unseen(rows({ n: 40, unit: 'px' })))
  const least = { n: 40, unit: 'px' }
  assert.ok(unseen(rows({ min: 'fit', max: least })))
  assert.ok(!unseen(rows({ min: least, max: 'fit' })))
  assert.ok(!unseen(rows('fit')))
  assert.ok(!unseen(rows({ fr: 1 })))
})

test('a style that takes the text out of sight is no proof, and a small one is', () => {
  const len = (n: number, unit = 'px') => ({ n, unit })
  const shift = (x: object, y: object = len(0)) => ({ move: { x, y } })
  const fill = { from: 'ink', to: 'brand', angle: 90 }
  const away: object[] = [
    { position: 'absolute', inset: { left: len(-2000) } },
    { position: 'absolute', inset: { left: len(-100, '%') } },
    { position: 'absolute', inset: { left: len(100, '%') } },
    { position: 'fixed', inset: { top: len(-400) } },
    shift(len(-100, '%')),
    shift(len(2000)),
    shift(len(0), len(-90, 'vh')),
    { margin: [0, 0, 0, -400] },
    { margin: [0, 0, 0, -41] },
    { margin: [0, -41, 0, 0] },
    { margin: [-32, 0, 0, 0] },
    { margin: [0, 0, -32, 0] },
    { margin: -32 },
    { margin: { n: -100, unit: '%' } },
    { rotate: 90 },
    { rotate: -180 },
    { skew: { x: 45, y: 0 } },
    { scale: 0.1 },
    { scale: 1.5 },
    { rotate: 10 },
    { position: 'relative', z: -1 },
    { textFill: { ...fill, fromAlpha: 0, toAlpha: 0 } },
    { textFill: { ...fill, to: '#11223300' } },
    { color: '#11223300' },
    { filter: { brightness: 0 } },
    { opacity: 0.05 },
    { flip: { x: true, blur: 20 } },
    { animate: 'spin' },
    { filter: { brightness: 2 } },
    ...['multiply', 'screen', 'overlay', 'darken', 'color-dodge'].map(
      blend => ({ blend }),
    ),
    // the page cuts what stands out at its side
    { margin: [0, 0, 0, 400] },
    { margin: 400 },
    { padding: [0, 400, 0, 0] },
    { padding: len(100, '%') },
    ...[0.5, 4].map(width => ({ textStroke: { width, color: '#00000000' } })),
    { textStroke: { width: 1, color: '#11223340', hollow: true } },
    // a clip too narrow for the value
    ...[len(0), len(40), len(0, '%'), len(1, 'ch'), len(0, 'vw')].flatMap(n => [
      { overflow: 'clip', width: n },
      { overflow: 'clip', maxWidth: n },
    ]),
    { overflow: 'clip', maxWidth: { fillLess: 2000 } },
  ]
  const near: object[] = [
    { position: 'absolute', inset: { top: len(8), right: len(8) } },
    { position: 'relative', inset: { top: len(-4) } },
    shift(len(3), len(-4)),
    { margin: -8 },
    { margin: [40, 0, 0, -8] },
    // out to the edges of a card
    { margin: [0, -32, 0, -32] },
    { margin: [-24, -40, -24, -40] },
    { rotate: 2 },
    { rotate: 358 },
    { scale: 0.9 },
    { scale: 1.05 },
    { position: 'relative', z: 0 },
    { position: 'relative', z: 2 },
    { textFill: fill },
    { color: '#112233cc' },
    { filter: { brightness: 0.9 } },
    { opacity: 0.5 },
    { animate: 'pulse' },
    { filter: { brightness: 1.2, contrast: 1.5 } },
    { padding: [400, 24, 400, 24] },
    { padding: [0, 0, 0, 100], margin: [400, 0, 400, 100] },
    { padding: [350, 0, 0, 0] },
    { padding: { step: '2xl' } },
    { textStroke: { width: 1, color: 'ink' } },
    // the letters themselves are still painted
    { textStroke: { width: 1, color: '#00000000', hollow: false } },
    // words that stand out of a narrow block are not cut
    { width: len(0) },
    { maxWidth: len(40) },
    { overflow: 'clip', width: len(320) },
    { overflow: 'clip', width: 'fill', maxWidth: 'none' },
    { overflow: 'clip', width: len(25, '%'), maxWidth: { fillLess: 48 } },
  ]
  const onText = (style: object) => ({ ...says('code'), style: style as never })
  const onBox = (style: object, inner: Node = says('code')): Node => ({
    ...node('bx', 'column', [inner]),
    style: style as never,
  })
  // these are a text's own
  const textOnly = (d: object) => 'textFill' in d || 'textStroke' in d
  for (const [list, hides] of [
    [away, true],
    [near, false],
  ] as const)
    for (const d of list) {
      const what = JSON.stringify(d)
      assert.equal(unseen(app([waiting([onText({ base: d })])])), hides, what)
      if (textOnly(d)) continue
      assert.equal(
        unseen(app([waiting([onBox({ base: d })])])),
        hides,
        `around: ${what}`,
      )
    }
  // on the words themselves
  const onRun = (style: object) => {
    const said = says('code')
    Object.assign((said.props!.runs as object[])[0]!, { style })
    return unseen(app([waiting([said])]))
  }
  assert.ok(onRun({ color: '#11223300' }))
  assert.ok(onRun({ nowrap: true }))
  assert.ok(!onRun({ color: '#112233cc', weight: 700 }))
  // a narrow block round a clip, and one in it
  const [slim, clip] = [{ width: len(20) }, { overflow: 'clip' }]
  const nest = (out: object, inside: object) =>
    unseen(app([waiting([onBox({ base: out }, onText({ base: inside }))])]))
  assert.ok(nest(slim, clip))
  assert.ok(!nest(clip, slim))
  // what each block takes adds up, from the page down
  const deep = (blocks: object[], text: object = {}) =>
    unseen(
      app([
        waiting([
          blocks.reduceRight<Node>(
            (kid, base, i) => ({
              ...node(`n${i}`, 'columns' in base ? 'grid' : 'column', [kid]),
              style: { base } as never,
            }),
            onText({ base: text }),
          ),
        ]),
      ]),
    )
  const at = (n: number) => ({ padding: [0, 0, 0, n] })
  const share = { width: len(40, '%') }
  assert.ok(deep([at(200), at(200)]))
  assert.ok(deep([at(130), { margin: [0, 0, 0, 130] }, at(130)]))
  assert.ok(!deep([at(60), at(60), { padding: 24 }]))
  assert.ok(deep([share, share, share, clip]))
  assert.ok(!deep([share, share, share]))
  assert.ok(!deep([{ width: len(80, '%') }, { width: len(80, '%') }, clip]))
  assert.ok(
    deep([
      { maxWidth: { fillLess: 200 } },
      { maxWidth: { fillLess: 170 }, ...clip },
    ]),
  )
  assert.ok(deep([{ ...clip, width: len(120) }], { margin: [0, 0, 0, 120] }))
  // room for a wide window that a phone takes back
  assert.ok(
    !unseen(
      app([
        waiting([
          onBox({
            base: { padding: [0, 320, 0, 320] },
            phone: { padding: 16 },
          }),
        ]),
      ]),
    ),
  )
  // and one that only a wide window has too little of
  assert.ok(
    unseen(
      app([
        waiting([
          onBox({
            base: { ...clip, width: len(0) },
            phone: { width: 'fill' },
          }),
        ]),
      ]),
    ),
  )
  // the column a text stands in, not the narrow one beside it
  const cell = (columns: object[], before: Node[] = [], base: object = clip) =>
    unseen(
      app([
        waiting([
          {
            ...node('g', 'grid', [...before, onText({ base })]),
            style: { base: { columns } } as never,
          },
        ]),
      ]),
    )
  const [line, rest] = [len(1), { fr: 1 }]
  assert.ok(cell([line, rest]))
  assert.ok(cell([{ min: len(0), max: len(12) }, rest]))
  assert.ok(cell([len(2, '%'), rest]))
  assert.ok(cell([rest, line], [node('x', 'box', [])]))
  assert.ok(!cell([line, rest], [node('x', 'box', [])]))
  assert.ok(!cell([rest, line, rest]))
  assert.ok(!cell([{ min: len(0), max: 'fit' }, rest]))
  assert.ok(!cell([line, rest], [], {}))
  // a control cuts its words itself
  const control = (base: object, around: object = {}) =>
    problems(
      app([
        waiting(
          [
            onBox(
              { base: around },
              follower('b', { style: { base } } as never),
            ),
          ],
          false,
          sending(B),
        ),
      ]),
    ).length
  assert.equal(control(slim), 1)
  assert.equal(control({}, slim), 1)
  assert.equal(control({ width: len(96) }), 0)
  assert.equal(control({ width: len(96) }, clip), 0)
  assert.equal(control({ input: { width: 4 } }), 1)
  assert.equal(control({ input: { width: 96 } }), 0)
  // in one width or scheme only
  assert.ok(unseen(app([waiting([onText({ phone: { opacity: 0.05 } })])])))
  assert.ok(unseen(app([waiting([onText({ dark: { rotate: 90 } })])])))
  // together
  const twice = (d: object) =>
    unseen(app([waiting([onBox({ base: d }, onText({ base: d }))])]))
  assert.ok(twice({ opacity: 0.6 }))
  assert.ok(!twice({ opacity: 0.8 }))
  assert.ok(twice({ scale: 0.8 }))
  assert.ok(!twice({ scale: 0.9 }))
})

test('an ordinary layout of a waiting form leaves room for the value it sends, and a refusal names what takes it', () => {
  const px = (n: number) => ({ n, unit: 'px' })
  const pc = (n: number) => ({ n, unit: '%' })
  const card = { overflow: 'clip', radius: 12 }
  const box = (style: Record<string, unknown>, ...kids: Node[]): Node => ({
    ...node(
      'bx',
      'columns' in ((style.base ?? {}) as object) ? 'grid' : 'column',
      kids,
    ),
    style: style as never,
  })
  const wide = (min: number, decl: object, base: object = {}) => ({
    base,
    atWidth: [{ min, decl }],
  })
  const other = (id = 'x') => node(id, 'box', [])
  const said = (style: object = {}): Node => ({
    ...says('code'),
    style: style as never,
  })
  const field = (style: object, input = 'text', more: object = {}): Node => {
    const b: Node = follower('b', { style } as never)
    return { ...b, props: { ...b.props, input, ...more } }
  }
  const select = (style: object) =>
    field(style, 'select', { options: [{ value: 'a', label: 'A' }] })
  const same = (f: Node) => f
  const found = (form: Node, round: (f: Node) => Node) =>
    problems(
      app([
        {
          ...node('page', 'column', [round(form)]),
          style: { base: { queryWidth: true } } as never,
        },
      ]),
    )
  const text = (inner: Node, round = same) => found(waiting([inner]), round)
  const control = (inner: Node, round = same) =>
    found(waiting([inner], false, sending(B)), round)
  const round = (style: Record<string, unknown>) => (f: Node) => ({
    ...box(style, f),
    id: 'out',
  })
  const bar = (shut: object, open: object) => (f: Node) => ({
    ...node('o', 'row', [
      {
        ...node('bar', 'column', [f]),
        style: {
          base: shut,
          when: [{ state: 's', is: 'open', decl: open }],
        } as never,
      },
    ]),
    state: [{ name: 's', values: ['shut', 'open'], initial: 'shut' }],
  })
  const slim = (n: number) => ({ width: px(n) })
  const sides = (n: number) => ({ padding: [8, n, 8, n] })
  const fine: [string, string[]][] = [
    ...[64, 72, 79, 96].flatMap(n =>
      ['number', 'text'].map((input): [string, string[]] => [
        `${input} of ${n} px`,
        control(field({ base: slim(n) }, input)),
      ]),
    ),
    ['maxWidth 72', control(field({ base: { maxWidth: px(72) } }))],
    ['input.width 64', control(field({ base: { input: { width: 64 } } }))],
    ['8ch', control(field({ base: { width: { n: 8, unit: 'ch' } } }))],
    ['20 %', control(field({ base: { width: pc(20) } }))],
    [
      'a column of 72 px',
      control(
        box({ base: { columns: [{ fr: 1 }, px(72)] } }, other(), field({})),
      ),
    ],
    ['a select of 80 px', control(select({ base: slim(80) }))],
    ['a date of 80 px', control(field({ base: slim(80) }, 'date'))],
    ['a time of 80 px', control(field({ base: slim(80) }, 'time'))],
    ...[12, 16].map((n): [string, string[]] => [
      `96 px with ${n} px at each side`,
      control(field({ base: { ...slim(96), ...sides(n) } })),
    ]),
    ['64 px with 8 px', control(field({ base: { ...slim(64), ...sides(8) } }))],
    [
      'an input of 64 px with 16 px',
      control(field({ base: { ...sides(16), input: { width: 64 } } })),
    ],
    // a look that only a wide block has
    [
      'padding from 1000',
      text(said(), round(wide(1000, { padding: [40, 300, 40, 300] }))),
    ],
    [
      'margin from 600',
      text(box(wide(600, { margin: [0, 0, 0, 300] }), said())),
    ],
    [
      'maxWidth from 700',
      text(box(wide(700, { maxWidth: { fillLess: 300 } }, card), said())),
    ],
    ['20 % from 900', text(box(wide(900, { width: pc(20) }, card), said()))],
    ['a field of 20 % from 700', control(field(wide(700, { width: pc(20) })))],
    // a side bar that opens, with the form in it
    [
      '0 to 320',
      text(said(), bar({ ...slim(0), overflow: 'clip' }, slim(320))),
    ],
    [
      '320 to 0',
      text(said(), bar({ ...slim(320), overflow: 'clip' }, slim(0))),
    ],
    // cards, columns and pages
    ['a card', text(box({ base: { ...card, padding: 24 } }, said()))],
    [
      'a card in a page',
      text(
        box({ base: { ...card, padding: 32 } }, said()),
        round({ base: { padding: 24 } }),
      ),
    ],
    [
      'a wide page',
      text(said(), round({ base: { padding: [80, 120, 80, 120] } })),
    ],
    [
      'side room that a tablet takes back',
      text(
        said(),
        round({
          base: { padding: [80, 320, 80, 320] },
          tablet: { padding: 24 },
        }),
      ),
    ],
    [
      'three columns of cards',
      text(
        box(
          { base: { columns: [{ fr: 1 }, { fr: 1 }, { fr: 1 }], gap: 16 } },
          said({ base: { ...card, padding: 12 } }),
          other('y'),
          other(),
        ),
      ),
    ],
    [
      'beside a label',
      text(box({ base: { columns: [px(120), { fr: 1 }] } }, other(), said())),
    ],
    [
      'beside a side bar',
      text(said(), f =>
        box(
          {
            base: { columns: [px(280), { fr: 1 }] },
            tablet: { columns: [{ fr: 1 }] },
          },
          other(),
          f,
        ),
      ),
    ],
    [
      'beside a fixed bar',
      text(said(), round({ base: { margin: [0, 0, 0, 256] } })),
    ],
    [
      'an aside of 25 %',
      text(said(), round({ base: { ...card, width: pc(25) } })),
    ],
    [
      'out to the edges of a card',
      text(
        box(
          {
            base: {
              ...card,
              margin: [0, -24, 0, -24],
              padding: [0, 24, 0, 24],
            },
          },
          said(),
        ),
      ),
    ],
    [
      'on paper',
      text(box({ base: {}, print: { ...slim(0), overflow: 'clip' } }, said())),
    ],
    [
      'its own padding that a tablet takes back',
      control(
        field({ base: { padding: [0, 170, 0, 170] }, tablet: { padding: 14 } }),
      ),
    ],
    [
      'always fixed, in a narrow block',
      control(field({}), f =>
        box({ base: slim(40) }, round({ base: { position: 'fixed' } })(f)),
      ),
    ],
    ['fixed when open', text(said(), bar(slim(320), { position: 'fixed' }))],
    [
      'a first cell of two rows in a wide column',
      text(
        box(
          { base: { columns: [{ fr: 1 }, px(20)] } },
          { ...said({ base: card }), slot: { rows: 2 } as never },
          other(),
        ),
      ),
    ],
    [
      'fixed on a phone',
      text(
        said(),
        round({ base: { padding: 16 }, phone: { position: 'fixed' } }),
      ),
    ],
  ]
  for (const [what, told] of fine) assert.deepEqual(told, [], what)
  // and what cuts the value names the block, the style, the window and the room
  const cut: [string, string[], RegExp][] = [
    [
      '56 px',
      control(field({ base: slim(56) })),
      /1025 px, the "width" of the block "b" .* 56 px are left of the 64 px/,
    ],
    [
      'input.width',
      control(field({ base: { input: { width: 40 } } })),
      /"input\.width" of the block "b" .* 40 px are left of the 64 px/,
    ],
    [
      'a select of 72 px',
      control(select({ base: slim(72) })),
      /"width" of the block "b" .* 72 px are left of the 80 px/,
    ],
    [
      'a date of 72 px',
      control(field({ base: slim(72) }, 'date')),
      /of the 80 px/,
    ],
    [
      'a time of 72 px',
      control(field({ base: slim(72) }, 'time')),
      /of the 80 px/,
    ],
    ...[
      [0, 0, 0, 340],
      [0, 170, 0, 170],
    ].map((padding): [string, string[], RegExp] => [
      `its own padding ${padding}`,
      control(field({ base: { padding } })),
      /"padding" of the block "b"/,
    ]),
    [
      '96 px with 40 px',
      control(field({ base: { ...slim(96), ...sides(40) } })),
      /"padding" of the block "b"/,
    ],
    [
      'a page',
      text(said(), round({ base: { padding: [0, 300, 0, 24] } })),
      /"padding" of the block "out" .* 60 px are left of the 80 px/,
    ],
    [
      'the padding of a card that is wide enough',
      text(
        box(
          { base: { ...card, width: px(320), padding: [8, 8, 8, 260] } },
          said(),
        ),
      ),
      /"padding" of the block "bx"/,
    ],
    [
      'a column',
      text(
        box({ base: { columns: [px(20), { fr: 1 }] } }, said({ base: card })),
      ),
      /"columns" of the block "bx"/,
    ],
    [
      'from 1100',
      text(box(wide(1100, { ...slim(0), overflow: 'clip' }), said())),
      /1100 px, the "width" of the block "bx"/,
    ],
    [
      'a side bar with no width that does not clip: its button shows',
      text(said({ base: { overflow: 'clip' } }), bar(slim(0), slim(320))),
      /0 px are left/,
    ],
    [
      'an input of 100 px with 40 px at each side',
      control(field({ base: { ...sides(40), input: { width: 100 } } })),
      /52 px are left of the 64 px/,
    ],
    [
      'a rail with its button',
      text(said(), bar({ ...slim(64), overflow: 'clip' }, slim(320))),
      /"width" of the block "bar" .* 64 px are left/,
    ],
    [
      'fixed on a phone only',
      control(field({}), f =>
        box(
          { base: slim(40) },
          { ...box({ phone: { position: 'fixed' } }, f), id: 'in' },
        ),
      ),
      /"width" of the block "bx"/,
    ],
    [
      'a first cell of two rows',
      text(
        box(
          { base: { columns: [px(20), { fr: 1 }] } },
          { ...said({ base: card }), slot: { rows: 2 } as never },
          other(),
        ),
      ),
      /"columns" of the block "bx"/,
    ],
  ]
  for (const [what, told, says] of cut) {
    assert.equal(told.length, 1, what)
    assert.match(told[0]!, /waits for the visitor and sends/, what)
    assert.match(told[0]!, says, what)
  }
})

test('a text only a screen reader has, or one in a named colour or text style nobody can read, is no proof', () => {
  const color = (id: string, value: string, darkValue?: string) => ({
    id,
    name: id,
    value,
    ...(darkValue && { darkValue }),
  })
  const styles = {
    ...STYLES,
    colors: [
      color('solid', '#112233'),
      color('soft', '#112233cc'),
      color('gone', '#11223300'),
      color('night', '#112233', '#ffffff00'),
    ],
    text: [
      { id: 'ghost', name: 'ghost', decl: { color: { style: 'gone' } } },
      { id: 'fine', name: 'fine', decl: { color: { style: 'solid' } } },
    ],
  }
  const hides = (...kids: Node[]) =>
    unseen({ ...app([waiting(kids)]), styles } as never)
  const said = (props: object, style?: object): Node =>
    ({
      ...says('code'),
      props: { ...says('code').props, ...props },
      ...(style && { style }),
    }) as never
  assert.ok(hides(said({ visuallyHidden: true })))
  assert.ok(!hides(said({ visuallyHidden: false })))
  assert.ok(hides(said({ textStyle: 'ghost' })))
  assert.ok(!hides(said({ textStyle: 'fine' })))
  // the block's own colour wins
  assert.ok(
    !hides(said({ textStyle: 'ghost' }, { base: { color: '#112233' } })),
  )
  const dark = { style: 'night' }
  for (const [c, bad] of [
    [{ style: 'gone' }, true],
    [dark, true],
    [{ style: 'solid' }, false],
    [{ style: 'soft' }, false],
    [{ style: 'solid', alpha: 0.2 }, true],
    [{ style: 'soft', alpha: 0.6 }, true],
    [{ style: 'soft', alpha: 0.9 }, false],
    [{ mix: [{ style: 'solid' }, { style: 'gone' }, 80] }, true],
    [{ mix: [{ style: 'solid' }, { style: 'gone' }, 20] }, false],
  ] as const) {
    const what = JSON.stringify(c)
    const own = said({}, { base: { color: c } })
    assert.equal(hides(own), bad, `text ${what}`)
    const box = { ...node('bx', 'column', [says('code')]), style: own.style }
    assert.equal(hides(box), bad, `around ${what}`)
    const run = says('code')
    Object.assign((run.props!.runs as object[])[0]!, { style: { color: c } })
    assert.equal(hides(run), bad, `run ${what}`)
  }
  // a field that is its own proof paints its words itself
  const b = (color: unknown) =>
    problems({
      ...app([
        waiting(
          [follower('b', { style: { base: { input: { color } } } } as never)],
          false,
          sending(B),
        ),
      ]),
      styles,
    } as never).length
  assert.equal(b({ style: 'gone' }), 1)
  assert.equal(b({ style: 'solid' }), 0)
})

test('a field of a waiting form cannot sign the visitor out', () => {
  const doc = (name: string) => {
    const f = waiting([], false)
    f.children![0]!.on = [{ on: 'change', do: { clear: name } }] as never
    const d = app([f])
    const token = {
      name: 'token',
      type: 'text',
      initial: '',
      keep: 'tab',
      secret: { backend: 'api' },
    }
    d.values = [...d.values!, token] as never
    return problems(d)
  }
  assert.deepEqual(doc('other'), [])
  assert.match(doc('token').join(), /clears a sign-in/)
})

test('a field of a waiting form asks nothing whose reply signs the visitor out, but for an ended session', () => {
  const said = (does: object, live: object) => {
    const f = waiting([], false)
    f.children![0]!.on = [{ on: 'change', do: does }] as never
    const doc = app([f, block('blk', 'read', live)])
    const token = {
      name: 'token',
      type: 'text',
      initial: '',
      keep: 'tab',
      secret: { backend: 'api' },
    }
    doc.values = [...doc.values!, token] as never
    doc.backends = [
      ...doc.backends!,
      { name: 'maps', url: 'https://maps.example.com' },
    ]
    doc.liveSources = [
      ...doc.liveSources!,
      { name: 'far', backend: 'maps', path: '/r' },
    ]
    return problems(doc)
  }
  const out = { clear: 'token' }
  const keep = { store: 'token', field: 'token' }
  const cases: [string, object, boolean][] = [
    ['clears it', { then: [out] }, true],
    ['at any refusal', { else: [out] }, true],
    ['at another refusal', { else: [{ ...out, status: 422 }] }, true],
    ['with no answer', { else: [{ ...out, status: 0 }] }, true],
    [
      'at a 401 and at another',
      {
        else: [
          { ...out, status: 401 },
          { ...out, status: 403 },
        ],
      },
      true,
    ],
    ['the session has ended', { else: [{ ...out, status: 401 }] }, false],
    // that says nothing about the session of the key's own backend
    [
      'at a 401 of another backend',
      { source: 'far', else: [{ ...out, status: 401 }] },
      true,
    ],
    ['clears another value', { then: [{ clear: 'other' }] }, false],
    // a renewed key signs nobody out
    ['renews it', { then: [keep] }, false],
    ['renews it in a map', { then: [{ store: { token: 'token' } }] }, false],
    ['signs in over it', { then: [out, keep] }, true],
    // the page clears what a refusal stores before it writes it
    ['stores it at any refusal', { else: [keep] }, true],
    ['in a map', { else: [{ store: { token: 'token' } }] }, true],
    ['at a 422', { else: [{ ...keep, status: 422 }] }, true],
    ['at a 401', { else: [{ ...keep, status: 401 }] }, false],
    [
      'stores it at a 401 of another backend',
      { source: 'far', else: [{ ...keep, status: 401 }] },
      true,
    ],
    ['stores the reason', { else: [{ store: 'other', field: 'why' }] }, false],
  ]
  for (const [what, live, bad] of cases)
    for (const [how, does, more] of [
      ['loads', { load: 'blk' }, {}],
      [
        'sets what it sends',
        { value: 'code', from: 'a' },
        { load: 'view', send: { c: { value: 'code' } } },
      ],
    ] as const) {
      const all = said(does, { ...more, ...live }).join()
      if (bad) assert.match(all, /clears a sign-in/, `${how}: ${what}`)
      else assert.equal(all, '', `${how}: ${what}`)
    }
})

test('no change of a field of a waiting form leads, with no press, to a request that writes or to a sign-out', () => {
  const token = {
    name: 'token',
    type: 'text',
    initial: '',
    keep: 'tab',
    secret: { backend: 'api' },
  }
  const saved = (doc: SiteDocument) => {
    doc.values = [...doc.values!, token] as never
    doc.backends = [
      ...doc.backends!,
      { name: 'maps', url: 'https://maps.example.com' },
    ]
    doc.liveSources = [
      ...doc.liveSources!,
      { name: 'far', backend: 'maps', path: '/r' },
    ]
    doc.pages.push({
      ...doc.pages[0]!,
      id: 'two',
      slug: '/two',
      title: 'Two',
      root: node('tworoot', 'column', [text('tt', 'Two')]),
    })
    return validateSite(doc, known)
      .map(p => p.message)
      .join()
  }
  const off = (state: string, is: string): Partial<Node> => ({
    style: { when: [{ state, is, decl: { hidden: true } }] },
  })
  const comes = (does: object, x: Partial<Node> = {}): Node => ({
    ...node('hv', 'column', [text('hvt', 'x')]),
    on: [{ on: 'enter-view', do: does as never }],
    ...x,
  })
  /** The form, with a state that follows its first field on the block around it. */
  const around = (inside: Node[], more: Node[], does?: object) => {
    const f = waiting(inside, false)
    if (does) f.children![0]!.on = [{ on: 'change', do: does }] as never
    if (does && 'filter' in does) f.children![0]!.props!.input = 'search'
    return saved(
      app([
        {
          ...node('hold', 'column', [f, ...more]),
          state: [
            { name: 's', values: 'on-off', initial: 'off', follows: 'a' },
          ],
        } as never,
      ]),
    )
  }
  const keep = { value: 'code', from: 'a' }
  const hid = off('s', 'off')
  const byValue: Partial<Node> = {
    style: {
      base: { hidden: true },
      when: [{ state: 'site.code', is: 'two', decl: { hidden: false } }],
    },
  }
  // a second form whose field follows the value
  const second = form(
    'g',
    [
      {
        ...field('b', { key: 'b', label: 'B', required: false }),
        bind: { value: { from: 'value', field: 'code' } },
      } as Node,
    ],
    { live: { source: 'save', load: 'submit', send: { b: { field: 'b' } } } },
  )
  const posts = (value: string) =>
    block('p', 'save', { load: 'view', send: { o: { value } } })
  const asks = (live: object, source = 'read') =>
    around([], [block('q', source, live)], { load: 'q' })
  const two = { goTo: 'two' }
  const tint = (decl: object): Partial<Node> => ({
    style: { when: [{ state: 's', is: 'on', decl }] },
  })
  const rows = (does: object): Node => ({
    ...node('rows', 'list', [comes(does, { id: 'row' })]),
    repeat: { source: 'projects' },
  })
  const bad: Record<string, string> = {
    // the form that waits is lost with its page
    'a reply goes to another page': asks({ then: [two] }),
    'a refusal does': asks({ else: [two] }),
    'one refusal does': asks({ else: [{ ...two, status: 403 }] }),
    'a 401 of another backend does': asks(
      { else: [{ ...two, status: 401 }] },
      'far',
    ),
    'a block that asks again does': around(
      [],
      [
        block('q', 'read', {
          load: 'view',
          send: { c: { value: 'code' } },
          then: [two],
        }),
      ],
      keep,
    ),
    'a filter shows rows that clear the key': around(
      [],
      [rows({ clear: 'token' })],
      { filter: 'rows', field: 'title' },
    ),
    'an answer draws rows that clear the key': around(
      [],
      [
        {
          ...rows({ clear: 'token' }),
          live: { source: 'read', load: 'trigger' },
        } as Node,
      ],
      { load: 'rows' },
    ),
    'a reply closes the dialog, and a block that leaves clears the key': around(
      [],
      [
        {
          ...node('dlg', 'column', [
            {
              ...text('dh', 'Dialog'),
              props: { level: 'h2', runs: [{ text: 'Dialog' }] },
            } as Node,
            block('q', 'read', { then: [{ close: true }] }),
            {
              ...node('lv', 'column', [text('lvt', 'x')]),
              on: [{ on: 'leave-view', do: { clear: 'token' } }],
            } as Node,
          ]),
          props: { layer: 'dialog' },
        },
      ],
      { load: 'q' },
    ),
    'a shown block scrolls to one that clears the key': around(
      [],
      [
        comes({ scrollTo: 'far' }, hid),
        comes({ clear: 'token' }, { id: 'far', children: [] }),
      ],
    ),
    'a layer moves the block': around(
      [],
      [
        comes(
          { clear: 'token' },
          tint({ move: { x: { n: 0, unit: 'px' }, y: { n: 20, unit: 'px' } } }),
        ),
      ],
    ),
    'a layer makes room for it': around(
      [],
      [comes({ clear: 'token' }, tint({ bg: '#eeeeee', maxHeight: 'none' }))],
    ),
    'a field that follows the value, in a form a shown block loads': around(
      [],
      [second, comes({ load: 'g' }, hid)],
      keep,
    ),
    'the same block, always there': around(
      [],
      [second, comes({ load: 'g' })],
      keep,
    ),
    'a trigger that copies the field': around(
      [comes({ value: 'other', from: 'a' }, hid)],
      [posts('other')],
    ),
    'the same, always there': around(
      [comes({ value: 'other', from: 'a' })],
      [posts('other')],
    ),
    'a shown block clears the key': around(
      [],
      [comes({ clear: 'token' }, hid)],
    ),
    'shown by the value': around(
      [],
      [comes({ clear: 'token' }, byValue)],
      keep,
    ),
    'a block in the one that is shown': around(
      [],
      [{ ...node('in', 'column', [comes({ clear: 'token' })]), ...hid }],
    ),
    'a shown block asks, and its reply clears the key': around(
      [],
      [
        {
          ...block('q', 'read', {
            load: 'enter-view',
            then: [{ clear: 'token' }],
          }),
          ...hid,
        },
      ],
    ),
    'a shown block writes': around(
      [],
      [{ ...block('q', 'save', { load: 'enter-view' }), ...hid }],
    ),
    'the field sets the key': around([], [], { value: 'token', from: 'a' }),
  }
  for (const [what, all] of Object.entries(bad))
    assert.match(all, /sets or clears a sign-in/, what)
  const fine: Record<string, string> = {
    'a session that has ended goes to sign in': asks({
      else: [{ ...two, status: 401 }],
    }),
    'an answer for a card with no rows, around a block that is always there':
      around(
        [],
        [
          {
            ...block('q', 'read'),
            children: [comes({ clear: 'token' })],
          },
        ],
        { load: 'q' },
      ),
    'a layer only paints the block': around(
      [],
      [comes({ clear: 'token' }, tint({ bg: '#eeeeee', color: '#112233' }))],
    ),
    'a layer only paints what is around it': around(
      [],
      [
        {
          ...node('card', 'column', [
            block('q', 'save', { load: 'enter-view' }),
          ]),
          ...tint({ border: { width: 1, color: '#112233' }, shadow: 'soft' }),
        },
      ],
    ),
    'a filter of rows that only show': around(
      [],
      [rows({ value: 'other', to: 'x' })],
      { filter: 'rows', field: 'title' },
    ),
    'a shown block reads': around(
      [],
      [{ ...block('q', 'read', { load: 'enter-view' }), ...hid }],
    ),
    'a button in the shown block sends the second form': around(
      [],
      [
        second,
        {
          ...node('hv', 'column', [
            button('send', { on: [{ on: 'click', do: { load: 'g' } }] }),
          ]),
          ...hid,
        },
      ],
      keep,
    ),
    // the visitor scrolls to it, whatever the form holds
    'a block that is always there': around([], [comes({ clear: 'token' })]),
    'one shown by another state': saved(
      app([
        waiting([], false),
        {
          ...node('h2', 'column', [comes({ clear: 'token' }, off('t', 'one'))]),
          state: [{ name: 't', values: ['one', 'two'], initial: 'one' }],
        } as never,
      ]),
    ),
    'a trigger that copies the field to a value nothing sends': around(
      [comes({ value: 'other', from: 'a' }, hid)],
      [],
    ),
  }
  for (const [what, all] of Object.entries(fine)) assert.equal(all, '', what)
})

test('a link in a colour nobody can read, or a contrast that greys all out, is no proof', () => {
  const link = { link: { url: 'https://x.example' } }
  const words = (run: object, style?: object, site: object = {}) => {
    const t = says('code')
    Object.assign((t.props!.runs as object[])[0]!, run)
    const c = { ...node('c', 'column', [t]), ...(style && { style }) } as Node
    const doc = app([waiting([c])])
    return unseen({ ...doc, styles: { ...STYLES, ...site } } as never)
  }
  const gone = { base: { links: { color: '#00000000' } } }
  assert.ok(words(link, gone))
  // the words are no link
  assert.ok(!words({}, gone))
  assert.ok(!words(link, { base: { links: { color: 'inherit' } } }))
  assert.ok(!words(link, { base: { links: { underline: false } } }))
  assert.ok(words(link, undefined, { links: { color: '#ffffff11' } }))
  // the nearest wins, and a colour of the words before it
  assert.ok(
    !words(
      link,
      { base: { links: { color: '#112233' } } },
      {
        links: { color: '#ffffff11' },
      },
    ),
  )
  assert.ok(!words({ ...link, style: { color: '#112233' } }, gone))
  // a layer of the nearest block hides no base colour further out: that one shows when the layer does not hold
  const near = (style: object, out: object = gone, site: object = {}) => {
    const t = { ...says('code'), style } as Node
    Object.assign((t.props!.runs as object[])[0]!, link)
    const c = { ...node('c', 'column', [t]), style: out } as Node
    const holder = {
      ...waiting([c]),
      state: [{ name: 's', values: ['one', 'two'], initial: 'one' }],
    } as Node
    return unseen({ ...app([holder]), styles: { ...STYLES, ...site } } as never)
  }
  const solid = { links: { color: '#112233' } }
  const layers = [
    { when: [{ state: 's', is: 'two', decl: solid }] },
    { phone: solid },
    { dark: solid },
  ]
  for (const layer of layers) {
    assert.ok(near(layer), JSON.stringify(layer))
    assert.ok(near(layer, {}, { links: { color: '#ffffff11' } }))
    assert.ok(!near(layer, { base: solid }))
    assert.ok(!near({ base: solid, ...layer }))
  }
  // the same for the colour of the text itself
  assert.ok(
    near(
      { when: [{ state: 's', is: 'two', decl: { color: '#112233' } }] },
      { base: { color: '#00000000', ...solid } },
    ),
  )
  assert.ok(words({}, { base: { filter: { contrast: 0 } } }))
  assert.ok(words({}, { base: { filter: { contrast: 0.4 } } }))
  assert.ok(!words({}, { base: { filter: { contrast: 0.9 } } }))
})

test('a motion that can leave the text faded, moved or scaled is no proof, and an entrance is', () => {
  const ms = { durationMs: 300 }
  const step = (to: object, from: object = {}, target: unknown = 'self') => ({
    target,
    from: { ...from },
    to: { ...to },
    ...ms,
  })
  const plays = (steps: object[], trigger = 'load', more: object = {}) =>
    ({ motion: { trigger, steps, ...more } }) as never as Partial<Node>
  const out = step({ opacity: 0 }, { opacity: 1 })
  const into = step({ opacity: 1, yPx: 0 }, { opacity: 0, yPx: 20 })
  const cases: [string, Partial<Node>, boolean][] = [
    ['entrance', plays([into]), false],
    ['entrance in sight', plays([into], 'enter-view'), false],
    ['fades out', plays([out]), true],
    ['nearly', plays([step({ opacity: 0.05 }, { opacity: 1 })]), true],
    ['fades out in sight', plays([out], 'enter-view'), true],
    ['scaled away', plays([step({ scale: 0 }, { scale: 1 })]), true],
    ['moved away', plays([step({ xPx: 900 }, { xPx: 0 })]), true],
    [
      'a lift',
      plays([step({ yPx: -4, scale: 1.02 }, { yPx: 0, scale: 1 })], 'hover'),
      false,
    ],
    [
      'half clear',
      plays([step({ opacity: 0.5, scale: 0.9 }, { opacity: 1, scale: 1 })]),
      false,
    ],
    ['turned away', plays([step({ rotateDeg: 90 }, { rotateDeg: 0 })]), true],
    ['a full turn', plays([step({ rotateDeg: 360 }, { rotateDeg: 0 })]), false],
    ['blurred', plays([step({ blur: 20 }, { blur: 0 })]), true],
    [
      'out and in again',
      plays([out, step({ opacity: 1 }, { opacity: 0 })]),
      false,
    ],
    ['loops', plays([into], 'load', { repeat: 'loop' }), true],
    ['scrolls', plays([into], 'scroll'), true],
    ['a press', plays([step({ scale: 0.98 }, { scale: 1 })], 'press'), false],
    [
      'floats',
      plays([step({ yPx: -6 }, { yPx: 0 })], 'load', { repeat: 'loop' }),
      false,
    ],
    [
      'pulses',
      plays([step({ opacity: 0.8 }, { opacity: 1 })], 'load', {
        repeat: 'loop',
      }),
      false,
    ],
    ['drifts', plays([step({ yPx: -20 }, { yPx: 20 })], 'scroll'), false],
  ]
  for (const [what, x, strays] of cases) {
    const line = { ...says('code'), ...x }
    assert.equal(unseen(app([waiting([line])])), strays, `text ${what}`)
    const box = { ...node('bx', 'column', [says('code')]), ...x }
    assert.equal(unseen(app([waiting([box])])), strays, `box ${what}`)
    assert.equal(
      unseen(app([waiting([says('code')], true, x)])),
      strays,
      `form ${what}`,
    )
  }
  // set off from further out
  const far = (target: unknown) =>
    app([
      {
        ...node('o', 'column', [
          waiting([says('code')]),
          node('x', 'column', [text('xt', 'x')]),
        ]),
        ...plays([step({ opacity: 0 }, { opacity: 1 }, target)]),
      },
    ])
  assert.ok(unseen(far('children')))
  assert.ok(unseen(far({ id: says('code').id })))
  assert.ok(!unseen(far({ id: 'x' })))
  // a named effect, also one that names a block by the id it had before it was inserted
  const effect = (name: string, target: unknown, end: number) => ({
    name,
    tier: 1 as const,
    settings: {},
    steps: () =>
      [step({ opacity: end }, { opacity: 1 - end }, target)] as never,
  })
  const fx = registryWith(counter(), 'in-page', {
    effects: [
      effect('gone', 'self', 0),
      effect('come', 'self', 1),
      effect('far', { id: 'line' }, 0),
    ],
  })
  const named = (name: string) =>
    unseenValues(
      app([
        waiting([
          {
            ...node('box', 'column', [says('code')]),
            motion: { trigger: 'load', effect: name },
          },
        ]),
      ]),
      fx,
      STYLES,
    ).length
  assert.deepEqual(['gone', 'come', 'far'].map(named), [1, 0, 1])
  // a piece's effect names its own block, though another block of the page has that id
  const used = (id: string) =>
    unseenValues(
      Object.assign(
        app([waiting([use('u1')]), text('line', 'x')]),
        card({
          ...node('part', 'column', [
            { ...says('code'), id: 'line' },
            text(id, 'x'),
          ]),
          motion: { trigger: 'load', effect: 'far' },
        }),
      ),
      fx,
      STYLES,
    ).length
  assert.equal(used('other'), 1)
  // the same effect on another block of the piece leaves the text alone
  const beside = Object.assign(
    app([waiting([use('u1')])]),
    card({
      ...node('part', 'column', [says('code'), text('line', 'x')]),
      motion: { trigger: 'load', effect: 'far' },
    }),
  )
  assert.equal(unseenValues(beside, fx, STYLES).length, 0)
  // a block with that id, but not below the one that moves: in doubt
  const elsewhere = app([
    waiting([
      {
        ...node('box', 'column', [says('code')]),
        motion: { trigger: 'load', effect: 'far' },
      },
    ]),
    text('line', 'x'),
  ])
  assert.equal(unseenValues(elsewhere, fx, STYLES).length, 1)
  // a motion and a style, or two motions, are too faint or too small together
  const both = (inner: Partial<Node>, outer: Partial<Node>) =>
    unseen(
      app([
        waiting([
          {
            ...node('bx', 'column', [{ ...says('code'), ...inner }]),
            ...outer,
          },
        ]),
      ]),
    )
  const ends = (to: object, from: object) => plays([step(to, from)])
  const half = ends({ opacity: 0.6 }, { opacity: 1 })
  const faint = { style: { base: { opacity: 0.6 } } }
  assert.ok(!both(half, {}))
  assert.ok(both(half, faint))
  assert.ok(both(faint, half))
  assert.ok(both(half, half))
  const small = ends({ scale: 0.8 }, { scale: 1 })
  assert.ok(!both(small, {}))
  assert.ok(both(small, small))
  // in a piece, whose blocks have ids of their own
  const piece = (to: number) =>
    Object.assign(
      app([waiting([use('u1')])]),
      card({
        ...node('part', 'column', [says('code')]),
        ...plays([
          step({ opacity: to }, { opacity: 1 - to }, { id: says('code').id }),
        ]),
      }),
    )
  assert.ok(unseen(piece(0)))
  assert.ok(!unseen(piece(1)))
})

test('the text may be in a piece, but the piece in the form', () => {
  const piece = (kids: Node[]) =>
    Object.assign(app(kids), card(node('part', 'column', [says('code')])))
  assert.ok(!unseen(piece([waiting([use('u1')])])))
  assert.ok(unseen(piece([waiting([]), use('u1')])))
})

test('a text that something can hide, fold, cut or repeat does not show a value', () => {
  const holder = (x: Partial<Node>): Node => ({
    ...node('h', 'column', [says('code')]),
    ...x,
  })
  const style = (base: object) => holder({ style: { base } })
  const hides: Record<string, Node> = {
    phone: holder({ hide: { phone: true } }),
    dark: holder({ style: { dark: { hidden: true } } }),
    narrow: holder({ style: { sm: { hidden: true } } }),
    clear: style({ opacity: 0 }),
    state: holder({
      state: [{ name: 'v', values: ['a', 'b'], initial: 'a' }],
      style: { when: [{ state: 'v', is: 'b', decl: { hidden: true } }] },
    }),
    'the form’s own answer': holder({
      style: { when: [{ state: 'live', is: 'error', decl: { hidden: true } }] },
    }),
    'the value itself': holder({
      style: {
        when: [{ state: 'site.code', is: 'x', decl: { hidden: true } }],
      },
    }),
    details: holder({
      kind: 'details',
      props: { summary: 'More', open: true } as never,
    }),
    layer: holder({ props: { layer: 'popover-auto' } as never }),
    island: { ...island('chart'), children: [says('code')] },
    clamped: { ...says('code'), style: { base: { clampLines: 1 } } },
    'on a phone clamped': {
      ...says('code'),
      style: { phone: { clampLines: 2 } },
    },
    'one line': { ...says('code'), style: { base: { nowrap: true } } },
    clipped: style({ height: { n: 20, unit: 'px' }, overflow: 'clip' }),
    scrolled: style({ height: { n: 20, unit: 'px' }, overflow: 'scroll-y' }),
  }
  for (const [how, n] of Object.entries(hides))
    assert.ok(unseen(app([waiting([node('w', 'column', [n])])])), how)
})

/** A search a call fills and runs, whose field does `on`. */
const search = (...on: Record<string, unknown>[]): Node[] => {
  const q = field('q', { key: 'q', label: 'Q' })
  q.on = on.map(d => ({ on: 'change', do: d })) as never
  return [
    form(
      'sr',
      [q, button('srgo', { on: [{ on: 'click', do: { load: 'sr' } }] })],
      {
        tool: tool('search'),
        live: { source: 'read', load: 'trigger', send: { q: { field: 'q' } } },
      },
    ),
  ]
}
/** A block that asks `source`. */
const block = (id: string, source: string, live: object = {}): Node => ({
  ...node(id, 'column', []),
  live: { source, load: 'trigger', ...live } as never,
})
const classOf = (kids: Node[], name: string) => {
  const doc = app(kids)
  assert.deepEqual(problems(doc), [])
  return plansOf(doc).find(p => p.name === name)!.class
}
const shown = waiting([says('code')])
const sets = (value: string) => ({ value, from: 'q' })

test('a tool that fills a field reads only when the field’s own trigger writes nothing that is sent', () => {
  const pin = { on: 'click' as const, do: { load: 'blk' } }
  const cases: [string, Node[], 'read' | 'send'][] = [
    ['no trigger', search(), 'read'],
    ['a value nothing sends', search(sets('other')), 'read'],
    [
      'a value only a list asks with',
      [
        ...search(sets('other')),
        block('l', 'read', { load: 'view', send: { o: { value: 'other' } } }),
      ],
      'read',
    ],
    [
      'a value the waiting form sends',
      [shown, ...search(sets('code'))],
      'send',
    ],
    ['a clear of it', [shown, ...search({ clear: 'code' })], 'send'],
    [
      'a block that posts',
      [...search({ load: 'blk' }), block('blk', 'save')],
      'send',
    ],
    [
      'a block that reads',
      [...search({ load: 'blk' }), block('blk', 'read')],
      'read',
    ],
    [
      'a value that a write sends at a press',
      [
        ...search(sets('other')),
        block('blk', 'save', { send: { o: { value: 'other' } } }),
        button('b', { on: [pin] }),
      ],
      'send',
    ],
    [
      'a value another form sends, also with a GET',
      [
        ...search(sets('other')),
        form('g', [field('b', { key: 'b', label: 'B' })], {
          live: {
            source: 'read',
            load: 'submit',
            send: { o: { value: 'other' } },
          },
        }),
      ],
      'send',
    ],
    [
      'a value a list asks with, whose answer sets the one that is sent',
      [
        shown,
        ...search(sets('other')),
        block('l', 'read', {
          load: 'view',
          send: { o: { value: 'other' } },
          then: [{ store: 'code', field: 'c' }],
        }),
      ],
      'send',
    ],
    [
      'a value an island hears of',
      [...search(sets('other')), island('chart')],
      'send',
    ],
    [
      'a value that hides the waiting form',
      [
        {
          ...node('h', 'column', [{ ...shown, required: false }]),
          style: {
            when: [{ state: 'site.other', is: 'x', decl: { hidden: true } }],
          },
        },
        ...search(sets('other')),
      ],
      'send',
    ],
  ]
  for (const [what, kids, is] of cases)
    assert.equal(classOf(kids, 'search'), is, what)
  // a filter or a sort of the rows writes nothing, also beside a form that waits
  for (const d of [{ filter: 'rows', field: 'title' }, { sort: 'rows' }]) {
    const rows: Node = {
      ...node('rows', 'list', [node('row', 'column', [])]),
      repeat: { source: 'projects' },
    }
    const doc = app([shown, rows, ...search(d)])
    Object.assign(
      doc.pages[0]!.root.children!.at(-1)!.children![0]!.props!,
      'sort' in d
        ? { input: 'select', options: [{ value: 'title', label: 'Title' }] }
        : { input: 'search' },
    )
    assert.deepEqual(validateSite(doc, known), [])
    assert.equal(
      plansOf(doc, known).find(p => p.name === 'search')!.class,
      'read',
    )
  }
  // a secret goes with every request to its backend
  const keyed = app(search(sets('other')))
  keyed.values = POSTS.values.map(v => ({
    ...v,
    ...(v.name === 'other' && { secret: { backend: 'api' } }),
  }))
  assert.deepEqual(problems(keyed), [])
  assert.equal(plansOf(keyed)[0]!.class, 'send')
  // the field may be in a piece
  const doc = app([shown, ...search()])
  const [q] = doc.pages[0]!.root.children!.at(-1)!.children!.splice(0, 1)
  q!.on = [{ on: 'change', do: { value: 'code', from: 'q' } }]
  doc.pages[0]!.root.children!.at(-1)!.children!.unshift(use('u1'))
  Object.assign(doc, card(node('part', 'column', [q!])))
  assert.deepEqual(problems(doc), [])
  assert.equal(plansOf(doc).find(p => p.name === 'search')!.class, 'send')
})

test('a tool whose rows move the page is no more than a change of the page where moving it can write, or change what is sent', () => {
  const comes = (
    on: 'enter-view' | 'leave-view' | 'hover',
    d: object,
  ): Node => ({
    ...node('c', 'column', [text('ct', 'c')]),
    on: [{ on, do: d as never }],
  })
  const cases: [string, Node[], 'read' | 'page'][] = [
    [
      'sets what is sent',
      [shown, comes('enter-view', { value: 'code', to: 'x' })],
      'page',
    ],
    [
      'under the mouse',
      [shown, comes('hover', { value: 'code', to: 'x' })],
      'page',
    ],
    ['leaves', [shown, comes('leave-view', { clear: 'code' })], 'page'],
    [
      'posts',
      [comes('enter-view', { load: 'blk' }), block('blk', 'save')],
      'page',
    ],
    [
      'reads',
      [comes('enter-view', { load: 'blk' }), block('blk', 'read')],
      'read',
    ],
    [
      'sets what nothing sends',
      [shown, comes('enter-view', { value: 'other', to: 'x' })],
      'read',
    ],
    [
      'posts as it comes',
      [block('blk', 'save', { load: 'enter-view' })],
      'page',
    ],
    [
      'reads as it comes',
      [block('blk', 'read', { load: 'enter-view' })],
      'read',
    ],
  ]
  for (const [what, kids, is] of cases)
    assert.equal(classOf([...kids, ...search()], 'search'), is, what)
  // it may still ask questions of its own
  const doc = app([
    shown,
    comes('enter-view', { value: 'code', to: 'x' }),
    lazy({
      tool: { ...tool('refresh'), fields: [{ key: 'day', label: 'Day' }] },
    }),
    button('go', { on: [loads] }),
  ])
  assert.deepEqual(problems(doc), [])
})

test('a form that waits is refused where filling its field makes another block send', () => {
  const doc = (on: object[], ...kids: Node[]) => {
    const f = waiting([], false)
    f.children![0]!.on = on.map(d => ({ on: 'change', do: d })) as never
    return app([f, ...kids])
  }
  const refused = (d: SiteDocument) =>
    problems(d).filter(m => /already send.*\(field "Name", id "a"\)/.test(m))
      .length
  const keep = { value: 'other', from: 'a' }
  const sends = { send: { t: { value: 'other' } } }
  assert.equal(
    refused(doc([keep, { load: 'blk' }], block('blk', 'save', sends))),
    1,
  )
  // with nothing of the form in it
  assert.equal(refused(doc([{ load: 'blk' }], block('blk', 'save'))), 1)
  // through the value alone
  assert.equal(
    refused(
      doc([keep], block('blk', 'save', { ...sends, load: 'enter-view' })),
    ),
    1,
  )
  assert.equal(
    refused(
      doc(
        [keep],
        block('l', 'read', {
          load: 'view',
          ...sends,
          then: [{ store: 'code', field: 'c' }],
        }),
        block('blk', 'save', { load: 'view', send: { c: { value: 'code' } } }),
      ),
    ),
    1,
  )
  // a trigger can load a form that else sends at a press
  const form2 = form('g', [field('b', { key: 'b', label: 'B' })], {
    live: { source: 'save', load: 'submit', ...sends },
  })
  const loads2 = (on: string): Node => ({
    ...node('c', 'column', [text('ct', 'c')]),
    on: [{ on, do: { load: 'g' } }] as never,
  })
  assert.equal(refused(doc([{ load: 'g' }], form2)), 1)
  for (const on of ['enter-view', 'leave-view', 'hover'])
    assert.equal(refused(doc([keep], form2, loads2(on))), 1, on)
  assert.deepEqual(
    problems(
      doc(
        [keep],
        form2,
        button('b2', { on: [{ on: 'click', do: { load: 'g' } }] }),
      ),
    ),
    [],
  )
  assert.deepEqual(problems(doc([keep], form2)), [])
  // a use of a piece can give one of its parts the trigger
  const used = (on: string) =>
    Object.assign(
      doc(
        [keep],
        form2,
        use('u1', {
          overrides: { ct2: { on: [{ on, do: { load: 'g' } }] } },
        } as never),
      ),
      card(
        node('part', 'column', [
          { ...node('ct2', 'column', [text('ct3', 'c')]) },
        ]),
      ),
    )
  assert.equal(refused(used('enter-view')), 1)
  assert.equal(refused(used('click')), 0)
  // a read, a write behind the visitor's own press, and a value nothing sends
  const press = button('b', { on: [{ on: 'click', do: { load: 'blk' } }] })
  for (const d of [
    doc([keep, { load: 'blk' }], block('blk', 'read', sends)),
    doc([keep], block('blk', 'save', sends), press),
    doc([keep]),
  ])
    assert.deepEqual(problems(d), [])
})
