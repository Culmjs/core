import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import test from 'node:test'
import { compilePage, type Node } from '../src/index.ts'
import { node, sampleRegistry, siteWith, text } from '../__tests__/kit.ts'
import { openBrowser } from '../../tools/src/measure/browser.ts'

const row = (id: string, ...cells: string[]): Node =>
  node(
    id,
    'table-row',
    cells.map((c, i) =>
      node(`${id}c${i}`, 'table-cell', [text(`${id}t${i}`, c)]),
    ),
  )
for (const rtl of [false, true])
  test(`header cells and the caption start where the cells under them do${rtl ? ', right to left' : ''}`, async t => {
    const doc = siteWith(
      [
        {
          ...node('tb', 'table', [
            row('a', 'Plan', 'Price'),
            row('b', 'A much longer plan name', 'A much longer price'),
          ]),
          props: { header: true, rowHeader: true, caption: 'Plans' },
        },
        {
          ...node('q', 'box', [text('qt', 'Quoted')]),
          props: { as: 'blockquote' },
        },
      ],
      rtl ? { languages: [{ code: 'fa', dir: 'rtl' }] } : {},
    )
    const page = compilePage(doc, 'home', { registry: sampleRegistry() })
    assert.ok(page.ok)
    const server = createServer((_req, res) =>
      res.setHeader('content-type', 'text/html').end(page.html),
    )
    await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
    const b = await openBrowser()
    assert.ok(b.ok)
    t.after(async () => {
      await b.browser.close()
      server.close()
      server.closeAllConnections()
    })
    const p = await b.browser.newPage()
    await p.unblock()
    await p.setViewport(1000, 700)
    const { port } = server.address() as AddressInfo
    assert.ok((await p.goto(`http://127.0.0.1:${port}/`, 15000)).ok)
    const { ink, table, quote } = await p.evaluate<{
      ink: Record<string, number>
      table: number
      quote: number
    }>(`(()=>{
      const side=r=>${rtl ? 'innerWidth-r.right' : 'r.left'};
      const ink=t=>{const w=document.createTreeWalker(document.querySelector('table'),4);let n;while((n=w.nextNode()))if(n.data===t){const g=document.createRange();g.selectNodeContents(n);return Math.round(side(g.getBoundingClientRect()))}};
      return {ink:Object.fromEntries(['Plans','Plan','A much longer plan name','Price','A much longer price'].map(t=>[t,ink(t)])),
        table:Math.round(side(document.querySelector('table').getBoundingClientRect())),
        quote:parseFloat(getComputedStyle(document.querySelector('blockquote')).marginLeft)}})()`)
    assert.equal(ink.Plan, ink['A much longer plan name'])
    assert.equal(ink.Price, ink['A much longer price'])
    assert.equal(ink.Plans, table)
    assert.equal(quote, 0)
  })

test('header cells follow the alignment of their table, as the cells under them do', async t => {
  const aligns = [undefined, 'center', 'end']
  const doc = siteWith(
    aligns.map((textAlign, i) => ({
      ...node(`t${i}`, 'table', [row(`h${i}`, 'Plan'), row(`b${i}`, 'Basic')]),
      props: { header: true, caption: 'Plans' },
      ...(textAlign && { style: { base: { textAlign } } }),
    })) as Node[],
  )
  const page = compilePage(doc, 'home', { registry: sampleRegistry() })
  assert.ok(page.ok, JSON.stringify(page))
  const server = createServer((_req, res) =>
    res.setHeader('content-type', 'text/html').end(page.html),
  )
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
  const b = await openBrowser()
  assert.ok(b.ok)
  t.after(async () => {
    await b.browser.close()
    server.close()
    server.closeAllConnections()
  })
  const p = await b.browser.newPage()
  await p.unblock()
  const { port } = server.address() as AddressInfo
  assert.ok((await p.goto(`http://127.0.0.1:${port}/`, 15000)).ok)
  const got = await p.evaluate<string[][]>(
    `[...document.querySelectorAll('table')].map(t=>['th','td','caption'].map(s=>getComputedStyle(t.querySelector(s)).textAlign))`,
  )
  for (const [th, td, caption] of got) {
    assert.equal(th, td)
    assert.equal(caption, td)
  }
  assert.equal(new Set(got.map(g => g[0])).size, 3)
})
