// Every problem of a site in one run, each once, and nothing that is wrong only because of another.
import { strict as assert } from 'node:assert'
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { plan } from '@culmjs/core/ops'
import { BLANK_SITE } from '../../src/cli/blank.ts'
import { formatLocated } from '../../src/cli/print.ts'
import { everyProblem } from '../../src/build/bundle.ts'
import { parseFile } from '../../src/folder/jsonc.ts'
import { openProject } from '../../src/folder/project.ts'
import { allProblems } from '../../../core/src/validate/all.ts'
import { validateSite } from '@culmjs/core'

type Obj = Record<string, unknown>
const text = (id: string, o: Obj = {}) => ({
  id,
  kind: 'text',
  props: { runs: [{ text: 'x' }] },
  ...o,
})
const page = (id: string, slug: string, children: unknown[]) => ({
  id,
  title: 'T',
  slug,
  root: { id: `${id}root`, kind: 'column', children },
})
const site = (o: Obj = {}) => ({
  ...(parseFile(BLANK_SITE['site.json']!, 1).value as Obj),
  ...o,
})

/** A project on disk: an object is written as JSON, a text as it is. */
async function open(files: Record<string, unknown>) {
  const dir = await mkdtemp(join(tmpdir(), 'culm-all-'))
  for (const [f, v] of Object.entries({ ...BLANK_SITE, ...files })) {
    await mkdir(dirname(join(dir, f)), { recursive: true })
    await writeFile(
      join(dir, f),
      typeof v === 'string' ? v : JSON.stringify(v, null, 1),
    )
  }
  return openProject(dir, { cache: false })
}
const said = async (files: Record<string, unknown>) =>
  (await everyProblem(await open(files))).map(formatLocated)
/** As many lines as patterns, each in its place. */
const each = (lines: string[], patterns: RegExp[]) => {
  assert.equal(lines.length, patterns.length, lines.join('\n'))
  for (const [i, p] of patterns.entries()) assert.match(lines[i]!, p)
}
const BAD_COLOUR = { style: { base: { color: 'nope' } } }

test('faults of different stages are told in one run, by file and line', async () => {
  each(
    await said({
      'site.json': site({
        pages: ['home.json', 'two.json'],
        // the font is not in the folder, which only a build finds
        fonts: ['sys:sans', 'up:gone'],
      }),
      'pages/two.json': page('two', 'no slash', [text('c', BAD_COLOUR)]),
      'pages/home.json': page('home', '/', [
        text('a', { stuff: 1 }),
        { id: 'b', kind: 'txet' },
        text('d', BAD_COLOUR),
      ]),
    }),
    [
      /pages\/home\.json.*stuff/,
      /pages\/home\.json.*"txet"/,
      /pages\/home\.json.*base\.color/,
      /pages\/two\.json.*(slug|address)/i,
      /pages\/two\.json.*base\.color/,
      /site\.json.*up:gone/,
    ],
  )
})

test('what a refused value leads to is not told', async () => {
  each(
    await said({
      'data/news.json': {
        fields: { title: 'text' },
        rows: [{ title: 'One' }],
      },
      'pages/home.json': page('home', '/', [
        {
          id: 'l',
          kind: 'list',
          repeat: { source: 'nwes' },
          children: [
            {
              id: 'row',
              kind: 'box',
              children: [
                text('r', {
                  props: { runs: [{ from: 'item', field: 'title' }] },
                }),
              ],
            },
          ],
        },
      ]),
    }),
    [/"nwes" is not registered/],
  )
})

test('a file with a syntax error is one problem, and the others are still read', async () => {
  const link = {
    id: 'go',
    kind: 'button',
    props: { label: 'Go', link: { page: 'two' } },
  }
  each(
    await said({
      'site.json': site({ pages: ['home.json', 'two.json'] }),
      'pages/two.json': '{ "id": "two", "slug": "/two" "root": {} }',
      'pieces/card.json': '{ "id": "card", "root": { "kind": }',
      'pages/home.json': page('home', '/', [
        link,
        { id: 'u', use: '../pieces/card.json' },
        text('a', BAD_COLOUR),
      ]),
    }),
    [
      /pages\/home\.json.*base\.color/,
      /pages\/two\.json.*Invalid JSON/,
      /pieces\/card\.json.*Invalid JSON/,
    ],
  )
  // these two hold what the rest is checked against
  for (const f of ['site.json', 'culm.json'])
    each(await said({ [f]: '{ "a" 1 }' }), [/Invalid JSON/])
})

test('a data file with a syntax error is one problem, and the list that reads it none', async () => {
  each(
    await said({
      'data/news.json': '{ "fields": { "title" } }',
      'pages/home.json': page('home', '/', [
        {
          id: 'l',
          kind: 'list',
          repeat: { source: 'news' },
          children: [{ id: 'row', kind: 'box', children: [text('r')] }],
        },
        text('a', BAD_COLOUR),
      ]),
    }),
    [/data\/news\.json.*Invalid JSON/, /base\.color/],
  )
})

test('a block that cannot be read is an empty box, and a use keeps its good settings', async () => {
  const lines = await said({
    'pieces/card.json': {
      id: 'card',
      settings: [
        { key: 'words', label: 'W', type: 'text', part: 't', field: 'text' },
      ],
      root: { id: 'cr', kind: 'column', children: [text('t')] },
    },
    'pages/home.json': page('home', '/', [
      { id: 'n', children: [text('lost')] },
      { id: 'u', use: '../pieces/card.json', wrods: 'x', words: { a: 1 } },
      text('a', BAD_COLOUR),
    ]),
  })
  each(lines, [/needs a "kind"/, /no setting "wrods"/, /words/, /base\.color/])
})

test('a site that did not load gives no document, whatever was found in the rest', async () => {
  const p = await open({
    'pages/home.json': page('home', '/', [{ id: 'n' }]),
  })
  assert.equal(p.loaded.doc, undefined)
  assert.equal(p.loaded.problems.length, 1)
})

test('a refused change tells every problem it makes, each at its operation', async () => {
  const { loaded, registry } = await open({
    'pages/home.json': page('home', '/', [
      text('a'),
      {
        id: 'f',
        kind: 'form',
        props: {},
        children: ['email', 'message'].map(id => ({
          id,
          kind: 'field',
          props: { label: id, name: id },
        })),
      },
      { id: 'b', kind: 'button', props: { label: 'B' } },
    ]),
  })
  assert.deepEqual(loaded.problems.map(formatLocated), [])
  const r = plan(loaded.doc!, registry, {
    actor: 'agent',
    key: 'k',
    summary: 's',
    baseRevision: 0,
    ops: [
      {
        op: 'setProps',
        tree: { page: 'home' },
        id: 'a',
        props: { level: 'h9' },
      },
      {
        op: 'setProps',
        tree: { page: 'home' },
        id: 'message',
        props: { post: 'email' },
      },
    ],
  } as never)
  assert.ok(!r.ok)
  assert.deepEqual(
    r.problems.map(p => [p.nodeId, p.op]),
    [
      ['a', 0],
      ['message', 1],
    ],
  )
})

test('a document that is no document is told at least what one run tells', async () => {
  const { loaded, registry } = await open({
    'pages/home.json': page('home', '/', [text('a')]),
  })
  const broken: ((d: Obj) => unknown)[] = [
    d => (d.look = null),
    d => delete d.look,
    d => (d.header = null),
    d => (d.pages = [null]),
    d => ((d.header as Obj).children = 5),
    d => ((d.pages as { root: Obj }[])[0]!.root.children = 'x'),
  ]
  for (const f of broken) {
    const d = structuredClone(loaded.doc!)
    f(d as unknown as Obj)
    const first = validateSite(d, registry)
    assert.ok(first.length, String(f))
    const said = allProblems(d, registry).problems.map(p => p.message)
    for (const p of first)
      assert.ok(said.includes(p.message), `${f}: ${p.message}`)
  }
})
