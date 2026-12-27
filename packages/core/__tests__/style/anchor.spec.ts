import assert from 'node:assert/strict'
import { test } from 'node:test'
import { type Look, type Node } from '../../src/document/index.ts'
import { KINDS } from '../../src/document/kinds.ts'
import { compilePage, compileSurface } from '../../src/compile/index.ts'
import { compileStyles } from '../../src/compile/styles.ts'
import { checkStyle, hint, PROPS } from '../../src/style/decl.ts'
import { DECL_SCHEMAS } from '../../src/style/index.ts'
import { validateSite } from '../../src/validate/index.ts'
import {
  found,
  n,
  PROFILE,
  surfaceDoc,
  surfaceRegistry,
} from '../surfaceKit.ts'
import { node, sampleRegistry } from '../kit.ts'
import {
  comp,
  fs,
  put,
  reg,
  txt,
  using,
  withComps,
} from '../validate/helpers.ts'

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
const sheet = (mode: 'live' | 'edit', ...children: Node[]) =>
  compileStyles(
    { id: 'root', kind: 'free', name: 'P', slot: {}, children } as Node,
    {
      look,
      mode,
      style: { fileUrl: () => undefined, fontFamily: () => 'x' },
    },
  )
const rules = (...children: Node[]) => sheet('live', ...children).rules

/** What a popover layer is, and the button that opens it. */
const opener = (id = 'b1', opens = 'p1', command = 'toggle-popover'): Node =>
  n(id, 'button', { props: { label: 'Open', opens, command } })
const layer = (style: object = {}, props: object = {}, id = 'p1'): Node =>
  n(id, 'box', {
    props: { layer: 'popover-auto', ...props },
    style,
    children: [
      n(`${id}t`, 'text', { props: { level: 'p', runs: [{ text: 'a' }] } }),
    ],
  })
const SUPPORT =
  '(position-area:block-end) and (position-try-fallbacks:flip-block) and (anchor-name:--a) and (position-anchor:--a)'
const FLIPS =
  'position-try-fallbacks:flip-block,flip-inline,flip-block flip-inline'
/** The rule of one anchor layer: `props` is what follows the margin reset. */
const rule = (margin: string, area: string, more = '') =>
  `.c2{position-anchor:var(--s-a);margin:0${margin};position-area:${area};${FLIPS}${more}}`
/** The rule of an anchor whose layer keeps its content's width, and the last position it is given: under the button, or over it for `top`. */
const wide = (margin: string, area: string, gap = 0, more = '') => {
  const top = area.startsWith('block-start')
  const face = top ? 'margin-block-end' : 'margin-block-start'
  const last = `--s-${top ? 't' : 'b'}${gap || ''}`
  return (
    `.c2{position-anchor:var(--s-a);margin:0${margin};position-area:${area}${more};width:max-content;max-width:${gap ? `calc(100vw - ${gap}px)` : '100vw'};${FLIPS},${last},${last} flip-block}` +
    `@position-try ${last}{position-area:${top ? 'block-start' : 'block-end'};margin:0${gap ? `;${face}:${gap}px` : ''};width:fit-content}`
  )
}
const anchored = (a: object, extra: object = {}) =>
  rules(opener(), layer({ base: { anchor: a, ...extra } }))

// --- the decl

test('anchor takes a side, and an align, a gap and a width, and nothing else', () => {
  const check = (v: unknown) =>
    checkStyle('box', { base: { anchor: v } }).problems
  for (const ok of [
    { side: 'bottom' },
    { side: 'top', align: 'start' },
    { side: 'start', align: 'center', gap: 0 },
    { side: 'end', align: 'end', gap: 64 },
    { side: 'bottom', width: 'button' },
    { side: 'bottom', width: 'min-button', gap: 8, align: 'start' },
  ])
    assert.deepEqual(check(ok), [], JSON.stringify(ok))
  for (const bad of [
    false,
    'bottom',
    5,
    null,
    [],
    {},
    { align: 'start' },
    { side: 'left' },
    { side: 'Bottom' },
    { side: 'bottom', align: 'middle' },
    { side: 'bottom', gap: -1 },
    { side: 'bottom', gap: 65 },
    { side: 'bottom', gap: 1.5 },
    { side: 'bottom', gap: '8' },
    { side: 'bottom', width: 'fill' },
    { side: 'bottom', flip: false },
  ])
    assert.match(
      check(bad).join('|'),
      /^style\.base\.anchor(\.\w+)? (needs "side"|has a value that is not allowed|has a key it does not take: "flip"); it takes /,
      JSON.stringify(bad),
    )
  assert.equal(
    hint('anchor'),
    '{"side":"bottom" | "top" | "start" | "end","align"?:"start" | "center" | "end","gap"?:0 to 64 whole px,"width"?:"button" | "min-button"}, for example {"side":"bottom","align":"start","gap":4}',
  )
  // the decl writes nothing in the block's own rule: the layer's rules come from compile/styles.ts
  assert.equal(PROPS.anchor.css(), '')
  // the checked value is the one written: only the keys given
  assert.deepEqual(
    checkStyle('box', { base: { anchor: { side: 'end', gap: 8 } } }).style,
    { base: { anchor: { side: 'end', gap: 8 } } },
  )
})

test('anchor is a decl of base and the four width layers on the four kinds a layer can be; every other layer, a when, an atWidth and a has refuse it with one sentence', () => {
  const a = { side: 'bottom' }
  for (const l of ['base', 'tablet', 'md', 'sm', 'phone'])
    assert.deepEqual(checkStyle('box', { [l]: { anchor: a } }).problems, [], l)
  const SAY = (at: string) =>
    `${at}.anchor applies in the base, tablet, md, sm and phone layers only: move it to one of them`
  for (const l of ['hover', 'open', 'dark', 'darkHover', 'focusWithin'])
    assert.deepEqual(
      checkStyle('box', { [l]: { anchor: a } }).problems,
      [SAY(`style.${l}`)],
      l,
    )
  assert.deepEqual(
    checkStyle('box', {
      when: [{ state: 'e', is: 'on', decl: { anchor: a } }],
    }).problems,
    [SAY('style.when[0].decl')],
  )
  assert.deepEqual(
    checkStyle('box', {
      atWidth: [{ min: 300, decl: { anchor: a } }],
    }).problems,
    [SAY('style.atWidth[0].decl')],
  )
  assert.deepEqual(
    checkStyle('box', {
      has: [{ child: 'text', decl: { anchor: a } }],
    }).problems,
    [SAY('style.has[0].decl')],
  )
  for (const k of ['free', 'box', 'row', 'column'] as const)
    assert.ok(KINDS[k].styles.includes('anchor'), k)
  for (const k of ['text', 'grid', 'button', 'details', 'image'] as const)
    assert.deepEqual(
      checkStyle(k, { base: { anchor: a } }).problems,
      [`style.base.anchor does not apply to ${k}`],
      k,
    )
})

test('the decl schema holds anchor: a side, which is required, and the three optional keys', () => {
  const s = DECL_SCHEMAS.anchor as {
    properties: Record<string, unknown>
    required: string[]
    additionalProperties: boolean
  }
  assert.deepEqual(s.required, ['side'])
  assert.equal(s.additionalProperties, false)
  assert.deepEqual(Object.keys(s.properties), ['side', 'align', 'gap', 'width'])
  assert.deepEqual(s.properties.side, {
    enum: ['bottom', 'top', 'start', 'end'],
  })
  assert.deepEqual(s.properties.width, { enum: ['button', 'min-button'] })
})

// --- what the page writes

/** The position-area of each side and align, as the design writes them: logical keywords, so a right-to-left page swaps start and end. */
const AREAS = {
  bottom: {
    start: 'block-end span-inline-end',
    center: 'block-end',
    end: 'block-end span-inline-start',
  },
  top: {
    start: 'block-start span-inline-end',
    center: 'block-start',
    end: 'block-start span-inline-start',
  },
  end: {
    start: 'inline-end span-block-end',
    center: 'inline-end',
    end: 'inline-end span-block-start',
  },
  start: {
    start: 'inline-start span-block-end',
    center: 'inline-start',
    end: 'inline-start span-block-start',
  },
} as const
/** The margin that faces the button: on the side of the layer the button is on. */
const FACING = {
  bottom: 'margin-block-start',
  top: 'margin-block-end',
  end: 'margin-inline-start',
  start: 'margin-inline-end',
} as const

test('every side and align writes its position-area, its flips and its gap on the margin that faces the button, under one @supports', () => {
  for (const side of ['bottom', 'top', 'start', 'end'] as const)
    for (const align of ['start', 'center', 'end'] as const)
      for (const gap of [0, 8]) {
        const r = anchored({ side, align, gap })
        const m = gap ? `;${FACING[side]}:${gap}px` : ''
        assert.ok(
          r.includes(
            // above and below, centred, the room is the window's width: nothing to keep
            `@supports ${SUPPORT}{${align === 'center' && (side === 'bottom' || side === 'top') ? rule(m, AREAS[side][align]) : wide(m, AREAS[side][align], gap)}}`,
          ),
          `${side} ${align} ${gap}: ${r}`,
        )
      }
  // an align left out is centre, a gap left out is 0
  assert.ok(
    anchored({ side: 'bottom' }).includes(
      `@supports ${SUPPORT}{${rule('', 'block-end')}}`,
    ),
  )
})

test("the whole sheet of one anchored layer, written in its place after the layer's own rule", () => {
  assert.equal(
    rules(
      opener(),
      layer({ base: { anchor: { side: 'bottom', align: 'start', gap: 4 } } }),
    ),
    '.c0{display:grid;grid-auto-rows:minmax(24px,auto);position:relative;isolation:isolate}.c1{display:inline-flex;align-items:center;text-decoration:none}.c0{grid-template-columns:repeat(24,minmax(0,1fr))}' +
      `@supports ${SUPPORT}{${wide(';margin-block-start:4px', 'block-end span-inline-end', 4)}}`,
  )
})

test('width button makes the layer as wide as its button and min-button at least as wide, each where the browser can read the size', () => {
  const W = `@supports ${SUPPORT} and (width:anchor-size(width))`
  assert.ok(
    anchored({ side: 'bottom', width: 'button' }).includes(
      `${W}{${rule('', 'block-end', ';width:anchor-size(width)')}}`,
    ),
  )
  assert.ok(
    anchored({ side: 'bottom', width: 'min-button' }).includes(
      `${W}{${rule('', 'block-end', ';min-width:anchor-size(width)')}}`,
    ),
  )
})

test('a tablet and a phone layer state the decl whole: a media block that writes every margin again, so a gap never stays on the wrong side', () => {
  const r = rules(
    opener(),
    layer({
      base: { anchor: { side: 'end', align: 'start', gap: 8 } },
      phone: { anchor: { side: 'bottom', align: 'start' } },
      tablet: { anchor: { side: 'start', gap: 2 } },
    }),
  )
  const base = `@supports ${SUPPORT}{${wide(';margin-inline-start:8px', 'inline-end span-block-end', 8)}}`
  const tablet = `@media (max-width: 1024px){@supports ${SUPPORT}{${wide(';margin-inline-end:2px', 'inline-start', 2)}}}`
  const phone = `@media (max-width: 600px){@supports ${SUPPORT}{${wide('', 'block-end span-inline-end')}}}`
  assert.ok(r.includes(base), r)
  assert.ok(r.includes(tablet), r)
  assert.ok(r.includes(phone), r)
  // base, then the width layers widest first, so the narrower wins
  assert.ok(r.indexOf(base) < r.indexOf(tablet), r)
  assert.ok(r.indexOf(tablet) < r.indexOf(phone), r)
})

test('a layer anchored on the phone only is centred wider', () => {
  const r = rules(opener(), layer({ phone: { anchor: { side: 'bottom' } } }))
  assert.ok(
    r.includes(
      `@media (max-width: 600px){@supports ${SUPPORT}{${rule('', 'block-end')}}}`,
    ),
    r,
  )
  assert.ok(!r.includes(`.c2{margin:0;margin-`), r)
})

test('a width layer that leaves the width out resets what a wider layer set, and does not touch a width the layer sets itself', () => {
  const r = rules(
    opener(),
    layer({
      base: { anchor: { side: 'end', width: 'button' } },
      phone: { anchor: { side: 'bottom' } },
    }),
  )
  assert.ok(
    r.includes(
      `@media (max-width: 600px){@supports ${SUPPORT}{${wide('', 'block-end')}}}`,
    ),
    r,
  )
  // with every anchor above or below and centred, the plain reset
  const plain = rules(
    opener(),
    layer({
      base: { anchor: { side: 'top', width: 'button' } },
      phone: { anchor: { side: 'bottom' } },
    }),
  )
  assert.ok(
    plain.includes(
      `@media (max-width: 600px){@supports ${SUPPORT}{${rule('', 'block-end', ';width:auto')}}}`,
    ),
    plain,
  )
  const min = rules(
    opener(),
    layer({
      base: { anchor: { side: 'end', width: 'min-button' } },
      tablet: { anchor: { side: 'end', width: 'button' } },
    }),
  )
  assert.ok(
    min.includes(
      `@media (max-width: 1024px){@supports ${SUPPORT} and (width:anchor-size(width)){.c2{position-anchor:var(--s-a);margin:0;position-area:inline-end;min-width:auto;width:anchor-size(width);max-width:none;${FLIPS}}}}`,
    ),
    min,
  )
})

test("a layer as wide as its content keeps that width; one whose width comes from its style, its button, a ratio, a container or a state's layer is written as it would be without", () => {
  const px = (n: number) => ({ n, unit: 'px' })
  const A = { side: 'end' }
  const KEEPS = 'width:max-content'
  for (const base of [{}, { width: 'fit' }, { minWidth: px(90) }])
    assert.ok(
      rules(opener(), layer({ base: { anchor: A, ...base } })).includes(KEEPS),
      JSON.stringify(base),
    )
  for (const style of [
    { base: { anchor: A, width: px(200) } },
    { base: { anchor: A, width: 'fill' } },
    { base: { anchor: { side: 'end', width: 'button' } } },
    { base: { anchor: A, aspect: 1.5, height: px(90) } },
    { base: { anchor: A, queryWidth: true } },
    { base: { anchor: A }, open: { width: px(200) } },
  ]) {
    const r = rules(opener(), layer(style))
    assert.ok(
      !r.includes(KEEPS) && !r.includes('@position-try'),
      JSON.stringify(style),
    )
    assert.ok(
      r.includes(`position-area:inline-end;${FLIPS}`),
      `${JSON.stringify(style)} ${r}`,
    )
  }
  // a width in a width layer stands there, and `fit` brings the content's back, though neither layer holds an anchor
  const at = (style: object) => {
    const r = rules(opener(), layer(style))
    return r.slice(r.indexOf('@media (max-width: 600px)')).replace('{;', '{')
  }
  assert.equal(
    at({ base: { anchor: A }, phone: { width: px(200) } }),
    `@media (max-width: 600px){:where(.s-site--live) .c2{width:200px}@supports ${SUPPORT}{.c2{max-width:none;${FLIPS}}}}`,
  )
  assert.equal(
    at({ base: { anchor: A, width: px(200) }, phone: { width: 'fit' } }),
    `@media (max-width: 600px){:where(.s-site--live) .c2{width:fit-content}@supports ${SUPPORT}{.c2{width:max-content;max-width:100vw;${FLIPS},--s-b,--s-b flip-block}@position-try --s-b{position-area:block-end;margin:0;width:fit-content}}}`,
  )
})

test('every maximum is held to the window less the gap, in the layer that sets it, and one a state sets is not written over', () => {
  const A = { side: 'end', gap: 4 }
  const px = (n: number) => ({ n, unit: 'px' })
  /** The `max-width` each anchor rule of the sheet writes, the base's first. */
  const most = (style: object) =>
    rules(opener(), layer(style))
      .split('@supports ')
      .slice(1)
      .map(x => /[;{]max-width:([^;]*);position-try/.exec(x)?.[1])
  const ROOM = 'calc(100vw - 4px)'
  for (const [maxWidth, css] of [
    [undefined, ROOM],
    ['none', ROOM],
    [px(300), `min(300px,${ROOM})`],
    [{ n: 50, unit: 'vw' }, `min(50vw,${ROOM})`],
    ['fill', `min(100%,${ROOM})`],
    [{ fillLess: 20 }, `min(calc(100% - 20px),${ROOM})`],
    ['fit', undefined],
  ])
    assert.deepEqual(
      most({ base: { anchor: A, ...(maxWidth ? { maxWidth } : {}) } }),
      [css],
      JSON.stringify(maxWidth),
    )
  // the one in force in each layer, also where the layer holds no anchor, and its own again beside a width
  assert.deepEqual(
    most({
      base: { anchor: A, maxWidth: px(300) },
      tablet: { maxWidth: 'none' },
      md: { maxWidth: px(200) },
      sm: { anchor: { side: 'end' } },
      phone: { width: px(100) },
    }),
    [
      `min(300px,${ROOM})`,
      ROOM,
      `min(200px,${ROOM})`,
      'min(200px,100vw)',
      '200px',
    ],
  )
  for (const more of [
    { dark: { maxWidth: px(200) } },
    { open: { maxWidth: px(200) } },
  ])
    assert.deepEqual(
      most({ base: { anchor: A }, phone: { anchor: A }, ...more }),
      [ROOM, undefined],
      JSON.stringify(more),
    )
})

test("each width layer's anchor is written right after that layer's own rule, so a narrower anchor width beats a wider layer's own width and a wider anchor loses to a narrower layer's own", () => {
  const px = { n: 300, unit: 'px' }
  const A = { side: 'bottom', width: 'button' }
  const sup = `@supports ${SUPPORT} and (width:anchor-size(width))`
  for (const [own, media] of [
    ['tablet', '@media (max-width: 1024px)'],
    ['md', '@media (max-width: 767px)'],
    ['sm', '@media (max-width: 639px)'],
  ] as const) {
    const r = rules(
      opener(),
      layer({ [own]: { width: px }, phone: { anchor: A } }),
    )
    const phone = r.indexOf(`@media (max-width: 600px){${sup}`)
    assert.ok(phone > 0, r)
    assert.ok(r.indexOf(`${media}{`) > 0 && r.indexOf(`${media}{`) < phone, r)
    assert.ok(r.lastIndexOf('width:300px', phone) > 0, r)
  }
  // a wider anchor is before a narrower layer's own width
  const r = rules(
    opener(),
    layer({ tablet: { anchor: A }, phone: { width: px } }),
  )
  const anchor = r.indexOf(`@media (max-width: 1024px){${sup}`)
  assert.ok(anchor > 0, r)
  assert.ok(r.indexOf('width:300px', anchor) > anchor, r)
})

test('a width reset of a narrower anchor is not written after a width the layer sets itself, in its own layer or a wider one', () => {
  const px = { n: 300, unit: 'px' }
  const F = { side: 'bottom', width: 'button' }
  const S = { side: 'bottom' }
  const reset = (r: string) => r.includes('width:auto')
  // own phone width with a phone anchor that leaves the width out
  const a = rules(
    opener(),
    layer({ base: { anchor: F }, phone: { anchor: S, width: px } }),
  )
  assert.ok(!reset(a), a)
  // an own width of each wider layer, then the phone anchor
  for (const own of ['tablet', 'md', 'sm'] as const) {
    const b = rules(
      opener(),
      layer({
        base: { anchor: F },
        [own]: { width: px },
        phone: { anchor: S },
      }),
    )
    assert.ok(!reset(b), `${own}: ${b}`)
  }
  // the tablet anchor with its own tablet width
  const c = rules(
    opener(),
    layer({ base: { anchor: F }, tablet: { anchor: S, width: px } }),
  )
  assert.ok(!reset(c), c)
  // min-width: only the width that is set is left alone
  const d = rules(
    opener(),
    layer({
      base: { anchor: { side: 'bottom', width: 'min-button' } },
      phone: { anchor: S, minWidth: px },
    }),
  )
  assert.ok(!d.includes('min-width:auto'), d)
  const e = rules(
    opener(),
    layer({
      base: { anchor: { side: 'bottom', width: 'min-button' } },
      phone: { anchor: S, width: px },
    }),
  )
  assert.ok(
    e.includes('min-width:auto') && !reset(e.replace('min-width:auto', '')),
    e,
  )
})

/** The name each opener has and the name each layer is placed against, in page order. */
const names = (nodes: Node[], mode: 'live' | 'edit' = 'live') => {
  const r = compilePage(
    put(...nodes.map(w => ({ ...w, slot: fs() }) as never)),
    'home',
    { registry: sampleRegistry(), mode },
  )
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  const all = (re: RegExp) => [...r.html.matchAll(re)].map(m => m[1])
  return {
    css: r.css,
    openers: all(/<button[^>]* style="anchor-name:([^"]*)"/g),
    layers: all(/<div[^>]* style="--s-a:([^"]*)"/g),
  }
}

test('the opener and the layer hold the name of the layer on themselves, so layers of one look share a class and its rules', () => {
  const A = { base: { anchor: { side: 'bottom' } } }
  const rows = (count: number) =>
    names(
      Array.from({ length: count }, (_, i) => [
        opener(`b${i}`, `p${i}`),
        layer(A, {}, `p${i}`),
      ]).flat(),
    )
  const [one, many] = [rows(1), rows(10)]
  assert.deepEqual(one.openers, ['--s-a-p0'])
  assert.deepEqual(one.layers, ['--s-a-p0'])
  assert.deepEqual(
    many.openers,
    Array.from({ length: 10 }, (_, i) => `--s-a-p${i}`),
  )
  assert.deepEqual(many.layers, many.openers)
  const placed = (css: string) => css.split('position-anchor:var(').length - 1
  assert.equal(placed(one.css), 1)
  assert.equal(placed(many.css), 1)
  // an anchor of a width layer alone is named too, and the editor, which draws a layer in place, names none
  const phone = [opener(), layer({ phone: { anchor: { side: 'bottom' } } })]
  assert.deepEqual(names(phone).layers, ['--s-a-p1'])
  assert.deepEqual(names(phone).openers, ['--s-a-p1'])
  assert.deepEqual(names(phone, 'edit').openers, [])
  // a button that only hides the layer is no anchor
  assert.deepEqual(
    names([opener(), opener('b2', 'p1', 'hide-popover'), layer(A)]).openers,
    ['--s-a-p1'],
  )
})

test('a component used twice names each layer by its own unrolled id, with no dot in the name', () => {
  const doc = withComps(
    [using({ id: 'u1' }), using({ id: 'u2' })],
    comp(
      'card',
      n('r', 'box', {
        children: [
          opener('b', 'p'),
          layer({ base: { anchor: { side: 'bottom' } } }, {}, 'p'),
        ],
      }),
      { props: [] },
    ),
  )
  const r = compilePage(doc, 'home', {
    registry: sampleRegistry(),
    mode: 'live',
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  const got = [...r.html.matchAll(/ style="anchor-name:([^"]*)"/g)].map(
    m => m[1]!,
  )
  assert.equal(new Set(got).size, 2)
  for (const x of got) {
    assert.match(x, /^--s-a-[\w-]+$/)
    assert.ok(r.html.includes(`--s-a:${x}"`), x)
  }
})

test('a document with no anchor writes nothing of it, and the editor writes none either', () => {
  const plain = rules(opener(), layer({ base: { gap: 4 } }))
  for (const w of [
    'anchor',
    'position-area',
    'position-try',
    '@supports (position',
  ])
    assert.ok(!plain.includes(w), `${w}: ${plain}`)
  const edit = sheet(
    'edit',
    opener(),
    layer({ base: { anchor: { side: 'bottom', gap: 4 } } }),
  )
  for (const w of ['anchor', 'position-area', 'position-try'])
    assert.ok(!edit.rules.includes(w), `${w}: ${edit.rules}`)
  // and in live the same document does write it
  assert.ok(anchored({ side: 'bottom' }).includes('position-area'))
})

test('a layer with an anchor and a transition opening writes both, each as it does alone', () => {
  const style = {
    opacity: 0,
    transition: { what: 'opacity', ms: 200, ease: 'smooth', opening: true },
  }
  const open = { opacity: 1 }
  const both = rules(
    opener(),
    layer({
      base: { ...style, anchor: { side: 'bottom', gap: 4 } },
      open,
    }),
  )
  const alone = rules(opener(), layer({ base: style, open }))
  // the anchor's part sits right after the layer's own rules and the hold of its transition, and takes nothing from them
  const part = `@supports ${SUPPORT}{${rule(';margin-block-start:4px', 'block-end')}}`
  assert.ok(both.includes(part), both)
  assert.equal(both.replace(part, ''), alone)
  // the starting rule restates the keys the open look sets, and the anchor is none of them
  assert.ok(!/@starting-style[^}]*position/.test(both), both)
})

// --- validation

const at = (kind: string, props: object, style: unknown, ...more: unknown[]) =>
  validateSite(
    put(
      {
        id: 'x',
        kind,
        name: 'x',
        slot: fs(),
        props,
        style,
        children: kind === 'free' ? [] : [],
      },
      ...more,
    ),
    reg,
  ).map(p => [p.nodeId, p.path, p.message])

const ONLY =
  'Its anchor places a popover against the button that opens it, so it applies to a popover layer only: remove it, or make the block a popover.'
const NONE =
  'Its anchor places the layer against its button, but no drawn button opens this layer: give one button opens set to it and the command toggle-popover or show-popover, or remove anchor.'
const AT_LOAD =
  'Its anchor places the layer against its button, but open shows the layer when the page loads, with no button to place it against: remove open, or remove anchor.'
const MANY =
  'Its anchor needs one button to open against, and more than one button opens this layer with toggle-popover or show-popover: keep one of them, or remove anchor.'
const fight = (key: string) =>
  `Its anchor places the layer against its button, and its ${key} places it too: remove one of them.`
const MARGIN =
  "Its anchor writes the layer's margins to leave its gap, so its margin would be overridden: remove the margin, or set the gap in the anchor."
const A = { base: { anchor: { side: 'bottom', gap: 4 } } }
/** Another popover layer, for a button that opens it and no other. */
const other = {
  ...n('other', 'box', {
    props: { layer: 'popover-auto' },
    children: [
      n('ot', 'text', { props: { level: 'p', runs: [{ text: 'a' }] } }),
    ],
  }),
  slot: fs(),
}
const btn = (
  extra: object = {},
  id = 'b',
  opens = 'x',
  command = 'toggle-popover',
) => ({
  ...n(id, 'button', { props: { label: 'Open', opens, command } }),
  slot: fs(),
  ...extra,
})

test('an anchor on a popover layer with one button that opens it is accepted, in a popover-auto and a popover-manual, and by a show-popover or a click trigger', () => {
  for (const layer of ['popover-auto', 'popover-manual'])
    for (const kind of ['free', 'box', 'row', 'column'])
      assert.deepEqual(at(kind, { layer }, A, btn()), [], `${kind} ${layer}`)
  assert.deepEqual(
    at('box', { layer: 'popover-auto' }, A, btn({}, 'b', 'x', 'show-popover')),
    [],
  )
  // a click trigger that opens a popover is the same command
  assert.deepEqual(
    at('box', { layer: 'popover-auto' }, A, {
      ...n('b', 'button', {
        props: { label: 'Open' },
        on: [{ on: 'click', do: { open: 'x' } }],
      }),
      slot: fs(),
    }),
    [],
  )
  // all three layers
  assert.deepEqual(
    at(
      'box',
      { layer: 'popover-auto' },
      {
        base: { anchor: { side: 'end', align: 'start' } },
        tablet: { anchor: { side: 'end', align: 'start' } },
        phone: { anchor: { side: 'bottom' } },
      },
      btn(),
    ),
    [],
  )
})

test('an anchor on a block that is no popover layer is refused at the layer that sets it: no layer, a dialog, a plain block', () => {
  for (const props of [{}, { layer: 'dialog' }])
    assert.deepEqual(
      at('box', props, A, btn()).filter(x => x[1] === 'style.base.anchor'),
      [['x', 'style.base.anchor', ONLY]],
      JSON.stringify(props),
    )
  assert.deepEqual(
    at('box', {}, { phone: { anchor: { side: 'bottom' } } }).map(x => x[1]),
    ['style.phone.anchor'],
  )
  for (const kind of ['free', 'row', 'column'])
    assert.deepEqual(at(kind, {}, A), [['x', 'style.base.anchor', ONLY]])
  // a dialog keeps its backdrop, and a popover is still refused one
  assert.deepEqual(
    at(
      'box',
      { layer: 'popover-auto' },
      { base: { backdrop: 'none' } },
      btn(),
    ).map(x => x[1]),
    ['style.base.backdrop'],
  )
})

test('a part of a component is judged where it is used: the master or an override that gives a plain part an anchor is refused at the instance', () => {
  const verdict = (master: Node, instance: object = {}) =>
    validateSite(withComps([using(instance)], comp('card', master)), reg)
      .filter(p => /anchor/.test(`${p.path}`))
      .map(p => [p.nodeId, p.path, p.message])
  const root = (...kids: Node[]) =>
    node('root', 'box', [txt('title'), txt('badge'), ...kids])
  const plain = { ...node('pln', 'box', [txt('x1')]), style: A } as Node
  assert.deepEqual(verdict(root(plain)), [
    ['i1', 'parts.pln.style.base.anchor', ONLY],
  ])
  assert.deepEqual(
    verdict(root({ ...plain, style: undefined } as Node), {
      overrides: { pln: { style: A } },
    }),
    [['i1', 'parts.pln.style.base.anchor', ONLY]],
  )
  // an override that makes the part a popover, with its own button, stands
  const pop = {
    ...node('pop', 'box', [txt('x2')]),
    props: { layer: 'popover-auto' },
  } as Node
  const go = {
    ...node('go', 'button'),
    props: { label: 'Go', opens: 'pop', command: 'toggle-popover' },
  } as Node
  assert.deepEqual(
    verdict(root(go, pop), { overrides: { pop: { style: A } } }),
    [],
  )
})

test('a layer that no button opens, or that open shows at load, is refused at style.base.anchor, each with its own sentence', () => {
  assert.deepEqual(at('box', { layer: 'popover-auto' }, A), [
    ['x', 'style.base.anchor', NONE],
  ])
  // a button that only hides it, that opens another layer, that opens it as a dialog would, or that is hidden on every layout
  for (const b of [
    btn({}, 'b', 'x', 'hide-popover'),
    btn({}, 'b', 'other', 'toggle-popover'),
    btn({ hide: { desktop: true, tablet: true, phone: true } }),
  ])
    assert.deepEqual(
      at('box', { layer: 'popover-auto' }, A, b, other),
      [['x', 'style.base.anchor', NONE]],
      JSON.stringify(b),
    )
  assert.deepEqual(
    at('box', { layer: 'popover-manual', open: true }, A, btn()),
    [['x', 'style.base.anchor', AT_LOAD]],
  )
  // open with no button at all meets the older rule of an open layer first, which needs one to close it
  assert.deepEqual(at('box', { layer: 'popover-manual', open: true }, A), [
    ['x', 'props.open', 'An open bar needs a close button.'],
  ])
  // the path is the first layer that sets the anchor
  assert.deepEqual(
    at(
      'box',
      { layer: 'popover-auto' },
      { phone: { anchor: { side: 'bottom' } } },
    ),
    [['x', 'style.phone.anchor', NONE]],
  )
})

test('a layer of the header or the footer is opened from the header and the footer: a button there is its opener, and with none it is refused', () => {
  const pop = n('hx', 'box', {
    props: { layer: 'popover-auto' },
    style: A,
    children: [
      n('ht', 'text', { props: { level: 'p', runs: [{ text: 'a' }] } }),
    ],
  })
  const go = n('hb', 'button', {
    props: { label: 'Open', opens: 'hx', command: 'toggle-popover' },
  })
  for (const which of ['header', 'footer'] as const) {
    const bar = (...kids: Node[]) =>
      ({
        ...put(),
        [which]: n(which === 'header' ? 'hd' : 'ft', 'row', { children: kids }),
      }) as never
    const verdict = (...kids: Node[]) =>
      validateSite(bar(...kids), reg).map(p => [p.nodeId, p.path, p.message])
    assert.deepEqual(verdict(go, pop), [], which)
    assert.deepEqual(verdict(pop), [['hx', 'style.base.anchor', NONE]], which)
    assert.deepEqual(
      verdict(go, { ...go, id: 'hb2' }, pop),
      [['hx', 'style.base.anchor', MANY]],
      which,
    )
  }
})

test('a header or footer layer is opened from the pages too: it is refused only when no page has a button for it, or a page has two', () => {
  const pop = n('hx', 'box', {
    props: { layer: 'popover-auto' },
    style: A,
    children: [
      n('ht', 'text', { props: { level: 'p', runs: [{ text: 'a' }] } }),
    ],
  })
  const go = (id: string) =>
    ({
      ...n(id, 'button', {
        props: { label: 'Open', opens: 'hx', command: 'toggle-popover' },
      }),
      slot: fs(),
    }) as Node
  const page = (id: string, ...kids: Node[]) => ({
    ...put(...kids).pages[0]!,
    id,
    slug: `/${id}`,
    root: n('r' + id, 'free', { children: kids }),
  })
  for (const which of ['header', 'footer'] as const) {
    const doc = (...pages: ReturnType<typeof page>[]) =>
      ({
        ...put(),
        pages,
        [which]: n('bar', 'row', { children: [pop] }),
      }) as never
    const v = (...pages: ReturnType<typeof page>[]) =>
      validateSite(doc(...pages), reg).map(p => [p.nodeId, p.path, p.message])
    assert.deepEqual(v(page('a', go('g1'))), [], which)
    assert.deepEqual(v(page('a', go('g1')), page('b')), [], which)
    assert.deepEqual(v(page('a'), page('b')), [
      ['hx', 'style.base.anchor', NONE],
    ])
    assert.deepEqual(
      v(page('a', go('g1'), go('g2'))),
      [['hx', 'style.base.anchor', MANY]],
      which,
    )
  }
})

test('the anchors of a header are checked in bounded time, however many pages the site has', () => {
  const doc = (layers: number, pages: number, style?: object) =>
    ({
      ...put(),
      pages: Array.from({ length: pages }, (_, i) => ({
        ...put().pages[0]!,
        id: `p${i}`,
        slug: `/p${i}`,
        root: n(`r${i}`, 'free', { children: [] }),
      })),
      header: n('bar', 'row', {
        children: Array.from({ length: layers }, (_, i) => [
          n(`b${i}`, 'button', {
            props: { label: 'O', opens: `l${i}`, command: 'toggle-popover' },
          }),
          n(`l${i}`, 'box', {
            props: { layer: 'popover-auto' },
            ...(style && { style }),
            children: [],
          }),
        ]).flat(),
      }),
    }) as never
  const took = (style?: object) => {
    const d = doc(400, 250, style)
    let ms = Infinity
    for (let i = 0; i < 3; i++) {
      const t0 = performance.now()
      const ps = validateSite(d, reg)
      ms = Math.min(ms, performance.now() - t0)
      assert.deepEqual(ps, [])
    }
    return ms
  }
  // The same site with no anchor, timed in the same run: reading the header again for each layer and page took more than 100 times as long.
  const plain = took()
  const anchored = took(A)
  assert.ok(
    anchored < plain * 20,
    `with anchors ${Math.round(anchored)} ms, without ${Math.round(plain)} ms`,
  )
})

test('a document changed between two validations is counted afresh', () => {
  const doc = put(
    {
      ...n('x', 'box', {
        props: { layer: 'popover-auto' },
        style: A,
        children: [],
      }),
      slot: fs(),
    },
    btn(),
  )
  assert.deepEqual(validateSite(doc, reg), [])
  doc.pages[0]!.root.children!.push(btn({}, 'b2') as never)
  assert.deepEqual(
    validateSite(doc, reg).map(p => p.message),
    [MANY],
  )
})

test('two buttons that open the layer are refused; one that only hides it, or that opens another layer, is no second', () => {
  assert.deepEqual(
    at('box', { layer: 'popover-auto' }, A, btn(), btn({}, 'b2')),
    [['x', 'style.base.anchor', MANY]],
  )
  // a toggle and a show, or a command and a click trigger
  assert.deepEqual(
    at(
      'box',
      { layer: 'popover-auto' },
      A,
      btn(),
      btn({}, 'b2', 'x', 'show-popover'),
    ).map(x => x[2]),
    [MANY],
  )
  assert.deepEqual(
    at('box', { layer: 'popover-auto' }, A, btn(), {
      ...n('b2', 'button', {
        props: { label: 'Open' },
        on: [{ on: 'click', do: { open: 'x' } }],
      }),
      slot: fs(),
    }).map(x => x[2]),
    [MANY],
  )
  // a button that hides it inside the layer is no second opener either
  assert.deepEqual(
    validateSite(
      put(
        {
          ...n('x', 'box', {
            props: { layer: 'popover-auto' },
            style: A,
            children: [
              n('hc', 'button', {
                props: { label: 'Close', opens: 'x', command: 'hide-popover' },
              }),
            ],
          }),
          slot: fs(),
        },
        btn(),
      ),
      reg,
    ).map(p => [p.nodeId, p.path, p.message]),
    [],
  )
  // a button that hides it, inside the layer or outside, and one for another layer
  assert.deepEqual(
    at(
      'box',
      { layer: 'popover-auto' },
      A,
      btn(),
      btn({}, 'b2', 'x', 'hide-popover'),
      btn({}, 'b3', 'other', 'toggle-popover'),
      other,
    ),
    [],
  )
})

test('a button in a row of a repeated list is one button per row, so a layer it opens is refused as having many openers', () => {
  const row = {
    ...n('rows', 'list', {
      children: [
        n('item', 'column', {
          children: [
            n('rb', 'button', {
              props: { label: 'Open', opens: 'x', command: 'toggle-popover' },
            }),
          ],
        }),
      ],
    }),
    repeat: { source: 'projects' },
    slot: fs(),
  }
  assert.deepEqual(
    at('box', { layer: 'popover-auto' }, A, row).map(x => [x[1], x[2]]),
    [['style.base.anchor', MANY]],
  )
  // the layer without an anchor, and a button outside the list, are as before
  assert.deepEqual(
    at('box', { layer: 'popover-auto' }, {}, row).map(x => x[2]),
    [],
  )
})

test('an anchor beside a pin, an inset, a position or a margin is refused at style.base.anchor, naming the key', () => {
  const beside = (decl: object, layerName = 'base') =>
    at(
      'box',
      { layer: 'popover-auto' },
      {
        base: { anchor: { side: 'bottom' } },
        [layerName]: {
          ...(layerName === 'base' ? { anchor: { side: 'bottom' } } : {}),
          ...decl,
        },
      },
      btn(),
    )
      .filter(x => x[1] === 'style.base.anchor')
      .map(x => x[2])
  assert.deepEqual(beside({ pin: 'top' }), [fight('pin')])
  assert.deepEqual(beside({ inset: { top: { n: 0, unit: 'px' } } }), [
    fight('inset'),
  ])
  assert.deepEqual(beside({ position: 'absolute' }), [fight('position')])
  assert.deepEqual(beside({ margin: 8 }), [MARGIN])
  // in another layer of the same block it fights as much
  assert.deepEqual(beside({ margin: 8 }, 'hover'), [MARGIN])
  assert.deepEqual(beside({ pin: 'top' }, 'phone'), [fight('pin')])
  // two at once: one sentence each
  assert.deepEqual(beside({ pin: 'top', margin: 4 }), [fight('pin'), MARGIN])
})

test("a width the anchor writes is refused beside the layer's own width of the same layer, and only there", () => {
  const W = (anchor: object, base: object = {}, more: object = {}) =>
    at(
      'box',
      { layer: 'popover-auto' },
      { base: { anchor, ...base }, ...more },
      btn(),
    ).map(x => [x[1], x[2]])
  const px = { n: 200, unit: 'px' }
  const BUTTON =
    'Its anchor width makes the layer as wide as its button, and its width sets that too: remove one of them.'
  const MIN =
    'Its anchor width makes the layer at least as wide as its button, and its minWidth sets that too: remove one of them.'
  assert.deepEqual(W({ side: 'bottom', width: 'button' }, { width: px }), [
    ['style.base.anchor', BUTTON],
  ])
  assert.deepEqual(
    W({ side: 'bottom', width: 'min-button' }, { minWidth: px }),
    [['style.base.anchor', MIN]],
  )
  // the other property is no clash, and nor is a width of another layer
  assert.deepEqual(W({ side: 'bottom', width: 'button' }, { minWidth: px }), [])
  assert.deepEqual(
    W({ side: 'bottom', width: 'min-button' }, { width: px }),
    [],
  )
  assert.deepEqual(
    W({ side: 'bottom', width: 'button' }, {}, { hover: { width: px } }),
    [],
  )
  assert.deepEqual(
    W({ side: 'bottom', width: 'button' }, {}, { phone: { width: px } }),
    [],
  )
  // in a width layer the clash is that layer's
  assert.deepEqual(
    W(
      { side: 'bottom' },
      {},
      { phone: { anchor: { side: 'bottom', width: 'button' }, width: px } },
    ),
    [['style.phone.anchor', BUTTON]],
  )
})

test('a menu inside a menu is accepted: an anchored layer whose one opener sits inside another popover, written inside it or beside it', () => {
  // a block of a page is placed on the free layout; one inside a column has no slot
  const sub = (slot: object): Node =>
    ({
      ...n('sub', 'column', {
        props: { layer: 'popover-auto' },
        style: { base: { anchor: { side: 'end', align: 'start' } } },
        children: [
          n('subt', 'text', { props: { level: 'p', runs: [{ text: 'a' }] } }),
        ],
      }),
      slot,
    }) as Node
  const item = n('item', 'button', {
    props: { label: 'More', opens: 'sub', command: 'toggle-popover' },
  })
  const parent = (...kids: Node[]): Node =>
    ({
      ...n('menu', 'column', {
        props: { layer: 'popover-auto' },
        style: { base: { anchor: { side: 'bottom', align: 'start' } } },
        children: kids,
      }),
      slot: fs(),
    }) as Node
  const top = btn({}, 'top', 'menu')
  const verdict = (...kids: unknown[]) =>
    validateSite(put(...kids), reg).map(p => [p.nodeId, p.path, p.message])
  // the child written inside the parent
  assert.deepEqual(verdict(top, parent(item, sub({}))), [])
  // and beside it
  assert.deepEqual(verdict(top, parent(item), sub(fs())), [])
  // the child's opener is the item: without it the child has none
  assert.deepEqual(verdict(top, parent(), sub(fs())), [
    ['sub', 'style.base.anchor', NONE],
  ])
})

// --- a surface

test('a surface refuses the layer under surface.overlay, so an anchor never reaches one; on a block with no layer it is told to go, not to become a popover', () => {
  const refused = found(
    surfaceDoc(
      n('b', 'button', {
        props: { label: 'Open', opens: 'p', command: 'toggle-popover' },
      }),
      n('p', 'box', {
        props: { layer: 'popover-auto' },
        style: A,
        children: [
          n('t', 'text', { props: { level: 'p', runs: [{ text: 'a' }] } }),
        ],
      }),
    ),
  )
  assert.ok(
    refused.some(x => x[1] === 'surface.overlay'),
    JSON.stringify(refused),
  )
  const plain = validateSite(
    surfaceDoc(
      n('b', 'box', {
        style: A,
        children: [
          n('t', 'text', { props: { level: 'p', runs: [{ text: 'a' }] } }),
        ],
      }),
    ),
    surfaceRegistry(),
    PROFILE,
  ).map(p => [p.nodeId, p.path, p.message])
  assert.deepEqual(plain, [
    [
      'b',
      'style.base.anchor',
      'A surface opens no layer, so anchor does nothing here. Remove anchor.',
    ],
  ])
  // a surface that compiles writes nothing of it
  const ok = compileSurface(
    surfaceDoc(
      n('t', 'text', { props: { level: 'p', runs: [{ text: 'a' }] } }),
    ),
    {
      registry: surfaceRegistry(),
      profile: PROFILE,
      links: { page: s => s, file: () => '' },
    },
  )
  assert.ok(ok.ok && !ok.css.includes('position-area'))
})

// --- the attribute the rule leans on

test('the opener writes the commandfor and command its name is given by', () => {
  const r = compilePage(
    put(
      { ...opener('b1', 'p1'), slot: fs() } as never,
      { ...layer(A), slot: fs() } as never,
    ),
    'home',
    { registry: sampleRegistry(), mode: 'live' },
  )
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  assert.ok(
    /<button[^>]* command="toggle-popover"[^>]* commandfor="w-p1"|<button[^>]* commandfor="w-p1"[^>]* command="toggle-popover"/.test(
      r.html,
    ),
    r.html,
  )
  assert.ok(
    /<div[^>]* id="w-p1"[^>]* popover="auto"|<div[^>]* popover="auto"[^>]* id="w-p1"/.test(
      r.html,
    ),
    r.html,
  )
})

// --- wave 4 seam 2: md and sm take an anchor as tablet and phone do; atWidth and has still refuse it; a bgClip on an anchored layer is written

test('md and sm take an anchor as tablet and phone do: accepted, written in their own media block after their own rule, widest first, with the width reset and the clash of their own layer', () => {
  const a = { side: 'bottom' }
  for (const l of ['md', 'sm'])
    assert.deepEqual(checkStyle('box', { [l]: { anchor: a } }).problems, [], l)
  const r = rules(
    opener(),
    layer({
      base: { anchor: { side: 'end', width: 'button' } },
      tablet: { anchor: { side: 'start', gap: 2, width: 'button' } },
      md: { anchor: { side: 'top', align: 'end', gap: 4 } },
      sm: { anchor: { side: 'bottom', align: 'start', width: 'min-button' } },
      phone: { anchor: { side: 'bottom' } },
    }),
  )
  const sup = `@supports ${SUPPORT}`
  const size = `${sup} and (width:anchor-size(width))`
  const tablet = `@media (max-width: 1024px){${size}{${rule(';margin-inline-end:2px', 'inline-start', ';width:anchor-size(width)')}}}`
  // md leaves the width out: it takes back the button width a wider layer set
  const md = `@media (max-width: 767px){${sup}{${wide(';margin-block-end:4px', 'block-start span-inline-start', 4)}}}`
  const sm = `@media (max-width: 639px){${size}{${wide('', 'block-end span-inline-end', 0, ';min-width:anchor-size(width)')}}}`
  const phone = `@media (max-width: 600px){${sup}{${wide('', 'block-end', 0, ';min-width:auto')}}}`
  for (const x of [tablet, md, sm, phone])
    assert.ok(r.includes(x), `${x}\n${r}`)
  assert.ok(r.indexOf(tablet) < r.indexOf(md), r)
  assert.ok(r.indexOf(md) < r.indexOf(sm), r)
  assert.ok(r.indexOf(sm) < r.indexOf(phone), r)
  // the own rule of an md or sm anchor alone comes before it in the same media block
  const px = { n: 300, unit: 'px' }
  const alone = rules(opener(), layer({ sm: { anchor: a, padding: 4 } }))
  assert.ok(
    alone.includes(
      `@media (max-width: 639px){:where(.s-site--live) .c2{padding:4px}${sup}{${rule('', 'block-end')}}}`,
    ),
    alone,
  )
  // an own md or sm width is not taken back by a narrower anchor that leaves the width out
  for (const own of ['md', 'sm'] as const) {
    const kept = rules(
      opener(),
      layer({
        base: { anchor: { side: 'bottom', width: 'button' } },
        [own]: { width: px },
        phone: { anchor: a },
      }),
    )
    assert.ok(!kept.includes('width:auto'), `${own}: ${kept}`)
  }
  // validation: an md anchor with one opener is accepted; its width beside the md layer's own width is refused there
  const v = (style: object) =>
    validateSite(
      put(
        { ...opener(), slot: fs() } as never,
        { ...layer(style), slot: fs() } as never,
      ),
      reg,
    ).map(p => [p.nodeId, p.path, p.message])
  assert.deepEqual(v({ md: { anchor: a } }), [])
  assert.deepEqual(v({ sm: { anchor: { side: 'top', width: 'button' } } }), [])
  assert.deepEqual(
    v({ md: { anchor: { side: 'bottom', width: 'button' }, width: px } }),
    [
      [
        'p1',
        'style.md.anchor',
        'Its anchor width makes the layer as wide as its button, and its width sets that too: remove one of them.',
      ],
    ],
  )
  // the problems of the layer are at the first layer that sets it, md here
  assert.deepEqual(
    v({ md: { anchor: a }, sm: { anchor: a, margin: 4 } }).map(x => x[1]),
    ['style.md.anchor'],
  )
})

test('an atWidth and a has entry still refuse an anchor, in the sentence that names the five layers; a has width beside a base anchor width is refused as a base width is', () => {
  const a = { side: 'bottom' }
  const SAY = (at: string) =>
    `${at}.anchor applies in the base, tablet, md, sm and phone layers only: move it to one of them`
  assert.deepEqual(
    checkStyle('box', { atWidth: [{ min: 300, decl: { anchor: a } }] })
      .problems,
    [SAY('style.atWidth[0].decl')],
  )
  assert.deepEqual(
    checkStyle('box', { has: [{ child: 'text', decl: { anchor: a } }] })
      .problems,
    [SAY('style.has[0].decl')],
  )
  assert.deepEqual(checkStyle('box', { hover: { anchor: a } }).problems, [
    SAY('style.hover'),
  ])
  // a has entry merges into the base rule, where the anchor's width would override it unseen
  const px = { n: 300, unit: 'px' }
  const v = (style: object) =>
    validateSite(
      put(
        { ...opener(), slot: fs() } as never,
        { ...layer(style), slot: fs() } as never,
      ),
      reg,
    ).map(p => [p.nodeId, p.path, p.message])
  assert.deepEqual(
    v({
      base: { anchor: { side: 'bottom', width: 'button' } },
      has: [{ child: 'text', decl: { width: px } }],
    }),
    [
      [
        'p1',
        'style.base.anchor',
        'Its anchor width makes the layer as wide as its button, and its width sets that too: remove one of them.',
      ],
    ],
  )
  assert.deepEqual(
    v({
      base: { anchor: { side: 'bottom', width: 'min-button' } },
      has: [{ child: 'text', decl: { minWidth: px } }],
    }).map(x => x[1]),
    ['style.base.anchor'],
  )
  // a has width beside an anchor that sets no width is accepted
  assert.deepEqual(
    v({
      base: { anchor: a },
      has: [{ child: 'text', decl: { width: px } }],
    }),
    [],
  )
})

test('a bgClip on an anchored layer is written in its own rule beside the anchor rule, and is accepted', () => {
  const r = rules(
    opener(),
    layer({
      base: {
        anchor: { side: 'bottom', gap: 4 },
        bg: 'brand',
        bgClip: 'padding',
      },
      md: { anchor: { side: 'top' }, bgClip: 'padding' },
    }),
  )
  assert.ok(/\.c2\{[^}]*background-clip:padding-box[^}]*\}/.test(r), r)
  assert.ok(
    r.includes(
      `@supports ${SUPPORT}{${rule(';margin-block-start:4px', 'block-end')}}`,
    ),
    r,
  )
  assert.ok(
    r.includes(
      `@media (max-width: 767px){:where(.s-site--live) .c2{background-clip:padding-box}@supports ${SUPPORT}{${rule('', 'block-start')}}}`,
    ),
    r,
  )
  assert.deepEqual(
    validateSite(
      put(
        { ...opener(), slot: fs() } as never,
        {
          ...layer({
            base: {
              anchor: { side: 'bottom' },
              bg: 'brand',
              bgClip: 'padding',
            },
          }),
          slot: fs(),
        } as never,
      ),
      reg,
    ),
    [],
  )
})
