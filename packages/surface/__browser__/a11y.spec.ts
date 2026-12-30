// What a surface owes the person on a page that is not its own: one main, the page's scheme, the focus kept, and changes said aloud.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { LOOK } from '../../core/__tests__/kit.ts'
import { home, make, rows } from '../__tests__/kit.ts'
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

test('view.setScheme takes only its three words', async () => {
  await shown([text('t', 'Hi')])
  const said = await read<string>(
    `(() => { try { window.views.host.setScheme('dark s-hidden') } catch (e) { return e.message } })()`,
  )
  assert.equal(said, 'A scheme is light, dark or auto.')
  assert.doesNotMatch(
    await read<string>(`window.root.firstElementChild.className`),
    /s-hidden/,
  )
})

test('a choice drawn by a later patch says what is chosen now', async () => {
  const choice = (id: string) => ({
    id,
    kind: 'button',
    props: { label: id },
    on: [{ on: 'click', do: { set: 'm', to: id[0] } }],
  })
  const s = await shown([
    {
      id: 'col',
      kind: 'column',
      state: [{ name: 'm', values: ['x', 'y', 'z'], initial: 'x' }],
      children: [choice('x'), choice('y'), choice('z')],
    },
  ])
  await read(`window.root.querySelector('[data-id=y]').click()`)
  await change(
    s,
    { op: 'remove', id: 'y' },
    { op: 'add', parent: 'col', index: 1, node: choice('y2') },
  )
  assert.deepEqual(
    await read(
      `[...window.root.querySelectorAll('button')].map(b => b.getAttribute('aria-pressed'))`,
    ),
    ['false', 'true', 'false'],
  )
})

const form = (id: string) => ({
  id,
  kind: 'form',
  action: { name: 'save', description: 'Save' },
  children: [
    {
      id: id + 'q',
      kind: 'field',
      props: { name: 'name', label: 'Q', key: 'qty' },
    },
    { id: id + 'go', kind: 'button', props: { label: 'Go' } },
  ],
})
test('the focus never moves into the same field of another form', async () => {
  const s = await shown([form('a'), form('b')])
  await read(`window.root.querySelector('[data-id=bq] input').focus()`)
  await change(s, { op: 'remove', id: 'b' })
  assert.equal(
    await read(`window.root.activeElement?.closest('form') ?? null`),
    null,
  )
})

test('the focus never moves into the same field of another row', async () => {
  const s = make()
  const rowsOf = (...ids: string[]) =>
    rows(...ids.map(i => [i, i] as [string, string]))
  ok(s.setData(rowsOf('1', '2', '3')))
  ok(
    s.apply([
      {
        op: 'add',
        tree: home,
        parent: 'homeroot',
        index: 0,
        node: {
          id: 'l',
          kind: 'list',
          repeat: { source: 'tasks' },
          children: [{ id: 'c', kind: 'column', children: [form('r')] }],
        },
      },
    ] as never),
  )
  await p.load()
  await p.mount()
  await p.send(s.snapshot())
  await read(`window.root.querySelectorAll('input')[1].focus()`)
  await p.send(ok(s.setData(rowsOf('1', '3'))).patch)
  assert.equal(await read(`window.root.querySelectorAll('input').length`), 2)
  assert.equal(
    await read(`window.root.activeElement?.localName === 'input'`),
    false,
  )
})

test('the focus stays on the same radio when the choices are written again', async () => {
  const opts = (...v: string[]) => ({
    options: v.map(value => ({ value, label: value })),
  })
  const f = form('a')
  Object.assign(f.children[0]!.props, {
    input: 'radio',
    ...opts('a', 'b', 'c'),
  })
  const s = await shown([f])
  await read(
    `{ const c = window.root.querySelector('[value=c]'); c.click(); c.focus() }`,
  )
  await change(s, { op: 'setProps', id: 'aq', props: opts('x', 'a', 'b', 'c') })
  assert.deepEqual(
    await read(
      `[window.root.activeElement?.value, window.root.querySelector(':checked')?.value]`,
    ),
    ['c', 'c'],
  )
})

test('a text that grows is read on from where it was, and one that changes is read whole', async () => {
  const s = await shown([text('a', 'Start')])
  const say = async (words: string) => {
    await change(s, {
      op: 'setProps',
      id: 'a',
      props: { runs: [{ text: words }] },
    })
    await later()
    return status()
  }
  const long = 'word '.repeat(120).trim()
  assert.equal(await say('One two'), 'One two')
  assert.equal(await say('One two three'), 'three')
  assert.equal(await say('One two threefold'), 'threefold')
  assert.equal((await say(long)).length, 500)
  assert.equal(await say(long + ' last'), 'last')
  assert.equal(await say('Done'), 'Done')
})

test('in a frame that is not in use, a patch takes no focus from the page around it', async () => {
  const s = make()
  ok(
    s.apply([
      { op: 'add', tree: home, parent: 'homeroot', index: 0, node: form('a') },
    ] as never),
  )
  await p.load()
  await p.page.evaluate(`new Promise(done => {
    document.body.insertAdjacentHTML('beforeend', '<iframe id=in></iframe>')
    const f = document.getElementById('in')
    f.onload = () => {
      const w = f.contentWindow
      const el = w.document.getElementById('host')
      window.views.host = w.mountSurface(el, { onAction() {} })
      window.root = el.shadowRoot
      done()
    }
    f.src = '/page-inner'
  })`)
  await p.send(s.snapshot())
  await read(`window.root.querySelector('input').focus()`)
  const inUse = `document.getElementById('in').contentDocument.hasFocus()`
  assert.equal(await read(inUse), true)
  await read(`window.focus()`)
  assert.equal(await read(inUse), false)
  await change(s, { op: 'remove', id: 'aq' })
  assert.equal(await read(inUse), false)
})

const value = (id: string) =>
  read(`window.root.querySelector('[data-id=${id}] [data-key]').value`)
const typeIn = (id: string, words: string) =>
  read(`{ const c = window.root.querySelector('[data-id=${id}] [data-key]')
    c.focus(); c.value = '${words}'
    c.dispatchEvent(new Event('input', { bubbles: true })) }`)
const two = () => {
  const f = form('a')
  f.children.push({ id: 'side', kind: 'column', children: [] } as never)
  return f
}
const move = (id: string, parent: string) => ({
  op: 'move',
  id,
  parent,
  index: 0,
})

test('what is typed goes with a field that is drawn again in its form while it has the focus', async () => {
  let s = await shown([two()])
  await typeIn('aq', 'typed')
  await change(s, move('aq', 'side'))
  assert.deepEqual([await value('aq'), await focused()], ['typed', 'input'])

  // its label becomes empty
  s = await shown([form('a')])
  await typeIn('aq', 'typed')
  await change(s, { op: 'setProps', id: 'aq', props: { label: '' } })
  assert.equal(await value('aq'), 'typed')
})

test('what is typed or ticked never goes to another record: a field with another id, or one that starts with something else', async () => {
  const record = (id: string, props: object) => ({
    ...form('a').children[0]!,
    id,
    props: { ...form('a').children[0]!.props, ...props },
  })
  const next = async (s: Surface, node: object) => {
    await change(
      s,
      { op: 'remove', id: 'aq' },
      { op: 'add', parent: 'a', index: 0, node },
    )
    return read(
      `(() => { const c = window.root.querySelector('[data-key]'); return [c.value, c.checked, c === window.root.activeElement] })()`,
    )
  }
  const open = async (props: object) =>
    shown([
      { ...form('a'), children: [record('aq', props), form('a').children[1]!] },
    ])

  let s = await open({ value: 'Alice' })
  await typeIn('aq', 'Alicia')
  assert.deepEqual(await next(s, record('new', { value: 'Bob' })), [
    'Bob',
    false,
    true,
  ])

  // two records that start the same, empty or not, cannot be told from one
  for (const props of [{}, { value: '1' }]) {
    s = await open(props)
    const start = await value('aq')
    await typeIn('aq', 'typed')
    assert.deepEqual(await next(s, record('new', props)), [start, false, true])
  }

  // the same id, moved and given another start in one patch
  s = await shown([
    {
      ...two(),
      children: [record('aq', { value: 'Alice' }), ...two().children.slice(1)],
    },
  ])
  await typeIn('aq', 'Alicia')
  await change(s, move('aq', 'side'), {
    op: 'setProps',
    id: 'aq',
    props: { value: 'Bob' },
  })
  assert.equal(await value('aq'), 'Bob')

  s = await open({ input: 'checkbox' })
  await read(
    `{ const c = window.root.querySelector('[data-key]'); c.focus(); c.click() }`,
  )
  assert.deepEqual(
    (
      (await next(
        s,
        record('new', { input: 'checkbox', label: 'I agree to pay' }),
      )) as unknown[]
    ).slice(1),
    [false, true],
  )
})

test('the pick of a radio group goes with it, and a pick that is gone does not empty a select', async () => {
  const field = (input: string, values: string[]) => {
    const f = two()
    Object.assign(f.children[0]!.props, {
      input,
      options: values.map(v => ({ value: v, label: v })),
    })
    return f
  }
  let s = await shown([field('radio', ['a', 'b', 'c'])])
  await read(
    `{ const c = window.root.querySelector('[value=c]'); c.focus(); c.click() }`,
  )
  await change(s, move('aq', 'side'))
  assert.deepEqual(
    await read(
      `[window.root.activeElement?.value, window.root.querySelector(':checked')?.value]`,
    ),
    ['c', 'c'],
  )

  s = await shown([field('select', ['a', 'b'])])
  await typeIn('aq', 'b')
  await change(s, move('aq', 'side'), {
    op: 'setProps',
    id: 'aq',
    props: { options: [{ value: 'a', label: 'a' }] },
  })
  assert.equal(
    await read(`window.root.querySelector('select').selectedIndex`),
    0,
  )
})

test('what is typed never goes to another form or to a field of another type', async () => {
  let s = await shown([form('a'), form('b')])
  await typeIn('aq', 'typed')
  await change(s, { op: 'remove', id: 'bq' }, move('aq', 'b'))
  assert.equal(await value('aq'), '')

  s = await shown([form('a')])
  await typeIn('aq', 'typed')
  await change(s, { op: 'setProps', id: 'aq', props: { input: 'search' } })
  assert.equal(await value('aq'), '')
})

test('a password is never carried over', async () => {
  // no server sends a password field, and checkPatch refuses it: one put there by hand stands in for it
  const s = await shown([two()])
  await read(`window.root.querySelector('input').type = 'password'`)
  await typeIn('aq', 'secret')
  await change(s, move('aq', 'side'))
  assert.equal(await value('aq'), '')
})

test('a pressed toggle on a surface: a click turns it, Escape and a patch of something else leave it', async () => {
  const s = await shown([
    {
      id: 'col',
      kind: 'column',
      state: [{ name: 'ack', values: 'on-off', initial: 'off' }],
      children: [
        {
          id: 'ack',
          kind: 'button',
          props: { label: 'Acknowledge' },
          on: [{ on: 'click', do: { toggle: 'ack' } }],
        },
      ],
    },
    text('t', 'Hi'),
  ])
  const now = () =>
    read(
      `(b => [b.getAttribute('aria-pressed'), b.getAttribute('aria-expanded')])(window.root.querySelector('[data-id=ack]'))`,
    )
  const key = async (k: 'Enter' | 'Escape') => {
    await p.page.key(k, true)
    await p.page.key(k, false)
  }
  assert.deepEqual(await now(), [null, 'false'])
  await change(s, { op: 'setProps', id: 'ack', props: { pressed: false } })
  assert.deepEqual(await now(), ['false', null])
  await read(`window.root.querySelector('[data-id=ack]').focus()`)
  await key('Enter')
  assert.deepEqual(await now(), ['true', null])
  await key('Escape')
  assert.deepEqual(await now(), ['true', null])
  await change(s, {
    op: 'setProps',
    id: 't',
    props: { runs: [{ text: 'New' }] },
  })
  assert.deepEqual(await now(), ['true', null])
  assert.deepEqual(p.page.errors, [])
})

test('a choice the server holds: a patch presses the same button', async () => {
  const s = await shown([
    {
      id: 'eggs',
      kind: 'button',
      props: { label: 'Eggs', pressed: false },
      action: { name: 'got', description: 'Got it' },
    },
  ])
  await read(`window.was = window.root.querySelector('[data-id=eggs]')`)
  const now = () =>
    read(
      `[window.was === window.root.querySelector('[data-id=eggs]'), window.was.getAttribute('aria-pressed')]`,
    )
  assert.deepEqual(await now(), [true, 'false'])
  await change(s, { op: 'setProps', id: 'eggs', props: { pressed: true } })
  assert.deepEqual(await now(), [true, 'true'])
  await change(s, { op: 'setProps', id: 'eggs', props: { pressed: false } })
  assert.deepEqual(await now(), [true, 'false'])
})

test('a patch with a site value in a trigger draws, and does nothing', async () => {
  const s = await shown([
    { ...button('go'), props: { label: 'go', pressed: false } },
  ])
  const snap = JSON.parse(
    JSON.stringify(s.snapshot()).replace(
      '"aria-pressed":"false"',
      '"aria-pressed":"false","data-s-on":"click:value:a:%"',
    ),
  )
  await p.load()
  await p.mount()
  await p.send(snap)
  assert.equal(
    await read(
      `window.root.querySelector('[data-s-on]').getAttribute('aria-pressed')`,
    ),
    'false',
  )
  await read(`window.views.host.destroy()`)
  assert.deepEqual(p.page.errors, [])
})
