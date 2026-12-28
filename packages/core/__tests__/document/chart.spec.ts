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
    [[-3, 11], '-4 -2 0 2 4 6 8 10 12'],
    [[0.004, 0], '0 0.001 0.002 0.003 0.004'],
    [[0.3], '0 0.05 0.10 0.15 0.20 0.25 0.30'],
    [[-2.04, 1.38], '-2.5 -2.0 -1.5 -1.0 -0.5 0 0.5 1.0 1.5'],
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

test('a low chart with values on both sides of 0, or a given end, is drawn on its own scale', () => {
  const low = (values: number[], h: number, g: Partial<Chart> = {}) =>
    figures({ ...of(...values), chart: 'bar', view: [300, h], ...g }).join(' ')
  assert.equal(low([-3, 11], 60), '-10 20')
  assert.equal(low([-3, 11], 96), '-10 0 10 20')
  // an end the author gave has a figure where the lines have none
  const line = { chart: 'line' } as const
  assert.equal(low([-2, 3], 80, { ...line, min: -3, max: 4 }), '-3 0 4')
  assert.equal(low([3.3], 60, { ...line, min: 3.2, max: 3.9 }), '3.2 3.9')
  assert.equal(low([3.3], 60, { ...line, min: 3.25, max: 3.9 }), '3.25 3.90')
})

test('an axis takes up to eight steps where six would leave over a fifth of the plot empty', () => {
  const at = (values: number[], h: number) =>
    figures({ ...of(...values), chart: 'bar', view: [420, h] }).join(' ')
  assert.equal(at([44, 61], 180), '0 10 20 30 40 50 60 70')
  assert.equal(at([-2.04, 1.38], 220), '-2.5 -2.0 -1.5 -1.0 -0.5 0 0.5 1.0 1.5')
  // full enough with fewer
  assert.equal(at([40], 330), '0 10 20 30 40')
  // no room for more
  assert.equal(at([44, 61], 140), '0 20 40 60 80')
})

/** What a drawing says a value is, against the value: every mark, on the scale its own figures give. */
test('over many charts of all kinds, every mark is at its value and the scale is that of the data', () => {
  let seed = 7
  const rnd = () => {
    seed = (seed * 48271) % 2147483647
    return seed / 2147483647
  }
  const pick = <T>(list: readonly T[]) => list[Math.floor(rnd() * list.length)]!
  const digits = (v: number) => Number(v.toPrecision(pick([1, 2, 3, 6, 12])))
  for (let n = 0; n < 20000; n++) {
    const chart = pick(['bar', 'line', 'area', 'spark'] as const)
    const size = 10 ** (rnd() * 17 - 8)
    const base = pick([0, 0, 0, 1, -1, 100]) * size
    const same = rnd() < 0.1
    const sign = pick([1, -1, 0])
    const one = () =>
      Math.max(
        -1e9,
        Math.min(
          1e9,
          digits(base + (sign || pick([1, -1])) * rnd() * size) || 0,
        ),
      )
    const first = one()
    const values = Array.from({ length: 1 + Math.floor(rnd() * 8) }, () =>
      same ? first : one(),
    )
    const [least, most] = [Math.min(...values), Math.max(...values)]
    const reach = most - least || size
    const g: Partial<Chart> = {
      chart,
      ...of(...values),
      view: [
        pick([1, 40, 300, 480]),
        pick([1, 20, 41, 56, 60, 72, 80, 88, 102, 140, 260, 700]),
      ],
      ...(rnd() < 0.3 && { labels: values.map((_, i) => `n${i}`) }),
      ...(rnd() < 0.3 && { legend: true }),
      ...(rnd() < 0.3 && {
        min: Math.max(-1e9, least - pick([0, 0.3, 2]) * reach),
      }),
      ...(rnd() < 0.3 && {
        max: Math.min(1e9, most + pick([0, 0.3, 2]) * reach),
      }),
    }
    const why = JSON.stringify(g)
    if (bad(g as never)) {
      assert.match(bad(g as never)!, /leaves out 0|not below|too close/, why)
      continue
    }
    const { primitives } = draw(g)
    assert.doesNotMatch(JSON.stringify(primitives), /null|NaN|Infinity/, why)
    const lo = g.min ?? Math.min(0, least)
    const hi = g.max ?? Math.max(0, most)
    let at: (v: number) => number
    let slack = 0.02
    if (chart === 'spark') {
      const h = Math.max(20, g.view![1] - 20)
      at = v => 10 + h - ((v - lo) / (hi - lo || 1)) * h
    } else {
      const said = primitives.flatMap(p =>
        p.kind === 'text' && p.size === 11 && p.font === 'sys:mono'
          ? [{ v: Number(p.text.replaceAll(',', '')), y: p.y - 4 }]
          : [],
      )
      assert.ok(said.length >= 2, why)
      for (const [i, s] of said.slice(1).entries())
        assert.ok(said[i]!.y - s.y >= 15.98 && s.v > said[i]!.v, why)
      const [a, z] = [said[0]!, said.at(-1)!]
      const px = (a.y - z.y) / (z.v - a.v)
      at = v => a.y - (v - a.v) * px
      // a figure is rounded to a hundredth of a pixel, and so is what is read off two of them
      const height = Math.max(
        20,
        g.view![1] - (g.legend ? 34 : 20) - (g.labels ? 36 : 20),
      )
      slack = 0.03 * Math.max(1, height / (a.y - z.y)) + 1e-5 * height
      for (const s of said) assert.ok(Math.abs(at(s.v) - s.y) < slack, why)
      // the plot holds the data, and is at most four times as long
      const top = g.legend ? 34 : 20
      assert.ok(at(hi) >= top - slack && at(lo) <= top + height + slack, why)
      if (hi - lo > 1e-10 && hi - lo > Math.max(-lo, hi) / 1e12)
        assert.ok(at(lo) - at(hi) > height / 4, why)
    }
    if (chart === 'bar') {
      const bars = primitives.flatMap(p =>
        p.kind === 'rect' && p.r === 4 ? [p] : [],
      )
      for (const [i, v] of values.entries()) {
        const { y, h } = bars[i]!
        assert.ok(Math.abs(y - Math.min(at(v), at(0))) < slack, why)
        const want = Math.max(1, Math.abs(at(v) - at(0)))
        assert.ok(Math.abs(h - want) < 2 * slack, why)
      }
    } else {
      const line = primitives.find(p => p.kind === 'path' && p.fill === 'none')
      // the points of the curve: where it starts, and the end of each piece
      const ys =
        line?.kind === 'path'
          ? line.d
              .split('C')
              .map(c => Number(c.replace('M', '').trim().split(/[ ,]+/).at(-1)))
          : []
      if (values.length > 1) assert.equal(ys.length, values.length, why)
      const dots = primitives.flatMap(p => (p.kind === 'ellipse' ? [p.cy] : []))
      if (chart !== 'spark') assert.equal(dots.length, values.length, why)
      for (const list of [ys, dots])
        for (const [i, y] of list.entries())
          assert.ok(Math.abs(y - at(values[i]!)) < slack, `${why} ${i} ${y}`)
    }
  }
})

test('over many donuts, each share is its part of the whole', () => {
  for (let n = 1; n < 300; n++) {
    const values = [n, (n * 7) % 13, 1e-3 * n, (n % 5) * 1e6]
    const all = values.reduce((a, b) => a + b)
    const shares = texts({
      chart: 'donut',
      ...of(...values),
      labels: ['a', 'b', 'c', 'd'],
      view: [1 + n, 1 + n],
    }).map(t => Number(/\(([\d.]+)%\)/.exec(t.text)![1]))
    for (const [i, s] of shares.entries())
      assert.ok(Math.abs(s - (values[i]! / all) * 100) <= 0.00501)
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
  // a yen has no hundredths, and a Kuwaiti dinar has thousandths
  assert.deepEqual(f({ currency: 'JPY' }, [0.4]).slice(0, 2), ['¥0', '¥0.1'])
  assert.equal(f({ currency: 'KWD' }, [1.4]).at(-1), 'KWD\u00a01.500')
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
  assert.equal(
    bad({ grid: false, format: { unit: '%' } }),
    'has a format, and "grid": false, which leaves out the numbers it is for: take one of the two out.',
  )
  assert.equal(bad({ grid: true, format: { unit: '%' } }), null)
})

test('a min and a max too close to tell apart are refused in words', () => {
  assert.equal(
    bad({ chart: 'line', ...of(1e9), min: 1e9 - 1e-6, max: 1e9 }),
    'has a min and a max too close to tell apart on an axis: leave one of them out, or give the values in a smaller unit.',
  )
  assert.equal(bad({ chart: 'line', ...of(1), min: 0.999, max: 1 }), null)
})

test('on a chart turned round, money keeps its sign, and a unit in Hebrew or Arabic letters is in the page’s font', () => {
  const axis = (lang: string, format: Chart['format'], dir?: 'rtl') =>
    turned(
      { ...of(-4, 6), labels: [], format, dir },
      { lang, rtl: !dir },
    ).flatMap(p => (p.kind === 'text' && p.size === 11 ? [p] : []))
  const said = (...a: Parameters<typeof axis>) =>
    axis(...a).map(p => p.text.replace(/\u00a0/g, '_'))
  assert.deepEqual(said('fa', { currency: 'USD' }).slice(0, 2), [
    '\u2212$۴',
    '\u2212$۲',
  ])
  assert.equal(said('ur-IN', { currency: 'PKR' }).at(-1), 'PKR_۶')
  assert.equal(said('en', { currency: 'GBP' }, 'rtl')[0], '-£4')
  assert.equal(said('he', { currency: 'GBP' })[0], '£_-4')
  const fonts = (lang: string, unit: string) => [
    ...new Set(axis(lang, { unit }).map(p => p.font)),
  ]
  assert.deepEqual(fonts('he', ' ק״מ'), [undefined])
  assert.deepEqual(fonts('ar', ' كم'), [undefined])
  assert.deepEqual(fonts('he', ' km'), ['sys:mono'])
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
