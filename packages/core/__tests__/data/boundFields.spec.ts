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
import { writeHtml } from '../../src/compile/html.ts'
import { toolsOf } from '../../src/validate/index.ts'
import { node, sampleRegistry, siteWith } from '../kit.ts'
import { PROFILE, surfaceDoc } from '../surfaceKit.ts'

const registry = sampleRegistry()
const field = (id: string, props: object, bind: object, more: object = {}) =>
  ({
    ...node(id, 'field'),
    props: { label: id, ...('key' in props ? {} : { post: id }), ...props },
    bind,
    ...more,
  }) as Node
const from = (name: string) => ({ from: 'value', field: name })
const options = ['a', 'b'].map(value => ({ value, label: value }))
const site = (...fields: Node[]) =>
  siteWith([{ ...node('fm', 'form', fields), props: { formId: 'F' } }], {
    backends: [{ name: 'api', url: 'https://api.example' }],
    values: [
      { name: 'email', type: 'text', initial: 'a@b.c', keep: 'view' },
      { name: 'size', type: 'text', initial: 'b', keep: 'view' },
      { name: 'n', type: 'number', initial: 3, keep: 'view' },
      { name: 'news', type: 'boolean', initial: true, keep: 'view' },
      {
        name: 'token',
        type: 'text',
        initial: '',
        keep: 'tab',
        secret: { backend: 'api' },
      },
    ],
  } as Partial<SiteDocument>)

test('a field starts from a site value, in the page and by the script', () => {
  const r = compilePage(
    site(
      field('m', { input: 'email' }, { value: from('email') }),
      field('num', { input: 'number' }, { value: from('n') }),
      field('ra', { input: 'range' }, { value: from('n') }),
      field('pick', { input: 'select', options }, { value: from('size') }),
      field('rad', { input: 'radio', options }, { value: from('size') }),
      field('tick', { input: 'checkbox' }, { checked: from('news') }),
    ),
    'home',
    { registry },
  )
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  assert.match(r.html, /<label[^>]* data-vf="email"/)
  assert.match(r.html, /<input name="m"[^>]* value="a@b\.c"/)
  assert.match(r.html, /<input name="num"[^>]* value="3"/)
  assert.match(r.html, /<input name="ra"[^>]* value="3"/)
  assert.match(r.html, /<option value="b" selected/)
  assert.match(r.html, /<input name="rad"[^>]* value="b" checked/)
  assert.match(r.html, /<input name="tick"[^>]* checked/)
  // the page keeps the values for it, though nothing else reads them
  assert.match(r.html, /<html[^>]* data-v-email="a@b\.c"/)
  assert.ok(r.assets?.some(a => a.path === '_culm/live.js'))
  assert.ok(r.html.includes('document._W'))
})

test('a field that may not start from data says why', () => {
  const said = (w: Node) =>
    validateSite(site(w), registry).map(p => [p.path, p.message])
  const one = (props: object, bind: object, message: string) =>
    assert.deepEqual(said(field('f', props, bind)), [
      [`bind.${Object.keys(bind)[0]}`, message],
    ])
  one(
    { input: 'checkbox', required: true },
    { checked: from('news') },
    'Only the visitor ticks a required box: remove the binding.',
  )
  one({}, { value: from('token') }, 'A secret cannot fill a field.')
  one(
    { input: 'password' },
    { value: from('email') },
    'A password field takes no value.',
  )
  one(
    { value: 'x' },
    { value: from('email') },
    'Its value is written and bound: remove one of the two.',
  )
  one(
    { input: 'checkbox' },
    { value: from('news') },
    'A checkbox binds "checked", not "value".',
  )
  one(
    { input: 'checkbox' },
    { checked: from('email') },
    'Its binding for "checked" needs a field that is true or false.',
  )
})

test('a use or a look cannot make a box that data ticks required, nor a filled field a password', () => {
  const said = (root: Node, more: object, use: object = {}) =>
    validateSite(
      {
        ...site(),
        pages: siteWith([
          { ...node('u', 'instance'), component: 'cm', ...use } as Node,
        ]).pages,
        components: [
          { id: 'cm', name: 'Part', root, props: [], variants: [], ...more },
        ],
      },
      registry,
    ).map(p => [p.nodeId, p.path, p.message])
  const inForm = (fields: Node[]) =>
    ({
      ...node('cf', 'form', fields),
      props: { formId: 'C' },
      required: false,
    }) as Node
  const box = field('agree', { input: 'checkbox' }, { checked: from('news') })
  const over = (props: object) => ({ overrides: { agree: { props } } })
  const visitor = 'Only the visitor ticks a required box: remove the binding.'
  const inside = inForm([box])
  assert.deepEqual(said(inside, {}), [])
  assert.deepEqual(said(inside, {}, over({ required: true })), [
    ['u', 'parts.agree.bind.checked', visitor],
  ])
  const look = (props: object) => ({
    props: [
      {
        key: 'look',
        label: 'Look',
        type: 'choice',
        options: ['plain', 'strict'],
        default: 'plain',
      },
    ],
    variants: [{ when: { look: 'strict' }, patch: { agree: { props } } }],
  })
  assert.deepEqual(said(inside, look({ required: true })), [])
  assert.deepEqual(
    said(inside, look({ required: true }), { set: { look: 'strict' } }),
    [['u', 'parts.agree.bind.checked', visitor]],
  )
  const typed = inForm([field('agree', {}, { value: from('email') })])
  assert.deepEqual(said(typed, {}, over({ input: 'password' })), [
    ['u', 'parts.agree.bind.value', 'A password field takes no value.'],
  ])
  assert.deepEqual(said(typed, {}, over({ input: 'file' })), [
    ['u', 'parts.agree.bind.value', 'A file field takes no value.'],
  ])
  // what is wrong in the component itself is told there, once
  const secret = inForm([field('agree', {}, { value: from('token') })])
  assert.deepEqual(said(secret, {}), [
    ['agree', 'bind.value', 'A secret cannot fill a field.'],
  ])
  assert.deepEqual(
    said(
      inForm([
        field(
          'agree',
          { input: 'checkbox', required: true },
          { checked: from('news') },
        ),
      ]),
      {},
    ),
    [['agree', 'bind.checked', visitor]],
  )
})

test('a required box is never ticked in advance, wherever it stands', () => {
  const message =
    'Only the visitor ticks a required box: remove checked, or make the box not required.'
  const box = (props: object, more: object = {}) =>
    ({ ...field('agree', props, {}), bind: undefined, ...more }) as Node
  const inForm = (w: Node, more: object = {}) =>
    ({
      ...node('cf', 'form', [w]),
      props: { formId: 'C' },
      required: false,
      ...more,
    }) as Node
  const said = (nodes: Node[], more: Partial<SiteDocument> = {}) =>
    validateSite(siteWith(nodes, more), registry).map(p => [
      p.nodeId,
      p.path,
      p.message,
    ])
  const here = [['agree', 'props.checked', message]]
  for (const input of ['checkbox', 'switch']) {
    const on = { input, required: true, checked: true }
    assert.deepEqual(said([inForm(box(on))]), here)
    assert.deepEqual(said([inForm(box({ ...on, checked: false }))]), [])
    assert.deepEqual(said([inForm(box({ ...on, required: false }))]), [])
  }
  // in a question that an answer shows
  const asked = inForm(
    box(
      { input: 'checkbox', required: true, checked: true },
      {
        style: {
          base: { hidden: true },
          when: [{ state: 's', is: 'a', decl: { hidden: false } }],
        },
      },
    ),
    {
      state: [
        {
          name: 's',
          values: ['none', 'a', 'b'],
          initial: 'none',
          follows: 'q',
        },
      ],
    },
  )
  asked.children!.push({
    ...box({ input: 'radio', options, label: 'Q', post: 'q' }),
    id: 'q',
  } as Node)
  assert.deepEqual(said([asked]), here)
  // in a component, as written and as a use makes it
  const use = (props?: object) =>
    ({
      ...node('u', 'instance'),
      component: 'cm',
      ...(props && { overrides: { agree: { props } } }),
    }) as Node
  const part = (props: object) => ({
    components: [
      {
        id: 'cm',
        name: 'Part',
        root: inForm(box(props)),
        props: [],
        variants: [],
      },
    ],
  })
  const tick = { input: 'checkbox' }
  assert.deepEqual(
    said([use()], part({ ...tick, required: true, checked: true })),
    here,
  )
  const made = [['u', 'parts.agree.props.checked', message]]
  assert.deepEqual(
    said([use({ checked: true })], part({ ...tick, required: true })),
    made,
  )
  assert.deepEqual(
    said([use({ required: true })], part({ ...tick, checked: true })),
    made,
  )
  assert.deepEqual(said([use()], part({ ...tick, checked: true })), [])
})

const rows = (source: string, by: 'post' | 'key', live?: object) =>
  ({
    ...node('l', 'list', [
      node('i', 'box', [
        {
          ...node('rf', 'form', [
            field(
              'on',
              { input: 'checkbox', [by]: 'on' },
              { checked: { from: 'item', field: 'done' } },
            ),
            field(
              't',
              { [by]: 't' },
              { value: { from: 'item', field: 'title' } },
            ),
          ]),
          props: { formId: 'R' },
          required: false,
        } as Node,
      ]),
    ]),
    repeat: { source },
    ...(live && { live }),
  }) as Node
const tasks = {
  name: 'todo',
  fields: { id: 'text', title: 'text', done: 'boolean' },
  key: 'id',
  sample: [],
} as const

test('a row fills its fields on a page and on a surface; a live row cannot', () => {
  const reg = sampleRegistry()
  reg.use({
    name: 'todo',
    version: 1,
    api: [API_VERSION],
    runs: ['build'],
    trust: 'declarative',
    sources: [tasks],
  } as never)
  const data = {
    rows: {
      todo: [
        { id: '1', title: 'Milk', done: true },
        { id: '2', title: 'Eggs', done: false },
      ],
    },
  }
  const filled = (html: string) =>
    [
      ...html.matchAll(/<input (?=[^>]*(?:name|data-key)="(?:on|t)")([^>]*)>/g),
    ].map(m => / checked/.test(m[1]!) || / value="(\w+)"/.exec(m[1]!)?.[1])
  const page = compilePage(siteWith([rows('todo', 'post')]), 'home', {
    registry: reg,
    data,
  })
  assert.ok(page.ok, JSON.stringify(!page.ok && page.problems))
  const want = [true, 'Milk', undefined, 'Eggs']
  assert.deepEqual(filled(page.html), want)
  assert.ok(!page.html.includes('data-vf='))
  const onSurface = surfaceDoc(rows('todo', 'key'))
  delete onSurface.pages[0]!.root.children![0]!.children![0]!.children![0]!
    .props
  const drawn = compileSurface(onSurface, {
    registry: reg,
    profile: PROFILE,
    data,
  })
  assert.ok(drawn.ok, JSON.stringify(!drawn.ok && drawn.problems))
  assert.deepEqual(filled(writeHtml(drawn.tree)), want)
  const valued = compileSurface(
    surfaceDoc({
      ...node('vf', 'form', [
        field('v', { key: 'v' }, { value: from('email') }),
      ]),
    } as Node),
    { registry: reg, profile: PROFILE },
  )
  assert.deepEqual(!valued.ok && valued.problems.map(x => x.path), [
    'bind.value',
  ])

  const live = {
    ...site(),
    liveSources: [{ name: 'todos', backend: 'api', path: '/todos' }],
  } as unknown as SiteDocument
  live.pages[0]!.root.children = [
    rows('todo', 'post', { source: 'todos', load: 'view', rows: 'rows' }),
  ]
  const told = validateSite(live, reg)
  assert.ok(
    told.some(
      p =>
        p.message ===
        'A live row cannot fill a field: store the record in values and bind the field to them.',
    ),
    JSON.stringify(told),
  )
})

test('a tool states no default for a field that follows a site value', () => {
  const doc = site(
    field('m', { description: 'Mail' }, { value: from('email') }),
    field(
      'n',
      { input: 'checkbox', description: 'News' },
      { checked: from('news') },
    ),
    { ...node('go', 'button'), props: { label: 'Send' } } as Node,
  )
  doc.agents = { tools: true }
  Object.assign(doc.pages[0]!.root.children![0]!, {
    tool: { name: 'go', description: 'Sends it.' },
  })
  const [tool] = toolsOf(doc, registry, 'home')
  assert.deepEqual(tool?.input.properties, {
    m: { type: 'string', description: 'Mail' },
    n: { type: 'boolean', description: 'News' },
  })
})
