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
import { createRegistry, validateSite } from '@culmjs/core'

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

/** A sound site of blocks that lean on each other. */
const leaning = () => {
  const piece = (id: string, props: Obj) => ({
    id,
    root: field('f', props),
  })
  const tab = (id: string) => ({
    id: `t${id}`,
    kind: 'button',
    props: { label: id, tabs: 'tab' },
    on: [{ on: 'click', do: { set: 'day', to: id } }],
  })
  return {
    'site.json': site({
      backends: [{ name: 'api', url: 'https://api.example.org' }],
      liveSources: [
        { name: 'book', backend: 'api', path: '/book', method: 'POST' },
      ],
    }),
    'pieces/pick.json': piece('pick', {
      input: 'select',
      options: [{ label: 'A', value: 'a' }],
    }),
    'pieces/words.json': piece('words', {}),
    'pages/home.json': page('home', '/', [
      {
        id: 'open',
        kind: 'button',
        props: { label: 'Open', command: 'toggle-popover', opens: 'pop' },
        style: { expanded: { opacity: 0.5 } },
      },
      {
        id: 'pop',
        kind: 'column',
        props: { layer: 'popover-auto' },
        style: { base: { anchor: { side: 'bottom' } } },
        children: [text('p')],
      },
      {
        id: 'days',
        kind: 'column',
        state: [{ name: 'day', values: ['mon', 'tue'], initial: 'mon' }],
        children: [
          {
            id: 'list',
            kind: 'row',
            props: { tabs: 'list' },
            children: [tab('mon'), tab('tue')],
          },
          ...['mon', 'tue'].map(d => ({
            id: `p${d}`,
            kind: 'column',
            props: { tabs: 'panel' },
            style: {
              base: {
                hidden: true,
                opacity: 0,
                transition: {
                  what: 'all',
                  ms: 200,
                  ease: 'smooth',
                  opening: true,
                },
              },
              when: [
                { state: 'day', is: d, decl: { hidden: false, opacity: 1 } },
              ],
            },
            children: [text(`w${d}`)],
          })),
        ],
      },
      {
        id: 'form',
        kind: 'form',
        live: {
          source: 'book',
          load: 'submit',
          send: { who: { field: 'who' }, room: { field: 'room' } },
        },
        children: [
          field('who', { key: 'who', name: 'name' }),
          {
            id: 'room',
            use: '../pieces/pick.json',
            overrides: { f: { props: { key: 'room' } } },
          },
        ],
      },
      {
        id: 'post',
        kind: 'form',
        children: [
          field('mail', { name: 'email' }),
          { id: 'wrap', kind: 'column', children: [field('note', {})] },
          {
            ...field('kind', {
              input: 'select',
              options: [{ label: 'A', value: 'a' }],
              icon: 'chevron-down',
            }),
            style: { base: { appearance: 'none' } },
          },
        ],
      },
      text('huge', {
        props: { level: 'h1', runs: [{ text: 'x' }] },
        style: { base: { size: 130 } },
      }),
    ]),
  }
}

const YES_NO = ['yes', 'no'].map(v => ({ label: v, value: v }))
const field = (id: string, props: Obj) => ({
  id,
  kind: 'field',
  props: { label: id, ...props },
})

/** The page of that site once more, as a copied file: another id and address, and every other id as it was. */
const copied = (n = 1) => {
  const files = leaning()
  const home = files['pages/home.json']
  home.root.children.push(
    {
      id: 'ask',
      kind: 'form',
      state: [
        {
          name: 'pitch',
          values: ['none', 'yes', 'no'],
          initial: 'none',
          follows: 'tent',
        },
      ],
      children: [
        field('tent', { input: 'radio', options: YES_NO }),
        {
          id: 'which',
          kind: 'column',
          props: { labelledBy: 'title' },
          children: [text('title')],
        },
      ],
    } as never,
    {
      id: 'jump',
      kind: 'text',
      props: { runs: [{ text: 'x', link: { url: '#title' } }] },
    } as never,
    {
      id: 'scene',
      kind: 'column',
      motion: {
        trigger: 'enter-view',
        steps: [
          {
            target: { id: 'actor' },
            from: { opacity: 0 },
            to: { opacity: 1 },
            durationMs: 200,
          },
        ],
      },
      children: [text('actor')],
    } as never,
    {
      id: 'copy',
      kind: 'button',
      props: { label: 'Copy' },
      on: [{ on: 'click', do: { copy: 'actor' } }],
    } as never,
  )
  const more = Array.from({ length: n }, (_, i) => `two${i}`)
  return {
    ...files,
    'site.json': {
      ...files['site.json'],
      pages: ['home', ...more].map(p => `${p}.json`),
    },
    ...Object.fromEntries(
      more.map(p => [
        `pages/${p}.json`,
        {
          ...home,
          id: p,
          slug: `/${p}`,
          root: { ...home.root, id: `${p}root` },
        },
      ]),
    ),
  }
}
const idsIn = (n: unknown): string[] => {
  const { id, children = [] } = n as { id: string; children?: unknown[] }
  return [id, ...children.flatMap(idsIn)]
}

/** Each fault put into that site alone, and the one block and place it is told at. */
const ONE: [string, (n: Obj) => void, string][] = [
  ['open', n => ((n.props as Obj).opens = 'gone'), 'props.opens'],
  ['open', n => ((n.props as Obj).opens = 5), 'props.opens'],
  ['open', n => ((n.props as Obj).command = 'explode'), 'props.command'],
  ['tmon', n => ((n.props as Obj).layer = 'balloon'), 'props.layer'],
  ['days', n => (n.state = 5), 'state'],
  ['days', n => ((n.state as Obj[])[0]!.name = 'Bad name'), 'state'],
  ['form', n => ((n.live as Obj).source = 'gone'), 'live.source'],
  ['form', n => (n.live = 5), 'live'],
  ['who', n => (n.kind = 'feild'), 'kind'],
  ['who', n => ((n.props as Obj).layer = 'balloon'), 'props.layer'],
  ['who', n => ((n.props as Obj).name = 5), 'props.name'],
  ['mail', n => ((n.props as Obj).name = 5), 'props.name'],
  ['form', n => (n.children = 'x'), 'children'],
  ['post', n => (n.slot = { wobble: 1 }), 'slot'],
  ['huge', n => ((n.props as Obj).level = 'h9'), 'props.level'],
  // the style goes whole with a colour that is not there, and an icon of the field asks for a key of it
  [
    'kind',
    n => ((n.style as Record<string, Obj>).base!.color = { style: 'no-such' }),
    'style.base',
  ],
  // `f` is the block of two pieces: the fault is in the second
  ['f', n => ((n.props as Obj).layer = 'balloon'), 'props.layer'],
]
test('one fault is told once, without what it leads to', async () => {
  const { loaded, registry } = await open(leaning())
  assert.deepEqual(loaded.problems.map(formatLocated), [])
  for (const [id, fault, path] of ONE) {
    const d = structuredClone(loaded.doc!)
    let hit: Obj | undefined
    const look = (n: Obj) => {
      if (n.id === id) hit = n
      for (const c of (n.children ?? []) as Obj[]) look(c)
    }
    for (const x of [...d.pages, ...d.components]) look(x.root as never)
    fault(hit!)
    assert.deepEqual(
      allProblems(d, registry).problems.map(p => [p.nodeId, p.path]),
      [[id, path]],
      String(fault),
    )
  }
})

test('a page copied with its ids has one line for each id, and none of an id nobody wrote', async () => {
  const ids = idsIn(copied()['pages/home.json'].root).slice(1)
  assert.ok(ids.length > 20, String(ids.length))
  for (const n of [1, 3]) {
    const lines = await said(copied(n))
    assert.deepEqual(
      lines.map(l =>
        /^pages\/(\w+)\.json.* id "(\w+)" is already used/.exec(l)?.slice(1),
      ),
      Array.from({ length: n }, (_, i) =>
        ids.map(id => [`two${i}`, id]),
      ).flat(),
      lines.join('\n'),
    )
  }
})

test('another fault of a block with an id used twice is told once, at the id it has', async () => {
  each(
    await said({
      'site.json': site({ pages: ['home.json', 'two.json'] }),
      'pages/home.json': page('home', '/', [text('a', BAD_COLOUR), text('b')]),
      'pages/two.json': page('two', '/two', [
        text('a', { stuff: 1, ...BAD_COLOUR }),
        {
          id: 'b',
          kind: 'column',
          state: [
            { name: 's', values: 'on-off', initial: 'off', follows: 'a' },
          ],
          children: [],
        },
      ]),
    }),
    [
      /pages\/home\.json:\d+.*base\.color/,
      /pages\/two\.json:\d+.* id "a" is already used/,
      /pages\/two\.json:\d+.* stuff/,
      /pages\/two\.json:\d+.*base\.color/,
      /pages\/two\.json:\d+.* id "b" is already used/,
      /pages\/two\.json:\d+.*follows "a"/,
    ],
  )
})

test('an id used twice keeps what names it, in a page, a piece and beside a name like the ones put in its place', async () => {
  const opens = (i: string) => [
    {
      id: `b${i}`,
      kind: 'button',
      props: { label: 'x', opens: 'zz0', command: 'show-popover' },
    },
    {
      id: 'zz0',
      kind: 'column',
      props: { layer: 'popover-auto' },
      children: [],
    },
  ]
  const use = (id: string, piece: string) => ({
    id,
    use: `../pieces/${piece}.json`,
    overrides: { f: { props: { label: 'y' } } },
  })
  const box = (...children: unknown[]) => ({ id: 'r', kind: 'form', children })
  each(
    await said({
      'site.json': site({ pages: ['home.json', 'two.json'] }),
      'pieces/a.json': {
        id: 'a',
        root: box(
          field('f', {}),
          field('g', {}),
          field('g', {}),
          field('f', {}),
        ),
      },
      'pieces/b.json': { id: 'b', root: box(field('f', {}), field('g', {})) },
      'pages/home.json': page('home', '/', [
        ...opens('1'),
        text('zz1'),
        use('u1', 'a'),
        use('u2', 'b'),
      ]),
      'pages/two.json': page('two', '/two', [
        ...opens('2'),
        text('dup'),
        text('dup'),
        text('dup'),
        use('u1', 'a'),
        use('u2', 'b'),
        text('late', BAD_COLOUR),
      ]),
    }),
    [
      /pages\/two\.json:\d+.* id "zz0" is already used/,
      /pages\/two\.json:\d+.* id "dup" is already used/,
      /pages\/two\.json:\d+.* id "dup" is already used/,
      /pages\/two\.json:\d+.* id "u1" is already used/,
      /pages\/two\.json:\d+.* id "u2" is already used/,
      /pages\/two\.json:\d+.*base\.color/,
      /pieces\/a\.json:\d+.* id "g" is already used/,
      /pieces\/a\.json:\d+.* id "f" is already used/,
    ],
  )
})

test('a part of the site that is refused whole is told alone, whatever uses it', async () => {
  const colors = [
    { id: 'reed', name: 'Reed', value: '#225533' },
    { id: 'clay', name: 'Clay', value: '#aa5533' },
  ]
  const { loaded, registry } = await open({
    ...leaning(),
    'site.json': site({
      backends: [{ name: 'api', url: 'https://api.example.org' }],
      liveSources: [
        { name: 'book', backend: 'api', path: '/book', method: 'POST' },
      ],
      pages: ['home.json', 'two.json'],
      values: [{ name: 'busy', type: 'text', initial: 'no', keep: 'view' }],
      styles: {
        colors,
        text: [{ id: 'big', name: 'Big', decl: { color: { style: 'reed' } } }],
        space: { xs: 4, s: 8, m: 12, l: 20, xl: 32, '2xl': 48 },
        shadows: [],
      },
    }),
    'pages/two.json': page('two', '/two', [
      text('styled', {
        props: { textStyle: 'big', runs: [{ text: 'x' }] },
        style: {
          base: { color: { style: 'reed' } },
          when: [
            {
              state: 'site.busy',
              is: 'no',
              decl: { color: { style: 'clay' } },
            },
          ],
        },
      }),
      {
        id: 'mark',
        kind: 'shape',
        props: {
          geometry: { type: 'scene', view: [100, 100] },
          marks: [
            {
              line: [0, 0, 20, 20],
              stroke: { color: { style: 'reed' }, width: 2 },
            },
          ],
        },
      },
    ]),
  })
  assert.deepEqual(loaded.problems.map(formatLocated), [])
  const more = Array.from({ length: 31 }, (_, i) => ({
    ...colors[0],
    id: `c${i}`,
  }))
  type Site = Record<string, Obj>
  const faults: [string, (d: Site) => unknown][] = [
    ['styles', d => (d.styles!.colors = [...more, ...colors])],
    ['styles', d => (d.styles!.colors = 5)],
    ['styles', d => delete d.styles!.colors],
    ['styles', d => (d.styles!.text = {})],
    ['styles', d => (d.styles!.shadows = 'x')],
    ['styles', d => (d.styles!.space = 1)],
    ['styles', d => (d.styles!.wobble = 1)],
    ['styles', d => (d.styles = 5 as never)],
    ['look', d => (d.look = 5 as never)],
    ['look', d => delete d.look!.headingFont],
    ['fonts', d => (d.fonts = 'x' as never)],
    ['values', d => (d.values = {})],
    ['liveSources', d => (d.liveSources = {})],
    ['backends', d => (d.backends = {})],
    ['components', d => (d.components = {})],
  ]
  for (const [path, fault] of faults) {
    const d = structuredClone(loaded.doc!)
    fault(d as never)
    const { problems, sound } = allProblems(d, registry)
    assert.deepEqual(
      problems.map(p => p.path?.split('.')[0]),
      [path],
      `${String(fault)}\n${problems.map(p => p.message).join('\n')}`,
    )
    assert.ok(sound, String(fault))
  }
  // a name that was never there is a fault of its own
  const d = structuredClone(loaded.doc!)
  ;(d.styles as unknown as Obj).colors = [...more, ...colors]
  d.pages[1]!.root.children![0]!.style!.base = {
    color: { style: 'moss' },
  } as never
  assert.deepEqual(
    allProblems(d, registry).problems.map(p => [p.nodeId, p.path]),
    [
      [undefined, 'styles'],
      ['styled', 'style.base'],
    ],
  )
})

test('the rest of a motion is not told of beside its refused effect', async () => {
  const { loaded } = await open({
    'site.json': site(),
    'pages/home.json': page('home', '/', [
      { id: 'hero', kind: 'column', children: [text('title')] },
    ]),
  })
  const registry = createRegistry({ gpu: { enabled: true } })
  const mist = {
    name: 'mist',
    source: 'vec4 shade(vec2 uv){return vec4(u_set_speed);}',
    settings: { speed: { type: 'number', min: 0, max: 1, default: 0.5 } },
  }
  const told = (customEffects: unknown, more: Obj = {}) => {
    const d = structuredClone(loaded.doc!)
    d.customEffects = customEffects as never
    d.pages[0]!.root.children![0]!.motion = {
      trigger: 'enter-view',
      gpu: 'mist',
      settings: { speed: 1 },
      ...more,
    } as never
    return allProblems(d, registry).problems.map(p => p.path)
  }
  assert.deepEqual(told([mist]), [])
  // the effects are refused whole, or the name is no effect of the site
  assert.deepEqual(told(5), ['customEffects'])
  assert.deepEqual(told([mist], { gpu: 'fog' }), ['motion.gpu'])
  // with its effect sound, a setting is a fault of its own
  assert.deepEqual(told([mist], { settings: { speed: 9 } }), [
    'motion.settings.speed',
  ])
})
