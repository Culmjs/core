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
  const F = (w as any).HTMLFormElement,
    Pr = Promise,
    has = Object.hasOwn,
    isF = (x: any) => !!(F && x instanceof F),
    // call through HTMLFormElement.prototype so named controls inside `<form>` cannot clobber DOM methods or getters
    on = (x: any, k: string, a?: any) =>
      (isF(x) ? F.prototype[k] : x[k]).call(x, a),
    fail = (reason: string) => ({ ok: false, reason }),
    find = (n: string, f = '') =>
      d.querySelector('[data-t' + f + '~="' + n + '"]') as HTMLElement | null,
    // the element the visitor presses, when it is visible: displayed, not inside a closed `details`, not inert, not
    // `aria-disabled` (a list button with no rows left), and inside every open modal `dialog` (one opened from another leaves only
    // the top one reachable). No options: an entrance animation starts at `visibility: hidden`
    shown = (e: any) => {
      if (!e || typeof e != 'object') return null
      const x = find(e.n, e.k == 't' ? 'f' : '')
      return x &&
        on(x, 'checkVisibility') &&
        !on(x, 'closest', '[inert]') &&
        on(x, 'getAttribute', 'aria-disabled') != 'true' &&
        [...d.querySelectorAll('dialog:modal')].every(m => m.contains(x))
        ? x
        : null
    },
    names = (xs = list.filter(shown)) => xs.map(e => e.n).join(),
    act = (e: any, input: any, onOff: (f: () => void) => void): any => {
      const press = shown(e) as any,
        ek = e.k
      if (!press) return fail('not-ready')
      // the browser does not check input against the schema
      if (!input || typeof input != 'object' || Array.isArray(input))
        return fail('invalid')
      const s = e.i || {},
        props = s.properties || {}
      // own properties only: "constructor" is in every object
      for (const r of s.required || [])
        if (!has(input, r)) return fail('invalid')
      for (const k in input) {
        const p = has(props, k) && props[k],
          v = input[k]
        if (
          !has(input, k) ||
          !p ||
          typeof v != p.type ||
          (p.type == 'number' && !Number.isFinite(v)) ||
          (p.enum && !p.enum.includes(v)) ||
          v < p.minimum ||
          v > p.maximum
        )
          return fail('invalid')
      }
      const x = ek == 't' ? find(e.n) : press
      if (!x) return fail('not-ready')
      if (ek == 'c') {
        // a list button is busy while its rows are on the way; the call returns once they show
        const busy = () => on(press, 'getAttribute', 'aria-busy') == 'true'
        if (busy()) return fail('busy')
        on(press, 'click')
        return new Pr(res => {
          let tm: any
          const end = () => {
            if (busy()) return
            clearTimeout(tm)
            o.disconnect()
            const h = e.s && on(press, 'closest', '[data-s-' + e.s + ']')
            res(
              e.s ? { state: h && on(h, 'getAttribute', 'data-s-' + e.s) } : {},
            )
          }
          const o = new MutationObserver(end)
          tm = setTimeout(() => (o.disconnect(), res(fail('timeout'))), 2e3)
          o.observe(press, { attributes: true })
          end()
        })
      }
      if (ek == 'a') {
        let reply: (v: any) => void
        const got = new Pr(r => (reply = r)),
          ev = new CustomEvent('culm-act', {
            cancelable: true,
            detail: { name: e.n, input, reply: reply! },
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
      const form = (
        ek == 't' ? on(x, 'closest', 'form') : x
      ) as HTMLFormElement | null
      if (form) {
        const found: [HTMLInputElement, string][] = []
        // every field is found before one is written
        for (const k in e.p) {
          if (!has(input, k)) continue
          // exclude off-screen honeypot controls inside `.s-trap`
          const all = (
            [
              ...on(
                form,
                'querySelectorAll',
                '[' + (e.l ? 'data-key' : 'name') + '="' + e.p[k] + '"]',
              ),
            ] as HTMLInputElement[]
          ).filter(c => !c.closest('.s-trap') && (e.l || c.type != 'hidden'))
          // a live script reads the first match; by name, a visible control is preferred
          const f = e.l ? all[0] : all.find(c => c.checkVisibility()) || all[0]
          if (!f) return fail('invalid')
          found.push([f, '' + input[k]])
        }
        for (const [f, given] of found) {
          // a textarea holds every line break as LF
          const v = f.type == 'textarea' ? given.replace(/\r\n?/g, '\n') : given
          f.value = v
          // never send other than what was given: a control may change it, and does not cap a script's write
          if (f.value != v || (f.maxLength >= 0 && v.length > f.maxLength))
            return fail('invalid')
          ;['input', 'change'].map(t =>
            f.dispatchEvent(new Event(t, { bubbles: true })),
          )
        }
        if (!on(form, 'checkValidity')) return fail('invalid')
        if (e.w) {
          const b = on(
            form,
            'querySelector',
            '[type=submit]',
          ) as HTMLElement | null
          if (b) b.focus()
          return { pending: 'visitor' }
        }
      } else if (e.p) return fail('invalid')
      const go = () =>
        (F ? isF(press) : press.tagName == 'FORM')
          ? on(press, 'requestSubmit')
          : press.click()
      // the live script writes data-s-live during the gesture, then once more when it settles. `loading` again is a later request,
      // which aborted this one: the outcome is unknown
      return e.l
        ? new Pr(res => {
            const o = new MutationObserver(() => {
              const v = on(x, 'getAttribute', 'data-s-live')
              o.disconnect()
              // `innerText` skips what is not displayed and never holds a control's value. At most 4,000 UTF-16 code units, and never half a character
              res(
                v == 'loading'
                  ? fail('timeout')
                  : e.x
                    ? {
                        state: v,
                        text: on(x, 'checkVisibility')
                          ? (isF(x)
                              ? Reflect.get(F.prototype, 'innerText', x)
                              : x.innerText
                            )
                              .slice(0, 4e3)
                              .replace(/[\uD800-\uDBFF]$/, '')
                          : '',
                      }
                    : { state: v },
              )
            })
            onOff(() => o.disconnect())
            o.observe(x, { attributes: true, attributeFilter: ['data-s-live'] })
            go()
            if (!o.takeRecords().length) {
              o.disconnect()
              res(fail('not-started'))
            }
          })
        : go()
    },
    register = () => {
      if (ctl) ctl.abort()
      ctl = new AbortController()
      const got = list.filter(shown)
      last = names(got)
      for (const e of got) {
        try {
          Pr.resolve(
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
                execute: (input: any) => {
                  let t: any, off: (() => void) | undefined
                  return Pr.race([
                    new Pr(r => r(act(e, input, f => (off = f)))),
                    new Pr(
                      r =>
                        (t = setTimeout(
                          () => (off && off(), r(fail('timeout'))),
                          10000,
                        )),
                    ),
                  ]).finally(() => clearTimeout(t))
                },
              },
              { signal: ctl.signal },
            ),
          ).catch(() => 0)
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
