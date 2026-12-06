import assert from 'node:assert/strict'
import { test } from 'node:test'
import { hostIslands } from '../../src/scripts/islandsHost.ts'
import { FRAME_SCRIPT, ISLANDS_SCRIPT } from '../../src/scripts/scriptsMin.ts'
import { BUDGETS, byteLength } from '../../src/compile/budgets.ts'

type Fn = (e: unknown) => void

class El {
  attrs = new Map<string, string>()
  kids: (El | string)[] = []
  parent?: El
  ls = new Map<string, Fn[]>()
  contentWindow: {
    postMessage: (msg: unknown, target: string) => void
  } | null = null
  height = 120
  rect = { width: 300, height: 120, left: 0, top: 0 }
  constructor(
    public tag: string,
    a: Record<string, string> = {},
    kids: (El | string)[] = [],
  ) {
    for (const k in a) this.attrs.set(k, a[k]!)
    kids.forEach(k => this.append(k))
  }
  get dataset(): Record<string, string | undefined> {
    const out: Record<string, string> = {}
    for (const [k, v] of this.attrs)
      if (k.startsWith('data-')) out[k.slice(5)] = v
    return out
  }
  get childNodes() {
    return this.kids
  }
  get isConnected(): boolean {
    // eslint-disable-next-line @typescript-eslint/no-this-alias -- DOM stub walks its own parent chain
    let e: El = this
    while (e.parent) e = e.parent
    return e.tag === 'html'
  }
  get textContent(): string {
    return this.kids
      .map(k => (typeof k === 'string' ? k : k.textContent))
      .join('')
  }
  set textContent(v: string) {
    this.kids = v ? [v] : []
  }
  append(...items: (El | string)[]) {
    for (const k of items) {
      if (typeof k !== 'string') k.parent = this
      this.kids.push(k)
    }
  }
  remove() {
    if (this.parent) {
      const i = this.parent.kids.indexOf(this)
      if (i >= 0) this.parent.kids.splice(i, 1)
    }
    this.parent = undefined
  }
  getAttribute(k: string) {
    return this.attrs.get(k) ?? null
  }
  getBoundingClientRect() {
    return this.rect
  }
  addEventListener(t: string, f: Fn) {
    this.ls.set(t, [...(this.ls.get(t) ?? []), f])
  }
  matches(sel: string): boolean {
    if (sel === 'iframe[data-f]')
      return this.tag === 'iframe' && this.attrs.has('data-f')
    if (sel === '[data-i]') return this.attrs.has('data-i')
    if (sel === '#culm-live') return this.attrs.get('id') === 'culm-live'
    throw new Error('stand-in selector: ' + sel)
  }
  querySelectorAll(sel: string): El[] {
    return this.kids.flatMap(k =>
      typeof k === 'string'
        ? []
        : [...(k.matches(sel) ? [k] : []), ...k.querySelectorAll(sel)],
    )
  }
}

function rig(o: {
  nodes: El[]
  liveJson?: unknown
  culm?: {
    get?: (n: string) => unknown
    set?: (n: string, v: unknown) => void
    load?: (n: string, send?: unknown) => Promise<unknown>
  }
}) {
  const live =
    o.liveJson !== undefined
      ? [new El('script', { id: 'culm-live' }, [JSON.stringify(o.liveJson)])]
      : []
  const body = new El('body', {}, [...live, ...o.nodes])
  const html = new El('html', {}, [body])
  const wl = new Map<string, Fn[]>()
  let ioCb: ((es: { target: El; isIntersecting: boolean }[]) => void) | null =
    null
  const observedIo = new Set<El>()
  let moCb: (() => void) | null = null
  const doc = {
    body,
    getElementById: (id: string) =>
      html
        .querySelectorAll('#culm-live')
        .find(e => e.getAttribute('id') === id) ?? null,
    querySelectorAll: (sel: string) => html.querySelectorAll(sel),
  }
  const win = {
    IntersectionObserver: class {
      constructor(cb: typeof ioCb) {
        ioCb = cb
      }
      observe(e: El) {
        observedIo.add(e)
      }
      unobserve(e: El) {
        observedIo.delete(e)
      }
    },
    ResizeObserver: class {
      observe() {}
      unobserve() {}
    },
    MutationObserver: class {
      constructor(cb: () => void) {
        moCb = cb
      }
      observe() {}
    },
    setTimeout: (f: () => void) => (f(), 0),
    addEventListener: (t: string, f: Fn) =>
      wl.set(t, [...(wl.get(t) ?? []), f]),
    __culm: o.culm,
  }
  hostIslands(doc as never, win as never)
  return {
    intersect: (target: El, isIntersecting = true) =>
      ioCb?.([{ target, isIntersecting }]),
    mutate: () => moCb?.(),
    message: (source: unknown, data: unknown) =>
      (wl.get('message') ?? []).forEach(f => f({ source, data })),
  }
}

const flush = async () => {
  for (let i = 0; i < 6; i++) await new Promise(r => setImmediate(r))
}

test('framed message with null e.source never matches a detached iframe whose contentWindow is null', async () => {
  const detached = new El('iframe', {
    'data-f': 'counter',
    'data-f-x': '900',
  })
  detached.contentWindow = null
  const r = rig({ nodes: [detached] })
  r.message(null, { culm: 1, t: 'height', h: 500 })
  await flush()
  // Height must remain untouched because e.source is null
  assert.equal(detached.height, 120)
})

test('framed island grant table and throttle reject ungranted sources, prototype keys, and rapid retries', async () => {
  const posted: unknown[] = []
  const frameWin = { postMessage: (msg: unknown) => posted.push(msg) }
  const frame = new El('iframe', {
    'data-f': 'counter',
    'data-f-x': '400',
    'data-f-c': JSON.stringify({ s: { start: 1 }, l: {} }),
  })
  frame.contentWindow = frameWin
  const loaded: string[] = []
  const r = rig({
    nodes: [frame],
    liveJson: { g: { counter: ['items'] } },
    culm: {
      load: async n => {
        loaded.push(n)
        return [{ id: 1 }]
      },
    },
  })
  // Handshake: hello + intersection wakes frame with init; height capped at data-f-x (400)
  r.message(frameWin, { culm: 1, t: 'height', h: 999 })
  assert.equal(frame.height, 400)
  r.intersect(frame, true)
  assert.equal((posted[0] as { t: string }).t, 'init')

  // Granted source succeeds once
  r.message(frameWin, { culm: 1, t: 'get', id: 1, source: 'items' })
  await flush()
  assert.deepEqual(loaded, ['items'])
  assert.deepEqual(posted.at(-1), {
    culm: 1,
    t: 'rows',
    id: 1,
    rows: [{ id: 1 }],
  })

  // Immediate retry within 1s is throttled (err)
  r.message(frameWin, { culm: 1, t: 'get', id: 2, source: 'items' })
  await flush()
  assert.deepEqual(loaded, ['items'])
  assert.deepEqual(posted.at(-1), { culm: 1, t: 'err', id: 2 })

  // Ungranted source and prototype keys are refused
  for (const [idx, src] of [
    'other',
    'toString',
    'constructor',
    '__proto__',
  ].entries()) {
    r.message(frameWin, { culm: 1, t: 'get', id: 10 + idx, source: src })
    await flush()
    assert.deepEqual(posted.at(-1), { culm: 1, t: 'err', id: 10 + idx })
  }
  assert.deepEqual(loaded, ['items'])

  // A frame named after a prototype property ("toString") gets no inherited grants
  const protoPosted: unknown[] = []
  const protoWin = { postMessage: (msg: unknown) => protoPosted.push(msg) }
  const protoFrame = new El('iframe', {
    'data-f': 'toString',
    'data-f-x': '400',
  })
  protoFrame.contentWindow = protoWin
  const r2 = rig({
    nodes: [protoFrame],
    liveJson: { g: {} },
    culm: { load: async () => [] },
  })
  r2.message(protoWin, { culm: 1, t: 'height', h: 120 })
  r2.intersect(protoFrame, true)
  r2.message(protoWin, { culm: 1, t: 'get', id: 1, source: 'items' })
  await flush()
  assert.deepEqual(protoPosted.at(-1), { culm: 1, t: 'err', id: 1 })
})

test('ISLANDS_SCRIPT and FRAME_SCRIPT stay within budget and use plain ES2017 without markup injection', () => {
  assert.ok(byteLength(ISLANDS_SCRIPT) > 0)
  assert.ok(byteLength(ISLANDS_SCRIPT) <= BUDGETS.islandsScript)
  assert.ok(byteLength(FRAME_SCRIPT) > 0)
  for (const s of [ISLANDS_SCRIPT, FRAME_SCRIPT])
    assert.doesNotMatch(s, /\?\.|\?\?|\|\|=|innerHTML|eval\(/)
})
