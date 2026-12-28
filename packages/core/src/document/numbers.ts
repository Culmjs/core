/**
 * How languages write a number, as a table and not from `Intl`: `Intl` follows the language data of the Node or the browser that runs, so
 * two machines would build two pages (`de-CH` wrote 21’000 in Node 24.11 and 21'000 in 24.24).
 *
 * Source: CLDR 49.0, read through the `Intl` of Node 26.15.1 (ICU 79.1). The row of a language `xx-yy` is what `common/main/xx_YY.xml` says
 * under `<numbers>`, or the file it inherits from: `<symbols>` for the marks, `<percentFormats>`, the standard `<currencyFormats>`, and
 * `<defaultNumberingSystem>` for the digits. `numbers.spec.ts` holds every row to `Intl` where that has CLDR 49, and lists where they differ.
 *
 * Each row: the languages, the decimal mark, the thousands mark, a percentage, an amount of money (`¤` is the sign; after a `;` one below 0,
 * where the minus is not in front of all; a space does not break), the digit 0 where the digits are not 0 to 9, and the decimal and thousands marks of
 * money where they are not those of numbers. `es-mx` is a country, or a script, that does not write as its language does. A language in no
 * row is written as English is, and `culm check` says so.
 */
export const WAYS: readonly (readonly [
  langs: string,
  decimal: string,
  group: string,
  percent: string,
  money: string,
  zero?: number,
  moneyMarks?: string,
])[] = [
  // besides English, those that write a number as it does
  [
    'en ak am bem bm ceb cgg chr cy dav doi ebu fil ga gd gu guz gv haw hi ig ja jmc kam kde ki kln kn ko kw mas mer ml ms mt naq nd nus nyn om or pa pcm rof saq si sn so st te teo th ti tn ug vai vun yo yue zh zu bn-in en-in es-419 es-br es-bz es-cu es-do es-gt es-hn es-mx es-ni es-pa es-pr es-sv es-us',
    '.',
    ',',
    '0%',
    '¤0',
  ],
  ['luy', '.', ',', '0%', '¤0;¤- 0'],
  ['ur', '.', ',', '0٪', '¤0'],
  [
    'ha mai mg mi mn sw ta yi en-mv es-pe ks-deva ku-iq sd-deva sd-in ta-my ta-sg',
    '.',
    ',',
    '0%',
    '¤ 0',
  ],
  [
    'ca da de es fo hr lb mk ro sl en-de en-dk fr-lu fr-ma',
    ',',
    '.',
    '0 %',
    '0 ¤',
  ],
  ['bn', '.', ',', '0%', '0¤', 0x9e6],
  ['as', '.', ',', '0%', '¤ 0', 0x9e6],
  ['mr sa', '.', ',', '0%', '¤0', 0x966],
  ['ne', '.', ',', '0%', '¤ 0', 0x966],
  ['my', '.', ',', '0%', '0 ¤', 0x1040],
  ['dz', '.', ',', '0 %', '¤0', 0xf20],
  ['km', '.', ',', '0%', '0¤'],
  ['ar he en-150', '.', ',', '0%', '0 ¤'],
  ['ckb', '٫', '٬', '0 ٪', '0 ¤', 0x660],
  ['sd', '.', '٬', '0٪', '0 ¤', 0x660],
  ['fa ks ur-in', '٫', '٬', '0٪', '¤0', 0x6f0],
  ['ps fa-af pa-arab pa-pk uz-af uz-arab', '٫', '٬', '0٪', '¤ 0', 0x6f0],
  ['xh', '.', ' ', '0%', '¤0'],
  [
    'az bs el is it sr vi ar-dz ar-ly ar-ma ar-tn en-be en-es en-it en-pl en-ro en-si',
    ',',
    '.',
    '0%',
    '0 ¤',
  ],
  ['fr', ',', '\u202f', '0 %', '0 ¤'],
  ['id su en-id es-bo ms-id', ',', '.', '0%', '¤0'],
  ['lo es-cl es-ec es-ve', ',', '.', '0%', '¤0;¤-0'],
  ['tr', ',', '.', '%0', '¤0'],
  ['ku', ',', '.', '%0', '0 ¤'],
  ['fy', ',', '.', '0%', '¤ 0;¤ 0-'],
  ['jv pt rw es-ar es-co es-uy ms-bn sw-cd', ',', '.', '0%', '¤ 0'],
  ['nl en-nl es-py', ',', '.', '0%', '¤ 0;¤ -0'],
  ['eu', ',', '.', '% 0', '0 ¤'],
  ['af en-za es-cr', ',', ' ', '0%', '¤0'],
  [
    'bg et hu hy ka kk ky lv pl sq tg uk uz en-cz en-ee en-hu en-lt en-lv en-pt en-sk en-ua pt-ao pt-ch pt-cv pt-gq pt-gw pt-lu pt-mo pt-mz pt-pt pt-st pt-tl',
    ',',
    ' ',
    '0%',
    '0 ¤',
  ],
  [
    'be cs fi gl lt nb nn no ru sk sv tk tt en-fi en-no en-se fr-ca',
    ',',
    ' ',
    '0 %',
    '0 ¤',
  ],
  ['eo', ',', '\u202f', '0%', '0\u202f¤'],
  ['rm', ',', '\u202f', '0%', '¤0'],
  ['en-at', ',', '.', '0 %', '¤ 0'],
  ['de-ch en-ch it-ch', '.', "'", '0%', '¤ 0;¤-0'],
  ['en-fr en-ge', ',', '\u202f', '0%', '0 ¤'],
  ['es-gq', ',', '.', '0 %', '¤0'],
  [
    'ar-bh ar-dj ar-eg ar-er ar-il ar-iq ar-jo ar-km ar-kw ar-lb ar-mr ar-om ar-ps ar-qa ar-sa ar-sd ar-so ar-ss ar-sy ar-td ar-ye',
    '٫',
    '٬',
    '0٪',
    '0 ¤',
    0x660,
  ],
  ['de-at', ',', ' ', '0 %', '¤ 0', undefined, ',.'],
  ['de-li', '.', "'", '0%', '¤ 0'],
  ['fr-ch', ',', "'", '0%', '0 ¤', undefined, ".'"],
  ['fr-rw', '.', ',', '0 %', '0 ¤'],
  ['kk-arab kk-cn', '.', ' ', '0%', '0¤'],
]
/** The languages that part the digits by two after the first three: 12,34,567. */
const LAKH = 'as bn dz gu hi ml mr ne or pa sa ta te bn-in en-in'
/** The languages whose minus is a sign of its own and not the hyphen. */
const MINUS = 'et eu fa fi fo hr lt nb nn no sl sv fa-af'

/** The signs of the money most sites count in; any other is written by its code. */
const SIGNS =
  'USD $|EUR €|GBP £|JPY ¥|CNY CN¥|INR ₹|KRW ₩|VND ₫|ILS ₪|PHP ₱|AUD A$|CAD CA$|NZD NZ$|HKD HK$|TWD NT$|MXN MX$|BRL R$'
/**
 * The sign a currency has at home, and the longer one another country's money takes where the short one is the reader's own: a dollar in
 * Canada is US$, and a yen in China JP¥. The first that fits is taken.
 */
const HOME =
  'zh-hant CNY CN¥|zh-hk CNY CN¥|zh-mo CNY CN¥|zh-sg CNY CN¥|zh-tw CNY CN¥|zh CNY ¥|zh JPY JP¥|ug JPY JP¥|kk-cn JPY JP¥|kk-arab JPY JP¥|ar GBP UK£|nus GBP GB£|en-fk GBP GB£|en-gi GBP GB£|en-sh GBP GB£|en-ss GBP GB£|en-au USD USD|es-mx USD USD|es-419 USD USD|ms-bn USD USD|ms-sg USD USD|fr-ca USD $\u00a0US|ur-in PKR PKR|es-bz USD USD|es-ni USD USD|af-na USD USD|pt USD US$|fr-sy GBP £GB|' +
  'zh-tw TWD $|en-ca CAD $|fr-ca CAD $|en-au AUD $|en-nz NZD $|en-sg SGD $|es-mx MXN $|es-ar ARS $|es-co COP $|es-cl CLP $|pl PLN zł|cs CZK Kč|hu HUF Ft|sv SEK kr|nb NOK kr|nn NOK kr|no NOK kr|da DKK kr.|is ISK kr.|uk UAH ₴|ru RUB ₽|tr TRY ₺|ka GEL ₾|kk KZT ₸|az AZN ₼|hy AMD ֏|th THB ฿|id IDR Rp|ms MYR RM|bn BDT ৳|ur PKR Rs|en-za ZAR R|en-ng NGN ₦|en-ke KES Ksh|sw KES Ksh|de-ch EUR EUR|fa IRR ریال|ar-eg EGP ج.م.|ar-sa SAR ر.س.|ar-ae AED د.إ.|ar-ma MAD د.م.'
/** The countries whose own money is written `$` and is not the US dollar. */
const DOLLARS =
  'ag ai ar au bb bm bn bs bz ca cc ck cl co cu cv cx dm do fj gd gy hk jm ki kn ky lc lr mo ms mx na nf nr nu nz pn sb sg sr tk to tt tv tw uy vc ws zw'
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
  const abroad =
    currency === 'USD' && tags.some(t => has(DOLLARS, t.split('-')[1] ?? ''))
  const home = HOME.split('|').find(x =>
    tags.some(t => x.startsWith(`${t} ${currency} `)),
  )
  const sign =
    home ??
    (abroad ? 'US$' : undefined) ??
    SIGNS.split('|').find(x => x.startsWith(`${currency} `)) ??
    currency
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

/** The tag that has a row, the country before the language. */
const known = (tags: string[]) =>
  tags.find(t => WAYS.some(([langs]) => has(langs, t)))

/** Whether the table has the language. */
export const knowsNumbers = (lang: string): boolean => !!known(tagsOf(lang))

/** A number as a language writes it, with a thousands mark from five digits up. The same on every machine. */
export function numberText(
  v: number,
  decimals: number,
  { lang = 'en', rtl, percent, currency, unit }: NumberForm = {},
): string {
  const tags = tagsOf(lang)
  const tag = known(tags) ?? 'en'
  const [, point, comma, share, money, zero, marks] = WAYS.find(([langs]) =>
    has(langs, tag),
  )!
  const [decimal = '', group = ''] = (currency && marks) || [point, comma]
  const space = (s: string) => s.replace(' ', '\u00a0')
  const [whole = '', part] = Math.abs(v).toFixed(decimals).split('.')
  const digits = (
    (whole.length < 5
      ? whole
      : whole.replace(
          has(LAKH, tag) ? /\B(?=(\d{2})*\d{3}$)/g : /\B(?=(\d{3})+$)/g,
          space(group),
        )) + (part ? decimal + part : '')
  ).replace(/\d/g, d => (zero ? String.fromCodePoint(zero + Number(d)) : d))
  const less =
    v < 0 && Number(v.toFixed(decimals)) !== 0
      ? has(MINUS, tag)
        ? '\u2212'
        : '-'
      : ''
  if (percent) return less + space(share).replace('0', () => digits)

  const sign = currency && signOf(currency, tags)
  const write = (minus: string, number: string) => {
    if (!sign) return minus + number + (unit ?? '')
    const [more = '', below] = money.split(';')
    const way = (minus && below) || `-${more}`
    return (
      space(
        way
          // a sign of letters does not touch the digits: CHF 20
          .replace('¤0', /[\p{L}.]$/u.test(sign) ? '¤ 0' : '¤0')
          .replace('0¤', /^\p{L}/u.test(sign) ? '0 ¤' : '0¤'),
      ).replace(/[-0¤]/g, x =>
        x === '-' ? minus : x === '0' ? number : sign,
      ) + (unit ?? '')
    )
  }
  const plain = write(less, digits)
  if (!rtl) return plain
  // with Arabic digits the minus stands at the right, and with any others at the left
  const arabic = zero === 0x660
  // letters turn the text: a minus said after the digits is seen at their left, and one said first at their right
  if (runsLeft(plain)) return arabic ? plain : write('', digits + less)
  const number = arabic ? digits + less : less + digits
  // the sign of money and, with Arabic digits, the unit stand on the side the text runs to
  if (sign && money.startsWith('0')) {
    const room = write('', digits).slice(digits.length).split(sign)[0]!
    return sign + (unit ?? '') + room + number
  }
  if (!unit) return number
  if (!arabic) return plain
  return unit.trimStart() + /^\s*/.exec(unit)![0] + number
}
