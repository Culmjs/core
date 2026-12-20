import type { Node } from '../../src/index.ts'

const n = (id: string, kind: string, more: object = {}): Node =>
  ({ id, kind, name: id, slot: {}, ...more }) as Node
const item = (id: string, props: object = {}): Node =>
  n(id, 'button', { props: { label: id, ...props } })

/** A menu: a button that opens an anchored popover layer holding a column of three items (the second a link), a row of three buttons, a list and a box. `keys` sets `props.keys` on the column, the row and the list. */
export const menus = (keys?: 'arrows'): Node => {
  const k = keys === undefined ? {} : { keys }
  return n('root', 'column', {
    children: [
      n('open', 'button', {
        props: { label: 'Open', opens: 'layer', command: 'toggle-popover' },
      }),
      n('layer', 'column', {
        props: { layer: 'popover-auto', ...k },
        style: { base: { anchor: { side: 'bottom' } } },
        children: [
          item('one'),
          n('two', 'button', {
            props: { label: 'two', link: { url: 'https://x.org/two' } },
          }),
          item('three'),
        ],
      }),
      n('bar', 'row', {
        props: { ...k },
        children: [item('a'), item('b'), item('c')],
      }),
      n('ls', 'list', {
        props: { ...k },
        children: [n('li', 'box', { children: [item('d')] })],
      }),
      n('bx', 'box', { children: [item('e')] }),
    ],
  })
}
