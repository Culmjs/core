// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the page, the window and the fetched document are read through plain DOM calls
type J = any

/**
 * The shared script for in-place navigation. It ships as `(hostNav)(document, window)` minified by `npm run gen:scripts`, as a file of
 * its own (`_culm/nav.js`, with an integrity hash), on every page of a site with `navigation: 'swap'`. A click on a link to another page
 * of the site fetches that page and puts its `.s-site`, `<title>` and `<style>` in place of this page's, then runs the page's own inline
 * script text again (its hash is already in the one site policy). A page marked `data-n` other than `1` (a timeline, a GPU effect,
 * a tool table) is never taken over, and a fetched page that is marked so, fails, is not 200 HTML, or needs a `_culm/` script this page did not
 * load is loaded in full with `location.assign`. A swap never adds a script. An element with `data-n-keep` and an `id` that the fetched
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
    code = (x: Document) =>
      [...x.scripts].find(s => !s.src && !s.type) as HTMLScriptElement,
    no = () => 0,
    pol = (x: Document) =>
      (
        x.querySelector('meta[http-equiv=Content-Security-Policy]') ||
        x.documentElement
      ).getAttribute('content'),
    // a page's own `<style>`: only Culm's base rules set `--s-brand` from this name, so one a host, a vendor or an island wrote before it is never taken for it, even one that reads the colour
    css = (x: Document) =>
      [...x.querySelectorAll('style')].find(s =>
        s.textContent!.includes('and:var(--s-brand-l'),
      ),
    // include sorted `data-*` attributes so a redeploy changing tracker IDs, paths or consent reloads instead of swapping stale config
    files = (x: Document) =>
      [...x.scripts]
        .map(
          s => (s.getAttribute('src') as J) + Object.entries(s.dataset).sort(),
        )
        .filter(s => s.startsWith('/_culm/')),
    here = (u: { pathname: string; search: string } = L) =>
      u.pathname + u.search
  let k = 0,
    mail = !!code(d) && code(d).text.includes(mark),
    cur = here()
  const go = (u: string, push: number, y?: number) => {
    const id = ++k
    w.fetch(u)
      .then(r => {
        if (
          r.status == 200 &&
          r.url.startsWith(L.origin + '/') &&
          /html/.test(r.headers.get('content-type')!)
        )
          // where the answer came from, which a redirect (`/about` to `/about/`) may have moved, travels with its own body
          return r.text().then(t => [t, r.url + new URL(u).hash])
        throw 0
      })
      .then(([t, at]) => {
        if (id != k) return
        const x = new w.DOMParser().parseFromString(t, 'text/html'),
          s = d.querySelector('.s-site'),
          n = x.querySelector('.s-site'),
          dStyle = css(d),
          xStyle = css(x)
        let now: J = files(d)
        if (
          x.documentElement.getAttribute('data-n') != '1' ||
          !files(x).every(f => now.includes(f)) ||
          // a page of another build (a redeploy) has hashes this document's policy does not list
          pol(x) != pol(d) ||
          !(s && n && dStyle && xStyle)
        )
          throw 0
        const apply = () => {
          if (id != k) return
          let a: J
          s.querySelectorAll('[data-n-keep][id]').forEach(
            o => (a = x.getElementById(o.id)) && a.replaceWith(o),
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
            h.pushState({ y: 0 }, '', at)
            push = -1
          }
          s.replaceWith(n)
          dStyle.textContent = xStyle.textContent
          ;['lang', 'dir'].map(k =>
            (a = x.documentElement.getAttribute(k)) == null
              ? d.documentElement.removeAttribute(k)
              : d.documentElement.setAttribute(k, a),
          )
          if ((a = d.getElementById('culm-live'))) a.remove()
          if ((a = x.getElementById('culm-live'))) d.body.append(a)
          if ((a = code(x))) {
            // the states script does nothing once it has run; the email listeners are already on `document`
            delete (d as J)._r
            if (mail) (d as J).addEventListener = no
            const t = d.createElement('script')
            t.text = a.text
            try {
              d.body.append(t)
            } finally {
              t.remove()
              delete (d as J).addEventListener
            }
            mail = mail || a.text.includes(mark)
          }
          if ((w as J).__culm) (w as J).__culm.scan(d.body)
          cur = here()
          // the address, title and page are the new ones: a page-view beacon reads them now
          d.dispatchEvent(new Event('culm:nav'))
          if ((a = d.querySelector('main'))) {
            a.setAttribute('tabindex', '-1')
            a.focus({ preventScroll: true })
          }
          if ((a = L.hash.slice(1))) {
            try {
              a = decodeURIComponent(a)
            } catch {
              /* malformed fragment: fall back to raw id */
            }
            a = d.getElementById(a)
          }
          if (a) a.scrollIntoView()
          else w.scrollTo(0, y || 0)
        }
        return (d as J).startViewTransition &&
          !w.matchMedia('(prefers-reduced-motion:reduce)').matches
          ? // a swap that starts before this one has drawn skips it, and its `ready` and `finished` reject with nobody to take them
            ((now = (d as J).startViewTransition(apply)),
            now.ready.catch(no),
            now.finished.catch(no),
            now.updateCallbackDone)
          : apply()
      })
      .catch(
        () => (id == k || push < 0) && (push > 0 ? L.assign(u) : L.replace(u)),
      )
  }
  d.addEventListener('click', (e: J) => {
    const a = e.target.closest && e.target.closest('a[href]')
    if (
      !a ||
      e.defaultPrevented |
        e.button |
        e.metaKey |
        e.ctrlKey |
        e.shiftKey |
        e.altKey ||
      a.hasAttribute('download') ||
      (a.getAttribute('target') || '_self') != '_self'
    )
      return
    const u = new URL(a.getAttribute('href'), L.href)
    if (u.origin != L.origin || here(u) == cur) return
    e.preventDefault()
    // a page that is not marked 1 (a timeline, a GPU effect, a tool table) is loaded in full
    if (d.documentElement.getAttribute('data-n') == '1') go(u.href, 1)
    else L.assign(u.href)
  })
  // back and forward between two pages of this document; a step to another place of the same page is the browser's
  w.addEventListener('popstate', (e: J) => {
    // whatever was still on its way is not what the visitor stepped to
    k++
    if (here() != cur) go(L.href, 0, e.state && e.state.y)
  })
}
