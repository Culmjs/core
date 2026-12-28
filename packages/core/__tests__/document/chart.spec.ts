import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import type { ShapeGeometry } from '../../src/index.ts'
import { lowerSceneGeometry } from '../../src/document/scene.ts'
import { geometryBad } from '../../src/validate/tree.ts'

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
    [[1e9], '0 200,000,000 400,000,000 600,000,000 800,000,000 1,000,000,000'],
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

test('an end the author gives is exact, and the lines stand on whole steps inside it', () => {
  const balance = of(21265, 20878, 21040)
  assert.equal(
    figures({ ...balance, min: 20600 }).join(' '),
    '20,600 20,800 21,000 21,200 21,400',
  )
  assert.equal(
    figures({ ...balance, min: 20650, max: 21300 }).join(' '),
    '20,800 21,000 21,200',
  )
  assert.equal(figures({ ...of(3, 4), max: 10 }).join(' '), '0 2 4 6 8 10')
  // a min equal to every value: the axis runs to 1 above it
  assert.equal(
    figures({ ...of(5, 5), min: 5 }).join(' '),
    '5.0 5.2 5.4 5.6 5.8 6.0',
  )
  assert.equal(
    figures({ ...of(0, 0), max: 0 }).join(' '),
    '-1.0 -0.8 -0.6 -0.4 -0.2 0',
  )
  // the lowest value is on the bottom edge of the plot, and an area is filled down to it
  const l = draw({ ...of(20600, 21000), chart: 'area', min: 20600 })
  const area = l.primitives.find(p => p.kind === 'path' && p.fill === 'brand')
  assert.ok(area?.kind === 'path')
  assert.match(area.d, /^M52 240C.*L460 240L52 240Z$/)
})

test('a spark takes both ends, so a flat balance shows its shape', () => {
  const ys = (g: Partial<Chart>) =>
    draw({ ...of(20600, 21000), chart: 'spark', ...g })
      .primitives.flatMap(p => (p.kind === 'path' ? [p.d] : []))
      .join()
  assert.match(ys({ min: 20600 }), /^M8 250C.*,472 10$/)
  assert.match(ys({ min: 20600, max: 21400 }), /^M8 250C.*,472 130$/)
  assert.doesNotMatch(ys({}), /^M8 250/)
})

const bad = (g: Record<string, unknown>) =>
  geometryBad({
    type: 'chart',
    chart: 'line',
    series: [{ values: [4, 11] }],
    ...g,
  })

test('a range that is wrong, or that leaves a value or a bar’s 0 out, is refused in words', () => {
  assert.equal(bad({ min: 0, max: 20 }), null)
  assert.equal(bad({ min: 4 }), null)
  assert.equal(bad({ chart: 'spark', min: 4, max: 11 }), null)
  assert.equal(bad({ chart: 'bar', min: -5 }), null)
  const cases: [Record<string, unknown>, RegExp][] = [
    [{ min: '4' }, /^is not valid for its type\. A chart takes .*min\?, max\?/],
    [{ min: 2e9 }, /^is not valid for its type/],
    [{ min: 5, max: 5 }, /^has a min that is not below its max\.$/],
    [
      { min: 5 },
      /^has the value 4, which is outside its min and max: widen the range or leave the end out\.$/,
    ],
    [{ max: 10 }, /^has the value 11, which is outside/],
    [
      { chart: 'bar', min: 2 },
      /^is a bar chart whose axis leaves out 0, so its bars would lie about their size: use a line, or a min of 0 or less and a max of 0 or more\.$/,
    ],
    [
      { chart: 'donut', min: 0 },
      /^has a min or a max, which a donut does not draw\.$/,
    ],
  ]
  for (const [g, want] of cases)
    assert.match(String(bad(g)), want, JSON.stringify(g))
})

const pageFigures = (g: Partial<Chart>, lang?: string, font?: string) =>
  lowerSceneGeometry(
    { type: 'chart', chart: 'line', series: [{ values: [0, 21000] }], ...g },
    undefined,
    's',
    undefined,
    { lang },
  )!.primitives.flatMap(p =>
    // the numbers of the axis: of this font, or of either
    p.kind === 'text' && p.size === 11 && (!font || p.font === font)
      ? [p.text]
      : [],
  )

test('the figures follow the language of the page', () => {
  assert.equal(pageFigures({}).join(' '), '0 5000 10,000 15,000 20,000 25,000')
  assert.equal(
    pageFigures({}, 'fa').join(' '),
    '۰ ۵۰۰۰ ۱۰٬۰۰۰ ۱۵٬۰۰۰ ۲۰٬۰۰۰ ۲۵٬۰۰۰',
  )
  // a monospace font has no digits but 0 to 9: the others are in the page's own font
  assert.deepEqual(pageFigures({}, 'fa', 'sys:mono'), [])
  assert.equal(pageFigures({}, 'de', 'sys:mono').length, 6)
  assert.equal(pageFigures(of(0, 2.4), 'de').join(' '), '0 0,5 1,0 1,5 2,0 2,5')
})

test('a format adds a currency, a unit or both', () => {
  const f = (format: Chart['format'], values: number[], lang?: string) =>
    pageFigures({ ...of(...values), format }, lang)
  assert.equal(f({ currency: 'GBP' }, [21000]).at(-1), '£25,000')
  assert.equal(f({ currency: 'GBP' }, [21000], 'de').at(-1), '25.000\u00a0£')
  // a step below 1 has the pence
  assert.deepEqual(f({ currency: 'GBP' }, [1.4]), [
    '£0',
    '£0.50',
    '£1.00',
    '£1.50',
  ])
  assert.deepEqual(f({ unit: ' °C' }, [40]).slice(0, 2), ['0 °C', '10 °C'])
  assert.equal(f({ currency: 'GBP', unit: '/kg' }, [3]).at(-1), '£3.00/kg')
  // the plot leaves room for the longer figures
  const grid = (g: Partial<Chart>) =>
    draw({ ...of(21000), ...g }).primitives.find(p => p.kind === 'line')
  const left = (g: Partial<Chart>) => {
    const l = grid(g)
    return l?.kind === 'line' ? l.x1 : 0
  }
  assert.ok(left({ format: { unit: ' passengers' } }) > left({}) + 60)
})

type Side = { lang?: string; rtl?: boolean }
const turned = (g: Partial<Chart>, page: Side) =>
  lowerSceneGeometry(
    {
      type: 'chart',
      chart: 'bar',
      series: [{ name: 'A', values: [-4, 11, 7] }],
      labels: ['one', 'two', 'three'],
      legend: true,
      ...g,
    },
    undefined,
    's',
    undefined,
    page,
  )!.primitives

test('on a right-to-left page a chart is mirrored: the first value and the figures stand at the right', () => {
  for (const chart of ['bar', 'line', 'area', 'spark', 'donut'] as const) {
    const to = turned({ chart }, {})
    const from = turned({ chart }, { rtl: true })
    assert.equal(to.length, from.length)
    for (const [i, a] of to.entries()) {
      const b = from[i]!
      const near = (x: number, y: number) =>
        assert.ok(Math.abs(x - y) < 0.02, `${chart} ${a.kind} ${i}: ${x} ${y}`)
      if (a.kind === 'rect' && b.kind === 'rect') near(b.x + b.w, 480 - a.x)
      if (a.kind === 'text' && b.kind === 'text') {
        near(b.x, 480 - a.x)
        // the same words in the same order; SVG turns `start` and `end` of a text by itself, and a figure is drawn left to right
        assert.equal(b.text, a.text)
        if (a.font) assert.deepEqual([b.anchor, b.ltr], ['start', true])
        else assert.equal(b.anchor, a.anchor)
      }
      if (a.kind === 'ellipse' && b.kind === 'ellipse') near(b.cx, 480 - a.cx)
      if (a.kind === 'line' && b.kind === 'line') near(b.x1, 480 - a.x1)
    }
  }
  const bars = turned({}, { rtl: true }).flatMap(p =>
    p.kind === 'rect' && p.w > 12 ? [p.x] : [],
  )
  assert.deepEqual(
    bars,
    bars.toSorted((a, b) => b - a),
  )
})

test('an Arabic or Hebrew name in a left-to-right donut keeps its share after it', () => {
  const l = turned(
    { chart: 'donut', series: [{ values: [1, 1] }], labels: ['מרץ', 'May'] },
    {},
  )
  assert.deepEqual(
    l.flatMap(p => (p.kind === 'text' ? [p.text] : [])),
    ['מרץ\u200e (50%)', 'May (50%)'],
  )
})

test('dir on a chart wins over the page', () => {
  assert.deepEqual(turned({ dir: 'ltr' }, { rtl: true }), turned({}, {}))
  assert.deepEqual(turned({ dir: 'rtl' }, {}), turned({}, { rtl: true }))
  assert.equal(bad({ dir: 'rtl' }), null)
  assert.match(
    String(bad({ dir: 'auto' })),
    /^is not valid for its type\. .*dir\?/,
  )
})

test('a donut’s shares follow the language too', () => {
  const l = lowerSceneGeometry(
    {
      type: 'chart',
      chart: 'donut',
      labels: ['نان', 'کیک'],
      series: [{ values: [2, 1] }],
    },
    undefined,
    's',
    undefined,
    { lang: 'fa', rtl: true },
  )!
  assert.deepEqual(
    l.primitives.flatMap(p => (p.kind === 'text' ? [p.text] : [])),
    ['نان (۶۶٫۶۷٪)', 'کیک (۳۳٫۳۳٪)'],
  )
})

test('a format that is empty, or on a chart with no axis, is refused in words', () => {
  assert.equal(bad({ format: { currency: 'EUR' } }), null)
  assert.equal(bad({ format: { unit: '%' } }), null)
  for (const format of [
    { currency: 'eur' },
    { currency: ['EUR'] },
    { unit: '' },
    { unit: 'x'.repeat(13) },
    { style: 'percent' },
    'EUR',
  ])
    assert.match(
      String(bad({ format })),
      /^is not valid for its type\. .*format\?/,
    )
  assert.equal(
    bad({ format: {} }),
    'has an empty format: give it a currency, a unit or both.',
  )
  for (const chart of ['spark', 'donut'])
    assert.equal(
      bad({ chart, format: { unit: '%' } }),
      'has a format, which only the axis of a bar, line or area chart uses.',
    )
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

test('a phone view that is not one is refused in words', () => {
  const g = { type: 'chart', chart: 'bar', series: [{ values: [1] }] }
  assert.equal(geometryBad({ ...g, phone: { view: [360, 240] } }), null)
  for (const phone of [
    {},
    { view: [360] },
    { view: [0, 240] },
    { view: [360, 240], labels: ['A'] },
    [360, 240],
  ])
    assert.equal(
      geometryBad({ ...g, phone }),
      'has a phone that is not { "view": [width, height] }.',
      JSON.stringify(phone),
    )
})
