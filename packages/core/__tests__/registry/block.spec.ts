import assert from 'node:assert/strict'
import { test } from 'node:test'
import { find } from '../../src/document/index.ts'
import type { Node, Run } from '../../src/document/index.ts'
import {
  applySetting,
  createRegistry,
  insertBlock,
  isAsInserted,
  readSettings,
} from '../../src/registry/index.ts'
import type { BlockDef, Setting, SettingFn } from '../../src/registry/index.ts'
import { DEMO, DEMO_PLUGIN, demoTree, sampleRegistry } from '../kit.ts'

const reg = sampleRegistry()
const inserted = (): Node => {
  const r = insertBlock(reg, 'demo', 'default', 'abc')
  assert.ok(r.ok)
  return r.root
}
const applied = (
  root: Node,
  key: string,
  v: Parameters<typeof applySetting>[3],
) => {
  const r = applySetting(reg, root, key, v)
  assert.ok(r.ok)
  return r.root
}

test('insertBlock renames ids under the root id, tags the origin, and leaves the look alone', () => {
  const r = insertBlock(reg, 'demo', 'default', 'abc')
  assert.ok(r.ok)
  assert.equal(r.root.id, 'abc')
  assert.ok(find(r.root, 'abc.title'))
  assert.deepEqual(r.root.origin, {
    block: 'demo',
    version: 1,
    look: 'default',
  })
  assert.equal(DEMO.looks[0].tree.origin, undefined)
  assert.equal(DEMO.looks[0].tree.id, 'root')
})

test('an unknown block or look is refused with UNKNOWN_BLOCK and the allowed values', () => {
  const a = insertBlock(reg, 'nope', 'default', 'abc')
  const b = insertBlock(reg, 'demo', 'nope', 'abc')
  assert.ok(!a.ok && !b.ok)
  assert.equal(a.problems[0].code, 'UNKNOWN_BLOCK')
  assert.deepEqual(a.problems[0].allowed, ['demo'])
  assert.equal(b.problems[0].code, 'UNKNOWN_BLOCK')
  assert.deepEqual(b.problems[0].allowed, ['default'])
})

test('onInsert supplies the tree when the block has one', () => {
  const extra: BlockDef = {
    ...DEMO,
    id: 'extra',
    onInsert: () => {
      const t = demoTree()
      t.children!.push({ id: 'more', kind: 'text', name: 'More', slot: {} })
      return t
    },
  }
  const r = createRegistry()
  r.use({
    ...DEMO_PLUGIN,
    name: 'extra',
    blocks: [extra],
    sources: [],
    settingFns: {},
  })
  const out = insertBlock(r, 'extra', 'default', 'abc')
  assert.ok(out.ok)
  assert.ok(find(out.root, 'abc.more'))
  assert.equal(out.root.origin!.block, 'extra')
})

test('every setting reads back the value just applied', () => {
  let root = inserted()
  for (const [k, v] of [
    ['heading', 'New'],
    ['limit', 3],
    ['hidenote', false],
  ] as const) {
    root = applied(root, k, v)
    assert.equal(readSettings(reg, root)[k], v)
  }
})

test('a switch that was never written reads its default', () => {
  assert.equal(readSettings(reg, inserted()).hidenote, true)
})

test('applying a setting leaves its input alone', () => {
  const root = inserted()
  const before = structuredClone(root)
  applied(root, 'heading', 'X')
  assert.deepEqual(root, before)
})

test('a number is clamped to its limits', () => {
  const root = inserted()
  assert.equal(readSettings(reg, applied(root, 'limit', 999)).limit, 200)
  assert.equal(readSettings(reg, applied(root, 'limit', -5)).limit, 1)
})

test('a switch with invert writes the opposite', () => {
  assert.equal(
    find(applied(inserted(), 'hidenote', false), 'abc.note')!.style!.base!
      .hidden,
    true,
  )
})

test('editing a text turns its sample mark to false and drops chrome', () => {
  const root = inserted()
  find(root, 'abc.title')!.props!.chrome = true
  const props = find(applied(root, 'heading', 'Mine'), 'abc.title')!.props!
  assert.equal(props.sample, false)
  assert.equal('chrome' in props, false)
})

test('writing the same text again leaves the sample mark and chrome alone', () => {
  const root = inserted()
  find(root, 'abc.title')!.props!.chrome = true
  const props = find(applied(root, 'heading', 'Old'), 'abc.title')!.props!
  assert.equal(props.sample, true)
  assert.equal(props.chrome, true)
})

// A registry whose `demo` block has these settings (and `mut`, a function that mutates its argument).
const mut: SettingFn = {
  read: () => undefined,
  apply(root) {
    root.name = 'Mutated'
    return root
  },
}
function regWith(settings: Setting[]) {
  const r = createRegistry()
  r.use({
    ...DEMO_PLUGIN,
    blocks: [{ ...DEMO, settings }],
    settingFns: { mut },
  })
  const t = insertBlock(r, 'demo', 'default', 'abc')
  assert.ok(t.ok)
  return { r, root: t.root }
}

test('a wrong type, an unknown key, and a tree with no origin are refused with INVALID_NODE', () => {
  const { r: lr, root: lroot } = regWith([
    {
      key: 'site',
      label: 'Site',
      type: 'link',
      actions: [{ do: 'set', path: 'title.props.href' }],
    },
  ])
  const nul = applySetting(lr, lroot, 'site', null as never)
  assert.ok(!nul.ok)
  assert.equal(nul.problems[0].code, 'INVALID_NODE')
  const root = inserted()
  for (const r of [
    applySetting(reg, root, 'limit', 'many'),
    applySetting(reg, root, 'nope', 1),
    applySetting(reg, { ...root, origin: undefined }, 'limit', 1),
  ]) {
    assert.ok(!r.ok)
    assert.equal(r.problems[0].code, 'INVALID_NODE')
  }
})

test('a setting function is called, and a missing one is refused', () => {
  const root = applied(inserted(), 'upper', 'shout')
  assert.equal((find(root, 'abc.title')!.props!.runs as Run[])[0].text, 'SHOUT')
  assert.equal(readSettings(reg, root).upper, 'SHOUT')
  const bare = createRegistry()
  bare.use({ ...DEMO_PLUGIN, settingFns: undefined })
  const r = applySetting(bare, root, 'upper', 'x')
  assert.ok(!r.ok)
  assert.equal(r.problems[0].code, 'INVALID_NODE')
  assert.match(r.problems[0].message, /upper/)
})

test('a cleared textarea hides what show names, and text shows it again', () => {
  const { r, root } = regWith([
    {
      key: 'body',
      label: 'Body',
      type: 'textarea',
      actions: [
        { do: 'set', path: 'note.props.runs' },
        { do: 'show', nodes: ['note'] },
      ],
    },
  ])
  const cleared = applySetting(r, root, 'body', '')
  assert.ok(cleared.ok)
  assert.equal(find(cleared.root, 'abc.note')!.style!.base!.hidden, true)
  const filled = applySetting(r, cleared.root, 'body', 'hi')
  assert.ok(filled.ok)
  assert.equal(find(filled.root, 'abc.note')!.style?.base?.hidden, undefined)
})

test("a change to runs made by any action marks the text as the owner's", () => {
  const { r, root } = regWith([
    {
      key: 'tone',
      label: 'Tone',
      type: 'select',
      options: [{ label: 'A', value: 'a' }],
      actions: [
        {
          do: 'choose',
          default: '',
          options: { a: { write: { 'title.props.runs': [{ text: 'A' }] } } },
        },
      ],
    },
  ])
  const out = applySetting(r, root, 'tone', 'a')
  assert.ok(out.ok)
  assert.equal(find(out.root, 'abc.title')!.props!.sample, false)
})

test('a setting function gets a copy, so it cannot change the input', () => {
  const { r, root } = regWith([
    { key: 'm', label: 'M', type: 'text', fn: 'mut' },
  ])
  const out = applySetting(r, root, 'm', 'x')
  assert.ok(out.ok)
  assert.equal(out.root.name, 'Mutated')
  assert.equal(root.name, 'Demo')
})

test("isAsInserted ignores the root's slot, which placing the block in a parent sets", () => {
  for (const slot of [
    { grow: 0, align: 'stretch' },
    { cols: 1, rows: 1 },
    { x: 0, y: 0, w: 6, h: 4, z: 0 },
  ]) {
    const placed: Node = { ...inserted(), slot: slot as never }
    assert.equal(isAsInserted(reg, placed), true)
  }
})

test('isAsInserted ignores the findings a node accepts, which change nothing on the page', () => {
  const root: Node = JSON.parse(JSON.stringify(inserted()))
  root.accept = { overlap: 'why' }
  root.children![0]!.accept = { contrast: 'why' }
  assert.equal(isAsInserted(reg, root), true)
  assert.ok(root.accept && root.children![0]!.accept)
})

test('isAsInserted is true for an inserted block, also after setBlockSetting-style changes of its settings; false after a style change, and when origin.version is not the block version', () => {
  const root = inserted()
  assert.equal(isAsInserted(reg, root), true)
  const t = applied(root, 'heading', 'Other words')
  assert.equal(isAsInserted(reg, t), true)
  const styled: Node = JSON.parse(JSON.stringify(root))
  styled.style = { base: { gap: 3 } }
  assert.equal(isAsInserted(reg, styled), false)
  const old: Node = JSON.parse(JSON.stringify(root))
  old.origin = { ...old.origin!, version: 0 }
  assert.equal(isAsInserted(reg, old), false)
  const gone: Node = JSON.parse(JSON.stringify(root))
  gone.children = gone.children!.slice(0, -1)
  assert.equal(isAsInserted(reg, gone), true)
  const added: Node = JSON.parse(JSON.stringify(root))
  added.children!.push({ id: 'x', kind: 'box', name: 'x', slot: {} })
  assert.equal(isAsInserted(reg, added), false)
  assert.equal(isAsInserted(reg, { ...root, origin: undefined }), false)
})

test('isAsInserted never deletes through a prototype, whatever path a setting names', () => {
  const hostile: BlockDef = {
    ...DEMO,
    id: 'hostile',
    settings: [
      {
        key: 'x',
        label: 'X',
        type: 'text',
        actions: [
          { do: 'set', path: 'title.__proto__.toString' },
          { do: 'set', path: 'title.constructor.prototype.valueOf' },
        ],
      },
    ],
  }
  const r = createRegistry()
  try {
    r.use({
      ...DEMO_PLUGIN,
      name: 'hostile',
      blocks: [hostile],
      sources: [],
      settingFns: {},
    })
  } catch {
    return // a registry that refuses the path is safe too
  }
  const out = insertBlock(r, 'hostile', 'default', 'abc')
  assert.ok(out.ok)
  const { toString, valueOf } = Object.prototype
  isAsInserted(r, out.root)
  assert.equal(Object.prototype.toString, toString)
  assert.equal(Object.prototype.valueOf, valueOf)
})

test('readSettings ignores prototype keys and never mutates the returned object prototype', () => {
  const { r, root } = regWith([
    {
      key: '__proto__',
      label: 'Proto',
      type: 'link',
      actions: [{ do: 'set', path: 'title.props.runs' }],
    },
    {
      key: 'constructor',
      label: 'Ctor',
      type: 'text',
      actions: [{ do: 'set', path: 'title.props.runs.0.text' }],
    },
    {
      key: 'prototype',
      label: 'P',
      type: 'text',
      actions: [{ do: 'set', path: 'title.props.runs.0.text' }],
    },
    {
      key: 'ok',
      label: 'Ok',
      type: 'text',
      actions: [{ do: 'set', path: 'title.props.runs.0.text' }],
    },
  ])
  const read = readSettings(r, root)
  assert.equal(Object.getPrototypeOf(read), Object.prototype)
  assert.equal(Object.hasOwn(read, '__proto__'), false)
  assert.equal(Object.hasOwn(read, 'constructor'), false)
  assert.equal(Object.hasOwn(read, 'prototype'), false)
  assert.equal(read.ok, 'Old')
})

test('isAsInserted refuses wholesale style/props/children drops and identity paths', () => {
  for (const path of [
    'title.style',
    'title.style.base',
    'title.props',
    '$root.children',
    'title.id',
    'title.kind',
    '$root.origin',
  ]) {
    const { r, root } = regWith([
      {
        key: 'wide',
        label: 'Wide',
        type: 'text',
        actions: [{ do: 'set', path }],
      },
    ])
    const edited: Node = JSON.parse(JSON.stringify(root))
    if (path.startsWith('title.style'))
      find(edited, 'abc.title')!.style = { base: { size: 99 } }
    else if (path === 'title.props')
      find(edited, 'abc.title')!.props = {
        level: 'h6',
        runs: [{ text: 'Hijack' }],
      }
    else if (path === '$root.children')
      edited.children!.push({ id: 'extra', kind: 'box', name: 'E', slot: {} })
    else if (path === 'title.id') find(edited, 'abc.title')!.id = 'abc.renamed'
    else if (path === 'title.kind')
      (find(edited, 'abc.title') as unknown as Record<string, unknown>).kind =
        'box'
    else if (path === '$root.origin')
      edited.origin = { ...edited.origin!, look: 'other' }
    assert.equal(isAsInserted(r, edited), false, path)
  }
})

test('isAsInserted rejects unhiding a shipped-hidden node unless a show setting owns it', () => {
  const hiddenTree = () => {
    const t = demoTree()
    t.children![2]!.style = { base: { hidden: true } }
    return t
  }
  const withHidden = (settings: Setting[]) => {
    const r = createRegistry()
    r.use({
      ...DEMO_PLUGIN,
      blocks: [
        {
          ...DEMO,
          looks: [{ id: 'default', name: 'Default', tree: hiddenTree() }],
          settings,
        },
      ],
    })
    const out = insertBlock(r, 'demo', 'default', 'abc')
    assert.ok(out.ok)
    return { r, root: out.root }
  }
  // No show setting: keeping hidden is true, unhiding is false, hiding a visible node is true
  const plain = withHidden([])
  assert.equal(isAsInserted(plain.r, plain.root), true)
  const unhidden: Node = JSON.parse(JSON.stringify(plain.root))
  delete find(unhidden, 'abc.note')!.style!.base!.hidden
  assert.equal(isAsInserted(plain.r, unhidden), false)
  const unhiddenFalse: Node = JSON.parse(JSON.stringify(plain.root))
  find(unhiddenFalse, 'abc.note')!.style!.base!.hidden = false
  assert.equal(isAsInserted(plain.r, unhiddenFalse), false)
  const hidVisible: Node = JSON.parse(JSON.stringify(plain.root))
  find(hidVisible, 'abc.title')!.style = { base: { hidden: true } }
  assert.equal(isAsInserted(plain.r, hidVisible), true)

  // With a show setting owning `note`: unhiding via the setting stays as inserted
  const shown = withHidden([
    {
      key: 'body',
      label: 'Body',
      type: 'text',
      actions: [
        { do: 'set', path: 'note.props.runs' },
        { do: 'show', nodes: ['note'] },
      ],
    },
  ])
  const revealed = applySetting(shown.r, shown.root, 'body', 'Shown')
  assert.ok(revealed.ok)
  assert.equal(isAsInserted(shown.r, revealed.root), true)
})

test('isAsInserted validates set/choose values against setting bounds and options', () => {
  // number min/max and select options on set
  const { r, root } = regWith([
    {
      key: 'size',
      label: 'Size',
      type: 'number',
      min: 14,
      max: 24,
      actions: [{ do: 'set', path: 'title.style.base.size' }],
    },
    {
      key: 'align',
      label: 'Align',
      type: 'select',
      options: [
        { label: 'Start', value: 'start' },
        { label: 'Center', value: 'center' },
      ],
      actions: [{ do: 'set', path: 'title.style.base.textAlign' }],
    },
    {
      key: 'layout',
      label: 'Layout',
      type: 'select',
      options: [
        { label: 'Compact', value: 'compact' },
        { label: 'Airy', value: 'airy' },
      ],
      actions: [
        {
          do: 'choose',
          default: 'compact',
          options: {
            compact: {
              write: {
                'list.style.base.gap': 8,
                'list.style.base.padding': 8,
              },
            },
            airy: {
              write: {
                'list.style.base.gap': 24,
                'list.style.base.padding': 24,
              },
            },
          },
        },
      ],
    },
  ])
  const okNum = applySetting(r, root, 'size', 18)
  assert.ok(okNum.ok)
  assert.equal(isAsInserted(r, okNum.root), true)
  const overNum: Node = JSON.parse(JSON.stringify(root))
  find(overNum, 'abc.title')!.style = { base: { size: 99 } }
  assert.equal(isAsInserted(r, overNum), false)

  const okSel = applySetting(r, root, 'align', 'center')
  assert.ok(okSel.ok)
  assert.equal(isAsInserted(r, okSel.root), true)
  const badSel: Node = JSON.parse(JSON.stringify(root))
  find(badSel, 'abc.title')!.style = { base: { textAlign: 'end' } }
  assert.equal(isAsInserted(r, badSel), false)

  const okChoose = applySetting(r, root, 'layout', 'airy')
  assert.ok(okChoose.ok)
  assert.equal(isAsInserted(r, okChoose.root), true)
  const mixedChoose: Node = JSON.parse(JSON.stringify(okChoose.root))
  find(mixedChoose, 'abc.list')!.style = { base: { gap: 24, padding: 8 } }
  assert.equal(isAsInserted(r, mixedChoose), false)
  const bogusChoose: Node = JSON.parse(JSON.stringify(okChoose.root))
  find(bogusChoose, 'abc.list')!.style = { base: { gap: 100, padding: 24 } }
  assert.equal(isAsInserted(r, bogusChoose), false)
})

test('isAsInserted preserves filter setting edits and rejects invalid filter edits', () => {
  const { r, root } = regWith([
    {
      key: 'kind',
      label: 'Kind',
      type: 'select',
      options: [
        { label: 'All', value: '' },
        { label: 'News', value: 'news' },
      ],
      actions: [{ do: 'filter', list: 'list', field: 'kind' }],
    },
  ])
  const filtered = applySetting(r, root, 'kind', 'news')
  assert.ok(filtered.ok)
  assert.equal(isAsInserted(r, filtered.root), true)
  const cleared = applySetting(r, filtered.root, 'kind', '')
  assert.ok(cleared.ok)
  assert.equal(isAsInserted(r, cleared.root), true)

  const badVal: Node = JSON.parse(JSON.stringify(root))
  find(badVal, 'abc.list')!.repeat!.filter = { field: 'kind', is: 'other' }
  assert.equal(isAsInserted(r, badVal), false)

  const badField: Node = JSON.parse(JSON.stringify(root))
  find(badField, 'abc.list')!.repeat!.filter = { field: 'wrong', is: 'news' }
  assert.equal(isAsInserted(r, badField), false)
})

test("a plug-in's block accepts no finding: not in a look, from onInsert, or through a setting; what the site accepted stays", () => {
  const why = { contrast: 'why' }
  const plugin = (block: Partial<BlockDef>, fns: Record<string, SettingFn>) => {
    const r = createRegistry()
    r.use({
      ...DEMO_PLUGIN,
      name: 'extra',
      blocks: [{ ...DEMO, id: 'extra', ...block }],
      sources: [],
      settingFns: fns,
    })
    return r
  }
  const tree = demoTree()
  tree.children![0]!.accept = why
  assert.throws(
    () => plugin({ looks: [{ ...DEMO.looks[0]!, tree }] }, {}),
    /block "extra" has a look "default" whose ".*" accepts findings, which only a site may/,
  )
  const r = plugin(
    {
      onInsert: () => ({ ...demoTree(), accept: why }),
      settings: [
        { key: 'k', label: 'K', type: 'text', fn: 'quiet' } as Setting,
      ],
    },
    {
      quiet: {
        read: () => 'x',
        apply: root => ({ ...root, accept: { overlap: 'why' } }),
      } as SettingFn,
    },
  )
  const out = insertBlock(r, 'extra', 'default', 'abc')
  assert.ok(out.ok)
  assert.equal(out.root.accept, undefined)
  assert.equal(isAsInserted(r, out.root), true)
  const set = (root: Node) => {
    const x = applySetting(r, root, 'k', 'v')
    assert.ok(x.ok, JSON.stringify(x))
    return x.root.accept
  }
  assert.equal(set(out.root), undefined)
  assert.deepEqual(set({ ...out.root, accept: why }), why)
})

/** A chart in small: a function draws one box per number, as tall as the number. */
const BARS: SettingFn = {
  read: root =>
    find(root, `${root.id}.bars`)!
      .children!.map(c => (c.style!.base!.height as { n: number }).n)
      .join(','),
  apply(root, value) {
    if (value === '') throw new Error('no data')
    find(root, `${root.id}.bars`)!.children = String(value)
      .split(',')
      .map((v, i) => ({
        id: `${root.id}.bar${i}`,
        kind: 'box',
        name: 'Bar',
        slot: {},
        style: { base: { height: { n: Number(v), unit: 'px' } } },
      }))
    return root
  },
}
const chart = (fns: Record<string, SettingFn> = { bars: BARS }) => {
  const tree = demoTree()
  tree.children!.push({
    id: 'bars',
    kind: 'row',
    name: 'Bars',
    slot: {},
    children: [
      {
        id: 'bar0',
        kind: 'box',
        name: 'Bar',
        slot: {},
        style: { base: { height: { n: 40, unit: 'px' } } },
      },
    ],
  })
  const r = createRegistry()
  r.use({
    ...DEMO_PLUGIN,
    settingFns: fns,
    blocks: [
      {
        ...DEMO,
        looks: [{ id: 'default', name: 'Default', tree }],
        settings: [
          ...DEMO.settings.filter(s => !s.fn),
          ...Object.keys(fns).map(fn => ({
            key: fn,
            label: fn,
            type: 'text' as const,
            fn,
          })),
        ],
      },
    ],
  })
  const out = insertBlock(r, 'demo', 'default', 'abc')
  assert.ok(out.ok)
  const set = (root: Node, key: string, v: string) => {
    const s = applySetting(r, root, key, v)
    assert.ok(s.ok, JSON.stringify(s))
    return s.root
  }
  return { r, root: out.root, set }
}

test('isAsInserted follows a setting made with a function, and still sees what was changed by hand', () => {
  const { r, root, set } = chart()
  const own = set(root, 'bars', '10,20,30')
  assert.equal(isAsInserted(r, own), true)
  assert.equal(isAsInserted(r, set(own, 'heading', 'Mine')), true)
  assert.equal(isAsInserted(r, set(own, 'bars', '40')), true, 'and back again')

  const painted: Node = JSON.parse(JSON.stringify(own))
  find(painted, 'abc.bar1')!.style!.base!.bg = 'brand'
  assert.equal(isAsInserted(r, painted), false, 'a bar painted by hand')
  const extra: Node = JSON.parse(JSON.stringify(own))
  extra.children!.push({ id: 'x', kind: 'box', name: 'x', slot: {} })
  assert.equal(isAsInserted(r, extra), false, 'a block added by hand')
})

test('isAsInserted asks a setting function only when the plain copy differs, and one that gives no node is no setting', () => {
  // as `cols` of a chart: read from what is there, so a part the owner removed by hand reads as another value
  const count: SettingFn = {
    read: root => String(find(root, `${root.id}.bars`)!.children!.length),
    apply(root, value) {
      find(root, `${root.id}.bars`)!.style = {
        base: { cols: Number(value) },
      } as never
      return root
    },
  }
  const { r, root } = chart({ count })
  const less: Node = JSON.parse(JSON.stringify(root))
  find(less, 'abc.bars')!.children = []
  assert.equal(isAsInserted(r, less), true, 'a part may be removed')

  const loop = { id: 'abc', kind: 'column', children: [] as unknown[] }
  loop.children.push(loop)
  for (const given of [
    undefined,
    null,
    5,
    'x',
    { id: 'abc', kind: 'column', children: 'x' },
    loop,
  ]) {
    // it reads another value from a changed block, so `apply` is asked
    const odd = chart({
      odd: {
        read: root => root.name + find(root, 'abc.bar0')?.style?.base?.bg,
        apply: () => given as never,
      },
    })
    const own: Node = JSON.parse(JSON.stringify(odd.root))
    find(own, 'abc.bar0')!.style!.base!.bg = 'brand'
    const seen = { ...odd.root, name: 'x' }
    assert.equal(isAsInserted(odd.r, own), false, typeof given)
    assert.equal(isAsInserted(odd.r, seen), false, typeof given)
  }
})

test('isAsInserted follows a setting put back to its default, where the function writes the default out', () => {
  // the look has no `gap`, which reads as 3; the function writes the 3
  const gap: SettingFn = {
    read: root => String(find(root, `${root.id}.bars`)!.style?.base?.gap ?? 3),
    apply(root, value) {
      const bars = find(root, `${root.id}.bars`)!
      bars.style = {
        ...bars.style,
        base: { ...bars.style?.base, gap: Number(value) },
      }
      return root
    },
  }
  const { r, root, set } = chart({ gap })
  const back = set(set(root, 'gap', '5'), 'gap', '3')
  assert.equal(isAsInserted(r, back), true)
  const painted: Node = JSON.parse(JSON.stringify(back))
  find(painted, 'abc.bar0')!.style!.base!.bg = 'brand'
  assert.equal(isAsInserted(r, painted), false, 'a bar painted by hand')
})

test('isAsInserted leaves no mark on the block, and a setting function that fails is no setting', () => {
  const { r, root, set } = chart()
  const own = set(root, 'bars', '10,20')
  const before = structuredClone(own)
  isAsInserted(r, own)
  assert.deepEqual(own, before)
  const broken = chart({
    bars: BARS,
    bad: {
      read: () => {
        throw new Error('no')
      },
      apply: n => n,
    },
  })
  assert.equal(isAsInserted(broken.r, broken.root), true)
  assert.equal(
    isAsInserted(broken.r, broken.set(broken.root, 'bars', '5')),
    true,
  )
})
