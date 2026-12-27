import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { copyFixture } from '../fixtures.ts'
import { folderMcpOptions } from '../../src/mcp/folderOptions.ts'
import { openProject } from '../../src/folder/project.ts'
import { createMcpServer } from '../../src/mcp/server.ts'
import { connectClient } from './serve.ts'

/** No browser can be opened, as on a machine without Chrome: the receipt must still say that the page does not build. */
const noBrowser = {
  version: 'Fake/1',
  newPage: async () => {
    throw new Error('no page')
  },
  close: async () => {},
} as never

async function open(more: object, css: number) {
  const dir = await copyFixture('site-basic')
  await writeFile(
    join(dir, 'culm.json'),
    `{ "plugins": [], "out": "dist", "limits": { "css": ${css} } }`,
  )
  const call = await connectClient(
    createMcpServer(
      Object.assign(await folderMcpOptions(dir, await openProject(dir)), {
        browser: noBrowser,
        ...more,
      }),
    ),
  )
  return { dir, call, revision: (await call('describe')).json.revision }
}

const SAYS =
  /The page "home" is over a limit and does not build: css is \d+, the ceiling is 1000: raise it with limits\.css in culm\.json/

const wrote = {
  compact: {
    more: { jsonOps: true },
    tool: 'write',
    args: { page: 'home', ops: [{ op: 'update', id: 'intro', text: 'Mine' }] },
  },
  sections: {
    more: { sections: true },
    tool: 'write',
    args: {
      page: 'home',
      append: true,
      jsx: '<Text id="mine">Mine</Text>',
    },
  },
  full: {
    more: {},
    tool: 'apply',
    args: {
      key: 'mine',
      ops: [{ op: 'setText', tree: { page: 'home' }, id: 'intro', text: 'M' }],
    },
  },
}

for (const [profile, { more, tool, args }] of Object.entries(wrote))
  test(`${profile}: a write that leaves a page over the CSS limit is kept and says so, one under it does not`, async () => {
    const over = await open(more, 1000)
    const r = await over.call(tool, { baseRevision: over.revision, ...args })
    assert.equal(r.error, false, JSON.stringify(r.json))
    assert.match(r.json.warning, SAYS)
    assert.equal(
      /The limits op changes it too/.test(r.json.warning),
      profile === 'compact',
    )
    assert.match(
      await readFile(join(over.dir, 'pages/home.json'), 'utf8'),
      /"M(ine)?"/,
    )
    const under = await open(more, 40_000)
    const ok = await under.call(tool, { baseRevision: under.revision, ...args })
    assert.equal(ok.error, false, JSON.stringify(ok.json))
    assert.doesNotMatch(JSON.stringify(ok.json), /over a limit/)
  })

test('the compact receipt of a write over the limit is the same when its key is sent again', async () => {
  const { call, revision } = await open({ jsonOps: true }, 1000)
  const write = { baseRevision: revision, key: 'k', ...wrote.compact.args }
  const first = await call('write', write)
  assert.match(first.json.warning, SAYS)
  assert.deepEqual((await call('write', write)).json, first.json)
})

test('what a profile does not do is refused with the name of the one that does it', async () => {
  const compact = await open({ jsonOps: true }, 40_000)
  const sections = await open({ sections: true }, 40_000)
  const said = async (
    { call, revision }: typeof compact,
    tool: string,
    args: object = {},
  ) => {
    const r = await call(tool, { baseRevision: revision, ...args })
    assert.equal(r.error, true, JSON.stringify(r.json))
    return r.json.problems[0].message as string
  }
  assert.match(await said(compact, 'apply'), /culm mcp --full serves it/)
  assert.match(await said(sections, 'apply'), /culm mcp --full serves it/)
  assert.match(await said(sections, 'render'), /without --sections serves it/)
  assert.equal(await said(compact, 'nope'), 'There is no tool "nope".')
  assert.match(await said(sections, 'write', { ops: [] }), /without --sections/)
  assert.match(
    await said(compact, 'write', {
      ops: [{ op: 'theme', value: { text: [] } }],
    }),
    /"styles" in site\.json.*setSiteStyles.*--full/,
  )
  assert.match(
    await said(compact, 'write', {
      ops: [{ op: 'setSiteStyles', styles: {} }],
    }),
    /^Use insert.*setSiteStyles is an operation of apply.*--full/,
  )
  assert.match(
    await said(sections, 'write', { jsx: '<Site name="Mine" />' }),
    /"name" in site\.json/,
  )
  assert.match(await said(compact, 'describe', { look: 'x' }), /No plug-in/)
})
