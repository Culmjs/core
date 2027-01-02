import { hostStates } from '@culmjs/core/scripts'
import type { MountOptions, SurfaceView } from './mount.js'
import { nodeOf } from './nodeOf.ts'
import type { SurfaceActionInfo } from '@culmjs/core'
import type {
  Content,
  CssEdit,
  Patch,
  PatchElement,
  SurfaceEvent,
} from './types.ts'

/** An event before its id and the state it was made on are put to it. */
type Told = SurfaceEvent extends infer E
  ? E extends unknown
    ? Omit<E, 'id' | 'surface' | 'v' | 'revision'>
    : never
  : never
/** A row and the ones it was put between. */
type Move = { row: string; after?: string; before?: string }
type State = Pick<SurfaceEvent, 'surface' | 'v' | 'revision'>
export { nodeOf }
const redo = (order: string[], { row, after, before }: Move): string[] => {
  const rest = order.filter(k => k !== row)
  const i =
    after !== undefined && rest.includes(after)
      ? rest.indexOf(after) + 1
      : before !== undefined
        ? rest.indexOf(before)
        : -1
  return i < 0 || !order.includes(row) ? order : rest.toSpliced(i, 0, row)
}
/** The content with its rows in this order, each in a place a row has now. */
const arrange = (content: Content[], order: string[]): Content[] => {
  const by = new Map<string, Content>()
  const each = (c: Content[], f: (x: Content, row: string) => Content) =>
    c.map((x): Content => {
      if (typeof x === 'string') return x
      if ('tag' in x) return { ...x, content: each(x.content, f) }
      const { row } = nodeOf(x.id)
      return row === undefined ? x : f(x, row)
    })
  each(content, (x, row) => (by.set(row, x), x))
  let i = 0
  return each(content, () => by.get(order[i++]!)!)
}
const own = Object.hasOwn
const stringify = JSON.stringify
const attr = (x: Element, n: string) => x.getAttribute(n)
const isEl = (x: unknown): x is Element => x instanceof Element
const views = new WeakMap<Element, SurfaceView>()
const SVG = 'http://www.w3.org/2000/svg'
/** What a person can change: a radio group is its fieldset. */
const CONTROLS = 'input:not([type=radio]),textarea,select,fieldset'
const radios = (x: Element) =>
  [...x.querySelectorAll('input')].filter(r => r.type === 'radio')
/** What a control holds, and what its attributes say it starts with. */
const valueOf = (x: Element, start?: boolean): string | boolean => {
  const c = x as HTMLInputElement
  if (x.localName === 'fieldset')
    return (
      radios(x).find(r => (start ? r.defaultChecked : r.checked))?.value ?? ''
    )
  if (c.type === 'checkbox') return start ? c.defaultChecked : c.checked
  if (!start) return c.value
  if (x.localName !== 'select') return c.defaultValue
  const o = [...(x as unknown as HTMLSelectElement).options]
  return (o.find(p => p.defaultSelected) ?? o[0])?.value ?? ''
}
/** A field that has an action: its label, or the fieldset of a radio group. */
const FIELD = 'label[data-a],fieldset[data-a]'
/** How long a text rests before it is told: the pause live data has. */
const REST = 300
/** Words that wait to be read out, and how long they then stay. */
const QUIET = 500
const SPOKEN = 5000
const MAX_SPOKEN = 500
/** The words of an element that are its own: not those of an element with an id, nor a control's. */
const wordsOf = (e: PatchElement | undefined): string =>
  !e || /^(option|textarea)$/.test(e.tag)
    ? ''
    : e.content
        .map(c => (typeof c === 'string' ? c : 'tag' in c ? wordsOf(c) : ''))
        .join('')
        .trim()
/** What a patch says a control starts with: a text field given an empty value is told apart from one given none, so that one patch can empty it. */
const givenOf = (x: Element) =>
  x.localName === 'input' && attr(x, 'type') !== 'checkbox'
    ? attr(x, 'value')
    : valueOf(x, true)
/** The controls that hold what the person did, not what the document or a reset put there. */
const byHand = new WeakSet<Element>()
/** What was last told of the control of a field with an action. On the control, as `pageToolsHost.ts` has a change that was lost told again. */
type Known = Element & { _st?: string | number | boolean | null }
const toldOf = (x: Element) => (x as Known)._st
const setTold = (x: Element, v?: Known['_st']) => {
  ;(x as Known)._st = v
}
const setValue = (x: Element, v: string | boolean) => {
  byHand.delete(x)
  const c = x as HTMLInputElement
  if (x.localName === 'fieldset')
    radios(x).forEach(r => (r.checked = r.value === v))
  else if (typeof v === 'boolean') c.checked = v
  else c.value = v
}
/** Whether a list or a group still has a choice of this value. */
const offers = (x: Element, v: string | boolean) =>
  [...x.querySelectorAll('option,input')].some(o => attr(o, 'value') === v)
/** The mount's own rules, which a rule of the page for the host wins over. The root keeps the surface in its box too: `contain` does nothing on a host the page makes `inline` or `contents`, and in an older WebKit it does not cut off there without `overflow`. In the first layer there is, where `!important` wins over any the CSS of a patch has. */
const HOST_CSS =
  '@layer{:host>:first-child{contain:layout paint!important;overflow:clip!important}}:host{display:block}:host([hidden]){display:none}.s-site{flex:1;min-width:0}[data-move]{touch-action:none}:where([data-i-on]){display:grid}'
/** With `fill`: the root is as high as the host, and its top block as the root. */
const FILL_CSS =
  ':host(:not([hidden])),.s-site>:first-child{display:grid;grid-template-columns:minmax(0,1fr)}.s-site>:first-child{flex:1 0 auto}'

const hasBox = (x: Element) => x.getClientRects()[0]
const isFn = (v: unknown) => typeof v === 'function'

/** Runs `f`; a throw is rethrown on a microtask, so the product sees it and the mount goes on. */
const run = (f: () => void) => {
  try {
    f()
  } catch (e) {
    queueMicrotask(() => {
      throw e
    })
  }
}

export function mountSurface(
  el: HTMLElement,
  options: MountOptions,
): SurfaceView {
  const doc = document
  const { appear } = options
  if (appear && !/^(fade|rise)$/.test(appear as string) && !isFn(appear))
    throw new Error('appear is "fade", "rise" or a function.')
  // an element cloned from a <template> belongs to the template's own document, whose style sheets are not this page's
  if (el.ownerDocument !== doc) {
    const top = el.getRootNode({ composed: true })
    if (top.nodeType !== 9) doc.adoptNode(top)
    if (el.ownerDocument !== doc)
      throw new Error(
        'mountSurface: the element belongs to another document. Copy it with document.importNode.',
      )
  }
  const style = el.style
  views.get(el)?.destroy() // a second mount takes the element over
  const root = el.shadowRoot ?? el.attachShadow({ mode: 'open' })
  const setRoot = (...n: Node[]) => root.replaceChildren(...n)
  setRoot()
  const contain = [
    'contain',
    style.getPropertyValue('contain'),
    style.getPropertyPriority('contain'),
  ] as const
  style.setProperty('contain', 'layout paint', 'important')
  const css = new CSSStyleSheet()
  const fontSheet = new CSSStyleSheet()
  const setFontSheet = (add: boolean) => {
    const a = doc.adoptedStyleSheets
    if (add !== a.includes(fontSheet))
      doc.adoptedStyleSheets = add
        ? [...a, fontSheet]
        : a.filter(s => s !== fontSheet)
  }
  const hostCss = new CSSStyleSheet()
  hostCss.replaceSync(HOST_CSS + (options.fill ? FILL_CSS : ''))
  root.adoptedStyleSheets = [hostCss, css]
  const abort = new AbortController()
  let live = true
  let states: AbortController | undefined
  let linking = false // a click on a link is being dispatched: the link reports, not a goTo trigger inside it
  let shown: { surface: string; v: number; revision?: number } | undefined
  let held = new Map<string, PatchElement>()
  let parents = new Map<string, string>()
  let acts: SurfaceActionInfo[] = []
  let cssText = ''
  let fontText = ''
  const els = new Map<string, Element>()
  let scheme: string | undefined
  const paint = () => {
    const top = els.get('')
    if (scheme && top)
      top.setAttribute(
        'class',
        (attr(top, 'class') ?? '').replace(
          /s-scheme-\w+/,
          's-scheme-' + scheme,
        ),
      )
  }
  // what a patch changes is read out once the patches stop; it is hidden through `style`, as a host's policy may refuse a style attribute
  const status =
    options.announce === false ? undefined : doc.createElement('div')
  if (status) {
    status.setAttribute('role', 'status')
    status.style.cssText =
      'position:absolute;top:0;left:0;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)'
  }
  const said = new Set<string>()
  let spoken = new Map<string, string>() // what was last read of each
  let timer: ReturnType<typeof setTimeout> | undefined
  const announce = (next: Map<string, PatchElement>) => {
    if (!status) return
    for (const [id, e] of next) {
      const now = wordsOf(e)
      if (now && now !== wordsOf(held.get(id))) said.add(id)
    }
    if (!said.size) return
    clearTimeout(timer)
    timer = setTimeout(() => {
      const text = [...held].flatMap(([id, e]) => {
        const x = els.get(id)
        if (
          !said.has(id) ||
          !x?.checkVisibility() ||
          x.closest('[aria-hidden=true]')
        )
          return []
        const words = wordsOf(e)
        const was = spoken.get(id)
        spoken.set(id, words)
        // a text that grew is read on from its last whole word
        return was && words.startsWith(was)
          ? words.slice(
              /\s/.test(words[was.length] ?? '')
                ? was.length + 1
                : was.search(/\S*$/),
            )
          : words
      })
      spoken = new Map([...spoken].filter(([id]) => held.has(id)))
      said.clear()
      status.textContent = text.join(' ').slice(0, MAX_SPOKEN)
      timer = setTimeout(() => (status.textContent = ''), SPOKEN)
    }, QUIET)
  }

  // the element that had the focus and what is around it, inmost first, while `stand` has the focus for it
  let trail: [Element, string | null][] = []
  let stand: Element | undefined
  /** Called before a patch is drawn; the function it returns puts the focus back where it was, or as near as there is. */
  const keepFocus = () => {
    const at = root.activeElement
    if (at !== stand || !at) {
      trail = []
      stand = undefined
      for (let x = at; x; x = x.parentElement)
        trail.push([x, attr(x, 'data-id')])
    }
    const key = trail[0] && attr(trail[0][0], 'data-key')
    // what the focused control holds, a radio's group for a radio: read now, as drawing can change a radio's
    const holds = (x: Element | null | undefined) =>
      x && attr(x, 'type') === 'radio' ? x.closest('fieldset') : x
    const old = at !== stand && key ? holds(at) : undefined
    const typed = old && ([valueOf(old), givenOf(old)] as const)
    return () => {
      const usable = (x: Element) =>
        x.isConnected && !x.matches(':disabled') && x.checkVisibility()
      const first = trail[0]?.[0]
      if (!first || (root.activeElement === first && usable(first))) return
      const now = trail.map(([x, id]) =>
        x.isConnected ? x : id === null ? undefined : els.get(id),
      )
      // a control drawn again is looked for in its own form only, or its own field: another row's or form's may have the same key
      const form =
        now[trail.findIndex(([x]) => x.localName === 'form')] ??
        now.find(x => x?.matches(FIELD))
      const again =
        key &&
        [...(form?.querySelectorAll('[data-key]') ?? [])].find(
          c =>
            attr(c, 'data-key') === key &&
            (attr(c, 'type') !== 'radio' ||
              attr(c, 'value') === attr(first, 'value')),
        )
      now.splice(1, 0, again || undefined)
      for (const [i, y] of now.entries()) {
        if (!y || !usable(y)) continue
        const to = y as HTMLElement
        to.focus({ preventScroll: true })
        if (root.activeElement !== to && i > 1 && !attr(to, 'tabindex')) {
          to.setAttribute('tabindex', '-1')
          to.addEventListener('blur', () => to.removeAttribute('tabindex'), {
            once: true,
          })
          to.focus({ preventScroll: true })
        }
        if (root.activeElement !== to) continue
        stand = i > 1 ? to : undefined
        // what was typed goes along to the same field drawn again; one with another id or start may be another record's
        const c = holds(to)
        if (
          typed &&
          c &&
          to === again &&
          !old.isConnected &&
          to.localName === first.localName &&
          attr(to, 'type') === attr(first, 'type') &&
          attr(to.closest('[data-id]')!, 'data-id') ===
            trail.find(([, id]) => id !== null)?.[1] &&
          typed[1] === givenOf(c) &&
          typed[0] !== valueOf(c) &&
          (!/^(select|fieldset)$/.test(c.localName) || offers(c, typed[0]))
        ) {
          setValue(c, typed[0])
          if (taken.has(old)) taken.add(c)
          if (byHand.has(old)) byHand.add(c)
          // what waited to be told of the old one is told of this one
          setTold(c, toldOf(old))
          const f = to.closest(FIELD)
          const was = old.closest(FIELD)!
          if (f && due.has(was)) {
            wait(f, due.get(was)!.at)
            drop(was)
          }
        }
        return
      }
    }
  }

  const nm = (tag: string, svg: boolean) =>
    svg && own(SVG_CASE, tag) ? SVG_CASE[tag]! : tag
  const create = (tag: string, svg: boolean) =>
    svg ? doc.createElementNS(SVG, nm(tag, svg)) : doc.createElement(tag)
  // the controls whose value the person has sent, or the mount has set: a patch that changes what one starts with changes what it holds
  const taken = new WeakSet<Element>()
  const controls = (x: ParentNode) => [
    ...(isEl(x) && x.matches(CONTROLS) ? [x] : []),
    ...x.querySelectorAll(CONTROLS),
  ]
  const applied = new WeakMap<Element, Record<string, string>>() // the attributes last written
  const inline = new WeakSet<Element>() // elements without an id of their own
  // a runtime-state attribute (not `data-s-on`, `data-s-pattern`, `data-s-open`, which the script does not own) keeps the value the runtime gave it
  const runtime = (x: Element, n: string, was: Record<string, string>) => {
    const v = attr(x, n)
    return (
      (isState(n) || /^(aria-(pressed|selected)|tabindex)$/.test(n)) &&
      own(was, n) &&
      v !== null &&
      v !== was[n]
    )
  }
  const setAttrs = (
    x: Element,
    svg: boolean,
    was: Record<string, string>,
    now: Record<string, string>,
  ) => {
    for (const n in was)
      if (own(was, n) && !own(now, n)) x.removeAttribute(nm(n, svg))
    // `type` last: a range finds its middle between bounds it already has
    for (const [n, v] of Object.entries(now).sort(
      ([a], [b]) => +(a === 'type') - +(b === 'type'),
    ))
      if ((!own(was, n) || was[n] !== v) && !runtime(x, n, was))
        x.setAttribute(nm(n, svg), v)
    // Only the states script writes aria-expanded. It restores it for any remaining toggle.
    if (now['aria-pressed'] || was['data-s-on'] !== now['data-s-on'])
      x.removeAttribute('aria-expanded')
    applied.set(x, now)
  }
  // a radio or an option of another value is another choice: kept, the person's pick would pass to it
  const alike = (
    tag: string,
    a: Record<string, string>,
    b: Record<string, string>,
  ) =>
    a.type === b.type &&
    a['data-key'] === b['data-key'] &&
    ((a.type !== 'radio' && tag !== 'option') || a.value === b.value)
  // the ids a content lists, with whether each is in the SVG namespace, through inline elements
  const refs = (content: Content[], svg: boolean): [string, boolean][] =>
    content.flatMap(c =>
      typeof c === 'string'
        ? []
        : 'tag' in c
          ? refs(c.content, svg || c.tag === 'svg')
          : [[c.id, svg] as [string, boolean]],
    )
  // children in `content` order; adjacent text is one node and empty text none, as the parser would make it.
  // Text and inline elements are reused by position and tag; an element that holds the focus is never moved.
  const fill = (x: Element, svg: boolean, content: Content[]) => {
    const want: Content[] = []
    for (const c of content)
      if (typeof c === 'string') {
        if (typeof want.at(-1) === 'string') want.push(want.pop() + c)
        else if (c) want.push(c)
      } else want.push(c)
    const old = [...x.childNodes]
    const kids = want.map((c, i): Node => {
      const cur = old[i]
      if (typeof c === 'string') {
        if (cur?.nodeType !== 3) return doc.createTextNode(c)
        if ((cur as Text).data !== c) (cur as Text).data = c
        return cur
      }
      if (!('tag' in c)) return els.get(c.id)!
      const s = svg || c.tag === 'svg'
      const was = isEl(cur) ? applied.get(cur) : undefined
      if (
        isEl(cur) &&
        inline.has(cur) &&
        was &&
        cur.localName === nm(c.tag, s) &&
        alike(c.tag, was, c.attrs)
      ) {
        setAttrs(cur, s, was, c.attrs)
        fill(cur, s, c.content)
        return cur
      }
      const made = create(c.tag, s)
      inline.add(made)
      setAttrs(made, s, {}, c.attrs)
      fill(made, s, c.content)
      return made
    })
    const keep = new Set(kids)
    for (const c of old) if (!keep.has(c) && c.parentNode === x) c.remove()
    const at = kids.findIndex(k => k.contains(root.activeElement))
    const put = (k: Node, i: number) => {
      if (x.childNodes[i] !== k) x.insertBefore(k, x.childNodes[i] ?? null)
    }
    if (at < 0) kids.forEach(put)
    else {
      kids.slice(0, at).forEach(put)
      if (kids[at]!.parentNode !== x) put(kids[at]!, at)
      let prev = kids[at]!
      for (const k of kids.slice(at + 1)) {
        if (prev.nextSibling !== k) x.insertBefore(k, prev.nextSibling)
        prev = k
      }
    }
  }

  // by block, the moves of a person that no patch has drawn yet: `held` has the rows in the server's order
  const moved = new Map<string, Move[]>()
  const rowsOf = (content: Content[]) =>
    refs(content, false).flatMap(([id]) => nodeOf(id).row ?? [])
  /**
   * What to draw of a block a patch wrote: the server answers one move after the other, so the moves after the one it has got to are done
   * again, and a row in the hand stays there. An order that no move of the person leads to is the server's word.
   */
  const settle = (id: string, now: Content[], all: boolean): Content[] => {
    const h = drag?.list === id ? drag : undefined
    let left = moved.get(id) ?? []
    moved.delete(id)
    if (!left.length && !h) return now
    const there = rowsOf(now)
    // rows of more than one block each have no order of their own to keep
    if (new Set(there).size < there.length) return now
    let order = rowsOf(held.get(id)?.content ?? [])
    const done = () =>
      stringify(order.filter(k => there.includes(k))) ===
      stringify(there.filter(k => order.includes(k)))
    while (left.length && !done()) {
      order = redo(order, left[0]!)
      left = left.slice(1)
    }
    if (all || !done()) left = []
    if (left.length) moved.set(id, left)
    order = left.reduce(redo, there)
    if (h) {
      const at = near(h)
      h.from = order.indexOf(at.row)
      if (dragged) order = redo(order, at)
    }
    return arrange(now, order)
  }
  const putBack = (id: string, now: ReadonlyMap<string, PatchElement>) => {
    const e = now.get(id)
    if (moved.delete(id) && e) fill(els.get(id)!, false, e.content)
  }
  const draw = (next: Map<string, PatchElement>, all: boolean) => {
    const was = controls(root).map(x => [x, valueOf(x), givenOf(x)] as const)
    for (const [id, x] of els)
      if (!next.has(id)) {
        x.remove()
        els.delete(id)
      }
    const svgOf = new Map<string, boolean>() // whether an id's element is in the SVG namespace
    const parent = new Map<string, string>()
    const fresh = new Set<string>()
    for (const [id, e] of next) {
      const svg = svgOf.get(id) || e.tag === 'svg'
      svgOf.set(id, svg)
      for (const [c, s] of refs(e.content, svg)) {
        svgOf.set(c, s)
        parent.set(c, id)
      }
      const old = held.get(id)
      let x = els.get(id)
      // kept only while its tag, namespace, type, field key and parent are the same
      if (
        !old ||
        !x ||
        old.tag !== e.tag ||
        (x.namespaceURI === SVG) !== svg ||
        !alike(e.tag, old.attrs, e.attrs) ||
        parents.get(id) !== parent.get(id)
      ) {
        els.set(id, (x = create(e.tag, svg)))
        fresh.add(id)
      }
      setAttrs(x, svg, fresh.has(id) ? {} : old!.attrs, e.attrs)
    }
    for (const [id, e] of next)
      if (
        fresh.has(id) ||
        stringify(held.get(id)?.content) !== stringify(e.content) ||
        refs(e.content, false).some(([c]) => fresh.has(c))
      ) {
        fill(els.get(id)!, svgOf.get(id)!, settle(id, e.content, all))
      } else if (all && moved.has(id))
        fill(els.get(id)!, false, settle(id, e.content, all))
    parents = parent
    const top = els.get('')!
    const whole = status ? [top, status] : [top]
    if (
      root.childNodes.length !== whole.length ||
      whole.some((n, i) => root.childNodes[i] !== n)
    )
      setRoot(...whole)
    paint()
    for (const [x, v, start] of was) {
      if (taken.has(x) && givenOf(x) !== start) {
        setValue(x, valueOf(x, true))
        setTold(x)
      }
      // the choices were written again: the person's pick stays while it is still one of them
      else if (
        v !== start &&
        /^(select|fieldset)$/.test(x.localName) &&
        valueOf(x) !== v &&
        offers(x, v)
      )
        setValue(x, v)
    }
  }

  /** What a control holds, as an event says it. */
  const typed = (c: Element, start?: boolean) => {
    const v = valueOf(c, start)
    return typeof v === 'string' ? (typedValue(attr(c, 'type'), v) ?? null) : v
  }
  // fields with an action whose change waits for a rest
  const due = new Map<
    Element,
    { rest: ReturnType<typeof setTimeout>; at: State }
  >()
  const drop = (f: Element) => {
    clearTimeout(due.get(f)?.rest)
    due.delete(f)
  }
  const wait = (f: Element, at = state()) => {
    drop(f)
    due.set(f, { rest: setTimeout(() => tell(f), REST), at })
  }
  const tell = (f: Element) => {
    // the state the person was looking at, whatever came while it rested
    const at = due.get(f)?.at
    drop(f)
    const c = controls(f)[0]
    if (!c) return
    const value = typed(c)
    const last = toldOf(c)
    if (value === (last === undefined ? typed(c, true) : last)) return
    setTold(c, value)
    taken.add(c)
    const key = f.querySelector('[data-key]')?.getAttribute('data-key')
    report(
      {
        kind: 'change',
        ...node(f),
        action: attr(f, 'data-a')!,
        ...(key && { key }),
        value,
      },
      at,
    )
  }
  const flush = () => [...due.keys()].forEach(tell)
  // the states of each block and details with an action, as they last were: a difference that no patch made is the person's
  const seen = new WeakMap<Element, Record<string, string>>()
  const look = (say: boolean) => {
    for (const x of root.querySelectorAll('[data-a]')) {
      if (x.matches('form,button,label,fieldset')) continue
      const now = Object.fromEntries(
        [...x.attributes].flatMap(({ name, value }) =>
          isState(name) ? [[name.slice(7), value]] : [],
        ),
      )
      if (x.localName === 'details')
        now.open = (x as HTMLDetailsElement).open ? 'on' : 'off'
      const was = seen.get(x)
      seen.set(x, now)
      if (say && was)
        for (const [state, value] of Object.entries(now))
          if (own(was, state) && was[state] !== value)
            report({
              kind: 'state',
              ...node(x),
              action: attr(x, 'data-a')!,
              state,
              value,
            })
    }
  }

  // says at the end of a form that a box nobody sees holds it back, and that box
  const note = doc.createElement('div')
  note.setAttribute('role', 'alert')
  let unseen = note as Partial<HTMLInputElement> & Element
  // by a click, a key or a pause of the states script, and the open mark of a details
  const watch = new MutationObserver(() => {
    look(true)
    // the box shows, need not be ticked or is gone: the form may be sent
    if (hasBox(unseen) || !unseen.required || !unseen.form) note.remove()
  })
  watch.observe(root, { subtree: true, attributes: true, childList: true })
  const off = (x: Element) =>
    x.matches(':disabled') || !!x.closest('[aria-disabled=true]')

  /** An element of the page's own DOM that the product draws in, shown at the slot of an island. */
  type Island = {
    name: string
    text: string
    at: Element
    hear: ((settings: Record<string, unknown>) => void)[]
    end(): void
  }
  const islands = new Map<string, Island>()
  const boxes = new WeakSet<EventTarget>()
  // a clean-up runs: a patch from there would draw into one that is half done
  let ending = false
  const endIslands = () => {
    const all = [...islands.values()]
    islands.clear()
    all.forEach(i => i.end())
  }
  const drawIslands = () => {
    for (const [id, i] of islands) {
      const x = els.get(id)
      if (!x || attr(x, 'data-i') !== i.name) {
        islands.delete(id)
        i.end()
      }
    }
    for (const [id, { attrs }] of held) {
      const name = attrs['data-i']
      const make =
        name !== undefined && own(options.islands ?? {}, name)
          ? options.islands![name]
          : undefined
      if (!make) continue
      const text = attrs['data-i-c'] ?? '{}'
      const was = islands.get(id)
      if (was?.text === text && was.at === els.get(id)) continue
      if (was?.hear.length && was.at === els.get(id)) {
        was.text = text
        for (const f of was.hear) run(() => f(JSON.parse(text)))
        continue
      }
      was?.end()
      const at = els.get(id) as HTMLElement
      const box = doc.createElement('div')
      box.slot = `i-${id}`
      boxes.add(box)
      let stop: unknown
      const i: Island = {
        name: name!,
        text,
        at,
        hear: [],
        end() {
          ending = true
          run(() => isFn(stop) && stop())
          ending = false
          box.remove()
          at.removeAttribute('data-i-on')
        },
      }
      islands.set(id, i)
      // the box is as high as the island keeps
      at.setAttribute('data-i-on', '')
      el.append(box)
      try {
        stop = make(box, JSON.parse(text), {
          on: (event, f) => void (event === 'settings' && i.hear.push(f)),
        })
      } catch (e) {
        // the fallback shows again
        i.end()
        i.hear = []
        run(() => {
          throw e
        })
      }
    }
  }

  const view: SurfaceView = {
    patch(patch) {
      if (!live) throw new Error('View destroyed.')
      if (ending) return false
      let p: Patch
      try {
        p = structuredClone(patch) // only checked data is drawn, and each getter is read once
      } catch {
        return bad('is malformed: no copy')
      }
      checkPatch(p)
      const v = verdict(p, shown)
      if (v !== 'apply') return v === 'ignore'
      p.nodes = { ...p.nodes, ...p.newer }
      const next = mergeEntries(p, held)
      // before the fonts are set: an edit out of place changes nothing
      const c =
        typeof p.css === 'object'
          ? editCss(cssText, p.css)
          : (p.css ?? (p.from === 0 ? '' : cssText))
      if (c !== cssText) checkCss(c)
      const f = p.fonts ?? (p.from === 0 ? '' : fontText)
      if (f !== fontText) checkFonts(f)
      // what the person changed is told before this patch, so on the state it was changed in
      look(true)
      // what waits, is in the hand or is drawn by the page is of the surface before, though this one may have the same ids.
      // An answer to it may draw that surface once more, so nothing of this one is set yet
      if (shown?.surface !== p.surface) {
        flush()
        letGo()
        pick()
        note.remove()
        endIslands()
      }
      // `onAction`, or the end of an island, may have destroyed it
      if (!live) return true
      if (f !== fontText) {
        // off the page while it changes
        setFontSheet(false)
        fontSheet.replaceSync((fontText = f))
        setFontSheet(!!f)
      }
      if (c !== cssText) css.replaceSync((cssText = c))
      const refocus = keepFocus()
      draw(next, p.from === 0)
      const later = shown?.surface === p.surface
      if (later) announce(next)
      // the outermost of what this patch adds: an element made again has an id that was held
      const added =
        later && appear
          ? [...next.keys()].filter(
              id => !held.has(id) && held.has(parents.get(id)!),
            )
          : []
      held = next
      acts = p.actions ?? (p.from === 0 ? [] : acts)
      refocus()
      // of another surface each reset is new, as what was typed in the one before is in its fields; on an empty view nothing was
      const before = !shown ? p.v : shown.surface === p.surface ? shown.v : 0
      // an older patch that changed nothing on the screen may come again
      const older = later && p.v === shown!.v && shown!.revision! > p.revision!
      shown = {
        surface: p.surface,
        v: p.v,
        revision: older ? shown!.revision : p.revision,
      }
      states?.abort()
      const ac = (states = new AbortController())
      const hooked: Element[] = []
      const hook = (e: Element | null) => {
        if (!e || own(e, 'closest')) return e
        hooked.push(e)
        // the script asks `closest` for `[data-s-<arg>]` and a tab's `[role=tablist]`, no selector for a goTo's address: only those are let through
        e.closest = (c: string) =>
          /^\[(data-s-[a-z0-9-]+|role=tablist)\]$/.test(c)
            ? hook(Element.prototype.closest.call(e, c))
            : null
        e.addEventListener = (
          t: string,
          f: (e: Event) => void,
          o?: AddEventListenerOptions,
        ) =>
          Element.prototype.addEventListener.call(e, t, x => ours(x) && f(x), o)
        return e
      }
      // ids are found only inside the shadow root; a goTo is reported, never followed
      const page: Parameters<typeof hostStates>[0] = {
        querySelectorAll: q => {
          const l = root.querySelectorAll(q)
          l.forEach(hook)
          return l
        },
        getElementById: id => root.getElementById(id),
      }
      run(() =>
        hostStates(
          page,
          {
            matchMedia: q => matchMedia(q),
            getComputedStyle: e => getComputedStyle(e),
            location: {
              get href() {
                return doc.baseURI // what links resolve against
              },
              set href(v) {
                if (!linking && urlOk(v)) report({ kind: 'goTo', href: v })
              },
            },
          },
          ac.signal,
        ),
      )
      // the script asks for these only while it sets up; no override stays on an element the page can see
      for (const e of hooked as Partial<Element>[]) {
        delete e.closest
        delete e.addEventListener
      }
      for (const [id, at] of Object.entries(p.reset ?? {})) {
        const x = els.get(id)
        if (!x || at <= before) continue
        const { attrs } = held.get(id)!
        if (x.matches('form,label,fieldset')) {
          // the message goes with what was typed
          if (x.contains(note)) note.remove()
          for (const c of controls(x)) {
            setValue(c, valueOf(c, true))
            // the mount wrote it, so a later start of the server's is written too
            taken.add(c)
            setTold(c)
            const f = c.closest(FIELD)
            if (f) drop(f)
          }
        }
        for (const k of Object.keys(attrs))
          if (isState(k)) page._P?.(x, k, attrs[k]!)
        if (x.localName === 'details')
          (x as HTMLDetailsElement).open = own(attrs, 'open')
        const h = grab(x)
        if (h) putBack(h.list, held)
      }
      // Safari's engine calls a date that a script emptied invalid until it has to look again
      for (const c of controls(root))
        (c as HTMLInputElement).setCustomValidity('')
      drawIslands()
      look(false)
      const come = added.map(id => els.get(id)!)
      if (isFn(appear)) {
        if (come[0]) run(() => appear(come))
      } else if (!matchMedia('(prefers-reduced-motion:reduce)').matches)
        for (const x of come)
          x.animate(
            [
              {
                offset: 0,
                opacity: 0,
                ...(appear === 'rise' && { translate: '0 16px' }),
              },
            ],
            { duration: 400, easing: 'ease-out' },
          )
      // the last words of a field that this patch took away
      for (const f of [...due.keys()]) if (!root.contains(f)) tell(f)
      return true
    },
    setScheme(to) {
      if (!/^(light|dark|auto)$/.test(to))
        throw new Error('A scheme is light, dark or auto.')
      scheme = to
      paint()
    },
    actions: () =>
      [...root.querySelectorAll('[data-a]')].flatMap(x => {
        const at = node(x)
        const act = acts.find(a => a.node === at.node)
        const c = x.matches(FIELD) ? controls(x)[0] : x
        return act && x.checkVisibility() && c && !off(c)
          ? [{ ...structuredClone(act), ...at }]
          : []
      }),
    destroy() {
      if (!live) return
      flush()
      // `onAction` may have destroyed it
      if (!live) return
      // before the ends of the islands, which may ask for this again
      live = false
      watch.disconnect()
      endIslands()
      clearTimeout(timer)
      views.delete(el)
      style.setProperty(...contain) // an empty value removes it
      setFontSheet(false)
      root.adoptedStyleSheets = []
      abort.abort()
      states?.abort()
      setRoot()
    },
  }
  // each listener cancels first; an `onAction` that throws is rethrown on a microtask, so the product sees it and the mount goes on
  // not `randomUUID`, which a page without https has not
  const seed = crypto.getRandomValues(new Uint32Array(3)).join('-')
  let count = 0
  const state = (): State => {
    // nothing is drawn yet for an element the page put in itself; a server before 0.0.1-beta.11 names no revision
    const { surface, v, revision } = shown ?? { v: 0 }
    return {
      ...(surface && { surface }),
      v,
      ...(revision !== undefined && { revision }),
    }
  }
  const report = (e: Told, at = state()) => {
    // in the order they were made: what waits is told first
    if (e.kind !== 'change') flush()
    run(() => options.onAction({ ...e, ...at, id: `${seed}-${++count}` }))
  }
  /** Not an event of what the page draws in an island, which passes through the root on its way: that is the page's own. By the path, as a listener may have removed the target. */
  const ours = (e: Event) =>
    isEl(e.target) && !e.composedPath().some(x => boxes.has(x))
  const on = (
    type: string,
    fn: (e: Event, t: Element) => void,
    capture = false,
  ) =>
    root.addEventListener(type, e => ours(e) && fn(e, e.target as Element), {
      signal: abort.signal,
      capture,
    })
  const link = (e: Event, t: Element, say = true) => {
    const a = t.closest('a[href]')
    if (!a) return
    e.preventDefault()
    try {
      // absolute, and read from the attribute so an SVG `a` works too
      const href = new URL(attr(a, 'href')!, doc.baseURI).href
      if (say && urlOk(href)) report({ kind: 'goTo', href })
    } catch {
      // an address URL refuses is cancelled and not reported
    }
  }
  const node = (x: Element) => nodeOf(attr(x, 'data-id') ?? '')
  on('submit', (e, form) => {
    e.preventDefault()
    const action = attr(form, 'data-a')
    if (!action) return
    // a question nobody sees is not asked, but a box that gives consent holds the form back while it is hidden, ticked or not
    const wrong = [...(form as HTMLFormElement).elements].find(c =>
      // what a closed `details` folds away has a box still, what is hidden has none
      hasBox(c)
        ? !(c as HTMLInputElement).checkValidity()
        : c.matches('[type=checkbox]:required'),
    ) as HTMLInputElement | undefined
    note.remove()
    if (wrong) {
      if (hasBox(wrong)) return void wrong.reportValidity()
      // the browser says nothing at a control that is hidden
      unseen = wrong
      // a box that is ticked or disabled has no message: a copy that is neither gives it
      const copy = wrong.cloneNode() as HTMLInputElement
      copy.checked = copy.disabled = false
      const label = wrong.labels![0]!
      // the label alone, without the hint and the error beside it
      note.textContent = `${attr(form, 'data-missing') ?? copy.validationMessage} ${attr(wrong, 'aria-label') ?? (label.querySelector('.s-words>[id]') ?? label).textContent}`
      return form.append(note)
    }
    const input: [string, string | number | boolean][] = []
    for (const i of form.querySelectorAll('[data-key]:enabled'))
      if (hasBox(i)) {
        const type = attr(i, 'type')
        const { value, checked } = i as HTMLInputElement
        // a group with no choice made is left out, as an empty number is
        if (type === 'radio' && !checked) continue
        // a tick is given by the person, or left where they can see it: one that starts folded away is neither
        const v =
          type === 'checkbox'
            ? checked && (byHand.has(i) || i.checkVisibility() || undefined)
            : typedValue(type, value)
        if (v !== undefined) input.push([attr(i, 'data-key')!, v])
      }
    controls(form).forEach(c => taken.add(c))
    report({
      kind: 'submit',
      ...node(form),
      action,
      input: Object.fromEntries(input), // own keys only, so `__proto__` is a key; the last duplicate wins
    })
  })
  /** A change of a field with an action: a choice is told at once, a text once it rests, and nothing of a word an input method is still composing. */
  const changed = (e: Event, t: Element) => {
    const f = t.closest(FIELD)
    if (!f) return
    if ((e as InputEvent).isComposing) drop(f)
    else if (t.matches('select,[type=checkbox],[type=radio]')) tell(f)
    else wait(f)
  }
  on('input', (e, t) => {
    byHand.add(t)
    taken.delete(t)
    const group = t.closest('fieldset')
    if (group) taken.delete(group)
    changed(e, t)
  })
  on('compositionend', changed)
  // the person left the field, or pressed Enter in it
  on('change', (_, t) => {
    const f = t.closest(FIELD)
    if (f && due.has(f)) tell(f)
  })
  // capture phase: the states script runs at the target, before the bubble listener below
  on(
    'click',
    (_, t) => {
      // a task after the dispatch: a microtask would run between the listeners of a real click
      if ((linking = !!t.closest('a[href]')))
        setTimeout(() => (linking = false))
    },
    true,
  )
  on('click', (e, t) => {
    link(e, t)
    // for this press the `submit` above judges what the form holds
    const f = t.closest('button')?.form
    if (f) {
      f.noValidate = true
      setTimeout(() => (f.noValidate = false))
    }
    const b = t.closest('button[data-a]')
    if (b && !b.matches('[data-move]')) {
      const value = attr(b, 'value')
      report({
        kind: 'press',
        ...node(b),
        action: attr(b, 'data-a')!,
        ...(value !== null && { value }),
      })
    }
  })

  /** A row held by its handle: its block, and where it was. */
  type Held = { b: HTMLElement; row: Element; list: string; from: number }
  const rowOf = (x: Element) => node(x).row
  const rowsBy = (h: Held) =>
    [...(h.row.parentElement?.children ?? [])].filter(
      x => rowOf(x) !== undefined,
    )
  function grab(t: Element): Held | undefined {
    const b = t.closest<HTMLElement>('button[data-move]')
    let row: Element | undefined
    for (let x: Element | null = b; x; x = x.parentElement)
      if (rowOf(x) !== undefined) row = x
    // a table's rows are in a part of it that has no id
    const list = row?.parentElement?.closest('[data-id]')
    if (!b || !row || !list) return
    const h = { b, row, list: attr(list, 'data-id')!, from: 0 }
    h.from = rowsBy(h).indexOf(row)
    return h
  }
  /** A patch may have taken the handle away, or disabled it, while it was held. */
  const inUse = (h?: Held) =>
    h?.b.isConnected && h.b.matches(':enabled') ? h : undefined
  /** The rows between move past it, so it keeps the focus and the pointer. */
  const shift = (h: Held, to: number) => {
    const all = rowsBy(h)
    const i = all.indexOf(h.row)
    if (to < 0 || to >= all.length || to === i) return
    if (to > i) h.row.before(...all.slice(i + 1, to + 1))
    else h.row.after(...all.slice(to, i))
    if (status) {
      // its name and its place, with no word to translate
      const text = `${attr(h.b, 'aria-label') ?? h.b.textContent} ${to + 1}/${all.length}`
      status.textContent = text
      setTimeout(() => {
        if (status.textContent === text) status.textContent = ''
      }, SPOKEN)
    }
  }
  /** A row and its neighbours, as they are now. */
  const near = (h: Held): Move => {
    const all = rowsBy(h)
    const i = all.indexOf(h.row)
    const [after, before] = [all[i - 1], all[i + 1]].map(x => x && rowOf(x))
    return {
      row: rowOf(h.row)!,
      ...(after !== undefined && { after }),
      ...(before !== undefined && { before }),
    }
  }
  const place = (h: Held) => {
    if (rowsBy(h).indexOf(h.row) === h.from) return
    const at = near(h)
    moved.set(h.list, [...(moved.get(h.list) ?? []), at])
    report({
      kind: 'move',
      node: node(h.b).node,
      action: attr(h.b, 'data-a')!,
      ...at,
    })
  }
  let drag: Held | undefined
  let picked: Held | undefined
  let dragged = false
  const pick = (h?: Held) => {
    picked?.b.setAttribute('aria-pressed', 'false')
    picked = h
    h?.b.setAttribute('aria-pressed', 'true')
  }
  const letGo = () => {
    if (drag?.row.isConnected) shift(drag, drag.from)
    drag = undefined
  }
  on('pointerdown', (e, t) => {
    const { button, pointerId } = e as PointerEvent
    dragged = false
    drag = button ? undefined : inUse(grab(t))
    drag?.b.setPointerCapture(pointerId)
  })
  // a browser that gives a pressed button no focus (Safari) would send Escape past the surface
  on('mousedown', (e, t) => {
    const h = grab(t)
    if (!h) return
    e.preventDefault()
    h.b.focus({ preventScroll: true })
  })
  on('pointermove', e => {
    if (!drag?.row.isConnected) return
    const { clientX: x, clientY: y } = e as PointerEvent
    const all = rowsBy(drag)
    const over = root.elementFromPoint(x, y)
    const to = all.findIndex(r => r.contains(over))
    const i = all.indexOf(drag.row)
    if (to < 0 || to === i) return
    const a = drag.row.getBoundingClientRect()
    const b = all[to]!.getBoundingClientRect()
    // once the pointer would be on the row in its new place, so that rows of unlike sizes do not change places back and forth
    const side = b.top < a.bottom && a.top < b.bottom
    if (
      side
        ? b.left > a.left
          ? x < b.right - a.width
          : x > b.left + a.width
        : b.top > a.top
          ? y < b.bottom - a.height
          : y > b.top + a.height
    )
      return
    dragged = true
    shift(drag, to)
    drag.row.scrollIntoView({ block: 'nearest' })
  })
  on('pointerup', () => {
    if (inUse(drag)) {
      place(drag!)
      drag = undefined
    }
    letGo()
    // the click that ends a drag is no press; not every browser sends one
    setTimeout(() => (dragged = false))
  })
  on('pointercancel', letGo)
  on('keydown', (e, t) => {
    const { key, altKey, ctrlKey, metaKey, shiftKey } = e as KeyboardEvent
    if (key === 'Escape') {
      letGo()
      pick()
    }
    const h = grab(t)
    if (!h || !/^Arrow/.test(key) || altKey || ctrlKey || metaKey || shiftKey)
      return
    e.preventDefault()
    const rtl = getComputedStyle(h.row.parentElement!).direction === 'rtl'
    const back = key === 'ArrowUp' || key === (rtl ? 'ArrowRight' : 'ArrowLeft')
    shift(h, h.from + (back ? -1 : 1))
    place(h)
  })
  // without a drag: one press picks the row up, the next one says where it goes
  on('click', (_, t) => {
    const h = grab(t)
    if (!h || dragged) return
    if (inUse(picked)?.list === h.list && picked!.b !== h.b) {
      const now = grab(picked!.b)!
      shift(now, h.from)
      place(now)
      pick()
    } else pick(picked?.b === h.b ? undefined : h)
  })
  on('auxclick', (e, t) => link(e, t, (e as MouseEvent).button === 1))
  views.set(el, view)
  return view
}

const SVG_TAGS =
  'linearGradient radialGradient textPath feGaussianBlur feTurbulence feColorMatrix feComposite feBlend'
const SVG_ATTRS =
  'stdDeviation baseFrequency numOctaves startOffset filterUnits'
// the mount's checkPatch reads these lists; `@__PURE__` lets the bundle drop what mountSurface does not use
const words = (s: string): ReadonlySet<string> => new Set(s.split(' '))

/** The tags the compiler writes for a surface, lower case. */
export const TAGS: ReadonlySet<string> = /* @__PURE__ */ words(
  'a article aside blockquote br button caption circle code defs details div ellipse fieldset figcaption figure filter form g h1 h2 h3 h4 h5 h6 hr img input label legend li line main marker mask nav ol optgroup option p path polygon polyline pre rect section select slot span stop summary svg table tbody td text textarea th thead tr ul video ' +
    SVG_TAGS.toLowerCase(),
)
/** The attribute names the compiler writes, exactly. */
export const ATTRS: ReadonlySet<string> = /* @__PURE__ */ words(
  'alt aria-controls aria-current aria-describedby aria-description aria-disabled aria-hidden aria-invalid aria-label aria-labelledby aria-pressed aria-selected aria-sort checked class clip-rule colspan controls cx cy d data-a data-i data-i-c data-id data-key data-missing data-move data-off data-row data-tip dir disabled download fill fill-opacity fill-rule height href id in in2 label loop marker-end markerHeight markerWidth mask maskUnits max maxlength method min mode muted name offset opacity open operator orient placeholder playsinline points poster preserveAspectRatio r refX refY required result role rows rx ry scope seed selected src step stroke stroke-dasharray stroke-linecap stroke-linejoin stroke-miterlimit stroke-opacity stroke-width tabindex text-anchor transform type value values viewBox width x x1 x2 y y1 y2 ' +
    SVG_ATTRS.toLowerCase(),
)
/** `data-s-<state name>` (STATE_NAME is /^[a-z0-9-]{1,32}$/): author-chosen, so a pattern. */
export const STATE_ATTR = /^data-s-[a-z0-9-]+$/
/** The states themselves, not what the compiler writes under the same prefix. */
const isState = (n: string) =>
  STATE_ATTR.test(n) && !/^data-s-(on|pattern|open)$/.test(n)
/** What the compiler writes in lower case, and what the SVG parser names it. */
export const SVG_CASE: Readonly<Record<string, string>> =
  /* @__PURE__ */ Object.fromEntries(
    `${SVG_TAGS} ${SVG_ATTRS}`.split(' ').map(w => [w.toLowerCase(), w]),
  )
/** The attributes the compiler writes with one value only. */
const ONLY: Readonly<Record<string, string>> = {
  method: 'dialog',
  'aria-disabled': 'true',
  'data-off': '',
  checked: '',
  selected: '',
}
/** The name of a radio group, as the compiler writes it: never the name of something a form or the document has. */
const GROUP = /^(r-.+|_\d+)$/
/** The types of input the compiler writes: never a password, a file or a hidden one. */
const INPUT = /^(text|email|search|tel|number|date|time|range|checkbox|radio)$/
/** A bound or a step: a number, a day, a time, or `any`. */
const BOUND = /^(any|(-?|(\d\d:)+)\d*\.?\d+(e[+-]?\d+)?|\d{4}-\d\d-\d\d)$/i
/** The attributes that hold an address. */
export const ADDRESS = ['href', 'src', 'poster'] as const

/** A copy of core's `urlOk` (`packages/core/src/document/rules.ts`). */
export function urlOk(v: string): boolean {
  return (
    ![...v].some(ch => ch.charCodeAt(0) < 32 || ch === '\x7f') &&
    !v.includes('\\') &&
    /^(https?:|mailto:|#|\/(?!\/))/i.test(v)
  )
}

const plain = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' &&
  v !== null &&
  [Object.prototype, null].includes(Object.getPrototypeOf(v))
/** A RangeError from very deep nesting becomes the patch's own error. */
const deep = (e: unknown) =>
  e instanceof RangeError ? new Error('The patch is too deep.') : e
const bad = (why: string): never => {
  throw new Error(`The patch ${why}.`)
}

const no = (what: string, name: string) =>
  bad(`holds ${what} that is not allowed: ${name}`)

function checkElement(e: unknown): void {
  if (
    !plain(e) ||
    typeof e.tag !== 'string' ||
    !plain(e.attrs) ||
    !Array.isArray(e.content)
  )
    return bad('is malformed: an element')
  if (!TAGS.has(e.tag)) no('a tag', e.tag)
  for (const [name, v] of Object.entries(e.attrs)) {
    if (typeof v !== 'string') bad(`is malformed: ${name} is not text`)
    if (!ATTRS.has(name) && !STATE_ATTR.test(name)) no('an attribute', name)
    // the compiler writes `name` only on `details`, a radio and the slot of an island, every `id` with a dash (`w-...`); neither may clobber a DOM property
    if (
      name === 'name' &&
      e.tag !== 'details' &&
      !(e.tag === 'slot' && /^i-/.test(v as string)) &&
      !(e.tag === 'input' && e.attrs.type === 'radio')
    )
      no('an attribute', name)
    // the disabled marks never say that a control is off, which has the browser's own `disabled`
    if (
      (/^(aria-disabled|data-off)$/.test(name) &&
        /^(a|button|input|select|textarea)$/.test(e.tag)) ||
      (name === 'aria-disabled' &&
        !/^(group|toolbar|tablist)$/.test(e.attrs.role as string))
    )
      no('an attribute', name)
    if (
      (name === 'id' && !(v as string).includes('-')) ||
      (name === 'name' && e.tag === 'input' && !GROUP.test(v as string)) ||
      (name === 'type' && e.tag === 'input' && !INPUT.test(v as string)) ||
      (name === 'aria-pressed' && !/^(true|false)$/.test(v as string)) ||
      (name === 'dir' && !/^(ltr|rtl)$/.test(v as string)) ||
      (name === 'aria-sort' && !/^(a|de)scending$/.test(v as string)) ||
      (/^(min|max|step)$/.test(name) && !BOUND.test(v as string)) ||
      (own(ONLY, name) && v !== ONLY[name])
    )
      no('a value', name)
    if ((ADDRESS as readonly string[]).includes(name) && !urlOk(v as string))
      no('an address', name)
  }
  for (const c of e.content) {
    if (typeof c === 'string') continue
    if (plain(c) && !('tag' in c) && typeof c.id === 'string') continue
    checkElement(c)
  }
}

/** Every `url(...)` inside a font rule must carry an http(s) or root-relative address, with no escapes or unsafe schemes. */
const fontUrlsOk = (s: string) =>
  [
    ...s.matchAll(
      /url\s*\(\s*(?:"([^"\\]*)"|'([^'\\]*)'|([^)"'\s\\]+))\s*\)|url\s*\(/gi,
    ),
  ].every(m => {
    const u = m[1] ?? m[2] ?? m[3]
    return !!u && urlOk(u) && /^(https?:|\/)/i.test(u)
  })

/**
 * The compiler writes no rule for the host, and one with `!important` would win over the page's own and let the surface out of its box. The
 * parser reads it, as a name may be written with escapes. A `@scope` may have the host as its root, and the compiler writes none.
 */
const checkCss = (text: string) => {
  if (!/host|scope|\\/i.test(text)) return
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(text)
  const walk = (rules: Iterable<CSSRule>) => {
    for (const r of rules as Iterable<CSSStyleRule>) {
      const m = /:host|^@scope/i.exec(r.selectorText ?? r.cssText.slice(0, 6))
      if (m) no('a style rule', m[0])
      walk(r.cssRules ?? [])
    }
  }
  walk(sheet.cssRules)
}

/** `patch.fonts` is adopted on the outer host document, so only `@font-face` rules with safe `src` URLs are allowed. */
const badFont = () => no('a font rule', 'fonts')
const checkFonts = (text: string) => {
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(text)
  for (const r of sheet.cssRules)
    if (
      r.type !== 5 ||
      !fontUrlsOk((r as CSSFontFaceRule).style.getPropertyValue('src'))
    )
      badFont()
}

/** Throws an Error whose message starts "The patch " when `p` is not a patch or holds a tag, attribute name or address outside the lists. */
export function checkPatch(p: unknown): asserts p is Patch {
  const int = Number.isSafeInteger
  if (
    !plain(p) ||
    typeof p.surface !== 'string' ||
    !p.surface ||
    !int(p.from) ||
    !int(p.v) ||
    (p.from as number) < 0 ||
    (p.from as number) > (p.v as number) ||
    (p.revision !== undefined &&
      (!int(p.revision) || (p.revision as number) < 0)) ||
    (p.fonts !== undefined && typeof p.fonts !== 'string') ||
    // edits are of a text that is shown, so a full state has none
    !(
      p.css === undefined ||
      typeof p.css === 'string' ||
      (p.from !== 0 &&
        Array.isArray(p.css) &&
        p.css.every(
          e =>
            Array.isArray(e) &&
            e.length === 3 &&
            int(e[0]) &&
            int(e[1]) &&
            typeof e[2] === 'string',
        ))
    ) ||
    (p.actions !== undefined &&
      !(
        Array.isArray(p.actions) &&
        p.actions.every(
          a =>
            plain(a) &&
            [a.node, a.name, a.description].every(v => typeof v === 'string') &&
            (a.input === undefined || plain(a.input)),
        )
      )) ||
    !plain(p.nodes) ||
    (p.newer !== undefined && !plain(p.newer)) ||
    (p.reset !== undefined &&
      !(plain(p.reset) && Object.values(p.reset).every(int)))
  )
    bad('is malformed')
  const f = (p as Patch).fonts
  if (
    f &&
    (!/^\s*(?:@font-face\s*\{[^{}\\]*\}\s*)*$/i.test(f) || !fontUrlsOk(f))
  )
    badFont()
  try {
    const { nodes, newer } = p as Patch
    for (const e of Object.values({ ...nodes, ...newer })) checkElement(e)
  } catch (e) {
    throw deep(e)
  }
}

/** The CSS text that a patch's edits make of the one shown. */
export function editCss(shown: string, edits: CssEdit[]): string {
  let out = ''
  let end = 0
  for (const [at, remove, text] of edits) {
    if (at < end || remove < 0 || at + remove > shown.length)
      bad('has a style edit out of place')
    out += shown.slice(end, at) + text
    end = at + remove
  }
  return out + shown.slice(end)
}

/** The entries after `patch`, in tree order from '': a full state (`from` 0) replaces `held`; a partial one is laid over it. Ids are read with `Object.hasOwn`. Throws on a missing '' or a missing, repeated or circular reference. Ids nothing reaches are left out. */
export function mergeEntries(
  patch: Patch,
  held: ReadonlyMap<string, PatchElement>,
): Map<string, PatchElement> {
  const find = (id: string) =>
    own(patch.nodes, id)
      ? patch.nodes[id]
      : patch.from === 0
        ? undefined
        : held.get(id)
  const out = new Map<string, PatchElement>()
  const path = new Set<string>()
  const visit = (id: string) => {
    if (path.has(id)) bad(`is circular at "${id}"`)
    if (out.has(id)) bad(`lists "${id}" twice`)
    const e = find(id)
    if (!e) bad(id === '' ? 'has no root' : `is missing the entry "${id}"`)
    out.set(id, e!)
    path.add(id)
    const walk = (x: PatchElement) => {
      for (const c of x.content)
        if (typeof c === 'string') continue
        else if ('tag' in c) walk(c)
        else visit(c.id)
    }
    walk(e!)
    path.delete(id)
  }
  try {
    visit('')
  } catch (e) {
    throw deep(e)
  }
  return out
}

/** Design "The patch" table. */
export function verdict(
  patch: Patch,
  shown: { surface: string; v: number } | undefined,
): 'apply' | 'ignore' | 'missed' {
  const same = shown?.surface === patch.surface
  if (patch.from === 0) return !same || patch.v >= shown!.v ? 'apply' : 'ignore'
  if (!same || patch.from > shown!.v) return 'missed'
  return patch.from < shown!.v ? 'ignore' : 'apply'
}

/** `type` is the input's `type` attribute, `null` for a textarea. A number input or a range gives a number, an empty one undefined (left out); everything else the text. */
export function typedValue(
  type: string | null,
  value: string,
): string | number | undefined {
  if (!/^(number|range)$/i.test(type ?? '')) return value
  const x = Number(value)
  return !value.trim() || !Number.isFinite(x) ? undefined : x
}
