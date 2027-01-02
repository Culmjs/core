import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compilePage, compileSurface } from '../../src/compile/index.ts'
import { toolPlans, validateSite } from '../../src/index.ts'
import type { Node, SiteDocument } from '../../src/index.ts'
import { DARK_STATE_STYLES, KINDS } from '../../src/document/kinds.ts'
import { checkStyle } from '../../src/style/decl.ts'
import {
  found,
  n,
  PROFILE,
  surfaceDoc,
  surfaceRegistry,
} from '../surfaceKit.ts'
import { sampleRegistry, siteWith } from '../kit.ts'
import { comp, master, using, withComps } from '../validate/helpers.ts'

const reg = sampleRegistry()
const OPTS = [
  { value: 'a', label: 'Alpha' },
  { value: 'b b', label: 'Beta' },
]
const RING = { x: 0, y: 0, blur: 0, spread: 3, color: '#3b82f680' }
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
const compiled = (f: Node, mode: 'live' | 'edit' = 'live') => {
  const r = compilePage(docOf(f), 'home', { registry: reg, mode })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r
}
/** The tags of `name` the field writes: the form's own hidden input and trap are no control of it. */
const tagsOf = (html: string, name: string) =>
  (html.match(new RegExp(`<${name}\\b[^>]*>`, 'g')) ?? []).filter(
    t => !t.includes('type="hidden"') && !t.includes('name="website"'),
  )
const tagOf = (html: string, name: string) => tagsOf(html, name)[0]!

// ---- the props

test('disabled is a switch beside required on every input, and a value that is not a switch is refused at props.disabled', () => {
  for (const props of [
    {},
    { input: 'email', required: true },
    { input: 'checkbox' },
    { input: 'radio', options: OPTS },
    { input: 'select', options: OPTS, required: true },
    { name: 'message' },
  ])
    assert.deepEqual(
      said({ ...props, disabled: true }),
      [],
      JSON.stringify(props),
    )
  assert.deepEqual(
    said({ disabled: 'yes' }).map(x => x[0]),
    ['props.disabled'],
  )
})

test('checked is accepted on a checkbox and a switch only, and every other input is refused at props.checked with the prop to use', () => {
  assert.deepEqual(said({ input: 'checkbox', checked: true }), [])
  assert.deepEqual(said({ input: 'checkbox', checked: false }), [])
  assert.deepEqual(said({ input: 'switch', checked: true }), [])
  const RADIO =
    'A radio or a select field names the choice it starts with in value, not checked: use value, and remove checked.'
  const OTHER =
    'Only a checkbox or a switch field takes checked. Remove checked, or make the input a checkbox or a switch.'
  for (const [props, message] of [
    [{ input: 'radio', options: OPTS }, RADIO],
    [{ input: 'select', options: OPTS }, RADIO],
    [{}, OTHER],
    [{ input: 'text' }, OTHER],
    [{ input: 'email' }, OTHER],
    [{ input: 'number' }, OTHER],
  ] as const)
    assert.deepEqual(
      said({ ...props, checked: true }),
      [['props.checked', message]],
      JSON.stringify(props),
    )
  assert.deepEqual(
    said({ input: 'checkbox', checked: 'yes' }).map(x => x[0]),
    ['props.checked'],
  )
})

test('value is the choice a radio or a select starts with: one of its options, and anything else is refused at props.value', () => {
  for (const input of ['radio', 'select'])
    for (const value of ['a', 'b b'])
      assert.deepEqual(said({ input, options: OPTS, value }), [], input + value)
  const NOT =
    'Its value is not one of its options. It takes one of: "a", "b b".'
  for (const input of ['radio', 'select'])
    for (const value of ['c', '', 'A'])
      assert.deepEqual(
        said({ input, options: OPTS, value }),
        [['props.value', NOT]],
        `${input} ${JSON.stringify(value)}`,
      )
  const OTHER =
    'A password, a checkbox or a switch field takes no value. Remove value, or for a checkbox or a switch use checked.'
  for (const input of ['checkbox', 'switch', 'password'])
    assert.deepEqual(
      said({ input, value: 'a' }),
      [['props.value', OTHER]],
      input,
    )
  // a value of another type is the type's own refusal
  assert.deepEqual(
    said({ input: 'radio', options: OPTS, value: 3 }).map(x => x[0]),
    ['props.value'],
  )
  // a long list is cut, so the sentence stays short
  const many = Array.from({ length: 30 }, (_, i) => ({
    value: `v${i}`,
    label: `V${i}`,
  }))
  const [[, long]] = said({ input: 'select', options: many, value: 'zz' })
  assert.ok(String(long).endsWith('"v9", and 20 more.'), String(long))
})

test('value is the text a text input starts with: accepted on text, email, search, number, date and a message, refused on a password, checkbox and switch', () => {
  for (const props of [
    {},
    { input: 'text' },
    { input: 'email' },
    { input: 'search' },
    { input: 'number' },
    { name: 'message' },
    { name: 'email' },
  ])
    assert.deepEqual(said({ ...props, value: '12' }), [], JSON.stringify(props))
  assert.deepEqual(said({ input: 'date', value: '2026-12-17' }), [])
  assert.deepEqual(said({ value: 'x'.repeat(500) }), [])
  assert.deepEqual(said({ value: 'x'.repeat(501) }), [
    [
      'props.value',
      'Its value is longer than 500 characters: only a message field starts with more, up to 5,000.',
    ],
  ])
  // a message shows a long answer back
  assert.deepEqual(said({ name: 'message', value: 'x'.repeat(5000) }), [])
  assert.deepEqual(said({ name: 'message', value: 'x'.repeat(5001) }), [
    ['props.value', 'Its value has 5001 characters; it takes 5000 at most.'],
  ])
  assert.deepEqual(said({ value: '' }), [])
})

test('a text input takes value as text, a number input as the text of a number and a date input as a day, and each bad one is told what to write', () => {
  const TEXT =
    'A text, email, search, number, date, time or message field takes value as text, what it starts with: write it in quotes.'
  for (const props of [
    {},
    { input: 'text' },
    { input: 'email' },
    { input: 'search' },
    { input: 'number' },
    { input: 'date' },
  ])
    assert.deepEqual(
      said({ ...props, value: 3 }),
      [['props.value', TEXT]],
      JSON.stringify(props),
    )
  for (const value of [
    'abc',
    ' ',
    '1e999',
    '0x10',
    '+3',
    ' 3 ',
    '5.',
    '1,5',
    '.',
  ])
    assert.deepEqual(said({ input: 'number', value }), [
      [
        'props.value',
        'Its value is not a number: a number field starts with a number written as text, for example "3.5".',
      ],
    ])
  // an empty text is an empty field
  assert.deepEqual(said({ input: 'date', value: '' }), [])
  for (const value of ['', '3.5', '-2', '0', '1e3', '.5', '-0', '1E-2'])
    assert.deepEqual(said({ input: 'number', value }), [])
  for (const value of ['today', '2026-13-01', '2026-2-3'])
    assert.deepEqual(said({ input: 'date', value }), [
      [
        'props.value',
        'Its value is not a day: a date field starts on a day written YYYY-MM-DD, for example "2026-12-17".',
      ],
    ])
})

// ---- the attributes

test('a text field writes its value as the value attribute, a textarea as its content, and a field with no value is written as it was', () => {
  const at = (props: Record<string, unknown>, tag: string) =>
    tagOf(compiled(field({ ...props, key: 'k' })).html, tag).replace(
      / class="\w+"/,
      '',
    )
  assert.equal(
    at({ value: 'Pedro Duarte' }, 'input'),
    '<input name="name" data-key="k" value="Pedro Duarte" autocomplete="name">',
  )
  assert.equal(
    at({ input: 'email', value: 'a@b.co' }, 'input'),
    '<input name="name" data-key="k" type="email" value="a@b.co" autocomplete="email">',
  )
  assert.equal(
    at({ input: 'date', value: '2026-12-17' }, 'input'),
    '<input name="name" data-key="k" type="date" value="2026-12-17">',
  )
  // a text that could close or open a tag is written as text
  assert.equal(
    at({ value: '"><b>&' }, 'input'),
    '<input name="name" data-key="k" value="&quot;&gt;&lt;b&gt;&amp;" autocomplete="name">',
  )
  const area = (value: string) =>
    compiled(field({ name: 'message', value })).html.match(
      /<textarea[^>]*>([\s\S]*?)<\/textarea>/,
    )![1]
  assert.equal(area('a <b> & c'), 'a &lt;b&gt; &amp; c')
  // the parser drops one newline straight after <textarea>, so a text that starts with one is written with one more
  assert.equal(area('\nabc'), '\n\nabc')
  assert.equal(
    at({ input: 'email' }, 'input'),
    '<input name="name" data-key="k" type="email" autocomplete="email">',
  )
  // a disabled field shows its text; the editor, which disables every control, shows it too
  assert.match(
    tagOf(compiled(field({ value: 'v', disabled: true })).html, 'input'),
    / disabled="" [^>]*value="v"/,
  )
  assert.match(
    tagOf(compiled(field({ value: 'v' }), 'edit').html, 'input'),
    / disabled="" [^>]*value="v"/,
  )
})

test('the starting text of a field is drawn on a surface as on a site', () => {
  const on = (value: string) =>
    surfaceDoc(
      n('fm', 'form', {
        children: [
          n('f', 'field', { props: { name: 'name', label: 'Who', value } }),
          n('go', 'button', { props: { label: 'Go' } }),
        ],
      }),
    )
  const draw = (value: string) => {
    const doc = on(value)
    assert.deepEqual(found(doc), [])
    const r = compileSurface(doc, {
      registry: surfaceRegistry(),
      profile: PROFILE,
      links: { page: s => s, file: () => '' },
    })
    assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
    return JSON.stringify(r.tree)
  }
  assert.match(draw('Pedro'), /"value":"Pedro"/)
  assert.match(draw('Ada'), /"value":"Ada"/)
  assert.doesNotMatch(draw('Ada'), /Pedro/)
})

test('wave 5: a value meets a range, option groups and a row field: a range starts at a number, a select at a grouped option, and a row field writes its value on the control beside its words', () => {
  // 1.7 range: a number, written as the input's value; text is told to drop the quotes
  assert.deepEqual(said({ input: 'range', min: 0, max: 10, value: 4 }), [])
  assert.match(
    tagOf(
      compiled(field({ input: 'range', min: 0, max: 10, value: 4 })).html,
      'input',
    ),
    / type="range" [^>]*value="4"/,
  )
  assert.deepEqual(said({ input: 'range', value: '4' }), [
    [
      'props.value',
      'A range field takes value as a number, the position it starts at: write it without quotes, for example 50.',
    ],
  ])
  // 1.29 option groups: the value names an option inside a group, and that option is the chosen one in its optgroup
  const GROUPED = [
    { value: 'a', label: 'Alpha', group: 'Greek' },
    { value: 'b', label: 'Beta', group: 'Greek' },
    { value: 'z', label: 'Zed' },
  ]
  assert.deepEqual(said({ input: 'select', options: GROUPED, value: 'b' }), [])
  assert.equal(
    /<select [^>]*>(.*?)<\/select>/.exec(
      compiled(field({ input: 'select', options: GROUPED, value: 'b' })).html,
    )![1],
    '<option value=""></option><optgroup label="Greek"><option value="a">Alpha</option><option value="b" selected="">Beta</option></optgroup><option value="z">Zed</option>',
  )
  assert.deepEqual(said({ input: 'select', options: GROUPED, value: 'q' }), [
    [
      'props.value',
      'Its value is not one of its options. It takes one of: "a", "b", "z".',
    ],
  ])
  // 1.24 row field: the value is the control's, beside the words
  const row = { base: { direction: 'row', gap: 8 } }
  assert.deepEqual(said({ value: 'Pedro Duarte', key: 'k' }, row), [])
  const r = compiled(field({ value: 'Pedro Duarte', key: 'k' }, row))
  assert.match(tagOf(r.html, 'input'), / value="Pedro Duarte"/)
  assert.match(r.css, /flex-direction:row;align-items:center/)
  assert.deepEqual(
    said({ input: 'range', value: 30, key: 'k' }, row),
    [],
    'a row range field starts at its number too',
  )
})

test('a disabled field writes the attribute on its control: the input, the textarea, the select, and every radio of a group', () => {
  const at = (props: Record<string, unknown>, tag: string) =>
    tagOf(compiled(field({ ...props, key: 'k', disabled: true })).html, tag)
  assert.equal(
    at({ input: 'email', required: true }, 'input').replace(/ class="\w+"/, ''),
    '<input name="name" required="" disabled="" data-key="k" type="email" autocomplete="email">',
  )
  assert.match(
    at({ name: 'message' }, 'textarea'),
    /<textarea[^>]* disabled=""/,
  )
  assert.match(at({ input: 'select', options: OPTS }, 'select'), / disabled=""/)
  assert.match(at({ input: 'checkbox' }, 'input'), / disabled="" /)
  const radios = tagsOf(
    compiled(field({ input: 'radio', options: OPTS, key: 'k', disabled: true }))
      .html,
    'input',
  )
  assert.equal(radios.length, 2)
  for (const r of radios) assert.match(r, / disabled="" data-key="k" /)
  // off writes nothing
  assert.ok(
    !compiled(field({ disabled: false })).html.includes('disabled'),
    'disabled: false',
  )
  assert.ok(!compiled(field({})).html.includes('disabled'))
})

test('checked writes the attribute on a checkbox, and value on a radio or a select writes it on the chosen option and on no other', () => {
  assert.match(
    tagOf(compiled(field({ input: 'checkbox', checked: true })).html, 'input'),
    /<input name="name" class="\w+" type="checkbox" checked="">/,
  )
  assert.ok(
    !compiled(field({ input: 'checkbox', checked: false })).html.includes(
      'checked',
    ),
  )
  assert.ok(!compiled(field({ input: 'checkbox' })).html.includes('checked'))
  const radio = compiled(
    field({ input: 'radio', options: OPTS, value: 'b b', key: 'k' }),
  ).html
  assert.deepEqual(
    tagsOf(radio, 'input').map(r => /checked/.test(r)),
    [false, true],
  )
  assert.match(radio, /type="radio" value="b b" checked="">Beta/)
  const select = compiled(
    field({ input: 'select', options: OPTS, value: 'a', placeholder: 'Pick' }),
  ).html
  assert.equal(
    /<select [^>]*>(.*?)<\/select>/.exec(select)![1],
    '<option value="">Pick</option><option value="a" selected="">Alpha</option><option value="b b">Beta</option>',
  )
  // the blank placeholder is still written and is not the chosen one
  assert.ok(select.includes('<option value="">Pick</option>'), select)
  assert.ok(!select.includes('<option value="" selected'), select)
  // no value: nothing chosen in the markup
  assert.ok(
    !compiled(field({ input: 'radio', options: OPTS })).html.includes(
      'checked',
    ),
  )
  assert.ok(
    !compiled(field({ input: 'select', options: OPTS })).html.includes(
      'selected',
    ),
  )
})

test('the editor writes disabled on every control and a marker on the one whose prop is on', () => {
  const edit = (props: Record<string, unknown>) =>
    compiled(field(props), 'edit').html
  assert.match(tagOf(edit({}), 'input'), / disabled=""/)
  assert.ok(!edit({}).includes('data-off'))
  assert.match(
    tagOf(edit({ disabled: true }), 'input'),
    / disabled="" data-off=""/,
  )
  const radios = tagsOf(
    edit({ input: 'radio', options: OPTS, disabled: true }),
    'input',
  )
  for (const r of radios) assert.match(r, / disabled="" data-off=""/)
  assert.ok(
    !compiled(field({ disabled: true })).html.includes('data-off'),
    'a live page writes no marker',
  )
})

// ---- the layer

const paint = { bg: 'ink', color: 'brand', shadow: 'soft' }
test('the disabled layer is a layer of a field, a text, a block and a button and of no other kind, and holds a decl that is an object', () => {
  assert.deepEqual(
    checkStyle('field', { disabled: { opacity: 0.5 } }).problems,
    [],
  )
  assert.deepEqual(checkStyle('field', { disabled: 1 }).problems, [
    'style.disabled must be an object',
  ])
  for (const kind of ['icon', 'details', 'image', 'list', 'free'])
    assert.deepEqual(
      checkStyle(kind, { disabled: { opacity: 0.5 } }).problems,
      [`style.disabled does not apply to ${kind}`],
    )
  assert.ok(KINDS.field.states.includes('disabled'))
})

test('the disabled layer takes the paint list and opacity, and a bad value is refused at its own path', () => {
  for (const decl of [
    paint,
    { opacity: 0.5 },
    {
      borderColor: 'ink',
      underlineColor: 'brand',
      textShadow: { x: 0, y: 1, blur: 2, color: 'ink' },
    },
  ])
    assert.deepEqual(
      checkStyle('field', { disabled: decl }).problems,
      [],
      JSON.stringify(decl),
    )
  const bad = checkStyle('field', { disabled: { opacity: 2 } }).problems
  assert.equal(bad.length, 1)
  assert.match(
    bad[0]!,
    /^style\.disabled\.opacity has a value that is not allowed; it takes /,
  )
  assert.deepEqual(checkStyle('field', { disabled: { nope: 1 } }).problems, [
    'style.disabled.nope is not a style property',
  ])
  assert.deepEqual(
    checkStyle('field', { disabled: { appearAfter: 1 } }).problems,
    ['style.disabled.appearAfter applies on the base layer only'],
  )
})

test('every key the disabled layer does not take is refused at its path with the place to put it', () => {
  const sentence = (k: string) =>
    `style.disabled.${k} is not allowed: the disabled layer changes paint and opacity only; set ${k} in style.base`
  const taken = new Set<string>([...DARK_STATE_STYLES, 'opacity'])
  const refused: string[] = []
  for (const k of KINDS.field.styles) {
    if (k === 'outline') continue
    const problems = checkStyle('field', {
      disabled: { [k]: { padding: 1 } },
    }).problems
    if (taken.has(k)) continue
    // a key whose value is wrong is the value's refusal; the key's own comes first
    assert.ok(
      problems.includes(sentence(k)) ||
        problems.includes(`style.disabled.${k} applies on the base layer only`),
      `${k}: ${JSON.stringify(problems)}`,
    )
    refused.push(k)
  }
  assert.ok(refused.length > 30, String(refused.length))
  for (const k of [
    'padding',
    'width',
    'transition',
    'hidden',
    'scale',
    'shadow',
  ])
    assert.equal(
      refused.includes(k),
      k !== 'shadow',
      `${k} is ${k === 'shadow' ? 'paint' : 'not paint'}`,
    )
  // an outline is the focus mark, and a disabled control takes no focus
  assert.deepEqual(
    checkStyle('field', { disabled: { outline: 'none' } }).problems,
    [
      'style.disabled.outline does not belong in this layer: an outline is the focus mark, so set it in style.focus (or style.darkFocus for the dark scheme)',
    ],
  )
})

test('a disabled layer on a plain field is held to the paint list and opacity: a key outside it is refused at its own path', () => {
  const doc = docOf(field({}, { disabled: { padding: 4 } }))
  assert.deepEqual(
    validateSite(doc, reg)
      .filter(p => p.nodeId === 'f')
      .map(p => p.path),
    ['style.disabled.padding'],
  )
})

// ---- what compile writes

const rulesOf = (css: string, cls: string) =>
  css.split('}').filter(r => new RegExp(`\\.${cls}(:|\\{|,)`).test(r))

test('a text field writes the layer on its label and its control, after darkFocus and before the width layers', () => {
  const { css, html } = compiled(
    field(
      { key: 'k', disabled: true },
      {
        base: { opacity: 1 },
        hover: { opacity: 0.9, bg: 'ink' },
        dark: { bg: 'bg' },
        darkHover: { bg: 'brand' },
        darkFocus: { borderColor: 'brand' },
        disabled: { opacity: 0.5, bg: 'ink' },
        phone: { opacity: 0.8 },
      },
    ),
  )
  const label = /<label class="(\w+)"/.exec(html)![1]!
  const control = /<input[^>]*class="(\w+)"/.exec(html)![1]!
  // the hover rules leave a disabled field out, and are not the layer's
  const layer = (r: string) =>
    /[(](:has[(])?:disabled/.test(r) && !r.includes(':not(')
  const lr = rulesOf(css, label).filter(layer)
  assert.deepEqual(lr, [`.${label}:where(:has(:disabled)){opacity:0.5`])
  const cr = rulesOf(css, control).filter(layer)
  assert.equal(cr.length, 1)
  assert.match(
    cr[0]!,
    new RegExp(`^\\.${control}:where\\(:disabled\\)\\{background`),
  )
  // the cascade: darkFocus, then disabled, then phone
  const at = (s: string) => css.indexOf(s)
  // the last of the control's two darkFocus rules (one per dark path), not any border-color of the sheet
  const darkFocus = css.lastIndexOf(
    `.${control}:where(:focus-visible){border-color`,
  )
  assert.ok(darkFocus > 0, css)
  assert.ok(at(`.${label}:where(:has(:disabled))`) > darkFocus, css)
  assert.ok(
    at(`.${control}:where(:disabled)`) >
      at(`.${control}:where(:focus-visible)`),
    css,
  )
  assert.ok(
    at(`.${label}:where(:has(:disabled))`) < at('@media (max-width: 600px)'),
    css,
  )
  // a document without the layer writes none of it
  const off = compiled(field({ key: 'k' }, { base: { opacity: 1 } }))
  assert.ok(!off.css.includes(':disabled'))
})

test('a checkbox and a radio group write the layer on the row or the group, which is never :disabled itself', () => {
  for (const input of ['checkbox', 'radio']) {
    const { css, html } = compiled(
      field(
        {
          input,
          ...(input === 'radio' ? { options: OPTS } : {}),
          disabled: true,
        },
        { disabled: { opacity: 0.5, borderColor: 'ink' } },
      ),
    )
    const wrap = /<(?:label|fieldset) class="(\w+)"/.exec(html)![1]!
    const r = rulesOf(css, wrap).filter(x => x.includes('disabled'))
    assert.equal(r.length, 1, input)
    assert.match(
      r[0]!,
      new RegExp(
        `^\\.${wrap}:where\\(:has\\(:disabled\\)\\)\\{border-color:var\\(--s-ink\\);opacity:0\\.5$`,
      ),
      input,
    )
    assert.ok(!css.includes(`.${wrap}:where(:disabled)`), css)
  }
})

test('in the editor the layer is keyed on the marker, so a field whose prop is off is not matched and one whose prop is on is', () => {
  const style = { disabled: { opacity: 0.5, bg: 'ink' } }
  for (const [props, lit] of [
    [{}, false],
    [{ disabled: true }, true],
  ] as const) {
    const { css, html } = compiled(field(props, style), 'edit')
    const label = /<label class="(\w+)"/.exec(html)![1]!
    const control = /<input[^>]*class="(\w+)"/.exec(html)![1]!
    assert.ok(!css.includes(':disabled'), 'the editor never keys on :disabled')
    assert.ok(
      css.includes(`.${label}:where(:has([data-off])){opacity:0.5`),
      css,
    )
    assert.ok(css.includes(`.${control}:where([data-off]){background`), css)
    // the markup carries the marker exactly when the prop is on
    assert.equal(/<input[^>]* data-off=""/.test(html), lit)
  }
  // the radio group: the group's rule looks for a marked radio
  const g = compiled(
    field({ input: 'radio', options: OPTS, disabled: true }, style),
    'edit',
  )
  const wrap = /<fieldset class="(\w+)"/.exec(g.html)![1]!
  assert.ok(
    g.css.includes(
      `.${wrap}:where(:has([data-off])){background-color:var(--s-ink);opacity:0.5}`,
    ),
    g.css,
  )
})

// ---- a focus ring and the disabled layer

test('the disabled layer is not a later layer that takes the focus ring: it is exempt as pressed is', () => {
  const ring = { outline: 'none', shadow: RING }
  assert.deepEqual(
    said({}, { focus: ring, disabled: { shadow: 'soft', borderColor: 'ink' } }),
    [],
  )
  assert.deepEqual(
    said({}, { focus: ring, darkFocus: ring, disabled: { shadow: 'soft' } }),
    [],
  )
  // the layers that can be focused still take it
  assert.deepEqual(
    said({}, { focus: ring, invalid: { shadow: 'soft' } }).map(x => x[0]),
    ['style.invalid.shadow'],
  )
})

// ---- a loop and the disabled opacity

test('a pulse beside disabled.opacity is refused by the one rule, and a field takes animate', () => {
  assert.ok(KINDS.field.styles.includes('animate'))
  const p = said({}, { base: { animate: 'pulse' }, disabled: { opacity: 0.5 } })
  assert.deepEqual(
    p.map(x => x[0]),
    ['style.base.animate'],
  )
  assert.match(String(p[0]![1]), /its style\.disabled\.opacity also sets/)
  // a spin leaves an opacity alone
  assert.deepEqual(
    said({}, { base: { animate: 'spin' }, disabled: { opacity: 0.5 } }),
    [],
  )
})

// ---- what the tool of a form takes

test('a disabled field is not a parameter of the tool of its form, static or live', () => {
  const tool = { name: 'send', description: 'Send it.' }
  const email = field({ name: 'email', label: 'Email', key: 'e' })
  const who = { ...field({ name: 'name', label: 'Who', key: 'w' }), id: 'g' }
  const off = (f: Node): Node => ({
    ...f,
    props: { ...f.props, disabled: true },
  })
  const params = (doc: SiteDocument) =>
    toolPlans(doc, reg, 'home').map(p => [
      p.name,
      p.params.map(x => x.name),
      p.input,
    ])
  const staticDoc = (g: Node) => siteWith([{ ...formOf(email, g), tool }])
  assert.deepEqual(
    params(staticDoc(who)).map(x => x[1]),
    [['email', 'name']],
  )
  const [[, names, input]] = params(staticDoc(off(who)))
  assert.deepEqual(names, ['email'])
  assert.deepEqual(Object.keys((input as { properties: object }).properties), [
    'email',
  ])
  const liveDoc = (g: Node) =>
    siteWith(
      [
        {
          ...formOf(email, g),
          tool,
          live: {
            source: 'read',
            load: 'submit',
            send: { a: { field: 'e' }, b: { field: 'w' } },
          },
        },
      ],
      {
        backends: [{ name: 'api', url: 'https://api.example.com' }],
        liveSources: [{ name: 'read', backend: 'api', path: '/r' }],
      },
    )
  assert.deepEqual(
    params(liveDoc(who)).map(x => x[1]),
    [['a', 'b']],
  )
  assert.deepEqual(
    params(liveDoc(off(who))).map(x => x[1]),
    [['a']],
  )
  // the document is still accepted
  assert.deepEqual(validateSite(liveDoc(off(who)), reg), [])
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

test('a surface takes disabled on a text field and a textarea, and writes it on the control', () => {
  for (const props of [{}, { name: 'message' }]) {
    const doc = surfaceOf({ ...props, disabled: true })
    assert.deepEqual(found(doc), [], JSON.stringify(props))
    const r = compileSurface(doc, {
      registry: surfaceRegistry(),
      profile: PROFILE,
      links: { page: s => s, file: () => '' },
    })
    assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
    const el = JSON.stringify(r.tree)
    assert.match(el, /"disabled":""/, el)
  }
})

test('a surface takes a checkbox, a radio and a select with their checked and value', () => {
  for (const props of [
    { input: 'checkbox', checked: true },
    { input: 'radio', options: OPTS, value: 'a' },
    { input: 'select', options: OPTS, value: 'b b' },
  ])
    assert.deepEqual(found(surfaceOf(props)), [], JSON.stringify(props))
})

// ---- where a component sets it

test("an override and a variant patch with a key that is not paint, in darkHover, darkFocus or disabled, are refused at the override's own path", () => {
  const part = (style: unknown): Node =>
    ({
      id: 'go',
      kind: 'field',
      name: 'go',
      slot: {},
      props: { name: 'name', label: 'Go' },
      style,
    }) as Node
  const card = (extra: object = {}) =>
    comp('card', master([formOf(part({ base: { padding: 4 } }))]), {
      props: [
        { key: 'look', label: 'Look', type: 'choice', options: ['a', 'b'] },
      ],
      ...extra,
    })
  const used = (c: ReturnType<typeof card>, inst: object = {}) =>
    validateSite(withComps([using(inst)], c), reg).map(p => [
      p.nodeId,
      p.path,
      p.message,
    ])
  const NOT = (layer: string, key: string) =>
    layer === 'disabled'
      ? `style.disabled.${key} is not allowed: the disabled layer changes paint and opacity only; set ${key} in style.base`
      : `style.${layer}.${key} is not allowed: a dark layer of a state changes paint only; set it in ${layer === 'darkHover' ? 'style.hover' : 'style.focus'}, which applies in dark too`
  for (const layer of ['darkHover', 'darkFocus', 'disabled'])
    for (const key of ['scale', 'padding']) {
      const value = key === 'scale' ? 1.1 : 4
      const patch = { go: { style: { [layer]: { [key]: value } } } }
      // an instance override is refused at the instance's overrides
      assert.deepEqual(
        used(card(), { overrides: patch }),
        [
          [
            'i1',
            'overrides.go',
            `Its change to "go" has a style that is not allowed: Its ${NOT(layer, key)}.`,
          ],
        ],
        `override ${layer} ${key}`,
      )
      // a variant patch is refused in the component, whichever look is picked
      const variant = { variants: [{ when: { look: 'b' }, patch }] }
      for (const look of ['a', 'b'])
        assert.deepEqual(
          used(card(variant), { set: { look } }),
          [
            [
              'root',
              'variants.0',
              `A look's change to "go" has a style that is not allowed: Its ${NOT(layer, key)}.`,
            ],
          ],
          `variant ${layer} ${key} ${look}`,
        )
      // a paint key is accepted in each, in an override and in a variant
      const paintPatch = { go: { style: { [layer]: { bg: 'ink' } } } }
      assert.deepEqual(used(card(), { overrides: paintPatch }), [])
      assert.deepEqual(
        used(card({ variants: [{ when: { look: 'b' }, patch: paintPatch }] })),
        [],
      )
    }
})
