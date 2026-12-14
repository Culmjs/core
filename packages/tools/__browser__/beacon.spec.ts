import assert from 'node:assert/strict'
import { createServer, type IncomingMessage } from 'node:http'
import type { AddressInfo } from 'node:net'
import { extname } from 'node:path'
import test, { type TestContext } from 'node:test'
import {
  compileSite,
  createRegistry,
  policyHeader,
  type Analytics,
  type Node,
  type SiteDocument,
} from '@culmjs/core'
import { node, siteWith, text } from '../../core/__tests__/kit.ts'
import { openBrowser, type Page } from '../src/measure/browser.ts'
import { MIME } from '../src/shared.ts'

const registry = createRegistry()
const links = {
  page: (slug: string) => (slug === '/' ? '/' : `${slug}/`),
  file: (id: string) => `/f/${id}`,
}
const go = (id: string, label: string, slug: string): Node => ({
  id,
  kind: 'button',
  name: id,
  slot: {},
  props: { label, link: { page: slug } },
})
const pageOf = (id: string, slug: string, title: string, copy: string) => ({
  id,
  title,
  slug,
  icon: 'info',
  on: true,
  inMenu: false,
  inFooter: false,
  root: node(`${id}root`, 'column', [text(`${id}text`, copy)]),
})
/** Three pages that swap, each with the header's links, so every page loads the same script files. */
function site(): SiteDocument {
  const doc = siteWith([text('home', 'Home page')], {
    title: 'Home',
    navigation: 'swap',
  })
  doc.header.children = [
    go('lhome', 'Home', '/'),
    go('labout', 'About', '/about'),
    go('lteam', 'Team', '/team'),
  ]
  doc.pages.push(
    pageOf('about', '/about', 'About', 'About page'),
    pageOf('team', '/team', 'Team', 'Team page'),
  )
  return doc
}

type Hit = { method: string; path: string; type: string; body: unknown }
/** A collector that is not on the network: a local server that answers a browser's preflight and keeps what it is sent. */
async function collector(t: TestContext) {
  const hits: Hit[] = []
  const server = createServer((req: IncomingMessage, res) => {
    const cors = {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': 'content-type',
      'access-control-allow-methods': 'POST',
    }
    if (req.method === 'OPTIONS') return void res.writeHead(204, cors).end()
    let raw = ''
    req.setEncoding('utf8')
    req.on('data', c => (raw += c))
    req.on('end', () => {
      hits.push({
        method: req.method!,
        path: req.url!,
        type: String(req.headers['content-type']),
        body: JSON.parse(raw),
      })
      res.writeHead(202, cors).end('{}')
    })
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
    hits,
    api: `http://localhost:${(server.address() as AddressInfo).port}`,
  }
}

/** The site, served on 127.0.0.1 with its policy as a header, and a browser that has (or has not) the test seam. */
async function open(t: TestContext, analytics: Analytics, seam = true) {
  const built = compileSite(site(), { registry, links, analytics })
  assert.deepEqual(built.problems, [])
  const files = new Map(built.files.map(f => [f.path, f.content]))
  const header = policyHeader(built)
  const server = createServer((req, res) => {
    let path = new URL(req.url!, 'http://x').pathname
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
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const b = await openBrowser(
    seam ? { initScript: 'window.__culmBeaconLocal=1' } : {},
  )
  assert.ok(b.ok, JSON.stringify(b))
  t.after(() => b.browser.close())
  const p = await b.browser.newPage()
  t.after(() => p.close())
  await p.unblock()
  await p.setViewport(1280, 900)
  await p.setReducedMotion(false)
  assert.ok((await p.goto(origin + '/', 10000)).ok)
  return { p, origin, built }
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
async function until(p: Page, expression: string) {
  for (let n = 0; n < 250; n++) {
    if (await p.evaluate<boolean>(`!!(${expression})`)) return
    await sleep(20)
  }
  assert.fail(`${expression}: ${JSON.stringify(p.errors)}`)
}
/** Waits until the collector has `n` hits, then a moment longer: a second hit for the same view would arrive in it. */
async function counted(hits: Hit[], n: number) {
  for (let i = 0; i < 250 && hits.length < n; i++) await sleep(20)
  await sleep(250)
  assert.equal(hits.length, n, JSON.stringify(hits))
}
const view = (h: Hit) => {
  const b = h.body as Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
  return h.path === '/api/event'
    ? {
        who: 'plausible',
        url: b.url,
        title: undefined,
        name: b.name,
        domain: b.domain,
      }
    : {
        who: 'umami',
        url: b.payload.url,
        title: b.payload.title,
        name: b.type,
        domain: b.payload.website,
      }
}
const WEBSITE = '123e4567-e89b-42d3-a456-426614174000'

test('Plausible and Umami: one page view on load and exactly one for each swap, back and forward included, each with the new address and title, and the swap stays on', async t => {
  const c = await collector(t)
  const { p, origin, built } = await open(t, {
    plausible: { domain: 'example.com', api: c.api },
    umami: { website: WEBSITE, api: c.api, path: '/stats/collect' },
  })
  // the policy opens connect-src to the collector's origin and script-src to hashes only
  assert.match(built.policy, new RegExp(`connect-src 'self' ${c.api}; `))
  assert.doesNotMatch(built.policy, /script-src[^;]*(unsafe|https?:)/)
  await p.evaluate(`window.__same=1`)
  const same = () => p.evaluate<boolean>(`window.__same===1`)

  // on load: one for each service
  await counted(c.hits, 2)
  const load = c.hits.slice(0, 2)
  const plausible = load.find(h => h.path === '/api/event')!
  const umami = load.find(h => h.path === '/stats/collect')!
  assert.equal(plausible.method, 'POST')
  assert.match(plausible.type, /^text\/plain/)
  assert.deepEqual(
    { ...(plausible.body as object), referrer: undefined },
    {
      name: 'pageview',
      url: origin + '/',
      domain: 'example.com',
      referrer: undefined,
    },
  )
  assert.match(umami.type, /^application\/json/)
  assert.deepEqual(umami.body, {
    type: 'event',
    payload: {
      hostname: '127.0.0.1',
      language: await p.evaluate(`navigator.language`),
      referrer: '',
      screen: await p.evaluate(`screen.width+'x'+screen.height`),
      title: 'Home · Ada',
      url: '/',
      website: WEBSITE,
    },
  })

  const step = async (
    act: string,
    ready: string,
    n: number,
    url: string,
    title: string,
  ) => {
    await p.evaluate(act)
    await until(p, ready)
    await counted(c.hits, n)
    const last = c.hits.slice(-2).map(view)
    const pl = last.find(v => v.who === 'plausible')
    const um = last.find(v => v.who === 'umami')
    assert.ok(pl && um, `one of each: ${JSON.stringify(last)}`)
    assert.equal(pl.url, origin + url)
    assert.equal(um.url, url)
    assert.equal(um.title, title)
    assert.ok(await same(), `${act} was a swap, not a load`)
  }
  const at = (copy: string) =>
    `document.querySelector('main')?.textContent.includes(${JSON.stringify(copy)})`
  await step(
    `document.querySelector('a[href="/about/"]').click()`,
    at('About page'),
    4,
    '/about/',
    'About · Ada',
  )
  await step(
    `document.querySelector('a[href="/team/"]').click()`,
    at('Team page'),
    6,
    '/team/',
    'Team · Ada',
  )
  await step(`history.back()`, at('About page'), 8, '/about/', 'About · Ada')
  await step(`history.back()`, at('Home page'), 10, '/', 'Home · Ada')
  await step(
    `history.forward()`,
    at('About page'),
    12,
    '/about/',
    'About · Ada',
  )
  // a step within one page is the browser's, and no view
  await p.evaluate(`location.hash='x'`)
  await counted(c.hits, 12)
  assert.equal(
    await p.evaluate(`document.documentElement.getAttribute('data-n')`),
    '1',
  )
  assert.ok(await same())
  assert.deepEqual(p.errors, [])
  // the swap left the scripts as they were: one beacon tag
  assert.equal(
    await p.evaluate(
      `document.querySelectorAll('script[src$="beacon.js"]').length`,
    ),
    1,
  )
})

test('Plausible alone, on its own server: the first view is one request, a swap is one more', async t => {
  const c = await collector(t)
  const { p } = await open(t, {
    plausible: { domain: 'example.com', api: c.api },
  })
  await counted(c.hits, 1)
  assert.equal(c.hits[0]!.path, '/api/event')
  await p.evaluate(`document.querySelector('a[href="/team/"]').click()`)
  await until(p, `document.title==='Team · Ada'`)
  await counted(c.hits, 2)
  assert.equal(
    (c.hits[1]!.body as { url: string }).url.endsWith('/team/'),
    true,
  )
  assert.deepEqual(p.errors, [])
})

test('on a local address the beacon sends nothing, on load or on a swap, until a test sets the seam', async t => {
  const c = await collector(t)
  const { p } = await open(
    t,
    { plausible: { domain: 'example.com', api: c.api } },
    false,
  )
  await p.evaluate(`document.querySelector('a[href="/about/"]').click()`)
  await until(p, `document.title==='About · Ada'`)
  await counted(c.hits, 0)
  assert.deepEqual(p.errors, [])
})
