// What a setting of a piece can reach, from the files to the HTML.
import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { compilePage } from '@culmjs/core/compile'
import { hasSignIn } from '../../../core/src/document/app.ts'
import { BLANK_SITE } from '../../src/cli/blank.ts'
import { formatLocated } from '../../src/cli/print.ts'
import { loadFiles } from '../../src/folder/load.ts'
import { loadPlugins } from '../../src/folder/plugins.ts'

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
