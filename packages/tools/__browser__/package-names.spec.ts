import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { folderMcpOptions } from '../src/cli/main.ts'
import { openProject } from '../src/folder/project.ts'
import { createMcpServer } from '../src/mcp/server.ts'
import { approvePackage } from '../src/packages/approve.ts'
import { NOTE } from '../src/packages/facts.ts'
import { bindShop, useShop, withShop, yes } from '../__tests__/packages/shop.ts'
import { fixtureFiles } from '../__tests__/packages/kit.ts'
import { connectClient } from '../__tests__/mcp/serve.ts'

/** A package whose text node has a very long word in a narrow column, so measuring it finds something, and a marker in the node's name. */
async function marked() {
  const f = await fixtureFiles()
  const piece = JSON.parse(f.get('price-table.json')!)
  piece.root.children[0].name = `ZQ2NODENAME ${'x'.repeat(70)} ZQ2NODENAMETAIL`
  piece.root.children[0].props.runs[0].text = 'W'.repeat(400)
  f.set('price-table.json', JSON.stringify(piece))
  const dir = await withShop(f)
  await bindShop(dir)
  await useShop(dir)
  // a node of the site itself that the same check finds, to show its name is not touched
  const about = join(dir, 'pages/about.json')
  await writeFile(
    about,
    (await readFile(about, 'utf8')).replace(
      '"children": [',
      `"children": [ { "id": "own", "kind": "text", "name": "OWNNAME ${'y'.repeat(70)}", "props": { "level": "p", "runs": [{ "text": "${'V'.repeat(400)}" }] } },`,
    ),
  )
  assert.ok((await approvePackage(dir, 'shop', yes)).ok)
  return dir
}

test('measure and render never quote a package node name beyond its labelled, cut form, in any profile; the names of the site stay', async () => {
  const dir = await marked()
  assert.deepEqual((await openProject(dir)).loaded.problems, [])
  for (const profile of [{}, { jsonOps: true }, { sections: true }] as const) {
    const project = await openProject(dir)
    const server = createMcpServer(
      Object.assign(await folderMcpOptions(dir, project), {
        ...profile,
      }),
    )
    const call = await connectClient(server)
    const seen: string[] = []
    const ask = async (name: string, args: Record<string, unknown> = {}) => {
      const r = await call(name, args)
      seen.push(JSON.stringify(r.json))
      return r
    }
    await ask('measure', {})
    await ask('measure', { classes: [1, 2, 3] })
    if (!('sections' in profile)) {
      // the renders really run: the page, and a node of the package by the id the page gives it
      for (const [args, out] of [
        [{ page: 'about', width: 390, height: 600 }, 'renders/page.png'],
        [{ page: 'about', id: 'pt1.plan' }, 'renders/node.png'],
      ] as const) {
        const r = await ask('render', { ...args, format: 'png', out })
        assert.equal(r.error, false, JSON.stringify(r.json))
        assert.equal(r.json.ok, true, JSON.stringify(r.json))
        assert.ok(r.json.bytes > 0)
        const text = JSON.stringify(r.json.findings)
        assert.ok(!text.includes('ZQ2NODENAMETAIL'), text)
        if (out.includes('page'))
          assert.ok(text.includes(`"${NOTE}`), `${out} ${text}`)
      }
    }
    const all = seen.join('\n')
    assert.ok(!all.includes('ZQ2NODENAMETAIL'), JSON.stringify(profile))
    assert.ok(
      !all.includes(`ZQ2NODENAME ${'x'.repeat(70)}`),
      JSON.stringify(profile),
    )
    // the findings are real: they quote the node, as the labelled form
    assert.ok(
      all.includes(`"${NOTE}ZQ2NODENAME`),
      `${JSON.stringify(profile)} ${all.slice(0, 600)}`,
    )
    assert.ok(
      all.includes('OWNNAME'),
      'a name of the site itself is quoted as before',
    )
  }
})

test('a reply that scrubs names stays inside the cap: many package nodes with findings, measured with and without classes', async () => {
  const f = await fixtureFiles()
  const piece = JSON.parse(f.get('price-table.json')!)
  piece.root.children.push(
    ...Array.from({ length: 60 }, (_, i) => ({
      id: `t${i}`,
      kind: 'button',
      name: `n${i}`,
      props: { label: 'Buy', link: { url: 'https://shop.example/buy' } },
    })),
  )
  f.set('price-table.json', JSON.stringify(piece))
  const dir = await withShop(f)
  await bindShop(dir)
  await useShop(dir)
  assert.ok((await approvePackage(dir, 'shop', yes)).ok)
  const project = await openProject(dir)
  assert.deepEqual(project.loaded.problems, [])
  // connectClient asserts that no reply is longer than the cap
  const call = await connectClient(
    createMcpServer(await folderMcpOptions(dir, project)),
  )
  for (const args of [{}, { classes: [1, 2, 3] }, { classes: [3] }]) {
    const r = await call('measure', args)
    assert.equal(r.error, false, JSON.stringify(r.json).slice(0, 300))
    if ('classes' in args) {
      assert.ok(
        r.json.findings.length > 0,
        JSON.stringify(r.json).slice(0, 400),
      )
      assert.ok(JSON.stringify(r.json.findings).includes(NOTE))
    }
  }
})

/** Measures `dir` over MCP at every class and returns what the findings say, as one text. */
async function findingsText(dir: string) {
  const call = await connectClient(
    createMcpServer(await folderMcpOptions(dir, await openProject(dir))),
  )
  const r = await call('measure', {
    pages: ['about'],
    classes: [1, 2, 3],
  })
  assert.equal(r.error, false, JSON.stringify(r.json).slice(0, 300))
  return JSON.stringify(r.json.findings)
}

test('a message that names the package part a site node sits in (slot children) never quotes the part as the author wrote it', async () => {
  const f = await fixtureFiles()
  const piece = JSON.parse(f.get('price-table.json')!)
  const row = `ZQSLOT ${'r'.repeat(60)} ZQSLOTTAIL`
  piece.root.children.push({ id: 'row', kind: 'row', name: row, children: [] })
  piece.settings.push({ key: 'body', label: 'Body', type: 'slot', part: 'row' })
  f.set('price-table.json', JSON.stringify(piece))
  const dir = await withShop(f)
  await bindShop(dir)
  const about = join(dir, 'pages/about.json')
  const kid = (id: string, label: string) =>
    `{ "id": "${id}", "kind": "button", "name": "Same", "props": { "label": "${label}", "link": { "url": "/about" } } }`
  await writeFile(
    about,
    (await readFile(about, 'utf8')).replace(
      '"children": [',
      `"children": [ { "use": "shop/price-table", "id": "pt1", "children": [ ${kid('k1', 'A')}, ${kid('k2', 'A'.repeat(18))}, ${kid('k3', 'A'.repeat(60))} ] },`,
    ),
  )
  assert.ok((await approvePackage(dir, 'shop', yes)).ok)
  const project = await openProject(dir)
  assert.deepEqual(project.loaded.problems, [])
  const text = await findingsText(dir)
  // the finding is there, about the site's children, and it names the part
  assert.ok(/items in Row/.test(text), text.slice(0, 600))
  assert.ok(!text.includes('ZQSLOTTAIL'), text)
  assert.ok(text.includes(`Row \\"${NOTE}ZQSLOT`), text.slice(0, 600))
})

test('a component used inside a package component is the package too: its node names are labelled in a finding', async () => {
  const f = await fixtureFiles()
  const piece = JSON.parse(f.get('price-table.json')!)
  piece.root.children.push({ use: 'inner.json', id: 'inner' })
  f.set('price-table.json', JSON.stringify(piece))
  f.set(
    'inner.json',
    JSON.stringify({
      name: 'Inner',
      root: {
        id: 'iroot',
        kind: 'column',
        name: 'Inner root',
        children: [
          {
            id: 'itext',
            kind: 'button',
            name: `ZQINNER ${'i'.repeat(60)} ZQINNERTAIL`,
            props: { label: 'Go', link: { url: 'https://shop.example/go' } },
          },
        ],
      },
    }),
  )
  const dir = await withShop(f)
  await bindShop(dir)
  await useShop(dir)
  assert.ok((await approvePackage(dir, 'shop', yes)).ok)
  const project = await openProject(dir)
  assert.deepEqual(project.loaded.problems, [])
  const text = await findingsText(dir)
  assert.ok(text.includes('pt1.inner.itext'), text.slice(0, 600))
  assert.ok(!text.includes('ZQINNERTAIL'), text)
  assert.ok(text.includes(`"${NOTE}ZQINNER`), text.slice(0, 600))
})

const touch = (id: string) => [
  { op: 'insert', node: { kind: 'text', id, text: 'Touched' } },
]

test('a write that asks for its measurement and a read shows package node names as measure does, and redacted', async () => {
  const dir = await marked()
  const project = await openProject(dir)
  const call = await connectClient(
    createMcpServer(
      Object.assign(await folderMcpOptions(dir, project), {
        jsonOps: true,
      }),
    ),
  )
  const base = (await call('describe')).json.revision as number
  const w = await call('write', {
    baseRevision: base,
    page: 'about',
    ops: [
      ...touch('zztouch'),
      { op: 'update', id: 'pt1', slot: { align: 'center' } },
    ],
    measure: { classes: [1, 2, 3] },
    read: true,
  })
  assert.equal(w.error, false, JSON.stringify(w.json).slice(0, 400))
  const all = JSON.stringify(w.json)
  assert.ok(!all.includes('ZQ2NODENAMETAIL'), all.slice(0, 600))
  assert.ok(!all.includes(`ZQ2NODENAME ${'x'.repeat(70)}`))
  // the findings are real, and they are what measure says since the revision before
  assert.ok(all.includes(`"${NOTE}ZQ2NODENAME`), all.slice(0, 600))
  const sep = await call('measure', {
    since: base,
    pages: ['about'],
    classes: [1, 2, 3],
  })
  assert.deepEqual(w.json.measure.findings, sep.json.findings)
  assert.equal(w.json.read[0].id, 'zztouch')
  // the use of the package the write changed is shown as find shows it, without what its author wrote
  const used = w.json.read.find((n: { id: string }) => n.id === 'pt1')
  assert.ok(used, JSON.stringify(w.json.read).slice(0, 400))
  assert.deepEqual(used, (await call('find', { id: 'pt1' })).json.matches[0])
  assert.ok(!JSON.stringify(w.json.read).includes('ZQ2NODENAME'))
})

test('a write reply with many package nodes with findings and a read stays inside the cap', async () => {
  const f = await fixtureFiles()
  const piece = JSON.parse(f.get('price-table.json')!)
  piece.root.children.push(
    ...Array.from({ length: 60 }, (_, i) => ({
      id: `t${i}`,
      kind: 'button',
      name: `n${i}`,
      props: { label: 'Buy', link: { url: 'https://shop.example/buy' } },
    })),
  )
  f.set('price-table.json', JSON.stringify(piece))
  const dir = await withShop(f)
  await bindShop(dir)
  await useShop(dir)
  assert.ok((await approvePackage(dir, 'shop', yes)).ok)
  const project = await openProject(dir)
  // connectClient asserts that no reply is longer than the cap
  const call = await connectClient(
    createMcpServer(
      Object.assign(await folderMcpOptions(dir, project), {
        jsonOps: true,
      }),
    ),
  )
  const w = await call('write', {
    baseRevision: (await call('describe')).json.revision,
    page: 'about',
    ops: touch('zztouch'),
    // every page, so the states each page skips are in the reply too
    measure: { classes: [1, 2, 3], pages: ['home', 'menu', 'about'] },
    read: true,
  })
  assert.equal(w.error, false, JSON.stringify(w.json).slice(0, 400))
  assert.ok(w.json.measure.findings.length > 0)
  assert.ok(JSON.stringify(w.json.measure.findings).includes(NOTE))
})
