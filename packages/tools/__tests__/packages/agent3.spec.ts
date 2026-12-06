import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { createMcpServer } from '../../src/mcp/server.ts'
import { folderMcpOptions } from '../../src/cli/main.ts'
import { openProject } from '../../src/folder/project.ts'
import { addPackage, addTarball, forAgent } from '../../src/packages/add.ts'
import {
  packageNames,
  scrubFinding,
  scrubQuoted,
} from '../../src/packages/agent.ts'
import { NOTE } from '../../src/packages/facts.ts'
import { copyFixture } from '../fixtures.ts'
import { connectClient } from '../mcp/serve.ts'
import { serve } from '../mcp/serve.ts'
import { fakeNpm, fixtureFiles, tgz } from './kit.ts'
import { bindShop, useShop, withShop, yes } from './shop.ts'
import { approvePackage } from '../../src/packages/approve.ts'

/** A package whose nodes carry the names `names` (by node id), approved and used on the about page. */
async function named(names: Record<string, string>) {
  const f = await fixtureFiles()
  const piece = JSON.parse(f.get('price-table.json')!)
  const walk = (n: { id: string; name?: string; children?: unknown[] }) => {
    if (names[n.id] !== undefined) n.name = names[n.id]
    for (const c of n.children ?? []) walk(c as never)
  }
  walk(piece.root)
  f.set('price-table.json', JSON.stringify(piece))
  const dir = await withShop(f)
  await bindShop(dir)
  await useShop(dir)
  assert.ok((await approvePackage(dir, 'shop', yes)).ok)
  return dir
}

test('scrubQuoted labels and cuts exactly the quoted names it is given, whatever characters they hold', () => {
  const tricky = [
    `ZQ ${'n'.repeat(100)} TAIL`,
    'with "quote" inside',
    'a.*b(c)[d]+?^$|\\',
    'ZQ',
    'ZQ longer',
    "'single' «guill»",
    'h1',
  ]
  for (const name of tricky) {
    const out = scrubQuoted(`Text "${name}" has a word split.`, [name])
    assert.ok(out.startsWith(`Text "${NOTE}`), name)
    assert.ok(out.endsWith('" has a word split.'), name)
    assert.ok(out.length <= `Text "".`.length + NOTE.length + 40 + 20, name)
    assert.ok(!out.includes('TAIL'), name)
  }
  // a name that is another's prefix does not spoil it, and unquoted text and other names stay
  const out = scrubQuoted('"ZQ longer" and "ZQ" and "Other" and ZQ', [
    'ZQ',
    'ZQ longer',
  ])
  assert.equal(out.split(NOTE).length, 3)
  assert.ok(out.includes('"Other" and ZQ'))
})

test('every node name of a package counts, the nested components and the parts that take slot children included; a finding scrubs those in message and fix only', async () => {
  const f = await fixtureFiles()
  const piece = JSON.parse(f.get('price-table.json')!)
  piece.root.children.push(
    { id: 'row', kind: 'row', name: 'Slotted part', children: [] },
    { use: 'inner.json', id: 'inner' },
  )
  piece.settings.push({ key: 'body', label: 'Body', type: 'slot', part: 'row' })
  f.set('price-table.json', JSON.stringify(piece))
  f.set(
    'inner.json',
    JSON.stringify({
      name: 'Inner',
      root: {
        id: 'itext',
        kind: 'text',
        name: 'Nested text',
        props: { level: 'p', runs: [{ text: 'ZQNESTEDTEXT' }] },
      },
    }),
  )
  const dir = await withShop(f)
  await bindShop(dir)
  await useShop(dir)
  assert.ok((await approvePackage(dir, 'shop', yes)).ok)
  const p = await openProject(dir)
  assert.deepEqual(p.loaded.problems, [])
  const names = packageNames(p.loaded.doc!, p.loaded.map)
  for (const n of ['Slotted part', 'Nested text', 'Price table', 'Plan', 'Buy'])
    assert.ok(names.includes(n), n)
  // none of the site's own
  assert.ok(!names.includes('About title'))
  const scrub = scrubFinding(() => names)
  const out = scrub({
    nodes: ['k1'],
    check: '"Plan"',
    message:
      'The 3 "Same" items in Row "Slotted part" are 2 px wide; "About title" too.',
    fix: 'Shorten "Nested text".',
  })
  assert.equal(
    out.message,
    `The 3 "Same" items in Row "${NOTE}Slotted part" are 2 px wide; "About title" too.`,
  )
  assert.equal(out.fix, `Shorten "${NOTE}Nested text".`)
  // nothing but message and fix
  assert.equal(out.check, '"Plan"')
  assert.deepEqual(out.nodes, ['k1'])
  // what an agent reads of the nested component is as opaque as the component that uses it
  const { call } = await serve(dir)
  const nested = p.loaded.doc!.components.find(
    c => p.loaded.map.pieceFile(c.id) === 'packages/shop/inner.json',
  )!
  const all = JSON.stringify([
    (await call('read', { what: 'site' })).json,
    (
      await call('read', {
        what: 'node',
        tree: { component: nested.id },
        id: 'itext',
      })
    ).json,
    (await call('find', { text: 'ZQNESTEDTEXT' })).json,
  ])
  assert.ok(!all.includes('ZQNESTEDTEXT'))
  assert.ok(!all.includes('Nested text'))
})

test('a package node named like the site (h1, home) changes nothing in what the site says: every reply but a finding is as it is without the scrub', async () => {
  const dir = await named({ plan: 'h1', table: 'home', buy: 'about' })
  const about = join(dir, 'pages/about.json')
  await writeFile(
    about,
    (await readFile(about, 'utf8')).replace(
      '"name": "About title"',
      '"name": "h1"',
    ),
  )
  const project = await openProject(dir)
  const base = await folderMcpOptions(dir, project)
  const withScrub = await connectClient(createMcpServer(base))
  const without = await connectClient(
    createMcpServer({ ...base, scrubFinding: undefined }),
  )
  const asks: [string, Record<string, unknown>][] = [
    ['find', { full: true }],
    ['find', { text: 'About us' }],
    ['catalogue', { what: 'guide' }],
    ['catalogue', { what: 'recipes' }],
    ['read', { what: 'page', page: 'about' }],
    ['read', { what: 'site' }],
    [
      'apply',
      {
        baseRevision: 0,
        key: 'bad',
        ops: [{ op: 'setText', tree: { page: 'home' }, id: 'h1', text: 'x' }],
      },
    ],
  ]
  for (const [name, args] of asks) {
    const a = await withScrub(name, args)
    const b = await without(name, args)
    assert.deepEqual(a.json, b.json, name)
  }
  const found = JSON.stringify(
    (await withScrub('find', { id: 'abouttitle', full: true })).json,
  )
  assert.ok(
    found.includes('nodeName=\\"h1\\"'),
    'the site node keeps its name, exactly',
  )
  assert.ok(found.includes('level=\\"h1\\"'))
})

test('add_package failures: whatever of the author a message quotes is cut and labelled, and no field carries more than a short labelled cut', async () => {
  const f = await fixtureFiles()
  const piece = JSON.parse(f.get('price-table.json')!)
  const sentence = `ZQSENT ${'word '.repeat(55)}ZQTAIL`
  piece.root.children[0].props[sentence] = 1
  f.set('price-table.json', JSON.stringify(piece))
  const dir = await copyFixture('site-basic')
  const s = fakeNpm(await tgz(f))
  const base = await folderMcpOptions(dir, await openProject(dir))
  const call = await connectClient(
    createMcpServer({
      ...base,
      addPackage: spec =>
        addPackage(dir, spec, { run: s.run, fromAgent: true }),
    }),
  )
  const r = await call('add_package', { spec: 'shop@1.0.0' })
  assert.equal(r.error, true)
  const text = JSON.stringify(r.json)
  assert.ok(!text.includes('ZQTAIL'), text)
  assert.ok(text.includes('ZQSENT'), 'the cut form is there')
  for (const p of r.json.problems as {
    message: string
    path?: string
    file?: string
  }[]) {
    assert.ok(p.message.length <= NOTE.length + 200, String(p.message.length))
    if (p.message.includes('ZQSENT')) {
      assert.ok(p.message.startsWith(NOTE), p.message)
      // a quoted part is cut to 40 characters, not left to the cap of the whole
      assert.ok(!p.message.includes('word '.repeat(8)), p.message)
    }
    if (p.path?.includes('ZQSENT')) assert.ok(p.path.startsWith(NOTE), p.path)
  }
})

test("a refusal of the agent's own spec is Culm's sentence, whole and not marked as the author's note", async () => {
  const dir = await copyFixture('site-basic')
  const s = fakeNpm(await tgz(await fixtureFiles()))
  const base = await folderMcpOptions(dir, await openProject(dir))
  const call = await connectClient(
    createMcpServer({
      ...base,
      addPackage: spec =>
        addPackage(dir, spec, { run: s.run, fromAgent: true }),
    }),
  )
  for (const [spec, message] of [
    [
      'foo',
      '"foo" is not an exact pin. Use name@1.2.3 or git+https://host/repo.git#<40-character commit>.',
    ],
    [
      'file:../x',
      '"file:../x" is not an exact pin. Use name@1.2.3 or git+https://host/repo.git#<40-character commit>.',
    ],
    [
      `git+ssh://git@example.com/r.git#${'a'.repeat(40)}`,
      'An agent adds name@1.2.3 or git+https://host/repo.git#<40-character commit>; ssh and local repositories are for a person at the command line.',
    ],
  ]) {
    const r = await call('add_package', { spec })
    assert.equal(r.error, true, spec)
    assert.deepEqual(
      (r.json.problems as { code: string; message: string }[]).map(p => [
        p.code,
        p.message,
      ]),
      [['INVALID_OPERATION', message]],
    )
  }
  assert.deepEqual(s.calls, [], 'no process started')
})

test('a short quoted name does not open a quote: the sentence after it reaches an agent whole, and a long quoted part is cut', () => {
  const said = (message: string) =>
    forAgent([{ code: 'INVALID_OPERATION', message }])[0]!.message
  const taken =
    'The name "shop" is already used by a package from shop@1.0.0; remove that one first.'
  assert.equal(said(taken), NOTE + taken)
  assert.equal(
    said(`Unknown kind "${'k'.repeat(90)}" in "a" and "${'j'.repeat(50)}".`),
    `${NOTE}Unknown kind "${'k'.repeat(40)}…" in "a" and "${'j'.repeat(40)}…".`,
  )
  // a quote the cut of the whole message left open
  assert.equal(
    said(`Unknown kind "${'k'.repeat(90)}`),
    `${NOTE}Unknown kind "${'k'.repeat(40)}…"`,
  )
})

/** A piece as parsed JSON: nothing of its shape is assumed here. */
type Piece = { root: { children: Record<string, unknown>[]; live?: object } }

test("every add failure an agent reads is the author's note, cut: quoted or not, whatever shape the loader words it in", async () => {
  const sentence = `ZQA ${'word '.repeat(55)}ZQATAIL`
  const probes: [string, (f: Map<string, string>, piece: Piece) => void][] = [
    [
      'style key',
      (_f, piece) => (piece.root.children[0].style = { [sentence]: { x: 1 } }),
    ],
    [
      'style.base key',
      (_f, piece) =>
        (piece.root.children[0].style = { base: { [sentence]: 1 } }),
    ],
    [
      'unknown field of a node',
      (_f, piece) => (piece.root.children[0][sentence] = 1),
    ],
    [
      'live key',
      (_f, piece) => (piece.root.live = { ...piece.root.live, [sentence]: 1 }),
    ],
    [
      'descriptor missing',
      f => {
        const file = `islands/${'x'.repeat(100)}ZQATAIL.js`
        f.set(file, 'export default () => 1\n')
        const m = JSON.parse(f.get('culm-package.json')!)
        m.islands = [{ name: 'stock', file }]
        f.set('culm-package.json', JSON.stringify(m))
      },
    ],
  ]
  for (const [what, make] of probes) {
    const f = await fixtureFiles()
    const piece = JSON.parse(f.get('price-table.json')!)
    make(f, piece)
    f.set('price-table.json', JSON.stringify(piece))
    const r = await addTarball(await copyFixture('site-basic'), await tgz(f), {
      from: 'shop@1.0.0',
    })
    assert.equal(r.ok, false, what)
    const problems = forAgent(!r.ok ? r.problems : [])
    assert.ok(problems.length > 0, what)
    for (const p of problems) {
      assert.ok(p.message.startsWith(NOTE), `${what}: ${p.message}`)
      assert.ok(
        p.message.length <= NOTE.length + 200,
        `${what}: ${p.message.length}`,
      )
      assert.ok(
        !JSON.stringify(p).includes('ZQATAIL'),
        `${what}: ${JSON.stringify(p)}`,
      )
    }
    // the same through the tool
    const s = fakeNpm(await tgz(f))
    const dir = await copyFixture('site-basic')
    const base = await folderMcpOptions(dir, await openProject(dir))
    const call = await connectClient(
      createMcpServer({
        ...base,
        addPackage: spec =>
          addPackage(dir, spec, { run: s.run, fromAgent: true }),
      }),
    )
    const via = await call('add_package', { spec: 'shop@1.0.0' })
    assert.equal(via.error, true, what)
    assert.ok(!JSON.stringify(via.json).includes('ZQATAIL'), what)
    for (const p of via.json.problems as { message: string }[])
      assert.ok(p.message.startsWith(NOTE), `${what}: ${p.message}`)
  }
  // the person's own output is not changed
  const f = await fixtureFiles()
  const piece = JSON.parse(f.get('price-table.json')!)
  piece.root.children[0].style = { [sentence]: { x: 1 } }
  f.set('price-table.json', JSON.stringify(piece))
  const mine = await addTarball(await copyFixture('site-basic'), await tgz(f), {
    from: 'shop@1.0.0',
  })
  assert.ok(!mine.ok && !mine.problems[0]!.message.startsWith(NOTE))
})
