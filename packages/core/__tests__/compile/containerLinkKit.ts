import type { Node } from '../../src/index.ts'

/** Row, column and box with the styles a card uses and no `link`: what a document of beta.9 holds. */
export const unlinked = (): Node =>
  ({
    id: 'root',
    kind: 'column',
    name: 'root',
    slot: {},
    style: { base: { gap: 12, padding: 16 }, hover: { bg: 'accentSoft' } },
    children: [
      {
        id: 'r',
        kind: 'row',
        name: 'r',
        slot: {},
        style: {
          base: { gap: 8, border: { width: 1, color: 'line' }, radius: 8 },
          dark: { bg: 'ink' },
        },
        children: [
          {
            id: 't',
            kind: 'text',
            name: 't',
            slot: {},
            props: { level: 'p', runs: [{ text: 'Row' }] },
          },
        ],
      },
      {
        id: 'b',
        kind: 'box',
        name: 'b',
        slot: {},
        props: { as: 'section' },
        style: { base: { padding: 8 }, phone: { padding: 4 } },
        children: [
          {
            id: 'c',
            kind: 'column',
            name: 'c',
            slot: {},
            style: { base: { gap: 4 } },
            children: [
              {
                id: 'go',
                kind: 'button',
                name: 'go',
                slot: {},
                props: { label: 'Go', link: { url: 'https://x.org/' } },
                style: { focus: { outline: { color: 'brand', width: 2 } } },
              },
            ],
          },
        ],
      },
    ],
  }) as Node
