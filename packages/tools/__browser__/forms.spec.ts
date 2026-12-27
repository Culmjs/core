import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import test, { type TestContext } from 'node:test'
import type { Node, SiteDocument } from '@culmjs/core'
import { openBrowser } from '../src/measure/browser.ts'
import { node } from '../../core/__tests__/kit.ts'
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
  // with no way back, no button names the first step
  for (const form of [steps(), steps(undefined, 'one way')]) {
    const p = await open(t, [form])
    await p.evaluate(press('Next'))
    assert.equal(await p.evaluate(step), 'two')
    await p.evaluate(press('Send'))
    assert.equal(await p.evaluate(step), 'one')
    assert.equal(await p.evaluate(focused), 'who')
  }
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

test('a step with `valid` that also goes to a page stays while a field is wrong', async t => {
  const form = steps(true, 'one way')
  const next = form.children!.find(c => c.id === 'nx')!
  next.on = [
    { on: 'click', do: { set: 'step', to: 'two', valid: true } },
    { on: 'click', do: { goTo: { url: '/next' } } },
  ]
  const p = await open(t, [form])
  await p.evaluate(press('Next'))
  assert.equal(await p.evaluate(`${step}+location.pathname`), 'one/')
  assert.equal(await p.evaluate(focused), 'who')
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
  // its label stays in view above it
  assert.equal(
    await p.evaluate(
      `getComputedStyle(document.querySelector('[name=email]')).scrollMarginTop`,
    ),
    '48px',
  )
  assert.equal(
    await p.evaluate(`document.querySelector('select').offsetHeight>=44`),
    true,
  )
})

/** A required field two states hide, one inside the other, and one in a closed popover. */
const nested = (): Node => {
  const f = steps()
  const [one, ...rest] = f.children!
  return {
    ...f,
    state: [...f.state!, { name: 'kind', values: ['a', 'b'], initial: 'a' }],
    children: [
      {
        ...one!,
        children: [
          {
            ...node('in', 'column', one!.children),

            style: {
              when: [{ state: 'kind', is: 'a', decl: { hidden: true } }],
            },
          },
        ],
      },
      ...rest,
      {
        id: 'kb',
        kind: 'button',
        name: 'kb',
        slot: {},
        props: { label: 'Kind' },
        on: [{ on: 'click', do: { set: 'kind', to: 'b' } }],
      },
    ],
  }
}

test('a wrong field two states hide is shown by both', async t => {
  const p = await open(t, [nested()])
  await p.evaluate(press('Next'))
  await p.evaluate(press('Send'))
  assert.equal(await p.evaluate(step), 'one')
  assert.equal(await p.evaluate(focused), 'who')
})

test('a wrong field in a closed popover opens it', async t => {
  const f = steps()
  const p = await open(t, [
    {
      ...f,
      state: undefined,
      children: [
        {
          ...node('pop', 'column', f.children![0]!.children),

          props: { layer: 'popover-auto' },
        },
        {
          id: 'op',
          kind: 'button',
          name: 'op',
          slot: {},
          props: { label: 'Open' },
          on: [{ on: 'click', do: { open: 'pop' } }],
        },
        f.children!.at(-1)!,
      ],
    },
  ])
  await p.evaluate(press('Send'))
  assert.equal(await p.evaluate(focused), 'who')
})

test("a select keeps its arrow over an author's background and beside an author's padding, in both directions", async t => {
  const pick = (style: Node['style']) => {
    const f = helped()
    return {
      ...f,
      children: f.children!.map(c => (c.id === 'pk' ? { ...c, style } : c)),
    }
  }
  const style: Node['style'] = {
    base: {
      padding: 8,
      gradient: {
        angle: 90,
        stops: [
          { color: 'brand', at: 0 },
          { color: 'ink', at: 100 },
        ],
      },
    },
  }
  for (const rtl of [false, true]) {
    const p = await open(
      t,
      [pick(style)],
      rtl ? { languages: [{ code: 'fa', dir: 'rtl' }] } : undefined,
    )
    const got = (await p.evaluate(`(()=>{
      const s=getComputedStyle(document.querySelector('select'));
      return {images:s.backgroundImage.split('linear-gradient').length-1,size:s.backgroundSize.split(', ')[2],room:parseFloat(s.paddingInlineEnd),x:s.backgroundPosition.split(', ')[0]}
    })()`)) as { images: number; size: string; room: number; x: string }
    assert.equal(got.images, 3)
    assert.equal(got.size, 'auto')
    assert.ok(got.room >= 30, String(got.room))
    assert.equal(got.x.startsWith('calc(100%'), !rtl, got.x)
  }
})
