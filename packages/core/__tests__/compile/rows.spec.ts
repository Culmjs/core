import assert from 'node:assert/strict'
import test from 'node:test'
import {
  API_VERSION,
  compilePage,
  createRegistry,
  type Node,
  type TriggerDo,
} from '../../src/index.ts'
import { LIVE_SCRIPT, ROWS_SCRIPT } from '../../src/scripts/scriptsMin.ts'
import { node, siteWith } from '../kit.ts'
import {
  details,
  item,
  LIVE,
  LIVE_SITE,
  page,
  problems,
  said,
  sheet,
  trains,
  TRAINS,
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
  // the live script runs after it, so the head names both
  assert.deepEqual(
    [...r.html.matchAll(/<link rel="preload"[^>]* href="\/([^"]+)"/g)].map(
      m => m[1],
    ),
    files,
  )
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
      'This page dresses, filters, sorts or counts rows by their data, or has a tool that does, which takes the script rows.js. A page change in place cannot add that script, so the first step to such a page loads it in full; after it, pages change in place again.',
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

test('a tool on a list button loads the rows script, which answers it, also where nothing else needs that script', () => {
  const r = createRegistry()
  r.use({
    name: 'agent',
    version: 1,
    api: [API_VERSION],
    runs: ['build', 'browser'],
    trust: 'in-page',
    toolScript: { code: 'void 0', table: 2 },
    sources: [
      { name: 'trains', key: 'code', fields: { code: 'text' }, sample: [] },
    ],
  })
  const go = (tool?: Node['tool']): Node => ({
    ...node('go', 'button'),
    props: { label: 'More' },
    on: [{ on: 'click', do: { more: 'trains' } }],
    ...(tool && { tool }),
  })
  const at = (button: Node) => {
    const doc = siteWith(
      [trains([said('t', 'code')], {}, { props: { chunk: 1 } }), button],
      { agents: { tools: true } },
    )
    const out = compilePage(doc, 'home', {
      registry: r,
      mode: 'live',
      data: { rows: { trains: [{ code: 'a' }, { code: 'b' }] } },
    })
    assert.ok(out.ok, JSON.stringify(!out.ok && out.problems))
    return out.html
  }
  const html = at(go({ name: 'more_trains', description: 'Show more.' }))
  assert.match(html, /"k":"a","a":\{"name":"more","rows":1\}/)
  assert.match(html, /rows\.js.*list-tools\.js.*agent\.js/s)
  assert.ok(!at(go()).includes('rows.js'))
})

test('a tip from a field of a live row is a mark the rows script fills, and is a reason to load it', () => {
  const tipped = (more: Partial<Node> = {}): Node => ({
    ...node('tipped', 'button'),
    props: { label: 'Paid', tip: 'Was here' },
    bind: { tip: item('to') },
    ...more,
  })
  const r = page(live([tipped()], {}), LIVE_SITE)
  const tpl = /<template>(.*)<\/template>/s.exec(r.html)![1]!
  assert.match(tpl, /data-r-tip="to"/)
  assert.doesNotMatch(tpl, / data-tip=|aria-description=/)
  assert.match(r.css + r.html, /\[data-tip\]/)
  const files = [...r.html.matchAll(/src="\/(_culm\/[^"]+)"/g)].map(m => m[1])
  assert.deepEqual(files, ['_culm/rows.js', '_culm/live.js'])
  const plain = page(live([tipped({ bind: undefined })], {}), LIVE_SITE)
  assert.doesNotMatch(plain.html, /rows\.js|data-r-tip/)
})

test('a tip from a field is written with each row, cut at 120 characters, and an empty field writes none', () => {
  const tipped = (id: string, field: string): Node => ({
    ...node(id, 'button'),
    props: { label: 'Paid', tip: 'Never' },
    bind: { tip: item(field) },
  })
  const rows = ['Ada', 'x'.repeat(200), ''].map((to, i) => ({
    code: `C${i}`,
    to,
    seats: i,
  }))
  const r = page([trains([tipped('a', 'to'), tipped('b', 'seats')])], {}, rows)
  const buttons = [...r.html.matchAll(/<button[^>]*>/g)].map(m => m[0])
  const read = (k: string) =>
    buttons.map(b => new RegExp(` ${k}="([^"]*)"`).exec(b)?.[1])
  assert.deepEqual(read('data-tip'), [
    'Ada',
    '0',
    'x'.repeat(120),
    '1',
    undefined,
    '2',
  ])
  assert.deepEqual(read('aria-description'), read('data-tip'))
  assert.doesNotMatch(r.html, /rows\.js/)
})

test('a chart in a row is named by a field, and in a live row that is refused', () => {
  const chart: Node = {
    ...node('chart', 'shape'),
    props: {
      geometry: { type: 'chart', chart: 'bar', series: [{ values: [1, 2] }] },
    },
    bind: { label: item('to') },
  }
  const r = page([trains([chart])])
  assert.deepEqual(
    [...r.html.matchAll(/role="img" aria-label="([^"]*)"/g)].map(m => m[1]),
    TRAINS.map(t => t.to),
  )
  assert.match(
    problems(live([chart]), LIVE_SITE)[0]!,
    /binds "label" to a field/,
  )
})

test('a bound tip counts as the one tip, spotlight or pattern of a block', () => {
  const both: Node = {
    ...node('b', 'box'),
    bind: { tip: item('to') },
    style: { base: { spotlight: { color: 'brand' } } } as never,
  }
  assert.match(problems([trains([both])]).join(), /it can have only one/)
})

test('a tip in a sheet is filled from the row of its button', () => {
  const r = page([
    trains([details()]),
    sheet([
      said('t', 'to', {
        props: { level: 'h2', runs: [{ text: '', bind: item('to') }] },
      }),
      { ...node('b', 'box'), bind: { tip: item('status') } },
    ]),
  ])
  assert.match(r.html, /data-r-tip="status"/)
  assert.match(r.html, /&quot;status&quot;:&quot;Delayed&quot;/)
})

test('the hover motion of a button in a live row plays only while its row has it on', () => {
  const motion = {
    trigger: 'hover' as const,
    steps: [
      {
        target: 'self' as const,
        from: { opacity: 1 },
        to: { opacity: 0.5 },
        durationMs: 200,
      },
    ],
  }
  // by its `disabled`, or because the row lacks the value it sends
  for (const bind of [{ disabled: item('full') }, undefined])
    assert.match(
      page(live([choose({ motion, bind })]), LIVE_SITE).html,
      /:not\(:disabled\):is\(:hover,:focus-visible\)/,
    )
})
