import { emptySite } from '../src/document/index.ts'
import type {
  Node,
  SiteDocument,
  SurfaceProfile,
} from '../src/document/index.ts'
import { API_VERSION, createRegistry } from '../src/registry/index.ts'
import type { BlockDef, Plugin, Registry } from '../src/registry/index.ts'
import { validateSite } from '../src/validate/index.ts'
import { LOOK } from './kit.ts'

export const PROFILE: SurfaceProfile = {
  kinds: [
    'column',
    'row',
    'box',
    'grid',
    'text',
    'button',
    'form',
    'field',
    'list',
    'table',
    'table-row',
    'table-cell',
    'details',
    'image',
    'video',
    'divider',
    'shape',
  ],
  blocks: ['locked', 'plainform'],
  layout: 'desktop',
  elements: 160,
  depth: 8,
}

export const n = (id: string, kind: string, more: object = {}): Node => ({
  id,
  kind,
  name: id,
  slot: {},
  ...more,
})

const formBlock = (id: string, more: object): BlockDef => ({
  id,
  version: 1,
  name: id,
  category: 'utility',
  looks: [
    {
      id: 'default',
      name: 'Default',
      tree: n('root', 'form', {
        ...more,
        children: [
          n('who', 'field', { props: { name: 'name', label: 'Who' } }),
        ],
      }),
    },
  ],
  settings: [],
})

/** The plug-in `surfaceRegistry` uses. */
export const SURFACE_PLUGIN: Plugin = {
  name: 'surface',
  version: 1,
  api: [API_VERSION],
  runs: ['build'],
  trust: 'declarative',
  sources: [
    {
      name: 'tasks',
      fields: { id: 'text', title: 'text' },
      sample: [],
      key: 'id',
    },
    { name: 'loose', fields: { title: 'text' }, sample: [] },
  ],
  blocks: [formBlock('locked', { required: true }), formBlock('plainform', {})],
}

/** Sources `tasks` (keyed) and `loose` (not), blocks `locked` (a form marked required) and `plainform` (the same, unmarked). */
export function surfaceRegistry(): Registry {
  const r = createRegistry()
  r.use(SURFACE_PLUGIN)
  return r
}

export function surfaceDoc(...children: Node[]): SiteDocument {
  const doc = emptySite('surface', structuredClone(LOOK))
  doc.pages[0].root.children = children
  return doc
}

/** Every node that writes a `style` attribute in a surface: an icon button, a stroked path, a gradient ellipse. */
export const styledNodes = (): Node[] => [
  n('go', 'button', {
    props: { label: 'Go', icon: 'arrow-right', link: { url: '/x' } },
  }),
  n('line', 'shape', {
    props: {
      geometry: { type: 'path', d: 'M0 0L10 10' },
      stroke: { color: 'accent', width: 2 },
    },
  }),
  n('blob', 'shape', {
    props: {
      geometry: { type: 'ellipse' },
      fill: { from: 'brand', to: 'accent', angle: 90 },
    },
  }),
]

/** Nodes that reach the rest of the style sources: a linked image and a diagram whose edge ends in an arrow. */
export const linkedNodes = (): Node[] => [
  n('pic', 'image', {
    props: { assetId: 'pic', alt: 'a', link: { url: '/y' } },
  }),
  n('flow', 'shape', {
    props: {
      geometry: {
        type: 'diagram',
        dir: 'LR',
        nodes: [
          { id: 'a', label: 'In' },
          { id: 'b', label: 'Out', fill: 'brand' },
        ],
        edges: [['a', 'b', 'then']],
      },
    },
  }),
]

export const found = (
  doc: unknown,
  profile = PROFILE,
): [string, string | undefined, string | undefined][] =>
  validateSite(doc, surfaceRegistry(), profile).map(p => [
    p.code,
    p.rule,
    p.nodeId,
  ])

/** `surfaceRegistry` with a block `marker`, whose setting `mark` writes its value as the form's `required`. */
export function markerRegistry() {
  const r = surfaceRegistry()
  r.use({
    name: 'marks',
    version: 1,
    api: [API_VERSION],
    runs: ['build'],
    trust: 'declarative',
    settingFns: {
      unmark: {
        read: () => undefined,
        apply: root => ({
          ...root,
          children: root.children!.map(c => {
            const out = { ...c }
            delete out.required
            return out
          }),
        }),
      },
      mark: {
        read: () => undefined,
        apply: (root, value) => ({
          ...root,
          children: root.children!.map(c => ({ ...c, required: !!value })),
        }),
      },
    },
    blocks: [
      {
        id: 'marker',
        version: 1,
        name: 'Marker',
        category: 'utility',
        looks: [
          {
            id: 'default',
            name: 'Default',
            tree: n('root', 'column', {
              children: [n('fm', 'form', { children: [] })],
            }),
          },
        ],
        settings: [
          { key: 'mark', label: 'Mark', type: 'switch', fn: 'mark' },
          { key: 'unmark', label: 'Unmark', type: 'switch', fn: 'unmark' },
        ],
      },
    ],
  })
  return r
}
export const marker = (required?: boolean) =>
  n('m', 'column', {
    origin: { block: 'marker', version: 1, look: 'default' },
    children: [
      n('m.fm', 'form', {
        ...(required !== undefined && { required }),
        children: [],
      }),
    ],
  })
export const mark = (id: string, value: boolean) => ({
  op: 'setBlockSetting',
  tree: { page: 'home' },
  id,
  key: 'mark',
  value,
})
