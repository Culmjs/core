import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compileFrame, compilePage } from '../../src/compile/index.ts'
import type { Node, SiteDocument } from '../../src/document/index.ts'
import { API_VERSION, createRegistry } from '../../src/registry/index.ts'
import type { Registry } from '../../src/registry/index.ts'
import { validateSite } from '../../src/validate/index.ts'
import { defaultSiteStyles } from '../../src/style/index.ts'
import { LOOK, node, siteWith, text } from '../kit.ts'

const KIT = {
  name: 'k',
  version: 1,
  api: [API_VERSION],
  runs: ['build'],
  trust: 'declarative',
  styles: {
    namespace: 'kit',
    colors: [
      {
        id: 'kit-border',
        name: 'Border',
        value: '#e5e5e5',
        darkValue: '#262626',
      },
    ],
    shadows: [
      {
        id: 'kit-one',
        name: 'One',
        value: {
          x: 0,
          y: 2,
          blur: 4,
          spread: 0,
          color: { style: 'kit-border' },
        },
      },
      {
        id: 'kit-sm',
        name: 'Small',
        value: [
          { x: 0, y: 1, blur: 2, spread: 0, color: '#00000010' },
          { x: 0, y: 0, blur: 0, spread: 1, color: { style: 'kit-border' } },
        ],
      },
    ],
  },
} as const
const withKit = (): Registry => {
  const r = createRegistry()
  r.use(KIT as never)
  return r
}
const boxed = (style: Node['style']): Node => ({
  ...node('b', 'box', [text('t', 'Hi')]),
  style,
})
const css = (doc: SiteDocument, registry: Registry) => {
  const r = compilePage(doc, 'home', { registry })
  assert.ok(r.ok, r.ok ? '' : JSON.stringify(r.problems))
  return r.html
}

test('a node may use a plug-in colour, in light and dark', () => {
  const doc = siteWith([boxed({ base: { bg: { style: 'kit-border' } } })])
  assert.deepEqual(validateSite(doc, withKit()), [])
  const html = css(doc, withKit())
  assert.match(html, /--s-c-kit-border:#e5e5e5/)
  assert.match(html, /\.s-site\.s-scheme-dark\{[^}]*--s-c-kit-border:#262626/)
})

test('a site colour with the same id wins over the plug-in, in light and dark', () => {
  const doc = siteWith([boxed({ base: { bg: { style: 'kit-border' } } })], {
    styles: {
      ...defaultSiteStyles(LOOK),
      colors: [
        {
          id: 'kit-border',
          name: 'Mine',
          value: '#ff0000',
          darkValue: '#00ff00',
        },
      ],
    },
  })
  const html = css(doc, withKit())
  assert.match(html, /--s-c-kit-border:#ff0000/)
  assert.match(html, /\.s-site\.s-scheme-dark\{[^}]*--s-c-kit-border:#00ff00/)
  assert.ok(!html.includes('#e5e5e5') && !html.includes('#262626'))
})

test('without the plug-in, the reference is refused as before', () => {
  const doc = siteWith([boxed({ base: { bg: { style: 'kit-border' } } })])
  const p = validateSite(doc, createRegistry())
  assert.ok(
    p.some(x =>
      /uses a colour style "kit-border" the site does not have/.test(x.message),
    ),
    JSON.stringify(p),
  )
})

test('a site that uses no plug-in style compiles to the same bytes with and without the plug-in registered', () => {
  const doc = siteWith([
    boxed({ base: { bg: 'brand', shadow: 'soft' } as never }),
  ])
  assert.equal(css(doc, withKit()), css(doc, createRegistry()))
})

test('a plug-in shadow list reaches the page and a frame', () => {
  const doc = siteWith([boxed({ base: { shadow: { style: 'kit-sm' } } })])
  assert.deepEqual(validateSite(doc, withKit()), [])
  const html = css(doc, withKit())
  assert.match(
    html,
    /--s-sh-kit-sm:0px 1px 2px 0px #00000010,0px 0px 0px 1px var\(--s-c-kit-border\)/,
  )
  assert.match(html, /--s-c-kit-border:#e5e5e5/)
  const frame = compileFrame(
    {
      node: {
        id: 'sh',
        kind: 'shape',
        name: 'sh',
        slot: {},
        props: {
          geometry: { type: 'rect' },
          fill: 'brand',
          shadow: 'kit-one',
        },
      } as never,
      width: 64,
      height: 64,
      look: LOOK,
      format: 'svg',
    },
    { registry: withKit() },
  )
  assert.ok(frame.ok, frame.ok ? '' : JSON.stringify(frame.problems))
  assert.match(frame.svg!, /drop-shadow\(0px 2px 4px #e5e5e5\)/)
})
