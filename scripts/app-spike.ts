// Stage 5 measurement spike. Throwaway: production code never imports this file.
//   node --conditions=@culmjs/source --import tsx scripts/app-spike.ts          prices the slice, answers (a)-(c), (e), (f)
//   ... scripts/app-spike.ts --fixtures                                       answers (d): the __browser__ suite under the site policy
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { createServer, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { buildSync } from 'esbuild'
import { BUDGETS, byteLength } from '../packages/core/src/compile/budgets.ts'
import { type Page } from '../packages/tools/src/measure/browser.ts'
import { GPU_HOST_INTEGRITY } from '../packages/core/src/scripts/scriptsMin.ts'

/** Raw UTF-8 bytes, as the ceilings count them. `appJs` is the three new scripts; the worst page adds them to the shared scripts. */
export function priceApp({
  inline,
  live,
  nav,
  islands,
}: {
  inline: string[]
  live: string
  nav: string
  islands: string
}) {
  const sharedJs = byteLength(inline.join(';'))
  const [liveJs, navJs, islandsJs] = [live, nav, islands].map(byteLength)
  const appJs = liveJs + navJs + islandsJs
  return {
    sharedJs,
    liveJs,
    navJs,
    islandsJs,
    appJs,
    worstPage: sharedJs + appJs,
  }
}

// ---- The throwaway slice: readable sources, then the production esbuild settings (gen-scripts.ts `bundle`) ----

const LIVE = `
const mem = {}, life = {}, kinds = { page: 0, session: 1, device: 2 }
const store = [mem, sessionStorage, localStorage]
const get = n => {
  const k = life[n] | 0, v = k ? store[k].getItem('v:' + n) : mem[n]
  return k && v != null ? JSON.parse(v) : v
}
const set = (n, v, l) => {
  const k = (life[n] = l in kinds ? kinds[l] : life[n] | 0)
  k ? store[k].setItem('v:' + n, JSON.stringify(v)) : (mem[n] = v)
  paint()
}
const paint = r => (r || document).querySelectorAll('[data-v]').forEach(e => (e.textContent = get(e.dataset.v) || ''))
const api = (u, o) => {
  o = o || {}
  o.headers = Object.assign({ Authorization: 'Bearer ' + get('token') }, o.headers)
  return fetch(u, o).then(r => r.json())
}
const fill = r => (r || document).querySelectorAll('template[data-list]').forEach(t =>
  api(t.dataset.list).then(rows => {
    const p = t.parentNode
    p.querySelectorAll('[data-row]').forEach(x => x.remove())
    rows.forEach(row => {
      const n = t.content.firstElementChild.cloneNode(true)
      n.setAttribute('data-row', '')
      n.querySelectorAll('[data-f]').forEach(f => (f.textContent = row[f.dataset.f]))
      p.appendChild(n)
    })
  }))
document.addEventListener('submit', e => {
  const f = e.target
  if (!f.dataset.post) return
  e.preventDefault()
  api(f.dataset.post, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(Object.fromEntries(new FormData(f))),
  }).then(r => set('saved', r.ok ? 'yes' : 'no'))
})
const run = () => { paint(); fill() }
addEventListener('culm:swap', run)
window.culm = { get, set }
run()
`
const NAV = `
const swap = html => {
  const d = new DOMParser().parseFromString(html, 'text/html'), keep = {}
  document.querySelectorAll('input[id],textarea[id]').forEach(e => (keep[e.id] = e.value))
  document.title = d.title
  document.body.replaceChildren(...d.body.childNodes)
  for (const id in keep) { const e = document.getElementById(id); if (e) e.value = keep[id] }
  dispatchEvent(new Event('culm:swap'))
}
const go = (u, push) => fetch(u).then(r => r.text()).then(h => { push && history.pushState(0, '', u); swap(h) })
document.addEventListener('click', e => {
  const a = e.target.closest && e.target.closest('a[data-nav]')
  if (!a || e.button || e.metaKey || e.ctrlKey || e.shiftKey) return
  const u = new URL(a.href)
  if (u.origin != location.origin) return
  e.preventDefault()
  go(u.href, 1)
})
addEventListener('popstate', () => go(location.href))
`
const FRAME_META = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; form-action 'none'">`
const ISLANDS = `
const frames = []
const frame = (el, props) => {
  const f = document.createElement('iframe')
  f.sandbox = 'allow-scripts'
  f._w = (el.dataset.allow || '').split(' ')
  f.srcdoc = ${JSON.stringify(FRAME_META)} + el.dataset.doc
  frames.push(f)
  el.appendChild(f)
}
const mount = () => document.querySelectorAll('[data-island]').forEach(el => {
  if (el._m) return
  el._m = 1
  const props = JSON.parse(el.dataset.props || '{}')
  el.dataset.frame != null ? frame(el, props) : import(el.dataset.island).then(m => m.default(el, props, window.culm))
})
addEventListener('message', e => {
  const f = frames.find(f => f.contentWindow == e.source), m = e.data
  if (!f || !m) return
  if (m.t == 'get') e.source.postMessage({ i: m.i, v: culm.get(m.n) }, '*')
  if (m.t == 'set' && f._w.includes(m.n)) culm.set(m.n, m.v)
})
mount()
addEventListener('culm:swap', mount)
`
const ISLAND_MODULE = `
export default (el, p, c) => {
  const b = document.createElement('button')
  b.textContent = p.label
  b.onclick = () => c.set('count', (c.get('count') || 0) + 1)
  el.appendChild(b)
}
`
const ship = (src: string, format: 'iife' | 'esm') =>
  buildSync({
    stdin: { contents: src, loader: 'js', resolveDir: process.cwd() },
    bundle: true,
    format,
    target: 'es2017',
    minify: true,
    write: false,
  }).outputFiles[0].text.trim()

export const slice = () => ({
  live: ship(LIVE, 'iife'),
  nav: ship(NAV, 'iife'),
  islands: ship(ISLANDS, 'iife'),
  island: ship(ISLAND_MODULE, 'esm'),
})

// ---- Browser questions (Chromium over the repository's own CDP driver) ----

const sri = (alg: 'sha256' | 'sha384', body: string) =>
  `${alg}-${createHash(alg).update(body).digest('base64')}`
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;')

type Route = { type: string; body: string; csp?: string; cors?: boolean }
async function serve(routes: Record<string, Route>) {
  const hits: string[] = []
  const bodies: Record<string, string> = {}
  const headers: Record<string, string[]> = {}
  const server = createServer((req, res: ServerResponse) => {
    const path = new URL(req.url!, 'http://x').pathname
    hits.push(`${req.method} ${path}`)
    let data = ''
    req.on('data', c => (data += c))
    req.on('end', () => {
      bodies[path] = data
      ;(headers[path] ??= []).push(
        `${req.headers.authorization ?? ''}|${req.headers['content-type'] ?? ''}`,
      )
      const r = routes[path]
      if (!r) return void res.writeHead(404).end()
      res
        .writeHead(200, {
          'content-type': r.type,
          ...(r.csp && { 'content-security-policy': r.csp }),
          'access-control-allow-origin': '*',
          'access-control-allow-headers': '*',
        })
        .end(r.body)
    })
  })
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  return { origin, hits, bodies, headers, close: () => server.close() }
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
async function until(
  p: { evaluate<T>(e: string): Promise<T> },
  cond: string,
  ms = 1500,
) {
  for (let t = 0; t < ms; t += 25) {
    if (await p.evaluate<boolean>(`!!(${cond})`)) return true
    await sleep(25)
  }
  return false
}

export async function observeApp() {
  const { openBrowser } =
    await import('../packages/tools/src/measure/browser.ts')
  const opened = await openBrowser()
  if (!opened.ok) throw new Error(JSON.stringify(opened.problems))
  const browser = opened.browser
  const out: Record<string, unknown> = { browser: browser.version }
  const s = slice()
  const [hL, hN, hI] = [s.live, s.nav, s.islands].map(b => sri('sha384', b))
  const hM = sri('sha384', s.island)
  const rows = JSON.stringify(
    Array.from({ length: 20 }, (_, i) => ({ name: `row ${i}`, qty: i })),
  )
  const body = `<main><p>Count: <b data-v="count"></b> saved: <b data-v="saved"></b></p>
<input id="note"><form data-post="/api/save"><input name="a" value="1"><button>send</button></form>
<ul><template data-list="/api/rows"><li><span data-f="name"></span> <i data-f="qty"></i></li></template></ul>
<a data-nav href="/two">two</a>
<div data-island="/_culm/i.js" data-props='{"label":"inc"}'></div></main>`
  const slicePage = (scripts: string) =>
    `<!doctype html><title>slice</title>${body}${scripts}`
  const tags = (integrity = true) =>
    [
      ['live', hL],
      ['nav', hN],
      ['islands', hI],
    ]
      .map(
        ([n, h]) =>
          `<script defer src="/_culm/${n}.js"${integrity ? ` integrity="${h}"` : ''}></script>`,
      )
      .join('')
  const assets = (
    csp: string | undefined,
    html: string,
  ): Record<string, Route> => ({
    '/': { type: 'text/html', body: html, csp },
    '/two': {
      type: 'text/html',
      body: `<!doctype html><title>two</title><main><p>Count: <b data-v="count"></b></p><input id="note"><a data-nav href="/">one</a></main>`,
      csp,
    },
    '/_culm/live.js': { type: 'text/javascript', body: s.live },
    '/_culm/nav.js': { type: 'text/javascript', body: s.nav },
    '/_culm/islands.js': { type: 'text/javascript', body: s.islands },
    '/_culm/i.js': { type: 'text/javascript', body: s.island },
    '/api/rows': { type: 'application/json', body: rows },
    '/api/save': { type: 'application/json', body: '{"ok":true}' },
  })
  async function open(routes: Record<string, Route>) {
    const srv = await serve(routes)
    const page = await browser.newPage()
    const r = await page.goto(srv.origin + '/', 8000)
    if (!r.ok) throw new Error(String(r.problem))
    return { srv, page }
  }
  const refused = (errors: string[]) =>
    errors
      .filter(e => /Refused|Content Security Policy/i.test(e))
      .map(e => e.slice(0, 160))

  // (a) and (e): the slice page under a script-src that lists only hashes, and the variants.
  const only = `script-src ${[hL, hN, hI].map(h => `'${h}'`).join(' ')}`
  const variants: Record<string, [string, string]> = {
    'hashes only, integrity on tags': [only, tags()],
    'hashes only, no integrity attribute': [only, tags(false)],
    'hashes only, live hash wrong': [`script-src '${hN}' '${hI}'`, tags()],
    'hashes + self': [only + " 'self'", tags()],
    'hashes + strict-dynamic': [only + " 'strict-dynamic'", tags()],
    'hashes + island module hash, as a module tag': [
      only + ` '${hM}'`,
      tags() +
        `<script type="module" src="/_culm/i.js" integrity="${hM}"></script>`,
    ],
  }
  out.a_e = {} as Record<string, unknown>
  for (const [name, [csp, scripts]] of Object.entries(variants)) {
    const { srv, page } = await open(assets(csp, slicePage(scripts)))
    await sleep(500)
    const state = await page.evaluate<Record<string, unknown>>(`({
      live: typeof window.culm, rows: document.querySelectorAll('[data-row]').length,
      island: !!document.querySelector('[data-island] button')})`)
    ;(out.a_e as Record<string, unknown>)[name] = {
      ...state,
      refused: refused(page.errors),
    }
    await page.close()
    srv.close()
  }

  // Step 3: the slice works end to end (script-src 'self' so the island import is allowed; (e) says what the policy needs).
  {
    const { srv, page } = await open(
      assets("script-src 'self'", slicePage(tags())),
    )
    await sleep(400)
    await page.evaluate(
      `culm.set('token','T0K','device'); culm.set('count',0,'session'); culm.set('tmp',1,'page'); 1`,
    )
    await page.evaluate(
      `document.querySelector('[data-island] button').click(); document.querySelector('[data-island] button').click(); 1`,
    )
    await page.evaluate(
      `document.getElementById('note').value='typed'; document.querySelector('form button').click(); 1`,
    )
    await sleep(300)
    const before =
      await page.evaluate<unknown>(`({count: document.querySelector('[data-v=count]').textContent, rows: document.querySelectorAll('[data-row]').length,
      first: document.querySelector('[data-row]').textContent.trim(), saved: document.querySelector('[data-v=saved]').textContent,
      keys: [sessionStorage.length, localStorage.length]})`)
    await page.evaluate(`document.querySelector('a[data-nav]').click(); 1`)
    await until(page, `document.title=='two'`)
    await sleep(200)
    const after =
      await page.evaluate<unknown>(`({title: document.title, path: location.pathname, count: document.querySelector('[data-v=count]').textContent,
      note: document.getElementById('note').value, mem: culm.get('tmp'), token: culm.get('token')})`)
    out.slice = {
      before,
      after,
      authorization: srv.headers['/api/rows'],
      postBody: srv.bodies['/api/save'],
      postType: srv.headers['/api/save'],
      errors: page.errors,
    }
    await page.close()
    srv.close()
  }

  // (b) and (f): a srcdoc frame under a host policy; what its own <meta> policy blocks.
  const probe = (origin: string) => `
    const r={v:[]},wait=ms=>new Promise(x=>setTimeout(x,ms));addEventListener('securitypolicyviolation',e=>r.v.push(e.violatedDirective));
    (async()=>{
      r.fetch=await fetch('${origin}/hit/fetch',{mode:'no-cors'}).then(()=>1,()=>0);
      const i=document.createElement('iframe');i.src='${origin}/hit/frame';document.body.append(i);
      await wait(300);parent.postMessage({done:1,r},'*');await wait(50);
      const f=document.createElement('form');f.method='post';f.action='${origin}/hit/form';document.body.append(f);f.submit()
    })()`
  await frameProbe(browser, out, probe, esc, sri)

  await browser.close()
  return out
}

async function frameProbe(
  browser: {
    newPage(): Promise<Page>
  },
  out: Record<string, unknown>,
  probe: (origin: string) => string,
  esc: (s: string) => string,
  sriFn: (alg: 'sha256' | 'sha384', body: string) => string,
) {
  const results: Record<string, unknown> = {}
  const hostScript = `window.msg=null;window.loaded=0;addEventListener('message',e=>{if(e.data&&e.data.done)window.msg=e.data.r});document.querySelector('iframe').addEventListener('load',()=>window.loaded=1)`
  for (const sandbox of ['allow-scripts', 'allow-scripts allow-forms'])
    for (const hostPolicy of [
      'none',
      'strict',
      'strict, no hash for the frame script',
      'strict+frame-src none',
      'strict+frame-src self',
    ])
      for (const meta of ['no', 'first', 'after body content']) {
        // The frame's script names the server origin, so start the server first and fill the page in afterwards.
        const routes: Record<string, Route> = {}
        const srv = await serve(routes)
        const script = probe(srv.origin)
        const doc =
          meta === 'after body content'
            ? `<body><p>content</p>${FRAME_META}<script>${script}</script></body>`
            : `${meta === 'first' ? FRAME_META : ''}<body><script>${script}</script></body>`
        const host = `<!doctype html><iframe sandbox="${sandbox}" srcdoc="${esc(doc)}"></iframe><script>${hostScript}</script>`
        const host256 = sriFn('sha256', hostScript)
        const scriptSrc = `script-src '${host256}' '${sriFn('sha256', script)}'`
        const csp = {
          none: undefined,
          strict: `default-src 'none'; ${scriptSrc}`,
          'strict, no hash for the frame script': `default-src 'none'; script-src '${host256}'`,
          'strict+frame-src none': `default-src 'none'; ${scriptSrc}; frame-src 'none'`,
          'strict+frame-src self': `default-src 'none'; ${scriptSrc}; frame-src 'self'`,
        }[hostPolicy]
        routes['/'] = { type: 'text/html', body: host, csp }
        const page = await browser.newPage()
        await page.goto(srv.origin + '/', 8000)
        const ran = await until(page, 'window.msg', 1800)
        await sleep(400)
        const msg = await page.evaluate<{ v: string[]; fetch: number } | null>(
          'window.msg',
        )
        const left = (k: string) => srv.hits.some(h => h.includes('/hit/' + k))
        results[
          `sandbox="${sandbox}" | host ${hostPolicy} | frame meta ${meta}`
        ] = {
          frameLoaded: !!(await page.evaluate<number>('window.loaded')),
          frameScriptRan: ran,
          'fetch left': left('fetch'),
          'nested frame left': left('frame'),
          'form post left': left('form'),
          'frame violations': msg?.v,
          'host errors': page.errors
            .map(e => e.slice(0, 70))
            .filter((e, i, a) => a.indexOf(e) === i),
        }
        await page.close()
        srv.close()
      }
  out.b_f = results
}

// ---- (c): what the four shared scripts put on document and window ----

export async function listeners() {
  const { openBrowser } =
    await import('../packages/tools/src/measure/browser.ts')
  const scripts = await import('../packages/core/src/scripts/scriptsMin.ts')
  const opened = await openBrowser()
  if (!opened.ok) throw new Error(JSON.stringify(opened.problems))
  const page = await opened.browser.newPage()
  const html = `<!doctype html><title>c</title><div class="s-site"><div data-s-pattern></div>
<div popover data-s-open id="pop">p</div><a data-u="x" data-d="y.com" href="#">x [at] y</a>
<section data-s-menu="off"><button data-s-on="click:toggle:menu">m</button><span data-s-on="hover:set:menu:on mouseenter-view:set:menu:on"></span></section>
<button data-s-on="click:scrollTo:pop">go</button></div>`
  const { createServer: mk } = await import('node:http')
  const server = mk((_, res) =>
    res.writeHead(200, { 'content-type': 'text/html' }).end(html),
  )
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
  await page.goto(
    `http://127.0.0.1:${(server.address() as AddressInfo).port}/`,
    8000,
  )
  await page.evaluate(`(() => {
    window.__log = []
    const who = t => t === document ? 'document' : t === window ? 'window' : t.tagName ? t.tagName.toLowerCase() + (t.className ? '.' + t.className : '') + (t.getAttribute('data-s-pattern') != null ? '[data-s-pattern]' : '') : String(t)
    const add = EventTarget.prototype.addEventListener
    EventTarget.prototype.addEventListener = function (type, fn, o) {
      window.__log.push(['listener', who(this), type, o === true || (o && o.capture) ? 'capture' : ''].join(' '))
      return add.call(this, type, fn, o)
    }
    for (const k of ['IntersectionObserver', 'MutationObserver', 'ResizeObserver', 'PerformanceObserver']) {
      const C = window[k]
      window[k] = class extends C { constructor(...a) { super(...a); window.__log.push('observer ' + k) } }
    }
    return 1 })()`)
  const run = (code: string) =>
    page.evaluate(
      `(() => { const n = window.__log.length; (0, eval)(${JSON.stringify(code)}); return window.__log.slice(n) })()`,
    )
  const out: Record<string, unknown> = {}
  const pairs: [string, string][] = [
    ['BASE_SCRIPT', scripts.BASE_SCRIPT],
    ['OPEN_SCRIPT', scripts.OPEN_SCRIPT],
    ['EMAIL_SCRIPT', scripts.EMAIL_SCRIPT],
    ['STATES_SCRIPT', scripts.STATES_SCRIPT],
  ]
  for (const [name, code] of pairs) out[`${name} first run`] = await run(code)
  for (const [name, code] of pairs)
    out[`${name} second run, same document`] = await run(code)
  // A body swap: the elements go, document and window stay. Run each again and see what accumulates.
  await page.evaluate(
    `document.body.replaceChildren(...new DOMParser().parseFromString(${JSON.stringify(html)}, 'text/html').body.childNodes); 1`,
  )
  for (const [name, code] of pairs)
    out[`${name} after a body swap`] = await run(code)
  out['document marker after STATES'] = await page.evaluate('document._r')
  await page.evaluate('delete document._r; 1')
  out['STATES_SCRIPT after a body swap and delete document._r'] = await run(
    scripts.STATES_SCRIPT,
  )
  await page.close()
  await opened.browser.close()
  server.close()
  return out
}

// ---- (d): the __browser__ suite with the Task 2 site policy added to every answered page ----

/** Task 2's `sitePolicy` with no backends, origins or embeds (the plain-site case); HASHES is each page's own script hashes. */
export const SITE_POLICY =
  "default-src 'none'; script-src HASHES; style-src 'unsafe-inline'; img-src 'self' data: https:; font-src 'self'; media-src 'self'; frame-src 'none'; connect-src 'none'; form-action 'self'; worker-src 'none'; base-uri 'none'; object-src 'none'"

export function fixturesUnderPolicy() {
  const dir = mkdtempSync(join(tmpdir(), 'culm-policy-'))
  // A load hook that adds SITE_POLICY next to the measurement sandbox in the driver's answer; nothing in the repository changes.
  writeFileSync(
    join(dir, 'hook.mjs'),
    String.raw`export async function load(url, ctx, next) {
  const r = await next(url, ctx)
  if (!url.endsWith('/measure/browser.ts')) return r
  let src = String(r.source)
  // Remember the page's own script hashes (the inline ones the driver computes, and every integrity value in the HTML),
  // then add the site policy next to the measurement sandbox.
  const own = /scriptPolicy\(Buffer\.from\(r\.body\)\.toString\((["'])utf8\1\)\)/
  const extra = /\.\.\.\(r\.policy \? \[r\.policy\] : \[\]\)/
  if (!own.test(src) || !extra.test(src)) throw new Error('browser.ts changed shape')
  src = src.replace(own, m => '(globalThis.__sp = ' + m + ' + " " + [...Buffer.from(r.body).toString("utf8").matchAll(/integrity="(sha\\d+-[^"]+)"/g)].map(m => "\x27" + m[1] + "\x27").join(" "))')
  src = src.replace(/const policies = \[/, 'globalThis.__sp = undefined; const policies = [')
  src = src.replace(extra, '...(globalThis.__sp ? [process.env.CULM_EXTRA_POLICY.replace("HASHES", (globalThis.__sp.match(/\x27sha\\d+-[^\x27]+\x27/g) || []).join(" ") || "\x27none\x27")] : [])')
  return { ...r, source: src }
}
`,
  )
  writeFileSync(
    join(dir, 'register.mjs'),
    `import { register } from 'node:module'\nregister(${JSON.stringify(pathToFileURL(join(dir, 'hook.mjs')).href)})\n`,
  )
  // A GPU page lists the host's SRI value in its policy too (`executableHashes`); the driver's own policy does not.
  const policy = SITE_POLICY.replace('HASHES', `HASHES '${GPU_HOST_INTEGRITY}'`)
  const files = process.argv.includes('--only')
    ? [process.argv[process.argv.indexOf('--only') + 1]]
    : readdirSync('packages/tools/__browser__')
        .filter(f => f.endsWith('.spec.ts'))
        .map(f => `packages/tools/__browser__/${f}`)
  return files.map(file => {
    const r = spawnSync(
      process.execPath,
      [
        '--conditions=@culmjs/source',
        '--import',
        'tsx',
        '--import',
        join(dir, 'register.mjs'),
        '--test',
        '--test-reporter=tap',
        file,
      ],
      {
        encoding: 'utf8',
        env: { ...process.env, CULM_EXTRA_POLICY: policy },
        maxBuffer: 1 << 28,
      },
    )
    const n = (k: string) =>
      Number(new RegExp(`^# ${k} (\\d+)`, 'm').exec(r.stdout)?.[1] ?? NaN)
    return {
      file: file.split('/').pop()!,
      pass: n('pass'),
      fail: n('fail'),
      skipped: n('skipped'),
      broken: r.stdout
        .split('\n')
        .filter(l => /^not ok/.test(l))
        .map(l => l.replace(/^not ok \d+ - /, '')),
    }
  })
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const {
    BASE_SCRIPT,
    OPEN_SCRIPT,
    EMAIL_SCRIPT,
    STATES_SCRIPT,
    TIMELINE_SCRIPT,
    GPU_LOADER_SCRIPT,
    GPU_HOST_SCRIPT,
  } = await import('../packages/core/src/scripts/scriptsMin.ts')
  if (process.argv.includes('--fixtures')) {
    const rows = fixturesUnderPolicy()
    console.table(rows.map(r => ({ ...r, broken: r.broken.length })))
    for (const r of rows)
      for (const t of r.broken) console.log(`${r.file}: ${t}`)
  } else if (process.argv.includes('--listeners')) {
    console.log(JSON.stringify(await listeners(), null, 1))
  } else {
    const s = slice()
    // The compiler joins the scripts with `;`; the GPU host is a separate file and counts on its own.
    const inline = [
      BASE_SCRIPT + OPEN_SCRIPT + EMAIL_SCRIPT,
      STATES_SCRIPT,
      TIMELINE_SCRIPT,
      GPU_LOADER_SCRIPT,
    ]
    const p = priceApp({ inline, live: s.live, nav: s.nav, islands: s.islands })
    const host = byteLength(GPU_HOST_SCRIPT)
    console.table({
      slice: {
        sharedInline: p.sharedJs,
        gpuHost: host,
        shared: p.sharedJs + host,
        live: p.liveJs,
        nav: p.navJs,
        islands: p.islandsJs,
        appJs: p.appJs,
        islandModule: byteLength(s.island),
        sharedPlusApp: p.sharedJs + host + p.appJs,
        overSharedCeiling: p.sharedJs + host + p.appJs - BUDGETS.sharedScripts,
        sharedRoom: BUDGETS.sharedScripts - p.sharedJs - host,
      },
    })
    console.log(JSON.stringify(await observeApp(), null, 1))
  }
}
