// CUJ 9a: the row being typed in keeps its text, caret and focus through every arrangement that keeps it.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { n, surfaceDoc } from '../../core/__tests__/surfaceKit.ts'
import { make, rows } from '../__tests__/kit.ts'
import { openProduct, type Product } from './fixtures/page.ts'

let p: Product
before(async () => {
  p = await openProduct()
})
after(async () => {
  await p?.close()
})

const doc = () =>
  surfaceDoc(
    n('l', 'list', {
      repeat: { source: 'tasks' },
      children: [
        n('row', 'column', {
          children: [
            n('t', 'text', {
              props: {
                runs: [{ text: '', bind: { from: 'item', field: 'title' } }],
              },
            }),
            n('rf', 'form', {
              children: [
                n('f', 'field', {
                  props: { name: 'name', label: 'Note', key: 'note' },
                }),
                n('b', 'button', {
                  props: { label: 'Done' },
                  action: { name: 'done', description: 'Mark done' },
                }),
              ],
            }),
          ],
        }),
      ],
    }),
  )

type Row = [id: string, title: string]
const A: Row = ['a', 'A']
const B: Row = ['b', 'B']
const C: Row = ['c', 'C']
const X: Row = ['x', 'X']
/** Every non-empty ordered selection of the pool. */
const arrange = (pool: Row[]): Row[][] =>
  pool.flatMap((r, i) => [
    [r],
    ...arrange(pool.filter((_, j) => j !== i)).map(t => [r, ...t]),
  ])

test('CUJ 9a: text, caret and focus stay on B for every arrangement that keeps it', async () => {
  const all = arrange([A, B, C, X]).filter(r => r.some(x => x[0] === 'b'))
  assert.equal(all.length, 49)
  const input = `window.root.querySelector('[data-id="f~k62"] input')`
  const failures: string[] = []
  await p.load()
  for (const arrangement of all) {
    const name = arrangement.map(r => r[1]).join('')
    const s = make({ look: undefined, document: doc(), data: rows(A, B, C) })
    await p.mount()
    await p.send(s.snapshot())
    await p.page.evaluate(`{
      const i = ${input}
      window.blurs = 0
      i.addEventListener('blur', () => window.blurs++)
      i.focus()
      i.value = 'typed for B'
      i.setSelectionRange(3, 3)
    }`)
    const r = s.setData(rows(...arrangement))
    assert.ok(r.ok, name)
    await p.send(r.patch)
    const seen = await p.page.evaluate<unknown[]>(`(() => {
      const i = ${input}
      return [[...window.root.querySelectorAll('[data-id^="t~"]')].map(e => e.textContent).join(''),
        i?.value, i !== null && window.root.activeElement === i, i?.selectionStart, window.blurs]
    })()`)
    const want = [name, 'typed for B', true, 3, 0]
    if (JSON.stringify(seen) !== JSON.stringify(want)) failures.push(name)
    await p.page.evaluate(
      `window.root.querySelector('[data-id="b~k62"]').click()`,
    )
    const last = JSON.stringify((await p.events()).at(-1))
    const press = {
      host: 'host',
      kind: 'press',
      node: 'b',
      row: 'b',
      action: 'done',
    }
    if (last !== JSON.stringify(press)) failures.push(`${name}: press`)
  }
  assert.deepEqual(failures, [])
})

test('a row that a change of data dresses anew keeps its element, so the focus stays on its button', async () => {
  const full = (on: boolean) => ({
    rows: { tasks: [{ id: 'a', title: on ? 'A' : 'B' }] },
  })
  const s = make({
    look: undefined,
    document: surfaceDoc(
      n('l', 'list', {
        repeat: { source: 'tasks' },
        children: [
          n('row', 'column', {
            style: {
              when: [
                { state: 'item.title', is: 'A', decl: { opacity: 0.5 } },
                { state: 'item.title', is: 'B', decl: { opacity: 0.25 } },
              ],
            },
            children: [
              n('b', 'button', {
                props: { label: 'Done' },
                action: { name: 'done', description: 'Mark done' },
              }),
            ],
          }),
        ],
      }),
    ),
    data: full(true),
  })
  await p.load()
  await p.mount()
  await p.send(s.snapshot())
  const seen = () =>
    p.page.evaluate<unknown[]>(`(() => {
      const b = window.root.querySelector('[data-id="b~k61"]'), r = window.root.querySelector('[data-id="row~k61"]')
      return [getComputedStyle(r).opacity, r === window.row, window.root.activeElement === b]
    })()`)
  await p.page.evaluate(`{
    window.row = window.root.querySelector('[data-id="row~k61"]')
    window.root.querySelector('[data-id="b~k61"]').focus()
  }`)
  assert.deepEqual(await seen(), ['0.5', true, true])
  const r = s.setData(full(false))
  assert.ok(r.ok)
  assert.equal(r.patch.css, undefined)
  await p.send(r.patch)
  assert.deepEqual(await seen(), ['0.25', true, true])
})

test('a required question that its row hides does not hold the form back, and does once a change of data shows it', async () => {
  const hide = (is: string, hidden: boolean) => ({
    when: [{ state: 'item.title', is, decl: { hidden } }],
  })
  const ask = (id: string, more: object = {}) =>
    n(id, 'field', {
      props: { name: 'subject', label: id, key: id, required: true },
      ...more,
    })
  const s = make({
    look: undefined,
    document: surfaceDoc(
      n('l', 'list', {
        repeat: { source: 'tasks' },
        children: [
          n('row', 'column', {
            children: [
              n('fm', 'form', {
                action: { name: 'save', description: 'Save the row' },
                children: [
                  // hidden itself, in a hidden block, and shown by a row only
                  ask('own', { style: hide('A', true) }),
                  n('box', 'column', {
                    style: hide('A', true),
                    children: [ask('deep')],
                  }),
                  ask('off', {
                    style: { base: { hidden: true }, ...hide('B', false) },
                  }),
                  n('b', 'button', { props: { label: 'Send' } }),
                ],
              }),
            ],
          }),
        ],
      }),
    ),
    data: rows(A, B),
  })
  await p.load()
  await p.mount()
  await p.send(s.snapshot())
  const send = async (row: string) => {
    const before = (await p.events()).length
    await p.page.evaluate(
      `window.root.querySelector('[data-id="b~k6${row}"]').click()`,
    )
    return (await p.events()).slice(before)
  }
  const sent = (row: string, input: object) => [
    { host: 'host', kind: 'submit', node: 'fm', row, action: 'save', input },
  ]
  assert.deepEqual(await send('1'), sent('a', {}))
  assert.deepEqual(await send('2'), [])
  // the rows change places in what they say, so what was hidden is asked and the other way round
  const r = s.setData(rows(['a', 'B'], ['b', 'A']))
  assert.ok(r.ok)
  await p.send(r.patch)
  assert.deepEqual(await send('1'), [])
  assert.deepEqual(await send('2'), sent('b', {}))
})
