// `textFill` in the compiled CSS: one shared rule for the blocks with no fill of their own, another for those with one.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compilePage, compileSurface } from '../../src/compile/index.ts'
import type { Node, Style } from '../../src/index.ts'
import { n, PROFILE, surfaceDoc, surfaceRegistry } from '../surfaceKit.ts'
import { sampleRegistry, siteWith } from '../kit.ts'
import { defaultSiteStyles } from '../../src/style/siteStyles.ts'

const FILL = { from: '#ff0000', to: '#0000ff', angle: 90 }
const TF = '--s-tf:linear-gradient(90deg,#ff0000,#0000ff)'
const flat = (c: string) => ({
  angle: 0,
  stops: [
    { color: c, at: 0 },
    { color: c, at: 100 },
  ],
})
const button = (id: string, style: object): Node =>
  n(id, 'button', { props: { label: 'Go' }, style: style as Style })
const page = (nodes: Node[]) => {
  const r = compilePage(siteWith(nodes), 'home', {
    registry: sampleRegistry(),
    mode: 'live',
    links: { page: s => s, file: id => `/assets/${id}.png` },
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r.css
}
const CLIPS =
  '@supports ((-webkit-background-clip:text) or (background-clip:text))'
const bare = (c: string) =>
  `${CLIPS}{@media (forced-colors:none){${c}{background-image:var(--s-tf);-webkit-background-clip:text;background-clip:text;color:transparent;-webkit-text-fill-color:transparent}}}`
const boxed = (c: string) =>
  `${c}{background-image:var(--s-fi,none);background-clip:var(--s-bc,border-box)}@media (forced-colors:none){${c}{-webkit-text-fill-color:var(--s-tc,currentcolor)}}${CLIPS} and (not (-moz-appearance:none)){@media (forced-colors:none){${c}{background-image:var(--s-tf),var(--s-fi,none);-webkit-background-clip:text,var(--s-bc,border-box);background-clip:text,var(--s-bc,border-box);-webkit-text-fill-color:transparent}}}`

test('a textFill with no fill beside it is written as in beta.9', () => {
  const css = page([button('a', { base: { textFill: FILL, color: 'ink' } })])
  const c = /(\.[\w-]+)\{[^}]*--s-tf:/.exec(css)![1]!
  assert.ok(css.includes(bare(c)))
  assert.doesNotMatch(css, /--s-fi|--s-bc/)
})

test('a fill on any layer puts the block in the rule that keeps it, under the gradient', () => {
  for (const style of [
    { base: { textFill: FILL, bg: '#ffff00' } },
    { base: { textFill: FILL }, hover: { bg: '#ffff00' } },
    { base: { textFill: FILL }, dark: { gradient: flat('#ffff00') } },
    { base: { textFill: FILL }, phone: { bgImage: 'hero' } },
    { base: { textFill: FILL, bgClip: 'padding' } },
  ]) {
    const css = page([button('a', style)])
    const c = /(\.[\w-]+)\{[^}]*--s-tf:/.exec(css)![1]!
    assert.ok(css.includes(boxed(c)), css)
    assert.ok(!css.includes(bare(c)))
  }
})

test('a picture and a clip of any layer are handed to the shared rule, so no layer takes the gradient off the letters', () => {
  const css = page([
    n('q', 'box', {
      style: { base: { queryWidth: true } },
      children: [
        button('a', {
          base: { textFill: FILL, bgImage: 'hero', bgClip: 'padding' },
          hover: { gradient: flat('#00ff00') },
          dark: { gradient: flat('#111111') },
          phone: { gradient: flat('#222222') },
          atWidth: [{ min: 400, decl: { gradient: flat('#333333') } }],
        }),
      ],
    }),
  ])
  assert.match(
    css,
    /--s-fi:url\("[^"]*hero[^"]*"\);background-size:cover;--s-bc:padding-box/,
  )
  assert.ok(css.includes(TF))
  for (const c of ['#00ff00', '#111111', '#222222', '#333333'])
    assert.ok(css.includes(`--s-fi:linear-gradient(0deg,${c} 0%`), c)
  // the only background-image and background-clip of the block are the shared rule's
  const cls = /(\.[\w-]+)\{[^}]*--s-tf:/.exec(css)![1]!
  const own = css.replace(boxed(cls), '')
  for (const m of own.matchAll(/([^{}]*)\{([^{}]*)\}/g))
    if (m[1]!.includes(cls))
      assert.doesNotMatch(m[2]!, /background-(image|clip):/, m[0])
})

test('each layer hands over the colour of plain letters, and a block with a base colour writes none', () => {
  const css = page([
    button('a', {
      base: { textFill: FILL, bg: 'ink' },
      dark: { textFill: { ...FILL, from: '#00ff00' } },
      hover: { color: '#123456' },
      phone: { textFill: { ...FILL, from: '#ffffff00' } },
    }),
  ])
  assert.deepEqual(
    [...new Set([...css.matchAll(/--s-tc:([^;}]+)/g)].map(m => m[1]))].sort(),
    ['#0000ff', '#00ff00', '#ff0000', 'currentcolor'],
  )
  assert.doesNotMatch(
    page([button('a', { base: { textFill: FILL, bg: 'ink', color: 'bg' } })]),
    /--s-tc:/,
  )
})

test('a colour that a site text style brings is not the colour chosen for this fill', () => {
  const doc = siteWith([
    n('a', 'text', {
      props: { level: 'p', runs: [{ text: 'Go' }], textStyle: 'body' },
      style: { base: { textFill: FILL, bg: '#111827' } } as Style,
    }),
  ])
  const styles = defaultSiteStyles(doc.look)
  assert.ok(styles.text.find(t => t.id === 'body')!.decl.color !== undefined)
  const r = compilePage({ ...doc, styles }, 'home', {
    registry: sampleRegistry(),
    mode: 'live',
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  assert.match(r.css, /--s-tc:#ff0000/)
})

test('a surface writes the same rule', () => {
  const r = compileSurface(
    surfaceDoc(button('s', { base: { textFill: FILL, bg: '#ffff00' } })),
    { registry: surfaceRegistry(), profile: PROFILE } as never,
  ) as unknown as { ok: boolean; css: string }
  assert.ok(r.ok, JSON.stringify(r))
  assert.match(r.css, /background-image:var\(--s-tf\),var\(--s-fi,none\)/)
})
