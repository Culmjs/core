import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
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
 * What CLDR 49 says, stored, so that a Node with other data holds the table to it too. `numbers`: five texts (`TEXTS`), then the locales that
 * write them. `signs`: a currency and its sign, then the locales, for seven currencies and every locale.
 * To write it again, for a newer CLDR: `CULM_WRITE_CLDR=1` and this file, on a Node that has it.
 */
const FILE = new URL('./cldr-numbers.json', import.meta.url)
type Stored = {
  cldr: string
  numbers: Record<string, string>
  signs: Record<string, string>
}
const stored = JSON.parse(readFileSync(FILE, 'utf8')) as Stored
// marks of direction are left out: Safari heeds none in a drawing
const seen = (s: string) => s.replace(/[\u200e\u200f\u061c]/g, '')

/** The five texts of a language, by the table and by `Intl`. */
/** Where a yen is JP¥ and CLDR has ¥: its readers may take that for the yuan. And Kurmanji in Iraq, as below. */
const SIGNS_DIFFER = [
  'ku-Latn-IQ USD',
  ...['yue-CN', 'yue-Hans', 'yue-Hans-CN', 'yue-Hant-CN'].map(l => `${l} JPY`),
  ...['zh-HK', 'zh-MO', 'zh-TW', 'zh-Hant', 'zh-Hant-HK', 'zh-Hant-MO'].map(
    l => `${l} JPY`,
  ),
  ...['zh-Hant-MY', 'zh-Hant-TW'].map(l => `${l} JPY`),
].sort()

const TEXTS: {
  v: number
  decimals: number
  form: NumberForm
  options: Intl.NumberFormatOptions
}[] = [
  { v: 1234567.5, decimals: 1, form: {}, options: {} },
  { v: -9999, decimals: 0, form: {}, options: {} },
  {
    v: 33.33,
    decimals: 2,
    form: { percent: true },
    options: { style: 'percent', maximumFractionDigits: 2 },
  },
  ...[12345.5, -12345.5].map(v => ({
    v,
    decimals: 2,
    form: { currency: 'GBP' },
    options: {
      style: 'currency',
      currency: 'GBP',
    } as const,
  })),
]
const byIntl = (lang: string) =>
  TEXTS.map(({ v, form, options }) =>
    seen(
      new Intl.NumberFormat(lang, { useGrouping: 'min2', ...options }).format(
        form.percent ? v / 100 : v,
      ),
    ),
  ).join('|')
const byTable = (lang: string) =>
  TEXTS.map(({ v, decimals, form }) =>
    numberText(v, decimals, { lang, ...form }),
  ).join('|')
const signByIntl = (lang: string, currency: string) =>
  seen(
    new Intl.NumberFormat(lang, { style: 'currency', currency })
      .formatToParts(5)
      .find(p => p.type === 'currency')!.value,
  )
    // the wide yen of a Japanese keyboard is the same sign
    .replace('￥', '¥')
    .replace(/\s/g, '\u00a0')

const cldr = process.versions.cldr
const skip = cldr?.startsWith('49') ? false : `Intl has CLDR ${cldr} here`
if (process.env.CULM_WRITE_CLDR && !skip) {
  const group = (list: [string, string][]) => {
    const by: Record<string, string> = {}
    for (const [k, lang] of list) by[k] = by[k] ? `${by[k]} ${lang}` : lang
    return by
  }
  const words = (o: Record<string, string>) =>
    Object.values(o).flatMap(s => s.split(' '))
  writeFileSync(
    FILE,
    `${JSON.stringify(
      {
        cldr: '49.0',
        numbers: group(words(stored.numbers).map(l => [byIntl(l), l])),
        signs: group(
          Object.entries(stored.signs).flatMap(([k, langs]) => {
            const currency = k.slice(0, 3)
            return langs
              .split(' ')
              .map((l): [string, string] => [
                `${currency} ${signByIntl(l, currency)}`,
                l,
              ])
          }),
        ),
      } satisfies Stored,
      null,
      2,
    )}\n`,
  )
}

test('every language of the table, in every country CLDR 49 has for it, writes a number as CLDR does', () => {
  const differ: string[] = []
  const held = new Set<string>()
  for (const [want, langs] of Object.entries(stored.numbers))
    for (const lang of langs.split(' ')) {
      held.add(lang.toLowerCase())
      if (byTable(lang) !== want)
        differ.push(`${lang}: ${byTable(lang)}, not ${want}`)
    }
  // Sorani and Kurmanji have one code in Iraq, and the table cannot tell the Latin letters there
  assert.deepEqual(
    differ.map(d => d.split(':')[0]),
    ['ku-Latn-IQ'],
    differ.join('\n'),
  )
  assert.ok(held.size > 600)
  // and no row is without a stored text
  for (const lang of WAYS.flatMap(([langs]) => langs.split(' ')))
    assert.ok(held.has(lang), lang)
})

const sign = (lang: string, currency: string) =>
  numberText(5, 0, { lang, currency })
    .replace(/\p{Nd}|^\s|\s$/gu, '')
    .trim()

test('the money of seven currencies has the sign CLDR 49 has for it, in every language and country', () => {
  const differ: string[] = []
  let held = 0
  for (const [k, langs] of Object.entries(stored.signs))
    for (const lang of langs.split(' ')) {
      held++
      if (sign(lang, k.slice(0, 3)) !== k.slice(4))
        differ.push(`${lang} ${k.slice(0, 3)}`)
    }
  assert.deepEqual(differ.sort(), SIGNS_DIFFER)
  assert.ok(held > 7 * 600)
  // a country CLDR has no such language in
  assert.equal(sign('de-CA', 'USD'), 'US$')
  assert.equal(sign('ko-CN', 'JPY'), 'JP¥')
  assert.equal(sign('en-CN', 'JPY'), 'JP¥')
})

/** A text on a right-to-left drawing holds what `Intl` writes, in another order: no sign, minus or digit is lost. */
test('right to left, money keeps its sign, before the number or after it, with a minus and with a unit', () => {
  const letters = (s: string) => [...s.replace(/\s/g, '')].sort().join('')
  const rtl = /^(ar|ckb|fa|he|ks|ps|sd|ug|ur|yi|pa-Arab|uz-Arab|kk-Arab)\b|^en$/
  const langs = [
    ...new Set(Object.values(stored.signs).flatMap(l => l.split(' '))),
  ].filter(l => rtl.test(l) && !/-(Latn|Deva)/.test(l))
  assert.ok(langs.length > 40)
  const signs = Object.entries(stored.signs).flatMap(([k, l]) =>
    l.split(' ').map(lang => [`${lang} ${k.slice(0, 3)}`, k.slice(4)] as const),
  )
  const signOf = new Map(signs)
  for (const lang of langs)
    for (const currency of ['USD', 'EUR', 'GBP', 'JPY', 'CNY', 'CAD', 'AUD'])
      for (const v of [-4321, 4321])
        for (const unit of [undefined, '/kg']) {
          const said = numberText(v, 0, { lang, currency, unit, rtl: true })
          const digits = numberText(Math.abs(v), 0, { lang })
          const minus =
            v < 0 ? /[-\u2212]/.exec(numberText(v, 0, { lang }))![0] : ''
          const why = `${lang} ${currency} ${v} ${unit}: ${said}`
          const yen = currency === 'JPY' && lang.endsWith('CN') ? 'JP¥' : ''
          const want = yen || signOf.get(`${lang} ${currency}`)!
          assert.ok(said.includes(want), why)
          assert.ok(said.includes(digits), why)
          assert.equal(
            letters(said),
            letters(want + digits + minus + (unit ?? '')),
            why,
          )
          if (skip) continue
          const intl = new Intl.NumberFormat(lang, {
            useGrouping: 'min2',
            style: 'currency',
            currency,
            maximumFractionDigits: 0,
          } as Intl.NumberFormatOptions).format(v)
          assert.equal(
            letters(said),
            letters(seen(intl).replace('￥', '¥') + (unit ?? '')),
            why,
          )
        }
})

test('the stored texts are those of `Intl`', { skip }, () => {
  for (const [want, langs] of Object.entries(stored.numbers))
    for (const lang of langs.split(' ')) assert.equal(byIntl(lang), want, lang)
  for (const [k, langs] of Object.entries(stored.signs))
    for (const lang of langs.split(' '))
      assert.equal(signByIntl(lang, k.slice(0, 3)), k.slice(4), `${lang} ${k}`)
})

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
  // letters turn the text round, so the minus is said after the digits to be seen before them; with Arabic digits it stands at their right
  assert.equal(said(-5, { lang: 'fa', unit: ' درجه' }), '۵\u2212 درجه')
  assert.equal(said(-5, { lang: 'he', unit: ' ק״מ' }), '5- ק״מ')
  assert.equal(said(-5, { lang: 'fa', currency: 'IRR' }), 'ریال_۵\u2212')
  assert.equal(said(-5, { lang: 'ar-MA', currency: 'MAD' }), '5-_د.م.')
  assert.equal(said(-5, { lang: 'ar-EG', currency: 'EGP' }), '-٥_ج.م.')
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
