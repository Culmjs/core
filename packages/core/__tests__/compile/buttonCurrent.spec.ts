// Task 1.21: a switch `current` on a button writes aria-current="page" and the button's `current` layer dresses it.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compilePage, compileSurface } from '../../src/compile/index.ts'
import { validateSite } from '../../src/index.ts'
import type { Node } from '../../src/index.ts'
import { KINDS } from '../../src/document/kinds.ts'
import {
  found,
  n,
  PROFILE,
  surfaceDoc,
  surfaceRegistry,
} from '../surfaceKit.ts'
import { sampleRegistry, siteWith } from '../kit.ts'

const reg = sampleRegistry()
const button = (props: Record<string, unknown>, more: object = {}): Node =>
  ({
    id: 'b',
    kind: 'button',
    name: 'B',
    slot: {},
    props: { label: 'Go', ...props },
    ...more,
  }) as Node
const said = (node: Node) =>
  validateSite(siteWith([node, dialog]), reg)
    .filter(p => p.nodeId === node.id)
    .map(p => p.path)
/** The page holds the button and a dialog named `dlg`, which a command button opens. */
const dialog = {
  id: 'dlg',
  kind: 'box',
  name: 'D',
  slot: {},
  props: { layer: 'dialog' },
  children: [
    {
      id: 'dh',
      kind: 'text',
      name: 'H',
      slot: {},
      props: { level: 'h2', runs: [{ text: 'Hello' }] },
    },
  ],
} as Node
const compiled = (node: Node, mode: 'live' | 'edit' = 'live') => {
  const r = compilePage(siteWith([node, dialog]), 'home', {
    registry: reg,
    mode,
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r
}
const CURRENT = 'aria-current="page"'

test('current is a switch prop of a button, and of no other kind that did not have it', () => {
  assert.deepEqual(KINDS.button.props.current, { type: 'switch' })
  assert.ok(KINDS.text.props.current)
  assert.equal(KINDS.box.props.current, undefined)
  assert.equal(KINDS.icon.props.current, undefined)
})

test('a button takes current: true or false, and any other value is refused at props.current', () => {
  assert.deepEqual(said(button({ current: true })), [])
  assert.deepEqual(said(button({ current: false })), [])
  for (const current of ['page', 'true', 1, null, {}])
    assert.deepEqual(
      said(button({ current })),
      ['props.current'],
      String(current),
    )
})

test('a linked button that is current writes aria-current="page" on its link, in a live page and in edit', () => {
  for (const mode of ['live', 'edit'] as const) {
    const html = compiled(
      button({ current: true, link: { url: '/a' } }),
      mode,
    ).html
    assert.match(html, new RegExp(`<a [^>]*${CURRENT}`), mode)
  }
})

test('a button with no link and a command button that is current write aria-current="page" too', () => {
  const plain = compiled(button({ current: true })).html
  assert.match(plain, new RegExp(`<button [^>]*${CURRENT}`))
  const cmd = compiled(
    button({ current: true, command: 'show-modal', opens: 'dlg' }),
  ).html
  assert.match(cmd, new RegExp(`<button [^>]*${CURRENT}`))
})

test('a button that is not current, or says current: false, compiles byte for byte as a button with no current', () => {
  for (const more of [
    {},
    { link: { url: '/a' } },
    { command: 'close', opens: 'dlg' },
  ]) {
    const bare = compiled(button(more))
    const off = compiled(button({ ...more, current: false }))
    assert.equal(off.html, bare.html)
    assert.equal(off.css, bare.css)
    assert.ok(!/<[a-z]+ [^>]*aria-current[^>]*>[^<]*Go</.test(bare.html))
  }
})

test("a button's current layer is written for aria-current=page and shows on a current button", () => {
  const r = compiled(
    button(
      { current: true, link: { url: '/a' } },
      { style: { base: { padding: 1 }, current: { padding: 5 } } },
    ),
  )
  assert.match(
    r.css,
    /\.c\d+:where\(\[aria-current="page"\]\)\{[^}]*padding:5px/,
  )
  assert.match(r.html, new RegExp(CURRENT))
})

test('a surface takes current on a button as a site does', () => {
  const doc = surfaceDoc(
    n('b', 'button', {
      props: { label: 'Go', current: true, link: { url: '/a' } },
    }),
  )
  assert.deepEqual(found(doc), [])
  const r = compileSurface(doc, {
    registry: surfaceRegistry(),
    profile: PROFILE,
    links: { page: s => s, file: () => '' },
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  assert.match(JSON.stringify(r.tree), /"aria-current":"page"/)
  const bad = surfaceDoc(
    n('b', 'button', { props: { label: 'Go', current: 'x' } }),
  )
  assert.deepEqual(
    validateSite(bad, surfaceRegistry(), PROFILE).map(p => p.path),
    ['props.current'],
  )
})

test('a tab, a filter button and a scheme button refuse current: true at props.current, in a house sentence', () => {
  const tab = said(
    button(
      { current: true, tabs: 'tab' },
      { on: [{ on: 'click', do: { set: 'tab', to: 'a' } }] },
    ),
  )
  assert.ok(tab.includes('props.current'), 'tab')
  for (const d of [{ filter: 'x' }, { scheme: 'dark' }]) {
    const node = button({ current: true }, { on: [{ on: 'click', do: d }] })
    const msgs = validateSite(siteWith([node, dialog]), reg).filter(
      p => p.path === 'props.current',
    )
    assert.equal(msgs.length, 1, JSON.stringify(d))
    assert.match(
      msgs[0]!.message,
      /^A filter or scheme button is marked while it is pressed, not as the current page: remove current\.$/,
    )
  }
  // the same buttons without current, and current: false, are not refused for it
  const ok = button({}, { on: [{ on: 'click', do: { scheme: 'dark' } }] })
  assert.ok(!said(ok).includes('props.current'))
  const off = button(
    { current: false },
    { on: [{ on: 'click', do: { scheme: 'dark' } }] },
  )
  assert.ok(!said(off).includes('props.current'))
})

test('a surface refuses current on a scheme button as a site does', () => {
  const doc = surfaceDoc(
    n('b', 'button', {
      props: { label: 'Go', current: true },
      on: [{ on: 'click', do: { scheme: 'dark' } }],
    }),
  )
  assert.ok(
    validateSite(doc, surfaceRegistry(), PROFILE).some(
      p => p.path === 'props.current',
    ),
  )
})
