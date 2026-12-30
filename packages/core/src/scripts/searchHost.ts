// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the page and the fetched index are read through plain DOM calls
type J = any

/**
 * The search of a list with `search` (compile/search.ts). It ships as `(hostSearch)(document, window)` minified by `npm run gen:scripts`,
 * as a file of its own (`_culm/search.js`), only on pages with such a list. `data-q` on the list holds its settings: `f` the DOM id of the
 * field, `m` the most rows, `u` the addresses it keeps to, `k` the keys, `s` the index, and the words `c` (before the number of hits), `n`
 * (none) and `e` (the index did not load). The index is fetched when the field first gets the focus, and again after a failure.
 */
export function hostSearch(d: Document, w: Window): void {
  // marks go, with a joiner between two letters, which is not typed by everyone, and the signs of direction that a copied word brings.
  // The digits of Persian and Arabic are read as 0 to 9, and a letter that holds no mark that could go, or that both languages have, as one
  // (an expression, for the minifier writes its letters as they are and those of a text as escapes)
  const fold = (s: string) =>
    /ßss æae œoe øo łl ıi ٱا يی ىی كک/.source.split(' ').reduce(
      (all, [from, ...to]) => all.split(from!).join(to.join('')),
      s
        .toLowerCase()
        .normalize('NFKD')
        .replace(/[\p{M}\u200c-\u200f\u0640]/gu, '')
        .replace(
          /[\u0660-\u0669\u06f0-\u06f9]/g,
          (c): J => c.charCodeAt(0) & 15,
        ),
    )
  const held: Record<string, J> = {}
  const load = (at: string) =>
    (held[at] ||= w
      .fetch(at)
      // an answer with an error is no list, and fails at the next step
      .then(r => r.ok && r.json())
      .then(all =>
        all.map((e: J) => ({
          ...e,
          a: fold(e.t),
          z: fold(e.x),
          // all of it, to look in
          b: fold('' + [e.t, e.p, e.g, e.x]),
        })),
      )
      .catch(() => (held[at] = 0)))
  const mod = (e: J) => e.metaKey || e.ctrlKey
  const odd = (e: J) => e.shiftKey || e.altKey
  const layerOf = (el: J) => el.closest('dialog,[popover]')
  const start = () =>
    d.querySelectorAll('[data-q]').forEach((list: J) => {
      const o = JSON.parse(list.dataset.q)
      const field = d.getElementById(o.f) as J
      const row = list.querySelector('template')
      if (list._qo || !field || !row) return
      list._qo = o
      o.f = field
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
        // an emptied field asks for nothing
        const all = field.value.trim() && (await load(o.s))
        const words = fold(field.value).match(/[^\s,]+/g)
        // (a comma is no word: it stands between the parts of what is looked in)
        // the last key pressed draws, whatever finished loading before it
        if (!words) {
          list.replaceChildren(...first)
          return (said.textContent = '')
        }
        // how many of the words its title has
        const rank = (e: J) => words.filter(x => e.a.includes(x)).length
        if (!all) {
          said.textContent = o.e
          return 0
        }
        const hits = all
          .filter(
            (e: J) =>
              // the index is a file of the site; still no address in it runs a script
              !/^(?!https?:)[^/?#]*:/.test(e.u) &&
              (!o.u ||
                o.u.some(
                  (u: string) =>
                    e.u.startsWith(u) &&
                    /^([/#]|\.html|$)/.test(e.u.slice(u.length)),
                )) &&
              words.every(x => e.b.includes(x)),
          )
          .sort((a: J, b: J) => rank(b) - rank(a))
        list.replaceChildren(
          row,
          ...hits.slice(0, o.m).map((e: J) => {
            const copy = row.content.cloneNode(true)
            // a word that is not there counts as very far
            const at = Math.min(...words.map(x => e.z.indexOf(x) >>> 0))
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
              ...e,
              x:
                (from ? '\u2026' : '') +
                e.x.slice(from, from + 140).replace(/[\ud800-\udbff]$/, '') +
                (e.x.length > from + 140 ? '\u2026' : ''),
            }
            const put = (s: string) =>
              s.replace(/\/_culm\/-(.)-/g, (_, k) => v[k])
            const walk = (n: J) => {
              if (n.data) n.data = put(n.data)
              // the build leaves an `href` or `src` only where it holds the address of the hit
              for (const a of n.attributes || []) a.value = put(a.value)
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
        // with nothing typed it sends no form around the field either
        if (e.key == 'Enter') {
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
        // one that opens in a new tab leaves the page as it is
        if (l && !mod(e) && !odd(e) && e.target.closest('a[href]'))
          (l.close || l.hidePopover).call(l)
      })
      if (d.activeElement == field) load(o.s)
    })
  d.addEventListener('keydown', (e: J) => {
    const key =
      e.key == '/' &&
      // a key pressed with nothing focused may come from the document, which has no `closest`
      !e.target.closest?.('input,textarea,select,[contenteditable]')
        ? '/'
        : mod(e) && !odd(e) && /^k$/i.test(e.key) && 'mod+k'
    if (!key || e.defaultPrevented) return
    // the first that this width shows, or whose closed layer can open
    const shut = (f: J) => {
      const l = layerOf(f)
      return l && !l.matches('[open],:popover-open') && l
    }
    const field = [...d.querySelectorAll('[data-q]')]
      .filter((l: J) => l._qo?.k?.includes(key))
      .map((l: J) => l._qo.f)
      .find(f => (shut(f)?.parentElement || f).getClientRects().length)
    if (!field) return
    e.preventDefault()
    const l = shut(field)
    if (l) (l.showModal || l.showPopover).call(l)
    field.focus()
  })
  start()
  d.addEventListener('culm:nav', start)
}
