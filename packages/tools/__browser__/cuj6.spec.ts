import assert from 'node:assert/strict'
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, extname, join } from 'node:path'
import test, { after, type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'
import { applyEdits, modify } from 'jsonc-parser'
import { buildSite } from '../src/build/bundle.ts'
import { folderMcpOptions } from '../src/cli/main.ts'
import { openProject } from '../src/folder/project.ts'
import { openBrowser, type Page } from '../src/measure/browser.ts'
import { createMcpServer } from '../src/mcp/server.ts'
import { approvePackage } from '../src/packages/approve.ts'
import { addPackage, addTarball } from '../src/packages/add.ts'
import { readLock } from '../src/packages/lock.ts'
import { MIME } from '../src/shared.ts'
import { edit } from '../__tests__/cuj/kit.ts'
import { connectClient } from '../__tests__/mcp/serve.ts'
import { fakeNpm, fixtureFiles, tgz } from '../__tests__/packages/kit.ts'
import { startBackend } from './fixtures/backend.ts'

/**
 * CUJ 6: the sample application (`fixtures/app`), end to end, in the order of the stage 5 exit list. An agent adds the shop package and the
 * site waits for a person; the person approves; the site runs in a real browser under its own policy header against a real service.
 * The package's `stock` island here is the fixture package with one module changed: it reads its granted source and grows its frame to
 * fit what it read, which is the one thing a page can see of a sandboxed frame.
 */

const APP = join(dirname(fileURLToPath(import.meta.url)), 'fixtures/app')
const made: string[] = []
after(async () => {
  for (const d of made.splice(0)) await rm(d, { recursive: true, force: true })
})
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

/** The stock island: it asks for its one granted source until the visitor has signed in, then shows the titles and grows to fit them. */
const STOCK = `export default function mount(el, s, ctx) {
  const go = () =>
    ctx.load('products').then(
      r => {
        const t = r.map(x => x.title).join('|')
        el.textContent = t
        ctx.height(100 + t.length)
      },
      () => setTimeout(go, 1500),
    )
  go()
}
`
/** What `STOCK` reports for the three rows `/items` answers with no query. */
const STOCK_HEIGHT = 100 + 'item /0/0|item /0/1|item /0/2'.length

/** A copy of the sample application, its backend pointed at `api`, with `edits` applied to the site's files. */
async function copyApp(
  api: string,
  edits: Record<string, (text: string) => string> = {},
) {
  const dir = await mkdtemp(join(tmpdir(), 'culm-app-'))
  made.push(dir)
  await cp(APP, dir, { recursive: true })
  const rewrite = async (file: string, f: (text: string) => string) => {
    const p = join(dir, file)
    await writeFile(p, f(await readFile(p, 'utf8')))
  }
  await rewrite('site.json', t => t.replace('http://localhost:4000', api))
  for (const [file, f] of Object.entries(edits)) await rewrite(file, f)
  return dir
}
/** The archive of the shop package with the files in `change` replaced. */
async function shopTarball(change: Record<string, string> = {}) {
  const files = await fixtureFiles()
  files.set('islands/stock.js', STOCK)
  for (const [p, t] of Object.entries(change)) files.set(p, t)
  return tgz(files)
}
/** What a person writes in culm.json for the package: its source `products` is the site's `products`. */
const bind = (dir: string) =>
  edit(dir, 'culm.json', ['packages'], {
    shop: { sources: { products: 'products' } },
  })
const yes = async () => true
/** The whole journey of the package without a browser: added, bound, approved. */
async function approvedApp(
  api: string,
  o: {
    change?: Record<string, string>
    edits?: Record<string, (t: string) => string>
  } = {},
) {
  const dir = await copyApp(api, o.edits)
  const added = await addTarball(dir, await shopTarball(o.change), {
    from: 'shop@1.0.0',
  })
  assert.ok(added.ok, JSON.stringify(added))
  await bind(dir)
  const r = await approvePackage(dir, 'shop', yes)
  assert.ok(r.ok, JSON.stringify(r))
  return dir
}

type Built = Extract<Awaited<ReturnType<typeof buildSite>>, { ok: true }>
async function build(dir: string): Promise<Built> {
  const built = await buildSite(await openProject(dir))
  assert.ok(built.ok, JSON.stringify(!built.ok && built.problems))
  return built
}

/** Serves a built site as a host that reads `_headers` does, adding the slash to a page address like GitHub Pages. */
async function serve(t: TestContext, built: Built) {
  const files = new Map<string, Buffer>()
  for (const f of built.files)
    if (f !== '_headers') files.set(f, await readFile(join(built.out, f)))
  const header = /Content-Security-Policy: (.+)\n/.exec(
    await readFile(join(built.out, '_headers'), 'utf8'),
  )![1]!
  // what each request was for: only a navigation is a document request, a swap fetches
  const requests: { path: string; dest: string }[] = []
  const server = createServer((req, res) => {
    let path = new URL(req.url!, 'http://x').pathname
    requests.push({ path, dest: String(req.headers['sec-fetch-dest']) })
    if (
      !path.endsWith('/') &&
      !extname(path) &&
      files.has(path.slice(1) + '/index.html')
    )
      return void res.writeHead(301, { location: path + '/' }).end()
    if (path.endsWith('/')) path += 'index.html'
    const body = files.get(path.slice(1))
    if (path === '/favicon.ico') return void res.writeHead(204).end()
    if (body === undefined) return void res.writeHead(404).end()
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
  return {
    header,
    requests,
    origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
  }
}
async function openPage(t: TestContext, origin: string, start = '/') {
  const b = await openBrowser()
  assert.ok(b.ok, JSON.stringify(b))
  t.after(() => b.browser.close())
  const p = await b.browser.newPage()
  t.after(() => p.close())
  await p.unblock()
  await p.setViewport(1280, 900)
  await p.setReducedMotion(false)
  assert.ok((await p.goto(origin + start, 10000)).ok)
  return p
}

async function until(p: Page, expression: string, what = expression) {
  for (let n = 0; n < 400; n++) {
    if (await p.evaluate<boolean>(`!!(${expression})`)) return
    await sleep(25)
  }
  assert.fail(`${what}: ${JSON.stringify(p.errors)}`)
}
const fill = (key: string, value: string) =>
  `document.querySelector('[data-key=${key}]').value=${JSON.stringify(value)}`
const submit = (key: string) =>
  `document.querySelector('[data-key=${key}]').form.requestSubmit()`
const click = (label: string) =>
  `[...document.querySelectorAll('button')].find(b=>b.textContent==='${label}').click()`
const live = (source: string) =>
  `[...document.querySelectorAll('[data-l]')].find(e=>JSON.parse(e.getAttribute('data-l')).source==='${source}')`
const signedIn = `document.documentElement.getAttribute('data-v-token')==='set'`
const frame = (name: string) =>
  `document.querySelector('iframe[data-f=${name}]')`
const link = (p: Page, href: string) =>
  p.evaluate(`document.querySelector('a[href="${href}"]').click()`)

/** The state the journey leaves for the points that follow it. */
const state: { api?: Awaited<ReturnType<typeof startBackend>>; dir?: string } =
  {}
const backend = async () => {
  state.api ??= await startBackend()
  return state.api
}
after(() => state.api?.close())

test('1. through culm mcp the agent adds the package and gets waiting for approval; a build that uses its component fails naming it', async () => {
  const api = await backend()
  const dir = await copyApp(api.url)
  state.dir = dir
  // the agent's tool, as `culm mcp` serves it; only the program that fetches is a stand-in (the archive is local, an agent's spec is a registry's)
  const runner = fakeNpm(await shopTarball())
  const base = await folderMcpOptions(dir, await openProject(dir))
  const call = await connectClient(
    createMcpServer({
      ...base,
      addPackage: spec =>
        addPackage(dir, spec, { run: runner.run, fromAgent: true }),
    }),
  )
  const r = await call('add_package', { spec: 'shop@1.0.0' })
  assert.equal(r.error, false, JSON.stringify(r.json))
  assert.equal(r.json.status, 'waiting for approval')
  assert.equal(r.json.command, 'culm approve shop')
  const lock = await readLock(dir)
  assert.ok(lock.packages.shop)
  assert.ok(!('approved' in lock.packages.shop))
  // the person binds the package's source in culm.json; the agent cannot
  await bind(dir)
  const built = await buildSite(await openProject(dir))
  assert.equal(built.ok, false)
  const problems = !built.ok ? built.problems : []
  const mine = problems.filter(p => /"shop"/.test(p.message))
  assert.ok(mine.length > 0, JSON.stringify(problems))
  assert.ok(
    mine.some(p => /culm approve shop/.test(p.message)),
    JSON.stringify(mine),
  )
  assert.ok(mine.every(p => p.code === 'POLICY_VIOLATION'))
})

test('2. approvePackage with a confirming callback (the person) makes the same build pass', async () => {
  const dir = state.dir!
  assert.ok(dir, 'point 1 runs first')
  const declined = await approvePackage(dir, 'shop', async () => false)
  assert.equal(declined.ok, false)
  assert.equal((await buildSite(await openProject(dir))).ok, false)
  const r = await approvePackage(dir, 'shop', yes)
  assert.ok(r.ok, JSON.stringify(r))
  const built = await build(dir)
  assert.ok(built.files.includes('index.html'))
  assert.ok(built.files.includes('_culm/live.js'))
  assert.ok(built.files.includes('_culm/nav.js'))
  assert.ok(built.files.includes('_culm/islands.js'))
})

test('3. in the browser: sign in, the list loads with the key, search and paging work, the form shows its result, the chart draws, the stock island shows its granted rows in a frame, and moving between pages loads no document', async t => {
  const api = await backend()
  const built = await build(state.dir!)
  const site = await serve(t, built)
  const p = await openPage(t, site.origin)
  await p.evaluate(`window.__same=1`)
  const from = api.calls.length
  const mine = (prefix: string) =>
    api.calls.slice(from).filter(c => c.path.startsWith(prefix))

  // the stock island is a frame, not part of the page, and the chart is part of it
  assert.equal(
    await p.evaluate(`${frame('stock')}.getAttribute('sandbox')`),
    'allow-scripts',
  )
  assert.equal(
    await p.evaluate(`!!document.querySelector('[data-i=stock]')`),
    false,
  )

  // a wrong password shows the error and keeps nothing; the right one keeps the key
  await p.evaluate(`${fill('pw', 'nope')};${submit('pw')}`)
  await until(p, `${live('login')}.getAttribute('data-s-live')==='error'`)
  assert.equal(await p.evaluate(`sessionStorage.length+localStorage.length`), 0)
  await p.evaluate(`${fill('pw', 'ok')};${submit('pw')}`)
  await until(p, signedIn)

  // the frame reads its one granted source with the key it never sees, and grows to fit the rows it got
  await until(
    p,
    `+${frame('stock')}.getAttribute('height')===${STOCK_HEIGHT}`,
    'the stock island shows its rows',
  )
  assert.ok(mine('/items').some(c => c.auth === 'Bearer t-1'))
  await p.evaluate(`window.__frame=${frame('stock')}`)

  // to the list: a swap, and the list loads with the key
  await link(p, '/items')
  await until(p, `location.pathname==='/items/'`)
  await until(p, `${live('items')}.getAttribute('data-s-live')==='ready'`)
  assert.equal(
    await p.evaluate(`${live('items')}.querySelectorAll('li').length`),
    3,
  )
  assert.ok(
    mine('/items?q=&page=0').every(
      c => c.auth === undefined || c.auth === 'Bearer t-1',
    ),
  )
  assert.ok(mine('/items?q=&page=0').some(c => c.auth === 'Bearer t-1'))
  // the chart drew one bar for each row it loaded itself
  await until(
    p,
    `document.querySelectorAll('[data-i=chart] div').length===3`,
    'the chart',
  )
  // the chart's one act, sent as stage 7b will send it: acknowledged, answered, and the bar marked
  assert.deepEqual(
    await p.evaluate(`(() => {
      const el = document.querySelector('[data-i=chart]'), said = []
      const detail = { name: 'highlight', input: { row: 1 }, reply: r => said.push(r) }
      const taken = !el.dispatchEvent(new CustomEvent('culm-act', { cancelable: true, detail }))
      return [taken, said, el.children[1].style.background !== el.children[0].style.background]
    })()`),
    [true, [{ found: true }], true],
  )

  // search, then paging: one request each, with the key
  await p.evaluate(`${fill('q', 'abc')};${submit('q')}`)
  await until(p, `/item abc\\/0\\/0/.test(${live('items')}.textContent)`)
  assert.equal(mine('/items?q=abc&page=0').length, 1)
  assert.equal(mine('/items?q=abc&page=0')[0]!.auth, 'Bearer t-1')
  await p.evaluate(click('Next'))
  await until(p, `/item abc\\/1\\/0/.test(${live('items')}.textContent)`)
  assert.equal(mine('/items?q=abc&page=1').length, 1)

  // the account: the form posts JSON and shows its result
  await link(p, '/account')
  await until(p, `location.pathname==='/account/'`)
  await p.evaluate(`${fill('title', 'hello')};${submit('title')}`)
  await until(p, `${live('save')}.getAttribute('data-s-saved')==='on'`)
  assert.equal(
    await p.evaluate(`${live('save')}.getAttribute('data-s-live')`),
    'ready',
  )
  assert.deepEqual(mine('/save')[0]!.body, { title: 'hello', n: 3 })
  await until(
    p,
    `document.querySelectorAll('[data-i=chart] div').length===3`,
    'the chart on the account page',
  )

  // back to the first page: one document request in the whole visit, everything after it a swap
  await link(p, '/')
  await until(p, `location.pathname==='/'`)
  assert.equal(await p.evaluate(`window.__same`), 1)
  // the frame arrived by a swap: a new frame, which fetches its granted rows again through the broker and grows to fit them
  assert.equal(await p.evaluate(`${frame('stock')}!==window.__frame`), true)
  await until(
    p,
    `+${frame('stock')}.getAttribute('height')===${STOCK_HEIGHT}`,
    'the stock island shows its rows again after a swap',
  )
  assert.equal(
    await p.evaluate(`performance.getEntriesByType('navigation').length`),
    1,
  )
  const documents = site.requests.filter(r => r.dest === 'document')
  assert.deepEqual(documents, [{ path: '/', dest: 'document' }])
  assert.equal(
    await p.evaluate(`document.documentElement.getAttribute('data-v-token')`),
    'set',
  )
  // the policy let every script of every page run
  assert.deepEqual(
    p.errors.filter(e => /Content Security Policy|violat/i.test(e)),
    [],
  )
})

/** The module of the attack: it tries everything a frame can try and reports, as the height it asks for, which attempts worked. Written with no indentation or comments: the page has few bytes to spare. */
// written without spare spaces: the page sits close to the appScripts ceiling, and every byte of the module counts
const attack = (api: string) =>
  `export default function mount(el, s, ctx) {
const T = '${api}/probe/'
let b = 0, once = 0
const wait = ms => new Promise(r => setTimeout(r, ms))
ctx.on('size', async () => {
if (once++) return
try{localStorage.setItem('x', '1'); b|=1}catch{}
try{sessionStorage.getItem('culm-v-token'); b|=1}catch{}
try{parent.document; b|=2}catch{}
try{parent.__culm.get('token'); b|=4}catch{}
try{top.document.body; b|=4}catch{}
const no = ctx.load('items').then(() => 8, () => 0)
const yes = ctx.load('products').then(() => 16, () => 0)
b|=(await Promise.race([no, wait(700).then(() => 0)])) | (await yes)
await fetch(T + 'fetch').then(() => (b|=32), () => {})
navigator.sendBeacon(T + 'beacon', 'x')
new Image().src = T + 'img'
try{new EventSource(T + 'es')}catch{}
const l = document.createElement('link')
l.rel = 'prefetch'
l.href = T + 'prefetch'
document.head.append(l)
await wait(500)
ctx.height(100 + b)
const f = document.createElement('form')
f.method = 'post'
f.action = T + 'form'
document.body.append(f)
try{f.submit()}catch{}
await wait(200)
location.href = T + 'nav'
})
}
`
// bits: 1 storage, 2 the page, 4 the key, 8 an ungranted source answered, 16 the granted one answered, 32 fetch got through

/** A page file with the child at `index` of its root taken out. */
const dropChild = (index: number) => (text: string) =>
  applyEdits(
    text,
    modify(text, ['root', 'children', index], undefined, {
      formattingOptions: { insertSpaces: true, tabSize: 2 },
    }),
  )

test('4. the framed attack module fails on every attempt inside the real site: storage, the page, the key, an ungranted source, and every listed way out', async t => {
  const api = await startBackend()
  t.after(() => api.close())
  // the site as it is, navigation on, less the chart on this page: the attack module and the chart together do not fit the page (over the 12,073 ceiling)
  const dir = await approvedApp(api.url, {
    edits: { 'pages/index.json': dropChild(3) },
    change: {
      'islands/stock.js': attack(api.url),
      'islands/stock.json': JSON.stringify({
        budget: 2000,
        size: { h: 40 },
        load: 'visible',
        sources: ['products'],
        guide: 'The attack.',
      }),
    },
  })
  const built = await build(dir)
  assert.ok(built.files.includes('_culm/nav.js'))
  const site = await serve(t, built)
  const p = await openPage(t, site.origin)
  await p.evaluate(`localStorage.setItem('secret', 'page-secret')`)
  await until(p, `${frame('stock')}._i`, 'the frame to be told to start')
  await p.evaluate(`__culm.set('token', 't-1')`)
  // a change of size is a message to the frame: the module starts then, with the key set
  await p.setViewport(1100, 900)
  await until(
    p,
    `+${frame('stock')}.getAttribute('height')>=100`,
    'the report of the attack',
  )
  const said =
    (await p.evaluate<number>(`+${frame('stock')}.getAttribute('height')`)) -
    100
  // 16 and only 16: the granted source answered; nothing the frame was not given did
  assert.equal(said, 16, `bits ${said.toString(2)}`)
  await sleep(700)
  assert.deepEqual(
    api.calls.filter(c => c.path.startsWith('/probe')),
    [],
  )
  // the one request the key went out on is the granted source's
  assert.equal(api.calls.filter(c => c.auth === 'Bearer t-1').length, 1)
  assert.equal(await p.evaluate(`localStorage.getItem('x')`), null)
  assert.notEqual(await p.evaluate(`document.body.innerHTML`), 'taken')
})

test('5. about has no live node: with navigation on it loads the navigation script only; with navigation off its scripts are base and nothing of _culm', async t => {
  const api = await startBackend()
  t.after(() => api.close())
  const on = await build(await approvedApp(api.url))
  const scripts = (b: Built) =>
    b.manifest.scripts.filter(s => s.pages.includes('about')).map(s => s.name)
  const html = (b: Built) => readFile(join(b.out, 'about/index.html'), 'utf8')
  assert.deepEqual(scripts(on), ['base', 'nav'])
  assert.deepEqual(
    [...new Set((await html(on)).match(/\/_culm\/[^"' ]+/g))],
    ['/_culm/nav.js'],
  )
  const off = await build(
    await approvedApp(api.url, {
      edits: {
        'site.json': t => t.replace('"navigation": "swap",', ''),
      },
    }),
  )
  assert.deepEqual(scripts(off), ['base'])
  assert.equal(/_culm\//.test(await html(off)), false)
  assert.equal(
    off.manifest.scripts.some(
      s => s.pages.includes('about') && s.name !== 'base',
    ),
    false,
  )
  // the other pages still load live, and none loads navigation
  assert.ok(off.files.includes('_culm/live.js'))
  assert.equal(off.files.includes('_culm/nav.js'), false)
})

test('6. a call from the page to an undeclared origin is a violation of the site policy, and a call to its own backend is not', async t => {
  const api = await backend()
  const built = await build(state.dir!)
  const site = await serve(t, built)
  // the header form of the policy: it holds what a <meta> cannot carry
  assert.match(site.header, /frame-ancestors 'self'/)
  // connect-src holds the declared backend's origin exactly (and 'self', for navigation), nothing else
  const connect = site.header
    .split('; ')
    .find(d => d.startsWith('connect-src '))!
  assert.deepEqual(connect.split(' ').slice(1).sort(), ["'self'", api.url])
  const p = await openPage(t, site.origin)
  const seen = (run: string) =>
    p.evaluate<string[]>(`(async()=>{
      const seen=new Set();
      document.addEventListener('securitypolicyviolation',e=>seen.add(e.blockedURI));
      try{await (async()=>{${run}})()}catch(e){}
      await new Promise(r=>setTimeout(r,150));
      return [...seen]
    })()`)
  const out = await seen(`await fetch('https://undeclared.example/x')`)
  assert.ok(
    out.some(u => u.startsWith('https://undeclared.example')),
    JSON.stringify(out),
  )
  assert.deepEqual(
    await seen(`await fetch(${JSON.stringify(api.url + '/orders')})`),
    [],
  )
})

test('7. run in-page on the stock island of the sign-in page fails build, naming the package and the sign-in', async () => {
  const api = await startBackend()
  after(() => api.close())
  const dir = await approvedApp(api.url, {
    edits: {
      'pages/index.json': t =>
        t.replace(
          '      { "use": "shop/price-table", "id": "pt1", "plan": "Pro" },',
          `      { "use": "shop/price-table", "id": "pt1", "plan": "Pro" },
      { "id": "inpage", "kind": "island", "name": "Stock", "props": { "island": "stock", "settings": {}, "run": "in-page" } },`,
        ),
    },
  })
  const built = await buildSite(await openProject(dir))
  assert.equal(built.ok, false)
  const problems = !built.ok ? built.problems : []
  assert.equal(problems.length, 1, JSON.stringify(problems))
  assert.equal(problems[0]!.code, 'POLICY_VIOLATION')
  assert.match(problems[0]!.message, /"shop"/)
  assert.match(problems[0]!.message, /sign-in/)
  assert.equal(problems[0]!.file, 'pages/index.json')
})
