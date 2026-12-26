import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Look, Node } from '../../src/document/index.ts'
import { compileStyles } from '../../src/compile/styles.ts'
import { compilePage, compileSubtree } from '../../src/compile/index.ts'
import {
  ruleList,
  sharing,
  shareRules,
  touched,
  type RuleItem,
} from '../../src/compile/shareRules.ts'
import { ruleBodies, sampleRegistry, selectorsOf, siteWith } from '../kit.ts'
import { FIXTURES } from './fixtures.ts'

const unshared = <T>(run: () => T): T => {
  sharing.on = false
  try {
    return run()
  } finally {
    sharing.on = true
  }
}
const own = (cls: string, body: string, tail = ''): RuleItem => ({
  cls,
  tmpl: `.\0${tail}`,
  body,
})
const hover = (cls: string, body: string) => own(cls, body, ':where(:hover)')

// ---- the rule

test('two rules that differ only by their class and have the same body are one selector list, at the first one’s place', () => {
  assert.equal(
    shareRules([
      hover('c1', 'color:red'),
      hover('c2', 'opacity:0.5'),
      hover('c3', 'color:red'),
    ]),
    '.c1:where(:hover),.c3:where(:hover){color:red}.c2:where(:hover){opacity:0.5}',
  )
  // the same body under another selector shape is another rule
  assert.equal(
    shareRules([hover('c1', 'color:red'), own('c2', 'color:red')]),
    '.c1:where(:hover){color:red}.c2{color:red}',
  )
})

test('the thumbs of a drawn range never share a rule across vendors: a list with a pseudo-element a browser does not know is dropped whole', () => {
  const items: RuleItem[] = [
    own('c1', 'background-color:red', '::-webkit-slider-thumb'),
    own('c2', 'background-color:red', '::-moz-range-thumb'),
    own('c3', 'background-color:red', '::-webkit-slider-thumb'),
  ]
  assert.equal(
    shareRules(items, c => [c]),
    '.c1::-webkit-slider-thumb,.c3::-webkit-slider-thumb{background-color:red}.c2::-moz-range-thumb{background-color:red}',
  )
  // and on a page: two drawn ranges with another mark at rest and the same one on hover
  const range = (id: string, mark: string): Node =>
    ({
      id,
      kind: 'field',
      name: id,
      slot: {},
      props: {
        name: 'name',
        label: id,
        post: id,
        input: 'range',
        min: 0,
        max: 9,
      },
      style: {
        base: { appearance: 'none', mark: { color: mark } },
        hover: { mark: { color: '#0000ff' } },
      },
    }) as Node
  const r = compilePage(
    siteWith([
      {
        id: 'fm',
        kind: 'form',
        name: 'F',
        slot: {},
        children: [range('a', '#ff0000'), range('b', '#00ff00')],
      } as Node,
    ]),
    'home',
    { registry: sampleRegistry() },
  )
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  // the two webkit thumbs share their rule, and so do the two moz thumbs
  for (const thumb of ['-webkit-slider-thumb', '-moz-range-thumb'])
    assert.match(
      r.css,
      new RegExp(
        `\\.c\\w+:where\\(:hover\\)::${thumb},\\.c\\w+:where\\(:hover\\)::${thumb}\\{`,
      ),
      thumb,
    )
  for (const list of r.css.match(/[^{}]+(?=\{)/g) ?? [])
    assert.ok(
      !(
        list.includes('-webkit-slider-thumb') &&
        list.includes('-moz-range-thumb')
      ),
      list,
    )
})

test('a rule moves up only past text that declares none of its properties, counting a shorthand, a logical side, an alias and `all`', () => {
  for (const [between, body] of [
    ['.x{color:blue}', 'color:red'],
    ['.x{border:0}', 'border-color:red'],
    ['.x{font:12px serif}', 'line-height:2'],
    ['.x{inline-size:10px}', 'width:20px'],
    ['.x{min-block-size:1px}', 'height:2px'],
    ['.x{inset:0}', 'left:4px'],
    ['.x{place-items:center}', 'align-items:start'],
    ['.x{grid-gap:4px}', 'row-gap:2px'],
    ['.x{word-wrap:break-word}', 'overflow-wrap:anywhere'],
    ['.x{white-space:nowrap}', 'text-wrap:balance'],
    ['.x{-webkit-mask:none}', 'mask-image:none'],
    ['.x{page-break-after:always}', 'break-after:auto'],
    ['.x{all:unset}', 'opacity:1'],
    ['@media (x){.x{--s-fs:2px}}', '--s-fs:1px'],
  ] as const)
    assert.equal(
      shareRules([own('c1', body), between, own('c2', body)]),
      `.c1{${body}}${between}.c2{${body}}`,
      between,
    )
  // nothing in common: the rule moves up
  assert.equal(
    shareRules([
      own('c1', 'color:red'),
      '.x{opacity:1}',
      own('c2', 'color:red'),
    ]),
    '.c1,.c2{color:red}.x{opacity:1}',
  )
})

test('a rule moves past a rule that sets the same property only if both match their own class’s element and the two classes never share an element', () => {
  const items: RuleItem[] = [
    own('c1', 'color:red'),
    own('c2', 'color:blue'),
    own('c3', 'color:red'),
  ]
  const nodes = (c: string) => [c]
  assert.equal(shareRules(items, nodes), '.c1,.c3{color:red}.c2{color:blue}')
  // classes that may sit on one element: the order is kept
  assert.equal(shareRules(items), '.c1{color:red}.c2{color:blue}.c3{color:red}')
  // a rule that reaches another element (a summary, a link inside) keeps the order whatever the classes
  for (const tail of ['>summary', ' a[aria-current="page"]', '+p', '~p'])
    assert.equal(
      shareRules(
        [
          own('c1', 'color:red'),
          own('c2', 'color:blue', tail),
          own('c3', 'color:red'),
        ],
        nodes,
      ),
      `.c1{color:red}.c2${tail}{color:blue}.c3{color:red}`,
      tail,
    )
  // brackets and a :where() hold no combinator of the subject
  assert.equal(
    shareRules(
      [
        own('c1', 'color:red'),
        own('c2', 'color:blue', ':where(:has(> summary:focus-visible))'),
        own('c3', 'color:red'),
      ],
      nodes,
    ),
    '.c1,.c3{color:red}.c2:where(:has(> summary:focus-visible)){color:blue}',
  )
})

test('a rule kept in its place starts a list that later rules of the same body can join', () => {
  assert.equal(
    shareRules([
      own('c1', 'color:red'),
      '.x{color:blue}',
      own('c2', 'color:red'),
      own('c3', 'color:red'),
    ]),
    '.c1{color:red}.x{color:blue}.c2,.c3{color:red}',
  )
})

test('a rule joining an earlier list counts as written there: a later rule that would pass that list is judged against it', () => {
  // c4 joins c2's list; c5 would pass that list on its way to c1's, and c1's would pass it on its way to c5: c4 may share an element with c5, and c2 with c1
  const items: RuleItem[] = [
    own('c1', 'color:red'),
    own('c2', 'color:blue'),
    own('c3', 'opacity:0'),
    own('c4', 'color:blue'),
    own('c5', 'color:red'),
  ]
  const pairs = [
    ['c4', 'c5'],
    ['c1', 'c2'],
  ]
  assert.equal(
    shareRules(items, c => pairs.find(p => p.includes(c)) ?? [c]),
    '.c1{color:red}.c2,.c4{color:blue}.c3{opacity:0}.c5{color:red}',
  )
  assert.equal(
    shareRules(items, c => [c]),
    '.c1,.c5{color:red}.c2,.c4{color:blue}.c3{opacity:0}',
  )
})

test('with sharing off every rule is written alone, as before', () => {
  const items: RuleItem[] = [
    hover('c1', 'color:red'),
    '',
    hover('c2', 'color:red'),
  ]
  assert.equal(
    unshared(() => shareRules(items)),
    '.c1:where(:hover){color:red}.c2:where(:hover){color:red}',
  )
})

// ---- a page

const look = {
  id: 'l',
  name: 'L',
  family: 'Minimal',
  brand: '#2244aa',
  ink: '#111111',
  bg: '#ffffff',
  headingFont: 'sys:serif',
  bodyFont: 'sys:sans',
  corners: 6,
  dark: 'auto',
} as Look
const ctx = {
  look,
  mode: 'live' as const,
  style: { fileUrl: () => undefined, fontFamily: () => 'x' },
}
const RING = { x: 0, y: 0, blur: 0, spread: 3, color: '#3b82f680' }
// buttons of three sizes that share every layer but the base: the kit's variants and sizes
const button = (id: string, padding: number): Node =>
  ({
    id,
    kind: 'button',
    name: id,
    slot: {},
    props: { label: id },
    style: {
      base: { padding, bg: 'brand' },
      hover: { bg: 'ink' },
      focus: { shadow: [RING] },
      dark: { bg: 'ink' },
      phone: { width: 'fill' },
    },
  }) as Node
const kitPage: Node = {
  id: 'root',
  kind: 'column',
  name: 'P',
  slot: {},
  children: [button('a', 4), button('b', 8), button('c', 12)],
} as Node

test('buttons that differ only in their base share every other layer’s rule, and the markup is as before', () => {
  const on = compileStyles(kitPage, ctx)
  const off = unshared(() => compileStyles(kitPage, ctx))
  assert.deepEqual([...on.classOf], [...off.classOf])
  const [a, b, c] = ['a', 'b', 'c'].map(id => on.classOf.get(id)!)
  assert.ok(
    on.css.includes(
      `.${a}:where(:hover),.${b}:where(:hover),.${c}:where(:hover){background-color:var(--s-ink)}`,
    ),
    on.css,
  )
  const live = (k: string) => `:where(.s-site--live) .${k}`
  assert.ok(on.css.includes(`${live(a)},${live(b)},${live(c)}{`), on.css)
  assert.ok(on.css.length < off.css.length)
  // the base rules differ and stay apart
  for (const k of [a, b, c]) assert.ok(on.css.includes(`.${k}{`), k)
})

test('a page with no two rules of one body in a layer compiles byte for byte as with sharing off', () => {
  const plain: Node = {
    ...kitPage,
    children: [
      {
        id: 't',
        kind: 'text',
        name: 't',
        slot: {},
        props: { level: 'p', runs: [{ text: 'Hi' }] },
        style: { base: { padding: 4 }, hover: { color: 'brand' } },
      } as Node,
    ],
  }
  assert.equal(
    compileStyles(plain, ctx).css,
    unshared(() => compileStyles(plain, ctx)).css,
  )
  const site = siteWith([plain])
  const opts = { registry: sampleRegistry() }
  const r = compilePage(site, 'home', opts)
  const was = unshared(() => compilePage(site, 'home', opts))
  assert.ok(r.ok && was.ok)
  assert.equal(r.html, was.html)
})

// ---- the rules `opening` writes after a class's base rule

const slider = (id: string, pad: number, t: object = {}, props: object = {}) =>
  ({
    id,
    kind: 'details',
    name: id,
    slot: {},
    props: { summary: id, ...props },
    style: {
      base: {
        padding: pad,
        transition: { what: 'all', ms: 200, ease: 'out', opening: true, ...t },
      },
    },
  }) as Node
const page = (...children: Node[]) => ({ ...kitPage, children }) as Node
const count = (css: string, part: string) => css.split(part).length - 1

test('details of two classes with one opening write its slide once, after the last one’s base rule, as selector lists', () => {
  const doc = page(slider('a', 4), slider('b', 8))
  const { css, classOf } = compileStyles(doc, ctx)
  const [a, b] = ['a', 'b'].map(id => classOf.get(id)!)
  const list = (tail: string) => `.${a}${tail},.${b}${tail}`
  const E = 'cubic-bezier(0,0,0.2,1)'
  const slide = `height 200ms ${E} 0ms,content-visibility 200ms allow-discrete 0ms`
  const row = `grid-template-rows 200ms ${E} 0ms`
  const group = `@media (prefers-reduced-motion:no-preference){@supports selector(::details-content) and (interpolate-size:allow-keywords){${list('')}{interpolate-size:allow-keywords}${list('::details-content')}{display:flow-root;height:0;overflow:clip;transition:${slide}}${list('[open]::details-content')}{height:auto;overflow:visible;transition:${slide},overflow 0s allow-discrete 200ms}${list(':has(:target)::details-content')}{transition:none}}@supports selector(::details-content) and (not (interpolate-size:allow-keywords)){${list('')}{--s-do:0;transition-property:all,--s-do;transition-duration:200ms,0s;transition-delay:0ms,200ms;transition-behavior:normal,allow-discrete}${list(':where([open])')}{--s-do:1;transition-delay:0ms,0s}${list('::details-content')}{display:grid;grid-template:0fr/100%;align-items:start;overflow:clip;transition:${row}}@container style(--s-do:1){${list('::details-content')}{content-visibility:visible}}${list('[open]::details-content')}{grid-template-rows:1fr;overflow:visible;transition:${row},overflow 0s allow-discrete 200ms}${list('>div')}{min-height:0}${list(':has(:target)::details-content')}{transition:none}}}`
  assert.ok(css.includes(group), css)
  // after both base rules, which set a transition too
  assert.ok(css.indexOf(group) > css.indexOf(`.${b}{padding:8px`), css)
  const off = unshared(() => compileStyles(doc, ctx)).css
  assert.ok(off.length - css.length > 900, `${off.length} to ${css.length}`)
  // a third class adds its selectors only
  const three = compileStyles(page(...doc.children!, slider('c', 12)), ctx).css
  assert.equal(count(three, '{--s-do:0;'), 1)
})

test('details whose slides differ, or that fold, keep their own; one class alone shares nothing and is not longer', () => {
  for (const other of [
    slider('b', 8, { ms: 300 }),
    slider('b', 8, { ease: 'smooth' }),
    slider('b', 8, { delay: 50 }),
    slider('b', 8, { what: 'colour' }),
    slider('b', 8, {}, { foldOn: 'phone' }),
  ]) {
    const { css } = compileStyles(page(slider('a', 4), other), ctx)
    assert.equal(count(css, '{--s-do:0;'), 2, css)
  }
  const one = page(slider('a', 4))
  // its two blocks under one media query are one block
  const twice = '}}}@media (prefers-reduced-motion:no-preference){'
  const off = unshared(() => compileStyles(one, ctx)).css
  assert.equal(count(off, twice), 1)
  assert.equal(compileStyles(one, ctx).css, off.replace(twice, '}}'))
})

test('two dialogs of two classes write the fade of their backdrop once', () => {
  const dialog = (id: string, pad: number) =>
    ({
      id,
      kind: 'box',
      name: id,
      slot: {},
      props: { layer: 'dialog' },
      style: {
        base: {
          opacity: 0,
          padding: pad,
          backdrop: '#00000080',
          transition: { what: 'all', ms: 200, ease: 'out', opening: true },
        },
        open: { opacity: 1 },
      },
    }) as Node
  const { css, classOf } = compileStyles(
    page(dialog('a', 4), dialog('b', 8)),
    ctx,
  )
  const [a, b] = ['a', 'b'].map(id => classOf.get(id)!)
  assert.equal(count(css, 'transition-duration:inherit'), 1, css)
  assert.ok(
    css.includes(
      `.${a}::backdrop,.${b}::backdrop{opacity:0;transition-property:opacity;`,
    ),
    css,
  )
  assert.ok(
    css.includes(
      `@starting-style{.${a}[open]::backdrop,.${b}[open]::backdrop{opacity:0}}`,
    ),
    css,
  )
})

// ---- the text a class writes beside its own rule

const alone = (c: string) => [c]
const written = (cls: string, write: (cls: string) => string): RuleItem => ({
  classes: [cls],
  write: list => list.map(write).join(''),
})
const both = (write: (cls: string) => string) =>
  shareRules([written('c1', write), written('c2', write)], alone)

test('the rules of a class’s text share inside the same at-rules: @supports, @media, @container, @starting-style and a state’s selector', () => {
  for (const at of [
    '@supports (overlay:auto)',
    '@media (max-width:600px)',
    '@container s-q (min-width:300px)',
    '@starting-style',
  ])
    assert.equal(
      both(c => `${at}{.${c}{opacity:0}}`),
      `${at}{.c1,.c2{opacity:0}}`,
    )
  assert.equal(
    both(
      c =>
        `:where([data-s-a="on"]) .${c},.${c}:where([data-s-a="on"]){opacity:0}`,
    ),
    ':where([data-s-a="on"]) .c1,.c1:where([data-s-a="on"]),:where([data-s-a="on"]) .c2,.c2:where([data-s-a="on"]){opacity:0}',
  )
  // nested, and neighbours under one at-rule are in one block
  assert.equal(
    both(
      c =>
        `@media (x){@supports (y){.${c}{opacity:0}}}@media (x){.${c}{color:red}}`,
    ),
    '@media (x){@supports (y){.c1,.c2{opacity:0}}.c1,.c2{color:red}}',
  )
  // another at-rule round it is another rule
  assert.equal(
    shareRules(
      [
        written('c1', c => `@supports (x){.${c}{opacity:0}}`),
        written('c2', c => `@supports (y){.${c}{opacity:0}}`),
        written('c3', c => `.${c}{opacity:0}`),
      ],
      alone,
    ),
    '@supports (x){.c1{opacity:0}}@supports (y){.c2{opacity:0}}.c3{opacity:0}',
  )
})

test('a class’s extra rule that cannot pass its own base rule takes the earlier class’s down to it', () => {
  const items = (body: string): RuleItem[] =>
    ['c1', 'c2', 'c3'].flatMap((c, i) => [
      own(c, `padding:${i}px;transition:none`),
      written(c, k => `@supports (x){.${k}{${body}}}`),
    ])
  assert.equal(
    shareRules(items('transition:all'), alone),
    '.c1{padding:0px;transition:none}.c2{padding:1px;transition:none}.c3{padding:2px;transition:none}@supports (x){.c1,.c2,.c3{transition:all}}',
  )
  // with no base rule in the way it moves up, as a class's own rule does
  assert.equal(
    shareRules(items('color:red'), alone),
    '.c1{padding:0px;transition:none}@supports (x){.c1,.c2,.c3{color:red}}.c2{padding:1px;transition:none}.c3{padding:2px;transition:none}',
  )
})

test('text that is not a rule on the class’s own element stays as it is', () => {
  for (const write of [
    (c: string) => `.${c} a{color:red}`,
    (c: string) => `.${c}>summary{color:red}`,
    (c: string) => `.${c}+p{color:red}`,
    (c: string) => `.${c}:has(p){color:red}`,
    (c: string) => `:where(.x:not(.${c})){color:red}`,
    (c: string) => `.${c}.${c}{color:red}`,
    (c: string) => `.${c},.${c} a{color:red}`,
    (c: string) => `@layer x{.${c}{color:red}}`,
    (c: string) => `@scope (.${c}){a{color:red}}`,
    (c: string) => `@supports selector(.${c}){.${c}{color:red}}`,
    (c: string) => `.${c}{color:red;a{color:blue}}`,
    // a name made from the class
    (c: string) => `.${c}{animation:k-${c} 1s}`,
    (c: string) => `@keyframes k-${c}{from{color:red}}`,
    (c: string) => `@property --k-${c}{syntax:"*";inherits:false}`,
  ])
    assert.equal(both(write), write('c1') + write('c2'))
  // text that is not all rules, and text of no class, blocks what it touches
  const open = (c: string) => `.${c}{color:red}/* x */`
  assert.equal(both(open), open('c1') + open('c2'))
  assert.equal(
    shareRules(
      [
        written('c1', c => `.${c}{color:red}`),
        '.x{color:blue}',
        written('c2', c => `.${c}{color:red}`),
      ],
      alone,
    ),
    '.c1{color:red}.x{color:blue}.c2{color:red}',
  )
  // a class whose name starts as another's is another class
  assert.equal(
    shareRules([written('c1', c => `.${c}{color:red}.${c}0{color:red}`)]),
    '.c1{color:red}.c10{color:red}',
  )
})

test('an extra rule does not move where the cascade would change: past a class on the same element, or a rule that reaches inside another', () => {
  const red = (c: string) => written(c, k => `@supports (x){.${k}{color:red}}`)
  const R = (c: string) => `@supports (x){.${c}{color:red}}`
  // c2 and c3 sit on one element, and so do c1 and c2: neither rule may pass c2's
  const pairs = (c: string) =>
    c === 'c2' ? ['a', 'b'] : c === 'c1' ? ['a'] : ['b']
  const items = [red('c1'), own('c2', 'color:blue'), red('c3')]
  assert.equal(shareRules(items, pairs), `${R('c1')}.c2{color:blue}${R('c3')}`)
  assert.equal(
    shareRules(items, alone),
    '@supports (x){.c1,.c3{color:red}}.c2{color:blue}',
  )
  assert.equal(
    shareRules(
      [red('c1'), written('c2', c => `.${c}>p{color:blue}`), red('c3')],
      alone,
    ),
    `${R('c1')}.c2>p{color:blue}${R('c3')}`,
  )
})

test('with sharing off the text of a class and its at-rules are written as they came', () => {
  const items: RuleItem[] = [
    written('c1', c => `@supports (x){.${c}{color:red}}`),
    {
      cls: 'c2',
      tmpl: '.\0',
      body: 'opacity:0',
      at: ['@media (y)', '@starting-style'],
    },
    written('c3', c => `@supports (x){.${c}{color:red}}`),
  ]
  assert.equal(
    unshared(() => shareRules(items, alone)),
    '@supports (x){.c1{color:red}}@media (y){@starting-style{.c2{opacity:0}}}@supports (x){.c3{color:red}}',
  )
})

test('two numbered lists keep a counter each', () => {
  const list = (id: string, gap: number): Node =>
    ({
      id,
      kind: 'list',
      name: id,
      slot: {},
      props: { marker: 'decimal' },
      style: { base: { gap } },
      children: [
        {
          id: `${id}t`,
          kind: 'text',
          name: id,
          slot: {},
          props: { level: 'p', runs: [{ text: id }] },
        },
      ],
    }) as Node
  const doc = page(list('a', 4), list('b', 8))
  const counters = (css: string) =>
    [...css.matchAll(/counter-reset:(\w+)/g)].map(m => m[1])
  const on = counters(compileStyles(doc, ctx).css)
  assert.equal(new Set(on).size, 2)
  assert.deepEqual(
    on,
    unshared(() => counters(compileStyles(doc, ctx).css)),
  )
})

// ---- menus

const menu = (id: string, pad: number, more: object = {}): Node[] => [
  {
    id: `${id}b`,
    kind: 'button',
    name: id,
    slot: {},
    props: { label: id, opens: id, command: 'toggle-popover' },
  } as Node,
  {
    id,
    kind: 'column',
    name: id,
    slot: {},
    props: { layer: 'popover-auto' },
    style: {
      base: {
        padding: pad,
        opacity: 0,
        anchor: { side: 'end', align: 'start', gap: 4 },
        transition: { what: 'all', ms: 150, ease: 'out', opening: true },
      },
      open: { opacity: 1 },
      md: { anchor: { side: 'bottom', align: 'end', gap: 4 } },
      ...more,
    },
  } as Node,
]

test('menus with one look write their panel, its placement, its last position, its hold and its start once; each keeps its own anchor', () => {
  const doc = page(...['m1', 'm2', 'm3'].flatMap(id => menu(id, 4)))
  const { css, classOf } = compileStyles(doc, ctx)
  const cls = ['m1', 'm2', 'm3'].map(id => classOf.get(id)!)
  const list = cls.map(c => `.${c}`).join(',')
  const PLACE =
    'margin:0;margin-inline-start:4px;position-area:inline-end span-block-end;width:max-content'
  assert.equal(count(css, `${list}{${PLACE}`), 1, css)
  assert.equal(count(css, PLACE), 1)
  assert.equal(count(css, '{transition-property:all,display,overlay'), 1)
  assert.equal(count(css, '@starting-style'), 1)
  // one last position, in the base and in the md block
  assert.equal(count(css, '@position-try --s-b4{'), 2)
  cls.forEach((c, i) =>
    assert.deepEqual(
      ruleBodies(css, `.${c}`).filter(b => b.includes('position-anchor')),
      Array(2).fill(`position-anchor:--s-a-m${i + 1}`),
    ),
  )
  const off = unshared(() => compileStyles(doc, ctx)).css
  assert.ok(css.length < off.length * 0.65, `${off.length} to ${css.length}`)
})

test('one menu alone writes its placement as one rule, as with sharing off', () => {
  const doc = page(...menu('m1', 4))
  const { css, classOf } = compileStyles(doc, ctx)
  assert.equal(css, unshared(() => compileStyles(doc, ctx)).css)
  assert.ok(
    css.includes(`.${classOf.get('m1')}{position-anchor:--s-a-m1;margin:0;`),
    css,
  )
})

test('a subtree in the editor has every rule it shares with a node outside it', () => {
  const hidden = (id: string, pad: number): Node =>
    ({
      id,
      kind: 'column',
      name: id,
      slot: {},
      style: {
        base: {
          padding: pad,
          opacity: 0,
          hidden: true,
          transition: { what: 'all', ms: 150, ease: 'out', opening: true },
        },
        when: [{ state: 's', is: 'on', decl: { hidden: false, opacity: 1 } }],
      },
      children: [...menu(`${id}m`, 4)],
    }) as Node
  const doc = siteWith([hidden('x', 4), hidden('y', 8)])
  doc.pages[0]!.root.state = [{ name: 's', values: 'on-off', initial: 'off' }]
  const opts = { registry: sampleRegistry() }
  const read = () => {
    const r = compileSubtree(doc, 'home', 'y', opts)
    assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
    return r
  }
  const on = read()
  const off = unshared(read)
  assert.equal(on.html, off.html)
  // each class of the subtree: every declaration it has with sharing off, in that order
  const classes = [
    ...new Set(
      [...on.html.matchAll(/class="([^"]*)"/g)].flatMap(m => m[1]!.split(' ')),
    ),
  ]
  assert.ok(classes.length >= 3)
  let shared = 0
  for (const c of classes)
    for (const sel of [
      `.${c}`,
      `:where([data-s-s="on"]) .${c}`,
      `.${c}:where([data-s-s="on"])`,
    ]) {
      assert.deepEqual(ruleBodies(on.css, sel), ruleBodies(off.css, sel), sel)
      shared += ruleBodies(on.css, sel).length
    }
  assert.ok(shared > 5)
  // the state's rules are shared with the node outside
  assert.match(
    on.css,
    /:where\(\[data-s-s="on"\]\) \.[\w-]+,[^{}]*:where\(\[data-s-s="on"\]\) \.[\w-]+,[^{}]*\{display:flex\}/,
  )
})

// ---- the size of the work

test('twice the colours of a code text, or twice the looks of a text’s runs, is about twice the work, not four times', () => {
  const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`
  const words = (id: string, level: string, n: number, from = 0): Node =>
    ({
      id,
      kind: 'text',
      name: id,
      slot: {},
      props: {
        level,
        runs: Array.from({ length: n }, (_, i) => ({
          text: 'a',
          style: { color: hex(from + i) },
        })),
      },
    }) as Node
  // each entry put in a set, which is what a table of pairs of classes is made of
  const work = (doc: Node) => {
    const add = Set.prototype.add
    let n = 0
    Set.prototype.add = function (v) {
      n++
      return add.call(this, v)
    }
    try {
      compileStyles(doc, ctx)
    } finally {
      Set.prototype.add = add
    }
    return n
  }
  for (const [name, doc] of [
    ['code', (n: number) => page(words('a', 'code', n))],
    ['runs', (n: number) => page(words('a', 'p', n))],
  ] as const)
    assert.ok(work(doc(2000)) < 2.5 * work(doc(1000)), name)
})

/** Two blocks for each of `n` looks, every look used again only after all the others: a block's eight entries write some 48 rules. */
const manyLooks = (n: number): Node[] =>
  Array.from(
    { length: 2 * n },
    (_, i) =>
      ({
        id: `w${i}`,
        kind: 'text',
        name: 'w',
        slot: {},
        props: { level: 'p', runs: [{ text: 'a' }] },
        style: {
          base: { padding: i },
          when: Array.from({ length: 8 }, (_, e) => {
            const color = (k: number) =>
              `#${((i % n) * 64 + e * 4 + k).toString(16).padStart(6, '0')}`
            return {
              state: 's',
              is: e % 2 ? 'on' : 'off',
              decl: { color: color(0) },
              hover: { color: color(1) },
              dark: { color: color(2) },
              darkHover: { color: color(3) },
            }
          }),
        },
      }) as Node,
  )

test('twice the blocks with `when` looks is about twice the work: a rule looks only so far back for an equal one', () => {
  const work = (n: number) => {
    const doc = page(...manyLooks(n))
    const has = Set.prototype.has
    let count = 0
    Set.prototype.has = function (v) {
      count++
      return has.call(this, v)
    }
    try {
      compileStyles(doc, ctx)
    } finally {
      Set.prototype.has = has
    }
    return count
  }
  const [one, two] = [work(60), work(120)]
  assert.ok(two < 2.5 * one, `${one} to ${two}`)
})

// ---- the cascade, read from the css

test('with rules shared a page has the same declarations, and every set of classes on an element reads related ones in the same order', () => {
  type Line = { text: string; fams: Set<string>; cls?: string }
  const lines = (css: string, at = ''): Line[] =>
    ruleList(css).flatMap(({ head, body }) => {
      if (/^@(media|supports|container|starting-style)/.test(head))
        return lines(body, `${at}${head} `)
      if (head.startsWith('@'))
        return [{ text: `${at}${head}{${body}}`, fams: new Set<string>() }]
      return selectorsOf(head).flatMap(sel => {
        // the class of the element the selector matches; none where it may match any
        const cls = /\.(c\w+)[^\s>+~]*$/.exec(
          sel.replace(/\((?:[^()]|\([^()]*\))*\)/g, ''),
        )?.[1]
        return body
          .split(';')
          .filter(Boolean)
          .map(d => ({ text: `${at}${sel}{${d}}`, fams: touched(d), cls }))
      })
    })
  const menus = siteWith([
    ...['m1', 'm2'].flatMap(id => menu(id, 4)),
    ...menu('m3', 8),
    slider('d1', 4),
    button('b1', 4),
    button('b2', 8),
  ])
  // a page on which rules stay where they are because the equal one is too far back, with two near ones that share
  const far = siteWith([
    ...manyLooks(60),
    ...['n1', 'n2'].map(id => ({
      ...slider(id, id === 'n1' ? 4 : 8),
      style: {
        base: { padding: id === 'n1' ? 4 : 8 },
        when: [{ state: 's', is: 'on', decl: { color: '#abcdef' } }],
      },
    })),
  ] as Node[])
  far.pages[0]!.root.state = [{ name: 's', values: 'on-off', initial: 'off' }]
  const { css } = compileStyles(far.pages[0]!.root, ctx)
  // black is the first look's first colour: each of its two blocks writes it; the near pair writes its colour once
  assert.equal(count(css, '{color:#000000}'), 2)
  assert.equal(count(css, '{color:#abcdef}'), 1)
  for (const [name, doc, o] of [
    ...FIXTURES,
    [
      'rules too far apart',
      far,
      { registry: sampleRegistry(), limits: { css: false } },
    ] as const,
    ['menus', menus, { registry: sampleRegistry() }] as const,
  ])
    for (const mode of ['live', 'edit'] as const) {
      const read = () => {
        const r = compilePage(doc, doc.pages[0]!.id, { ...o, mode })
        assert.ok(r.ok, name)
        return { html: r.html, all: lines(r.css) }
      }
      const on = read()
      const off = unshared(read)
      // a last position is written once by its name
      const texts = (l: Line[]) =>
        [...new Set(l.map(x => x.text))].sort().join('\n')
      assert.equal(texts(on.all), texts(off.all), name)
      for (const [, list] of on.html.matchAll(/ class="([^"]*)"/g)) {
        const here = new Set(list!.split(' '))
        const order = (l: Line[]) => {
          const by: Record<string, string[]> = {}
          for (const x of l)
            if (!x.cls || here.has(x.cls))
              for (const f of x.fams) (by[f] ??= []).push(x.text)
          return by
        }
        assert.deepEqual(order(on.all), order(off.all), `${name} ${list}`)
      }
    }
})
