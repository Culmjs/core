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
    // a table that is no array throws here
    list = JSON.parse(d.getElementById('culm-tools')!.textContent!).filter(
      Boolean,
    )
  } catch {
    return
  }
  let ctl: AbortController | undefined
  let last: string
  const F = (w as any).HTMLFormElement,
    Pr = Promise,
    has = Object.hasOwn,
    // read through HTMLFormElement.prototype so named controls inside `<form>` cannot clobber DOM methods or getters
    own = (x: any) => (x instanceof F ? F.prototype : x),
    on = (x: any, k: string, a?: any) => own(x)[k].call(x, a),
    // `field`: the parameter to change; the result's JSON leaves it out when there is none
    fail = (reason: string, field?: string) => ({
      ok: false,
      reason,
      field,
    }),
    find = (n: string, f = '') =>
      d.querySelector('[data-t' + f + '~="' + n + '"]') as HTMLElement | null,
    // the element the visitor presses, when it is visible: displayed, not inside a closed `details`, not inert, not
    // `aria-disabled` (a list button with no rows left), and inside every open modal `dialog` (one opened from another leaves only
    // the top one reachable). No options: an entrance animation starts at `visibility: hidden`
    shown = (e: any) => {
      const x = find(e.n, e.k == 't' ? 'f' : '')
      return (
        x &&
        on(x, 'checkVisibility') &&
        !on(x, 'closest', '[inert]') &&
        on(x, 'getAttribute', 'aria-disabled') != 'true' &&
        [...d.querySelectorAll('dialog:modal')].every(m => m.contains(x)) &&
        x
      )
    },
    names = () =>
      list
        .filter(shown)
        .map(e => e.n)
        .join(),
    act = (e: any, input: any): any => {
      const press = shown(e) as any,
        ek = e.k
      if (!press) return fail('not-ready')
      // the browser does not check input against the schema
      if (!input || typeof input != 'object' || Array.isArray(input))
        return fail('invalid')
      const { required = [], properties: props = {} } = e.i
      // own properties only: "constructor" is in every object
      for (const r of required) if (!has(input, r)) return fail('invalid', r)
      for (const k in input) {
        const p = has(props, k) && props[k],
          v = input[k]
        if (
          !has(input, k) ||
          !p ||
          typeof v != p.type ||
          (p.type == 'number' && !isFinite(v)) ||
          p.enum?.includes(v) == false ||
          v < p.minimum ||
          v > p.maximum
        )
          return fail('invalid', k)
      }
      const x = ek == 't' ? find(e.n) : press
      if (!x) return fail('not-ready')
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
      // a list button is busy while its rows are on the way, and a live node that writes ignores a second press
      const busy = () => on(x, 'getAttribute', 'aria-busy') == 'true',
        state = () => on(x, 'getAttribute', 'data-s-live')
      if (busy() || state() == 'sending') return fail('busy')
      // does the gesture, then gives the first result `done` has: asked with the count of writes in the gesture, then at each write.
      // After a timeout the observer leaves at the next write that has a result
      const wait = (done: (writes?: number) => any) =>
        new Pr(res => {
          const end = (v: any) => {
              if (!v) return
              o.disconnect()
              res(v)
            },
            o = new MutationObserver(() => end(done()))
          o.observe(x, { attributeFilter: ['aria-busy', 'data-s-live'] })
          go()
          end(done(o.takeRecords().length))
        })
      const go = () =>
        on(press, press instanceof F && ek != 'c' ? 'requestSubmit' : 'click')
      // a click returns once the button is not busy
      if (ek == 'c')
        return wait(() => {
          if (busy()) return
          const h = e.s && on(x, 'closest', '[data-s-' + e.s + ']')
          return e.s
            ? { state: h && on(h, 'getAttribute', 'data-s-' + e.s) }
            : {}
        })
      const form = (
        ek == 't' ? on(x, 'closest', 'form') : x
      ) as HTMLFormElement | null
      if (form) {
        const found: [HTMLInputElement, string][] = []
        // every field is found before one is written
        for (const k in e.p) {
          // exclude off-screen honeypot controls inside `.s-trap`
          const all = (
            [
              ...on(
                form,
                'querySelectorAll',
                '[' + (e.l ? 'data-key' : 'name') + '="' + e.p[k] + '"]',
              ),
            ] as HTMLInputElement[]
          ).filter(
            c =>
              !c.closest('.s-trap') &&
              c.type != 'hidden' &&
              // of a radio group, the choice with the value given
              (c.type != 'radio' || c.value == input[k]),
          )
          // a live script reads the first match; by name, a visible control is preferred
          const f = e.l ? all[0] : all.find(c => c.checkVisibility()) || all[0]
          if (f) found.push([f, k])
          else if (has(input, k)) return fail('invalid', k)
        }
        for (const [f, k] of found) {
          const given: any = input[k],
            // a tick box (a switch is one) or a radio
            tick = /kb|di/.test(f.type)
          let ok = true
          if (has(input, k))
            if (tick) {
              // pressed as a visitor presses it, and only when that changes it
              if (f.checked != !!given) f.click()
              ok = f.checked == !!given
            } else {
              f.value = given
              const v = f.value
              // never send other than what was given: a control may change it, and does not cap a script's write.
              // a textarea holds every line break as LF
              ok =
                v == ('' + given).replace(/\r\n?/g, '\n') &&
                !(f.maxLength >= 0 && v.length > f.maxLength)
              if (ok)
                for (const t of ['input', 'change'])
                  f.dispatchEvent(new Event(t, { bubbles: true }))
            }
          // a form that waits leaves an unmade choice to the visitor, whom the browser asks for it at the press
          if (!ok || !((e.w && tick) || f.checkValidity()))
            return fail('invalid', k)
        }
        // what is no parameter is the visitor's to put right, where the form waits
        if (e.w) {
          on(form, 'querySelector', '[type=submit]')?.focus()
          return { pending: 'visitor' }
        }
        if (!on(form, 'checkValidity')) return fail('invalid')
      } else if (e.p) return fail('invalid')
      // the live script writes data-s-live during the gesture, then once more when it settles. `loading` again is a later request,
      // which aborted this one: the outcome is unknown
      return e.l
        ? wait(writes => {
            if (writes) return
            if (writes == 0) return fail('not-started')
            const v = state()
            if (v == 'loading') return fail('timeout')
            if (!e.x) return { state: v }
            // `innerText` skips what is not displayed and never holds a control's value. At most 4,000 UTF-16 code units, and never half a character
            const all = on(x, 'checkVisibility')
              ? Reflect.get(own(x), 'innerText', x)
              : ''
            return {
              state: v,
              text: all.slice(0, 4e3).replace(/[\uD800-\uDBFF]$/, ''),
              truncated: all.length > 4e3,
            }
          })
        : go()
    },
    register = () => {
      ctl?.abort()
      ctl = new AbortController()
      last = names()
      for (const e of list.filter(shown)) {
        // one refused tool, thrown or rejected, does not stop the rest
        new Pr(r =>
          r(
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
                execute: async (input: any) => {
                  let t: any
                  return Pr.race([
                    act(e, input),
                    new Pr(
                      r => (t = setTimeout(() => r(fail('timeout')), 10000)),
                    ),
                  ]).finally(() => clearTimeout(t))
                },
              },
              { signal: ctl!.signal },
            ),
          ),
        ).catch(() => 0)
      }
    }
  let q: any
  const again = () => {
    q ||= setTimeout(() => {
      q = 0
      if (names() != last) register()
    }, 99)
  }
  register()
  // a layer that closes with a transition is displayed until that ends
  for (const t of ['resize', 'toggle', 'transitionend'])
    w.addEventListener(t, again, true)
  new MutationObserver(again).observe(d.documentElement, {
    attributes: true,
    childList: true,
    subtree: true,
  })
}
