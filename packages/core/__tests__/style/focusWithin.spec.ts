import '../asWritten.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compilePage, compileSurface } from '../../src/compile/index.ts'
import { validateSite } from '../../src/index.ts'
import type { Node, SiteDocument, SiteStyles } from '../../src/index.ts'
import { defaultSiteStyles } from '../../src/style/index.ts'
import { STATES, WRITE_ORDER } from '../../src/document/layers.ts'
import { DARK_STATE_STYLES, KINDS, kindSpec } from '../../src/document/kinds.ts'
import { PROPS, checkStyle } from '../../src/style/decl.ts'
import {
  found,
  n,
  PROFILE,
  surfaceDoc,
  surfaceRegistry,
} from '../surfaceKit.ts'
import {
  LOOK,
  node,
  projectsList,
  sampleRegistry,
  selectorsOf,
  siteWith,
  text,
} from '../kit.ts'

const reg = sampleRegistry()
const RING = { x: 0, y: 0, blur: 0, spread: 3, color: '#3b82f680' }
const BASE_ONLY = [
  'appearance',
  'backdrop',
  'animate',
  'appearAfter',
  'reveal',
  'side',
  'fitWidth',
  'unitHover',
  'queryWidth',
  'arrow',
]
const RING_CSS = 'box-shadow:0px 0px 0px 3px #3b82f680'
const live = (nodes: Node[]): SiteDocument => siteWith(nodes)
const compiled = (nodes: Node[], mode: 'live' | 'edit' = 'live') => {
  const r = compilePage(live(nodes), 'home', { registry: reg, mode })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r
}
const cssOf = (nodes: Node[], mode: 'live' | 'edit' = 'live') =>
  compiled(nodes, mode).css
const box = (id: string, style: unknown, children?: Node[]): Node =>
  ({ id, kind: 'box', name: id, slot: {}, style, children }) as Node
const said = (nodes: Node[]) =>
  validateSite(live(nodes), reg).map(p => [p.nodeId, p.path, p.message])
const check = (kind: string, style: unknown) => checkStyle(kind as 'box', style)
/** The containers the core knows. */
const CONTAINERS = Object.entries(KINDS)
  .filter(([, s]) => s.role === 'container')
  .map(([k]) => k)
const LEAVES = Object.entries(KINDS)
  .filter(([, s]) => s.role === 'leaf')
  .map(([k]) => k)

// ---- the name and the place

test('focusWithin is a style layer written after darkFocus and before disabled, and no existing layer moves', () => {
  const without = <T extends string>(l: readonly T[]) =>
    l.filter(x => x !== ('focusWithin' as string))
  assert.deepEqual(without(STATES), [
    'base',
    'tablet',
    'md',
    'sm',
    'phone',
    'hover',
    'pressed',
    'focus',
    'current',
    'open',
    'expanded',
    'checked',
    'invalid',
    'dark',
    'darkHover',
    'darkFocus',
    'disabled',
    'print',
  ])
  assert.deepEqual(without(WRITE_ORDER), [
    'base',
    'hover',
    'pressed',
    'focus',
    'current',
    'open',
    'expanded',
    'checked',
    'invalid',
    'dark',
    'darkHover',
    'darkFocus',
    'disabled',
    'when',
    'tablet',
    'md',
    'sm',
    'phone',
  ])
  for (const list of [STATES, WRITE_ORDER] as readonly (readonly string[])[]) {
    assert.equal(
      list.indexOf('focusWithin'),
      list.indexOf('darkFocus') + 1,
      list.join(),
    )
  }
})

// ---- the kinds and the decls

test('every container takes a focusWithin layer, a leaf refuses it at its path, and anything but an object is refused', () => {
  assert.ok(CONTAINERS.length >= 12, CONTAINERS.join())
  for (const kind of CONTAINERS)
    assert.deepEqual(check(kind, { focusWithin: {} }).problems, [], kind)
  for (const kind of LEAVES) {
    assert.deepEqual(
      check(kind, { focusWithin: {} }).problems,
      [`style.focusWithin does not apply to ${kind}`],
      kind,
    )
  }
  for (const bad of [null, 3, 'x', [1]])
    assert.deepEqual(
      check('box', { focusWithin: bad }).problems,
      ['style.focusWithin must be an object'],
      JSON.stringify(bad),
    )
})

test('a container of a plug-in takes focusWithin as the core containers do, and a leaf of one does not', () => {
  const plug = (role: 'container' | 'leaf') =>
    new Map([['plug', { ...KINDS.box, role }]])
  assert.deepEqual(
    checkStyle(
      'plug' as 'box',
      { focusWithin: {} },
      undefined,
      plug('container'),
    ).problems,
    [],
  )
  assert.deepEqual(
    checkStyle('plug' as 'box', { focusWithin: {} }, undefined, plug('leaf'))
      .problems,
    ['style.focusWithin does not apply to plug'],
  )
})

test('focusWithin takes paint only: every key a dark state layer takes, and every other key is refused at its path with the layer to use', () => {
  const spec = kindSpec('box')!
  const value: Record<string, unknown> = {
    shadow: [RING],
    border: { width: 1, color: 'ink' },
    borderColor: 'ink',
    bg: 'ink',
    color: 'brand',
  }
  for (const [k, v] of Object.entries(value))
    assert.deepEqual(check('box', { focusWithin: { [k]: v } }).problems, [], k)
  const taken: string[] = []
  const refused: string[] = []
  const skipped: string[] = []
  for (const k of spec.styles) {
    const ok = DARK_STATE_STYLES.includes(k)
    // a value of the key's own: the one its check accepts, found from the examples the key table holds
    const eg = PROPS[k].example
    if (eg === undefined) {
      skipped.push(k)
      continue
    }
    const { problems } = check('box', { focusWithin: { [k]: eg } })
    if (ok) {
      assert.deepEqual(problems, [], k)
      taken.push(k)
    } else {
      // a base-only key says so; the rest are told the layer is paint only
      assert.deepEqual(
        problems,
        [
          BASE_ONLY.includes(k)
            ? `style.focusWithin.${k} applies on the base layer only`
            : k === 'anchor'
              ? 'style.focusWithin.anchor applies in the base, tablet, md, sm and phone layers only: move it to one of them'
              : `style.focusWithin.${k} is not allowed: a focusWithin layer changes paint only; set ${k} in style.base`,
        ],
        k,
      )
      refused.push(k)
    }
  }
  assert.deepEqual(skipped, [], 'a key with no example is not tested')
  assert.ok(taken.includes('shadow') && taken.includes('bg'), taken.join())
  for (const k of ['padding', 'opacity', 'scale', 'width', 'hidden', 'z'])
    assert.ok(refused.includes(k), k)
})

test('focusWithin refuses an outline with the focus mark sentence, and a details refuses its summary there', () => {
  assert.deepEqual(
    check('details', { focusWithin: { outline: 'none' } }).problems,
    [
      'style.focusWithin.outline does not belong in this layer: an outline is the focus mark, so set it in style.focus (or style.darkFocus for the dark scheme)',
    ],
  )
  assert.deepEqual(
    check('details', { focusWithin: { summary: { shadow: [RING] } } }).problems,
    [
      'style.focusWithin.summary is not allowed: a focusWithin layer changes paint only; set summary in style.base',
    ],
  )
})

test('a validated site names the node and the path of a focusWithin key it refuses, and a leaf refuses the layer', () => {
  assert.deepEqual(
    said([box('card', { focusWithin: { padding: 4 } })]).map(x =>
      x.slice(0, 2),
    ),
    [['card', 'style.focusWithin.padding']],
  )
  const text = (style: unknown): Node =>
    ({
      id: 't',
      kind: 'text',
      name: 't',
      slot: {},
      props: { level: 'p', runs: [{ text: 'x' }] },
      style,
    }) as Node
  assert.deepEqual(said([text({ focusWithin: { bg: 'ink' } })]), [
    ['t', 'style.focusWithin', 'Its style.focusWithin does not apply to text.'],
  ])
  assert.deepEqual(
    said([
      box('ok', { focusWithin: { shadow: [RING], borderColor: 'brand' } }),
    ]),
    [],
  )
})

// ---- the compiled rules

/** Every `:focus-within` rule of a sheet, with its class and its declarations. */
// a rule that several classes share names each of them in its selector list
const within = (css: string) =>
  [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].flatMap(m =>
    selectorsOf(m[1]!).flatMap(sel => {
      const c = /^\.(c\w+):where\(:focus-within\)$/.exec(sel)
      return c ? [{ cls: c[1]!, decl: m[2]!, at: m.index! }] : []
    }),
  )

test('a container with a focusWithin layer writes its rule on :focus-within, after dark, darkHover and darkFocus, before the width layers', () => {
  const r = compiled([
    {
      id: 'more',
      kind: 'details',
      name: 'more',
      slot: {},
      props: { summary: 'More' },
      style: {
        base: { padding: 4 },
        dark: { bg: 'ink' },
        darkHover: { bg: 'ink' },
        darkFocus: { bg: 'ink' },
        focusWithin: { shadow: [RING] },
        tablet: { padding: 2 },
        phone: { padding: 1 },
      },
    } as Node,
  ])
  const rules = within(r.css)
  assert.equal(rules.length, 1, r.css)
  const [own] = rules
  assert.equal(own!.decl, RING_CSS)
  assert.ok(r.html.includes(`<details class="${own!.cls}"`), r.html)
  const c = own!.cls
  // after the dark rules of the saved scheme and of the system's, hover and focus
  for (const before of [
    `s-scheme-auto) .${c}:where(:hover)`,
    `s-scheme-auto) .${c}:where(:hover)`,
    `s-scheme-dark) .${c}{`,
  ])
    assert.ok(
      r.css.lastIndexOf(before) >= 0 && own!.at > r.css.lastIndexOf(before),
      before,
    )
  assert.ok(own!.at < r.css.indexOf('@media (max-width: 1024px)'), r.css)
  assert.ok(own!.at < r.css.indexOf('@media (max-width: 600px)'), r.css)
  // nothing is written for the summary
  assert.ok(!r.css.includes('summary:where(:focus-within)'), r.css)
})

test('a box writes only the one rule: the ring, on :focus-within, once, in both schemes', () => {
  const css = cssOf([
    box('card', {
      base: { padding: 8 },
      dark: { shadow: [{ ...RING, color: '#ffffff40' }] },
      focusWithin: { shadow: [RING], borderColor: 'brand' },
    }),
  ])
  const rules = within(css)
  assert.equal(rules.length, 1, css)
  assert.equal(rules[0]!.decl, `border-color:var(--s-brand);${RING_CSS}`)
  // written once, plain: dark has no twin, so it holds in the dark scheme too
  assert.ok(
    !css.includes(`s-scheme-dark) .${rules[0]!.cls}:where(:focus-within)`),
  )
  // after both dark paths of the same property, so a focused container shows its ring in dark
  const dark = css.lastIndexOf(`s-scheme-auto) .${rules[0]!.cls}{`)
  assert.ok(dark > 0 && rules[0]!.at > dark, css)
})

test('a site colour in focusWithin, whole or at an alpha, reads the palette as every layer does: the ring and the border of the input group the kit draws', () => {
  const colors: SiteStyles['colors'] = [
    { id: 'a', name: 'A', value: '#112233', darkValue: '#aabbcc' },
  ]
  const ring = {
    x: 0,
    y: 0,
    blur: 0,
    spread: 3,
    color: { style: 'a', alpha: 0.5 },
  }
  const doc = {
    ...live([
      box('card', {
        focusWithin: { borderColor: { style: 'a' }, shadow: [ring] },
      }),
    ]),
    styles: { ...defaultSiteStyles(LOOK), colors },
  }
  assert.deepEqual(validateSite(doc, reg), [])
  const r = compilePage(doc, 'home', { registry: reg, mode: 'live' })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  assert.deepEqual(
    within(r.css).map(x => x.decl),
    [
      'border-color:var(--s-c-a);box-shadow:0px 0px 0px 3px color-mix(in oklab,var(--s-c-a) 50%,transparent)',
    ],
  )
})

test("focusWithin meets the wave's disabled, md and sm: a ringed card is written before its field's disabled rule and before the md and sm bands, which win at their width", () => {
  const r = compiled([
    box(
      'card',
      {
        focusWithin: { bg: '#111111', shadow: [RING] },
        md: { bg: '#222222' },
        sm: { bg: '#333333' },
      },
      [
        {
          id: 'fm',
          kind: 'form',
          name: 'fm',
          slot: {},
          children: [
            {
              id: 'f',
              kind: 'field',
              name: 'f',
              slot: {},
              props: { name: 'name', label: 'Who', disabled: true },
              style: { disabled: { bg: '#999999' } },
            } as Node,
          ],
        } as Node,
      ],
    ),
  ])
  const [ring] = within(r.css)
  assert.ok(ring, r.css)
  assert.equal(ring.decl, `background-color:#111111;${RING_CSS}`)
  const dis = r.css.indexOf(':where(:disabled){background-color:#999999}')
  const md = r.css.indexOf(
    `@media (max-width: 767px){:where(.s-site--live) .${ring.cls}{background-color:#222222}}`,
  )
  const sm = r.css.indexOf(
    `@media (max-width: 639px){:where(.s-site--live) .${ring.cls}{background-color:#333333}}`,
  )
  assert.ok(dis > 0 && md > 0 && sm > 0, r.css)
  assert.ok(
    ring.at < dis && dis < md && md < sm,
    `${ring.at} ${dis} ${md} ${sm}`,
  )
})

test('a width layer of the same property still wins at its width, and the editor writes the same rule', () => {
  const nodes = [
    box('card', {
      focusWithin: { shadow: [RING] },
      sm: { padding: 2 },
      phone: { padding: 1 },
    }),
  ]
  const live = within(cssOf(nodes, 'live'))
  assert.deepEqual(
    within(cssOf(nodes, 'edit')).map(x => x.decl),
    [RING_CSS],
  )
  assert.equal(live.length, 1)
  assert.ok(
    live[0]!.at < cssOf(nodes).indexOf('@media (max-width: 639px)'),
    'before sm',
  )
})

test('every container kind that draws a class rule writes the layer', () => {
  const style = { focusWithin: { bg: 'ink' } } as Node['style']
  const wrote: string[] = []
  for (const kind of CONTAINERS) {
    if (kind === 'instance' || kind === 'island' || kind.startsWith('table'))
      continue
    if (kind === 'list') continue
    const node = {
      id: 'k',
      kind,
      name: 'k',
      slot: {},
      props: kind === 'details' ? { summary: 'S' } : {},
      style,
    } as Node
    const r = compilePage(live([node]), 'home', { registry: reg, mode: 'live' })
    if (!r.ok) continue
    if (within(r.css).some(x => x.decl === 'background-color:var(--s-ink)'))
      wrote.push(kind)
  }
  // a list over a source, and a table with its row and cell
  const list = { ...projectsList(), style }
  const cell = { ...node('td', 'table-cell', [text('tt', 'x')]), style }
  const row = { ...node('tr', 'table-row', [cell]), style }
  const table = { ...node('tbl', 'table', [row]), style }
  for (const [nodes, n] of [
    [[list], 1],
    [[table], 3],
  ] as const) {
    const r = compilePage(live([...nodes]), 'home', {
      registry: reg,
      mode: 'live',
    })
    assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
    assert.equal(
      within(r.css).filter(x => x.decl === 'background-color:var(--s-ink)')
        .length,
      n,
      r.css,
    )
  }
  for (const kind of [
    'free',
    'box',
    'row',
    'column',
    'grid',
    'form',
    'details',
  ])
    assert.ok(wrote.includes(kind), `${kind}: ${wrote.join()}`)
})

// ---- a document that does not use it

test('a document that does not use the layer compiles as it did', () => {
  const nodes = [
    {
      id: 'card',
      kind: 'box',
      name: 'card',
      slot: {},
      style: {
        base: { padding: 8, shadow: [RING] },
        hover: { bg: 'ink' },
        dark: { shadow: [RING] },
        tablet: { padding: 4 },
        phone: { padding: 2 },
      },
      children: [
        {
          id: 'go',
          kind: 'button',
          name: 'go',
          slot: {},
          props: { label: 'Go' },
          style: {
            base: { bg: 'brand' },
            focus: { shadow: [RING] },
            darkFocus: { shadow: [RING] },
            hover: { bg: 'ink' },
          },
        },
        {
          id: 'more',
          kind: 'details',
          name: 'more',
          slot: {},
          props: { summary: 'More' },
          style: {
            base: { padding: 4 },
            open: { bg: 'ink' },
            focus: { summary: { shadow: [RING] } },
            darkHover: { bg: 'ink' },
          },
        },
        {
          id: 'form',
          kind: 'form',
          name: 'form',
          slot: {},
          children: [
            {
              id: 'mail',
              kind: 'field',
              name: 'mail',
              slot: {},
              props: { name: 'email' },
              style: {
                base: { bg: 'ink' },
                focus: { shadow: [RING] },
                disabled: { opacity: 0.5 },
              },
            },
          ],
        },
      ],
    },
  ] as Node[]
  // captured at the base of this task, before the layer existed; since Task 1.33 the two hover rules of the same body share one
  const TAIL =
    '.c0{display:flex;flex-direction:column}.c2{display:inline-flex;align-items:center;text-decoration:none}.c4{display:flex;flex-direction:column;gap:10px}.c5{display:flex;flex-direction:column;gap:4px}.c6{box-sizing:border-box;width:100%;min-width:0;max-width:100%;min-height:44px;padding:.6em .8em;border:1px solid color-mix(in srgb,var(--s-ink) 50%,var(--s-bg));border-radius:var(--s-radius,6px);background-color:var(--s-bg);color:var(--s-ink);font:inherit;font-size:max(16px,1em);letter-spacing:inherit;text-align:inherit;text-transform:inherit;text-decoration:inherit}.c1{min-width:0;padding:8px;box-shadow:0px 0px 0px 3px #3b82f680}.c2{background-color:var(--s-brand)}.c3{padding:4px}.c5{min-width:0}.c6{background-color:var(--s-ink)}.c1:where(:hover),.c2:where(:hover){background-color:var(--s-ink)}.c2:where(:focus-visible){box-shadow:0px 0px 0px 3px #3b82f680}.c3>summary:where(:focus-visible){box-shadow:0px 0px 0px 3px #3b82f680}.c6:where(:focus-visible){box-shadow:0px 0px 0px 3px #3b82f680}.c3:where([open], :popover-open){background-color:var(--s-ink)}:where(.s-site.s-scheme-dark) .c1{box-shadow:0px 0px 0px 3px #3b82f680}@media (prefers-color-scheme: dark){:where(.s-site.s-scheme-auto) .c1{box-shadow:0px 0px 0px 3px #3b82f680}}:where(.s-site.s-scheme-dark) .c3:where(:hover){background-color:var(--s-ink)}@media (prefers-color-scheme: dark){:where(.s-site.s-scheme-auto) .c3:where(:hover){background-color:var(--s-ink)}}:where(.s-site.s-scheme-dark) .c2:where(:focus-visible){box-shadow:0px 0px 0px 3px #3b82f680}@media (prefers-color-scheme: dark){:where(.s-site.s-scheme-auto) .c2:where(:focus-visible){box-shadow:0px 0px 0px 3px #3b82f680}}.c5:where(:has(:disabled)){opacity:0.5}@media (max-width: 1024px){:where(.s-site--live) .c1{padding:4px}}@media (max-width: 600px){:where(.s-site--live) .c1{padding:2px}}'
  assert.ok(cssOf(nodes).endsWith(TAIL), cssOf(nodes))
  assert.ok(!cssOf(nodes).includes('focus-within'))
})

// ---- the focus mark

test('a details keeps its ring on the summary: focusWithin cannot replace it, and a container ring is no mark of a child', () => {
  const ring = (style: unknown): Node =>
    ({
      id: 'more',
      kind: 'details',
      name: 'more',
      slot: {},
      props: { summary: 'More' },
      style,
    }) as Node
  // the outline goes, the ring is on the summary, and the item's own ring in focusWithin is no taker of it
  assert.deepEqual(
    said([
      ring({
        focus: { outline: 'none', summary: { shadow: [RING] } },
        focusWithin: { shadow: [RING], bg: 'ink' },
      }),
    ]),
    [],
  )
  // and the layer cannot carry the summary's ring away
  assert.deepEqual(
    said([
      ring({
        focus: { outline: 'none', summary: { shadow: [RING] } },
        focusWithin: { summary: { shadow: [] } },
      }),
    ]).map(x => x.slice(0, 2)),
    [['more', 'style.focusWithin.summary']],
  )
})

// ---- a surface

test('a surface takes focusWithin, validates and compiles it as a site does, and refuses a leaf and a bad key at the same paths', () => {
  const style = { focusWithin: { shadow: [RING], borderColor: 'brand' } }
  const doc = surfaceDoc(n('b', 'box', { style }))
  assert.deepEqual(found(doc), [])
  const r = compileSurface(doc, {
    registry: surfaceRegistry(),
    profile: PROFILE,
    links: { page: s => s, file: () => '' },
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  assert.ok(
    /\.\w+:where\(:focus-within\)\{border-color:var\(--s-brand\);box-shadow:0px 0px 0px 3px #3b82f680\}/.test(
      r.css,
    ),
    r.css,
  )
  const refused = (node: Node) =>
    validateSite(surfaceDoc(node), surfaceRegistry(), PROFILE).map(p => [
      p.nodeId,
      p.path,
    ])
  assert.deepEqual(
    refused(n('b', 'box', { style: { focusWithin: { padding: 4 } } })),
    [['b', 'style.focusWithin.padding']],
  )
  assert.deepEqual(
    refused(
      n('t', 'text', {
        props: { level: 'p', runs: [{ text: 'x' }] },
        style: { focusWithin: { bg: 'ink' } },
      }),
    ),
    [['t', 'style.focusWithin']],
  )
})
