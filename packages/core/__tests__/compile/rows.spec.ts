import assert from 'node:assert/strict'
import test from 'node:test'
import type { Node, TriggerDo } from '../../src/index.ts'
import { LIVE_SCRIPT, ROWS_SCRIPT } from '../../src/scripts/scriptsMin.ts'
import { node } from '../kit.ts'
import {
  item,
  LIVE,
  LIVE_SITE,
  page,
  problems,
  said,
  trains,
} from '../rowsKit.ts'

const ROW: Partial<Node> = {
  style: {
    when: [
      { state: 'live', is: 'ready', decl: { opacity: 1 } },
      { state: 'item.status', is: 'Delayed', decl: { bg: '#ffeeee' } },
      { state: 'item.seats', is: 0, decl: { opacity: 0.5 } },
    ],
  },
}
const choose = (more: Partial<Node> = {}): Node => ({
  ...node('b', 'button'),
  props: { label: 'Choose' },
  bind: { disabled: item('full') },
  on: [{ on: 'click', do: { value: 'train', to: item('code') } }],
  ...more,
})
const live = (children: Node[], row = ROW) => [trains(children, row, LIVE)]

test('the row of a live list carries what the rows script judges for each answer, and the page loads that script before the live one', () => {
  const r = page(live([said('t', 'to'), choose()]), LIVE_SITE)
  const tpl = /<template>(.*)<\/template>/s.exec(r.html)![1]!
  const at = (k: string) =>
    [...tpl.matchAll(new RegExp(`${k}="([^"]*)"`, 'g'))].map(m =>
      m[1]!.replaceAll('&quot;', '"'),
    )
  assert.deepEqual(at('data-r'), [''])
  assert.deepEqual(at('data-r-when'), ['[0,["status","Delayed"],["seats",0]]'])
  assert.deepEqual(at('data-r-prop'), ['{"disabled":"full"}'])
  assert.deepEqual(at('data-r-set'), ['[["train","code","text"]]'])
  assert.ok(!/ data-row=/.test(tpl))
  // off until the rows script has given it its row, and the live script hears nothing of its click
  assert.match(tpl, /<button[^>]* disabled/)
  assert.ok(!tpl.includes('data-l-on'))
  const files = [...r.html.matchAll(/src="\/(_culm\/[^"]+)"/g)].map(m => m[1])
  assert.deepEqual(files, ['_culm/rows.js', '_culm/live.js'])
  // in that order: `defer` keeps it, and `async` would not
  for (const [tag] of r.html.matchAll(/<script[^>]*_culm[^>]*>/g))
    assert.match(tag, /^(?!.*\basync\b).*\bdefer\b/)
  assert.deepEqual(
    r.assets?.map(a => a.path),
    files,
  )
  assert.equal(r.stats.scriptBytes.rows, Buffer.byteLength(ROWS_SCRIPT))
  assert.equal(r.stats.scriptBytes.live, Buffer.byteLength(LIVE_SCRIPT))
})

test('a live list whose row follows nothing loads no rows script', () => {
  const r = page(live([said('t', 'to')], {}), LIVE_SITE)
  assert.ok(!/data-r|rows\.js/.test(r.html))
  assert.equal(r.stats.scriptBytes.rows, undefined)
})

test('a page changed in place cannot add the script, and the build says so', () => {
  const r = page(live([choose()]), { ...LIVE_SITE, navigation: 'swap' })
  assert.deepEqual(
    r.notices?.map(n => n.message),
    [
      'This page dresses, filters, sorts or counts rows by their data, which takes the script rows.js. A page change in place cannot add that script, so the first step to such a page loads it in full; after it, pages change in place again.',
    ],
  )
})

test('in a live row a state is still refused, with the way to act on the row, and only a click takes a value from it', () => {
  const holder: Partial<Node> = {
    state: [{ name: 'shown', values: 'on-off', initial: 'off' }],
  }
  const act = (on: unknown) =>
    problems(
      [{ ...node('c', 'column', live([choose({ on } as never)])), ...holder }],
      LIVE_SITE,
    )
  const [said] = act([{ on: 'click', do: { toggle: 'shown' } }]).filter(m =>
    m.startsWith('A live list copies its row'),
  )
  assert.ok(
    said?.endsWith(
      'To act on the row, set a site value from it: { "value": "…", "to": { "from": "item", "field": "…" } }.',
    ),
    said,
  )
  const to: TriggerDo = { value: 'train', to: item('code') }
  assert.deepEqual(act([{ on: 'hover', do: to }]), [
    'In a live list, only a click takes a value from the row: write "on": "click", or a fixed value in to.',
  ])
})
