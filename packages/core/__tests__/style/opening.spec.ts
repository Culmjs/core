import '../asWritten.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { type Look, type Node, type Problem } from '../../src/document/index.ts'
import { KINDS } from '../../src/document/kinds.ts'
import { openingPlan } from '../../src/style/openingPlan.ts'
import { plan } from '../../src/ops/index.ts'
import { API_VERSION, createRegistry } from '../../src/registry/index.ts'
import { compilePage, compileSurface } from '../../src/compile/index.ts'
import { compileStyles } from '../compileStyles.ts'
import { checkStyle, hint, PROPS } from '../../src/style/decl.ts'
import { DECL_SCHEMAS } from '../../src/style/index.ts'
import { validateSite } from '../../src/validate/index.ts'
import {
  found,
  n,
  PROFILE,
  surfaceDoc,
  surfaceRegistry,
} from '../surfaceKit.ts'
import { node, ownBlocks, sampleRegistry, siteWith, text } from '../kit.ts'
import {
  comp,
  fs,
  put,
  reg,
  txt,
  using,
  withComps,
} from '../validate/helpers.ts'

const look = {
  id: 'l',
  name: 'L',
  family: 'Minimal',
  brand: '#2244aa',
  ink: '#111111',
  bg: '#ffffff',
  headingFont: 'cat:source-serif-4',
  bodyFont: 'cat:inter',
  corners: 6,
  dark: 'auto',
} as Look
const sheet = (...children: Node[]) =>
  compileStyles(
    { id: 'root', kind: 'free', name: 'P', slot: {}, children } as Node,
    {
      look,
      mode: 'live',
      style: { fileUrl: () => undefined, fontFamily: () => 'x' },
    },
  )
const rules = (...children: Node[]) => ownBlocks(sheet(...children).rules)
const MS = (what: string, extra = {}) =>
  ({ what, ms: 200, ease: 'smooth', ...extra }) as never
const SMOOTH = 'cubic-bezier(0.4,0,0.2,1)'
const TIMING = `transition-duration:200ms;transition-timing-function:${SMOOTH};transition-delay:0ms`
const REDUCE =
  '@media (prefers-reduced-motion: reduce){:where(.s-site) *{transition:none!important}}'
/** What a dialog with opening writes for the dim behind it (the fade of its ::backdrop, which backdrop.spec.ts pins in full), right after the hold of its own transition. */
const FADE =
  `@media (prefers-reduced-motion:no-preference){.c1::backdrop{opacity:0;transition-property:opacity;transition-duration:inherit;transition-timing-function:inherit;transition-delay:inherit}` +
  '@supports (overlay:auto){.c1::backdrop{transition-property:opacity,display,overlay;transition-behavior:allow-discrete}}' +
  '.c1[open]::backdrop{opacity:1}@starting-style{.c1[open]::backdrop{opacity:0}}}'

/** The example of the design note: a dialog that fades and zooms in. */
const dialog = (opening: boolean, over: object = {}): Node =>
  n('d', 'box', {
    props: { layer: 'dialog' },
    style: {
      base: {
        opacity: 0,
        scale: 0.95,
        transition: MS('all', opening ? { opening: true } : {}),
      },
      open: { opacity: 1, scale: 1 },
      ...over,
    },
  })
const details = (opening: boolean, props: object = {}): Node =>
  n('d', 'details', {
    props: { summary: 'Q', ...props },
    style: {
      base: { transition: MS('all', opening ? { opening: true } : {}) },
    },
  })
const shown = (opening: boolean, more: object = {}): Node =>
  n('d', 'column', {
    ...more,
    style: {
      base: {
        hidden: true,
        opacity: 0,
        transition: MS('opacity', opening ? { opening: true } : {}),
      },
      when: [{ state: 'e', is: 'on', decl: { hidden: false, opacity: 1 } }],
    },
  })

test('opening is one optional key of a transition: true, and nothing else', () => {
  const check = (v: unknown) =>
    checkStyle('box', { base: { transition: v } }).problems
  assert.deepEqual(check(MS('all', { opening: true })), [])
  assert.deepEqual(check(MS('all')), [])
  assert.deepEqual(
    checkStyle('box', { base: { transition: MS('all', { opening: true }) } })
      .style?.base?.transition,
    MS('all', { opening: true }),
  )
  const forms =
    '{"what":"colour"|"paint"|"transform"|"opacity"|"size"|"all","ms":0 to 2000,"ease":"smooth"|"out"|"in-out"|"spring"|"linear"|"sine"|"ease","delay"?:0 to 2000,"opening"?:true}'
  assert.equal(PROPS.transition.forms, forms)
  for (const bad of [false, 1, 'yes', null, {}, [true]])
    assert.match(
      check(MS('all', { opening: bad })).join('|'),
      /^style\.base\.transition\.opening has a value that is not allowed; it takes true$/,
      JSON.stringify(bad),
    )
  assert.ok(hint('transition').includes('"opening"?:true'))
  // the decl's own css is unchanged: a transition with opening writes the text it wrote before
  assert.equal(
    PROPS.transition.css(MS('all', { opening: true }) as never),
    `transition-property:all;${TIMING}`,
  )
})

test('the authoring schema lists opening as an optional true', () => {
  const s = DECL_SCHEMAS.transition as {
    properties: Record<string, unknown>
    required: string[]
  }
  assert.deepEqual(s.properties.opening, { const: true })
  assert.ok(!s.required.includes('opening'))
})

// a dialog needs a name: a heading inside it
const heading = n('hd', 'text', {
  props: { level: 'h2', runs: [{ text: 'Title' }] },
})
const at = (kind: string, props: object, style: unknown, more = {}) =>
  validateSite(
    put({
      id: 'x',
      kind,
      name: 'x',
      slot: fs(),
      props,
      style,
      ...((props as { layer?: string }).layer === 'dialog'
        ? { children: [heading] }
        : {}),
      ...more,
    }),
    reg,
  ).map(p => [p.nodeId, p.path, p.message])

const NOTHING =
  'Its transition opening has nothing to play: the open look changes no value the base layer sets. Give base the closed value of what the open look changes, or remove opening.'
const ONLY =
  'Its transition opening plays only on a layer, a details or a block a state shows and hides: remove opening, or give the block one of them.'
const HIDES =
  'Its transition opening plays on a block that the base layer hides and a state shows; this block is shown in base and a state hides it. Hide it in base and show it with the state, which can start on, or remove opening.'
const STATE = [{ name: 'e', values: 'on-off' as const, initial: 'off' }]

test('opening is accepted on a layer, a details and a block a state shows and hides, where there is a value to play', () => {
  const t = { transition: MS('all', { opening: true }) }
  assert.deepEqual(
    at(
      'box',
      { layer: 'dialog' },
      { base: { opacity: 0, ...t }, open: { opacity: 1 } },
    ),
    [],
  )
  assert.deepEqual(
    at(
      'box',
      { layer: 'popover-auto' },
      { base: { opacity: 0, ...t }, open: { opacity: 1 } },
    ),
    [],
  )
  assert.deepEqual(at('details', { summary: 'Q' }, { base: t }), [])
  assert.deepEqual(
    at(
      'column',
      {},
      {
        base: { hidden: true, opacity: 0, ...t },
        when: [{ state: 'e', is: 'on', decl: { hidden: false, opacity: 1 } }],
      },
      { state: STATE, children: [] },
    ),
    [],
  )
  // a part of a transform counts when base sets any part of it
  assert.deepEqual(
    at(
      'box',
      { layer: 'dialog' },
      { base: { rotate: 4, ...t }, open: { scale: 1 } },
    ),
    [],
  )
})

test('opening that has nothing to play is refused at style.base.transition with its own sentence; a details is exempt', () => {
  const t = { transition: MS('all', { opening: true }) }
  const only = (rows: unknown[][]) =>
    rows.filter(x => x[1] === 'style.base.transition')
  // the open look sets no key that base sets
  assert.deepEqual(
    only(at('box', { layer: 'dialog' }, { base: t, open: { opacity: 1 } })),
    [['x', 'style.base.transition', NOTHING]],
  )
  // no open look at all
  assert.deepEqual(
    only(at('box', { layer: 'dialog' }, { base: { opacity: 0, ...t } })),
    [['x', 'style.base.transition', NOTHING]],
  )
  // a layer that only hides: hidden, z and transition are never restated
  assert.deepEqual(
    only(
      at(
        'column',
        {},
        {
          base: { hidden: true, ...t },
          when: [{ state: 'e', is: 'on', decl: { hidden: true } }],
        },
        { state: STATE, children: [] },
      ),
    ),
    [['x', 'style.base.transition', NOTHING]],
  )
  assert.deepEqual(
    only(
      at(
        'column',
        {},
        {
          base: { hidden: true, z: 1, ...t },
          when: [
            {
              state: 'e',
              is: 'on',
              decl: { hidden: false, z: 2, transition: MS('all') },
            },
          ],
        },
        { state: STATE, children: [] },
      ),
    ),
    [['x', 'style.base.transition', NOTHING]],
  )
  // a details always slides its content
  assert.deepEqual(at('details', { summary: 'Q' }, { base: t }), [])
})

test("opening on a block that has none of the three is refused at style.base.transition, with the note's sentence", () => {
  const style = { base: { transition: MS('all', { opening: true }) } }
  for (const kind of ['box', 'text', 'column', 'button', 'image'])
    assert.deepEqual(
      at(
        kind,
        kind === 'text'
          ? { level: 'p', runs: [{ text: 'a' }] }
          : kind === 'button'
            ? { label: 'Go' }
            : {},
        style,
      ).filter(x => x[1] !== undefined && String(x[1]).startsWith('style')),
      [
        [
          'x',
          'style.base.transition',
          'Its transition opening plays only on a layer, a details or a block a state shows and hides: remove opening, or give the block one of them.',
        ],
      ],
      kind,
    )
  // a when layer that sets no `hidden` is not a state that shows and hides
  assert.equal(
    at(
      'column',
      {},
      {
        ...style,
        when: [{ state: 'e', is: 'on', decl: { opacity: 1 } }],
      },
      { state: STATE },
    ).filter(x => x[1] === 'style.base.transition').length,
    1,
  )
})

test('opening in any layer but base is refused at that layer, and darkHover and darkFocus keep their own refusal', () => {
  const t = { transition: MS('all', { opening: true }) }
  const SAY =
    'Its transition opening applies on the base layer only: move it to base.'
  for (const layer of [
    'hover',
    'focus',
    'open',
    'dark',
    'tablet',
    'md',
    'sm',
    'phone',
  ] as const)
    assert.deepEqual(
      at('details', { summary: 'Q' }, { base: {}, [layer]: t }).filter(x =>
        String(x[1]).startsWith('style'),
      ),
      [['x', `style.${layer}.transition`, SAY]],
      layer,
    )
  // a when layer is a layer too
  assert.deepEqual(
    at(
      'box',
      { layer: 'dialog' },
      {
        base: {},
        when: [{ state: 'e', is: 'on', decl: { hidden: false, ...t } }],
      },
      { state: STATE },
    ).filter(x => String(x[1]).startsWith('style')),
    [['x', 'style.when[0].decl.transition', SAY]],
  )
  // a transition without opening is still allowed in each of them
  assert.deepEqual(
    at('box', { layer: 'dialog' }, { hover: { transition: MS('all') } }),
    [],
  )
  // the two dark layers of a state take paint only: the refusal is their own
  for (const layer of ['darkHover', 'darkFocus'])
    assert.deepEqual(
      checkStyle('button', { [layer]: t }).problems,
      [
        `style.${layer}.transition is not allowed: a dark layer of a state changes paint only; set it in ${layer === 'darkHover' ? 'style.hover' : 'style.focus'}, which applies in dark too`,
      ],
      layer,
    )
})

test('the disabled layer is no opening look: a field restates what its state shows and never what disabled sets, and a transition in it is refused by the layer', () => {
  const style = (more: object = {}) => ({
    base: {
      hidden: true,
      opacity: 0,
      transition: MS('opacity', { opening: true }),
    },
    when: [{ state: 'e', is: 'on', decl: { hidden: false, opacity: 1 } }],
    ...more,
  })
  const plan = (st: object) =>
    openingPlan('field', {}, st as never, KINDS.field.styles)
  assert.deepEqual(
    plan(style({ disabled: { opacity: 0.5, bg: 'ink' } })),
    plan(style()),
  )
  const p = plan(style({ disabled: { opacity: 0.5 } }))
  assert.equal(p.plays, true)
  assert.deepEqual(p.plays && p.looks.map(l => l.keys), [['opacity']])
  const css = sheet(
    n('f', 'field', {
      props: { name: 'name', label: 'F' },
      style: style({ disabled: { opacity: 0.5 } }),
      state: STATE,
    }),
  ).css
  // the starting rule holds the base's closed value; disabled's opacity is written once, in its own rule after the states
  assert.ok(/@starting-style\{[^{]*\{opacity:0\}\}/.test(css), css)
  assert.equal(css.match(/opacity:0\.5/g)?.length, 1, css)
  assert.ok(css.includes(':where(:has(:disabled)){opacity:0.5}'), css)
  // a transition (with opening or without) belongs to base, and disabled's own sentence says so
  for (const t of [MS('all', { opening: true }), MS('all')])
    assert.deepEqual(
      checkStyle('field', { base: {}, disabled: { transition: t } }).problems,
      [
        'style.disabled.transition is not allowed: the disabled layer changes paint and opacity only; set transition in style.base',
      ],
    )
})

test("a dialog: the starting rule restates the base of the open layer's keys, and a layer closes only where overlay is known", () => {
  assert.equal(
    rules(dialog(true)),
    '.c0{display:grid;grid-auto-rows:minmax(24px,auto);position:relative;isolation:isolate}.c0{grid-template-columns:repeat(24,minmax(0,1fr))}' +
      `.c1{opacity:0;transform:scale(0.95);transition-property:all;${TIMING}}` +
      '@supports (overlay:auto){.c1{transition-property:all,display,overlay;transition-behavior:allow-discrete}}' +
      FADE +
      '.c1:where([open], :popover-open){opacity:1;transform:scale(1)}' +
      '@starting-style{.c1:where([open], :popover-open){opacity:0;transform:scale(0.95)}}' +
      REDUCE,
  )
  // a popover the same
  assert.ok(
    rules({
      ...dialog(true),
      props: { layer: 'popover-auto' },
    }).includes('@starting-style{.c1:where([open], :popover-open){'),
  )
})

test('a key the open layer sets and base does not is not restated; keys of both are, and transition never is', () => {
  const r = rules(
    n('d', 'box', {
      props: { layer: 'dialog' },
      style: {
        base: { opacity: 0, transition: MS('opacity', { opening: true }) },
        open: {
          opacity: 1,
          bg: 'brand',
          transition: MS('opacity', { ms: 50 }),
        },
      },
    }),
  )
  assert.ok(
    r.includes('@starting-style{.c1:where([open], :popover-open){opacity:0}}'),
    r,
  )
  // no key of the open layer has a base value: nothing to play, so nothing is held (and the save check refuses it, see below)
  const none = rules(
    n('d', 'box', {
      props: { layer: 'dialog' },
      style: {
        base: { transition: MS('opacity', { opening: true }) },
        open: { opacity: 1 },
      },
    }),
  )
  assert.ok(!/starting-style|allow-discrete/.test(none), none)
})

/** What a details writes for a browser with no `interpolate-size`, for `transition: all 200ms smooth`. */
const ROW = `@media (prefers-reduced-motion:no-preference){@supports selector(::details-content) and (not (interpolate-size:allow-keywords)){.c1{--s-do:0;transition-property:all,--s-do;transition-duration:200ms,0s;transition-delay:0ms,200ms;transition-behavior:normal,allow-discrete}.c1:where([open]){--s-do:1;transition-delay:0ms,0s}.c1::details-content{display:grid;grid-template:0fr/100%;align-items:start;overflow:clip;transition:grid-template-rows 200ms ${SMOOTH} 0ms}@container style(--s-do:1){.c1::details-content{content-visibility:visible}}.c1[open]::details-content{grid-template-rows:1fr;overflow:visible;transition:grid-template-rows 200ms ${SMOOTH} 0ms,overflow 0s allow-discrete 200ms}.c1>div{min-height:0}.c1:has(:target)::details-content{transition:none}}}`

test('a details slides its content, before the fold rules, and only where the browser can and the visitor has not asked for less motion', () => {
  const both2 = `height 200ms ${SMOOTH} 0ms,content-visibility 200ms allow-discrete 0ms`
  const slide = `@media (prefers-reduced-motion:no-preference){@supports selector(::details-content) and (interpolate-size:allow-keywords){.c1{interpolate-size:allow-keywords}.c1::details-content{display:flow-root;height:0;overflow:clip;transition:${both2}}.c1[open]::details-content{height:auto;overflow:visible;transition:${both2},overflow 0s allow-discrete 200ms}.c1:has(:target)::details-content{transition:none}}`
  assert.equal(
    rules(details(true)),
    '.c0{display:grid;grid-auto-rows:minmax(24px,auto);position:relative;isolation:isolate}.c0{grid-template-columns:repeat(24,minmax(0,1fr))}' +
      `.c1{transition-property:all;${TIMING}}` +
      slide +
      // in the one block of the query
      ROW.replace(/^[^{]*\{/, '') +
      REDUCE,
  )
  // a delay and another ease are the transition's
  assert.ok(
    rules(
      n('d', 'details', {
        props: { summary: 'Q' },
        style: {
          base: {
            transition: {
              what: 'colour',
              ms: 120,
              ease: 'out',
              delay: 30,
              opening: true,
            },
          },
        },
      }),
    ).includes(
      '.c1::details-content{display:flow-root;height:0;overflow:clip;transition:height 120ms cubic-bezier(0,0,0.2,1) 30ms,content-visibility 120ms allow-discrete 30ms}.c1[open]::details-content{height:auto;overflow:visible;transition:height 120ms cubic-bezier(0,0,0.2,1) 30ms,content-visibility 120ms allow-discrete 30ms,overflow 0s allow-discrete 150ms}',
    ),
  )
  // after the marker and before the fold, so a fold wins
  const both = rules(details(true, { marker: 'chevron', foldOn: 'phone' }))
  const [marker, slid, fold] = [
    both.indexOf('.c1>summary::after'),
    both.indexOf('::details-content{display:flow-root;height:0'),
    both.indexOf(
      '@supports selector(::details-content){@media (min-width:601px)',
    ),
  ]
  assert.ok(marker >= 0 && marker < slid && slid < fold, both)
  // a details writes no starting rule
  assert.ok(!both.includes('@starting-style'))
})

test("a block a state shows and hides: its starting rule is under the state's selector, and display is held by the transition", () => {
  assert.equal(
    rules(shown(true)),
    '.c0{display:grid;grid-auto-rows:minmax(24px,auto);position:relative;isolation:isolate}.c1{display:flex;flex-direction:column}.c0{grid-template-columns:repeat(24,minmax(0,1fr))}' +
      `.c1{opacity:0;transition-property:opacity;${TIMING};display:none}` +
      '.c1{transition-property:opacity,display;transition-behavior:allow-discrete}' +
      ':where([data-s-e="on"]) .c1,.c1:where([data-s-e="on"]){opacity:1}' +
      '@starting-style{:where([data-s-e="on"]) .c1,.c1:where([data-s-e="on"]){opacity:0}}' +
      '@media (max-width: 600px){:where(.s-site--live) .c1{;display:none}}' +
      ':where([data-s-e="on"]) .c1,.c1:where([data-s-e="on"]){display:flex}' +
      REDUCE,
  )
})

test("two when layers that show the block each get a starting rule; a layer that hides gets none; a site state is the root's", () => {
  const r = rules(
    n('d', 'column', {
      style: {
        base: {
          hidden: true,
          opacity: 0,
          scale: 0.9,
          transition: MS('all', { opening: true }),
        },
        when: [
          { state: 'e', is: 'on', decl: { hidden: false, opacity: 1 } },
          { state: 'e', is: 'half', decl: { hidden: false, opacity: 0.5 } },
          { state: 'e', is: 'off', decl: { hidden: true } },
          {
            state: 'site.menu',
            is: 'open',
            decl: { hidden: false, scale: 1 },
          },
        ],
      },
    }),
  )
  assert.ok(
    r.includes(
      '@starting-style{:where([data-s-e="on"]) .c1,.c1:where([data-s-e="on"]){opacity:0}}' +
        '@starting-style{:where([data-s-e="half"]) .c1,.c1:where([data-s-e="half"]){opacity:0}}' +
        '@starting-style{:where(:root[data-v-menu="open"]) .c1{transform:scale(0.9)}}',
    ),
    r,
  )
  assert.equal((r.match(/@starting-style/g) ?? []).length, 3)
  assert.ok(r.includes('.c1{transition-property:all,display;'), r)
})

test('a field: the label takes the opening rules, and the control keeps its transition as before', () => {
  const field = (opening: boolean): Node =>
    n('f', 'field', {
      props: { name: 'a', label: 'A' },
      style: {
        base: {
          hidden: true,
          opacity: 0,
          bg: '#c0c0c0',
          transition: MS('all', opening ? { opening: true } : {}),
        },
        when: [
          {
            state: 'e',
            is: 'on',
            decl: { hidden: false, opacity: 1, bg: 'brand' },
          },
        ],
      },
    })
  const [on, off] = [rules(field(true)), rules(field(false))]
  // the control (c2) is as it was: the same rule with and without opening
  const control = (css: string) =>
    /\.c2\{[^}]*transition-property[^}]*\}/.exec(css)?.[0]
  assert.equal(
    control(on),
    `.c2{background-color:#c0c0c0;transition-property:all;${TIMING}}`,
  )
  assert.equal(control(on), control(off))
  // nothing on the control holds display or starts from a look
  assert.ok(
    !/\.c2[^{]*\{[^}]*(display|behavior)/.test(
      on.slice(on.indexOf('.c1{opacity')),
    ),
    on,
  )
  // the label (c1), the element `hidden` hides, gets the opening: only its own keys (the fill is the control's)
  assert.ok(
    on.includes(
      '.c1{transition-property:all,display;transition-behavior:allow-discrete}',
    ) &&
      on.includes(
        '@starting-style{:where([data-s-e="on"]) .c1,.c1:where([data-s-e="on"]){opacity:0}}',
      ),
    on,
  )
  assert.ok(!off.includes('@starting-style'), off)
})

test('a field that a state shows and hides takes opening, and is checked as any block is', () => {
  const field = (style: unknown): Node =>
    n('f', 'field', { props: { label: 'A' }, style, required: false })
  const form = (f: Node) =>
    validateSite(
      put({
        id: 'fm',
        kind: 'form',
        name: 'fm',
        slot: fs(),
        state: STATE,
        children: [f],
      }),
      reg,
    ).map(p => [p.nodeId, p.path])
  const t = { transition: MS('all', { opening: true }) }
  assert.deepEqual(
    form(
      field({
        base: { hidden: true, opacity: 0, ...t },
        when: [{ state: 'e', is: 'on', decl: { hidden: false, opacity: 1 } }],
      }),
    ),
    [],
  )
  assert.deepEqual(form(field({ base: t })), [['f', 'style.base.transition']])
})

test('a table row cannot be hidden by a state, so a row never meets opening: it is refused as on any block with none of the three', () => {
  const row = (style: unknown) =>
    validateSite(
      put({
        id: 't',
        kind: 'table',
        name: 't',
        slot: fs(),
        children: [
          { id: 'row', kind: 'table-row', name: 'r', slot: {}, style },
        ],
      }),
      reg,
    ).map(p => [p.nodeId, p.path, p.message])
  const t = { transition: MS('colour', { opening: true }) }
  assert.deepEqual(row({ base: { bg: 'brand', ...t } }), [
    [
      'row',
      'style.base.transition',
      'Its transition opening plays only on a layer, a details or a block a state shows and hides: remove opening, or give the block one of them.',
    ],
  ])
  // `hidden` is no decl of a row, so no `when` layer of a row can hide it
  assert.deepEqual(
    row({
      base: t,
      when: [{ state: 'e', is: 'on', decl: { hidden: false } }],
    }).map(x => x[1]),
    ['style.when[0].decl.hidden'],
  )
})

test('a document with no opening compiles as before, and two blocks that differ only by opening are two classes', () => {
  for (const make of [dialog, details, shown])
    assert.ok(
      !/starting-style|allow-discrete|details-content/.test(rules(make(false))),
      make.name,
    )
  const r = rules(dialog(true), { ...dialog(false), id: 'e' })
  assert.ok(r.includes('.c1{') && r.includes('.c2{'), r)
  // the one with opening: its own starting rule and the one of its backdrop
  assert.equal((r.match(/@starting-style/g) ?? []).length, 2)
  // the decl's text is the one the transition wrote
  assert.ok(
    rules(dialog(false)).includes(
      `.c1{opacity:0;transform:scale(0.95);transition-property:all;${TIMING}}`,
    ),
  )
})

test('a block that cannot open writes nothing for opening, even when a tree skipped the save check', () => {
  const r = rules(
    n('t', 'text', {
      props: { level: 'p', runs: [{ text: 'a' }] },
      style: { base: { transition: MS('all', { opening: true }) } },
    }),
    n('b', 'box', {
      style: { base: { transition: MS('all', { opening: true }) } },
    }),
  )
  assert.ok(!/starting-style|allow-discrete|details-content/.test(r), r)
})

test('where interpolate-size is unknown a details slides by a grid row: with its delay, below the tablet width under a phone fold, and not at all where the fold never closes', () => {
  const at = (props: object, transition: object) =>
    rules(
      n('d', 'details', {
        props: { summary: 'Q', ...props },
        style: { base: { transition: MS('opacity', transition) } },
      }),
    )
  const late = at({}, { opening: true, delay: 30 })
  for (const part of [
    '.c1{--s-do:0;transition-property:opacity,--s-do;transition-duration:200ms,0s;transition-delay:30ms,230ms;transition-behavior:normal,allow-discrete}.c1:where([open]){--s-do:1;transition-delay:30ms,0s}',
    `transition:grid-template-rows 200ms ${SMOOTH} 30ms}`,
    `transition:grid-template-rows 200ms ${SMOOTH} 30ms,overflow 0s allow-discrete 230ms}`,
  ])
    assert.ok(late.includes(part), part + ' in ' + late)
  assert.ok(
    rules(details(true, { foldOn: 'phone' })).includes(
      ROW.replace('preference)', 'preference) and (max-width:600px)'),
    ),
  )
  assert.ok(!rules(details(true, { foldOn: 'never' })).includes('--s-do'))
  assert.ok(!rules(details(false)).includes('--s-do'))
})

test('where the browser has no interpolate-size, each property a transition names has its own time, so the switch after them keeps its own', () => {
  for (const what of ['colour', 'paint', 'size']) {
    const d = n('d', 'details', {
      props: { summary: 'Q' },
      style: {
        base: { transition: MS(what, { opening: true, delay: 30 }) },
      },
    })
    const own = /\{--s-do:0;([^}]*)\}[^{]*\{--s-do:1;([^}]*)\}/.exec(rules(d))!
    const list = (text: string, key: string) =>
      new RegExp(`transition-${key}:([^;]*)`).exec(text)![1]!.split(',')
    const names = list(own[1]!, 'property')
    const all = (v: string, last: string) => [
      ...names.slice(1).map(() => v),
      last,
    ]
    assert.equal(names.at(-1), '--s-do')
    assert.ok(names.length > 2, what)
    assert.deepEqual(list(own[1]!, 'duration'), all('200ms', '0s'))
    assert.deepEqual(list(own[1]!, 'delay'), all('30ms', '230ms'))
    assert.deepEqual(list(own[1]!, 'behavior'), all('normal', 'allow-discrete'))
    assert.deepEqual(list(own[2]!, 'delay'), all('30ms', '0s'))
  }
})

test('only a details with opening on a live page holds its content in one wrapper element', () => {
  const html = (opening: boolean, mode: 'live' | 'edit') => {
    const r = compilePage(
      siteWith([
        {
          ...node('acc', 'details', [text('a', 'One'), text('b', 'Two')]),
          props: { summary: 'Q' },
          style: {
            base: {
              transition: {
                what: 'all',
                ms: 200,
                ease: 'smooth',
                ...(opening ? { opening: true } : {}),
              },
            },
          },
        },
      ]),
      'home',
      { registry: sampleRegistry(), mode },
    )
    assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
    return /<details.*?<\/details>/s.exec(r.html)![0]
  }
  assert.match(
    html(true, 'live'),
    /<\/summary><div><p[^>]*>One<\/p><p[^>]*>Two<\/p><\/div><\/details>$/,
  )
  assert.match(
    html(false, 'live'),
    /<\/summary><p[^>]*>One<\/p><p[^>]*>Two<\/p><\/details>$/,
  )
  assert.ok(!html(true, 'edit').includes('<div>'))
})

test('a surface takes opening on a details and on a state-shown block as a site does, and refuses a dialog as before', () => {
  const state = [{ name: 'e', values: 'on-off', initial: 'off' }]
  const doc = surfaceDoc(
    n('acc', 'details', {
      props: { summary: 'Q' },
      style: { base: { transition: MS('all', { opening: true }) } },
      children: [
        n('t', 'text', { props: { level: 'p', runs: [{ text: 'a' }] } }),
      ],
    }),
    n('col', 'column', {
      state,
      children: [
        n('btn', 'button', {
          props: { label: 'Go' },
          on: [{ on: 'click', do: { toggle: 'e' } }],
        }),
        n('shown', 'column', {
          style: {
            base: {
              hidden: true,
              opacity: 0,
              transition: MS('opacity', { opening: true }),
            },
            when: [
              { state: 'e', is: 'on', decl: { hidden: false, opacity: 1 } },
            ],
          },
          children: [
            n('t2', 'text', { props: { level: 'p', runs: [{ text: 'b' }] } }),
          ],
        }),
      ],
    }),
  )
  assert.deepEqual(found(doc), [])
  const r = compileSurface(doc, {
    registry: surfaceRegistry(),
    profile: PROFILE,
    links: { page: s => s, file: () => '' },
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  const css = r.css
  assert.ok(
    /@media \(prefers-reduced-motion:no-preference\)\{@supports selector\(::details-content\) and \(interpolate-size:allow-keywords\)\{\.\w+\{interpolate-size:allow-keywords\}\.\w+::details-content\{display:flow-root;height:0;overflow:clip;transition:[^}]*\}\.\w+\[open\]::details-content\{height:auto;overflow:visible;transition:[^}]*overflow 0s allow-discrete 200ms\}\.\w+:has\(:target\)::details-content\{transition:none\}\}/.test(
      css,
    ),
    css,
  )
  assert.ok(
    /@starting-style\{:where\(\[data-s-e="on"\]\) \.\w+,\.\w+:where\(\[data-s-e="on"\]\)\{opacity:0\}\}/.test(
      css,
    ),
    css,
  )
  assert.ok(
    /\.\w+\{transition-property:opacity,display;transition-behavior:allow-discrete\}/.test(
      css,
    ),
    css,
  )
  // a dialog is refused as before, under surface.overlay
  const refused = found(
    surfaceDoc(
      n('dlg', 'box', {
        props: { layer: 'dialog' },
        style: { base: { transition: MS('all', { opening: true }) } },
      }),
    ),
  )
  assert.deepEqual(
    refused.map(x => x[1]).filter(x => x === 'surface.overlay'),
    ['surface.overlay'],
  )
})

test('the three snippets a kit block writes (an accordion item, a dialog, a collapsible on a surface) validate and compile', () => {
  const item = n('item', 'details', {
    props: { summary: 'Is it accessible?', marker: 'chevron', markerMs: 200 },
    style: {
      base: {
        transition: { what: 'all', ms: 200, ease: 'out', opening: true },
      },
    },
    children: [
      n('ans', 'text', { props: { level: 'p', runs: [{ text: 'Yes.' }] } }),
    ],
  })
  const dlg = n('dlg', 'box', {
    props: { layer: 'dialog' },
    style: {
      base: {
        opacity: 0,
        scale: 0.95,
        transition: { what: 'all', ms: 200, ease: 'out', opening: true },
      },
      open: { opacity: 1, scale: 1 },
    },
    children: [heading],
  })
  const content = n('content', 'column', {
    style: {
      base: {
        gap: 8,
        hidden: true,
        opacity: 0,
        transition: { what: 'opacity', ms: 150, ease: 'out', opening: true },
      },
      when: [
        { state: 'expanded', is: 'on', decl: { hidden: false, opacity: 1 } },
      ],
    },
    children: [
      n('i1', 'text', { props: { level: 'p', runs: [{ text: 'One' }] } }),
    ],
  })
  const state = [{ name: 'expanded', values: 'on-off', initial: 'off' }]
  const root = n('root', 'column', {
    state,
    children: [
      n('toggle', 'button', {
        props: { label: 'Toggle' },
        on: [{ on: 'click', do: { toggle: 'expanded' } }],
      }),
      content,
    ],
  })
  assert.deepEqual(
    validateSite(
      put(
        { ...item, slot: fs() },
        { ...dlg, slot: fs() },
        { ...root, slot: fs() },
      ),
      reg,
    ).map(p => [p.nodeId, p.path]),
    [],
  )
  const css = rules(item, dlg, content)
  for (const part of [
    '::details-content{display:flow-root;height:0;overflow:clip;transition:height 200ms cubic-bezier(0,0,0.2,1) 0ms,content-visibility 200ms allow-discrete 0ms}',
    '.c1[open]::details-content{height:auto;overflow:visible;transition:height 200ms cubic-bezier(0,0,0.2,1) 0ms,content-visibility 200ms allow-discrete 0ms,overflow 0s allow-discrete 200ms}',
    '@starting-style{.c2:where([open], :popover-open){opacity:0;transform:scale(0.95)}}',
    '@starting-style{:where([data-s-expanded="on"]) .c3,.c3:where([data-s-expanded="on"]){opacity:0}}',
  ])
    assert.ok(css.includes(part), part + '\n' + css)
  assert.deepEqual(found(surfaceDoc(root)), [])
})

test('a layer that a state also hides is held by its overlay rule alone, and shows from its own starting rule', () => {
  const r = rules(
    n('d', 'box', {
      props: { layer: 'dialog' },
      style: {
        base: {
          hidden: true,
          opacity: 0,
          transition: MS('all', { opening: true }),
        },
        open: { opacity: 1 },
        when: [{ state: 'e', is: 'on', decl: { hidden: false, opacity: 1 } }],
      },
    }),
  )
  // no rule that holds display outside `@supports (overlay:auto)`: a browser without overlay would draw a closing modal out of the top layer
  assert.ok(!/\.c1\{transition-property:[^}]*display;/.test(r), r)
  assert.ok(
    r.includes(
      '@supports (overlay:auto){.c1{transition-property:all,display,overlay;transition-behavior:allow-discrete}}',
    ),
    r,
  )
  assert.ok(
    r.includes(
      '@starting-style{:where([data-s-e="on"]) .c1,.c1:where([data-s-e="on"]){opacity:0}}',
    ),
    r,
  )
})

test('an instance override that puts opening on a part that cannot open is refused at the instance, and on one that can it is taken', () => {
  const master = node('root', 'box', [
    txt('title'),
    {
      ...node('acc', 'details', [txt('inside')]),
      props: { summary: 'Q' },
    },
  ])
  const at = (overrides: object) =>
    validateSite(
      withComps([using({ overrides })], comp('card', master)),
      reg,
    ).map(p => [p.nodeId, p.path, p.message])
  const style = { base: { transition: MS('all', { opening: true }) } }
  assert.deepEqual(at({ title: { style } }), [
    ['i1', 'parts.title.style.base.transition', ONLY],
  ])
  assert.deepEqual(at({ acc: { style } }), [])
  // a change that gives the part a state that shows it makes it one that can
  assert.deepEqual(
    at({
      title: {
        style: {
          ...style,
          when: [{ state: 'e', is: 'on', decl: { hidden: false } }],
        },
      },
    }).filter(x => x[1] === 'parts.title.style.base.transition'),
    [['i1', 'parts.title.style.base.transition', NOTHING]],
  )
  // and in a layer but base it is refused as on a block, at the override, wrapped once
  assert.deepEqual(
    at({
      acc: { style: { hover: { transition: MS('all', { opening: true }) } } },
    }),
    [
      [
        'i1',
        'overrides.acc',
        'Its change to "acc" has a style that is not allowed: Its transition opening applies on the base layer only: move it to base.',
      ],
    ],
  )
})

test("a look's patch that puts opening in a layer but base is refused at the component's root, at variants, wrapped once", () => {
  const master = node('root', 'box', [txt('plain')])
  const props = [
    {
      key: 'look',
      label: 'Look',
      type: 'choice' as const,
      options: ['a', 'b'],
    },
  ]
  const variants = [
    {
      when: { look: 'a' },
      patch: {
        plain: { style: { hover: { transition: OPEN } } },
      },
    },
  ]
  const ps = validateSite(
    withComps([], comp('card', master, { props, variants } as never)),
    reg,
  ).map(p => [p.nodeId, p.path, p.message])
  assert.deepEqual(ps, [
    [
      'root',
      'variants.0',
      'A look\'s change to "plain" has a style that is not allowed: Its transition opening applies on the base layer only: move it to base.',
    ],
  ])
})
test('a layer that sets its own transition keeps its what, ms and ease and holds display (and overlay) itself, and the base hold comes before every layer', () => {
  const r = rules(
    n('d', 'box', {
      props: { layer: 'dialog' },
      style: {
        base: { opacity: 0, transition: MS('all', { opening: true }) },
        open: { opacity: 1, transition: MS('transform', { ms: 50 }) },
        hover: { transition: MS('opacity', { ms: 60 }) },
        md: { transition: MS('opacity', { ms: 72 }) },
        sm: { transition: MS('opacity', { ms: 71 }) },
        phone: { transition: MS('opacity', { ms: 70 }) },
      },
    }),
  )
  // md and sm hold display as phone does, each in its own media block and in the order tablet, md, sm, phone
  for (const ms of [72, 71])
    assert.ok(
      r.includes(
        `{transition-property:opacity var(--s-hold,);transition-duration:${ms}ms`,
      ),
      r,
    )
  assert.ok(
    r.indexOf('transition-duration:72ms') <
      r.indexOf('transition-duration:71ms') &&
      r.indexOf('transition-duration:71ms') <
        r.indexOf('transition-duration:70ms'),
    r,
  )
  // the hold names are set where the browser knows overlay, and read by each layer's own list
  assert.ok(
    r.includes(
      '@supports (overlay:auto){.c1{transition-property:all,display,overlay;transition-behavior:allow-discrete;--s-hold:,display,overlay}}',
    ),
    r,
  )
  assert.ok(
    r.includes(
      '.c1:where(:hover){transition-property:opacity var(--s-hold,);transition-duration:60ms',
    ),
    r,
  )
  assert.ok(
    r.includes(
      'opacity:1;transition-property:transform var(--s-hold,);transition-duration:50ms',
    ),
    r,
  )
  assert.ok(
    r.includes(
      '{;transition-property:opacity var(--s-hold,);transition-duration:70ms',
    ),
    r,
  )
  // the hold is written right after the base rule: every layer after it wins over it, and none loses its own what
  assert.ok(r.indexOf('--s-hold:,display') < r.indexOf(':hover'), r)
  assert.ok(
    r.indexOf('--s-hold:,display') <
      r.indexOf('[open], :popover-open){opacity:1'),
    r,
  )
  // a state-shown block lists display itself in each layer that sets a transition (a width layer, a when layer)
  const shownOwn = rules(
    n('d', 'column', {
      style: {
        base: {
          hidden: true,
          opacity: 0,
          transition: MS('opacity', { opening: true }),
        },
        phone: { transition: MS('opacity', { ms: 70 }) },
        when: [
          {
            state: 'e',
            is: 'on',
            decl: {
              hidden: false,
              opacity: 1,
              transition: MS('transform', { ms: 90 }),
            },
          },
        ],
      },
    }),
  )
  assert.ok(
    shownOwn.includes(
      '{opacity:1;transition-property:transform,display;transition-duration:90ms',
    ),
    shownOwn,
  )
  assert.ok(
    shownOwn.includes(
      '{;transition-property:opacity,display;transition-duration:70ms',
    ),
    shownOwn,
  )
  assert.ok(!shownOwn.includes('--s-hold'), shownOwn)
  // a layer with no transition of its own writes none of this
  assert.ok(!rules(dialog(true)).includes('--s-hold'))
})

test('in the dark scheme a starting rule restates the dark layer where it sets a restated key, and nothing more is written otherwise', () => {
  const dlg = (dark: object) =>
    rules(
      n('d', 'box', {
        props: { layer: 'dialog' },
        style: {
          base: {
            opacity: 0,
            bg: '#ffffff',
            transition: MS('all', { opening: true }),
          },
          open: { opacity: 1, bg: '#f4f4f4' },
          dark,
        },
      }),
    )
  const r = dlg({ bg: '#111111' })
  const sel = '.c1:where([open], :popover-open)'
  assert.ok(
    r.includes(`@starting-style{${sel}{background-color:#ffffff;opacity:0}}`),
    r,
  )
  assert.ok(
    r.includes(
      `@starting-style{${sel}:where(.s-site.s-scheme-dark *){background-color:#111111;opacity:0}}` +
        `@media (prefers-color-scheme: dark){@starting-style{${sel}:where(.s-site.s-scheme-auto *){background-color:#111111;opacity:0}}}`,
    ),
    r,
  )
  // the dark starting rules come after the light one and after the dark layer, which wins at one weight
  assert.ok(
    r.indexOf('s-scheme-dark) .c1{background-color:#111111}') <
      r.indexOf(`@starting-style{${sel}:where(.s-site.s-scheme-dark *)`),
    r,
  )
  // a dark layer that sets no restated key writes no more than the light starting rule
  const none = dlg({ color: '#222222' })
  assert.equal((none.match(/@starting-style/g) ?? []).length, 2, none)
  // and a state-shown block starts from the dark layer's value under its own selector
  const shownDark = rules(
    n('d', 'column', {
      style: {
        base: {
          hidden: true,
          opacity: 0,
          transition: MS('opacity', { opening: true }),
        },
        dark: { opacity: 0.2 },
        when: [{ state: 'e', is: 'on', decl: { hidden: false, opacity: 1 } }],
      },
    }),
  )
  assert.ok(
    shownDark.includes(
      '@starting-style{:where([data-s-e="on"]) .c1:where(.s-site.s-scheme-dark *),.c1:where([data-s-e="on"]):where(.s-site.s-scheme-dark *){opacity:0.2}}',
    ),
    shownDark,
  )
})

test('the editor draws a layer with opening open, and write nothing that plays; a layer without it compiles as before', () => {
  const tree = (opening: boolean) =>
    siteWith([
      {
        ...node('wrap', 'column', [
          { ...dialog(opening), id: 'dlg', children: [heading] },
          {
            ...shown(opening),
            id: 'sh',
            children: [text('s1', 'Shown')],
          },
        ]),
        state: STATE,
      },
    ])
  for (const mode of ['edit'] as const) {
    const on = compilePage(tree(true), 'home', {
      registry: sampleRegistry(),
      mode,
    })
    const off = compilePage(tree(false), 'home', {
      registry: sampleRegistry(),
      mode,
    })
    assert.ok(
      on.ok && off.ok,
      JSON.stringify([on, off].map(x => !x.ok && x.problems)),
    )
    // the layer is a div in place, drawn at the look `[open]` writes
    assert.match(
      on.html,
      /<div[^>]* open(="")?[^>]*data-id="dlg"|<div[^>]*data-id="dlg"[^>]* open(="")?[ >]/,
      mode,
    )
    assert.ok(!/<[a-z]+[^>]* open[ =>]/.test(off.html), mode)
    // nothing that plays: the closed look is not drawn first, and no display is held
    assert.ok(
      !/starting-style|allow-discrete|details-content/.test(on.css),
      mode,
    )
    // without opening the page is what it was
    assert.ok(!off.css.includes('starting-style'), mode)
  }
  // a live page draws the layer as a dialog, closed
  const live = compilePage(tree(true), 'home', {
    registry: sampleRegistry(),
    mode: 'live',
  })
  assert.ok(live.ok && live.html.includes('<dialog'), 'live')
  assert.ok(!/<dialog[^>]* open[ =>]/.test(live.html), 'live')
  assert.ok(live.css.includes('@starting-style'), 'live')
})

// ---- one judge: validation asks `openingPlan`, the function compile writes from, of the style compile applies

const verdict = (doc: unknown) =>
  validateSite(doc as never, reg).map(p => [p.nodeId, p.path, p.message])
const OPEN = MS('opacity', { opening: true })
const showWhen = (decl: object) => [
  { state: 'e', is: 'on', decl: { hidden: false, ...decl } },
]
const live = (doc: unknown) => {
  const r = compilePage(doc as never, 'home', {
    registry: sampleRegistry(),
    mode: 'live',
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r.css
}

test('an override that adds opening where the merged style plays nothing is refused at the instance with the fourth sentence, and where it plays is accepted and compiled', () => {
  const master = {
    ...node('root', 'box', [
      txt('title'),
      {
        ...node('shown', 'column', [txt('inside')]),
        style: { base: { hidden: true }, when: showWhen({}) },
      },
    ]),
    state: STATE,
  }
  const doc = (shown: object) =>
    withComps([using({ overrides: { shown } })], comp('card', master))
  // the override adds opening and a state layer that restates nothing the base sets
  assert.deepEqual(
    verdict(
      doc({
        style: { base: { transition: OPEN }, when: showWhen({ opacity: 1 }) },
      }),
    ),
    [['i1', 'parts.shown.style.base.transition', NOTHING]],
  )
  // the same, with base setting opacity: there is a value to play, and compile writes the starting rule
  const plays = doc({
    style: {
      base: { opacity: 0, transition: OPEN },
      when: showWhen({ opacity: 1 }),
    },
  })
  assert.deepEqual(verdict(plays), [])
  assert.match(
    live(plays),
    /@starting-style\{:where\(\[data-s-e="on"\]\) \.c\d+,\.c\d+:where\(\[data-s-e="on"\]\)\{opacity:0\}\}/,
  )
})

test('a look is judged where an instance uses it: on the look that gives the part its open look it plays, on the other it is refused; a component nothing uses is not judged', () => {
  const master = {
    ...node('root', 'box', [txt('plain')]),
    state: STATE,
  }
  const props = [
    {
      key: 'look',
      label: 'Look',
      type: 'choice' as const,
      options: ['a', 'b'],
    },
  ]
  const hideShow = {
    base: { hidden: true, opacity: 0 },
    when: showWhen({ opacity: 1 }),
  }
  const withLooks = (variants: object[], instance: object = {}) =>
    withComps(
      Object.keys(instance).length ? [using(instance)] : [],
      comp('card', master, { props, variants } as never),
    )
  const override = {
    overrides: { plain: { style: { base: { transition: OPEN } } } },
  }
  // look A makes the part one a state shows; look B leaves it a plain block
  const variants = [
    { when: { look: 'a' }, patch: { plain: { style: hideShow } } },
  ]
  assert.deepEqual(
    verdict(withLooks(variants, { ...override, set: { look: 'a' } })),
    [],
  )
  assert.deepEqual(
    verdict(withLooks(variants, { ...override, set: { look: 'b' } })),
    [['i1', 'parts.plain.style.base.transition', ONLY]],
  )
  // a look that adds opening itself is refused at the instance that picks it
  const adds = [
    {
      when: { look: 'b' },
      patch: { plain: { style: { base: { transition: OPEN } } } },
    },
  ]
  assert.deepEqual(verdict(withLooks(adds, { set: { look: 'a' } })), [])
  assert.deepEqual(verdict(withLooks(adds, { set: { look: 'b' } })), [
    ['i1', 'parts.plain.style.base.transition', ONLY],
  ])
  // a component that nothing uses is not judged
  assert.deepEqual(verdict(withLooks(adds)), [])
})

test('a field whose only shared key is a paint key has nothing to play: it is refused with the fourth sentence, and compile writes no starting rule', () => {
  const field = (id: string, base: object, show: object, props = {}) => ({
    ...node(id, 'field', []),
    required: false,
    props: { key: 'k', label: 'K', ...props },
    style: { base: { hidden: true, ...base }, when: showWhen(show) },
  })
  const wrap = (f: Node) => ({
    ...node('wrap', 'form', [f]),
    slot: fs(),
    state: STATE,
  })
  const paint = field(
    'f1',
    { bg: '#ffffff', transition: OPEN },
    { bg: '#eeeeee' },
  )
  assert.deepEqual(verdict(put(wrap(paint))), [
    ['f1', 'style.base.transition', NOTHING],
  ])
  // compile, asked of the same node, writes no starting rule and holds nothing
  const written = rules(paint)
  assert.ok(!/starting-style|allow-discrete/.test(written), written)
  // an opacity sits on the label, so it plays
  const label = field('f2', { opacity: 0, transition: OPEN }, { opacity: 1 })
  assert.deepEqual(verdict(put(wrap(label))), [])
  assert.ok(rules(label).includes('@starting-style'), rules(label))
  // a tick box's wrapper takes every key, paint included
  const tick = field(
    'f3',
    { bg: '#ffffff', transition: OPEN },
    { bg: '#eeeeee' },
    { input: 'checkbox' },
  )
  assert.deepEqual(verdict(put(wrap(tick))), [])
  // and the compile of a tick box with opening holds on its wrapper
  assert.equal(
    rules(tick),
    '.c0{display:grid;grid-auto-rows:minmax(24px,auto);position:relative;isolation:isolate}.c1{display:flex;align-items:center;gap:.6em}.c2{flex:none;box-sizing:border-box;width:1.25em;height:1.25em;margin:0;accent-color:var(--s-brand)}.c0{grid-template-columns:repeat(24,minmax(0,1fr))}.c1{background-color:#ffffff;transition-property:opacity;transition-duration:200ms;transition-timing-function:cubic-bezier(0.4,0,0.2,1);transition-delay:0ms;display:none}.c1{transition-property:opacity,display;transition-behavior:allow-discrete}.c2{transition-property:opacity;transition-duration:200ms;transition-timing-function:cubic-bezier(0.4,0,0.2,1);transition-delay:0ms}:where([data-s-e="on"]) .c1,.c1:where([data-s-e="on"]){background-color:#eeeeee}@starting-style{:where([data-s-e="on"]) .c1,.c1:where([data-s-e="on"]){background-color:#ffffff}}@media (max-width: 600px){:where(.s-site--live) .c1{;display:none}}:where([data-s-e="on"]) .c1,.c1:where([data-s-e="on"]){display:flex}@media (prefers-reduced-motion: reduce){:where(.s-site) *{transition:none!important}}',
  )
})

test('a block that a state hides is refused with its own sentence, and the document turned round plays both ways', () => {
  const hides = (base: object, decl: object, is = 'on', initial = 'off') => ({
    ...node('wrap', 'column', [
      {
        ...node('blk', 'column', [txt('t')]),
        style: {
          base: { transition: OPEN, ...base },
          when: [{ state: 'e', is, decl }],
        },
      },
    ]),
    slot: fs(),
    state: [{ name: 'e', values: 'on-off' as const, initial }],
  })
  // shown in base, hidden by a state
  assert.deepEqual(
    verdict(put(hides({ opacity: 1 }, { hidden: true, opacity: 0 }))),
    [['blk', 'style.base.transition', HIDES]],
  )
  // hidden in base, shown by the state, which starts on
  const flipped = put(
    hides(
      { hidden: true, opacity: 0 },
      { hidden: false, opacity: 1 },
      'on',
      'on',
    ),
  )
  assert.deepEqual(verdict(flipped), [])
  const css = live(flipped)
  assert.ok(
    css.includes(
      '@starting-style{:where([data-s-e="on"]) .c2,.c2:where([data-s-e="on"]){opacity:0}}',
    ) || /@starting-style\{:where\(\[data-s-e="on"\]\) \.c\d+,/.test(css),
    css,
  )
  assert.ok(
    /transition-property:opacity,display;transition-behavior:allow-discrete/.test(
      css,
    ),
    css,
  )
  // the holder itself starts on
  const page = compilePage(flipped as never, 'home', {
    registry: sampleRegistry(),
    mode: 'live',
  })
  assert.ok(page.ok && /data-s-e="on"/.test(page.html))
})

test("a plug-in block's part is judged where the block is placed, at the part", () => {
  const r = createRegistry()
  r.use({
    name: 'kit',
    version: 1,
    api: [API_VERSION],
    runs: ['build'],
    trust: 'declarative',
    blocks: [
      {
        id: 'bt',
        version: 1,
        name: 'Bt',
        category: 'utility',
        settings: [],
        looks: [
          {
            id: 'default',
            name: 'Default',
            tree: node('root', 'box', [
              {
                ...node('go', 'column', [txt('t')]),
                style: { base: { transition: OPEN } },
              },
            ]),
          },
        ],
      },
    ],
  })
  const res = plan(siteWith([]), r, {
    site: 's',
    baseRevision: 0,
    key: 'k',
    ops: [
      {
        op: 'insertBlock',
        tree: { page: 'home' },
        parent: 'homeroot',
        index: 0,
        block: 'bt',
        look: 'default',
        id: 'b1',
      },
    ] as never[],
  })
  assert.ok(!res.ok)
  assert.deepEqual(
    (res as { problems: Problem[] }).problems.map(p => [
      p.nodeId,
      p.path,
      p.message,
    ]),
    [['b1.go', 'style.base.transition', ONLY]],
  )
})

// ---- the dark starting rule: the scheme is tested on the block's own compound

test('the dark starting rule carries the scheme test on the block, for a layer, a state held in the page, a site value and a state the header root holds', () => {
  const block = (when: object) =>
    n('d', 'column', {
      style: {
        base: {
          hidden: true,
          opacity: 0,
          transition: MS('opacity', { opening: true }),
        },
        dark: { opacity: 0.2 },
        when: [{ ...when, decl: { hidden: false, opacity: 1 } }],
      },
    })
  const dark = (css: string) =>
    css.match(/@starting-style\{[^}]*s-scheme-dark \*\)[^}]*\{[^}]*\}\}/)?.[0]
  assert.equal(
    dark(rules(block({ state: 'e', is: 'on' }))),
    '@starting-style{:where([data-s-e="on"]) .c1:where(.s-site.s-scheme-dark *),.c1:where([data-s-e="on"]):where(.s-site.s-scheme-dark *){opacity:0.2}}',
  )
  // a site value is the root's: the block sits inside it, and inside the scheme wrapper below it
  const site = rules(block({ state: 'site.plan', is: 'pro' }))
  assert.equal(
    dark(site),
    '@starting-style{:where(:root[data-v-plan="pro"]) .c1:where(.s-site.s-scheme-dark *){opacity:0.2}}',
  )
  assert.ok(
    site.includes(
      '@media (prefers-color-scheme: dark){@starting-style{:where(:root[data-v-plan="pro"]) .c1:where(.s-site.s-scheme-auto *){opacity:0.2}}}',
    ),
    site,
  )
  // a layer
  const layer = rules(dialog(true, { dark: { opacity: 0.3 } }))
  assert.ok(
    layer.includes(
      '@starting-style{.c1:where([open], :popover-open):where(.s-site.s-scheme-dark *){opacity:0.3;transform:scale(0.95)}}',
    ),
    layer,
  )
  // a state the header root holds sits on the `.s-site` wrapper, which is an ancestor of the block and also carries the scheme
  const header = {
    ...node('hdr', 'row', [
      { ...block({ state: 'menu', is: 'on' }), id: 'hsh' } as Node,
    ]),
    state: [{ name: 'menu', values: 'on-off' as const, initial: 'off' }],
  }
  const page = compilePage(siteWith([], { header }), 'home', {
    registry: sampleRegistry(),
    mode: 'live',
  })
  assert.ok(page.ok, JSON.stringify(!page.ok && page.problems))
  const cls = /@starting-style\{:where\(\[data-s-menu="on"\]\) \.(c\d+),/.exec(
    page.css,
  )![1]
  const css = ownBlocks(page.css)
  assert.ok(
    css.includes(
      `@starting-style{:where([data-s-menu="on"]) .${cls}:where(.s-site.s-scheme-dark *),.${cls}:where([data-s-menu="on"]):where(.s-site.s-scheme-dark *){opacity:0.2}}@media (prefers-color-scheme: dark){@starting-style{:where([data-s-menu="on"]) .${cls}:where(.s-site.s-scheme-auto *),.${cls}:where([data-s-menu="on"]):where(.s-site.s-scheme-auto *){opacity:0.2}}}`,
    ),
    css,
  )
  assert.match(
    page.html,
    /<div class="s-site s-scheme-auto[^"]*" data-s-menu="off"/,
  )
  // the scheme test is a `:where`, so a dark starting rule keeps the weight of its light rule (a site value's is 0,3,0 either way)
  assert.ok(!/s-scheme-dark\) /.test(dark(site)!))
})

test('a surface root carries the scheme class of a page, so the same dark starting rules match there', () => {
  const shown = n('shown', 'column', {
    style: {
      base: {
        hidden: true,
        opacity: 0,
        transition: MS('opacity', { opening: true }),
      },
      dark: { opacity: 0.2 },
      when: showWhen({ opacity: 1 }),
    },
    children: [
      n('t2', 'text', { props: { level: 'p', runs: [{ text: 'b' }] } }),
    ],
  })
  const doc = surfaceDoc(
    n('root', 'column', { state: STATE, children: [shown] }),
  )
  assert.deepEqual(found(doc), [])
  const r = compileSurface(doc, {
    registry: surfaceRegistry(),
    profile: PROFILE,
    links: { page: s => s, file: () => '' },
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  assert.equal(r.tree.attrs?.class, 's-site s-scheme-auto s-site--live')
  const css = ownBlocks(r.css)
  assert.ok(/@starting-style\{[^}]*\{opacity:0\}\}/.test(css), css)
  assert.ok(
    /@starting-style\{[^}]*s-scheme-dark \*\)[^}]*\{opacity:0\.2\}\}/.test(css),
    css,
  )
})

// ---- `follow.lag` writes a transition-property of its own before the transition's

test('a layer with a follow lag and a transition holds the transition-property that wins: the last', () => {
  const css = rules(
    n('d', 'column', {
      style: {
        base: {
          hidden: true,
          opacity: 0,
          follow: { x: 4, lag: 0.5 },
          transition: MS('opacity', { opening: true }),
        },
        hover: { follow: { x: 8, lag: 0.2 }, transition: MS('transform') },
        when: showWhen({ opacity: 1 }),
      },
    }),
  )
  // base: the hold rule after it names the transition's property list, which wins over both declarations in the base rule
  assert.ok(
    css.includes(
      '.c1{transition-property:opacity,display;transition-behavior:allow-discrete}',
    ),
    css,
  )
  // hover: the transition's own property list (the last) holds display; the lag's is left alone
  assert.ok(
    /\.c1:hover\{[^}]*transition-property:translate;[^}]*transition-property:transform,display;/.test(
      css,
    ) ||
      /:hover[^{]*\{[^}]*transition-property:translate;[^}]*transition-property:transform,display;/.test(
        css,
      ),
    css,
  )
})

// ---- accepted means written

test('for every kind and every style key: when the plan accepts a state-shown block, compile writes a starting rule that is not empty and the hold, and when it refuses, compile writes neither', () => {
  const tried: string[] = []
  // a file that exists, so an image key writes
  const written = (d: Node) =>
    compileStyles(
      { id: 'root', kind: 'free', name: 'P', slot: {}, children: [d] } as Node,
      {
        look,
        mode: 'live',
        style: { fileUrl: id => `/f/${id}`, fontFamily: () => 'x' },
      },
    ).rules
  const check = (
    kind: string,
    props: object,
    key: keyof typeof PROPS,
    base: unknown,
    open: unknown,
    more: object = {},
  ) => {
    const spec = KINDS[kind as keyof typeof KINDS]
    const style = {
      base: { hidden: true, [key]: base, transition: OPEN, ...more },
      when: showWhen({ [key]: open }),
    }
    // a style the save check refuses never reaches the plan
    if (checkStyle(kind as 'box', style).problems.length) return false
    const p = openingPlan(kind, props, style as never, spec.styles)
    const css = written(
      n('d', kind, { props, style, state: STATE, children: [] }),
    )
    const what = `${kind}.${key}=${JSON.stringify(base)}${JSON.stringify(props)}${JSON.stringify(more)}`
    tried.push(what)
    if (p.plays)
      assert.ok(
        /@starting-style\{[^{]*\{[^}]+\}\}/.test(css) &&
          /transition-property:opacity,display;transition-behavior:allow-discrete/.test(
            css,
          ),
        `${what} is accepted and written: ${css}`,
      )
    else
      assert.ok(
        !/starting-style|allow-discrete/.test(css),
        `${what} is refused and writes nothing: ${css}`,
      )
    return p.plays
  }
  for (const kind of Object.keys(KINDS) as (keyof typeof KINDS)[])
    for (const key of KINDS[kind].styles) {
      // a details' `summary` is written on its summary, which no starting rule of the item restates: its own test is below
      if (['hidden', 'z', 'transition', 'summary'].includes(key)) continue
      const ex = (PROPS[key] as { example: unknown }).example
      check(kind, {}, key, ex, ex)
      // a switch: off in base, on in the open look
      if (typeof ex === 'boolean') check(kind, {}, key, false, true)
      // a tick field in each of its forms: native, drawn (appearance none) and a switch, which is always drawn
      if (kind === 'field')
        for (const [props, more] of [
          [{ input: 'checkbox' }, {}],
          [{ input: 'checkbox' }, { appearance: 'none' }],
          [{ input: 'radio', options: [{ value: 'a', label: 'A' }] }, {}],
          [
            { input: 'radio', options: [{ value: 'a', label: 'A' }] },
            { appearance: 'none' },
          ],
          [{ input: 'switch' }, {}],
          [{ input: 'range' }, {}],
          [{ input: 'range' }, { appearance: 'none' }],
        ] as [object, object][]) {
          if (key === 'appearance') continue
          check(kind, props, key, ex, ex, more)
          if (typeof ex === 'boolean')
            check(kind, props, key, false, true, more)
        }
    }
  assert.ok(tried.length > 200, String(tried.length))
  // a layer, once: the open look and the base share each key, and the hold is the overlay one
  for (const key of KINDS.box.styles) {
    if (['hidden', 'z', 'transition'].includes(key)) continue
    const ex = (PROPS[key] as { example: unknown }).example
    const style = {
      base: { [key]: ex, transition: OPEN },
      open: { [key]: ex },
    }
    const props = { layer: 'dialog' }
    if (checkStyle('box', style).problems.length) continue
    const p = openingPlan('box', props, style as never, KINDS.box.styles)
    const css = written(n('d', 'box', { props, style, children: [] }))
    assert.equal(p.plays, true, key)
    assert.ok(
      /@starting-style\{[^{]*\{[^}]+\}\}/.test(css) &&
        css.includes(
          '@supports (overlay:auto){.c1{transition-property:opacity,display,overlay;transition-behavior:allow-discrete}}',
        ),
      `${key}: ${css}`,
    )
  }
  // a flag that writes nothing when off is no key the plan counts, so the block has nothing to play, and compile writes no hold for it
  for (const key of ['reveal', 'fitWidth'] as const) {
    const style = {
      base: { hidden: true, [key]: false, transition: OPEN },
      when: showWhen({ [key]: true }),
    }
    const p = openingPlan('column', {}, style as never, KINDS.column.styles)
    assert.deepEqual(p, { plays: false, why: 'nothing' }, key)
  }
  // one that has an off value is counted
  assert.equal(check('column', {}, 'italic', false, true), true)
})

test("the plan of a tick field counts the paint keys as the label's only when the control is native: a drawn checkbox or radio and a switch leave them to the control", () => {
  const plan = (props: object, base: object, key = 'bg') =>
    openingPlan(
      'field',
      props,
      {
        base: { hidden: true, [key]: 'brand', transition: OPEN, ...base },
        when: showWhen({ [key]: 'ink' }),
      } as never,
      KINDS.field.styles,
    )
  const NOTHING = { plays: false, why: 'nothing' }
  const radio = { input: 'radio', options: [{ value: 'a', label: 'A' }] }
  for (const props of [{ input: 'checkbox' }, radio]) {
    assert.equal(plan(props, {}).plays, true, JSON.stringify(props))
    assert.deepEqual(
      plan(props, { appearance: 'none' }),
      NOTHING,
      JSON.stringify(props),
    )
  }
  assert.deepEqual(plan({ input: 'switch' }, {}), NOTHING)
  assert.deepEqual(plan({}, {}), NOTHING)
  // the keys the row keeps are the row's in every form; mark and appearance are never the label's
  for (const props of [{ input: 'checkbox' }, { input: 'switch' }]) {
    assert.equal(plan(props, { appearance: 'none' }, 'opacity').plays, true)
    assert.deepEqual(plan(props, { appearance: 'none' }, 'mark'), NOTHING)
  }
})

test('a field whose open look changes only padding is accepted, with or without centreMaxWidth, by every entry point, and compile writes its starting rule on the control', () => {
  const field = n('f', 'field', {
    required: false,
    props: { key: 'k', label: 'K' },
    style: {
      base: {
        hidden: true,
        padding: [0, 0, 0, 0],
        transition: MS('all', { opening: true }),
      },
      when: showWhen({ padding: [8, 8, 8, 8] }),
    },
  })
  const form = n('form', 'form', { state: STATE, children: [field] })
  const doc = surfaceDoc(n('root', 'column', { children: [form] }))
  const said = (ps: { nodeId?: string; path?: string; message: string }[]) =>
    ps.map(p => [p.nodeId, p.path, p.message])
  for (const centre of [true, false]) {
    doc.centreMaxWidth = centre
    // the surface's two entry points
    assert.deepEqual(said(validateSite(doc, surfaceRegistry(), PROFILE)), [])
    const r = compileSurface(doc, {
      registry: surfaceRegistry(),
      profile: PROFILE,
      links: { page: s => s, file: () => '' },
    })
    assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
    // a site says the same
    const site = siteWith([form], { centreMaxWidth: centre })
    assert.deepEqual(said(validateSite(site, reg)), [])
  }
  // the label (c1) has nothing of its own to restate, so it writes none; the control (c2) starts from the base padding
  const css = rules(field)
  assert.ok(
    css.includes('@starting-style{:where([data-s-e="on"]) .c2{padding:0px}}'),
    css,
  )
  assert.ok(!/\.c1[^{]*\{[^}]*padding/.test(css), css)
  assert.ok(!/@starting-style\{[^}]*\.c1[,{]/.test(css), css)
})

test('a field whose open look changes padding and a label key plays both: the label starts from its opacity and the control from its padding', () => {
  const field = n('f', 'field', {
    required: false,
    props: { key: 'k', label: 'K' },
    style: {
      base: {
        hidden: true,
        opacity: 0,
        padding: [0, 0, 0, 0],
        transition: MS('all', { opening: true }),
      },
      when: showWhen({ opacity: 1, padding: [8, 8, 8, 8] }),
    },
  })
  const css = rules(field)
  assert.ok(
    css.includes(
      '@starting-style{:where([data-s-e="on"]) .c1,.c1:where([data-s-e="on"]){opacity:0}}',
    ),
    css,
  )
  assert.ok(
    css.includes('@starting-style{:where([data-s-e="on"]) .c2{padding:0px}}'),
    css,
  )
  // a field with no opening writes neither
  const plain = rules(
    n('f', 'field', {
      required: false,
      props: { key: 'k', label: 'K' },
      style: {
        base: { hidden: true, opacity: 0, padding: [0, 0, 0, 0] },
        when: showWhen({ opacity: 1, padding: [8, 8, 8, 8] }),
      },
    }),
  )
  assert.ok(!plain.includes('@starting-style'), plain)
})

test('a layer that writes a transition-property only for a follow lag holds display too', () => {
  const css = rules(
    n('d', 'column', {
      style: {
        base: {
          hidden: true,
          opacity: 0,
          transition: MS('opacity', { opening: true }),
        },
        hover: { follow: { x: 8, lag: 0.2 } },
        when: showWhen({ opacity: 1, follow: { x: 4, lag: 0.5 } }),
      },
    }),
  )
  assert.ok(
    css.includes(
      '.c1:where(:hover){translate:calc(var(--pdx,0)*8px) calc(var(--pdy,0)*0px);transition-property:translate,display;transition-duration:140ms;transition-timing-function:ease-out;transition-delay:0ms}',
    ),
    css,
  )
  assert.ok(
    css.includes(
      '{opacity:1;translate:calc(var(--pdx,0)*4px) calc(var(--pdy,0)*0px);transition-property:translate,display;transition-duration:350ms;',
    ),
    css,
  )
  // on a layer the held names come from `--s-hold`, which the base rule writes because some layer has a list of its own
  const dlg = rules(
    n('d', 'box', {
      props: { layer: 'dialog' },
      style: {
        base: { opacity: 0, transition: MS('opacity', { opening: true }) },
        open: { opacity: 1 },
        hover: { follow: { x: 8, lag: 0.2 } },
      },
    }),
  )
  assert.ok(
    dlg.includes(
      '@supports (overlay:auto){.c1{transition-property:opacity,display,overlay;transition-behavior:allow-discrete;--s-hold:,display,overlay}}' +
        FADE +
        '.c1:where(:hover){translate:calc(var(--pdx,0)*8px) calc(var(--pdy,0)*0px);transition-property:translate var(--s-hold,);',
    ),
    dlg,
  )
})

test('a width layer that sets part of a transform writes the open look again in its block, live and in the editor, and only beside an open transform', () => {
  const css = (style: Node['style'], mode: 'live' | 'edit' = 'live') => {
    const r = compilePage(
      siteWith([
        {
          ...node('d', 'box', [text('t', 'x')]),
          props: { layer: 'dialog', labelledBy: 't' },
          style,
        },
      ]),
      'home',
      { registry: sampleRegistry(), mode },
    )
    assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
    return r.css
  }
  const px = (n: number) => ({ n, unit: 'px' as const })
  const phone = { move: { x: px(0), y: px(40) } }
  const both = { base: { scale: 0.95 }, open: { scale: 1 }, phone }
  const rule = (site: string) =>
    new RegExp(
      `:where\\(\\.s-site--${site}\\) \\.(c\\w+)\\{transform:([^}]*)\\}:where\\(\\.s-site--${site}\\) \\.\\1:where\\(\\[open\\], :popover-open\\)\\{transform:([^}]*)\\}`,
    )
  for (const [mode, site] of [
    ['live', 'live'],
    ['edit', 'phone'],
  ] as const) {
    const m = rule(site).exec(css(both, mode))
    assert.ok(m, mode)
    assert.match(m[2]!, /0\.95/)
    assert.doesNotMatch(m[3]!, /0\.95/)
    assert.match(m[3]!, /40px/)
  }
  assert.doesNotMatch(css({ ...both, open: { bg: 'bg' } }), rule('live'))
})

test('a width layer writes the open transform again only where its own rule would replace a part of it', () => {
  const again = (style: Node['style']) => {
    const r = compilePage(
      siteWith([
        {
          ...node('d', 'box', [text('t', 'x')]),
          props: { layer: 'dialog', labelledBy: 't' },
          style,
        },
      ]),
      'home',
      { registry: sampleRegistry(), mode: 'live' },
    )
    assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
    return /s-site--live\) \.c\w+:where\(\[open\]/.test(r.css)
  }
  const px = { n: 40, unit: 'px' as const }
  const zero = { n: 0, unit: 'px' as const }
  const move = { move: { x: zero, y: px } }
  const origin = { origin: 'top' as const }
  assert.equal(again({ open: { scale: 1 }, phone: origin }), false)
  assert.equal(
    again({ base: { scale: 0.95 }, open: origin, phone: move }),
    false,
  )
  // the layer restates the base's transform, or its origin, so the open one is needed
  assert.equal(
    again({ base: { scale: 0.95 }, open: { scale: 1 }, phone: origin }),
    true,
  )
  assert.equal(
    again({ base: { origin: 'left' }, open: origin, phone: move }),
    true,
  )
})
