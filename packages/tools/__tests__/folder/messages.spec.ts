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
import { compilePage } from '@culmjs/core/compile'
import { BLANK_SITE } from '../../src/cli/blank.ts'
import { init } from '../../src/cli/init.ts'
import { main } from '../../src/cli/main.ts'
import { foldLocated, formatLocated } from '../../src/cli/print.ts'
import { loadFiles } from '../../src/folder/load.ts'
import { loadPlugins } from '../../src/folder/plugins.ts'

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
  has(lines, 'Only a list or a table can repeat', 'in a list')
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
              children: [{ ...text('w'), name: 'W' }],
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
  has(lines, 'pages/home.json:', '"card"', '"acme"', '"slot": {}')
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
  assert.match(err, /culm-package\.json.*code plug-in.*plugins.*culm\.json/)
})
