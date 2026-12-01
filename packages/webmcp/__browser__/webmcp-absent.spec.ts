// CUJ 3: without `document.modelContext` every sample page does what it does with it. No skip: a skipped run proves nothing.
import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { openBrowser, type Page } from '../../tools/src/measure/browser.ts'
import {
  go,
  names,
  serveSite,
  signIn,
  sleep,
  snapshot,
  until,
} from './fixtures/site.ts'

const DELETE =
  'delete Document.prototype.modelContext; delete document.modelContext'

async function browser(t: TestContext, initScript?: string) {
  const b = await openBrowser({
    addArgs: ['--enable-features=WebMCPTesting'],
    initScript,
  })
  assert.ok(b.ok, JSON.stringify(b))
  t.after(() => b.browser.close())
  return b.browser
}

const set = (selector: string, value: string) =>
  `{const f = document.querySelector('${selector}'); f.value = ${JSON.stringify(value)}; for (const e of ['input', 'change']) f.dispatchEvent(new Event(e, {bubbles: true}))}`
const click = (selector: string) =>
  `document.querySelector('${selector}').click()`

const untilTrue = (p: Page, expression: string) =>
  until(() => p.evaluate<boolean>(expression), expression)

/** Each page: the tools it lists with the API, the visitor's gestures, what shows they ran, and the call they must make. */
const PAGES: {
  path: string
  tools: string[]
  gesture(p: Page, origin: string): Promise<unknown>
  done: string
  call?: { path: string; body: unknown }
}[] = [
  {
    path: '/',
    tools: [],
    gesture: signIn,
    done: `document.documentElement.getAttribute('data-v-token') === 'set'`,
    call: { path: '/login', body: { password: 'ok' } },
  },
  {
    path: '/items/',
    tools: [
      'filterItems',
      'highlight',
      'openDetails',
      'sortItems',
      'toggleMenu',
    ],
    async gesture(p) {
      for (const name of ['toggleMenu', 'sortItems', 'openDetails'])
        await p.evaluate(click(`[data-t=${name}]`))
    },
    done: `document.querySelector('[data-s-menu]').getAttribute('data-s-menu') === 'on' && document.querySelector('[data-s-order]').getAttribute('data-s-order') === 'desc' && document.querySelector('[popover]').matches(':popover-open')`,
  },
  {
    path: '/account/',
    tools: ['saveAccount'],
    async gesture(p) {
      await p.evaluate(set('[data-key=title]', 'Hello'))
      await p.evaluate(click('[data-t=saveAccount] [type=submit]'))
    },
    done: `document.querySelector('[data-t=saveAccount]').getAttribute('data-s-saved') === 'on'`,
    call: { path: '/save', body: { title: 'Hello', n: 3 } },
  },
  {
    path: '/about/',
    tools: ['sendContact'],
    async gesture(p) {
      await p.evaluate(set('[name=email]', 'a@b.test'))
      await p.evaluate(set('[name=message]', 'hi'))
    },
    done: `document.querySelector('[name=email]').value === 'a@b.test' && document.querySelector('[name=message]').value === 'hi'`,
  },
]

test('CUJ 3: without the API every page behaves as with it', async t => {
  const site = await serveSite(t)
  const present = await browser(t)
  const absent = await browser(t, DELETE)

  /** One load of a page and its gestures, each left to settle. */
  async function visit(b: typeof present, page: (typeof PAGES)[number]) {
    const p = await b.newPage()
    await p.unblock()
    await p.setViewport(1280, 900)
    const from = site.backend.calls.length
    const state = async () => {
      await sleep(1000)
      return {
        dom: await snapshot(p),
        calls: site.backend.calls.slice(from),
        errors: [...p.errors],
      }
    }
    await go(p, site.origin + page.path)
    const api = await p.evaluate<string>(`typeof document.modelContext`)
    const atLoad = await state()
    const tools = api === 'object' ? (await names(p)).sort() : []
    await page.gesture(p, site.origin)
    await untilTrue(p, page.done)
    const after = await state()
    await p.close()
    return { api, tools, atLoad, after }
  }

  for (const page of PAGES) {
    const a = await visit(present, page)
    const b = await visit(absent, page)
    assert.equal(a.api, 'object', page.path)
    assert.equal(b.api, 'undefined', page.path)
    // the tool script did run in the first, so the two loads differ in what it does
    assert.deepEqual(a.tools, page.tools, page.path)
    assert.deepEqual(a.atLoad, b.atLoad, `${page.path} at load`)
    assert.deepEqual(a.after, b.after, `${page.path} after the gestures`)
    assert.notDeepEqual(
      a.after.dom,
      a.atLoad.dom,
      `${page.path} did not change`,
    )
    if (page.call)
      assert.deepEqual(
        a.after.calls
          .filter(c => c.path === page.call!.path)
          .map(c => ({ path: c.path, body: c.body })),
        [page.call],
      )
  }
  assert.deepEqual(site.posts, [])
})
