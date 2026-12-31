import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Registry } from '@culmjs/core'
import { copyFixture } from '../fixtures.ts'
import { folderMcpOptions } from '../../src/mcp/folderOptions.ts'
import { loadFolder } from '../../src/folder/load.ts'
import { openProject } from '../../src/folder/project.ts'
import { createMcpServer } from '../../src/mcp/server.ts'
import { connectClient, files } from './serve.ts'

const mine = { op: 'update', id: 'intro', text: 'Mine' }

/** A compact session; `between` runs after a write has planned its batch, before the head is read again or once it was. */
async function open(
  between: (dir: string) => Promise<void> = async () => {},
  when: 'before the head is read again' | 'after' = 'after',
) {
  const dir = await copyFixture('site-basic')
  const options = await folderMcpOptions(dir, await openProject(dir))
  const { fetch, store } = options
  let heads = Infinity
  Object.assign(options, {
    jsonOps: true,
    fetch: async (...a: Parameters<typeof fetch>) => {
      if (heads < Infinity && when === 'after') await between(dir)
      return fetch(...a)
    },
    store: {
      ...store,
      head: async (site: string) => {
        if (heads++ === 1 && when !== 'after') await between(dir)
        return store.head(site)
      },
    },
  })
  const call = await connectClient(createMcpServer(options))
  const write = (baseRevision: number, ...ops: object[]) =>
    call('write', { baseRevision, page: 'home', ops })
  return {
    dir,
    registry: options.registry,
    write,
    revision: (await call('describe')).json.revision as number,
    interfere: () => void (heads = 0),
  }
}
const edit = async (dir: string, file: string, from: string, to: string) => {
  const text = await readFile(join(dir, file), 'utf8')
  assert.ok(text.includes(from), `${file} holds ${from}`)
  await writeFile(join(dir, file), text.replace(from, to))
}

for (const [what, change] of Object.entries({
  'the page written': (dir: string) =>
    edit(dir, 'pages/home.json', '"title": "', '"title": "By hand '),
  'the page written, commented': (dir: string) =>
    edit(dir, 'pages/home.json', '{', '{ // by hand\n'),
  'site.json': (dir: string) =>
    edit(dir, 'site.json', '"name": "', '"name": "By hand '),
  'culm.json': (dir: string) => edit(dir, 'culm.json', '{', '{ // by hand\n'),
  'a page that no longer parses': (dir: string) =>
    edit(dir, 'pages/home.json', '{', '{{'),
}))
  for (const [history, when] of [
    [false, 'after'],
    [true, 'after'],
    [false, 'before the head is read again'],
    [true, 'before the head is read again'],
  ] as const)
    test(`${what} saved by hand between the plan and the commit (${when}) refuses the write, ${history ? 'with' : 'without'} a history`, async () => {
      let after: Record<string, string> = {}
      const s = await open(async dir => {
        await change(dir)
        after = await files(dir)
      }, when)
      let { revision } = s
      if (history) {
        const first = await s.write(revision, { ...mine, text: 'First' })
        assert.equal(first.error, false, JSON.stringify(first.json))
        revision = first.json.revision
      }
      s.interfere()
      const r = await s.write(revision, mine)
      assert.equal(r.error, true, JSON.stringify(r.json))
      assert.ok(after['pages/home.json'], 'the hand edit was made')
      assert.deepEqual(await files(s.dir), after)
    })

test('the read after a write gives what a new session reads, and sees a save by hand', async () => {
  const s = await open()
  const r = await s.write(s.revision, mine)
  assert.equal(r.error, false, JSON.stringify(r.json))
  const read = async (registry: Registry) => {
    const l = await loadFolder(s.dir, registry)
    return { ...l, map: l.map.locate({ page: 'home' }, 'intro', 'kind') }
  }
  const kept = await read(s.registry)
  assert.deepEqual(kept, await read((await openProject(s.dir)).registry))
  assert.match(JSON.stringify(kept.doc), /Mine/)
  await edit(s.dir, 'pages/home.json', 'Mine', 'By hand')
  assert.match(JSON.stringify((await read(s.registry)).doc), /By hand/)
})
