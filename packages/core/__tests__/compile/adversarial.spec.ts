import { SITE_PARTS } from '../../src/compile/siteParts.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  API_VERSION,
  BUDGETS,
  buildIdentity,
  checkBudgets,
  compilePage,
  compileSite,
  createRegistry,
  llmsIndex,
  policyHeader,
  sitePolicy,
  writeHtml,
  type Node,
} from '../../src/index.ts'
import { toElements } from '../../src/compile/elements.ts'
import { shapeRefs } from '../../src/compile/elementsShape.ts'
import { subpaths } from '../../src/compile/pathStrokes.ts'
import { siteIcon } from '../../src/compile/siteIcon.ts'
import { tileLayers } from '../../src/compile/stylesPatterns.ts'
import type { ElementCtx } from '../../src/compile/elementsBase.ts'
import { counter, registryWith } from '../islandKit.ts'
import { LOOK, sampleRegistry, siteWith, text } from '../kit.ts'

const links = { page: (s: string) => s, file: (s: string) => `/f/${s}` }
const renderUnvalidated = (w: Node) =>
  writeHtml(
    toElements(w, {
      doc: { pages: [] },
      links,
      mode: 'live',
      parts: SITE_PARTS,
      classOf: new Map([[w.id, 'c0']]),
    } as ElementCtx)!,
  )

test('unvalidated shape inputs cannot inject CSS via stroke.dash, node id, non-finite numbers or broken slot', () => {
  const evilShape: Node = {
    id: 'a);background:url(https://evil.test)',
    kind: 'shape',
    name: 'evil',
    slot: {},
    props: {
      geometry: { type: 'ellipse' },
      fill: {
        radial: [NaN, 0.5, Infinity],
        stops: [{ color: 'brand', at: NaN, alpha: -5 }, null as never],
      },
      stroke: {
        color: 'ink',
        width: NaN,
        dash: ['4;background:url(https://evil.test)', -2, NaN, 6] as never,
      },
      opacity: Infinity,
      blur: NaN,
      grain: Infinity,
    } as never,
  }
  const html = renderUnvalidated(evilShape)
  assert.doesNotMatch(html, /evil\.test/)
  assert.doesNotMatch(html, /NaN|Infinity/)
  assert.match(html, /stroke-width:1/)
  assert.match(html, /stroke-dasharray:6\b/)
  assert.match(html, /fill:url\(#w-a__background_url_https___evil_test_-g\)/)

  // Missing slot on a group part does not throw
  const brokenGroup: Node = {
    id: 'grp',
    kind: 'shape',
    name: 'grp',
    slot: {},
    props: { geometry: { type: 'group' } } as never,
    children: [
      {
        id: 'p1',
        kind: 'shape',
        name: 'p1',
        slot: null as never,
        props: { geometry: { type: 'rect' } } as never,
      },
    ],
  }
  assert.doesNotThrow(() => renderUnvalidated(brokenGroup))

  // Malformed chart/diagram geometry in shapeRefs does not throw
  assert.doesNotThrow(() =>
    shapeRefs({
      geometry: { type: 'chart', chart: 'bar', series: [null] },
    }),
  )
  assert.doesNotThrow(() =>
    shapeRefs({
      geometry: { type: 'diagram', nodes: null, edges: null },
    }),
  )
})

test('unvalidated diagram/scene arrow stroke and text baseline cannot inject CSS', () => {
  const diagram: Node = {
    id: 'd1',
    kind: 'shape',
    name: 'd1',
    slot: {},
    props: {
      geometry: {
        type: 'diagram',
        nodes: [
          { id: 'a', label: 'A', fill: 'not-a-color;background:url(evil)' },
          { id: 'b', label: 'B' },
        ],
        edges: [['a', 'b']],
      },
      stroke: { color: 'ink;background:url(evil)' },
    } as never,
  }
  const html = renderUnvalidated(diagram)
  assert.doesNotMatch(html, /background:url/)
  assert.match(html, /fill:var\(--s-brand\)/)
})

test('linked text run with non-string text renders safely without throwing', () => {
  const badRun: Node = {
    id: 't1',
    kind: 'text',
    name: 't1',
    slot: {},
    props: {
      runs: [{ text: 12345, link: { url: 'https://example.com' } }],
    } as never,
  }
  assert.doesNotThrow(() => {
    const out = renderUnvalidated(badRun)
    assert.match(out, /<a href="https:\/\/example\.com"/)
  })
})

test('writeHtml blocks </script>, </style>, event handler attributes and unsafe tags', () => {
  assert.throws(() =>
    writeHtml({
      tag: 'script',
      raw: { kind: 'script', content: 'var a="</ScRiPt><img src=x>"' },
    }),
  )
  assert.throws(() =>
    writeHtml({
      tag: 'style',
      raw: { kind: 'style', content: 'body{}</STYLE><script>' },
    }),
  )
  assert.throws(() => writeHtml({ tag: 'div', attrs: { onclick: 'alert(1)' } }))
  assert.throws(() => writeHtml({ tag: 'div', attrs: { ONLOAD: 'alert(1)' } }))
  // JSON script escapes <, >, &, U+2028, U+2029 so it cannot break out or split JS lines
  const jsonHtml = writeHtml({
    tag: 'script',
    attrs: { type: 'application/json' },
    raw: {
      kind: 'json',
      content: JSON.stringify({
        s: '</script><!--<script>\u2028\u2029&',
      }),
    },
  })
  assert.equal(jsonHtml.match(/<\/script>/gi)?.length, 1)
  assert.doesNotMatch(jsonHtml, /<!--|\u2028|\u2029/)
})

test('siteIcon rejects scripts, event handlers, url(), external colors and unbalanced tags', () => {
  const bad = [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><script>alert(1)</script></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M0 0" onclick="alert(1)"/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M0 0" fill="url(#x)"/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M0 0" fill="#ff0000"/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><g><path d="M0 0"/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M0 0"><path d="M1 1"/></path></svg>',
  ]
  for (const s of bad) assert.equal(siteIcon(s), undefined, s)
})

test('tileLayers ignores non-finite pattern size instead of emitting NaNpx', () => {
  const { css } = tileLayers(
    { tile: 'dots', size: NaN, strength: 20 } as never,
    LOOK.brand,
    LOOK.ink,
  )
  assert.doesNotMatch(css, /NaN/)
  assert.match(css, /18px 18px/)
})

test('policyHeader rejects ASCII control chars in reportUri and sitePolicy deduplicates img-src origins', () => {
  const policy = sitePolicy({
    scriptHashes: [],
    origins: { img: ['https://cdn.example.com'] },
    assetOrigins: ['https://cdn.example.com', 'https://media.example.com'],
  })
  const imgSrc = /img-src ([^;]+);/.exec(policy)![1]!
  assert.equal(
    imgSrc.split(' ').filter(x => x === 'https://cdn.example.com').length,
    1,
    imgSrc,
  )
  for (const uri of [
    'https://r.example.com/csp\x00report',
    'https://r.example.com/csp\x07report',
    'https://r.example.com/csp\x1freport',
    'https://r.example.com/csp\x7freport',
    'https://r.example.com/csp\r\nX-Evil: 1',
    'https://r.example.com/csp;default-src *',
  ]) {
    assert.doesNotMatch(
      policyHeader({ policy, reportUri: uri }),
      /report-uri/,
      JSON.stringify(uri),
    )
  }
})

test('checkBudgets falls back to default CSS ceiling when limits.css is NaN', () => {
  const ps = checkBudgets(
    {
      bytes: 1,
      styleBytes: BUDGETS.css + 1,
      scriptBytes: { base: 0, states: 0 },
      elements: 1,
      depth: 1,
    },
    { css: NaN },
  )
  assert.deepEqual(
    ps.map(p => p.path),
    ['css'],
  )
})

test('llmsIndex UTF-8 percent-encodes unicode whitespace and Markdown target delimiters', () => {
  const out = llmsIndex(
    {
      name: 'Site',
      pages: [{ title: 'P', path: 'a(b)\u00a0c\u2028d<e>\\f' }],
    },
    p => p,
  )
  assert.ok(out.includes('](/a%28b%29%C2%A0c%E2%80%A8d%3Ce%3E%5Cf)'), out)
})

test('subpaths preserves implicit absolute lineto after integer-formatted y followed by leading dot', () => {
  assert.deepEqual(subpaths('M0 0 L10 10 M5 5.0.5 10'), [
    'M0 0 L10 10 ',
    'M5 5L.5 10',
  ])
  assert.deepEqual(subpaths('M0 0 10 10 M5 5 20 20'), [
    'M0 0L10 10 ',
    'M5 5L20 20',
  ])
  assert.deepEqual(subpaths('M0 0 -5 -5 M1 1 -2 -2'), [
    'M0 0L-5 -5 ',
    'M1 1L-2 -2',
  ])
})

test('buildIdentity tracks island module even when component master omits props.island and instance overrides it', async () => {
  const doc = siteWith([
    {
      id: 'u1',
      kind: 'instance',
      name: 'u1',
      slot: {},
      component: 'box1',
      overrides: { part: { props: { island: 'counter' } } },
    } as Node,
  ])
  doc.components = [
    {
      id: 'box1',
      name: 'Box',
      root: {
        id: 'part',
        kind: 'island',
        name: 'part',
        slot: {},
        props: {} as never,
        children: [text('fb', 'Fallback')],
      },
      props: [],
      variants: [],
    },
  ] as never
  const idA = await buildIdentity(
    doc,
    { rows: {} },
    registryWith(counter({ module: 'export default function(){return 1}' })),
  )
  const idB = await buildIdentity(
    doc,
    { rows: {} },
    registryWith(counter({ module: 'export default function(){return 2}' })),
  )
  assert.notEqual(idA, idB)

  // Deterministic across plug-in registration order and file order
  const makeReg = (order: ['a', 'b'] | ['b', 'a']) => {
    const r = createRegistry()
    for (const name of order)
      r.use({
        name,
        version: 1,
        api: [API_VERSION],
        runs: ['build'],
        trust: 'declarative',
      })
    return r
  }
  const plain = siteWith([text('t', 'Hi')])
  const files1 = [
    { path: 'b.png', sha256: '222' },
    { path: 'a.png', sha256: '111' },
  ]
  const files2 = [...files1].reverse()
  assert.equal(
    await buildIdentity(plain, { rows: {} }, makeReg(['a', 'b']), files1),
    await buildIdentity(plain, { rows: {} }, makeReg(['b', 'a']), files2),
  )

  // Deterministic compilePage & compileSite output across repeated calls
  const reg = sampleRegistry()
  const site1 = compileSite(plain, { registry: reg, links })
  const site2 = compileSite(structuredClone(plain), { registry: reg, links })
  assert.deepEqual(site1, site2)
  const page1 = compilePage(plain, 'home', { registry: reg, links })
  const page2 = compilePage(structuredClone(plain), 'home', {
    registry: reg,
    links,
  })
  assert.deepEqual(page1, page2)
})
