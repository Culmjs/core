import assert from 'node:assert/strict'
import { test } from 'node:test'
import { validateSite } from '../../src/validate/index.ts'
import { compose, strayPosts } from '../../src/validate/origins.ts'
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

const STRAY = /only applies in a static form/
const stray = (d: object) =>
  validateSite(d as never, reg)
    .filter(p => STRAY.test(p.message))
    .map(p => [p.nodeId, p.path])

test('a post name on a field in a live form, or in no form, is refused; in a static form it is accepted', () => {
  const posted = field('a', { label: 'A', post: 'phone' })
  assert.deepEqual(stray(put(form(posted))), [])
  const live = {
    ...form(posted),
    live: { source: 'read', load: 'submit' },
  } as Node
  assert.deepEqual(
    stray({
      ...put(live),
      backends: [{ name: 'api', url: 'https://api.example.com' }],
      liveSources: [{ name: 'read', backend: 'api', path: '/r' }],
    }),
    [['a', 'props.post']],
  )
  // outside any form is refused already ("Nothing posts this field"); the composed check agrees
  const part = {
    ...comp('card', field('f', { label: 'F', post: 'p' })),
    props: [],
  }
  const use = n({
    id: 'u',
    kind: 'instance',
    name: 'u',
    slot: {},
    component: 'card',
  })
  const bare = { ...put(use), components: [part] }
  assert.ok(
    validateSite(bare as never, reg).some(p =>
      /^Nothing posts this field/.test(p.message),
    ),
  )
  assert.deepEqual(
    strayPosts(compose(bare as never, reg, 'home')).map(w => w.id),
    ['u'],
  )
  assert.deepEqual(stray({ ...put(form(use)), components: [part] }), [])
})

test('a post name the form uses itself, or one that shadows a member of the form element, is refused', () => {
  const refused = (post: string) =>
    validateSite(put(form(field('a', { label: 'A', post }))) as never, reg)
      .filter(p => p.path === 'props.post')
      .map(p => p.nodeId)
  for (const post of [
    'form',
    'website',
    'querySelector',
    'tagName',
    'checkVisibility',
    'oninput',
    'autocomplete',
  ])
    assert.deepEqual(refused(post), ['a'], post)
  assert.deepEqual(refused('phone'), [])
})

test('a post name the form uses itself is refused when a component use sets it by an override too', () => {
  const part = comp('card', field('f', { label: 'F' }), { props: [] })
  const use = n({
    id: 'u',
    kind: 'instance',
    name: 'u',
    slot: {},
    component: 'card',
    overrides: { f: { props: { post: 'website' } } },
  })
  const problems = validateSite(
    { ...put(form(use)), components: [part] } as never,
    reg,
  ).filter(p => p.path === 'props.post')
  assert.equal(problems.length, 1)
  assert.match(problems[0]!.message, /cannot post under "website"/)
})
