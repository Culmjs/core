type Layer = HTMLElement & {
  showPopover(o?: { source: Element }): void
}
/** An opener and the layer it opened by hover or focus, followed until the layer closes. */
type Held = {
  opener: HTMLElement
  layer: Layer
  /** The pointer is on the opener, on the layer or on one opened from it. */
  on?: boolean
  /** The last such place. */
  at?: [number, number]
  /** Its opener was clicked: the next click is the browser's, which closes it. */
  clicked?: boolean
  /** An auto layer whose opener was clicked: it stays, as one a click opened, which the browser closes. */
  kept?: boolean
  timer?: ReturnType<typeof setTimeout>
}

/**
 * Layers that open on hover (`props.openOn: "hover"`, written `data-hover` on the button). It ships as `;(hostHover)(document)` minified by
 * `npm run gen:scripts`, as the last part of the base script, on a page with such a button only. Its listeners are on the document, put there once
 * (a swap runs the text again, and may hide `document.addEventListener`: see the keys part).
 * A mouse that rests on the opener for 150 ms opens its layer; the keyboard focus opens it at once, but not from an item of a menu (a layer with
 * `keys`). It stays while the pointer is on either, on a layer opened from it, or moving from one towards the other, and while the keyboard focus
 * is on the opener or in the layer; 300 ms after that it closes. Escape closes it at once, and only it. A click keeps an auto layer open, but a
 * submenu goes on following the pointer. A manual layer (a tooltip), which the browser never closes, is followed however it was opened, so a
 * click does not keep it, and a press elsewhere closes it. Touch opens by the click alone, which is the browser's.
 * A link or a submit button names its layer in `data-hover` and has no click of its own here.
 * One such layer is open at a time, with those it was opened from, and none closes a layer that a click opened.
 */
export function hostHover(d: Document): void {
  if ((d as Document & { _H?: 1 })._H) return
  ;(d as Document & { _H?: 1 })._H = 1
  const SHOWN = ':popover-open',
    AUTO = '[popover]:not([popover=manual])',
    OPENER = '[popovertarget]:not([popovertargetaction=hide])'
  let held: Held[] = [],
    over: Element | null | undefined,
    wait: ReturnType<typeof setTimeout> | undefined,
    // the last key, '' after the mouse: what moved the focus
    key: string | undefined
  const listen = (type: string, f: (e: never) => void, capture = true) =>
      EventTarget.prototype.addEventListener.call(
        d,
        type,
        f as (e: Event) => void,
        capture,
      ),
    /** The element an event is for; a page's own code may send one to the document. */
    of = (e: Event) =>
      (e.target as Element).closest ? (e.target as Element) : null,
    layerOf = (opener: Element) =>
      d.getElementById(
        (opener.getAttribute('popovertarget') ||
          opener.getAttribute('data-hover'))!,
      ) as Layer | null,
    shown = (x: Element) => x.matches(SHOWN),
    inMenu = (x: Element) => {
      const layer = x.closest('[popover]'),
        keys = x.closest('[data-keys]')
      return !!layer && !!keys && layer.contains(keys)
    },
    /** Whether `x` is in `layer` or in one opened from it, wherever its markup is. */
    within = (x: Element | null, layer: Element) => {
      for (let n = 0; x && n < 9; n++) {
        if (layer.contains(x)) return true
        const up: Element | null = x.closest('[popover]')
        x =
          up &&
          d.querySelector(
            OPENER.replace(']', '=' + JSON.stringify(up.id) + ']') +
              `,[data-hover=${JSON.stringify(up.id)}]`,
          )
      }
      return false
    },
    shut = (h: Held) => {
      held = held.filter(x => x != h)
      held.forEach(x => within(x.opener, h.layer) && shut(x))
      clearTimeout(h.timer)
      if (!shown(h.layer)) return
      // only a focus that would be lost moves
      if (h.layer.contains(d.activeElement))
        h.opener.focus({ preventScroll: true })
      h.layer.hidePopover()
    },
    /** Closes `h` in 300 ms, unless the pointer or the keyboard focus is back by then. */
    leave = (h: Held) => {
      h.timer =
        h.timer ||
        setTimeout(() => {
          h.timer = undefined
          const a = d.activeElement
          if (
            !h.kept &&
            !h.on &&
            !(
              a &&
              (a == h.opener
                ? a.matches(':focus-visible')
                : within(a, h.layer)) &&
              // in a menu the focus follows the pointer, so only a key holds it there
              (key || !inMenu(a))
            )
          )
            shut(h)
        }, 300)
    },
    stay = (h: Held) => {
      clearTimeout(h.timer)
      h.timer = undefined
    },
    /** Whether the pointer lies between the place it left and the layer or the opener: the line from that place through it meets one of them. */
    towards = (h: Held, e: PointerEvent) =>
      [h.layer, h.opener].some(x => {
        const r = x.getBoundingClientRect()
        let from = 1,
          to = 1e9
        ;[
          [h.at![0], e.clientX, r.left, r.right],
          [h.at![1], e.clientY, r.top, r.bottom],
        ].forEach(([a, b, min, max]) => {
          const step = b - a || 1e-9,
            p = (min - a) / step,
            q = (max - a) / step
          from = Math.max(from, Math.min(p, q))
          to = Math.min(to, Math.max(p, q))
        })
        return from <= to
      }),
    open = (opener: HTMLElement) => {
      const layer = layerOf(opener)
      if (
        !layer ||
        !opener.isConnected ||
        (opener as HTMLButtonElement).disabled ||
        held.some(h => h.layer == layer && shown(layer))
      )
        return
      const was = shown(layer)
      // an auto layer a click opened is the browser's to close; in a menu the pointer takes it over
      if (was && layer.popover == 'auto' && !inMenu(opener)) return
      if (!was) {
        // an auto layer would close another that a click opened: that one stays
        if (
          layer.popover == 'auto' &&
          [...d.querySelectorAll(AUTO)].some(
            x =>
              shown(x) &&
              !within(opener, x) &&
              !held.some(h => h.layer == x && !h.kept),
          )
        )
          return
        held.forEach(h => h.kept || within(opener, h.layer) || shut(h))
        layer.showPopover({ source: opener })
      }
      held.push({ opener, layer, on: opener == over })
    },
    pointer = (e: PointerEvent) => {
      // a `pointerout` counts only when the pointer leaves the window
      if (
        e.pointerType == 'touch' ||
        (e.type == 'pointerout' && e.relatedTarget)
      )
        return
      if (e.type == 'pointermove') key = ''
      const x = e.type == 'pointerout' ? null : of(e),
        opener = x && x.closest<HTMLElement>('[data-hover]')
      held = held.filter(h => shown(h.layer))
      held.forEach(h => {
        h.on = !!x && (h.opener.contains(x) || within(x, h.layer))
        if (h.on) h.at = [e.clientX, e.clientY]
        if (h.on || (x && h.at && towards(h, e))) stay(h)
        if (!h.on) leave(h)
      })
      if (opener == over) return
      clearTimeout(wait)
      over = opener
      if (opener && !e.buttons) wait = setTimeout(() => open(opener), 150)
    }
  ;['pointerover', 'pointermove', 'pointerout'].forEach(t => listen(t, pointer))
  listen('pointerdown', (e: PointerEvent) => {
    key = ''
    clearTimeout(wait)
    const x = of(e)
    held.forEach(
      h =>
        h.layer.popover == 'manual' &&
        !h.opener.contains(x) &&
        !within(x, h.layer) &&
        shut(h),
    )
  })
  listen('click', (e: MouseEvent) => {
    const x = of(e),
      b = x && x.closest<HTMLElement>('[data-hover]'),
      layer = b && layerOf(b),
      h = held.find(x => x.opener == b && shown(x.layer)),
      on = b == over
    // the click of a link or a submit is its own
    if (!b || !layer || !b.matches(OPENER)) return
    if (h && !h.clicked) {
      e.preventDefault()
      h.clicked = !inMenu(b)
      h.kept = h.clicked && layer.popover == 'auto'
    } else if (layer.popover == 'manual')
      // once the browser has opened it
      setTimeout(() => {
        if (!shown(layer)) return
        open(b)
        held.forEach(h => {
          if (h.layer != layer) return
          h.clicked = true
          // the mouse left as it opened, so no move of it is to come
          if (on && !h.on) leave(h)
        })
      })
  })
  const escape = (e: KeyboardEvent) => {
    key = e.key
    if (key != 'Escape' || e.isComposing || e.defaultPrevented) return
    clearTimeout(wait)
    const h = held.filter(x => shown(x.layer)).pop(),
      x = of(e)
    if (
      !h ||
      // a state that is open inside the layer takes a key from inside it first: it is this script's once it has bubbled up to the document
      (e.eventPhase == 1 &&
        h.layer.contains(x) &&
        h.layer.querySelector('[data-s-on][aria-expanded=true]')) ||
      // what is open inside it, or opened from it, closes first, and is the browser's to close
      h.layer.querySelector(':is(:modal,select:open)') ||
      [...d.querySelectorAll(AUTO)].some(
        x => x != h.layer && shown(x) && within(x, h.layer),
      )
    )
      return
    e.preventDefault()
    e.stopPropagation()
    shut(h)
  }
  listen('keydown', escape)
  listen('keydown', escape, false)
  listen('focusin', (e: FocusEvent) => {
    const x = of(e),
      b = x && x.closest<HTMLElement>('[data-hover]')
    // not the focus that comes back as a layer closes, nor the mouse's
    if (
      b &&
      !inMenu(b) &&
      key !== '' &&
      !/^(Escape|Enter| )$/.test(key || '') &&
      b.matches(':focus-visible')
    )
      open(b)
    held.forEach(
      h => h.on || h.opener.contains(x) || within(x, h.layer) || leave(h),
    )
  })
  listen('focusout', (e: FocusEvent) => {
    if (!e.relatedTarget) held.forEach(h => h.on || leave(h))
  })
}
