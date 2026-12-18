import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Look, Node } from '../../src/document/index.ts'
import { compileSurface } from '../../src/compile/index.ts'
import { compileStyles } from '../../src/compile/styles.ts'
import { checkStyle, hint, PROPS } from '../../src/style/decl.ts'
import { DECL_SCHEMAS } from '../../src/style/declSchema.ts'
import { validateSite } from '../../src/validate/index.ts'
import {
  found,
  n,
  PROFILE,
  surfaceDoc,
  surfaceRegistry,
} from '../surfaceKit.ts'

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
const button = (style?: unknown, props: object = {}, id = 'b'): Node =>
  n(id, 'button', {
    props: { label: 'Go', icon: 'star', ...props },
    ...(style === undefined ? {} : { style }),
  })
const rules = (...children: Node[]) =>
  compileStyles(
    { id: 'root', kind: 'free', name: 'P', slot: {}, children } as Node,
    {
      look,
      mode: 'live',
      style: { fileUrl: () => undefined, fontFamily: () => 'x' },
    },
  ).rules.replace(/\.c0\{[^}]*\}/g, '')
const refusedAt = (style: unknown, kind = 'button') =>
  checkStyle(kind as 'button', style).problems
const BTN = '.c1{display:inline-flex;align-items:center;text-decoration:none}'
const ICON_RULE = '.c1>.s-bi{width:var(--s-bi,1em);height:var(--s-bi,1em)}'

test('iconSize is px from 4 to 128 on a button, in every layer it takes, and each bad value is refused at its own path', () => {
  for (const v of [4, 12, 16, 20.5, 128])
    for (const layer of ['base', 'hover', 'focus', 'phone', 'dark'])
      assert.deepEqual(
        refusedAt({ [layer]: { iconSize: v } }),
        [],
        `${layer} ${v}`,
      )
  for (const bad of [3, 129, 0, -1, '16', '16px', null, {}, NaN, true])
    assert.deepEqual(
      refusedAt({ base: { iconSize: bad } }),
      [
        `style.base.iconSize has a value that is not allowed; it takes ${hint('iconSize')}`,
      ],
      JSON.stringify(bad),
    )
  assert.equal(hint('iconSize'), 'px from 4 to 128, for example 16')
  assert.deepEqual(
    refusedAt({ phone: { iconSize: 200 }, hover: { iconSize: 'big' } }).map(
      s => s.split(' ')[0],
    ),
    ['style.phone.iconSize', 'style.hover.iconSize'],
  )
})

test('iconSize belongs to a button alone; every other kind says so', () => {
  for (const kind of ['box', 'row', 'column', 'text', 'icon', 'field', 'menu'])
    assert.deepEqual(
      refusedAt({ base: { iconSize: 16 } }, kind),
      ['style.base.iconSize does not apply to ' + kind],
      kind,
    )
})

test('the authoring schema holds iconSize and agrees with the check', () => {
  assert.ok(PROPS.iconSize)
  assert.deepEqual(DECL_SCHEMAS.iconSize, {
    type: 'number',
    minimum: 4,
    maximum: 128,
  })
})

test('iconSize writes --s-bi in the layer that sets it, and the icon reads it, at 1em where no layer has set it', () => {
  assert.equal(
    rules(button({ base: { iconSize: 16 } })),
    `${BTN}.c1{--s-bi:16px}${ICON_RULE}`,
  )
  assert.equal(
    rules(button({ base: { iconSize: 16 }, hover: { iconSize: 20 } })),
    `${BTN}.c1{--s-bi:16px}${ICON_RULE}.c1:where(:hover){--s-bi:20px}`,
  )
  // a layer alone: the rule is there for the layer, and the icon keeps 1em at rest
  assert.equal(
    rules(button({ phone: { iconSize: 12 } })),
    `${BTN}${ICON_RULE}@media (max-width: 600px){:where(.s-site--live) .c1{;--s-bi:12px}}`,
  )
})

test('a button that sets no iconSize writes nothing of it, in its rules or its icon', () => {
  assert.ok(!rules(button({ base: { gap: 8 } })).includes('s-bi'))
  assert.ok(!rules(button()).includes('s-bi'))
  const r = compileSurface(surfaceDoc(button({ base: { gap: 8 } })), {
    registry: surfaceRegistry(),
    profile: PROFILE,
    links: { page: s => s, file: () => '' },
  })
  assert.ok(r.ok)
  assert.ok(!r.css.includes('s-bi') && !JSON.stringify(r.tree).includes('s-bi'))
})

const onSurface = (style: unknown, props: object = {}) => {
  const r = compileSurface(surfaceDoc(button(style, props)), {
    registry: surfaceRegistry(),
    profile: PROFILE,
    links: { page: s => s, file: () => '' },
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return { css: r.css, tree: JSON.stringify(r.tree) }
}

test('a button with an iconSize marks its icon with s-bi, with or without a label, before or after it, and an icon-less button gets no mark', () => {
  const marked = (props: object) =>
    /"tag":"svg","attrs":\{[^}]*"class":"s-bi/.test(
      onSurface({ base: { iconSize: 16 } }, props).tree,
    )
  assert.ok(marked({}))
  assert.ok(marked({ iconOnly: true }))
  assert.ok(marked({ iconAfter: true }))
  const bare = compileSurface(
    surfaceDoc(
      n('b', 'button', {
        props: { label: 'Go' },
        style: { base: { iconSize: 16 } },
      }),
    ),
    {
      registry: surfaceRegistry(),
      profile: PROFILE,
      links: { page: s => s, file: () => '' },
    },
  )
  assert.ok(bare.ok && !JSON.stringify(bare.tree).includes('s-bi'))
})

test('the icon margin follows the gap: a base gap leaves the icon no margin of its own, and the iconSize beside it changes neither', () => {
  const { css, tree } = onSurface({ base: { gap: 8, iconSize: 16 } })
  assert.ok(css.includes('gap:8px'), css)
  assert.ok(css.includes('.s-at0{flex:none!important}'), css)
  assert.ok(tree.includes('"class":"s-bi s-at0"'), tree)
  assert.ok(!css.includes('margin-inline'), css)
  // no base gap: the margin stays, as before
  assert.ok(
    onSurface({ base: { iconSize: 16 } }).css.includes(
      '.s-at0{margin-inline-end:0.5em!important;flex:none!important}',
    ),
  )
})

test('a surface takes iconSize as a site does: it validates and compiles there', () => {
  const doc = surfaceDoc(
    n('col', 'column', {
      children: [button({ base: { iconSize: 16 }, hover: { iconSize: 20 } })],
    }),
  )
  assert.deepEqual(found(doc), [])
  const { css } = onSurface({ base: { iconSize: 16 }, hover: { iconSize: 20 } })
  for (const part of [
    '--s-bi:16px',
    '>.s-bi{width:var(--s-bi,1em);height:var(--s-bi,1em)}',
    ':where(:hover){--s-bi:20px}',
  ])
    assert.ok(css.includes(part), `${part}\n${css}`)
  const bad = surfaceDoc(button({ base: { iconSize: 500 } }))
  assert.deepEqual(
    validateSite(bad, surfaceRegistry(), PROFILE).map(p => [p.nodeId, p.path]),
    [['b', 'style.base.iconSize']],
  )
})
