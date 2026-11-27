import assert from 'node:assert/strict'
import test from 'node:test'
import { priceApp } from '../app-spike.ts'

test('price the joined UTF-8 inline script and each new script; the worst page adds them', () => {
  const r = priceApp({
    inline: ['a', 'é'],
    live: 'xyz',
    nav: '12',
    islands: 'q',
  })
  assert.deepEqual(
    [r.sharedJs, r.liveJs, r.navJs, r.islandsJs, r.appJs, r.worstPage],
    [4, 3, 2, 1, 6, 10],
  )
})
