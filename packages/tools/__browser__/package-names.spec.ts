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
      await ask('render', {
        page: 'about',
        format: 'png',
        width: 390,
        height: 600,
      })
      await ask('render', { page: 'about', id: 'pt1.plan', format: 'svg' })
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
