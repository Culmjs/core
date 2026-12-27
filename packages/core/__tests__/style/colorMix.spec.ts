import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Ajv2020 } from 'ajv/dist/2020.js'
import { compilePage, compileSurface } from '../../src/compile/index.ts'
import { shapeRefs } from '../../src/compile/elementsShape.ts'
import { compileStyles } from '../../src/compile/styles.ts'
import { resolveColour } from '../../src/measure/designDoc.ts'
import type { Look, Node, SiteStyles } from '../../src/document/index.ts'
import { geometryBad } from '../../src/validate/tree.ts'
import { checkSiteStyles, defaultSiteStyles } from '../../src/style/index.ts'
import { lowerSceneGeometry } from '../../src/document/scene.ts'
import { valueBad } from '../../src/validate/components.ts'
import { API_VERSION, createRegistry } from '../../src/registry/index.ts'
import { checkStyle, declCss, hint, PROPS } from '../../src/style/decl.ts'
import { DECL_SCHEMAS } from '../../src/style/index.ts'
import { validateSite } from '../../src/validate/index.ts'
import {
  found,
  n,
  PROFILE,
  surfaceDoc,
  surfaceRegistry,
} from '../surfaceKit.ts'
import { LOOK, node as plain, sampleRegistry, siteWith } from '../kit.ts'
import { fs, put, reg } from '../validate/helpers.ts'

const ctx = { fileUrl: () => undefined, fontFamily: () => 'x' }
const A = { style: 'a' }
const B = { style: 'b' }
const tint = (alpha: unknown, style = 'a') => ({ style, alpha })
const mix = (...m: unknown[]) => ({ mix: m })
const check = (v: unknown, key = 'bg') =>
  checkStyle('box', { base: { [key]: v } }).problems
/** An outline is the focus mark: it lives in a button's focus layer. */
const outline = (v: unknown) =>
  checkStyle('button', { focus: { outline: v } }).problems
const refusal = (key = 'bg') =>
  `style.base.${key} has a value that is not allowed; it takes ${hint(key as 'bg')}`
/** The same for the colour of a value that is an object. */
const inner = (key: string) =>
  `style.${key}.color has a value that is not allowed; it takes ${hint('bg').replace(/, for example .*/, '')}`
const css = (d: object) => declCss(d, ctx)
const styles = {
  colors: [
    { id: 'a', name: 'A', value: '#112233', darkValue: '#aabbcc' },
    { id: 'b', name: 'B', value: '#445566' },
  ],
  text: [],
  space: { xs: 4, s: 8, m: 12, l: 20, xl: 32, '2xl': 48 },
  shadows: [],
} as unknown as SiteStyles
const look = { ...LOOK, family: 'Minimal' } as Look

// --- validation

test('a colour takes an alpha on a site colour and a mix of two, in every place a colour is accepted', () => {
  for (const ok of [
    tint(0),
    tint(0.5),
    tint(1),
    tint(0.333),
    mix(A, B, 0),
    mix(A, B, 5),
    mix(A, B, 33.3),
    mix(A, B, 100),
    mix(A, A, 50),
  ])
    for (const key of ['bg', 'color', 'borderColor', 'underlineColor'])
      assert.deepEqual(check(ok, key), [], `${key} ${JSON.stringify(ok)}`)
  assert.deepEqual(check(tint(0.5), 'backdrop'), [])
  assert.deepEqual(check(mix(A, B, 5), 'backdrop'), [])
  assert.deepEqual(check({ width: 1, color: tint(0.4) }, 'border'), [])
  assert.deepEqual(outline({ color: tint(0.4), width: 2 }), [])
  assert.deepEqual(outline({ color: mix(A, B, 5) }), [])
  assert.deepEqual(
    check({ x: 0, y: 1, blur: 3, spread: 0, color: tint(0.1) }, 'shadow'),
    [],
  )
  assert.deepEqual(
    check(
      [
        { x: 0, y: 1, blur: 3, spread: 0, color: tint(0.1) },
        { x: 0, y: 0, blur: 0, spread: 3, color: mix(A, B, 40) },
        { style: 'sh' },
      ],
      'shadow',
    ),
    [],
  )
  assert.deepEqual(
    check(
      {
        angle: 90,
        stops: [
          { color: tint(0.5), at: 0 },
          { color: mix(A, B, 10), at: 100, alpha: 0.5 },
        ],
      },
      'gradient',
    ),
    [],
  )
  assert.deepEqual(
    checkStyle('text', {
      base: { textFill: { from: tint(0.5), to: mix(A, B, 10), angle: 90 } },
    }).problems,
    [],
  )
})

test('the other decls and props that hold a colour take them too', () => {
  const on = (kind: string, layer: string, key: string, v: unknown) =>
    checkStyle(kind as 'box', { [layer]: { [key]: v } }).problems
  for (const c of [tint(0.5), mix(A, B, 5)]) {
    assert.deepEqual(on('details', 'base', 'markerColor', c), [])
    assert.deepEqual(on('field', 'base', 'input', { bg: c, color: c }), [])
    assert.deepEqual(
      on('box', 'base', 'spotlight', { size: 200, color: c, strength: 0.5 }),
      [],
    )
    assert.deepEqual(
      on('text', 'base', 'textShadow', { x: 0, y: 1, blur: 2, color: c }),
      [],
    )
    assert.deepEqual(
      on('text', 'base', 'textStroke', { width: 1, color: c }),
      [],
    )
    assert.deepEqual(on('text', 'base', 'unitHover', { yPx: -4, color: c }), [])
    assert.deepEqual(on('box', 'hover', 'bg', c), [])
    assert.deepEqual(on('box', 'dark', 'bg', c), [])
    assert.deepEqual(on('button', 'darkHover', 'bg', c), [])
  }
  assert.equal(
    css({
      markerColor: tint(0.5),
      textShadow: { x: 0, y: 1, blur: 2, color: mix(A, B, 5) },
    }),
    '--s-mc:color-mix(in oklab,var(--s-c-a) 50%,transparent);text-shadow:0px 1px 2px color-mix(in oklab,var(--s-c-a),var(--s-c-b) 5%)',
  )
})

test('a bad alpha or mix is refused at its own path with the sentence of every colour', () => {
  for (const bad of [
    tint(1.01),
    tint(-0.01),
    tint('0.5'),
    tint(NaN),
    tint(Infinity),
    tint(null),
    tint(undefined),
    { style: 'a', alpha: 0.5, extra: 1 },
    { alpha: 0.5 },
    { style: 'A', alpha: 0.5 },
    { style: 'a);}', alpha: 0.5 },
    { color: 'brand', alpha: 0.5 },
    mix(A, B),
    mix(A, B, 5, 5),
    mix(A, B, 101),
    mix(A, B, -1),
    mix(A, B, '5'),
    mix(A, B, NaN),
    mix('brand', B, 5),
    mix('#112233', B, 5),
    mix(A, 'ink', 5),
    mix(A, { style: 'b', alpha: 0.5 }, 5),
    mix(A, mix(A, B, 5), 5),
    mix(A, { style: 'B' }, 5),
    mix(A, { style: 'b', extra: 1 }, 5),
    { mix: [A, B, 5], extra: 1 },
    { mix: 'a' },
    { mix: [] },
    { mix: {} },
  ])
    assert.deepEqual(check(bad), [refusal()], JSON.stringify(bad))
  // the same sentence in a colour nested in another value
  assert.deepEqual(check({ width: 1, color: tint(2) }, 'border'), [
    inner('base.border'),
  ])
  assert.deepEqual(
    check({ x: 0, y: 0, blur: 1, spread: 0, color: mix(A, B, 500) }, 'shadow'),
    [refusal('shadow')],
  )
  assert.deepEqual(outline({ color: tint(2), width: 2 }), [
    `${inner('focus.outline')} (a colour whose alpha is not 00)`,
  ])
})

test('the sentence a refusal ends with names the two new forms', () => {
  assert.equal(
    hint('bg'),
    'one of brand, ink, bg, muted, line, accent, on-accent, deep, on-deep, accentSoft, a "#rrggbb" or "#rrggbbaa", {"style":"<site colour id>"}, {"style":"<site colour id>","alpha":0 to 1} or {"mix":[{"style":"<id>"},{"style":"<id>"},0 to 100]}, for example "brand"',
  )
})

test('a site colour that the site does not have is named, in an alpha and in each end of a mix', () => {
  const have = { colors: styles.colors, shadows: [] }
  const problems = (v: unknown, key = 'bg') =>
    checkStyle('box', { base: { [key]: v } }, have).problems
  assert.deepEqual(problems(tint(0.5)), [])
  assert.deepEqual(problems(mix(A, B, 5)), [])
  assert.deepEqual(problems(tint(0.5, 'gone')), [
    'style.base uses a colour style "gone" the site does not have',
  ])
  assert.deepEqual(problems(mix(A, { style: 'gone' }, 5)), [
    'style.base uses a colour style "gone" the site does not have',
  ])
  assert.deepEqual(problems(mix({ style: 'x' }, { style: 'y' }, 5)), [
    'style.base uses a colour style "x" the site does not have',
    'style.base uses a colour style "y" the site does not have',
  ])
  assert.deepEqual(
    problems(
      { x: 0, y: 0, blur: 1, spread: 0, color: tint(0.5, 'gone') },
      'shadow',
    ),
    ['style.base uses a colour style "gone" the site does not have'],
  )
})

test('a colour at alpha 0 is as clear as one written #rrggbb00, so it is no focus ring', () => {
  assert.deepEqual(outline({ color: tint(0), width: 2 }), [
    `${inner('focus.outline')} (a colour whose alpha is not 00)`,
  ])
  assert.deepEqual(outline({ color: tint(0.01), width: 2 }), [])
  // the guard that judges a replacement of the outline reads it too
  const focus = (color: unknown) => ({
    outline: 'none',
    shadow: { x: 0, y: 0, blur: 0, spread: 3, color },
  })
  const button = (c: unknown) => ({
    ...put({
      id: 'go',
      kind: 'button',
      name: 'go',
      slot: fs(),
      props: { label: 'Go', link: { url: 'https://x.org' } },
      style: { focus: focus(c) },
    } as Node),
    styles,
  })
  const bad = (c: unknown) =>
    validateSite(button(c), reg).map(p => [p.nodeId, p.path])
  assert.deepEqual(bad(tint(0.5)), [])
  assert.deepEqual(bad(mix(A, B, 5)), [])
  assert.deepEqual(bad(tint(0)), [['go', 'style.focus.shadow']])
})

// --- the CSS

test('an alpha is written as color-mix in oklab on the colour variable, and nothing else changes', () => {
  assert.equal(
    css({ bg: tint(0.9) }),
    'background-color:color-mix(in oklab,var(--s-c-a) 90%,transparent)',
  )
  assert.equal(
    css({ color: tint(0.333) }),
    'color:color-mix(in oklab,var(--s-c-a) 33.3%,transparent)',
  )
  assert.equal(
    css({ borderColor: tint(0) }),
    'border-color:color-mix(in oklab,var(--s-c-a) 0%,transparent)',
  )
  // 1 is the colour itself
  assert.equal(css({ bg: tint(1) }), 'background-color:var(--s-c-a)')
  assert.equal(
    css({ border: { width: 1, color: tint(0.5) } }),
    'border:1px solid color-mix(in oklab,var(--s-c-a) 50%,transparent)',
  )
  assert.equal(
    css({ outline: { color: tint(0.5), width: 3 } }),
    'outline:3px solid color-mix(in oklab,var(--s-c-a) 50%,transparent)',
  )
  assert.equal(
    css({
      shadow: [
        { x: 0, y: 1, blur: 3, spread: 0, color: tint(0.1) },
        { x: 0, y: 0, blur: 0, spread: 3, color: tint(0.5, 'b') },
      ],
    }),
    'box-shadow:0px 1px 3px 0px color-mix(in oklab,var(--s-c-a) 10%,transparent),0px 0px 0px 3px color-mix(in oklab,var(--s-c-b) 50%,transparent)',
  )
})

test('a mix is written as color-mix in oklab, the second colour at the percentage', () => {
  assert.equal(
    css({ bg: mix(A, B, 5) }),
    'background-color:color-mix(in oklab,var(--s-c-a),var(--s-c-b) 5%)',
  )
  assert.equal(
    css({ color: mix(A, B, 33.333) }),
    'color:color-mix(in oklab,var(--s-c-a),var(--s-c-b) 33.33%)',
  )
  assert.equal(
    css({ bg: mix(A, B, 0) }),
    'background-color:color-mix(in oklab,var(--s-c-a),var(--s-c-b) 0%)',
  )
  assert.equal(
    css({ bg: mix(A, B, 100) }),
    'background-color:color-mix(in oklab,var(--s-c-a),var(--s-c-b) 100%)',
  )
})

test('a gradient stop and a text fill take them, with their own alpha on top', () => {
  assert.equal(
    css({
      gradient: {
        angle: 90,
        stops: [
          { color: tint(0.5), at: 0 },
          { color: mix(A, B, 10), at: 100, alpha: 0.5 },
        ],
      },
    }),
    'background-image:linear-gradient(90deg,color-mix(in oklab,var(--s-c-a) 50%,transparent) 0%,color-mix(in srgb,color-mix(in oklab,var(--s-c-a),var(--s-c-b) 10%) 50%,transparent) 100%)',
  )
})

test('a document that uses none of the new forms is written as before', () => {
  assert.equal(
    css({
      bg: A,
      color: 'brand',
      borderColor: '#11223380',
      shadow: { x: 0, y: 1, blur: 2, spread: 0, color: B },
      gradient: {
        angle: 0,
        stops: [
          { color: A, at: 0 },
          { color: 'ink', at: 100, alpha: 0.5 },
        ],
      },
    }),
    'background-color:var(--s-c-a);color:var(--s-brand);border-color:#11223380;background-image:linear-gradient(0deg,var(--s-c-a) 0%,color-mix(in srgb,var(--s-ink) 50%,transparent) 100%);box-shadow:0px 1px 2px 0px var(--s-c-b)',
  )
})

const sheet = (style: object, props: object = {}) =>
  compileStyles(
    {
      id: 'root',
      kind: 'free',
      name: 'P',
      slot: {},
      children: [
        n('b', 'box', {
          props,
          style,
          children: [
            n('t', 'text', { props: { level: 'p', runs: [{ text: 'a' }] } }),
          ],
        }),
      ],
    } as Node,
    {
      look,
      mode: 'live',
      style: ctx,
      styles,
    },
  )

test('a page writes the variables of the colours an alpha or a mix names, with their dark values, and each state its own', () => {
  const r = sheet({
    base: { bg: tint(0.9, 'a') },
    hover: { bg: mix(A, B, 5) },
    dark: { color: tint(0.5, 'b') },
  })
  assert.ok(
    r.rules.includes(
      'background-color:color-mix(in oklab,var(--s-c-a) 90%,transparent)',
    ),
    r.rules,
  )
  assert.ok(
    /:where\(:hover\)\{background-color:color-mix\(in oklab,var\(--s-c-a\),var\(--s-c-b\) 5%\)\}/.test(
      r.rules,
    ),
    r.rules,
  )
  assert.ok(r.css.includes('--s-c-a:#112233'), r.css)
  assert.ok(r.css.includes('--s-c-b:#445566'), r.css)
  assert.ok(/s-scheme-dark\{[^}]*--s-c-a:#aabbcc/.test(r.css), r.css)
})

test('a dialog backdrop keeps the light value as the fallback inside the alpha and the mix', () => {
  const rules = (backdrop: unknown) =>
    sheet(
      {
        base: {
          backdrop,
          opacity: 0,
          transition: { what: 'all', ms: 200, ease: 'smooth', opening: true },
        },
        open: { opacity: 1 },
      },
      { layer: 'dialog' },
    ).rules
  assert.ok(
    rules(A).includes('.c1::backdrop{background:var(--s-c-a,#112233)}'),
    rules(A),
  )
  assert.ok(
    rules(tint(0.5)).includes(
      '.c1::backdrop{background:color-mix(in oklab,var(--s-c-a,#112233) 50%,transparent)}',
    ),
    rules(tint(0.5)),
  )
  assert.ok(
    rules(mix(A, B, 5)).includes(
      '.c1::backdrop{background:color-mix(in oklab,var(--s-c-a,#112233),var(--s-c-b,#445566) 5%)}',
    ),
    rules(mix(A, B, 5)),
  )
})

// --- the schema and the design checks

test('the schema of a colour takes the two forms as the check does, and no more', () => {
  const ajv = new Ajv2020()
  const ok = ajv.compile(DECL_SCHEMAS.bg)
  for (const v of [tint(0.5), tint(0), tint(1), mix(A, B, 5), mix(A, B, 100)])
    assert.ok(ok(v), JSON.stringify(v))
  for (const v of [
    tint(1.5),
    tint(-1),
    tint('1'),
    { style: 'a', alpha: 0.5, extra: 1 },
    mix(A, B),
    mix(A, B, 101),
    mix('brand', B, 5),
    { mix: [A, B, 5], extra: 1 },
  ])
    assert.equal(ok(v), false, JSON.stringify(v))
  assert.ok(PROPS.bg.check(tint(0.5)) !== undefined)
  assert.equal(PROPS.bg.check(tint(2)), undefined)
})

test('the design checks cannot read a colour that is computed, so they take it as unknown', () => {
  const doc = siteWith([], { styles })
  assert.equal(resolveColour(A, doc), '#112233')
  assert.equal(resolveColour(tint(0.5) as never, doc), null)
  assert.equal(resolveColour(mix(A, B, 5) as never, doc), null)
  assert.equal(resolveColour(tint(0.5) as never, doc, 'dark'), null)
})

test('a shape fill, gradient end, stroke and diagram node fill take an alpha and a mix, and one the site lacks is refused', () => {
  const shape = (props: object) =>
    put({ id: 'sh', kind: 'shape', name: 'sh', slot: fs(), props } as Node)
  const doc = (props: object) => ({
    ...shape(props),
    styles: { ...styles },
  })
  const bad = (props: object) =>
    validateSite(doc(props) as never, reg).map(p => p.path)
  const geometry = { type: 'rect' }
  assert.deepEqual(bad({ geometry, fill: tint(0.5) }), [])
  assert.deepEqual(bad({ geometry, fill: mix(A, B, 5) }), [])
  assert.deepEqual(
    bad({ geometry, fill: { from: tint(0.5), to: mix(A, B, 5) } }),
    [],
  )
  assert.deepEqual(
    bad({ geometry, fill: 'none', stroke: { color: mix(A, B, 5), width: 2 } }),
    [],
  )
  const node = (fill: unknown) => ({
    geometry: {
      type: 'diagram',
      nodes: [{ id: 'a', label: 'A', fill }],
      edges: [],
    },
  })
  assert.deepEqual(bad(node(tint(0.5))), [])
  assert.deepEqual(bad(node(mix(A, B, 5))), [])
  assert.equal(bad(node(tint(0.5, 'gone'))).length, 1)
  assert.equal(bad(node(tint(2))).length, 1)
  // the paint is written as the CSS of the colour
  assert.ok(
    shapeRefs({ geometry, fill: tint(0.5) }).includes(
      'color-mix(in oklab,var(--s-c-a) 50%,transparent)',
    ),
  )
  assert.ok(
    shapeRefs({
      geometry,
      fill: 'none',
      stroke: { color: mix(A, B, 5) },
    }).includes('color-mix(in oklab,var(--s-c-a),var(--s-c-b) 5%)'),
  )
  assert.equal(bad({ geometry, fill: tint(0.5, 'gone') }).length, 1)
  assert.equal(bad({ geometry, fill: mix(A, { style: 'gone' }, 5) }).length, 1)
  assert.equal(bad({ geometry, fill: tint(2) }).length, 1)
  assert.equal(bad({ geometry, fill: mix(A, B, 200) }).length, 1)
})

test('a chart series and a diagram node take an alpha and a mix as a colour', () => {
  const chart = (color: unknown) =>
    geometryBad({
      type: 'chart',
      chart: 'bar',
      series: [{ values: [1, 2], color }],
    })
  assert.equal(chart(tint(0.5)), null)
  assert.equal(chart(mix(A, B, 5)), null)
  assert.ok(chart(tint(2)))
  assert.ok(chart(mix('brand', B, 5)))
})

// --- the site's own holders of a colour

const holders = (o: object) => ({
  ...defaultSiteStyles(look),
  colors: styles.colors,
  ...o,
})
const layer = (color: unknown) => ({
  x: 0,
  y: 1,
  blur: 2,
  spread: 0,
  color,
})

test('a site shadow layer and a site text style take an alpha and a mix of the site colours, and one it lacks is refused', () => {
  const shadow = (color: unknown, extra?: Set<string>) =>
    checkSiteStyles(
      holders({ shadows: [{ id: 's', name: 'S', value: [layer(color)] }] }),
      extra,
    )
  for (const c of [tint(0.5), mix(A, B, 5)]) {
    const r = shadow(c)
    assert.deepEqual(r.problems, [], JSON.stringify(c))
    assert.equal(r.styles?.shadows.length, 1)
  }
  const refused = [
    'styles.shadows "s" has a value that is not allowed: a shadow is a list of 1 to 4 layers, each { "x", "y", "blur", "spread", "color" }, with a colour the site has',
  ]
  assert.deepEqual(shadow(tint(0.5, 'gone')).problems, refused)
  assert.deepEqual(shadow(mix(A, { style: 'gone' }, 5)).problems, refused)
  assert.deepEqual(shadow(mix({ style: 'gone' }, B, 5)).problems, refused)
  assert.deepEqual(shadow(mix(A, B, 500)).problems, refused)
  // a colour a plug-in holds is known to the site's shadow, in either end
  const kit = new Set(['kit-ring'])
  assert.deepEqual(shadow(mix(A, { style: 'kit-ring' }, 5), kit).problems, [])
  assert.deepEqual(shadow(tint(0.5, 'kit-ring'), kit).problems, [])
  const text = (color: unknown, extra?: Set<string>) =>
    checkSiteStyles(
      holders({ text: [{ id: 't', name: 'T', decl: { color } }] }),
      extra,
    )
  for (const c of [tint(0.5), mix(A, B, 5)])
    assert.deepEqual(text(c).problems, [], JSON.stringify(c))
  for (const c of [
    tint(0.5, 'gone'),
    mix(A, { style: 'gone' }, 5),
    mix({ style: 'gone' }, B, 5),
  ])
    assert.deepEqual(
      text(c).problems,
      [
        `styles.text "t".color has a value that is not allowed; it takes ${hint('color')}`,
      ],
      JSON.stringify(c),
    )
  assert.deepEqual(
    text(mix(A, { style: 'kit-ring' }, 5), new Set(['kit-ring'])).problems,
    [],
  )
})

test('a page writes a site shadow that holds an alpha or a mix with the colour variables it reads, in both schemes', () => {
  const styled = {
    ...styles,
    shadows: [
      {
        id: 's',
        name: 'S',
        value: [layer(tint(0.5)), layer(mix(A, B, 5))],
      },
    ],
  } as unknown as SiteStyles
  const r = compileStyles(
    {
      id: 'root',
      kind: 'free',
      name: 'P',
      slot: {},
      children: [
        n('b', 'box', { style: { base: { shadow: { style: 's' } } } }),
      ],
    } as Node,
    { look, mode: 'live', style: ctx, styles: styled },
  )
  assert.ok(
    r.css.includes(
      '--s-sh-s:0px 1px 2px 0px color-mix(in oklab,var(--s-c-a) 50%,transparent),0px 1px 2px 0px color-mix(in oklab,var(--s-c-a),var(--s-c-b) 5%)',
    ),
    r.css,
  )
  assert.ok(r.css.includes('--s-c-a:#112233'), r.css)
  assert.ok(r.css.includes('--s-c-b:#445566'), r.css)
  assert.ok(/s-scheme-dark\{[^}]*--s-c-a:#aabbcc/.test(r.css), r.css)
})

test('a plug-in shadow may mix its own colours, and one that names a colour of the site is refused', () => {
  const kitColors = [{ id: 'kit-a', name: 'A', value: '#112233' }]
  const use = (color: unknown) =>
    createRegistry().use({
      name: 'k',
      version: 1,
      api: [API_VERSION],
      runs: ['build'],
      trust: 'declarative',
      styles: {
        namespace: 'kit',
        colors: kitColors,
        shadows: [{ id: 'kit-s', name: 'S', value: layer(color) }],
      },
    } as never)
  const own = { style: 'kit-a' }
  use(tint(0.5, 'kit-a'))
  use(mix(own, own, 5))
  assert.throws(() => use(tint(0.5, 'site-c')), /not allowed/)
  assert.throws(() => use(mix(own, { style: 'site-c' }, 5)), /not allowed/)
})

test('a block setting of a colour type takes an alpha and a mix, and a stamp takes them as its fill', () => {
  const none = {} as never
  for (const v of [tint(0.5), mix(A, B, 5), A, '#112233'])
    assert.equal(valueBad(none, 'color', v, none), null, JSON.stringify(v))
  for (const v of [{}, 5, null, { alpha: 0.5 }])
    assert.equal(valueBad(none, 'color', v, none), 'is not a colour.')
  const stamp = { type: 'stamp', text: 'SEAL', center: 'N' } as const
  const texts = (fill: unknown) =>
    lowerSceneGeometry(stamp, undefined, 's', { fill })!.primitives.flatMap(
      p => (p.kind === 'text' ? [p.fill] : []),
    )
  assert.deepEqual(texts(mix(A, B, 5)), ['brand', mix(A, B, 5)])
  assert.deepEqual(texts(tint(0.5)), ['brand', tint(0.5)])
})

test('a chart series and a diagram node are painted with an alpha and a mix of site colours, and the page declares their variables', () => {
  const shape = (id: string, geometry: object): Node => ({
    ...plain(id, 'shape'),
    props: { geometry },
  })
  const r = compilePage(
    siteWith(
      [
        shape('ch', {
          type: 'chart',
          chart: 'bar',
          series: [
            { values: [1, 2], color: tint(0.5) },
            { values: [2, 1], color: mix(A, B, 5) },
          ],
        }),
        shape('dg', {
          type: 'diagram',
          nodes: [{ id: 'x', label: 'X', fill: mix(A, B, 5) }],
          edges: [],
        }),
      ],
      { styles },
    ),
    'home',
    { registry: sampleRegistry(), mode: 'live' },
  )
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  assert.ok(
    r.html.includes('fill:color-mix(in oklab,var(--s-c-a) 50%,transparent)"'),
    'series alpha',
  )
  assert.ok(
    r.html.includes('fill:color-mix(in oklab,var(--s-c-a),var(--s-c-b) 5%)"'),
    'series mix',
  )
  assert.ok(
    r.html.includes('stroke:color-mix(in oklab,var(--s-c-a),var(--s-c-b) 5%);'),
    'diagram node',
  )
  assert.ok(r.html.includes('--s-c-a:#112233'), 'variable declared')
  assert.ok(r.html.includes('--s-c-b:#445566'), 'variable declared')
})

// --- a surface

test('a surface takes an alpha and a mix as it takes a site colour: the same checks and the same CSS', () => {
  const on = (bg: unknown) => ({
    ...surfaceDoc(
      n('col', 'column', {
        style: { base: { bg } },
        children: [
          n('t', 'text', { props: { level: 'p', runs: [{ text: 'a' }] } }),
        ],
      }),
    ),
    styles,
  })
  const compile = (bg: unknown) =>
    compileSurface(on(bg), {
      registry: surfaceRegistry(),
      profile: PROFILE,
      links: { page: s => s, file: () => '' },
    })
  const plain = found(on(A))
  for (const v of [tint(0.5), mix(A, B, 5)])
    assert.deepEqual(found(on(v)), plain, JSON.stringify(v))
  const r = compile(tint(0.5))
  assert.ok(
    r.ok &&
      r.css.includes(
        'background-color:color-mix(in oklab,var(--s-c-a) 50%,transparent)',
      ),
    JSON.stringify(r.ok ? r.css : r.problems),
  )
  const m = compile(mix(A, B, 5))
  assert.ok(
    m.ok &&
      m.css.includes(
        'background-color:color-mix(in oklab,var(--s-c-a),var(--s-c-b) 5%)',
      ),
    JSON.stringify(m.ok ? m.css : m.problems),
  )
  // a bad one is refused as on a site
  assert.ok(found(on(tint(2))).length > 0)
})
