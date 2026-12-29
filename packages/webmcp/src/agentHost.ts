/* eslint-disable @typescript-eslint/no-explicit-any -- the table is parsed JSON and the API has no types */
/**
 * The tool script. It ships as `(hostAgent)(document, window)`, minified by `npm run gen:scripts`, as `_culm/agent.js`, and reads
 * only the page's `#culm-tools` table and the marked elements. This file holds one function, no import and no object spread.
 * Keep it plain: the shipped text must stay within 3,456 bytes.
 */
export function hostAgent(d: Document, w: Window) {
  const mc = (d as any).modelContext
  if (!mc) return
  let ctl: AbortController | undefined
  let last: string
  let q: any
  // the table is read again each time: a page changed in place brings its own
  const F = (w as any).HTMLFormElement,
    Pr = Promise,
    has = Object.hasOwn,
    // read through HTMLFormElement.prototype so named controls inside `<form>` cannot clobber DOM methods or getters
    on = (x: any, k: string, a?: any) =>
      (x instanceof F ? F.prototype : x)[k].call(x, a),
    // `field`: the parameter to change; the result's JSON leaves it out when there is none
    fail = (reason: string, field?: string) => ({
      ok: false,
      reason,
      field,
    }),
    find = (n: string, f = '') =>
      d.querySelector('[data-t' + f + '~="' + n + '"]') as HTMLElement | null,
    // displayed, and neither it nor anything around it is inert or `aria-disabled` (a list button with no rows left)
    seen = (x: any) =>
      on(x, 'checkVisibility') &&
      !on(x, 'closest', '[inert],[aria-disabled=true],:disabled'),
    // the element the visitor presses, when it is visible: displayed, not inside a closed `details`, not inert, not
    // `aria-disabled`, and inside every open modal `dialog` (one opened from another leaves only
    // the top one reachable). No options: an entrance animation starts at `visibility: hidden`
    shown = (e: any) => {
      const x = find(e.n, e.k == 't' ? 'f' : '')
      return (
        x &&
        seen(x) &&
        [...d.querySelectorAll('dialog:modal')].every(m => m.contains(x)) &&
        x
      )
    },
    act = async (e: any, input: any): Promise<any> => {
      const press = shown(e) as any,
        ek = e.k,
        // for any other kind, what is pressed
        x = find(e.n) as any
      if (!press || !x) return fail('not-ready')
      // the browser does not check input against the schema
      if (Object(input) !== input || Array.isArray(input))
        return fail('invalid')
      const { required = [], properties: props = {} } = e.i
      // own properties only: "constructor" is in every object
      for (const k of [...required, ...Object.keys(input)]) {
        const p = has(props, k) && props[k],
          v = input[k]
        if (
          !has(input, k) ||
          // an input with no property has no type
          typeof v != p.type ||
          // of a string anything goes, and a boolean is finite
          (p.type < 's' && !isFinite(v)) ||
          p.enum?.includes(v) == false ||
          v < p.minimum ||
          v > p.maximum ||
          v.length > p.maxLength
        )
          return fail('invalid', k)
      }
      if (ek == 'a') {
        // a reply is passed on as a JSON copy; one that cannot be copied is null
        return new Pr(
          reply =>
            press.dispatchEvent(
              new CustomEvent('culm-act', {
                cancelable: true,
                detail: { ...e.a, input, reply },
              }),
              // nobody took it
            ) && reply(fail('not-ready')),
        )
          .then(v => JSON.parse(JSON.stringify(v)))
          .catch(() => null)
      }
      // a list button is busy while its rows are on the way, and a live node that writes ignores a second press.
      // `_s`: a call waits for this node. `loading` cannot say so, as a page is written with it
      const busy = () => on(x, 'getAttribute', 'aria-busy') == 'true',
        state = () => on(x, 'getAttribute', 'data-s-live')
      if (busy() || state() == 'sending' || (x as any)._s) return fail('busy')
      // does the gesture, then gives the first result `done` has: asked with the count of writes in the gesture, then at each write.
      // After a timeout the observer leaves at the next write that has a result
      const wait = (done: (writes?: number) => any) =>
        new Pr(res => {
          const end = (v: any) => {
              if (!v) return
              ;(x as any)._s = 0
              o.disconnect()
              res(v)
            },
            o = new MutationObserver(() => end(done()))
          o.observe(x, { attributeFilter: ['aria-busy', 'data-s-live'] })
          ;(x as any)._s = 1
          go()
          end(done(o.takeRecords().length))
        })
      let kept: any, miss: any
      const go = () =>
        on(press, press instanceof F && ek != 'c' ? 'requestSubmit' : 'click')
      // a click returns once the button is not busy
      if (ek == 'c')
        return wait(
          (h: any) =>
            !busy() && {
              // with no state to tell, the result's JSON is {}. The scheme is no attribute: it is the second class of `.s-site`
              state:
                (h = e.s && on(x, 'closest', '[' + e.s + ']')) &&
                (on(h, 'getAttribute', e.s) || h.classList[1].slice(9)),
            },
        )
      const form = on(x, 'closest', 'form') as HTMLFormElement | null
      if (form) {
        const tell = (f: Element) =>
            ['input', 'change'].map(t =>
              f.dispatchEvent(new Event(t, { bubbles: true })),
            ),
          // a refused call leaves every field as it was: no tick the visitor did not give, no value the next call would send
          // `old`: its own events take entries out of `was`
          refuse = (k?: string, why = 'invalid', old = was) => {
            for (const [c, value, checked] of old)
              if (c.value != value || c.checked != checked) {
                c.value = value
                c.checked = checked
                tell(c)
              }
            // the script of `data-vf` takes the marks back: those events were not the visitor's
            ;(d as any)._B?.(old)
            return fail(why, k)
          },
          // the table's selector passes over the spam trap and what is switched off, such as a question that does not show now
          at = (k: string) => {
            const all = (
              [...on(form, 'querySelectorAll', e.p[k])] as HTMLInputElement[]
            ).filter(
              c =>
                // of a radio group, the choice with the value given
                c.type != 'radio' ||
                (has(input, k) ? c.value == input[k] : c.checked),
            )
            // a live script reads the first match; by name, a visible control is preferred
            return (!e.l && all.find(seen)) || all[0]
          },
          // a checkbox (a switch is one) or a radio
          tick = (f: any) => /kb|di/.test(f.type)
        // what is no control has neither, so it never differs. `_fu`: the visitor changed it, so it follows no site value
        let was = [...on(form, 'querySelectorAll', '*')].map(c => [
            c,
            c.value,
            c.checked,
            c._fu,
          ]),
          // an answer may open the question of another, whatever their order: each is written once, when its question is there
          left = Object.keys(props)
        // no other call may fill it meanwhile
        ;(x as any)._s = 1
        // once for each is enough for a chain of them
        // eslint-disable-next-line @typescript-eslint/no-unused-vars -- counted only
        for (const _ of left) {
          left = left.filter(k => {
            const f = at(k),
              given = input[k]
            // in the order of the tool's own list, whatever order they were given in
            return (
              has(input, k) &&
              (!f ||
                (tick(f)
                  ? // pressed as a visitor presses it, so only one they can see, and only when that changes it
                    f.checked != !!given && (!seen(f) || f.click())
                  : ((f.value = given), tell(f), 0)))
            )
          })
          // the page may answer a change a moment later (a mutation observer)
          await 0
        }
        ;(x as any)._s = 0
        for (const k in e.p) {
          const got = has(input, k),
            f = at(k)
          if (!f) {
            // named with every other one, and nothing is sent: a value must not be dropped without a word
            if (got) miss = miss ? miss + ',' + k : k
            continue
          }
          let bad: any
          if (!got) {
            // left out: what it holds is sent, and the answer names it unless it is what the field starts with
            if (
              (/kb/.test(f.type) ? f.checked : f.value) !=
              (props[k].default ?? '')
            )
              (kept ||= []).push(k)
          } else
            // never send other than what was given: a control may change it. A textarea holds every line break as LF
            bad = tick(f)
              ? f.checked != !!input[k]
              : f.value != ('' + input[k]).replace(/\r\n?/g, '\n')
          if (bad || !f.checkValidity()) return refuse(k)
        }
        if (miss) return refuse(miss)
        // where the form waits, what is no parameter is the visitor's to put right; the second script put its own function here
        if (e.w) {
          // that script looks for the words up to a second: what the visitor changes meanwhile stays theirs, a choice with its whole group
          form.oninput = (ev: any) => {
            const group = ev.target.closest('fieldset,label:not(fieldset *)')
            was = was.filter(r => !group?.contains(r[0]))
          }
          return e.w(form, input, at, refuse, kept)
        }
        if (!on(form, 'checkValidity')) return refuse()
        // a form whose every submit button is switched off is not the visitor's to send now
        if (
          // the call submits it, and no trigger does
          press == form &&
          on(form, 'querySelector', '[type=submit]') &&
          !on(form, 'querySelector', '[type=submit]:enabled')
        )
          return refuse(miss, 'not-ready')
      } else if (e.p) return fail('invalid')
      // the live script writes data-s-live during the gesture, then once more when it settles. `loading` again is a later request,
      // which aborted this one: the outcome is unknown
      return e.l
        ? wait((writes, v = state()) =>
            writes
              ? 0
              : writes == 0
                ? fail('not-started')
                : v == 'loading'
                  ? fail('timeout')
                  : { state: v, kept },
          )
        : go()
    },
    register = () => {
      let now: any[] = []
      try {
        // an entry with no name waits for the second script
        now = JSON.parse(
          d.querySelector('#culm-tools')!.textContent!,
          // a description can hold words of the page, so of a stranger: none hides a character or goes on for ever,
          // and 50 choices of 170 characters each, key and words, fit.
          // The two joiners are letters of a word
          (k, v) =>
            // `d` of a tool, `description` of a parameter
            /^d(esc|$)/.test(k) && v?.replace
              ? v.slice(0, 9e3).replace(/[^\P{C}\u200c\u200d]/gu, ' ')
              : v,
        ).filter((e: any) => e?.n && shown(e))
      } catch {
        // no table, or not one: no tools
      }
      const text = JSON.stringify(now)
      if (text == last) return
      ctl?.abort()
      ctl = new AbortController()
      last = text
      for (const e of now) {
        // one refused tool, thrown or rejected, does not stop the rest
        new Pr(r =>
          r(
            mc.registerTool(
              {
                name: e.n,
                description: e.d,
                inputSchema: e.i,
                annotations: e.h,
                execute: (
                  (w as any)._culmTool ||
                  // the browser gives a second argument of its own
                  ((_: any, f: any) => (i: any) => f(i))
                )(
                  e,
                  // the second script makes the call itself, to know when it ends
                  async (input: any, reply = act(e, input)) =>
                    Pr.race([
                      reply,
                      new Pr(r => setTimeout(r, 1e4, fail('timeout'))),
                    ]),
                  act,
                ),
              },
              // it has the `signal` the browser asks for
              ctl,
            ),
          ),
        ).catch(() => 0)
      }
    }
  const again = () =>
    (q ||= setTimeout(() => {
      q = 0
      // a layer that closes with a transition is displayed until that ends, by an event that varies.
      // shortcut: the browser does not list the slide of a `details`, so its tool stays listed until the next change; a call is refused
      if (d.getAnimations().some(a => (a as any).transitionProperty)) again()
      register()
    }, 99))
  register()
  ;['resize', 'toggle', 'culm:nav'].map(t =>
    // the last one at once
    w.addEventListener(t, t > 'd' ? again : register, true),
  )
  // a browser takes 1 as true
  new MutationObserver(again).observe(d.documentElement, {
    attributes: 1 as any,
    childList: 1 as any,
    subtree: 1 as any,
  })
}
