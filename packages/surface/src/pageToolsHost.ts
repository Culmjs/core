/* eslint-disable @typescript-eslint/no-explicit-any -- the browser's API, the page's scripts and the controls have no types here */
import { nodeOf } from './nodeOf.ts'
/**
 * What an agent in the page can do with a surface. It ships as `_culm/surface-tools.js`, minified by `npm run gen:scripts`, within 4,000 bytes,
 * after `agent.js` and `agent-tools.js`, on a page with a surface whose island offers its act. It writes the actions on show as `data-acts` of the
 * island, and each call is a person's own press: `mountHost.ts` makes the event itself.
 *
 * **One person's words never reach a call that began with another's.** Each surface has a number, which its tools carry in the `$comment` of their
 * schema: so the table's text changes with the surface, and `agent.js` lists the tools again even where the next person has the same ones. The
 * wrapper notes the number of the tool while it passes a call on, and a call without the number of the surface on show is refused: one of an old
 * tool, and any that came round the wrapper. After each wait the surface is looked at again.
 */
export function hostPageTools(d: any, w: any) {
  const was = w._culmTool
  if (!was) return
  // by island: the number `n`, the `view`, what it `asks` its server, its `root`, and `b` while a call acts
  const on = new Map<any, any>()
  let count = 0
  let pass: unknown
  const attr = (x: any, n: string) => x?.getAttribute(n)
  const at = (x: any) => nodeOf(attr(x, 'data-id') ?? '')
  const words = (x: any, n: number) =>
    x.innerText
      .trim()
      .slice(0, n)
      .replace(/\p{Cs}$/u, '')
  const no = (reason: string, field?: string) => ({ ok: false, reason, field })
  const tick = (c: any) => /kb|di/.test(c.type)
  /** The controls of a form's field, or of one that stands alone. A question with no box does not show, so it is not asked. */
  const asked = ({ x }: any, k?: string) =>
    [...x.querySelectorAll(':is(input,select,textarea):enabled')].filter(
      c =>
        c.getClientRects()[0] &&
        (!k || x.localName != 'form' || attr(c, 'data-key') == k),
    )

  /** By name: the tool, and the actions `g` it stands for. */
  const tools = ({ view, root, n }: any) => {
    const out = new Map<string, any>()
    const all = view.actions().flatMap((a: any) => {
      // not a tab, a move or a details
      const x = [
        ...root.querySelectorAll(
          ':is(form,label,fieldset,button:not([data-move]))[data-a]',
        ),
      ].find(x => at(x).node == a.node && at(x).row == a.row)
      // a tick that only the visitor gives
      return !x || x.querySelector('[type=checkbox]:required')
        ? []
        : {
            ...a,
            x,
            only: x.localName == 'button' && a.input?.properties.value.enum[0],
          }
    })
    // buttons with a value of their own are one tool; any other node is one, whatever its rows
    const by: any = {}
    // with a space in each key, none is a name that every object has
    for (const a of all)
      (by[a.name + ' ' + (a.only ? '' : a.node)] ||= []).push(a)
    const groups: any[] = Object.values(by)
    for (const g of groups) {
      const [a] = g
      const input = (a.input ??= { properties: {} })
      const properties = input.properties
      input.required = input.required?.filter((k: string) =>
        g.every((a: any) => asked(a, k)[0]),
      )
      let row = 'row'
      while (row in properties) row += '_'
      const pick = (key: string, of: string, say: (a: any) => string) => {
        const said = new Map<string, string>(g.map((a: any) => [a[of], say(a)]))
        properties[key] = {
          type: 'string',
          enum: [...said.keys()],
          description: [...said].map(p => p.join(' = ')).join('; '),
        }
      }
      if (a.only)
        pick('value', 'only', a => a.input.properties.value.description)
      if (a.row != null) {
        // a key alone says nothing: with the first words of its row
        pick(row, 'row', a => {
          let r = a.x
          while (at(r.parentElement).row == a.row) r = r.parentElement
          return words(r, 60)
        })
        input.required = [...(input.required ?? []), row]
      }
      out.set(
        !a.only && groups.some(o => o != g && o[0].name == a.name)
          ? a.name + '.' + a.node
          : a.name,
        { g, row, d: { description: a.description, input } },
      )
    }
    let read = 'read'
    while (out.has(read)) read += '_'
    // the one tool that says it reads: the word of a server for it would let a press through while a form waits
    out.set(read, {
      d: { description: 'The words it shows now', class: 'read' },
    })
    for (const [name, { d }] of out) {
      d.name = name
      d.input = { ...d.input, $comment: n }
    }
    return out
  }

  const act = async (el: any, s: any, item: string, input: any) => {
    const t = tools(s).get(item)
    const a = t?.g?.find(
      (a: any) =>
        (a.row == null || a.row == input[t.row]) &&
        (!a.only || a.only == input.value),
    )
    if (!t || (t.g && !a)) return no('not-ready')
    let kept: any
    if (a) {
      if (s.b) return no('busy')
      const last = () => s.asks()[1].at(-1)
      const before = last()
      const { x } = a
      const form = x.localName == 'form'
      let back: any = no
      if (x.localName == 'button') x.click()
      else {
        // `_sm`: what the mount knows of a control. A group comes after its radios, as an event of one clears the mark of the group
        const old = [x, ...x.querySelectorAll('*')]
          .map(c => [c, c.value, c.checked, c._sm])
          .reverse()
        const tell = (c: any) =>
          ['input', 'change'].map(t =>
            c.dispatchEvent(new Event(t, { bubbles: true })),
          )
        // nothing is waited for before this, so no change of the visitor's can lie between
        back = (why: string, field?: string) => {
          for (const [c, value, checked, mark] of old) {
            if (c.value != value || c.checked != checked) {
              c.value = value
              c.checked = checked
              tell(c)
            }
            c._sm = mark
          }
          return no(why, field)
        }
        // of a radio group, the choice with the value given, or the one made
        const one = (k: string) =>
          asked(a, k).find(
            c =>
              c.type != 'radio' ||
              (k in input ? c.value == input[k] : c.checked),
          )
        const holds = (c: any, v: any) =>
          tick(c)
            ? c.checked == (c.type == 'radio' || v)
            : c.value == ('' + v).replace(/\r\n?/g, '\n')
        const given = Object.keys(input).filter(k => k != t.row)
        // once: a surface has no state that follows a field, so no answer opens another question
        for (const k of given) {
          const c = one(k)
          if (!c || holds(c, input[k])) continue
          // folded away, the visitor would not see the tick that is sent as theirs
          if (tick(c)) {
            if (c.checkVisibility()) c.click()
          } else {
            c.value = input[k]
            tell(c)
          }
        }
        for (const [k, p] of Object.entries<any>(a.input.properties)) {
          const c = one(k)
          if (given.includes(k)) {
            if (!c || !holds(c, input[k])) return back('invalid', k)
          } else if (c && (tick(c) ? c.checked : c.value) != (p.default ?? ''))
            (kept ??= []).push(k)
        }
        const bad = asked(a).find(c => !c.checkValidity())
        if (bad) return back('invalid', form ? attr(bad, 'data-key') : 'value')
        if (form) {
          // the button, as the mount judges a form by itself only after a press on it
          const b = [...x.querySelectorAll('[type=submit]:enabled')].find(b =>
            b.checkVisibility(),
          )
          if (!b) return back('not-ready')
          b.click()
        }
      }
      const e = last()
      if (!e || e == before || e.action != a.name)
        return back('invalid', form || back == no ? undefined : 'value')
      s.b = true
      for (;;) {
        const [busy, waiting, tried] = s.asks()
        if (on.get(el) != s) return no('not-ready')
        const waits = waiting.includes(e)
        if (!waits || !busy) {
          s.b = false
          if (waits || !tried.has(e.id)) return no('failed')
          break
        }
        await new Promise(r => setTimeout(r, 30))
      }
    }
    return { ok: true, text: words(s.root.querySelector('.s-site'), 4e3), kept }
  }

  w._culmTool = (e: any, run: any, act: any) => {
    const call = was(e, run, act)
    return (input: any) => {
      pass = e.i.$comment
      // the two scripts send `culm-act` before this returns
      try {
        return call(input)
      } finally {
        pass = 0
      }
    }
  }
  // it does not bubble
  d.addEventListener(
    'culm-act',
    (ev: any) => {
      const s = on.get(ev.target)
      const { item, input, reply } = ev.detail
      if (!s) return
      ev.preventDefault()
      reply(pass == s.n ? act(ev.target, s, item, input) : no('not-ready'))
    },
    true,
  )
  d.addEventListener('culm:surface', ({ detail: { el, view, asks } }: any) => {
    on.delete(el)
    if (!view || !el.dataset.tm) return delete el.dataset.acts
    const root = el.firstChild.shadowRoot
    const s: any = { n: `${++count}`, view, asks, root }
    const draw = () => {
      if (on.get(el) != s) return
      const text = JSON.stringify([...tools(s).values()].map(t => t.d))
      if (el.dataset.acts != text) el.dataset.acts = text
    }
    on.set(el, s)
    // a patch, and a tab or a menu the visitor opens, change what is on show
    new MutationObserver(draw).observe(root, {
      attributes: true,
      childList: true,
      subtree: true,
    })
    // so can another width. It draws after the first layout too: until then WebKit has a box for what is hidden
    new ResizeObserver(draw).observe(root.firstChild)
    draw()
  })
}
