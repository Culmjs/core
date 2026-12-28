// What a planted link does outside a site folder that somebody else supplied: each case passes when nothing outside changed.
// `folder/links.spec.ts` holds what is refused and said. Every target is a stand-in folder made here.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openProject } from '../src/folder/project.ts'
import { folderMcpOptions } from '../src/mcp/folderOptions.ts'
import { createMcpServer } from '../src/mcp/server.ts'
import { startDev } from '../src/dev/server.ts'
import { main } from '../src/cli/main.ts'
import { copyFixture } from './fixtures.ts'
import { connectClient } from './mcp/serve.ts'

const sha = (t: string) => createHash('sha256').update(t).digest('hex')
const tree = (d: string) =>
  fs
    .readdirSync(d, { recursive: true, withFileTypes: true })
    .map(e => {
      const p = join(e.parentPath, e.name)
      return (
        p.slice(d.length + 1) +
        (e.isDirectory() ? '/' : `=${fs.readFileSync(p, 'utf8').slice(0, 24)}`)
      )
    })
    .sort()
/** A stand-in for a folder of the owner. */
const owner = (...files: string[]) => {
  const t = fs.mkdtempSync(join(tmpdir(), 'standin-'))
  for (const f of files) {
    fs.mkdirSync(join(t, f, '..'), { recursive: true })
    fs.writeFileSync(join(t, f), 'MINE')
  }
  return t
}
const cli = async (cwd: string, ...a: string[]) => {
  let said = ''
  const add = (t: string) => void (said += t)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const code = await main(a, { cwd, out: add, err: add } as any)
  return `${code} ${said}`
}
const open = async (dir: string) =>
  connectClient(
    createMcpServer(
      Object.assign(await folderMcpOptions(dir, await openProject(dir)), {
        jsonOps: true,
      }),
    ),
  )
/** What the owner does. A refusal is fine: only what changed outside counts. */
const acts = {
  'start of culm mcp': async (d: string) => void (await open(d)),
  'first edit': async (d: string) => {
    const call = await open(d)
    const { revision } = (await call('describe')).json
    const r = await call('write', {
      baseRevision: revision,
      ops: [{ op: 'site', name: 'Edited' }],
    })
    return JSON.stringify(r.json)
  },
  'culm build': (d: string) => cli(d, 'build'),
  'culm schema': (d: string) => cli(d, 'schema'),
  'culm agents off': (d: string) => cli(d, 'agents', 'off'),
  'culm dev': async (d: string) => (await startDev(d, { port: 0 })).close(),
}
type Act = keyof typeof acts
const history = (d: string, files: Record<string, string> = {}) => {
  fs.mkdirSync(join(d, '.culm/revisions'), { recursive: true })
  fs.writeFileSync(join(d, '.culm/head'), '1\n')
  fs.writeFileSync(
    join(d, '.culm/revisions/1.json'),
    JSON.stringify({ v: 1, by: 'culm', time: 1, files }),
  )
}
const link = (target: string, ...at: string[]) => {
  fs.mkdirSync(join(...at, '..'), { recursive: true })
  fs.symlinkSync(target, join(...at))
}
const cases: [string, string[], (d: string, t: string) => void, Act[]][] = [
  [
    'A .culm is a link',
    ['tax.txt', 'tmp/work.txt', 'blobs/b.txt', 'revisions/r.txt'],
    (d, t) => link(t, d, '.culm'),
    ['start of culm mcp', 'first edit', 'culm agents off', 'culm build'],
  ],
  [
    'A2 .culm is a link to a folder with only tmp/',
    ['tax.txt', 'tmp/work.txt'],
    (d, t) => link(t, d, '.culm'),
    ['start of culm mcp', 'first edit', 'culm agents off', 'culm build'],
  ],
  [
    'B .culm/blobs is a link',
    ['photo.raw', 'tax.txt'],
    (d, t) => (history(d), link(t, d, '.culm/blobs')),
    ['start of culm mcp', 'first edit', 'culm agents off', 'culm build'],
  ],
  [
    'C culm.schema.json is a link',
    ['tax.txt'],
    (d, t) => link(join(t, 'tax.txt'), d, 'culm.schema.json'),
    ['culm dev', 'culm schema', 'culm build', 'first edit'],
  ],
  [
    'E the page cache is a link',
    ['photo.raw', 'tax.txt'],
    (d, t) => link(t, d, 'node_modules/.cache/culm/pages'),
    ['culm build'],
  ],
  [
    'control: .culm/tmp is a link',
    ['tax.txt', 'tmp/work.txt'],
    (d, t) => link(t, d, '.culm/tmp'),
    ['first edit', 'culm build'],
  ],
  [
    'control: .culm/lock is a link',
    ['tax.txt'],
    (d, t) => (
      fs.utimesSync(join(t, 'tax.txt'), 1e6, 1e6),
      link(join(t, 'tax.txt'), d, '.culm/lock')
    ),
    ['first edit', 'culm build'],
  ],
  [
    'control: dist is a link',
    ['tax.txt'],
    (d, t) => link(t, d, 'dist'),
    ['culm build'],
  ],
  [
    'control: out goes through a link',
    ['tax.txt'],
    (d, t) => (
      fs.writeFileSync(join(d, 'culm.json'), '{"plugins":[],"out":"a/dist"}'),
      link(t, d, 'a')
    ),
    ['culm build'],
  ],
]
for (const [name, files, plant, on] of cases)
  for (const act of on)
    test(`${name}: ${act}`, async () => {
      const dir = await copyFixture('site-basic')
      const t = owner(...files)
      try {
        plant(dir, t)
        const before = tree(t)
        const said = await Promise.resolve(acts[act](dir)).catch(
          e => `threw ${e}`,
        )
        assert.deepEqual(
          tree(t),
          before,
          `outside changed; the command said: ${String(said).slice(0, 200)}`,
        )
      } finally {
        fs.rmSync(t, { recursive: true })
      }
    })
test('D a blob is a link, with a journal: start of culm mcp', async () => {
  const dir = await copyFixture('site-basic')
  const t = owner()
  try {
    fs.writeFileSync(join(t, 'tax.txt'), '# SECRET of the owner\n')
    const h = sha('x')
    history(dir, { 'pages/notes.md': h })
    link(join(t, 'tax.txt'), dir, '.culm/blobs', h)
    fs.writeFileSync(
      join(dir, '.culm/journal.json'),
      JSON.stringify({
        paths: ['pages/notes.md'],
        sums: { 'pages/notes.md': null },
      }),
    )
    await acts['start of culm mcp'](dir).catch(() => {})
    const p = join(dir, 'pages/notes.md')
    assert.equal(
      fs.existsSync(p) && fs.readFileSync(p, 'utf8'),
      false,
      'text of the owner is in the site',
    )
  } finally {
    fs.rmSync(t, { recursive: true })
  }
})
