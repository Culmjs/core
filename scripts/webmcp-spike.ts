// WebMCP spike: runs the browser API and the shipped tool script in the repository's Chromium. Production code never imports this file.
//   node --conditions=@culmjs/source --import tsx scripts/webmcp-spike.ts
// Kept and rerun whenever the test browser is updated. A row it could not observe prints `not answered: <reason>`.
// The `node:test` summary printed last comes from the reused test helpers and is not part of the output.
import { createHash } from 'node:crypto'
import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { extname, join, normalize } from 'node:path'
import type { TestContext } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { version as esbuildVersion } from 'esbuild'
import { byteLength } from '../packages/core/src/compile/budgets.ts'
import { sampleApp } from '../packages/tools/__browser__/fixtures/sample-app.ts'
import { edit } from '../packages/tools/__tests__/cuj/kit.ts'
import { buildSite } from '../packages/tools/src/build/bundle.ts'
import { openProject } from '../packages/tools/src/folder/project.ts'
import {
  openBrowser,
  type OpenOptions,
  type Page,
} from '../packages/tools/src/measure/browser.ts'
import { AGENT_SOURCE } from '../packages/webmcp/src/agentSource.ts'

// ---- pure parts ----

/** The tool script's ceiling in bytes (the owner's ruling of 2026-11-30). */
export const LIMIT = 3000

/** A script against a ceiling, in UTF-8 bytes. */
export const priceScript = (code: string, limit: number) => ({
  bytes: byteLength(code),
  over: byteLength(code) > limit,
})

// ---- the sample, tools on with the plug-in, with a framed probe island ----

/** Runs in a `sandbox="allow-scripts"` `srcdoc` frame. It always reports, so silence means it did not run, not that it found nothing. */
const PROBE = `const r = { alive: true, has: 'modelContext' in document, reg: 'not tried', tools: 'not tried' }
const m = document.modelContext
const go = async () => {
  if (m) {
    try { await m.registerTool({ name: 'frameTool', description: 'Registered by the frame.', inputSchema: { type: 'object', properties: {} }, execute: () => ({}) }); r.reg = 'ok' } catch (e) { r.reg = String(e && e.name) + ': ' + String(e && e.message) }
    try { r.tools = (await m.getTools()).map(t => t.name) } catch (e) { r.tools = String(e && e.name) + ': ' + String(e && e.message) }
  }
}
go().finally(() => setInterval(() => parent.postMessage({ spikeFrame: r }, '*'), 100))
export default function () {}
`

type Json = any // eslint-disable-line @typescript-eslint/no-explicit-any -- tables and protocol replies are read by name

const PLUGINS = [
  {
    name: '@culmjs/webmcp',
    entry: fileURLToPath(
      new URL('../packages/webmcp/src/index.ts', import.meta.url),
    ),
  },
]
const cleanups: (() => unknown)[] = []
/** `sampleApp` asks its test context only to clean up afterwards. */
const context = {
  after: (f: () => unknown) => cleanups.push(f),
} as unknown as TestContext

async function build(dir: string) {
  // netlify: its `_headers` carries the policy
  await edit(dir, 'culm.json', ['host'], 'netlify')
  const project = await openProject(dir)
  if (project.loaded.problems.length)
    throw new Error(JSON.stringify(project.loaded.problems))
  const built = await buildSite(project)
  if (!built.ok) throw new Error(JSON.stringify(built.problems))
  return built
}

/** Bytes of every file the unchanged sample's build writes, with tools shipped and with tools off. */
async function totals() {
  const out: string[] = []
  for (const [name, options] of [
    ['tools shipped', { tools: true, plugins: PLUGINS }],
    ['tools off', {}],
  ] satisfies [string, Parameters<typeof sampleApp>[1]][]) {
    const built = await build(await sampleApp(context, options))
    const size = (f: string) => statSync(join(built.out, f)).size
    const all = built.files.reduce((n, f) => n + size(f), 0)
    out.push(
      `${name}: ${built.files.length} files, ${all} B (${all - size('culm-manifest.json')} B without culm-manifest.json)`,
    )
  }
  return out.join('; ')
}

const PAGES: Record<string, string> = {
  home: 'index.html',
  items: 'items/index.html',
  account: 'account/index.html',
  about: 'about/index.html',
}
const TABLE =
  /<script type="application\/json" id="culm-tools">([^<]*)<\/script>/

/** The built sample: everything on its pages is the compiler's. */
async function sample(origin: string) {
  const dir = await sampleApp(context, { tools: true, plugins: PLUGINS })
  await edit(
    dir,
    'site.json',
    ['backends', 0, 'url'],
    origin.replace('127.0.0.1', 'localhost'),
  )
  writeFileSync(join(dir, 'islands/probe.js'), PROBE)
  writeFileSync(
    join(dir, 'islands/probe.json'),
    JSON.stringify({ budget: 2000, size: { h: 40 }, load: 'visible' }),
  )
  const about = join(dir, 'pages/about.json')
  const before = readFileSync(about, 'utf8')
  const probed = before.replace(
    '"children": [',
    `"children": [{ "id": "probeisl", "kind": "island", "name": "Probe", "props": { "island": "probe", "settings": {}, "run": "framed" }, "children": [{ "id": "probefb", "kind": "text", "name": "Probe fallback", "props": { "level": "p", "runs": [{ "text": "Probe" }] } }] },`,
  )
  if (probed === before) throw new Error('the probe island was not added')
  writeFileSync(about, probed)
  const built = await build(dir)
  const html: Record<string, string> = {}
  const tables: Record<string, { text: string; entries: Json[] }> = {}
  for (const [id, file] of Object.entries(PAGES)) {
    html[id] = readFileSync(join(built.out, file), 'utf8')
    const text = TABLE.exec(html[id])?.[1] ?? ''
    tables[id] = { text, entries: text ? JSON.parse(text) : [] }
  }
  const headers = readFileSync(join(built.out, '_headers'), 'utf8')
  const policy = /Content-Security-Policy: (.*)/.exec(headers)![1]!
  return {
    out: built.out,
    html,
    tables,
    policy,
    largestTable: built.tools.largestTable,
  }
}

/** `tools`: as built. `control`: the script's hash removed from the header and the policy tag. `bare`: the built page without the script tag. */
type Variant = 'tools' | 'control' | 'bare'

const SCRIPT_TAG =
  /<script defer src="\/_culm\/agent\.js" integrity="[^"]*"><\/script>/

/** `text` without `part`; an edit that changes nothing would make a variant prove nothing. */
function without(text: string, part: string | RegExp) {
  const out = text.replace(part, '')
  if (out === text) throw new Error(`nothing to remove: ${part}`)
  return out
}

// ---- serving, localhost only ----

type Served = {
  origin: string
  server: Server
  /** Requests the sample's backend received. */
  calls: string[]
  /** Which variant of each page is answered from now on. */
  variant: Variant
  root: string
  pages: Record<Variant, Map<string, string>>
  policies: Record<Variant, string>
}

async function serve(): Promise<Served> {
  const types: Record<string, string> = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript',
    '.json': 'application/json',
  }
  const s = {
    calls: [],
    variant: 'tools',
    root: '',
    pages: { tools: new Map(), control: new Map(), bare: new Map() },
    policies: { tools: '', control: '', bare: '' },
  } as Omit<Served, 'origin' | 'server'> as Served
  s.server = createServer((req, res) => {
    const path = new URL(req.url ?? '/', 'http://x').pathname
    // the sample's backend: the same server under the name localhost, which the validator requires
    if (req.headers.host?.startsWith('localhost')) {
      if (req.method !== 'OPTIONS') s.calls.push(`${req.method} ${path}`)
      res
        .writeHead(200, {
          'content-type': 'application/json',
          'access-control-allow-origin': '*',
          'access-control-allow-headers': '*',
          'access-control-allow-methods': 'GET, POST',
        })
        .end(path === '/items' ? '[]' : '{}')
      return
    }
    const rel = normalize(
      path.endsWith('/') ? `${path}index.html` : path,
    ).replace(/^\/+/, '')
    if (rel.startsWith('..')) return void res.writeHead(404).end()
    const html = s.pages[s.variant].get(rel)
    try {
      const body = html ?? readFileSync(join(s.root, rel))
      const h: Record<string, string> = {
        'content-type': types[extname(rel)] ?? 'application/octet-stream',
      }
      if (html !== undefined)
        h['content-security-policy'] = s.policies[s.variant]
      res.writeHead(200, h).end(body)
    } catch {
      res.writeHead(404).end()
    }
  })
  await new Promise<void>(r => s.server.listen(0, '127.0.0.1', r))
  s.origin = `http://127.0.0.1:${(s.server.address() as AddressInfo).port}`
  return s
}

// ---- a second DevTools client over a local port, beside the driver's pipe ----

type Cdp = {
  send(method: string, params?: Json): Promise<Json>
  events: Json[]
  close(): void
}

async function attach(port: number, url: string): Promise<Cdp> {
  const list = (await (
    await fetch(`http://127.0.0.1:${port}/json/list`)
  ).json()) as Json[]
  const t = list.find(x => x.type === 'page' && x.url === url)
  if (!t) throw new Error(`no target at ${url}`)
  const ws = new WebSocket(t.webSocketDebuggerUrl)
  await new Promise((ok, no) => {
    ws.onopen = ok
    ws.onerror = no
  })
  let id = 0
  const wait = new Map<number, (m: Json) => void>()
  const events: Json[] = []
  ws.onmessage = e => {
    const m = JSON.parse(String(e.data))
    if (m.id) wait.get(m.id)?.(m)
    else events.push(m)
  }
  return {
    events,
    send: (method, params = {}) =>
      new Promise(r => {
        wait.set(++id, r)
        ws.send(JSON.stringify({ id, method, params }))
      }),
    close: () => ws.close(),
    frame: t.id,
  } as Cdp & { frame: string }
}

const freePort = async () => {
  const s = createServer()
  await new Promise<void>(r => s.listen(0, '127.0.0.1', r))
  const p = (s.address() as AddressInfo).port
  await new Promise(r => s.close(r))
  return p
}
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const within = <T>(p: Promise<T>, ms: number, what: string) =>
  Promise.race([
    p,
    new Promise<never>((_, no) =>
      setTimeout(() => no(new Error(`${what}: nothing within ${ms} ms`)), ms),
    ),
  ])
const short = (v: unknown) => JSON.stringify(v)

// ---- the rows ----

const FLAG = '--enable-features=WebMCPTesting,WebMCP'
const FLAG_SETS: [string, string[]][] = [
  ['no flag', []],
  [FLAG, [FLAG]],
  ['--enable-features=WebMCP', ['--enable-features=WebMCP']],
  ['--enable-blink-features=WebMCP', ['--enable-blink-features=WebMCP']],
  [
    '--enable-experimental-web-platform-features',
    ['--enable-experimental-web-platform-features'],
  ],
]

type Row = { q: string; a: string }

async function open(o: OpenOptions) {
  const b = await openBrowser(o)
  if (!b.ok) throw new Error(b.problems.map(p => p.message).join('; '))
  return b.browser
}
async function visit(page: Page, url: string) {
  const r = await page.goto(url, 15000)
  if (!r.ok) throw new Error(`${url}: ${r.problem}`)
}
const PRESENT = `JSON.stringify({ document: typeof document.modelContext, navigator: typeof navigator.modelContext })`
const NAMES = `document.modelContext.getTools().then(t => t.map(x => x.name))`

async function run(): Promise<{ version: string; rows: Row[] }> {
  const rows: Row[] = []
  const answer = async (q: string, f: () => Promise<string>) => {
    try {
      rows.push({ q, a: await within(f(), 120000, q) })
    } catch (e) {
      rows.push({
        q,
        a: `not answered: ${e instanceof Error ? e.message : String(e)}`,
      })
    }
  }
  const served = await serve()
  const { out, html, tables, policy, largestTable } = await sample(
    served.origin,
  )
  const onDisk = readFileSync(join(out, '_culm/agent.js'), 'utf8')
  const hash = `sha256-${createHash('sha256').update(onDisk).digest('base64')}`
  served.root = out
  served.policies = {
    tools: policy,
    control: without(policy, `'${hash}' `),
    bare: policy,
  }
  for (const [id, file] of Object.entries(PAGES)) {
    const page = html[id]!
    served.pages.tools.set(file, page)
    // the policy tag's spelling; the script tag's own `integrity` stays
    served.pages.control.set(file, without(page, `&#39;${hash}&#39; `))
    // a page with no tool has no script tag to take out
    served.pages.bare.set(
      file,
      tables[id]!.text ? without(page, SCRIPT_TAG) : page,
    )
  }
  const url = (p: string) => `${served.origin}/${p}`
  const expect = (id: string) => tables[id]!.entries.map(e => e.n)

  let version = 'unknown'
  const port = await freePort()
  const browser = await open({
    addArgs: [FLAG, `--remote-debugging-port=${port}`],
  })
  version = browser.version
  const page = await browser.newPage()
  await page.unblock()
  await page.setViewport(1280, 800)
  try {
    // Q2, Q1
    await answer(
      'Q2, Q1: can the API be turned on in a Chromium the driver runs, and can a test list and call tools?',
      async () => {
        const seen: string[] = []
        for (const [name, args] of FLAG_SETS) {
          const b = await open({ addArgs: args })
          try {
            const p = await b.newPage()
            await p.unblock()
            await visit(p, url('about/'))
            seen.push(`${name}: ${await p.evaluate<string>(PRESENT)}`)
          } finally {
            await b.close()
          }
        }
        await visit(page, url('items/'))
        const listed = await page.evaluate<string[]>(NAMES)
        const called = await page.evaluate<string>(`(async () => {
          const t = (await document.modelContext.getTools()).find(x => x.name === 'toggleMenu')
          const before = document.querySelector('[data-s-menu]').getAttribute('data-s-menu')
          const r = await document.modelContext.executeTool(t, {})
          return JSON.stringify({ before, returned: r, after: document.querySelector('[data-s-menu]').getAttribute('data-s-menu') })
        })()`)
        const cdp = (await attach(port, url('items/'))) as Cdp & {
          frame: string
        }
        try {
          const en = await cdp.send('WebMCP.enable')
          await sleep(300)
          const added = cdp.events
            .filter(e => e.method === 'WebMCP.toolsAdded')
            .flatMap(e => e.params.tools.map((t: Json) => t.name))
          const inv = await cdp.send('WebMCP.invokeTool', {
            frameId: cdp.frame,
            toolName: 'toggleMenu',
            input: {},
          })
          await sleep(500)
          const resp = cdp.events.find(e => e.method === 'WebMCP.toolResponded')
          return [
            `flags (page ${url('about/')}): ${seen.join('; ')}`,
            `page route: getTools() after load listed ${short(listed)}; executeTool(tool, {}) on toggleMenu gave ${called}`,
            `DevTools route (--remote-debugging-port beside the pipe): WebMCP.enable ${short(en.error ?? en.result)}, then toolsAdded listed ${short(added)}; WebMCP.invokeTool {frameId,toolName,input} gave ${short(inv.error ?? inv.result)}, toolResponded ${short(resp?.params ?? 'none in 500 ms')}`,
          ].join('<br>')
        } finally {
          cdp.close()
        }
      },
    )

    await answer(
      'Are the API names as the sources say (document.modelContext, registerTool, the signal option, the hints)?',
      async () => {
        await visit(page, url('items/'))
        return await page.evaluate<string>(`(async () => {
          const m = document.modelContext
          const proto = Object.getOwnPropertyNames(Object.getPrototypeOf(m)).filter(k => k !== 'constructor')
          const c = new AbortController()
          await m.registerTool({ name: 'sigProbe', description: 'd', inputSchema: { type: 'object', properties: {} }, execute: () => ({}) }, { signal: c.signal })
          const before = (await m.getTools()).some(t => t.name === 'sigProbe')
          c.abort()
          await new Promise(r => setTimeout(r, 50))
          const after = (await m.getTools()).some(t => t.name === 'sigProbe')
          const hints = Object.fromEntries((await m.getTools()).map(t => [t.name, Object.entries(t.annotations || {}).filter(([, v]) => v).map(([k]) => k).join('+') || 'none']))
          return JSON.stringify({ navigator: typeof navigator.modelContext, document: typeof m, members: proto, signal: { listedBeforeAbort: before, listedAfterAbort: after }, hintsAsRegistered: hints })
        })()`)
      },
    )

    await answer(
      'Q3: does registerTool run under the hash-only policy?',
      async () => {
        const got: string[] = []
        for (const v of ['tools', 'control'] as const) {
          served.variant = v
          const p = await browser.newPage()
          await p.unblock()
          await p.setViewport(1280, 800)
          try {
            await visit(p, url('items/'))
            const names = await p.evaluate<string[]>(NAMES)
            const csp = p.errors.filter(e =>
              /Content Security Policy|integrity/i.test(e),
            )
            got.push(
              `${v === 'tools' ? 'hash in the policy tag and header' : 'control, hash left out of both'}: getTools ${short(names)}; policy errors ${short(csp.map(e => e.slice(0, 160)))}`,
            )
          } finally {
            await p.close()
          }
        }
        served.variant = 'tools'
        return `hash of the built _culm/agent.js: ${hash}; in the header as built: ${policy.includes(`'${hash}'`)}<br>${got.join('<br>')}`
      },
    )

    await answer(
      'Q5: can a sandboxed srcdoc frame reach the API or the page’s tools?',
      async () => {
        const p = await browser.newPage()
        await p.unblock()
        await p.setViewport(1280, 800)
        try {
          await visit(p, url('about/'))
          const frame = await p.evaluate<string>(`(async () => {
            const f = document.querySelector('iframe[sandbox]')
            const tag = f ? 'iframe sandbox="' + f.getAttribute('sandbox') + '" srcdoc=' + f.hasAttribute('srcdoc') : 'no iframe'
            const got = await new Promise(r => {
              addEventListener('message', e => e.data && e.data.spikeFrame && r(e.data.spikeFrame))
              setTimeout(() => r(null), 5000)
            })
            return JSON.stringify({ frame: tag, report: got })
          })()`)
          const parsed = JSON.parse(frame)
          const page = await p.evaluate<string[]>(NAMES)
          if (!parsed.report)
            return `not answered: the frame's probe never reported within 5 s (${parsed.frame}); page getTools ${short(page)}`
          const r = parsed.report
          return `frame ${parsed.frame}: modelContext in the frame's document: ${r.has}; registerTool there: ${r.reg}; getTools there: ${short(r.tools)}; the page's getTools: ${short(page)} (expected ${short(expect('about'))})`
        } finally {
          await p.close()
        }
      },
    )

    await answer(
      'Q6, B: bytes of a spike script minified the way tools will minify it, and of the largest table on the sample',
      async () => {
        const s = priceScript(AGENT_SOURCE, LIMIT)
        const sizes = Object.entries(tables)
          .map(([id, t]) => ({ id, bytes: byteLength(t.text) }))
          .sort((a, b) => b.bytes - a.bytes)
        await visit(page, url('items/'))
        const ran = await page.evaluate<boolean>(
          `[...document.scripts].some(s => s.src.endsWith('/_culm/agent.js'))`,
        )
        return `tool script as the plug-in ships it (AGENT_SOURCE): ${s.bytes} B (${s.over ? 'OVER' : 'within'} ${LIMIT}); the built _culm/agent.js is this text: ${onDisk === AGENT_SOURCE} (tag present on items: ${ran})<br>tables as the compiler wrote them: ${sizes.map(l => `${l.id} ${l.bytes} B`).join(', ')}; largest ${sizes[0]!.id} ${sizes[0]!.bytes} B (the build reports ${largestTable} B)`
      },
    )

    await answer(
      'Does the browser check input against the schema before calling execute?',
      async () => {
        await visit(page, url('items/'))
        const inPage = await page.evaluate<string>(`(async () => {
          const m = document.modelContext, got = (window.schemaSaw = [])
          await m.registerTool({ name: 'schemaProbe', description: 'd', inputSchema: { type: 'object', properties: { q: { type: 'string' } }, required: ['q'] }, execute: i => { got.push(i); return {} } })
          const t = (await m.getTools()).find(x => x.name === 'schemaProbe')
          const out = []
          for (const input of [{ q: 'a' }, { q: 5 }, {}, { q: 'a', x: 1 }]) {
            const k = JSON.stringify(input)
            try { out.push(k + ' -> ' + JSON.stringify(await m.executeTool(t, input))) } catch (e) { out.push(k + ' -> threw ' + e.name + ': ' + e.message) }
          }
          return JSON.stringify({ calls: out, executeSaw: got })
        })()`)
        const cdp = (await attach(port, url('items/'))) as Cdp & {
          frame: string
        }
        try {
          await cdp.send('WebMCP.enable')
          const r: string[] = []
          for (const input of [{ q: 5 }, {}])
            r.push(
              `${short(input)} -> ${short((await cdp.send('WebMCP.invokeTool', { frameId: cdp.frame, toolName: 'schemaProbe', input })).result ?? 'error')}`,
            )
          await sleep(500)
          const invoked = cdp.events
            .filter(e => e.method === 'WebMCP.toolInvoked')
            .map(e => e.params.input)
          const saw = await page.evaluate<string>(
            'JSON.stringify(window.schemaSaw.slice(4))',
          )
          return `page executeTool: ${inPage}<br>DevTools invokeTool: ${r.join(', ')}; toolInvoked inputs ${short(invoked)}; execute saw ${saw}`
        } finally {
          cdp.close()
        }
      },
    )

    await answer(
      'After the controller is aborted, does registering the same names again succeed at once?',
      async () => {
        await visit(page, url('items/'))
        return await page.evaluate<string>(`(async () => {
          const m = document.modelContext, names = ['reA', 'reB'], spec = n => ({ name: n, description: 'd', inputSchema: { type: 'object', properties: {} }, execute: () => ({}) })
          let c = new AbortController()
          for (const n of names) await m.registerTool(spec(n), { signal: c.signal })
          let dup
          try { await m.registerTool(spec('reA')); dup = 'accepted' } catch (e) { dup = 'refused ' + e.name + ': ' + e.message }
          const rounds = []
          for (let i = 0; i < 10; i++) {
            c.abort()
            c = new AbortController()
            const r = await Promise.all(names.map(n => m.registerTool(spec(n), { signal: c.signal }).then(() => 'ok', e => e.name)))
            rounds.push(r.join('/'))
          }
          const listed = (await m.getTools()).filter(t => names.includes(t.name)).map(t => t.name)
          return JSON.stringify({ sameNameWithoutAbort: dup, tenRoundsAbortThenRegister: rounds, listedAfter: listed })
        })()`)
      },
    )

    await answer(
      'What does the caller see when the page navigates during a call?',
      async () => {
        await visit(page, url('items/'))
        await page.evaluate(
          `document.modelContext.registerTool({ name: 'navProbe', description: 'd', inputSchema: { type: 'object', properties: {} }, execute: () => { setTimeout(() => location.href = '/about/', 0); return new Promise(() => {}) } })`,
        )
        const cdp = (await attach(port, url('items/'))) as Cdp & {
          frame: string
        }
        let devtools: string
        try {
          await cdp.send('WebMCP.enable')
          const inv = await cdp.send('WebMCP.invokeTool', {
            frameId: cdp.frame,
            toolName: 'navProbe',
            input: {},
          })
          await sleep(3000)
          const after = cdp.events
            .filter(e => /^WebMCP\.(toolResponded|toolsRemoved)/.test(e.method))
            .map(e => `${e.method} ${short(e.params)}`)
          devtools = `DevTools invokeTool ${short(inv.result ?? inv.error)}, then in 3 s: ${after.length ? after.join('; ') : 'no toolResponded'}`
        } finally {
          cdp.close()
        }
        await visit(page, url('items/'))
        await page.evaluate(
          `document.modelContext.registerTool({ name: 'navProbe', description: 'd', inputSchema: { type: 'object', properties: {} }, execute: () => { setTimeout(() => location.href = '/about/', 0); return new Promise(() => {}) } })`,
        )
        let inPage: string
        try {
          inPage = `resolved ${short(
            await within(
              page.evaluate(
                `document.modelContext.getTools().then(t => document.modelContext.executeTool(t.find(x => x.name === 'navProbe'), {})).then(r => JSON.stringify(r))`,
              ),
              5000,
              'page executeTool',
            ),
          )}`
        } catch (e) {
          inPage = `the in-page caller ${e instanceof Error ? e.message : String(e)}`
        }
        return `${devtools}<br>page executeTool: ${inPage}`
      },
    )

    await answer(
      'Does an agent that reads the tool list right after load see the tools a deferred script registers?',
      async () => {
        const p = await browser.newPage()
        await p.unblock()
        await p.setViewport(1280, 800)
        try {
          await visit(p, url('items/'))
          const atLoad = await p.evaluate<string[]>(NAMES)
          await p.setViewport(390, 800)
          await sleep(300)
          const phone = await p.evaluate<string[]>(NAMES)
          const calls = await p.evaluate<string>(`(async () => {
            const m = document.modelContext, t = await m.getTools(), out = {}
            for (const [n, i] of [['toggleMenu', {}], ['openDetails', {}], ['sortItems', {}], ['filterItems', { q: 'a' }], ['filterItems', { q: 5 }], ['highlight', { row: 0 }]]) {
              const x = t.find(y => y.name === n), k = n + ' ' + JSON.stringify(i)
              try { out[k] = x ? await m.executeTool(x, i) : 'not listed' } catch (e) { out[k] = 'threw ' + e.name + ': ' + e.message }
            }
            return JSON.stringify(out)
          })()`)
          await visit(p, url('about/'))
          const about = await p.evaluate<string>(`(async () => {
            const m = document.modelContext, t = (await m.getTools()).find(y => y.name === 'sendContact')
            const r = t ? await m.executeTool(t, { email: 'a@b.c', message: 'hi' }) : 'not listed'
            return JSON.stringify({ hints: t && t.annotations, result: r, focused: document.activeElement && document.activeElement.outerHTML.slice(0, 40) })
          })()`)
          return `desktop, getTools at the load event: ${short(atLoad)} (table ${short(expect('items'))})<br>after resize to 390 px: ${short(phone)}<br>calls through the tool script, still at 390 px: ${calls}<br>sendContact (confirm visitor, 390 px): ${about}`
        } finally {
          await p.close()
        }
      },
    )

    await answer(
      'Q7: is a trial token needed, and does it work as a <meta>?',
      async () => {
        const b = await open({})
        try {
          const p = await b.newPage()
          await p.unblock()
          await visit(p, url('about/'))
          return `with no launch flag: ${await p.evaluate<string>(PRESENT)}, so in this build the API is off unless something turns it on<br>not answered: whether a token turns it on, and whether it works as a <meta>: no trial token is available to the spike, and registering one is outside it`
        } finally {
          await b.close()
        }
      },
    )
  } finally {
    await page.close().catch(() => {})
    await browser.close()
  }

  await answer(
    'With document.modelContext deleted, does a page with the spike script behave identically?',
    async () => {
      const b = await open({
        addArgs: [FLAG],
        initScript:
          'delete Document.prototype.modelContext; delete document.modelContext',
      })
      const runs: Record<string, Json> = {}
      try {
        for (const script of [true, false]) {
          served.variant = script ? 'tools' : 'bare'
          for (const [id, file] of Object.entries(PAGES)) {
            const p = await b.newPage()
            await p.unblock()
            await p.setViewport(1280, 800)
            served.calls.length = 0
            try {
              await visit(p, url(file.replace('index.html', '')))
              await sleep(1500)
              const dom = await p.evaluate<string>(`(() => {
                const c = document.documentElement.cloneNode(true)
                for (const s of c.querySelectorAll('script[src$="agent.js"]')) s.remove()
                return JSON.stringify({ gone: !('modelContext' in document), html: c.outerHTML })
              })()`)
              runs[`${script}|${id}`] = {
                ...JSON.parse(dom),
                calls: [...served.calls].sort(),
                errors: [...p.errors],
              }
            } finally {
              await p.close()
            }
          }
        }
      } finally {
        await b.close()
        served.variant = 'tools'
      }
      return `compared with the same page without the tool script, the API deleted in both (a run with the API present is not compared)<br>${Object.keys(
        PAGES,
      )
        .map(id => {
          // without a tool script, `bare` is the page itself
          if (!tables[id]!.text)
            return `${id}: no tool script on this page, not compared`
          const a = runs[`true|${id}`]
          const z = runs[`false|${id}`]
          return `${id}: API gone ${a.gone && z.gone}; DOM ${a.html === z.html ? 'same' : 'DIFFERS'}; backend calls ${short(a.calls) === short(z.calls) ? `same ${short(a.calls)}` : `DIFFER ${short(a.calls)} vs ${short(z.calls)}`}; console ${short(a.errors) === short(z.errors) ? `same (${a.errors.length})` : `DIFFERS ${short(a.errors)} vs ${short(z.errors)}`}`
        })
        .join('<br>')}`
    },
  )
  served.server.close()
  return { version, rows }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    const bytes = await totals()
    const { version, rows } = await run()
    console.log(
      `Browser: ${version} (what openBrowser() picks with no executable). Date: ${new Date().toISOString().slice(0, 10)}.\n`,
    )
    console.log('| Question | Observed |\n| --- | --- |')
    for (const r of rows)
      console.log(
        `| ${r.q.replaceAll('|', '\\|')} | ${r.a.replaceAll('|', '\\|')} |`,
      )
    console.log(
      `\nBuilt files of the unchanged sample (netlify), ${bytes}.\nesbuild ${esbuildVersion}; Node ${process.versions.node}.`,
    )
  } finally {
    for (const f of cleanups) await f()
  }
}
