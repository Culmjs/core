import test from 'node:test'
import assert from 'node:assert/strict'
import type { Finding, Report } from '@culmjs/core/measure'
import { compactFindings, measureReply } from '../../src/mcp/measureReply.ts'

const finding = (
  width: number,
  theme: 'light' | 'dark' = 'light',
  more: Partial<Finding> = {},
): Finding => ({
  page: 'home',
  width,
  theme,
  dir: 'ltr',
  check: 'contrast',
  class: 1,
  revision: 3,
  nodes: ['b', 'a'],
  state: 'default',
  fonts: true,
  assets: true,
  observed: 2,
  expected: '4.5',
  message: `low contrast at ${width}`,
  key: `contrast|home|${width}|${theme}`,
  fix: 'darker ink',
  ...more,
})
const report = (findings: Finding[]): Report => ({
  revision: 3,
  build: 'b1',
  profile: 1,
  browser: 'chrome',
  findings,
  measured: findings.map(f => ({
    page: f.page,
    width: f.width,
    theme: f.theme,
    dir: f.dir,
  })),
  incomplete: [],
  blocked: [],
  skipped: [],
})
const all = [1280, 834, 390].flatMap(w => [finding(w), finding(w, 'dark')])
const ordered = [
  ...all.filter(f => f.theme === 'light'),
  ...all.filter(f => f.theme === 'dark'),
]

test('one finding at 1280, 834 and 390, light and dark, is one row with at ["1280","834","390","1280 dark","834 dark","390 dark"]', () => {
  const rows = compactFindings(ordered)
  assert.equal(rows.length, 1)
  assert.deepEqual(rows[0]!.at, [
    '1280',
    '834',
    '390',
    '1280 dark',
    '834 dark',
    '390 dark',
  ])
  assert.deepEqual(rows[0]!.nodes, ['a', 'b'])
  assert.equal(rows[0]!.message, 'low contrast at 1280')
  assert.equal(
    compactFindings([finding(1280, 'light', { dir: 'rtl' })])[0]!.at[0],
    '1280 rtl',
  )
})

test('a finding of another state names it in at, and the cells of states are counted apart', () => {
  const f = finding(390, 'dark', { state: 'open:cmd' })
  assert.deepEqual(compactFindings([f])[0]!.at, ['390 dark open:cmd'])
  const r = report([finding(1280)])
  r.measured.push({ ...r.measured[0]!, state: 'open:cmd' })
  assert.equal(measureReply(r).measured, 1)
  assert.equal(measureReply(r).states, 1)
})

test('a row has only page, check, nodes, at, message, fix, file and line; the reply has no build, browser or profile', () => {
  const located = { ...finding(1280), file: 'a.json', line: 4 } as Finding
  const rows = compactFindings([located])
  assert.deepEqual(Object.keys(rows[0]!).sort(), [
    'at',
    'check',
    'file',
    'fix',
    'line',
    'message',
    'nodes',
    'page',
  ])
  const r = measureReply(report(ordered))
  assert.deepEqual(Object.keys(r).sort(), [
    'blocked',
    'findings',
    'incomplete',
    'measured',
    'revision',
    'skipped',
  ])
  assert.equal(r.measured, ordered.length)
})

test('with since: still-failing and new rows (new: true) in findings, gone ones in fixed, unchecked as a count', () => {
  const still = finding(1280)
  const added = finding(390, 'light', { check: 'overflow', key: 'ov' })
  const gone = finding(834, 'light', { check: 'tap', key: 'tap' })
  const away = finding(1280, 'light', { check: 'far', key: 'far' })
  const r = measureReply(report([still, added]), {
    was: [
      { finding: still, status: 'present' },
      { finding: gone, status: 'fixed' },
      { finding: away, status: 'unchecked' },
    ],
    added: [added],
  }) as {
    findings: Record<string, unknown>[]
    fixed: Record<string, unknown>[]
    unchecked: number
  }
  assert.deepEqual(
    r.findings.map(f => [f.check, f.new]),
    [
      ['contrast', undefined],
      ['overflow', true],
    ],
  )
  assert.deepEqual(
    r.fixed.map(f => f.check),
    ['tap'],
  )
  assert.equal(r.unchecked, 1)
})

test('two findings in one cell with nodes [] and different messages are two rows, and identical ones collapse', () => {
  const bad = (message: string) =>
    finding(1280, 'light', { check: 'invalid', nodes: [], message })
  const rows = compactFindings([
    bad('Image a is missing'),
    bad('Font b is missing'),
    bad('Font b is missing'),
  ])
  assert.deepEqual(
    rows.map(r => r.message),
    ['Image a is missing', 'Font b is missing'],
  )
  const r = measureReply(report([bad('x'), bad('y')]), {
    was: [
      { finding: bad('z'), status: 'fixed' },
      { finding: bad('w'), status: 'fixed' },
    ],
    added: [],
  }) as { fixed: unknown[] }
  assert.equal(r.fixed.length, 2)
})

test('distinct messages at one cell stay paired with their matching messages across other cells', () => {
  const at = (width: number, message: string) =>
    finding(width, 'light', { check: 'invalid', nodes: [], message })
  const rows = compactFindings([
    at(1280, 'Image a is missing'),
    at(1280, 'Font b is missing'),
    at(390, 'Font b is missing'),
  ])
  assert.deepEqual(
    rows.map(r => ({ message: r.message, at: r.at })),
    [
      { message: 'Image a is missing', at: ['1280'] },
      { message: 'Font b is missing', at: ['1280', '390'] },
    ],
  )
})

test('advice and an accepted finding keep their mark, and the reply counts the accepted rows apart', () => {
  const r = measureReply(
    report([
      finding(1280, 'light', { advice: true }),
      finding(1280, 'light', { nodes: ['z'], accepted: 'On purpose.' }),
      finding(834, 'light', { nodes: ['z'], accepted: 'On purpose.' }),
    ]),
  ) as { accepted?: number; findings: { advice?: true; accepted?: string }[] }
  assert.deepEqual(
    r.findings.map(f => [f.advice, f.accepted]),
    [
      [true, undefined],
      [undefined, 'On purpose.'],
    ],
  )
  assert.equal(r.accepted, 1)
})

test('a finding an exception allows keeps allowedBy, and the reply counts the allowed rows apart; with none, nothing is added', () => {
  const allowed = finding(390, 'light', {
    check: 'tap-target',
    nodes: ['b1'],
    allowedBy: 'k',
  })
  const other = finding(390, 'light', { check: 'overflow', nodes: ['b2'] })
  const r = measureReply(report([allowed, other])) as {
    findings: { check: string; allowedBy?: string }[]
    allowed?: number
  }
  assert.deepEqual(
    r.findings.map(f => [f.check, f.allowedBy]),
    [
      ['tap-target', 'k'],
      ['overflow', undefined],
    ],
  )
  assert.equal(r.allowed, 1)
  const plain = measureReply(report([other]))
  assert.equal('allowed' in plain, false)
  assert.equal('allowedBy' in (plain.findings as object[])[0]!, false)
})

test('a comparison that could not be made says notCompared: "limits", with nothing fixed, unchecked or new', () => {
  const r = measureReply(
    report([finding(1280), finding(390)]),
    { was: [], added: [] },
    'limits',
  ) as Record<string, unknown>
  assert.equal(r.notCompared, 'limits')
  assert.deepEqual(r.fixed, [])
  assert.equal(r.unchecked, 0)
  assert.equal(
    (r.findings as Record<string, unknown>[]).some(f => 'new' in f),
    false,
  )
  assert.equal((r.findings as unknown[]).length, 1)
  // a comparison that was made has no such field
  assert.equal(
    'notCompared' in measureReply(report([]), { was: [], added: [] }),
    false,
  )
})

test('a cell no exception covers is never folded into a row an exception allows, in either order', () => {
  const allowed = finding(1280, 'light', { allowedBy: 'k', message: 'm' })
  const failing = finding(1280, 'dark', { message: 'm' })
  for (const order of [
    [allowed, failing],
    [failing, allowed],
  ]) {
    const rows = compactFindings(order)
    assert.equal(rows.length, 2)
    assert.deepEqual(rows.find(r => !r.allowedBy)?.at, ['1280 dark'])
  }
})

test('the reply carries the report plugins when there are some, and no plugins key otherwise', () => {
  const plugins = [{ name: 'taste', version: 2 }]
  assert.deepEqual(measureReply({ ...report(all), plugins }).plugins, plugins)
  assert.equal('plugins' in measureReply(report(all)), false)
})

test('a row for several cells has the message of the worst, and no message hides a character', () => {
  const at = (width: number, observed: number, message: string) =>
    finding(width, 'light', { observed, message })
  const [row] = compactFindings([
    at(1280, 4, 'A at 4:1'),
    at(834, 1.2, 'B\u001b[31m\u202e at 1.2:1'),
    at(390, 3, 'C at 3:1'),
  ])
  assert.deepEqual(row!.at, ['1280', '834', '390'])
  assert.equal(row!.message, 'B [31m at 1.2:1')
})
