import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Look } from '../../src/document/index.ts'
import { checkSiteStyles, defaultSiteStyles } from '../../src/style/index.ts'
import { compilePage } from '../../src/compile/index.ts'
import { lookCss } from '../../src/style/look.ts'
import { sampleRegistry, siteWith, text } from '../kit.ts'

const look: Look = {
  id: 'look',
  name: 'Look',
  family: 'Minimal',
  brand: '#2244aa',
  ink: '#111111',
  bg: '#ffffff',
  headingFont: 'sys:serif',
  bodyFont: 'sys:sans',
  corners: 6,
  dark: 'auto',
}
const l1 = { x: 0, y: 1, blur: 3, spread: 0, color: '#0000001a' }
const l2 = { x: 0, y: 1, blur: 2, spread: -1, color: '#0000001a' }
const withShadow = (value: unknown) => ({
  ...defaultSiteStyles(look),
  shadows: [{ id: 'sm', name: 'Sm', value }],
})

test('a site shadow may be a list of layers, and its variable holds them all', () => {
  const r = checkSiteStyles(withShadow([l1, l2]))
  assert.deepEqual(r.problems, [])
  assert.deepEqual(r.styles?.shadows[0]?.value, [l1, l2])
  assert.match(
    lookCss(look, r.styles, '.x{box-shadow:var(--s-sh-sm)}'),
    /--s-sh-sm:0px 1px 3px 0px #0000001a,0px 1px 2px -1px #0000001a[;}]/,
  )
})

test('a site shadow list is 1 to 4 layers of written-out layers only', () => {
  for (const v of [
    [],
    Array(5).fill(l1),
    [l1, { style: 'soft' }],
    [l1, 'soft'],
    [l1, { ...l2, color: { style: 'gone' } }],
    { style: 'soft' },
  ])
    assert.equal(
      checkSiteStyles(withShadow(v)).problems.length,
      1,
      JSON.stringify(v),
    )
  assert.deepEqual(checkSiteStyles(withShadow(Array(4).fill(l1))).problems, [])
})

test('a site shadow layer may use a site colour the site has', () => {
  const s = {
    ...withShadow([{ ...l1, color: { style: 'ring' } }, l2]),
    colors: [{ id: 'ring', name: 'Ring', value: '#a1a1a1' }],
  }
  assert.deepEqual(checkSiteStyles(s).problems, [])
})

test('checkSiteStyles accepts extraColors in site shadows and site text styles, and rejects them without extraColors', () => {
  const s = {
    ...withShadow([{ ...l1, color: { style: 'kit-ring' } }, l2]),
    text: [
      { id: 'accent', name: 'Accent', decl: { color: { style: 'kit-ring' } } },
    ],
  }
  assert.equal(checkSiteStyles(s).problems.length, 2)
  const ok = checkSiteStyles(s, new Set(['kit-ring']))
  assert.deepEqual(ok.problems, [])
  assert.equal(ok.styles?.shadows.length, 1)
  assert.equal(ok.styles?.text.length, 1)
})

test('checkSiteStyles rejects sparse arrays in colors, text, and shadows', () => {
  const sparse = new Array(2)
  sparse[0] = { id: 'ring', name: 'Ring', value: '#a1a1a1' }
  const r = checkSiteStyles({ ...defaultSiteStyles(look), colors: sparse })
  assert.equal(r.problems.length, 1)
  assert.equal(r.styles, undefined)
})

test('styles.links: a colour, a line and a hover pass; a site whose links look like words is refused', () => {
  const look = { headingFont: 'sys:sans' } as Look
  const said = (links: unknown) =>
    checkSiteStyles({ ...defaultSiteStyles(look), links }).problems.join()
  const good = { color: { style: 'x' }, hover: { underline: false } }
  assert.deepEqual(
    checkSiteStyles({ ...defaultSiteStyles(look), links: good }, new Set(['x']))
      .styles?.links,
    good,
  )
  assert.match(said(good), /^styles\.links has a value that is not allowed/)
  assert.match(said({}), /^styles\.links has a value/)
  assert.match(said({ hover: { bg: 'ink' } }), /^styles\.links has a value/)
  assert.match(
    said({ color: 'inherit', underline: false }),
    /^With no colour and no line of their own/,
  )
})

test('a text style takes fluidSize to 600 px, a size of the block wins over it, and textRange.displayMax goes to 600', () => {
  const look = { headingFont: 'sys:sans' } as Look
  const base = defaultSiteStyles(look)
  const styles = {
    ...base,
    text: [
      ...base.text,
      { id: 'hero', name: 'Hero', decl: { fluidSize: { min: 48, max: 600 } } },
    ],
    textRange: { min: 11, max: 96, displayMax: 600 },
  }
  assert.deepEqual(checkSiteStyles(styles).problems, [])
  assert.match(
    checkSiteStyles({
      ...styles,
      textRange: { min: 11, max: 96, displayMax: 601 },
    }).problems.join(),
    /from max to 600/,
  )
  const cssOf = (own: object) =>
    compilePage(
      siteWith(
        [
          {
            ...text('t', 'Undertow', {
              props: {
                level: 'h1',
                textStyle: 'hero',
                runs: [{ text: 'Undertow' }],
              },
            } as never),
            style: { base: own },
          },
        ],
        // a named text style stays under `max`, so the page has no range
        { styles: { ...styles, textRange: undefined } } as never,
      ),
      'home',
      { registry: sampleRegistry(), mode: 'live' },
    )
  const css = (own: object) => {
    const r = cssOf(own)
    assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
    return r.css
  }
  assert.match(css({}), /font-size:clamp\(48px,[^;]*600px\)/)
  assert.doesNotMatch(css({ size: 30 }), /600px/)
  assert.match(css({ size: 30 }), /font-size:30px/)
})
