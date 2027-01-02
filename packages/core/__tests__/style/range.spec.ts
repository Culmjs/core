import '../asWritten.ts'
import assert from 'node:assert/strict'
import { withPattern } from '../withPattern.ts'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import {
  compilePage,
  compileSurface,
  writeHtml,
} from '../../src/compile/index.ts'
import { fieldType, toolPlans, validateSite } from '../../src/index.ts'
import type { Node, SiteDocument } from '../../src/index.ts'
import { KINDS } from '../../src/document/kinds.ts'
import {
  found,
  n,
  PROFILE,
  surfaceDoc,
  surfaceRegistry,
} from '../surfaceKit.ts'
import { ownBlocks, sampleRegistry, siteWith } from '../kit.ts'

const reg = sampleRegistry()
const OPTS = [
  { value: 'a', label: 'Alpha' },
  { value: 'b', label: 'Beta' },
]
const RING = [{ x: 0, y: 0, blur: 0, spread: 3, color: '#3b82f680' }]
const field = (props: Record<string, unknown>, style?: unknown): Node =>
  ({
    id: 'f',
    kind: 'field',
    name: 'F',
    slot: {},
    props: { name: 'name', label: 'Volume', ...props },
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
const one = (css: string, sel: string) => {
  const r = rulesFor(css, sel)
  assert.equal(r.length, 1, `${sel}: ${JSON.stringify(r)}\n${css}`)
  return r[0]!
}
/** The classes of the row and of the control, with its two thumb classes, read from the markup. */
const classesOf = (html: string) => {
  const [, row] = /<label class="(c\d+)"/.exec(html)!
  const [, ctl] = /<input[^>]* class="([\w -]+)"/.exec(html)!
  const [a, b, c] = ctl!.split(' ')
  return { row: row!, ctl: a!, wk: b, mz: c }
}
const WK = '::-webkit-slider-thumb'
const MZ = '::-moz-range-thumb'
const THUMB =
  '-webkit-appearance:none;appearance:none;box-sizing:border-box;width:var(--s-mk,1em);height:var(--s-mk,1em);border-radius:50%;background-color:var(--s-bg);border:2px solid var(--s-brand)'

// ---- the prop

test('a range is a field input with a number for min, max, step and value: accepted, and each bad one is refused at its own path', () => {
  assert.ok(KINDS.field.props.input!.options!.includes('range'))
  assert.deepEqual(said({ input: 'range' }), [])
  assert.deepEqual(
    said({ input: 'range', min: 0, max: 10, step: 2, value: 4 }),
    [],
  )
  assert.deepEqual(said({ input: 'range', min: 0.5, max: 1, step: 0.25 }), [])
  assert.deepEqual(said({ input: 'range', min: '2024-01-01' }), [
    ['props.min', 'Its min does not fit its input.'],
  ])
  assert.deepEqual(said({ input: 'range', step: '2024-01-01' }), [
    ['props.step', 'Its step does not fit its input.'],
  ])
  assert.deepEqual(said({ input: 'range', min: 10, max: 5 }), [
    ['props.min', 'Its min is above its max.'],
  ])
  assert.deepEqual(said({ input: 'range', step: 0 }), [
    ['props.step', 'Its step is not above 0.'],
  ])
  assert.deepEqual(said({ input: 'range', options: OPTS }), [
    [
      'props.options',
      'Only a select or radio field has options, and it needs them.',
    ],
  ])
  assert.deepEqual(
    said({ input: 'range', checked: true }).map(x => x[0]),
    ['props.checked'],
  )
  assert.deepEqual(
    said({ input: 'range', icon: 'chevron-down' }).map(x => x[0]),
    ['props.icon'],
  )
})

test("a range's value is a number inside its bounds (0 to 100 when it sets none); a radio or a select still takes its value as text", () => {
  assert.deepEqual(said({ input: 'range', value: 100 }), [])
  assert.deepEqual(said({ input: 'range', value: 0 }), [])
  assert.deepEqual(said({ input: 'range', min: 5, max: 9, value: 7.5 }), [])
  assert.deepEqual(said({ input: 'range', value: '50' }), [
    [
      'props.value',
      'A range field takes value as a number, the position it starts at: write it without quotes, for example 50.',
    ],
  ])
  assert.deepEqual(said({ input: 'range', value: 101 }), [
    ['props.value', 'Its value is above its max.'],
  ])
  assert.deepEqual(said({ input: 'range', min: 5, max: 9, value: 4 }), [
    ['props.value', 'Its value is below its min.'],
  ])
  assert.deepEqual(said({ input: 'range', value: -1 }), [
    ['props.value', 'Its value is below its min.'],
  ])
  // a value that is neither text nor a number is refused with every other prop's type
  assert.deepEqual(
    said({ input: 'range', value: true }).map(x => x[0]),
    ['props.value'],
  )
  for (const input of ['radio', 'select'] as const) {
    const o = { input, options: OPTS }
    assert.deepEqual(said({ ...o, value: 'a' }), [])
    assert.deepEqual(said({ ...o, value: 3 }), [
      [
        'props.value',
        'A radio or a select field takes value as the text of the option it starts on: write it in quotes.',
      ],
    ])
  }
  // a text field starts with text; a checkbox, a switch and a password start with none
  assert.deepEqual(said({ input: 'number', value: '3' }), [])
  for (const input of ['checkbox', 'switch', 'password'])
    assert.deepEqual(said({ input, value: 'a' }), [
      [
        'props.value',
        'A password, a checkbox or a switch field takes no value. Remove value, or for a checkbox or a switch use checked.',
      ],
    ])
  assert.equal(
    KINDS.field.props.value!.hint,
    'a radio or a select: the option it starts on, one of its options; a range: the number it starts at, or a list of 2 to 10 for as many handles; a text, email, search, number, date or time input or a message: the text it starts with (a tool and a live send read a range or a number as a number, the others as text)',
  )
})

// ---- the style

const S = (k: string) =>
  k === 'appearance'
    ? 'Its appearance applies to a checkbox, radio, switch, range or select field, or to a file field with an icon: remove it, or set input to one of them.'
    : k === 'mark'
      ? 'Its mark applies to a checkbox, radio, switch or range field, or to a select or a file field with an icon: remove it, or set input to one of them.'
      : `Its ${k} applies to a checkbox, radio, switch or range field only: remove it, or set input to one of them.`
const RANGE_MARK =
  'Its mark is the thumb, drawn only when the control is: set style.base.appearance to "none".'

test('a range with one bound written is checked against the default of the other (0 and 100)', () => {
  assert.deepEqual(said({ input: 'range', min: 200 }), [
    [
      'props.min',
      'Its min is above its max, which is 100 when it sets none: set max, or lower min.',
    ],
  ])
  assert.deepEqual(said({ input: 'range', max: -5 }), [
    [
      'props.max',
      'Its max is below its min, which is 0 when it sets none: set min, or raise max.',
    ],
  ])
  assert.deepEqual(said({ input: 'range', min: 100 }), [])
  assert.deepEqual(said({ input: 'range', max: 0 }), [])
  assert.deepEqual(said({ input: 'range', min: 200, max: 300, value: 250 }), [])
  assert.deepEqual(said({ input: 'range', min: 200, value: 250 }), [
    [
      'props.min',
      'Its min is above its max, which is 100 when it sets none: set max, or lower min.',
    ],
    ['props.value', 'Its value is above its max.'],
  ])
  // a number's bound has no default: one bound alone stays accepted
  assert.deepEqual(said({ input: 'number', min: 200 }), [])
})

test("a switch's input.height is 8 to 96, so its thumb has a size; a checkbox, a radio and a range keep 4 to 96", () => {
  const SW =
    'Its input.height is below 8, and a switch draws its thumb 4 px smaller than the track: use 8 to 96.'
  assert.deepEqual(
    said({ input: 'switch' }, { base: { input: { height: 7 } } }),
    [['style.base.input.height', SW]],
  )
  assert.deepEqual(
    said({ input: 'switch' }, { base: { input: { height: 4 } } }),
    [['style.base.input.height', SW]],
  )
  assert.deepEqual(
    said(
      { input: 'switch' },
      {
        hover: { input: { height: 5 } },
        when: [{ state: 'tone', is: 'on', decl: { input: { height: 6 } } }],
      },
    )
      .filter(x => x[0] !== 'style.when')
      .map(x => x[0]),
    ['style.hover.input.height', 'style.when[0].decl.input.height'],
  )
  assert.deepEqual(
    said({ input: 'switch' }, { base: { input: { height: 8 } } }),
    [],
  )
  assert.deepEqual(
    said({ input: 'switch' }, { base: { input: { width: 4 } } }),
    [],
  )
  for (const input of ['checkbox', 'radio', 'range'] as const)
    assert.deepEqual(
      said(
        { input, ...(input === 'radio' ? { options: OPTS } : {}) },
        { base: { input: { height: 4 } } },
      ),
      [],
      input,
    )
})

test('a range takes appearance, mark and a size for input; the mark is its thumb and needs appearance none; every other input still refuses the first two, in words that name a range', () => {
  assert.deepEqual(
    said({ input: 'range' }, { base: { appearance: 'none' } }),
    [],
  )
  assert.deepEqual(
    said(
      { input: 'range' },
      { base: { input: { width: 96, height: 6, bg: 'bg' } } },
    ),
    [],
  )
  assert.deepEqual(
    said({ input: 'range' }, { base: { input: { width: 97 } } }).map(x => x[0]),
    ['style.base.input.width'],
  )
  assert.deepEqual(
    said(
      { input: 'range' },
      { base: { appearance: 'none', mark: { color: 'brand', size: 16 } } },
    ),
    [],
  )
  // the thumb is only drawn by a drawn control, at the mark of every layer that sets it
  assert.deepEqual(said({ input: 'range' }, { base: { mark: { size: 9 } } }), [
    ['style.base.mark', RANGE_MARK],
  ])
  assert.deepEqual(
    said(
      { input: 'range' },
      { base: { appearance: 'none' }, hover: { mark: { color: 'ink' } } },
    ),
    [],
  )
  assert.deepEqual(
    said({ input: 'range' }, { hover: { mark: { color: 'ink' } } }),
    [['style.hover.mark', RANGE_MARK]],
  )
  // a range is never ticked
  assert.deepEqual(
    said(
      { input: 'range' },
      { base: { appearance: 'none' }, checked: { mark: { color: 'ink' } } },
    ),
    [
      [
        'style.checked.mark',
        'A range has no checked state, so its thumb has no checked look: remove style.checked.mark.',
      ],
    ],
  )
  // the other inputs name a range in what they say
  for (const input of [undefined, 'text', 'number']) {
    assert.deepEqual(
      said({ ...(input ? { input } : {}) }, { base: { appearance: 'none' } }),
      [['style.base.appearance', S('appearance')]],
    )
    assert.deepEqual(
      said({ ...(input ? { input } : {}) }, { base: { mark: { size: 8 } } }),
      [['style.base.mark', S('mark')]],
    )
    assert.deepEqual(
      said({ ...(input ? { input } : {}) }, { base: { input: { height: 9 } } }),
      [],
    )
  }
})

// ---- a native range

test('a native range is an input of type range with its bounds and value, tinted by the brand through accent-color, and with no placeholder', () => {
  const { css, html } = compiled(
    field({
      input: 'range',
      min: 0,
      max: 10,
      step: 2,
      value: 4,
      placeholder: 'ignored',
    }),
  )
  assert.match(
    html,
    /<input name="name" class="c\d+" type="range" min="0" max="10" step="2" value="4">/,
  )
  const { ctl } = classesOf(html)
  assert.equal(
    one(css, `.${ctl}`),
    'box-sizing:border-box;width:100%;min-width:0;margin:0;accent-color:var(--s-brand)',
  )
  // a range with no value of its own starts where the browser puts it
  const bare = compiled(field({ input: 'range' })).html
  assert.match(bare, /type="range">/)
  assert.ok(
    !/ (min|max|step|value)=/.test(bare.split('type="range"')[1]!),
    bare,
  )
})

test('a field with no label and a placeholder names a range to a screen reader by it', () => {
  const { html } = compiled(
    field({ input: 'range', label: '', placeholder: 'Volume' }),
  )
  assert.match(html, /aria-label="Volume"/)
  assert.ok(!html.includes('placeholder='), html)
})

test('input.color tints a native range through accent-color', () => {
  const { css, html } = compiled(
    field({ input: 'range' }, { base: { input: { color: '#ff0000' } } }),
  )
  const { ctl } = classesOf(html)
  assert.deepEqual(rulesFor(css, `.${ctl}`).slice(1), [
    'color:#ff0000;accent-color:#ff0000',
  ])
})

// ---- a drawn range

const DRAWN = {
  base: {
    appearance: 'none',
    bg: '#e4e4e7',
    radius: 999,
    input: { height: 6 },
    mark: { color: '#ffffff', size: 16 },
  },
  hover: { mark: { color: '#f4f4f5' } },
  focus: { outline: 'none', shadow: RING, mark: { color: '#abcdef' } },
  dark: { bg: '#27272a', mark: { color: '#18181b' } },
  disabled: { opacity: 0.5, mark: { color: '#bbbbbb' } },
  tablet: { mark: { size: 14 } },
  phone: { mark: { size: 12 } },
}

test('a range with no style of its own, drawn, is a quiet track and a thumb ringed in the brand colour, in both vendors’ pseudo-elements', () => {
  const { css, html } = compiled(
    field({ input: 'range' }, { base: { appearance: 'none' } }),
  )
  const { ctl, wk, mz } = classesOf(html)
  assert.ok(wk && mz && wk !== mz, html)
  assert.equal(
    rulesFor(css, `.${ctl}`)[0],
    'box-sizing:border-box;width:100%;min-width:0;height:.375em;margin:0;padding:0;appearance:none;-webkit-appearance:none;border:0;border-radius:999px;background-color:color-mix(in srgb,var(--s-ink) 20%,var(--s-bg))',
  )
  // one rule for each vendor: a selector list with a pseudo-element the browser does not know is dropped whole
  assert.equal(one(css, `.${wk}${WK}`), THUMB)
  assert.equal(one(css, `.${mz}${MZ}`), THUMB)
  assert.ok(!css.includes(`${WK},`) && !css.includes(`${MZ},`), css)
})

test('a drawn range writes its paint on the control and its mark on the thumb of each vendor, in every layer, in the order of the layers', () => {
  const { css, html } = compiled(field({ input: 'range' }, DRAWN))
  const { row, ctl, wk, mz } = classesOf(html)
  // the track: the control's own paint and size; the row keeps nothing of it
  assert.deepEqual(rulesFor(css, `.${row}`).slice(1), ['min-width:0'])
  assert.equal(
    rulesFor(css, `.${ctl}`)[1],
    'background-color:#e4e4e7;border-radius:999px;height:6px;appearance:none;-webkit-appearance:none',
  )
  for (const [cls, pseudo] of [
    [wk, WK],
    [mz, MZ],
  ] as const) {
    assert.equal(
      rulesFor(css, `.${cls}${pseudo}`)[1],
      'background-color:#ffffff;--s-mk:16px',
      pseudo,
    )
    assert.equal(
      one(css, `.${cls}:where(:hover)${pseudo}`),
      'background-color:#f4f4f5',
      pseudo,
    )
    assert.equal(
      one(css, `:where(.s-site.s-scheme-dark) .${cls}${pseudo}`),
      'background-color:#18181b',
      pseudo,
    )
    assert.equal(
      one(css, `.${cls}:where(:disabled)${pseudo}`),
      'background-color:#bbbbbb',
      pseudo,
    )
    assert.equal(
      one(css, `.${cls}:where(:focus-visible)${pseudo}`),
      'background-color:#abcdef',
      pseudo,
    )
    // tablet (1024) then phone (600), each in its own band
    assert.deepEqual(
      rulesFor(css, `:where(.s-site--live) .${cls}${pseudo}`),
      ['--s-mk:14px', '--s-mk:12px'],
      pseudo,
    )
    // the order of the layers on the thumb: base, hover, focus, dark, disabled, tablet, phone
    const at = [
      `.${cls}${pseudo}{background-color:#ffffff`,
      `.${cls}:where(:hover)${pseudo}{`,
      `.${cls}:where(:focus-visible)${pseudo}{`,
      `:where(.s-site.s-scheme-dark) .${cls}${pseudo}{`,
      `.${cls}:where(:disabled)${pseudo}{`,
      `:where(.s-site--live) .${cls}${pseudo}{--s-mk:14px`,
      `:where(.s-site--live) .${cls}${pseudo}{--s-mk:12px`,
    ].map(x => css.indexOf(x))
    assert.ok(
      at.every(i => i >= 0),
      `${pseudo} ${at}`,
    )
    assert.deepEqual(
      at,
      [...at].sort((a, b) => a - b),
      pseudo,
    )
  }
  assert.equal(
    one(css, `.${ctl}:where(:focus-visible)`),
    'box-shadow:0px 0px 0px 3px #3b82f680;outline:none',
  )
  assert.equal(
    one(css, `:where(.s-site.s-scheme-dark) .${ctl}`),
    'background-color:#27272a',
  )
  assert.equal(rulesFor(css, `.${ctl}:where(:disabled)`).length, 0)
})

test('in the editor the disabled layer of a drawn range keys on the marker, for the track and for both thumbs', () => {
  const { css, html } = compiled(
    field({ input: 'range', disabled: true }, DRAWN),
    'edit',
  )
  const { row, ctl, wk, mz } = classesOf(html)
  assert.ok(!css.includes(':disabled'), css)
  assert.equal(one(css, `.${row}:where(:has([data-off]))`), 'opacity:0.5')
  assert.equal(
    one(css, `.${wk}:where([data-off])${WK}`),
    'background-color:#bbbbbb',
  )
  assert.equal(
    one(css, `.${mz}:where([data-off])${MZ}`),
    'background-color:#bbbbbb',
  )
  assert.ok(/<input[^>]* data-off=""/.test(html), html)
  assert.ok(ctl)
})

test('a when layer writes a thumb colour on each vendor pseudo-element, and the track its height', () => {
  const doc = siteWith([
    {
      id: 'box',
      kind: 'box',
      name: 'b',
      slot: {},
      state: [{ name: 'mood', values: 'on-off', initial: 'off' }],
      children: [
        formOf(
          field(
            { input: 'range' },
            {
              base: { appearance: 'none' },
              when: [
                {
                  state: 'mood',
                  is: 'on',
                  decl: { mark: { color: '#ff0000' }, input: { height: 12 } },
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
  const { ctl, wk, mz } = classesOf(r.html)
  for (const [cls, pseudo] of [
    [wk, WK],
    [mz, MZ],
  ] as const)
    assert.ok(
      r.css.includes(
        `:where([data-s-mood="on"]) .${cls}${pseudo},.${cls}:where([data-s-mood="on"])${pseudo}{background-color:#ff0000}`,
      ),
      r.css,
    )
  assert.ok(
    r.css.includes(`.${ctl}:where([data-s-mood="on"]){height:12px}`),
    r.css,
  )
})

test("md and sm reach a drawn range's thumb and track as tablet and phone do, and an atWidth entry writes them in its @container rule", () => {
  const style = {
    base: { appearance: 'none' },
    tablet: { mark: { size: 14 } },
    md: { mark: { size: 13 }, input: { height: 5 } },
    sm: { mark: { color: '#00ff00' }, input: { height: 4 } },
    phone: { mark: { size: 12 } },
    atWidth: [
      {
        min: 448,
        decl: { mark: { color: '#ff0000', size: 20 }, input: { height: 8 } },
      },
    ],
  }
  const doc = (f: Node, ...before: Node[]) =>
    siteWith([
      { ...formOf(...before, f), style: { base: { queryWidth: true } } },
    ])
  const saidIn = (d: SiteDocument) =>
    validateSite(d, reg)
      .filter(p => p.nodeId === 'f')
      .map(p => [p.path, p.message])
  assert.deepEqual(saidIn(doc(field({ input: 'range' }, style))), [])
  const r = compilePage(doc(field({ input: 'range' }, style)), 'home', {
    registry: reg,
    mode: 'live',
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  const { ctl, wk, mz } = classesOf(r.html)
  for (const [cls, pseudo] of [
    [wk, WK],
    [mz, MZ],
  ] as const) {
    // tablet, md, sm, phone, each in its own band
    assert.deepEqual(
      rulesFor(r.css, `:where(.s-site--live) .${cls}${pseudo}`),
      ['--s-mk:14px', '--s-mk:13px', 'background-color:#00ff00', '--s-mk:12px'],
      pseudo,
    )
    assert.ok(
      ownBlocks(r.css).includes(
        `@container s-q (min-width:448px){.${cls}${pseudo}{background-color:#ff0000;--s-mk:20px}}`,
      ),
      `${pseudo}\n${r.css}`,
    )
  }
  assert.deepEqual(rulesFor(r.css, `:where(.s-site--live) .${ctl}`), [
    'height:5px',
    'height:4px',
  ])
  assert.ok(
    ownBlocks(r.css).includes(
      `@container s-q (min-width:448px){.${ctl}{height:8px}}`,
    ),
    r.css,
  )
  // the thumb needs a drawn control in an entry as in a layer, at the entry's path
  const bare = {
    atWidth: [{ min: 448, decl: { mark: { color: 'ink' } } }],
    has: [{ before: 'text', decl: { mark: { color: 'ink' } } }],
  }
  assert.deepEqual(saidIn(doc(field({ input: 'range' }, bare))), [
    ['style.atWidth[0].decl.mark', RANGE_MARK],
    ['style.has[0].decl.mark', RANGE_MARK],
  ])
  // a has entry is merged over the base, so its thumb colour is the thumb's own
  const t: Node = {
    id: 't',
    kind: 'text',
    name: 't',
    slot: {},
    props: { level: 'p', runs: [{ text: 'Volume' }] },
  }
  const h = compilePage(
    doc(
      field(
        { input: 'range' },
        {
          base: { appearance: 'none' },
          has: [{ before: 'text', decl: { mark: { color: '#0000ff' } } }],
        },
      ),
      t,
    ),
    'home',
    { registry: reg, mode: 'live' },
  )
  assert.ok(h.ok, JSON.stringify(!h.ok && h.problems))
  const c = classesOf(h.html)
  assert.equal(rulesFor(h.css, `.${c.wk}${WK}`)[1], 'background-color:#0000ff')
})

test('forced colours give the browser its own track back, and a native range writes nothing for it', () => {
  const drawn = compiled(
    field({ input: 'range' }, { base: { appearance: 'none' } }),
  )
  const { ctl } = classesOf(drawn.html)
  assert.ok(
    drawn.css.includes(
      `@media (forced-colors:active){.${ctl}{appearance:auto;-webkit-appearance:auto}}`,
    ),
    drawn.css,
  )
  assert.ok(!compiled(field({ input: 'range' })).css.includes('forced-colors'))
})

test('under centreMaxWidth a range keeps its padding on the control, as a text field does, and the row keeps the rest', () => {
  const { css, html } = compiled(
    field(
      { input: 'range' },
      { base: { appearance: 'none', bg: '#e4e4e7', padding: 4, margin: 2 } },
    ),
    'live',
    { centreMaxWidth: true },
  )
  const { row, ctl } = classesOf(html)
  assert.equal(
    rulesFor(css, `.${ctl}`)[1],
    'padding:4px;background-color:#e4e4e7;appearance:none;-webkit-appearance:none',
  )
  assert.ok(!rulesFor(css, `.${row}`).some(r => r.includes('padding')), css)
})

// ---- a document that uses none of it

// recorded again in beta.11: a placeholder got a quiet colour of its own
test('a document with no range field compiles byte for byte as it did at 14c0a446, but for the padding of the number field, which Task 1.25 moved from its label to its control, and the rules of one body Task 1.33 shares: number, date, text, search, email and checkbox fields, live and in the editor', () => {
  const f = (id: string, props: object, style?: object): Node =>
    ({
      id,
      kind: 'field',
      name: id,
      slot: {},
      props: { name: 'name', label: id, post: id, ...props },
      ...(style ? { style } : {}),
    }) as Node
  const doc = siteWith([
    formOf(
      f(
        'n',
        { input: 'number', min: 1, max: 9, step: 2 },
        {
          base: { padding: 4, input: { bg: 'bg', color: 'brand' } },
          hover: { input: { border: 'ink' } },
        },
      ),
      f('d', {
        input: 'date',
        min: '2024-01-01',
        max: '2024-12-31',
        step: 7,
      }),
      f('t', { placeholder: 'Type' }),
      f('s', { input: 'search' }),
      f('e', { name: 'email', input: 'email' }),
      f('c', { input: 'checkbox', checked: true }),
    ),
  ])
  const sha = (s: string) => createHash('sha256').update(s).digest('hex')
  const was = {
    live: [
      5439,
      '0324f8f7db6f01c4d9e143540d38bab52464948c9ba18a1b863e51f31c592667',
      3656,
      '074828d0dcff8a23246b03c8a2c86fe7331c3e86ab07cdf667f823d1d8158006',
    ],
    edit: [
      4989,
      'c076573aed7f787af5b93415ed35f609d7aa1cd6c769952a146d4930758a1ae5',
      3656,
      '074828d0dcff8a23246b03c8a2c86fe7331c3e86ab07cdf667f823d1d8158006',
    ],
  }
  for (const mode of ['live', 'edit'] as const) {
    const r = compilePage(doc, 'home', { registry: reg, mode })
    assert.ok(r.ok)
    // beta.10: a form's trap takes no focus
    const html = withPattern(r.html).replaceAll('true" inert>', 'true">')
    assert.deepEqual(
      [html.length, sha(html), r.css.length, sha(r.css)],
      was[mode],
      mode,
    )
  }
})

// ---- a surface, a tool

const surfaceOf = (props: Record<string, unknown>) =>
  surfaceDoc(
    n('fm', 'form', {
      children: [
        n('f', 'field', { props: { name: 'name', label: 'N', ...props } }),
      ],
    }),
  )

test('a surface draws a range as a site does', () => {
  const doc = surfaceOf({ input: 'range', min: 0, max: 5 })
  assert.deepEqual(found(doc), [])
  const r = compileSurface(doc, {
    registry: surfaceRegistry(),
    profile: PROFILE,
    links: { page: s => s, file: () => '' },
  })
  assert.ok(r.ok)
  assert.match(
    writeHtml(r.tree),
    /<input(?=[^>]* type="range")(?=[^>]* min="0")(?=[^>]* max="5")/,
  )
})

test('a tool reads a range as a number and is told the bounds and the step a slider has, also those it does not set', () => {
  assert.equal(fieldType({ name: 'volume', input: 'range' }), 'number')
  const param = (props: Record<string, unknown>) => {
    const doc = siteWith([
      {
        ...formOf(field({ input: 'range', ...props })),
        tool: { name: 'set_volume', description: 'Set the volume.' },
      },
    ])
    assert.deepEqual(validateSite(doc, reg), [])
    const { type, description, ...rest } = toolPlans(doc, reg, 'home')[0]!.input
      .properties!.name as Record<string, unknown>
    assert.equal(type, 'number')
    return [description, rest]
  }
  const bounds = { minimum: 0, maximum: 100 }
  for (const [props, words, rest] of [
    // with no value, what the browser puts it at: half way
    [{}, 'Volume', { ...bounds, multipleOf: 1, default: 50 }],
    [{ value: 4 }, 'Volume', { ...bounds, multipleOf: 1, default: 4 }],
    [
      { min: -50 },
      'Volume',
      { minimum: -50, maximum: 100, multipleOf: 1, default: 25 },
    ],
    [
      { max: 10 },
      'Volume',
      { minimum: 0, maximum: 10, multipleOf: 1, default: 5 },
    ],
    [{ step: 0.5 }, 'Volume', { ...bounds, multipleOf: 0.5, default: 50 }],
    // the browser counts steps from `min`, else from `value`
    [
      { min: 0.5 },
      'Volume (steps of 1 from 0.5)',
      { minimum: 0.5, maximum: 100, default: 50.5 },
    ],
    [
      { value: 2.5 },
      'Volume (steps of 1 from 2.5)',
      { ...bounds, default: 2.5 },
    ],
    [
      { step: 10, value: 5 },
      'Volume (steps of 10 from 5)',
      { ...bounds, default: 5 },
    ],
    [
      { step: 10, value: 20 },
      'Volume',
      { ...bounds, multipleOf: 10, default: 20 },
    ],
    [{ step: 0.1 }, 'Volume (steps of 0.1)', { ...bounds, default: 50 }],
    [
      { min: 0, max: 10, step: 2, value: 4 },
      'Volume',
      { minimum: 0, maximum: 10, multipleOf: 2, default: 4 },
    ],
  ] as const)
    assert.deepEqual(param(props), [words, rest], JSON.stringify(props))
})
