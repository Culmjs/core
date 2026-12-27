import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Look } from '../../src/document/index.ts'
import { checkLook } from '../../src/style/index.ts'
import { mix, siteColors } from '../../src/style/colors.ts'
import {
  badTokens,
  looksDiffer,
  lookCss,
  lookVars,
} from '../../src/style/look.ts'
import { validateSite } from '../../src/validate/index.ts'
import { LOOK, node, sampleRegistry, siteWith } from '../kit.ts'

const darkLook: Look = { ...LOOK, bg: '#101010', ink: '#f0f0f0' }

test('darkBg and darkInk set the dark page colours, darkBrand stays derived', () => {
  const v = lookVars({ ...LOOK, darkBg: '#121110', darkInk: '#f2ede4' })
  assert.equal(v['--s-bg-d'], '#121110')
  assert.equal(v['--s-ink-d'], '#f2ede4')
  assert.equal(v['--s-brand-d'], mix(LOOK.brand, '#ffffff', 0.45))
  assert.equal(
    lookVars({ ...LOOK, darkBrand: '#99bbff' })['--s-brand-d'],
    '#99bbff',
  )
})

test('with no dark token the palette and the CSS are the parent commit, and dark is one object per look', () => {
  assert.deepEqual(siteColors(LOOK).dark, {
    brand: mix('#2255aa', '#ffffff', 0.45),
    ink: '#ecebf0',
    bg: '#16151b',
  })
  // captured from the parent commit (5bc4ad09)
  assert.equal(
    lookCss(LOOK),
    '.s-site{--s-brand-l:#2255aa;--s-ink-l:#111111;--s-bg-l:#ffffff;--s-brand-d:#85a2d0;--s-ink-d:#ecebf0;--s-bg-d:#16151b;--s-head:Georgia, "Times New Roman", serif;--s-body:system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;--s-radius:4px}',
  )
  const c = siteColors(darkLook)
  assert.equal(c.dark, c.light)
})

test('checkLook checks the dark palette the tokens make', () => {
  assert.ok(
    checkLook({ ...LOOK, darkBg: '#ffffff' }).some(m =>
      m.startsWith('In dark, the text colour is too faint on the background: '),
    ),
  )
  assert.deepEqual(
    checkLook({ ...LOOK, darkBg: '#121110', darkInk: '#f2ede4' }),
    [],
  )
})

test('a bad dark token is refused by badTokens, checkLook and validateSite', () => {
  assert.ok(badTokens({ ...LOOK, darkBg: 'red' }).includes('darkBg'))
  assert.ok(
    checkLook({ ...LOOK, darkInk: '#12' } as Look).includes(
      'The darkInk colour is not a six-digit hex colour.',
    ),
  )
  const bad = validateSite(
    {
      ...siteWith([node('b', 'box')]),
      look: { ...LOOK, darkBg: 'red' },
    } as never,
    sampleRegistry(),
  )
  assert.ok(bad.length > 0, JSON.stringify(bad))
  const ok = validateSite(
    { ...siteWith([node('b', 'box')]), look: { ...LOOK, darkBg: '#121110' } },
    sampleRegistry(),
  )
  assert.deepEqual(ok, [])
})

test('looksDiffer sees a dark token', () => {
  assert.equal(looksDiffer(LOOK, { ...LOOK, darkInk: '#eeeeee' }), true)
  assert.equal(looksDiffer(LOOK, { ...LOOK }), false)
})

test('a dark look takes darkBg for dark only', () => {
  const look = { ...darkLook, darkBg: '#000000' as const }
  const c = siteColors(look)
  assert.equal(c.dark.bg, '#000000')
  assert.equal(c.light.bg, '#101010')
  assert.equal(c.dark.ink, '#f0f0f0')
  assert.match(lookCss(look), /\.s-site\{[^}]*--s-bg-d:#000000/)
})
