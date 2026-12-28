import { d, each, ga, label, w } from './toolsShared.ts'

type E = HTMLElement

/*
 * The page tools: scheme, copy and progress (document/types.ts `TriggerDo`). `npm run gen:scripts` writes them as `_culm/page.js`, and with
 * the list tools (toolsHost.ts) as `_culm/tools.js`; a page loads the one file that holds what it uses, with an integrity hash. They read
 * the same `data-s-on="<event>:<verb>:<arg>"` entries as the states script. Nothing is evaluated or written as HTML.
 * - copy: a click puts the words of the node (or the page's address) on the clipboard, then shows the button's `data-s-done` words for two
 *   seconds; the button is a live region, so they are said too. A clipboard that is missing or refuses leaves the button as it was.
 * - progress: scrolling sizes this node's width to how far the reader is through the node (or the page's `main`).
 * - scheme: a click makes the site light, dark or automatic (`s-scheme-<which>` on `.s-site`, and `color-scheme` on the root), or flips it, and
 *   remembers the choice in `localStorage` under `culm-scheme`, which the inline script of `schemeHost.ts` applies again before a page that has a scheme button paints.
 *   `data-scheme` on the root says which it is, for the tool on such a button.
 * A swap (`culm:nav`) runs `run` again: a button is wired once, and the listeners on the window and the document are added once.
 */

// the words of a node with its line breaks, also when it is not shown: the breaks are <br>, turned into new lines on a copy
const words = (e: Element) => {
    const c = e.cloneNode(true) as Element
    c.querySelectorAll('br').forEach(x => x.replaceWith('\n'))
    return c.textContent || ''
  },
  site = () => d.querySelector('.s-site')!,
  // light, dark or auto, as the page shows it
  now = () => /s-scheme-(\w+)/.exec(site().className)![1]
let bars: [E, Element][] = []
const draw = () =>
    bars.forEach(([e, t]) => {
      const r = t.getBoundingClientRect(),
        room = r.height - innerHeight
      e.style.width =
        Math.max(0, Math.min(1, room > 0 ? -r.top / room : r.top < 0 ? 1 : 0)) *
          100 +
        '%'
    }),
  run = () => {
    // what the root says: the scheme of the page, or nothing on a page with no scheme button, also after one that had a choice
    let root = ''
    bars = []
    each<E>('_p', (e, v, a, _, fresh) => {
      const t =
        a == 'page' ? d.querySelector('main') || d.body : d.getElementById(a)
      if (v == 'progress' && t) bars.push([e, t])
      if (v == 'scheme') {
        const c = now()
        root = c == 'auto' ? 'light dark' : c
        // the answer of a tool that sets it
        d.documentElement.dataset.scheme = c
        // a button that names one of the three says whether it is the chosen one; a toggle names none
        if (a != 'toggle') e.setAttribute('aria-pressed', (a == c) as never)
        if (fresh)
          e.addEventListener('click', () => {
            const was = now(),
              s = site(),
              c =
                a != 'toggle'
                  ? a
                  : was == 'dark' ||
                      (was == 'auto' &&
                        matchMedia('(prefers-color-scheme: dark)').matches)
                    ? 'light'
                    : 'dark'
            s.className = s.className.replace(/s-scheme-\w+/, 's-scheme-' + c)
            try {
              localStorage.setItem('culm-scheme', c)
            } catch {
              /* storage blocked */
            }
            run()
          })
      }
      if (fresh && v == 'copy' && (t || a == 'address')) {
        const l = label(e),
          was = l.textContent,
          x = ga(e, 'done')
        let timer: ReturnType<typeof setTimeout> | undefined
        e.setAttribute('aria-live', 'polite')
        e.addEventListener('click', () => {
          const c = navigator.clipboard
          // a button with no done words still copies, it just says nothing
          if (c)
            c.writeText(a == 'address' ? w.location.href : words(t!)).then(
              () => {
                if (!x) return
                l.textContent = x
                clearTimeout(timer)
                timer = setTimeout(() => {
                  l.textContent = was
                }, 2000)
              },
              () => {},
            )
        })
      }
    })
    d.documentElement.style.colorScheme = root
    draw()
  }
run()
w.addEventListener('scroll', draw, { passive: true })
d.addEventListener('culm:nav', run)
