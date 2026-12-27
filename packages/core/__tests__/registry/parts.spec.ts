import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compilePage, compileSurface } from '../../src/compile/index.ts'
import { find } from '../../src/document/index.ts'
import { blockIds } from '../../src/document/tree.ts'
import type { Node, SiteDocument } from '../../src/document/index.ts'
import {
  insertBlock as insertBlockOp,
  setBlockSetting,
  updateBlock,
} from '../../src/ops/blocks.ts'
import type { Op, OpResult } from '../../src/ops/types.ts'
import {
  API_VERSION,
  applySetting,
  createRegistry,
  insertBlock,
  isAsInserted,
  readSettings,
} from '../../src/registry/index.ts'
import type { BlockDef, Setting } from '../../src/registry/index.ts'
import { readAction } from '../../src/registry/actions.ts'
import type { Action } from '../../src/registry/actions.ts'
import { validateSite } from '../../src/validate/index.ts'
import { demoTree, node, sampleRegistry, siteWith } from '../kit.ts'
import { PROFILE, surfaceDoc } from '../surfaceKit.ts'

const text = (id: string, word: string): Node => ({
  ...node(id, 'text'),
  props: { runs: [{ text: word }] },
})
const icon = (name = 'star'): Node => ({
  ...node('icon', 'icon'),
  props: { name },
})

/** A badge: a label, an icon that a setting may add, and a tail. */
const row = (...children: Node[]): Node => node('root', 'row', children)
const ICON_SETTING: Setting = {
  key: 'icon',
  label: 'Icon',
  type: 'select',
  options: [
    { label: 'None', value: '' },
    { label: 'Star', value: 'star' },
    { label: 'Check', value: 'check' },
  ],
  actions: [
    { do: 'set', path: 'icon.props.name', unsetWhenEmpty: true },
    {
      do: 'choose',
      options: { '': { parts: [] }, any: { parts: ['icon'] } },
      default: 'any',
    },
  ],
}
const badge = (more: Partial<BlockDef> = {}): BlockDef => ({
  id: 'badge',
  version: 1,
  name: 'Badge',
  category: 'utility',
  looks: [
    {
      id: 'default',
      name: 'Default',
      tree: row(text('label', 'New'), icon(), text('tail', 'x')),
      optional: ['icon'],
    },
    {
      id: 'lead',
      name: 'Lead',
      tree: row(icon(), text('label', 'New'), text('tail', 'x')),
      optional: ['icon'],
    },
  ],
  settings: [ICON_SETTING],
  ...more,
})
const registryOf = (...blocks: BlockDef[]) => {
  const r = createRegistry()
  r.use({
    name: 'parts',
    version: 1,
    api: [API_VERSION],
    runs: ['build'],
    trust: 'declarative',
    blocks,
  })
  return r
}
const made = (r = registryOf(badge()), look = 'default'): Node => {
  const t = insertBlock(r, 'badge', look, 'abc')
  assert.ok(t.ok)
  return t.root
}
const applied = (r: ReturnType<typeof registryOf>, root: Node, v: string) => {
  const t = applySetting(r, root, 'icon', v)
  assert.ok(t.ok, JSON.stringify(!t.ok && t.problems))
  return t.root
}
const ids = (root: Node) => (root.children ?? []).map(c => c.id)

test('insertBlock leaves the optional parts of a look out and the look keeps them', () => {
  const r = registryOf(badge())
  assert.deepEqual(ids(made(r)), ['abc.label', 'abc.tail'])
  assert.deepEqual(
    r.block('badge')!.looks[0]!.tree.children!.map(c => c.id),
    ['label', 'icon', 'tail'],
  )
})

test('a block with no optional parts is inserted as it always was', () => {
  const t = insertBlock(sampleRegistry(), 'demo', 'default', 'abc')
  assert.ok(t.ok)
  assert.deepEqual(t.root, {
    ...blockIds('abc', demoTree()),
    origin: { block: 'demo', version: 1, look: 'default' },
  })
})

test('a choose option with parts puts the part in the look place, and the empty option takes it out', () => {
  const r = registryOf(badge())
  const on = applied(r, made(r), 'star')
  assert.deepEqual(ids(on), ['abc.label', 'abc.icon', 'abc.tail'])
  assert.equal(find(on, 'abc.icon')!.props!.name, 'star')
  const off = applied(r, on, '')
  assert.deepEqual(off, made(r))
})

test('a part is written in the same call that inserts it, whichever option names it', () => {
  const r = registryOf(badge())
  const on = applied(r, made(r), 'check')
  assert.equal(find(on, 'abc.icon')!.props!.name, 'check')
})

test('a part with no earlier sibling in the look goes first', () => {
  const r = registryOf(badge())
  const on = applied(r, made(r, 'lead'), 'star')
  assert.deepEqual(ids(on), ['abc.icon', 'abc.label', 'abc.tail'])
})

test('a part goes after the nearest earlier sibling that is present', () => {
  const dot = (): Node => ({ ...node('dot', 'text'), props: { runs: [] } })
  const pair = badge({
    looks: [
      {
        id: 'default',
        name: 'Default',
        tree: row(text('label', 'New'), dot(), icon(), text('tail', 'x')),
        optional: ['dot', 'icon'],
      },
    ],
    settings: [
      {
        key: 'marks',
        label: 'Marks',
        type: 'select',
        options: ['none', 'dot', 'icon', 'both'].map(v => ({
          label: v,
          value: v,
        })),
        actions: [
          {
            do: 'choose',
            options: {
              none: { parts: [] },
              dot: { parts: ['dot'] },
              icon: { parts: ['icon'] },
              both: { parts: ['dot', 'icon'] },
            },
            default: 'none',
          },
        ],
      },
    ],
  })
  const r = registryOf(pair)
  const set = (root: Node, v: string) => {
    const t = applySetting(r, root, 'marks', v)
    assert.ok(t.ok)
    return t.root
  }
  const start = made(r)
  assert.deepEqual(ids(start), ['abc.label', 'abc.tail'])
  assert.deepEqual(ids(set(start, 'icon')), [
    'abc.label',
    'abc.icon',
    'abc.tail',
  ])
  assert.deepEqual(ids(set(start, 'both')), [
    'abc.label',
    'abc.dot',
    'abc.icon',
    'abc.tail',
  ])
  // from "dot" to "icon": the dot goes, the icon comes after the label
  assert.deepEqual(ids(set(set(start, 'dot'), 'icon')), [
    'abc.label',
    'abc.icon',
    'abc.tail',
  ])
})

test('a part that is already there is kept as it is, not copied again', () => {
  const r = registryOf(badge())
  const edited = applied(r, made(r), 'star')
  find(edited, 'abc.icon')!.name = 'My star'
  const again = applied(r, edited, 'check')
  assert.equal(find(again, 'abc.icon')!.name, 'My star')
  assert.equal(find(again, 'abc.icon')!.props!.name, 'check')
})

test('a setting reads its value back from the parts the tree holds', () => {
  const r = registryOf(badge())
  assert.deepEqual(readSettings(r, made(r)), { icon: '' })
  assert.deepEqual(readSettings(r, applied(r, made(r), 'star')), {
    icon: 'star',
  })
})

test('readAction of a choose with parts matches the option whose parts are there', () => {
  const act = (def: string): Action => ({
    do: 'choose',
    options: { off: { parts: [] }, on: { parts: ['icon'] } },
    default: def,
  })
  const r = registryOf(badge())
  const bare = made(r)
  const full = applied(r, bare, 'star')
  assert.equal(readAction(bare, act('on')), 'off')
  assert.equal(readAction(full, act('off')), 'on')
})

test('a value read from a block with its part applies to a fresh tree and gives the block back', () => {
  const r = registryOf(badge())
  const full = applied(r, made(r), 'check')
  const fresh = made(r)
  const back = applySetting(r, fresh, 'icon', readSettings(r, full).icon!)
  assert.ok(back.ok)
  assert.deepEqual(back.root, full)
})

test('isAsInserted accepts a block with its part in or out, and refuses a part that was changed', () => {
  const r = registryOf(badge())
  assert.equal(isAsInserted(r, made(r)), true)
  const on = applied(r, made(r), 'star')
  assert.equal(isAsInserted(r, on), true)
  assert.equal(isAsInserted(r, applied(r, on, '')), true)
  const styled: Node = JSON.parse(JSON.stringify(on))
  find(styled, 'abc.icon')!.style = { base: { gap: 3 } }
  assert.equal(isAsInserted(r, styled), false)
  const extra: Node = JSON.parse(JSON.stringify(on))
  extra.children!.push(node('abc.more', 'text'))
  assert.equal(isAsInserted(r, extra), false)
})

test('a block stored with its icon hidden is still as inserted once its look lists the icon as optional', () => {
  const hidden = icon()
  hidden.style = { base: { hidden: true } }
  const old = badge({
    looks: [
      {
        id: 'default',
        name: 'Default',
        tree: row(text('label', 'New'), hidden, text('tail', 'x')),
      },
    ],
    settings: [],
  })
  const stored = made(registryOf(old))
  assert.deepEqual(ids(stored), ['abc.label', 'abc.icon', 'abc.tail'])
  assert.equal(isAsInserted(registryOf(badge()), stored), true)
})

const pageOf = (r: ReturnType<typeof registryOf>, root: Node) => {
  const c = compilePage(siteWith([root]), 'home', { registry: r })
  assert.ok(c.ok, JSON.stringify(!c.ok && c.problems))
  return c
}

test('a badge without its part compiles as a block that never had it, and with it as a block that always had it', () => {
  const r = registryOf(badge())
  const never = registryOf(
    badge({
      looks: [
        {
          id: 'default',
          name: 'Default',
          tree: row(text('label', 'New'), text('tail', 'x')),
        },
      ],
      settings: [],
    }),
  )
  const always = registryOf(
    badge({
      looks: [
        {
          id: 'default',
          name: 'Default',
          tree: row(text('label', 'New'), icon(), text('tail', 'x')),
        },
      ],
      settings: [],
    }),
  )
  const bare = pageOf(r, made(r))
  assert.equal(bare.html, pageOf(never, made(never)).html)
  assert.equal(bare.css, pageOf(never, made(never)).css)
  assert.ok(!bare.html.includes('<svg'))
  const full = pageOf(r, applied(r, made(r), 'star'))
  assert.equal(full.html, pageOf(always, made(always)).html)
  assert.equal(full.css, pageOf(always, made(always)).css)
  assert.ok(full.html.includes('<svg'))
})

test('a surface that does not list the icon kind accepts the badge without it and refuses the one with it', () => {
  const r = registryOf(badge())
  const profile = { ...PROFILE, blocks: ['badge'] }
  assert.ok(!profile.kinds.includes('icon'))
  const check = (root: Node) =>
    validateSite(surfaceDoc(root), r, profile).map(p => [p.rule, p.nodeId])
  assert.deepEqual(check(made(r)), [])
  assert.deepEqual(check(applied(r, made(r), 'star')), [
    ['surface.kind', 'abc.icon'],
  ])
  const c = compileSurface(surfaceDoc(made(r)), { registry: r, profile })
  assert.ok(c.ok, JSON.stringify(!c.ok && c.problems))
  assert.ok(!JSON.stringify(c.tree).includes('svg'))
})

test("words a setting writes in a part it just put in are the owner's, and the live page publishes them", () => {
  const note = (): Node => ({
    ...node('note', 'text'),
    props: { runs: [{ text: 'Write a note.' }], sample: true },
  })
  const r = registryOf(
    badge({
      looks: [
        {
          id: 'default',
          name: 'Default',
          tree: row(text('label', 'New'), note()),
          optional: ['note'],
        },
      ],
      settings: [
        {
          key: 'note',
          label: 'Note',
          type: 'text',
          actions: [
            { do: 'set', path: 'note.props.runs' },
            {
              do: 'choose',
              options: { '': { parts: [] }, any: { parts: ['note'] } },
              default: 'any',
            },
          ],
        },
      ],
    }),
  )
  const t = applySetting(r, made(r), 'note', 'Hello there')
  assert.ok(t.ok)
  assert.equal(find(t.root, 'abc.note')!.props!.sample, false)
  const c = compilePage(siteWith([t.root]), 'home', { registry: r })
  assert.ok(c.ok)
  assert.ok(c.html.includes('Hello there'))
})

test('a look whose optional, and an option whose parts, is not a list of text is refused at register', () => {
  const look = (optional: unknown) => ({
    id: 'default',
    name: 'Default',
    tree: row(text('label', 'New')),
    optional: optional as string[],
  })
  assert.throws(
    refused(badge({ looks: [look('label')], settings: [] })),
    new Error(
      'Plug-in "parts": its block "badge" has a look "default" whose optional is not a list of text.',
    ),
  )
  assert.throws(
    refused(
      badge({
        looks: [look(['label'])],
        settings: [
          {
            ...ICON_SETTING,
            actions: [
              {
                do: 'choose',
                options: { a: { parts: 'label' as unknown as string[] } },
                default: 'a',
              },
            ],
          },
        ],
      }),
    ),
    new Error(
      'Plug-in "parts": its block "badge" has a setting "icon" whose parts is not a list of text.',
    ),
  )
})

test('the block ops carry a part: insert with a setting, set it away, and update to a new version with it in or out', () => {
  const v1 = registryOf(badge())
  const v2 = registryOf(badge({ version: 2, name: 'Badge 2' }))
  const T = { page: 'home' }
  const done = (r: OpResult) => {
    assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
    return r.doc!
  }
  const inBlock = (doc: SiteDocument) =>
    (find(doc.pages[0].root, 'b1')!.children ?? []).map(c => c.id)
  const inserted = (settings: object) =>
    done(
      insertBlockOp(siteWith([]), v1, {
        op: 'insertBlock',
        tree: T,
        parent: 'homeroot',
        index: 0,
        block: 'badge',
        look: 'default',
        id: 'b1',
        settings,
      } as Op & { op: 'insertBlock' }),
    )
  const set = (doc: SiteDocument, value: string) =>
    done(
      setBlockSetting(doc, v1, {
        op: 'setBlockSetting',
        tree: T,
        id: 'b1',
        key: 'icon',
        value,
      } as Op & { op: 'setBlockSetting' }),
    )
  const up = (doc: SiteDocument) =>
    done(updateBlock(doc, v2, { op: 'updateBlock', tree: T, id: 'b1' }))
  const full = inserted({ icon: 'check' })
  assert.deepEqual(inBlock(full), ['b1.label', 'b1.icon', 'b1.tail'])
  assert.deepEqual(inBlock(set(full, '')), ['b1.label', 'b1.tail'])
  assert.deepEqual(inBlock(up(full)), ['b1.label', 'b1.icon', 'b1.tail'])
  assert.equal(find(up(full).pages[0].root, 'b1.icon')!.props!.name, 'check')
  assert.deepEqual(inBlock(up(inserted({}))), ['b1.label', 'b1.tail'])
})

const refused = (b: BlockDef) => () => registryOf(b)

test('a setting that names a part no look lists as optional is refused at register', () => {
  const bad = badge({
    settings: [
      {
        ...ICON_SETTING,
        actions: [
          {
            do: 'choose',
            options: { '': { parts: [] }, any: { parts: ['label'] } },
            default: 'any',
          },
        ],
      },
    ],
  })
  assert.throws(
    refused(bad),
    new Error(
      'Plug-in "parts": its block "badge" has a setting "icon" that names the part "label", which no look lists as optional.',
    ),
  )
})

test('an optional id that is not a node below the root is refused at register', () => {
  for (const part of ['root', 'nope'])
    assert.throws(
      refused(
        badge({
          looks: [
            {
              id: 'default',
              name: 'Default',
              tree: row(text('label', 'New')),
              optional: [part],
            },
          ],
          settings: [],
        }),
      ),
      new Error(
        `Plug-in "parts": its block "badge" has a look "default" that lists "${part}" as optional, which is not a node below its root.`,
      ),
    )
})

test('a block whose look has a node with no slot or name is refused when it registers, naming the node', () => {
  const whole = badge().looks[0]!
  const use = (tree: unknown) => () =>
    registryOf(badge({ looks: [{ ...whole, tree: tree as Node }] }))
  assert.throws(
    use({ id: 'root', kind: 'row', children: [] }),
    /block "badge" has a look "default" in which tree has no name, slot\. Give every node/,
  )
  const bare: Partial<Node> = icon()
  delete bare.slot
  assert.throws(
    use(row(text('label', 'New'), bare as Node)),
    /tree\.children\.1 has no slot\./,
  )
  // a tree made on insert is not seen until then: a problem, never a throw
  const r = registryOf(
    badge({ onInsert: () => ({ id: 'root', kind: 'row' }) as Node }),
  )
  const made = insertBlock(r, 'badge', 'default', 'b')
  assert.ok(!made.ok)
  assert.match(made.problems[0]!.message, /tree has no name, slot/)
})
