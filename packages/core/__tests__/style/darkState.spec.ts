import assert from 'node:assert/strict'
import { test } from 'node:test'
import { find, type Look, type Node } from '../../src/document/index.ts'
import { compileStyles } from '../../src/compile/styles.ts'
import { compileSurface } from '../../src/compile/index.ts'
import { rootOf } from '../../src/ops/trees.ts'
import { setStyle } from '../../src/ops/nodes.ts'
import { node, sampleRegistry, siteWith } from '../kit.ts'
import { checkStyle } from '../../src/style/decl.ts'
import { validateSite } from '../../src/validate/index.ts'
import {
  found,
  n,
  PROFILE,
  surfaceDoc,
  surfaceRegistry,
} from '../surfaceKit.ts'
import { put, reg, fs } from '../validate/helpers.ts'

const RING = { x: 0, y: 0, blur: 0, spread: 3, color: '#3b82f680' }
const OUT = { width: 2, color: 'brand', offset: 2 }
const check = (kind: string, style: unknown) =>
  checkStyle(kind as 'button', style)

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

/** Both dark paths of one rule: the saved scheme, then the system's. */
const both = (cls: string, tail: string, decl: string) =>
  `:where(.s-site.s-scheme-dark) .${cls}${tail}{${decl}}` +
  `@media (prefers-color-scheme: dark){:where(.s-site.s-scheme-auto) .${cls}${tail}{${decl}}}`

test('darkHover is a layer of every kind, darkFocus of the kinds that take focus, and a kind without the state refuses it as it refuses focus', () => {
  const hoverKinds = ['box', 'column', 'text', 'image', 'button', 'field']
  for (const kind of hoverKinds)
    assert.deepEqual(
      check(kind, { darkHover: { opacity: 0.5 } }).problems,
      [],
      kind,
    )
  for (const kind of ['button', 'icon', 'field'])
    assert.deepEqual(
      check(kind, { darkFocus: { opacity: 0.5 } }).problems,
      [],
      kind,
    )
  for (const kind of ['box', 'column', 'text', 'image', 'menu', 'details']) {
    assert.deepEqual(check(kind, { focus: { opacity: 0.5 } }).problems, [
      `style.focus does not apply to ${kind}`,
    ])
    assert.deepEqual(check(kind, { darkFocus: { opacity: 0.5 } }).problems, [
      `style.darkFocus does not apply to ${kind}`,
    ])
  }
  assert.deepEqual(check('button', { darkHover: 1 }).problems, [
    'style.darkHover must be an object',
  ])
  assert.deepEqual(check('button', { darkFocus: [] }).problems, [
    'style.darkFocus must be an object',
  ])
})

test('each layer takes the decls its light layer takes, and refuses a bad one at its own path', () => {
  for (const [light, dark] of [
    ['hover', 'darkHover'],
    ['focus', 'darkFocus'],
  ] as const)
    for (const decl of [
      { bg: 'brand', color: 'ink', opacity: 0.8 },
      { shadow: RING },
      { border: { width: 1, color: 'brand' } },
      { outline: OUT },
      { transition: { what: 'colour', ms: 150, ease: 'linear' } },
    ])
      assert.deepEqual(
        [
          check('button', { [light]: decl }).problems,
          check('button', { [dark]: decl }).problems,
        ],
        [[], []],
        `${dark} ${JSON.stringify(decl)}`,
      )
  for (const layer of ['darkHover', 'darkFocus']) {
    assert.deepEqual(check('button', { [layer]: { opacity: 7 } }).problems, [
      `style.${layer}.opacity has a value that is not allowed; it takes ${/it takes (.*)$/.exec(check('button', { hover: { opacity: 7 } }).problems[0]!)![1]}`,
    ])
    assert.deepEqual(check('button', { [layer]: { nope: 1 } }).problems, [
      `style.${layer}.nope is not a style property`,
    ])
    // a decl the kind does not have is refused as the light layer refuses it
    assert.deepEqual(check('box', { [layer]: { outline: OUT } }).problems, [
      layer === 'darkHover'
        ? 'style.darkHover.outline does not apply to box'
        : 'style.darkFocus does not apply to box',
    ])
    // `appearAfter` and the like stay on the base layer
    assert.deepEqual(
      check('button', { [layer]: { appearAfter: 1 } }).problems,
      [`style.${layer}.appearAfter applies on the base layer only`],
    )
  }
})

test('a site colour in either layer is held to the site, as in hover', () => {
  const styles = { colors: [], shadows: [] }
  for (const layer of ['darkHover', 'darkFocus'])
    assert.deepEqual(
      checkStyle(
        'button',
        { [layer]: { bg: { style: 'ghost' } } },
        styles as never,
      ).problems,
      [`style.${layer} uses a colour style "ghost" the site does not have`],
    )
})

test('a button writes dark, then darkHover, then darkFocus, under both dark paths, after the light states and before the width blocks', () => {
  const { css, classOf } = sheet(
    btn({
      base: { bg: 'brand' },
      hover: { bg: 'ink' },
      focus: { opacity: 0.9 },
      dark: { bg: 'bg' },
      darkHover: { bg: 'brand' },
      darkFocus: { shadow: RING },
      tablet: { padding: 4 },
    }),
  )
  const k = classOf.get('b')!
  const d = both(k, '', 'background-color:var(--s-bg)')
  const dh = both(k, ':where(:hover)', 'background-color:var(--s-brand)')
  const df = both(
    k,
    ':where(:focus-visible)',
    'box-shadow:0px 0px 0px 3px #3b82f680',
  )
  assert.ok(css.includes(d + dh + df), css)
  const at = (s: string) => css.indexOf(s)
  assert.ok(at(`.${k}:where(:hover){background-color:var(--s-ink)}`) < at(d))
  assert.ok(at(`.${k}:where(:focus-visible){opacity:0.9}`) < at(d))
  assert.ok(at(df) < at(`@media (max-width: 1024px)`), css)
})

test('a layer alone writes only its own rules, and a node with neither writes none', () => {
  const k = (c: ReturnType<typeof sheet>) => c.classOf.get('b')!
  const h = sheet(btn({ darkHover: { bg: 'brand' } }))
  assert.ok(
    h.css.endsWith(
      both(k(h), ':where(:hover)', 'background-color:var(--s-brand)'),
    ),
    h.css,
  )
  assert.ok(!h.css.includes('focus-visible'))
  const f = sheet(btn({ darkFocus: { opacity: 0.5 } }))
  assert.ok(
    f.css.endsWith(both(k(f), ':where(:focus-visible)', 'opacity:0.5')),
    f.css,
  )
  assert.ok(!f.css.includes(':hover'))
  // an empty layer writes nothing, and a document without the layers keeps the rules it had
  const plain = sheet(btn({ base: { bg: 'brand' }, dark: { bg: 'bg' } }))
  const empty = sheet(
    btn({
      base: { bg: 'brand' },
      dark: { bg: 'bg' },
      darkHover: {},
      darkFocus: {},
    }),
  )
  assert.equal(empty.css, plain.css)
  assert.ok(!/prefers-color-scheme[^}]*:hover/.test(plain.css))
  assert.ok(
    plain.css.endsWith(both(k(plain), '', 'background-color:var(--s-bg)')),
    plain.css,
  )
})

test('a field writes each layer on its label and on its control, with the selector its light layer has', () => {
  const field = (input: string): Node =>
    ({
      id: 'f',
      kind: 'field',
      name: 'F',
      slot: {},
      props: { name: 'email', label: 'Email', input },
      style: {
        base: {
          bg: 'bg',
          transition: { what: 'colour', ms: 150, ease: 'linear' },
        },
        darkHover: { bg: 'ink', opacity: 0.9 },
        darkFocus: { bg: 'brand', margin: 4, opacity: 0.6 },
      },
    }) as Node
  const tree = page({
    id: 'fm',
    kind: 'form',
    name: 'Fm',
    slot: {},
    children: [field('email')],
  })
  const { css, classOf } = compileStyles(tree, {
    look,
    mode: 'live',
    style: { fileUrl: () => undefined, fontFamily: () => 'x' },
  })
  const label = classOf.get('f')!
  const control = classOf.get('f:control')!
  // paint is the control's, the rest the label's; a text field's wrapper is focused through its control, so its label reads :focus-within
  for (const [cls, tail, decl] of [
    [control, ':where(:hover)', 'background-color:var(--s-ink)'],
    [control, ':where(:focus-visible)', 'background-color:var(--s-brand)'],
    [label, ':where(:hover)', 'opacity:0.9'],
    [label, ':where(:focus-within)', 'margin:4px;opacity:0.6'],
  ] as const)
    // the auto rules share one media block, so each rule is looked for by its own text
    for (const scheme of ['dark', 'auto'])
      assert.ok(
        css.includes(
          `:where(.s-site.s-scheme-${scheme}) .${cls}${tail}{${decl}}`,
        ),
        `${scheme} .${cls}${tail}\n${css}`,
      )
  assert.ok(!css.includes(`.${control}:where(:focus-within)`), css)
})

test('a tick box takes darkFocus on its row, where its light focus is', () => {
  const { css, classOf } = sheet({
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
        props: { name: 'ok', label: 'Ok', input: 'checkbox' },
        style: { focus: { opacity: 0.7 }, darkFocus: { opacity: 0.6 } },
      } as Node,
    ],
  })
  const row = classOf.get('f')!
  assert.ok(css.includes(`.${row}:where(:focus-within){opacity:0.7}`), css)
  assert.ok(
    css.includes(both(row, ':where(:focus-within)', 'opacity:0.6')),
    css,
  )
})

test('a darkFocus replacement does not satisfy the outline guard, and none inside either dark layer is held to it', () => {
  const guard =
    /^style\.(\w+)\.outline removes the focus outline and leaves keyboard focus with no mark; give style\.focus a shadow, a border or an outline, or remove this$/
  // light focus would be left with no mark
  for (const darkFocus of [
    { shadow: RING },
    { outline: OUT },
    { border: { width: 2, color: 'brand' } },
  ]) {
    const p = check('button', { base: { outline: 'none' }, darkFocus }).problems
    assert.equal(p.length, 1, JSON.stringify(darkFocus))
    assert.match(p[0]!, guard)
    assert.match(p[0]!, /^style\.base\.outline/)
  }
  assert.deepEqual(
    check('button', {
      base: { outline: 'none' },
      focus: { shadow: RING },
      darkFocus: { shadow: RING },
    }).problems,
    [],
  )
  // none inside a dark state layer needs the light focus layer's replacement, at its own path
  for (const layer of ['darkHover', 'darkFocus']) {
    const p = check('button', { [layer]: { outline: 'none' } }).problems
    assert.equal(p.length, 1, layer)
    assert.match(p[0]!, guard)
    assert.match(p[0]!, new RegExp(`^style\\.${layer}\\.outline`))
    assert.deepEqual(
      check('button', { [layer]: { outline: 'none' }, focus: { shadow: RING } })
        .problems,
      [],
      layer,
    )
    // the dark layer's own ring is not the replacement either
    assert.equal(
      check('button', { [layer]: { outline: 'none', shadow: RING } }).problems
        .length,
      1,
      layer,
    )
  }
})

test('a document refuses a bad layer at its own path', () => {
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
  assert.deepEqual(at('button', { darkHover: { opacity: 9 } }), [
    ['x', 'style.darkHover.opacity'],
  ])
  assert.deepEqual(at('box', { darkFocus: { opacity: 0.5 } }), [
    ['x', 'style.darkFocus'],
  ])
  assert.deepEqual(at('box', { darkHover: { opacity: 0.5 } }), [])
  assert.deepEqual(at('button', { darkFocus: { opacity: 0.5 } }), [])
})

test('a surface takes both layers, refuses a darkFocus on a kind without focus, and draws the rules a site does', () => {
  const style = {
    base: { bg: 'brand' },
    dark: { bg: 'bg' },
    darkHover: { bg: 'ink' },
    darkFocus: { shadow: RING },
  }
  const doc = surfaceDoc(n('b', 'button', { props: { label: 'Go' }, style }))
  assert.deepEqual(found(doc), [])
  const r = compileSurface(doc, {
    registry: surfaceRegistry(),
    profile: PROFILE,
    links: { page: s => s, file: () => '' },
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  assert.ok(
    r.css.includes(
      '@media (prefers-color-scheme: dark){:where(.s-site.s-scheme-auto)',
    ),
  )
  assert.ok(
    r.css.includes('.s-scheme-dark) .') &&
      /:where\(\.s-site\.s-scheme-dark\) \.\w+:where\(:hover\)\{background-color:var\(--s-ink\)\}/.test(
        r.css,
      ),
    r.css,
  )
  assert.ok(
    /:where\(\.s-site\.s-scheme-dark\) \.\w+:where\(:focus-visible\)\{box-shadow:0px 0px 0px 3px #3b82f680\}/.test(
      r.css,
    ),
    r.css,
  )
  const refused = validateSite(
    surfaceDoc(n('bx', 'box', { style: { darkFocus: { opacity: 0.5 } } })),
    surfaceRegistry(),
    PROFILE,
  )
  assert.deepEqual(
    refused.map(x => [x.nodeId, x.path]),
    [['bx', 'style.darkFocus']],
  )
  assert.equal(
    refused[0]!.message,
    'Its style.darkFocus does not apply to box.',
  )
})

test('setStyle takes both layer names and lists them when it refuses another', () => {
  const doc = siteWith([node('b', 'button')])
  const run = (layer: string) =>
    setStyle(doc, sampleRegistry(), {
      op: 'setStyle',
      tree: { page: 'home' },
      id: 'b',
      layer,
      decl: { opacity: 0.5 },
    } as never)
  for (const layer of ['darkHover', 'darkFocus']) {
    const r = run(layer)
    assert.ok(r.ok, layer)
    assert.deepEqual(
      find(rootOf(r.doc, { page: 'home' })!, 'b')?.style?.[layer as 'dark'],
      {
        opacity: 0.5,
      },
    )
  }
  const r = run('darkPressed')
  assert.ok(!r.ok)
  assert.ok(
    !r.ok &&
      ['darkHover', 'darkFocus'].every(l =>
        (r.problems[0] as { allowed?: string[] }).allowed?.includes(l),
      ),
  )
})
