import { SITE_PARTS } from '../../src/compile/siteParts.ts'
import '../asWritten.ts'
import assert from 'node:assert/strict'
import { withPattern } from '../withPattern.ts'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  compilePage,
  compileSurface,
  writeHtml,
} from '../../src/compile/index.ts'
import { toElements } from '../../src/compile/elements.ts'
import { shapeRefs } from '../../src/compile/elementsShape.ts'
import type { ElementCtx } from '../../src/compile/elementsBase.ts'
import type { Node } from '../../src/document/index.ts'
import { validateSite } from '../../src/validate/index.ts'
import { n, PROFILE, surfaceDoc, surfaceRegistry } from '../surfaceKit.ts'
import { node, sampleRegistry, siteWith } from '../kit.ts'
import { compiled, OLD_PAINTS, shape } from './currentColorKit.ts'

const links = { page: (s: string) => s, file: (s: string) => s, form: () => '' }
const html = (w: Node) =>
  writeHtml(
    toElements(w, {
      doc: { pages: [] },
      links,
      mode: 'live',
      parts: SITE_PARTS,
      classOf: new Map([[w.id, 'c0']]),
    } as ElementCtx)!,
  )
const styleOf = (s: string) => /style="([^"]*)"/.exec(s)?.[1] ?? ''
const found = (...children: Node[]) =>
  validateSite(siteWith(children), sampleRegistry()).map(p => [
    p.nodeId,
    p.path,
    p.message,
  ])
const ELLIPSE = { type: 'ellipse' }

// ---- validation: the shape's own fill and stroke colour take it, nothing else does

test('a shape fill and a stroke colour of "currentColor" are accepted, in a part of a group too', () => {
  assert.deepEqual(
    found(
      shape('a', { geometry: ELLIPSE, fill: 'currentColor' }),
      shape('b', {
        geometry: { type: 'path', d: 'M0 0L9 9', view: [10, 10] },
        fill: 'none',
        stroke: { color: 'currentColor', width: 2, dash: [1, 2] },
      }),
      shape(
        'g',
        { geometry: { type: 'group', combine: 'layer' } },
        {
          children: [
            shape(
              'p',
              { geometry: ELLIPSE, fill: 'currentColor' },
              { slot: { x: 0, y: 0, w: 5, h: 5 } },
            ),
          ],
        },
      ),
    ),
    [],
  )
})

test('"currentColor" is exactly that word: other spellings and a site colour of that name are refused at props.fill', () => {
  for (const fill of [
    'currentcolor',
    'CurrentColor',
    'current',
    { style: 'currentColor' },
    ['currentColor'],
  ]) {
    const r = found(shape('a', { geometry: ELLIPSE, fill }))
    assert.equal(r.length, 1, JSON.stringify(fill))
    assert.deepEqual(
      r[0]!.slice(0, 2),
      ['a', 'props.fill'],
      JSON.stringify(fill),
    )
  }
})

test('the refusal of a bad paint names "currentColor" among the paints a shape takes', () => {
  assert.deepEqual(found(shape('a', { geometry: ELLIPSE, fill: 'nope' })), [
    [
      'a',
      'props.fill',
      'Its fill is not a paint; it takes a site colour name, a #rrggbb colour, "currentColor" (the text colour around the shape), a gradient or "none", for example "brand", "#1f2937", {"from":"brand","to":"ink","angle":135}, "currentColor" or "none"',
    ],
  ])
})

test('a stroke with "currentColor" still needs its width, and a bad width or key is refused at props.stroke', () => {
  for (const stroke of [
    { color: 'currentColor' },
    { color: 'currentColor', width: 201 },
    { color: 'currentColor', width: 2, miterLimit: 4 },
    { color: 'currentColor', width: 2, dash: [1] },
  ]) {
    const r = found(shape('a', { geometry: ELLIPSE, stroke }))
    assert.equal(r.length, 1, JSON.stringify(stroke))
    assert.deepEqual(r[0]!.slice(0, 2), ['a', 'props.stroke'])
  }
  assert.equal(
    found(
      shape('a', { geometry: ELLIPSE, stroke: { color: 'nope', width: 2 } }),
    )[0]![2],
    'Its stroke is not a valid stroke; it takes {"color":<colour or "currentColor">,"width":0 to 200,"dash"?:[on,off],"cap"?:"butt"|"round"|"square","join"?:"miter"|"round"|"bevel","vectorEffect"?:"none"|"non-scaling-stroke"}, for example {"color":"ink","width":2}',
  )
})

test('a mark, a gradient stop, a chart series and a diagram node refuse "currentColor" at props.marks or props.geometry, in a sentence that says so', () => {
  const marks = (m: object) =>
    found(shape('a', { geometry: { type: 'scene' }, marks: [m] }))
  assert.deepEqual(marks({ rect: [0, 0, 5, 5], fill: 'currentColor' }), [
    [
      'a',
      'props.marks',
      'Its marks mark 0 cannot be filled "currentColor"; only the shape\'s own fill and stroke follow the text colour, so give the mark a colour or leave its fill out to take the shape\'s.',
    ],
  ])
  assert.deepEqual(
    marks({
      line: [0, 0, 5, 5],
      stroke: { color: 'currentColor', width: 1 },
    }),
    [
      [
        'a',
        'props.marks',
        'Its marks mark 0 cannot be stroked "currentColor"; only the shape\'s own fill and stroke follow the text colour, so give the mark a colour or leave its stroke out to take the shape\'s.',
      ],
    ],
  )
  const gradient = (fill: object) =>
    found(shape('a', { geometry: ELLIPSE, fill }))
  for (const fill of [
    { from: 'currentColor', to: 'ink' },
    { from: 'ink', to: 'currentColor' },
    {
      stops: [
        { color: 'currentColor', at: 0 },
        { color: 'ink', at: 100 },
      ],
    },
  ])
    assert.deepEqual(gradient(fill), [
      [
        'a',
        'props.fill',
        'Its fill is a gradient with a colour of "currentColor"; only a whole fill or stroke follows the text colour, so name a site colour or a #rrggbb in each stop.',
      ],
    ])
  const chart = found(
    shape('a', {
      geometry: {
        type: 'chart',
        chart: 'bar',
        series: [{ name: 's', values: [1, 2], color: 'currentColor' }],
      },
    }),
  )
  assert.deepEqual(
    chart.map(r => r.slice(0, 2)),
    [['a', 'props.geometry']],
  )
  const diagram = found(
    shape('a', {
      geometry: {
        type: 'diagram',
        nodes: [{ id: 'x', label: 'X', fill: 'currentColor' }],
        edges: [],
      },
    }),
  )
  assert.deepEqual(
    diagram.map(r => r.slice(0, 2)),
    [['a', 'props.geometry']],
  )
})

// ---- compile

test('a shape fills and strokes in "currentColor": fill:currentColor and stroke:currentColor, no variable', () => {
  assert.equal(
    styleOf(html(shape('s', { geometry: ELLIPSE, fill: 'currentColor' }))),
    '--s-ar:1/1;fill:currentColor',
  )
  assert.equal(
    styleOf(
      html(
        shape('s', {
          geometry: { type: 'path', d: 'M2 6L8 12L14 6', view: [16, 16] },
          fill: 'none',
          stroke: { color: 'currentColor', width: 2, dash: [1, 2] },
        }),
      ),
    ),
    'fill:none;stroke:currentColor;stroke-width:2;stroke-dasharray:1 2',
  )
  // a line has no fill, a stroke that is only the shape's own paints every mark that names none
  assert.match(
    styleOf(
      html(
        shape('s', {
          geometry: { type: 'line', from: [0, 10], to: [100, 90] },
          stroke: { color: 'currentColor', width: 3 },
        }),
      ),
    ),
    /fill:none;stroke:currentColor;stroke-width:3/,
  )
})

test('a part of a group, the group and a scene mark that names no paint follow the text colour', () => {
  const g = html(
    shape(
      'g',
      {
        geometry: { type: 'group', combine: 'union' },
        fill: 'currentColor',
      },
      {
        children: [
          shape(
            'p',
            { geometry: ELLIPSE },
            { slot: { x: 0, y: 0, w: 5, h: 5 } },
          ),
        ],
      },
    ),
  )
  assert.match(g, /<g style="fill:currentColor">/)
  const own = html(
    shape(
      'g',
      { geometry: { type: 'group', combine: 'layer' } },
      {
        children: [
          shape(
            'p',
            { geometry: ELLIPSE, fill: 'currentColor' },
            { slot: { x: 0, y: 0, w: 5, h: 5 } },
          ),
        ],
      },
    ),
  )
  assert.match(own, /fill:currentColor/)
  const scene = html(
    shape('sc', {
      geometry: { type: 'scene' },
      fill: 'currentColor',
      stroke: { color: 'currentColor', width: 1 },
      marks: [{ rect: [0, 0, 10, 10] }, { label: 'Hi', at: [5, 5] }],
    }),
  )
  assert.equal(
    [...scene.matchAll(/style="([^"]*)"/g)].filter(m =>
      /fill:currentColor;stroke:currentColor;stroke-width:1/.test(m[1]!),
    ).length >= 1,
    true,
    scene,
  )
  assert.doesNotMatch(scene, /var\(--s-brand\)/)
})

test('"currentColor" is kept out of the site colours the stylesheet writes', () => {
  assert.equal(
    shapeRefs({
      geometry: ELLIPSE,
      fill: 'currentColor',
      stroke: { color: 'currentColor', width: 2 },
    }),
    '',
  )
  assert.equal(
    shapeRefs({
      geometry: ELLIPSE,
      fill: 'ink',
      stroke: { color: 'currentColor', width: 2 },
    }),
    'var(--s-ink)',
  )
})

test('a document that uses none of the new forms compiles byte for byte as at 036d1bea', () => {
  assert.equal(
    withPattern(compiled()),
    readFileSync(
      new URL('./currentColor-baseline.036d1bea.html.txt', import.meta.url),
      'utf8',
    ),
  )
  assert.ok(OLD_PAINTS.length >= 8)
})

// ---- a surface

test('a surface takes "currentColor" as a site does and writes it as a class', () => {
  const doc = surfaceDoc(
    n('c', 'shape', {
      props: {
        geometry: { type: 'path', d: 'M2 6L8 12L14 6', view: [16, 16] },
        fill: 'none',
        stroke: { color: 'currentColor', width: 2 },
      },
    }),
    n('d', 'shape', { props: { geometry: ELLIPSE, fill: 'currentColor' } }),
  )
  assert.deepEqual(validateSite(doc, surfaceRegistry(), PROFILE), [])
  const r = compileSurface(doc, {
    registry: surfaceRegistry(),
    profile: PROFILE,
    links,
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  assert.match(
    r.css,
    /\{fill:none!important;stroke:currentColor!important;stroke-width:2!important\}/,
  )
  assert.match(r.css, /fill:currentColor!important/)
  // a mark on a surface is refused as on a site
  const bad = surfaceDoc(
    n('m', 'shape', {
      props: {
        geometry: { type: 'scene' },
        marks: [{ rect: [0, 0, 5, 5], fill: 'currentColor' }],
      },
    }),
  )
  assert.deepEqual(
    validateSite(bad, surfaceRegistry(), PROFILE).map(p => [p.nodeId, p.path]),
    [['m', 'props.marks']],
  )
})

test("a chevron inside a button writes no colour of its own, so the button's hover colour reaches it", () => {
  const btn: Node = {
    ...node('btn', 'button'),
    props: { label: 'Open' },
    style: { base: { color: 'ink' }, hover: { color: 'brand' } },
    children: [
      shape(
        'chev',
        {
          geometry: { type: 'path', d: 'M2 6L8 12L14 6', view: [16, 16] },
          fill: 'none',
          stroke: { color: 'currentColor', width: 2 },
        },
        { placement: { mode: 'behind' } },
      ),
    ],
  }
  const r = compilePage(siteWith([btn]), 'home', {
    registry: sampleRegistry(),
    mode: 'live',
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  assert.match(
    r.html,
    /<svg [^>]*style="fill:none;stroke:currentColor;stroke-width:2"/,
  )
  assert.match(r.html, /:where\(:hover\)\{color:var\(--s-brand\)\}/)
})

test("a chevron in currentColor follows a button's colour set by a has entry, and a card's set by focusWithin; a button itself takes no focusWithin", () => {
  const chev = (id: string) =>
    shape(
      id,
      {
        geometry: { type: 'path', d: 'M2 6L8 12L14 6', view: [16, 16] },
        fill: 'none',
        stroke: { color: 'currentColor', width: 2 },
      },
      { placement: { mode: 'behind' } },
    )
  const btn: Node = {
    ...node('btn', 'button'),
    props: { label: 'Open' },
    style: {
      base: { color: 'ink' },
      has: [{ before: 'text', decl: { color: 'brand' } }],
    },
    children: [chev('c1')],
  }
  const card: Node = {
    ...node('card', 'box'),
    style: { base: { color: 'ink' }, focusWithin: { color: 'accent' } },
    children: [
      {
        ...node('more', 'button'),
        props: { label: 'More' },
        children: [chev('c2')],
      },
    ],
  }
  const words: Node = {
    ...node('t', 'text'),
    props: { level: 'p', runs: [{ text: 'Hi' }] },
  }
  assert.deepEqual(found(words, btn, card), [])
  const r = compilePage(siteWith([words, btn, card]), 'home', {
    registry: sampleRegistry(),
    mode: 'live',
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  const svgs = [...r.html.matchAll(/<svg [^>]*style="([^"]*)"/g)].map(m => m[1])
  assert.deepEqual(svgs, [
    'fill:none;stroke:currentColor;stroke-width:2',
    'fill:none;stroke:currentColor;stroke-width:2',
  ])
  // the has entry is the button's base colour; the card's focus-within colour is the text colour its button inherits
  const b = /<button class="(c\d+)"[^>]*>(?:(?!<\/button>).)*Open/.exec(
    r.html,
  )![1]!
  assert.match(r.css, new RegExp(`\\.${b}\\{[^}]*color:var\\(--s-brand\\)`))
  assert.match(
    r.css,
    /:where\(:focus-within\)\{color:var\(--s-accent,var\(--s-brand\)\)\}/,
  )
  assert.deepEqual(
    found({ ...btn, style: { focusWithin: { color: 'brand' } } }).map(
      p => p[1],
    ),
    ['style.focusWithin'],
  )
})
