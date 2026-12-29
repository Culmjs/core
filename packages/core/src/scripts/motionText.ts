// The declarations name DOM types: this line travels with them, so a project with no DOM lib of its own still checks.
/// <reference lib="dom" preserve="true" />
export type Unit = 'lines' | 'words' | 'letters'
type Groups = HTMLElement[][]
export const { min, max, abs } = Math
export const rect = (el: Element | Range) => el.getBoundingClientRect()
// Abort the enclosing measurement transaction and restore native layout.
export function rejectMeasurement(c: unknown) {
  if (c) throw 0
}
/** Presence requests that layer; a nonempty value is its stationary clip class, with ` cm-room` where nothing comes in from the side. */
export type TextPlan = Partial<Record<Unit, string>>

const enum Kind {
  Atom = 'cm-frag',
  Clip = 'cm-clip',
  Room = 'cm-room',
  Source = 'cm-source',
}
function styles(cls: string) {
  if (cls === Kind.Atom) return 'display:inline-block'
  if (cls === Kind.Clip) return 'display:inline-flex;overflow:hidden'
  // tight letter spacing (-0.1em at most) narrows the last letter's box too, and an r or an italic f reaches past its own: room that takes no space
  if (cls === Kind.Room)
    return 'padding-inline-end:.2em;margin-inline-end:-.2em'
  if (cls === Kind.Source)
    return 'position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden;white-space:nowrap;user-select:none'
  return `display:inline-flex;overflow:var(--${cls},visible)`
}

/** Static layout rules only on text-motion pages. No per-letter CSS or
 * executable scene data. Direct callers outside a compiled page can use
 * splitText(), which applies the same declarations inline. */
export function textRules(plan: TextPlan) {
  return [
    Kind.Atom,
    Kind.Source,
    ...new Set(
      Object.values(plan)
        .flatMap(c => c.split(' '))
        .filter(Boolean),
    ),
  ]
    .map(cls => `.${cls}{${styles(cls)}}`)
    .concat('.cm-run,.cm-run span{text-decoration:inherit}')
}

/** Lay out in the original inline formatting context. Never move a link, BR
 * or styled run. Measure the undecorated words first, before any DOM writes.
 * A line split can thus contain independent fragments on both sides of a link. */
export function measureLayers(
  root: HTMLElement,
  plan: TextPlan,
  decorate?: (e: HTMLElement, cls: string) => void,
) {
  const doc = root.ownerDocument,
    clipped = plan.lines || plan.words || plan.letters
  let groups: Partial<Record<Unit, Map<HTMLElement, number>>> = {}
  const layer = (u: Unit) =>
    groups[u] || (groups[u] = new Map<HTMLElement, number>())
  const originals: [Text, HTMLElement, ShadowRoot][] = []
  const restore = () => {
    originals.splice(0).forEach(([t, r]) => r.replaceWith(t))
    if (root.style.backgroundSize) root.style.backgroundSize = ''
  }
  // balanced lines would break elsewhere among the units: they are held where they were measured, until a resize builds the text again
  const balance = getComputedStyle(root).textWrap == 'balance'
  let budget = 2000 - doc.querySelectorAll('*').length
  const span = (
    cls: string,
    p?: HTMLElement,
    e = doc.createElement('span'),
  ) => (
    rejectMeasurement(--budget < 0),
    decorate ? decorate(e, cls) : (e.className = cls),
    p && p.append(e),
    e
  )
  const range = doc.createRange()
  let bottom = 0,
    top = 0,
    row = -1
  const member = (
    p: HTMLElement,
    u: Unit,
    i = layer(u).size,
    e = span(Kind.Atom, plan[u] ? span(plan[u], p) : p),
  ) => (layer(u).set(e, i), e)
  try {
    const S = Intl.Segmenter,
      words = new S(doc.documentElement.lang || [], { granularity: 'word' }),
      chars = 'letters' in plan && new S()
    const walk = doc.createTreeWalker(root, 5),
      checks: [HTMLElement, DOMRect][] = []
    let joined: boolean | undefined,
      last = 1e9,
      home: HTMLElement | undefined
    for (let n; (n = walk.nextNode() as Text | Element | null);) {
      if (n.nodeType !== 3) {
        rejectMeasurement((n as Element).matches('math,svg,.cm-run'))
        if (n.nodeName === 'BR') {
          joined = false
          last = 1e9
        }
        continue
      }
      const text = (n as Text).data
      rejectMeasurement(
        (joined && /^\S/.test(text)) ||
          (chars && /[\u0600-\u08ff\u1800-\u18af]/.test(text)),
      )
      joined = /\S$/.test(text)
      if (!text.trim()) continue
      for (let p = n.parentElement; p; p = p.parentElement) {
        const cs = getComputedStyle(p)
        rejectMeasurement(
          cs.textDecorationLine !== 'none' &&
            (p !== n.parentElement ||
              cs.textDecorationStyle !== 'solid' ||
              (clipped &&
                cs.textUnderlineOffset + cs.textDecorationThickness !==
                  'autoauto')),
        )
      }
      const run = span('cm-run')
      originals.push([
        n as Text,
        run,
        span(Kind.Source, run).attachShadow({ mode: 'open' }),
      ])
      const visual = span('', run)
      visual.ariaHidden = 'true'
      let fragment: HTMLElement | undefined,
        space = ''
      const place = (
        tok: Intl.Segmenter,
        val: string,
        base = 0,
        word?: HTMLElement,
      ) => {
        for (const q of tok.segment(val)) {
          const seg = q.segment
          if (!word && !seg.trim()) {
            space += seg
            continue
          }
          const i = q.index + base
          range.setStart(n!, i)
          range.setEnd(n!, i + seg.length)
          const rs = range.getClientRects(),
            orig = rs[0]
          rejectMeasurement(rs[1] || !orig || !orig.height)
          let el = word && member(word, 'letters')
          if (!el) {
            const t = orig.top,
              b = orig.bottom
            if ((top = max(top, t)) >= (bottom = min(bottom, b))) {
              row++
              top = t
              bottom = b
              fragment = 0 as unknown as HTMLElement | undefined
            }
            ;(fragment || visual).append(space)
            // words of two sizes on one line share its foot, not its top. The break stands with the word before it: in larger text it would make that line higher
            if (balance && b - last > orig.height / 2)
              (fragment || home!).append(doc.createElement('br'))
            last = b
            home = visual
            if (!fragment)
              fragment = 'lines' in plan ? member(visual, 'lines', row) : visual
            space = ''
            el = member(fragment, 'words')
            if (chars) {
              place(chars, seg, i, el)
              continue
            }
          }
          el.append(seg)
          checks.push([el, orig])
        }
      }
      place(words, text)
      visual.append(space)
    }
    originals.forEach(([n, r, s]) => {
      n.replaceWith(r)
      s.append(n)
    })
    // measured px carry the scale of the block and of what is around it, a margin does not
    const zoom = rect(root).width / root.offsetWidth || 1,
      rtl = getComputedStyle(root).direction == 'rtl',
      edge = (r: DOMRect) => (rtl ? -r.right : r.left)
    // a unit may first wrap to the next line (its letters lost their kerning too); each pass mends the pairs that share a line, so it comes back
    for (let pass = 0; pass < 3; pass++) {
      let prev = 0,
        line = -1e9,
        now = -1e9
      checks
        .map(([leaf, orig]) => {
          range.selectNodeContents(leaf)
          const r = rect(range)
          return [leaf, edge(orig) - edge(r), orig.top, r.top] as const
        })
        .forEach(([leaf, d, t, n]) => {
          const box = (
            plan[chars ? 'letters' : 'words'] ? leaf.parentElement! : leaf
          ).style
          if (abs(t - line) < 1 && abs(n - now) < 1)
            box.marginInlineStart =
              (parseFloat(box.marginInlineStart) || 0) +
              (d - prev) / zoom +
              'px'
          line = t
          now = n
          prev = d
        })
    }
    checks.forEach(([leaf, orig]) => {
      range.selectNodeContents(leaf)
      const r = rect(range)
      // the edge the passes above line up: a kerned letter is not as wide alone
      rejectMeasurement(
        max(abs(edge(r) - edge(orig)), abs(r.y - orig.y)) > max(1, zoom),
      )
    })
    // Gradient letters (textFill): a unit that moves by itself leaves the block's clipped background, so each piece of text paints its own part of the one gradient, and the block's letter layer is sized to nothing.
    if (/^text/.test(getComputedStyle(root).webkitBackgroundClip)) {
      // layout positions: no transform of the block or around it counts
      const at = (e: HTMLElement) => {
        let x = 0,
          y = 0
        for (let p: HTMLElement | null = e; p;) {
          x += p.offsetLeft
          y += p.offsetTop
          p = p.offsetParent as HTMLElement | null
          if (p) {
            x += p.clientLeft
            y += p.clientTop
          }
        }
        return [x, y] as const
      }
      const pieces: HTMLElement[] = []
      originals.forEach(([, r]) => {
        const texts = doc.createTreeWalker(r, 4)
        for (let t; (t = texts.nextNode() as Text | null);) {
          const e = span('')
          t.replaceWith(e)
          e.append(t)
          texts.currentNode = t
          // room for what a glyph draws outside its box, which takes no space (Firefox would break the word for it)
          if (t.data.trim())
            e.style.cssText += ';padding:.5em;margin:0 -.5em;white-space:nowrap'
          pieces.push(e)
        }
      })
      const [x, y] = at(root),
        size = `${root.clientWidth || root.offsetWidth}px ${root.clientHeight || root.offsetHeight}px`
      pieces
        .map(e => [e, at(e)] as const)
        .forEach(([e, o]) => {
          e.style.cssText += `;background:var(--s-tf) ${x + root.clientLeft - o[0]}px ${y + root.clientTop - o[1]}px/${size};-webkit-background-clip:text;background-clip:text`
        })
      root.style.backgroundSize = '0 0,cover'
    }
  } catch {
    restore()
    groups = {}
  }
  return [layer, restore] as const
}

export function measureText(
  root: HTMLElement,
  plan: TextPlan,
  decorate?: (e: HTMLElement, cls: string) => void,
) {
  const [layers, restore] = measureLayers(root, plan, decorate)
  const groups: Record<Unit, Groups> = { lines: [], words: [], letters: [] }
  for (const unit of Object.keys(groups) as Unit[])
    for (const [el, i] of layers(unit)) (groups[unit][i] ||= []).push(el)
  return { groups, restore }
}

export function splitText(root: HTMLElement, unit: Unit, mask: boolean) {
  if (
    root.ownerDocument.defaultView?.matchMedia(
      '(prefers-reduced-motion:reduce)',
    ).matches
  )
    return { groups: [], restore() {} }
  const { groups, restore } = measureText(
    root,
    { [unit]: mask ? Kind.Clip : '' },
    (e, cls) => {
      e.className = cls
      e.style.cssText =
        (cls && cls !== 'cm-run' ? styles(cls) : '') +
        ';text-decoration:inherit'
    },
  )
  return { groups: groups[unit], restore }
}
