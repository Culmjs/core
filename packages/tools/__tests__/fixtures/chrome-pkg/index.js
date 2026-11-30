// A header and a footer block for the tests. No runtime imports: a packed install loads it alone.
// Colours are theme names and lengths are numbers, because site-basic names no colour, text style or step.

const COLUMN = { width: 'fill', maxWidth: { n: 1100, unit: 'px' } }

const text = (id, name, words) => ({
  id,
  kind: 'text',
  name,
  slot: {},
  props: { level: 'p', runs: [{ text: words }] },
})
const menu = which => ({
  id: 'nav',
  kind: 'menu',
  name: 'Links',
  slot: {},
  props: { which },
  style: { base: { gap: 16, wrap: true } },
})
/** A bordered, padded section round one bar of the sections' width. */
const section = (name, side, padding, bar) => ({
  id: 'root',
  kind: 'column',
  name,
  slot: {},
  props: { as: 'section' },
  style: {
    base: {
      width: 'fill',
      align: 'center',
      padding,
      border: { width: 1, style: 'solid', color: 'ink', sides: [side] },
    },
  },
  children: [bar],
})
const set = (key, label, type, path) => ({
  key,
  label,
  type,
  actions: [{ do: 'set', path }],
})

/** @type {import('@culmjs/core').BlockDef} */
export const pageHeader = {
  id: 'page-header',
  version: 1,
  name: 'Page header',
  category: 'navigation',
  guide: 'The top of a page: the site name, the site menu and a button.',
  looks: [
    {
      id: 'bar',
      name: 'Bar',
      tree: section('Header', 'bottom', [16, 16, 16, 16], {
        id: 'bar',
        kind: 'row',
        name: 'Bar',
        slot: {},
        style: {
          base: { ...COLUMN, align: 'center', justify: 'between', wrap: true },
          phone: { direction: 'column', align: 'start' },
        },
        children: [
          text('name', 'Site name', 'Site name'),
          menu('menu'),
          {
            id: 'button',
            kind: 'button',
            name: 'Button',
            slot: {},
            props: { label: 'Order' },
            // ten pixels above and below keep the tap target at 44 px
            style: {
              base: { bg: 'brand', color: 'bg', padding: [10, 24, 10, 24] },
            },
          },
        ],
      }),
    },
  ],
  settings: [
    set('siteName', 'Site name', 'text', 'name.props.runs'),
    set('buttonLabel', 'Button label', 'text', 'button.props.label'),
    set('buttonLink', 'Button link', 'link', 'button.props.link'),
  ],
}

/** @type {import('@culmjs/core').BlockDef} */
export const pageFooter = {
  id: 'page-footer',
  version: 1,
  name: 'Page footer',
  category: 'navigation',
  guide: 'The bottom of a page: the footer links and a short note.',
  looks: [
    {
      id: 'simple',
      name: 'Simple',
      tree: section('Footer', 'top', [40, 16, 40, 16], {
        id: 'bar',
        kind: 'column',
        name: 'Bar',
        slot: {},
        style: { base: { ...COLUMN, gap: 8 } },
        children: [
          menu('footer'),
          text('note', 'Note', 'A short note about this site.'),
        ],
      }),
    },
  ],
  settings: [set('note', 'Note', 'text', 'note.props.runs')],
}

export default {
  name: 'chrome-pkg',
  version: 1,
  api: [1],
  runs: ['load', 'edit', 'build'],
  trust: 'declarative',
  blocks: [pageHeader, pageFooter],
}
