// What the rows of a list do in Chrome: every page here is compiled from a document that passes validation.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import test, { after, before, type TestContext } from 'node:test'
import type { Node, SiteDocument } from '@culmjs/core'
import { node } from '../../core/__tests__/kit.ts'
import {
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
  files.set('/', r.html)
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
