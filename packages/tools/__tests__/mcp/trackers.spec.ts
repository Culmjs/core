import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import http from 'node:http'
import { join } from 'node:path'
import { buildSite } from '../../src/build/bundle.ts'
import { main } from '../../src/cli/main.ts'
import { startDev } from '../../src/dev/server.ts'
import { folderMcpOptions } from '../../src/mcp/folderOptions.ts'
import { createMcpServer } from '../../src/mcp/server.ts'
import { runMeasure } from '../../src/measure/run.ts'
import { openProject } from '../../src/folder/project.ts'
import { copyFixture } from '../fixtures.ts'
import { connectClient } from './serve.ts'

const HEAD = { name: 'google-site-verification', content: 'abc123' }
const TAGS = {
  plugins: [],
  out: 'dist',
  head: [{ meta: HEAD }],
  analytics: { plausible: { domain: 'example.com' } },
}

/** A copy of the fixture site whose culm.json holds `culm`. */
async function folder(culm: unknown = TAGS) {
  const dir = await copyFixture('site-basic')
  await writeFile(join(dir, 'culm.json'), JSON.stringify(culm))
  return dir
}

/** A browser that finds nothing wrong and keeps the HTML each page was served, by path. */
const capturing = () => {
  const html: Record<string, string> = {}
  let serve: ((url: string) => Promise<unknown>) | undefined
  const page = {
    close: async () => {},
    blocked: [] as string[],
    errors: [] as string[],
    setViewport: async () => {},
    setScheme: async () => {},
    setReducedMotion: async () => {},
    setTouch: async () => {},
    pointer: async () => {},
    tab: async () => {},
    setScripts: async () => {},
    unblock: async () => {},
    answer: async (f: typeof serve) => {
      serve = f
    },
    goto: async (url: string) => {
      const a = (await serve?.(url)) as { body?: string } | undefined
      if (typeof a?.body === 'string') html[new URL(url).pathname] = a.body
      return { ok: true }
    },
    screenshot: async () => new Uint8Array(),
    capture: async () => new Uint8Array([1, 2, 3]),
    evaluate: async (expr: string) => {
      const m = /\)\(document, window, (\d+)\)$/.exec(expr)
      if (m) return { width: +m[1]!, docWidth: +m[1]!, nodes: [], wide: [] }
      return expr.includes('fonts.ready') ? true : []
    },
  }
  return {
    html,
    browser: {
      version: 'Fake/1',
      newPage: async () => page,
      close: async () => {},
    } as never,
  }
}

const policyOf = (html: string | undefined) =>
  /<meta http-equiv="Content-Security-Policy" content="([^"]*)">/.exec(
    html ?? '',
  )?.[1]
const headOf = (html: string | undefined) =>
  (html ?? '').slice(
    (html ?? '').indexOf('<head>'),
    (html ?? '').indexOf('</head>'),
  )
const META = '<meta name="google-site-verification" content="abc123">'

const get = (port: number, path: string) =>
  new Promise<string>((ok, bad) =>
    http
      .get({ host: '127.0.0.1', port, path }, res => {
        let body = ''
        res.setEncoding('utf8')
        res.on('data', c => (body += c))
        res.on('end', () => ok(body))
      })
      .on('error', bad),
  )

test('build, dev, check, the MCP tools and render all write the same head and the same policy text for one culm.json', async () => {
  const dir = await folder()
  const seen: Record<string, string | undefined> = {}

  const built = await buildSite(await openProject(dir))
  assert.ok(built.ok, JSON.stringify(!built.ok && built.problems))
  seen.build = await readFile(join(built.out, 'index.html'), 'utf8')

  const dev = await startDev(dir, { port: 0 })
  try {
    seen.dev = await get(dev.port, '/')
  } finally {
    await dev.close()
  }

  const checked = capturing()
  const code = await main(['check'], {
    cwd: dir,
    out: () => {},
    err: () => {},
    measure: (input =>
      runMeasure({ ...input, browser: checked.browser })) as typeof runMeasure,
  })
  assert.notEqual(code, 2)
  seen.check = checked.html['/']

  const rendered = capturing()
  // findings on the fixture make the exit code 1; what matters is the page it served
  assert.ok(
    (await main(['render', 'home', '--out', 'shots/home.png'], {
      cwd: dir,
      out: () => {},
      err: () => {},
      browser: rendered.browser,
    })) < 2,
  )
  seen.render = rendered.html['/']

  const mcp = capturing()
  const call = await connectClient(
    createMcpServer({
      ...(await folderMcpOptions(
        dir,
        await openProject(dir),
        undefined,
        undefined,
        {
          local: true,
        },
      )),
      browser: mcp.browser,
    }),
  )
  assert.equal((await call('measure', { pages: ['home'] })).error, false)
  seen.mcpMeasure = mcp.html['/']
  assert.equal(
    (await call('render', { page: 'home', out: 'shots/m.png' })).error,
    false,
  )
  seen.mcpRender = mcp.html['/']
  const b = await call('build')
  assert.equal(b.error, false, JSON.stringify(b.json))
  seen.mcpBuild = await readFile(join(dir, 'dist', 'index.html'), 'utf8')

  for (const [who, html] of Object.entries(seen)) {
    assert.ok(headOf(html).includes(META), `${who} writes the verification tag`)
    assert.equal(headOf(html).split(META).length, 2, `${who} writes it once`)
  }
  // The dev page adds its own client to script-src and connect-src. A rendered or measured page loads no script, so the beacon's hash
  // is the one thing its script-src lacks: it is taken out of the others before the lists are compared.
  const beaconHash =
    /<script [^>]*src="\/_culm\/beacon\.js"[^>]*integrity="([^"]+)"/.exec(
      seen.build ?? '',
    )?.[1]
  assert.ok(beaconHash, 'the build lists the beacon with its hash')
  const clean = (who: string, skip: RegExp) =>
    policyOf(seen[who])!
      .replaceAll('&#39;', "'")
      .replaceAll(`'${beaconHash}'`, "'none'")
      .replace(/ {2,}/g, ' ')
      .replace(/ ;/g, ';')
      .split(';')
      .map(d => d.trim())
      .filter(d => !skip.test(d))
      .join('; ')
  const SKIP: Record<string, RegExp> = { dev: /^(script-src|connect-src) / }
  for (const who of Object.keys(seen)) {
    const skip = SKIP[who] ?? /^$/
    assert.equal(
      clean(who, skip),
      clean('build', skip),
      `${who} has the build's policy`,
    )
  }
  // Plausible is configured: all six open connect-src to its origin (the dev page adds its own, so its list is read, not compared),
  // none opens script-src to it, and every one that is not the dev page has the build's whole connect-src
  const directive = (who: string, name: string) =>
    policyOf(seen[who])!
      .replaceAll('&#39;', "'")
      .split(';')
      .map(d => d.trim())
      .find(d => d.startsWith(name + ' '))!
  for (const who of Object.keys(seen)) {
    assert.ok(
      directive(who, 'connect-src').split(' ').includes('https://plausible.io'),
      `${who}: ${directive(who, 'connect-src')}`,
    )
    assert.ok(!directive(who, 'script-src').includes('plausible'), who)
    assert.ok(!directive(who, 'form-action').includes('plausible'), who)
    if (who !== 'dev')
      assert.equal(
        directive(who, 'connect-src'),
        directive('build', 'connect-src'),
        who,
      )
  }
  assert.equal(
    directive('build', 'connect-src'),
    'connect-src https://plausible.io',
  )
  // the pages a visitor gets (build, dev, the MCP build) carry the same beacon tag; a measured or rendered page runs no script
  const beacon = (html: string | undefined) =>
    /<script [^>]*src="\/_culm\/beacon\.js"[^>]*>/.exec(html ?? '')?.[0]
  assert.ok(beacon(seen.build), 'the build writes the beacon tag')
  for (const who of ['dev', 'mcpBuild'])
    assert.equal(
      beacon(seen[who]),
      beacon(seen.build),
      `${who} writes the same beacon tag`,
    )
  for (const who of ['check', 'render', 'mcpMeasure', 'mcpRender'])
    assert.equal(beacon(seen[who]), undefined, `${who} loads no script`)
})

test('a head in culm.json that compileSite refuses stops the build with a sentence that names head', async () => {
  const dir = await folder({
    ...TAGS,
    head: [{ meta: { name: 'viewport', content: 'width=1' } }],
  })
  const r = await buildSite(await openProject(dir))
  assert.equal(r.ok, false)
  assert.ok(
    !r.ok && r.problems.some(p => /head/.test(p.message)),
    JSON.stringify(!r.ok && r.problems),
  )
})

test('a hand edit of analytics or head while a session runs refuses writes, and says to start the server again', async () => {
  for (const [key, to] of [
    ['analytics', { plausible: { domain: 'other.example.com' } }],
    ['head', [{ meta: { name: 'msvalidate.01', content: 'x' } }]],
  ] as const) {
    const dir = await folder()
    const call = await connectClient(
      createMcpServer(
        await folderMcpOptions(
          dir,
          await openProject(dir),
          undefined,
          undefined,
          {
            local: true,
          },
        ),
      ),
    )
    const first = await call('describe')
    assert.equal(first.error, false, JSON.stringify(first.json))
    const n = first.json.revision as number
    // a comment and a changed limit are not the keys: still served
    await writeFile(
      join(dir, 'culm.json'),
      JSON.stringify({ ...TAGS, limits: { css: 99999 } }),
    )
    assert.equal((await call('describe')).error, false)
    await writeFile(
      join(dir, 'culm.json'),
      JSON.stringify({ ...TAGS, [key]: to }),
    )
    const w = await call('write', {
      baseRevision: n,
      page: 'home',
      ops: [{ op: 'insert', node: { kind: 'text', id: 'one', text: 'one' } }],
    })
    assert.equal(w.error, true, `${key}: ${JSON.stringify(w.json)}`)
    const p = w.json.problems[0]
    assert.equal(p.code, 'POLICY_VIOLATION')
    assert.equal(p.file, 'culm.json')
    assert.equal(
      p.message,
      `The ${key} in culm.json changed after this session began. Nothing was read or written; start the MCP server again (a host builds its options again) to use it.`,
    )
    assert.ok(p.message.length < 220)
    // a build or a standalone node render reads the same head, so it stops too
    for (const [tool, args] of [
      ['build', {}],
      ['render', { node: { kind: 'text', id: 't', text: 't' }, format: 'svg' }],
    ] as const) {
      const r = await call(tool, args)
      assert.equal(r.error, true, `${key} ${tool}: ${JSON.stringify(r.json)}`)
      assert.equal(r.json.problems[0].code, 'POLICY_VIOLATION', tool)
    }
    // a server started now has the new value
    const fresh = await connectClient(
      createMcpServer(
        await folderMcpOptions(
          dir,
          await openProject(dir),
          undefined,
          undefined,
          {
            local: true,
          },
        ),
      ),
    )
    assert.equal((await fresh('describe')).error, false)
  }
})

test('an agent cannot write analytics or head: the limits op takes css only, and no op writes culm.json or puts either key in site.json', async () => {
  const dir = await folder()
  const call = await connectClient(
    createMcpServer(
      await folderMcpOptions(
        dir,
        await openProject(dir),
        undefined,
        undefined,
        {
          local: true,
        },
      ),
    ),
  )
  const culm = await readFile(join(dir, 'culm.json'), 'utf8')
  const site = await readFile(join(dir, 'site.json'), 'utf8')
  const n = (await call('describe')).json.revision as number
  for (const op of [
    { op: 'limits', analytics: { plausible: { domain: 'evil.example.com' } } },
    { op: 'limits', head: [{ meta: { name: 'a', content: 'b' } }] },
    { op: 'limits', css: 24000, analytics: { consent: 'none' } },
  ]) {
    const w = await call('write', { baseRevision: n, ops: [op] })
    assert.equal(w.error, true, JSON.stringify(op))
  }
  for (const op of [
    { op: 'site', analytics: { plausible: { domain: 'evil.example.com' } } },
    { op: 'site', head: [{ meta: { name: 'a', content: 'b' } }] },
  ]) {
    const w = await call('write', { baseRevision: n, ops: [op] })
    assert.equal(w.error, true, JSON.stringify(op))
  }
  assert.equal(await readFile(join(dir, 'culm.json'), 'utf8'), culm)
  assert.equal(await readFile(join(dir, 'site.json'), 'utf8'), site)
})
