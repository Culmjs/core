// A section hero with a linked button, for the GPU tests and the GPU spike: pinned sizes and pixel sample points rest on this tree.
import {
  API_VERSION,
  type BlockDef,
  type Node,
  type Plugin,
} from '@culmjs/core'
import { STYLES } from '../../src/cli/blank.ts'

const leaf = (id: string, kind: 'text' | 'button' | 'image', name: string) => ({
  id,
  kind,
  name,
  slot: {},
})

function heading(id: string, level: 'h1' | 'h2' | 'h3', words: string): Node {
  return {
    ...leaf(id, 'text', 'Heading'),
    required: true,
    props: { level, textStyle: level, runs: [{ text: words }] },
    // balance: a heading never ends on one word
    style: { base: { balance: true } },
  }
}

function paragraph(
  id: string,
  words: string,
  style: 'body' | 'lead' = 'body',
): Node {
  return {
    ...leaf(id, 'text', 'Paragraph'),
    props: { level: 'p', textStyle: style, runs: [{ text: words }] },
  }
}

function button(id: string, label: string): Node {
  return { ...leaf(id, 'button', 'Button'), props: { label } }
}

function imageSlot(id: string, alt: string): Node {
  return { ...leaf(id, 'image', 'Image'), props: { alt } }
}

/** The size of the `body` text style: buttons and menus have no text style of their own, so they take its number. */
const BODY = STYLES.text.find(t => t.id === 'body')!.decl.size!

const S = (step: 'xs' | 's' | 'm' | 'l' | 'xl' | '2xl') => ({ step })
const C = (id: 'ink' | 'canvas' | 'brand' | 'muted' | 'line') => ({ style: id })
const colour = C
const step = S

/** A column or row of the blocks: named spacing and colours only; `phone` is its single-column layer. */
function stack(
  id: string,
  kind: 'column' | 'row',
  children: Node[],
  base: NonNullable<Node['style']>['base'] = {},
  phone?: NonNullable<Node['style']>['phone'],
  more: Partial<Node> = {},
): Node {
  return {
    id,
    kind,
    name: id[0]!.toUpperCase() + id.slice(1),
    slot: {},
    ...more,
    children,
    style: {
      base: {
        gap: S('m'),
        minWidth: { n: 0, unit: 'px' },
        maxWidth: { n: 100, unit: '%' },
        ...base,
      },
      ...(phone ? { phone } : {}),
    },
  }
}

/** The outer section of a block: full width, with a centred inner column that holds `children`. `overflow: clip` cuts both axes, so positioned children and negative margins must stay inside the section. */
function section(
  children: Node[],
  bg?: Parameters<typeof C>[0],
  inner: NonNullable<Node['style']>['base'] = {},
): Node {
  return {
    id: 'root',
    kind: 'column',
    name: 'Section',
    slot: {},
    props: { as: 'section' },
    style: {
      base: {
        width: 'fill',
        overflow: 'clip',
        align: 'center',
        padding: [S('xl'), S('m'), S('xl'), S('m')],
        ...(bg ? { bg: C(bg) } : {}),
      },
      phone: { padding: [S('l'), S('m'), S('l'), S('m')] },
    },
    children: [
      stack('inner', 'column', children, {
        width: 'fill',
        maxWidth: { n: 1100, unit: 'px' },
        gap: S('l'),
        ...inner,
      }),
    ],
  }
}

/**
 * A filled button in the brand colour (or the page colour on a brand band). The text takes the look's own `bg` and `ink`, which the dark scheme
 * swaps with the brand: the site colours `canvas` and `ink` are only lightened there, which left the text unreadable on the brand.
 * Ten pixels above and below keep the tap target at 44 px.
 */
function solidButton(id: string, label: string, onBrand = false): Node {
  return {
    ...button(id, label),
    style: {
      base: {
        bg: onBrand ? 'bg' : C('brand'),
        color: onBrand ? 'ink' : 'bg',
        font: 'sys:sans',
        size: BODY,
        weight: 600,
        padding: [10, S('l'), 10, S('l')],
        radius: 6,
      },
    },
  }
}
const copy = (): Node =>
  stack(
    'copy',
    'column',
    [
      {
        ...heading('title', 'h1', 'A headline that says what this is'),
        // The block accepts long editorial titles as well as short wordmarks.
        style: {
          base: { balance: true },
          phone: { size: 32, letterSpacing: 0 },
        },
      },
      paragraph('lead', 'One or two lines that say more.', 'lead'),
      solidButton('button', 'Learn more'),
    ],
    { align: 'start', textAlign: 'start', gap: step('m') },
  )

const picture = (): Node => ({
  ...imageSlot('image', 'A picture for this section'),
  style: {
    base: {
      width: 'fill',
      aspect: 1.5,
      fit: 'cover',
      radius: 6,
    },
  },
})

/** The plain look's own picture: a brand blob that shrinks away on a phone. */
const art = (): Node => ({
  id: 'art',
  kind: 'shape',
  name: 'Art',
  slot: { grow: 1, basis: { n: 50, unit: '%' } },
  props: {
    geometry: { type: 'blob', seed: 7, smooth: 0.9, points: 7 },
    fill: { from: colour('brand'), to: colour('ink'), angle: 135 },
    opacity: 0.9,
  },
  style: {
    base: { width: 'fill', height: { n: 320, unit: 'px' } },
    phone: { hidden: true },
  },
})

const tree = (withImage: boolean): Node =>
  section(
    withImage
      ? [
          stack(
            'split',
            'row',
            [
              { ...copy(), slot: { grow: 1, basis: { n: 50, unit: '%' } } },
              { ...picture(), slot: { grow: 1, basis: { n: 50, unit: '%' } } },
            ],
            { align: 'center', gap: step('xl') },
            { direction: 'column' },
          ),
        ]
      : [
          stack(
            'split',
            'row',
            [
              { ...copy(), slot: { grow: 1, basis: { n: 50, unit: '%' } } },
              art(),
            ],
            { align: 'center', gap: step('xl') },
            { direction: 'column' },
          ),
        ],
  )

const hero: BlockDef = {
  id: 'hero',
  version: 2,
  name: 'Hero',
  category: 'content',
  guide:
    'The opening of a page: the page headline, a lead line and one button. Use it once, first after the header. "plain" sets a brand shape beside the text (gone on a phone); "image" sets a picture beside the text on wide screens and below it on a phone.',
  looks: [
    { id: 'plain', name: 'Plain', tree: tree(false) },
    { id: 'image', name: 'With image', tree: tree(true) },
  ],
  settings: [
    {
      key: 'title',
      label: 'Headline',
      type: 'text',
      actions: [{ do: 'set', path: 'title.props.runs' }],
    },
    {
      key: 'lead',
      label: 'Lead',
      type: 'textarea',
      actions: [{ do: 'set', path: 'lead.props.runs' }],
    },
    {
      key: 'buttonLabel',
      label: 'Button label',
      type: 'text',
      actions: [{ do: 'set', path: 'button.props.label' }],
    },
    {
      key: 'buttonLink',
      label: 'Button link',
      type: 'link',
      actions: [{ do: 'set', path: 'button.props.link' }],
    },
    {
      key: 'image',
      label: 'Image',
      type: 'asset',
      actions: [{ do: 'set', path: 'image.props.assetId' }],
    },
    {
      key: 'align',
      label: 'Alignment',
      type: 'select',
      options: [
        { label: 'Start', value: 'left' },
        { label: 'Centre', value: 'center' },
      ],
      actions: [
        {
          do: 'choose',
          default: 'left',
          options: {
            left: {
              write: {
                'copy.style.base.align': 'start',
                'copy.style.base.textAlign': 'start',
              },
            },
            center: {
              write: {
                'copy.style.base.align': 'center',
                'copy.style.base.textAlign': 'center',
              },
            },
          },
        },
      ],
    },
  ],
}

const plugin: Plugin = {
  name: 'gpu-hero',
  version: 1,
  api: [API_VERSION],
  runs: ['build'],
  trust: 'declarative',
  blocks: [hero],
}
export default plugin
