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
    get = (x: Element, n: string) => Element.prototype.getAttribute.call(x, n),
    find = (mark: string, n: string) =>
      d.querySelector('[data-t' + mark + '~="' + n + '"]') as any
  // the form that waits for the visitor `x`, with its tool's entry `e`: until it is sent or its page goes
  let wait: any
  // the calls on their way that are no reading
  const acting = new Set<any>()
  w.addEventListener(
    'submit',
    (ev: any) => {
      if (ev.target == wait?.x) wait = null
    },
    true,
  )
  // a form that waits: called by the first script once every answer is written and right.
  // `at` finds the control of a parameter, `refuse` puts every field back
  const hold = (
    e: any,
    form: any,
    input: any,
    at: any,
    refuse: any,
    kept: any,
  ) => {
    const on = (n: string, ...a: any[]) =>
        (w as any).HTMLFormElement.prototype[n].apply(form, a),
      seen = (c: any) => c?.checkVisibility(),
      send = on('querySelector', '[type=submit]'),
      // what the press would send and the visitor cannot see: the agent's words, and what a field left out holds
      unseen = (names: string[]) => names.filter(k => at(k) && !seen(at(k))),
      mine = unseen(Object.keys(input))
    // with the button in sight they may never come to the field; in a form of steps they pass it on their way
    if (mine[0] && (!send || seen(send))) return refuse(mine.join())
    send?.focus()
    wait = { e, x: form }
    const all = mine.concat(unseen(kept || []))
    return {
      pending: 'visitor',
      kept,
      unseen: all[0] && all,
    }
  }
  ;(w as any)._culmTool = (e: any, run: any) => {
    if (e.w) e.w = (...a: [any, any, any, any, any]) => hold(e, ...a)
    return (input: any) => {
      if (e.h.readOnlyHint) return call(e, run, input)
      // while a form waits, nothing that acts may change what its press will send; nor may what is still on its way when it begins to
      const other = [...acting, wait?.x.isConnected && wait.e].find(
        o => o && o.n != e.n && (o.w || e.w),
      )
      if (other)
        return Promise.resolve({ ok: false, reason: 'busy', tool: other.n })
      return call(
        e,
        (given: any) => {
          acting.add(e)
          return run(given).finally(() => acting.delete(e))
        },
        input,
      )
    }
  }
  const call = async (e: any, run: any, input: any) => {
    const x = find('', e.n),
      live = x?._c,
      // as the page wrote it, also while another call has put its questions there
      send = live && (x._Q ||= live.send || {})
    // the tool's own questions: each checked as the browser checks a field of its kind, then sent by this one press.

    if (e.q) {
      if (!live) return { ok: false, reason: 'not-ready' }
      const asked: any = {}
      for (const k in Object(input))
        if (has(e.q, k)) {
          const i = Object.assign(d.createElement('input'), e.q[k])
          i.value = input[k]
          if (e.q[k].type && (i.value != input[k] || !i.checkValidity()))
            return { ok: false, reason: 'invalid', field: k }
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
    let r: any
    try {
      r = await run(input)
    } finally {
      back()
    }
    if (!r || r.ok == false) return r
    // the address is known before the page goes
    if (e.g) return { goTo: e.g }
    if (r.pending && e.o)
      r = await new Promise(res => {
        // a later call filled the form anew, so this one can no longer say what comes of it
        x._T?.()
        let begun: any
        const end = (v: any) => {
            o.disconnect()
            clearTimeout(t)
            res(v)
          },
          o = new MutationObserver(() => {
            begun = 1
            const state = get(x, LIVE)
            // ready, empty or error
            if (/[yr]$/.test(state!)) end({ state, kept: r.kept })
          }),
          // once the visitor has sent it, it waits for nobody: what came of it is not known
          left = (x._T = () =>
            end(
              begun || o.takeRecords()[0]
                ? { ok: false, reason: 'timeout', sent: true }
                : r,
            )),
          t = setTimeout(left, 3e5)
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
        // a control named `innerText` or `checkVisibility` can stand in the way too
        const F = (w as any).HTMLFormElement,
          own = x instanceof F ? F.prototype : x,
          // `innerText` skips what is not displayed and never holds a control's value; the words of the spam trap are laid out off the screen.
          // At most 4,000 UTF-16 code units, and never half a character
          all = own.checkVisibility.call(x)
            ? Reflect.get(own, 'innerText', x).replace(e.x, '')
            : ''
        r.text = all.slice(0, 4e3).replace(/[\uD800-\uDBFF]$/, '')
        r.truncated = all.length > 4e3
      }
    }
    return r
  }
  // an act of the moment says its own class, or has the one its island declares; with another word it is none
  const hints = (e: any, { class: c }: any) =>
    c == null
      ? e.h
      : c == 'read'
        ? { readOnlyHint: true, untrustedContentHint: true }
        : c == 'send'
          ? { consequentialHint: true, untrustedContentHint: true }
          : c == 'page' && { untrustedContentHint: true }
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
        .filter(n => n && !n.startsWith(e.n + '.'))
      for (const a of Array.isArray(now) ? now : []) {
        const { properties: p = {}, required = [] } = Object(a?.input)
        if (
          // a name outside the grammar would break the search for its element
          a?.name?.match?.(/^[\w.-]{1,99}$/) &&
          // the browser takes no longer one
          (e.n + a.name).length < 128 &&
          typeof a.description == 'string' &&
          a.description.trim() &&
          !names.includes(e.n + '.' + a.name) &&
          isObj(a.input || {}) &&
          isObj(p) &&
          Object.values(p).every(
            (v: any) =>
              isObj(v) &&
              Array.isArray(v.enum || []) &&
              /^(string|number|boolean)$/.test(v.type),
          ) &&
          Array.isArray(required) &&
          hints(e, a)
        ) {
          const n = e.n + '.' + a.name
          names.push(n)
          list.push({
            n,
            d: a.description,
            i: { ...a.input, type: 'object', properties: p, required },
            h: hints(e, a),
            k: 'a',
            a: { name: e.a.name, item: a.name },
          })
        }
      }
      if ((get(x, 'data-t') || '') != names.join(' '))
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
