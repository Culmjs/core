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
