import assert from 'node:assert/strict'
import { test } from 'node:test'
import { validateSite } from '../../src/validate/index.ts'
import { found, n, surfaceDoc, surfaceRegistry } from '../surfaceKit.ts'

const go = { name: 'save', description: 'Save the note.' }
const form = () =>
  n('fm', 'form', {
    action: go,
    children: [
      n('f1', 'field', { props: { name: 'name', label: 'Note', key: 'note' } }),
      n('send', 'button', { props: { label: 'Save' } }),
    ],
  })

test('an empty surface and a form with an action are accepted', () => {
  assert.deepEqual(found(surfaceDoc()), [])
  assert.deepEqual(found(surfaceDoc(form())), [])
})

test('a site refuses action wherever it is, and is otherwise unchanged', () => {
  const reg = surfaceRegistry()
  const p = validateSite(surfaceDoc(form()), reg)
  assert.deepEqual(
    p.map(x => [x.code, x.nodeId, x.path]),
    [['POLICY_VIOLATION', 'fm', 'action']],
  )
  const inHeader = surfaceDoc()
  inHeader.header.children = [
    n('hb', 'button', { action: go, props: { label: 'x' } }),
  ]
  assert.ok(
    validateSite(inHeader, reg).some(
      x => x.nodeId === 'hb' && x.path === 'action',
    ),
  )
  assert.deepEqual(validateSite(surfaceDoc(), reg), [])
})

test('a malformed tree is reported as it was, without a failure to check', () => {
  const reg = surfaceRegistry()
  for (const children of ['x', [null], [n('a', 'column', { children: 3 })]]) {
    const doc = surfaceDoc()
    Object.assign(doc.pages[0].root, { children })
    const codes = validateSite(doc, reg).map(x => x.code)
    assert.deepEqual(codes, ['INVALID_NODE'])
  }
})
