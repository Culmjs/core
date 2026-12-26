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
    // in a row ArrowDown goes into the menu of its button
    await press(p, 'ArrowDown')
    assert.equal(await now(p), 'new')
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

/** A menu with a submenu, the submenu's markup inside the menu (the form a kit writes), and text long enough to scroll. */
const NESTED = (more: object = {}): Node[] => [
  {
    ...node('open', 'button'),
    props: { label: 'Open', opens: 'outer', command: 'toggle-popover' },
  },
  keysOf(
    'outer',
    'column',
    [
      btn('m1'),
      {
        ...node('sub', 'button'),
        props: { label: 'Sub', opens: 'inner', command: 'toggle-popover' },
      },
      keysOf('inner', 'column', [btn('s1'), btn('s2')], {
        layer: 'popover-auto',
      }),
      btn('m3'),
    ],
    { layer: 'popover-auto', ...more },
  ),
  ...Array.from({ length: 60 }, (_, i) => text(`t${i}`, `Line ${i}`)),
]
const layers = (p: Page) =>
  p.evaluate<string>(
    `[...document.querySelectorAll(':popover-open')].map(e => e.id.slice(2)).join()`,
  )
const onBody = (p: Page) =>
  p.evaluate<boolean>(`document.activeElement === document.body`)
/** Clicks with a trusted mouse and drops the focus: where WebKit, which focuses no clicked button, leaves the visitor. (A script's click would let one Escape close every layer it opened.) */
const clickUnfocused = async (p: Page, who: string) => {
  const [x, y] = await p.evaluate<[number, number]>(
    `(r => [r.x + r.width / 2, r.y + r.height / 2])(${el(who)}.getBoundingClientRect())`,
  )
  await p.pointer(x, y, true)
  await p.evaluate(`document.activeElement.blur()`)
}
const top = (p: Page) => p.evaluate<number>(`scrollY`)

test('keys: with nothing focused, ArrowDown and ArrowUp go into the menu that is open, and the page does not scroll', async () => {
  for (const [key, first, then] of [
    ['ArrowDown', 'm1', 'Sub'],
    ['ArrowUp', 'm3', 'Sub'],
  ] as const)
    await open(NESTED(), async p => {
      await clickUnfocused(p, 'Open')
      await until(p, isOpen)
      assert.equal(await onBody(p), true)
      // after an in-place page change the focus is on `main`, and a click in it leaves it there
      if (key === 'ArrowUp')
        await p.evaluate(
          `(m => { m.tabIndex = -1; m.focus({ preventScroll: true }) })(document.querySelector('main'))`,
        )
      await press(p, key)
      assert.equal(await now(p), first)
      await press(p, key)
      assert.equal(await now(p), then)
      await frames(p)
      assert.equal(await top(p), 0)
    })
})

test('keys: with nothing focused and a menu open inside a menu, the arrow goes into the inner one, wherever its markup is', async () => {
  const apart: Node[] = [
    keysOf(
      'inner',
      'column',
      [
        btn('s1'),
        {
          ...node('all', 'button'),
          props: { label: 'All', opens: 'outer', command: 'hide-popover' },
        },
      ],
      { layer: 'popover-auto' },
    ),
    {
      ...node('open', 'button'),
      props: { label: 'Open', opens: 'outer', command: 'toggle-popover' },
    },
    keysOf(
      'outer',
      'column',
      [
        btn('m1'),
        {
          ...node('sub', 'button'),
          props: { label: 'Sub', opens: 'inner', command: 'toggle-popover' },
        },
      ],
      { layer: 'popover-auto' },
    ),
  ]
  for (const doc of [NESTED(), apart])
    await open(doc, async p => {
      await clickUnfocused(p, 'Open')
      await clickUnfocused(p, 'Sub')
      assert.deepEqual((await layers(p)).split(',').sort(), ['inner', 'outer'])
      await press(p, 'ArrowDown')
      assert.equal(await now(p), 's1')
    })
})

test('keys: with nothing focused the page scrolls as before when no menu is open, when the open one opened by itself on load, and when a manual layer is open; a text field keeps its keys', async () => {
  const scrolls = async (p: Page) => {
    await p.evaluate(`document.activeElement.blur()`)
    const from = await top(p)
    await press(p, 'ArrowDown')
    await until(p, `scrollY > ${from}`)
    assert.equal(await onBody(p), true)
  }
  await open(NESTED(), scrolls)
  await open(NESTED({ layer: 'popover-manual', open: true }), async p => {
    await until(p, isOpen)
    await scrolls(p)
  })
  await open(NESTED({ layer: 'popover-manual' }), async p => {
    await clickUnfocused(p, 'Open')
    await until(p, isOpen)
    await scrolls(p)
  })
  await open(NESTED(), async p => {
    await clickUnfocused(p, 'Open')
    for (const key of ['ArrowLeft', 'Home'] as const) {
      await press(p, key)
      assert.equal(await onBody(p), true, key)
    }
    await p.evaluate(
      `(i => { document.body.prepend(i); i.id = 'free'; i.focus({ preventScroll: true }) })(document.createElement('input'))`,
    )
    await press(p, 'ArrowDown')
    assert.equal(await p.evaluate(`document.activeElement.id`), 'free')
  })
})

test('keys: Escape in a menu inside a menu closes the inner one and gives the focus to the button that opened it, so the arrows go on', async () => {
  // by keyboard, then with nothing focused, as after a mouse in WebKit
  for (const mouse of [false, true])
    await open(NESTED(), async p => {
      if (mouse) {
        await clickUnfocused(p, 'Open')
        await clickUnfocused(p, 'Sub')
      } else {
        await focus(p, 'Open')
        await press(p, 'Enter')
        await until(p, isOpen)
        await focus(p, 'Sub')
        await press(p, 'Enter')
        await focus(p, 's1')
      }
      await press(p, 'Escape')
      await until(p, `${el('Sub')} === document.activeElement`)
      assert.equal(await layers(p), 'outer')
      await press(p, 'ArrowDown')
      assert.equal(await now(p), 'm3')
      await press(p, 'Escape')
      await until(p, `${el('Open')} === document.activeElement`)
      assert.equal(await layers(p), '')
    })
})

test('keys: Escape moves no focus that was not lost: from an item of the outer menu while the inner is open, or when a script takes the key', async () => {
  await open(NESTED(), async p => {
    await focus(p, 'Open')
    await press(p, 'Enter')
    await focus(p, 'Sub')
    await press(p, 'Enter')
    await focus(p, 'm3')
    await press(p, 'Escape')
    await until(
      p,
      `!document.querySelector('#w-inner').matches(':popover-open')`,
    )
    await frames(p)
    assert.equal(await now(p), 'm3')
    await p.evaluate(
      `addEventListener('keydown', e => e.preventDefault(), true)`,
    )
    await focus(p, 'm1')
    await press(p, 'Escape')
    await frames(p)
    assert.equal(await now(p), 'm1')
  })
})

/** Two buttons for the menu and two for the submenu, as a page has with a wide and a narrow header. */
const TWICE = (): Node[] => {
  const opener = (id: string, opens: string): Node => ({
    ...node(id, 'button'),
    props: { label: id, opens, command: 'toggle-popover' },
  })
  return [
    opener('wide', 'outer'),
    opener('narrow', 'outer'),
    keysOf(
      'outer',
      'column',
      [
        btn('m1'),
        opener('subone', 'inner'),
        opener('subtwo', 'inner'),
        keysOf('inner', 'column', [btn('s1')], { layer: 'popover-auto' }),
      ],
      { layer: 'popover-auto' },
    ),
    ...Array.from({ length: 60 }, (_, i) => text(`t${i}`, `Line ${i}`)),
  ]
}

test('keys: Escape gives the focus back without scrolling the page to the button', async () => {
  await open(NESTED(), async p => {
    await clickUnfocused(p, 'Open')
    await p.evaluate(`scrollTo(0, 300)`)
    await press(p, 'Escape')
    await until(p, `${el('Open')} === document.activeElement`)
    await frames(p)
    assert.equal(await top(p), 300)
  })
})

test('keys: of two openers the one that was used gets the focus, and another that can take it when that one is hidden by then', async () => {
  for (const [first, sub] of [
    ['wide', 'subtwo'],
    ['narrow', 'subone'],
  ] as const)
    await open(TWICE(), async p => {
      await clickUnfocused(p, first)
      await clickUnfocused(p, sub)
      await press(p, 'ArrowDown')
      assert.equal(await now(p), 's1')
      await press(p, 'Escape')
      await until(p, `${el(sub)} === document.activeElement`)
      await p.evaluate(`document.activeElement.blur()`)
      await press(p, 'Escape')
      await until(p, `${el(first)} === document.activeElement`)
      // nothing of the opening is kept once the layers are closed
      await frames(p)
      assert.equal(
        await p.evaluate(
          `[...document.querySelectorAll('[popover]')].some(e => Object.keys(e).length)`,
        ),
        false,
      )
    })
  for (const [used, other] of [
    ['wide', 'narrow'],
    ['narrow', 'wide'],
  ] as const)
    await open(TWICE(), async p => {
      // the one not used is hidden: it is not asked
      await p.evaluate(`${el(other)}.style.display = 'none'`)
      await clickUnfocused(p, used)
      await press(p, 'Escape')
      await until(p, `${el(used)} === document.activeElement`)
      // the one used is hidden while the menu is open: the other gets it
      await p.evaluate(`${el(other)}.style.display = ''`)
      await clickUnfocused(p, used)
      await p.evaluate(`${el(used)}.style.display = 'none'`)
      await press(p, 'Escape')
      await until(p, `${el(other)} === document.activeElement`)
    })
})

test("keys: a focused block around the menu that is no main or dialog keeps its arrows, and so does the page under a host's own popover", async () => {
  await open([node('wrap', 'column', NESTED())], async p => {
    await clickUnfocused(p, 'Open')
    await p.evaluate(
      `(w => { w.id = 'wrap'; w.tabIndex = 0; w.focus({ preventScroll: true }) })(document.getElementById('w-outer').parentNode)`,
    )
    await press(p, 'ArrowDown')
    await until(p, `scrollY > 0`)
    assert.equal(await p.evaluate(`document.activeElement.id`), 'wrap')
  })
  await open(NESTED(), async p => {
    await clickUnfocused(p, 'Open')
    await p.evaluate(
      `(h => { h.popover = ''; h.textContent = 'host'; document.getElementById('w-outer').append(h); h.showPopover() })(document.createElement('div'))`,
    )
    await press(p, 'ArrowDown')
    await until(p, `scrollY > 0`)
    assert.equal(await onBody(p), true)
  })
})

const opened = (p: Page, id: string) =>
  p.evaluate<boolean>(
    `document.getElementById('w-${id}').matches(':popover-open')`,
  )

test('keys: ArrowRight on an item that opens a menu opens it and goes to its first item, ArrowLeft closes it and goes back to that item; ArrowDown and ArrowUp pass it', async () => {
  await open(NESTED(), async p => {
    await focus(p, 'Open')
    await press(p, 'Enter')
    await until(p, isOpen)
    await press(p, 'ArrowDown')
    await press(p, 'ArrowDown')
    assert.equal(await now(p), 'Sub')
    await press(p, 'ArrowDown')
    assert.equal(await now(p), 'm3')
    assert.equal(await opened(p, 'inner'), false)
    await press(p, 'ArrowUp')
    await press(p, 'ArrowRight')
    assert.equal(await now(p), 's1')
    assert.equal(await opened(p, 'inner'), true)
    await press(p, 'ArrowDown')
    assert.equal(await now(p), 's2')
    await press(p, 'ArrowLeft')
    assert.equal(await now(p), 'Sub')
    assert.deepEqual(
      [await opened(p, 'outer'), await opened(p, 'inner')],
      [true, false],
    )
    // open already: the arrow only enters
    await press(p, 'Enter')
    await until(
      p,
      `document.getElementById('w-inner').matches(':popover-open')`,
    )
    await press(p, 'ArrowRight')
    assert.equal(await now(p), 's1')
    // in the outermost menu ArrowLeft is the item before, as ever, and closes nothing
    await press(p, 'ArrowLeft')
    await press(p, 'ArrowLeft')
    assert.equal(await now(p), 'm1')
    assert.equal(await opened(p, 'outer'), true)
    await frames(p)
    assert.equal(await top(p), 0)
  })
})

test('keys: in a right-to-left page ArrowLeft enters a submenu and ArrowRight leaves it', async () => {
  await open(
    NESTED(),
    async p => {
      await focus(p, 'Open')
      await press(p, 'Enter')
      await until(p, isOpen)
      await focus(p, 'Sub')
      await press(p, 'ArrowLeft')
      assert.equal(await now(p), 's1')
      await press(p, 'ArrowRight')
      assert.equal(await now(p), 'Sub')
      assert.equal(await opened(p, 'inner'), false)
    },
    {
      lang: 'fa',
      doc: { languages: [{ code: 'en' }, { code: 'fa', dir: 'rtl' }] },
    },
  )
})

test('keys: in a row the side arrows move between the items and ArrowDown opens the menu of one and enters it; an item that opens a layer without keys is an item like any other', async () => {
  await open(menubar(true), async p => {
    await focus(p, 'file')
    await press(p, 'ArrowRight')
    assert.equal(await now(p), 'edit')
    await press(p, 'ArrowDown')
    assert.equal(await now(p), 'undo')
    assert.equal(await opened(p, 'm2'), true)
    // the bar is no open layer, so this menu is no submenu: its side arrows go along the bar
    await press(p, 'ArrowLeft')
    assert.equal(await now(p), 'new')
    assert.equal(await opened(p, 'm2'), false)
    await press(p, 'Escape')
    await until(p, `${el('file')} === document.activeElement`)
  })
  const info = {
    ...node('note', 'column', [btn('n1')]),
    props: { layer: 'popover-auto' },
  } as Node
  await open(
    [
      keysOf('m', 'column', [
        btn('a', {
          props: { label: 'a', opens: 'note', command: 'toggle-popover' },
        } as Partial<Node>),
        btn('b'),
      ]),
      info,
    ],
    async p => {
      await focus(p, 'a')
      await press(p, 'ArrowRight')
      assert.equal(await now(p), 'b')
      assert.equal(await opened(p, 'note'), false)
    },
  )
})

/** Moves the trusted mouse onto a thing a test means by name. */
const hover = async (p: Page, who: string, dx = 0) => {
  const [x, y] = await p.evaluate<[number, number]>(
    `(r => [r.x + r.width / 2, r.y + r.height / 2])(${el(who)}.getBoundingClientRect())`,
  )
  await p.pointer(x + dx, y)
}
const ring = (p: Page) =>
  p.evaluate<boolean>(`document.activeElement.matches(':focus-visible')`)

test('keys: in an open menu the pointer moves the focus, with no ring and no scroll, so one row is lit; leaving the menu leaves the focus, and the arrows go on from there', async () => {
  await open(NESTED(), async p => {
    await focus(p, 'Open')
    await press(p, 'Enter')
    await until(p, isOpen)
    await press(p, 'ArrowDown')
    assert.equal(await now(p), 'm1')
    assert.equal(await ring(p), true)
    await hover(p, 'm3')
    assert.equal(await now(p), 'm3')
    assert.equal(await ring(p), false)
    assert.equal(await top(p), 0)
    await p.pointer(700, 500)
    assert.equal(await now(p), 'm3')
    await press(p, 'ArrowUp')
    assert.equal(await now(p), 'Sub')
    assert.equal(await ring(p), true)
    // after a click, which leaves the focus nowhere in WebKit
    await p.evaluate(`document.activeElement.blur()`)
    await hover(p, 'm1')
    assert.equal(await now(p), 'm1')
  })
})

test('keys: the pointer moves no focus outside an open layer, off an item that takes none, while a field has it, by touch, or when only the page moves under it', async () => {
  const q: Node = {
    ...node('q', 'field'),
    props: { name: 'name', label: 'Q', input: 'text' },
  }
  await open(
    [
      keysOf('bar', 'column', [btn('out')]),
      node('fm', 'form', [
        {
          ...node('open', 'button'),
          props: { label: 'Open', opens: 'layer', command: 'toggle-popover' },
        },
        keysOf('layer', 'column', [btn('a'), btn('b'), btn('off'), q], {
          layer: 'popover-auto',
        }),
      ]),
    ],
    async p => {
      await hover(p, 'out')
      assert.equal(await onBody(p), true)
      await p.evaluate(`${el('off')}.disabled = true`)
      await focus(p, 'Open')
      await press(p, 'Enter')
      await until(p, isOpen)
      await focus(p, 'a')
      await hover(p, 'off')
      assert.equal(await now(p), 'a')
      await focus(p, 'q')
      await hover(p, 'b')
      assert.equal(await now(p), 'q')
      await focus(p, 'a')
      const move = (type: string, at: number) =>
        p.evaluate(
          `${el('b')}.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: '${type}', screenX: ${at}, screenY: ${at} }))`,
        )
      await move('touch', 5)
      assert.equal(await now(p), 'a')
      await move('mouse', 7)
      assert.equal(await now(p), 'b')
      // the same place again: the page moved, not the mouse
      await focus(p, 'a')
      await move('mouse', 7)
      assert.equal(await now(p), 'a')
    },
  )
})

test('keys: in an open menu of a menubar a side arrow opens the menu of the next button, and Tab closes the menu and goes on from its button', async () => {
  await open([...menubar(true), btn('after')], async p => {
    await focus(p, 'file')
    await press(p, 'ArrowDown')
    assert.equal(await now(p), 'new')
    await press(p, 'ArrowRight')
    assert.equal(await p.evaluate(m1Open), false)
    assert.equal(
      await p.evaluate(
        `document.activeElement.closest('[popover]').matches(':popover-open')`,
      ),
      true,
    )
    await press(p, 'ArrowLeft')
    assert.equal(await now(p), 'new')
    await p.tab()
    assert.equal(await p.evaluate(m1Open), false)
    assert.equal(await now(p), 'edit')
  })
})
