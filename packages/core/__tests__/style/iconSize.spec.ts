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
import { node } from '../kit.ts'
import { comp, fs, inst, reg, withComps } from '../validate/helpers.ts'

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

test('iconSize is px from 4 to 128 on a button, in every layer it takes (not darkHover or darkFocus, which paint only), and each bad value is refused at its own path', () => {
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
  for (const layer of ['darkHover', 'darkFocus'])
    assert.equal(
      refusedAt({ [layer]: { iconSize: 16 } }).length,
      1,
      `${layer} takes paint only`,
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
    `${BTN}${ICON_RULE}.c1{--s-bi:16px}`,
  )
  assert.equal(
    rules(button({ base: { iconSize: 16 }, hover: { iconSize: 20 } })),
    `${BTN}${ICON_RULE}.c1{--s-bi:16px}.c1:where(:hover){--s-bi:20px}`,
  )
  // a layer alone: the rule is there for the layer, and the icon keeps 1em at rest
  assert.equal(
    rules(button({ phone: { iconSize: 12 } })),
    `${BTN}${ICON_RULE}@media (max-width: 600px){:where(.s-site--live) .c1{;--s-bi:12px}}`,
  )
})

test('buttons with an iconSize share the rule of the icon and the rules of the buttons', () => {
  const css = rules(
    ...['a', 'b'].map((id, i) => ({
      ...button({ base: { iconSize: 16, gap: 8 }, hover: { opacity: i / 2 } }),
      id,
    })),
  )
  assert.equal(css.split('width:var(--s-bi,1em)').length, 2, css)
  assert.ok(css.includes('.c1>.s-bi,.c2>.s-bi{'), css)
  assert.equal(css.split('--s-bi:16px').length, 2, css)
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

test('a button with an iconSize marks its icon with s-bi, with or without a label, before or after it', () => {
  const marked = (props: object) =>
    /"tag":"svg","attrs":\{[^}]*"class":"s-bi/.test(
      onSurface({ base: { iconSize: 16 } }, props).tree,
    )
  assert.ok(marked({}))
  assert.ok(marked({ iconOnly: true }))
  assert.ok(marked({ iconAfter: true }))
})

test('the icon margin follows the gap: a base gap leaves the icon no margin of its own, and the iconSize beside it changes neither', () => {
  const { css, tree } = onSurface({ base: { gap: 8, iconSize: 16 } })
  assert.ok(css.includes('gap:8px'), css)
  assert.ok(/\.s-at\w+\{flex:none!important\}/.test(css), css)
  assert.ok(/"class":"s-bi s-at\w+"/.test(tree), tree)
  assert.ok(!css.includes('margin-inline'), css)
  // no base gap: the margin stays, as before
  assert.ok(
    /\.s-at\w+\{margin-inline-end:0\.5em!important;flex:none!important\}/.test(
      onSurface({ base: { iconSize: 16 } }).css,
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

const NEEDS =
  "Its iconSize sizes the button's icon, and it has none: set props.icon, or remove iconSize."
const said = (node: Node) =>
  validateSite(surfaceDoc(node), surfaceRegistry(), PROFILE)
    .filter(p => p.nodeId === node.id && p.path?.endsWith('iconSize'))
    .map(p => [p.path, p.message])
const bare = (style: unknown, props: object = { label: 'Go' }) =>
  n('b', 'button', { props, style })

test('iconSize on a button with no icon is refused at its own path, in every layer and entry it can sit in', () => {
  for (const [style, path] of [
    [{ base: { iconSize: 16 } }, 'style.base.iconSize'],
    [{ hover: { iconSize: 16 } }, 'style.hover.iconSize'],
    [{ dark: { iconSize: 16 } }, 'style.dark.iconSize'],
    [{ phone: { iconSize: 16 } }, 'style.phone.iconSize'],
    [
      { when: [{ state: 'e', is: 'on', decl: { iconSize: 16 } }] },
      'style.when[0].decl.iconSize',
    ],
    [
      { atWidth: [{ min: 300, decl: { iconSize: 16 } }] },
      'style.atWidth[0].decl.iconSize',
    ],
    [
      { has: [{ child: 'text', decl: { iconSize: 16 } }] },
      'style.has[0].decl.iconSize',
    ],
  ] as [unknown, string][])
    assert.deepEqual(said(bare(style)), [[path, NEEDS]], path)
  // an icon that is not a string draws nothing either
  assert.ok(
    said(bare({ base: { iconSize: 16 } }, { label: 'Go', icon: 3 })).some(
      x => x[0] === 'style.base.iconSize' && x[1] === NEEDS,
    ),
  )
  // with an icon, or with no iconSize, nothing is said
  assert.deepEqual(
    said(bare({ base: { iconSize: 16 } }, { label: 'Go', icon: 'star' })),
    [],
  )
  assert.deepEqual(said(bare({ base: { gap: 8 } })), [])
})

test('iconSize an override, a look or a set value leaves on a button with no icon is refused at the use; with an icon it stands', () => {
  const go = (props: object = {}, style?: unknown) =>
    ({
      ...node('go', 'button'),
      props: { label: 'Go', ...props },
      ...(style ? { style } : {}),
    }) as Node
  const verdict = (part: Node, use: object, master: object = {}) =>
    validateSite(
      withComps(
        [{ ...inst('i1', 'card'), slot: fs(), ...use }],
        comp('card', node('root', 'box', [part]), { props: [], ...master }),
      ),
      reg,
    ).map(p => [p.nodeId, p.path, p.message])
  const style = { base: { iconSize: 16 } }
  const refused = [['i1', 'parts.go.style.base.iconSize', NEEDS]]
  const by = (o: object) => ({ overrides: { go: o } })
  assert.deepEqual(verdict(go(), by({ style })), refused)
  assert.deepEqual(verdict(go({ icon: 'star' }), by({ style })), [])
  assert.deepEqual(verdict(go(), by({ style, props: { icon: 'star' } })), [])
  // a look gives the size
  assert.deepEqual(
    verdict(
      go(),
      { set: { look: 'big' } },
      {
        props: [
          {
            key: 'look',
            label: 'Look',
            type: 'choice',
            options: ['no', 'big'],
          },
        ],
        variants: [{ when: { look: 'big' }, patch: { go: { style } } }],
      },
    ),
    refused,
  )
})

test('an iconSize an inner use leaves on a button with no icon is told once, on the component that holds that use', () => {
  const go = { ...node('go', 'button'), props: { label: 'Go' } } as Node
  const style = { base: { iconSize: 16 }, hover: { iconSize: 20 } }
  const inner = {
    ...inst('in', 'card'),
    overrides: { go: { style } },
  } as Node
  const doc = withComps(
    ['u1', 'u2'].map((id, i) => ({
      ...inst(id, 'outer'),
      slot: { ...fs(), y: i * 10 },
    })),
    comp('card', node('root', 'box', [go]), { props: [] }),
    comp('outer', node('root', 'box', [inner]), { props: [] }),
  )
  assert.deepEqual(
    validateSite(doc, reg).map(p => [p.nodeId, p.path]),
    [
      ['in', 'parts.go.style.base.iconSize'],
      ['in', 'parts.go.style.hover.iconSize'],
    ],
  )
})
