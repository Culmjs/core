/* eslint-disable @typescript-eslint/no-explicit-any -- the table is parsed JSON and the live script's objects have no types here */
/**
 * The second tool script, on a page whose table has an entry that needs it (`{ "m": … }`): `_culm/agent-tools.js`, minified by
 * `npm run gen:scripts`, within 3,456 bytes as the first one. It unwraps those entries and gives the first script a wrapper for each
 * call. The two may run in any order: until this one ran, no such tool is offered. It reads, of an entry: `g` the address a link goes
 * to, `v` the values to answer with after `then` and after `else`, `w` the form waits for the visitor, `o` the call stays open until the visitor sent the form, `q` the
 * tool's own questions, `x` the words to leave out of the text it answers with, `k: "m"` an act that stands for what its island offers now. One function, no import.
 */
export function hostMore(d: Document, w: Window) {
  // with no agent to call a tool nothing runs: `_culmTool` stays away, and with it the script of a surface's tools
  if (!(d as any).modelContext) return
  // The call whose form waits for the visitor: its entry, the form `x`, and how to find a control `at`. `u`: the parameters whose words they
  // have yet to see. `c`: the words are checked. `y`: a press before that was stopped. `z`: true once it is sent and answered, false
  // from when it is on its way, and after an error. None of these is a key of an entry
  let wait: any = {}
  const LIVE = 'data-s-live',
    has = Object.hasOwn,
    // a control's name can stand in the way of its form's own methods
    own = HTMLElement.prototype as any,
    fail = (reason: string, more?: any) => ({ ok: false, reason, ...more }),
    // the calls on their way; a reading one never counts
    acting = new Set<any>(),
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
      if (wait.u)
        // `_X` keeps the live script from sending, whatever asks it to, such as a button elsewhere. A question that is switched off now is
        // not sent, so it holds nothing, but its words are as unseen as before
        wait.x._X = (wait.u = wait.u.filter(
          (k: string) => !seen(wait.at(k), to),
        )).find(wait.at)
      if (!wait.x?.isConnected) wait.j?.()
    }
  setInterval(look, 99)
  ;['submit', 'reset'].map(type =>
    w.addEventListener(
      type,
      (ev: any, me = wait, x = me.x, c?: any) => {
        if (ev.target == x && !me.z)
          if (type < 's') {
            // its words are gone, as in a sheet that another row opens: nothing waits any more, and the next look ends an open call
            x._X = 0
            wait = { j: me.j }
          } else if ((look(1), me.c && !x._X)) {
            // while it is 0 the live script says that it sends. A later listener may stop the press; a live form is always stopped
            // `_L`: the live script is still writing, so it passes over this press, as the second of a double click
            if (!x._L) me.z = 0
            setTimeout(
              // nothing is given to it: `none` is undefined
              (none: any) =>
                me.z === 0 && (me.z = ev.defaultPrevented ? none : 1),
            )
          } else {
            me.y = true
            ev.preventDefault()
            ev.stopImmediatePropagation()
            // as for a wrong field, the page opens the step that hides it
            c = me.at(x._X)
            c?.parentNode.dispatchEvent(new Event('invalid'))
            c?.focus()
          }
      },
      true,
    ),
  )
  ;(w as any)._culmTool = (e: any, run: any, act: any) => {
    // a form that waits: called by the first script once every answer is written and right.
    // `at` finds the control of a parameter, `refuse` puts every field back
    e.w &&= async (
      x: any,
      input: any,
      at: any,
      refuse: any,
      kept: any,
      // nobody gives the rest
      last = wait,
      before = last.x == x && !last.z && last.u,
      // what the press would send and the visitor cannot see: the agent's words, and what a field left out holds
      me: any = (wait = {
        ...e,
        x,
        at,
        u: Object.keys(input).concat(kept || []),
      }),
      laid = (k: string) => shown(at(k)),
      n = 9,
      b?: any,
    ) => {
      // the button in sight, else the last one
      own.querySelectorAll
        .call(x, '[type=submit]')
        .forEach((c: any) => (b = shown(b) ? b : c))
      // one that is displayed may be about to fade in, and words that take the place of others get as long to be read
      while ((look(1), before || me.u.some(laid)) && n--)
        await new Promise(r => setTimeout(r, 99))
      const unseen = me.u,
        given = unseen.filter((k: string) => has(input, k)),
        // one that is displayed is of no other step, and with the button in sight, or none, they may never come to it
        missed = shown(b) != 0 ? given : given.filter(laid)
      // where the visitor emptied it meanwhile, the form is no longer this one's to put back
      if (missed[0] && wait == me) {
        wait = last
        x._X = 0
        // at once, or a press could send what it still holds unseen
        look()
        return refuse(missed + '')
      }
      // that call can no longer say what comes of the form
      last.j?.()
      // nothing waits for the visitor, so it must not say so
      if (wait != me) return fail('not-ready')
      // or a browser that comes back to the page puts the unseen words in it again, and no call knows of them. Chrome goes by the form
      // alone, so its fields keep an `autocomplete` of their own
      if (given[0]) x.autocomplete = 'off'
      me.u = given.concat(before || [])
      look()
      me.c = 1
      new MutationObserver(() => {
        const state = own.getAttribute.call(x, LIVE)
        // a site value that changed writes `loading` too: only what follows a press says that the form was sent, and once it is
        // answered the next press is the visitor's own. `undefined` is not under 1, nor is `true`
        if (!(me.z < 1)) return
        // 0: it was pressed just now, so a request is on its way and the first script takes no call for it (`_s`) until the state is written
        // again. A row that the visitor picks writes `loading` too, after an error or on ending that request: then the form is free
        x._s = me.z === 0
        // ready or empty
        me.z = /y/.test(state)
        // the call that stays open; not while it is `loading` or `sending`
        if (!/g/.test(state)) me.f?.({ state, kept })
      }).observe(x, { attributeFilter: [LIVE] })
      // a screen reader says the name of the button that is waited for. The focus stays, or the visitor's next key would press it
      b?.ariaNotify?.(b.textContent)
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
              // a visitor who put the form away has said no for now. Another form does not wait in its place while it holds unseen words
              (o != wait || (o.n != e.n && ((e.w && o.u[0]) || shown(o.x)))),
          )
      if (other) return fail('busy', { tool: other.n })
      const x = d.querySelector(`[data-t~="${e.n}"]`) as any
      let back: any
      // the tool's own questions: each checked as the browser checks a field of its kind, then sent by this one press.
      if (e.q) {
        const live = x?._c
        // while another call fills the form around it, its own questions stand there
        if (!live || x._s) return fail(live ? 'busy' : 'not-ready')
        // as the page wrote it, also while another call has put its questions there
        const send = (x._Q ||= live.send || {}),
          asked: any = { ...send }
        for (const k in input)
          if (has(e.q, k)) {
            const i = Object.assign(d.createElement('input'), e.q[k])
            // a choice and a switch have no kind: any text fits
            if ((i.value = input[k]) + '' != i.value || !i.checkValidity())
              return fail('invalid', { field: k })
            asked[k] = { text: input[k] }
          }
        live.send = asked
        // the press reads it before any other task, so before one of the visitor's
        // Only its own: another call of the same task may have put its questions there since
        setTimeout((back = () => live.send == asked && (live.send = send)))
      }
      // an entry of its own for each call, as one tool may be called twice. It goes with the reply itself, which may come after `run` gave
      // up; a live request ends in a minute, and so does the wait for an island
      const job = { ...e, x },
        // a call that is refused never presses, and a press of the visitor's may come before the timer above
        off = () => (back?.(), acting.delete(job))
      if (!reads) acting.add(job)
      setTimeout(off, 6e4)
      let r = await run(input, act(e, input).finally(off)),
        all: any
      if (!(r?.ok ?? r)) return r
      // the address is known before the page goes
      if (e.g) r = { goTo: e.g }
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
        if (e.v) {
          r.values = {}
          e.v[+/rr/.test(r.state)].map(
            (n: string) => (r.values[n] = (w as any).__culm.get(n)),
          )
        }
        if (e.x != null) {
          // `innerText` skips what is not displayed and never holds a control's value; the words of the spam trap are laid out off the screen.
          // At most 4,000 UTF-16 code units, and never half a character
          all = shown(x)
            ? Reflect.get(own, 'innerText', x).replace(e.x, '')
            : ''
          r.text = all.slice(0, 4e3).replace(/\p{Cs}$/u, '')
          r.truncated = !!all[4e3]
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
    own.map(e => {
      // only an act that stands for others is marked so
      const pre = e.n + '.',
        data: any =
          (d.querySelector(`[data-tm~="${e.n}"]`) as any)?.dataset || {},
        names = (data.t || '')
          .split(' ')
          // the acts it always has, as they stand: one that a `when` took off stays off
          .filter((n: string) => !n.startsWith(pre))
      try {
        JSON.parse(data.acts).map((offer: any) => {
          const { name, description, input, class: c } = Object(offer)
          const { properties: p = {}, required = [] } = Object(input),
            n = pre + name,
            // an act of the moment says its own class, or has the one its island declares; with another word it is none
            h =
              c == null
                ? e.h
                : /^(read|page|send)$/.test(c) && {
                    readOnlyHint: c == 'read',
                    consequentialHint: c == 'send',
                    untrustedContentHint: true,
                  }
          if (
            // a name outside the grammar would break the search for its element, and the browser itself refuses one that is too long
            name?.match?.(/^[\w.-]{1,99}$/) &&
            // from JSON, so only a string has it
            description?.trim?.() &&
            !names.includes(n) &&
            // both are objects
            /^\[o.+,\[o/.test('' + [Object(input), p]) &&
            !isArray(p) &&
            !isArray(input) &&
            Object.values(p).every(
              (v: any) =>
                /^(string|number|boolean)$/.test(v?.type) &&
                isArray(v.enum ?? []),
            ) &&
            isArray(required) &&
            h
          ) {
            names.push(n)
            list.push({
              n,
              d: description,
              i: { ...input, type: 'object', properties: p, required },
              h,
              k: 'a',
              a: { ...e.a, item: name },
            })
          }
        })
      } catch {
        // it offers nothing, or nothing after an act that cannot be read
      }
      data.t = names.join(' ')
    })
    const text = JSON.stringify(list)
    if (table.textContent != text) table.textContent = text
  }
  draw()
  new MutationObserver(draw).observe(d, {
    attributeFilter: ['data-acts'],
    // a browser takes 1 as true
    childList: 1 as any,
    subtree: 1 as any,
  })
}
