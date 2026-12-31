import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  count,
  find,
  insert,
  move,
  parentOf,
  remove,
  replace,
  walk,
} from '../../src/document/index.ts'
import {
  blockIds,
  copyJson,
  localTarget,
  orderedChildren,
  refsTo,
  slotFor,
} from '../../src/document/tree.ts'
import type { Node } from '../../src/document/index.ts'
import { node as t } from '../kit.ts'

const page = t('root', 'free', [
  t('row', 'row', [t('a', 'text'), t('b', 'image')], {
    x: 0,
    y: 0,
    w: 24,
    h: 4,
    z: 0,
  }),
])

test('walk visits depth first with parents and depth', () => {
  const seen: string[] = []
  walk(page, (w, p, d) => seen.push(`${w.id}:${p?.id ?? '-'}:${d}`))
  assert.deepEqual(seen, ['root:-:0', 'row:root:1', 'a:row:2', 'b:row:2'])
  assert.equal(count(page), 4)
})

test('moving into a Free area writes a Free slot; into a Row a flow slot', () => {
  const moved = move(page, 'a', 'root', 1, { x: 3, y: 9 })
  assert.deepEqual(find(moved, 'a')!.slot, { x: 3, y: 9, w: 6, h: 4, z: 0 })
  assert.deepEqual(slotFor('row', t('z', 'text')), {
    grow: 0,
    align: 'stretch',
  })
  assert.equal(Object.keys(find(page, 'a')!.slot).length, 0, 'input unchanged')
})

test('a copied block gets <root>.<local> ids and resolves targets', () => {
  const look = t('sec', 'column', [t('title', 'text'), t('more', 'button')])
  look.children![1].props = { opens: 'title' }
  const copy = blockIds('s1', look)
  assert.deepEqual(
    copy.children!.map(c => c.id),
    ['s1.title', 's1.more'],
  )
  assert.equal(copy.children![1].props!.opens, 's1.title')
  assert.equal(localTarget(copy, 'title.props.level')!.node.id, 's1.title')
  assert.deepEqual(localTarget(copy, 'title.props.level')!.path, [
    'props',
    'level',
  ])
  assert.equal(localTarget(copy, 'nope.props.x'), null)
  assert.deepEqual(
    refsTo(copy, 's1.title').map(w => w.id),
    ['s1.more'],
  )
})

test('a #top link keeps meaning the page top; #other follows its node; a trigger target named top is still retargeted', () => {
  const look = t('sec', 'column', [
    t('top', 'text'),
    t('faq', 'text'),
    t('back', 'button'),
  ])
  look.children![2].props = { link: { url: '#top' }, viewAll: { url: '#faq' } }
  look.children![2].on = [{ on: 'click', do: { scrollTo: 'top' } }] as never
  const copy = blockIds('footer', look)
  assert.equal(copy.children![0].id, 'footer.top')
  const back = copy.children![2]
  assert.equal((back.props!.link as { url: string }).url, '#top')
  assert.equal((back.props!.viewAll as { url: string }).url, '#footer.faq')
  assert.equal((back.on![0].do as { scrollTo: string }).scrollTo, 'footer.top')
  // a trigger's goTo is a link too: #top stays the page top
  const go = t('sec', 'column', [t('top', 'text'), t('up', 'button')])
  go.children![1].on = [{ on: 'click', do: { goTo: { url: '#top' } } }] as never
  const moved = blockIds('footer', go).children![1]
  assert.deepEqual((moved.on![0].do as { goTo: unknown }).goTo, { url: '#top' })
})

test('a copied block never shares a style object between nodes', () => {
  const shared = { base: { color: 'muted' as const } }
  const look = t('sec', 'column', [t('one', 'text'), t('two', 'text')])
  look.children![0].style = shared
  look.children![1].style = shared
  const copy = blockIds('s1', look)
  assert.notStrictEqual(copy.children![0].style, copy.children![1].style)
  copy.children![0].style!.base!.hidden = true
  assert.equal(copy.children![1].style!.base!.hidden, undefined)
  assert.equal(Object.hasOwn(shared.base, 'hidden'), false)
})

test('copyJson copies as JSON does and shares nothing', () => {
  const x: unknown = JSON.parse('{"__proto__":{"a":1},"b":[null,{"c":""}]}')
  assert.equal(JSON.stringify(copyJson(x)), JSON.stringify(x))
  assert.equal(Object.getPrototypeOf(copyJson(x)), Object.prototype)
  const twice = { a: 1 }
  const copy = copyJson({ x: twice, y: twice, z: undefined })
  assert.notEqual(copy.x, copy.y)
  assert.deepEqual(Object.keys(copy), ['x', 'y'])
})

test('insert, remove, replace and parentOf leave the input alone', () => {
  assert.equal(parentOf(page, 'a')!.id, 'row')
  assert.equal(count(remove(page, 'a')), 3)
  assert.equal(
    find(insert(page, 'row', 0, t('n', 'text')), 'row')!.children![0].id,
    'n',
  )
  assert.equal(find(replace(page, 'b', t('c', 'icon')), 'c')!.kind, 'icon')
  assert.equal(count(page), 4)
})

test('an edit makes new only the nodes on the way to it', () => {
  const [row, side] = [
    t('row', 'row', [t('a', 'text'), t('b', 'text')]),
    t('side', 'column', [t('c', 'text')]),
  ]
  const root = t('root', 'column', [row, side])
  const was = JSON.stringify(root)
  for (const [out, ids] of [
    [replace(root, 'a', t('x', 'text')), ['x', 'b']],
    [remove(root, 'a'), ['b']],
    [insert(root, 'row', 1, t('x', 'text')), ['a', 'x', 'b']],
    [move(root, 'b', 'row', 0), ['b', 'a']],
  ] as const) {
    assert.deepEqual(
      out.children![0]!.children!.map(w => w.id),
      ids,
    )
    assert.equal(out.children![1], side)
    assert.equal(JSON.stringify(root), was)
  }
  assert.deepEqual(
    move(root, 'c', 'row', 2).children!.map(w => w.children!.length),
    [3, 0],
  )
})

test('refsTo also finds a trigger that points at the block', () => {
  const root = {
    id: 'r',
    kind: 'box',
    name: 'R',
    slot: {},
    children: [
      { id: 'dlg', kind: 'box', name: 'Dialog', slot: {} },
      {
        id: 'go',
        kind: 'button',
        name: 'Go',
        slot: {},
        on: [{ on: 'hover', do: { open: 'dlg' } }],
      },
      {
        id: 'set',
        kind: 'button',
        name: 'Set',
        slot: {},
        on: [{ on: 'click', do: { set: 'dlg', to: 'x' } }],
      },
    ],
  } as Node
  assert.deepEqual(
    refsTo(root, 'dlg').map(w => w.id),
    ['go'],
  )
})

test("localTarget resolves $root to the block's own root", () => {
  const root = t('r1', 'column', [t('r1.title', 'text')])
  assert.deepEqual(localTarget(root, '$root.showIf'), {
    node: root,
    path: ['showIf'],
  })
  assert.equal(localTarget(root, 'title.props.runs')?.node.id, 'r1.title')
  assert.equal(localTarget(root, 'missing.props.x'), null)
})

test("blockIds renames a look's local ids under the root id and keeps the tree's shape", () => {
  const look = t('work', 'column', [t('title', 'text')])
  const out = blockIds('abc', look)
  assert.equal(out.id, 'abc')
  assert.equal(out.children![0].id, 'abc.title')
  assert.equal(look.id, 'work')
})

test("a Free area's children read in spatial order", () => {
  const at = (id: string, x: number, y: number) =>
    t(id, 'text', undefined, { x, y, w: 4, h: 2, z: 0 })
  const free = t('f', 'free', [
    at('right', 10, 0),
    at('low', 0, 5),
    at('top', 0, 0),
  ])
  assert.deepEqual(
    orderedChildren(free).map(c => c.id),
    ['top', 'right', 'low'],
  )
})

test('a moved block keeps of its slot what the new parent takes', () => {
  const put = (kind: string, slot: Node['slot'], to: string) => {
    const child = { ...t('k', 'text'), slot } as Node
    const root = t('root', 'column', [t('from', kind, [child]), t('to', to)])
    return find(move(root, 'k', 'to', 0), 'k')!.slot
  }
  const flow = { grow: 3, basis: 'fill', align: 'center' } as const
  for (const to of ['row', 'column', 'list', 'form'])
    assert.deepEqual(put('row', flow, to), flow, to)
  assert.deepEqual(put('row', { grow: 2 }, 'column'), {
    grow: 2,
    align: 'stretch',
  })
  assert.deepEqual(put('grid', { cols: 2, rows: 3 }, 'grid'), {
    cols: 2,
    rows: 3,
  })
  assert.deepEqual(put('row', flow, 'grid'), { cols: 1, rows: 1 })
  assert.deepEqual(put('row', flow, 'box'), {})
  const area = {
    x: 2,
    y: 3,
    w: 5,
    h: 2,
    z: 1,
    phone: { x: 0, y: 0, w: 4, h: 2 },
  }
  assert.deepEqual(put('free', area, 'free'), area)
  assert.deepEqual(put('free', area, 'row'), { grow: 0, align: 'stretch' })
})
