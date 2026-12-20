import type { Node } from '../../src/document/index.ts'
import { compilePage, defaultSiteStyles } from '../../src/index.ts'
import { LOOK, node, sampleRegistry, siteWith } from '../kit.ts'

export const shape = (id: string, more: object = {}): Node =>
  ({
    id,
    kind: 'shape',
    name: id,
    slot: {},
    props: { geometry: { type: 'ellipse' }, fill: 'ink' },
    ...more,
  }) as Node

/** One of each placement the format had before `from`: floating at a start offset, in a layer, wrapped, and none. */
export const OLD_PLACEMENTS: Node[] = [
  shape('none'),
  shape('behind', { placement: { mode: 'behind' } }),
  shape('front', { placement: { mode: 'front', x: 12, y: 4 } }),
  shape('tab', {
    placement: { mode: 'normal', tablet: { mode: 'front', x: 4, y: 6 } },
  }),
  shape('ph', {
    placement: {
      mode: 'behind',
      x: 2,
      phone: { mode: 'front', x: 9 },
    },
  }),
  shape('away', {
    placement: {
      mode: 'front',
      x: 5,
      y: 5,
      phone: { mode: 'normal', x: 0, y: 0 },
    },
  }),
  {
    ...node('img', 'image'),
    props: { assetId: 'img1' },
    placement: { mode: 'wrap-start' },
  } as Node,
  {
    ...node('btn', 'button'),
    props: { label: 'Go' },
    children: [shape('chev', { placement: { mode: 'behind', x: 8, y: 0 } })],
  } as Node,
]

/** The whole compiled page: html and every file it ships. */
export function compiled(nodes: Node[] = OLD_PLACEMENTS): string {
  const r = compilePage(
    siteWith(nodes, { styles: { ...defaultSiteStyles(LOOK) } }),
    'home',
    { registry: sampleRegistry(), mode: 'live' },
  )
  if (!r.ok) throw new Error(JSON.stringify(r.problems))
  return [
    r.html,
    ...(r.assets ?? []).map(a => `--- ${a.path}\n${a.content}`),
  ].join('\n')
}
