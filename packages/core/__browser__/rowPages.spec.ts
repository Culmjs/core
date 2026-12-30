import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import test from 'node:test'
import { compileSite, createRegistry, type Node } from '../src/index.ts'
import { API_VERSION } from '../src/registry/index.ts'
import { node, siteWith, text } from '../__tests__/kit.ts'
import { openBrowser } from '../../tools/src/measure/browser.ts'

test('a card from data opens the page of its row, which is drawn in its own language and direction', async t => {
  const registry = createRegistry()
  registry.use({
    name: 'news',
    version: 1,
    api: [API_VERSION],
    runs: ['build'],
    trust: 'declarative',
    sources: [
      { name: 'news', fields: { page: 'text', title: 'text' }, sample: [] },
    ],
  })
  const item = (field: string) => ({ from: 'item' as const, field })
  const title = (id: string): Node => ({
    ...text(id, ''),
    props: { level: 'p', runs: [{ text: '', bind: item('title') }] },
  })
  const card: Node = {
    ...node('card', 'column', [title('ct')]),
    bind: { link: item('page') },
    style: { base: { padding: [40, 40, 40, 40] } },
  }
  const doc = siteWith(
    [
      {
        ...node('l', 'list', [node('i', 'box', [card])]),
        repeat: { source: 'news' },
      },
    ],
    { languages: [{ code: 'en' }, { code: 'fa', dir: 'rtl' }] },
  )
  doc.pages.push({
    ...doc.pages[0]!,
    id: 'news',
    slug: '{page}',
    title: '{title}',
    each: 'news',
    lang: 'fa',
    root: node('nr', 'column', [
      title('nt'),
      {
        ...text('en', ''),
        props: { level: 'p', runs: [{ text: 'Rye', lang: 'en' }] },
      },
    ]),
  })
  const site = compileSite(doc, {
    registry,
    data: {
      rows: {
        news: [
          { page: '/news/rye', title: 'نان چاودار' },
          { page: '/news/oat', title: 'نان جو' },
        ],
      },
    },
  })
  assert.deepEqual(site.problems, [])
  const server = createServer((req, res) => {
    const path = `${req.url === '/' ? '' : `${req.url!.slice(1)}/`}index.html`
    const file = site.files.find(f => f.path === path)
    res.statusCode = file ? 200 : 404
    res.setHeader('content-type', 'text/html').end(file?.content ?? '')
  })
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
  const at = await p.evaluate<{ x: number; y: number; stops: number }>(
    `(()=>{const a=document.querySelectorAll('li a');const r=a[1].getBoundingClientRect();return {x:r.left+10,y:r.top+10,stops:[...a].filter(x=>x.tabIndex===0).length}})()`,
  )
  assert.equal(at.stops, 2)
  // the empty edge of the card, not its words
  await p.pointer(at.x, at.y, true)
  let seen: Record<string, unknown> = {}
  for (let i = 0; i < 60 && seen.path !== '/news/oat'; i++) {
    await new Promise(r => setTimeout(r, 100))
    seen = await p
      .evaluate<Record<string, unknown>>(
        `(()=>{const w=document.querySelector('main p');const r=document.createRange();if(w)r.selectNodeContents(w);const b=r.getBoundingClientRect();return {path:location.pathname,lang:document.documentElement.lang,dir:getComputedStyle(document.body).direction,words:w?.textContent,right:b.left>innerWidth-b.right,en:document.querySelector('span[lang=en]')?.textContent}})()`,
      )
      .catch(() => ({}))
  }
  assert.deepEqual(seen, {
    path: '/news/oat',
    lang: 'fa',
    dir: 'rtl',
    words: 'نان جو',
    right: true,
    en: 'Rye',
  })
})
