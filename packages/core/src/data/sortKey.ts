/**
 * Letters with no mark that could go, each before what it is read as. The letters Persian adds stand after the whole Arabic block:
 * each belongs behind its neighbour (`\uffff`), and its yeh and kaf are the Arabic ones. A hamza, on any letter, is read as an alef.
 */
const NEAR =
  'ßss æae œoe øo łl đd ðd ıi ςσ پب\uffff چج\uffff ژز\uffff کك گك\uffff یي آاا ٱا ءا أا إا ؤا ئا'.split(
    ' ',
  )

/** The Cyrillic letters in their order: those beyond the Russian ones, two of them with a mark, stand elsewhere in Unicode. */
const CYRILLIC = 'абвгґдђѓеєжзѕиіїйјклљмнњопрстћќуўфхцчџшщъыьэюя'

/** The letters some languages have of their own at the end of the alphabet, in their order. */
const LAST = 'sv fi åäö,da nb nn no fo æøå,is þæö,et õäöü,fa وهی'.split(',')

/**
 * What a list of a page in `lang` sorts its texts by: no capitals, a whole number by its size ("N2" before "N10"; digits after a point stay
 * digits), a letter with a mark as the letter without it, but for those of `LAST`. It reads no language data, which differs between
 * computers: the same rows give the same page everywhere. So it is near the order of `Intl.Collator`, by which the page sorts, and not
 * in each case the same. A surface has none of it: its client would carry the table, and server and client must agree.
 */
export function sortKey(lang: string): (s: string) => string {
  const code = lang.split('-')[0]!
  // a list of the languages, then their letters
  const last =
    LAST.find(x => x.split(' ').includes(code))
      ?.split(' ')
      .pop() ?? ''
  // a text is compared many times, and in several lists of a page
  const keys = new Map<string, string>()
  return s => {
    const known = keys.get(s)
    if (known !== undefined) return known
    const key = s
      .toLowerCase()
      .normalize()
      // Persian typed on an Arabic keyboard, and joiners and signs of direction, which are no letters
      .replace(/[يى]/g, 'ی')
      .replace(/ۀ/g, 'ه')
      .replace(/[\u200c-\u200f]/g, '')
      .replace(/[^\0-~]/gu, c => {
        const at = last.indexOf(c)
        if (at >= 0) return String.fromCharCode(65500 + at)
        if (CYRILLIC.includes(c)) return c
        return (
          NEAR.find(x => x[0] === c)?.slice(1) ??
          c.normalize('NFD').replace(/[\u0300-\u036f\u064b-\u0655]/g, '')
        )
      })
      .replace(/[\u0430-\u0491]/g, c => {
        const at = CYRILLIC.indexOf(c)
        return at < 0 ? c : String.fromCharCode(0x430 + at)
      })
      .replace(/[٠-٩۰-۹]/g, c => String(c.charCodeAt(0) & 15))
      // the parts of a version or a date ("1.10.0") are whole numbers each, and what follows the one point of a number is not
      .replace(/\d+(\.\d+){2,}/g, v => v.replace(/\./g, '.\0'))
      .replace(
        /(?<![.\d])0*(\d+)/g,
        // the longer number is the larger one
        (_, n: string) => String.fromCharCode(48 + n.length) + n,
      )
    keys.set(s, key)
    return key
  }
}
