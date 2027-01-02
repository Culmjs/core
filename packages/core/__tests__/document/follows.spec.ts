import assert from 'node:assert/strict'
import test from 'node:test'
import {
  API_VERSION,
  compilePage,
  compileSurface,
  validateSite,
  type Node,
  type SiteDocument,
} from '../../src/index.ts'
import { toolPlans } from '../../src/validate/index.ts'
import { node, sampleRegistry, siteWith, text } from '../kit.ts'
import { counter, island, registryWith } from '../islandKit.ts'
import { PROFILE, surfaceDoc, surfaceRegistry } from '../surfaceKit.ts'

const registry = sampleRegistry()
const field = (id: string, props: object = {}, style?: object): Node =>
  ({
    ...node(id, 'field'),
    props: { label: id, post: id, ...props },
    ...(style && { style }),
  }) as Node
const options = ['yes', 'no'].map(value => ({ value, label: value }))
const close = (props: object = {}) =>
  field('fclose', { input: 'radio', options, ...props })
const shownAt = (state: string, is: string) => ({
  base: { hidden: true },
  when: [{ state, is, decl: { hidden: false } }],
})
const hours = (style: object = shownAt('closed', 'yes')) =>
  field('hours', { required: true }, style)
const CLOSED = {
  name: 'closed',
  values: ['none', 'yes', 'no'],
  initial: 'none',
  follows: 'fclose',
}
const form = (state: object | undefined, ...children: Node[]): Node =>
  ({
    ...node('fm', 'form', children),
    // a field a state may hide
    required: false,
    props: { formId: 'F' },
    ...(state && { state: [state] }),
  }) as Node
const html = (nodes: Node[], more: Partial<SiteDocument> = {}) => {
  const r = compilePage(siteWith(nodes, more), 'home', { registry })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r.html
}
const said = (nodes: Node[], more: Partial<SiteDocument> = {}) =>
  validateSite(siteWith(nodes, more), registry).map(p => p.message)

test('a state that follows a radio is told by CSS from the control, and by the script', () => {
  const page = html([form(CLOSED, close(), hours())])
  assert.match(
    page,
    /<form[^>]* data-s-closed="none"[^>]* data-sf="closed:fclose:none\.yes\.no"/,
  )
  assert.match(page, /<fieldset[^>]* data-fo="fclose"/)
  assert.ok(
    page.includes(
      ':where([data-s-closed]:has([data-fo="fclose"] [value="yes"]:checked:not([data-no]))) .',
    ),
  )
  // it is required only while it shows: the script says so
  assert.match(page, /<input name="hours"[^>]* data-req/)
  assert.ok(!/<input name="hours"[^>]* required/.test(page))
  assert.ok(
    page.includes(
      `data-w="[[&quot;&quot;,&quot;&quot;,{&quot;o&quot;:1}],[&quot;s-closed&quot;,&quot;yes&quot;,{&quot;o&quot;:0}]]"`,
    ),
  )
  assert.ok(page.includes('document._W'))
})

test('the value for "none chosen", and the two of a tick, are told by what is not checked', () => {
  const none = html([form(CLOSED, close(), hours(shownAt('closed', 'none')))])
  assert.ok(
    none.includes(
      ':where([data-s-closed]:not(:has([data-fo="fclose"] :is([value="yes"],[value="no"]):checked:not([data-no])))) .',
    ),
  )
  const tick = { name: 'gift', values: 'on-off', initial: 'off', follows: 'g' }
  for (const [is, sel] of [
    ['on', '[data-s-gift]:has([data-fo="g"] :checked:not([data-no]))'],
    ['off', '[data-s-gift]:not(:has([data-fo="g"] :checked:not([data-no])))'],
  ] as const)
    assert.ok(
      html([
        form(
          tick,
          field('g', { input: 'checkbox' }),
          hours(shownAt('gift', is)),
        ),
      ]).includes(`:where(${sel}) .`),
      is,
    )
})

test('a state that follows a text field or a block is the script’s, and a button that waits for it is not dead without one', () => {
  const page = html([
    form(
      { name: 'ready', values: 'on-off', initial: 'off', follows: 'one' },
      node('one', 'column', [field('who', { required: true })]),
      {
        ...node('go', 'button'),
        props: { label: 'Send', disabled: true },
        style: {
          when: [{ state: 'ready', is: 'on', props: { disabled: false } }],
        },
      } as Node,
    ),
  ])
  assert.match(page, /<div[^>]* data-fo="one"/)
  assert.match(page, /<button[^>]* data-w="[^"]*"/)
  assert.ok(!/<button[^>]* disabled/.test(page))
})

test('disabled and current start as the state does', () => {
  const size = (id: string, is: string) =>
    ({
      ...node(id, 'button'),
      props: { label: id },
      style: {
        when: [
          { state: 'colour', is, props: { disabled: true, current: true } },
        ],
      },
    }) as Node
  const page = html([
    {
      ...node('h', 'column', [size('m', 'moss'), size('l', 'clay')]),
      state: [{ name: 'colour', values: ['moss', 'clay'], initial: 'moss' }],
    },
  ])
  const [m, l] = [...page.matchAll(/<button[^>]*>/g)].map(x => x[0])
  assert.match(m!, / disabled/)
  assert.match(m!, / aria-current="page"/)
  assert.ok(!/ disabled| aria-current/.test(l!), l)
})

test('a page with none of it has no follow part', () => {
  const plain = html([form(undefined, close(), field('hours'))])
  assert.ok(!/document\._W|data-fo=|data-w=|data-req/.test(plain))
})

test('a state that cannot follow its node is refused, in words that say what to do', () => {
  const at = (s: object, ...kids: Node[]) =>
    said([form({ ...CLOSED, ...s }, ...kids)])
  assert.deepEqual(at({}, close(), hours()), [])
  assert.deepEqual(at({ follows: 'gone' }, close()), [
    'The state "closed" follows "gone", which is not inside this block: put the state on a block that holds the field.',
  ])
  assert.deepEqual(at({ values: ['none', 'maybe'] }, close()), [
    'The state "closed" follows a field with no option "maybe": its values are the field\'s options, and one more for "none chosen".',
  ])
  assert.deepEqual(at({ follows: 'b' }, node('b', 'column', [close()])), [
    'The state "closed" follows a block, so its values are "on-off".',
  ])
  assert.deepEqual(at({}, close({ value: 'yes' })), [
    'The state "closed" starts as "none", but its field starts as "yes".',
  ])
  assert.deepEqual(at({ follows: 't' }, text('t', 'x')), [
    'The state "closed" follows "t", which is neither a field nor a block with fields: a row, column, grid, box or form.',
  ])
  assert.deepEqual(
    at({}, close(), {
      ...node('b', 'button'),
      props: { label: 'x' },
      on: [{ on: 'click', do: { set: 'closed', to: 'yes' } }],
    } as Node),
    [
      'The state "closed" follows a field, so nothing else can set it: change the field.',
    ],
  )
  assert.ok(
    said([
      {
        ...node('out', 'column', [
          {
            ...node('list', 'list', [
              node('row', 'column', [field('q', { post: undefined })]),
            ]),
            repeat: { source: 'projects' },
          },
        ]),
        state: [{ name: 's', values: 'on-off', initial: 'off', follows: 'q' }],
      },
    ]).includes(
      'The state "s" follows "q", which is drawn more than once: follow a field that is there once.',
    ),
  )
})

test('a state that changes what it waits for is refused, by itself or through others', () => {
  const block = (...kids: Node[]) => node('one', 'column', kids)
  const ready = (follows = 'one', name = 'ready') => ({
    name,
    values: 'on-off',
    initial: 'off',
    follows,
  })
  const more = (state: string, style: object = shownAt(state, 'on')) =>
    field('more', { required: true }, style)
  const at = (states: object[], ...kids: Node[]) =>
    said([{ ...form(undefined, ...kids), state: states } as Node])
  const itself =
    'The state "ready" waits for "one", and hides or disables "more" in it, so it would switch for ever: move "more" out of "one", or show it by another state.'
  assert.deepEqual(at([ready()], block(field('who'), more('ready'))), [itself])
  // switched off, or shown when it is off, is the same
  assert.deepEqual(
    at(
      [ready()],
      block(
        field('who'),
        more('ready', {
          when: [{ state: 'ready', is: 'off', props: { disabled: true } }],
        }),
      ),
    ),
    [itself],
  )
  // a block between them hides it
  assert.deepEqual(
    at(
      [ready()],
      block(field('who'), {
        ...node('in', 'column', [
          { ...field('more'), required: false } as Node,
        ]),
        style: shownAt('ready', 'on'),
      } as Node),
    ),
    [itself],
  )
  // the block it waits for is itself hidden by it
  assert.deepEqual(
    at([ready()], {
      ...block(field('more')),
      style: shownAt('ready', 'on'),
    } as Node),
    [itself],
  )
  // through a second state
  assert.deepEqual(
    at(
      [ready(), ready('late', 'next')],
      block(field('who'), more('next')),
      field('late', {}, shownAt('ready', 'on')),
    ),
    [
      'The state "ready" waits for "one", and hides or disables "more" in it through the state "next", so it would switch for ever: move "more" out of "one", or show it by another state.',
      'The state "next" waits for "late", and hides or disables it through the state "ready", so it would switch for ever: show "late" by another state.',
    ],
  )
  // a question that its own answer hides
  assert.deepEqual(
    at(
      [CLOSED],
      field(
        'fclose',
        { input: 'radio', options },
        { when: [{ state: 'closed', is: 'yes', decl: { hidden: true } }] },
      ),
    ),
    [
      'The state "closed" waits for "fclose", and hides or disables it, so it would switch for ever: show "fclose" by another state.',
    ],
  )
  // what may wait: a button in the block, a field outside it, a field in it that another answer shows, and a choice that is only disabled
  const wait = {
    ...node('next', 'button'),
    props: { label: 'Next', disabled: true },
    style: { when: [{ state: 'ready', is: 'on', props: { disabled: false } }] },
  } as Node
  assert.deepEqual(at([ready()], block(field('who'), wait), more('ready')), [])
  assert.deepEqual(at([ready(), CLOSED], block(close(), hours())), [])
  assert.deepEqual(
    at([CLOSED], close({})).concat(
      at(
        [CLOSED],
        field(
          'fclose',
          { input: 'radio', options },
          { when: [{ state: 'closed', is: 'yes', props: { disabled: true } }] },
        ),
      ),
    ),
    [],
  )
})

test('a question that is asked after another starts with nothing chosen, whatever it is preset to', () => {
  const at = (state: object, b: Node) =>
    said([
      {
        ...form(undefined, close(), b, field('hours', {}, shownAt('b', 'no'))),
        state: [CLOSED, { name: 'b', follows: 'b', ...state }],
      } as Node,
    ])
  const pick = (value: string) =>
    field('b', { input: 'radio', options, value }, shownAt('closed', 'yes'))
  const tick = field(
    'b',
    { input: 'checkbox', checked: true },
    shownAt('closed', 'yes'),
  )
  assert.deepEqual(
    at({ values: ['none', 'yes', 'no'], initial: 'none' }, pick('yes')),
    [],
  )
  assert.deepEqual(at({ values: ['yes', 'no'], initial: 'yes' }, pick('yes')), [
    'The state "b" starts as "yes", but its field is asked only after another answer, so it starts with nothing chosen: give the state one more value for that, and start there.',
  ])
  // "off" is what a tick gives while nobody is asked
  const onOff = (initial: string) =>
    said([
      {
        ...form(undefined, close(), tick),
        state: [CLOSED, { name: 'b', values: 'on-off', initial, follows: 'b' }],
      } as Node,
    ])
  assert.deepEqual(onOff('off'), [])
  assert.deepEqual(onOff('on'), [
    'The state "b" starts as "on", but its field is asked only after another answer, so it starts with nothing chosen: start the state at "off".',
  ])
})

test('a question that a state of the header hides starts with nothing chosen too', () => {
  const at = (values: string[], header: object) => {
    const doc = siteWith([
      form(
        { name: 'b', values, initial: values[0], follows: 'b' },
        field(
          'b',
          { input: 'radio', options, value: 'yes' },
          shownAt('m', 'on'),
        ),
      ),
    ])
    const ask = {
      ...node('hform', 'form', [field('hf', { input: 'checkbox' })]),
      props: { formId: 'H' },
    } as Node
    doc.header.children = [ask, ...(doc.header.children ?? [])]
    doc.header.state = [
      { name: 'm', values: 'on-off', initial: 'off', ...header },
    ] as never
    return validateSite(doc, registry).map(p => p.message)
  }
  assert.deepEqual(at(['none', 'yes', 'no'], { follows: 'hf' }), [])
  assert.deepEqual(at(['yes', 'no'], { follows: 'hf' }), [
    'The state "b" starts as "yes", but its field is asked only after another answer, so it starts with nothing chosen: give the state one more value for that, and start there.',
  ])
  // a state of the header that follows nothing asks no question
  assert.deepEqual(at(['yes', 'no'], {}), [])
})

test('a circle in a component is refused where the component is used', () => {
  const root = form(
    { name: 'ready', values: 'on-off', initial: 'off', follows: 'one' },
    node('one', 'column', [
      field('who'),
      field('more', {}, shownAt('ready', 'on')),
    ]),
  )
  const told = validateSite(
    siteWith([{ ...node('use', 'instance'), component: 'cm' } as Node], {
      components: [{ id: 'cm', name: 'Part', root, props: [], variants: [] }],
    } as Partial<SiteDocument>),
    registry,
  )
  assert.deepEqual(
    told.map(p => p.nodeId),
    ['use'],
  )
  assert.match(told[0]!.message, /waits for "use\.one", and hides/)
})

test('disabled and current are refused where they cannot work', () => {
  const state = [{ name: 's', values: 'on-off' as const, initial: 'off' }]
  const at = (w: Node, props: object) =>
    said([
      {
        ...node('h', 'column', [
          { ...w, style: { when: [{ state: 's', is: 'on', props }] } } as Node,
        ]),
        state,
      },
    ])
  const link = {
    ...node('b', 'button'),
    props: { label: 'x', link: { url: 'https://a.example' } },
  } as Node
  assert.deepEqual(at(link, { disabled: true }), [
    'A link cannot be disabled: hide it, or use a button.',
  ])
  assert.deepEqual(at(link, { current: 'auto' }), [
    'A when entry sets current to true or false.',
  ])
  assert.deepEqual(at(text('t', 'x'), { disabled: true }), [
    'A text takes no "disabled" in a when entry.',
  ])
})

test('the words a visually hidden text takes for a state hold no link either', () => {
  const at = (run: object) =>
    said([
      {
        ...node('h', 'column', [
          {
            ...text('t', 'x'),
            props: { level: 'p', runs: [{ text: 'x' }], visuallyHidden: true },
            style: {
              when: [{ state: 's', is: 'on', props: { runs: [run] } }],
            },
          } as Node,
        ]),
        state: [{ name: 's', values: 'on-off', initial: 'off' }],
      },
    ])
  assert.deepEqual(at({ text: 'x' }), [])
  assert.deepEqual(at({ text: 'x', link: { url: 'https://a.example' } }), [
    'A keyboard would land on a link nobody sees: show the text.',
  ])
})

test('a surface runs no such script, and says so', () => {
  const at = (...nodes: Node[]) => {
    const r = compileSurface(surfaceDoc(...nodes), {
      registry: surfaceRegistry(),
      profile: PROFILE,
    })
    return r.ok ? [] : r.problems.map(p => p.message)
  }
  assert.ok(
    at({
      ...node('h', 'column', [
        { ...node('q', 'field'), props: { input: 'checkbox', label: 'x' } },
      ]),
      state: [{ name: 's', values: 'on-off', initial: 'off', follows: 'q' }],
    } as Node).includes(
      'A surface runs no form script, so a state there cannot follow a field: set it with a button.',
    ),
  )
  assert.ok(
    at({
      ...node('h', 'column', [
        {
          ...text('t', 'x'),
          style: { when: [{ state: 's', is: 'on', props: { current: true } }] },
        } as Node,
      ]),
      state: [{ name: 's', values: 'on-off', initial: 'off' }],
    }).includes(
      'A surface runs no script for this: show one of two buttons with hidden.',
    ),
  )
})

test('a tool asks the question first, and does not require the answer that may stay hidden', () => {
  const doc = siteWith(
    [
      {
        ...form(CLOSED, hours(), close({ required: true })),
        tool: { name: 'close_street', description: 'Asks to close a street' },
      },
    ],
    { agents: { tools: true } } as Partial<SiteDocument>,
  )
  assert.deepEqual(validateSite(doc, registry), [])
  const [plan] = toolPlans(doc, registry, 'home')
  assert.deepEqual(
    plan!.params.map(p => p.name),
    ['fclose', 'hours'],
  )
  assert.deepEqual(plan!.input.required, ['fclose'])
  assert.match(
    plan!.input.properties!.hours!.description!,
    /Asked only when fclose is yes\.$/,
  )
})

test('a tool counts the steps of a time that may stay hidden as the browser does: not from its value', () => {
  const at = (props: object) => {
    const doc = siteWith(
      [
        {
          ...form(
            CLOSED,
            close(),
            field('at', { input: 'time', ...props }, shownAt('closed', 'yes')),
          ),
          tool: { name: 'close_street', description: 'Asks to close a street' },
        },
      ],
      { agents: { tools: true } } as Partial<SiteDocument>,
    )
    assert.deepEqual(validateSite(doc, registry), [])
    // the value is not in the control, so the browser has no other start than min
    assert.doesNotMatch(
      html([
        form(
          CLOSED,
          close(),
          field('at', { input: 'time', ...props }, shownAt('closed', 'yes')),
        ),
      ]),
      /<input[^>]* name="at"[^>]* value=/,
    )
    return toolPlans(doc, registry, 'home')[0]!.input.properties!.at!
      .description
  }
  const when = ' Asked only when fclose is yes.'
  assert.equal(
    at({ value: '09:00:30' }),
    `at (HH:MM:SS every 60 seconds from 00:00)${when}`,
  )
  assert.equal(
    at({ value: '09:00:30', min: '09:00:30' }),
    `at (HH:MM:SS every 60 seconds from 09:00:30)${when}`,
  )
  assert.equal(at({ value: '09:05' }), `at (HH:MM)${when}`)
})

test('an island offers an act while a site value or a state is what it asks for', () => {
  const act = (name: string) => ({
    name,
    description: `Does ${name}.`,
    class: 'read' as const,
  })
  const reg = registryWith(
    counter({
      acts: [act('times'), act('book'), { ...act('now'), changes: true }],
    }),
  )
  reg.use({
    name: 'agent',
    version: 1,
    api: [API_VERSION],
    runs: ['build', 'browser'],
    trust: 'in-page',
    toolScript: { code: '1', table: 2 },
  })
  const doc = (when: object, tools = true, more: object = {}) =>
    siteWith(
      [
        island('chart', {}, {
          acts: ['times', { act: 'book', when, ...more }],
        } as Partial<Node>),
      ],
      {
        ...(tools && { agents: { tools: true } }),
        backends: [{ name: 'api', url: 'https://api.example' }],
        values: [
          { name: 'signed', type: 'boolean', initial: false, keep: 'tab' },
          {
            name: 'token',
            type: 'text',
            initial: '',
            keep: 'tab',
            secret: { backend: 'api' },
          },
        ],
      } as Partial<SiteDocument>,
    )
  const page = (d: SiteDocument) => {
    const r = compilePage(d, 'home', { registry: reg })
    assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
    return r
  }
  const signed = { state: 'site.signed', is: 'true' }
  const r = page(doc(signed))
  // the table lists both; the first page offers the one that needs nothing
  assert.match(r.html, /"n":"book"/)
  assert.match(r.html, / data-t="times"/)
  assert.ok(
    r.html.includes(
      'data-w="[[&quot;v-signed&quot;,&quot;true&quot;,{},&quot;book&quot;]]"',
    ),
  )
  // the page keeps the value for it
  assert.match(r.html, /<html[^>]* data-v-signed="false"/)
  assert.ok(r.assets?.some(a => a.path === '_culm/live.js'))
  assert.match(
    page(doc({ state: 'site.token', is: 'unset' })).html,
    / data-t="times book"/,
  )
  // under the name the page gives it, which is the one in the table
  const named = page(doc(signed, true, { name: 'reserve' })).html
  assert.match(named, /"n":"reserve"/)
  assert.match(named, / data-t="times"/)
  assert.ok(named.includes('{},&quot;reserve&quot;]]'))
  assert.deepEqual(
    validateSite(doc(signed, true, { act: 'now' }), reg).map(p => [
      p.path,
      p.message,
    ]),
    [
      [
        'acts.1.when',
        'An act with changes: true takes no when: the island itself says what it offers now.',
      ],
    ],
  )
  // with tools off none of it is on the page
  assert.ok(
    !/data-w=|data-v-signed|document\._W/.test(page(doc(signed, false)).html),
  )
  const told = (when: object) =>
    validateSite(doc(when), reg).map(p => [p.path, p.message])
  assert.deepEqual(told({ state: 'site.token', is: 'yes' }), [
    ['acts.1.when', 'A secret value reads only as set or unset.'],
  ])
  assert.deepEqual(told({ state: 'gone', is: 'on' }), [
    [
      'acts.1.when',
      'Its act reacts to "gone", a state that this node and the nodes around it do not hold.',
    ],
  ])
  assert.deepEqual(told({ state: 'site.signed' }), [
    [
      'acts.1',
      'An act it offers is its name, or { act, name, description, when: { state, is } }.',
    ],
  ])
})
