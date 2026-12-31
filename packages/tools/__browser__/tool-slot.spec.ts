import assert from 'node:assert/strict'
import '../../core/__tests__/asWritten.ts'
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { extname, join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { edit } from '../__tests__/cuj/kit.ts'
import { buildSite } from '../src/build/bundle.ts'
import { openProject } from '../src/folder/project.ts'
import { openBrowser, type Page } from '../src/measure/browser.ts'
import { MIME } from '../src/shared.ts'
import { builtHashes, sampleApp } from './fixtures/sample-app.ts'

// The tools-off snapshot is never written here: tools-off-snapshot.spec owns it.
const OFF = new URL('./fixtures/app-tools-off.snapshot.json', import.meta.url)
const SHIPPED = new URL(
  './fixtures/app-tools-shipped.snapshot.json',
  import.meta.url,
)
const plugins = [
  {
    name: 'culm-tool-fixture',
    entry: fileURLToPath(
      new URL(
        '../__tests__/fixtures/tool-script-pkg/index.js',
        import.meta.url,
      ),
    ),
  },
]
const { default: fixture } = (await import(
  pathToFileURL(plugins[0]!.entry).href
)) as { default: { toolScript: { code: string; more: string } } }
const PAGES = [
  'index.html',
  'items/index.html',
  'account/index.html',
  'about/index.html',
]
const HOST_FILES = ['_headers', 'vercel.json', 'firebase.json']
// the same matcher proves the script ran and, in the control, that the policy stopped it
const POLICY_ERROR = /Content Security Policy|integrity/i

const json = async (u: URL) => JSON.parse(await readFile(u, 'utf8'))

/** Builds for netlify, whose `_headers` carries the policy. */
async function build(dir: string) {
  await edit(dir, 'culm.json', ['host'], 'netlify')
  const built = await buildSite(await openProject(dir))
  assert.ok(built.ok, JSON.stringify(!built.ok && built.problems))
  return built
}

const META = /<meta http-equiv="Content-Security-Policy" content="[^"]*">/
/**
 * A page without what tools add: the table, the marks, the tool script tag, the `data-n` value, the policy tag and the nav tag (a page loaded in full has none), and the live
 * row ceilings, which fall because the table and the tag take two of the page's elements (Component 5).
 */
const strip = (html: string) =>
  html
    .replace(META, '')
    // a page that loads the tool script keeps every base rule group (beta.4 B2): the tools-off page may hold fewer
    .replace(
      /:where\(\*,\*::before,\*::after\)\{box-sizing:border-box\}.*?font:500 14px\/1\.4 system-ui,sans-serif\}/,
      '',
    )
    .replace(/ data-l-max="\d+"/g, ' data-l-max=""')
    .replace(/ data-n="[^"]*"/, ' data-n=""')
    .replace(TABLE, '')
    .replace(
      /<script defer src="\/_culm\/agent(-tools)?\.js" integrity="[^"]*"><\/script>/g,
      '',
    )
    .replace(/ data-tf?="[^"]*"/g, '')
    // a page loaded in full never swaps, so the tools-on page does not load the file the tools-off page does
    .replace(
      /<script defer src="\/_culm\/nav\.js" integrity="[^"]*"><\/script>/,
      '',
    )
const TABLE =
  /<script type="application\/json" id="culm-tools">([^<]*)<\/script>/
/** The table as shipped: its tool names and its bytes. */
const tableOf = (html: string) => {
  const t = TABLE.exec(html)?.[1]
  return t === undefined
    ? undefined
    : {
        // an entry that needs the second script is wrapped
        names: (JSON.parse(t) as { n: string; m?: { n: string } }[]).map(
          e => (e.m ?? e).n,
        ),
        bytes: Buffer.byteLength(t),
      }
}

test('tools on and no tool script: every file and header equals the tools-off build', async t => {
  const dir = await sampleApp(t, { tools: true })
  assert.equal((await build(dir)).tools.unshipped, true, 'tools are on')
  assert.deepEqual(await builtHashes(dir), await json(OFF))
})

test('tools off and the tool script listed: every file and header equals the tools-off build', async t => {
  const dir = await sampleApp(t, { plugins })
  const built = await build(dir)
  assert.equal(built.tools.script?.plugin, 'culm-tool-fixture')
  assert.deepEqual(built.swap?.full, [])
  assert.deepEqual(await builtHashes(dir), await json(OFF))
})

test('tools on with the tool script: the shipped snapshot, and each page is the tools-off page plus what tools add', async t => {
  const onDir = await sampleApp(t, { tools: true, plugins })
  const now = await builtHashes(onDir)
  if (process.env.CULM_UPDATE_SNAPSHOT === '1')
    await writeFile(SHIPPED, JSON.stringify(now, null, 2) + '\n')
  assert.deepEqual(now, await json(SHIPPED))

  // against the tools-off snapshot: two files more, and only pages and header files differ
  const off: Record<string, string> = await json(OFF)
  assert.deepEqual(
    Object.keys(now),
    [...Object.keys(off), '_culm/agent.js', '_culm/agent-tools.js'].sort(),
  )
  assert.deepEqual(
    Object.keys(off).filter(f => off[f] !== now[f]),
    [...HOST_FILES, ...PAGES].filter(f => f in off).sort(),
  )

  const on = await build(onDir)
  const plain = await build(await sampleApp(t))
  const text = (out: string, f: string) => readFile(join(out, f), 'utf8')
  const agent = await readFile(join(on.out, '_culm/agent.js'))
  assert.equal(agent.toString('utf8'), fixture.toolScript.code)
  const sri = (code: string | Buffer) =>
    `sha256-${createHash('sha256').update(code).digest('base64')}`
  const hash = sri(agent)
  const second = sri(fixture.toolScript.more)

  // the policy header carries both hashes, and without them is the tools-off header
  const headers = await text(on.out, '_headers')
  assert.ok(headers.includes(` '${hash}'`))
  assert.ok(headers.includes(` '${second}'`))
  assert.equal(
    headers.replace(` '${hash}'`, '').replace(` '${second}'`, ''),
    await text(plain.out, '_headers'),
  )

  assert.equal(on.swap?.pages, 4)
  assert.deepEqual(on.swap?.full, [])
  const tables: Record<string, ReturnType<typeof tableOf>> = {}
  for (const f of PAGES) {
    const a = await text(on.out, f)
    const b = await text(plain.out, f)
    tables[f] = tableOf(a)
    assert.ok(META.exec(a)![0].includes(` &#39;${hash}&#39;`), f)
    assert.equal(
      META.exec(a)![0]
        .replace(` &#39;${hash}&#39;`, '')
        .replace(` &#39;${second}&#39;`, ''),
      META.exec(b)![0],
      f,
    )
    assert.equal(strip(a), strip(b), f)
    // only the page whose form waits for the visitor loads the second script
    assert.equal(a.includes('agent-tools.js'), f === 'about/index.html', f)
    if (f === 'index.html') {
      // a page with no tool on a site where another page has one differs only in its policy tag
      assert.equal(a.replace(META, ''), b.replace(META, ''))
      assert.match(a, /<html[^>]* data-n="1"/)
    } else {
      assert.match(a, /<html[^>]* data-n="1"/, f)
      assert.match(
        a,
        new RegExp(
          `<script defer src="/_culm/agent\\.js" integrity="${hash.replace(/[+/]/g, '\\$&')}"></script>`,
        ),
        f,
      )
    }
  }
  // the one live list, on items, has room for one row fewer
  const maxes = async (out: string) =>
    [
      ...(await text(out, 'items/index.html')).matchAll(/ data-l-max="(\d+)"/g),
    ].map(m => Number(m[1]))
  // 0.0.1-beta.9: the skip link of a page with a header menu is one element more (3.8), so the plain page's count is one lower (was 650) and the tool page's is as it was (649)
  assert.deepEqual(await maxes(plain.out), [649])
  // the preload of the live script is one element more on both, which costs a row here only (was 649)
  assert.deepEqual(await maxes(on.out), [648])
  t.diagnostic(`table bytes: ${JSON.stringify(tables)}`)
  assert.deepEqual(Object.fromEntries(PAGES.map(f => [f, tables[f]?.names])), {
    'index.html': undefined,
    'items/index.html': [
      'highlight',
      'filterItems',
      'toggleMenu',
      'openDetails',
      'sortItems',
    ],
    'account/index.html': ['saveAccount'],
    'about/index.html': ['sendContact'],
  })
  assert.equal(
    on.tools.largestTable,
    Math.max(...PAGES.map(f => tables[f]?.bytes ?? 0)),
  )
})

/** Serves a built folder with the site's policy as a response header, as a host does; `html` may change a page on the way out. */
async function serve(
  t: TestContext,
  out: string,
  header: string,
  html = (s: string) => s,
) {
  const server = createServer(async (req, res) => {
    let path = new URL(req.url!, 'http://x').pathname
    if (path.endsWith('/')) path += 'index.html'
    if (path.includes('..') || path === '/favicon.ico')
      return void res.writeHead(404).end()
    let body: string | Buffer
    try {
      body = await readFile(join(out, path.slice(1)))
    } catch {
      return void res.writeHead(404).end()
    }
    if (extname(path) === '.html') body = html(body.toString('utf8'))
    res
      .setHeader('content-type', MIME[extname(path)] ?? 'text/html')
      .setHeader('content-security-policy', header)
      .end(body)
  })
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
  t.after(
    () =>
      new Promise<void>(r => {
        server.close(() => r())
        server.closeAllConnections()
      }),
  )
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const NAMES = `document.documentElement.getAttribute('data-culm-tool-names')`

/** Opens `/account/` in Chromium with no request answered by the driver, once its deferred scripts have run. */
async function account(t: TestContext, origin: string): Promise<Page> {
  const b = await openBrowser()
  assert.ok(b.ok, JSON.stringify(b))
  t.after(() => b.browser.close())
  const p = await b.browser.newPage()
  t.after(() => p.close())
  await p.unblock()
  await p.setViewport(1280, 900)
  assert.ok((await p.goto(origin + '/account/', 10000)).ok)
  for (let n = 0; n < 100; n++) {
    if (await p.evaluate<boolean>(`document.readyState === 'complete'`)) break
    await sleep(20)
  }
  // a deferred script runs before the load event; a moment more for the console to report
  await sleep(300)
  return p
}

async function onSite(t: TestContext) {
  const built = await build(await sampleApp(t, { tools: true, plugins }))
  const header = /Content-Security-Policy: (.+)\n/.exec(
    await readFile(join(built.out, '_headers'), 'utf8'),
  )![1]!
  const agent = await readFile(join(built.out, '_culm/agent.js'))
  const hash = `sha256-${createHash('sha256').update(agent).digest('base64')}`
  return { out: built.out, header, hash }
}

test('in Chromium the account page runs the tool script under the site’s own policy', async t => {
  const { out, header } = await onSite(t)
  const p = await account(t, await serve(t, out, header))
  assert.equal(await p.evaluate(NAMES), 'saveAccount')
  assert.deepEqual(
    p.errors.filter(e => POLICY_ERROR.test(e)),
    [],
  )
})

test('control: with the script’s hash taken out of the header and the policy tag, the policy stops it', async t => {
  const { out, header, hash } = await onSite(t)
  const bare = header.replace(` '${hash}'`, '')
  assert.notEqual(bare, header)
  const page = await readFile(join(out, 'account/index.html'), 'utf8')
  assert.ok(page.includes(` &#39;${hash}&#39;`))
  const p = await account(
    t,
    await serve(t, out, bare, s => s.replace(` &#39;${hash}&#39;`, '')),
  )
  assert.equal(await p.evaluate(NAMES), null)
  assert.ok(
    p.errors.some(e => POLICY_ERROR.test(e)),
    JSON.stringify(p.errors),
  )
})
