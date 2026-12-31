// What the rows of a list do in Chrome: every page here is compiled from a document that passes validation.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import test, { after, before, type TestContext } from 'node:test'
import type { Node, SiteDocument } from '@culmjs/core'
import { node } from '../../core/__tests__/kit.ts'
import {
  details,
  item,
  LIVE,
  LIVE_SITE,
  page,
  said,
  sheet,
  TRAINS,
  trains,
} from '../../core/__tests__/rowsKit.ts'
import { ROWS_SCRIPT } from '../../core/src/scripts/scriptsMin.ts'
import { openBrowser, type Browser, type Page } from '../src/measure/browser.ts'

let browser: Browser
before(async () => {
  const b = await openBrowser()
  assert.ok(b.ok, JSON.stringify(b))
  browser = b.browser
})
after(() => browser?.close())

type Call = { path: string; body?: unknown }
/** Builds a page, serves it and what its live nodes ask for on one address, and opens it. */
async function open(
  t: TestContext,
  children: Node[],
  o: {
    site?: Partial<SiteDocument>
    rows?: readonly object[]
    /** What an address answers instead of the trains. */
    answers?: Record<string, unknown>
    /** How long an address takes, in ms; one that is -1 fails. Read at each request. */
    wait?: Record<string, number>
    scripts?: false
    /** Changes the page as it is served. */
    edit?: (html: string) => string
  } = {},
): Promise<{ p: Page; calls: Call[]; ended: string[]; html: string }> {
  const calls: Call[] = []
  // the addresses whose request was still there when the server had its answer
  const ended: string[] = []
  const files = new Map<string, string>()
  const server = createServer(async (req, res) => {
    const file = files.get(req.url!)
    if (file !== undefined)
      return void res
        .writeHead(200, {
          'content-type': req.url!.endsWith('.js')
            ? 'text/javascript'
            : 'text/html; charset=utf-8',
        })
        .end(file)
    if (req.url === '/favicon.ico') return void res.writeHead(204).end()
    let body = ''
    for await (const c of req) body += c
    calls.push({ path: req.url!, ...(body ? { body: JSON.parse(body) } : {}) })
    const ms = o.wait?.[req.url!] ?? 0
    if (ms < 0) return void res.writeHead(500).end()
    if (ms) await new Promise(ok => setTimeout(ok, ms))
    if (!res.destroyed) ended.push(req.url!)
    res
      .writeHead(200, { 'content-type': 'application/json' })
      .end(JSON.stringify(o.answers?.[req.url!] ?? TRAINS))
  })
  await new Promise<void>(ok => server.listen(0, 'localhost', ok))
  t.after(() => void server.close())
  const url = `http://localhost:${(server.address() as AddressInfo).port}`
  const r = page(
    children,
    { ...LIVE_SITE, backends: [{ name: 'api', url }], ...o.site },
    o.rows,
  )
  files.set('/', o.edit ? o.edit(r.html) : r.html)
  // the same page at a second address, for a change of page in place
  files.set('/b', r.html)
  for (const a of r.assets ?? []) files.set(`/${a.path}`, String(a.content))
  const p = await browser.newPage()
  t.after(() => p.close())
  await p.unblock()
  await p.setViewport(1000, 800)
  await p.setReducedMotion(true)
  if (o.scripts === false) await p.setScripts(false)
  assert.ok((await p.goto(url, 15000)).ok)
  return { p, calls, ended, html: r.html }
}
const all = <T>(p: Page, selector: string, read: string) =>
  p.evaluate<T[]>(
    `[...document.querySelectorAll(${JSON.stringify(selector)})].map(e => ${read})`,
  )

/** Waits until a page's expression is true. */
const until = (p: Page, js: string) =>
  p.evaluate(
    `new Promise((ok, no) => { const end = Date.now() + 5000, look = () => (${js}) ? ok(1) : Date.now() > end ? no(Error('never')) : setTimeout(look, 20); look() })`,
  )
/** The same across a page load, which ends what is evaluated in the page that goes. */
const arrive = async (p: Page, path: string) => {
  for (let i = 0; i < 100; i++) {
    const there = await p
      .evaluate(
        `location.pathname == '${path}' && document.readyState == 'complete'`,
      )
      .catch(() => false)
    if (there) return
    await new Promise(ok => setTimeout(ok, 50))
  }
  assert.fail(`never at ${path}`)
}
/** A key press on what holds the focus, as a person at a keyboard makes it. */
const key = async (p: Page, k: 'Enter' | 'Escape') => {
  await p.key(k, true)
  await p.key(k, false)
}

test('rows are dressed by their data with no script, and so is the control of a field in one', async t => {
  const row: Partial<Node> = {
    style: {
      base: { bg: '#ffffff' },
      when: [
        { state: 'item.status', is: 'Delayed', decl: { bg: '#ffeeee' } },
        { state: 'item.seats', is: 4, decl: { bg: '#eeffee' } },
      ],
    },
  }
  const { p } = await open(
    t,
    [
      trains(
        [
          said('t', 'to'),
          node('fm', 'form', [
            {
              ...node('f', 'field'),
              props: { label: 'Note' },
              style: {
                when: [
                  {
                    state: 'item.full',
                    is: true,
                    decl: { input: { bg: '#ddddff' } },
                  },
                ],
              },
            },
          ]),
        ],
        row,
      ),
    ],
    { scripts: false },
  )
  assert.deepEqual(
    await all(p, 'main li', 'getComputedStyle(e).backgroundColor'),
    ['rgb(255, 238, 238)', 'rgb(238, 255, 238)', 'rgb(255, 255, 255)'],
  )
  const inputs = await all(
    p,
    'main label:not([inert]) > input',
    'getComputedStyle(e).backgroundColor',
  )
  assert.equal(inputs[0], 'rgb(221, 221, 255)')
  assert.notEqual(inputs[1], inputs[0])
})

const choose: Node = {
  ...node('b', 'button'),
  props: { label: 'Choose' },
  bind: { disabled: item('full'), current: item('full') },
  on: [
    { on: 'click', do: { value: 'train', to: item('code') } },
    { on: 'click', do: { load: 'book' } },
  ],
}
const book: Node = {
  ...node('book', 'column', []),
  live: { source: 'book', load: 'trigger', send: { code: { value: 'train' } } },
}

test('a live row is dressed when its first answer comes at once, and its button sends the row that was pressed', async t => {
  const { p, calls } = await open(t, [
    trains(
      [said('t', 'to'), choose],
      {
        style: {
          base: { bg: '#ffffff' },
          when: [
            { state: 'item.status', is: 'Delayed', decl: { bg: '#ffeeee' } },
            { state: 'item.tags', is: 'seat', decl: { opacity: 0.5 } },
          ],
        },
      },
      LIVE,
    ),
    book,
  ])
  await p.evaluate(
    `new Promise(ok => { const f = () => document.querySelectorAll('main li').length == 3 ? requestAnimationFrame(() => ok()) : setTimeout(f, 10); f() })`,
  )
  assert.deepEqual(
    await all(
      p,
      'main li',
      `[getComputedStyle(e).backgroundColor, getComputedStyle(e).opacity, e.querySelector('button').disabled, e.querySelector('button').getAttribute('aria-current')]`,
    ),
    [
      ['rgb(255, 238, 238)', '0.5', true, 'page'],
      ['rgb(255, 255, 255)', '1', false, null],
      ['rgb(255, 255, 255)', '1', false, null],
    ],
  )
  const press = (n: number) =>
    p.evaluate(
      `new Promise(ok => { document.querySelectorAll('main li button')[${n}].click(); setTimeout(ok, 700) })`,
    )
  await press(0)
  await press(1)
  await press(2)
  // one request for each press, though the value it sends changed after it
  assert.deepEqual(
    calls.filter(c => c.path === '/book').map(c => c.body),
    [{ code: 'N2' }, { code: 'N3' }],
  )
  assert.deepEqual(p.errors, [])
})

test('a press that sends a POST and leaves the page loses it no more, and a large POST is sent as before', async t => {
  const { p, calls, ended } = await open(t, [trains([choose]), book], {
    wait: { '/book': 500 },
  })
  // more than a browser takes with `keepalive`
  const long = 'x'.repeat(70000)
  await p.evaluate(`__culm.set('train', '${long}')`)
  const id = await p.evaluate<string>(
    `document.querySelector('[data-l*=book]').id`,
  )
  await p.evaluate(
    `(() => { const b = document.createElement('p'), i = document.createElement('i'); i.setAttribute('data-l-on', 'x:load:${id}'); b.append(i); __culm.scan(b); i.dispatchEvent(new Event('x')) })()`,
  )
  await until(
    p,
    `document.querySelector('[data-l*=book]').dataset.sLive == 'ready'`,
  )
  assert.deepEqual(calls.at(-1)!.body, { code: long })
  ended.length = 0
  await p
    .evaluate(
      `document.querySelectorAll('main li button')[1].click(); location.href = '/b'`,
    )
    .catch(() => 0)
  await arrive(p, '/b')
  await new Promise(ok => setTimeout(ok, 900))
  assert.deepEqual(calls.at(-1), { path: '/book', body: { code: 'N2' } })
  assert.deepEqual(ended, ['/book'])
})

test('a key that a late answer brings after a sign-out is not stored, on the page or after a page load', async t => {
  const refresh: Node = {
    ...node('book', 'column', []),
    live: {
      source: 'book',
      load: 'trigger',
      then: [
        { clear: 'token' },
        { store: 'token', field: 'token' },
        { store: 'who', field: 'name' },
      ],
    },
  }
  const go: Node = {
    ...node('go', 'button'),
    props: { label: 'Refresh' },
    on: [{ on: 'click', do: { load: 'book' } }],
  }
  const { p, calls, ended } = await open(
    t,
    [trains([choose], {}, LIVE), refresh, go],
    {
      site: {
        values: [
          ...LIVE_SITE.values!,
          {
            name: 'token',
            type: 'text',
            initial: '',
            keep: 'tab',
            secret: { backend: 'api' },
          },
          { name: 'who', type: 'text', initial: '', keep: 'visits' },
        ],
      },
      answers: { '/book': { token: 'T2', name: 'Ada' } },
      wait: { '/book': 400 },
    },
  )
  // until the server has answered so many requests, and the page has read the last
  const late = async (n: number) => {
    const got = () => ended.filter(x => x === '/book').length
    for (let i = 0; i < 200 && got() < n; i++)
      await new Promise(ok => setTimeout(ok, 50))
    assert.equal(got(), n)
    await new Promise(ok => setTimeout(ok, 300))
  }
  const kept = () =>
    p.evaluate(
      `[__culm.get('token'), sessionStorage.getItem('culm-v-token'), localStorage.getItem('culm-v-who')]`,
    )
  const press = `__culm.set('token', 'T1'), [...document.querySelectorAll('main button')].at(-1).click()`
  const out = `__culm.set('token', '')`
  const drawn = () => all(p, 'main li', '1')
  const list = `document.querySelector('[data-l*=trains]').dataset.sLive == 'ready'`
  await until(p, list)
  assert.equal((await drawn()).length, 3)
  await p.evaluate(`(${press}, ${out})`)
  // the list asks with the same key: its rows are gone at once
  assert.deepEqual(await drawn(), [])
  await late(1)
  assert.deepEqual(await kept(), ['unset', null, null])
  // the write goes on when the page is left, and its answer finds no page
  await p.evaluate(`(${press}, location.href = '/b')`).catch(() => 0)
  await arrive(p, '/b')
  await p.evaluate(out)
  await late(2)
  assert.deepEqual(await kept(), ['unset', null, null])
  // undisturbed it stores, though its own `clear` comes first, as in a sign-in over another person's key
  await p.evaluate(press)
  await late(3)
  assert.deepEqual(await kept(), ['set', '"T2"', '"Ada"'])
  assert.equal(calls.filter(c => c.path === '/book').length, 3)
})

test('an island sends a large object, and many texts at once', async t => {
  const { p, calls } = await open(t, [trains([choose]), book])
  const sent = () => calls.filter(c => c.path === '/book').map(c => c.body)
  // together or alone above what a browser takes with `keepalive`
  const large = { a: { b: 'x'.repeat(70000) } }
  await p.evaluate(`__culm.load('book', ${JSON.stringify(large)})`)
  assert.deepEqual(sent(), [large])
  await p.evaluate(
    `Promise.all(Array.from({ length: 30 }, (_, i) => __culm.load('book', { i, text: 'x'.repeat(3900) })))`,
  )
  assert.equal(sent().length, 31)
})

test('a live row takes its tooltip from its data, and has none where the field is empty', async t => {
  const { p } = await open(
    t,
    [
      trains(
        [said('t', 'to'), choose],
        { bind: { tip: item('secretNote') } },
        LIVE,
      ),
      book,
    ],
    {
      answers: {
        '/trains': [
          { code: 'A', to: 'Wien', secretNote: 'x'.repeat(130) },
          { code: 'B', to: 'Rome' },
        ],
      },
    },
  )
  await p.evaluate(
    `new Promise(ok => { const f = () => document.querySelectorAll('main li').length == 2 ? ok() : setTimeout(f, 10); f() })`,
  )
  assert.deepEqual(
    await all(
      p,
      'main li',
      `[e.getAttribute('data-tip'), e.getAttribute('aria-description')]`,
    ),
    [
      ['x'.repeat(120), 'x'.repeat(120)],
      [null, null],
    ],
  )
  assert.deepEqual(p.errors, [])
})

test('a menu in each row opens at its own button with scripts off', async t => {
  const { p } = await open(
    t,
    [
      trains([
        {
          ...node('more', 'button'),
          props: { label: 'More', opens: 'menu', command: 'toggle-popover' },
        },
        {
          ...node('menu', 'column', [said('m', 'code')]),
          props: { layer: 'popover-auto' },
          style: { base: { anchor: { side: 'bottom', gap: 4 } } },
        },
      ]),
    ],
    { scripts: false },
  )
  const [x, y] = await p.evaluate<[number, number]>(
    `(() => { const r = document.querySelectorAll('main li > button')[1].getBoundingClientRect(); return [r.x + 5, r.y + 5] })()`,
  )
  await p.pointer(x, y, true)
  assert.deepEqual(
    await all(
      p,
      '[popover]:popover-open',
      `[e.id, e.textContent, Math.round(e.getBoundingClientRect().top - document.querySelectorAll('main li > button')[1].getBoundingClientRect().bottom)]`,
    ),
    [['w-menu~1', 'N2', 4]],
  )
})

const SHEET = [
  {
    ...node('sh', 'text'),
    props: {
      level: 'h2',
      runs: [
        { text: 'To ' },
        { text: '', bind: item('to') },
        { text: ' page', bindHref: item('link') },
      ],
    },
  },
  {
    ...node('photo', 'image'),
    bind: { src: item('photo'), alt: item('to') },
  },
  {
    ...node('book', 'button'),
    props: { label: 'Book' },
    bind: { disabled: item('full') },
    style: {
      when: [{ state: 'item.status', is: 'Delayed', decl: { opacity: 0.5 } }],
    },
  },
] as Node[]
const readSheet = `(() => { const s = document.querySelector('dialog'), b = s.querySelector('button'), i = s.querySelector('img'), a = s.querySelector('h2 a');
  return [s.open, s.querySelector('h2').textContent, a?.getAttribute('href') ?? null, i?.getAttribute('src') ?? null, i?.alt, b.disabled, getComputedStyle(b).opacity] })()`

for (const live of [false, true])
  test(`a sheet shows the row of the button that opened it, by keyboard, and gives the focus back: ${live ? 'a live' : 'a static'} list`, async t => {
    const rows = TRAINS.map((x, i) => ({
      ...x,
      link: i ? 'https://example.com/' + x.code : 'javascript:alert(1)',
      photo: 'https://example.com/' + x.code + '.jpg',
    }))
    const { p } = await open(
      t,
      [trains([details()], {}, live ? LIVE : {}), sheet(SHEET)],
      live ? { answers: { '/trains': rows } } : { rows },
    )
    const buttons = `[...document.querySelectorAll('main li > button')]`
    await until(p, `${buttons}.filter(b => b.command).length == 3`)
    const press = async (i: number) => {
      await p.evaluate(`${buttons}[${i}].focus()`)
      await key(p, 'Enter')
      return p.evaluate(readSheet)
    }
    assert.deepEqual(await press(0), [
      true,
      'To Wien page',
      null,
      'https://example.com/N1.jpg',
      'Wien',
      true,
      '0.5',
    ])
    await key(p, 'Escape')
    assert.deepEqual(
      await p.evaluate(
        `[document.querySelector('dialog').open, ${buttons}.indexOf(document.activeElement)]`,
      ),
      [false, 0],
    )
    assert.deepEqual(await press(1), [
      true,
      'To Århus page',
      'https://example.com/N2',
      'https://example.com/N2.jpg',
      'Århus',
      false,
      '1',
    ])
  })

test('a button in a sheet acts on the row it shows, a live list in it keeps its own rows, and with scripts off no empty sheet opens', async t => {
  const nodes: Node[] = [
    trains([details()]),
    sheet([
      SHEET[0]!,
      {
        ...node('book', 'button'),
        props: { label: 'Book' },
        on: [
          { on: 'click', do: { value: 'train', to: item('code') } },
          { on: 'click', do: { load: 'sent' } },
        ],
      },
      {
        ...node('sent', 'box', [node('dv', 'divider')]),
        live: {
          source: 'book',
          load: 'trigger',
          send: { code: { value: 'train' } },
        },
      },
      trains([said('p', 'code')], { id: 'inrow' }, { ...LIVE, id: 'inner' }),
    ]),
  ]
  const { p, calls } = await open(t, nodes)
  const buttons = `[...document.querySelectorAll('main ul:not(dialog ul) > li > button')]`
  await until(p, `document.querySelector('dialog')`)
  await p.evaluate(`${buttons}[1].click()`)
  await until(p, `document.querySelectorAll('dialog li').length == 3`)
  assert.deepEqual(await all(p, 'dialog li', 'e.textContent'), [
    'N1',
    'N2',
    'N3',
  ])
  await p.evaluate(
    `document.querySelector('dialog').close(), ${buttons}[2].click()`,
  )
  assert.equal(
    await p.evaluate(`document.querySelector('dialog h2').textContent`),
    'To Berlin page',
  )
  assert.deepEqual(await all(p, 'dialog li', 'e.textContent'), [
    'N1',
    'N2',
    'N3',
  ])
  await p.evaluate(`document.querySelector('dialog button').click()`)
  await until(p, `document.querySelector('dialog [data-s-live=ready]:not(ul)')`)
  assert.deepEqual(
    calls.filter(c => c.body),
    [{ path: '/book', body: { code: 'N3' } }],
  )

  const off = await open(t, nodes, { scripts: false })
  assert.deepEqual(
    await off.p.evaluate(
      `(() => { document.querySelector('main li > button').click(); return document.querySelector('dialog').open })()`,
    ),
    false,
  )
})

test('a field outside a form sets its value and loads what sends it, and a radio in one row leaves the others alone', async t => {
  const pick: Node = {
    ...node('pick', 'field'),
    props: {
      label: 'Class',
      key: 'pick',
      input: 'radio',
      options: [
        { value: 'a', label: 'A' },
        { value: 'b', label: 'B' },
      ] as never,
    },
    on: [{ on: 'change', do: { value: 'train', from: 'pick' } }],
  }
  const { p, calls } = await open(t, [
    {
      ...node('find', 'field'),
      props: { label: 'Find', key: 'q', input: 'search' },
      on: [{ on: 'change', do: { value: 'train', from: 'q' } }],
    },
    trains(
      [said('t', 'to')],
      { id: 'liverow' },
      {
        id: 'live',
        live: {
          source: 'trains',
          load: 'view',
          send: { q: { value: 'train' } },
        },
      },
    ),
    trains([pick]),
  ])
  await until(
    p,
    `document.querySelectorAll('[data-s-live=ready] li').length == 3`,
  )
  await p.evaluate(
    `(() => { const i = document.querySelector('input[type=search]'); i.value = 'wi'; i.dispatchEvent(new Event('input', { bubbles: true })) })()`,
  )
  await until(
    p,
    `document.documentElement.getAttribute('data-v-train') == 'wi'`,
  )
  await new Promise(ok => setTimeout(ok, 600))
  assert.deepEqual(
    calls.map(c => c.path),
    ['/trains?q=', '/trains?q=wi'],
  )
  await p.evaluate(
    `document.querySelectorAll('input[type=radio]').forEach((e, i) => { if (i == 0 || i == 3) e.click() })`,
  )
  assert.deepEqual(await all(p, 'input[type=radio]:checked', 'e.value'), [
    'a',
    'b',
  ])
})

test('a grid that repeats lays its rows out as before and is read as a list, with no marker or indent', async t => {
  const { p } = await open(
    t,
    [
      {
        ...node('g', 'grid', [node('row', 'box', [said('t', 'code')])]),
        props: { cols: 3 },
        repeat: { source: 'trains' },
      },
    ],
    { scripts: false },
  )
  assert.deepEqual(
    await p.evaluate(
      `(() => { const g = document.querySelector('main ul'), s = getComputedStyle(g), at = [...g.children].map(e => e.getBoundingClientRect()); return [s.display, s.paddingLeft, s.marginTop, s.listStyleType, g.children.length, new Set(at.map(r => r.top)).size, at[0].left < at[1].left] })()`,
    ),
    ['grid', '0px', '0px', 'none', 3, 1, true],
  )
})

const pressing = (id: string, d: object): Node => ({
  ...node(id.toLowerCase(), 'button'),
  props: { label: id },
  on: [{ on: 'click', do: d as never }],
})
const choice = (id: string, props: object, d: object): Node => ({
  ...node(id, 'field'),
  props: { label: id, ...props },
  on: [{ on: 'change', do: d as never }],
})
const counting: Node = {
  ...node('n', 'text'),
  props: {
    level: 'p',
    runs: [
      { text: '', bind: { from: 'list', list: 'trains', field: 'shown' } },
      { text: ' of ' },
      { text: '', bind: { from: 'list', list: 'trains', field: 'total' } },
    ],
  },
}
/** The rows that show, and what the count says. */
const seen = (p: Page) =>
  p.evaluate<string>(
    `new Promise(ok => setTimeout(() => ok([...document.querySelectorAll('main ul > li, main tbody > tr')].filter(e => e.offsetHeight).map(e => e.textContent.slice(0, 2)).join() + ' ' + document.querySelector('[role=status]')?.textContent), 40))`,
  )
const press = (p: Page, label: string) =>
  p.evaluate(
    `[...document.querySelectorAll('button')].find(b => b.textContent.trim() === '${label}').click()`,
  )
const write = (p: Page, selector: string, value: string | boolean) =>
  p.evaluate(
    `(() => { const e = document.querySelector('${selector}'); e.${typeof value === 'boolean' ? 'checked' : 'value'} = ${JSON.stringify(value)}; e.dispatchEvent(new Event('input', { bubbles: true })) })()`,
  )

test('fields and buttons filter a list by its data, and the count follows', async t => {
  const { p } = await open(t, [
    choice(
      'find',
      { input: 'search' },
      { filter: 'trains', field: ['code', 'to'] },
    ),
    choice(
      'late',
      { input: 'checkbox' },
      { filter: 'trains', field: 'status', is: 'Delayed' },
    ),
    choice(
      'time',
      { input: 'checkbox' },
      { filter: 'trains', field: 'status', is: 'On time' },
    ),
    choice(
      'most',
      { input: 'range', min: 0, max: 100, value: 100 },
      { filter: 'trains', field: 'price', bound: 'max' },
    ),
    pressing('Any', { filter: 'trains', field: 'full' }),
    pressing('Full', { filter: 'trains', field: 'full', is: true }),
    counting,
    trains([said('t', 'code')]),
  ])
  assert.equal(await seen(p), 'N1,N2,N3 3 of 3')
  await write(p, 'input[type=search]', ' arhus n2')
  assert.equal(await seen(p), 'N2 1 of 3')
  await write(p, 'input[type=search]', '')
  await write(p, 'input[type=checkbox]', true)
  assert.equal(await seen(p), 'N1 1 of 3')
  await p.evaluate(
    `(() => { const e = document.querySelectorAll('input[type=checkbox]')[1]; e.click() })()`,
  )
  assert.equal(await seen(p), 'N1,N2,N3 3 of 3')
  await write(p, 'input[type=range]', '60')
  assert.equal(await seen(p), 'N2,N3 2 of 3')
  await press(p, 'Full')
  assert.equal(await seen(p), ' 0 of 3')
  assert.deepEqual(
    await all(p, 'main button', `e.getAttribute('aria-pressed')`),
    ['false', 'true'],
  )
  await press(p, 'Any')
  assert.equal(await seen(p), 'N2,N3 2 of 3')
  assert.deepEqual(p.errors, [])
})

test('a table is sorted from its header, a few rows at a time, and its header stays', async t => {
  const rows = [
    ...TRAINS.map(r => ({ ...r })),
    { ...TRAINS[0]!, code: 'N4', price: undefined },
    { ...TRAINS[0]!, code: 'N5', price: 100 },
  ]
  const { p } = await open(
    t,
    [
      choice(
        'by',
        {
          input: 'select',
          placeholder: 'As built',
          options: [{ label: 'Dear', value: 'price desc' }],
        },
        { sort: 'trains' },
      ),
      counting,
      {
        ...node('trains', 'table', [
          node('hr', 'table-row', [
            node('th', 'table-cell', [
              pressing('Price', { sort: 'trains', field: 'price' }),
            ]),
          ]),
          node('tr', 'table-row', [
            node('td', 'table-cell', [said('t', 'code')]),
          ]),
        ]),
        props: { header: true, chunk: 2 },
        repeat: { source: 'trains' },
      },
      pressing('More', { more: 'trains' }),
    ],
    { rows },
  )
  const order = () =>
    p.evaluate(`document.querySelector('th').getAttribute('aria-sort')`)
  assert.equal(await seen(p), 'N1,N2 2 of 5')
  assert.equal(await order(), null)
  await press(p, 'Price')
  assert.equal(await seen(p), 'N2,N3 2 of 5')
  assert.equal(await order(), 'ascending')
  await press(p, 'More')
  await press(p, 'More')
  // a price that is missing is last, both ways
  assert.equal(await seen(p), 'N2,N3,N1,N5,N4 5 of 5')
  await press(p, 'Price')
  assert.equal(await seen(p), 'N5,N1 2 of 5')
  assert.equal(await order(), 'descending')
  await write(p, 'select', '')
  assert.equal(await seen(p), 'N1,N2 2 of 5')
  assert.equal(await order(), null)
  await write(p, 'select', 'price desc')
  assert.equal(await seen(p), 'N5,N1 2 of 5')
  assert.equal(
    await p.evaluate(`document.querySelectorAll('thead tr').length`),
    1,
  )
  assert.deepEqual(p.errors, [])
})

test('a header cell follows the order a site value asks the server for', async t => {
  const by = (id: string, to: string): Node => ({
    ...node(id, 'button'),
    props: { label: id },
    on: [{ on: 'click', do: { value: 'train', to } }],
  })
  const { p } = await open(t, [
    by('up', 'eta'),
    by('down', 'late'),
    by('none', 'code'),
    {
      ...node('trains', 'table', [
        node('hr', 'table-row', [
          {
            ...node('th', 'table-cell'),
            props: { sorted: { value: 'train', asc: 'eta', desc: 'late' } },
          },
        ]),
        node('tr', 'table-row', [
          node('td', 'table-cell', [said('t', 'code')]),
        ]),
      ]),
      props: { header: true },
      repeat: { source: 'trains' },
      ...LIVE,
    },
  ])
  const says = async (label?: string) => {
    if (label) await press(p, label)
    return p.evaluate(
      `new Promise(ok => setTimeout(() => ok(document.querySelector('th').getAttribute('aria-sort')), 40))`,
    )
  }
  assert.equal(await says(), null)
  assert.equal(await says('up'), 'ascending')
  assert.equal(await says('down'), 'descending')
  assert.equal(await says('none'), null)
  assert.deepEqual(p.errors, [])
})

test('after a change of page in place each press does one thing, and no listener is left on the window', async t => {
  const { p } = await open(
    t,
    [
      choice('find', { input: 'search' }, { filter: 'trains', field: 'code' }),
      pressing('Price', { sort: 'trains', field: 'price' }),
      // it starts on an order, also on a page that came in place
      choice(
        'by',
        {
          input: 'select',
          value: 'price desc',
          options: [{ label: 'Dear', value: 'price desc' }],
        },
        { sort: 'trains' },
      ),
      counting,
      trains([said('t', 'code'), details({ id: 'open' })]),
      sheet([
        {
          ...said('name', 'to'),
          props: { level: 'h2', runs: [{ text: '', bind: item('to') }] },
        },
      ]),
    ],
    { site: { navigation: 'swap' } },
  )
  assert.equal(await seen(p), 'N1,N3,N2 3 of 3')
  await p.evaluate(
    `(() => { window.was = 1; window.added = 0; const add = window.addEventListener; window.addEventListener = function (...a) { window.added++; return add.apply(this, a) }; const a = document.createElement('a'); a.href = '/b'; a.id = 'go'; document.querySelector('main').append(a) })()`,
  )
  for (const to of ['/b', '/']) {
    await p.evaluate(
      `(() => { let a = document.querySelector('#go'); if (!a) { a = document.createElement('a'); a.id = 'go'; document.querySelector('main').append(a) } a.href = '${to}'; a.click() })()`,
    )
    await until(
      p,
      `location.pathname === '${to}' && !document.querySelector('#go')`,
    )
    // the same window: the page was not loaded in full
    assert.equal(await p.evaluate('window.was'), 1)
    assert.equal(await seen(p), 'N1,N3,N2 3 of 3')
    // a press wired twice would sort up and turn round
    await press(p, 'Price')
    assert.equal(await seen(p), 'N2,N3,N1 3 of 3')
    await write(p, 'input[type=search]', 'n3')
    assert.equal(await seen(p), 'N3 1 of 3')
    await p.evaluate(
      `[...document.querySelectorAll('li')].find(e => e.offsetHeight).querySelector('button').click()`,
    )
    assert.deepEqual(
      await p.evaluate(
        `[document.querySelector('dialog').open, document.querySelector('dialog h2').textContent]`,
      ),
      [true, 'Berlin'],
    )
    await p.evaluate(`document.querySelector('dialog').close()`)
  }
  assert.equal(await p.evaluate('window.added'), 0)
  assert.deepEqual(p.errors, [])
})

test('with scripts off a filtered list shows every row and the counts are right', async t => {
  const { p } = await open(
    t,
    [
      choice('find', { input: 'search' }, { filter: 'trains', field: 'code' }),
      counting,
      trains([said('t', 'code')]),
    ],
    { scripts: false },
  )
  assert.deepEqual(
    await all(
      p,
      'main li, [role=status]',
      'e.offsetHeight ? e.textContent : null',
    ),
    ['3 of 3', 'N1', 'N2', 'N3'],
  )
})

test('the keyboard sorts from the header, and Tab follows the new order', async t => {
  const { p } = await open(t, [
    pressing('Price', { sort: 'trains', field: 'price' }),
    trains([
      {
        ...node('go', 'button'),
        props: { label: 'x' },
        bind: { label: item('code') },
        on: [{ on: 'click', do: { value: 'train', to: item('code') } }],
      },
    ]),
  ])
  await p.evaluate(`document.querySelector('main button').focus()`)
  await key(p, 'Enter')
  assert.equal(await p.evaluate(`document.activeElement.textContent`), 'Price')
  // the rows moved in the page itself, so the next stop is the first of the new order
  assert.deepEqual(await all(p, 'main button', 'e.textContent'), [
    'Price',
    'N2',
    'N3',
    'N1',
  ])
})

test('a sort button inside a row that moved still sorts once, and the empty choice goes back to the order as built', async t => {
  const { p } = await open(t, [
    choice(
      'by',
      {
        input: 'select',
        placeholder: 'As built',
        options: [{ label: 'Seats', value: 'seats' }],
      },
      { sort: 'trains' },
    ),
    {
      ...node('trains', 'table', [
        node('hr', 'table-row', [
          node('th', 'table-cell', [
            pressing('Dear', { sort: 'trains', field: 'price' }),
          ]),
        ]),
        node('tr', 'table-row', [
          node('td', 'table-cell', [
            said('t', 'code'),
            pressing('Turn', { sort: 'trains', field: 'price' }),
          ]),
        ]),
      ]),
      props: { header: true },
      repeat: { source: 'trains', sort: { field: 'price', dir: 'desc' } },
    },
    counting,
  ])
  const order = () =>
    p.evaluate(`document.querySelector('th').getAttribute('aria-sort')`)
  assert.equal(await seen(p), 'N1,N3,N2 3 of 3')
  await write(p, 'select', 'seats')
  assert.equal(await seen(p), 'N1,N2,N3 3 of 3')
  assert.equal(await order(), null)
  await write(p, 'select', '')
  assert.equal(await seen(p), 'N1,N3,N2 3 of 3')
  assert.equal(await order(), 'descending')
  await press(p, 'Turn')
  assert.equal(await seen(p), 'N2,N3,N1 3 of 3')
  await press(p, 'Turn')
  assert.equal(await seen(p), 'N1,N3,N2 3 of 3')
})

for (const kind of ['table', 'grid'] as const)
  test(`turn and more page a ${kind}, and a turn past its end goes round`, async t => {
    const cell: Node =
      kind === 'table'
        ? node('tr', 'table-row', [
            node('td', 'table-cell', [said('t', 'code')]),
          ])
        : node('tr', 'box', [said('t', 'code')])
    const { p } = await open(t, [
      {
        ...node('trains', kind, [cell]),
        props: { chunk: 2, ...(kind === 'grid' && { cols: 2 }) },
        repeat: { source: 'trains' },
      },
      pressing('Next', { turn: 'trains', by: 1 }),
      pressing('Back', { turn: 'trains', by: -1 }),
      pressing('More', { more: 'trains' }),
      counting,
    ])
    /** The rows that show, in the order they are seen: down, then across. */
    const placed = () =>
      p.evaluate<string>(
        `[...document.querySelectorAll('main ul > li, main tbody > tr')].filter(e => e.offsetHeight).map(e => [e.getBoundingClientRect(), e.textContent.slice(0, 2)]).sort(([a], [b]) => a.top - b.top || a.left - b.left).map(x => x[1]).join()`,
      )
    assert.equal(await placed(), 'N1,N2')
    await press(p, 'Next')
    assert.equal(await placed(), 'N2,N3')
    await press(p, 'Next')
    // a row of a table takes no `order`, so a table goes from its last full window to its first, and back
    if (kind === 'grid') {
      assert.equal(await placed(), 'N3,N1')
      await press(p, 'Next')
    }
    assert.equal(await placed(), 'N1,N2')
    await press(p, 'Back')
    assert.equal(await placed(), kind === 'table' ? 'N2,N3' : 'N3,N1')
    // more rows than there are after this place: a table starts earlier
    await press(p, 'More')
    assert.equal(await placed(), kind === 'table' ? 'N1,N2,N3' : 'N3,N1,N2')
  })

test('a live row with half a character in its field is drawn, filled into a sheet and sent, and nothing throws', async t => {
  const odd = 'a\ud800b'
  const { p, calls } = await open(
    t,
    [
      trains(
        [
          said('t', 'code'),
          {
            ...details(),
            on: [
              { on: 'click', do: { value: 'train', to: item('code') } },
              { on: 'click', do: { load: 'one' } },
            ],
          },
        ],
        {},
        LIVE,
      ),
      sheet([
        {
          ...said('name', 'code'),
          props: { level: 'h2', runs: [{ text: '', bind: item('code') }] },
        },
      ]),
      {
        ...node('one', 'column', [node('sp', 'divider')]),
        live: {
          source: 'book',
          load: 'trigger',
          send: { code: { value: 'train' } },
        },
      },
    ],
    { answers: { '/trains': [{ ...TRAINS[0]!, code: odd }] } },
  )
  await until(p, `document.querySelector('main li button')`)
  await p.evaluate(`document.querySelector('main li button').click()`)
  await until(p, `document.querySelector('dialog').open`)
  assert.equal(
    await p.evaluate(`document.querySelector('dialog h2').textContent.length`),
    3,
  )
  for (let i = 0; i < 100 && !calls.some(c => c.body); i++)
    await new Promise(ok => setTimeout(ok, 20))
  assert.deepEqual(
    calls.find(c => c.body),
    { path: '/book', body: { code: odd } },
  )
  assert.deepEqual(p.errors, [])
})

test('a live row whose field holds nothing of the type of the value switches its button off and sends nothing', async t => {
  const click = (
    id: string,
    value: string,
    field: string,
    more = {},
  ): Node => ({
    ...node(id, 'button'),
    props: { label: id },
    on: [
      { on: 'click', do: { value, to: item(field) } },
      { on: 'click', do: { load: 'one' } },
    ],
    ...more,
  })
  const rows = [
    { code: 'N1', seats: 41, full: false },
    { code: 42, seats: 'forty two', full: 'yes' },
    {},
    { code: null, seats: null, full: null },
    { code: { a: 1 }, seats: { a: 1 }, full: [true] },
    { code: '', seats: '', full: '' },
    { code: 'N7', seats: '7', full: 'false' },
    5,
    null,
    { code: 'N9', seats: 9, full: true },
  ]
  const { p, calls } = await open(
    t,
    [
      trains(
        [
          click('a', 'train', 'code'),
          click('b', 'seats', 'seats', { bind: { disabled: item('full') } }),
          click('c', 'full', 'full'),
          {
            ...click('d', 'train', 'code'),
            props: { label: 'd', disabled: true },
          },
          details(),
        ],
        {},
        LIVE,
      ),
      sheet([
        {
          ...node('h', 'text'),
          props: { level: 'h2', runs: [{ text: 'One' }] },
        },
        click('e', 'seats', 'seats'),
      ]),
      {
        ...node('one', 'column', [node('sp', 'divider')]),
        live: {
          source: 'book',
          load: 'trigger',
          send: {
            code: { value: 'train' },
            seats: { value: 'seats' },
            full: { value: 'full' },
          },
        },
      },
    ],
    {
      site: {
        values: [
          { name: 'train', type: 'text', initial: '', keep: 'view' },
          { name: 'seats', type: 'number', initial: 0, keep: 'view' },
          { name: 'full', type: 'boolean', initial: false, keep: 'view' },
        ],
      },
      answers: { '/trains': rows },
    },
  )
  await until(
    p,
    `document.querySelectorAll('main li').length == ${rows.length}`,
  )
  const off = (n: number) =>
    all(p, `main li button:nth-of-type(${n})`, 'e.disabled')
  assert.deepEqual(await off(1), [
    ...[false, false, true, true, true],
    ...[false, false, true, true, false],
  ])
  assert.deepEqual(await off(2), [
    ...[false, true, true, true, true],
    ...[true, false, true, true, true],
  ])
  assert.deepEqual(await off(3), [
    ...[false, true, true, true, true],
    ...[true, false, true, true, false],
  ])
  assert.ok((await off(4)).every(Boolean))
  const press = async (js: string) => {
    calls.length = 0
    await p.evaluate(
      `new Promise(ok => { ${js}.click(); setTimeout(ok, 150) })`,
    )
    return calls.map(c => c.body)
  }
  const button = (row: number, n: number) =>
    `document.querySelectorAll('main li')[${row}].querySelectorAll('button')[${n}]`
  assert.deepEqual(await press(button(0, 1)), [
    { code: '', seats: 41, full: false },
  ])
  for (const row of [1, 2, 3, 4, 5, 7, 8])
    assert.deepEqual(await press(button(row, 1)), [], String(row))
  assert.deepEqual(await press(button(6, 1)), [
    { code: '', seats: 7, full: false },
  ])
  // the button of a sheet follows the row the sheet shows, back and forth
  const inSheet = async (row: number) => {
    await p.evaluate(`document.querySelector('dialog').close()`)
    await press(button(row, 4))
    return press(`document.querySelector('dialog button')`)
  }
  assert.deepEqual(await inSheet(0), [{ code: '', seats: 41, full: false }])
  assert.deepEqual(await inSheet(1), [])
  assert.deepEqual(await inSheet(6), [{ code: '', seats: 7, full: false }])
  assert.deepEqual(p.errors, [])
})

for (const live of [false, true])
  test(`a second row pressed while the first is on its way is refused whole, and the page goes on naming the first: ${live ? 'a live' : 'a static'} list`, async t => {
    const act: Node['on'] = [
      { on: 'click', do: { value: 'train', to: item('code') } },
      { on: 'click', do: { load: 'book' } },
    ]
    const wait = { '/book': 600 }
    const { p, calls } = await open(
      t,
      [
        trains(
          [
            {
              ...node('b', 'button'),
              props: { label: 'Book' },
              on: act,
            },
            { ...details(), on: act },
            {
              ...node('undo', 'button'),
              props: { label: 'Send and forget' },
              // the later parts of one press are not a second one
              on: [...act, { on: 'click', do: { clear: 'train' } }],
            },
          ],
          {},
          live ? LIVE : {},
        ),
        sheet([
          {
            ...node('h', 'text'),
            props: { level: 'h2', runs: [{ text: '', bind: item('code') }] },
          },
        ]),
        {
          ...node('says', 'text'),
          props: {
            level: 'p',
            runs: [{ text: '', bind: { from: 'value', field: 'train' } }],
          },
        },
        book,
      ],
      { wait },
    )
    await until(p, `document.querySelectorAll('main li').length == 3`)
    const press = (row: number, n: number) =>
      p.evaluate(
        `document.querySelectorAll('main li')[${row}].querySelectorAll('button')[${n}].click()`,
      )
    const idle = `document.querySelector('[data-l*=book]').dataset.sLive != 'sending'`
    const sent = () =>
      calls
        .filter(c => c.path === '/book')
        .map(c => (c.body as { code: string }).code)
    const name = () =>
      p.evaluate(`document.querySelector('[data-v-text=train]').textContent`)
    await press(0, 0)
    await press(1, 0)
    await press(2, 1)
    // nor does the same row again open its sheet
    await press(0, 1)
    assert.equal(await name(), 'N1')
    assert.equal(
      await p.evaluate(`document.querySelector('dialog').open`),
      false,
    )
    await until(p, idle)
    assert.equal(await name(), 'N1')
    assert.deepEqual(sent(), ['N1'])
    // once it is answered the next row is taken
    await press(1, 0)
    assert.equal(await name(), 'N2')
    await until(p, idle)
    await press(2, 2)
    assert.equal(await name(), '')
    await until(p, idle)
    assert.deepEqual(sent(), ['N1', 'N2', 'N3'])
    assert.deepEqual(p.errors, [])
  })

for (const live of [false, true])
  for (const by of ['load', 'value'] as const)
    test(`a live list in a sheet empties when another row opens it, and never shows the rows of the one before: ${live ? 'a live' : 'a static'} list, loaded by its ${by}`, async t => {
      const stop = (n: number) => `/stops?seats=${n}`
      const rows = [
        { ...TRAINS[0]!, seats: 1 },
        { ...TRAINS[1]!, seats: 2 },
        // the same question as the first row
        { ...TRAINS[2]!, seats: 1 },
      ]
      const wait: Record<string, number> = {}
      const { p, calls } = await open(
        t,
        [
          trains(
            [
              {
                ...details(),
                on: [
                  { on: 'click', do: { value: 'seats', to: item('seats') } },
                  ...(by === 'load'
                    ? [{ on: 'click', do: { load: 'inner' } } as const]
                    : []),
                ],
              },
            ],
            {},
            live ? LIVE : {},
          ),
          sheet([
            SHEET[0]!,
            trains(
              [said('p', 'code')],
              { id: 'inrow' },
              {
                id: 'inner',
                live: {
                  source: 'stops',
                  load: by === 'load' ? 'trigger' : 'view',
                  send: { seats: { value: 'seats' } },
                },
              },
            ),
          ]),
        ],
        {
          rows,
          wait,
          answers: {
            '/trains': rows,
            [stop(0)]: [{ code: 'none' }],
            [stop(1)]: [{ code: 'S1' }],
            [stop(2)]: [{ code: 'S2' }],
          },
          site: {
            liveSources: [
              ...LIVE_SITE.liveSources,
              { name: 'stops', backend: 'api', path: '/stops' },
            ],
            values: [
              { name: 'seats', type: 'number', initial: 0, keep: 'view' },
            ],
          },
        },
      )
      await until(
        p,
        `document.querySelectorAll('main ul:not(dialog ul) > li > button').length == 3`,
      )
      const now = `[document.querySelector('dialog h2').textContent, document.querySelector('dialog ul').dataset.sLive, ...[...document.querySelectorAll('dialog li')].map(e => e.textContent)]`
      const press = (row: number) =>
        p.evaluate(
          `(() => { document.querySelector('dialog').close(); document.querySelectorAll('main ul:not(dialog ul) > li > button')[${row}].click(); return ${now} })()`,
        )
      const settled = (state: string) =>
        until(
          p,
          `document.querySelector('dialog ul').dataset.sLive == '${state}'`,
        )
      if (by === 'value') await settled('ready')
      assert.deepEqual(await press(0), ['To Wien page', 'loading'])
      await settled('ready')
      assert.deepEqual(await p.evaluate(now), ['To Wien page', 'ready', 'S1'])
      // the answer of the row before, still on its way, is not taken either
      wait[stop(1)] = 500
      wait[stop(2)] = 700
      assert.deepEqual(await press(1), ['To Århus page', 'loading'])
      await settled('ready')
      assert.deepEqual(await p.evaluate(now), ['To Århus page', 'ready', 'S2'])
      calls.length = 0
      wait[stop(1)] = 200
      await press(0)
      for (let i = 0; i < 100 && !calls.length; i++)
        await new Promise(ok => setTimeout(ok, 20))
      wait[stop(2)] = -1
      // a list that follows its value asks again only after 300 ms, and that answer comes before
      await p.evaluate(
        `window.drawn = 0, new MutationObserver(m => window.drawn += m.flatMap(x => [...x.addedNodes]).length).observe(document.querySelector('dialog ul'), { childList: true })`,
      )
      assert.deepEqual(await press(1), ['To Århus page', 'loading'])
      await settled('error')
      await new Promise(ok => setTimeout(ok, 600))
      assert.equal(await p.evaluate('window.drawn'), 0)
      assert.deepEqual(await p.evaluate(now), ['To Århus page', 'error'])
      // another row with the same question keeps the answer it has
      wait[stop(1)] = 0
      await press(0)
      await settled('ready')
      wait[stop(1)] = 300
      const [head, , ...left] = (await press(2)) as string[]
      assert.deepEqual([head, ...left], ['To Berlin page', 'S1'])
      assert.deepEqual(
        p.errors.filter(e => !/status of 500/.test(e)),
        [],
      )
    })

for (const method of ['GET', 'POST'] as const)
  test(`a live list in a sheet has no rows after a sign-out, in this tab or another, nor draws an answer to before: ${method}`, async t => {
    const wait: Record<string, number> = {}
    const { p, calls } = await open(
      t,
      [
        trains([details()]),
        sheet([
          SHEET[0]!,
          trains(
            [said('p', 'code')],
            { id: 'inrow' },
            {
              id: 'inner',
              live: {
                source: 'mine',
                load: 'trigger',
                send: { who: { value: 'who' } },
              },
            },
          ),
          {
            ...node('find', 'button'),
            props: { label: 'Find' },
            on: [{ on: 'click', do: { load: 'inner' } }],
          },
        ]),
      ],
      {
        wait,
        site: {
          liveSources: [
            ...LIVE_SITE.liveSources,
            { name: 'mine', backend: 'api', path: '/mine', method },
          ],
          values: [{ name: 'who', type: 'text', initial: '', keep: 'visits' }],
        },
      },
    )
    await p.evaluate(`document.querySelector('main li > button').click()`)
    const now = () =>
      p.evaluate(
        `[document.querySelector('dialog').open, document.querySelectorAll('dialog li').length]`,
      )
    const find = async () => {
      const n = calls.length
      await p.evaluate(
        `[...document.querySelectorAll('dialog button')].find(b => b.textContent == 'Find').click()`,
      )
      for (let i = 0; i < 100 && calls.length == n; i++)
        await new Promise(ok => setTimeout(ok, 20))
    }
    const ada = async () => {
      await p.evaluate(`__culm.set('who', 'Ada')`)
      await find()
      await until(p, `document.querySelectorAll('dialog li').length == 3`)
    }
    for (const out of [
      `__culm.set('who', '')`,
      // as another tab does it
      `(localStorage.removeItem('culm-v-who'), dispatchEvent(new StorageEvent('storage', { key: 'culm-v-who', storageArea: localStorage })))`,
    ]) {
      wait['/mine'] = wait['/mine?who=Ada'] = 0
      await ada()
      wait['/mine'] = wait['/mine?who=Ada'] = 400
      await find()
      wait['/mine?who='] = -1
      await p.evaluate(`void ${out}`)
      assert.deepEqual(await now(), [true, 0])
      await new Promise(ok => setTimeout(ok, 700))
      assert.deepEqual(await now(), [true, 0])
    }
    assert.deepEqual(
      p.errors.filter(e => !/status of 500/.test(e)),
      [],
    )
  })

test('a link in a sheet is the link the row has, and a word that is no address is none in both', async t => {
  const links = [
    'home',
    '/about',
    '//evil.example/x',
    'https://example.com/a',
    'ada@example.com',
    'mailto:ada@example.com',
  ]
  const go = (id: string): Node => ({
    ...node(id, 'text'),
    props: {
      level: id === 'go' ? 'h2' : 'p',
      runs: [{ text: 'Go', bindHref: item('link') }],
    },
  })
  const { p, html } = await open(
    t,
    [trains([go('gorow'), details()]), sheet([go('go')])],
    { rows: links.map((link, i) => ({ ...TRAINS[0]!, code: `N${i}`, link })) },
  )
  const seen: unknown[] = []
  for (let i = 0; i < links.length; i++)
    seen.push(
      await p.evaluate(
        `(() => { const li = document.querySelectorAll('main ul > li')[${i}], s = document.querySelector('dialog'); s.close(); li.querySelector('button').click()
          const a = li.querySelector('a'), b = s.querySelector('h2 a'); return [a && (a.dataset.u ? 'mailto:' + a.dataset.u + '@' + a.dataset.d : a.getAttribute('href')), b.getAttribute('href')?.replace(location.origin, '') ?? null] })()`,
      ),
    )
  assert.deepEqual(seen, [
    [null, null],
    ['/about', '/about'],
    [null, null],
    ['https://example.com/a', 'https://example.com/a'],
    ['mailto:ada@example.com', 'mailto:ada@example.com'],
    ['mailto:ada@example.com', 'mailto:ada@example.com'],
  ])
  assert.ok(!html.includes('ada@example.com'))
})

test('after Back the rows follow what the fields show again', async t => {
  const { p } = await open(t, [
    choice(
      'find',
      { input: 'search', label: 'Find' },
      { filter: 'trains', field: 'to' },
    ),
    choice(
      'by',
      {
        input: 'select',
        label: 'Sort',
        placeholder: 'As built',
        options: [
          { label: 'Price', value: 'price' },
          { label: 'Seats', value: 'seats desc' },
        ],
      },
      { sort: 'trains' },
    ),
    choice(
      'full',
      { input: 'checkbox', label: 'Full' },
      { filter: 'trains', field: 'full', is: false },
    ),
    trains([said('t', 'code')]),
    counting,
  ])
  await write(p, 'input[type=search]', 'r')
  await write(p, 'select', 'seats desc')
  await p.evaluate(`document.querySelector('input[type=checkbox]').click()`)
  assert.equal(await seen(p), 'N3,N2 2 of 3')
  await p.evaluate(`location.href = '/b'`)
  await arrive(p, '/b')
  await p.evaluate(`history.back()`)
  await arrive(p, '/')
  // whichever way the browser brings the page back, with what was typed or without it
  const shown = () =>
    p.evaluate(
      `[document.querySelector('input[type=search]').value, document.querySelector('select').value, document.querySelector('input[type=checkbox]').checked, performance.getEntriesByType('navigation')[0].type]`,
    )
  assert.deepEqual(await shown(), ['r', 'seats desc', true, 'back_forward'])
  await until(
    p,
    `document.querySelectorAll('main ul > li:not([hidden])').length == 2`,
  )
  assert.equal(await seen(p), 'N3,N2 2 of 3')
  assert.deepEqual(p.errors, [])
})

/** Changes a mark of the page as it is served: the name of a field a source of the tests does not have. */
const named = (from: string, to: string) => (html: string) =>
  html
    .replaceAll(`&quot;${from}&quot;`, `&quot;${to}&quot;`)
    .replaceAll(`data-l-text="${from}"`, `data-l-text="${to}"`)

test('a sheet keeps no address, picture or word of the row before, and none of the prototype', async t => {
  const { p } = await open(t, [trains([details()]), sheet(SHEET)], {
    edit: named('to', 'toString'),
    rows: [
      {
        code: 'N1',
        to: 'Wien',
        full: false,
        status: 'On time',
        link: 'https://example.com/1',
        photo: 'https://example.com/1.jpg',
      },
      { code: 'N2', full: false, status: 'On time' },
      // a picture's address is http or https, a link's may be mailto too
      {
        code: 'N3',
        to: 'Berlin',
        full: false,
        status: 'On time',
        link: 'mailto:a@example.com',
        photo: 'mailto:a@example.com',
      },
    ],
  })
  const show = (row: number) =>
    p.evaluate(
      `(() => { document.querySelector('dialog').close(); document.querySelectorAll('main ul > li > button')[${row}].click(); return ${readSheet}.slice(1, 4) })()`,
    )
  assert.deepEqual(await show(0), [
    'To Wien page',
    'https://example.com/1',
    'https://example.com/1.jpg',
  ])
  assert.deepEqual(await show(1), ['To  page', null, null])
  assert.deepEqual(await show(2), [
    'To Berlin page',
    'mailto:a@example.com',
    null,
  ])
})

test('a live row follows its data by type: a layer is not taken for a word that looks like the number, and pressed says true or false', async t => {
  const { p } = await open(
    t,
    [
      trains(
        [
          {
            ...node('b', 'button'),
            props: { label: 'Seat' },
            bind: { pressed: item('full') },
          },
        ],
        {
          style: {
            base: { opacity: 1 },
            when: [{ state: 'item.seats', is: 4, decl: { opacity: 0.5 } }],
          },
        },
        LIVE,
      ),
    ],
    {
      answers: {
        '/trains': [
          { code: 'A', seats: 4, full: true },
          { code: 'B', seats: '4', full: 'true' },
          { code: 'C', seats: [4] },
        ],
      },
    },
  )
  await until(p, `document.querySelectorAll('main li').length == 3`)
  assert.deepEqual(
    await all(
      p,
      'main li',
      `[getComputedStyle(e).opacity, e.querySelector('button').getAttribute('aria-pressed')]`,
    ),
    [
      ['0.5', 'true'],
      ['1', 'false'],
      ['0.5', 'false'],
    ],
  )
})

test('a filter by data keeps the tag, the chunk and the place of the list tools', async t => {
  const tag = (label: string, tag?: string): Node => ({
    ...node(label.toLowerCase(), 'button'),
    props: { label, ...(tag && { tag }) },
    on: [{ on: 'click', do: { filter: 'trains' } }],
  })
  const { p } = await open(t, [
    tag('Any'),
    tag('Seats', 'seat'),
    choice(
      'find',
      { input: 'search', label: 'Find' },
      { filter: 'trains', field: 'to' },
    ),
    choice(
      'late',
      { input: 'checkbox', label: 'On time' },
      { filter: 'trains', field: 'status', is: 'On time' },
    ),
    pressing('Next', { turn: 'trains', by: 1 }),
    pressing('More', { more: 'trains' }),
    trains(
      [said('t', 'code')],
      { bind: { tag: item('tags') } },
      { props: { chunk: 1 } },
    ),
    counting,
  ])
  assert.equal(await seen(p), 'N1 1 of 3')
  await write(p, 'input[type=checkbox]', true)
  assert.equal(await seen(p), 'N2 1 of 3')
  await press(p, 'Next')
  assert.equal(await seen(p), 'N3 1 of 3')
  await press(p, 'Next')
  assert.equal(await seen(p), 'N2 1 of 3')
  await press(p, 'More')
  assert.equal(await seen(p), 'N2,N3 2 of 3')
  await write(p, 'input[type=checkbox]', false)
  await press(p, 'Seats')
  assert.equal(await seen(p), 'N1 1 of 3')
  // the word finds two rows, of which one has the tag
  await write(p, 'input[type=search]', 'i')
  await press(p, 'More')
  assert.equal(await seen(p), 'N1 1 of 3')
  await press(p, 'Any')
  await press(p, 'More')
  assert.equal(await seen(p), 'N1,N3 2 of 3')
})

test('what each kind of field compares', async t => {
  const rows = [
    {
      code: 'N1',
      to: 'Straße कि',
      status: '2026-03-01T10:00',
      seats: 2,
      price: 5,
      full: true,
    },
    {
      code: 'N2',
      to: 'Weststadt का',
      status: '2026-03-02',
      seats: 4,
      full: false,
    },
    { code: 'N3', to: 'İstanbul Süd', seats: 6, price: 50, full: false },
  ]
  const { p } = await open(
    t,
    [
      choice('any', { input: 'search', label: 'Any' }, { filter: 'trains' }),
      choice(
        'find',
        { input: 'text', label: 'Find' },
        { filter: 'trains', field: ['code', 'to'] },
      ),
      choice(
        'day',
        { input: 'date', label: 'Until' },
        { filter: 'trains', field: 'status', bound: 'max' },
      ),
      choice(
        'price',
        { input: 'number', label: 'Up to' },
        { filter: 'trains', field: 'price', bound: 'max' },
      ),
      choice(
        'least',
        { input: 'range', label: 'From', min: 0, max: 10, value: 0 },
        { filter: 'trains', field: 'seats', bound: 'min' },
      ),
      choice(
        'full',
        { input: 'checkbox', label: 'Full' },
        { filter: 'trains', field: 'full' },
      ),
      choice(
        'seats',
        {
          input: 'radio',
          label: 'Seats',
          options: [
            { label: 'Two', value: '2' },
            { label: 'Four', value: '4' },
          ],
        },
        { filter: 'trains', field: 'seats' },
      ),
      pressing('All', { filter: 'trains', field: 'code' }),
      pressing('One', { filter: 'trains', field: 'code', is: 'N1' }),
      trains([
        said('t', 'code'),
        said('t2', 'to'),
        {
          ...node('b', 'button'),
          props: { label: 'Details' },
          on: [{ on: 'click', do: { filter: 'trains', field: 'code' } }],
        },
      ]),
    ],
    { rows, edit: named('full', 'toString') },
  )
  const rowsNow = async () => (await seen(p)).split(' ')[0]
  const after = async (selector: string, value: string | boolean) => {
    await write(p, selector, value)
    const now = await rowsNow()
    await write(p, selector, typeof value === 'boolean' ? false : '')
    return now
  }
  assert.equal(await rowsNow(), 'N1,N2,N3')
  // every word, in any order, with no case or accents; the words of a button are none of the row's
  assert.equal(await after('input[type=search]', 'SUD istan'), 'N3')
  assert.equal(await after('input[type=search]', 'sud west'), '')
  assert.equal(await after('input[type=search]', 'details'), '')
  assert.equal(await after('input[type=search]', 'strasse'), 'N1')
  assert.equal(await after('input:not([type])', 'कि'), 'N1')
  assert.equal(await after('input:not([type])', 'n2 stadt'), 'N2')
  // the last day is in it whole, and a row with no day or price is not
  assert.equal(await after('input[type=date]', '2026-03-01'), 'N1')
  assert.equal(await after('input[type=date]', '2026-03-02'), 'N1,N2')
  assert.equal(await after('input[type=number]', '50'), 'N1,N3')
  assert.equal(await after('input[type=checkbox]', true), 'N1')
  await write(p, 'input[type=range]', '3')
  assert.equal(await rowsNow(), 'N2,N3')
  // a field that is off does not filter
  await p.evaluate(
    `document.querySelector('input[type=range]').disabled = true`,
  )
  assert.equal(await after('input:not([type])', 'n'), 'N1,N2,N3')
  await press(p, 'One')
  assert.equal(await rowsNow(), 'N1')
  await press(p, 'All')
  assert.equal(await rowsNow(), 'N1,N2,N3')
  await write(p, 'input[type=radio][value="4"]', true)
  assert.equal(await rowsNow(), 'N2')
  assert.deepEqual(p.errors, [])
})

test('texts sort by the language of the page and by the numbers in them, numbers as numbers, and every control says the order', async t => {
  const rows = [
    { code: 'N10', to: 'Århus', price: -0.5 },
    { code: 'N9', to: 'Zagreb', price: 10 },
    { code: 'N1', to: 'Wien', price: -5 },
    { code: 'N2', to: 'Berlin', price: 2.5 },
  ]
  const by = (id: string, options: string[]) =>
    choice(
      id,
      {
        input: 'select',
        label: id,
        value: options[0],
        options: options.map(value => ({ label: value, value })),
      },
      { sort: 'trains' },
    )
  const { p } = await open(
    t,
    [
      by('sel', ['price desc', 'price', 'to']),
      pressing('Up', { sort: 'trains', field: 'price', dir: 'asc' }),
      pressing('Down', { sort: 'trains', field: 'price', dir: 'desc' }),
      pressing('Town', { sort: 'trains', field: 'to' }),
      pressing('Code', { sort: 'trains', field: 'code' }),
      trains([
        said('t', 'code'),
        pressing('Mine', { sort: 'trains', field: 'code' }),
      ]),
    ],
    { rows, edit: h => h.replace(/<html lang="[^"]*"/, '<html lang="sv"') },
  )
  const now = async (label?: string) => {
    if (label) await press(p, label)
    return p.evaluate(
      `[[...document.querySelectorAll('main ul > li p')].map(e => e.textContent).join(), document.querySelector('select').value, ...[...document.querySelectorAll('button')].slice(0, 2).map(e => e.getAttribute('aria-pressed'))]`,
    )
  }
  // the select starts on an order
  assert.deepEqual(await now(), ['N9,N2,N10,N1', 'price desc', 'false', 'true'])
  assert.deepEqual(await now('Up'), ['N1,N10,N2,N9', 'price', 'true', 'false'])
  assert.deepEqual(await now('Down'), [
    'N9,N2,N10,N1',
    'price desc',
    'false',
    'true',
  ])
  // in Swedish the last letter is after Z
  assert.deepEqual(await now('Town'), ['N2,N1,N9,N10', 'to', 'false', 'false'])
  assert.deepEqual(await now('Code'), ['N1,N2,N9,N10', '', 'false', 'false'])
  // a button in a row keeps the focus as its row moves
  await p.evaluate(`document.querySelector('main li button').focus()`)
  await key(p, 'Enter')
  assert.deepEqual(await now(), ['N10,N9,N2,N1', '', 'false', 'false'])
  assert.equal(
    await p.evaluate(
      `document.activeElement.closest('li')?.querySelector('p').textContent`,
    ),
    'N1',
  )
})

test('a second run changes nothing, a count is written only when it changes, and a header that is gone is let go', async t => {
  const { p } = await open(t, [
    choice(
      'find',
      { input: 'search', label: 'Find' },
      { filter: 'trains', field: 'code' },
    ),
    pressing('Late', { value: 'train', to: 'late' }),
    counting,
    choice(
      'by',
      {
        input: 'select',
        label: 'Sort',
        placeholder: 'As built',
        options: [{ label: 'Last', value: 'code desc' }],
      },
      { sort: 'trains' },
    ),
    {
      ...node('trains', 'table', [
        node('hr', 'table-row', [
          {
            ...node('th', 'table-cell', [
              pressing('Code', { sort: 'trains', field: 'code' }),
            ]),
          },
          {
            ...node('th2', 'table-cell'),
            props: { sorted: { value: 'train', asc: 'eta', desc: 'late' } },
          },
        ]),
        node('tr', 'table-row', [
          node('td', 'table-cell', [said('t', 'code')]),
          node('td2', 'table-cell'),
        ]),
      ]),
      props: { header: true },
      repeat: { source: 'trains' },
    },
  ])
  await p.evaluate(
    `window.counted = 0, new MutationObserver(m => window.counted += m.length).observe(document.querySelector('[role=status]'), { subtree: true, childList: true, characterData: true })`,
  )
  await write(p, 'select', 'code desc')
  await p.evaluate(ROWS_SCRIPT)
  // a second one would take this order for the one the page was built in
  await write(p, 'select', '')
  assert.equal(await seen(p), 'N1,N2,N3 3 of 3')
  await press(p, 'Code')
  await press(p, 'Code')
  assert.equal(await seen(p), 'N3,N2,N1 3 of 3')
  await write(p, 'input[type=search]', 'n')
  await seen(p)
  assert.equal(await p.evaluate('window.counted'), 0)
  await write(p, 'input[type=search]', 'n1')
  assert.equal(await seen(p), 'N1 1 of 3')
  assert.equal(await p.evaluate('window.counted > 0'), true)
  await p.evaluate(`(window.th = document.querySelectorAll('th')[1]).remove()`)
  await press(p, 'Late')
  await seen(p)
  assert.equal(await p.evaluate(`window.th.getAttribute('aria-sort')`), null)
  assert.deepEqual(p.errors, [])
})

test('a header cell is as built until the live script says the value', async t => {
  const { p } = await open(
    t,
    [
      {
        ...node('trains', 'table', [
          node('hr', 'table-row', [
            {
              ...node('th', 'table-cell'),
              props: { sorted: { value: 'train', asc: 'eta', desc: 'late' } },
            },
          ]),
          node('tr', 'table-row', [
            node('td', 'table-cell', [said('t', 'code')]),
          ]),
        ]),
        props: { header: true },
        repeat: { source: 'trains' },
      },
    ],
    {
      site: {
        values: [{ name: 'train', type: 'text', initial: 'eta', keep: 'view' }],
      },
      edit: h => h.replace(/<script[^>]*live\.js[^>]*><\/script>/, ''),
    },
  )
  assert.equal(await p.evaluate('!!document._U && !window.__culm'), true)
  assert.equal(
    await p.evaluate(`document.querySelector('th').getAttribute('aria-sort')`),
    'ascending',
  )
})

/** A press of a row: its code is kept and sent. */
const act: Node['on'] = [
  { on: 'click', do: { value: 'train', to: item('code') } },
  { on: 'click', do: { load: 'book' } },
]
const pressable = (id: string, on: Node['on'], more: Partial<Node> = {}) => ({
  ...node('x' + id.toLowerCase(), 'button'),
  props: { label: id },
  on,
  ...more,
})
const heading: Node = {
  ...node('h', 'text'),
  props: { level: 'h2', runs: [{ text: '', bind: item('code') }] },
}
const names: Node = {
  ...node('says', 'text'),
  props: {
    level: 'p',
    runs: [{ text: '', bind: { from: 'value', field: 'train' } }],
  },
}
/** The rows of the list of the page, not those of a list in a sheet. */
const ROW = `document.querySelectorAll('main ul:not(dialog ul):not([data-l*=stops]) > li')`
const three = (p: Page) => until(p, `${ROW}.length == 3`)
const what = (label: string) =>
  `.querySelectorAll('button, a')].find(b => b.textContent.trim() == '${label}')`
const inRow = (n: number, label: string) => `[...${ROW}[${n}]${what(label)}`
const inDialog = (label: string) =>
  `[...document.querySelector('dialog')${what(label)}`
const click = (p: Page, js: string) => p.evaluate(`${js}.click()`)
const pause = (ms: number) => new Promise(ok => setTimeout(ok, ms))
const sentTo = (calls: Call[], path = '/book') =>
  calls.filter(c => c.path === path).map(c => c.body)
const toHash = { bind: { link: item('link') } }
const HASHED = TRAINS.map(x => ({ ...x, link: '#' + x.code }))

for (const live of [false, true])
  for (const place of ['row', 'sheet'] as const)
    test(`a link in a ${place} sends its own row, however it is pressed: ${live ? 'a live' : 'a static'} list`, async t => {
      const both = [pressable('Book', act), pressable('Go', act, toHash)]
      const { p, calls } = await open(
        t,
        [
          trains(place === 'row' ? both : [details()], {}, live ? LIVE : {}),
          ...(place === 'row' ? [] : [sheet([heading, ...both])]),
          book,
        ],
        { rows: HASHED, answers: { '/trains': HASHED } },
      )
      await three(p)
      const sent: string[] = []
      const press = async (row: number, label: string, how = 'click') => {
        let b = inRow(row, label)
        if (place === 'sheet') {
          await p.evaluate(`document.querySelector('dialog').close()`)
          await click(p, inRow(row, 'Details'))
          b = inDialog(label)
        }
        if (how === 'Enter') {
          await p.evaluate(`${b}.focus()`)
          await key(p, 'Enter')
        } else
          await p.evaluate(
            `${b}.dispatchEvent(new MouseEvent('${how}', { bubbles: true, cancelable: true, button: ${how === 'auxclick' ? 1 : 0} }))`,
          )
        await until(
          p,
          `document.querySelector('#w-book').dataset.sLive != 'sending'`,
        )
        await pause(50)
        sent.push(TRAINS[row]!.code)
        assert.deepEqual(
          sentTo(calls),
          sent.map(code => ({ code })),
          `${label} by ${how}`,
        )
      }
      await press(0, 'Book')
      await press(1, 'Go')
      assert.equal(await p.evaluate('location.hash'), '#N2')
      await press(2, 'Go', 'Enter')
      await press(0, 'Go', 'auxclick')
      await press(1, 'Book', 'Enter')
      // the other button of the mouse opens a menu and presses nothing
      await p.evaluate(
        `${place === 'row' ? inRow(2, 'Go') : inDialog('Go')}.dispatchEvent(new MouseEvent('auxclick', { bubbles: true, button: 2 }))`,
      )
      // and the middle one does nothing on a button
      await p.evaluate(
        `${place === 'row' ? inRow(2, 'Book') : inDialog('Book')}.dispatchEvent(new MouseEvent('auxclick', { bubbles: true, button: 1 }))`,
      )
      await pause(50)
      assert.equal(sentTo(calls).length, 5)
      assert.deepEqual(p.errors, [])
    })

test('a link in a live row keeps its row for the page it goes to', async t => {
  const { p } = await open(
    t,
    [
      trains(
        [pressable('Pick', [act[0]!]), pressable('Go', [act[0]!], toHash)],
        {},
        LIVE,
      ),
      names,
    ],
    {
      site: { values: [{ ...LIVE_SITE.values[0]!, keep: 'tab' }] },
      answers: { '/trains': TRAINS.map(x => ({ ...x, link: '/b' })) },
    },
  )
  await three(p)
  await click(p, inRow(0, 'Pick'))
  await p.evaluate(`setTimeout(() => ${inRow(1, 'Go')}.click())`)
  await arrive(p, '/b')
  assert.equal(
    await p.evaluate(`document.querySelector('[data-v-text]').textContent`),
    'N2',
  )
})

test('a link whose row has no value for its click is not followed and sends nothing, and says that it is off', async t => {
  const rows = [HASHED[0]!, { ...HASHED[1]!, code: null }, { ...HASHED[2]! }]
  const { p, calls } = await open(
    t,
    [
      trains([pressable('Go', act, toHash), details()], {}, LIVE),
      sheet([
        { ...said('t', 'to'), props: { level: 'h2', runs: [{ text: 'One' }] } },
        pressable('In', act, { ...toHash, id: 'in' }),
      ]),
      book,
    ],
    { answers: { '/trains': rows } },
  )
  await three(p)
  const off = (js: string) =>
    p.evaluate(
      `[${js}.getAttribute('aria-disabled'), ${js}.hasAttribute('disabled')]`,
    )
  assert.deepEqual(await off(inRow(0, 'Go')), [null, false])
  assert.deepEqual(await off(inRow(1, 'Go')), ['true', false])
  await click(p, inRow(0, 'Go'))
  await until(p, `document.querySelector('#w-book').dataset.sLive == 'ready'`)
  await click(p, inRow(1, 'Go'))
  await click(p, inRow(1, 'Details'))
  assert.deepEqual(await off(inDialog('In')), ['true', false])
  await click(p, inDialog('In'))
  await pause(80)
  assert.equal(await p.evaluate('location.hash'), '#N1')
  assert.deepEqual(sentTo(calls), [{ code: 'N1' }])
  await p.evaluate(`document.querySelector('dialog').close()`)
  await click(p, inRow(2, 'Details'))
  assert.deepEqual(await off(inDialog('In')), [null, false])
  await click(p, inDialog('In'))
  await pause(80)
  assert.deepEqual(sentTo(calls), [{ code: 'N1' }, { code: 'N3' }])
})

/** A press on what `js` finds as a visitor makes it: with the mouse, its middle button, or Enter on what holds the focus. */
const hit = async (p: Page, js: string, how: 'click' | 'Enter' | 'middle') => {
  if (how === 'Enter') {
    await p.evaluate(`${js}.focus()`)
    return key(p, 'Enter')
  }
  await p.evaluate(
    how === 'click'
      ? `(e => e.closest('[inert]') || e.click())(${js})`
      : `(e => { if (e.matches('a:not([inert])')) window.passed = e.dispatchEvent(new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 })) })(${js})`,
  )
}

for (const [live, lost] of [
  [true, 'rows'],
  [false, 'live'],
] as const)
  test(`where ${lost}.js did not arrive a press in ${live ? 'a live row' : 'a row of the page'} sends nothing and its link is not followed`, async t => {
    const { p, calls } = await open(
      t,
      [
        trains(
          [pressable('Book', act), pressable('Go', act, toHash)],
          {},
          live ? LIVE : {},
        ),
        book,
      ],
      {
        rows: HASHED,
        answers: { '/trains': HASHED },
        edit: h =>
          h.replace(
            new RegExp(`<script[^>]*${lost}\\.js[^>]*><\\/script>`),
            '',
          ),
      },
    )
    await three(p)
    for (const label of ['Book', 'Go'])
      for (const how of ['click', 'Enter', 'middle'] as const)
        await hit(p, inRow(1, label), how)
    await pause(80)
    assert.equal(await p.evaluate('location.hash'), '')
    // the browser is told not to open the new tab
    assert.notEqual(await p.evaluate('window.passed'), true)
    // the button of a live row looks off, and no pointer or key reaches its link
    if (live)
      assert.deepEqual(
        await p.evaluate(
          `[${inRow(1, 'Book')}.disabled, ${inRow(1, 'Go')}.inert]`,
        ),
        [true, true],
      )
    assert.deepEqual(sentTo(calls), [])
  })

const rowsOf = (label: string) =>
  `[0, 1, 2].map(n => [...${ROW}[n]${what(label)}).map(b => b.getAttribute('aria-disabled'))`

test('while a sheet sends, the buttons of the other rows say that they do nothing, until the answer', async t => {
  const wait: Record<string, number> = { '/book': 500 }
  const rows = [HASHED[0]!, HASHED[1]!, { to: 'Oslo', link: '#none' }]
  const { p, calls } = await open(
    t,
    [
      trains(
        [
          details({
            style: {
              base: { opacity: 1 },
              disabled: { opacity: 0.5 },
            } as Node['style'],
          }),
          pressable('Go', [act[0]!], toHash),
        ],
        {},
        LIVE,
      ),
      sheet([heading, pressable('Book', act), book]),
    ],
    { answers: { '/trains': rows }, wait },
  )
  await three(p)
  const look = `[...document.querySelectorAll('main li > div button, main li button')].map(b => getComputedStyle(b).opacity).join()`
  const said = () =>
    p.evaluate(`[${rowsOf('Details')}, ${rowsOf('Go')}, ${look}]`)
  const calm = [[null, null, null], [null, null, 'true'], '1,1,1']
  assert.deepEqual(await said(), calm)
  const send = async () => {
    await click(p, inRow(0, 'Details'))
    await click(p, inDialog('Book'))
    await p.evaluate(`document.querySelector('dialog').close()`)
    await pause(60)
  }
  const over = (state: string) =>
    until(
      p,
      `document.querySelector('#w-book').dataset.sLive == '${state}' && !document.querySelector('main [aria-disabled]:not([href$="#none"])')`,
    )
  await send()
  // the row that was sent opens its sheet again; the link of the last row was off before
  const busy = [[null, 'true', 'true'], [null, 'true', 'true'], '1,0.5,0.5']
  assert.deepEqual(await said(), busy)
  await click(p, inRow(1, 'Details'))
  assert.equal(await p.evaluate(`document.querySelector('dialog').open`), false)
  await over('ready')
  assert.deepEqual(await said(), calm)
  await click(p, inRow(1, 'Details'))
  assert.equal(await p.evaluate(`document.querySelector('dialog').open`), true)
  await p.evaluate(`document.querySelector('dialog').close()`)
  // a write that fails lets them go too
  wait['/book'] = 400
  await send()
  assert.deepEqual(await said(), busy)
  await p.evaluate(
    `(window.gone = ${ROW}[1], window.gone.remove(), document.querySelector('#w-book')._a.abort())`,
  )
  await over('error')
  assert.deepEqual(
    await p.evaluate(
      `[...document.querySelectorAll('main li [data-r-open]')].concat(window.gone.querySelector('button')).map(b => b.getAttribute('aria-disabled'))`,
    ),
    [null, null, null],
  )
  assert.equal(sentTo(calls).length, 2)
  assert.deepEqual(p.errors, [])
})

test('what said it was off before a write, or came to be off during it, still says so after', async t => {
  const rows = [HASHED[0]!, HASHED[1]!, { to: 'Oslo', link: '#none' }]
  const { p } = await open(
    t,
    [
      pressing('Other', { value: 'train', to: 'other' }),
      trains(
        [details(), pressable('Book', act), pressable('Mark', [act[0]!])],
        {},
        LIVE,
      ),
      sheet([heading, pressable('Go', [act[0]!], toHash)]),
      book,
    ],
    { answers: { '/trains': rows }, wait: { '/book': 500 } },
  )
  await three(p)
  const said = (js: string) => p.evaluate(`${js}.getAttribute('aria-disabled')`)
  await click(p, inRow(1, 'Details'))
  await p.evaluate(`document.querySelector('dialog').close()`)
  await click(p, inRow(0, 'Book'))
  await pause(50)
  // the sheet still shows the second row, whose link would change what was sent
  assert.equal(await said(inDialog('Go')), 'true')
  assert.equal(await said(inRow(1, 'Book')), 'true')
  // a button that is off says so by itself
  assert.deepEqual(
    await p.evaluate(
      `(b => [b.disabled, b.getAttribute('aria-disabled')])(${inRow(2, 'Book')})`,
    ),
    [true, null],
  )
  // the row that is being sent may be set again, until another button sets the value
  assert.equal(await said(inRow(0, 'Mark')), null)
  await press(p, 'Other')
  await pause(20)
  assert.equal(await said(inRow(0, 'Mark')), 'true')
  await click(p, inRow(2, 'Details'))
  await until(
    p,
    `document.querySelector('#w-book').dataset.sLive == 'ready' && !${inRow(1, 'Book')}.hasAttribute('aria-disabled')`,
  )
  assert.equal(await said(inDialog('Go')), 'true')
  await p.evaluate(`document.querySelector('dialog').close()`)
  await click(p, inRow(1, 'Details'))
  assert.equal(await said(inDialog('Go')), null)
  assert.deepEqual(p.errors, [])
})

const ask = (style: object): Node =>
  ({
    ...node('why', 'field'),
    props: { label: 'Why', post: 'why', required: true },
    style,
  }) as Node
const asks = (style: object, more: Partial<Node> = {}, about: Node[] = []) =>
  ({
    ...node('fm', 'form', [...about, ask(style)]),
    // a field that may be hidden
    required: false,
    props: { formId: 'F' },
    ...more,
  }) as Node
const FULL = {
  when: [{ state: 'item.full', is: true, decl: { hidden: true } }],
}
/** For each form that `js` finds: whether it can be sent, and what it would send of the question. */
const sendable = (p: Page, forms: string) =>
  p.evaluate(
    `new Promise(ok => setTimeout(() => ok([...document.querySelectorAll('${forms}')].map(f => { f.elements.why.value ||= 'x'; const says = new FormData(f).has('why'); f.elements.why.value = ''; return [f.checkValidity(), says] })), 60))`,
  )

test('a question that the data of a row hides is not asked: in a row of the page, a live row and a sheet', async t => {
  const HIDDEN = [true, false],
    ASKED = [false, true]
  for (const live of [LIVE, {}]) {
    const { p } = await open(t, [trains([asks(FULL)], {}, live)])
    await three(p)
    assert.deepEqual(await sendable(p, 'main li form'), [HIDDEN, ASKED, ASKED])
    // one that is hidden until its row shows it
    const { p: q } = await open(t, [
      trains(
        [
          asks({
            base: { hidden: true },
            when: [{ state: 'item.full', is: true, decl: { hidden: false } }],
          }),
        ],
        {},
        live,
      ),
    ])
    await three(q)
    assert.deepEqual(await sendable(q, 'main li form'), [ASKED, HIDDEN, HIDDEN])
  }
  const tick = {
    ...node('gift', 'field'),
    props: { label: 'Gift', post: 'gift', input: 'checkbox' },
  } as Node
  const state: Partial<Node> = {
    state: [
      { name: 'gift', values: 'on-off', initial: 'off', follows: 'gift' },
    ] as Node['state'],
  }
  const { p } = await open(t, [
    trains([details()]),
    sheet([
      heading,
      asks(
        {
          base: { hidden: true },
          when: [
            { state: 'gift', is: 'on', decl: { hidden: false } },
            ...FULL.when,
          ],
        },
        state,
        [tick],
      ),
    ]),
  ])
  const at = async (row: number, tick = true) => {
    await p.evaluate(`document.querySelector('dialog').close()`)
    await click(p, inRow(row, 'Details'))
    // the tick made for another row is gone
    if (tick)
      await p.evaluate(`document.querySelector('dialog [name=gift]').click()`)
    return sendable(p, 'dialog form')
  }
  assert.deepEqual(await at(1, false), [HIDDEN])
  assert.deepEqual(await at(1), [ASKED])
  assert.deepEqual(await at(0), [HIDDEN])
  assert.deepEqual(await at(2), [ASKED])
  assert.deepEqual(await at(1, false), [HIDDEN])
  assert.deepEqual(p.errors, [])
})

test('what was typed in the form of a sheet for one row is gone when another row opens it, and stays for its own', async t => {
  for (const live of [LIVE, {}]) {
    const { p } = await open(t, [
      trains([details()], {}, live),
      sheet([heading, asks({})]),
    ])
    await three(p)
    const typed = async (row: number) => {
      await p.evaluate(`document.querySelector('dialog').close()`)
      await click(p, inRow(row, 'Details'))
      return p.evaluate(`document.querySelector('dialog [name=why]').value`)
    }
    assert.equal(await typed(0), '')
    await write(p, 'dialog [name=why]', 'Berlin')
    assert.equal(await typed(0), 'Berlin')
    assert.equal(await typed(2), '')
    assert.equal(await typed(0), '')
    assert.deepEqual(p.errors, [])
  }
})

test('a sheet keeps what was typed for a row with no key that moves down a timed list', async t => {
  const rows = ['Wien', 'Oslo', 'Bern'].map(to => ({ to }))
  const answers: Record<string, unknown> = { '/trains': rows }
  const { p } = await open(
    t,
    [
      trains(
        [details()],
        {},
        { live: { source: 'trains', load: { every: 5 } } },
      ),
      sheet([heading, asks({})]),
    ],
    { answers },
  )
  await three(p)
  const typed = async (row: number) => {
    await p.evaluate(`document.querySelector('dialog').close()`)
    await click(p, inRow(row, 'Details'))
    return p.evaluate(`document.querySelector('dialog [name=why]').value`)
  }
  await typed(1)
  await write(p, 'dialog [name=why]', 'For Oslo')
  answers['/trains'] = [{ to: 'Rome' }, ...rows]
  await p.evaluate(
    `new Promise(ok => { const look = () => ${ROW}.length == 4 ? ok(1) : setTimeout(look, 20); look() })`,
  )
  assert.equal(await typed(2), 'For Oslo')
  assert.equal(await typed(1), '')
  assert.deepEqual(p.errors, [])
})

test('a popover that is open for one row opens for another at the first press, and closes at the second', async t => {
  for (const layer of ['popover-manual', 'popover-auto']) {
    const { p } = await open(t, [
      trains([
        details({
          props: {
            label: 'Details',
            opens: 'sheet',
            command: 'toggle-popover',
          },
        }),
      ]),
      sheet([heading], { props: { layer } }),
    ])
    const press = async (row: number) => {
      const [x, y] = await p.evaluate<[number, number]>(
        `(r => [r.x + 5, r.y + 5])(${inRow(row, 'Details')}.getBoundingClientRect())`,
      )
      await p.pointer(x, y, true)
      return all(p, '[popover]:popover-open', 'e.textContent')
    }
    assert.deepEqual(await press(0), ['N1'], layer)
    assert.deepEqual(await press(2), ['N3'], layer)
    assert.deepEqual(await press(2), [], layer)
    assert.deepEqual(p.errors, [])
  }
})

test('two rows of the page that say the same are two rows to the form of a sheet', async t => {
  const rows = [TRAINS[0]!, { ...TRAINS[0]! }, TRAINS[2]!]
  const { p } = await open(
    t,
    [trains([details()]), sheet([heading, asks({})])],
    { rows },
  )
  const typed = async (row: number) => {
    await p.evaluate(`document.querySelector('dialog').close()`)
    await click(p, inRow(row, 'Details'))
    return p.evaluate(`document.querySelector('dialog [name=why]').value`)
  }
  await typed(0)
  await write(p, 'dialog [name=why]', 'Berlin')
  assert.equal(await typed(0), 'Berlin')
  assert.equal(await typed(1), '')
  assert.deepEqual(p.errors, [])
})

test('a live row is the same row to a sheet for as long as its key is: with a new price, and its fields in another order', async t => {
  const answers: Record<string, unknown> = {}
  const { p } = await open(
    t,
    [
      trains([details()], {}, LIVE),
      pressing('Again', { load: 'trains' }),
      sheet([heading, said('price', 'price'), asks({})]),
    ],
    { answers },
  )
  await three(p)
  const show = async (row: number) => {
    await p.evaluate(`document.querySelector('dialog').close()`)
    await click(p, inRow(row, 'Details'))
    return p.evaluate(
      `['[name=why]', 'p'].map(s => (e => e.value ?? e.textContent)(document.querySelector('dialog ' + s)))`,
    )
  }
  const again = async (rows: object[]) => {
    answers['/trains'] = rows
    await p.evaluate(`window.was = ${ROW}[0]`)
    await press(p, 'Again')
    await until(p, `${ROW}.length == 3 && ${ROW}[0] != window.was`)
  }
  await show(0)
  await write(p, 'dialog [name=why]', 'Berlin')
  const dearer = TRAINS.map(x => ({ ...x, price: 91 }))
  await again(dearer)
  assert.deepEqual(await show(0), ['Berlin', '91'])
  await again(dearer.map(({ code, ...x }) => ({ ...x, code })))
  assert.deepEqual(await show(0), ['Berlin', '91'])
  await again(dearer.map(x => ({ ...x, code: x.code + 'x' })))
  assert.deepEqual(await show(0), ['', '91'])
  assert.deepEqual(p.errors, [])
})

/** A site whose sheet has a form with fields that set site values, a list and a write that send them, and a field outside. */
const wordsInValues = (keep: 'view' | 'visits', bound: boolean) => {
  const value = (name: string, initial = '') => ({
    name,
    type: 'text' as const,
    initial,
    keep,
  })
  const sets = (id: string, props: object, more: Partial<Node> = {}) => ({
    ...choice(id, { key: id, ...props }, { value: id, from: id }),
    ...more,
  })
  return {
    children: [
      trains([details()], {}, LIVE),
      ...['note', 'pre'].map((n): Node => ({
        ...node('says' + n, 'text'),
        props: {
          level: 'p',
          runs: [{ text: '', bind: { from: 'value', field: n } }],
        },
      })),
      trains(
        [said('stop', 'code')],
        { id: 'inrow' },
        {
          id: 'inner',
          live: {
            source: 'stops',
            load: 'view',
            send: { note: { value: 'note' }, pre: { value: 'pre' } },
          },
        },
      ),
      sheet([
        heading,
        {
          ...node('fm', 'form', [
            sets(
              'note',
              {},
              bound
                ? { bind: { value: { from: 'value', field: 'note' } } }
                : {},
            ),
            sets('pre', { value: 'Pre' }),
            sets('other', {}),
          ]),
          required: false,
          props: { formId: 'F' },
        } as Node,
        pressable('Book', [{ on: 'click', do: { load: 'book' } }]),
      ]),
      {
        ...book,
        live: {
          ...book.live!,
          send: {
            note: { value: 'note' },
            pre: { value: 'pre' },
            other: { value: 'other' },
          },
        },
      } as Node,
    ],
    site: {
      ...STOPS.site,
      values: [
        ...LIVE_SITE.values,
        value('note'),
        value('pre'),
        value('other'),
      ],
    },
  }
}
/** Types into a field of the sheet and leaves it, as a visitor does. */
const type = (p: Page, key: string, words: string) =>
  p.evaluate(
    `(e => { e.value = ${JSON.stringify(words)}; for (const n of ['input', 'change']) e.dispatchEvent(new Event(n, { bubbles: true })) })(document.querySelector('dialog [data-key=${key}]'))`,
  )

for (const bound of [false, true])
  test(`the site values that the fields of a sheet set go back with its form: ${bound ? 'a field that follows its value' : 'no field that follows one'}`, async t => {
    const wait: Record<string, number> = {}
    const { children, site } = wordsInValues('visits', bound)
    const { p, calls } = await open(t, children, { site, wait })
    await three(p)
    const show = async (row: number) => {
      await p.evaluate(`document.querySelector('dialog').close()`)
      await click(p, inRow(row, 'Details'))
      await pause(50)
    }
    const kept = () =>
      p.evaluate(
        `['note', 'pre', 'other'].map(n => [document.querySelector('dialog [data-key=' + n + ']').value, __culm.get(n), localStorage['culm-v-' + n] ?? null])`,
      )
    // a value of an earlier visit that no field of the form wrote stays as it is
    await p.evaluate(`__culm.set('other', 'mine')`)
    await show(0)
    const built = [
      ['', '', null],
      // the value is the one the form was built with, whatever the site gives it at first
      ['Pre', 'Pre', '"Pre"'],
      ['', 'mine', '"mine"'],
    ]
    assert.deepEqual(await kept(), [built[0], ['Pre', '', null], built[2]])
    await type(p, 'note', 'Berlin')
    await type(p, 'pre', 'Oslo')
    const typed = [
      ['Berlin', 'Berlin', '"Berlin"'],
      ['Oslo', 'Oslo', '"Oslo"'],
      ['', 'mine', '"mine"'],
    ]
    await show(0)
    assert.deepEqual(await kept(), typed)
    // a write on its way keeps its words, and no other row opens the sheet until it is answered
    wait['/book'] = 400
    await click(p, inDialog('Book'))
    await show(1)
    assert.deepEqual(await kept(), typed)
    await until(p, `document.querySelector('#w-book').dataset.sLive == 'ready'`)
    await pause(400)
    const asked = () => calls.filter(c => c.path.startsWith('/stops')).length
    const before = asked()
    await show(1)
    assert.deepEqual(await kept(), built)
    // what became of the write is of the row before
    assert.equal(
      await p.evaluate(`document.querySelector('#w-book').dataset.sLive`),
      'loading',
    )
    await click(p, inDialog('Book'))
    await pause(900)
    assert.deepEqual(sentTo(calls), [
      { note: 'Berlin', pre: 'Oslo', other: 'mine' },
      { note: '', pre: 'Pre', other: 'mine' },
    ])
    // two values went back, and the list that sends both asked once
    assert.equal(asked(), before + 1)
    assert.equal(calls.at(-1)!.path.includes('Berlin'), false)
    // and the first row does not find its words again
    await show(0)
    assert.deepEqual(await kept(), built)
    assert.deepEqual(p.errors, [])
  })

for (const [what, changed] of [
  ['a question that is hidden by then', 'why'],
  ['a day chosen in a Persian calendar', 'day'],
] as const)
  test(`the site value of ${what} goes back with the form of a sheet`, async t => {
    const sets = (id: string, props: object) =>
      choice(id, { key: id, post: id, ...props }, { value: id, from: id })
    const form = {
      ...node('fm', 'form', [
        {
          ...node('tick', 'field'),
          props: { label: 'More', post: 'tick', input: 'checkbox' },
        },
        {
          ...sets('why', { value: 'Pre' }),
          required: false,
          style: {
            base: { hidden: true },
            when: [{ state: 'more', is: 'on', decl: { hidden: false } }],
          },
        } as Node,
        sets('day', {
          input: 'date',
          calendar: 'persian',
          value: '2027-03-03',
        }),
      ]),
      state: [
        { name: 'more', values: 'on-off', initial: 'off', follows: 'tick' },
      ],
      required: false,
      props: { formId: 'F' },
    } as Node
    const value = (name: string) => ({
      name,
      type: 'text' as const,
      initial: '',
      keep: 'view' as const,
    })
    const { p } = await open(
      t,
      [trains([details()], {}, LIVE), sheet([heading, form])],
      { site: { values: [...LIVE_SITE.values, value('why'), value('day')] } },
    )
    await three(p)
    const show = async (row: number) => {
      await p.evaluate(`document.querySelector('dialog').close()`)
      await click(p, inRow(row, 'Details'))
      await pause(60)
    }
    const tick = async () => {
      await p.evaluate(`document.querySelector('dialog [name=tick]').click()`)
      await pause(60)
    }
    const now = () => p.evaluate(`__culm.get('${changed}')`)
    const field = () =>
      p.evaluate(`document.querySelector('dialog [name=${changed}]').value`)
    await show(0)
    if (changed == 'why') {
      await tick()
      await type(p, 'why', 'Berlin')
      assert.equal(await now(), 'Berlin')
      await tick()
      await show(1)
      // not asked, so the value is the one of the site
      assert.equal(await now(), '')
      await tick()
      assert.equal(await field(), 'Pre')
    } else {
      const parts = `[...document.querySelectorAll('dialog .s-cal select')].map(s => s.selectedIndex)`
      const built = await p.evaluate(parts)
      await p.evaluate(
        `(s => { s.selectedIndex = s.selectedIndex == 5 ? 6 : 5; s.dispatchEvent(new Event('change', { bubbles: true })) })(document.querySelector('dialog .s-cal select'))`,
      )
      const chosen = await now()
      assert.equal(chosen, await field())
      assert.match(String(chosen), /^\d{4}-\d\d-\d\d$/)
      assert.notEqual(chosen, '2027-03-03')
      await show(0)
      assert.equal(await now(), chosen)
      await show(1)
      assert.deepEqual(
        [await now(), await field(), await p.evaluate(parts)],
        ['2027-03-03', '2027-03-03', built],
      )
    }
    assert.deepEqual(p.errors, [])
  })

test('after Back the sheet of a page loaded anew, and the values its fields set, are of no row', async t => {
  for (const first of [2, 0]) {
    const { children, site } = wordsInValues('visits', false)
    const { p } = await open(t, children, { site })
    await three(p)
    const state = () =>
      p.evaluate(
        `[document.querySelector('dialog [data-key=note]').value, __culm.get('note')]`,
      )
    await click(p, inRow(0, 'Details'))
    await type(p, 'note', 'Berlin')
    await p.evaluate(`setTimeout(() => (location.href = '/b'))`)
    await arrive(p, '/b')
    await p.evaluate(`setTimeout(() => history.back())`)
    await arrive(p, '/')
    await three(p)
    assert.deepEqual(await state(), ['Berlin', 'Berlin'])
    await p.evaluate(`document.querySelector('dialog').close()`)
    await click(p, inRow(first, 'Details'))
    await pause(50)
    assert.deepEqual(await state(), ['', ''])
  }
})

test('another row finds the form of a sheet as built: choices made in advance, a site value, and what Back remembers', async t => {
  const fields: Node = {
    ...node('fm', 'form', [
      {
        ...node('more', 'field'),
        props: { label: 'More', post: 'more', input: 'checkbox' },
      },
      {
        ...node('note', 'field'),
        props: { label: 'Note', post: 'note', value: 'Pre' },
        style: {
          base: { hidden: true },
          when: [{ state: 'asked', is: 'on', decl: { hidden: false } }],
        },
      },
      {
        ...node('who', 'field'),
        props: { label: 'Who', post: 'who' },
        bind: { value: { from: 'value', field: 'train' } },
      },
    ]),
    state: [
      { name: 'asked', values: 'on-off', initial: 'off', follows: 'more' },
    ],
    required: false,
    props: { formId: 'F' },
  }
  const { p } = await open(t, [
    pressing('Set', { value: 'train', to: 'N9' }),
    trains([details()]),
    sheet([heading, fields]),
  ])
  await three(p)
  await press(p, 'Set')
  // the follow script takes a reset up a moment later
  const now = async () => {
    await pause(50)
    return p.evaluate(
      `(f => [f.more.checked, f.note.disabled, f.note.value, f.who.value, (history.state?.f ?? []).length])(document.querySelector('dialog form').elements)`,
    )
  }
  const show = async (row: number) => {
    await p.evaluate(`document.querySelector('dialog').close()`)
    await click(p, inRow(row, 'Details'))
  }
  await show(0)
  assert.deepEqual(await now(), [false, true, '', 'N9', 0])
  await write(p, 'dialog [name=more]', true)
  assert.deepEqual(await now(), [true, false, 'Pre', 'N9', 1])
  await write(p, 'dialog [name=note]', 'Mine')
  await write(p, 'dialog [name=who]', 'Me')
  await show(0)
  assert.deepEqual(await now(), [true, false, 'Mine', 'Me', 3])
  await show(1)
  assert.deepEqual(await now(), [false, true, '', 'N9', 0])
  await write(p, 'dialog [name=more]', true)
  assert.deepEqual(await now(), [true, false, 'Pre', 'N9', 1])
  assert.deepEqual(p.errors, [])
})

for (const live of [false, true])
  test(`words that were refused stay for their own row, and go with no other: ${live ? 'a live' : 'a static'} list`, async t => {
    const wait: Record<string, number> = { '/book': -1 }
    const { p, calls } = await open(
      t,
      [
        trains([details({ on: [act[0]!] })], {}, live ? LIVE : {}),
        sheet([
          heading,
          {
            ...node('fm', 'form', [
              {
                ...node('why', 'field'),
                props: { label: 'Why', key: 'why' },
              },
              { ...node('go', 'button'), props: { label: 'Send' } },
            ]),
            required: false,
            live: {
              source: 'book',
              load: 'submit',
              send: { code: { value: 'train' }, why: { field: 'why' } },
            },
          } as Node,
        ]),
      ],
      { wait },
    )
    await three(p)
    const form = `document.querySelector('dialog form')`
    const now = () =>
      p.evaluate(
        `[${form}.dataset.sLive, ${form}.querySelector('[data-key=why]').value]`,
      )
    const show = async (row: number) => {
      await p.evaluate(`document.querySelector('dialog').close()`)
      await click(p, inRow(row, 'Details'))
    }
    await show(0)
    await write(p, 'dialog [data-key=why]', 'one')
    await click(p, inDialog('Send'))
    await until(p, `${form}.dataset.sLive == 'error'`)
    await show(0)
    assert.deepEqual(await now(), ['error', 'one'])
    // sent again, it is on its way: no other row takes the form from under it
    wait['/book'] = 400
    await click(p, inDialog('Send'))
    await show(1)
    assert.deepEqual(await now(), ['sending', 'one'])
    await until(p, `${form}.dataset.sLive == 'ready'`)
    wait['/book'] = -1
    await show(0)
    await write(p, 'dialog [data-key=why]', 'two')
    await click(p, inDialog('Send'))
    await until(p, `${form}.dataset.sLive == 'error'`)
    await show(1)
    assert.deepEqual(await now(), ['loading', ''])
    wait['/book'] = 0
    await write(p, 'dialog [data-key=why]', 'three')
    await click(p, inDialog('Send'))
    await until(p, `${form}.dataset.sLive == 'ready'`)
    assert.deepEqual(sentTo(calls), [
      { code: 'N1', why: 'one' },
      { code: 'N1', why: 'one' },
      { code: 'N1', why: 'two' },
      { code: 'N2', why: 'three' },
    ])
    // the two refusals, and nothing else
    assert.deepEqual(
      p.errors.filter(e => !/status of 500/.test(e)),
      [],
    )
  })

test('a button of a row with no value to send stays off whatever a when entry says, and the others follow it', async t => {
  const rows = [HASHED[0]!, { to: 'Oslo' }]
  const site = {
    values: [
      ...LIVE_SITE.values,
      {
        name: 'open',
        type: 'boolean' as const,
        initial: false,
        keep: 'view' as const,
      },
    ],
  }
  for (const live of [LIVE, {}])
    for (const [is, disabled] of [
      ['false', true],
      ['true', false],
    ] as const) {
      const { p, calls } = await open(
        t,
        [
          pressing('Open', { value: 'open', to: true }),
          pressing('Shut', { value: 'open', to: false }),
          trains(
            [
              pressable('Book', act, {
                props: { label: 'Book', disabled: !disabled },
                style: {
                  when: [{ state: 'site.open', is, props: { disabled } }],
                },
              }),
            ],
            {},
            live,
          ),
          book,
        ],
        { site, rows, answers: { '/trains': rows } },
      )
      await until(p, `${ROW}.length == 2`)
      const off = () =>
        p.evaluate(
          `new Promise(ok => setTimeout(() => ok([...document.querySelectorAll('main li button')].map(b => b.disabled)), 60))`,
        )
      assert.deepEqual(await off(), [true, true])
      await press(p, 'Open')
      assert.deepEqual(await off(), [false, true])
      await click(p, inRow(1, 'Book'))
      await click(p, inRow(0, 'Book'))
      await until(
        p,
        `document.querySelector('#w-book').dataset.sLive == 'ready'`,
      )
      await press(p, 'Shut')
      assert.deepEqual(await off(), [true, true])
      assert.deepEqual(sentTo(calls), [{ code: 'N1' }])
      assert.deepEqual(p.errors, [])
    }
})

test('a form that follows an answer, a filter, a count, a live button and a sheet work on one page', async t => {
  const tick = {
    ...node('gift', 'field'),
    props: { label: 'Gift', post: 'gift', input: 'checkbox' },
  } as Node
  const { p, calls } = await open(t, [
    asks(
      {
        base: { hidden: true },
        when: [{ state: 'gift', is: 'on', decl: { hidden: false } }],
      },
      {
        state: [
          { name: 'gift', values: 'on-off', initial: 'off', follows: 'gift' },
        ] as Node['state'],
      },
      [tick],
    ),
    pressing('Late', { filter: 'trains', field: 'full', is: true }),
    trains([details()]),
    counting,
    sheet([heading]),
    {
      ...node('live', 'list', [
        node('lrow', 'column', [said('lc', 'code'), pressable('Book', act)]),
      ]),
      repeat: { source: 'trains' },
      ...LIVE,
    },
    book,
  ])
  await until(
    p,
    `[...document.querySelectorAll('main ul')].at(-1).querySelectorAll('li').length == 3`,
  )
  assert.deepEqual(await sendable(p, 'main form'), [[true, false]])
  await p.evaluate(`document.querySelector('[name=gift]').click()`)
  assert.deepEqual(await sendable(p, 'main form'), [[false, true]])
  await press(p, 'Late')
  await pause(60)
  assert.match(
    (await p.evaluate<string>(`document.querySelector('main').textContent`))!,
    /1 of 3/,
  )
  await click(
    p,
    `[...document.querySelectorAll('main ul')].at(-1).querySelectorAll('button')[1]`,
  )
  await until(p, `document.querySelector('#w-book').dataset.sLive == 'ready'`)
  assert.deepEqual(sentTo(calls), [{ code: 'N2' }])
  await click(p, `document.querySelector('main li [data-r-open]')`)
  assert.deepEqual(
    await p.evaluate(
      `[document.querySelector('dialog').open, document.querySelector('dialog h2').textContent]`,
    ),
    [true, 'N1'],
  )
  assert.deepEqual(p.errors, [])
})

test('the actions of a press run in the order they are written, in a live row as in one of the page', async t => {
  for (const live of [LIVE, {}]) {
    const { p, calls } = await open(t, [
      trains(
        [
          pressable('Clear', [{ on: 'click', do: { clear: 'train' } }, ...act]),
          pressable('Last', [
            act[0]!,
            { on: 'click', do: { value: 'train', to: 'last' } },
            act[1]!,
          ]),
        ],
        {},
        live,
      ),
      book,
    ])
    await three(p)
    for (const [label, code] of [
      ['Clear', 'N2'],
      ['Last', 'last'],
    ] as const) {
      await click(p, inRow(1, label))
      await until(
        p,
        `document.querySelector('#w-book').dataset.sLive == 'ready'`,
      )
      assert.deepEqual(sentTo(calls).at(-1), { code })
    }
  }
})

const STOPS = {
  site: {
    liveSources: [
      ...LIVE_SITE.liveSources,
      { name: 'stops', backend: 'api', path: '/stops' },
    ],
  },
  answers: {
    '/stops?t=N1': [{ code: 'S1' }],
    '/stops?t=N2': [{ code: 'S2' }],
    '/stops?t=': [],
  },
}
const stops = (load: 'view' | 'trigger' = 'view'): Node =>
  trains(
    [said('stop', 'code')],
    { id: 'inrow' },
    {
      id: 'inner',
      live: { source: 'stops', load, send: { t: { value: 'train' } } },
    },
  )
const showing = (p: Page) =>
  p.evaluate(
    `[document.querySelector('[data-l*=stops]').dataset.sLive, [...document.querySelectorAll('[data-l*=stops] > li')].map(e => e.textContent).join()]`,
  )
const pick = pressable('Pick', [act[0]!])

for (const live of [false, true])
  for (const where of ['a sheet', 'the page'] as const)
    test(`a list in ${where} lets go of the rows of another row when a button only sets the value, also after a failed answer: ${live ? 'a live' : 'a static'} list`, async t => {
      const wait: Record<string, number> = {}
      const { p } = await open(
        t,
        [
          trains([pick, { ...details(), on: [act[0]!] }], {}, live ? LIVE : {}),
          sheet(where === 'a sheet' ? [heading, stops()] : [heading]),
          ...(where === 'a sheet' ? [] : [stops()]),
        ],
        { ...STOPS, wait },
      )
      await three(p)
      await click(p, inRow(0, 'Details'))
      await until(p, `document.querySelector('[data-l*=stops] > li')`)
      assert.deepEqual(await showing(p), ['ready', 'S1'])
      await p.evaluate(`document.querySelector('dialog').close()`)
      wait['/stops?t=N2'] = -1
      await click(p, inRow(1, 'Pick'))
      assert.deepEqual(await showing(p), ['loading', ''])
      await click(p, inRow(1, 'Details'))
      assert.deepEqual(await showing(p), ['loading', ''])
      await until(
        p,
        `document.querySelector('[data-l*=stops]').dataset.sLive == 'error'`,
      )
      assert.deepEqual(await showing(p), ['error', ''])
      // the same row again, and a value from elsewhere, are a refresh: what shows stays until the answer
      await click(p, inRow(0, 'Details'))
      await until(p, `document.querySelector('[data-l*=stops] > li')`)
      await click(p, inRow(0, 'Details'))
      assert.deepEqual(await showing(p), ['ready', 'S1'])
    })

test('a word that is of no row refreshes a list and does not empty it first, and neither does a press in the list itself', async t => {
  const { p } = await open(
    t,
    [
      pressing('Two', { value: 'train', to: 'N2' }),
      pressing('One', { value: 'train', to: 'N1' }),
      trains([
        details({ on: [{ on: 'click', do: { value: 'train', to: 'N2' } }] }),
      ]),
      sheet([heading]),
      {
        ...stops(),
        children: [
          node('inrow', 'column', [
            said('stop', 'code'),
            pressable('Self', [act[0]!]),
          ]),
        ],
      },
    ],
    {
      ...STOPS,
      wait: { '/stops?t=N2': 300 },
      answers: { ...STOPS.answers, '/stops?t=': [{ code: 'N2' }] },
    },
  )
  const now = async () => ((await showing(p)) as string[])[1]
  await until(p, `document.querySelector('[data-l*=stops] > li')`)
  await click(p, `[...document.querySelector('[data-l*=stops]')${what('Self')}`)
  assert.equal(await now(), 'N2Self')
  await until(
    p,
    `document.querySelector('[data-l*=stops]').textContent.includes('S2')`,
  )
  await press(p, 'Two')
  assert.equal(await now(), 'S2Self')
  // a fixed word is of no row where a row's button sets it too
  await press(p, 'One')
  await until(
    p,
    `document.querySelector('[data-l*=stops]').textContent.includes('S1')`,
  )
  await click(p, inRow(1, 'Details'))
  assert.equal(await now(), 'S1Self')
})

for (const live of [false, true])
  test(`a write in a sheet is of the row it was sent for: ${live ? 'a live' : 'a static'} list`, async t => {
    const wait: Record<string, number> = {}
    const { p, calls } = await open(
      t,
      [
        trains(
          [
            pressable('Pick', [act[0]!]),
            details(),
            {
              ...details({ id: 'open', on: [act[0]!] }),
              props: { ...details().props, label: 'Take' },
            },
          ],
          {},
          live ? LIVE : {},
        ),
        names,
        sheet([
          heading,
          pressable('Book', act),
          { ...book, live: { ...book.live!, then: [{ close: true }] } } as Node,
        ]),
      ],
      { wait },
    )
    await three(p)
    const state = () =>
      p.evaluate(
        `[document.querySelector('dialog').open, document.querySelector('dialog h2').textContent, document.querySelector('#w-book').dataset.sLive, document.querySelector('[data-v-text]').textContent]`,
      )
    await click(p, inRow(0, 'Details'))
    await click(p, inDialog('Book'))
    await until(p, `!document.querySelector('dialog').open`)
    assert.deepEqual(await state(), [false, 'N1', 'ready', 'N1'])
    // the same row again keeps what became of it
    await click(p, inRow(0, 'Details'))
    assert.deepEqual(await state(), [true, 'N1', 'ready', 'N1'])
    await p.evaluate(`document.querySelector('dialog').close()`)
    await click(p, inRow(1, 'Details'))
    assert.deepEqual(await state(), [true, 'N2', 'loading', 'N1'])
    // while it is on its way no other row takes its place, and the page names no other
    wait['/book'] = 400
    await click(p, inDialog('Book'))
    await p.evaluate(`document.querySelector('dialog').close()`)
    for (const label of ['Details', 'Take', 'Pick']) {
      await click(p, inRow(2, label))
      assert.deepEqual(await state(), [false, 'N2', 'sending', 'N2'], label)
    }
    await click(p, inRow(1, 'Details'))
    assert.deepEqual(await state(), [true, 'N2', 'sending', 'N2'])
    await until(p, `!document.querySelector('dialog').open`)
    await click(p, inRow(2, 'Take'))
    assert.deepEqual(await state(), [true, 'N3', 'loading', 'N3'])
    assert.deepEqual(sentTo(calls), [{ code: 'N1' }, { code: 'N2' }])
    assert.deepEqual(p.errors, [])
  })

test('a list lets go of the question of the row before, and asks the next', async t => {
  const { p, calls } = await open(
    t,
    [
      trains([{ ...details(), on: [act[0]!] }], {}, LIVE),
      sheet([heading, stops()]),
    ],
    { ...STOPS, wait: { '/stops?t=N1': 700 } },
  )
  await three(p)
  await p.evaluate(
    `window.gone = 0, AbortController = class extends AbortController { abort() { window.gone++; super.abort() } }`,
  )
  await click(p, inRow(0, 'Details'))
  await pause(400)
  assert.deepEqual(sentTo(calls, '/stops?t=N1').length, 1)
  const was = await p.evaluate<number>('gone')
  await p.evaluate(`document.querySelector('dialog').close()`)
  await click(p, inRow(1, 'Details'))
  // at the press, not when the next is asked
  assert.equal(await p.evaluate('gone'), was + 1)
  // an answer of the row before that comes after all is not drawn, and the state it ends with is not shown
  assert.deepEqual(await showing(p), ['loading', ''])
  await pause(50)
  assert.deepEqual(await showing(p), ['loading', ''])
  await until(p, `document.querySelector('[data-l*=stops] > li')`)
  assert.deepEqual(await showing(p), ['ready', 'S2'])
})

test('a link in a sheet over a live list is the link the live row has', async t => {
  const go = (id: string): Node => ({
    ...node(id, 'text'),
    props: {
      level: id === 'go' ? 'h2' : 'p',
      runs: [{ text: 'Go', bindHref: item('link') }],
    },
  })
  const rows = ['home', 'https://example.com/a'].map(link => ({ link }))
  const { p } = await open(
    t,
    [trains([go('gorow'), details()], {}, LIVE), sheet([go('go')])],
    { answers: { '/trains': rows } },
  )
  await until(p, `${ROW}.length == 2`)
  for (let i = 0; i < 2; i++) {
    await click(p, inRow(i, 'Details'))
    const [a, b] = await p.evaluate<string[]>(
      `[${ROW}[${i}].querySelector('a').href, document.querySelector('dialog h2 a').href]`,
    )
    assert.ok(a)
    assert.equal(b, a)
    await p.evaluate(`document.querySelector('dialog').close()`)
  }
})

test('a number too long to be kept exactly is never sent: its button is off, and the console says why', async t => {
  const long = '9007199254740993'
  const { p, calls } = await open(
    t,
    [
      trains(
        [
          pressable('Text', act),
          pressable('Number', [
            { on: 'click', do: { value: 'seats', to: item('seats') } },
            act[1]!,
          ]),
        ],
        {},
        LIVE,
      ),
      {
        ...book,
        live: {
          ...book.live!,
          send: { code: { value: 'train' }, seats: { value: 'seats' } },
        },
      },
    ],
    {
      site: {
        values: [
          ...LIVE_SITE.values,
          { name: 'seats', type: 'number', initial: 0, keep: 'view' },
        ],
      },
      wait: { '/trains': 400 },
      answers: {
        '/trains': [
          { code: long, seats: long },
          { code: 1, seats: '0x10' },
          { code: 2 ** 53 - 1, seats: 2 ** 53 - 1 },
          // what a browser makes of the digits above, where they are no text
          { code: 2 ** 53, seats: 5 },
        ],
      },
    },
  )
  await p.evaluate(
    `window.told = [], console.warn = (...a) => void told.push(a.join(' '))`,
  )
  await until(p, `${ROW}.length == 4`)
  const off = (label: string) =>
    p.evaluate(`[0, 1, 2, 3].map(n => [...${ROW}[n]${what(label)}.disabled)`)
  assert.deepEqual(await off('Text'), [false, false, false, true])
  assert.deepEqual(await off('Number'), [true, true, false, false])
  // once for each field, however many rows
  assert.deepEqual(await p.evaluate('told'), [
    'A button is off: "seats" of its row holds no number that can be sent exactly. Send a long id as text.',
    'A button is off: "code" of its row holds no text that can be sent exactly. Send a long id as text.',
  ])
  await click(p, inRow(0, 'Text'))
  await pause(80)
  assert.deepEqual(sentTo(calls), [{ code: long, seats: 0 }])
})

test('a link that filters or sorts a list works as a button does', async t => {
  const link = { link: { url: '#trains' } }
  const as = (id: string, d: object): Node => ({
    ...pressing(id, d),
    props: { label: id, ...link },
  })
  const { p } = await open(t, [
    as('Late', { filter: 'trains', field: 'status', is: 'Delayed' }),
    as('All', { filter: 'trains', field: 'status' }),
    as('Dear', { sort: 'trains', field: 'price', dir: 'desc' }),
    trains([said('t', 'code')]),
    counting,
  ])
  const go = (label: string) =>
    click(p, `[...document.querySelector('main')${what(label)}`)
  await go('Late')
  assert.equal(await seen(p), 'N1 1 of 3')
  await go('All')
  await go('Dear')
  assert.equal(await seen(p), 'N1,N3,N2 3 of 3')
  await p.evaluate(`dispatchEvent(new PageTransitionEvent('pageshow'))`)
  assert.equal(await seen(p), 'N1,N3,N2 3 of 3')
  assert.deepEqual(p.errors, [])
})

test('a search finds Persian words typed on an Arabic keyboard, and the other way', async t => {
  const { p } = await open(
    t,
    [
      choice('find', { input: 'search' }, { filter: 'trains', field: 'to' }),
      trains([said('t', 'code')]),
      counting,
    ],
    {
      rows: ['كرمان', 'علي', 'می\u200cروم', 'تهـران'].map((to, i) => ({
        code: `N${i + 1}`,
        to,
      })),
    },
  )
  for (const [asked, found] of [
    ['کرمان', 'N1'],
    ['كرمان', 'N1'],
    ['علی', 'N2'],
    ['میروم', 'N3'],
    ['مي\u200cروم', 'N3'],
    ['تهران', 'N4'],
  ]) {
    await write(p, 'input', asked!)
    assert.equal(await seen(p), `${found} 1 of 4`, asked)
  }
})

test('what sets a value kept for the view is as at first after Back, as the rows are', async t => {
  const { p } = await open(
    t,
    [
      {
        ...node('find', 'field'),
        props: { label: 'Find', key: 'q', input: 'search' },
        on: [{ on: 'change', do: { value: 'train', from: 'q' } }],
      },
      {
        ...node('full', 'field'),
        props: { label: 'Full', key: 'full', input: 'checkbox' },
        on: [{ on: 'change', do: { value: 'ticked', from: 'full' } }],
      },
      names,
    ],
    {
      site: {
        values: [
          ...LIVE_SITE.values,
          { name: 'ticked', type: 'boolean', initial: false, keep: 'view' },
        ],
      },
    },
  )
  await p.evaluate(`document.querySelector('input[type=checkbox]').click()`)
  await p.evaluate(`document.querySelector('input').focus()`)
  await p.evaluate(`document.execCommand('insertText', false, 'wi')`)
  await until(p, `document.querySelector('[data-v-text]').textContent == 'wi'`)
  await p.evaluate(`setTimeout(() => (location.href = '/b'))`)
  await arrive(p, '/b')
  await p.evaluate(`setTimeout(() => history.back())`)
  await arrive(p, '/')
  await pause(100)
  assert.deepEqual(
    await p.evaluate(
      `[document.querySelector('input').value, document.querySelector('input[type=checkbox]').checked, document.querySelector('[data-v-text]').textContent]`,
    ),
    ['', false, ''],
  )
})

test('on a page with no rows a button that loads what is being sent does nothing either, and a link is not followed', async t => {
  const on = (to: string): Node['on'] => [
    { on: 'click', do: { value: 'train', to } },
    { on: 'click', do: { load: 'book' } },
  ]
  const { p, calls, html } = await open(
    t,
    [
      pressable('One', on('one')),
      pressable('Two', on('two')),
      pressable('Three', on('three'), {
        props: { label: 'Three', link: { url: '#three' } },
      }),
      names,
      book,
    ],
    { wait: { '/book': 300 } },
  )
  assert.ok(!html.includes('rows.js'))
  const go = (label: string) =>
    click(p, `[...document.querySelector('main')${what(label)}`)
  const now = () =>
    p.evaluate(
      `[document.querySelector('[data-v-text]').textContent, location.hash]`,
    )
  await go('One')
  await go('Two')
  await go('Three')
  assert.deepEqual(await now(), ['one', ''])
  await until(p, `document.querySelector('#w-book').dataset.sLive == 'ready'`)
  await go('Three')
  assert.deepEqual(await now(), ['three', '#three'])
  // the request is made at the press and reaches the server a little later
  await until(p, `document.querySelector('#w-book').dataset.sLive == 'ready'`)
  assert.deepEqual(sentTo(calls), [{ code: 'one' }, { code: 'three' }])
})

test('whatever a live row holds, a press sends its own value or nothing, never that of the row before', async t => {
  const odd = [true, false, null, '', [7], { a: 7 }]
  const types = {
    number: { field: 'seats', good: 41, own: [] },
    text: {
      field: 'code',
      good: 'N1',
      own: [
        [true, 'true'],
        [false, 'false'],
        ['', ''],
      ],
    },
    boolean: {
      field: 'full',
      good: true,
      own: [
        [true, true],
        [false, false],
      ],
    },
  } as const
  for (const [type, { field, good, own }] of Object.entries(types)) {
    const { p, calls } = await open(
      t,
      [
        trains(
          [
            pressable('Book', [
              { on: 'click', do: { value: 'train', to: item(field) } },
              act[1]!,
            ]),
          ],
          {},
          LIVE,
        ),
        book,
      ],
      {
        site: {
          values: [
            {
              name: 'train',
              type: type as 'text',
              initial: (type === 'number'
                ? 0
                : type === 'text'
                  ? ''
                  : false) as '',
              keep: 'view',
            },
          ],
        },
        answers: { '/trains': [good, ...odd].map(v => ({ [field]: v })) },
      },
    )
    await until(p, `${ROW}.length == ${odd.length + 1}`)
    const idle = `document.querySelector('#w-book').dataset.sLive != 'sending'`
    for (const [i, v] of odd.entries()) {
      calls.length = 0
      await click(p, inRow(0, 'Book'))
      await until(p, idle)
      await click(p, inRow(i + 1, 'Book'))
      await pause(60)
      await until(p, idle)
      const mine = (own as readonly (readonly unknown[])[]).find(
        ([x]) => x === v,
      )
      assert.deepEqual(
        sentTo(calls),
        [{ code: good }, ...(mine ? [{ code: mine[1] }] : [])],
        `${JSON.stringify(v)} for a ${type}`,
      )
    }
    assert.deepEqual(p.errors, [])
  }
})

test('a sheet in a sheet, a dialog or a popover in either, shows the row that opened it and can be pressed', async t => {
  const layers = ['dialog', 'popover-auto', 'popover-manual'] as const
  const command = (layer: string) =>
    layer === 'dialog' ? 'show-modal' : 'show-popover'
  const head = (id: string, field: string) => ({
    ...said(id, field),
    props: { ...said(id, field).props, level: 'h2' },
  })
  for (const outer of layers)
    for (const inner of layers) {
      const two = sheet([head('t2', 'to')], {
        id: 'two',
        props: { layer: inner },
      })
      const list: Node = {
        ...node('list2', 'list', [
          node('row2', 'column', [
            details({
              id: 'more',
              props: { label: 'More', opens: 'two', command: command(inner) },
            }),
          ]),
        ]),
        repeat: { source: 'trains' },
        ...LIVE,
      }
      const { p } = await open(t, [
        trains([
          details({
            props: {
              label: 'Details',
              opens: 'sheet',
              command: command(outer),
            },
          }),
        ]),
        sheet([head('t1', 'code'), list, two], { props: { layer: outer } }),
      ])
      const what = `${inner} in ${outer}`
      const press = async (js: string) => {
        const at = await p.evaluate<{ x: number; y: number }>(
          `(() => { const r = ${js}.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()`,
        )
        await p.pointer(at.x, at.y, true)
      }
      const button = (words: string, i: number) =>
        `[...document.querySelectorAll('button')].filter(b => b.textContent === '${words}')[${i}]`
      await press(button('Details', 1))
      await until(p, `${button('More', 2)}?.checkVisibility()`)
      for (const i of [2, 0]) {
        await press(button('More', i))
        const heads = `[...document.querySelectorAll('h2')]`
        await until(p, `${heads}[1].checkVisibility()`)
        assert.deepEqual(
          await p.evaluate(`${heads}.map(h => h.textContent)`),
          ['N2', TRAINS[i]!.to],
          what,
        )
        assert.equal(
          await p.evaluate(
            `(() => { const h = ${heads}[1], r = h.getBoundingClientRect(); return h.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) })()`,
          ),
          true,
          `${what}: covered or inert`,
        )
        await p.evaluate(
          `(() => { const s = ${heads}[1].closest('dialog,[popover]'); s.close ? s.close() : s.hidePopover(); return 0 })()`,
        )
      }
      assert.deepEqual(p.errors, [])
    }
})

test('a button sorts every field by the language of the page as it is now, the one the list was built by too', async t => {
  const { p } = await open(
    t,
    [
      pressing('Code', { sort: 'trains', field: 'code' }),
      pressing('Town', { sort: 'trains', field: 'to' }),
      {
        ...trains([said('t', 'code')]),
        repeat: { source: 'trains', sort: { field: 'code', dir: 'asc' } },
      },
    ],
    {
      rows: ['Zb', 'ñu', 'N2', 'nube', 'N9', 'n1'].map((code, i) => ({
        code,
        to: ['Åre', 'Zug', 'Bern'][i % 3],
      })),
    },
  )
  const now = async (label?: string) => {
    if (label) await press(p, label)
    return p.evaluate(
      `[...document.querySelectorAll('main li')].map(e => e.textContent).join()`,
    )
  }
  const built = 'n1,N2,N9,ñu,nube,Zb'
  assert.equal(await now(), built)
  assert.equal(await now('Code'), built.split(',').reverse().join())
  assert.equal(await now('Code'), built)
  assert.equal(await now('Town'), 'nube,Zb,n1,N2,N9,ñu')
  // as after a change to a page in another language
  await p.evaluate(`document.documentElement.lang = 'sv'`)
  await now('Town')
  assert.equal(await now('Town'), 'n1,N2,N9,ñu,nube,Zb')
  await p.evaluate(`document.documentElement.lang = 'es'`)
  assert.equal(await now('Code'), 'n1,N2,N9,nube,ñu,Zb')
})

test('a field named years goes by its first year, built and pressed', async t => {
  const { p } = await open(
    t,
    [
      pressing('Years', { sort: 'trains', field: 'years' }),
      {
        ...trains([said('t', 'years')]),
        repeat: { source: 'trains', sort: { field: 'years', dir: 'asc' } },
      },
    ],
    {
      rows: ['since 2019', 'Sept 2005 to 2021', 'now', '2012'].map(years => ({
        years,
      })),
    },
  )
  const now = () =>
    p.evaluate(
      `[...document.querySelectorAll('main li')].map(e => e.textContent).join()`,
    )
  const built = 'Sept 2005 to 2021,2012,since 2019,now'
  assert.equal(await now(), built)
  await press(p, 'Years')
  assert.equal(await now(), 'since 2019,2012,Sept 2005 to 2021,now')
  await press(p, 'Years')
  assert.equal(await now(), built)
})

test('an order chosen in a select marks the button of the same order', async t => {
  const { p } = await open(t, [
    choice(
      'by',
      {
        input: 'select',
        placeholder: 'As built',
        options: [{ label: 'Price', value: 'price' }],
      },
      { sort: 'trains' },
    ),
    pressing('Up', { sort: 'trains', field: 'price', dir: 'asc' }),
    trains([said('t', 'code')]),
  ])
  await write(p, 'select', 'price')
  assert.equal(
    await p.evaluate(
      `document.querySelector('button').getAttribute('aria-pressed')`,
    ),
    'true',
  )
})

test('a form that is reset gives the list back as its fields then say', async t => {
  const { p } = await open(t, [
    node('fm', 'form', [
      choice(
        'find',
        { input: 'search', key: 'find' },
        { filter: 'trains', field: 'code' },
      ),
      choice(
        'by',
        {
          input: 'select',
          key: 'by',
          placeholder: 'As built',
          options: [{ label: 'Price', value: 'price' }],
        },
        { sort: 'trains' },
      ),
    ]),
    counting,
    trains([said('t', 'code')]),
  ])
  await write(p, 'select', 'price')
  assert.equal(await seen(p), 'N2,N3,N1 3 of 3')
  await write(p, 'input[type=search]', 'n3')
  assert.equal(await seen(p), 'N3 1 of 3')
  await p.evaluate(`document.querySelector('form').reset()`)
  assert.equal(await seen(p), 'N1,N2,N3 3 of 3')
})

test('after Back a list keeps the rows it showed, and follows a field the browser filled again', async t => {
  const { p } = await open(t, [
    choice('find', { input: 'search' }, { filter: 'trains', field: 'code' }),
    pressing('More', { more: 'trains' }),
    trains([said('t', 'code')], {}, { props: { chunk: 1 } }),
    counting,
  ])
  await press(p, 'More')
  assert.equal(await seen(p), 'N1,N2 2 of 3')
  const back = (value = '') =>
    p.evaluate(
      `document.querySelector('input').value = '${value}', dispatchEvent(new Event('pageshow'))`,
    )
  await back()
  assert.equal(await seen(p), 'N1,N2 2 of 3')
  await back('n3')
  assert.equal(await seen(p), 'N3 1 of 3')
})

test('a list that shows its first rows does not show the rest before the list tools run', async t => {
  const { p } = await open(
    t,
    [
      choice('find', { input: 'search' }, { filter: 'trains', field: 'code' }),
      pressing('More', { more: 'trains' }),
      trains([said('t', 'code')], {}, { props: { chunk: 1, showFirst: true } }),
      counting,
    ],
    { edit: h => h.replace(/<script[^>]*list-tools\.js[^>]*><\/script>/, '') },
  )
  assert.equal(await seen(p), 'N1 1 of 3')
  await write(p, 'input', 'n')
  assert.equal(await seen(p), 'N1,N2,N3 3 of 3')
})

test('a select that starts on an order does not show the rest of a list before the list tools run', async t => {
  const { p } = await open(
    t,
    [
      choice(
        'by',
        {
          input: 'select',
          value: 'price',
          options: [
            { label: 'Price', value: 'price' },
            { label: 'Code', value: 'code' },
          ],
        },
        { sort: 'trains' },
      ),
      pressing('More', { more: 'trains' }),
      trains([said('t', 'code')], {}, { props: { chunk: 1, showFirst: true } }),
      counting,
    ],
    { edit: h => h.replace(/<script[^>]*list-tools\.js[^>]*><\/script>/, '') },
  )
  assert.match(await seen(p), / 1 of 3$/)
})

test('a layer left open in a sheet closes when another row opens the sheet', async t => {
  const head = (id: string, field: string) => ({
    ...said(id, field),
    props: { ...said(id, field).props, level: 'h2' },
  })
  for (const outer of ['dialog', 'popover-manual'] as const)
    for (const inner of ['dialog', 'popover-manual'] as const) {
      const list: Node = {
        ...node('list2', 'list', [
          node('row2', 'column', [
            details({
              id: 'more',
              props: {
                label: 'More',
                opens: 'two',
                command: inner === 'dialog' ? 'show-modal' : 'show-popover',
              },
            }),
          ]),
        ]),
        repeat: { source: 'trains' },
        ...LIVE,
      }
      const two = sheet([head('t2', 'to')], {
        id: 'two',
        props: { layer: inner },
      })
      const { p } = await open(t, [
        trains([
          details({
            props: {
              label: 'Details',
              opens: 'sheet',
              command: outer === 'dialog' ? 'show-modal' : 'show-popover',
            },
          }),
        ]),
        sheet([head('t1', 'code'), list, two], { props: { layer: outer } }),
      ])
      const what = `${inner} in ${outer}`
      const press = (words: string, i: number) =>
        p.evaluate(
          `[...document.querySelectorAll('button')].filter(b => b.textContent === '${words}')[${i}].click()`,
        )
      const layers = () =>
        p.evaluate(
          `[...document.querySelectorAll('h2')].map(h => [h.textContent, h.closest('dialog,[popover]').matches(':popover-open,[open]')])`,
        )
      const more = `[...document.querySelectorAll('button')].filter(b => b.textContent === 'More').length === 3`
      await press('Details', 0)
      await until(p, more)
      await press('More', 1)
      assert.deepEqual(
        await layers(),
        [
          ['N1', true],
          ['Århus', true],
        ],
        what,
      )
      // the sheet is closed over the layer in it, or the button of another row is pressed beside it
      if (outer === 'dialog')
        await p.evaluate(`document.querySelector('dialog').close()`)
      await press('Details', 2)
      assert.deepEqual(
        await layers(),
        [
          ['N3', true],
          ['Århus', false],
        ],
        what,
      )
      assert.deepEqual(p.errors, [])
    }
})
