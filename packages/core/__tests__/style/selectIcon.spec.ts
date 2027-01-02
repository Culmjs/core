import '../asWritten.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compilePage } from '../../src/compile/index.ts'
import { validateSite } from '../../src/index.ts'
import type { Node, SiteDocument } from '../../src/index.ts'
import { KINDS } from '../../src/document/kinds.ts'
import { found, n, surfaceDoc } from '../surfaceKit.ts'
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
const docOf = (...kids: Node[]): SiteDocument =>
  siteWith([
    { id: 'fm', kind: 'form', name: 'Fm', slot: {}, children: kids } as Node,
  ])
const said = (props: Record<string, unknown>, style?: unknown) =>
  validateSite(docOf(field(props, style)), reg)
    .filter(p => p.nodeId === 'f')
    .map(p => [p.path, p.message])
const SELECT = { input: 'select', options: OPTS }
const NONE = { appearance: 'none' }
const compiled = (f: Node, mode: 'live' | 'edit' = 'live') => {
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
    const end = css.indexOf('}', i)
    if (i === 0 || /[{};,]/.test(css[i - 1]!))
      out.push(css.slice(i + sel.length + 1, end))
    at = end
  }
}
const one = (css: string, sel: string) => {
  const r = rulesFor(css, sel)
  assert.equal(r.length, 1, `${sel}: ${JSON.stringify(r)}\n${css}`)
  return r[0]!
}
const ICON_FIELD = () =>
  field(
    { ...SELECT, icon: 'chevron-down' },
    { base: { ...NONE, mark: { color: '#71717a80', size: 16 } } },
  )
/** The classes of the label, the icon's holder and the control, read from the markup. */
const classesOf = (html: string) => {
  const m =
    /<label class="(c\d+)"[^>]*>Who<span class="(c\d+)"><select[^>]* class="(c\d+)"/.exec(
      html,
    )
  assert.ok(m, html)
  return { row: m[1]!, holder: m[2]!, ctl: m[3]! }
}

// ---- the prop and its refusals

test("a select takes an icon from core's table beside appearance none, and the prop is a field prop of a select only", () => {
  assert.equal(KINDS.field.props.icon!.type, 'text')
  assert.deepEqual(
    said({ ...SELECT, icon: 'chevron-down' }, { base: NONE }),
    [],
  )
  assert.deepEqual(
    said(
      { ...SELECT, icon: 'chevron-down', required: true, value: 'a' },
      { base: NONE },
    ),
    [],
  )
})

test('an icon on any input but a select is refused at props.icon with what to do', () => {
  for (const props of [
    { input: 'text' },
    {},
    { input: 'checkbox' },
    { input: 'switch' },
    { input: 'radio', options: OPTS },
  ])
    assert.deepEqual(
      said({ ...props, icon: 'chevron-down' }, { base: NONE }).filter(
        x => x[0] === 'props.icon',
      ),
      [
        [
          'props.icon',
          'Only a select or a file field takes icon. Remove icon, or make the input one of them.',
        ],
      ],
      JSON.stringify(props),
    )
})

test("an icon that is not one of core's is refused at props.icon, and so is a set:name", () => {
  for (const icon of ['no-such-icon', 'lucide:chevron-down', ''])
    assert.deepEqual(said({ ...SELECT, icon }, { base: NONE }), [
      [
        'props.icon',
        'Its icon is not an icon core has: use a name from its icon table, for example "chevron-down".',
      ],
    ])
  assert.deepEqual(
    said({ ...SELECT, icon: 7 }, { base: NONE }).map(x => x[0]),
    ['props.icon'],
  )
})

test('an icon needs appearance none on the base layer, or the browser draws its own arrow beside it', () => {
  const MSG =
    'Its icon would be drawn beside the browser\'s own arrow or button: set style.base.appearance to "none", or remove icon.'
  assert.deepEqual(said({ ...SELECT, icon: 'chevron-down' }), [
    ['props.icon', MSG],
  ])
  assert.deepEqual(
    said({ ...SELECT, icon: 'chevron-down' }, { base: { bg: 'bg' } }),
    [['props.icon', MSG]],
  )
  // appearance on a layer other than base is its own refusal; the icon still lacks its base
  assert.deepEqual(
    said({ ...SELECT, icon: 'chevron-down' }, { hover: NONE }).map(x => x[0]),
    ['props.icon', 'style.hover.appearance'],
  )
})

test('a select takes appearance none with or without an icon; any other input that is not a tick control is refused in words that name the select', () => {
  assert.deepEqual(said(SELECT, { base: NONE }), [])
  const S =
    'Its appearance applies to a checkbox, radio, switch, range or select field, or to a file field with an icon: remove it, or set input to one of them.'
  for (const input of [undefined, 'text', 'email', 'number'])
    assert.deepEqual(
      said(input ? { input } : {}, { base: NONE }),
      [['style.base.appearance', S]],
      String(input),
    )
})

test("mark is the colour and size of a select's icon: allowed in every layer a tick mark is, and refused on a select with no icon", () => {
  const layers = [
    'base',
    'hover',
    'focus',
    'invalid',
    'dark',
    'md',
    'phone',
  ] as const
  for (const l of layers)
    assert.deepEqual(
      said(
        { ...SELECT, icon: 'chevron-down' },
        {
          base: NONE,
          [l]: { ...(l === 'base' ? NONE : {}), mark: { color: 'ink' } },
        },
      ),
      [],
      l,
    )
  const NEEDS =
    'Its mark is drawn only when the field has an icon: set props.icon, or remove mark.'
  assert.deepEqual(said(SELECT, { base: { ...NONE, mark: { size: 9 } } }), [
    ['style.base.mark', NEEDS],
  ])
  assert.deepEqual(said(SELECT, { focus: { mark: { color: 'ink' } } }), [
    ['style.focus.mark', NEEDS],
  ])
  // a select has no checked state, so a checked mark would be written and never match
  const NO_CHECKED =
    'A select or a file field has no checked state, so its icon has no checked look: remove style.checked.mark.'
  for (const props of [{ ...SELECT, icon: 'chevron-down' }, SELECT])
    assert.deepEqual(
      said(props, { base: NONE, checked: { mark: { color: 'ink' } } }),
      [['style.checked.mark', NO_CHECKED]],
    )
  // a text field says what mark is for
  assert.deepEqual(said({}, { base: { mark: { size: 9 } } }), [
    [
      'style.base.mark',
      'Its mark applies to a checkbox, radio, switch or range field, or to a select or a file field with an icon: remove it, or set input to one of them.',
    ],
  ])
  // the rules of a mark's layers hold on a select as on a tick control
  assert.deepEqual(
    said(
      { ...SELECT, icon: 'chevron-down' },
      { base: NONE, darkHover: { mark: { size: 9 } } },
    ).map(x => x[0]),
    ['style.darkHover.mark.size'],
  )
})

// ---- what it compiles to

test("a select with an icon is the label, a holder of the select and the icon, and the icon is core's chevron svg", () => {
  const r = compiled(ICON_FIELD())
  const { row, holder, ctl } = classesOf(r.html)
  assert.ok(row && holder && ctl)
  assert.match(
    r.html,
    /<span class="c\d+"><select name="name" class="c\d+"><option value=""><\/option><option value="a">Alpha<\/option><option value="b">Beta<\/option><\/select><svg viewBox="0 0 24 24" width="1em" height="1em" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"\/><\/svg><\/span><\/label>/,
  )
})

test('the holder is positioned, the icon sits at the inline end at 16 px and takes no pointer, and the colour and size are the mark', () => {
  const r = compiled(ICON_FIELD())
  const { holder, ctl } = classesOf(r.html)
  assert.equal(
    rulesFor(r.css, `.${holder}`)[0],
    'position:relative;display:flex;align-items:center;color:color-mix(in srgb,var(--s-ink) 50%,var(--s-bg))',
  )
  assert.equal(
    one(r.css, `.${holder}>svg`),
    'position:absolute;inset-inline-end:14px;width:var(--s-mk,16px);height:var(--s-mk,16px);pointer-events:none',
  )
  // the author's mark, written on the holder after its kind rule; the icon takes the colour as currentColor
  assert.deepEqual(rulesFor(r.css, `.${holder}`).slice(1), [
    'color:#71717a80;--s-mk:16px',
  ])
  // the control drops the browser's arrow and leaves room for the icon
  assert.deepEqual(rulesFor(r.css, `.${ctl}`).slice(1), [
    'padding-inline-end:calc(.8em + 14px + var(--s-mk,16px));appearance:none;-webkit-appearance:none',
  ])
})

test('an icon with no mark is 16 px in half ink, and a select with appearance none and no icon is the select alone', () => {
  const r = compiled(field({ ...SELECT, icon: 'chevron-down' }, { base: NONE }))
  const { holder, ctl } = classesOf(r.html)
  assert.equal(rulesFor(r.css, `.${holder}`).length, 1)
  assert.deepEqual(rulesFor(r.css, `.${ctl}`).slice(1), [
    'padding-inline-end:calc(.8em + 14px + var(--s-mk,16px));appearance:none;-webkit-appearance:none',
  ])
  const bare = compiled(field(SELECT, { base: NONE }))
  assert.match(
    bare.html,
    /<label class="c\d+">Who<select name="name" class="(c\d+)"><option value=""><\/option>/,
  )
  assert.ok(!bare.html.includes('<span class='))
  assert.ok(!bare.html.includes('<svg'))
  const [, c] = /<select name="name" class="(c\d+)"/.exec(bare.html)!
  assert.deepEqual(rulesFor(bare.css, `.${c}`).slice(1), [
    'appearance:none;-webkit-appearance:none',
  ])
})

test("a select's paint and states reach the control, and the mark's layers reach the holder in the order of the layers", () => {
  const r = compiled(
    field(
      { ...SELECT, icon: 'chevron-down' },
      {
        base: { ...NONE, bg: '#ffffff', mark: { color: '#111111' } },
        hover: { mark: { color: '#222222' } },
        focus: { mark: { color: '#333333' } },
        invalid: { mark: { color: '#444444' } },
        dark: { mark: { color: '#555555' } },
        disabled: { mark: { color: '#666666' } },
      },
    ),
  )
  const { holder, ctl } = classesOf(r.html)
  assert.ok(
    rulesFor(r.css, `.${ctl}`).some(x =>
      x.includes('background-color:#ffffff'),
    ),
  )
  assert.deepEqual(rulesFor(r.css, `.${holder}:where(:hover)`), [
    'color:#222222',
  ])
  // the holder is never focused or invalid itself: its select inside is
  assert.deepEqual(rulesFor(r.css, `.${holder}:where(:focus-within)`), [
    'color:#333333',
  ])
  assert.deepEqual(
    rulesFor(
      r.css,
      `.${holder}:where(:has(:user-invalid,[aria-invalid=true]))`,
    ),
    ['color:#444444'],
  )
  assert.deepEqual(
    rulesFor(r.css, `:where(.s-site.s-scheme-dark) .${holder}`),
    ['color:#555555'],
  )
  assert.deepEqual(rulesFor(r.css, `.${holder}:where(:has(:disabled))`), [
    'color:#666666',
  ])
  const at = (s: string) => r.css.indexOf(s)
  assert.ok(
    at(`.${holder}:where(:hover)`) < at(`.${holder}:where(:focus-within)`),
  )
  assert.ok(
    at(`.${holder}:where(:focus-within)`) <
      at(`:where(.s-site.s-scheme-dark) .${holder}`),
  )
  assert.ok(
    at(`:where(.s-site.s-scheme-dark) .${holder}`) <
      at(`.${holder}:where(:has(:disabled))`),
  )
})

test('in the editor the select is disabled and the disabled mark follows its marker', () => {
  const r = compiled(
    field(
      { ...SELECT, icon: 'chevron-down', disabled: true },
      { base: NONE, disabled: { mark: { color: '#666666' } } },
    ),
    'edit',
  )
  const { holder } = classesOf(r.html)
  assert.deepEqual(rulesFor(r.css, `.${holder}:where(:has([data-off]))`), [
    'color:#666666',
  ])
})

test("md and sm write a select's icon colour and size on the holder as tablet and phone do, and an atWidth entry writes them in its @container rule", () => {
  const style = {
    base: NONE,
    tablet: { mark: { size: 15 } },
    md: { mark: { color: '#111111' } },
    sm: { mark: { size: 12 } },
    phone: { mark: { color: '#222222' } },
    atWidth: [{ min: 448, decl: { mark: { color: '#abcdef', size: 20 } } }],
  }
  const doc = (f: Node, ...before: Node[]) =>
    siteWith([
      {
        id: 'fm',
        kind: 'form',
        name: 'Fm',
        slot: {},
        style: { base: { queryWidth: true } },
        children: [...before, f],
      } as Node,
    ])
  const saidIn = (d: SiteDocument) =>
    validateSite(d, reg)
      .filter(p => p.nodeId === 'f')
      .map(p => [p.path, p.message])
  const pick = { ...SELECT, icon: 'chevron-down' }
  assert.deepEqual(saidIn(doc(field(pick, style))), [])
  const r = compilePage(doc(field(pick, style)), 'home', {
    registry: reg,
    mode: 'live',
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  const { holder } = classesOf(r.html)
  assert.deepEqual(rulesFor(r.css, `:where(.s-site--live) .${holder}`), [
    '--s-mk:15px',
    'color:#111111',
    '--s-mk:12px',
    'color:#222222',
  ])
  assert.ok(
    r.css.includes(
      `@container s-q (min-width:448px){.${holder}{color:#abcdef;--s-mk:20px}}`,
    ),
    r.css,
  )
  // an entry's mark needs the icon as a layer's does, at the entry's path
  const NEEDS =
    'Its mark is drawn only when the field has an icon: set props.icon, or remove mark.'
  assert.deepEqual(
    saidIn(
      doc(
        field(SELECT, {
          atWidth: [{ min: 448, decl: { mark: { color: 'ink' } } }],
          has: [{ before: 'text', decl: { mark: { color: 'ink' } } }],
        }),
      ),
    ),
    [
      ['style.atWidth[0].decl.mark', NEEDS],
      ['style.has[0].decl.mark', NEEDS],
    ],
  )
})

test('a when layer writes a mark colour on the holder', () => {
  const doc = siteWith([
    {
      id: 'box',
      kind: 'box',
      name: 'b',
      slot: {},
      state: [{ name: 'tone', values: 'on-off', initial: 'off' }],
      children: [
        {
          id: 'fm',
          kind: 'form',
          name: 'Fm',
          slot: {},
          children: [
            field(
              { ...SELECT, icon: 'chevron-down' },
              {
                base: NONE,
                when: [
                  {
                    state: 'tone',
                    is: 'on',
                    decl: { mark: { color: '#abcdef' } },
                  },
                ],
              },
            ),
          ],
        },
      ],
    } as Node,
  ])
  const r = compilePage(doc, 'home', { registry: reg, mode: 'live' })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  const { holder } = classesOf(r.html)
  assert.ok(
    r.css.includes(
      `:where([data-s-tone="on"]) .${holder},.${holder}:where([data-s-tone="on"]){color:#abcdef}`,
    ),
    r.css,
  )
})

test('a document with no icon compiles a select exactly as before: no holder, no icon rule, no padding', () => {
  const r = compiled(field(SELECT))
  assert.ok(!r.html.includes('<span'))
  assert.ok(!r.css.includes('inset-inline-end:14px'))
  assert.ok(!r.css.includes('padding-inline-end:calc(.8em + 14px'))
  assert.match(
    r.html,
    /<label class="c\d+">Who<select name="name" class="c\d+">/,
  )
})

// ---- a surface

test('a surface takes a select with an icon', () => {
  const doc = surfaceDoc(
    n('fm', 'form', {
      children: [
        n('f', 'field', {
          props: { name: 'name', label: 'N', ...SELECT, icon: 'chevron-down' },
          style: { base: NONE },
        }),
      ],
    }),
  )
  assert.deepEqual(found(doc), [])
})

// wave 4 seam 3: 1.29's option groups with 1.6's icon and 1.7's field paint
test("a grouped select keeps its icon holder and its paint: the optgroups sit inside the select in the holder, the icon after it, and the control's fill, border and corners are the same as an ungrouped select's", () => {
  const GROUPED = [
    { value: 'a', label: 'Alpha', group: 'Greek' },
    { value: 'b', label: 'Beta', group: 'Greek' },
    { value: 'z', label: 'Zed' },
  ]
  const paint = {
    ...NONE,
    mark: { color: '#71717a80', size: 16 },
    bg: 'bg',
    border: { width: 1, color: 'line' },
    radius: 8,
    padding: [4, 32, 4, 12],
  }
  const grouped = field(
    { ...SELECT, options: GROUPED, icon: 'chevron-down', value: 'b' },
    { base: paint, hover: { bg: 'brand' } },
  )
  assert.deepEqual(said(grouped.props!, grouped.style), [])
  const g = compiled(grouped)
  const plain = compiled(
    field(
      { ...SELECT, icon: 'chevron-down' },
      { base: paint, hover: { bg: 'brand' } },
    ),
  )
  const gc = classesOf(g.html)
  const pc = classesOf(plain.html)
  assert.match(
    g.html,
    new RegExp(
      `<span class="${gc.holder}"><select[^>]* class="${gc.ctl}"><option value=""></option><optgroup label="Greek"><option value="a">Alpha</option><option value="b" selected="">Beta</option></optgroup><option value="z">Zed</option></select><svg`,
    ),
  )
  // the same rules on the control and the holder as the ungrouped select: the groups add no css
  assert.deepEqual(
    rulesFor(g.css, `.${gc.ctl}`),
    rulesFor(plain.css, `.${pc.ctl}`),
  )
  assert.deepEqual(
    rulesFor(g.css, `.${gc.ctl}:where(:hover)`),
    rulesFor(plain.css, `.${pc.ctl}:where(:hover)`),
  )
  assert.deepEqual(
    rulesFor(g.css, `.${gc.holder}`),
    rulesFor(plain.css, `.${pc.holder}`),
  )
  assert.ok(!g.css.includes('optgroup'), g.css)
})
