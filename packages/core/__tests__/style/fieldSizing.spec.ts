// Task 1.23: a textarea's `rows` (1 to 20), a field's `fieldSizing: 'content'` and a textarea's `resize` (`none`, `vertical`).
import '../asWritten.ts'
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
const message = (props: Record<string, unknown> = {}, style?: unknown): Node =>
  field({ name: 'message', ...props }, style)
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
const compiled = (nodes: Node | Node[], mode: 'live' | 'edit' = 'live') => {
  const r = compilePage(
    docOf(...(Array.isArray(nodes) ? nodes : [nodes])),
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
/** The class of the field's label and of its control, read from the markup. */
const classesOf = (html: string) => {
  const m = /<label class="(c\d+)"[^>]*>Who<[a-z]+[^>]* class="(c\d+)/.exec(
    html,
  )
  assert.ok(m, html)
  return { row: m[1]!, ctl: m[2]! }
}
const DARK = ':where(.s-site.s-scheme-dark)'
const TEXTS = [undefined, 'text', 'email', 'password', 'search', 'number']
const PICKS = ['select', 'checkbox', 'radio', 'switch', 'range'] as const
const withOptions = (input: string): Record<string, unknown> =>
  input === 'radio' || input === 'select' ? { input, options: OPTS } : { input }

// ---- the forms and their refusals

test('rows is a field prop and fieldSizing and resize are decls of a field only: the key tables list them, and no dark state layer and no disabled layer takes them', () => {
  for (const k of ['fieldSizing', 'resize'] as const) {
    assert.ok(Object.hasOwn(PROPS, k), k)
    assert.ok(KINDS.field.styles.includes(k), k)
    assert.ok(!KINDS.button.styles.includes(k), k)
    assert.ok(!KINDS.text.styles.includes(k), k)
    assert.ok(!DARK_STATE_STYLES.includes(k), k)
    assert.ok(!DISABLED_STYLES.includes(k), k)
  }
  assert.deepEqual(KINDS.field.props.rows, {
    type: 'number',
    min: 1,
    max: 20,
    int: true,
    hint: 'a message field only: how many lines its box shows (default 3)',
  })
})

test('rows is accepted from 1 to 20 on a message field, and a value outside it or that is no whole number is refused at its own path', () => {
  for (const rows of [1, 2, 3, 10, 20])
    assert.deepEqual(said(message({ rows })), [], String(rows))
  // a message that names its input as text is still a textarea
  assert.deepEqual(said(message({ rows: 5, input: 'text' })), [])
  for (const rows of [0, 21, -1, 2.5, '3', null, true]) {
    const r = said(message({ rows }))
    assert.deepEqual(
      r.map(x => x[0]),
      ['props.rows'],
      String(rows),
    )
  }
})

test('rows on a field that is no textarea is refused at props.rows, with what to do', () => {
  const sentence =
    'Only a message field drawn as a textarea takes rows. Remove rows, or make it one: props.name "message", with no input but "text".'
  const cases: Record<string, unknown>[] = [
    { rows: 3 },
    { name: 'email', rows: 3 },
    { name: 'message', input: 'email', rows: 3 },
    { name: 'message', input: 'number', rows: 3 },
    ...PICKS.map(i => ({ ...withOptions(i), rows: 3 })),
  ]
  for (const props of cases)
    assert.deepEqual(
      said(field(props)),
      [['props.rows', sentence]],
      JSON.stringify(props),
    )
})

test('fieldSizing is content in any layer a field takes but a dark state layer and the disabled layer, on a text, email, password, search, number, date, message and select field', () => {
  const layers = {
    base: { fieldSizing: 'content' },
    hover: { fieldSizing: 'content' },
    focus: { fieldSizing: 'content' },
    invalid: { fieldSizing: 'content' },
    dark: { fieldSizing: 'content' },
    md: { fieldSizing: 'content' },
    phone: { fieldSizing: 'content' },
    when: [{ state: 'mood', is: 'on', decl: { fieldSizing: 'content' } }],
    atWidth: [{ min: 300, decl: { fieldSizing: 'content' } }],
  }
  for (const input of [...TEXTS, 'date', 'select'])
    assert.deepEqual(
      said(
        field(
          input === 'select'
            ? withOptions('select')
            : input
              ? { input }
              : { name: 'message' },
          layers,
        ),
      ),
      [],
      String(input),
    )
  assert.deepEqual(said(message({}, layers)), [])
})

test('a bad fieldSizing is refused at its own path with the choice it takes', () => {
  for (const v of ['fixed', 'Content', true, 1, null]) {
    const r = said(message({}, { base: { fieldSizing: v } }))
    assert.deepEqual(
      r.map(x => x[0]),
      ['style.base.fieldSizing'],
      String(v),
    )
  }
  assert.match(
    said(message({}, { base: { fieldSizing: 'fixed' } }))[0]![1]!,
    /^Its style\.base\.fieldSizing has a value that is not allowed; it takes "content", for example "content"/,
  )
})

test('fieldSizing on a checkbox, a radio, a switch or a range is refused at its own path in every layer, since a tick box and a slider have no text to grow with', () => {
  const sentence =
    'Its fieldSizing applies to a text, email, password, search, number, date, time, message or select field only: remove it, or set input to one of them.'
  for (const input of ['checkbox', 'radio', 'switch', 'range'])
    for (const layer of ['base', 'hover', 'phone'])
      assert.deepEqual(
        said(
          field(withOptions(input), { [layer]: { fieldSizing: 'content' } }),
        ),
        [[`style.${layer}.fieldSizing`, sentence]],
        `${input} ${layer}`,
      )
  // a button and a text take no decl of it
  assert.deepEqual(
    said(button({ base: { fieldSizing: 'content' } })).map(x => x[0]),
    ['style.base.fieldSizing'],
  )
  assert.deepEqual(
    said(message({}, { darkHover: { fieldSizing: 'content' } })).map(x => x[0]),
    ['style.darkHover.fieldSizing'],
  )
})

test('resize is none or vertical on a message field in any layer a field takes, and a bad value is refused at its own path', () => {
  for (const v of ['none', 'vertical']) {
    assert.deepEqual(
      said(
        message(
          {},
          {
            base: { resize: v },
            hover: { resize: v },
            dark: { resize: v },
            phone: { resize: v },
            when: [{ state: 'mood', is: 'on', decl: { resize: v } }],
            atWidth: [{ min: 300, decl: { resize: v } }],
          },
        ),
      ),
      [],
      v,
    )
  }
  for (const v of ['both', 'horizontal', 'None', true, 1]) {
    assert.deepEqual(
      said(message({}, { base: { resize: v } })).map(x => x[0]),
      ['style.base.resize'],
      String(v),
    )
  }
  assert.match(
    said(message({}, { base: { resize: 'both' } }))[0]![1]!,
    /^Its style\.base\.resize has a value that is not allowed; it takes "none" or "vertical", for example "none"/,
  )
})

test('resize on a field that is no textarea is refused at its own path, and any other kind refuses it', () => {
  const sentence =
    'Its resize applies to a message field drawn as a textarea only: remove it, or make the field a message with no input but text.'
  for (const props of [
    {},
    { input: 'email' },
    { input: 'number' },
    { name: 'message', input: 'search' },
    ...PICKS.map(withOptions),
  ])
    assert.deepEqual(
      said(field(props, { base: { resize: 'none' } })),
      [['style.base.resize', sentence]],
      JSON.stringify(props),
    )
  assert.deepEqual(
    said(button({ base: { resize: 'none' } })).map(x => x[0]),
    ['style.base.resize'],
  )
  assert.deepEqual(
    said(message({}, { darkFocus: { resize: 'none' } })).map(x => x[0]),
    ['style.darkFocus.resize'],
  )
})

// ---- what compiles

test('rows is the textarea attribute, 3 when the field sets none', () => {
  for (const rows of [1, 4, 20]) {
    const { html } = compiled(message({ rows }))
    assert.match(html, new RegExp(`<textarea[^>]* rows="${rows}"`), html)
  }
  assert.match(compiled(message()).html, /<textarea[^>]* rows="3"/)
  // the editor draws the same box
  assert.match(
    compiled(message({ rows: 6 }), 'edit').html,
    /<textarea[^>]* rows="6"/,
  )
})

test('fieldSizing is field-sizing:content on the control, never the label, in every layer, dark and state', () => {
  const f = message(
    {},
    {
      base: { fieldSizing: 'content', padding: 4 },
      dark: { fieldSizing: 'content' },
      phone: { fieldSizing: 'content' },
    },
  )
  for (const mode of ['live', 'edit'] as const) {
    const { css, html } = compiled(f, mode)
    const { ctl, row } = classesOf(html)
    assert.ok(
      rulesFor(css, `.${ctl}`).some(r => r.includes('field-sizing:content')),
      `${mode}: ${css}`,
    )
    assert.deepEqual(rulesFor(css, `${DARK} .${ctl}`), ['field-sizing:content'])
    assert.ok(!rulesFor(css, `.${row}`).join(';').includes('field-sizing'), css)
  }
  // a select takes it too
  const s = compiled(
    field(withOptions('select'), { base: { fieldSizing: 'content' } }),
  )
  const k = /<select[^>]* class="(c\d+)/.exec(s.html)![1]!
  assert.match(rulesFor(s.css, `.${k}`).at(-1)!, /;field-sizing:content$/)
})

test('resize is written on the control of a textarea, never the label, in every layer, dark and state', () => {
  const f = message(
    {},
    {
      base: { resize: 'none' },
      hover: { resize: 'vertical' },
      dark: { resize: 'vertical' },
    },
  )
  for (const mode of ['live', 'edit'] as const) {
    const { css, html } = compiled(f, mode)
    const { ctl, row } = classesOf(html)
    assert.deepEqual(rulesFor(css, `.${ctl}`).slice(-1), ['resize:none'])
    assert.ok(css.includes(`.${ctl}:where(:hover){resize:vertical}`), css)
    assert.deepEqual(rulesFor(css, `${DARK} .${ctl}`), ['resize:vertical'])
    assert.ok(!rulesFor(css, `.${row}`).join(';').includes('resize'), css)
  }
})

test('a field that sets none of them compiles as before: no field-sizing, no resize, rows 3; and an explicit rows 3 compiles byte for byte as no rows', () => {
  const f = (id: string, props: object, style?: object): Node =>
    ({
      id,
      kind: 'field',
      name: id,
      slot: {},
      props: { name: 'name', label: id, post: id, ...props },
      ...(style ? { style } : {}),
    }) as Node
  const kids = (rows: object) => [
    f('t', { placeholder: 'Type' }, { base: { padding: 4 } }),
    f(
      'm',
      { name: 'message', placeholder: 'Words', ...rows },
      {
        base: { input: { border: 'line' } },
        hover: { input: { border: 'ink' } },
      },
    ),
    f(
      's',
      { input: 'select', options: OPTS },
      { base: { appearance: 'none' } },
    ),
    f('c', { input: 'checkbox' }, { base: { appearance: 'none' } }),
  ]
  for (const centre of [false, true])
    for (const mode of ['live', 'edit'] as const) {
      const out = (rows: object) => {
        const r = compilePage(
          { ...docOf(...kids(rows)), centreMaxWidth: centre },
          'home',
          { registry: reg, mode },
        )
        assert.ok(r.ok)
        return r
      }
      const bare = out({})
      const three = out({ rows: 3 })
      const at = `${centre} ${mode}`
      assert.ok(!bare.css.includes('field-sizing'), `${at}: field-sizing`)
      assert.ok(!/(^|[;{])resize:/.test(bare.css), `${at}: resize`)
      assert.match(bare.html, /<textarea[^>]* rows="3"/)
      assert.equal(three.html, bare.html, at)
      assert.equal(three.css, bare.css, at)
    }
})

// ---- a surface

const surfaceOf = (props: Record<string, unknown>, style: unknown) =>
  surfaceDoc(
    n('fm', 'form', {
      children: [
        n('f', 'field', {
          props: { name: 'message', label: 'Who', ...props },
          style,
        }),
      ],
    }),
  )

test('a surface takes rows, fieldSizing and resize as a site does, and refuses them where a site does', () => {
  const style = {
    base: { fieldSizing: 'content', resize: 'none' },
    dark: { resize: 'vertical' },
  }
  assert.deepEqual(found(surfaceOf({ rows: 5 }, style)), [])
  const r = compileSurface(surfaceOf({ rows: 5 }, style), {
    registry: surfaceRegistry(),
    profile: PROFILE,
    links: { page: s => s, file: () => '' },
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  const rowsOf = (t: unknown): unknown =>
    !t || typeof t !== 'object'
      ? undefined
      : (t as { tag?: string }).tag === 'textarea'
        ? (t as { attrs: { rows?: unknown } }).attrs.rows
        : ((t as { children?: unknown[] }).children ?? [])
            .map(rowsOf)
            .find(x => x !== undefined)
  assert.equal(rowsOf(r.tree), 5)
  assert.match(r.css, /field-sizing:content/)
  assert.match(r.css, /resize:none/)
  assert.match(r.css, /resize:vertical/)
  // judged there as on a site
  const refused = (props: Record<string, unknown>, s: unknown) =>
    validateSite(surfaceOf(props, s), surfaceRegistry(), PROFILE)
      .filter(p => p.nodeId === 'f')
      .map(p => p.path)
  assert.deepEqual(refused({ rows: 0 }, undefined), ['props.rows'])
  assert.deepEqual(refused({ rows: 5, input: 'search' }, undefined), [
    'props.rows',
  ])
  assert.deepEqual(refused({ input: 'search' }, { base: { resize: 'none' } }), [
    'style.base.resize',
  ])
})
