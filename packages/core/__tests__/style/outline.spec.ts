import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import type {
  Decl,
  Look,
  Node,
  Problem,
  ShadowLayerValue,
} from '../../src/document/index.ts'
import { compileStyles } from '../../src/compile/styles.ts'
import { WRITE_ORDER } from '../../src/document/layers.ts'
import { plan } from '../../src/ops/index.ts'
import { checkStyle, declCss, PROPS } from '../../src/style/decl.ts'
import { defaultSiteStyles } from '../../src/style/index.ts'
import { DECL_SCHEMAS } from '../../src/style/declSchema.ts'
import { focusMarkProblems } from '../../src/validate/focusMark.ts'
import { validateSite } from '../../src/validate/index.ts'
import { RING_KEYS } from '../../src/validate/focusMark.ts'
import { createRegistry, API_VERSION } from '../../src/registry/index.ts'
import {
  found,
  n,
  PROFILE,
  surfaceDoc,
  surfaceRegistry,
} from '../surfaceKit.ts'
import { LOOK, node as plain, siteWith } from '../kit.ts'
import {
  comp,
  fs,
  holder,
  item,
  listOver,
  master,
  put,
  reg,
  using,
  withComps,
} from '../validate/helpers.ts'

const ctx = { fileUrl: () => undefined, fontFamily: () => 'x' }
const RING = { x: 0, y: 0, blur: 0, spread: 3, color: '#3b82f680' }
const BRAND = { color: 'brand' }
const check = (kind: string, style: unknown) =>
  checkStyle(kind as 'button', style)
const clean = (kind: string, style: unknown) => {
  const r = check(kind, style)
  assert.deepEqual(r.problems, [])
  return r.style!
}

test('outline takes none or { color, width?, offset? } and writes only what was given', () => {
  const css = (outline: unknown, layer = 'focus') =>
    declCss(clean('button', { [layer]: { outline } })[layer as 'focus']!, ctx)
  assert.equal(css('none'), 'outline:none')
  // a colour alone keeps the outline the element already has, and recolours it
  assert.equal(css(BRAND), 'outline-color:var(--s-brand)')
  assert.equal(
    css({ color: '#3b82f680' }, 'darkFocus'),
    'outline-color:#3b82f680',
  )
  assert.equal(
    css({ color: { style: 'x' } }),
    'outline-color:var(--s-c-x)',
    'a site colour',
  )
  assert.equal(
    css({ ...BRAND, offset: -2 }),
    'outline-color:var(--s-brand);outline-offset:-2px',
  )
  assert.equal(css({ ...BRAND, width: 2 }), 'outline:2px solid var(--s-brand)')
  assert.equal(
    css({ color: '#112233', width: 1, offset: 0 }),
    'outline:1px solid #112233;outline-offset:0px',
  )
})

test('each bad outline is refused at its own path, in words that say what to do', () => {
  const at = (kind: string, outline: unknown, layer = 'focus') => {
    const r = check(kind, { [layer]: { outline } })
    assert.equal(r.problems.length, 1, JSON.stringify(outline))
    return r.problems[0]!
  }
  for (const v of [
    'auto',
    'solid',
    '',
    1,
    true,
    null,
    [],
    {},
    { width: 2 },
    { offset: 2 },
    { ...BRAND, style: 'dashed' },
    { ...BRAND, extra: 1 },
    { ...BRAND, width: 0 },
    { ...BRAND, width: 65 },
    { ...BRAND, width: -1 },
    { ...BRAND, width: '2' },
    { ...BRAND, width: NaN },
    { ...BRAND, offset: 101 },
    { ...BRAND, offset: -101 },
    { ...BRAND, offset: '2' },
    { ...BRAND, offset: Infinity },
    { color: 'red' },
    { color: 'red;}' },
    { color: { style: 'A b' } },
    // fully transparent hides the mark as surely as none does
    { color: '#3b82f600' },
    { color: '#00000000', width: 2 },
  ])
    assert.match(
      at('button', v),
      /^style\.focus\.outline(\.\w+)? (needs "color"|has a value that is not allowed|has a key it does not take: "(extra|style)"); it takes /,
      JSON.stringify(v),
    )
  assert.match(at('button', 'auto'), /"none"/)
  assert.match(
    at('field', { color: 'red' }, 'darkFocus'),
    /^style\.darkFocus\.outline\.color has a value/,
  )
})

test('an outline belongs in the focus layer or the darkFocus layer, and any other layer says so', () => {
  const sentence = (label: string) =>
    `${label}.outline does not belong in this layer: an outline is the focus mark, so set it in style.focus (or style.darkFocus for the dark scheme)`
  for (const kind of ['button', 'icon', 'field'])
    for (const layer of ['focus', 'darkFocus'])
      assert.deepEqual(
        check(kind, { [layer]: { outline: BRAND } }).problems,
        [],
        `${kind} ${layer}`,
      )
  for (const layer of [
    'base',
    'tablet',
    'phone',
    'hover',
    'pressed',
    'current',
    'dark',
    'darkHover',
  ])
    for (const outline of ['none', BRAND])
      assert.deepEqual(
        check('button', { [layer]: { outline } }).problems,
        [sentence(`style.${layer}`)],
        layer,
      )
  for (const layer of ['open', 'checked', 'invalid'])
    assert.deepEqual(
      check('field', { [layer]: { outline: 'none' } }).problems,
      layer === 'open'
        ? [`style.open does not apply to field`]
        : [sentence(`style.${layer}`)],
    )
  assert.deepEqual(
    check('button', {
      when: [{ state: 'tab', is: 'on', decl: { outline: 'none' } }],
    }).problems,
    [sentence('style.when[0].decl')],
  )
})

test('outline applies to a button, an icon, a field and a details, and to no other kind', () => {
  for (const kind of ['button', 'icon', 'field', 'details'])
    assert.deepEqual(
      check(kind, { focus: { outline: BRAND } }).problems,
      [],
      kind,
    )
  for (const kind of [
    'box',
    'row',
    'column',
    'grid',
    'free',
    'list',
    'text',
    'image',
    'divider',
    'menu',
    'video',
    'shape',
    'form',
    'table',
  ])
    assert.deepEqual(
      check(kind, { base: { outline: BRAND } }).problems,
      [`style.base.outline does not apply to ${kind}`],
      kind,
    )
})

test('the authoring schema holds outline and agrees with the check', () => {
  assert.ok(PROPS.outline)
  assert.deepEqual(DECL_SCHEMAS.outline, {
    anyOf: [
      { enum: ['none'] },
      {
        type: 'object',
        properties: {
          color: DECL_SCHEMAS.color,
          width: { type: 'number', minimum: 1, maximum: 64 },
          offset: { type: 'number', minimum: -100, maximum: 100 },
        },
        required: ['color'],
        additionalProperties: false,
      },
    ],
  })
})

// ---- the focus-mark guard, on the applied style of a node -----------------------------------

const go = (style: unknown, kind = 'button'): Node =>
  ({
    id: 'go',
    kind,
    name: 'go',
    slot: fs(),
    props:
      kind === 'button'
        ? { label: 'Go', link: { url: 'https://x.org' } }
        : kind === 'icon'
          ? { name: 'star', link: { url: 'https://x.org' } }
          : { name: 'email', label: 'Email' },
    style,
  }) as Node
const NONE = { outline: 'none' }
const ringed = { ...NONE, shadow: RING }
/** A page holding the node; a field sits in a form. */
const pageOf = (w: Node) =>
  put(
    w.kind === 'field'
      ? {
          id: 'fm',
          kind: 'form',
          name: 'Fm',
          slot: fs(),
          children: [{ ...w, slot: {} }],
        }
      : w,
  )
const goIn = (style: unknown, kind = 'button'): Node => ({
  ...go(style, kind),
  slot: {},
})
const paths = (doc: unknown, r = reg) =>
  validateSite(doc, r).map(p => [p.nodeId, p.path])
const refused = (style: unknown, kind = 'button') =>
  paths(pageOf(go(style, kind)))
const MESSAGE_A =
  /^Its (style\.\w+)\.outline removes the focus outline and leaves keyboard focus with no mark; give (style\.\w+) a shadow that draws or a whole border, border: \{ width, color \}, or keep the outline\.$/

test('a focus layer that removes the outline and draws a shadow or a border passes; none alone does not', () => {
  for (const focus of [
    ringed,
    { ...NONE, shadow: 'soft' },
    { ...NONE, shadow: [RING, { ...RING, spread: 0, blur: 4 }] },
    { ...NONE, border: { width: 2, color: 'brand' } },
    { ...NONE, borderBottom: { width: 1, color: 'brand' } },
    { ...ringed, borderColor: 'ink' },
  ]) {
    assert.deepEqual(
      validateSite(pageOf(go({ focus })), reg),
      [],
      JSON.stringify(focus),
    )
  }
  for (const kind of ['button', 'icon', 'field'])
    assert.deepEqual(refused({ focus: ringed }, kind), [], kind)
  for (const focus of [NONE, { ...NONE, bg: 'brand' }])
    assert.deepEqual(
      refused({ focus }),
      [['go', 'style.focus.outline']],
      JSON.stringify(focus),
    )
  // a colour alone is not a whole border: refused at the key
  assert.deepEqual(refused({ focus: { ...NONE, borderColor: 'brand' } }), [
    ['go', 'style.focus.borderColor'],
  ])
  const p = validateSite(pageOf(go({ focus: NONE })), reg)
  assert.match(p[0]!.message, MESSAGE_A)
  assert.equal(p[0]!.code, 'INVALID_NODE')
})

test('a replacement that draws nothing is no replacement (review finding 3)', () => {
  for (const focus of [
    { ...NONE, shadow: { x: 0, y: 0, blur: 0, spread: 0, color: 'brand' } },
    { ...NONE, shadow: { x: 0, y: 0, blur: 0, spread: -3, color: 'brand' } },
    { ...NONE, shadow: { ...RING, color: '#3b82f600' } },
    {
      ...NONE,
      shadow: [
        { ...RING, spread: 0 },
        { ...RING, color: '#00000000' },
      ],
    },
  ])
    assert.deepEqual(
      refused({ focus }),
      [['go', 'style.focus.shadow']],
      JSON.stringify(focus),
    )
  // a border that draws nothing is refused at its key
  for (const [focus, key] of [
    [{ ...NONE, border: { width: 0, color: 'brand' } }, 'border'],
    [{ ...NONE, borderTop: { width: 0, color: 'brand' } }, 'borderTop'],
    [{ ...NONE, border: { width: 2, color: '#3b82f600' } }, 'border'],
  ] as const)
    assert.deepEqual(
      refused({ focus }),
      [['go', `style.focus.${key}`]],
      JSON.stringify(focus),
    )
})

test('a layer written after focus that sets the ring takes the mark away, in the layer that did it (review finding 1)', () => {
  const at = (extra: object) => refused({ focus: ringed, ...extra })
  const sentence = (doc: unknown) => validateSite(doc as never, reg)[0]!.message
  // light: the states and the width layers written after focus
  for (const layer of ['current', 'tablet', 'phone'])
    assert.deepEqual(
      at({ [layer]: { shadow: 'soft' } }),
      [['go', `style.${layer}.shadow`]],
      layer,
    )
  for (const layer of ['checked', 'invalid'])
    assert.deepEqual(
      refused({ focus: ringed, [layer]: { shadow: 'soft' } }, 'field'),
      [['go', `style.${layer}.shadow`]],
      layer,
    )
  assert.deepEqual(
    refused({ focus: ringed, invalid: { borderColor: 'brand' } }, 'field'),
    [],
  )
  assert.deepEqual(
    paths(
      put(
        holder({}, [
          goIn({
            focus: ringed,
            when: [{ state: 'tab', is: 'papers', decl: { shadow: 'soft' } }],
          }),
        ]),
      ),
    ),
    [['go', 'style.when[0].decl.shadow']],
  )
  // the review's realistic kit case: a shadow in dark replaces the ring in dark
  assert.deepEqual(at({ dark: { shadow: 'soft' } }), [
    ['go', 'style.dark.shadow'],
  ])
  assert.deepEqual(at({ darkHover: { shadow: 'soft' } }), [
    ['go', 'style.darkHover.shadow'],
  ])
  assert.match(
    sentence(pageOf(go({ focus: ringed, dark: { shadow: 'soft' } }))),
    /^Its style\.dark\.shadow replaces the focus ring in the dark scheme, and the focus outline is removed, so keyboard focus has no mark there; set the ring again in style\.darkFocus, or give style\.focus or style\.darkFocus a border that style\.dark leaves alone, or keep the outline\.$/,
  )
  assert.match(
    sentence(pageOf(go({ focus: ringed, phone: { shadow: 'soft' } }))),
    /^Its style\.phone\.shadow replaces the focus ring on a phone, and the focus outline is removed, so keyboard focus has no mark there; draw the focus mark with a border in style\.focus that style\.phone leaves alone, or keep the outline\.$/,
  )
  // darkFocus sets the ring again
  assert.deepEqual(
    at({ dark: { shadow: 'soft' }, darkFocus: { shadow: RING } }),
    [],
  )
  // ...but not with a ring that draws nothing: the key that fails in dark, and the sentence says so
  const zero = { ...RING, spread: 0 }
  assert.deepEqual(
    at({ dark: { shadow: 'soft' }, darkFocus: { shadow: zero } }),
    [['go', 'style.darkFocus.shadow']],
  )
  assert.equal(
    sentence(
      pageOf(
        go({
          focus: ringed,
          dark: { shadow: 'soft' },
          darkFocus: { shadow: zero },
        }),
      ),
    ),
    'Its style.darkFocus.shadow draws no focus ring in the dark scheme, and the focus outline is removed; give style.darkFocus a shadow that draws or a whole border, border: { width, color }, or keep the outline.',
  )
  // a border key in a layer after a border ring takes that ring
  assert.deepEqual(
    refused({
      focus: { ...NONE, border: { width: 2, color: 'brand' } },
      dark: { borderColor: 'ink' },
    }),
    [['go', 'style.dark.borderColor']],
  )
  // the kit's outline button: a shadow ring with a border colour that dark changes; the ring survives
  assert.deepEqual(
    at({
      focus: { ...ringed, borderColor: 'brand' },
      dark: { borderColor: 'ink' },
    }),
    [],
  )
  // a state that changes another property leaves the ring alone
  assert.deepEqual(at({ current: { borderColor: 'brand' } }), [])
  // the momentary pressed layer does not count
  assert.deepEqual(at({ pressed: { shadow: 'soft' } }), [])
  // a layer written before focus does not either
  assert.deepEqual(
    at({ hover: { shadow: 'soft' }, base: { shadow: 'soft' } }),
    [],
  )
})

test('the dark scheme is judged with the focus layers of dark, in the compiler order', () => {
  const ok = (style: object) => refused(style)
  // none set only for dark: light keeps its outline, dark needs a mark
  assert.deepEqual(ok({ darkFocus: NONE }), [['go', 'style.darkFocus.outline']])
  assert.deepEqual(ok({ darkFocus: ringed }), [])
  // light none with a ring: a colour-only darkFocus outline brings nothing back, and the ring still shows in dark
  assert.deepEqual(ok({ focus: ringed, darkFocus: { outline: BRAND } }), [])
  // light ring, dark none: the light ring still shows in dark
  assert.deepEqual(ok({ focus: ringed, darkFocus: NONE }), [])
  assert.deepEqual(
    ok({ focus: ringed, dark: { shadow: 'soft' }, darkFocus: NONE }),
    [['go', 'style.dark.shadow']],
  )
  assert.deepEqual(
    ok({ focus: NONE, darkFocus: { shadow: { ...RING, spread: 0 } } }),
    [['go', 'style.focus.outline']],
    'a dark ring that draws nothing, and no ring in light',
  )
  // the one ordered list the compiler writes from
  assert.deepEqual(
    [...WRITE_ORDER],
    [
      'base',
      'hover',
      'pressed',
      'focus',
      'current',
      'open',
      'expanded',
      'checked',
      'invalid',
      'dark',
      'darkHover',
      'darkFocus',
      'focusWithin',
      'disabled',
      'when',
      'tablet',
      'md',
      'sm',
      'phone',
    ],
  )
  const order = Object.fromEntries(WRITE_ORDER.map((l, i) => [l, i]))
  // a paint key, which every layer takes (the dark state layers take paint only)
  const decl = (i: number) => ({ radius: i + 1 })
  const style = {
    ...Object.fromEntries(
      WRITE_ORDER.filter(
        l =>
          l !== 'when' &&
          l !== 'open' &&
          l !== 'expanded' &&
          l !== 'checked' &&
          l !== 'invalid' &&
          l !== 'focusWithin',
      ).map(l => [l, decl(order[l]!)]),
    ),
    when: [{ state: 'tab', is: 'on', decl: decl(order.when!) }],
  }
  const { css } = compileStyles(
    {
      id: 'root',
      kind: 'free',
      name: 'P',
      slot: {},
      children: [go(style)],
    } as Node,
    { look, mode: 'live', style: ctx },
  )
  const seen = WRITE_ORDER.filter(
    l => !['open', 'expanded', 'checked', 'invalid', 'focusWithin'].includes(l),
  ).map(l => css.indexOf(`radius:${order[l]! + 1}px`))
  assert.ok(
    seen.every(i => i >= 0),
    JSON.stringify(seen),
  )
  assert.deepEqual(
    [...seen].sort((a, b) => a - b),
    seen,
    'written in WRITE_ORDER',
  )
  // the layers only a field takes (checked, invalid) are written in their places too: every layer a field has, in one sheet
  const own = WRITE_ORDER.filter(
    l => !['pressed', 'current', 'open', 'expanded', 'focusWithin'].includes(l),
  )
  const fieldStyle = {
    ...Object.fromEntries(
      own.filter(l => l !== 'when').map(l => [l, decl(order[l]!)]),
    ),
    when: [{ state: 'tab', is: 'on', decl: decl(order.when!) }],
  }
  const field = {
    ...go(fieldStyle, 'field'),
    slot: {},
  } as Node
  const sheetOfField = compileStyles(
    page({
      id: 'fm',
      kind: 'form',
      name: 'Fm',
      slot: {},
      children: [field],
    } as Node),
    { look, mode: 'live', style: ctx },
  ).css
  const placed = own.map(l => sheetOfField.indexOf(`radius:${order[l]! + 1}px`))
  assert.ok(
    placed.every(i => i >= 0),
    JSON.stringify(placed),
  )
  assert.deepEqual(
    [...placed].sort((a, b) => a - b),
    placed,
    'a field writes its layers in WRITE_ORDER',
  )
  // the layer only a container takes: a box with every layer it has
  const held = WRITE_ORDER.filter(
    l =>
      ![
        'pressed',
        'focus',
        'current',
        'expanded',
        'checked',
        'invalid',
        'darkFocus',
      ].includes(l),
  )
  // a radius the look's own `--s-radius` cannot match
  const wide = (i: number) => ({ radius: i + 31 })
  const boxSheet = compileStyles(
    {
      id: 'root',
      kind: 'free',
      name: 'P',
      slot: {},
      children: [
        {
          id: 'bx',
          kind: 'box',
          name: 'bx',
          slot: {},
          style: {
            ...Object.fromEntries(
              held.filter(l => l !== 'when').map(l => [l, wide(order[l]!)]),
            ),
            when: [{ state: 'tab', is: 'on', decl: wide(order.when!) }],
          },
        },
      ],
    } as Node,
    { look, mode: 'live', style: ctx },
  ).css
  const boxed = held.map(l => boxSheet.indexOf(`radius:${order[l]! + 31}px`))
  assert.ok(
    boxed.every(i => i >= 0),
    JSON.stringify(boxed),
  )
  assert.deepEqual(
    [...boxed].sort((a, b) => a - b),
    boxed,
    'a box writes its layers in WRITE_ORDER',
  )
  assert.ok(held.includes('focusWithin'))
})

test('a state layer that replaces the ring says which property to use instead, with one "while" at most', () => {
  const sentence = (style: object, kind = 'button') =>
    validateSite(pageOf(go(style, kind)), reg)[0]!.message
  assert.equal(
    sentence({ focus: ringed, invalid: { shadow: 'soft' } }, 'field'),
    'Its style.invalid.shadow replaces the focus ring when invalid, and the focus outline is removed, so keyboard focus has no mark there; draw the focus mark with a border in style.focus that style.invalid leaves alone, or keep the outline.',
  )
  assert.equal(
    sentence(
      {
        focus: { ...NONE, border: { width: 2, color: 'brand' } },
        checked: { borderColor: 'ink' },
      },
      'field',
    ),
    'Its style.checked.borderColor replaces the focus ring when checked, and the focus outline is removed, so keyboard focus has no mark there; draw the focus mark with a shadow in style.focus that style.checked leaves alone, or keep the outline.',
  )
})

const BORDER = { width: 2, color: 'brand' }
const edge = { ...NONE, border: BORDER }

test('a border is judged as the compiler writes it: a second border key in the same focus layer can empty it', () => {
  // refused at the first border key, the border
  const out = [['go', 'style.focus.border']]
  for (const extra of [
    { borderWidth: 0 },
    { borderWidth: [0, 0, 0, 0] },
    { borderColor: '#00000000' },
    { input: { border: '#00000000' } },
  ])
    assert.deepEqual(
      refused({ focus: { ...edge, ...extra } }, 'field'),
      out,
      JSON.stringify(extra),
    )
  // the same with a side border
  assert.deepEqual(
    refused({ focus: { ...NONE, borderBottom: BORDER, borderWidth: 0 } }),
    [['go', 'style.focus.borderBottom']],
  )
  assert.deepEqual(
    refused({
      focus: { ...NONE, borderBottom: BORDER, borderColor: '#00000000' },
    }),
    [['go', 'style.focus.borderBottom']],
  )
  // a wider or a recoloured border is still a border
  for (const extra of [
    { borderWidth: 3 },
    { borderWidth: [0, 0, 3, 0] },
    { borderColor: 'ink' },
    { input: { border: 'ink' } },
  ])
    assert.deepEqual(
      refused({ focus: { ...edge, ...extra } }, 'field'),
      [],
      JSON.stringify(extra),
    )
  // a colour alone is not counted: the border must be written whole in the focus layer
  assert.deepEqual(
    refused({ focus: { ...NONE, input: { border: 'ink' } } }, 'field'),
    [['go', 'style.focus.input.border']],
  )
})

test('in dark a border is read in darkFocus alone when darkFocus sets a border key: a width or a colour there is not a whole border', () => {
  // a border of focus that darkFocus only recolours or widens is drawn in CSS, but the mark layer is darkFocus, and it is not whole
  for (const [darkFocus, key] of [
    [{ borderColor: 'ink' }, 'borderColor'],
    [{ borderWidth: 3 }, 'borderWidth'],
    [{ borderWidth: 0 }, 'borderWidth'],
    [{ borderColor: '#00000000' }, 'borderColor'],
  ] as const)
    assert.deepEqual(
      refused({ focus: edge, darkFocus }),
      [['go', `style.darkFocus.${key}`]],
      JSON.stringify(darkFocus),
    )
  assert.equal(
    validateSite(
      pageOf(go({ focus: edge, darkFocus: { borderWidth: 0 } })),
      reg,
    )[0]!.message,
    'Its style.darkFocus.borderWidth is not counted as a focus mark in the dark scheme, and the focus outline is removed: a border marks focus only when one focus layer writes it whole, as border: { width, color }, 1 px or more and not in a clear colour. Write it so in style.darkFocus, give style.darkFocus a shadow that draws, or keep the outline.',
  )
  // a layer between the two is not read either
  assert.deepEqual(
    refused({
      focus: edge,
      dark: { borderWidth: 0 },
      darkFocus: { borderColor: 'ink' },
    }),
    [['go', 'style.darkFocus.borderColor']],
  )
  // the border whole in darkFocus passes
  assert.deepEqual(
    refused({
      focus: edge,
      darkFocus: { border: { ...BORDER, color: 'ink' } },
    }),
    [],
  )
  // none only in darkFocus, with nothing drawn: the dark scheme, at the none
  const p = validateSite(pageOf(go({ darkFocus: NONE })), reg)
  assert.deepEqual(
    p.map(x => x.path),
    ['style.darkFocus.outline'],
  )
  assert.match(
    p[0]!.message,
    /no mark in the dark scheme; give style\.darkFocus a shadow/,
  )
})

test("a field's input.border is a border key, the same as borderColor, in a later layer", () => {
  const style = (dark: object) => ({ focus: edge, dark })
  assert.deepEqual(refused(style({ input: { border: 'line' } }), 'field'), [
    ['go', 'style.dark.input.border'],
  ])
  assert.deepEqual(refused(style({ borderColor: 'line' }), 'field'), [
    ['go', 'style.dark.borderColor'],
  ])
  // another key of input is not a border key
  assert.deepEqual(refused(style({ input: { bg: 'bg' } }), 'field'), [])
})

test("an outline colour that is a site style reads each scheme's colour, in focus and in darkFocus", () => {
  const { css, classOf } = sheet(
    page(
      go({
        focus: { outline: { color: { style: 'x' } } },
        darkFocus: { outline: { color: { style: 'x' } } },
      }),
    ),
    {
      styles: {
        ...defaultSiteStyles(look),
        colors: [
          { id: 'x', name: 'X', value: '#112233', darkValue: '#aabbcc' },
        ],
      },
    },
  )
  const k = classOf.get('go')!
  const rule = `.${k}:where(:focus-visible){outline-color:var(--s-c-x)}`
  // light: the variable holds the light value, and focus writes the rule
  assert.ok(css.includes(';--s-c-x:#112233}'), css)
  assert.ok(css.includes(rule), css)
  // dark: the variable holds the dark value under both dark paths, and darkFocus writes the rule under both
  assert.ok(css.includes('.s-site.s-scheme-dark{--s-c-x:#aabbcc}'), css)
  assert.ok(
    css.includes(
      '@media (prefers-color-scheme: dark){.s-site.s-scheme-auto{--s-c-x:#aabbcc}',
    ),
    css,
  )
  assert.ok(css.includes(`:where(.s-site.s-scheme-dark) ${rule}`), css)
  assert.ok(
    css.includes(
      `@media (prefers-color-scheme: dark){:where(.s-site.s-scheme-auto) ${rule}`,
    ),
    css,
  )
})

test('a border width or colour with no border of its own is not counted as a focus mark', () => {
  const out = [['go', 'style.focus.borderWidth']]
  // the rest of that border comes from a layer the check does not read: write the border whole
  for (const extra of [
    { borderWidth: 2 },
    { borderWidth: 2, borderColor: 'brand' },
    { borderWidth: [0, 0, 2, 0] },
    { borderWidth: 0 },
    { borderWidth: [0, 0, 0, 0] },
    { borderWidth: 2, borderColor: '#00000000' },
  ])
    assert.deepEqual(
      refused({ focus: { ...NONE, ...extra } }),
      out,
      JSON.stringify(extra),
    )
  assert.deepEqual(refused({ focus: { ...NONE, borderColor: 'brand' } }), [
    ['go', 'style.focus.borderColor'],
  ])
  assert.deepEqual(
    refused(
      { focus: { ...NONE, borderWidth: 2, input: { border: 'ink' } } },
      'field',
    ),
    out,
  )
  // the base layer reserves a clear border and focus only sets a width: a 2 px transparent border is no mark
  const clear = { border: { width: 1, color: '#00000000' } }
  assert.deepEqual(
    refused({ base: clear, focus: { ...NONE, borderWidth: 2 } }),
    out,
  )
  // its dark twin: dark sets the clear colour, darkFocus a width
  assert.deepEqual(
    refused({
      base: { border: BORDER },
      dark: { borderColor: '#00000000' },
      darkFocus: { ...NONE, borderWidth: 2 },
    }),
    [['go', 'style.darkFocus.borderWidth']],
  )
  // the way out is one key: the border whole
  assert.deepEqual(
    refused({ base: clear, focus: { ...NONE, border: BORDER } }),
    [],
  )
  // a later layer that sets a width takes a border ring, as one that sets any border key does
  assert.deepEqual(refused({ focus: edge, dark: { borderWidth: 3 } }), [
    ['go', 'style.dark.borderWidth'],
  ])
})

test('a later layer that takes a border ring is named by the first border key it sets, in the compiler order', () => {
  // `border` is written before `borderColor`, and `borderTop` before `borderWidth`
  assert.deepEqual(
    refused({
      focus: edge,
      phone: { borderColor: 'ink', border: { width: 1, color: 'line' } },
    }),
    [['go', 'style.phone.border']],
  )
  assert.deepEqual(
    refused({
      focus: edge,
      dark: { borderWidth: 3, borderTop: { width: 1, color: 'line' } },
    }),
    [['go', 'style.dark.borderTop']],
  )
})

test('a dark state layer says when it applies', () => {
  const p = validateSite(
    pageOf(go({ focus: ringed, darkHover: { shadow: 'soft' } })),
    reg,
  )
  assert.equal(
    p[0]!.message,
    'Its style.darkHover.shadow replaces the focus ring in the dark scheme on hover, and the focus outline is removed, so keyboard focus has no mark there; set the ring again in style.darkFocus, or give style.focus or style.darkFocus a border that style.darkHover leaves alone, or keep the outline.',
  )
})

/** The node's problems as path and whole sentence. */
const said = (style: unknown, kind = 'button') =>
  validateSite(pageOf(go(style, kind)), reg).map(p => [p.path, p.message])
const tick = (style: unknown, input = 'checkbox') =>
  ({
    ...go(style, 'field'),
    props: {
      name: 'subject',
      label: 'Tick',
      input,
      ...(input === 'radio'
        ? {
            options: [
              { value: 'a', label: 'A' },
              { value: 'b', label: 'B' },
            ],
          }
        : {}),
    },
  }) as Node

test('documents that drew nothing are refused in the scheme where nothing is drawn (re-review 3)', () => {
  // a colour-only darkFocus outline does not bring the removed outline back, so dark's shadow takes the ring
  assert.deepEqual(
    said({
      focus: ringed,
      dark: { shadow: 'soft' },
      darkFocus: { outline: BRAND },
    }),
    [
      [
        'style.dark.shadow',
        'Its style.dark.shadow replaces the focus ring in the dark scheme, and the focus outline is removed, so keyboard focus has no mark there; set the ring again in style.darkFocus, or give style.focus or style.darkFocus a border that style.dark leaves alone, or keep the outline.',
      ],
    ],
  )
  // an outline object with a width does
  assert.deepEqual(
    said({
      focus: ringed,
      dark: { shadow: 'soft' },
      darkFocus: { outline: { ...BRAND, width: 2 } },
    }),
    [],
  )
  // darkHover is not on while the node is only focused: darkFocus's colour alone is the mark layer, and it is not whole
  assert.deepEqual(
    said({
      focus: edge,
      dark: { borderWidth: 0 },
      darkHover: { borderWidth: 2 },
      darkFocus: { borderColor: 'brand' },
    }),
    [
      [
        'style.darkFocus.borderColor',
        'Its style.darkFocus.borderColor is not counted as a focus mark in the dark scheme, and the focus outline is removed: a border marks focus only when one focus layer writes it whole, as border: { width, color }, 1 px or more and not in a clear colour. Write it so in style.darkFocus, give style.darkFocus a shadow that draws, or keep the outline.',
      ],
    ],
  )
  // a tick field's border is on its row and input.border on its box: input.border never gives the row's border a colour
  assert.deepEqual(
    validateSite(
      pageOf(
        tick({
          focus: {
            ...NONE,
            border: { width: 2, color: '#00000000' },
            input: { border: 'brand' },
          },
        }),
      ),
      reg,
    ).map(p => [p.nodeId, p.path, p.message]),
    [
      [
        'go',
        'style.focus.border',
        'Its style.focus.border is not counted as a focus mark, and the focus outline is removed: a border marks focus only when one focus layer writes it whole, as border: { width, color }, 1 px or more and not in a clear colour. Write it so in style.focus, give style.focus a shadow that draws, or keep the outline.',
      ],
    ],
  )
  // surface writes a border and a box-shadow, so a later surface takes either ring
  assert.deepEqual(said({ focus: ringed, dark: { surface: 'card' } }), [
    [
      'style.dark.surface',
      'Its style.dark.surface replaces the focus ring in the dark scheme, and the focus outline is removed, so keyboard focus has no mark there; set the ring again in style.darkFocus, or keep the outline.',
    ],
  ])
  assert.deepEqual(said({ focus: edge, phone: { surface: 'card' } }), [
    [
      'style.phone.surface',
      'Its style.phone.surface replaces the focus ring on a phone, and the focus outline is removed, so keyboard focus has no mark there; remove surface from style.phone, or keep the outline.',
    ],
  ])
  // limit: the guard reads the document's structure, not site colours, so a site colour that is itself clear passes
  const ghost = put(
    go({ focus: { ...NONE, border: { width: 2, color: { style: 'ghost' } } } }),
  )
  ghost.styles = {
    ...defaultSiteStyles(look),
    colors: [{ id: 'ghost', name: 'Ghost', value: '#ffffff00' }],
  } as never
  assert.deepEqual(paths(ghost), [])
})

test('each sentence the guard says is true of its document, and the edit it advises is accepted', () => {
  const S1 =
    'Its style.focus.outline removes the focus outline and leaves keyboard focus with no mark; give style.focus a shadow that draws or a whole border, border: { width, color }, or keep the outline.'
  assert.deepEqual(said({ focus: NONE }), [['style.focus.outline', S1]])
  for (const focus of [ringed, edge])
    assert.deepEqual(said({ focus }), [], JSON.stringify(focus))
  assert.deepEqual(said({ darkFocus: NONE }), [
    [
      'style.darkFocus.outline',
      'Its style.darkFocus.outline removes the focus outline and leaves keyboard focus with no mark in the dark scheme; give style.darkFocus a shadow that draws or a whole border, border: { width, color }, or keep the outline.',
    ],
  ])
  for (const darkFocus of [ringed, edge])
    assert.deepEqual(said({ darkFocus }), [], JSON.stringify(darkFocus))
  // a width and a colour in one layer draw a 2 px border here, but not whole: "not counted", at the first border key
  const pair = { ...NONE, borderWidth: 2, borderColor: 'brand' }
  assert.deepEqual(said({ focus: pair }), [
    [
      'style.focus.borderWidth',
      'Its style.focus.borderWidth is not counted as a focus mark, and the focus outline is removed: a border marks focus only when one focus layer writes it whole, as border: { width, color }, 1 px or more and not in a clear colour. Write it so in style.focus, give style.focus a shadow that draws, or keep the outline.',
    ],
  ])
  assert.deepEqual(said({ focus: edge }), [])
  assert.deepEqual(said({ focus: { ...pair, shadow: RING } }), [])
  // in dark: darkFocus is the mark layer, and only its own keys are read
  assert.deepEqual(said({ focus: edge, darkFocus: { borderWidth: 3 } }), [
    [
      'style.darkFocus.borderWidth',
      'Its style.darkFocus.borderWidth is not counted as a focus mark in the dark scheme, and the focus outline is removed: a border marks focus only when one focus layer writes it whole, as border: { width, color }, 1 px or more and not in a clear colour. Write it so in style.darkFocus, give style.darkFocus a shadow that draws, or keep the outline.',
    ],
  ])
  for (const darkFocus of [
    { border: { ...BORDER, width: 3 } },
    { borderWidth: 3, shadow: RING },
  ])
    assert.deepEqual(
      said({ focus: edge, darkFocus }),
      [],
      JSON.stringify(darkFocus),
    )
  // a darkFocus shadow that draws nothing
  const zero = { ...RING, spread: 0 }
  assert.deepEqual(
    said({
      focus: ringed,
      dark: { shadow: 'soft' },
      darkFocus: { shadow: zero },
    }),
    [
      [
        'style.darkFocus.shadow',
        'Its style.darkFocus.shadow draws no focus ring in the dark scheme, and the focus outline is removed; give style.darkFocus a shadow that draws or a whole border, border: { width, color }, or keep the outline.',
      ],
    ],
  )
  for (const darkFocus of [{ shadow: RING }, { shadow: zero, border: BORDER }])
    assert.deepEqual(
      said({ focus: ringed, dark: { shadow: 'soft' }, darkFocus }),
      [],
      JSON.stringify(darkFocus),
    )
  // in light too, a shadow that draws nothing is refused at its key
  assert.deepEqual(said({ focus: { ...NONE, shadow: zero } }), [
    [
      'style.focus.shadow',
      'Its style.focus.shadow draws no focus ring, and the focus outline is removed; give style.focus a shadow that draws or a whole border, border: { width, color }, or keep the outline.',
    ],
  ])
  for (const focus of [ringed, { ...NONE, shadow: zero, border: BORDER }])
    assert.deepEqual(said({ focus }), [], JSON.stringify(focus))
  // a ring that is not whole in darkFocus is named where it fails, and the taker's way out does not offer the property already set
  const kept = { ...ringed, border: BORDER }
  assert.deepEqual(
    said({
      focus: kept,
      darkFocus: { borderColor: 'ink' },
      phone: { shadow: 'soft' },
    }),
    [
      [
        'style.darkFocus.borderColor',
        'Its style.darkFocus.borderColor is not counted as a focus mark in the dark scheme, and the focus outline is removed: a border marks focus only when one focus layer writes it whole, as border: { width, color }, 1 px or more and not in a clear colour. Write it so in style.darkFocus, give style.darkFocus a shadow that draws, or keep the outline.',
      ],
      [
        'style.phone.shadow',
        'Its style.phone.shadow replaces the focus ring on a phone, and the focus outline is removed, so keyboard focus has no mark there; remove shadow from style.phone, or keep the outline.',
      ],
    ],
  )
  // each way out is accepted: shadow removed from phone, the border whole in darkFocus, or darkFocus's colour left out
  assert.deepEqual(
    said({ focus: kept, darkFocus: { borderColor: 'ink' }, phone: {} }),
    [],
  )
  for (const darkFocus of [{ border: { ...BORDER, color: 'ink' } }, {}])
    assert.deepEqual(
      said({ focus: kept, darkFocus, phone: { shadow: 'soft' } }),
      [],
      JSON.stringify(darkFocus),
    )
  assert.deepEqual(
    said({
      focus: kept,
      dark: { shadow: 'soft' },
      darkFocus: { borderColor: 'ink' },
    }),
    [
      [
        'style.darkFocus.borderColor',
        'Its style.darkFocus.borderColor is not counted as a focus mark in the dark scheme, and the focus outline is removed: a border marks focus only when one focus layer writes it whole, as border: { width, color }, 1 px or more and not in a clear colour. Write it so in style.darkFocus, give style.darkFocus a shadow that draws, or keep the outline.',
      ],
      [
        'style.dark.shadow',
        'Its style.dark.shadow replaces the focus ring in the dark scheme, and the focus outline is removed, so keyboard focus has no mark there; set the ring again in style.darkFocus, or keep the outline.',
      ],
    ],
  )
  assert.deepEqual(
    said({
      focus: kept,
      dark: { shadow: 'soft' },
      darkFocus: { borderColor: 'ink', shadow: RING },
    }),
    [],
  )
  // mirrored: a darkFocus shadow that draws nothing, and a later border taker
  assert.deepEqual(
    said({
      focus: kept,
      darkFocus: { shadow: zero },
      phone: { borderColor: 'ink' },
    }).map(([path]) => path),
    ['style.darkFocus.shadow', 'style.phone.borderColor'],
  )
  // each ring whose mark layer does not draw it whole is named, in the layer that is its mark layer
  assert.deepEqual(
    said({
      focus: { ...ringed, borderWidth: 2 },
      dark: { shadow: 'soft' },
      darkFocus: { shadow: zero },
    }).map(([path]) => path),
    ['style.darkFocus.shadow', 'style.focus.borderWidth'],
  )
  // the ways out of a taker: the ring again in darkFocus, the other property where the taker leaves it alone, or remove the key
  const both = { ...ringed, border: BORDER }
  assert.deepEqual(said({ focus: both, dark: { shadow: 'soft' } }), [])
  assert.deepEqual(said({ focus: both, darkHover: { shadow: 'soft' } }), [])
  assert.deepEqual(said({ focus: both, phone: { shadow: 'soft' } }), [])
  assert.deepEqual(
    said({ focus: both, invalid: { shadow: 'soft' } }, 'field'),
    [],
  )
  assert.deepEqual(
    said({ focus: both, checked: { borderColor: 'ink' } }, 'field'),
    [],
  )
  assert.deepEqual(
    said({
      focus: ringed,
      dark: { surface: 'card' },
      darkFocus: { shadow: RING },
    }),
    [],
  )
  assert.deepEqual(said({ focus: edge, phone: { bg: 'bg' } }), [])
})

const CHAMFER = { shape: 'chamfer', size: 12 }
/** What cuts a block to its own box or less, and whether a border on all its sides still shows there (read in Chrome: __browser__/focusCut.spec.ts). */
const CUTS: [string, object, boolean][] = [
  ['cut', { cut: CHAMFER }, true],
  ['cut', { cut: { ...CHAMFER, shape: 'notch' } }, true],
  ['mask', { mask: { edge: 'bottom', strength: 50 } }, true],
  ['mask', { mask: { edge: 'radial', strength: 50 } }, false],
  ['fade', { fade: 'top' }, true],
  ['edgeFade', { overflow: 'scroll-x', edgeFade: true }, true],
  ['clip', { clip: 'blob' }, false],
  ['clip', { clip: 'circle' }, true],
]
test('a focus shadow that the block itself cuts off is no mark, in any layer that holds while it is focused; a border is, where the cut leaves the edge', () => {
  for (const kind of ['button', 'icon'])
    for (const [key, decl, edgeShows] of CUTS) {
      const name = `${kind} ${JSON.stringify(decl)}`
      for (const layer of ['base', 'hover', 'current', 'focus', 'phone', 'md'])
        if (kind === 'button' || layer !== 'current')
          assert.deepEqual(
            refused(
              layer === 'focus'
                ? { focus: { ...ringed, ...decl } }
                : { [layer]: decl, focus: ringed },
              kind,
            ),
            [['go', `style.${layer}.${key}`]],
            `${name} ${layer}`,
          )
      assert.deepEqual(
        refused({ base: decl, focus: edge }, kind),
        edgeShows ? [] : [['go', `style.base.${key}`]],
        `${name} border`,
      )
      // a border that shows is a mark whatever happens to the shadow beside it
      assert.deepEqual(
        refused({ base: decl, focus: { ...ringed, border: BORDER } }, kind),
        edgeShows ? [] : [['go', `style.base.${key}`]],
        `${name} both`,
      )
      // the outline kept, or nothing asked of it: as before
      for (const focus of [{ shadow: RING }, { outline: BRAND }, undefined])
        assert.deepEqual(
          refused({ base: decl, ...(focus && { focus }) }, kind),
          [],
          name,
        )
    }
  // an entry of a list holds too: a state, a container's width, a neighbour
  for (const [style, path] of [
    [
      { when: [{ state: 'on', is: 'on', decl: { cut: CHAMFER } }] },
      'when[0].decl.cut',
    ],
    [
      { atWidth: [{ min: 200, decl: { cut: CHAMFER } }] },
      'atWidth[0].decl.cut',
    ],
    [{ has: [{ before: 'text', decl: { cut: CHAMFER } }] }, 'has[0].decl.cut'],
  ] as const)
    assert.deepEqual(
      focusMarkProblems({ ...style, focus: ringed }, 'button').map(p => p.path),
      [`style.${path}`],
    )
  // a disabled button takes no focus, and a press is over in a moment
  assert.deepEqual(refused({ pressed: { cut: CHAMFER }, focus: ringed }), [])
  // what leaves the ring whole, or cuts what is inside alone
  for (const decl of [
    { overflow: 'clip' },
    { overflow: 'scroll-x', edgeFade: false },
    { clip: 'pill' },
    { clip: 'arch' },
  ])
    assert.deepEqual(refused({ base: decl, focus: ringed }), [])
})

test('a border on the sides a fade ends at is no mark, and one on another side is', () => {
  const on = (side: string) => ({ ...NONE, [side]: BORDER })
  for (const [decl, side, ok] of [
    [{ fade: 'bottom' }, 'borderBottom', false],
    [{ fade: 'bottom' }, 'borderLeft', true],
    [{ fade: 'start' }, 'borderLeft', false],
    [{ fade: 'start' }, 'borderRight', true],
    [{ fade: 'end' }, 'borderLeft', true],
    [{ fade: 'end' }, 'borderRight', false],
    [{ mask: { edge: 'top', strength: 100 } }, 'borderTop', false],
    [{ mask: { edge: 'top', strength: 100 } }, 'borderBottom', true],
    [{ overflow: 'scroll-x', edgeFade: true }, 'borderLeft', false],
    [{ overflow: 'scroll-x', edgeFade: true }, 'borderBottom', true],
    [{ cut: CHAMFER }, 'borderBottom', true],
  ] as const)
    assert.equal(
      refused({ base: decl, focus: on(side) }).length,
      ok ? 0 : 1,
      JSON.stringify([decl, side]),
    )
})

test('a linked block and a native tick box draw the ring on the box that is cut; those are judged as a button is', () => {
  const linked = (style: object): Node =>
    ({
      ...go(style, 'row'),
      props: { link: { url: 'https://x.invalid/' } },
      children: [
        {
          id: 'in',
          kind: 'text',
          name: 'In',
          slot: {},
          props: { level: 'p', runs: [{ text: 'a' }] },
        },
      ],
    }) as Node
  for (const [key, decl] of CUTS) {
    const style = { base: decl, focus: ringed }
    assert.deepEqual(paths(pageOf(linked(style))), [
      ['go', `style.base.${key}`],
    ])
    assert.deepEqual(
      verdict(tick(style)).map(x => x[1]),
      [`style.base.${key}`],
      `checkbox ${key}`,
    )
    assert.deepEqual(
      verdict(tick(style, 'radio')).map(x => x[1]),
      [`style.base.${key}`],
      `radio ${key}`,
    )
  }
})

const MASK = (edge: string, strength = 50) => ({ mask: { edge, strength } })
/** What the control inside a field's box can be hidden by, whole, with a shadow on it and with a border on all its sides (read in Chrome: __browser__/focusCut.spec.ts). */
const IN_FIELD: [string, object, Record<string, [boolean, boolean]>][] = (
  [
    ['cut', { cut: CHAMFER }, [1, 0], [1, 0], [1, 0], 1],
    ['clip', { clip: 'circle' }, [1, 1], [1, 0], [1, 0], 1],
    ['clip', { clip: 'blob' }, [1, 1], [1, 1], [1, 1], 1],
    ['clip', { clip: 'pill' }, [0, 0], [0, 0], [0, 0], 0],
    ['mask', MASK('top'), [1, 1], [1, 1], [1, 0], 0],
    ['mask', MASK('bottom'), [1, 1], [1, 1], [1, 1], 1],
    ['mask', MASK('left'), [1, 1], [1, 1], [0, 0], 0],
    ['mask', MASK('right'), [1, 1], [1, 1], [0, 0], 0],
    ['mask', MASK('radial'), [1, 1], [1, 1], [1, 1], 1],
    ['fade', { fade: 'top' }, [1, 1], [1, 1], [1, 0], 0],
    ['fade', { fade: 'bottom' }, [1, 1], [1, 1], [0, 0], 0],
    [
      'edgeFade',
      { overflow: 'scroll-x', edgeFade: true },
      [0, 0],
      [0, 0],
      [0, 0],
      0,
    ],
  ] as const
).map(([key, decl, tickBox, range, text, native]) => [
  key,
  decl,
  {
    tick: [!!tickBox[0], !!tickBox[1]],
    range: [!!range[0], !!range[1]],
    text: [!!text[0], !!text[1]],
    // a border on it draws nothing, so it is never the mark
    native: [!!native, true],
  },
])
const fieldOf = (input: string, style: unknown) =>
  ({
    ...go(style, 'field'),
    props: {
      key: 'k',
      label: 'L',
      input,
      ...(input === 'select' ? { options: [{ value: 'a', label: 'A' }] } : {}),
    },
  }) as Node
test('a ring on the control inside a field is no mark beside what can hide the control whole', () => {
  for (const [key, decl, by] of IN_FIELD)
    for (const [input, drawn, as] of [
      ['switch', false, 'tick'],
      ['checkbox', true, 'tick'],
      ['radio', true, 'tick'],
      ['range', true, 'range'],
      ['range', false, 'native'],
      ['text', false, 'text'],
      ['select', false, 'text'],
      ['date', false, 'text'],
    ] as const) {
      const base = { ...(drawn ? DRAWN : {}), ...decl }
      const at = (focus: object) =>
        paths(
          pageOf(
            input === 'radio'
              ? tick({ base, focus }, input)
              : fieldOf(input, { base, focus }),
          ),
        ).map(x => x[1])
      const name = `${input} ${drawn} ${JSON.stringify(decl)}`
      const [shadow, border] = by[as]!
      assert.deepEqual(at(ringed), shadow ? [`style.base.${key}`] : [], name)
      assert.deepEqual(
        at(edge),
        as === 'native'
          ? ['style.focus.outline']
          : border
            ? [`style.base.${key}`]
            : [],
        `${name} border`,
      )
    }
})

test('a border on a range the browser draws is no mark, and the sentences say what is; on a drawn range and on a native tick box it is one', () => {
  const tell = (input: string, style: object) =>
    validateSite(pageOf(fieldOf(input, style)), reg).map(p => [
      p.path,
      p.message,
    ])
  const NOTHING =
    'Its style.focus.outline removes the focus outline and leaves keyboard focus with no mark; a border draws nothing on a range that the browser draws, so give style.focus a shadow that draws, or keep the outline.'
  for (const focus of [edge, { ...NONE, surface: 'card' }])
    assert.deepEqual(tell('range', { focus }), [
      ['style.focus.outline', NOTHING],
    ])
  assert.deepEqual(tell('range', { focus: NONE }), [
    [
      'style.focus.outline',
      'Its style.focus.outline removes the focus outline and leaves keyboard focus with no mark; give style.focus a shadow that draws, or keep the outline.',
    ],
  ])
  assert.deepEqual(tell('range', { focus: ringed }), [])
  assert.deepEqual(tell('range', { focus: { ...ringed, border: BORDER } }), [])
  assert.deepEqual(tell('range', { base: DRAWN, focus: edge }), [])
  assert.deepEqual(verdict(tick({ focus: edge })), [])
  assert.deepEqual(verdict(tick({ focus: edge }, 'radio')), [])
  // a later layer that takes the shadow: no border is offered
  assert.deepEqual(
    tell('range', { focus: ringed, phone: { shadow: 'soft' } }).map(x => x[1]),
    [
      'Its style.phone.shadow replaces the focus ring on a phone, and the focus outline is removed, so keyboard focus has no mark there; remove shadow from style.phone, or keep the outline.',
    ],
  )
  const cut = { cut: CHAMFER }
  const CUT =
    'Its style.base.cut can cut off the control with its whole focus ring, and the focus outline is removed, so keyboard focus can be left with no mark; '
  assert.deepEqual(tell('range', { base: cut, focus: ringed }), [
    ['style.base.cut', `${CUT}remove cut.`],
  ])
  assert.deepEqual(
    tell('range', { base: { ...DRAWN, ...cut }, focus: ringed }),
    [
      [
        'style.base.cut',
        `${CUT}draw the focus mark with a border in style.focus, border: { width, color }, or remove cut.`,
      ],
    ],
  )
  // where the block hides both a shadow and a border, the thing that hides them has to go
  const both = (key: string) =>
    `Its style.focus.outline removes the focus outline and leaves keyboard focus with no mark; give style.focus a shadow that draws and remove style.base.${key}, or keep the outline.`
  assert.deepEqual(tell('range', { base: cut, focus: NONE }), [
    ['style.focus.outline', both('cut')],
  ])
  assert.deepEqual(tell('switch', { base: MASK('left'), focus: NONE }), [
    ['style.focus.outline', both('mask')],
  ])
  assert.deepEqual(tell('switch', { base: MASK('left'), focus: ringed }), [
    [
      'style.base.mask',
      'Its style.base.mask can fade out the control with its whole focus ring, and the focus outline is removed, so keyboard focus can be left with no mark; remove mask.',
    ],
  ])
  assert.deepEqual(tell('text', { base: { fade: 'top' }, focus: ringed }), [
    [
      'style.base.fade',
      'Its style.base.fade can fade out the control with its whole focus ring, and the focus outline is removed, so keyboard focus can be left with no mark; draw the focus mark with a border in style.focus, border: { width, color }, or remove fade.',
    ],
  ])
})

test('what is said of a cut ring is true, and each edit it advises is accepted', () => {
  const cut = { cut: CHAMFER }
  assert.deepEqual(said({ base: cut, focus: ringed }), [
    [
      'style.base.cut',
      'Its style.base.cut cuts off the focus shadow, which is drawn outside the block, and the focus outline is removed, so keyboard focus has no mark; draw the focus mark with a border in style.focus, border: { width, color }, or remove cut.',
    ],
  ])
  assert.deepEqual(said({ base: cut, focus: edge }), [])
  // a layer that sets a border would take that ring, so only the cut is named
  assert.deepEqual(
    said({ base: cut, focus: ringed, phone: { ...cut, border: BORDER } }),
    [
      [
        'style.base.cut',
        'Its style.base.cut cuts off the focus shadow, which is drawn outside the block, and the focus outline is removed, so keyboard focus has no mark; remove cut.',
      ],
    ],
  )
  assert.deepEqual(
    said({ phone: cut, focus: ringed }).map(x => x[1]),
    [
      'Its style.phone.cut cuts off the focus shadow, which is drawn outside the block, and the focus outline is removed, so keyboard focus has no mark on a phone; draw the focus mark with a border in style.focus, border: { width, color }, or remove cut.',
    ],
  )
  assert.deepEqual(
    said({
      base: { mask: { edge: 'radial', strength: 50 } },
      focus: edge,
    }).map(x => x[1]),
    [
      'Its style.base.mask hides the edge of the block its focus border is drawn on, and the focus outline is removed, so keyboard focus has no mark; remove mask.',
    ],
  )
  assert.deepEqual(
    said({
      base: { fade: 'bottom' },
      focus: { ...NONE, borderBottom: BORDER },
    }).map(x => x[1]),
    [
      'Its style.base.fade hides the edge of the block its focus border is drawn on, and the focus outline is removed, so keyboard focus has no mark; draw the border on all four sides, border: { width, color }, or remove fade.',
    ],
  )
  // a circle leaves part of the ring of a wide block and none of a square one
  assert.deepEqual(said({ base: { clip: 'circle' }, focus: ringed }), [
    [
      'style.base.clip',
      'Its style.base.clip can cut off the whole focus shadow, which is drawn outside the block, and the focus outline is removed, so keyboard focus can be left with no mark; draw the focus mark with a border in style.focus, border: { width, color }, or remove clip.',
    ],
  ])
  assert.deepEqual(said({ base: { clip: 'circle' }, focus: edge }), [])
  // a field's control inside the cut box
  const inField = (style: object, input: string) =>
    validateSite(pageOf(tick(style, input)), reg).map(p => p.message)
  assert.deepEqual(inField({ base: cut, focus: ringed }, 'switch'), [
    'Its style.base.cut can cut off the control with its whole focus ring, and the focus outline is removed, so keyboard focus can be left with no mark; draw the focus mark with a border in style.focus, border: { width, color }, or remove cut.',
  ])
  assert.deepEqual(inField({ base: cut, focus: edge }, 'switch'), [])
  assert.deepEqual(
    inField({ base: { clip: 'circle' }, focus: ringed }, 'switch'),
    [
      'Its style.base.clip can cut off the control with its whole focus ring, and the focus outline is removed, so keyboard focus can be left with no mark; remove clip.',
    ],
  )
  // beside a cut, no sentence offers a shadow
  assert.deepEqual(said({ base: cut, focus: NONE }), [
    [
      'style.focus.outline',
      'Its style.focus.outline removes the focus outline and leaves keyboard focus with no mark; give style.focus a whole border, border: { width, color }, or keep the outline.',
    ],
  ])
})

test('a taker whose other ring is already a mark does not advise that ring: neither sentence offers it', () => {
  const both = { ...NONE, shadow: RING, border: BORDER }
  const style = {
    focus: both,
    invalid: { shadow: 'soft' },
    phone: { borderColor: 'ink' },
  }
  assert.deepEqual(said(style, 'field'), [
    [
      'style.invalid.shadow',
      'Its style.invalid.shadow replaces the focus ring when invalid, and the focus outline is removed, so keyboard focus has no mark there; remove shadow from style.invalid, or keep the outline.',
    ],
    [
      'style.phone.borderColor',
      'Its style.phone.borderColor replaces the focus ring on a phone, and the focus outline is removed, so keyboard focus has no mark there; remove borderColor from style.phone, or keep the outline.',
    ],
  ])
  // the advice is taken: with both takers' keys gone it passes
  assert.deepEqual(said({ focus: both, invalid: {}, phone: {} }, 'field'), [])
  // a ring that is no mark is still offered where the taker leaves it alone
  assert.deepEqual(
    said(
      { focus: { ...NONE, shadow: RING }, phone: { shadow: 'soft' } },
      'field',
    ),
    [
      [
        'style.phone.shadow',
        'Its style.phone.shadow replaces the focus ring on a phone, and the focus outline is removed, so keyboard focus has no mark there; draw the focus mark with a border in style.focus that style.phone leaves alone, or keep the outline.',
      ],
    ],
  )
})

test('a whole mark in one focus layer still passes, and so does the shape the UI kit writes on its inputs', () => {
  for (const style of [
    { focus: ringed },
    { focus: edge },
    { focus: { ...NONE, border: { ...BORDER, sides: ['bottom'] } } },
    { focus: ringed, dark: { shadow: 'soft' }, darkFocus: { shadow: RING } },
    {
      focus: edge,
      dark: { border: { width: 1, color: 'line' } },
      darkFocus: { border: { ...BORDER, color: 'ink' } },
    },
  ])
    assert.deepEqual(refused(style), [], JSON.stringify(style))
  // the shadow is the mark; the invalid border colour takes only the border ring
  assert.deepEqual(
    refused(
      {
        focus: {
          ...NONE,
          borderColor: 'brand',
          shadow: [
            RING,
            { x: 0, y: 1, blur: 2, spread: 0, color: '#0000000d' },
          ],
        },
        dark: { bg: 'deep' },
        invalid: { borderColor: '#ef4444' },
      },
      'field',
    ),
    [],
  )
})

test("the guard's table of keys holds every key that writes a border, a box-shadow or an outline", () => {
  const writes = (re: RegExp) =>
    Object.entries(PROPS)
      .filter(([k, p]) =>
        re.test(';' + declCss({ [k]: p.example } as never, ctx as never)),
      )
      .map(([k]) => k)
  assert.deepEqual(writes(/;border(?!-radius)[a-z-]*:/), RING_KEYS.border)
  assert.deepEqual(writes(/;box-shadow:/), RING_KEYS.shadow)
  assert.deepEqual(writes(/;outline(-\w+)?:/), ['outline'])
  // in one layer surface is written first, so the border and the shadow written after it are the ones drawn
  const css = declCss(
    { surface: 'card', border: BORDER, shadow: RING } as never,
    ctx as never,
  )
  assert.ok(
    css.indexOf('border:var(--s-edge-w') <
      css.indexOf('border:2px solid var(--s-brand)') &&
      css.indexOf('box-shadow:var(--s-shadow') <
        css.indexOf('box-shadow:0px 0px 0px 3px'),
    css,
  )
})

test('a style the compiler would apply is judged: an override, a look or a variant that takes the ring away is refused where it is used', () => {
  const card = (focus: object, extra: object = {}) =>
    comp('card', master([goIn({ focus })]), {
      props: [
        { key: 'look', label: 'Look', type: 'choice', options: ['a', 'b'] },
      ],
      ...extra,
    })
  const used = (c: ReturnType<typeof card>, inst: object = {}) =>
    validateSite(withComps([using(inst)], c), reg).map(p => [p.nodeId, p.path])
  // the master alone passes
  assert.deepEqual(used(card(ringed)), [])
  // an instance override that adds a dark shadow takes the ring in dark
  const dark = { overrides: { go: { style: { dark: { shadow: 'soft' } } } } }
  assert.deepEqual(used(card(ringed), dark), [
    ['i1', 'parts.go.style.dark.shadow'],
  ])
  // an override that removes the outline on a part whose master already draws a ring passes: the fragment alone is not judged
  const removes = { overrides: { go: { style: { focus: NONE } } } }
  assert.deepEqual(used(card({ shadow: RING }), removes), [])
  // ...and one that removes the outline from a master with no ring is refused at the use
  assert.deepEqual(used(card({ bg: 'brand' }), removes), [
    ['i1', 'parts.go.style.focus.outline'],
  ])
  assert.deepEqual(
    used(card(ringed), {
      overrides: { go: { style: { base: { padding: 4 } } } },
    }),
    [],
  )
  // a look that adds the dark shadow is refused at the use that picks it, and not at one that does not
  const variant = {
    variants: [
      {
        when: { look: 'b' },
        patch: { go: { style: { dark: { shadow: 'soft' } } } },
      },
    ],
  }
  assert.deepEqual(used(card(ringed, variant), { set: { look: 'b' } }), [
    ['i1', 'parts.go.style.dark.shadow'],
  ])
  assert.deepEqual(used(card(ringed, variant), { set: { look: 'a' } }), [])
  // a master that is bad is refused in its own tree
  assert.ok(
    validateSite(withComps([], card({ outline: 'none' })), reg).some(
      p => p.path === 'style.focus.outline',
    ),
  )
})

test('a node inside a repeating list is judged like any other', () => {
  const doc = put(
    listOver('projects', [
      item([goIn({ focus: ringed, dark: { shadow: 'soft' } })]),
    ]),
  )
  assert.deepEqual(paths(doc, reg), [['go', 'style.dark.shadow']])
  assert.deepEqual(
    paths(put(listOver('projects', [item([goIn({ focus: ringed })])])), reg),
    [],
  )
})

const blockRegistry = (look: Node) => {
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
        looks: [{ id: 'default', name: 'Default', tree: look }],
      },
    ],
  })
  return r
}
const blockOf = (style: object) =>
  plain('root', 'box', [
    {
      ...plain('go', 'button'),
      props: { label: 'Go', link: { url: 'https://x.org' } },
      style,
    } as Node,
  ])
const at = { page: 'home' }

test("a plug-in block's part goes through the same guard, when it is inserted and when it is restyled", () => {
  const good = blockRegistry(blockOf({ focus: ringed }))
  const insert = {
    op: 'insertBlock',
    tree: at,
    parent: 'homeroot',
    index: 0,
    block: 'bt',
    look: 'default',
    id: 'b1',
  }
  const run = (r: ReturnType<typeof blockRegistry>, ...ops: object[]) =>
    plan(siteWith([]), r, {
      site: 's',
      baseRevision: 0,
      key: 'k',
      ops: ops as never[],
    })
  assert.ok(run(good, insert).ok)
  // restyling the part so dark takes the ring away is refused at the part
  const r = run(good, insert, {
    op: 'setStyle',
    tree: at,
    id: 'b1.go',
    layer: 'dark',
    decl: { shadow: 'soft' },
  })
  assert.ok(!r.ok)
  assert.deepEqual(
    (r as { problems: Problem[] }).problems.map(p => [p.nodeId, p.path]),
    [['b1.go', 'style.dark.shadow']],
  )
  // a block whose look removes the outline with no mark is refused when placed
  const bad = run(blockRegistry(blockOf({ focus: NONE })), insert)
  assert.ok(!bad.ok)
  assert.deepEqual(
    (bad as { problems: Problem[] }).problems.map(p => [p.nodeId, p.path]),
    [['b1.go', 'style.focus.outline']],
  )
})

test('an op through the tools path that takes the ring away while none is set is refused, and one that sets both together is accepted', () => {
  const doc = siteWith([goIn({ focus: ringed })])
  const run = (op: object) =>
    plan(doc, reg, {
      site: 's',
      baseRevision: 0,
      key: 'k',
      ops: [{ op: 'setStyle', tree: at, id: 'go', ...op } as never],
    })
  assert.ok(run({ layer: 'dark', decl: { borderColor: 'ink' } }).ok)
  const away = run({ layer: 'focus', decl: { shadow: null } })
  assert.ok(!away.ok)
  assert.deepEqual(
    (away as { problems: Problem[] }).problems.map(p => [p.nodeId, p.path]),
    [['go', 'style.focus.outline']],
  )
  const dark = run({ layer: 'dark', decl: { shadow: 'soft' } })
  assert.ok(!dark.ok)
  assert.deepEqual(
    (dark as { problems: Problem[] }).problems.map(p => [p.nodeId, p.path]),
    [['go', 'style.dark.shadow']],
  )
  // none and the ring arrive in one layer: one op
  const bare = siteWith([goIn({})])
  assert.ok(
    plan(bare, reg, {
      site: 's',
      baseRevision: 0,
      key: 'k',
      ops: [
        {
          op: 'setStyle',
          tree: at,
          id: 'go',
          layer: 'focus',
          decl: ringed,
        } as never,
      ],
    }).ok,
  )
})

// ---- what compile writes ----------------------------------------------------------------------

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
const page = (...children: Node[]): Node => ({
  id: 'root',
  kind: 'free',
  name: 'P',
  slot: {},
  children,
})
const sheet = (tree: Node, more: object = {}) =>
  compileStyles(tree, { look, mode: 'live', style: ctx, ...more })
const rulesFor = (css: string, cls: string) =>
  css.split('}').filter(r => new RegExp(`\\.${cls}(:|\\{|,)`).test(r))

test("a button writes its outline in its focus layer and its darkFocus layer, after core's own rule", () => {
  const { css, classOf } = sheet(
    page(
      go({
        focus: { outline: 'none', shadow: RING },
        darkFocus: { outline: { color: '#112233' } },
      }),
    ),
  )
  const k = classOf.get('go')!
  assert.ok(
    css.includes(
      `.${k}:where(:focus-visible){box-shadow:0px 0px 0px 3px #3b82f680;outline:none}`,
    ),
    css,
  )
  assert.ok(
    css.includes(
      `:where(.s-site.s-scheme-dark) .${k}:where(:focus-visible){outline-color:#112233}`,
    ),
    css,
  )
  assert.ok(
    css.includes(
      `@media (prefers-color-scheme: dark){:where(.s-site.s-scheme-auto) .${k}:where(:focus-visible){outline-color:#112233}`,
    ),
  )
})

test('a field writes its outline on the control, never on the label, for every input and under centre', () => {
  const inputs = [
    'email',
    'search',
    'number',
    'date',
    'select',
    'textarea',
    'checkbox',
    'radio',
  ] as const
  for (const centre of [false, true])
    for (const input of inputs) {
      const message = input === 'textarea'
      const f = {
        id: 'f',
        kind: 'field',
        name: 'F',
        slot: {},
        props: {
          name: message ? 'message' : 'email',
          label: 'F',
          ...(message ? {} : { input }),
          ...(input === 'select' || input === 'radio'
            ? {
                options: [
                  { value: 'a', label: 'A' },
                  { value: 'b', label: 'B' },
                ],
              }
            : {}),
        },
        style: { focus: { outline: 'none', shadow: RING } },
      } as Node
      const tree = page({
        id: 'fm',
        kind: 'form',
        name: 'Fm',
        slot: {},
        children: [f],
      } as Node)
      const { css, classOf } = sheet(tree, centre ? { centre: true } : {})
      const control = classOf.get('f:control')!
      const label = classOf.get('f')!
      assert.ok(
        rulesFor(css, control).some(
          r =>
            r.includes(':where(:focus-visible){') && r.includes('outline:none'),
        ),
        `${input} centre=${centre}: control`,
      )
      assert.ok(
        !rulesFor(css, label).some(r => r.includes('outline')),
        `${input} centre=${centre}: label`,
      )
    }
})

test('the colour-only outline writes outline-color and nothing else, on a link, a <button> and a field control', () => {
  const only = { focus: { outline: { color: '#ff0000' } } }
  const tree = page(
    go(only),
    { ...go(only), id: 'bt', props: { label: 'No link' } } as Node,
    {
      id: 'fm',
      kind: 'form',
      name: 'Fm',
      slot: {},
      children: [
        {
          id: 'f',
          kind: 'field',
          name: 'F',
          slot: {},
          props: { name: 'email', label: 'F' },
          style: only,
        } as Node,
      ],
    } as Node,
  )
  const { css, classOf } = sheet(tree)
  for (const id of ['go', 'bt', 'f:control']) {
    const r = rulesFor(css, classOf.get(id)!).filter(x =>
      x.includes(':where(:focus-visible)'),
    )
    assert.deepEqual(
      r.map(x => x.slice(x.indexOf('{') + 1)),
      ['outline-color:#ff0000'],
      id,
    )
  }
})

test('a node with no outline compiles the sheet it compiled before outline existed, but for the rules of one body Task 1.33 shares', () => {
  const ring = RING
  const nd = (id: string, kind: string, o: object = {}) =>
    ({ id, kind, name: id, slot: {}, ...o }) as Node
  const tree = page(
    nd('go', 'button', {
      props: { label: 'Go', link: { url: 'https://x.invalid/' } },
      style: {
        base: { padding: 8, bg: 'brand', radius: 6 },
        hover: { bg: 'ink' },
        focus: { shadow: ring, borderColor: 'ink' },
        dark: { bg: 'ink', shadow: 'soft' },
        phone: { padding: 4 },
      },
    }),
    nd('plain', 'button', {
      props: { label: 'Plain' },
      style: { base: { padding: 4 }, focus: { shadow: ring } },
    }),
    nd('ic', 'icon', {
      props: { name: 'star', link: { url: 'https://x.invalid/' } },
      style: { focus: { border: { width: 2, color: 'brand' } } },
    }),
    nd('fm', 'form', {
      children: [
        nd('em', 'field', {
          props: { name: 'email', label: 'Email' },
          style: {
            base: { bg: 'bg', border: { width: 1, color: 'line' } },
            focus: { shadow: ring, border: { width: 1, color: 'brand' } },
            invalid: { borderColor: 'brand' },
          },
        }),
        nd('ck', 'field', {
          props: { name: 'subject', label: 'Tick', input: 'checkbox' },
          style: { focus: { shadow: ring } },
        }),
      ],
    }),
  )
  assert.equal(
    // beta.11: the invalid look also follows an answer the page marks wrong
    sheet(tree).css.replaceAll(',[aria-invalid=true]', ''),
    readFileSync(
      new URL('./outline-baseline.da616a09.css.txt', import.meta.url),
      'utf8',
    ),
  )
})

test('outline is accepted on a surface and judged there as on a site', () => {
  const doc = (style: unknown) =>
    surfaceDoc(n('b', 'button', { props: { label: 'Go' }, style }))
  assert.deepEqual(found(doc({ focus: { outline: BRAND } })), [])
  assert.deepEqual(found(doc({ focus: ringed })), [])
  const refusedOn = (style: unknown) =>
    validateSite(doc(style), surfaceRegistry(), PROFILE).map(p => [
      p.nodeId,
      p.path,
    ])
  assert.deepEqual(refusedOn({ focus: NONE }), [['b', 'style.focus.outline']])
  assert.deepEqual(refusedOn({ focus: ringed, dark: { shadow: 'soft' } }), [
    ['b', 'style.dark.shadow'],
  ])
  assert.deepEqual(refusedOn({ base: { outline: BRAND } }), [
    ['b', 'style.base.outline'],
  ])
})

test('compile never drops a style because the guard refuses it', () => {
  const refusedTree = page(
    go({ base: { padding: 8 }, focus: NONE, dark: { shadow: 'soft' } }),
  )
  const { css, classOf } = sheet(refusedTree)
  const k = classOf.get('go')!
  assert.ok(css.includes(`.${k}{`) && css.includes('padding:8px'), css)
  assert.ok(css.includes(`.${k}:where(:focus-visible){outline:none}`), css)
})

// ---- a tick control that is drawn (Task 1.5)

const DRAWN = { appearance: 'none' as const }
/** A tick field in the three forms: a checkbox or radio with appearance none, and a switch (always drawn). */
const drawnTick = (input: 'checkbox' | 'radio' | 'switch', style: object) =>
  tick(
    {
      ...style,
      base: {
        ...(input === 'switch' ? {} : DRAWN),
        ...((style as { base?: object }).base ?? {}),
      },
    },
    input,
  )
const verdict = (w: Node) =>
  validateSite(pageOf(w), reg).map(p => [p.nodeId, p.path, p.message])

test("a drawn tick control's focus ring sits on the control, so the guard's verdicts are as for any field: the mark passes in light and dark, and a later layer that sets the ring takes it", () => {
  for (const input of ['checkbox', 'radio', 'switch'] as const) {
    // the ring in light, and a ring of its own in dark
    assert.deepEqual(verdict(drawnTick(input, { focus: ringed })), [], input)
    assert.deepEqual(
      verdict(drawnTick(input, { focus: ringed, darkFocus: ringed })),
      [],
      input,
    )
    // the border form of the mark
    assert.deepEqual(verdict(drawnTick(input, { focus: edge })), [], input)
    // the note's own example sets only bg and mark in checked: accepted
    assert.deepEqual(
      verdict(
        drawnTick(input, {
          focus: ringed,
          checked: { bg: 'brand', mark: { color: 'bg' } },
        }),
      ),
      [],
      input,
    )
    // a checked layer is written after focus, so a shadow there takes the ring
    assert.deepEqual(
      verdict(drawnTick(input, { focus: ringed, checked: { shadow: 'soft' } })),
      [
        [
          'go',
          'style.checked.shadow',
          'Its style.checked.shadow replaces the focus ring when checked, and the focus outline is removed, so keyboard focus has no mark there; draw the focus mark with a border in style.focus that style.checked leaves alone, or keep the outline.',
        ],
      ],
      input,
    )
    assert.deepEqual(
      verdict(
        drawnTick(input, { focus: edge, checked: { border: BORDER } }),
      ).map(x => x[1]),
      ['style.checked.border'],
      input,
    )
    // a mark and a colour of the mark are no ring
    assert.deepEqual(
      verdict(
        drawnTick(input, {
          focus: ringed,
          checked: { mark: { color: 'ink', size: 9 }, bg: 'ink' },
          dark: { mark: { color: 'bg' }, bg: 'ink' },
        }),
      ),
      [],
      input,
    )
  }
})

test("input.border on a tick control: a native box's edge colour is the browser's and never takes the row's ring; a drawn control's border-color is written where the ring is, and does", () => {
  const key = (
    style: object,
    input: 'checkbox' | 'radio' | 'switch',
    drawn: boolean,
  ) =>
    verdict(
      tick({ ...style, base: drawn && input !== 'switch' ? DRAWN : {} }, input),
    ).map(x => x[1])
  const dark = { focus: edge, dark: { input: { border: 'line' } } }
  for (const input of ['checkbox', 'radio'] as const) {
    // native: the border ring is on the row, input.border on the box
    assert.deepEqual(key(dark, input, false), [], `${input} native`)
    assert.deepEqual(
      key(dark, input, true),
      ['style.dark.input.border'],
      `${input} drawn`,
    )
  }
  assert.deepEqual(
    key(dark, 'switch', false),
    ['style.dark.input.border'],
    'switch',
  )
  // a clear input.border cannot clear the row's border, and does clear a drawn control's
  const clearIt = { focus: { ...edge, input: { border: '#00000000' } } }
  assert.deepEqual(key(clearIt, 'checkbox', false), [], 'native')
  assert.deepEqual(
    key(clearIt, 'checkbox', true),
    ['style.focus.border'],
    'drawn',
  )
  // another key of input takes no ring on a drawn control either
  assert.deepEqual(
    key(
      { focus: edge, dark: { input: { bg: 'bg', radius: 3 } } },
      'checkbox',
      true,
    ),
    [],
  )
  // a text field is as it was
  assert.deepEqual(
    refused({ focus: edge, dark: { input: { border: 'line' } } }, 'field'),
    [['go', 'style.dark.input.border']],
  )
})

test('a drawn tick control whose focus mark is a site colour at alpha 0 has no mark, as with #rrggbb00 and as with none alone', () => {
  const colors = [{ id: 'brand', name: 'Brand', value: '#2563eb' }]
  const styles = { ...defaultSiteStyles(look), colors }
  const at = (w: Node) =>
    validateSite({ ...pageOf(w), styles }, reg).map(p => [p.path, p.message])
  const hidden = { style: 'brand', alpha: 0 }
  for (const input of ['checkbox', 'radio', 'switch'] as const) {
    // the outline's colour: refused at the outline, word for word as a fully clear hex is
    const outline = (color: unknown) =>
      at(drawnTick(input, { focus: { outline: { color } } }))
    const clearHex = outline('#2563eb00')
    assert.equal(clearHex.length, 1, input)
    assert.equal(clearHex[0]![0], 'style.focus.outline.color', input)
    assert.deepEqual(outline(hidden), clearHex, input)
    assert.deepEqual(outline({ style: 'brand', alpha: 0.5 }), [], input)
    // none with no shadow is refused by the guard; a shadow or a whole border at alpha 0 is no mark either, refused at its key
    const none = at(drawnTick(input, { focus: NONE }))
    assert.deepEqual(
      none.map(x => x[0]),
      ['style.focus.outline'],
      input,
    )
    const clearShadow = { ...NONE, shadow: { ...RING, color: hidden } }
    const clearBorder = { ...NONE, border: { width: 2, color: hidden } }
    for (const [focus, key] of [
      [clearShadow, 'shadow'],
      [clearBorder, 'border'],
    ] as const)
      assert.deepEqual(
        at(drawnTick(input, { focus })).map(x => x[0]),
        [`style.focus.${key}`],
        `${input} ${key}`,
      )
    // the drawn control's input.border at alpha 0 empties its whole border, as #rrggbb00 does
    assert.deepEqual(
      at(
        drawnTick(input, {
          focus: { ...edge, input: { border: hidden } },
        }),
      ).map(x => x[0]),
      ['style.focus.border'],
      `${input} input.border`,
    )
  }
  // a native box's input.border at alpha 0 is its own edge and leaves the row's ring alone
  assert.deepEqual(
    at(tick({ focus: { ...edge, input: { border: hidden } } })),
    [],
  )
})

test('an outline of none puts a 2 px one back in forced colours, once for the classes that remove it; a page that removes none has no such rule', () => {
  const at = (kind: Node['kind'], id: string, style: Node['style']): Node => ({
    ...plain(id, kind),
    ...(kind === 'field' ? { props: { name: 'name', label: id } } : {}),
    style,
  })
  const sheet = (...nodes: Node[]) =>
    compileStyles(plain('r', 'box', nodes), {
      look: LOOK,
      mode: 'live',
      style: ctx,
    })
  const shadow: ShadowLayerValue[] = [{ ...RING, color: '#3b82f680' }]
  const none: Decl = { outline: 'none', shadow }
  const { css, classOf } = sheet(
    at('button', 'b', { focus: none }),
    at('button', 'b2', { focus: none }),
    at('field', 'f', { darkFocus: none }),
    at('details', 'd', {
      focus: { outline: 'none', summary: { shadow } },
    }),
  )
  assert.equal(classOf.get('b'), classOf.get('b2'))
  assert.ok(
    css.includes(
      `@media (forced-colors:active){.${classOf.get('b')}:focus-visible,.${classOf.get('f:control')}:focus-visible,.${classOf.get('d')}>summary:focus-visible{outline:2px solid}}`,
    ),
    css,
  )
  assert.ok(
    !sheet(
      at('button', 'b', { focus: { outline: { color: 'brand' } } }),
    ).css.includes('forced-colors'),
  )
})
