// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the page and the fetched index are read through plain DOM calls
type J = any

/**
 * The search of a list with `search` (compile/search.ts). It ships as `(hostSearch)(document, window)` minified by `npm run gen:scripts`,
 * as a file of its own (`_culm/search.js`), only on pages with such a list. `data-q` on the list holds its settings: `f` the DOM id of the
 * field, `m` the most rows, `u` the addresses it keeps to, `k` the keys, `s` the index, and the words `c` (before the number of hits), `n`
 * (none) and `e` (the index did not load). The index is fetched when the field first gets the focus, and again after a failure.
 */
export function hostSearch(d: Document, w: Window): void {
  // marks go, and the Arabic letters yeh and kaf are read as the Persian ones; a joiner between two letters is not typed by everyone
  const fold = (s: string) =>
    s
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\p{M}\u200c]/gu, '')
      .replace(/[\u064a\u0649]/g, '\u06cc')
      .replace(/\u0643/g, '\u06a9')
  const held: Record<string, J> = {}
  const load = (at: string) =>
    (held[at] ||= w
      .fetch(at)
      .then(r => (r.ok ? r.json() : Promise.reject(r)))
      .then(all =>
        all.map((e: J) => ({
          ...e,
          a: fold(e.t),
          b: fold(`${e.p} ${e.g}`),
          z: fold(e.x),
        })),
      )
      .catch(() => (held[at] = 0)))
  const layerOf = (el: J) => el.closest('dialog,[popover]')
  const start = () =>
    d.querySelectorAll('[data-q]').forEach((list: J) => {
      const o = JSON.parse(list.dataset.q)
      const field = d.getElementById(o.f) as J
      const row = list.querySelector('template')
      if (list._u || !field || !row) return
      list._u = o
      const first = [...list.children]
      const said = d.createElement('p')
      said.setAttribute('role', 'status')
      said.className = 's-q'
      list.after(said)
      const links = () =>
        [...list.children].flatMap(
          (r: J) => r.querySelector('a[href]') || (r.matches('a') ? r : []),
        )
      const draw = async () => {
        const all = await load(o.s)
        const words = fold(field.value).split(/\s+/).filter(Boolean)
        // the last key pressed draws, whatever finished loading before it
        if (!words.length) {
          list.replaceChildren(...first)
          said.textContent = ''
          return 0
        }
        if (!all) {
          said.textContent = o.e
          return 0
        }
        const hits = all
          .filter(
            (e: J) =>
              (!o.u ||
                o.u.some((u: string) =>
                  (e.u.split('#')[0] + '/').startsWith(u + '/'),
                )) &&
              words.every(x => (e.a + ' ' + e.b + ' ' + e.z).includes(x)),
          )
          .map((e: J) => [words.filter(x => e.a.includes(x)).length, e])
          .sort((a: J, b: J) => b[0] - a[0])
        list.replaceChildren(
          row,
          ...hits.slice(0, o.m).map(([, e]: J) => {
            const copy = row.content.cloneNode(true)
            const at = Math.max(
              0,
              Math.min(
                ...words.map(x => e.z.indexOf(x)).filter(i => i >= 0),
                1e9,
              ),
            )
            // folding makes a text shorter or longer: the word is where the text before it folds to that length
            let word = 0,
              end = at < 1e9 ? e.x.length : 0
            while (word < end) {
              const mid = (word + end) >> 1
              if (fold(e.x.slice(0, mid + 1)).length > at) end = mid
              else word = mid + 1
            }
            // from the start of a word some way before it, or of a letter where the language puts no space between words
            let from = word > 40 ? e.x.lastIndexOf(' ', word - 40) + 1 : 0
            if (word - from > 80) from = word - 40
            while (from && /[\p{M}\u200c\udc00-\udfff]/u.test(e.x[from])) from--
            const v: J = {
              t: e.t,
              p: e.p,
              g: e.g,
              u: e.u,
              x:
                (from ? '\u2026' : '') +
                e.x.slice(from, from + 140).replace(/[\ud800-\udbff]$/, '') +
                (e.x.length > from + 140 ? '\u2026' : ''),
            }
            const put = (s: string) =>
              s.replace(/\/_culm\/-([tpgux])-/g, (_, k) => v[k])
            const walk = (n: J) => {
              if (n.nodeType == 3) n.data = put(n.data)
              else
                for (const a of n.attributes || [])
                  if (a.value.includes('/_culm/-')) a.value = put(a.value)
              n.childNodes.forEach(walk)
            }
            walk(copy)
            return copy
          }),
        )
        said.textContent = hits.length
          ? o.c + ': ' + hits.length.toLocaleString(d.documentElement.lang)
          : o.n
        return hits.length
      }
      field.addEventListener('focus', () => load(o.s))
      field.addEventListener('input', draw)
      field.addEventListener('keydown', (e: J) => {
        if (e.isComposing) return
        if (e.key == 'Enter' && field.value) {
          e.preventDefault()
          // the hits of what is typed now, however fast it was typed
          draw().then(n => n && links()[0]?.click())
        }
        const to = e.key == 'ArrowDown' && links()[0]
        if (to) {
          e.preventDefault()
          to.focus()
        }
      })
      list.addEventListener('keydown', (e: J) => {
        const by = e.key == 'ArrowDown' ? 1 : e.key == 'ArrowUp' ? -1 : 0
        const all = links()
        const at = all.findIndex(a => a.contains(d.activeElement))
        if (!by || at < 0) return
        e.preventDefault()
        ;(all[at + by] || (by < 0 ? field : all[at])).focus()
      })
      // a hit on the open page moves no page, so what holds the list closes by itself
      list.addEventListener('click', (e: J) => {
        const l = layerOf(list)
        if (l && e.target.closest('a[href]'))
          if (l.close) l.close()
          else l.hidePopover()
      })
      if (d.activeElement == field) load(o.s)
    })
  d.addEventListener('keydown', (e: J) => {
    const key =
      e.key == '/' &&
      !e.target.closest('input,textarea,select,[contenteditable]')
        ? '/'
        : (e.metaKey || e.ctrlKey) &&
            !e.altKey &&
            !e.shiftKey &&
            e.key.toLowerCase() == 'k'
          ? 'mod+k'
          : 0
    const list: J =
      key &&
      [...d.querySelectorAll('[data-q]')].find((l: J) => l._u?.k?.includes(key))
    if (!list || e.defaultPrevented) return
    e.preventDefault()
    const field = d.getElementById(list._u.f)!
    const l = layerOf(field)
    if (l && !l.matches('[open],:popover-open'))
      if (l.showModal) l.showModal()
      else l.showPopover()
    field.focus()
  })
  start()
  d.addEventListener('culm:nav', start)
}
