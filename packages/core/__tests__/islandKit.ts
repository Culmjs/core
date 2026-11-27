import { createRegistry } from '../src/index.ts'
import type { IslandDef, Node, Plugin, Registry } from '../src/index.ts'
import { siteWith, text } from './kit.ts'

export const counter = (more: Partial<IslandDef> = {}): IslandDef => ({
  name: 'counter',
  module: 'export default function mount(el){el.textContent="0"}',
  budget: 400,
  size: { h: 120 },
  load: 'now',
  settings: [
    { key: 'label', label: 'Label', type: 'text' },
    { key: 'start', label: 'Start', type: 'number', min: 0, max: 10 },
    { key: 'loud', label: 'Loud', type: 'switch' },
    {
      key: 'tone',
      label: 'Tone',
      type: 'select',
      options: [
        { label: 'Calm', value: 'calm' },
        { label: 'Bold', value: 'bold' },
      ],
    },
  ],
  guide: 'A count a visitor can raise.',
  ...more,
})
export const registryWith = (
  def: IslandDef,
  trust: Plugin['trust'] = 'in-page',
  more: Partial<Plugin> = {},
): Registry => {
  const r = createRegistry()
  r.use({
    name: 'isl',
    version: 1,
    api: [1],
    runs: ['build'],
    trust,
    islands: [def],
    ...more,
  })
  return r
}
/**
 * A registry whose project holds the package `pkg` (trusted or not) and whose plug-in of that name brings `def`: a package's islands are
 * framed. `more` changes the plug-in (a package that declares a trust of its own, say).
 */
export const packageRegistry = (
  def: IslandDef,
  entry: { trusted?: true } = {},
  more: Partial<Plugin> = {},
): Registry => {
  const r = createRegistry({ packages: [{ name: 'pkg', ...entry }] })
  r.use({
    name: 'pkg',
    version: 1,
    api: [1],
    runs: ['build', 'browser'],
    trust: 'framed',
    islands: [def],
    ...more,
  })
  return r
}
export const island = (
  id: string,
  props: Record<string, unknown> = {},
  more: Partial<Node> = {},
): Node => ({
  id,
  kind: 'island',
  name: id,
  slot: {},
  props: { island: 'counter', ...props } as never,
  children: [text(`${id}fb`, 'Fallback')],
  ...more,
})

/** A site whose home page holds `n` uses of one component (`box1`) whose root is an island named `part`. */
export const withUses = (n: number, more: Partial<Node> = {}) => {
  const doc = siteWith(
    Array.from(
      { length: n },
      (_, i) =>
        ({
          id: `u${i + 1}`,
          kind: 'instance',
          name: `u${i + 1}`,
          slot: {},
          component: 'box1',
          ...more,
        }) as Node,
    ),
  )
  doc.components = [
    { id: 'box1', name: 'Box', root: island('part'), props: [], variants: [] },
  ] as never
  return doc
}
