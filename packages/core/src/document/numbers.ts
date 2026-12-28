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

/**
 * The signs of the money most sites count in, from CLDR 49 too: the one most languages write, then others and who writes them. A dollar is
 * `US$` to most, so that nobody takes it for their own. `en-001` is the English of every country not named.
 */
const SIGNS: Record<string, [string, ...[string, string][]]> = {
  USD: [
    'US$',
    [
      '$',
      'be bn-in chr de doi el en en-ae en-as en-bi en-gu en-in en-jp en-mh en-mp en-ph en-pr en-um en-us en-vi es-ec es-pr es-sv es-us et fa fi fil ga gd gl ha haw he hi hy ig ja kk km kn ks ku lb lv mai ml mn mr nl-bq or ps rm ru sd-deva sd-in sl su sw-ke ta te tg tr tt ug ur xh yo zu',
    ],
    ['US $', 'ceb'],
    [
      'USD',
      'af af-na bs ca da en-au eo es-419 es-bo es-br es-bz es-cr es-gt es-hn es-mx es-ni es-pa es-pe es-py es-ve hr hu is it ky lt ms ms-bn ms-sg nb nn no pl ro sk uk',
    ],
    ['$US', 'fr'],
    ['щ.д.', 'bg'],
    ['US$', 'bs-cyrl en-001 kk-arab kk-cn ku-iq'],
    ['$ US', 'fr-ca'],
  ],
  EUR: [
    '€',
    [
      'EUR',
      'de-ch de-li en-au es-419 es-ar es-bo es-br es-bz es-cl es-co es-cr es-cu es-do es-ec es-gt es-hn es-mx es-ni es-pa es-pe es-pr es-py es-sv es-us es-uy es-ve hu is ro tk uk',
    ],
  ],
  GBP: [
    '£',
    ['GB£', 'ar-ss en-fk en-gi en-mt en-sh en-ss nus'],
    ['GBP', 'bg bs en-au eo es hr hu is ky lt mk nn pl ro sk sl sv tk uk'],
    ['UK£', 'ar'],
    ['£GB', 'fr'],
    ['£', 'bs-cyrl fr-ca'],
  ],
  JPY: [
    'JP¥',
    [
      '¥',
      'be bs ca de doi en en-ae en-as en-bi en-gu en-jp en-mh en-mp en-ph en-pr en-um en-us en-vi es-us et fa fi fil fr-ca ga ha he hu ig ja ks lb lv mi ml or ru sd-deva sd-in sl sr su ta th tr uk vi xh yue',
    ],
    ['JPY', 'bg en-au eo es fr hr it ka lt mk nb nn no pl ro sk sv ti'],
    ['JP¥', 'en-001 ks-deva yue-hans'],
  ],
  CNY: [
    'CN¥',
    ['元', 'ja'],
    [
      'CNY',
      'bg bs ca en-au eo es fi fr hr hu ka lt mk nb nn no pl ro sk sv ti uk',
    ],
    ['¥', 'ug zh'],
    ['¥CN', 'fa'],
    ['CN¥', 'bs-cyrl fr-ca zh-hant zh-hk zh-mo zh-sg zh-tw'],
  ],
  CAD: [
    'CA$',
    [
      'CAD',
      'af be bg bs ca da en-au eo es fi hr hu is ky lt ms nb nn no pl ro sk sl uk',
    ],
    ['KA$', 'pcm'],
    ['$CA', 'fa fr'],
    ['C$', 'fy nl'],
    ['CA$', 'bs-cyrl'],
    ['$', 'en-ca fr-ca'],
  ],
  AUD: [
    'A$',
    ['AU$', 'am ar ca cs da de dz et fy id ko lb lv nl pt th tr vi yue zh'],
    [
      'AUD',
      'bg bs eo es fi hr hu is ka ky lt mk nb nn no pl ro sk sl sr sv uk',
    ],
    ['$AU', 'fr'],
    ['A$', 'bs-cyrl'],
    ['$', 'en-au en-cc en-cx en-ki en-nf en-nr en-tv'],
    ['$ AU', 'fr-ca'],
  ],
}
/** The signs of other money; any that is not here is written by its code. */
const OTHERS =
  'INR ₹|KRW ₩|VND ₫|ILS ₪|PHP ₱|NZD NZ$|HKD HK$|TWD NT$|MXN MX$|BRL R$'
/** The sign such money has at home. */
const HOME =
  'ur-in PKR PKR|zh-tw TWD $|en-nz NZD $|en-sg SGD $|es-mx MXN $|es-ar ARS $|es-co COP $|es-cl CLP $|pl PLN zł|cs CZK Kč|hu HUF Ft|sv SEK kr|nb NOK kr|nn NOK kr|no NOK kr|da DKK kr.|is ISK kr.|uk UAH ₴|ru RUB ₽|tr TRY ₺|ka GEL ₾|kk KZT ₸|az AZN ₼|hy AMD ֏|th THB ฿|id IDR Rp|ms MYR RM|bn BDT ৳|ur PKR Rs|en-za ZAR R|en-ng NGN ₦|en-ke KES Ksh|sw KES Ksh|fa IRR ریال|ar-eg EGP ج.م.|ar-sa SAR ر.س.|ar-ae AED د.إ.|ar-ma MAD د.م.'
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
  const [most, ...rows] = SIGNS[currency] ?? []
  if (!most) {
    const sign =
      HOME.split('|').find(x =>
        tags.some(t => x.startsWith(`${t} ${currency} `)),
      ) ??
      OTHERS.split('|').find(x => x.startsWith(`${currency} `)) ??
      currency
    return sign.slice(sign.lastIndexOf(' ') + 1)
  }
  for (const t of tags) {
    const [language, country = ''] = t.split('-')
    const row =
      rows.find(([, langs]) => has(langs, t)) ??
      // the reader's own money has the short sign, also in a language CLDR does not have there
      (currency === 'USD' && has(DOLLARS, country)
        ? ['US$']
        : currency === 'JPY' && country === 'cn'
          ? ['JP¥']
          : language === 'en' && country
            ? rows.find(([, langs]) => has(langs, 'en-001'))
            : undefined)
    if (row) return row[0]!.replace(' ', '\u00a0')
  }
  return most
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
  if (!arabic) return plain
  if (!unit) return number
  return unit.trimStart() + /^\s*/.exec(unit)![0] + number
}
