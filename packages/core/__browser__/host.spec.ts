import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { compilePage } from '../src/index.ts'
import { sampleRegistry, siteWith, text } from '../__tests__/kit.ts'
import { openBrowser } from '../../tools/src/measure/browser.ts'

test('a host script runs on a live page under the page policy, with no violation', async t => {
  const r = compilePage(siteWith([text('t', 'Hello')]), 'home', {
    registry: sampleRegistry(),
    hostScripts: ['document.body.dataset.host="1"'],
  })
  assert.ok(r.ok, JSON.stringify(r.problems))
  const server = createServer((_req, res) =>
    res.setHeader('content-type', 'text/html').end(r.html),
  )
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
  t.after(
    () =>
      new Promise<void>(done => {
        server.close(() => done())
        server.closeAllConnections()
      }),
  )
  const b = await openBrowser()
  assert.ok(b.ok)
  t.after(() => b.browser.close())
  const p = await b.browser.newPage()
  t.after(() => p.close())
  await p.unblock()
  const port = (server.address() as AddressInfo).port
  assert.ok((await p.goto(`http://127.0.0.1:${port}/`, 10000)).ok)
  // a violation is logged as a console error, from the first byte of the page
  assert.deepEqual(p.errors, [])
  assert.equal(await p.evaluate(`document.body.dataset.host`), '1')
})
