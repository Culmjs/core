import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import { compilePage, createRegistry, type Node } from '@culmjs/core'
import { node, siteWith, text } from '../../core/__tests__/kit.ts'
import type { Browser, Page } from '../src/measure/browser.ts'
import { openGpu } from './fixtures/gpu.ts'

let browser: Browser
before(async () => {
  const b = await openGpu()
  assert.ok(b.ok)
  browser = b.browser
})
after(() => browser?.close())

const px = (n: number) => ({ n, unit: 'px' as const })
const box = (id: string, base: object, kids: Node[] = [], more: object = {}) =>
  ({ ...node(id, 'box', kids), style: { base }, ...more }) as Node
const step = (
  from: object,
  to: object,
  trigger = 'enter-view',
  target: unknown = 'self',
  durationMs = 300,
) => ({ trigger, steps: [{ target, from, to, durationMs }] })
const fade = (from: number, to: number, trigger?: string) =>
  step({ opacity: from }, { opacity: to }, trigger)
const def = {
  name: 'mist',
  source: 'vec4 shade(vec2 uv){return vec4(vec3(0.4+0.2*sin(u_time)),1.0);}',
  settings: {},
}
const gpu = { trigger: 'enter-view', gpu: 'mist' }

/** The published page at an address of its own, with its scripts, as a visitor gets it. */
async function open(root: Node[]) {
  const c = compilePage(siteWith(root, { customEffects: [def] }), 'home', {
    registry: createRegistry({ gpu: { enabled: true } }),
  })
  assert.ok(c.ok, JSON.stringify(c.problems))
  const p = await browser.newPage()
  await p.setReducedMotion(false)
  await p.setViewport(1000, 800)
  await p.answer(async url => {
    const path = new URL(url).pathname
    if (path === '/') return { type: 'text/html', body: c.html }
    const file = c.assets?.find(a => path.endsWith(a.path))
    return file && { type: 'text/javascript', body: String(file.content) }
  })
  assert.ok((await p.goto('https://site.culm.invalid/', 15000)).ok)
  return p
}
const until = async (p: Page, what: string, tries = 150) => {
  for (let i = 0; i < tries; i++) {
    if (await p.evaluate(what)) return true
    await new Promise(r => setTimeout(r, 100))
  }
  return false
}
const painted = `document.querySelectorAll('[data-gpu-painted]').length`

const hero = (more: object = {}) =>
  box(
    'hero',
    { bg: '#203040', height: px(300) },
    [
      text('words', 'Real heading', {
        style: { base: { size: 60, color: '#ffffff' } },
      } as Partial<Node>),
    ],
    { motion: gpu, ...more },
  )
const wrap = (motion?: object, base: object = {}, kid = hero()) =>
  box('wrap', base, [kid], motion && { motion })
const css = (s: string) =>
  `{const e=document.querySelector('[data-gpu-run]').parentElement;getComputedStyle(e).opacity;e.style.cssText+=';${s}'}`

// A block keeps its own layer after a fade has ended, though its opacity reads 1. The host up to beta.10 drew in one canvas for the page, and covered the words there.
for (const [name, root, then] of [
  ['no motion', wrap()],
  ['a fade on entering the window', wrap(fade(0, 1))],
  ['a fade on load', wrap(fade(0, 1, 'load'))],
  ['a fade that the script plays', wrap({ ...fade(0, 1), host: true })],
  [
    'a fade that follows the scroll',
    wrap({ ...fade(0, 1, 'scroll'), endPercent: 20 }),
  ],
  ['a fade further out', box('outer', {}, [wrap()], { motion: fade(0, 1) })],
  ['a fade on the block itself', hero({ motion: [gpu, fade(0, 1)] })],
  ['a move', wrap(step({ yPx: 20 }, { yPx: 0 }))],
  ['a scale', wrap(step({ scale: 0.9 }, { scale: 1 }))],
  ['a blur', wrap(step({ blur: 8 }, { blur: 0 }))],
  [
    'a move that follows the scroll',
    wrap({ ...step({ yPx: 20 }, { yPx: 0 }, 'scroll'), endPercent: 20 }),
  ],
  ['appearAfter', wrap(undefined, { appearAfter: 10 })],
  ['a pulse', wrap(undefined, { animate: 'pulse' })],
  ['a hover fade that is not hovered', wrap(fade(1, 0.5, 'hover'))],
  [
    'a colour transition',
    wrap(),
    css('transition:color 2.5s') + css('color:red'),
  ],
  [
    'an opacity transition in its delay',
    wrap(),
    css('transition:opacity .3s 60s') + css('opacity:.4'),
  ],
  [
    'an opacity transition that ended at 1',
    wrap(),
    css('transition:opacity .3s') +
      css('opacity:.4') +
      `setTimeout(()=>${css('opacity:1')},400)`,
  ],
] as [string, Node, string?][])
  test(`the shader draws and the words lie over it: ${name}`, async t => {
    const p = await open([
      box('room', { height: px(300) }),
      root,
      box('space', { height: px(1500) }),
    ])
    t.after(() => p.close())
    await p.evaluate('scrollTo(0,280)')
    assert.ok(await until(p, painted))
    if (then) await p.evaluate(`{${then};0}`)
    await new Promise(r => setTimeout(r, 1200))
    assert.ok(await until(p, painted))
    const white = async () => {
      const png = Buffer.from(await p.screenshot()).toString('base64')
      return p.evaluate<number>(
        `(async()=>{const b=await createImageBitmap(new Blob([Uint8Array.from(atob('${png}'),c=>c.charCodeAt(0))])),c=new OffscreenCanvas(700,130).getContext('2d');c.drawImage(b,0,-20);const d=c.getImageData(0,0,700,130).data;let n=0;for(let i=0;i<d.length;i+=4)n+=d[i]>225&&d[i+1]>225&&d[i+2]>225;return n})()`,
      )
    }
    // a pulse dims the words for a part of each turn
    let most = 0
    for (let i = 0; i < 20 && most < 2000; i++)
      most = Math.max(most, await white())
    assert.ok(most >= 2000, `${most} white pixels`)
    assert.deepEqual(p.errors, [])
  })

const card = (id: string, more: object = {}) =>
  box(
    id,
    { bg: '#101010', height: px(200), ...more },
    [text(id + 'words', id)],
    { motion: gpu },
  )
const track = (more: object = {}) => ({
  ...node(
    'track',
    'row',
    ['a', 'b', 'c', 'd', 'e', 'f'].map(i =>
      card(i, { width: px(150), minWidth: px(150) }),
    ),
  ),
  style: { base: { gap: 0, ...more } },
})
const panel = card('panel', {
  position: 'absolute',
  inset: { top: px(0), left: px(0) },
  width: px(300),
  z: 0,
})
const scene = (motion: object | undefined, row: Node, more: object = {}) => [
  box(
    'scene',
    motion ? {} : { height: px(240) },
    motion
      ? [
          box(
            'win',
            { height: px(240), position: 'relative', overflow: 'clip' },
            [panel, row],
          ),
        ]
      : [panel, row],
    { ...(motion && { motion }), ...more },
  ),
  // out of the way of all of it
  card('far', { margin: [20, 0, 0, 0], height: px(100) }),
  box('space', { height: px(2000) }),
]
const toX = (x: number) => [{ xPx: 0 }, { xPx: x }] as const
for (const [name, root, play] of [
  [
    'a pinned scene',
    scene(
      {
        ...step(...toX(-900), 'scroll', { id: 'track' }, 1000),
        pinPx: 900,
      },
      track({ margin: [0, 0, 0, 320] }),
    ),
    'scrollTo(0,900*k)',
  ],
  [
    'a marquee',
    scene(
      {
        ...step({ xPx: 900 }, { xPx: -900 }, 'load', { id: 'track' }, 4000),
        repeat: 'loop',
      },
      track(),
    ),
    '0',
  ],
  [
    'a carousel',
    scene(
      undefined,
      track({
        overflow: 'scroll-x',
        width: 'fill',
        position: 'relative',
        padding: [0, 0, 0, 320],
      }),
    ),
    `[...document.querySelectorAll('*')].find(e=>/auto|scroll/.test(getComputedStyle(e).overflowX)&&e.scrollWidth>e.clientWidth+200).scrollLeft=900*k`,
  ],
] as [string, Node[], string][])
  test(`cards with a shader that pass over another one: all stop in one picture, and none starts within half a second, in ${name}`, async t => {
    const p = await open(root)
    t.after(() => p.close())
    await p.evaluate(`{
      window.log=[];
      const now=()=>document.querySelectorAll('[data-gpu-painted]').length;
      new MutationObserver(rs=>{const n=now(),off=rs.some(r=>!r.target.hasAttribute('data-gpu-painted')),on=rs.some(r=>r.target.hasAttribute('data-gpu-painted'));log.push([Date.now(),off?'stop':'start',n])})
        .observe(document,{subtree:true,attributes:true,attributeFilter:['data-gpu-painted']})}`)
    assert.ok(await until(p, `${painted}>1`))
    // three times there, over 1.5 s each, and more until a second stop: a busy computer rests for 10 or 20 s after the first
    await p.evaluate(
      `(async()=>{for(let n=0;n<3||n<20&&log.filter(q=>q[1]=='stop').length<2;n++){const t0=performance.now();for(let k=0;k<1;){k=Math.min(1,(performance.now()-t0)/1500);${play};await new Promise(requestAnimationFrame)}{const k=0;${play}}await new Promise(r=>setTimeout(r,700))}})()`,
    )
    const log =
      await p.evaluate<[at: number, what: 'start' | 'stop', left: number][]>(
        'log',
      )
    const stops = log.filter(([, what]) => what === 'stop')
    assert.ok(stops.length > 1, JSON.stringify(log))
    assert.ok(
      stops.every(([, , left]) => left === 0),
      JSON.stringify(log),
    )
    log.forEach(([at, what], i) => {
      const last = log.slice(0, i).findLast(q => q[1] === 'stop')
      if (what === 'start' && last)
        assert.ok(at - last[0] >= 500, JSON.stringify(log))
    })
    // also the one that nothing passes over comes back: in the window, where the pinned scene leaves it out, and after the rests of 10 and 20 s that a busy computer brings
    await p.evaluate(
      `window.far=document.querySelectorAll('[data-gpu-run]')[7];far.scrollIntoView({block:'center',behavior:'instant'})`,
    )
    assert.ok(await until(p, `far.hasAttribute('data-gpu-painted')`, 450))
  })

for (const ms of [300, 1000, 2500])
  test(`a card that passes over another one every ${ms} ms stops the page’s other shader again and again, and never for good`, async t => {
    const p = await open([
      box('win', { height: px(240), position: 'relative' }, [
        panel,
        card('a', { width: px(150) }),
      ]),
      card('far', { height: px(100) }),
    ])
    t.after(() => p.close())
    assert.ok(await until(p, painted))
    const share = await p.evaluate<number>(`(async()=>{
      const [, a, far]=document.querySelectorAll('[data-gpu-run]');
      a.animate([{transform:'none'},{transform:'translateX(700px)'}],{duration:${ms / 2},iterations:Infinity,direction:'alternate'});
      let n=0,on=0;for(const t0=performance.now();performance.now()-t0<6000;n++){on+=far.hasAttribute('data-gpu-painted');await new Promise(requestAnimationFrame)}
      return on/n})()`)
    t.diagnostic(`drawn in ${Math.round(share * 100)}% of the pictures`)
    assert.ok(share > 0.05 && share < 1, String(share))
  })

// The block with grain is a layer, and an open popover or dialog in it is not in that layer.
for (const [layer, command] of [
  ['popover-auto', 'toggle-popover'],
  ['dialog', 'show-modal'],
] as const)
  test(`a ${layer} with a blend, in a block with grain, stops the shader while it is open`, async () => {
    const p = await open([
      hero(),
      box('grainy', { grain: 0.1 }, [
        {
          ...node('go', 'button'),
          props: { label: 'More', command, opens: 'over' },
        } as Node,
        box(
          'over',
          { blend: 'difference', bg: '#e6e6e6' },
          [text('title', 'More about it')],
          {
            props: {
              layer,
              ...(layer === 'dialog' && { labelledBy: 'title' }),
            },
          },
        ),
      ]),
    ])
    assert.ok(await until(p, painted + '===1'))
    await p.evaluate(`document.querySelector('button').click()`)
    assert.ok(await until(p, painted + '===0'), 'open')
    await p.evaluate(
      `{const o=document.querySelector(':modal,:popover-open');o.close?o.close():o.hidePopover()}`,
    )
    assert.ok(await until(p, painted + '===1'), 'closed')
    await p.close()
  })
// With `opening` it fades out as it closes: it is closed at once for the page, and the browser paints it above all until the fade ends.
for (const layer of ['popover-manual', 'dialog'] as const)
  test(`a ${layer} with a blend stops the shader until it has faded out; opened again or removed as it fades, it leaves no shader off`, async t => {
    const p = await open([
      hero(),
      box('grainy', { grain: 0.1 }, [
        box('over', {}, [text('title', 'More about it')], {
          style: {
            base: {
              blend: 'difference',
              bg: '#e6e6e6',
              opacity: 0,
              transition: {
                what: 'opacity',
                ms: 1000,
                ease: 'out',
                opening: true,
              },
            },
            open: { opacity: 1 },
          },
          props: {
            layer,
            ...(layer === 'dialog' && { labelledBy: 'title' }),
          },
        }),
      ]),
    ])
    t.after(() => p.close())
    await p.evaluate(`window.over=document.querySelector('[popover],dialog');
      window.show=()=>over.popover?over.showPopover():over.showModal();
      window.hide=()=>over.popover?over.hidePopover():over.close();
      // the pictures of the fade, and how many of them had the shader
      window.fading=async ms=>{const seen=[0,0];
        for(const from=performance.now();getComputedStyle(over).overlay==='auto'&&performance.now()<from+ms;await new Promise(requestAnimationFrame)){seen[0]++;seen[1]+=${painted}}
        return seen}`)
    const on = () => until(p, painted + '===1')
    const opened = async () => {
      await p.evaluate('show()')
      assert.ok(await until(p, painted + '===0'), 'open')
    }
    assert.ok(await on())
    await opened()
    const [frames, drawn] = await p.evaluate<number[]>('hide(),fading(5000)')
    t.diagnostic(`${frames} pictures of the fade`)
    // WebKit does not know `overlay`, and closes at once
    assert.equal(frames > 5, await p.evaluate(`CSS.supports('overlay','auto')`))
    assert.equal(drawn, 0)
    assert.ok(await on(), 'closed')
    // opened again as it fades: it still stops the shader, and gives it back
    await opened()
    assert.equal(
      await p.evaluate(
        `(async()=>{hide();await fading(300);show();return (await fading(900))[1]})()`,
      ),
      0,
    )
    await p.evaluate('hide()')
    assert.ok(await on(), 'opened again, then closed')
    await opened()
    await p.evaluate(`(async()=>{hide();await fading(300);over.remove()})()`)
    assert.ok(await on(), 'removed')
  })
