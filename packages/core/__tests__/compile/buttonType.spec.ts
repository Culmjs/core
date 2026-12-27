// Task 1.28: `props.type: 'button'` keeps a link-less button in a form from submitting it.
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
const button = (id: string, props: Record<string, unknown> = {}): Node =>
  ({
    id,
    kind: 'button',
    name: id,
    slot: {},
    props: { label: id, ...props },
  }) as Node
const form = (...children: Node[]): Node =>
  ({ id: 'fm', kind: 'form', name: 'fm', slot: {}, children }) as Node
const compiled = (node: Node) => {
  const r = compilePage(siteWith([node]), 'home', {
    registry: reg,
    mode: 'live',
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r
}
const said = (node: Node) =>
  validateSite(siteWith([node]), reg)
    .filter(p => p.nodeId === 'b')
    .map(p => [p.path, p.message])

test('type is a select prop of a button with the options button and submit, and of no other kind', () => {
  assert.deepEqual(KINDS.button.props.type, {
    type: 'select',
    options: ['button', 'submit'],
    hint: 'in a form: button does not submit it; submit does, also on a button that closes a dialog',
  })
  assert.equal(KINDS.box.props.type, undefined)
  assert.equal(KINDS.text.props.type, undefined)
})

test('a button takes type: "button" or "submit", and any other value is refused at props.type', () => {
  assert.deepEqual(said(button('b', { type: 'button' })), [])
  assert.deepEqual(said(form(button('b', { type: 'submit' }))), [])
  for (const type of ['reset', 'Button', true, 1, null, {}])
    assert.deepEqual(
      said(button('b', { type })),
      [
        [
          'props.type',
          'Its type is not one of the choices: "button", "submit".',
        ],
      ],
      String(type),
    )
})

test('a button in a form with type: "button" is type="button", and its sibling still submits', () => {
  const html = compiled(
    form(button('b', { type: 'button' }), button('send')),
  ).html
  assert.match(html, /<button[^>]* type="button">b<\/button>/)
  assert.match(html, /<button[^>]* type="submit">send<\/button>/)
  assert.equal(html.match(/type="submit"/g)?.length, 1)
})

test('a button with type: "button" nested under a form, in a box, does not submit either', () => {
  const html = compiled(
    form({
      id: 'bx',
      kind: 'box',
      name: 'bx',
      slot: {},
      children: [button('b', { type: 'button' })],
    } as Node),
  ).html
  assert.match(html, /<button[^>]* type="button">b<\/button>/)
  assert.ok(!html.includes('type="submit"'), html)
})

test('outside a form, and with a link, type: "button" changes nothing in the output', () => {
  for (const props of [{}, { link: { url: '/a' } }]) {
    const bare = compiled(button('b', props))
    const typed = compiled(button('b', { ...props, type: 'button' }))
    assert.equal(typed.html, bare.html)
    assert.equal(typed.css, bare.css)
  }
})

test('a document that sets no type compiles as before: a link-less button in a form is a submit', () => {
  const html = compiled(form(button('send'))).html
  assert.match(html, /<button[^>]* type="submit">send<\/button>/)
})

test('a surface action form with a type: "button" button is not submitted by it, and one with another button still is', () => {
  const save = { name: 'save', description: 'Save the note' }
  const doc = surfaceDoc(
    n('fm', 'form', {
      action: save,
      children: [
        n('b', 'button', { props: { label: 'b', type: 'button' } }),
        n('send', 'button', { props: { label: 'send' } }),
      ],
    }),
  )
  assert.deepEqual(found(doc), [])
  const r = compileSurface(doc, {
    registry: surfaceRegistry(),
    profile: PROFILE,
    links: { page: s => s, file: () => '' },
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  const html = JSON.stringify(r.tree)
  assert.match(html, /"type":"button"/)
  assert.equal(html.match(/"type":"submit"/g)?.length, 1)
})

test('a surface action form whose only button has type: "button" is refused as one with no submit button, and a bad type is refused at props.type', () => {
  const save = { name: 'save', description: 'Save the note' }
  const lone = surfaceDoc(
    n('fm', 'form', {
      action: save,
      children: [n('b', 'button', { props: { label: 'b', type: 'button' } })],
    }),
  )
  assert.deepEqual(found(lone), [['POLICY_VIOLATION', 'surface.submit', 'fm']])
  assert.equal(
    validateSite(lone, surfaceRegistry(), PROFILE)[0]!.message,
    'A form with an action needs a button with no action, trigger or link, and not of type "button", outside repeated rows and show conditions.',
  )
  const bad = surfaceDoc(
    n('b', 'button', { props: { label: 'b', type: 'reset' } }),
  )
  assert.deepEqual(
    validateSite(bad, surfaceRegistry(), PROFILE).map(p => p.path),
    ['props.type'],
  )
})
