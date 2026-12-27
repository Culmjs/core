import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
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
function site(menu = false): SiteDocument {
  const doc = siteWith([text('home', 'Home page')], {
    title: 'Home',
    navigation: 'swap',
  })
  doc.header.children = [
    go('lhome', 'Home', '/'),
    go('labout', 'About', '/about'),
    go('lteam', 'Team', '/team'),
    {
      id: 'again',
      kind: 'button',
      name: 'again',
      slot: {},
      props: { label: 'Cookie choice', link: { url: '#culm-consent' } },
    },
  ]
  // two links or more, or a menu, in the header make the page write a skip link
  if (menu) doc.header.children.push(node('mn', 'menu'))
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
async function open(
  t: TestContext,
  analytics: Analytics,
  at = ORIGIN + '/',
  breakStorage = false,
  menu = false,
) {
  const built = compileSite(site(menu), { registry, links, analytics })
  assert.deepEqual(built.problems, [])
  const files = new Map(built.files.map(f => [f.path, f.content]))
  // a browser that refuses a page its storage (cookies off, a sandboxed frame) throws when the page reads `localStorage`: a hashed inline script says so first
  const broken = `Object.defineProperty(window,'localStorage',{get(){throw new DOMException('no','SecurityError')}})`
  const hash = `'sha256-${createHash('sha256').update(broken).digest('base64')}'`
  const header = breakStorage
    ? policyHeader(built).replace('script-src ', `script-src ${hash} `)
    : policyHeader(built)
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
      let body = files.get(path.slice(1))
      if (body === undefined) return undefined
      if (breakStorage && path.endsWith('.html'))
        body = body.replace('<head>', `<head><script>${broken}</script>`)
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
    consent: 'none',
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
    consent: 'none',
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

test('on a local address no vendor starts, with or without the prompt', async t => {
  for (const consent of ['none', 'ask'] as const) {
    const { p, served } = await open(
      t,
      { vendors: { fathom: IDS.fathom }, widenPolicy: true, consent },
      'http://localhost:4173/',
    )
    await sleep(300)
    // the loader is on the page, and it started nothing
    assert.equal(
      await p.evaluate(`!!document.querySelector('script[src$="vendors.js"]')`),
      true,
    )
    if (consent === 'ask') {
      // the owner sees the prompt while building, and Accept starts nothing here
      assert.equal(await shown(p), true)
      await p.evaluate(
        `document.querySelector('[data-culm-consent=granted]').click()`,
      )
      assert.equal(await shown(p), false)
    }
    await sleep(300)
    assert.equal(await p.evaluate(`window.__ran===undefined`), true, consent)
    assert.ok(!served.some(u => u.includes('usefathom')), consent)
  }
})

// ---- consent (Ruling 29) ----

const GA = {
  vendors: { ga4: IDS.ga4, fathom: IDS.fathom },
  widenPolicy: true as const,
}
/** Whether the consent prompt is on the page and drawn, in the document now. */
const shown = (p: Page) =>
  p.evaluate<boolean>(
    `(()=>{const b=document.querySelector('.s-consent');return !!b&&!b.hidden&&b.getBoundingClientRect().height>0})()`,
  )
const boxes = (p: Page) =>
  p.evaluate<number>(`document.querySelectorAll('.s-consent').length`)
const accept = (p: Page) =>
  p.evaluate(`document.querySelector('[data-culm-consent=granted]').click()`)
const decline = (p: Page) =>
  p.evaluate(`document.querySelector('[data-culm-consent=denied]').click()`)
const vendorRequests = (served: string[]) =>
  served.filter(u => !u.startsWith(ORIGIN))
/** The pages' words, to wait for a swap. */
const page = (copy: string) =>
  `document.querySelector('main')?.textContent.includes(${JSON.stringify(copy)})`
const swapTo = async (p: Page, href: string, copy: string) => {
  await p.evaluate(
    `window.__same=1;document.querySelector('a[href="${href}"]').click()`,
  )
  await until(p, page(copy))
  assert.equal(await p.evaluate(`window.__same===1`), true, 'it was a swap')
}

test('consent ask: nothing from a vendor loads before Accept; Accept loads each vendor once; the choice survives a swap and a reload', async t => {
  const { p, served } = await open(t, GA)
  await sleep(400)
  assert.equal(await shown(p), true, 'the prompt is drawn')
  assert.equal(await boxes(p), 1)
  assert.deepEqual(vendorRequests(served), [], 'nothing before the choice')
  assert.equal(await p.evaluate(`window.__ran===undefined`), true)
  // the prompt is a named region
  assert.deepEqual(await p.names('region'), ['Cookie choice'])
  // a swap with no choice shows the prompt again, in the new page, and still loads nothing
  await swapTo(p, '/about/', 'About page')
  assert.equal(await boxes(p), 1)
  assert.equal(await shown(p), true, 'the new body shows its prompt')
  assert.deepEqual(vendorRequests(served), [])

  await accept(p)
  await until(p, `window.__ran&&window.__ran.second&&window.__ran.fathom`)
  assert.equal(await shown(p), false, 'Accept hides the prompt')
  await sleep(300)
  assert.deepEqual(await ran(p), { gtag: 1, second: 1, fathom: 1 })
  assert.equal(
    await p.evaluate(`localStorage.getItem('culm-consent')`),
    'granted',
  )
  const after = vendorRequests(served).length
  // a swap: no prompt, no second start
  await swapTo(p, '/team/', 'Team page')
  assert.equal(await shown(p), false)
  await sleep(250)
  assert.equal(vendorRequests(served).length, after)
  assert.deepEqual(await ran(p), { gtag: 1, second: 1, fathom: 1 })
  // a reload: the stored choice starts the vendors once, with no prompt
  assert.ok((await p.goto(ORIGIN + '/', 10000)).ok)
  await until(p, `window.__ran&&window.__ran.second&&window.__ran.fathom`)
  await sleep(300)
  assert.equal(await shown(p), false)
  assert.deepEqual(await ran(p), { gtag: 1, second: 1, fathom: 1 })
})

test('consent ask: Decline loads nothing, hides the prompt, and holds across a swap and a reload', async t => {
  const { p, served } = await open(t, GA)
  await decline(p)
  assert.equal(await shown(p), false)
  assert.equal(
    await p.evaluate(`localStorage.getItem('culm-consent')`),
    'denied',
  )
  await swapTo(p, '/about/', 'About page')
  assert.equal(await shown(p), false)
  assert.ok((await p.goto(ORIGIN + '/', 10000)).ok)
  await sleep(400)
  assert.equal(await shown(p), false)
  assert.deepEqual(vendorRequests(served), [])
  assert.equal(await p.evaluate(`window.__ran===undefined`), true)
})

test('consent ask: a visitor changes their mind with a link to #culm-consent, as easily as they chose', async t => {
  const { p, served } = await open(t, GA)
  await decline(p)
  assert.ok((await p.goto(ORIGIN + '/', 10000)).ok)
  assert.equal(await shown(p), false)
  // the site's own "Cookie choice" button, a link to #culm-consent: it reopens the prompt on this page and puts the keyboard in it
  await p.evaluate(`document.querySelector('a[href="#culm-consent"]').click()`)
  assert.equal(await shown(p), true)
  assert.equal(
    await p.evaluate(`location.hash`),
    '',
    'the address does not change',
  )
  assert.equal(await p.evaluate(`document.activeElement.textContent`), 'Accept')
  assert.equal(await p.evaluate(`localStorage.getItem('culm-consent')`), null)
  await accept(p)
  await until(p, `window.__ran&&window.__ran.second&&window.__ran.fathom`)
  assert.deepEqual(await ran(p), { gtag: 1, second: 1, fathom: 1 })
  // and the other way: withdrawing after vendors ran reloads the page, so none of them runs on
  const before = vendorRequests(served).length
  await p.evaluate(
    `window.__stay=1;document.querySelector('a[href="#culm-consent"]').click()`,
  )
  assert.equal(await shown(p), true)
  await decline(p)
  await until(p, `window.__stay===undefined&&document.readyState==='complete'`)
  await sleep(400)
  assert.equal(await shown(p), false)
  assert.equal(
    await p.evaluate(`window.__ran===undefined`),
    true,
    'a fresh page ran nothing',
  )
  assert.equal(vendorRequests(served).length, before)
  assert.equal(
    await p.evaluate(`localStorage.getItem('culm-consent')`),
    'denied',
  )
})

test('consent ask: Tab reaches Accept then Decline, Enter on Accept starts the vendors, and focus goes to the page when the prompt closes', async t => {
  const { p } = await open(t, GA)
  await sleep(300)
  await p.tab()
  assert.equal(await p.evaluate(`document.activeElement.className`), 's-skip')
  await p.tab()
  assert.equal(await p.evaluate(`document.activeElement.textContent`), 'Accept')
  await p.tab()
  assert.equal(
    await p.evaluate(`document.activeElement.textContent`),
    'Decline',
  )
  // a tall page, scrolled: closing the prompt moves focus to the page without moving the page
  await p.evaluate(
    `document.querySelector('main').style.minHeight='3000px';window.scrollTo(0,400)`,
  )
  // Enter on Accept (its own button, so a key press clicks it)
  await p.evaluate(
    `document.querySelector('[data-culm-consent=granted]').focus()`,
  )
  await p.key('Enter', true)
  await p.key('Enter', false)
  await until(p, `window.__ran&&window.__ran.second&&window.__ran.fathom`)
  assert.equal(await shown(p), false)
  assert.equal(await p.evaluate(`document.activeElement.tagName`), 'MAIN')
  assert.equal(await p.evaluate(`window.scrollY`), 400, 'the page did not jump')
})

test('consent ask: on a site with a skip link, the first Tab stop is the skip link, then Accept and Decline', async t => {
  const { p } = await open(t, GA, ORIGIN + '/', false, true)
  await sleep(300)
  assert.equal(await shown(p), true)
  await p.tab()
  assert.equal(
    await p.evaluate(`document.activeElement.className`),
    's-skip',
    'the skip link comes first while the bar shows',
  )
  await p.tab()
  assert.equal(await p.evaluate(`document.activeElement.textContent`), 'Accept')
  await p.tab()
  assert.equal(
    await p.evaluate(`document.activeElement.textContent`),
    'Decline',
  )
})

test('consent ask: Space on Decline closes the prompt, moves focus to the page and loads nothing', async t => {
  const { p, served } = await open(t, GA)
  await sleep(300)
  await p.evaluate(
    `document.querySelector('[data-culm-consent=denied]').focus()`,
  )
  await p.key(' ', true)
  await p.key(' ', false)
  assert.equal(await shown(p), false)
  assert.equal(await p.evaluate(`document.activeElement.tagName`), 'MAIN')
  await sleep(300)
  assert.deepEqual(vendorRequests(served), [])
  assert.equal(
    await p.evaluate(`localStorage.getItem('culm-consent')`),
    'denied',
  )
})

test('consent ask: storage that throws still shows the prompt, Accept still starts the vendors once for this page, and a reload asks again', async t => {
  const { p, served } = await open(t, GA, ORIGIN + '/', true)
  await sleep(300)
  assert.equal(await shown(p), true)
  assert.deepEqual(vendorRequests(served), [])
  await swapTo(p, '/about/', 'About page')
  assert.equal(await shown(p), true)
  await accept(p)
  await until(p, `window.__ran&&window.__ran.second&&window.__ran.fathom`)
  // the choice is held for this page: a swap does not ask again, and nothing starts twice
  await swapTo(p, '/team/', 'Team page')
  assert.equal(await shown(p), false)
  await sleep(250)
  assert.deepEqual(await ran(p), { gtag: 1, second: 1, fathom: 1 })
  assert.ok((await p.goto(ORIGIN + '/', 10000)).ok)
  await sleep(300)
  assert.equal(await shown(p), true, 'nothing was stored, so it asks again')
})

test('consent none: the vendors start at once, and no prompt is on the page', async t => {
  const { p } = await open(t, { ...GA, consent: 'none' })
  await until(p, `window.__ran&&window.__ran.second&&window.__ran.fathom`)
  assert.equal(await boxes(p), 0)
  assert.deepEqual(await ran(p), { gtag: 1, second: 1, fathom: 1 })
  assert.equal(await p.evaluate(`localStorage.getItem('culm-consent')`), null)
})

test('consent ask never gates Plausible: its page view goes out before any choice and again after Decline, and no vendor script is asked for', async t => {
  const { p, served } = await open(t, {
    ...GA,
    plausible: { domain: 'example.com', api: 'https://plausible.io' },
  })
  const counted = () =>
    served.filter(u => u.startsWith('https://plausible.io/api/event')).length
  const waitFor = async (n: number) => {
    for (let i = 0; i < 250 && counted() < n; i++) await sleep(20)
    assert.ok(counted() >= n, `${counted()} page views, wanted ${n}`)
  }
  await waitFor(1)
  assert.equal(await shown(p), true, 'the prompt is still waiting for a choice')
  await decline(p)
  await swapTo(p, '/about/', 'About page')
  await waitFor(2)
  assert.deepEqual(
    vendorRequests(served).filter(u => !u.startsWith('https://plausible.io/')),
    [],
    'only the beacon went out',
  )
})

test('consent ask: the bar never covers the focused element, its buttons show a focus ring, and the padding goes with the bar', async t => {
  const { p } = await open(t, GA)
  await sleep(300)
  await p.tab()
  assert.equal(await p.evaluate(`document.activeElement.className`), 's-skip')
  await p.tab()
  assert.equal(await p.evaluate(`document.activeElement.textContent`), 'Accept')
  assert.deepEqual(
    await p.evaluate(
      `(s=>[s.outlineStyle,s.outlineWidth])(getComputedStyle(document.activeElement))`,
    ),
    ['solid', '2px'],
    'a visible ring, from the base rule',
  )
  // a link at the foot of a long page: Tab brings it into view, and it must come to rest above the bar
  await p.evaluate(
    `document.querySelector('main').style.minHeight='3000px';const a=document.createElement('a');a.href='#end';a.id='end';a.textContent='End';a.style.cssText='position:absolute;left:0;bottom:0';document.querySelector('.s-site').append(a);window.scrollTo(0,0)`,
  )
  for (let i = 0; i < 12; i++) {
    if (await p.evaluate(`document.activeElement.id==='end'`)) break
    await p.tab()
  }
  assert.equal(await p.evaluate(`document.activeElement.id`), 'end')
  const [link, bar] = await p.evaluate<number[]>(
    `[document.activeElement.getBoundingClientRect().bottom,document.querySelector('.s-consent').getBoundingClientRect().top]`,
  )
  assert.ok(link <= bar, `the link ends at ${link}, the bar starts at ${bar}`)
  await accept(p)
  assert.equal(
    await p.evaluate(
      `document.documentElement.style.paddingBottom+document.documentElement.style.scrollPaddingBottom`,
    ),
    '',
    'no padding without the bar',
  )
})
