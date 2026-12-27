// What a surface owes the person on a page that is not its own: one main, the page's scheme, the focus kept, and changes said aloud.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { LOOK } from '../../core/__tests__/kit.ts'
import { home, make } from '../__tests__/kit.ts'
import type { Surface } from '../src/index.ts'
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
const text = (id: string, words: string, more: object = {}) => ({
  id,
  kind: 'text',
  props: { level: 'p', runs: [{ text: words }] },
  ...more,
})
const button = (id: string, more: object = {}) => ({
  id,
  kind: 'button',
  props: { label: id },
  action: { name: id, description: id },
  ...more,
})
const shown = async (
  nodes: object[],
  mount?: string,
  options: object = {},
): Promise<Surface> => {
  const s = make(options as never)
  ok(
    s.apply(
      nodes.map((node, index) => ({
        op: 'add',
        tree: home,
        parent: 'homeroot',
        index,
        node,
      })) as never,
    ),
  )
  await p.load()
  if (mount) await p.page.evaluate(mount)
  else await p.mount()
  await p.send(s.snapshot())
  return s
}
const change = async (s: Surface, ...ops: object[]) =>
  p.send(ok(s.apply(ops.map(o => ({ tree: home, ...o })) as never)).patch)
const read = <T>(js: string) => p.page.evaluate<T>(js)
const focused = () =>
  read<string | null>(
    `(() => { const a = window.root.activeElement; return a && (a.getAttribute('data-id') ?? a.localName) })()`,
  )
const focus = (id: string) =>
  read(`window.root.querySelector('[data-id=${id}]').focus()`)

test('a surface brings no main of its own', async () => {
  await shown([text('t', 'Hi')])
  assert.equal(await read(`window.root.querySelectorAll('main').length`), 0)
})

test('setScheme on the surface or on the view turns a live surface dark, and the view keeps it through patches', async () => {
  const s = await shown([text('t', 'Hi')])
  const bg = () =>
    read<string>(
      `getComputedStyle(window.root.querySelector('.s-site')).backgroundColor`,
    )
  const light = await bg()
  await p.send(ok(s.setScheme('dark')).patch)
  const dark = await bg()
  assert.notEqual(dark, light)
  await p.send(ok(s.setScheme('light')).patch)
  assert.equal(await bg(), light)
  await read(`window.views.host.setScheme('dark')`)
  assert.equal(await bg(), dark)
  await change(s, {
    op: 'add',
    parent: 'homeroot',
    index: 0,
    node: text('u', 'More'),
  })
  await p.send(ok(s.setScheme('auto')).patch)
  await p.send(s.snapshot())
  assert.equal(await bg(), dark)
})

for (const dark of ['light', 'dark', 'auto'] as const)
  test(`on a look that is ${dark}, both switches draw the same dark and the same light, a block's own dark layer too`, async () => {
    const s = await shown(
      [
        text('t', 'Hi', {
          style: {
            base: { color: '#112233', bg: '#ffffff' },
            dark: { color: '#ddeeff', bg: '#000000' },
          },
        }),
        {
          id: 'f',
          kind: 'form',
          action: { name: 'a', description: 'A' },
          children: [
            {
              id: 'i',
              kind: 'field',
              props: { name: 'name', label: 'N', key: 'k', input: 'checkbox' },
            },
            { id: 'b', kind: 'button', props: { label: 'Go' } },
          ],
        },
      ],
      undefined,
      { look: { ...structuredClone(LOOK), dark } },
    )
    const paint = () =>
      read(
        `[...window.root.querySelectorAll('.s-site, .s-site *')].map(e => { const c = getComputedStyle(e); return [c.color, c.backgroundColor, c.borderTopColor, c.colorScheme].join() })`,
      )
    const own = () =>
      read(`getComputedStyle(window.root.querySelector('[data-id=t]')).color`)
    const seen: Record<string, unknown> = {}
    for (const to of ['dark', 'light'] as const) {
      await p.send(ok(s.setScheme(to)).patch)
      seen[to] = await paint()
      assert.equal(
        await own(),
        to === 'dark' ? 'rgb(221, 238, 255)' : 'rgb(17, 34, 51)',
      )
    }
    await p.send(ok(s.setScheme(dark)).patch)
    for (const to of ['dark', 'light'] as const) {
      await read(`window.views.host.setScheme('${to}')`)
      assert.deepEqual(await paint(), seen[to], to)
    }
  })

test('the focus is not lost with its button: it goes to what is around it, and back when the button can be pressed again', async () => {
  const s = await shown([
    {
      id: 'card',
      kind: 'column',
      children: [text('t', 'Hi'), button('save'), button('gone')],
    },
  ])
  const set = (disabled: boolean) =>
    change(s, { op: 'setProps', id: 'save', props: { disabled } })
  await focus('save')
  await set(true)
  assert.equal(await focused(), 'card')
  await set(false)
  assert.equal(await focused(), 'save')
  assert.equal(
    await read(
      `window.root.querySelector('[data-id=card]').hasAttribute('tabindex')`,
    ),
    false,
  )
  await focus('gone')
  await change(s, { op: 'remove', id: 'gone' })
  assert.equal(await focused(), 'card')
  await change(s, { op: 'remove', id: 'card' })
  assert.ok(await focused())
})

test('a patch never takes the focus from the page', async () => {
  const s = await shown([button('save'), button('other')])
  await focus('save')
  await read(
    `{ const i = document.body.appendChild(document.createElement('input')); i.id = 'own'; i.focus() }`,
  )
  await change(s, { op: 'remove', id: 'save' })
  assert.equal(await read(`document.activeElement.id`), 'own')
  assert.equal(await focused(), null)
})

const status = () =>
  read<string>(`window.root.querySelector('[role=status]').textContent`)
const later = () => read(`new Promise(r => setTimeout(r, 700))`)

test('what patches change is said once they stop: not the first drawing, nor what did not change or cannot be seen', async () => {
  const s = await shown([text('a', 'Owed: 3'), text('b', 'Same')])
  await later()
  assert.equal(await status(), '')
  const say = (id: string, words: string) =>
    change(s, { op: 'setProps', id, props: { runs: [{ text: words }] } })
  await say('a', 'Owed: 2')
  await change(s, {
    op: 'add',
    parent: 'homeroot',
    index: 2,
    node: text('c', 'Hidden', { hide: { desktop: true } }),
  })
  await say('a', 'Owed: 1')
  assert.equal(await status(), '')
  await later()
  assert.equal(await status(), 'Owed: 1')
  assert.deepEqual(
    await read(
      `(() => { const r = window.root.querySelector('[role=status]').getBoundingClientRect(); return [r.width, r.height] })()`,
    ),
    [1, 1],
  )
  assert.deepEqual(p.page.errors, [])
})

test('a product that announces for itself turns it off', async () => {
  await shown(
    [text('a', 'Hi')],
    `{ const el = document.querySelector('[data-host]'); window.views = { host: window.mountSurface(el, { onAction() {}, announce: false }) }; window.root = el.shadowRoot }`,
  )
  assert.equal(await read(`window.root.querySelector('[role=status]')`), null)
})

test('the chosen one of two buttons stays pressed through a patch of something else', async () => {
  const choice = (id: string) => ({
    id,
    kind: 'button',
    props: { label: id },
    on: [{ on: 'click', do: { set: 'bill', to: id } }],
  })
  const s = await shown([
    {
      id: 'col',
      kind: 'column',
      state: [{ name: 'bill', values: ['month', 'year'], initial: 'month' }],
      children: [choice('month'), choice('year')],
    },
    text('t', 'Hi'),
  ])
  const pressed = () =>
    read(
      `[...window.root.querySelectorAll('button')].map(b => b.getAttribute('aria-pressed'))`,
    )
  assert.deepEqual(await pressed(), ['true', 'false'])
  await read(`window.root.querySelector('[data-id=year]').click()`)
  await change(s, {
    op: 'setProps',
    id: 't',
    props: { runs: [{ text: 'New' }] },
  })
  assert.deepEqual(await pressed(), ['false', 'true'])
})
