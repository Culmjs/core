import '../asWritten.ts'
import assert from 'node:assert/strict'
import { withPattern } from '../withPattern.ts'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { compilePage, compileSurface } from '../../src/compile/index.ts'
import { compileStyles } from '../compileStyles.ts'
import { pageStyle } from '../../src/compile/stylesRules.ts'
import type { Look } from '../../src/document/index.ts'
import { validateSite } from '../../src/index.ts'
import type { Node, SiteDocument, SiteStyles } from '../../src/index.ts'
import { STATES, WRITE_ORDER, declPaths } from '../../src/document/layers.ts'
import { KINDS } from '../../src/document/kinds.ts'
import { fontsOf, prepare } from '../../src/compile/page.ts'
import { unrolledTrees } from '../../src/measure/unrolled.ts'
import { PROPS, checkStyle } from '../../src/style/decl.ts'
import {
  found,
  n,
  PROFILE,
  surfaceDoc,
  surfaceRegistry,
} from '../surfaceKit.ts'
import { defaultSiteStyles } from '../../src/style/index.ts'
import { LOOK, ownBlocks, sampleRegistry, siteWith } from '../kit.ts'
import { comp, inst, site as pageOf } from '../validate/helpers.ts'

const reg = sampleRegistry()
const compiled = (nodes: Node[], mode: 'live' | 'edit' = 'live') => {
  const r = compilePage(siteWith(nodes), 'home', { registry: reg, mode })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r
}
const cssOf = (nodes: Node[], mode: 'live' | 'edit' = 'live') =>
  compiled(nodes, mode).css
const el = (
  id: string,
  kind: string,
  style?: unknown,
  children?: Node[],
  more: Partial<Node> = {},
): Node =>
  ({
    id,
    kind,
    name: id,
    slot: {},
    style,
    children,
    ...more,
  }) as unknown as Node
const tx = (id: string, style?: unknown): Node =>
  el(id, 'text', style, undefined, {
    props: { level: 'p', runs: [{ text: 'Hi' }] },
  })
const said = (doc: SiteDocument) =>
  validateSite(doc, reg).map(p => [p.nodeId, p.path, p.message])
const check = (kind: string, style: unknown, extra?: never) =>
  checkStyle(kind as 'box', style, undefined, extra)
/** The rule body of a class, or undefined. */
const ruleOf = (css: string, cls: string) =>
  new RegExp(`(?:^|\\})\\.${cls}\\{([^}]*)\\}`).exec(css)?.[1]
const CONTAINERS = ['box', 'row', 'column', 'grid', 'free', 'form']
const ALL = Object.keys(KINDS)
const AT = 'style.atWidth must be a list of at most 4 layers'
const HAS = 'style.has must be a list of at most 8 layers'
const atBad = (i: number) =>
  `style.atWidth[${i}] is not a width from 120 to 2000 px and a style`
const hasBad = (i: number) =>
  `style.has[${i}] is not one of child, before or after naming a kind, and a style`

// ---- queryWidth, the decl

test('queryWidth takes true on the base layer of a box, row, column, grid, free and form, and no other kind has it', () => {
  for (const kind of ALL)
    assert.deepEqual(
      check(kind, { base: { queryWidth: true } }).problems,
      CONTAINERS.includes(kind)
        ? []
        : [`style.base.queryWidth does not apply to ${kind}`],
      kind,
    )
})

test('queryWidth refuses a value but true with the form it takes, and any layer but base', () => {
  for (const bad of [false, 1, 'true', {}, null, []])
    assert.deepEqual(
      check('box', { base: { queryWidth: bad } }).problems,
      [
        'style.base.queryWidth has a value that is not allowed; it takes true, for example true',
      ],
      JSON.stringify(bad),
    )
  assert.equal(PROPS.queryWidth.css(), 'container:s-q/inline-size')
  for (const layer of ['hover', 'dark', 'tablet', 'md', 'sm', 'phone'])
    assert.deepEqual(
      check('box', { [layer]: { queryWidth: true } }).problems,
      [`style.${layer}.queryWidth applies on the base layer only`],
      layer,
    )
})

// ---- atWidth and has: the shape

test('atWidth and has are style keys of every kind, written outside the layers: they are no layer and no layer name', () => {
  assert.ok(!(STATES as readonly string[]).includes('atWidth'))
  assert.ok(!(STATES as readonly string[]).includes('has'))
  assert.ok(!(WRITE_ORDER as readonly string[]).includes('atWidth'))
  assert.ok(!(WRITE_ORDER as readonly string[]).includes('has'))
  for (const kind of ALL) {
    assert.deepEqual(
      check(kind, {
        atWidth: [
          { min: 120, decl: {} },
          { min: 2000, decl: {} },
        ],
      }).problems,
      [],
      kind,
    )
    assert.deepEqual(
      check(kind, {
        has: [
          { child: 'text', decl: {} },
          { before: 'row', decl: {} },
          { after: 'image', decl: {} },
        ],
      }).problems,
      [],
      kind,
    )
  }
  const r = check('column', {
    atWidth: [{ min: 448, decl: { direction: 'row', align: 'center' } }],
    has: [{ before: 'row', decl: { padding: [4, 12, 4, 8] } }],
  })
  assert.deepEqual(r.style, {
    atWidth: [{ min: 448, decl: { direction: 'row', align: 'center' } }],
    has: [{ before: 'row', decl: { padding: [4, 12, 4, 8] } }],
  })
})

test('atWidth is a list of at most 4 entries, each a whole width from 120 to 2000 and a style, and nothing else', () => {
  const ok = { min: 300, decl: {} }
  for (const bad of [5, {}, 'x', null, [ok, ok, ok, ok, ok]])
    assert.deepEqual(check('box', { atWidth: bad }).problems, [AT])
  assert.deepEqual(check('box', { atWidth: [ok, ok, ok, ok] }).problems, [])
  assert.deepEqual(check('box', { atWidth: [] }).problems, [])
  for (const bad of [
    null,
    5,
    [],
    { min: 448 },
    { decl: {} },
    { min: 448, decl: {}, max: 800 },
    { min: 448, decl: 5 },
    { min: 448, decl: [] },
    { min: 119, decl: {} },
    { min: 2001, decl: {} },
    { min: 448.5, decl: {} },
    { min: '448', decl: {} },
    { min: NaN, decl: {} },
  ])
    assert.deepEqual(
      check('box', { atWidth: [ok, ok, bad] }).problems,
      [atBad(2)],
      JSON.stringify(bad),
    )
})

test('has is a list of at most 8 entries, each exactly one of child, before or after naming a kind, and a style', () => {
  const ok = { child: 'text', decl: {} }
  for (const bad of [5, {}, 'x', null, Array(9).fill(ok)])
    assert.deepEqual(check('box', { has: bad }).problems, [HAS])
  assert.deepEqual(check('box', { has: Array(8).fill(ok) }).problems, [])
  for (const bad of [
    null,
    5,
    [],
    { decl: {} },
    { child: 'text' },
    { child: 'text', before: 'row', decl: {} },
    { child: 'text', decl: {}, min: 3 },
    { child: 5, decl: {} },
    { before: '', decl: {} },
    { after: 'row', decl: 5 },
    { sibling: 'row', decl: {} },
  ])
    assert.deepEqual(
      check('box', { has: [ok, bad] }).problems,
      [hasBad(1)],
      JSON.stringify(bad),
    )
})

test('a has entry names a kind the core or a plug-in has, and any other name is refused at its entry', () => {
  assert.deepEqual(
    check('box', { has: [{ child: 'nope', decl: {} }] }).problems,
    ['style.has[0] names a kind this site does not have'],
  )
  const extra = new Map([['callout', KINDS.box]])
  assert.deepEqual(
    check('box', { has: [{ after: 'callout', decl: {} }] }, extra as never)
      .problems,
    [],
  )
  assert.deepEqual(
    check('box', { has: [{ after: 'callout', decl: {} }] }).problems,
    ['style.has[0] names a kind this site does not have'],
  )
})

test('a has entry cannot name an instance: a use is replaced by its component, so the entry would never apply', () => {
  for (const on of ['child', 'before', 'after'])
    assert.deepEqual(
      check('box', { has: [{ [on]: 'instance', decl: {} }] }).problems,
      [
        "style.has[0] names an instance, which is drawn as its component's top block: name the kind of that block",
      ],
    )
})

test('the decl of an atWidth or a has entry is held to the kind, each key at its own path', () => {
  for (const [key, label] of [
    ['atWidth', (i: number) => `style.atWidth[${i}].decl`],
    ['has', (i: number) => `style.has[${i}].decl`],
  ] as const) {
    const entry = (decl: unknown) => ({
      ...(key === 'atWidth' ? { min: 448 } : { before: 'row' }),
      decl,
    })
    const at = (kind: string, decl: unknown) =>
      check(kind, { [key]: [entry({}), entry(decl)] }).problems
    // a key the kind does not have
    assert.deepEqual(at('text', { direction: 'row' }), [
      `${label(1)}.direction does not apply to text`,
    ])
    // a value that is not allowed
    assert.ok(
      at('box', { padding: 'wide' })[0]!.startsWith(
        `${label(1)}.padding has a value that is not allowed; it takes `,
      ),
    )
    // a key that is no style key
    assert.deepEqual(at('box', { nope: 1 }), [
      `${label(1)}.nope is not a style property`,
    ])
    // base layer only
    assert.deepEqual(at('text', { fitWidth: true }), [
      `${label(1)}.fitWidth applies on the base layer only`,
    ])
    assert.deepEqual(at('box', { queryWidth: true }), [
      `${label(1)}.queryWidth applies on the base layer only`,
    ])
    // the focus mark belongs to the focus layers
    assert.ok(
      at('button', { outline: 'none' })[0]!.startsWith(
        `${label(1)}.outline does not belong in this layer: an outline is the focus mark, so set it in style.focus`,
      ),
    )
    // a colour style the site does not have
    assert.deepEqual(
      checkStyle(
        'box',
        { [key]: [entry({ bg: { style: 'zz' } })] },
        { colors: [], shadows: [] },
      ).problems,
      [`${label(0)} uses a colour style "zz" the site does not have`],
    )
  }
})

test('an atWidth or a has entry takes hidden and clampLines, and a has entry z, as a when decl does, and refuses them where a when decl does', () => {
  const when = (kind: string, decl: unknown) =>
    check(kind, { when: [{ state: 's', is: 'on', decl }] }).problems
  const entry = (kind: string, key: 'atWidth' | 'has', decl: unknown) =>
    check(kind, {
      [key]: [key === 'atWidth' ? { min: 448, decl } : { child: 'text', decl }],
    }).problems
  for (const kind of ['box', 'text', 'button'])
    for (const decl of [{ hidden: true }, { z: 2 }, { clampLines: 3 }])
      for (const key of 'z' in decl
        ? (['has'] as const)
        : (['atWidth', 'has'] as const))
        assert.deepEqual(
          entry(kind, key, decl),
          when(kind, decl).map(m =>
            m.replace('style.when[0]', `style.${key}[0]`),
          ),
          `${kind} ${key} ${JSON.stringify(decl)}`,
        )
  assert.deepEqual(entry('box', 'has', { z: 2 }), [])
  // md and sm refuse it for the same reason: its z-index is worked out with the block's slot and placement, by layout
  assert.deepEqual(entry('box', 'atWidth', { padding: 4, z: 2 }), [
    'style.atWidth[0].decl.z is not allowed: an atWidth entry cannot stack a block at a width of its container; set z in style.base, style.tablet or style.phone',
  ])
  for (const key of ['atWidth', 'has'] as const) {
    assert.deepEqual(entry('box', key, { hidden: true }), [])
    assert.deepEqual(entry('text', key, { clampLines: 3 }), [])
  }
})

test('an atWidth entry that sets hidden writes the display after the phone block as a when layer does, and clampLines is written', () => {
  const phoneAt = (css: string) => css.indexOf('@media (max-width: 600px)')
  const hid = cssOf([
    colq('q', [
      el('w', 'column', {
        phone: { padding: 2 },
        atWidth: [
          { min: 300, decl: { hidden: true, gap: 4 } },
          { min: 600, decl: { hidden: false } },
        ],
      }),
    ]),
  ])
  assert.ok(hid.includes('@container s-q (min-width:300px){.c2{gap:4px}}'), hid)
  const showAt = hid.indexOf(
    '@container s-q (min-width:300px){.c2{display:none}}@container s-q (min-width:600px){.c2{display:flex}}',
  )
  assert.ok(showAt > phoneAt(hid) && phoneAt(hid) > 0, hid)
  const clamp = cssOf([
    colq('q', [tx('t', { atWidth: [{ min: 300, decl: { clampLines: 3 } }] })]),
  ])
  assert.match(
    clamp,
    /@container s-q \(min-width:300px\)\{\.c2\{[^}]*line-clamp:3/,
  )
})

test('a has entry that sets hidden, z or clampLines is merged over the base as a plain value is', () => {
  const nodes = (decl: unknown, kind = 'box') => [
    el('r1', 'row'),
    el('f', kind, { base: {}, has: [{ before: 'row', decl }] }),
  ]
  const clsOf = (css: string, html: string) =>
    /class="(c\d+)"[^>]*data-id="f"|data-id="f"[^>]*class="(c\d+)"/.exec(html)
  const body = (decl: unknown, kind = 'box') => {
    const r = compiled(nodes(decl, kind), 'edit')
    const m = clsOf(r.css, r.html)!
    return ruleOf(r.css, (m[1] ?? m[2])!) ?? ''
  }
  assert.match(body({ hidden: true }), /display:none/)
  assert.match(body({ z: 2 }), /z-index:2/)
  assert.match(body({ clampLines: 3 }, 'text'), /line-clamp:3/)
})

test('declPaths and the decls a style holds list the atWidth and has decls after the when ones, so every reader of a style sees them', () => {
  const style = {
    base: { padding: 1 },
    when: [{ state: 's', is: 'on', decl: { padding: 2 } }],
    atWidth: [{ min: 200, decl: { padding: 3 } }],
    has: [{ child: 'text', decl: { padding: 4 } }],
  }
  assert.deepEqual(
    declPaths(style as never).map(([p]) => p),
    [
      'style.base',
      'style.when[0].decl',
      'style.atWidth[0].decl',
      'style.has[0].decl',
    ],
  )
})

// ---- a validated site

const colq = (id: string, children: Node[], more: unknown = {}) =>
  el(
    id,
    'column',
    { base: { queryWidth: true }, ...(more as object) },
    children,
  )
const wide = (id: string) =>
  el(id, 'column', {
    atWidth: [{ min: 448, decl: { direction: 'row', align: 'center' } }],
  })
const NEVER =
  'Its atWidth has no block above it with queryWidth, so it never applies: set queryWidth on the block it should follow.'

test('an atWidth with no block above it that sets queryWidth is refused at the node, and any block above it passes', () => {
  assert.deepEqual(said(siteWith([wide('w')])), [['w', 'style.atWidth', NEVER]])
  assert.deepEqual(said(siteWith([colq('q', [wide('w')])])), [])
  // any block above, not only the parent
  assert.deepEqual(
    said(siteWith([colq('q', [el('mid', 'box', {}, [wide('w')])])])),
    [],
  )
  // the block itself is no container of its own query, and a sibling is no container above it
  assert.deepEqual(
    said(
      siteWith([
        el('s', 'column', {
          base: { queryWidth: true },
          atWidth: [{ min: 300, decl: { gap: 2 } }],
        }),
      ]),
    ),
    [['s', 'style.atWidth', NEVER]],
  )
  assert.deepEqual(said(siteWith([colq('q', []), wide('w')])), [
    ['w', 'style.atWidth', NEVER],
  ])
})

test('a part of a component is judged where it is placed: under a queryWidth block it passes, elsewhere it is refused at the instance, and the component alone is not judged', () => {
  const part = comp('card', el('root', 'box', {}, [wide('w')]), { props: [] })
  const doc = (kids: Node[]) => ({
    ...pageOf(el('r', 'column', {}, kids)),
    components: [part],
  })
  assert.deepEqual(said(doc([])), [])
  assert.deepEqual(said(doc([colq('q', [inst('i1', 'card')])])), [])
  assert.deepEqual(said(doc([inst('i1', 'card')])), [
    ['i1', 'parts.w.style.atWidth', NEVER],
  ])
})

const ROOM =
  'Its queryWidth needs a width that does not come from its content: give it a width, or let it grow in its row.'

test('queryWidth on a child of a row needs a width, a grow or a basis, since a width container has no width of its own', () => {
  const row = (child: Node, style: unknown = {}) =>
    siteWith([el('rw', 'row', style, [child])])
  const q = (style: unknown, slot: unknown = {}) =>
    el('q', 'column', style, [], { slot } as never)
  assert.deepEqual(said(row(q({ base: { queryWidth: true } }))), [
    ['q', 'style.base.queryWidth', ROOM],
  ])
  assert.deepEqual(
    said(row(q({ base: { queryWidth: true, width: { n: 300, unit: 'px' } } }))),
    [],
  )
  assert.deepEqual(
    said(row(q({ base: { queryWidth: true } }, { grow: 1 }))),
    [],
  )
  assert.deepEqual(
    said(
      row(q({ base: { queryWidth: true } }, { basis: { n: 300, unit: 'px' } })),
    ),
    [],
  )
  // a basis of fit is the width of its content, and it wins over a width; a grow shares the row all the same
  const w300 = { base: { queryWidth: true, width: { n: 300, unit: 'px' } } }
  assert.deepEqual(said(row(q(w300, { basis: 'fit' }))), [
    ['q', 'style.base.queryWidth', ROOM],
  ])
  assert.deepEqual(said(row(q(w300, { basis: 'fit', grow: 1 }))), [])
  assert.deepEqual(
    said(row(q({ base: { queryWidth: true, width: 'fill' } }))),
    [],
  )
  // a row turned into a column by its own direction, a column and a box give their child a width
  assert.deepEqual(
    said(
      row(q({ base: { queryWidth: true } }), { base: { direction: 'column' } }),
    ),
    [],
  )
  for (const kind of ['column', 'box'])
    assert.deepEqual(
      said(siteWith([el('p', kind, {}, [q({ base: { queryWidth: true } })])])),
      [],
      kind,
    )
})

const fitSaid = (key: string) =>
  `Its queryWidth cannot go with ${key} "fit", the width of its content, which a width container does not have: give it a width, or remove ${key} to fill its parent.`

test('a width or a maxWidth of fit is refused on a width container at its own path, in every layer, entry and override', () => {
  const q = (style: object) =>
    el('q', 'column', { base: { queryWidth: true }, ...style }, [tx('t')], {
      state: [{ name: 's', values: ['a', 'b'], initial: 'a' }],
    } as never)
  const inside = (w: Node) => siteWith([colq('out', [tx('by'), w])])
  for (const key of ['width', 'maxWidth']) {
    const decl = { [key]: 'fit' }
    for (const [style, path] of [
      [{ base: { queryWidth: true, ...decl } }, 'style.base'],
      [{ phone: decl }, 'style.phone'],
      [{ md: decl }, 'style.md'],
      [{ hover: decl }, 'style.hover'],
      [{ when: [{ state: 's', is: 'b', decl }] }, 'style.when[0].decl'],
      [{ atWidth: [{ min: 300, decl }] }, 'style.atWidth[0].decl'],
      [{ has: [{ before: 'text', decl }] }, 'style.has[0].decl'],
    ] as const)
      assert.deepEqual(
        said(inside(q(style))),
        [['q', `${path}.${key}`, fitSaid(key)]],
        path,
      )
  }
  // a block that is no container takes fit, and so does the minimum of one
  assert.deepEqual(
    said(siteWith([el('b', 'box', { base: { width: 'fit' } })])),
    [],
  )
  assert.deepEqual(said(inside(q({ phone: { minWidth: 'fit' } }))), [])
  const card = comp('card', el('root', 'box', {}, [colq('p', [])]), {
    props: [],
  })
  const use = (over?: object) => ({
    ...pageOf(
      el('r', 'column', {}, [
        {
          ...inst('i1', 'card'),
          ...(over && { overrides: { p: { style: over } } }),
        } as Node,
      ]),
    ),
    components: [card],
  })
  assert.deepEqual(said(use()), [])
  assert.deepEqual(said(use({ phone: { width: 'fit' } })), [
    ['i1', 'parts.p.style.phone.width', fitSaid('width')],
  ])
})

test('a popover with queryWidth needs a width, a pin or an anchor as wide as its button; a dialog fills the window up to its maximum', () => {
  const MESSAGE =
    'Its queryWidth needs a width on a popover, which has no parent to fill: set width in style.base, or anchor width "button" in every layer that sets an anchor.'
  const layer = (base: object, kind = 'popover-auto', more: object = {}) =>
    said(
      siteWith([
        el('go', 'button', {}, undefined, {
          props: {
            label: 'Open',
            opens: 'q',
            command: kind === 'dialog' ? 'show-modal' : 'toggle-popover',
          },
        } as never),
        el(
          'q',
          'column',
          { base: { queryWidth: true, ...base }, ...more },
          [
            el('hd', 'text', {}, undefined, {
              props: { level: 'h2', runs: [{ text: 'Hi' }] },
            } as never),
          ],
          { props: { layer: kind } } as never,
        ),
      ]),
    )
  const bad = [['q', 'style.base.queryWidth', MESSAGE]]
  const w300 = { n: 300, unit: 'px' }
  const side = { side: 'bottom' }
  const button = { side: 'bottom', width: 'button' }
  for (const base of [
    {},
    { maxWidth: w300 },
    { minWidth: w300 },
    { anchor: side },
    { anchor: { ...side, width: 'min-button' } },
  ])
    assert.deepEqual(layer(base), bad, JSON.stringify(base))
  for (const base of [{ width: w300 }, { pin: 'top' }, { anchor: button }])
    assert.deepEqual(layer(base), [], JSON.stringify(base))
  // an anchor with no width in a narrower layer takes the button's width back
  assert.deepEqual(
    layer({ anchor: button }, undefined, { tablet: { anchor: side } }),
    bad,
  )
  assert.deepEqual(
    layer({ anchor: button }, undefined, { tablet: { anchor: button } }),
    [],
  )
  assert.deepEqual(layer({ maxWidth: w300 }, 'dialog'), [])
})

test('a pin with a position leaves a width container no width, and is refused', () => {
  const pinned = (style: object) =>
    said(siteWith([el('q', 'column', style, [])]))
  const bad = [
    [
      'q',
      'style.base.queryWidth',
      'Its queryWidth cannot go with a pin that a position or sticky undoes, which leaves it no width: remove one of them.',
    ],
  ]
  const base = { queryWidth: true, pin: 'top' }
  assert.deepEqual(pinned({ base }), [])
  assert.deepEqual(pinned({ base: { ...base, position: 'fixed' } }), [])
  assert.deepEqual(pinned({ base: { ...base, position: 'relative' } }), bad)
  assert.deepEqual(pinned({ base, phone: { position: 'absolute' } }), bad)
  assert.deepEqual(pinned({ base, phone: { sticky: 'top' } }), bad)
  // a pin written after the position wins over it
  assert.deepEqual(
    pinned({
      base: { queryWidth: true, position: 'relative' },
      phone: { pin: 'top' },
    }),
    [],
  )
})

test('a width container with no width in base is written to fill its parent, before every width it sets in another layer; one with a width, and any other block, is written as before', () => {
  const FILL = 'width:-moz-available;width:-webkit-fill-available;width:stretch'
  const css = (style: object) => cssOf([el('q', 'column', style, [tx('t')])])
  const free = css({ base: { queryWidth: true }, phone: { width: 'fill' } })
  assert.ok(ruleOf(free, 'c1')!.includes(FILL), free)
  assert.ok(free.indexOf(FILL) < free.indexOf('.c1{width:100%}'), free)
  const own = css({
    base: { queryWidth: true, width: { n: 300, unit: 'px' } },
  })
  assert.ok(!own.includes('stretch;') && own.includes('width:300px'), own)
  assert.ok(!css({ base: { gap: 4 } }).includes('-available'))
})

test('the width check reads a block with its has entries merged: a has width gives the container its size, and a has direction makes its parent a line', () => {
  const q = (more: unknown = {}) =>
    el('q', 'column', { base: { queryWidth: true }, ...(more as object) })
  const w300 = { n: 300, unit: 'px' }
  // a has entry that matches gives the container a width of its own
  const row = (sibs: Node[], more?: unknown) =>
    siteWith([el('rw', 'row', {}, [...sibs, q(more)])])
  const sized = { has: [{ before: 'text', decl: { width: w300 } }] }
  assert.deepEqual(said(row([tx('s')], sized)), [])
  assert.deepEqual(said(row([], sized)), [['q', 'style.base.queryWidth', ROOM]])
  // a has entry that matches makes a column a line, so its child needs a width
  const column = (kids: Node[]) =>
    siteWith([
      el(
        'p',
        'column',
        { has: [{ child: 'column', decl: { direction: 'row' } }] },
        kids,
      ),
    ])
  assert.deepEqual(said(column([q()])), [['q', 'style.base.queryWidth', ROOM]])
  assert.deepEqual(said(column([tx('s')])), [])
})

test('a validated site names the node and the path of an atWidth or a has entry it refuses', () => {
  assert.deepEqual(
    said(
      siteWith([
        colq('q', [
          el('b', 'box', {
            atWidth: [{ min: 448, decl: { queryWidth: true } }],
            has: [
              { child: 'nope', decl: {} },
              { child: 'text', decl: 5 },
            ],
          }),
        ]),
      ]),
    ).map(x => [x[0], x[1]]),
    [
      ['b', 'style.atWidth[0].decl.queryWidth'],
      ['b', 'style.has[0]'],
      ['b', 'style.has[1]'],
    ],
  )
})

// ---- the compiled rules

test('queryWidth writes a named inline-size container, and atWidth writes an @container rule on it for the node', () => {
  const css = cssOf([colq('q', [wide('w')])])
  // c0 is the page, c1 the container, c2 the block asking
  assert.ok(/\.c1\{[^}]*container:s-q\/inline-size[^}]*\}/.test(css), css)
  assert.ok(
    css.includes(
      '@container s-q (min-width:448px){.c2{flex-direction:row;align-items:center}}',
    ),
    css,
  )
  assert.ok(!css.includes('container-type'), css)
})

test('the @container rules sit in the when slot: after every state layer and the dark ones, before tablet, md, sm and phone, so a narrow screen still wins', () => {
  const css = cssOf([
    el(
      'q',
      'column',
      { base: { queryWidth: true } },
      [
        el('w', 'column', {
          base: { padding: 8 },
          hover: { bg: 'ink' },
          dark: { padding: 3 },
          focusWithin: { borderColor: 'brand' },
          when: [{ state: 's', is: 'on', decl: { padding: 5 } }],
          atWidth: [{ min: 448, decl: { padding: 16 } }],
          tablet: { padding: 6 },
          md: { padding: 5 },
          sm: { padding: 4 },
          phone: { padding: 2 },
        }),
      ],
      {
        state: [{ name: 's', values: ['on', 'off'], initial: 'off' }],
      } as never,
    ),
  ])
  const at = css.indexOf('@container s-q (min-width:448px)')
  assert.ok(at > 0, css)
  assert.ok(
    css
      .slice(at)
      .startsWith('@container s-q (min-width:448px){.c2{padding:16px}}'),
  )
  for (const before of [
    ':where(:hover)',
    's-scheme-dark) .c2{padding:3px}',
    '.c2:where(:focus-within)',
    '[data-s-s="on"]',
  ])
    assert.ok(css.indexOf(before) >= 0 && css.indexOf(before) < at, before)
  for (const after of [
    '@media (max-width: 1024px)',
    '@media (max-width: 767px)',
    '@media (max-width: 639px)',
    '@media (max-width: 600px)',
  ])
    assert.ok(css.indexOf(after) > at, after)
})

test('the entries of one node are written in their order, so a later one wins where the container is wide enough for both', () => {
  const css = cssOf([
    colq('q', [
      el('w', 'column', {
        atWidth: [
          { min: 300, decl: { gap: 4 } },
          { min: 600, decl: { gap: 12, padding: 2 } },
        ],
      }),
    ]),
  ])
  assert.ok(
    css.includes(
      '@container s-q (min-width:300px){.c2{gap:4px}}@container s-q (min-width:600px){.c2{padding:2px;gap:12px}}',
    ),
    css,
  )
})

test('an entry restates the parts of a transform it inherits from base, as a state layer does, and one with no CSS writes nothing', () => {
  const css = cssOf([
    colq('q', [
      el('w', 'box', {
        base: { scale: 2 },
        atWidth: [
          { min: 300, decl: { rotate: 5 } },
          { min: 400, decl: {} },
        ],
      }),
    ]),
  ])
  assert.ok(
    css.includes(
      '@container s-q (min-width:300px){.c2{transform:rotate(5deg) scale(2)}}',
    ),
    css,
  )
  assert.ok(!css.includes('min-width:400px'), css)
})

test('two blocks with the same atWidth share one class, and a different width makes another', () => {
  const same = { atWidth: [{ min: 300, decl: { gap: 4 } }] }
  const css = cssOf([
    colq('q', [
      el('a', 'column', same),
      el('b', 'column', same),
      el('c', 'column', { atWidth: [{ min: 310, decl: { gap: 4 } }] }),
    ]),
  ])
  assert.equal(
    [...css.matchAll(/@container s-q \(min-width:300px\)/g)].length,
    1,
  )
  assert.equal(
    [...css.matchAll(/@container s-q \(min-width:310px\)/g)].length,
    1,
  )
})

test('the editor writes the same @container rule, and a surface passes it as it is for every layout', () => {
  const nodes = [colq('q', [wide('w')])]
  assert.ok(
    cssOf(nodes, 'edit').includes(
      '@container s-q (min-width:448px){.c2{flex-direction:row;align-items:center}}',
    ),
  )
  const doc = surfaceDoc(
    n('q', 'column', {
      style: { base: { queryWidth: true } },
      children: [
        n('w', 'column', {
          style: {
            atWidth: [
              { min: 448, decl: { direction: 'row', align: 'center' } },
            ],
            has: [{ child: 'text', decl: { gap: 4 } }],
          },
          children: [
            n('t', 'text', { props: { level: 'p', runs: [{ text: 'x' }] } }),
          ],
        }),
      ],
    }),
  )
  assert.deepEqual(found(doc), [])
  for (const layout of ['desktop', 'tablet', 'phone'] as const) {
    const r = compileSurface(doc, {
      registry: surfaceRegistry(),
      profile: { ...PROFILE, layout },
      links: { page: s => s, file: () => '' },
    })
    assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
    assert.ok(
      /\.\w+\{[^}]*container:s-q\/inline-size[^}]*\}/.test(r.css),
      r.css,
    )
    assert.ok(
      r.css.includes('@container s-q (min-width:448px){'),
      `${layout} ${r.css}`,
    )
    // has is resolved when compiled: the gap is in the block's own rule
    assert.ok(/\.\w+\{[^}]*gap:4px[^}]*\}/.test(r.css), r.css)
  }
})

test('a surface refuses what a site refuses in an atWidth or a has entry, at the same path, and a pinned block in one as it does in a when layer', () => {
  const refused = (style: unknown) =>
    validateSite(
      surfaceDoc(n('b', 'box', { style: style as never })),
      surfaceRegistry(),
      PROFILE,
    ).map(p => [p.nodeId, p.path])
  assert.deepEqual(
    refused({ atWidth: [{ min: 448, decl: { queryWidth: true } }] }),
    [['b', 'style.atWidth[0].decl.queryWidth']],
  )
  assert.deepEqual(refused({ has: [{ child: 'nope', decl: {} }] }), [
    ['b', 'style.has[0]'],
  ])
  // a decl that pins a block is refused in an entry as in a layer; an atWidth with no container above it is refused beside it, on a surface as on a site, so the answer holds that problem too
  for (const key of ['atWidth', 'has'] as const) {
    const e = key === 'atWidth' ? { min: 448 } : { child: 'text' }
    const found = validateSite(
      surfaceDoc(
        n('b', 'box', {
          style: { [key]: [{ ...e, decl: { position: 'fixed' } }] } as never,
        }),
      ),
      surfaceRegistry(),
      PROFILE,
    )
    assert.ok(
      found.some(
        p => p.nodeId === 'b' && p.message.includes('pinned or fixed block'),
      ),
      key,
    )
  }
})

// ---- has

const PAD = [4, 12, 4, 8]
const hasField = (
  id: string,
  entries: unknown[],
  base: unknown = { padding: [4, 12, 4, 12] },
) => el(id, 'box', { base, has: entries })
const padOf = (css: string, cls: string) =>
  /padding:([^;}]*)/.exec(ruleOf(css, cls) ?? '')?.[1]

/** The padding the block `f` is written with: `before`, `after` and `child` are the three ways a sibling or a child counts. */
const padWith = (nodes: Node[], id = 'f') => {
  const r = compiled(nodes, 'edit')
  const m = new RegExp(
    `class="(c\\d+)"[^>]*data-id="${id}"|data-id="${id}"[^>]*class="(c\\d+)"`,
  ).exec(r.html)
  assert.ok(m, r.html)
  return padOf(r.css, (m![1] ?? m![2])!)
}

test('a block with an earlier sibling of the kind takes the decl of its has entry over its base, as a plain padding, and writes no :has() and no @container', () => {
  const nodes = [
    el('r1', 'row'),
    hasField('f', [{ before: 'row', decl: { padding: PAD } }]),
  ]
  assert.equal(padWith(nodes), '4px 12px 4px 8px')
  const css = cssOf(nodes)
  assert.ok(!css.includes('@container') && !css.includes(':has('), css)
})

test('before, after and child each look at the right nodes: any earlier sibling, any later sibling, a direct child', () => {
  const entries = [
    { before: 'row', decl: { padding: 1 } },
    { after: 'image', decl: { padding: 2 } },
    { child: 'divider', decl: { padding: 3 } },
  ]
  const f = (children?: Node[]) =>
    el('f', 'box', { base: { padding: 9 }, has: entries }, children)
  const row = el('r1', 'row')
  const img = el('im', 'image', undefined, undefined, {
    props: { alt: '' },
  } as never)
  const div = el('dv', 'divider')
  assert.equal(padWith([f()]), '9px')
  assert.equal(padWith([row, f()]), '1px')
  // not adjacent: any earlier sibling counts
  assert.equal(padWith([row, el('x', 'box'), f()]), '1px')
  // a later row is no earlier one
  assert.equal(padWith([f(), row]), '9px')
  assert.equal(padWith([f(), img]), '2px')
  assert.equal(padWith([img, f()]), '9px')
  // a child, and a grandchild is no child
  assert.equal(padWith([f([div])]), '3px')
  assert.equal(padWith([f([el('in', 'box', undefined, [div])])]), '9px')
  // later entries win where several match
  assert.equal(padWith([row, f([div])]), '3px')
})

test('a node hidden on its base layer does not count, and one hidden on a width layer or in the dark does', () => {
  const f = (children?: Node[]) =>
    el(
      'f',
      'box',
      {
        base: { padding: 9 },
        has: [
          { before: 'row', decl: { padding: 1 } },
          { child: 'divider', decl: { padding: 3 } },
        ],
      },
      children,
    )
  const hid = (style: unknown) => el('r1', 'row', style)
  assert.equal(padWith([hid({ base: { hidden: true } }), f()]), '9px')
  assert.equal(padWith([hid({ base: { hidden: false } }), f()]), '1px')
  assert.equal(padWith([hid({ phone: { hidden: true } }), f()]), '1px')
  assert.equal(padWith([hid({ tablet: { hidden: true } }), f()]), '1px')
  assert.equal(padWith([hid({ dark: { hidden: true } }), f()]), '1px')
  assert.equal(
    padWith([f([el('dv', 'divider', { base: { hidden: true } })])]),
    '9px',
  )
  // a node a state shows is hidden on its base: it does not count (the note's limit)
  const holder = el(
    'h',
    'box',
    {},
    [
      hid({
        base: { hidden: true },
        when: [{ state: 's', is: 'on', decl: { hidden: false } }],
      }),
      f(),
    ],
    { state: [{ name: 's', values: ['on', 'off'], initial: 'off' }] } as never,
  )
  assert.equal(padWith([holder]), '9px')
})

test('a key table: every key a has entry accepts compiles as the same key set on the base layer, for every reader of the base', () => {
  const place = (kind: string, style: unknown) => {
    const w = el('w', kind, style, kind === 'text' ? undefined : [tx('in')])
    const r = compilePage(
      siteWith([
        el('q', 'row', { base: { queryWidth: true } }, [tx('sib'), w]),
      ]),
      'home',
      { registry: reg, mode: 'edit' },
    )
    return r.ok ? [r.css, r.html] : r.problems
  }
  let compared = 0
  const widthKeys = new Set<string>()
  for (const kind of ['box', 'row', 'column', 'grid', 'text', 'button'])
    for (const key of KINDS[kind as 'box'].styles) {
      const example = (PROPS as Record<string, { example?: unknown }>)[key]
        ?.example
      if (example === undefined) continue
      const entry = [{ before: 'text', decl: { [key]: example } }]
      if (check(kind, { has: entry }).problems.length) continue
      const asBase = place(kind, { base: { [key]: example } })
      if (!Array.isArray(asBase) || typeof asBase[0] !== 'string') continue
      assert.deepEqual(
        place(kind, { has: entry }),
        asBase,
        `${kind}.${key} through has`,
      )
      compared++
      if (key === 'width' || key === 'snap') widthKeys.add(`${kind}.${key}`)
    }
  // the readers that took the raw base layer: a width that stops a flex item shrinking, and a snap its children align to
  assert.ok(widthKeys.has('box.width') && widthKeys.has('box.snap'))
  assert.ok(compared > 100, String(compared))
})

test('the trees the measure reads hold the resolved base layer of a has entry, and no has list', () => {
  const doc = siteWith([
    el('r1', 'row'),
    el('f', 'box', {
      base: { padding: 9 },
      has: [{ before: 'row', decl: { padding: 1, font: 'sys:serif' } }],
    }),
  ])
  const f = unrolledTrees(doc, 'home', reg)[0]!.children!.find(
    c => c.id === 'f',
  )!
  assert.deepEqual(f.style, { base: { padding: 1, font: 'sys:serif' } })
})

test('has keeps what the entry does not set, and a block no entry matches compiles as one with no has', () => {
  const plain = cssOf([el('f', 'box', { base: { padding: 9, bg: 'ink' } })])
  const kept = cssOf([
    el('f', 'box', {
      base: { padding: 9, bg: 'ink' },
      has: [{ before: 'row', decl: { padding: 1 } }],
    }),
  ])
  assert.equal(kept, plain)
  const merged = cssOf([
    el('r1', 'row'),
    el('f', 'box', {
      base: { padding: 9, bg: 'ink' },
      has: [{ before: 'row', decl: { padding: 1 } }],
    }),
  ])
  assert.ok(merged.includes('padding:1px'), merged)
  assert.ok(
    /background-color:var\(--s-ink\)/.test(merged) &&
      /padding:1px/.test(merged) &&
      !/padding:9px/.test(merged),
    merged,
  )
})

test('two blocks that differ only by their siblings get two classes, and two alike share one', () => {
  const g = () =>
    el('g', 'box', {
      base: { padding: 9 },
      has: [{ before: 'row', decl: { padding: 1 } }],
    })
  const h = () =>
    el('h', 'box', {
      base: { padding: 9 },
      has: [{ before: 'row', decl: { padding: 1 } }],
    })
  const i = () =>
    el('i', 'box', {
      base: { padding: 9 },
      has: [{ before: 'row', decl: { padding: 1 } }],
    })
  const r = compiled([g(), el('r1', 'row'), h(), i()], 'edit')
  const cls = (id: string) =>
    new RegExp(
      `class="(c\\d+)"[^>]*data-id="${id}"|data-id="${id}"[^>]*class="(c\\d+)"`,
    ).exec(r.html)!
  const c = (id: string) => cls(id)[1] ?? cls(id)[2]
  assert.notEqual(c('g'), c('h'))
  assert.equal(c('h'), c('i'))
})

test('has follows the unrolled tree: the parts of an instance are siblings of each other, and a part a use removed is not counted', () => {
  const master = el('root', 'column', {}, [
    el('lead', 'row'),
    el('f', 'box', {
      base: { padding: 9 },
      has: [{ before: 'row', decl: { padding: 1 } }],
    }),
  ])
  const doc = {
    ...pageOf(el('r', 'column', {}, [inst('i1', 'card')])),
    components: [comp('card', master, { props: [] })],
  } as SiteDocument
  const r = compilePage(doc, 'home', { registry: reg, mode: 'live' })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  assert.ok(/padding:1px/.test(r.css) && !/padding:9px/.test(r.css), r.css)
  const hidden = {
    ...doc,
    pages: [
      {
        ...doc.pages[0]!,
        root: el('r', 'column', {}, [
          {
            ...inst('i1', 'card'),
            overrides: { lead: { style: { base: { hidden: true } } } },
          } as Node,
        ]),
      },
    ],
  } as SiteDocument
  const h = compilePage(hidden, 'home', { registry: reg, mode: 'live' })
  assert.ok(h.ok, JSON.stringify(!h.ok && h.problems))
  assert.ok(/padding:9px/.test(h.css) && !/padding:1px/.test(h.css), h.css)
})

test('a has entry of a right-to-left site is mirrored as every other layer is, and so is an atWidth one', () => {
  const m = pageStyle(
    {
      atWidth: [{ min: 200, decl: { gradient: { at: 'left' } } }],
      has: [{ child: 'text', decl: { gradient: { at: 'left' } } }],
    } as never,
    true,
  ) as never as {
    atWidth: { decl: { gradient: { at: string } } }[]
    has: { decl: { gradient: { at: string } } }[]
  }
  assert.equal(m.atWidth[0]!.decl.gradient.at, 'right')
  assert.equal(m.has[0]!.decl.gradient.at, 'right')
  assert.ok(Array.isArray(m.atWidth) && Array.isArray(m.has))
})

test('a font an atWidth or a has entry names is loaded with the page', () => {
  const doc = siteWith([
    el('b', 'box', {
      atWidth: [{ min: 300, decl: { font: 'cat:inter' } }],
    }),
    el('c', 'box', { has: [{ child: 'text', decl: { font: 'cat:lora' } }] }, [
      tx('t'),
    ]),
  ])
  doc.fonts = ['sys:serif', 'sys:sans', 'cat:inter', 'cat:lora']
  const names = fontsOf(
    doc,
    prepare(doc, [doc.pages[0]!.root], { registry: reg, mode: 'live' } as never)
      .shell,
  )
  assert.ok(
    names.includes('cat:inter' as never) && names.includes('cat:lora' as never),
    JSON.stringify(names),
  )
})

test('the focus mark guard counts an atWidth layer as a later layer that sets the ring', () => {
  const ring = { x: 0, y: 0, blur: 0, spread: 2, color: '#3b82f6' }
  const doc = (decl: unknown) =>
    siteWith([
      colq('q', [
        el(
          'b',
          'button',
          {
            focus: { outline: 'none', shadow: [ring] },
            atWidth: [{ min: 300, decl }],
          },
          undefined,
          { props: { label: 'Go' } },
        ),
      ]),
    ])
  assert.deepEqual(said(doc({ padding: 4 })), [])
  const out = said(doc({ shadow: [{ ...ring, spread: 0 }] }))
  assert.equal(out.length, 1, JSON.stringify(out))
  assert.equal(out[0]![0], 'b')
  assert.ok(
    String(out[0]![2]).includes('style.atWidth[0].decl.shadow'),
    String(out[0]![2]),
  )
})

test('a document that uses none of the new forms compiles byte for byte as it did before them', () => {
  const t1 = tx('t1', { base: { fitWidth: true } })
  const nodes = [
    el(
      'a',
      'column',
      {
        base: { padding: 4, gap: 2 },
        hover: { bg: 'ink' },
        dark: { bg: 'ink' },
        tablet: { padding: 2 },
        md: { gap: 1 },
        phone: { padding: 1 },
        focusWithin: { borderColor: 'brand' },
        when: [{ state: 'v', is: 'on', decl: { padding: 8 } }],
      },
      [
        el('b', 'row', { base: { gap: 4, align: 'center' } }, [t1, tx('t2')]),
        el('c', 'box', { base: { padding: [4, 12, 4, 8] } }),
        el('d', 'box', { base: { padding: [4, 12, 4, 8] } }),
      ],
      {
        state: [{ name: 'v', values: ['on', 'off'], initial: 'off' }],
      } as never,
    ),
  ]
  const sha = (mode: 'live' | 'edit') => {
    const r = compiled(nodes, mode)
    return createHash('sha256')
      .update(`${r.css}\n${withPattern(r.html)}`)
      .digest('hex')
  }
  // taken at the base this task started from (885a89b7); the live page moved in beta.11 with the states script and its policy hash, and both pages with the exact `fitWidth` of `t1` (its last step, the two rules that hide the copy where the estimate stands): without it they are as they were
  // the scripts share no names (#90): with the scripts of before, the live hash is the one of before
  assert.equal(
    sha('live'),
    '794f289b5a55c8b480aa0e9afe0a7d44daef002c4bb19f04f2854aedd19c3381',
  )
  assert.equal(
    sha('edit'),
    '5d246bfa7fe6c44783e6af94d5c977460b0200acaa8035473ee04d70d1e0016c',
  )
})

test('an instance override appends its atWidth and has entries to the part, as it does for when, and the page compiles them', () => {
  const master = el('root', 'column', {}, [
    el('lead', 'row'),
    el('w', 'box', { has: [{ before: 'row', decl: { padding: 3 } }] }),
  ])
  const doc = {
    ...pageOf(
      el('r', 'column', {}, [
        colq('q', [
          {
            ...inst('i1', 'card'),
            overrides: {
              w: {
                style: {
                  atWidth: [{ min: 300, decl: { padding: 4 } }],
                  has: [{ before: 'row', decl: { margin: 5 } }],
                },
              },
            },
          } as Node,
        ]),
      ]),
    ),
    components: [comp('card', master, { props: [] })],
  } as SiteDocument
  assert.deepEqual(said(doc), [])
  const r = compilePage(doc, 'home', { registry: reg, mode: 'live' })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  assert.ok(
    /@container s-q \(min-width:300px\)\{\.c\d+\{padding:4px\}\}/.test(r.css),
    r.css,
  )
  // both has entries match and are merged in order
  assert.ok(/padding:3px;margin:5px|margin:5px;padding:3px/.test(r.css), r.css)
})

test("has and atWidth on a field: the note's field after a row puts its padding where the base padding of a field goes, and an atWidth reaches the field, its control, its drawn mark and a switch's thumb", () => {
  const field = (id: string, style: unknown, props: object): Node =>
    el(id, 'field', style, undefined, { props } as never)
  const nodes = [
    el('fm', 'form', { base: { queryWidth: true } }, [
      el('r1', 'row'),
      field(
        'f',
        {
          base: { padding: [4, 12, 4, 12] },
          has: [{ before: 'row', decl: { padding: [4, 12, 4, 8] } }],
        },
        { name: 'email' },
      ),
      field(
        'cb',
        {
          base: { appearance: 'none' },
          atWidth: [
            { min: 300, decl: { mark: { color: 'brand' }, bg: 'ink' } },
          ],
        },
        { name: 'message', input: 'checkbox', label: 'Agree' },
      ),
      field(
        'sw',
        { atWidth: [{ min: 300, decl: { input: { height: 30 } } }] },
        { name: 'subject', input: 'switch', label: 'Switch' },
      ),
    ]),
  ]
  const r = compiled(nodes, 'edit')
  const css = ownBlocks(r.css)
  const at = (cls: string) =>
    [...css.matchAll(/@container s-q \(min-width:300px\)\{([^}]*)\{[^}]*\}\}/g)]
      .map(m => m[0])
      .filter(x => x.includes(cls))
  // the padding of the has entry sits in the one rule that holds the field's base padding, on the field's control (as on a site with centreMaxWidth)
  const ctl =
    /<label class="c\d+" data-id="f">[^]*?<input[^>]* class="(c\d+)"/.exec(
      r.html,
    )![1]!
  assert.match(
    css,
    new RegExp(`\\.${ctl}\\{[^}]*padding:4px 12px 4px 8px[^}]*\\}`),
  )
  assert.ok(!r.css.includes('padding:4px 12px 4px 12px'), r.css)
  // the mark: the control takes the fill and the pseudo-element the colour
  assert.match(
    css,
    /@container s-q \(min-width:300px\)\{\.c\d+\{background-color:var\(--s-ink\)\}\}/,
  )
  assert.match(
    css,
    /@container s-q \(min-width:300px\)\{\.c\d+::before\{background-color:var\(--s-brand\)\}\}/,
  )
  // a switch: the track's height and the thumb's follow it, as a state layer writes them
  assert.match(
    css,
    /@container s-q \(min-width:300px\)\{\.c\d+\{height:30px;--s-mh:26px\}\}/,
  )
  assert.equal(at('::before').length, 1)
})

test("a site colour at an alpha and a mix of two compile in an atWidth and a has entry, on a block and on a drawn checkbox's mark and control", () => {
  const colors: SiteStyles['colors'] = [
    { id: 'a', name: 'A', value: '#112233', darkValue: '#aabbcc' },
    { id: 'b', name: 'B', value: '#445566' },
  ]
  const tint = { style: 'a', alpha: 0.5 }
  const mix = { mix: [{ style: 'a' }, { style: 'b' }, 5] }
  const TINT = 'color-mix(in oklab,var(--s-c-a) 50%,transparent)'
  const MIX = 'color-mix(in oklab,var(--s-c-a),var(--s-c-b) 5%)'
  const nodes = [
    el('fm', 'form', { base: { queryWidth: true } }, [
      tx('t'),
      el('pad', 'box', {
        atWidth: [{ min: 300, decl: { bg: tint } }],
        has: [{ before: 'text', decl: { bg: mix } }],
      }),
      el(
        'cb',
        'field',
        {
          base: { appearance: 'none' },
          atWidth: [{ min: 300, decl: { mark: { color: tint }, bg: mix } }],
          has: [
            {
              before: 'text',
              decl: { mark: { color: mix }, input: { bg: tint } },
            },
          ],
        },
        undefined,
        { props: { name: 'message', input: 'checkbox', label: 'Agree' } },
      ),
    ]),
  ]
  const doc = {
    ...siteWith(nodes),
    styles: { ...defaultSiteStyles(LOOK), colors },
  }
  assert.deepEqual(said(doc), [])
  const r = compilePage(doc, 'home', { registry: reg, mode: 'live' })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  const css = ownBlocks(r.css)
  const pad = /<div class="(c\d+)"><\/div>/.exec(r.html)![1]!
  assert.equal(ruleOf(r.css, pad), `min-width:0;background-color:${MIX}`)
  assert.ok(
    css.includes(
      `@container s-q (min-width:300px){.${pad}{background-color:${TINT}}}`,
    ),
    css,
  )
  // the drawn checkbox: the has entry is its base, the atWidth entry its own rule, on the control and on the mark
  assert.match(
    css,
    new RegExp(
      `\\.(c\\d+)::before\\{background-color:${MIX.replace(/[()]/g, '\\$&')}\\}`,
    ),
  )
  assert.match(
    css,
    new RegExp(
      `@container s-q \\(min-width:300px\\)\\{\\.c\\d+::before\\{background-color:${TINT.replace(/[()]/g, '\\$&')}\\}\\}`,
    ),
  )
  assert.match(
    css,
    new RegExp(
      `@container s-q \\(min-width:300px\\)\\{\\.c\\d+\\{background-color:${MIX.replace(/[()]/g, '\\$&')}\\}\\}`,
    ),
  )
  assert.ok(r.css.includes(`background-color:${TINT}`), r.css)
})

test('atWidth on a details writes the summary beside the block, and one on a dialog that opens with its own transition holds display in its list, as a state layer does', () => {
  const d = compiled([
    el('qq', 'box', { base: { queryWidth: true } }, [
      el(
        'dt',
        'details',
        {
          atWidth: [{ min: 300, decl: { bg: 'ink', summary: { padding: 3 } } }],
        },
        [tx('tt')],
        { props: { summary: 'More' } } as never,
      ),
    ]),
  ])
  assert.match(
    ownBlocks(d.css),
    /@container s-q \(min-width:300px\)\{\.c\d+\{background-color:var\(--s-ink\)\}\}@container s-q \(min-width:300px\)\{\.c\d+>summary\{padding:3px\}\}/,
  )
  const dialog = (over: object) =>
    el(
      'dlg',
      'box',
      {
        base: {
          opacity: 0,
          transition: { what: 'all', ms: 200, ease: 'smooth', opening: true },
        },
        open: { opacity: 1 },
        ...over,
      },
      undefined,
      { props: { layer: 'dialog' } } as never,
    )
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
  // the styles alone: a dialog's name is a check of the site, and this asks only what the sheet writes
  const sheet = (over: object) =>
    compileStyles(
      {
        id: 'root',
        kind: 'free',
        name: 'P',
        slot: {},
        children: [
          el('q2', 'box', { base: { queryWidth: true } }, [dialog(over)]),
        ],
      } as unknown as Node,
      {
        look,
        mode: 'live',
        style: { fileUrl: () => undefined, fontFamily: () => 'x' },
      },
    ).rules
  const plain = sheet({ atWidth: [{ min: 300, decl: { opacity: 0.5 } }] })
  const own = sheet({
    atWidth: [
      {
        min: 300,
        decl: { transition: { what: 'all', ms: 500, ease: 'linear' } },
      },
    ],
  })
  // a rule with no transition of its own does not touch the property list; one with its own holds display and overlay
  assert.ok(!/min-width:300px\)\{\.c\d+\{[^}]*--s-hold/.test(plain), plain)
  assert.match(
    own,
    /@container s-q \(min-width:300px\)\{\.c\d+\{transition-property:all var\(--s-hold,\);transition-duration:500ms/,
  )
})

test('an entry writes what a layer writes beside its decl: the lines of a divide, a label alignment, a top edge, one line of a menu', () => {
  const entry = (kind: string, decl: object, more: Partial<Node> = {}) =>
    /@container s-q \(min-width:400px\)\{(.*?\})\}/.exec(
      cssOf([
        el('q', 'column', { base: { queryWidth: true } }, [
          el('b', kind, { atWidth: [{ min: 400, decl }] }, undefined, more),
        ]),
      ]),
    )![1]!
  const item = ':not([data-cm-m])'
  const turned = entry(
    'column',
    { direction: 'row' },
    { props: { divide: true }, children: [tx('a'), tx('c')] },
  )
  const cls = /^\.(\w+)\{/.exec(turned)![1]!
  assert.equal(
    turned,
    `.${cls}{flex-direction:row}.${cls}>${item}+${item}{border-width:0}.${cls}>${item}+${item}{border-inline-start-width:1px}`,
  )
  assert.match(
    entry('button', { textAlign: 'end' }, { props: { label: 'go' } }),
    /text-align:end;justify-content:flex-end\}$/,
  )
  assert.match(
    entry('divider', { border: { width: 4, color: 'ink' } }),
    /\{border:0;border-top:4px solid var\(--s-ink\)\}$/,
  )
  assert.match(entry('menu', { overflow: 'scroll-x' }), /flex-wrap:nowrap\}$/)
  // an entry that needs nothing beside it is written as it was
  assert.match(entry('column', { gap: 4 }), /^\.\w+\{gap:4px\}$/)
})
