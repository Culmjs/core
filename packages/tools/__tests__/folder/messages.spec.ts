// A refusal names what is wrong, the file it is in and what to write instead: the names, places and choices are held here, not the sentences.
import { strict as assert } from 'node:assert'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'
import {
  API_VERSION,
  applySetting,
  createRegistry,
  insertBlock,
} from '@culmjs/core'
import { reasonOf } from '../../../core/src/document/required.ts'
import { choices, shown } from '../../../core/src/document/rules.ts'
import { STATES, WHEN_PARTS } from '../../../core/src/document/layers.ts'
import { slotBad } from '../../../core/src/validate/tree.ts'
import { READ_CAP } from '@culmjs/core/ops'
import { compilePage } from '@culmjs/core/compile'
import { BLANK_SITE } from '../../src/cli/blank.ts'
import { init } from '../../src/cli/init.ts'
import { main } from '../../src/cli/main.ts'
import { foldLocated, formatLocated } from '../../src/cli/print.ts'
import { line as approved } from '../../src/packages/approve.ts'
import { loadFiles } from '../../src/folder/load.ts'
import { loadPlugins } from '../../src/folder/plugins.ts'
import { openProject } from '../../src/folder/project.ts'
import { folderMcpOptions } from '../../src/cli/main.ts'
import { createMcpServer } from '../../src/mcp/server.ts'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'

const J = (v: unknown) => JSON.stringify(v, null, 1)
type Obj = Record<string, unknown>
const site = (o: Obj = {}) =>
  J({
    ...JSON.parse(BLANK_SITE['site.json']!.replace(/^\/\/.*\n/, '')),
    ...o,
  })
const page = (children: unknown[], id = 'home', slug = '/') =>
  J({
    id,
    title: 'H',
    slug,
    root: { id: `${id}r`, kind: 'column', children },
  })
/** Every problem of a site with these blocks on its page, one line each. */
const said = async (children: unknown[], more: Record<string, string> = {}) => {
  const files = new Map(
    Object.entries({
      ...BLANK_SITE,
      'site.json': site(),
      'pages/home.json': page(children),
      ...more,
    }),
  )
  const { registry, problems } = await loadPlugins('/nonexistent', files)
  const loaded = await loadFiles(files, registry)
  const all = [...problems, ...loaded.problems]
  for (const p of all)
    assert.ok(p.message.length < 1300, `${p.message.length}: ${p.message}`)
  return all.map(formatLocated)
}
const has = (lines: string[], ...parts: string[]) =>
  assert.ok(
    lines.some(l => parts.every(p => l.includes(p))),
    `${parts.join(' + ')}\n${lines.join('\n')}`,
  )
const text = (id: string, o: Obj = {}) => ({
  id,
  kind: 'text',
  props: { runs: [{ text: 'x' }] },
  ...o,
})
const field = (id: string, o: Obj = {}, props: Obj = {}) => ({
  id,
  kind: 'field',
  props: { label: 'L', name: 'email', ...props },
  ...o,
})
const form = (children: unknown[], o: Obj = {}) => ({
  id: 'f',
  kind: 'form',
  children,
  ...o,
})
const piece = (id: string, weight: number, extra: Obj = {}) =>
  J({
    id,
    root: {
      id: 'top',
      kind: 'column',
      children: [text('word', { style: { base: { weight } } })],
    },
    ...extra,
  })
const settings = (key: string, o: Obj = {}) => ({
  settings: [{ key, label: 'W', type: 'text', part: 'word', ...o }],
})

test('a problem in a piece is placed in that piece, when another holds a part of the same id', async () => {
  const uses = ['a', 'b'].map(p => ({ use: `../pieces/${p}.json` }))
  const style = await said(uses, {
    'pieces/a.json': piece('a', 400),
    'pieces/b.json': piece('b', 450),
  })
  assert.equal(style.length, 1, style.join('\n'))
  has(style, 'pieces/b.json:', 'style.base.weight', '100 to 900')
  const setting = await said(uses, {
    'pieces/a.json': piece('a', 400, settings('words', { field: 'text' })),
    'pieces/b.json': piece('b', 400, settings('wordsb')),
  })
  assert.equal(setting.length, 1, setting.join('\n'))
  has(setting, 'pieces/b.json:', '"wordsb"', 'no "field"', 'sets "text"')
})

test('an id used twice is placed at the second use and says where the first is', async () => {
  const across = await said([text('dup')], {
    'site.json': site({ pages: ['home.json', 'two.json'] }),
    'pages/two.json': page([text('dup')], 'two', '/two'),
  })
  assert.equal(across.length, 1)
  has(across, 'pages/two.json:', '"dup"', 'page "home"', 'pages/home.json:')
  const same = await said([text('dup'), text('dup')])
  assert.equal(same.length, 1)
  has(same, 'pages/home.json:', '"dup"', 'the same tree')
  const [at, first] = [...same[0]!.matchAll(/pages\/home\.json:(\d+)/g)].map(
    m => +m[1]!,
  )
  assert.ok(first! < at!, same[0])
})

test('a link, a goTo, a binding, a repeat and a container name what they take', async () => {
  const lines = await said([
    {
      id: 'b',
      kind: 'button',
      props: { label: 'x', link: { page: 'pricing' } },
    },
    {
      id: 'b2',
      kind: 'button',
      props: { label: 'x' },
      on: [{ on: 'click', do: { goTo: { page: 'track' } } }],
    },
    { id: 'c', kind: 'column', repeat: { source: 'x' }, children: [] },
    {
      id: 'l',
      kind: 'list',
      children: [
        text('t', { bind: { text: { from: 'item', field: 't' } } }),
        {
          id: 'im',
          kind: 'image',
          props: { assetId: 'a.png', alt: 'x' },
          bind: { assetId: { from: 'site', field: 'x' } },
        },
      ],
    },
  ])
  has(lines, 'Its link', 'its slug and not its id', '{ "page": "/about" }')
  has(lines, 'goTo', '{ "page": "/about" }')
  has(lines, 'Only a list, a table or a grid can repeat', 'in a list')
  has(
    lines,
    'A list cannot hold a text',
    '"box", "row", "column", "grid"',
    'allowed: box, row, column, grid',
  )
  has(lines, 'binding for "text"', '"runs"')
  has(lines, 'binding for "assetId"', '"src"', '"alt"')
})

test('a slot, a setting and a style name the wrong key and the ones that fit', async () => {
  const lines = await said([
    {
      id: 'g',
      kind: 'grid',
      children: [
        text('t', { slot: { span: 7 } }),
        text('t2', { slot: { cols: 40 } }),
      ],
    },
    text('t3', { slot: { basis: 180 } }),
    text('t4', { slot: { align: 'left' } }),
    { id: 'i', kind: 'icon', props: { name: 'star', size: 20 } },
    {
      id: 's',
      kind: 'shape',
      props: { geometry: { type: 'rect' }, label: 'x'.repeat(190) },
    },
    {
      id: 'd',
      kind: 'details',
      props: { summary: 'x' },
      style: { base: { summary: { size: 21 } } },
      children: [text('t5')],
    },
    form([
      field('fa', {}, { name: 'password' }),
      field('fb', { style: { base: { input: { weigth: 4 } } } }),
      field('fc', { style: { invalid: { input: { border: { width: 1 } } } } }),
      field('fd', {}, { rows: 4 }),
    ]),
  ])
  has(lines, '"span"', '"cols" (1 to 12)', '"rows" (1 to 6)')
  has(lines, 'cols is a whole number from 1 to 12')
  has(lines, 'basis', '{"n":320,"unit":"px"}')
  has(lines, 'align', '"start", "center", "end" or "stretch"')
  has(lines, '"size" is a style', 'style.base')
  has(lines, 'Its label has 190 characters', '120 at most')
  has(lines, 'style.base.summary', 'does not take: "size"', '"padding"')
  has(lines, 'Its name', '"name", "email", "subject", "message"')
  has(lines, 'style.base.input', 'does not take: "weigth"', '"weight"')
  has(lines, 'style.invalid.input.border', '"#rrggbb"')
  has(lines, 'props.name "message"')
})

test('a state, a motion, a font, a text size and a data field name what they take', async () => {
  const lines = await said([
    {
      id: 'c',
      kind: 'column',
      state: [{ name: 'x', values: ['a', 'b'] }],
      motion: {
        trigger: 'enter-view',
        steps: [
          { target: 'self', durationMs: 200, from: { y: 10 }, to: { y: 0 } },
        ],
      },
      children: [],
    },
  ])
  has(lines, '"name"', '"values"', '"initial"')
  has(lines, 'not a motion property', '"yPx"', '"opacity"')
  const files = await said([text('t')], {
    'site.json': site({ fonts: ['system-ui'] }),
    'data/x.json': J({ fields: { a: 'image' }, rows: [] }),
  })
  has(files, 'site.json', '"system-ui"', '"sys:sans"', 'up:<name>')
  has(files, 'data/x.json', '"a"', '"text"', '"rows"')
  const range = await said([text('t')], {
    'site.json': site({ styles: { textRange: { min: 12, max: 96 } } }),
  })
  assert.equal(range.length, 1)
  has(range, 'site.json', '"eyebrow"', '11', 'styles.textRange')
})

test('a motion of a list, and the line a step follows, name only blocks with a written id', async () => {
  const line = {
    kind: 'shape',
    props: {
      geometry: { type: 'path', view: [9, 9], d: 'M0 0L9 9' },
      fill: 'none',
    },
  }
  const card = (kid: Obj) => [
    {
      id: 'c',
      kind: 'column',
      motion: [
        {
          trigger: 'hover',
          steps: [
            {
              target: 'self',
              from: { opacity: 1 },
              to: { opacity: 0.5 },
              durationMs: 9,
            },
          ],
        },
        {
          trigger: 'load',
          steps: [
            {
              target: { id: 'dot' },
              path: 'swash',
              from: { along: 0 },
              to: { along: 1 },
              durationMs: 9,
            },
          ],
        },
      ],
      children: [kid, text('dot')],
    },
  ]
  assert.deepEqual(await said(card({ ...line, id: 'swash' })), [])
  has(await said(card(line)), 'path', '"swash"')
})

test('a form that is hidden says how to allow it, and one in a layer that fades in is not hidden', async () => {
  const email = field('q')
  const hidden = await said([
    {
      id: 'h',
      kind: 'column',
      style: { base: { hidden: true } },
      children: [form([email])],
    },
  ])
  has(hidden, 'hidden by', '"required": false on the form', 'not in props')
  has(hidden, '"required": false on the field or on its form "f"')
  const dialog = (style: Obj) =>
    said([
      {
        id: 'd',
        kind: 'column',
        props: { layer: 'dialog', labelledBy: 'dt' },
        style,
        children: [text('dt'), form([email])],
      },
    ])
  const base = {
    opacity: 0,
    transition: { what: 'opacity', ms: 200, ease: 'out', opening: true },
  }
  assert.deepEqual(await dialog({ base, open: { opacity: 1 } }), [])
  has(await dialog({ base: { opacity: 0 }, open: {} }), 'must stay')
})

test('only a dialog or a popover that ends fully drawn may start clear with a form in it', async () => {
  const transition = { what: 'opacity', ms: 200, ease: 'out', opening: true }
  const fade = { base: { opacity: 0, transition }, open: { opacity: 1 } }
  const box = (o: Obj) =>
    said([
      {
        id: 'd',
        kind: 'column',
        style: fade,
        children: [text('dt'), form([field('q')])],
        ...o,
      },
    ])
  const dialog = { layer: 'dialog', labelledBy: 'dt' }
  assert.deepEqual(await box({ props: dialog }), [])
  // the site is refused, and the rule for required content itself calls the block hidden
  const refused = async (what: string, o: Obj) => {
    assert.notDeepEqual(await box(o), [], what)
    const node = { id: 'd', kind: 'column', style: fade, ...o }
    assert.equal(reasonOf(node as never)?.how, 'hidden', what)
  }
  assert.equal(
    reasonOf({ kind: 'column', props: dialog, style: fade } as never),
    undefined,
  )
  // a patch: its kind and layer are not known
  assert.equal(reasonOf({ style: fade } as never)?.how, 'hidden')
  await refused('a plain box', {})
  await refused('a details', {
    kind: 'details',
    props: { summary: 'x', foldOn: 'never' },
  })
  await refused('a box with a when entry', {
    state: [{ name: 's', values: 'on-off', initial: 'off' }],
    style: { ...fade, when: [{ state: 's', is: 'on', decl: { opacity: 1 } }] },
  })
  for (const opacity of [0.01, 0.99])
    await refused(`open at ${opacity}`, {
      props: dialog,
      style: { ...fade, open: { opacity } },
    })
  await refused('a dialog that is clear on a phone', {
    props: dialog,
    style: { ...fade, phone: { opacity: 0 } },
  })
})

test('a dialog that fades in is refused when any other layer, entry, override or look dims it', async () => {
  const transition = { what: 'opacity', ms: 200, ease: 'out', opening: true }
  const fade = { base: { opacity: 0, transition }, open: { opacity: 1 } }
  const props = { layer: 'dialog', labelledBy: 'dt' }
  const how = (style: Obj) =>
    reasonOf({ kind: 'column', props, style: { ...fade, ...style } } as never)
      ?.how
  const each = (decl: Obj): [string, Obj][] => [
    // paper says nothing of what a visitor sees on the screen
    ...STATES.filter(l => l !== 'base' && l !== 'open' && l !== 'print').map(
      (l): [string, Obj] => [l, { [l]: decl }],
    ),
    ...WHEN_PARTS.map((k): [string, Obj] => [
      `when ${k}`,
      { when: [{ state: 's', is: 'on', decl: {}, [k]: decl }] },
    ]),
    ['atWidth', { atWidth: [{ min: 300, decl }] }],
    ['has', { has: [{ child: 'x', decl }] }],
  ]
  for (const [what, style] of each({ opacity: 0.05 }))
    assert.equal(how(style), 'hidden', what)
  for (const [what, style] of each({ opacity: 1, gap: 4 }))
    assert.equal(how(style), undefined, what)

  const state = [{ name: 's', values: 'on-off', initial: 'on' }]
  const root = (style: Obj = {}, o: Obj = {}) => ({
    id: 'd',
    kind: 'column',
    props,
    style: { ...fade, ...style },
    children: [text('dt', { required: true }), form([field('q')])],
    ...o,
  })
  const dim = { opacity: 0.05 }
  assert.deepEqual(await said([root()]), [])
  assert.deepEqual(await said([root({}, { state })]), [])
  const hidden = 'must stay on the page, but it is hidden'
  for (const style of [
    { phone: dim },
    { tablet: dim },
    { dark: dim },
    { hover: dim },
  ])
    has(await said([root(style)]), hidden)
  has(
    await said([
      root({ when: [{ state: 's', is: 'on', decl: dim }] }, { state }),
    ]),
    hidden,
  )
  // a use of a piece is judged with its overrides and the look it has
  const use = (o: Obj = {}, variants: unknown[] = []) =>
    said([{ use: '../pieces/a.json', id: 'u', ...o }], {
      'pieces/a.json': J({
        id: 'a',
        settings: [
          { key: 'look', label: 'Look', type: 'choice', options: ['a', 'b'] },
        ],
        variants,
        root: { id: 'top', kind: 'column', children: [root()] },
      }),
    })
  const patch = { d: { style: { phone: dim } } }
  assert.deepEqual(await use(), [])
  has(await use({ overrides: patch }), hidden)
  const look = [{ when: { look: 'b' }, patch }]
  assert.deepEqual(await use({}, look), [])
  has(await use({ look: 'b' }, look), hidden)
})

test('a form in a form is told to move out, not into a box', async () => {
  const inner = { ...form([field('q2')]), id: 'f2' }
  const lines = await said([form([field('q'), inner])])
  has(lines, 'A form cannot hold a form', 'Move it outside the form "f".')
  assert.ok(!lines.some(l => l.includes('in a box')), lines.join('\n'))
})

test('a form that a piece brings into a form of another piece is told in the file of the one that uses it', async () => {
  // both pieces and the page have a part "u"
  const file = (id: string, children: unknown[]) =>
    J({ id, root: { id: 'top', kind: 'column', children } })
  const lines = await said([{ id: 'u', kind: 'column', children: [] }], {
    'pieces/ask.json': file('ask', [form([field('q')]), text('u')]),
    'pieces/both.json': file('both', [
      { ...form([field('q'), { use: 'ask.json', id: 'u' }]), id: 'fm' },
    ]),
  })
  assert.equal(lines.length, 1, lines.join('\n'))
  has(
    lines,
    'pieces/both.json',
    'the form "f" of the piece "ask" is inside the form "fm". Move "u" outside the form.',
  )
})

test('a patch that makes a use clear is refused, whatever its open look says', async () => {
  const root = { id: 'top', kind: 'column', children: [form([field('q')])] }
  const lines = await said(
    [
      {
        use: '../pieces/a.json',
        id: 'u',
        overrides: {
          top: { style: { base: { opacity: 0 }, open: { opacity: 1 } } },
        },
      },
    ],
    { 'pieces/a.json': J({ id: 'a', root }) },
  )
  has(lines, 'must stay on the page, but it is hidden')
})

test('no character of a file, a message or a choice can change what the terminal shows, and Persian reads as written', async () => {
  const bad = '\u001b[2J\u202egnp\u2066\u200b\n\u009b'
  const line = formatLocated({
    code: 'INVALID_NODE',
    message: `M ${bad}`,
    file: `a${bad}.json`,
    allowed: [bad],
  })
  const hidden = /[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}]/u
  for (const l of line.split('\n  allowed: ')) {
    assert.doesNotMatch(l, hidden)
    assert.match(l, /\\u\{1b\}\[2J\\u\{202e\}gnp/)
  }
  const persian = 'می\u200cخواهم، کتاب‌ها'
  assert.equal(shown(persian), persian)
  assert.equal(choices([persian]), `"${persian}"`)
  // the tool list, the plug-in lines and an approval
  assert.equal(approved(persian, 200), persian)
  assert.equal(approved('a\u200cb', 200), 'a\\u{200c}b')
  assert.doesNotMatch(approved(bad, 200), hidden)
  assert.equal(shown('a\u200cb'), 'a\\u{200c}b')
  assert.doesNotMatch(choices([bad]), hidden)
  assert.ok(choices(['\u202e'.repeat(1000)]).length <= 42)
  // from a file of the site to the line that is printed
  const lines = await said([text('t')], {
    'site.json': site({ fonts: [`\u001b[2J\u202e`] }),
  })
  assert.doesNotMatch(lines.join(''), hidden)
  has(lines, '\\u{1b}[2J\\u{202e}')
})

test('a site that is light for everyone is not held to its dark colours', async () => {
  const look = JSON.parse(site()).look as Obj
  const dark = (o: Obj, children: unknown[] = [text('t')]) =>
    said(children, {
      'site.json': site({ look: { ...look, brand: '#000033', ...o } }),
    })
  assert.deepEqual(await dark({ dark: 'light' }), [])
  has(await dark({ dark: 'auto' }), 'In dark, the brand')
  has(
    await dark({ dark: 'light' }, [
      {
        id: 'b',
        kind: 'button',
        props: { label: 'x' },
        on: [{ on: 'click', do: { scheme: 'dark' } }],
      },
    ]),
    'In dark, the brand',
  )
})

test('a block in blocks/ takes the text styles of the site, and is called a block', async () => {
  const block = (tree: unknown) => ({
    'site.json': site({
      styles: {
        text: [{ id: 'hand', name: 'Hand', decl: { size: 20 } }],
      },
    }),
    'blocks/x.json': J({
      id: 'x',
      name: 'X',
      version: 1,
      category: 'c',
      looks: [{ id: 'a', label: 'A', tree }],
      settings: [],
    }),
  })
  const words = {
    ...text('w', { slot: {} }),
    props: { textStyle: 'hand', runs: [{ text: 'a' }] },
  }
  const alone = await said([text('t')], block({ ...words, name: 'W' }))
  has(alone, 'blocks/x.json', 'In block "x"', 'top block', 'pieces/')
  assert.ok(!alone.some(l => l.includes('text style')), alone.join('\n'))
  const boxed = (slot?: Obj) =>
    said(
      [text('t')],
      block({
        id: 'top',
        kind: 'column',
        name: 'T',
        slot: {},
        children: [{ ...words, name: 'W', slot }],
      }),
    )
  assert.deepEqual(await boxed({}), [])
  has(await boxed(), 'blocks/x.json', 'In block "x"', '"slot": {}')
})

test('a bad part of a block of a plug-in names the block and the plug-in, at the line of the page', async () => {
  const registry = createRegistry()
  registry.use({
    name: 'acme',
    version: 1,
    api: [API_VERSION],
    blocks: [
      {
        id: 'card',
        version: 1,
        name: 'Card',
        category: 'c',
        looks: [
          {
            id: 'a',
            name: 'A',
            tree: {
              id: 'top',
              kind: 'column',
              name: 'T',
              slot: {},
              children: [
                {
                  ...text('w'),
                  name: 'W',
                  slot: {},
                  style: { base: { padding: 'wide' } },
                },
              ],
            },
          },
        ],
        settings: [],
      },
    ],
  } as never)
  const files = new Map(
    Object.entries({
      ...BLANK_SITE,
      'pages/home.json': page([{ block: 'card' }]),
    }),
  )
  const lines = (await loadFiles(files, registry)).problems.map(formatLocated)
  has(lines, 'pages/home.json:', '"card"', '"acme"', 'padding')
})

test('a setting function that throws is named with its plug-in, block and setting', () => {
  const registry = createRegistry()
  registry.use({
    name: 'acme',
    version: 1,
    api: [API_VERSION],
    blocks: [
      {
        id: 'card',
        version: 1,
        name: 'Card',
        category: 'c',
        looks: [
          {
            id: 'a',
            name: 'A',
            tree: { id: 'top', kind: 'column', name: 'T', slot: {} },
          },
        ],
        settings: [{ key: 'size', label: 'Size', type: 'text', fn: 'grow' }],
      },
    ],
    settingFns: {
      grow: {
        read: () => undefined,
        apply: () => {
          throw new Error('boom'.repeat(200))
        },
      },
    },
  } as never)
  const made = insertBlock(registry, 'card', 'a', 'n1')
  assert.ok(made.ok)
  const r = applySetting(registry, made.root, 'size', 'x')
  assert.ok(!r.ok)
  for (const part of ['"acme"', '"card"', '"size"', '"grow"', 'boom'])
    assert.ok(r.problems[0]!.message.includes(part), r.problems[0]!.message)
  assert.ok(r.problems[0]!.message.length < 400)
})

test('a page that is not there lists the page ids, and a missing file its near match', async () => {
  const files = new Map(
    Object.entries({
      ...BLANK_SITE,
      'pages/home.json': page([
        { id: 'im', kind: 'image', props: { assetId: 'boat', alt: 'Boat' } },
      ]),
    }),
  )
  const { registry } = await loadPlugins('/nonexistent', files)
  const { doc } = await loadFiles(files, registry)
  const options = {
    registry,
    links: { file: (id: string) => `/assets/${id}`, page: (p: string) => p },
    availableMedia: new Set(['/assets/boat.webp']),
  } as never
  const none = compilePage(doc!, 'sea-wall', options)
  assert.ok(
    none.problems.some(p => /"sea-wall".*"home"/.test(p.message)),
    J(none.problems),
  )
  const built = compilePage(doc!, 'home', options)
  assert.ok(
    built.problems.some(p => p.message.includes('"boat.webp"')),
    J(built.problems),
  )
})

test('equal problems are said once, with their lines and pages', () => {
  const p = { code: 'INVALID_NODE' as const, message: 'M', file: 'a.json' }
  assert.deepEqual(
    foldLocated([
      { ...p, line: 3, column: 1 },
      { ...p, line: 9, column: 1 },
      { ...p, file: 'b.json', line: 1, column: 1 },
      { ...p, line: 9, column: 4 },
    ]),
    [
      'a.json:3:1 INVALID_NODE M\n  also at line 9',
      'b.json:1:1 INVALID_NODE M',
    ],
  )
  const f = {
    check: 'tap-target',
    class: 2,
    message: 'small',
    nodes: ['x'],
    file: 'site.json',
    line: 4,
    column: 2,
  }
  assert.deepEqual(
    foldLocated([
      { ...f, page: 'home' },
      { ...f, page: 'about' },
      { ...f, page: 'home' },
    ] as never),
    ['site.json:4:2 tap-target small\n  on 2 pages'],
  )
})

const folder = async (t: TestContext, files: Record<string, string>) => {
  const dir = await mkdtemp(join(tmpdir(), 'culm-messages-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  for (const [f, s] of Object.entries(files)) {
    await mkdir(dirname(join(dir, f)), { recursive: true })
    await writeFile(join(dir, f), s)
  }
  return dir
}

test('init takes a folder that holds what npm install leaves, and keeps its package.json', async t => {
  const pkg = '{ "name": "mine" }\n'
  const npm = {
    'package.json': pkg,
    'package-lock.json': '{}',
    'node_modules/x/index.js': '',
  }
  const dir = await folder(t, npm)
  const r = await init(dir)
  assert.ok(r.ok, J(r))
  assert.equal(await readFile(join(dir, 'package.json'), 'utf8'), pkg)
  assert.match(r.notice!, /"type": "module".*"@culmjs\/core"/)
  assert.ok(r.files.includes('culm.json') && r.files.includes('site.json'))
  assert.ok(!r.files.some(f => /^(package|node_modules)/.test(f)))
  const other = await init(await folder(t, { ...npm, 'notes.txt': 'x' }))
  assert.ok(!other.ok)
  assert.match(other.problems[0]!.message, /notes\.txt/)
})

test('check in a code plug-in folder says where a code plug-in is checked', async t => {
  const dir = await folder(t, { 'package.json': '{ "name": "acme" }' })
  let err = ''
  const code = await main(['check'], {
    cwd: dir,
    out: () => {},
    err: s => void (err += s),
  })
  assert.equal(code, 1)
  assert.match(err, /culm-package\.json.*code plug-in, culm check --plugin \. /)
})

const HIDDEN = /[\p{Cc}\p{Cf}]/u
const deep = (n: number): Obj =>
  n ? { id: `d${n}`, kind: 'box', children: [deep(n - 1)] } : text('t')

test('advice names a setting that exists, and following it is accepted', async () => {
  const lines = await said([deep(12)])
  has(lines, 'limits.depth', 'culm.json', '32')
  const config = (o: Obj) => ({
    'culm.json': J({ plugins: [], out: 'dist', ...o }),
  })
  assert.deepEqual(
    await said([deep(12)], config({ limits: { depth: 18 } })),
    [],
  )
  const row = (id: string) => ({ id, kind: 'table-row', children: [] })
  const list = (children: unknown[], o: Obj = {}) => ({
    id: 'l',
    kind: 'list',
    children,
    ...o,
  })
  // a table row goes in a table alone, so a box is no way out
  const rows = await said([list([row('r')])])
  has(rows, 'A list cannot hold a table row')
  assert.ok(!rows.some(l => l.includes('in a box')), rows.join('\n'))
  const repeat = { source: 'x' }
  const data = {
    'data/x.json': J({ fields: { a: 'text' }, rows: [{ a: 'v' }] }),
  }
  has(
    await said([text('t', { repeat })], data),
    'put this block in a box, the box in a list',
  )
  assert.deepEqual(
    await said(
      [list([{ id: 'b', kind: 'box', children: [text('t')] }], { repeat })],
      data,
    ),
    [],
  )
  const free = { kind: 'free', props: {} } as const
  const said1 = slotBad(text('t') as never, free)!
  const slot = JSON.parse(/"slot": (\{.*\})/.exec(said1)![1]!)
  assert.equal(slotBad({ ...text('t'), slot } as never, free), null)
  const group = {
    kind: 'shape',
    props: { geometry: { type: 'group' } },
  } as const
  const said2 = slotBad({ id: 's', kind: 'shape' } as never, group)!
  const at = JSON.parse(/"slot": (\{.*\})/.exec(said2)![1]!)
  assert.equal(slotBad({ id: 's', slot: at } as never, group), null)
})

test('each use of an id after the first is at its own line, and all point at the first', async () => {
  const at = (lines: string[]) =>
    lines
      .filter(l => l.includes('"dup"'))
      .map(l =>
        [...l.matchAll(/(\w+\/\w+\.json|site\.json):(\d+)/g)].map(m => m[0]),
      )
  const three = await said(
    [
      text('dup'),
      { id: 'b', kind: 'box', children: [text('dup')] },
      text('dup'),
    ],
    {
      'site.json': site({ pages: ['home.json', 'two.json'] }),
      'pages/two.json': page([text('dup')], 'two', '/two'),
    },
  )
  const places = at(three)
  assert.equal(places.length, 3, three.join('\n'))
  assert.equal(new Set(places.map(p => p[0])).size, 3, three.join('\n'))
  const firsts = new Set(places.map(p => p[1]))
  assert.equal(firsts.size, 1, three.join('\n'))
  const line = (s: string) => +s.split(':')[1]!
  assert.match(places[0]![1]!, /^pages\/home/)
  assert.ok(line(places[0]![1]!) < line(places[0]![0]!))
  const bar = {
    'site.json': site({
      header: { id: 'hd', kind: 'row', children: [text('dup')] },
    }),
  }
  const head = at(await said([text('dup'), text('dup')], bar))
  assert.equal(head.length, 2)
  for (const [here, first] of head) {
    assert.match(here!, /^pages\/home/)
    assert.match(first!, /^site\.json/)
  }
  assert.notEqual(head[0]![0], head[1]![0])
})

test('a form in a piece is named by its part, and a long key is cut', async () => {
  const lines = await said([{ use: '../pieces/p.json' }], {
    'pieces/p.json': J({
      name: 'P',
      root: {
        id: 'r',
        kind: 'column',
        children: [
          form([
            field('q', { hide: { phone: true, tablet: true, desktop: true } }),
          ]),
        ],
      },
    }),
  })
  has(lines, 'its form, the part "f"')
  const long = 'k'.repeat(5000)
  const cut = [
    ...(await said([
      text('t', { style: { base: { [long]: 1 }, [long]: {} } }),
    ])),
    ...(await said([{ use: '../pieces/a.json', [long]: 1 }], {
      'pieces/a.json': piece('a', 400),
      'data/x.json': J({ fields: { [long]: 'image' }, rows: [] }),
    })),
  ]
  for (const what of [
    'style property',
    'style state',
    'no setting',
    'unknown type',
  ])
    has(cut, what, 'k'.repeat(40))
  assert.ok(!cut.join('').includes('k'.repeat(41)))
})

const run = async (cwd: string, ...args: string[]) => {
  const o = { out: '', err: '' }
  const code = await main(args, {
    cwd,
    out: s => void (o.out += s),
    err: s => void (o.err += s),
  })
  return { code, ...o }
}

test('what the commands print of culm.json and of an error is on its line and in plain characters', async t => {
  const bad = 'd\u001b[2J\u202e\nculm.json:1:1 forged'
  const dir = await folder(t, {
    ...BLANK_SITE,
    'culm.json': J({ plugins: [], out: bad }),
    'package.json': '{}',
  })
  const built = await run(dir, 'build')
  assert.equal(built.code, 0, built.err)
  assert.match(
    built.out,
    /^Built .*\\u\{1b\}\[2J\\u\{202e\}\\u\{a\}culm\.json/m,
  )
  const render = await run(dir, 'render', `${bad}.json`, '--out', 'x.png')
  assert.equal(render.code, 1)
  assert.match(render.err, /\\u\{202e\}/)
  const unknown = await run(dir, bad)
  for (const s of [built.out, built.err, render.err, unknown.err])
    for (const l of s.split('\n')) {
      assert.doesNotMatch(l, HIDDEN)
      assert.doesNotMatch(l, /^culm\.json:1:1/)
    }
})

test('after init beside a package.json the next step does not need its scripts', async t => {
  const r = await run(await folder(t, { 'package.json': '{}' }), 'init', '.')
  assert.equal(r.code, 0, r.err)
  const next = r.out.split('\n').find(l => l.startsWith('Next: '))!
  assert.match(next, /package\.json.*npm install.*npx culm dev/)
  assert.doesNotMatch(next, /npm run/)
  const fresh = await run(await folder(t, {}), 'init', 'site')
  assert.match(fresh.out, /Next: cd site && npm install && npm run dev/)
})

const mcp = async (t: TestContext, dir: string, jsonOps = true) => {
  const project = await openProject(dir)
  const server = createMcpServer({
    ...(await folderMcpOptions(dir, project, undefined, undefined, {
      local: true,
    })),
    jsonOps,
  })
  const [a, b] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'test', version: '0' })
  await Promise.all([server.connect(b), client.connect(a)])
  t.after(() => client.close())
  return async (name: string, args: Obj = {}) => {
    const r = await client.callTool({ name, arguments: args })
    return (r.content as { text: string }[])[0]!.text
  }
}

test('an MCP reply holds no character a reader does not see, and parses to the same value', async t => {
  const persian = '\u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645'
  const bad = `x\u202e\u2066\u200b\u009b\u{e0041}${persian}`
  const dir = await folder(t, {
    ...BLANK_SITE,
    'pages/home.json': page([text('t', { props: { runs: [{ text: bad }] } })]),
  })
  const call = await mcp(t, dir)
  const got = await call('describe', { what: 'page', page: 'home' })
  const refused = await call('write', { ops: [{ op: 'update', id: bad }] })
  const none = await call(bad)
  for (const s of [got, refused, none])
    assert.doesNotMatch(s.replaceAll('\u200c', ''), HIDDEN)
  assert.match(got + none, /\\u202e\\u2066\\u200b\\u009b\\udb40\\udc41/)
  assert.ok(none.includes(persian))
  assert.ok(JSON.parse(none).problems[0].message.includes(bad))
})

test('over MCP a person releases what must stay, in the file, and the agent is not told to', async t => {
  const dir = await folder(t, {
    ...BLANK_SITE,
    'pages/home.json': page([
      text('t', { required: true }),
      text('t2'),
      form([field('q')]),
    ]),
  })
  const call = await mcp(t, dir)
  const { revision } = JSON.parse(await call('describe'))
  for (const [i, [op, key]] of (
    [
      [{ op: 'update', id: 't', style: { hidden: true } }, '"required": true'],
      [{ op: 'update', id: 'q', style: { hidden: true } }, '"required": false'],
      [{ op: 'remove', id: 't' }, '"required": true'],
      [{ op: 'remove', id: 'f' }, '"required": false'],
    ] as const
  ).entries()) {
    const s = await call('write', {
      page: 'home',
      baseRevision: revision,
      key: `k${i}`,
      ops: [op],
    })
    const { message } = JSON.parse(s).problems[0]
    assert.doesNotMatch(message, /To allow that|setRequired|Release it first/)
    assert.ok(message.includes(key), message)
    assert.match(message, /a person can.*pages\/home\.json/)
  }
})

test('a reply of characters a reader does not see is cut to the cap, not refused', async t => {
  const hidden = '\u202e'.repeat(200)
  const dir = await folder(t, {
    ...BLANK_SITE,
    'pages/home.json': page(
      Array.from({ length: 60 }, (_, i) =>
        text(`t${i}`, { props: { runs: [{ text: `x${hidden}` }] } }),
      ),
    ),
  })
  const compact = await mcp(t, dir)
  const full = await mcp(t, dir, false)
  for (const s of [
    await compact('find', { kind: 'text', full: true }),
    await full('read', { what: 'page', page: 'home', depth: 4 }),
    await full('read', { what: 'node', page: 'home', id: 'homer' }),
  ]) {
    assert.ok(s.length <= READ_CAP, `${s.length}`)
    assert.ok(!JSON.parse(s).problems, s.slice(0, 300))
    assert.match(s, /"t1"/)
  }
})

test('over MCP the file of a required part of a piece is named', async t => {
  const part = (id: string) =>
    J({
      id,
      root: {
        id: 'top',
        kind: 'column',
        children: [text('q', { required: true })],
      },
    })
  const dir = await folder(t, {
    ...BLANK_SITE,
    'pages/home.json': page([
      text('t0'),
      { id: 'u', kind: 'column', children: [{ use: '../pieces/a.json' }] },
      { id: 'v', kind: 'column', children: [{ use: '../pieces/b.json' }] },
    ]),
    'pieces/a.json': part('a'),
    // the part is in a piece this one uses
    'pieces/b.json': J({
      id: 'b',
      root: {
        id: 'top',
        kind: 'column',
        children: [{ use: './a.json', id: 'in' }],
      },
    }),
  })
  const call = await mcp(t, dir)
  const { revision } = JSON.parse(await call('describe'))
  for (const id of ['u', 'v']) {
    const s = await call('write', {
      page: 'home',
      baseRevision: revision,
      key: id,
      ops: [{ op: 'update', id, style: { hidden: true } }],
    })
    assert.match(
      JSON.parse(s).problems[0].message,
      /by editing pieces\/a\.json: /,
      s,
    )
  }
})

test('a value the command prints without a check of its own is still in plain characters', async t => {
  const file = 'pages/a\u202eb.json'
  const dir = await folder(t, {
    ...BLANK_SITE,
    'site.json': site({ pages: ['home.json', file.slice(6)] }),
    'blocks/x.json': J({
      id: 'x',
      version: 1,
      name: 'X',
      category: 'c',
      looks: [
        {
          id: 'a',
          name: 'A',
          tree: {
            id: 'top',
            kind: 'column',
            name: 'T',
            slot: {},
            children: [{ ...text('w'), name: 'W', slot: {} }],
          },
        },
      ],
      settings: [],
    }),
    [file]: page([{ block: 'x', id: 'b' }], 'two', '/two'),
  })
  const r = await run(dir, 'expand', file, 'b')
  assert.equal(r.code, 0, r.err)
  assert.match(r.out, /^Expanded b in pages\/a\\u\{202e\}b\.json\n$/)
})

test('a tool whose form holds what only the visitor may set names the file, the field and the key to write', async () => {
  const tool = { name: 'send', description: 'Sends.' }
  const box = field(
    'c',
    { required: false },
    { input: 'checkbox', required: true, label: 'Agree' },
  )
  has(
    await said([form([box], { required: false, tool })]),
    'pages/home.json:',
    '"Agree", id "c"',
    'tool.confirm: "visitor"',
  )
  assert.deepEqual(
    await said([
      form([box], { required: false, tool: { ...tool, confirm: 'visitor' } }),
    ]),
    [],
  )
})

test('a text size range that a built-in text style breaks says so at the range, and what to write', async () => {
  const styles = (o: Obj) => ({ 'site.json': site({ styles: o }) })
  const range = { min: 14, max: 20 }
  const built = await said([text('t')], styles({ textRange: range }))
  assert.ok(built.length > 0)
  for (const l of built)
    has([l], 'site.json:', 'The built-in text style "', 'Write your own "')
  has(built, 'styles.textRange', '"title"', 'set "max" to 40')
  // one the file writes is named where it is
  const own = await said(
    [text('t')],
    styles({
      textRange: range,
      text: [{ id: 'big', name: 'Big', decl: { size: 60 } }],
    }),
  )
  assert.equal(own.length, 1, own.join('\n'))
  has(own, 'The text style "big"', '(styles.textRange)')
  const line = (l: string) => /^site\.json:(\d+):/.exec(l)![1]
  assert.notEqual(line(own[0]!), line(built[0]!))
})
