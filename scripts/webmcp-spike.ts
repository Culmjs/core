// WebMCP first-task spike: runs the browser API in the repository's Chromium before any production code. Production code never imports this file.
//   node --conditions=@culmjs/source --import tsx scripts/webmcp-spike.ts
// Kept and rerun whenever the test browser is updated. A row it could not observe prints `not answered: <reason>`.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { extname, join, normalize } from 'node:path'
import { pathToFileURL } from 'node:url'
import { transformSync } from 'esbuild'
import { byteLength } from '../packages/core/src/compile/budgets.ts'
import { toolsOf } from '../packages/core/src/validate/origins.ts'
import { buildSite } from '../packages/tools/src/build/bundle.ts'
import { openProject } from '../packages/tools/src/folder/project.ts'
import {
  openBrowser,
  type OpenOptions,
  type Page,
} from '../packages/tools/src/measure/browser.ts'
import { addTarball } from '../packages/tools/src/packages/add.ts'
import { approvePackage } from '../packages/tools/src/packages/approve.ts'

// ---- pure parts ----

/** The design's per-script ceiling (`BUDGETS.toolScript`, not yet in core). */
export const LIMIT = 2500

/** A script against a ceiling, in UTF-8 bytes. */
export const priceScript = (code: string, limit: number) => ({
  bytes: byteLength(code),
  over: byteLength(code) > limit,
})

/** Entry 53a's transform (TypeScript to one call), then entry 44's (minify), copied because neither exists yet. */
export function scriptText(source: string) {
  const plain = transformSync(source, { loader: 'ts', target: 'es2017' })
    .code.trim()
    .replace(/^export function hostAgent/, 'function')
  const wrapped = `(${plain})(document,window)`
  const minified = transformSync(wrapped, {
    minify: true,
    target: 'es2017',
  }).code.trimEnd()
  return { wrapped, minified }
}

// ---- the spike tool script: every path of Component 7 ----

export const AGENT_SOURCE = `export function hostAgent(d: Document, w: Window) {
  const mc = (d as any).modelContext
  const el = d.getElementById('culm-tools')
  if (!mc || !el) return
  let list: any[]
  try {
    list = JSON.parse(el.textContent || '')
  } catch (e) {
    return
  }
  if (!Array.isArray(list)) return
  let ctl: AbortController | undefined
  let last = ''
  const q = (s: string) => d.querySelector(s) as HTMLElement | null
  const fail = (reason: string) => ({ ok: false, reason })
  function shown(e: any) {
    const x = q('[data-t~="' + e.n + '"]')
    return x && x.getClientRects().length ? x : null
  }
  function check(e: any, input: any) {
    const s = e.i || {}
    const p = s.properties || {}
    if (!input || typeof input != 'object') return false
    for (const r of s.required || []) if (!(r in input)) return false
    for (const k in input) {
      const t = p[k]
      const v = input[k]
      if (!t) return false
      if (t.type == 'number' ? typeof v != 'number' : t.type == 'boolean' ? typeof v != 'boolean' : typeof v != 'string') return false
    }
    return true
  }
  function fill(form: Element, e: any, input: any) {
    for (const k in e.p || {}) {
      if (!(k in input)) continue
      const f = form.querySelector(e.l ? '[data-key="' + e.p[k] + '"]' : '[name="' + e.p[k] + '"]') as HTMLInputElement | null
      if (!f) continue
      f.value = String(input[k])
      f.dispatchEvent(new Event('input', { bubbles: true }))
      f.dispatchEvent(new Event('change', { bubbles: true }))
    }
  }
  function settle(node: Element, go: () => void) {
    return new Promise<any>(res => {
      let wrote = false
      const o = new MutationObserver(() => {
        wrote = true
        const v = node.getAttribute('data-s-live')
        if (v != 'loading') {
          o.disconnect()
          res({ state: v })
        }
      })
      o.observe(node, { attributes: true, attributeFilter: ['data-s-live'] })
      go()
      o.takeRecords().length && (wrote = true)
      if (!wrote) {
        o.disconnect()
        res(fail('not-started'))
      }
    })
  }
  function count(e: any, x: Element, r: any) {
    const t = x.querySelector('template')
    if (e.m && t && t.parentElement && r && r.state) r.count = t.parentElement.childElementCount - e.m
    return r
  }
  async function act(e: any, input: any): Promise<any> {
    const x = shown(e)
    if (!x) return fail('not-ready')
    if (!check(e, input)) return fail('invalid')
    if (e.k == 'c') {
      x.click()
      if (!e.s) return {}
      const h = x.closest('[data-s-' + e.s + ']')
      return { state: h && h.getAttribute('data-s-' + e.s) }
    }
    if (e.k == 'a') {
      let reply: (v: any) => void = () => {}
      const got = new Promise(r => (reply = r))
      const ev = new CustomEvent('culm-act', { cancelable: true, detail: { name: e.n, input: input, reply: reply } })
      x.dispatchEvent(ev)
      if (!ev.defaultPrevented) return fail('not-ready')
      return JSON.parse(JSON.stringify(await got))
    }
    const tf = e.k == 't' ? q('[data-tf~="' + e.n + '"]') : x
    if (!tf) return fail('not-ready')
    const form = (tf.tagName == 'FORM' ? tf : tf.closest('form')) as HTMLFormElement | null
    if (!form) return fail('not-ready')
    fill(form, e, input)
    if (e.w) {
      const b = form.querySelector('[type=submit]') as HTMLElement | null
      b && b.focus()
      return { pending: 'visitor' }
    }
    if (!form.checkValidity()) return fail('invalid')
    if (!e.l) {
      form.requestSubmit()
      return undefined
    }
    return count(e, x, await settle(x, () => (e.k == 't' && tf.tagName != 'FORM' ? tf.click() : form.requestSubmit())))
  }
  function call(e: any, input: any) {
    return Promise.race([act(e, input), new Promise(r => setTimeout(() => r(fail('timeout')), 10000))])
  }
  function register() {
    if (ctl) ctl.abort()
    ctl = new AbortController()
    const names: string[] = []
    for (const e of list) {
      if (!shown(e)) continue
      names.push(e.n)
      const a: any = {}
      if (e.c == 'r') a.readOnlyHint = true
      if (e.c == 's') a.consequentialHint = true
      if (e.k == 'a') a.untrustedContentHint = true
      try {
        const p = mc.registerTool({ name: e.n, description: e.d, inputSchema: e.i, annotations: a, execute: (input: any) => call(e, input) }, { signal: ctl.signal })
        p && p.catch && p.catch(() => {})
      } catch (x) {}
    }
    last = names.join(' ')
  }
  register()
  w.addEventListener('resize', () => {
    const n = list.filter(shown).map(e => e.n).join(' ')
    if (n != last) register()
  })
}
`

// ---- the sample, copied, tools on, with a framed probe island ----

const APP = 'packages/tools/__browser__/fixtures/app'
const SHOP = 'packages/tools/__tests__/fixtures/shop-pkg'
const made: string[] = []
const scratch = () => {
  const d = mkdtempSync(join(tmpdir(), 'culm-webmcp-spike-'))
  made.push(d)
  return d
}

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

/** Where the compiler draws each tool node of the sample. shortcut: the compiler writes no `data-t` yet, so the spike finds the sample's elements by their own attributes; replaced by the real marks in Phase 5. */
const MARKS: Record<string, RegExp> = {
  filterform: /<form[^>]*id="w-filterform"/,
  saveform: /<form[^>]*data-s-saved="off"/,
  togglebtn: /<button[^>]*data-s-on="click:toggle:menu"/,
  detailsbtn: /<button[^>]*commandfor="w-details"/,
  sortbtn: /<button[^>]*data-s-on="click:step:order[^"]*"/,
  itemschart: /<div[^>]*data-i="chart"/,
  contact: /<form[^>]*method="post"/,
  filterbtn: /<button[^>]*data-l-on="click:load:w-filterform"/,
}

type Json = any // eslint-disable-line @typescript-eslint/no-explicit-any -- documents and protocol replies are read by name

function findNode(v: Json, id: string): Json {
  if (!v || typeof v !== 'object') return undefined
  if (!Array.isArray(v) && v.id === id && v.kind) return v
  for (const x of Object.values(v)) {
    const f = findNode(x, id)
    if (f) return f
  }
  return undefined
}

/** One entry of Component 4's table, from `toolsOf` and the node. */
function tableEntry(doc: Json, t: ReturnType<typeof toolsOf>[number]) {
  const node = findNode(doc, t.node)
  const k =
    node.kind === 'island'
      ? 'a'
      : t.fire
        ? 't'
        : node.kind === 'form'
          ? 'f'
          : 'c'
  const live = k === 't' || (k === 'f' && !!node.live)
  const e: Json = {
    n: t.name,
    d: t.description,
    i: t.input,
    c: { read: 'r', page: 'p', send: 's' }[t.class],
    k,
  }
  if (t.confirm === 'visitor') e.w = 1
  if (live) e.l = 1
  const names = Object.keys(t.input.properties ?? {})
  if (names.length)
    e.p = Object.fromEntries(
      names.map(n => [
        n,
        live && node.live?.send?.[n]?.field ? node.live.send[n].field : n,
      ]),
    )
  const d = (node.on ?? []).find((o: Json) => o.on === 'click')?.do ?? {}
  const s = d.set ?? d.toggle ?? d.step
  if (k === 'c' && typeof s === 'string') e.s = s
  // `m` is left out: the sample's one trigger-loaded tool draws no rows
  return e
}

async function sample(origin: string) {
  const pkg = scratch()
  cpSync(SHOP, pkg, { recursive: true })
  const packed = scratch()
  const tgz = execFileSync(
    'npm',
    ['pack', pkg, '--ignore-scripts', '--pack-destination', packed],
    {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, npm_config_cache: scratch() },
    },
  ).trim()
  const dir = scratch()
  cpSync(APP, dir, { recursive: true })
  const added = await addTarball(dir, join(packed, tgz), { from: 'shop@1.0.0' })
  if (!added.ok) throw new Error(JSON.stringify(added))
  writeFileSync(
    join(dir, 'culm.json'),
    JSON.stringify({
      plugins: [],
      out: 'dist',
      host: 'netlify',
      packages: { shop: { sources: { products: 'products' } } },
    }),
  )
  const approved = await approvePackage(dir, 'shop', async () => true)
  if (!approved.ok) throw new Error(JSON.stringify(approved))
  const site = readFileSync(join(dir, 'site.json'), 'utf8')
  writeFileSync(
    join(dir, 'site.json'),
    site
      .replace(
        '"navigation": "swap",',
        '"navigation": "swap", "agents": { "tools": true },',
      )
      .replace(
        '"url": "http://localhost:4000"',
        `"url": "${origin.replace('127.0.0.1', 'localhost')}"`,
      ),
  )
  writeFileSync(join(dir, 'islands/probe.js'), PROBE)
  writeFileSync(
    join(dir, 'islands/probe.json'),
    JSON.stringify({ budget: 2000, size: { h: 40 }, load: 'visible' }),
  )
  const about = join(dir, 'pages/about.json')
  writeFileSync(
    about,
    readFileSync(about, 'utf8').replace(
      '"children": [',
      `"children": [{ "id": "probeisl", "kind": "island", "name": "Probe", "props": { "island": "probe", "settings": {}, "run": "framed" }, "children": [{ "id": "probefb", "kind": "text", "name": "Probe fallback", "props": { "level": "p", "runs": [{ "text": "Probe" }] } }] },`,
    ),
  )
  const project = await openProject(dir)
  if (!project.loaded.doc || project.loaded.problems.length)
    throw new Error(JSON.stringify(project.loaded.problems))
  const built = await buildSite(project)
  if (!built.ok) throw new Error(JSON.stringify(built.problems))
  const doc = project.loaded.doc as Json
  const pages: Record<string, string> = {
    home: 'index.html',
    items: 'items/index.html',
    account: 'account/index.html',
    about: 'about/index.html',
  }
  const tables: Record<string, Json[]> = {}
  for (const id of Object.keys(pages))
    tables[id] = toolsOf(project.loaded.doc, project.registry, id).map(t =>
      tableEntry(doc, t),
    )
  const headers = readFileSync(join(built.out, '_headers'), 'utf8')
  const policy = /Content-Security-Policy: (.*)/.exec(headers)![1]!
  return { out: built.out, pages, tables, policy, doc }
}

/** `tools`: what Component 5 would write, the script's hash in the policy. `control`: the same tag, its hash left out. `bare`: no tool script. */
type Variant = 'tools' | 'control' | 'bare'

/** The page as Component 5 would write it: marks, the table, the tool script tag after the nav tag, `data-n="0"`, and the hash in the policy tag. */
function withTools(
  html: string,
  entries: Json[],
  doc: Json,
  page: string,
  v: Variant,
  integrity: string,
) {
  let out = html.replace(/ data-n="1"/, ' data-n="0"')
  const mark = (nodeId: string, attr: string, name: string) => {
    const re = MARKS[nodeId]
    if (!re) throw new Error(`no mark for ${nodeId} on ${page}`)
    const hits = out.match(new RegExp(re.source, 'g')) ?? []
    if (hits.length !== 1)
      throw new Error(`${nodeId} matched ${hits.length} elements on ${page}`)
    out = out.replace(re, m => `${m} ${attr}="${name}"`)
  }
  for (const e of entries) {
    const node = Object.keys(MARKS).find(
      id =>
        findNode(doc, id)?.tool?.name === e.n ||
        (findNode(doc, id)?.acts ?? []).includes(e.n),
    )
    if (!node) throw new Error(`no node for ${e.n}`)
    mark(node, 'data-t', e.n)
    if (e.k === 't') mark('filterbtn', 'data-tf', e.n)
  }
  const nav = /<script defer src="\/_culm\/nav\.js"[^>]*><\/script>/
  if (!nav.test(out)) throw new Error(`no nav tag on ${page}`)
  // the page's own tag, not a frame's, which sits escaped inside a srcdoc
  const meta =
    '<meta http-equiv="Content-Security-Policy" content="default-src &#39;none&#39;; script-src &#39;'
  if (out.split(meta).length !== 2)
    throw new Error(`no single policy tag on ${page}`)
  if (v !== 'control') out = out.replace(meta, `${meta}${integrity}&#39; &#39;`)
  const table = entries.length
    ? `<script type="application/json" id="culm-tools">${JSON.stringify(entries).replace(/</g, '\\u003c')}</script>`
    : ''
  const tag =
    v === 'bare'
      ? ''
      : `<script defer src="/_culm/agent-spike.js" integrity="${integrity}"></script>`
  return out.replace(nav, m => m + table + tag)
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

const FLAG = '--enable-features=WebMCPTesting'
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
  const { out, pages, tables, policy, doc } = await sample(served.origin)
  const { wrapped, minified } = scriptText(AGENT_SOURCE)
  writeFileSync(join(out, '_culm/agent-spike.js'), minified)
  const hash = `sha256-${createHash('sha256').update(minified).digest('base64')}`
  served.root = out
  for (const v of ['tools', 'control', 'bare'] as const) {
    served.policies[v] =
      v === 'control'
        ? policy
        : policy.replace('script-src ', `script-src '${hash}' `)
    for (const [id, file] of Object.entries(pages))
      served.pages[v].set(
        file,
        withTools(
          readFileSync(join(out, file), 'utf8'),
          tables[id]!,
          doc,
          id,
          v,
          hash,
        ),
      )
  }
  const url = (p: string) => `${served.origin}/${p}`
  const expect = (id: string) => tables[id]!.map(e => e.n)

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
        return `header sent with the script (its hash first): ${served.policies.tools.slice(0, 80)}…<br>${got.join('<br>')}`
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
        const s = priceScript(minified, LIMIT)
        const largest = Object.entries(tables)
          .map(([id, t]) => ({
            id,
            bytes: t.length ? byteLength(JSON.stringify(t)) : 0,
          }))
          .sort((a, b) => b.bytes - a.bytes)
        await visit(page, url('items/'))
        const ran = await page.evaluate<boolean>(
          `[...document.scripts].some(s => s.src.endsWith('/_culm/agent-spike.js'))`,
        )
        return `spike tool script: ${s.bytes} B minified (${s.over ? 'OVER' : 'within'} ${LIMIT}); ${byteLength(wrapped)} B after 53a's transform alone; the file served to the page is this minified text (tag present on items: ${ran})<br>the spike's own rendering of the table (the compiler writes none yet): ${largest.map(l => `${l.id} ${l.bytes} B`).join(', ')}; largest ${largest[0]!.id} ${largest[0]!.bytes} B`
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
          return `desktop, getTools at the load event: ${short(atLoad)} (table ${short(expect('items'))})<br>after resize to 390 px: ${short(phone)}<br>calls through the spike script, still at 390 px: ${calls}<br>sendContact (confirm visitor, 390 px): ${about}`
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
          for (const [id, file] of Object.entries(pages)) {
            const p = await b.newPage()
            await p.unblock()
            await p.setViewport(1280, 800)
            served.calls.length = 0
            try {
              await visit(p, url(file.replace('index.html', '')))
              await sleep(1500)
              const dom = await p.evaluate<string>(`(() => {
                const c = document.documentElement.cloneNode(true)
                for (const s of c.querySelectorAll('script[src$="agent-spike.js"]')) s.remove()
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
        pages,
      )
        .map(id => {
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
    const { version, rows } = await run()
    console.log(
      `Browser: ${version} (what openBrowser() picks with no executable). Date: ${new Date().toISOString().slice(0, 10)}.\n`,
    )
    console.log('| Question | Observed |\n| --- | --- |')
    for (const r of rows)
      console.log(
        `| ${r.q.replaceAll('|', '\\|')} | ${r.a.replaceAll('|', '\\|')} |`,
      )
  } finally {
    for (const d of made) rmSync(d, { recursive: true, force: true })
  }
}
