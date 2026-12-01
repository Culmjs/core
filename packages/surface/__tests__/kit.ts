import assert from 'node:assert/strict'
import { API_VERSION } from '@culmjs/core'
import type {
  Data,
  Registry,
  SiteDocument,
  SurfaceOp,
  SurfaceProfile,
} from '@culmjs/core'
import { LOOK } from '../../core/__tests__/kit.ts'
import {
  markerRegistry,
  n,
  PROFILE,
  surfaceDoc,
} from '../../core/__tests__/surfaceKit.ts'
import { createSurface } from '../src/index.ts'
import type {
  Content,
  Patch,
  PatchElement,
  Surface,
  SurfaceOptions,
} from '../src/index.ts'

export const home = { page: 'home' } as const
export const P: SurfaceProfile = {
  ...PROFILE,
  blocks: ['locked', 'plainform', 'marker', 'note'],
}

/** `markerRegistry` plus block `note`: a heading `h` with the setting `heading`, and a sample text `s`. */
export function registry(): Registry {
  const r = markerRegistry()
  r.use({
    name: 'notes',
    version: 1,
    api: [API_VERSION],
    runs: ['build'],
    trust: 'declarative',
    blocks: [
      {
        id: 'note',
        version: 1,
        name: 'Note',
        category: 'utility',
        looks: [
          {
            id: 'default',
            name: 'Default',
            tree: n('root', 'column', {
              children: [
                n('h', 'text', { props: { runs: [{ text: 'Heading' }] } }),
                n('s', 'text', {
                  props: {
                    runs: [{ text: 'Write something here.' }],
                    sample: true,
                  },
                }),
              ],
            }),
          },
        ],
        settings: [
          {
            key: 'heading',
            label: 'Heading',
            type: 'text',
            actions: [{ do: 'set', path: 'h.props.runs.0.text' }],
          },
        ],
      },
    ],
  })
  return r
}

export const text = (id: string, words: string, more: object = {}) =>
  ({
    op: 'add',
    tree: home,
    parent: 'homeroot',
    index: 0,
    node: { id, kind: 'text', props: { runs: [{ text: words }] }, ...more },
  }) as SurfaceOp

/** A keyed list `l` over `tasks`; each row a box `row` with a styled text `tt` shown only when the row has a title, and a styled text `plain`. */
export const listDoc = (): SiteDocument =>
  surfaceDoc(
    n('l', 'list', {
      repeat: { source: 'tasks' },
      children: [
        n('row', 'box', {
          children: [
            n('tt', 'text', {
              props: {
                runs: [{ text: '', bind: { from: 'item', field: 'title' } }],
              },
              showIf: { from: 'item', field: 'title' },
              style: { base: { color: 'brand' } },
            }),
            n('plain', 'text', {
              props: { runs: [{ text: 'x' }] },
              style: { base: { opacity: 0.5 } },
            }),
          ],
        }),
      ],
    }),
  )

export const rows = (...r: [id: string, title: string][]): Data => ({
  rows: { tasks: r.map(([id, title]) => ({ id, title })) },
})

export function make(more: Partial<SurfaceOptions> = {}): Surface {
  const made = createSurface({
    registry: registry(),
    profile: P,
    look: structuredClone(LOOK),
    id: 's1',
    ...more,
  } as SurfaceOptions)
  assert.ok(made.ok, JSON.stringify(!made.ok && made.problems))
  return made.surface
}

/** The full state a mount holds after `patch`: `css`/`fonts` replaced when present, entries replaced, ids no entry reaches from '' dropped; `v` from the patch. */
export function merge(state: Patch, patch: Patch): Patch {
  const all = { ...state.nodes, ...patch.nodes }
  const nodes: Patch['nodes'] = {}
  const walk = (c: Content | PatchElement) => {
    if (typeof c === 'string') return
    if ('tag' in c) c.content.forEach(walk)
    else keep(c.id)
  }
  const keep = (id: string) => {
    nodes[id] = all[id]!
    walk(all[id]!)
  }
  keep('')
  return {
    ...state,
    v: patch.v,
    css: patch.css ?? state.css,
    fonts: patch.fonts ?? state.fonts,
    nodes,
  }
}
