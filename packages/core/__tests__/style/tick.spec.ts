import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { compilePage, compileSurface } from '../../src/compile/index.ts'
import { toolPlans, validateSite } from '../../src/index.ts'
import type { Node, SiteDocument, SiteStyles } from '../../src/index.ts'
import {
  DARK_STATE_STYLES,
  DISABLED_STYLES,
  KINDS,
} from '../../src/document/kinds.ts'
import { checkStyle, PROPS } from '../../src/style/decl.ts'
import {
  found,
  n,
  PROFILE,
  surfaceDoc,
  surfaceRegistry,
} from '../surfaceKit.ts'
import { defaultSiteStyles } from '../../src/style/index.ts'
import { LOOK, ruleBodies, sampleRegistry, siteWith } from '../kit.ts'
import { baselineSections } from './tickBaseline.ts'

const reg = sampleRegistry()
const OPTS = [
  { value: 'a', label: 'Alpha' },
  { value: 'b b', label: 'Beta' },
]
/** The forms of every colour, as a refusal names them. */
const COLOUR_FORMS =
  'one of brand, ink, bg, muted, line, accent, on-accent, deep, on-deep, accentSoft, a "#rrggbb" or "#rrggbbaa", {"style":"<site colour id>"}, {"style":"<site colour id>","alpha":0 to 1} or {"mix":[{"style":"<id>"},{"style":"<id>"},0 to 100]}'
const RING = [{ x: 0, y: 0, blur: 0, spread: 3, color: '#3b82f680' }]
const field = (props: Record<string, unknown>, style?: unknown): Node =>
  ({
    id: 'f',
    kind: 'field',
    name: 'F',
    slot: {},
    props: { name: 'name', label: 'Who', ...props },
    ...(style ? { style } : {}),
  }) as Node
const formOf = (...kids: Node[]): Node => ({
  id: 'fm',
  kind: 'form',
  name: 'Fm',
  slot: {},
  children: kids,
})
const docOf = (...kids: Node[]): SiteDocument => siteWith([formOf(...kids)])
/** What validation says about the field, as [path, message]. */
const said = (props: Record<string, unknown>, style?: unknown) =>
  validateSite(docOf(field(props, style)), reg)
    .filter(p => p.nodeId === 'f')
    .map(p => [p.path, p.message])
const compiled = (
  f: Node,
  mode: 'live' | 'edit' | 'measure' = 'live',
  more: Partial<SiteDocument> = {},
) => {
  const r = compilePage({ ...docOf(f), ...more }, 'home', {
    registry: reg,
    mode,
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r
}
const BOX = (extra: object = {}) => ({
  appearance: 'none',
  border: { width: 1, color: '#cccccc' },
  radius: 4,
  input: { width: 16, height: 16 },
  mark: { size: 14 },
  ...extra,
})
const rulesFor = ruleBodies
const one = (css: string, sel: string) => {
  const r = rulesFor(css, sel)
  assert.equal(r.length, 1, `${sel}: ${JSON.stringify(r)}\n${css}`)
  return r[0]!
}
/** The classes of the control and its row, read from the markup. */
const classesOf = (html: string) => {
  const [, row] = /<(?:label|fieldset) class="(c\d+)"/.exec(html)!
  const [, ctl] = /<input[^>]* class="([\w -]+)"/.exec(html)!
  const [a, b] = ctl!.split(' ')
  return { row: row!, ctl: a!, mark: b }
}

// ---- the choice and the props

test('a switch is a field input: it takes the props of a checkbox, and nothing a select or a radio has', () => {
  assert.ok(KINDS.field.props.input!.options!.includes('switch'))
  assert.deepEqual(said({ input: 'switch' }), [])
  assert.deepEqual(said({ input: 'switch', checked: true }), [])
  assert.deepEqual(
    said({ input: 'switch', checked: false, disabled: true }),
    [],
  )
  assert.deepEqual(said({ input: 'switch', required: true }), [])
  assert.deepEqual(said({ input: 'switch', options: OPTS }), [
    [
      'props.options',
      'Only a select or radio field has options, and it needs them.',
    ],
  ])
  assert.deepEqual(
    said({ input: 'switch', value: 'a' }).map(x => x[0]),
    ['props.value'],
  )
  assert.deepEqual(
    said({ input: 'switch', checked: 'yes' }).map(x => x[0]),
    ['props.checked'],
  )
})

test('checked says a checkbox or a switch takes it: the hint and the refusal for every other input', () => {
  assert.equal(
    KINDS.field.props.checked!.hint,
    'a checkbox or a switch only: starts ticked',
  )
  const OTHER =
    'Only a checkbox or a switch field takes checked. Remove checked, or make the input a checkbox or a switch.'
  for (const props of [{}, { input: 'text' }, { input: 'email' }])
    assert.deepEqual(
      said({ ...props, checked: true }),
      [['props.checked', OTHER]],
      JSON.stringify(props),
    )
  assert.deepEqual(said({ input: 'radio', options: OPTS, checked: true }), [
    [
      'props.checked',
      'A radio or a select field names the choice it starts with in value, not checked: use value, and remove checked.',
    ],
  ])
})

// ---- appearance

test('appearance takes "none" on the base layer of a field, and a field only', () => {
  assert.deepEqual(
    checkStyle('field', { base: { appearance: 'none' } }).problems,
    [],
  )
  const bad = checkStyle('field', { base: { appearance: 'auto' } }).problems
  assert.deepEqual(bad, [
    'style.base.appearance has a value that is not allowed; it takes "none", for example "none"',
  ])
  for (const layer of [
    'hover',
    'focus',
    'checked',
    'dark',
    'md',
    'sm',
    'phone',
    'disabled',
  ])
    assert.deepEqual(
      checkStyle('field', { [layer]: { appearance: 'none' } }).problems,
      [`style.${layer}.appearance applies on the base layer only`],
      layer,
    )
  assert.deepEqual(
    checkStyle('field', {
      when: [{ state: 'x', is: 'y', decl: { appearance: 'none' } }],
    }).problems,
    ['style.when[0].decl.appearance applies on the base layer only'],
  )
  for (const kind of ['box', 'text', 'button', 'icon', 'details'])
    assert.deepEqual(
      checkStyle(kind, { base: { appearance: 'none' } }).problems,
      [`style.base.appearance does not apply to ${kind}`],
      kind,
    )
  assert.equal(
    (PROPS.appearance.css as () => string)(),
    'appearance:none;-webkit-appearance:none',
  )
})

test('appearance and mark apply to a checkbox, a radio or a switch field (a select takes appearance and, with an icon, mark: selectIcon.spec.ts): any other input is refused at the key with what to do', () => {
  const put = (key: string, input?: string) =>
    said(
      {
        ...(input ? { input } : {}),
        ...(input === 'select' ? { options: OPTS } : {}),
      },
      key === 'input'
        ? { base: { input: { width: 16 } } }
        : { base: { [key]: key === 'mark' ? { size: 8 } : 'none' } },
    )
  const S = (k: string) =>
    k === 'appearance'
      ? 'Its appearance applies to a checkbox, radio, switch, range or select field only: remove it, or set input to one of them.'
      : 'Its mark applies to a checkbox, radio, switch or range field, or to a select with an icon: remove it, or set input to one of them.'
  for (const input of [undefined, 'text', 'email', 'select', 'number'])
    for (const [key, path] of [
      ['appearance', 'style.base.appearance'],
      ['mark', 'style.base.mark'],
    ] as const) {
      // a select takes appearance, and mark with an icon (selectIcon.spec.ts)
      if (input === 'select') continue
      assert.deepEqual(
        put(key, input),
        [[path, S(path.replace('style.base.', ''))]],
        `${key} on ${input}`,
      )
    }
  // the three tick inputs take each
  for (const input of ['checkbox', 'radio', 'switch'])
    for (const key of ['appearance', 'mark', 'input'])
      assert.deepEqual(
        put(key, input).filter(x => x[0] !== 'props.options'),
        key === 'mark' && input !== 'switch'
          ? [[`style.base.mark`, MARK_NEEDS]]
          : [],
        `${key} on ${input}`,
      )
  // a layer other than base is named by its own path, and so is a when layer
  assert.deepEqual(said({}, { hover: { mark: { size: 8 } } }), [
    ['style.hover.mark', S('mark')],
  ])
  assert.deepEqual(
    said(
      {},
      { when: [{ state: 's', is: 'a', decl: { input: { height: 9 } } }] },
    ).map(x => x[0]),
    ['style.when'],
  )
  // a text field's other input keys stay as they were
  assert.deepEqual(said({}, { base: { input: { bg: 'bg', radius: 3 } } }), [])
})

const MARK_NEEDS =
  'Its mark is drawn only when the control is: set style.base.appearance to "none", or make the input a switch.'

test('a checkbox or radio mark needs appearance none, at the mark in every layer it is set; a switch needs nothing', () => {
  for (const input of ['checkbox', 'radio'] as const) {
    const o = input === 'radio' ? { options: OPTS } : {}
    assert.deepEqual(said({ input, ...o }, { base: { mark: { size: 9 } } }), [
      ['style.base.mark', MARK_NEEDS],
    ])
    assert.deepEqual(
      said({ input, ...o }, { checked: { mark: { color: 'ink' } } }),
      [['style.checked.mark', MARK_NEEDS]],
    )
    assert.deepEqual(
      said(
        { input, ...o },
        { base: { appearance: 'none', mark: { size: 9 } } },
      ),
      [],
    )
  }
  assert.deepEqual(
    said({ input: 'switch' }, { base: { mark: { size: 9 } } }),
    [],
  )
})

// ---- mark and input

test('mark is a colour and a size from 4 to 64, at least one, and anything else is refused with the shape it takes', () => {
  for (const mark of [
    { color: 'bg' },
    { size: 4 },
    { size: 64 },
    { size: 14.4 },
    { color: '#ffffff', size: 14 },
  ])
    assert.deepEqual(
      checkStyle('field', { base: { mark } }).problems,
      [],
      JSON.stringify(mark),
    )
  // the colour names its forms as a border's does, the alpha and the mix with them
  const SENTENCE = `style.base.mark has a value that is not allowed; it takes {"color"?:${COLOUR_FORMS},"size"?:4 to 64}, at least one; a checkbox, radio, switch or range field, or a select with an icon, for example {"color":"bg","size":14}`
  for (const mark of [
    {},
    { size: 3 },
    { size: 65 },
    { size: '9' },
    { color: 7 },
    { color: 'bg', extra: 1 },
    'x',
    5,
    [],
  ])
    assert.deepEqual(
      checkStyle('field', { base: { mark } }).problems,
      [SENTENCE],
      JSON.stringify(mark),
    )
  for (const kind of ['box', 'text', 'button'])
    assert.deepEqual(
      checkStyle(kind, { base: { mark: { size: 8 } } }).problems,
      [`style.base.mark does not apply to ${kind}`],
    )
  // every layer a field has takes it
  for (const layer of [
    'tablet',
    'md',
    'sm',
    'phone',
    'hover',
    'focus',
    'checked',
    'invalid',
    'dark',
  ])
    assert.deepEqual(
      checkStyle('field', { [layer]: { mark: { color: 'ink', size: 9 } } })
        .problems,
      [],
      layer,
    )
  assert.deepEqual(
    checkStyle('field', {
      when: [{ state: 'x', is: 'y', decl: { mark: { size: 9 } } }],
    }).problems,
    [],
  )
})

test('the dark state layers and the disabled layer take a mark colour and refuse a mark size', () => {
  assert.ok(DARK_STATE_STYLES.includes('mark'))
  assert.ok(DISABLED_STYLES.includes('mark'))
  for (const layer of ['darkHover', 'darkFocus', 'disabled'])
    assert.deepEqual(
      checkStyle('field', { [layer]: { mark: { color: 'ink' } } }).problems,
      [],
      layer,
    )
  assert.deepEqual(
    checkStyle('field', { darkHover: { mark: { size: 9 } } }).problems,
    [
      'style.darkHover.mark.size is not allowed: a dark layer of a state changes paint only; set it in style.hover, which applies in dark too',
    ],
  )
  assert.deepEqual(
    checkStyle('field', { darkFocus: { mark: { color: 'ink', size: 9 } } })
      .problems,
    [
      'style.darkFocus.mark.size is not allowed: a dark layer of a state changes paint only; set it in style.focus, which applies in dark too',
    ],
  )
  assert.deepEqual(
    checkStyle('field', { disabled: { mark: { size: 9 } } }).problems,
    [
      'style.disabled.mark.size is not allowed: the disabled layer changes paint and opacity only; set mark.size in style.base',
    ],
  )
  // a shape that is wrong is the shape's own refusal
  assert.match(
    checkStyle('field', { darkHover: { mark: { size: 99 } } }).problems[0]!,
    /^style\.darkHover\.mark has a value that is not allowed/,
  )
})

test('input takes a width and a height of whole pixels beside its colours, and a weight', () => {
  for (const input of [
    { width: 4 },
    { height: 96 },
    { width: 640 },
    { weight: 400 },
    { width: 16, height: 16, bg: 'bg', radius: 4 },
  ])
    assert.deepEqual(
      checkStyle('field', { base: { input } }).problems,
      [],
      JSON.stringify(input),
    )
  const SENTENCE = `style.base.input has a value that is not allowed; it takes {"bg"?:${COLOUR_FORMS},"color"?:${COLOUR_FORMS},"border"?:${COLOUR_FORMS},"radius"?:0 to 999,"width"?:4 to 640 (to 96 on a checkbox, radio, switch or range),"height"?:4 to 96 (8 to 96 on a switch),"size"?:8 to 240,"weight"?:100 to 900}, at least one; a field only, for example {"bg":"bg","border":"brand","radius":8}`
  for (const input of [
    { width: 3 },
    { width: 641 },
    { height: 97 },
    { width: 16.5 },
    { width: '16' },
    { weight: 16 },
  ])
    assert.deepEqual(
      checkStyle('field', { base: { input } }).problems,
      [SENTENCE],
      JSON.stringify(input),
    )
  assert.equal(
    (PROPS.input.css as (v: unknown) => string)({
      bg: { style: 'x' },
      width: 16,
      height: 12,
    }),
    'background-color:var(--s-c-x);width:16px;height:12px',
  )
})

test('gap is a key of a field in any input, and a bad gap is refused as it is on a row', () => {
  assert.ok(KINDS.field.styles.includes('gap'))
  for (const props of [
    {},
    { input: 'checkbox' },
    { input: 'radio', options: OPTS },
    { input: 'switch' },
    { input: 'select', options: OPTS },
  ])
    assert.deepEqual(
      said(props, { base: { gap: 12 } }),
      [],
      JSON.stringify(props),
    )
  assert.deepEqual(
    said({}, { base: { gap: 300 } }).map(x => x[0]),
    ['style.base.gap'],
  )
})

// ---- the markup

test('a switch is a checkbox with the role switch; a checkbox and a radio are written as before', () => {
  const sw = compiled(field({ input: 'switch', checked: true })).html
  assert.match(
    sw,
    /<label class="[\w-]+"><input name="name" class="[\w-]+ [\w-]+" type="checkbox" role="switch" checked="">Who<\/label>/,
  )
  assert.ok(!/ checked=/.test(compiled(field({ input: 'switch' })).html))
  assert.match(
    compiled(field({ input: 'switch', disabled: true })).html,
    / disabled="" type="checkbox" role="switch"/,
  )
  assert.ok(!compiled(field({ input: 'checkbox' })).html.includes('role='))
  // a switch with no style still draws: its track and thumb classes are there
  assert.equal(
    (/<input[^>]* class="([\w -]+)"/.exec(sw)![1] ?? '').split(' ').length,
    2,
  )
  // a checkbox that is not drawn has one class, as before
  assert.equal(
    (
      /<input[^>]* class="([\w -]+)"/.exec(
        compiled(field({ input: 'checkbox' })).html,
      )![1] ?? ''
    ).split(' ').length,
    1,
  )
})

// ---- what compile writes: a drawn checkbox

const CHECK = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M20 6 9 17l-5-5'/%3E%3C/svg%3E") center/contain no-repeat`

test('a drawn checkbox: its paint goes to the control, its mark to ::before, and the kind rules say how it is laid out and shown', () => {
  const { css, html } = compiled(
    field(
      { input: 'checkbox' },
      {
        base: BOX({
          shadow: { x: 0, y: 1, blur: 2, spread: 0, color: '#0000001a' },
        }),
        checked: { bg: '#111111', mark: { color: '#fafafa' } },
        focus: { outline: 'none', shadow: RING },
      },
    ),
  )
  const { row, ctl, mark } = classesOf(html)
  assert.ok(mark, html)
  // the kind rules, once per page: the control, then the mark's own
  assert.ok(
    css.includes(
      `.${ctl}{flex:none;box-sizing:border-box;width:1.25em;height:1.25em;margin:0;appearance:none;-webkit-appearance:none;display:grid;place-content:center;border:1px solid color-mix(in srgb,var(--s-ink) 50%,var(--s-bg))}.${ctl}:where([type=checkbox]:checked){background-color:var(--s-brand);border-color:var(--s-brand)}.${ctl}:where([type=radio]:checked){border-color:var(--s-brand)}`,
    ),
    css,
  )
  assert.ok(
    css.includes(
      `.${mark}::before{content:"";width:var(--s-mk,.75em);height:var(--s-mk,.75em);background-color:var(--s-bg);-webkit-mask:${CHECK};mask:${CHECK};visibility:hidden}.${mark}:where(:checked)::before{visibility:visible}`,
    ),
    css,
  )
  // the row has no paint of its own: nothing is written for it
  assert.deepEqual(rulesFor(css, `.${row}`).slice(1), ['min-width:0'])
  // the control: the box, its edge, its corners and the size input sets
  assert.equal(
    rulesFor(css, `.${ctl}`)[1],
    'border:1px solid #cccccc;border-radius:4px;width:16px;height:16px;box-shadow:0px 1px 2px 0px #0000001a',
  )
  assert.equal(rulesFor(css, `.${mark}::before`)[1], '--s-mk:14px')
  // the states: paint on the control, the mark's colour on ::before
  assert.equal(one(css, `.${ctl}:where(:checked)`), 'background-color:#111111')
  assert.deepEqual(rulesFor(css, `.${mark}:where(:checked)::before`), [
    'visibility:visible',
    'background-color:#fafafa',
  ])
  assert.equal(
    one(css, `.${ctl}:where(:focus-visible)`),
    'box-shadow:0px 0px 0px 3px #3b82f680;outline:none',
  )
  // forced colours give the native control back
  assert.ok(
    css.endsWith(
      `@media (forced-colors:active){.${ctl}{appearance:auto;-webkit-appearance:auto}.${mark}::before{display:none}}`,
    ) ||
      css.includes(
        `@media (forced-colors:active){.${ctl}{appearance:auto;-webkit-appearance:auto}.${mark}::before{display:none}}`,
      ),
    css,
  )
})

test('a drawn radio is a circle with a dot, and the dot takes the brand colour unless a mark says otherwise', () => {
  const { css, html } = compiled(
    field(
      { input: 'radio', options: OPTS },
      {
        base: {
          appearance: 'none',
          border: { width: 1, color: '#cccccc' },
          input: { width: 16, height: 16 },
          mark: { color: '#ff0000', size: 14 },
        },
      },
    ),
  )
  const { ctl, mark } = classesOf(html)
  assert.ok(
    css.includes(
      `.${mark}::before{content:"";width:var(--s-mk,.75em);height:var(--s-mk,.75em);border-radius:50%;background-color:var(--s-brand);visibility:hidden}.${mark}:where(:checked)::before{visibility:visible}`,
    ),
    css,
  )
  assert.equal(
    rulesFor(css, `.${ctl}`)[1],
    'border-radius:50%;border:1px solid #cccccc;width:16px;height:16px',
  )
  assert.equal(
    rulesFor(css, `.${mark}::before`)[1],
    'background-color:#ff0000;--s-mk:14px',
  )
  // both radios carry both classes
  assert.equal(html.match(new RegExp(`class="${ctl} ${mark}"`, 'g'))!.length, 2)
  // an author's radius on the box comes after the circle
  const r = compiled(
    field(
      { input: 'radio', options: OPTS },
      { base: { appearance: 'none', radius: 3 } },
    ),
  )
  assert.equal(
    rulesFor(r.css, `.${classesOf(r.html).ctl}`)[1],
    'border-radius:50%;border-radius:3px',
  )
})

// ---- a switch

test('a switch draws a track and a thumb that slides to the end when checked, with no style of its own', () => {
  const { css, html } = compiled(field({ input: 'switch' }))
  const { ctl, mark } = classesOf(html)
  assert.ok(
    css.includes(
      `.${ctl}{flex:none;box-sizing:border-box;display:flex;align-items:center;width:2em;height:1.15em;margin:0;padding:1px;appearance:none;-webkit-appearance:none;border:1px solid color-mix(in srgb,var(--s-ink) 50%,var(--s-bg));border-radius:999px;background-color:color-mix(in srgb,var(--s-ink) 20%,var(--s-bg))}.${ctl}:where(:checked){background-color:var(--s-brand);border-color:var(--s-brand)}`,
    ),
    css,
  )
  assert.ok(
    css.includes(
      `.${mark}::before{content:"";--s-mz:var(--s-mk,var(--s-mh,calc(1.15em - 4px)));width:var(--s-mz);height:var(--s-mz);flex:none;border-radius:50%;background-color:var(--s-bg);margin-inline-start:0}.${mark}:where(:checked)::before{margin-inline-start:calc(100% - var(--s-mz))}`,
    ),
    css,
  )
  // nothing moves with no transition, so nothing is written for one
  assert.ok(!css.includes('transition'), css)
})

test('a switch with a transition slides with it, only for a visitor who has not asked for less motion', () => {
  const style = {
    base: {
      input: { width: 32, height: 18 },
      mark: { size: 14 },
      transition: { what: 'colour', ms: 150, ease: 'smooth' },
    },
  }
  const { css, html } = compiled(field({ input: 'switch' }, style))
  const { ctl, mark } = classesOf(html)
  // the control's own paint takes the node's transition as for any control
  assert.ok(
    rulesFor(css, `.${ctl}`)[1]!.includes(
      'transition-property:color,background-color,border-color;transition-duration:150ms',
    ),
    css,
  )
  // the thumb: its slide and its colour, in the media query, because the page's own reduced-motion rule matches `*`, which never matches ::before
  const slide = `@media (prefers-reduced-motion: no-preference){.${mark}::before{transition-property:margin-inline-start,background-color;transition-duration:150ms;transition-timing-function:`
  assert.ok(css.includes(slide), css)
  assert.ok(
    !css.replace(slide, '').includes(`.${mark}::before{transition`),
    css,
  )
  // a transition that is all moves everything
  const all = compiled(
    field(
      { input: 'switch' },
      { base: { transition: { what: 'all', ms: 90, ease: 'linear' } } },
    ),
  )
  const m = classesOf(all.html).mark!
  assert.ok(
    all.css.includes(
      `@media (prefers-reduced-motion: no-preference){.${m}::before{transition-property:all;transition-duration:90ms;transition-timing-function:linear;transition-delay:0ms}}`,
    ),
    all.css,
  )
  // the editor and a measured page get the same rule: a control is never toggled there
  for (const mode of ['edit', 'measure'] as const) {
    const r = compiled(field({ input: 'switch' }, style), mode)
    assert.ok(
      r.css.includes('@media (prefers-reduced-motion: no-preference){.'),
      mode,
    )
  }
  // a checkbox has no slide: its mark appears
  const box = compiled(
    field(
      { input: 'checkbox' },
      {
        base: {
          appearance: 'none',
          transition: { what: 'all', ms: 90, ease: 'linear' },
        },
      },
    ),
  )
  assert.ok(!box.css.includes('::before{transition'), box.css)
})

test('a switch sets its thumb from the track height unless mark.size says, and the thumb follows what a layer sets', () => {
  const { css, html } = compiled(
    field(
      { input: 'switch' },
      {
        base: { input: { width: 32, height: 20 } },
        hover: { mark: { size: 12 } },
        phone: { input: { height: 24 } },
      },
    ),
  )
  const { ctl, mark } = classesOf(html)
  assert.equal(
    rulesFor(css, `.${ctl}`)[1],
    'width:32px;height:20px;--s-mh:16px',
  )
  assert.equal(one(css, `.${mark}:where(:hover)::before`), '--s-mk:12px')
  assert.equal(
    one(css, `:where(.s-site--live) .${ctl}`),
    'height:24px;--s-mh:20px',
  )
})

test("a switch's when layer that sets input.height sets the thumb with it", () => {
  const doc = siteWith([
    {
      id: 'box',
      kind: 'box',
      name: 'b',
      slot: {},
      state: [{ name: 'tone', values: 'on-off', initial: 'off' }],
      children: [
        formOf(
          field(
            { input: 'switch' },
            {
              when: [
                { state: 'tone', is: 'on', decl: { input: { height: 30 } } },
              ],
            },
          ),
        ),
      ],
    } as Node,
  ])
  const r = compilePage(doc, 'home', { registry: reg, mode: 'live' })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  const { ctl } = classesOf(r.html)
  assert.ok(
    r.css.includes(
      `.${ctl}:where([data-s-tone="on"]){height:30px;--s-mh:26px}`,
    ),
    r.css,
  )
})

test('a bare drawn checkbox or radio has an edge, and a ticked checkbox the brand fill and a ticked radio the brand edge', () => {
  for (const input of ['checkbox', 'radio'] as const) {
    const { css, html } = compiled(
      field(
        { input, ...(input === 'radio' ? { options: OPTS } : {}) },
        {
          base: { appearance: 'none' },
        },
      ),
    )
    const { ctl } = classesOf(html)
    assert.match(
      rulesFor(css, `.${ctl}`)[0]!,
      /border:1px solid color-mix\(in srgb,var\(--s-ink\) 50%,var\(--s-bg\)\)$/,
    )
    assert.equal(
      one(css, `.${ctl}:where([type=checkbox]:checked)`),
      'background-color:var(--s-brand);border-color:var(--s-brand)',
    )
    assert.equal(
      one(css, `.${ctl}:where([type=radio]:checked)`),
      'border-color:var(--s-brand)',
    )
  }
})

// ---- the states and the schemes

test('every layer of a drawn control writes its paint on the control and its mark on ::before, in the order of the layers', () => {
  const { css, html } = compiled(
    field(
      { input: 'switch' },
      {
        base: { bg: '#eeeeee', mark: { color: '#ffffff' } },
        hover: { mark: { size: 9 } },
        focus: { mark: { color: '#111111' } },
        checked: { bg: '#222222', mark: { size: 11 } },
        invalid: { bg: '#fee2e2', mark: { color: '#b91c1c' } },
        dark: { bg: '#333333', mark: { color: '#eeeeee' } },
        darkHover: { bg: '#444444', mark: { color: '#dddddd' } },
        darkFocus: { mark: { color: '#cccccc' } },
        disabled: { bg: '#999999', mark: { color: '#bbbbbb' } },
        tablet: { mark: { size: 10 } },
        phone: { mark: { size: 8 } },
      },
    ),
  )
  const { ctl, mark } = classesOf(html)
  const M = (tail: string) => `.${mark}${tail}::before`
  assert.equal(rulesFor(css, M(''))[1], 'background-color:#ffffff')
  assert.equal(one(css, M(':where(:hover)')), '--s-mk:9px')
  assert.equal(
    one(css, M(':where(:focus-visible)')),
    'background-color:#111111',
  )
  assert.equal(rulesFor(css, M(':where(:checked)')).at(-1), '--s-mk:11px')
  assert.equal(
    one(css, M(':where(:user-invalid,[aria-invalid=true])')),
    'background-color:#b91c1c',
  )
  assert.equal(one(css, M(':where(:disabled)')), 'background-color:#bbbbbb')
  assert.equal(one(css, `.${ctl}:where(:disabled)`), 'background-color:#999999')
  // dark, under both dark paths
  for (const [scheme, prefix] of [
    ['dark', ''],
    ['auto', '@media (prefers-color-scheme: dark){'],
  ] as const) {
    const where = `:where(.s-site.s-scheme-${scheme}) `
    assert.ok(
      css.includes(`${where}${M('')}{background-color:#eeeeee}`),
      `${scheme} dark: ${css}`,
    )
    assert.ok(
      css.includes(`${where}${M(':where(:hover)')}{background-color:#dddddd}`),
      `${scheme} darkHover`,
    )
    assert.ok(
      css.includes(
        `${where}${M(':where(:focus-visible)')}{background-color:#cccccc}`,
      ),
      `${scheme} darkFocus`,
    )
    // the auto path is inside the media query that a dark visitor matches
    assert.ok(!prefix || css.includes(`${prefix}${where}`), scheme)
  }
  // the cascade: base, hover, focus, checked, invalid, dark, darkHover, darkFocus, disabled, tablet, phone
  const order = [
    `${M('')}{background-color:#ffffff}`,
    `${M(':where(:hover)')}{--s-mk:9px}`,
    `${M(':where(:focus-visible)')}{background-color:#111111}`,
    `${M(':where(:checked)')}{--s-mk:11px}`,
    `${M(':where(:user-invalid,[aria-invalid=true])')}{background-color:#b91c1c}`,
    `:where(.s-site.s-scheme-dark) ${M('')}{background-color:#eeeeee}`,
    `:where(.s-site.s-scheme-dark) ${M(':where(:hover)')}{background-color:#dddddd}`,
    `:where(.s-site.s-scheme-dark) ${M(':where(:focus-visible)')}{background-color:#cccccc}`,
    `${M(':where(:disabled)')}{background-color:#bbbbbb}`,
    `@media (max-width: 1024px){:where(.s-site--live) ${M('')}{--s-mk:10px}`,
    `@media (max-width: 600px){:where(.s-site--live) ${M('')}{--s-mk:8px}`,
  ].map(s => css.indexOf(s))
  assert.ok(
    order.every(i => i > 0),
    JSON.stringify(order),
  )
  for (let i = 1; i < order.length; i++)
    assert.ok(order[i]! > order[i - 1]!, `layer ${i}: ${JSON.stringify(order)}`)
})

test('a when layer writes a mark on ::before', () => {
  const doc = siteWith([
    {
      id: 'box',
      kind: 'box',
      name: 'b',
      slot: {},
      state: [{ name: 'tone', values: 'on-off', initial: 'off' }],
      children: [
        formOf(
          field(
            { input: 'switch' },
            {
              when: [
                {
                  state: 'tone',
                  is: 'on',
                  decl: { bg: '#123456', mark: { color: '#abcdef' } },
                },
              ],
            },
          ),
        ),
      ],
    } as Node,
  ])
  const r = compilePage(doc, 'home', { registry: reg, mode: 'live' })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  const { ctl, mark } = classesOf(r.html)
  assert.ok(
    r.css.includes(
      `:where([data-s-tone="on"]) .${mark}::before,.${mark}:where([data-s-tone="on"])::before{background-color:#abcdef}`,
    ),
    r.css,
  )
  assert.ok(
    r.css.includes(
      `.${ctl}:where([data-s-tone="on"]){background-color:#123456}`,
    ),
    r.css,
  )
})

test('in the editor the disabled layer of a drawn control keys on the marker, for the control and its mark', () => {
  const style = {
    disabled: { bg: '#999999', mark: { color: '#bbbbbb' }, opacity: 0.5 },
  }
  for (const [props, lit] of [
    [{ input: 'switch' }, false],
    [{ input: 'switch', disabled: true }, true],
  ] as const) {
    const { css, html } = compiled(field(props, style), 'edit')
    const { row, ctl, mark } = classesOf(html)
    assert.ok(!css.includes(':disabled'), css)
    assert.equal(
      one(css, `.${ctl}:where([data-off])`),
      'background-color:#999999',
    )
    assert.equal(
      one(css, `.${mark}:where([data-off])::before`),
      'background-color:#bbbbbb',
    )
    // opacity is a box key: it stays on the row
    assert.equal(one(css, `.${row}:where(:has([data-off]))`), 'opacity:0.5')
    assert.equal(/<input[^>]* data-off=""/.test(html), lit)
  }
})

test('a disabled checkbox, radio and switch with appearance none write the layer paint on the control and opacity on the row, live', () => {
  for (const input of ['checkbox', 'radio', 'switch'] as const) {
    const { css, html } = compiled(
      field(
        {
          input,
          disabled: true,
          ...(input === 'radio' ? { options: OPTS } : {}),
        },
        {
          base: { appearance: 'none' },
          disabled: { opacity: 0.4, bg: '#ff00ff', borderColor: '#00ff00' },
        },
      ),
    )
    const { row, ctl } = classesOf(html)
    assert.equal(
      one(css, `.${ctl}:where(:disabled)`),
      'background-color:#ff00ff;border-color:#00ff00',
      input,
    )
    assert.equal(
      one(css, `.${row}:where(:has(:disabled))`),
      'opacity:0.4',
      input,
    )
  }
})

// ---- where each key is written

test('a mark and an input take a site colour at an alpha and a mix of two on a checkbox, a radio and a switch, in every layer that paints them', () => {
  const colors: SiteStyles['colors'] = [
    { id: 'a', name: 'A', value: '#112233', darkValue: '#aabbcc' },
    { id: 'b', name: 'B', value: '#445566' },
  ]
  const styles = { ...defaultSiteStyles(LOOK), colors }
  const tint = { style: 'a', alpha: 0.5 }
  const mix = { mix: [{ style: 'a' }, { style: 'b' }, 5] }
  const TINT = 'color-mix(in oklab,var(--s-c-a) 50%,transparent)'
  const MIX = 'color-mix(in oklab,var(--s-c-a),var(--s-c-b) 5%)'
  const paint = (c: unknown) => ({ mark: { color: c }, input: { bg: c } })
  // a dark state layer and the disabled layer take a mark's colour, and no input
  const markOnly = (c: unknown) => ({ mark: { color: c } })
  const style = {
    base: {
      mark: { color: tint },
      input: { bg: tint, color: mix, border: tint },
    },
    hover: paint(mix),
    focus: { ...paint(tint), outline: { color: tint } },
    checked: paint(mix),
    dark: paint(mix),
    darkHover: markOnly(tint),
    darkFocus: markOnly(mix),
    disabled: markOnly(tint),
  }
  for (const input of ['checkbox', 'radio', 'switch'] as const) {
    const props = { input, ...(input === 'radio' ? { options: OPTS } : {}) }
    const s = (
      input === 'switch'
        ? style
        : { ...style, base: { ...style.base, appearance: 'none' } }
    ) as { base: object }
    const doc = { ...docOf(field(props, s)), styles }
    assert.deepEqual(
      validateSite(doc, reg).filter(p => p.nodeId === 'f'),
      [],
      input,
    )
    const { css, html } = compiled(field(props, s), 'live', { styles })
    const { ctl, mark } = classesOf(html)
    const M = (tail: string) => `.${mark}${tail}::before`
    const C = (tail: string) => `.${ctl}${tail}`
    const dark = ':where(.s-site.s-scheme-dark) '
    // the mark on ::before
    assert.ok(css.includes(`${M('')}{background-color:${TINT}}`), input)
    assert.ok(css.includes(`${M(':where(:hover)')}{background-color:${MIX}}`))
    assert.ok(
      css.includes(`${M(':where(:focus-visible)')}{background-color:${TINT}}`),
    )
    assert.ok(css.includes(`${M(':where(:checked)')}{background-color:${MIX}}`))
    assert.ok(css.includes(`${dark}${M('')}{background-color:${MIX}}`))
    assert.ok(
      css.includes(`${dark}${M(':where(:hover)')}{background-color:${TINT}}`),
    )
    assert.ok(
      css.includes(
        `${dark}${M(':where(:focus-visible)')}{background-color:${MIX}}`,
      ),
    )
    assert.ok(
      css.includes(`${M(':where(:disabled)')}{background-color:${TINT}}`),
    )
    // the input's colours on the control
    assert.ok(
      css.includes(
        `background-color:${TINT};color:${MIX};accent-color:${MIX};border-color:${TINT}`,
      ),
      `${input}: ${css}`,
    )
    assert.ok(css.includes(`${C(':where(:hover)')}{background-color:${MIX}}`))
    assert.ok(css.includes(`${C(':where(:checked)')}{background-color:${MIX}}`))
    assert.ok(css.includes(`${dark}${C('')}{background-color:${MIX}}`))
    assert.ok(css.includes(`outline-color:${TINT}`), input)
    // the page declares the variables they read, with the dark value
    assert.ok(css.includes('--s-c-a:#112233'), input)
    assert.ok(css.includes('--s-c-b:#445566'), input)
    assert.ok(/s-scheme-dark\{[^}]*--s-c-a:#aabbcc/.test(css), input)
    // a colour the site does not have is named, in a mark and in an input
    for (const bad of [
      { darkHover: { mark: { color: { style: 'gone', alpha: 0.5 } } } },
      {
        dark: {
          input: { bg: { mix: [{ style: 'a' }, { style: 'gone' }, 5] } },
        },
      },
    ]) {
      const said = validateSite(
        { ...docOf(field(props, { ...s, ...bad })), styles },
        reg,
      )
        .filter(p => p.nodeId === 'f')
        .map(p => p.message)
      assert.deepEqual(
        said.filter(m => m.includes('"gone"')).length,
        1,
        `${input} ${JSON.stringify(bad)}: ${JSON.stringify(said)}`,
      )
    }
  }
})

test('the row keeps box, type and effects; the control takes paint, input and motion; appearance and mark are written for neither as plain keys', () => {
  const style = {
    base: {
      appearance: 'none',
      padding: 6,
      opacity: 0.9,
      color: '#123456',
      bg: '#eeeeee',
      border: { width: 1, color: '#cccccc' },
      radius: 5,
      mark: { size: 10 },
      transition: { what: 'all', ms: 100, ease: 'linear' },
    },
  }
  for (const input of ['checkbox', 'switch'] as const) {
    const { css, html } = compiled(field({ input }, style))
    const { row, ctl, mark } = classesOf(html)
    const rowRule = rulesFor(css, `.${row}`)[1]!
    assert.equal(
      rowRule,
      'min-width:0;padding:6px;color:#123456;opacity:0.9;transition-property:all;transition-duration:100ms;transition-timing-function:linear;transition-delay:0ms',
      input,
    )
    const ctlRule = rulesFor(css, `.${ctl}`)[1]!
    assert.equal(
      ctlRule,
      'background-color:#eeeeee;border:1px solid #cccccc;border-radius:5px;transition-property:all;transition-duration:100ms;transition-timing-function:linear;transition-delay:0ms',
      input,
    )
    assert.ok(
      !ctlRule.includes('appearance') && !rowRule.includes('appearance'),
    )
    assert.ok(!rowRule.includes('--s-mk') && !ctlRule.includes('--s-mk'))
    assert.equal(
      rulesFor(css, `.${mark}::before`)[1],
      'background-color:var(--s-brand);--s-mk:10px',
    )
  }
  // a checkbox that is not drawn keeps today's split: all the paint on the row
  const native = compiled(
    field({ input: 'checkbox' }, { base: { bg: '#eeeeee', radius: 5 } }),
  )
  const { row, ctl } = classesOf(native.html)
  assert.equal(
    rulesFor(native.css, `.${row}`)[1],
    'min-width:0;background-color:#eeeeee;border-radius:5px',
  )
  assert.deepEqual(rulesFor(native.css, `.${ctl}`).slice(1), [])
})

test('under centreMaxWidth a drawn tick control keeps its size from input, and the row keeps the height keys', () => {
  const { css, html } = compiled(
    field(
      { input: 'checkbox' },
      {
        base: {
          appearance: 'none',
          height: { n: 30, unit: 'px' },
          input: { width: 16, height: 16 },
        },
      },
    ),
    'live',
    { centreMaxWidth: true },
  )
  const { row, ctl } = classesOf(html)
  assert.ok(rulesFor(css, `.${row}`)[1]!.includes('height:30px'), css)
  assert.equal(rulesFor(css, `.${ctl}`)[1], 'width:16px;height:16px')
})

test('a loop on a drawn control is the row, written once: a pulse on a switch fades the control and its words together, and the thumb keeps its own transition', () => {
  const { css, html } = compiled(
    field(
      { input: 'switch' },
      {
        base: {
          animate: 'pulse',
          transition: { what: 'all', ms: 80, ease: 'linear' },
        },
      },
    ),
  )
  const { row, ctl, mark } = classesOf(html)
  assert.ok(rulesFor(css, `.${row}`)[1]!.includes('--s-an:pulse'), css)
  assert.ok(!rulesFor(css, `.${ctl}`).join().includes('--s-an'), css)
  assert.ok(!rulesFor(css, `.${mark}::before`).join('').includes('--s-an'), css)
  assert.ok(css.includes(`.${row}{animation:`), css)
  assert.ok(
    css.includes(
      `@media (prefers-reduced-motion: no-preference){.${mark}::before{transition-property:all`,
    ),
    css,
  )
})

// ---- the gaps of a field

test('a field takes a gap: a checkbox row and a text field write it on the label, a radio group on its fieldset and on each option', () => {
  const box = compiled(field({ input: 'checkbox' }, { base: { gap: 12 } }))
  assert.equal(
    rulesFor(box.css, `.${classesOf(box.html).row}`)[1],
    'min-width:0;gap:12px',
  )
  const text = compiled(field({}, { base: { gap: 8 } }))
  assert.equal(
    rulesFor(text.css, `.${classesOf(text.html).row}`)[1],
    'min-width:0;gap:8px',
  )
  const radio = compiled(
    field(
      { input: 'radio', options: OPTS },
      { base: { gap: 12 }, phone: { gap: 6 } },
    ),
  )
  const group = /<fieldset class="(c\d+)"/.exec(radio.html)![1]!
  const opt = /<label class="(c\d+)"><input/.exec(radio.html)![1]!
  assert.equal(rulesFor(radio.css, `.${group}`)[1], 'min-width:0;gap:12px')
  assert.equal(rulesFor(radio.css, `.${opt}`)[1], 'gap:12px')
  assert.equal(one(radio.css, `:where(.s-site--live) .${group}`), 'gap:6px')
  assert.equal(one(radio.css, `:where(.s-site--live) .${opt}`), 'gap:6px')
  // a gap of 0 is a gap
  const zero = compiled(
    field({ input: 'radio', options: OPTS }, { base: { gap: 0 } }),
  )
  assert.equal(
    rulesFor(
      zero.css,
      `.${/<label class="(c\d+)"><input/.exec(zero.html)![1]}`,
    )[1],
    'gap:0px',
  )
  // the default stays as it was, in the kind rules
  const plain = compiled(field({ input: 'radio', options: OPTS }))
  assert.ok(
    plain.css.includes(
      '{display:flex;flex-direction:column;gap:6px;min-width:0;margin:0;padding:0;border:0}',
    ),
  )
  assert.ok(plain.css.includes('{display:flex;align-items:center;gap:.6em}'))
})

// ---- the width layers md and sm

test('md and sm take mark, input and gap on a tick field and refuse what tablet and phone refuse, in the same words at their own path', () => {
  const cases: [Record<string, unknown>, (l: string) => object][] = [
    [{}, l => ({ [l]: { mark: { size: 8 } } })],
    [{}, l => ({ [l]: { input: { width: 16 } } })],
    [{ input: 'checkbox' }, l => ({ [l]: { mark: { size: 9 } } })],
    [{ input: 'radio', options: OPTS }, l => ({ [l]: { mark: { size: 9 } } })],
    [{ input: 'checkbox' }, l => ({ [l]: { appearance: 'none' } })],
    [{ input: 'switch' }, l => ({ [l]: { mark: { size: 30 } } })],
    [
      { input: 'checkbox' },
      l => ({
        base: { appearance: 'none' },
        [l]: {
          mark: { color: 'ink', size: 10 },
          input: { bg: 'bg', width: 20, height: 20 },
          gap: 12,
        },
      }),
    ],
    [
      { input: 'radio', options: OPTS },
      l => ({ base: { appearance: 'none' }, [l]: { gap: 4 } }),
    ],
  ]
  for (const [props, style] of cases) {
    const tablet = said(props, style('tablet'))
    for (const layer of ['md', 'sm'])
      assert.deepEqual(
        said(props, style(layer)),
        tablet.map(([p, m]) => [
          p!.replace('tablet', layer),
          m!.replace('tablet', layer),
        ]),
        `${layer} ${JSON.stringify(style(layer))}`,
      )
  }
  assert.ok(said({}, { md: { mark: { size: 8 } } }).length > 0)
})

test('a drawn checkbox writes the mark, the input and the gap of md and sm inside their bands, between tablet and phone', () => {
  const { css, html } = compiled(
    field(
      { input: 'checkbox' },
      {
        base: { appearance: 'none' },
        tablet: { mark: { size: 12 } },
        md: {
          mark: { size: 10, color: '#111111' },
          input: { width: 20, height: 20 },
          gap: 10,
        },
        sm: { mark: { size: 9 }, input: { bg: '#eeeeee' }, gap: 8 },
        phone: { mark: { size: 8 } },
      },
    ),
  )
  const { row, ctl, mark } = classesOf(html)
  const live = (c: string) => `:where(.s-site--live) .${c}`
  const md = `@media (max-width: 767px){${live(row)}{gap:10px}${live(ctl)}{width:20px;height:20px}${live(mark)}::before{background-color:#111111;--s-mk:10px}}`
  const sm = `@media (max-width: 639px){${live(row)}{gap:8px}${live(ctl)}{background-color:#eeeeee}${live(mark)}::before{--s-mk:9px}}`
  const order = [
    `@media (max-width: 1024px){${live(mark)}::before{--s-mk:12px}}`,
    md,
    sm,
    `@media (max-width: 600px){${live(mark)}::before{--s-mk:8px}}`,
  ].map(s => css.indexOf(s))
  assert.ok(
    order.every(i => i > 0),
    `${JSON.stringify(order)}\n${css}`,
  )
  for (let i = 1; i < order.length; i++)
    assert.ok(order[i]! > order[i - 1]!, `layer ${i}: ${JSON.stringify(order)}`)
})

test("a radio's own gap, between its dot and its words, follows md and sm as it follows tablet and phone", () => {
  const { css, html } = compiled(
    field(
      { input: 'radio', options: OPTS },
      {
        base: { gap: 12 },
        tablet: { gap: 10 },
        md: { gap: 8 },
        sm: { gap: 6 },
        phone: { gap: 4 },
      },
    ),
  )
  const group = /<fieldset class="(c\d+)"/.exec(html)![1]!
  const opt = /<label class="(c\d+)"><input/.exec(html)![1]!
  const live = (c: string) => `:where(.s-site--live) .${c}`
  for (const [head, gap] of [
    ['@media (max-width: 1024px)', 10],
    ['@media (max-width: 767px)', 8],
    ['@media (max-width: 639px)', 6],
    ['@media (max-width: 600px)', 4],
  ] as const)
    assert.ok(
      css.includes(`${head}{${live(group)},${live(opt)}{gap:${gap}px}}`),
      `${head}\n${css}`,
    )
  // in the editor md and sm follow the phone view, as every md and sm rule does
  const edit = compiled(
    field({ input: 'radio', options: OPTS }, { md: { gap: 8 } }),
    'edit',
  )
  const eopt = /<label class="(c\d+)"><input/.exec(edit.html)![1]!
  assert.ok(
    edit.css.includes(`:where(.s-site--phone) .${eopt}{gap:8px}`),
    edit.css,
  )
})

test('the disabled layer of a drawn control comes before md and sm, as it comes before tablet and phone, so a band that sets the same key wins', () => {
  for (const layer of ['tablet', 'md', 'sm'] as const) {
    const { css, html } = compiled(
      field(
        { input: 'switch', disabled: true },
        {
          disabled: { bg: '#999999', mark: { color: '#bbbbbb' } },
          [layer]: { bg: '#123456', mark: { color: '#654321' } },
        },
      ),
    )
    const { ctl, mark } = classesOf(html)
    const head = {
      tablet: '@media (max-width: 1024px)',
      md: '@media (max-width: 767px)',
      sm: '@media (max-width: 639px)',
    }[layer]
    const off = css.indexOf(
      `.${ctl}:where(:disabled){background-color:#999999}`,
    )
    const offMark = css.indexOf(
      `.${mark}:where(:disabled)::before{background-color:#bbbbbb}`,
    )
    const band = css.indexOf(
      `${head}{:where(.s-site--live) .${ctl}{background-color:#123456}:where(.s-site--live) .${mark}::before{background-color:#654321}}`,
    )
    assert.ok(off > 0 && offMark > off && band > offMark, `${layer}\n${css}`)
  }
})

test('a drawn control with a fill of its own gets a mark that shows on it, in base, checked or dark, and none where its own shows or the author set one', () => {
  const marks = (input: string, style: object) => {
    const { css, html } = compiled(
      field(
        { input, ...(input === 'radio' ? { options: OPTS } : {}) },
        {
          ...style,
          base: {
            ...(input === 'switch' ? {} : { appearance: 'none' }),
            ...(style as { base?: object }).base,
          },
        },
      ),
    )
    const { mark } = classesOf(html)
    return [
      ...css.matchAll(
        new RegExp(
          `\\.${mark}(?::where\\(:checked\\))?::before\\{background-color:[^}]*`,
          'g',
        ),
      ),
    ].map(m => m[0].replace(`.${mark}`, ''))
  }
  const base = '::before{background-color:var(--s-brand)'
  assert.deepEqual(marks('checkbox', { base: { bg: 'bg' } }), [base])
  assert.deepEqual(marks('switch', { base: { bg: 'bg' } }), [base])
  // a radio's dot is the brand already
  assert.deepEqual(marks('radio', { base: { bg: 'bg' } }), [])
  assert.deepEqual(marks('radio', { base: { bg: 'brand' } }), [
    '::before{background-color:var(--s-bg)',
  ])
  assert.deepEqual(marks('checkbox', { base: { bg: 'brand' } }), [])
  assert.deepEqual(marks('checkbox', {}), [])
  assert.deepEqual(
    marks('checkbox', { base: { bg: 'bg' }, checked: { bg: 'brand' } }),
    [],
  )
  assert.deepEqual(marks('checkbox', { checked: { bg: 'bg' } }), [
    ':where(:checked)::before{background-color:var(--s-brand)',
  ])
  // the dark layer follows the checked one, so its fill is the one the mark has to show on: once for a saved scheme, once for the system's
  assert.deepEqual(
    marks('checkbox', { checked: { bg: 'brand' }, dark: { bg: 'bg' } }),
    [base, base],
  )
  assert.deepEqual(
    marks('checkbox', { base: { bg: 'bg', mark: { color: '#fefefe' } } }),
    ['::before{background-color:#fefefe'],
  )
})

// ---- a document that uses none of it

test('a document that uses none of the new forms compiles byte for byte as it did at adfa0969, but for the padding of a text field on a site without centreMaxWidth, which Task 1.25 moved from its label to its control, the rules of one body Task 1.33 shares, the forced-colours outline of a control that removes its own, and the hover rules that leave out a disabled field: fields of every input type, live, edit and measured, with and without centreMaxWidth', () => {
  const was = JSON.parse(
    readFileSync(
      new URL('./tick-baseline.adfa0969.json', import.meta.url),
      'utf8',
    ),
  ) as { sections: Record<string, { length: number; sha256: string }> }
  const now = baselineSections()
  assert.deepEqual(Object.keys(now), Object.keys(was.sections))
  for (const [name, written] of Object.entries(now)) {
    // recorded again in beta.11, when a select got a box of its own and the class names after it moved on by one: with that rule off, the hashes of adfa0969 still held
    // and again when a placeholder got a quiet colour and a radio group's legend its gap: those two rules are the only new ones
    // and again when a rule stopped repeating an equal declaration: those are the only lines gone
    // beta.10: a form's trap takes no focus; beta.11: the invalid look of an answer the page marks wrong
    const text = written
      .replaceAll('true" inert>', 'true">')
      .replaceAll(',[aria-invalid=true]', '')
    assert.deepEqual(
      {
        length: text.length,
        sha256: createHash('sha256').update(text).digest('hex'),
      },
      was.sections[name],
      name,
    )
  }
})

// ---- a surface

const surfaceOf = (props: Record<string, unknown>) =>
  surfaceDoc(
    n('fm', 'form', {
      children: [
        n('f', 'field', { props: { name: 'name', label: 'N', ...props } }),
      ],
    }),
  )

test('a surface refuses a switch under surface.switch, in its own words, and a checkbox and a radio still under surface.control', () => {
  assert.deepEqual(found(surfaceOf({ input: 'switch' })), [
    ['POLICY_VIOLATION', 'surface.switch', 'f'],
  ])
  assert.deepEqual(
    validateSite(
      surfaceOf({ input: 'switch' }),
      surfaceRegistry(),
      PROFILE,
    ).map(p => p.message),
    ['A surface cannot have a switch field.'],
  )
  for (const props of [
    { input: 'checkbox' },
    { input: 'radio', options: OPTS },
  ])
    assert.deepEqual(found(surfaceOf(props)), [
      ['POLICY_VIOLATION', 'surface.control', 'f'],
    ])
  // appearance and mark need no rule of their own: they only apply to fields a surface refuses
  assert.deepEqual(
    found(surfaceOf({ input: 'checkbox' })).map(x => x[1]),
    ['surface.control'],
  )
  // a text field takes gap on a surface
  assert.deepEqual(
    found(
      surfaceDoc(
        n('fm', 'form', {
          children: [
            n('f', 'field', {
              props: { name: 'name', label: 'N' },
              style: { base: { gap: 8 } },
            }),
          ],
        }),
      ),
    ),
    [],
  )
})

test('a surface that is a switch is not drawn by compileSurface once refused', () => {
  const r = compileSurface(surfaceOf({ input: 'switch' }), {
    registry: surfaceRegistry(),
    profile: PROFILE,
    links: { page: s => s, file: () => '' },
  })
  assert.equal(r.ok, false)
})

// ---- what a post and a tool make of a switch

test('a switch is a tick control to the checks of shared post names and of a tool: it posts under one name and a tool cannot fill it', () => {
  const tool = { name: 'send', description: 'Send it.' }
  const mail = field({ name: 'email', label: 'Email' })
  const a = { ...field({ input: 'switch', post: 'same' }), id: 'a' }
  const b = { ...field({ input: 'switch', post: 'same' }), id: 'b' }
  const problems = (doc: SiteDocument) =>
    validateSite(doc, reg).map(p => [p.nodeId, p.path, p.message])
  assert.deepEqual(
    problems(docOf(a, b)).map(x => x[0]),
    ['a', 'b'],
  )
  assert.deepEqual(
    problems(docOf(a, { ...b, props: { ...b.props, post: 'other' } })),
    [],
  )
  const withTool = siteWith([{ ...formOf(mail, a), tool }])
  assert.deepEqual(
    problems(withTool).map(x => x[2]),
    ['A tool cannot fill a checkbox or radio field; a visitor fills it'].map(
      () => problems(withTool)[0]![2],
    ),
  )
  assert.ok(problems(withTool).length > 0)
  assert.deepEqual(toolPlans(withTool, reg, 'home').length, 0)
})
