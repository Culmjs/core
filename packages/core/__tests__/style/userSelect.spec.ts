import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compilePage } from '../../src/compile/index.ts'
import type { Decl } from '../../src/index.ts'
import { KINDS } from '../../src/document/kinds.ts'
import { checkStyle, declCss } from '../../src/style/decl.ts'
import { node, sampleRegistry, siteWith } from '../kit.ts'

const css = (d: Decl) =>
  declCss(d, { fileUrl: () => undefined, fontFamily: () => 'x' })

test('userSelect and pointerEvents take none, and auto to take it back in a later layer', () => {
  assert.equal(
    css({ userSelect: 'none' }),
    '-webkit-user-select:none;user-select:none',
  )
  assert.equal(
    css({ userSelect: 'auto' }),
    '-webkit-user-select:auto;user-select:auto',
  )
  // `auto` inside a block with `none` is none, so a block inside takes its words back with `text`
  assert.equal(
    css({ userSelect: 'text' }),
    '-webkit-user-select:text;user-select:text',
  )
  assert.equal(css({ pointerEvents: 'none' }), 'pointer-events:none')
  assert.equal(css({ pointerEvents: 'auto' }), 'pointer-events:auto')
  for (const k of ['userSelect', 'pointerEvents'])
    assert.deepEqual(checkStyle('box', { base: { [k]: 'all' } }).problems, [
      `style.base.${k} has a value that is not allowed; it takes one of none, ${k === 'userSelect' ? 'text, ' : ''}auto, for example "none"`,
    ])
})

test('every kind that takes a cursor takes both, and a printed page has no use for them', () => {
  for (const [kind, spec] of Object.entries(KINDS))
    for (const k of ['userSelect', 'pointerEvents'] as const)
      assert.equal(
        spec.styles.includes(k),
        spec.styles.includes('cursor'),
        `${kind} ${k}`,
      )
  for (const k of ['userSelect', 'pointerEvents'])
    assert.equal(
      checkStyle('box', { print: { [k]: 'none' } }).problems.length,
      1,
    )
})

test('the editor leaves pointerEvents out, so a click still picks the block', () => {
  const doc = siteWith([
    { ...node('b', 'box', []), style: { base: { pointerEvents: 'none' } } },
  ])
  const css = (mode: 'live' | 'edit') => {
    const r = compilePage(doc, 'home', { registry: sampleRegistry(), mode })
    assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
    return r.css
  }
  const own = /\.c\w+\{[^}]*pointer-events:none/
  assert.match(css('live'), own)
  assert.doesNotMatch(css('edit'), own)
})
