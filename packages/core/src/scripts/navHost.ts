// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the page, the window and the fetched document are read through plain DOM calls
type J = any

/**
 * The shared script for in-place navigation. It ships as `(hostNav)(document, window)` minified by `npm run gen:scripts`, as a file of
 * its own (`_culm/nav.js`, with an integrity hash), on every page of a site with `navigation: 'swap'`. A click on a link to another page
 * of the site fetches that page and puts its `.s-site`, `<title>` and `<style>` in place of this page's, then runs the page's own inline
 * script text again (its hash is already in the one site policy). A page marked `data-n` other than `1` (a timeline, a GPU effect,
 * a script of a plug-in) is never taken over, and a fetched page that is marked so, fails, is not HTML, or needs a `_culm/` script this page did not
 * load is loaded in full with `location.assign`. The page tools, the list tools, the search and the tool scripts for agents are the exception: a swap adds their file, with its
 * integrity hash, once. One that fails to load takes its tag away, so the next page that needs it asks again. An element with `data-n-keep` and an `id` that the fetched
 * page also has is moved into the new page, not replaced.
 * The inline text is one string the compiler hashed, so it cannot be cut: the email listeners on `document` that it adds (which cannot be
 * deduped) are kept out by hiding `addEventListener` while it runs, once this page has them. Keep it plain: the minified text must
 * stay within the 2,500 byte budget. After the swap (a click, back or forward) it dispatches `culm:nav` on `document`, once, with
 * the new title and address in place; `pushState` runs after the title is replaced and before the new page goes in, so a listener on the history reads the new title and a relative address in the new page resolves against its own address.
 */
export function hostNav(d: Document, w: Window & typeof globalThis): void {
  const L = w.location,
    h = w.history,
    // the start of the email script: the page text holds its listeners when this is in it
    mark = '["pointerdown","f',
    // every inline script of a page: its own text, and the scheme's
    code = (x: Document) =>
      [...x.scripts].filter(s => !s.src && !s.type).map(s => s.text),
    no = () => 0,
    root = (x: Document) => x.documentElement,
    // `1`: a page that can change in place
    can = (x: Document) => (root(x).dataset.n as J) > 0,
    pol = (x: Document) =>
      (x.querySelector('[http-equiv*=Sec]') || root(x)).getAttribute('content'),
    // a page's own `<style>`: only Culm's base rules set `--s-brand` from this name, so one a host, a vendor or an island wrote before it is never taken for it, even one that reads the colour
    css = (x: Document) =>
      [...x.querySelectorAll('style')].find(s =>
        s.textContent!.includes('and:var(--s-brand-l'),
      ),
    // with its sorted `data-*` settings, so a redeploy that changes a tracker ID, a path or the consent reloads instead of swapping stale settings
    key = (s: HTMLScriptElement) =>
      ((s.getAttribute('src') as J) +
        Object.entries(s.dataset).sort()) as string,
    // the files of `x` this page has not loaded
    files = (x: Document) =>
      [...x.scripts].filter(
        s =>
          key(s).includes('/_culm/') &&
          ![...d.scripts].map(key).includes(key(s)),
      ),
    add = () => d.body.appendChild(d.createElement('script')),
    here = (u: { pathname: string; search: string }) => u.pathname + u.search
  let k = 0,
    mail: J = (code(d) + '').includes(mark),
    cur = here(L)
  const go = (u: string, push?: J) => {
    const id = ++k
    w.fetch(u)
      .then(
        (r): J =>
          r.ok &&
          r.url.startsWith(L.origin + '/') &&
          /html/.test(r.headers.get('content-type')!) &&
          // where the answer came from, which a redirect (`/about` to `/about/`) may have moved, travels with its own body
          r.text().then(t => [t, r.url + new URL(u).hash]),
      )
      // `false` is no list: it throws, and the page is loaded in full
      .then(([t, at]: J) => {
        const x = new w.DOMParser().parseFromString(t, 'text/html'),
          s = d.querySelector('.s-site'),
          n = x.querySelector('.s-site'),
          dStyle = css(d),
          xStyle = css(x)
        const more = files(x)
        if (
          // a later step: the catch below leaves it alone
          id != k ||
          !can(x) ||
          // the files a swap may add: each starts by itself on the page it finds. Any other needs a full load
          // its address holds `/_culm/` (`files`), which no name of a file does: these are its first 7 characters
          more.some(
            s =>
              !/^.{7}(page|search|agent|(list-|agent-)?tools)\.js$/.test(
                key(s),
              ),
          ) ||
          // a page of another build (a redeploy) has hashes this document's policy does not list
          pol(x) != pol(d) ||
          // with no `.s-site` here, `apply` throws before it changes anything
          !(n && dStyle && xStyle)
        )
          throw 0
        // `a`: nothing is given for it
        const apply = (a?: J) => {
          if (id != k) return
          s!.querySelectorAll<HTMLElement>('[data-n-keep]').forEach(
            o =>
              (a = x.getElementById(o.id)) &&
              // its tools are those of the page that comes
              (['t', 'tm'].map(k => (o.dataset[k] = a.dataset[k] || '')),
              a.replaceWith(o)),
          )
          // the way back finds this page where it was scrolled to
          if (push) {
            h.scrollRestoration = 'manual'
            // the entry keeps what other scripts wrote in it
            a = h.state || {}
            a.y = w.scrollY
            h.replaceState(a, '')
          }
          // the title, then the address, then the new page: a listener on the history reads the new title, and what the new page
          // names by a relative address (an image, a link) resolves against the new address
          d.title = x.title
          if (push) {
            h.pushState(null, '', at)
            push = -1
          }
          s!.replaceWith(n)
          dStyle.textContent = xStyle.textContent
          ;['lang', 'dir'].map(k => ((root(d) as J)[k] = (root(x) as J)[k]))
          ;[d, x].map(
            y =>
              (a = y.getElementById('culm-live')) &&
              (y == d ? a.remove() : d.body.append(a)),
          )
          // the states script does nothing once it has run; the email listeners are already on `document`
          code(x).map(c => {
            delete (d as J)._r
            if (mail) (d as J).addEventListener = no
            const t = add()
            // an error in it is the page's: it is reported, not thrown here
            t.text = c
            t.remove()
            delete (d as J).addEventListener
            mail |= c.includes(mark) as J
          })
          if ((a = (w as J).__culm)) a.scan(d.body)
          cur = here(L)
          // the address, title and page are the new ones: a page-view beacon reads them now
          d.dispatchEvent(new Event('culm:nav'))
          more.map(s => {
            const t = add()
            t.integrity = s.integrity
            // a tag that stays counts as a loaded file
            t.onerror = t.remove
            // the address as it was written, which `files` compares: a file that may be added has no settings
            t.src = key(s)
          })
          if ((a = d.querySelector('main'))) {
            a.tabIndex = -1
            a.focus({ preventScroll: true })
          }
          a = L.hash.slice(1)
          try {
            a = decodeURIComponent(a)
          } catch {
            /* malformed fragment: fall back to raw id */
          }
          a = d.getElementById(a)
          if (a) a.scrollIntoView()
          // the entry's own place; a new entry has none, which a browser reads as 0, the top
          else w.scrollTo(0, (h.state || 0).y)
        }
        return (d as J).startViewTransition &&
          !w.matchMedia('(prefers-reduced-motion)').matches
          ? // a swap that starts before this one has drawn skips it, and its `ready` and `finished` reject with nobody to take them
            ((t = (d as J).startViewTransition(apply)),
            t.ready.catch(no),
            t.finished.catch(no),
            t.updateCallbackDone)
          : apply()
      })
      .catch(
        () => (id == k || push < 0) && L[push > 0 ? 'assign' : 'replace'](u),
      )
  }
  d.addEventListener('click', (e: J) => {
    let a = e.target
    a = a.closest && a.closest('a[href]:not([download])')
    if (
      (!a as J) |
        e.defaultPrevented |
        e.button |
        e.metaKey |
        e.ctrlKey |
        e.shiftKey |
        e.altKey ||
      (a.getAttribute('target') || '_self') != '_self'
    )
      return
    const u = new URL(a.getAttribute('href'), L.href)
    // a page that is not marked 1 (a timeline, a GPU effect) is left to the browser
    if (u.origin != L.origin || here(u) == cur || !can(d)) return
    e.preventDefault()
    go(u.href, 1)
  })
  // back and forward between two pages of this document; a step to another place of the same page is the browser's
  w.addEventListener('popstate', () => {
    // whatever was still on its way is not what the visitor stepped to
    k++
    if (here(L) != cur) go(L.href)
  })
}
