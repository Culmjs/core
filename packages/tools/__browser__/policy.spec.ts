import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { extname, join } from 'node:path'
import { compilePage, compileSite, policyHeader } from '@culmjs/core'
import {
  node,
  sampleRegistry,
  siteWith,
  text,
  twoPages,
} from '../../core/__tests__/kit.ts'
import { chromeFolder } from '../__tests__/cuj/kit.ts'
import { buildSite } from '../src/build/bundle.ts'
import { startDev } from '../src/dev/server.ts'
import { openProject } from '../src/folder/project.ts'
import { openBrowser, type Page } from '../src/measure/browser.ts'
import { MIME } from '../src/shared.ts'

type Files = Map<string, string | Buffer>
/** Serves `files` (path -> bytes) with `header` as the Content-Security-Policy of every answer, as a host that reads `_headers` does. */
async function serve(files: Files, header: string, t: test.TestContext) {
  const server: Server = createServer((req, res) => {
    let path = new URL(req.url!, 'http://x').pathname
    if (path.endsWith('/')) path += 'index.html'
    const body = files.get(path.slice(1))
    // Chrome asks for /favicon.ico by itself; a 404 there is a console error that is not the site's
    if (path === '/favicon.ico') return void res.writeHead(204).end()
    if (body === undefined) return void res.writeHead(404).end()
    res
      .setHeader('content-type', MIME[extname(path)] ?? 'text/html')
      .setHeader('content-security-policy', header)
      .setHeader('access-control-allow-origin', '*')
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
    origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    port: (server.address() as AddressInfo).port,
  }
}

/** Resolves with the `blockedURI` of every violation the page raises while `run` (page code) runs, each once: the header and the <meta> carry the same policy, and the browser reports a refusal to each. */
const violations = (p: Page, run: string) =>
  p.evaluate<string[]>(`(async()=>{
    const seen=new Set();
    document.addEventListener('securitypolicyviolation',e=>seen.add(e.blockedURI));
    try{await (async()=>{${run}})()}catch(e){}
    await new Promise(r=>setTimeout(r,150));
    return [...seen]
  })()`)

test('the built fixture site runs every page under the site policy with no violation, and a call to an undeclared origin is blocked', async t => {
  const dir = await chromeFolder()
  // the fixture shows no image: one of the site's own files, on the about page
  await mkdir(join(dir, 'assets'))
  await writeFile(
    join(dir, 'assets/dot.svg'),
    '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"/>',
  )
  const about = join(dir, 'pages/about.json')
  await writeFile(
    about,
    (await readFile(about, 'utf8')).replace(
      '"children": [',
      '"children": [\n{ "id": "dot", "kind": "image", "name": "Dot", "props": { "assetId": "dot.svg", "alt": "A dot" } },',
    ),
  )
  const built = await buildSite(await openProject(dir))
  assert.ok(built.ok, JSON.stringify(!built.ok && built.problems))
  const files: Files = new Map()
  for (const f of built.files)
    if (f !== '_headers') files.set(f, await readFile(join(built.out, f)))
  const header = /Content-Security-Policy: (.+)\n/.exec(
    await readFile(join(built.out, '_headers'), 'utf8'),
  )![1]
  const { origin } = await serve(files, header, t)
  const b = await openBrowser()
  assert.ok(b.ok)
  t.after(() => b.browser.close())
  const p = await b.browser.newPage()
  t.after(() => p.close())
  await p.unblock()
  await p.setViewport(1000, 800)

  const pages = built.files.filter(f => f.endsWith('index.html'))
  assert.equal(pages.length, 3)
  let images = 0
  for (const f of pages) {
    const path =
      f === 'index.html' ? '/' : `/${f.slice(0, -'index.html'.length)}`
    assert.ok((await p.goto(origin + path, 10000)).ok, path)
    // a violation is a console error; the images that load prove `img-src 'self'` lets the site's own files through
    assert.deepEqual(p.errors, [], path)
    assert.deepEqual(
      await p.evaluate(
        `[...document.images].filter(i=>!i.complete||i.naturalWidth===0).map(i=>i.src)`,
      ),
      [],
      path,
    )
    images += await p.evaluate<number>(`document.images.length`)
    assert.equal(
      await p.evaluate(`document.querySelector('meta[http-equiv]').content`),
      header.replace("; frame-ancestors 'self'", ''),
      path,
    )
  }
  assert.ok(images > 0, 'an image was loaded')

  // the page's own call to a place it never declared is refused, once
  const seen = await violations(p, `await fetch('https://undeclared.example/')`)
  assert.equal(seen.length, 1, JSON.stringify(seen))
  assert.ok(seen[0].startsWith('https://undeclared.example'), seen[0])
  // as are a frame, a form post target and a script that the policy does not name
  const more = await violations(
    p,
    `const f=document.createElement('iframe');f.src='https://undeclared.example/f';document.body.append(f);
     const s=document.createElement('script');s.text='window.x=1';document.body.append(s);
     const o=document.createElement('form');o.action='https://undeclared.example/p';o.method='post';document.body.append(o);o.requestSubmit()`,
  )
  // a frame is reported by its origin
  assert.ok(more.includes('https://undeclared.example'), JSON.stringify(more))
  assert.ok(more.includes('inline'), JSON.stringify(more))
  assert.ok(
    more.some(u => u.startsWith('https://undeclared.example/p')),
    JSON.stringify(more),
  )
})

test('the same page does reach a backend it declares, and still not one it does not', async t => {
  const reg = sampleRegistry()
  // a backend on this machine; the page is served from another port, so the call is cross-origin
  const api = createServer((_req, res) =>
    res.setHeader('access-control-allow-origin', '*').end('{}'),
  )
  await new Promise<void>(r => api.listen(0, '127.0.0.1', r))
  t.after(
    () =>
      new Promise<void>(r => {
        api.close(() => r())
        api.closeAllConnections()
      }),
  )
  const url = `http://localhost:${(api.address() as AddressInfo).port}`
  const doc = siteWith([node('box', 'column', [text('hi', 'Hello')])], {
    backends: [{ name: 'api', url }],
  })
  const site = compileSite(doc, { registry: reg })
  assert.deepEqual(site.problems, [])
  const files: Files = new Map(
    site.files.filter(f => f.path !== '_headers').map(f => [f.path, f.content]),
  )
  const { origin } = await serve(files, policyHeader(site), t)
  const b = await openBrowser()
  assert.ok(b.ok)
  t.after(() => b.browser.close())
  const p = await b.browser.newPage()
  t.after(() => p.close())
  await p.unblock()
  assert.ok((await p.goto(origin + '/', 10000)).ok)
  assert.deepEqual(p.errors, [])
  assert.deepEqual(await violations(p, `await fetch('${url}/ping')`), [])
  const other = await violations(
    p,
    `await fetch('https://undeclared.example/')`,
  )
  assert.equal(other.length, 1)
  assert.ok(other[0].startsWith('https://undeclared.example'))
})

test('the page error list does report a violation, so an empty one above means none', async t => {
  const doc = siteWith([text('hi', 'Hello')])
  const site = compileSite(doc, { registry: sampleRegistry() })
  const files: Files = new Map([
    [
      'index.html',
      site.files[0].content.replace(
        '</body>',
        '<script>window.x=1</script></body>',
      ),
    ],
  ])
  const { origin } = await serve(files, policyHeader(site), t)
  const b = await openBrowser()
  assert.ok(b.ok)
  t.after(() => b.browser.close())
  const p = await b.browser.newPage()
  t.after(() => p.close())
  await p.unblock()
  assert.ok((await p.goto(origin + '/', 10000)).ok)
  assert.ok(
    p.errors.some(e => /Content Security Policy|script-src/i.test(e)),
    JSON.stringify(p.errors),
  )
})

test('culm dev lists a blocked call over the page, with its address', async t => {
  const dev = await startDev(await chromeFolder(), { port: 0 })
  t.after(() => dev.close())
  const b = await openBrowser()
  assert.ok(b.ok)
  t.after(() => b.browser.close())
  const p = await b.browser.newPage()
  t.after(() => p.close())
  await p.unblock()
  assert.ok((await p.goto(dev.url, 10000)).ok)
  // the dev page keeps its own event stream, so a clean page has no list
  assert.equal(
    await p.evaluate(`document.getElementById('culm-dev-blocked')`),
    null,
  )
  await p.evaluate(`fetch('https://undeclared.example/x').catch(()=>{})`)
  const text = await p.evaluate<string>(`(async()=>{
    for(let i=0;i<100;i++){const b=document.getElementById('culm-dev-blocked');if(b)return b.innerText;await new Promise(r=>setTimeout(r,20))}
    return ''
  })()`)
  assert.match(text, /connect-src refused https:\/\/undeclared\.example\/x/)
})

test('dnsPrefetch writes its tags in a live page under the policy with no violation, a swap keeps those of the first page, and the editor has none', async t => {
  const registry = sampleRegistry()
  const links = { page: (s: string) => s, file: () => undefined }
  const button = (id: string, label: string, link: object) => ({
    ...node(id, 'button'),
    props: { label, link },
  })
  const doc = twoPages(
    [
      button('a', 'A', { url: 'https://one.example/x' }),
      button('b', 'B', { url: 'https://two.example/' }),
      button('go', 'About', { page: '/about' }),
    ],
    [text('t', 'About')],
    { dnsPrefetch: true, navigation: 'swap' },
  )
  doc.pages[1]!.dnsPrefetch = false
  const site = compileSite(doc, { registry, links })
  assert.deepEqual(site.problems, [])
  const files: Files = new Map(
    site.files.filter(f => f.path !== '_headers').map(f => [f.path, f.content]),
  )
  const edit = compilePage(doc, 'home', { registry, links, mode: 'edit' })
  assert.ok(edit.ok)
  files.set('edit/index.html', edit.html)
  files.set('about', files.get('about/index.html')!)
  const { origin } = await serve(files, policyHeader(site), t)
  const b = await openBrowser()
  assert.ok(b.ok)
  t.after(() => b.browser.close())
  const p = await b.browser.newPage()
  t.after(() => p.close())
  await p.unblock()
  await p.setViewport(1000, 800)
  const tags = () =>
    p.evaluate<string[]>(
      `[...document.head.querySelectorAll('link[rel=dns-prefetch],meta[http-equiv=x-dns-prefetch-control]')].map(e=>e.href||e.content)`,
    )
  const hosts = ['https://one.example/', 'https://two.example/']

  assert.ok((await p.goto(origin + '/', 10000)).ok)
  assert.deepEqual(await tags(), hosts)
  await p.evaluate(
    `window.first=1;document.querySelector('a[href="/about"]').click()`,
  )
  for (let i = 0; i < 100; i++) {
    if (await p.evaluate(`document.title.startsWith('About')`)) break
    await new Promise(r => setTimeout(r, 50))
  }
  assert.equal(await p.evaluate(`window.first`), 1, 'swapped, not loaded')
  assert.deepEqual(await tags(), hosts)

  assert.ok((await p.goto(origin + '/about/', 10000)).ok)
  assert.deepEqual(await tags(), ['off'])
  assert.ok((await p.goto(origin + '/edit/', 10000)).ok)
  assert.deepEqual(await tags(), [])
  // a violation is a console error
  assert.deepEqual(p.errors, [])
})

test('two forms of a folder site post to the two addresses culm.json gives them, and the build names a third that has none', async t => {
  const got: string[] = []
  const post = async () => {
    const server = createServer((req, res) => {
      let body = ''
      req
        .on('data', d => (body += d))
        .on('end', () => {
          // a full Chrome asks for the icon of the page it lands on
          if (req.method === 'POST')
            got.push(`${req.method} ${req.url} ${body}`)
          res.setHeader('content-type', 'text/html').end('<p>Thanks')
        })
    })
    await new Promise<void>(r => server.listen(0, r))
    t.after(() => (server.close(), server.closeAllConnections()))
    return `http://localhost:${(server.address() as AddressInfo).port}`
  }
  const dir = await chromeFolder()
  const [sales, news] = [await post(), await post()]
  const conf = join(dir, 'culm.json')
  await writeFile(
    conf,
    (await readFile(conf, 'utf8')).replace(
      '{',
      `{ "forms": { "Sales": "${sales}/in", "News": "${news}/sub" },`,
    ),
  )
  const about = join(dir, 'pages/about.json')
  const form = (id: string, formId: string) =>
    JSON.stringify({
      id,
      kind: 'form',
      name: id,
      props: { formId },
      children: [
        { id: `${id}n`, kind: 'field', name: 'N', props: { label: 'Name' } },
        { id: `${id}b`, kind: 'button', name: 'B', props: { label: 'Send' } },
      ],
    })
  await writeFile(
    about,
    (await readFile(about, 'utf8')).replace(
      '"children": [',
      `"children": [${form('fa', 'Sales')},${form('fb', 'News')},${form('fc', 'Lost')},`,
    ),
  )
  const built = await buildSite(await openProject(dir))
  assert.ok(built.ok, JSON.stringify(!built.ok && built.problems))
  const told = built.notices.filter(n => /has no address/.test(n.message))
  assert.deepEqual(
    told.map(n => [n.file, /"([^"]+)"/.exec(n.message)![1]]),
    [['pages/about.json', 'Lost']],
  )
  const files: Files = new Map()
  for (const f of built.files)
    if (f !== '_headers') files.set(f, await readFile(join(built.out, f)))
  const header = /Content-Security-Policy: (.+)\n/.exec(
    await readFile(join(built.out, '_headers'), 'utf8'),
  )![1]!
  const { origin } = await serve(files, header, t)
  const b = await openBrowser()
  assert.ok(b.ok)
  t.after(() => b.browser.close())
  const p = await b.browser.newPage()
  await p.unblock()
  for (const [i, to] of [sales, news].entries()) {
    assert.ok((await p.goto(`${origin}/about/`, 10000)).ok)
    await p.evaluate(
      `(()=>{const f=document.forms[${i}];f.elements.name.value='Ada';f.querySelector('button').click()})()`,
    )
    for (let k = 0; k < 100 && got.length <= i; k++)
      await new Promise(r => setTimeout(r, 50))
    assert.match(
      got[i] ?? '',
      i ? /^POST \/sub form=News/ : /^POST \/in form=Sales/,
      to,
    )
    assert.match(got[i]!, /name=Ada/)
  }
})
