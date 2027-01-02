/* eslint-disable @typescript-eslint/no-explicit-any -- lightweight stand-in DOM for mountHost and frameHost */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { type SurfaceOp } from '@culmjs/core'
import { FRAME_SOURCE } from '../src/frameSource.ts'
import { mountSurface, typedValue } from '../src/mountHost.ts'
import type { Patch, PatchElement, SurfaceEvent } from '../src/types.ts'
import { home, make } from './kit.ts'

const HTML_NS = 'http://www.w3.org/1999/xhtml'
const SVG_NS = 'http://www.w3.org/2000/svg'

class FakeStyle {
  private map = new Map<string, { v: string; p: string }>()
  getPropertyValue(n: string) {
    return this.map.get(n)?.v ?? ''
  }
  getPropertyPriority(n: string) {
    return this.map.get(n)?.p ?? ''
  }
  setProperty(n: string, v: string, p = '') {
    if (v === '') this.map.delete(n)
    else this.map.set(n, { v, p })
  }
}

class FakeSheet {
  text = ''
  cssRules: {
    type: number
    style?: { getPropertyValue(k: string): string }
  }[] = []
  replaceSync(s: string) {
    this.text = s
    if (!s) this.cssRules = []
  }
}

class FakeNode extends EventTarget {
  nodeType: number
  parentNode: FakeNode | null = null
  childNodes: FakeNode[] = []
  constructor(nodeType: number) {
    super()
    this.nodeType = nodeType
  }
  get firstChild() {
    return this.childNodes[0] ?? null
  }
  get nextSibling(): FakeNode | null {
    if (!this.parentNode) return null
    const i = this.parentNode.childNodes.indexOf(this)
    return i >= 0 ? (this.parentNode.childNodes[i + 1] ?? null) : null
  }
  contains(other: FakeNode | null): boolean {
    let cur = other
    while (cur) {
      if (cur === this) return true
      cur = cur.parentNode
    }
    return false
  }
  remove() {
    if (!this.parentNode) return
    const list = this.parentNode.childNodes
    const i = list.indexOf(this)
    if (i >= 0) list.splice(i, 1)
    this.parentNode = null
  }
  insertBefore<T extends FakeNode>(node: T, ref: FakeNode | null): T {
    if (node.parentNode) node.remove()
    if (ref === null) this.childNodes.push(node)
    else {
      const i = this.childNodes.indexOf(ref)
      if (i < 0) throw new Error('Reference node not found')
      this.childNodes.splice(i, 0, node)
    }
    node.parentNode = this
    return node
  }
  appendChild<T extends FakeNode>(node: T): T {
    return this.insertBefore(node, null)
  }
  replaceChildren(...nodes: FakeNode[]) {
    for (const c of [...this.childNodes]) c.remove()
    for (const n of nodes) this.appendChild(n)
  }
}

class FakeText extends FakeNode {
  data: string
  constructor(data: string) {
    super(3)
    this.data = data
  }
}

class FakeElement extends FakeNode {
  namespaceURI: string
  localName: string
  attrs = new Map<string, string>()
  style = new FakeStyle()
  shadowRoot: FakeShadowRoot | null = null
  moves = 0
  constructor(ns: string, name: string) {
    super(1)
    this.namespaceURI = ns
    this.localName = name
  }
  override insertBefore<T extends FakeNode>(node: T, ref: FakeNode | null): T {
    if (node instanceof FakeElement) node.moves++
    return super.insertBefore(node, ref)
  }
  attachShadow() {
    if (this.shadowRoot) throw new Error('already attached')
    this.shadowRoot = new FakeShadowRoot()
    return this.shadowRoot
  }
  getAttribute(n: string) {
    return this.attrs.has(n) ? this.attrs.get(n)! : null
  }
  setAttribute(n: string, v: string) {
    this.attrs.set(n, String(v))
  }
  removeAttribute(n: string) {
    this.attrs.delete(n)
  }
  matches(sel: string): boolean {
    if (sel === 'a[href]')
      return this.localName === 'a' && this.attrs.has('href')
    if (sel === 'button[data-a]')
      return this.localName === 'button' && this.attrs.has('data-a')
    const attrEq = /^\[([\w-]+)(?:=("?)([^"\]]*)\2)?\]$/.exec(sel)
    if (attrEq) {
      const v = this.getAttribute(attrEq[1]!)
      if (v === null) return false
      return attrEq[3] === undefined ? true : v === attrEq[3]
    }
    return this.localName === sel
  }
  closest(sel: string): FakeElement | null {
    if (this.matches(sel)) return this
    let cur = this.parentNode
    while (cur instanceof FakeElement) {
      if (cur.matches(sel)) return cur
      cur = cur.parentNode
    }
    return null
  }
  querySelectorAll(sel: string): FakeElement[] {
    const out: FakeElement[] = []
    const walk = (n: FakeNode) => {
      for (const c of n.childNodes) {
        if (c instanceof FakeElement) {
          if (c.matches(sel)) out.push(c)
          walk(c)
        }
      }
    }
    walk(this)
    return out
  }
  querySelector(sel: string): FakeElement | null {
    return this.querySelectorAll(sel)[0] ?? null
  }
  getElementById(id: string): FakeElement | null {
    return this.querySelector(`[id="${id}"]`)
  }
}

class FakeShadowRoot extends FakeElement {
  adoptedStyleSheets: FakeSheet[] = []
  activeElement: FakeElement | null = null
  constructor() {
    super(HTML_NS, '#shadow-root')
  }
}

function withFakeDom<T>(fn: (env: { doc: any; host: FakeElement }) => T): T {
  const prev = {
    document: (globalThis as any).document,
    Element: (globalThis as any).Element,
    CSSStyleSheet: (globalThis as any).CSSStyleSheet,
    MutationObserver: (globalThis as any).MutationObserver,
    HTMLInputElement: (globalThis as any).HTMLInputElement,
    HTMLTextAreaElement: (globalThis as any).HTMLTextAreaElement,
    matchMedia: (globalThis as any).matchMedia,
    getComputedStyle: (globalThis as any).getComputedStyle,
  }
  const body = Object.assign(new FakeElement(HTML_NS, 'body'), {
    ownerDocument: undefined as unknown,
  })
  const documentElement = new FakeElement(HTML_NS, 'html')
  documentElement.appendChild(body)
  const doc = {
    baseURI: 'https://product.culm.invalid/page',
    body,
    documentElement,
    adoptedStyleSheets: [] as FakeSheet[],
    createElement: (tag: string) =>
      Object.assign(new FakeElement(HTML_NS, tag.toLowerCase()), {
        ownerDocument: doc as unknown,
      }),
    createElementNS: (ns: string, tag: string) => new FakeElement(ns, tag),
    createTextNode: (data: string) => new FakeText(data),
  }
  body.ownerDocument = doc
  const host = doc.createElement('div')
  body.appendChild(host)
  Object.assign(globalThis, {
    document: doc,
    Element: FakeElement,
    CSSStyleSheet: FakeSheet,
    MutationObserver: class {
      observe() {}
      disconnect() {}
    },
    HTMLInputElement: class extends FakeElement {},
    HTMLTextAreaElement: class extends FakeElement {},
    matchMedia: () => ({ matches: false }),
    getComputedStyle: () => ({ direction: 'ltr' }),
  })
  try {
    return fn({ doc, host })
  } finally {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete (globalThis as any)[k]
      else (globalThis as any)[k] = v
    }
  }
}

const el = (
  tag: string,
  attrs: Record<string, string> = {},
  content: PatchElement['content'] = [],
): PatchElement => ({ tag, attrs, content })

const snap = (
  v: number,
  nodes: Record<string, PatchElement>,
  from = 0,
): Patch => ({ surface: 's', from, v, revision: 0, nodes })

const treeOf = (n: FakeNode): unknown =>
  n instanceof FakeText
    ? n.data
    : n instanceof FakeElement
      ? [
          n.namespaceURI,
          n.localName,
          [...n.attrs.entries()].sort(([a], [b]) =>
            a < b ? -1 : a > b ? 1 : 0,
          ),
          n.childNodes.map(treeOf),
        ]
      : null

test('adding and removing a link on an image keeps the img mounted inside the inline anchor', () => {
  withFakeDom(({ host }) => {
    const events: SurfaceEvent[] = []
    const view = mountSurface(host as any, { onAction: e => events.push(e) })
    const s = make({
      links: { page: x => x, file: id => '/f/' + id },
    })
    assert.equal(view.patch(s.snapshot()), true)
    const added = s.apply([
      {
        op: 'add',
        tree: home,
        parent: 'homeroot',
        index: 0,
        node: {
          id: 'pic',
          kind: 'image',
          props: { assetId: 'hero', alt: 'Hero' },
        },
      } as SurfaceOp,
    ])
    assert.ok(added.ok, JSON.stringify(added))
    assert.equal(view.patch(added.patch), true)
    const root = host.shadowRoot!
    const imgBefore = root.querySelector('[data-id="pic"]')
    assert.ok(imgBefore, 'img initially mounted')
    assert.equal(imgBefore.localName, 'img')

    // Adding `link` wraps <img data-id="pic"> in an inline <a style="display:contents">
    const linked = s.apply([
      {
        op: 'setProps',
        tree: home,
        id: 'pic',
        props: { link: { url: 'https://example.com/hero' } },
      } as SurfaceOp,
    ])
    assert.ok(linked.ok, JSON.stringify(linked))
    assert.equal(view.patch(linked.patch), true)
    const imgLinked = root.querySelector('[data-id="pic"]')
    assert.ok(imgLinked, 'img must remain mounted after wrapping in inline <a>')
    assert.equal(imgLinked, imgBefore, 'same img element reused')
    assert.equal((imgLinked.parentNode as FakeElement).localName, 'a')
    assert.equal(
      (imgLinked.parentNode as FakeElement).getAttribute('href'),
      'https://example.com/hero',
    )

    // Removing `link` unwraps <img> back to homeroot
    const unlinked = s.apply([
      {
        op: 'setProps',
        tree: home,
        id: 'pic',
        props: { link: null },
      } as SurfaceOp,
    ])
    assert.ok(unlinked.ok, JSON.stringify(unlinked))
    assert.equal(view.patch(unlinked.patch), true)
    const imgAfter = root.querySelector('[data-id="pic"]')
    assert.ok(imgAfter, 'img remains mounted after unwrapping')
    assert.equal(imgAfter, imgBefore)
    assert.equal(
      (imgAfter.parentNode as FakeElement).getAttribute('data-id'),
      'homeroot',
    )
    view.destroy()
  })
})

test('moving a data-id element into or out of an inline wrapper beside siblings drops nothing', () => {
  withFakeDom(({ doc, host }) => {
    const view = mountSurface(host as any, { onAction: () => {} })
    const p1 = snap(1, {
      '': el('div', {}, [
        el('a', { href: 'https://a.test' }, [{ id: 'x' }]),
        { id: 'y' },
      ]),
      x: el('img', { 'data-id': 'x', src: '/f/x' }),
      y: el('img', { 'data-id': 'y', src: '/f/y' }),
    })
    assert.equal(view.patch(p1), true)
    const p2 = snap(
      2,
      {
        '': el('div', {}, [
          el('a', { href: 'https://a.test' }, [{ id: 'y' }]),
          { id: 'x' },
        ]),
      },
      1,
    )
    assert.equal(view.patch(p2), true)
    const root = host.shadowRoot!
    assert.ok(root.querySelector('[data-id="x"]'))
    assert.ok(root.querySelector('[data-id="y"]'))
    assert.equal(
      (root.querySelector('[data-id="y"]')!.parentNode as FakeElement)
        .localName,
      'a',
    )
    assert.equal(
      (root.querySelector('[data-id="x"]')!.parentNode as FakeElement)
        .localName,
      'div',
    )

    // Compare incrementally patched DOM against fresh mount of full state
    const freshHost = doc.createElement('div')
    const freshView = mountSurface(freshHost as any, { onAction: () => {} })
    assert.equal(
      freshView.patch(
        snap(2, {
          '': p2.nodes['']!,
          x: p1.nodes.x!,
          y: p1.nodes.y!,
        }),
      ),
      true,
    )
    assert.deepEqual(treeOf(root), treeOf(freshHost.shadowRoot!))
    view.destroy()
    freshView.destroy()
  })
})

test('an element moving into or out of an inline svg switches namespace', () => {
  withFakeDom(({ host }) => {
    const view = mountSurface(host as any, { onAction: () => {} })
    assert.equal(
      view.patch(
        snap(1, {
          '': el('div', {}, [{ id: 'lk' }]),
          lk: el('a', { 'data-id': 'lk', href: '/next' }, ['go']),
        }),
      ),
      true,
    )
    const root = host.shadowRoot!
    assert.equal(root.querySelector('[data-id="lk"]')!.namespaceURI, HTML_NS)

    // Move same id/tag into inline <svg> under same data-id parent ''
    assert.equal(
      view.patch(
        snap(
          2,
          {
            '': el('div', {}, [el('svg', {}, [{ id: 'lk' }])]),
          },
          1,
        ),
      ),
      true,
    )
    assert.equal(root.querySelector('[data-id="lk"]')!.namespaceURI, SVG_NS)

    // Move back out to HTML
    assert.equal(
      view.patch(snap(3, { '': el('div', {}, [{ id: 'lk' }]) }, 2)),
      true,
    )
    assert.equal(root.querySelector('[data-id="lk"]')!.namespaceURI, HTML_NS)
    view.destroy()
  })
})

test('a button loses aria-expanded when setStates removes its toggle', () => {
  withFakeDom(({ doc, host }) => {
    const s = make()
    const added = s.apply([
      {
        op: 'add',
        parent: 'homeroot',
        index: 0,
        node: {
          id: 'more',
          kind: 'button',
          props: { label: 'More' },
          state: [{ name: 'extra', values: 'on-off', initial: 'off' }],
          on: [{ on: 'click', do: { toggle: 'extra' } }],
        },
      },
    ])
    assert.ok(added.ok, JSON.stringify(added))
    const view = mountSurface(host as any, { onAction: () => {} })
    assert.equal(view.patch(s.snapshot()), true)
    const root = host.shadowRoot!
    const button = root.querySelector('button')!
    assert.equal(button.getAttribute('aria-expanded'), 'false')

    const removed = s.apply([{ op: 'setStates', id: 'more', on: null }])
    assert.ok(removed.ok, JSON.stringify(removed))
    assert.equal(view.patch(removed.patch), true)
    assert.equal(root.querySelector('button'), button)
    assert.equal(button.getAttribute('aria-expanded'), null)

    const freshHost = doc.createElement('div')
    const fresh = mountSurface(freshHost, { onAction: () => {} })
    assert.equal(fresh.patch(s.snapshot()), true)
    assert.deepEqual(treeOf(root), treeOf(freshHost.shadowRoot!))
    view.destroy()
    fresh.destroy()
  })
})

test('removing a runtime-toggled state attribute removes it from the DOM instead of leaking it', () => {
  withFakeDom(({ host }) => {
    const view = mountSurface(host as any, { onAction: () => {} })
    assert.equal(
      view.patch(
        snap(1, {
          '': el('div', {}, [{ id: 'bx' }]),
          bx: el('div', {
            'data-id': 'bx',
            'data-s-menu': 'off',
            'aria-selected': 'false',
            tabindex: '-1',
          }),
        }),
      ),
      true,
    )
    const bx = host.shadowRoot!.querySelector('[data-id="bx"]')!
    // Simulate runtime toggle
    bx.setAttribute('data-s-menu', 'on')
    bx.setAttribute('aria-selected', 'true')
    bx.setAttribute('tabindex', '0')
    // Patch that updates both keeps runtime values
    assert.equal(
      view.patch(
        snap(
          2,
          {
            bx: el('div', {
              'data-id': 'bx',
              'data-s-menu': 'other',
              'aria-selected': 'mixed',
              tabindex: '-1',
            }),
          },
          1,
        ),
      ),
      true,
    )
    assert.equal(bx.getAttribute('data-s-menu'), 'on')
    assert.equal(bx.getAttribute('aria-selected'), 'true')
    assert.equal(bx.getAttribute('tabindex'), '0')

    // Patch that removes both attributes completely must remove them from DOM
    assert.equal(
      view.patch(snap(3, { bx: el('div', { 'data-id': 'bx' }) }, 2)),
      true,
    )
    assert.equal(bx.getAttribute('data-s-menu'), null)
    assert.equal(bx.getAttribute('aria-selected'), null)
    assert.equal(bx.getAttribute('tabindex'), null)
    view.destroy()
  })
})

test('reordering siblings keeps the focused child unmoved across permutations', () => {
  withFakeDom(({ host }) => {
    const view = mountSurface(host as any, { onAction: () => {} })
    const base = {
      '': el('div', {}, [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }]),
      a: el('p', { 'data-id': 'a' }, ['A']),
      b: el('p', { 'data-id': 'b' }, ['B']),
      c: el('p', { 'data-id': 'c' }, ['C']),
      d: el('p', { 'data-id': 'd' }, ['D']),
    }
    assert.equal(view.patch(snap(1, base)), true)
    const root = host.shadowRoot!
    const bEl = root.querySelector('[data-id="b"]')!
    root.activeElement = bEl
    const orders = [
      ['b', 'c', 'a', 'd'],
      ['d', 'a', 'b', 'c'],
      ['c', 'd', 'a', 'b'],
      ['b', 'a', 'd', 'c'],
      ['a', 'd', 'c', 'b'],
    ]
    let v = 1
    for (const order of orders) {
      const movesBefore = bEl.moves
      assert.equal(
        view.patch(
          snap(
            v + 1,
            {
              '': el(
                'div',
                {},
                order.map(id => ({ id })),
              ),
            },
            v,
          ),
        ),
        true,
      )
      v++
      assert.equal(
        bEl.moves,
        movesBefore,
        `focused node moved on ${order.join()}`,
      )
      assert.deepEqual(
        root.firstChild!.childNodes.map(c =>
          (c as FakeElement).getAttribute('data-id'),
        ),
        order,
      )
    }
    view.destroy()
  })
})

test('typedValue handles case-insensitive number type and whitespace-only values', () => {
  assert.equal(typedValue('NUMBER', '42'), 42)
  assert.equal(typedValue('Number', '1.5'), 1.5)
  assert.equal(typedValue('number', ''), undefined)
  assert.equal(typedValue('number', '   '), undefined)
  assert.equal(typedValue('number', '\t\n'), undefined)
  assert.equal(typedValue('number', 'NaN'), undefined)
  assert.equal(typedValue('number', 'Infinity'), undefined)
  assert.equal(typedValue('text', '   '), '   ')
  assert.equal(typedValue('time', '09:05'), '09:05')
  assert.equal(typedValue('time', ''), '')
})

test('mountSurface accepts time inputs and time bounds and rejects invalid bounds', () => {
  withFakeDom(({ host }) => {
    const view = mountSurface(host as any, { onAction: () => {} })
    assert.equal(
      view.patch(
        snap(1, {
          '': el('div', {}, [{ id: 'a' }]),
          a: el('label', { 'data-id': 'a' }, [
            'Start',
            el('input', {
              type: 'time',
              'data-key': 'at',
              min: '09:05',
              max: '23:59:59.250',
              step: '900',
              value: '09:05',
            }),
          ]),
        }),
      ),
      true,
    )
    for (const bad of ['-09:05', 'javascript:1', '1;2'])
      assert.throws(
        () =>
          view.patch(
            snap(
              2,
              {
                a: el('label', { 'data-id': 'a' }, [
                  el('input', { type: 'time', min: bad }),
                ]),
              },
              1,
            ),
          ),
        /value that is not allowed: min/,
        bad,
      )
    view.destroy()
  })
})

test('FRAME_SOURCE handles MCP Apps handshake, resize dedup, source guard, isError, and clean teardown', () => {
  const js = FRAME_SOURCE.slice(
    FRAME_SOURCE.indexOf('>', FRAME_SOURCE.indexOf('<script')) + 1,
    -'</script>'.length,
  )
  withFakeDom(({ doc }) => {
    const sent: any[] = []
    const listeners: ((e: any) => void)[] = []
    const scrollW = 400
    let scrollH = 0
    Object.defineProperty(doc.documentElement, 'scrollWidth', {
      get: () => scrollW,
    })
    // the height is the body's: the root's never falls below the frame's
    Object.defineProperty(doc.body, 'scrollHeight', {
      get: () => scrollH,
    })
    let roCallback: (() => void) | undefined
    let roDisconnected = false
    class FakeResizeObserver {
      constructor(cb: () => void) {
        roCallback = cb
      }
      observe() {
        roCallback?.()
      }
      disconnect() {
        roDisconnected = true
        roCallback = undefined
      }
    }
    const fakeParent = {
      postMessage(msg: any) {
        sent.push(msg)
      },
    }
    const fakeWindow = { id: 'self' }
    const dispatch = (source: unknown, data: unknown) => {
      for (const fn of listeners) fn({ source, data })
    }

    // Run FRAME_SOURCE script in isolated function scope with fake iframe globals
    new Function('parent', 'window', 'addEventListener', 'ResizeObserver', js)(
      fakeParent,
      fakeWindow,
      (type: string, fn: (e: any) => void) => {
        if (type === 'message') listeners.push(fn)
      },
      FakeResizeObserver,
    )

    // 1. Handshake starts with ui/initialize
    assert.equal(sent.length, 1)
    assert.equal(sent[0].method, 'ui/initialize')
    const initId = sent[0].id

    // 2. Non-parent message is ignored
    dispatch({ other: true }, { jsonrpc: '2.0', id: 'p1', method: 'ping' })
    dispatch(fakeWindow, { jsonrpc: '2.0', id: 'p2', method: 'ping' })
    assert.equal(sent.length, 1)

    // 3. Complete handshake -> initialized, and size-changed once something has a height
    dispatch(fakeParent, { jsonrpc: '2.0', id: initId, result: {} })
    assert.equal(sent.length, 2, 'no height of 0 is sent')
    scrollH = 200
    roCallback!()
    assert.equal(sent[1].method, 'ui/notifications/initialized')
    assert.deepEqual(sent[2], {
      jsonrpc: '2.0',
      method: 'ui/notifications/size-changed',
      params: { width: 400, height: 200 },
    })

    // 4. ResizeObserver deduplicates unchanged dimensions, emits on change
    roCallback!()
    assert.equal(sent.length, 3, 'duplicate size-changed suppressed')
    scrollH = 350
    roCallback!()
    assert.equal(sent.length, 4)
    assert.deepEqual(sent[3].params, { width: 400, height: 350 })

    // 5. tool-result draws surface; isError result is ignored
    const s = make()
    const validSnap = s.snapshot()
    const rootDiv = doc.body.childNodes.at(-1) as FakeElement
    dispatch(fakeParent, {
      jsonrpc: '2.0',
      method: 'ui/notifications/tool-result',
      params: { isError: true, structuredContent: validSnap },
    })
    assert.equal(rootDiv.shadowRoot!.childNodes.length, 0, 'isError ignored')
    dispatch(fakeParent, {
      jsonrpc: '2.0',
      method: 'ui/notifications/tool-result',
      params: { structuredContent: validSnap },
    })
    // the surface, and the line that says its changes
    assert.equal(rootDiv.shadowRoot!.childNodes.length, 2)

    // 6. ping and unknown host method
    dispatch(fakeParent, { jsonrpc: '2.0', id: 'p3', method: 'ping' })
    assert.deepEqual(sent.at(-1), { jsonrpc: '2.0', id: 'p3', result: {} })
    dispatch(fakeParent, { jsonrpc: '2.0', id: 'u1', method: 'unknown/x' })
    assert.equal(sent.at(-1).error.code, -32601)

    // 7. ui/resource-teardown disconnects ResizeObserver, empties view, answers {}, and guards late messages
    const countBeforeTeardown = sent.length
    dispatch(fakeParent, {
      jsonrpc: '2.0',
      id: 'td1',
      method: 'ui/resource-teardown',
    })
    assert.equal(roDisconnected, true)
    assert.equal(rootDiv.shadowRoot!.childNodes.length, 0)
    assert.deepEqual(sent.slice(countBeforeTeardown), [
      { jsonrpc: '2.0', id: 'td1', result: {} },
    ])
    // Late tool-result after teardown must not throw
    dispatch(fakeParent, {
      jsonrpc: '2.0',
      method: 'ui/notifications/tool-result',
      params: { structuredContent: validSnap },
    })
    assert.equal(rootDiv.shadowRoot!.childNodes.length, 0)
  })
})

test('FRAME_SOURCE opened top-level (parent === window) ignores its own messages', () => {
  const js = FRAME_SOURCE.slice(
    FRAME_SOURCE.indexOf('>', FRAME_SOURCE.indexOf('<script')) + 1,
    -'</script>'.length,
  )
  withFakeDom(() => {
    const sent: any[] = []
    const listeners: ((e: any) => void)[] = []
    const selfWin: any = {
      postMessage(msg: any) {
        sent.push(msg)
        for (const fn of listeners) fn({ source: selfWin, data: msg })
      },
    }
    new Function('parent', 'window', 'addEventListener', 'ResizeObserver', js)(
      selfWin,
      selfWin,
      (type: string, fn: (e: any) => void) => {
        if (type === 'message') listeners.push(fn)
      },
      class {
        observe() {}
        disconnect() {}
      },
    )
    // Only the initial ui/initialize is posted; it does not loop back as a -32601 error
    assert.equal(sent.length, 1)
    assert.equal(sent[0].method, 'ui/initialize')
  })
})

test('compileSurface with image.link produces a valid patch accepted by checkPatch and mountSurface', () => {
  const s = make({ links: { page: x => x, file: id => '/f/' + id } })
  const r = s.apply([
    {
      op: 'add',
      tree: home,
      parent: 'homeroot',
      index: 0,
      node: {
        id: 'linked',
        kind: 'image',
        props: {
          assetId: 'a1',
          alt: 'Banner',
          link: { url: 'https://example.com/banner' },
        },
      },
    } as SurfaceOp,
  ])
  assert.ok(r.ok, JSON.stringify(r))
  withFakeDom(({ host }) => {
    const events: SurfaceEvent[] = []
    const view = mountSurface(host as any, { onAction: e => events.push(e) })
    assert.equal(view.patch(s.snapshot()), true)
    const img = host.shadowRoot!.querySelector('[data-id="linked"]')
    assert.ok(img)
    assert.equal(img.localName, 'img')
    assert.equal((img.parentNode as FakeElement).localName, 'a')
    // Clicking the linked image reports goTo with the resolved href
    const click = new Event('click', { bubbles: true, cancelable: true })
    Object.defineProperty(click, 'target', { value: img })
    host.shadowRoot!.dispatchEvent(click)
    assert.equal(click.defaultPrevented, true)
    assert.deepEqual(events, [
      {
        id: events[0]!.id,
        kind: 'goTo',
        href: 'https://example.com/banner',
        surface: s.id,
        v: 2,
        revision: 1,
      },
    ])
    view.destroy()
  })
  // Hostile file link on image.link is refused by surface.src
  const bad = s.apply([
    {
      op: 'setProps',
      tree: home,
      id: 'linked',
      props: { link: { file: '../escape' } },
    } as SurfaceOp,
  ])
  assert.equal(bad.ok, false)
  if (!bad.ok) assert.ok(bad.problems.some(p => p.rule === 'surface.src'))
})

test('a tracked container, a follow and a spotlight are refused on a surface: it runs no pointer script', () => {
  const s = make()
  const r = s.apply([
    {
      op: 'add',
      tree: home,
      parent: 'homeroot',
      index: 0,
      node: {
        id: 'stage',
        kind: 'column',
        props: { track: true },
        children: [
          { id: 'chip', kind: 'box', style: { base: { follow: { x: 40 } } } },
        ],
      },
    } as SurfaceOp,
  ])
  assert.equal(r.ok, false)
  if (!r.ok) assert.ok(r.problems.some(p => p.rule === 'surface.cursor'))
})

test('a list that draws its first rows only and tagged rows are refused on a surface: it runs no tools script', () => {
  const s = make()
  const r = s.apply([
    {
      op: 'add',
      tree: home,
      parent: 'homeroot',
      index: 0,
      node: {
        id: 'deck',
        kind: 'list',
        props: { chunk: 1, showFirst: true },
        children: [
          { id: 'c1', kind: 'box', props: { tag: 'ai' } },
          { id: 'c2', kind: 'box', props: { tag: 'web' } },
        ],
      },
    } as SurfaceOp,
  ])
  assert.equal(r.ok, false)
  if (!r.ok) assert.ok(r.problems.some(p => p.rule === 'surface.trigger'))
})

test('mountSurface verifies parsed fontSheet cssRules before adopting onto outer document and clears on hostile rules', () => {
  withFakeDom(({ doc, host }) => {
    const sheets: FakeSheet[] = []
    ;(globalThis as any).CSSStyleSheet = class extends FakeSheet {
      constructor() {
        super()
        sheets.push(this)
      }
      override replaceSync(s: string) {
        super.replaceSync(s)
        // Simulate a CSSOM parse yielding a non-@font-face rule or unsafe src URL
        if (s.includes('sneaky-style')) this.cssRules = [{ type: 1 }]
        else if (s.includes('sneaky-src'))
          this.cssRules = [
            {
              type: 5,
              style: { getPropertyValue: () => 'url("javascript:alert(1)")' },
            },
          ]
        else if (s)
          this.cssRules = [
            {
              type: 5,
              style: {
                getPropertyValue: () => 'url("/fonts/a.woff2") format("woff2")',
              },
            },
          ]
      }
    }
    const view = mountSurface(host as any, { onAction: () => {} })
    const fontSheet = sheets[1]!
    const goodFonts = '@font-face{font-family:a;src:url(/fonts/a.woff2)}'

    // Initial hostile CSSOM rule (before any valid font was mounted) throws, clears fontSheet, and is never adopted
    assert.throws(
      () =>
        view.patch({
          ...snap(1, { '': el('div') }),
          fonts: '@font-face{font-family:sneaky-style;src:url(/fonts/a.woff2)}',
        }),
      /font rule that is not allowed: fonts/,
    )
    assert.equal(fontSheet.text, '')
    assert.deepEqual(doc.adoptedStyleSheets, [])

    // Valid @font-face adopts fontSheet onto doc.adoptedStyleSheets
    assert.equal(
      view.patch({
        ...snap(1, { '': el('div') }),
        fonts: goodFonts,
      }),
      true,
    )
    assert.equal(fontSheet.text, goodFonts)
    assert.deepEqual(doc.adoptedStyleSheets, [fontSheet])

    // A later non-CSSFontFaceRule (type !== 5) throws and preserves the previously valid fontSheet
    assert.throws(
      () =>
        view.patch({
          ...snap(2, { '': el('div') }, 1),
          fonts: '@font-face{font-family:sneaky-style;src:url(/fonts/a.woff2)}',
        }),
      /font rule that is not allowed: fonts/,
    )
    assert.equal(fontSheet.text, goodFonts)
    assert.deepEqual(doc.adoptedStyleSheets, [fontSheet])

    // A later CSSFontFaceRule with an unsafe src URL throws and preserves the previously valid fontSheet
    assert.throws(
      () =>
        view.patch({
          ...snap(3, { '': el('div') }, 1),
          fonts: '@font-face{font-family:sneaky-src;src:url(/fonts/a.woff2)}',
        }),
      /font rule that is not allowed: fonts/,
    )
    assert.equal(fontSheet.text, goodFonts)
    assert.deepEqual(doc.adoptedStyleSheets, [fontSheet])

    // Hostile non-@font-face CSS in checkPatch throws and preserves the previously valid fontSheet
    assert.throws(
      () =>
        view.patch({
          ...snap(4, { '': el('div') }, 1),
          fonts: 'body{display:none}',
        }),
      /font rule that is not allowed: fonts/,
    )
    assert.equal(fontSheet.text, goodFonts)
    assert.deepEqual(doc.adoptedStyleSheets, [fontSheet])
    view.destroy()
  })
})

test('removing the runtime-selected tab in a patch restores a tabindex="0" stop on the remaining visible tab', () => {
  withFakeDom(({ host }) => {
    const view = mountSurface(host as any, { onAction: () => {} })
    const tab = (id: string, val: string, selected: boolean) =>
      el('button', {
        'data-id': id,
        role: 'tab',
        'aria-selected': String(selected),
        tabindex: selected ? '0' : '-1',
        'data-s-on': `click:set:tab:${val}`,
      })
    assert.equal(
      view.patch(
        snap(1, {
          '': el('div', { 'data-s-tab': 'a' }, [{ id: 'tl' }]),
          tl: el('div', { 'data-id': 'tl', role: 'tablist' }, [
            { id: 't1' },
            { id: 't2' },
          ]),
          t1: tab('t1', 'a', true),
          t2: tab('t2', 'b', false),
        }),
      ),
      true,
    )
    const root = host.shadowRoot!
    const t1 = root.querySelector('[data-id="t1"]')!
    const t2 = root.querySelector('[data-id="t2"]')!
    // User selects Tab B at runtime -> Tab A becomes tabindex="-1", Tab B becomes tabindex="0"
    t1.setAttribute('aria-selected', 'false')
    t1.setAttribute('tabindex', '-1')
    t2.setAttribute('aria-selected', 'true')
    t2.setAttribute('tabindex', '0')

    // Patch removes Tab B and adds Tab C (with tabindex="-1"), keeping Tab A (which retains runtime tabindex="-1")
    assert.equal(
      view.patch(
        snap(
          2,
          {
            tl: el('div', { 'data-id': 'tl', role: 'tablist' }, [
              { id: 't1' },
              { id: 't3' },
            ]),
            t3: tab('t3', 'c', false),
          },
          1,
        ),
      ),
      true,
    )
    const afterT1 = root.querySelector('[data-id="t1"]')!
    const afterT3 = root.querySelector('[data-id="t3"]')!
    assert.equal(afterT1, t1)
    assert.equal(afterT1.getAttribute('tabindex'), '0')
    assert.equal(afterT3.getAttribute('tabindex'), '-1')
    view.destroy()
  })
})
