// Task 1.22: a text control's own text: a placeholder colour, a control size and a colour scheme (a field's control and a button).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compilePage, compileSurface } from '../../src/compile/index.ts'
import { validateSite } from '../../src/index.ts'
import type { Node, SiteDocument } from '../../src/index.ts'
import {
  DARK_STATE_STYLES,
  DISABLED_STYLES,
  KINDS,
} from '../../src/document/kinds.ts'
import { PROPS } from '../../src/style/decl.ts'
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
const button = (style?: unknown): Node =>
  ({
    id: 'b',
    kind: 'button',
    name: 'B',
    slot: {},
    props: { label: 'Go' },
    ...(style ? { style } : {}),
  }) as Node
const formOf = (...kids: Node[]): Node =>
  ({ id: 'fm', kind: 'form', name: 'Fm', slot: {}, children: kids }) as Node
/** The form sits in a box that holds the state `mood`, which a `when` layer reacts to, and measures its width for `atWidth`. */
const docOf = (...kids: Node[]): SiteDocument =>
  siteWith([
    {
      id: 'box',
      kind: 'box',
      name: 'Box',
      slot: {},
      state: [{ name: 'mood', values: 'on-off', initial: 'off' }],
      style: { base: { queryWidth: true } },
      children: [formOf(...kids)],
    } as Node,
  ])
/** What validation says about the node `id`, as [path, message]. */
const said = (node: Node) =>
  validateSite(docOf(node), reg)
    .filter(p => p.nodeId === node.id)
    .map(p => [p.path, p.message])
const saidField = (props: Record<string, unknown>, style?: unknown) =>
  said(field(props, style))
const compiled = (
  nodes: Node | Node[],
  mode: 'live' | 'edit' = 'live',
  more: Partial<SiteDocument> = {},
) => {
  const r = compilePage(
    { ...docOf(...(Array.isArray(nodes) ? nodes : [nodes])), ...more },
    'home',
    { registry: reg, mode },
  )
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
/** The classes of the field's label and of its control (the first of them, then the placeholder's if it has one), read from the markup. */
const classesOf = (html: string) => {
  const m =
    /<label class="(c\d+)"[^>]*>Who<[a-z]+[^>]* class="(c\d+)(?: (c\d+))?"/.exec(
      html,
    )
  assert.ok(m, html)
  return { row: m[1]!, ctl: m[2]!, ph: m[3] }
}
const DARK = ':where(.s-site.s-scheme-dark)'
const AUTO = ':where(.s-site.s-scheme-auto)'

// ---- the forms and their refusals

test('a field and a button take a colour scheme and a field a placeholder colour: the key tables list them, and a dark layer of a state and the disabled layer take the placeholder, a paint', () => {
  for (const k of ['placeholder', 'colorScheme'] as const)
    assert.ok(Object.hasOwn(PROPS, k), k)
  assert.ok(KINDS.field.styles.includes('placeholder'))
  assert.ok(KINDS.field.styles.includes('colorScheme'))
  assert.ok(KINDS.button.styles.includes('colorScheme'))
  assert.ok(!KINDS.button.styles.includes('placeholder'))
  assert.ok(DARK_STATE_STYLES.includes('placeholder'))
  assert.ok(DISABLED_STYLES.includes('placeholder'))
  assert.ok(!DARK_STATE_STYLES.includes('colorScheme'))
})

test('a placeholder colour is accepted on a text, email, password, search, number and message field in every layer a field takes', () => {
  const layers = {
    base: { placeholder: 'muted' },
    hover: { placeholder: '#71717a' },
    focus: { placeholder: '#71717a80' },
    invalid: { placeholder: 'ink' },
    dark: { placeholder: 'muted' },
    darkHover: { placeholder: 'ink' },
    darkFocus: { placeholder: 'ink' },
    disabled: { placeholder: 'muted' },
    md: { placeholder: 'ink' },
    phone: { placeholder: 'ink' },
    when: [{ state: 'mood', is: 'on', decl: { placeholder: 'brand' } }],
    atWidth: [{ min: 300, decl: { placeholder: 'brand' } }],
  }
  for (const input of [
    undefined,
    'text',
    'email',
    'password',
    'search',
    'number',
  ])
    assert.deepEqual(
      saidField(input ? { input } : {}, layers),
      [],
      String(input),
    )
  assert.deepEqual(
    saidField({ name: 'message' }, { base: { placeholder: 'muted' } }),
    [],
  )
})

test('a bad placeholder colour is refused at its own path with the forms every colour has', () => {
  const [path, message] = saidField({}, { base: { placeholder: 'nope' } })[0]!
  assert.equal(path, 'style.base.placeholder')
  assert.match(
    message!,
    /^Its style\.base\.placeholder has a value that is not allowed; it takes one of /,
  )
  assert.deepEqual(
    saidField({}, { dark: { placeholder: 3 } }).map(x => x[0]),
    ['style.dark.placeholder'],
  )
})

test('a placeholder colour on a date, a select, a checkbox, a radio, a switch or a range is refused at its own path, and any other kind refuses it', () => {
  const NOTE =
    'Its placeholder applies to a text, email, password, search, number or message field only: remove it, or set input to one of them.'
  for (const [props, input] of [
    [{ input: 'date' }, 'date'],
    [{ input: 'select', options: OPTS }, 'select'],
    [{ input: 'checkbox' }, 'checkbox'],
    [{ input: 'radio', options: OPTS }, 'radio'],
    [{ input: 'switch' }, 'switch'],
    [{ input: 'range' }, 'range'],
  ] as const)
    assert.deepEqual(
      saidField(props, {
        base: { placeholder: 'muted' },
        dark: { placeholder: 'ink' },
      }),
      [
        ['style.base.placeholder', NOTE],
        ['style.dark.placeholder', NOTE],
      ],
      input,
    )
  const text = {
    id: 't',
    kind: 'text',
    name: 'T',
    slot: {},
    props: {},
    style: { base: { placeholder: 'muted' } },
  } as unknown as Node
  assert.deepEqual(
    validateSite(siteWith([text]), reg)
      .filter(p => p.nodeId === 't')
      .map(p => [p.path, p.message]),
    [
      [
        'style.base.placeholder',
        'Its style.base.placeholder does not apply to text.',
      ],
    ],
  )
})

test('a control size is input.size, 8 to 240 px: accepted on a text, email, password, search, number, date, message and select field, and each bad value is refused at its own path', () => {
  for (const props of [
    {},
    { input: 'email' },
    { input: 'password' },
    { input: 'search' },
    { input: 'number' },
    { input: 'date' },
    { name: 'message' },
    { input: 'select', options: OPTS },
  ])
    assert.deepEqual(
      saidField(props, {
        base: { input: { size: 14 } },
        md: { input: { size: 16, bg: 'bg' } },
        phone: { input: { size: 8 } },
      }),
      [],
      JSON.stringify(props),
    )
  assert.deepEqual(saidField({}, { base: { input: { size: 240 } } }), [])
  assert.deepEqual(saidField({}, { base: { input: { size: 13.5 } } }), [])
  for (const bad of [7, 241, '14', null, true, [14]])
    assert.deepEqual(
      saidField({}, { base: { input: { size: bad } } }).map(x => x[0]),
      ['style.base.input'],
      JSON.stringify(bad),
    )
  assert.match(
    saidField({}, { base: { input: { size: 7 } } })[0]![1]!,
    /"size"\?:8 to 240/,
  )
})

test('input.size on a checkbox, a radio, a switch or a range is refused at its own path in every layer, since their boxes are sized in em', () => {
  const NOTE =
    'Its input.size applies to a text, email, password, search, number, date, message or select field only: remove it, or set input to one of them.'
  for (const props of [
    { input: 'checkbox' },
    { input: 'radio', options: OPTS },
    { input: 'switch' },
    { input: 'range' },
  ])
    assert.deepEqual(
      saidField(props, {
        base: { input: { size: 14 } },
        md: { input: { size: 14 } },
      }),
      [
        ['style.base.input.size', NOTE],
        ['style.md.input.size', NOTE],
      ],
      props.input,
    )
})

test('colorScheme is light, dark or normal on a field and a button: accepted in every layer they take, a bad value is refused at its own path, and any other kind refuses it', () => {
  for (const v of ['light', 'dark', 'normal']) {
    assert.deepEqual(
      saidField({}, { base: { colorScheme: v }, dark: { colorScheme: v } }),
      [],
      v,
    )
    assert.deepEqual(
      said(button({ base: { colorScheme: v }, hover: { colorScheme: v } })),
      [],
      v,
    )
  }
  for (const input of ['checkbox', 'radio', 'switch', 'range', 'select'])
    assert.deepEqual(
      saidField(
        input === 'radio' || input === 'select'
          ? { input, options: OPTS }
          : { input },
        { base: { colorScheme: 'light' } },
      ),
      [],
      input,
    )
  const bad = saidField({}, { base: { colorScheme: 'auto' } })
  assert.deepEqual(
    bad.map(x => x[0]),
    ['style.base.colorScheme'],
  )
  assert.match(
    bad[0]![1]!,
    /^Its style\.base\.colorScheme has a value that is not allowed; it takes "light", "dark" or "normal", for example "light"/,
  )
  assert.deepEqual(
    said(button({ base: { colorScheme: 1 } })).map(x => x[0]),
    ['style.base.colorScheme'],
  )
  const text = {
    id: 't',
    kind: 'text',
    name: 'T',
    slot: {},
    props: {},
    style: { base: { colorScheme: 'light' } },
  } as unknown as Node
  assert.deepEqual(
    validateSite(siteWith([text]), reg)
      .filter(p => p.nodeId === 't')
      .map(p => [p.path, p.message]),
    [
      [
        'style.base.colorScheme',
        'Its style.base.colorScheme does not apply to text.',
      ],
    ],
  )
  // a darkHover or darkFocus layer changes paint only, and a scheme is not paint
  assert.deepEqual(
    saidField({}, { darkHover: { colorScheme: 'dark' } }).map(x => x[0]),
    ['style.darkHover.colorScheme'],
  )
})

// ---- what compiles

test('a placeholder colour is written on the control as its own class: one rule for the pseudo-element at full strength, then the colour in each layer, dark and a state', () => {
  const f = field(
    { input: 'email', placeholder: 'Email' },
    {
      base: { placeholder: 'muted' },
      hover: { placeholder: '#112233' },
      dark: { placeholder: 'ink' },
      disabled: { placeholder: '#445566' },
      phone: { placeholder: 'brand' },
    },
  )
  const { css, html } = compiled(f)
  const { ctl, ph } = classesOf(html)
  assert.ok(ph, html)
  assert.notEqual(ctl, ph)
  const P = `.${ph}::placeholder`
  // Firefox draws a placeholder at half strength unless told otherwise
  assert.deepEqual(rulesFor(css, P), ['opacity:1', 'color:var(--s-muted)'])
  assert.deepEqual(rulesFor(css, `.${ph}:where(:hover)::placeholder`), [
    'color:#112233',
  ])
  assert.deepEqual(rulesFor(css, `${DARK} .${ph}::placeholder`), [
    'color:var(--s-ink)',
  ])
  assert.deepEqual(rulesFor(css, `${AUTO} .${ph}::placeholder`), [
    'color:var(--s-ink)',
  ])
  assert.deepEqual(rulesFor(css, `.${ph}:where(:disabled)::placeholder`), [
    'color:#445566',
  ])
  assert.deepEqual(rulesFor(css, `:where(.s-site--live) .${ph}::placeholder`), [
    'color:var(--s-brand)',
  ])
  // none of it is written on the control's own rule or the label
  assert.ok(!rulesFor(css, `.${ctl}`).join(';').includes('#112233'))
  assert.ok(!css.includes(`.${ctl}::placeholder`))
})

test('a placeholder colour follows a when layer and an atWidth entry on the pseudo-element too', () => {
  const f = field(
    { placeholder: 'Name' },
    {
      when: [{ state: 'mood', is: 'on', decl: { placeholder: '#abcdef' } }],
      atWidth: [{ min: 300, decl: { placeholder: '#fedcba' } }],
    },
  )
  const { css, html } = compiled([{ ...button(), id: 'b' } as Node, f], 'live')
  const { ph } = classesOf(html)
  assert.ok(ph, html)
  assert.ok(
    css.includes(
      `:where([data-s-mood="on"]) .${ph}::placeholder,.${ph}:where([data-s-mood="on"])::placeholder{color:#abcdef}`,
    ),
    css,
  )
  assert.ok(
    css.includes(
      `@container s-q (min-width:300px){.${ph}::placeholder{color:#fedcba}}`,
    ),
    css,
  )
})

test('a placeholder colour is drawn on a textarea (a message field) and in the editor as on the page', () => {
  const f = field(
    { name: 'message', placeholder: 'Words' },
    {
      base: { placeholder: '#123456' },
    },
  )
  for (const mode of ['live', 'edit'] as const) {
    const { css, html } = compiled(f, mode)
    assert.match(html, /<textarea[^>]* class="c\d+ c\d+"/)
    const { ph } = classesOf(html)
    assert.deepEqual(rulesFor(css, `.${ph}::placeholder`), [
      'opacity:1',
      'color:#123456',
    ])
  }
})

test('two fields with the same placeholder colour share one class, and a field with none has no placeholder class', () => {
  const a = { ...field({}, { base: { placeholder: '#123456' } }), id: 'a' }
  const b = { ...field({}, { base: { placeholder: '#123456' } }), id: 'b' }
  const c = { ...field({}), id: 'c' }
  const { html, css } = compiled([a, b, c])
  const ctls = [...html.matchAll(/<input name="name" class="([^"]+)"/g)].map(
    m => m[1]!,
  )
  assert.equal(ctls.length, 3)
  assert.equal(ctls[0]!.split(' ')[1], ctls[1]!.split(' ')[1])
  assert.equal(ctls[2]!.split(' ').length, 1)
  assert.equal(css.split('::placeholder{color:#123456}').length - 1, 1, css)
})

test("a control size is a variable in each layer and the control's own font-size reads it, kept at 16 px on a phone", () => {
  const f = field(
    { input: 'email' },
    {
      base: { input: { size: 14 } },
      md: { input: { size: 16 } },
      hover: { input: { size: 15 } },
    },
  )
  const { css, html } = compiled(f)
  const { ctl, row } = classesOf(html)
  // the kind's rule is as it was; the control's own rule reads the variable and falls back to it
  assert.ok(
    css.includes(
      `.${ctl}{box-sizing:border-box;width:100%;min-width:0;max-width:100%;min-height:44px;`,
    ),
  )
  assert.ok(css.includes('font-size:max(16px,1em)'))
  assert.deepEqual(rulesFor(css, `.${ctl}`), [
    css.match(new RegExp(`\\.${ctl}\\{([^}]*)\\}`))![1]!,
    '--s-fs:14px;font-size:var(--s-fs,max(16px,1em))',
  ])
  assert.deepEqual(rulesFor(css, `.${ctl}:where(:hover)`), ['--s-fs:15px'])
  assert.deepEqual(rulesFor(css, `:where(.s-site--live) .${ctl}`), [
    '--s-fs:16px',
    'font-size:max(16px,var(--s-fs,1em))',
  ])
  // the label keeps nothing of it
  assert.ok(!rulesFor(css, `.${row}`).join(';').includes('--s-fs'))
})

test('a control size set only in a width layer, a when layer or an atWidth entry still reads the variable, so the floor holds on a phone', () => {
  for (const style of [
    { md: { input: { size: 14 } } },
    { phone: { input: { size: 12 } } },
    { when: [{ state: 'mood', is: 'on', decl: { input: { size: 12 } } }] },
    { atWidth: [{ min: 300, decl: { input: { size: 12 } } }] },
  ]) {
    const { css, html } = compiled(field({}, style))
    const { ctl } = classesOf(html)
    assert.ok(
      rulesFor(css, `.${ctl}`).includes('font-size:var(--s-fs,max(16px,1em))'),
      JSON.stringify(style),
    )
    assert.ok(
      rulesFor(css, `:where(.s-site--live) .${ctl}`).some(r =>
        r.endsWith('font-size:max(16px,var(--s-fs,1em))'),
      ),
      JSON.stringify(style),
    )
  }
})

test('a control size is the control, not the label: a node size still goes on the label, and a select and a textarea take it', () => {
  const f = field(
    { name: 'message' },
    { base: { size: 20, input: { size: 14 } } },
  )
  const { css, html } = compiled(f)
  const { ctl, row } = classesOf(html)
  assert.ok(rulesFor(css, `.${row}`).some(r => r.includes('font-size:20px')))
  assert.ok(rulesFor(css, `.${ctl}`).at(-1)!.includes('--s-fs:14px'))
  const s = compiled(
    field(
      { input: 'select', options: OPTS },
      { base: { input: { size: 14 } } },
    ),
  )
  assert.ok(
    rulesFor(s.css, `.${classesOf(s.html).ctl}`)
      .at(-1)!
      .includes('--s-fs:14px'),
  )
})

test('a colour scheme is written on a field control, never the label, and on a button as on any node', () => {
  const f = field(
    { input: 'date' },
    {
      base: { colorScheme: 'light' },
      dark: { colorScheme: 'dark' },
    },
  )
  const { css, html } = compiled(f)
  const { ctl, row } = classesOf(html)
  assert.deepEqual(rulesFor(css, `.${ctl}`).slice(-1), ['color-scheme:light'])
  assert.deepEqual(rulesFor(css, `${DARK} .${ctl}`), ['color-scheme:dark'])
  assert.ok(!css.includes(`.${row}{color-scheme`), css)
  assert.ok(!rulesFor(css, `.${row}`).join(';').includes('color-scheme'))
  // a tick control and a range take it on the control too
  for (const input of ['checkbox', 'switch', 'range'])
    for (const base of [{}, { appearance: 'none' }]) {
      if (input === 'switch' && 'appearance' in base) continue
      const c = compiled(
        field({ input }, { base: { ...base, colorScheme: 'light' } }),
      )
      const k = /<input[^>]* class="(c\d+)/.exec(c.html)![1]!
      assert.ok(
        rulesFor(c.css, `.${k}`).some(r => r.includes('color-scheme:light')),
        `${input} ${JSON.stringify(base)}`,
      )
    }
  const b = compiled(
    button({ base: { colorScheme: 'light' }, dark: { colorScheme: 'normal' } }),
  )
  const k = /<[a-z]+[^>]* class="(c\d+)"[^>]*>Go</.exec(b.html)![1]!
  assert.ok(
    rulesFor(b.css, `.${k}`).some(r => r.includes('color-scheme:light')),
  )
  assert.deepEqual(rulesFor(b.css, `${DARK} .${k}`), ['color-scheme:normal'])
})

// ---- a document that uses none of it

test('a document with none of these writes no placeholder, size variable or colour scheme: text, email, number, date, message, select and drawn checkbox fields and a button, live and in the editor, with and without centreMaxWidth', () => {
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
    {
      ...formOf(
        f(
          't',
          { placeholder: 'Type' },
          {
            base: { size: 14, padding: 4, input: { bg: 'bg', color: 'brand' } },
            hover: { input: { border: 'ink' } },
            dark: { input: { bg: 'ink' } },
            phone: { input: { radius: 2 } },
          },
        ),
        f('e', { name: 'email', input: 'email', placeholder: 'you@x.y' }),
        f('n', { input: 'number', min: 1, max: 9, step: 2 }),
        f('d', { input: 'date' }),
        f(
          'm',
          { name: 'message', placeholder: 'Words' },
          { base: { input: { border: 'line' } }, disabled: { opacity: 0.5 } },
        ),
        f(
          's',
          {
            input: 'select',
            options: [{ value: 'a', label: 'A' }],
            placeholder: 'Pick',
          },
          { base: { appearance: 'none' } },
        ),
        f(
          'c',
          { input: 'checkbox' },
          { base: { appearance: 'none', input: { width: 20 } } },
        ),
        {
          id: 'go',
          kind: 'button',
          name: 'go',
          slot: {},
          props: { label: 'Go' },
          style: {
            base: { bg: 'brand' },
            hover: { bg: 'ink' },
            focus: { outline: { color: 'brand' } },
          },
        } as Node,
      ),
      name: 'fm',
    },
  ])
  for (const centre of [false, true])
    for (const mode of ['live', 'edit'] as const) {
      const r = compilePage({ ...doc, centreMaxWidth: centre }, 'home', {
        registry: reg,
        mode,
      })
      assert.ok(r.ok)
      const at = `${centre} ${mode}`
      assert.ok(!r.css.includes('::placeholder'), `${at}: ::placeholder`)
      assert.ok(!r.css.includes('--s-fs'), `${at}: --s-fs`)
      assert.ok(!r.css.includes('font-size:var('), `${at}: font-size:var(`)
      // the site's own scheme rules write color-scheme; no control does
      const control = r.css.replace(/\.s-site\.s-scheme-\w+\{[^}]*\}/g, '')
      assert.ok(!/(^|[;{])color-scheme:/.test(control), `${at}: color-scheme`)
    }
})

// ---- a surface

const surfaceOf = (props: Record<string, unknown>, style: unknown) =>
  surfaceDoc(
    n('fm', 'form', {
      children: [
        n('f', 'field', {
          props: { name: 'name', label: 'Who', ...props },
          style,
        }),
        n('b', 'button', {
          props: { label: 'Go' },
          style: { base: { colorScheme: 'light' } },
        }),
      ],
    }),
  )

test('a surface takes a placeholder colour, a control size and a colour scheme as a site does, and refuses them where a site does', () => {
  const style = {
    base: {
      placeholder: 'muted',
      colorScheme: 'light',
      input: { size: 14 },
    },
    dark: { placeholder: 'ink' },
  }
  assert.deepEqual(found(surfaceOf({ placeholder: 'Who' }, style)), [])
  const r = compileSurface(surfaceOf({ placeholder: 'Who' }, style), {
    registry: surfaceRegistry(),
    profile: PROFILE,
    links: { page: s => s, file: () => '' },
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  assert.match(r.css, /::placeholder\{opacity:1\}/)
  assert.match(r.css, /::placeholder\{color:var\(--s-muted\)\}/)
  assert.match(
    r.css,
    /--s-fs:14px;[^}]*font-size:var\(--s-fs,max\(16px,1em\)\)\}/,
  )
  assert.match(r.css, /color-scheme:light/)
  // judged there as on a site
  const refused = (props: Record<string, unknown>, s: unknown) =>
    validateSite(surfaceOf(props, s), surfaceRegistry(), PROFILE).map(p => [
      p.nodeId,
      p.path,
    ])
  assert.deepEqual(
    refused({ input: 'checkbox' }, { base: { placeholder: 'muted' } }).filter(
      x => x[0] === 'f' && String(x[1]).startsWith('style'),
    ),
    [['f', 'style.base.placeholder']],
  )
  assert.deepEqual(
    refused({}, { base: { input: { size: 3 } } }).filter(x => x[0] === 'f'),
    [['f', 'style.base.input']],
  )
})

// ---- wave 3: the text control's forms and 1.23's beside the width layers, atWidth, has and disabled

test("a text control's size, placeholder and scheme, and a textarea's fieldSizing and resize, compile in md, sm, an atWidth and a has entry, the placeholder in disabled, and the phone floor stays last whatever layer set the size", () => {
  const words = {
    id: 't',
    kind: 'text',
    name: 'T',
    slot: {},
    props: { runs: [{ text: 'Hi' }] },
  } as Node
  const at = (id: string, label: string, props: object, style: unknown) =>
    ({
      id,
      kind: 'field',
      name: id,
      slot: {},
      props: { label, ...props },
      style,
    }) as Node
  const EMAIL = { name: 'email', input: 'email' }
  const DECL = {
    input: { size: 14 },
    placeholder: 'muted',
    colorScheme: 'light',
    fieldSizing: 'content',
  }
  const nodes = [
    words,
    at('a', 'Md', EMAIL, { md: { ...DECL, input: { size: 15 } }, sm: DECL }),
    at('b', 'At', EMAIL, { atWidth: [{ min: 300, decl: DECL }] }),
    at('c', 'Has', EMAIL, { has: [{ before: 'text', decl: DECL }] }),
    at(
      'm',
      'Msg',
      { name: 'message', rows: 2 },
      {
        md: { resize: 'none' },
        sm: { resize: 'vertical' },
        atWidth: [{ min: 300, decl: { resize: 'none' } }],
        has: [{ before: 'text', decl: { resize: 'vertical' } }],
        disabled: { placeholder: 'brand' },
      },
    ),
  ]
  assert.deepEqual(validateSite(docOf(...nodes), reg), [])
  const { html, css } = compiled(nodes)
  const ctl = (label: string) => {
    const m = new RegExp(
      `>${label}<(?:input|textarea)[^>]* class="(c[0-9a-z]+)(?: (c[0-9a-z]+))?"`,
    ).exec(html)
    assert.ok(m, html)
    return { c: m[1]!, ph: m[2] }
  }
  const a = ctl('Md')
  const b = ctl('At')
  const c = ctl('Has')
  const m = ctl('Msg')
  const LIVE = ':where(.s-site--live)'
  const SET = '--s-fs:14px;color-scheme:light;field-sizing:content'
  // md and sm, in their bands, each its own rule on the control and on the placeholder
  const md = css.indexOf('@media (max-width: 767px){')
  const sm = css.indexOf('@media (max-width: 639px){')
  const phone = css.indexOf('@media (max-width: 600px){')
  assert.ok(md > 0 && sm > md && phone > sm, css)
  const band = (from: number) => css.slice(from, css.indexOf('}}', from) + 2)
  assert.ok(
    band(md).includes(
      `${LIVE} .${a.c}{--s-fs:15px;color-scheme:light;field-sizing:content}`,
    ),
    band(md),
  )
  assert.ok(band(sm).includes(`${LIVE} .${a.c}{${SET}}`), band(sm))
  assert.ok(
    band(sm).includes(`${LIVE} .${a.ph}::placeholder{color:var(--s-muted)}`),
  )
  assert.ok(band(md).includes(`${LIVE} .${m.c}{resize:none}`), band(md))
  assert.ok(band(sm).includes(`${LIVE} .${m.c}{resize:vertical}`), band(sm))
  // an atWidth entry is its own container rule; a has entry is merged into the base
  assert.ok(css.includes(`@container s-q (min-width:300px){.${b.c}{${SET}}}`))
  assert.ok(
    css.includes(
      `@container s-q (min-width:300px){.${b.ph}::placeholder{color:var(--s-muted)}}`,
    ),
  )
  assert.ok(
    css.includes(`@container s-q (min-width:300px){.${m.c}{resize:none}}`),
  )
  assert.deepEqual(rulesFor(css, `.${c.c}`).slice(-1), [
    `${SET};font-size:var(--s-fs,max(16px,1em))`,
  ])
  assert.ok(css.includes(`.${c.ph}::placeholder{color:var(--s-muted)}`))
  assert.ok(css.includes(`.${m.c}{resize:vertical}`))
  assert.ok(
    css.includes(
      `.${m.ph}:where(:disabled)::placeholder{color:var(--s-brand)}`,
    ),
  )
  // each control reads the variable, and the floor is in the phone block, after md and sm, for every field whatever set its size
  for (const x of [a, b, c]) {
    assert.ok(
      css.includes(`.${x.c}{font-size:var(--s-fs,max(16px,1em))}`) ||
        rulesFor(css, `.${x.c}`).some(r =>
          r.endsWith('font-size:var(--s-fs,max(16px,1em))'),
        ),
      x.c,
    )
    assert.ok(
      band(phone).includes(
        `${LIVE} .${x.c}{font-size:max(16px,var(--s-fs,1em))}`,
      ),
      band(phone),
    )
  }
})

test('the has entry of a tick field refuses the placeholder, input.size, fieldSizing and resize at the entry, as a layer does', () => {
  const words = {
    id: 't',
    kind: 'text',
    name: 'T',
    slot: {},
    props: { runs: [{ text: 'Hi' }] },
  } as Node
  const box = field(
    { input: 'checkbox' },
    {
      has: [
        {
          before: 'text',
          decl: {
            placeholder: 'muted',
            input: { size: 14 },
            fieldSizing: 'content',
            resize: 'none',
          },
        },
      ],
    },
  )
  assert.deepEqual(
    validateSite(docOf(words, box), reg)
      .filter(p => p.nodeId === 'f')
      .map(p => p.path),
    [
      'style.has[0].decl.input.size',
      'style.has[0].decl.fieldSizing',
      'style.has[0].decl.resize',
      'style.has[0].decl.placeholder',
    ],
  )
  // a field is a leaf: the focusWithin around it is a container's, and a container takes no placeholder there
  assert.deepEqual(
    validateSite(
      siteWith([
        {
          id: 'fm',
          kind: 'form',
          name: 'Fm',
          slot: {},
          style: { focusWithin: { placeholder: 'muted' } },
          children: [field({ input: 'email' })],
        } as Node,
      ]),
      reg,
    ).map(p => [p.nodeId, p.path]),
    [['fm', 'style.focusWithin.placeholder']],
  )
})
