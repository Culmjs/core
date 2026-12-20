// A `when` entry's own `hover`, `dark` and `darkHover`.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compilePage, compileSurface } from '../../src/compile/index.ts'
import { compileStyles } from '../../src/compile/styles.ts'
import type { Node, SiteDocument, Style } from '../../src/index.ts'
import { validateSite } from '../../src/index.ts'
import { plan } from '../../src/ops/index.ts'
import { shownAtLayout } from '../../src/document/visibility.ts'
import { nodeFonts } from '../../src/style/fonts.ts'
import { checkStyle } from '../../src/style/decl.ts'
import { focusMarkProblems } from '../../src/validate/focusMark.ts'
import { LOOK, node, sampleRegistry, siteWith, text } from '../kit.ts'
import { n, PROFILE, surfaceDoc, surfaceRegistry } from '../surfaceKit.ts'

const reg = sampleRegistry()
const ctx = { fileUrl: () => undefined, fontFamily: () => 'x' }
const said = (kind: string, entry: object) =>
  checkStyle(kind as 'box', {
    when: [{ state: 's', is: 'on', decl: {}, ...entry }],
  }).problems
const sheet = (kind: Node['kind'], style: Style, dir?: 'rtl') => {
  const r = compileStyles(
    { ...node('b', kind), style },
    { look: LOOK, mode: 'live', style: ctx, ...(dir ? { dir } : {}) },
  )
  return { css: r.css, c: `.${r.classOf.get('b')}` }
}

test('an entry writes its decl, its hover, its dark and its darkHover in that order, each at the weight of the entry', () => {
  const { css, c } = sheet('button', {
    when: [
      {
        state: 's',
        is: 'on',
        decl: { bg: 'line' },
        hover: { bg: 'muted' },
        dark: { bg: 'ink' },
        darkHover: { bg: 'brand' },
      },
    ],
  })
  const on = `[data-s-s="on"]`
  const rule = (tail: string, bg: string) =>
    `${c}:where(${on},${on} *)${tail}{background-color:var(--s-${bg})}`
  const dark = (tail: string, bg: string) =>
    `${rule(`:where(.s-site.s-scheme-dark *)${tail}`, bg)}@media (prefers-color-scheme: dark){${rule(`:where(.s-site.s-scheme-auto *)${tail}`, bg)}}`
  assert.ok(
    css.includes(
      `:where(${on}) ${c},${c}:where(${on}){background-color:var(--s-line)}` +
        rule(':where(:hover)', 'muted') +
        dark('', 'ink') +
        dark(':where(:hover)', 'brand'),
    ),
    css,
  )
})

test('decl is required and may be empty; each other part is optional, an object, and no other key is taken', () => {
  assert.deepEqual(said('button', {}), [])
  for (const part of ['hover', 'dark', 'darkHover'])
    assert.deepEqual(said('button', { [part]: { bg: 'ink' } }), [], part)
  assert.deepEqual(
    checkStyle('button', {
      when: [{ state: 's', is: 'on', dark: { bg: 'ink' } }],
    }).problems,
    [
      'style.when[0] has no decl: give it one, which may be empty, as "decl": {}',
    ],
  )
  assert.deepEqual(said('button', { pressed: { bg: 'ink' } }), [
    'style.when[0] is not a state, a value and a style',
  ])
  for (const part of ['hover', 'dark', 'darkHover'])
    assert.deepEqual(said('button', { [part]: 'ink' }), [
      `style.when[0].${part} must be an object`,
    ])
})

test('each part takes what the layer of its name takes, and refuses the rest at its own path', () => {
  assert.deepEqual(said('box', { darkHover: { padding: 4 } }), [
    'style.when[0].darkHover.padding is not allowed: a dark layer of a state changes paint only; set it in style.when[0].hover, which applies in dark too',
  ])
  assert.deepEqual(
    said('box', { hover: { padding: 4 }, dark: { padding: 4 } }),
    [],
  )
  for (const part of ['hover', 'dark', 'darkHover']) {
    assert.match(
      said('button', { [part]: { outline: 'none' } })[0]!,
      new RegExp(`^style\\.when\\[0\\]\\.${part}\\.outline does not belong`),
    )
    assert.deepEqual(said('box', { [part]: { animate: 'spin' } }), [
      `style.when[0].${part}.animate applies on the base layer only`,
    ])
    assert.deepEqual(said('box', { [part]: { color: 'red' } }).length, 1)
  }
})

test('a transform restates the parts under it, a right-to-left page mirrors each part, and z gets a position', () => {
  const { css } = sheet('box', {
    base: { rotate: 3 },
    when: [
      {
        state: 's',
        is: 'on',
        decl: { scale: 2 },
        hover: { skew: { x: 5, y: 0 } },
      },
    ],
  })
  const hover = /:where\(:hover\)\{([^}]*)\}/.exec(css)![1]!
  assert.match(hover, /rotate\(3deg\).*scale\(2\)/)
  const rtl = sheet(
    'box',
    {
      when: [
        { state: 's', is: 'on', decl: {}, dark: { padding: [0, 1, 0, 2] } },
      ],
    },
    'rtl',
  ).css
  assert.match(rtl, /padding:0px 2px 0px 1px/)
  const z = sheet('box', {
    when: [{ state: 's', is: 'on', decl: {}, hover: { z: 2 } }],
  })
  assert.ok(z.css.includes(`${z.c}{position:relative}`), z.css)
  assert.match(z.css, /:where\(:hover\)\{z-index:2\}/)
})

test('the readers of a style see each part: the focus guard, the fonts, what can be shown and what is hidden', () => {
  const shadow = [{ x: 0, y: 0, blur: 0, spread: 3, color: '#3b82f6' }]
  const ring = (part: string) =>
    focusMarkProblems({
      focus: { outline: 'none', shadow },
      when: [{ state: 's', is: 'on', decl: {}, [part]: { shadow: 'soft' } }],
    })
  for (const part of ['decl', 'hover', 'dark', 'darkHover']) {
    const got = ring(part)
    assert.deepEqual(
      got.map(x => x.path),
      [`style.when[0].${part}.shadow`],
    )
    assert.equal(/dark scheme/.test(got[0]!.message), part.startsWith('dark'))
  }
  const font = 'sys:mono' as never
  const t = text('t', 'x', {
    style: { when: [{ state: 's', is: 'on', decl: {}, hover: { font } }] },
  })
  assert.deepEqual(nodeFonts({}, t), [font])
  const hid: Node = {
    ...node('b', 'box'),
    style: {
      base: { hidden: true },
      when: [{ state: 's', is: 'on', decl: {}, dark: { hidden: false } }],
    },
  }
  assert.equal(shownAtLayout(hid, 'desktop'), true)
  const doc = siteWith([
    {
      ...node('h', 'box', [
        text('req', 'x', {
          required: true,
          style: {
            when: [{ state: 's', is: 'on', decl: {}, dark: { hidden: true } }],
          },
        }),
      ]),
      state: [{ name: 's', values: 'on-off', initial: 'off' }],
    },
  ])
  assert.deepEqual(
    validateSite(doc, reg).map(p => p.path),
    ['style.when.0.dark.hidden'],
  )
})

test('setStyle writes and clears one part of an entry, and an entry with nothing left is gone', () => {
  const run = (doc: SiteDocument, layer: string | undefined, decl: object) =>
    plan(doc, reg, {
      site: 's',
      baseRevision: 0,
      key: 'k',
      ops: [
        {
          op: 'setStyle',
          tree: { page: 'home' },
          id: 'b',
          layer: {
            when: { state: 's', is: 'on', ...(layer ? { layer } : {}) },
          },
          decl,
        } as never,
      ],
    })
  let doc = siteWith([
    {
      ...node('b', 'button'),
      props: { label: 'go' },
      state: [{ name: 's', values: 'on-off', initial: 'off' }],
    },
  ])
  const set = (layer: string | undefined, decl: object) => {
    const r = run(doc, layer, decl)
    assert.ok(r.ok, JSON.stringify(r))
    doc = r.doc
    return doc.pages[0]!.root.children![0]!.style?.when
  }
  const e = { state: 's', is: 'on', decl: {} }
  assert.deepEqual(set('dark', { bg: 'ink' }), [{ ...e, dark: { bg: 'ink' } }])
  assert.deepEqual(set(undefined, { bg: 'line' }), [
    { ...e, decl: { bg: 'line' }, dark: { bg: 'ink' } },
  ])
  assert.deepEqual(set(undefined, { bg: null }), [
    { ...e, dark: { bg: 'ink' } },
  ])
  assert.equal(set('dark', { bg: null }), undefined)
  // `decl` is what the form without a layer writes, so it is no name here
  assert.ok(!run(doc, 'decl', { bg: 'ink' }).ok)
  const bad = run(doc, 'focus', { bg: 'ink' })
  assert.ok(!bad.ok)
  assert.equal(bad.problems[0]!.message, 'A when entry has no such layer.')
})

test('a surface writes the parts as a site does, and a document with none of them compiles as it did', () => {
  const style: Style = {
    when: [
      { state: 's', is: 'on', decl: { bg: 'line' }, darkHover: { bg: 'ink' } },
    ],
  }
  const doc = surfaceDoc(
    n('h', 'box', {
      state: [{ name: 's', values: 'on-off', initial: 'off' }],
      children: [n('b', 'box', { style })],
    }),
  )
  const r = compileSurface(doc, {
    registry: surfaceRegistry(),
    profile: PROFILE,
  } as never)
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  assert.match(r.css, /s-scheme-dark \*\):where\(:hover\)\{background-color/)
  const plain = siteWith([
    {
      ...node('b', 'box'),
      state: [{ name: 's', values: 'on-off', initial: 'off' }],
      style: { when: [{ state: 's', is: 'on', decl: { bg: 'line' } }] },
    },
  ])
  const p = compilePage(plain, 'home', { registry: reg, mode: 'live' })
  assert.ok(p.ok)
  assert.match(
    p.css,
    /:where\(\[data-s-s="on"\]\) \.(c\w+),\.\1:where\(\[data-s-s="on"\]\)\{background-color:var\(--s-line\)\}/,
  )
})
