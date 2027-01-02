import assert from 'node:assert/strict'
import test from 'node:test'
import { Ajv2020 } from 'ajv/dist/2020.js'
import {
  compilePage,
  compileSurface,
  fieldType,
  toolPlans,
  toolsOf,
  validateSite,
  type Node,
  type SiteDocument,
} from '../../src/index.ts'
import { node, sampleRegistry, siteWith } from '../kit.ts'
import { PROFILE, surfaceDoc } from '../surfaceKit.ts'

const registry = sampleRegistry()
const rawField = (id: string, props: object, style?: object) =>
  ({
    ...node(id, 'field'),
    props: { input: 'time', label: 'Start', ...props },
    ...(style && { style }),
  }) as Node
const field = (id: string, props: object, style?: object) =>
  rawField(id, { post: id, ...props }, style)
const form = (fields: Node[], more: object = {}) =>
  ({
    ...node('fm', 'form', [
      ...fields,
      { ...node('go', 'button'), props: { label: 'Send' } } as Node,
    ]),
    ...more,
  }) as Node
const html = (
  props: object,
  more: Partial<SiteDocument> = {},
  formMore: object = {},
) => {
  const r = compilePage(
    siteWith([form([field('at', props)], formMore)], more),
    'home',
    { registry },
  )
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r.html
}
const said = (props: object, style?: object) =>
  validateSite(siteWith([form([field('at', props, style)])]), registry).map(
    p => [p.path, p.message],
  )
const paths = (props: object) => said(props).map(p => p[0])

test('a labelled time field compiles to a native time input with its bounds, value and no date script', () => {
  const page = html({
    label: 'Start time',
    value: '09:05',
    min: '08:00',
    max: '23:59',
    step: 900,
    required: true,
  })
  assert.match(
    page,
    /<label[^>]*>Start time<input name="at"[^>]* required="" type="time" min="08:00" max="23:59" step="900" value="09:05"><\/label>/,
  )
  assert.ok(!page.includes('data-cal='))
  assert.ok(!page.includes('data-day='))
  assert.ok(!page.includes('document._Z'))
  assert.ok(!page.includes('document._K'))
  assert.ok(!page.includes('.s-cal'))

  // empty optional field emits no value or required attribute on this input
  const optional = html({ label: 'Optional time' })
  const match = optional.match(
    /<label[^>]*>Optional time(<input\b[^>]*>)<\/label>/,
  )
  assert.ok(match, optional)
  const inputTag = match[1]!
  assert.match(inputTag, /\bname="at"/)
  assert.match(inputTag, /\btype="time"/)
  assert.doesNotMatch(inputTag, /\brequired=/)
  assert.doesNotMatch(inputTag, /\bvalue=/)
})

test('time values accept valid 24-hour times and empty optional text, and refuse invalid ones such as 24:00', () => {
  for (const value of [
    '',
    '00:00',
    '09:05',
    '23:59',
    '09:05:00',
    '23:59:59',
    '09:05:30.5',
    '09:05:30.25',
    '09:05:30.250',
  ])
    assert.deepEqual(said({ value }), [], JSON.stringify(value))

  const NOT_TIME =
    'Its value is not a time: a time field starts at a time written HH:MM, for example "09:05".'
  for (const value of [
    '24:00',
    '24:00:00',
    '25:00',
    '09:60',
    '09:05:60',
    '9:05',
    '09:5',
    '09:05:5',
    '09:05.5',
    '09:05:30.',
    '09:05:30.1234',
    '09:05Z',
    '09:05+01:00',
    ' 09:05',
    'today',
    '2026-12-17',
    'abc',
  ])
    assert.deepEqual(
      said({ value }),
      [['props.value', NOT_TIME]],
      JSON.stringify(value),
    )

  assert.deepEqual(said({ value: 905 }), [
    [
      'props.value',
      'A text, email, search, number, date, time or message field takes value as text, what it starts with: write it in quotes.',
    ],
  ])
})

test('time bounds and steps validate strictly without breaking existing number and date rules', () => {
  assert.deepEqual(said({ min: '09:05', max: '23:59', step: 900 }), [])
  assert.deepEqual(said({ min: '09:05:00', max: '09:05', step: 0.5 }), [])
  assert.deepEqual(
    said({ min: '09:05:30.250', max: '09:05:30.5', step: 1 }),
    [],
  )

  // invalid time bounds
  assert.deepEqual(paths({ min: '24:00' }), ['props.min'])
  assert.deepEqual(paths({ max: '24:00' }), ['props.max'])
  assert.deepEqual(said({ min: '18:00', max: '09:00' }), [
    ['props.min', 'Its min is above its max.'],
  ])
  assert.deepEqual(said({ min: '09:05:01', max: '09:05' }), [
    ['props.min', 'Its min is above its max.'],
  ])
  assert.deepEqual(said({ min: '2026-01-01' }), [
    ['props.min', 'Its min does not fit its input.'],
  ])
  assert.deepEqual(said({ max: 12 }), [
    ['props.max', 'Its max does not fit its input.'],
  ])
  assert.deepEqual(said({ step: 0 }), [
    ['props.step', 'Its step is not above 0.'],
  ])
  assert.deepEqual(said({ step: -60 }), [
    ['props.step', 'Its step is not above 0.'],
  ])
  assert.deepEqual(said({ step: '09:05' }), [
    ['props.step', 'Its step does not fit its input.'],
  ])

  // date-only features are refused on time
  assert.deepEqual(said({ min: 'today' }), [
    ['props.min', 'Only a date field can start today.'],
  ])
  assert.deepEqual(said({ max: 'today' }), [
    ['props.max', 'Only a date field can start today.'],
  ])
  assert.deepEqual(said({ calendar: 'persian' }), [
    ['props.calendar', 'Only a date field takes a calendar.'],
  ])
  assert.deepEqual(said({ days: ['mon'] }), [
    ['props.days', 'Only a date field takes days.'],
  ])

  // cross-type bounds stay refused on date and number
  assert.deepEqual(said({ input: 'date', min: '09:05' }), [
    ['props.min', 'Its min does not fit its input.'],
  ])
  assert.deepEqual(said({ input: 'number', min: '09:05' }), [
    ['props.min', 'Its min does not fit its input.'],
  ])
  assert.deepEqual(
    said({ input: 'date', min: '2026-01-01', max: '2026-12-31', step: 7 }),
    [],
  )
  assert.deepEqual(said({ input: 'number', min: 1, max: 10, step: 0.5 }), [])
})

test('a message field with input time emits an input, not a textarea, and styles match date', () => {
  const r = compilePage(
    siteWith([form([rawField('at', { name: 'message', min: '09:00' })])]),
    'home',
    { registry },
  )
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  assert.match(r.html, /<input name="message"[^>]* type="time" min="09:00">/)
  assert.doesNotMatch(r.html, /<textarea/)

  // accepted control styles
  assert.deepEqual(
    said(
      { dir: 'ltr', hint: '24-hour clock', error: 'Outside hours' },
      {
        base: {
          direction: 'row',
          fieldSizing: 'content',
          colorScheme: 'light',
          input: { size: 14, weight: 600, width: 160 },
        },
        disabled: { opacity: 0.5 },
        invalid: { color: 'brand' },
      },
    ),
    [],
  )

  // placeholder colour is refused on time as on date
  assert.deepEqual(said({}, { base: { placeholder: 'muted' } }), [
    [
      'style.base.placeholder',
      'Its placeholder applies to a text, email, password, search, number or message field only: remove it, or set input to one of them.',
    ],
  ])
  assert.deepEqual(paths({ rows: 4 }), ['props.rows'])
  assert.deepEqual(paths({ checked: true }), ['props.checked'])
})

test('a time field participates in browser validation and respects validate: server', () => {
  const stepped = (validate?: 'browser' | 'server') => {
    const doc = siteWith([
      form(
        [
          {
            ...node('p1', 'column', [
              {
                ...field('at', { min: '09:05', max: '23:59' }),
                required: false,
              },
            ]),
            style: {
              base: { hidden: true },
              when: [{ state: 'step', is: 'one', decl: { hidden: false } }],
            },
          },
          {
            ...node('nx', 'button'),
            props: { label: 'Next' },
            on: [{ on: 'click', do: { set: 'step', to: 'two' } }],
          } as Node,
        ],
        {
          props: { formId: 'F', ...(validate ? { validate } : {}) },
          required: false,
          state: [{ name: 'step', values: ['one', 'two'], initial: 'one' }],
        },
      ),
    ])
    const r = compilePage(doc, 'home', { registry })
    assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
    return r.html
  }
  // browser-validated stepped form with an optional time field gets FORM_SCRIPT (refusable)
  assert.ok(stepped().includes('document._A'))
  // server-validated form sets novalidate and omits FORM_SCRIPT
  const server = stepped('server')
  assert.match(server, /<form[^>]* novalidate=""/)
  assert.ok(!server.includes('document._A'))
  assert.match(server, /type="time" min="09:05" max="23:59"/)
})

test('a live form keeps data-key on a time field and strips its name', () => {
  const doc = siteWith(
    [
      form([rawField('at', { key: 'start', value: '09:05' })], {
        live: {
          source: 'save',
          load: 'submit',
          send: { start: { field: 'start' } },
        },
      }),
    ],
    {
      backends: [{ name: 'api', url: 'https://api.example.com' }],
      liveSources: [
        { name: 'save', backend: 'api', path: '/save', method: 'POST' },
      ],
    },
  )
  assert.deepEqual(validateSite(doc, registry), [])
  const r = compilePage(doc, 'home', { registry })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  assert.match(
    r.html,
    /<input[^>]* data-key="start" type="time" value="09:05">/,
  )
  assert.doesNotMatch(r.html, /<input[^>]* name="[^"]*"[^>]* type="time"/)
})

test('fieldType and tool schemas represent time as a local HH:MM string with bounds and step notes', () => {
  assert.equal(fieldType({ name: 'name', input: 'time' }), 'string')
  assert.equal(fieldType({ name: 'message', input: 'time' }), 'string')

  const doc = siteWith(
    [
      form(
        [
          field('a', { post: 'a', label: 'Start' }),
          field('b', {
            post: 'b',
            label: 'Window',
            min: '09:05',
            max: '23:59',
            value: '09:05',
          }),
          field('c', {
            post: 'c',
            label: 'Slot',
            min: '09:00',
            max: '17:00',
            step: 900,
          }),
          field('d', { post: 'd', label: 'Default step', step: 60 }),
          field('e', { post: 'e', label: 'Exact', step: 1 }),
          field('f', {
            post: 'f',
            label: 'Off the minute',
            min: '09:00:30',
            max: '09:02:30',
          }),
          field('g', {
            post: 'g',
            label: 'Fine',
            min: '09:00:00.100',
            max: '09:00:00.900',
            step: 0.1,
          }),
          field('h', { post: 'h', label: 'Whole', min: '09:00:00' }),
          field('s', { name: 'subject', post: 'subj', label: 'Subject time' }),
        ],
        { tool: { name: 'schedule', description: 'Schedules a time.' } },
      ),
    ],
    { agents: { tools: true } },
  )
  assert.deepEqual(validateSite(doc, registry), [])
  const [tool] = toolsOf(doc, registry, 'home')
  assert.ok(tool)
  assert.deepEqual(tool.input.properties, {
    a: { type: 'string', description: 'Start (HH:MM)' },
    b: {
      type: 'string',
      description: 'Window (HH:MM from 09:05 to 23:59)',
      default: '09:05',
    },
    c: {
      type: 'string',
      description: 'Slot (HH:MM every 900 seconds from 09:00 to 17:00)',
    },
    d: { type: 'string', description: 'Default step (HH:MM)' },
    e: {
      type: 'string',
      description: 'Exact (HH:MM:SS every 1 second from 00:00)',
    },
    // the browser counts from `min`, so 09:01:00 is refused and the step has to be said
    f: {
      type: 'string',
      description:
        'Off the minute (HH:MM:SS every 60 seconds from 09:00:30 to 09:02:30)',
    },
    g: {
      type: 'string',
      description:
        'Fine (HH:MM:SS.sss every 0.1 seconds from 09:00:00.100 to 09:00:00.900)',
    },
    h: { type: 'string', description: 'Whole (HH:MM:SS from 09:00:00)' },
    subj: { type: 'string', description: 'Subject time (HH:MM)' },
  })
  const ok = new Ajv2020({ strict: false }).compile(tool.input as object)
  assert.equal(ok({ a: '09:05', b: '23:59', c: '' }), true)
  assert.equal(ok({ a: 905 }), false)
})

test('tool.fields questions accept time with bounds and compile to asks', () => {
  const doc = siteWith(
    [
      {
        ...node('list', 'column'),
        live: { source: 'read', load: 'trigger' },
        tool: {
          name: 'slots',
          description: 'Reads open times.',
          fields: [
            {
              key: 'at',
              input: 'time',
              label: 'Time',
              min: '09:05',
              max: '23:59',
              required: true,
            },
          ],
        },
      } as Node,
      {
        ...node('go', 'button'),
        props: { label: 'Check' },
        on: [{ on: 'click', do: { load: 'list' } }],
      } as Node,
    ],
    {
      agents: { tools: true },
      backends: [{ name: 'api', url: 'https://api.example.com' }],
      liveSources: [{ name: 'read', backend: 'api', path: '/r' }],
    },
  )
  assert.deepEqual(validateSite(doc, registry), [])
  const [plan] = toolPlans(doc, registry, 'home')
  assert.deepEqual(plan!.input, {
    type: 'object',
    properties: {
      at: { type: 'string', description: 'Time (HH:MM from 09:05 to 23:59)' },
    },
    required: ['at'],
  })
  assert.deepEqual(JSON.parse(JSON.stringify(plan!.asks)), {
    at: { type: 'time', required: true, min: '09:05', max: '23:59' },
  })
})

test('a surface compiles a native time field with bounds and refuses date-only props', () => {
  const ok = compileSurface(
    surfaceDoc(
      form(
        [
          rawField('at', {
            key: 'at',
            min: '09:05',
            max: '23:59',
            step: 900,
            value: '09:05',
          }),
        ],
        { action: { name: 'save', description: 'Save' } },
      ),
    ),
    { registry, profile: PROFILE },
  )
  assert.ok(ok.ok, JSON.stringify(!ok.ok && ok.problems))
  assert.match(
    JSON.stringify(ok.tree),
    /"type":"time","min":"09:05","max":"23:59","step":"900","value":"09:05"/,
  )

  const bad = compileSurface(
    surfaceDoc(
      form([rawField('at', { key: 'at', calendar: 'persian', min: 'today' })]),
    ),
    { registry, profile: PROFILE },
  )
  assert.ok(!bad.ok)
  assert.ok(
    bad.problems.every(
      p => p.path === 'props.calendar' || p.path === 'props.min',
    ),
    JSON.stringify(bad.problems),
  )
})
