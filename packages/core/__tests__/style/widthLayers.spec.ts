import '../asWritten.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compilePage, compileSurface } from '../../src/compile/index.ts'
import { compileStyles } from '../../src/compile/styles.ts'
import { validateSite } from '../../src/index.ts'
import type { Node, SiteDocument, SiteStyles, Style } from '../../src/index.ts'
import { CHAIN, STATES, WRITE_ORDER } from '../../src/document/layers.ts'
import { KINDS } from '../../src/document/kinds.ts'
import {
  nodeShownByLayout,
  styleHidden,
} from '../../src/document/visibility.ts'
import { layoutDisplays } from '../../src/layout/display.ts'
import { visualSiblings } from '../../src/measure/outline.ts'
import { PROPS, checkStyle, writes } from '../../src/style/decl.ts'
import {
  found,
  n,
  PROFILE,
  surfaceDoc,
  surfaceRegistry,
} from '../surfaceKit.ts'
import { defaultSiteStyles } from '../../src/style/index.ts'
import { LOOK, sampleRegistry, siteWith, text } from '../kit.ts'

const reg = sampleRegistry()
const MD = '@media (max-width: 767px)'
const SM = '@media (max-width: 639px)'
const live = (nodes: Node[]): SiteDocument => siteWith(nodes)
const compiled = (nodes: Node[], mode: 'live' | 'edit' = 'live') => {
  const r = compilePage(live(nodes), 'home', { registry: reg, mode })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r
}
const cssOf = (nodes: Node[], mode: 'live' | 'edit' = 'live') =>
  compiled(nodes, mode).css
/** The same, on a site that keeps CSS semantics (`centreMaxWidth`). */
const centred = (nodes: Node[]) => {
  const r = compilePage(siteWith(nodes, { centreMaxWidth: true }), 'home', {
    registry: reg,
    mode: 'live',
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r.css
}
/** The body of the media block that starts with `head`, up to its closing brace. */
const block = (css: string, head: string): string => {
  const at = css.indexOf(`${head}{`)
  if (at < 0) return ''
  let depth = 0
  for (let i = at + head.length; i < css.length; i++) {
    if (css[i] === '{') depth++
    if (css[i] === '}' && --depth === 0)
      return css.slice(at + head.length + 1, i)
  }
  throw new Error('a media block that does not close')
}
const box = (id: string, style: unknown, more: object = {}): Node =>
  ({ id, kind: 'box', name: id, slot: {}, style, ...more }) as Node
const row = (id: string, style: unknown, children: Node[] = []): Node =>
  ({ id, kind: 'row', name: id, slot: {}, style, children }) as Node
const said = (nodes: Node[]) =>
  validateSite(live(nodes), reg).map(p => [p.nodeId, p.path, p.message])
const clsOf = (html: string, id: string) =>
  new RegExp(`class="(\\w+)"[^>]*>${id}<`).exec(html)![1]!

// ---- the names and the place

test('md and sm are style layers written between tablet and phone, widest first, and no existing layer moves', () => {
  assert.deepEqual(WRITE_ORDER.slice(-5), [
    'when',
    'tablet',
    'md',
    'sm',
    'phone',
  ])
  assert.deepEqual(WRITE_ORDER.slice(0, 12), [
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
  ])
  assert.ok(STATES.includes('md') && STATES.includes('sm'))
  // the phone layout (390 px) reads every width layer, nearest first; the tablet layout (834 px) reaches neither md nor sm
  assert.deepEqual(CHAIN.phone, ['phone', 'sm', 'md', 'tablet', 'base'])
  assert.deepEqual(CHAIN.tablet, ['tablet', 'base'])
  assert.deepEqual(CHAIN.desktop, ['base'])
})

test('every kind takes md and sm, each an object, and anything else is refused at its own path', () => {
  for (const kind of Object.keys(KINDS)) {
    const r = checkStyle(kind as never, { md: {}, sm: {} })
    assert.deepEqual(r.problems, [], kind)
    assert.deepEqual(r.style, { md: {}, sm: {} })
  }
  assert.deepEqual(
    checkStyle('box', { md: { opacity: 0.5 }, sm: { opacity: 0.4 } }).style,
    { md: { opacity: 0.5 }, sm: { opacity: 0.4 } },
  )
  assert.deepEqual(checkStyle('box', { md: 3 }).problems, [
    'style.md must be an object',
  ])
  assert.deepEqual(checkStyle('box', { sm: [] }).problems, [
    'style.sm must be an object',
  ])
  assert.deepEqual(
    checkStyle('box', { sm: { padding: 'wide' } }).problems.map(p =>
      p.replace(/ it takes .*/, ''),
    ),
    ['style.sm.padding has a value that is not allowed;'],
  )
  // a layer that is not one is still no state
  assert.deepEqual(checkStyle('box', { lg: {} }).problems, [
    'style.lg is not a style state',
  ])
})

test('md and sm refuse z and clampLines at their path, with the layer to use, and the base-only keys with the usual sentence', () => {
  for (const layer of ['md', 'sm']) {
    assert.deepEqual(checkStyle('text', { [layer]: { z: 2 } }).problems, [
      `style.${layer}.z is not allowed: the ${layer} layer cannot stack a block in a band of widths; set z in style.base, style.tablet or style.phone`,
    ])
    assert.deepEqual(
      checkStyle('text', { [layer]: { clampLines: 2 } }).problems,
      [
        `style.${layer}.clampLines is not allowed: the ${layer} layer cannot clamp lines in a band of widths; set clampLines in style.base, style.tablet or style.phone`,
      ],
    )
    assert.deepEqual(
      checkStyle('box', { [layer]: { animate: 'spin' } }).problems,
      [`style.${layer}.animate applies on the base layer only`],
    )
  }
})

test('md and sm take hidden, direction, order, width, textAlign, gap, padding and maxWidth, which the shadcn blocks set below 640 and 768 px', () => {
  const style = {
    hidden: true,
    direction: 'column',
    order: 2,
    width: 'fill',
    textAlign: 'center',
    gap: 8,
    padding: 24,
    maxWidth: { n: 512, unit: 'px' },
  }
  for (const layer of ['md', 'sm'])
    assert.deepEqual(
      checkStyle('column', { [layer]: style }).problems,
      [],
      layer,
    )
})

const TEXT = { level: 'p', runs: [{ text: 'a' }] }
/** Where each key can be tried: a kind with the props it needs, and the style a key of it goes in. */
const PLACES: [string, object][] = [
  ['box', {}],
  ['tracked', {}],
  ['text', TEXT],
  ['button', { label: 'Go', icon: 'star' }],
  ['column', {}],
  ['grid', {}],
  ['image', { alt: 'a' }],
  ['menu', {}],
  ['details', { summary: 'Question' }],
  ['field', { name: 'email', label: 'Email' }],
  // a mark is drawn only on a tick control, and a switch always draws itself
  ['field', { name: 'email', label: 'Email', input: 'range' }],
  ['field', { name: 'email', label: 'Email', input: 'switch' }],
  // only a message is a textarea, which takes a resize
  ['field', { name: 'message', label: 'Message' }],
  // a legend is the question of a radio
  [
    'field',
    {
      name: 'email',
      label: 'Email',
      input: 'radio',
      options: [{ value: 'a', label: 'A' }],
    },
  ],
  // an anchor sits on a popover layer that one button opens
  ['popover', {}],
]
const placed = (kind: string, props: object, style: unknown): Node[] => {
  // a follow sits on a block inside a tracked box
  if (kind === 'tracked')
    return [
      box(
        't',
        {},
        { props: { track: true }, children: placed('box', {}, style) },
      ),
    ]
  if (kind === 'popover')
    return [
      {
        id: 'b',
        kind: 'button',
        name: 'b',
        slot: {},
        props: { label: 'Open', opens: 'w', command: 'toggle-popover' },
      } as Node,
      ...placed('box', { layer: 'popover-auto' }, style),
    ]
  const w = { id: 'w', kind, name: 'w', slot: {}, props, style } as Node
  return kind === 'field'
    ? [row('fm', {}, [w])].map(f => ({ ...f, kind: 'form' }) as Node)
    : [w]
}

test('a key table: every style key is written into the media block of md and sm where it writes anything, or refused there; the refused are z, clampLines and outline, and an anchor is written on a popover layer', () => {
  const refused = new Set<string>()
  const untested: string[] = []
  for (const key of Object.keys(PROPS)) {
    if (key === 'animate') continue
    const { example } = (PROPS as Record<string, { example: unknown }>)[key]!
    for (const layer of ['md', 'sm'] as const) {
      const style = { [layer]: { [key]: example } }
      let tested = false
      for (const [kind, props] of PLACES) {
        const r = checkStyle(
          (kind === 'tracked' || kind === 'popover' ? 'box' : kind) as never,
          style,
        )
        if (r.problems.some(p => /applies on the base layer only/.test(p))) {
          tested = true
          break
        }
        if (r.problems.length) {
          // a key the kind lacks is for the next kind; one the layer refuses is refused for every kind
          if (/does not apply to/.test(r.problems[0]!)) continue
          assert.match(
            r.problems[0]!,
            new RegExp(
              `is not allowed: the ${layer} layer cannot|does not belong in this layer`,
            ),
          )
          refused.add(key)
          tested = true
          break
        }
        const nodes = placed(kind, props, style)
        if (validateSite(live(nodes), reg).length) continue
        const css = cssOf(nodes)
        const head = layer === 'md' ? MD : SM
        // a background image names a file the page does not hold here, so it writes nothing until the site has it
        // an anchor writes its own rule after the layer's (compile/anchor.ts), not a declaration of the layer's rule
        const wrote =
          key === 'bgImage'
            ? false
            : key === 'anchor' || writes(key as never, example)
        assert.equal(
          block(css, head) !== '',
          wrote,
          `${layer}.${key} on ${kind}: ${block(css, head)}`,
        )
        tested = true
        break
      }
      if (!tested) untested.push(`${layer} ${key}`)
    }
  }
  assert.deepEqual([...refused].sort(), ['clampLines', 'outline', 'z'])
  assert.deepEqual(untested, [])
})

// ---- the compiled rules

test('a document that uses neither layer compiles as it did: the same tablet and phone blocks, and no band', () => {
  const css = cssOf([
    row(
      'row',
      {
        base: { gap: 6 },
        tablet: { gap: 8 },
        phone: { gap: 4, direction: 'column' },
      },
      [
        text('w', 'w', {
          style: {
            base: { hidden: true },
            tablet: { hidden: false },
            phone: { hidden: true, padding: 3 },
          },
        }),
        text('x', 'x', { style: { base: { rotate: 3 }, phone: { scale: 2 } } }),
      ],
    ),
  ])
  assert.ok(
    css.endsWith(
      '.c0{display:flex;flex-direction:column}.c1{display:flex}.c1{min-width:0;gap:6px}.c2{min-width:0;display:none}.c3{min-width:0;transform:rotate(3deg)}@media (max-width: 1024px){:where(.s-site--live) .c1{gap:8px}:where(.s-site--live) .c2{display:block}}@media (max-width: 600px){:where(.s-site--live) .c1{gap:4px;flex-direction:column}:where(.s-site--live) .c2{padding:3px;display:none}:where(.s-site--live) .c3{transform:rotate(3deg) scale(2)}}',
    ),
    css,
  )
  assert.ok(!css.includes('767px') && !css.includes('639px'), css)
})

test('md and sm are media blocks at 767 and 639 px, written after tablet and before phone, and a rule weighs what the others do', () => {
  const css = cssOf([
    box('b', {
      base: { padding: 48 },
      tablet: { padding: 40 },
      md: { padding: 32 },
      sm: { padding: 24 },
      phone: { padding: 16 },
    }),
  ])
  const at = (s: string) => css.indexOf(s)
  assert.ok(at('@media (max-width: 1024px)') > 0, css)
  assert.ok(at('@media (max-width: 1024px)') < at(MD), css)
  assert.ok(at(MD) < at(SM), css)
  assert.ok(at(SM) < at('@media (max-width: 600px)'), css)
  assert.equal(block(css, MD), ':where(.s-site--live) .c1{padding:32px}')
  assert.equal(block(css, SM), ':where(.s-site--live) .c1{padding:24px}')
  // a block with only one of them writes only that one
  const one = cssOf([box('b', { sm: { padding: 24 } })])
  assert.ok(!one.includes(MD), one)
  assert.ok(one.includes(SM), one)
})

test('the layers come after every state layer, dark and when, as tablet and phone do', () => {
  const css = cssOf([
    box('b', {
      base: { opacity: 1 },
      hover: { opacity: 0.9 },
      dark: { bg: 'bg' },
      md: { opacity: 0.8 },
      sm: { opacity: 0.7 },
    }),
  ])
  assert.ok(css.indexOf(':where(:hover)') < css.indexOf(MD), css)
  assert.ok(css.indexOf('s-scheme-dark') < css.indexOf(MD), css)
})

test('in the editor md and sm follow the phone view alone, since the tablet view is wider than both', () => {
  const nodes = [box('b', { md: { padding: 32 }, sm: { padding: 24 } })]
  const css = cssOf(nodes, 'edit')
  assert.ok(css.includes(':where(.s-site--phone) .c1{padding:32px}'), css)
  assert.ok(css.includes(':where(.s-site--phone) .c1{padding:24px}'), css)
  assert.ok(
    !css.includes(':where(.s-site--tablet, .s-site--phone) .c1{padding:32px}'),
    css,
  )
  // the media blocks are still written, as they are for tablet and phone
  assert.ok(css.includes(MD) && css.includes(SM), css)
})

// ---- hidden

test('hidden: a word hidden below 640 px and a chevron shown there: sm hides and restores, and phone inside it hides the word again', () => {
  const css = cssOf([
    row('r', {}, [
      text('word', 'Next', { style: { sm: { hidden: true } } }),
      text('chev', '>', {
        style: { base: { hidden: true }, sm: { hidden: false } },
      }),
    ]),
  ])
  const sm = block(css, SM)
  assert.match(
    sm,
    /\.c2\{display:none;display:none\}|\.c2\{display:none\}/,
    css,
  )
  assert.match(sm, /\.c3\{display:block/, css)
  assert.ok(!css.includes(MD), css)
  // phone is inside sm, so it hides the word again: a display of its own could not show it
  assert.match(
    block(css, '@media (max-width: 600px)'),
    /\.c2\{display:none\}/,
    css,
  )
})

test('hidden in md reaches sm and phone, and phone showing it again restates the display', () => {
  const css = cssOf([
    box('b', { md: { hidden: true }, phone: { hidden: false } }),
    box('c', {
      base: { hidden: true },
      md: { hidden: false },
      sm: { hidden: true },
    }),
  ])
  assert.match(block(css, MD), /\.c1\{display:none/, css)
  assert.match(
    block(css, '@media (max-width: 600px)'),
    /\.c1\{display:block/,
    css,
  )
  assert.match(block(css, MD), /\.c2\{display:block/, css)
  assert.match(block(css, SM), /\.c2\{display:none/, css)
  // phone inherits sm's hiding, so a rule of its own that sets a display would not beat it
  assert.match(
    block(css, '@media (max-width: 600px)'),
    /\.c2\{display:none\}/,
    css,
  )
})

test('hidden is read at the phone layout through sm and md, and not at the tablet layout', () => {
  const sm = { sm: { hidden: true } }
  const md = { md: { hidden: true } }
  assert.equal(styleHidden(sm, 'phone'), true)
  assert.equal(styleHidden(sm, 'tablet'), false)
  assert.equal(styleHidden(md, 'phone'), true)
  assert.equal(styleHidden(md, 'tablet'), false)
  // phone's own value wins over the bands above it
  assert.equal(
    styleHidden({ sm: { hidden: true }, phone: { hidden: false } }, 'phone'),
    false,
  )
  assert.equal(
    styleHidden({ base: { hidden: true }, md: { hidden: false } }, 'phone'),
    false,
  )
  assert.equal(
    styleHidden({ base: { hidden: true }, md: { hidden: false } }, 'tablet'),
    true,
  )
  const w = text('w', 'x', { style: sm })
  assert.deepEqual(nodeShownByLayout(w), [true, true, false])
  assert.deepEqual(layoutDisplays(w, false), {
    desktop: true,
    tablet: true,
    md: true,
    sm: false,
    phone: false,
  })
  // a band between a tablet and a phone that alone hides, or alone shows, is told apart from both
  const at = (style: Node['style'], hide?: Node['hide']) =>
    Object.values(layoutDisplays(text('b', 'x', { style, hide }), false))
  assert.deepEqual(at({ md: { hidden: true }, sm: { hidden: false } }), [
    true,
    true,
    false,
    true,
    true,
  ])
  assert.deepEqual(
    at({ base: { hidden: true }, md: { hidden: false }, sm: { hidden: true } }),
    [false, false, true, false, false],
  )
  // `hide.tablet` holds down to 601 px, and a band shows the block again only where a style above it hid it
  assert.deepEqual(at({ md: { hidden: false } }, { tablet: true }), [
    true,
    false,
    false,
    false,
    true,
  ])
  assert.deepEqual(
    layoutDisplays(
      text('v', 'x', {
        style: { base: { hidden: true }, sm: { hidden: false } },
      }),
      false,
    ),
    { desktop: false, tablet: false, md: false, sm: true, phone: true },
  )
})

// ---- the other readers

test('a transform one layer sets restates what the layers above it set, as phone restates base and tablet', () => {
  const css = cssOf([
    box('b', {
      base: { rotate: 3 },
      tablet: { move: { x: { n: 4, unit: 'px' }, y: { n: 0, unit: 'px' } } },
      md: { scale: 2 },
      sm: { skew: { x: 1, y: 0 } },
    }),
  ])
  assert.match(
    block(css, MD),
    /transform:[^;}]*rotate\(3deg\)[^;}]*scale\(2\)/,
    css,
  )
  assert.match(
    block(css, SM),
    /transform:[^;}]*rotate\(3deg\)[^;}]*scale\(2\)[^;}]*skew/,
    css,
  )
})

test('an order in md or sm makes a box a flex column in that band, as an order in tablet or phone does', () => {
  const css = cssOf([
    box(
      'p',
      {},
      {
        children: [
          text('a', 'a', { style: { sm: { order: 2 } } }),
          text('b', 'b', { style: { base: {} } }),
        ],
      },
    ),
  ])
  assert.match(
    block(css, SM),
    /\.c1\{display:flex;flex-direction:column\}/,
    css,
  )
  assert.match(block(css, SM), /\.c2\{order:2\}/, css)
  const md = cssOf([
    box(
      'p',
      {},
      { children: [text('a', 'a', { style: { md: { order: 1 } } })] },
    ),
  ])
  assert.match(block(md, MD), /\.c1\{display:flex;flex-direction:column\}/, md)
})

test('the layout of a column list changes with the layer that aligns it, in md and sm as in tablet and phone', () => {
  const list = (style: unknown): Node =>
    ({
      id: 'l',
      kind: 'list',
      name: 'l',
      slot: {},
      props: { marker: 'none' },
      style,
      children: [box('a', {})],
    }) as Node
  const css = cssOf([
    list({ base: { align: 'center' }, sm: { align: 'start' } }),
  ])
  assert.match(block(css, SM), /display:flex;align-items:start/, css)
  // a list that sets neither writes no band of its own
  assert.ok(!cssOf([list({ base: { align: 'center' } })]).includes(SM))
})

test('the measure reads the order of the phone layout through sm and md, and the tablet layout through neither', () => {
  const kids = [
    text('a', 'a', { style: { sm: { order: 2 } } }),
    text('b', 'b', { style: { md: { order: 1 } } }),
    text('c', 'c'),
  ]
  const parent = row('p', {}, kids)
  assert.deepEqual(
    visualSiblings(parent, 'phone').map(w => w.id),
    ['c', 'b', 'a'],
  )
  assert.deepEqual(
    visualSiblings(parent, 'tablet').map(w => w.id),
    ['a', 'b', 'c'],
  )
})

test('a code line whose width is fit in md or sm keeps its content-sized width, as in tablet and phone, and one with no width fills', () => {
  const code = (style: Style) =>
    text('c', 'x', {
      props: { level: 'code', runs: [{ text: 'x' }] },
      style,
    })
  const baseRule = (css: string) => /\.c1\{min-width:0[^}]*\}/.exec(css)![0]
  const fit = baseRule(centred([code({ phone: { width: 'fit' } })]))
  assert.equal(fit, '.c1{min-width:0;max-width:100%}')
  for (const layer of ['md', 'sm'])
    assert.equal(baseRule(centred([code({ [layer]: { width: 'fit' } })])), fit)
  assert.equal(
    baseRule(centred([code({})])),
    '.c1{min-width:0;contain:inline-size;width:100%}',
  )
})

test('a grow child of a row that is a column in md or sm sizes by its content there, as in phone', () => {
  const grow = (layer: string) =>
    block(
      centred([
        row('r', { [layer]: { direction: 'column' } }, [
          text('g', 'g', { slot: { grow: 1 } }),
        ]),
      ]),
      layer === 'md' ? MD : layer === 'sm' ? SM : '@media (max-width: 600px)',
    )
  for (const layer of ['md', 'sm', 'phone'])
    assert.match(
      grow(layer),
      /:where\(\.s-site--live\) \.c2\{flex-basis:auto\}/,
      layer,
    )
})

test('a row writes no phone fold where sm or md sets its direction, and the same one as before where only tablet does', () => {
  const PHONE = '@media (max-width: 600px)'
  const css = (style: object) =>
    compileStyles(
      {
        id: 'root',
        kind: 'box',
        name: 'P',
        slot: {},
        children: [row('r', style, [])],
      },
      {
        look: LOOK,
        mode: 'live',
        style: { fileUrl: () => undefined, fontFamily: () => 'x' },
      },
    ).css
  const turned = { direction: 'row' }
  for (const layer of ['sm', 'md'])
    assert.ok(!css({ [layer]: turned }).includes(PHONE), layer)
  for (const style of [{}, { tablet: turned }])
    assert.match(
      css(style),
      /@media \(max-width: 600px\)\{:where\(\.s-site--live\) \.c\w+\{flex-direction:column\}\}/,
    )
  // an entry is said again after the fold, under its own width
  assert.match(
    css({ atWidth: [{ min: 400, decl: turned }] }),
    /\{flex-direction:column\}@container s-q \(min-width:400px\)\{:where\(\.s-site--live\) \.c\w+\{flex-direction:row\}\}\}/,
  )
})

// ---- the focus mark

test('a ring a later md or sm layer replaces counts as the later layer of a width, and its sentence names the width', () => {
  const button = (style: unknown): Node =>
    ({
      id: 'btn',
      kind: 'button',
      name: 'btn',
      slot: {},
      props: { label: 'Go' },
      style,
    }) as Node
  const RING = { x: 0, y: 0, blur: 0, spread: 3, color: '#3b82f680' }
  const ok = said([
    button({
      focus: { outline: 'none', shadow: [RING] },
      md: { padding: 4 },
    }),
  ])
  assert.deepEqual(ok, [])
  const bad = said([
    button({
      focus: { outline: 'none', shadow: [RING] },
      sm: { shadow: [{ ...RING, spread: 0, color: '#00000000' }] },
    }),
  ])
  assert.equal(bad.length, 1)
  assert.equal(bad[0]![1], 'style.sm.shadow')
  assert.match(
    String(bad[0]![2]),
    /replaces the focus ring on a screen narrower than 640 px/,
  )
})

// ---- a surface

test('a site colour at an alpha and a mix of two compile inside the md and sm bands', () => {
  const colors: SiteStyles['colors'] = [
    { id: 'a', name: 'A', value: '#112233', darkValue: '#aabbcc' },
    { id: 'b', name: 'B', value: '#445566' },
  ]
  const nodes = [
    box('pad', {
      md: { bg: { style: 'a', alpha: 0.5 } },
      sm: { bg: { mix: [{ style: 'a' }, { style: 'b' }, 5] } },
    }),
  ]
  const doc = { ...live(nodes), styles: { ...defaultSiteStyles(LOOK), colors } }
  assert.deepEqual(validateSite(doc, reg), [])
  const r = compilePage(doc, 'home', { registry: reg, mode: 'live' })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  // the box's own class, read from the band, is a class of the page's markup
  const c = /^:where\(\.s-site--live\) \.(c\w+)\{/.exec(block(r.css, MD))![1]!
  assert.ok(r.html.includes(`class="${c}"`), r.html)
  assert.equal(
    block(r.css, MD),
    `:where(.s-site--live) .${c}{background-color:color-mix(in oklab,var(--s-c-a) 50%,transparent)}`,
  )
  assert.equal(
    block(r.css, SM),
    `:where(.s-site--live) .${c}{background-color:color-mix(in oklab,var(--s-c-a),var(--s-c-b) 5%)}`,
  )
})

test('a surface takes md and sm, and answers each at its layout: a phone surface holds both bands, a tablet surface neither', () => {
  const doc = surfaceDoc(
    n('b', 'box', {
      style: {
        base: { padding: 48 },
        md: { padding: 32 },
        sm: { padding: 24 },
      },
    }),
  )
  assert.deepEqual(found(doc), [])
  const at = (layout: 'desktop' | 'tablet' | 'phone') => {
    const r = compileSurface(doc, {
      registry: surfaceRegistry(),
      profile: { ...PROFILE, layout },
      links: { page: s => s, file: () => '' },
    })
    assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
    return r.css
  }
  assert.ok(!at('desktop').includes('padding:32px'))
  assert.ok(!at('tablet').includes('padding:32px'))
  assert.ok(at('phone').includes('padding:32px'), at('phone'))
  assert.ok(at('phone').includes('padding:24px'), at('phone'))
  assert.ok(
    at('phone').indexOf('padding:32px') < at('phone').indexOf('padding:24px'),
  )
})

void clsOf
