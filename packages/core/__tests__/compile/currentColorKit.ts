import type { Node } from '../../src/document/index.ts'
import { compilePage, defaultSiteStyles } from '../../src/index.ts'
import { LOOK, node, sampleRegistry, siteWith } from '../kit.ts'

export const shape = (id: string, props: object, more: object = {}): Node =>
  ({ id, kind: 'shape', name: id, slot: {}, props, ...more }) as Node

const GS = { x: 0, y: 0, w: 50, h: 50 }
const arrow = 'M2 6L8 12L14 6'

/** Shapes that use every paint the format had before `currentColor`, one of each way a paint is written. */
export const OLD_PAINTS: Node[] = [
  shape('plain', { geometry: { type: 'ellipse' } }),
  shape('hex', {
    geometry: { type: 'rect', radius: 4 },
    fill: '#112233',
    stroke: { color: 'ink', width: 2, dash: [2, 3] },
  }),
  shape('none', {
    geometry: { type: 'line', from: [0, 10], to: [100, 90] },
    fill: 'none',
    stroke: { color: 'accent', width: 3 },
  }),
  shape('grad', {
    geometry: { type: 'polygon', sides: 5 },
    fill: { from: 'brand', to: 'accent', angle: 90 },
    stroke: { color: '#ff000080', width: 1 },
  }),
  shape('path', {
    geometry: { type: 'path', d: arrow, view: [16, 16] },
    fill: 'none',
    stroke: { color: 'muted', width: 2 },
  }),
  shape('scene', {
    geometry: { type: 'scene' },
    marks: [
      {
        rect: [0, 0, 10, 10],
        fill: 'brand',
        stroke: { color: 'ink', width: 1 },
      },
      { line: [0, 0, 20, 20], stroke: { color: 'muted', width: 2 } },
      { label: 'Hi', at: [5, 5], fill: 'ink' },
    ],
  }),
  shape('stamp', {
    geometry: { type: 'stamp', text: 'CULM', center: 'A' },
    stroke: { color: 'ink', width: 2 },
    fill: 'brand',
  }),
  shape(
    'group',
    { geometry: { type: 'group', combine: 'layer' } },
    {
      children: [
        shape(
          'g1',
          { geometry: { type: 'ellipse' }, fill: 'ink' },
          { slot: GS },
        ),
        shape('g2', { geometry: { type: 'rect' }, fill: 'bg' }, { slot: GS }),
      ],
    },
  ),
]

const SITE = () =>
  siteWith(
    [
      ...OLD_PAINTS,
      {
        ...node('btn', 'button'),
        props: { label: 'Go' },
        children: [
          shape(
            'chev',
            { geometry: { type: 'ellipse' }, fill: 'ink' },
            { placement: { mode: 'behind' } },
          ),
        ],
      },
    ],
    { styles: { ...defaultSiteStyles(LOOK) } },
  )

/** The whole compiled page: html and every file it ships. */
export function compiled(site = SITE()): string {
  const r = compilePage(site, 'home', {
    registry: sampleRegistry(),
    mode: 'live',
  })
  if (!r.ok) throw new Error(JSON.stringify(r.problems))
  return [
    r.html,
    ...(r.assets ?? []).map(a => `--- ${a.path}\n${a.content}`),
  ].join('\n')
}
