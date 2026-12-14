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
    mark = '["pointerdown","focusin"',
    code = (x: Document) =>
      [...x.scripts].find(s => !s.src && !s.type) as HTMLScriptElement,
    pol = (x: Document) => {
      const m = x.querySelector('meta[http-equiv=Content-Security-Policy]')
      return m && m.getAttribute('content')
    },
    files = (x: Document) =>
      [...x.scripts]
        .map(s => s.getAttribute('src') || '')
        .filter(s => /^\/_culm\//.test(s))
  let k = 0,
    mail = !!code(d) && code(d).text.includes(mark),
    cur = L.pathname + L.search
  const go = (u: string, push: number, y?: number) => {
    const id = ++k
    w.fetch(u)
      .then(r =>
        r.status == 200 &&
        r.url.startsWith(L.origin + '/') &&
        /html/.test(r.headers.get('content-type') || '')
          ? // where the answer came from, which a redirect (`/about` to `/about/`) may have moved, travels with its own body
            r.text().then(t => [t, r.url + new URL(u).hash])
          : Promise.reject(),
      )
      .then(([t, at]) => {
        if (id != k) return
        const x = new w.DOMParser().parseFromString(t, 'text/html'),
          here = files(d)
        if (
          x.documentElement.getAttribute('data-n') != '1' ||
          !files(x).every(f => here.includes(f)) ||
          // a page of another build (a redeploy) has hashes this document's policy does not list
          pol(x) != pol(d)
        )
          return L.assign(u)
        const apply = () => {
          if (id != k) return
          const s = d.querySelector('.s-site')!,
            n = x.querySelector('.s-site')!,
            c = x.getElementById('culm-live'),
            e = code(x) as J
          s.querySelectorAll('[data-n-keep][id]').forEach(o => {
            const f = x.getElementById(o.id)
            if (f) f.replaceWith(o)
          })
          // the way back finds this page where it was scrolled to
          if (push) {
            h.scrollRestoration = 'manual'
            h.replaceState({ y: w.scrollY }, '')
          }
          // the title, then the address, then the new page: a listener on the history reads the new title, and what the new page
          // names by a relative address (an image, a link) resolves against the new address
          d.title = x.title
          if (push) h.pushState({ y: 0 }, '', at)
          s.replaceWith(n)
          d.querySelector('style')!.textContent =
            x.querySelector('style')!.textContent
          ;['lang', 'dir'].forEach(a => {
            const v = x.documentElement.getAttribute(a)
            if (v == null) d.documentElement.removeAttribute(a)
            else d.documentElement.setAttribute(a, v)
          })
          const o = d.getElementById('culm-live')
          if (o) o.remove()
          if (c) d.body.append(c)
          if (e) {
            // the states script does nothing once it has run; the email listeners are already on `document`
            delete (d as J)._r
            if (mail) (d as J).addEventListener = () => {}
            const t = d.createElement('script')
            t.text = e.text
            try {
              d.body.append(t)
            } finally {
              t.remove()
              delete (d as J).addEventListener
            }
            mail = mail || e.text.includes(mark)
          }
          if ((w as J).__culm) (w as J).__culm.scan(d.body)
          cur = L.pathname + L.search
          // the address, title and page are the new ones: a page-view beacon reads them now
          d.dispatchEvent(new Event('culm:nav'))
          const m = d.querySelector('main')
          if (m) {
            m.setAttribute('tabindex', '-1')
            m.focus({ preventScroll: true })
          }
          let a: J = L.hash.slice(1)
          if (a) {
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
        let v: J
        return (d as J).startViewTransition &&
          !w.matchMedia('(prefers-reduced-motion:reduce)').matches
          ? // a swap that starts before this one has drawn skips it, and its `ready` rejects with nobody to take it
            ((v = (d as J).startViewTransition(apply)),
            v.ready.catch(() => 0),
            v.updateCallbackDone)
          : apply()
      })
      .catch(() => id == k && L.assign(u))
  }
  d.addEventListener('click', (e: J) => {
    const a = e.target.closest && e.target.closest('a[href]')
    if (
      !a ||
      e.defaultPrevented ||
      e.button ||
      e.metaKey ||
      e.ctrlKey ||
      e.shiftKey ||
      e.altKey ||
      a.hasAttribute('download') ||
      (a.getAttribute('target') || '_self') != '_self'
    )
      return
    const u = new URL(a.getAttribute('href'), L.href)
    if (u.origin != L.origin || u.pathname + u.search == cur) return
    e.preventDefault()
    // a page that is not marked 1 (a timeline, a GPU effect, a tool table) is loaded in full
    if (d.documentElement.getAttribute('data-n') == '1') go(u.href, 1)
    else L.assign(u.href)
  })
  // back and forward between two pages of this document; a step to another place of the same page is the browser's
  w.addEventListener('popstate', (e: J) => {
    // whatever was still on its way is not what the visitor stepped to
    k++
    if (L.pathname + L.search != cur) go(L.href, 0, e.state && e.state.y)
  })
}
