import { emptySite } from '../src/document/index.ts'
import type {
  Node,
  SiteDocument,
  SurfaceProfile,
} from '../src/document/index.ts'
import { API_VERSION, createRegistry } from '../src/registry/index.ts'
import type { BlockDef, Registry } from '../src/registry/index.ts'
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
  elements: 200,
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

/** Sources `tasks` (keyed) and `loose` (not), blocks `locked` (a form marked required) and `plainform` (the same, unmarked). */
export function surfaceRegistry(): Registry {
  const r = createRegistry()
  r.use({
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
    blocks: [
      formBlock('locked', { required: true }),
      formBlock('plainform', {}),
    ],
  })
  return r
}

export function surfaceDoc(...children: Node[]): SiteDocument {
  const doc = emptySite('surface', structuredClone(LOOK))
  doc.pages[0].root.children = children
  return doc
}

export const found = (
  doc: unknown,
  profile = PROFILE,
): [string, string | undefined, string | undefined][] =>
  validateSite(doc, surfaceRegistry(), profile).map(p => [
    p.code,
    p.rule,
    p.nodeId,
  ])
