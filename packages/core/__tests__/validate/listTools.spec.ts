import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Node, SiteDocument } from '../../src/document/index.ts'
import { tagLost, tagWords } from '../../src/document/listTools.ts'
import { validateSite } from '../../src/validate/index.ts'
import { itemsRegistry, node, siteWith, text } from '../kit.ts'
import { found, n as sn, surfaceDoc } from '../surfaceKit.ts'

const reg = itemsRegistry()

/** A repeating list over `items`: one column per row, tagged by the row's themes. */
const rows = (id = 'rows', props: Node['props'] = {}): Node => ({
  ...node(id, 'list', [
    {
      ...node(`${id}it`, 'column', [
        text(`${id}tt`, '', {
          props: {
            level: 'p',
            runs: [{ text: '', bind: { from: 'item', field: 'title' } }],
          },
        }),
      ]),
      bind: { tag: { from: 'item', field: 'themes' } },
    },
  ]),
  repeat: { source: 'items' },
  props,
})
const btn = (id: string, on: unknown[], props: Node['props'] = {}): Node => ({
  ...node(id, 'button'),
  props: { label: id, ...props },
  on: on as Node['on'],
})
const click = (d: object) => ({ on: 'click', do: d })
const problems = (doc: SiteDocument) =>
  validateSite(doc, reg).map(p => [p.code, p.nodeId, p.path])
const passes = (doc: SiteDocument, what: string) =>
  assert.deepEqual(problems(doc), [], what)
const refusedAt = (doc: SiteDocument, id: string, path: string) =>
  assert.ok(
    problems(doc).some(
      ([c, i, p]) => c === 'INVALID_NODE' && i === id && p === path,
    ),
    `${id} at ${path}: ${JSON.stringify(problems(doc))}`,
  )

test('the shapes a host upgrade emits validate unchanged', () => {
  // copy a block's words, or the page's own address, with done words
  passes(
    siteWith([
      text('quote', 'Words to copy'),
      btn('cp', [click({ copy: 'quote' })], { done: 'Copied' }),
      btn('ca', [click({ copy: 'address' })], { done: 'Copied' }),
    ]),
    'copy',
  )
  // filter a repeating list by the button's tag; the rows bind theirs
  passes(
    siteWith([
      rows(),
      btn('fai', [click({ filter: 'rows' })], { tag: 'ai' }),
      btn('fall', [click({ filter: 'rows' })]),
    ]),
    'filter',
  )
  // more rows of a chunked list, with busy and done words
  passes(
    siteWith([
      rows('rows', { chunk: 10 }),
      btn('mo', [click({ more: 'rows' })], {
        busy: 'Loading',
        done: 'All shown',
      }),
    ]),
    'more',
  )
  // turn a chunked list, or one that draws its first rows only
  for (const props of [
    { chunk: 1 },
    { chunk: 3, showFirst: true },
    {},
  ] as Node['props'][])
    passes(
      siteWith([
        rows('rows', props),
        btn('nx', [click({ turn: 'rows', by: 1 })]),
        btn('pv', [click({ turn: 'rows', by: -1 })]),
      ]),
      `turn ${JSON.stringify(props)}`,
    )
  // the colour scheme
  passes(
    siteWith(
      (['toggle', 'light', 'dark', 'auto'] as const).map(s =>
        btn(`s${s}`, [click({ scheme: s })]),
      ),
    ),
    'scheme',
  )
  // a bar sized by scrolling through the page or a block
  passes(
    siteWith([
      {
        ...node('bar', 'box'),
        on: [{ on: 'scroll', do: { progress: 'page' } }],
      },
      text('essay', 'Long words'),
      {
        ...node('bar2', 'box'),
        on: [{ on: 'scroll', do: { progress: 'essay' } }],
      },
    ]),
    'progress',
  )
})

test('a list action that names a node that is not a repeating list is refused at the trigger', () => {
  const plain = node('plain', 'list', [node('pi', 'column')])
  for (const d of [
    { filter: 'quote' },
    { more: 'quote' },
    { turn: 'quote', by: 1 },
    { filter: 'plain' },
    { more: 'plain' },
    { turn: 'plain', by: 1 },
    { filter: 'nowhere' },
  ])
    refusedAt(
      siteWith([text('quote', 'Words'), plain, btn('b', [click(d)])]),
      'b',
      'on.0.do',
    )
  // a repeating table is not a list
  const table: Node = {
    ...node('tbl', 'table', [node('tr', 'table-row')]),
    repeat: { source: 'items' },
  }
  refusedAt(
    siteWith([table, btn('b', [click({ turn: 'tbl', by: 1 })])]),
    'b',
    'on.0.do',
  )
})

test('more needs a list with a chunk, and the actions take only their own fields', () => {
  refusedAt(
    siteWith([rows(), btn('b', [click({ more: 'rows' })])]),
    'b',
    'on.0.do',
  )
  const list = rows('rows', { chunk: 2 })
  for (const d of [
    { turn: 'rows', by: 2 },
    { turn: 'rows' },
    { filter: 'rows', by: 1 },
    { scheme: 'blue' },
    { scheme: true },
    { copy: 'nowhere' },
    { copy: 3 },
    { more: 'rows', extra: 1 },
  ])
    refusedAt(
      siteWith([text('quote', 'Words'), list, btn('b', [click(d)])]),
      'b',
      'on.0.do',
    )
  refusedAt(
    siteWith([
      { ...node('bar', 'box'), on: [{ on: 'scroll', do: { progress: 'x' } }] },
    ]),
    'bar',
    'on.0.do',
  )
})

test('each action has its one event: scroll is for progress only', () => {
  const doc = (on: unknown) =>
    siteWith([
      text('quote', 'Words'),
      rows('rows', { chunk: 2 }),
      { ...node('bx', 'box'), on: [on] as Node['on'] },
      btn('b', [on]),
    ])
  for (const d of [
    { copy: 'quote' },
    { copy: 'address' },
    { filter: 'rows' },
    { more: 'rows' },
    { turn: 'rows', by: 1 },
    { scheme: 'dark' },
    { scrollTo: 'quote' },
  ])
    refusedAt(doc({ on: 'scroll', do: d }), 'b', 'on.0')
  for (const event of ['click', 'hover', 'enter-view'])
    refusedAt(doc({ on: event, do: { progress: 'page' } }), 'b', 'on.0')
  // a click goes on a button only
  refusedAt(doc({ on: 'click', do: { copy: 'quote' } }), 'bx', 'on.0')
  // outline and the load event stay out
  refusedAt(doc({ on: 'load', do: { progress: 'page' } }), 'b', 'on.0')
  refusedAt(doc({ on: 'click', do: { outline: 'page' } }), 'b', 'on.0')
})

test('chunk, showFirst, done, busy and tag are checked', () => {
  const list = (props: object) =>
    siteWith([rows('rows', props as Node['props'])])
  for (const chunk of [0, 51, 2.5, '3'])
    refusedAt(list({ chunk }), 'rows', 'props.chunk')
  passes(list({ chunk: 50 }), 'chunk 50')
  refusedAt(list({ showFirst: 'yes' }), 'rows', 'props.showFirst')
  const b = (props: object) => siteWith([btn('b', [], props as Node['props'])])
  for (const k of ['done', 'busy']) {
    refusedAt(b({ [k]: '' }), 'b', `props.${k}`)
    refusedAt(b({ [k]: 'x'.repeat(61) }), 'b', `props.${k}`)
    passes(b({ [k]: 'x'.repeat(60) }), `${k} 60`)
  }
  for (const k of ['box', 'row', 'column', 'grid'])
    passes(
      siteWith([{ ...node('t', k as Node['kind']), props: { tag: 'ai ml' } }]),
      `${k} tag`,
    )
  passes(b({ tag: 'ai' }), 'button tag')
  refusedAt(
    siteWith([{ ...node('t', 'box'), props: { tag: 'x'.repeat(201) } }]),
    't',
    'props.tag',
  )
  // a text has no tag, bound or written
  refusedAt(
    siteWith([
      {
        ...rows(),
        children: [
          {
            ...node('rowsit', 'column', [
              text('tx', 'x', {
                bind: { tag: { from: 'item', field: 'themes' } },
              }),
            ]),
          },
        ],
      },
    ]),
    'tx',
    'bind.tag',
  )
  refusedAt(
    siteWith([text('tx', 'x', { props: { tag: 'a' } })]),
    'tx',
    'props.tag',
  )
  // chunk and showFirst belong to a list, done and busy to a button
  refusedAt(
    siteWith([{ ...node('bx', 'box'), props: { chunk: 2 } }]),
    'bx',
    'props.chunk',
  )
  refusedAt(
    siteWith([{ ...node('bx', 'box'), props: { done: 'x' } }]),
    'bx',
    'props.done',
  )
})

test('a surface runs no page script, so it refuses the new actions', () => {
  const quote = sn('q', 'text', {
    props: { level: 'p', runs: [{ text: 'Words' }] },
  })
  for (const d of [{ copy: 'q' }, { scheme: 'dark' }, { copy: 'address' }]) {
    const doc = surfaceDoc(
      quote,
      sn('b', 'button', {
        props: { label: 'Go' },
        on: [{ on: 'click', do: d }],
      }),
    )
    assert.ok(
      found(doc).some(
        ([code, rule, id]) =>
          code === 'POLICY_VIOLATION' &&
          rule === 'surface.trigger' &&
          id === 'b',
      ),
      JSON.stringify(found(doc)),
    )
  }
})

test('a tool prop is refused next to a state of the name it is written as, on the node or under a holder', () => {
  const state = (name: string) => [
    { name, values: 'on-off' as const, initial: 'off' as const },
  ]
  const holder = (name: string, ...kids: Node[]): Node => ({
    ...node('hold', 'column', kids),
    state: state(name),
  })
  const here = (n: Node, name: string): Node => ({ ...n, state: state(name) })
  const rule = (name: string, prop: string) =>
    new RegExp(`${prop}.*${name}|${name}.*${prop}`)
  const refused = (doc: SiteDocument, id: string, path: string, re: RegExp) => {
    refusedAt(doc, id, path)
    const hit = validateSite(doc, reg).find(
      p => p.nodeId === id && p.path === path,
    )
    assert.match(hit!.message, re)
    assert.match(hit!.message, /rename/i)
  }
  const list = (props: Node['props']): Node => rows('rows', props)
  // [state name, node that carries the prop, its path, the prop's name]
  const cases: [string, () => Node, string, string][] = [
    ['tag', () => btn('x', [], { tag: 'ai' }), 'props.tag', 'tag'],
    [
      'tag',
      () => ({
        ...node('x', 'box'),
        bind: { tag: { from: 'site', field: 'a' } },
      }),
      'bind.tag',
      'tag',
    ],
    ['done', () => btn('x', [], { done: 'Done' }), 'props.done', 'done'],
    ['label', () => btn('x', [], { done: 'Done' }), 'props.done', 'done'],
    ['busy', () => btn('x', [], { busy: 'Busy' }), 'props.busy', 'busy'],
    ['label', () => btn('x', [], { busy: 'Busy' }), 'props.busy', 'busy'],
    ['chunk', () => list({ chunk: 2 }), 'props.chunk', 'chunk'],
  ]
  for (const [name, make, path, prop] of cases) {
    const target = make()
    const id = target.id === 'rows' ? 'rows' : 'x'
    // on the same node
    refused(siteWith([here(target, name)]), id, path, rule(name, prop))
    // under a holder
    refused(siteWith([holder(name, make())]), id, path, rule(name, prop))
  }
  // an unrelated state beside the same props is fine
  for (const [, make] of cases)
    passes(siteWith([holder('mode', make())]), 'mode')
  // and so is the state alone, with no such prop
  passes(siteWith([holder('tag', text('t', 'Words'))]), 'state only')
})

test('a state is refused below a node that writes a tool prop of its name, and the wording covers a holder around it', () => {
  const holder = (name: string, ...kids: Node[]): Node => ({
    ...node('hold', 'column', kids),
    state: [{ name, values: 'on-off' as const, initial: 'off' as const }],
  })
  const message = (doc: SiteDocument, id: string, path: string) =>
    validateSite(doc, reg).find(p => p.nodeId === id && p.path === path)
      ?.message
  // [state name, outer node that writes the prop, the prop's name]; a button is a leaf, so `done` and `busy` have no inner node to refuse
  const outers: [string, Node, string][] = [
    ['tag', { ...node('out', 'box'), props: { tag: 'ai' } }, 'tag'],
    [
      'tag',
      { ...node('out', 'box'), bind: { tag: { from: 'site', field: 'a' } } },
      'tag',
    ],
    ['chunk', rows('out', { chunk: 2 }), 'chunk'],
  ]
  for (const [name, outer, prop] of outers) {
    const inner = {
      ...node('in', 'column'),
      state: [{ name, values: 'on-off' as const, initial: 'off' as const }],
    }
    const doc = siteWith([{ ...outer, children: [inner] }])
    refusedAt(doc, 'in', 'state')
    assert.equal(
      message(doc, 'in', 'state'),
      `The state "${name}" would read the data-s-${name} an ancestor writes for its ${prop}; rename the state.`,
    )
    // an unrelated name below the same node is fine
    passes(siteWith([{ ...outer, children: [holder('mode')] }]), 'mode')
  }
  // a holder around the prop keeps its problem, with the wider wording
  const around = siteWith([
    holder('tag', { ...node('x', 'box'), props: { tag: 'ai' } }),
  ])
  refusedAt(around, 'x', 'props.tag')
  assert.equal(
    message(around, 'x', 'props.tag'),
    'Its tag is written as data-s-tag, which the state "tag" held here or around it also uses; rename the state.',
  )
  // a bound tag inside a repeat template, under a holder of that name
  refusedAt(siteWith([holder('tag', rows())]), 'rowsit', 'bind.tag')
})

test('what an action reads off its own button is refused next to a state of that name, set or not', () => {
  const held = (n: Node, name: string): Node => ({
    ...n,
    state: [{ name, values: 'on-off', initial: 'off' }],
  })
  const cp = btn('x', [click({ copy: 'address' })])
  const more = btn('x', [click({ more: 'rows' })])
  const filter = btn('x', [click({ filter: 'rows' })])
  const list = rows('rows', { chunk: 2 })
  refusedAt(siteWith([held(cp, 'done')]), 'x', 'on.0.do')
  refusedAt(siteWith([list, held(more, 'done')]), 'x', 'on.0.do')
  refusedAt(siteWith([list, held(more, 'busy')]), 'x', 'on.0.do')
  refusedAt(siteWith([list, held(filter, 'tag')]), 'x', 'on.0.do')
  passes(siteWith([held(cp, 'busy')]), 'copy reads no busy words')
})

test('a filter button takes one word as its tag: the address holds one', () => {
  const filter = (tag: unknown) =>
    siteWith([
      rows(),
      btn('x', [click({ filter: 'rows' })], { tag } as Node['props']),
    ])
  refusedAt(filter('ai web'), 'x', 'props.tag')
  passes(filter('ai'), 'one word')
})

test("a list action cannot sit in a live list's row, a component's included", () => {
  const copy = btn('cp', [click({ copy: 'address' })])
  const live = (row: Node): Node => ({
    ...node('feed', 'list', [row]),
    live: { source: 'feed', load: 'view' },
    repeat: { source: 'items' },
  })
  const site = (children: Node[], more: Partial<SiteDocument> = {}) =>
    siteWith(children, {
      backends: [{ name: 'api', url: 'https://api.example.com' }],
      liveSources: [
        { name: 'feed', backend: 'api', path: '/feed', method: 'GET' },
      ],
      ...more,
    })
  refusedAt(site([live(node('row', 'column', [copy]))]), 'cp', 'on.0.do')
  // outside the row it is wired as the page loads
  passes(site([live(node('row', 'column')), copy]), 'beside the list')
  const used = site(
    [live({ ...node('use', 'instance'), component: 'card', slot: {} } as Node)],
    {
      components: [
        {
          id: 'card',
          name: 'Card',
          root: node('top', 'column', [copy]),
          props: [],
          variants: [],
        },
      ],
    },
  )
  assert.ok(
    problems(used).some(([, , path]) => /on\.0\.do$/.test(path as string)),
    JSON.stringify(problems(used)),
  )
})

test('a filtered row, or a turned list, cannot hold a state the action reads off it', () => {
  const held = (n: Node, name: string): Node => ({
    ...n,
    state: [{ name, values: 'on-off', initial: 'off' }],
  })
  const list = (state?: string): Node => {
    const l = rows()
    const row = { ...l.children![0]!, bind: undefined }
    return { ...l, children: [state ? held(row, state) : row] }
  }
  const filter = btn('f', [click({ filter: 'rows' })], { tag: 'on' })
  const turn = btn('t', [click({ turn: 'rows', by: 1 })])
  refusedAt(siteWith([list('tag'), filter]), 'f', 'on.0.do')
  passes(siteWith([list('panel'), filter]), 'another state name')
  passes(siteWith([list(), filter]), 'no state')
  refusedAt(siteWith([held(rows(), 'chunk'), turn]), 't', 'on.0.do')
  passes(siteWith([held(rows(), 'panel'), turn]), 'another state name')
})

test("a use's states collide with an action only when its top part holds them", () => {
  const state = [
    { name: 'tag', values: 'on-off' as const, initial: 'off' as const },
  ]
  const boxed = (id: string, root: Node) => ({
    id,
    name: id,
    props: [],
    variants: [],
    root,
  })
  const use = (id: string, component: string): Node => ({
    ...node(id, 'instance'),
    component,
  })
  const site = (root: Node, extra: ReturnType<typeof boxed>[] = []) =>
    siteWith(
      [
        { ...rows(), children: [use('row', 'card')] },
        btn('f', [click({ filter: 'rows' })], { tag: 'on' }),
      ],
      { components: [boxed('card', root), ...extra] },
    )
  const nested = {
    ...node('top', 'column', [{ ...node('inner', 'column'), state }]),
  }
  passes(site(nested), 'a state below the row')
  refusedAt(site({ ...node('top', 'column'), state }), 'f', 'on.0.do')
  refusedAt(
    site(use('top', 'inside'), [
      boxed('inside', { ...node('intop', 'column'), state }),
    ]),
    'f',
    'on.0.do',
  )
})

test('a tag word the filter would drop is refused at props.tag', () => {
  const tagged = (tag: string, kind: Node['kind'] = 'box') =>
    siteWith([{ ...node('t', kind), props: { tag } }])
  for (const tag of [
    'Кофе',
    'قائمة',
    'Café',
    'a_b',
    'x'.repeat(33),
    Array.from({ length: 13 }, (_, i) => `w${i}`).join(' '),
  ])
    refusedAt(tagged(tag), 't', 'props.tag')
  for (const tag of ['ai ml', 'Menu', '']) passes(tagged(tag), tag)
  passes(siteWith([text('tx', 'x')]), 'a text with no tag')
})

test('tagLost lists what tagWords drops', () => {
  assert.deepEqual(tagLost('Кофе tea'), ['кофе'])
  assert.deepEqual(tagLost(['Coffee beans', 'ai']), ['coffee beans'])
  assert.deepEqual(
    tagLost(Array.from({ length: 13 }, (_, i) => `w${i + 1}`).join(' ')),
    ['w13'],
  )
  assert.deepEqual(tagLost(null), [])
  assert.deepEqual(tagLost('a,b'), [])
  assert.deepEqual(tagLost(['x', 5]), [])
  // bare scalar numbers work like numeric array items; non-word decimals are reported in tagLost
  assert.equal(tagWords(2024), '2024')
  assert.deepEqual(tagLost(2024), [])
  assert.equal(tagWords(3.14), '')
  assert.deepEqual(tagLost(3.14), ['3.14'])
  assert.equal(tagWords(Number.NaN), '')
  assert.deepEqual(tagLost(Number.NaN), [])
})

test('props.tag word-loss and single-word filter checks apply through overrides, variants, and composed instances', () => {
  const look = { key: 'look', label: 'L', type: 'choice', options: ['a', 'b'] }
  const makeComp = (
    part: Node,
    variants: object[] = [],
  ): SiteDocument['components'][number] =>
    ({
      id: 'c1',
      name: 'C1',
      props: variants.length ? [look] : [],
      variants,
      root: node('croot', 'column', [part]),
    }) as unknown as SiteDocument['components'][number]
  const use = (more: object = {}): Node =>
    ({
      id: 'u',
      kind: 'instance',
      name: 'u',
      slot: {},
      component: 'c1',
      ...more,
    }) as unknown as Node

  // override sets invalid tag -> refused
  refusedAt(
    siteWith([use({ overrides: { b: { props: { tag: 'Кофе' } } } })], {
      components: [makeComp(node('b', 'box'))],
    }),
    'u',
    'parts.b.props.tag',
  )
  // override sets >12 words -> refused
  refusedAt(
    siteWith(
      [
        use({
          overrides: {
            b: {
              props: {
                tag: Array.from({ length: 13 }, (_, i) => `w${i}`).join(' '),
              },
            },
          },
        }),
      ],
      { components: [makeComp(node('b', 'box'))] },
    ),
    'u',
    'parts.b.props.tag',
  )
  // non-default variant (unused) sets invalid tag -> refused
  refusedAt(
    siteWith([], {
      components: [
        makeComp(node('b', 'box'), [
          { when: { look: 'b' }, patch: { b: { props: { tag: 'Кофе' } } } },
        ]),
      ],
    }),
    'croot',
    'variants.0.patch.b.props.tag',
  )
  // override puts multi-word tag on a component filter button -> refused
  const filterComp = (variants: object[] = []) =>
    ({
      id: 'c1',
      name: 'C1',
      props: variants.length ? [look] : [],
      variants,
      root: node('croot', 'column', [
        rows('l'),
        btn('fb', [click({ filter: 'l' })], { tag: 'ai' }),
      ]),
    }) as unknown as SiteDocument['components'][number]
  refusedAt(
    siteWith([use({ overrides: { fb: { props: { tag: 'ai ml' } } } })], {
      components: [filterComp()],
    }),
    'u',
    'parts.fb.props.tag',
  )
  // non-default variant puts multi-word tag on a component filter button -> refused
  refusedAt(
    siteWith([], {
      components: [
        filterComp([
          { when: { look: 'b' }, patch: { fb: { props: { tag: 'ai ml' } } } },
        ]),
      ],
    }),
    'croot',
    'variants.0.patch.fb.props.tag',
  )
  // valid single-word tag via override passes
  passes(
    siteWith([use({ overrides: { fb: { props: { tag: 'ml' } } } })], {
      components: [filterComp()],
    }),
    'single-word tag override on filter button',
  )
  // default variant setting an invalid tag on a component with a nested instance reports once, not twice
  const innerComp = {
    id: 'inner',
    name: 'Inner',
    props: [],
    variants: [],
    root: text('it', 'hi'),
  } as unknown as SiteDocument['components'][number]
  const outerComp = {
    id: 'c1',
    name: 'C1',
    props: [look],
    variants: [
      { when: { look: 'a' }, patch: { b: { props: { tag: 'Кофе' } } } },
    ],
    root: node('croot', 'column', [
      node('b', 'box'),
      {
        id: 'ni',
        kind: 'instance',
        name: 'ni',
        slot: {},
        component: 'inner',
      } as unknown as Node,
    ]),
  } as unknown as SiteDocument['components'][number]
  assert.deepEqual(
    problems(siteWith([use()], { components: [innerComp, outerComp] })),
    [['INVALID_NODE', 'croot', 'variants.0.patch.b.props.tag']],
  )
})

test('a tag an override or a look gives a part is judged once, at the use or the look that gives it', () => {
  const use = (id: string, component: string, more: object = {}) =>
    ({ ...node(id, 'instance'), component, ...more }) as Node
  const comp = (id: string, children: Node[], more: object = {}) =>
    ({
      id,
      name: id,
      props: [],
      variants: [],
      root: node(`${id}root`, 'column', children),
      ...more,
    }) as unknown as SiteDocument['components'][number]
  const tagged = (tag: string) => ({ x: { props: { tag } } })
  const box = comp('b', [node('x', 'box')])
  const bad = { overrides: tagged('\u00e9t\u00e9 ai') }

  assert.deepEqual(
    problems(siteWith([use('u', 'b', bad)], { components: [box] })),
    [['INVALID_NODE', 'u', 'parts.x.props.tag']],
  )
  // inside another component: told there, and not at the uses of that one
  assert.deepEqual(
    problems(
      siteWith([use('u', 'a'), use('v', 'a')], {
        components: [comp('a', [use('i', 'b', bad)]), box],
      }),
    ),
    [['INVALID_NODE', 'i', 'parts.x.props.tag']],
  )
  // a look, chosen by a use inside another component
  const looks = comp('b', [node('x', 'box')], {
    props: [
      { key: 'look', label: 'L', type: 'choice', options: ['one', 'two'] },
    ],
    variants: [{ when: { look: 'two' }, patch: tagged('\u00e9t\u00e9') }],
  })
  assert.deepEqual(
    problems(
      siteWith([use('u', 'a')], {
        components: [
          comp('a', [use('i', 'b', { set: { look: 'two' } })]),
          looks,
        ],
      }),
    ),
    [['INVALID_NODE', 'broot', 'variants.0.patch.x.props.tag']],
  )
  // a filter button keeps to one word, and a tag wrong in both ways is told both
  const filter = comp('f', [
    rows(),
    btn('x', [click({ filter: 'rows' })], { tag: 'ai' }),
  ])
  const inner = (tag: string) =>
    siteWith([use('u', 'a')], {
      components: [
        comp('a', [use('i', 'f', { overrides: tagged(tag) })]),
        filter,
      ],
    })
  const one = ['INVALID_NODE', 'i', 'parts.x.props.tag']
  assert.deepEqual(problems(inner('ai web')), [one])
  assert.deepEqual(problems(inner('ai web \u00e9t\u00e9')), [one, one])
  // a master with a bad tag is refused on the component, though its use gives a good one
  assert.deepEqual(
    problems(
      siteWith([use('u', 'b', { overrides: tagged('ai') })], {
        components: [
          comp('b', [{ ...node('x', 'box'), props: { tag: '\u00e9t\u00e9' } }]),
        ],
      }),
    ),
    [['INVALID_NODE', 'x', 'props.tag']],
  )
})

test('a state word is refused next to the setting that writes it, however components bring the two together', () => {
  const st = (name: string) => ({
    state: [{ name, values: 'on-off' as const, initial: 'off' as const }],
  })
  const use = (id: string, component: string, more: object = {}) =>
    ({ ...node(id, 'instance'), component, ...more }) as Node
  const comp = (id: string, root: Node, more: object = {}) =>
    ({
      id,
      name: id,
      props: [],
      variants: [],
      root,
      ...more,
    }) as unknown as SiteDocument['components'][number]
  const look = {
    key: 'look',
    label: 'L',
    type: 'choice',
    options: ['one', 'two'],
  }
  const on = (children: Node[], ...components: SiteDocument['components']) =>
    problems(siteWith(children, { components }))
  const bad = (id: string, path: string) => [['INVALID_NODE', id, path]]
  const words: [string, string, string, unknown][] = [
    ['tag', 'box', 'tag', 'ai'],
    ['done', 'button', 'done', 'Copied'],
    ['busy', 'button', 'busy', 'Wait'],
    ['label', 'button', 'done', 'Copied'],
    ['chunk', 'list', 'chunk', 3],
  ]
  for (const [state, kind, prop, value] of words) {
    const part = (more: object = {}, props: Node['props'] = {}): Node => ({
      ...(kind === 'list'
        ? rows('x', props)
        : kind === 'button'
          ? btn('x', [], props)
          : { ...node('x', 'box'), props }),
      ...more,
    })
    const set = { [prop]: value } as Node['props']
    const given = { overrides: { x: { props: set } } }
    const held = st(state)
    const col = (id: string, child: Node, more: object = {}): Node => ({
      ...node(id, 'column', [child]),
      ...more,
    })
    const at = `props.${prop}`
    const inner = bad('u', `parts.x.${at}`)
    const plain = comp('b', col('broot', part()))
    const holds = comp('b', col('broot', part(held)))
    const around = comp('b', col('broot', col('w', part(), held)))
    const has = comp('b', col('broot', part({}, set)))
    const top = comp('b', part())
    const says = (
      what: string,
      want: unknown,
      children: Node[],
      ...components: SiteDocument['components']
    ) =>
      assert.deepEqual(on(children, ...components), want, `${state}: ${what}`)

    says('override', inner, [use('u', 'b', given)], holds)
    says(
      'state around, in the component',
      inner,
      [use('u', 'b', given)],
      around,
    )
    says(
      'state around the use',
      inner,
      [col('w', use('u', 'b', given), held)],
      plain,
    )
    says('the master sets it', inner, [col('w', use('u', 'b'), held)], has)
    says(
      'the use holds the state, the master sets it',
      bad('u', at),
      [use('u', 'b', held)],
      comp('b', part({}, set)),
    )
    says(
      'the use holds the state and sets it',
      bad('u', at),
      [use('u', 'b', { ...held, ...given })],
      top,
    )
    const looks = (more: object) =>
      comp('b', col('broot', part(more)), {
        props: [look],
        variants: [{ when: { look: 'two' }, patch: given.overrides }],
      })
    const chosen = use('u', 'b', { set: { look: 'two' } })
    const inLook = bad('broot', `variants.0.patch.x.${at}`)
    says('a look nothing uses', inLook, [], looks(held))
    says('a look in use', inLook, [chosen, use('v', 'b')], looks(held))
    says('a look under a state', inner, [col('w', chosen, held)], looks({}))
    // inside another component it is told there, and not at the uses of that one
    says(
      'nested',
      bad('i', `parts.x.${at}`),
      [use('p', 'a'), use('q', 'a')],
      comp('a', col('aroot', use('i', 'b', given))),
      holds,
    )
    says(
      'another state name',
      [],
      [col('w', use('u', 'b', { ...given, ...st('mode') }), st('pane'))],
      plain,
    )
  }

  // a bound tag, under a state around the use
  assert.deepEqual(
    on(
      [{ ...node('w', 'column', [use('u', 'b')]), ...st('tag') }],
      comp('b', node('broot', 'column', [rows()])),
    ),
    bad('u', 'parts.rowsit.bind.tag'),
  )
  // the state sits below the block that writes the word
  const below = node('broot', 'column', [
    node('x', 'box', [
      { ...node('y', 'column'), ...st('tag') },
      { ...node('z', 'column'), ...st('mode') },
    ]),
  ])
  const tagged = { x: { props: { tag: 'ai' } } }
  assert.deepEqual(
    on([use('u', 'b', { overrides: tagged })], comp('b', below)),
    bad('u', 'parts.y.state'),
  )
  assert.deepEqual(
    on(
      [use('u', 'b', { set: { look: 'two' } })],
      comp('b', below, {
        props: [look],
        variants: [{ when: { look: 'two' }, patch: tagged }],
      }),
    ),
    bad('broot', 'variants.0.patch.x.props.tag'),
  )
  assert.deepEqual(
    on(
      [{ ...node('w', 'box', [use('u', 'b')]), props: { tag: 'ai' } }],
      comp('b', { ...node('broot', 'column'), ...st('tag') }),
    ),
    bad('u', 'state'),
  )
  // what a copy button reads, beside a state its use holds; `more` and `filter` name a list of their own tree, so no such button is a component's top block
  const copy = comp('b', btn('x', [click({ copy: 'address' })]))
  assert.deepEqual(on([use('u', 'b', st('done'))], copy), bad('u', 'on.0.do'))
  assert.deepEqual(on([use('u', 'b', st('busy'))], copy), [])
})
