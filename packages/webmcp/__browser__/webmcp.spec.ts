// CUJ 1 and 2: the plugin's tools on the sample application, listed and called in Chromium as an agent in the page would.
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import nodeTest, { type TestContext } from 'node:test'
import { findNodeAtLocation, getNodeValue, parseTree } from 'jsonc-parser'
import { edit } from '../../tools/__tests__/cuj/kit.ts'
import type { Page } from '../../tools/src/measure/browser.ts'
import {
  call,
  calling,
  chromium,
  go,
  names,
  openPage,
  parse,
  serveSite,
  signIn,
  sleep,
  snapshot,
  until,
} from './fixtures/site.ts'

/** Why the file is skipped: only a browser with no `document.modelContext`. A browser that does not start is a failure. */
async function noApi() {
  const server = createServer((_, res) =>
    res.setHeader('content-type', 'text/html').end('<!doctype html>'),
  )
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
  const b = await chromium()
  assert.ok(b.ok, JSON.stringify(b))
  try {
    const p = await b.browser.newPage()
    await p.unblock()
    const { port } = server.address() as AddressInfo
    assert.ok((await p.goto(`http://127.0.0.1:${port}/`, 10000)).ok)
    return (await p.evaluate<boolean>(`!!document.modelContext`))
      ? false
      : `${b.browser.version} has no document.modelContext`
  } finally {
    await b.browser.close()
    server.closeAllConnections()
    server.close()
  }
}
const skip = await noApi()
const test = (name: string, fn: (t: TestContext) => Promise<void>) =>
  nodeTest(name, { skip }, fn)

type Site = Awaited<ReturnType<typeof serveSite>>
const failed = (reason: string, field?: string) => ({
  ok: false,
  reason,
  ...(field === undefined ? {} : { field }),
})

/** `call`, and no result may carry what the backend sent: a row title or the key. */
async function run(p: Page, name: string, input: unknown = {}) {
  const result = await call(p, name, input)
  assert.doesNotMatch(JSON.stringify(result) ?? '', /item |t-1/, name)
  return result
}

const set = (selector: string, value: string) =>
  `{const f = document.querySelector('${selector}'); f.value = ${JSON.stringify(value)}; for (const e of ['input', 'change']) f.dispatchEvent(new Event(e, {bubbles: true}))}`
const click = (selector: string) =>
  `document.querySelector('${selector}').click()`
const attr = (selector: string, name: string) =>
  `document.querySelector('${selector}').getAttribute('${name}')`
const FOCUS = `document.activeElement.outerHTML`
const BARS = `[...document.querySelectorAll('[data-i=chart] > div')]`

const untilTrue = (p: Page, expression: string) =>
  until(() => p.evaluate<boolean>(expression), expression)

/** The ten seconds a call gives its answer never end here, so a `timeout` comes from what happened and not from that timer. The script takes `setTimeout` as it starts. */
const NO_TEN = `{const real = setTimeout; window.setTimeout = (f, ms, ...a) => ms === 1e4 ? 0 : real(f, ms, ...a)}`

/** Signed in, on `/items/`, once the list and the chart have both had their rows. */
async function items(p: Page, site: Site) {
  await signIn(p, site.origin)
  await go(p, site.origin + '/items/')
  await untilTrue(p, `${attr('ul[data-l]', 'data-s-live')} === 'ready'`)
  await p.evaluate(
    `document.querySelector('[data-i=chart]').scrollIntoView({block: 'center'})`,
  )
  await untilTrue(p, `${BARS}.length === 3`)
  await sleep(300)
}

/**
 * Does `act` on one load of a page and the visitor's `gesture` on another, each left to settle, and asserts that both changed
 * the page and left it equal, with equal backend calls. Returns the calls.
 */
async function sameAsVisitor(
  site: Site,
  p: Page,
  q: Page,
  act: () => Promise<void>,
  gesture: () => Promise<void>,
  settled: string,
) {
  const after = async (page: Page, does: () => Promise<void>) => {
    const before = await snapshot(page)
    const from = site.backend.calls.length
    await does()
    await untilTrue(page, settled)
    await sleep(300)
    const now = await snapshot(page)
    assert.notDeepEqual(now, before, 'the page did not change')
    return { now, calls: site.backend.calls.slice(from) }
  }
  const tool = await after(p, act)
  const visitor = await after(q, gesture)
  assert.deepEqual(tool.now, visitor.now)
  assert.deepEqual(tool.calls, visitor.calls)
  return tool.calls
}

test('CUJ 1: saveAccount saves as the visitor’s press does', async t => {
  const site = await serveSite(t)
  const p = await openPage(t, site.origin + '/account/')
  const q = await openPage(t, site.origin + '/account/')
  await sleep(300)
  const calls = await sameAsVisitor(
    site,
    p,
    q,
    async () =>
      assert.deepEqual(await run(p, 'saveAccount', { title: 'Hello' }), {
        state: 'ready',
      }),
    async () => {
      await q.evaluate(set('[data-key=title]', 'Hello'))
      await q.evaluate(click('[data-t=saveAccount] [type=submit]'))
    },
    `${attr('[data-t=saveAccount]', 'data-s-saved')} === 'on'`,
  )
  assert.deepEqual(calls, [{ path: '/save', body: { title: 'Hello', n: 3 } }])
})

test('CUJ 2: sendContact fills the form, leaves the focus where it is and waits for the visitor', async t => {
  const site = await serveSite(t)
  const p = await openPage(t, site.origin + '/about/')
  const q = await openPage(t, site.origin + '/about/')
  // a textarea holds every line break as LF, so `\r\n` is not "another value"
  const input = { email: 'a@b.test', message: 'one\r\ntwo' }
  const calls = await sameAsVisitor(
    site,
    p,
    q,
    async () =>
      assert.deepEqual(await run(p, 'sendContact', input), {
        pending: 'visitor',
      }),
    async () => {
      await q.evaluate(set('[name=email]', input.email))
      await q.evaluate(set('[name=message]', 'one\ntwo'))
    },
    `document.querySelector('[name=message]').value !== ''`,
  )
  assert.deepEqual(calls, [])
  assert.deepEqual(
    await p.evaluate(
      `[...document.querySelectorAll('[name=email], [name=message]')].map(f => f.value)`,
    ),
    ['a@b.test', 'one\ntwo'],
  )
  assert.equal(await p.evaluate(FOCUS), await q.evaluate(FOCUS))
  assert.deepEqual(site.posts, [])
})

test('sendContact with a bad email is invalid: the form that waits is checked, and posts nothing', async t => {
  const site = await serveSite(t)
  const p = await openPage(t, site.origin + '/about/')
  assert.deepEqual(
    await run(p, 'sendContact', { email: 'not-an-email', message: 'hi' }),
    failed('invalid', 'email'),
  )
  await sleep(500)
  assert.deepEqual(site.posts, [])
})

for (const [name, button, result, settled] of [
  [
    'toggleMenu',
    '[data-t=toggleMenu]',
    { state: 'on' },
    `${attr('[data-s-menu]', 'data-s-menu')} === 'on'`,
  ],
  [
    'sortItems',
    '[data-t=sortItems]',
    { state: 'desc' },
    `${attr('[data-s-order]', 'data-s-order')} === 'desc'`,
  ],
  [
    'openDetails',
    '[data-t=openDetails]',
    {},
    `document.querySelector('[popover]').matches(':popover-open')`,
  ],
] as const)
  test(`${name} does what the visitor’s press does`, async t => {
    const site = await serveSite(t)
    const p = await openPage(t, site.origin + '/items/')
    const q = await openPage(t, site.origin + '/items/')
    // not signed in: the list and the chart are refused, and each changes the page when its answer comes
    for (const page of [p, q])
      await untilTrue(
        page,
        `${attr('ul[data-l]', 'data-s-live')} === 'error' && document.querySelector('[data-i=chart]').style.minHeight === '0px'`,
      )
    const calls = await sameAsVisitor(
      site,
      p,
      q,
      async () => assert.deepEqual(await run(p, name), result),
      () => q.evaluate(click(button)),
      settled,
    )
    assert.deepEqual(calls, [])
  })

test('filterItems, signed in, reads as the visitor’s press does', async t => {
  const site = await serveSite(t)
  const p = await openPage(t, site.origin + '/')
  const q = await openPage(t, site.origin + '/')
  await items(p, site)
  await items(q, site)
  const form = '[data-t=filterItems]'
  const calls = await sameAsVisitor(
    site,
    p,
    q,
    async () =>
      assert.deepEqual(await run(p, 'filterItems', { q: 'a' }), {
        state: 'ready',
      }),
    async () => {
      await q.evaluate(set('[data-key=fq]', 'a'))
      await q.evaluate(click(`${form} button`))
    },
    `document.querySelector('[data-key=fq]').value === 'a' && ${attr(form, 'data-s-live')} === 'ready'`,
  )
  assert.deepEqual(calls, [{ path: '/items?q=a', auth: 'Bearer t-1' }])
})

// an act has no gesture of the visitor's to compare with
test('highlight returns the island’s reply', async t => {
  const site = await serveSite(t)
  const p = await openPage(t, site.origin + '/')
  await items(p, site)
  const bar = `${BARS}[0].style.background`
  const before = await p.evaluate<string>(bar)
  assert.deepEqual(await run(p, 'highlight', { row: 0 }), { found: true })
  assert.notEqual(await p.evaluate(bar), before)
  assert.deepEqual(
    await run(p, 'highlight', { row: '0' }),
    failed('invalid', 'row'),
  )
})

for (const [what, reason, title, before] of [
  ['a number for a text', 'invalid', 5, ''],
  // an input drops line breaks, so the form would send another value
  ['a line break in a text', 'invalid', 'a\nb', ''],
  [
    'the trap field filled',
    'not-started',
    'Hello',
    set('[data-t=saveAccount] [name=website]', 'x'),
  ],
  [
    // no resize: that would take the tool off the list
    'the form hidden',
    'not-ready',
    'Hello',
    `document.querySelector('[data-t=saveAccount]').style.display = 'none'`,
  ],
] as const)
  test(`saveAccount with ${what} is ${reason} and sends nothing`, async t => {
    const site = await serveSite(t)
    const p = await openPage(t, site.origin + '/account/')
    if (before) await p.evaluate(before)
    assert.deepEqual(
      await run(p, 'saveAccount', { title }),
      failed(reason, reason === 'invalid' ? 'title' : undefined),
    )
    await sleep(500)
    assert.deepEqual(
      site.backend.calls.filter(c => c.path === '/save'),
      [],
    )
  })

/** The sample with `sendContact` sending at once: its tool no longer waits for the visitor. */
const unconfirmed = (t: TestContext) =>
  serveSite(t, {
    prepare: dir =>
      edit(
        dir,
        'pages/about.json',
        ['root', 'children', 2, 'tool', 'confirm'],
        undefined,
      ),
  })

test('a static form without confirm posts once, as the visitor’s press does', async t => {
  const site = await unconfirmed(t)
  const p = await openPage(t, site.origin + '/about/')
  const q = await openPage(t, site.origin + '/about/')
  const input = { email: 'a@b.test', message: 'one\r\ntwo' }
  assert.equal(await run(p, 'sendContact', input), undefined)
  await until(() => site.posts.length, 'no post')
  await sleep(500)
  assert.equal(site.posts.length, 1)
  await q.evaluate(set('[name=email]', input.email))
  await q.evaluate(set('[name=message]', input.message))
  await q.evaluate(click('[data-t=sendContact] [type=submit]'))
  await until(() => site.posts.length > 1, 'no post from the press')
  await sleep(300)
  assert.deepEqual(await snapshot(p), await snapshot(q))
  assert.equal(site.posts.length, 2)
  assert.deepEqual(site.posts[0], site.posts[1])
  assert.equal(
    new URLSearchParams(site.posts[0]!.body).get('message'),
    'one\r\ntwo',
  )
})

for (const [what, email] of [
  ['a bad email', 'nope'],
  // the control strips the spaces, so the form would send another value
  ['spaces around the email', ' a@b.test '],
] as const)
  test(`a static form with ${what} is invalid and posts nothing`, async t => {
    const site = await unconfirmed(t)
    const p = await openPage(t, site.origin + '/about/')
    assert.deepEqual(
      await run(p, 'sendContact', { email, message: 'hi' }),
      failed('invalid', 'email'),
    )
    await sleep(500)
    assert.deepEqual(site.posts, [])
  })

test('sortItems is listed at desktop width and not at phone width, changing on resize', async t => {
  const site = await serveSite(t)
  const p = await openPage(t, site.origin + '/items/')
  const listed = async () => (await names(p)).includes('sortItems')
  assert.ok(await listed())
  await p.evaluate(`window.same = 1`)
  await p.setViewport(390, 900)
  await until(async () => !(await listed()), 'still listed at 390')
  assert.ok((await names(p)).includes('toggleMenu'))
  await p.setViewport(1280, 900)
  await until(listed, 'not listed again at 1280')
  assert.equal(await p.evaluate(`window.same`), 1, 'the page was reloaded')
})

test('the browser lists the hints', async t => {
  const site = await serveSite(t)
  const p = await openPage(t, site.origin + '/items/')
  // read-only, consequential, untrusted content
  const hints = () =>
    p.evaluate<Record<string, boolean[]>>(
      `document.modelContext.getTools().then(all => Object.fromEntries(all.map(t => [t.name, [!!t.annotations.readOnlyHint, !!t.annotations.consequentialHint, !!t.annotations.untrustedContentHint]])))`,
    )
  const onItems = await hints()
  assert.deepEqual(onItems.filterItems, [true, false, false])
  assert.deepEqual(onItems.highlight, [false, false, true])
  await go(p, site.origin + '/account/')
  assert.deepEqual((await hints()).saveAccount, [false, true, false])
})

test('signed out, filterItems answers error (Review Focus 4)', async t => {
  const site = await serveSite(t)
  const p = await openPage(t, site.origin + '/items/')
  assert.deepEqual(await run(p, 'filterItems', { q: 'a' }), { state: 'error' })
})

test('a resize while a call is in flight does not drop it (Review Focus 5)', async t => {
  // the filter form sends only `q`
  const site = await serveSite(t, { delay: { '/items?q=a': 1500 } })
  const p = await openPage(t, site.origin + '/')
  await items(p, site)
  await p.evaluate(
    `window.result = null; ${calling('filterItems', { q: 'a' })}.then(r => window.result = r, e => window.result = JSON.stringify(String(e))); 0`,
  )
  await until(
    () => site.backend.calls.some(c => c.path === '/items?q=a'),
    'no request',
  )
  await p.setViewport(390, 900)
  await until(
    async () => !(await names(p)).includes('sortItems'),
    'the tools were not registered again',
  )
  assert.equal(await p.evaluate(`window.result`), null, 'not in flight')
  await untilTrue(p, `window.result !== null`)
  assert.deepEqual(parse(await p.evaluate<string>(`window.result`)), {
    state: 'ready',
  })
})

test('a visitor’s press during a call makes it a timeout (the outcome is another request’s)', async t => {
  const site = await serveSite(t, { delay: { '/items?q=a': 1500 } })
  const p = await openPage(t, site.origin + '/', NO_TEN)
  await items(p, site)
  await p.evaluate(
    `window.result = null; ${calling('filterItems', { q: 'a' })}.then(r => window.result = r, e => window.result = JSON.stringify(String(e))); 0`,
  )
  await until(
    () => site.backend.calls.some(c => c.path === '/items?q=a'),
    'no request',
  )
  await p.evaluate(click('[data-t=filterItems] button'))
  await untilTrue(p, `window.result !== null`)
  assert.deepEqual(
    parse(await p.evaluate<string>(`window.result`)),
    failed('timeout'),
  )
  await untilTrue(
    p,
    `${attr('[data-t=filterItems]', 'data-s-live')} === 'ready'`,
  )
})

test('a tool inside a closed details is neither listed nor callable', async t => {
  const site = await serveSite(t, {
    prepare: dir =>
      // the toggle button, inside a details
      edit(dir, 'pages/items.json', ['root', 'children', 6, 'children', 0], {
        id: 'wrap',
        kind: 'details',
        props: { summary: 'More' },
        children: [
          {
            id: 'togglebtn',
            kind: 'button',
            props: { label: 'Menu' },
            tool: { name: 'toggleMenu', description: 'Open or close.' },
            on: [{ on: 'click', do: { toggle: 'menu' } }],
          },
        ],
      }),
  })
  const p = await openPage(t, site.origin + '/items/')
  const listed = async () => (await names(p)).includes('toggleMenu')
  const open = (on: boolean) =>
    p.evaluate(
      `document.querySelector('[data-t=toggleMenu]').closest('details').open = ${on}`,
    )
  assert.equal(await listed(), false, 'listed while closed')
  await open(true)
  await until(async () => (await listed()) === true, 'not listed once open')
  await open(false)
  await until(async () => (await listed()) === false, 'listed once closed')
  assert.equal(await p.evaluate(attr('[data-s-menu]', 'data-s-menu')), 'off')
})

test('a scheme button with a tool sets the scheme as the visitor’s press does, and returns it', async t => {
  const site = await serveSite(t, {
    prepare: dir =>
      // appended to the about page's top-level children, after the sample's own
      edit(dir, 'pages/about.json', ['root', 'children', 99], {
        id: 'darkbtn',
        kind: 'button',
        props: { label: 'Dark' },
        tool: { name: 'goDark', description: 'Make the site dark.' },
        on: [{ on: 'click', do: { scheme: 'dark' } }],
      }),
  })
  const p = await openPage(t, site.origin + '/about/')
  const scheme = `document.querySelector('.s-site').className.match(/s-scheme-\\w+/)[0]`
  assert.notEqual(await p.evaluate(scheme), 's-scheme-dark')
  await untilTrue(p, `!!document.querySelector('[data-t=goDark]')`)
  assert.deepEqual(await run(p, 'goDark'), { state: 'dark' })
  assert.equal(await p.evaluate(scheme), 's-scheme-dark')
  assert.equal(await p.evaluate(`localStorage.getItem('culm-scheme')`), 'dark')
})

test('a tool inside a popover is listed within 500 ms of showPopover() and unlisted within 500 ms of hidePopover()', async t => {
  const site = await serveSite(t, {
    prepare: dir =>
      // the popover's text becomes a tool's button
      edit(
        dir,
        'pages/items.json',
        ['root', 'children', 6, 'children', 3, 'children', 0],
        {
          id: 'popbtn',
          kind: 'button',
          props: { label: 'Inside' },
          tool: {
            name: 'insidePopover',
            description: 'Press inside the popover.',
          },
          on: [{ on: 'click', do: { toggle: 'menu' } }],
        },
      ),
  })
  const p = await openPage(t, site.origin + '/items/')
  const listed = async () => (await names(p)).includes('insidePopover')
  // by the page's own clock: its timers keep their order however busy the computer is
  const pop = (m: string) =>
    p.evaluate<boolean>(
      `(async () => { document.querySelector('[popover]').${m}(); await new Promise(r => setTimeout(r, 500)); return (await document.modelContext.getTools()).some(t => t.name === 'insidePopover') })()`,
    )
  assert.equal(await listed(), false, 'listed while closed')
  assert.equal(await pop('showPopover'), true, 'not listed once open')
  assert.equal(await pop('hidePopover'), false, 'listed once closed')
})

test('a modal dialog hides the tools behind it', async t => {
  const site = await serveSite(t, {
    prepare: dir =>
      edit(dir, 'pages/items.json', ['root', 'children', 6, 'children', 99], {
        id: 'sheet',
        kind: 'column',
        props: { layer: 'dialog' },
        children: [
          {
            id: 'sheetbtn',
            kind: 'button',
            props: { label: 'Inside' },
            tool: { name: 'insideDialog', description: 'Press inside.' },
            on: [{ on: 'click', do: { toggle: 'menu' } }],
          },
          {
            id: 'sheethead',
            kind: 'text',
            props: { level: 'h2', runs: [{ text: 'Dialog' }] },
          },
        ],
      }),
  })
  const p = await openPage(t, site.origin + '/items/')
  const dialog = (m: string) =>
    p.evaluate(`document.querySelector('dialog').${m}()`)
  const behind = await names(p)
  assert.ok(behind.length > 1, 'the page has tools')
  assert.ok(!behind.includes('insideDialog'), 'listed while closed')
  await dialog('showModal')
  await until(
    async () => (await names(p)).join() === 'insideDialog',
    'the tools behind the modal are still listed',
  )
  await dialog('close')
  await until(
    async () => (await names(p)).join() === behind.join(),
    'the tools are not back once it closed',
  )
})

test('removing an open modal dialog restores the page tools', async t => {
  const site = await serveSite(t, {
    prepare: dir =>
      edit(dir, 'pages/items.json', ['root', 'children', 6, 'children', 99], {
        id: 'sheet',
        kind: 'column',
        props: { layer: 'dialog' },
        children: [
          {
            id: 'sheetbtn',
            kind: 'button',
            props: { label: 'Inside' },
            tool: { name: 'insideDialog', description: 'Press inside.' },
            on: [{ on: 'click', do: { toggle: 'menu' } }],
          },
          {
            id: 'sheethead',
            kind: 'text',
            props: { level: 'h2', runs: [{ text: 'Dialog' }] },
          },
        ],
      }),
  })
  const p = await openPage(t, site.origin + '/items/')
  const behind = await names(p)
  await p.evaluate(`document.querySelector('dialog').showModal()`)
  await until(
    async () => (await names(p)).join() === 'insideDialog',
    'the tools behind the modal are still listed',
  )
  await p.evaluate(`document.querySelector('dialog').remove()`)
  await until(
    async () => (await names(p)).join() === behind.join(),
    'the tools are not back once the modal was removed',
  )
})

/** A dialog `outer` with a tool, and a dialog `inner` inside it with another. */
const stacked = (dir: string) =>
  edit(dir, 'pages/items.json', ['root', 'children', 6, 'children', 99], {
    id: 'outer',
    kind: 'column',
    props: { layer: 'dialog' },
    children: [
      {
        id: 'outerbtn',
        kind: 'button',
        props: { label: 'Outer' },
        tool: { name: 'inOuter', description: 'Press in the outer dialog.' },
        on: [{ on: 'click', do: { toggle: 'menu' } }],
      },
      {
        id: 'outerhead',
        kind: 'text',
        props: { level: 'h2', runs: [{ text: 'Dialog' }] },
      },
      {
        id: 'inner',
        kind: 'column',
        props: { layer: 'dialog' },
        children: [
          {
            id: 'innerbtn',
            kind: 'button',
            props: { label: 'Inner' },
            tool: {
              name: 'inInner',
              description: 'Press in the inner dialog.',
            },
            on: [{ on: 'click', do: { toggle: 'menu' } }],
          },
          {
            id: 'innerhead',
            kind: 'text',
            props: { level: 'h2', runs: [{ text: 'Dialog' }] },
          },
        ],
      },
    ],
  })

test('a modal opened from a modal hides the one behind it', async t => {
  const site = await serveSite(t, { prepare: stacked })
  const p = await openPage(t, site.origin + '/items/')
  const listed = async () => (await names(p)).join()
  await p.evaluate(
    `document.querySelector('[data-t=inOuter]').closest('dialog').showModal()`,
  )
  await until(async () => (await listed()) === 'inOuter', 'outer modal')
  await p.evaluate(
    `document.querySelector('[data-t=inInner]').closest('dialog').showModal()`,
  )
  await until(async () => (await listed()) === 'inInner', 'inner modal')
  await p.evaluate(
    `document.querySelector('[data-t=inInner]').closest('dialog').close()`,
  )
  await until(async () => (await listed()) === 'inOuter', 'inner closed')
})

test('a dialog opened with show() leaves the page behind it listed', async t => {
  const site = await serveSite(t, { prepare: stacked })
  const p = await openPage(t, site.origin + '/items/')
  const behind = await names(p)
  await p.evaluate(
    `document.querySelector('[data-t=inOuter]').closest('dialog').show()`,
  )
  await until(
    async () =>
      (await names(p)).sort().join() === [...behind, 'inOuter'].sort().join(),
    'the page behind a non-modal dialog is not listed with its tool',
  )
})

test('a tool inside an inert subtree is not listed', async t => {
  const site = await serveSite(t, {})
  const p = await openPage(t, site.origin + '/items/')
  const before = await names(p)
  const first = before[0]!
  const inert = (on: boolean) =>
    p.evaluate(
      `document.querySelector('[data-t~="${first}"], [data-tf~="${first}"]').parentElement.toggleAttribute('inert', ${on})`,
    )
  await inert(true)
  await until(
    async () => !(await names(p)).includes(first),
    'listed while inert',
  )
  await inert(false)
  await until(
    async () => (await names(p)).includes(first),
    'not back once not inert',
  )
})

/** A second list on the items source, which the tool `readItems` reads, and the button that loads it. */
const reading =
  (tool: object = {}, live: object = {}) =>
  (dir: string) =>
    // a second list on the items source, and the button that loads it
    edit(dir, 'pages/items.json', ['root', 'children', 99], {
      id: 'readwrap',
      kind: 'column',
      children: [
        {
          id: 'readlist',
          kind: 'list',
          repeat: { source: 'feed' },
          live: { source: 'items', load: 'trigger', rows: 'rows', ...live },
          tool: {
            name: 'readItems',
            description: 'Read the items.',
            returns: 'text',
            ...tool,
          },
          children: [
            {
              id: 'readrow',
              kind: 'column',
              children: [
                {
                  id: 'readtitle',
                  kind: 'text',
                  props: {
                    level: 'p',
                    runs: [
                      { text: '', bind: { from: 'item', field: 'title' } },
                    ],
                  },
                },
              ],
            },
          ],
        },
        {
          id: 'readbtn',
          kind: 'button',
          props: { label: 'Read' },
          on: [{ on: 'click', do: { load: 'readlist' } }],
        },
      ],
    })

test('a read tool asks questions of its own: checked as a field is, sent once, and the visitor’s press as before', async t => {
  const site = await serveSite(t, {
    prepare: reading(
      {
        fields: [
          { key: 'day', input: 'date', label: 'Day', min: '2026-05-01' },
          { key: 'page', input: 'number', label: 'Page', min: 1 },
          {
            key: 'room',
            input: 'select',
            label: 'Room',
            options: [{ value: 'bar', label: 'Bar' }],
          },
          { key: 'late', input: 'switch', label: 'Late' },
        ],
      },
      { send: { page: { text: 0 } } },
    ),
  })
  const p = await openPage(t, site.origin + '/')
  await items(p, site)
  const from = site.backend.calls.length
  const asked = () => site.backend.calls.slice(from).map(c => c.path)
  for (const [field, bad] of [
    ['day', { day: 'soon' }],
    ['day', { day: '2026-04-30' }],
    ['page', { page: 0 }],
    ['page', { page: 1.5 }],
    ['page', { page: '4' }],
    ['room', { room: 'attic' }],
    ['late', { late: 'yes' }],
    ['other', { other: 1 }],
  ] as const)
    assert.deepEqual(
      await call(p, 'readItems', bad),
      { ok: false, reason: 'invalid', field },
      JSON.stringify(bad),
    )
  assert.deepEqual(asked(), [])
  const got = (await call(p, 'readItems', {
    day: '2026-05-02',
    page: 4,
    room: 'bar',
    late: true,
  })) as { state: string; text: string }
  assert.equal(got.state, 'ready')
  assert.match(got.text, /\/4\/0/)
  await p.evaluate(
    `[...document.querySelectorAll('button')].find(b => b.textContent === 'Read').click()`,
  )
  await until(() => asked().length === 2, 'the press sent nothing')
  const [first, second] = asked().map(a =>
    Object.fromEntries(new URL(a, 'http://x').searchParams),
  )
  assert.deepEqual(first, {
    page: '4',
    day: '2026-05-02',
    room: 'bar',
    late: 'true',
  })
  assert.deepEqual(second, { page: '0' })
})

test('a press right after a refused call sends no words the visitor has yet to see', async t => {
  const site = await serveSite(t, { prepare: far })
  const p = await openPage(t, site.origin + '/account/')
  assert.deepEqual(await call(p, 'book', { password: 'R', guests: 2 }), {
    pending: 'visitor',
    unseen: ['guests'],
  })
  await p.evaluate(
    `document.querySelector('[data-key=password]').style.opacity = 0`,
  )
  assert.deepEqual(
    parse(
      await p.evaluate<string>(
        `${calling('book', { password: 'S' })}.then(r => (${FAR}, r))`,
      ),
    ),
    failed('invalid', 'password'),
  )
  await sleep(300)
  assert.deepEqual(saves(site), [])
})

test('two calls at once: each question goes out with the call that asked it, or with none', async t => {
  const site = await serveSite(t, {
    prepare: async dir => {
      const file = join(dir, 'pages/items.json')
      const text = await readFile(file, 'utf8')
      const after = text.replace(
        '"name": "filterItems",',
        '"name": "filterItems", "fields": [{ "key": "page", "input": "number", "label": "Page" }, { "key": "note", "label": "Note" }],',
      )
      assert.notEqual(after, text)
      await writeFile(file, after)
    },
  })
  // both in one task, as a page that calls its own tools may
  const p = await openPage(
    t,
    site.origin + '/',
    `{ const on = ModelContext.prototype, add = on.registerTool; window.run = {}; on.registerTool = function (tool, ...a) { run[tool.name] = tool.execute; return add.call(this, tool, ...a) } }`,
  )
  await items(p, site)
  const from = site.backend.calls.length
  assert.deepEqual(
    await call(p, 'filterItems', { q: 'a', note: 'x'.repeat(1001) }),
    failed('invalid', 'note'),
  )
  const got = await p.evaluate<unknown[]>(
    `Promise.all([1, 2].map(page => run.filterItems({ q: 'a', page })))`,
  )
  assert.deepEqual(got, [{ state: 'ready' }, failed('busy')])
  assert.deepEqual(
    site.backend.calls
      .slice(from)
      .map(c => new URL(c.path, 'http://x').searchParams.get('page')),
    ['1'],
  )
  // a refused call takes back its own questions only, wherever it stands among the others
  const send = () =>
    p.evaluate(
      `JSON.stringify(document.querySelector('[data-t~=filterItems]')._c.send)`,
    )
  const own = await send()
  const bad = { q: 5, page: 7 }
  const good = { q: 'b', page: 2 }
  const no = failed('invalid', 'q')
  const ready = { state: 'ready' }
  for (const [calls, answers] of [
    [
      [bad, good],
      [no, ready],
    ],
    [
      [bad, bad, good],
      [no, no, ready],
    ],
    [
      [bad, good, bad],
      [no, ready, failed('busy')],
    ],
    [
      [good, bad],
      [ready, failed('busy')],
    ],
    [
      [bad, bad, bad],
      [no, no, no],
    ],
  ] as [object[], object[]][]) {
    const said = JSON.stringify(calls)
    const from = site.backend.calls.length
    assert.deepEqual(
      await p.evaluate(
        `Promise.all(${said}.map(input => run.filterItems(input)))`,
      ),
      answers,
      said,
    )
    await sleep(50)
    assert.deepEqual(
      site.backend.calls
        .slice(from)
        .map(c => new URL(c.path, 'http://x').searchParams.get('page')),
      calls.includes(good) ? ['2'] : [],
      said,
    )
    assert.equal(await send(), own, said)
  }
})

test('a read tool with returns: "text" answers the visible text of its list', async t => {
  const site = await serveSite(t, { prepare: reading() })
  const p = await openPage(t, site.origin + '/')
  await items(p, site)
  // not `run`: this result is meant to carry the rows
  const result = (await call(p, 'readItems')) as {
    state: string
    text: string
  }
  assert.equal(result.state, 'ready')
  const first = await p.evaluate<string>(
    `document.querySelector('[data-t=readItems]').firstElementChild.innerText`,
  )
  assert.match(first, /^item /)
  assert.ok(result.text.includes(first), result.text)
  assert.deepEqual(await run(p, 'filterItems', { q: 'a' }), { state: 'ready' })
})

test('a read tool with returns: "text" never ends on half a character', async t => {
  const site = await serveSite(t, {
    prepare: dir =>
      edit(dir, 'pages/items.json', ['root', 'children', 99], {
        id: 'cutwrap',
        kind: 'column',
        children: [
          {
            id: 'cutlist',
            kind: 'list',
            repeat: { source: 'feed' },
            live: { source: 'items', load: 'trigger', rows: 'rows' },
            tool: { name: 'readCut', description: 'Read.', returns: 'text' },
            children: [
              {
                id: 'cutrow',
                kind: 'column',
                children: [
                  {
                    id: 'cuttext',
                    kind: 'text',
                    // the 4,000th code unit is the first half of a surrogate pair
                    props: {
                      level: 'p',
                      runs: [{ text: 'a'.repeat(3999) + '🧪' }],
                    },
                  },
                ],
              },
            ],
          },
          {
            id: 'cutbtn',
            kind: 'button',
            props: { label: 'Read' },
            on: [{ on: 'click', do: { load: 'cutlist' } }],
          },
        ],
      }),
  })
  const p = await openPage(t, site.origin + '/')
  await items(p, site)
  const { text } = (await call(p, 'readCut')) as { text: string }
  assert.ok(text.startsWith('a'.repeat(3999)), text.slice(-8))
  assert.doesNotMatch(text, /[\uD800-\uDBFF]$/)
})

/** A list of five rows, two at a time, and the `more` button that pages it, a tool. */
const paged = async (dir: string) => {
  await writeFile(
    join(dir, 'data/pg.json'),
    JSON.stringify({
      fields: { title: 'text' },
      rows: ['One', 'Two', 'Three', 'Four', 'Five'].map(title => ({ title })),
    }),
  )
  await edit(dir, 'pages/items.json', ['root', 'children', 99], {
    id: 'pgwrap',
    kind: 'column',
    children: [
      {
        id: 'pgrows',
        kind: 'list',
        props: { chunk: 2 },
        repeat: { source: 'pg' },
        children: [
          {
            id: 'pgrow',
            kind: 'column',
            children: [
              {
                id: 'pgtitle',
                kind: 'text',
                props: {
                  level: 'p',
                  runs: [{ text: '', bind: { from: 'item', field: 'title' } }],
                },
              },
            ],
          },
        ],
      },
      {
        id: 'pgmore',
        kind: 'button',
        props: { label: 'More', busy: 'Loading' },
        tool: { name: 'moreRows', description: 'Show more rows.' },
        on: [{ on: 'click', do: { more: 'pgrows' } }],
      },
    ],
  })
}
const SHOWN = `[...document.getElementById('w-pgrows').children].filter(r => !r.hidden).length`

test('a more tool returns once its rows show', async t => {
  const site = await serveSite(t, { prepare: paged })
  const p = await openPage(t, site.origin + '/items/')
  assert.equal(await p.evaluate<number>(SHOWN), 2)
  assert.deepEqual(await call(p, 'moreRows'), { shown: 4, total: 5 })
  assert.equal(await p.evaluate<number>(SHOWN), 4)
})

test('a filter, a sort and a turn tool answer with how many rows show', async t => {
  const button = (id: string, does: object) => ({
    id,
    kind: 'button',
    props: { label: id },
    tool: { name: id, description: 'Presses it.' },
    on: [{ on: 'click', do: does }],
  })
  const row = (id: string) => ({
    id,
    kind: 'column',
    children: [
      {
        id: `${id}t`,
        kind: 'text',
        props: {
          level: 'p',
          runs: [{ text: '', bind: { from: 'item', field: 'title' } }],
        },
      },
    ],
  })
  const site = await serveSite(t, {
    prepare: async dir => {
      await paged(dir)
      for (const node of [
        {
          id: 'plain',
          kind: 'list',
          repeat: { source: 'pg' },
          children: [row('plainrow')],
        },
        button('onlytwo', { filter: 'plain', field: 'title', is: 'Two' }),
        button('allrows', { filter: 'plain', field: 'title' }),
        button('bytitle', { sort: 'plain', field: 'title', dir: 'asc' }),
        button('turnpage', { turn: 'pgrows', by: 1 }),
        button('along', { turn: 'plain', by: 1 }),
      ])
        await edit(dir, 'pages/items.json', ['root', 'children', 99], node)
    },
  })
  const p = await openPage(t, site.origin + '/items/')
  const titles = () =>
    p.evaluate<string>(
      `[...document.getElementById('w-plain').children].filter(r => !r.hidden).map(r => r.textContent).join()`,
    )
  assert.deepEqual(await call(p, 'onlytwo'), { shown: 1, total: 5 })
  assert.equal(await titles(), 'Two')
  assert.deepEqual(await call(p, 'allrows'), { shown: 5, total: 5 })
  assert.deepEqual(await call(p, 'bytitle'), { shown: 5, total: 5 })
  assert.equal(await titles(), 'Five,Four,One,Three,Two')
  // a strip that scrolls answers when it stands still: two steps from the start to the end of it
  await p.evaluate(
    `{const s = document.getElementById('w-plain'); s.style.cssText = 'display:flex;flex-flow:row nowrap;width:300px;overflow:auto;gap:0'; for (const r of s.children) r.style.cssText = 'flex:none;width:100px'}`,
  )
  await until(
    async () => (await names(p)).includes('along'),
    'not listed once the strip can move',
  )
  const at = `document.getElementById('w-plain').scrollLeft`
  assert.deepEqual(await call(p, 'along'), { shown: 5, total: 5, end: false })
  assert.equal(await p.evaluate(at), 100)
  assert.deepEqual(await call(p, 'along'), { shown: 5, total: 5, end: true })
  assert.equal(await p.evaluate(at), 200)
  // a window of two rows goes round, so it has no end
  assert.deepEqual(await call(p, 'turnpage'), {
    shown: 2,
    total: 5,
    end: false,
  })
})

test('an exhausted more tool is unregistered', async t => {
  const site = await serveSite(t, { prepare: paged })
  const p = await openPage(t, site.origin + '/items/')
  await call(p, 'moreRows')
  assert.ok((await names(p)).includes('moreRows'))
  await call(p, 'moreRows')
  assert.equal(await p.evaluate<number>(SHOWN), 5)
  await until(
    async () => !(await names(p)).includes('moreRows'),
    'listed once exhausted',
  )
})

test('a call on a busy button says so', async t => {
  const site = await serveSite(t, { prepare: paged })
  const p = await openPage(t, site.origin + '/items/')
  await p.evaluate(`document.querySelector('[data-t=moreRows]').click()`)
  assert.deepEqual(await call(p, 'moreRows'), failed('busy'))
})

/** A booking form on the account page: every kind of choice, a number with no step, and the reply shown in the form. */
const booking =
  (
    form: Record<string, unknown> = {},
    source = 'save',
    ok: Record<string, unknown> = {},
  ) =>
  async (dir: string) => {
    const words = (id: string, value: string) => ({
      id,
      kind: 'text',
      props: {
        level: 'p',
        runs: [{ text: '', bind: { from: 'value', field: value } }],
      },
    })
    for (const name of ['ref', 'why'])
      await edit(dir, 'site.json', ['values', 99], {
        name,
        type: 'text',
        initial: '-',
        keep: 'view',
      })
    const field = (key: string, props: Record<string, unknown>) => ({
      id: `bk${key}`,
      kind: 'field',
      props: { key, label: key, ...props },
    })
    const rooms = [
      { value: 'bar', label: 'The bar' },
      { value: 'hall', label: 'The hall' },
    ]
    await edit(dir, 'pages/account.json', ['root', 'children', 99], {
      id: 'bookform',
      kind: 'form',
      tool: { name: 'book', description: 'Books.', returns: 'text' },
      live: {
        source,
        load: 'submit',
        send: Object.fromEntries(
          ['password', 'ok', 'news', 'room', 'table', 'guests'].map(k => [
            k,
            { field: k },
          ]),
        ),
        then: [{ store: 'ref', field: 'password' }],
        else: [{ store: 'why', field: 'error' }],
      },
      children: [
        field('password', { label: 'Code', name: 'subject' }),
        field('ok', { input: 'checkbox', ...ok }),
        field('news', { input: 'switch', checked: true }),
        field('room', { input: 'radio', options: rooms }),
        field('table', { input: 'select', options: rooms }),
        field('guests', { input: 'number', min: 1, max: 32 }),
        words('bkref', 'ref'),
        words('bkwhy', 'why'),
        { id: 'bkgo', kind: 'button', props: { label: 'Book' } },
      ],
      ...form,
    })
  }
const saves = (site: Site) =>
  site.backend.calls.filter(c => c.path === '/save').map(c => c.body)

test('a form’s tool ticks, switches and chooses as a visitor does, and returns the words the reply shows', async t => {
  const site = await serveSite(t, { prepare: booking() })
  const p = await openPage(t, site.origin + '/account/')
  const got = (await call(p, 'book', {
    password: 'R-42',
    ok: true,
    news: false,
    room: 'hall',
    table: 'bar',
    guests: 16,
  })) as { state: string; text: string; truncated: boolean }
  assert.equal(got.state, 'ready')
  assert.match(got.text, /R-42/)
  // the spam trap is laid out off the screen
  assert.doesNotMatch(got.text, /Leave this empty/)
  assert.equal(got.truncated, false)
  assert.deepEqual(saves(site), [
    {
      password: 'R-42',
      ok: true,
      news: false,
      room: 'hall',
      table: 'bar',
      guests: 16,
    },
  ])
  assert.deepEqual(
    await p.evaluate(
      `[...document.querySelectorAll('[data-t=book] :checked')].map(c => c.dataset.key || c.value)`,
    ),
    ['ok', 'room', 'bar'],
  )
})

test('a form’s tool returns the words of a refusal', async t => {
  const site = await serveSite(t, { prepare: booking({}, 'login') })
  const p = await openPage(t, site.origin + '/account/')
  const got = (await call(p, 'book', { password: 'bad', ok: true })) as {
    state: string
    text: string
  }
  assert.equal(got.state, 'error')
  assert.match(got.text, /\bno\b/)
})

test('a refused call names the parameter, also when only the browser’s own check refuses it, and sends nothing', async t => {
  const site = await serveSite(t, { prepare: booking() })
  const p = await openPage(t, site.origin + '/account/')
  for (const [input, field] of [
    [{ ok: true, guests: 16.5 }, 'guests'],
    [{ ok: true, guests: 40 }, 'guests'],
    [{ ok: true, room: 'roof' }, 'room'],
    [{ ok: 'yes' }, 'ok'],
    [{ ok: true, party: 2 }, 'party'],
  ] as const)
    assert.deepEqual(
      await call(p, 'book', input),
      failed('invalid', field),
      JSON.stringify(input),
    )
  assert.deepEqual(saves(site), [])
})

test('a form that waits leaves a required tick to the visitor, whose press then sends it', async t => {
  const site = await serveSite(t, {
    prepare: booking(
      { tool: { name: 'book', description: 'Books.', confirm: 'visitor' } },
      'save',
      { required: true },
    ),
  })
  const p = await openPage(t, site.origin + '/account/')
  assert.deepEqual(await call(p, 'book', { ok: true }), failed('invalid', 'ok'))
  assert.deepEqual(await call(p, 'book', { password: 'R-1', room: 'bar' }), {
    pending: 'visitor',
  })
  const press = click('[data-t=book] [type=submit]')
  await p.evaluate(press)
  await sleep(300)
  assert.deepEqual(saves(site), [], 'sent with no tick')
  await p.evaluate(click('[data-t=book] [data-key=ok]'))
  await p.evaluate(press)
  await until(() => saves(site).length, 'the visitor’s press sent nothing')
})

test('a refused call leaves the form as the visitor had it, so the next call sends none of it', async t => {
  const site = await serveSite(t, { prepare: booking() })
  const p = await openPage(t, site.origin + '/account/')
  const form = () =>
    p.evaluate(
      `[...document.querySelectorAll('[data-t=book] [data-key]')].map(c => [c.dataset.key, c.value, c.checked])`,
    )
  await p.evaluate(click('[data-t=book] [value=bar]'))
  const before = await form()
  for (const [input, field] of [
    // only the browser's own check refuses the half guest, once the rest is filled
    [
      { password: 'x', ok: true, news: false, room: 'hall', guests: 1.5 },
      'guests',
    ],
    [{ password: 'a'.repeat(201), ok: true }, 'password'],
  ] as const) {
    assert.deepEqual(await call(p, 'book', input), failed('invalid', field))
    assert.deepEqual(await form(), before)
  }
  await call(p, 'book', { guests: 2 })
  const [sent] = saves(site) as Record<string, unknown>[]
  assert.equal(sent!.ok, false)
  assert.equal(sent!.password || '', '')
  assert.equal(sent!.room, 'bar')
})

/** The booking form that waits, its `children` changed and each of `binds` following a site value of its own, `v<key>`. */
const followingForm =
  (
    form: Record<string, unknown>,
    binds: Record<string, string | boolean>,
    prepare = booking({
      tool: { name: 'book', description: 'Books.', confirm: 'visitor' },
      required: false,
      ...form,
    }),
  ) =>
  async (dir: string) => {
    await prepare(dir)
    for (const [key, initial] of Object.entries(binds))
      await edit(dir, 'site.json', ['values', 99], {
        name: `v${key}`,
        type: typeof initial === 'boolean' ? 'boolean' : 'text',
        initial,
        keep: 'view',
      })
    const file = 'pages/account.json'
    const tree = parseTree(await readFile(join(dir, file), 'utf8'))!
    const kids = findNodeAtLocation(tree, ['root', 'children'])!.children!
    const n = kids.findIndex(c => getNodeValue(c).id === 'bookform')
    const book = getNodeValue(kids[n]!)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- parsed JSON
    const bind = (nodes: any[]) => {
      for (const c of nodes) {
        const key = c.kind === 'field' && c.props.key
        if (key && Object.hasOwn(binds, key))
          c.bind = {
            [typeof binds[key] === 'boolean' ? 'checked' : 'value']: {
              from: 'value',
              field: `v${key}`,
            },
          }
        bind(c.children ?? [])
      }
    }
    bind(book.children)
    for (const key of Object.keys(binds))
      book.children.unshift({
        id: `told${key}`,
        kind: 'text',
        props: {
          level: 'p',
          runs: [{ text: '', bind: { from: 'value', field: `v${key}` } }],
        },
      })
    await edit(dir, file, ['root', 'children', n], book)
  }
const put = (p: Page, name: string, value: unknown) =>
  p.evaluate(`__culm.set('v${name}', ${JSON.stringify(value)}); 0`)

test('a refused call leaves a field that follows a site value following it, and what the visitor changed stays theirs', async t => {
  const site = await serveSite(t, {
    prepare: followingForm(
      {},
      { password: 'one', ok: false, room: 'bar', table: 'bar' },
    ),
  })
  const p = await openPage(t, site.origin + '/account/')
  const form = () =>
    p.evaluate(
      `Object.fromEntries([...document.querySelectorAll('[data-t=book] [data-key]')].filter(c => c.type != 'radio' || c.checked).map(c => [c.dataset.key, c.type == 'checkbox' ? c.checked : c.value]))`,
    )
  const start = { password: 'one', ok: false, room: 'bar', table: 'bar' }
  const is = async (want: object, what: string) =>
    assert.deepEqual(await form(), { news: true, guests: '', ...want }, what)
  await is(start, 'at the start')
  // one field is given what it holds, which changes nothing in it
  for (const input of [
    { password: 'agent', ok: true, room: 'hall', table: 'hall' },
    { password: 'one', room: 'bar' },
  ]) {
    assert.deepEqual(
      await call(p, 'book', { ...input, guests: 1.5 }),
      failed('invalid', 'guests'),
    )
    await is(start, 'after the refusal')
  }
  for (const [name, value] of Object.entries({
    password: 'two',
    ok: true,
    room: 'hall',
    table: 'hall',
  }))
    await put(p, name, value)
  await sleep(100)
  await is(
    { password: 'two', ok: true, room: 'hall', table: 'hall' },
    'it follows no more',
  )
  // the entry the page comes back to names none of them as the visitor's
  assert.deepEqual(await p.evaluate(`history.state.f`), [])
  // words the visitor typed
  await p.evaluate(set('[data-t=book] [data-key=password]', 'mine'))
  assert.deepEqual(
    await call(p, 'book', { password: 'agent', guests: 1.5 }),
    failed('invalid', 'guests'),
  )
  await put(p, 'password', 'three')
  await sleep(100)
  await is(
    { password: 'mine', ok: true, room: 'hall', table: 'hall' },
    'the visitor’s words are gone',
  )
  // words a call left there are the agent's, until the form is reset
  assert.equal(
    (
      (await call(p, 'book', { table: 'bar', guests: 2 })) as {
        pending: string
      }
    ).pending,
    'visitor',
  )
  await put(p, 'table', 'bar')
  await put(p, 'table', 'hall')
  await sleep(100)
  await is(
    { password: 'mine', ok: true, room: 'hall', table: 'bar', guests: '2' },
    'the words of the call are gone',
  )
})

test('a field in a hidden step goes on following its site value after a refused call, and the press sends the value that shows', async t => {
  const site = await serveSite(t, {
    prepare: followingForm({}, { password: 'one', table: '' }, inSteps),
  })
  const p = await openPage(t, site.origin + '/account/')
  assert.deepEqual(
    await call(p, 'book', { password: 'agent', table: 'bar', guests: 1.5 }),
    failed('invalid', 'guests'),
  )
  await put(p, 'password', 'two')
  await put(p, 'table', 'bar')
  await sleep(100)
  // the refusal opened the step of the wrong field, as a visitor's press does
  assert.equal(
    ((await call(p, 'book', { guests: 2 })) as { pending: string }).pending,
    'visitor',
  )
  await p.evaluate(send)
  await until(() => saves(site).length, 'the press sent nothing')
  assert.deepEqual(saves(site), [{ password: 'two', table: 'bar', guests: 2 }])
})

test('what the visitor changes while a call waits to be refused stays, and the rest is put back', async t => {
  const site = await serveSite(t, {
    prepare: followingForm({}, { password: 'one', table: 'bar' }),
  })
  const p = await openPage(t, site.origin + '/account/')
  const one = (key: string) => `[data-t=book] [data-key=${key}]`
  await p.evaluate(
    `document.querySelector('${one('guests')}').style.opacity = 0`,
  )
  const now = () =>
    p.evaluate(
      `[...document.querySelectorAll('[data-t=book] [data-key]')].map(c => /kb|di/.test(c.type) ? c.checked : c.value)`,
    )
  const [before] = [(await now()) as unknown[]]
  assert.deepEqual(before, ['one', false, true, false, false, 'bar', ''])
  const got = call(p, 'book', {
    password: 'agent',
    ok: true,
    news: false,
    room: 'bar',
    table: 'hall',
    guests: 2,
  })
  await untilTrue(p, `document.querySelector('${one('guests')}').value === '2'`)
  await p.evaluate(set(one('password'), 'mine'))
  await p.evaluate(click(`${one('room')}[value=hall]`))
  await p.evaluate(click(one('news')))
  assert.deepEqual(await got, failed('invalid', 'guests'))
  // the text, the other room and the switch are the visitor's; the tick, the table and the guests were the call's
  const after = ['mine', false, true, false, true, 'bar', '']
  assert.deepEqual(await now(), after)
  // their field follows no more, the one put back does
  await put(p, 'password', 'two')
  await put(p, 'table', 'hall')
  await sleep(100)
  assert.deepEqual(await now(), after.with(5, 'hall'))
})

test('a refused call that changed no mark leaves the history entry alone', async t => {
  const site = await serveSite(t, {
    prepare: followingForm({}, { password: 'one' }),
  })
  const p = await openPage(t, site.origin + '/account/')
  await p.evaluate(
    `document.querySelector('[data-key=guests]').disabled = true`,
  )
  assert.deepEqual(
    await call(p, 'book', { guests: 2 }),
    failed('invalid', 'guests'),
  )
  assert.equal(await p.evaluate(`history.state?.f ?? null`), null)
})

test('a refused call leaves the choices made in advance to a question it opened', async t => {
  const rooms = [
    { value: 'bar', label: 'The bar' },
    { value: 'hall', label: 'The hall' },
  ]
  const field = (key: string, props: Record<string, unknown>) => ({
    id: `bk${key}`,
    kind: 'field',
    required: false,
    props: { key, label: key, required: false, ...props },
  })
  const site = await serveSite(t, {
    prepare: booking({
      state: [
        { name: 'more', values: 'on-off', initial: 'off', follows: 'bkok' },
      ],
      children: [
        field('password', { input: 'email' }),
        field('ok', { input: 'checkbox' }),
        {
          id: 'bkmore',
          kind: 'column',
          style: {
            when: [{ state: 'more', is: 'off', decl: { hidden: true } }],
          },
          children: [
            field('news', { input: 'switch', checked: true }),
            field('room', { input: 'radio', options: rooms, value: 'hall' }),
            field('table', { input: 'select', options: rooms, value: 'hall' }),
            field('guests', { input: 'number', value: '5' }),
          ],
        },
        { id: 'bkgo', kind: 'button', props: { label: 'Book' } },
      ],
    }),
  })
  const p = await openPage(t, site.origin + '/account/')
  assert.deepEqual(
    await call(p, 'book', { password: 'bad', ok: true }),
    failed('invalid', 'password'),
  )
  await p.evaluate(click('[data-t=book] [data-key=ok]'))
  await p.evaluate(set('[data-t=book] [data-key=password]', 'v@b.co'))
  await sleep(100)
  await p.evaluate(send)
  await until(() => saves(site).length, 'the press sent nothing')
  assert.deepEqual(saves(site), [
    {
      password: 'v@b.co',
      ok: true,
      news: true,
      room: 'hall',
      table: 'hall',
      guests: 5,
    },
  ])
})

test('a page come back to follows its site values again where the browser gives nothing back', async t => {
  const site = await serveSite(t, {
    prepare: followingForm({}, { password: 'one' }, inSteps),
  })
  const p = await openPage(t, site.origin + '/account/')
  const code = () =>
    p.evaluate(
      `document.querySelector('[data-t=book] [data-key=password]').value`,
    )
  assert.deepEqual(await call(p, 'book', { password: 'agent', guests: 2 }), {
    pending: 'visitor',
    unseen: ['guests'],
  })
  await go(p, site.origin + '/about/')
  await p.evaluate(`history.back()`)
  await until(
    async () => (await p.evaluate(`location.pathname`)) === '/account/',
    'not back',
  )
  await untilTrue(p, `!!window.__culm && document.readyState === 'complete'`)
  await sleep(200)
  assert.equal(await code(), 'one')
  await put(p, 'password', 'two')
  await sleep(100)
  assert.equal(await code(), 'two')
})

test('a tick or a choice in a step the visitor has not reached is not made for them', async t => {
  const site = await serveSite(t, { prepare: booking() })
  const p = await openPage(t, site.origin + '/account/')
  await p.evaluate(
    `for (const k of ['ok', 'room']) document.querySelector('[data-t=book] [data-key=' + k + ']').closest('fieldset,label').parentNode.querySelectorAll('[data-key=' + k + ']').forEach(c => (c.closest('label').style.display = 'none'))`,
  )
  for (const [k, v] of [
    ['ok', true],
    ['room', 'hall'],
  ] as const)
    assert.deepEqual(
      await call(p, 'book', { password: 'R', [k]: v }),
      failed('invalid', k),
    )
  assert.deepEqual(saves(site), [])
  assert.deepEqual(
    await p.evaluate(
      `document.querySelectorAll('[data-t=book] :is([data-key=ok],[data-key=room]):checked').length`,
    ),
    0,
  )
})

test('a second call while the form is sending is busy, and the first gets its answer', async t => {
  const site = await serveSite(t, {
    prepare: booking(),
    delay: { '/save': 700 },
  })
  const p = await openPage(t, site.origin + '/account/')
  const got = await p.evaluate<string[]>(
    `Promise.all([${calling('book', { password: 'one', ok: true })}, new Promise(r => setTimeout(r, 200)).then(() => ${calling('book', { password: 'two', ok: true })})])`,
  )
  const [first, second] = got.map(parse) as { state?: string; text: string }[]
  assert.equal(first!.state, 'ready')
  assert.match(first!.text, /one/)
  assert.deepEqual(second, failed('busy'))
  assert.equal(saves(site).length, 1)
})

// the browser ends the closing fade of a layer that starts with a field with `transitioncancel`
for (const [layer, first] of [
  ['dialog', 'text'],
  ['dialog', 'field'],
  ['popover-auto', 'text'],
  ['popover-auto', 'field'],
] as const)
  test(`a tool in a ${layer} that starts with a ${first} and closes with a transition is taken off the list once it has closed`, async t => {
    const transition = {
      what: 'opacity',
      ms: 300,
      ease: 'out',
      opening: true,
    }
    const site = await serveSite(t, {
      prepare: dir =>
        edit(dir, 'pages/items.json', ['root', 'children', 6, 'children', 99], {
          id: 'fade',
          kind: 'column',
          props: { layer },
          style: { base: { opacity: 0, transition }, open: { opacity: 1 } },
          children: [
            // the field comes before the heading that names the layer
            ...(first === 'field'
              ? [
                  {
                    id: 'fadeform',
                    kind: 'form',
                    // else the layer may not hide them
                    required: false,
                    children: [
                      {
                        id: 'fadefield',
                        kind: 'field',
                        required: false,
                        props: { label: 'M' },
                      },
                    ],
                  },
                ]
              : []),
            {
              id: 'fadehead',
              kind: 'text',
              props: { level: 'h2', runs: [{ text: 'Layer' }] },
            },
            {
              id: 'fadebtn',
              kind: 'button',
              props: { label: 'Inside' },
              tool: { name: 'inFade', description: 'Press inside.' },
              on: [{ on: 'click', do: { toggle: 'menu' } }],
            },
          ],
        }),
    })
    const p = await openPage(t, site.origin + '/items/')
    const listed = async () => (await names(p)).includes('inFade')
    const layerIs = (m: string) =>
      p.evaluate(
        `document.querySelector('[data-t=inFade]').closest('dialog,[popover]').${m}`,
      )
    assert.equal(await listed(), false)
    const [open, close] = {
      dialog: ['showModal()', 'close()'],
      'popover-auto': ['showPopover()', 'hidePopover()'],
    }[layer] as [string, string]
    await layerIs(open)
    await until(listed, 'not listed once open')
    await sleep(500)
    await layerIs(close)
    // the transition is really there: without it the plain toggle would do
    assert.equal(
      await p.evaluate(
        `document.querySelector('[data-t=inFade]').checkVisibility()`,
      ),
      true,
    )
    await sleep(700)
    assert.equal(await listed(), false, 'listed once closed')
  })

test('a field left out is named in the answer when it does not hold what it starts with', async t => {
  const site = await serveSite(t, { prepare: booking() })
  const p = await openPage(t, site.origin + '/account/')
  const kept = async (input: object) =>
    ((await call(p, 'book', input)) as { state: string; kept?: string[] }).kept
  // `news` starts ticked and `ok` does not
  assert.equal(await kept({}), undefined)
  // the visitor's draft and choice, by name only
  await p.evaluate(set('[data-t=book] [data-key=password]', 'my draft'))
  await p.evaluate(click('[data-t=book] [value=bar]'))
  assert.deepEqual(await kept({ guests: 2 }), ['password', 'room'])
  // the value of the call before
  assert.deepEqual(await kept({ password: 'mine', news: false }), [
    'room',
    'guests',
  ])
  assert.deepEqual(await kept({ password: '', room: 'hall' }), [
    'news',
    'guests',
  ])
})

test('a value for a question that is switched off is refused by name, with every field put back', async t => {
  const site = await serveSite(t, { prepare: booking() })
  const p = await openPage(t, site.origin + '/account/')
  const form = () =>
    p.evaluate(
      `[...document.querySelectorAll('[data-t=book] [data-key]')].map(c => [c.dataset.key, c.value, c.checked])`,
    )
  const before = await form()
  // as a page does that asks a question only after another's answer
  await p.evaluate(
    `for (const k of ['table', 'guests']) document.querySelector('[data-t=book] [data-key=' + k + ']').disabled = true`,
  )
  assert.deepEqual(
    await call(p, 'book', { password: 'R', table: 'bar', guests: 2 }),
    failed('invalid', 'table,guests'),
  )
  assert.deepEqual(await form(), before)
  assert.deepEqual(saves(site), [])
  // a call that asks nothing of them is sent
  assert.equal(
    ((await call(p, 'book', { password: 'R' })) as { state: string }).state,
    'ready',
  )
  assert.equal(saves(site).length, 1)
})

test('an answer opens the question of another, whatever order they are given in and also a chain of them', async t => {
  const site = await serveSite(t, { prepare: booking() })
  // `late`: the page answers a change from a mutation observer, not from the change itself
  for (const late of [false, true]) {
    const p = await openPage(t, site.origin + '/account/')
    // guests of 4 asks for the table, the hall for the room, that room's hall for the tick: each before the last in the tool's own order
    await p.evaluate(`{
      const f = document.querySelector('[data-t=book]')
      const all = k => [...f.querySelectorAll('[data-key=' + k + ']')]
      const ask = (k, yes) => all(k).forEach(c => { c.disabled = !yes; c.closest('label').style.display = yes ? '' : 'none' })
      const run = () => {
        const g = all('guests')[0].value === '4'
        const t = g && all('table')[0].value === 'hall'
        ask('table', g)
        ask('room', t)
        ask('ok', t && all('room').some(c => c.checked && c.value === 'hall'))
      }
      new MutationObserver(run).observe(f, { attributeFilter: ['data-s-asked'] })
      let n = 0
      for (const e of ['input', 'change'])
        f.addEventListener(e, () => ${late} ? f.setAttribute('data-s-asked', ++n) : run())
      run()
    }`)
    const from = saves(site).length
    const all = { guests: 4, table: 'hall', room: 'hall', ok: true }
    for (const given of [
      all,
      Object.fromEntries(Object.entries(all).reverse()),
    ]) {
      const said = JSON.stringify([late, given])
      assert.equal(
        ((await call(p, 'book', given)) as { state: string }).state,
        'ready',
        said,
      )
      const sent = saves(site).at(-1) as Record<string, unknown>
      assert.deepEqual(
        Object.keys(all).map(k => sent[k]),
        Object.values(all),
        said,
      )
      // closed again by the last answer, also the ones that were open when they were written
      assert.deepEqual(
        await call(p, 'book', { ...given, guests: 5 }),
        failed('invalid', 'ok,room,table'),
        said,
      )
      assert.equal(
        await p.evaluate(
          `document.querySelector('[data-t=book] [data-key=guests]').value`,
        ),
        '4',
        'put back',
      )
      // the visitor's page starts again with every question closed
      await p.evaluate(`{
        const f = document.querySelector('[data-t=book]')
        f.reset()
        f.dispatchEvent(new Event('input'))
      }`)
    }
    assert.equal(saves(site).length, from + 2)
  }
})

test('the order in which an agent names its answers decides nothing, also where one empties another', async t => {
  const site = await serveSite(t, { prepare: booking() })
  const p = await openPage(t, site.origin + '/account/')
  await p.evaluate(`{
    const at = k => document.querySelector('[data-t=book] [data-key=' + k + ']')
    at('password').addEventListener('change', () => (at('guests').value = ''))
  }`)
  for (const input of [
    { guests: 3, password: 'NL' },
    { password: 'NL', guests: 3 },
  ]) {
    assert.equal(
      ((await call(p, 'book', input)) as { state?: string }).state,
      'ready',
    )
    assert.equal((saves(site).at(-1) as { guests: number }).guests, 3)
  }
})

test('a tick whose box is not displayed yet is tried again once an answer has shown it', async t => {
  const site = await serveSite(t, { prepare: booking() })
  const p = await openPage(t, site.origin + '/account/')
  await p.evaluate(`{
    const at = k => document.querySelector('[data-t=book] [data-key=' + k + ']')
    at('ok').closest('label').style.display = 'none'
    at('guests').addEventListener('change', () => (at('ok').closest('label').style.display = ''))
  }`)
  assert.equal(
    ((await call(p, 'book', { ok: true, guests: 3 })) as { state?: string })
      .state,
    'ready',
  )
  assert.equal((saves(site)[0] as { ok: boolean }).ok, true)
})

test('a form that waits shows all it would send: words in a field that a style hides are refused by name', async t => {
  const site = await serveSite(t, {
    prepare: booking({
      tool: { name: 'book', description: 'Books.', confirm: 'visitor' },
      required: false,
    }),
  })
  const p = await openPage(t, site.origin + '/account/')
  const hide = (what: string, how: string) =>
    p.evaluate(
      `document.querySelector('[data-t=book] ${what}').style.display = '${how}'; 0`,
    )
  const code = () =>
    p.evaluate(
      `document.querySelector('[data-t=book] [data-key=password]').value`,
    )
  await hide('label:has([data-key=password])', 'none')
  assert.deepEqual(
    await call(p, 'book', { password: 'NOT SHOWN', guests: 2 }),
    failed('invalid', 'password'),
  )
  assert.equal(await code(), '')
  // the button comes in a later step, and so does the last field
  await hide('[type=submit]', 'none')
  await hide('label:has([data-key=password])', '')
  await hide('label:has([data-key=guests])', 'none')
  assert.deepEqual(await call(p, 'book', { password: 'R', guests: 2 }), {
    pending: 'visitor',
    unseen: ['guests'],
  })
  assert.deepEqual(saves(site), [])
})

/** The booking form in three steps, its button in the last. `next` and `back` are tools too, and press the visitor's own buttons. */
/** A form in three steps, with a field in each step that sends one of `keys`, and else some words. */
const stepped = (keys: string[]) =>
  booking({
    tool: { name: 'book', description: 'Books.', confirm: 'visitor' },
    required: false,
    state: [{ name: 'step', values: ['one', 'two', 'three'], initial: 'one' }],
    live: {
      source: 'save',
      load: 'submit',
      send: Object.fromEntries(keys.map(k => [k, { field: k }])),
      then: [],
      else: [],
    },
    children: [
      ...(
        [
          ['one', 'password', {}],
          [
            'two',
            'table',
            { input: 'select', options: [{ value: 'bar', label: 'The bar' }] },
          ],
          ['three', 'guests', { input: 'number' }],
        ] as const
      ).map(([is, key, props]) => ({
        id: `pane${is}`,
        kind: 'column',
        style: {
          when: ['one', 'two', 'three']
            .filter(v => v !== is)
            .map(v => ({ state: 'step', is: v, decl: { hidden: true } })),
        },
        children: [
          keys.includes(key)
            ? {
                id: `bk${key}`,
                kind: 'field',
                props: { key, label: key, ...props },
              }
            : {
                id: `bk${key}`,
                kind: 'text',
                props: { level: 'p', runs: [{ text: 'Almost there.' }] },
              },
          ...(is === 'three'
            ? [{ id: 'bkgo', kind: 'button', props: { label: 'Book' } }]
            : []),
        ],
      })),
      ...[1, -1].map(by => ({
        id: by > 0 ? 'bknext' : 'bkback',
        kind: 'button',
        props: { label: by > 0 ? 'Next' : 'Back', type: 'button' },
        on: [
          {
            on: 'click',
            do: { step: 'step', by, over: ['one', 'two', 'three'] },
          },
        ],
        tool: { name: by > 0 ? 'next' : 'back', description: 'Moves.' },
      })),
    ],
  })
const inSteps = stepped(['password', 'table', 'guests'])

test('while a form in steps waits, no tool moves its steps or presses another button, and Enter in a step sends nothing the visitor has yet to see', async t => {
  const site = await serveSite(t, { prepare: inSteps })
  const p = await openPage(t, site.origin + '/account/')
  const step = () => p.evaluate(attr('[data-t=book]', 'data-s-step'))
  assert.deepEqual(await call(p, 'next'), { state: 'two' })
  assert.deepEqual(await call(p, 'back'), { state: 'one' })
  assert.deepEqual(await call(p, 'book', { password: 'R', guests: 2 }), {
    pending: 'visitor',
    unseen: ['guests'],
  })
  const busy = { ok: false, reason: 'busy', tool: 'book' }
  assert.deepEqual(await call(p, 'next'), busy)
  assert.deepEqual(await call(p, 'saveAccount', { title: 'x' }), busy)
  assert.equal(await step(), 'one')
  await p.evaluate(`document.querySelector('[data-key=password]').focus()`)
  await p.key('Enter', true)
  await p.key('Enter', false)
  await sleep(300)
  assert.deepEqual(saves(site), [], 'sent from the first step')
  // the visitor is led to the words instead, and the next press sends them
  assert.equal(await step(), 'three')
  assert.equal(
    await p.evaluate(`document.activeElement.dataset.key`),
    'guests',
    'the focus is not on the words',
  )
  await sleep(200)
  await p.evaluate(click('[data-t=book] [type=submit]'))
  await until(() => saves(site).length, 'the visitor’s press sent nothing')
  await until(
    async () =>
      (await step()) === 'three' &&
      !((await call(p, 'back')) as { ok?: boolean }).ok,
    'still busy once it was sent',
  )
})

/** The visitor's press on the button of the booking form. */
const send = click('[data-t=book] [type=submit]')
/** A form in steps, and a button elsewhere that sends it. */
const far = async (dir: string) => {
  await inSteps(dir)
  await edit(dir, 'pages/account.json', ['root', 'children', 99], {
    id: 'far',
    kind: 'button',
    props: { label: 'Far' },
    on: [{ on: 'click', do: { load: 'bookform' } }],
  })
}
const FAR = `[...document.querySelectorAll('button')].find(b => b.textContent === 'Far').click()`
const BUSY = { ok: false, reason: 'busy', tool: 'book' }

test('the press counts only for words the visitor could see: a step they jumped over is shown first, by the button and by a click that loads the form', async t => {
  const site = await serveSite(t, {
    prepare: far,
  })
  const p = await openPage(t, site.origin + '/account/')
  const step = () => p.evaluate(attr('[data-t=book]', 'data-s-step'))
  assert.deepEqual(await call(p, 'book', { password: 'R', table: 'bar' }), {
    pending: 'visitor',
    unseen: ['table'],
  })
  // a later call that leaves them out does not make them seen
  assert.deepEqual(await call(p, 'book', { password: 'S' }), {
    pending: 'visitor',
    kept: ['table'],
    unseen: ['table'],
  })
  // by their own means, past the second step
  await p.evaluate(
    `document.querySelector('[data-t=book]').setAttribute('data-s-step', 'three')`,
  )
  await sleep(200)
  await p.evaluate(FAR)
  await p.evaluate(send)
  await sleep(300)
  assert.deepEqual(saves(site), [], 'sent with words nobody saw')
  assert.equal(await step(), 'two', 'the step with the words is not shown')
  await p.evaluate(click('[data-t=next]'))
  await sleep(200)
  assert.equal(await step(), 'three')
  await p.evaluate(send)
  await until(() => saves(site).length, 'the second press sent nothing')
})

test('a field on the step that shows is refused while it is transparent or covered, also where the button comes later', async t => {
  const site = await serveSite(t, { prepare: inSteps })
  const p = await openPage(t, site.origin + '/account/')
  for (const css of ['opacity:0', 'clip-path:inset(50%)']) {
    await p.evaluate(
      `document.querySelector('[data-t=book] label:has([data-key=password])').style.cssText = '${css}'`,
    )
    assert.deepEqual(
      await call(p, 'book', { password: 'NOT SHOWN' }),
      failed('invalid', 'password'),
      css,
    )
  }
  await p.evaluate(send)
  await until(() => saves(site).length, 'the visitor’s own form is held')
  assert.equal((saves(site)[0] as { password?: string }).password || '', '')
})

test('a press while the words are still checked sends nothing, and the answer says so; the visitor’s own form is never held', async t => {
  const site = await serveSite(t, {
    prepare: booking({
      tool: { name: 'book', description: 'Books.', confirm: 'visitor' },
      required: false,
    }),
  })
  const p = await openPage(t, site.origin + '/account/')
  const during = (then: string) =>
    p.evaluate<string>(`(async () => {
      const l = document.querySelector('[data-t=book] label:has([data-key=password])')
      l.style.opacity = 0
      const got = ${calling('book', { password: 'NOT SHOWN' })}
      await new Promise(r => setTimeout(r, 300))
      ${send}
      ${then}
      return got
    })()`)
  assert.deepEqual(parse(await during('l.style.opacity = 1')), {
    pending: 'visitor',
    stopped: true,
  })
  assert.deepEqual(saves(site), [])
  // words that take the place of others get a moment before a press counts for them
  const again = await p.evaluate<string>(
    `(async () => { const got = ${calling('book', { password: 'OTHER' })}; await new Promise(r => setTimeout(r, 200)); ${send}; return got })()`,
  )
  assert.deepEqual(parse(again), { pending: 'visitor', stopped: true })
  assert.deepEqual(saves(site), [])
  await p.evaluate(send)
  await until(
    () => saves(site).length,
    'the press after the check sent nothing',
  )
  await until(
    async () =>
      (await p.evaluate(attr('[data-t=book]', 'data-s-live'))) === 'ready',
    'not answered',
  )
  assert.deepEqual(parse(await during('')), failed('invalid', 'password'))
  assert.equal(saves(site).length, 1)
  await p.evaluate(send)
  await until(() => saves(site).length > 1, 'the visitor’s own form is held')
})

test('a press that starts nothing, or whose answer is an error, leaves the form waiting; one that is answered frees the page', async t => {
  const site = await serveSite(t, {
    prepare: booking(
      {
        tool: { name: 'book', description: 'Books.', confirm: 'visitor' },
        required: false,
      },
      'login',
    ),
  })
  const p = await openPage(t, site.origin + '/account/')
  const live = (state: string) =>
    until(
      async () =>
        (await p.evaluate(attr('[data-t=book]', 'data-s-live'))) === state,
      state,
    )
  const other = () => call(p, 'saveAccount', { title: '' })
  assert.deepEqual(await call(p, 'book', { password: 'bad' }), {
    pending: 'visitor',
  })
  // the trap is filled: the form starts no request
  const trap = (v: string) =>
    p.evaluate(
      `document.querySelector('[data-t=book] [name=website]').value = '${v}'`,
    )
  await trap('x')
  await p.evaluate(send)
  await sleep(100)
  assert.deepEqual(await other(), BUSY)
  await trap('')
  await p.evaluate(send)
  await live('error')
  assert.deepEqual(await other(), BUSY)
  assert.deepEqual(await call(p, 'book', { password: 'ok' }), {
    pending: 'visitor',
  })
  await p.evaluate(send)
  await live('ready')
  assert.notDeepEqual(await other(), BUSY)
})

const stroke = async (p: Page, key: 'Enter' | ' ') => {
  await p.key(key, true)
  await p.key(key, false)
  await sleep(300)
}
const focusOn = (key: string) =>
  `document.querySelector('[data-t=book] [data-key=${key}]').focus()`

test('a call leaves the focus where the visitor has it, so their next key sends nothing', async t => {
  const site = await serveSite(t, {
    prepare: booking({
      tool: { name: 'book', description: 'Books.', confirm: 'visitor' },
    }),
  })
  const p = await openPage(t, site.origin + '/account/')
  await p.evaluate(
    `document.body.append(Object.assign(document.createElement('input'), { id: 'aside' })); 0`,
  )
  for (const start of [
    `document.getElementById('aside').focus()`,
    `document.activeElement.blur()`,
  ])
    for (const key of [' ', 'Enter'] as const) {
      await p.evaluate(start)
      const was = await p.evaluate(FOCUS)
      const { pending } = (await call(p, 'book', { password: 'R' })) as {
        pending?: string
      }
      assert.equal(pending, 'visitor')
      assert.equal(await p.evaluate(FOCUS), was)
      await stroke(p, key)
      assert.deepEqual(
        saves(site),
        [],
        'a key for something else sent the form',
      )
    }
})

test('a form that waits is brought into sight and named to a screen reader, with the focus left where it was', async t => {
  const site = await serveSite(t, { prepare: inSteps })
  const p = await openPage(t, site.origin + '/account/')
  await p.evaluate(
    `document.body.prepend(Object.assign(document.createElement('div'), { style: 'height:3000px' })); scrollTo(0, 0)`,
  )
  const sight = () =>
    p.evaluate(
      `{const r = document.querySelector('[data-key=password]').getBoundingClientRect(); r.top >= 0 && r.bottom <= innerHeight}`,
    )
  assert.equal(await sight(), false)
  await p.evaluate(
    `window.said = []; Element.prototype.ariaNotify = function (words) { said.push([this.type, words]) }; 0`,
  )
  await call(p, 'book', { password: 'R' })
  assert.deepEqual(await p.evaluate(`said`), [['submit', 'Book']])
  assert.equal(await sight(), true)
  assert.equal(
    await p.evaluate(`document.activeElement === document.body`),
    true,
  )
})

test('a form the visitor put away holds no other tool, and its unseen words still wait', async t => {
  const site = await serveSite(t, { prepare: inSteps })
  const p = await openPage(t, site.origin + '/account/')
  const show = async (v: string) => {
    await p.evaluate(
      `document.querySelector('[data-t=book]').style.display = '${v}'; 0`,
    )
    await sleep(250)
  }
  await call(p, 'book', { password: 'R', guests: 2 })
  assert.deepEqual(await call(p, 'saveAccount', { title: 'x' }), BUSY)
  await show('none')
  assert.deepEqual(await call(p, 'saveAccount', { title: 'x' }), {
    state: 'ready',
  })
  await show('')
  assert.deepEqual(await call(p, 'next'), BUSY)
  const before = saves(site).length
  await p.evaluate(focusOn('password'))
  await stroke(p, 'Enter')
  assert.equal(saves(site).length, before, 'sent with words nobody saw')
})

/**
 * The steps of `inSteps` in a block that `away` hides and `again` shows, each a tool whose reply does it, with `choose`, which sets a value
 * the form sends, and `look`, a search whose field sets it too; `told`: the form shows that value. `other` is a second form that waits.
 */
const puttable = (told: boolean) => async (dir: string) => {
  await inSteps(dir)
  await edit(dir, 'site.json', ['values', 99], {
    name: 'chosen',
    type: 'text',
    initial: 'first',
    keep: 'view',
  })
  await writeFile(
    join(dir, 'data/pg.json'),
    JSON.stringify({ fields: { title: 'text' }, rows: [{ title: 'B' }] }),
  )
  const file = 'pages/account.json'
  const text = await readFile(join(dir, file), 'utf8')
  const kids = parseTree(text)!
  const at = findNodeAtLocation(kids, ['root', 'children'])!.children!
  const n = at.findIndex(c => getNodeValue(c).id === 'bookform')
  const book = getNodeValue(at[n]!)
  book.live.send.code = { value: 'chosen' }
  if (told)
    book.children.unshift({
      id: 'told',
      kind: 'text',
      props: {
        level: 'p',
        runs: [{ text: '', bind: { from: 'value', field: 'chosen' } }],
      },
    })
  const mover = (id: string, is: string) => [
    {
      id,
      kind: 'column',
      tool: { name: id, description: 'Moves it.' },
      live: {
        source: 'items',
        load: 'trigger',
        then: [{ show: 'view', is }],
        else: [{ show: 'view', is }],
      },
      children: [
        {
          id: `${id}t`,
          kind: 'text',
          props: { level: 'p', runs: [{ text: 'x' }] },
        },
      ],
    },
    {
      id: `${id}go`,
      kind: 'button',
      props: { label: id },
      on: [{ on: 'click', do: { load: id } }],
    },
  ]
  await edit(dir, file, ['root', 'children', n], {
    id: 'holder',
    kind: 'column',
    state: [{ name: 'view', values: ['on', 'off'], initial: 'on' }],
    children: [
      {
        id: 'inner',
        kind: 'column',
        style: { when: [{ state: 'view', is: 'off', decl: { hidden: true } }] },
        children: [book],
      },
      ...mover('away', 'off'),
      ...mover('again', 'on'),
      {
        id: 'look',
        kind: 'form',
        required: false,
        tool: { name: 'look', description: 'Searches.' },
        live: {
          source: 'items',
          load: 'trigger',
          send: { q: { field: 'q' } },
        },
        children: [
          {
            id: 'lookq',
            kind: 'field',
            required: false,
            props: { key: 'q', label: 'Q', required: false },
            on: [{ on: 'change', do: { value: 'chosen', from: 'q' } }],
          },
          {
            id: 'lookgo',
            kind: 'button',
            props: { label: 'Look', type: 'button' },
            on: [{ on: 'click', do: { load: 'look' } }],
          },
        ],
      },
      {
        id: 'picks',
        kind: 'list',
        repeat: { source: 'pg', max: 5 },
        children: [
          {
            id: 'pick',
            kind: 'column',
            children: [
              {
                id: 'pickgo',
                kind: 'button',
                props: { label: 'Choose' },
                tool: { name: 'choose', description: 'Chooses one.' },
                on: [
                  {
                    on: 'click',
                    do: {
                      value: 'chosen',
                      to: { from: 'item', field: 'title' },
                    },
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  })
  await edit(dir, file, ['root', 'children', 99], {
    id: 'other',
    kind: 'form',
    tool: { name: 'other', description: 'Another.', confirm: 'visitor' },
    live: { source: 'save', load: 'submit', send: { note: { field: 'note' } } },
    children: [
      { id: 'note', kind: 'field', props: { key: 'note', label: 'Note' } },
      { id: 'othergo', kind: 'button', props: { label: 'Send it' } },
    ],
  })
}

test('an agent alone cannot put a waiting form away, change what it sends and bring it back', async t => {
  const site = await serveSite(t, { prepare: puttable(true) })
  const p = await openPage(t, site.origin + '/account/')
  // with no form that waits, the tools do what they did
  for (const [name, view] of [
    ['away', 'off'],
    ['again', 'on'],
  ] as const) {
    await call(p, name)
    assert.equal(await p.evaluate(attr('[data-s-view]', 'data-s-view')), view)
  }
  await call(p, 'next')
  await call(p, 'next')
  assert.deepEqual(await call(p, 'book', { guests: 2 }), {
    pending: 'visitor',
  })
  for (const [name, input] of [
    ['away', {}],
    ['choose', { title: 'B' }],
    ['again', {}],
  ] as const)
    assert.deepEqual(await call(p, name, input), BUSY, name)
  await p.evaluate(send)
  await until(() => saves(site).length, 'the press sent nothing')
  assert.equal((saves(site)[0] as { code: string }).code, 'first')
})

test('a site value that a tool set stands in the form when the visitor presses, set before the call or while the form was away', async t => {
  for (const away of [false, true]) {
    const site = await serveSite(t, { prepare: puttable(true) })
    const p = await openPage(t, site.origin + '/account/')
    await call(p, 'next')
    await call(p, 'next')
    if (away) {
      await call(p, 'book', { guests: 2 })
      // the visitor's part
      await p.evaluate(
        `document.querySelector('[data-s-view]').setAttribute('data-s-view', 'off')`,
      )
      await sleep(250)
    }
    assert.deepEqual(await call(p, 'choose', { title: 'B' }), {})
    if (away) await call(p, 'again')
    else await call(p, 'book', { guests: 2 })
    await sleep(250)
    assert.match(
      (await p.evaluate(
        `document.querySelector('[data-t=book]').innerText`,
      )) as string,
      /^B$/m,
    )
    await p.evaluate(send)
    await until(() => saves(site).length, 'the press sent nothing')
    assert.equal((saves(site)[0] as { code: string }).code, 'B')
  }
})

test('a form that waits and does not show a site value it sends is refused', async t => {
  await assert.rejects(
    serveSite(t, { prepare: puttable(false) }),
    /waits for the visitor and sends the site value ..?chosen/,
  )
})

/** The page of `puttable` with `nodes` at its end. */
const ending =
  (...nodes: object[]) =>
  async (dir: string) => {
    await puttable(true)(dir)
    for (const node of nodes)
      await edit(dir, 'pages/account.json', ['root', 'children', 99], node)
  }
/** Does `on` as it comes into sight. */
const low = (on: object[]) => ({
  id: 'low',
  kind: 'column',
  on: on.map(d => ({ on: 'enter-view', do: d })),
  children: [
    {
      id: 'lowt',
      kind: 'text',
      props: { level: 'p', runs: [{ text: 'low' }] },
    },
  ],
})
const tall = {
  id: 'tall',
  kind: 'column',
  style: { base: { height: { n: 2000, unit: 'px' } } },
  children: [],
}
const below = (on: object[], ...more: object[]) =>
  ending(tall, low(on), ...more)
/** A form that posts `sent` by itself, and a button elsewhere that loads it too. */
const second = (sent: object) => [
  {
    id: 'second',
    kind: 'form',
    required: false,
    live: { source: 'save', load: 'submit', send: { kept: sent } },
    children: [{ id: 'secondgo', kind: 'button', props: { label: 'Second' } }],
  },
  {
    id: 'also',
    kind: 'button',
    props: { label: 'Also' },
    on: [{ on: 'click', do: { load: 'second' } }],
  },
]
/** Puts a trigger in the page as built: one thing for another, once. */
const swap = (html: string, a: string, b: string) => {
  assert.equal(html.split(a).length, 2, `${a} is not there once`)
  return html.replace(a, b)
}
const secondId = (html: string) => / id="([^"]*second)"/.exec(html)![1]!
const scrollDown = `[...document.querySelectorAll('p')].find(e => e.textContent === 'low').scrollIntoView({ behavior: 'instant' })`
/** A search with no trigger of its own. */
const plainSearch = {
  id: 'plain',
  kind: 'form',
  required: false,
  tool: { name: 'plain', description: 'Searches.' },
  live: { source: 'items', load: 'trigger', send: { q: { field: 'pq' } } },
  children: [
    {
      id: 'plainq',
      kind: 'field',
      required: false,
      props: { key: 'pq', label: 'PQ', required: false },
    },
    {
      id: 'plaingo',
      kind: 'button',
      props: { label: 'Plain', type: 'button' },
      on: [{ on: 'click', do: { load: 'plain' } }],
    },
  ],
}

test('a block that scrolls into sight while a form waits: what it sets stands in the form, no tool can move the page to it, and nothing is sent without a press', async t => {
  const site = await serveSite(t, {
    prepare: below([{ value: 'chosen', to: 'SCROLLED' }], plainSearch),
  })
  const p = await openPage(t, site.origin + '/account/')
  const told = () =>
    p.evaluate(`document.querySelector('[data-t=book] p').textContent`)
  assert.deepEqual(await call(p, 'book', { password: 'R' }), {
    pending: 'visitor',
  })
  assert.equal(await told(), 'first')
  // its rows could move the page
  assert.deepEqual(await call(p, 'plain', { q: 'x' }), BUSY)
  await p.evaluate(scrollDown)
  await until(async () => (await told()) === 'SCROLLED', 'nothing was set')
  // longer than a node that asks again for a new value waits
  await sleep(600)
  assert.deepEqual(saves(site), [], 'sent without a press')
  await p.evaluate(send)
  await until(() => saves(site).length, 'the press sent nothing')
  assert.equal((saves(site)[0] as { code: string }).code, 'SCROLLED')
})

/** `book` with a trigger on its first field that keeps its words, and a form that sends them. */
const keeps =
  (on: object[], page = below(on, ...second({ value: 'kept' }))) =>
  async (dir: string) => {
    await edit(dir, 'site.json', ['values', 99], {
      name: 'kept',
      type: 'text',
      initial: '',
      keep: 'view',
    })
    await page(dir)
    const file = join(dir, 'pages/account.json')
    const built = getNodeValue(parseTree(await readFile(file, 'utf8'))!)
    const find = (n: {
      id?: string
      props?: { key?: string }
      children?: never[]
      on?: object[]
    }): void => {
      if (n.props?.key === 'table')
        n.on = [{ on: 'change', do: { value: 'kept', from: 'table' } }]
      n.children?.forEach(find)
    }
    find(built.root)
    await writeFile(file, JSON.stringify(built))
  }

test('a call that fills a waiting form sends nothing through a trigger of its field, and a page where it could is refused', async t => {
  const site = await serveSite(t, { prepare: keeps([]) })
  const p = await openPage(t, site.origin + '/account/')
  assert.deepEqual(await call(p, 'book', { table: 'bar' }), {
    pending: 'visitor',
    unseen: ['table'],
  })
  await p.evaluate(scrollDown)
  await sleep(600)
  assert.deepEqual(saves(site), [], 'sent without a press')
  // the visitor's own press on the second form sends what the trigger kept
  await p.evaluate(
    `[...document.querySelectorAll('button')].find(b => b.textContent === 'Second').click()`,
  )
  await until(() => saves(site).length, 'the second form sent nothing')
  assert.deepEqual(saves(site), [{ kept: 'bar' }])

  await assert.rejects(
    serveSite(t, { prepare: keeps([{ load: 'second' }]) }),
    /a call that fills this field would already send/,
  )
})

test('a form that a trigger loads is sent by scrolling alone', async t => {
  const site = await serveSite(t, {
    prepare: below([{ load: 'second' }], ...second({ text: 'x' })),
  })
  const p = await openPage(t, site.origin + '/account/')
  assert.deepEqual(saves(site), [])
  await p.evaluate(scrollDown)
  await until(() => saves(site).length, 'scrolling sent nothing')
  assert.deepEqual(saves(site), [{ kept: 'x' }])
})

// each page below is accepted, then given what the build refuses: the words of a waiting form leave with no press
test('with the rules off, a field’s trigger and a scroll send the words of a waiting form', async t => {
  const field = await serveSite(t, {
    prepare: keeps([]),
    patch: html =>
      html.includes('from:table')
        ? swap(
            html,
            'input:value:kept:from:table',
            `input:value:kept:from:table change:load:${secondId(html)}`,
          )
        : html,
  })
  const p = await openPage(t, field.origin + '/account/')
  await call(p, 'book', { table: 'bar' })
  await until(() => saves(field).length, 'the field’s trigger sent nothing')
  assert.deepEqual(saves(field)[0], { kept: 'bar' })

  const scroll = await serveSite(t, {
    prepare: keeps([{ value: 'chosen', to: 'x' }]),
    patch: html =>
      html.includes('from:table')
        ? swap(
            html,
            'enter-view:value:chosen:to:x',
            `enter-view:load:${secondId(html)}`,
          )
        : html,
  })
  await go(p, scroll.origin + '/account/')
  await call(p, 'book', { table: 'bar' })
  assert.deepEqual(saves(scroll), [])
  await p.evaluate(scrollDown)
  await until(() => saves(scroll).length, 'scrolling sent nothing')
  assert.deepEqual(saves(scroll)[0], { kept: 'bar' })
})

type Entry = { n?: string; h?: object; m?: Entry }
test('a search that moves the page is busy while a form waits; marked as read, its answer would send a form that comes into sight', async t => {
  // the answer hides the tall block, and what is below it comes into sight
  const moves = {
    ...plainSearch,
    children: [
      ...plainSearch.children,
      {
        ...tall,
        style: {
          base: { height: { n: 2000, unit: 'px' } },
          when: ['ready', 'error'].map(is => ({
            state: 'live',
            is,
            decl: { hidden: true },
          })),
        },
      },
    ],
  }
  for (const off of [false, true]) {
    const site = await serveSite(t, {
      prepare: ending(
        moves,
        low([{ load: 'second' }]),
        ...second({ text: 'x' }),
      ),
      patch: html =>
        html.replace(
          /(id="culm-tools">)(.*?)(<\/script>)/s,
          (all, a, json, z) => {
            if (!off) return all
            const table = JSON.parse(json) as Entry[]
            const plain = table.map(e => e.m ?? e).find(e => e.n === 'plain')
            if (plain) plain.h = { readOnlyHint: true }
            return a + JSON.stringify(table).replaceAll('<', '\\u003c') + z
          },
        ),
    })
    const p = await openPage(t, 'about:blank')
    await p.setViewport(1280, 1900)
    await go(p, site.origin + '/account/')
    assert.deepEqual(await call(p, 'book', { password: 'R' }), {
      pending: 'visitor',
    })
    assert.deepEqual(saves(site), [], 'in sight before the search')
    const answer = await call(p, 'plain', { q: 'x' })
    if (off) {
      await until(() => saves(site).length, 'the search sent nothing')
      assert.deepEqual(saves(site)[0], { kept: 'x' })
    } else {
      assert.deepEqual(answer, BUSY)
      await sleep(600)
      assert.deepEqual(saves(site), [])
    }
  }
})

test('words that a call fills into a waiting form leave with no press through a block they bring into sight, and the build refuses it', async t => {
  // a second form whose field follows the value that the first field sets, and a block that this value shows
  const [form2, also] = second({ field: 'copy' }) as [
    { children: object[] },
    object,
  ]
  const page = (does: object) =>
    keeps(
      [],
      ending(
        {
          ...low([does]),
          style: {
            base: { hidden: true },
            when: [{ state: 'site.kept', is: 'bar', decl: { hidden: false } }],
          },
        },
        {
          ...form2,
          children: [
            {
              id: 'copy',
              kind: 'field',
              required: false,
              props: { key: 'copy', label: 'Copy', required: false },
              bind: { value: { from: 'value', field: 'kept' } },
            },
            ...form2.children,
          ],
        },
        also,
      ),
    )
  // accepted, then given what the build refuses
  const site = await serveSite(t, {
    prepare: page({ value: 'chosen', to: 'x' }),
    patch: html =>
      html.includes('from:table')
        ? swap(
            html,
            'enter-view:value:chosen:to:x',
            `enter-view:load:${secondId(html)}`,
          )
        : html,
  })
  const p = await openPage(t, site.origin + '/account/')
  await call(p, 'book', { table: 'bar' })
  await p.evaluate(scrollDown)
  await until(() => saves(site).length, 'nothing was sent')
  assert.deepEqual(saves(site)[0], { kept: 'bar' })
  await assert.rejects(
    serveSite(t, { prepare: page({ load: 'second' }) }),
    /a call that fills this field would already send with no press/,
  )
})

test('a clip around a form with a limited height cuts its text off while the button shows, and the build refuses it as proof', async t => {
  const cut = (sent: boolean) =>
    ending({
      id: 'outer',
      kind: 'column',
      style: { base: { overflow: 'clip' } },
      children: [
        {
          id: 'cutform',
          kind: 'form',
          required: false,
          tool: { name: 'cut', description: 'Sends.', confirm: 'visitor' },
          live: {
            source: 'save',
            load: 'submit',
            send: {
              a: { field: 'a' },
              ...(sent && { c: { value: 'chosen' } }),
            },
          },
          style: { base: { height: { n: 120, unit: 'px' } } },
          children: [
            { id: 'cutgo', kind: 'button', props: { label: 'Cut' } },
            {
              id: 'cuta',
              kind: 'field',
              required: false,
              props: { key: 'a', label: 'A', required: false },
            },
            {
              id: 'cuttext',
              kind: 'text',
              style: { base: { margin: [200, 0, 0, 0] } },
              props: {
                level: 'p',
                runs: [{ text: '', bind: { from: 'value', field: 'chosen' } }],
              },
            },
          ],
        },
      ],
    })
  // not sent, so no rule asks for the text
  const site = await serveSite(t, { prepare: cut(false) })
  const p = await openPage(t, site.origin + '/account/')
  const shows = (what: string) =>
    p.evaluate(
      `{const e = document.querySelector('[data-t=cut] ${what}'); e.scrollIntoView({ block: 'center', behavior: 'instant' }); const r = e.getBoundingClientRect(); e.contains(document.elementFromPoint(r.x + 3, r.y + r.height / 2))}`,
    )
  assert.equal(await shows('p'), false, 'the text is not cut')
  assert.equal(await shows('button'), true, 'the button does not show')
  await assert.rejects(
    serveSite(t, { prepare: cut(true) }),
    /sends the site value ..?chosen/,
  )
})

test('a form whose text lifts under the pointer is accepted, and its words are seen; one that fades out is not', async t => {
  const line = (motion: object) =>
    ending({
      id: 'liftform',
      kind: 'form',
      required: false,
      tool: { name: 'lift', description: 'Sends.', confirm: 'visitor' },
      live: {
        source: 'save',
        load: 'submit',
        send: { c: { value: 'chosen' } },
      },
      children: [
        {
          id: 'lifttext',
          kind: 'text',
          motion,
          props: {
            level: 'p',
            runs: [{ text: '', bind: { from: 'value', field: 'chosen' } }],
          },
        },
        { id: 'liftgo', kind: 'button', props: { label: 'Lift' } },
      ],
    })
  const plays = (trigger: string, from: object, to: object) => ({
    trigger,
    steps: [{ target: 'self', from, to, durationMs: 100 }],
  })
  const site = await serveSite(t, {
    prepare: line(
      plays('hover', { yPx: 0, scale: 1 }, { yPx: -4, scale: 1.02 }),
    ),
  })
  const p = await openPage(t, site.origin + '/account/')
  const words = `document.querySelector('[data-t=lift] p')`
  const at = await p.evaluate<{ x: number; y: number }>(
    `{const e = ${words}; e.scrollIntoView({ block: 'center', behavior: 'instant' }); const r = e.getBoundingClientRect(); ({ x: r.x + 5, y: r.y + r.height / 2 })}`,
  )
  const top = `${words}.getBoundingClientRect().top`
  const before = await p.evaluate<number>(top)
  await p.pointer(at.x, at.y)
  await until(
    async () => (await p.evaluate<number>(top)) < before - 2,
    'the text did not lift',
  )
  assert.deepEqual(
    await p.evaluate(
      `{const e = ${words}, r = e.firstElementChild.getBoundingClientRect(); [e.textContent, getComputedStyle(e).opacity, e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))]}`,
    ),
    ['first', '1', true],
  )
  await assert.rejects(
    serveSite(t, {
      prepare: line(plays('load', { opacity: 1 }, { opacity: 0 })),
    }),
    /sends the site value ..?chosen/,
  )
})

test('neither a text in the last step nor the field that set a value shows what the press sends', async t => {
  const site = await serveSite(t, { prepare: puttable(true) })
  const p = await openPage(t, site.origin + '/account/')
  const told = () =>
    p.evaluate(`document.querySelector('[data-t=book] p').textContent`)
  // a field sets the value, then something else does: the field keeps its words
  await call(p, 'look', { q: 'A' })
  await until(async () => (await told()) === 'A', 'the field set nothing')
  await call(p, 'choose', { title: 'B' })
  await until(async () => (await told()) === 'B', 'the row set nothing')
  assert.equal(
    await p.evaluate(`document.querySelector('[data-key=q]').value`),
    'A',
  )
  // Enter in the first step sends the form: the visitor never comes to the last one
  assert.deepEqual(await call(p, 'book', { password: 'R' }), {
    pending: 'visitor',
  })
  await p.evaluate(focusOn('password'))
  await stroke(p, 'Enter')
  await until(() => saves(site).length, 'Enter sent nothing')
  assert.equal(await p.evaluate(attr('[data-t=book]', 'data-s-step')), 'one')
  assert.equal((saves(site)[0] as { code: string }).code, 'B')
})

test('an agent alone cannot bring unseen words past the visitor by putting the form away and back', async t => {
  const site = await serveSite(t, { prepare: puttable(true) })
  const p = await openPage(t, site.origin + '/account/')
  const view = async (v: string) => {
    await p.evaluate(
      `document.querySelector('[data-s-view]').setAttribute('data-s-view', '${v}')`,
    )
    await sleep(250)
  }
  await call(p, 'book', { password: 'R', guests: 2 })
  assert.deepEqual(await call(p, 'away'), BUSY)
  // it only asks a list, but its field sets the value the form sends
  assert.deepEqual(await call(p, 'look', { q: 'AGENT' }), BUSY)
  assert.equal(
    await p.evaluate(`document.querySelector('[data-t=book] p').textContent`),
    'first',
  )
  // the visitor puts it away: the tools are free, but for one that would wait in its place
  await view('off')
  assert.deepEqual(await call(p, 'other', { note: 'n' }), BUSY)
  assert.deepEqual(await call(p, 'choose', { title: 'B' }), {})
  await call(p, 'again')
  assert.equal(await p.evaluate(attr('[data-s-view]', 'data-s-view')), 'on')
  await p.evaluate(focusOn('password'))
  await stroke(p, 'Enter')
  assert.deepEqual(saves(site), [], 'sent with words nobody saw')
  assert.equal(await p.evaluate(attr('[data-t=book]', 'data-s-step')), 'three')
})

test('unseen words of a question that goes off and on again are still unseen, and hold nothing while it is off', async t => {
  const site = await serveSite(t, {
    delay: { '/save': 1500 },
    prepare: inSteps,
  })
  const p = await openPage(t, site.origin + '/account/')
  const off = async (v: boolean) => {
    await p.evaluate(
      `document.querySelector('[data-key=guests]').disabled = ${v}; document.querySelector('[data-t=book]').setAttribute('data-s-step', 'one')`,
    )
    await sleep(250)
    await p.evaluate(focusOn('password'))
  }
  await call(p, 'book', { password: 'R', guests: 2 })
  await off(true)
  await off(false)
  await stroke(p, 'Enter')
  assert.deepEqual(saves(site), [], 'sent with words nobody saw')
  await call(p, 'book', { password: 'R' })
  await off(true)
  await stroke(p, 'Enter')
  // nor does it let a second press through while the first is on its way
  assert.equal(
    await p.evaluate(attr('[data-t=book]', 'data-s-live')),
    'sending',
  )
  await stroke(p, 'Enter')
  assert.equal(saves(site).length, 1, 'held while it is off, or sent twice')
})

test('a browser that comes back to the page does not bring back words the visitor has yet to see', async t => {
  const site = await serveSite(t, { prepare: inSteps })
  const p = await openPage(t, site.origin + '/account/')
  const held = () =>
    p.evaluate(
      `['password', 'table', 'guests'].map(k => document.querySelector('[data-t=book] [data-key=' + k + ']').value)`,
    )
  const empty = (await held()) as string[]
  // also a field with a word of its own
  await p.evaluate(
    `document.querySelector('[data-key=guests]').autocomplete = 'tel'; 0`,
  )
  assert.deepEqual(
    await call(p, 'book', { password: 'R', table: 'bar', guests: 2 }),
    { pending: 'visitor', unseen: ['table', 'guests'] },
  )
  assert.deepEqual(await held(), ['R', 'bar', '2'])
  await go(p, site.origin + '/about/')
  await p.evaluate(`setTimeout(() => history.back()); 0`)
  await untilTrue(p, `location.pathname.startsWith('/account')`)
  await sleep(800)
  assert.deepEqual(((await held()) as string[]).slice(1), empty.slice(1))
})

test('words for the step before one that shows none of the tool’s fields: the press leads back to them', async t => {
  const site = await serveSite(t, {
    prepare: stepped(['password', 'guests']),
  })
  const p = await openPage(t, site.origin + '/account/')
  const step = () => p.evaluate(attr('[data-t=book]', 'data-s-step'))
  await call(p, 'next')
  assert.equal(await step(), 'two')
  assert.deepEqual(await call(p, 'book', { password: 'R', guests: 2 }), {
    pending: 'visitor',
    unseen: ['password', 'guests'],
  })
  await p.evaluate(click('[data-t=next]'))
  await sleep(250)
  await p.evaluate(send)
  await sleep(250)
  assert.deepEqual(saves(site), [], 'sent with words nobody saw')
  assert.equal(await step(), 'one')
})

test('a tool whose reply stores a value is busy while a form waits, also where it only asks', async t => {
  const site = await serveSite(t, {
    prepare: async dir => {
      await inSteps(dir)
      await edit(dir, 'pages/account.json', ['root', 'children', 99], {
        id: 'peek',
        kind: 'column',
        tool: { name: 'peek', description: 'Looks it up.' },
        live: {
          source: 'items',
          load: 'trigger',
          then: [{ store: 'ref', field: 'title' }],
          else: [],
        },
        children: [
          {
            id: 'peekt',
            kind: 'text',
            props: { level: 'p', runs: [{ text: 'It' }] },
          },
        ],
      })
      await edit(dir, 'pages/account.json', ['root', 'children', 99], {
        id: 'peekgo',
        kind: 'button',
        props: { label: 'Look' },
        on: [{ on: 'click', do: { load: 'peek' } }],
      })
    },
  })
  const p = await openPage(t, site.origin + '/account/')
  assert.ok((await names(p)).includes('peek'))
  await call(p, 'book', { password: 'R' })
  assert.deepEqual(await call(p, 'peek'), BUSY)
})

test('words for a step that a tool has passed: refused beside the button, and before it the visitor is led back to them', async t => {
  const site = await serveSite(t, { prepare: inSteps })
  const p = await openPage(t, site.origin + '/account/')
  const step = () => p.evaluate(attr('[data-t=book]', 'data-s-step'))
  await call(p, 'next')
  await call(p, 'next')
  assert.deepEqual(
    await call(p, 'book', { password: 'NOT SHOWN', guests: 2 }),
    failed('invalid', 'password'),
  )
  await call(p, 'back')
  assert.deepEqual(await call(p, 'book', { password: 'R', guests: 2 }), {
    pending: 'visitor',
    unseen: ['password', 'guests'],
  })
  await p.evaluate(click('[data-t=next]'))
  await sleep(250)
  await p.evaluate(send)
  await sleep(250)
  assert.deepEqual(saves(site), [], 'sent with words nobody saw')
  assert.equal(await step(), 'one')
  await p.evaluate(click('[data-t=next]'))
  await p.evaluate(click('[data-t=next]'))
  await p.evaluate(send)
  await until(() => saves(site).length, 'the press sent nothing')
})

test('a field that is laid out but cannot be seen is refused by name; one that fades in as it comes into view is not', async t => {
  const site = await serveSite(t, {
    prepare: booking({
      tool: { name: 'book', description: 'Books.', confirm: 'visitor' },
      required: false,
    }),
  })
  const p = await openPage(t, site.origin + '/account/')
  const field = `document.querySelector('[data-t=book] label:has([data-key=password])')`
  const style = (css: string) =>
    p.evaluate(`${field}.style.cssText = ${JSON.stringify(css)}; 0`)
  for (const css of [
    'opacity:0',
    'visibility:hidden',
    'position:absolute;left:-9999px',
    'height:0;overflow:hidden',
    'clip-path:inset(50%)',
  ]) {
    await style(css)
    assert.deepEqual(
      await call(p, 'book', { password: 'NOT SHOWN' }),
      failed('invalid', 'password'),
      css,
    )
  }
  await style('position:relative')
  await p.evaluate(
    `{const c = document.createElement('div'); c.id = 'cover'; c.style.cssText = 'position:absolute;inset:0;background:#fff'; ${field}.after(c); ${field}.parentNode.style.position = 'relative'}`,
  )
  assert.deepEqual(
    await call(p, 'book', { password: 'NOT SHOWN' }),
    failed('invalid', 'password'),
    'under a block',
  )
  await p.evaluate(`document.getElementById('cover').remove()`)
  await style('opacity:0;transition:opacity .3s;margin-top:3000px')
  await p.evaluate(
    `new IntersectionObserver(l => l.forEach(i => { if (i.isIntersecting) i.target.style.opacity = 1 })).observe(${field})`,
  )
  assert.deepEqual(await call(p, 'book', { password: 'SHOWN' }), {
    pending: 'visitor',
  })
})

test('a form that is emptied while its words are checked: the call says that nothing waits, and the press is the visitor’s own', async t => {
  const site = await serveSite(t, {
    prepare: returning({ confirm: 'visitor' }),
  })
  const p = await openPage(t, site.origin + '/account/')
  const form = `document.querySelector('[data-t=book]')`
  const veil = (of: number) =>
    p.evaluate(
      `${form}.querySelector('label:has([data-key=password])').style.opacity = ${of}; 0`,
    )
  await veil(0)
  await p.evaluate(
    `window.first = null; ${calling('book', { password: 'NOT SEEN' })}.then(r => { window.first = r }); 0`,
  )
  await sleep(300)
  await p.evaluate(`${form}.reset()`)
  await untilTrue(p, `window.first !== null`)
  assert.deepEqual(
    parse(await p.evaluate<string>(`window.first`)),
    failed('not-ready'),
  )
  await veil(1)
  await p.evaluate(
    `{const i = ${form}.querySelector('[data-key=password]'); i.value = 'mine'; i.dispatchEvent(new Event('input', { bubbles: true }))}`,
  )
  await p.evaluate(send)
  await until(() => saves(site).length === 1, 'the press sent nothing')
  assert.deepEqual(saves(site), [{ password: 'mine' }])
})

test('a form whose submit button is switched off is not sent by its tool', async t => {
  const site = await serveSite(t, { prepare: booking() })
  const p = await openPage(t, site.origin + '/account/')
  await p.evaluate(
    `document.querySelector('[data-t=book] [type=submit]').disabled = true; 0`,
  )
  assert.deepEqual(await call(p, 'book', { password: 'R' }), {
    ok: false,
    reason: 'not-ready',
  })
  assert.deepEqual(saves(site), [])
})

test('a second call on a list that is reading is busy, and the first gets its rows', async t => {
  const site = await serveSite(t, { delay: { '/items?q=a': 700 } })
  const p = await openPage(t, site.origin + '/')
  await items(p, site)
  const from = site.backend.calls.length
  const got = await p.evaluate<string[]>(
    `Promise.all([${calling('filterItems', { q: 'a' })}, new Promise(r => setTimeout(r, 200)).then(() => ${calling('filterItems', { q: 'b' })})])`,
  )
  assert.deepEqual(got.map(parse), [{ state: 'ready' }, failed('busy')])
  assert.deepEqual(
    site.backend.calls.slice(from).map(c => c.path),
    ['/items?q=a'],
  )
})

/** `books`, whose tool returns site values, in a form that hides itself once it is sent. */
const returning = (tool: object, source = 'save', path?: string) =>
  booking(
    {
      tool: {
        name: 'book',
        description: 'Books.',
        returns: ['ref', 'why'],
        ...tool,
      },
      required: false,
      state: [{ name: 'sent', values: 'on-off', initial: 'off' }],
      style: {
        base: {},
        when: [{ state: 'sent', is: 'on', decl: { hidden: true } }],
      },
      live: {
        source,
        load: 'submit',
        send: { password: { field: 'password' } },
        then: [
          { store: 'ref', field: 'password' },
          { show: 'sent', is: 'on' },
          ...(path ? [{ goTo: path }] : []),
        ],
        else: [{ store: 'why', field: 'error' }],
      },
    },
    source,
  )

test('a form that hides itself answers with the values its reply stored, and a refusal with the reason only', async t => {
  const site = await serveSite(t, { prepare: returning({}) })
  const p = await openPage(t, site.origin + '/account/')
  assert.deepEqual(await call(p, 'book', { password: 'R-42' }), {
    state: 'ready',
    values: { ref: 'R-42' },
  })
  assert.equal(
    await p.evaluate(
      `document.querySelector('form [data-key=guests]').checkVisibility()`,
    ),
    false,
  )
  const bad = await serveSite(t, { prepare: returning({}, 'login') })
  await go(p, bad.origin + '/account/')
  assert.deepEqual(await call(p, 'book', { password: 'bad' }), {
    state: 'error',
    values: { why: 'no' },
  })
})

/**
 * The five minutes of an open call end when a test says so: `opened` holds what the timer of each would run. A call sets it once its form
 * waits, so its length also says that. The scripts take `setTimeout` as they start.
 */
const MINUTES = `{const real = setTimeout; window.opened = []; window.setTimeout = (f, ms, ...a) => ms === 3e5 ? opened.push(f) : real(f, ms, ...a)}`

test('a form that waits answers what came back after the visitor’s press, and a later call ends the one before it', async t => {
  const site = await serveSite(t, {
    prepare: returning({ confirm: 'visitor' }),
  })
  const p = await openPage(t, site.origin + '/account/', MINUTES)
  const start = (name: string, password: string) =>
    p.evaluate(
      `window.${name} = null; ${calling('book', { password })}.then(r => { window.${name} = r }); 0`,
    )
  const got = async (name: string) =>
    parse((await p.evaluate<string | null>(`window.${name}`)) ?? 'null')
  await start('first', 'R-1')
  await sleep(300)
  assert.equal(await got('first'), null, 'answered before the press')
  assert.deepEqual(saves(site), [])
  await start('second', 'R-2')
  await untilTrue(p, `window.first !== null`)
  assert.deepEqual(await got('first'), { pending: 'visitor' })
  await sleep(200)
  assert.equal(await got('second'), null)
  await p.evaluate(send)
  await untilTrue(p, `window.second !== null`)
  assert.deepEqual(await got('second'), {
    state: 'ready',
    values: { ref: 'R-2' },
  })
  assert.deepEqual(saves(site), [{ password: 'R-2' }])
  // no press in five minutes
  await p.evaluate(
    `document.querySelector('[data-t=book]').setAttribute('data-s-sent', 'off')`,
  )
  await until(
    async () => (await names(p)).includes('book'),
    'book is not listed again',
  )
  await start('third', 'R-3')
  await untilTrue(p, `opened.length === 3`)
  await p.evaluate(`opened[2]()`)
  await untilTrue(p, `window.third !== null`)
  assert.deepEqual(await got('third'), { pending: 'visitor' })
  assert.equal(saves(site).length, 1)
})

test('an open call ends when its page goes or its time is over, and says that a form was sent once the visitor has sent it', async t => {
  const site = await serveSite(t, {
    // no answer while the test runs
    delay: { '/save': 60_000 },
    prepare: returning({ confirm: 'visitor' }),
  })
  const p = await openPage(t, site.origin + '/account/', MINUTES)
  const start = () => {
    calls++
    return p.evaluate(
      `window.first = null; ${calling('book', { password: 'R-1' })}.then(r => { window.first = r }); 0`,
    )
  }
  const answer = async () => {
    await untilTrue(p, `window.first !== null`)
    return parse(await p.evaluate<string>(`window.first`))
  }
  const to = (path: string) =>
    p.evaluate(
      `[...document.querySelectorAll('a')].find(a => a.pathname.replace(/\\/$/, '') === '${path}').click()`,
    )
  let calls = 0
  const waits = () => untilTrue(p, `opened.length === ${calls}`)
  const listed = () =>
    until(async () => (await names(p)).includes('book'), 'book is not listed')
  const unknown = { ok: false, reason: 'timeout', sent: true }

  await start()
  await waits()
  await to('/about')
  assert.deepEqual(await answer(), { pending: 'visitor' })
  assert.deepEqual(saves(site), [])

  await p.evaluate(`history.back()`)
  await listed()
  await start()
  await waits()
  await p.evaluate(send)
  await until(() => saves(site).length === 1, 'the press sent nothing')
  await to('/about')
  assert.deepEqual(await answer(), unknown)
  assert.equal(saves(site).length, 1)

  await p.evaluate(`history.back()`)
  await listed()
  await start()
  await waits()
  await p.evaluate(send)
  await until(() => saves(site).length === 2, 'the press sent nothing')
  await p.evaluate(`opened.at(-1)()`)
  assert.deepEqual(await answer(), unknown)
})

/** The booking form, which waits and also sends the value `chosen` that a row's button sets, and `inSheet` stands in the sheet that the button opens. */
const ofRow =
  (inSheet: boolean, source = 'save') =>
  async (dir: string) => {
    await returning({ confirm: 'visitor' }, source)(dir)
    await edit(dir, 'site.json', ['values', 99], {
      name: 'chosen',
      type: 'text',
      initial: 'first',
      keep: 'view',
    })
    await writeFile(
      join(dir, 'data/pg.json'),
      JSON.stringify({
        fields: { title: 'text' },
        rows: [{ title: 'A' }, { title: 'B' }],
      }),
    )
    const file = 'pages/account.json'
    const at = findNodeAtLocation(
      parseTree(await readFile(join(dir, file), 'utf8'))!,
      ['root', 'children'],
    )!.children!
    const n = at.findIndex(c => getNodeValue(c).id === 'bookform')
    const book = getNodeValue(at[n]!)
    book.live.send.code = { value: 'chosen' }
    book.children.unshift({
      id: 'told',
      kind: 'text',
      props: {
        level: 'p',
        runs: [{ text: '', bind: { from: 'value', field: 'chosen' } }],
      },
    })
    if (inSheet) await edit(dir, file, ['root', 'children', n], undefined)
    else await edit(dir, file, ['root', 'children', n], book)
    await edit(dir, file, ['root', 'children', 99], {
      id: 'sheet',
      kind: 'column',
      each: 'pg',
      props: { layer: 'dialog', closedBy: 'any', labelledBy: 'sheeth' },
      children: [
        {
          id: 'sheeth',
          kind: 'text',
          props: {
            level: 'h2',
            runs: [{ text: '', bind: { from: 'item', field: 'title' } }],
          },
        },
        ...(inSheet ? [book] : []),
      ],
    })
    await edit(dir, file, ['root', 'children', 99], {
      id: 'picks',
      kind: 'list',
      repeat: { source: 'pg', max: 5 },
      children: [
        {
          id: 'pick',
          kind: 'column',
          children: [
            {
              id: 'pickgo',
              kind: 'button',
              props: { label: 'Choose', opens: 'sheet', command: 'show-modal' },
              on: [
                {
                  on: 'click',
                  do: { value: 'chosen', to: { from: 'item', field: 'title' } },
                },
              ],
            },
          ],
        },
      ],
    })
  }
const pickRow = (n: number) =>
  `[...document.querySelectorAll('main li button')][${n}].click()`

test('a site value that changes while a form waits is no press: the call never says that the form was sent', async t => {
  const site = await serveSite(t, { prepare: ofRow(false) })
  const p = await openPage(t, site.origin + '/account/', MINUTES)
  await p.evaluate(
    `window.first = null; ${calling('book', { password: 'R-1' })}.then(r => { window.first = r }); 0`,
  )
  await untilTrue(p, `opened.length === 1`)
  await p.evaluate(
    `window.wrote = []; new MutationObserver(() => wrote.push(document.querySelector('[data-t=book]').getAttribute('data-s-live'))).observe(document.querySelector('[data-t=book]'), { attributeFilter: ['data-s-live'] }); 0`,
  )
  await p.evaluate(pickRow(1))
  await untilTrue(
    p,
    `document.querySelector('[data-t=book] p').textContent === 'B'`,
  )
  await p.evaluate(`document.querySelector('dialog').close()`)
  await sleep(200)
  assert.deepEqual(await p.evaluate(`wrote`), ['loading'])
  // the visitor's own press of a row is not held
  assert.equal(
    await p.evaluate(
      `document.querySelectorAll('main li button[aria-disabled]').length`,
    ),
    0,
  )
  assert.deepEqual(await call(p, 'saveAccount', { title: '' }), BUSY)
  await p.evaluate(`opened[0]()`)
  await untilTrue(p, `window.first !== null`)
  assert.deepEqual(parse(await p.evaluate<string>(`window.first`)), {
    pending: 'visitor',
  })
  assert.deepEqual(saves(site), [])
  await p.evaluate(send)
  await until(() => saves(site).length, 'the press sent nothing')
  assert.deepEqual(saves(site), [{ password: 'R-1', code: 'B' }])
})

for (const twice of ['a double click', 'Enter twice'])
  test(`${twice} on a slow send is one press: the call hears its answer, and the tools are free after it`, async t => {
    const site = await serveSite(t, {
      delay: { '/save': 1500 },
      prepare: returning({ confirm: 'visitor' }),
    })
    const p = await openPage(t, site.origin + '/account/', MINUTES)
    await p.evaluate(
      `window.first = null; ${calling('book', { password: 'R-1' })}.then(r => { window.first = r }); 0`,
    )
    await untilTrue(p, `opened.length === 1`)
    await p.evaluate(
      `document.querySelector('[data-t=book] [data-key=password]').focus()`,
    )
    for (let n = 0; n < 2; n++) {
      if (twice === 'Enter twice') {
        await p.key('Enter', true)
        await p.key('Enter', false)
      } else await p.evaluate(send)
      await sleep(80)
    }
    assert.equal(await p.evaluate(`window.first`), null)
    assert.deepEqual(await call(p, 'book', { password: 'x' }), failed('busy'))
    await untilTrue(p, `window.first !== null`)
    assert.deepEqual(parse(await p.evaluate<string>(`window.first`)), {
      state: 'ready',
      values: { ref: 'R-1' },
    })
    assert.deepEqual(saves(site), [{ password: 'R-1' }])
    assert.notDeepEqual(await call(p, 'saveAccount', { title: '' }), BUSY)
    assert.equal(
      await p.evaluate(`document.querySelector('[data-t=book]')._s`),
      false,
    )
  })

for (const [what, source, inSheet] of [
  ['an error, the form in the sheet of the row', 'save', true],
  ['an error, the form on the page', 'save', false],
  ['a GET on its way, which that ends', 'items', false],
] as const)
  test(`the visitor picks another row after ${what}: the tool of the form is free again`, async t => {
    const site = await serveSite(t, {
      delay: { '/items': 1500 },
      prepare: ofRow(inSheet, source),
    })
    const p = await openPage(
      t,
      site.origin + '/',
      // an address of the server that fails once
      `${MINUTES}; { const real = fetch; window.fetch = (u, o) => window.failing && /save/.test(u) ? (failing = 0, Promise.resolve(new Response('{"error":"no"}', { status: 500 }))) : real(u, o) }`,
    )
    if (source === 'items') await signIn(p, site.origin)
    await go(p, site.origin + '/account/')
    const start = async (name: string, password: string) => {
      await until(
        async () => (await names(p)).includes('book'),
        'book is not listed',
      )
      await p.evaluate(
        `window.${name} = null; ${calling('book', { password })}.then(r => { window.${name} = r }); 0`,
      )
    }
    const state = () => p.evaluate(attr('[data-t=book]', 'data-s-live'))
    if (inSheet) await p.evaluate(pickRow(0))
    await start('first', 'R-1')
    await untilTrue(p, `opened.length === 1`)
    await p.evaluate(`window.failing = 1; ${send}`)
    if (source === 'save') {
      await untilTrue(p, `window.first !== null`)
      assert.equal(await state(), 'error')
    } else {
      await sleep(200)
      // the form is busy while its own request is on its way
      assert.deepEqual(await call(p, 'book', { password: 'x' }), failed('busy'))
    }
    if (inSheet) await p.evaluate(`document.querySelector('dialog').close()`)
    await p.evaluate(pickRow(1))
    if (!inSheet) await p.evaluate(`document.querySelector('dialog').close()`)
    await until(async () => (await state()) === 'loading', 'not as built')
    await start('second', 'R-2')
    await untilTrue(p, `opened.length === 2 || window.second !== null`)
    assert.equal(await p.evaluate(`window.second`), null)
    // and the visitor's press sends it, and is its answer
    await p.evaluate(send)
    await untilTrue(p, `window.second !== null`)
    assert.equal(
      (parse(await p.evaluate<string>(`window.second`)) as { state: string })
        .state,
      'ready',
    )
  })

test('a waiting form in a sheet that another row opens is empty again: the call ends as not sent, and nothing waits', async t => {
  const site = await serveSite(t, { prepare: ofRow(true) })
  const p = await openPage(t, site.origin + '/account/', MINUTES)
  const shut = `document.querySelector('dialog').close()`
  await p.evaluate(pickRow(0))
  await until(
    async () => (await names(p)).includes('book'),
    'book is not listed',
  )
  await p.evaluate(
    `window.first = null; ${calling('book', { password: 'R-1' })}.then(r => { window.first = r }); 0`,
  )
  await untilTrue(p, `opened.length === 1`)
  // the same row again: the words are still there, and still wait
  await p.evaluate(shut)
  await p.evaluate(pickRow(0))
  await sleep(300)
  assert.equal(await p.evaluate(`window.first`), null)
  await p.evaluate(shut)
  await p.evaluate(pickRow(1))
  await untilTrue(p, `window.first !== null`)
  assert.deepEqual(parse(await p.evaluate<string>(`window.first`)), {
    pending: 'visitor',
  })
  assert.equal(
    await p.evaluate(
      `document.querySelector('dialog [data-key=password]').value`,
    ),
    '',
  )
  assert.deepEqual(
    saves(site).filter(b => 'code' in (b as object)),
    [],
  )
  // the visitor's own form for the new row sends as ever
  await p.evaluate(
    `{const i = document.querySelector('dialog [data-key=password]'); i.value = 'mine'; i.dispatchEvent(new Event('input', { bubbles: true }))}`,
  )
  await p.evaluate(send)
  await until(
    () => saves(site).some(b => (b as { code?: string }).code === 'B'),
    'the visitor’s press sent nothing',
  )
})

test('a link’s tool answers the address it goes to, and a button’s command opens its layer', async t => {
  const button = (id: string, props: object) => ({
    id,
    kind: 'button',
    props: { label: id, ...props },
    tool: { name: id, description: 'Presses it.' },
  })
  const site = await serveSite(t, {
    prepare: async dir => {
      for (const node of [
        button('leave', { link: { page: '/items' } }),
        button('menu', { opens: 'layer', command: 'toggle-popover' }),
        {
          id: 'layer',
          kind: 'column',
          props: { layer: 'popover-auto' },
          children: [button('part', { link: { url: '#w-leave' } })],
        },
      ])
        await edit(dir, 'pages/account.json', ['root', 'children', 99], node)
    },
  })
  const p = await openPage(t, site.origin + '/account/')
  const listed = async () => (await names(p)).includes('part')
  assert.equal(await listed(), false)
  assert.deepEqual(await call(p, 'menu'), {})
  await until(listed, 'the tool in the open layer is not listed')
  assert.deepEqual(await call(p, 'part'), { goTo: '#w-leave' })
  assert.equal(await p.evaluate('location.hash'), '#w-leave')
  // held: this test's caller lives in the page, and a fast server can end it before its answer is read
  await p.evaluate(
    `addEventListener('click', e => e.preventDefault(), { once: true })`,
  )
  assert.deepEqual(await call(p, 'leave'), { goTo: '/items' })
  await p.evaluate(`${calling('leave', {})}; 0`)
  await until(
    () =>
      p.evaluate<boolean>(`location.pathname === '/items'`).catch(() => false),
    'the link was not followed',
  )
})

/** The sample's chart with `acts` in its node, and changes to its files. */
const charting =
  (acts: unknown[], files: Record<string, (text: string) => string> = {}) =>
  async (dir: string) => {
    const all = {
      ...files,
      'pages/items.json': (text: string) =>
        text.replace(
          '"acts": ["highlight"]',
          `"acts": ${JSON.stringify(acts)}`,
        ),
    }
    for (const [path, change] of Object.entries(all)) {
      const before = await readFile(join(dir, path), 'utf8')
      const after = change(before)
      assert.notEqual(after, before, path)
      await writeFile(join(dir, path), after)
    }
  }

test('an act with another name on the page reaches the island under its own', async t => {
  const site = await serveSite(t, {
    prepare: charting([{ act: 'highlight', name: 'mark_row' }]),
  })
  const p = await openPage(t, site.origin + '/')
  await items(p, site)
  assert.ok(!(await names(p)).includes('highlight'))
  assert.deepEqual(await run(p, 'mark_row', { row: 0 }), { found: true })
})

test('an island that stays through a change of page has the tools of the page that is shown', async t => {
  const site = await serveSite(t, {
    prepare: async dir => {
      await charting([{ act: 'highlight', name: 'on_items' }], {
        'islands/chart.json': text =>
          text.replace('"budget": 700', '"persistent": true, "budget": 700'),
      })(dir)
      // the account page has the chart too, with no acts
      const account = join(dir, 'pages/account.json')
      const was = await readFile(account, 'utf8')
      const now = was.replace(
        /"kind": "island",/,
        '$&"acts": [{ "act": "highlight", "name": "on_account" }],',
      )
      assert.notEqual(now, was)
      await writeFile(account, now)
      await edit(dir, 'pages/about.json', ['root', 'children', 99], {
        id: 'chart3',
        kind: 'island',
        props: { island: 'chart' },
      })
    },
  })
  const p = await openPage(t, site.origin + '/account/')
  const has = (...want: string[]) =>
    until(
      async () =>
        (await names(p)).filter(n => /^on_/.test(n)).join() === want.join(),
      `not ${want.join()}`,
    )
  const to = (path: string) =>
    p.evaluate(
      `[...document.querySelectorAll('a')].find(a => a.pathname.replace(/\\/$/, '') === '${path}').click()`,
    )
  await has('on_account')
  await p.evaluate(`window.mark = document.querySelector('[data-n-keep]'); 0`)
  for (const [path, ...want] of [
    ['/items', 'on_items'],
    ['/about'],
    ['/account', 'on_account'],
  ] as const) {
    await to(path)
    await has(...want)
    assert.ok(
      await p.evaluate(
        `window.mark === document.querySelector('[data-n-keep]')`,
      ),
      `${path}: the island did not stay`,
    )
  }
})

test('an act of the moment has the hints of its own class, also where the island’s act only reads', async t => {
  const site = await serveSite(t, {
    prepare: charting([{ act: 'panel', name: 'quiz' }], {
      'islands/chart.json': text =>
        text.replace(
          '"acts": [',
          '"acts": [{ "name": "panel", "description": "What it can do now.", "class": "read", "changes": true },',
        ),
    }),
  })
  const p = await openPage(t, site.origin + '/')
  await items(p, site)
  const list = [
    { name: 'look', description: 'Looks' },
    { name: 'buy', description: 'Buys', class: 'send' },
    { name: 'buy', description: 'Buys again' },
    { name: 'turn', description: 'Turns', class: 'page' },
    // a word that is no class, and inputs no call could fit
    { name: 'odd', description: 'D', class: 'Send' },
    ...[{ type: 'integer' }, { type: 'array' }, {}].map(n => ({
      name: 'odd',
      description: 'D',
      input: { properties: { n } },
    })),
  ]
  await p.evaluate(
    `document.querySelector('[data-i=chart]').setAttribute('data-acts', ${JSON.stringify(JSON.stringify(list))})`,
  )
  await until(
    async () => (await names(p)).includes('quiz.buy'),
    'quiz.buy is not listed',
  )
  assert.deepEqual(
    await p.evaluate(
      `document.modelContext.getTools().then(all => all.filter(t => t.name.startsWith('quiz')).map(t => [t.name, !!t.annotations.readOnlyHint, !!t.annotations.consequentialHint]).sort())`,
    ),
    [
      ['quiz.buy', false, true],
      ['quiz.look', true, false],
      ['quiz.turn', false, false],
    ],
  )
  // the browser would keep the first of two, so the table is what tells
  assert.deepEqual(
    await p.evaluate(
      `JSON.parse(document.getElementById('culm-tools').textContent).map(e => e.n).filter(n => n?.startsWith('quiz')).sort()`,
    ),
    ['quiz.buy', 'quiz.look', 'quiz.turn'],
  )
})

test('an island offers the acts of the moment: listed, called, refused by their own input, and gone when they are', async t => {
  const site = await serveSite(t, {
    prepare: charting([{ act: 'panel', name: 'quiz' }, 'highlight'], {
      'islands/chart.json': text =>
        text.replace(
          '"acts": [',
          '"acts": [{ "name": "panel", "description": "What it can do now.", "class": "send", "changes": true },',
        ),
      'islands/chart.js': text =>
        text.replace(
          "if (name != 'highlight') return",
          "if (name == 'panel') { e.preventDefault(); return reply({ item: e.detail.item, input }) }\n    if (name != 'highlight') return",
        ),
    }),
  })
  const p = await openPage(t, site.origin + '/')
  await items(p, site)
  const quiz = async () =>
    (await names(p)).filter(n => n.startsWith('quiz')).sort()
  const offer = (list: unknown) =>
    p.evaluate(
      `document.querySelector('[data-i=chart]').setAttribute('data-acts', ${JSON.stringify(typeof list === 'string' ? list : JSON.stringify(list))})`,
    )
  const now = async (...want: string[]) =>
    until(
      async () => (await quiz()).join() === want.join(),
      `not listed: ${want.join()}`,
    )
  // the act itself is no tool, and nothing is offered before the island says so
  assert.deepEqual(await quiz(), [])
  const n = { type: 'number', minimum: 0, maximum: 90 }
  await offer([
    { name: 'pick', description: 'Answer: Vega' },
    {
      name: 'angle',
      description: 'Set the angle',
      input: { properties: { n }, required: ['n'] },
    },
    { name: 'read', description: 'What it shows', class: 'read' },
    // none of these is a tool, and the rest stay
    null,
    'x',
    { name: 'mute' },
    { description: 'No name' },
    { name: 5, description: 'A number' },
    { name: 'mute', description: ' ' },
    { name: 'a b', description: 'A name with a space' },
    { name: 'a"]', description: 'A name that breaks a selector' },
    { name: 'x'.repeat(100), description: 'A long name' },
    { name: 'pick', description: 'The same name again' },
    { name: 'odd', description: 'D', input: 'n' },
    { name: 'odd', description: 'D', input: { properties: [n] } },
    { name: 'odd', description: 'D', input: { properties: { n: null } } },
    { name: 'odd', description: 'D', input: { properties: {}, required: 'n' } },
    {
      name: 'odd',
      description: 'D',
      input: { properties: { n: { enum: 1 } } },
    },
    {
      name: 'odd',
      description: 'D',
      input: { properties: { n: { type: 'string', enum: false } } },
    },
  ])
  await now('quiz.angle', 'quiz.pick', 'quiz.read')
  assert.deepEqual(
    await p.evaluate(
      `document.modelContext.getTools().then(all => all.filter(t => t.name.startsWith('quiz')).map(t => [t.name, t.description, !!t.annotations.readOnlyHint, !!t.annotations.consequentialHint, !!t.annotations.untrustedContentHint]).sort())`,
    ),
    [
      ['quiz.angle', 'Set the angle', false, true, true],
      ['quiz.pick', 'Answer: Vega', false, true, true],
      ['quiz.read', 'What it shows', true, false, true],
    ],
  )
  assert.deepEqual(await call(p, 'quiz.pick'), { item: 'pick', input: {} })
  assert.deepEqual(await call(p, 'quiz.angle', { n: 45 }), {
    item: 'angle',
    input: { n: 45 },
  })
  for (const bad of [{ n: 91 }, { n: '4' }, {}])
    assert.deepEqual(await call(p, 'quiz.angle', bad), failed('invalid', 'n'))
  // the act it always has is still there
  assert.deepEqual(await call(p, 'highlight', { row: 0 }), { found: true })
  await offer([{ name: 'next', description: 'The next question' }])
  await now('quiz.next')
  for (const none of ['not json', '{}', 'null', []]) {
    await offer(none)
    await now()
  }
  assert.ok((await names(p)).includes('highlight'))
})

test('an act with a condition and a name of its own comes and goes with the value, beside the acts of the moment', async t => {
  const site = await serveSite(t, {
    prepare: async dir => {
      await charting(
        [
          { act: 'panel', name: 'quiz' },
          {
            act: 'highlight',
            name: 'mark_row',
            when: { state: 'site.open', is: 'yes' },
          },
        ],
        {
          'islands/chart.json': text =>
            text.replace(
              '"acts": [',
              '"acts": [{ "name": "panel", "description": "What it can do now.", "class": "send", "changes": true },',
            ),
        },
      )(dir)
      await edit(dir, 'site.json', ['values', 99], {
        name: 'open',
        type: 'text',
        initial: 'no',
        keep: 'view',
      })
    },
  })
  const p = await openPage(t, site.origin + '/')
  await items(p, site)
  const has = (...want: string[]) =>
    until(
      async () =>
        (await names(p))
          .filter(n => /^(quiz|mark_row|highlight)/.test(n))
          .sort()
          .join() === want.join(),
      `not listed: ${want.join()}`,
    )
  const open = (v: string) => p.evaluate(`__culm.set('open', '${v}'); 0`)
  const offer = (...list: string[]) =>
    p.evaluate(
      `document.querySelector('[data-i=chart]').setAttribute('data-acts', ${JSON.stringify(JSON.stringify(list.map(name => ({ name, description: 'D' }))))})`,
    )
  await has()
  await offer('one')
  await has('quiz.one')
  await open('yes')
  await has('mark_row', 'quiz.one')
  assert.deepEqual(await run(p, 'mark_row', { row: 0 }), { found: true })
  await offer('two')
  await has('mark_row', 'quiz.two')
  await open('no')
  await has('quiz.two')
  // what the island offers next does not bring back the act that is off
  await offer('three')
  await has('quiz.three')
})

test('a tool on the button of a row finds the row by its field, presses it and answers once what it loads has settled', async t => {
  const rows = (id: string, name: string, source: object, load?: string) => ({
    id,
    kind: 'list',
    ...source,
    children: [
      {
        id: `${id}row`,
        kind: 'column',
        children: [
          {
            id: `${id}go`,
            kind: 'button',
            props: { label: 'Choose' },
            bind: { disabled: { from: 'item', field: 'full' } },
            tool: { name, description: 'Chooses one by its title.' },
            on: [
              {
                on: 'click',
                do: { value: 'chosen', to: { from: 'item', field: 'title' } },
              },
              ...(load ? [{ on: 'click', do: { load } }] : []),
            ],
          },
        ],
      },
    ],
  })
  const site = await serveSite(t, {
    delay: { '/save': 150 },
    prepare: async dir => {
      await writeFile(
        join(dir, 'data/pg.json'),
        JSON.stringify({
          fields: { title: 'text', full: 'boolean' },
          rows: [
            { title: 'One "a"', full: false },
            { title: 'Two', full: true },
            { title: 'Three', full: false },
          ],
        }),
      )
      await edit(dir, 'site.json', ['values', 9], {
        name: 'chosen',
        type: 'text',
        initial: '',
        keep: 'view',
      })
      await writeFile(
        join(dir, 'data/lg.json'),
        JSON.stringify({
          fields: { title: 'text', full: 'boolean' },
          rows: ['x'.repeat(201), 'Short'].map(title => ({
            title,
            full: false,
          })),
        }),
      )
      await writeFile(
        join(dir, 'data/tw.json'),
        JSON.stringify({
          fields: { title: 'text', full: 'boolean' },
          rows: ['Same', 'Same', 'Own'].map(title => ({ title, full: false })),
        }),
      )
      for (const node of [
        rows('twins', 'chooseTwin', { repeat: { source: 'tw' } }, 'book'),
        rows('wordy', 'chooseLong', { repeat: { source: 'lg' } }, 'book'),
        rows('still', 'choose', { repeat: { source: 'pg' } }, 'book'),
        rows('plain', 'mark', { repeat: { source: 'pg' } }),
        {
          id: 'only',
          kind: 'button',
          props: { label: 'Only three' },
          on: [
            {
              on: 'click',
              do: { filter: 'still', field: 'title', is: 'Three' },
            },
          ],
        },
        {
          id: 'book',
          kind: 'column',
          live: {
            source: 'save',
            load: 'trigger',
            send: { code: { value: 'chosen' } },
          },
          children: [
            {
              id: 'booked',
              kind: 'text',
              props: { level: 'p', runs: [{ text: 'Booked' }] },
            },
          ],
        },
      ])
        await edit(dir, 'pages/items.json', ['root', 'children', 99], node)
    },
  })
  const p = await openPage(t, site.origin + '/items/', NO_TEN)
  const invalid = { ok: false, reason: 'invalid', field: 'title' }
  const sent = () =>
    site.backend.calls.filter(c => c.path === '/save').map(c => c.body)

  assert.equal((await names(p)).filter(n => n === 'choose').length, 1)
  assert.deepEqual(
    await p.evaluate(
      `document.modelContext.getTools().then(all => [all.find(t => t.name === 'choose').inputSchema].map(s => typeof s === 'string' ? JSON.parse(s) : s)[0].properties.title.enum)`,
    ),
    ['One "a"', 'Two', 'Three'],
  )
  assert.deepEqual(await call(p, 'choose', { title: 'One "a"' }), {
    state: 'ready',
  })
  assert.deepEqual(sent(), [{ code: 'One "a"' }])
  // one at a time: a second call while the first is on its way
  assert.deepEqual(
    await p.evaluate(
      `Promise.all([${calling('choose', { title: 'Three' })}, ${calling('choose', { title: 'One "a"' })}]).then(all => all.map(x => JSON.parse(x)))`,
    ),
    [{ state: 'ready' }, { ok: false, reason: 'busy' }],
  )
  assert.deepEqual(sent().slice(1), [{ code: 'Three' }])
  assert.deepEqual(await call(p, 'choose', { title: 'Two' }), {
    ok: false,
    reason: 'not-ready',
  })
  // no such row, no row said, one that a filter has put away
  for (const input of [{ title: 'Nine' }, {}, { title: 3 }])
    assert.deepEqual(await call(p, 'choose', input), invalid)
  await p.evaluate(`document.querySelector('[data-r-do]').click()`)
  assert.deepEqual(await call(p, 'choose', { title: 'One "a"' }), invalid)
  assert.equal(sent().length, 2)
  // a word too long for a click: its button does nothing, so the call says why
  assert.deepEqual(await call(p, 'chooseLong', { title: 'x'.repeat(201) }), {
    ok: false,
    reason: 'too-long',
    field: 'title',
  })
  assert.deepEqual(await call(p, 'chooseLong', { title: 'y' }), invalid)
  assert.equal(sent().length, 2)
  assert.deepEqual(await call(p, 'chooseLong', { title: 'Short' }), {
    state: 'ready',
  })
  // two rows with one title: which is meant only the visitor can say, until one of them is put away
  const twin = () => call(p, 'chooseTwin', { title: 'Same' })
  assert.deepEqual(await twin(), { ok: false, reason: 'many', field: 'title' })
  assert.equal(sent().length, 3)
  await p.evaluate(
    `document.querySelector('[data-t~=chooseTwin]').children[0].hidden = true; 0`,
  )
  assert.deepEqual(await twin(), { state: 'ready' })
  // a button that is not displayed is not pressed
  await p.evaluate(
    `document.querySelectorAll('[data-r-tool=chooseTwin]')[2].style.display = 'none'; 0`,
  )
  assert.deepEqual(await call(p, 'chooseTwin', { title: 'Own' }), {
    ok: false,
    reason: 'not-ready',
  })
  assert.equal(sent().length, 4)
  // put away by a style, a row is no twin either
  await p.evaluate(
    `{const r = document.querySelector('[data-t~=chooseTwin]').children[0]; r.hidden = false; r.style.display = 'none'}`,
  )
  assert.deepEqual(await twin(), { state: 'ready' })
  // another request took the place of the call's own: what came of it is not known
  assert.deepEqual(
    await p.evaluate(
      `{const r = ${calling('mark', { title: 'Three' })}.then(() => ${calling('chooseTwin', { title: 'Same' })}); setTimeout(() => document.querySelector('[data-l*=save]').setAttribute('data-s-live', 'loading'), 60); r.then(x => JSON.parse(x))}`,
    ),
    { ok: false, reason: 'timeout' },
  )
  // with nothing to load there is nothing to tell, once the write that sent the value has its answer: until then no press changes it
  await until(
    async () =>
      !('reason' in ((await call(p, 'mark', { title: 'Three' })) as object)),
    'the row is still busy',
  )
  assert.deepEqual(await call(p, 'mark', { title: 'Three' }), {})
  assert.equal(
    await p.evaluate(`document.documentElement.getAttribute('data-v-chosen')`),
    'Three',
  )
})

test('a tool on the button of a live row presses the row the answer brought, and says one is switched off', async t => {
  const site = await serveSite(t, {
    prepare: async dir => {
      await edit(dir, 'site.json', ['values', 9], {
        name: 'chosen',
        type: 'text',
        initial: '',
        keep: 'view',
      })
      await edit(dir, 'pages/items.json', ['root', 'children', 99], {
        id: 'book',
        kind: 'column',
        live: {
          source: 'save',
          load: 'trigger',
          send: { code: { value: 'chosen' } },
        },
        children: [
          {
            id: 'booked',
            kind: 'text',
            props: { level: 'p', runs: [{ text: 'Booked' }] },
          },
        ],
      })
      await edit(dir, 'pages/items.json', ['root', 'children', 99], {
        id: 'orders',
        kind: 'list',
        repeat: { source: 'feed', max: 10 },
        live: { source: 'items', load: 'view', rows: 'rows' },
        children: [
          {
            id: 'order',
            kind: 'column',
            children: [
              {
                id: 'take',
                kind: 'button',
                props: { label: 'Take' },
                tool: { name: 'take', description: 'Takes one by its title.' },
                on: [
                  {
                    on: 'click',
                    do: {
                      value: 'chosen',
                      to: { from: 'item', field: 'title' },
                    },
                  },
                  { on: 'click', do: { load: 'book' } },
                ],
              },
            ],
          },
        ],
      })
    },
  })
  const p = await openPage(t, site.origin + '/items/')
  await signIn(p, site.origin)
  await go(p, site.origin + '/items/')
  await until(
    async () => (await names(p)).includes('take'),
    'the tool of a live row is not listed',
  )
  assert.deepEqual(await call(p, 'take', { title: 'item /0/1' }), {
    state: 'ready',
  })
  assert.deepEqual(site.backend.calls.at(-1)!.body, { code: 'item /0/1' })
  // a live row sets its value as it is, so a long one can be chosen too
  const long = 'x'.repeat(201)
  await p.evaluate(
    `document.querySelectorAll('[data-r-tool=take]')[2].closest('[data-r]')._R.title = '${long}'`,
  )
  assert.deepEqual(await call(p, 'take', { title: long }), { state: 'ready' })
  assert.deepEqual(site.backend.calls.at(-1)!.body, { code: long })
  assert.deepEqual(await call(p, 'take', { title: 'item /0/9' }), {
    ok: false,
    reason: 'invalid',
    field: 'title',
  })
  for (const off of [
    `ariaDisabled = 'true'`,
    `ariaDisabled = null, b.closest('[data-r]').inert = true`,
    `closest('[data-r]').inert = false, b.disabled = true`,
  ]) {
    await p.evaluate(
      `{const b = document.querySelectorAll('[data-r-tool=take]')[0]; b.${off}}`,
    )
    assert.deepEqual(
      await call(p, 'take', { title: 'item /0/0' }),
      { ok: false, reason: 'not-ready' },
      off,
    )
  }
})

test('pages with tools change in place: the old page’s tools go before the new ones come, and each script is loaded once', async t => {
  // the same name on two pages, which sets another word on each
  const pick = (id: string, to: string) => ({
    id,
    kind: 'column',
    state: [{ name: 'word', values: ['none', 'a', 'b'], initial: 'none' }],
    children: [
      {
        id: `${id}go`,
        kind: 'button',
        props: { label: 'Pick' },
        tool: { name: 'pick', description: `Picks ${to}.` },
        on: [{ on: 'click', do: { set: 'word', to } }],
      },
    ],
  })
  const site = await serveSite(t, {
    delay: { '/items?q=slow': 900 },
    prepare: async dir => {
      await edit(
        dir,
        'pages/items.json',
        ['root', 'children', 99],
        pick('one', 'a'),
      )
      await edit(
        dir,
        'pages/about.json',
        ['root', 'children', 99],
        pick('two', 'b'),
      )
      await edit(dir, 'pages/about.json', ['root', 'children', 99], {
        id: 'toacc',
        kind: 'button',
        props: { label: 'Account', link: { page: '/account' } },
        tool: { name: 'openAccount', description: 'Opens the account.' },
      })
    },
  })
  const p = await openPage(t, site.origin + '/')
  assert.deepEqual(await names(p), [])
  // one document throughout; every tool that comes or goes is written down
  await p.evaluate(`{
    window.log = []
    const mc = document.modelContext, add = mc.registerTool.bind(mc)
    mc.registerTool = (tool, o) => {
      log.push('+' + tool.name)
      o.signal.addEventListener('abort', () => log.push('-' + tool.name))
      return add(tool, o)
    }
  }`)
  const step = async (path: string, has: string[]) => {
    await p.evaluate(
      `log.length = 0; [...document.querySelectorAll('a')].find(a => a.pathname.replace(/\\/$/, '') === ${JSON.stringify(path)}).click()`,
    )
    await until(
      async () =>
        JSON.stringify((await names(p)).sort()) ===
        JSON.stringify([...has].sort()),
      `${path} does not list ${has.join()}: ${String(await names(p))}`,
    )
    const log = await p.evaluate<string[] | undefined>(`window.log`)
    assert.ok(log, `${path} was loaded in full`)
    return log
  }
  const about = ['sendContact', 'pick', 'openAccount']
  await step('/about', about)
  assert.deepEqual(await call(p, 'pick'), { state: 'b' })
  const log = await step('/items', [
    'filterItems',
    'toggleMenu',
    'openDetails',
    'sortItems',
    'highlight',
    'pick',
  ])
  assert.deepEqual(
    log.slice(0, 3).sort(),
    about.map(n => `-${n}`).sort(),
    'the tools of the page left behind go first',
  )
  assert.deepEqual(await call(p, 'pick'), { state: 'a' })
  // a call on its way when its page goes answers nothing of the new page
  const late = p.evaluate<string>(
    `Promise.race([${calling('filterItems', { q: 'slow' })}.then(String, () => 'gone'), new Promise(r => setTimeout(r, 3000, 'open'))])`,
  )
  await sleep(100)
  await step('/about', about)
  assert.match(await late, /^gone$|^open$|"ok":false/)
  assert.deepEqual(await call(p, 'openAccount'), { goTo: '/account' })
  await until(
    async () => (await names(p)).join() === 'saveAccount',
    'the account page does not list its tool alone',
  )
  await p.evaluate(`history.back()`)
  await until(
    async () => (await names(p)).length === 3,
    'the way back does not list the tools of the page',
  )
  assert.deepEqual(await call(p, 'pick'), { state: 'b' })
  assert.deepEqual(
    await p.evaluate(
      `[...document.scripts].map(s => /agent.*/.exec(s.src)?.[0]).filter(Boolean).sort()`,
    ),
    ['agent-tools.js', 'agent.js'],
  )
  await step('', [])
  // no script and no hash was refused; the backend asks for a sign-in this visitor has not done
  assert.deepEqual(
    p.errors.filter(e => !e.includes('401')),
    [],
  )
})
