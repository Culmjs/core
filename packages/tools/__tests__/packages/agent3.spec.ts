import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { createMcpServer } from '../../src/mcp/server.ts'
import { folderMcpOptions } from '../../src/cli/main.ts'
import { openProject } from '../../src/folder/project.ts'
import { addPackage } from '../../src/packages/add.ts'
import {
  authoredNames,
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

test('the names a finding may quote are those of the package nodes it lists, and their ancestors in the package, nothing else', async () => {
  const dir = await named({ plan: 'h1', table: 'home' })
  const p = await openProject(dir)
  const names = authoredNames(p.loaded.doc!, p.loaded.map)
  assert.deepEqual(names(['pt1.plan']).sort(), ['h1', 'home'])
  assert.deepEqual(names(['pt1.table']), ['home'])
  // a node of the site, the instance itself, an unknown id: none
  assert.deepEqual(names(['abouttitle']), [])
  assert.deepEqual(names(['pt1']), [])
  assert.deepEqual(names(['nope.x']), [])
  const scrub = scrubFinding(names)
  const mine = {
    nodes: ['abouttitle'],
    message: 'Text "h1" has a word split in "home".',
    fix: 'Shorten "h1".',
  }
  assert.deepEqual(scrub(mine), mine)
  const theirs = scrub({
    nodes: ['pt1.plan'],
    message: 'Text "h1" has a word split.',
    fix: 'Shorten "h1".',
  })
  assert.equal(theirs.message, `Text "${NOTE}h1" has a word split.`)
  assert.equal(theirs.fix, `Shorten "${NOTE}h1".`)
  // only message and fix are touched
  const more = scrub({
    nodes: ['pt1.plan'],
    message: 'x',
    check: '"h1"',
  } as never) as { check: string }
  assert.equal(more.check, '"h1"')
})

test('a package node named like the site (h1, home) changes nothing in what the site says: find, the catalogue and a refusal carry no label', async () => {
  const dir = await named({ plan: 'h1', table: 'home', buy: 'about' })
  const about = join(dir, 'pages/about.json')
  await writeFile(
    about,
    (await readFile(about, 'utf8')).replace(
      '"name": "About title"',
      '"name": "h1"',
    ),
  )
  const { call } = await serve(dir)
  const seen = [
    await call('find', { full: true }),
    await call('find', { text: 'About us' }),
    await call('catalogue', { what: 'guide' }),
    await call('catalogue', { what: 'recipes' }),
    await call('read', { what: 'page', page: 'about' }),
    await call('apply', {
      baseRevision: (await call('describe')).json.revision,
      key: 'bad',
      ops: [{ op: 'setText', tree: { page: 'home' }, id: 'h1', text: 'x' }],
    }),
  ]
  for (const r of seen)
    assert.ok(
      !JSON.stringify(r.json).includes("Package author's note"),
      JSON.stringify(r.json).slice(0, 300),
    )
  assert.ok(
    JSON.stringify(seen[0]!.json).includes('"h1"') ||
      JSON.stringify(seen[0]!.json).includes('h1'),
  )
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
