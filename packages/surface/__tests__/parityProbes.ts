// The probes of the refusal-parity spec: run against a built client.js, so a cut that leaves site-only checks out of it cannot change what a surface refuses.
import type { Node, SiteDocument, SurfaceProfile } from '@culmjs/core'
import { LOOK } from '../../core/__tests__/kit.ts'
import { n, PROFILE, SURFACE_PLUGIN } from '../../core/__tests__/surfaceKit.ts'

/** What the probes use of a client.js module. */
export type Client = {
  createSurface: (
    o: object,
  ) => { ok: true; surface: { apply: (ops: unknown[]) => Outcome } } | Outcome
  createRegistry: (o?: object) => { use: (p: object) => void }
  emptySite: (name: string, look: object) => SiteDocument
}
export type Outcome = { ok: boolean; problems?: unknown[] }
export type Result = { ok: boolean; problems: unknown[] }

type Probe = {
  doc?: (d: SiteDocument) => void
  ops?: unknown[]
  registry?: object
  /** The root of a piece `card`, supplied and named by the profile. */
  piece?: Node
}

const text = (more: object = {}): Node =>
  n('t', 'text', { props: { runs: [{ text: 'Reed' }] }, ...more })
const page =
  (...children: Node[]) =>
  (d: SiteDocument) =>
    void (d.pages[0]!.root.children = children)
const top = (key: string, value: unknown) => (d: SiteDocument) =>
  void ((d as unknown as Record<string, unknown>)[key] = value)
const unitHover = { style: { base: { unitHover: { yPx: -8 } } } }
const motion = {
  trigger: 'enter-view',
  steps: [
    {
      target: 'letters',
      from: { opacity: 0 },
      to: { opacity: 1 },
      durationMs: 400,
      ease: 'ease-out',
    },
  ],
}
const tool = { name: 'go', description: 'Go.' }
/** Site-only features to put where the surface's node walk may not look. */
const ODD: Record<string, object> = {
  'malformed motion': { motion: 'x' },
  motion: { motion },
  tool: { tool },
}
const backend = { name: 'api', url: 'https://api.example.org' }
const source = { name: 'feed', backend: 'api', path: '/feed' }
const value = { name: 'a', type: 'text', initial: '', keep: 'view' }
const form = (input: string) =>
  n('f', 'form', {
    children: [
      n('c', 'field', { props: { name: 'name', label: 'Pick', input } }),
      n('s', 'button', { props: { label: 'Send' } }),
    ],
  })
const add = (node: Node) => ({
  op: 'add',
  tree: { page: 'home' },
  parent: 'homeroot',
  index: 0,
  node,
})

export const PROBES: Record<string, Probe> = {
  // accepted
  empty: { doc: () => {} },
  'plain text': { doc: page(text()) },
  'empty lists and records': {
    doc: d => {
      Object.assign(d, {
        backends: [],
        values: [],
        liveSources: [],
        grants: [],
        origins: {},
      })
    },
  },
  'remote image': {
    doc: page(
      n('i', 'image', {
        props: { src: 'https://x.example.org/a.png', alt: 'a' },
      }),
    ),
  },
  'text form': { doc: page(form('text')) },
  // motion
  'unitHover, no motion': { doc: page(text(unitHover)) },
  'unitHover with a splitting motion': {
    doc: page(text({ ...unitHover, motion })),
  },
  'unitHover with a motion that does not split': {
    doc: page(
      text({
        ...unitHover,
        motion: { ...motion, steps: [{ ...motion.steps[0], target: 'self' }] },
      }),
    ),
  },
  'well-formed motion': { doc: page(text({ motion })) },
  'motion not an object': { doc: page(text({ motion: 'x' })) },
  'motion with a bad trigger': {
    doc: page(text({ motion: { ...motion, trigger: 'x' } })),
  },
  'customEffects {}': { doc: top('customEffects', {}) },
  'customEffects []': { doc: top('customEffects', []) },
  // tools
  'tool on a button': {
    doc: page(n('b', 'button', { props: { label: 'x' }, tool })),
  },
  'bad tool on a button': {
    doc: page(
      n('b', 'button', { props: { label: 'x' }, tool: { name: '<x>' } }),
    ),
  },
  acts: { doc: page(n('b', 'box', { acts: ['go'] })) },
  'agents tools': { doc: top('agents', { tools: true }) },
  'checkbox field': { doc: page(form('checkbox')) },
  'radio field': { doc: page(form('radio')) },
  // app: the five empty shapes and navigation
  'backends {}': { doc: top('backends', {}) },
  'values {}': { doc: top('values', {}) },
  'liveSources {}': { doc: top('liveSources', {}) },
  'grants {}': { doc: top('grants', {}) },
  'origins []': { doc: top('origins', []) },
  'navigation x': { doc: top('navigation', 'x') },
  'navigation swap': { doc: top('navigation', 'swap') },
  // app: well-formed entries
  backends: { doc: top('backends', [backend]) },
  values: { doc: top('values', [value]) },
  liveSources: {
    doc: d =>
      void Object.assign(d, { backends: [backend], liveSources: [source] }),
  },
  'origins img': { doc: top('origins', { img: ['https://x.example.org'] }) },
  'origins img []': { doc: top('origins', { img: [] }) },
  // app: malformed entries
  'values [null]': { doc: top('values', [null]) },
  'liveSources [null]': { doc: top('liveSources', [null]) },
  'grants [null]': { doc: top('grants', [null]) },
  'backends [null]': { doc: top('backends', [null]) },
  'values [{}]': { doc: top('values', [{}]) },
  'liveSources [{}]': { doc: top('liveSources', [{}]) },
  'grants [{}]': { doc: top('grants', [{}]) },
  'backends [{}]': { doc: top('backends', [{}]) },
  'values ["x"]': { doc: top('values', ['x']) },
  'liveSources ["x"]': { doc: top('liveSources', ['x']) },
  'grants ["x"]': { doc: top('grants', ['x']) },
  'backends ["x"]': { doc: top('backends', ['x']) },
  // other refused kinds
  embed: { doc: page(n('e', 'embed')) },
  island: { doc: page(n('i', 'island')) },
  live: { doc: page(n('l', 'box', { live: { source: 'feed' } })) },
  // through apply
  'apply: setStyle unitHover': {
    ops: [
      add(text()),
      {
        op: 'setStyle',
        tree: { page: 'home' },
        id: 't',
        layer: 'base',
        decl: unitHover.style.base,
      },
    ],
  },
  'apply: add a text with motion': { ops: [add(text({ motion }))] },
  'apply: add a button with a tool': {
    ops: [add(n('b', 'button', { props: { label: 'x' }, tool }))],
  },
  'apply: add a checkbox form': { ops: [add(form('checkbox'))] },
  'apply: setMotion': {
    ops: [
      add(text()),
      { op: 'setMotion', tree: { page: 'home' }, id: 't', motion },
    ],
  },
  'apply: setValues': { ops: [{ op: 'setValues', values: [value] }] },
  'apply: add a text': { ops: [add(text())] },
  // the registry
  'GPU registry': { registry: { gpu: { enabled: true } } },
  // the nodes the surface's own walk may not visit: header, footer, homeroot, and a piece's tree
  ...Object.fromEntries(
    (['header', 'footer', 'homeroot'] as const).flatMap(at =>
      Object.entries(ODD).map(([what, more]) => [
        `${at} itself: ${what}`,
        {
          doc: (d: SiteDocument) =>
            void Object.assign(
              at === 'homeroot' ? d.pages[0]!.root : d[at],
              more,
            ),
        },
      ]),
    ),
  ),
  ...Object.fromEntries(
    Object.entries({ ...ODD, 'checkbox form': {} }).flatMap(([what, more]) => {
      const root =
        what === 'checkbox form'
          ? n('root', 'column', { children: [form('checkbox')] })
          : n('root', 'column', { children: [text(more)] })
      return [
        [`piece, not placed: ${what}`, { piece: root }],
        [
          `piece, placed: ${what}`,
          {
            piece: root,
            ops: [
              add({ id: 'c1', kind: 'instance', component: 'card' } as Node),
            ],
          },
        ],
      ]
    }),
  ),
  // wrong-type app keys that hold something
  'values {a: 1}': { doc: top('values', { a: 1 }) },
  'backends "x"': { doc: top('backends', 'x') },
  'origins [1]': { doc: top('origins', [1]) },
  'origins img "x"': { doc: top('origins', { img: 'x' }) },
  // an app key beside another surface refusal
  'values and a motion': {
    doc: d => {
      top('values', [value])(d)
      page(text({ motion }))(d)
    },
  },
}

const profile: SurfaceProfile = PROFILE

/** Each probe's `ok` and full problem list, as JSON would carry them. */
export function runProbes(m: Client): Record<string, Result> {
  const out: Record<string, Result> = {}
  for (const [name, p] of Object.entries(PROBES)) {
    let r: Outcome
    try {
      const registry = m.createRegistry(p.registry)
      registry.use(SURFACE_PLUGIN)
      const document = m.emptySite('surface', structuredClone(LOOK))
      p.doc?.(document)
      const made = m.createSurface({
        document,
        registry,
        ...(p.piece
          ? {
              profile: { ...profile, pieces: ['card'] },
              pieces: [
                {
                  id: 'card',
                  name: 'Card',
                  root: p.piece,
                  props: [],
                  variants: [],
                },
              ],
            }
          : { profile }),
      })
      r = p.ops && 'surface' in made ? made.surface.apply(p.ops) : made
    } catch (e) {
      r = { ok: false, problems: [`threw: ${(e as Error).message}`] }
    }
    out[name] = JSON.parse(
      JSON.stringify({ ok: r.ok, problems: r.problems ?? [] }),
    ) as Result
  }
  return out
}
