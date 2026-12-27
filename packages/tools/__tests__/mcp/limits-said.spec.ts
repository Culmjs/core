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
  for (const jsx of [
    '<Site name="Mine" />',
    '<Site name="Mine"><Page path="/" title="Home"></Page></Site>',
  ])
    assert.match(await said(sections, 'write', { jsx }), /"name" in site\.json/)
  assert.match(await said(compact, 'describe', { look: 'x' }), /No plug-in/)
})

test("an operation that is a person's in every profile is not sent to another profile", async () => {
  const { call, revision } = await open({ jsonOps: true }, 40_000)
  for (const op of ['setBackends', 'setOrigins', 'setGrants', 'setAgents']) {
    const r = await call('write', { baseRevision: revision, ops: [{ op }] })
    assert.equal(r.error, true)
    assert.match(
      r.json.problems[0].message,
      new RegExp(`^${op} is a person's change to the project`),
    )
    assert.doesNotMatch(r.json.problems[0].message, /serves/)
  }
})

test('a page over a limit is said once in the sections receipt', async () => {
  const { call, revision } = await open(wrote.sections.more, 1000)
  const r = await call('write', {
    baseRevision: revision,
    ...wrote.sections.args,
  })
  assert.match(r.json.warning, SAYS)
  assert.doesNotMatch(JSON.stringify(r.json.issues), /the ceiling is/)
})

test('the pages written come first and past three pages the rest are only named', async () => {
  const { dir, call, revision } = await open({ jsonOps: true }, 1000)
  const add = await call('write', {
    baseRevision: revision,
    ops: ['a', 'b', 'zed'].map(page => ({
      op: 'addPage',
      page,
      slug: `/${page}`,
      title: page,
    })),
  })
  assert.equal(add.error, false, JSON.stringify(add.json))
  const r = await call('write', {
    baseRevision: add.json.revision,
    page: 'zed',
    ops: [
      {
        op: 'insert',
        node: {
          kind: 'text',
          id: 'zt',
          props: { level: 'p', runs: [{ text: 'z' }] },
        },
      },
    ],
  })
  assert.equal(r.error, false, JSON.stringify(r.json))
  assert.match(r.json.warning, /^The page "zed" is over a limit/)
  assert.equal(r.json.warning.split('does not build').length - 1, 3)
  assert.match(r.json.warning, /3 more pages are over a limit: "/)
  assert.ok(dir)
})

test('the limits op says which pages a lower ceiling leaves over it', async () => {
  const { call, revision } = await open({ jsonOps: true }, 40_000)
  const set = (baseRevision: number, css: number) =>
    call('write', { baseRevision, ops: [{ op: 'limits', css }] })
  const low = await set(revision, 1000)
  assert.equal(low.error, false, JSON.stringify(low.json))
  assert.match(low.json.warning, SAYS)
  const high = await set(low.json.revision, 50_000)
  assert.equal(high.json.warning, undefined, JSON.stringify(high.json))
})

test('one write compiles the site once for its warning', async () => {
  for (const { more, tool, args } of Object.values(wrote)) {
    const dir = await copyFixture('site-basic')
    const options = await folderMcpOptions(dir, await openProject(dir))
    let read = 0
    const { held } = options
    // the warning is the one reader of `held` a folder with a snapshot has: it asks once for each compile
    Object.assign(options, {
      browser: noBrowser,
      ...more,
      held: async () => (read++, held!()),
    })
    const call = await connectClient(createMcpServer(options))
    const { revision } = (await call('describe')).json
    read = 0
    const r = await call(tool, { baseRevision: revision, ...args })
    assert.equal(r.error, false, JSON.stringify(r.json))
    assert.equal(read, 1, tool)
  }
})

test('an icon name no set can have is said in the reply of each profile', async () => {
  const icon = (name: string) => ({
    kind: 'icon',
    id: 'ic',
    props: { name },
  })
  const ways = {
    compact: (name: string) => ({
      page: 'home',
      ops: [{ op: 'insert', node: icon(name) }],
    }),
    sections: (name: string) => ({
      page: 'home',
      append: true,
      jsx: `<Icon id="ic" name={${JSON.stringify(name)}} />`,
    }),
  }
  for (const [profile, args] of Object.entries({
    ...ways,
    full: ways.sections,
  })) {
    const { call, revision } = await open(
      wrote[profile as keyof typeof wrote].more,
      40_000,
    )
    const r = await call('write', {
      baseRevision: revision,
      ...args('a:$(id)'),
    })
    assert.equal(r.error, false, JSON.stringify(r.json))
    // the JSX write of --full lists its warnings
    const said = r.json.warning ?? r.json.warnings?.[0].message
    assert.match(
      said,
      /Its icon "a:\$\(id\)" is not a valid <set>:<name> icon name/,
      profile,
    )
    assert.doesNotMatch(said, /culm add icon/)
  }
})
