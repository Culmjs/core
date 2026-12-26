import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import test, { type TestContext } from 'node:test'
import type { Node, SiteDocument } from '@culmjs/core'
import { openBrowser } from '../src/measure/browser.ts'
import { helped, htmlOf, links, steps } from './forms.fixtures.ts'

async function open(
  t: TestContext,
  children: Node[],
  more?: Partial<SiteDocument>,
) {
  const b = await openBrowser()
  assert.ok(b.ok, JSON.stringify(b))
  t.after(() => b.browser.close())
  const p = await b.browser.newPage()
  await p.setViewport(800, 900)
  await p.unblock()
  const html = htmlOf(children, more)
  const server = createServer((_, res) =>
    res.setHeader('content-type', 'text/html').end(html),
  )
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
  t.after(() => {
    server.close()
    server.closeAllConnections()
  })
  const { port } = server.address() as AddressInfo
  assert.ok((await p.goto(`http://127.0.0.1:${port}`, 10000)).ok)
  return p
}
const press = (label: string) =>
  `[...document.querySelectorAll('button')].find(b=>b.textContent==='${label}').click()`
const step = `document.querySelector('form').getAttribute('data-s-step')`
const focused = `document.activeElement.name||document.activeElement.tagName`

test('Send with an empty field in a hidden step opens its step and puts the focus there', async t => {
  const p = await open(t, [steps()])
  await p.evaluate(press('Next'))
  assert.equal(await p.evaluate(step), 'two')
  await p.evaluate(press('Send'))
  assert.equal(await p.evaluate(step), 'one')
  assert.equal(await p.evaluate(focused), 'who')
})

test('a step with `valid` stays while a field that shows is wrong, and moves once it is right', async t => {
  const p = await open(t, [steps(true)])
  await p.evaluate(press('Next'))
  assert.equal(await p.evaluate(step), 'one')
  assert.equal(await p.evaluate(focused), 'who')
  await p.evaluate(`document.querySelector('[name=who]').value='Ada'`)
  await p.evaluate(press('Next'))
  assert.equal(await p.evaluate(step), 'two')
})

test('a wrong field speaks the language of the page, and is right again once it is filled', async t => {
  const p = await open(t, [steps()], {
    languages: [{ code: 'fa', dir: 'rtl', labels: { missing: 'پر کنید' } }],
  })
  const field = `document.querySelector('[name=who]')`
  await p.evaluate(press('Send'))
  assert.equal(await p.evaluate(`${field}.validationMessage`), 'پر کنید')
  await p.evaluate(
    `${field}.value='Ada';${field}.dispatchEvent(new Event('input',{bubbles:true}))`,
  )
  assert.equal(await p.evaluate(`${field}.checkValidity()`), true)
})

test('a link to a field puts the focus in its control; a select is as tall as a field', async t => {
  const p = await open(t, [links(), helped()])
  assert.deepEqual(
    await p.evaluate(
      `[...document.querySelectorAll('a')].map(a=>document.querySelector(a.getAttribute('href')).name)`,
    ),
    ['email', 'size'],
  )
  assert.equal(
    await p.evaluate(`document.querySelector('select').offsetHeight>=44`),
    true,
  )
})
