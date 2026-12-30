import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PROBE_SCRIPT } from '../../src/measure/probeMin.ts'
import { measureNodes, pixelsUnder } from '../../src/measure/probe.ts'

type Rect = { left: number; top: number; right: number; bottom: number }
const rect = (l: number, t: number, w: number, h: number): Rect => ({
  left: l,
  top: t,
  right: l + w,
  bottom: t + h,
})
const TEXT = 99 // not the browser's 3: the probe must read the window's Node

type Style = Record<string, string>
class El {
  tagName: string
  parentElement: El | null = null
  children: El[] = []
  childNodes: unknown[] = []
  visible = true
  style: Style = {}
  classes: string[] = []
  constructor(
    tag: string,
    public attrs: Record<string, string>,
    public r: Rect,
    parent?: El,
    public text = '',
  ) {
    this.tagName = tag.toUpperCase()
    if (parent) {
      this.parentElement = parent
      parent.children.push(this)
    }
    if (text) this.childNodes = [{ nodeType: TEXT, nodeValue: text }]
  }
  get textContent(): string {
    return this.text + this.children.map(c => c.textContent).join('')
  }
  getAttribute(k: string) {
    return this.attrs[k] ?? null
  }
  getBoundingClientRect() {
    return {
      ...this.r,
      width: this.r.right - this.r.left,
      height: this.r.bottom - this.r.top,
    }
  }
  getClientRects() {
    return this.visible ? [this.r] : []
  }
  checkVisibility() {
    return this.visible
  }
  matches(sel: string) {
    return sel.split(',').includes(this.tagName.toLowerCase())
  }
  querySelector(sel: string) {
    return this.all().find(e => e.matches(sel)) ?? null
  }
  querySelectorAll(sel: string) {
    return this.all().filter(e => (sel === '*' ? true : e.matches(sel)))
  }
  all(): El[] {
    return this.children.flatMap(c => [c, ...c.all()])
  }
  get classList() {
    return { contains: (c: string) => this.classes.includes(c) }
  }
  nodeType = 1
  /** Only the selectors the probe passes: `[data-id]`, a class and `[aria-hidden="true"]`. */
  closest(sel: string): El | null {
    const hit = (at: El): boolean =>
      sel
        .split(',')
        .some(s =>
          s === '[data-id]'
            ? 'data-id' in at.attrs
            : s.startsWith('.')
              ? at.classes.includes(s.slice(1))
              : at.attrs['aria-hidden'] === 'true',
        )
    return hit(this) ? this : (this.parentElement?.closest(sel) ?? null)
  }
}

/** A tree walker over elements and text in document order, for a test whose element lists its inline children in `childNodes`. */
const walker = (root: El) => {
  const order: unknown[] = []
  const visit = (n: El) => {
    for (const c of n.childNodes) {
      order.push(c)
      if (c instanceof El) visit(c)
    }
  }
  visit(root)
  let i = 0
  return { nextNode: () => order[i++] ?? null }
}

/** A document of `[data-id]` elements; every character of a text is 10 wide, 20 tall, and wraps after `perLine` characters. */
function page(
  build: (root: El) => void,
  perLine = 100,
  scrollY = 0,
  spaceWidth = 0,
  markWidth = 10,
) {
  const root = new El('html', {}, rect(0, 0, 1000, 5000))
  build(root)
  const all = root.all()
  const doc = {
    documentElement: { scrollWidth: 1000 },
    querySelectorAll: (sel: string) =>
      sel === '[data-id]' ? all.filter(e => e.attrs['data-id']) : all,
    createRange() {
      let node: { nodeValue: string } | null = null
      let i = 0
      return {
        setStart(n: { nodeValue: string }, o: number) {
          node = n
          i = o
        },
        setEnd() {},
        getClientRects() {
          const s = node!.nodeValue
          if (s[i] === ' ' && (!spaceWidth || (i + 1) % perLine === 0))
            return [{ width: 0, top: 0, height: 20 }]
          if (/\p{M}/u.test(s[i]))
            return [{ width: markWidth, top: 0, height: 20, left: 0, right: 0 }]
          const owner = all.find(e => e.childNodes.includes(node))!
          return [
            {
              width: 10,
              height: 20,
              top: owner.r.top + Math.floor(i / perLine) * 20,
              left: owner.r.left + (i % perLine) * 10,
              right: owner.r.left + (i % perLine) * 10 + 10,
            },
          ]
        },
      }
    },
  }
  const win = {
    scrollX: 0,
    scrollY,
    Node: { TEXT_NODE: TEXT },
    getComputedStyle: (e: El) => ({
      backgroundColor: 'rgba(0, 0, 0, 0)',
      backgroundImage: 'none',
      overflowX: 'visible',
      overflowY: 'visible',
      position: 'static',
      fontSize: '16px',
      fontWeight: '400',
      getPropertyValue: (k: string) =>
        k.endsWith('-style') ? 'none' : k.endsWith('-width') ? '0px' : '',
      ...e.style,
    }),
  }
  return { doc: doc as unknown as Document, win: win as unknown as Window, all }
}

test('measureNodes reads box, tag, background, clip and position from the window', () => {
  const { doc, win } = page(
    root => {
      const a = new El(
        'section',
        { 'data-id': 'a' },
        rect(10, 20, 300, 100),
        root,
      )
      a.style = {
        backgroundColor: 'rgb(255, 0, 16)',
        overflowX: 'hidden',
        position: 'sticky',
      }
    },
    100,
    40,
  )
  const raw = measureNodes(doc, win, 1000)
  assert.equal(raw.width, 1000)
  assert.equal(raw.docWidth, 1000)
  assert.deepEqual(raw.nodes, [
    {
      id: 'a',
      tag: 'section',
      box: { x: 10, y: 60, w: 300, h: 100 },
      visible: true,
      bg: '#ff0010',
      clip: true,
      fixedOrSticky: true,
    },
  ])
  assert.deepEqual(raw.wide, [])
})

test('an element the page does not render has a null box and paints nothing', () => {
  const { doc, win } = page(root => {
    const a = new El('div', { 'data-id': 'a' }, rect(0, 0, 50, 50), root, 'hi')
    a.visible = false
  })
  const [n] = measureNodes(doc, win, 1000).nodes
  assert.equal(n.box, null)
  assert.equal(n.visible, false)
  assert.equal(n.text, undefined)
})

test('direct text gives the rendered lines and the longest one, read through the window Node', () => {
  const { doc, win } = page(root => {
    new El('p', { 'data-id': 'p' }, rect(0, 100, 200, 60), root, 'abcde fgh')
  }, 5)
  const [n] = measureNodes(doc, win, 1000).nodes
  assert.equal(n.visible, true)
  assert.deepEqual(n.text, {
    lines: 2,
    longest: 5,
    last: 3,
    broken: false,
    x0: 0,
    x1: 50,
    rects: [
      [0, 100, 50, 20],
      [10, 120, 30, 20],
    ],
    size: 16,
    weight: 400,
    said: 'abcde fgh',
  })
})

test('a word whose letters sit on two lines is broken; a space between words is not', () => {
  const { doc, win } = page(root => {
    new El('p', { 'data-id': 'p' }, rect(0, 100, 200, 60), root, 'abcdefgh')
  }, 5)
  assert.equal(measureNodes(doc, win, 1000).nodes[0].text?.broken, true)
})

test('direct text "Bikes fixed while you" over "wait" gives lines 2, longest 21, last 4', () => {
  const { doc, win } = page(
    root => {
      new El(
        'h1',
        { 'data-id': 'h' },
        rect(0, 0, 300, 40),
        root,
        'Bikes fixed while you wait',
      )
    },
    22,
    0,
    10,
  )
  const [n] = measureNodes(doc, win, 1000).nodes
  assert.deepEqual(n.text, {
    lines: 2,
    longest: 21,
    last: 4,
    broken: false,
    x0: 0,
    x1: 210,
    rects: [
      [0, 0, 210, 20],
      [0, 20, 40, 20],
    ],
    size: 16,
    weight: 400,
    said: 'Bikes fixed while you wait',
  })
})

test('a mark counts with its letter whether or not the font gives it a box', () => {
  const at = (markWidth: number) => {
    const { doc, win } = page(
      root => {
        new El('h1', { 'data-id': 'h' }, rect(0, 0, 300, 40), root, 'بَرّ و بَ')
      },
      100,
      0,
      10,
      markWidth,
    )
    return measureNodes(doc, win, 1000).nodes[0].text?.last
  }
  // ب fatha ر shadda, a space, و, a space, ب fatha: 9 code points
  assert.equal(at(10), 9)
  assert.equal(at(0), 9)
})

test('merged rows keep the first row last', () => {
  const { doc, win } = page(root => {
    new El('a', { 'data-id': 'l~1' }, rect(0, 0, 100, 20), root, 'abcdefgh')
    new El('a', { 'data-id': 'l~2' }, rect(0, 30, 90, 20), root, 'abcdefghij')
  }, 5)
  const [n] = measureNodes(doc, win, 1000).nodes
  assert.equal(n.text?.last, 3)
})

test('a link or a button reports its tap size', () => {
  const { doc, win } = page(root => {
    new El('a', { 'data-id': 'l' }, rect(0, 0, 30, 20), root, 'go')
    new El('button', { 'data-id': 'b' }, rect(0, 30, 50, 40), root, 'ok')
    new El('div', { 'data-id': 'd' }, rect(0, 80, 50, 40), root, 'no')
  })
  const taps = measureNodes(doc, win, 1000).nodes.map(n => n.tap)
  assert.deepEqual(taps, [{ w: 30, h: 20 }, { w: 50, h: 40 }, undefined])
})

test('repeated rows roll up to their list id as the union of their boxes', () => {
  const { doc, win } = page(root => {
    new El('li', { 'data-id': 'list~1' }, rect(0, 0, 100, 50), root, 'one')
    new El('li', { 'data-id': 'list~2' }, rect(0, 60, 80, 50), root, 'two')
  })
  const raw = measureNodes(doc, win, 1000)
  assert.equal(raw.nodes.length, 1)
  assert.equal(raw.nodes[0].id, 'list')
  assert.equal(raw.nodes[0].merged, true)
  assert.deepEqual(raw.nodes[0].box, { x: 0, y: 0, w: 100, h: 110 })
})

test('merged rows keep the first background, the longer text and the first tap, and any clip', () => {
  const { doc, win } = page(root => {
    const a = new El('a', { 'data-id': 'l~1' }, rect(0, 0, 100, 20), root, 'ab')
    a.style = { backgroundColor: 'rgb(0, 0, 0)' }
    const b = new El(
      'a',
      { 'data-id': 'l~2' },
      rect(0, 30, 90, 20),
      root,
      'abcd',
    )
    b.style = { backgroundColor: 'rgb(255, 255, 255)', overflowY: 'clip' }
  })
  const [n] = measureNodes(doc, win, 1000).nodes
  assert.equal(n.bg, '#000000')
  assert.equal(n.clip, true)
  assert.deepEqual(n.tap, { w: 100, h: 20 })
  assert.equal(n.text?.longest, 4)
})

test('background formats: color(srgb), transparent alpha and unread formats', () => {
  const { doc, win } = page(root => {
    const bgs = [
      'color(srgb 1 0.5 0)',
      'rgba(10, 20, 30, 0)',
      'oklch(0.5 0.1 200)',
    ]
    bgs.forEach((c, i) => {
      const e = new El(
        'div',
        { 'data-id': 'n' + i },
        rect(0, i * 30, 50, 20),
        root,
      )
      e.style = { backgroundColor: c }
    })
  })
  assert.deepEqual(
    measureNodes(doc, win, 1000).nodes.map(n => n.bg),
    ['#ff8000', null, 'unreadable'],
  )
})

test('wide lists what reaches past the window, unless fixed or cut by a clipping ancestor', () => {
  const { doc, win } = page(root => {
    new El('div', { 'data-id': 'out' }, rect(100, 0, 1000, 20), root) // right = 1100
    new El('div', { 'data-id': 'ok' }, rect(0, 30, 1000, 20), root)
    const f = new El('div', { 'data-id': 'fixed' }, rect(0, 60, 1500, 20), root)
    f.style = { position: 'fixed' }
    const box = new El('div', { 'data-id': 'box' }, rect(0, 90, 500, 20), root)
    box.style = { overflowX: 'hidden' }
    new El('div', { 'data-id': 'inner' }, rect(0, 90, 900, 20), box)
  })
  assert.deepEqual(measureNodes(doc, win, 1000).wide, [{ id: 'out', by: 100 }])
})

const overflowCases: [string, Record<string, string>, boolean, boolean][] = [
  ['overflowX auto', { overflowX: 'auto' }, true, false],
  ['overflowY scroll', { overflowY: 'scroll' }, true, false],
  ['overflowY hidden', { overflowY: 'hidden' }, false, true],
]
const dashCases: [string, string, number, boolean, number?][] = [
  ['letters after an em dash on the next line', 'building—replacing', 9, false],
  ['an em dash that starts a line', 'building—ring', 8, false],
  ['letters after an en dash on the next line', '3,000–5,500', 6, false],
  ['a word split mid-word', 'buildingreplacing', 8, true],
  ['a Thai compound wrapped between two letters', 'การตลาด', 3, false],
  ['a Lao compound wrapped between two letters', 'ຕາຕາຕາ', 3, false],
  ['a Khmer compound wrapped between two letters', 'កកកក', 2, false],
  ['a Myanmar compound wrapped between two letters', 'ကကကက', 2, false],
  ['a Latin word split beside Thai text', 'การbuildingreplacing', 12, true],
  // a space that keeps a box (after an inline span) and wraps onto the next line
  [
    'the space after an inline span wrapped to the next line',
    'word x next',
    6,
    false,
    10,
  ],
]

for (const shipped of [false, true]) {
  const run = (doc: Document, win: Window) =>
    shipped
      ? new Function(`return (${PROBE_SCRIPT})`)()(doc, win, 1000)
      : measureNodes(doc, win, 1000)
  const who = shipped ? 'PROBE_SCRIPT' : 'measureNodes'
  for (const [name, style, scroll, clip] of overflowCases)
    test(`${who}: ${name} gives scroll ${scroll} and clip ${clip}`, () => {
      const { doc, win } = page(root => {
        new El('div', { 'data-id': 'b' }, rect(0, 0, 100, 20), root).style =
          style
      })
      const [n] = run(doc, win).nodes
      assert.equal(n.clip, clip)
      assert.equal(n.scroll, scroll ? true : undefined)
      assert.equal('scroll' in n, scroll)
    })
  for (const [name, text, perLine, broken, spaceWidth] of dashCases)
    test(`${who}: ${name} gives broken ${broken}`, () => {
      const { doc, win } = page(
        root => {
          new El('p', { 'data-id': 'p' }, rect(0, 100, 200, 60), root, text)
        },
        perLine,
        0,
        spaceWidth,
      )
      assert.equal(run(doc, win).nodes[0].text?.broken, broken)
    })

  test(`${who}: a wrap at the white space between two inline spans is a gap, not a broken word`, () => {
    const { doc, win } = page(root => {
      const p = new El('p', { 'data-id': 'p' }, rect(0, 100, 200, 40), root)
      const a = new El('span', {}, rect(0, 100, 30, 20), p, 'foo')
      const b = new El('span', {}, rect(0, 120, 30, 20), p, 'bar')
      const text = (n: El) => {
        const t = n.childNodes[0] as { parentElement?: El }
        t.parentElement = n
        return t
      }
      text(a)
      text(b)
      // the space between the spans is a text node of the paragraph that the browser collapses at the wrap
      p.childNodes = [
        a,
        { nodeType: TEXT, nodeValue: ' ', parentElement: p },
        b,
      ]
    })
    Object.assign(doc, { createTreeWalker: walker })
    assert.equal(run(doc, win).nodes[0].text?.broken, false)
  })
}

test('PROBE_SCRIPT is measureNodes shipped as a function of (document, window, width)', () => {
  const { doc, win } = page(root => {
    new El('p', { 'data-id': 'p' }, rect(0, 0, 1200, 20), root, 'abc')
  })
  const shipped = new Function(`return (${PROBE_SCRIPT})`)()
  assert.deepEqual(shipped(doc, win, 1000), measureNodes(doc, win, 1000))
})

test('pixelsUnder gives the distinct colours of a 9 by 3 grid under each rect', async () => {
  const g = globalThis as unknown as Record<string, unknown>
  const was: Record<string, unknown> = {}
  for (const k of ['fetch', 'createImageBitmap', 'OffscreenCanvas'])
    if (k in g) was[k] = g[k]
  const absent = ['fetch', 'createImageBitmap', 'OffscreenCanvas'].filter(
    k => !(k in was),
  )
  const asked: string[] = []
  g.fetch = async (u: string) => {
    asked.push(u)
    return { blob: async () => 'blob' }
  }
  g.createImageBitmap = async () => ({ width: 100, height: 30 })
  g.OffscreenCanvas = class {
    getContext() {
      return {
        drawImage() {},
        // left half red, right half blue
        getImageData: (x: number) => ({
          data: x < 50 ? [255, 0, 0, 255] : [0, 0, 255, 255],
        }),
      }
    }
  }
  try {
    const out = await pixelsUnder({
      b64: 'AAAA',
      rects: [
        [0, 0, 40, 30],
        [0, 0, 100, 30],
        [200, 0, 300, 30], // clamped to the last column
      ],
    })
    assert.deepEqual(asked, ['data:image/png;base64,AAAA'])
    assert.deepEqual(out, [['#ff0000'], ['#ff0000', '#0000ff'], ['#0000ff']])
  } finally {
    for (const k of absent) delete g[k]
    Object.assign(g, was)
  }
})

test('merged rows preserve negative text x1 instead of clamping to zero', () => {
  const { doc, win } = page(root => {
    new El('li', { 'data-id': 'list~1' }, rect(-100, 0, 50, 20), root, 'ab')
    new El('li', { 'data-id': 'list~2' }, rect(-80, 30, 50, 20), root, 'cd')
  })
  const [n] = measureNodes(doc, win, 1000).nodes
  assert.equal(n.text?.x0, -100)
  assert.equal(n.text?.x1, -60)
})
