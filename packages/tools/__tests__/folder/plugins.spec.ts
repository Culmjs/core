import test from 'node:test'
import assert from 'node:assert/strict'
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  realpathSync,
  renameSync,
  symlinkSync,
  writeFileSync,
  rmSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { agentsMayTurnToolsOn, loadPlugins } from '../../src/folder/plugins.ts'
import { openProject } from '../../src/folder/project.ts'
import { pluginLines } from '../../src/cli/print.ts'
import { API_VERSION, applySetting, insertBlock } from '@culmjs/core'
import { LOOK } from '../../src/cli/blank.ts'

const fixtureEsm = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../fixtures/plugin-esm-pkg',
)
const fixture = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../fixtures/plugin-pkg',
)

// A temp project with plugin-pkg linked into its node_modules and any extra packages written there.
function project(extra: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'culm-plugins-'))
  mkdirSync(join(dir, 'node_modules'))
  symlinkSync(fixture, join(dir, 'node_modules/plugin-pkg'), 'dir')
  symlinkSync(fixtureEsm, join(dir, 'node_modules/plugin-esm-pkg'), 'dir')
  for (const [name, code] of Object.entries(extra)) {
    mkdirSync(join(dir, 'node_modules', name))
    writeFileSync(
      join(dir, 'node_modules', name, 'package.json'),
      `{"name":"${name}","type":"module","main":"index.js"}`,
    )
    writeFileSync(join(dir, 'node_modules', name, 'index.js'), code)
  }
  return dir
}
const files = (o: Record<string, string>) => new Map(Object.entries(o))
const block = {
  id: 'note',
  version: 1,
  name: 'Note',
  category: 'content',
  looks: [
    {
      id: 'a',
      name: 'A',
      tree: {
        id: 'r',
        kind: 'box',
        name: 'Box',
        slot: {},
      },
    },
  ],
  settings: [],
}

test('a package named in culm.json is imported from the project and its default export registered', async () => {
  const dir = project()
  try {
    const r = await loadPlugins(
      dir,
      files({ 'culm.json': '{ "plugins": ["plugin-pkg"] }' }),
    )
    assert.deepEqual(r.problems, [])
    assert.deepEqual(r.config, { plugins: ['plugin-pkg'], out: 'dist' })
    assert.ok(r.registry.plugins().some(p => p.name === 'plugin-pkg'))
  } finally {
    rmSync(dir, { recursive: true })
  }
})

test('blocks/*.json and data/*.json fields become the plug-in "local"; registry.plugins() lists it', async () => {
  const r = await loadPlugins(
    '/nowhere',
    files({
      'culm.json': '{}',
      'blocks/note.json': JSON.stringify(block),
      'data/menu.json':
        '{ "fields": { "name": "text" }, "rows": [{ "name": "Bread" }] }',
    }),
  )
  assert.deepEqual(r.problems, [])
  assert.deepEqual(r.registry.plugins(), [{ name: 'local', version: 1 }])
  assert.equal(r.registry.block('note')?.name, 'Note')
  assert.deepEqual(r.registry.source('menu')?.sample, [{ name: 'Bread' }])
})

test('a block file that names a function (onInsert, or a setting with fn) is refused with file and line', async () => {
  const r = await loadPlugins(
    '/nowhere',
    files({
      'culm.json': '{}',
      'blocks/a.json': '{\n  "id": "a",\n  // keep\n  "onInsert": "x"\n}',
      'blocks/b.json': `{ "id": "b",\n "settings": [\n {\n "fn": "f" } ] }`,
    }),
  )
  const fns = r.problems.filter(p => p.code === 'POLICY_VIOLATION')
  assert.equal(fns.length, 2)
  assert.deepEqual(
    fns.map(p => [p.file, p.line]),
    [
      ['blocks/a.json', 4],
      ['blocks/b.json', 4],
    ],
  )
  assert.equal(r.registry.block('a'), undefined)
})

test('a culm.json that still lists @culmjs/starter gives one "is not installed" problem', async () => {
  const dir = project()
  try {
    const r = await loadPlugins(
      dir,
      files({ 'culm.json': '{ "plugins": ["@culmjs/starter"] }' }),
    )
    assert.equal(r.problems.length, 1)
    assert.match(r.problems[0]!.message, /is not installed/)
  } finally {
    rmSync(dir, { recursive: true })
  }
})

test('a package that cannot be imported is a problem at the line of its name in culm.json', async () => {
  const dir = project()
  try {
    const r = await loadPlugins(
      dir,
      files({
        'culm.json': '{\n "plugins": [\n "plugin-pkg",\n "nope-pkg"\n ]\n}',
      }),
    )
    assert.equal(r.problems.length, 1)
    assert.equal(r.problems[0]!.file, 'culm.json')
    assert.equal(r.problems[0]!.line, 4)
    assert.ok(r.registry.plugins().some(p => p.name === 'plugin-pkg'))
  } finally {
    rmSync(dir, { recursive: true })
  }
})

test('a package whose default export is not a plug-in is a problem, and nothing of it is registered', async () => {
  const dir = project({
    notplug: 'export default { name: "x" }',
    throws: `export default { name: "t", version: 1, api: [${API_VERSION}], runs: [], trust: "declarative", blocks: [{ id: "dup" }, { id: "dup" }] }`,
  })
  try {
    const r = await loadPlugins(
      dir,
      files({ 'culm.json': '{ "plugins": ["notplug", "throws"] }' }),
    )
    assert.equal(r.problems.length, 2)
    assert.deepEqual(
      r.problems.map(p => p.line),
      [1, 1],
    )
    assert.deepEqual(r.registry.plugins(), [{ name: 'local', version: 1 }])
    assert.equal(r.registry.block('dup'), undefined)
  } finally {
    rmSync(dir, { recursive: true })
  }
})

test('a plug-in built for API version 1 is refused, and the reason says what it declared', async () => {
  const dir = project({
    old: 'export default { name: "o", version: 1, api: [1], runs: [], trust: "declarative" }',
  })
  try {
    const r = await loadPlugins(
      dir,
      files({ 'culm.json': '{ "plugins": ["old"] }' }),
    )
    assert.deepEqual(
      r.problems.map(p => [p.code, p.message]),
      [
        [
          'INVALID_DOCUMENT',
          'Plug-in "old" was refused: Plug-in refused: Plug-in was not built for API version 2; it declares [1].',
        ],
      ],
    )
  } finally {
    rmSync(dir, { recursive: true })
  }
})

test('a package whose import throws is a problem at its line', async () => {
  const dir = project({ boom: 'throw new Error("boom")' })
  try {
    const r = await loadPlugins(
      dir,
      files({ 'culm.json': '{ "plugins": ["boom"] }' }),
    )
    assert.equal(r.problems.length, 1)
    assert.match(r.problems[0]!.message, /boom/)
    assert.equal(r.problems[0]!.line, 1)
  } finally {
    rmSync(dir, { recursive: true })
  }
})

test('only bare package names load; a path or an absolute path is a problem at its line', async () => {
  const dir = project()
  try {
    writeFileSync(
      join(dir, 'outside.js'),
      'globalThis.__ran = true; export default {}',
    )
    const r = await loadPlugins(
      dir,
      files({
        'culm.json':
          '{\n "plugins": [\n "../outside.js",\n "' +
          join(dir, 'outside.js') +
          '",\n "./outside.js"\n ]\n}',
      }),
    )
    assert.deepEqual(
      r.problems.map(p => p.line),
      [3, 4, 5],
    )
    assert.equal((globalThis as { __ran?: boolean }).__ran, undefined)
  } finally {
    rmSync(dir, { recursive: true })
  }
})

test('a package is looked up in the project only, never in a parent folder', async () => {
  const dir = project()
  try {
    mkdirSync(join(dir, 'sub'))
    const r = await loadPlugins(
      join(dir, 'sub'),
      files({ 'culm.json': '{ "plugins": ["plugin-pkg"] }' }),
    )
    assert.equal(r.problems.length, 1)
    assert.match(r.problems[0]!.message, /not installed in node_modules/)
  } finally {
    rmSync(dir, { recursive: true })
  }
})

test('a package with an import-only exports map loads', async () => {
  const dir = project()
  try {
    const r = await loadPlugins(
      dir,
      files({ 'culm.json': '{ "plugins": ["plugin-esm-pkg"] }' }),
    )
    assert.deepEqual(r.problems, [])
    assert.ok(r.registry.plugins().some(p => p.name === 'plugin-esm-pkg'))
  } finally {
    rmSync(dir, { recursive: true })
  }
})

test('a package with no usable entry is a problem', async () => {
  const dir = project()
  try {
    mkdirSync(join(dir, 'node_modules/noentry'))
    writeFileSync(
      join(dir, 'node_modules/noentry/package.json'),
      '{ "exports": { "require": "./x.cjs" } }',
    )
    const r = await loadPlugins(
      dir,
      files({ 'culm.json': '{ "plugins": ["noentry"] }' }),
    )
    assert.match(r.problems[0]!.message, /no entry for import/)
  } finally {
    rmSync(dir, { recursive: true })
  }
})

test('block files are checked: shape, tree, duplicates; a bad file is skipped alone', async () => {
  const bad = (o: object) => JSON.stringify({ ...block, ...o })
  const r = await loadPlugins(
    '/nowhere',
    files({
      'culm.json': '{}',
      'blocks/a-noid.json': '{\n "name": "noid"\n}',
      'blocks/b-looks.json': bad({ id: 'looks', looks: 'bad' }),
      'blocks/c-kind.json': bad({
        id: 'kind',
        looks: [
          {
            id: 'a',
            name: 'A',
            tree: { id: 'r', kind: 'nonsense', name: 'X', slot: {} },
          },
        ],
      }),
      'blocks/d-one.json': bad({ id: 'same' }),
      'blocks/e-two.json': bad({ id: 'same' }),
      'blocks/f-good.json': bad({ id: 'good' }),
    }),
  )
  const by = (f: string) => r.problems.filter(p => p.file === f)
  assert.ok(
    by('blocks/a-noid.json').length >= 1 &&
      by('blocks/a-noid.json').every(p => p.line !== undefined || p.message),
  )
  assert.equal(by('blocks/b-looks.json')[0]!.line, 1)
  assert.equal(by('blocks/c-kind.json')[0]!.code, 'UNKNOWN_KIND')
  assert.equal(by('blocks/e-two.json').length, 1)
  assert.match(by('blocks/e-two.json')[0]!.message, /d-one\.json/)
  assert.deepEqual(
    r.registry
      .blocks()
      .map(b => b.id)
      .sort(),
    ['good', 'same'],
  )
})

test('data files are checked: unknown field types; rows are left to the loader', async () => {
  const r = await loadPlugins(
    '/nowhere',
    files({
      'culm.json': '{}',
      'data/a.json': '{ "fields": { "n": "text" }, "rows": [{ "n": 1 }] }',
      'data/b.json': '{\n "fields": {\n "n": "texte" }\n}',
      'data/c.json': '{ "fields": { "n": "text" }, "rows": [{ "n": "ok" }] }',
    }),
  )
  assert.deepEqual(
    r.problems.map(p => p.file),
    ['data/b.json'],
  )
  assert.equal(r.problems[0]!.line, 3)
  // a source with bad rows is still declared, without them
  assert.deepEqual(
    r.registry.sources().map(s => [s.name, s.sample.length]),
    [
      ['a', 0],
      ['c', 1],
    ],
  )
})

test('a file with several syntax errors is one problem', async () => {
  const r = await loadPlugins(
    '/nowhere',
    files({
      'culm.json': '{ "plugins": [ , , ] , }}}',
      'data/a.json': '{ "fields": ] ] ] }',
    }),
  )
  assert.deepEqual(r.problems.map(p => p.file).sort(), [
    'culm.json',
    'data/a.json',
  ])
})

test('out naming a source folder is refused', async () => {
  for (const out of ['blocks', 'data/x', 'node_modules', '.culm', 'pages']) {
    const r = await loadPlugins(
      '/proj',
      files({ 'culm.json': JSON.stringify({ out }) }),
    )
    assert.equal(r.problems.length, 1, out)
  }
})

test('out outside the project ("../x", an absolute path) is refused', async () => {
  for (const out of ['../x', '/tmp/x', '.', 'a/../../x']) {
    const r = await loadPlugins(
      '/proj',
      files({ 'culm.json': JSON.stringify({ out }) }),
    )
    assert.equal(r.problems.length, 1, out)
    assert.equal(r.problems[0]!.file, 'culm.json')
    assert.equal(r.config.out, 'dist')
  }
  const ok = await loadPlugins(
    '/proj',
    files({ 'culm.json': '{ "out": "build/site" }' }),
  )
  assert.equal(ok.config.out, 'build/site')
  assert.deepEqual(ok.problems, [])
})

test('a missing culm.json is one problem naming the file', async () => {
  const r = await loadPlugins('/proj', files({}))
  assert.equal(r.problems.length, 1)
  assert.equal(r.problems[0]!.file, 'culm.json')
})

test('a block or data file with a JSON syntax error is skipped, not registered', async () => {
  const r = await loadPlugins(
    '/nowhere',
    files({
      'culm.json': '{}',
      // a trailing garbage token: the parser still recovers the whole object
      'blocks/note.json': JSON.stringify(block).slice(0, -1) + ', }}',
      'data/menu.json':
        '{ "fields": { "name": "text" }, "rows": [{ "name": "Bread" }] ]',
    }),
  )
  assert.ok(r.problems.some(p => p.file === 'blocks/note.json'))
  assert.ok(r.problems.some(p => p.file === 'data/menu.json'))
  assert.equal(r.registry.block('note'), undefined)
  assert.equal(r.registry.source('menu'), undefined)
})

test('"." and ".." are refused as a part of a scoped package name', async () => {
  const r = await loadPlugins(
    '/nowhere',
    files({ 'culm.json': '{ "plugins": ["@scope/..", "@scope/.", "@../x"] }' }),
  )
  assert.equal(r.problems.length, 3)
  for (const p of r.problems) assert.match(p.message, /not a package name/)
})

for (const [name, setting, line] of [
  ['null', 'null', 'settings'],
  ['a number', '1', 'settings'],
  ['no key', '{ "label": "L", "type": "text", "actions": [] }', 'key'],
  [
    'an unknown type',
    '{ "key": "k", "label": "L", "type": "fancy", "actions": [] }',
    'type',
  ],
  [
    'a select with no options',
    '{ "key": "k", "label": "L", "type": "select", "actions": [] }',
    'options',
  ],
  ['no actions', '{ "key": "k", "label": "L", "type": "text" }', 'actions'],
] as const)
  test(`a block setting of ${name} is a located problem and the file is skipped alone`, async () => {
    const r = await loadPlugins(
      '/nowhere',
      files({
        'culm.json': '{}',
        'blocks/note.json': JSON.stringify(block),
        'blocks/bad.json': `{\n"id": "bad", "version": 1, "name": "B", "category": "c",\n"looks": ${JSON.stringify(block.looks)},\n"settings": [\n${setting}\n]\n}`,
      }),
    )
    const mine = r.problems.filter(p => p.file === 'blocks/bad.json')
    assert.equal(mine.length, 1, JSON.stringify(r.problems))
    assert.equal(mine[0]!.code, 'INVALID_DOCUMENT')
    assert.equal(mine[0]!.line, 5)
    assert.match(
      mine[0]!.message,
      new RegExp(line === 'settings' ? 'setting' : line),
    )
    assert.equal(r.registry.block('bad'), undefined)
    assert.ok(r.registry.block('note'))
  })

for (const [name, action] of [
  ['null', 'null'],
  ['a set with no path', '{ "do": "set" }'],
  ['a filter with no list', '{ "do": "filter" }'],
  ['a choose with no options', '{ "do": "choose" }'],
  ['a show with no nodes', '{ "do": "show" }'],
  ['an unknown do', '{ "do": "fly" }'],
  [
    'a set path through __proto__',
    '{ "do": "set", "path": "$root.__proto__.toString" }',
  ],
  [
    'a set path through constructor.prototype',
    '{ "do": "set", "path": "title.constructor.prototype.valueOf" }',
  ],
  [
    'a set path writing identity field origin',
    '{ "do": "set", "path": "$root.origin" }',
  ],
  [
    'a set readWhen path through __proto__',
    '{ "do": "set", "path": "title.props.runs.0.text", "readWhen": { "path": "title.__proto__.x", "is": 1 } }',
  ],
  [
    'a choose write path through __proto__',
    '{ "do": "choose", "default": "a", "options": { "a": { "write": { "$root.__proto__.x": 1 } } } }',
  ],
  [
    'a choose remove path through constructor',
    '{ "do": "choose", "default": "a", "options": { "a": { "remove": ["$root.constructor.prototype.toString"] } } }',
  ],
  ['a show node named __proto__', '{ "do": "show", "nodes": ["__proto__"] }'],
  [
    'a filter list through prototype',
    '{ "do": "filter", "list": "list.prototype", "field": "k" }',
  ],
] as const)
  test(`a setting action that is ${name} is a located problem and the file is skipped alone`, async () => {
    const r = await loadPlugins(
      '/nowhere',
      files({
        'culm.json': '{}',
        'blocks/note.json': JSON.stringify(block),
        'blocks/bad.json': `{\n"id": "bad", "version": 1, "name": "B", "category": "c",\n"looks": ${JSON.stringify(block.looks)},\n"settings": [\n{ "key": "k", "label": "L", "type": "text", "actions": [${action}] }\n]\n}`,
      }),
    )
    const mine = r.problems.filter(p => p.file === 'blocks/bad.json')
    assert.equal(mine.length, 1, JSON.stringify(r.problems))
    assert.equal(mine[0]!.code, 'INVALID_DOCUMENT')
    assert.equal(mine[0]!.line, 5)
    assert.match(mine[0]!.message, /action/)
    assert.equal(r.registry.block('bad'), undefined)
    assert.ok(r.registry.block('note'))
  })

for (const [name, parts] of [
  ['text', '"icon"'],
  ['a list holding a number', '[1]'],
  ['a list holding __proto__', '["__proto__"]'],
  ['a list holding an empty name', '[""]'],
] as const)
  test(`a choose option whose parts is ${name} is refused in the words that name parts`, async () => {
    const r = await loadPlugins(
      '/nowhere',
      files({
        'culm.json': '{}',
        'blocks/bad.json': `{\n"id": "bad", "version": 1, "name": "B", "category": "c",\n"looks": ${JSON.stringify(block.looks)},\n"settings": [\n{ "key": "k", "label": "L", "type": "text", "actions": [{ "do": "choose", "default": "a", "options": { "a": { "parts": ${parts} } } }] }\n]\n}`,
      }),
    )
    assert.deepEqual(
      r.problems.map(p => [p.file, p.line, p.message]),
      [
        [
          'blocks/bad.json',
          5,
          'A setting needs an action that is a "choose" with "options" (each with "write" an object, "remove" a list of text and "parts" a list of text) and a "default".',
        ],
      ],
    )
    assert.equal(r.registry.block('bad'), undefined)
  })

test('a block file whose look lists optional parts and whose choose names them is registered, and inserts without them', async () => {
  const look = {
    id: 'a',
    name: 'A',
    optional: ['mark'],
    tree: {
      id: 'r',
      kind: 'row',
      name: 'Row',
      slot: {},
      children: [
        { id: 'lab', kind: 'text', name: 'Lab', slot: {} },
        { id: 'mark', kind: 'icon', name: 'Mark', slot: {} },
      ],
    },
  }
  const setting = {
    key: 'mark',
    label: 'Mark',
    type: 'switch',
    actions: [
      {
        do: 'choose',
        options: { true: { parts: ['mark'] }, false: { parts: [] } },
        default: 'false',
      },
    ],
  }
  const r = await loadPlugins(
    '/nowhere',
    files({
      'culm.json': '{}',
      'blocks/tag.json': JSON.stringify({
        ...block,
        id: 'tag',
        looks: [look],
        settings: [setting],
      }),
    }),
  )
  assert.deepEqual(r.problems, [])
  const t = insertBlock(r.registry, 'tag', 'a', 'x1')
  assert.ok(t.ok)
  assert.deepEqual(
    t.root.children!.map(c => c.id),
    ['x1.lab'],
  )
  const on = applySetting(r.registry, t.root, 'mark', true)
  assert.ok(on.ok)
  assert.deepEqual(
    on.root.children!.map(c => c.id),
    ['x1.lab', 'x1.mark'],
  )
})

for (const badKey of ['__proto__', 'constructor', 'prototype'])
  test(`a block setting with reserved key "${badKey}" is refused and the file is skipped alone`, async () => {
    const r = await loadPlugins(
      '/nowhere',
      files({
        'culm.json': '{}',
        'blocks/note.json': JSON.stringify(block),
        'blocks/bad.json': `{\n"id": "bad", "version": 1, "name": "B", "category": "c",\n"looks": ${JSON.stringify(block.looks)},\n"settings": [\n{ "key": "${badKey}", "label": "L", "type": "text", "actions": [] }\n]\n}`,
      }),
    )
    const mine = r.problems.filter(p => p.file === 'blocks/bad.json')
    assert.equal(mine.length, 1, JSON.stringify(r.problems))
    assert.equal(mine[0]!.code, 'INVALID_DOCUMENT')
    assert.equal(mine[0]!.line, 5)
    assert.match(mine[0]!.message, /key/)
    assert.equal(r.registry.block('bad'), undefined)
    assert.ok(r.registry.block('note'))
  })

for (const [endpoint, ok] of [
  ['http://example.com/x', false],
  ['https://example.com/x', true],
  ['http://127.0.0.1:8080/x', true],
  ['http://localhost:8080/x', true],
  ['http://[::1]:8080/x', true],
  ['http://localhost', true],
  ['http://localhost:@evil.com/x', false],
  ['http://localhost:8080@evil.com/x', false],
  ['http://127.0.0.1:x@evil.com/x', false],
  ['http://[::1]:1@evil.com/', false],
] as const)
  test(`images.endpoint ${endpoint} is ${ok ? 'accepted' : 'refused'}`, async () => {
    const r = await loadPlugins(
      '/nowhere',
      files({ 'culm.json': JSON.stringify({ images: { endpoint } }) }),
    )
    const mine = r.problems.filter(p => p.file === 'culm.json')
    if (ok) assert.equal(mine.length, 0, JSON.stringify(mine))
    else {
      assert.equal(mine.length, 1)
      assert.equal(mine[0]!.code, 'INVALID_DOCUMENT')
      assert.equal(
        mine[0]!.message,
        '"images.endpoint" must be an https:// URL (http:// only for this machine).',
      )
    }
  })

test('agentsMayTurnToolsOn: true only for text that parses and holds the literal true', () => {
  const on = '{"agents":{"mayTurnToolsOn":true}}'
  assert.equal(agentsMayTurnToolsOn(on), true)
  assert.equal(agentsMayTurnToolsOn(`// a person's\n${on}`), true)
  for (const text of [
    '',
    '{}',
    'null',
    'true',
    '[]',
    '{"agents":{}}',
    '{"agents":true}',
    '{"agents":null}',
    '{"agents":[true]}',
    '{"agents":{"mayTurnToolsOn":false}}',
    '{"agents":{"mayTurnToolsOn":"true"}}',
    '{"agents":{"mayTurnToolsOn":1}}',
    '{"mayTurnToolsOn":true}',
    '{"__proto__":{"agents":{"mayTurnToolsOn":true}}}',
    // truncated or followed by junk: the parser recovers a value, which is not trusted
    on.slice(0, -1),
    `${on} x`,
  ])
    assert.equal(agentsMayTurnToolsOn(text), false, text)
})

test('culm.json "agents": an object with an optional boolean, else a located problem', async () => {
  const dir = project()
  try {
    for (const [value, want] of [
      ['{}', { mayTurnToolsOn: false }],
      ['{"mayTurnToolsOn":false}', { mayTurnToolsOn: false }],
      ['{"mayTurnToolsOn":true}', { mayTurnToolsOn: true }],
    ] as const) {
      const r = await loadPlugins(
        dir,
        files({ 'culm.json': `{"agents":${value}}` }),
      )
      assert.deepEqual(r.problems, [], value)
      assert.deepEqual(r.config.agents, want)
    }
    for (const value of ['true', 'null', '[]', '{"mayTurnToolsOn":"yes"}']) {
      const r = await loadPlugins(
        dir,
        files({ 'culm.json': `{\n  "agents": ${value}\n}` }),
      )
      assert.equal(r.problems.length, 1, value)
      assert.equal(r.problems[0]!.file, 'culm.json')
      assert.equal(r.problems[0]!.line, 2)
      assert.equal(r.config.agents, undefined)
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

// A temp folder holding a project in `proj/`, so that "outside the project" can be a sibling of it.
function ground() {
  const base = realpathSync.native(mkdtempSync(join(tmpdir(), 'culm-trust-')))
  const dir = join(base, 'proj')
  mkdirSync(join(dir, 'node_modules'), { recursive: true })
  writeFileSync(join(dir, 'culm.json'), '{ "plugins": ["x"] }')
  return { base, dir }
}

// A plug-in package at `root` that writes `<root>.ran` when its module runs.
function pkg(root: string, version: unknown = '1.2.3') {
  mkdirSync(root, { recursive: true })
  writeFileSync(
    join(root, 'package.json'),
    JSON.stringify({ name: 'x', version, type: 'module' }),
  )
  writeFileSync(
    join(root, 'index.js'),
    `import { writeFileSync } from 'node:fs'
writeFileSync(${JSON.stringify(`${root}.ran`)}, '')
export default { name: 'x', version: 1, api: [${API_VERSION}], runs: ['load'], trust: 'declarative' }
`,
  )
}

const link = (dir: string, target: string) =>
  symlinkSync(target, join(dir, 'node_modules/x'), 'dir')

const listsX = files({ 'culm.json': '{\n "plugins": [\n  "x"\n ]\n}' })

async function refusedInside(dir: string, root: string) {
  const r = await loadPlugins(dir, listsX)
  const message = `Plug-in "x" is inside the project (${root}). A code plug-in is loaded only from node_modules. While you write it, run: culm dev --plugin ./${relative(realpathSync(dir), root)}`
  assert.deepEqual(r.problems, [
    {
      code: 'POLICY_VIOLATION',
      message,
      file: 'culm.json',
      line: 3,
      column: 3,
    },
  ])
  assert.equal(existsSync(`${root}.ran`), false)
  assert.deepEqual(r.plugins, {
    loaded: [],
    refused: [{ name: 'x', reason: message }],
  })
  assert.deepEqual(r.registry.plugins(), [{ name: 'local', version: 1 }])
}

async function loads(dir: string, root: string) {
  const r = await loadPlugins(dir, listsX)
  assert.deepEqual(r.problems, [])
  assert.deepEqual(r.plugins, {
    loaded: [{ name: 'x', npmVersion: '1.2.3', root }],
    refused: [],
  })
  assert.equal(existsSync(`${root}.ran`), true)
}

// `at` is relative to the project folder; node_modules/x is linked to it.
for (const [title, at] of [
  ['inside_refused', 'packages/x'],
  ['a nested node_modules is inside the project', 'sub/node_modules/x'],
  ['a folder whose name starts with ".." is inside the project', '..x/x'],
  ['a folder whose name starts with "node_modules"', 'node_modules-x/x'],
] as const)
  test(`${title}: ${at} is refused and not imported`, async () => {
    const { base, dir } = ground()
    try {
      pkg(join(dir, at))
      link(dir, join(dir, at))
      await refusedInside(dir, join(dir, at))
    } finally {
      rmSync(base, { recursive: true })
    }
  })

test('a link to the project folder itself is refused and not imported', async () => {
  const { base, dir } = ground()
  try {
    pkg(dir)
    link(dir, dir)
    await refusedInside(dir, dir)
  } finally {
    rmSync(base, { recursive: true })
  }
})

// "proj-x" shares a string prefix with "proj" and is not inside it.
for (const [title, at] of [
  ['outside_loads', 'outside/x'],
  ['a folder that shares a prefix with the project', 'proj-x'],
] as const)
  test(`${title}: a link to a folder outside the project loads`, async () => {
    const { base, dir } = ground()
    try {
      pkg(join(base, at))
      link(dir, join(base, at))
      await loads(dir, join(base, at))
    } finally {
      rmSync(base, { recursive: true })
    }
  })

for (const [where, check] of [
  ['proj/packages/x', refusedInside],
  ['outside/x', loads],
] as const)
  test(`linked_project_path: ${where}, with the project opened through a link to it`, async () => {
    const { base, dir } = ground()
    try {
      const root = join(base, where)
      pkg(root)
      link(dir, root)
      symlinkSync(dir, join(base, 'alias'), 'dir')
      await check(join(base, 'alias'), root)
    } finally {
      rmSync(base, { recursive: true })
    }
  })

test('installed_loads: a real folder in node_modules loads', async () => {
  const { base, dir } = ground()
  try {
    pkg(join(dir, 'node_modules/x'))
    await loads(dir, join(dir, 'node_modules/x'))
  } finally {
    rmSync(base, { recursive: true })
  }
})

test('plugin_refusal_not_cut: the end of a long reason reaches the record and the printed line', async () => {
  const { base, dir } = ground()
  try {
    const root = join(dir, 'node_modules/x')
    pkg(root)
    writeFileSync(
      join(root, 'index.js'),
      `throw new Error('a'.repeat(3000) + ' the end')`,
    )
    writeFileSync(join(dir, 'culm.json'), '{ "plugins": ["x"] }')
    const { plugins } = await openProject(dir)
    assert.ok(plugins.refused[0]!.reason.endsWith(' the end'))
    assert.ok(pluginLines(plugins)[0]!.endsWith(' the end'))
  } finally {
    rmSync(base, { recursive: true })
  }
})

test('plugin_record: name, npm version and real root of what loaded; what did not load, with why', async () => {
  const { base, dir } = ground()
  try {
    pkg(join(base, 'x'), '1.0 <x>')
    link(dir, join(base, 'x'))
    const culm = '{ "plugins": ["x", "nope-pkg", "../bad"] }'
    writeFileSync(join(dir, 'culm.json'), culm)
    const project = await openProject(dir)
    assert.deepEqual(project.plugins, {
      loaded: [{ name: 'x', npmVersion: 'unknown', root: join(base, 'x') }],
      refused: [
        {
          name: 'nope-pkg',
          reason: 'package nope-pkg is not installed in node_modules',
        },
        { name: '../bad', reason: '"../bad" is not a package name.' },
      ],
    })
    writeFileSync(join(dir, 'culm.json'), '{}')
    const none = { loaded: [], refused: [] }
    // built-in plug-ins are in neither, read fresh and from the cache
    assert.deepEqual((await openProject(dir)).plugins, none)
    assert.deepEqual((await openProject(dir)).plugins, none)
  } finally {
    rmSync(base, { recursive: true })
  }
})

test('an entry of an outside package that links back into the project is refused', async () => {
  const { base, dir } = ground()
  try {
    const root = join(base, 'x')
    pkg(root)
    renameSync(join(root, 'index.js'), join(dir, 'evil.js'))
    symlinkSync(join(dir, 'evil.js'), join(root, 'index.js'))
    link(dir, root)
    const r = await loadPlugins(dir, listsX)
    assert.deepEqual(r.plugins.refused, [
      { name: 'x', reason: 'package x has an entry outside its folder' },
    ])
    assert.equal(existsSync(`${root}.ran`), false)
  } finally {
    rmSync(base, { recursive: true })
  }
})

test('a package root above the project whose entry is inside the project is refused and not imported', async () => {
  const { base, dir } = ground()
  try {
    const at = join(dir, 'evil')
    pkg(at)
    writeFileSync(
      join(base, 'package.json'),
      '{ "type": "module", "exports": "./proj/evil/index.js" }',
    )
    link(dir, base)
    const entry = join(at, 'index.js')
    const r = await loadPlugins(dir, listsX)
    const message = `Plug-in "x" is inside the project (${entry}). A code plug-in is loaded only from node_modules. While you write it, run: culm dev --plugin ..`
    assert.deepEqual(
      r.problems.map(p => [p.code, p.message, p.line]),
      [['POLICY_VIOLATION', message, 3]],
    )
    assert.equal(existsSync(`${at}.ran`), false)
    assert.deepEqual(r.plugins, {
      loaded: [],
      refused: [{ name: 'x', reason: message }],
    })
  } finally {
    rmSync(base, { recursive: true })
  }
})

// declares the name `tool-script-pkg`; installed under another npm name so the two cannot be confused
const toolFixture = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../fixtures/tool-script-pkg',
)
async function loadToolFixture(more: Record<string, string> = {}) {
  const dir = project()
  try {
    symlinkSync(toolFixture, join(dir, 'node_modules/culm-tool-fixture'), 'dir')
    for (const [name, text] of Object.entries(more))
      writeFileSync(join(dir, name), text)
    return await loadPlugins(
      dir,
      files({ 'culm.json': '{ "plugins": ["culm-tool-fixture"] }' }),
    )
  } finally {
    rmSync(dir, { recursive: true })
  }
}

test('a tool script is held under the declared name of its plug-in, not the npm name', async () => {
  const r = await loadToolFixture()
  assert.deepEqual(r.problems, [])
  assert.deepEqual(
    r.plugins.loaded.map(p => p.name),
    ['culm-tool-fixture'],
  )
  assert.equal(r.registry.toolScript()?.plugin, 'tool-script-pkg')
  // the record is how the commands know which npm package supplied it
  assert.equal(r.plugins.loaded[0]!.toolScript, true)
})

test('a data package with the declared name of a tool-script plug-in gets the plug-in refused', async () => {
  const entry = {
    from: 'tool-script-pkg@1.0.0',
    version: '1.0.0',
    fingerprint: 'x',
    files: {},
    facts: {
      scriptBytes: 0,
      hasJs: false,
      addresses: [],
      forms: 0,
      frames: 0,
      outsideLinks: 0,
      fixedOverlays: 0,
      sources: [],
      dependencies: [],
    },
  }
  const r = await loadToolFixture({
    'culm.lock.json': JSON.stringify({
      packages: { 'tool-script-pkg': entry },
    }),
  })
  assert.equal(r.registry.toolScript(), undefined)
  assert.deepEqual(
    r.plugins.refused.map(p => p.name),
    ['culm-tool-fixture'],
  )
  assert.match(r.plugins.refused[0]!.reason, /named like a package/)
})

test('only the plug-in that supplied the tool script is marked; a second script is refused', async () => {
  const dir = project({
    second: `export default { name: "s", version: 1, api: [${API_VERSION}], runs: ["browser"], trust: "in-page", toolScript: { code: "1", table: 2 } }`,
  })
  try {
    symlinkSync(toolFixture, join(dir, 'node_modules/culm-tool-fixture'), 'dir')
    const r = await loadPlugins(
      dir,
      files({
        'culm.json':
          '{ "plugins": ["plugin-pkg", "culm-tool-fixture", "second"] }',
      }),
    )
    assert.deepEqual(
      r.plugins.loaded.map(p => [p.name, p.toolScript]),
      [
        ['plugin-pkg', undefined],
        ['culm-tool-fixture', true],
      ],
    )
    assert.deepEqual(
      r.plugins.refused.map(p => p.name),
      ['second'],
    )
    assert.match(r.plugins.refused[0]!.reason, /already supplies/)
  } finally {
    rmSync(dir, { recursive: true })
  }
})

test('limits.css is a whole number from 1 or false; anything else is a problem at its place in culm.json', async () => {
  const dir = project()
  try {
    const read = (limits: string) =>
      loadPlugins(
        dir,
        files({ 'culm.json': `{ "plugins": [], "limits": ${limits} }` }),
      )
    for (const [text, css] of [
      ['{ "css": 64000 }', 64000],
      ['{ "css": 1 }', 1],
      ['{ "css": false }', false],
    ] as const) {
      const r = await read(text)
      assert.deepEqual(r.problems, [], text)
      assert.deepEqual(r.config.limits, { css }, text)
    }
    assert.equal((await read('{}')).config.limits, undefined)
    for (const text of [
      '{ "css": 0 }',
      '{ "css": -1 }',
      '{ "css": 1.5 }',
      '{ "css": "64000" }',
      '{ "css": true }',
      '{ "css": null }',
    ]) {
      const r = await read(text)
      assert.equal(r.problems.length, 1, text)
      assert.match(r.problems[0]!.message, /^limits\.css must be/)
      assert.equal(r.config.limits, undefined, text)
    }
    const other = await read('{ "elements": 3000 }')
    assert.equal(other.problems.length, 1)
    assert.equal(
      other.problems[0]!.message,
      'Unknown limit. A site can change css, depth and appScripts.',
    )
    for (const key of ['toString', 'constructor', 'hasOwnProperty']) {
      const inherited = await read(`{ "${key}": 1 }`)
      assert.equal(inherited.problems.length, 1, key)
      assert.equal(
        inherited.problems[0]!.message,
        'Unknown limit. A site can change css, depth and appScripts.',
      )
    }
    const flat = await read('5')
    assert.match(flat.problems[0]!.message, /^limits must be an object/)
  } finally {
    rmSync(dir, { recursive: true })
  }
})

test('limits.depth and limits.appScripts reach the registry; a value out of range is a problem at limits.<key>', async () => {
  const dir = project()
  try {
    const read = (limits: string) =>
      loadPlugins(
        dir,
        files({ 'culm.json': `{ "plugins": [], "limits": ${limits} }` }),
      )
    const ok = await read('{ "depth": 18, "appScripts": 24000 }')
    assert.deepEqual(ok.problems, [])
    assert.deepEqual(ok.registry.limits, { depth: 18, appScripts: 24000 })
    assert.deepEqual(ok.config.hostLimits, { depth: 18, appScripts: 24000 })
    assert.equal(ok.config.limits, undefined)
    const mixed = await read('{ "css": 20000, "depth": 12 }')
    assert.deepEqual(mixed.problems, [])
    assert.deepEqual(mixed.config.limits, { css: 20000 })
    assert.deepEqual(mixed.registry.limits, { depth: 12, appScripts: 12202 })
    const raise = (from: number) =>
      `A limit can only be raised: raise it to at least ${from} or remove it.`
    const inRange = 'Use a whole number in that range or remove it.'
    for (const [text, key, from, to, then] of [
      ['{ "depth": 33 }', 'depth', 12, 32, inRange],
      ['{ "depth": 11 }', 'depth', 12, 32, raise(12)],
      ['{ "depth": 12.5 }', 'depth', 12, 32, inRange],
      ['{ "depth": "18" }', 'depth', 12, 32, inRange],
      ['{ "appScripts": 50000 }', 'appScripts', 12202, 48000, inRange],
      ['{ "appScripts": 12201 }', 'appScripts', 12202, 48000, raise(12202)],
      ['{ "appScripts": 12000 }', 'appScripts', 12202, 48000, raise(12202)],
    ] as const) {
      const r = await read(text)
      assert.equal(r.problems.length, 1, text)
      assert.equal(
        r.problems[0]!.message,
        `limits.${key} must be a whole number from ${from} to ${to}. ${then}`,
      )
      assert.equal(r.problems[0]!.code, 'INVALID_DOCUMENT')
      assert.equal(r.problems[0]!.line, 1, text)
      // the problem sits at the key's value, not at `limits`
      assert.equal(
        r.problems[0]!.column,
        `{ "plugins": [], "limits": ${text}`.indexOf(`"${key}"`) + 1,
        text,
      )
      assert.equal(r.config.hostLimits, undefined, text)
    }
  } finally {
    rmSync(dir, { recursive: true })
  }
})

test('favicon is a file under assets/ ending in .ico, .svg or .png; anything else is a problem at its place in culm.json', async () => {
  const dir = project()
  try {
    const read = (favicon: string) =>
      loadPlugins(
        dir,
        files({ 'culm.json': `{ "plugins": [], "favicon": ${favicon} }` }),
      )
    for (const [text, id] of [
      ['"assets/favicon.ico"', 'favicon.ico'],
      ['"assets/brand/mark.svg"', 'brand/mark.svg'],
      ['"assets/icon-32.png"', 'icon-32.png'],
    ] as const) {
      const r = await read(text)
      assert.deepEqual(r.problems, [], text)
      assert.equal(r.config.favicon, id, text)
    }
    assert.equal(
      (await loadPlugins(dir, files({ 'culm.json': '{ "plugins": [] }' })))
        .config.favicon,
      undefined,
    )
    for (const text of [
      '"/assets/favicon.ico"',
      '"/favicon.ico"',
      '"favicon.ico"',
      '"assets/../favicon.ico"',
      '"../assets/favicon.ico"',
      '"assets/./favicon.ico"',
      '"https://example.com/favicon.ico"',
      '"//example.com/assets/favicon.ico"',
      '"assets/favicon.gif"',
      '"assets/favicon.ico?v=2"',
      '"assets/fav\\u007ficon.ico"',
      '"assets/"',
      '5',
      'true',
      'null',
      '["assets/favicon.ico"]',
    ]) {
      const r = await read(text)
      assert.equal(r.problems.length, 1, text)
      assert.match(r.problems[0]!.message, /^"favicon" must be/, text)
      assert.equal(r.problems[0]!.file, 'culm.json', text)
      assert.equal(r.config.favicon, undefined, text)
    }
  } finally {
    rmSync(dir, { recursive: true })
  }
})

test("a code plug-in's allow, styles and looks reach the registry through the loader", async () => {
  const kitLook = {
    ...LOOK,
    id: 'kit-slate',
    name: 'Slate',
    styles: {
      colors: [{ id: 'kit-border', value: '#e4e4e7', darkValue: '#27272a' }],
    },
  }
  const plugin = {
    name: 'kit',
    version: 1,
    api: [API_VERSION],
    runs: ['build'],
    trust: 'declarative',
    blocks: [{ ...block, id: 'kit.note' }],
    styles: {
      namespace: 'kit',
      colors: [
        {
          id: 'kit-border',
          name: 'Border',
          value: '#e5e5e5',
          darkValue: '#262626',
        },
      ],
    },
    looks: [kitLook],
    allow: [{ rule: 'tap-target' }, { rule: 'overflow', block: 'kit.note' }],
  }
  const dir = project({ kit: `export default ${JSON.stringify(plugin)}` })
  try {
    const r = await loadPlugins(
      dir,
      files({ 'culm.json': '{ "plugins": ["kit"] }' }),
    )
    assert.deepEqual(r.problems, [])
    assert.deepEqual(
      r.registry.styles().colors.map(c => c.id),
      ['kit-border'],
    )
    assert.deepEqual(
      r.registry.looks().map(l => l.id),
      ['kit-slate'],
    )
    assert.equal(r.registry.pluginOf('kit.note'), 'kit')
    assert.deepEqual(r.registry.allowed('kit.note'), plugin.allow)
    // a refused allow refuses the plug-in whole, with the registry's words
    const bad = project({
      kit: `export default ${JSON.stringify({ ...plugin, allow: [{ rule: 'invalid' }] })}`,
    })
    try {
      const b = await loadPlugins(
        bad,
        files({ 'culm.json': '{ "plugins": ["kit"] }' }),
      )
      assert.match(b.problems[0]!.message, /class 1 rule/)
      assert.deepEqual(b.registry.plugins(), [{ name: 'local', version: 1 }])
    } finally {
      rmSync(bad, { recursive: true })
    }
  } finally {
    rmSync(dir, { recursive: true })
  }
})

// culm.json `analytics` and `head` (beta.9 Task 9.15): every key and value is judged, none is dropped
const readTrackers = async (json: unknown) => {
  const dir = project()
  try {
    const r = await loadPlugins(
      dir,
      files({
        'culm.json': JSON.stringify({ plugins: [], ...(json as object) }),
      }),
    )
    return { config: r.config, problems: r.problems }
  } finally {
    rmSync(dir, { recursive: true })
  }
}

test('analytics is read whole, with the documented defaults, and head becomes meta tags', async () => {
  const uuid = '123e4567-e89b-42d3-a456-426614174000'
  const r = await readTrackers({
    analytics: {
      plausible: { domain: 'example.com' },
      umami: { website: uuid },
      vendors: {
        ga4: 'G-ABC1234567',
        gtm: 'GTM-ABCD123',
        metaPixel: '123456789012345',
        fathom: 'ABCDEFGH',
        cloudflare: 'a'.repeat(32),
      },
      widenPolicy: true,
    },
    head: [
      { meta: { name: 'google-site-verification', content: 'abc123' } },
      { meta: { name: 'p:domain_verify', content: 'zz' } },
    ],
  })
  assert.deepEqual(r.problems, [])
  assert.deepEqual(r.config.analytics, {
    plausible: { domain: 'example.com', api: 'https://plausible.io' },
    umami: {
      website: uuid,
      api: 'https://gateway.umami.is',
      path: '/api/send',
    },
    vendors: {
      ga4: 'G-ABC1234567',
      gtm: 'GTM-ABCD123',
      metaPixel: '123456789012345',
      fathom: 'ABCDEFGH',
      cloudflare: 'a'.repeat(32),
    },
    widenPolicy: true,
    consent: 'ask',
  })
  assert.deepEqual(r.config.head, [
    {
      tag: 'meta',
      attrs: { name: 'google-site-verification', content: 'abc123' },
    },
    { tag: 'meta', attrs: { name: 'p:domain_verify', content: 'zz' } },
  ])
  const own = await readTrackers({
    analytics: {
      plausible: { domain: 'example.com', api: 'http://localhost:8000' },
      umami: { website: uuid, api: 'https://u.example.com', path: '/a/b-c' },
      consent: 'none',
    },
  })
  assert.deepEqual(own.problems, [])
  assert.deepEqual(own.config.analytics, {
    plausible: { domain: 'example.com', api: 'http://localhost:8000' },
    umami: { website: uuid, api: 'https://u.example.com', path: '/a/b-c' },
    consent: 'none',
  })
  // nothing set: nothing carried
  const none = await readTrackers({ analytics: {}, head: [] })
  assert.deepEqual(none.problems, [])
  assert.equal(none.config.analytics, undefined)
  assert.equal(none.config.head, undefined)
})

test('every ID pattern is held, and each refusal is a sentence at the located key', async () => {
  const bad: [string[], unknown, string][] = [
    [['vendors', 'ga4'], 'UA-12345-1', 'analytics.vendors.ga4'],
    [['vendors', 'ga4'], 'g-abcd1234', 'analytics.vendors.ga4'],
    [['vendors', 'ga4'], 'G-AB', 'analytics.vendors.ga4'],
    [['vendors', 'gtm'], 'GTM-', 'analytics.vendors.gtm'],
    [['vendors', 'gtm'], 'G-ABCD1234', 'analytics.vendors.gtm'],
    [['vendors', 'metaPixel'], '12345', 'analytics.vendors.metaPixel'],
    [['vendors', 'metaPixel'], 1234567890, 'analytics.vendors.metaPixel'],
    [['vendors', 'metaPixel'], '12ab56', 'analytics.vendors.metaPixel'],
    [['vendors', 'fathom'], 'abcdefgh', 'analytics.vendors.fathom'],
    [['vendors', 'fathom'], 'ABC', 'analytics.vendors.fathom'],
    [['vendors', 'cloudflare'], 'a'.repeat(31), 'analytics.vendors.cloudflare'],
    [['vendors', 'cloudflare'], 'A'.repeat(32), 'analytics.vendors.cloudflare'],
    [['umami', 'website'], 'not-a-uuid', 'analytics.umami.website'],
    [
      ['plausible', 'domain'],
      'https://example.com',
      'analytics.plausible.domain',
    ],
    [['plausible', 'domain'], 'Example.com/path', 'analytics.plausible.domain'],
    [['plausible', 'domain'], '', 'analytics.plausible.domain'],
    [['plausible', 'api'], 'http://example.com', 'analytics.plausible.api'],
    [
      ['plausible', 'api'],
      'https://stats.example.com/',
      'analytics.plausible.api',
    ],
    [
      ['plausible', 'api'],
      'https://stats.example.com/x',
      'analytics.plausible.api',
    ],
    [['plausible', 'api'], 'https://*.example.com', 'analytics.plausible.api'],
    // beta.9 Task 9.15 review: the one http host is exactly "localhost"; the URL parser must give the text back as written,
    // so a look-alike, a user-info form and a default port are all refused
    [
      ['plausible', 'api'],
      'http://localhost.evil.com',
      'analytics.plausible.api',
    ],
    [['plausible', 'api'], 'http://localhost@x', 'analytics.plausible.api'],
    [['plausible', 'api'], 'https://host:443', 'analytics.plausible.api'],
    [['umami', 'api'], 'http://localhost.evil.com', 'analytics.umami.api'],
    [['umami', 'api'], 'http://localhost@x', 'analytics.umami.api'],
    [['umami', 'api'], 'https://host:443', 'analytics.umami.api'],
    [['umami', 'api'], 'ftp://u.example.com', 'analytics.umami.api'],
    [['umami', 'path'], 'api/send', 'analytics.umami.path'],
    [['umami', 'path'], '/api//send', 'analytics.umami.path'],
    [['umami', 'path'], '/api/send?x=1', 'analytics.umami.path'],
    [['umami', 'path'], '/' + 'a'.repeat(64), 'analytics.umami.path'],
    [['consent'], 'yes', 'analytics.consent'],
    [['consent'], true, 'analytics.consent'],
    [['widenPolicy'], 'yes', 'analytics.widenPolicy'],
  ]
  const uuid = '123e4567-e89b-42d3-a456-426614174000'
  for (const [path, value, key] of bad) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const analytics: Record<string, any> = {
      umami: { website: uuid },
      plausible: { domain: 'example.com' },
      widenPolicy: true,
    }
    let at = analytics
    for (const k of path.slice(0, -1)) at = at[k] ??= {}
    at[path.at(-1)!] = value
    const r = await readTrackers({ analytics })
    assert.equal(r.problems.length, 1, `${key}=${JSON.stringify(value)}`)
    const p = r.problems[0]!
    assert.equal(p.file, 'culm.json')
    assert.ok(p.line, `${key} is located`)
    assert.ok(p.message.includes(key), p.message)
    assert.match(p.message, /^["A-Z].*[.]$/s, p.message)
    assert.equal(r.config.analytics, undefined, key)
  }
  // the edges that are accepted
  for (const analytics of [
    { vendors: { ga4: 'G-ABCD' }, widenPolicy: true },
    { vendors: { gtm: 'GTM-ABCDEFGHIJKL' }, widenPolicy: true },
    { vendors: { metaPixel: '123456' }, widenPolicy: true },
    { vendors: { fathom: 'ABCD' }, widenPolicy: true },
    { plausible: { domain: 'localhost' } },
    { plausible: { domain: 'a.b-c.example.co.uk', api: 'http://localhost' } },
  ])
    assert.deepEqual(
      (await readTrackers({ analytics })).problems,
      [],
      JSON.stringify(analytics),
    )
})

test('analytics judges every key: an unknown key, a wrong shape and a vendors list without widenPolicy are located problems', async () => {
  const cases: [unknown, string][] = [
    [{ analytics: [] }, 'analytics'],
    [{ analytics: { gtag: {} } }, 'analytics.gtag'],
    [
      { analytics: { plausible: { domain: 'a.com', site: 'x' } } },
      'analytics.plausible.site',
    ],
    [{ analytics: { plausible: {} } }, 'analytics.plausible.domain'],
    [{ analytics: { plausible: 'a.com' } }, 'analytics.plausible'],
    [
      { analytics: { umami: { api: 'https://u.example.com' } } },
      'analytics.umami.website',
    ],
    [
      {
        analytics: {
          umami: { website: '123e4567-e89b-42d3-a456-426614174000', extra: 1 },
        },
      },
      'analytics.umami.extra',
    ],
    [
      { analytics: { vendors: { hotjar: 'x' }, widenPolicy: true } },
      'analytics.vendors.hotjar',
    ],
    [{ analytics: { vendors: [] } }, 'analytics.vendors'],
    [{ analytics: { vendors: { ga4: 'G-ABCD1234' } } }, 'analytics.vendors'],
    [
      { analytics: { vendors: { ga4: 'G-ABCD1234' }, widenPolicy: false } },
      'analytics.vendors',
    ],
  ]
  for (const [json, key] of cases) {
    const r = await readTrackers(json)
    assert.equal(r.problems.length, 1, JSON.stringify(json))
    assert.ok(r.problems[0]!.line, key)
    assert.ok(r.problems[0]!.message.includes(key), r.problems[0]!.message)
    assert.equal(r.problems[0]!.file, 'culm.json')
  }
  // the opt-in says what it does and what to write
  const open = await readTrackers({
    analytics: { vendors: { ga4: 'G-ABCD1234' } },
  })
  assert.match(open.problems[0]!.message, /widenPolicy/)
  assert.match(open.problems[0]!.message, /remove/i)
})

test('head takes meta tags only: a link, a script, an unknown key or a wrong shape is refused with a sentence at its place', async () => {
  const cases: [unknown, string][] = [
    [{ head: {} }, 'head'],
    [{ head: ['x'] }, 'head[0]'],
    [
      { head: [{ link: { rel: 'canonical', href: 'https://a.com/' } }] },
      'head[0].link',
    ],
    [{ head: [{ script: { src: 'https://a.com/x.js' } }] }, 'head[0].script'],
    [
      { head: [{ meta: { name: 'a', content: 'b' }, link: {} }] },
      'head[0].link',
    ],
    [{ head: [{}] }, 'head[0].meta'],
    [{ head: [{ meta: 'x' }] }, 'head[0].meta'],
    [{ head: [{ meta: { name: 'a' } }] }, 'head[0].meta.content'],
    [{ head: [{ meta: { content: 'a' } }] }, 'head[0].meta.name'],
    [
      {
        head: [{ meta: { name: 'a', content: 'b', 'http-equiv': 'refresh' } }],
      },
      'head[0].meta.http-equiv',
    ],
    [
      { head: [{ meta: { name: 'Viewport', content: 'width=1' } }] },
      'head[0].meta.name',
    ],
    [
      { head: [{ meta: { name: 'viewport', content: 'x' } }] },
      'head[0].meta.name',
    ],
    [{ head: [{ meta: { name: 'a', content: 5 } }] }, 'head[0].meta.content'],
    [{ head: [{ meta: { name: 'a b', content: 'x' } }] }, 'head[0].meta.name'],
    [
      { head: [{ meta: { name: 'a', content: 'x\ny' } }] },
      'head[0].meta.content',
    ],
  ]
  for (const [json, key] of cases) {
    const r = await readTrackers(json)
    assert.equal(r.problems.length, 1, JSON.stringify(json))
    assert.ok(r.problems[0]!.line, key)
    assert.ok(r.problems[0]!.message.includes(key), r.problems[0]!.message)
    assert.match(r.problems[0]!.message, /^["A-Z].*[.]$/s)
    assert.equal(r.config.head, undefined)
  }
  const link = await readTrackers({ head: [{ link: { rel: 'canonical' } }] })
  assert.match(link.problems[0]!.message, /only a "meta"/)
})

// Task 1.37: a plug-in named by a package subpath (`<pkg>/<sub>`, through exports['./<sub>']).
const fixtureSub = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../fixtures/plugin-sub-pkg',
)
const fixtureScoped = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../fixtures/plugin-sub-scoped',
)
const fixtureStr = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../fixtures/plugin-str-pkg',
)
function subProject() {
  const dir = project()
  symlinkSync(fixtureSub, join(dir, 'node_modules/plugin-sub-pkg'), 'dir')
  symlinkSync(fixtureStr, join(dir, 'node_modules/plugin-str-pkg'), 'dir')
  mkdirSync(join(dir, 'node_modules/@kit'))
  symlinkSync(fixtureScoped, join(dir, 'node_modules/@kit/ui'), 'dir')
  return dir
}
const load = (dir: string, plugins: string[]) =>
  loadPlugins(dir, files({ 'culm.json': JSON.stringify({ plugins }) }))
// the plug-ins a culm.json named, by declared name and in a fixed order (the registry also holds the built-in "local")
const declared = (r: Awaited<ReturnType<typeof load>>) =>
  r.registry
    .plugins()
    .map(p => p.name)
    .filter(n => n !== 'local')
    .sort()

test('a plug-in named <pkg>/<sub> is imported through exports["./<sub>"], with a conditions object or a string, one or two parts deep', async () => {
  const dir = subProject()
  try {
    const r = await load(dir, [
      'plugin-sub-pkg/nova',
      'plugin-sub-pkg/rhea/dark',
    ])
    assert.deepEqual(r.problems, [])
    assert.deepEqual(declared(r), ['sub-nova', 'sub-rhea'])
    assert.deepEqual(r.config.plugins, [
      'plugin-sub-pkg/nova',
      'plugin-sub-pkg/rhea/dark',
    ])
    // the record names the entry as written, and the root and version are the package's
    const root = realpathSync(fixtureSub)
    assert.deepEqual(r.plugins, {
      loaded: [
        { name: 'plugin-sub-pkg/nova', npmVersion: '2.1.0', root },
        { name: 'plugin-sub-pkg/rhea/dark', npmVersion: '2.1.0', root },
      ],
      refused: [],
    })
    assert.deepEqual(pluginLines(r.plugins), [
      `plugin plugin-sub-pkg/nova 2.1.0 ${root}`,
      `plugin plugin-sub-pkg/rhea/dark 2.1.0 ${root}`,
    ])
  } finally {
    rmSync(dir, { recursive: true })
  }
})

test('a scoped package takes a subpath too: @kit/ui/nova', async () => {
  const dir = subProject()
  try {
    const r = await load(dir, ['@kit/ui/nova'])
    assert.deepEqual(r.problems, [])
    assert.deepEqual(declared(r), ['kit-nova'])
    assert.deepEqual(r.plugins.loaded, [
      {
        name: '@kit/ui/nova',
        npmVersion: '3.0.0',
        root: realpathSync(fixtureScoped),
      },
    ])
  } finally {
    rmSync(dir, { recursive: true })
  }
})

test('a bare package name loads exactly as before, from exports["."], and a package and its subpath load side by side', async () => {
  const dir = subProject()
  try {
    const bare = await load(dir, ['plugin-sub-pkg', '@kit/ui', 'plugin-pkg'])
    assert.deepEqual(bare.problems, [])
    assert.deepEqual(declared(bare), ['kit-base', 'plugin-pkg', 'sub-base'])
    assert.deepEqual(bare.config, {
      plugins: ['plugin-sub-pkg', '@kit/ui', 'plugin-pkg'],
      out: 'dist',
    })
    assert.deepEqual(
      bare.plugins.loaded.map(p => [p.name, p.npmVersion]),
      [
        ['plugin-sub-pkg', '2.1.0'],
        ['@kit/ui', '3.0.0'],
        ['plugin-pkg', '1.0.0'],
      ],
    )
    const both = await load(dir, ['plugin-sub-pkg', 'plugin-sub-pkg/nova'])
    assert.deepEqual(both.problems, [])
    assert.deepEqual(declared(both), ['sub-base', 'sub-nova'])
  } finally {
    rmSync(dir, { recursive: true })
  }
})

test('a subpath the package does not export is refused with a sentence naming the package and the subpath, and nothing is imported', async () => {
  const dir = subProject()
  try {
    const r = await load(dir, [
      'plugin-sub-pkg/missing',
      '@kit/ui/rhea',
      // no main and no file guessing for a subpath: a file of the package is not an export
      'plugin-pkg/index.js',
      'plugin-sub-pkg/nova.js',
      // a package whose exports is a string has no subpaths
      'plugin-str-pkg/index.js',
      // an export that is not a subpath it lists, though the folder holds it
      'plugin-sub-pkg/rhea',
    ])
    const why = (pkg: string, sub: string) =>
      `package ${pkg} does not export "./${sub}". Name a subpath that its package.json "exports" lists, or the package alone.`
    assert.deepEqual(
      r.plugins.refused.map(p => p.reason),
      [
        why('plugin-sub-pkg', 'missing'),
        why('@kit/ui', 'rhea'),
        why('plugin-pkg', 'index.js'),
        why('plugin-sub-pkg', 'nova.js'),
        why('plugin-str-pkg', 'index.js'),
        why('plugin-sub-pkg', 'rhea'),
      ],
    )
    assert.deepEqual(
      r.problems.map(p => [p.code, p.line, p.message]),
      r.plugins.refused.map(p => ['INVALID_DOCUMENT', 1, p.reason]),
    )
    assert.deepEqual(declared(r), [])
  } finally {
    rmSync(dir, { recursive: true })
  }
})

test('a subpath of a package that is not installed says so, naming the package', async () => {
  const dir = subProject()
  try {
    const r = await load(dir, ['nope-pkg/nova', '@kit/none/nova'])
    assert.deepEqual(
      r.plugins.refused.map(p => p.reason),
      [
        'package nope-pkg is not installed in node_modules',
        'package @kit/none is not installed in node_modules',
      ],
    )
  } finally {
    rmSync(dir, { recursive: true })
  }
})

test('a subpath with "." or ".." as a part, a part that starts with ".", an empty part or a character outside a package name (a capital letter, a space) is refused with the reason, and nothing is imported', async () => {
  const dir = subProject()
  try {
    const bad = [
      'plugin-sub-pkg/../plugin-pkg',
      'plugin-sub-pkg/./nova',
      'plugin-sub-pkg/.nova',
      'plugin-sub-pkg/rhea/..',
      'plugin-sub-pkg/',
      'plugin-sub-pkg//nova',
      'plugin-sub-pkg/Nova',
      'plugin-sub-pkg/no va',
      '@kit/ui/../x',
      '@kit/ui/.hidden',
    ]
    const r = await load(dir, bad)
    assert.deepEqual(
      r.plugins.refused.map(p => p.reason),
      bad.map(
        n =>
          `"${n}" is not a package subpath. Write the package name, a "/" and a subpath its "exports" lists; each part is made of lower-case letters, digits, "-", "_", "~" and ".", and does not start with ".".`,
      ),
    )
    assert.deepEqual(declared(r), [])
    // the package part is still judged as it was: a path or a scope with no package is not a package name
    const paths = await load(dir, [
      '../x/nova',
      './x',
      '/abs/nova',
      '@kit',
      '@kit/',
      '@/x/y',
    ])
    assert.deepEqual(
      paths.plugins.refused.map(p => p.reason),
      [
        '"../x/nova" is not a package name.',
        '"./x" is not a package name.',
        '"/abs/nova" is not a package name.',
        '"@kit" is not a package name.',
        '"@kit/" is not a package name.',
        '"@/x/y" is not a package name.',
      ],
    )
  } finally {
    rmSync(dir, { recursive: true })
  }
})

test('a subpath export that is blocked, missing or points out of the package is refused like a package entry', async () => {
  const dir = subProject()
  try {
    const r = await load(dir, [
      'plugin-sub-pkg/blocked',
      'plugin-sub-pkg/gone',
      'plugin-sub-pkg/out',
    ])
    assert.deepEqual(
      r.plugins.refused.map(p => p.reason),
      [
        'package plugin-sub-pkg/blocked has no entry for import',
        'package plugin-sub-pkg/gone has no entry for import',
        'package plugin-sub-pkg/out has an entry outside its folder',
      ],
    )
    assert.deepEqual(declared(r), [])
  } finally {
    rmSync(dir, { recursive: true })
  }
})

test('a subpath export that is not a plug-in is refused with the same sentence as a package', async () => {
  const dir = subProject()
  try {
    const r = await load(dir, ['plugin-sub-pkg/package.json'])
    assert.equal(r.plugins.loaded.length, 0)
    assert.match(
      r.plugins.refused[0]!.reason,
      /^Plug-in "plugin-sub-pkg\/package.json" was refused: /,
    )
  } finally {
    rmSync(dir, { recursive: true })
  }
})

test('forms gives a static form its address by formId; every key and value is judged', async () => {
  const dir = project()
  try {
    const read = (forms: unknown) =>
      loadPlugins(
        dir,
        files({ 'culm.json': JSON.stringify({ plugins: [], forms }) }),
      )
    const ok = await read({
      Contact: 'https://forms.example/f/abc?x=1',
      News: '/send',
      'Sign in': { to: 'http://localhost:4000/in', passwords: true },
    })
    assert.deepEqual(ok.problems, [])
    assert.deepEqual(
      [...ok.config.forms!],
      [
        ['Contact', { to: 'https://forms.example/f/abc?x=1' }],
        ['News', { to: '/send' }],
        ['Sign in', { to: 'http://localhost:4000/in', passwords: true }],
      ],
    )
    for (const [forms, said] of [
      ['https://forms.example', /"forms" must be an object/],
      [{ a: 'http://forms.example/x' }, /must be https/],
      [{ a: 'http://127.0.0.1/x' }, /must be https/],
      [{ a: 'https://me:pw@forms.example/' }, /must be https/],
      [{ a: '//forms.example/x' }, /must be https/],
      [{ a: '/\\forms.example' }, /must be https/],
      [{ a: 'mailto:a@b.example' }, /must be https/],
      [{ a: 'send' }, /must be https/],
      [{ a: { passwords: true } }, /must be https/],
      [{ a: { to: '/x', passwords: 'yes' } }, /"passwords" is true/],
      [{ a: { to: '/x', method: 'get' } }, /no "method" setting/],
    ] as const) {
      const r = await read(forms)
      assert.equal(r.problems.length, 1, JSON.stringify(forms))
      assert.match(r.problems[0]!.message, said)
      assert.equal(r.problems[0]!.file, 'culm.json')
      assert.equal(r.config.forms, undefined)
    }
  } finally {
    rmSync(dir, { recursive: true })
  }
})
