// The text of a published page's CSS, made shorter. `__browser__/shareRules.spec.ts` reads that every element computes the same style from it.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Node } from '../../src/document/index.ts'
import { compilePage } from '../../src/compile/index.ts'
import { heaviest, shortCss } from '../../src/compile/shortCss.ts'
import { node, sampleRegistry, siteWith, text } from '../kit.ts'

const LONG =
  'transition-property:opacity;transition-duration:200ms;transition-timing-function:ease;transition-delay:0ms'

test('a width rule loses the class every published page has, and nothing else', () => {
  assert.equal(
    shortCss(
      '@media (max-width: 600px){:where(.s-site--live) .c1{padding:4px}}',
    ),
    '@media (max-width: 600px){.c1{padding:4px}}',
  )
})

test('a transition of one time and curve takes the shorthand, with the defaults left out', () => {
  assert.equal(
    shortCss(`.c1{color:red;${LONG}}`),
    '.c1{color:red;transition:opacity 200ms}',
  )
  assert.equal(
    shortCss(
      '.c1{transition-property:color,background-color;transition-duration:150ms;transition-timing-function:cubic-bezier(0,0,0.2,1);transition-delay:50ms;gap:2px}',
    ),
    '.c1{transition:150ms cubic-bezier(0,0,0.2,1) 50ms;transition-property:color,background-color;gap:2px}',
  )
  // lists of times, and values taken from the parent, stay
  const lists =
    '.c1{transition-property:opacity,scale;transition-duration:1ms,2ms;transition-timing-function:ease,ease;transition-delay:0ms,0ms}'
  assert.equal(shortCss(lists), lists)
})

test('a block with transition-behavior keeps its longhands, and the others do not', () => {
  assert.equal(
    shortCss(
      `.a{transition-behavior:allow-discrete}.a:hover{${LONG}}.b{${LONG}}`,
    ),
    `.a{transition-behavior:allow-discrete}.a:hover{${LONG}}.b{transition:opacity 200ms}`,
  )
  // one with no class may be any block
  const all = `[popover]{transition-behavior:allow-discrete}.b{${LONG}}`
  assert.equal(shortCss(all), all)
})

test('only the rules of the scheme the site is in stay, when nothing can change it', () => {
  const css =
    '.s-site.s-scheme-dark{--a:1}@media (prefers-color-scheme:dark){.s-site.s-scheme-auto{--a:1}}.x,.s-scheme-dark .y{gap:1px}.z{gap:2px}'
  assert.equal(shortCss(css), css)
  assert.equal(
    shortCss(css, 'auto'),
    '@media (prefers-color-scheme:dark){.s-site.s-scheme-auto{--a:1}}.x{gap:1px}.z{gap:2px}',
  )
  assert.equal(
    shortCss(css, 'dark'),
    '.s-site.s-scheme-dark{--a:1}.x,.s-scheme-dark .y{gap:1px}.z{gap:2px}',
  )
  assert.equal(shortCss(css, 'light'), '.x{gap:1px}.z{gap:2px}')
})

test('a font list used three times is named once', () => {
  const rule = (c: string) => `.${c}{font-family:"Inter",system-ui,sans-serif}`
  const two = rule('a') + rule('b')
  assert.equal(shortCss(two), two)
  assert.equal(
    shortCss(two + rule('c') + '.d{font-family:inherit}'),
    '.s-site{--s-f0:"Inter",system-ui,sans-serif}' +
      ['a', 'b', 'c'].map(c => `.${c}{font-family:var(--s-f0)}`).join('') +
      '.d{font-family:inherit}',
  )
})

test('a scheme button keeps every scheme; the editor and a surface keep the text as it was', () => {
  const doc = siteWith([
    text('t', 'x', {
      style: {
        base: { color: 'ink' },
        dark: { color: 'bg' },
        phone: { size: 12 },
      },
    } as Partial<Node>),
  ])
  const o = { registry: sampleRegistry() }
  const css = (d = doc, mode: 'live' | 'edit' = 'live') => {
    const r = compilePage(d, 'home', { ...o, mode })
    assert.ok(r.ok, JSON.stringify(r.problems))
    return r.css
  }
  assert.doesNotMatch(css(), /s-scheme-dark|s-site--live/)
  assert.match(css(doc, 'edit'), /s-scheme-dark/)
  const pressed = structuredClone(doc)
  pressed.pages[0]!.root.children!.push({
    ...node('b', 'button'),
    props: { label: 'Dark' },
    on: [{ on: 'click', do: { scheme: 'dark' } }],
  } as Node)
  assert.match(css(pressed), /s-scheme-dark/)
})

test('a page over its css ceiling is told which blocks take the most', () => {
  const big = (id: string, name: string, n: number): Node => ({
    ...node(
      id,
      'box',
      Array.from({ length: n }, (_, i) =>
        text(`${id}${i}`, 'x', {
          style: { base: { size: 10 + i, padding: i + id.charCodeAt(0) } },
        } as Partial<Node>),
      ),
    ),
    name,
  })
  const doc = siteWith([
    big('a', 'Hero', 30),
    big('b', 'Price table', 20),
    big('c', 'Questions', 10),
    big('d', 'Footer', 2),
  ])
  const r = compilePage(doc, 'home', {
    registry: sampleRegistry(),
    limits: { css: 1000 },
  })
  const said = r.problems.find(p => p.path === 'css')!.message
  assert.match(
    said,
    /^css is \d+, the ceiling is 1000: raise it with limits\.css .* The most is from "Hero" \(\d+\), "Price table" \(\d+\) and "Questions" \(\d+\)\. Blocks with the same style share their rules\.$/,
  )
  assert.equal(heaviest('', [doc.pages[0]!.root], new Map()), '')
})
