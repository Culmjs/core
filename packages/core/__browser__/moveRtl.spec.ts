import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import test, { type TestContext } from 'node:test'
import { compilePage, type Node, type SiteDocument } from '../src/index.ts'
import { node, sampleRegistry, siteWith, text } from '../__tests__/kit.ts'
import { openBrowser } from '../../tools/src/measure/browser.ts'

const px = (n: number) => ({ n, unit: 'px' }) as const
const pct = (n: number) => ({ n, unit: '%' }) as const

async function open(t: TestContext, nodes: Node[], rtl: boolean) {
  const page = compilePage(
    siteWith(nodes, {
      languages: [{ code: rtl ? 'fa' : 'en', ...(rtl && { dir: 'rtl' }) }],
    } as Partial<SiteDocument>),
    'home',
    { registry: sampleRegistry() },
  )
  assert.ok(page.ok, JSON.stringify(!page.ok && page.problems))
  const files = new Map(
    (page.assets ?? []).map(a => [`/${a.path}` as string, a.content] as const),
  )
  const server = createServer((req, res) => {
    const js = files.get(req.url!)
    res
      .setHeader('content-type', js ? 'text/javascript' : 'text/html')
      .end(js ?? page.html)
  })
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
  const b = await openBrowser()
  assert.ok(b.ok, JSON.stringify(b))
  t.after(async () => {
    await b.browser.close()
    server.close()
    server.closeAllConnections()
  })
  const p = await b.browser.newPage()
  await p.unblock()
  await p.setViewport(1000, 700)
  const { port } = server.address() as AddressInfo
  assert.ok((await p.goto(`http://127.0.0.1:${port}/`, 15000)).ok)
  /** How far the block's left edge is from its frame's left edge, and its right edge from the frame's right. */
  const sides = () =>
    p.evaluate<[number, number]>(
      `(()=>{const m=[...document.querySelectorAll('main *')].find(e=>e.children.length===0&&e.textContent==='B').parentElement;const f=m.parentElement.getBoundingClientRect(),r=m.getBoundingClientRect();return [r.left-f.left,f.right-r.right].map(x=>Math.round(x*10)/10)})()`,
    )
  return { p, sides }
}
/** A 300 px frame with one 40 px block in it. */
const framed = (style: object, more: object = {}): Node[] => [
  {
    ...node('f', 'column', [
      {
        ...node('b', 'column', [text('w', 'B')]),
        ...more,
        style: {
          ...style,
          base: {
            width: px(40),
            height: px(40),
            ...(style as { base?: object }).base,
          },
        },
      } as Node,
    ]),
    style: {
      base: { position: 'relative', width: px(300), height: px(100) },
    },
  } as Node,
]

const turned: [string, object, object?][] = [
  ['a plain block', { base: { move: { x: px(12), y: px(0) } } }],
  [
    'a badge half outside the end',
    { base: { move: { x: pct(50), y: pct(-50) } } },
    { placement: { mode: 'front', from: 'end', x: 0, y: 0 } },
  ],
  [
    'a block centred on a placement',
    { base: { move: { x: pct(-50), y: px(0) } } },
    { placement: { mode: 'front', x: 140, y: 20 } },
  ],
  ['a width layer', { tablet: { move: { x: px(20), y: px(0) } } }],
]
test('a move goes the other way on a right-to-left page', async t => {
  for (const [name, style, more] of turned) {
    // `tablet` holds up to 1,024 px, so the 1,000 px window reads it
    const [l, r] = await (await open(t, framed(style, more), false)).sides()
    assert.notEqual(l, r, name)
    assert.deepEqual(
      await (await open(t, framed(style, more), true)).sides(),
      [r, l],
      name,
    )
  }
})

test('a move stays as written beside an inset left or right, and with physical', async t => {
  const inset = (left: object, x: object) => ({
    base: {
      position: 'absolute',
      inset: { left, top: px(10) },
      move: { x, y: px(0) },
    },
  })
  for (const style of [
    inset(pct(50), pct(-50)),
    inset(px(35), px(10)),
    // the inset of one layer holds the move of another
    {
      base: { position: 'absolute', inset: { left: px(35), top: px(10) } },
      tablet: { move: { x: px(10), y: px(0) } },
    },
  ])
    assert.deepEqual(
      await (await open(t, framed(style), true)).sides(),
      await (await open(t, framed(style), false)).sides(),
      JSON.stringify(style),
    )
  const plain = await (await open(t, framed({}), true)).sides()
  const kept = await (
    await open(
      t,
      framed({ base: { move: { x: px(12), y: px(0), physical: true } } }),
      true,
    )
  ).sides()
  assert.deepEqual(kept, [plain[0] + 12, plain[1] - 12])
})

test('a motion comes from the other side on a right-to-left page, in CSS and on the timeline', async t => {
  const step = (from: object, to: object) => ({
    target: 'self',
    from,
    to,
    durationMs: 1000,
    ease: 'linear',
  })
  const one = [step({ xPx: 100 }, { xPx: 0 })]
  const two = [...one, step({ xPercent: 50 }, { xPercent: 0 })]
  const start = async (steps: object[], rtl: boolean, more: object = {}) => {
    const r = await open(
      t,
      framed({}, { motion: { trigger: 'load', steps, ...more } }),
      rtl,
    )
    await r.p.evaluate(
      `new Promise(ok=>{let n=0;const f=()=>document.getAnimations().length||n++>200?ok(0):requestAnimationFrame(f);f()})`,
    )
    await r.p.evaluate(
      `document.getAnimations().forEach(a=>{a.pause();a.currentTime=0})`,
    )
    const [left] = await r.sides()
    await r.p.evaluate(
      `document.getAnimations().forEach(a=>{a.currentTime=999.99})`,
    )
    return Math.round(left - (await r.sides())[0])
  }
  for (const steps of [one, two]) {
    assert.equal(await start(steps, false), 100)
    assert.equal(await start(steps, true), -100)
    assert.equal(await start(steps, true, { physical: true }), 100)
  }
})

test('an inset and a fade take start and end, which follow the page, and a move beside them does too', async t => {
  const held = (inset: object, more: object = {}) =>
    framed({ base: { position: 'absolute', inset, ...more } })
  for (const nodes of [
    held({ start: px(20), top: px(10) }),
    held({ end: pct(10) }),
    held({ start: px(20) }, { move: { x: px(-12), y: px(0) } }),
  ]) {
    const [l, r] = await (await open(t, nodes, false)).sides()
    assert.notEqual(l, r)
    assert.deepEqual(await (await open(t, nodes, true)).sides(), [r, l])
  }
  // a width layer may name the other pair: the last one wins for its side
  const both = framed({
    base: { position: 'absolute', inset: { start: px(20) } },
    tablet: { inset: { left: px(50) } },
  })
  assert.equal((await (await open(t, both, false)).sides())[0], 50)
  for (const [edge, ltr, rtl] of [
    ['start', 'to right', 'to left'],
    ['end', 'to left', 'to right'],
  ] as const)
    for (const [dir, want] of [
      [false, ltr],
      [true, rtl],
    ] as const) {
      const { p } = await open(t, framed({ base: { fade: edge } }), dir)
      const got = await p.evaluate<string>(
        `[...document.querySelectorAll('main *')].map(e=>getComputedStyle(e).maskImage).find(m=>m!=='none')`,
      )
      assert.ok(got.includes(want), `${edge} ${dir}: ${got}`)
    }
})

test('a sheet at the end edge comes from outside the page on both kinds of page', async t => {
  const sheet = {
    ...node('sh', 'column', [text('w', 'B')]),
    props: { layer: 'dialog', closedBy: 'any', labelledBy: 'w' },
    style: {
      base: {
        place: 'end',
        width: px(260),
        height: { n: 100, unit: 'vh' },
        margin: 0,
        move: { x: pct(100), y: px(0) },
        transition: {
          what: 'transform',
          ms: 2000,
          ease: 'linear',
          opening: true,
        },
      },
      open: { move: { x: px(0), y: px(0) } },
    },
  } as Node
  const opener = {
    ...node('op', 'button'),
    props: { label: 'Open', opens: 'sh', command: 'show-modal' },
  } as Node
  for (const rtl of [false, true]) {
    const { p } = await open(t, [opener, sheet], rtl)
    const left = await p.evaluate<number>(
      `(async()=>{document.querySelector('main button').click();await new Promise(r=>setTimeout(r,100));const d=document.querySelector('dialog');d.getAnimations().forEach(a=>{a.pause();a.currentTime=500});return d.getBoundingClientRect().left})()`,
    )
    // a quarter of the way in: 195 of its 260 px are still outside its own edge
    assert.ok(
      Math.abs(left - (rtl ? -195 : 1000 - 65)) < 2,
      `${rtl ? 'rtl' : 'ltr'}: ${left}`,
    )
  }
})

test('the steps of a motion turn together, and a block held by an inset keeps the motion as written', async t => {
  const step = (target: unknown, from: object, to: object) => ({
    target,
    from,
    to,
    durationMs: 500,
    ease: 'linear',
  })
  const frame = (steps: object[], held: object, more: object = {}): Node[] => {
    const [f] = framed({})
    const sibling = {
      ...node('c', 'column', [text('v', 'C')]),
      style: { base: { width: px(40), height: px(40), ...held } },
    } as Node
    return [
      {
        ...f!,
        children: [...f!.children!, sibling],
        motion: { trigger: 'load', steps, ...more },
      } as Node,
    ]
  }
  const lefts = async (nodes: Node[], rtl: boolean) => {
    const { p, sides } = await open(t, nodes, rtl)
    await p.evaluate(
      `new Promise(ok=>{let n=0;const f=()=>document.getAnimations().length||n++>200?ok(0):requestAnimationFrame(f);f()})`,
    )
    const out: number[] = []
    for (const at of [0, 499.9, 500.1, 999.9]) {
      await p.evaluate(
        `document.getAnimations().forEach(a=>{a.pause();a.currentTime=${at}})`,
      )
      out.push(Math.round((await sides())[0]))
    }
    return out.map(x => x - out[0]!)
  }
  const there = [
    step({ id: 'b' }, { xPx: 0 }, { xPx: 100 }),
    step('children', { xPx: 100 }, { xPx: 0 }),
  ]
  const inset = { position: 'relative', inset: { left: px(4) } }
  assert.deepEqual(await lefts(frame(there, {}), true), [0, -100, -100, 0])
  // no jump between the steps, whichever child the inset holds
  assert.deepEqual(await lefts(frame(there, inset), true), [0, 100, 100, 0])
  // a held block that only moves up and down holds nothing back
  assert.deepEqual(
    await lefts(
      frame(
        [
          step({ id: 'b' }, { xPx: 0 }, { xPx: 100 }),
          step({ id: 'c' }, { yPx: 9 }, { yPx: 0 }),
        ],
        inset,
      ),
      true,
    ),
    [0, -100, -100, -100],
  )
})

test('an inset with left and right together turns its move, since the page picks the side', async t => {
  const nodes = framed({
    base: {
      position: 'absolute',
      inset: { left: px(0), right: px(0) },
      move: { x: px(12), y: px(0) },
    },
  })
  const [l, r] = await (await open(t, nodes, false)).sides()
  assert.deepEqual([l, r], [12, 248])
  assert.deepEqual(await (await open(t, nodes, true)).sides(), [r, l])
})

test('a motion on the timeline script turns xPx and xPercent, at its start and at its end', async t => {
  const at = async (from: object, to: object, rtl: boolean) => {
    const { p, sides } = await open(
      t,
      framed(
        {},
        {
          motion: {
            trigger: 'load',
            repeat: 'loop',
            steps: [
              { target: 'self', from, to, durationMs: 1000, ease: 'linear' },
            ],
          },
        },
      ),
      rtl,
    )
    assert.ok(
      await p.evaluate<boolean>(
        `!!document.querySelector('[data-culm-motion]')`,
      ),
      'it runs on the script',
    )
    await p.evaluate(
      `new Promise(ok=>{let n=0;const f=()=>document.getAnimations().length||n++>200?ok(0):requestAnimationFrame(f);f()})`,
    )
    const rest = rtl ? 260 : 0
    const out: number[] = []
    for (const time of [0, 999.9]) {
      await p.evaluate(
        `document.getAnimations().forEach(a=>{a.pause();a.currentTime=${time}})`,
      )
      out.push(Math.round((await sides())[0]) - rest)
    }
    return out
  }
  for (const [from, to, want] of [
    [{ xPx: 100 }, { xPx: 30 }, [100, 30]],
    // of its own 40 px
    [{ xPercent: 50 }, { xPercent: 100 }, [20, 40]],
  ] as const) {
    assert.deepEqual(await at(from, to, false), want)
    assert.deepEqual(
      await at(from, to, true),
      want.map(x => -x),
    )
  }
})

test('a pointer-x motion is the same page for page in both directions', () => {
  const css = (rtl: boolean, trigger: string) => {
    const page = compilePage(
      siteWith(
        framed(
          {},
          {
            motion: {
              trigger,
              steps: [
                {
                  target: 'self',
                  from: { xPx: 37 },
                  to: { xPx: 0 },
                  durationMs: 500,
                },
              ],
            },
          },
        ),
        {
          languages: [{ code: rtl ? 'fa' : 'en', ...(rtl && { dir: 'rtl' }) }],
        } as Partial<SiteDocument>,
      ),
      'home',
      { registry: sampleRegistry() },
    )
    assert.ok(page.ok, JSON.stringify(!page.ok && page.problems))
    return page.html + (page.assets ?? []).map(a => a.content).join('')
  }
  assert.ok(!css(true, 'pointer-x').includes('-37px'))
  assert.ok(css(true, 'pointer-x').includes('37px'))
  assert.ok(css(true, 'load').includes('-37px'))
})
