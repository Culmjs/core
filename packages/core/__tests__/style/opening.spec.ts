import assert from 'node:assert/strict'
import { test } from 'node:test'
import { type Look, type Node } from '../../src/document/index.ts'
import { compileSurface } from '../../src/compile/index.ts'
import { compileStyles } from '../../src/compile/styles.ts'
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
import { compileSubtree } from '../../src/compile/index.ts'
import { node, sampleRegistry, siteWith, text } from '../kit.ts'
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
const rules = (...children: Node[]) => sheet(...children).rules
const MS = (what: string, extra = {}) =>
  ({ what, ms: 200, ease: 'smooth', ...extra }) as never
const SMOOTH = 'cubic-bezier(0.4,0,0.2,1)'
const TIMING = `transition-duration:200ms;transition-timing-function:${SMOOTH};transition-delay:0ms`
const REDUCE =
  '@media (prefers-reduced-motion: reduce){:where(.s-site) *{transition:none!important}}'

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
    '{"what":"colour"|"transform"|"opacity"|"size"|"all","ms":0 to 2000,"ease":"smooth"|"out"|"in-out"|"spring"|"linear","delay"?:0 to 2000,"opening"?:true}'
  assert.equal(PROPS.transition.forms, forms)
  for (const bad of [false, 1, 'yes', null, {}, [true]])
    assert.deepEqual(
      check(MS('all', { opening: bad })),
      [
        `style.base.transition has a value that is not allowed; it takes ${hint('transition')}`,
      ],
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

test('opening is accepted on a layer, a details and a block a state shows and hides', () => {
  const layer = { base: { transition: MS('all', { opening: true }) } }
  assert.deepEqual(at('box', { layer: 'dialog' }, layer), [])
  assert.deepEqual(at('box', { layer: 'popover-auto' }, layer), [])
  assert.deepEqual(at('details', { summary: 'Q' }, layer), [])
  const when = (hidden: boolean) => ({
    ...layer,
    when: [{ state: 'e', is: 'on', decl: { hidden } }],
  })
  const state = [{ name: 'e', values: 'on-off', initial: 'off' }]
  for (const hidden of [true, false])
    assert.deepEqual(
      at('column', {}, when(hidden), { state, children: [] }),
      [],
      String(hidden),
    )
})

test("opening on a block that has none of the three is refused at style.base.transition, with the note's sentence", () => {
  const style = { base: { transition: MS('all', { opening: true }) } }
  for (const kind of ['box', 'text', 'column', 'button', 'image'])
    assert.deepEqual(
      at(
        kind,
        kind === 'text' ? { level: 'p', runs: [{ text: 'a' }] } : {},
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
      { state: [{ name: 'e', values: 'on-off', initial: 'off' }] },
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
    'phone',
  ] as const)
    assert.deepEqual(
      at('details', { summary: 'Q' }, { base: {}, [layer]: t }).filter(x =>
        String(x[1]).startsWith('style'),
      ),
      layer === 'focus'
        ? [['x', 'style.focus', 'Its style.focus does not apply to details.']]
        : [['x', `style.${layer}.transition`, SAY]],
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
      { state: [{ name: 'e', values: 'on-off', initial: 'off' }] },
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

test("a dialog: the starting rule restates the base of the open layer's keys, and a layer closes only where overlay is known", () => {
  assert.equal(
    rules(dialog(true)),
    '.c0{display:grid;grid-auto-rows:minmax(24px,auto);position:relative;isolation:isolate}.c0{grid-template-columns:repeat(24,minmax(0,1fr))}' +
      `.c1{opacity:0;transform:scale(0.95);transition-property:all;${TIMING}}` +
      '.c1:where([open], :popover-open){opacity:1;transform:scale(1)}' +
      '@starting-style{.c1:where([open], :popover-open){opacity:0;transform:scale(0.95)}}' +
      '@supports (overlay:auto){.c1{transition-property:all,display,overlay;transition-behavior:allow-discrete}}' +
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
    r.includes(
      '@starting-style{.c1:where([open], :popover-open){opacity:0}}@supports (overlay:auto){.c1{transition-property:opacity,display,overlay;transition-behavior:allow-discrete}}',
    ),
    r,
  )
  // no key of the open layer has a base value: no starting rule, and the closing half is still written
  const none = rules(
    n('d', 'box', {
      props: { layer: 'dialog' },
      style: {
        base: { transition: MS('opacity', { opening: true }) },
        open: { opacity: 1 },
      },
    }),
  )
  assert.ok(!none.includes('@starting-style'), none)
  assert.ok(none.includes('@supports (overlay:auto){'), none)
})

test('a details slides its content, before the fold rules, and only where the browser can and the visitor has not asked for less motion', () => {
  const slide = `@media (prefers-reduced-motion:no-preference){@supports selector(::details-content){.c1{interpolate-size:allow-keywords}.c1::details-content{display:flow-root;height:0;overflow:clip;transition:height 200ms ${SMOOTH} 0ms,content-visibility 200ms allow-discrete}.c1[open]::details-content{height:auto}}}`
  assert.equal(
    rules(details(true)),
    '.c0{display:grid;grid-auto-rows:minmax(24px,auto);position:relative;isolation:isolate}.c0{grid-template-columns:repeat(24,minmax(0,1fr))}' +
      `.c1{transition-property:all;${TIMING}}` +
      slide +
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
      '.c1::details-content{display:flow-root;height:0;overflow:clip;transition:height 120ms cubic-bezier(0,0,0.2,1) 30ms,content-visibility 120ms allow-discrete}',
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
      `.c1{opacity:0;display:none;transition-property:opacity;${TIMING};display:none}` +
      ':where([data-s-e="on"]) .c1,.c1:where([data-s-e="on"]){opacity:1}' +
      '.c1{transition-property:opacity,display;transition-behavior:allow-discrete}' +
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
        '@starting-style{:root[data-v-menu="open"] .c1{transform:scale(0.9)}}',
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
      '.c1{transition-property:all,display;transition-behavior:allow-discrete}@starting-style{:where([data-s-e="on"]) .c1,.c1:where([data-s-e="on"]){opacity:0}}',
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
        state: [{ name: 'e', values: 'on-off', initial: 'off' }],
        children: [f],
      }),
      reg,
    ).map(p => [p.nodeId, p.path])
  const t = { transition: MS('all', { opening: true }) }
  assert.deepEqual(
    form(
      field({
        base: { hidden: true, ...t },
        when: [{ state: 'e', is: 'on', decl: { hidden: false } }],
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
  assert.equal((r.match(/@starting-style/g) ?? []).length, 1)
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
    /@media \(prefers-reduced-motion:no-preference\)\{@supports selector\(::details-content\)\{\.\w+\{interpolate-size:allow-keywords\}\.\w+::details-content\{display:flow-root;height:0;overflow:clip;transition:height 200ms cubic-bezier\(0\.4,0,0\.2,1\) 0ms,content-visibility 200ms allow-discrete\}\.\w+\[open\]::details-content\{height:auto\}\}\}/.test(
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
    '::details-content{display:flow-root;height:0;overflow:clip;transition:height 200ms cubic-bezier(0,0,0.2,1) 0ms,content-visibility 200ms allow-discrete}',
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

test('an instance override that puts opening on a part that cannot open is refused at the override, and on one that can it is taken', () => {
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
    ).map(p => [p.nodeId, p.path])
  const style = { base: { transition: MS('all', { opening: true }) } }
  assert.deepEqual(at({ title: { style } }), [['i1', 'overrides.title']])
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
    }).filter(x => x[1] === 'overrides.title'),
    [],
  )
  // and in a layer but base it is refused as on a block
  assert.deepEqual(
    at({
      acc: { style: { hover: { transition: MS('all', { opening: true }) } } },
    }),
    [['i1', 'overrides.acc']],
  )
})

test("the editor's subtree keeps the starting rule in the node's own css, not in the css no node owns", () => {
  const doc = siteWith([
    {
      ...node('wrap', 'column', [
        {
          ...node('sh', 'column', [text('s1', 'Shown')]),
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
        },
      ]),
      state: [{ name: 'e', values: 'on-off', initial: 'off' }],
    },
  ])
  const r = compileSubtree(doc, 'home', 'sh', { registry: sampleRegistry() })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  assert.ok(r.css.includes('@starting-style{'), r.css)
  assert.ok(!r.pageCss.includes('@starting-style'), r.pageCss)
})
