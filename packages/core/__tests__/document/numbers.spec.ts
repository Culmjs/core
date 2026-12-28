import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { numberText, type NumberForm } from '../../src/document/numbers.ts'

const n = (v: number, decimals: number, f: NumberForm = {}) =>
  numberText(v, decimals, f).replaceAll('\u00a0', '_')

test('a number is written as its language writes it', () => {
  const cases: [string, string, string, string, string][] = [
    // language, 1234567.5, -9999, 33.33%, 21000 euros
    ['en', '1,234,567.5', '-9999', '33.33%', '€21,000'],
    ['en-GB', '1,234,567.5', '-9999', '33.33%', '€21,000'],
    ['de', '1.234.567,5', '-9999', '33,33_%', '21.000_€'],
    ['de-CH', "1'234'567.5", '-9999', '33.33%', "€_21'000"],
    ['fr', '1\u202f234\u202f567,5', '-9999', '33,33_%', '21\u202f000_€'],
    ['sv', '1_234_567,5', '\u22129999', '33,33_%', '21_000_€'],
    ['tr', '1.234.567,5', '-9999', '%33,33', '€21.000'],
    ['pt-BR', '1.234.567,5', '-9999', '33,33%', '€_21.000'],
    ['pt-PT', '1_234_567,5', '-9999', '33,33%', '21_000_€'],
    ['hi', '12,34,567.5', '-9999', '33.33%', '€21,000'],
    ['fa', '۱٬۲۳۴٬۵۶۷٫۵', '\u2212۹۹۹۹', '۳۳٫۳۳٪', '€۲۱٬۰۰۰'],
    ['ar', '1,234,567.5', '-9999', '33.33%', '21,000_€'],
    ['ar-EG', '١٬٢٣٤٬٥٦٧٫٥', '-٩٩٩٩', '٣٣٫٣٣٪', '٢١٬٠٠٠_€'],
    ['sr-Latn-RS', '1.234.567,5', '-9999', '33,33%', '21.000_€'],
    // a language with no row, and a code that is no language
    ['tlh', '1,234,567.5', '-9999', '33.33%', '€21,000'],
    ['en-a-b', '1,234,567.5', '-9999', '33.33%', '€21,000'],
  ]
  for (const [lang, big, less, share, euros] of cases) {
    assert.equal(n(1234567.5, 1, { lang }), big, lang)
    assert.equal(n(-9999, 0, { lang }), less, lang)
    assert.equal(n(33.33, 2, { lang, percent: true }), share, lang)
    assert.equal(n(21000, 0, { lang, currency: 'EUR' }), euros, lang)
  }
})

test('a currency has its own sign at home, and its code where no sign is known', () => {
  const money = (currency: string, lang: string) => n(20, 0, { currency, lang })
  assert.equal(money('CAD', 'en'), 'CA$20')
  assert.equal(money('CAD', 'en-CA'), '$20')
  assert.equal(money('PLN', 'pl'), '20_zł')
  assert.equal(money('CHF', 'en'), 'CHF_20')
  assert.equal(money('IRR', 'fa'), 'ریال_۲۰')
  assert.equal(n(-5, 0, { currency: 'GBP' }), '-£5')
})

test('right to left, marks that are not seen keep the sign and the unit in place, and a plain number has none', () => {
  const rtl = true
  assert.equal(n(20, 0, { rtl }), '20')
  assert.equal(n(-5, 0, { rtl }), '\u200e-5')
  assert.equal(n(-5, 0, { rtl, lang: 'ar-EG' }), '\u061c-٥')
  assert.equal(n(5, 0, { rtl, unit: ' °C' }), '5\u200e °C\u200e')
  assert.equal(
    n(5, 0, { rtl, lang: 'he', currency: 'ILS' }),
    '5\u200f_\u200e₪\u200e',
  )
})

test('the machine that builds has no say in a number', () => {
  const file = new URL('../../src/document/numbers.ts', import.meta.url)
  const code = readFileSync(file, 'utf8').replace(/\/\*[^]*?\*\//g, '')
  assert.doesNotMatch(code, /\bIntl\b|toLocale/)
  const said = (env: Record<string, string>) =>
    execFileSync(
      process.execPath,
      [
        '--conditions=@culmjs/source',
        '--import',
        'tsx',
        '--input-type=module',
        '-e',
        `import { numberText } from ${JSON.stringify(file.href)};
        console.log(['en', 'fa', 'de-CH', 'bn'].map(lang => numberText(-21000.5, 1, { lang, currency: 'GBP' })).join())`,
      ],
      { encoding: 'utf8', env: { ...process.env, ...env } },
    )
  assert.equal(
    said({ LC_ALL: 'de_DE.UTF-8', LANG: 'de_DE.UTF-8', TZ: 'Asia/Tehran' }),
    said({ LC_ALL: 'C', LANG: 'C', TZ: 'UTC' }),
  )
})
