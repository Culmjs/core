import {
  THRESHOLDS,
  type ContrastRaw,
  type CoveredRaw,
} from '@culmjs/core/measure'
import type { Page } from './browser.ts'
import { decodePng } from './png.ts'

type Rect = [number, number, number, number]
/** One text of the page: its colour and what is behind it, as the page draws them. `bg` is null when the colour behind it has to be sampled from pixels. */
type Item = {
  id: string
  fg: string
  alpha: number
  bg: string | null
  /** A halo that is not opaque as drawn: its colour and its own alpha (as `alpha` is then the glyphs' own), laid over each sampled pixel as the glyphs' background. */
  halo?: string
  haloA?: number
  /** With a halo: each translucent ancestor (the element too) as its `data-culm-fade` tag and opacity, innermost first; each group's opacity is applied once, over the backdrop sampled with that group alone hidden. */
  groups?: [number, number][]
  /** A gradient's letters: the next stop's colour and alpha, judged with this one's. The colours between the two are drawn too. */
  next?: [string, number]
  size: number
  weight: number
  rect: Rect
  /** The words of a shape's label: one block may hold many. */
  said?: string
}

/** A text, a control or a picture, and the block out of the flow that is over it. */
type Cover = { id: string; by: string }

/**
 * Runs in the page, ported from the old engine's `measureDocument` (its contrast half): each rendered text node, found by walking down the page half a window at a
 * time and looking at the middle half of the window, since a hit test works only on screen. The stack of elements under the text's middle gives the colour layers
 * behind it; a picture or a gradient behind it means the colour is sampled from pixels instead, as does a clip to the text unless the clip shows a linear gradient whose stops it can read (the lowest contrast between its stops is then judged). Self-contained: it is sent to the page as source text.
 */
function textItems(
  textCover: number,
  pictureCover: number,
  controlCover: number,
): (Item | Cover)[] {
  const doc = document
  const win = window
  // pointer-events: none would hide an element from the hit test.
  const style = doc.createElement('style')
  style.textContent = '*{pointer-events:auto!important}'
  doc.head.appendChild(style)

  type RGBA = [number, number, number, number]
  const hex2 = (n: number) =>
    Math.max(0, Math.min(255, Math.round(n)))
      .toString(16)
      .padStart(2, '0')
  const parseColor = (c: string): RGBA | null => {
    let m = /^rgba?\(([^)]+)\)$/.exec(c)
    if (m) {
      const p = m[1]!
        .split(/[\s,/]+/)
        .filter(Boolean)
        .map(x => parseFloat(x) / (x.endsWith('%') ? 100 : 1))
      return [p[0]!, p[1]!, p[2]!, p.length > 3 ? p[3]! : 1]
    }
    m = /^color\(srgb ([^)]+)\)$/.exec(c)
    if (m) {
      const p = m[1]!
        .split(/[\s/]+/)
        .filter(Boolean)
        .map(x => parseFloat(x))
      return [p[0]! * 255, p[1]! * 255, p[2]! * 255, p.length > 3 ? p[3]! : 1]
    }
    // `color-mix(in oklab, …)`, which an alpha or a mix of site colours is written as, computes to oklab()
    m = /^oklab\(([^)]+)\)$/.exec(c)
    if (m) {
      const [L, a, b, alpha] = m[1]!
        .split(/[\s/]+/)
        .filter(Boolean)
        .map(x => parseFloat(x) / (x.endsWith('%') ? 100 : 1)) as [
        number,
        number,
        number,
        number?,
      ]
      const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
      const m3 = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
      const s3 = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
      const enc = (v: number) =>
        255 *
        Math.min(
          1,
          Math.max(
            0,
            v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055,
          ),
        )
      return [
        enc(4.0767416621 * l - 3.3077115913 * m3 + 0.2309699292 * s3),
        enc(-1.2684380046 * l + 2.6097574011 * m3 - 0.3413193965 * s3),
        enc(-0.0041960863 * l - 0.7034186147 * m3 + 1.707614701 * s3),
        alpha ?? 1,
      ]
    }
    return null
  }
  const toHex = (c: number[]) => '#' + hex2(c[0]!) + hex2(c[1]!) + hex2(c[2]!)
  /** A CSS list cut at its own commas, not at those inside brackets. */
  const listOf = (v: string): string[] => {
    const parts: string[] = []
    let depth = 0
    let from = 0
    for (let i = 0; i <= v.length; i++) {
      if (v[i] === '(') depth++
      else if (v[i] === ')') depth--
      else if (i === v.length || (v[i] === ',' && depth === 0)) {
        parts.push(v.slice(from, i).trim())
        from = i + 1
      }
    }
    return parts
  }
  /** The colours of the stops of a computed `linear-gradient(…)` that is the whole value; null for any other value or a stop it cannot read (a mix with currentcolor, say). */
  const stopsOf = (v: string): RGBA[] | null => {
    const open = 'linear-gradient('
    if (!v.startsWith(open) || listOf(v).length > 1) return null
    const parts = listOf(v.slice(open.length, -1))
    // the angle or side comes first; a bare length or percentage between two stops is a colour hint
    const stops: RGBA[] = []
    for (const [n, part] of parts.entries()) {
      if (n === 0 && /^(to\s|-?[\d.]+(deg|grad|rad|turn)$)/.test(part)) continue
      if (!/^[a-z]/i.test(part)) continue
      const c = parseColor(/^[\w-]+\([^)]*\)|^\w+/.exec(part)![0])
      if (!c) return null
      stops.push(c)
    }
    return stops.length > 1 ? stops : null
  }
  const MEDIA = new Set([
    'IMG',
    'VIDEO',
    'CANVAS',
    'SVG',
    'PICTURE',
    'IFRAME',
    'OBJECT',
    'EMBED',
  ])
  const range = doc.createRange()

  win.scrollTo({ top: 0, behavior: 'instant' })
  // The part of a box that an ancestor's overflow leaves visible; null when none of it does.
  const visiblePart = (el: Element, r: DOMRect): DOMRect | null => {
    let l = r.left
    let t = r.top
    let rr = r.right
    let b = r.bottom
    for (
      let e: Element | null = el;
      e && e !== doc.documentElement && e !== doc.body;
      e = e.parentElement
    ) {
      const s = win.getComputedStyle(e)
      if (s.overflowX === 'visible' && s.overflowY === 'visible') continue
      const c = e.getBoundingClientRect()
      if (s.overflowX !== 'visible') {
        l = Math.max(l, c.left)
        rr = Math.min(rr, c.right)
      }
      if (s.overflowY !== 'visible') {
        t = Math.max(t, c.top)
        b = Math.min(b, c.bottom)
      }
    }
    return rr - l > 0.5 && b - t > 0.5 ? new DOMRect(l, t, rr - l, b - t) : null
  }
  /** `t` null: the placeholder of the empty control `el`, on the first line of its box. */
  const rectsOf = (t: Text | null, el: Element) => {
    if (!t) {
      const s = win.getComputedStyle(el)
      const c = el.getBoundingClientRect()
      const [top, side, end] = [
        s.paddingTop,
        s.paddingLeft,
        s.paddingRight,
      ].map(parseFloat) as [number, number, number]
      const h = parseFloat(s.lineHeight) || parseFloat(s.fontSize) * 1.2
      const line = new DOMRect(
        c.left + side,
        el.tagName === 'TEXTAREA' ? c.top + top : c.top + (c.height - h) / 2,
        c.width - side - end,
        h,
      )
      const r = visiblePart(el, line)
      return r ? [r] : []
    }
    range.selectNodeContents(t)
    return Array.from(range.getClientRects())
      .map(r => visiblePart(el, r))
      .filter(
        (r): r is DOMRect => r !== null && r.width > 0.5 && r.height > 0.5,
      )
  }

  // with `c`, a control or a picture to look for under the block `c`, asked at `mid`
  const pending: { t: Text | null; el: Element; mid: number; c?: Element }[] =
    []
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const t = n as Text
    const el = t.parentElement
    if (
      !el ||
      !(t.nodeValue || '').trim() ||
      el.closest('script,style,noscript,template,option,textarea')
    )
      continue
    if (
      !el.checkVisibility({
        checkOpacity: true,
        checkVisibilityCSS: true,
        contentVisibilityAuto: true,
      })
    )
      continue
    const rects = rectsOf(t, el)
    if (rects.length)
      pending.push({
        t,
        el,
        mid: rects[0]!.top + win.scrollY + rects[0]!.height / 2,
      })
  }

  for (const el of doc.querySelectorAll<HTMLInputElement>(
    'input[placeholder],textarea[placeholder]',
  )) {
    if (
      !el.placeholder.trim() ||
      el.value ||
      !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
    )
      continue
    const [r] = rectsOf(null, el)
    if (r)
      pending.push({ t: null, el, mid: r.top + win.scrollY + r.height / 2 })
  }

  const items: Item[] = []
  const covered: Cover[] = []
  /** The node a block is, for every row of a list alike. */
  const nodeOf = (e: Element) =>
    (e.closest('[data-id]')?.getAttribute('data-id') || '').replace(
      /~[^.~]+/g,
      '',
    )
  const lifted = [...doc.querySelectorAll('[data-id]')].filter(
    e => win.getComputedStyle(e).position === 'absolute',
  )
  /** How solid the fill or the picture is that `e` paints at a point that hits it, as part of `block`: 0 to 1. A gradient counts as its clearest stop: over words it is a glow. */
  const solid = (e: Element, block: Element) => {
    const s = win.getComputedStyle(e)
    const drawn = (e as SVGElement).ownerSVGElement
      ? s.fill !== 'none' && !e.closest('text')
        ? (parseColor(s.fill)?.[3] ?? 1)
        : 0
      : (MEDIA.has(e.tagName.toUpperCase()) && e.localName !== 'svg') ||
          s.backgroundImage.includes('url(')
        ? 1
        : Math.max(
            parseColor(s.backgroundColor)?.[3] ?? 0,
            Math.min(
              ...(stopsOf(s.backgroundImage) ?? [[0, 0, 0, 0]]).map(q => q[3]!),
            ),
          )
    let o = drawn
    for (let x: Element | null = e; x; x = x.parentElement) {
      o *= parseFloat(win.getComputedStyle(x).opacity)
      if (x === block) break
    }
    return o
  }
  /** The blocks out of the flow that are painted over a line of this text, asked at the middle of what the two share. */
  const findCovers = (el: Element, rects: DOMRect[]) => {
    for (const c of lifted) {
      if (c.contains(el) || el.contains(c)) continue
      const b = c.getBoundingClientRect()
      const hit = rects.some(q => {
        const l = Math.max(b.left, q.left)
        const r = Math.min(b.right, q.right)
        const t = Math.max(b.top, q.top)
        const e = Math.min(b.bottom, q.bottom)
        if (r - l <= 1 || e - t <= textCover * q.height) return false
        for (const x of doc.elementsFromPoint((l + r) / 2, (t + e) / 2)) {
          if (x === el || el.contains(x)) return false
          if (c.contains(x) && solid(x, c) > 0.5) return true
        }
        return false
      })
      if (hit) covered.push({ id: nodeOf(el), by: nodeOf(c) })
    }
  }
  const CONTROL = 'a,button,input,select,textarea,summary'
  /** Whether a visitor presses `el` itself: a control, or a linked picture, whose `a` takes no part in the layout. */
  const pressed = (el: Element, c: Element) => {
    const a = el.closest(CONTROL)
    return a === el || (!!a && !a.hasAttribute('data-id') && !a.contains(c))
  }
  /** Where a control, a picture or a drawing is asked for under a block out of the flow, and whether another control there leaves enough of it to press; null when that is not enough to hide it. A control is asked at its middle, or at the middle of a large part. */
  const shared = (
    el: Element,
    c: Element,
  ): { at: DOMRect; beside: boolean } | null => {
    const all = el.getBoundingClientRect()
    const q = visiblePart(el, all)
    if (!q) return null
    const b = c.getBoundingClientRect()
    const l = Math.max(b.left, q.left)
    const r = Math.min(b.right, q.right)
    const t = Math.max(b.top, q.top)
    const e = Math.min(b.bottom, q.bottom)
    if (r - l <= 1 || e - t <= 1) return null
    const part = ((r - l) * (e - t)) / (q.width * q.height)
    const control = pressed(el, c)
    const x = q.left + q.width / 2
    const y = q.top + q.height / 2
    if (control && x > l && x < r && y > t && y < e)
      return {
        at: q,
        beside: !el.matches(CONTROL) && part <= pictureCover,
      }
    return part > (control ? controlCover : pictureCover)
      ? {
          at: new DOMRect(l, t, r - l, e - t),
          beside: control && part <= pictureCover,
        }
      : null
  }
  /** Whether a click lands on `e`, by its own pointer-events. */
  const takes = (e: Element) => {
    style.disabled = true
    const own = win.getComputedStyle(e).pointerEvents
    style.disabled = false
    return own !== 'none'
  }
  if (lifted.length)
    for (const el of doc.querySelectorAll(`${CONTROL},img,video,canvas,svg`)) {
      if (
        !el.closest('[data-id]') ||
        !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
      )
        continue
      for (const c of lifted) {
        if (c.contains(el) || el.contains(c)) continue
        const r = shared(el, c)?.at
        if (r)
          pending.push({
            t: null,
            el,
            c,
            mid: r.top + win.scrollY + r.height / 2,
          })
      }
    }
  /** Whether the block `c` takes the clicks of a control, or hides it, or hides a picture behind something solid. */
  const isCovered = (el: Element, c: Element) => {
    const s = shared(el, c)
    if (!s) return false
    const control = pressed(el, c)
    for (const x of doc.elementsFromPoint(
      s.at.left + s.at.width / 2,
      s.at.top + s.at.height / 2,
    )) {
      if (x === el || el.contains(x)) return false
      // a play button on a linked poster, a send button in the end of its field: the rest of both can be pressed
      if (s.beside && c.contains(x.closest(CONTROL))) return false
      if (
        c.contains(x) &&
        (control ? takes(x) || solid(x, c) > 0.5 : solid(x, c) > 0.9)
      )
        return true
    }
    return false
  }
  const fades = new Map<Element, number>()
  const done = new Set<number>()
  const run = (i: number) => {
    const p = pending[i]!
    done.add(i)
    if (p.c) {
      if (isCovered(p.el, p.c))
        covered.push({ id: nodeOf(p.el), by: nodeOf(p.c) })
      return
    }
    let el = p.el
    while (win.getComputedStyle(el).display === 'contents' && el.parentElement)
      el = el.parentElement
    // another row of the one `render --id` names
    if (el.closest('[data-id]')?.hasAttribute('data-culm-skip')) return
    // The boxes are read again: they were measured at another scroll position.
    const rects = rectsOf(p.t, el)
    if (!rects.length) return
    if (p.t) findCovers(el, rects)
    const cs = win.getComputedStyle(el, p.t ? null : '::placeholder')
    const cx = Math.min(
      win.innerWidth - 1,
      Math.max(0, rects[0]!.left + rects[0]!.width / 2),
    )
    const cy = rects[0]!.top + rects[0]!.height / 2
    const stack =
      cy >= 0 && cy < win.innerHeight ? doc.elementsFromPoint(cx, cy) : []
    // A cell covers its row and its row group, so the hit test leaves out the two that paint behind it.
    for (let k = stack.length - 1; k >= 0; k--)
      if (/^T[DH]$/.test(stack[k]!.tagName)) {
        const behind: Element[] = []
        for (
          let e = stack[k]!.parentElement;
          e && /^(TR|THEAD|TBODY|TFOOT)$/.test(e.tagName);
          e = e.parentElement
        )
          if (!stack.includes(e)) behind.push(e)
        stack.splice(k + 1, 0, ...behind)
      }
    // The text's own element (or something inside it) must be at that point; an ancestor alone means the text is clipped away.
    const at = stack.findIndex(e => e === el || el.contains(e))
    if (at < 0) return
    for (let k = 0; k < at; k++) {
      const e = stack[k]!
      const s = win.getComputedStyle(e)
      const c = parseColor(s.backgroundColor)
      if (
        (c && c[3] > 0.02) ||
        s.backgroundImage !== 'none' ||
        MEDIA.has(e.tagName.toUpperCase())
      )
        return // covered
    }
    // WCAG 1.4.3 leaves inactive controls out, with what a disabled block or text (`data-off`) holds, and so the words that name one: a label, and the legend of a group of them.
    if (el.closest(':disabled,[data-off]')) return
    const named = el.closest('label,legend')
    const holder =
      named && (named.localName === 'legend' ? named.parentElement : named)
    if (
      holder?.querySelector(':disabled') ||
      (named as HTMLLabelElement | null)?.control?.matches(':disabled')
    )
      return
    const isSvg = el.namespaceURI === 'http://www.w3.org/2000/svg'
    const fgc = isSvg
      ? cs.fill === 'none'
        ? null
        : parseColor(cs.fill)
      : parseColor(cs.getPropertyValue('-webkit-text-fill-color')) ||
        parseColor(cs.color)
    if (!fgc) return
    let sampled = isSvg
    const layers: RGBA[] = []
    let opaque = false
    // Letters that are a gradient clipped to them: each stop, and the colours between it and the next, are judged as the letters' colour, over what is behind the element.
    // shortcut: the whole gradient is judged, so a short word in a wide block can be judged by a colour drawn where it has no letters; read the part under the letters if that misleads.
    let stops: RGBA[] | null = null
    let painter: Element | null = null
    let inBox = false
    for (let k = at; k < stack.length && !opaque; k++) {
      const e = stack[k]!
      const s = win.getComputedStyle(e)
      const clip = s.getPropertyValue('-webkit-background-clip')
      const [over, under] = listOf(s.backgroundImage)
      // the letters' gradient over a fill of the same element, which is drawn in its box
      const boxed = clip.startsWith('text,')
      if (clip === 'text' || boxed) {
        // only an element that holds the text paints its letters; another block's are a backdrop
        if (!painter && !isSvg && fgc[3] < 0.02 && e.contains(el))
          stops = stopsOf(boxed ? over! : s.backgroundImage)
        if (stops && !painter) {
          painter = e
          if (boxed) inBox = true
          // with no fill beside it, its own background colour is clipped to the letters too, under the gradient
          const u = boxed ? null : parseColor(s.backgroundColor)
          if (u && u[3] > 0)
            stops = stops.map(f => {
              const a = f[3] + u[3] * (1 - f[3])
              const over = (k: 0 | 1 | 2) =>
                (f[k] * f[3] + u[k] * u[3] * (1 - f[3])) / a
              return [over(0), over(1), over(2), a]
            })
          if (!boxed) continue
          if (under !== 'none') sampled = true
        } else sampled = true
      } else if (s.backgroundImage !== 'none') sampled = true
      else if (k > at && MEDIA.has(e.tagName.toUpperCase()) && !el.contains(e))
        sampled = true
      if (sampled) break
      const c = parseColor(s.backgroundColor)
      if (c && c[3] > 0) {
        layers.unshift(c)
        if (c[3] >= 0.999) opaque = true
      }
    }
    let opacity = p.t ? 1 : parseFloat(cs.opacity)
    for (let e: Element | null = el; e; e = e.parentElement)
      opacity *= parseFloat(win.getComputedStyle(e).opacity)
    if (!sampled && !opaque)
      // The page background (html, then body) fills the canvas.
      for (const e of [doc.documentElement, doc.body]) {
        const c = parseColor(win.getComputedStyle(e).backgroundColor)
        if (c && c[3] > 0) layers.unshift(c)
      }
    let l = 1e9
    let t = 1e9
    let r = -1e9
    let b = -1e9
    for (const q of rects) {
      l = Math.min(l, q.left)
      t = Math.min(t, q.top)
      r = Math.max(r, q.right)
      b = Math.max(b, q.bottom)
    }
    const a = fgc[3] * opacity
    const common = {
      id: nodeOf(el),
      alpha: a,
      size: parseFloat(cs.fontSize),
      weight: parseInt(cs.fontWeight, 10) || 400,
      ...(isSvg && {
        said: (p.t?.nodeValue || '').trim().replace(/\s+/g, ' ').slice(0, 40),
      }),
      rect: [
        l + win.scrollX,
        t + win.scrollY,
        r + win.scrollX,
        b + win.scrollY,
      ] as Rect,
    }
    // A halo (a stroke painted under the fill) is what the glyphs sit on: a line it crosses shows only between them.
    const halo =
      isSvg &&
      cs.paintOrder.startsWith('stroke') &&
      parseFloat(cs.strokeWidth) > 0
        ? parseColor(cs.stroke)
        : null
    const haloA = halo ? halo[3] * opacity * parseFloat(cs.strokeOpacity) : 0
    if (halo && haloA >= 0.999) {
      items.push({
        ...common,
        fg: toHex(fgc.map((v, k) => v * a + halo[k]! * (1 - a))),
        bg: toHex(halo),
      })
      return
    }
    // A halo that what is under it shows through (an element's or its ancestors' opacity): the glyphs and the halo are each laid over
    // the pixels sampled behind them (the sampling hides the halo). An opacity group is composited as a whole, so the group is tagged
    // and its opacity applied once over the backdrop sampled with it hidden, not again over pixels that already hold it; a group inside
    // another the same way, so what the outer group draws between them stays.
    if (halo && haloA > 0) {
      const groups: [number, number][] = []
      for (let e: Element | null = el; e; e = e.parentElement) {
        const o = parseFloat(win.getComputedStyle(e).opacity)
        if (o >= 1) continue
        if (!fades.has(e)) {
          fades.set(e, fades.size)
          e.setAttribute('data-culm-fade', String(fades.size - 1))
        }
        groups.push([fades.get(e)!, o])
      }
      items.push({
        ...common,
        alpha: fgc[3],
        fg: toHex(fgc),
        bg: null,
        halo: toHex(halo),
        haloA: halo[3] * parseFloat(cs.strokeOpacity),
        groups,
      })
      return
    }
    if (sampled) {
      // A text on a path fills only a band of its box (a ring of words boxes its rings too). Chrome gives each glyph a box: look under the middle of each.
      // shortcut: a stroke that crosses only the head or foot of the glyphs is not seen; take more of each box if something draws one.
      const boxes = el.closest('textPath')
        ? rects.map(
            q =>
              [
                q.left + q.width / 3 + win.scrollX,
                q.top + q.height / 3 + win.scrollY,
                q.right - q.width / 3 + win.scrollX,
                q.bottom - q.height / 3 + win.scrollY,
              ] as Rect,
          )
        : isSvg
          ? // from the top of the capitals to the line they stand on: a mark above or below a label is not behind it
            // and from the middle of its first letter to that of its last: a ring round a label touches the ends of its box
            [
              [
                l + (r - l) / 18,
                t + (b - t) / 5,
                r - (r - l) / 18,
                b - (b - t) / 5,
              ].map((v, k) => v + (k % 2 ? win.scrollY : win.scrollX)) as Rect,
            ]
          : [common.rect]
      // its own gradient, and the colour under it, are hidden when the backdrop is sampled
      if (painter) painter.setAttribute('data-culm-tf', inBox ? 'box' : '')
      for (const rect of boxes)
        for (const [n, f] of (stops ?? [fgc]).entries()) {
          const to = stops?.[n + 1]
          items.push({
            ...common,
            alpha: f[3] * opacity,
            rect,
            fg: toHex(f),
            bg: null,
            ...(to && { next: [toHex(to), to[3] * opacity] }),
          })
        }
      return
    }
    // Colour layers (bottom first) put over white, the browser's canvas.
    let R = 255
    let G = 255
    let B = 255
    for (const [lr, lg, lb, la] of layers) {
      R = lr * la + R * (1 - la)
      G = lg * la + G * (1 - la)
      B = lb * la + B * (1 - la)
    }
    const shown = (f: RGBA) => {
      const fa = f[3] * opacity
      return toHex([
        f[0] * fa + R * (1 - fa),
        f[1] * fa + G * (1 - fa),
        f[2] * fa + B * (1 - fa),
      ])
    }
    for (const [n, f] of (stops ?? [fgc]).entries()) {
      const to = stops?.[n + 1]
      items.push({
        ...common,
        fg: shown(f),
        bg: toHex([R, G, B]),
        ...(to && { next: [shown(to), 1] }),
      })
    }
  }

  const sx0 = win.scrollX
  const sy0 = win.scrollY
  const ih = win.innerHeight
  if (ih > 0)
    for (let s = 0; ; s += ih / 2) {
      win.scrollTo({ top: s, behavior: 'instant' })
      const top = win.scrollY
      const last =
        top < s - 1 || top + ih >= doc.documentElement.scrollHeight - 1
      pending.forEach((p, i) => {
        if (done.has(i)) return
        if (
          (s === 0 || p.mid >= top + ih / 4) &&
          (last || p.mid < top + (3 * ih) / 4)
        )
          run(i)
      })
      if (last) break
    }
  win.scrollTo({ left: sx0, top: sy0, behavior: 'instant' })
  style.remove()
  return [...items, ...covered]
}

const HIDE_TEXT =
  '[data-culm-tf=""]{background-image:none!important;background-color:transparent!important}[data-culm-tf=box]{background-size:0 0,cover!important}*,*::before,*::after,*::placeholder{color:transparent!important;-webkit-text-fill-color:transparent!important;text-shadow:none!important;text-decoration:none!important;caret-color:transparent!important}text,tspan,textPath{fill:transparent!important;stroke:transparent!important}'
/** Chrome's screenshots stop being reliable far below this. */
const MAX_HEIGHT = 16000

const channel = (n: number) => {
  const c = n / 255
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}
const rgb = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16))
const lum = (h: string) => {
  const [r, g, b] = rgb(h).map(channel)
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}
/** WCAG contrast ratio of two #rrggbb colours. */
const ratioOf = (a: string, b: string) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x)
  return (hi! + 0.05) / (lo! + 0.05)
}
/** Whether the colours between two lie on both sides of a third in luminance: somewhere between them is one that does not stand out from it at all. */
const passes = (a: string, b: string, bg: string) =>
  (lum(a) - lum(bg)) * (lum(b) - lum(bg)) < 0
const hex = (c: number[]) =>
  '#' + c.map(n => n.toString(16).padStart(2, '0')).join('')
const mixOver = (fg: string, a: number, px: string) => {
  const f = rgb(fg)
  const p = rgb(px)
  return hex(f.map((v, i) => Math.round(v * a + p[i]! * (1 - a))))
}

/**
 * Runs in the page: for each text, which fixed or sticky blocks that do not hold it are painted over it while the page stands as the
 * screenshot shows it, as numbers of `data-culm-over`. A bar the page scrolls under is not the ground of what passes below it.
 */
function barsOver(texts: { id: string; rect: Rect }[]): number[][] {
  const doc = document
  const bars = [...doc.body.querySelectorAll('*')].filter(
    e =>
      /^(fixed|sticky)$/.test(getComputedStyle(e).position) &&
      e.checkVisibility(),
  )
  if (!bars.length) return texts.map(() => [])
  const style = doc.createElement('style')
  style.textContent = '*{pointer-events:auto!important}'
  doc.head.appendChild(style)
  const out = texts.map(({ id, rect: [l, t, r, b] }) => {
    const over = new Set<number>()
    for (let i = 0; i <= 8; i++)
      for (let j = 0; j <= 2; j++) {
        const x = Math.min(l + ((r - l) * i) / 8, r - 1) - scrollX
        const y = t + ((b - t) * (j + 0.5)) / 3 - scrollY
        const above: Element[] = []
        for (const e of doc.elementsFromPoint(x, y)) {
          if (e.closest('[data-id]')?.getAttribute('data-id') === id) {
            for (const a of above) {
              const n = bars.findLastIndex(q => q.contains(a) && !q.contains(e))
              if (n >= 0) over.add(n)
            }
            break
          }
          above.push(e)
        }
      }
    return [...over]
  })
  style.remove()
  for (const n of new Set(out.flat()))
    bars[n]!.setAttribute('data-culm-over', String(n))
  return out
}

/** The colours of a 9 x 3 grid of pixels under each rect, in grid order, from a screenshot with all text hidden (and whatever `css` hides). */
async function pixelsUnder(
  page: Page,
  rects: Rect[],
  css = '',
): Promise<string[][]> {
  if (!rects.length) return []
  await page.evaluate(
    `(()=>{const s=document.createElement('style');s.id='culm-hide-text';s.textContent=${JSON.stringify(HIDE_TEXT + css)};document.head.appendChild(s)})()`,
  )
  try {
    const [w, h] = await page.evaluate<[number, number]>(
      '[Math.max(document.documentElement.scrollWidth, innerWidth), document.documentElement.scrollHeight]',
    )
    /** The rows a rect is sampled at, on the page. */
    const rowsOf = ([, t, , b]: Rect) =>
      [0, 1, 2].map(j =>
        Math.min(
          Math.max(h - 1, 0),
          Math.max(0, Math.round(t + ((b - t) * (j + 0.5)) / 3)),
        ),
      )
    const rows = rects.flatMap(rowsOf)
    // one picture for each tile, from its first sampled row to its last, at the full width: one that starts further in may be drawn differently
    const tiles = new Map<
      number,
      ReturnType<typeof decodePng> & { y: number }
    >()
    for (const tile of new Set(rows.map(y => Math.floor(y / MAX_HEIGHT)))) {
      const of = rows.filter(y => Math.floor(y / MAX_HEIGHT) === tile)
      const y = of.reduce((a, b) => Math.min(a, b))
      const last = of.reduce((a, b) => Math.max(a, b))
      const png = await page.screenshot({ x: 0, y, w, h: last - y + 1 })
      tiles.set(tile, { y, ...decodePng(png) })
    }
    const results = rects.map(rect => {
      const [l, , r] = rect
      const ys = rowsOf(rect)
      const out: string[] = []
      for (let i = 0; i <= 8; i++)
        for (const cy of ys) {
          const img = tiles.get(Math.floor(cy / MAX_HEIGHT))!
          const x = Math.min(
            img.width - 1,
            Math.max(0, Math.round(l + ((r - l) * i) / 8)),
          )
          const y = Math.min(img.height - 1, cy - img.y)
          const o = (y * img.width + x) * 4
          out.push(hex([img.rgba[o]!, img.rgba[o + 1]!, img.rgba[o + 2]!]))
        }
      return out
    })
    return results
  } finally {
    await page
      .evaluate("document.getElementById('culm-hide-text')?.remove()")
      .catch(() => {})
  }
}

/** The worst contrast of the text of each block (by its node id) in this colour scheme at this window width, and the texts something is painted over. The page is left as it was found. */
export async function contrastOf(
  page: Page,
  scheme: 'light' | 'dark',
  width: number,
): Promise<{ contrast: ContrastRaw[]; covered: CoveredRaw[] }> {
  // Under tsx, esbuild's keepNames makes a serialised function call __name; the page has to have it.
  await page.evaluate('window.__name=(f)=>f')
  const read = await page.evaluate<(Item | Cover)[]>(
    `(${textItems})(${THRESHOLDS.textCover},${THRESHOLDS.pictureCover},${THRESHOLDS.controlCover})`,
  )
  const items = read.filter((i): i is Item => !('by' in i) && !!i.id)
  const covered = read.filter(i => 'by' in i)
  const sampled = items.filter(i => i.bg === null)
  const faded = sampled.filter(i => i.groups?.length)
  let pixels: string[][] = []
  // each group's backdrop is sampled with that group alone hidden, so another group under or around it stays (one pass a group; most pages have none or one)
  const behind = new Map<number, Map<Item, string[]>>()
  try {
    const over = sampled.length
      ? await page.evaluate<number[][]>(
          `(${barsOver})(${JSON.stringify(sampled.map(i => ({ id: i.id, rect: i.rect })))})`,
        )
      : []
    /** The pixels under these texts, each with the bars over it hidden: one picture for each set of bars. */
    const under = async (texts: Item[], css = '') => {
      const barsOf = (i: Item) => over[sampled.indexOf(i)]!
      const found = new Map<Item, string[]>()
      for (const bars of new Set(texts.map(i => barsOf(i).join()))) {
        const of = texts.filter(i => barsOf(i).join() === bars)
        const hide = barsOf(of[0]!)
          .map(
            n =>
              `[data-culm-over="${n}"]{opacity:0!important;transition:none!important}`,
          )
          .join('')
        const px = await pixelsUnder(
          page,
          of.map(i => i.rect),
          css + hide,
        )
        of.forEach((i, n) => found.set(i, px[n]!))
      }
      return found
    }
    const all = await under(sampled)
    pixels = sampled.map(i => all.get(i)!)
    for (const k of new Set(faded.flatMap(i => i.groups!.map(g => g[0])))) {
      const of = faded.filter(i => i.groups!.some(g => g[0] === k))
      behind.set(
        k,
        await under(of, `[data-culm-fade="${k}"]{opacity:0!important}`),
      )
    }
  } finally {
    await page
      .evaluate(
        "document.querySelectorAll('[data-culm-fade],[data-culm-tf],[data-culm-over]').forEach(e=>{e.removeAttribute('data-culm-fade');e.removeAttribute('data-culm-tf');e.removeAttribute('data-culm-over')})",
      )
      .catch(() => {})
  }
  const worst = new Map<string, ContrastRaw & { need: number }>()
  /** Under 3:1 comes first, whatever the text needs: no block may accept it, so it must not hide behind one that may be. */
  const rank = (ratio: number, need: number) =>
    ratio / need - (ratio < THRESHOLDS.contrastLarge ? 1 : 0)
  for (const i of items) {
    const px = i.bg === null ? pixels[sampled.indexOf(i)]! : null
    const ratio = px
      ? Math.min(
          ...px.map((p, k) => {
            if (!i.halo) {
              const fg = mixOver(i.fg, i.alpha, p)
              return i.next && passes(fg, mixOver(...i.next, p), p)
                ? 1
                : ratioOf(fg, p)
            }
            // drawn in the groups, each over what is behind it with it hidden, outermost first: the halo over the backdrop, the glyphs over the halo
            const inGroup = (c: string) =>
              i.groups!.reduceRight(
                (x, [g, a]) => mixOver(x, a, behind.get(g)!.get(i)![k]!),
                c,
              )
            const under = mixOver(inGroup(i.halo), i.haloA!, p)
            return ratioOf(mixOver(inGroup(i.fg), i.alpha, under), under)
          }),
        )
      : i.next && passes(i.fg, i.next[0], i.bg!)
        ? 1
        : ratioOf(i.fg, i.bg!)
    const large =
      i.size >= THRESHOLDS.largePx ||
      (i.size >= THRESHOLDS.largeBoldPx && i.weight >= 700)
    const need = large ? THRESHOLDS.contrastLarge : THRESHOLDS.contrastBody
    const prev = worst.get(i.id)
    if (!prev || rank(ratio, need) < rank(prev.ratio, prev.need))
      worst.set(i.id, {
        id: i.id,
        scheme,
        width,
        ratio,
        large,
        sampled: !!px,
        ...(i.said ? { said: i.said } : {}),
        need,
      })
  }
  const contrast = Array.from(worst.values(), w => ({
    id: w.id,
    scheme: w.scheme,
    width: w.width,
    ratio: w.ratio,
    large: w.large,
    sampled: w.sampled,
    ...(w.said ? { said: w.said } : {}),
  }))
  return { contrast, covered: covered.map(c => ({ ...c, width })) }
}
