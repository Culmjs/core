import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import {
  cp,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { fileURLToPath } from 'node:url'
import { stripVTControlCharacters } from 'node:util'
import { createRegistry, emptySite, type Node } from '@culmjs/core'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import {
  copyFixture,
  goodPlugin,
  siteWithPlugins,
  toolButton,
  toolSite,
} from '../fixtures.ts'
import { LOOK } from '../../src/cli/blank.ts'
import { openProject } from '../../src/folder/project.ts'
import { main } from '../../src/cli/main.ts'
import {
  formatLocated,
  searchText,
  swapText,
  toolLines,
  toolsCount,
} from '../../src/cli/print.ts'
import { renderImage } from '../../src/render/render.ts'
import type { Browser } from '../../src/measure/browser.ts'
import { addTarball } from '../../src/packages/add.ts'
import { approvePackage } from '../../src/packages/approve.ts'
import { edit } from '../cuj/kit.ts'
import { fixtureFiles, tgz } from '../packages/kit.ts'
import * as tools from '../../src/index.ts'

const made: string[] = []
after(async () => {
  for (const d of made.splice(0)) await rm(d, { recursive: true, force: true })
})

/** Runs `main` in this process, with its own folder and its own output. */
async function run(args: string[], cwd: string) {
  let out = ''
  let err = ''
  const code = await main(args, {
    cwd,
    out: s => void (out += s),
    err: s => void (err += s),
  })
  return { code, out, err }
}

const childArgs = (...args: string[]) => [
  '--conditions=@culmjs/source',
  '--import',
  import.meta.resolve('tsx'),
  fileURLToPath(new URL('./culm.ts', import.meta.url)),
  ...args,
]
/** The command as its own process; the folder is its working folder. */
function child(cwd: string, ...args: string[]) {
  const p = spawn(process.execPath, childArgs(...args), {
    cwd,
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  let out = ''
  let err = ''
  const waiters: (() => void)[] = []
  p.stdout.on('data', d => ((out += d), waiters.forEach(w => w())))
  p.stderr.on('data', d => ((err += d), waiters.forEach(w => w())))
  const exit = new Promise<number | null>(r => p.on('close', c => r(c)))
  return {
    p,
    exit,
    get out() {
      return out
    },
    get err() {
      return err
    },
    /** Resolves with the first match of `re` in what the child wrote to `which`. */
    async until(which: 'out' | 'err', re: RegExp): Promise<RegExpExecArray> {
      const hit = () => re.exec(which === 'out' ? out : err)
      for (let i = 0; i < 600; i++) {
        const m = hit()
        if (m) return m
        await new Promise<void>(r => {
          waiters.push(r)
          setTimeout(r, 50)
        })
      }
      throw new Error(`no ${re} in ${which}: ${out} | ${err}`)
    },
  }
}

const pagesIn = async (dir: string) =>
  (await readdir(dir, { recursive: true })).filter(f => f.endsWith('.html'))

test('build: exit 0 and dist/ holds three pages; with a problem: exit 1 and file:line:column on standard error', async () => {
  const dir = await copyFixture('site-basic')
  const ok = await run(['build'], dir)
  assert.equal(ok.code, 0, ok.err)
  assert.equal((await pagesIn(join(dir, 'dist'))).length, 3)

  const bad = await copyFixture('site-basic')
  const file = join(bad, 'pages', 'home.json')
  await writeFile(
    file,
    (await readFile(file, 'utf8')).replace(
      '"block": "hero"',
      '"block": "nope"',
    ),
  )
  const r = await run(['build'], bad)
  assert.equal(r.code, 1)
  assert.match(r.err, /^pages\/home\.json:\d+:\d+ \S+ .+/m)
  assert.equal(r.out, '')
})

/** `check` with no browser: the exit code and what went to standard error. */
async function checkErr(cwd: string) {
  let err = ''
  const code = await main(['check'], {
    cwd,
    out: () => {},
    err: s => void (err += s),
    measure: (async () => ({
      findings: [],
      measured: [],
      incomplete: [],
    })) as never,
  })
  return { code, err }
}

test('check and build: a note that fails neither is printed as advice, with no code of a problem', async () => {
  const dir = await copyFixture('site-basic')
  const f = join(dir, 'site.json')
  await writeFile(
    f,
    (await readFile(f, 'utf8')).replace(
      '"name"',
      '"url": "https://e.org",\n  "redirects": { "/old": "https://e.org/abuot" },\n  "name"',
    ),
  )
  const line =
    /^site\.json:\d+:\d+ Culm knows no page or file at "https:\/\/e\.org\/abuot", .* \(advice\)$/m
  const checked = await checkErr(dir)
  assert.equal(checked.code, 0, checked.err)
  assert.match(checked.err, line)
  const made = await run(['build'], dir)
  assert.equal(made.code, 0, made.err)
  assert.match(made.err, line)
})

test('check and build give one line of advice for pages left out of the menu since beta.11', async () => {
  const dir = await copyFixture('site-basic')
  async function advice(expected: string[]) {
    for (const r of [await checkErr(dir), await run(['build'], dir)]) {
      assert.equal(r.code, 0, r.err)
      const lines = r.err
        .split('\n')
        .filter(line => line.includes('inMenu'))
        .map(line => line.replace(/^site\.json:\d+:\d+ /, ''))
      assert.deepEqual(lines, expected)
    }
  }
  await advice([])
  await edit(dir, 'pages/menu.json', ['inMenu'], undefined)
  await edit(dir, 'pages/about.json', ['inMenu'], undefined)
  await edit(dir, 'pages/about.json', ['on'], undefined)
  await advice(['menu, about: no inMenu, so not in the menu (advice)'])
  await edit(dir, 'pages/menu.json', ['inMenu'], false)
  await edit(dir, 'pages/about.json', ['inMenu'], true)
  await advice([])
})

test('check: one line for each loaded code plug-in on standard error', async () => {
  const dir = await siteWithPlugins({ good: goodPlugin('good') })
  const r = await checkErr(dir)
  assert.equal(r.code, 0, r.err)
  assert.match(r.err, /^plugin good 1\.2\.3 .+culm-linked-[^/\\]+[/\\]good$/m)
})

test('check: a refused plug-in has its line and stops the command', async () => {
  const dir = await siteWithPlugins({ good: goodPlugin('good') }, [
    'good',
    'gone',
  ])
  const r = await checkErr(dir)
  assert.equal(r.code, 1)
  assert.match(r.err, /^plugin good 1\.2\.3 /m)
  assert.match(
    r.err,
    /^plugin gone refused: package gone is not installed in node_modules$/m,
  )
})

test('check: neither a plug-in name nor what its code throws can add a line or move the terminal', async () => {
  const forged = 'x\nplugin evil 9.9.9 /tmp\u001b[2J\r\u2028\u202e'
  const dir = await siteWithPlugins(
    { bad: `throw new Error(${JSON.stringify(forged)})` },
    ['bad', forged],
  )
  const r = await checkErr(dir)
  assert.equal(r.code, 1)
  assert.match(r.err, /^plugin bad refused: .*plugin evil/m)
  assert.doesNotMatch(r.err, /^plugin evil/m)
  assert.doesNotMatch(r.err, /[\u001b\r\u2028\u202e]/)
})

test('schema: writes culm.schema.json in the project root', async () => {
  const dir = await copyFixture('site-basic')
  const r = await run(['schema'], dir)
  assert.equal(r.code, 0, r.err)
  const schema = JSON.parse(
    await readFile(join(dir, 'culm.schema.json'), 'utf8'),
  )
  assert.equal(typeof schema, 'object')
  const p = await openProject(dir)
  assert.deepEqual(schema, tools.authoringSchema(p.registry))
})

test('schema: a block whose settings hold null exits 1 with the file and line, not a TypeError', async () => {
  const dir = await copyFixture('site-basic')
  const file = join(dir, 'blocks/cards.json')
  await writeFile(
    file,
    (await readFile(file, 'utf8')).replace(
      '"settings": [',
      '"settings": [\n    null,',
    ),
  )
  const r = await run(['schema'], dir)
  assert.equal(r.code, 1)
  assert.match(r.err, /^blocks\/cards\.json:\d+:\d+ /m)
  assert.doesNotMatch(r.err, /TypeError/)
})

test('expand pages/home.json hero1: the short form is now nodes and the folder loads to the same document', async () => {
  const dir = await copyFixture('site-basic')
  const before = (await openProject(dir)).loaded
  assert.ok(before.doc)
  const r = await run(['expand', 'pages/home.json', 'hero1'], dir)
  assert.equal(r.code, 0, r.err)
  const text = await readFile(join(dir, 'pages', 'home.json'), 'utf8')
  assert.match(text, /"id": "hero1",\s*"kind": "column"/, text)
  assert.ok(!text.includes('"titleSize": 64,\n        "nowrap"'), text)
  const after = (await openProject(dir)).loaded
  assert.deepEqual(after.problems, [])
  assert.deepEqual(after.doc, before.doc)
  // what is not a short form in that file is a problem, and the file stays as it is
  const again = await run(['expand', 'pages/home.json', 'hero1'], dir)
  assert.equal(again.code, 1)
  assert.match(again.err, /hero1/)
  assert.equal(await readFile(join(dir, 'pages', 'home.json'), 'utf8'), text)
})

test('expand site.json <header id>: the header short form is expanded and the folder loads to the same document', async () => {
  const dir = await copyFixture('site-basic')
  const before = (await openProject(dir)).loaded
  assert.ok(before.doc)
  const r = await run(['expand', 'site.json', before.doc.header.id], dir)
  assert.equal(r.code, 0, r.err)
  assert.doesNotMatch(
    await readFile(join(dir, 'site.json'), 'utf8'),
    /"header":\s*\{\s*"block": "top"\s*\}/,
  )
  const after = (await openProject(dir)).loaded
  assert.deepEqual(after.problems, [])
  assert.deepEqual(after.doc, before.doc)
})

test('dev --port 0: prints the address, serves, and closes on SIGINT', async () => {
  const dir = await copyFixture('site-basic')
  const c = child(dir, 'dev', '--port', '0')
  try {
    const m = await c.until('out', /http:\/\/127\.0\.0\.1:(\d+)/)
    const res = await fetch(`http://127.0.0.1:${m[1]}/`)
    assert.equal(res.status, 200)
    assert.match(await res.text(), /<html/i)
    c.p.kill('SIGINT')
    assert.equal(await c.exit, 0)
  } finally {
    if (c.p.exitCode === null && c.p.signalCode === null) c.p.kill('SIGKILL')
    await c.exit
  }
})

const protocol = (line: string) => {
  const v = JSON.parse(line) as { jsonrpc?: string }
  assert.equal(v.jsonrpc, '2.0', line)
  return v as { id?: number; result?: { tools?: { name: string }[] } }
}

test('mcp defaults to the authoring tools and add_package over stdio, with no extra stdout', async () => {
  const dir = await copyFixture('site-basic')
  const c = child(dir, 'mcp')
  const send = (m: unknown) => c.p.stdin.write(`${JSON.stringify(m)}\n`)
  send({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 't', version: '0' },
    },
  })
  await c.until('out', /"id":1/)
  send({ jsonrpc: '2.0', method: 'notifications/initialized' })
  send({ jsonrpc: '2.0', id: 2, method: 'tools/list' })
  await c.until('out', /"id":2/)
  c.p.stdin.end()
  assert.equal(await c.exit, 0)
  const lines = c.out.split('\n').filter(Boolean)
  const msgs = lines.map(protocol)
  assert.deepEqual(
    msgs
      .find(m => m.id === 2)
      ?.result?.tools?.map(t => t.name)
      .sort(),
    ['add_package', 'build', 'describe', 'find', 'measure', 'render', 'write'],
  )
})

test('mcp reports a request over the stdio limit and closes the local server', async () => {
  const dir = await copyFixture('site-basic')
  const c = child(dir, 'mcp', '--port', '0')
  const stop = setTimeout(() => c.p.kill('SIGKILL'), 30_000)
  try {
    await c.until('err', /MCP listening/)
    // The transport can close the pipe before the whole line has been written.
    c.p.stdin.on('error', (e: NodeJS.ErrnoException) => {
      if (e.code !== 'EPIPE' && e.code !== 'ECONNRESET' && e.code !== 'EOF')
        throw e
    })
    c.p.stdin.write('x'.repeat(11 * 1024 * 1024) + '\n')
    assert.equal(await c.exit, 1)
    assert.match(c.err, /request.*10 MiB/)
    assert.equal(c.out, '')
  } finally {
    clearTimeout(stop)
    if (c.p.exitCode === null && c.p.signalCode === null) c.p.kill('SIGKILL')
    await c.exit
  }
})

test('mcp --port 0: prints the token on standard error and refuses a request without it', async () => {
  const dir = await copyFixture('site-basic')
  const c = child(dir, 'mcp', '--port', '0')
  try {
    const tok = await c.until('err', /MCP token: ([0-9a-f]{64})/)
    const port = (await c.until('err', /http:\/\/127\.0\.0\.1:(\d+)/))[1]
    assert.ok(!c.out.includes(tok[1]!))
    const init = JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: 't', version: '0' },
      },
    })
    const post = (headers: Record<string, string>) =>
      fetch(`http://127.0.0.1:${port}/`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          ...headers,
        },
        body: init,
      })
    assert.equal((await post({})).status, 403)
    const ok = await post({ authorization: `Bearer ${tok[1]}` })
    assert.equal(ok.status, 200)
    await ok.text()
    c.p.kill('SIGINT')
    await c.exit
  } finally {
    if (c.p.exitCode === null && c.p.signalCode === null) c.p.kill('SIGKILL')
    await c.exit
  }
})

test('mcp --full passes protect: setRequired null through the tool is refused', async () => {
  const dir = await copyFixture('site-basic')
  const client = new Client({ name: 't', version: '0' })
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: childArgs('mcp', '--full'),
      cwd: dir,
      stderr: 'ignore',
    }),
  )
  try {
    const call = async (name: string, args: Record<string, unknown>) => {
      const r = await client.callTool({ name, arguments: args })
      const text = (r.content as { text: string }[])[0]!.text
      return { error: r.isError === true, json: JSON.parse(text) }
    }
    const d = await call('describe', {})
    assert.equal(d.error, false)
    const base = d.json.revision as number
    const tree = { page: 'home' }
    const set = (required: boolean | null) => ({
      op: 'setRequired',
      tree,
      id: 'intro',
      required,
    })
    const on = await call('apply', {
      baseRevision: base,
      key: 'k1',
      ops: [set(true)],
    })
    assert.equal(on.error, false, JSON.stringify(on.json))
    const off = await call('plan', {
      baseRevision: on.json.revision ?? base + 1,
      ops: [set(null)],
    })
    assert.equal(off.error, true, JSON.stringify(off.json))
    assert.equal(off.json.problems[0].code, 'POLICY_VIOLATION')
    assert.equal(off.json.problems[0].rule, 'protected')
  } finally {
    await client.close()
  }
})

/** `culm mcp` as its own process, with no Chrome: a measure is incomplete, and still names the build it was of. */
async function mcpOver(dir: string, ...args: string[]) {
  const client = new Client({ name: 't', version: '0' })
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: childArgs('mcp', '--chrome', '/nonexistent/chrome', ...args),
      cwd: dir,
      stderr: 'ignore',
    }),
  )
  const call = async (name: string, a: Record<string, unknown> = {}) => {
    const r = await client.callTool({ name, arguments: a })
    const text = (r.content as { text: string }[])[0]!.text
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { error: r.isError === true, json: JSON.parse(text) as any }
  }
  return { call, close: () => client.close() }
}
type McpCall = Awaited<ReturnType<typeof mcpOver>>['call']

/** What a measure and a build of the folder say they are of; they must say the same. */
async function sameBuild(call: McpCall) {
  const m = await call('measure', { pages: ['menu'] })
  assert.equal(m.error, false, JSON.stringify(m.json))
  const b = await call('build')
  assert.equal(b.error, false, JSON.stringify(b.json))
  assert.match(m.json.build, /^[0-9a-f]{64}$/)
  assert.equal(m.json.build, b.json.build)
  return b.json.build as string
}
const editIn = async (dir: string, file: string, from: string, to: string) =>
  writeFile(
    join(dir, file),
    (await readFile(join(dir, file), 'utf8')).replace(from, to),
  )

for (const args of [[], ['--full']]) {
  test(`mcp${args.length ? ' --full' : ''}: measure identity equals build identity after a row, a limit and an asset change`, async () => {
    const dir = await copyFixture('site-basic')
    const { call, close } = await mcpOver(dir, ...args)
    try {
      const first = await sameBuild(call)
      await editIn(dir, 'data/menu.json', 'Sourdough', 'Rye')
      const row = await sameBuild(call)
      assert.notEqual(row, first)
      // the ceiling is not part of the identity: it is what describe says, and what the build is judged by
      await writeFile(
        join(dir, 'culm.json'),
        JSON.stringify({ plugins: [], out: 'dist', limits: { css: 30000 } }),
      )
      assert.equal((await call('describe')).json.ceilings.page.css, 30000)
      assert.equal(await sameBuild(call), row)
      await mkdir(join(dir, 'assets'), { recursive: true })
      await writeFile(
        join(dir, 'assets/loaf.svg'),
        '<svg xmlns="http://www.w3.org/2000/svg"/>',
      )
      const asset = await sameBuild(call)
      assert.notEqual(asset, row)
    } finally {
      await close()
    }
  })
}

test('mcp: two servers on one folder name the build the folder has now', async () => {
  const dir = await copyFixture('site-basic')
  const a = await mcpOver(dir)
  const b = await mcpOver(dir, '--full')
  try {
    const first = await sameBuild(a.call)
    assert.equal(await sameBuild(b.call), first)
    await editIn(dir, 'data/menu.json', 'Sourdough', 'Rye')
    await writeFile(
      join(dir, 'culm.json'),
      JSON.stringify({ plugins: [], out: 'dist', limits: { css: 30000 } }),
    )
    // each reads what the other cannot have told it
    const now = await sameBuild(b.call)
    assert.notEqual(now, first)
    assert.equal(await sameBuild(a.call), now)
    assert.equal((await a.call('describe')).json.ceilings.page.css, 30000)
    assert.equal((await b.call('describe')).json.ceilings.page.css, 30000)
  } finally {
    await a.close()
    await b.close()
  }
})

test('an unknown command and a missing argument: exit 2 and the usage text', async () => {
  const dir = await copyFixture('site-basic')
  for (const args of [
    ['frobnicate'],
    [],
    ['expand'],
    ['expand', 'pages/home.json'],
    ['dev', '--port', 'x'],
    ['build', '--nope'],
    ['build', '--sections'],
    ['mcp', '--sections', '--full'],
  ]) {
    const r = await run(args, dir)
    assert.equal(r.code, 2, args.join(' '))
    assert.match(r.err, /Usage: culm/)
    assert.equal(r.out, '')
  }
  const help = await run(['--help'], dir)
  assert.equal(help.code, 0)
  assert.match(help.out, /Usage: culm/)
  assert.match(
    help.out,
    /2 wrong usage, no browser, or approve or agents on with no terminal/,
  )
})

test('--sections is only for mcp and excludes --full', async () => {
  const dir = await copyFixture('site-basic')
  const a = await run(['build', '--sections'], dir)
  assert.equal(a.code, 2)
  assert.match(a.err, /--sections is for culm mcp\./)
  assert.match(a.err, /Usage: culm/)
  const b = await run(['mcp', '--sections', '--full'], dir)
  assert.equal(b.code, 2)
  assert.match(b.err, /--sections or --full, not both/)
  assert.match((await run(['--help'], dir)).out, /--full \| --sections/)
})

test('run outside a project folder: one problem naming culm.json, exit 1', async () => {
  const empty = await mkdtemp(join(tmpdir(), 'culm-empty-'))
  try {
    for (const cmd of ['build', 'check', 'schema', 'mcp']) {
      const r = await run([cmd], empty)
      assert.equal(r.code, 1, cmd)
      assert.equal(r.err.trim().split('\n').length, 1, r.err)
      assert.match(r.err, /culm\.json/)
    }
  } finally {
    await rm(empty, { recursive: true, force: true })
  }
})

test('check with no Chromium exits 2', async () => {
  const dir = await copyFixture('site-basic')
  const r = await run(['check', '--chrome', '/nonexistent/chrome'], dir)
  assert.equal(r.code, 2)
  assert.match(r.err, /MEASUREMENT_INCOMPLETE/)
  assert.match(r.err, /CULM_CHROME/)
  assert.doesNotMatch(r.err, /INVALID_DOCUMENT/)
})

/** Runs `check` on `dir` with a measure spy; what it printed, its exit code, and whether anything was measured. */
async function checkAndSpy(dir: string) {
  let measured = false
  let err = ''
  const code = await main(['check'], {
    cwd: dir,
    out: () => {},
    err: s => void (err += s),
    measure: (async () => {
      measured = true
      return { findings: [], measured: [], incomplete: [] }
    }) as never,
  })
  return { code, err, measured }
}

/** Rewrites `pages/<page>.json` with `edit` applied to its text. */
async function editPage(
  dir: string,
  page: string,
  edit: (t: string) => string,
) {
  const file = join(dir, 'pages', `${page}.json`)
  const t = await readFile(file, 'utf8')
  assert.notEqual(edit(t), t)
  await writeFile(file, edit(t))
}

test("check: a site whose every page is off fails with build's problem, before any browser", async () => {
  const dir = await copyFixture('site-basic')
  for (const page of ['home', 'about', 'menu'])
    await editPage(dir, page, t => t.replace('"on": true', '"on": false'))
  const r = await checkAndSpy(dir)
  assert.equal(r.code, 1)
  assert.match(r.err, /No page that is on has the slug "\/"/)
  assert.equal(r.measured, false)
  const b = await run(['build'], dir)
  assert.equal(b.code, 1)
  assert.match(b.err, /No page that is on has the slug "\/"/)
})

test('check: a site with no page at / fails as build does', async () => {
  const dir = await copyFixture('site-basic')
  await editPage(dir, 'home', t => t.replace('"slug": "/"', '"slug": "/home"'))
  const r = await checkAndSpy(dir)
  assert.equal(r.code, 1)
  assert.match(r.err, /No page that is on has the slug "\/"/)
  assert.equal(r.measured, false)
  assert.equal((await run(['build'], dir)).code, 1)
})

test('check: a page on a path build writes fails before any browser', async () => {
  const dir = await copyFixture('site-basic')
  await editPage(dir, 'about', t =>
    t.replace('"slug": "/about"', '"slug": "/assets"'),
  )
  const r = await checkAndSpy(dir)
  assert.equal(r.code, 1)
  assert.equal(r.measured, false)
  assert.equal((await run(['build'], dir)).code, 1)
})

test('check: an out folder inside a source folder fails before any browser', async () => {
  const dir = await copyFixture('site-basic')
  const file = join(dir, 'culm.json')
  await writeFile(
    file,
    (await readFile(file, 'utf8')).replace(
      '"out": "dist"',
      '"out": "pages/dist"',
    ),
  )
  const r = await checkAndSpy(dir)
  assert.equal(r.code, 1)
  assert.match(r.err, /"out" must be a folder inside the project/)
  assert.equal(r.measured, false)
  assert.equal((await run(['build'], dir)).code, 1)
})

test('check: a folder at out that Culm did not write does not fail check', async () => {
  const dir = await copyFixture('site-basic')
  await mkdir(join(dir, 'dist'))
  await writeFile(join(dir, 'dist/x.txt'), 'x')
  const r = await run(['check', '--chrome', '/nonexistent/chrome'], dir)
  assert.equal(r.code, 2)
})

test('check: a problem in the files is exit 1 before any browser is opened', async () => {
  const dir = await copyFixture('site-basic')
  const file = join(dir, 'pages', 'home.json')
  await writeFile(
    file,
    (await readFile(file, 'utf8')).replace(
      '"block": "hero"',
      '"block": "nope"',
    ),
  )
  const r = await run(['check', '--chrome', '/nonexistent/chrome'], dir)
  assert.equal(r.code, 1)
  assert.match(r.err, /^pages\/home\.json:\d+:\d+ /m)
})

test('check: an asset linked outside the project is refused, exit 1 before any browser', async () => {
  const dir = await copyFixture('site-basic')
  const outside = await mkdtemp(join(tmpdir(), 'culm-outside-'))
  try {
    await writeFile(join(outside, 'x.png'), 'x')
    await mkdir(join(dir, 'assets'), { recursive: true })
    await symlink(join(outside, 'x.png'), join(dir, 'assets', 'x.png'))
    const r = await run(['check', '--chrome', '/nonexistent/chrome'], dir)
    assert.equal(r.code, 1)
    assert.match(r.err, /^assets\/x\.png:1:1 .*is refused/m)
  } finally {
    await rm(outside, { recursive: true, force: true })
  }
})

/** site-basic whose site.json lists `up:lato`, with no fonts/lato/. */
async function unheldLato() {
  const dir = await copyFixture('site-basic')
  const p = join(dir, 'site.json')
  const t = await readFile(p, 'utf8')
  const next = t
    .replace(/"headingFont": "[^"]*"/, '"headingFont": "up:lato"')
    .replace(/"fonts": \[/, '"fonts": ["up:lato", ')
  assert.notEqual(next, t)
  await writeFile(p, next)
  return dir
}

test('check refuses an up: font that the folder does not hold, as build does, and measures nothing', async () => {
  const dir = await unheldLato()
  let measured = false
  let err = ''
  const code = await main(['check'], {
    cwd: dir,
    out: () => {},
    err: s => void (err += s),
    measure: (async () => {
      measured = true
      return { findings: [], measured: [], incomplete: [] }
    }) as never,
  })
  assert.equal(code, 1)
  assert.match(err, /^site\.json:\d+ .*The font "up:lato" is not held/m)
  assert.equal(measured, false)
  assert.equal((await run(['build'], dir)).code, 1)
})

test('check hashes the files build ships: an unused family and an orphan font file are not in its identity', async () => {
  const dir = await copyFixture('site-basic')
  await mkdir(join(dir, 'fonts/unused'), { recursive: true })
  await writeFile(join(dir, 'fonts/unused/400.woff2'), 'x')
  await writeFile(join(dir, 'fonts/.lock-unused'), '1')
  let files: { path: string }[] = []
  const code = await main(['check'], {
    cwd: dir,
    out: () => {},
    err: () => {},
    measure: (async (i: { files: { path: string }[] }) => {
      files = i.files
      return { findings: [], measured: [], incomplete: [] }
    }) as never,
  })
  assert.equal(code, 0)
  assert.deepEqual(
    files.filter(f => f.path.startsWith('fonts/')),
    [],
  )
})

test('check exits 0 when the only findings are class 3, 1 for class 2, 2 for an incomplete cell', async () => {
  const dir = await copyFixture('site-basic')
  const exit = async (findings: number[], incomplete: unknown[] = []) =>
    await (async () => {
      let code = -1
      code = await main(['check'], {
        cwd: dir,
        out: () => {},
        err: () => {},
        measure: (async () => ({
          findings: findings.map(c => ({
            class: c,
            check: 'x',
            page: 'home',
            message: 'm',
            nodes: [],
          })),
          measured: [],
          incomplete,
        })) as never,
      })
      return code
    })()
  assert.equal(await exit([3]), 0)
  assert.equal(await exit([2]), 1)
  assert.equal(await exit([3, 2]), 1)
  assert.equal(
    await exit(
      [3],
      [
        {
          page: 'home',
          problem: { code: 'MEASUREMENT_INCOMPLETE', message: 'm' },
        },
      ],
    ),
    2,
  )
})

test('formatLocated: file:line:column, the code or the check, the message, then the allowed values', () => {
  assert.equal(
    formatLocated({
      code: 'INVALID_DOCUMENT',
      message: 'No.',
      file: 'a.json',
      line: 3,
      column: 5,
    }),
    'a.json:3:5 INVALID_DOCUMENT No.',
  )
  assert.equal(
    formatLocated({
      code: 'UNKNOWN_KIND',
      message: 'Pick one.',
      file: 'a.json',
      line: 1,
      column: 1,
      allowed: ['a', 'b', 'c'],
    }),
    'a.json:1:1 UNKNOWN_KIND Pick one.\n  allowed: a, b, c',
  )
  assert.equal(
    formatLocated({
      check: 'overflow',
      message: 'Too wide.',
      file: 'p.json',
      line: 9,
      column: 2,
    } as never),
    'p.json:9:2 overflow Too wide.',
  )
  assert.equal(
    formatLocated({ code: 'INVALID_DOCUMENT', message: 'No.' }),
    'INVALID_DOCUMENT No.',
  )
})

test('tools index exports exactly the thirteen names', () => {
  assert.deepEqual(Object.keys(tools).sort(), [
    'approvePackage',
    'authoringSchema',
    'buildSite',
    'createMcpServer',
    'fileStore',
    'folderMcpOptions',
    'loadFolder',
    'measureSince',
    'openProject',
    'protect',
    'renderImage',
    'runMeasure',
    'toolsOnGuard',
  ])
})

test('the index exports the types its functions take and return, and local is the fifth argument', async () => {
  const dir = await copyFixture('site-basic')
  const project: tools.Project = await tools.openProject(dir)
  const loaded: tools.Loaded = project.loaded
  const none: tools.LoadOptions = {}
  const o: tools.McpOptions = await tools.folderMcpOptions(
    dir,
    project,
    undefined,
    undefined,
    { local: true },
  )
  assert.ok(loaded.map)
  assert.deepEqual(none, {})
  assert.equal(typeof o.store.commit, 'function')
})

test('mcp locates a problem in the files as they are now, after a change to them', async () => {
  const dir = await copyFixture('site-basic')
  const client = new Client({ name: 't', version: '0' })
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: childArgs('mcp', '--full'),
      cwd: dir,
      stderr: 'ignore',
    }),
  )
  try {
    const call = async (name: string, args: Record<string, unknown>) => {
      const r = await client.callTool({ name, arguments: args })
      return JSON.parse((r.content as { text: string }[])[0]!.text)
    }
    const bad = (revision: number) =>
      call('plan', {
        baseRevision: revision,
        ops: [
          {
            op: 'setStyle',
            tree: { page: 'home' },
            id: 'intro',
            layer: 'base',
            decl: { size: 8 },
          },
        ],
      })
    const file = join(dir, 'pages', 'home.json')
    const lineOf = async () =>
      (await readFile(file, 'utf8'))
        .split('\n')
        .findIndex(l => l.includes('"size": 18')) + 1
    const { revision } = await call('describe', {})
    const first = await bad(revision)
    assert.equal(
      first.problems[0].file,
      'pages/home.json',
      JSON.stringify(first),
    )
    const was = await lineOf()
    assert.equal(first.problems[0].line, was)
    // lines are added above `intro` by hand
    const text = await readFile(file, 'utf8')
    await writeFile(
      file,
      text.replace(
        '"slug": "/",',
        `"slug": "/",\n${'    // more\n'.repeat(12)}`,
      ),
    )
    const now = await lineOf()
    assert.ok(now > was + 10)
    const { revision: next } = await call('describe', {})
    const second = await bad(next)
    assert.equal(second.problems[0].file, 'pages/home.json')
    assert.equal(second.problems[0].line, now)
  } finally {
    await client.close()
  }
})

test('check, build, dev, schema and expand create no .culm/', async () => {
  const dir = await copyFixture('site-basic')
  await run(['build'], dir)
  await run(['schema'], dir)
  await run(['expand', 'pages/home.json', 'hero1'], dir)
  await run(['check', '--chrome', '/nonexistent/chrome'], dir)
  const c = child(dir, 'dev', '--port', '0')
  await c.until('out', /http:\/\/127\.0\.0\.1:\d+/)
  c.p.kill('SIGINT')
  await c.exit
  assert.ok(!existsSync(join(dir, '.culm')))
})

test('mcp starts on a folder whose files have problems, and a tool returns them located', async () => {
  const dir = await copyFixture('site-basic')
  const file = join(dir, 'pages', 'home.json')
  await writeFile(
    file,
    (await readFile(file, 'utf8')).replace(
      '"block": "hero"',
      '"block": "nope"',
    ),
  )
  const client = new Client({ name: 't', version: '0' })
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: childArgs('mcp'),
      cwd: dir,
      stderr: 'ignore',
    }),
  )
  try {
    const r = await client.callTool({ name: 'describe', arguments: {} })
    assert.equal(r.isError, true)
    const j = JSON.parse((r.content as { text: string }[])[0]!.text)
    assert.equal(j.problems[0].file, 'pages/home.json')
  } finally {
    await client.close()
  }
})

/** `culm agents …` through `main`, at streams that say they are terminals, a person typing `typed` once asked. */
async function agents(
  dir: string,
  arg: string,
  typed = '',
  tty = { input: true, output: true },
  onAsk: () => Promise<void> = async () => {},
) {
  const input = Object.assign(new PassThrough(), { isTTY: tty.input })
  const output = Object.assign(new PassThrough(), { isTTY: tty.output })
  let screen = ''
  let asked = false
  output.on('data', d => {
    screen += d
    if (!asked && /anything else to decline: $/.test(screen)) {
      asked = true
      void onAsk().then(() => input.write(`${typed}\n`))
    }
  })
  let out = ''
  let err = ''
  const code = await main(['agents', arg], {
    cwd: dir,
    out: s => void (out += s),
    err: s => void (err += s),
    terminal: { input, output },
  })
  return { code, out, err, screen, asked }
}
const siteText = (dir: string) => readFile(join(dir, 'site.json'), 'utf8')
const revisions = (dir: string) =>
  readdir(join(dir, '.culm', 'revisions')).catch(() => [] as string[])

/** The sample application of `cuj6.spec.ts`, with the shop package added and approved. */
async function sample(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'culm-agents-'))
  made.push(dir)
  await cp(
    fileURLToPath(new URL('../../__browser__/fixtures/app', import.meta.url)),
    dir,
    { recursive: true },
  )
  const added = await addTarball(dir, await tgz(await fixtureFiles()), {
    from: 'shop@1.0.0',
  })
  assert.ok(added.ok, JSON.stringify(added))
  await edit(dir, 'culm.json', ['packages'], {
    shop: { sources: { products: 'products' } },
  })
  const approved = await approvePackage(dir, 'shop', async () => true)
  assert.ok(approved.ok, JSON.stringify(approved))
  return dir
}

test('culm agents on: the tools are shown, the typed site name turns them on as a revision; off asks nothing', async () => {
  const dir = await sample()
  const before = await siteText(dir)
  for (const typed of ['', 'y', 'sample app', 'Sample']) {
    const r = await agents(dir, 'on', typed)
    assert.equal(r.code, 1, typed)
    assert.equal(r.asked, true)
    assert.equal(await siteText(dir), before)
  }
  const had = (await revisions(dir)).length
  const on = await agents(dir, 'on', 'Sample app')
  assert.equal(on.code, 0, on.err)
  assert.match(on.screen, /highlight {2}page .*Highlight the bar of one row\./)
  assert.match(on.screen, /Type the site's name \(Sample app\)/)
  assert.match(await siteText(dir), /"agents"/)
  assert.ok((await revisions(dir)).length > had)

  const again = await agents(dir, 'on', 'Sample app')
  assert.equal(again.code, 0)
  assert.equal(again.asked, false)
  assert.match(again.out, /already on/)

  const none = { input: false, output: false }
  const off = await agents(dir, 'off', '', none)
  assert.equal(off.code, 0, off.err)
  assert.equal(off.screen, '')
  assert.doesNotMatch(await siteText(dir), /"agents"/)
  const twice = await agents(dir, 'off', '', none)
  assert.equal(twice.code, 0)
  assert.match(twice.out, /already off/)
})

test('culm agents on without a terminal on both sides: exit 2 before the folder is read, nothing written', async () => {
  const dir = await copyFixture('site-basic')
  const empty = await mkdtemp(join(tmpdir(), 'culm-none-'))
  made.push(empty)
  const before = await siteText(dir)
  for (const tty of [
    { input: false, output: true },
    { input: true, output: false },
    { input: false, output: false },
  ])
    for (const cwd of [dir, empty]) {
      const r = await agents(cwd, 'on', 'Basic', tty)
      assert.equal(r.code, 2)
      assert.match(r.err, /needs a person at a terminal/)
      assert.equal(r.screen, '')
    }
  assert.equal(await siteText(dir), before)
  assert.deepEqual(await revisions(dir), [])
})

test('culm agents on: a folder with problems asks nothing; a blank name cannot be confirmed; another argument is usage', async () => {
  const bad = await copyFixture('site-basic')
  await edit(bad, 'pages/home.json', ['nonsense'], 1)
  await writeFile(join(bad, 'pages', 'menu.json'), '{')
  const r = await agents(bad, 'on', 'Basic')
  assert.equal(r.code, 1)
  assert.equal(r.asked, false)
  assert.match(r.err, /pages\/menu\.json/)

  const blank = await copyFixture('site-basic')
  await edit(blank, 'site.json', ['name'], '  ')
  const b = await agents(blank, 'on', '')
  assert.equal(b.code, 1, b.out)
  assert.equal(b.asked, false)
  assert.doesNotMatch(await siteText(blank), /"agents"/)

  const u = await agents(blank, 'maybe')
  assert.equal(u.code, 2)
  assert.match(u.err, /Usage:/)
})

test('culm agents on: a change committed while the person decides turns nothing on', async () => {
  const dir = await copyFixture('site-basic')
  const r = await agents(dir, 'on', 'Basic', undefined, async () => {
    // an outside write: no new revision, and not what the person was shown
    await edit(dir, 'site.json', ['name'], 'Other')
  })
  assert.equal(r.code, 1, r.out)
  assert.match(r.err, /changed while you were deciding/)
  assert.doesNotMatch(await siteText(dir), /"agents"/)
})

test('culm agents on --name: consent withdrawn while it runs leaves tools off', async () => {
  const dir = await sample()
  await edit(dir, 'culm.json', ['agents'], { mayTurnToolsOn: true })
  const culm = join(dir, 'culm.json')
  const before = await siteText(dir)
  let err = ''
  const code = await main(['agents', 'on', '--name', 'Sample app'], {
    cwd: dir,
    // the tools are listed after the site is read and before the change is made
    out: () =>
      writeFileSync(
        culm,
        readFileSync(culm, 'utf8').replace(
          /("mayTurnToolsOn":\s*)true/,
          '$1false',
        ),
      ),
    err: s => void (err += s),
  })
  assert.match(await readFile(culm, 'utf8'), /"mayTurnToolsOn":\s*false/)
  assert.equal(code, 1)
  assert.match(err, /needs "agents": \{ "mayTurnToolsOn": true \}/)
  assert.equal(await siteText(dir), before)
})

test('culm agents on --name: culm.json’s consent stands in for the terminal; the exact name is the typed word', async () => {
  const pipes = async (argv: string[], cwd: string) => {
    let out = ''
    let err = ''
    const code = await main(argv, {
      cwd,
      out: s => void (out += s),
      err: s => void (err += s),
      terminal: {
        input: Object.assign(new PassThrough(), { isTTY: false }),
        output: Object.assign(new PassThrough(), { isTTY: false }),
      },
    })
    return { code, out, err }
  }
  const named = (dir: string, name: string) =>
    pipes(['agents', 'on', '--name', name], dir)
  const dir = await sample()
  const before = await siteText(dir)
  const had = (await revisions(dir)).length
  // no consent in culm.json: exit 2, the message, nothing changed
  const refused = await named(dir, 'Sample app')
  assert.equal(refused.code, 2)
  assert.match(
    refused.err,
    /^culm agents on --name needs "agents": \{ "mayTurnToolsOn": true \} in culm\.json; without it, run culm agents on at a terminal\.$/m,
  )
  assert.equal(await siteText(dir), before)
  // a folder with no culm.json at all is the same refusal
  const empty = await mkdtemp(join(tmpdir(), 'culm-none-'))
  made.push(empty)
  assert.equal((await named(empty, 'x')).code, 2)

  await edit(dir, 'culm.json', ['agents'], { mayTurnToolsOn: true })
  for (const wrong of ['', 'sample app', 'Sample', ' Sample app']) {
    const r = await named(dir, wrong)
    assert.equal(r.code, 1, wrong)
    assert.match(
      r.err,
      /The name does not match the site name\. Nothing was changed\./,
    )
    assert.equal(await siteText(dir), before)
  }
  assert.equal((await revisions(dir)).length, had)

  const on = await named(dir, 'Sample app')
  assert.equal(on.code, 0, on.err)
  assert.match(on.out, /highlight {2}page .*Highlight the bar of one row\./)
  // the count ends its own line
  assert.match(on.out, /^Tools are on\./m)
  assert.match(await siteText(dir), /"tools": true/)
  assert.ok((await revisions(dir)).length > had)

  // off and any other command refuse the flag as usage
  for (const argv of [
    ['agents', 'off', '--name', 'Sample app'],
    ['build', '--name', 'Sample app'],
  ]) {
    const r = await pipes(argv, dir)
    assert.equal(r.code, 2, argv.join(' '))
    assert.match(r.err, /--name is for culm agents on\./)
  }
})

test('culm check prints each page’s tools and whether tools are on, and keeps its exit code', async () => {
  const dir = await sample()
  const check = () => run(['check', '--chrome', '/nonexistent/chrome'], dir)
  const off = await check()
  assert.equal(off.code, 2, off.err)
  assert.match(off.out, /^Tools are off\./m)
  assert.match(off.out, /^items:$/m)
  assert.match(
    off.out,
    /^ {2}highlight {2}page {2}runs without the visitor {2}Highlight the bar of one row\.$/m,
  )
  assert.equal((await agents(dir, 'on', 'Sample app')).code, 0)
  const on = await check()
  assert.equal(on.code, 2)
  assert.match(on.out, /^Tools are on\./m)
})

const NO_SCRIPT =
  'Tools are on, and no listed plugin ships them to the browser.'
const SUPPLIES = 'plugin culm-tool-fixture supplies a tool script'
const NO_PAGE = 'Tools are on, and no page has one.'
/** The lines of standard output that are about what ships. */
const shipLines = (out: string) =>
  out
    .split('\n')
    .filter(l =>
      /supplies a tool script|^Tools are on, and|^navigation swap|^loaded in full|bytes$/.test(
        l,
      ),
    )
const checked = async (dir: string) =>
  shipLines((await run(['check', '--chrome', '/nonexistent/chrome'], dir)).out)
const addTool = (dir: string, file: string, target: string, id = 'jump') =>
  edit(
    dir,
    file,
    [...(file === 'site.json' ? ['footer'] : ['root']), 'children', -1],
    toolButton(id, target),
  )

test('check says which plug-in supplies the tool script, and at most one notice', async () => {
  const dir = await toolSite()
  await edit(dir, 'site.json', ['agents'], { tools: true })
  assert.deepEqual(await checked(dir), [SUPPLIES, NO_PAGE])

  // a tool on a page that is off does not count
  await addTool(dir, 'pages/about.json', 'abouttitle')
  await edit(dir, 'pages/about.json', ['on'], false)
  assert.deepEqual(await checked(dir), [SUPPLIES, NO_PAGE])
  await edit(dir, 'pages/about.json', ['on'], true)
  assert.deepEqual(await checked(dir), [SUPPLIES])

  // the footer's tool is on every page, and each still changes in place
  await addTool(dir, 'site.json', 'foot', 'down')
  assert.deepEqual(await checked(dir), [SUPPLIES])
  await edit(dir, 'site.json', ['navigation'], 'swap')
  assert.deepEqual(await checked(dir), [
    SUPPLIES,
    'navigation swap: 3 of 3 pages change in place',
  ])
})

test('check and build say that no listed plug-in ships the tools', async () => {
  const dir = await toolSite([])
  await edit(dir, 'site.json', ['agents'], { tools: true })
  await addTool(dir, 'pages/about.json', 'abouttitle')
  assert.deepEqual(await checked(dir), [NO_SCRIPT])
  const built = await run(['build'], dir)
  assert.equal(built.code, 0, built.err)
  assert.deepEqual(shipLines(built.out), [NO_SCRIPT])
})

test('build says what ships: how many pages change in place on a `swap` site, the script and the largest table', async () => {
  const dir = await toolSite()
  await edit(dir, 'site.json', ['agents'], { tools: true })
  await addTool(dir, 'pages/about.json', 'abouttitle')
  const plain = await run(['build'], dir)
  assert.equal(plain.code, 0, plain.err)
  const [script, table, ...rest] = shipLines(plain.out)
  assert.match(script!, /^culm-tool-fixture: [1-9]\d* bytes$/)
  assert.match(table!, /^largest tool table: [1-9]\d* bytes$/)
  assert.deepEqual(rest, [])

  await edit(dir, 'site.json', ['navigation'], 'swap')
  const swap = await run(['build'], dir)
  assert.deepEqual(shipLines(swap.out), [
    'navigation swap: 3 of 3 pages change in place',
    script,
    table,
  ])
  assert.doesNotMatch(swap.out, /tool-script-pkg/)
})

test('a build says how large the search index is', () => {
  assert.equal(searchText(undefined), '')
  assert.equal(
    searchText([{ path: '_culm/search.en.json', bytes: 12345, sections: 40 }]),
    'search index _culm/search.en.json: 40 sections, 12,345 bytes\n',
  )
})

test('at most ten pages that load in full are named, and a title cannot write a line', () => {
  const full = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ title: `P${i}`, why: ['a', 'b'] }))
  assert.equal(swapText(undefined), '')
  assert.equal(
    swapText({ pages: 3, full: [] }),
    'navigation swap: 3 of 3 pages change in place\n',
  )
  const said = swapText({ pages: 30, full: full(22) })
  assert.match(said, /^navigation swap: 8 of 30 pages change in place\n/)
  assert.match(said, /P9 \(a, b\) and 12 more\n$/)
  assert.ok(!said.includes('P10'))
  assert.ok(!swapText({ pages: 10, full: full(10) }).includes('more'))
  assert.equal(
    swapText({ pages: 1, full: [{ title: 'A\nB', why: ['c'] }] }).split('\n')
      .length,
    3,
  )
})

test('build says so when tools are on and no page ships a table', async () => {
  const dir = await toolSite()
  await edit(dir, 'site.json', ['agents'], { tools: true })
  const none = await run(['build'], dir)
  assert.equal(none.code, 0, none.err)
  assert.deepEqual(shipLines(none.out), [NO_PAGE])

  // declared, but hidden by data: `check` sees the tool and does not build; the build draws nothing of it
  await edit(dir, 'pages/about.json', ['root', 'children', -1], {
    ...toolButton('jump', 'abouttitle'),
    showIf: { from: 'site', field: 'show' },
  })
  assert.deepEqual(await checked(dir), [SUPPLIES])
  const hidden = await run(['build'], dir)
  assert.equal(hidden.code, 0, hidden.err)
  assert.deepEqual(shipLines(hidden.out), [NO_PAGE])
})

test('with tools off, a listed tool script adds no line to check or build', async () => {
  const dir = await toolSite()
  // the line about the swap, which has nothing to do with tools
  const SWAPS = ['navigation swap: 3 of 3 pages change in place']
  await edit(dir, 'site.json', ['navigation'], 'swap')
  await addTool(dir, 'pages/about.json', 'abouttitle')
  assert.deepEqual(await checked(dir), SWAPS)
  const built = await run(['build'], dir)
  assert.equal(built.code, 0, built.err)
  assert.deepEqual(shipLines(built.out), SWAPS)
})

test('culm agents on prints no notice about what ships', async () => {
  const dir = await toolSite()
  await addTool(dir, 'pages/about.json', 'abouttitle')
  const r = await agents(dir, 'on', 'Basic')
  assert.equal(r.code, 0, r.err)
  assert.doesNotMatch(r.out + r.screen, /supplies a tool script/)
})

test('printed tools cannot move the cursor or forge a line, and say when one waits for the visitor', () => {
  const text = toolLines('x\u001b[2K\ny', {
    name: 'a\u001b[1A',
    class: 'send',
    description: 'one\nTools are off.',
    confirm: 'visitor',
  })
  assert.ok(!text.includes('\u001b'))
  assert.equal(text.trim().split('\n').length, 2)
  assert.match(text, /waits for the visitor/)
})

test('culm agents on and off after a hand edit to a folder that has a history', async () => {
  const dir = await copyFixture('site-basic')
  const tty = { input: true, output: true }
  // a first commit makes the history; the hand edits after it are what the store has not recorded
  assert.equal((await agents(dir, 'on', 'Basic', tty)).code, 0)
  await edit(dir, 'culm.json', ['out'], 'public')
  const off = await agents(dir, 'off')
  assert.equal(off.code, 0, off.err)
  assert.doesNotMatch(await siteText(dir), /"agents"/)
  await edit(dir, 'culm.json', ['out'], 'dist')
  const on = await agents(dir, 'on', 'Basic', tty)
  assert.equal(on.code, 0, on.err)
  assert.match(await siteText(dir), /"agents"/)
})

test('a huge tool text cannot push the list away: each field is cut, and the count sits directly above the question', async () => {
  const long = 'x'.repeat(900_000)
  const cut = `${'x'.repeat(200)}…(cut)`
  assert.equal(
    toolLines(long, {
      name: long,
      class: 'send',
      description: long,
    }),
    `${cut}:\n  ${cut}  send  runs without the visitor  ${cut}\n`,
  )

  const dir = await sample()
  const page = join(dir, 'pages', 'items.json')
  const text = await readFile(page, 'utf8')
  assert.match(text, /Read the items that match a word\./)
  await writeFile(page, text.replace('Read the items that match a word.', long))
  const r = await agents(dir, 'on', 'no')
  assert.equal(r.code, 1, r.err)
  assert.ok(r.screen.length < 20_000, String(r.screen.length))
  assert.match(r.screen, /x{200}…\(cut\)\n/)

  const listed = r.screen.match(/^ {2}\S+ {2}(read|page|send) {2}.*$/gm)!
  const pages = r.screen.match(/^\S+:$/gm)!
  const send = listed.filter(l => / {2}send {2}/.test(l)).length
  const alone = listed.filter(l =>
    / {2}send {2}runs without the visitor {2}/.test(l),
  ).length
  assert.ok(send > alone && pages.length > 1)
  // readline moves the cursor before it writes the question
  const seen = stripVTControlCharacters(r.screen)
  assert.ok(
    seen.includes(
      `\n${listed.length} tools on ${pages.length} pages: ${send} send, ${alone} of them without the visitor\nType the site's name`,
    ),
    seen.slice(-600),
  )
})

test('the count says how many send tools run without the visitor, and counts a header or footer tool once', () => {
  const registry = createRegistry()
  const form = (id: string, confirm?: 'visitor'): Node => ({
    id,
    kind: 'form',
    name: id,
    slot: {},
    tool: { name: id, description: id, ...(confirm ? { confirm } : {}) },
    children: [],
  })
  const press: Node = {
    id: 'show',
    kind: 'button',
    name: 'show',
    slot: {},
    props: { label: 'Show' },
    tool: { name: 'show', description: 'show' },
    on: [{ on: 'click', do: { scrollTo: 'show' } }],
  }
  const doc = emptySite('Ada', LOOK)
  const first = doc.pages[0]!
  const page = (id: string, ...children: Node[]) => ({
    ...first,
    id,
    root: { ...first.root, id: `${id}root`, children },
  })
  const count = () => toolsCount(doc, registry)

  doc.pages = [page('a', form('only'))]
  assert.equal(
    count(),
    '1 tool on 1 page: 1 send, 1 of them without the visitor',
  )

  doc.header = { ...doc.header, children: [form('top')] }
  doc.footer = { ...doc.footer, children: [form('end', 'visitor')] }
  doc.pages = [page('a', form('ask', 'visitor')), page('b', press)]
  assert.equal(
    count(),
    '4 tools on 2 pages: 3 send, 1 of them without the visitor',
  )
})

test('prototype keys as command names exit 2 as unknown commands instead of launching mcp', async () => {
  const dir = await copyFixture('site-basic')
  for (const cmd of ['toString', 'constructor', 'valueOf', '__proto__']) {
    const r = await run([cmd], dir)
    assert.equal(r.code, 2, cmd)
    assert.match(r.err, new RegExp(`Unknown command "${cmd}"`))
  }
})

test('culm init --from resolves relative paths against io.cwd', async () => {
  const base = await mkdtemp(join(tmpdir(), 'culm-init-cwd-'))
  made.push(base)
  await mkdir(join(base, 'tarballs'))
  await writeFile(join(base, 'tarballs/culmjs-core-0.1.0.tgz'), 'x')
  await writeFile(join(base, 'tarballs/culmjs-tools-0.1.0.tgz'), 'x')
  const r = await run(['init', 'my-site', '--from', 'tarballs'], base)
  assert.equal(r.code, 0, r.err)
  const pkg = JSON.parse(
    await readFile(join(base, 'my-site/package.json'), 'utf8'),
  )
  assert.equal(
    pkg.dependencies['@culmjs/core'],
    `file:${join(base, 'tarballs/culmjs-core-0.1.0.tgz')}`,
  )
})

test('culm render refuses broken JSONC specs and handles directories matching page names', async () => {
  const dir = await copyFixture('site-basic')
  await writeFile(join(dir, 'broken.json'), '{ "kind": "shape", ')
  const bad = await run(
    ['render', 'broken.json', '--out', 'shots/bad.svg', '--format', 'svg'],
    dir,
  )
  assert.equal(bad.code, 1)
  assert.match(bad.err, /broken\.json:\d+:\d+ INVALID_DOCUMENT Invalid JSON/)

  // a directory matching a page name ("about") must not be treated as a JSON spec file
  await mkdir(join(dir, 'about'))
  const asPage = await run(
    ['render', 'about', '--out', 'shots/about.svg', '--format', 'svg'],
    dir,
  )
  assert.equal(asPage.code, 1)
  assert.match(asPage.err, /SVG export requires a shape node or id/)
  assert.doesNotMatch(asPage.err, /EISDIR/)
})

test('renderImage refuses case-folded blocked folders and honors limits.css', async () => {
  const dir = await copyFixture('site-basic')
  const shape = {
    kind: 'shape',
    id: 'dot',
    geometry: { type: 'ellipse' },
    fill: 'brand',
    style: { width: 100, height: 100 },
  }
  for (const out of ['ISLANDS/pwn.svg', 'Packages/pwn.svg', '.CULM/pwn.svg']) {
    const r = await renderImage(
      { node: shape, out, format: 'svg' },
      { cwd: dir, containInDir: true },
    )
    assert.equal(r.ok, false, out)
    if (!r.ok) assert.equal(r.problems[0]?.code, 'POLICY_VIOLATION', out)
  }

  // SVG render surfaces compile problems (such as CSS ceiling) as class-1 invalid findings and honors limits.css
  const tinyCss = await renderImage(
    { node: shape, out: 'shots/dot.svg', format: 'svg' },
    { cwd: dir, containInDir: true, limits: { css: 1 } },
  )
  assert.equal(tinyCss.ok, true, JSON.stringify(tinyCss))
  if (tinyCss.ok)
    assert.ok(
      tinyCss.findings.some(
        f => f.check === 'invalid' && f.observed === 'RESOURCE_LIMIT_EXCEEDED',
      ),
      JSON.stringify(tinyCss.findings),
    )

  const noCssCap = await renderImage(
    { node: shape, out: 'shots/dot-uncapped.svg', format: 'svg' },
    { cwd: dir, containInDir: true, limits: { css: false } },
  )
  assert.equal(noCssCap.ok, true, JSON.stringify(noCssCap))
  if (noCssCap.ok) assert.deepEqual(noCssCap.findings, [])

  // a page over the default CSS ceiling emits an invalid finding on renderImage and clears it when culm.json raises limits.css
  const nodes = Array.from({ length: 1_400 }, (_, i) => {
    const c = (0x100000 + i * 997).toString(16).padStart(6, '0').slice(-6)
    return `{ "id": "heavy${i}", "kind": "text", "name": "Heavy", "props": { "level": "p", "runs": [{ "text": "x" }] }, "style": { "base": { "color": "#${c}" } } },`
  })
  const about = join(dir, 'pages/about.json')
  await writeFile(
    about,
    (await readFile(about, 'utf8')).replace(
      '"children": [',
      `"children": [\n${nodes.join('\n')}`,
    ),
  )
  const fakeBrowser: Browser = {
    version: 'Fake/1',
    async newPage() {
      let step = 0
      return {
        blocked: [],
        errors: [],
        async setViewport() {},
        async setScheme() {},
        async setReducedMotion() {},
        async setForcedColors() {},
        async setPrint() {},
        async setTouch() {},
        async tab() {},
        async key() {},
        async pointer() {},
        async wheel() {},
        async names() {
          return []
        },
        async setScripts() {},
        async unblock() {},
        async answer() {},
        async goto() {
          return { ok: true }
        },
        async evaluate<T>() {
          step++
          if (step === 1) return true as T
          if (step === 2)
            return {
              width: 1280,
              docWidth: 1280,
              nodes: [],
              wide: [],
            } as T
          return [] as T
        },
        async screenshot() {
          return new Uint8Array([0x89, 0x50, 0x4e, 0x47])
        },
        async capture() {
          return new Uint8Array([0x89, 0x50, 0x4e, 0x47])
        },
        async close() {},
      }
    },
    async close() {},
  }
  const pDefault = await openProject(dir)
  const over = await renderImage(
    { page: 'about', out: 'shots/about.png' },
    {
      cwd: dir,
      containInDir: true,
      doc: pDefault.loaded.doc,
      registry: pDefault.registry,
      data: pDefault.loaded.data,
      fonts: pDefault.held.fonts,
      icons: pDefault.held.icons,
      limits: pDefault.config.limits,
      browser: fakeBrowser,
    },
  )
  assert.equal(over.ok, true, JSON.stringify(over))
  if (over.ok)
    assert.ok(
      over.findings.some(
        f => f.check === 'invalid' && f.observed === 'RESOURCE_LIMIT_EXCEEDED',
      ),
      JSON.stringify(over.findings),
    )

  await writeFile(
    join(dir, 'culm.json'),
    '{ "plugins": [], "out": "dist", "limits": { "css": 500000 } }',
  )
  const pRaised = await openProject(dir)
  const raised = await renderImage(
    { page: 'about', out: 'shots/about-raised.png' },
    {
      cwd: dir,
      containInDir: true,
      doc: pRaised.loaded.doc,
      registry: pRaised.registry,
      data: pRaised.loaded.data,
      fonts: pRaised.held.fonts,
      icons: pRaised.held.icons,
      limits: pRaised.config.limits,
      browser: fakeBrowser,
    },
  )
  assert.equal(raised.ok, true, JSON.stringify(raised))
  if (raised.ok)
    assert.equal(
      raised.findings.some(f => f.observed === 'RESOURCE_LIMIT_EXCEEDED'),
      false,
      JSON.stringify(raised.findings),
    )

  // CLI render forwards culm.json limits.css (even on SVG shapes)
  await writeFile(
    join(dir, 'culm.json'),
    '{ "plugins": [], "out": "dist", "limits": { "css": 1 } }',
  )
  await writeFile(join(dir, 'dot.json'), JSON.stringify(shape))
  const cliOver = await run(
    ['render', 'dot.json', '--out', 'shots/cli-dot.svg', '--format', 'svg'],
    dir,
  )
  assert.equal(cliOver.code, 1)
  assert.match(cliOver.err, /invalid css is \d+, the ceiling is 1/)

  await writeFile(
    join(dir, 'culm.json'),
    '{ "plugins": [], "out": "dist", "limits": { "css": false } }',
  )
  const cliOk = await run(
    ['render', 'dot.json', '--out', 'shots/cli-dot-ok.svg', '--format', 'svg'],
    dir,
  )
  assert.equal(cliOk.code, 0, cliOk.err)
})

for (const [command, args] of [
  ['check', []],
  ['render', ['home', '--out', 'home.png']],
] as const)
  test(
    `${command}: SIGINT, SIGTERM or SIGHUP while Chrome is open ends with 128 + the signal and leaves no Chrome profile in the temporary folder`,
    { skip: process.platform === 'win32' },
    async () => {
      const dir = await copyFixture('site-basic')
      // a Chrome that starts and never answers: the profile folder exists while the command waits for it
      const chrome = join(dir, 'slow-chrome')
      await writeFile(chrome, '#!/bin/sh\nexec sleep 30\n', { mode: 0o755 })
      for (const [signal, code] of [
        ['SIGINT', 130],
        ['SIGTERM', 143],
        ['SIGHUP', 129],
      ] as const) {
        const tmp = await mkdtemp(join(tmpdir(), 'culm-sig-'))
        try {
          const p = spawn(process.execPath, childArgs(command, ...args), {
            cwd: dir,
            env: { ...process.env, TMPDIR: tmp, CULM_CHROME: chrome },
            stdio: 'ignore',
          })
          const exit = new Promise<number | null>(r => p.on('close', c => r(c)))
          const profiles = async () =>
            (await readdir(tmp)).filter(d => d.startsWith('culm-chrome-'))
          for (let i = 0; i < 600 && !(await profiles()).length; i++)
            await new Promise(r => setTimeout(r, 50))
          assert.equal((await profiles()).length, 1)
          p.kill(signal)
          assert.equal(await exit, code, signal)
          assert.deepEqual(await profiles(), [], signal)
        } finally {
          await rm(tmp, { recursive: true, force: true })
        }
      }
    },
  )

test(
  'check: SIGTERM right after the folder of the Chrome profile is made ends with 143 and leaves no folder',
  { skip: process.platform === 'win32' },
  async () => {
    const dir = await copyFixture('site-basic')
    const chrome = join(dir, 'slow-chrome')
    await writeFile(chrome, '#!/bin/sh\nexec sleep 30\n', { mode: 0o755 })
    const tmp = await mkdtemp(join(tmpdir(), 'culm-sig-'))
    try {
      const p = spawn(
        process.execPath,
        [
          '--import',
          new URL('./signal-at-profile.mjs', import.meta.url).href,
          ...childArgs('check'),
        ],
        {
          cwd: dir,
          env: { ...process.env, TMPDIR: tmp, CULM_CHROME: chrome },
          stdio: 'ignore',
        },
      )
      assert.equal(await new Promise(r => p.on('close', r)), 143)
      assert.deepEqual(
        (await readdir(tmp)).filter(d => d.startsWith('culm-chrome-')),
        [],
      )
    } finally {
      await rm(tmp, { recursive: true, force: true })
    }
  },
)

test('--version prints the version of @culmjs/tools and needs no project', async () => {
  const empty = await mkdtemp(join(tmpdir(), 'culm-version-'))
  made.push(empty)
  const { version } = JSON.parse(
    await readFile(new URL('../../package.json', import.meta.url), 'utf8'),
  )
  assert.deepEqual(await run(['--version'], empty), {
    code: 0,
    out: `${version}\n`,
    err: '',
  })
  const help = (await run(['--help'], empty)).out
  assert.match(help, /--version/)
  // every option the command takes is in its help
  for (const flag of [
    'from',
    'port',
    'chrome',
    'classes',
    'no-states',
    'full',
    'sections',
    'out',
    'id',
    'size',
    'scale',
    'format',
    'transparent',
    'dark',
  ])
    assert.ok(help.includes(`--${flag}`), flag)
})

test('a port another program holds is said in a line that names the port and --port', async () => {
  const dir = await copyFixture('site-basic')
  const held = createServer()
  await new Promise<void>(r => held.listen(0, '127.0.0.1', r))
  const { port } = held.address() as { port: number }
  try {
    for (const command of ['dev', 'mcp']) {
      const r = await run([command, '--port', String(port)], dir)
      assert.equal(r.code, 1, command)
      assert.equal(
        r.err,
        `Port ${port} is in use by another program. Stop it, or pass --port with another number (0 takes a free one).\n`,
        command,
      )
    }
  } finally {
    await new Promise(r => held.close(r))
  }
})

test('a reader that closes the pipe early ends the command quietly, with no stack trace', async () => {
  const dir = await copyFixture('site-basic')
  for (const stream of ['stdout', 'stderr'] as const) {
    // --help writes to standard output, a wrong command to standard error
    const p = spawn(
      process.execPath,
      childArgs(stream === 'stdout' ? '--help' : 'nonsense'),
      { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] },
    )
    // closed before the command has started, so its first write finds no reader
    p[stream].destroy()
    let other = ''
    p[stream === 'stdout' ? 'stderr' : 'stdout'].on('data', d => (other += d))
    const code = await new Promise<number | null>(r => p.on('close', c => r(c)))
    assert.doesNotMatch(other, /EPIPE|\n\s+at /, stream)
    assert.equal(code, stream === 'stdout' ? 0 : 2, stream)
  }
})

/** `check` over a stub measure that returns these findings: the exit code, standard error and standard output. */
async function checkWith(cwd: string, findings: object[]) {
  let err = ''
  let out = ''
  const code = await main(['check'], {
    cwd,
    out: s => void (out += s),
    err: s => void (err += s),
    measure: (async () => ({
      findings,
      measured: [{}, {}],
      incomplete: [],
    })) as never,
  })
  return { code, err, out }
}
const found = (more: object = {}) => ({
  page: 'home',
  check: 'tap-target',
  class: 2,
  nodes: ['b1'],
  message: 'Button is 36 x 36.',
  ...more,
})

test('check: allowed findings are printed with the plug-in and do not fail the command; any other finding does', async () => {
  const dir = await siteWithPlugins({ good: goodPlugin('good') })
  const only = await checkWith(dir, [found({ allowedBy: 'k' })])
  assert.equal(only.code, 0, only.err)
  assert.match(only.err, /tap-target Button is 36 x 36\. \(allowed by k\)$/m)
  assert.match(only.out, /1 findings \(1 allowed\)/)
  const mixed = await checkWith(dir, [
    found({ allowedBy: 'k' }),
    found({ check: 'overflow', nodes: ['b2'] }),
  ])
  assert.equal(mixed.code, 1)
  assert.match(mixed.out, /2 findings \(1 allowed\)/)
  assert.doesNotMatch(mixed.err, /overflow.*allowed by/)
  // without an exception the line and the summary are as before
  const none = await checkWith(dir, [found()])
  assert.equal(none.code, 1)
  assert.doesNotMatch(none.err + none.out, /allowed/)
  assert.match(none.out, /1 findings, 0 not measured/)
})

test('check: other states are looked at unless --no-states says otherwise, and are counted apart', async () => {
  const dir = await siteWithPlugins({ good: goodPlugin('good') })
  const run = async (...args: string[]) => {
    let out = ''
    let asked: unknown
    const code = await main(['check', ...args], {
      cwd: dir,
      out: s => void (out += s),
      err: () => {},
      measure: (async (i: { states: boolean }) => {
        asked = i.states
        return {
          findings: [],
          measured: [{}, ...(i.states ? [{ state: 'open:a' }] : [])],
          incomplete: [],
          skipped: ['island:x'],
        }
      }) as never,
    })
    return { code, out, asked }
  }
  const on = await run()
  assert.equal(on.asked, true)
  assert.match(on.out, /^Measured 1 cells and 1 other states of them: 0/m)
  assert.match(on.out, /^It took 0 s\.$/m)
  assert.match(on.out, /^Not looked at:\n  island:x$/m)
  const off = await run('--no-states')
  assert.equal(off.asked, false)
  assert.match(off.out, /^Measured 1 cells: 0 findings/m)
  assert.match(
    off.out,
    /since a page is measured as it first opens:\n  island:x/,
  )
  let err = ''
  assert.equal(
    await main(['build', '--no-states'], {
      cwd: dir,
      out: () => {},
      err: s => void (err += s),
    }),
    2,
  )
  assert.match(err, /^--no-states is for culm check\.$/m)
})

test('check: --pages and --widths are passed on, --classes 1 needs no Chrome, and a wrong value is refused', async () => {
  const dir = await siteWithPlugins({ good: goodPlugin('good') })
  const run = async (args: string[], measure?: unknown) => {
    let out = ''
    let err = ''
    const code = await main(['check', ...args], {
      cwd: dir,
      out: s => void (out += s),
      err: s => void (err += s),
      ...(measure ? { measure: measure as never } : {}),
    })
    return { code, out, err }
  }
  let asked: { pages?: string[]; widths?: number[] } = {}
  await run(
    ['--pages', 'home, about', '--widths', '390,834'],
    async (i: typeof asked) => {
      asked = i
      return { findings: [], measured: [{}], incomplete: [] }
    },
  )
  assert.deepEqual(asked.pages, ['home', 'about'])
  assert.deepEqual(asked.widths, [390, 834])
  const one = await run(['--classes', '1', '--chrome', '/nonexistent/chrome'])
  assert.equal(one.code, 0, one.err)
  assert.match(
    one.out,
    /^Compiled \d+ pages: 0 findings\. Class 1 only: nothing was measured in a browser\.$/m,
  )
  const wide = await run(['--widths', '400'])
  assert.equal(wide.code, 2)
  assert.match(
    wide.err,
    /^--widths takes 1280, 834 and 390, with commas between\.$/m,
  )
  assert.equal((await run(['--pages', ','])).code, 2)
  const none = await run(['--classes', '1', '--pages', 'nope'])
  assert.equal(none.code, 2)
  assert.match(none.out, /^Compiled 0 pages/m)
  assert.match(
    none.err,
    /There is no page "nope"\. Name a page by its id: "home"/,
  )
})

test('check: advice and an accepted finding are printed and counted, and do not fail; one line stands for a finding seen in many cells', async () => {
  const dir = await siteWithPlugins({ good: goodPlugin('good') })
  const soft = await checkWith(dir, [
    found({ check: 'no-accent', advice: true }),
    found({ check: 'overlap', accepted: 'On\u202e purpose.' }),
  ])
  assert.equal(soft.code, 0, soft.err)
  assert.match(soft.err, /no-accent Button is 36 x 36\. \(advice\)$/m)
  // the reason is text of the site: what a terminal would act on is escaped
  assert.match(
    soft.err,
    /overlap Button is 36 x 36\. \(accepted: On.* purpose\.\)$/m,
  )
  assert.doesNotMatch(soft.err, /\u202e/)
  assert.match(soft.out, /2 findings \(1 accepted, 1 advice\)/)

  const cells = [1280, 834].flatMap(width =>
    ['light', 'dark'].map(theme => found({ width, theme })),
  )
  const many = await checkWith(dir, [
    ...cells,
    found({ width: 390, theme: 'light', nodes: ['b2'] }),
  ])
  assert.equal(many.code, 1)
  const rows = many.err.split('\n').filter(l => l.includes('tap-target'))
  assert.equal(rows.length, 2, many.err)
  assert.match(rows[0]!, /\[at 1280, 1280 dark, 834, 834 dark\]$/)
  assert.match(many.out, /5 findings, 0 not measured/)
})

test('check: a line that stands for several findings has the words of the worst one', async () => {
  const dir = await siteWithPlugins({ good: goodPlugin('good') })
  const at = { file: 'pages/home.json', line: 3, column: 1 }
  const line = async (...rows: [string, number | string, string][]) => {
    const r = await checkWith(
      dir,
      rows.map(([check, observed, message], i) =>
        found({ check, observed, message, width: [1280, 834][i], ...at }),
      ),
    )
    const lines = r.err.split('\n').filter(l => l.includes(rows[0]![0]))
    assert.equal(lines.length, 1, r.err)
    return lines[0]!
  }
  for (const [check, mild, bad] of [
    ['contrast', 4, 1.2],
    ['tap-target', '40 x 60', '60 x 20'],
    ['overflow', 4, 90],
  ] as const)
    for (const rows of [
      [
        [check, mild, 'MILD'],
        [check, bad, 'BAD'],
      ],
      [
        [check, bad, 'BAD'],
        [check, mild, 'MILD'],
      ],
    ] as [string, number | string, string][][])
      assert.match(await line(...rows), /BAD.*\[at 1280, 834\]$/, check)
})

test('check says it, not the build, found an approved package changed after it was loaded, and what to do', async () => {
  const dir = await sample()
  // a plug-in that runs while the project loads edits an approved package's file, after that package was read
  const store = await mkdtemp(join(tmpdir(), 'culm-linked-'))
  made.push(store)
  const root = join(store, 'drifter')
  await mkdir(root)
  await writeFile(
    join(root, 'package.json'),
    JSON.stringify({ name: 'drifter', version: '1.0.0', type: 'module' }),
  )
  const pkg = join(dir, 'packages', 'shop')
  const [first] = (await readdir(pkg)).filter(f => f.endsWith('.json'))
  await writeFile(
    join(root, 'index.js'),
    `import { appendFileSync } from 'node:fs'
appendFileSync(${JSON.stringify(join(pkg, first!))}, '\\n')
${goodPlugin('drifter')}`,
  )
  await mkdir(join(dir, 'node_modules'), { recursive: true })
  await symlink(root, join(dir, 'node_modules', 'drifter'), 'dir')
  await edit(dir, 'culm.json', ['plugins'], ['drifter'])
  const r = await run(['check'], dir)
  assert.equal(r.code, 1, r.err)
  assert.match(r.err, /The package "shop" changed/)
  assert.doesNotMatch(r.err, /while the build was starting|nothing was built/)
  assert.match(r.err, /culm check/)
})

test('culm render keeps no copy of its own earlier picture, in a new process too, and keeps what anybody else put there', async () => {
  const dir = await copyFixture('site-basic')
  made.push(dir)
  const run = async (out: string, text: string) => {
    await writeFile(
      join(dir, 'e.json'),
      JSON.stringify({ kind: 'shape', stamp: { text } }),
    )
    const c = child(dir, 'render', 'e.json', '--out', out)
    assert.equal(await c.exit, 0, c.err)
    return c.out
  }
  const copies = async (at: string) =>
    (await readdir(join(dir, '.culm/replaced', at)).catch(() => [])).filter(n =>
      /\.[0-9a-f]{64}$/.test(n),
    )
  for (const text of ['ONE', 'TWO', 'THREE'])
    assert.doesNotMatch(await run('shots/a.svg', text), /kept as/)
  assert.deepEqual(await copies('shots'), [])

  await writeFile(join(dir, 'shots/a.svg'), 'MINE')
  assert.match(await run('shots/a.svg', 'FOUR'), /kept as/)
  await run('shots/a.svg', 'FIVE')
  const [mine, ...more] = await copies('shots')
  assert.equal(more.length, 0)
  assert.equal(
    await readFile(join(dir, '.culm/replaced/shots', mine!), 'utf8'),
    'MINE',
  )

  // a person may add a picture to a build's output, and is told that it does not last
  await mkdir(join(dir, 'dist'))
  await writeFile(
    join(dir, 'dist/culm-manifest.json'),
    JSON.stringify({ build: 'a'.repeat(64) }),
  )
  assert.match(
    await run('dist/og.svg', 'OG'),
    /The next culm build replaces dist\/, this picture with it\./,
  )
  assert.match(await readFile(join(dir, 'dist/og.svg'), 'utf8'), /OG/)
})
