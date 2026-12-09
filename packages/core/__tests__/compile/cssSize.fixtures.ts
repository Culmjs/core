import type { Node, SiteDocument } from '../../src/document/index.ts'
import { slotFor } from '../../src/document/tree.ts'
import { LOOK, node, siteWith } from '../kit.ts'

/** Gives every child with no slot of a row or a column the slot the editor gives it, `{ grow: 0, align: 'stretch' }`. */
const withSlots = (n: Node): Node => ({
  ...n,
  ...(n.children
    ? {
        children: n.children.map(c =>
          withSlots(
            n.kind === 'row' || n.kind === 'column'
              ? { ...c, slot: { ...slotFor(n.kind, c), ...c.slot } }
              : c,
          ),
        ),
      }
    : {}),
})
const slotted = (d: SiteDocument): SiteDocument => ({
  ...d,
  pages: d.pages.map(p => ({ ...p, root: withSlots(p.root) })),
})

type Style = NonNullable<NonNullable<Node['style']>['base']>
const styled = (n: Node, base: Style): Node => ({
  ...n,
  style: { base } as Node['style'],
})
const words = (id: string, font?: Style['font']): Node =>
  styled(
    {
      ...node(id, 'text'),
      props: { level: 'p', runs: [{ text: id }] },
    },
    font ? { font } : {},
  )
const button = (id: string, base: Style): Node =>
  styled({ ...node(id, 'button'), props: { label: id } }, base)

/** A page of plain flow children and controls: beta.3 writes `flex:0 1 auto` on most of them. */
export function plainDoc(): SiteDocument {
  return slotted(
    siteWith(
      [
        node('fonts', 'row', [
          words('a', 'sys:serif'),
          words('b', 'sys:sans'),
          words('c', 'sys:mono'),
        ]),
        node('sized', 'row', [
          node('grown', 'box', undefined, { grow: 1 }),
          node('fixed', 'box', undefined, {
            grow: 0,
            basis: { n: 200, unit: 'px' },
          }),
        ]),
        styled(node('padded', 'box'), {
          padding: [10, 16, 10, 16],
          radius: [4, 4, 4, 4],
          margin: [8, 8, 8, 8],
        }),
        button('b1', { bg: 'brand' }),
        button('b2', {
          bg: 'brand',
          border: { width: 1, color: 'line' },
          weight: 600,
        }),
        button('b3', {
          bg: 'brand',
          border: { width: 1, color: 'line', sides: ['top'] },
        }),
        node('form', 'form', [
          { ...node('f1', 'field'), props: { name: 'email', label: 'Email' } },
          button('send', {}),
        ]),
        {
          ...node('more', 'details'),
          props: { summary: 'More', marker: 'chevron-end' },
        },
      ],
      {
        centreMaxWidth: true,
        look: { ...LOOK, labelFont: 'sys:mono' },
      },
    ),
  )
}

/** A page of the features that carry their own rules: an embed, two cursor patterns, two layers, a details with no marker. */
export function featuresDoc(): SiteDocument {
  return slotted(
    siteWith([
      {
        ...node('embed', 'embed'),
        props: { provider: 'youtube', id: 'dQw4w9WgXcQ' },
      },
      {
        ...node('glow', 'box'),
        props: {
          pattern: { tile: 'dots', color: 'ink', strength: 20, cursor: 'glow' },
        },
      },
      {
        ...node('cells', 'box'),
        props: {
          pattern: {
            tile: 'dots',
            color: 'ink',
            strength: 20,
            cursor: 'cells',
          },
        },
      },
      {
        ...button('open1', {}),
        props: { label: 'Open', command: 'show-modal', opens: 'dlg' },
      },
      { ...node('dlg', 'box'), props: { layer: 'dialog' } },
      {
        ...button('open2', {}),
        props: { label: 'Pop', command: 'toggle-popover', opens: 'pop' },
      },
      { ...node('pop', 'box'), props: { layer: 'popover-auto' } },
      {
        ...node('plain', 'details'),
        props: { summary: 'Plain', marker: 'none' },
      },
    ]),
  )
}
