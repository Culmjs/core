import '../asWritten.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compilePage, compileSurface } from '../../src/compile/index.ts'
import { ruleList } from '../../src/compile/shareRules.ts'
import { validateSite } from '../../src/index.ts'
import type { Node, SiteDocument, Style } from '../../src/index.ts'
import {
  DARK_STATE_STYLES,
  DISABLED_STYLES,
  KINDS,
} from '../../src/document/kinds.ts'
import {
  PROPS,
  checkStyle,
  declCss,
  propsOf,
  styleNamed,
} from '../../src/style/decl.ts'
import { DECL_SCHEMAS, declSchemas } from '../../src/style/index.ts'
import { compileStyles } from '../compileStyles.ts'
import {
  hasRule,
  LOOK,
  node,
  ruleBodies,
  sampleRegistry,
  siteWith,
  text,
} from '../kit.ts'
import { n, PROFILE, surfaceDoc, surfaceRegistry } from '../surfaceKit.ts'
import {
  comp,
  master,
  reg as hreg,
  using,
  withComps,
} from '../validate/helpers.ts'

const reg = sampleRegistry()
const styleCtx = { fileUrl: () => '/f', fontFamily: () => 'x' }
const px = (v: number) => ({ n: v, unit: 'px' as const })
const URL =
  'https://example.org/chat/messages/very-long-unbroken-segment-without-any-spaces-0123456789'

const styled = (id: string, style: Style, more: Partial<Node> = {}): Node =>
  text(id, URL, { style, ...more })

const sheet = (root: Node, centre?: SiteDocument['centreMaxWidth']) =>
  compileStyles(root, {
    look: LOOK,
    mode: 'live',
    centre,
    style: styleCtx,
  })

/** Non-at-rule top-level CSS rules. */
const topCss = (css: string): string =>
  ruleList(css)
    .filter(r => !r.head.startsWith('@'))
    .map(r => `${r.head}{${r.body}}`)
    .join('')

/** Inner CSS of every top-level block whose header equals `head`. */
const blockOf = (css: string, head: string): string =>
  ruleList(css)
    .filter(r => r.head === head)
    .map(r => r.body)
    .join('')

test('overflowWrap takes anywhere or normal, writes overflow-wrap, and exposes schema and CSS-name guidance', () => {
  assert.equal(PROPS.overflowWrap.forms, 'one of anywhere, normal')
  assert.equal(PROPS.overflowWrap.example, 'anywhere')
  assert.equal(
    declCss({ overflowWrap: 'anywhere' }, styleCtx),
    'overflow-wrap:anywhere',
  )
  assert.equal(
    declCss({ overflowWrap: 'normal' }, styleCtx),
    'overflow-wrap:normal',
  )
  assert.deepEqual(propsOf('overflowWrap', 'anywhere'), ['overflow-wrap'])
  assert.deepEqual(propsOf('overflowWrap', 'normal'), ['overflow-wrap'])
  assert.deepEqual(DECL_SCHEMAS.overflowWrap, { enum: ['anywhere', 'normal'] })
  assert.deepEqual(declSchemas().overflowWrap, {
    enum: ['anywhere', 'normal'],
    description: 'one of anywhere, normal',
    examples: ['anywhere'],
  })
  assert.equal(styleNamed('overflow-wrap', KINDS.text.styles), 'overflowWrap')
})

test('overflowWrap refuses invalid values at their own path and points overflow-wrap to overflowWrap', () => {
  const want =
    'style.base.overflowWrap has a value that is not allowed; it takes one of anywhere, normal, for example "anywhere"'
  for (const v of [
    'break-word',
    'break-all',
    'auto',
    'Anywhere',
    '',
    true,
    false,
    1,
    null,
    ['anywhere'],
    { value: 'anywhere' },
    'toString',
  ]) {
    const r = checkStyle('text', { base: { overflowWrap: v } } as never)
    assert.deepEqual(r.problems, [want], JSON.stringify(v))
    assert.equal(r.style, undefined)
  }
  assert.deepEqual(
    checkStyle('text', { phone: { overflowWrap: 'break-word' } } as never)
      .problems,
    [want.replace('base', 'phone')],
  )
  assert.deepEqual(
    checkStyle('text', { base: { 'overflow-wrap': 'anywhere' } } as never)
      .problems,
    ['style.base.overflow-wrap is not a style property; write overflowWrap'],
  )
})

test('overflowWrap applies to text only, is accepted in layout/state/print layers, and is refused in paint-only layers', () => {
  for (const [kind, spec] of Object.entries(KINDS))
    assert.equal(spec.styles.includes('overflowWrap'), kind === 'text', kind)
  for (const kind of [
    'box',
    'row',
    'column',
    'grid',
    'list',
    'table-cell',
    'button',
    'field',
    'image',
  ] as const)
    assert.deepEqual(
      checkStyle(kind, { base: { overflowWrap: 'anywhere' } } as never)
        .problems,
      [`style.base.overflowWrap does not apply to ${kind}`],
      kind,
    )
  assert.ok(!DARK_STATE_STYLES.includes('overflowWrap'))
  assert.ok(!DISABLED_STYLES.includes('overflowWrap'))
  for (const layer of [
    'base',
    'tablet',
    'md',
    'sm',
    'phone',
    'hover',
    'current',
    'dark',
    'print',
  ] as const)
    for (const v of ['anywhere', 'normal'] as const)
      assert.deepEqual(
        checkStyle('text', { [layer]: { overflowWrap: v } }).problems,
        [],
        `${layer} ${v}`,
      )
  assert.deepEqual(
    checkStyle('text', {
      when: [{ state: 'mode', is: 'on', decl: { overflowWrap: 'anywhere' } }],
      atWidth: [{ min: 320, decl: { overflowWrap: 'normal' } }],
      has: [{ before: 'text', decl: { overflowWrap: 'anywhere' } }],
    }).problems,
    [],
  )
  assert.match(
    checkStyle('text', { darkHover: { overflowWrap: 'anywhere' } })
      .problems[0]!,
    /^style\.darkHover\.overflowWrap is not allowed: a dark layer of a state changes paint only/,
  )
  assert.match(
    checkStyle('text', { disabled: { overflowWrap: 'anywhere' } }).problems[0]!,
    /^style\.disabled\.overflowWrap is not allowed: the disabled layer changes paint and opacity only/,
  )
  assert.match(
    checkStyle('text', {
      when: [
        {
          state: 'mode',
          is: 'on',
          decl: {},
          darkHover: { overflowWrap: 'anywhere' },
        },
      ],
    }).problems[0]!,
    /^style\.when\[0\]\.darkHover\.overflowWrap is not allowed/,
  )
})

test('under centreMaxWidth an opting-in text drops min-content floors and propagates to inner links and spans while defaults and siblings stay unchanged', () => {
  const root = node('root', 'column', [
    {
      ...node('col', 'column', [
        text('sib', 'Permissions'),
        styled('url', { base: { overflowWrap: 'anywhere' } }),
        text('linked', '', {
          props: {
            level: 'p',
            runs: [
              { text: URL, link: { url: URL } },
              { text: ' ' },
              { text: URL, style: { weight: 700 } },
            ],
          },
          style: { base: { overflowWrap: 'anywhere' } },
        }),
      ]),
      style: { base: { maxWidth: px(260) } },
    },
    node('row', 'row', [
      text('rsib', 'Label'),
      styled(
        'rurl',
        { base: { overflowWrap: 'anywhere' } },
        { slot: { grow: 1 } },
      ),
    ]),
    {
      ...node('grid', 'grid', [
        text('gsib', 'Permissions'),
        styled('gurl', { base: { overflowWrap: 'anywhere' } }),
      ]),
      props: { cols: 2 },
    },
  ])
  const { css, classOf } = sheet(root, true)
  const top = topCss(css)
  const sibCls = classOf.get('sib')!
  const urlCls = classOf.get('url')!
  const linkedCls = classOf.get('linked')!
  const rsibCls = classOf.get('rsib')!
  const rurlCls = classOf.get('rurl')!
  const gsibCls = classOf.get('gsib')
  const gurlCls = classOf.get('gurl')!
  const gridCls = classOf.get('grid')!

  // default and sibling texts keep min-width:min-content and the centreMaxWidth normal rule
  assert.deepEqual(ruleBodies(top, `.${sibCls}`), ['min-width:min-content'])
  assert.deepEqual(ruleBodies(top, `.${rsibCls}`), ['min-width:min-content'])
  assert.equal(gsibCls, undefined)
  assert.ok(
    css.includes(
      ':where(.s-site) :where(p,h1,h2,h3,h4,h5,h6,span,a,li,td,th){overflow-wrap:normal;word-break:normal;hyphens:manual}',
    ),
  )
  // grid keeps its default minmax(min-content,1fr) track sizing for sibling tracks
  assert.ok(
    ruleBodies(top, `.${gridCls}`).some(b =>
      b.includes('grid-template-columns:repeat(2,minmax(min-content,1fr))'),
    ),
  )

  // opting-in texts shrink under flex and grid min-content constraints
  assert.deepEqual(ruleBodies(top, `.${urlCls}`), [
    'min-width:0;overflow-wrap:anywhere',
  ])
  assert.equal(linkedCls, urlCls)
  assert.deepEqual(ruleBodies(top, `.${rurlCls}`), [
    'min-width:0;flex:1 1 0%;overflow-wrap:anywhere',
  ])
  assert.deepEqual(ruleBodies(top, `.${gurlCls}`), [
    'min-width:0;overflow-wrap:anywhere',
  ])

  // inner <a> and <span> runs inherit overflow-wrap on opting-in classes only
  for (const c of [urlCls, rurlCls, gurlCls])
    assert.ok(hasRule(top, `.${c} :where(a,span)`, 'overflow-wrap:inherit'), c)
  assert.deepEqual(ruleBodies(top, `.${sibCls} :where(a,span)`), [])
  assert.deepEqual(ruleBodies(top, `.${rsibCls} :where(a,span)`), [])

  // centreMaxWidth: 'all' centres a capped text while still allowing it to shrink
  const all = sheet(
    node('root', 'column', [
      styled('narrow', {
        base: { maxWidth: px(240), overflowWrap: 'anywhere' },
      }),
    ]),
    'all',
  )
  const narrowCls = all.classOf.get('narrow')!
  assert.deepEqual(ruleBodies(topCss(all.css), `.${narrowCls}`), [
    'min-width:0;align-self:center;width:100%;max-width:240px;overflow-wrap:anywhere',
  ])
})

test('responsive and conditional layers switch overflowWrap and min-width cleanly, and respect explicit minWidth', () => {
  const root = node('root', 'column', [
    {
      ...node('scope', 'column', [
        styled('phoneon', { phone: { overflowWrap: 'anywhere' } }),
        styled('phoneoff', {
          base: { overflowWrap: 'anywhere' },
          phone: { overflowWrap: 'normal' },
        }),
        styled('bands', {
          tablet: { overflowWrap: 'anywhere' },
          md: { overflowWrap: 'normal' },
          sm: { overflowWrap: 'anywhere' },
        }),
        styled('stated', {
          when: [
            { state: 'mode', is: 'on', decl: { overflowWrap: 'anywhere' } },
          ],
        }),
        styled('sized', {
          base: { overflowWrap: 'anywhere' },
          atWidth: [{ min: 400, decl: { overflowWrap: 'normal' } }],
        }),
        styled('baseMin', {
          base: { minWidth: px(120) },
          phone: { overflowWrap: 'anywhere' },
          when: [
            { state: 'mode', is: 'on', decl: { overflowWrap: 'anywhere' } },
          ],
        }),
        styled('ownMin', {
          phone: { overflowWrap: 'anywhere', minWidth: px(80) },
        }),
        styled('bothBase', {
          base: { minWidth: px(120), overflowWrap: 'anywhere' },
        }),
      ]),
      state: [{ name: 'mode', values: 'on-off', initial: 'off' }],
      style: { base: { queryWidth: true } },
    },
    {
      ...node('grid', 'grid', [
        styled('gridflip', {
          base: { overflowWrap: 'anywhere' },
          phone: { overflowWrap: 'normal' },
        }),
      ]),
      props: { cols: 2 },
    },
  ])
  const { css, classOf } = sheet(root, true)
  const top = topCss(css)
  const tablet = blockOf(css, '@media (max-width: 1024px)')
  const md = blockOf(css, '@media (max-width: 767px)')
  const sm = blockOf(css, '@media (max-width: 639px)')
  const phone = blockOf(css, '@media (max-width: 600px)')
  const at400 = blockOf(css, '@container s-q (min-width:400px)')
  const at = (id: string) => classOf.get(id)!
  const live = (id: string) => `:where(.s-site--live) .${at(id)}`

  assert.deepEqual(ruleBodies(top, `.${at('phoneon')}`), [
    'min-width:min-content',
  ])
  assert.ok(
    hasRule(phone, live('phoneon'), 'overflow-wrap:anywhere;min-width:0'),
  )
  assert.deepEqual(ruleBodies(top, `.${at('phoneoff')}`), [
    'min-width:0;overflow-wrap:anywhere',
  ])
  assert.ok(
    hasRule(
      phone,
      live('phoneoff'),
      'overflow-wrap:normal;min-width:min-content',
    ),
  )
  assert.ok(
    hasRule(tablet, live('bands'), 'overflow-wrap:anywhere;min-width:0'),
  )
  assert.ok(
    hasRule(md, live('bands'), 'overflow-wrap:normal;min-width:min-content'),
  )
  assert.ok(hasRule(sm, live('bands'), 'overflow-wrap:anywhere;min-width:0'))
  assert.ok(
    hasRule(
      top,
      `:where([data-s-mode="on"]) .${at('stated')}`,
      'overflow-wrap:anywhere;min-width:0',
    ),
  )
  assert.ok(
    hasRule(
      at400,
      `.${at('sized')}`,
      'overflow-wrap:normal;min-width:min-content',
    ),
  )
  // explicit minWidth in base or the same layer is never clobbered
  assert.deepEqual(ruleBodies(phone, live('baseMin')), [
    'overflow-wrap:anywhere',
  ])
  assert.deepEqual(
    ruleBodies(top, `:where([data-s-mode="on"]) .${at('baseMin')}`),
    ['overflow-wrap:anywhere'],
  )
  assert.deepEqual(ruleBodies(phone, live('ownMin')), [
    'min-width:80px;overflow-wrap:anywhere',
  ])
  assert.deepEqual(ruleBodies(top, `.${at('bothBase')}`), [
    'min-width:0;min-width:120px;overflow-wrap:anywhere',
  ])
  // inside a grid, switching back to normal restores min-width:auto
  assert.deepEqual(ruleBodies(top, `.${at('gridflip')}`), [
    'min-width:0;overflow-wrap:anywhere',
  ])
  assert.ok(
    hasRule(phone, live('gridflip'), 'overflow-wrap:normal;min-width:auto'),
  )

  // without centreMaxWidth, a flex child already has min-width:0 so phone writes overflow-wrap alone
  const plain = sheet(
    node('root', 'column', [
      styled('p', { phone: { overflowWrap: 'anywhere' } }),
    ]),
  )
  assert.deepEqual(
    ruleBodies(
      blockOf(plain.css, '@media (max-width: 600px)'),
      `:where(.s-site--live) .${plain.classOf.get('p')!}`,
    ),
    ['overflow-wrap:anywhere'],
  )
})

test('a document without overflowWrap adds no overflow-wrap rules, and components and surfaces support it', () => {
  const plainDoc = siteWith([text('a', 'Alpha'), text('b', 'Beta')], {
    centreMaxWidth: true,
  })
  assert.deepEqual(validateSite(plainDoc, reg), [])
  const plainOut = compilePage(plainDoc, 'home', {
    registry: reg,
    mode: 'live',
  })
  assert.ok(plainOut.ok, JSON.stringify(!plainOut.ok && plainOut.problems))
  assert.ok(!plainOut.css.includes(':where(a,span){overflow-wrap:inherit}'))
  assert.equal(
    plainOut.css.match(/\.c[a-z0-9]+\{[^}]*overflow-wrap:anywhere/),
    null,
  )

  const optDoc = siteWith(
    [text('a', 'Alpha'), styled('b', { base: { overflowWrap: 'anywhere' } })],
    { centreMaxWidth: true },
  )
  assert.deepEqual(validateSite(optDoc, reg), [])
  const optOut = compilePage(optDoc, 'home', { registry: reg, mode: 'live' })
  assert.ok(optOut.ok, JSON.stringify(!optOut.ok && optOut.problems))
  assert.match(optOut.css, /\.c[a-z0-9]+\{min-width:0;overflow-wrap:anywhere\}/)
  assert.match(optOut.css, /\.c[a-z0-9]+\{min-width:min-content\}/)
  assert.ok(optOut.css.includes(':where(a,span){overflow-wrap:inherit}'))

  const card = (variants: object[] = []) =>
    comp(
      'card',
      master([styled('msg', { base: { overflowWrap: 'anywhere' } })]),
      {
        props: [
          { key: 'look', label: 'Look', type: 'choice', options: ['a', 'b'] },
        ],
        variants: variants as never,
      },
    )
  const used = (c: ReturnType<typeof card>, inst: object = {}) =>
    validateSite(withComps([using(inst)], c), hreg).map(p => [p.nodeId, p.path])
  assert.deepEqual(used(card()), [])
  assert.deepEqual(
    used(card(), {
      overrides: { msg: { style: { base: { overflowWrap: 'normal' } } } },
    }),
    [],
  )
  assert.deepEqual(
    validateSite(
      withComps(
        [
          using({
            overrides: {
              msg: { style: { base: { overflowWrap: 'break-word' } } },
            },
          }),
        ],
        card(),
      ),
      hreg,
    ).map(p => [p.nodeId, p.path, p.message]),
    [
      [
        'i1',
        'overrides.msg',
        'Its change to "msg" has a style that is not allowed: Its style.base.overflowWrap has a value that is not allowed; it takes one of anywhere, normal, for example "anywhere".',
      ],
    ],
  )
  assert.deepEqual(
    used(
      card([
        {
          when: { look: 'b' },
          patch: { msg: { style: { phone: { overflowWrap: 'anywhere' } } } },
        },
      ]),
      { set: { look: 'b' } },
    ),
    [],
  )

  const surf = compileSurface(
    surfaceDoc(
      n('t', 'text', {
        props: { level: 'p', runs: [{ text: URL }] },
        style: { base: { overflowWrap: 'anywhere' } },
      }),
    ),
    { registry: surfaceRegistry(), profile: PROFILE },
  )
  assert.ok(surf.ok, JSON.stringify(!surf.ok && surf.problems))
  assert.match(surf.css, /\.c[a-z0-9-]+\{[^}]*overflow-wrap:anywhere\}/)
  assert.ok(surf.css.includes(':where(a,span){overflow-wrap:inherit}'))
})
