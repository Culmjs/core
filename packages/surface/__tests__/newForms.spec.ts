import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  KINDS,
  compileSurface,
  validateSite,
  type Node,
  type SurfaceProfile,
} from '@culmjs/core'
import type { HtmlNode } from '../../core/src/compile/html.ts'
import { PROPS } from '../../core/src/style/decl.ts'
import { defaultSiteStyles } from '../../core/src/style/index.ts'
import {
  PROFILE,
  n,
  surfaceDoc,
  surfaceRegistry,
} from '../../core/__tests__/surfaceKit.ts'
import { ATTRS, STATE_ATTR, TAGS } from '../src/mountHost.ts'

/** What beta.10 adds to the format of beta.9, by comparing `KINDS`, `PROPS` and the layers of the two. */
const LAYERS = [
  'md',
  'sm',
  'darkHover',
  'darkFocus',
  'focusWithin',
  'disabled',
  'atWidth',
  'has',
]
const DECLS = [
  'maxHeight',
  'backdrop',
  'anchor',
  'bgClip',
  'placeholder',
  'colorScheme',
  'fieldSizing',
  'resize',
  'appearance',
  'mark',
  'outline',
  'summary',
  'markerColor',
  'iconSize',
  'queryWidth',
  'scrollbar',
  'scrollPadding',
  'overscroll',
  'edgeFade',
  'animate',
]
/** The kinds that took a key beta.9 gave to others. */
const MOVED: Record<string, string[]> = {
  'table-row': ['transition'],
  field: ['gap', 'direction'],
}
const OLD = { style: 'tint' }
const TINT = { style: 'tint', alpha: 0.5 }
const MIX = { mix: [{ style: 'tint' }, { style: 'deep' }, 40] }
/** A value new in beta.10 and the value of beta.9 nearest to it, if one is: a surface that kept only what is old in it would draw that. */
type Value = { now: unknown; was?: unknown }
/** Each new colour where `at` puts it, beside the site colour it is made from. */
const colours = (at: (color: unknown) => unknown): Value[] =>
  [TINT, MIX].map(c => ({ now: at(c), was: at(OLD) }))
const lined = colours(color => ({ width: 1, color }))
const bare = colours(c => c)
const smooth = { what: 'all', ms: 200, ease: 'linear' }
/** The values a key of beta.9 now takes. */
const VALUES: Record<string, Value[]> = {
  maxWidth: [{ now: 'none' }, { now: { fillLess: 20 }, was: 'fill' }],
  bg: bare,
  color: bare,
  borderColor: bare,
  underlineColor: bare,
  border: lined,
  borderTop: lined,
  borderRight: lined,
  borderBottom: lined,
  borderLeft: lined,
  shadow: colours(color => ({ x: 0, y: 1, blur: 2, spread: 0, color })),
  gradient: colours(color => ({
    angle: 90,
    stops: [
      { color, at: 0 },
      { color: 'ink', at: 100 },
    ],
  })),
  input: [
    ...colours(bg => ({ bg })),
    { now: { width: 20 } },
    { now: { height: 20 } },
    { now: { size: 20 } },
  ],
  transition: ['sine', 'ease'].map(ease => ({
    now: { ...smooth, ease },
    was: smooth,
  })),
}
const only = (...now: unknown[]): Value[] => now.map(x => ({ now: x }))
const PROP_VALUES: Record<string, Record<string, Value[]>> = {
  free: { closedBy: only('any') },
  box: {
    closedBy: only('any'),
    link: only({ url: '/x' }),
    keys: only('arrows'),
    disabled: only(true),
  },
  grid: { disabled: only(true) },
  list: { keys: only('arrows') },
  text: { disabled: only(true), dir: only('rtl') },
  button: { current: only(true), disabled: only(true), type: only('button') },
  field: {
    disabled: only(true),
    checked: only(true),
    value: only('one', 5),
    rows: only(6),
    icon: only('chevron-down'),
    input: only('switch', 'range'),
  },
  details: {
    summaryIcon: [
      { now: { name: 'chevron-down' } },
      {
        now: { name: 'chevron-down', turn: true },
        was: { name: 'chevron-down' },
      },
    ],
  },
  shape: {
    fill: [...bare, { now: 'currentColor', was: 'ink' }],
    stroke: [
      ...colours(color => ({ color, width: 2 })),
      {
        now: { color: 'currentColor', width: 2 },
        was: { color: 'ink', width: 2 },
      },
    ],
  },
}
PROP_VALUES.row = PROP_VALUES.column = PROP_VALUES.box!

const words = (id: string) =>
  n(id, 'text', { props: { level: 'p', runs: [{ text: 'Words' }] } })
const options = [
  { value: 'one', label: 'One' },
  { value: 'two', label: 'Two' },
]
/** The settings a kind is tried with: a form that needs one of them is judged there. */
const CONTEXTS: Record<string, object[]> = {
  box: [{}, { layer: 'dialog' }, { layer: 'popover-auto' }],
  free: [{}, { layer: 'dialog' }, { layer: 'popover-auto' }],
  button: [{ label: 'Go' }, { label: 'Go', icon: 'star' }],
  icon: [{ name: 'star' }, { name: 'star', link: { url: '/x' }, label: 'A' }],
  details: [
    { summary: 'More', open: true, marker: 'plus' },
    { summary: 'More' },
  ],
  field: [
    ...['text', 'number', 'range', 'date', 'checkbox', 'switch'].map(input => ({
      name: 'name',
      label: 'Who',
      key: 'who',
      input,
    })),
    { name: 'message', label: 'Text', key: 'who' },
    {
      name: 'name',
      label: 'Who',
      key: 'who',
      input: 'select',
      options,
      icon: 'star',
    },
    { name: 'name', label: 'Who', key: 'who', input: 'select', options },
    { name: 'name', label: 'Who', key: 'who', input: 'radio', options },
  ],
  image: [{ assetId: 'pic', alt: 'A' }],
  video: [{ assetId: 'clip' }],
  shape: [{ geometry: { type: 'rect' } }],
  menu: [{ which: 'menu' }],
  text: [{ level: 'p', runs: [{ text: 'Words' }] }],
  embed: [{ provider: 'youtube', id: 'dQw4w9WgXcQ' }],
  island: [{ island: 'none' }],
}
CONTEXTS.row = CONTEXTS.column = CONTEXTS.box!

/** The style a setting cannot do without: a select with an icon takes off the browser's own arrow. */
const needs = (props: { input?: unknown; icon?: unknown }) =>
  props.input === 'select' && props.icon
    ? { base: { appearance: 'none' } }
    : undefined
const withNeeds = (props: object, style: object) => {
  const need = needs(props)
  return need
    ? {
        ...style,
        base: { ...need.base, ...('base' in style && (style.base as object)) },
      }
    : style
}

const HOLDS = ['box', 'row', 'column', 'grid', 'details', 'table-cell']
const inner = (kind: string): Node[] | undefined =>
  HOLDS.includes(kind)
    ? [words('in')]
    : kind === 'list'
      ? [n('li', 'box', { children: [words('in')] })]
      : kind === 'form'
        ? [n('fi', 'field', { props: { name: 'name', label: 'Who' } })]
        : kind === 'table'
          ? [n('tr', 'table-row', { children: [n('td', 'table-cell')] })]
          : kind === 'table-row'
            ? [n('td', 'table-cell', { children: [words('in')] })]
            : kind === 'free'
              ? []
              : undefined
/** A surface that holds one block of a kind, in the parent it needs, beside a text and in a container whose width it may ask about. */
const docOf = (kind: string, props: object, style?: object, more = {}) => {
  const children = inner(kind)
  const x = n('x', kind, {
    props,
    ...(style ? { style } : {}),
    ...(children ? { children } : {}),
    ...more,
  })
  const up =
    kind === 'field' || kind === 'button'
      ? n('up', 'form', {
          // a form with an action, which is where a surface writes a submit button
          action: { name: 'send', description: 'Sends it' },
          children: [
            words('by'),
            x,
            n('ok', 'button', { props: { label: 'OK' } }),
          ],
        })
      : kind === 'table-row'
        ? n('up', 'table', {
            children: [
              n('before', 'table-row', { children: [n('td0', 'table-cell')] }),
              x,
            ],
          })
        : kind === 'table-cell'
          ? n('up', 'table', {
              children: [
                n('tr', 'table-row', { children: [n('by', 'table-cell'), x] }),
              ],
            })
          : n('up', 'box', { children: [words('by'), x] })
  const doc = surfaceDoc(
    n('q', 'column', {
      state: [{ name: 's', values: ['a', 'b'], initial: 'a' }],
      style: { base: { queryWidth: true } },
      children: [up],
    }),
  )
  doc.styles = {
    ...defaultSiteStyles(doc.look),
    colors: [
      { id: 'tint', name: 'Tint', value: '#336699' },
      { id: 'deep', name: 'Deep', value: '#112233' },
    ],
  }
  return doc
}
const reg = surfaceRegistry()
const profile = (layout: SurfaceProfile['layout']): SurfaceProfile => ({
  ...PROFILE,
  layout,
  kinds: Object.keys(KINDS).filter(k => k !== 'instance'),
})
const links = { page: () => undefined, file: (id: string) => `/files/${id}` }
const drawn = (
  doc: ReturnType<typeof docOf>,
  layout: SurfaceProfile['layout'],
) => {
  const r = compileSurface(doc, {
    registry: reg,
    profile: profile(layout),
    links: links as never,
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r
}
/** What the host page's mount would refuse in a tree: a tag or an attribute it does not know. */
const unknown = (e: HtmlNode): string[] => [
  ...(TAGS.has(e.tag.toLowerCase()) ? [] : [`<${e.tag}>`]),
  ...Object.entries(e.attrs ?? {}).flatMap(([k, v]) =>
    v === undefined ||
    v === false ||
    ATTRS.has(k) ||
    ATTRS.has(k.toLowerCase()) ||
    STATE_ATTR.test(k)
      ? []
      : [k],
  ),
  ...(e.children ?? []).flatMap(c => (typeof c === 'string' ? [] : unknown(c))),
]

type Answer = 'taken' | 'refused' | 'no form of a site'
/** One block in one setting: its props, its style and what else the node holds. */
type Form = { props: object; style?: object; more?: object }
const plain = new Map<string, string>()
const text = (r: ReturnType<typeof drawn>) =>
  JSON.stringify([r.tree, r.css, r.fonts])
/** The forms accepted that leave nothing on the surface. */
let lost: string[] = []
/** What a surface says to one form: it is drawn (the tree or the sheet is another than for each form in `was`), or refused by a rule of surfaces, or the format itself has no such form. Anything else is a form accepted and lost. */
const ask = (
  what: string,
  kind: string,
  now: Form,
  was: Form[],
  layout: SurfaceProfile['layout'],
): Answer => {
  const doc = docOf(kind, now.props, now.style, now.more)
  const problems = validateSite(doc, reg, profile(layout))
  if (problems.length)
    return problems.some(p => p.rule?.startsWith('surface.'))
      ? 'refused'
      : 'no form of a site'
  const r = drawn(doc, layout)
  for (const w of was) {
    const key = `${kind}|${layout}|${JSON.stringify(w)}`
    if (!plain.has(key))
      plain.set(key, text(drawn(docOf(kind, w.props, w.style, w.more), layout)))
    if (text(r) === plain.get(key)) lost.push(what)
  }
  for (const x of unknown(r.tree)) lost.push(`${what}: the mount refuses ${x}`)
  return 'taken'
}
const inLayer = (kind: string, layer: string, decl: object) =>
  layer === 'atWidth'
    ? { atWidth: [{ min: 300, decl }] }
    : layer === 'has'
      ? {
          has: [{ before: kind.startsWith('table-') ? kind : 'text', decl }],
        }
      : layer === 'when'
        ? { when: [{ state: 's', is: 'b', decl }] }
        : { [layer]: decl }
// the layout each width layer is drawn at
const layoutOf = (layer: string) =>
  ['md', 'sm', 'phone'].includes(layer)
    ? 'phone'
    : layer === 'tablet'
      ? 'tablet'
      : 'desktop'
const contexts = (kind: string) => CONTEXTS[kind] ?? [{}]
const kinds = Object.entries(KINDS).filter(([k]) => k !== 'instance')
/** Every form of a list has an answer in some setting of its kind. */
const judged = (seen: Map<string, Set<Answer>>) =>
  [...seen]
    .filter(([, a]) => !a.has('taken') && !a.has('refused'))
    .map(([k]) => k)
const note = (m: Map<string, Set<Answer>>, k: string, a: Answer) =>
  m.set(k, (m.get(k) ?? new Set()).add(a))

test('every setting beta.10 adds is drawn on a surface or refused by a surface rule', () => {
  lost = []
  const seen = new Map<string, Set<Answer>>()
  for (const [kind, props] of Object.entries(PROP_VALUES))
    for (const [prop, values] of Object.entries(props))
      for (const value of values)
        for (const c of contexts(kind)) {
          const what = `${kind}.${prop} = ${JSON.stringify(value.now)}`
          const without = Object.fromEntries(
            Object.entries(c).filter(([k]) => k !== prop),
          )
          const props = { ...without, [prop]: value.now }
          // on both sides, so that only the setting makes a difference
          const style = needs(props)
          note(
            seen,
            what,
            ask(
              what,
              kind,
              { props, style },
              [
                { props: without, style },
                ...('was' in value
                  ? [{ props: { ...without, [prop]: value.was }, style }]
                  : []),
              ],
              'desktop',
            ),
          )
        }
  assert.deepEqual(lost, [])
  assert.deepEqual(judged(seen), [])
})

test('the icon of a select is in the tree of a surface, not only its rules in the sheet', () => {
  const select = CONTEXTS.field![7]!
  assert.match(
    JSON.stringify(
      drawn(docOf('field', select, needs(select)), 'desktop').tree,
    ),
    /"kind":"icon"|"tag":"svg"/,
  )
})

test('a submit button where a surface has nothing to submit is refused, in a component too; in a form with an action it is the button that presses it', () => {
  const submit = n('x', 'button', { props: { label: 'Go', type: 'submit' } })
  const who = n('who', 'field', {
    props: { name: 'name', label: 'Who', key: 'who' },
  })
  const form = (more: object, ...children: Node[]) =>
    n('fm', 'form', { children: [who, ...children], ...more })
  const action = { name: 'send', description: 'Sends it' }
  const rules = (doc: ReturnType<typeof surfaceDoc>, pieces?: string[]) =>
    validateSite(doc, reg, { ...profile('desktop'), pieces }).map(p => [
      p.rule,
      p.nodeId,
    ])
  assert.deepEqual(rules(surfaceDoc(form({}, submit))), [
    ['surface.submit', 'x'],
  ])
  assert.deepEqual(rules(surfaceDoc(form({ action }, submit))), [])
  const { tree } = drawn(surfaceDoc(form({ action }, submit)), 'desktop')
  assert.match(JSON.stringify(tree), /"type":"submit"/)
  // a piece cannot see the form its use sits in: each use is judged
  const used = (more: object) => {
    const doc = surfaceDoc(
      form(
        more,
        n('u', 'instance', { component: 'go' } as never),
        n('ok', 'button', { props: { label: 'OK' } }),
      ),
    )
    doc.components = [
      {
        id: 'go',
        name: 'Go',
        root: n('root', 'box', { children: [submit] }),
        props: [],
        variants: [],
      },
    ]
    return rules(doc, ['go'])
  }
  assert.deepEqual(used({ action }), [])
  assert.deepEqual(used({}), [['surface.submit', 'u.x']])
})

test('every decl beta.10 adds, in every layer, is drawn on a surface or refused by a surface rule', () => {
  lost = []
  const seen = new Map<string, Set<Answer>>()
  const layers = ['base', 'hover', 'dark', 'tablet', 'phone', 'when', ...LAYERS]
  for (const [kind, spec] of kinds)
    for (const decl of [
      ...DECLS,
      ...(MOVED[kind] ?? []),
      ...Object.keys(VALUES),
    ])
      if (spec.styles.includes(decl as never))
        for (const value of VALUES[decl] ??
          only((PROPS as Record<string, { example: unknown }>)[decl]!.example))
          for (const layer of layers)
            for (const c of contexts(kind)) {
              // a switch always has it and a select with an icon needs it: it is drawn, and there is no block without it to compare
              if (
                layer === 'base' &&
                decl === 'appearance' &&
                ((c as { input?: string }).input === 'switch' || needs(c))
              ) {
                assert.match(
                  drawn(docOf(kind, c, needs(c)), 'desktop').css,
                  /[{;]appearance:none/,
                )
                continue
              }
              const what = `${kind} ${layer}.${decl} = ${JSON.stringify(value.now)} with ${JSON.stringify(c)}`
              note(
                seen,
                decl,
                ask(
                  what,
                  kind,
                  {
                    props: c,
                    style: withNeeds(
                      c,
                      inLayer(kind, layer, { [decl]: value.now }),
                    ),
                  },
                  [
                    { props: c, style: needs(c) },
                    ...('was' in value
                      ? [
                          {
                            props: c,
                            style: withNeeds(
                              c,
                              inLayer(kind, layer, { [decl]: value.was }),
                            ),
                          },
                        ]
                      : []),
                  ],
                  layoutOf(layer),
                ),
              )
            }
  assert.deepEqual(lost, [])
  assert.deepEqual(judged(seen), [])
})

test('every layer beta.10 adds draws each decl it takes on a surface, or a surface rule refuses it', () => {
  lost = []
  const seen = new Map<string, Set<Answer>>()
  for (const [kind, spec] of kinds)
    for (const decl of spec.styles)
      for (const layer of LAYERS)
        for (const c of contexts(kind)) {
          const { example } = (PROPS as Record<string, { example: unknown }>)[
            decl
          ]!
          note(
            seen,
            layer,
            ask(
              `${kind} ${layer}.${decl} with ${JSON.stringify(c)}`,
              kind,
              {
                props: c,
                style: withNeeds(c, inLayer(kind, layer, { [decl]: example })),
              },
              [{ props: c, style: needs(c) }],
              layoutOf(layer),
            ),
          )
        }
  assert.deepEqual(lost, [])
  assert.deepEqual(judged(seen), [])
})

/** The new forms that need more than one key to mean something, each beside the same block without what is new. */
const PAIRS: [string, string, Form, Form, SurfaceProfile['layout']?][] = [
  ...(['desktop', 'tablet', 'phone'] as const).map(
    layout =>
      [
        `placement.from in ${layout}`,
        'box',
        {
          props: {},
          more: {
            placement:
              layout === 'desktop'
                ? { mode: 'front', x: 4, y: 4, from: 'end' }
                : { mode: 'front', x: 4, y: 4, [layout]: { from: 'end' } },
          },
        },
        { props: {}, more: { placement: { mode: 'front', x: 4, y: 4 } } },
        layout,
      ] as [string, string, Form, Form, SurfaceProfile['layout']],
  ),
  [
    'a group of options',
    'field',
    {
      props: {
        ...CONTEXTS.field![7],
        options: options.map(o => ({ ...o, group: 'All' })),
      },
      style: needs(CONTEXTS.field![7]!),
    },
    { props: CONTEXTS.field![7]!, style: needs(CONTEXTS.field![7]!) },
  ],
  ...['focus', 'darkFocus'].flatMap(layer =>
    [
      ['details', CONTEXTS.details![0]!],
      ['row', { link: { url: '/x' } }],
      ['column', { link: { url: '/x' } }],
      ['box', { link: { url: '/x' } }],
    ].map(
      ([kind, props]) =>
        [
          `${layer} of a ${kind}`,
          kind,
          {
            props,
            style: { [layer]: { outline: { color: 'ink', width: 3 } } },
          },
          { props },
        ] as [string, string, Form, Form],
    ),
  ),
  // a key of a summary also takes away a rule of the summary's own, so each value is held against another as well as against none
  ...Object.entries({
    padding: [8, 12],
    radius: [6, 9],
    bg: ['brand', 'ink'],
    color: ['brand', 'ink'],
    underline: [true, false],
    shadow: ['soft', 'strong'],
    gap: [12, 20],
    transition: [
      { what: 'colour', ms: 200, ease: 'ease' },
      { what: 'colour', ms: 200, ease: 'linear' },
    ],
  }).flatMap(([k, [now, other]]) =>
    ['base', 'hover', 'focus', 'phone'].flatMap(layer => {
      const at = (v: unknown) => ({
        props: CONTEXTS.details![0]!,
        style: { [layer]: { summary: { [k]: v } } },
      })
      return [{ props: CONTEXTS.details![0]! }, at(other)].map(
        was =>
          [
            `${layer}.summary.${k}`,
            'details',
            at(now),
            was,
            layoutOf(layer),
          ] as [string, string, Form, Form, SurfaceProfile['layout']],
      )
    }),
  ),
  ...bare.map(
    ({ now, was }) =>
      [
        `a run of ${JSON.stringify(now)}`,
        'text',
        {
          props: {
            level: 'p',
            runs: [{ text: 'Words', style: { color: now } }],
          },
        },
        {
          props: {
            level: 'p',
            runs: [{ text: 'Words', style: { color: was } }],
          },
        },
      ] as [string, string, Form, Form],
  ),
  ...['details', 'box'].map(kind => {
    const at = (opening?: true) => ({
      props: kind === 'details' ? CONTEXTS.details![0]! : {},
      style: {
        base: {
          transition: { ...smooth, ...(opening && { opening }) },
          ...(kind === 'box' && { hidden: true, opacity: 0 }),
        },
        ...(kind === 'box' && {
          when: [{ state: 's', is: 'b', decl: { hidden: false, opacity: 1 } }],
        }),
      },
    })
    return [`opening of a ${kind}`, kind, at(true), at()] as [
      string,
      string,
      Form,
      Form,
    ]
  }),
]

test('every new form of several keys is drawn on a surface beyond its beta.9 form, or refused by a surface rule', () => {
  lost = []
  const answers = PAIRS.map(([what, kind, now, was, layout = 'desktop']) => [
    what,
    ask(what, kind, now, [was], layout),
  ])
  assert.deepEqual(lost, [])
  assert.deepEqual(
    answers.filter(([, a]) => a === 'no form of a site'),
    [],
  )
})

test('a container with no width fills its parent on a surface too', () => {
  const css = (base: object) =>
    drawn(docOf('box', {}, { base: { queryWidth: true, ...base } }), 'desktop')
      .css
  // the column around the block is a container as well
  const fills = (s: string) => s.split('width:stretch').length - 1
  assert.equal(fills(css({})) > fills(css({ width: 'fill' })), true)
})

test('what needs the rows script is refused on a surface, and a fixed order of a table is drawn', () => {
  const list = n('ls', 'list', {
    repeat: { source: 'tasks' },
    children: [n('row', 'box')],
  })
  const rules = (...nodes: Node[]) =>
    validateSite(surfaceDoc(...nodes, list), reg, profile('desktop')).map(p => [
      p.rule,
      p.path,
    ])
  const field = (d: object) =>
    n('f', 'field', {
      props: { name: 'f', label: 'F', input: 'search', key: 'f' },
      on: [{ on: 'change', do: d as never }],
    })
  const press = n('b', 'button', {
    props: { label: 'B' },
    on: [{ on: 'click', do: { sort: 'ls', field: 'title' } }],
  })
  const count = n('n', 'text', {
    props: {
      level: 'p',
      runs: [{ text: '', bind: { from: 'list', list: 'ls', field: 'shown' } }],
    },
  })
  const has = (rule: string, path: string, node: Node) =>
    assert.ok(
      rules(node).some(([r, at]) => r === rule && at?.startsWith(path)),
      JSON.stringify([rule, rules(node)]),
    )
  has('surface.trigger', 'on', press)
  has('surface.trigger', 'on', field({ filter: 'ls' }))
  has('surface.backend', 'props.runs', count)
  const table = (sorted: unknown) =>
    surfaceDoc(
      n('t', 'table', {
        props: { header: true },
        children: [
          n('r', 'table-row', {
            children: [n('c', 'table-cell', { props: { sorted } as never })],
          }),
        ],
      }),
    )
  assert.match(
    JSON.stringify(drawn(table('desc'), 'desktop').tree),
    /"aria-sort":"descending"/,
  )
  assert.deepEqual(
    validateSite(table({ value: 'v', asc: 'x' }), reg, profile('desktop')).map(
      p => p.path,
    ),
    ['props.sorted'],
  )
})

test('a surface whose row or address holds half a character is drawn', () => {
  const doc = surfaceDoc(
    n('ls', 'list', {
      repeat: { source: 'tasks' },
      children: [
        n('row', 'box', {
          children: [
            n('b', 'button', {
              props: { label: 'x' },
              bind: { label: { from: 'item', field: 'title' } },
              on: [
                {
                  on: 'click',
                  do: { goTo: { url: 'https://a.example/\ud800' } },
                },
              ],
            }),
          ],
        }),
      ],
    }),
  )
  const r = compileSurface(doc, {
    registry: reg,
    profile: profile('desktop'),
    links: links as never,
    data: { rows: { tasks: [{ id: 'a\ud800', title: 'b\udc00' }] } } as never,
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  assert.match(
    JSON.stringify(r.tree),
    /goTo:https%3A%2F%2Fa\.example%2F%EF%BF%BD/,
  )
  assert.deepEqual(unknown(r.tree), [])
})
