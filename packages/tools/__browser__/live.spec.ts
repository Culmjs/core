import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import test, { type TestContext } from 'node:test'
import {
  API_VERSION,
  compilePage,
  createRegistry,
  type Node,
  type SiteDocument,
} from '@culmjs/core'
import { node, siteWith, text } from '../../core/__tests__/kit.ts'
import { openBrowser, type Page } from '../src/measure/browser.ts'
import { until as when, untilPage as until } from './fixtures/until.ts'
import { startBackend, type BackendCall } from './fixtures/backend.ts'

const registry = createRegistry()
registry.use({
  name: 'feed',
  version: 1,
  api: [API_VERSION],
  runs: ['build'],
  trust: 'declarative',
  blocks: [],
  sources: [
    { name: 'feed', fields: { title: 'text', url: 'text' }, sample: [] },
  ],
})
const links = {
  page: (slug: string) => slug,
  file: (id: string) => `/f/${id}`,
  form: () => '/_forms',
}

const field = (id: string, key: string, input?: string): Node => ({
  id,
  kind: 'field',
  name: id,
  slot: {},
  props: { key, ...(input ? { input } : {}) },
})
const button = (id: string, label: string, on: Node['on']): Node => ({
  id,
  kind: 'button',
  name: id,
  slot: {},
  props: { label },
  on,
})
/** A live list: one row holds a title, linked when the row has a `url`. */
const feed = (id: string, source: string, more: Partial<Node> = {}): Node => ({
  id,
  kind: 'list',
  name: id,
  slot: {},
  repeat: { source: 'feed' },
  live: { source, load: 'view', rows: 'rows' },
  children: [
    node(`${id}row`, 'column', [
      text(`${id}t`, '', {
        props: {
          level: 'p',
          runs: [
            {
              text: '',
              bind: { from: 'item', field: 'title' },
              bindHref: { from: 'item', field: 'url' },
            },
          ],
        },
      }),
    ]),
  ],
  ...more,
})
const signIn = (): Node => ({
  id: 'signin',
  kind: 'form',
  name: 'signin',
  slot: {},
  live: {
    source: 'login',
    load: 'submit',
    send: { password: { field: 'pw' } },
    then: [{ store: 'token', field: 'token' }],
  },
  children: [field('pw', 'pw', 'password')],
})

type Rig = {
  p: Page
  origin: string
  api: Awaited<ReturnType<typeof startBackend>>
  /** The requests the service saw whose path starts with `prefix`. */
  calls: (prefix: string) => BackendCall[]
  /** Every request the page's own server got other than the page, the script and the icon. */
  hits: string[]
  /** Every request to the page's own server that was not a GET: method, address and body. */
  posts: string[]
}

/** Builds a page from `children`, serves it as a built page (no dev script) with the live script, and opens it. */
async function open(
  t: TestContext,
  children: Node[],
  more: Partial<SiteDocument> = {},
  delay?: Record<string, number>,
): Promise<Rig> {
  const api = await startBackend({ delay })
  t.after(() => api.close())
  const doc = siteWith(children, {
    backends: [{ name: 'api', url: api.url }],
    liveSources: [
      { name: 'login', backend: 'api', path: '/login', method: 'POST' },
      { name: 'items', backend: 'api', path: '/items' },
      { name: 'save', backend: 'api', path: '/save', method: 'POST' },
      { name: 'html', backend: 'api', path: '/html' },
      { name: 'big', backend: 'api', path: '/big' },
      { name: 'bad', backend: 'api', path: '/bad-link' },
      { name: 'badimg', backend: 'api', path: '/bad-image' },
    ],
    values: [
      {
        name: 'token',
        type: 'text',
        initial: '',
        keep: 'tab',
        secret: { backend: 'api' },
      },
      { name: 'q', type: 'text', initial: '', keep: 'view' },
      { name: 'page', type: 'number', initial: 0, keep: 'view' },
    ],
    ...more,
  })
  const page = compilePage(doc, 'home', {
    registry,
    links,
    data: { rows: { feed: [] } },
  })
  assert.ok(page.ok, JSON.stringify(!page.ok && page.problems))
  const live = page.assets!.find(a => a.path === '_culm/live.js')!
  const hits: string[] = []
  const posts: string[] = []
  const server = createServer((req, res) => {
    if (req.method !== 'GET') {
      let body = ''
      req.on('data', c => (body += c))
      req.on('end', () => posts.push(`${req.method} ${req.url} ${body}`))
    }
    if (!['/', '/_culm/live.js', '/favicon.ico'].includes(req.url!))
      hits.push(req.url!)
    if (req.url === '/_culm/live.js')
      res.setHeader('content-type', 'text/javascript').end(live.content)
    else if (req.url === '/favicon.ico') res.writeHead(204).end()
    else res.setHeader('content-type', 'text/html').end(page.html)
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
  const b = await openBrowser()
  assert.ok(b.ok, JSON.stringify(b))
  t.after(() => b.browser.close())
  const p = await b.browser.newPage()
  t.after(() => p.close())
  await p.unblock()
  await p.setViewport(1280, 900)
  assert.ok((await p.goto(origin, 30_000)).ok)
  return {
    p,
    origin,
    api,
    calls: prefix => api.calls.filter(c => c.path.startsWith(prefix)),
    hits,
    posts,
  }
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
/** The driver has no typing API: set the field and submit its form. */
const fill = (key: string, value: string) =>
  `document.querySelector('[data-key=${key}]').value=${JSON.stringify(value)}`
const submit = (key: string) =>
  `document.querySelector('[data-key=${key}]').form.requestSubmit()`
const click = (label: string) =>
  `[...document.querySelectorAll('button')].find(b=>b.textContent==='${label}').click()`
/** The live node of a source: `data-l` carries its setting. */
const live = (source: string) =>
  `[...document.querySelectorAll('[data-l]')].find(e=>JSON.parse(e.getAttribute('data-l')).source==='${source}')`
const state = (source: string) => `${live(source)}.getAttribute('data-s-live')`
const stored = `JSON.stringify([...Object.entries(sessionStorage),...Object.entries(localStorage)])`

test('scripts_off_sign_in_sends_nothing: Enter in the password field of a live form posts nothing and does not navigate', async t => {
  // a sign-in form has a submit button: that is what lets Enter submit it natively
  const form = signIn()
  form.children!.push(button('go', 'Sign in', undefined))
  const r = await open(t, [form])
  assert.match(
    await r.p.evaluate<string>('document.querySelector("button").outerHTML'),
    /type="submit"/,
  )
  await r.p.setScripts(false)
  assert.ok((await r.p.goto(r.origin, 30_000)).ok)
  assert.equal(await r.p.evaluate('typeof window.__culm'), 'undefined')
  await r.p.evaluate(
    `window.__same=1;const f=document.querySelector('[data-key=pw]');f.value='hunter2';f.focus()`,
  )
  await r.p.key('Enter', true)
  await r.p.key('Enter', false)
  await sleep(500)
  assert.deepEqual(r.posts, [], 'a request carried the password')
  assert.deepEqual(r.hits, [])
  assert.equal(r.calls('/').length, 0)
  // the same document: nothing navigated
  assert.equal(await r.p.evaluate('window.__same'), 1)
  assert.equal(await r.p.evaluate('location.href'), `${r.origin}/`)
})

test('sign_in_then_list: a wrong password shows the error and stores nothing, the right one stores the token', async t => {
  const r = await open(t, [
    signIn(),
    button('load', 'Load', [{ on: 'click', do: { load: 'items' } }]),
    feed('items', 'items', {
      live: { source: 'items', load: 'trigger', rows: 'rows' },
    }),
  ])
  await r.p.evaluate(`${fill('pw', 'nope')};${submit('pw')}`)
  await until(r.p, `${state('login')}==='error'`)
  assert.deepEqual(await r.p.evaluate(stored), '[]')
  assert.equal(
    await r.p.evaluate(`document.documentElement.getAttribute('data-v-token')`),
    'unset',
  )
  await r.p.evaluate(`${fill('pw', 'ok')};${submit('pw')}`)
  await until(
    r.p,
    `document.documentElement.getAttribute('data-v-token')==='set'`,
  )
  assert.equal(await r.p.evaluate(state('login')), 'ready')
  assert.ok((await r.p.evaluate<string>(stored)).includes('t-1'))
  await r.p.evaluate(click('Load'))
  await until(r.p, `${state('items')}==='ready'`)
  const list = r.calls('/items')
  assert.equal(list.length, 1)
  assert.equal(list[0]!.auth, 'Bearer t-1')
  assert.equal(
    await r.p.evaluate(`${live('items')}.querySelectorAll('li').length`),
    3,
  )
})

test('search_and_paging: typing sets the value, one request follows the pause, next sends page=1', async t => {
  const r = await open(t, [
    {
      id: 'search',
      kind: 'form',
      name: 'search',
      slot: {},
      on: [{ on: 'submit', do: { value: 'q', from: 'q' } }],
      children: [field('qf', 'q', 'search')],
    },
    button('next', 'Next', [{ on: 'click', do: { value: 'page', by: 1 } }]),
    feed('items', 'items', {
      live: {
        source: 'items',
        load: 'view',
        rows: 'rows',
        send: { q: { value: 'q' }, page: { value: 'page' } },
      },
    }),
  ])
  // the first request (on view) has no token: the list says error
  await until(r.p, `${state('items')}==='error'`)
  await r.p.evaluate(`__culm.set('token','t-1')`)
  assert.equal(r.calls('/items').length, 1)
  // how often the page has asked 100 ms after the change, by its own clock: its timers keep their order however busy the computer is
  const asked = (change: string) =>
    r.p.evaluate<number>(
      `(async()=>{let n=0;const f=window.fetch;window.fetch=(...a)=>(n++,f(...a));${change};await new Promise(r=>setTimeout(r,100));window.fetch=f;return n})()`,
    )
  assert.equal(
    await asked(`${fill('q', 'abc')};${submit('q')}`),
    0,
    'waits out the pause',
  )
  await until(r.p, `${state('items')}==='ready'`)
  assert.equal(r.calls('/items').length, 2)
  assert.equal(r.calls('/items')[1]!.path, '/items?page=0&q=abc')
  assert.match(
    await r.p.evaluate<string>(`${live('items')}.textContent`),
    /item abc\/0\/0/,
  )
  assert.equal(await asked(click('Next')), 0)
  await until(r.p, `/\\/1\\//.test(${live('items')}.textContent)`)
  const calls = r.calls('/items')
  assert.equal(calls.length, 3)
  assert.equal(calls[2]!.path, '/items?page=1&q=abc')
  assert.equal(calls[2]!.auth, 'Bearer t-1')
})

test('every keeps focus on a row link as its text changes', async t => {
  const r = await open(
    t,
    [
      feed('updates', 'updates', {
        live: { source: 'updates', load: { every: 5 }, rows: 'rows' },
      }),
    ],
    { liveSources: [{ name: 'updates', backend: 'api', path: '/updates' }] },
  )
  const list = live('updates')
  await until(r.p, `${list}.textContent.includes('before')`)
  await r.p.evaluate(`${list}.querySelector('li a').focus()`)
  const focused = `document.activeElement === ${list}.querySelector('li a')`
  assert.equal(await r.p.evaluate(focused), true)
  await until(r.p, `${list}.textContent.includes('after')`)
  assert.equal(await r.p.evaluate(focused), true)
  assert.equal(await r.p.evaluate(`${list}.querySelectorAll('li').length`), 2)
  assert.equal(
    await r.p.evaluate(`${list}.querySelectorAll('li a[href]').length`),
    1,
  )
})

test('every never moves what a visitor typed or opened in a row to another row', async t => {
  const list = feed('queue', 'queue', {
    live: { source: 'queue', load: { every: 5 }, rows: 'rows' },
  })
  list.children![0]!.children!.push(
    {
      ...field('note', 'note'),
      on: [{ on: 'change', do: { value: 'q', from: 'note' } }],
    },
    {
      id: 'more',
      kind: 'details',
      name: 'more',
      slot: {},
      props: { summary: 'More' },
      children: [text('body', 'Body')],
    },
  )
  const r = await open(t, [list], {
    liveSources: [{ name: 'queue', backend: 'api', path: '/queue' }],
  })
  const rows = `[...${live('queue')}.querySelectorAll('li')]`
  const seen = () =>
    r.p.evaluate(
      `${rows}.map(x => [x.querySelector('p').textContent, x.querySelector('input').value, x.querySelector('details').open])`,
    )
  await until(r.p, `${rows}.length === 2`)
  await r.p.evaluate(
    `(x => { x.querySelector('details').open = true; x = x.querySelector('input'); x.focus(); x.value = 'for a' })(${rows}[0])`,
  )
  // the same rows again: nothing is lost
  await when(() => r.calls('/queue').length === 2, 'the second answer')
  await r.p.evaluate('new Promise(f => setTimeout(f, 300))')
  assert.deepEqual(await seen(), [
    ['a', 'for a', true],
    ['b', '', false],
  ])
  assert.equal(
    await r.p.evaluate(
      `document.activeElement === ${rows}[0].querySelector('input')`,
    ),
    true,
  )
  // a new row on top: its fields are its own
  await until(r.p, `${rows}.length === 3`)
  assert.deepEqual(await seen(), [
    ['c', '', false],
    ['a', '', false],
    ['b', '', false],
  ])
})

test('every shows the rows even when the answer takes longer than the interval', async t => {
  const r = await open(
    t,
    [
      feed('orders', 'orders', {
        live: { source: 'orders', load: { every: 5 }, rows: 'rows' },
      }),
    ],
    { liveSources: [{ name: 'orders', backend: 'api', path: '/orders' }] },
    { '/orders': 7000 },
  )
  await until(r.p, `${live('orders')}.textContent.includes('order 1')`)
})

test('live_script_early: the head names the live script, which the page policy lets through and which is fetched once', async t => {
  // a site with a timed list ships another live script, with its own integrity
  for (const load of ['view', { every: 5 }] as const) {
    const r = await open(t, [
      feed('items', 'items', { live: { source: 'items', load, rows: 'rows' } }),
    ])
    // once, whichever of the two tags Chrome counts it for; a link that names another integrity is fetched beside the script
    assert.deepEqual(
      await r.p.evaluate(
        `[performance.getEntriesByType('resource').filter(e=>e.name.endsWith('/_culm/live.js')).length, document.head.querySelector('link[rel=preload][href="/_culm/live.js"]')?.integrity === document.querySelector('script[src="/_culm/live.js"]').integrity]`,
      ),
      [1, true],
    )
    // Chrome reports the 401 that /items gives without a key, and nothing of a policy or a hash
    assert.deepEqual(
      r.p.errors.filter(e => /polic|integrity|preload/i.test(String(e))),
      [],
    )
    await when(() => r.calls('/items').length, 'the live script did not run')
  }
})

test('save_shows_result: the form posts JSON and the then state shows', async t => {
  const r = await open(t, [
    {
      id: 'saveform',
      kind: 'form',
      name: 'saveform',
      slot: {},
      state: [{ name: 'saved', values: 'on-off', initial: 'off' }],
      live: {
        source: 'save',
        load: 'submit',
        send: { title: { field: 'title' }, n: { text: 3 } },
        then: [{ show: 'saved', is: 'on' }],
      },
      children: [field('tf', 'title')],
    },
  ])
  const form = live('save')
  assert.equal(
    await r.p.evaluate(`${form}.getAttribute('data-s-saved')`),
    'off',
  )
  await r.p.evaluate(`${fill('title', 'hello')};${submit('title')}`)
  await until(r.p, `${form}.getAttribute('data-s-saved')==='on'`)
  const [save] = r.calls('/save')
  assert.deepEqual(save!.body, { title: 'hello', n: 3 })
  assert.equal(
    await r.p.evaluate(`${form}.getAttribute('data-s-live')`),
    'ready',
  )
})

test('the action that sets a site value from a field takes nothing from a disabled field, and an enabled one still sets it', async t => {
  const r = await open(t, [
    {
      id: 'on',
      kind: 'form',
      name: 'on',
      slot: {},
      on: [{ on: 'submit', do: { value: 'q', from: 'q' } }],
      children: [field('onf', 'q', 'search')],
    },
    {
      id: 'off',
      kind: 'form',
      name: 'off',
      slot: {},
      on: [{ on: 'submit', do: { value: 'q', from: 'q' } }],
      children: [
        {
          ...field('offf', 'q', 'search'),
          props: { key: 'q', disabled: true },
        },
      ],
    },
  ])
  const set = (i: number, v: string) =>
    r.p.evaluate(
      `(() => { const e = document.querySelectorAll('[data-key=q]')[${i}]; e.value = ${JSON.stringify(v)}; e.form.requestSubmit() })()`,
    )
  const q = () =>
    r.p.evaluate<string>(`document.documentElement.getAttribute('data-v-q')`)
  await set(1, 'from the disabled one')
  await sleep(100)
  assert.equal(await q(), '', 'a disabled field sets nothing')
  await set(0, 'abc')
  await until(r.p, `document.documentElement.getAttribute('data-v-q')==='abc'`)
  await set(1, 'again')
  await sleep(100)
  assert.equal(await q(), 'abc', 'and does not clear what is set')
})

test('a live send leaves a disabled field out: the request holds nothing for its key, and the radio group and checkbox of a disabled field too', async t => {
  const off = (id: string, key: string, more: object = {}): Node => ({
    ...field(id, key),
    props: { key, disabled: true, ...more },
  })
  const r = await open(t, [
    {
      id: 'saveform',
      kind: 'form',
      name: 'saveform',
      slot: {},
      live: {
        source: 'save',
        load: 'submit',
        send: {
          title: { field: 'title' },
          note: { field: 'note' },
          agree: { field: 'agree' },
          pick: { field: 'pick' },
          n: { text: 3 },
        },
      },
      children: [
        field('tf', 'title'),
        // the only field of its key is disabled
        off('nf', 'note'),
        off('af', 'agree', { input: 'checkbox', checked: true }),
        off('pf', 'pick', {
          input: 'radio',
          options: [{ value: 'a', label: 'A' }],
          value: 'a',
        }),
      ],
    },
  ])
  // the disabled checkbox is checked and the disabled radio is chosen; a script that read them would send true and "a"
  assert.equal(
    await r.p.evaluate(
      `document.querySelector('[data-key=agree]').checked && document.querySelector('[data-key=pick]').checked`,
    ),
    true,
  )
  await r.p.evaluate(
    `${fill('title', 'hello')};${fill('note', 'typed')};${submit('title')}`,
  )
  await until(r.p, `${state('save')}==='ready'`)
  const [save] = r.calls('/save')
  // nothing for note, agree or pick: the keys are absent, not empty
  assert.deepEqual(save!.body, { title: 'hello', n: 3 })
  assert.equal(r.calls('/save').length, 1)
})

test('a live send holds a range as a number, as it holds a number field', async t => {
  const r = await open(t, [
    {
      id: 'saveform',
      kind: 'form',
      name: 'saveform',
      slot: {},
      live: {
        source: 'save',
        load: 'submit',
        send: {
          volume: { field: 'volume' },
          plain: { field: 'plain' },
          count: { field: 'count' },
          pick: { field: 'pick' },
        },
      },
      children: [
        {
          ...field('vf', 'volume'),
          props: {
            key: 'volume',
            input: 'range',
            min: 0,
            max: 1,
            step: 0.25,
            value: 0.5,
          },
        },
        { ...field('pl', 'plain'), props: { key: 'plain', input: 'range' } },
        { ...field('cf', 'count'), props: { key: 'count', input: 'number' } },
        {
          ...field('rf', 'pick'),
          props: {
            key: 'pick',
            input: 'radio',
            options: [{ value: '7', label: 'Seven' } as object],
            value: '7',
          },
        },
      ],
    },
  ])
  await r.p.evaluate(`${fill('count', '3')};${submit('count')}`)
  await until(r.p, `${state('save')}==='ready'`)
  // a radio's value stays text, though its type also starts with "ra"
  assert.deepEqual(r.calls('/save')[0]!.body, {
    volume: 0.5,
    plain: 50,
    count: 3,
    pick: '7',
  })
})

test('an enter-view trigger and a site-value query on one element keep both working', async t => {
  const spacer: Node = {
    ...node('gap', 'box'),
    style: { base: { height: { n: 1800, unit: 'px' } } },
  }
  const r = await open(t, [
    spacer,
    feed('items', 'items', {
      state: [{ name: 'seen', values: 'on-off', initial: 'off' }],
      on: [{ on: 'enter-view', do: { set: 'seen', to: 'on' } }],
      live: {
        source: 'items',
        load: 'view',
        rows: 'rows',
        send: { q: { value: 'q' } },
      },
    }),
  ])
  const seen = `${live('items')}.getAttribute('data-s-seen')`
  const scrollTo = (y: number) => r.p.evaluate(`window.scrollTo(0,${y})`)
  // in view, out, and in again: the observer of the states script has marked the element each time
  await scrollTo(1700)
  await until(r.p, `${seen}==='on'`)
  await until(r.p, `${state('items')}!=='loading'`)
  await r.p.evaluate(`__culm.set('token','t-1')`)
  await scrollTo(0)
  await sleep(100)
  await scrollTo(1700)
  await sleep(100)
  const before = r.calls('/items').length
  await r.p.evaluate(`__culm.set('q','abc')`)
  await when(
    () => r.calls('/items').length > before,
    'the value change ran no query',
  )
  await sleep(500)
  const after = r.calls('/items')
  assert.equal(after.length, before + 1, 'the value change ran the query')
  assert.equal(after.at(-1)!.path, '/items?q=abc')
  assert.equal(await r.p.evaluate(seen), 'on')
  // the first request has no token, so the service says 401: that is its answer, not a failure of the script
  assert.deepEqual(
    r.p.errors.filter(e => !/status of 401/.test(e)),
    [],
  )
})

test('a live show reply moves aria-expanded of both controls', async t => {
  const toggle = (id: string, label: string): Node =>
    button(id, label, [{ on: 'click', do: { toggle: 'saved' } }])
  const r = await open(t, [
    {
      id: 'saveform',
      kind: 'form',
      name: 'saveform',
      slot: {},
      state: [{ name: 'saved', values: 'on-off', initial: 'off' }],
      live: {
        source: 'save',
        load: 'submit',
        send: { title: { field: 'title' } },
        then: [{ show: 'saved', is: 'on' }],
      },
      children: [
        field('tf', 'title'),
        toggle('t1', 'One'),
        toggle('t2', 'Two'),
      ],
    },
  ])
  const aria = `[...document.querySelectorAll('button')].map(b=>b.getAttribute('aria-expanded'))`
  assert.deepEqual(await r.p.evaluate(aria), ['false', 'false'])
  await r.p.evaluate(`${fill('title', 'hello')};${submit('title')}`)
  await until(r.p, `${live('save')}.getAttribute('data-s-saved')==='on'`)
  assert.deepEqual(await r.p.evaluate(aria), ['true', 'true'])
  // a control turns it back off, and the other follows
  await r.p.evaluate(click('Two'))
  assert.deepEqual(await r.p.evaluate(aria), ['false', 'false'])
  assert.deepEqual(r.p.errors, [])
})

test('html_reply_is_error: an HTML answer is an error and none of it enters the page', async t => {
  const r = await open(t, [feed('items', 'html')])
  await until(r.p, `${state('html')}==='error'`)
  assert.equal(
    await r.p.evaluate(
      `document.getElementById('from-reply')||document.querySelector('img[src=x]')`,
    ),
    null,
  )
  assert.equal(r.p.errors.filter(e => /alert|onerror/.test(e)).length, 0)
})

test('bad_link_is_dropped: a bad row is drawn without an href, however the address is spelled, and a good one keeps its href', async t => {
  const r = await open(t, [feed('items', 'bad')])
  await until(r.p, `${state('bad')}==='ready'`)
  const rows = await r.p.evaluate<[string, string | null][]>(
    `[...${live('bad')}.querySelectorAll('li a')].map(a=>[a.textContent,a.getAttribute('href')])`,
  )
  // the bad ones have no href; the good ones in the same reply keep theirs
  assert.deepEqual(rows, [
    ['bad', null],
    ['cased', null],
    ['tabbed', null],
    ['web', 'https://example.com/a?b=1'],
    ['mail', 'mailto:a@b.test'],
  ])
  assert.equal(r.p.errors.filter(e => /alert/.test(e)).length, 0)
})

test('bad_link_is_dropped: an image from a data: or javascript: address is drawn without a src, a good one keeps its src', async t => {
  const pic: Node = {
    ...feed('items', 'badimg'),
    children: [
      node('picrow', 'column', [
        {
          id: 'pic',
          kind: 'image',
          name: 'pic',
          slot: {},
          props: { alt: '' },
          bind: { src: { from: 'item', field: 'url' } },
        },
      ]),
    ],
  }
  const r = await open(t, [pic])
  await until(r.p, `${state('badimg')}==='ready'`)
  const imgs = await r.p.evaluate<(string | null)[]>(
    `[...${live('badimg')}.querySelectorAll('img')].map(i=>i.getAttribute('src'))`,
  )
  // the bad ones have no src; the good one in the same reply keeps its own
  assert.deepEqual(imgs, [null, null, 'https://example.com/p.png'])
  assert.equal(r.api.calls.filter(c => c.path === '/bad-image').length, 1)
})

test('a live list that scrolls fetches the pictures of its rows as a visitor comes near them', async t => {
  const pic: Node = {
    ...node('pic', 'image'),
    props: { src: '/row.png', alt: '' },
    style: { base: { width: { n: 1300, unit: 'px' }, aspect: 4 } },
  }
  const list = feed('items', 'badimg')
  const r = await open(t, [
    { ...pic, id: 'first', style: {} },
    {
      ...list,
      children: [
        {
          ...node('picbox', 'box', [pic]),
          style: { base: { minWidth: { n: 1300, unit: 'px' } } },
        },
      ],
      style: {
        base: { overflow: 'scroll-x', direction: 'row' },
        phone: { direction: 'row' },
      },
    },
  ])
  await until(r.p, `${state('badimg')}==='ready'`)
  const third = () =>
    r.p.evaluate<string>(`${live('badimg')}.querySelectorAll('img')[2].loading`)
  // two rows of 1,300 px before it, in a window of 1,280
  assert.equal(await third(), 'lazy')
  await r.p.evaluate(`document.querySelector('[data-near]').scrollLeft = 500`)
  await until(
    r.p,
    `${live('badimg')}.querySelectorAll('img')[2].loading==='eager'`,
  )
})

test('superseded_reply_is_dropped: the rows of the later request win over a slower earlier one', async t => {
  const r = await open(
    t,
    [
      feed('items', 'items', {
        live: {
          source: 'items',
          load: 'view',
          rows: 'rows',
          send: { q: { value: 'q' }, page: { value: 'page' } },
        },
      }),
    ],
    {},
    { '/items?page=0&q=slow': 1500 },
  )
  await until(r.p, `${state('items')}==='error'`)
  await r.p.evaluate(`__culm.set('token','t-1');__culm.set('q','slow')`)
  // the slow request goes out after the pause and is still waiting when the next one is made
  await when(
    () => r.calls('/items?page=0&q=slow').length,
    'no call for the slow rows',
  )
  assert.equal(r.calls('/items?page=0&q=slow').length, 1)
  await r.p.evaluate(`__culm.set('q','fast')`)
  await until(r.p, `/item fast/.test(${live('items')}.textContent)`)
  // wait past the slow answer: it must not replace the newer rows
  await sleep(1800)
  assert.match(
    await r.p.evaluate<string>(`${live('items')}.textContent`),
    /item fast\/0\/0/,
  )
  assert.ok(
    !(await r.p.evaluate<string>(`${live('items')}.textContent`)).includes(
      'slow',
    ),
  )
  assert.equal(await r.p.evaluate(state('items')), 'ready')
})

test('a live node inside a form never lets the form submit natively', async t => {
  const r = await open(t, [
    {
      id: 'saveform',
      kind: 'form',
      name: 'saveform',
      slot: {},
      live: {
        source: 'save',
        load: 'trigger',
        send: { title: { field: 'title' } },
      },
      children: [field('tf', 'title')],
    },
    {
      id: 'listform',
      kind: 'form',
      name: 'listform',
      slot: {},
      children: [
        field('lf', 'other'),
        {
          ...node('inner', 'column'),
          live: { source: 'html', load: 'view' },
        },
      ],
    },
  ])
  await r.p.evaluate(`window.__marker=1`)
  await until(r.p, `${state('html')}==='error'`)
  // the form's own action would be /_forms: neither form may go there
  await r.p.evaluate(
    `${fill('title', 'x')};${submit('title')};${fill('other', 'y')};${submit('other')}`,
  )
  await sleep(700)
  assert.deepEqual(r.hits, [])
  assert.equal(r.calls('/save').length, 0)
  // the page did not navigate: the marker set before the submits is still there
  assert.equal(
    await r.p.evaluate(
      `JSON.stringify([window.__marker,location.pathname,location.search])`,
    ),
    '[1,"/",""]',
  )
})

test('rows_stop_at_ceiling: 50,000 rows draw exactly data-l-max rows in a built page of at most 2,000 elements', async t => {
  const r = await open(t, [feed('items', 'big')])
  await until(r.p, `${state('big')}==='ready'`)
  const max = Number(
    await r.p.evaluate(`${live('big')}.getAttribute('data-l-max')`),
  )
  assert.ok(max > 100 && max < 2000, `max ${max}`)
  assert.equal(
    await r.p.evaluate(`${live('big')}.querySelectorAll(':scope > li').length`),
    max,
  )
  const all = await r.p.evaluate<number>(
    `document.querySelectorAll('*').length`,
  )
  assert.ok(all <= 2000, `${all} elements`)
})

test('trap_field_blocks_send: a filled website field sends nothing', async t => {
  const form: Node = {
    id: 'saveform',
    kind: 'form',
    name: 'saveform',
    slot: {},
    live: {
      source: 'save',
      load: 'submit',
      send: { title: { field: 'title' } },
    },
    children: [field('tf', 'title')],
  }
  const r = await open(t, [form])
  await r.p.evaluate(
    `${fill('title', 'spam')};document.querySelector('[name=website]').value='http://spam.example';${submit('title')}`,
  )
  await sleep(500)
  assert.equal(r.calls('/save').length, 0)
  // the same form sends once the trap is empty
  await r.p.evaluate(
    `document.querySelector('[name=website]').value='';${submit('title')}`,
  )
  await when(() => r.calls('/save').length, 'nothing was saved')
  assert.equal(r.calls('/save').length, 1)
})

test('sign_out_clears: clearing the token removes it, and the next list request is refused', async t => {
  const r = await open(t, [
    signIn(),
    button('load', 'Load', [{ on: 'click', do: { load: 'items' } }]),
    button('out', 'Sign out', [{ on: 'click', do: { clear: 'token' } }]),
    feed('items', 'items', {
      live: { source: 'items', load: 'trigger', rows: 'rows' },
    }),
  ])
  await r.p.evaluate(`${fill('pw', 'ok')};${submit('pw')}`)
  await until(
    r.p,
    `document.documentElement.getAttribute('data-v-token')==='set'`,
  )
  await r.p.evaluate(click('Load'))
  await until(r.p, `${state('items')}==='ready'`)
  assert.equal(r.calls('/items')[0]!.auth, 'Bearer t-1')
  await r.p.evaluate(click('Sign out'))
  assert.equal(
    await r.p.evaluate(`document.documentElement.getAttribute('data-v-token')`),
    'unset',
  )
  assert.equal(await r.p.evaluate(stored), '[]')
  await r.p.evaluate(click('Load'))
  await until(r.p, `${state('items')}==='error'`)
  const list = r.calls('/items')
  assert.equal(list.length, 2)
  assert.equal(list[1]!.auth, undefined)
  assert.equal(
    await r.p.evaluate(`${live('items')}.querySelectorAll('li').length`),
    0,
  )
})

test('one press sends the sign-out and clears the key: its answer still clears, shows, closes and goes', async t => {
  const children: Node[] = [
    {
      ...node('dlg', 'column', [
        text('dh', 'Leave?'),
        {
          ...node('bye', 'column', [
            button('out', 'Sign out', [
              { on: 'click', do: { load: 'bye' } },
              { on: 'click', do: { clear: 'token' } },
            ]),
          ]),
          state: [{ name: 'gone', values: 'on-off', initial: 'off' }],
          live: {
            source: 'save',
            load: 'trigger',
            then: [
              { clear: 'q' },
              { show: 'gone', is: 'on' },
              { close: true },
              { goTo: 'two' },
            ],
          },
        },
      ]),
      props: { layer: 'dialog', labelledBy: 'dh' },
    },
  ]
  const [home] = siteWith(children).pages
  const two = siteWith().pages[0]
  const r = await open(
    t,
    children,
    {
      pages: [
        home,
        {
          ...two,
          id: 'two',
          slug: '/two',
          title: 'Two',
          root: { ...two.root, id: 'tworoot' },
        },
      ],
    },
    { '/save': 300 },
  )
  // the page stays, to be read after the answer
  await r.p.evaluate(
    `window.went = [], addEventListener('click', e => { const a = e.target.closest('a'); if (a) e.preventDefault(), went.push(a.getAttribute('href')) }), document.querySelector('dialog').showModal(), __culm.set('token', 'T1'), __culm.set('q', 'cart')`,
  )
  await r.p.evaluate(click('Sign out'))
  assert.deepEqual(
    await r.p.evaluate(`[__culm.get('token'), __culm.get('q')]`),
    ['unset', 'cart'],
  )
  await until(r.p, 'went.length')
  assert.equal(r.calls('/save')[0]!.auth, 'Bearer T1')
  assert.deepEqual(
    await r.p.evaluate(
      `[__culm.get('q'), ${live('save')}.getAttribute('data-s-gone'), document.querySelector('dialog').open, went]`,
    ),
    ['', 'on', false, ['/two']],
  )
  assert.deepEqual(r.p.errors, [])
})

test('password_never_stored: no storage entry and no data-v attribute holds the password', async t => {
  const r = await open(t, [signIn()])
  await r.p.evaluate(`${fill('pw', 'ok')};${submit('pw')}`)
  await until(
    r.p,
    `document.documentElement.getAttribute('data-v-token')==='set'`,
  )
  // the password went out in the request only
  assert.deepEqual(r.calls('/login')[0]!.body, { password: 'ok' })
  const held = await r.p.evaluate<string[]>(
    `[...Object.values(sessionStorage),...Object.values(localStorage),...[...document.documentElement.attributes].filter(a=>a.name.startsWith('data-v-')).map(a=>a.value),...document.querySelectorAll('[data-v-text]')].map(x=>x.textContent??x)`,
  )
  assert.ok(held.length > 0)
  assert.ok(!held.some(v => v.includes('ok')), JSON.stringify(held))
  // and the typed password does not stay in its field
  assert.equal(
    await r.p.evaluate(`document.querySelector('[data-key=pw]').value`),
    '',
  )
})

test('undeclared_origin_refused: a request from the page to another origin raises a policy violation', async t => {
  const r = await open(t, [feed('items', 'items')])
  await until(r.p, `${state('items')}==='error'`)
  // the page may reach `localhost:<port>` only; the same service by its numeric address is another origin
  await r.p.evaluate(
    `window.__v=[];document.addEventListener('securitypolicyviolation',e=>__v.push(e.violatedDirective+' '+e.blockedURI));fetch('http://127.0.0.1:${r.api.port}/items').catch(()=>{})`,
  )
  await until(r.p, `__v.length>0`)
  const v = await r.p.evaluate<string[]>(`__v`)
  assert.match(v[0]!, /^connect-src http:\/\/127\.0\.0\.1:\d+/)
  assert.equal(r.api.calls.filter(c => c.path === '/items').length, 1)
})

// A row of a live list is drawn again from its template on every load, so a block that plays a starting rule would play it again: validation refuses `opening` on a block a state shows there. A details has no starting rule and is not refused.
const REC = `(read) => { const out = []; let on = true; const f = () => { if (!on) return; out.push(read()); requestAnimationFrame(f) }; f(); return () => { on = false; return out } }`
test('an open details with opening in a live row does not slide again when the list loads again, and a block a state shows there is refused', async t => {
  const MS = 1200
  const opening = {
    what: 'all',
    ms: MS,
    ease: 'smooth',
    opening: true,
  } as const
  const list = feed('items', 'orders', {
    live: { source: 'orders', load: 'trigger', rows: 'rows' },
  })
  const acc: Node = {
    ...node('acc', 'details', [text('acct', 'Answer')]),
    props: { summary: 'Q', open: true },
    style: { base: { transition: opening } },
  }
  list.children = [node('itemsrow', 'column', [text('itemsrowt', 'Row'), acc])]
  const holder: Node = node('holder', 'column', [
    button('load', 'Load', [{ on: 'click', do: { load: 'items' } }]),
    list,
  ])
  const r = await open(t, [holder], {
    liveSources: [{ name: 'orders', backend: 'api', path: '/orders' }],
  })
  const det = `document.querySelector('[data-l] li details')`
  const frames = (ms: number) =>
    r.p.evaluate(
      `new Promise(res => { const t0 = performance.now(); const f = () => performance.now() - t0 > ${ms} ? res(true) : requestAnimationFrame(f); requestAnimationFrame(f) })`,
    )
  const height = `(() => { const d = ${det}; return d ? parseFloat(getComputedStyle(d, '::details-content').height) : -1 })()`
  await r.p.evaluate(click('Load'))
  await until(r.p, `${state('orders')}==='ready'`)
  await frames(MS + 300)
  const settled = await r.p.evaluate<number>(height)
  assert.ok(settled > 0, `the open details has its height: ${settled}`)
  // mark the drawn row, load again, and sample the new row's content height each frame
  await r.p.evaluate(
    `${det}.__old = 1; window.__stop = (${REC})(() => ${height})`,
  )
  await r.p.evaluate(click('Load'))
  await until(r.p, `${det} && !${det}.__old`)
  await frames(MS + 300)
  const seen = await r.p.evaluate<number[]>('window.__stop()')
  assert.ok(seen.length > 10, `frames sampled: ${seen.length}`)
  assert.ok(
    seen.every(h => h === settled),
    `the redrawn details never slid: ${JSON.stringify([...new Set(seen)])}`,
  )
  // the measure sees a slide when there is one: the same details closed and opened again
  await r.p.evaluate(`${det}.open = false`)
  await frames(MS + 300)
  await r.p.evaluate(
    `window.__stop = (${REC})(() => ${height}); ${det}.open = true`,
  )
  await frames(MS + 300)
  const slid = await r.p.evaluate<number[]>('window.__stop()')
  assert.ok(
    slid.some(h => h < settled),
    `a details that opens does slide: ${JSON.stringify([...new Set(slid)])}`,
  )
  // a block a state shows is refused in the same row
  const shown: Node = {
    ...node('rowshown', 'column', [text('rst', 'Shown by a state')]),
    style: {
      base: {
        hidden: true,
        opacity: 0,
        transition: { ...opening, what: 'opacity' as const },
      },
      when: [{ state: 'e', is: 'on', decl: { hidden: false, opacity: 1 } }],
    },
  }
  const bad = feed('items', 'orders', {
    live: { source: 'orders', load: 'trigger', rows: 'rows' },
  })
  bad.children = [node('itemsrow', 'column', [text('itemsrowt', 'Row'), shown])]
  const doc = siteWith(
    [
      {
        ...node('holder', 'column', [bad]),
        state: [{ name: 'e', values: 'on-off', initial: 'on' }],
      },
    ],
    {
      backends: [{ name: 'api', url: r.api.url }],
      liveSources: [{ name: 'orders', backend: 'api', path: '/orders' }],
    },
  )
  const refused = compilePage(doc, 'home', {
    registry,
    links,
    data: { rows: { feed: [] } },
  })
  assert.ok(!refused.ok)
  assert.deepEqual(
    refused.problems.map(p => [p.nodeId, p.path, p.message]),
    [
      [
        'rowshown',
        'style.base.transition',
        'Its transition opening would play again each time the list reloads, because a live list draws its rows anew: remove opening, or move the block out of the list.',
      ],
    ],
  )
})

test('two presses on Send write once: the form is sending until the answer comes', async t => {
  const r = await open(
    t,
    [
      {
        id: 'saveform',
        kind: 'form',
        name: 'saveform',
        slot: {},
        live: {
          source: 'save',
          load: 'submit',
          send: { title: { field: 'title' } },
        },
        children: [field('tf', 'title')],
      },
    ],
    {},
    { '/save': 300 },
  )
  await r.p.evaluate(
    `${fill('title', 'one')};${submit('title')};${submit('title')}`,
  )
  assert.equal(await r.p.evaluate(state('save')), 'sending')
  await until(r.p, `${state('save')}==='ready'`)
  await r.p.evaluate(submit('title'))
  await until(r.p, `${state('save')}==='ready'`)
  assert.equal(r.calls('/save').length, 2)
})

test('a refusal shows its reason as text, runs the reply for its status, and a good answer closes the dialog', async t => {
  const f = signIn()
  const r = await open(
    t,
    [
      button('openit', 'Open', [{ on: 'click', do: { open: 'dlg' } }]),
      {
        ...node('dlg', 'column', [
          text('dh', 'Sign in'),
          {
            ...f,
            state: [{ name: 'who', values: ['none', 'key'], initial: 'none' }],
            live: {
              ...f.live!,
              then: [{ close: true }],
              else: [
                { store: 'why', field: 'error' },
                // the answer has none: the reason before it stays
                { store: 'why', field: 'message' },
                { status: 401, show: 'who', is: 'key' },
              ],
            },
          },
          button('shut', 'Shut', [{ on: 'click', do: { close: 'dlg' } }]),
        ]),
        props: { layer: 'dialog', labelledBy: 'dh' },
      },
    ],
    {
      values: [{ name: 'why', type: 'text', initial: '', keep: 'view' }],
    },
  )
  const dialog = `document.querySelector('dialog').open`
  await r.p.evaluate(click('Open'))
  await until(r.p, dialog)
  await r.p.evaluate(`${fill('pw', 'wrong')};${submit('pw')}`)
  await until(r.p, `${state('login')}==='error'`)
  assert.equal(
    await r.p.evaluate(`document.documentElement.getAttribute('data-v-why')`),
    'no',
  )
  assert.equal(
    await r.p.evaluate(`${live('login')}.getAttribute('data-s-who')`),
    'key',
  )
  assert.equal(await r.p.evaluate(dialog), true)
  await r.p.evaluate(`${fill('pw', 'ok')};${submit('pw')}`)
  await until(r.p, `!${dialog}`)
})

test('change: the value follows a range while it is dragged', async t => {
  const r = await open(t, [
    {
      id: 'cut',
      kind: 'form',
      name: 'cut',
      slot: {},
      children: [
        {
          ...field('rf', 'pounds', 'range'),
          on: [{ on: 'change', do: { value: 'page', from: 'pounds' } }],
        },
      ],
    },
  ])
  await r.p.evaluate(
    `(e=>{e.value='42';e.dispatchEvent(new Event('input',{bubbles:true}))})(document.querySelector('[data-key=pounds]'))`,
  )
  assert.equal(
    await r.p.evaluate(`document.documentElement.getAttribute('data-v-page')`),
    '42',
  ) // an emptied number: the value starts again
  await r.p.evaluate(
    `(e=>{e.type='number';e.value='';e.dispatchEvent(new Event('input',{bubbles:true}))})(document.querySelector('[data-key=pounds]'))`,
  )
  assert.notEqual(
    await r.p.evaluate(`document.documentElement.getAttribute('data-v-page')`),
    '42',
  )
})
