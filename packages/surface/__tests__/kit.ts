import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { API_VERSION, KINDS, plan, validateSite } from '@culmjs/core'
import type {
  CompiledSurface,
  Data,
  Node,
  Plugin,
  Registry,
  SiteDocument,
  SurfaceCompileOptions,
  SurfaceOp,
  SurfaceProfile,
} from '@culmjs/core'
import { ICONS } from '../../core/src/compile/icons.ts'
import { LOOK } from '../../core/__tests__/kit.ts'
import {
  markerRegistry,
  n,
  PROFILE,
  surfaceDoc,
} from '../../core/__tests__/surfaceKit.ts'
import { createSurface } from '../src/index.ts'
import { editCss } from '../src/mountHost.ts'
import { changed, entries } from '../src/patch.ts'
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

export const NOTES_PLUGIN: Plugin = {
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
}

/** `markerRegistry` plus block `note`: a heading `h` with the setting `heading`, and a sample text `s`. */
export function registry(): Registry {
  const r = markerRegistry()
  r.use(NOTES_PLUGIN)
  return r
}

/** A map the page draws, and `P` with it. */
export const TRIP: Plugin = {
  name: 'trip',
  version: 1,
  api: [API_VERSION],
  runs: ['build'],
  trust: 'declarative',
  islands: [
    {
      name: 'map',
      drawn: 'host',
      size: { h: 320 },
      settings: [
        { key: 'places', label: 'Place ids, with commas', type: 'text' },
        { key: 'zoom', label: 'Zoom', type: 'number', min: 1, max: 18 },
        { key: 'more', label: 'More', type: 'link' },
        { key: 'pin', label: 'Pin', type: 'asset' },
        { key: 'line', label: 'Line', type: 'color' },
      ],
    },
  ],
}
export const trip = (more: Partial<SurfaceOptions> = {}) => {
  const r = registry()
  r.use(TRIP)
  return make({ registry: r, profile: { ...P, islands: ['map'] }, ...more })
}
export const mapNode = (settings: object = { places: 'louvre', zoom: 13 }) => ({
  id: 'm',
  kind: 'island',
  props: { island: 'map', settings },
  children: [
    {
      id: 'mf',
      kind: 'text',
      props: { runs: [{ text: 'They are 15 minutes apart on foot.' }] },
    },
  ],
})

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
  const full = {
    ...state.nodes,
    ...state.newer,
    ...patch.nodes,
    ...patch.newer,
  }
  const nodes: Patch['nodes'] = {}
  const walk = (c: Content | PatchElement) => {
    if (typeof c === 'string') return
    if ('tag' in c) c.content.forEach(walk)
    else keep(c.id)
  }
  const newer: Patch['nodes'] = {}
  const keep = (id: string) => {
    nodes[id] = all[id]!
    if (full[id] !== all[id]) newer[id] = full[id]!
    walk(all[id]!)
  }
  keep('')
  const rest = { ...state }
  delete rest.newer
  const actions = patch.actions ?? state.actions
  delete rest.actions
  delete rest.reset
  const reset = Object.fromEntries(
    Object.entries({ ...state.reset, ...patch.reset }).filter(([id]) =>
      Object.hasOwn(nodes, id),
    ),
  )
  return {
    ...rest,
    v: patch.v,
    revision: patch.revision,
    css:
      typeof patch.css === 'object'
        ? editCss(state.css as string, patch.css)
        : (patch.css ?? state.css),
    fonts: patch.fonts ?? state.fonts,
    nodes,
    ...(Object.keys(newer).length && { newer }),
    ...(actions?.length && { actions }),
    ...(Object.keys(reset).length && { reset }),
  }
}

const ICON_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><g transform="rotate(5)" opacity=".9"><path d="M1 1h2" fill-rule="evenodd" clip-rule="evenodd" fill-opacity=".5"/></g><polyline points="1 1 2 2" stroke-miterlimit="4" stroke-dasharray="1 2" stroke-opacity=".5"/></svg>'
const WEB = 'https://example.com/'
const EVERY_PROFILE: SurfaceProfile = {
  ...P,
  kinds: [...PROFILE.kinds, 'icon'],
  islands: ['map'],
  elements: 100000,
  depth: 100,
}
const click = (what: object) => ({ on: [{ on: 'click', do: what }] })
const word = (id: string, runs: object[], props: object = {}) =>
  n(id, 'text', { props: { runs, ...props } })
const btn = (id: string, props: object = {}, more: object = {}) =>
  n(id, 'button', { props: { label: id, ...props }, ...more })
const field = (id: string, props: object = {}, more: object = {}) =>
  n(id, 'field', { props: { name: 'name', label: id, ...props }, ...more })
const part = (id: string, geometry: object, x: number) =>
  n(id, 'shape', {
    slot: { x, y: 0, w: 50, h: 50 },
    props: { geometry },
  })
const shape = (id: string, geometry: object, props: object = {}) =>
  n(id, 'shape', { props: { geometry, ...props } })
const ids = (w: Node): string[] => [w.id, ...(w.children ?? []).flatMap(ids)]

/** One node of every kind a surface allows and every variant that changes the markup, from the kinds' own props; a node `validateSite` names is left out. */
function generated(registry: Registry): Node[] {
  const sample: Record<string, unknown> = {
    text: 'x',
    textarea: 'x',
    number: 1,
    url: WEB,
    link: { url: WEB },
    asset: 'pic',
    id: 'homeroot',
  }
  let k = 0
  const made: Node[] = []
  for (const [kind, spec] of Object.entries(KINDS)) {
    if (!EVERY_PROFILE.kinds.includes(kind)) continue
    // a prop a kind cannot go without
    const base = (
      {
        button: { label: 'x' },
        details: { summary: 'x' },
        shape: { geometry: { type: 'rect' } },
      } as Record<string, object>
    )[kind]
    const variants: Record<string, unknown>[] = [{ ...base }]
    for (const [key, f] of Object.entries(spec.props)) {
      if (f.type === 'select')
        for (const o of f.options ?? []) variants.push({ ...base, [key]: o })
      else if (f.type === 'switch') variants.push({ ...base, [key]: true })
      else if (Object.hasOwn(sample, f.type))
        variants.push({ ...base, [key]: sample[f.type] })
    }
    for (const props of variants) {
      const id = `g${k++}`
      const w = n(id, kind, {
        props,
        ...(kind === 'list' && { children: [n(`${id}t`, 'box')] }),
      })
      made.push(
        kind === 'table-row'
          ? n(`${id}p`, 'table', { children: [w] })
          : kind === 'table-cell'
            ? n(`${id}p`, 'table', {
                children: [n(`${id}q`, 'table-row', { children: [w] })],
              })
            : kind === 'field'
              ? n(`${id}p`, 'form', { children: [w] })
              : w,
      )
    }
  }
  const refused = new Set(
    validateSite(surfaceDoc(...made), registry, EVERY_PROFILE).flatMap(p =>
      p.nodeId === undefined ? [] : [p.nodeId],
    ),
  )
  return made.filter(w => !ids(w).some(i => refused.has(i)))
}

/** What props of other types draw: runs, icons, buttons, forms, shapes, rows. */
function byHand(): Node[] {
  const iconNames = [...Object.keys(ICONS), 'set:name']
  return [
    word('runs', [
      { text: 'a', link: { url: WEB } },
      { text: 'b', link: { email: 'a@b.test' } },
      { text: 'c', style: { weight: 700, italic: true, underline: true } },
      { br: true },
      { text: 'd', link: { file: 'pic' } },
      { text: 'e', link: { page: '/' } },
    ]),
    word(
      'code',
      [
        { text: 'a', style: { color: '#112233' }, dark: '#445566' },
        { text: 'b' },
      ],
      { level: 'code' },
    ),
    ...iconNames.map((name, i) => n(`i${i}`, 'icon', { props: { name } })),
    n('il', 'icon', {
      props: { name: 'star', link: { url: WEB }, label: 'x' },
    }),
    btn('bplain'),
    btn('blink', { link: { url: WEB } }),
    btn('bfile', { link: { file: 'pic' }, download: true }),
    btn('bmail', { link: { email: 'a@b.test' } }),
    btn('bact', {}, { action: { name: 'save', description: 'Save it' } }),
    n('holder', 'box', {
      state: [
        { name: 'flipped', values: 'on-off', initial: 'off' },
        { name: 'mode', values: ['a', 'b'], initial: 'a' },
      ],
      children: [
        btn('btoggle', {}, click({ toggle: 'flipped' })),
        btn('bset', {}, click({ set: 'mode', to: 'b' })),
        btn('bseta', {}, click({ set: 'mode', to: 'a' })),
        word('tgt', [{ text: 'target' }]),
        btn('bscroll', {}, click({ scrollTo: 'tgt' })),
        btn('bgo', {}, click({ goTo: { url: WEB } })),
        btn('bgopage', {}, click({ goTo: { page: '/' } })),
        btn('bplay', {}, click({ play: 'vid' })),
        btn('bpause', {}, click({ pause: 'vid' })),
      ],
    }),
    n('vid', 'video', {
      props: {
        assetId: 'clip',
        poster: 'pic',
        controls: true,
        loop: true,
        muted: true,
      },
    }),
    n('img', 'image', {
      props: {
        assetId: 'pic',
        alt: 'A picture',
        fallback: 'None',
        fit: 'cover',
        width: 10,
        height: 10,
      },
    }),
    n('ol', 'list', {
      props: { marker: 'decimal', start: 3, reversed: true },
      children: [n('olt', 'box')],
    }),
    btn('bicon', { icon: 'star', iconAfter: true }),
    btn('bicono', { icon: 'star', iconOnly: true }),
    n('tabs', 'column', {
      state: [{ name: 'view', values: ['one', 'two'], initial: 'one' }],
      children: [
        n('tlist', 'row', {
          props: { tabs: 'list' },
          children: [
            btn('tab1', { tabs: 'tab' }, click({ set: 'view', to: 'one' })),
            btn('tab2', { tabs: 'tab' }, click({ set: 'view', to: 'two' })),
          ],
        }),
        ...['one', 'two'].map(v =>
          n(`panel${v}`, 'box', {
            props: { tabs: 'panel' },
            style: {
              base: { hidden: true },
              when: [{ state: 'view', is: v, decl: { hidden: false } }],
            },
          }),
        ),
      ],
    }),
    n('af', 'form', {
      action: { name: 'send', description: 'Send it' },
      children: [
        field('f1', {
          name: 'name',
          key: 'one',
          value: 'Pedro',
          hint: 'As on your card',
          error: 'Too short',
        }),
        field('f2', { name: 'email', input: 'email', key: 'two', dir: 'ltr' }),
        field('f3', { name: 'subject', input: 'search', key: 'three' }),
        field('f4', { name: 'subject', input: 'number', key: 'four' }),
        field('f5', { name: 'message', key: 'five' }),
        field('f6', { name: 'name', required: true, key: 'six' }),
        field('f7', {
          input: 'select',
          key: 'seven',
          options: [
            { value: 'a', label: 'A', group: 'G' },
            { value: 'b', label: 'B' },
          ],
          value: 'b',
        }),
        field('f8', {
          input: 'radio',
          key: 'eight',
          options: [
            { value: 'a', label: 'A' },
            { value: 'b', label: 'B' },
          ],
          value: 'a',
        }),
        field('f9', { input: 'checkbox', key: 'nine', checked: true }),
        field('f10', { input: 'switch', key: 'ten' }),
        field('f11', { input: 'range', key: 'el', min: 0, max: 24, step: 4 }),
        field('f12', { input: 'date', key: 'tw', min: '2026-01-01' }),
        btn('fgo'),
      ],
    }),
    n('pf', 'form', { children: [field('pf1'), btn('pgo')] }),
    n('det', 'details', {
      props: { summary: 'More', name: 'grp', open: true },
      children: [word('detw', [{ text: 'inside' }])],
    }),
    n('hr', 'divider'),
    n('gr', 'grid', {
      props: { cols: 2 },
      children: [word('gw', [{ text: 'g' }])],
    }),
    n('tb', 'table', {
      props: { header: true, rowHeader: true, caption: 'Plans' },
      children: [
        n('tr1', 'table-row', {
          children: [
            n('tc1', 'table-cell', { props: { sorted: 'asc' }, children: [] }),
          ],
        }),
        n('tr2', 'table-row', {
          children: [n('tc2', 'table-cell', { props: { span: 2 } })],
        }),
      ],
    }),
    n('tl', 'list', {
      repeat: { source: 'tasks' },
      children: [
        n('trow', 'box', {
          style: {
            when: [{ state: 'item.title', is: 'A', decl: { opacity: 0.5 } }],
          },
          children: [
            word('ttitle', [
              { text: '', bind: { from: 'item', field: 'title' } },
            ]),
            n('tform', 'form', {
              children: [
                field('tf', { name: 'message', key: 'note' }),
                btn(
                  'tact',
                  {},
                  {
                    action: {
                      name: 'done',
                      description: 'Done',
                      moves: 'row',
                    },
                  },
                ),
              ],
            }),
          ],
        }),
      ],
    }),
    n('map', 'island', {
      props: mapNode().props,
      children: [word('mfall', [{ text: 'Map' }])],
    }),
    shape('s1', { type: 'rect', radius: [1, 2, 3, 4] }),
    shape('s2', { type: 'ellipse' }),
    shape('s3', { type: 'polygon', sides: 5 }),
    shape('s4', { type: 'star', points: 5, inner: 0.5 }),
    shape('s5', { type: 'line', from: [0, 0], to: [10, 10] }),
    shape('s6', { type: 'blob', seed: 3 }),
    shape('s7', { type: 'path', d: 'M0 0L10 10' }),
    shape(
      's8',
      { type: 'scene' },
      {
        marks: [
          { rect: [0, 0, 10, 10], rotate: 20 },
          { label: 'hi', at: [5, 5] },
        ],
      },
    ),
    shape('s9', {
      type: 'curve',
      points: [
        [0, 0],
        [5, 9],
        [10, 0],
      ],
    }),
    shape('s10', { type: 'arc', start: 0, end: 90 }),
    shape('s11', { type: 'wave', amp: 5, freq: 2 }),
    shape('s12', { type: 'chart', chart: 'bar', series: [{ values: [1, 2] }] }),
    shape('s13', {
      type: 'chart',
      chart: 'donut',
      series: [{ values: [1, 2] }],
    }),
    shape('s14', {
      type: 'diagram',
      nodes: [
        { id: 'a', label: 'A' },
        { id: 'b', label: 'B' },
      ],
      edges: [['a', 'b']],
    }),
    shape('s15', { type: 'contours', seed: 2 }),
    shape('s16', { type: 'stamp', text: 'HELLO' }),
    shape(
      's17',
      { type: 'rect' },
      { fill: { from: '#ff0000', to: '#0000ff', angle: 45 } },
    ),
    shape(
      's18',
      { type: 'rect' },
      { fill: { from: '#ff0000', to: '#0000ff', radial: [0.5, 0.5, 0.5] } },
    ),
    shape('s19', { type: 'rect' }, { grain: 0.5, blur: 4 }),
    shape(
      's20',
      { type: 'rect' },
      { stroke: { color: '#000000', width: 2, dash: [4, 2] } },
    ),
    n('s21', 'shape', {
      props: { geometry: { type: 'group', combine: 'union', view: [100, 50] } },
      children: [
        part('s21a', { type: 'rect' }, 0),
        part('s21b', { type: 'ellipse' }, 25),
      ],
    }),
    n('s22', 'shape', {
      props: {
        geometry: { type: 'group', combine: 'subtract', view: [100, 50] },
      },
      children: [
        part('s22a', { type: 'rect' }, 0),
        part('s22b', { type: 'ellipse' }, 25),
      ],
    }),
  ]
}

/** Three blocks, brought in as a batch; `locked` is refused there. */
function blocks(registry: Registry): Node[] {
  const ops = ['note', 'plainform', 'marker'].map((block, index) => ({
    op: 'insertBlock',
    tree: home,
    parent: 'homeroot',
    index,
    block,
    look: 'default',
    id: `b${index}`,
  }))
  const planned = plan(
    surfaceDoc(),
    registry,
    { site: 'surface', key: 'k', baseRevision: 0, ops } as never,
    undefined,
    P,
  )
  assert.ok(planned.ok, JSON.stringify(!planned.ok && planned.problems))
  return planned.doc.pages[0]!.root.children!
}

/** One node of every kind a surface allows and every variant that changes the markup; compiled with no ceiling. */
export function everything(): {
  doc: SiteDocument
  options: SurfaceCompileOptions
} {
  const reg = registry()
  reg.use(TRIP)
  const doc = surfaceDoc(...generated(reg), ...byHand(), ...blocks(reg))
  return {
    doc,
    options: {
      registry: reg,
      profile: EVERY_PROFILE,
      data: rows(['a', 'A'], ['b', 'B']),
      links: { page: s => s, file: id => '/f/' + id },
      icons: { 'set:name': ICON_SVG },
      fontBase: '/fonts/',
    },
  }
}

/** A full state of a compiled surface, as a mount receives it. */
export function fullState(
  c: Extract<CompiledSurface, { ok: true }>,
  surface = 'all',
): Patch & { css: string } {
  return {
    surface,
    from: 0,
    v: 1,
    revision: 0,
    css: c.css,
    fonts: c.fonts,
    nodes: changed(new Map(), entries(c.tree)),
    ...(c.actions.length && { actions: c.actions }),
  }
}

const el = (tag: string, attrs: object = {}, content: unknown[] = []) => ({
  tag,
  attrs,
  content,
})
const holding = (nodes: Record<string, unknown>, extra: object = {}) =>
  ({
    surface: 's',
    from: 0,
    v: 1,
    nodes: { '': el('div', {}, [{ id: 'a' }]), ...nodes },
    ...extra,
  }) as unknown
const withAttr = (name: string, value: string) =>
  holding({ a: el('a', { [name]: value }) })

/** Each a patch `checkPatch` or `mergeEntries` must refuse, with the reason it must name. */
export const HOSTILE_PATCHES: {
  name: string
  patch: unknown
  reason: RegExp
}[] = [
  {
    name: "a slot of the page's own",
    patch: holding({ a: el('slot', { name: 'title' }) }),
    reason: /an attribute that is not allowed: name/,
  },
  ...[null, [], { a: 'x' }, { a: 1.5 }].map(reset => ({
    name: `reset ${JSON.stringify(reset)}`,
    patch: holding({ a: el('p') }, { reset }),
    reason: /malformed/,
  })),
  ...[
    {},
    [null],
    [{ node: 'a', name: 'b' }],
    [{ node: 1, name: 'b', description: 'c' }],
    [{ node: 'a', name: 'b', description: 'c', input: 'x' }],
  ].map(actions => ({
    name: `actions ${JSON.stringify(actions)}`,
    patch: holding({ a: el('p') }, { actions }),
    reason: /malformed/,
  })),
  ...[
    'script',
    'iframe',
    'object',
    'embed',
    'style',
    'link',
    'meta',
    'base',
    'math',
    'foreignobject',
  ].map(tag => ({
    name: `tag ${tag}`,
    patch: holding({ a: el(tag) }),
    reason: new RegExp(`not allowed: ${tag}`),
  })),
  ...[
    'onclick',
    'onload',
    'srcdoc',
    'formaction',
    'action',
    'xlink:href',
    'srcset',
    'style',
  ].map(name => ({
    name: `attribute ${name}`,
    patch: withAttr(name, 'x'),
    reason: new RegExp(`not allowed: ${name}`),
  })),
  ...(
    [
      ['Href', 'javascript:alert(1)'],
      ['ONCLICK', 'x'],
      ['name', 'x'],
    ] as const
  ).map(([name, v]) => ({
    name: `attribute ${name} (case or place)`,
    patch: withAttr(name, v),
    reason: new RegExp(`attribute that is not allowed: ${name}`),
  })),
  {
    name: 'tag SCRIPT',
    patch: holding({ a: el('SCRIPT') }),
    reason: /tag that is not allowed: SCRIPT/,
  },
  {
    name: 'img name getElementById',
    patch: holding({ a: el('img', { name: 'getElementById', src: '/x' }) }),
    reason: /attribute that is not allowed: name/,
  },
  {
    name: 'form name cookie',
    patch: holding({ a: el('form', { name: 'cookie' }) }),
    reason: /attribute that is not allowed: name/,
  },
  {
    name: 'id without a dash',
    patch: withAttr('id', 'cookie'),
    reason: /value that is not allowed: id/,
  },
  // a radio group's name is the compiler's own: never one a form or the document has, nor one on another input
  ...['querySelectorAll', 'submit', 'cookie', 'r-', '_x', ''].map(name => ({
    name: `radio name ${name}`,
    patch: holding({ a: el('input', { type: 'radio', name }) }),
    reason: /value that is not allowed: name/,
  })),
  ...['text', 'checkbox'].map(type => ({
    name: `name on a ${type} input`,
    patch: holding({ a: el('input', { type, name: 'r-a' }) }),
    reason: /attribute that is not allowed: name/,
  })),
  ...['password', 'file', 'hidden', 'image', 'submit', 'reset', 'TEXT', ''].map(
    type => ({
      name: `input type ${type}`,
      patch: holding({ a: el('input', { type }) }),
      reason: /value that is not allowed: type/,
    }),
  ),
  {
    name: 'name on a select',
    patch: holding({ a: el('select', { name: 'r-a' }) }),
    reason: /attribute that is not allowed: name/,
  },
  ...(
    [
      ['checked', 'false'],
      ['selected', 'x'],
      ['min', 'x'],
      ['max', '1;2'],
      ['step', 'javascript:1'],
      ['aria-pressed', 'mixed'],
      ['dir', 'auto'],
      ['aria-sort', 'other'],
    ] as const
  ).map(([name, v]) => ({
    name: `${name} ${v}`,
    patch: holding({ a: el('input', { [name]: v }) }),
    reason: new RegExp(`value that is not allowed: ${name}`),
  })),
  // only what Culm writes: a patch cannot say that something is not disabled, nor put words in the mark
  ...(
    [
      ['aria-disabled', 'false'],
      ['aria-disabled', ''],
      ['aria-disabled', 'TRUE'],
      ['data-off', 'true'],
      ['data-off', ' '],
    ] as const
  ).map(([name, v]) => ({
    name: `${name} ${JSON.stringify(v)}`,
    patch: holding({ a: el('div', { role: 'group', [name]: v }) }),
    reason: new RegExp(`value that is not allowed: ${name}`),
  })),
  // nor that a control which works is off: `aria-disabled` stands beside the role of a group, a toolbar or a tab list, and neither mark on a control
  ...[
    el('div', { 'aria-disabled': 'true' }),
    el('div', { role: 'tabpanel', 'aria-disabled': 'true' }),
    ...['a', 'button', 'input', 'select', 'textarea'].flatMap(tag => [
      el(tag, { 'data-off': '' }),
      el(tag, { 'aria-disabled': 'true' }),
      el(tag, { role: 'group', 'aria-disabled': 'true' }),
    ]),
  ].map(a => ({
    name: `${a.tag} ${JSON.stringify(a.attrs)}`,
    patch: holding({ a }),
    reason: /attribute that is not allowed: (data-off|aria-disabled)/,
  })),
  {
    name: 'method get',
    patch: holding({ a: el('form', { method: 'get' }) }),
    reason: /value that is not allowed: method/,
  },
  {
    name: '__proto__ as an attribute name',
    patch: holding({
      a: { tag: 'a', attrs: JSON.parse('{"__proto__":"x"}'), content: [] },
    }),
    reason: /attribute that is not allowed: __proto__/,
  },
  {
    name: '__proto__ as an id reference',
    patch: holding({ '': el('div', {}, [{ id: '__proto__' }]) }),
    reason: /missing the entry "__proto__"/,
  },
  ...(
    [
      ['href', 'javascript:alert(1)'],
      ['href', ' javascript:x'],
      ['href', 'java\tscript:x'],
      ['href', '//evil.test/'],
      ['href', '\\\\evil.test'],
      ['href', 'data:text/html,x'],
      ['href', 'vbscript:x'],
      ['src', 'data:image/png;base64,AA'],
      ['poster', 'blob:x'],
    ] as const
  ).map(([name, v]) => ({
    name: `${name} ${JSON.stringify(v)}`,
    patch: withAttr(name, v),
    reason: new RegExp(`address that is not allowed: ${name}`),
  })),
  ...(
    [
      ['null', null],
      ['{}', {}],
      ['from -1', holding({}, { from: -1 })],
      ['from after v', holding({}, { from: 2, v: 1 })],
      ['v 1.5', holding({}, { v: 1.5 })],
      ['empty surface', holding({}, { surface: '' })],
      ['nodes an array', holding({}, { nodes: [] })],
      [
        'tag 1',
        holding({ a: el('p', {}, []), b: { tag: 1, attrs: {}, content: [] } }),
      ],
      ['attribute value 1', holding({ a: el('p', { id: 1 }) })],
      ['content {id: 3}', holding({ a: el('p', {}, [{ id: 3 }]) })],
      ['inline without attrs', holding({ a: el('p', {}, [{ tag: 'b' }]) })],
    ] as const
  ).map(([name, patch]) => ({
    name,
    patch,
    reason: /malformed/,
  })),
  {
    name: 'no root',
    patch: { surface: 's', from: 0, v: 1, nodes: { a: el('p') } },
    reason: /no root/,
  },
  {
    name: 'a missing id',
    patch: holding({}),
    reason: /missing/,
  },
  {
    name: 'one id under two parents',
    patch: holding({
      a: el('p', {}, [{ id: 'b' }]),
      c: el('p', {}, [{ id: 'b' }]),
      b: el('p'),
      '': el('div', {}, [{ id: 'a' }, { id: 'c' }]),
    }),
    reason: /twice/,
  },
  {
    name: 'a lists b and b lists a',
    patch: holding({
      a: el('p', {}, [{ id: 'b' }]),
      b: el('p', {}, [{ id: 'a' }]),
    }),
    reason: /circular/,
  },
  ...(
    [
      ['fonts style rule', 'body{display:none}'],
      ['fonts @import', '@import url(https://evil.test/x.css);'],
      [
        'fonts trailing rule',
        '@font-face{font-family:a;src:url(/a.woff2)}body{color:red}',
      ],
      [
        'fonts javascript url',
        '@font-face{font-family:a;src:url(javascript:alert(1))}',
      ],
      [
        'fonts data url',
        '@font-face{font-family:a;src:url(data:font/woff2;base64,AA)}',
      ],
      [
        'fonts escaped url',
        '@font-face{font-family:a;src:u\\72l(javascript:alert(1))}',
      ],
    ] as const
  ).map(([name, fonts]) => ({
    name,
    patch: holding({ a: el('p') }, { fonts }),
    reason: /font rule that is not allowed: fonts/,
  })),
]

/** The hand-written streams under `streams/`: one op per line, in the order a model would write them. */
export const STREAMS: readonly string[] = [
  'form',
  'list',
  'cards',
  'settings',
  'summary',
  'wizard',
]

/** What `streams/refused.jsonl` plants: [1-based line, code of the first problem]. The last line is accepted. */
export const REFUSED_EXPECTED: readonly [number, string][] = [
  [4, 'INVALID_OPERATION'],
  [5, 'POLICY_VIOLATION'],
  [6, 'INVALID_OPERATION'],
]

/** The non-blank lines of `streams/<name>.jsonl`. */
export function readStream(name: string): string[] {
  return readFileSync(
    new URL(`./streams/${name}.jsonl`, import.meta.url),
    'utf8',
  )
    .split('\n')
    .filter(l => l.trim())
}

/** A form held back by a required box that its state hides at first; `show` turns the state. */
export const heldForm = (labels?: object, box?: object): SiteDocument => ({
  ...surfaceDoc(
    n('fm', 'form', {
      state: [{ name: 'more', values: 'on-off', initial: 'on' }],
      action: { name: 'save', description: 'Save it' },
      children: [
        n('q', 'field', { props: { label: 'Name', key: 'q' } }),
        n('agree', 'field', {
          props: {
            name: 'message',
            label: 'I agree',
            key: 'agree',
            input: 'checkbox',
            required: true,
            ...box,
          },
          style: {
            when: [{ state: 'more', is: 'on', decl: { hidden: true } }],
          },
        }),
        n('show', 'button', {
          props: { label: 'Show' },
          on: [{ on: 'click', do: { toggle: 'more' } }],
        }),
        n('b', 'button', { props: { label: 'Send' } }),
      ],
    }),
  ),
  ...(labels && {
    languages: [{ code: 'ar', name: 'Arabic', dir: 'rtl', labels } as never],
  }),
})
