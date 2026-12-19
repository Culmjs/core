import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Look, Node } from '../../src/document/index.ts'
import { compileStyles } from '../../src/compile/styles.ts'
import { compilePage } from '../../src/compile/index.ts'
import {
  sharing,
  shareRules,
  type RuleItem,
} from '../../src/compile/shareRules.ts'
import { sampleRegistry, siteWith } from '../kit.ts'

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
    shareRules(items, (a, b) => a !== b),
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
  const apart = (a: string, b: string) => a !== b
  assert.equal(shareRules(items, apart), '.c1,.c3{color:red}.c2{color:blue}')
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
        apart,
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
      apart,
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
  // c4 joins c2's list; c5 would pass that list on its way to c1's, and c5 and c4 may share an element
  const items: RuleItem[] = [
    own('c1', 'color:red'),
    own('c2', 'color:blue'),
    own('c3', 'opacity:0'),
    own('c4', 'color:blue'),
    own('c5', 'color:red'),
  ]
  const pair = new Set(['c4', 'c5'])
  assert.equal(
    shareRules(items, (a, b) => a !== b && !(pair.has(a) && pair.has(b))),
    '.c1{color:red}.c2,.c4{color:blue}.c3{opacity:0}.c5{color:red}',
  )
  assert.equal(
    shareRules(items, (a, b) => a !== b),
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
  const group = `@media (prefers-reduced-motion:no-preference){@supports selector(::details-content) and (interpolate-size:allow-keywords){${list('')}{interpolate-size:allow-keywords}${list('::details-content')}{display:flow-root;height:0;overflow:clip;transition:${slide}}${list('[open]::details-content')}{height:auto;overflow:visible;transition:${slide},overflow 0s allow-discrete 200ms}}}@media (prefers-reduced-motion:no-preference){@supports selector(::details-content) and (not (interpolate-size:allow-keywords)){${list('')}{--s-do:0;transition-property:all,--s-do;transition-duration:200ms,0s;transition-delay:0ms,200ms;transition-behavior:normal,allow-discrete}${list(':where([open])')}{--s-do:1;transition-delay:0ms,0s}${list('::details-content')}{display:grid;grid-template:0fr/100%;align-items:start;overflow:clip;transition:${row}}@container style(--s-do:1){${list('::details-content')}{content-visibility:visible}}${list('[open]::details-content')}{grid-template-rows:1fr;overflow:visible;transition:${row},overflow 0s allow-discrete 200ms}${list('>div')}{min-height:0}}}`
  assert.ok(css.includes(group), css)
  // after both base rules, which set a transition too
  assert.ok(css.indexOf(group) > css.indexOf(`.${b}{padding:8px`), css)
  const off = unshared(() => compileStyles(doc, ctx)).css
  assert.ok(off.length - css.length > 900, `${off.length} to ${css.length}`)
  // a third class adds its selectors only
  const three = compileStyles(page(...doc.children!, slider('c', 12)), ctx).css
  assert.equal(count(three, '{--s-do:0;'), 1)
})

test('details whose slides differ, or that fold, keep their own; one class alone is written as with sharing off', () => {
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
  assert.equal(
    compileStyles(one, ctx).css,
    unshared(() => compileStyles(one, ctx)).css,
  )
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
