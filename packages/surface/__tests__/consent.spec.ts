import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Component, Node, SurfaceOp } from '@culmjs/core'
import { LOOK } from '../../core/__tests__/kit.ts'
import { n, surfaceDoc } from '../../core/__tests__/surfaceKit.ts'
import { createSurface } from '../src/index.ts'
import type { SurfaceOptions } from '../src/index.ts'
import { home, NOTES_PLUGIN, P, registry, rows } from './kit.ts'

const TICKED =
  'Only the visitor ticks a required box: remove checked, or make the box not required.'
const BOUND = 'Only the visitor ticks a required box: remove the binding.'

const box = (props: object = {}, more: object = {}): Node =>
  n('agree', 'field', {
    props: {
      name: 'message',
      key: 'agree',
      label: 'I agree',
      input: 'checkbox',
      ...props,
    },
    ...more,
  })
const form = (...children: Node[]) => n('f', 'form', { children })
/** A row's own data ticks it: `done` is what the rows hold. */
const bound = (props: object = {}) =>
  n('l', 'list', {
    repeat: { source: 'tasks' },
    children: [
      n('row', 'column', {
        children: [
          form(
            box(props, { bind: { checked: { from: 'item', field: 'done' } } }),
          ),
        ],
      }),
    ],
  })

const create = (more: object) =>
  createSurface({
    registry: registry(),
    profile: P,
    id: 's1',
    ...more,
  } as SurfaceOptions)
type Said = { ok: true } | { ok: false; problems: object[] }
const says = (r: Said, message: string, path: string, nodeId = 'agree') => {
  assert.ok(!r.ok)
  assert.deepEqual(
    // a change also names its op
    r.problems.map(p => ({ ...p, op: undefined })),
    [
      {
        code: 'POLICY_VIOLATION',
        message,
        rule: 'surface.consent',
        nodeId,
        path,
        op: undefined,
      },
    ],
  )
}

test('a stored surface with a required box that starts ticked, or that data ticks, is not opened', () => {
  for (const input of ['checkbox', 'switch'])
    says(
      create({
        document: surfaceDoc(
          form(box({ input, required: true, checked: true })),
        ),
      }),
      TICKED,
      'props.checked',
    )
  const data = rows(['a', 'A'])
  says(
    create({ document: surfaceDoc(bound({ required: true })), data }),
    BOUND,
    'bind.checked',
  )
  for (const fine of [
    form(box({ checked: true })),
    form(box({ required: true })),
  ])
    assert.ok(create({ document: surfaceDoc(fine) }).ok)
})

test('no change of an open surface makes one, whatever sets the second of the two', () => {
  const open = (...children: Node[]) => {
    const r = create({ document: surfaceDoc(...children) })
    assert.ok(r.ok, JSON.stringify(r))
    return r.surface
  }
  const change = (start: Node[], ...ops: object[]) => {
    const s = open(...start)
    const r = s.apply(ops as SurfaceOp[])
    says(r, TICKED, 'props.checked')
    assert.equal(s.state().revision, 0, 'nothing of it is kept')
  }
  const bad = form(box({ required: true, checked: true }))
  const set = (props: object) => ({
    op: 'setProps',
    tree: home,
    id: 'agree',
    props,
  })
  const add = { op: 'add', tree: home, parent: 'homeroot', index: 0, node: bad }
  change([], add)
  change([form(box({ required: true }))], set({ checked: true }))
  change([form(box({ checked: true }))], set({ required: true }))
  change([form(box())], { op: 'remove', tree: home, id: 'f' }, add)
})

test('the lines a model writes are refused the same way', () => {
  const lines = {
    outline:
      'form.f\n field.agree name=message key=agree input=checkbox required checked I agree\n',
    core: `${JSON.stringify({ op: 'add', tree: home, parent: 'homeroot', index: 0, node: form(box({ required: true, checked: true })) })}\n`,
  }
  for (const spelling of ['outline', 'core'] as const) {
    const r = create({ look: structuredClone(LOOK) })
    assert.ok(r.ok)
    const s = r.surface.stream({ spelling })
    const did = [...s.write(lines[spelling]).lines, ...s.close().lines]
    assert.equal(did.length, 1)
    says(
      did[0]! as Said,
      spelling === 'outline' ? `${TICKED} (line 2)` : TICKED,
      'props.checked',
    )
    assert.equal(r.surface.state().revision, 0)
  }
})

test('a use of a piece cannot make one either, and a piece that is one is refused', () => {
  const piece = (props: object): Component => ({
    id: 'ask',
    name: 'Ask',
    root: form(box(props)),
    props: [],
    variants: [],
  })
  const use = (props: object) =>
    n('u', 'instance', {
      component: 'ask',
      overrides: { agree: { props } },
    } as never)
  const make = (own: object, over: object) =>
    create({
      profile: { ...P, pieces: ['ask'] },
      pieces: [piece(own)],
      document: surfaceDoc(use(over)),
    })
  assert.ok(make({ checked: true }, { label: 'Yes' }).ok)
  for (const r of [
    make({ checked: true }, { required: true }),
    make({ required: true }, { checked: true }),
    make({ required: true, checked: true }, {}),
  ]) {
    assert.ok(!r.ok)
    assert.ok(
      r.problems.every(p => p.message === TICKED && p.path === 'props.checked'),
      JSON.stringify(r.problems),
    )
  }
})

test('a plug-in block whose default would tick a required box leaves it empty, and its setting cannot tick it', () => {
  const reg = registry()
  const tick = (checked: boolean) => ({
    write: { 'agree.props.checked': checked },
  })
  reg.use({
    ...NOTES_PLUGIN,
    name: 'asks',
    blocks: [
      {
        id: 'ask',
        version: 1,
        name: 'Ask',
        category: 'utility',
        looks: [
          {
            id: 'default',
            name: 'Default',
            tree: n('root', 'column', {
              children: [form(box({ required: true }))],
            }),
          },
        ],
        settings: [
          {
            key: 'start',
            label: 'Starts',
            type: 'select',
            options: ['yes', 'no'].map(value => ({ label: value, value })),
            actions: [
              {
                do: 'choose',
                options: { yes: tick(true), no: tick(false) },
                default: 'yes',
              },
            ],
          },
        ],
      },
    ],
  })
  const r = create({
    registry: reg,
    profile: { ...P, blocks: ['ask'] },
    document: surfaceDoc(),
  })
  assert.ok(r.ok, JSON.stringify(r))
  const s = r.surface
  const put = s.apply([
    {
      op: 'insertBlock',
      tree: home,
      parent: 'homeroot',
      index: 0,
      block: 'ask',
      look: 'default',
      id: 'b',
    },
  ] as SurfaceOp[])
  assert.ok(put.ok, JSON.stringify(put))
  // neither the document nor what the host is sent says that it is ticked
  assert.match(JSON.stringify(s.state().document), /"required":true/)
  for (const x of [s.state().document, s.snapshot().nodes])
    assert.doesNotMatch(JSON.stringify(x), /"checked"/)
  const set = s.apply([
    { op: 'setBlockSetting', tree: home, id: 'b', key: 'start', value: 'yes' },
  ] as SurfaceOp[])
  says(set, TICKED, 'props.checked', 'b.agree')
})

test('a required box in a form that a state, a row, a width or the layout can hide opens the surface with a notice, once', () => {
  const says = (by: string) =>
    `The required box "I agree" can be hidden by ${by}. While it is hidden its form cannot be sent, and nothing says why. Hide the whole form instead, or keep the box shown.`
  const hidden = (state: string, is: string, dark = false) => ({
    style: {
      when: [
        { state, is, decl: {}, [dark ? 'dark' : 'decl']: { hidden: true } },
      ] as object[],
    },
  })
  const more = [{ name: 'more', values: 'on-off', initial: 'off' }]
  const inRows = (...children: Node[]) =>
    n('l', 'list', {
      repeat: { source: 'tasks' },
      children: [n('row', 'column', { children })],
    })
  const told = (node: Node) => {
    const r = create({
      document: surfaceDoc(node),
      data: rows(['a', 'A'], ['b', 'B']),
    })
    assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
    // the id in the document, not a row's copy
    for (const x of r.notices ?? []) assert.equal(x.nodeId, 'agree')
    return r.notices?.map(x => [x.rule, x.path, x.message])
  }
  const told1 = (by: string) => [
    ['surface.consent', 'props.required', says(by)],
  ]
  const must = { required: true }
  assert.deepEqual(
    told(inRows(form(box(must, hidden('item.title', 'A'))))),
    told1('"item.title"'),
  )
  assert.deepEqual(
    told(inRows(form(box(must, hidden('item.title', 'A', true))))),
    told1('"item.title"'),
  )
  assert.deepEqual(
    told({
      ...form(
        n('c', 'column', { children: [box(must)], ...hidden('more', 'on') }),
      ),
      state: more,
    } as Node),
    told1('"more"'),
  )
  for (const [style, by] of [
    [{ atWidth: [{ min: 300, decl: { hidden: true } }] }, 'a width'],
    [
      { phone: { hidden: true } },
      P.layout === 'phone' && 'its layout or scheme',
    ],
    [{ base: { hidden: true } }, 'its layout or scheme'],
    [{ dark: { hidden: true } }, 'its layout or scheme'],
    [{ print: { hidden: true } }, false],
  ] as const)
    for (const child of [
      box(must, { style }),
      n('c', 'column', { style, children: [box(must)] } as never),
    ]) {
      const node = { ...form(child), style: { base: { queryWidth: true } } }
      assert.deepEqual(told(node as Node), by ? told1(by) : undefined)
    }
  // a box nobody has to tick, one that always shows, and a form that is hidden whole
  assert.equal(
    told(inRows(form(box({}, hidden('item.title', 'A'))))),
    undefined,
  )
  assert.equal(told(form(box(must))), undefined)
  assert.equal(
    told(inRows({ ...form(box(must)), ...hidden('item.title', 'A') } as Node)),
    undefined,
  )
})

test('a question that a state hides while its form can still be sent gets a notice', () => {
  const told = (...children: Node[]) => {
    const r = create({
      document: surfaceDoc({
        ...form(...children),
        state: [{ name: 'step', values: ['one', 'two'], initial: 'one' }],
      } as Node),
    })
    assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
    return r.notices?.map(x => [x.rule, x.nodeId, x.path])
  }
  const step = (id: string, not: string, ...children: Node[]) =>
    n(id, 'column', {
      style: { when: [{ state: 'step', is: not, decl: { hidden: true } }] },
      children,
    } as never)
  const ask = (more: object = {}) =>
    n('name', 'field', {
      props: { name: 'name', key: 'name', label: 'Name' },
      ...more,
    })
  const send = n('send', 'button', { props: { label: 'Send' } })
  const said = [['surface.steps', 'name', 'style.when']]
  assert.deepEqual(told(step('s1', 'two', ask()), send), said)
  assert.deepEqual(
    told(step('s1', 'two', ask()), step('s2', 'one', send)),
    said,
  )
  // shown with its button, always shown, or told on each change
  assert.equal(told(step('s1', 'two', ask(), send)), undefined)
  assert.equal(told(ask(), step('s2', 'one', send)), undefined)
  assert.equal(
    told(
      step(
        's1',
        'two',
        ask({ action: { name: 'named', description: 'Tell the name' } }),
      ),
      send,
    ),
    undefined,
  )
})
