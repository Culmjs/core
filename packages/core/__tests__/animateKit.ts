import type { Node } from '../src/document/index.ts'

const px = (n: number) => ({ n, unit: 'px' as const })

/** The three blocks a kit writes with `animate` (the report's "Format added" copies them): a spinner ring, a skeleton box and a title that shimmers. */
export const SPINNER: Node = {
  id: 'sp',
  kind: 'shape',
  name: 'Spinner',
  slot: {},
  props: {
    geometry: {
      type: 'path',
      d: 'M21 12a9 9 0 1 1-6.219-8.56',
      view: [24, 24],
    },
    fill: 'none',
    stroke: { color: 'ink', width: 2 },
    label: 'Loading',
  },
  style: { base: { width: px(16), height: px(16), animate: 'spin' } },
}
export const SKELETON: Node = {
  id: 'sk',
  kind: 'box',
  name: 'Skeleton',
  slot: {},
  style: {
    base: {
      width: px(250),
      height: px(16),
      radius: 8,
      bg: 'accent',
      animate: 'pulse',
    },
  },
}
export const TITLE: Node = {
  id: 'ti',
  kind: 'text',
  name: 'Title',
  slot: {},
  props: { level: 'p', runs: [{ text: 'Uploading report.pdf' }] },
  style: {
    base: {
      size: 14,
      lineHeight: 1.25,
      weight: 500,
      clampLines: 1,
      color: 'ink',
      animate: 'shimmer',
    },
  },
}
