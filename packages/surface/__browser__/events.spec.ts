// What a surface reports, in a real browser: which state an event was made on.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import type { Patch } from '../src/index.ts'
import { make, P } from '../__tests__/kit.ts'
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
const act = (name: string) => ({ name, description: name })
const add = (node: object, index = 0) => ({
  op: 'add' as const,
  parent: 'homeroot',
  index,
  node: node as never,
})
const click = (selector: string) =>
  p.page.evaluate(
    `window.root.querySelector(${JSON.stringify(selector)}).click()`,
  )
const button = (id: string) => ({
  id,
  kind: 'button',
  props: { label: id },
  action: act(id),
})
const link = {
  id: 'far',
  kind: 'button',
  props: { label: 'far', link: { url: 'https://example.com/' } },
}

test('an event says the drawn state and the revision it was made on', async () => {
  const s = make()
  await p.load()
  await p.mount()
  await p.send(s.snapshot())
  await p.send(ok(s.apply([add(button('go')), add(link)])).patch)
  await click('[data-id=go]')
  // nothing on the screen changes, and the revision does
  const named = ok(
    s.apply([{ op: 'setProps', id: 'go', props: {}, name: 'renamed' }]),
  )
  assert.equal(named.patch.from, named.patch.v)
  await p.send(named.patch)
  await click('[data-id=go]')
  // only the drawing changes
  await p.send(ok(s.setScheme('dark')).patch)
  await click('a[href]')
  const got = await p.events(true)
  assert.deepEqual(got, [
    {
      host: 'host',
      surface: s.id,
      kind: 'press',
      node: 'go',
      action: 'go',
      v: 2,
      revision: 1,
    },
    {
      host: 'host',
      surface: s.id,
      kind: 'press',
      node: 'go',
      action: 'go',
      v: 2,
      revision: 2,
    },
    {
      host: 'host',
      surface: s.id,
      kind: 'goTo',
      href: 'https://example.com/',
      v: 3,
      revision: 2,
    },
  ])
  // the check that exists takes it as it is
  const stale = s.apply([add(button('b'))], { baseRevision: got[0]!.revision })
  assert.equal(!stale.ok && stale.problems[0]!.code, 'REVISION_CONFLICT')
  ok(s.apply([add(button('b'))], { baseRevision: got[2]!.revision }))
})

test('an event made on the patches of an older server has a v and no revision', async () => {
  const s = make()
  ok(s.apply([add(button('go'))]))
  const older: Partial<Patch> = s.snapshot()
  delete older.revision
  await p.load()
  await p.mount()
  await p.send(older as Patch)
  await click('[data-id=go]')
  assert.deepEqual(await p.events(true), [
    {
      host: 'host',
      surface: s.id,
      kind: 'press',
      node: 'go',
      action: 'go',
      v: 2,
    },
  ])
})

const wait = (ms: number) => new Promise(r => setTimeout(r, ms))
const field = (id: string, props: object = {}, more: object = {}) => ({
  id,
  kind: 'field',
  props: { label: id, key: id, ...props },
  action: act(id),
  ...more,
})
/** Typed as a person types: each letter is one trusted change. */
const type = (id: string, words: string) =>
  p.page.evaluate(`{
    window.root.querySelector('[data-id=${id}] :is(input,textarea)').focus()
    for (const c of ${JSON.stringify(words)}) document.execCommand('insertText', false, c)
  }`)
const told = async () => {
  const e = await p.events()
  await p.page.evaluate('window.events.length = 0')
  return e.map(x => {
    const rest: Record<string, unknown> = { ...x }
    delete rest.host
    return rest
  })
}

test('a field with an action tells its change: a text once it rests, a choice at once, and never the same twice', async () => {
  const s = make()
  await p.load()
  await p.mount()
  const options = ['a', 'b'].map(v => ({ value: v, label: v }))
  ok(
    s.apply([
      add(field('q', { input: 'search' })),
      add(field('n', { input: 'number' })),
      add(field('tick', { input: 'checkbox' })),
      add(field('pick', { input: 'select', options })),
      add(field('one', { input: 'radio', options })),
      add({ ...field('bare', {}), props: { label: 'bare' } }),
    ]),
  )
  await p.send(s.snapshot())
  await type('q', 'abc')
  assert.deepEqual(await told(), [], 'nothing before it rests')
  await wait(450)
  assert.deepEqual(await told(), [
    { kind: 'change', node: 'q', action: 'q', key: 'q', value: 'abc' },
  ])
  // left before it rests
  await type('q', 'd')
  await type('n', '4')
  assert.deepEqual(await told(), [
    { kind: 'change', node: 'q', action: 'q', key: 'q', value: 'abcd' },
  ])
  await wait(450)
  await p.page.evaluate(`{
    const i = window.root.querySelector('[data-id=n] input')
    i.select(); document.execCommand('delete')
  }`)
  await wait(450)
  assert.deepEqual(
    (await told()).map(e => e.value),
    [4, null],
  )
  await click('[data-id=tick] input')
  await click('[data-id=tick] input')
  await click('[data-id=one] input[value=b]')
  await p.page.evaluate(`{
    const l = window.root.querySelector('[data-id=pick] select')
    l.value = 'b'
    for (const k of ['input', 'change']) l.dispatchEvent(new Event(k, { bubbles: true }))
  }`)
  await type('bare', '<b>')
  await wait(450)
  assert.deepEqual(await told(), [
    { kind: 'change', node: 'tick', action: 'tick', key: 'tick', value: true },
    { kind: 'change', node: 'tick', action: 'tick', key: 'tick', value: false },
    { kind: 'change', node: 'one', action: 'one', key: 'one', value: 'b' },
    { kind: 'change', node: 'pick', action: 'pick', key: 'pick', value: 'b' },
    { kind: 'change', node: 'bare', action: 'bare', value: '<b>' },
  ])
  // typed and taken back: the same value is not told again
  await type('q', 'x')
  await p.page.evaluate(`document.execCommand('delete')`)
  await wait(450)
  assert.deepEqual(await told(), [])
})

test('nothing is told of a word that is still composed, nor of what a patch changed', async () => {
  const s = make()
  await p.load()
  await p.mount()
  ok(s.apply([add(field('q'))]))
  await p.send(s.snapshot())
  const input = (composing: boolean, value: string) =>
    p.page.evaluate(`{
      const i = window.root.querySelector('[data-id=q] input')
      i.value = ${JSON.stringify(value)}
      i.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: ${composing} }))
    }`)
  await input(true, 'k')
  await wait(450)
  assert.deepEqual(await told(), [])
  await p.page.evaluate(
    `window.root.querySelector('[data-id=q] input').dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))`,
  )
  await wait(450)
  assert.deepEqual(
    (await told()).map(e => e.value),
    ['k'],
  )
  // once told, the server's word for it is drawn, and that is no change of the person's
  await p.send(
    ok(s.apply([{ op: 'setProps', id: 'q', props: { value: 'server' } }]))
      .patch,
  )
  assert.equal(
    await p.page.evaluate(
      `window.root.querySelector('[data-id=q] input').value`,
    ),
    'server',
  )
  await wait(450)
  assert.deepEqual(await told(), [])
  await input(false, 'k')
  await wait(450)
  assert.deepEqual(
    (await told()).map(e => e.value),
    ['k'],
    'the first value again, after another was drawn',
  )
})

test('what waits is told before a press and a submit, and as the view is destroyed, and nothing after that', async () => {
  const s = make()
  await p.load()
  await p.mount()
  ok(
    s.apply([
      add({ ...button('b'), action: { ...act('b'), value: 'garlic' } }),
      add({
        id: 'fm',
        kind: 'form',
        action: act('send'),
        children: [
          field('q'),
          { id: 'go', kind: 'button', props: { label: 'go' } },
        ],
      }),
    ]),
  )
  await p.send(s.snapshot())
  await type('q', 'a')
  await click('[data-id=b]')
  await type('q', 'b')
  await click('[data-id=go]')
  assert.deepEqual(await told(), [
    { kind: 'change', node: 'q', action: 'q', key: 'q', value: 'a' },
    { kind: 'press', node: 'b', action: 'b', value: 'garlic' },
    { kind: 'change', node: 'q', action: 'q', key: 'q', value: 'ab' },
    { kind: 'submit', node: 'fm', action: 'send', input: { q: 'ab' } },
  ])
  await type('q', 'c')
  await p.page.evaluate('window.views.host.destroy()')
  const last = {
    kind: 'change',
    node: 'q',
    action: 'q',
    key: 'q',
    value: 'abc',
  }
  assert.deepEqual(await told(), [last])
  await wait(450)
  assert.deepEqual(await told(), [])
})

test('a state and a details tell what the person changed, by a click, a key or Escape, and nothing a patch changed', async () => {
  const s = make()
  await p.load()
  await p.mount()
  const tabs = {
    id: 'tabs',
    kind: 'column',
    state: [{ name: 'tab', values: ['a', 'b'], initial: 'a' }],
    action: act('tab'),
    children: ['a', 'b'].map(v => ({
      id: `tab${v}`,
      kind: 'button',
      props: { label: v },
      on: [{ on: 'click', do: { set: 'tab', to: v } }],
    })),
  }
  ok(
    s.apply([
      add(tabs),
      add({
        id: 'd',
        kind: 'details',
        props: { summary: 'd' },
        action: act('d'),
      }),
    ]),
  )
  await p.send(s.snapshot())
  await click('[data-id=tabb]')
  await click('summary')
  await wait(50)
  assert.deepEqual(await told(), [
    { kind: 'state', node: 'tabs', action: 'tab', state: 'tab', value: 'b' },
    { kind: 'state', node: 'd', action: 'd', state: 'open', value: 'on' },
  ])
  await click('[data-id=tabb]')
  // the server closes it and draws the tabs with other words
  await p.send(
    ok(
      s.apply([
        { op: 'setProps', id: 'd', props: { open: true } },
        { op: 'setProps', id: 'taba', props: { label: 'A' } },
      ]),
    ).patch,
  )
  await p.send(
    ok(s.apply([{ op: 'setProps', id: 'd', props: { open: false } }])).patch,
  )
  await wait(50)
  assert.deepEqual(await told(), [])
})

test('a list of boxes to tick: each row has its own field, its own radio group and its own report', async () => {
  const s = make({
    data: {
      rows: {
        tasks: [
          { id: '1', title: 'A' },
          { id: '<b>"', title: 'B' },
        ],
      },
    },
  })
  await p.load()
  await p.mount()
  const options = ['a', 'b'].map(v => ({ value: v, label: v }))
  ok(
    s.apply([
      add({
        id: 'l',
        kind: 'list',
        repeat: { source: 'tasks' },
        children: [
          {
            id: 'row',
            kind: 'column',
            children: [
              field('tick', { input: 'checkbox' }),
              field('size', { input: 'radio', options }),
            ],
          },
        ],
      }),
    ]),
  )
  await p.send(s.snapshot())
  const all = `[...window.root.querySelectorAll('[data-id^=size] input[value=a]')]`
  await p.page.evaluate(`${all}.forEach(i => i.click())`)
  assert.equal(await p.page.evaluate(`${all}.filter(i => i.checked).length`), 2)
  await p.page.evaluate(
    `window.root.querySelectorAll('[data-id^=tick] input')[1].click()`,
  )
  assert.deepEqual(
    (await told()).map(e => [e.node, e.row, e.value]),
    [
      ['size', '1', 'a'],
      ['size', '<b>"', 'a'],
      ['tick', '<b>"', true],
    ],
  )
  // what a person can use now: each row, not hidden and not disabled
  const now = `window.views.host.actions().map(a => [a.node, a.row])`
  assert.deepEqual(await p.page.evaluate(now), [
    ['tick', '1'],
    ['size', '1'],
    ['tick', '<b>"'],
    ['size', '<b>"'],
  ])
  await p.send(
    ok(
      s.apply([
        { op: 'setProps', id: 'tick', props: { disabled: true } },
        {
          op: 'setStyle',
          id: 'size',
          layer: 'base',
          decl: { hidden: true },
        } as never,
        add(button('b')),
      ]),
    ).patch,
  )
  assert.deepEqual(await p.page.evaluate(`window.views.host.actions()`), [
    { node: 'b', name: 'b', description: 'b' },
  ])
})

test('typed text and what waits to be told go along when a field is drawn in another place', async () => {
  const s = make()
  await p.load()
  await p.mount()
  ok(s.apply([add(field('q'))]))
  await p.send(s.snapshot())
  await type('q', 'ab')
  await p.send(
    ok(
      s.apply([
        {
          op: 'replace',
          id: 'homeroot',
          node: {
            kind: 'column',
            children: [{ id: 'in', kind: 'column', children: [field('q')] }],
          },
        } as never,
      ]),
    ).patch,
  )
  assert.deepEqual(
    await p.page.evaluate(
      `[window.root.activeElement?.localName, window.root.querySelector('input').value]`,
    ),
    ['input', 'ab'],
  )
  await wait(450)
  assert.deepEqual(
    (await told()).map(e => e.value),
    ['ab'],
  )
})

/** A surface with one of each thing a person can change. */
const changeable = () => {
  const s = make()
  ok(
    s.apply([
      add({
        id: 'fm',
        kind: 'form',
        children: [
          field('note', { name: 'message', value: 'start' }),
          field('tick', { input: 'checkbox' }),
          field('one', {
            input: 'radio',
            options: ['a', 'b'].map(v => ({ value: v, label: v })),
          }),
          { id: 'go', kind: 'button', props: { label: 'go' } },
        ],
        action: act('send'),
      }),
      add(field('q', { input: 'search' })),
      add({
        id: 'tabs',
        kind: 'column',
        state: [{ name: 'tab', values: ['a', 'b'], initial: 'a' }],
        action: act('tab'),
        children: [
          ...['a', 'b'].map(v => ({
            id: `tab${v}`,
            kind: 'button',
            props: { label: v },
            on: [{ on: 'click', do: { set: 'tab', to: v } }],
          })),
        ],
      }),
      add({
        id: 'd',
        kind: 'details',
        props: { summary: 'd' },
        action: act('d'),
      }),
    ]),
  )
  return s
}
const seen = () =>
  p.page.evaluate(`(() => {
    const q = s => window.root.querySelector(s)
    return [q('textarea').value, q('[data-id=tick] input').checked, q('[data-id=one] input:checked')?.value ?? null, q('[data-id=q] input').value, q('[data-id=tabs]').getAttribute('data-s-tab'), q('[data-id=taba]').getAttribute('aria-pressed') ?? q('[data-id=taba]').getAttribute('aria-selected'), q('[data-id=d]').open]
  })()`)
const change = async () => {
  await type('note', 'x')
  await type('q', 'y')
  await click('[data-id=tick] input')
  await click('[data-id=one] input[value=b]')
  await click('[data-id=tabb]')
  await click('summary')
  await wait(450)
  await told()
}
const START = ['start', false, null, '', 'a', 'true', false]

test('a reset puts back text never sent, a box, a choice, a tab with its mark and a details, tells nothing, and another patch leaves them', async () => {
  const s = changeable()
  await p.load()
  await p.mount()
  await p.send(s.snapshot())
  assert.deepEqual(await seen(), START)
  await change()
  const changed = ['xstart', true, 'b', 'y', 'b', 'false', true]
  assert.deepEqual(await seen(), changed)
  await p.send(ok(s.apply([add(button('other'))])).patch)
  assert.deepEqual(await seen(), changed)
  // one block, and nothing below it or beside it
  await p.send(ok(s.apply([{ op: 'reset', id: 'tabs' }])).patch)
  assert.deepEqual(await seen(), ['xstart', true, 'b', 'y', 'a', 'true', true])
  await p.send(
    ok(s.apply(['fm', 'q', 'd'].map(id => ({ op: 'reset' as const, id }))))
      .patch,
  )
  assert.deepEqual(await seen(), START)
  await wait(450)
  assert.deepEqual(await told(), [])
  // the next change is told, also when it is the one told before
  await type('q', 'y')
  await click('[data-id=tabb]')
  await wait(450)
  assert.deepEqual(
    (await told()).map(e => [e.node, e.value]),
    [
      ['q', 'y'],
      ['tabs', 'b'],
    ],
  )
})

test('a reset in a patch that was missed is made up for by a full state, once', async () => {
  const s = changeable()
  await p.load()
  await p.mount()
  await p.send(s.snapshot())
  await change()
  ok(s.apply([{ op: 'reset', id: 'q' }]))
  const next = ok(s.apply([add(button('other'))]))
  assert.equal(await p.send(next.patch), false)
  await p.send(s.snapshot())
  assert.deepEqual(await seen(), ['xstart', true, 'b', '', 'b', 'false', true])
  await type('q', 'again')
  await p.send(s.snapshot())
  assert.equal(((await seen()) as unknown[])[3], 'again')
})

test('a reset with a new value draws the new one', async () => {
  const s = changeable()
  await p.load()
  await p.mount()
  await p.send(s.snapshot())
  await change()
  await p.send(
    ok(
      s.apply([
        { op: 'setProps', id: 'q', props: { value: 'server' } },
        { op: 'reset', id: 'q' },
      ]),
    ).patch,
  )
  assert.equal(((await seen()) as unknown[])[3], 'server')
})

/** Three or more rows, each with a handle and its key as a text. */
const KEYS = ['a', '<b>', 'c', '__proto__', 'e']
const movable = (kind: 'list' | 'grid' | 'table' = 'list') => {
  const keyed = (keys: string[]) => ({
    rows: { tasks: keys.map(id => ({ id, title: id })) },
  })
  const s = make({
    data: keyed(KEYS),
    profile: { ...P, kinds: [...P.kinds, 'table', 'table-row', 'table-cell'] },
  })
  const word = {
    id: 'w',
    kind: 'text',
    props: { runs: [{ text: '', bind: { from: 'item', field: 'title' } }] },
  }
  const grip = {
    id: 'grip',
    kind: 'button',
    props: { label: 'Move' },
    action: { ...act('order'), moves: 'row' },
  }
  const cell = (child: { id: string }) => ({
    id: `c${child.id}`,
    kind: 'table-cell',
    children: [child],
  })
  ok(
    s.apply([
      add({
        id: 'l',
        kind,
        repeat: { source: 'tasks' },
        ...(kind === 'grid' && {
          style: { base: { columns: [{ fr: 1 }, { fr: 1 }, { fr: 1 }] } },
        }),
        children: [
          kind === 'table'
            ? {
                id: 'row',
                kind: 'table-row',
                children: [cell(grip), cell(word)],
              }
            : { id: 'row', kind: 'row', children: [grip, word] },
        ],
      }),
    ]),
  )
  return { s, keyed }
}
const order = () =>
  p.page.evaluate<string[]>(
    `[...window.root.querySelectorAll('[data-id^="w~"]')].map(e => e.textContent)`,
  )
/** The middle of the handle of the row at `i`, as the rows are now. */
const spot = (i: number) =>
  p.page.evaluate<[number, number]>(
    `(r => [r.left + r.width / 2, r.top + r.height / 2])(window.root.querySelectorAll('[data-id^="grip~"]')[${i}].getBoundingClientRect())`,
  )
const focusGrip = (i: number) =>
  p.page.evaluate(
    `window.root.querySelectorAll('[data-id^="grip~"]')[${i}].focus()`,
  )
const focused = () =>
  p.page.evaluate(`window.root.activeElement?.nextElementSibling?.textContent`)
const press = async (
  key:
    'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight' | 'Escape' | 'Enter',
) => {
  await p.page.key(key, true)
  await p.page.key(key, false)
}
const move = (row: string, near: object) => ({
  kind: 'move',
  node: 'grip',
  action: 'order',
  row,
  ...near,
})

test('the arrow keys move a row, its handle keeps the focus, and its place is said', async () => {
  const { s } = movable()
  await p.load()
  await p.mount()
  await p.send(s.snapshot())
  await focusGrip(1)
  await press('ArrowDown')
  assert.deepEqual(await order(), ['a', 'c', '<b>', '__proto__', 'e'])
  assert.equal(await focused(), '<b>')
  assert.equal(
    await p.page.evaluate(
      `window.root.querySelector('[role=status]').textContent`,
    ),
    'Move 3/5',
  )
  await press('ArrowUp')
  await press('ArrowUp')
  await press('ArrowUp')
  assert.deepEqual(await order(), ['<b>', 'a', 'c', '__proto__', 'e'])
  assert.equal(await focused(), '<b>')
  assert.deepEqual(await told(), [
    move('<b>', { after: 'c', before: '__proto__' }),
    move('<b>', { after: 'a', before: 'c' }),
    move('<b>', { before: 'a' }),
  ])
})

test('in a surface read right to left the left arrow moves a row on', async () => {
  const s = movable('grid').s
  ok(s.apply([{ op: 'setProps', id: 'homeroot', props: {} }]))
  await p.load()
  await p.mount()
  const full = s.snapshot()
  full.css += '.s-site{direction:rtl}'
  await p.send(full)
  await focusGrip(0)
  await press('ArrowLeft')
  assert.deepEqual((await order()).slice(0, 2), ['<b>', 'a'])
  const [x0] = await spot(0)
  const [x1, y1] = await spot(1)
  assert.ok(x1 < x0, 'the second is to the left of the first')
  // and by the mouse, back to the right
  await p.page.pointer(x1, y1, 'down')
  await p.page.pointer((x0 + x1) / 2, y1)
  await p.page.pointer(x0 + 40, y1)
  await p.page.pointer(x0 + 40, y1, 'up')
  assert.deepEqual((await order()).slice(0, 2), ['a', '<b>'])
})

for (const kind of ['list', 'grid', 'table'] as const)
  test(`the mouse drags a row of a ${kind} by its handle, and only its new place is told`, async () => {
    const { s } = movable(kind)
    await p.load()
    await p.mount()
    await p.send(s.snapshot())
    const [x, y] = await spot(0)
    const [, , to] = [await spot(1), 0, await spot(2)]
    await p.page.pointer(x, y, 'down')
    for (let i = 1; i <= 8; i++)
      await p.page.pointer(
        x + ((to[0] - x) * i) / 8,
        y + ((to[1] - y + 4) * i) / 8,
      )
    await p.page.pointer(to[0] + (kind === 'grid' ? 4 : 0), to[1] + 4, 'up')
    assert.deepEqual(await order(), ['<b>', 'c', 'a', '__proto__', 'e'])
    await wait(20)
    assert.deepEqual(await told(), [
      move('a', { after: 'c', before: '__proto__' }),
    ])
    assert.equal(
      await p.page.evaluate(
        `window.root.querySelectorAll('[aria-pressed=true]').length`,
      ),
      0,
      'the click that ends a drag picks nothing up',
    )
    // Escape while it is held puts it back
    const [x2, y2] = await spot(2)
    const [x3, y3] = await spot(0)
    await p.page.pointer(x2, y2, 'down')
    for (let i = 1; i <= 8; i++)
      await p.page.pointer(
        x2 + ((x3 - x2) * i) / 8,
        y2 + ((y3 - y2 - 4) * i) / 8,
      )
    assert.notDeepEqual(await order(), ['<b>', 'c', 'a', '__proto__', 'e'])
    await press('Escape')
    await p.page.pointer(x3, y3, 'up')
    assert.deepEqual(await order(), ['<b>', 'c', 'a', '__proto__', 'e'])
    assert.deepEqual(await told(), [])
  })

test('two presses move a row without a drag, and Escape lets go of it', async () => {
  const { s } = movable()
  await p.load()
  await p.mount()
  await p.send(s.snapshot())
  const pressed = () =>
    p.page.evaluate(
      `window.root.querySelector('[aria-pressed=true]')?.nextElementSibling.textContent`,
    )
  await focusGrip(3)
  await press('Enter')
  assert.equal(await pressed(), '__proto__')
  await press('Escape')
  assert.equal(await pressed(), undefined)
  const [x, y] = await spot(3)
  await p.page.pointer(x, y, true)
  assert.equal(await pressed(), '__proto__')
  const [x0, y0] = await spot(0)
  await wait(20)
  await p.page.pointer(x0, y0, true)
  assert.equal(await pressed(), undefined)
  assert.deepEqual(await order(), ['__proto__', 'a', '<b>', 'c', 'e'])
  assert.deepEqual(await told(), [move('__proto__', { before: 'a' })])
})

test('a row stays where the person put it until the rows change, the handle is reset or a full state comes', async () => {
  const { s, keyed } = movable()
  await p.load()
  await p.mount()
  await p.send(s.snapshot())
  const down = async () => {
    await focusGrip(0)
    await press('ArrowDown')
  }
  await down()
  const now = ['<b>', 'a', 'c', '__proto__', 'e']
  await p.send(ok(s.apply([add(button('other'))])).patch)
  assert.deepEqual(await order(), now)
  await p.send(ok(s.apply([{ op: 'reset', id: 'grip', row: 'a' }])).patch)
  assert.deepEqual(await order(), KEYS)
  await down()
  await p.send(s.snapshot())
  assert.deepEqual(await order(), KEYS)
  await down()
  // the product keeps the order the event said
  await p.send(ok(s.setData(keyed(now))).patch)
  assert.deepEqual(await order(), now)
  await down()
  await p.send(ok(s.setData(keyed(['e', 'a']))).patch)
  assert.deepEqual(await order(), ['e', 'a'])
  assert.equal((await told()).length, 4)
})

test('what waits is told of the state it was typed in, also when a patch takes the field away', async () => {
  const s = make()
  await p.load()
  await p.mount()
  ok(s.apply([add(field('q'))]))
  await p.send(s.snapshot())
  await type('q', 'a')
  // a patch that has nothing to do with it does not make it newer than it is
  await p.send(ok(s.apply([add(button('b'))])).patch)
  assert.deepEqual(await told(), [], 'it still rests')
  await wait(450)
  const state = async () => {
    const e = await p.events(true)
    await p.page.evaluate('window.events.length = 0')
    return e.map(x => [
      'value' in x && x.value,
      'node' in x && x.node,
      x.v,
      x.revision,
    ])
  }
  assert.deepEqual(await state(), [['a', 'q', 2, 1]])
  await type('q', 'b')
  await p.send(ok(s.apply([{ op: 'remove', id: 'q' }])).patch)
  assert.deepEqual(await state(), [['ab', 'q', 3, 2]])
  await wait(450)
  assert.deepEqual(await state(), [])
})

test('a quick second move stays when the answer to the first comes, and so does a row in the hand', async () => {
  const { s, keyed } = movable()
  await p.load()
  await p.mount()
  await p.send(s.snapshot())
  const answer = async (...rows: string[]) =>
    p.send(ok(s.setData(keyed(rows))).patch)
  await focusGrip(0)
  await press('ArrowDown')
  await press('ArrowDown')
  await answer('<b>', 'a', 'c', '__proto__', 'e')
  assert.deepEqual(await order(), ['<b>', 'c', 'a', '__proto__', 'e'])
  await press('ArrowDown')
  // the server does the next, and puts in a row of its own
  await answer('new', '<b>', 'c', 'a', '__proto__', 'e')
  assert.deepEqual(await order(), ['new', '<b>', 'c', '__proto__', 'a', 'e'])
  await answer('new', '<b>', 'c', '__proto__', 'a', 'e')
  assert.deepEqual(await order(), ['new', '<b>', 'c', '__proto__', 'a', 'e'])
  assert.equal(await focused(), 'a')
  assert.deepEqual(await told(), [
    move('a', { after: '<b>', before: 'c' }),
    move('a', { after: 'c', before: '__proto__' }),
    move('a', { after: '__proto__', before: 'e' }),
  ])
  // an order that is none of these is the server's word
  await press('ArrowUp')
  await answer('e', 'a', 'c', '<b>')
  assert.deepEqual(await order(), ['e', 'a', 'c', '<b>'])
  await told()

  const [x, y] = await spot(0)
  const [, to] = await spot(2)
  await p.page.pointer(x, y, 'down')
  for (let i = 1; i <= 8; i++)
    await p.page.pointer(x, y + ((to - y + 4) * i) / 8)
  assert.deepEqual(await order(), ['a', 'c', 'e', '<b>'])
  await answer('new', 'e', 'a', 'c', '<b>')
  assert.deepEqual(await order(), ['new', 'a', 'c', 'e', '<b>'])
  await p.page.pointer(...(await spot(3)), 'up')
  assert.deepEqual(await told(), [move('e', { after: 'c', before: '<b>' })])
  // and back to where the server has it, when it is let go of
  const [x3, y3] = await spot(3)
  const [, y1] = await spot(1)
  await p.page.pointer(x3, y3, 'down')
  for (let i = 1; i <= 8; i++)
    await p.page.pointer(x3, y3 + ((y1 - y3 - 4) * i) / 8)
  await answer('a', 'c', 'e', '<b>')
  await press('Escape')
  await p.page.pointer(x3, y1, 'up')
  assert.deepEqual(await order(), ['a', 'c', 'e', '<b>'])
})

test('a row in the hand, or picked up, is let go of when another surface takes the place of its own', async () => {
  const { s } = movable()
  const other = (surface: string) => ({ ...s.snapshot(), surface })
  await p.load()
  await p.mount()
  await p.send(s.snapshot())
  const was = await order()
  const [x, y] = await spot(0)
  const [, to] = await spot(2)
  await p.page.pointer(x, y, 'down')
  for (let i = 1; i <= 8; i++)
    await p.page.pointer(x, y + ((to - y + 4) * i) / 8)
  assert.notDeepEqual(await order(), was)
  await p.send(other('bob'))
  assert.deepEqual(await order(), was)
  await p.page.pointer(x, to + 4, 'up')
  assert.deepEqual(await told(), [])

  const grips = `[...window.root.querySelectorAll('button[data-move]')]`
  await p.page.evaluate(`${grips}[0].click()`)
  await p.send(other('carol'))
  assert.equal(
    await p.page.evaluate(
      `${grips}.filter(b => b.getAttribute('aria-pressed') === 'true').length`,
    ),
    0,
  )
  await p.page.evaluate(`${grips}[2].click()`)
  assert.deepEqual(await order(), was)
  assert.deepEqual(await told(), [])
})

test('each event has an id of its own, also over two mounts', async () => {
  const s = make()
  ok(s.apply([add(button('go'))]))
  await p.load()
  const ids: string[] = []
  for (let i = 0; i < 2; i++) {
    await p.mount()
    await p.send(s.snapshot())
    await click('[data-id=go]')
    await click('[data-id=go]')
  }
  ids.push(...(await p.page.evaluate<string[]>('window.events.map(e => e.id)')))
  assert.equal(new Set(ids).size, 4)
  for (const id of ids) assert.match(id, /^[a-z0-9-]{8,64}$/)
})

test('the first state of another surface with a reset leaves nothing that was typed in the one before', async () => {
  await p.load()
  await p.mount()
  const one = make({ id: 'one' })
  const two = make({ id: 'two' })
  for (const s of [one, two]) ok(s.apply([add(field('q'))]))
  await p.send(one.snapshot())
  await type('q', 'mine')
  await wait(350)
  const value = () =>
    p.page.evaluate(`window.root.querySelector('[data-id=q] input').value`)
  assert.equal(await value(), 'mine')
  const full = two.snapshot()
  await p.send({ ...full, reset: { q: full.v } })
  assert.equal(await value(), '')
})

test('a drag the browser takes over (a scroll, a call) puts the row back and tells nothing', async () => {
  const { s } = movable()
  await p.load()
  await p.mount()
  await p.send(s.snapshot())
  const [x, y] = await spot(0)
  const [, to] = await spot(2)
  await p.page.pointer(x, y, 'down')
  for (let i = 1; i <= 8; i++)
    await p.page.pointer(x, y + ((to - y + 4) * i) / 8)
  assert.notDeepEqual(await order(), KEYS)
  await p.page.evaluate(
    `window.root.querySelector('[data-id^="grip~"]').dispatchEvent(new PointerEvent('pointercancel', { bubbles: true }))`,
  )
  assert.deepEqual(await order(), KEYS)
  await p.page.pointer(x, to + 4, 'up')
  assert.deepEqual(await order(), KEYS)
  assert.deepEqual(await told(), [])
})

test('what waits is told before another surface is drawn, as typed on the one it was typed on, and never after', async () => {
  const one = make({ id: 'one' })
  const two = make({ id: 'two' })
  ok(one.apply([add(field('q'))]))
  ok(two.apply([add(field('q', { value: 'of two' }))]))
  await p.load()
  await p.mount()
  await p.send(one.snapshot())
  await type('q', 'secret')
  const full = two.snapshot()
  await p.send({ ...full, reset: { q: full.v } })
  const got = async () =>
    (await p.events(true)).map(e => [e.surface, 'value' in e && e.value])
  assert.deepEqual(await got(), [['one', 'secret']])
  await wait(450)
  assert.deepEqual(await got(), [['one', 'secret']])
  assert.equal(
    await p.page.evaluate(`window.root.querySelector('input').value`),
    'of two',
  )
})

test('a handle that is disabled moves no row: not one picked up before, nor one under the pointer', async () => {
  const { s, keyed } = movable()
  await p.load()
  await p.mount()
  await p.send(s.snapshot())
  const disabled = (value: boolean | null) =>
    ok(s.apply([{ op: 'setProps', id: 'grip', props: { disabled: value } }]))
      .patch
  await focusGrip(0)
  await press('Enter')
  await p.send(disabled(true))
  await p.send(disabled(null))
  // enabled again: the row is still in the hand
  await focusGrip(1)
  await press('Enter')
  assert.deepEqual(await told(), [move('a', { after: '<b>', before: 'c' })])
  await p.send(ok(s.setData(keyed(KEYS))).patch)

  const [x, y] = await spot(0)
  const [, to] = await spot(2)
  const drag = async () => {
    for (let i = 1; i <= 8; i++)
      await p.page.pointer(x, y + ((to - y + 4) * i) / 8)
    await p.page.pointer(x, to + 4, 'up')
    await wait(20)
  }
  // disabled from the start, then while it is dragged
  await p.send(s.snapshot())
  const was = await order()
  await p.send(disabled(true))
  await p.page.pointer(x, y, 'down')
  await drag()
  assert.deepEqual(await told(), [])
  assert.deepEqual(await order(), was)
  await p.send(disabled(null))
  await p.page.pointer(x, y, 'down')
  await p.send(disabled(true))
  await drag()
  assert.deepEqual(await told(), [])
  assert.deepEqual(await order(), was)
  // one row's alone: the picked row is locked by a patch, then another handle is pressed
  await p.send(disabled(null))
  await focusGrip(0)
  await press('Enter')
  await p.page.evaluate(
    `window.root.querySelectorAll('[data-id^="grip~"]')[0].disabled = true`,
  )
  await focusGrip(1)
  await press('Enter')
  assert.deepEqual(await told(), [])
  assert.deepEqual(await order(), was)
})

test('a replay of an older patch that changes nothing does not take the revision back', async () => {
  const s = make()
  ok(s.apply([add(button('go'))]))
  await p.load()
  await p.mount()
  await p.send(s.snapshot())
  // each changes the document and not what is drawn
  const same = () =>
    ok(s.apply([{ op: 'setProps', id: 'go', props: { label: 'go' } }])).patch
  const [one, two] = [same(), same()]
  assert.deepEqual([one.from, two.from, two.v], [one.v, one.v, one.v])
  await p.send(one)
  await p.send(two)
  await p.send(one)
  await click('[data-id=go]')
  assert.equal((await p.events(true)).at(-1)!.revision, two.revision)
})

test('a newer state says its own revision, also a lower one', async () => {
  const s = make()
  ok(s.apply([add(button('go'))]))
  await p.load()
  await p.mount()
  const full = s.snapshot()
  await p.send({ ...full, revision: 9 })
  await p.send({ ...full, v: full.v + 3, revision: 1 })
  await click('[data-id=go]')
  assert.equal((await p.events(true)).at(-1)!.revision, 1)
})

test('a patch of the surface before, drawn at once as its last text is told, leaves nothing in the next one', async () => {
  const words = (id: string, color: string) =>
    add({
      id,
      kind: 'text',
      props: { runs: [{ text: id }] },
      style: { base: { color, opacity: 0.9 } },
    })
  const one = make({ id: 'one' })
  const two = make({ id: 'two' })
  ok(one.apply([add(field('q')), words('o', '#aa0000')]))
  ok(two.apply([words('t1', '#112233'), words('t2', '#445566')]))
  const start = one.snapshot()
  const answer = ok(
    one.apply([
      { op: 'setStyle', id: 'o', layer: 'base', decl: { color: '#ff0000' } },
    ] as never),
  ).patch
  await p.load()
  await p.page.evaluate(`{
    const el = document.querySelector('#host')
    window.took = []
    window.answer = undefined
    views.host = mountSurface(el, { onAction: e => {
      const a = answer; answer = undefined
      if (a) took.push([e.surface, e.value, views.host.patch(a)])
    } })
    window.root = el.shadowRoot
  }`)
  await p.send(start)
  await p.page.evaluate(`{ answer = ${JSON.stringify(answer)} }`)
  await type('q', 'last')
  await p.send(two.snapshot())
  assert.deepEqual(await p.page.evaluate('took'), [['one', 'last', true]])
  assert.deepEqual(
    await p.page.evaluate(
      `['t1', 't2'].map(i => getComputedStyle(window.root.querySelector('[data-id=' + i + ']')).color)`,
    ),
    ['rgb(17, 34, 51)', 'rgb(68, 85, 102)'],
  )
})
