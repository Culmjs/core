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
    // buttons outside a row, each with its own value, are one tool; any other node is one, with its rows. So value and row name one button
    // the space is in no name, and so no key is one that every object has
    const by: any = {}
    for (const a of all)
      (by[
        a.name +
          ' ' +
          (a.only &&
          a.row == null &&
          !all.some((o: any) => o != a && o.name == a.name && o.only == a.only)
            ? ''
            : a.node)
      ] ||= []).push(a)
    for (const [key, g] of Object.entries<any>(by)) {
      const [a] = g
      const input = (a.input ??= { properties: {} })
      const properties = input.properties
      input.required = (input.required ?? []).filter((k: string) =>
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
        input.required.push(key)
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
      }
      out.set(
        all.some((o: any) => o.name == a.name && !g.includes(o))
          ? key.trim().replace(' ', '.')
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
      let button = x
      if (x.localName != 'button') {
        // judged on copies, in a form that is never in the page: a call that is refused has touched nothing. What shows, and what is
        // switched off, only the control in the page can say
        const f = d.createElement('form')
        const copies = new Map<any, any>(
          asked(a).map(c => {
            const copy = f.appendChild(c.cloneNode(true))
            // the choice of a select is not copied
            copy.value = c.value
            return [c, copy]
          }),
        )
        for (const [k, p] of Object.entries<any>(a.input.properties)) {
          if (k == t.row) continue
          const given = Object.hasOwn(input, k)
          const v = input[k]
          // of a radio group, the choice with the value given, or the one made
          const c = asked(a, k).find(
            c => c.type != 'radio' || (given ? c.value == v : c.checked),
          )
          const copy = copies.get(c)
          const is = /kb|di/.test(c?.type) ? 'checked' : 'value'
          if (!given) {
            // of a radio group, the choice made and not that it is made
            if (c && c[c.type == 'radio' ? 'value' : is] != (p.default ?? ''))
              (kept ??= []).push(k)
            continue
          }
          if (c) copy[is] = c.type == 'radio' || v
          if (
            !c ||
            (is == 'value'
              ? copy.value != ('' + v).replace(/\r\n?/g, '\n')
              : // folded away, the visitor would not see the tick that is sent as theirs
                copy.checked != c.checked && !c.checkVisibility())
          )
            return no('invalid', k)
        }
        for (const [c, copy] of copies)
          if (!copy.checkValidity())
            return no('invalid', form ? attr(c, 'data-key') : 'value')
        // the button, as the mount judges a form by itself only after a press on it
        button = [...x.querySelectorAll('[type=submit]:enabled')].find(b =>
          b.checkVisibility(),
        )
        if (form && !button) return no('not-ready')
        // a change of this field that the server did not take: this one takes its place, though the field holds the value already
        const [busy, waiting] = s.asks()
        const lost = waiting.findIndex(
          (e: any) => e?.node == a.node && e.row == a.row,
        )
        const again = !busy && lost >= 0
        if (again) {
          waiting.splice(lost, 1)
          for (const c of [x, ...copies.keys()]) c._st = {}
        }
        for (const [c, copy] of copies)
          if (c.checked != copy.checked) c.click()
          else if (c.value != copy.value || again) {
            c.value = copy.value
            for (const t of ['input', 'change'])
              c.dispatchEvent(new Event(t, { bubbles: true }))
          }
      }
      button?.click()
      const e = last()
      if (e == before || e?.action != a.name)
        return no('invalid', button ? undefined : 'value')
      s.b = true
      for (;;) {
        const [busy, waiting, tried] = s.asks()
        if (on.get(el) != s) return no('not-ready')
        if (!busy || !waiting.includes(e)) {
          s.b = false
          // a failure takes away the ids of all that waited
          if (!tried.has(e.id)) return no('failed')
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
  const draw = () => {
    for (const [el, s] of on) {
      const text = JSON.stringify([...tools(s).values()].map(t => t.d))
      if (el.dataset.acts != text) el.dataset.acts = text
    }
  }
  // two for the whole page: the next surface may draw in the same root, and one of its own for each would add up there
  // a patch, and a tab or a menu the visitor opens, change what is on show
  const look = new MutationObserver(draw)
  // so can another width. It draws after the first layout too: until then WebKit has a box for what is hidden
  const width = new ResizeObserver(draw)
  d.addEventListener('culm:surface', ({ detail: { el, view, asks } }: any) => {
    on.delete(el)
    if (!view) return delete el.dataset.acts
    const root = el.firstChild.shadowRoot
    on.set(el, { n: `${++count}`, view, asks, root })
    look.observe(root, {
      attributes: true,
      childList: true,
      subtree: true,
    })
    width.observe(root.firstChild)
    draw()
  })
}
