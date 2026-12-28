/* eslint-disable @typescript-eslint/no-explicit-any -- the table is parsed JSON and the live script's objects have no types here */
/**
 * The second tool script, on a page whose table has an entry that needs it (`{ "m": … }`): `_culm/agent-tools.js`, minified by
 * `npm run gen:scripts`, within 3,456 bytes as the first one. It unwraps those entries and gives the first script a wrapper for each
 * call. The two may run in any order: until this one ran, no such tool is offered. It reads, of an entry: `g` the address a link goes
 * to, `v` the values to answer with after `then` and after `else`, `w` the form waits for the visitor, `o` the call stays open until the visitor sent the form, `q` the
 * tool's own questions, `x` the words to leave out of the text it answers with, `k: "m"` an act that stands for what its island offers now. One function, no import.
 */
export function hostMore(d: Document, w: Window) {
  const LIVE = 'data-s-live',
    has = Object.hasOwn,
    isObj = (x: any) => x && typeof x == 'object' && !Array.isArray(x),
    // a control's name can stand in the way of its form's own methods
    own = HTMLElement.prototype as any,
    get = (x: Element, n: string) => own.getAttribute.call(x, n),
    fail = (reason: string, more?: any) => ({ ok: false, reason, ...more }),
    find = (mark: string, n: string) =>
      d.querySelector('[data-t' + mark + '~="' + n + '"]') as any
  // the form that waits for the visitor `x`, with its tool's entry `e`: until it is sent or its page goes.
  // `b`: its button, while there are words in a step the visitor has yet to reach
  let wait: any
  // the calls on their way that are no reading
  const acting = new Set<any>(),
    shown = (c: any) => c?.checkVisibility(),
    // on the screen: not transparent, and the page's topmost element at its own middle once it is scrolled there, which nothing is that is
    // not displayed, has no size, lies off the page or is covered.
    // shortcut: a cover that takes no clicks, or words in the colour of their ground, cannot be told
    seen = (c: any) => {
      c.scrollIntoView({ block: 'center', behavior: 'instant' })
      const r = c.getBoundingClientRect()
      return (
        c.checkVisibility({ opacityProperty: 1 }) &&
        d.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) == c
      )
    }
  w.addEventListener(
    'submit',
    (ev: any) => {
      if (ev.target != wait?.x) return
      // Enter in an earlier step presses the button that does not show
      if (shown(wait.b) == false) {
        ev.preventDefault()
        ev.stopImmediatePropagation()
      } else wait = null
    },
    true,
  )
  ;(w as any)._culmTool = (e: any, run: any) => {
    // a form that waits: called by the first script once every answer is written and right.
    // `at` finds the control of a parameter, `refuse` puts every field back
    if (e.w)
      e.w = async (x: any, input: any, at: any, refuse: any, kept: any) => {
        const before = wait,
          b = own.querySelector.call(x, '[type=submit]'),
          me = (wait = { e, x, b })
        // what the press would send and the visitor cannot see: the agent's words, and what a field left out holds.
        // One that is displayed may be about to fade in
        let unseen = Object.keys(input).concat(kept || []),
          n = 9
        while (
          (unseen = unseen.filter(k => at(k) && !seen(at(k)))).some(k =>
            shown(at(k)),
          ) &&
          n--
        )
          await new Promise(r => setTimeout(r, 99))
        // meanwhile the visitor sent it, or it left with its page
        if (wait != me || !x.isConnected)
          return fail('timeout', { sent: !wait })
        // with the button in sight, or a field that comes later, they may never come to it; in a form of steps they pass it on their way
        const missed = unseen.filter(
          k =>
            has(input, k) &&
            (!b ||
              shown(b) ||
              Object.keys(e.p).some(
                n => shown(at(n)) && at(k).compareDocumentPosition(at(n)) & 4,
              )),
        )
        if (missed[0]) {
          wait = before
          return refuse(missed.join())
        }
        me.b = unseen[0] && b
        b?.focus()
        return { pending: 'visitor', kept, unseen: unseen[0] && unseen }
      }
    return async (input: any) => {
      // while a form waits, nothing that acts may change what its press will send; nor may what is still on its way when it begins to
      const reads = e.h.readOnlyHint,
        other =
          !reads &&
          ([...acting].find(o => o.w || e.w) ||
            (wait?.x.isConnected && wait.e.n != e.n && wait.e))
      if (other) return fail('busy', { tool: other.n })
      const x = find('', e.n),
        live = x?._c,
        // as the page wrote it, also while another call has put its questions there
        send = live && (x._Q ||= live.send || {})
      // the tool's own questions: each checked as the browser checks a field of its kind, then sent by this one press.

      if (e.q) {
        if (!live) return fail('not-ready')
        const asked: any = {}
        for (const k in Object(input))
          if (has(e.q, k)) {
            const i = Object.assign(d.createElement('input'), e.q[k])
            i.value = input[k]
            if (e.q[k].type && (i.value != input[k] || !i.checkValidity()))
              return fail('invalid', { field: k })
            asked[k] = { text: input[k] }
          }
        live.send = { ...send, ...asked }
      }
      // the press comes a moment after the fields are filled, and has read `send` when it says that it asks
      const back = () => {
          if (live) live.send = send
          sent.disconnect()
        },
        sent = new MutationObserver(back)
      if (e.q) sent.observe(x, { attributeFilter: [LIVE] })
      // an entry of its own for each call, as one tool may be called twice
      const job = { ...e }
      if (!reads) acting.add(job)
      let r: any
      try {
        r = await run(input)
      } finally {
        back()
        acting.delete(job)
      }
      if (!r || r.ok == false) return r
      // the address is known before the page goes
      if (e.g) return { goTo: e.g }
      if (r.pending && e.o)
        r = await new Promise(res => {
          // a later call filled the form anew, so this one can no longer say what comes of it
          x._T?.()
          const end = (v: any) => {
              o.disconnect()
              res(v)
            },
            o = new MutationObserver(() => {
              const state = get(x, LIVE)
              // ready, empty or error
              if (/[yr]$/.test(state!)) end({ state, kept: r.kept })
            }),
            // once the visitor has sent it, it waits for nobody
            left = (x._T = () =>
              end(wait?.x == x ? r : fail('timeout', { sent: true })))
          w.setTimeout(left, 3e5)
          o.observe(x, { attributeFilter: [LIVE] })
          // the form left with its page
          d.addEventListener('culm:nav', left, { once: true })
        })
      if (r.state) {
        if (e.v)
          r.values = Object.fromEntries(
            e.v[+(r.state == 'error')].map((n: string) => [
              n,
              (w as any).__culm.get(n),
            ]),
          )
        if (e.x) {
          // `innerText` skips what is not displayed and never holds a control's value; the words of the spam trap are laid out off the screen.
          // At most 4,000 UTF-16 code units, and never half a character
          const all = own.checkVisibility.call(x)
            ? Reflect.get(own, 'innerText', x).replace(e.x, '')
            : ''
          r.text = all.slice(0, 4e3).replace(/[\uD800-\uDBFF]$/, '')
          r.truncated = all.length > 4e3
        }
      }
      return r
    }
  }
  // The table gets the unwrapped entries, and one for each thing an island offers now; the first script sees it change and lists its tools again
  const draw = () => {
    const table = d.getElementById('culm-tools') as any
    if (!table) return
    const own: any[] = (table._T ||= JSON.parse(table.textContent).map(
        (e: any) => e.m || e,
      )),
      list = own.filter(e => e.k != 'm')
    for (const e of own) {
      const x = e.k == 'm' && find('m', e.n)
      if (!x) continue
      let now: any
      try {
        now = JSON.parse(get(x, 'data-acts')!)
      } catch {
        // it offers nothing
      }
      const names = (get(x, 'data-t') || '')
        .split(' ')
        // the acts it always has, as they stand: one that a `when` took off stays off
        .filter((n: string) => n && !n.startsWith(e.n + '.'))
      for (const a of Array.isArray(now) ? now : []) {
        const { properties: p = {}, required = [] } = Object(a?.input),
          n = e.n + '.' + a?.name,
          // an act of the moment says its own class, or has the one its island declares; with another word it is none
          c = a?.class,
          h =
            c == null
              ? e.h
              : /^(read|page|send)$/.test(c) && {
                  [c == 'read' ? 'readOnlyHint' : 'consequentialHint']:
                    c != 'page',
                  untrustedContentHint: true,
                }
        if (
          // a name outside the grammar would break the search for its element
          a?.name?.match?.(/^[\w.-]{1,99}$/) &&
          // the browser takes no longer one
          n.length < 129 &&
          // from JSON, so only a string has it
          a.description?.trim?.() &&
          !names.includes(n) &&
          isObj(a.input ?? {}) &&
          isObj(p) &&
          Object.values(p).every(
            (v: any) =>
              /^(string|number|boolean)$/.test(v?.type) &&
              Array.isArray(v.enum || []),
          ) &&
          Array.isArray(required) &&
          h
        ) {
          names.push(n)
          list.push({
            n,
            d: a.description,
            i: { ...a.input, type: 'object', properties: p, required },
            h,
            k: 'a',
            a: { name: e.a.name, item: a.name },
          })
        }
      }
      x.setAttribute('data-t', names.join(' '))
    }
    const text = JSON.stringify(list)
    if (table.textContent != text) table.textContent = text
  }
  draw()
  new MutationObserver(draw).observe(d.documentElement, {
    attributeFilter: ['data-acts'],
    childList: true,
    subtree: true,
  })
}
