import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { extname } from 'node:path'
import test, { type TestContext } from 'node:test'
import {
  compileSite,
  createRegistry,
  policyHeader,
  type Node,
  type SiteDocument,
} from '@culmjs/core'
import { node, siteWith } from '../../core/__tests__/kit.ts'
import { openBrowser, type Page } from '../src/measure/browser.ts'
import { MIME } from '../src/shared.ts'

const FILM = new URL('./fixtures/film.webm', import.meta.url)
const registry = createRegistry()
const button = (id: string, more: Partial<Node>): Node => ({
  ...node(id, 'button'),
  ...more,
  props: { label: id, ...more.props },
})
const spacer = (id: string): Node => ({
  ...node(id, 'box'),
  style: { base: { height: { n: 2000, unit: 'px' } } },
})
/** A film without controls between a pause and a play button, of which the state it writes shows one. */
const reel = (n = '', initial = 'off'): Node => ({
  ...node('hold' + n, 'column', [
    {
      ...node('reel' + n, 'video'),
      props: {
        assetId: 'film.webm',
        muted: true,
        loop: true,
        autoplay: true,
        controls: false,
        playing: 'reelon',
      },
      style: { base: { height: { n: 200, unit: 'px' } } },
    },
    button('stop' + n, {
      on: [{ on: 'click', do: { pause: 'reel' + n } }],
      style: {
        when: [{ state: 'reelon', is: 'off', decl: { hidden: true } }],
      },
    }),
    button('start' + n, {
      on: [{ on: 'click', do: { play: 'reel' + n } }],
      style: { when: [{ state: 'reelon', is: 'on', decl: { hidden: true } }] },
    }),
  ]),
  state: [{ name: 'reelon', values: 'on-off', initial }],
})
function site(initial?: string): SiteDocument {
  const doc = siteWith([reel('', initial), spacer('s1')], {
    navigation: 'swap',
  })
  doc.header.children = [
    button('go', { props: { label: 'Next', link: { page: '/next' } } }),
  ]
  doc.pages.push({
    ...structuredClone(doc.pages[0]!),
    id: 'next',
    slug: '/next',
    title: 'Next',
    root: node('nextroot', 'column', [reel('2'), spacer('s2')]),
  })
  return doc
}

const SEEN = `(()=>{const v=document.querySelector('video'),shown=[...document.querySelectorAll('main button')].filter(b=>b.getClientRects().length).map(b=>b.textContent);return [v.paused?'still':'plays',...shown]})()`
async function open(
  t: TestContext,
  reduce = false,
  saveData = false,
  initial?: string,
) {
  const built = compileSite(site(initial), {
    registry,
    links: {
      page: s => (s === '/' ? '/' : `${s}/`),
      file: id => `/f/${id}`,
      form: () => '/_forms',
    },
  })
  assert.deepEqual(built.problems, [])
  const files = new Map(built.files.map(f => [f.path, f.content]))
  const film = await readFile(FILM)
  const server = createServer((req, res) => {
    let path = new URL(req.url!, 'http://x').pathname
    if (path.endsWith('/')) path += 'index.html'
    if (path === '/f/film.webm')
      return void res.setHeader('content-type', 'video/webm').end(film)
    const body = files.get(path.slice(1))
    if (body === undefined) return void res.writeHead(204).end()
    res
      .setHeader('content-type', MIME[extname(path)] ?? 'text/html')
      .setHeader('content-security-policy', policyHeader(built))
      .end(body)
  })
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
  const b = await openBrowser(
    saveData
      ? {
          initScript: `Object.defineProperty(navigator,'connection',{value:Object.assign(new EventTarget(),{saveData:true})})`,
        }
      : {},
  )
  assert.ok(b.ok, JSON.stringify(b))
  t.after(async () => {
    await b.browser.close()
    server.close()
    server.closeAllConnections()
  })
  const p = await b.browser.newPage()
  await p.unblock()
  await p.setViewport(1000, 800)
  await p.setReducedMotion(reduce)
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`
  assert.ok((await p.goto(origin, 10000)).ok)
  return p
}
const until = async (p: Page, want: string[]) => {
  let seen: unknown
  for (let n = 0; n < 200; n++) {
    seen = await p.evaluate(SEEN)
    if (JSON.stringify(seen) === JSON.stringify(want)) return
    await new Promise(r => setTimeout(r, 30))
  }
  assert.deepEqual(seen, want)
}
/** Long enough for an observer, a play and its event to come, had one been due. */
const settle = () => new Promise(r => setTimeout(r, 400))
const PLAYS = ['plays', 'stop'],
  STILL = ['still', 'start']
const press = (p: Page, id: string) =>
  p.evaluate(
    `(()=>{const b=[...document.querySelectorAll('main button')].find(b=>b.textContent==='${id}');b.focus();b.click()})()`,
  )

// every page here is served with its policy, so the hash that allows the film part is tried too
test('a film plays while it is seen, and one that the visitor stopped stays stopped', async t => {
  const p = await open(t)
  await until(p, PLAYS)
  await p.evaluate(`scrollTo(0,1200)`)
  await until(p, STILL)
  await p.evaluate(`scrollTo(0,0)`)
  await until(p, PLAYS)
  // a tab put away
  const tab = (hidden: boolean) =>
    p.evaluate(
      `Object.defineProperty(document,'hidden',{configurable:true,value:${hidden}});document.dispatchEvent(new Event('visibilitychange'))`,
    )
  await tab(true)
  await until(p, STILL)
  await tab(false)
  await until(p, PLAYS)
  await press(p, 'stop')
  await until(p, STILL)
  // the button that hid itself hands the keyboard's place to the one in its stead
  assert.equal(await p.evaluate(`document.activeElement.textContent`), 'start')
  await p.evaluate(`scrollTo(0,1200)`)
  await settle()
  await p.evaluate(`scrollTo(0,0)`)
  await settle()
  await until(p, STILL)
  await press(p, 'start')
  await until(p, PLAYS)
  assert.equal(await p.evaluate(`document.activeElement.textContent`), 'stop')
  assert.deepEqual(p.errors, [])
})

test('under reduced motion a film waits for the visitor', async t => {
  const p = await open(t, true)
  await settle()
  await until(p, STILL)
  await press(p, 'start')
  await until(p, PLAYS)
  await settle()
  await until(p, PLAYS)
  await p.evaluate(`scrollTo(0,1200)`)
  await until(p, STILL)
  await p.evaluate(`scrollTo(0,0)`)
  await settle()
  await until(p, STILL)
  assert.deepEqual(p.errors, [])
})

test('a film that does not start by itself says so, though its state starts at on', async t => {
  for (const [reduce, saveData] of [
    [true, false],
    [false, true],
  ] as const) {
    const p = await open(t, reduce, saveData, 'on')
    await until(p, STILL)
    await press(p, 'start')
    await until(p, PLAYS)
  }
  // a browser that refuses to start it
  const p = await open(t, true, false, 'on')
  await until(p, STILL)
  await p.evaluate(
    `document.querySelector('video').play=()=>Promise.reject(Error('no'));document.querySelector('[data-s-reelon]').setAttribute('data-s-reelon','on')`,
  )
  await p.setReducedMotion(false)
  await until(p, STILL)
})

test('a film that a swap took away listens no more', async t => {
  const p = await open(t)
  await until(p, PLAYS)
  await p.evaluate(
    `window.old=document.querySelector('video');document.querySelector('a[href="/next/"]').click()`,
  )
  await until(p, ['plays', 'stop2'])
  await settle()
  assert.equal(
    await p.evaluate(
      `(()=>{let n=0;Object.defineProperty(old,'isConnected',{get(){n++;return false}});Object.defineProperty(old,'paused',{get(){n++;return false}});Object.defineProperty(document,'hidden',{configurable:true,value:true});for(let i=0;i<3;i++)document.dispatchEvent(new Event('visibilitychange'));return n})()`,
    ),
    0,
  )
})

test('the film of a page that was swapped in plays too', async t => {
  const p = await open(t)
  await until(p, PLAYS)
  await p.evaluate(
    `window.same=1;document.querySelector('a[href="/next/"]').click()`,
  )
  for (let n = 0; n < 200; n++) {
    if (await p.evaluate(`document.title.startsWith('Next')`)) break
    await new Promise(r => setTimeout(r, 30))
  }
  await until(p, ['plays', 'stop2'])
  assert.equal(await p.evaluate(`window.same`), 1)
  await press(p, 'stop2')
  await until(p, ['still', 'start2'])
  assert.deepEqual(p.errors, [])
})

test('a film plays with no sound when it plays by itself, also after the visitor turned the sound on', async t => {
  const p = await open(t)
  await until(p, PLAYS)
  // a browser lets only a gesture turn the sound on
  await p.evaluate(`document.querySelector('video').muted=false`, {
    userGesture: true,
  })
  await p.evaluate(`scrollTo(0,1200)`)
  await until(p, STILL)
  await p.evaluate(`scrollTo(0,0)`)
  await until(p, PLAYS)
  assert.equal(await p.evaluate(`document.querySelector('video').muted`), true)
})

test('a film stops when the visitor turns motion down while it plays, and starts again when they turn it up', async t => {
  const p = await open(t)
  await until(p, PLAYS)
  await p.setReducedMotion(true)
  await until(p, STILL)
  await p.setReducedMotion(false)
  await until(p, PLAYS)
})

test('under Save-Data a film waits for the visitor', async t => {
  const p = await open(t, false, true)
  await settle()
  await until(p, STILL)
  await press(p, 'start')
  await until(p, PLAYS)
  assert.deepEqual(p.errors, [])
})
