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

test('a drawing that grows with each level it names is refused', () => {
  const levels = (n: number, each: (i: number) => string) =>
    wrap(Array.from({ length: n }, (_, i) => each(i + 1)).join(''))
  const twice = (i: number) =>
    `<g id="a${i}"><use href="#a${i - 1}"/><use href="#a${i - 1}"/></g>`
  const filled = (i: number) =>
    `<pattern id="a${i}" width="1" height="1"><g fill="url(#a${i - 1})"><path/><path/></g></pattern>`
  const over = 'references that draw over 50,000 elements'
  assert.equal(bad(levels(12, twice)), undefined)
  for (const each of [twice, filled]) assert.equal(bad(levels(18, each)), over)
  assert.equal(
    bad(wrap('<g id="a"><use href="#b"/></g><g id="b"><use href="#a"/></g>')),
    'a part that draws itself (#a)',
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
