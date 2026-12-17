import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Look, Node } from '../../src/document/index.ts'
import { compileStyles } from '../../src/compile/styles.ts'
import { checkStyle, declCss, PROPS } from '../../src/style/decl.ts'
import { DECL_SCHEMAS } from '../../src/style/declSchema.ts'
import { validateSite } from '../../src/validate/index.ts'
import {
  found,
  n,
  PROFILE,
  surfaceDoc,
  surfaceRegistry,
} from '../surfaceKit.ts'
import { put, reg, fs } from '../validate/helpers.ts'

const ctx = { fileUrl: () => undefined, fontFamily: () => 'x' }
const RING = { x: 0, y: 0, blur: 0, spread: 3, color: '#3b82f680' }
const OUT = { width: 2, color: 'brand', offset: 2 }

const check = (kind: string, style: unknown) =>
  checkStyle(kind as 'button', style)
const css = (kind: string, style: unknown) => {
  const r = check(kind, style)
  assert.deepEqual(r.problems, [])
  return r.style!
}

test('outline takes none or { width, color, offset } and writes exactly that', () => {
  assert.equal(
    declCss(css('button', { base: { outline: OUT } }).base!, ctx),
    'outline:2px solid var(--s-brand);outline-offset:2px',
  )
  assert.equal(
    declCss(
      css('button', {
        base: { outline: { width: 1, color: '#3b82f680', offset: -2 } },
      }).base!,
      ctx,
    ),
    'outline:1px solid #3b82f680;outline-offset:-2px',
  )
  assert.equal(
    declCss(
      css('button', {
        base: { outline: { width: 3, color: { style: 'x' }, offset: 0 } },
      }).base!,
      ctx,
    ),
    'outline:3px solid var(--s-c-x);outline-offset:0px',
  )
  const s = css('button', {
    base: { outline: 'none' },
    focus: { shadow: RING },
  })
  assert.equal(declCss(s.base!, ctx), 'outline:none')
})

test('each bad outline is refused at its own path with a sentence that says what to do', () => {
  const at = (kind: string, outline: unknown) => {
    const r = check(kind, { base: { outline } })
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
    { width: 2, color: 'brand' },
    { width: 2, offset: 2 },
    { color: 'brand', offset: 2 },
    { ...OUT, style: 'dashed' },
    { ...OUT, extra: 1 },
    { ...OUT, width: 0 },
    { ...OUT, width: 65 },
    { ...OUT, width: -1 },
    { ...OUT, width: '2' },
    { ...OUT, width: NaN },
    { ...OUT, offset: 101 },
    { ...OUT, offset: -101 },
    { ...OUT, offset: '2' },
    { ...OUT, offset: Infinity },
    { ...OUT, color: 'red' },
    { ...OUT, color: 'red;}' },
    { ...OUT, color: { style: 'A b' } },
  ])
    assert.match(
      at('button', v),
      /^style\.base\.outline has a value that is not allowed; it takes /,
      JSON.stringify(v),
    )
  assert.match(at('button', 'auto'), /"none"/)
})

test('outline applies to a button, an icon and a field, and to no other kind', () => {
  for (const kind of ['button', 'icon', 'field'])
    assert.deepEqual(check(kind, { base: { outline: OUT } }).problems, [], kind)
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
    'details',
    'video',
    'shape',
    'form',
    'table',
  ])
    assert.deepEqual(
      check(kind, { base: { outline: OUT } }).problems,
      [`style.base.outline does not apply to ${kind}`],
      kind,
    )
})

test('none is refused unless the focus layer draws a shadow, a border or an outline, and the refusal sits at the outline', () => {
  const ring = { shadow: RING }
  for (const focus of [
    ring,
    { border: { width: 2, color: 'brand' } },
    { borderBottom: { width: 2, color: 'brand' } },
    { outline: OUT },
    { shadow: 'soft' },
  ])
    assert.deepEqual(
      check('button', { base: { outline: 'none' }, focus }).problems,
      [],
      JSON.stringify(focus),
    )
  // none on the focus layer itself needs the replacement beside it
  assert.deepEqual(
    check('button', { focus: { outline: 'none', ...ring } }).problems,
    [],
  )
  for (const style of [
    { base: { outline: 'none' } },
    { base: { outline: 'none' }, focus: {} },
    { base: { outline: 'none' }, focus: { bg: 'brand' } },
    { base: { outline: 'none' }, focus: { borderColor: 'brand' } },
    { base: { outline: 'none' }, focus: { outline: 'none' } },
    { base: { outline: 'none' }, hover: ring },
    { base: { outline: 'none' }, dark: ring },
    { focus: { outline: 'none' } },
  ]) {
    const p = check('button', style).problems
    assert.equal(
      p.length,
      Object.values(style).filter(l => l.outline === 'none').length,
      JSON.stringify(style),
    )
    assert.match(
      p[0]!,
      /^style\.(base|focus)\.outline removes the focus outline and leaves keyboard focus with no mark; give style\.focus a shadow, a border or an outline, or remove this$/,
    )
  }
  // a layer that is not the base is held to the same guard, and so is a `when` layer
  assert.match(
    check('button', { hover: { outline: 'none' } }).problems[0]!,
    /^style\.hover\.outline removes the focus outline/,
  )
  assert.match(
    check('field', {
      when: [{ state: 'tab', is: 'on', decl: { outline: 'none' } }],
    }).problems[0]!,
    /^style\.when\[0\]\.decl\.outline removes the focus outline/,
  )
  // the replacement can come from an outline that is none only if something else is drawn
  assert.equal(
    check('button', {
      base: { outline: 'none' },
      focus: { outline: 'none', ...ring },
    }).problems.length,
    0,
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
          width: { type: 'number', minimum: 1, maximum: 64 },
          color: DECL_SCHEMAS.color,
          offset: { type: 'number', minimum: -100, maximum: 100 },
        },
        required: ['width', 'color', 'offset'],
        additionalProperties: false,
      },
    ],
  })
})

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
const page = (child: Node): Node => ({
  id: 'root',
  kind: 'free',
  name: 'P',
  slot: {},
  children: [child],
})
const sheet = (child: Node) =>
  compileStyles(page(child), {
    look,
    mode: 'live',
    style: { fileUrl: () => undefined, fontFamily: () => 'x' },
  })
const btn = (style: unknown): Node =>
  ({
    id: 'b',
    kind: 'button',
    name: 'B',
    slot: {},
    props: { label: 'Go', link: { url: 'https://x.org' } },
    style,
  }) as Node

test("a button writes its outline in the layer it was set, after core's own focus rule in the page", () => {
  const { css: out, classOf } = sheet(
    btn({
      base: { outline: 'none' },
      focus: { shadow: RING, outline: OUT },
    }),
  )
  const k = classOf.get('b')!
  assert.ok(out.includes(`.${k}{`) && /\.c\d+\{[^}]*outline:none/.test(out))
  assert.ok(
    out.includes(
      `.${k}:where(:focus-visible){box-shadow:0px 0px 0px 3px #3b82f680;outline:2px solid var(--s-brand);outline-offset:2px}`,
    ),
    out,
  )
})

test('a field writes its outline on the control, never on the label, and its focus layer on the control reads :focus-visible', () => {
  const field = (input: string): Node =>
    ({
      id: 'f',
      kind: 'field',
      name: 'F',
      slot: {},
      props: { name: 'email', label: 'Email', input },
      style: {
        base: { outline: 'none' },
        focus: { shadow: RING, outline: { width: 1, color: 'ink', offset: 0 } },
      },
    }) as Node
  for (const input of ['email', 'checkbox']) {
    const tree = page({
      id: 'fm',
      kind: 'form',
      name: 'Fm',
      slot: {},
      children: [field(input)],
    })
    const { css: out, classOf } = compileStyles(tree, {
      look,
      mode: 'live',
      style: { fileUrl: () => undefined, fontFamily: () => 'x' },
    })
    const label = classOf.get('f')!
    const control = classOf.get('f:control')!
    assert.ok(out.includes(`.${control}{`), input)
    const rulesFor = (c: string) =>
      out.split('}').filter(r => new RegExp(`\\.${c}(:|\\{|,)`).test(r))
    assert.ok(
      rulesFor(control).some(r => r.includes('outline:none')),
      `${input}: control none`,
    )
    assert.ok(
      rulesFor(control).some(
        r =>
          r.includes(':where(:focus-visible){') &&
          r.includes('outline:1px solid var(--s-ink);outline-offset:0px'),
      ),
      `${input}: control focus outline`,
    )
    assert.ok(
      !rulesFor(label).some(r => r.includes('outline')),
      `${input}: label has no outline`,
    )
  }
})

test('a node with no outline compiles as before', () => {
  const a = sheet(btn({ base: { padding: 4 }, focus: { shadow: RING } })).css
  assert.ok(!a.includes('outline'))
})

test('outline is accepted on a surface, and none is held to the same guard there', () => {
  const doc = (style: unknown) =>
    surfaceDoc(n('b', 'button', { props: { label: 'Go' }, style }))
  assert.deepEqual(found(doc({ base: { outline: OUT } })), [])
  assert.deepEqual(
    found(doc({ base: { outline: 'none' }, focus: { shadow: RING } })),
    [],
  )
  const refused = validateSite(
    doc({ base: { outline: 'none' } }),
    surfaceRegistry(),
    PROFILE,
  )
  assert.deepEqual(
    refused.map(x => [x.nodeId, x.path]),
    [['b', 'style.base.outline']],
  )
  assert.match(
    refused[0]!.message,
    /give style\.focus a shadow, a border or an outline, or remove this/,
  )
})

test('a document refuses a bad outline at style.<layer>.outline and a kind without one at the same path', () => {
  const at = (kind: string, style: unknown) =>
    validateSite(
      put({
        id: 'x',
        kind,
        name: 'X',
        slot: fs(),
        props: kind === 'button' ? { label: 'Go' } : {},
        style,
        children: [],
      } as Node),
      reg,
    ).map(p => [p.nodeId, p.path])
  assert.deepEqual(
    at('button', { hover: { outline: { ...OUT, width: 99 } } }),
    [['x', 'style.hover.outline']],
  )
  assert.deepEqual(at('box', { base: { outline: OUT } }), [
    ['x', 'style.base.outline'],
  ])
  assert.deepEqual(at('button', { base: { outline: OUT, extra: 1 } }), [
    ['x', 'style.base.extra'],
  ])
})
