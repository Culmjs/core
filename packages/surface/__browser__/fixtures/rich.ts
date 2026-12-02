// The rich document and the product-page hostility the surface specs share: one place, so the compiled page and the mount are tried alike.
import type { Data } from '@culmjs/core'
import { n, surfaceDoc } from '../../../core/__tests__/surfaceKit.ts'

const text = (id: string, label = id, more: object = {}) =>
  n(id, 'text', { props: { level: 'p', runs: [{ text: label }] }, ...more })

/** One of what a panel is likely to hold, so that many rules and variables are at work. */
export const richDoc = () =>
  surfaceDoc(
    text('title', 'A title'),
    n('linked', 'text', {
      props: {
        level: 'p',
        runs: [
          { text: 'a ' },
          { text: 'link', link: { url: 'https://example.com/' } },
        ],
      },
    }),
    n('fm', 'form', {
      action: { name: 'save', description: 'Save the note' },
      children: [
        n('note', 'field', {
          props: { name: 'name', label: 'Note', key: 'note' },
        }),
        n('body', 'field', {
          props: { name: 'message', label: 'Body', key: 'body' },
        }),
        n('send', 'button', { props: { label: 'Send' } }),
      ],
    }),
    n('more', 'details', {
      props: { summary: 'More' },
      children: [text('moretext')],
    }),
    n('tbl', 'table', {
      children: [
        n('tr', 'table-row', {
          children: [n('td', 'table-cell', { children: [text('celltext')] })],
        }),
      ],
    }),
    n('rule', 'divider'),
    n('cols', 'grid', {
      props: { cols: 2, tabletCols: 2, phoneCols: 1 },
      children: [text('left'), text('right')],
    }),
    n('mark', 'shape', {
      props: {
        geometry: { type: 'rect', radius: 9 },
        fill: { from: 'brand', to: 'ink', angle: 90 },
      },
    }),
    n('items', 'list', {
      repeat: { source: 'tasks' },
      children: [
        n('item', 'column', {
          children: [
            n('itemtitle', 'text', {
              props: {
                level: 'p',
                runs: [{ text: '', bind: { from: 'item', field: 'title' } }],
              },
            }),
            n('done', 'button', {
              props: { label: 'Done' },
              action: { name: 'done', description: 'Mark done' },
            }),
          ],
        }),
      ],
    }),
  )
export const ROWS: Data = {
  rows: {
    tasks: [
      { id: '1', title: 'Water the plants' },
      { id: '2', title: 'Post the letter' },
    ],
  },
}

export const PROPERTIES = [
  'letter-spacing',
  'word-spacing',
  'text-align',
  'text-transform',
  'white-space-collapse',
  'text-wrap-mode',
  'line-height',
  'color',
  'font-family',
  'font-size',
  'font-style',
  'font-weight',
  'cursor',
  'direction',
]
// `line-height` after `font`, which resets it
export const HOSTILE = [
  'letter-spacing:7px',
  'word-spacing:11px',
  'text-align:right',
  'text-transform:uppercase',
  'white-space:pre',
  'font:italic 700 31px monospace',
  'line-height:4',
  'color:rgb(200,0,0)',
  'cursor:wait',
  'direction:rtl',
]

export const names = (css: string, re: RegExp) => [
  ...new Set([...css.matchAll(re)].map(m => m[1]!)),
]

/** The expression that reads every computed value of `.s-site` in `window.root`, of all under it and of their drawn pseudo-elements, plus the variables asked for. */
export const VALUES = (variables: string[]) => `(() => {
    const out = {}
    const site = root.querySelector('.s-site')
    ;[site, ...site.querySelectorAll('*')].forEach((el, i) => {
      for (const pseudo of ['', '::before', '::after', '::marker']) {
        const s = getComputedStyle(el, pseudo || null)
        for (const p of new Set([...s, ...${JSON.stringify(variables)}]))
          out[i + ' ' + el.localName + pseudo + ' ' + p] = s.getPropertyValue(p)
      }
    })
    return out
  })()`

export const unequal = (a: Record<string, string>, b: Record<string, string>) =>
  [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(
    k => a[k] !== b[k],
  )
