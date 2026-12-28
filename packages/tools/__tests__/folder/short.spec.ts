// The short spellings of a file: each loads to the document of its long form, and a file keeps what nobody changed.
import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { Ajv2020 } from 'ajv/dist/2020.js'
import { createRegistry, type SiteDocument } from '@culmjs/core'
import { plan } from '@culmjs/core/ops'
import { BLANK_SITE } from '../../src/cli/blank.ts'
import { formatLocated } from '../../src/cli/print.ts'
import { parseFile } from '../../src/folder/jsonc.ts'
import { loadFiles } from '../../src/folder/load.ts'
import { loadPlugins } from '../../src/folder/plugins.ts'
import { fileEdits } from '../../src/folder/write.ts'
import { computeFacts } from '../../src/packages/facts.ts'
import { authoringSchema } from '../../src/schema/authoring.ts'

type Obj = Record<string, unknown>
const J = (v: unknown) => JSON.stringify(v, null, 1)
const PAGE = 'pages/home.json'
const page = (children: unknown[]) =>
  J({
    id: 'home',
    title: 'H',
    slug: '/',
    root: { id: 'homer', kind: 'column', children },
  })

async function load(home: string, more: Record<string, string> = {}) {
  const files = new Map(
    Object.entries({
      ...BLANK_SITE,
      'site.json': J({
        ...(parseFile(BLANK_SITE['site.json']!, 1).value as Obj),
        fonts: ['sys:sans', 'up:overpass'],
      }),
      [PAGE]: home,
      ...more,
    }),
  )
  const { registry, problems } = await loadPlugins('/nonexistent', files)
  const l = await loadFiles(files, registry)
  return { ...l, registry, problems: [...problems, ...l.problems] }
}
const doc = async (node: Obj, more?: Record<string, string>) => {
  const l = await load(page([node]), more)
  assert.deepEqual(l.problems.map(formatLocated), [])
  return l.doc!
}
const said = async (node: Obj, more?: Record<string, string>) =>
  (await load(page([node]), more)).problems.map(formatLocated)
/** The line of the page file that holds this text. */
const lineOf = (text: string, needle: string) =>
  text.split('\n').findIndex(l => l.includes(needle)) + 1

const px = (n: number) => ({ n, unit: 'px' })
const runs = [{ text: 'Hi' }]
const chart = { chart: 'line', series: [{ values: [1, 2, 3] }] }
const ROWS: [string, Obj, Obj][] = [
  ['text', { kind: 'text', text: 'Hi' }, { kind: 'text', props: { runs } }],
  [
    'a setting at the block',
    { kind: 'text', text: 'Hi', level: 'h2' },
    { kind: 'text', props: { runs, level: 'h2' } },
  ],
  [
    'a page link',
    { kind: 'button', label: 'Buy', link: '/' },
    { kind: 'button', props: { label: 'Buy', link: { page: '/' } } },
  ],
  [
    'a web link in props',
    { kind: 'button', props: { label: 'Buy', link: 'https://a.example/x' } },
    {
      kind: 'button',
      props: { label: 'Buy', link: { url: 'https://a.example/x' } },
    },
  ],
  [
    'a mail link in a run',
    {
      kind: 'text',
      props: { runs: [{ text: 'Hi', link: 'mailto:a@b.example' }] },
    },
    {
      kind: 'text',
      props: { runs: [{ text: 'Hi', link: { email: 'a@b.example' } }] },
    },
  ],
  [
    'plain style keys and a size',
    { kind: 'box', style: { width: 40, padding: 8 } },
    { kind: 'box', style: { base: { width: px(40), padding: 8 } } },
  ],
  [
    'layers beside the style',
    {
      kind: 'column',
      style: { gap: 4 },
      hover: { opacity: 0.5 },
      phone: { width: 20 },
    },
    {
      kind: 'column',
      style: {
        base: { gap: 4 },
        hover: { opacity: 0.5 },
        phone: { width: px(20) },
      },
    },
  ],
  [
    'a layer with the name of a switch',
    { kind: 'button', label: 'Go', disabled: { opacity: 0.4 } },
    {
      kind: 'button',
      props: { label: 'Go' },
      style: { disabled: { opacity: 0.4 } },
    },
  ],
  [
    'a chart',
    { kind: 'shape', label: 'Sales', chart },
    {
      kind: 'shape',
      props: { label: 'Sales', geometry: { ...chart, type: 'chart' } },
    },
  ],
  [
    'a font of the site by its family',
    { kind: 'text', text: 'Hi', style: { font: 'google:Overpass' } },
    { kind: 'text', props: { runs }, style: { base: { font: 'up:overpass' } } },
  ],
]
for (const [name, short, long] of ROWS)
  test(`short: ${name} loads to the document of the long form`, async () => {
    assert.deepEqual(
      await doc({ id: 'a', ...short }),
      await doc({ id: 'a', ...long }),
    )
  })

test('the schema of the editor takes both spellings, and still refuses a wrong value', () => {
  const ok = new Ajv2020({ strict: false }).compile({
    ...authoringSchema(createRegistry()),
    anyOf: undefined,
    $ref: '#/$defs/node',
  })
  for (const [name, short, long] of ROWS)
    for (const n of [short, long])
      assert.ok(ok({ id: 'a', ...n }), `${name}: ${J(ok.errors)}`)
  assert.ok(!ok({ kind: 'text', text: 7 }))
  assert.ok(!ok({ kind: 'text', text: 'Hi', level: 'h9' }))
  assert.ok(!ok({ kind: 'box', style: { width: 'wide' } }))
})

test('a key of the block itself is never a setting', async () => {
  const d = await doc({
    id: 'a',
    kind: 'icon',
    name: 'menu',
    props: { name: 'check' },
  })
  const [icon] = d.pages[0]!.root.children!
  assert.equal(icon!.name, 'menu')
  assert.equal(icon!.props!.name, 'check')
})

test('in a use, only the text of a part is short', async () => {
  const more = {
    'pieces/card.json': J({
      id: 'card',
      root: {
        id: 'cr',
        kind: 'column',
        children: [{ id: 't', kind: 'text', text: 'x' }],
      },
    }),
  }
  const use = (o: Obj) => ({ id: 'u', use: '../pieces/card.json', ...o })
  assert.deepEqual(
    await doc(use({ overrides: { t: { text: 'Hi' } } }), more),
    await doc(use({ overrides: { t: { props: { runs } } } }), more),
  )
  assert.match((await said(use({ text: 'Hi' }), more))[0]!, /no setting "text"/)
  assert.match(
    (
      await said(
        use({ overrides: { t: { text: 'Hi', props: { runs } } } }),
        more,
      )
    )[0]!,
    /Its change to "t" has "text" and "props\.runs", which are the same\. Keep one\./,
  )
})

test('two spellings of one value, mixed styles and a font that is not there are refused', async () => {
  const cases: [Obj, string][] = [
    [
      { kind: 'text', text: 'Hi', props: { runs } },
      'It has "text" and "props.runs", which are the same. Keep one.',
    ],
    [
      {
        kind: 'box',
        hover: { opacity: 1 },
        style: { hover: { opacity: 0.5 } },
      },
      'It has "hover" and "style.hover", which are the same. Keep one.',
    ],
    [
      { kind: 'text', text: 'Hi', style: { base: { weight: 700 }, size: 20 } },
      'Its style mixes layers ("base") and plain keys ("size"). Put "size" in "base".',
    ],
    [
      { kind: 'text', text: 'Hi', style: { font: 'google:Lora' } },
      '"google:Lora" is not in the site\'s fonts. Run culm add font Lora.',
    ],
  ]
  for (const [node, words] of cases) {
    const lines = await said({ id: 'a', ...node })
    assert.equal(lines.length, 1, lines.join('\n'))
    assert.ok(lines[0]!.includes(words), lines[0])
  }
})

test('a problem in the long form points at the short key', async () => {
  const home = page([
    { id: 'a', kind: 'text', level: 'h9', text: 'Hi' },
    { id: 'b', kind: 'column', style: { gap: -4 }, hover: { opacity: 7 } },
  ])
  const l = await load(home)
  assert.deepEqual(
    l.problems.map(p => p.line),
    ['"level"', '"gap"', '"opacity"'].map(k => lineOf(home, k)),
  )
})

test('a change elsewhere leaves a short block byte for byte, and a changed one keeps its meaning', async () => {
  const home = `{
 "id": "home", "title": "H", "slug": "/",
 "root": { "id": "homer", "kind": "column", "children": [
   { "id": "a", "kind": "text", "text": "Hi", "level": "h2", "style": { "width": 40 } }, // mine
   { "id": "b", "kind": "text", "text": "Two" }
 ] }
}`
  const l = await load(home)
  const change = (id: string): [string, SiteDocument] => {
    const r = plan(l.doc!, l.registry, {
      actor: 'agent',
      key: 'k',
      summary: 's',
      baseRevision: 0,
      ops: [{ op: 'setText', tree: { page: 'home' }, id, text: 'New' }],
    } as never)
    assert.ok(r.ok)
    const e = fileEdits(l.doc!, r.doc, l, l.registry)
    assert.deepEqual(e.problems, [])
    return [e.write[PAGE]!, r.doc]
  }
  const [other, planned] = change('b')
  assert.ok(other.includes(home.split('\n')[3]!), other)
  assert.deepEqual((await load(other)).doc, planned)
  const [same, wanted] = change('a')
  assert.deepEqual((await load(same)).doc, wanted)
})

test('a package that links outside in the short form says so to the person who approves it', () => {
  const facts = (node: Obj) =>
    computeFacts(new Map([['x.json', Buffer.from(J({ root: node }))]]))
      .outsideLinks
  const url = 'https://a.example'
  assert.equal(facts({ kind: 'button', link: url }), 1)
  assert.equal(facts({ kind: 'button', props: { link: url } }), 1)
  assert.equal(facts({ kind: 'button', props: { link: { url } } }), 1)
  assert.equal(
    facts({ kind: 'text', props: { runs: [{ text: 'x', link: url }] } }),
    1,
  )
})

test('a change inside a block leaves the short words of the block itself, and of a use, as they are', async () => {
  const card = J({
    id: 'card',
    settings: [{ key: 'body', label: 'Body', type: 'slot', part: 'cr' }],
    root: {
      id: 'cr',
      kind: 'column',
      children: [{ id: 't', kind: 'text', text: 'x' }],
    },
  })
  const lines = [
    '"root": { "id": "homer", "kind": "column", "style": { "gap": 8 }, "children": [',
    '{ "id": "u", "use": "../pieces/card.json", "overrides": { "t": { "text": "Hi" } }, "children": [',
  ]
  const home = `{
 "id": "home", "title": "H", "slug": "/",
 ${lines[0]}
   ${lines[1]}
     { "id": "b", "kind": "text", "text": "Two" }
   ] }
 ] }
}`
  const l = await load(home, { 'pieces/card.json': card })
  assert.deepEqual(l.problems.map(formatLocated), [])
  const r = plan(l.doc!, l.registry, {
    actor: 'agent',
    key: 'k',
    summary: 's',
    baseRevision: 0,
    ops: [{ op: 'setText', tree: { page: 'home' }, id: 'b', text: 'New' }],
  } as never)
  assert.ok(r.ok, JSON.stringify(r))
  const e = fileEdits(l.doc!, r.doc, l, l.registry)
  assert.deepEqual(e.problems, [])
  for (const line of lines)
    assert.ok(e.write[PAGE]!.includes(line), e.write[PAGE])
})

test('sizes and fonts are short in a when and in a run too', async () => {
  const font = 'google:Overpass'
  const state = [{ name: 'more', values: 'on-off', initial: 'off' }]
  const block = (width: unknown, f: string) => ({
    id: 'a',
    kind: 'text',
    state,
    props: { runs: [{ text: 'Hi', style: { font: f } }] },
    style: { base: {}, when: [{ state: 'more', is: 'on', decl: { width } }] },
  })
  const [short, long] = [block(40, font), block(px(40), 'up:overpass')]
  assert.deepEqual(await doc(short), await doc(long))
})

test('a package whose list leads outside by "viewAll" says so', () => {
  const root = { kind: 'list', viewAll: 'https://a.example' }
  assert.equal(
    computeFacts(new Map([['x.json', Buffer.from(J({ root }))]])).outsideLinks,
    1,
  )
})

test('a built-in text style outside the range is told at the range the file sets', async () => {
  const site = J({
    ...(parseFile(BLANK_SITE['site.json']!, 1).value as Obj),
    styles: { textRange: { min: 15, max: 20 } },
  })
  const l = await load(page([]), { 'site.json': site })
  const built = l.problems.filter(p => /built-in/.test(p.message))
  assert.ok(built.length, l.problems.map(formatLocated).join('\n'))
  for (const p of built)
    assert.deepEqual(
      [p.path, p.line],
      ['styles.textRange', lineOf(site, '"textRange"')],
    )
})
