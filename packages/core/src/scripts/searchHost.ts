// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the page and the fetched index are read through plain DOM calls
type J = any

/**
 * The search of a list with `search` (compile/search.ts). It ships as `(hostSearch)(document, window)` minified by `npm run gen:scripts`,
 * as a file of its own (`_culm/search.js`), only on pages with such a list. `data-q` on the list holds its settings: `f` the DOM id of the
 * field, `m` the most rows, `u` the addresses it keeps to, `k` the keys, `s` the index, and the words `c` (before the number of hits), `n`
 * (none) and `e` (the index did not load). The index is fetched when the field first gets the focus, and again after a failure.
 */
export function hostSearch(d: Document, w: Window): void {
  // letters that hold no mark that could go
  const plain: Record<string, string> = {
    ß: 'ss',
    æ: 'ae',
    œ: 'oe',
    ø: 'o',
    ł: 'l',
    ı: 'i',
    '\u0671': '\u0627',
  }
  // marks go, and the Arabic letters yeh and kaf are read as the Persian ones, and the digits of both as 0 to 9; a joiner between two letters is not typed by everyone
  const fold = (s: string) =>
    s
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\p{M}\u200c\u0640]/gu, '')
      .replace(/[\u064a\u0649]/g, '\u06cc')
      .replace(/\u0643/g, '\u06a9')
      .replace(/[\u0660-\u0669\u06f0-\u06f9]/g, c =>
        String(c.charCodeAt(0) & 15),
      )
      .replace(/[ßæœøłı\u0671]/g, c => plain[c]!)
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
      if (list._qo || !field || !row) return
      list._qo = o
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
                  (
                    e.u.split('#')[0].replace(/(\/index)?\.html?$/, '') + '/'
                  ).startsWith(u + '/'),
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
                for (const a of [...(n.attributes || [])])
                  if (a.value.includes('/_culm/-')) {
                    a.value = put(a.value)
                    // an address of another scheme than these is not set
                    if (
                      /^(href|src)$/.test(a.name) &&
                      /^(?!https?:|mailto:)[^/?#]*:/i.test(a.value)
                    )
                      n.removeAttribute(a.name)
                  }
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
        const away = e.metaKey || e.ctrlKey || e.shiftKey || e.altKey
        if (l && !away && e.target.closest('a[href]'))
          if (l.close) l.close()
          else l.hidePopover()
      })
      if (d.activeElement == field) load(o.s)
    })
  d.addEventListener('keydown', (e: J) => {
    const key =
      e.key == '/' &&
      // a key pressed with nothing focused may come from the document, which has no `closest`
      !e.target.closest?.('input,textarea,select,[contenteditable]')
        ? '/'
        : (e.metaKey || e.ctrlKey) &&
            !e.altKey &&
            !e.shiftKey &&
            e.key.toLowerCase() == 'k'
          ? 'mod+k'
          : 0
    if (!key || e.defaultPrevented) return
    // the first that this width shows, or whose closed layer can open
    const shut = (f: J) => {
      const l = layerOf(f)
      return l && !l.matches('[open],:popover-open') && l
    }
    const field = [...d.querySelectorAll('[data-q]')]
      .filter((l: J) => l._qo?.k?.includes(key))
      .map((l: J) => d.getElementById(l._qo.f) as J)
      .find(f => f && (shut(f)?.parentElement || f).getClientRects().length)
    if (!field) return
    e.preventDefault()
    const l = shut(field)
    if (l)
      if (l.showModal) l.showModal()
      else l.showPopover()
    field.focus()
  })
  start()
  d.addEventListener('culm:nav', start)
}
