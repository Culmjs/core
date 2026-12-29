// What a setting of a piece can reach, from the files to the HTML.
import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { compilePage } from '@culmjs/core/compile'
import { plan } from '@culmjs/core/ops'
import { validateSite } from '@culmjs/core'
import { toolPlans } from '../../../core/src/validate/index.ts'
import { hasSignIn } from '../../../core/src/document/app.ts'
import { BLANK_SITE } from '../../src/cli/blank.ts'
import { formatLocated } from '../../src/cli/print.ts'
import { loadFiles } from '../../src/folder/load.ts'
import { loadPlugins } from '../../src/folder/plugins.ts'
import { buildRequest } from '../../src/jsx/batch.ts'
import { settingEnd } from '../../../core/src/document/components.ts'
import { find } from '../../../core/src/document/tree.ts'

type Obj = Record<string, unknown>
const J = (v: unknown) => JSON.stringify(v, null, 1)

/** The blank site with these blocks on its page and these pieces. */
async function load(
  children: unknown[],
  pieces: Record<string, Obj>,
  more: Record<string, unknown> = {},
) {
  const files = new Map<string, string>(
    Object.entries({
      ...BLANK_SITE,
      'pages/home.json': J({
        id: 'home',
        title: 'H',
        slug: '/',
        root: { id: 'homer', kind: 'column', children },
      }),
      ...Object.fromEntries(
        Object.entries(pieces).map(([k, v]) => [
          `pieces/${k}.json`,
          J({ id: k, ...v }),
        ]),
      ),
      ...Object.fromEntries(Object.entries(more).map(([k, v]) => [k, J(v)])),
    }),
  )
  const { registry, problems } = await loadPlugins('/nonexistent', files)
  const l = await loadFiles(files, registry)
  return { ...l, registry, problems: [...problems, ...l.problems] }
}
type Args = Parameters<typeof load>
/** The page's own HTML, after no problem was found. */
async function html(...a: Args) {
  const l = await load(...a)
  assert.deepEqual(l.problems.map(formatLocated), [])
  const r = compilePage(l.doc!, 'home', { registry: l.registry, data: l.data })
  assert.ok(r.ok)
  return /<main[\s\S]*<\/main>/.exec(r.html)![0]
}
const said = async (...a: Args) =>
  (await load(...a)).problems.map(formatLocated)
/** One problem, which says all of this. */
async function refused(parts: string[], ...a: Args) {
  const lines = await said(...a)
  assert.equal(lines.length, 1, lines.join('\n'))
  for (const p of parts) assert.ok(lines[0]!.includes(p), `${p}\n${lines[0]}`)
}
const text = (id: string, words = 'x') => ({
  id,
  kind: 'text',
  props: { runs: [{ text: words }] },
})
const set = (key: string, type: string, part: string, o: Obj = {}) => ({
  key,
  label: key,
  type,
  part,
  ...o,
})

const opener = (opens: Obj = {}) => ({
  settings: [
    set('words', 'text', 'b', { field: 'label' }),
    set('sign', 'text', 'b', { field: 'icon', default: 'menu' }),
    set('target', 'text', 'b', { field: 'opens', ...opens }),
  ],
  root: {
    kind: 'button',
    id: 'b',
    props: { label: 'Menu', command: 'toggle-popover' },
  },
})
const popover = (id: string) => ({
  id,
  kind: 'column',
  props: { layer: 'popover-auto' },
  children: [text(`${id}t`)],
})

test('one button piece opens a different popover in each place, and its icon is the one given', async () => {
  const out = await html(
    [
      { use: '../pieces/opener.json', id: 'one', words: 'A', target: 'pa' },
      {
        use: '../pieces/opener.json',
        id: 'two',
        words: 'B',
        target: 'pb',
        sign: 'search',
      },
      popover('pa'),
      popover('pb'),
    ],
    { opener: opener() },
  )
  const buttons = out.match(/<button[^>]*>/g)!.filter(b => /popover/.test(b))
  assert.equal(buttons.length, 2, buttons.join('\n'))
  assert.match(buttons[0]!, /="[^"]*pa"/)
  assert.match(buttons[1]!, /="[^"]*pb"/)
})

test('what a button of a piece opens is asked of each use, and a wrong target is told at the setting', async () => {
  const use = (o: Obj = {}) => ({
    use: '../pieces/opener.json',
    id: 'one',
    ...o,
  })
  await refused(
    ['pages/home.json:', '"target" is not set', 'the button "b"'],
    [use()],
    { opener: opener() },
  )
  await html([use(), popover('pa')], { opener: opener({ default: 'pa' }) })
  for (const [target, words] of [
    ['homer', 'cannot take that command'],
    ['nobody', 'not in this tree'],
  ] as const) {
    const l = await load([use({ target })], { opener: opener() })
    assert.equal(l.problems.length, 1, l.problems.map(formatLocated).join('\n'))
    const p = l.problems[0]!
    assert.equal(p.path, 'set.target')
    assert.ok(p.message.includes(words))
    // the line of the setting, not of the use
    const file = l.files.find(f => f.path === 'pages/home.json')!.text
    assert.ok(file.split('\n')[p.line! - 1]!.includes('"target"'))
  }
  // without such a setting, a command and its target still go together
  await refused(['go together'], [text('t')], {
    opener: { ...opener(), settings: [] },
  })
})

test('the summary of a details is set by a use, and by a row', async () => {
  const item = {
    settings: [
      set('ask', 'text', 'd', { field: 'summary' }),
      set('say', 'text', 'a', { field: 'text' }),
    ],
    root: {
      kind: 'box',
      id: 'top',
      children: [
        {
          kind: 'details',
          id: 'd',
          props: { summary: 'Question', sample: true },
          children: [text('a')],
        },
      ],
    },
  }
  const written = await html(
    [{ use: '../pieces/item.json', ask: 'Why rye?', say: 'It keeps.' }],
    { item },
  )
  assert.match(written, /<summary[^>]*>(<[^>]*>)*Why rye\?/)
  const bound = await html(
    [
      {
        id: 'l',
        kind: 'list',
        repeat: { source: 'faq' },
        children: [
          {
            use: '../pieces/item.json',
            id: 'q',
            bind: {
              ask: { from: 'item', field: 'q' },
              say: { from: 'item', field: 'a' },
            },
          },
        ],
      },
    ],
    { item },
    {
      'data/faq.json': {
        fields: { q: 'text', a: 'text' },
        rows: [
          { q: 'First?', a: 'One' },
          { q: 'Second?', a: 'Two' },
        ],
      },
    },
  )
  assert.match(bound, /First\?[\s\S]*Second\?/)
  assert.doesNotMatch(bound, /Question/)
  await refused(
    ['pages/home.json:', '"ask"', '200'],
    [{ use: '../pieces/item.json', ask: 'x'.repeat(201) }],
    { item },
  )
})

// ---- a setting handed to a piece inside

const byline = {
  name: 'Byline',
  settings: [
    set('name', 'text', 'who', { field: 'text' }),
    set('to', 'link', 'go', { field: 'link' }),
    set('shown', 'toggle', 'go', { field: 'hidden' }),
    {
      key: 'tone',
      label: 'Tone',
      type: 'choice',
      options: ['quiet', 'loud', 'huge'],
    },
  ],
  variants: [
    { when: { tone: 'loud' }, patch: { who: { props: { level: 'h2' } } } },
    { when: { tone: 'huge' }, patch: { who: { props: { level: 'h1' } } } },
  ],
  root: {
    kind: 'row',
    id: 'by',
    children: [
      text('who', 'Nobody'),
      { kind: 'button', id: 'go', props: { label: 'Go' } },
    ],
  },
}
const story = (o: Obj = {}, inner: Obj = {}) => ({
  settings: [
    set('author', 'text', 'line', { setting: 'name', default: 'Staff' }),
    set('tone', 'choice', 'line', {
      setting: 'tone',
      options: ['loud', 'quiet'],
    }),
    set('home', 'link', 'line', { setting: 'to' }),
    set('open', 'toggle', 'line', { setting: 'shown' }),
  ],
  root: {
    kind: 'column',
    id: 'top',
    children: [{ use: 'byline.json', id: 'line', ...inner }],
  },
  ...o,
})
const paper = {
  settings: [set('writer', 'text', 'one', { setting: 'author' })],
  root: {
    kind: 'column',
    id: 'sheet',
    children: [{ use: 'story.json', id: 'one' }],
  },
}
const pieces = { byline, story: story(), paper }

test('a setting hands its value to a piece inside, through as many as there are', async () => {
  const out = await html(
    [
      { use: '../pieces/story.json', id: 'a' },
      {
        use: '../pieces/story.json',
        id: 'b',
        author: 'Ana',
        tone: 'quiet',
        home: { url: 'https://example.com/ana' },
      },
      { use: '../pieces/paper.json', id: 'c', writer: 'Ben' },
    ],
    pieces,
  )
  // the default, and the first of the outer options
  assert.match(out, /<h2[^>]*>Staff/)
  assert.match(out, /<p[^>]*>Ana/)
  assert.match(out, /href="https:\/\/example\.com\/ana"/)
  assert.match(out, /<h2[^>]*>Ben/)
  assert.doesNotMatch(out, /Nobody/)
  // without a default or a value, the use inside keeps what it says itself
  const own = await html([{ use: '../pieces/story.json', id: 'a' }], {
    byline,
    story: story(
      { settings: [set('author', 'text', 'line', { setting: 'name' })] },
      { name: 'Its own', tone: 'huge' },
    ),
  })
  assert.match(own, /<h1[^>]*>Its own/)
})

test('a row reaches a part two pieces down, its show-or-hide setting too', async () => {
  const out = await html(
    [
      {
        id: 'l',
        kind: 'list',
        repeat: { source: 'staff' },
        children: [
          {
            use: '../pieces/story.json',
            id: 's',
            bind: {
              author: { from: 'item', field: 'n' },
              open: { from: 'item', field: 'on' },
            },
          },
        ],
      },
    ],
    pieces,
    {
      'data/staff.json': {
        fields: { n: 'text', on: 'boolean' },
        rows: [
          { n: 'Ana', on: true },
          { n: 'Ben', on: false },
        ],
      },
    },
  )
  assert.match(out, /Ana[\s\S]*Ben/)
  assert.doesNotMatch(out, /Nobody|Staff/)
  assert.equal(out.match(/>Go</g)?.length, 1)
})

test('a target may be handed down, and is asked for where nothing gives it', async () => {
  const bar = {
    settings: [set('panel', 'text', 'inner', { setting: 'target' })],
    root: {
      kind: 'row',
      id: 'bar',
      children: [{ use: 'opener.json', id: 'inner' }],
    },
  }
  const use = { use: '../pieces/bar.json', id: 'one' }
  assert.match(
    await html([{ ...use, panel: 'pa' }, popover('pa')], {
      opener: opener(),
      bar,
    }),
    /<button[^>]*pa"/,
  )
  await refused(['pages/home.json:', '"panel" is not set'], [use], {
    opener: opener(),
    bar,
  })
  const l = await load([{ ...use, panel: 'nobody' }], { opener: opener(), bar })
  assert.deepEqual(
    l.problems.map(p => p.path),
    ['set.panel'],
  )
})

test('a setting that cannot hand its value on is refused in the piece', async () => {
  const line = (o: Obj) => ({
    byline,
    story: story({ settings: [set('author', 'text', 'line', o)] }),
  })
  for (const [o, ...parts] of [
    [
      { setting: 'nam' },
      'points at the setting "nam" of "Byline", which it does not have. It has "name", "to"',
    ],
    [{ setting: 'name', field: 'text' }, '"field" and "setting". Keep one.'],
    [
      { setting: 'name', part: 'top' },
      'needs "part" to be a use of a piece; "top" is a column. Write "field" instead.',
    ],
    [
      { setting: 'to' },
      'is a text, but the setting "to" of "Byline" is a link. Write "type": "link".',
    ],
    [
      { setting: 'tone', type: 'choice', options: ['quiet', 'tiny'] },
      'has the option "tiny", which is not one of the setting "tone" of "Byline": "quiet", "loud", "huge".',
    ],
    [{ setting: 'name', default: 4 }, 'has a default that'],
  ] as [Obj, ...string[]][])
    await refused(['pieces/story.json:', ...parts], [text('t')], line(o))
  // a value is held to the part it ends at, and told on the use
  const l = await load(
    [{ use: '../pieces/story.json', id: 'a', home: { page: 'nope' } }],
    pieces,
  )
  assert.deepEqual(
    l.problems.map(p => [p.nodeId, p.path]),
    [['a', 'set.home']],
  )
})

test('a page takes a sign-in when the choice handed to a piece inside makes its field a password', async () => {
  const kind = (key: string, o: Obj = {}) => ({
    key,
    label: key,
    type: 'choice',
    options: ['plain', 'secret'],
    ...o,
  })
  const inner = {
    settings: [kind('is')],
    variants: [
      {
        when: { is: 'secret' },
        patch: { f: { props: { input: 'password' } } },
      },
    ],
    root: {
      kind: 'form',
      id: 'sheet',
      children: [
        { kind: 'field', id: 'f', props: { label: 'Word', name: 'word' } },
      ],
    },
  }
  const outer = {
    settings: [kind('was', { part: 'in', setting: 'is' })],
    root: {
      kind: 'column',
      id: 'top',
      children: [{ use: 'inner.json', id: 'in' }],
    },
  }
  const signIn = async (o: Obj) => {
    const l = await load(
      [
        { use: '../pieces/outer.json', id: 'a' },
        { use: '../pieces/outer.json', id: 'b', ...o },
      ],
      { inner, outer },
    )
    // the site has no address to post to, which is not what this asks
    const doc = l.doc!
    return hasSignIn(doc, doc.pages[0])
  }
  assert.equal(await signIn({}), false)
  assert.equal(await signIn({ was: 'secret' }), true)
})

// ---- more than one slot

const card = {
  name: 'Split card',
  settings: [set('body', 'slot', 'main'), set('actions', 'slot', 'foot')],
  root: {
    kind: 'column',
    id: 'card',
    children: [
      { kind: 'column', id: 'main', children: [text('first', 'Own')] },
      {
        kind: 'grid',
        id: 'foot',
        props: { cols: 3 },
        state: [{ name: 'step', values: ['one', 'two'], initial: 'one' }],
        children: [],
      },
    ],
  },
}
const inSlot = (id: string, into?: string, o: Obj = {}) => ({
  ...text(id, id),
  ...(into ? { slot: { into, ...o } } : {}),
})
const texts = (out: string) =>
  [...out.matchAll(/>([a-zA-Z]+)<\/p>/g)].map(m => m[1])

test('each child of a use goes in the slot it names, and the first when it names none', async () => {
  const kids = [
    inSlot('ka', 'actions', { cols: 2 }),
    inSlot('kb'),
    inSlot('kc', 'body'),
    inSlot('kd', 'actions'),
  ]
  const l = await load(
    [{ use: '../pieces/card.json', id: 'c', children: kids }],
    { card },
  )
  assert.deepEqual(l.problems.map(formatLocated), [])
  const page = (doc: typeof l.doc) => {
    const r = compilePage(doc!, 'home', { registry: l.registry })
    assert.ok(r.ok)
    assert.doesNotMatch(r.html, /into/)
    assert.match(r.css, /span 2/)
    return texts(
      r.html.slice(r.html.indexOf('<main'), r.html.indexOf('</main')),
    )
  }
  assert.deepEqual(page(l.doc), ['Own', 'kb', 'kc', 'ka', 'kd'])
  // written out, the use is the same page
  const r = plan(l.doc!, l.registry, {
    site: 's',
    baseRevision: 0,
    key: 'k',
    ops: [{ op: 'detach', tree: { page: 'home' }, id: 'c' }],
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  assert.deepEqual(page(r.doc as typeof l.doc), ['Own', 'kb', 'kc', 'ka', 'kd'])
  // moved out of the use, a child leaves the slot behind
  const m = plan(l.doc!, l.registry, {
    site: 's',
    baseRevision: 0,
    key: 'k',
    ops: [
      {
        op: 'move',
        tree: { page: 'home' },
        id: 'ka',
        parent: 'homer',
        index: 0,
      },
    ],
  })
  assert.ok(m.ok, JSON.stringify(!m.ok && m.problems))
})

test('a child of a use sees the states around its own slot, and no other', async () => {
  const step = (into: string) => ({
    kind: 'button',
    id: 'next',
    props: { label: 'Next' },
    slot: { into },
    on: [{ on: 'click', do: { set: 'step', to: 'two' } }],
  })
  await html(
    [{ use: '../pieces/card.json', id: 'c', children: [step('actions')] }],
    { card },
  )
  await refused(
    ['do not hold'],
    [{ use: '../pieces/card.json', id: 'c', children: [step('body')] }],
    { card },
  )
})

test('a slot is handed to a piece inside, as any setting is', async () => {
  const outer = {
    settings: [
      set('top', 'slot', 'head'),
      set('buttons', 'slot', 'in', { setting: 'actions' }),
    ],
    root: {
      kind: 'column',
      id: 'o',
      children: [
        { kind: 'row', id: 'head', children: [] },
        { use: 'card.json', id: 'in', children: [inSlot('kept')] },
      ],
    },
  }
  assert.deepEqual(
    texts(
      await html(
        [
          {
            use: '../pieces/outer.json',
            id: 'c',
            children: [inSlot('kb', 'buttons'), inSlot('ka')],
          },
        ],
        { card, outer },
      ),
    ),
    ['ka', 'Own', 'kept', 'kb'],
  )
})

test('a slot that is not there, not a use, or used twice is refused', async () => {
  const use = (kid: unknown) => ({
    use: '../pieces/card.json',
    id: 'c',
    children: [kid],
  })
  await refused(
    [
      '"into": "action", which is no slot of "Split card". Its slots are "body", "actions".',
    ],
    [use(inSlot('ka', 'action'))],
    { card },
  )
  await refused(
    ['which only a child of a piece use takes. Remove it.'],
    [inSlot('ka', 'body')],
    { card },
  )
  // the rest of the slot is judged against the part it lands in
  await refused(
    ['a column does not take', '"cols"'],
    [use(inSlot('ka', 'body', { cols: 2 }))],
    { card },
  )
  await refused(
    [
      'pieces/card.json:',
      'The slots "body" and "actions" point at the same part. Give each its own.',
    ],
    [text('t')],
    {
      card: {
        ...card,
        settings: [set('body', 'slot', 'main'), set('actions', 'slot', 'main')],
      },
    },
  )
})

test('an agent puts a block in a slot by name, and moves it to another', async () => {
  const l = await load([{ use: '../pieces/card.json', id: 'c' }], { card })
  const write = (doc: unknown, op: Obj) => {
    const b = buildRequest(
      doc as never,
      l.registry,
      { page: 'home', ops: [op] },
      { convert: true },
    )
    assert.ok(b.ok)
    assert.deepEqual(b.errors, [])
    const r = plan(doc as never, l.registry, {
      site: 's',
      baseRevision: 0,
      key: 'k',
      ops: b.ops as never[],
    })
    assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
    return r.doc
  }
  const one = write(l.doc, {
    op: 'insert',
    parent: 'c',
    node: { kind: 'text', id: 'say', text: 'Hi', slot: { into: 'actions' } },
  })
  const two = write(one, { op: 'update', id: 'say', slot: { into: 'body' } })
  const at = (doc: typeof l.doc) =>
    find(doc!.pages[0]!.root, 'say')!.slot as Obj
  assert.equal(at(one as never).into, 'actions')
  assert.equal(at(two as never).into, 'body')
})

/** A button with a click of its own beside a panel, in a piece. */
const flip = {
  root: {
    kind: 'column',
    id: 'c',
    state: [{ name: 'more', values: 'on-off', initial: 'off' }],
    children: [
      {
        kind: 'button',
        id: 'b',
        props: { label: 'More' },
        on: [{ on: 'click', do: { toggle: 'more' } }],
      },
      text('words'),
    ],
  },
}
const flipUse = (id: string, overrides?: Obj) => ({
  use: '../pieces/flip.json',
  id,
  ...(overrides && { overrides }),
})
const click = (d: Obj) => [{ on: 'click', do: d }]
const tool = (name: string) => ({ name, description: `Shows ${name}.` })

test("a use gives a part its own triggers, which name a part first and then a block of the page, or takes the part's away", async () => {
  const button = (out: string, id: string) =>
    new RegExp(`<button[^>]*id="${id}\\.b"[^>]*>`).exec(out)?.[0] ??
    out.match(/<button[^>]*>/g)!.join('\n')
  const own = await html([flipUse('u')], { flip })
  assert.match(own, /toggle:more/)
  const out = await html(
    [
      flipUse('u', { b: { on: click({ scrollTo: 'words' }) } }),
      flipUse('v', { b: { on: click({ scrollTo: 'end' }) } }),
      flipUse('w', { b: { on: [] } }),
      text('end'),
    ],
    { flip },
  )
  assert.doesNotMatch(out, /toggle:more/)
  assert.match(button(out, 'u'), /u\.words/)
  assert.match(out, /scrollTo:w-end/)
})

test('a trigger a use gives is judged where it lands, and told at the word that gives it', async () => {
  for (const [part, on, words] of [
    ['words', click({ toggle: 'more' }), 'overrides.words.on.0'],
    ['b', click({ toggle: 'shut' }), 'overrides.b.on.0'],
    ['b', click({ scrollTo: 'nobody' }), 'overrides.b.on.0'],
    ['c', 'click', 'at most 8 triggers'],
  ] as const) {
    const l = await load([flipUse('u', { [part]: { on } })], { flip })
    assert.equal(l.problems.length, 1, l.problems.map(formatLocated).join('\n'))
    const [p] = l.problems
    assert.match(formatLocated(p!), /^pages\/home\.json:\d+/)
    assert.ok(
      `${JSON.stringify(p)} ${formatLocated(p!)}`.includes(words),
      JSON.stringify(p),
    )
  }
  const look = {
    ...flip,
    settings: [
      {
        key: 'tone',
        label: 'Tone',
        type: 'choice',
        options: ['a', 'b'],
        default: 'a',
      },
    ],
    variants: [{ when: { tone: 'b' }, patch: { b: { on: [] } } }],
  }
  await refused(
    [
      `A look changes style, settings and hide. Put "on" on the part or in a use's "overrides".`,
    ],
    [flipUse('u')],
    { flip: look },
  )
})

test('each use of a piece can offer a tool of its own, and one in a list cannot', async () => {
  const uses = (a: string, b: string) => [
    flipUse('u', { b: { tool: tool(a) } }),
    flipUse('v', { b: { tool: tool(b) } }),
  ]
  const l = await load(uses('one', 'two'), { flip })
  assert.deepEqual(l.problems.map(formatLocated), [])
  assert.deepEqual(
    toolPlans(l.doc!, l.registry, 'home').map(p => [p.name, p.node]),
    [
      ['one', 'u.b'],
      ['two', 'v.b'],
    ],
  )
  await refused(['"one" is already used'], uses('one', 'one'), { flip })
  const bad = await load([flipUse('u', { b: { tool: { name: '' } } })], {
    flip,
  })
  assert.deepEqual(
    bad.problems.map(p => p.path),
    ['overrides.b.tool.name'],
  )
  await refused(
    [
      'A piece use cannot carry a tool itself. Write it in "overrides", under the id of the part that runs it.',
    ],
    [{ ...flipUse('u'), tool: tool('one') }],
    { flip },
  )
  await refused(
    [
      'It is inside a repeating node, so its name would repeat: move it out, or let the button set a site value from its row.',
    ],
    [
      {
        kind: 'list',
        id: 'list',
        repeat: { source: 'things' },
        children: uses('one', 'two').slice(0, 1),
      },
    ],
    { flip },
    {
      'data/things.json': { fields: { title: 'text' }, rows: [{ title: 'a' }] },
    },
  )
  const given = {
    root: {
      ...flip.root,
      children: [{ ...flip.root.children[0], tool: tool('own') }],
    },
  }
  const none = await load([flipUse('u', { b: { tool: null } }), flipUse('v')], {
    flip: given,
  })
  assert.match(
    none.problems.map(formatLocated).join('\n'),
    /used more than once/,
  )
})

test('two pieces that hand a setting to each other are refused, and do not hang', async () => {
  const hands = (use: string) => ({
    settings: [set('words', 'text', 'in', { setting: 'words' })],
    root: {
      kind: 'column',
      id: 'c',
      children: [{ use: `./${use}.json`, id: 'in' }],
    },
  })
  const l = await load([{ use: '../pieces/one.json', id: 'u' }], {
    one: hands('two'),
    two: hands('end'),
    end: {
      settings: [set('words', 'text', 't', { field: 'text', default: 'x' })],
      root: { kind: 'column', id: 'c', children: [text('t')] },
    },
  })
  assert.deepEqual(l.problems.map(formatLocated), [])
  // files that make a ring are refused before this, so a document is what can hold one
  const doc = structuredClone(l.doc!)
  const by = (id: string) => doc.components.find(c => c.id === id)!
  by('two').root.children![0]!.component = 'one'
  assert.match(
    validateSite(doc, l.registry)
      .map(p => p.message)
      .join('\n'),
    /itself|cycle|ring/i,
  )
  // the setting ends nowhere, whoever asks before that check
  const one = by('one')
  const all = new Map(doc.components.map(c => [c.id, c]))
  assert.equal(settingEnd(all, one, one.props[0]!), undefined)
})

test("a use takes the part's tool away, and gives a part no more than 8 triggers and a tab none", async () => {
  const given = {
    root: {
      ...flip.root,
      children: [
        { ...flip.root.children[0], tool: tool('own') },
        ...flip.root.children.slice(1),
      ],
    },
  }
  const plans = async (o?: Obj) => {
    const l = await load([flipUse('u', o)], { flip: given })
    assert.deepEqual(l.problems.map(formatLocated), [])
    return toolPlans(l.doc!, l.registry, 'home').map(p => p.name)
  }
  assert.deepEqual(await plans(), ['own'])
  assert.deepEqual(await plans({ b: { tool: null } }), [])
  const nine = Array.from({ length: 9 }, () => click({ toggle: 'more' })[0])
  await refused(
    ['a list of at most 8 triggers'],
    [flipUse('u', { b: { on: nine } })],
    { flip },
  )
  const tabs = {
    root: {
      kind: 'column',
      id: 'c',
      state: [{ name: 'tab', values: ['a', 'b'], initial: 'a' }],
      children: [
        {
          kind: 'row',
          id: 'list',
          props: { tabs: 'list' },
          children: ['a', 'b'].map(k => ({
            kind: 'button',
            id: k,
            props: { label: k, tabs: 'tab' },
            on: click({ set: 'tab', to: k }),
          })),
        },
        ...['a', 'b'].map(k => ({
          kind: 'column',
          id: `p${k}`,
          props: { tabs: 'panel' },
          style: {
            base: { hidden: true },
            when: [{ state: 'tab', is: k, decl: { hidden: false } }],
          },
        })),
      ],
    },
  }
  await refused(
    ['a tab only switches its panel'],
    [
      {
        use: '../pieces/tabs.json',
        id: 'u',
        overrides: { a: { on: click({ scrollTo: 'end' }) } },
      },
      text('end'),
    ],
    { tabs },
  )
})

test('a block that leaves a piece for a column by replace leaves the name of its slot there', async () => {
  const l = await load(
    [
      {
        use: '../pieces/card.json',
        id: 'c',
        children: [{ ...text('say'), slot: { into: 'actions' } }],
      },
    ],
    { card },
  )
  assert.deepEqual(l.problems.map(formatLocated), [])
  const r = plan(l.doc!, l.registry, {
    site: 's',
    baseRevision: 0,
    key: 'k',
    ops: [
      {
        op: 'replace',
        tree: { page: 'home' },
        id: 'c',
        node: { kind: 'box' },
      } as never,
    ],
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  assert.equal((find(r.doc.pages[0]!.root, 'say')!.slot as Obj).into, undefined)
})
