// What the page itself draws in a surface: a map, a chart library, anything with code of its own.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { mapNode, trip } from '../__tests__/kit.ts'
import { openProduct, type Product } from './fixtures/page.ts'

let p: Product
before(async () => {
  p = await openProduct()
})
after(async () => {
  await p?.close()
})
const ok = <T extends { ok: boolean }>(c: T) => {
  assert.ok(c.ok, JSON.stringify(c))
  return c as Extract<T, { ok: true }>
}
const add = (node: object) => ({
  op: 'add' as const,
  parent: 'homeroot',
  index: 0,
  node: node as never,
})
/** Mounts with `map` as the page's own code. */
const mount = (map: string) =>
  p.page.evaluate(`{
    window.log = []
    const el = document.querySelector('#host')
    window.views.host = mountSurface(el, { onAction: e => events.push(e), islands: { map: ${map} } })
    window.root = el.shadowRoot
  }`)
const log = () => p.page.evaluate<unknown[]>('window.log.splice(0)')
const settings = (places: string) => ({
  op: 'setProps' as const,
  id: 'm',
  props: { settings: { places } },
})
const fallback = () =>
  p.page.evaluate(
    `window.root.querySelector('[data-id=mf]')?.checkVisibility() ?? null`,
  )
const DRAWS = `(box, settings, ctx) => {
  box.className = 'map'
  box.textContent = settings.places
  log.push(['draw', settings])
  ctx.on('settings', next => { box.textContent = next.places; log.push(['settings', next]) })
  return () => log.push('end')
}`

test('the page draws the island in its own DOM, in the place and the height the surface keeps for it', async () => {
  const s = trip()
  ok(s.apply([add(mapNode())]))
  await p.load({ rules: '.map{height:100%;background:rgb(1,2,3)}' })
  await mount(DRAWS)
  await p.send(s.snapshot())
  assert.deepEqual(await log(), [['draw', { places: 'louvre', zoom: 13 }]])
  assert.equal(await fallback(), false)
  assert.deepEqual(
    await p.page.evaluate(`(() => {
      const b = document.querySelector('#host > .map'), r = b.getBoundingClientRect(), i = window.root.querySelector('[data-id=m]').getBoundingClientRect()
      return [getComputedStyle(b).backgroundColor, r.height, r.top - i.top, r.width === i.width]
    })()`),
    ['rgb(1, 2, 3)', 320, 0, true],
  )
  // another patch leaves it alone; new settings are told
  await p.send(ok(s.apply([add({ id: 't', kind: 'divider' })])).patch)
  assert.deepEqual(await log(), [])
  await p.send(ok(s.apply([settings('orsay')])).patch)
  assert.deepEqual(await log(), [['settings', { places: 'orsay' }]])
  // it goes with its block, and with the view
  await p.send(ok(s.apply([{ op: 'remove', id: 'm' }])).patch)
  assert.deepEqual(await log(), ['end'])
  assert.equal(await p.page.evaluate(`document.querySelector('.map')`), null)
  await p.send(ok(s.apply([add(mapNode())])).patch)
  await p.page.evaluate('views.host.destroy()')
  assert.deepEqual((await log()).at(-1), 'end')
  assert.equal(
    await p.page.evaluate(`document.querySelector('#host').childNodes.length`),
    0,
  )
})

test('without a listener new settings draw it again, after its end', async () => {
  const s = trip()
  ok(s.apply([add(mapNode())]))
  await p.load()
  await mount(
    `(box, { places }) => { log.push(places); return () => log.push('end ' + places) }`,
  )
  await p.send(s.snapshot())
  await p.send(ok(s.apply([settings('orsay')])).patch)
  assert.deepEqual(await log(), ['louvre', 'end louvre', 'orsay'])
  assert.equal(
    await p.page.evaluate(`document.querySelectorAll('#host > div').length`),
    1,
  )
})

test("the fallback shows when the page has no such function or it throws, and the throw is the page's to see", async () => {
  const s = trip()
  ok(s.apply([add(mapNode())]))
  await p.load()
  await p.mount()
  await p.send(s.snapshot())
  assert.equal(await fallback(), true)
  await p.load()
  await p.page.evaluate(
    `addEventListener('error', e => { log.push(e.message); e.preventDefault() })`,
  )
  await mount(`() => { throw new Error('no tiles') }`)
  assert.equal(await p.send(s.snapshot()), true)
  assert.equal(await fallback(), true)
  assert.deepEqual(await log(), ['Uncaught Error: no tiles'])
  // drawn once, not at every patch; new settings try again
  await p.send(ok(s.apply([add({ id: 't', kind: 'divider' })])).patch)
  assert.deepEqual(await log(), [])
  await p.send(ok(s.apply([settings('orsay')])).patch)
  assert.deepEqual(await log(), ['Uncaught Error: no tiles'])
})

test('the mount of beta.10 shows the fallback', async () => {
  const s = trip()
  ok(s.apply([add(mapNode())]))
  await p.load({ mount: 'beta.10' })
  await p.mount()
  assert.equal(await p.send(s.snapshot()), true)
  assert.equal(await fallback(), true)
})

test('hostile settings reach the page as the text they are', async () => {
  const places = `<img src=x onerror=alert(1)> javascript:alert(1) "'& \\ud83d half \ud83d end`
  const s = trip()
  ok(s.apply([add(mapNode({ places }))]))
  await p.load()
  await mount(`(box, settings) => { log.push(settings) }`)
  assert.equal(await p.send(s.snapshot()), true)
  const [got] = (await log()) as { places: string }[]
  assert.deepEqual(Object.keys(got!), ['places'])
  assert.equal(
    got!.places.replace(/[\ud800-\udfff]|\ufffd/g, '?'),
    places.replace(/[\ud800-\udfff]/g, '?'),
  )
})

test('what the page draws keeps its own links, forms, keys and drags: the surface neither cancels nor reports them', async () => {
  const act = (name: string) => ({ name, description: name })
  const s = trip()
  // around it, a form of the surface and an open state that Escape closes
  ok(
    s.apply([
      add({
        id: 'fm',
        kind: 'form',
        action: act('send'),
        children: [
          {
            id: 'panel',
            kind: 'column',
            state: [{ name: 'wide', values: 'on-off', initial: 'on' }],
            children: [
              {
                id: 'tog',
                kind: 'button',
                props: { label: 'toggle' },
                on: [{ on: 'click', do: { toggle: 'wide' } }],
              },
              mapNode(),
            ],
          },
          { id: 'go', kind: 'button', props: { label: 'go' } },
        ],
      }),
    ]),
  )
  await p.load()
  await mount(`box => {
    box.innerHTML = '<a href="#own">(c)</a><form data-a="pay"><input data-key="card" value="42"><button data-a="pay">go</button></form><button data-move data-a="order" style="width:40px;height:40px">drag</button>'
  }`)
  await p.send(s.snapshot())
  // what the page itself hears, after the surface has had its turn
  await p.page.evaluate(`{
    window.heard = []
    for (const t of ['click', 'submit', 'keydown', 'pointerdown', 'pointermove', 'pointerup', 'auxclick'])
      document.querySelector('#host > div').addEventListener(t, e =>
        setTimeout(() => heard.push([t, e.defaultPrevented])))
    addEventListener('submit', e => setTimeout(() => heard.push(['form', e.defaultPrevented])))
    document.querySelector('#host form').addEventListener('submit', e => setTimeout(() => heard.push(['own', e.defaultPrevented])))
    document.querySelector('#host form').target = 'nowhere'
    document.querySelector('#host form').method = 'dialog'
  }`)
  const heard = async () => {
    await new Promise(r => setTimeout(r, 50))
    return p.page.evaluate<[string, boolean][]>('window.heard.splice(0)')
  }
  const clean = async (what: string, must: string) => {
    const all = await heard()
    assert.ok(
      all.some(([t]) => t === must),
      `${what}: ${JSON.stringify(all)}`,
    )
    assert.deepEqual(
      all.filter(([, off]) => off),
      [],
      what,
    )
    assert.deepEqual(await p.events(), [], what)
  }
  const press = async (key: 'Enter' | 'Escape' | 'ArrowDown') => {
    await p.page.key(key, true)
    await p.page.key(key, false)
  }
  await p.page.evaluate(`document.querySelector('#host a').click()`)
  await clean('link', 'click')
  assert.equal(await p.page.evaluate('location.hash'), '#own')
  await p.page.evaluate(`document.querySelector('#host form button').click()`)
  await clean('form', 'own')
  await p.page.evaluate(`document.querySelector('#host input').focus()`)
  await press('Enter')
  await clean('Enter', 'own')
  await press('Escape')
  await clean('Escape', 'keydown')
  assert.equal(
    await p.page.evaluate(
      `window.root.querySelector('[data-id=panel]').getAttribute('data-s-wide')`,
    ),
    'on',
  )
  await p.page.evaluate(`document.querySelector('#host [data-move]').focus()`)
  await press('ArrowDown')
  await clean('arrow', 'keydown')
  const [x, y] = await p.page.evaluate<[number, number]>(
    `(r => [r.left + 5, r.top + 5])(document.querySelector('#host [data-move]').getBoundingClientRect())`,
  )
  await p.page.pointer(x, y, 'down')
  await p.page.pointer(x + 10, y + 60)
  await p.page.pointer(x + 10, y + 60, 'up')
  await clean('drag', 'pointermove')
  // the surface's own still are
  await p.page.evaluate(`window.root.querySelector('[data-id=go]').click()`)
  assert.equal((await p.events()).length, 1)
  await p.page.evaluate(`window.root.querySelector('[data-id=tog]').focus()`)
  await press('Escape')
  assert.equal(
    await p.page.evaluate(
      `window.root.querySelector('[data-id=panel]').getAttribute('data-s-wide')`,
    ),
    'off',
  )
})

test('an island is drawn only by a function of its own name that the page gave', async () => {
  const s = trip()
  ok(s.apply([add(mapNode())]))
  await p.load()
  // what every object has under this name is no function of the page
  await p.page.evaluate(`{
    window.log = []
    const el = document.querySelector('#host')
    const islands = Object.create({ map: () => log.push('inherited') })
    window.views.host = mountSurface(el, { onAction() {}, islands })
    window.root = el.shadowRoot
  }`)
  await p.send(s.snapshot())
  assert.deepEqual(await log(), [])
  assert.equal(await fallback(), true)
})

test("another surface with the same ids gets an island of its own, drawn after the end of the last one's", async () => {
  const one = trip({ id: 'one' })
  const two = trip({ id: 'two' })
  ok(one.apply([add(mapNode({ places: 'home of one' }))]))
  ok(two.apply([add(mapNode({ places: 'home of two' }))]))
  await p.load()
  await mount(DRAWS)
  await p.send(one.snapshot())
  await log()
  await p.send(two.snapshot())
  assert.deepEqual(await log(), ['end', ['draw', { places: 'home of two' }]])
  // also with the very same settings
  await p.send({ ...two.snapshot(), surface: 'three' })
  assert.deepEqual(await log(), ['end', ['draw', { places: 'home of two' }]])
  assert.equal(
    await p.page.evaluate(`document.querySelectorAll('.map').length`),
    1,
  )
})

test('an island that is hidden does not show, and shows again', async () => {
  const s = trip()
  ok(s.apply([add(mapNode())]))
  await p.load()
  await mount(DRAWS)
  await p.send(s.snapshot())
  const shows = () =>
    p.page.evaluate(`document.querySelector('.map').checkVisibility()`)
  assert.equal(await shows(), true)
  const hidden = (value: boolean | null) =>
    ok(
      s.apply([
        { op: 'setStyle', id: 'm', layer: 'base', decl: { hidden: value } },
      ] as never),
    ).patch
  await p.send(hidden(true))
  assert.equal(await shows(), false)
  await p.send(hidden(null))
  assert.equal(await shows(), true)
})

test('an island ends once when its end destroys the view, and when the element of the surface has a data-i of the page', async () => {
  const s = trip()
  ok(s.apply([add(mapNode())]))
  await p.load()
  await mount(
    `() => () => { log.push('end'); if (log.length < 5) views.host.destroy() }`,
  )
  await p.send(s.snapshot())
  await p.page.evaluate('views.host.destroy()')
  assert.deepEqual(await log(), ['end'])

  await p.load()
  await mount(DRAWS)
  await p.page.evaluate(
    `document.querySelector('#host').setAttribute('data-i', 'map')`,
  )
  await p.send(s.snapshot())
  await log()
  await p.send(ok(s.apply([{ op: 'remove', id: 'm' }])).patch)
  assert.deepEqual(await log(), ['end'])
  assert.equal(await p.page.evaluate(`document.querySelector('.map')`), null)
})

test('a patch sent by the clean-up of an island is not taken, so nothing of the surface before comes back', async () => {
  const one = trip({ id: 'one' })
  const two = trip({ id: 'two' })
  ok(one.apply([add(mapNode({ places: 'same' }))]))
  ok(two.apply([add(mapNode({ places: 'same' }))]))
  await p.load()
  await mount(`(box) => {
    const who = log.push('draw')
    box.className = 'map'
    box.textContent = 'instance ' + who
    return () => log.push(['end', who, views.host.patch(window.again)])
  }`)
  await p.page.evaluate(
    `{ window.again = JSON.parse(${JSON.stringify(JSON.stringify(one.snapshot()))}) }`,
  )
  await p.send(one.snapshot())
  await p.send(two.snapshot())
  assert.deepEqual(await log(), ['draw', ['end', 1, false], 'draw'])
  assert.deepEqual(
    await p.page.evaluate(
      `[...document.querySelectorAll('.map')].map(x => x.textContent)`,
    ),
    ['instance 3'],
  )
})
