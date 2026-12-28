import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import type { ShapeGeometry } from '../../src/index.ts'
import { lowerSceneGeometry } from '../../src/document/scene.ts'

type Chart = Extract<ShapeGeometry, { type: 'chart' }>
const draw = (g: Partial<Chart>) =>
  lowerSceneGeometry({
    type: 'chart',
    chart: 'line',
    series: [{ values: [0, 11] }],
    ...g,
  })!
const texts = (g: Partial<Chart>) =>
  draw(g).primitives.flatMap(p => (p.kind === 'text' ? [p] : []))
/** The figures of the axis, from the lowest up. */
const figures = (g: Partial<Chart>) =>
  texts(g)
    .filter(t => t.font === 'sys:mono')
    .map(t => t.text)
const of = (...values: number[]): Partial<Chart> => ({ series: [{ values }] })

test('an axis has steps of 1, 2 or 5 times a power of ten and ends on one', () => {
  const cases: [number[], string][] = [
    [[0, 11], '0 2 4 6 8 10 12'],
    [[91, 28], '0 20 40 60 80 100'],
    [[-3, 11], '-5 0 5 10 15'],
    [[0.004, 0], '0 0.001 0.002 0.003 0.004'],
    [[0.3], '0 0.05 0.10 0.15 0.20 0.25 0.30'],
    [[-2.04, 1.38], '-3 -2 -1 0 1 2'],
    [[1e9], '0 200000000 400000000 600000000 800000000 1000000000'],
    [[0, 0], '0 0.2 0.4 0.6 0.8 1.0'],
    [[-7], '-8 -6 -4 -2 0'],
  ]
  for (const [values, want] of cases)
    assert.equal(figures(of(...values)).join(' '), want, values.join())
})

test('a low chart has fewer steps, so its figures do not touch', () => {
  assert.deepEqual(figures({ ...of(0, 11), view: [480, 80] }), [
    '0',
    '10',
    '20',
  ])
  assert.deepEqual(figures({ ...of(0, 11), view: [480, 60] }), ['0', '20'])
  for (const h of [40, 80, 100, 150, 260, 600])
    for (const top of [1, 3, 7, 11, 91, 480, 1002, 5350]) {
      const ys = texts({ ...of(top), view: [480, h] })
        .filter(t => t.font === 'sys:mono')
        .map(t => t.y)
      for (const [i, y] of ys.slice(1).entries())
        assert.ok(ys[i]! - y >= 15.9, `${h} ${top}: ${ys.join()}`)
    }
})

test('values too small or too close for a step still draw', () => {
  for (const values of [[1e-300], [1e9, 1e9 - 1e-7], [5e-324, 0], [-1e9, 1e9]])
    for (const p of draw(of(...values)).primitives)
      assert.doesNotMatch(JSON.stringify(p), /null|NaN|Infinity/)
})

test('a spark, a donut and a chart with no grid are drawn as they were in beta.10', () => {
  const s = [
    { name: 'A', values: [-3.3, 4, 11.7] },
    { name: 'B', values: [2, 0, 1e-3] },
  ]
  const labels = ['Jan', 'Feb', 'March']
  const cases: [Partial<Chart>, string][] = [
    [{ chart: 'spark', series: s }, '6a4feb49209b8336'],
    [
      { chart: 'bar', grid: false, series: s, labels, legend: true },
      '3d4e974fcc2f1209',
    ],
    [{ chart: 'line', grid: false, series: s, labels }, 'c8406121f02d9aa9'],
    [{ chart: 'area', grid: false, series: s, labels }, '76ebee903be43391'],
    [{ chart: 'donut', series: [s[0]!], labels }, '2a9cb1ee280ba629'],
    [
      {
        chart: 'donut',
        series: [{ values: [1, 1, 1] }],
        labels,
        view: [300, 200],
      },
      'c48a28a7727358d5',
    ],
  ]
  for (const [g, want] of cases)
    assert.equal(
      createHash('sha256')
        .update(JSON.stringify(draw(g)))
        .digest('hex')
        .slice(0, 16),
      want,
      `${g.chart} ${g.grid}`,
    )
})
