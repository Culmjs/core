// A surface writes the base rules of what it draws: with every rule of a page in their place, nothing is drawn another way.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { compileSurface } from '@culmjs/core'
import { baseGroups, baseParts } from '../../core/src/compile/baseGroups.ts'
import { forLayout } from '../../core/src/compile/surfaceCss.ts'
import { BASE_CSS, surfaceBaseCss } from '../../core/src/style/baseCss.ts'
import { everything, fullState, make } from '../__tests__/kit.ts'
import { openProduct, type Product } from './fixtures/page.ts'

let p: Product
before(async () => {
  p = await openProduct()
})
after(async () => {
  await p?.close()
})

/** Every computed value of every element and its two generated boxes. */
const computed = () =>
  p.page.evaluate<Record<string, string>>(`(() => {
  const out = {}
  const all = [...window.root.querySelectorAll('*')].filter(e => e.role !== 'status')
  all.forEach((e, i) => {
    for (const box of [null, '::before', '::after']) {
      const c = getComputedStyle(e, box)
      if (box && c.content === 'none') continue
      out[i + ' ' + e.localName + (box ?? '') + ' ' + (e.getAttribute('data-id') ?? '')] =
        [...c].filter(k => k !== '--s-label' && !k.startsWith('--s-label-')).map(k => k + ':' + c.getPropertyValue(k)).join(';')
    }
  })
  return out
})()`)

test('everything a surface draws looks as it does with every base rule of a page', async () => {
  const { doc, options } = everything()
  const made = compileSurface(doc, options)
  assert.ok(made.ok, JSON.stringify(made))
  const { layout } = options.profile
  const own = forLayout(
    surfaceBaseCss(baseGroups(made.tree), baseParts(made.tree)),
    layout,
  )
  const page = forLayout(BASE_CSS, layout).replace(
    'min-height:100vh;min-height:100dvh;position',
    'min-height:0;position',
  )
  assert.ok(made.css.includes(own))
  assert.ok(own.length < page.length - 500)
  const state = fullState(made)
  await p.load()
  await p.mount()
  await p.send(state)
  const small = await computed()
  assert.ok(Object.keys(small).length > 200)
  await p.load()
  await p.mount()
  await p.send({ ...state, css: state.css.replace(own, () => page) })
  const whole = await computed()
  for (const k of new Set([...Object.keys(small), ...Object.keys(whole)]))
    assert.equal(small[k], whole[k], k)
})

test("a column's align places its children, as it does on a page", async () => {
  const s = make()
  for (const align of ['start', 'center', 'end'])
    assert.ok(
      s.apply([
        {
          op: 'add',
          parent: 'homeroot',
          index: 0,
          node: {
            id: align,
            kind: 'column',
            style: { base: { align } },
            children: [
              {
                id: `${align}t`,
                kind: 'text',
                props: { runs: [{ text: 'Short' }] },
              },
              { id: `${align}b`, kind: 'button', props: { label: 'Go' } },
            ],
          },
        } as never,
      ]).ok,
    )
  await p.load()
  await p.mount()
  await p.send(s.snapshot())
  const gaps = await p.page.evaluate<Record<string, [number, number]>>(`(() => {
    const at = id => window.root.querySelector('[data-id=' + id + ']').getBoundingClientRect()
    const out = {}
    for (const a of ['start', 'center', 'end'])
      for (const c of ['t', 'b']) {
        const box = at(a), child = at(a + c)
        out[a + c] = [Math.round(child.left - box.left), Math.round(box.right - child.right)]
      }
    return out
  })()`)
  for (const c of ['t', 'b']) {
    assert.equal(gaps[`start${c}`]![0], 0)
    assert.ok(gaps[`start${c}`]![1] > 50, JSON.stringify(gaps))
    assert.ok(
      Math.abs(gaps[`center${c}`]![0] - gaps[`center${c}`]![1]) <= 1,
      JSON.stringify(gaps),
    )
    assert.equal(gaps[`end${c}`]![1], 0)
    assert.ok(gaps[`end${c}`]![0] > 50, JSON.stringify(gaps))
  }
})
