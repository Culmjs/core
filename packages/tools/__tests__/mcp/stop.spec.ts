import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { openProject } from '../../src/folder/project.ts'
import { folderMcpOptions } from '../../src/mcp/folderOptions.ts'
import { createMcpServer } from '../../src/mcp/server.ts'
import { copyFixture } from '../fixtures.ts'
import { fakeChrome } from '../measure/fakeChrome.ts'

// what ends a call before its answer: a cancel, a client that leaves, a signal
const own = await mkdtemp(join(tmpdir(), 'culm-stop-'))
after(() => rm(own, { recursive: true, force: true }))
const skip = process.platform === 'win32' && 'the stand-in Chrome is a script'

async function until(what: string, holds: () => Promise<boolean>) {
  for (const from = performance.now(); performance.now() - from < 30_000;) {
    if (await holds()) return
    await new Promise(r => setTimeout(r, 20))
  }
  assert.fail(`never: ${what}`)
}
/** A Chrome whose pages never load. */
const stuck = () => fakeChrome(own, `on['Page.navigate'] = () => {}`)
const TITLE = 'Changed while leaving'
const write = (baseRevision: number, more = {}) => ({
  baseRevision,
  page: 'about',
  ops: [{ op: 'update', id: 'abouttitle', text: TITLE }],
  ...more,
})
const written = async (dir: string) =>
  (await readFile(join(dir, 'pages/about.json'), 'utf8')).includes(TITLE)

/** A client in this process whose calls can be cancelled. */
async function linked(executable: string) {
  const dir = await copyFixture('site-basic')
  const options = await folderMcpOptions(
    dir,
    await openProject(dir),
    executable,
    undefined,
    { local: true },
  )
  const server = createMcpServer({ ...options, jsonOps: true })
  const [a, b] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'test', version: '0' })
  await Promise.all([server.connect(b), client.connect(a)])
  const start = (name: string, args = {}) => {
    const c = new AbortController()
    const ended = client
      .callTool({ name, arguments: args }, undefined, { signal: c.signal })
      .then(
        r => JSON.parse((r.content as { text: string }[])[0]!.text),
        () => undefined,
      )
    return { cancel: () => c.abort(), ended }
  }
  return { dir, client, start }
}

for (const [name, args] of [
  ['measure', {}],
  ['render', { page: 'home', out: 'a.png' }],
] as const)
  test(
    `a cancelled ${name} ends its Chrome within two seconds, and the server goes on`,
    {
      skip,
    },
    async () => {
      const chrome = await stuck()
      const { client, start } = await linked(chrome.executable)
      const call = start(name, args)
      await until(
        'Chrome is loading a page',
        async () => (await chrome.sent('Page.navigate')) > 0,
      )
      const from = performance.now()
      call.cancel()
      await until('Chrome is gone', async () => !(await chrome.count()).open)
      assert.ok(performance.now() - from < 2000)
      const found = await start('find', { id: 'abouttitle' }).ended
      assert.equal(found.matches.length, 1)
      assert.equal((await chrome.count()).started, 1)
      await client.close()
    },
  )

test(
  'at most two Chromes are open: a call over that waits, can be cancelled as it waits, and gets the next turn',
  {
    skip,
  },
  async () => {
    const chrome = await stuck()
    const { client, start } = await linked(chrome.executable)
    const calls = [
      start('measure'),
      start('render', { page: 'home', out: 'a.png' }),
    ]
    await until('two are open', async () => (await chrome.count()).open === 2)
    calls.push(start('measure'), start('measure'))
    // these have had the time to open one
    await start('describe').ended
    await new Promise(r => setTimeout(r, 1000))
    assert.deepEqual(await chrome.count(), { started: 2, open: 2 })
    calls[2]!.cancel()
    calls[0]!.cancel()
    calls[1]!.cancel()
    await until('the last has its turn', async () => {
      const { started, open } = await chrome.count()
      return started === 3 && open === 1
    })
    calls[3]!.cancel()
    await until('all are gone', async () => !(await chrome.count()).open)
    assert.equal((await chrome.count()).started, 3)
    await client.close()
  },
)

test(
  'a write cancelled in its measure stays written, and Chrome is ended',
  {
    skip,
  },
  async () => {
    const chrome = await stuck()
    const { dir, client, start } = await linked(chrome.executable)
    const { revision } = await start('describe').ended
    const call = start('write', write(revision, { measure: true }))
    await until(
      'its measure runs',
      async () => (await chrome.sent('Page.navigate')) > 0,
    )
    call.cancel()
    await until('Chrome is gone', async () => !(await chrome.count()).open)
    assert.equal(await written(dir), true)
    const found = await start('find', { id: 'abouttitle' }).ended
    assert.equal(found.revision, revision + 1)
    await client.close()
  },
)
