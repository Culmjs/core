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
