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
