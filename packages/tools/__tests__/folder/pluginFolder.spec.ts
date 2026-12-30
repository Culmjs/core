import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { copyFixture } from '../fixtures.ts'
import { main } from '../../src/cli/main.ts'
import { startDev } from '../../src/dev/server.ts'
import { openProject } from '../../src/folder/project.ts'

const source = (word: string) => `
import { word } from './word.ts'
import { readFileSync } from 'node:fs'
type Props = { label: string }
const beside: string = readFileSync(new URL('./beside.txt', import.meta.url), 'utf8')
const props: Props = { label: word + beside }
export default {
  name: 'acme', version: 1, api: [2], runs: ['load', 'edit', 'build'], trust: 'declarative',
  blocks: [{
    id: 'note', version: 1, name: 'Note', category: 'Text', icon: 'text', description: 'A note', keywords: [],
    settings: [], looks: [{ id: 'plain', name: 'Plain', tree: { id: 'n', kind: 'text', name: 'Note', slot: {}, props: { level: 'p', runs: [{ text: props.label }] } } }],
  }],
}
// ${word}
`
/** A site with a plug-in being written inside it, in TypeScript and in two files, whose block the about page shows. */
async function ground(t: TestContext, plugins: string[] = []) {
  const dir = await copyFixture('site-basic')
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const put = (file: string, text: string) => {
    mkdirSync(join(dir, file, '..'), { recursive: true })
    writeFileSync(join(dir, file), text)
  }
  mkdirSync(join(dir, 'node_modules'))
  put('culm.json', JSON.stringify({ plugins }))
  const about = readFileSync(join(dir, 'pages/about.json'), 'utf8')
  put(
    'pages/about.json',
    about.replace(
      '"children": [',
      '"children": [{ "block": "note", "id": "acme1" },',
    ),
  )
  put(
    'plugin/package.json',
    '{ "name": "acme", "version": "0.1.0", "exports": "./index.ts" }',
  )
  put('plugin/index.ts', source('one'))
  put('plugin/word.ts', "export const word: string = 'First '")
  put('plugin/beside.txt', 'beside')
  return { dir, put }
}
const run = async (dir: string, ...args: string[]) => {
  let out = ''
  let err = ''
  const code = await main(args, {
    cwd: dir,
    out: s => void (out += s),
    err: s => void (err += s),
  })
  return { code, out, err }
}

test('a plug-in in TypeScript inside the project runs from --plugin, after those of culm.json or in place of the one of its name', async t => {
  for (const listed of [[], ['acme']]) {
    const { dir } = await ground(t, listed)
    const p = await openProject(dir, { plugins: ['./plugin'] })
    assert.deepEqual(p.loaded.problems, [])
    assert.deepEqual(
      p.plugins.loaded.map(x => [x.name, x.npmVersion]),
      [['acme', '0.1.0']],
    )
    assert.ok(p.registry.block('note'))
    const r = await run(dir, 'build', '--plugin', './plugin')
    assert.equal(r.code, 0, r.err)
    assert.match(
      r.err,
      /^Running the plug-in in \.\/plugin with your rights\.$/m,
    )
  }
})

test(
  'a pipe that a link in the folder of a plug-in leads to is not read',
  { timeout: 20_000 },
  async t => {
    const { dir } = await ground(t)
    execFileSync('mkfifo', [join(dir, 'pipe')])
    symlinkSync('../pipe', join(dir, 'plugin/data.txt'))
    symlinkSync('../gone', join(dir, 'plugin/gone.txt'))
    const p = await openProject(dir, { plugins: ['./plugin'] })
    assert.deepEqual(p.loaded.problems, [])
  },
)

test('culm.json still cannot name a plug-in inside the project, and only dev, build and check take --plugin', async t => {
  const { dir, put } = await ground(t, ['./plugin'])
  const r = await run(dir, 'build')
  assert.equal(r.code, 1)
  assert.match(r.err, /"\.\/plugin" is not a package name/)
  put('culm.json', '{ "plugin": ["./plugin"] }')
  assert.match((await run(dir, 'build')).err, /No block "note"/)
  for (const command of [['mcp'], ['schema'], ['render', 'home']]) {
    const no = await run(dir, ...command, '--plugin', './plugin')
    assert.equal(no.code, 2)
    assert.match(no.err, new RegExp(`culm ${command[0]} has no --plugin\\.`))
  }
})

test('--plugin says what is missing, and where a mistake is', async t => {
  const { dir, put } = await ground(t, ['acme'])
  const said = async (folder: string) =>
    (await openProject(dir, { plugins: [folder] })).loaded.problems.filter(
      p => !/"note"/.test(p.message),
    )
  assert.deepEqual(
    (await said('./gone')).map(p => p.message)[0],
    './gone has no package.json with an entry.',
  )
  put('empty/package.json', '{ "exports": { "./sub": "./x.js" } }')
  assert.equal(
    (await said('./empty'))[0]!.message,
    './empty has no package.json with an entry.',
  )
  put('plugin/word.ts', "export const word: string = 'x'\nexport const = 1")
  const [bad, ...rest] = await said('./plugin')
  assert.match(bad!.message, /^The plug-in in \.\/plugin was refused: /)
  assert.deepEqual([bad!.file, bad!.line], ['plugin/word.ts', 2])
  // and not that "acme" is not installed as well
  assert.deepEqual(rest, [])
  put('plugin/word.ts', "throw new Error('boom')\nexport const word = ''")
  assert.match((await said('./plugin'))[0]!.message, /refused: boom$/)
  rmSync(join(dir, 'node_modules'), { recursive: true })
  assert.equal(
    (await said('./plugin'))[0]!.message,
    '--plugin needs a node_modules folder in the project: run npm install.',
  )
})

test('culm dev loads the plug-in again on a save; with a mistake in it the last good pages stay', async t => {
  const { dir, put } = await ground(t)
  const dev = await startDev(dir, { port: 0, plugins: ['./plugin'] })
  t.after(() => dev.close())
  const about = async () => (await fetch(`${dev.url}/about`)).text()
  assert.match(await about(), />First beside</)
  const events: string[] = []
  const stop = new AbortController()
  t.after(() => stop.abort())
  const stream = await fetch(`${dev.url}/__culm/events`, {
    signal: stop.signal,
  })
  void (async () => {
    const from = stream.body!.getReader()
    for (let r = await from.read(); !r.done; r = await from.read())
      events.push(Buffer.from(r.value).toString())
  })().catch(() => {})
  const until = async (re: RegExp) => {
    for (let i = 0; i < 200 && !re.test(events.join('')); i++)
      await new Promise(r => setTimeout(r, 50))
    assert.match(events.join(''), re)
    events.length = 0
  }
  await new Promise(r => setTimeout(r, 200))
  events.length = 0
  put('plugin/word.ts', "export const word: string = 'Second '")
  await until(/event: reload/)
  assert.match(await about(), />Second beside</)
  // a file the plug-in reads itself is part of no bundle
  put('plugin/beside.txt', 'the data')
  await until(/event: reload/)
  assert.match(await about(), />Second the data</)
  put('plugin/word.ts', 'export const word: string =')
  await until(/event: problems[\s\S]*The plug-in in \.\/plugin was refused/)
  assert.match(await about(), />Second the data</)
})

test('one save is not reloaded for ever when the plug-in writes in its own folder as it loads', async t => {
  for (const [what, most, write] of [
    ['the same text', 2, "writeFileSync(at, '{}')"],
    ['another text each time', 3, 'writeFileSync(at, `${performance.now()}`)'],
    [
      'another text, a little later',
      3,
      'setTimeout(() => writeFileSync(at, `${performance.now()}`), 100)',
    ],
    [
      'another text, and throws',
      3,
      "writeFileSync(at, `${performance.now()}`); throw new Error('boom ' + performance.now())",
    ],
  ] as [string, number, string][]) {
    const { dir, put } = await ground(t)
    const dev = await startDev(dir, { port: 0, plugins: ['./plugin'] })
    const stop = new AbortController()
    const events: string[] = []
    const stream = await fetch(`${dev.url}/__culm/events`, {
      signal: stop.signal,
    })
    void (async () => {
      const from = stream.body!.getReader()
      for (let r = await from.read(); !r.done; r = await from.read())
        events.push(Buffer.from(r.value).toString())
    })().catch(() => {})
    const quiet = async (ms: number) => {
      await new Promise(r => setTimeout(r, ms))
      return (
        events
          .splice(0)
          .join('')
          .match(/event: /g)?.length ?? 0
      )
    }
    // a busy computer takes longer than an idle one: the first reload is waited for, up to 15 s, and the count ends 2 s after the last
    const reloads = async () => {
      let n = 0
      for (let i = 0; i < 150 && !n; i++) n = await quiet(100)
      for (let more = n; more && n <= most; n += more) more = await quiet(2000)
      return n
    }
    try {
      await quiet(300)
      put(
        'plugin/word.ts',
        `import { writeFileSync } from 'node:fs'
const at = new URL('./generated.json', import.meta.url)
${write}
export const word: string = 'Second '`,
      )
      const n = await reloads()
      assert.ok(n >= 1 && n <= most, `${what}: ${n} reloads`)
      // and the next save is still seen
      put('plugin/word.ts', "export const word: string = 'Third '")
      assert.ok((await reloads()) >= 1, what)
      put('plugin/beside.txt', what)
      assert.ok((await reloads()) >= 1, what)
      assert.match(
        await (await fetch(`${dev.url}/about`)).text(),
        new RegExp(`>Third ${what}<`),
      )
    } finally {
      stop.abort()
      await dev.close()
    }
  }
})

/** A folder with nothing but a plug-in in it: one block, whose size setting reads the size of its text. */
const alone = async (
  t: TestContext,
  entry: string,
): Promise<{ dir: string }> => {
  const dir = mkdtempSync(join(tmpdir(), 'culm-plugin-spec-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  mkdirSync(join(dir, 'node_modules'))
  writeFileSync(
    join(dir, 'package.json'),
    '{ "name": "acme", "version": "0.1.0", "exports": "./index.ts" }',
  )
  writeFileSync(join(dir, 'index.ts'), entry)
  return { dir }
}
const entry = (size: number) => `
export default {
  name: 'acme', version: 1, api: [2], runs: ['load', 'edit', 'build'], trust: 'declarative',
  sources: [{ name: 'acme.days', fields: { day: 'text' }, sample: [{ day: 'Monday' }] }],
  blocks: [{
    id: 'acme.note', version: 1, name: 'Note', category: 'Text', icon: 'text', description: 'A note', keywords: [],
    settings: [{ key: 'size', label: 'Size', type: 'number', min: 12, max: 40, actions: [{ do: 'set', path: 'words.style.base.size' }] }],
    looks: [{ id: 'plain', name: 'Plain', tree: { id: 'n', kind: 'column', name: 'Note', slot: {}, children: [
      { id: 'words', kind: 'text', name: 'Words', slot: {}, props: { level: 'p', runs: [{ text: 'Words' }] }, style: { base: { size: ${size}, font: 'up:acme-hand' } } },
    ] } }],
  }],
}
`

test('check --plugin in the folder of a plug-in tries each block with its default settings, with no site', async t => {
  const { dir } = await alone(t, entry(18))
  const r = await run(dir, 'check', '--plugin', '.', '--classes', '1')
  assert.equal(r.code, 0, r.err)
  assert.match(r.err, /^Running the plug-in in \. with your rights\.$/m)
  assert.equal(
    r.out,
    'The plug-in acme has no problems.\n1 block (acme.note), 0 looks, 1 source. Each block was tried with its default settings. A site that uses it needs the font up:acme-hand.\n',
  )
  // without the option its code does not run, and the message says how
  const no = await run(dir, 'check')
  assert.equal(no.code, 1)
  assert.doesNotMatch(no.err, /Running/)
  assert.match(no.err, /For a code plug-in, culm check --plugin \. runs/)
})

test('check --plugin names the block and the problem of a bad default, a plug-in with no default export and one that throws', async t => {
  const said = async (text: string) => {
    const { dir } = await alone(t, text)
    const r = await run(dir, 'check', '--plugin', '.', '--classes', '1')
    assert.equal(r.code, 1, r.out)
    assert.doesNotMatch(r.out, /no problems/)
    return r.err
  }
  assert.match(
    await said(entry(90)),
    /Block "acme\.note" with its default settings: "size" starts at 90, a value the setting itself does not take\./,
  )
  assert.match(
    await said(entry(18).replace("level: 'p'", "level: 'h9'")),
    /Block "acme\.note" with its default settings: /,
  )
  assert.match(
    await said(entry(18).replace("day: 'Monday'", 'day: 4')),
    /acme\.days/,
  )
  assert.match(
    await said('export const plugin = 1'),
    /The plug-in's entry has no default export\. Export the plug-in as default\./,
  )
  assert.match(await said("throw new Error('no key')"), /was refused: no key/)
})

test('check --plugin measures the pages of the blocks, and a finding names its block', async t => {
  const { dir } = await alone(t, entry(18))
  let err = ''
  let pages: string[] = []
  const code = await main(['check', '--plugin', '.'], {
    cwd: dir,
    out: () => {},
    err: s => void (err += s),
    measure: (async (i: { doc: { pages: { id: string }[] } }) => {
      pages = i.doc.pages.map(p => p.id)
      return {
        findings: [
          {
            check: 'overflow',
            class: 2,
            page: 'p1',
            nodes: ['b1'],
            message: 'Too wide.',
          },
        ],
        measured: [{}],
        incomplete: [],
      }
    }) as never,
  })
  assert.equal(code, 1)
  assert.deepEqual(pages, ['p1'])
  assert.match(err, /overflow Block "acme\.note": Too wide\./)
})
