import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  compilePage,
  compileSurface,
  createRegistry,
  validateSite,
  type Kind,
  type Node,
} from '../../src/index.ts'
import { API_VERSION } from '../../src/registry/declaration.ts'
import { KINDS } from '../../src/document/kinds.ts'
import { node, sampleRegistry, siteWith, text } from '../kit.ts'
import { PROFILE, surfaceDoc } from '../surfaceKit.ts'

const registry = sampleRegistry()
const block = (kind: Kind, props: object, id = 'b'): Node =>
  ({ ...node(id, kind, [text(`${id}t`, 'Thinking')]), props }) as Node
const html = (...w: Node[]) => {
  const r = compilePage(siteWith(w), 'home', { registry, mode: 'live' })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r.html
}
const said = (w: Node) =>
  validateSite(siteWith([w]), registry).map(p => [p.path, p.message])

test('a row, column, grid or box says its role', () => {
  for (const kind of ['row', 'column', 'grid', 'box'] as const)
    for (const role of ['status', 'toolbar', 'group'])
      assert.match(
        html(block(kind, { role })),
        new RegExp(`<div[^>]* role="${role}"`),
        `${kind} ${role}`,
      )
  assert.doesNotMatch(html(block('row', {})), /role="(status|toolbar|group)"/)
  assert.equal(said(block('row', { role: 'button' })).length, 1)
  assert.equal(said(block('form', { role: 'group' })).length, 1)
})

test('a name and a disabled mark go with the role', () => {
  const name = text('name', 'Formatting')
  const page = html(
    name,
    block('row', { role: 'toolbar', labelledBy: 'name', disabled: true }),
  )
  assert.match(page, /<div[^>]* aria-labelledby="w-name"/)
  assert.match(page, /<div[^>]* role="toolbar"/)
  assert.match(page, /<div[^>]* aria-disabled="true"/)
})

test('a named block without a role is a group, as before', () => {
  assert.match(
    html(text('name', 'Formatting'), block('box', { labelledBy: 'name' })),
    /<div[^>]* aria-labelledby="w-name" role="group"/,
  )
})

test("a plug-in kind's own `role` is its own affair", () => {
  const own = createRegistry()
  const field = { type: 'text' as const }
  own.use({
    name: 'team',
    version: 1,
    api: [API_VERSION],
    runs: ['build'],
    trust: 'declarative',
    kinds: {
      member: { ...KINDS.box, props: { role: field, as: field } },
    },
  } as never)
  const w = block('member' as Kind, { role: 'CEO', as: 'card' })
  assert.deepEqual(validateSite(siteWith([w]), own), [])
  const r = compilePage(siteWith([w]), 'home', { registry: own, mode: 'live' })
  assert.ok(r.ok && !r.html.includes('role="CEO"'))
  const s = compileSurface(
    surfaceDoc(block('member' as Kind, { role: 'status' })),
    { registry: own, profile: PROFILE },
  )
  assert.ok(
    s.ok || !s.problems.some(p => p.path === 'props.role'),
    JSON.stringify(s),
  )
})

test('a role is refused where the block has one already', () => {
  const clash = (what: string) => [
    [
      'props.role',
      `Its role would take the place of what ${what} makes it for a screen reader: remove the role, or put it on a block around or inside this one.`,
    ],
  ]
  const role = 'status'
  assert.deepEqual(said(block('row', { role, as: 'nav' })), clash('as'))
  assert.deepEqual(said(block('column', { role, as: 'section' })), clash('as'))
  assert.deepEqual(
    said(block('box', { role, link: { url: 'https://example.org' } })),
    clash('link'),
  )
  assert.deepEqual(said(block('box', { role, alert: true })), clash('alert'))
  assert.deepEqual(
    said(block('box', { role, announce: true })),
    clash('announce'),
  )
  assert.deepEqual(said(block('row', { role, as: 'div' })), [])
  // a toolbar whose words change may still be announced
  assert.deepEqual(said(block('box', { role: 'group', announce: true })), [])
  assert.deepEqual(
    said(node('l', 'list', [block('row', { role })])),
    clash('its list'),
  )
  assert.ok(
    said({
      ...block('box', { role, layer: 'dialog' }),
      children: [text('h', 'Name', { props: { level: 'h2' } })],
    }).some(([, m]) => m === clash('layer')[0]![1]),
  )
  assert.ok(
    said(block('row', { role, tabs: 'list' })).some(
      ([, m]) => m === clash('tabs')[0]![1],
    ),
  )
})

test('a use of a component that adds a status to an announced block is read out once', () => {
  const site = siteWith([
    {
      ...node('u', 'instance'),
      component: 'c',
      overrides: { b: { props: { role: 'status' } } },
    } as Node,
  ])
  site.components = [
    {
      id: 'c',
      name: 'C',
      root: block('box', { announce: true }),
      props: [],
      variants: [],
    },
  ] as never
  const r = compilePage(site, 'home', { registry, mode: 'live' })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  const tag = /<div[^>]* data-say[^>]*>/.exec(r.html)![0]
  assert.doesNotMatch(tag, /role=/)
})

test('a surface takes a toolbar or a group, and announces by itself', () => {
  const on = (role: string) =>
    compileSurface(surfaceDoc(block('row', { role })), {
      registry,
      profile: PROFILE,
    })
  const bar = on('toolbar')
  assert.ok(bar.ok, JSON.stringify(!bar.ok && bar.problems))
  const r = on('status')
  assert.ok(!r.ok)
  assert.deepEqual(
    r.problems.map(p => p.message),
    ['A surface announces its own changes: remove the role "status".'],
  )
})
