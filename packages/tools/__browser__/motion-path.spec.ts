import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import {
  compilePage,
  type Motion,
  type Node,
  type SiteDocument,
  type Step,
} from '@culmjs/core'
import {
  node,
  sampleRegistry,
  siteWith,
  text,
} from '../../core/__tests__/kit.ts'
import { openBrowser, type Browser, type Page } from '../src/measure/browser.ts'

let browser: Browser
before(async () => {
  const b = await openBrowser()
  assert.ok(b.ok, JSON.stringify(b))
  browser = b.browser
})
after(() => browser?.close())

const HELP = `var tick=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(r))));
var until=async f=>{for(let i=0;i<400&&!f();i++)await tick();return f()};
var get=id=>document.querySelector('[data-id="'+id+'"]');
var box=id=>{const r=get(id).getBoundingClientRect();return{left:r.left,right:r.right,x:r.x+r.width/2,y:r.y+r.height/2}};
var line=(id,at)=>{const g=get(id).querySelector('path'),p=g.getPointAtLength(g.getTotalLength()*at).matrixTransform(g.getScreenCTM());return{x:p.x,y:p.y}};`

/** A measured page (it names its blocks), with the scripts the live page gets for the same document. */
async function open(
  nodes: Node[],
  width: number,
  run: (p: Page) => Promise<void>,
  more: Partial<SiteDocument> = {},
  hash = '',
  reduce = false,
) {
  const of = (mode: 'measure' | 'live') => {
    const c = compilePage({ ...siteWith(nodes), ...more }, 'home', {
      registry: sampleRegistry(),
      mode,
    })
    assert.ok(c.ok, JSON.stringify(c.problems))
    return c
  }
  const { html } = of('measure')
  const scripts = of('live').scripts.map(s => s.code)
  const p = await browser.newPage()
  try {
    await p.answer(async url =>
      url.split('#')[0] === 'https://site.culm.invalid/'
        ? {
            type: 'text/html',
            // a page that measures has its names in `data-id`; an address needs an `id`
            body: html.replace(/data-id="(room\d)"/g, '$& id="$1"'),
          }
        : { type: 'image/x-icon', body: '' },
    )
    await p.setReducedMotion(reduce)
    await p.setViewport(width, 800)
    assert.ok((await p.goto('https://site.culm.invalid/' + hash, 30000)).ok)
    await p.evaluate(`(()=>{${scripts.join('\n;')}})()`)
    await p.evaluate(HELP + 'void 0')
    await run(p)
    assert.deepEqual(p.errors, [])
  } finally {
    await p.close()
  }
}
const near = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  assert.ok(
    Math.abs(a.x - b.x) < 1.5 && Math.abs(a.y - b.y) < 1.5,
    JSON.stringify([a, b]),
  )
const px = (n: number) => ({ n, unit: 'px' as const })

const swash = (stroke = true): Node => ({
  ...node('swash', 'shape'),
  props: {
    geometry: {
      type: 'path',
      view: [240, 40],
      d: 'M4 30 Q60 4 120 22 T236 12',
    },
    fill: 'none',
    ...(stroke && { stroke: { color: 'brand', width: 3 } }),
  },
  style: { base: { width: 'fill', height: px(100) } },
})
const dot = (id: string): Node => ({
  ...node(id, 'box', []),
  style: { base: { width: px(20), height: px(20), bg: 'brand' } },
})
const along = (id: string, more: Partial<Step> = {}): Step => ({
  target: { id },
  path: 'swash',
  from: { along: 0 },
  to: { along: 1 },
  durationMs: 1000,
  ...more,
})
const flight = (motion: Motion, kids = [swash(), dot('dot')]): Node => ({
  ...node('flight', 'column', kids),
  motion,
})

test('along keeps the middle of a block on the line, at each time, after a resize, and with a second step and an ease', async () => {
  const motion: Motion = {
    trigger: 'load',
    steps: [
      {
        target: { id: 'swash', part: 'path' },
        from: { draw: 0 },
        to: { draw: 1 },
        durationMs: 1000,
      },
      along('dot', { with: 'previous', to: { along: 0.5 }, ease: 'in-out' }),
      along('dot', { from: { along: 0.5 }, delayMs: 100 }),
    ],
  }
  await open([flight(motion)], 1200, async p => {
    // the clock of one animation, held there
    const at = (t: number) =>
      p.evaluate<{
        dot: { x: number; y: number }
        half: { x: number; y: number }
        end: { x: number; y: number }
      }>(
        `(async()=>{await until(()=>get('dot').getAnimations().length);
        for(const a of get('flight').getAnimations({subtree:true})){a.pause();a.currentTime=${t}}
        return{dot:box('dot'),half:line('swash',.5),end:line('swash',1)}})()`,
      )
    // in-out is half way at half time: a quarter of the line
    const quarter = await at(500)
    const want = await p.evaluate<{ x: number; y: number }>(`line('swash',.25)`)
    near(quarter.dot, want)
    const held = await at(1050)
    near(held.dot, held.half)
    const end = await at(2100)
    near(end.dot, end.end)
    await p.evaluate(
      `get('flight').getAnimations({subtree:true}).forEach(a=>a.finish())`,
    )
    await p.setViewport(700, 800)
    const small = await p.evaluate<{
      dot: { x: number; y: number }
      end: { x: number; y: number }
    }>(
      `(async()=>{for(let i=0;i<8;i++)await tick();return{dot:box('dot'),end:line('swash',1)}})()`,
    )
    near(small.dot, small.end)
    assert.ok(small.end.x < 700)
  })
})

test('along: each child after the last with a stagger, on a line nobody sees, scrubbed by the scroll', async () => {
  const kids = [swash(false), node('dots', 'row', [dot('d1'), dot('d2')])]
  const steps = [
    along('dots', {
      target: { id: 'dots', part: 'children' },
      staggerMs: 500,
    }),
  ]
  const gap = (id: string): Node => ({
    ...node(id, 'box', []),
    style: { base: { height: px(1200) } },
  })
  await open(
    [gap('a'), flight({ trigger: 'scroll', steps }, kids), gap('b')],
    1200,
    async p => {
      const at = (y: string) =>
        p.evaluate<{
          d1: { x: number; y: number }
          d2: { x: number; y: number }
          start: { x: number; y: number }
          end: { x: number; y: number }
        }>(
          `(async()=>{scrollTo(0,${y});for(let i=0;i<4;i++)await tick();
          return{d1:box('d1'),d2:box('d2'),start:line('swash',0),end:line('swash',1)}})()`,
        )
      const early = await at('get("flight").offsetTop-790')
      near(early.d2, early.start)
      const late = await at(
        'get("flight").offsetTop+get("flight").offsetHeight+2',
      )
      near(late.d2, late.end)
      near(late.d1, late.end)
      near(
        (await at('get("flight").offsetTop-790')).d2,
        (await at('get("flight").offsetTop-790')).start,
      )
    },
  )
})

const room = (i: number): Node => ({
  ...node(`room${i}`, 'box', [
    text(`h${i}`, `Room ${i}`),
    {
      ...node(`go${i}`, 'button'),
      props: { label: `Go ${i}`, link: { url: `https://example.com/${i}` } },
    },
  ]),
  style: {
    base: {
      width: { n: 100, unit: 'vw' },
      height: { n: 100, unit: 'vh' },
      bg: 'ink',
      color: 'bg',
    },
  },
})
const scene = (overflow: 'clip' | 'scroll-x', steps: Step[]): Node[] => [
  { ...node('before', 'box', []), style: { base: { height: px(600) } } },
  {
    ...node('run', 'box', [
      {
        ...node('win', 'box', [
          {
            ...node('track', 'row', [1, 2, 3].map(room)),
            style: {
              base: { width: 'fit', gap: 0 },
              phone: { direction: 'row' },
            },
          },
        ]),
        style: { base: { height: { n: 100, unit: 'vh' }, overflow } },
      },
    ]),
    motion: { trigger: 'scroll', pinPx: 1500, steps },
  },
  { ...node('after', 'box', []), style: { base: { height: px(1500) } } },
]
const slide: Step = {
  target: { id: 'track' },
  from: { xPercent: 0 },
  to: { xPercent: -66.6667 },
  durationMs: 1000,
}
const SEEN = (id: string) =>
  `(async()=>{for(let i=0;i<10;i++)await tick();const b=box(${JSON.stringify(id)});return{on:document.activeElement===get(${JSON.stringify(id)}),left:b.left,right:b.right,y:scrollY,slid:get('win').scrollLeft}})()`
type Seen = {
  on: boolean
  left: number
  right: number
  y: number
  slid: number
}

for (const overflow of ['clip', 'scroll-x'] as const)
  for (const dir of ['ltr', 'rtl'] as const)
    test(`the focus takes a pinned scene to what it is on (${overflow}, ${dir})`, async () => {
      await open(
        scene(overflow, [slide]),
        1200,
        async p => {
          for (const i of [3, 2, 1, 3]) {
            await p.evaluate(`get('go${i}').focus({focusVisible:true})`)
            const s = await p.evaluate<Seen>(SEEN(`go${i}`))
            assert.ok(
              s.on && s.left >= -1 && s.right <= 1201,
              JSON.stringify([i, s]),
            )
            assert.equal(s.slid, 0)
          }
          // the scene goes on from there
          const was = await p.evaluate<Seen>(SEEN('go3'))
          await p.evaluate(`scrollBy({top:-300,behavior:'instant'})`)
          const now = await p.evaluate<Seen>(SEEN('go3'))
          assert.equal(Math.round(Math.abs(now.left - was.left)), 480)
        },
        dir === 'rtl' ? { languages: [{ code: 'ar', dir: 'rtl' }] } : {},
      )
    })

for (const overflow of ['clip', 'scroll-x'] as const) {
  test(`a jump to an address in a pinned scene shows what it names, and the scene goes on from there (${overflow})`, async () => {
    await open(scene(overflow, [slide]), 1200, async p => {
      for (const i of [3, 2, 1, 3]) {
        await p.evaluate(`void(location.hash='room${i}')`)
        const s = await p.evaluate<Seen>(SEEN(`room${i}`))
        assert.ok(s.left >= -1 && s.right <= 1201, JSON.stringify([i, s]))
        assert.equal(s.slid, 0)
      }
      const was = await p.evaluate<Seen>(SEEN('room3'))
      await p.evaluate(`scrollBy({top:-300,behavior:'instant'})`)
      const now = await p.evaluate<Seen>(SEEN('room3'))
      assert.equal(Math.round(now.left - was.left), 480)
    })
  })
}

test('a page opened at an address in a pinned scene shows what it names', async () => {
  await open(
    scene('scroll-x', [slide]),
    1200,
    async p => {
      const s = await p.evaluate<Seen>(SEEN('room3'))
      assert.ok(s.y > 600 && s.left >= -1 && s.right <= 1201, JSON.stringify(s))
      assert.equal(s.slid, 0)
    },
    {},
    '#room3',
  )
})

test('a row that the browser moved, as find in page does, is put back when the page scrolls; a list the visitor swiped is not', async () => {
  const nodes = scene('scroll-x', [
    slide,
    {
      target: { id: 'card' },
      from: { yPx: 20 },
      to: { yPx: 0 },
      durationMs: 1000,
      with: 'previous',
    },
  ])
  const track = nodes[1]!.children![0]!.children![0]!
  track.children![0]!.children!.push({
    ...node('list', 'row', [
      { ...dot('card'), style: { base: { width: px(200), height: px(50) } } },
      { ...dot('wide'), style: { base: { width: px(2000), height: px(50) } } },
    ]),
    style: { base: { width: px(400), overflow: 'scroll-x' } },
  })
  await open(nodes, 1200, async p => {
    await p.evaluate(`scrollTo({top:700,behavior:'instant'})`)
    await p.evaluate(SEEN('go1'))
    await p.evaluate(
      `get('win').scrollLeft=2400;get('list').scrollLeft=100;scrollBy({top:100,behavior:'instant'})`,
    )
    await p.evaluate(SEEN('go1'))
    assert.deepEqual(
      await p.evaluate(`[get('win').scrollLeft,get('list').scrollLeft]`),
      [0, 100],
    )
  })
})

for (const off of [true, false])
  test(`with motion off ${off ? 'from the start' : 'after a while'} the row stays where the visitor scrolled it`, async () => {
    await open(
      scene('scroll-x', [slide]),
      1200,
      async p => {
        const slid = () =>
          p.evaluate<number>(
            `(async()=>{get('win').scrollLeft=800;scrollBy({top:100,behavior:'instant'});for(let i=0;i<10;i++)await tick();return get('win').scrollLeft})()`,
          )
        await p.evaluate(`scrollTo({top:700,behavior:'instant'})`)
        if (!off) {
          assert.equal(await slid(), 0)
          await p.setReducedMotion(true)
          await p.evaluate(SEEN('go1'))
        }
        assert.equal(await slid(), 800)
        await p.evaluate(`void(location.hash='room3')`)
        const s = await p.evaluate<Seen>(SEEN('room3'))
        assert.ok(s.left >= -1 && s.right <= 1201, JSON.stringify(s))
      },
      {},
      '',
      off,
    )
  })

test('the focus waits for a block that is unseen until late in the scene, and one in sight moves nothing', async () => {
  const steps: Step[] = [
    { ...slide, to: { xPercent: 0 } },
    {
      target: { id: 'go1' },
      from: { opacity: 0 },
      to: { opacity: 1 },
      durationMs: 1000,
    },
  ]
  await open(scene('clip', steps), 1200, async p => {
    await p.evaluate(`get('go1').focus({focusVisible:true})`)
    const s = await p.evaluate<{ y: number; o: string }>(
      `(async()=>{for(let i=0;i<10;i++)await tick();return{y:scrollY,o:getComputedStyle(get('go1')).opacity}})()`,
    )
    assert.ok(Number(s.o) > 0, JSON.stringify(s))
    await p.evaluate(`scrollBy({top:200,behavior:'instant'});get('go1').blur()`)
    const before = await p.evaluate<Seen>(SEEN('go1'))
    await p.evaluate(`get('go1').focus({focusVisible:true})`)
    assert.equal((await p.evaluate<Seen>(SEEN('go1'))).y, before.y)
  })
})

test('a press on a link half out of the window follows it and moves nothing', async () => {
  await open(scene('clip', [slide]), 1200, async p => {
    // room 2 goes out to the left (a scrollbar may lie over the right): scroll until its link is cut in two
    const cut = await p.evaluate<{
      x: number
      y: number
      at: number
      left: number
      right: number
    }>(
      `(async()=>{get('win').addEventListener('click',e=>{e.preventDefault();window.hit=e.target.closest('a')?.textContent},true);
      const top=get('run').getBoundingClientRect().top+scrollY;let b;
      for(let d=0;d<1400;d+=4){scrollTo({top:top+d,behavior:'instant'});await tick();b=box('go2');if(b.left<-8&&b.right>10)break}
      return{x:4,y:b.y,at:scrollY,left:b.left,right:b.right}})()`,
    )
    assert.ok(cut.left < 0 && cut.right > 4, JSON.stringify(cut))
    await p.pointer(cut.x, cut.y, true)
    const got = await p.evaluate<[string, number]>(
      `(async()=>{for(let i=0;i<10;i++)await tick();return[window.hit,scrollY]})()`,
    )
    assert.deepEqual(got, ['Go 2', cut.at])
  })
})
