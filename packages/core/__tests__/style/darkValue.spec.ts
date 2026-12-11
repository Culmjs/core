import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Look, SiteStyles } from '../../src/document/index.ts'
import { compileFrame } from '../../src/index.ts'
import { defaultSiteStyles } from '../../src/style/index.ts'
import { darkOf } from '../../src/style/colors.ts'
import { lookCss } from '../../src/style/look.ts'
import { validateSite } from '../../src/validate/index.ts'
import * as ops from '../../src/ops/site.ts'
import type { OpResult } from '../../src/ops/types.ts'
import { LOOK, node, sampleRegistry, siteWith } from '../kit.ts'

const BODY = '.x{background-color:var(--s-c-paper)}'
const withColor = (look: Look, c: object): SiteStyles =>
  ({
    ...defaultSiteStyles(look),
    colors: [{ id: 'paper', name: 'Paper', value: '#efe8da', ...c }],
  }) as SiteStyles
const css = (look: Look, c: object) => lookCss(look, withColor(look, c), BODY)
const darkLook: Look = { ...LOOK, bg: '#101010', ink: '#f0f0f0' }

test('a darkValue is written in both dark rules, the value in light', () => {
  const out = css(LOOK, { darkValue: '#231b16' })
  assert.match(out, /\.s-site\{[^}]*--s-c-paper:#efe8da/)
  assert.match(out, /\.s-site\.s-scheme-dark\{[^}]*--s-c-paper:#231b16/)
  assert.match(
    out,
    /prefers-color-scheme: dark\)\{\.s-site\.s-scheme-auto\{[^}]*--s-c-paper:#231b16/,
  )
})

test('without a darkValue the dark entry is the beta.3 lightening', () => {
  assert.equal(darkOf(LOOK, '#efe8da'), '#f6f2eb')
  // captured from the beta.3 parent (56fcea1): a colour without darkValue is byte-equal
  assert.equal(
    css(LOOK, {}),
    '.s-site{--s-brand-l:#2255aa;--s-ink-l:#111111;--s-bg-l:#ffffff;--s-brand-d:#85a2d0;--s-ink-d:#ecebf0;--s-bg-d:#16151b;--s-head:Georgia, "Times New Roman", serif;--s-body:system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;--s-radius:4px;--s-c-paper:#efe8da}.s-site.s-scheme-dark{--s-c-paper:#f6f2eb}@media (prefers-color-scheme: dark){.s-site.s-scheme-auto{--s-c-paper:#f6f2eb}}',
  )
})

test('on a dark look a darkValue is written, and none means no dark entry', () => {
  assert.match(
    css(darkLook, { darkValue: '#202020' }),
    /s-scheme-dark\{[^}]*--s-c-paper:#202020/,
  )
  assert.doesNotMatch(css(darkLook, {}), /s-scheme-dark/)
})

test('a darkValue equal to the value writes no dark entry', () => {
  assert.doesNotMatch(css(LOOK, { darkValue: '#EFE8DA' }), /s-scheme-dark/)
  assert.doesNotMatch(css(darkLook, { darkValue: '#EFE8DA' }), /s-scheme-dark/)
})

test('a darkValue that is not a hex colour is never written', () => {
  assert.doesNotMatch(css(LOOK, { darkValue: 'red;}*{x:y' }), /red/)
})

test('validateSite refuses a bad darkValue and an unknown entry key', () => {
  const reg = sampleRegistry()
  const doc = (c: object) => ({
    ...siteWith([node('b', 'box')]),
    styles: withColor(LOOK, c),
  })
  const bad = validateSite(doc({ darkValue: '#12' }), reg)
  assert.ok(
    bad.some(
      p =>
        p.path === 'styles' &&
        p.message.includes(
          'styles.colors "paper" darkValue must be #rrggbb or #rrggbbaa',
        ),
    ),
    JSON.stringify(bad),
  )
  assert.deepEqual(validateSite(doc({ darkValue: '#231b16' }), reg), [])
  const unknown = validateSite(doc({ darkVal: '#231b16' }), reg)
  assert.ok(
    unknown.some(
      p =>
        p.path === 'styles.colors.0.darkVal' && p.code === 'INVALID_DOCUMENT',
    ),
    JSON.stringify(unknown),
  )
})

test('setSiteStyles keeps a darkValue and a following compile uses it', () => {
  const reg = sampleRegistry()
  const r = (
    ops.setSiteStyles as (d: unknown, r: unknown, o: object) => OpResult
  )(siteWith([node('b', 'box')]), reg, {
    op: 'setSiteStyles',
    styles: { colors: withColor(LOOK, { darkValue: '#231b16' }).colors },
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  assert.equal(r.doc!.styles!.colors[0]!.darkValue, '#231b16')
  assert.match(
    lookCss(LOOK, r.doc!.styles!, BODY),
    /s-scheme-dark\{[^}]*--s-c-paper:#231b16/,
  )
})

test('compileFrame in dark resolves a site colour to its darkValue', () => {
  const n = node('f', 'box')
  const frame = (dark: boolean) =>
    compileFrame(
      {
        node: { ...n, style: { base: { bg: { style: 'paper' } } } } as never,
        width: 100,
        height: 100,
        look: LOOK,
        styles: withColor(LOOK, { darkValue: '#231b16' }),
        dark,
      },
      { registry: sampleRegistry() },
    )
  const d = frame(true)
  assert.ok(d.ok, JSON.stringify(d))
  assert.match(d.html!, /--s-c-paper:#231b16/)
  const l = frame(false)
  assert.ok(l.ok && /--s-c-paper:#efe8da/.test(l.html!))
})
