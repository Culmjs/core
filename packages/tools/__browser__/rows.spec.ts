// What the rows of a list do in Chrome: every page here is compiled from a document that passes validation.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import test, { after, before, type TestContext } from 'node:test'
import type { Node, SiteDocument } from '@culmjs/core'
import { node } from '../../core/__tests__/kit.ts'
import {
  item,
  LIVE,
  LIVE_SITE,
  page,
  said,
  TRAINS,
  trains,
} from '../../core/__tests__/rowsKit.ts'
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
    scripts?: false
    /** Changes the page as it is served. */
    edit?: (html: string) => string
  } = {},
): Promise<{ p: Page; calls: Call[]; html: string }> {
  const calls: Call[] = []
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
  for (const a of r.assets ?? []) files.set(`/${a.path}`, String(a.content))
  const p = await browser.newPage()
  t.after(() => p.close())
  await p.unblock()
  await p.setViewport(1000, 800)
  await p.setReducedMotion(true)
  if (o.scripts === false) await p.setScripts(false)
  assert.ok((await p.goto(url, 15000)).ok)
  return { p, calls, html: r.html }
}
const all = <T>(p: Page, selector: string, read: string) =>
  p.evaluate<T[]>(
    `[...document.querySelectorAll(${JSON.stringify(selector)})].map(e => ${read})`,
  )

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

test('a live row takes its tooltip from its data, and has none where the field is empty', async t => {
  // the mark is written by hand: the setting that writes it is not in the format yet
  const { p } = await open(
    t,
    [trains([said('t', 'to'), choose], {}, LIVE), book],
    {
      edit: h =>
        h.replace(
          /(<template><li[^>]*?) data-r=""/,
          '$1 data-r="" data-r-tip="secretNote"',
        ),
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
