import type { NodeRaw, ProbeRaw } from './types.ts'

export type Rect = [number, number, number, number]

/**
 * Runs inside the page: the box and paint facts of every `[data-id]` block (the measure build writes them) at the window's width, in page
 * coordinates. A repeated row (`list~2`) rolls up to its list's id (`list`), merging boxes into their union; a block marked `data-culm-skip`
 * (another row of the one `render --id` names) is left out. `wide` holds the elements that
 * reach past either edge of the window once every clip but .s-site's own is applied. The runner adds `layout`.
 * With `within`, it measures the `[data-id]` blocks under `root` (a surface's shadow root) against the box from `left` to `left + width`,
 * and `docWidth` is the `scrollWidth` of the root's `.s-site`.
 * Self-contained: it reads the page only through `doc` and `win` and uses no helper outside itself, because `npm run gen:scripts` ships its text as PROBE_SCRIPT.
 */
export function measureNodes(
  doc: Document,
  win: Window,
  width: number,
  within?: { root: ShadowRoot | Element; left: number },
): ProbeRaw {
  const TEXT = (win as unknown as { Node: { TEXT_NODE: number } }).Node
    .TEXT_NODE
  const MEDIA = 'img,video,canvas,svg,picture,iframe,object,embed'
  const hex2 = (n: number) =>
    Math.max(0, Math.min(255, Math.round(n)))
      .toString(16)
      .padStart(2, '0')
  const colour = (c: string) => {
    const m = /^rgba?\(([^)]+)\)$/.exec(c) || /^color\(srgb ([^)]+)\)$/.exec(c)
    if (!m) return 'unreadable' // oklch() and the like: painted, but the colour is not read
    const p = m[1]
      .split(/[\s,/]+/)
      .filter(Boolean)
      .map(x => parseFloat(x) / (x.endsWith('%') ? 100 : 1))
    const k = c.startsWith('color(') ? 255 : 1
    return p.length > 3 && p[3] === 0
      ? null
      : '#' + hex2(p[0] * k) + hex2(p[1] * k) + hex2(p[2] * k)
  }
  const painted = (s: CSSStyleDeclaration) =>
    colour(s.backgroundColor) !== null ||
    s.backgroundImage !== 'none' ||
    ['Top', 'Right', 'Bottom', 'Left'].some(
      e =>
        parseFloat(s.getPropertyValue('border-' + e.toLowerCase() + '-width')) >
          0 &&
        s.getPropertyValue('border-' + e.toLowerCase() + '-style') !== 'none',
    )
  const range = doc.createRange()
  const round = (n: number) => Math.round(n * 10) / 10
  const left = within ? within.left : 0

  const byId = new Map<string, NodeRaw>()
  const wideBy = new Map<string, { by: number; in?: string }>()
  for (const el of Array.from(
    (within ? within.root : doc).querySelectorAll(
      '[data-id]:not([data-culm-skip])',
    ),
  )) {
    const id = (el.getAttribute('data-id') || '').replace(/~[^.~]+/g, '')
    const cs = win.getComputedStyle(el)
    const shown =
      el.getClientRects().length > 0 &&
      el.checkVisibility({ checkVisibilityCSS: true })
    const r = el.getBoundingClientRect()
    const box = shown
      ? {
          x: round(r.left + win.scrollX),
          y: round(r.top + win.scrollY),
          w: round(r.width),
          h: round(r.height),
        }
      : null
    const node: NodeRaw = {
      id,
      tag: el.tagName.toLowerCase(),
      box,
      visible: false,
      bg: colour(cs.backgroundColor),
      clip:
        ['hidden', 'clip'].includes(cs.overflowX) ||
        ['hidden', 'clip'].includes(cs.overflowY),
      fixedOrSticky: cs.position === 'fixed' || cs.position === 'sticky',
    }
    if (
      ['auto', 'scroll'].includes(cs.overflowX) ||
      ['auto', 'scroll'].includes(cs.overflowY)
    )
      node.scroll = true
    const pull = [cs.marginLeft, cs.marginRight].map(m => -parseFloat(m) || 0)
    if (pull.some(n => n > 0)) node.pull = pull as [number, number]
    if (shown) {
      node.visible =
        !!(el.textContent || '').trim() ||
        el.matches(MEDIA) ||
        !!el.querySelector(MEDIA) ||
        painted(cs) ||
        Array.from(el.querySelectorAll('*')).some(d =>
          painted(win.getComputedStyle(d)),
        )
      if (el.tagName === 'A' || el.tagName === 'BUTTON')
        node.tap = { w: box!.w, h: box!.h }
      // Visible text descendants excluding nested blocks, visually hidden text, and aria-hidden wrappers.
      let chars = 0
      // a word whose letters sit on two lines is broken; the ink's left and right edges catch a word too long for its box (it spills out)
      let broken = false,
        wordTop: number | null = null,
        inked = false,
        dict = false,
        ink0 = Infinity,
        ink1 = -Infinity
      const lines: {
        top: number
        n: number
        x0: number
        x1: number
        h: number
      }[] = []
      const items: (Text | null)[] = []
      const tw =
        typeof doc.createTreeWalker === 'function' &&
        !/^(NAV|DETAILS|LABEL|FORM|TABLE)$/.test(el.tagName) &&
        !el.classList.contains('s-embed') &&
        !el.classList.contains('s-plate')
          ? doc.createTreeWalker(el, 5)
          : null
      if (tw) {
        for (let cur: globalThis.Node | null; (cur = tw.nextNode());) {
          if (cur.nodeType === 1) {
            if ((cur as Element).tagName === 'BR') items.push(null)
            continue
          }
          const t = cur as Text
          const tp = t.parentElement
          if (
            tp &&
            tp.closest('[data-id]') === el &&
            !tp.closest('.s-vh,[aria-hidden="true"],.s-plate') &&
            (tp === el ||
              /^(SPAN|A|CODE|EM|STRONG|I|B|U|S|MARK|SMALL|SUB|SUP)$/.test(
                tp.tagName,
              ))
          )
            // white space alone (between two inline spans) is not read, but a line may wrap there
            items.push((t.nodeValue || '').trim() ? t : null)
        }
      } else {
        for (const t of Array.from(el.childNodes))
          if (t.nodeType === TEXT && (t.nodeValue || '').trim())
            items.push(t as Text)
      }
      for (const t of items) {
        if (!t) {
          wordTop = null
          inked = false
          continue
        }
        const s = t.nodeValue || ''
        for (let i = 0; i < s.length;) {
          const cp = s.codePointAt(i)!
          const step = cp > 0xffff ? 2 : 1
          range.setStart(t, i)
          range.setEnd(t, i + step)
          const q = range.getClientRects()[0]
          const ch = s.slice(i, i + step)
          const gap = /[\s\-\u2010\u2013\u2014]/.test(ch) // a space, a hyphen or a dash may end a line without splitting a word
          // Thai, Lao, Khmer and Myanmar break between dictionary words, so two letters of one of them may sit on two lines
          const d = /[\p{sc=Thai}\p{sc=Lao}\p{sc=Khmer}\p{sc=Myanmar}]/u.test(
            ch,
          )
          const join = d && dict
          dict = d
          i += step
          if (!q || q.width < 0.1) {
            if (gap) wordTop = null
            // a mark that paints no box of its own (some fonts) still belongs to its letter's line
            if (inked && /\p{M}/u.test(ch)) lines[lines.length - 1].n++
            else inked = false
            continue // a collapsed space has no box
          }
          inked = true
          chars++
          ink0 = Math.min(ink0, q.left)
          ink1 = Math.max(ink1, q.right)
          if (
            !gap && // a space (or a dash) may start a line
            !join &&
            wordTop !== null &&
            Math.abs(q.top - wordTop) > q.height / 2
          )
            broken = true
          wordTop = gap || join ? null : (wordTop ?? q.top)
          const last = lines[lines.length - 1]
          if (last && Math.abs(q.top - last.top) < q.height / 2) {
            last.n++
            last.x0 = Math.min(last.x0, q.left)
            last.x1 = Math.max(last.x1, q.right)
          } else
            lines.push({
              top: q.top,
              n: 1,
              x0: q.left,
              x1: q.right,
              h: q.height,
            })
        }
      }
      if (chars)
        node.text = {
          lines: lines.length,
          longest: Math.max(...lines.map(l => l.n)),
          last: lines[lines.length - 1].n,
          broken,
          x0: round(ink0 + win.scrollX),
          x1: round(ink1 + win.scrollX),
          rects: lines.map(l => [
            round(l.x0 + win.scrollX),
            round(l.top + win.scrollY),
            round(l.x1 - l.x0),
            round(l.h),
          ]),
          size: parseFloat(cs.fontSize),
          weight: parseInt(cs.fontWeight, 10) || 400,
          said: items
            .map(t => (t ? t.nodeValue : ' '))
            .join('')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 40),
        }
      // The words of a layer (a block placed by position) that a block around it cuts. A layer cut whole is put away on purpose.
      if (chars) {
        let layer = false
        // a clip between a layer and the block it is placed against does not reach it
        let free = false
        // the layer is one of a row or a column of layers: a rail, whose last one shows in part
        let rail = false
        let l = ink0,
          r1 = ink1,
          t = lines[0].top,
          b = Math.max(...lines.map(q => q.top + q.h))
        const was = [l, r1, t, b]
        for (
          let a: Element | null = el;
          a && !a.classList.contains('s-site');
          a = a.parentElement
        ) {
          const s = win.getComputedStyle(a)
          if (s.position !== 'static' || (s.transform || 'none') !== 'none')
            free = false
          if (layer && !free) {
            const c = a.getBoundingClientRect()
            // words cut by the window's own edge are a crop, not a layer that does not fit its block
            if (['hidden', 'clip'].includes(s.overflowX)) {
              if (c.left > left + 1) l = Math.max(l, c.left)
              if (c.right < left + width - 1) r1 = Math.min(r1, c.right)
            }
            if (['hidden', 'clip'].includes(s.overflowY)) {
              t = Math.max(t, c.top)
              b = Math.min(b, c.bottom)
            }
          }
          // a dialog, a popover and a fixed block are placed against the window
          if (s.position === 'fixed') break
          if (s.position === 'absolute') {
            layer = free = true
            const at = a.getBoundingClientRect()
            rail ||= Array.from(a.parentElement?.children ?? []).some(q => {
              const o = q.getBoundingClientRect()
              return (
                q !== a &&
                o.width > 0 &&
                (Math.abs(o.top - at.top) < 2 ||
                  Math.abs(o.left - at.left) < 2) &&
                win.getComputedStyle(q).position === 'absolute'
              )
            })
          }
        }
        const across = Math.max(l - was[0], was[1] - r1)
        const down = Math.max(t - was[2], was[3] - b)
        // a line's box is taller than its letters: a third of a line may go before a letter does
        if (!rail && r1 > l && b > t && (across > 2 || down > lines[0].h / 3))
          node.cut = Math.round(Math.max(across, down))
      }
      // A shape's labels, at the size the drawing's scale leaves them, and how far one passes the side of the drawing.
      for (const t of Array.from(
        el.querySelectorAll('text'),
      ) as unknown as SVGTextElement[]) {
        const svg = t.closest('svg')
        const m = t.getScreenCTM && t.getScreenCTM()
        const said = (t.textContent || '')
          .trim()
          .replace(/\s+/g, ' ')
          .slice(0, 40)
        if (
          !m ||
          !svg ||
          !said ||
          // the words round a stamp are its ornament
          t.querySelector('textPath') ||
          t.closest('[data-id]') !== el ||
          !t.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
        )
          continue
        const size = round(
          parseFloat(win.getComputedStyle(t).fontSize) *
            Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)),
        )
        if (!node.smallLabel || size < node.smallLabel.size)
          node.smallLabel = { size, said }
        const q = t.getBoundingClientRect()
        const c = svg.getBoundingClientRect()
        const by = Math.round(Math.max(c.left - q.left, q.right - c.right))
        // a turned label has a box wider than its letters
        if (
          by > 2 &&
          q.right > c.left &&
          q.left < c.right &&
          Math.abs(m.b) < 0.01 &&
          win.getComputedStyle(svg).overflowX !== 'visible' &&
          by > (node.cutLabel ? node.cutLabel.by : 0)
        )
          node.cutLabel = { by, said }
      }
      // Past the window edge, once ancestors that clip (but not .s-site, which clips everything) have cut the box.
      let x0 = r.left,
        x1 = r.right,
        fixed = false
      // text that spills out of its box counts as part of it
      if (node.text) {
        x0 = Math.min(x0, node.text.x0! - win.scrollX)
        x1 = Math.max(x1, node.text.x1! - win.scrollX)
      }
      for (
        let a: Element | null = el;
        a && a !== doc.documentElement;
        a = a.parentElement
      ) {
        const s = win.getComputedStyle(a)
        // an open dialog or popover: it is judged against the window, and what is in it against its own edges, unless it means to cut
        if (
          (a as HTMLElement).popover ||
          ((a as HTMLDialogElement).open === true && a.tagName === 'DIALOG')
        ) {
          if (a === el) break
          const b = a.getBoundingClientRect()
          fixed = true
          const by = Math.ceil(Math.max(x1 - b.right, b.left - x0))
          const at = a.getAttribute('data-id')
          if (
            at &&
            by > 1 &&
            x1 > b.left &&
            x0 < b.right &&
            ['auto', 'scroll'].includes(s.overflowX) &&
            // a picture alone is one a visitor moves about in, enlarged
            ((el.textContent || '').trim() ||
              !(el.matches(MEDIA) || el.querySelector(MEDIA)))
          ) {
            if (by > (wideBy.get(id)?.by ?? 0))
              wideBy.set(id, { by, in: at.replace(/~[^.~]+/g, '') })
          }
          break
        }
        if (s.position === 'fixed') {
          fixed = true
          break
        }
        if (s.overflowX === 'visible' || a.classList.contains('s-site'))
          continue
        const b = a.getBoundingClientRect()
        x0 = Math.max(x0, b.left)
        x1 = Math.min(x1, b.right)
      }
      if (
        !fixed &&
        x1 > x0 &&
        r.width > 0 &&
        (x1 > left + width + 1 || (x0 < left - 1 && x1 > left + 1))
      ) {
        wideBy.set(id, {
          by: Math.max(
            wideBy.get(id)?.by ?? 0,
            Math.ceil(x1 > left + width + 1 ? x1 - left - width : left - x0),
          ),
        })
      }
    }
    const prev = byId.get(id)
    if (!prev) {
      byId.set(id, node)
      continue
    }
    prev.merged = true
    if (node.box) {
      const a = prev.box
      prev.box = a
        ? {
            x: Math.min(a.x, node.box.x),
            y: Math.min(a.y, node.box.y),
            w:
              Math.max(a.x + a.w, node.box.x + node.box.w) -
              Math.min(a.x, node.box.x),
            h:
              Math.max(a.y + a.h, node.box.y + node.box.h) -
              Math.min(a.y, node.box.y),
          }
        : node.box
    }
    prev.visible = prev.visible || node.visible
    prev.bg = prev.bg ?? node.bg
    prev.clip = prev.clip || node.clip
    if (node.scroll) prev.scroll = true
    prev.pull = prev.pull ?? node.pull
    prev.fixedOrSticky = prev.fixedOrSticky || node.fixedOrSticky
    if (node.text)
      prev.text = prev.text
        ? {
            ...prev.text,
            lines: Math.max(prev.text.lines, node.text.lines),
            longest: Math.max(prev.text.longest, node.text.longest),
            broken: prev.text.broken || node.text.broken,
            x0: Math.min(prev.text.x0 ?? Infinity, node.text.x0 ?? Infinity),
            x1: Math.max(prev.text.x1 ?? -Infinity, node.text.x1 ?? -Infinity),
            rects: [...(prev.text.rects ?? []), ...(node.text.rects ?? [])],
          }
        : node.text
    prev.tap = prev.tap ?? node.tap
    if (
      node.smallLabel &&
      node.smallLabel.size < (prev.smallLabel?.size ?? Infinity)
    )
      prev.smallLabel = node.smallLabel
    if (node.cutLabel && node.cutLabel.by > (prev.cutLabel?.by ?? 0))
      prev.cutLabel = node.cutLabel
    if (node.cut) prev.cut = Math.max(prev.cut ?? 0, node.cut)
  }
  return {
    width,
    docWidth: within
      ? within.root.querySelector('.s-site')!.scrollWidth
      : doc.documentElement.scrollWidth,
    nodes: Array.from(byId.values()),
    wide: Array.from(wideBy, ([id, w]) => ({ id, ...w })),
  }
}

/**
 * Runs in a blank page: the distinct colours (#rrggbb) of a 9 × 3 grid of pixels under each rect of a PNG (a screenshot with the text hidden).
 * The PNG is decoded by the browser, so Node needs no image library.
 */
export async function pixelsUnder({
  b64,
  rects,
}: {
  b64: string
  rects: Rect[]
}): Promise<string[][]> {
  const bmp = await createImageBitmap(
    await (await fetch('data:image/png;base64,' + b64)).blob(),
  )
  const canvas = new OffscreenCanvas(bmp.width, bmp.height)
  const g = canvas.getContext('2d', { willReadFrequently: true })!
  g.drawImage(bmp, 0, 0)
  return rects.map(([l, t, r, b]) => {
    const out = new Set<string>()
    for (let i = 0; i <= 8; i++)
      for (let j = 0; j <= 2; j++) {
        const x = Math.min(
          bmp.width - 1,
          Math.max(0, Math.round(l + ((r - l) * i) / 8)),
        )
        const y = Math.min(
          bmp.height - 1,
          Math.max(0, Math.round(t + ((b - t) * (j + 0.5)) / 3)),
        )
        const d = g.getImageData(x, y, 1, 1).data
        out.add(
          '#' +
            [d[0], d[1], d[2]]
              .map(n => n.toString(16).padStart(2, '0'))
              .join(''),
        )
      }
    return [...out]
  })
}
