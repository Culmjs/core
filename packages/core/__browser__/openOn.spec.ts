// Task 1.48: `props.openOn: 'hover'`: a button opens its popover when a mouse rests on it or the keyboard focus comes to it, in a real browser with a trusted mouse and keys.
import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import { compilePage, type Node } from '../src/index.ts'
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
  scripts = true,
) {
  const r = compilePage(siteWith(nodes), 'home', {
    registry: sampleRegistry(),
    mode: 'live',
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  const p = await browser.newPage()
  try {
    await p.answer(async u =>
      u === url
        ? { type: 'text/html', body: r.html }
        : u === url + 'favicon.ico'
          ? { type: 'image/x-icon', body: '' }
          : undefined,
    )
    await p.setViewport(800, 600)
    await p.setReducedMotion(true)
    if (!scripts) await p.setScripts(false)
    assert.ok((await p.goto(url, 15000)).ok)
    await p.pointer(790, 590)
    await run(p)
    assert.deepEqual(p.errors, [])
  } finally {
    await p.close()
  }
}

const px = (n: number) => ({ n, unit: 'px' as const })
const btn = (id: string, props: object = {}): Node => ({
  ...node(id, 'button'),
  props: { label: id, ...props },
})
const hoverBtn = (id: string, opens: string, more: object = {}) =>
  btn(id, { opens, command: 'toggle-popover', openOn: 'hover', ...more })
const layer = (
  id: string,
  kids: Node[],
  props: object = {},
  style = {},
): Node =>
  ({
    ...node(id, 'column', kids),
    props: { layer: 'popover-auto', ...props },
    style: {
      base: {
        anchor: { side: 'bottom', align: 'start', gap: 24 },
        width: px(200),
        ...style,
      },
    },
  }) as Node
/** An opener at a known place, a card 24 px below it, and a second opener far away. */
const cards = (props: object = {}): Node[] => [
  {
    ...node('bar', 'row', [
      hoverBtn('one', 'c1'),
      btn('mid'),
      hoverBtn('two', 'c2'),
    ]),
    style: { base: { gap: 160 } },
  } as Node,
  layer('c1', [text('t1', 'Card one'), btn('in1')], props),
  layer('c2', [text('t2', 'Card two')], props),
  btn('last'),
]

const el = (who: string) =>
  `[...document.querySelectorAll('button,a')].find(e => e.textContent.trim() === ${JSON.stringify(who)})`
const at = (p: Page, expr: string) =>
  p.evaluate<[number, number]>(
    `(r => [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)])(${expr}.getBoundingClientRect())`,
  )
const onto = async (p: Page, who: string) => {
  const [x, y] = await at(p, el(who))
  await p.pointer(x, y)
}
const click = async (p: Page, who: string) => {
  const [x, y] = await at(p, el(who))
  await p.pointer(x, y, true)
}
const away = (p: Page) => p.pointer(790, 590)
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const shown = (p: Page) =>
  p.evaluate<string>(
    `[...document.querySelectorAll(':popover-open')].map(e => e.id.slice(2)).join()`,
  )
const until = async (p: Page, want: string, why: string) => {
  for (let i = 0; i < 100; i++) {
    if ((await shown(p)) === want) return
    await sleep(20)
  }
  assert.equal(await shown(p), want, why)
}
const press = async (p: Page, k: Parameters<Page['key']>[0]) => {
  await p.key(k, true)
  await p.key(k, false)
}
const now = (p: Page) =>
  p.evaluate<string>(
    `(e => e === document.body ? 'BODY' : e.textContent.trim())(document.activeElement)`,
  )

test('openOn: a mouse that rests on the button opens the layer, one that passes does not, and it closes after the mouse has left both', async () => {
  await open(cards(), async p => {
    await onto(p, 'one')
    await sleep(30)
    await away(p)
    await sleep(300)
    assert.equal(await shown(p), '', 'a mouse that passes opens nothing')
    await onto(p, 'one')
    await until(p, 'c1', 'a mouse that rests opens it')
    assert.equal(await now(p), 'BODY', 'and no focus moves')
    await sleep(700)
    assert.equal(await shown(p), 'c1', 'it stays while the mouse rests there')
    // to the layer, and at rest in it
    await p.pointer(...(await at(p, `document.getElementById('w-c1')`)))
    await sleep(700)
    assert.equal(await shown(p), 'c1')
    await away(p)
    await sleep(100)
    assert.equal(await shown(p), 'c1', 'not at once')
    await until(p, '', 'it closes')
  })
})

test('openOn: a mouse that goes slowly from the button to the layer keeps it open, and one that goes elsewhere does not', async () => {
  await open(cards(), async p => {
    await onto(p, 'one')
    await until(p, 'c1', 'open')
    const [x, y] = await at(p, el('one'))
    const top = await p.evaluate<number>(
      `document.getElementById('w-c1').getBoundingClientRect().top`,
    )
    // 24 px of gap in over half a second
    for (let n = 1; y + n * 5 < top + 4; n++) {
      await p.pointer(x, y + n * 5)
      await sleep(120)
      assert.equal(await shown(p), 'c1', `${n * 5} px on the way`)
    }
    await onto(p, 'one')
    // sideways, as slowly: away from the layer
    for (let n = 1; n < 8; n++) {
      await p.pointer(x + 60 + n * 5, y)
      await sleep(80)
    }
    assert.equal(await shown(p), '')
  })
})

test('openOn: the keyboard focus opens it at once and it stays while the focus is on the button or in the layer; Escape closes it, moves nothing and it does not come back', async () => {
  await open(cards(), async p => {
    await p.tab()
    assert.equal(await now(p), 'one')
    assert.equal(await shown(p), 'c1')
    await sleep(500)
    assert.equal(await shown(p), 'c1')
    await p.tab()
    assert.equal(await now(p), 'in1', 'Tab goes into the layer')
    await sleep(500)
    assert.equal(await shown(p), 'c1')
    await p.tab()
    assert.equal(await now(p), 'mid')
    await until(p, '', 'the focus left both')
    await p.tab()
    assert.equal(await shown(p), 'c2')
    await press(p, 'Escape')
    assert.equal(await shown(p), '')
    assert.equal(await now(p), 'two')
    await sleep(400)
    assert.equal(await shown(p), '')
    // the mouse is on it: Escape closes it, and only a new visit opens it again
    await onto(p, 'one')
    await until(p, 'c1', 'the mouse opens it')
    await press(p, 'Escape')
    assert.equal(await shown(p), '')
    assert.equal(await now(p), 'two', 'the focus is where it was')
    await sleep(400)
    assert.equal(await shown(p), '')
    await away(p)
    await onto(p, 'one')
    await until(p, 'c1', 'a new visit')
  })
})

test('openOn: a click on the button keeps an auto layer open, and the next one closes it; a click with no rest opens it as ever', async () => {
  await open(cards(), async p => {
    await onto(p, 'one')
    await until(p, 'c1', 'open')
    await click(p, 'one')
    await away(p)
    await sleep(600)
    assert.equal(await shown(p), 'c1', 'the click keeps it')
    await click(p, 'one')
    await until(p, '', 'the second click closes it')
    await sleep(400)
    assert.equal(await shown(p), '', 'with the mouse still on the button')
    await away(p)
    await click(p, 'one')
    await until(p, 'c1', 'a click at once')
    await away(p)
    await sleep(600)
    assert.equal(await shown(p), 'c1')
  })
})

/** A tooltip on a button that does something too, beside another button. */
const tooltip = (): Node[] => [
  {
    ...node('root', 'column', [
      btn('before'),
      {
        ...hoverBtn('add', 'tip'),
        on: [{ on: 'click', do: { toggle: 'added' } }],
      } as Node,
      layer(
        'tip',
        [text('tw', 'Add to library')],
        { layer: 'popover-manual' },
        { anchor: { side: 'bottom', align: 'start', gap: 4 } },
      ),
      btn('after'),
    ]),
    state: [{ name: 'added', values: 'on-off', initial: 'off' }],
  },
]
const tap = (p: Page, who: string) =>
  p.evaluate<void>(
    `(b => { for (const t of ['pointerover', 'pointerdown', 'pointerup', 'pointerout']) b.dispatchEvent(new PointerEvent(t, { bubbles: true, pointerType: 'touch' })); b.click() })(${el(who)})`,
  )

test('openOn: a tooltip (a manual layer) always closes: however it was opened, when the mouse or the focus leaves it, at a press elsewhere and at Escape', async () => {
  const opened: Record<string, (p: Page) => Promise<void>> = {
    rest: async p => {
      await onto(p, 'add')
      await until(p, 'tip', 'rest')
    },
    'rest, then a click': async p => {
      await onto(p, 'add')
      await until(p, 'tip', 'rest')
      await click(p, 'add')
    },
    'a quick click': p => click(p, 'add'),
    tap: p => tap(p, 'add'),
    focus: async p => {
      await p.tab()
      await p.tab()
    },
    'focus, then Enter': async p => {
      await p.tab()
      await p.tab()
      await press(p, 'Enter')
    },
    'Enter after Escape': async p => {
      await p.tab()
      await p.tab()
      await press(p, 'Escape')
      await press(p, 'Enter')
    },
  }
  const left: Record<string, (p: Page) => Promise<void>> = {
    mouse: away,
    focus: p => p.tab(),
    press: p => p.pointer(700, 400, true),
    Escape: p => press(p, 'Escape'),
  }
  const ways: Record<string, string[]> = {
    rest: ['mouse', 'press', 'Escape'],
    'rest, then a click': ['mouse', 'press', 'Escape'],
    'a quick click': ['mouse', 'press', 'Escape'],
    // a finger leaves nothing: what comes next is another tap or a key
    tap: ['focus', 'press', 'Escape'],
    focus: ['focus', 'press', 'Escape'],
    'focus, then Enter': ['focus', 'press', 'Escape'],
    'Enter after Escape': ['focus', 'press', 'Escape'],
  }
  const stuck: string[] = []
  for (const [how, by] of Object.entries(ways))
    for (const way of by)
      await open(tooltip(), async p => {
        await opened[how]!(p)
        await until(p, 'tip', how)
        // a mouse at rest on the button, or the focus on it, holds it
        await sleep(400)
        assert.equal(await shown(p), 'tip', `${how} holds`)
        await left[way]!(p)
        for (let i = 0; i < 40 && (await shown(p)); i++) await sleep(20)
        if (await shown(p)) stuck.push(`${how} / ${way}`)
      })
  assert.deepEqual(stuck, [])
  // a second tap closes it too
  await open(tooltip(), async p => {
    await tap(p, 'add')
    await until(p, 'tip', 'tap')
    await tap(p, 'add')
    await until(p, '', 'second tap')
  })
})

test('openOn: one such layer is open at a time, also a manual one, and none closes a layer a click opened', async () => {
  for (const props of [{}, { layer: 'popover-manual' }])
    await open(
      [
        ...cards(props),
        btn('menu', { opens: 'm', command: 'toggle-popover' }),
        layer('m', [btn('m1')], {}, { width: px(60) }),
      ],
      async p => {
        await onto(p, 'one')
        await until(p, 'c1', 'first')
        await onto(p, 'two')
        await until(p, 'c2', 'second, alone')
        await away(p)
        await until(p, '', 'none')
        await click(p, 'menu')
        await until(p, 'm', 'the menu')
        await onto(p, 'two')
        await sleep(400)
        assert.ok((await shown(p)).split(',').includes('m'), 'the menu stays')
      },
    )
})

test('openOn: by touch only the tap opens it, and with scripts off the click works', async () => {
  await open(cards(), async p => {
    const send = (type: string) =>
      p.evaluate(
        `${el('one')}.dispatchEvent(new PointerEvent('${type}', { bubbles: true, pointerType: 'touch' }))`,
      )
    for (const t of ['pointerover', 'pointermove']) await send(t)
    await sleep(400)
    assert.equal(await shown(p), '')
  })
  await open(
    cards(),
    async p => {
      await onto(p, 'one')
      await sleep(400)
      assert.equal(await shown(p), '')
      await click(p, 'one')
      await until(p, 'c1', 'the browser opens it')
    },
    false,
  )
})

/** A menu whose submenu opens on hover, the submenu beside its item. */
const menu = (): Node[] => [
  btn('open', { opens: 'outer', command: 'toggle-popover' }),
  layer(
    'outer',
    [
      btn('m1'),
      hoverBtn('sub', 'inner'),
      {
        ...layer('inner', [btn('s1'), btn('s2'), btn('s3')], {
          keys: 'arrows',
        }),
        style: {
          base: { anchor: { side: 'end', align: 'start' }, width: px(120) },
        },
      } as Node,
      btn('m3'),
      btn('m4'),
    ],
    { keys: 'arrows' },
  ),
]

test('openOn: a submenu opens when the mouse rests on its item, inside its menu; it closes when the mouse goes to another item, a click does not close it, and the keyboard focus does not open it', async () => {
  await open(menu(), async p => {
    await click(p, 'open')
    await until(p, 'outer', 'the menu')
    await press(p, 'ArrowDown')
    await press(p, 'ArrowDown')
    assert.equal(await now(p), 'sub')
    await sleep(400)
    assert.equal(await shown(p), 'outer', 'the focus alone opens no submenu')
    await onto(p, 'sub')
    await until(p, 'outer,inner', 'the submenu')
    await click(p, 'sub')
    await sleep(100)
    assert.equal(await shown(p), 'outer,inner', 'a click leaves it open')
    await onto(p, 's2')
    assert.equal(await now(p), 's2')
    await sleep(500)
    assert.equal(await shown(p), 'outer,inner')
    await onto(p, 'm4')
    await until(p, 'outer', 'another item')
    assert.equal(await now(p), 'm4')
    // by keyboard
    await press(p, 'ArrowUp')
    await press(p, 'ArrowUp')
    await press(p, 'ArrowRight')
    assert.equal(await now(p), 's1')
    await sleep(500)
    assert.equal(await shown(p), 'outer,inner')
    await press(p, 'ArrowLeft')
    assert.equal(await shown(p), 'outer')
    assert.equal(await now(p), 'sub')
  })
})

test('openOn: Escape closes the submenu and leaves its menu, then closes the menu; a mouse that leaves both closes only the submenu', async () => {
  await open(menu(), async p => {
    await click(p, 'open')
    await onto(p, 'sub')
    await until(p, 'outer,inner', 'the submenu')
    await onto(p, 's1')
    await press(p, 'Escape')
    assert.equal(await shown(p), 'outer')
    assert.equal(await now(p), 'sub', 'the lost focus goes to its item')
    await press(p, 'Escape')
    await until(p, '', 'the menu')
    await click(p, 'open')
    await onto(p, 'sub')
    await until(p, 'outer,inner', 'again')
    await onto(p, 's1')
    await away(p)
    await until(p, 'outer', 'the menu a click opened stays')
  })
})

test('openOn: Escape closes the innermost first: a submenu whose markup is beside its menu, then the menu; a state open inside a card, then the card', async () => {
  const beside: Node[] = [
    hoverBtn('open', 'outer'),
    layer('outer', [btn('m1'), hoverBtn('sub', 'inner')], { keys: 'arrows' }),
    {
      ...layer('inner', [btn('s1')], { keys: 'arrows' }),
      style: { base: { anchor: { side: 'end', align: 'start' } } },
    } as Node,
  ]
  for (const mouse of [true, false])
    await open(beside, async p => {
      if (mouse) {
        await onto(p, 'open')
        await until(p, 'outer', 'the menu')
        await onto(p, 'sub')
        await until(p, 'outer,inner', 'the submenu')
        await onto(p, 's1')
      } else {
        await p.tab()
        await press(p, 'ArrowDown')
        await press(p, 'ArrowDown')
        await press(p, 'ArrowRight')
        await until(p, 'outer,inner', 'the submenu by key')
      }
      assert.equal(await now(p), 's1')
      await press(p, 'Escape')
      await until(p, 'outer', 'the submenu alone')
      await sleep(50)
      assert.equal(await now(p), 'sub')
      await press(p, 'Escape')
      await until(p, '', 'then the menu')
    })
  const card = {
    ...layer('c1', [
      btn('more', { label: 'more' }),
      text('mt', 'More words', {
        style: {
          base: { hidden: true },
          when: [{ state: 'more', is: 'on', decl: { hidden: false } }],
        },
      } as Partial<Node>),
    ]),
    state: [{ name: 'more', values: 'on-off', initial: 'off' }],
  } as Node
  card.children![0]!.on = [{ on: 'click', do: { toggle: 'more' } }]
  await open([hoverBtn('one', 'c1'), card], async p => {
    const state = () =>
      p.evaluate<string>(
        `document.querySelector('[data-s-more]').getAttribute('data-s-more')`,
      )
    await p.tab()
    await p.tab()
    assert.equal(await now(p), 'more')
    await press(p, 'Enter')
    assert.equal(await state(), 'on')
    await press(p, 'Escape')
    assert.deepEqual([await state(), await shown(p)], ['off', 'c1'])
    await press(p, 'Escape')
    assert.equal(await shown(p), '')
    assert.equal(await now(p), 'one')
  })
})

test('openOn: an event a page sends to the document itself is passed over', async () => {
  await open(cards(), async p => {
    await p.evaluate(
      `['pointerover', 'pointermove', 'pointerdown', 'click', 'focusin', 'focusout', 'keydown'].forEach(t => document.dispatchEvent(new Event(t, { bubbles: true })))`,
    )
    await onto(p, 'one')
    await until(p, 'c1', 'and it works on')
  })
})

test('openOn: a tooltip closes when the mouse leaves its button in the instant after a quick click, before the script has seen it open', async () => {
  await open(tooltip(), async p => {
    // in one task: onto the button, the click, and off again
    await p.evaluate(
      `(b => { const move = (x, n) => x.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse', clientX: n, clientY: n })); move(b, 5); b.click(); move(document.body, 500) })(${el('add')})`,
    )
    assert.equal(await shown(p), 'tip')
    await until(p, '', 'it closes')
  })
})

test('openOn: Escape from inside a manual layer closes the layer before a state that is open around it, and after one that is open inside it', async () => {
  const nodes = tooltip()
  const tip = nodes[0]!.children![2]!
  tip.children = [
    { ...btn('in'), on: [{ on: 'click', do: { toggle: 'more' } }] } as Node,
  ]
  tip.state = [{ name: 'more', values: 'on-off', initial: 'off' }]
  await open(nodes, async p => {
    const states = async () => [
      await p.evaluate(
        `document.querySelector('[data-s-more]').getAttribute('data-s-more')`,
      ),
      await shown(p),
      await p.evaluate(
        `document.querySelector('[data-s-added]').getAttribute('data-s-added')`,
      ),
    ]
    await click(p, 'add')
    await until(p, 'tip', 'open')
    // the script follows the layer one timer after the click; driven input can overtake it, a person's cannot
    await p.evaluate('new Promise(r => setTimeout(r, 1))')
    await click(p, 'in')
    assert.deepEqual(await states(), ['on', 'tip', 'on'])
    await press(p, 'Escape')
    assert.deepEqual(await states(), ['off', 'tip', 'on'])
    await press(p, 'Escape')
    assert.deepEqual(await states(), ['off', '', 'on'])
    assert.equal(await now(p), 'add')
    await press(p, 'Escape')
    assert.deepEqual(await states(), ['off', '', 'off'])
  })
})

test('a link shows its card on hover and on keyboard focus; its click goes to its page, Tab reaches the card and Escape closes it', async () => {
  const kids = [
    btn('first'),
    btn('go', {
      opens: 'c1',
      openOn: 'hover',
      link: { url: '#there' },
    }),
    layer('c1', [text('t1', 'Card one'), btn('in1')]),
    text('there', 'There', {
      props: { level: 'h2', anchor: 'there', runs: [{ text: 'There' }] },
    } as never),
  ]
  await open(kids, async p => {
    await onto(p, 'go')
    await sleep(500)
    assert.equal(await shown(p), 'c1')
    // it stands against its link
    const [card, link] = await p.evaluate<[number, number]>(
      `[document.querySelector(':popover-open').getBoundingClientRect().left, ${el('go')}.getBoundingClientRect().left]`,
    )
    assert.ok(Math.abs(card - link) < 1, `${card} ${link}`)
    await click(p, 'go')
    assert.equal(await p.evaluate('location.hash'), '#w-there')
    await away(p)
    await sleep(700)
    assert.equal(await shown(p), '')
    // the jump made the heading the start of the next Tab, and nothing follows it: Chrome 159 and later leave the page there first
    await p.evaluate(`${el('first')}.focus()`)
    await p.tab()
    await sleep(100)
    assert.equal(await shown(p), 'c1')
    await p.tab()
    assert.equal(
      await p.evaluate('document.activeElement.textContent.trim()'),
      'in1',
    )
    await press(p, 'Escape')
    assert.equal(await shown(p), '')
    assert.equal(
      await p.evaluate('document.activeElement.textContent.trim()'),
      'go',
    )
  })
  // with scripts off the link is a link
  await open(
    kids,
    async p => {
      await click(p, 'go')
      assert.equal(await shown(p), '')
    },
    false,
  )
})

test('a layer that a link inside the hover card of a link opens keeps the card open, wherever its markup is', async () => {
  const link = (id: string, opens: string) =>
    btn(id, { opens, openOn: 'hover', link: { url: 'https://example.org' } })
  await open(
    [
      link('go', 'c1'),
      layer('c1', [text('t1', 'Card one'), link('more', 'c2')]),
      layer('c2', [text('t2', 'Card two')]),
    ],
    async p => {
      await onto(p, 'go')
      await until(p, 'c1', 'the card')
      await onto(p, 'more')
      await until(p, 'c1,c2', 'the layer opened from it')
      const [x, y] = await at(p, `document.getElementById('w-c2')`)
      await p.pointer(x, y)
      await sleep(700)
      assert.equal(await shown(p), 'c1,c2')
      await away(p)
      await until(p, '', 'both close')
    },
  )
})
