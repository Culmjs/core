import '../asWritten.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compileFrame, compilePage } from '../../src/compile/index.ts'
import type { Node, SiteDocument } from '../../src/document/index.ts'
import { API_VERSION, createRegistry } from '../../src/registry/index.ts'
import type { Registry } from '../../src/registry/index.ts'
import { validateSite } from '../../src/validate/index.ts'
import { plan } from '../../src/ops/plan.ts'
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

const SLATE = {
  ...LOOK,
  id: 'kit-slate',
  name: 'Slate',
  styles: {
    colors: [
      { id: 'kit-border', value: '#e4e4e7', darkValue: '#27272a' },
      { id: 'kit-ring', value: '#94a3b8', darkValue: '#64748b' },
    ],
  },
} as const
const withKitLooks = (): Registry => {
  const r = createRegistry()
  r.use({
    ...KIT,
    styles: {
      ...KIT.styles,
      colors: [
        ...KIT.styles.colors,
        { id: 'kit-ring', name: 'Ring', value: '#a3a3a3' },
      ],
    },
    looks: [SLATE],
  } as never)
  return r
}
const both = boxed({
  base: { bg: { style: 'kit-border' }, color: { style: 'kit-ring' } },
})

test('a look may carry values for plug-in colours, and they beat the plug-in defaults', () => {
  const doc = siteWith([both], { look: SLATE as never })
  assert.deepEqual(validateSite(doc, withKitLooks()), [])
  const html = css(doc, withKitLooks())
  assert.match(html, /--s-c-kit-border:#e4e4e7/)
  assert.match(html, /\.s-site\.s-scheme-dark\{[^}]*--s-c-kit-border:#27272a/)
  assert.match(html, /--s-c-kit-ring:#94a3b8/)
  assert.ok(!html.includes('#e5e5e5') && !html.includes('#a3a3a3'))
})

test('a site colour still beats the look value, in light and dark', () => {
  const doc = siteWith([both], {
    look: SLATE as never,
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
  const html = css(doc, withKitLooks())
  assert.match(html, /--s-c-kit-border:#ff0000/)
  assert.match(html, /\.s-site\.s-scheme-dark\{[^}]*--s-c-kit-border:#00ff00/)
  assert.ok(!html.includes('#e4e4e7') && !html.includes('#27272a'))
  assert.match(html, /--s-c-kit-ring:#94a3b8/)
})

test('switching the look with setLook changes every plug-in colour at once', () => {
  const registry = withKitLooks()
  const doc = siteWith([both])
  const before = css(doc, registry)
  assert.match(before, /--s-c-kit-border:#e5e5e5/)
  assert.match(before, /--s-c-kit-ring:#a3a3a3/)
  const p = plan(doc, registry, {
    site: 's',
    baseRevision: 0,
    key: 'k',
    ops: [{ op: 'setLook', look: SLATE }] as never,
  })
  assert.ok(p.ok, p.ok ? '' : JSON.stringify(p.problems))
  const after = css(p.doc, registry)
  assert.match(after, /--s-c-kit-border:#e4e4e7/)
  assert.match(after, /--s-c-kit-ring:#94a3b8/)
})

test('a look that names no styles compiles as before, with or without the plug-in', () => {
  const doc = siteWith([both])
  assert.match(css(doc, withKitLooks()), /--s-c-kit-ring:#a3a3a3/)
})

test('a look naming a colour no plug-in declares is refused when a registry is given', () => {
  const look = {
    ...SLATE,
    styles: { colors: [{ id: 'kit-zzz', value: '#94a3b8' }] },
  }
  const msgs = validateSite(
    siteWith([both], { look: look as never }),
    withKitLooks(),
  )
    .map(p => p.message)
    .join('\n')
  assert.match(
    msgs,
    /The look sets "kit-zzz", which no plug-in of this site declares\./,
  )
  const noPlugin = validateSite(
    siteWith([], { look: SLATE as never }),
    createRegistry(),
  )
    .map(p => p.message)
    .join('\n')
  assert.match(
    noPlugin,
    /The look sets "kit-border", which no plug-in of this site declares\./,
  )
  assert.match(noPlugin, /The look sets "kit-ring"/)
})

test('a look shadow naming a colour that is not there is refused', () => {
  const look = {
    ...SLATE,
    styles: {
      shadows: [
        {
          id: 'kit-sm',
          value: { x: 0, y: 1, blur: 2, spread: 0, color: { style: 'nope' } },
        },
      ],
    },
  }
  const msgs = validateSite(
    siteWith([], { look: look as never }),
    withKitLooks(),
  )
    .map(p => p.message)
    .join('\n')
  assert.doesNotMatch(msgs, /no plug-in of this site declares/)
  assert.match(msgs, /colour style "nope" the site does not have/)
})

test('a look shadow naming a plug-in colour is accepted and reaches the page; a malformed site colour does not hide the precise problem', () => {
  const look = {
    ...SLATE,
    styles: {
      shadows: [
        {
          id: 'kit-one',
          value: {
            x: 0,
            y: 3,
            blur: 5,
            spread: 0,
            color: { style: 'kit-border' },
          },
        },
      ],
    },
  }
  const doc = siteWith([boxed({ base: { shadow: { style: 'kit-one' } } })], {
    look: look as never,
  })
  assert.deepEqual(validateSite(doc, withKitLooks()), [])
  assert.match(
    css(doc, withKitLooks()),
    /--s-sh-kit-one:0px 3px 5px 0px var\(--s-c-kit-border\)/,
  )
  const broken = siteWith([], {
    look: look as never,
    styles: { ...defaultSiteStyles(LOOK), colors: [null] } as never,
  })
  const msgs = validateSite(broken, withKitLooks()).map(p => p.message)
  assert.ok(
    msgs.some(m => /styles\.colors\[0\] needs an id/.test(m)),
    JSON.stringify(msgs),
  )
  assert.ok(!msgs.includes('The document could not be checked.'))
})

test('site shadows and text styles may reference a plug-in colour across validate and compile', () => {
  const reg = withKit()
  const base = defaultSiteStyles(LOOK)
  const styles = {
    ...base,
    shadows: [
      {
        id: 'card',
        name: 'Card',
        value: {
          x: 0,
          y: 2,
          blur: 6,
          spread: 0,
          color: { style: 'kit-border' },
        },
      },
    ],
    text: [
      {
        id: 'caption',
        name: 'Caption',
        decl: {
          size: 14,
          lineHeight: 1.4,
          color: { style: 'kit-border' },
        },
      },
    ],
  }
  const doc = siteWith(
    [
      boxed({ base: { shadow: { style: 'card' } } }),
      {
        id: 't1',
        kind: 'text',
        name: 't1',
        slot: {},
        props: { level: 'p', runs: [{ text: 'Note' }], textStyle: 'caption' },
      },
    ],
    { styles },
  )
  assert.deepEqual(validateSite(doc, reg), [])
  const out = css(doc, reg)
  assert.match(out, /--s-c-kit-border:#e5e5e5/)
  assert.match(out, /--s-sh-card:0px 2px 6px 0px var\(--s-c-kit-border\)/)
  assert.match(out, /color:var\(--s-c-kit-border\)/)
})
