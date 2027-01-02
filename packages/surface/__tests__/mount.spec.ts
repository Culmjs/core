import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compileSurface } from '@culmjs/core'
import type { HtmlNode } from '@culmjs/core'
import {
  ADDRESS,
  ATTRS,
  checkPatch,
  editCss,
  mergeEntries,
  nodeOf,
  STATE_ATTR,
  SVG_CASE,
  TAGS,
  verdict,
} from '../src/mountHost.ts'
import type { Patch, PatchElement } from '../src/index.ts'
import { everything, HOSTILE_PATCHES } from './kit.ts'

const el = (tag: string, content: PatchElement['content'] = []) => ({
  tag,
  attrs: {},
  content,
})
const patch = (more: Partial<Patch>): Patch => ({
  surface: 's',
  from: 0,
  v: 1,
  revision: 0,
  nodes: { '': el('div') },
  ...more,
})

test('the lists are exactly what the compiler writes', () => {
  const { doc, options } = everything()
  doc.languages = [
    { code: 'en', name: 'English', labels: { missing: 'Answer this:' } },
  ]
  const c = compileSurface(doc, options)
  assert.ok(c.ok, JSON.stringify(!c.ok && c.problems))
  const tags = new Set<string>()
  const attrs = new Set<string>()
  const values: [string, string][] = []
  const walk = (e: HtmlNode | string) => {
    if (typeof e === 'string') return
    tags.add(e.tag)
    // as `entries` writes them: false and undefined are left out
    for (const [a, v] of Object.entries(e.attrs ?? {}))
      if (v !== false && v !== undefined) {
        attrs.add(a)
        values.push([a, String(v)])
      }
    e.children?.forEach(walk)
  }
  walk(c.tree)
  // a server of an earlier version still writes a `main`
  assert.ok(!tags.has('main'))
  assert.deepEqual([...TAGS].sort(), [...tags, 'main'].sort())
  assert.deepEqual(
    [...ATTRS].sort(),
    [...attrs].filter(a => !STATE_ATTR.test(a)).sort(),
  )
  for (const k of Object.keys(SVG_CASE))
    assert.ok(tags.has(k) || attrs.has(k), k)
  assert.ok(![...attrs].some(a => a === 'srcset' || a.startsWith('on')))
  const addressed = new Set(
    values.filter(([, v]) => /^(\/f\/|https:|#)/.test(v)).map(([a]) => a),
  )
  for (const a of addressed) assert.ok(ADDRESS.includes(a as never), a)
})

test('a disabled group, toolbar or tab list may come in a patch', () => {
  for (const role of ['group', 'toolbar', 'tablist'])
    checkPatch(
      patch({
        nodes: {
          '': { ...el('div'), attrs: { role, 'aria-disabled': 'true' } },
        },
      }),
    )
})

test('checkPatch refuses every hostile patch, naming why', () => {
  for (const h of HOSTILE_PATCHES)
    assert.throws(
      () => {
        checkPatch(h.patch)
        mergeEntries(h.patch as Patch, new Map())
      },
      h.reason,
      h.name,
    )
})

test('entries are read in tree order, by own key', () => {
  const text = `{"10":${JSON.stringify(el('p'))},"2":${JSON.stringify(el('p'))},"constructor":${JSON.stringify(el('p'))},"":${JSON.stringify(el('div', [{ id: '2' }, { id: '10' }, { id: 'constructor' }]))}}`
  const p = patch({ nodes: JSON.parse(text) })
  checkPatch(p)
  assert.deepEqual(
    [...mergeEntries(p, new Map()).keys()],
    ['', '2', '10', 'constructor'],
  )
  const held = new Map(mergeEntries(p, new Map()))
  const own = el('b')
  held.set('constructor', own)
  const partial = patch({
    from: 1,
    v: 2,
    nodes: { '': el('div', [{ id: 'constructor' }]) },
  })
  assert.deepEqual(mergeEntries(partial, held).get('constructor'), own)
  const dropped = patch({
    from: 1,
    v: 2,
    nodes: { '': el('div', [{ id: '10' }, { id: 'constructor' }]) },
  })
  const merged = mergeEntries(dropped, held)
  assert.ok(!merged.has('2'))
  assert.deepEqual([...merged.keys()], ['', '10', 'constructor'])
})

test('the acceptance table', () => {
  const at = (surface: string, from: number, v: number) =>
    ({ surface, from, v, nodes: {} }) as Patch
  const none = [at('s', 0, 1), at('s', 1, 2)].map(p => verdict(p, undefined))
  assert.deepEqual(none, ['apply', 'missed'])
  const shown = { surface: 's', v: 5 }
  const got = (
    [
      ['t', 0, 1],
      ['s', 0, 5],
      ['s', 0, 6],
      ['s', 0, 4],
      ['s', 5, 6],
      ['s', 5, 5],
      ['s', 3, 4],
      ['s', 4, 5],
      ['s', 6, 7],
      ['t', 5, 6],
    ] as const
  ).map(([s, f, v]) => verdict(at(s, f, v), shown))
  assert.deepEqual(got, [
    'apply',
    'apply',
    'apply',
    'ignore',
    'apply',
    'apply',
    'ignore',
    'ignore',
    'missed',
    'missed',
  ])
})

test('node and row from an id', () => {
  assert.deepEqual(nodeOf('b'), { node: 'b' })
  assert.deepEqual(nodeOf('b~k62'), { node: 'b', row: 'b' })
  assert.deepEqual(nodeOf('x~0~k6869'), { node: 'x', row: 'hi' })
  assert.deepEqual(nodeOf('x~3'), { node: 'x' })
  assert.deepEqual(nodeOf('f~kc3a9'), { node: 'f', row: 'é' })
  assert.deepEqual(nodeOf('constructor~k31'), { node: 'constructor', row: '1' })
  assert.deepEqual(nodeOf('x~kff'), { node: 'x' })
})

test('a very deep patch is refused as a patch', () => {
  let inner: PatchElement = el('b')
  for (let i = 0; i < 100000; i++) inner = el('b', [inner])
  const p = patch({ nodes: { '': inner } })
  assert.throws(() => checkPatch(p), /^Error: The patch /)
  const nodes: Record<string, PatchElement> = { '': el('div', [{ id: '0' }]) }
  for (let i = 0; i < 100000; i++)
    nodes[String(i)] = el('p', [{ id: String(i + 1) }])
  nodes['100000'] = el('p')
  assert.throws(
    () => mergeEntries(patch({ nodes }), new Map()),
    /^Error: The patch /,
  )
})

test('a revision is a whole number, 0 or more, or left out by an older server', () => {
  checkPatch(patch({ revision: 3 }))
  const older: Partial<Patch> = patch({})
  delete older.revision
  checkPatch(older)
  for (const revision of [-1, 1.5, '3', null, NaN, 2 ** 60, {}])
    assert.throws(
      () => checkPatch(patch({ revision: revision as number })),
      /^Error: The patch is malformed\.$/,
      String(revision),
    )
})

test('newer is held to the same lists as nodes', () => {
  for (const newer of [[], 'x', null, 3])
    assert.throws(
      () => checkPatch(patch({ newer: newer as never })),
      /malformed/,
    )
  assert.throws(
    () => checkPatch(patch({ newer: { a: el('script') } })),
    /holds a tag that is not allowed: script/,
  )
  assert.throws(
    () =>
      checkPatch(
        patch({
          newer: { a: { ...el('a'), attrs: { href: 'javascript:x' } } },
        }),
      ),
    /holds an address that is not allowed/,
  )
})

test('style edits have their shape, and none is in a full state', () => {
  const at =
    (css: unknown, from = 1) =>
    () =>
      checkPatch(patch({ from, v: 2, css: css as Patch['css'] }))
  for (const css of [[], [[0, 1, 'x']], [[0, 0, '']], 'x', undefined])
    assert.doesNotThrow(at(css))
  for (const css of [
    [[0, 1]],
    [[0, 1, 'x', 2]],
    [[0.5, 1, 'x']],
    [['0', 1, 'x']],
    [[0, NaN, 'x']],
    [[0, 1, 2]],
    [null],
    {},
    null,
    1,
  ])
    assert.throws(at(css), /^Error: The patch is malformed\.$/, `${css}`)
  assert.throws(at([[0, 1, 'x']], 0), /malformed/)
})

test('an edit past the end, before the last one or of a negative length is refused', () => {
  assert.equal(
    editCss('abcdef', [
      [0, 1, 'X'],
      [1, 0, 'Y'],
      [5, 1, ''],
    ]),
    'XYbcde',
  )
  for (const edits of [
    [[7, 0, 'x']],
    [[5, 2, 'x']],
    [[-1, 1, 'x']],
    [[2, -1, 'x']],
    [
      [3, 2, ''],
      [4, 1, ''],
    ],
  ] as [number, number, string][][])
    assert.throws(
      () => editCss('abcdef', edits),
      /^Error: The patch has a style edit out of place\.$/,
    )
})
