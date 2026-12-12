/* eslint-disable @typescript-eslint/no-explicit-any -- the table is parsed JSON and the API has no types */
/**
 * The tool script. It ships as `(hostAgent)(document, window)`, minified by `npm run gen:scripts`, as `_culm/agent.js`, and reads
 * only the page's `#culm-tools` table and the marked elements. This file holds one function, no import and no object spread.
 * Keep it plain: the shipped text must stay within 3,456 bytes.
 */
export function hostAgent(d: Document, w: Window) {
  const mc = (d as any).modelContext
  if (!mc) return
  let list: any[]
  try {
    list = JSON.parse(d.getElementById('culm-tools')!.textContent!)
  } catch {
    return
  }
  if (!Array.isArray(list)) return
  let ctl: AbortController | undefined
  let last: string
  const fail = (reason: string) => ({ ok: false, reason: reason })
  // the element the visitor presses, when it is visible: displayed, not inside a closed `details`, not inert, not
  // `aria-disabled` (a list button with no rows left), and inside every open modal `dialog` (one opened from another leaves only
  // the top one reachable). No options: an entrance animation starts at `visibility: hidden`
  function shown(e: any) {
    if (!e || typeof e != 'object') return null
    const x = d.querySelector(
      '[data-t' + (e.k == 't' ? 'f' : '') + '~="' + e.n + '"]',
    ) as HTMLElement | null
    return x &&
      x.checkVisibility() &&
      !x.closest('[inert]') &&
      x.getAttribute('aria-disabled') != 'true' &&
      [...d.querySelectorAll('dialog:modal')].every(m => m.contains(x))
      ? x
      : null
  }
  const names = () =>
    list
      .filter(shown)
      .map(e => e.n)
      .join()
  // the browser does not check input against the schema
  function check(s: any, input: any) {
    if (!input || typeof input != 'object' || Array.isArray(input)) return false
    const props = (s && s.properties) || {}
    // own properties only: "constructor" is in every object
    for (const r of (s && s.required) || [])
      if (!Object.hasOwn(input, r)) return false
    for (const k in input) {
      if (!Object.hasOwn(input, k) || !Object.hasOwn(props, k)) return false
      const p = props[k],
        v = input[k]
      if (
        typeof v != p.type ||
        (p.type == 'number' && !Number.isFinite(v)) ||
        (p.enum && !p.enum.includes(v)) ||
        v < p.minimum ||
        v > p.maximum
      )
        return false
    }
    return true
  }
  function fill(form: Element, e: any, input: any) {
    const found: [HTMLInputElement, string][] = []
    // every field is found before one is written
    for (const k in e.p) {
      if (!Object.hasOwn(input, k)) continue
      const all = [
        ...form.querySelectorAll(
          '[' + (e.l ? 'data-key' : 'name') + '="' + e.p[k] + '"]',
        ),
      ] as HTMLInputElement[]
      // a live script reads the first match; by name, a hidden control may come first
      const f = e.l
        ? all[0]
        : all.find(x => x.type != 'hidden' && x.checkVisibility()) ||
          all.find(x => x.type != 'hidden')
      if (!f) return false
      found.push([f, '' + input[k]])
    }
    for (const [f, given] of found) {
      // a textarea holds every line break as LF
      const v = f.type == 'textarea' ? given.replace(/\r\n?/g, '\n') : given
      f.value = v
      // never send other than what was given: a control may change it, and does not cap a script's write
      if (f.value != v || (f.maxLength >= 0 && v.length > f.maxLength))
        return false
      for (const t of ['input', 'change'])
        f.dispatchEvent(new Event(t, { bubbles: true }))
    }
    return true
  }
  // the live script writes data-s-live during the gesture, then once more when it settles. `loading` again is a later request,
  // which aborted this one: the outcome is unknown
  function settle(
    x: unknown,
    node: HTMLElement,
    go: () => void,
    onOff: (f: () => void) => void,
  ) {
    return new Promise(res => {
      const o = new MutationObserver(() => {
        const v = node.getAttribute('data-s-live')
        o.disconnect()
        // `innerText` skips what is not displayed and never holds a control's value. At most 4,000 UTF-16 code units, and never half a character
        res(
          v == 'loading'
            ? fail('timeout')
            : x
              ? {
                  state: v,
                  text: node.checkVisibility()
                    ? node.innerText
                        .slice(0, 4e3)
                        .replace(/[\uD800-\uDBFF]$/, '')
                    : '',
                }
              : { state: v },
        )
      })
      onOff(() => o.disconnect())
      o.observe(node, { attributes: true, attributeFilter: ['data-s-live'] })
      go()
      if (!o.takeRecords().length) {
        o.disconnect()
        res(fail('not-started'))
      }
    })
  }
  function act(e: any, input: any, onOff: (f: () => void) => void): any {
    const press = shown(e) as any
    if (!press) return fail('not-ready')
    if (!check(e.i, input)) return fail('invalid')
    const x =
      e.k == 't'
        ? (d.querySelector('[data-t~="' + e.n + '"]') as HTMLElement | null)
        : press
    if (!x) return fail('not-ready')
    if (e.k == 'c') {
      // a list button is busy while its rows are on the way; the call returns once they show
      const busy = () => press.getAttribute('aria-busy') == 'true'
      if (busy()) return fail('busy')
      press.click()
      return new Promise(res => {
        const end = () => {
          if (busy()) return
          o.disconnect()
          const h = e.s && press.closest('[data-s-' + e.s + ']')
          res(e.s ? { state: h && h.getAttribute('data-s-' + e.s) } : {})
        }
        const o = new MutationObserver(end)
        setTimeout(() => (o.disconnect(), res(fail('timeout'))), 2e3)
        o.observe(press, { attributes: true })
        end()
      })
    }
    if (e.k == 'a') {
      let reply: (v: any) => void
      const got = new Promise(r => (reply = r))
      const ev = new CustomEvent('culm-act', {
        cancelable: true,
        detail: { name: e.n, input: input, reply: reply! },
      })
      press.dispatchEvent(ev)
      // a reply is passed on as a JSON copy; one that cannot be copied is null
      return ev.defaultPrevented
        ? got.then(v => {
            try {
              return JSON.parse(JSON.stringify(v))
            } catch {
              return null
            }
          })
        : fail('not-ready')
    }
    const form = (e.k == 't' ? x.closest('form') : x) as HTMLFormElement | null
    if (form) {
      if (!fill(form, e, input) || !form.checkValidity()) return fail('invalid')
      if (e.w) {
        const b = form.querySelector('[type=submit]') as HTMLElement | null
        if (b) b.focus()
        return { pending: 'visitor' }
      }
    } else if (e.p) return fail('invalid')
    const go = () =>
      press.tagName == 'FORM' ? press.requestSubmit() : press.click()
    return e.l ? settle(e.x, x!, go, onOff) : go()
  }
  function call(e: any, input: any) {
    let t: any
    let off: (() => void) | undefined
    return Promise.race([
      new Promise(r => r(act(e, input, f => (off = f)))),
      new Promise(
        r => (t = setTimeout(() => (off && off(), r(fail('timeout'))), 10000)),
      ),
    ]).finally(() => clearTimeout(t))
  }
  function register() {
    if (ctl) ctl.abort()
    ctl = new AbortController()
    last = names()
    for (const e of list.filter(shown)) {
      try {
        Promise.resolve(
          mc.registerTool(
            {
              name: e.n,
              description: e.d,
              inputSchema: e.i,
              annotations: {
                readOnlyHint: e.c == 'r',
                consequentialHint: e.c == 's',
                untrustedContentHint: e.k == 'a' || !!e.x,
              },
              execute: (input: any) => call(e, input),
            },
            { signal: ctl.signal },
          ),
        ).catch(() => {})
      } catch {
        /* one refused tool does not stop the rest */
      }
    }
  }
  let q: any
  const again = () => {
    q =
      q ||
      setTimeout(() => {
        q = 0
        if (names() != last) register()
      }, 99)
  }
  register()
  w.addEventListener('resize', again)
  d.addEventListener('toggle', again, true)
  new MutationObserver(again).observe(d.documentElement, {
    attributes: true,
    childList: true,
    subtree: true,
  })
}
