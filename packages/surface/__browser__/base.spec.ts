// A surface writes the base rules of what it draws: with every rule of a page in their place, nothing is drawn another way.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { compileSurface } from '@culmjs/core'
import { baseGroups, baseParts } from '../../core/src/compile/baseGroups.ts'
import { forLayout } from '../../core/src/compile/surfaceCss.ts'
import { BASE_CSS, surfaceBaseCss } from '../../core/src/style/baseCss.ts'
import { everything, fullState } from '../__tests__/kit.ts'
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
  await p.send({ ...state, css: state.css!.replace(own, () => page) })
  const whole = await computed()
  for (const k of new Set([...Object.keys(small), ...Object.keys(whole)]))
    assert.equal(small[k], whole[k], k)
})
