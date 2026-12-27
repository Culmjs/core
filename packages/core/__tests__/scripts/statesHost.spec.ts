import assert from 'node:assert/strict'
import { test } from 'node:test'
import { STATES_SCRIPT } from '../../src/scripts/scriptsMin.ts'
import { hostStates } from '../../src/scripts/statesHost.ts'

type Fn = (e?: unknown) => void
const All: El[] = []
const inside = (e: El, a: El) => {
  for (let x = e.parent; x; x = x.parent) if (x === a) return true
  return false
}
class El {
  attrs = new Map<string, string>()
  ls = new Map<string, Fn[]>()
  calls: string[] = []
  disabled = false
  visible = true
  constructor(
    public parent?: El,
    a: Record<string, string> = {},
  ) {
    for (const k in a) this.attrs.set(k, a[k])
    All.push(this)
  }
  getClientRects() {
    return this.visible ? [{}] : []
  }
  contains(other: El | null | undefined): boolean {
    for (let x: El | undefined = other ?? undefined; x; x = x.parent)
      if (x === this) return true
    return false
  }
  querySelectorAll(sel: string) {
    return All.filter(e => El.prototype.matches.call(e, sel) && inside(e, this))
  }
  getAttribute(k: string) {
    return this.attrs.get(k) ?? null
  }
  setAttribute(k: string, v: string) {
    this.attrs.set(k, v)
  }
  addEventListener(t: string, f: Fn) {
    this.ls.set(t, [...(this.ls.get(t) ?? []), f])
  }
  closest(sel: string): El | null {
    // a real browser throws on a selector that is not valid CSS
    if (!/^\[[\w-]+(=[\w-]+)?\]$/.test(sel)) throw new SyntaxError(sel)
    // eslint-disable-next-line @typescript-eslint/no-this-alias -- a DOM stub walks its own parent chain
    for (let e: El | undefined = this; e; e = e.parent)
      if (El.prototype.matches.call(e, sel)) return e
    return null
  }
  matches(sel: string) {
    const [k, v] = sel.slice(1, -1).split('=')
    return v === undefined ? this.attrs.has(k) : this.attrs.get(k) === v
  }
  fire(t: string, e?: object) {
    const x = e && { preventDefault() {}, stopPropagation() {}, ...e }
    ;(this.ls.get(t) ?? []).forEach(f => f(x))
  }
  focus() {
    this.calls.push('focus')
  }
  click() {
    this.calls.push('click')
    this.fire('click')
  }
  scrollIntoView(o: { behavior: string }) {
    this.calls.push(`scroll:${o.behavior}`)
  }
  play() {
    this.calls.push('play')
    return Promise.resolve()
  }
  pause() {
    this.calls.push('pause')
  }
  remove() {
    this.calls.push('remove')
  }
  close() {
    this.calls.push('close')
  }
}

function run(
  els: El[],
  o: {
    reduce?: boolean
    times?: number
    rtl?: boolean
    noStyle?: boolean
    href?: string
    protocol?: string
    HTMLFormElement?: unknown
  } = {},
) {
  const byId = new Map<string, El>()

  let cb: (e: unknown[]) => void = () => {}
  const w: Record<string, unknown> = {
    matchMedia: () => ({ matches: !!o.reduce }),
    location: {
      href: o.href ?? 'https://x.test/here',
      ...(o.protocol !== undefined ? { protocol: o.protocol } : {}),
    },
    ...(o.HTMLFormElement ? { HTMLFormElement: o.HTMLFormElement } : {}),
    getComputedStyle: o.noStyle
      ? undefined
      : () => ({ direction: o.rtl ? 'rtl' : 'ltr' }),
    IntersectionObserver: class {
      constructor(f: typeof cb) {
        cb = f
      }
      observe() {}
      unobserve() {}
    },
  }
  const d = {
    _P: undefined as ((h: El, k: string, v: string) => void) | undefined,
    activeElement: null as El | null,
    querySelectorAll: (s: string) =>
      els.filter(e => El.prototype.matches.call(e, s)),
    getElementById: (id: string) => byId.get(id) ?? null,
  }
  for (let i = 0; i < (o.times ?? 1); i++)
    new Function('document', 'window', STATES_SCRIPT)(d, w)
  return {
    byId,
    w,
    d,
    see: (el: El, isIntersecting: boolean) =>
      cb([{ target: el, isIntersecting }]),
  }
}

test('click sets data-s-tab on the nearest holder', () => {
  const holder = new El(undefined, { 'data-s-tab': 'papers' })
  const btn = new El(holder, { 'data-s-on': 'click:set:tab:talks' })
  run([btn])
  btn.fire('click')
  assert.equal(holder.getAttribute('data-s-tab'), 'talks')
})

test('toggle flips an on-off state', () => {
  const holder = new El(undefined, { 'data-s-menu': 'off' })
  const btn = new El(holder, { 'data-s-on': 'click:toggle:menu' })
  run([btn])
  btn.fire('click')
  assert.equal(holder.getAttribute('data-s-menu'), 'on')
  btn.fire('click')
  assert.equal(holder.getAttribute('data-s-menu'), 'off')
})

test('hover also fires on focus and undoes on leave or blur', () => {
  const holder = new El(undefined, { 'data-s-tab': 'papers' })
  const a = new El(holder, { 'data-s-on': 'hover:set:tab:talks' })
  run([a])
  a.fire('focusin')
  assert.equal(holder.getAttribute('data-s-tab'), 'talks')
  a.fire('focusout')
  assert.equal(holder.getAttribute('data-s-tab'), 'papers')
  a.fire('mouseenter')
  assert.equal(holder.getAttribute('data-s-tab'), 'talks')
  a.fire('mouseleave')
  assert.equal(holder.getAttribute('data-s-tab'), 'papers')
})

test('scrollTo is smooth unless motion is reduced; goTo decodes; play and pause reach the video', () => {
  for (const reduce of [false, true]) {
    const target = new El(),
      video = new El()
    const a = new El(undefined, {
      'data-s-on':
        'click:scrollTo:w-go click:goTo:%2Fabout%3Fa%3D1 click:play:w-v click:pause:w-v',
    })
    const r = run([a], { reduce })
    r.byId.set('w-go', target)
    r.byId.set('w-v', video)
    a.fire('click')
    assert.deepEqual(target.calls, [reduce ? 'scroll:auto' : 'scroll:smooth'])
    assert.equal(
      (r.w.location as { href: string }).href,
      'https://x.test/about?a=1',
    )
    assert.deepEqual(video.calls, ['play', 'pause'])
  }
})

test('a verb outside the list does nothing', () => {
  const t = new El(),
    a = new El(undefined, { 'data-s-on': 'click:remove:w-t' })
  const r = run([a])
  r.byId.set('w-t', t)
  a.fire('click')
  assert.deepEqual(t.calls, [])
})

test('close shuts a dialog on a click; a submit button shuts it only while its form is valid', () => {
  class Form extends El {
    valid = true
    checkValidity() {
      this.calls.push('check')
      return this.valid
    }
  }
  const dlg = new El(),
    link = new El(undefined, { 'data-s-on': 'click:close:w-d' }),
    form = new Form(),
    save = new El(form, { type: 'submit', 'data-s-on': 'click:close:w-d' })
  ;(save as unknown as { form: Form }).form = form
  const r = run([link, save], { HTMLFormElement: Form })
  r.byId.set('w-d', dlg)
  link.fire('click')
  assert.deepEqual(dlg.calls, ['close'])
  form.valid = false
  save.fire('click')
  assert.deepEqual(
    dlg.calls,
    ['close'],
    'an invalid form leaves the dialog open',
  )
  form.valid = true
  save.fire('click')
  assert.deepEqual(dlg.calls, ['close', 'close'])
  // a target that is no dialog, or is not there, does nothing and never throws
  r.byId.set('w-d', new El())
  Object.defineProperty(r.byId.get('w-d'), 'close', { value: undefined })
  link.fire('click')
})

test('reduced motion keeps state changes', () => {
  const holder = new El(undefined, { 'data-s-tab': 'papers' })
  const e = new El(holder, { 'data-s-on': 'click:set:tab:talks' })
  run([e], { reduce: true })
  e.fire('click')
  assert.equal(holder.getAttribute('data-s-tab'), 'talks')
})

test('enter-view and leave-view fire from the one observer; leave only after entering', () => {
  const holder = new El(undefined, { 'data-s-tab': 'papers' })
  const a = new El(holder, {
    'data-s-on': 'enter-view:set:tab:talks leave-view:set:tab:papers',
  })
  const r = run([a])
  r.see(a, false)
  assert.equal(holder.getAttribute('data-s-tab'), 'papers')
  r.see(a, true)
  assert.equal(holder.getAttribute('data-s-tab'), 'talks')
  holder.setAttribute('data-s-tab', 'x')
  r.see(a, false)
  assert.equal(holder.getAttribute('data-s-tab'), 'papers')
})

test('goTo only navigates to http, https or mailto, and a bad value never throws', () => {
  for (const [to, want] of [
    ['javascript%3Aalert(1)', 'https://x.test/here'],
    ['data%3Atext%2Fhtml%2Cx', 'https://x.test/here'],
    ['%E0%A4%A', 'https://x.test/here'],
    ['mailto%3Aa%40b.c', 'mailto:a@b.c'],
    ['%23top', 'https://x.test/here#top'],
    ['https%3A%2F%2Fy.org%2F', 'https://y.org/'],
  ]) {
    const a = new El(undefined, { 'data-s-on': `click:goTo:${to}` })
    const r = run([a])
    a.fire('click')
    assert.equal((r.w.location as { href: string }).href, want, to)
  }
})

test('hover leave restores only while the value is still the one hover set', () => {
  const holder = new El(undefined, { 'data-s-tab': 'papers' })
  const a = new El(holder, { 'data-s-on': 'hover:set:tab:talks' })
  run([a])
  a.fire('mouseenter')
  holder.setAttribute('data-s-tab', 'news')
  a.fire('mouseleave')
  assert.equal(holder.getAttribute('data-s-tab'), 'news')
})

test("hostStates wires every listener with the caller's signal, and the shipped text is that function", () => {
  const seen: unknown[] = []
  const btn = Object.assign(
    new El(undefined, {
      'data-s-on': 'click:set:tab:talks hover:set:tab:papers',
    }),
    {
      addEventListener: (_t: string, _f: Fn, o?: unknown) => {
        seen.push(o)
      },
    },
  )
  const ac = new AbortController()
  hostStates(
    {
      querySelectorAll: (s: string) =>
        (s == '[data-s-on]' ? [btn] : []) as never,
      getElementById: () => null,
    },
    { location: { href: 'https://x.test/' } },
    ac.signal,
  )
  assert.equal(seen.length, 5, 'click plus the four hover listeners')
  assert.ok(
    seen.every(o => (o as { signal: AbortSignal }).signal === ac.signal),
  )
  assert.ok(
    STATES_SCRIPT.startsWith('(function(') &&
      STATES_SCRIPT.endsWith(')(document,window)'),
  )
})

function tabsPage() {
  const holder = new El(undefined, { 'data-s-tab': 'a' }),
    list = new El(holder, { role: 'tablist' })
  const tab = (v: string, sel: boolean) =>
    new El(list, {
      role: 'tab',
      'aria-selected': String(sel),
      'data-s-on': `click:set:tab:${v}`,
    })
  const ts = [tab('a', true), tab('b', false), tab('c', false)]
  run(ts)
  return {
    holder,
    ts,
    state: () => ts.map(t => `${t.getAttribute('aria-selected')}`),
  }
}

test('choosing a tab moves aria-selected', () => {
  const p = tabsPage()
  p.ts[2].fire('click')
  assert.equal(p.holder.getAttribute('data-s-tab'), 'c')
  assert.deepEqual(p.state(), ['false', 'false', 'true'])
})

test('hover undo puts aria-selected back', () => {
  const holder = new El(undefined, { 'data-s-tab': 'a' })
  const t1 = new El(holder, {
    role: 'tab',
    'aria-selected': 'true',
    'data-s-on': 'click:set:tab:a',
  })
  const t2 = new El(holder, {
    role: 'tab',
    'aria-selected': 'false',
    'data-s-on': 'click:set:tab:b hover:set:tab:b',
  })
  run([t1, t2])
  t2.fire('mouseenter')
  assert.deepEqual(
    [t1, t2].map(t => t.getAttribute('aria-selected')),
    ['false', 'true'],
  )
  t2.fire('mouseleave')
  assert.deepEqual(
    [t1, t2].map(t => t.getAttribute('aria-selected')),
    ['true', 'false'],
  )
})

test('the shipped script run twice on the same page wires once', () => {
  const holder = new El(undefined, { 'data-s-menu': 'off', 'data-s-tab': 'a' })
  const sw = new El(holder, { 'data-s-on': 'click:toggle:menu' })
  const nx = new El(holder, { 'data-s-on': 'click:step:tab:1.a.b.c' })
  run([sw, nx], { times: 2 })
  sw.fire('click')
  assert.equal(holder.getAttribute('data-s-menu'), 'on')
  nx.fire('click')
  assert.equal(holder.getAttribute('data-s-tab'), 'b')
})

test('step moves to the next or previous value and wraps round', () => {
  const holder = new El(undefined, { 'data-s-tab': 'a' })
  const next = new El(holder, { 'data-s-on': 'click:step:tab:1.a.b.c' })
  const prev = new El(holder, { 'data-s-on': 'click:step:tab:-1.a.b.c' })
  run([next, prev])
  const seen: (string | null)[] = []
  for (const b of [next, next, next, prev, prev]) {
    b.fire('click')
    seen.push(holder.getAttribute('data-s-tab'))
  }
  assert.deepEqual(seen, ['b', 'c', 'a', 'c', 'b'])
})

test('submit runs its trigger', () => {
  const holder = new El(undefined, { 'data-s-tab': 'a' })
  const form = new El(holder, { 'data-s-on': 'submit:set:tab:b' })
  run([form])
  form.fire('submit')
  assert.equal(holder.getAttribute('data-s-tab'), 'b')
})

test('a submit trigger that changes a state lets a form with an address post; any other submit is stopped', () => {
  const holder = new El(undefined, { 'data-s-tab': 'a' })
  const cases: [Record<string, string>, boolean][] = [
    [{ 'data-s-on': 'submit:set:tab:b', action: '/f' }, false],
    [{ 'data-s-on': 'submit:toggle:menu', action: '/f' }, true],
    [{ 'data-s-on': 'submit:set:tab:c' }, true],
    [{ 'data-s-on': 'submit:goTo:%2Fnext', action: '/f' }, true],
    [{ 'data-s-on': 'submit:scrollTo:x', action: '/f' }, true],
    [
      { 'data-s-on': 'submit:set:tab:b submit:goTo:%2Fnext', action: '/f' },
      true,
    ],
  ]
  const forms = cases.map(([a]) => new El(holder, a))
  run(forms)
  const stopped = forms.map(f => {
    let n = 0
    f.fire('submit', { preventDefault: () => n++ })
    return n > 0
  })
  // the toggle has no holder for `menu`, so it changes nothing and its submit is stopped
  assert.deepEqual(
    stopped,
    cases.map(c => c[1]),
  )
  assert.equal(holder.getAttribute('data-s-tab'), 'b')
})

test('a submit trigger that sets a state already held still lets a form with an address post', () => {
  const holder = new El(undefined, { 'data-s-tab': 'b' })
  const form = new El(holder, { 'data-s-on': 'submit:set:tab:b', action: '/f' })
  run([form])
  let n = 0
  form.fire('submit', { preventDefault: () => n++ })
  assert.equal(n, 0)
  assert.equal(holder.getAttribute('data-s-tab'), 'b')
})

test('a toggle sets aria-expanded; Escape closes it and returns the focus to its button', () => {
  const holder = new El(undefined, { 'data-s-menu': 'off' })
  const btn = new El(holder, { 'data-s-on': 'click:toggle:menu' })
  run([btn])
  assert.equal(btn.getAttribute('aria-expanded'), 'false')
  btn.fire('click')
  assert.equal(btn.getAttribute('aria-expanded'), 'true')
  assert.equal(holder.getAttribute('data-s-menu'), 'on')
  holder.fire('keydown', { key: 'a' })
  assert.equal(holder.getAttribute('data-s-menu'), 'on')
  holder.fire('keydown', { key: 'Escape' })
  assert.equal(holder.getAttribute('data-s-menu'), 'off')
  assert.equal(btn.getAttribute('aria-expanded'), 'false')
  assert.deepEqual(btn.calls, ['focus'])
})

test('a pressed toggle says aria-pressed, is no disclosure, and Escape leaves its state', () => {
  const holder = new El(undefined, { 'data-s-ack': 'off' })
  const btn = new El(holder, {
    'data-s-on': 'click:toggle:ack',
    'aria-pressed': 'false',
  })
  run([btn])
  btn.fire('click')
  assert.equal(btn.getAttribute('aria-pressed'), 'true')
  assert.equal(btn.getAttribute('aria-expanded'), null)
  holder.fire('keydown', { key: 'Escape' })
  assert.equal(holder.getAttribute('data-s-ack'), 'on')
  assert.equal(btn.getAttribute('aria-pressed'), 'true')
})

test('a goTo trigger does not stop the triggers after it', () => {
  const holder = new El(undefined, { 'data-s-tab': 'a' })
  const link = new El(holder, { 'data-s-on': 'click:goTo:%2Fabout%3Fa%3D1' })
  const btn = new El(holder, { 'data-s-on': 'click:set:tab:b' })
  run([link, btn])
  btn.fire('click')
  assert.equal(holder.getAttribute('data-s-tab'), 'b')
})

/** Two controls on the disclosure `menu`: one opens it, one closes it by setting; a third toggle sits in an inner holder of the same name. */
function disclosure() {
  const holder = new El(undefined, { 'data-s-menu': 'off' })
  const a = new El(holder, { 'data-s-on': 'click:toggle:menu' })
  const b = new El(holder, { 'data-s-on': 'click:toggle:menu' })
  const close = new El(holder, { 'data-s-on': 'click:set:menu:off' })
  return { holder, a, b, close }
}
const expanded = (...es: El[]) => es.map(e => e.getAttribute('aria-expanded'))

test('two toggle controls on one disclosure agree after either one acts', () => {
  const { holder, a, b } = disclosure()
  run([a, b])
  assert.deepEqual(expanded(a, b), ['false', 'false'])
  a.fire('click')
  assert.equal(holder.getAttribute('data-s-menu'), 'on')
  assert.deepEqual(expanded(a, b), ['true', 'true'])
  b.fire('click')
  assert.equal(holder.getAttribute('data-s-menu'), 'off')
  assert.deepEqual(expanded(a, b), ['false', 'false'])
})

test('a set control turns a toggle control off', () => {
  const { holder, a, b, close } = disclosure()
  run([a, b, close])
  a.fire('click')
  assert.deepEqual(expanded(a, b), ['true', 'true'])
  close.fire('click')
  assert.equal(holder.getAttribute('data-s-menu'), 'off')
  assert.deepEqual(expanded(a, b), ['false', 'false'])
})

test('a nested holder of the same name does not change the outer controls', () => {
  const outer = new El(undefined, { 'data-s-menu': 'off' })
  const oc = new El(outer, { 'data-s-on': 'click:toggle:menu' })
  const inner = new El(outer, { 'data-s-menu': 'off' })
  const ic = new El(inner, { 'data-s-on': 'click:toggle:menu' })
  run([oc, ic])
  ic.fire('click')
  assert.equal(inner.getAttribute('data-s-menu'), 'on')
  assert.equal(outer.getAttribute('data-s-menu'), 'off')
  assert.deepEqual(expanded(oc, ic), ['false', 'true'])
  oc.fire('click')
  assert.deepEqual(expanded(oc, ic), ['true', 'true'])
  assert.equal(inner.getAttribute('data-s-menu'), 'on')
  // the outer one closing leaves the inner control as the inner holder has it
  oc.fire('click')
  assert.equal(outer.getAttribute('data-s-menu'), 'off')
  assert.deepEqual(expanded(oc, ic), ['false', 'true'])
})

test("Escape closes every control's aria-expanded", () => {
  const { holder, a, b } = disclosure()
  run([a, b])
  b.fire('click')
  holder.fire('keydown', { key: 'Escape' })
  assert.equal(holder.getAttribute('data-s-menu'), 'off')
  assert.deepEqual(expanded(a, b), ['false', 'false'])
})

test('hover undo restores the aria of every control', () => {
  const holder = new El(undefined, { 'data-s-menu': 'off' })
  const a = new El(holder, { 'data-s-on': 'click:toggle:menu' })
  const b = new El(holder, {
    'data-s-on': 'click:toggle:menu hover:set:menu:on',
  })
  run([a, b])
  b.fire('mouseenter')
  assert.deepEqual(expanded(a, b), ['true', 'true'])
  b.fire('mouseleave')
  assert.equal(holder.getAttribute('data-s-menu'), 'off')
  assert.deepEqual(expanded(a, b), ['false', 'false'])
})

test('a control on the holder itself still follows', () => {
  const holder = new El(undefined, {
    'data-s-menu': 'off',
    'data-s-on': 'click:toggle:menu',
  })
  run([holder])
  holder.fire('click')
  assert.equal(holder.getAttribute('aria-expanded'), 'true')
  holder.fire('click')
  assert.equal(holder.getAttribute('aria-expanded'), 'false')
})

test('the script offers its one state write to the live script, which reaches every control', () => {
  const { holder, a, b } = disclosure()
  const r = run([a, b])
  assert.equal(typeof r.d._P, 'function')
  r.d._P!(holder, 'data-s-menu', 'on')
  assert.equal(holder.getAttribute('data-s-menu'), 'on')
  assert.deepEqual(expanded(a, b), ['true', 'true'])
})

/** A tab list of three tabs on the state `tab`; `inner` adds a second list nested in the first panel's place. */
function keyTabs(o: { rtl?: boolean; noStyle?: boolean } = {}) {
  const holder = new El(undefined, { 'data-s-tab': 'a' })
  const list = new El(holder, { role: 'tablist' })
  const ts = ['a', 'b', 'c'].map(
    v =>
      new El(list, {
        role: 'tab',
        'aria-selected': String(v == 'a'),
        tabindex: v == 'a' ? '0' : '-1',
        'data-s-on': `click:set:tab:${v}`,
      }),
  )
  const r = run(ts, o)
  const press = (
    t: El,
    key: string,
    mods: {
      altKey?: boolean
      ctrlKey?: boolean
      metaKey?: boolean
      shiftKey?: boolean
    } = {},
  ) => {
    let stopped = 0
    t.fire('keydown', { key, ...mods, preventDefault: () => stopped++ })
    return stopped
  }
  const stops = () => ts.map(t => t.getAttribute('tabindex'))
  return { holder, list, ts, r, press, stops }
}

test('choosing a tab leaves only that tab a tab stop', () => {
  const p = keyTabs()
  assert.deepEqual(p.stops(), ['0', '-1', '-1'])
  p.ts[2].fire('click')
  assert.deepEqual(p.stops(), ['-1', '-1', '0'])
})

test('a holder set to a value no tab selects leaves the first tab as the tab stop', () => {
  const p = keyTabs()
  p.r.d._P!(p.holder, 'data-s-tab', 'none')
  assert.deepEqual(
    p.ts.map(t => t.getAttribute('aria-selected')),
    ['false', 'false', 'false'],
  )
  assert.deepEqual(p.stops(), ['0', '-1', '-1'])
  // a tab selected again takes the stop back
  p.ts[2].fire('click')
  assert.deepEqual(p.stops(), ['-1', '-1', '0'])
})

test('a state set while the whole tab list is hidden keeps the selected tab the tab stop', () => {
  const p = keyTabs()
  for (const t of p.ts) t.visible = false
  p.r.d._P!(p.holder, 'data-s-tab', 'c')
  assert.deepEqual(p.stops(), ['-1', '-1', '0'])
  // shown again, the list is still reachable by Tab, once
  for (const t of p.ts) t.visible = true
  assert.deepEqual(p.stops(), ['-1', '-1', '0'])
})

test('a hidden tab stop at load hands the stop to the first visible tab, so the list never has two', () => {
  const holder = new El(undefined, { 'data-s-tab': 'a' })
  const list = new El(holder, { role: 'tablist' })
  const ts = ['a', 'b', 'c'].map(
    v =>
      new El(list, {
        role: 'tab',
        tabindex: v == 'a' ? '0' : '-1',
        'data-s-on': `click:set:tab:${v}`,
      }),
  )
  ts[0].visible = false
  run(ts)
  assert.deepEqual(
    ts.map(t => t.getAttribute('tabindex')),
    ['-1', '0', '-1'],
  )
})

test('arrow keys, Home and End move focus and select', () => {
  const p = keyTabs()
  assert.equal(p.press(p.ts[0], 'ArrowRight'), 1)
  assert.equal(p.holder.getAttribute('data-s-tab'), 'b')
  assert.deepEqual(p.ts[1].calls, ['focus', 'click'])
  p.press(p.ts[1], 'End')
  assert.equal(p.holder.getAttribute('data-s-tab'), 'c')
  p.press(p.ts[2], 'ArrowRight')
  assert.equal(p.holder.getAttribute('data-s-tab'), 'a')
  p.press(p.ts[0], 'ArrowLeft')
  assert.equal(p.holder.getAttribute('data-s-tab'), 'c')
  p.press(p.ts[2], 'Home')
  assert.equal(p.holder.getAttribute('data-s-tab'), 'a')
  assert.deepEqual(p.stops(), ['0', '-1', '-1'])
  assert.equal(p.press(p.ts[0], 'a'), 0, 'another key is left alone')
  assert.equal(p.press(p.ts[0], 'ArrowDown'), 0)
})

test('a key held with Alt, Ctrl or Meta is left to the browser', () => {
  const p = keyTabs()
  for (const [key, mods] of [
    ['ArrowLeft', { altKey: true }],
    ['ArrowRight', { altKey: true }],
    ['Home', { ctrlKey: true }],
    ['End', { metaKey: true }],
  ] as const) {
    assert.equal(
      p.press(p.ts[0], key, mods),
      0,
      `${key} with ${Object.keys(mods)}`,
    )
  }
  assert.equal(p.holder.getAttribute('data-s-tab'), 'a')
  assert.deepEqual(p.ts[0].calls, [])
  assert.deepEqual(p.ts[1].calls, [])
  assert.deepEqual(p.ts[2].calls, [])
  // the same key with no modifier still moves
  assert.equal(p.press(p.ts[0], 'ArrowRight'), 1)
  assert.equal(p.holder.getAttribute('data-s-tab'), 'b')
})

test('Home on the first tab keeps it', () => {
  const p = keyTabs()
  p.press(p.ts[0], 'Home')
  assert.equal(p.holder.getAttribute('data-s-tab'), 'a')
  assert.deepEqual(p.ts[0].calls, ['focus', 'click'])
  assert.deepEqual(p.stops(), ['0', '-1', '-1'])
})

test('arrow keys flip in a right-to-left list', () => {
  const p = keyTabs({ rtl: true })
  p.press(p.ts[0], 'ArrowLeft')
  assert.equal(p.holder.getAttribute('data-s-tab'), 'b')
  p.press(p.ts[1], 'ArrowRight')
  assert.equal(p.holder.getAttribute('data-s-tab'), 'a')
  p.press(p.ts[0], 'ArrowRight')
  assert.equal(p.holder.getAttribute('data-s-tab'), 'c')
})

test('a nested tablist is ignored by the outer one', () => {
  const holder = new El(undefined, { 'data-s-tab': 'a', 'data-s-sub': 'x' })
  const list = new El(holder, { role: 'tablist' })
  const t1 = new El(list, {
    role: 'tab',
    'data-s-on': 'click:set:tab:a',
  })
  const inner = new El(list, { role: 'tablist' })
  const i1 = new El(inner, { role: 'tab', 'data-s-on': 'click:set:sub:x' })
  const i2 = new El(inner, { role: 'tab', 'data-s-on': 'click:set:sub:y' })
  const t2 = new El(list, { role: 'tab', 'data-s-on': 'click:set:tab:b' })
  run([t1, i1, i2, t2])
  t1.fire('keydown', { key: 'ArrowRight', preventDefault() {} })
  assert.equal(holder.getAttribute('data-s-tab'), 'b')
  assert.deepEqual(i1.calls, [])
  i1.fire('keydown', { key: 'ArrowRight', preventDefault() {} })
  assert.equal(holder.getAttribute('data-s-sub'), 'y')
  assert.equal(holder.getAttribute('data-s-tab'), 'b')
})

test('a tab with no list around it does nothing on a key, and a page with no getComputedStyle still moves', () => {
  const holder = new El(undefined, { 'data-s-tab': 'a' })
  const t = new El(holder, { role: 'tab', 'data-s-on': 'click:set:tab:a' })
  run([t])
  assert.doesNotThrow(() =>
    t.fire('keydown', { key: 'ArrowRight', preventDefault() {} }),
  )
  assert.deepEqual(t.calls, [])
  const p = keyTabs({ noStyle: true })
  assert.doesNotThrow(() => p.press(p.ts[0], 'ArrowRight'))
  assert.equal(p.holder.getAttribute('data-s-tab'), 'b')
})

test('a tab that also has a hover entry gets one key handler', () => {
  const holder = new El(undefined, { 'data-s-tab': 'a' })
  const list = new El(holder, { role: 'tablist' })
  const t1 = new El(list, {
    role: 'tab',
    'data-s-on': 'click:set:tab:a hover:set:tab:a',
  })
  const t2 = new El(list, { role: 'tab', 'data-s-on': 'click:set:tab:b' })
  run([t1, t2])
  assert.equal(t1.ls.get('keydown')?.length, 1)
  t1.fire('keydown', { key: 'ArrowRight', preventDefault() {} })
  assert.deepEqual(t2.calls, ['focus', 'click'])
})

test('goTo allows file: only when the page itself is on file:', () => {
  // On https:, file: is refused
  const onWeb = new El(undefined, {
    'data-s-on': 'click:goTo:file%3A%2F%2F%2Fetc%2Fpasswd',
  })
  const rWeb = run([onWeb], {
    href: 'https://x.test/here',
    protocol: 'https:',
  })
  onWeb.fire('click')
  assert.equal(
    (rWeb.w.location as { href: string }).href,
    'https://x.test/here',
  )

  // On file:, file: is allowed
  const onFile = new El(undefined, {
    'data-s-on': 'click:goTo:file%3A%2F%2F%2FUsers%2Fa%2Fabout.html',
  })
  const rFile = run([onFile], {
    href: 'file:///Users/a/index.html',
    protocol: 'file:',
  })
  onFile.fire('click')
  assert.equal(
    (rFile.w.location as { href: string }).href,
    'file:///Users/a/about.html',
  )
})

test('tablist navigation and fallback tab stop skip hidden and disabled tabs, and Shift modifiers are left to the browser', () => {
  const p = keyTabs()
  // Hide tab 0 and disable tab 1; tab 2 is the only visible enabled tab? Wait: hide tab 1 and disable tab 0?
  // Let's test skipping hidden middle tab and disabled tab
  const holder = new El(undefined, { 'data-s-tab': 'a' })
  const list = new El(holder, { role: 'tablist' })
  const tHidden = new El(list, {
    role: 'tab',
    'aria-selected': 'false',
    tabindex: '-1',
    'data-s-on': 'click:set:tab:h',
  })
  tHidden.visible = false
  const tA = new El(list, {
    role: 'tab',
    'aria-selected': 'true',
    tabindex: '0',
    'data-s-on': 'click:set:tab:a',
  })
  const tDis = new El(list, {
    role: 'tab',
    'aria-selected': 'false',
    tabindex: '-1',
    'data-s-on': 'click:set:tab:d',
  })
  tDis.disabled = true
  const tAriaDis = new El(list, {
    role: 'tab',
    'aria-selected': 'false',
    'aria-disabled': 'true',
    tabindex: '-1',
    'data-s-on': 'click:set:tab:ad',
  })
  const tB = new El(list, {
    role: 'tab',
    'aria-selected': 'false',
    tabindex: '-1',
    'data-s-on': 'click:set:tab:b',
  })
  const r = run([tHidden, tA, tDis, tAriaDis, tB])
  // ArrowRight from tA skips tDis and tAriaDis to land on tB
  tA.fire('keydown', { key: 'ArrowRight', preventDefault() {} })
  assert.equal(holder.getAttribute('data-s-tab'), 'b')
  assert.deepEqual(tB.calls, ['focus', 'click'])
  assert.deepEqual(tDis.calls, [])
  assert.deepEqual(tAriaDis.calls, [])
  // Home skips tHidden and lands on tA
  tB.fire('keydown', { key: 'Home', preventDefault() {} })
  assert.equal(holder.getAttribute('data-s-tab'), 'a')
  assert.deepEqual(tHidden.calls, [])
  // Fallback tab stop when state matches hidden tab or none goes to first visible enabled tab (tA), not tHidden
  r.d._P!(holder, 'data-s-tab', 'h')
  assert.equal(tHidden.getAttribute('tabindex'), '-1')
  assert.equal(tA.getAttribute('tabindex'), '0')
  assert.equal(tB.getAttribute('tabindex'), '-1')
  // Shift modifier is left to the browser
  for (const key of ['ArrowLeft', 'ArrowRight', 'Home', 'End']) {
    assert.equal(p.press(p.ts[0], key, { shiftKey: true }), 0, `Shift+${key}`)
  }
  assert.equal(p.holder.getAttribute('data-s-tab'), 'a')
})

test('Escape honors defaultPrevented, stops propagation for nested disclosures, and focuses the invoking or visible toggle', () => {
  // Multi-toggle disclosure: focuses the invoking toggle (b), and falls back to visible toggle (a) if b becomes hidden
  const { holder, a, b } = disclosure()
  run([a, b])
  assert.equal(
    holder.ls.get('keydown')?.length,
    1,
    'one Escape handler per holder/state',
  )
  b.fire('click')
  let stopped = 0
  holder.fire('keydown', {
    key: 'Escape',
    defaultPrevented: true,
    stopPropagation: () => stopped++,
  })
  assert.equal(
    holder.getAttribute('data-s-menu'),
    'on',
    'defaultPrevented Escape is ignored',
  )
  assert.equal(stopped, 0)
  holder.fire('keydown', {
    key: 'Escape',
    stopPropagation: () => stopped++,
  })
  assert.equal(holder.getAttribute('data-s-menu'), 'off')
  assert.equal(stopped, 1)
  assert.deepEqual(b.calls, ['focus'])
  assert.deepEqual(a.calls, [])
  // Open via b, then hide b before Escape: falls back to visible toggle a
  b.fire('click')
  b.visible = false
  holder.fire('keydown', { key: 'Escape', stopPropagation() {} })
  assert.equal(holder.getAttribute('data-s-menu'), 'off')
  assert.deepEqual(a.calls, ['focus'])
})

test('one Escape closes one of two states on a holder, the one written last, and is taken from the browser', () => {
  const holder = new El(undefined, { 'data-s-a': 'off', 'data-s-b': 'off' })
  const a = new El(holder, { 'data-s-on': 'click:toggle:a' })
  const b = new El(holder, { 'data-s-on': 'click:toggle:b' })
  run([a, b])
  const open = () => [
    holder.getAttribute('data-s-a'),
    holder.getAttribute('data-s-b'),
  ]
  let taken = 0
  const escape = () =>
    holder.fire('keydown', { key: 'Escape', preventDefault: () => taken++ })
  b.fire('click')
  a.fire('click')
  escape()
  assert.deepEqual(open(), ['off', 'on'])
  assert.deepEqual([a.calls, b.calls], [['focus'], []])
  escape()
  assert.deepEqual(open(), ['off', 'off'])
  assert.equal(taken, 2)
  // with nothing open the key is the browser's
  escape()
  assert.equal(taken, 2)
})

test('a list hidden as a whole keeps one tab stop, on an enabled tab, when its selected tab is gone or disabled', () => {
  for (const at of ['none', 'a']) {
    const holder = new El(undefined, { 'data-s-tab': at })
    const list = new El(holder, { role: 'tablist' })
    const ts = ['a', 'b', 'c'].map(
      v =>
        new El(list, {
          role: 'tab',
          'aria-selected': String(v == at),
          tabindex: v == at ? '0' : '-1',
          'data-s-on': `click:set:tab:${v}`,
        }),
    )
    for (const t of ts) t.visible = false
    ts[0].disabled = true
    const r = run(ts)
    const stops = () => ts.map(t => t.getAttribute('tabindex'))
    assert.deepEqual(stops(), ['-1', '0', '-1'], at)
    r.d._P!(holder, 'data-s-tab', at)
    assert.deepEqual(stops(), ['-1', '0', '-1'], at)
  }
})

test('hover focusout ignores focus moving to a descendant inside the trigger element', () => {
  const holder = new El(undefined, { 'data-s-tip': 'off' })
  const wrap = new El(holder, { 'data-s-on': 'hover:set:tip:on' })
  const child = new El(wrap)
  const outside = new El(holder)
  const { d } = run([wrap])
  wrap.fire('focusin')
  assert.equal(holder.getAttribute('data-s-tip'), 'on')
  // Moving focus to a child inside wrap keeps the hover state active
  wrap.fire('focusout', { type: 'focusout', relatedTarget: child })
  assert.equal(holder.getAttribute('data-s-tip'), 'on')
  // Moving focus outside wrap undoes it
  wrap.fire('focusout', { type: 'focusout', relatedTarget: outside })
  assert.equal(holder.getAttribute('data-s-tip'), 'off')

  // Pointer leaving while keyboard focus stays inside wrap keeps the state active until focus leaves
  wrap.fire('focusin')
  wrap.fire('mouseenter')
  d.activeElement = child
  wrap.fire('mouseleave')
  assert.equal(holder.getAttribute('data-s-tip'), 'on')
  d.activeElement = outside
  wrap.fire('focusout', { type: 'focusout', relatedTarget: outside })
  assert.equal(holder.getAttribute('data-s-tip'), 'off')

  // Even without a prior focusin, mouseleave respects d.activeElement inside wrap
  d.activeElement = child
  wrap.fire('mouseenter')
  assert.equal(holder.getAttribute('data-s-tip'), 'on')
  wrap.fire('mouseleave')
  assert.equal(holder.getAttribute('data-s-tip'), 'on')
  d.activeElement = outside
  wrap.fire('focusout', { type: 'focusout', relatedTarget: outside })
  assert.equal(holder.getAttribute('data-s-tip'), 'off')

  // Focus leaving while pointer is still hovering keeps the state active until mouseleave
  wrap.fire('mouseenter')
  wrap.fire('focusin')
  d.activeElement = outside
  wrap.fire('focusout', { type: 'focusout', relatedTarget: outside })
  assert.equal(holder.getAttribute('data-s-tip'), 'on')
  wrap.fire('mouseleave')
  assert.equal(holder.getAttribute('data-s-tip'), 'off')
})

test('named controls clobbering HTMLFormElement methods do not break state triggers or holders on forms', () => {
  class FormEl extends El {}
  const decoy = new El()
  const form = new FormEl(undefined, {
    'data-s-sent': 'off',
    'data-s-on': 'submit:set:sent:on',
  })
  for (const k of [
    'getAttribute',
    'setAttribute',
    'closest',
    'querySelectorAll',
    'addEventListener',
    'contains',
    'scrollIntoView',
    'focus',
  ])
    Object.defineProperty(form, k, { value: decoy, configurable: true })
  const afterHolder = new El(undefined, { 'data-s-tab': 'a' })
  const afterBtn = new El(afterHolder, { 'data-s-on': 'click:set:tab:b' })
  run([form, afterBtn], { HTMLFormElement: FormEl })
  form.fire('submit', { preventDefault() {} })
  assert.equal(El.prototype.getAttribute.call(form, 'data-s-sent'), 'on')
  afterBtn.fire('click')
  assert.equal(afterHolder.getAttribute('data-s-tab'), 'b')
})
