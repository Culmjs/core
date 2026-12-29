/**
 * Letters with no mark that could go, each before what it is read as. The letters Persian adds stand after the whole Arabic block:
 * each belongs behind its neighbour (`\uffff`), and its yeh and kaf are the Arabic ones. The alef with a madda is the first letter.
 */
const NEAR =
  'ßss æae œoe øo łl đd ıi پب\uffff چج\uffff ژز\uffff کك گك\uffff یي آ\u0621'.split(
    ' ',
  )

/** The letters some languages have of their own at the end of the alphabet, in their order. */
const LAST = 'sv fi åäö,da nb nn no æøå,is þæö,et õäöü,fa وهی'.split(',')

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
  return s =>
    s
      .toLowerCase()
      .normalize()
      .replace(/[^\0-~]/gu, c => {
        const at = last.indexOf(c)
        return at < 0
          ? (NEAR.find(x => x[0] === c)?.slice(1) ??
              c.normalize('NFD').replace(/[\u0300-\u036f\u064b-\u0655]/g, ''))
          : String.fromCharCode(65500 + at)
      })
      .replace(/[٠-٩۰-۹]/g, c => String(c.charCodeAt(0) & 15))
      .replace(
        /(?<![.\d])0*(\d+)/g,
        // the longer number is the larger one
        (_, n: string) => String.fromCharCode(48 + n.length) + n,
      )
}
