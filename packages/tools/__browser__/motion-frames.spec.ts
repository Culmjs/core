import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import { compilePage, type Motion, type Node, type Step } from '@culmjs/core'
import {
  node,
  sampleRegistry,
  siteWith,
  text,
} from '../../core/__tests__/kit.ts'
import { openBrowser, type Browser } from '../src/measure/browser.ts'

let browser: Browser
before(async () => {
  const b = await openBrowser()
  assert.ok(b.ok, JSON.stringify(b))
  browser = b.browser
})
after(() => browser?.close())

const tick = `const tick=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(r))));
const until=async f=>{for(let i=0;i<400&&!f();i++)await tick();return f()};
const get=id=>document.querySelector('[data-id="'+id+'"]');
const css=(id,k)=>getComputedStyle(get(id))[k];`

/** A measured page (it names its blocks), with the scripts the live page gets for the same document. */
async function live<T>(nodes: Node[], body: string): Promise<T> {
  const of = (mode: 'measure' | 'live') => {
    const c = compilePage(siteWith(nodes), 'home', {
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
      url === 'https://site.culm.invalid/'
        ? { type: 'text/html', body: html }
        : { type: 'image/x-icon', body: '' },
    )
    await p.setReducedMotion(false)
    await p.setViewport(1200, 800)
    assert.ok((await p.goto('https://site.culm.invalid/', 30000)).ok)
    const got = await p.evaluate<T>(
      `(async()=>{${scripts.join('\n;')};${tick}${body}})()`,
    )
    assert.deepEqual(p.errors, [])
    return got
  } finally {
    await p.close()
  }
}
const box = (id: string, motion: Partial<Motion>, kids: Node[] = []): Node => ({
  ...node(id, 'box', kids),
  style: {
    base: {
      width: { n: 200, unit: 'px' },
      height: { n: 100, unit: 'px' },
      bg: 'ink',
    },
  },
  motion: motion as Motion,
})
const step = (from: Step['from'], to: Step['to']): Step => ({
  target: 'self',
  from,
  to,
  durationMs: 1000,
})
const STEPS = [
  step({ yPercent: 100 }, { yPercent: 0 }),
  step({ scaleY: 0 }, { scaleY: 1 }),
  step({ clipRight: 100 }, { clipRight: 0 }),
  step({ color: '#000000', bg: '#000000' }, { color: '#ffffff', bg: 'brand' }),
]
const READ = `const read=()=>STEPS.map((_,i)=>[css('s'+i,'translate'),css('s'+i,'scale'),css('s'+i,'clipPath'),css('s'+i,'color'),css('s'+i,'backgroundColor')]);`

for (const [way, more] of [
  ['CSS', {}],
  ['the script', { host: true }],
] as const)
  test(`each new field is half way at half time and at rest at the end, in ${way}`, async () => {
    const got = await live<{
      half: string[][]
      end: string[][]
      brand: string
    }>(
      STEPS.map((s, i) =>
        box(`s${i}`, { trigger: 'load', steps: [s], ...more }),
      ),
      `const STEPS=[0,1,2,3];${READ}
      await until(()=>STEPS.every(i=>get('s'+i).getAnimations().length));
      const all=STEPS.flatMap(i=>get('s'+i).getAnimations());
      for(const a of all){a.pause();a.currentTime=500}
      const half=read();
      for(const a of all){a.currentTime=1000}
      const end=read();
      const probe=document.createElement('i');probe.style.color='var(--s-brand)';get('s0').append(probe);
      return {half,end,brand:getComputedStyle(probe).color}`,
    )
    assert.equal(got.half[0]![0], '0px 50%')
    assert.equal(got.half[1]![1], '1 0.5')
    assert.match(
      got.half[2]![2]!,
      /^inset\(0(px|%) (50|49\.99)\d*% 0(px|%) 0(px|%)\)$/,
    )
    assert.match(got.half[3]![3]!, /^rgb\(12[78], 12[78], 12[78]\)$/)
    assert.equal(got.end[2]![2], 'none')
    assert.equal(got.end[3]![3], 'rgb(255, 255, 255)')
    assert.equal(got.end[3]![4], got.brand)
  })

test('a block wiped shut still enters the view, and a scroll scrubs a wipe and a colour both ways', async () => {
  const got = await live<unknown>(
    [
      box('self', {
        trigger: 'enter-view',
        steps: [
          { ...step({ clipRight: 100 }, { clipRight: 0 }), durationMs: 50 },
        ],
      }),
      {
        ...node('gap', 'box', []),
        style: { base: { height: { n: 2000, unit: 'px' } } },
      },
      box('run', {
        trigger: 'scroll',
        scrollFallback: 'timeline',
        steps: [
          step({ clipTop: 100, bg: '#000000' }, { clipTop: 0, bg: '#ffffff' }),
        ],
      }),
      {
        ...node('tail', 'box', []),
        style: { base: { height: { n: 2000, unit: 'px' } } },
      },
    ],
    `await until(()=>css('self','clipPath')==='none');
    const open=css('self','clipPath');
    const at=async y=>{scrollTo(0,y);await tick();await tick();return [css('run','clipPath'),css('run','backgroundColor')]};
    const top=get('run').getBoundingClientRect().top+scrollY;
    const mid=await at(top-350);const past=await at(top+400);const back=await at(top-350);
    return {open,mid,past,back}`,
  )
  const g = got as {
    open: string
    mid: string[]
    past: string[]
    back: string[]
  }
  assert.equal(g.open, 'none')
  assert.match(g.mid[0]!, /^inset\((49|50|51)/)
  assert.equal(g.past[0], 'none')
  assert.equal(g.past[1], 'rgb(255, 255, 255)')
  assert.deepEqual(g.back, g.mid)
})

test('a colour from the look follows the look while the motion holds it', async () => {
  const got = await live<string[]>(
    [
      box(
        'card',
        {
          trigger: 'load',
          host: true,
          steps: [
            { ...step({ color: 'bg' }, { color: 'brand' }), durationMs: 30 },
          ],
        },
        [text('t', 'Reed')],
      ),
    ],
    `await until(()=>get('card').getAnimations()[0]?.playState==='finished');
    const a=css('t','color');
    document.querySelector('.s-site').style.setProperty('--s-brand','rgb(1, 2, 3)');await tick();
    return [a,css('t','color')]`,
  )
  assert.notEqual(got[0], got[1])
  assert.equal(got[1], 'rgb(1, 2, 3)')
})
