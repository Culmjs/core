import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Component, Node, SiteDocument } from '../../src/document/index.ts'
import { apply, restore } from '../../src/ops/apply.ts'
import { memoryStore } from '../../src/ops/memoryStore.ts'
import { plan } from '../../src/ops/plan.ts'
import { API_VERSION, createRegistry } from '../../src/registry/index.ts'
import type { Registry } from '../../src/registry/index.ts'
import { validateSite } from '../../src/validate/index.ts'
import { node, PROJECTS, siteWith, twoPages } from '../kit.ts'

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
  for (const id of ['fm', 'wrap'])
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
})

const FIELD_MESSAGE =
  '"fmf" must stay on the page, but this change puts it in repeated rows, under a show condition or on a page that is off, which can leave it out. Keep it outside them, or a person can opt the field or its form out with setRequired false.'
const field = () => ({
  ...node('fmf', 'field'),
  props: { name: 'name', label: 'Who' },
})

test('a required field of a form cannot be put under a condition', () => {
  const boxed = doc({ ...node('fm', 'form', [box('fw', [field()])]) })
  for (const more of [{ showIf: show }, { showIfAny: [show, show] }]) {
    refused(doc(form()), [bind('fmf', more)], 'fmf')
    refused(boxed, [bind('fw', more)], 'fmf')
  }
  const out = run(doc(form()), [bind('fmf', { showIf: show })])
  assert.ok(!out.ok)
  assert.equal(out.problems[0].message, FIELD_MESSAGE)
  // a part of a component is reported at the use
  refused(
    withComponent(box('cr', [form()])),
    [bind('fmf', { showIf: show }, { component: 'cmp' })],
    'use',
  )
  // the form and its field together: one problem, at the form
  const both = run(doc(box('wrap', [form()])), [bind('wrap', { showIf: show })])
  assert.ok(!both.ok)
  assert.deepEqual(
    both.problems.map(p => p.nodeId),
    ['fm'],
  )
})

test('an opted-out field, a field of an opted-out form, and a field already under a condition are allowed', () => {
  const fieldOut = { op: 'setRequired', tree: T, id: 'fmf', required: false }
  allowed(doc(form()), [fieldOut, bind('fmf', { showIf: show })])
  allowed(doc(form()), [optOut, bind('fmf', { showIf: show })])
  allowed(doc(box('gated', [form()], { showIf: show })), [
    bind('fmf', { showIfAny: [show, show] }),
  ])
})

const add = (
  parent: string,
  id: string,
  component: string,
  tree: unknown = T,
) => ({
  op: 'add',
  tree,
  parent,
  index: 0,
  node: { id, kind: 'instance', component },
})
const remove = (id: string, tree: unknown = T) => ({ op: 'remove', tree, id })
const make = (id: string, component: string) => ({
  op: 'makeComponent',
  tree: T,
  id,
  component,
  name: component,
})
const gated = () => box('gated', [], { showIf: show })
const repeated = () => node('list', 'list', [box('item')])
/** `use` of the component `cmp` (a box holding the form), and the boxes that condition. */
const used = (...more: Node[]): SiteDocument => {
  const d = withComponent(box('cr', [form()]))
  d.pages[0].root.children!.push(gated(), ...more)
  return d
}

test('another use under a condition cannot take over from the one removed', () => {
  const list = { ...repeated(), repeat }
  for (const parent of ['gated', 'item']) {
    refused(
      doc(box('wrap', [form()]), gated(), list),
      [make('wrap', 'c'), add(parent, 'u9', 'c'), remove('wrap')],
      'u9',
    )
    refused(used(list), [add(parent, 'u9', 'cmp'), remove('use')], 'u9')
  }
  // the same id again, under the condition
  refused(
    used(),
    [add('gated', 'u9', 'cmp'), remove('use'), add('gated', 'use', 'cmp')],
    'use',
  )
  // the form itself as the component
  refused(
    doc(form(), gated()),
    [make('fm', 'c'), add('gated', 'u9', 'c'), remove('fm')],
    'u9',
  )
  // detached, wrapped in a new component, and that one swapped under the condition
  refused(
    used(),
    [
      { op: 'detach', tree: T, id: 'use' },
      make('use', 'c2'),
      add('gated', 'u9', 'c2'),
      remove('use'),
    ],
    'u9',
  )
  // a component around the component
  refused(
    doc(box('wrap', [form()]), gated()),
    [
      make('wrap', 'c'),
      {
        op: 'add',
        tree: T,
        parent: 'homeroot',
        index: 0,
        node: {
          id: 'outer',
          kind: 'column',
          children: [{ id: 'in', kind: 'instance', component: 'c' }],
        },
      },
      make('outer', 'o'),
      add('gated', 'u9', 'o'),
      remove('wrap'),
      remove('outer'),
    ],
    'u9',
  )
})

test('a use that stays unconditioned keeps the form protected', () => {
  allowed(used(), [add('gated', 'u9', 'cmp')])
  // moved: a use in the header stands for the one removed
  allowed(used(), [
    add(used().header.id, 'u8', 'cmp', 'header'),
    add('gated', 'u9', 'cmp'),
    remove('use'),
  ])
  allowed(used(), [
    add('homeroot', 'u8', 'cmp'),
    add('gated', 'u9', 'cmp'),
    remove('use'),
  ])
  const both = used()
  both.pages[0].root.children![1].children = [
    { ...node('u9', 'instance'), component: 'cmp' },
  ]
  allowed(both, [
    { op: 'setProps', tree: T, id: 'gated', props: {}, name: 'G' },
  ])
  allowed(both, [remove('u9')])
  refused(both, [remove('use')], 'u9')
  allowed(both, [
    {
      op: 'setRequired',
      tree: { component: 'cmp' },
      id: 'fm',
      required: false,
    },
    remove('use'),
  ])
  // already only under a condition
  const only = withComponent(box('cr', [form('fm', { showIf: show })]))
  only.pages[0].root.children!.push(gated())
  allowed(only, [add('gated', 'u9', 'cmp'), remove('use')])
})

test('a new form may take the id of an opted-out form that was removed', () => {
  const again = {
    op: 'add',
    tree: T,
    parent: 'gated',
    index: 0,
    node: {
      id: 'fm',
      kind: 'form',
      children: [
        { id: 'new', kind: 'field', props: { name: 'name', label: 'N' } },
      ],
    },
  }
  allowed(doc(form('fm', { required: false }), gated()), [remove('fm'), again])
  allowed(doc(box('wrap', [form('fm', { required: false })]), gated()), [
    remove('wrap'),
    again,
  ])
  allowed(doc(form(), gated()), [optOut, remove('fm'), again])
})

test('removing a master left unused does not forget the form detached from it', () => {
  const detach = { op: 'detach', tree: T, id: 'use' }
  const d = withComponent(box('cr', [form()]))
  const { id } = allowed(d, [detach]).pages[0].root.children![0].children![0]
  refused(
    d,
    [detach, remove('fm', { component: 'cmp' }), bind(id, { showIf: show })],
    id,
  )
})

/** A form that only reuses an id: it must not stand for the one that had it. */
const stub = (parent: string, tree: unknown = T) => ({
  op: 'add',
  tree,
  parent,
  index: 0,
  node: {
    id: 'fm',
    kind: 'form',
    children: [
      { id: 'stubf', kind: 'field', props: { name: 'name', label: 'N' } },
    ],
  },
})

test('a new form under a freed id does not stand for the old one', () => {
  refused(
    doc(box('wrap', [form()]), gated()),
    [
      make('wrap', 'c'),
      stub('homeroot'),
      add('gated', 'u9', 'c'),
      remove('wrap'),
    ],
    'u9',
  )
  // the same with a part id freed in a master that detach left unused
  const d = withComponent(box('cr', [form()]))
  d.pages[0].root.children!.push(gated())
  const detach = { op: 'detach', tree: T, id: 'use' }
  const copy = allowed(d, [detach]).pages[0].root.children![0]
  refused(
    d,
    [
      detach,
      remove('fm', { component: 'cmp' }),
      stub('cr', { component: 'cmp' }),
      add('homeroot', 'u8', 'cmp'),
      make(copy.id, 'c2'),
      add('gated', 'u9', 'c2'),
      remove(copy.id),
    ],
    'u9',
  )
})

test('a required form cannot be left on a page that is off', () => {
  const off = (page: string) => ({ op: 'setPage', page, on: false })
  const d = twoPages([], [form()])
  refused(d, [off('about')], 'fm')
  // a page without the form can go off, and an opted-out form can
  allowed(twoPages([], [form('fm', { required: false })]), [off('about')])
  allowed(twoPages([form()], []), [off('about')])
  // a use of the form's component put on the off page does not stand for the one removed
  const c = withComponent(box('cr', [form()]))
  c.pages.push({ ...twoPages([], []).pages[1], on: false })
  refused(
    c,
    [
      {
        op: 'add',
        tree: { page: 'about' },
        parent: 'aboutroot',
        index: 0,
        node: { id: 'u2', kind: 'instance', component: 'cmp' },
      },
      { op: 'remove', tree: T, id: 'use' },
    ],
    'u2',
  )
})

test('a restore cannot put a required form back under a condition', async () => {
  const gatedForm = doc(box('gated', [form()], { showIf: show }))
  const out = (id: string) => move(id, 'homeroot')
  const req = (ops: unknown[], key: string, baseRevision: number) =>
    ({ site: 's', baseRevision, key, ops }) as never
  const store = memoryStore({ s: gatedForm })
  assert.ok((await apply(store, reg, req([out('fm')], 'a', 0))).ok)
  const r = await restore(store, reg, {
    site: 's',
    to: 0,
    baseRevision: 1,
    key: 'r',
  })
  assert.ok(!r.ok)
  assert.deepEqual(
    [
      r.problems.length,
      r.problems[0].code,
      r.problems[0].rule,
      r.problems[0].nodeId,
    ],
    [1, 'POLICY_VIOLATION', 'required', 'fm'],
  )
  assert.match(
    r.problems[0].message,
    /the revision to restore has it .* Restore another revision, or make the change with a write/,
  )
  const h = await store.head('s')
  assert.ok('revision' in h && h.revision === 1, 'nothing committed')
  // the key was not recorded: the same key with another request is a fresh restore, not a KEY_CONFLICT
  const again = await restore(store, reg, {
    site: 's',
    to: 1,
    baseRevision: 1,
    key: 'r',
  })
  assert.ok(again.ok)

  // opting out first does not help a restore, which brings the mark back; the write that the message names does it
  const optOut = { op: 'setRequired', tree: T, id: 'fm', required: false }
  assert.ok((await apply(store, reg, req([optOut], 'b', 2))).ok)
  assert.ok(
    !(
      await restore(store, reg, { site: 's', to: 0, baseRevision: 3, key: 'c' })
    ).ok,
  )
  assert.ok((await apply(store, reg, req([move('fm', 'gated')], 'd', 3))).ok)

  // allowed: a head that still holds it under a condition, and a restore to the head itself
  const kept = memoryStore({ s: gatedForm })
  assert.ok(
    (
      await apply(
        kept,
        reg,
        req(
          [{ op: 'setProps', tree: T, id: 'fmf', props: { label: 'Name' } }],
          'a',
          0,
        ),
      )
    ).ok,
  )
  assert.ok(
    (await restore(kept, reg, { site: 's', to: 0, baseRevision: 1, key: 'r' }))
      .ok,
  )
  assert.ok(
    (await restore(kept, reg, { site: 's', to: 2, baseRevision: 2, key: 'q' }))
      .ok,
  )
})

test('a restore cannot put a required field back under a condition', async () => {
  // revision 0 holds the field under a show condition; the head has it out
  const gatedField = doc({
    ...node('fm', 'form', [box('fw', [field()], { showIf: show })]),
  })
  const store = memoryStore({ s: gatedField })
  const out = { op: 'move', tree: T, id: 'fmf', parent: 'fm', index: 0 }
  assert.ok(
    (
      await apply(store, reg, {
        site: 's',
        baseRevision: 0,
        key: 'a',
        ops: [out],
      } as never)
    ).ok,
  )
  const r = await restore(store, reg, {
    site: 's',
    to: 0,
    baseRevision: 1,
    key: 'r',
  })
  assert.ok(!r.ok)
  assert.deepEqual(
    [r.problems.length, r.problems[0].rule, r.problems[0].nodeId],
    [1, 'required', 'fmf'],
  )
  assert.equal(
    r.problems[0].message,
    '"fmf" must stay on the page, but the revision to restore has it in repeated rows, under a show condition or on a page that is off, which can leave it out. Restore another revision, or make the change with a write, where a person can opt the field or its form out with setRequired false.',
  )
})

const dtl = (id: string, children: Node[] = [], props: object = {}): Node => ({
  ...node(id, 'details', children),
  props: { summary: 'More', ...props },
})
/** The problems of a batch, each as `[rule, nodeId]`: the batch is refused at the form and its field. */
const stays = (d: SiteDocument, ops: unknown[]) => {
  const out = run(d, ops)
  assert.ok(!out.ok, 'expected a refusal')
  assert.ok(
    out.problems.every(
      p => p.code === 'POLICY_VIOLATION' && p.rule === 'required',
    ),
    JSON.stringify(out.problems),
  )
  assert.deepEqual(
    out.problems.map(p => p.nodeId),
    ['fm', 'fmf'],
  )
  assert.match(out.problems[0].message, /closed details "d"/)
}

test('move of a required field into a closed details is refused, and the site is unchanged', async () => {
  const d = doc(form(), dtl('d'))
  stays(d, [move('fm', 'd')])
  // an open details, or one that never folds, is fine; so is an opted-out form
  allowed(doc(form(), dtl('d', [], { open: true })), [move('fm', 'd')])
  allowed(doc(form(), dtl('d', [], { foldOn: 'never' })), [move('fm', 'd')])
  allowed(doc(form('fm', { required: false }), dtl('d')), [move('fm', 'd')])
  // nothing is written
  const store = memoryStore({ s: d })
  const r = await apply(store, reg, {
    site: 's',
    baseRevision: 0,
    key: 'k',
    ops: [move('fm', 'd')],
  } as never)
  assert.ok(!r.ok)
  const h = await store.head('s')
  assert.ok('revision' in h && h.revision === 0, 'nothing committed')
})

test('a required field is also refused when added into a closed details, or when its details is closed', () => {
  stays(doc(dtl('d')), [
    {
      op: 'add',
      tree: T,
      parent: 'd',
      index: 0,
      node: form(),
    },
  ])
  stays(doc(dtl('d', [form()], { open: true })), [
    { op: 'setProps', tree: T, id: 'd', props: { open: false } },
  ])
  // opted out, the same moves are allowed
  allowed(doc(dtl('d', [form('fm', { required: false })], { open: true })), [
    { op: 'setProps', tree: T, id: 'd', props: { open: false } },
  ])
})
