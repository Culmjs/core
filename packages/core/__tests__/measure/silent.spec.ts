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
  const form = n('f', 'form', { formId: 'Sales' })
  const live = n('g', 'form', {}, { live: { source: 's', load: 'submit' } })
  const ask = (node: Node, to?: Record<string, string>) =>
    silentLosses(site(node), undefined, {
      ...(to && { form: (id?: string) => (id ? to[id] : undefined) }),
    }).map(p => `${p.nodeId} ${p.path}: ${p.message}`)
  assert.deepEqual(said(form), [])
  for (const to of [undefined, { Contact: '/send' }])
    assert.match(ask(form, to)[0]!, /^f props\.formId: The form "Sales" has no/)
  assert.deepEqual(ask(form, { Sales: '/send' }), [])
  assert.match(ask(n('h', 'form'))[0]!, /"Contact"/)
  assert.deepEqual(ask(live), [])
})
