import assert from 'node:assert/strict'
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

const ORIGIN = 'https://site.test'
const js = (body: string) => ({
  type: 'text/javascript',
  body,
  bare: true as const,
})
const IDS = {
  ga4: 'G-ABCD123456',
  gtm: 'GTM-ABCD123',
  metaPixel: '123456789012345',
  fathom: 'ABCDEFGH',
  cloudflare: '0123456789abcdef0123456789abcdef',
}

/**
 * The site under its real policy (the `<meta>` and the header, with nothing of the measurement sandbox added), at an https address of its own, and every
 * vendor URL answered by a stub here: nothing reaches the network. Each stub records that it ran and what it was given; the Google tag's stub also
 * tries what a hostile or confused vendor script would: it inserts a second script from its own host, and it injects an inline script.
 */
async function open(t: TestContext, analytics: Analytics, at = ORIGIN + '/') {
  const built = compileSite(site(), { registry, links, analytics })
  assert.deepEqual(built.problems, [])
  const files = new Map(built.files.map(f => [f.path, f.content]))
  const header = policyHeader(built)
  const served: string[] = []
  const b = await openBrowser({ executable: process.env.CULM_CHROME })
  assert.ok(b.ok, JSON.stringify(b))
  t.after(() => b.browser.close())
  const p = await b.browser.newPage()
  t.after(() => p.close())
  await p.unblock()
  await p.setViewport(1280, 900)
  await p.setReducedMotion(false)
  const mark = (name: string, extra = '') =>
    `(window.__ran=window.__ran||{})[${JSON.stringify(name)}]=(window.__ran[${JSON.stringify(name)}]||0)+1;${extra}`
  await p.answer(async url => {
    served.push(url)
    const u = new URL(url)
    if (u.origin === new URL(at).origin) {
      let path = u.pathname
      if (path.endsWith('/')) path += 'index.html'
      const body = files.get(path.slice(1))
      if (body === undefined) return undefined
      return {
        type: MIME[extname(path)] ?? 'text/html',
        body,
        policy: header,
        bare: true as const,
      }
    }
    const s = u.origin + u.pathname
    if (s === 'https://www.googletagmanager.com/gtag/js')
      return js(
        mark(
          'gtag',
          `window.dataLayer.push(['stub-gtag',${JSON.stringify(u.searchParams.get('id'))}]);` +
            // a script this script inserts, from the same host
            `var s=document.createElement('script');s.src='https://www.googletagmanager.com/gtag/second.js';document.head.appendChild(s);` +
            // an inline script it injects
            `var i=document.createElement('script');i.text='window.__ran.inline=1';document.head.appendChild(i);`,
        ),
      )
    if (s === 'https://www.googletagmanager.com/gtag/second.js')
      return js(mark('second'))
    if (s === 'https://www.googletagmanager.com/gtm.js')
      return js(
        mark(
          'gtm',
          `window.__gtmId=${JSON.stringify(u.searchParams.get('id'))}`,
        ),
      )
    if (s === 'https://connect.facebook.net/en_US/fbevents.js')
      return js(
        mark(
          'meta',
          `window.__fbq=Array.from(window.fbq.queue).map(a=>Array.from(a))`,
        ),
      )
    if (s === 'https://cdn.usefathom.com/script.js')
      return js(
        mark(
          'fathom',
          `window.__fathom=[document.currentScript.getAttribute('data-site'),document.currentScript.getAttribute('data-spa')]`,
        ),
      )
    if (s === 'https://static.cloudflareinsights.com/beacon.min.js')
      return js(
        mark(
          'cloudflare',
          `window.__cf=document.currentScript.getAttribute('data-cf-beacon')`,
        ),
      )
    // anything else is refused by the page's policy before it is asked for; if it reaches here it was let through
    return undefined
  })
  assert.ok((await p.goto(at, 10000)).ok)
  return { p, served, built, header }
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
async function until(p: Page, expression: string) {
  for (let n = 0; n < 250; n++) {
    if (await p.evaluate<boolean>(`!!(${expression})`)) return
    await sleep(20)
  }
  assert.fail(`${expression}: ${JSON.stringify(p.errors)}`)
}
const ran = (p: Page) =>
  p.evaluate<Record<string, number>>(
    `JSON.parse(JSON.stringify(window.__ran||{}))`,
  )

test('GA4 under the real policy: the vendor script loads beside the hashes, the script it inserts from its host loads, an inline script it injects is blocked, and a host outside the list is blocked', async t => {
  const { p, served, built } = await open(t, {
    vendors: { ga4: IDS.ga4 },
    widenPolicy: true,
  })
  // the policy: hashes, then exactly the Google host
  assert.match(
    built.policy,
    /script-src ('sha256-[A-Za-z0-9+/=]+' )+https:\/\/www\.googletagmanager\.com;/,
  )
  assert.doesNotMatch(built.policy, /script-src[^;]*(unsafe|strict-dynamic)/)
  await until(p, `window.__ran&&window.__ran.second`)
  const r = await ran(p)
  assert.equal(r.gtag, 1, 'the Google tag stub ran once')
  assert.equal(r.second, 1, 'the script it inserted from the same host ran')
  assert.equal(r.inline, undefined, 'the inline script it injected did not run')
  // Culm's own bootstrap ran: gtag is the documented function, and the layer holds js, config and what the stub pushed
  const layer = await p.evaluate<string[][]>(
    `Array.from(window.dataLayer,e=>Array.from(e).map(x=>x instanceof Date?'date':x))`,
  )
  assert.deepEqual(layer, [
    ['js', 'date'],
    ['config', IDS.ga4],
    ['stub-gtag', IDS.ga4],
  ])
  assert.ok(
    served.includes(`https://www.googletagmanager.com/gtag/js?id=${IDS.ga4}`),
  )
  // the browser refused the inline script, and said why
  assert.ok(
    p.errors.some(e => /Executing inline script violates/.test(e)),
    JSON.stringify(p.errors),
  )

  // a host outside the list: the browser refuses it before any request, so the driver never sees it
  const outcome = await p.evaluate<string>(
    `new Promise(r=>{const s=document.createElement('script');s.src='https://evil.example/e.js';s.onload=()=>r('loaded');s.onerror=()=>r('blocked');document.head.appendChild(s)})`,
  )
  assert.equal(outcome, 'blocked')
  assert.ok(
    !served.some(u => u.startsWith('https://evil.example/')),
    JSON.stringify(served),
  )
  // a host of another vendor, not opted into, is no better
  const meta = await p.evaluate<string>(
    `new Promise(r=>{const s=document.createElement('script');s.src='https://connect.facebook.net/en_US/fbevents.js';s.onload=()=>r('loaded');s.onerror=()=>r('blocked');document.head.appendChild(s)})`,
  )
  assert.equal(meta, 'blocked')
  assert.ok(!served.some(u => u.startsWith('https://connect.facebook.net/')))
})

test('every vendor starts once from its documented script, with its own settings, and a swap, back and forward start nothing again', async t => {
  const { p, served } = await open(t, {
    vendors: IDS,
    widenPolicy: true,
  })
  await until(
    p,
    `window.__ran&&window.__ran.second&&window.__ran.gtm&&window.__ran.meta&&window.__ran.fathom&&window.__ran.cloudflare`,
  )
  const settle = async () => {
    await p.evaluate(`window.__same=1`)
    return ran(p)
  }
  const first = await settle()
  assert.deepEqual(first, {
    gtag: 1,
    second: 1,
    gtm: 1,
    meta: 1,
    fathom: 1,
    cloudflare: 1,
  })
  assert.equal(await p.evaluate(`window.__gtmId`), IDS.gtm)
  assert.deepEqual(await p.evaluate(`window.__fbq`), [
    ['init', IDS.metaPixel],
    ['track', 'PageView'],
  ])
  assert.deepEqual(await p.evaluate(`window.__fathom`), [IDS.fathom, 'auto'])
  assert.deepEqual(JSON.parse(await p.evaluate<string>(`window.__cf`)), {
    token: IDS.cloudflare,
  })
  const vendorRequests = () => served.filter(u => !u.startsWith(ORIGIN)).length

  const before = vendorRequests()
  const at = (copy: string) =>
    `document.querySelector('main')?.textContent.includes(${JSON.stringify(copy)})`
  for (const [act, ready] of [
    [`document.querySelector('a[href="/about/"]').click()`, at('About page')],
    [`document.querySelector('a[href="/team/"]').click()`, at('Team page')],
    [`history.back()`, at('About page')],
    [`history.forward()`, at('Team page')],
  ] as const) {
    await p.evaluate(act)
    await until(p, ready)
    assert.equal(
      await p.evaluate(`window.__same===1`),
      true,
      `${act} was a swap`,
    )
  }
  await sleep(250)
  assert.deepEqual(await ran(p), first, 'no start function ran again')
  assert.equal(vendorRequests(), before, 'no vendor script was asked for again')
  assert.equal(
    await p.evaluate(
      `document.querySelectorAll('script[src$="vendors.js"]').length`,
    ),
    1,
  )
  assert.equal(
    await p.evaluate(`document.documentElement.getAttribute('data-n')`),
    '1',
  )
})

test('on a local address no vendor starts', async t => {
  const { p, served } = await open(
    t,
    { vendors: { fathom: IDS.fathom }, widenPolicy: true },
    'http://localhost:4173/',
  )
  await sleep(500)
  // the loader is on the page, and it started nothing
  assert.equal(
    await p.evaluate(`!!document.querySelector('script[src$="vendors.js"]')`),
    true,
  )
  assert.equal(await p.evaluate(`window.__ran===undefined`), true)
  assert.ok(!served.some(u => u.includes('usefathom')))
})
