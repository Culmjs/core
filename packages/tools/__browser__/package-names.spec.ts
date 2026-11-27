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
    const server = createMcpServer({
      ...(await folderMcpOptions(dir, project)),
      ...profile,
    })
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
