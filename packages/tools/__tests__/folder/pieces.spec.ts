// What a setting of a piece can reach, from the files to the HTML.
import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { compilePage } from '@culmjs/core/compile'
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
/** The page's HTML, after no problem was found. */
async function html(...a: Args) {
  const l = await load(...a)
  assert.deepEqual(l.problems.map(formatLocated), [])
  const r = compilePage(l.doc!, 'home', { registry: l.registry, data: l.data })
  assert.ok(r.ok)
  return r.html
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
