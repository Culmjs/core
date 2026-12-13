import assert from 'node:assert/strict'
import { test } from 'node:test'
import { validateSite } from '../../src/validate/index.ts'
import type { Node } from '../../src/document/index.ts'
import { comp, fs, n, put, reg } from './helpers.ts'

const field = (id: string, props: object, extra: object = {}) =>
  n({ id, kind: 'field', name: id, slot: {}, props, ...extra })
const form = (...children: Node[]) =>
  n({
    id: 'fm',
    kind: 'form',
    name: 'fm',
    slot: fs(),
    props: { formId: 'f' },
    children,
  })
const named = (doc: object) =>
  validateSite(doc as never, reg)
    .filter(p => p.path === 'props.name')
    .map(p => p.nodeId)
const tick = { input: 'checkbox', label: 'Agree' }
const text = { name: 'name', label: 'N' }

test('a checkbox hidden on every layout posts nothing, so it shares no name; a hidden text field still posts', () => {
  const hidden = { style: { base: { hidden: true } } }
  assert.deepEqual(
    named(put(form(field('a', text), field('b', tick, hidden)))),
    [],
  )
  assert.deepEqual(
    named(put(form(field('a', text, hidden), field('b', tick)))),
    ['b'],
  )
})

test('a field inside a component use counts in its form, and a checkbox in one is checked', () => {
  const plain = (root: Node) => ({ ...comp('card', root), props: [] })
  const use = n({
    id: 'u',
    kind: 'instance',
    name: 'u',
    slot: {},
    component: 'card',
  })
  const one = (root: Node, ...kids: Node[]) => ({
    ...put(form(use, ...kids)),
    components: [plain(root)],
  })
  assert.deepEqual(named(one(field('t', text), field('b', tick))), ['b'])
  assert.deepEqual(named(one(field('c', tick), field('a', text))), ['u'])
  assert.deepEqual(named(one(field('c', tick))), [])
})

test('a post name a component use overrides counts in its form: the same name on two uses is refused', () => {
  const part = comp('card', field('f', { label: 'F' }), { props: [] })
  const use = (id: string, post: string) =>
    n({
      id,
      kind: 'instance',
      name: id,
      slot: {},
      component: 'card',
      overrides: { f: { props: { post } } },
    })
  const doc = (a: string, b: string) => ({
    ...put(form(use('u1', a), use('u2', b))),
    components: [part],
  })
  const problems = (d: object) =>
    validateSite(d as never, reg).map(p => [p.nodeId, p.path])
  assert.deepEqual(problems(doc('a', 'b')), [])
  assert.deepEqual(problems(doc('a', 'a')), [
    ['u1', 'props.post'],
    ['u2', 'props.post'],
  ])
})
