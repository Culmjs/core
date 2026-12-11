// Blocks built the way a data-bound block is (a repeating list, a list inside its rows, bindings, show conditions and many style
// values), so the authoring schema is tried on them.
import { API_VERSION } from '@culmjs/core'
import type { Decl, Node, Plugin } from '@culmjs/core'

const node = (
  kind: Node['kind'],
  id: string,
  more: Partial<Node> = {},
): Node => ({ id, kind, name: id, slot: {}, ...more })

const text = (id: string, level: string, field: string, style: Decl = {}) =>
  node('text', id, {
    props: {
      level,
      runs: [{ text: '', bind: { from: 'item', field } }],
    },
    showIf: { from: 'item', field },
    style: { base: style },
  })

const card = node('column', 'card', {
  style: {
    base: {
      gap: 12,
      width: { n: 31, unit: '%' },
      surface: 'card',
      overflow: 'clip',
    },
    phone: { width: { n: 100, unit: '%' } },
  },
  children: [
    node('box', 'cover', {
      style: {
        base: { aspect: 4 / 3, bg: 'line', radius: 6, overflow: 'clip' },
      },
      children: [
        node('image', 'image', {
          props: { fit: 'cover', alt: '' },
          bind: { src: { from: 'item', field: 'cover' } },
          showIf: { from: 'item', field: 'cover' },
          style: { base: { width: 'fill', height: 'fill' } },
        }),
      ],
    }),
    text('kind', 'span', 'kind', {
      color: 'muted',
      size: 12,
      upper: true,
      label: true,
    }),
    text('title', 'h3', 'title', { lineHeight: 1.1 }),
    node('list', 'links', {
      repeat: { source: { from: 'item', field: 'links' } },
      showIf: { from: 'item', field: 'tags' },
      style: { base: { direction: 'row', wrap: true, gap: 4 } },
      children: [
        node('row', 'linkrow', {
          children: [
            node('text', 'link', {
              props: {
                level: 'span',
                runs: [
                  {
                    text: '',
                    bind: { from: 'item', field: 'title' },
                    bindHref: { from: 'item', field: 'href' },
                  },
                ],
              },
            }),
          ],
        }),
      ],
    }),
  ],
})

const work = (id: string, list: Partial<Node>) =>
  node('column', id, {
    showIf: { from: 'site', field: 'has.items' },
    style: { base: { gap: 20, maxWidth: { n: 1120, unit: 'px' } } },
    children: [node('list', 'list', { children: [card], ...list })],
  })

export const sampleBlocks: Plugin = {
  name: 'sample-blocks',
  version: 1,
  api: [API_VERSION],
  runs: ['load', 'edit', 'build'],
  trust: 'declarative',
  sources: [
    {
      name: 'items',
      fields: {
        title: 'text',
        kind: 'text',
        year: 'text',
        cover: 'text',
        tags: 'list',
        links: { rows: { title: 'text', href: 'text' } },
      },
      sample: [],
    },
  ],
  blocks: [
    {
      id: 'sample-list',
      version: 1,
      name: 'Sample list',
      category: 'content',
      looks: [
        {
          id: 'grid',
          name: 'Grid',
          tree: work('grid', {
            repeat: {
              source: 'items',
              filter: { field: 'kind', is: 'a' },
              sort: { field: 'year', dir: 'desc' },
              skip: 1,
              max: 6,
            },
            style: { base: { direction: 'row', wrap: true, gap: 24 } },
          }),
        },
        {
          id: 'strip',
          name: 'Strip',
          tree: work('strip', {
            props: { marker: 'decimal-leading-zero', start: 2 },
            repeat: { source: 'items', max: 8 },
            style: {
              base: {
                direction: 'row',
                overflow: 'scroll-x',
                snap: true,
                padding: [0, 0, 12, 0],
                border: {
                  width: 1,
                  style: 'solid',
                  color: 'line',
                  sides: ['bottom'],
                },
              },
              phone: { gap: 14 },
            },
          }),
        },
      ],
      settings: [],
    },
  ],
}
