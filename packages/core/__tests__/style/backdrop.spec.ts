import assert from 'node:assert/strict'
import { test } from 'node:test'
import { type Look, type Node } from '../../src/document/index.ts'
import { KINDS } from '../../src/document/kinds.ts'
import { compilePage, compileSurface } from '../../src/compile/index.ts'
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
import { node, sampleRegistry } from '../kit.ts'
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
const sheet = (
  mode: 'live' | 'edit',
  more: object,
  ...children: Node[]
): { css: string; rules: string } =>
  compileStyles(
    { id: 'root', kind: 'free', name: 'P', slot: {}, children } as Node,
    {
      look,
      mode,
      style: { fileUrl: () => undefined, fontFamily: () => 'x' },
      ...more,
    },
  )
const rules = (...children: Node[]) => sheet('live', {}, ...children).rules
const MS = (what: string, extra = {}) =>
  ({ what, ms: 200, ease: 'smooth', ...extra }) as never
const SMOOTH = 'cubic-bezier(0.4,0,0.2,1)'
const TIMING = `transition-duration:200ms;transition-timing-function:${SMOOTH};transition-delay:0ms`
const REDUCE =
  '@media (prefers-reduced-motion: reduce){:where(.s-site) *{transition:none!important}}'
/** What a dialog with opening writes for its backdrop, after the hold of its own transition. */
const FADE =
  `@media (prefers-reduced-motion:no-preference){.c1::backdrop{opacity:0;transition-property:opacity;transition-duration:inherit;transition-timing-function:inherit;transition-delay:inherit}` +
  '@supports (overlay:auto){.c1::backdrop{transition-property:opacity,display,overlay;transition-behavior:allow-discrete}}' +
  '.c1[open]::backdrop{opacity:1}@starting-style{.c1[open]::backdrop{opacity:0}}}'
const HOLD =
  '@supports (overlay:auto){.c1{transition-property:all,display,overlay;transition-behavior:allow-discrete}}'

const dialog = (base: object = {}, opening = true, over: object = {}): Node =>
  n('d', 'box', {
    props: { layer: 'dialog' },
    style: {
      base: {
        opacity: 0,
        scale: 0.95,
        transition: MS('all', opening ? { opening: true } : {}),
        ...base,
      },
      open: { opacity: 1, scale: 1 },
      ...over,
    },
  })
const PANEL = `.c1{opacity:0;transform:scale(0.95);transition-property:all;${TIMING}}`
const OPEN =
  '.c1:where([open], :popover-open){opacity:1;transform:scale(1)}@starting-style{.c1:where([open], :popover-open){opacity:0;transform:scale(0.95)}}'

// --- the decls

test('backdrop takes a colour in every form a colour takes, or none, and nothing else', () => {
  const check = (v: unknown) =>
    checkStyle('box', { base: { backdrop: v } }).problems
  for (const ok of [
    '#00000080',
    '#000000',
    'ink',
    'brand',
    'none',
    { style: 'scrim' },
  ])
    assert.deepEqual(check(ok), [], JSON.stringify(ok))
  for (const bad of ['red', 'transparent', '', 5, true, null, {}, ['#000000']])
    assert.deepEqual(
      check(bad),
      [
        `style.base.backdrop has a value that is not allowed; it takes ${hint('backdrop')}`,
      ],
      JSON.stringify(bad),
    )
  assert.equal(
    hint('backdrop'),
    'one of brand, ink, bg, muted, line, accent, on-accent, deep, on-deep, accentSoft, a "#rrggbb" or "#rrggbbaa", {"style":"<site colour id>"}, {"style":"<site colour id>","alpha":0 to 1} or {"mix":[{"style":"<id>"},{"style":"<id>"},0 to 100]}, or "none" for no dim, for example "#00000080"',
  )
  // the decl writes nothing in the block's own rule: its rule is the dialog's ::backdrop
  assert.equal(PROPS.backdrop.css(), '')
  assert.equal(PROPS.backdrop.css(), '')
})

test('backdrop is a base-layer decl of the four kinds a layer can be, and a layer or a state refuses it', () => {
  const where = (layer: string) =>
    checkStyle('box', { [layer]: { backdrop: 'none' } }).problems
  assert.deepEqual(where('hover'), [
    'style.hover.backdrop applies on the base layer only',
  ])
  assert.deepEqual(where('dark'), [
    'style.dark.backdrop applies on the base layer only',
  ])
  assert.deepEqual(where('open'), [
    'style.open.backdrop applies on the base layer only',
  ])
  assert.deepEqual(where('darkHover'), [
    'style.darkHover.backdrop applies on the base layer only',
  ])
  assert.deepEqual(
    checkStyle('box', {
      when: [{ state: 'e', is: 'on', decl: { backdrop: 'none' } }],
    }).problems,
    ['style.when[0].decl.backdrop applies on the base layer only'],
  )
  for (const k of ['free', 'box', 'row', 'column'] as const)
    assert.ok(KINDS[k].styles.includes('backdrop'), k)
  for (const k of ['text', 'grid', 'button', 'details', 'image'] as const)
    assert.deepEqual(
      checkStyle(k, { base: { backdrop: 'none' } }).problems,
      [`style.base.backdrop does not apply to ${k}`],
      k,
    )
})

test('maxHeight takes what maxWidth takes, in the layers maxWidth is taken', () => {
  for (const ok of [
    'fit',
    'fill',
    { n: 480, unit: 'px' },
    { n: 85, unit: 'vh' },
    { n: 100, unit: '%' },
    { n: 40, unit: 'ch' },
  ])
    assert.deepEqual(
      checkStyle('box', { base: { maxHeight: ok } }).problems,
      [],
      JSON.stringify(ok),
    )
  for (const bad of [5, 'auto', { n: 2001, unit: 'px' }, { n: 5, unit: 'em' }])
    assert.deepEqual(
      checkStyle('box', { base: { maxHeight: bad } }).problems,
      [
        `style.base.maxHeight has a value that is not allowed; it takes ${hint('maxHeight')}`,
      ],
      JSON.stringify(bad),
    )
  assert.equal(PROPS.maxHeight.forms, PROPS.maxWidth.forms)
  assert.equal(PROPS.maxHeight.css({ n: 85, unit: 'vh' }), 'max-height:85vh')
  for (const layer of ['hover', 'dark', 'tablet', 'phone', 'open'])
    assert.deepEqual(
      checkStyle('box', { [layer]: { maxHeight: { n: 1, unit: 'vh' } } })
        .problems,
      [],
      layer,
    )
  assert.deepEqual(
    checkStyle('box', {
      darkHover: { maxHeight: { n: 1, unit: 'vh' } },
    }).problems,
    [
      'style.darkHover.maxHeight is not allowed: a dark layer of a state changes paint only; set it in style.hover, which applies in dark too',
    ],
  )
  for (const k of ['text', 'image', 'field', 'details'] as const)
    assert.ok(
      KINDS[k].styles.includes('maxHeight') ===
        KINDS[k].styles.includes('maxWidth'),
      k,
    )
})

test('maxHeight is the max-height of the block in every layer, and a dialog takes it in place of the browser clamp', () => {
  const r = rules(
    dialog({ maxHeight: { n: 85, unit: 'vh' } }, false, {
      phone: { maxHeight: { n: 100, unit: 'vh' } },
    }),
  )
  assert.ok(
    r.includes(
      `.c1{max-height:85vh;opacity:0;transform:scale(0.95);transition-property:all;${TIMING}}`,
    ),
    r,
  )
  assert.ok(/max-height:100vh\}/.test(r), r)
})

test("a field's maxHeight goes where its height goes: on the control under centreMaxWidth, on the label otherwise", () => {
  const field = n('f', 'field', {
    props: { input: 'text', label: 'Name', key: 'name' },
    style: {
      base: { height: { n: 40, unit: 'px' }, maxHeight: { n: 60, unit: 'px' } },
    },
  })
  const plain = rules(field)
  assert.ok(plain.includes('max-height:60px'), plain)
  const centred = sheet('live', { centre: true }, field).rules
  // label: no height of any kind; control: both
  assert.ok(!/\.c1\{[^}]*max-height/.test(centred), centred)
  assert.ok(/\.c2\{[^}]*height:40px[^}]*max-height:60px/.test(centred), centred)
})

// --- what the page writes for the backdrop

test('a dialog with a backdrop writes one ::backdrop rule, and nothing in its own rule', () => {
  assert.equal(
    rules(dialog({ backdrop: '#00000080' }, false)),
    '.c0{display:grid;grid-auto-rows:minmax(24px,auto);position:relative;isolation:isolate}.c0{grid-template-columns:repeat(24,minmax(0,1fr))}' +
      '.c1{opacity:0;transform:scale(0.95);transition-property:all;' +
      `${TIMING}}.c1::backdrop{background:#00000080}` +
      '.c1:where([open], :popover-open){opacity:1;transform:scale(1)}' +
      REDUCE,
  )
  assert.ok(
    rules(dialog({ backdrop: 'none' }, false)).includes(
      '.c1::backdrop{background:transparent}',
    ),
  )
  assert.ok(
    rules(dialog({ backdrop: 'ink' }, false)).includes(
      '.c1::backdrop{background:var(--s-ink)}',
    ),
  )
  // two dialogs that differ only in the backdrop do not share a class
  const r = rules(dialog({ backdrop: '#000000' }, false), {
    ...dialog({ backdrop: '#ffffff' }, false),
    id: 'e',
  })
  assert.ok(r.includes('.c1::backdrop{background:#000000}'), r)
  assert.ok(r.includes('.c2::backdrop{background:#ffffff}'), r)
})

test('a dialog with opening and no backdrop fades the browser dim: opacity 0 to 1 on the ::backdrop, over the transition, held and stopped as the panel is', () => {
  assert.equal(
    rules(dialog()),
    '.c0{display:grid;grid-auto-rows:minmax(24px,auto);position:relative;isolation:isolate}.c0{grid-template-columns:repeat(24,minmax(0,1fr))}' +
      PANEL +
      HOLD +
      FADE +
      OPEN +
      REDUCE,
  )
})

test('a backdrop with opening writes its fill first, then the fade, which takes its ms, ease and delay from the dialog', () => {
  const r = rules(
    dialog(
      {
        backdrop: '#00000080',
        transition: {
          what: 'all',
          ms: 350,
          ease: 'out',
          delay: 40,
          opening: true,
        },
      },
      true,
    ),
  )
  assert.ok(r.includes('.c1::backdrop{background:#00000080}' + FADE), r)
  // the dialog's own rule carries the 350 ms the backdrop takes
  assert.ok(
    r.includes(
      'transition-duration:350ms;transition-timing-function:cubic-bezier(0,0,0.2,1);transition-delay:40ms}',
    ),
    r,
  )
  // the backdrop holds no timing of its own
  assert.ok(!/::backdrop\{[^}]*transition-duration:\d/.test(r), r)
  // the fade sits inside the reduced-motion query, so a visitor who asked for less motion has the fill at once
  const fade = r.indexOf(
    '@media (prefers-reduced-motion:no-preference){.c1::backdrop',
  )
  assert.ok(fade > r.indexOf('.c1::backdrop{background:#00000080}'))
  assert.ok(!r.slice(0, fade).includes('.c1::backdrop{opacity'))
})

test('a layer that sets its own transition moves the dialog and takes the backdrop with it: the backdrop writes its fade once, with no timing, and no layer writes it again', () => {
  const r = rules(
    dialog({ backdrop: '#00000080' }, true, {
      phone: { transition: { what: 'all', ms: 80, ease: 'out' } },
      when: [
        {
          state: 'tab',
          is: 'b',
          decl: {
            transition: { what: 'all', ms: 500, ease: 'linear', delay: 20 },
          },
        },
      ],
    }),
  )
  const HOLD_OWN =
    '@supports (overlay:auto){.c1{transition-property:all,display,overlay;transition-behavior:allow-discrete;--s-hold:,display,overlay}}'
  const out = 'cubic-bezier(0,0,0.2,1)'
  assert.equal(
    r,
    '.c0{display:grid;grid-auto-rows:minmax(24px,auto);position:relative;isolation:isolate}.c0{grid-template-columns:repeat(24,minmax(0,1fr))}' +
      PANEL +
      HOLD_OWN +
      '.c1::backdrop{background:#00000080}' +
      FADE +
      OPEN.replace(/@starting-style.*$/, '') +
      ':where([data-s-tab="b"]) .c1,.c1:where([data-s-tab="b"]){transition-property:all var(--s-hold,);transition-duration:500ms;transition-timing-function:linear;transition-delay:20ms}' +
      OPEN.slice(OPEN.indexOf('@starting-style')) +
      `@media (max-width: 600px){:where(.s-site--live) .c1{;transition-property:all var(--s-hold,);transition-duration:80ms;transition-timing-function:${out};transition-delay:0ms}}` +
      REDUCE,
  )
})

test('a popover, a details and a block a state shows write no ::backdrop; a dialog without opening and without backdrop writes none', () => {
  assert.ok(
    !rules({
      ...dialog(),
      props: { layer: 'popover-auto' },
    }).includes('::backdrop'),
  )
  assert.ok(!rules(dialog({}, false)).includes('::backdrop'))
  assert.ok(
    !rules(
      n('d', 'details', {
        props: { summary: 'Q' },
        style: { base: { transition: MS('all', { opening: true }) } },
      }),
    ).includes('::backdrop'),
  )
  // hidden in base and shown by a state, with opening: the hold and the starting rule are written (the control), the dim is not
  const shown = rules(
    n('d', 'column', {
      style: {
        base: {
          hidden: true,
          opacity: 0,
          transition: MS('opacity', { opening: true }),
        },
        when: [{ state: 'e', is: 'on', decl: { hidden: false, opacity: 1 } }],
      },
    }),
  )
  assert.ok(shown.includes('@starting-style'), shown)
  assert.ok(!shown.includes('::backdrop'), shown)
})

test('the fade follows the one plan: a dialog whose opening plays nothing writes no fade, the fill still stands', () => {
  // nothing to play: the open look changes no value base sets (the save check refuses it, compile writes nothing that plays)
  const r = rules(
    n('d', 'box', {
      props: { layer: 'dialog' },
      style: {
        base: {
          backdrop: '#00000080',
          transition: MS('all', { opening: true }),
        },
        open: { opacity: 1 },
      },
    }),
  )
  assert.ok(r.includes('.c1::backdrop{background:#00000080}'), r)
  assert.ok(!r.includes('opacity:0;transition-property:opacity'), r)
  assert.ok(!r.includes('starting-style'), r)
})

test('the editor writes no ::backdrop (a layer is drawn in place), and a measured page writes what a live one does', () => {
  const d = dialog({ backdrop: '#00000080' })
  assert.ok(!sheet('edit', {}, d).rules.includes('::backdrop'))
  assert.equal(
    sheet('live', { still: true }, d).rules,
    sheet('live', {}, d).rules,
  )
  assert.ok(sheet('live', { still: true }, d).rules.includes(FADE))
})

test('a backdrop that names a style id points at its variable, which the page declares with its dark value', () => {
  const styles = {
    colors: [
      { id: 'scrim', name: 'Scrim', value: '#112233', darkValue: '#445566' },
    ],
    text: [],
    space: { xs: 4, s: 8, m: 12, l: 20, xl: 32, '2xl': 48 },
    shadows: [],
  }
  const r = sheet('live', { styles }, dialog({ backdrop: { style: 'scrim' } }))
  // the variable reaches ::backdrop by inheritance from the dialog, so the light value is the fallback where a browser has none
  assert.ok(
    r.rules.includes('.c1::backdrop{background:var(--s-c-scrim,#112233)}'),
    r.rules,
  )
  // no other colour's text changes: the same style id on a block's colour is the bare variable
  const other = sheet(
    'live',
    { styles },
    n('t', 'text', {
      props: { level: 'p', runs: [{ text: 'a' }] },
      style: { base: { color: { style: 'scrim' } } },
    }),
  )
  assert.ok(other.rules.includes('color:var(--s-c-scrim)'), other.rules)
  assert.ok(!other.rules.includes('var(--s-c-scrim,'), other.rules)
  assert.ok(other.css.includes('--s-c-scrim:#112233'), other.css)
  assert.ok(
    r.css.includes('.s-site{') && r.css.includes('--s-c-scrim:#112233'),
    r.css,
  )
  assert.ok(
    r.css.includes('.s-site.s-scheme-dark{') &&
      /\.s-site\.s-scheme-dark\{[^}]*--s-c-scrim:#445566/.test(r.css),
    r.css,
  )
  assert.ok(
    /@media \(prefers-color-scheme: dark\)\{\.s-site\.s-scheme-auto\{[^}]*--s-c-scrim:#445566/.test(
      r.css,
    ),
    r.css,
  )
  // a style the site does not have is a problem of the save check, as for every colour
  assert.deepEqual(
    checkStyle(
      'box',
      { base: { backdrop: { style: 'nope' } } },
      { colors: [], shadows: [] },
    ).problems,
    ['style.base uses a colour style "nope" the site does not have'],
  )
})

// --- validation

const heading = n('hd', 'text', {
  props: { level: 'h2', runs: [{ text: 'Title' }] },
})
const closeBtn = (opens = 'x', id = 'cb') =>
  n(id, 'button', {
    props: { label: 'Close', command: 'close', opens },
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
      ...(props && (props as { layer?: string }).layer === 'dialog'
        ? {
            children:
              kind === 'free'
                ? [
                    { ...heading, slot: fs() },
                    { ...closeBtn(), slot: fs() },
                  ]
                : [heading, closeBtn()],
          }
        : {}),
      ...more,
    }),
    reg,
  ).map(p => [p.nodeId, p.path, p.message])

const DIALOG_ONLY =
  'Its backdrop paints the dim behind a dialog, so it applies to a dialog layer only: remove it, or make the block a dialog.'
const CLOSEDBY_ONLY =
  'Its closedBy says how a visitor closes a dialog, so it applies to a dialog layer only: remove it, or make the block a dialog.'
const TRAP =
  'A dialog with closedBy none cannot be closed by a visitor, since Escape does nothing: give the dialog a button that closes it and is never hidden or disabled (a button whose command is close, pointing at the dialog), or use closerequest.'

test('a backdrop on a dialog is accepted; on a popover or a block with no layer it is refused at style.base.backdrop', () => {
  const style = { base: { backdrop: '#00000080' } }
  assert.deepEqual(at('box', { layer: 'dialog' }, style), [])
  assert.deepEqual(
    at('box', { layer: 'dialog' }, { base: { backdrop: 'none' } }),
    [],
  )
  for (const props of [
    {},
    { layer: 'popover-auto' },
    { layer: 'popover-manual' },
  ])
    assert.deepEqual(
      at('box', props, style),
      [['x', 'style.base.backdrop', DIALOG_ONLY]],
      JSON.stringify(props),
    )
  for (const kind of ['free', 'row', 'column'])
    assert.deepEqual(at(kind, {}, style), [
      ['x', 'style.base.backdrop', DIALOG_ONLY],
    ])
  assert.deepEqual(at('free', { layer: 'dialog' }, style), [])
})

const dlgPart = (extra: object = {}): Node =>
  ({
    ...node('dlg', 'box', [{ ...heading, id: 'hd1' } as Node]),
    props: { layer: 'dialog' },
    ...extra,
  }) as Node

test('a part of a component is judged where it is used: a backdrop on a dialog part stands, one a master or an override gives a plain part is refused at the instance', () => {
  const verdict = (master: Node, instance: object = {}) =>
    validateSite(withComps([using(instance)], comp('card', master)), reg)
      .filter(p => /backdrop/.test(`${p.path}`))
      .map(p => [p.nodeId, p.path, p.message])
  const style = { base: { backdrop: '#00000080' } }
  const root = (...kids: Node[]) =>
    node('root', 'box', [txt('title'), txt('badge'), ...kids])
  // an override that gives the dialog part a backdrop
  assert.deepEqual(
    verdict(root(dlgPart()), { overrides: { dlg: { style } } }),
    [],
  )
  // the master gives it one
  assert.deepEqual(verdict(root(dlgPart({ style }))), [])
  // a part that is no dialog, given one by the master
  const plain = {
    ...node('pln', 'box', [txt('x1')]),
    style,
  } as Node
  assert.deepEqual(verdict(root(plain)), [
    ['i1', 'parts.pln.style.base.backdrop', DIALOG_ONLY],
  ])
  // and by an override
  assert.deepEqual(
    verdict(root({ ...plain, style: undefined } as Node), {
      overrides: { pln: { style } },
    }),
    [['i1', 'parts.pln.style.base.backdrop', DIALOG_ONLY]],
  )
})

test('closedBy takes any, closerequest or none on a dialog; a wrong word or a block that is no dialog is refused at props.closedBy', () => {
  for (const v of ['any', 'closerequest'])
    assert.deepEqual(
      at('box', { layer: 'dialog', closedBy: v }, undefined),
      [],
      v,
    )
  for (const bad of ['all', 'Any', '', 1, true])
    assert.deepEqual(
      at('box', { layer: 'dialog', closedBy: bad }, undefined),
      [['x', 'props.closedBy', 'Its closedBy is not one of the choices.']],
      JSON.stringify(bad),
    )
  for (const props of [
    { closedBy: 'any' },
    { layer: 'popover-auto', closedBy: 'any' },
    { layer: 'popover-manual', closedBy: 'closerequest' },
  ])
    assert.deepEqual(
      at('box', props, undefined),
      [['x', 'props.closedBy', CLOSEDBY_ONLY]],
      JSON.stringify(props),
    )
  assert.deepEqual(
    at('text', { closedBy: 'any' }, undefined).map(x => x[1]),
    ['props.closedBy'],
  )
  assert.deepEqual(KINDS.box.props.closedBy, {
    type: 'select',
    options: ['any', 'closerequest', 'none'],
  })
})

const none = { layer: 'dialog', closedBy: 'none' }
/** A `closedBy: none` dialog `x` holding `children`, beside `page`: what the site says about it. */
const make = (children: unknown[], ...page: unknown[]) =>
  validateSite(
    put(
      {
        id: 'x',
        kind: 'box',
        name: 'x',
        slot: fs(),
        props: none,
        children: [heading, ...children],
      },
      ...page,
    ),
    reg,
  ).map(p => [p.nodeId, p.path, p.message])
const trap = [['x', 'props.closedBy', TRAP]]

test('closedBy none is refused unless the dialog holds a button that closes it: a command or a click trigger, drawn, pointing at this dialog', () => {
  const other = n('other', 'box', {
    slot: fs(),
    props: { layer: 'dialog' },
    children: [{ ...heading, id: 'hd2' }],
  })
  assert.deepEqual(make([]), trap)
  assert.deepEqual(make([closeBtn()]), [])
  // a click trigger that closes it is the same command
  assert.deepEqual(
    make([
      n('cb', 'button', {
        props: { label: 'Close' },
        on: [{ on: 'click', do: { close: 'x' } }],
      }),
    ]),
    [],
  )
  // deeper in the dialog
  assert.deepEqual(make([n('wrap', 'column', { children: [closeBtn()] })]), [])
  // a button that opens it, or that closes another dialog, is no way out
  assert.deepEqual(
    make(
      [
        n('cb', 'button', {
          props: { label: 'Open', command: 'show-modal', opens: 'x' },
        }),
        n('cb2', 'button', {
          props: { label: 'Close', command: 'close', opens: 'other' },
        }),
      ],
      other,
    ),
    trap,
  )
  // a button hidden on every layout draws nothing
  assert.deepEqual(
    make([
      {
        ...closeBtn(),
        hide: { desktop: true, tablet: true, phone: true },
      },
    ]),
    trap,
  )
  // a close button outside the dialog is no way out of a modal: the page behind it is inert
  assert.deepEqual(make([], { ...closeBtn(), slot: fs() }), trap)
  // any and closerequest have Escape
  assert.deepEqual(
    at('box', { layer: 'dialog', closedBy: 'closerequest' }, undefined),
    [],
  )
})

test('a close button counts only when a visitor can always reach it: never hidden on a layout, in a state or by style, and in no other layer', () => {
  const btn = (extra: object = {}) => ({ ...closeBtn(), ...extra })
  const hid = (layer: string, hidden = true) =>
    btn({ style: { [layer]: { hidden } } })
  // a block around the button holds the state its `when` reads
  const when = (decl: object, base?: object) =>
    n('held', 'column', {
      state: [{ name: 'tab', values: ['a', 'b'], initial: 'a' }],
      children: [
        btn({
          style: {
            ...(base ? { base } : {}),
            when: [{ state: 'tab', is: 'b', decl }],
          },
        }),
      ],
    })
  const refused: [string, unknown][] = [
    ['hide on phone', btn({ hide: { phone: true } })],
    ['hide on tablet', btn({ hide: { tablet: true } })],
    ['hide on desktop', btn({ hide: { desktop: true } })],
    ['base hidden', hid('base')],
    ['phone hidden', hid('phone')],
    ['tablet hidden', hid('tablet')],
    ['dark hidden', hid('dark')],
    ['hover hidden', hid('hover')],
    ['md hidden', hid('md')],
    [
      'an atWidth entry hides it',
      n('wrap', 'column', {
        style: { base: { queryWidth: true } },
        children: [
          btn({ style: { atWidth: [{ min: 120, decl: { hidden: true } }] } }),
        ],
      }),
    ],
    [
      'a has entry hides it',
      n('wrap', 'column', {
        children: [
          txt('beside'),
          btn({ style: { has: [{ before: 'text', decl: { hidden: true } }] } }),
        ],
      }),
    ],
    [
      'a has entry that does not match leaves it hidden',
      btn({
        style: {
          base: { hidden: true },
          has: [{ before: 'image', decl: { hidden: false } }],
        },
      }),
    ],
    [
      'a when decl shows it, base hides it',
      when({ hidden: false }, { hidden: true }),
    ],
    ['a when decl hides it', when({ hidden: true })],
    [
      'the parent is hidden on a layout',
      n('wrap', 'column', { hide: { phone: true }, children: [closeBtn()] }),
    ],
    [
      'the parent is hidden by style',
      n('wrap', 'column', {
        style: { base: { hidden: true } },
        children: [closeBtn()],
      }),
    ],
    // with the field empty the block is not drawn, so a button under a condition is no way out
    [
      'a showIf on the button',
      btn({ showIf: { from: 'site', field: 'title' } }),
    ],
    [
      'a showIfAny on the button',
      btn({
        showIfAny: [
          { from: 'site', field: 'title' },
          { from: 'site', field: 'tagline' },
        ],
      }),
    ],
    [
      'a showIf on a block above the button',
      n('wrap', 'column', {
        showIf: { from: 'site', field: 'title' },
        children: [closeBtn()],
      }),
    ],
    // no rows, no button: a repeat draws one copy of what is inside per row
    [
      'the button is in a row of a repeat',
      n('rows', 'list', {
        repeat: { source: 'projects' },
        children: [n('row', 'box', { children: [closeBtn()] })],
      }),
    ],
    [
      'a nested popover',
      n('pop', 'box', {
        props: { layer: 'popover-auto' },
        children: [closeBtn()],
      }),
    ],
    [
      'a nested dialog',
      n('inner', 'box', {
        props: { layer: 'dialog' },
        children: [heading && { ...heading, id: 'hd2' }, closeBtn()],
      }),
    ],
  ]
  for (const [what, child] of refused)
    assert.deepEqual(make([child]), trap, what)
  // a has entry is the base layer where it matches, and nothing where it does not
  const beside = (style: object) =>
    n('wrap', 'column', { children: [txt('beside'), btn({ style })] })
  assert.deepEqual(
    make([beside({ has: [{ before: 'image', decl: { hidden: true } }] })]),
    [],
  )
  assert.deepEqual(
    make([
      beside({
        base: { hidden: true },
        has: [{ before: 'text', decl: { hidden: false } }],
      }),
    ]),
    [],
  )
  // a live list is a repeat whose rows the page fetches: with none, no button
  const liveRows = n('rows', 'list', {
    repeat: { source: 'projects' },
    live: { source: 'read', load: 'view' },
    children: [n('row', 'box', { children: [closeBtn()] })],
  })
  assert.deepEqual(
    validateSite(
      {
        ...put({
          id: 'x',
          kind: 'box',
          name: 'x',
          slot: fs(),
          props: none,
          children: [heading, liveRows],
        }),
        backends: [{ name: 'api', url: 'https://api.example.com' }],
        liveSources: [{ name: 'read', backend: 'api', path: '/r' }],
      },
      reg,
    ).map(p => [p.nodeId, p.path, p.message]),
    trap,
    'a live list',
  )
  // one that is hidden is no help beside one that is not: the plain one counts
  assert.deepEqual(
    make([btn({ hide: { phone: true } }), closeBtn('x', 'cb2')]),
    [],
  )
  // reachable by keyboard one step away: a details, and a layer that only says it is shown
  assert.deepEqual(
    make([
      n('det', 'details', {
        props: { summary: 'More' },
        children: [closeBtn()],
      }),
    ]),
    [],
  )
  assert.deepEqual(make([closeBtn()]), [])
  assert.deepEqual(make([hid('base', false)]), [])
  // a tab panel is hidden in base and shown by a `when`: any one hiding disqualifies, so a close button inside one is refused (the stated limit)
  assert.deepEqual(
    make([
      n('held', 'column', {
        state: [{ name: 'tab', values: ['a', 'b'], initial: 'a' }],
        children: [
          n('tl', 'row', {
            props: { tabs: 'list' },
            children: [
              n('tb', 'button', {
                props: { label: 'a', tabs: 'tab' },
                on: [{ on: 'click', do: { set: 'tab', to: 'a' } }],
              }),
            ],
          }),
          n('panel', 'box', {
            props: { tabs: 'panel' },
            style: {
              base: { hidden: true },
              when: [{ state: 'tab', is: 'a', decl: { hidden: false } }],
            },
            children: [closeBtn()],
          }),
        ],
      }),
    ]),
    trap,
    'a tab panel',
  )
})

test('a close button an instance hides with its override is not counted, and the same button shown is', () => {
  const dlg = (...children: Node[]) =>
    ({
      ...node('dlg', 'box', [{ ...heading, id: 'hd1' } as Node, ...children]),
      props: { layer: 'dialog', closedBy: 'none' },
    }) as Node
  const root = (...kids: Node[]) =>
    node('root', 'box', [txt('title'), txt('badge'), ...kids])
  const verdict = (instance: object) =>
    validateSite(
      withComps(
        [using(instance)],
        comp('card', root(dlg(closeBtn('dlg', 'cb')))),
      ),
      reg,
    )
      .filter(p => /closedBy/.test(`${p.path}`))
      .map(p => [p.nodeId, p.path, p.message])
  assert.deepEqual(verdict({}), [])
  assert.deepEqual(verdict({ overrides: { cb: { hide: { phone: true } } } }), [
    ['i1', 'parts.dlg.props.closedBy', TRAP],
  ])
  assert.deepEqual(
    verdict({ overrides: { cb: { style: { base: { hidden: true } } } } }),
    [['i1', 'parts.dlg.props.closedBy', TRAP]],
  )
})

test('the trap rule judges the composed tree: a close button an instance brings counts, a dialog of a component with none is refused where it is used', () => {
  const dlg = (...children: Node[]) =>
    ({
      ...node('dlg', 'box', [{ ...heading, id: 'hd1' } as Node, ...children]),
      props: { layer: 'dialog', closedBy: 'none' },
    }) as Node
  const verdict = (master: Node) =>
    validateSite(withComps([using()], comp('card', master)), reg)
      .filter(p => /closedBy/.test(`${p.path}`))
      .map(p => [p.nodeId, p.path, p.message])
  const root = (...kids: Node[]) =>
    node('root', 'box', [txt('title'), txt('badge'), ...kids])
  // the component's own dialog holds its close button: the instance points its `opens` at the new id
  assert.deepEqual(verdict(root(dlg(closeBtn('dlg', 'cb')))), [])
  // without one: refused where the dialog is used
  assert.deepEqual(verdict(root(dlg())), [
    ['i1', 'parts.dlg.props.closedBy', TRAP],
  ])
  // a component that nothing uses is not judged
  assert.deepEqual(
    validateSite(withComps([], comp('card', root(dlg()))), reg).filter(p =>
      /closedBy/.test(`${p.path}`),
    ),
    [],
  )
})

// --- the attribute

const pageHtml = (d: Node, mode: 'live' | 'edit' = 'live') => {
  const r = compilePage(put({ ...d, slot: fs() } as never), 'home', {
    registry: sampleRegistry(),
    mode,
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r.html
}
const withHeading = (d: Node): Node => ({
  ...d,
  children: [heading, closeBtn('d')],
})

test('closedBy writes the attribute on the dialog; with no prop nothing is written; the editor draws the layer in place and writes none', () => {
  const props = (closedBy?: string) => ({
    layer: 'dialog',
    ...(closedBy === undefined ? {} : { closedBy }),
  })
  for (const v of ['any', 'closerequest', 'none'])
    assert.ok(
      new RegExp(`<dialog[^>]* closedby="${v}"`).test(
        pageHtml(withHeading(n('d', 'box', { props: props(v) }))),
      ),
      v,
    )
  assert.ok(
    !/closedby/.test(pageHtml(withHeading(n('d', 'box', { props: props() })))),
  )
  const edit = pageHtml(
    withHeading(n('d', 'box', { props: props('any') })),
    'edit',
  )
  assert.ok(!/closedby/.test(edit), edit)
  assert.ok(!/<dialog/.test(edit), edit)
})

// --- the decl schemas

test('the decl schemas hold backdrop and maxHeight', () => {
  assert.deepEqual(DECL_SCHEMAS.maxHeight, DECL_SCHEMAS.maxWidth)
  const s = DECL_SCHEMAS.backdrop as { anyOf: Record<string, unknown>[] }
  assert.ok(
    s.anyOf.some(
      x =>
        (x.enum as string[] | undefined)?.includes('none') ||
        x.const === 'none',
    ),
  )
  assert.ok(JSON.stringify(s).includes('#[0-9a-fA-F]{6}'))
})

// --- a surface

test('a surface takes maxHeight as it takes maxWidth, and refuses a dialog with its backdrop and closedBy under surface.overlay', () => {
  const doc = surfaceDoc(
    n('col', 'column', {
      style: { base: { maxHeight: { n: 240, unit: 'px' } } },
      children: [
        n('t', 'text', { props: { level: 'p', runs: [{ text: 'a' }] } }),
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
  assert.ok(/\.\w+\{[^}]*max-height:240px/.test(r.css), r.css)
  const refused = found(
    surfaceDoc(
      n('dlg', 'box', {
        props: { layer: 'dialog', closedBy: 'any' },
        style: { base: { backdrop: '#00000080' } },
        children: [
          n('t', 'text', { props: { level: 'p', runs: [{ text: 'a' }] } }),
        ],
      }),
    ),
  )
  assert.deepEqual(
    refused.map(x => x[1]).filter(x => x === 'surface.overlay'),
    ['surface.overlay'],
  )
  // a backdrop on a block that is no dialog is refused on a surface by the same sentence as on a site
  const plain = validateSite(
    surfaceDoc(
      n('b', 'box', {
        style: { base: { backdrop: '#00000080' } },
        children: [
          n('t', 'text', { props: { level: 'p', runs: [{ text: 'a' }] } }),
        ],
      }),
    ),
    surfaceRegistry(),
    PROFILE,
  ).map(p => [p.nodeId, p.path, p.message])
  assert.deepEqual(plain, [['b', 'style.base.backdrop', DIALOG_ONLY]])
})

test('the attribute spelled in lower case is no setting of a block: the prop is closedBy, as labelledBy is, and the answer names it', () => {
  const said = (kind: string, prop: string, more = '') => [
    [
      'x',
      `props.${prop}`,
      `It has a setting "${prop}" that this kind does not have.${more}`,
    ],
    kind,
  ]
  const of = (kind: string, prop: string) => [
    ...at(kind, { [prop]: 'any' }, undefined),
    kind,
  ]
  assert.deepEqual(
    of('box', 'closedby'),
    said('box', 'closedby', ' Write "closedBy".'),
  )
  assert.deepEqual(
    of('box', 'labelledby'),
    said('box', 'labelledby', ' Write "labelledBy".'),
  )
  // a kind with no such setting, and a name that differs by more than capitals, get no other name
  assert.deepEqual(of('text', 'closedby'), said('text', 'closedby'))
  assert.deepEqual(of('box', 'closeBy'), said('box', 'closeBy'))
})
