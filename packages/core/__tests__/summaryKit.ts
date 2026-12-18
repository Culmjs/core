import type { Node } from '../src/document/index.ts'

/** The ring shadcn draws on a focused trigger: 3 px, no blur (a kit gives it a site colour). */
export const RING = [
  { x: 0, y: 0, blur: 0, spread: 3, color: 'brand' as const },
]

/**
 * The accordion item a kit writes with `summaryIcon`, a `summary` decl and a `focus` layer (the report's "Format added" copies it): a chevron that turns over 200 ms, 16 px of block padding on the summary,
 * an underline while the pointer is on the summary, a 3 px ring on the focused summary and no outline.
 */
export const ACCORDION: Node = {
  id: 'acc',
  kind: 'details',
  name: 'Item',
  slot: {},
  props: {
    summary: 'Is it accessible?',
    marker: 'none',
    markerMs: 200,
    summaryIcon: { name: 'chevron-down', size: 16, color: 'muted', turn: true },
  },
  style: {
    base: { summary: { padding: [16, 0, 16, 0], radius: 6 } },
    hover: { summary: { underline: true } },
    focus: { outline: 'none', summary: { shadow: RING } },
    open: { summary: { color: 'ink' } },
  },
  children: [
    {
      id: 'ans',
      kind: 'text',
      name: 'Answer',
      slot: {},
      props: {
        level: 'p',
        runs: [{ text: 'Yes. It adheres to the WAI-ARIA design pattern.' }],
      },
    },
  ],
}
