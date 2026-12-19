import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compilePage, compileSurface } from '../../src/compile/index.ts'
import { validateSite } from '../../src/index.ts'
import type { Node, SiteDocument } from '../../src/index.ts'
import { KINDS } from '../../src/document/kinds.ts'
import {
  found,
  n,
  PROFILE,
  surfaceDoc,
  surfaceRegistry,
} from '../surfaceKit.ts'
import { sampleRegistry, siteWith } from '../kit.ts'

const reg = sampleRegistry()
const OPTS = [
  { value: 'a', label: 'Alpha' },
  { value: 'b', label: 'Beta' },
]
const field = (props: Record<string, unknown>, style?: unknown): Node =>
  ({
    id: 'f',
    kind: 'field',
    name: 'F',
    slot: {},
    props: { name: 'name', label: 'Who', ...props },
    ...(style ? { style } : {}),
  }) as Node
const docOf = (f: Node): SiteDocument =>
  siteWith([{ id: 'fm', kind: 'form', name: 'Fm', slot: {}, children: [f] }])
const said = (props: Record<string, unknown>, style?: unknown) =>
  validateSite(docOf(field(props, style)), reg)
    .filter(p => p.nodeId === 'f')
    .map(p => [p.path, p.message])
const compiled = (f: Node, mode: 'live' | 'edit' | 'measure' = 'live') => {
  const r = compilePage(docOf(f), 'home', { registry: reg, mode })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r
}
/** The declarations of every rule whose whole selector is `sel`, in the order they are written. */
const rulesFor = (css: string, sel: string): string[] => {
  const out: string[] = []
  let at = 0
  for (;;) {
    const i = css.indexOf(`${sel}{`, at)
    if (i < 0) return out
    const ok = i === 0 || /[{};,]/.test(css[i - 1]!)
    const end = css.indexOf('}', i)
    if (ok) out.push(css.slice(i + sel.length + 1, end))
    at = end
  }
}
/** The classes of the label, the control and (a select with an icon) its holder, read from the markup. */
const classesOf = (html: string) => {
  const [, label] = /<label class="(c\d+)"[^>]*>Who/.exec(html)!
  const [, ctl] = /<(?:input|select|textarea)[^>]* class="([\w -]+)"/.exec(
    html,
  )!
  const holder = /<span class="(c\d+)"><select/.exec(html)?.[1]
  return { label: label!, ctl: ctl!, holder }
}
const SELECT = { input: 'select', options: OPTS }
const KINDS_OF_TEXT: Record<string, unknown>[] = [
  {},
  { input: 'email' },
  { input: 'number' },
  { name: 'message' },
  SELECT,
  { input: 'range' },
]

// ---- gap: the label-to-control gap of a text field, a textarea and a select

test('a field gap is the space between its label and its control: the label is the column, its words and the control are its two items', () => {
  for (const props of [{}, { name: 'message' }, SELECT]) {
    const { css, html } = compiled(field(props, { base: { gap: 12 } }))
    const { label, ctl } = classesOf(html)
    // the column is the label, the words come first and the control second, so its gap is the one between them
    assert.ok(rulesFor(css, `.${label}`)[0]!.includes('flex-direction:column'))
    assert.ok(rulesFor(css, `.${label}`).some(r => r.includes('gap:12px')))
    assert.ok(
      new RegExp(`<label class="${label}">Who<(?:input|textarea|select)`).test(
        html,
      ),
      html,
    )
    assert.equal(
      rulesFor(css, `.${ctl}`).some(r => r.includes('gap:')),
      false,
    )
  }
  // with an icon the holder is the second item, so the gap is still the label's
  const { css, html } = compiled(
    field(
      { ...SELECT, icon: 'chevron-down' },
      { base: { gap: 12, appearance: 'none' } },
    ),
  )
  const { label, holder } = classesOf(html)
  assert.ok(holder)
  assert.ok(rulesFor(css, `.${label}`).some(r => r.includes('gap:12px')))
  assert.equal(
    rulesFor(css, `.${holder}`).some(r => r.includes('gap:')),
    false,
  )
})

// ---- direction: validation

test('direction is a key of a field: row or column on the base and width layers of a text, number, message, select or range field', () => {
  assert.ok(KINDS.field.styles.includes('direction'))
  for (const props of KINDS_OF_TEXT)
    for (const layer of ['base', 'tablet', 'md', 'sm', 'phone'])
      assert.deepEqual(
        said(props, { [layer]: { direction: 'row' } }),
        [],
        `${JSON.stringify(props)} ${layer}`,
      )
  assert.deepEqual(said({}, { base: { direction: 'column' } }), [])
  const bad = said({}, { base: { direction: 'diagonal' } })
  assert.deepEqual(
    bad.map(x => x[0]),
    ['style.base.direction'],
  )
  assert.match(
    bad[0]![1]!,
    /^Its style\.base\.direction has a value that is not allowed; it takes /,
  )
})

test('direction on a checkbox, radio or switch is refused at its path: their label is beside the control already or is a legend', () => {
  for (const props of [
    { input: 'checkbox' },
    { input: 'radio', options: OPTS },
    { input: 'switch' },
  ])
    assert.deepEqual(
      said(props, {
        base: { direction: 'row' },
        phone: { direction: 'column' },
      }),
      [
        [
          'style.base.direction',
          'Its direction applies to a field whose label sits above its control (text, number, date, message, select or range): remove it, or change the input.',
        ],
        [
          'style.phone.direction',
          'Its direction applies to a field whose label sits above its control (text, number, date, message, select or range): remove it, or change the input.',
        ],
      ],
      JSON.stringify(props),
    )
})

test('direction is refused in a state layer, a when layer and an atWidth layer, in a sentence that says where it goes', () => {
  const where = (path: string) => [
    path,
    `Its direction applies on the base layer and the width layers (tablet, md, sm, phone) only: a field changes direction with the width, not with a state.`,
  ]
  assert.deepEqual(
    // the page holds no state "tab": that refusal is not this test's
    said(
      {},
      {
        hover: { direction: 'row' },
        focus: { direction: 'row' },
        checked: { direction: 'row' },
        invalid: { direction: 'row' },
        dark: { direction: 'row' },
        when: [{ state: 'tab', is: 'a', decl: { direction: 'row' } }],
        atWidth: [{ min: 900, decl: { direction: 'row' } }],
      },
    ).filter(x => x[0] !== 'style.when'),
    [
      where('style.hover.direction'),
      where('style.focus.direction'),
      where('style.checked.direction'),
      where('style.invalid.direction'),
      where('style.dark.direction'),
      where('style.when[0].decl.direction'),
      where('style.atWidth[0].decl.direction'),
    ],
  )
  // the dark layers of a state and the disabled layer already refuse it, as they refuse any layout key
  for (const layer of ['darkHover', 'darkFocus', 'disabled'])
    assert.equal(
      said({}, { [layer]: { direction: 'row' } }).length > 0,
      true,
      layer,
    )
})

// ---- direction: what is compiled

test('a row field puts the label beside the control: the label is a row centred on the control, the control takes what is left', () => {
  for (const props of KINDS_OF_TEXT) {
    const { css, html } = compiled(field(props, { base: { direction: 'row' } }))
    const { label, ctl } = classesOf(html)
    // the label stays the one <label> that wraps the words and the control, so a click on the words focuses the control natively
    assert.match(html, new RegExp(`<label class="${label}">Who<`))
    assert.deepEqual(
      rulesFor(css, `.${label}`).slice(-1),
      ['min-width:0;flex-direction:row;align-items:center'],
      JSON.stringify(props),
    )
    // the control takes the width the words leave: from no width of its own, so the words are never shortened
    assert.ok(
      rulesFor(css, `.${ctl}`).some(r => r.includes('flex:1 1 0%')),
      JSON.stringify(props),
    )
  }
})

test("a range field's own input width is kept in a row: the control keeps it beside the words and does not grow", () => {
  const { css, html } = compiled(
    field(
      { input: 'range' },
      { base: { direction: 'row', input: { width: 40 } } },
    ),
  )
  const { ctl } = classesOf(html)
  const rules = rulesFor(css, `.${ctl}`)
  assert.ok(
    rules.some(r => r.includes('width:40px')),
    rules.join('|'),
  )
  assert.ok(
    rules.some(r => r.includes('flex:0 0 auto')),
    rules.join('|'),
  )
  assert.equal(
    rules.some(r => r.includes('flex:1 1 0%')),
    false,
  )
})

// the flex written in each layer is the one that layer's cascade needs: a width set only in a narrower or a state layer does not reach the layers it does not apply to
const flexRules = (style: Record<string, unknown>) => {
  const { css, html } = compiled(field({ input: 'range' }, style))
  const { ctl } = classesOf(html)
  // a width layer's rule is written as `:where(.s-site--live) .cN{...}`, so match the class itself
  return [...css.matchAll(new RegExp(`\\.${ctl}\\{([^}]*)\\}`, 'g'))]
    .map(m => m[1]!)
    .filter(r => r.includes('flex:'))
}

test("a row range field whose input width is set only in the phone layer keeps flex 1 1 0% at base and takes the width's flex in the phone layer", () => {
  const rules = flexRules({
    base: { direction: 'row' },
    phone: { input: { width: 40 } },
  })
  assert.ok(
    rules.some(r => r.includes('flex:1 1 0%') && !r.includes('width:40px')),
    rules.join('|'),
  )
  assert.ok(
    rules.some(r => r.includes('flex:0 0 auto') && r.includes('width:40px')),
    rules.join('|'),
  )
  assert.equal(
    rules.filter(r => r.includes('flex:0 0 auto')).length,
    1,
    rules.join('|'),
  )
})

test('a row range field whose input width is set only in the hover layer keeps flex 1 1 0% and no flex 0 0 auto', () => {
  const rules = flexRules({
    base: { direction: 'row' },
    hover: { input: { width: 40 } },
  })
  assert.ok(
    rules.some(r => r.includes('flex:1 1 0%')),
    rules.join('|'),
  )
  assert.equal(
    rules.some(r => r.includes('flex:0 0 auto')),
    false,
    rules.join('|'),
  )
})

test('a width set at base reaches a later layer that says row again, and one that says column goes back to flex 0 1 auto', () => {
  const rules = flexRules({
    base: { input: { width: 40 } },
    md: { direction: 'row' },
    phone: { direction: 'column' },
  })
  assert.ok(
    rules.some(r => r.includes('flex:0 0 auto')),
    rules.join('|'),
  )
  assert.ok(
    rules.some(r => r.includes('flex:0 1 auto')),
    rules.join('|'),
  )
  assert.equal(
    rules.some(r => r.includes('flex:1 1 0%')),
    false,
    rules.join('|'),
  )
})

test("a select with an icon puts the flex rule on its holder, which is the label's second item", () => {
  const { css, html } = compiled(
    field(
      { ...SELECT, icon: 'chevron-down' },
      { base: { direction: 'row', appearance: 'none' } },
    ),
  )
  const { holder, ctl } = classesOf(html)
  assert.ok(holder)
  assert.ok(rulesFor(css, `.${holder}`).some(r => r.includes('flex:1 1 0%')))
  assert.equal(
    rulesFor(css, `.${ctl}`).some(r => r.includes('flex:1 1 0%')),
    false,
  )
})

test("a width layer changes the direction back: column restores the stacked label and the control's own size", () => {
  const { css, html } = compiled(
    field(
      {},
      {
        base: { direction: 'row', gap: 8 },
        phone: { direction: 'column' },
      },
    ),
  )
  const { label, ctl } = classesOf(html)
  // base is a row; the phone layer sets it back, in the media block of the phone
  assert.ok(
    rulesFor(css, `.${label}`).some(r =>
      r.includes('gap:8px;flex-direction:row;align-items:center'),
    ),
  )
  assert.ok(rulesFor(css, `.${ctl}`).includes('flex:1 1 0%'))
  const phone = css.slice(css.indexOf('@media (max-width: 600px)'))
  assert.ok(
    phone.includes(
      `:where(.s-site--live) .${label}{flex-direction:column;align-items:normal}`,
    ),
    phone,
  )
  assert.ok(
    phone.includes(`:where(.s-site--live) .${ctl}{flex:0 1 auto}`),
    phone,
  )
})

test('the same rules are written in the editor and for a measure', () => {
  for (const mode of ['edit', 'measure'] as const) {
    const { css, html } = compiled(
      field({}, { base: { direction: 'row' } }),
      mode,
    )
    const { label, ctl } = classesOf(html)
    assert.ok(
      rulesFor(css, `.${label}`).some(r => r.includes('flex-direction:row')),
      mode,
    )
    assert.ok(rulesFor(css, `.${ctl}`).some(r => r.includes('flex:1 1 0%')))
  }
})

test('a field with no direction compiles as before: no flex, no alignment', () => {
  for (const props of KINDS_OF_TEXT) {
    const { css, html } = compiled(field(props, { base: { gap: 8 } }))
    const { label, ctl } = classesOf(html)
    assert.equal(
      rulesFor(css, `.${label}`).some(r => r.includes('align-items')),
      false,
    )
    assert.equal(css.includes('flex:1 1 0%'), false)
    assert.equal(
      rulesFor(css, `.${ctl}`).some(r => r.includes('flex:')),
      false,
    )
  }
})

// ---- a surface

test('a surface takes direction on a text field exactly as a site does, and refuses nothing for it', () => {
  const doc = surfaceDoc(
    n('fm', 'form', {
      children: [
        n('f', 'field', {
          props: { name: 'name', label: 'Who' },
          style: { base: { direction: 'row', gap: 8 } },
        }),
      ],
    }),
  )
  assert.deepEqual(found(doc), [])
  assert.deepEqual(
    validateSite(doc, surfaceRegistry(), PROFILE).map(p => p.message),
    [],
  )
  const r = compileSurface(doc, {
    registry: surfaceRegistry(),
    profile: PROFILE,
    links: { page: s => s, file: () => '' },
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  assert.match(r.css, /flex-direction:row;align-items:center/)
  assert.match(r.css, /flex:1 1 0%/)
})
