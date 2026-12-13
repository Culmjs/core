import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { init } from '../../src/cli/init.ts'
import { folderMcpOptions } from '../../src/cli/main.ts'
import { openProject } from '../../src/folder/project.ts'
import { createMcpServer } from '../../src/mcp/server.ts'
import { connectClient } from './serve.ts'

const dirs: string[] = []
after(async () => {
  for (const d of dirs) await rm(d, { recursive: true, force: true })
})

/** The site `culm init` writes, served the way `culm mcp` (or `culm mcp --full`) serves it. */
async function fresh(full: boolean) {
  const dir = await mkdtemp(join(tmpdir(), 'culm-doc-'))
  dirs.push(dir)
  assert.ok((await init(dir)).ok)
  const options = await folderMcpOptions(
    dir,
    await openProject(dir),
    undefined,
    undefined,
    { local: true },
  )
  return connectClient(
    createMcpServer(Object.assign(options, { jsonOps: !full })),
  )
}

test('the write examples of docs/mcp.md are taken by the site culm init writes', async () => {
  const doc = await readFile(
    new URL('../../../../docs/mcp.md', import.meta.url),
    'utf8',
  )
  const writes = [...doc.matchAll(/```json\n([\s\S]*?)```/g)]
    .map(m => JSON.parse(m[1]!) as Record<string, unknown>)
    .filter(b => 'baseRevision' in b)
  // each example that starts at revision 0 is a first write; the ones after it follow on the same site
  const chains: { full: boolean; writes: Record<string, unknown>[] }[] = []
  for (const w of writes) {
    if (w.baseRevision === 0) chains.push({ full: 'html' in w, writes: [] })
    chains.at(-1)!.writes.push(w)
  }
  assert.deepEqual(
    chains.map(c => c.writes.length),
    [2, 1, 2],
  )
  for (const chain of chains) {
    const call = await fresh(chain.full)
    let revision = (await call('describe')).json.revision as number
    for (const w of chain.writes) {
      const r = await call('write', { ...w, baseRevision: revision })
      assert.ok(!r.error, JSON.stringify(r.json))
      revision = r.json.revision
    }
  }
})
