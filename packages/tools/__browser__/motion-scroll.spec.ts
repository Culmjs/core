import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import test, { after, before } from 'node:test'
import { compilePage, type Motion, type Node } from '@culmjs/core'
import {
  node,
  sampleRegistry,
  siteWith,
  text,
} from '../../core/__tests__/kit.ts'
import { openBrowser, type Browser, type Page } from '../src/measure/browser.ts'

let browser: Browser
before(async () => {
  const r = await openBrowser()
  assert.ok(r.ok, JSON.stringify(r))
  browser = r.browser
})
after(() => browser?.close())

const tall = (id: string, px: number, children: Node[] = []): Node => ({
  ...node(id, 'column', children),
  style: { base: { height: { n: px, unit: 'px' }, width: 'fill' } },
})
const tick = `new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(r))))`
const at = (id: string) => `document.querySelector('[data-id="${id}"]')`

async function open(
  nodes: Node[],
  run: (p: Page) => Promise<void>,
  { css = '', reduced = false } = {},
) {
  const c = compilePage(siteWith(nodes), 'home', {
    registry: sampleRegistry(),
    mode: 'measure',
  })
  assert.ok(c.ok, JSON.stringify(c.problems))
  assert.deepEqual(c.problems, [])
  const server = createServer((_, res) =>
    res
      .setHeader('content-type', 'text/html')
      .end(c.html.replace('</head>', () => `<style>${css}</style></head>`)),
  )
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
  const p = await browser.newPage()
  try {
    await p.unblock()
    await p.setViewport(1200, 800)
    await p.setReducedMotion(reduced)
    const { port } = server.address() as AddressInfo
    assert.ok((await p.goto(`http://127.0.0.1:${port}`, 15000)).ok)
    await p.evaluate(tick)
    await run(p)
    assert.deepEqual(p.errors, [])
  } finally {
    await p.close()
    server.close()
    server.closeAllConnections()
  }
}

test('a pinned scene keeps the visitor where they are through a resize', async () => {
  const pin: Node = {
    ...node('pin', 'box', [
      {
        ...node('stage', 'column', [
          text('words', 'Words that wrap on a narrow window. '.repeat(20)),
          tall('bar', 10),
        ]),
        style: { base: { minHeight: { n: 100, unit: 'vh' } } },
      },
    ]),
    style: { base: { width: 'fill' } },
    motion: {
      trigger: 'scroll',
      pinPx: 2000,
      steps: [
        {
          target: { id: 'bar' },
          from: { scaleX: 0 },
          to: { scaleX: 1 },
          durationMs: 100,
        },
      ],
    },
  }
  await open([tall('lead', 1000), pin, tall('rest', 2000)], async p => {
    const where = () =>
      p.evaluate<{ pin: number; stage: number; bar: string; rest: number }>(
        `(()=>{const y=e=>Math.round(e.getBoundingClientRect().top);return {pin:y(${at('pin')}),stage:y(${at('stage')}),bar:getComputedStyle(${at('bar')}).scale,rest:y(${at('rest')})}})()`,
      )
    const seen: unknown[] = []
    for (const [scroll, sizes] of [
      // half way through the pin, then past the scene (at one height: a block above that grows is the browser's to follow), then before it
      [
        2000,
        [
          [1190, 800],
          [1190, 740],
          [500, 900],
          [1200, 800],
        ],
      ],
      [
        3900,
        [
          [1190, 800],
          [900, 800],
          [1200, 800],
        ],
      ],
      [
        600,
        [
          [1190, 800],
          [1200, 700],
          [1200, 800],
        ],
      ],
    ] as const) {
      await p.evaluate(`scrollTo(0,${scroll})`)
      await p.evaluate(tick)
      const before = await where()
      for (const [w, h] of sizes) {
        await p.setViewport(w, h)
        await p.evaluate(tick)
        await p.evaluate(tick)
        const now = await where()
        seen.push([scroll, w, h, before, now])
        const past = scroll === 3900
        assert.ok(
          Math.abs(past ? now.rest - before.rest : now.pin - before.pin) <= 1,
          JSON.stringify(seen.at(-1)),
        )
        if (scroll === 2000) {
          assert.ok(Math.abs(now.stage) <= 1, JSON.stringify(now))
          assert.ok(Math.abs(parseFloat(now.bar) - 0.5) < 0.01, now.bar)
        }
      }
    }
  })
})

const words = 'Words that wrap on a narrow window. '
const scene = (id: string): Node => ({
  ...node(id, 'box', [
    {
      ...node(id + 'stage', 'column', [text(id + 'words', words.repeat(9))]),
      style: { base: { minHeight: { n: 100, unit: 'vh' } } },
    },
  ]),
  style: { base: { width: 'fill' } },
  motion: {
    trigger: 'scroll',
    pinPx: 2000,
    steps: [{ ...fade(id + 'words') }],
  },
})

test('a pinned scene keeps its place when the text above it wraps again', async () => {
  await open(
    [
      text('above', words.repeat(130)),
      scene('one'),
      scene('two'),
      tall('rest', 2000),
    ],
    async p => {
      const top = (id: string) =>
        p.evaluate<number>(`${at(id)}.getBoundingClientRect().top`)
      for (const id of ['one', 'two']) {
        await p.setViewport(1200, 800)
        await p.evaluate(tick)
        await p.evaluate(`scrollBy(0,${await top(id)}+700)`)
        await p.evaluate(tick)
        for (const [w, h] of [
          [420, 800],
          [844, 390],
          [390, 844],
          [1200, 800],
        ] as const) {
          await p.setViewport(w, h)
          await p.evaluate(tick)
          await p.evaluate(tick)
          const now = await top(id)
          assert.ok(Math.abs(now + 700) <= 1, `${id} ${w}x${h}: ${now}`)
          // the browser may anchor to what is in the scene again
          assert.equal(await p.evaluate(`${at(id)}.style.overflowAnchor`), '')
        }
      }
      // a visitor's own scroll between two resizes counts
      await p.evaluate('scrollBy(0,-300)')
      await p.evaluate(tick)
      await p.setViewport(500, 800)
      await p.evaluate(tick)
      assert.ok(Math.abs((await top('two')) + 400) <= 1)
    },
  )
})

test('a resize while the visitor scrolls in a pinned scene does not take the scroll back', async () => {
  await open(
    [tall('lead', 1000), scene('one'), tall('rest', 2000)],
    async p => {
      const y = () => p.evaluate<number>('scrollY')
      for (const [from, by] of [
        [1300, 40],
        [2500, -40],
      ] as const) {
        let height = 800
        await p.setViewport(390, height)
        await p.evaluate(tick)
        await p.evaluate(`scrollTo(0,${from})`)
        await p.evaluate(tick)
        await p.evaluate(
          `void(window.log=[],window.onscroll=()=>log.push(Math.round(scrollY)))`,
        )
        // a phone's toolbar goes away, or comes back, during the scroll
        for (let i = 0; i < 20; i++) {
          await p.wheel(200, 300, by)
          if (i < 14) await p.setViewport(390, (height += by / 10))
          await p.evaluate(`new Promise(r=>setTimeout(r,16))`)
        }
        const want = from + 20 * by
        for (let i = 0; i < 40 && Math.abs((await y()) - want) > 1; i++)
          await p.evaluate(`new Promise(r=>setTimeout(r,50))`)
        assert.ok(
          Math.abs((await y()) - want) <= 1,
          `${from}: ${await y()} ${await p.evaluate('log.join()')}`,
        )
      }
      // a jump to the top under way is not stopped either
      await p.evaluate(`scrollTo({top:0,behavior:'smooth'})`)
      for (let i = 0; i < 7; i++) {
        await p.setViewport(390, 740 + i * 4)
        await p.evaluate(`new Promise(r=>setTimeout(r,30))`)
      }
      for (let i = 0; i < 60 && (await y()) > 0; i++)
        await p.evaluate(`new Promise(r=>setTimeout(r,50))`)
      assert.equal(await y(), 0)
      await p.evaluate('scrollTo(0,2000)')
      await p.evaluate(tick)
      // the same in one frame, whatever the clock of the browser does
      for (const by of [40, -40]) {
        const before = await y()
        await p.evaluate(
          `(scrollBy(0,${by}),dispatchEvent(new Event('resize')))`,
        )
        await p.evaluate(tick)
        assert.ok(Math.abs((await y()) - before - by) <= 1, String(await y()))
      }
    },
  )
})

test('a page that a pin moves as its room comes back is put back by just that move', async () => {
  await open(
    [tall('lead', 1000), scene('one'), tall('rest', 2000)],
    async p => {
      await p.setViewport(390, 832)
      // a browser may follow the block below the scene: the page then moves by the room of the pin
      await p.evaluate(`void(()=>{
        const animate=Element.prototype.animate;
        window.moves=0;
        Element.prototype.animate=function(frames,o){
          const a=animate.call(this,frames,o);
          if(window.follow&&JSON.stringify(frames).includes('paddingBottom')){
            follow=false;moves++;
            this.getBoundingClientRect();
            scrollBy({top:2000,behavior:'instant'});
          }
          return a}
      })()`)
      for (const from of [1100, 1700, 2500, 2900]) {
        await p.evaluate(`scrollTo(0,${from})`)
        await p.evaluate(tick)
        await p.evaluate(`(follow=true,dispatchEvent(new Event('resize')))`)
        await p.evaluate(tick)
        const now = await p.evaluate<number>('scrollY')
        assert.ok(Math.abs(now - from) <= 1, `${from}: ${now}`)
      }
      assert.equal(await p.evaluate('moves'), 4)
    },
  )
})

test('pinned scenes keep their place through a resize on a page that scrolls smoothly', async () => {
  await open(
    [
      text('above', words.repeat(130)),
      scene('one'),
      scene('two'),
      tall('rest', 2000),
    ],
    async p => {
      const top = (id: string) =>
        p.evaluate<number>(`${at(id)}.getBoundingClientRect().top`)
      for (const id of ['one', 'two']) {
        await p.evaluate(
          `scrollBy({top:${await top(id)}+1000,behavior:'instant'})`,
        )
        await p.evaluate(tick)
        for (const w of [420, 1200]) {
          await p.setViewport(w, 800)
          await p.evaluate(tick)
          // long enough for a scroll that moves
          await p.evaluate(`new Promise(r=>setTimeout(r,900))`)
          const now = await top(id)
          assert.ok(Math.abs(now + 1000) <= 1, `${id} ${w}: ${now}`)
        }
      }
    },
    { css: 'html{scroll-behavior:smooth}' },
  )
})

const fade = (id: string) => ({
  target: { id },
  from: { opacity: 0 },
  to: { opacity: 1 },
  durationMs: 100,
})
const opacity = (...ids: string[]) =>
  `[${ids.map(id => `+getComputedStyle(${at(id)}).opacity`)}]`

for (const [name, motion] of [
  ['native', { steps: [fade('a')] }],
  ['timeline', { steps: [fade('a'), { ...fade('b'), with: 'previous' }] }],
] as const)
  test(`a scroll motion starts and ends where its range says (${name})`, async () => {
    const box: Node = {
      ...tall('box', 200, [text('a', 'A'), text('b', 'B')]),
      motion: {
        trigger: 'scroll',
        startPercent: 20,
        endPercent: 50,
        ...motion,
      } as unknown as Motion,
    }
    await open([tall('lead', 1200), box, tall('rest', 2000)], async p => {
      if (
        name === 'native' &&
        !(await p.evaluate(`CSS.supports('animation-timeline:view()')`))
      )
        return
      // the pass is 1000 px long: the window and the block
      for (const [pass, want] of [
        [0.1, 0],
        [0.2, 0],
        [0.35, 0.5],
        [0.5, 1],
        [0.9, 1],
      ] as const) {
        await p.evaluate(`scrollTo(0,${400 + pass * 1000})`)
        await p.evaluate(tick)
        const got = await p.evaluate<number[]>(opacity('a', 'b'))
        assert.ok(Math.abs(got[0]! - want) < 0.02, JSON.stringify([pass, got]))
        if (name === 'timeline') assert.equal(got[1], got[0])
      }
    })
  })

test('steps with "previous" share a clock, in a pinned scene and beside split text', async () => {
  const box: Node = {
    ...node('box', 'column', [text('a', 'A'), text('b', 'B'), text('c', 'C')]),
    motion: {
      trigger: 'load',
      steps: [
        { ...fade('a'), durationMs: 1000 },
        { ...fade('b'), with: 'previous', delayMs: 500 },
        { ...fade('c'), durationMs: 400 },
      ],
    },
  }
  const words: Node = {
    ...text('title', 'One two three'),
    motion: {
      trigger: 'load',
      steps: [
        {
          target: 'words',
          mask: true,
          from: { yPx: 20 },
          to: { yPx: 0 },
          durationMs: 400,
          staggerMs: 100,
        },
        { ...fade('x'), target: 'self', with: 'previous', delayMs: 100 },
        {
          target: 'words',
          from: { opacity: 1 },
          to: { opacity: 0.5 },
          durationMs: 100,
        },
      ],
    },
  }
  await open([box, words], async p => {
    const seek = (ms: number) =>
      p.evaluate(
        `document.getAnimations().forEach(a=>{a.pause();a.currentTime=${ms}})`,
      )
    for (const [ms, want] of [
      [250, [0.25, 0, 0]],
      [500, [0.5, 0, 0]],
      [550, [0.55, 0.5, 0]],
      [900, [0.9, 1, 0]],
      [1200, [1, 1, 0.5]],
    ] as const) {
      await seek(ms)
      const got = await p.evaluate<number[]>(opacity('a', 'b', 'c'))
      want.forEach((v, i) =>
        assert.ok(Math.abs(got[i]! - v) < 0.01, JSON.stringify([ms, got])),
      )
    }
    // the words end at 200 + 400: the last step waits for them, not for the shorter fade
    const read = () =>
      p.evaluate<{ self: number; word: number; mask: string }>(
        `(()=>{const t=${at('title')},w=[...t.querySelectorAll('.cm-run [class=cm-frag]')];return {self:+getComputedStyle(t).opacity,word:+getComputedStyle(w[0]).opacity,mask:getComputedStyle(w[0].parentElement).overflowY}})()`,
      )
    await seek(50)
    assert.deepEqual(await read(), { self: 0, word: 1, mask: 'hidden' })
    await seek(150)
    assert.deepEqual(await read(), { self: 0.5, word: 1, mask: 'hidden' })
    await seek(550)
    assert.deepEqual(await read(), { self: 1, word: 1, mask: 'hidden' })
    await seek(650)
    assert.deepEqual(await read(), { self: 1, word: 0.75, mask: 'visible' })
  })
})

test('letters of a scaled text are split and stay where they were; a text that cannot be split says so', async () => {
  const letters = (id: string, words: string, scale: number): Node => ({
    ...text(id, words),
    style: { base: { scale } },
    motion: {
      trigger: 'load',
      steps: [
        {
          target: 'letters',
          from: { opacity: 1 },
          to: { opacity: 1 },
          durationMs: 100,
        },
      ],
    },
  })
  const nodes = [
    letters('latin', 'Slack Water', 1.45),
    letters('small', 'Slack Water', 0.5),
    // joined letters are never taken apart
    letters('joined', 'مرحبا', 1),
  ]
  const places = (id: string) => `(()=>{
    const out=[],r=document.createRange(),w=document.createTreeWalker(${at(id)},4);
    for(let n;(n=w.nextNode());)for(let i=0;i<n.data.length;i++)if(n.data[i].trim()){r.setStart(n,i);r.setEnd(n,i+1);const b=r.getBoundingClientRect();out.push(b.x,b.y)}
    return out})()`
  // a font that kerns strongly, so that every letter needs a margin of its own
  const css = `[data-id]{font:120px/1.2 'Times New Roman'!important}`
  const ids = ['latin', 'small'],
    whole: Record<string, number[]> = {}
  await open(
    nodes,
    async p => {
      for (const id of ids) whole[id] = await p.evaluate<number[]>(places(id))
    },
    { css, reduced: true },
  )
  await open(
    nodes,
    async p => {
      for (const id of ids) {
        assert.equal(
          await p.evaluate(`${at(id)}.querySelectorAll('.cm-run').length`),
          1,
          id,
        )
        const split = await p.evaluate<number[]>(places(id))
        assert.equal(split.length, whole[id]!.length)
        split.forEach((v, i) =>
          assert.ok(Math.abs(v - whole[id]![i]!) <= 1.5, `${id} ${i}: ${v}`),
        )
      }
      assert.deepEqual(
        await p.evaluate(
          `[...document.querySelectorAll('[data-cm-refused]')].map(e=>e.dataset.id)`,
        ),
        ['joined'],
      )
    },
    { css },
  )
})
