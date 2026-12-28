import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  WAYS,
  knowsNumbers,
  numberText,
  type NumberForm,
} from '../../src/document/numbers.ts'

const n = (v: number, decimals: number, f: NumberForm = {}) =>
  numberText(v, decimals, f).replaceAll('\u00a0', '_')

test('a number is written as its language writes it', () => {
  const cases: [string, string, string, string, string][] = [
    // language, 1234567.5, -9999, 33.33%, 21000 euros
    ['en', '1,234,567.5', '-9999', '33.33%', '€21,000'],
    ['en-GB', '1,234,567.5', '-9999', '33.33%', '€21,000'],
    ['de', '1.234.567,5', '-9999', '33,33_%', '21.000_€'],
    ['de-CH', "1'234'567.5", '-9999', '33.33%', "EUR_21'000"],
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

/**
 * Where the table is not what `Intl` of CLDR 49 says. Punjabi in Arabic letters parts the digits by three, and the table by two after the
 * first three, as for the rest of Punjabi. Austria writes money with a point (€ 21.000) and Swiss English as other
 * English (€21,000), and the table has one thousands mark for a language.
 */
const DIFFER = ['pa-pk number', 'pa-arab number', 'en-ch money', 'de-at money']

const cldr = process.versions.cldr
test(
  'every row of the table is what CLDR 49 says',
  { skip: cldr?.startsWith('49') ? false : `Intl has CLDR ${cldr} here` },
  () => {
    // marks of direction are left out: Safari heeds none in a drawing
    const seen = (s: string) => s.replace(/[\u200e\u200f\u061c]/g, '')
    const differ: string[] = []
    for (const lang of WAYS.flatMap(([langs]) => langs.split(' '))) {
      const same = (
        what: string,
        ours: string,
        options: Intl.NumberFormatOptions,
        v: number,
      ) => {
        const theirs = seen(
          new Intl.NumberFormat(lang, {
            useGrouping: 'min2',
            ...options,
          }).format(v),
        )
        if (ours !== theirs) differ.push(`${lang} ${what}`)
      }
      // `Intl` falls back to the machine's language for one it does not have, which would compare nothing
      assert.deepEqual(Intl.NumberFormat.supportedLocalesOf(lang).length, 1)
      const f = { lang }
      same('number', numberText(1234567.5, 1, f), {}, 1234567.5)
      same('minus', numberText(-9999, 0, f), {}, -9999)
      same(
        'percent',
        numberText(33.33, 2, { lang, percent: true }),
        { style: 'percent', maximumFractionDigits: 2 },
        0.3333,
      )
      same(
        'money',
        numberText(21000, 0, { lang, currency: 'EUR' }),
        {
          style: 'currency',
          currency: 'EUR',
          currencyDisplay: 'narrowSymbol',
          maximumFractionDigits: 0,
        },
        21000,
      )
    }
    assert.deepEqual(differ, DIFFER)
  },
)

test('a language is in the table by its own code or by that of its country', () => {
  for (const lang of ['en', 'pt-Latn-BR', 'zh-TW', 'ja', 'fa-AF', 'ur'])
    assert.ok(knowsNumbers(lang), lang)
  for (const lang of ['wo', 'br-FR', 'tlh', '']) assert.ok(!knowsNumbers(lang))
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

test('right to left, a text comes in the order it is seen, and one with Arabic or Hebrew letters as it is said', () => {
  const said = (v: number, f: NumberForm) => n(v, 0, { rtl: true, ...f })
  assert.equal(said(20, { lang: 'fa' }), '۲۰')
  assert.equal(said(-5, { lang: 'he' }), '-5')
  assert.equal(said(-5, { lang: 'ar-EG' }), '٥-')
  assert.equal(said(-5, { lang: 'fa', unit: ' °C' }), '\u2212۵ °C')
  assert.equal(said(-5, { lang: 'ar-EG', unit: ' °C' }), '°C ٥-')
  assert.equal(said(-5, { lang: 'he', currency: 'ILS' }), '₪_-5')
  assert.equal(said(5, { lang: 'he', currency: 'ILS', unit: '/kg' }), '₪/kg_5')
  assert.equal(said(5, { lang: 'fa', unit: ' درجه' }), '۵ درجه')
  assert.equal(said(5, { lang: 'ar-EG', currency: 'EGP' }), '٥_ج.م.')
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
