import type { Component, Node, SiteDocument, SurfaceOp } from '@culmjs/core'
import { LOOK } from '../../core/__tests__/kit.ts'
import { n, surfaceDoc } from '../../core/__tests__/surfaceKit.ts'
import { PROPS } from '../../core/src/style/decl.ts'
import type { Surface, SurfaceOptions } from '../src/index.ts'
import { mapNode, P } from './kit.ts'

/** The same numbers for the same seed (mulberry32). */
export const random = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32
}
type Random = () => number
const pick = <T>(r: Random, of: readonly T[]): T =>
  of[Math.floor(r() * of.length)]!

const WORDS = [
  'Plain words',
  'More words, and a full stop.',
  'SHOUTED WORDS',
  '“Quoted” words',
  'سلام دنیا',
  'שלום',
  '日本語',
  '👋',
  'A <b>tag</b> & "quotes" \\ ${x}',
  'two\nlines\tand a tab',
  ' spaces around ',
  'half \ud83d a pair',
  '100vw',
  'x'.repeat(5000),
]
const ODD: unknown[] = [
  '',
  ' ',
  '\u200b',
  '\u3164',
  '\u0301',
  'x'.repeat(5001),
  7,
  null,
  undefined,
]
const words = (r: Random): string => pick(r, WORDS)

const LAYERS = ['base', 'base', 'hover', 'dark', 'tablet', 'phone', 'sm']
const DECLS = (Object.keys(PROPS) as (keyof typeof PROPS)[]).filter(
  k => !/^(spotlight|follow|appearAfter|pin|side|reveal)$/.test(k),
)
const LETTERS = ['fitWidth', 'dropCap', 'hangQuotes'] as const
const style = (r: Random) =>
  Object.fromEntries(
    Array.from({ length: 1 + Math.floor(r() * 2) }, () => {
      const key = r() < 0.2 ? pick(r, LETTERS) : pick(r, DECLS)
      const layer = key === 'fitWidth' ? 'base' : pick(r, LAYERS)
      return [layer, { [key]: PROPS[key].example }]
    }),
  )

/** A document of a little of everything a surface can hold. Some are refused: a style that does not fit its kind, two required words. */
export function randomDoc(r: Random): SiteDocument {
  let ids = 0
  const id = () => `w${ids++}`
  const text = (more: object = {}): Node => {
    const props: Record<string, unknown> = { runs: [{ text: words(r) }] }
    if (r() < 0.4) props.level = pick(r, ['h1', 'h2', 'p', 'span', 'code'])
    if (r() < 0.08) props.runs = [{ text: 'a ' }, { text: words(r) }]
    if (r() < 0.05)
      props.runs = [{ text: 'link', link: { url: 'https://example.com/' } }]
    if (r() < 0.05) props.runs = [{ text: 'bold', style: { weight: 700 } }]
    if (r() < 0.05) props.runs = [{ text: '' }]
    if (r() < 0.06) props.sample = r() < 0.6
    if (r() < 0.06) props.chrome = true
    if (r() < 0.1) props.textStyle = pick(r, ['big', 'body'])
    if (r() < 0.05) props.visuallyHidden = true
    return n(id(), 'text', {
      props,
      ...(r() < 0.25 && { style: style(r) }),
      ...(r() < 0.04 && { hide: { [pick(r, ['desktop', 'phone'])]: true } }),
      ...(r() < 0.04 && { required: true }),
      ...more,
    })
  }
  const button = (more: object = {}) =>
    n(id(), 'button', { props: { label: 'Go' }, ...more })
  const some = (depth: number) =>
    Array.from({ length: 1 + Math.floor(r() * 3) }, () => block(depth + 1))
  const block = (depth: number): Node => {
    const kind = depth > 3 ? 'text' : pick(r, BLOCKS)
    switch (kind) {
      case 'box':
      case 'row':
      case 'column':
      case 'grid':
        return n(id(), kind, {
          ...(r() < 0.2 && { style: style(r) }),
          ...(r() < 0.1 && {
            style: { has: [{ child: 'text', decl: { opacity: 0.5 } }] },
          }),
          children: some(depth),
        })
      case 'state': {
        const when = {
          state: 'more',
          is: 'on',
          ...(r() < 0.5
            ? { decl: { opacity: 0.4 } }
            : { props: { runs: [{ text: 'Other words' }] } }),
        }
        return n(id(), 'box', {
          state: [{ name: 'more', values: 'on-off', initial: 'off' }],
          children: [
            button({ on: [{ on: 'click', do: { toggle: 'more' } }] }),
            text({ style: { when: [when] } }),
            text(),
          ],
        })
      }
      case 'form':
        return n(id(), 'form', {
          action: { name: 'save', description: 'Save it' },
          children: [
            n(id(), 'field', {
              props: { name: 'name', label: 'Name', key: 'name' },
            }),
            text(),
            button(),
          ],
        })
      case 'details':
        return n(id(), 'details', {
          props: { summary: 'More' },
          children: [text()],
        })
      case 'list':
        return n(id(), 'list', {
          repeat: { source: 'tasks' },
          children: [
            n(id(), 'box', {
              children: [
                text(),
                n(id(), 'text', {
                  props: {
                    runs: [
                      { text: '', bind: { from: 'item', field: 'title' } },
                    ],
                  },
                }),
              ],
            }),
          ],
        })
      case 'table':
        return n(id(), 'table', {
          props: { header: true },
          children: [0, 1].map(() =>
            n(id(), 'table-row', {
              children: [n(id(), 'table-cell', { children: [text()] })],
            }),
          ),
        })
      case 'island':
        return {
          ...mapNode(),
          id: id(),
          name: 'map',
          slot: {},
          children: [text()],
        } as Node
      case 'image':
        return n(id(), 'image', {
          props: {
            assetId: pick(r, ['pic', 'none']),
            alt: 'A picture',
            link: { url: '/x' },
          },
        })
      case 'icon':
        return n(id(), 'icon', { props: { name: pick(r, ['star', 'nope']) } })
      case 'instance':
        return n(id(), 'instance', { component: 'card' })
      default:
        return text()
    }
  }
  const doc = surfaceDoc(...some(0), ...some(0), text())
  doc.look = { ...structuredClone(LOOK), dark: pick(r, ['light', 'auto']) }
  if (r() < 0.9)
    doc.styles = {
      colors: [],
      shadows: [],
      space: { xs: 4, s: 8, m: 12, l: 20, xl: 32, '2xl': 48 },
      text: [
        { id: 'big', name: 'Big', decl: { size: 40, upper: true } },
        { id: 'body', name: 'Body', decl: { size: 16 } },
      ],
    } as SiteDocument['styles']
  return doc
}
const BLOCKS = [
  ...['text', 'text', 'text', 'text', 'box', 'row', 'column', 'grid', 'state'],
  ...['form', 'details', 'list', 'table', 'island', 'image', 'icon'],
  'instance',
]

const CARD: Component = {
  id: 'card',
  name: 'Card',
  props: [],
  variants: [],
  root: n('croot', 'box', {
    children: [n('cwords', 'text', { props: { runs: [{ text: 'Card' }] } })],
  }),
}

/** What a product gives with `doc`, but its registry. `files` is what its links answer: change it, and a later compile draws another picture. */
export const randomOptions = (
  r: Random,
  document: SiteDocument,
  files: Record<string, string>,
) =>
  ({
    document,
    id: 's1',
    pieces: [CARD],
    profile: {
      ...P,
      kinds: [...P.kinds, 'icon', 'island'],
      islands: ['map'],
      pieces: ['card'],
      layout: pick(r, ['desktop', 'tablet', 'phone']),
      elements: pick(r, [60, 200]),
    },
    data: DATA[0],
    ...(r() < 0.7 && {
      links: {
        page: (slug: string) => slug,
        file: (id: string) => {
          if (files[id] === 'throw') throw new Error('no store')
          return files[id]
        },
      },
    }),
  }) satisfies Omit<SurfaceOptions, 'registry' | 'look'>
const DATA = [
  { rows: { tasks: [{ id: '1', title: 'One' }] } },
  { rows: { tasks: [] } },
  {
    rows: {
      tasks: [
        { id: '1', title: 'One' },
        { id: '2', title: '' },
      ],
    },
  },
]

/** One step in the life of a surface, to be taken by each of the surfaces that are compared: mostly new words for one text. */
export function randomStep(
  r: Random,
  document: SiteDocument,
  files: Record<string, string>,
): (s: Surface) => unknown {
  const all: Node[] = []
  const collect = (w: Node) => {
    all.push(w)
    w.children?.forEach(collect)
  }
  collect(document.pages[0]!.root)
  const texts = all.filter(w => w.kind === 'text')
  const any = pick(r, all)
  const text = texts.length ? pick(r, texts) : any
  const op = (): object => {
    const x = r()
    if (x < 0.62)
      return {
        op: 'setText',
        id: text.id,
        text: r() < 0.12 ? pick(r, ODD) : words(r),
      }
    if (x < 0.67)
      return {
        op: 'setProps',
        id: text.id,
        props: { runs: [{ text: words(r) }] },
      }
    if (x < 0.7) return { op: 'setText', id: any.id, text: 'Some words' }
    if (x < 0.74)
      return {
        op: 'setProps',
        id: text.id,
        props: pick(r, [
          { level: 'h2' },
          { textStyle: null },
          { sample: true },
        ]),
      }
    if (x < 0.79) {
      const [layer, decl] = Object.entries(style(r))[0]!
      return { op: 'setStyle', id: any.id, layer, decl }
    }
    if (x < 0.85)
      return {
        op: 'add',
        parent: pick(r, ['homeroot', any.id]),
        index: 0,
        node: {
          id: `n${Math.floor(r() * 1e6)}`,
          kind: 'text',
          props: { runs: [{ text: words(r) }] },
        },
      }
    if (x < 0.88) return { op: 'remove', id: any.id }
    if (x < 0.91)
      return { op: 'move', id: any.id, parent: 'homeroot', index: 0 }
    if (x < 0.94)
      return {
        op: 'replace',
        id: text.id,
        node: { ...text, props: { ...text.props, runs: [{ text: words(r) }] } },
      }
    if (x < 0.97) return { op: 'reset', id: any.id }
    return {
      op: 'insertBlock',
      block: 'note',
      parent: 'homeroot',
      index: 0,
      id: `b${Math.floor(r() * 1e6)}`,
    }
  }
  const x = r()
  if (x < 0.03) {
    const data = pick(r, DATA)
    return s => s.setData(data)
  }
  if (x < 0.05) {
    const layout = pick(r, ['desktop', 'tablet', 'phone'] as const)
    return s => s.setLayout(layout)
  }
  if (x < 0.07) {
    const scheme = pick(r, ['light', 'dark', 'auto'] as const)
    return s => s.setScheme(scheme)
  }
  if (x < 0.1) {
    files.pic = pick(r, ['/a.png', '/b.png', '/a.png', 'throw'])
    return s => s.v
  }
  const ops = Array.from({ length: x < 0.2 ? 2 : 1 }, op) as SurfaceOp[]
  if (x > 0.9) {
    const line = `${JSON.stringify(ops[0])}\n`
    return s => s.stream().write(line)
  }
  const key = pick(r, ['k1', 'k2', 'k3'])
  const old = r() < 0.05
  return s =>
    s.apply(ops, {
      ...(x > 0.8 && { key }),
      ...(old && { baseRevision: s.revision - 1 }),
    })
}
