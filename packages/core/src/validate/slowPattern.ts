/** One place of a pattern that reads a character: what is written there (a counted repeat has it more than once), which of the tried characters it takes, and the places that can read the next one, each with the number of ways there. */
type Place = { of: Tree; takes: boolean[]; next: Map<Place, number> }
/** A piece of a pattern: the ways to pass it reading nothing, and the places it starts and ends at. */
type Piece = { empty: number; first: Ways; last: Ways }
type Ways = Map<Place, number>
type Tree =
  | { any: Tree[] }
  | { all: Tree[] }
  | { atom: string }
  | { look: Tree }
  | { times: Tree; min: number; max: number }

/** The most characters of a text from an address that the page script tries. */
const TEXT = 200
/** The steps a pattern may cost on one text: some tenths of a second at the worst, on a computer that runs it for the first time. */
const STEPS = 3e6
/** The pieces written out for a pattern; where a counted repeat would pass it, the repeat is taken as one with no end. */
const PLACES = 3000
/** The steps of this check itself, some tens of milliseconds; a pattern that needs more is taken as slow. */
const WORK = 1e6
/** The steps that the search for the worst text looks ahead. */
const AHEAD = 12
/** The pairs of `\p{…}` (under `(?i:…)` also of a class with letters past ASCII) and another class that are looked up in `wide`; the others are taken as having a character in common. */
const PAIRS = 24

const TOKEN =
  /\[(?:\\.|[^\]\\])*\]|\\(?:u\{[^}]*\}|ud[89ab]..\\ud[c-f]..|u[\da-f]{4}|x[\da-f]{2}|c[a-z]|[pk][{<][^}>]*[}>]|\d+|.)|\((?:\?(?:<?[=!]|<[^>]*>|[a-z-]*:))?|[*+?]\??|\{\d+(?:,\d*)?\}\??|./gisuy

/** The pattern as a tree, or nothing where this check cannot follow it. Only for a pattern that `RegExp` takes. */
function read(pattern: string): Tree | undefined {
  const tokens = pattern.match(TOKEN) ?? []
  if (tokens.join('') !== pattern) return
  let i = 0,
    back = 0
  /** `flags`: the i and s of the (?i:…) and (?s:…) around it, which widen what an atom takes. */
  const group = (flags = ''): Tree => {
    const any: Tree[] = []
    let all: Tree[] = [],
      before = 0
    for (; i < tokens.length && tokens[i] !== ')'; i++) {
      const t = tokens[i]!
      if (t === '|') {
        any.push({ all })
        all = []
      } else if (/^([*+?]\??|\{\d.*)$/.test(t)) {
        // a word read before, again and again: its length is not known here
        if (back > before) back = Infinity
        const [min, max] = t[0] === '{' ? t.slice(1).split(/[,}]/) : []
        all.push({
          times: all.pop()!,
          min: min ? +min : t[0] === '+' ? 1 : 0,
          max:
            t[0] === '?'
              ? 1
              : t[0] === '{'
                ? t.includes(',')
                  ? +max! || Infinity
                  : +min!
                : Infinity,
        })
      } else {
        before = back
        if (t[0] === '(') {
          i++
          const [, on = '', off = ''] = /^\(\?([a-z]*)-?([a-z]*):/.exec(t) ?? []
          const inner = group(
            [...new Set(flags + on)]
              .filter(f => 'is'.includes(f) && !off.includes(f))
              .join(''),
          )
          all.push(/^\(\?<?[=!]/.test(t) ? { look: inner } : inner)
        } else {
          const again = /^\\([1-9]|k<)/.test(t)
          if (again) back++
          // what reads no character of its own still has its place, for a repeat after it
          all.push(
            again || /^(\^|\$|\\b)$/i.test(t)
              ? { all: [] }
              : { atom: flags ? `(?${flags}:${t})` : t },
          )
        }
      }
    }
    any.push({ all })
    return any.length > 1 ? { any } : any[0]!
  }
  const tree = group()
  // one word read again is one more way at most; two are not followed
  return back > 1 ? undefined : tree
}

/** The characters the pattern names, by themselves or by an escape, each with its neighbours: two ranges that overlap do so at an end of one. */
function named(pattern: string): string[] {
  const codes = [...pattern].map(c => c.codePointAt(0)!)
  for (const [t] of pattern.matchAll(
    /\\(?:u\{[^}]*\}|ud[89ab]..\\ud[c-f]..|u[\da-f]{4}|x[\da-f]{2}|c[a-z]|[0fnrtv])/gi,
  )) {
    const hex = (t.slice(2).match(/[\da-f]+/gi) ?? []).map(h => parseInt(h, 16))
    codes.push(
      /^\\[ux]/i.test(t)
        ? // two halves of one character are written as two escapes
          hex.length > 1
          ? String.fromCharCode(...hex).codePointAt(0)!
          : hex[0]!
        : t[1] === 'c'
          ? t.charCodeAt(2) % 32
          : [0, 12, 10, 13, 9, 11]['0fnrtv'.indexOf(t[1]!)]!,
    )
  }
  return codes
    .flatMap(c => [c - 1, c, c + 1])
    .filter(c => c >= 0 && c <= 0x10ffff)
    .map(c => String.fromCodePoint(c))
}

let all = ''
/** The characters of all scripts, without the thousands of ideographs, Hangul syllables and private ones. */
function wide(): string {
  if (all) return all
  for (const [from, to] of [
    [0, 0x33ff],
    [0xa000, 0xabff],
    [0xf900, 0x16fff],
    [0x18800, 0x1ffff],
  ] as const)
    for (let c = from; c <= to; c++) all += String.fromCodePoint(c)
  return all
}

/**
 * Whether the browser may take very long to see that a text does not match `pattern`: it tries every way to read the text, and where a group that
 * repeats can be read in two ways, each character doubles them. This counts the ways, for the texts that have the most of them: from each place of the
 * pattern it grows a text by the characters that leave the most ways open. What it cannot follow it calls slow. No clock is read, so the answer is the
 * same on every computer.
 */
export function slowPattern(pattern: string): boolean {
  const atoms = new Map<string, boolean[]>(),
    tree = read(pattern)
  if (!tree) return true
  const visit = (t: Tree): void => {
    if ('atom' in t) atoms.set(t.atom, [])
    else if ('times' in t) visit(t.times)
    else if ('look' in t) visit(t.look)
    else ('any' in t ? t.any : t.all).forEach(visit)
  }
  visit(tree)
  const list = [...atoms.keys()],
    tests = list.map(a => new RegExp(`^${a}$`, 'u')),
    ascii = Array.from({ length: 95 }, (_, k) => String.fromCharCode(32 + k))
  const near = named(pattern)
  // one character for each set of atoms that take it
  const tries = new Map<string, boolean[]>()
  const put = (takes: boolean[]) => {
    if (takes.includes(true)) tries.set(takes.join(), takes)
  }
  const tryOut = (c: string) => put(tests.map(r => r.test(c)))
  for (const c of [
    ...ascii,
    ...'éÜñжЖ漢一あ한שمی۳٣ก€“😀\ue000',
    // what s and k take too where the case does not count
    ...'ſ\u212a',
    // all that \s takes
    ...'\t\n\v\f\r\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff',
    ...near,
    // all that are the same letter as one of them where the case does not count
    ...(list.some(a => /^\(\?s?i/.test(a))
      ? (wide().match(
          new RegExp(
            `(?i:[${near.map(c => `\\u{${c.codePointAt(0)!.toString(16)}}`).join('')}])`,
            'gu',
          ),
        ) ?? [])
      : []),
  ])
    tryOut(c)
  // a class by property has characters that no list here names
  const classes = list.flatMap((a, k) =>
    /^(\(\?[a-z]+:)?(\[|\\[pdws]|\.\)?$)/i.test(a) ? [k] : [],
  )
  // under (?i:…) a range takes the other case of its letters too, which can stand far from its ends
  const broad = (a: string) => /\\p|^\(\?s?i.*([^\0-\x7f]|\\[ux])/is.test(a)
  let pairs = 0
  for (const a of classes)
    for (const b of classes) {
      if (!broad(list[a]!) || (b < a && broad(list[b]!))) continue
      if ([...tries.values()].some(t => t[a] && t[b])) continue
      const c =
        pairs++ < PAIRS
          ? new RegExp(`(?=${list[a]})${list[b]}`, 'u').exec(wide())?.[0]
          : undefined
      if (c) tryOut(c)
      else if (pairs > PAIRS) put(list.map((_, k) => k === a || k === b))
    }
  const chars = [...tries.values()]
  list.forEach((a, k) => {
    const takes = chars.map(c => c[k]!)
    // a class with none of these characters may share one with any other
    atoms.set(a, takes.includes(true) ? takes : takes.map(() => true))
  })
  // one class alone has nothing to share, but it can still repeat itself
  if (!chars.length) list.forEach(a => atoms.set(a, [true]))
  return slow(tree, atoms, chars.length || 1)
}

function slow(
  tree: Tree,
  atoms: Map<string, boolean[]>,
  chars: number,
): boolean {
  let made = 0,
    work = 0,
    endless = false
  const add = (to: Ways, from: Ways, by: number) => {
    work += 4 * from.size
    if (by) from.forEach((n, p) => to.set(p, (to.get(p) ?? 0) + n * by))
  }
  const nothing = (empty: number): Piece => ({
    empty,
    first: new Map(),
    last: new Map(),
  })
  const join = (a: Piece, b: Piece): Piece => {
    a.last.forEach((n, p) => add(p.next, b.first, n))
    add(a.first, b.first, a.empty)
    add(b.last, a.last, b.empty)
    return { empty: a.empty * b.empty, first: a.first, last: b.last }
  }
  /** Past these the answer is known, and nothing more is built. */
  const over = () => made > 2 * PLACES || work > WORK
  const build = (t: Tree): Piece => {
    const out = piece(t)
    // more ways to read nothing than the browser may try
    if (out.empty > STEPS) work = Infinity
    return out
  }
  const piece = (t: Tree): Piece => {
    made++
    if (over()) return nothing(1)
    if ('atom' in t) {
      const p: Place = { of: t, takes: atoms.get(t.atom)!, next: new Map() }
      return { empty: 0, first: new Map([[p, 1]]), last: new Map([[p, 1]]) }
    }
    // tried from its place, and nothing follows its end
    if ('look' in t) return { ...build(t.look), empty: 1, last: new Map() }
    if ('all' in t) return t.all.map(build).reduce(join, nothing(1))
    if ('any' in t) {
      const out = nothing(0)
      for (const x of t.any.map(build)) {
        out.empty += x.empty
        add(out.first, x.first, 1)
        add(out.last, x.last, 1)
      }
      return out
    }
    const min = Math.min(t.min, TEXT),
      max =
        t.max > TEXT || (endless && t.max > Math.max(t.min, 1))
          ? Infinity
          : t.max
    let out = nothing(1),
      n = 0
    for (; n < min && !over(); n++) out = join(out, build(t.times))
    // a browser may count every round, and rounds that read nothing do not end with the text
    if (t.min > TEXT && out.empty) work = Infinity
    if (max === n) return out
    // a round past the least that reads nothing is given up, so it counts as no way
    const round = (): Piece => ({ ...build(t.times), empty: 0 })
    if (max === Infinity || (max - n) * 2 > PLACES - made) {
      const x = round()
      // the places a round ends at start the next one; read before any is added
      const ends = [...x.last],
        first = new Map(x.first)
      ends.forEach(([p, by]) => add(p.next, first, by))
      return join(out, { ...x, empty: 1 })
    }
    // x{0,3} is (x(x(x)?)?)?
    const rounds: Piece[] = []
    for (; n < max && !over(); n++) rounds.push(round())
    return join(
      out,
      rounds.reduceRight(
        (rest, x) => ({ ...join(x, rest), empty: 1 }),
        nothing(1),
      ),
    )
  }
  const whole = build(tree)
  if (over()) return true
  /** The ways after one more character, for each that leads somewhere. */
  const step = (ways: Ways): Map<number, Ways> => {
    const out = new Map<number, Ways>()
    ways.forEach((n, p) => {
      work += p.next.size
      p.next.forEach((by, q) => {
        for (const c of taken.get(q.takes)!) {
          work++
          let to = out.get(c)
          if (!to) out.set(c, (to = new Map()))
          to.set(q, (to.get(q) ?? 0) + n * by)
        }
      })
    })
    return out
  }
  const sum = (w: Ways) => {
    let all = 0
    w.forEach(n => (all += n))
    return all
  }
  const spend = (by: number) => (work += by) > WORK
  const { places, id } = graph({ of: tree, takes: [], next: whole.first })
  if (twice(places, id, spend)) return true
  const taken = new Map<boolean[], number[]>()
  atoms.forEach(t =>
    taken.set(
      t,
      [...t.keys()].filter(c => t[c]),
    ),
  )
  /** For each place the most ways that some steps can open from it, where each way may go on by its own characters: what a text is worth keeping for. */
  const opens = (steps: number): number[] => {
    let most = places.map(() => 0)
    for (let n = 0; n < steps && most[0]! <= STEPS && !over(); n++)
      most = places.map(p => {
        const by = new Array<number>(chars).fill(0)
        work += p.next.size
        p.next.forEach((n, q) => {
          for (const c of taken.get(q.takes)!) {
            work++
            by[c]! += n * (1 + most[id(q)]!)
          }
        })
        return Math.max(...by)
      })
    return most
  }
  // where even the most ways are few, no text has to be searched for
  if (opens(TEXT)[0]! <= STEPS && !over()) return false
  const worth = opens(AHEAD)
  const hope = (w: Ways) => {
    let all = 0
    w.forEach((n, p) => (all += n * (1 + worth[id(p)]!)))
    return all
  }
  /** Whether some text from here on costs too much: one character again and again, and of the mixed texts the few with the most ways. */
  const grows = (from: Ways): boolean => {
    for (const c of step(from).keys()) {
      let ways: Ways | undefined = from,
        cost = 0
      for (let n = 0; n < TEXT; n++) {
        ways = step(ways).get(c)
        if (!ways) break
        cost += sum(ways)
        if (cost > STEPS || over()) return true
      }
    }
    let best = [{ ways: from, open: 1, cost: 0 }]
    for (let n = 0; n < TEXT && best.length; n++) {
      const longer: typeof best = []
      for (const b of best)
        for (const ways of step(b.ways).values()) {
          const open = hope(ways),
            cost = b.cost + sum(ways)
          if (cost > STEPS || over()) return true
          longer.push({ ways, open, cost })
        }
      longer.sort((a, b) => b.open - a.open || b.cost - a.cost)
      const seen = new Set<string>()
      best = []
      for (const x of longer) {
        work += 2 * x.ways.size
        const key = [...x.ways].map(([p, n]) => `${id(p)}:${n}`).join()
        if (!seen.has(key)) best.push(x)
        seen.add(key)
        if (best.length === 4) break
      }
    }
    return false
  }
  // from every written character once, at the first text that reaches it, so that a slow part behind a long beginning is found too
  const met = new Set<Tree>(),
    been = new Set<Place>(),
    queue: Ways[] = [new Map([[places[0]!, 1]])]
  for (const ways of queue) {
    if (over()) return true
    const all = [...ways.keys()]
    if (all.some(p => !met.has(p.of)) && grows(ways)) return true
    for (const p of all) met.add(p.of)
    for (const to of step(ways).values()) {
      const fresh = [...to.keys()].filter(p => !been.has(p))
      for (const p of fresh) been.add(p)
      if (fresh.length) queue.push(to)
    }
  }
  // the search can miss the worst text of a limited repeat: one whose rounds would double the ways if it had no end is judged by the most they can open
  endless = true
  const loose = graph({ of: tree, takes: [], next: build(tree).first })
  return (
    over() ||
    (twice(loose.places, loose.id, spend) &&
      (opens(TEXT)[0]! > STEPS || over()))
  )
}

/** The places that can be reached from one, which is the first of them, and the number of each. */
function graph(begin: Place): {
  places: Place[]
  id: (p: Place) => number
} {
  const ids = new Map([[begin, 0]]),
    places = [begin]
  for (const p of places)
    for (const q of p.next.keys())
      if (!ids.has(q)) {
        ids.set(q, places.length)
        places.push(q)
      }
  return { places, id: p => ids.get(p)! }
}

/** The loops of a graph: for each point the number of the group of points that can all reach each other. */
function loops(next: number[][]): number[] {
  const back: number[][] = next.map(() => []),
    seen = new Set<number>(),
    order: number[] = [],
    group = next.map(() => -1)
  next.forEach((to, a) => to.forEach(b => back[b]!.push(a)))
  next.forEach((_, start) => {
    if (seen.has(start)) return
    seen.add(start)
    const path = [{ a: start, i: 0 }]
    while (path.length) {
      const top = path[path.length - 1]!,
        b = next[top.a]![top.i++]
      if (b === undefined) order.push(path.pop()!.a)
      else if (!seen.has(b)) {
        seen.add(b)
        path.push({ a: b, i: 0 })
      }
    }
  })
  for (const start of order.reverse()) {
    if (group[start]! >= 0) continue
    group[start] = start
    const reach = [start]
    for (const a of reach)
      for (const b of back[a]!)
        if (group[b]! < 0) {
          group[b] = start
          reach.push(b)
        }
  }
  return group
}

/**
 * Whether some place can be left and reached again in two ways that read the same characters: then every such round doubles the ways. Two readers
 * start at one place and read one text; the pairs of places they come to are a graph, and such a place is on a loop with a pair of two places.
 */
function twice(
  places: Place[],
  id: (p: Place) => number,
  spend: (by: number) => boolean,
): boolean {
  const next = places.map(p => [...p.next.keys()].map(id)),
    group = loops(next),
    numbers = new Map<number, number>(),
    pairs: [number, number][] = [],
    to: number[][] = [],
    // a step that is there twice is two ways by itself
    double: [number, number][] = []
  const number = (a: number, b: number): number => {
    const key = Math.min(a, b) * places.length + Math.max(a, b),
      known = numbers.get(key)
    if (known !== undefined) return known
    numbers.set(key, pairs.length)
    return pairs.push([a, b]) - 1
  }
  places.forEach((_, k) => number(k, k))
  for (const [k, [a, b]] of pairs.entries()) {
    const out: number[] = []
    if (spend(4 * next[a]!.length * next[b]!.length)) return true
    for (const x of next[a]!)
      for (const y of next[b]!) {
        if (group[x] !== group[a] || group[y] !== group[a]) continue
        const same = places[y]!.takes
        if (!places[x]!.takes.some((t, c) => t && same[c])) continue
        out.push(number(x, y))
        if (a === b && x === y && places[a]!.next.get(places[x]!)! > 1)
          double.push([k, x])
      }
    to.push(out)
  }
  const round = loops(to),
    whole = new Set(round.slice(0, places.length))
  return (
    double.some(([a, b]) => round[a] === round[b]) ||
    pairs.some(([a, b], k) => a !== b && whole.has(round[k]!))
  )
}
