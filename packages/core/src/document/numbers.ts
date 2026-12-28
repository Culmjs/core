/**
 * How languages write a number, as a table and not from `Intl`: `Intl` follows the language data of the Node or the browser that runs, so
 * two machines would build two pages (`de-CH` wrote 21’000 in Node 24.11 and 21'000 in 24.24).
 *
 * Source: CLDR 49.0, read through the `Intl` of Node 26.15.1 (ICU 79.1). The row of a language `xx-yy` is what `common/main/xx_YY.xml` says
 * under `<numbers>`, or the file it inherits from: `<symbols>` for the marks, `<percentFormats>`, the standard `<currencyFormats>`, and
 * `<defaultNumberingSystem>` for the digits. `numbers.spec.ts` holds every row to `Intl` where that has CLDR 49, and lists where they differ.
 *
 * Each row: the languages, the decimal mark, the thousands mark, a percentage, an amount of money (`¤` is the sign, a space does not break)
 * and the digit 0 where the digits are not 0 to 9. A language in no row is written as English is, and `culm check` says so.
 */
export const WAYS: readonly (readonly [
  langs: string,
  decimal: string,
  group: string,
  percent: string,
  money: string,
  zero?: number,
])[] = [
  [
    // besides English, those that write a number as it does
    'en ak am bem bm ceb cgg chr cy dav doi ebu fil ga gd gu guz gv haw hi ig ja jmc kam kde ki kln kn ko kw luy mas mer ml ms mt naq nd nus nyn om or pa pcm rof saq si sn so st te teo th ti tn ug vai vun yo yue zh zu',
    '.',
    ',',
    '0%',
    '¤0',
  ],
  ['ur', '.', ',', '0٪', '¤0'],
  ['ha mg mi mn sw yi mai ta es-pe', '.', ',', '0%', '¤ 0'],
  ['bn', '.', ',', '0%', '0¤', 0x9e6],
  ['as', '.', ',', '0%', '¤ 0', 0x9e6],
  ['mr sa', '.', ',', '0%', '¤0', 0x966],
  ['ne', '.', ',', '0%', '¤ 0', 0x966],
  ['my', '.', ',', '0%', '0 ¤', 0x1040],
  ['dz', '.', ',', '0 %', '¤0', 0xf20],
  ['km', '.', ',', '0%', '0¤'],
  ['ar he', '.', ',', '0%', '0 ¤'],
  ['ar-dz ar-ly ar-ma ar-tn', ',', '.', '0%', '0 ¤'],
  [
    'ar-bh ar-eg ar-iq ar-jo ar-kw ar-lb ar-om ar-ps ar-qa ar-sa ar-sd ar-sy ar-ye',
    '٫',
    '٬',
    '0٪',
    '0 ¤',
    0x660,
  ],
  ['ckb', '٫', '٬', '0 ٪', '0 ¤', 0x660],
  ['sd', '.', '٬', '0٪', '0 ¤', 0x660],
  ['fa ks', '٫', '٬', '0٪', '¤0', 0x6f0],
  ['ps pa-pk pa-arab fa-af', '٫', '٬', '0٪', '¤ 0', 0x6f0],
  ['xh', '.', ' ', '0%', '¤0'],
  ['de-ch de-li en-ch it-ch', '.', "'", '0%', '¤ 0'],
  ['fr-ch', ',', "'", '0%', '0 ¤'],
  ['id lo su es-bo es-cl es-ec es-ve', ',', '.', '0%', '¤0'],
  ['tr', ',', '.', '%0', '¤0'],
  ['ku', ',', '.', '%0', '0 ¤'],
  ['fy jv nl pt rw es-ar es-co es-py es-uy', ',', '.', '0%', '¤ 0'],
  ['az bs el is it sr vi', ',', '.', '0%', '0 ¤'],
  ['ca da de es fo hr lb mk ro sl fr-lu fr-ma', ',', '.', '0 %', '0 ¤'],
  ['eu', ',', '.', '% 0', '0 ¤'],
  ['es-419 es-do es-gt es-mx es-us', '.', ',', '0%', '¤0'],
  ['af en-za es-cr', ',', ' ', '0%', '¤0'],
  ['bg et hu hy ka kk ky lv pl sq tg uk uz pt-ao pt-pt', ',', ' ', '0%', '0 ¤'],
  ['be cs fi gl lt nb nn no ru sk sv tk tt fr-ca', ',', ' ', '0 %', '0 ¤'],
  ['de-at', ',', ' ', '0 %', '¤ 0'],
  ['eo', ',', '\u202f', '0%', '0\u202f¤'],
  ['rm', ',', '\u202f', '0%', '¤0'],
  ['fr', ',', '\u202f', '0 %', '0 ¤'],
]
/** The languages that part the digits by two after the first three: 12,34,567. */
const LAKH = 'as bn dz en-in gu hi ml mr ne or pa sa ta te'
/** The languages whose minus is a sign of its own and not the hyphen. */
const MINUS = 'et eu fa fi fo hr lt nb nn no sl sv'

/** The signs of the money most sites count in; any other is written by its code. */
const SIGNS =
  'USD $|EUR €|GBP £|JPY ¥|CNY CN¥|INR ₹|KRW ₩|VND ₫|ILS ₪|PHP ₱|AUD A$|CAD CA$|NZD NZ$|HKD HK$|TWD NT$|MXN MX$|BRL R$'
/** The sign a currency has at home. */
const HOME =
  'zh CNY ¥|zh-tw TWD $|en-ca CAD $|fr-ca CAD $|en-au AUD $|en-nz NZD $|en-sg SGD $|es-mx MXN $|es-ar ARS $|es-co COP $|es-cl CLP $|' +
  'pl PLN zł|cs CZK Kč|hu HUF Ft|sv SEK kr|nb NOK kr|nn NOK kr|no NOK kr|da DKK kr.|is ISK kr.|uk UAH ₴|ru RUB ₽|tr TRY ₺|ka GEL ₾|' +
  'kk KZT ₸|az AZN ₼|hy AMD ֏|th THB ฿|id IDR Rp|ms MYR RM|bn BDT ৳|ur PKR Rs|en-za ZAR R|en-ng NGN ₦|en-ke KES Ksh|sw KES Ksh|' +
  'de-ch EUR EUR|fa IRR ریال|ar-eg EGP ج.م.|ar-sa SAR ر.س.|ar-ae AED د.إ.|ar-ma MAD د.م.'
/** The currencies with no hundredths, and those with thousandths. */
const WHOLE =
  'BIF CLP DJF GNF IRR ISK JPY KMF KRW PYG RWF UGX VND VUV XAF XOF XPF'
const THOUSANDTHS = 'BHD IQD JOD KWD LYD OMR TND'

const has = (list: string, word: string) => list.split(' ').includes(word)

/** `pt-Latn-BR` is looked for as `pt-br`, `pt-latn` and `pt`. */
const tagsOf = (lang: string): string[] => {
  const [first = 'en', ...rest] = lang.toLowerCase().split('-')
  return [...rest.reverse().map(x => `${first}-${x}`), first]
}

const signOf = (currency: string, tags: string[]): string => {
  const home = HOME.split('|').find(x =>
    tags.some(t => x.startsWith(`${t} ${currency} `)),
  )
  const sign =
    home ?? SIGNS.split('|').find(x => x.startsWith(`${currency} `)) ?? currency
  return sign.slice(sign.lastIndexOf(' ') + 1)
}

/** The hundredths or thousandths a price has. */
export const moneyDecimals = (currency: string): number =>
  has(WHOLE, currency) ? 0 : has(THOUSANDTHS, currency) ? 3 : 2

/** Whether a text has Hebrew or Arabic letters. */
export const runsLeft = (s: string): boolean =>
  /(?=\p{L})[\u0590-\u08ff\ufb1d-\ufefc]/u.test(s)

export type NumberForm = {
  /** The page's language. */
  lang?: string
  /**
   * On a right-to-left drawing: the text comes back in the order it is seen from left to right, to be drawn left to right, unless it has
   * Hebrew or Arabic letters (`runsLeft`), which put it in order themselves. Marks and isolates in it would not do: Safari heeds neither
   * in an SVG text, and draws pieces of it over each other.
   */
  rtl?: boolean
  percent?: boolean
  currency?: string
  /** Written after the number as it is. */
  unit?: string
}

const rowOf = (tags: string[]) =>
  tags.map(t => WAYS.find(([langs]) => has(langs, t))).find(r => r)

/** Whether the table has the language. */
export const knowsNumbers = (lang: string): boolean => !!rowOf(tagsOf(lang))

/** A number as a language writes it, with a thousands mark from five digits up. The same on every machine. */
export function numberText(
  v: number,
  decimals: number,
  { lang = 'en', rtl, percent, currency, unit }: NumberForm = {},
): string {
  const tags = tagsOf(lang)
  const [, decimal, group, share, money, zero] = rowOf(tags) ?? WAYS[0]!
  const space = (s: string) => s.replace(' ', '\u00a0')
  const [whole = '', part] = Math.abs(v).toFixed(decimals).split('.')
  const lakh = tags.some(t => has(LAKH, t))
  const digits = (
    (whole.length < 5
      ? whole
      : whole.replace(
          lakh ? /\B(?=(\d{2})*\d{3}$)/g : /\B(?=(\d{3})+$)/g,
          space(group),
        )) + (part ? decimal + part : '')
  ).replace(/\d/g, d => (zero ? String.fromCodePoint(zero + Number(d)) : d))
  const less =
    v < 0 && Number(v.toFixed(decimals)) !== 0
      ? tags.some(x => has(MINUS, x))
        ? '\u2212'
        : '-'
      : ''
  if (percent) return less + space(share).replace('0', () => digits)

  const sign = currency && signOf(currency, tags)
  const [before = '', after = ''] = sign ? space(money).split('0') : []
  // a sign of letters does not touch the digits: CHF 20
  const apart = (letter: RegExp, room: string) =>
    room || (letter.test(sign!) ? '\u00a0' : '')
  let number = before
    ? `${less}${sign}${apart(/[\p{L}.]$/u, before.slice(1))}${digits}`
    : less + digits
  const room = after && apart(/^\p{L}/u, after.slice(0, -1))
  const plain = number + (after ? room + sign : '') + (unit ?? '')
  if (!rtl || runsLeft(plain)) return plain
  // the sign of money and, with Arabic digits, the unit and the minus stand on the side the text runs to
  const arabic = zero === 0x660
  if (arabic && less) number = number.slice(less.length) + less
  if (after) return sign + (unit ?? '') + room + number
  if (!unit || !arabic) return number + (unit ?? '')
  return unit.trimStart() + /^\s*/.exec(unit)![0] + number
}
