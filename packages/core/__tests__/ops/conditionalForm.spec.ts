import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Component, Node, SiteDocument } from '../../src/document/index.ts'
import { plan } from '../../src/ops/plan.ts'
import { API_VERSION, createRegistry } from '../../src/registry/index.ts'
import type { Registry } from '../../src/registry/index.ts'
import { validateSite } from '../../src/validate/index.ts'
import { node, PROJECTS, siteWith } from '../kit.ts'

const T = { page: 'home' }
const show = { from: 'site', field: 'open' }
const repeat = { source: 'projects' }

const form = (id = 'fm', more: object = {}): Node => ({
  ...node(id, 'form', [
    { ...node(`${id}f`, 'field'), props: { name: 'name', label: 'Who' } },
  ]),
  ...more,
})
const box = (id: string, children: Node[] = [], more: object = {}): Node => ({
  ...node(id, 'column', children),
  ...more,
})

/** A block `contact` (a column holding a form) with a setting that puts a show condition on its root; `version` 2 conditions the form. */
function registry(version = 1): Registry {
  const r = createRegistry()
  r.use({
    name: 'forms',
    version,
    api: [API_VERSION],
    runs: ['build'],
    trust: 'declarative',
    sources: [PROJECTS],
    settingFns: {
      gate: {
        read: () => undefined,
        apply: root => ({ ...root, showIf: { from: 'site', field: 'open' } }),
      },
    },
    blocks: [
      {
        id: 'contact',
        version,
        name: 'Contact',
        category: 'utility',
        looks: [
          {
            id: 'default',
            name: 'Default',
            tree: box('root', [
              form('fm', version === 2 ? { showIf: show } : {}),
            ]),
          },
        ],
        settings: [{ key: 'gate', label: 'Gate', type: 'switch', fn: 'gate' }],
      },
    ],
  })
  return r
}

const reg = registry()

const doc = (...children: Node[]) => siteWith(children)
const withComponent = (
  root: Node,
  props: Component['props'] = [],
  use: Node = { ...node('use', 'instance'), component: 'cmp' },
): SiteDocument => ({
  ...doc(use),
  components: [{ id: 'cmp', name: 'Cmp', root, props, variants: [] }],
})

const run = (d: SiteDocument, ops: unknown[], r = reg) => {
  assert.deepEqual(validateSite(d, r), [], 'the starting document is valid')
  return plan(d, r, { site: 's', baseRevision: 0, key: 'k', ops } as never)
}
const refused = (
  d: SiteDocument,
  ops: unknown[],
  nodeId: string,
  r?: Registry,
) => {
  const out = run(d, ops, r)
  assert.ok(!out.ok, 'expected a refusal')
  const [p] = out.problems
  assert.deepEqual(
    [p.code, p.rule, p.nodeId],
    ['POLICY_VIOLATION', 'required', nodeId],
    p.message,
  )
  assert.match(p.message, /setRequired false/)
}
const allowed = (d: SiteDocument, ops: unknown[], r?: Registry) => {
  const out = run(d, ops, r)
  assert.ok(out.ok, JSON.stringify(!out.ok && out.problems))
  return out.doc
}

const bind = (id: string, more: object, tree: object = T) => ({
  op: 'bindData',
  tree,
  id,
  ...more,
})
const move = (id: string, parent: string, index = 0) => ({
  op: 'move',
  tree: T,
  id,
  parent,
  index,
})
const optOut = { op: 'setRequired', tree: T, id: 'fm', required: false }

test('a required form cannot be put under a condition by bindData', () => {
  const d = doc(box('wrap', [form()]))
  for (const id of ['fm', 'wrap', 'homeroot'])
    for (const more of [{ showIf: show }, { showIfAny: [show, show] }])
      refused(d, [bind(id, more)], 'fm')
  const list = node('list', 'list', [box('item', [form()])])
  refused(doc(list), [bind('list', { repeat })], 'fm')
})

test('a required form cannot be moved into a repeated box or list or a conditional box', () => {
  const list: Node = { ...node('list', 'list', [box('item')]), repeat }
  const d = doc(form(), box('gated', [], { showIf: show }), list)
  refused(d, [move('fm', 'gated')], 'fm')
  refused(d, [move('fm', 'item')], 'fm')
  refused(
    doc(form(), box('any', [], { showIfAny: [show, show] })),
    [move('fm', 'any')],
    'fm',
  )
  // a box added by the same batch
  refused(
    doc(form()),
    [
      {
        op: 'add',
        tree: T,
        parent: 'homeroot',
        index: 0,
        node: { id: 'new', kind: 'column', showIf: show },
      },
      move('fm', 'new'),
    ],
    'fm',
  )
})

test('a required form inside a block, or inside a component, is held the same way', () => {
  const block = allowed(doc(), [
    {
      op: 'insertBlock',
      tree: T,
      parent: 'homeroot',
      index: 0,
      block: 'contact',
      look: 'default',
      id: 'c',
    },
  ])
  refused(block, [bind('c', { showIf: show })], 'c.fm')
  refused(
    block,
    [{ op: 'setBlockSetting', tree: T, id: 'c', key: 'gate', value: true }],
    'c.fm',
  )
  refused(block, [{ op: 'updateBlock', tree: T, id: 'c' }], 'c.fm', registry(2))

  const comp = withComponent(box('cr', [form()]))
  refused(comp, [bind('use', { showIf: show })], 'use')
  refused(comp, [bind('fm', { showIf: show }, { component: 'cmp' })], 'use')
  // a component property that hides a part binds a show condition on it
  const hideable = withComponent(box('cr', [form()]), [
    {
      key: 'on',
      label: 'On',
      type: 'toggle',
      part: 'fm',
      field: 'hidden',
    },
  ])
  refused(hideable, [bind('use', { bind: { on: show } })], 'use')
})

test('a rename by makeComponent or detach does not lose the form', () => {
  refused(
    doc(box('wrap', [form()])),
    [
      { op: 'makeComponent', tree: T, id: 'wrap', component: 'c', name: 'C' },
      bind('wrap', { showIf: show }),
    ],
    'wrap',
  )
  const d = withComponent(box('cr', [form()]))
  const detach = { op: 'detach', tree: T, id: 'use' }
  const renamed = allowed(d, [detach]).pages[0].root.children![0].children![0]
  refused(d, [detach, bind(renamed.id, { showIf: show })], renamed.id)
  // a rename alone, of a form already under a condition, is no new condition
  allowed(withComponent(box('cr', [form('fm', { showIf: show })])), [detach])
  allowed(doc(box('wrap', [form()], { showIf: show })), [
    { op: 'makeComponent', tree: T, id: 'wrap', component: 'c', name: 'C' },
  ])
})

test('opting out, a new form, and a form already under a condition are allowed', () => {
  const d = doc(box('wrap', [form()]))
  allowed(d, [optOut, bind('wrap', { showIf: show })])
  allowed(doc(form('fm', { required: false })), [bind('fm', { showIf: show })])
  const gated = doc(box('gated', [form()], { showIf: show }))
  allowed(gated, [bind('fm', { showIfAny: [show, show] })])
  allowed(gated, [bind('gated', { repeat: null, showIf: null })])
  allowed(gated, [
    { op: 'setProps', tree: T, id: 'fmf', props: { label: 'Name' } },
  ])
  allowed(gated, [
    {
      op: 'add',
      tree: T,
      parent: 'gated',
      index: 0,
      node: {
        id: 'two',
        kind: 'form',
        children: [
          { id: 'twof', kind: 'field', props: { name: 'email', label: 'N' } },
        ],
      },
    },
  ])
  allowed(doc(box('gated', [], { showIf: show })), [
    {
      op: 'insertBlock',
      tree: T,
      parent: 'gated',
      index: 0,
      block: 'contact',
      look: 'default',
    },
  ])
  // a field is not held, only a form
  allowed(d, [bind('fmf', { showIf: show })])
})
