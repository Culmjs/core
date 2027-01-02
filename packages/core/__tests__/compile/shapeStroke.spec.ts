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

const part = (id: string, props: object, slot = SLOT): Node =>
  shape(id, props, { slot })

const group = (
  id: string,
  combine: 'layer' | 'union' | 'subtract',
  kids: Node[],
  props: object = {},
  more: Partial<Node> = {},
): Node =>
  shape(
    id,
    { geometry: { type: 'group', view: [100, 100], combine }, ...props },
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

test('allowlisted cap, join and vectorEffect validate on standalone shapes, groups and marks; invalid values are refused', () => {
  assert.deepEqual(STROKE_CAPS, ['butt', 'round', 'square'])
  assert.deepEqual(STROKE_JOINS, ['miter', 'round', 'bevel'])
  assert.deepEqual(STROKE_VECTOR_EFFECTS, ['none', 'non-scaling-stroke'])

  const validCombos = [
    { cap: 'butt', join: 'miter', vectorEffect: 'none' },
    { cap: 'round', join: 'round', vectorEffect: 'non-scaling-stroke' },
    { cap: 'square', join: 'bevel', vectorEffect: 'non-scaling-stroke' },
  ]
  for (const opts of validCombos)
    assert.deepEqual(
      found(
        shape('p', {
          geometry: PATH,
          fill: 'none',
          stroke: { color: 'ink', width: 2, dash: [4, 2], ...opts },
        }),
      ),
      [],
      JSON.stringify(opts),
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

  const badStrokes: object[] = [
    { color: 'ink', width: 2, cap: 'flat' },
    { color: 'ink', width: 2, join: 'arcs' },
    { color: 'ink', width: 2, vectorEffect: 'non-scaling-size' },
    { color: 'ink', width: 2, vectorEffect: true },
    { color: 'ink', width: 2, cap: 'round;fill:red' },
    { color: 'ink', width: 2, linecap: 'round' },
    { color: 'ink', width: 2, miterLimit: 4 },
  ]
  for (const stroke of badStrokes) {
    assert.deepEqual(
      found(shape('a', { geometry: PATH, stroke })).map(p => p.slice(0, 2)),
      [['a', 'props.stroke']],
      JSON.stringify(stroke),
    )
    assert.deepEqual(
      found(group('g', 'layer', [part('c', { geometry: PATH, stroke })])).map(
        p => p.slice(0, 2),
      ),
      [['c', 'props.stroke']],
      JSON.stringify(stroke),
    )
    assert.deepEqual(
      found(
        shape('m', {
          geometry: { type: 'scene' },
          marks: [{ path: 'M0 0L10 10', stroke }],
        }),
      ).map(p => p.slice(0, 2)),
      [['m', 'props.marks']],
      JSON.stringify(stroke),
    )
  }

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

  const hint = KINDS.shape.props.stroke!.hint!
  assert.ok(hint.length <= 300)
  for (const w of ['cap', 'join', 'vectorEffect', 'non-scaling-stroke'])
    assert.ok(hint.includes(w), w)
  const cat = catalogue(sampleRegistry(), { what: 'kinds', id: 'shape' })
  assert.ok(cat.ok && 'rows' in cat)
  assert.equal(
    (cat.rows as { key: string; hint?: string }[]).find(r => r.key === 'stroke')
      ?.hint,
    hint,
  )
})

test('standalone, grouped and scene shapes emit stroke-linecap, stroke-linejoin and non-inheriting vector-effect', () => {
  const solo = html(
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
    solo,
    /^<svg [^>]*style="fill:none;stroke:var\(--s-ink\);stroke-width:2;stroke-dasharray:4 2;stroke-linecap:round;stroke-linejoin:bevel"><path d="M10 10L50 90L90 10" style="vector-effect:non-scaling-stroke"><\/path><\/svg>$/,
  )

  // layer: group stroke inherits to child without own stroke; child override wins including vectorEffect: none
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
  )
  const lPaths = [...layered.matchAll(/<path [^>]*>/g)].map(m => m[0])
  assert.equal(lPaths.length, 2)
  assert.match(lPaths[0]!, /style="vector-effect:non-scaling-stroke"/)
  assert.match(lPaths[1]!, /style="vector-effect:none"/)
  assert.match(layered, /stroke-linecap:square;stroke-linejoin:miter/)

  // union: outer paint governs nested groups; child stroke is ignored
  const union = html(
    group(
      'gu',
      'union',
      [
        part('a', {
          geometry: PATH,
          stroke: { color: 'brand', width: 8, vectorEffect: 'none' },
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
  assert.doesNotMatch(union, /vector-effect:none/)
  for (const p of [...union.matchAll(/<path [^>]*>/g)].map(m => m[0]))
    assert.match(p, /style="vector-effect:non-scaling-stroke"/)

  // subtract: subject gets outer vector-effect; mask cutters keep fill:#000;stroke:none with no vector-effect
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
  assert.match(
    subtract.slice(subtract.indexOf('</defs>')),
    /<path [^>]*style="vector-effect:non-scaling-stroke"/,
  )

  // scene marks inherit or override while scene text stays stroke:none with no vector-effect
  const scene = html(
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
          stroke: { color: 'brand', width: 3, vectorEffect: 'none' },
        },
        { label: 'Note', at: [50, 50] },
      ],
    }),
  )
  assert.match(
    scene,
    /<path d="M10 10L90 90" style="fill:none;stroke:var\(--s-ink\);stroke-width:2;stroke-linecap:round;stroke-linejoin:bevel;vector-effect:non-scaling-stroke"><\/path>/,
  )
  assert.match(scene, /<line [^>]*vector-effect:none"><\/line>/)
  const textEl = /<text[^>]*>Note<\/text>/.exec(scene)![0]
  assert.match(textEl, /stroke:none/)
  assert.doesNotMatch(textEl, /vector-effect/)
})

test('legacy SVG export stays byte-identical on omission; surface, split compound paths and unvalidated inputs behave safely', () => {
  const opts = { registry: sampleRegistry() }
  const plain = compileFrame(
    {
      node: shape('p', {
        geometry: PATH,
        fill: 'none',
        stroke: { color: 'ink', width: 2 },
      }),
      width: 100,
      height: 100,
      look: LOOK,
      format: 'svg',
    },
    opts,
  )
  assert.ok(plain.ok)
  assert.equal(
    plain.svg,
    '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100" preserveAspectRatio="xMidYMid meet" aria-hidden="true" style="fill:none;stroke:#111111;stroke-width:2"><path d="M10 10L50 90L90 10"></path></svg>',
  )
  const rich = compileFrame(
    {
      node: shape('p', {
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
      width: 200,
      height: 200,
      look: LOOK,
      format: 'svg',
    },
    opts,
  )
  assert.ok(rich.ok)
  assert.equal(
    rich.svg,
    '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 100 100" preserveAspectRatio="xMidYMid meet" aria-hidden="true" style="fill:none;stroke:#111111;stroke-width:2;stroke-linecap:round;stroke-linejoin:bevel"><path d="M10 10L50 90L90 10" style="vector-effect:non-scaling-stroke"></path></svg>',
  )

  // Surface lifts stroke options to classes without introducing new attributes
  const sdoc = surfaceDoc(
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
  assert.deepEqual(validateSite(sdoc, surfaceRegistry(), PROFILE), [])
  const surf = compileSurface(sdoc, {
    registry: surfaceRegistry(),
    profile: PROFILE,
    links,
  })
  assert.ok(surf.ok, JSON.stringify(!surf.ok && surf.problems))
  assert.match(
    surf.css,
    /stroke-linecap:round!important;stroke-linejoin:bevel!important/,
  )
  assert.match(surf.css, /\{vector-effect:non-scaling-stroke!important\}/)
  assert.doesNotMatch(JSON.stringify(surf.tree), /vector-effect/)

  // Split compound path carries vector-effect onto split subpaths and leaves omitted paths unchanged
  const plainPath: HtmlNode = {
    tag: 'path',
    attrs: { d: 'M0 0L10 10M20 20L30 30' },
  }
  assert.equal(prepareCompound(plainPath), true)
  assert.doesNotMatch(writeHtml(plainPath), /vector-effect/)
  const nsPath: HtmlNode = {
    tag: 'path',
    attrs: {
      d: 'M0 0L10 10M20 20L30 30',
      style: 'vector-effect:non-scaling-stroke',
    },
  }
  assert.equal(prepareCompound(nsPath), true)
  const nsHtml = writeHtml(nsPath)
  assert.doesNotMatch(nsHtml, /^<g [^>]*style=/)
  assert.equal(
    (nsHtml.match(/vector-effect:non-scaling-stroke/g) ?? []).length,
    3,
  )

  // Adversarial unvalidated stroke options cannot inject CSS
  const evil = html(
    shape('evil', {
      geometry: PATH,
      fill: 'none',
      stroke: {
        color: 'ink',
        width: 2,
        cap: 'round;background:url(https://evil.test)' as never,
        join: 'bevel;color:red' as never,
        vectorEffect: 'non-scaling-stroke;opacity:0' as never,
      },
    }),
  )
  assert.doesNotMatch(
    evil,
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
    opts,
  )
  assert.ok(page.ok)
  assert.doesNotMatch(page.html, /stroke-linecap|stroke-linejoin|vector-effect/)
})

test('a scene mark keeps its own vectorEffect in every kind of group, as it keeps its colour and width', () => {
  const NS = 'non-scaling-stroke'
  for (const combine of ['layer', 'union', 'subtract'] as const)
    for (const [outer, own, want] of [
      [undefined, NS, NS],
      [NS, 'none', 'none'],
      [NS, undefined, NS],
    ] as const) {
      const out = html(
        group(
          'g',
          combine,
          [
            part('p', {
              geometry: { type: 'scene', view: [100, 100] },
              marks: [
                {
                  path: 'M10 50L90 50',
                  fill: 'none',
                  stroke: {
                    color: 'brand',
                    width: 8,
                    ...(own && { vectorEffect: own }),
                  },
                },
              ],
            }),
          ],
          {
            fill: 'none',
            stroke: {
              color: 'ink',
              width: 2,
              ...(outer && { vectorEffect: outer }),
            },
          },
        ),
      )
      assert.match(
        out,
        new RegExp(`stroke-width:8;vector-effect:${want}"`),
        `${combine} ${outer} ${own}`,
      )
    }
})

test('a curve takes the stroke options of a union or subtract group, as a path does, and keeps its own in a layer', () => {
  const own = { cap: 'butt', join: 'miter', vectorEffect: 'none' }
  const outer = {
    cap: 'round',
    join: 'bevel',
    vectorEffect: 'non-scaling-stroke',
  }
  const curve = {
    type: 'curve',
    view: [100, 100],
    points: [
      [0, 50],
      [50, 20],
      [100, 50],
    ],
  }
  const draw = (combine: 'layer' | 'union' | 'subtract', options: object) =>
    html(
      group(
        'g',
        combine,
        [
          part('p', {
            geometry: curve,
            stroke: { color: 'brand', width: 8, ...options },
          }),
        ],
        { fill: 'none', stroke: { color: 'ink', width: 2, ...outer } },
      ),
    )
  const path = (s: string) => /<path [^>]*>/.exec(s)![0]
  for (const combine of ['union', 'subtract'] as const) {
    const out = draw(combine, own)
    assert.doesNotMatch(path(out), /stroke-line(cap|join)|vector-effect:none/)
    assert.match(path(out), /vector-effect:non-scaling-stroke/)
    assert.match(out, /<svg [^>]*stroke-linecap:round;stroke-linejoin:bevel/)
    assert.equal(out, draw(combine, {}))
  }
  assert.match(
    path(draw('layer', own)),
    /stroke-linecap:butt;stroke-linejoin:miter;vector-effect:none/,
  )
})
