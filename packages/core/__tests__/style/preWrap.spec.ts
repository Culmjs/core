import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compilePage } from '../../src/compile/index.ts'
import { validateSite } from '../../src/index.ts'
import type { Node, Style } from '../../src/index.ts'
import { checkStyle } from '../../src/style/decl.ts'
import { sampleRegistry, siteWith, text } from '../kit.ts'

const reg = sampleRegistry()
const code = (style: Style, level = 'code'): Node => ({
  ...text('c', '', { props: { level, runs: [{ text: 'a  b\n  c' }] } }),
  style,
})
const css = (style: Style) => {
  const r = compilePage(siteWith([code(style)]), 'home', {
    registry: reg,
    mode: 'live',
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r.css
}
const said = (style: Style) =>
  validateSite(siteWith([code(style, 'p')]), reg).map(p => [p.path, p.message])

test('preWrap wraps a text and keeps its spaces and line breaks, and false gives the tag its own way back', () => {
  assert.ok(css({ base: { preWrap: true } }).includes('white-space:pre-wrap'))
  const phone = css({
    base: { preWrap: true },
    phone: { preWrap: false },
  })
  assert.ok(phone.includes('white-space:revert'), phone)
})

test('preWrap is a style of a text alone', () => {
  assert.deepEqual(
    checkStyle('text', { phone: { preWrap: true } }).problems,
    [],
  )
  assert.equal(
    checkStyle('box', { base: { preWrap: true } }).problems.length,
    1,
  )
  assert.equal(
    checkStyle('text', { base: { preWrap: 'yes' as never } }).problems.length,
    1,
  )
})

test('preWrap is refused beside what keeps the words on one line', () => {
  for (const k of ['nowrap', 'truncate', 'fitWidth'] as const)
    assert.deepEqual(
      said({ base: { preWrap: true, [k]: true } }),
      [
        [
          'style.base.preWrap',
          `preWrap wraps a text and ${k} keeps it on one line: keep one.`,
        ],
      ],
      k,
    )
  // one of the two at each width is no clash
  assert.deepEqual(
    said({ base: { nowrap: true }, phone: { preWrap: true } }),
    [],
  )
})

test('preWrap and nowrap write one property, so the one that is taken back leaves the other', () => {
  const last = (style: Style) =>
    [...css(style).matchAll(/white-space:([\w-]+)/g)].at(-1)![1]
  // in one layer
  assert.equal(
    last({ base: { preWrap: true }, phone: { preWrap: false, nowrap: true } }),
    'nowrap',
  )
  assert.equal(
    last({ base: { nowrap: true }, phone: { nowrap: false, preWrap: true } }),
    'pre-wrap',
  )
  // and over an earlier one
  assert.equal(
    last({ base: { nowrap: true }, phone: { preWrap: false } }),
    'nowrap',
  )
  // `truncate` writes it too
  assert.equal(
    last({ base: { preWrap: true }, phone: { truncate: false } }),
    'pre-wrap',
  )
  assert.equal(
    last({
      base: { preWrap: true },
      sm: { nowrap: true },
      phone: { nowrap: false },
    }),
    'pre-wrap',
  )
})
