// The controls of a form on a surface: what each one reports, and what a patch does to what the person chose or sent.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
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
const options = (...v: string[]) =>
  v.map(value => ({ value, label: value.toUpperCase() }))
const field = (key: string, props: object) => ({
  id: key,
  kind: 'field',
  props: { label: key, key, ...props },
})
const shown = async (...fields: object[]): Promise<Surface> => {
  const s = make()
  ok(
    s.apply([
      {
        op: 'add',
        tree: home,
        parent: 'homeroot',
        index: 0,
        node: {
          id: 'f',
          kind: 'form',
          action: { name: 'save', description: 'Save' },
          children: [
            ...fields,
            { id: 'go', kind: 'button', props: { label: 'Go' } },
          ],
        },
      },
    ] as never),
  )
  await p.load()
  await p.mount()
  await p.send(s.snapshot())
  return s
}
const run = (js: string) =>
  p.page.evaluate(
    `{ const at = (id, q = ':is(input,select,textarea)') => window.root.querySelector('[data-id="' + id + '"] ' + q); ${js} }`,
  )
const read = <T>(js: string) =>
  p.page.evaluate<T>(
    `(() => { const at = (id, q = ':is(input,select,textarea)') => window.root.querySelector('[data-id="' + id + '"] ' + q); return ${js} })()`,
  )
const submit = async () => {
  await run(`window.root.querySelector('[data-id=go]').click()`)
  const e = (await p.events()).at(-1)
  return e?.kind === 'submit' ? e.input : undefined
}
/** As a person types: the value, then the event. */
const type = (id: string, v: string) =>
  run(
    `at('${id}').value = ${JSON.stringify(v)}; at('${id}').dispatchEvent(new Event('input', { bubbles: true }))`,
  )
const set = async (s: Surface, id: string, props: object) =>
  p.send(
    ok(s.apply([{ op: 'setProps', tree: home, id, props } as never])).patch,
  )

test('a checkbox and a switch report true or false, a select and a radio their value, a range and a decimal a number', async () => {
  await shown(
    field('eggs', { input: 'checkbox' }),
    field('milk', { input: 'checkbox', checked: true }),
    field('late', { input: 'switch' }),
    field('size', { input: 'select', options: options('s', 'm') }),
    field('room', { input: 'radio', options: options('a', 'b'), value: 'a' }),
    field('none', { input: 'radio', options: options('a', 'b') }),
    field('hours', { input: 'range', min: 8, max: 16, step: 4, value: 12 }),
    field('pay', { input: 'number', value: '12.6' }),
  )
  await run(
    `at('late').click(); at('size').value = 'm'; at('room', '[value=b]').click(); at('pay').value = '14.25'`,
  )
  assert.deepEqual(await submit(), {
    eggs: false,
    milk: true,
    late: true,
    size: 'm',
    room: 'b',
    hours: 12,
    pay: 14.25,
  })
  // the two radios of a group exclude each other
  assert.equal(await read(`at('room', '[value=a]').checked`), false)
  await run(`at('pay').value = '12'`)
  assert.equal((await submit())?.pay, 12)
})

test('a number with bounds of its own keeps them, and nothing is sent while it breaks one', async () => {
  await shown(field('n', { input: 'number', min: 1, max: 9, step: 2 }))
  await run(`at('n').value = '4'`)
  assert.equal(await submit(), undefined)
  await run(`at('n').value = '5'`)
  assert.deepEqual(await submit(), { n: 5 })
})

test('once a field is sent, a new starting value replaces it; text typed since is kept', async () => {
  const s = await shown(
    field('item', { input: 'text' }),
    field('done', { input: 'checkbox' }),
    field('room', { input: 'radio', options: options('a', 'b') }),
    field('size', { input: 'select', options: options('s', 'm') }),
  )
  await type('item', 'milk')
  await set(s, 'item', { value: 'x' })
  assert.equal(await read(`at('item').value`), 'milk', 'typed, not sent')
  await run(
    `at('done').click(); at('room', '[value=b]').click(); at('size').value = 'm'; at('size').dispatchEvent(new Event('input', { bubbles: true }))`,
  )
  await submit()
  await run(`at('item').focus()`)
  await set(s, 'item', { value: '' })
  await set(s, 'done', { checked: true })
  await set(s, 'done', { checked: false })
  await set(s, 'room', { value: 'a' })
  await set(s, 'size', { value: 's' })
  assert.deepEqual(
    await read(
      `[at('item').value, at('done').checked, at('room', '[value=a]').checked, at('size').value, window.root.activeElement === at('item')]`,
    ),
    ['', false, true, 's', true],
  )
  // and again: the mount's own change does not count as the person's
  await set(s, 'item', { value: 'tea' })
  assert.equal(await read(`at('item').value`), 'tea')
  await submit()
  await type('item', 'next')
  await set(s, 'item', { value: '' })
  assert.equal(await read(`at('item').value`), 'next')
})

test('a patch that writes the choices again keeps the choice the person made, while it is still there', async () => {
  const s = await shown(
    field('size', { input: 'select', options: options('a', 'b') }),
    field('room', { input: 'radio', options: options('a', 'b') }),
  )
  await run(
    `at('size').value = 'b'; at('size').dispatchEvent(new Event('input', { bubbles: true })); at('room', '[value=b]').click()`,
  )
  for (const id of ['size', 'room'])
    await set(s, id, { options: options('x', 'a', 'b') })
  assert.deepEqual(await submit(), { size: 'b', room: 'b' })
  for (const id of ['size', 'room'])
    await set(s, id, { options: options('x', 'a') })
  // gone: nothing stands in for it
  assert.deepEqual(await submit(), { size: '' })
})

test('one patch empties a sent field by drawing it under another id, with the same key', async () => {
  const s = await shown(field('item', { input: 'text' }))
  await type('item', 'milk')
  assert.deepEqual(await submit(), { item: 'milk' })
  await p.send(
    ok(
      s.apply([
        { op: 'remove', tree: home, id: 'item' },
        {
          op: 'add',
          tree: home,
          parent: 'f',
          index: 0,
          node: { ...field('item', { input: 'text' }), id: 'item2' },
        },
      ] as never),
    ).patch,
  )
  assert.deepEqual(await submit(), { item: '' })
})

test('one patch empties a sent field that started with no value, each time it is sent', async () => {
  const s = await shown(field('item', { input: 'text' }))
  for (const value of ['', null, '']) {
    await type('item', 'milk')
    await run(`at('item').focus()`)
    assert.deepEqual(await submit(), { item: 'milk' })
    await set(s, 'item', { value })
    assert.deepEqual(
      await read(
        `[at('item').value, window.root.activeElement === at('item')]`,
      ),
      ['', true],
    )
  }
})

test('a sent number, date or time is emptied the same way', async () => {
  for (const [input, v] of [
    ['number', '5'],
    ['date', '2027-05-14'],
    ['time', '09:05'],
  ] as const) {
    const s = await shown(field('item', { input }))
    for (const value of ['', null, '']) {
      await type('item', v)
      assert.deepEqual(await submit(), { item: input === 'number' ? 5 : v })
      await set(s, 'item', { value })
      assert.equal(await read(`at('item').value`), '', input)
    }
  }
})

// Safari's engine holds a form for a date that a script emptied once, and says nothing
test('a date that the server empties lets the form go: typed and sent, only typed, never touched', async () => {
  for (const how of ['sent', 'typed', 'untouched']) {
    const s = await shown(
      field('item', { input: 'date', value: '2027-05-14' }),
      field('note', { input: 'text' }),
    )
    if (how !== 'untouched') await type('item', '2027-06-01')
    if (how === 'sent')
      assert.deepEqual(await submit(), { item: '2027-06-01', note: '' })
    await set(s, 'item', { value: null })
    if (how === 'typed')
      await p.send(ok(s.apply([{ op: 'reset', id: 'item' }])).patch)
    assert.equal(await read(`at('item').value`), '', how)
    // nor does it draw it as wrong
    assert.equal(await read(`at('item').matches(':invalid')`), false, how)
    const before = (await p.events()).length
    assert.deepEqual(await submit(), { item: '', note: '' }, how)
    assert.equal((await p.events()).length, before + 1, how)
  }
})

test('text typed after the submit is never replaced, and its focus and caret stay', async () => {
  const s = await shown(field('item', { input: 'text' }))
  await type('item', 'milk')
  await submit()
  await type('item', 'next one')
  await run(`at('item').focus(); at('item').setSelectionRange(2, 4)`)
  for (const value of ['', 'tea', null]) await set(s, 'item', { value })
  assert.deepEqual(
    await read(
      `[at('item').value, at('item').selectionStart, at('item').selectionEnd, window.root.activeElement === at('item')]`,
    ),
    ['next one', 2, 4, true],
  )
})

test('a range with no value starts in the middle, as on a page', async () => {
  await shown(
    field('a', { input: 'range', min: 0, max: 10 }),
    field('b', { input: 'range', min: 200, max: 400 }),
  )
  assert.deepEqual(await submit(), { a: 5, b: 300 })
})

test('a control inside a disabled fieldset is not sent', async () => {
  await shown(
    field('a', { input: 'text' }),
    field('b', { input: 'radio', options: options('x'), value: 'x' }),
  )
  await run(`window.root.querySelector('fieldset').disabled = true`)
  assert.deepEqual(await submit(), { a: '' })
})

test('a time field reports 09:05, 23:59 and empty optional values, and enforces bounds', async () => {
  await shown(
    field('start', {
      input: 'time',
      min: '09:05',
      max: '23:59',
      step: 900,
      value: '09:05',
      required: true,
    }),
    field('end', { input: 'time' }),
  )
  assert.deepEqual(await submit(), { start: '09:05', end: '' })
  await type('end', '23:59')
  assert.deepEqual(await submit(), { start: '09:05', end: '23:59' })
  // invalid 24:00 is emptied by the browser; optional field submits empty string
  await run(`at('end').value = '24:00'`)
  assert.equal(await read(`at('end').value`), '')
  assert.deepEqual(await submit(), { start: '09:05', end: '' })
  // below min blocks submit
  await run(`at('start').value = '09:00'`)
  const before = (await p.events()).length
  await run(`window.root.querySelector('[data-id=go]').click()`)
  assert.equal((await p.events()).length, before)
  // valid stepped value submits
  await run(`at('start').value = '09:20'`)
  assert.deepEqual(await submit(), { start: '09:20', end: '' })
})
