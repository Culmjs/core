// Task 1.35: `props.keys: 'arrows'`, in a real browser with trusted keys.
import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import { compilePage, type Node, type SiteDocument } from '../src/index.ts'
import { node, sampleRegistry, siteWith, text } from '../__tests__/kit.ts'
import {
  openBrowser,
  type Browser,
  type Page,
} from '../../tools/src/measure/browser.ts'

let browser: Browser
before(async () => {
  const b = await openBrowser()
  assert.ok(b.ok, JSON.stringify(b))
  browser = b.browser
})
after(() => browser?.close())

const url = 'https://site.culm.invalid/'

async function open(
  nodes: Node[],
  run: (p: Page) => Promise<void>,
  o: {
    lang?: string
    doc?: Partial<SiteDocument>
    scripts?: boolean
    h?: number
  } = {},
) {
  const r = compilePage(siteWith(nodes, o.doc), 'home', {
    registry: sampleRegistry(),
    mode: 'live',
    ...(o.lang ? { lang: o.lang } : {}),
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  const files = new Map((r.assets ?? []).map(a => [url + a.path, a.content]))
  const p = await browser.newPage()
  try {
    await p.answer(async u =>
      u === url
        ? { type: 'text/html', body: r.html }
        : files.has(u)
          ? { type: 'text/javascript', body: files.get(u)! }
          : u === url + 'favicon.ico'
            ? { type: 'image/x-icon', body: '' }
            : undefined,
    )
    await p.setViewport(800, o.h ?? 600)
    await p.setReducedMotion(false)
    await p.setScheme('light')
    if (o.scripts === false) await p.setScripts(false)
    assert.ok((await p.goto(url, 15000)).ok)
    await run(p)
    assert.deepEqual(p.errors, [])
  } finally {
    await p.close()
  }
}

type Key = Parameters<Page['key']>[0]
/** A trusted key press: down, then up. */
const press = async (p: Page, k: Key) => {
  await p.key(k, true)
  await p.key(k, false)
}
/** The thing a test means by name: a button or link by its words, the one text field as q. */
const WHO = `(e => (e.tagName === 'INPUT' ? (e.name === 'name' ? 'q' : '#') : e.textContent || '').trim())`
const el = (who: string) =>
  `[...document.querySelectorAll('a,button,input,summary')].find(e => ${WHO}(e) === ${JSON.stringify(who)})`
const focus = (p: Page, who: string) => p.evaluate(`${el(who)}.focus()`)
const now = (p: Page) =>
  p.evaluate<string>(`(e => e ? ${WHO}(e) : '')(document.activeElement)`)
/** Waits for a condition the page reaches on its own (a layer opening): no fixed sleep. */
async function until(p: Page, expr: string) {
  for (let i = 0; i < 200; i++) {
    if (await p.evaluate<boolean>(`!!(${expr})`)) return
    await p.evaluate(
      `new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`,
    )
  }
  assert.fail(`never: ${expr}`)
}
const frames = (p: Page, n = 3) =>
  p.evaluate(
    `new Promise(r => { let n = ${n}; const f = () => (--n ? requestAnimationFrame(f) : r(0)); requestAnimationFrame(f) })`,
  )

const btn = (id: string, more: Partial<Node> = {}): Node => ({
  ...node(id, 'button'),
  props: { label: id },
  ...more,
})
const link = (id: string): Node => ({
  ...node(id, 'button'),
  props: { label: id, link: { url: `https://x.org/${id}` } },
})
const keysOf = (
  id: string,
  kind: 'column' | 'row' | 'box' | 'list',
  kids: Node[],
  props: object = {},
  more: Partial<Node> = {},
): Node => ({
  ...node(id, kind, kids),
  props: { keys: 'arrows', ...props },
  ...more,
})
const px = (n: number) => ({ n, unit: 'px' as const })

test('keys: each key from each position in a column of three buttons and a link, the wrap at both ends, Home and End', async () => {
  const order = ['a', 'b', 'go', 'c']
  await open(
    [keysOf('m', 'column', [btn('a'), btn('b'), link('go'), btn('c')])],
    async p => {
      for (const [i, from] of order.entries()) {
        for (const [key, step] of [
          ['ArrowDown', 1],
          ['ArrowRight', 1],
          ['ArrowUp', -1],
          ['ArrowLeft', -1],
        ] as const) {
          await focus(p, from)
          await press(p, key)
          assert.equal(
            await now(p),
            order[(i + step + order.length) % order.length],
            `${key} from ${from}`,
          )
        }
        await focus(p, from)
        await press(p, 'Home')
        assert.equal(await now(p), 'a', `Home from ${from}`)
        await focus(p, from)
        await press(p, 'End')
        assert.equal(await now(p), 'c', `End from ${from}`)
      }
    },
  )
})

test('keys: a row, a box and a list move the same way, and a wrapped row works on both axes', async () => {
  const list = keysOf('ls', 'list', [
    node('l1', 'box', [btn('x')]),
    node('l2', 'box', [btn('y')]),
  ])
  const row = keysOf('rw', 'row', [btn('r1'), btn('r2'), btn('r3')], {}, {
    style: {
      base: { wrap: true, width: px(120), gap: 8 },
    },
  } as Partial<Node>)
  const box = keysOf('bx', 'box', [btn('b1'), btn('b2')])
  await open([list, row, box], async p => {
    await focus(p, 'x')
    await press(p, 'ArrowDown')
    assert.equal(await now(p), 'y')
    await press(p, 'ArrowDown')
    assert.equal(await now(p), 'x')
    await focus(p, 'r1')
    await press(p, 'ArrowRight')
    assert.equal(await now(p), 'r2')
    await press(p, 'ArrowDown')
    assert.equal(await now(p), 'r3')
    await press(p, 'ArrowDown')
    assert.equal(await now(p), 'r1')
    await focus(p, 'b1')
    await press(p, 'End')
    assert.equal(await now(p), 'b2')
  })
})

test('keys: an item that is not drawn (a state, a closed details) or is marked inactive is skipped, and an inactive one with the focus is a place to leave from', async () => {
  const hid = btn('hid', {
    style: {
      when: [{ state: 'show', is: 'off', decl: { hidden: true } }],
    },
  } as Partial<Node>)
  const inner = node('det', 'details', [btn('inner')])
  inner.props = { summary: 'More' }
  const col = keysOf('m', 'column', [
    btn('a'),
    hid,
    btn('dis'),
    btn('dis2'),
    inner,
    btn('b'),
  ])
  await open(
    [
      {
        ...node('root', 'column', [col]),
        state: [{ name: 'show', values: ['off', 'on'], initial: 'off' }],
      },
    ],
    async p => {
      await p.evaluate(`${el('dis')}.setAttribute('aria-disabled', 'true')`)
      await p.evaluate(`${el('dis2')}.disabled = true`)
      await focus(p, 'a')
      await press(p, 'ArrowDown')
      assert.equal(await now(p), 'b')
      await press(p, 'ArrowUp')
      assert.equal(await now(p), 'a')
      // an item that is inactive but has the focus: the key leaves from it
      await focus(p, 'dis')
      assert.equal(await now(p), 'dis')
      await press(p, 'ArrowDown')
      assert.equal(await now(p), 'b')
      // the state turns the hidden one on: it is an item again
      await p.evaluate(
        `document.querySelector('[data-s-show]').setAttribute('data-s-show', 'on')`,
      )
      await focus(p, 'a')
      await press(p, 'ArrowDown')
      assert.equal(await now(p), 'hid')
    },
  )
})

test('keys: Alt, Ctrl, Meta and Shift leave the key to the browser, and a plain key is taken', async () => {
  await open(
    [keysOf('m', 'column', [btn('a'), btn('b'), btn('c')])],
    async p => {
      const send = (init: string) =>
        p.evaluate<boolean>(
          `document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true, ${init} }))`,
        )
      for (const mod of ['altKey', 'ctrlKey', 'metaKey', 'shiftKey']) {
        await focus(p, 'b')
        assert.equal(
          await send(`${mod}: true`),
          true,
          `${mod} is not prevented`,
        )
        assert.equal(await now(p), 'b', mod)
      }
      assert.equal(await send(''), false, 'a plain key is prevented')
      assert.equal(await now(p), 'c')
    },
  )
})

test('keys: a text field inside keeps its caret keys, and focus does not move', async () => {
  const q: Node = {
    ...node('q', 'field'),
    props: { name: 'name', label: 'Q', input: 'text' },
  }
  await open(
    [node('fm', 'form', [keysOf('m', 'column', [btn('a'), q, btn('b')])])],
    async p => {
      await focus(p, 'q')
      await p.evaluate(
        `(i => { i.value = 'abc'; i.setSelectionRange(3, 3) })(${el('q')})`,
      )
      await press(p, 'ArrowLeft')
      assert.equal(await now(p), 'q')
      assert.equal(await p.evaluate(`${el('q')}.selectionStart`), 2)
      await press(p, 'Home')
      assert.equal(await now(p), 'q')
      assert.equal(await p.evaluate(`${el('q')}.selectionStart`), 0)
      const notTaken = await p.evaluate<boolean>(
        `document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }))`,
      )
      assert.equal(notTaken, true)
      assert.equal(await now(p), 'q')
    },
  )
})

test("keys: an embed is never an item: its link is passed over, and with focus on it the arrow keys stay the browser's", async () => {
  const e: Node = {
    ...node('em', 'embed'),
    props: { provider: 'tally', id: 'wMqXoQ' },
  }
  await open([keysOf('m', 'column', [btn('a'), e, btn('b')])], async p => {
    await focus(p, 'a')
    await press(p, 'ArrowDown')
    assert.equal(await now(p), 'b')
    await press(p, 'ArrowUp')
    assert.equal(await now(p), 'a')
    await p.evaluate(`document.querySelector('a[data-embed]').focus()`)
    const notTaken = await p.evaluate<boolean>(
      `document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }))`,
    )
    assert.equal(notTaken, true)
    assert.equal(
      await p.evaluate(`document.activeElement.dataset.embed`),
      'tally',
    )
  })
})

test('keys: in a right-to-left page ArrowLeft goes to the next item and ArrowRight to the one before, ArrowDown still goes on', async () => {
  await open(
    [keysOf('m', 'row', [btn('a'), btn('b'), btn('c')])],
    async p => {
      assert.equal(
        await p.evaluate(`getComputedStyle(${el('a')}).direction`),
        'rtl',
      )
      await focus(p, 'a')
      await press(p, 'ArrowLeft')
      assert.equal(await now(p), 'b')
      await press(p, 'ArrowRight')
      assert.equal(await now(p), 'a')
      await press(p, 'ArrowRight')
      assert.equal(await now(p), 'c', 'wraps')
      await press(p, 'ArrowDown')
      assert.equal(await now(p), 'a')
    },
    {
      lang: 'fa',
      doc: { languages: [{ code: 'en' }, { code: 'fa', dir: 'rtl' }] },
    },
  )
})

test('keys: a nested container is its own, and the keys stay inside the inner one', async () => {
  const inner = keysOf('in', 'column', [btn('i1'), btn('i2')])
  await open(
    [keysOf('out', 'column', [btn('o1'), inner, btn('o2')])],
    async p => {
      await focus(p, 'o1')
      await press(p, 'ArrowDown')
      assert.equal(await now(p), 'o2', 'the inner items are not the outer ones')
      await press(p, 'ArrowDown')
      assert.equal(await now(p), 'o1')
      await focus(p, 'i1')
      await press(p, 'ArrowDown')
      assert.equal(await now(p), 'i2')
      await press(p, 'ArrowDown')
      assert.equal(await now(p), 'i1', 'the inner one wraps in itself')
      await press(p, 'End')
      assert.equal(await now(p), 'i2')
    },
  )
})

test('keys: nothing is clicked: a button with a trigger is passed over and its state does not change, and Enter on it sets the state', async () => {
  const set = btn('set', {
    on: [{ on: 'click', do: { set: 'x', to: 'b' } }],
  } as Partial<Node>)
  await open(
    [
      {
        ...node('root', 'column', [
          keysOf('m', 'column', [btn('first'), set, btn('last')]),
        ]),
        state: [{ name: 'x', values: ['a', 'b'], initial: 'a' }],
      },
    ],
    async p => {
      const state = () =>
        p.evaluate<string>(
          `document.querySelector('[data-s-x]').getAttribute('data-s-x')`,
        )
      await focus(p, 'first')
      await press(p, 'ArrowDown')
      assert.equal(await now(p), 'set')
      assert.equal(await state(), 'a')
      await press(p, 'ArrowDown')
      assert.equal(await now(p), 'last')
      await press(p, 'Home')
      await press(p, 'End')
      assert.equal(await state(), 'a')
      await focus(p, 'set')
      await press(p, 'Enter')
      await until(
        p,
        `document.querySelector('[data-s-x]').getAttribute('data-s-x') === 'b'`,
      )
    },
  )
})

const POPOVER = (items: Node[], extra: object = {}): Node[] => [
  {
    ...node('root', 'column', [
      {
        ...node('open', 'button'),
        props: { label: 'Open', opens: 'layer', command: 'toggle-popover' },
      },
      keysOf('layer', 'column', items, { layer: 'popover-auto' }, {
        style: {
          base: { anchor: { side: 'bottom', align: 'start' }, padding: 8 },
        },
      } as Partial<Node>),
    ]),
    state: [
      {
        name: 'picked',
        values: ['none', 'one', 'two', 'three'],
        initial: 'none',
      },
    ],
    ...extra,
  },
]
const pick = (id: string): Node =>
  btn(id, {
    on: [{ on: 'click', do: { set: 'picked', to: id } }],
  } as Partial<Node>)
const isOpen = `document.querySelector('[popover]').matches(':popover-open')`

test('keys: a dropdown menu: Enter on the button opens the layer, ArrowDown goes to the first item and again to the second, Enter acts, Escape closes and focus is back on the button', async () => {
  await open(POPOVER([pick('one'), pick('two'), pick('three')]), async p => {
    await focus(p, 'Open')
    // the layer is closed: ArrowDown does not open it and is left to the browser
    const taken = await p.evaluate<boolean>(
      `!document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }))`,
    )
    assert.equal(taken, false)
    assert.equal(await p.evaluate(isOpen), false)
    assert.equal(await now(p), 'Open')
    await press(p, 'Enter')
    await until(p, isOpen)
    assert.equal(await now(p), 'Open', 'opening leaves focus on the button')
    await press(p, 'ArrowDown')
    assert.equal(await now(p), 'one')
    await press(p, 'ArrowDown')
    assert.equal(await now(p), 'two')
    await press(p, 'Enter')
    await until(
      p,
      `document.querySelector('[data-s-picked]').getAttribute('data-s-picked') === 'two'`,
    )
    await press(p, 'Escape')
    await until(p, `!(${isOpen})`)
    assert.equal(await now(p), 'Open')
    // ArrowUp from the button goes to the last item
    await press(p, 'Enter')
    await until(p, isOpen)
    await press(p, 'ArrowUp')
    assert.equal(await now(p), 'three')
  })
})

test('keys: the same menu without script: Tab reaches every item', async () => {
  await open(
    POPOVER([pick('one'), pick('two'), pick('three')]),
    async p => {
      await focus(p, 'Open')
      await press(p, 'Enter')
      await until(p, isOpen)
      for (const who of ['one', 'two', 'three']) {
        await p.tab()
        assert.equal(await now(p), who)
      }
    },
    { scripts: false },
  )
})

test('keys: a menu inside a menu: the button that opens the inner one is an item of the outer, so an arrow goes to the next item and Tab goes in', async () => {
  const inner = keysOf('inner', 'column', [btn('s1'), btn('s2')], {
    layer: 'popover-auto',
  })
  const outer = keysOf(
    'outer',
    'column',
    [
      btn('m1'),
      {
        ...node('sub', 'button'),
        props: { label: 'Sub', opens: 'inner', command: 'toggle-popover' },
      },
      btn('m3'),
      inner,
    ],
    { layer: 'popover-auto' },
  )
  await open(
    [
      {
        ...node('open', 'button'),
        props: { label: 'Open', opens: 'outer', command: 'toggle-popover' },
      },
      outer,
    ],
    async p => {
      await focus(p, 'Open')
      await press(p, 'Enter')
      await until(
        p,
        `document.getElementById('w-outer').matches(':popover-open')`,
      )
      await press(p, 'ArrowDown')
      assert.equal(await now(p), 'm1')
      await press(p, 'ArrowDown')
      assert.equal(await now(p), 'Sub')
      await press(p, 'Enter')
      await until(
        p,
        `document.getElementById('w-inner').matches(':popover-open')`,
      )
      assert.equal(await now(p), 'Sub')
      await press(p, 'ArrowDown')
      assert.equal(
        await now(p),
        'm3',
        'the outer menu wins: the arrow does not enter the inner one',
      )
      await focus(p, 'Sub')
      await p.tab()
      assert.equal(await now(p), 's1', 'Tab enters the inner menu')
      await press(p, 'ArrowDown')
      assert.equal(await now(p), 's2')
    },
  )
})

test('keys: a menu inside a panel a state shows: the arrows move between its items', async () => {
  const panel = keysOf(
    'panel',
    'column',
    [btn('p1'), btn('p2'), btn('p3')],
    {},
    {
      style: {
        base: { hidden: true },
        when: [{ state: 'show', is: 'on', decl: { hidden: false } }],
      },
    } as Partial<Node>,
  )
  await open(
    [
      {
        ...node('root', 'column', [
          btn('toggle', {
            on: [{ on: 'click', do: { set: 'show', to: 'on' } }],
          } as Partial<Node>),
          panel,
        ]),
        state: [{ name: 'show', values: ['off', 'on'], initial: 'off' }],
      },
    ],
    async p => {
      await focus(p, 'toggle')
      await press(p, 'Enter')
      await until(
        p,
        `document.querySelector('[data-keys]').getClientRects().length`,
      )
      await focus(p, 'p1')
      await press(p, 'ArrowDown')
      assert.equal(await now(p), 'p2')
      await press(p, 'End')
      assert.equal(await now(p), 'p3')
      await press(p, 'ArrowDown')
      assert.equal(await now(p), 'p1')
    },
  )
})

test('keys: a tab list inside a keys container keeps its own keys, and is not an item of it', async () => {
  const tab = (id: string, v: string): Node => ({
    ...node(id, 'button'),
    props: { label: v, tabs: 'tab' },
    on: [{ on: 'click', do: { set: 'tab', to: v } }],
  })
  const panel = (id: string, v: string): Node => ({
    ...node(id, 'box', [text(`${id}t`, v)]),
    props: { tabs: 'panel' },
    style: {
      base: { hidden: true },
      when: [{ state: 'tab', is: v, decl: { hidden: false } }],
    },
  })
  const list: Node = {
    ...node('tl', 'row', [tab('ta', 'ta'), tab('tb', 'tb')]),
    props: { tabs: 'list' },
  }
  await open(
    [
      {
        ...node('root', 'column', [
          keysOf('m', 'column', [btn('a'), list, btn('b')]),
          panel('pa', 'ta'),
          panel('pb', 'tb'),
        ]),
        state: [{ name: 'tab', values: ['ta', 'tb'], initial: 'ta' }],
      },
    ],
    async p => {
      await focus(p, 'ta')
      await press(p, 'ArrowRight')
      assert.equal(await now(p), 'tb', 'the tab list moves and selects')
      assert.equal(
        await p.evaluate(`${el('tb')}.getAttribute('aria-selected')`),
        'true',
      )
      const taken = await p.evaluate<boolean>(
        `!document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }))`,
      )
      assert.equal(taken, false, 'ArrowDown on a tab is left alone')
      assert.equal(await now(p), 'tb')
      // the tabs are not items: the keys go from a to b
      await focus(p, 'a')
      await press(p, 'ArrowDown')
      assert.equal(await now(p), 'b')
    },
  )
})

test('keys: a page that sets no keys leaves the arrow keys alone', async () => {
  await open([node('m', 'column', [btn('a'), btn('b')])], async p => {
    await focus(p, 'a')
    await press(p, 'ArrowDown')
    assert.equal(await now(p), 'a')
    assert.equal(
      await p.evaluate(`document.scripts.length`),
      1,
      'only the base script',
    )
    assert.equal(
      await p.evaluate(`document.scripts[0].text.includes('data-keys')`),
      false,
    )
  })
})

test('keys: the page stays still: scrollY does not change when an arrow moves focus in a menu on a page taller than the window', async () => {
  const spacer = (id: string): Node => ({
    ...node(id, 'box'),
    style: { base: { height: px(1500) } },
  })
  await open(
    [
      btn('plain'),
      keysOf('m', 'column', [btn('a'), btn('b'), btn('c')]),
      spacer('sp1'),
      spacer('sp2'),
    ],
    async p => {
      assert.ok(
        (await p.evaluate<number>(`document.documentElement.scrollHeight`)) >
          2000,
      )
      // the control: an arrow key outside a menu scrolls the page
      await focus(p, 'plain')
      await press(p, 'ArrowDown')
      await until(p, `scrollY > 0`)
      // the key's own scroll runs a few frames: let it end before the page is put back
      for (let last = -1, y = 0; y !== last;) {
        last = y
        await frames(p, 6)
        y = await p.evaluate<number>(`scrollY`)
      }
      await p.evaluate(`scrollTo(0, 0)`)
      await until(p, `scrollY === 0`)
      await focus(p, 'a')
      for (const k of [
        'ArrowDown',
        'ArrowDown',
        'ArrowUp',
        'End',
        'Home',
        'ArrowDown',
      ] as const)
        await press(p, k)
      await frames(p, 8)
      assert.equal(await p.evaluate(`scrollY`), 0)
      assert.equal(await now(p), 'b')
    },
    { h: 400 },
  )
})

// wave 5: 1.35 keys with 1.34 anchor, 1.30 linked blocks and 1.21 current
const menubar = (keys: boolean): Node[] => {
  const opener = (id: string, m: string) =>
    btn(id, {
      props: { label: id, opens: m, command: 'toggle-popover' },
    } as Partial<Node>)
  const menu = (m: string, kids: Node[]): Node =>
    ({
      ...node(m, 'column', kids),
      props: { layer: 'popover-auto', ...(keys ? { keys: 'arrows' } : {}) },
      style: { base: { anchor: { side: 'bottom', align: 'start' } } },
    }) as Node
  return [
    {
      ...node('bar', 'row', [opener('file', 'm1'), opener('edit', 'm2')]),
      props: keys ? { keys: 'arrows' } : {},
    } as Node,
    menu('m1', [btn('new'), link('open'), btn('save')]),
    menu('m2', [btn('undo'), btn('redo')]),
  ]
}
const m1Open = `document.getElementById('w-m1').matches(':popover-open')`

test('keys: a menubar whose buttons open anchored menus: the arrows move between the bar buttons, and inside the open menu between its items, wrapping', async () => {
  await open(menubar(true), async p => {
    await focus(p, 'file')
    await press(p, 'ArrowRight')
    assert.equal(await now(p), 'edit')
    await press(p, 'ArrowLeft')
    assert.equal(await now(p), 'file')
    await press(p, 'Enter')
    await until(p, m1Open)
    // the button is an item of the bar, so ArrowDown keeps to the bar (1.35: entering the menu with an arrow is not built)
    await press(p, 'ArrowDown')
    assert.equal(await now(p), 'edit')
    await focus(p, 'file')
    await p.tab()
    assert.equal(await now(p), 'new', 'Tab goes into the open menu')
    // the menu sits against its button
    const [b, l] = await p.evaluate<[number, number]>(
      `[document.querySelector('[popovertarget="w-m1"]').getBoundingClientRect().bottom, document.getElementById('w-m1').getBoundingClientRect().top]`,
    )
    assert.ok(Math.abs(l - b) < 2, `${b} ${l}`)
    for (const who of ['open', 'save', 'new']) {
      await press(p, 'ArrowDown')
      assert.equal(await now(p), who)
    }
    await press(p, 'ArrowUp')
    assert.equal(await now(p), 'save')
    await press(p, 'Home')
    assert.equal(await now(p), 'new')
    assert.equal(await p.evaluate(m1Open), true)
  })
  // the same page without keys: the arrows move nothing
  await open(menubar(false), async p => {
    await focus(p, 'file')
    await press(p, 'ArrowRight')
    assert.equal(await now(p), 'file')
  })
})

test('keys: a linked row and a current button or link inside a keys container are items like any other', async () => {
  const card = {
    ...node('card', 'row', [text('ct', 'card')]),
    props: { link: { url: 'https://x.org/card' } },
  } as Node
  const cur = btn('here', {
    props: { label: 'here', current: true },
  } as Partial<Node>)
  const curLink = {
    ...node('there', 'button'),
    props: { label: 'there', current: true, link: { url: 'https://x.org/t' } },
  } as Node
  const kids = () => [btn('a'), card, cur, curLink, btn('b')]
  await open([keysOf('k', 'column', kids())], async p => {
    assert.equal(
      await p.evaluate<number>(
        `document.querySelectorAll('[data-keys] a[href], [data-keys] [aria-current="page"]').length`,
      ),
      3,
    )
    await focus(p, 'a')
    for (const who of ['card', 'here', 'there', 'b', 'a']) {
      await press(p, 'ArrowDown')
      assert.equal(await now(p), who)
    }
    await press(p, 'End')
    assert.equal(await now(p), 'b')
  })
  await open([{ ...node('k', 'column', kids()) } as Node], async p => {
    await focus(p, 'a')
    await press(p, 'ArrowDown')
    assert.equal(await now(p), 'a', 'no keys: nothing moves')
  })
  // a linked row that takes keys itself is a container of its own, holding no item: the column passes over it, and an arrow on it is not taken
  const own = {
    ...card,
    props: { link: { url: 'https://x.org/card' }, keys: 'arrows' },
  } as Node
  await open([keysOf('k', 'column', [btn('a'), own, btn('b')])], async p => {
    await focus(p, 'a')
    await press(p, 'ArrowDown')
    assert.equal(await now(p), 'b')
    await focus(p, 'card')
    const taken = await p.evaluate<boolean>(
      `!document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }))`,
    )
    assert.equal(taken, false)
    assert.equal(await now(p), 'card')
  })
})
