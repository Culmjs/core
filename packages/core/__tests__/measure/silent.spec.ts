import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Node, SiteDocument } from '../../src/index.ts'
import { silentLosses } from '../../src/measure/index.ts'
import { emptySite } from '../../src/document/index.ts'
import { LOOK } from '../kit.ts'

const n = (id: string, kind: string, props: object = {}, more: object = {}) =>
  ({ id, kind, name: id, slot: {}, props, ...more }) as unknown as Node
const site = (...children: Node[]): SiteDocument => {
  const doc = structuredClone(emptySite('Ada', LOOK))
  doc.pages[0]!.root.children = children
  return doc
}
const said = (node: Node, data?: { rows: object; values?: object }) =>
  silentLosses(site(node), data as never).map(p => {
    assert.equal(p.nodeId, node.id)
    return `${p.path}: ${p.message}`
  })
const words = (text: string) => ({ level: 'p', runs: [{ text }] })

test('what a page would leave out without a word is said, with the block and the way out', () => {
  const cases: [Node, RegExp][] = [
    [
      n('i', 'icon', { name: 'truck' }),
      /^props\.name: .*"truck".*lucide:truck/,
    ],
    [
      n('b', 'button', { label: 'Back', icon: 'arrow-left' }),
      /^props\.icon: .*"arrow-left"/,
    ],
    [
      n('l', 'button', { label: 'Go', link: { page: '/nowhere' } }),
      /^props\.link: .*"\/nowhere"/,
    ],
    [
      n('r', 'text', {
        level: 'p',
        runs: [{ text: 'a' }, { text: 'Go', link: { page: '/gone' } }],
      }),
      /^props\.runs\[1\]\.link: .*"\/gone"/,
    ],
    [
      n('h', 'text', words('Tablets'), {
        hide: { desktop: true, phone: true },
      }),
      /^hide: .*tablet.*no width/,
    ],
    [
      n('c', 'column', {}, { style: { base: { textColumns: 3 } } }),
      /^style\.base\.textColumns: .*box/,
    ],
    [
      n('s', 'text', words('Wide'), { style: { base: { spanColumns: true } } }),
      /^style\.base\.spanColumns: .*no textColumns/,
    ],
    [
      n('k', 'text', words('«سلام دنیا'), {
        style: { base: { dropCap: { lines: 3 } } },
      }),
      /^style\.base\.dropCap: .*letters of this script join/,
    ],
    [
      n('p', 'text', words('سلام دنیا'), {
        motion: {
          trigger: 'enter-view',
          steps: [
            {
              target: 'letters',
              from: { opacity: 0 },
              to: { opacity: 1 },
              durationMs: 300,
            },
          ],
        },
      }),
      /^motion: .*words/,
    ],
  ]
  for (const [node, re] of cases) {
    const got = said(node)
    assert.equal(got.length, 1, `${node.id}: ${got.join(' | ')}`)
    assert.match(got[0]!, re)
  }
})

test('a bound site value nobody supplies is said only where the data is known', () => {
  const node = n('t', 'text', words('x'), {
    bind: { runs: { from: 'site', field: 'ref' } },
  })
  assert.deepEqual(said(node), [])
  assert.match(
    said(node, { rows: {} })[0]!,
    /^bind\.runs: .*"ref".*from: "value"/,
  )
  assert.deepEqual(said(node, { rows: {}, values: { ref: 'A1' } }), [])
})

test('what is drawn, and what is hidden on purpose, is not said', () => {
  for (const node of [
    n('i', 'icon', { name: 'home' }),
    n('i', 'icon', { name: 'lucide:truck' }),
    n('l', 'button', { label: 'Go', link: { page: '/' } }),
    n('h', 'text', words('a'), { hide: { desktop: true } }),
    n('h', 'text', words('a'), {
      hide: { desktop: true, tablet: true, phone: true },
    }),
    n('c', 'box', {}, { style: { base: { textColumns: 3 } } }),
    n('p', 'text', words('Hello'), {
      motion: {
        trigger: 'enter-view',
        steps: [
          {
            target: 'letters',
            from: { opacity: 0 },
            to: { opacity: 1 },
            durationMs: 300,
          },
        ],
      },
    }),
  ])
    assert.deepEqual(said(node), [], node.id)
})

test('a static form with no address is said only where the links are known', () => {
  const send = { children: [n('s', 'button', { label: 'Send' })] }
  const form = n('f', 'form', { formId: 'Sales' }, send)
  const live = n('g', 'form', {}, { live: { source: 's', load: 'submit' } })
  const ask = (node: Node, to?: Record<string, string>) =>
    silentLosses(site(node), undefined, {
      ...(to && { form: (id?: string) => (id ? to[id] : undefined) }),
    }).map(p => `${p.nodeId} ${p.path}: ${p.message}`)
  assert.deepEqual(said(form), [])
  for (const to of [undefined, { Contact: '/send' }])
    assert.match(ask(form, to)[0]!, /^f props\.formId: The form "Sales" has no/)
  assert.deepEqual(ask(form, { Sales: '/send' }), [])
  assert.match(ask(n('h', 'form', {}, send))[0]!, /"Contact"/)
  // a search the page answers itself has nothing to send it with
  const search = n('q', 'field', { label: 'Search', key: 'q' })
  assert.deepEqual(ask(n('h', 'form', {}, { children: [search] })), [])
  assert.deepEqual(ask(live), [])
})

test('an icon name from the document stands in a command only when culm add icon takes it, and is escaped and cut otherwise', () => {
  const of = (name: string) =>
    silentLosses(site(n('i', 'icon', { name })), undefined, undefined, {}).map(
      p => p.message,
    )[0]!
  assert.match(
    of('lucide:camera'),
    /Fetch it with culm add icon lucide:camera\.$/,
  )
  for (const name of [
    'a:b; id',
    'a:$(id)',
    'a:b`id`',
    'a:b\nid',
    'a:b" && id "',
    `a:${'b'.repeat(80)}`,
    'A:b',
    'a:b:c',
  ]) {
    const m = of(name)
    assert.match(m, /is not a valid <set>:<name> icon name/, name)
    assert.doesNotMatch(m, /culm add icon/, name)
  }
  const m = of(`a:\u001b[2J\u009b\u202e\n${'x'.repeat(5000)}`)
  assert.ok(m.length < 250, `${m.length}`)
  assert.doesNotMatch(m, /[\x00-\x1f\x7f-\x9f\u202e]/)
  assert.ok(m.includes(String.raw`"a:\u{1b}[2J\u{9b}\u{202e}\u{a}x`), m)
  // a name with no set is no part of the name that is suggested either
  // a caller that does not know what is held: only a name no set can have is judged
  assert.deepEqual(
    silentLosses(site(n('i', 'icon', { name: 'lucide:camera' }))),
    [],
  )
  assert.equal(
    silentLosses(site(n('i', 'icon', { name: 'a:$(id)' }))).length,
    1,
  )
  assert.match(of('truck; id'), /for example "lucide:camera"/)
})

test('a page icon the site does not hold is said when a menu draws page icons', () => {
  const ask = (props: object, icons: object) => {
    const doc = site(n('m', 'menu', props))
    doc.pages[0]!.icon = 'lucide:truck'
    return silentLosses(doc, undefined, undefined, icons).map(
      p => `${p.path}: ${p.message}`,
    )
  }
  assert.match(
    ask({ icons: 'on' }, {})[0]!,
    /^pages\.\w+\.icon: .*culm add icon lucide:truck/,
  )
  assert.deepEqual(ask({ icons: 'on' }, { 'lucide:truck': {} }), [])
  assert.deepEqual(ask({}, {}), [])
})

test('spanColumns is said to do nothing only where no block around it has columns', () => {
  const wide = n('w', 'text', words('Wide'), {
    style: { base: { spanColumns: true } },
  })
  const columns = { style: { base: { textColumns: 2 } } }
  const lost = (outer: Node) => silentLosses(site(outer)).map(p => p.nodeId)
  assert.deepEqual(
    lost(n('b', 'box', {}, { ...columns, children: [wide] })),
    [],
  )
  const inner = n('i', 'box', {}, { children: [wide] })
  assert.deepEqual(
    lost(n('b', 'box', {}, { ...columns, children: [inner] })),
    [],
  )
  const flex = n('i', 'column', {}, { children: [wide] })
  assert.deepEqual(lost(n('b', 'box', {}, { ...columns, children: [flex] })), [
    'w',
  ])
})

test('a current layer is said to do nothing only on a text that nothing marks', () => {
  const look = { style: { base: {}, current: { color: 'brand' } } }
  const linked = {
    level: 'p',
    runs: [{ text: 'Studio', link: { url: 'https://example.org' } }],
  }
  const lost = (outer: Node) =>
    silentLosses(site(outer)).map(p => `${p.nodeId} ${p.path}: ${p.message}`)
  const [said, ...more] = lost(n('t', 'text', linked, look))
  assert.match(said!, /^t style\.current: .*"current": "auto".*true.*false/)
  assert.deepEqual(more, [])
  for (const current of ['auto', true, false])
    assert.deepEqual(lost(n('t', 'text', { ...linked, current }, look)), [])
  const list = (props: object) =>
    n('l', 'column', props, {
      children: [n('t', 'text', linked, look)],
    })
  assert.deepEqual(lost(list({ current: 'auto' })), [])
  assert.equal(lost(list({})).length, 1)
  // a button is marked by its state or its tabs as well
  assert.deepEqual(lost(n('b', 'button', { label: 'Go' }, look)), [])
})
