import '../asWritten.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Look, Node } from '../../src/document/index.ts'
import { KINDS } from '../../src/document/kinds.ts'
import { WRITE_ORDER } from '../../src/document/layers.ts'
import { compilePage, compileSurface } from '../../src/compile/index.ts'
import { compileStyles } from '../compileStyles.ts'
import { checkStyle, hint, PROPS } from '../../src/style/decl.ts'
import { DECL_SCHEMAS } from '../../src/style/declSchema.ts'
import { openingPlan } from '../../src/style/openingPlan.ts'
import { validateSite } from '../../src/validate/index.ts'
import {
  found,
  n,
  PROFILE,
  surfaceDoc,
  surfaceRegistry,
} from '../surfaceKit.ts'
import { BEFORE_MARKED, BEFORE_PLAIN } from '../summaryBefore.ts'
import { BEFORE_DOCS } from '../summaryDocs.ts'
import { ACCORDION, RING } from '../summaryKit.ts'
import {
  comp,
  fs,
  master,
  own,
  put,
  reg,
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
const ANSWER = (id = 'ans'): Node =>
  n(id, 'text', { props: { level: 'p', runs: [{ text: 'Yes.' }] } })
/** A details `d` with `style` and `props` and one answer inside. */
const dt = (style?: unknown, props: object = {}, id = 'd'): Node =>
  n(id, 'details', {
    props: { summary: 'Q', ...props },
    ...(style === undefined ? {} : { style }),
    children: [ANSWER(`a${id}`)],
  })
const sheet = (mode: 'live' | 'edit', ...children: Node[]) =>
  compileStyles(
    { id: 'root', kind: 'free', name: 'P', slot: {}, children } as Node,
    {
      look,
      mode,
      style: { fileUrl: () => undefined, fontFamily: () => 'x' },
    },
  )
/** The sheet of the nodes, without the root's own rules. */
const rules = (...children: Node[]) =>
  sheet('live', ...children).rules.replace(/\.c0\{[^}]*\}/g, '')
const check = (kind: string, style: unknown) =>
  checkStyle(kind as 'details', style)
const refusedAt = (style: unknown, kind = 'details') =>
  check(kind, style).problems
const SUMMARY = { padding: 16, shadow: 'soft' }

// --- the decls

test('summary takes padding, radius, bg, color, underline and shadow, each in the form of its own decl, at least one', () => {
  for (const summary of [
    { padding: [16, 0, 16, 0] },
    { padding: { step: 'm' } },
    { radius: 6 },
    { radius: { n: 50, unit: '%' } },
    { bg: 'brand' },
    { bg: { style: 'x' } },
    { color: '#112233' },
    { underline: true },
    { underline: false },
    { shadow: RING },
    { shadow: 'soft' },
    { shadow: [{ style: 'ring' }] },
    {
      padding: 8,
      radius: 4,
      bg: 'bg',
      color: 'ink',
      underline: true,
      shadow: RING,
    },
  ])
    assert.deepEqual(
      refusedAt({ base: { summary } }),
      [],
      JSON.stringify(summary),
    )
  assert.equal(
    hint('summary'),
    '{"padding"?,"radius"?,"bg"?,"color"?,"underline"?,"shadow"?,"gap"?,"transition"?}, each in the form of its own decl, but a transition is {"what":"colour"|"paint"|"all","ms":0 to 2000,"ease":"smooth"|"out"|"in-out"|"spring"|"linear"|"sine","delay"?:0 to 2000} (it plays nothing else on a summary, and takes no opening); at least one; a details only, for example {"padding":16,"shadow":"soft"}',
  )
  for (const bad of [
    {},
    [],
    'x',
    1,
    null,
    { width: 4 },
    { padding: 'a' },
    { padding: 401 },
    { radius: -1 },
    { bg: 'red' },
    { shadow: 'huge' },
    { underline: 'yes' },
    { padding: 8, extra: 1 },
  ])
    assert.match(
      refusedAt({ hover: { summary: bad } }).join('|'),
      /^style\.hover\.summary(\.\w+)? has a (value that is not allowed|key it does not take: "\w+"); it takes [^|]/,
      JSON.stringify(bad),
    )
})

test('summary is in the layers base, hover, focus, open, dark, tablet, phone and a when layer; a dark state layer refuses it, as it refuses what is not paint', () => {
  for (const layer of [
    'base',
    'hover',
    'focus',
    'open',
    'dark',
    'tablet',
    'phone',
  ])
    assert.deepEqual(refusedAt({ [layer]: { summary: SUMMARY } }), [], layer)
  assert.deepEqual(
    refusedAt({
      when: [{ state: 'tab', is: 'a', decl: { summary: SUMMARY } }],
    }),
    [],
  )
  assert.deepEqual(refusedAt({ darkHover: { summary: SUMMARY } }), [
    'style.darkHover.summary is not allowed: a dark layer of a state changes paint only; set it in style.hover, which applies in dark too',
  ])
  assert.deepEqual(refusedAt({ darkFocus: { summary: SUMMARY } }), [
    'style.darkFocus.summary is not allowed: a dark layer of a state changes paint only; set it in style.focus, which applies in dark too',
  ])
  // a details lists focus now, so darkFocus follows it; the layers it never had stay refused
  assert.deepEqual(refusedAt({ pressed: { summary: SUMMARY } }), [
    'style.pressed does not apply to details',
  ])
})

test('markerColor is a colour, in every layer of a details including the dark state layers', () => {
  for (const layer of [
    'base',
    'hover',
    'focus',
    'open',
    'dark',
    'darkHover',
    'darkFocus',
    'tablet',
    'phone',
  ])
    for (const markerColor of ['brand', '#112233', { style: 'x' }])
      assert.deepEqual(
        refusedAt({ [layer]: { markerColor } }),
        [],
        `${layer} ${JSON.stringify(markerColor)}`,
      )
  assert.deepEqual(
    refusedAt({
      when: [{ state: 'tab', is: 'a', decl: { markerColor: 'brand' } }],
    }),
    [],
  )
  for (const bad of ['red', 3, {}, null, '#12'])
    assert.deepEqual(
      refusedAt({ base: { markerColor: bad } }),
      [
        `style.base.markerColor has a value that is not allowed; it takes ${hint('markerColor')}`,
      ],
      JSON.stringify(bad),
    )
  assert.equal(
    hint('markerColor'),
    'one of brand, ink, bg, muted, line, accent, on-accent, deep, on-deep, accentSoft, a "#rrggbb" or "#rrggbbaa", {"style":"<site colour id>"}, {"style":"<site colour id>","alpha":0 to 1} or {"mix":[{"style":"<id>"},{"style":"<id>"},0 to 100]}, for example "brand"',
  )
})

test('summary and markerColor belong to a details alone; every other kind says so, and outline reaches a details in the focus layers only', () => {
  for (const kind of [
    'box',
    'row',
    'column',
    'text',
    'button',
    'field',
    'menu',
    'list',
  ])
    for (const key of ['summary', 'markerColor'])
      assert.deepEqual(
        refusedAt(
          { base: { [key]: key === 'summary' ? SUMMARY : 'brand' } },
          kind,
        ),
        [`style.base.${key} does not apply to ${kind}`],
        `${kind} ${key}`,
      )
  assert.deepEqual(refusedAt({ focus: { outline: { color: 'brand' } } }), [])
  assert.deepEqual(refusedAt({ darkFocus: { outline: 'none' } }), [])
  assert.deepEqual(refusedAt({ base: { outline: 'none' } }), [
    'style.base.outline does not belong in this layer: an outline is the focus mark, so set it in style.focus (or style.darkFocus for the dark scheme)',
  ])
  assert.deepEqual(KINDS.details.states, ['open', 'focus'])
})

test('a site shadow named in a summary is a shadow the site must have, not a colour', () => {
  const style = { base: { summary: { shadow: { style: 'ring' } } } }
  const siteStyles = {
    colors: [{ id: 'ring', name: 'Ring', value: '#3b82f6' as const }],
    shadows: [],
  }
  assert.deepEqual(checkStyle('details', style, siteStyles).problems, [
    'style.base uses a shadow style "ring" the site does not have',
  ])
  assert.deepEqual(
    checkStyle('details', style, {
      colors: [],
      shadows: [{ id: 'ring', name: 'Ring', value: RING } as never],
    }).problems,
    [],
  )
})

test('the authoring schema holds summary and markerColor and agrees with the check', () => {
  assert.ok(PROPS.summary && PROPS.markerColor)
  assert.equal(DECL_SCHEMAS.markerColor, DECL_SCHEMAS.color)
  const s = DECL_SCHEMAS.summary as {
    minProperties: number
    additionalProperties: boolean
    properties: Record<string, unknown>
  }
  assert.equal(s.minProperties, 1)
  assert.equal(s.additionalProperties, false)
  assert.deepEqual(Object.keys(s.properties), [
    'padding',
    'radius',
    'bg',
    'color',
    'underline',
    'shadow',
    'gap',
    'transition',
  ])
  assert.deepEqual(s.properties.gap, DECL_SCHEMAS.gap)
  assert.deepEqual(
    Object.keys((s.properties.transition as { properties: object }).properties),
    ['what', 'ms', 'ease', 'delay'],
  )
  assert.deepEqual(s.properties.padding, DECL_SCHEMAS.padding)
  assert.deepEqual(s.properties.radius, DECL_SCHEMAS.radius)
  assert.deepEqual(s.properties.shadow, DECL_SCHEMAS.shadow)
  assert.deepEqual(s.properties.underline, DECL_SCHEMAS.underline)
})

// --- what compiles

test('a details with none of the new names compiles byte for byte as it did before, in a live page, the editor and a measured page', () => {
  const page = (doc: unknown, mode: 'live' | 'edit' | 'measure') => {
    const r = compilePage(doc as never, 'home', { registry: reg, mode })
    assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
    return {
      html: r.html.match(/<main.*<\/main>/s)![0],
      css: r.css.slice(r.css.indexOf('.c')),
    }
  }
  const docs = BEFORE_DOCS()
  for (const mode of ['live', 'edit', 'measure'] as const) {
    assert.deepEqual(
      page(docs.plain, mode),
      BEFORE_PLAIN[mode],
      `plain ${mode}`,
    )
    assert.deepEqual(
      page(docs.marked, mode),
      BEFORE_MARKED[mode],
      `marked ${mode}`,
    )
  }
})

const ICON = {
  name: 'chevron-down',
  size: 16,
  color: 'muted',
  turn: true,
}
const SVG16 =
  '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="s-si"><path d="m6 9 6 6 6-6"/></svg>'
const live = (doc: unknown, mode: 'live' | 'edit' | 'measure' = 'live') => {
  const r = compilePage(doc as never, 'home', { registry: reg, mode })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r
}
const inPage = (d: Node) => put({ ...d, slot: fs() })

test('the summary icon is an svg after the words, with its size, and nothing else changes in the summary', () => {
  const html = (props: object) =>
    live(inPage(dt(undefined, props))).html.match(/<summary>.*<\/summary>/)![0]
  assert.equal(html({ summaryIcon: ICON }), `<summary>Q${SVG16}</summary>`)
  // no size: the glyph's own 1em
  assert.equal(
    html({ summaryIcon: { name: 'chevron-down' } }),
    '<summary>Q<svg viewBox="0 0 24 24" width="1em" height="1em" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="s-si"><path d="m6 9 6 6 6-6"/></svg></summary>',
  )
  // an Iconify name the site may hold: validation cannot see the site's files, and one it does not hold draws nothing, as on an icon block
  assert.equal(
    html({ summaryIcon: { name: 'lucide:no-such-icon' } }),
    '<summary>Q</summary>',
  )
  assert.equal(html({}), '<summary>Q</summary>')
})

test('the accordion trigger compiles to the summary rules of each layer, each right after the layer’s own rule', () => {
  const d = dt(
    {
      base: { bg: 'bg', summary: { padding: [16, 0, 16, 0], radius: 6 } },
      hover: { bg: 'line', summary: { underline: true } },
      focus: { bg: 'accent', outline: 'none', summary: { shadow: RING } },
      open: { color: 'ink', summary: { color: 'brand' } },
      dark: { bg: 'ink', summary: { bg: 'ink' } },
      darkFocus: { outline: 'none', bg: 'deep' },
      tablet: { summary: { padding: 12 } },
      phone: { summary: { padding: 8 } },
      when: [{ state: 'a', is: 'b', decl: { summary: { color: 'brand' } } }],
    },
    { marker: 'none', markerMs: 200, summaryIcon: ICON },
  )
  const css = rules(d)
  assert.equal(
    css,
    [
      '.c1{background-color:var(--s-bg)}',
      '.c1>summary{padding:16px 0px;border-radius:6px}',
      '.c1>summary{list-style:none}.c1>summary::-webkit-details-marker{display:none}.c1>summary{display:flex;justify-content:space-between;align-items:center;gap:.5em}',
      '.c1>summary>.s-si{flex:none;color:var(--s-muted);transition-property:transform;transition-duration:200ms;transition-timing-function:cubic-bezier(0.4,0,0.2,1)}@supports (height:1lh){.c1>summary>.s-si{align-self:flex-start;margin-top:max(0px,calc((1lh - 16px) / 2))}}.c1[open]>summary>.s-si{transform:rotate(180deg)}',
      // hover: the item's own keys keep the whole item, the summary's follow the summary
      '.c1:where(:hover){background-color:var(--s-line)}',
      '.c1>summary:where(:hover){text-decoration:underline}',
      // focus: the item's keys while the summary has focus, the outline and the ring on the summary
      '.c1:where(:has(>summary:focus-visible)){background-color:var(--s-accent,var(--s-brand))}',
      '.c1>summary:where(:focus-visible){outline:none;box-shadow:0px 0px 0px 3px var(--s-brand)}',
      '.c1:where([open], :popover-open){color:var(--s-ink)}',
      '.c1:where([open], :popover-open)>summary{color:var(--s-brand)}',
      ':where(.s-site.s-scheme-dark) .c1{background-color:var(--s-ink)}',
      ':where(.s-site.s-scheme-dark) .c1>summary{background-color:var(--s-ink)}',
      '@media (prefers-color-scheme: dark){:where(.s-site.s-scheme-auto) .c1{background-color:var(--s-ink)}:where(.s-site.s-scheme-auto) .c1>summary{background-color:var(--s-ink)}}',
      ':where(.s-site.s-scheme-dark) .c1:where(:has(>summary:focus-visible)){background-color:var(--s-deep,var(--s-ink))}',
      ':where(.s-site.s-scheme-dark) .c1>summary:where(:focus-visible){outline:none}',
      '@media (prefers-color-scheme: dark){:where(.s-site.s-scheme-auto) .c1:where(:has(>summary:focus-visible)){background-color:var(--s-deep,var(--s-ink))}:where(.s-site.s-scheme-auto) .c1>summary:where(:focus-visible){outline:none}}',
      ':where([data-s-a="b"]) .c1>summary,.c1:where([data-s-a="b"])>summary{color:var(--s-brand)}',
      '@media (max-width: 1024px){:where(.s-site--live) .c1>summary{padding:12px}}',
      '@media (max-width: 600px){:where(.s-site--live) .c1>summary{padding:8px}}',
      '@media (forced-colors:active){.c1>summary:focus-visible{outline:2px solid}}',
      '@media (prefers-reduced-motion: reduce){:where(.s-site) *{transition:none!important}}',
    ].join(''),
  )
  // the order is the cascade: WRITE_ORDER, with the summary after its layer
  const at = (s: string) => css.indexOf(s)
  const order = [
    '.c1>summary{padding',
    '.c1:where(:hover)',
    '.c1>summary:where(:hover)',
    '.c1:where(:has(',
    '.c1>summary:where(:focus-visible)',
    '.c1:where([open], :popover-open){',
    '.c1:where([open], :popover-open)>summary',
    '.s-scheme-dark) .c1{',
    '.s-scheme-dark) .c1>summary{',
    '.s-scheme-dark) .c1:where(:has(',
    'data-s-a',
    '1024px',
    '600px',
  ]
  assert.deepEqual(
    order.map(at),
    order.map(at).toSorted((a, b) => a - b),
  )
  assert.ok(order.every(s => at(s) >= 0))
  assert.deepEqual(
    WRITE_ORDER.filter(l =>
      [
        'base',
        'hover',
        'focus',
        'open',
        'dark',
        'darkFocus',
        'when',
        'tablet',
        'phone',
      ].includes(l),
    ),
    [
      'base',
      'hover',
      'focus',
      'open',
      'dark',
      'darkFocus',
      'when',
      'tablet',
      'phone',
    ],
  )
})

test('hover on a details keeps the whole item: only the summary decl follows the summary', () => {
  assert.equal(
    rules(dt({ hover: { bg: 'line', summary: { underline: true } } })),
    '.c1:where(:hover){background-color:var(--s-line)}.c1>summary:where(:hover){text-decoration:underline}',
  )
  // a hover with no summary decl is as it was
  assert.equal(
    rules(dt({ hover: { bg: 'line' } })),
    '.c1:where(:hover){background-color:var(--s-line)}',
  )
})

test('a summary decl alone still gets a class; the editor writes the same rules, and an edit page’s width layers reach the summary too', () => {
  const d = dt({
    base: { summary: { padding: 8 } },
    tablet: { summary: { padding: 6 } },
    phone: { summary: { padding: 4 } },
  })
  assert.equal(
    rules(d),
    '.c1>summary{padding:8px}@media (max-width: 1024px){:where(.s-site--live) .c1>summary{padding:6px}}@media (max-width: 600px){:where(.s-site--live) .c1>summary{padding:4px}}',
  )
  const edit = sheet('edit', d).rules.replace(/\.c0\{[^}]*\}/g, '')
  assert.equal(
    edit,
    '.c1>summary{padding:8px}@media (max-width: 1024px){:where(.s-site--live) .c1>summary{padding:6px}}@media (max-width: 600px){:where(.s-site--live) .c1>summary{padding:4px}}:where(.s-site--tablet, .s-site--phone) .c1>summary{padding:6px}:where(.s-site--phone) .c1>summary{padding:4px}',
  )
})

test('the icon’s turn is a transition only when markerMs asks for one; without it the icon still turns, at once', () => {
  assert.equal(
    rules(
      dt(undefined, {
        marker: 'none',
        summaryIcon: { name: 'plus', turn: true },
      }),
    ),
    '.c1>summary{list-style:none}.c1>summary::-webkit-details-marker{display:none}.c1>summary{display:flex;justify-content:space-between;align-items:center;gap:.5em}.c1>summary>.s-si{flex:none}@supports (height:1lh){.c1>summary>.s-si{align-self:flex-start;margin-top:max(0px,calc((1lh - 1em) / 2))}}.c1[open]>summary>.s-si{transform:rotate(180deg)}',
  )
  // no turn: the icon stays as it is drawn, whatever markerMs is
  assert.equal(
    rules(dt(undefined, { markerMs: 200, summaryIcon: { name: 'plus' } })),
    '.c1>summary{list-style:none}.c1>summary::-webkit-details-marker{display:none}.c1>summary{display:flex;justify-content:space-between;align-items:center;gap:.5em}.c1>summary>.s-si{flex:none}@supports (height:1lh){.c1>summary>.s-si{align-self:flex-start;margin-top:max(0px,calc((1lh - 1em) / 2))}}',
  )
  // a page that has a transition carries the reduced-motion rule that stops the turn
  assert.ok(
    live(
      inPage(dt(undefined, { markerMs: 200, summaryIcon: ICON })),
    ).css.includes(
      '@media (prefers-reduced-motion: reduce){:where(.s-site) *{transition:none!important}}',
    ),
  )
})

test('a focus layer that sets only an outline writes it on the summary, in light and in both dark paths', () => {
  assert.equal(
    rules(
      dt({
        focus: { outline: { color: 'brand', width: 2, offset: 2 } },
        darkFocus: { outline: { color: 'ink', width: 3 } },
      }),
    ),
    '.c1>summary:where(:focus-visible){outline:2px solid var(--s-brand);outline-offset:2px}:where(.s-site.s-scheme-dark) .c1>summary:where(:focus-visible){outline:3px solid var(--s-ink)}@media (prefers-color-scheme: dark){:where(.s-site.s-scheme-auto) .c1>summary:where(:focus-visible){outline:3px solid var(--s-ink)}}',
  )
})

test('a well-formed set:name passes validation and draws nothing where the site holds no such icon: the summary has no icon element and the rules for it stay', () => {
  const props = {
    marker: 'none',
    markerMs: 200,
    summaryIcon: { name: 'lucide:no-such-icon', turn: true },
  }
  assert.deepEqual(said(inPage(dt(undefined, props))), [])
  const r = live(inPage(dt(undefined, props)))
  assert.ok(/<summary>Q<\/summary>/.test(r.html))
  assert.ok(!r.html.includes('class="s-si"'))
  assert.ok(r.css.includes('.c1>summary>.s-si{'))
})

test('the kit accordion writes the same summary and icon rules in a live page, the editor and a measured page, the turn transition included', () => {
  const only = (mode: 'live' | 'edit' | 'measure') =>
    live(inPage({ ...ACCORDION, id: 'd' }), mode)
      .css.split('}')
      .filter(r => /^\.c1[^{]*summary/.test(r.replace(/^[^.]*/, '')))
      .join('}')
  const lv = only('live')
  assert.ok(lv.includes('transition-duration:200ms'))
  assert.equal(only('edit'), lv)
  assert.equal(only('measure'), lv)
})

test('markerColor writes --s-mc where a layer sets it, and each marker reads it in place of its own colour', () => {
  const mc = { base: { markerColor: 'brand' }, hover: { markerColor: 'ink' } }
  const one = (props: object, style: object = mc) => rules(dt(style, props))
  // the drawn chevron's border, the plus's colour, the end marker's colour and the native marker
  assert.equal(
    one({ marker: 'chevron', markerMs: 200 }),
    '.c1{--s-mc:var(--s-brand)}.c1>summary{list-style:none}.c1>summary::-webkit-details-marker{display:none}.c1>summary{display:flex;justify-content:space-between;align-items:center;gap:.5em}.c1>summary::after{content:"";flex:none;width:.5em;height:.5em;margin-inline-end:.2em;border:solid var(--s-mc,currentColor);border-width:0 2px 2px 0;transform:rotate(45deg);transition-property:transform;transition-duration:200ms}.c1[open]>summary::after{transform:rotate(225deg)}.c1:where(:hover){--s-mc:var(--s-ink)}@media (prefers-reduced-motion: reduce){:where(.s-site) *{transition:none!important}}',
  )
  assert.equal(
    one({ marker: 'plus' }),
    '.c1{--s-mc:var(--s-brand)}.c1>summary{list-style:none}.c1>summary::-webkit-details-marker{display:none}.c1>summary{display:flex;justify-content:space-between;align-items:center;gap:.5em}.c1>summary::after{content:"+";flex:none;color:var(--s-mc,currentColor);font-weight:300;font-size:1.4em;line-height:1}.c1[open]>summary::after{transform:rotate(45deg)}.c1:where(:hover){--s-mc:var(--s-ink)}',
  )
  assert.equal(
    one({ marker: 'chevron-end' }),
    '.c1{--s-mc:var(--s-brand)}.c1.s-mk-end>summary::after{color:var(--s-mc,var(--s-brand))}.c1:where(:hover){--s-mc:var(--s-ink)}',
  )
  for (const props of [{}, { marker: 'default' }])
    assert.equal(
      one(props),
      '.c1{--s-mc:var(--s-brand)}.c1>summary::marker{color:var(--s-mc,currentColor)}.c1:where(:hover){--s-mc:var(--s-ink)}',
    )
  // markerColor only in the dark layers reaches the marker too, in both dark paths
  assert.equal(
    one(
      {},
      {
        darkHover: { markerColor: 'ink' },
        darkFocus: { markerColor: 'brand' },
      },
    ),
    '.c1>summary::marker{color:var(--s-mc,currentColor)}:where(.s-site.s-scheme-dark) .c1:where(:hover){--s-mc:var(--s-ink)}@media (prefers-color-scheme: dark){:where(.s-site.s-scheme-auto) .c1:where(:hover){--s-mc:var(--s-ink)}}:where(.s-site.s-scheme-dark) .c1:where(:has(>summary:focus-visible)){--s-mc:var(--s-brand)}@media (prefers-color-scheme: dark){:where(.s-site.s-scheme-auto) .c1:where(:has(>summary:focus-visible)){--s-mc:var(--s-brand)}}',
  )
  // the marker none and a page with no markerColor write nothing of it
  assert.ok(!rules(dt(undefined, { marker: 'chevron' })).includes('--s-mc'))
})

test('a details with an opening, a summary icon that turns, a summary decl and a markerColor writes every rule, none displacing another', () => {
  const d = dt(
    {
      base: {
        padding: 8,
        summary: { padding: [16, 0, 16, 0] },
        markerColor: 'brand',
        transition: { what: 'all', ms: 200, ease: 'smooth', opening: true },
      },
      hover: { summary: { underline: true } },
    },
    { marker: 'chevron', markerMs: 200, summaryIcon: ICON },
  )
  const css = rules(d)
  for (const part of [
    '.c1{padding:8px;--s-mc:var(--s-brand);transition-property:all;',
    '.c1>summary{padding:16px 0px}',
    '.c1>summary::after{content:"";flex:none;width:.5em;height:.5em;margin-inline-end:.2em;border:solid var(--s-mc,currentColor)',
    '.c1>summary>.s-si{flex:none;color:var(--s-muted);transition-property:transform;transition-duration:200ms;transition-timing-function:cubic-bezier(0.4,0,0.2,1)}',
    '.c1[open]>summary>.s-si{transform:rotate(180deg)}',
    '.c1{interpolate-size:allow-keywords}.c1::details-content{display:flow-root;height:0;',
    '.c1>summary:where(:hover){text-decoration:underline}',
  ])
    assert.ok(css.includes(part), `${part}\n${css}`)
  // every rule once
  for (const part of [
    '.c1>summary>.s-si{flex:none',
    '.c1[open]>summary>.s-si{',
    '.c1>summary{padding:16px 0px}',
  ])
    assert.equal(css.split(part).length, 2, part)
  // the plan of the opening reads only what is written on the item: the summary decl is not restated in a starting rule
  const plan = openingPlan(
    'details',
    {},
    {
      base: {
        hidden: true,
        summary: { padding: 4 },
        bg: 'bg',
        transition: { what: 'all', ms: 1, ease: 'smooth', opening: true },
      },
      when: [
        {
          state: 'e',
          is: 'on',
          decl: { hidden: false, summary: { padding: 8 }, bg: 'ink' },
        },
      ],
    },
    KINDS.details.styles,
  )
  assert.ok(plan.plays)
  assert.deepEqual(plan.plays && plan.looks.map(l => l.keys), [['bg']])
})

test('a details shown by a state that changes only its summary still slides and writes no starting rule', () => {
  const style = {
    base: {
      hidden: true,
      summary: { padding: 4 },
      transition: { what: 'opacity', ms: 200, ease: 'smooth', opening: true },
    },
    when: [
      {
        state: 'e',
        is: 'on',
        decl: { hidden: false, summary: { padding: 8 } },
      },
    ],
  }
  const plan = openingPlan('details', {}, style as never, KINDS.details.styles)
  assert.deepEqual(plan, { plays: true, layer: false, looks: [] })
  const css = rules({
    ...dt(style),
    state: [{ name: 'e', values: 'on-off', initial: 'off' }],
  } as Node)
  assert.ok(
    css.includes('.c1::details-content{display:flow-root;height:0;'),
    css,
  )
  assert.ok(!css.includes('@starting-style'), css)
  assert.ok(css.includes('.c1>summary{padding:4px}'), css)
  assert.ok(css.includes('[data-s-e="on"]'), css)
})

// --- validation of the icon and the marker colour

const said = (doc: unknown, r = reg) =>
  validateSite(doc as never, r).map(p => [p.nodeId, p.path, p.message])
const ICON_SHAPE =
  'Its summaryIcon is not an icon name with an optional size, colour and turn.'
const ICON_NAME = 'Its summary icon is not an icon core or the site has.'
const NO_MARKER =
  'Its markerColor has no marker to paint: set a marker, or remove markerColor.'

test('a summaryIcon colour takes an alpha and a mix, and names the colour style a site lacks in either end', () => {
  const at = (color: unknown) =>
    said({
      ...inPage(dt(undefined, { summaryIcon: { name: 'x', color } })),
      styles: own(),
    })
  const accent = { style: 'accent' }
  assert.deepEqual(at({ style: 'accent', alpha: 0.5 }), [])
  assert.deepEqual(at({ mix: [accent, accent, 5] }), [])
  const gone = (id: string) => [
    [
      'd',
      'props.summaryIcon.color',
      `Its summaryIcon uses a colour style "${id}" the site does not have.`,
    ],
  ]
  assert.deepEqual(at({ style: 'no-such', alpha: 0.5 }), gone('no-such'))
  assert.deepEqual(
    at({ mix: [accent, { style: 'no-such' }, 5] }),
    gone('no-such'),
  )
  assert.deepEqual(
    at({ mix: [{ style: 'no-such' }, accent, 5] }),
    gone('no-such'),
  )
  assert.equal(at({ style: 'accent', alpha: 2 })[0]?.[1], 'props.summaryIcon')
})

test('summaryIcon is { name, size?, color?, turn? }: each bad form is refused at props.summaryIcon, a name that fits no icon at its name', () => {
  const at = (summaryIcon: unknown) =>
    said(inPage(dt(undefined, { summaryIcon })))
  for (const ok of [
    ICON,
    { name: 'chevron-down' },
    { name: 'lucide:chevron-down', size: 8 },
    { name: 'x', size: 64, turn: true },
    { name: 'plus' },
    { name: 'lucide:no-such-icon' },
    { name: 'x', color: '#112233' },
  ])
    assert.deepEqual(at(ok), [], JSON.stringify(ok))
  // a site colour the site has
  assert.deepEqual(
    said({
      ...inPage(
        dt(undefined, {
          summaryIcon: { name: 'x', color: { style: 'accent' } },
        }),
      ),
      styles: own(),
    }),
    [],
  )
  for (const bad of [
    'chevron-down',
    7,
    true,
    null,
    [],
    { name: 'x', extra: 1 },
    { name: 'x', size: 7 },
    { name: 'x', size: 65 },
    { name: 'x', size: '16' },
    { name: 'x', size: NaN },
    { name: 'x', turn: false },
    { name: 'x', turn: 'yes' },
    { name: 'x', color: 'red' },
    { name: 'x', color: 3 },
  ])
    assert.deepEqual(
      at(bad),
      [['d', 'props.summaryIcon', ICON_SHAPE]],
      JSON.stringify(bad),
    )
  // no name, or one that is not text, is a wrong shape
  for (const bad of [{}, { name: 3 }, { name: null }, { size: 16 }])
    assert.deepEqual(
      at(bad),
      [['d', 'props.summaryIcon', ICON_SHAPE]],
      JSON.stringify(bad),
    )
  // a bare name is one of core's icons; a set:name is judged by its form
  for (const bad of [
    { name: '' },
    { name: 'no-such-thing' },
    { name: 'chevron-down-ish' },
    { name: 'Chevron' },
    { name: 'a b' },
    { name: 'a:' },
    { name: ':a' },
    { name: 'a:b:c' },
    { name: 'lucide:Bad' },
  ])
    assert.deepEqual(
      at(bad),
      [['d', 'props.summaryIcon.name', ICON_NAME]],
      JSON.stringify(bad),
    )
  // a colour style the site lacks gets the house sentence, at the colour
  assert.deepEqual(at({ name: 'x', color: { style: 'no-such' } }), [
    [
      'd',
      'props.summaryIcon.color',
      'Its summaryIcon uses a colour style "no-such" the site does not have.',
    ],
  ])
  // summaryIcon belongs to a details
  assert.deepEqual(
    said(inPage(n('b', 'box', { props: { summaryIcon: ICON } }))).map(
      p => p[1],
    ),
    ['props.summaryIcon'],
  )
})

test('a markerColor beside marker none is refused at the layer that sets it, in any layer; with any other marker it is accepted', () => {
  const style = {
    base: { markerColor: 'brand' },
    hover: { markerColor: 'ink' },
    darkFocus: { markerColor: 'ink' },
    when: [{ state: 'e', is: 'on', decl: { markerColor: 'ink' } }],
  }
  const doc = (props: object) =>
    inPage({
      ...dt(style, props),
      state: [{ name: 'e', values: 'on-off', initial: 'off' }],
    } as Node)
  assert.deepEqual(said(doc({ marker: 'none' })), [
    ['d', 'style.base.markerColor', NO_MARKER],
    ['d', 'style.hover.markerColor', NO_MARKER],
    ['d', 'style.darkFocus.markerColor', NO_MARKER],
    ['d', 'style.when[0].decl.markerColor', NO_MARKER],
  ])
  assert.deepEqual(said(doc({})), [])
  for (const marker of ['default', 'chevron', 'plus', 'chevron-end'])
    assert.deepEqual(said(doc({ marker })), [], marker)
})

// --- the focus mark of a details

const NONE = { outline: 'none' }
const ZERO = [{ x: 0, y: 0, blur: 0, spread: 0, color: 'brand' }]
const trigger = (more: object = {}) => ({
  focus: { ...NONE, summary: { shadow: RING } },
  hover: { summary: { underline: true } },
  open: { summary: { color: 'ink' } },
  ...more,
})
const marks = (style: unknown) => said(inPage(dt(style, { marker: 'none' })))
const NO_RING =
  'Its style.focus.outline removes the focus outline and leaves keyboard focus with no mark; give style.focus.summary a shadow that draws, or keep the outline.'
const OWN_RING =
  'Its style.focus.outline removes the focus outline and leaves keyboard focus with no mark; a shadow or a border on the details itself is not a mark, so the ring must be on the summary: give style.focus.summary a shadow that draws, or keep the outline.'

test('the accordion trigger passes: the outline is removed and the summary draws the ring; an open layer that leaves the shadow alone takes nothing', () => {
  assert.deepEqual(marks(trigger()), [])
  assert.deepEqual(marks(ACCORDION.style), [])
  // a named shadow and a list of layers draw as well
  for (const shadow of [
    'soft',
    [RING[0], { x: 0, y: 1, blur: 2, spread: 0, color: '#0000000d' }],
  ])
    assert.deepEqual(
      marks({ focus: { ...NONE, summary: { shadow } } }),
      [],
      JSON.stringify(shadow),
    )
  assert.deepEqual(marks(trigger({ dark: { summary: { bg: 'ink' } } })), [])
  assert.deepEqual(marks(trigger({ darkFocus: { outline: 'none' } })), [])
  // an outline that is kept needs no ring
  assert.deepEqual(marks({ focus: { outline: { color: 'brand' } } }), [])
  assert.deepEqual(marks({ hover: { summary: { underline: true } } }), [])
})

test('an outline removed with no ring on the summary is refused at style.focus.outline, and the sentence says where the ring goes', () => {
  assert.deepEqual(marks({ focus: NONE }), [
    ['d', 'style.focus.outline', NO_RING],
  ])
  assert.deepEqual(
    marks({ focus: { ...NONE, summary: { underline: true } } }),
    [['d', 'style.focus.outline', NO_RING]],
  )
  // the dark scheme: removed only there, the light focus layer has none to show
  assert.deepEqual(marks({ darkFocus: NONE }), [
    [
      'd',
      'style.darkFocus.outline',
      'Its style.darkFocus.outline removes the focus outline and leaves keyboard focus with no mark in the dark scheme; give style.focus.summary a shadow that draws, or keep the outline.',
    ],
  ])
  // ...and a ring in the light focus layer is a mark in dark too
  assert.deepEqual(
    marks({ focus: { summary: { shadow: RING } }, darkFocus: NONE }),
    [],
  )
})

test('a ring that draws nothing is refused at style.focus.summary.shadow', () => {
  const sentence =
    'Its style.focus.summary.shadow draws no focus ring, and the focus outline is removed; give style.focus.summary a shadow that draws, or keep the outline.'
  for (const shadow of [
    ZERO,
    [{ ...RING[0], spread: -3 }],
    [{ ...RING[0], color: '#3b82f600' }],
    [ZERO[0], { ...RING[0], color: '#00000000' }],
  ])
    assert.deepEqual(
      marks({ focus: { ...NONE, summary: { shadow } } }),
      [['d', 'style.focus.summary.shadow', sentence]],
      JSON.stringify(shadow),
    )
})

test('the details’ own shadow, border or surface in focus is drawn but is no mark: refused at style.focus.outline, with the sentence that says the ring goes on the summary', () => {
  for (const own of [
    { shadow: RING },
    { border: { width: 2, color: 'brand' } },
    { borderBottom: { width: 1, color: 'brand' } },
    { surface: 'button' },
    { shadow: 'soft', borderColor: 'brand' },
  ])
    assert.deepEqual(
      marks({ focus: { ...NONE, ...own } }),
      [['d', 'style.focus.outline', OWN_RING]],
      JSON.stringify(own),
    )
  // it still compiles and is drawn
  assert.ok(
    rules(dt({ focus: { ...NONE, shadow: RING } })).includes(
      '.c1:where(:has(>summary:focus-visible)){box-shadow:0px 0px 0px 3px var(--s-brand)}',
    ),
  )
  // beside a summary ring the own ring is just drawn
  assert.deepEqual(
    marks({ focus: { ...NONE, shadow: RING, summary: { shadow: RING } } }),
    [],
  )
})

test('a layer written after focus that sets summary.shadow takes the ring: open, dark, a width layer and a when decl, each refused where it sets it', () => {
  const taken = (layer: string, where: string, extra = '') =>
    `Its ${layer}.summary.shadow replaces the focus ring ${where}, and the focus outline is removed, so keyboard focus has no mark there; the ring is style.focus.summary.shadow, so remove shadow from ${layer}.summary${extra}, or keep the outline.`
  const a = (layer: string, where: string, extra = '') => [
    ['d', `${layer}.summary.shadow`, taken(layer, where, extra)],
  ]
  assert.deepEqual(
    marks(trigger({ open: { summary: { shadow: 'soft' } } })),
    a('style.open', 'when open'),
  )
  assert.deepEqual(
    marks(trigger({ dark: { summary: { shadow: 'soft' } } })),
    a(
      'style.dark',
      'in the dark scheme',
      ' (a ring in a site colour already has its dark value)',
    ),
  )
  assert.deepEqual(
    marks(trigger({ tablet: { summary: { shadow: 'soft' } } })),
    a('style.tablet', 'on a tablet'),
  )
  assert.deepEqual(
    marks(trigger({ phone: { summary: { shadow: 'soft' } } })),
    a('style.phone', 'on a phone'),
  )
  const doc = inPage({
    ...dt(
      trigger({
        when: [{ state: 'e', is: 'on', decl: { summary: { shadow: 'soft' } } }],
      }),
      { marker: 'none' },
    ),
    state: [{ name: 'e', values: 'on-off', initial: 'off' }],
  } as Node)
  assert.deepEqual(
    said(doc),
    a('style.when[0].decl', 'in a state a `when` rule sets'),
  )
  // layers before focus, and the details' own shadow in any layer, take nothing
  assert.deepEqual(
    marks(
      trigger({
        base: { summary: { shadow: 'soft' } },
        hover: { summary: { shadow: 'soft' } },
      }),
    ),
    [],
  )
  assert.deepEqual(
    marks(
      trigger({
        open: { shadow: 'soft', border: { width: 1, color: 'ink' } },
        dark: { shadow: 'soft' },
        phone: { surface: 'card' },
      }),
    ),
    [],
  )
  // the sentence for dark never sends the author to darkFocus, which has no summary
  for (const m of marks(trigger({ dark: { summary: { shadow: 'soft' } } })))
    assert.ok(!String(m[2]).includes('darkFocus'), String(m[2]))
})

test('the dark scheme of a details: darkFocus holds the outline only, so a dark summary ring is removed, not set again', () => {
  // a dark ring that is replaced, and one that is kept alone
  assert.deepEqual(
    marks({
      focus: { ...NONE, summary: { shadow: RING } },
      dark: { summary: { bg: 'ink', color: 'bg' } },
    }),
    [],
  )
  assert.deepEqual(
    check('details', { darkFocus: { summary: { shadow: RING } } }).problems,
    [
      'style.darkFocus.summary is not allowed: a dark layer of a state changes paint only; set it in style.focus, which applies in dark too',
    ],
  )
})

const CUT = { shape: 'chamfer', size: 12 }
test('a ring that the details itself cuts off is no mark: each key that clips or masks it needs padding as wide as the ring', () => {
  const CLIPS: [string, object][] = [
    ['overflow', { overflow: 'clip' }],
    ['overflow', { overflow: 'scroll-x' }],
    ['overflow', { overflow: 'scroll-y' }],
    ['clip', { clip: 'pill' }],
    ['clip', { clip: 'arch' }],
    ['clampLines', { clampLines: 2 }],
    ['mask', { mask: { edge: 'bottom', strength: 50 } }],
    ['fade', { fade: 'bottom' }],
  ]
  const at = (style: object) => marks(trigger(style)).map(x => x[1])
  for (const [key, decl] of CLIPS) {
    const name = JSON.stringify(decl)
    for (const padding of [undefined, 0, 2, [3, 0, 3, 0], [0, 16, 0, 16]])
      assert.deepEqual(
        at({ base: { ...decl, ...(padding !== undefined && { padding }) } }),
        [`style.base.${key}`],
        `${name} ${JSON.stringify(padding)}`,
      )
    for (const padding of [3, [3, 3, 3, 3], { step: 's' }, { n: 2, unit: '%' }])
      assert.deepEqual(
        at({ base: { ...decl, padding } }),
        [],
        `${name} ${JSON.stringify(padding)}`,
      )
    // the outline kept: as before
    assert.deepEqual(marks({ base: decl }), [])
  }
  // what clips nothing
  for (const base of [{ overflow: 'visible' }, {}])
    assert.deepEqual(at({ base }), [])
  // a circle and a blob can leave the summary out whole, whatever the padding
  for (const clip of ['circle', 'blob'])
    for (const padding of [0, 24, { step: 's' }])
      assert.deepEqual(
        at({ base: { clip, padding } }),
        ['style.base.clip'],
        clip,
      )
  // a cut goes as deep as its size, so the padding has to hold it and the ring
  for (const shape of ['chamfer', 'notch'])
    for (const [padding, ok] of [
      [3, false],
      [14, false],
      [15, true],
    ] as const)
      assert.deepEqual(
        at({ base: { cut: { ...CUT, shape }, padding } }),
        ok ? [] : ['style.base.cut'],
        `${shape} ${padding}`,
      )
  // a round mask leaves no edge to draw in
  assert.deepEqual(
    at({ base: { mask: { edge: 'radial', strength: 50 }, padding: 12 } }),
    ['style.base.mask'],
  )
})

test('the room of a clipped details is read through the layers: a width layer keeps the padding of the wider ones, and a layer that takes the padding away is found', () => {
  const at = (style: object) => marks(trigger(style)).map(x => x[1])
  const clip = { overflow: 'clip' }
  for (const [style, found] of [
    [{ base: { padding: 8 }, phone: clip }, []],
    [{ phone: clip }, ['style.phone.overflow']],
    [{ phone: { ...clip, padding: 8 } }, []],
    [{ tablet: { padding: 8 }, phone: clip }, []],
    [{ base: clip, phone: { padding: 8 } }, ['style.base.overflow']],
    [
      { base: { ...clip, padding: 8 }, phone: { padding: 0 } },
      ['style.base.overflow'],
    ],
    [
      {
        base: { ...clip, padding: 8 },
        phone: { padding: 0, overflow: 'visible' },
      },
      [],
    ],
    [
      { base: { ...clip, padding: 8 }, open: { padding: 0 } },
      ['style.base.overflow'],
    ],
    [{ open: clip }, ['style.open.overflow']],
    [{ phone: { clampLines: 1 } }, ['style.phone.clampLines']],
  ] as [object, string[]][])
    assert.deepEqual(at(style), found, JSON.stringify(style))
})

test('what is said of a summary ring that is cut is true, and the padding it advises is accepted', () => {
  assert.deepEqual(marks(trigger({ base: { overflow: 'clip' } })), [
    [
      'd',
      'style.base.overflow',
      'Its style.base.overflow cuts off the focus ring of its summary, which is drawn outside the summary, and the focus outline is removed, so keyboard focus has no mark; give the details a padding of 3 px or more on every side, in each layer that sets its padding, or remove overflow.',
    ],
  ])
  assert.deepEqual(
    marks(trigger({ base: { mask: { edge: 'radial', strength: 5 } } })).map(
      x => x[2],
    ),
    [
      'Its style.base.mask fades out the edge of the details, where the focus ring of its summary is, and the focus outline is removed, so keyboard focus has no mark; remove mask.',
    ],
  )
  const why = (base: object) => marks(trigger({ base })).map(x => x[2])
  assert.deepEqual(why({ cut: CUT, padding: 3 }), [
    'Its style.base.cut cuts off the focus ring of its summary, which is drawn outside the summary, and the focus outline is removed, so keyboard focus has no mark; give the details a padding of 15 px or more on every side, in each layer that sets its padding, or remove cut.',
  ])
  assert.deepEqual(why({ clip: 'circle', padding: 24 }), [
    'Its style.base.clip can cut off the whole summary with its focus ring, whatever the padding, and the focus outline is removed, so keyboard focus can be left with no mark; remove clip.',
  ])
  // a ring set off to one side needs its room there alone; a blur or a named shadow needs 1 px
  const ring = (shadow: unknown, padding: unknown) =>
    marks({
      base: { overflow: 'clip', padding },
      focus: { ...NONE, summary: { shadow } },
    }).length
  const low = { ...RING[0], spread: 0, y: 4 }
  assert.equal(ring(low, [0, 0, 4, 0]), 0)
  assert.equal(ring(low, [4, 4, 3, 4]), 1)
  assert.equal(ring('soft', 1), 0)
  assert.equal(ring('soft', 0), 1)
  assert.equal(ring([RING[0], { ...low, blur: 6 }], 3), 0)
})

test('a details that is a part of a component is judged as it is used: an override that takes the ring is refused at the instance', () => {
  const card = (style: object, extra: object = {}) =>
    comp(
      'card',
      master([{ ...dt(style, { marker: 'none' }, 'go'), slot: {} } as Node]),
      {
        props: [
          { key: 'look', label: 'Look', type: 'choice', options: ['a', 'b'] },
        ],
        ...extra,
      },
    )
  const used = (c: ReturnType<typeof card>, inst: object = {}) =>
    validateSite(withComps([using(inst)], c), reg).map(p => [p.nodeId, p.path])
  assert.deepEqual(used(card(trigger())), [])
  assert.deepEqual(
    used(card(trigger()), {
      overrides: { go: { style: { open: { summary: { shadow: 'soft' } } } } },
    }),
    [['i1', 'parts.go.style.open.summary.shadow']],
  )
  assert.deepEqual(
    used(card(trigger()), {
      overrides: { go: { style: { dark: { summary: { shadow: 'soft' } } } } },
    }),
    [['i1', 'parts.go.style.dark.summary.shadow']],
  )
  // ...and one that clips the item with no room for the ring
  assert.deepEqual(
    used(card(trigger()), {
      overrides: { go: { style: { base: { overflow: 'clip' } } } },
    }),
    [['i1', 'parts.go.style.base.overflow']],
  )
  // a ring the override draws as nothing
  assert.deepEqual(
    used(card(trigger()), {
      overrides: { go: { style: { focus: { summary: { shadow: ZERO } } } } },
    }),
    [['i1', 'parts.go.style.focus.summary.shadow']],
  )
  // an override that adds the outline removal to a master with no ring is refused at the use
  assert.deepEqual(
    used(card({ hover: { bg: 'line' } }), {
      overrides: { go: { style: { focus: NONE } } },
    }),
    [['i1', 'parts.go.style.focus.outline']],
  )
  // the master alone is judged in its own tree
  assert.ok(
    validateSite(withComps([], card({ focus: NONE })), reg).some(
      p => p.path === 'style.focus.outline',
    ),
  )
})

// --- a surface

test('a surface takes the details as a site does: the icon, the summary rules and the focus layer validate and compile there', () => {
  const doc = surfaceDoc(n('col', 'column', { children: [ACCORDION] }))
  assert.deepEqual(found(doc), [])
  const r = compileSurface(doc, {
    registry: surfaceRegistry(),
    profile: PROFILE,
    links: { page: s => s, file: () => '' },
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  for (const part of [
    '>summary>.s-si{flex:none;color:var(--s-muted);transition-property:transform;transition-duration:200ms;transition-timing-function:cubic-bezier(0.4,0,0.2,1)}@supports (height:1lh){.c2>summary>.s-si{align-self:flex-start;margin-top:max(0px,calc((1lh - 16px) / 2))}}',
    '>summary:where(:hover){text-decoration:underline}',
    '>summary:where(:focus-visible){outline:none;box-shadow:0px 0px 0px 3px var(--s-brand)}',
    '[open], :popover-open)>summary{color:var(--s-ink)}',
  ])
    assert.ok(
      r.css.replace(/\.c\w+/g, '.c2').includes(part),
      `${part}\n${r.css}`,
    )
  const tree = JSON.stringify(r.tree)
  assert.ok(tree.includes('"class":"s-si"'), tree)
  assert.ok(tree.includes('m6 9 6 6 6-6'), tree)
  // the same refusals as a site: a ring-less outline is judged the same way
  const bad = surfaceDoc(
    n('col', 'column', {
      children: [{ ...ACCORDION, style: { focus: NONE } }],
    }),
  )
  assert.deepEqual(
    validateSite(bad, surfaceRegistry(), PROFILE).map(p => [
      p.nodeId,
      p.path,
      p.message,
    ]),
    [['acc', 'style.focus.outline', NO_RING]],
  )
})

// --- a component use is held to the same rules

const NO_MARKER_ICON =
  'Its markerColor has no marker to paint, since its summary icon takes the place of the native marker: give the icon a color, choose a drawn marker (plus, chevron or chevron-end), or remove markerColor.'
const LOOKS = [
  { key: 'look', label: 'Look', type: 'choice', options: ['a', 'b'] },
]
const cardOf = (style: object | undefined, props: object, extra = {}) =>
  comp('card', master([{ ...dt(style, props, 'go'), slot: {} } as Node]), {
    props: LOOKS,
    ...extra,
  } as never)
/** What a use of the card says: [node, path, message]. */
const usedFull = (c: ReturnType<typeof cardOf>, inst: object = {}) =>
  validateSite(withComps([using(inst)], c) as never, reg).map(p => [
    p.nodeId,
    p.path,
    p.message,
  ])
const over = (props?: object, style?: object) => ({
  overrides: {
    go: { ...(props ? { props } : {}), ...(style ? { style } : {}) },
  },
})
const SHAPE_USE =
  'Its change to "go" has a summaryIcon that is not an icon name with an optional size, colour and turn.'

test('an override or a look that passes a bad summaryIcon is refused at the use, with the sentence of the node of its own', () => {
  const master = cardOf(undefined, { marker: 'none' })
  assert.deepEqual(usedFull(master), [])
  assert.deepEqual(
    usedFull(master, over({ summaryIcon: { name: 'chevron-down' } })),
    [],
  )
  for (const bad of [
    { name: 'chevron-down', size: 99 },
    { name: 'chevron-down', turn: false },
    { name: 'chevron-down', extra: 1 },
    { name: 'chevron-down', color: 'red' },
    { size: 16 },
    'chevron-down',
  ])
    assert.deepEqual(
      usedFull(master, over({ summaryIcon: bad })),
      [['i1', 'overrides.go', SHAPE_USE]],
      JSON.stringify(bad),
    )
  assert.deepEqual(
    usedFull(master, over({ summaryIcon: { name: 'no-such-thing' } })),
    [
      [
        'i1',
        'overrides.go',
        'Its change to "go" has a summaryIcon that has a name that is not an icon core or the site has.',
      ],
    ],
  )
  assert.deepEqual(
    usedFull(
      master,
      over({ summaryIcon: { name: 'x', color: { style: 'nope' } } }),
    ),
    [
      [
        'i1',
        'overrides.go',
        'Its change to "go" has a summaryIcon that uses a colour style "nope" the site does not have.',
      ],
    ],
  )
  // a look's patch is held to the same
  const looks = {
    variants: [
      {
        when: { look: 'b' },
        patch: {
          go: { props: { summaryIcon: { name: 'chevron-down', size: 99 } } },
        },
      },
    ],
  }
  assert.deepEqual(usedFull(cardOf(undefined, { marker: 'none' }, looks)), [
    [
      'root',
      'variants.0',
      `A look's change to "go" has a summaryIcon that is not an icon name with an optional size, colour and turn.`,
    ],
  ])
})

test('a markerColor that a use leaves with no marker is refused at the use, in the part it names', () => {
  // the master has no marker, the override adds the colour
  assert.deepEqual(
    usedFull(
      cardOf(undefined, { marker: 'none' }),
      over(undefined, { base: { markerColor: 'brand' } }),
    ),
    [['i1', 'parts.go.style.base.markerColor', NO_MARKER]],
  )
  // the master has the colour, the override takes the marker away
  assert.deepEqual(
    usedFull(
      cardOf({ base: { markerColor: 'brand' } }, { marker: 'chevron' }),
      over({ marker: 'none' }),
    ),
    [['i1', 'parts.go.style.base.markerColor', NO_MARKER]],
  )
  // a look that adds the colour, beside the marker none
  const looks = {
    variants: [
      {
        when: { look: 'b' },
        patch: { go: { style: { hover: { markerColor: 'ink' } } } },
      },
    ],
  }
  const master = cardOf(undefined, { marker: 'none' }, looks)
  assert.deepEqual(usedFull(master, { set: { look: 'b' } }), [
    ['i1', 'parts.go.style.hover.markerColor', NO_MARKER],
  ])
  assert.deepEqual(usedFull(master, { set: { look: 'a' } }), [])
  // an override that adds an icon beside a native marker and a colour
  assert.deepEqual(
    usedFull(
      cardOf({ base: { markerColor: 'brand' } }, { marker: 'default' }),
      over({ summaryIcon: { name: 'plus' } }),
    ),
    [['i1', 'parts.go.style.base.markerColor', NO_MARKER_ICON]],
  )
})

// --- a markerColor with an icon beside the native marker

test('a markerColor beside a summaryIcon and the native marker is refused with a sentence that names the icon; a drawn marker beside an icon takes it', () => {
  const doc = (props: object) =>
    inPage(dt({ base: { markerColor: 'brand' } }, props))
  for (const props of [{}, { marker: 'default' }])
    assert.deepEqual(
      said(doc({ ...props, summaryIcon: { name: 'plus' } })),
      [['d', 'style.base.markerColor', NO_MARKER_ICON]],
      JSON.stringify(props),
    )
  // marker none keeps its own sentence, with or without an icon
  assert.deepEqual(
    said(doc({ marker: 'none', summaryIcon: { name: 'plus' } })),
    [['d', 'style.base.markerColor', NO_MARKER]],
  )
  // each drawn marker beside an icon takes the colour
  for (const marker of ['plus', 'chevron', 'chevron-end'])
    assert.deepEqual(
      said(doc({ marker, summaryIcon: { name: 'plus' } })),
      [],
      marker,
    )
  // no icon: the native marker takes it, as before
  assert.deepEqual(said(doc({ marker: 'default' })), [])
  assert.deepEqual(said(doc({})), [])
})

// --- a dark summary value may not hide a state's

const DARK_SAY = (state: string, k: string, tail = '') =>
  `Its style.dark.summary.${k} hides the style.${state}.summary.${k} in the dark scheme: the dark layer is written after the state layers, and a summary has no dark state layer; remove one of the two${tail}.`
const SITE_COLOUR = (state: string) =>
  ` (a site colour in style.${state}.summary already has its dark value)`

test('style.dark.summary.<k> is refused when hover, focus or open sets the same key, once, naming the first state in write order', () => {
  const at = (style: object) => said(inPage(dt(style, { marker: 'none' })))
  for (const state of ['hover', 'focus', 'open'])
    assert.deepEqual(
      at({
        [state]: { summary: { color: 'brand' } },
        dark: { summary: { color: 'ink' } },
      }),
      [
        [
          'd',
          'style.dark.summary.color',
          DARK_SAY(state, 'color', SITE_COLOUR(state)),
        ],
      ],
      state,
    )
  // bg is a colour, underline is not
  assert.deepEqual(
    at({
      hover: { summary: { bg: 'line' } },
      dark: { summary: { bg: 'ink' } },
    }),
    [
      [
        'd',
        'style.dark.summary.bg',
        DARK_SAY('hover', 'bg', SITE_COLOUR('hover')),
      ],
    ],
  )
  assert.deepEqual(
    at({
      hover: { summary: { underline: true } },
      dark: { summary: { underline: false } },
    }),
    [['d', 'style.dark.summary.underline', DARK_SAY('hover', 'underline')]],
  )
  // the first state, in write order, and one problem per key
  assert.deepEqual(
    at({
      open: { summary: { color: 'brand' } },
      hover: { summary: { color: 'brand' } },
      focus: { summary: { color: 'brand' } },
      dark: { summary: { color: 'ink', bg: 'ink' } },
    }),
    [
      [
        'd',
        'style.dark.summary.color',
        DARK_SAY('hover', 'color', SITE_COLOUR('hover')),
      ],
    ],
  )
  // a different key in dark, base against dark, and a when decl are not part of the rule
  assert.deepEqual(
    at({
      hover: { summary: { color: 'brand' } },
      dark: { summary: { bg: 'ink' } },
    }),
    [],
  )
  assert.deepEqual(
    at({
      base: { summary: { color: 'brand' } },
      dark: { summary: { color: 'ink' } },
    }),
    [],
  )
  assert.deepEqual(
    said({
      ...inPage({
        ...dt(
          {
            when: [
              { state: 'e', is: 'on', decl: { summary: { color: 'brand' } } },
            ],
            dark: { summary: { color: 'ink' } },
          },
          { marker: 'none' },
        ),
        state: [{ name: 'e', values: 'on-off', initial: 'off' }],
      } as Node),
    }),
    [],
  )
})

test('where the ring rule already refuses a dark summary.shadow, this rule stays silent on that key; with no outline removed it is the dark rule that speaks', () => {
  const ring = {
    focus: { ...NONE, summary: { shadow: RING } },
    dark: { summary: { shadow: 'soft' } },
  }
  assert.deepEqual(
    said(inPage(dt(ring, { marker: 'none' }))).map(p => p[1]),
    ['style.dark.summary.shadow'],
  )
  // one problem for the key, and it is the ring's
  assert.ok(
    !said(inPage(dt(ring, { marker: 'none' })))[0]![2]!.includes('hides the'),
  )
  assert.deepEqual(
    said(
      inPage(
        dt(
          {
            hover: { summary: { shadow: 'soft' } },
            dark: { summary: { shadow: 'strong' } },
          },
          { marker: 'none' },
        ),
      ),
    ),
    [['d', 'style.dark.summary.shadow', DARK_SAY('hover', 'shadow')]],
  )
})

test('the same rule is held on what a use composes: an override or a look that adds the dark value is refused at the use', () => {
  const master = cardOf(
    { hover: { summary: { color: 'brand' } } },
    { marker: 'none' },
  )
  assert.deepEqual(usedFull(master), [])
  assert.deepEqual(
    usedFull(master, over(undefined, { dark: { summary: { color: 'ink' } } })),
    [
      [
        'i1',
        'parts.go.style.dark.summary.color',
        DARK_SAY('hover', 'color', SITE_COLOUR('hover')),
      ],
    ],
  )
  const looks = {
    variants: [
      {
        when: { look: 'b' },
        patch: { go: { style: { dark: { summary: { color: 'ink' } } } } },
      },
    ],
  }
  const withLook = cardOf(
    { hover: { summary: { color: 'brand' } } },
    { marker: 'none' },
    looks,
  )
  assert.equal(usedFull(withLook, { set: { look: 'b' } }).length, 1)
  assert.deepEqual(usedFull(withLook, { set: { look: 'a' } }), [])
})

// --- Task 1.39: a summary's gap and transition, and the icon on the first line

const TRANS = { what: 'all', ms: 150, ease: 'smooth' }
const GAP_ROW = (path: string) =>
  `Its ${path}.summary.gap has no row to space: a summary with the native marker or none is not a row. Give the details a summaryIcon or a drawn marker (plus, chevron or chevron-end), or remove gap.`

test('summary takes a gap in the forms of a container’s gap and a transition in the form of a node’s, without opening', () => {
  for (const summary of [
    { gap: 16 },
    { gap: 0 },
    { gap: { step: 'm' } },
    { gap: { n: 5, unit: '%' } },
    { transition: TRANS },
    { transition: { what: 'colour', ms: 0, ease: 'linear', delay: 50 } },
    { gap: 16, transition: TRANS, padding: 8 },
  ])
    assert.deepEqual(
      refusedAt({ base: { summary } }),
      [],
      JSON.stringify(summary),
    )
  for (const bad of [
    { gap: 201 },
    { gap: -1 },
    { gap: 'wide' },
    { transition: { ...TRANS, opening: true } },
    { transition: { what: 'all', ms: 150 } },
    { transition: { ...TRANS, ms: 3000 } },
    { transition: { ...TRANS, ease: 'bouncy' } },
    { transition: 'all' },
  ])
    assert.match(
      refusedAt({ hover: { summary: bad } }).join('|'),
      /^style\.hover\.summary(\.\w+)? has a (value that is not allowed|key it does not take: "\w+"); it takes [^|]/,
      JSON.stringify(bad),
    )
  // the layers that take a summary take its new keys; a dark state layer still refuses the summary
  assert.deepEqual(
    refusedAt({
      focus: { summary: { gap: 8 } },
      dark: { summary: { transition: TRANS } },
      phone: { summary: { gap: 4 } },
    }),
    [],
  )
  assert.equal(refusedAt({ darkHover: { summary: { gap: 8 } } }).length, 1)
})

test('summary.gap and summary.transition write on the summary, the gap after the row’s own default, in the base and hover layers; a document without them is as it was', () => {
  const kit = (summary: object, props: object = {}) =>
    rules(
      dt(
        { base: { summary }, hover: { summary: { gap: 4 } } },
        { marker: 'none', summaryIcon: { name: 'plus' }, ...props },
      ),
    )
  const css = kit({ gap: 16, transition: TRANS })
  // the default gap drops to zero weight so the summary's own gap, written earlier, still wins
  assert.ok(
    css.includes(
      '.c1>summary{gap:16px;transition-property:all;transition-duration:150ms;transition-timing-function:cubic-bezier(0.4,0,0.2,1);transition-delay:0ms}',
    ),
    css,
  )
  assert.ok(
    css.includes(
      '.c1>summary{display:flex;justify-content:space-between;align-items:center}:where(.c1)>summary{gap:.5em}',
    ),
    css,
  )
  assert.ok(css.includes('.c1>summary:where(:hover){gap:4px}'), css)
  assert.ok(
    css.indexOf('.c1>summary{gap:16px') <
      css.indexOf(':where(.c1)>summary{gap:.5em}'),
  )
  // the same kind of rule in a drawn marker's row
  for (const marker of ['plus', 'chevron'])
    assert.ok(
      rules(dt({ base: { summary: { gap: 8 } } }, { marker })).includes(
        ':where(.c1)>summary{gap:.5em}',
      ),
    )
  // no gap anywhere: the default stays inside the row's rule, as before
  assert.ok(
    kit({ padding: 4 }, {}).includes('align-items:center;gap:.5em}') === false,
    'a hover gap still moves the default',
  )
  assert.ok(
    rules(
      dt({ base: { summary: { padding: 4 } } }, { marker: 'plus' }),
    ).includes('align-items:center;gap:.5em}'),
  )
  // the page carries the reduced-motion rule that stops the summary's fade
  assert.ok(
    live(
      inPage(
        dt({ base: { summary: { transition: TRANS } } }, { marker: 'plus' }),
      ),
    ).css.includes(
      '@media (prefers-reduced-motion: reduce){:where(.s-site) *{transition:none!important}}',
    ),
  )
})

test('a summary transition takes the ease curve, as a node’s does', () => {
  const summary = { transition: { what: 'colour', ms: 150, ease: 'ease' } }
  assert.deepEqual(refusedAt({ base: { summary } }), [])
  assert.match(
    rules(dt({ base: { summary } })),
    /\.c1>summary\{[^}]*transition-duration:150ms;transition-timing-function:cubic-bezier\(0\.25,0\.1,0\.25,1\);/,
  )
  assert.ok(JSON.stringify(DECL_SCHEMAS.summary).includes('"ease"]'))
})

test('the summary transition leaves the icon’s turn, the fold’s transition and the details’ own transition as they were', () => {
  const css = rules(
    dt(
      {
        base: {
          transition: { what: 'all', ms: 200, ease: 'smooth', opening: true },
          summary: { transition: TRANS },
        },
      },
      { marker: 'none', markerMs: 200, summaryIcon: ICON },
    ),
  )
  assert.ok(
    css.includes(
      '.c1>summary>.s-si{flex:none;color:var(--s-muted);transition-property:transform;transition-duration:200ms;transition-timing-function:cubic-bezier(0.4,0,0.2,1)}',
    ),
  )
  assert.ok(css.includes('.c1::details-content{display:flow-root;height:0'))
  assert.ok(
    css.includes('.c1{transition-property:all;transition-duration:200ms'),
  )
  assert.ok(
    css.includes(
      '.c1>summary{transition-property:all;transition-duration:150ms',
    ),
  )
})

test('the icon sits on the first line: start-aligned and offset by half the line minus the icon, with the older markers byte for byte as before', () => {
  assert.ok(
    rules(dt(undefined, { marker: 'none', summaryIcon: ICON })).includes(
      '@supports (height:1lh){.c1>summary>.s-si{align-self:flex-start;margin-top:max(0px,calc((1lh - 16px) / 2))}}',
    ),
  )
  assert.ok(
    rules(dt(undefined, { summaryIcon: { name: 'plus' } })).includes(
      'calc((1lh - 1em) / 2)',
    ),
  )
  for (const marker of ['plus', 'chevron', 'chevron-end', 'none'])
    assert.ok(!rules(dt(undefined, { marker })).includes('1lh'), marker)
})

test('a summary gap with no row to space is refused at its own path; an icon or a drawn marker makes the row', () => {
  const style = { base: { summary: { gap: 16 } } }
  for (const props of [{}, { marker: 'none' }, { marker: 'default' }])
    assert.deepEqual(
      said(inPage(dt(style, props))),
      [['d', 'style.base.summary.gap', GAP_ROW('style.base')]],
      JSON.stringify(props),
    )
  for (const props of [
    { marker: 'plus' },
    { marker: 'chevron' },
    { marker: 'chevron-end' },
    { summaryIcon: { name: 'plus' } },
    { marker: 'none', summaryIcon: ICON },
  ])
    assert.deepEqual(said(inPage(dt(style, props))), [], JSON.stringify(props))
  // each layer that sets it is named, a `when` decl too
  assert.deepEqual(
    said(
      inPage(
        dt({
          hover: { summary: { gap: 4 } },
          when: [{ state: 'x', is: 'y', decl: { summary: { gap: 2 } } }],
        }),
      ),
    )
      .map(x => x[1])
      .filter(x => x?.endsWith('gap')),
    ['style.hover.summary.gap', 'style.when[0].decl.summary.gap'],
  )
})

test('a summary gap is held at the use: an override that takes the row away is refused at the instance', () => {
  const master = cardOf({ base: { summary: { gap: 12 } } }, { marker: 'plus' })
  assert.deepEqual(usedFull(master), [])
  assert.deepEqual(usedFull(master, over({ marker: 'chevron' })), [])
  assert.deepEqual(usedFull(master, over({ marker: 'none' })), [
    ['i1', 'parts.go.style.base.summary.gap', GAP_ROW('style.base')],
  ])
})

test('a summary transition does not take the focus mark: the ring on the summary is still the mark, and an outline removed with it passes', () => {
  assert.deepEqual(
    marks(trigger({ base: { summary: { transition: TRANS } } })),
    [],
  )
  assert.deepEqual(
    marks(
      trigger({
        focus: { ...NONE, summary: { shadow: RING, transition: TRANS } },
      }),
    ),
    [],
  )
  // a ring that draws nothing is still refused, a transition beside it or not
  assert.equal(
    marks(trigger({ focus: { ...NONE, summary: { transition: TRANS } } }))
      .length,
    1,
  )
})

test('a surface takes a summary gap and transition as a site does', () => {
  const doc = surfaceDoc(
    n('col', 'column', {
      children: [
        {
          ...ACCORDION,
          style: {
            ...ACCORDION.style,
            base: { summary: { gap: 16, transition: TRANS } },
          },
        } as Node,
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
  assert.ok(r.css.includes('>summary{gap:16px;transition-property:all;'), r.css)
  assert.ok(/:where\(\.c\w+\)>summary\{gap:\.5em\}/.test(r.css), r.css)
})

// --- Task 1.39, fix round 1

const WHAT_SAY = (path: string, what: string) =>
  `Its ${path}.summary.transition.what "${what}" plays nothing: a summary has no transform, opacity or size to change. Use "colour" for its colours, or "paint" or "all" for its colours and its ring.`

test('a summary transition that changes nothing a summary has is refused at its what: transform, opacity and size; colour, paint and all play', () => {
  for (const what of ['colour', 'paint', 'all'])
    assert.deepEqual(
      said(
        inPage(
          dt(
            { hover: { summary: { transition: { ...TRANS, what } } } },
            { marker: 'plus' },
          ),
        ),
      ),
      [],
      what,
    )
  for (const what of ['transform', 'opacity', 'size'])
    assert.deepEqual(
      said(
        inPage(
          dt(
            { phone: { summary: { transition: { ...TRANS, what } } } },
            { marker: 'plus' },
          ),
        ),
      ),
      [
        [
          'd',
          'style.phone.summary.transition.what',
          WHAT_SAY('style.phone', what),
        ],
      ],
      what,
    )
  // held at a use, in an override's style
  const master = cardOf(undefined, { marker: 'plus' })
  assert.deepEqual(
    usedFull(
      master,
      over(undefined, {
        base: { summary: { transition: { ...TRANS, what: 'opacity' } } },
      }),
    ),
    [
      [
        'i1',
        'parts.go.style.base.summary.transition.what',
        WHAT_SAY('style.base', 'opacity'),
      ],
    ],
  )
  // the authoring schema lists the three that play
  const t = (
    DECL_SCHEMAS.summary as {
      properties: Record<string, { properties: { what: { enum: string[] } } }>
    }
  ).properties.transition
  assert.deepEqual(t.properties.what.enum, ['colour', 'paint', 'all'])
})

test('a surface refuses a summary transition that plays nothing as a site does', () => {
  const doc = surfaceDoc(
    n('col', 'column', {
      children: [
        {
          ...ACCORDION,
          style: {
            base: { summary: { transition: { ...TRANS, what: 'size' } } },
          },
        } as unknown as Node,
      ],
    }),
  )
  assert.deepEqual(
    validateSite(doc, surfaceRegistry(), PROFILE).map(p => [p.nodeId, p.path]),
    [['acc', 'style.base.summary.transition.what']],
  )
})

test('a drawn marker beside an icon keeps both centred: the first-line offset is written for the icon alone', () => {
  for (const marker of ['plus', 'chevron'])
    assert.ok(
      !rules(dt(undefined, { marker, summaryIcon: ICON })).includes('1lh'),
      marker,
    )
  assert.ok(
    rules(dt(undefined, { marker: 'none', summaryIcon: ICON })).includes('1lh'),
  )
})

test('every layer a summary takes writes its gap and transition on the summary, each by name', () => {
  const at = (gap: number) => ({ summary: { gap, transition: TRANS } })
  const names = [
    'base',
    'hover',
    'focus',
    'open',
    'dark',
    'tablet',
    'md',
    'sm',
    'phone',
  ]
  const style = {
    ...Object.fromEntries(names.map((k, i) => [k, at(i + 1)])),
    when: [{ state: 'x', is: 'y', decl: at(10) }],
    atWidth: [{ min: 300, decl: at(11) }],
  }
  const css = rules(dt(style, { marker: 'none', summaryIcon: ICON }))
  ;[...names, 'when', 'atWidth'].forEach((k, i) =>
    assert.ok(
      css.includes(`gap:${i + 1}px;transition-property:all`),
      `${k} is missing: ${css}`,
    ),
  )
})

test('an end chevron beside an icon keeps its row centred, and a none-marker icon beside it on one page keeps its own rule, in either order', () => {
  const FIRST = '@supports (height:1lh){.c'
  const one = (marker: string) =>
    rules(dt(undefined, { marker, summaryIcon: ICON }))
  assert.ok(!one('chevron-end').includes('1lh'))
  assert.ok(one('none').includes('1lh'))
  const both = (a: string, b: string) =>
    rules(
      dt(undefined, { marker: a, summaryIcon: ICON }, 'd1'),
      dt(undefined, { marker: b, summaryIcon: ICON }, 'd2'),
    )
  for (const [a, b] of [
    ['none', 'chevron-end'],
    ['chevron-end', 'none'],
  ]) {
    const css = both(a!, b!)
    assert.equal(css.split(FIRST).length - 1, 1, `${a} then ${b}: ${css}`)
  }
})

test('a summary transition with a what that is not one of the choices gets the usual answer, and only transform, opacity and size are told they play nothing', () => {
  const at = (what: string) =>
    said(
      inPage(
        dt(
          { base: { summary: { transition: { ...TRANS, what } } } },
          { marker: 'plus' },
        ),
      ),
    ).map(x => [x[1], String(x[2]).includes('.what "')])
  assert.deepEqual(at('bounce'), [['style.base.summary', false]])
  assert.deepEqual(at('size'), [['style.base.summary.transition.what', true]])
  assert.equal(
    hint('summary').includes('"what":"colour"|"paint"|"all"'),
    true,
    hint('summary'),
  )
})

test('a has entry writes a summary’s gap and transition when its child is there, and nothing when it is not', () => {
  const css = (child: string) =>
    live(
      inPage(
        dt(
          {
            has: [{ child, decl: { summary: { gap: 7, transition: TRANS } } }],
          },
          { marker: 'plus' },
        ),
      ),
    ).css
  assert.ok(
    css('text').includes('gap:7px;transition-property:all'),
    css('text'),
  )
  assert.ok(!css('image').includes('gap:7px'))
  assert.ok(!css('image').includes('transition-duration:150ms'))
})
