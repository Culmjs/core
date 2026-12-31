import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  KINDS,
  STROKE_CAPS,
  STROKE_JOINS,
  STROKE_VECTOR_EFFECTS,
  compileFrame,
  compilePage,
  compileSurface,
  validateSite,
  writeHtml,
  type HtmlNode,
  type Node,
} from '../../src/index.ts'
import { toElements } from '../../src/compile/elements.ts'
import type { ElementCtx } from '../../src/compile/elementsBase.ts'
import { prepareCompound } from '../../src/compile/pathStrokes.ts'
import { SITE_PARTS } from '../../src/compile/siteParts.ts'
import { catalogue } from '../../src/ops/index.ts'
import { LOOK, sampleRegistry, siteWith } from '../kit.ts'
import { n, PROFILE, surfaceDoc, surfaceRegistry } from '../surfaceKit.ts'

const links = { page: (s: string) => s, file: (s: string) => s, form: () => '' }
const PATH = { type: 'path', d: 'M10 10L50 90L90 10', view: [100, 100] }
const SLOT = { x: 0, y: 0, w: 100, h: 100 }

const shape = (id: string, props: object, more: Partial<Node> = {}): Node =>
  ({ id, kind: 'shape', name: id, slot: {}, props, ...more }) as Node

const part = (
  id: string,
  props: object,
  more: Partial<Node> = {},
  slot = SLOT,
): Node => shape(id, props, { slot, ...more })

const group = (
  id: string,
  combine: 'layer' | 'union' | 'subtract' | undefined,
  kids: Node[],
  props: object = {},
  more: Partial<Node> = {},
): Node =>
  shape(
    id,
    {
      geometry: {
        type: 'group',
        view: [100, 100],
        ...(combine ? { combine } : {}),
      },
      ...props,
    },
    { children: kids, ...more },
  )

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

const found = (...children: Node[]) =>
  validateSite(siteWith(children), sampleRegistry()).map(p => [
    p.nodeId,
    p.path,
    p.message,
  ])

test('allowlisted cap, join and vectorEffect values pass validation on standalone shapes, groups and marks', () => {
  assert.deepEqual(STROKE_CAPS, ['butt', 'round', 'square'])
  assert.deepEqual(STROKE_JOINS, ['miter', 'round', 'bevel'])
  assert.deepEqual(STROKE_VECTOR_EFFECTS, ['none', 'non-scaling-stroke'])

  for (const cap of STROKE_CAPS)
    for (const join of STROKE_JOINS)
      for (const vectorEffect of STROKE_VECTOR_EFFECTS)
        assert.deepEqual(
          found(
            shape('p', {
              geometry: PATH,
              fill: 'none',
              stroke: {
                color: 'ink',
                width: 2,
                dash: [4, 2],
                cap,
                join,
                vectorEffect,
              },
            }),
          ),
          [],
          `${cap}/${join}/${vectorEffect}`,
        )

  assert.deepEqual(
    found(
      shape('cc', {
        geometry: PATH,
        fill: 'none',
        stroke: {
          color: 'currentColor',
          width: 2,
          cap: 'round',
          join: 'bevel',
          vectorEffect: 'non-scaling-stroke',
        },
      }),
      group(
        'grp',
        'layer',
        [
          part('p1', { geometry: PATH, fill: 'none' }),
          part('p2', {
            geometry: PATH,
            fill: 'none',
            stroke: {
              color: 'brand',
              width: 3,
              cap: 'square',
              join: 'miter',
              vectorEffect: 'none',
            },
          }),
        ],
        {
          fill: 'none',
          stroke: {
            color: 'ink',
            width: 2,
            cap: 'round',
            join: 'round',
            vectorEffect: 'non-scaling-stroke',
          },
        },
      ),
      shape('sc', {
        geometry: { type: 'scene', view: [100, 100] },
        marks: [
          {
            path: 'M10 10L90 90',
            stroke: {
              color: 'ink',
              width: 2,
              cap: 'round',
              join: 'bevel',
              vectorEffect: 'non-scaling-stroke',
            },
          },
        ],
      }),
    ),
    [],
  )
})

test('invalid cap, join, vectorEffect or unknown stroke keys are refused on standalone shapes, group parts and marks', () => {
  const badStrokes: object[] = [
    { color: 'ink', width: 2, cap: 'flat' },
    { color: 'ink', width: 2, cap: 'Round' },
    { color: 'ink', width: 2, cap: 'round;fill:red' },
    { color: 'ink', width: 2, cap: '' },
    { color: 'ink', width: 2, cap: true },
    { color: 'ink', width: 2, cap: null },
    { color: 'ink', width: 2, join: 'arcs' },
    { color: 'ink', width: 2, join: 'miter-clip' },
    { color: 'ink', width: 2, join: 'Bevel' },
    { color: 'ink', width: 2, join: 'round;opacity:0' },
    { color: 'ink', width: 2, join: 1 },
    { color: 'ink', width: 2, vectorEffect: 'non-scaling-size' },
    { color: 'ink', width: 2, vectorEffect: 'non-rotation' },
    { color: 'ink', width: 2, vectorEffect: 'fixed-position' },
    { color: 'ink', width: 2, vectorEffect: 'Non-Scaling-Stroke' },
    { color: 'ink', width: 2, vectorEffect: 'non-scaling-stroke;fill:red' },
    { color: 'ink', width: 2, vectorEffect: true },
    { color: 'ink', width: 2, vectorEffect: false },
    { color: 'ink', width: 2, linecap: 'round' },
    { color: 'ink', width: 2, linejoin: 'round' },
    { color: 'ink', width: 2, 'vector-effect': 'non-scaling-stroke' },
    { color: 'ink', width: 2, miterLimit: 4 },
  ]
  for (const stroke of badStrokes) {
    const solo = found(shape('a', { geometry: PATH, stroke }))
    assert.deepEqual(
      solo.map(p => p.slice(0, 2)),
      [['a', 'props.stroke']],
      `solo ${JSON.stringify(stroke)}`,
    )
    const grouped = found(
      group('g', 'layer', [part('c', { geometry: PATH, stroke })]),
    )
    assert.deepEqual(
      grouped.map(p => p.slice(0, 2)),
      [['c', 'props.stroke']],
      `grouped ${JSON.stringify(stroke)}`,
    )
    const mark = found(
      shape('m', {
        geometry: { type: 'scene' },
        marks: [{ path: 'M0 0L10 10', stroke }],
      }),
    )
    assert.deepEqual(
      mark.map(p => p.slice(0, 2)),
      [['m', 'props.marks']],
      `mark ${JSON.stringify(stroke)}`,
    )
  }

  // currentColor stays refused in a mark's stroke even with valid cap/join/vectorEffect
  const markCc = found(
    shape('m', {
      geometry: { type: 'scene' },
      marks: [
        {
          path: 'M0 0L10 10',
          stroke: {
            color: 'currentColor',
            width: 2,
            cap: 'round',
            join: 'round',
            vectorEffect: 'non-scaling-stroke',
          },
        },
      ],
    }),
  )
  assert.deepEqual(
    markCc.map(p => p.slice(0, 2)),
    [['m', 'props.marks']],
  )
  assert.match(markCc[0]![2]!, /cannot be stroked "currentColor"/)
})

test('KINDS.shape.props.stroke.hint and catalogue describe cap, join and vectorEffect within the hint limit', () => {
  const hint = KINDS.shape.props.stroke!.hint!
  assert.ok(hint.length <= 300, `${hint.length}`)
  for (const word of ['cap', 'join', 'vectorEffect', 'non-scaling-stroke'])
    assert.ok(hint.includes(word), word)
  const cat = catalogue(sampleRegistry(), { what: 'kinds', id: 'shape' })
  assert.ok(cat.ok && 'rows' in cat)
  const row = (cat.rows as { key: string; hint?: string }[]).find(
    r => r.key === 'stroke',
  )
  assert.equal(row?.hint, hint)
})

test('standalone shapes emit stroke-linecap and stroke-linejoin on svg and vector-effect on the drawn geometry element', () => {
  const out = html(
    shape('p', {
      geometry: PATH,
      fill: 'none',
      stroke: {
        color: 'ink',
        width: 2,
        dash: [4, 2],
        cap: 'round',
        join: 'bevel',
        vectorEffect: 'non-scaling-stroke',
      },
    }),
  )
  assert.match(
    out,
    /^<svg [^>]*style="fill:none;stroke:var\(--s-ink\);stroke-width:2;stroke-dasharray:4 2;stroke-linecap:round;stroke-linejoin:bevel"><path d="M10 10L50 90L90 10" style="vector-effect:non-scaling-stroke"><\/path><\/svg>$/,
  )

  const explicitNone = html(
    shape('p2', {
      geometry: PATH,
      fill: 'none',
      stroke: {
        color: 'ink',
        width: 2,
        cap: 'butt',
        join: 'miter',
        vectorEffect: 'none',
      },
    }),
  )
  assert.match(
    explicitNone,
    /style="fill:none;stroke:var\(--s-ink\);stroke-width:2;stroke-linecap:butt;stroke-linejoin:miter"><path d="M10 10L50 90L90 10" style="vector-effect:none"><\/path>/,
  )

  // Every primitive geometry receives vector-effect on its graphics element
  for (const [geometry, tag] of [
    [{ type: 'rect' }, 'rect'],
    [{ type: 'ellipse' }, 'ellipse'],
    [{ type: 'line', from: [0, 50], to: [100, 50] }, 'line'],
    [{ type: 'polygon', sides: 5 }, 'polygon'],
    [{ type: 'star', points: 5, inner: 0.4 }, 'polygon'],
    [{ type: 'blob', seed: 3 }, 'path'],
    [
      {
        type: 'curve',
        points: [
          [10, 50],
          [50, 10],
          [90, 50],
        ],
      },
      'path',
    ],
    [{ type: 'arc', start: 0, end: 180 }, 'path'],
    [{ type: 'wave', amp: 10, freq: 2 }, 'path'],
  ] as const) {
    const rendered = html(
      shape('g', {
        geometry,
        fill: 'none',
        stroke: {
          color: 'ink',
          width: 2,
          cap: 'square',
          join: 'round',
          vectorEffect: 'non-scaling-stroke',
        },
      }),
    )
    assert.match(
      rendered,
      new RegExp(`<${tag} [^>]*style="[^"]*vector-effect:non-scaling-stroke`),
      `${geometry.type} (${rendered})`,
    )
    assert.match(
      rendered,
      /stroke-linecap:square;stroke-linejoin:round/,
      geometry.type,
    )
  }
})

test('grouped paths inherit and override cap, join and vectorEffect across layer, union, subtract and nested groups', () => {
  // layer: group stroke inherits to child without own stroke; child override wins including vectorEffect: 'none'
  const layered = html(
    group(
      'g',
      'layer',
      [
        part('a', { geometry: PATH, fill: 'none' }),
        part('b', {
          geometry: PATH,
          fill: 'none',
          stroke: {
            color: 'brand',
            width: 3,
            cap: 'square',
            join: 'bevel',
            vectorEffect: 'none',
          },
        }),
        part('c', {
          geometry: PATH,
          fill: 'none',
          stroke: { color: 'accent', width: 4 },
        }),
      ],
      {
        fill: 'none',
        stroke: {
          color: 'ink',
          width: 2,
          cap: 'round',
          join: 'round',
          vectorEffect: 'non-scaling-stroke',
        },
      },
    ),
  )
  assert.match(
    layered,
    /^<svg [^>]*style="fill:none;stroke:var\(--s-ink\);stroke-width:2;stroke-linecap:round;stroke-linejoin:round">/,
  )
  const paths = [...layered.matchAll(/<path [^>]*>/g)].map(m => m[0])
  assert.equal(paths.length, 3)
  assert.match(paths[0]!, /style="vector-effect:non-scaling-stroke"/)
  assert.match(paths[1]!, /style="vector-effect:none"/)
  // child c sets its own stroke color/width without vectorEffect, inheriting the group's vectorEffect as it inherits cap/join
  assert.match(paths[2]!, /style="vector-effect:non-scaling-stroke"/)
  assert.match(layered, /stroke-linecap:square;stroke-linejoin:bevel/)

  // layer with no stroke on group: only the child that sets vectorEffect emits it
  const childOnly = html(
    group('g2', 'layer', [
      part('a', {
        geometry: PATH,
        fill: 'none',
        stroke: {
          color: 'ink',
          width: 2,
          cap: 'round',
          join: 'bevel',
          vectorEffect: 'non-scaling-stroke',
        },
      }),
      part('b', {
        geometry: PATH,
        fill: 'none',
        stroke: { color: 'brand', width: 2 },
      }),
    ]),
  )
  const childPaths = [...childOnly.matchAll(/<path [^>]*>/g)].map(m => m[0])
  assert.equal(childPaths.length, 2)
  assert.match(childPaths[0]!, /style="vector-effect:non-scaling-stroke"/)
  assert.doesNotMatch(childPaths[1]!, /vector-effect/)

  // union: outer group's cap, join and vectorEffect rule; child's own stroke is ignored
  const union = html(
    group(
      'gu',
      'union',
      [
        part('a', {
          geometry: PATH,
          stroke: {
            color: 'brand',
            width: 8,
            cap: 'butt',
            vectorEffect: 'none',
          },
        }),
        group(
          'inner',
          'layer',
          [part('b', { geometry: PATH })],
          {},
          { slot: SLOT },
        ),
      ],
      {
        fill: 'none',
        stroke: {
          color: 'ink',
          width: 2,
          cap: 'round',
          join: 'bevel',
          vectorEffect: 'non-scaling-stroke',
        },
      },
    ),
  )
  assert.match(union, /stroke-linecap:round;stroke-linejoin:bevel/)
  assert.doesNotMatch(union, /stroke-linecap:butt|vector-effect:none/)
  const unionPaths = [...union.matchAll(/<path [^>]*>/g)].map(m => m[0])
  assert.equal(unionPaths.length, 2)
  for (const p of unionPaths)
    assert.match(p, /style="vector-effect:non-scaling-stroke"/)

  // subtract: subject gets outer stroke and vector-effect; mask cutters stay fill:#000;stroke:none with no vector-effect
  const subtract = html(
    group(
      'gs',
      'subtract',
      [
        part('subj', { geometry: PATH }),
        part('cut1', {
          geometry: PATH,
          stroke: {
            color: 'brand',
            width: 5,
            vectorEffect: 'non-scaling-stroke',
          },
        }),
      ],
      {
        fill: 'none',
        stroke: {
          color: 'ink',
          width: 2,
          cap: 'square',
          join: 'round',
          vectorEffect: 'non-scaling-stroke',
        },
      },
    ),
  )
  const mask = /<mask[\s\S]*<\/mask>/.exec(subtract)![0]
  assert.doesNotMatch(mask, /vector-effect/)
  assert.match(mask, /fill:#000;stroke:none/)
  const body = subtract.slice(subtract.indexOf('</defs>'))
  assert.match(body, /<path [^>]*style="vector-effect:non-scaling-stroke"/)
})

test('scene marks emit cap, join and vectorEffect while scene text keeps stroke:none and no vector-effect', () => {
  const out = html(
    shape('sc', {
      geometry: { type: 'scene', view: [100, 100] },
      fill: 'none',
      stroke: {
        color: 'ink',
        width: 2,
        cap: 'round',
        join: 'bevel',
        vectorEffect: 'non-scaling-stroke',
      },
      marks: [
        { path: 'M10 10L90 90' },
        {
          line: [10, 90, 90, 10],
          stroke: {
            color: 'brand',
            width: 3,
            cap: 'square',
            vectorEffect: 'none',
          },
        },
        { label: 'Note', at: [50, 50] },
      ],
    }),
  )
  assert.match(
    out,
    /<path d="M10 10L90 90" style="fill:none;stroke:var\(--s-ink\);stroke-width:2;stroke-linecap:round;stroke-linejoin:bevel;vector-effect:non-scaling-stroke"><\/path>/,
  )
  assert.match(
    out,
    /<line [^>]*style="fill:none;stroke:var\(--s-brand\);stroke-width:3;stroke-linecap:square;vector-effect:none"><\/line>/,
  )
  const textEl = /<text[^>]*>Note<\/text>/.exec(out)![0]
  assert.match(textEl, /stroke:none/)
  assert.doesNotMatch(textEl, /vector-effect/)
})

test('compileFrame SVG export preserves cap, join and vector-effect and stays byte-identical when omitted', () => {
  const basic = shape('p', {
    geometry: PATH,
    fill: 'none',
    stroke: { color: 'ink', width: 2 },
  })
  const opts = { registry: sampleRegistry() }
  const plain = compileFrame(
    { node: basic, width: 100, height: 100, look: LOOK, format: 'svg' },
    opts,
  )
  assert.ok(plain.ok)
  assert.equal(
    plain.svg,
    '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100" preserveAspectRatio="xMidYMid meet" aria-hidden="true" style="fill:none;stroke:#111111;stroke-width:2"><path d="M10 10L50 90L90 10"></path></svg>',
  )
  assert.doesNotMatch(
    plain.svg!,
    /stroke-linecap|stroke-linejoin|vector-effect/,
  )

  const styled = shape('p', {
    geometry: PATH,
    fill: 'none',
    stroke: {
      color: 'ink',
      width: 2,
      cap: 'round',
      join: 'bevel',
      vectorEffect: 'non-scaling-stroke',
    },
  })
  const rich = compileFrame(
    { node: styled, width: 200, height: 200, look: LOOK, format: 'svg' },
    opts,
  )
  assert.ok(rich.ok)
  assert.equal(
    rich.svg,
    '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 100 100" preserveAspectRatio="xMidYMid meet" aria-hidden="true" style="fill:none;stroke:#111111;stroke-width:2;stroke-linecap:round;stroke-linejoin:bevel"><path d="M10 10L50 90L90 10" style="vector-effect:non-scaling-stroke"></path></svg>',
  )

  // Grouped path with omitted options stays completely clean of new properties
  const basicGroup = group('g', 'layer', [
    part('p1', {
      geometry: PATH,
      fill: 'none',
      stroke: { color: 'ink', width: 2 },
    }),
  ])
  const plainGroup = compileFrame(
    { node: basicGroup, width: 100, height: 100, look: LOOK, format: 'svg' },
    opts,
  )
  assert.ok(plainGroup.ok)
  assert.doesNotMatch(
    plainGroup.svg!,
    /stroke-linecap|stroke-linejoin|vector-effect/,
  )
})

test('compileSurface lifts stroke-linecap, stroke-linejoin and vector-effect to classes with no new attributes', () => {
  const doc = surfaceDoc(
    n('s', 'shape', {
      props: {
        geometry: PATH,
        fill: 'none',
        stroke: {
          color: 'ink',
          width: 2,
          cap: 'round',
          join: 'bevel',
          vectorEffect: 'non-scaling-stroke',
        },
      },
    }),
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
    /stroke-linecap:round!important;stroke-linejoin:bevel!important/,
  )
  assert.match(r.css, /\{vector-effect:non-scaling-stroke!important\}/)
  assert.doesNotMatch(JSON.stringify(r.tree), /vector-effect/)
})

test('prepareCompound preserves vector-effect on split subpaths and stays identical when omitted', () => {
  const plain: HtmlNode = {
    tag: 'path',
    attrs: { d: 'M0 0L10 10M20 20L30 30' },
  }
  assert.equal(prepareCompound(plain), true)
  const plainHtml = writeHtml(plain)
  assert.doesNotMatch(plainHtml, /vector-effect/)

  const nonScaling: HtmlNode = {
    tag: 'path',
    attrs: {
      d: 'M0 0L10 10M20 20L30 30',
      style: 'vector-effect:non-scaling-stroke',
    },
  }
  assert.equal(prepareCompound(nonScaling), true)
  const nsHtml = writeHtml(nonScaling)
  assert.doesNotMatch(nsHtml, /^<g [^>]*style=/)
  assert.equal(
    (nsHtml.match(/vector-effect:non-scaling-stroke/g) ?? []).length,
    3,
  )
})

test('unvalidated stroke inputs cannot inject CSS via cap, join or vectorEffect', () => {
  const evil = shape('evil', {
    geometry: PATH,
    fill: 'none',
    stroke: {
      color: 'ink',
      width: 2,
      cap: 'round;background:url(https://evil.test)' as never,
      join: 'bevel;color:red' as never,
      vectorEffect: 'non-scaling-stroke;opacity:0' as never,
    },
  })
  const out = html(evil)
  assert.doesNotMatch(
    out,
    /evil\.test|stroke-linecap|stroke-linejoin|vector-effect/,
  )
  const page = compilePage(
    siteWith([
      shape('ok', {
        geometry: PATH,
        fill: 'none',
        stroke: { color: 'ink', width: 2 },
      }),
    ]),
    'home',
    { registry: sampleRegistry() },
  )
  assert.ok(page.ok)
  assert.doesNotMatch(page.html, /stroke-linecap|stroke-linejoin|vector-effect/)
})
