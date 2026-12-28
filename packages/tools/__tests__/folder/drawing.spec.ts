import { test } from 'node:test'
import assert from 'node:assert/strict'
import { drawing } from '../../src/folder/drawing.ts'

const NS = 'xmlns="http://www.w3.org/2000/svg"'
const wrap = (s: string) => `<svg viewBox="0 0 9 9">${s}</svg>`
const bad = (s: string) => {
  const d = drawing(s)
  return 'bad' in d ? d.bad : undefined
}

test('a drawing is written again with its namespace, without comments, and is stable', () => {
  const d = drawing(
    `<?xml version="1.0"?><!-- made by hand --><svg viewBox='0 0 9 9'><defs><linearGradient id="g"><stop offset="0" stop-color="#fff"/></linearGradient></defs><rect width="9" height="9" fill="url(#g)" transform="rotate(4)"/><text x="1" font-family='"Inter", serif'>Tea & cake</text><use href="#g"/></svg>`,
  )
  assert.ok('svg' in d, JSON.stringify(d))
  assert.equal(
    d.svg,
    `<svg ${NS} viewBox="0 0 9 9"><defs><linearGradient id="g"><stop offset="0" stop-color="#fff"/></linearGradient></defs><rect width="9" height="9" fill="url(#g)" transform="rotate(4)"/><text x="1" font-family="&quot;Inter&quot;, serif">Tea &amp; cake</text><use href="#g"/></svg>\n`,
  )
  assert.deepEqual(drawing(d.svg), d)
})

test('words a reader hears may hold brackets', () => {
  const said = wrap('<g role="img" aria-label="Curl (2024)"/>')
  assert.equal(bad(said), undefined)
  assert.equal(bad(wrap('<text font-family="Curlz MT">a</text>')), undefined)
})

test('what could run or reach outside is refused by name', () => {
  for (const [svg, says] of [
    [wrap('<script>alert(1)</script>'), '<script>'],
    [wrap('<foreignObject/>'), '<foreignObject>'],
    [wrap('<style>*{fill:red}</style>'), '<style>'],
    [wrap('<animate attributeName="href" to="javascript:x"/>'), '<animate>'],
    [wrap('<image href="a.png"/>'), '<image>'],
    [wrap('<a href="#x"/>'), '<a>'],
    [wrap('<path onclick="x()"/>'), 'onclick="x()"'],
    [wrap('<path style="fill:red"/>'), 'style="fill:red"'],
    [
      wrap('<use href="https://x.test/a.svg#b"/>'),
      'href="https://x.test/a.svg#b"',
    ],
    [wrap('<use xlink:href="data:x"/>'), 'xlink:href="data:x"'],
    [
      wrap('<path fill="url(https://x.test/a)"/>'),
      'fill="url(https://x.test/a)"',
    ],
    [wrap('<path fill="u\\72l(//x.test)"/>'), 'fill="u\\72l(//x.test)"'],
    [wrap('<path fill="&#117;rl(//x)"/>'), 'fill="&#117;rl(//x)"'],
    [wrap(`<path mask="image-set('//x')"/>`), `mask="image-set('//x')"`],
    ['<!DOCTYPE svg [<!ENTITY a "b">]><svg/>', '<!DOCTYPE'],
    [wrap('<![CDATA[x]]>'), '<!'],
    [wrap('<?xml-stylesheet href="x"?>'), '<?xml-stylesheet'],
    [wrap('<g>'), 'a stray </svg>'],
    ['<svg/><svg/>', '<svg> outside the one <svg>'],
    ['hello', 'words outside a <text>'],
    ['', 'no <svg>'],
  ] as const)
    assert.equal(bad(svg), says, svg)
})

test('a file a browser would show as a broken picture is refused', () => {
  for (const [svg, says] of [
    [wrap('<text>&#0;</text>'), '&#0;'],
    [wrap('<text>&#xFFFFFF;</text>'), '&#xFFFFFF;'],
    [wrap('<text>&#55296;</text>'), '&#55296;'],
    [wrap('<text>\u0001</text>'), 'a character that XML does not have'],
    [
      wrap('<g role="img" aria-label="\uFFFF"/>'),
      'a character that XML does not have',
    ],
    [wrap('<text>\uD83D</text>'), 'a character that XML does not have'],
    [
      wrap(`${'<g>'.repeat(300)}${'</g>'.repeat(300)}`),
      'elements over 200 deep',
    ],
  ] as const)
    assert.equal(bad(svg), says, JSON.stringify(svg.slice(0, 60)))
  const d = drawing(wrap('<text>a ]]> b &#10; \u{1F414}</text>'))
  assert.ok('svg' in d)
  assert.match(d.svg, /<text>a \]\]&gt; b &#10; \u{1F414}<\/text>/u)
})

const OVER = 'references and filters that draw as much as 10,000 elements'

test('a drawing that grows with each level it names is refused', () => {
  const levels = (n: number, each: (i: number) => string) =>
    wrap(Array.from({ length: n }, (_, i) => each(i + 1)).join(''))
  const twice = (i: number) =>
    `<g id="a${i}"><use href="#a${i - 1}"/><use href="#a${i - 1}"/></g>`
  const filled = (i: number) =>
    `<pattern id="a${i}" width="1" height="1"><g fill="url(#a${i - 1})"><path/><path/></g></pattern>`
  const over = OVER
  assert.equal(bad(levels(10, twice)), undefined)
  for (const each of [twice, filled]) assert.equal(bad(levels(18, each)), over)
  assert.equal(
    bad(wrap('<g id="a"><use href="#b"/></g><g id="b"><use href="#a"/></g>')),
    'a part that draws itself (#a)',
  )
})

test('a marker counts at each point, and with the paint of the group it stands in', () => {
  const marker = (id: string, shapes: number) =>
    `<marker id="${id}">${'<path d="M0 0h1"/>'.repeat(shapes)}</marker>`
  const line = (points: number, at = 'marker-mid') =>
    `<path ${at}="url(#m)" d="M0 0${'L1 1'.repeat(points)}"/>`
  assert.equal(bad(wrap(marker('m', 1000) + line(1000))), OVER)
  // closing a shape is a point with no number
  assert.equal(
    bad(
      wrap(
        `${marker('m', 1000)}<path marker-mid="url(#m)" d="M0 0${'z'.repeat(1000)}"/>`,
      ),
    ),
    OVER,
  )
  // inherited by what a use draws
  assert.equal(
    bad(
      wrap(
        `${marker('m', 1000)}<path id="l" d="M0 0${'L1 1'.repeat(1000)}"/><g marker-mid="url(#m)"><use href="#l"/></g>`,
      ),
    ),
    OVER,
  )
  assert.equal(bad(wrap(marker('m', 1) + line(500))), undefined)
  assert.equal(bad(wrap(marker('m', 20) + line(3000, 'marker-end'))), undefined)
  for (const [tag, attr] of [
    ['marker', 'marker-start'],
    ['pattern', 'fill'],
  ])
    assert.equal(
      bad(
        wrap(
          `${Array.from({ length: 7 }, (_, i) => `<g ${attr}="url(#a${i})"><${tag} id="a${i + 1}">${'<path d="M0 0h1"/>'.repeat(10)}</${tag}></g>`).join('')}<path ${attr}="url(#a7)" d="M0 0h1"/>`,
        ),
      ),
      OVER,
      tag,
    )
  // the usual place of the arrow head and the colours of a whole drawing
  assert.equal(
    bad(
      `<svg fill="url(#c)" marker-end="url(#m)"><defs><linearGradient id="c"><stop/></linearGradient>${marker('m', 1)}</defs><path d="M0 0h1"/></svg>`,
    ),
    undefined,
  )
})

test('a filter counts by what its steps cost: soft shadows on some shapes pass, big ones many times over do not', () => {
  const on = (steps: string, shapes: number, more = '') =>
    bad(
      `<svg viewBox="0 0 800 600"><filter id="f">${steps}</filter><g ${more}>${'<rect filter="url(#f)"/>'.repeat(shapes)}</g></svg>`,
    )
  const HEAVY = `${OVER} (put one filter on a group of the shapes, not one on each)`
  const shadow =
    '<feGaussianBlur stdDeviation="4"/><feOffset dy="2"/><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge>'
  // a card has four or five of them
  assert.equal(on(shadow, 14), undefined)
  const drop = (deviation: string) =>
    `<feDropShadow stdDeviation="${deviation}"/>`
  assert.equal(on(drop('4'), 18), undefined)
  // however small it is written, a transform can enlarge it
  assert.equal(on(drop('4'), 20), HEAVY)
  assert.equal(on(drop('4'), 18, 'transform="scale (50)"'), undefined)
  // the larger of two numbers, and one nobody can read
  assert.equal(on(drop('4 101'), 6), HEAVY)
  assert.equal(on(drop('4px'), 6), HEAVY)
  assert.equal(on('<feTurbulence numOctaves="3"/>', 15), undefined)
  assert.equal(on('<feTurbulence numOctaves="99"/>', 1), HEAVY)
  assert.equal(on('<feTurbulence numOctaves="x"/>', 1), HEAVY)
  assert.equal(on('<feMorphology radius="1"/>', 1), undefined)
  assert.equal(on('<feMorphology radius="1"/>', 2), HEAVY)
  assert.equal(on('<feGaussianBlur stdDeviation="50"/>', 200), HEAVY)
  assert.equal(on('<feGaussianBlur stdDeviation="2000"/>', 50), HEAVY)
  const kernel = `<feConvolveMatrix order="15" kernelMatrix="${'1 '.repeat(225)}"/>`
  assert.equal(on(kernel, 3), HEAVY)
  // one filter on a group of many shapes goes over the group once
  assert.equal(
    bad(
      wrap(
        `<filter id="f">${shadow}</filter><g filter="url(#f)">${'<path/>'.repeat(500)}</g>`,
      ),
    ),
    undefined,
  )
  // however the size of the drawing is written, and whatever else is scaled in it
  const sized = (box: string, steps: string, shapes: number, more = '') =>
    bad(
      `<svg viewBox="${box}"><filter id="f">${steps}</filter>${more}${'<rect filter="url(#f)"/>'.repeat(shapes)}</svg>`,
    )
  const wide = '<feGaussianBlur stdDeviation="9e-4"/>'
  assert.equal(sized('0 0 900e-5 900e-5', wide, 60), HEAVY)
  for (const more of [
    '<symbol id="s" viewBox="0 0 9 9"><path/></symbol>',
    '<g transform="scale(2)"><path/></g>',
  ])
    assert.equal(sized('0 0 800 600', drop('4'), 8, more), undefined)
})

test('a long path, many words and a mask count for what they take, and a count that has no end is over', () => {
  const nest = (leaf: string, times: number[]) =>
    wrap(
      `<g id="a0">${leaf}</g>${times.map((n, i) => `<g id="a${i + 1}">${`<use href="#a${i}"/>`.repeat(n)}</g>`).join('')}`,
    )
  const long = `<path d="M0 0${'L1 1'.repeat(5000)}"/>`
  assert.equal(bad(nest(long, [20])), undefined)
  assert.equal(bad(nest(long, [20, 20])), OVER)
  assert.equal(bad(nest('<text>a</text>', [20, 20])), undefined)
  assert.equal(bad(nest(`<text>${'abc '.repeat(5000)}</text>`, [20, 20])), OVER)
  const mask = '<mask id="m"><rect/></mask><g mask="url(#m)"><rect/></g>'
  assert.equal(bad(nest(mask, [10])), undefined)
  assert.equal(bad(nest(mask, [10, 20])), OVER)
  // 400 levels of three: more than a number can say, on a path with no points
  const deep = Array.from(
    { length: 400 },
    (_, i) =>
      `<marker id="k${i + 1}"><g marker-start="url(#k${i})" marker-end="url(#k${i})"><path/></g></marker>`,
  ).join('')
  // the last one first, so each waits for the next
  const chain = Array.from(
    { length: 1800 },
    (_, i) => `<g id="a${i + 1}"><use href="#a${i}"/></g>`,
  ).reverse()
  assert.equal(bad(wrap(chain.join(''))), 'references over 1,000 deep')
  for (const at of ['marker-mid', 'marker-start'])
    assert.equal(
      bad(
        wrap(
          `<marker id="k0"><path/></marker>${deep}<path ${at}="url(#k400)"/>`,
        ),
      ),
      OVER,
    )
})

test('no text of the longest size takes long, whatever it holds', () => {
  const N = 65_000
  const fill = (s: string) => s.repeat(Math.floor(N / s.length))
  const inputs = [
    ...[
      'a',
      ' ',
      '(',
      'a(',
      'a (',
      'url(',
      'url( #a',
      '#',
      '&',
      '&#',
      '&#1',
    ].map(s => `<svg id="${fill(s)}"/>`),
    `<svg fill="url(${fill(' ')}"/>`,
    `<svg fill="url(#${fill('a')}"/>`,
    `<svg fill="url(#a${fill(' ')}"/>`,
    ...[' ', 'a', ' a', ' a=', ' a="', ' x=""', ' id="a"'].map(
      s => `<svg${fill(s)}`,
    ),
    `<svg ${fill('a')}=""/>`,
    `<svg a${fill(' ')}=""/>`,
    `<svg xlink:href${fill(' ')}`,
    ...['<', '<g>', '<g/>', '</g>', '<!--', '<!---->', '<g', '<?xml ', '>'].map(
      s => `<svg>${fill(s)}`,
    ),
    `<?xml ${fill('a')}`,
    `<?xml ${fill('?')}`,
    fill(' '),
    fill('a'),
    `<svg viewBox="${fill(' ')}"/>`,
    `<svg viewBox="${fill('1 ')}"/>`,
    `<svg${fill(' viewBox=""')}/>`,
    `<svg><feGaussianBlur stdDeviation="${fill('1 ')}"/></svg>`,
    wrap(`<text>${fill('&')}</text>`),
    wrap(`<text>${fill(']]>')}</text>`),
    wrap(fill('<use href="#a"/>')),
    wrap(
      Array.from(
        { length: 1800 },
        (_, i) => `<g id="a${i + 1}"><use href="#a${i}"/></g>`,
      )
        .reverse()
        .join(''),
    ),
  ]
  for (const svg of inputs) {
    const from = process.cpuUsage()
    drawing(svg)
    const { user, system } = process.cpuUsage(from)
    // the slow one took over 12,000 ms; a quick one takes a few
    assert.ok(
      (user + system) / 1000 < 1000,
      `${svg.slice(0, 20)}… of ${svg.length} took ${(user + system) / 1000} ms`,
    )
  }
})
