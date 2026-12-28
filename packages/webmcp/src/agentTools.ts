/* eslint-disable @typescript-eslint/no-explicit-any -- the table is parsed JSON and the live script's objects have no types here */
/**
 * The second tool script, on a page whose table has an entry that needs it (`{ "m": … }`): `_culm/agent-tools.js`, minified by
 * `npm run gen:scripts`, within 3,456 bytes as the first one. It unwraps those entries and gives the first script a wrapper for each
 * call. The two may run in any order: until this one ran, no such tool is offered. It reads, of an entry: `g` the address a link goes
 * to, `v` the values to answer with after `then` and after `else`, `w` the form waits for the visitor, `o` the call stays open until the visitor sent the form, `q` the
 * tool's own questions, `x` the words to leave out of the text it answers with, `k: "m"` an act that stands for what its island offers now. One function, no import.
 */
export function hostMore(d: Document, w: Window) {
  // The call whose form waits for the visitor: its entry, the form `x`, and how to find a control `at`. `u`: the parameters whose words they
  // have yet to see. `c`: the words are checked. `y`: a press before that was stopped. `z`: true once it is sent and answered, false
  // from when it is on its way, and after an error. None of these is a key of an entry
  let wait: any = {}
  const LIVE = 'data-s-live',
    has = Object.hasOwn,
    // a control's name can stand in the way of its form's own methods
    own = HTMLElement.prototype as any,
    fail = (reason: string, more?: any) => ({ ok: false, reason, ...more }),
    // the calls, each with `z` once it ended; a reading one never counts
    acting: any[] = [],
    isArray = Array.isArray,
    shown = (c: any, how?: any) => c && own.checkVisibility.call(c, how),
    // on the screen: not transparent, and the page's topmost element at its own middle (`to`: once it is scrolled there), which nothing is
    // that is not displayed, has no size, lies off the page or is covered.
    // shortcut: a cover that takes no clicks, or words in the colour of their ground, cannot be told
    seen = (c: any, to?: any, r?: any) => {
      // before it is asked: a block may fade in as it comes into view
      if (to) c?.scrollIntoView({ block: 'center', behavior: 'instant' })
      return (
        shown(c, { opacityProperty: 1 }) &&
        ((r = c.getBoundingClientRect()),
        d.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) == c)
      )
    },
    // takes off what is seen now; a form that left with its page ends its open call
    look = (to?: any) => {
      // on a form that is sending, `_L` is the live script's own `true`
      if (wait.u && wait.x._L != 1)
        // `_L` keeps the live script from sending, whatever asks it to, such as a button elsewhere. A question that is switched off now is
        // not sent, so it holds nothing, but its words are as unseen as before
        wait.x._L = (wait.u = wait.u.filter(
          (k: string) => !seen(wait.at(k), to),
        )).find(wait.at)
      if (!wait.x?.isConnected) wait.j?.()
    }
  setInterval(look, 99)
  w.addEventListener(
    'submit',
    (ev: any) => {
      const me = wait
      if (ev.target == me.x && !me.z)
        if ((look(1), me.c && !me.x._L))
          // a later listener may stop it. A live form is always stopped, and says in its state what came of it
          setTimeout(() => ev.defaultPrevented || (me.z = 1))
        else {
          me.y = true
          ev.preventDefault()
          ev.stopImmediatePropagation()
          // as for a wrong field, the page opens the step that hides it
          const c = me.at(me.x._L)
          c?.parentNode.dispatchEvent(new Event('invalid'))
          c?.focus()
        }
    },
    true,
  )
  ;(w as any)._culmTool = (e: any, run: any, act: any) => {
    // a form that waits: called by the first script once every answer is written and right.
    // `at` finds the control of a parameter, `refuse` puts every field back
    if (e.w)
      e.w = async (x: any, input: any, at: any, refuse: any, kept: any) => {
        const before = wait.x != x || wait.z ? {} : wait,
          b = own.querySelector.call(x, '[type=submit]'),
          // what the press would send and the visitor cannot see: the agent's words, and what a field left out holds
          me: any = (wait = {
            ...e,
            x,
            at,
            u: Object.keys(input).concat(kept || []),
          })
        let n = 9
        // one that is displayed may be about to fade in, and words that take the place of others get as long to be read
        while (
          (look(1), before.x || me.u.some((k: string) => shown(at(k)))) &&
          n--
        )
          await new Promise(r => setTimeout(r, 99))
        const unseen = me.u,
          given = unseen.filter((k: string) => has(input, k)),
          // one that is displayed is of no other step, and with the button in sight, or none, they may never come to it
          missed = given.filter((k: string) => shown(b) != 0 || shown(at(k)))
        if (missed[0]) {
          wait = before
          x._L = 0
          return refuse(missed + '')
        }
        // or a browser that comes back to the page puts the unseen words in it again, and no call knows of them. Chrome goes by the form
        // alone, so its fields keep an `autocomplete` of their own
        if (given[0]) x.autocomplete = 'off'
        me.u = given.concat(before.u)
        look()
        me.c = 1
        new MutationObserver(() => {
          const state = own.getAttribute.call(x, LIVE)
          // ready or empty
          me.z = /y$/.test(state)
          // the call that stays open; not while it is `loading` or `sending`
          if (!/g$/.test(state)) me.f?.({ state, kept })
        }).observe(x, { attributeFilter: [LIVE] })
        // a screen reader says the name of the button that is waited for. The focus stays, or the visitor's next key would press it
        b?.ariaNotify?.(b.textContent)
        // that call can no longer say what comes of the form
        before.j?.()
        return {
          pending: 'visitor',
          kept,
          unseen: unseen[0] && unseen,
          stopped: me.y,
        }
      }
    return async (input: any) => {
      // while a form waits, nothing that acts may change what its press will send; nor may what is still on its way when it begins to
      const reads = e.h.readOnlyHint,
        other =
          !reads &&
          [...acting, wait].find(
            o =>
              o.x?.isConnected &&
              !o.z &&
              (o.w || e.w) &&
              // a visitor who put the form away has said no for now. Another form does not wait in its place, as its words may be unseen
              (o != wait || (o.n != e.n && (e.w || shown(o.x)))),
          )
      if (other) return fail('busy', { tool: other.n })
      const x = d.querySelector('[data-t~="' + e.n + '"]') as any
      // the tool's own questions: each checked as the browser checks a field of its kind, then sent by this one press.
      if (e.q) {
        const live = x?._c
        if (!live) return fail('not-ready')
        // as the page wrote it, also while another call has put its questions there
        const send = (x._Q ||= live.send || {}),
          asked: any = {}
        for (const k in input)
          if (has(e.q, k)) {
            const i = Object.assign(d.createElement('input'), e.q[k])
            i.value = input[k]
            if (e.q[k].type && (i.value != input[k] || !i.checkValidity()))
              return fail('invalid', { field: k })
            asked[k] = { text: input[k] }
          }
        live.send = { ...send, ...asked }
        // the press reads it before any other task, so before one of the visitor's
        setTimeout(() => (live.send = send))
      }
      // an entry of its own for each call, as one tool may be called twice. It goes with the reply itself, which may come after `run` gave
      // up; a live request ends in a minute, and so does the wait for an island
      const job = { ...e, x, z: reads },
        off = () => (job.z = 1)
      acting.push(job)
      setTimeout(off, 6e4)
      let r = await run(input, act(e, input).finally(off))
      if (!r || r.ok == false) return r
      // the address is known before the page goes
      if (e.g) return { goTo: e.g }
      if (e.o)
        r = await new Promise(res => {
          const me = wait
          me.f = res
          setTimeout(
            // once the visitor has sent it, it waits for nobody
            (me.j = () =>
              res(me.z == null ? r : fail('timeout', { sent: true }))),
            3e5,
          )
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
          const all = shown(x)
            ? Reflect.get(own, 'innerText', x).replace(e.x, '')
            : ''
          r.text = all.slice(0, 4e3).replace(/\p{Cs}$/u, '')
          r.truncated = all.length > 4e3
        }
      }
      return r
    }
  }
  // The table gets the unwrapped entries, and one for each thing an island offers now; the first script sees it change and lists its tools again
  const draw = () => {
    const table = d.querySelector('#culm-tools') as any
    if (!table) return
    const own: any[] = (table._T ||= JSON.parse(table.textContent).map(
        (e: any) => e.m || e,
      )),
      list = own.filter(e => e.k != 'm')
    for (const e of own) {
      // only an act that stands for others is marked so
      const data = (d.querySelector('[data-tm~="' + e.n + '"]') as any)?.dataset
      if (!data) continue
      let now: any
      try {
        now = JSON.parse(data.acts)
      } catch {
        // it offers nothing
      }
      const names = (data.t || '')
        .split(' ')
        // the acts it always has, as they stand: one that a `when` took off stays off
        .filter((n: string) => n && !n.startsWith(e.n + '.'))
      for (const a of isArray(now) ? now : []) {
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
          // a name outside the grammar would break the search for its element, and the browser itself refuses one that is too long
          a?.name?.match?.(/^[\w.-]{1,99}$/) &&
          // from JSON, so only a string has it
          a.description?.trim?.() &&
          !names.includes(n) &&
          // both are objects
          /^\[o.+,\[o/.test('' + [a.input || {}, p]) &&
          !isArray(p) &&
          Object.values(p).every(
            (v: any) =>
              /^(string|number|boolean)$/.test(v?.type) &&
              isArray(v.enum || []),
          ) &&
          isArray(required) &&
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
      data.t = names.join(' ')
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
