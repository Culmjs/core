/** One place of a pattern that reads a character: what is written there (a counted repeat has it more than once), which of the tried characters it takes, and the places that can read the next one, each with the number of ways there. */
type Place = { of: Tree; takes: boolean[]; next: Map<Place, number> }
/** A piece of a pattern: the ways to pass it reading nothing, and the places it starts and ends at. */
type Piece = { empty: number; first: Ways; last: Ways }
type Ways = Map<Place, number>
type Tree =
  | { any: Tree[] }
  | { all: Tree[] }
  | { atom: string }
  | { times: Tree; min: number; max: number }

/** The most characters of a text from an address that the page script tries. */
const TEXT = 200
/** The steps a pattern may cost on one text: some tenths of a second on a phone. */
const STEPS = 2e7
/** The places written out for counted repeats; past it a repeat is taken as one with no end. */
const PLACES = 3000

const TOKEN =
  /\[(?:\\.|[^\]\\])*\]|\\(?:u\{[^}]*\}|u[\da-f]{4}(?:\\u[\da-f]{4})?|x[\da-f]{2}|c[a-z]|[pk][{<][^}>]*[}>]|\d+|.)|\((?:\?(?:<?[=!]|<[^>]*>|[a-z-]*:))?|[*+?]\??|\{\d+(?:,\d*)?\}\??|./giuy

/** The pattern as a tree, and those of its lookarounds, which the browser tries by themselves. Only for a pattern that `RegExp` takes. */
function read(pattern: string): Tree[] {
  const tokens = pattern.match(TOKEN) ?? [],
    looks: Tree[] = []
  let i = 0
  const group = (): Tree => {
    const any: Tree[] = []
    let all: Tree[] = []
    for (; i < tokens.length && tokens[i] !== ')'; i++) {
      const t = tokens[i]!
      if (t === '|') {
        any.push({ all })
        all = []
      } else if (t[0] === '(') {
        i++
        const inner = group()
        if (/^\(\?<?[=!]/.test(t)) {
          looks.push(inner)
          all.push({ all: [] })
        } else all.push(inner)
      } else if (/^([*+?]\??|\{\d.*)$/.test(t)) {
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
        // shortcut: a word that a group read before is taken as read already; a pattern slow only by one is not found
      } else
        all.push(/^(\^|\$|\\[bB\d]|\\k<)/.test(t) ? { all: [] } : { atom: t })
    }
    any.push({ all })
    return any.length > 1 ? { any } : any[0]!
  }
  return [group(), ...looks]
}

/**
 * Whether the browser may take very long to see that a text does not match `pattern`: it tries every way to read the text, and where a group that
 * repeats can be read in two ways, each character doubles them. This counts the ways, for the texts that have the most of them: from each place of the
 * pattern it grows a text by the characters that leave the most ways open. No clock is read, so the answer is the same on every computer.
 */
export function slowPattern(pattern: string): boolean {
  const atoms = new Map<string, boolean[]>(),
    trees = read(pattern)
  const visit = (t: Tree): void => {
    if ('atom' in t) atoms.set(t.atom, [])
    else if ('times' in t) visit(t.times)
    else ('any' in t ? t.any : t.all).forEach(visit)
  }
  trees.forEach(visit)
  // one character for each set of atoms that take it
  const tries = new Map<string, boolean[]>(),
    list = [...atoms.keys()],
    tests = list.map(a => new RegExp(`^${a}$`, 'u')),
    ascii = Array.from({ length: 95 }, (_, k) => String.fromCharCode(32 + k))
  for (const c of [...ascii, ...'éÜñжя漢あ한שمی۳٣ก\u00a0€“😀', ...pattern]) {
    const takes = tests.map(r => r.test(c))
    if (takes.includes(true)) tries.set(takes.join(), takes)
  }
  const chars = [...tries.values()]
  list.forEach((a, k) =>
    atoms.set(
      a,
      chars.map(c => c[k]!),
    ),
  )
  return trees.some(t => slow(t, atoms, chars.length))
}

function slow(
  tree: Tree,
  atoms: Map<string, boolean[]>,
  chars: number,
): boolean {
  let made = 0
  const add = (to: Ways, from: Ways, by: number) => {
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
  const build = (t: Tree): Piece => {
    if ('atom' in t) {
      made++
      const p: Place = { of: t, takes: atoms.get(t.atom)!, next: new Map() }
      return { empty: 0, first: new Map([[p, 1]]), last: new Map([[p, 1]]) }
    }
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
      max = t.max > TEXT ? Infinity : t.max
    let out = nothing(1),
      n = 0
    for (; n < min && made < PLACES; n++) out = join(out, build(t.times))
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
    for (; n < max; n++) rounds.push(round())
    return join(
      out,
      rounds.reduceRight(
        (rest, x) => ({ ...join(x, rest), empty: 1 }),
        nothing(1),
      ),
    )
  }
  const whole = build(tree)
  if (whole.empty > STEPS) return true
  const step = (ways: Ways, c: number): Ways => {
    const out: Ways = new Map()
    ways.forEach((n, p) =>
      p.next.forEach((by, q) => {
        if (q.takes[c]) out.set(q, (out.get(q) ?? 0) + n * by)
      }),
    )
    return out
  }
  const sum = (w: Ways) => [...w.values()].reduce((a, b) => a + b, 0)
  /** Whether some text from here on costs too much: of the texts so far the few with the most ways are kept. */
  const grows = (from: Ways): boolean => {
    let best = [{ ways: from, cost: sum(from) }]
    for (let n = 0; n < TEXT && best.length; n++) {
      const seen = new Map<string, { ways: Ways; cost: number }>()
      for (const b of best)
        for (let c = 0; c < chars; c++) {
          const ways = step(b.ways, c),
            cost = b.cost + sum(ways)
          if (!ways.size) continue
          if (cost > STEPS) return true
          const key = [...ways].map(([p, n]) => `${id(p)}:${n}`).join()
          if ((seen.get(key)?.cost ?? -1) < cost) seen.set(key, { ways, cost })
        }
      best = [...seen.values()]
        .sort((a, b) => sum(b.ways) - sum(a.ways))
        .slice(0, 8)
    }
    return false
  }
  const ids = new Map<Place, number>()
  const id = (p: Place) => ids.get(p) ?? (ids.set(p, ids.size), ids.size - 1)
  // from every written character once, at the first text that reaches it, so that a slow part behind a long beginning is found too
  const begin: Place = { of: tree, takes: [], next: whole.first },
    met = new Set<Tree>(),
    been = new Set<Place>(),
    queue: Ways[] = [new Map([[begin, 1]])]
  for (const ways of queue) {
    const all = [...ways.keys()]
    if (all.some(p => !met.has(p.of)) && grows(ways)) return true
    for (const p of all) met.add(p.of)
    for (let c = 0; c < chars; c++) {
      const to = step(ways, c),
        fresh = [...to.keys()].filter(p => !been.has(p))
      for (const p of fresh) been.add(p)
      if (fresh.length) queue.push(to)
    }
  }
  return false
}
