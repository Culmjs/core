import assert from 'node:assert/strict'
import { test } from 'node:test'
import { GRAIN } from '../../src/compile/stylesRules.ts'
import {
  forLayout,
  surfaceReset,
  vwToPx,
} from '../../src/compile/surfaceCss.ts'

const css =
  '.a{x:1}@media (max-width: 1024px){.a{x:2}}@media (max-width: 600px){.a{x:3}}'

test('forLayout keeps what is true at the layout width', () => {
  assert.equal(forLayout(css, 'desktop'), '.a{x:1}')
  assert.equal(forLayout(css, 'tablet'), '.a{x:1}.a{x:2}')
  assert.equal(forLayout(css, 'phone'), '.a{x:1}.a{x:2}.a{x:3}')
  assert.equal(
    forLayout(
      '@media (min-width:601px) and (min-height:561px){.a{x:1}}',
      'desktop',
    ),
    '@media (min-height:561px){.a{x:1}}',
  )
  assert.equal(
    forLayout(
      '@supports selector(a){@media (min-width:901px){.a{x:1}}}',
      'phone',
    ),
    '',
  )
  const dark = '@media (prefers-color-scheme: dark){.a{x:1}}'
  assert.equal(forLayout(dark, 'phone'), dark)
  assert.throws(() =>
    forLayout('@media (max-width:600px),(pointer: coarse){.a{x:1}}', 'phone'),
  )
  // a rule the splitter cannot see would be dropped without a word
  assert.throws(() => forLayout('.a{x:1}@layer b;', 'phone'))
})

test('vw becomes pixels of the width, and only in values', () => {
  assert.equal(vwToPx('width:50vw', 800), 'width:400px')
  assert.equal(
    vwToPx(
      'font-size:clamp(16px, calc(16px + 80 * ((100vw - 390px) / 890)), 96px)',
      390,
    ),
    'font-size:clamp(16px, calc(16px + 80 * ((390px - 390px) / 890)), 96px)',
  )
  assert.equal(vwToPx('margin:-5vw 2.5dvw', 1200), 'margin:-60px 30px')
  assert.equal(
    vwToPx('margin:.5vw 1svw 1lvw', 390),
    'margin:1.95px 3.9px 3.9px',
  )
  assert.equal(vwToPx('width:33.333333vw', 390), 'width:130px')
  for (const same of [
    'width:100cqw',
    '.c5vw{x:1}',
    'content:"50vw"',
    'background:url("data:image/svg+xml,<a b=\'50vw\'/>")',
    'background:url(/a/50vw.png)',
    'x:var(--w-5vw)',
    'height:10vh',
  ])
    assert.equal(vwToPx(same, 800), same, same)
  // the grain url holds `)` and quotes of its own
  assert.equal(vwToPx(`${GRAIN};width:50vw`, 800), `${GRAIN};width:400px`)
})

test('the reset names every variable read with a fallback, once, and sets direction', () => {
  assert.equal(
    surfaceReset(['a{x:var(--p,1);y:var(--q)}', 'b:var(--p,2)'], false),
    ':where(.s-site){all:initial;visibility:inherit;pointer-events:inherit;direction:ltr;--p:initial}',
  )
  assert.ok(surfaceReset([], true).includes('direction:rtl'))
})
