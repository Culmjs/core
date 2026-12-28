// The declarations name DOM types: this line travels with them, so a project with no DOM lib of its own still checks.
/// <reference lib="dom" preserve="true" />
/**
 * Fetches the pictures that wait in a block that scrolls, in a layer or in a closed tab, just before a visitor sees them: a browser does not
 * look ahead into such a block. It ships as `(hostPictures)(document,window)` minified by `npm run gen:scripts`, inline, on a page that has such
 * a picture only. It fetches by making a lazy picture eager, and does nothing else.
 * `data-near` is a block that scrolls: its pictures up to one more block away are fetched while it is within half a window of the screen.
 * `data-opens` lists the states, `<name>:<value>`, that show a block. As the pointer or the focus comes to what opens a layer or sets such a
 * state, the pictures that show first in there are fetched.
 * Its listeners are on the document, so they serve the rows of a live list and the pages the nav script swaps in, which run the text again.
 */
export function hostPictures(
  d: Document & { _n?: () => void },
  w: Pick<Window, 'innerHeight' | 'getComputedStyle'>,
): void {
  if (d._n) return d._n()
  const LAZY = 'img[loading=lazy]',
    NEAR = '[data-near]',
    each = (
      e: ParentNode,
      s: string,
      f: (e: HTMLImageElement) => unknown,
    ): void => e.querySelectorAll<HTMLImageElement>(s).forEach(f),
    near = (d._n = () => {
      const h = w.innerHeight / 2
      each(d, NEAR, b => {
        const r = b.getBoundingClientRect()
        if (r.top < 3 * h && r.bottom > -h)
          each(b, LAZY, i => {
            const q = i.getBoundingClientRect()
            if (
              q.left < r.right + r.width &&
              q.right > r.left - r.width &&
              q.top < r.bottom + r.height &&
              q.bottom > r.top - r.height
            )
              i.loading = 'eager'
          })
      })
    }),
    warm = (b: Element | null) => {
      if (!b) return
      // the block may be the picture
      ;(b as HTMLImageElement).loading = 'eager'
      each(b, LAZY, i => {
        const s = i.closest(NEAR)
        // of a block that scrolls, the first
        if (s && b.contains(s) && s.querySelector('img') != i) return
        // not one that is still hidden once `b` shows
        for (let p: Element | null = i; p && p != b; p = p.parentElement)
          if (w.getComputedStyle(p).display == 'none') return
        i.loading = 'eager'
      })
    },
    ask = (e: Event) => {
      const t = e.target as Element,
        c = t.closest && t.closest('[data-s-on],[commandfor],[popovertarget]')
      if (!c) return
      const at = (k: string) => c.getAttribute(k)
      warm(d.getElementById((at('commandfor') || at('popovertarget'))!))
      ;(at('data-s-on') || '').replace(
        /click:(set|toggle|step|open):([^:\s]+)(:[^:\s]+)?/g,
        (_, verb, name, value) => {
          if (verb == 'open') warm(d.getElementById(name))
          else {
            // the same state in another card is another state
            const holder = c.closest(`[data-s-${name}]`) || d.body,
              now = holder.getAttribute('data-s-' + name)!
            value = (value || '').slice(1)
            if (verb == 'toggle') value = now == 'on' ? 'off' : 'on'
            if (verb == 'step') {
              const over = value.split('.'),
                by = +over.shift()!
              value =
                over[(over.indexOf(now) + by + over.length) % over.length]!
            }
            each(holder, `[data-opens~="${name}:${value}"]`, warm)
          }
          return ''
        },
      )
    },
    on = (t: string, f: (e: Event) => unknown) =>
      // a swap may hide the document's own (see the nav script)
      EventTarget.prototype.addEventListener.call(d, t, f, {
        capture: true,
        passive: true,
      })
  on('load', near)
  on('scroll', near)
  // after the click has opened what it opens: the next slide, for one
  on('click', e =>
    setTimeout(() => {
      near()
      ask(e)
    }),
  )
  on('pointerover', ask)
  on('pointerdown', ask)
  on('focusin', ask)
  near()
}
