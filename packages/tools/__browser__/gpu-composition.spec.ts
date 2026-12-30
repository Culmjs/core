import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { compilePage, createRegistry } from '@culmjs/core'
import { node, siteWith, text } from '../../core/__tests__/kit.ts'
import type { Page } from '../src/measure/browser.ts'
import { openGpu } from './fixtures/gpu.ts'
import { contours } from '../../core/src/registry/gpuBuiltins.ts'

const setup = async (
  t: TestContext,
  source: string,
  poster = false,
  width = 320,
  extraChildren: (owner: number) => ReturnType<typeof node>[] = () => [],
  firstBuiltin = false,
) => {
  const dir = await mkdtemp(join(tmpdir(), 'culm-compose-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const svg = join(dir, 'survey.svg')
  await writeFile(
    svg,
    '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96"><rect width="96" height="96" fill="#999"/><path d="M0 24Q36 12 96 48M0 62Q44 54 96 76" fill="none" stroke="#9c9c9c"/></svg>',
  )
  const c = compilePage(
    siteWith(
      [0, 1].map(i => ({
        ...node('hero' + i, 'box', [
          text('heading' + i, '', {
            props: { level: 'h1', runs: [{ text: 'Reading the tide' }] },
          }),
          text('caption' + i, 'An illustrated field survey of the riverbank.'),
          ...extraChildren(i),
        ]),
        style: {
          base: {
            bg: i ? '#efefef' : '#999999',
            height: { n: 320, unit: 'px' },
          },
        },
        motion: {
          gpu: i
            ? 'other_survey'
            : firstBuiltin
              ? 'contours'
              : 'survey_contours',
          trigger: 'enter-view',
          settings: { speed: i ? 0 : 0.25 },
          ...(poster && { poster: 'survey.svg' }),
        },
      })),
      {
        customEffects: ['survey_contours', 'other_survey'].map(name => ({
          name,
          source,
          settings: contours.settings,
        })),
      },
    ),
    'home',
    {
      registry: createRegistry({ gpu: { enabled: true } }),
      links: { page: s => s, file: () => svg },
    },
  )
  assert.ok(c.ok, JSON.stringify(c.problems))
  const file = join(dir, 'scene.html')
  await writeFile(file, c.html.replace(/<script>[^]*?<\/script>/g, ''))
  const b = await openGpu()
  assert.ok(b.ok)
  t.after(() => b.browser.close())
  const p = await b.browser.newPage()
  t.after(() => p.close())
  await p.unblock()
  await p.setViewport(width, 800)
  await p.setReducedMotion(false)
  assert.ok((await p.goto(pathToFileURL(file).href, 10000)).ok)
  // A worker's picture reaches the page when its drawing task ends. The answer waits for that here, so no screenshot is taken between the two and counts two drawings as one.
  await p.evaluate(`(()=>{
    const B=Blob;window.Blob=class extends B{constructor(parts,o){super(o?.type==='text/javascript'?['const post=postMessage.bind(self);postMessage=(m,o)=>{setTimeout(post,0,m,o)};',window.mark??'',...parts]:parts,o)}};
    window.owners=[...document.querySelectorAll('[data-culm-gpu]')];
    const raf=requestAnimationFrame;window.paint=()=>new Promise(r=>raf(()=>raf(r)));
    // the clock runs with the frames that tick() makes; skip() lets a wait pass, and its timer ends at once
    const timer=setTimeout;let ahead=Date.now();Date.now=()=>ahead;window.setTimeout=(f,ms)=>timer(f,ms===500?0:ms);
    window.skip=ms=>new Promise(r=>{ahead+=ms;timer(r,5)});
    let next,at=100,ack;window.requestAnimationFrame=f=>{next=f;return 1};
    window.framePending=()=>!!next;
    window.workerCount=0;window.work=[];window.draws=[];window.members=[];window.held=false;
    window.Worker=class extends Worker{constructor(...a){super(...a);workerCount++;
      this.addEventListener('message',e=>{if(!e.data)throw Error('GL failed');if(ack)setTimeout(ack,0)})}
      postMessage(msg,...a){const [regions,,scale]=msg;work.push(Math.floor(regions[0][1]*scale*regions[0][3]));draws.push(regions.length);members.push(regions.map(r=>r[0]));super.postMessage(msg,...a)}
      set onmessage(f){super.onmessage=e=>{if(held)window.release=()=>f(e);else f(e)}}};
    window.ticks=async(n,dt=1000/60)=>{for(let i=0;i<n;i++){
      const prev=work.length,cb=next;next=null;ahead+=dt;if(!cb){await new Promise(r=>timer(r,0));continue}
      const done=new Promise(r=>ack=r);cb(at+=dt);await (work.length>prev&&done)
    }}
  })()`)
  return {
    p,
    start: () => p.evaluate(c.assets![0].content),
    tick: (n: number, dt = 1000 / 60) => p.evaluate(`ticks(${n},${dt})`),
  }
}
type Point = [number, number]
async function colors(p: Page, points: Point[]) {
  await p.evaluate('paint()')
  const png = Buffer.from(await p.screenshot()).toString('base64')
  return p.evaluate<number[][]>(
    `(async()=>{const pic=await createImageBitmap(new Blob([Uint8Array.from(atob('${png}'),c=>c.charCodeAt(0))]));const c=new OffscreenCanvas(pic.width,pic.height).getContext('2d');c.drawImage(pic,0,0);return ${JSON.stringify(points)}.map(([x,y])=>Array.from(c.getImageData(x,y,1,1).data))})()`,
  )
}
async function samples(p: Page, points: Point[]) {
  return (await colors(p, points)).map(rgba => rgba[0])
}
// Two drawings can still reach the page together. This paints the number of the drawing (each is of two owners), times 6, near the bottom left corner of each owner, so that a test can tell which one a screenshot shows.
const frameMark = `(()=>{const P=WebGL2RenderingContext.prototype,blit=P.blitFramebuffer;let n=0;
  P.blitFramebuffer=function(...a){blit.apply(this,a);this.enable(this.SCISSOR_TEST);this.scissor(4,4,8,8);this.clearColor(Math.ceil(++n/2)*6/255,0,0,1);this.clear(this.COLOR_BUFFER_BIT);this.clearColor(0,0,0,0);this.disable(this.SCISSOR_TEST)}})();`
const markAt: Point = [7, 631]
const marked = `owners.map(e=>e.hasAttribute('data-gpu-painted'))`
const alternating =
  'vec4 shade(vec2 uv){return vec4(vec3(float(int(uv.x*u_resolution.x)%2)),0.0);}'
const middle = 'vec4 shade(vec2 uv){return vec4(vec3(0.5),0.0);}'
test('each region has a canvas of its own behind its content, which keeps its borders, shadows and place', async t => {
  const { p, start, tick } = await setup(
    t,
    contours.source,
    false,
    320,
    () => [],
    true,
  )
  await p.evaluate(`(()=>{
    const [s,o]=owners; s.style.cssText+=';border-style:solid;border-width:3px 7px 11px 5px;border-color:#26c transparent #0988 #a34';
    s.querySelector('p').style.visibility='hidden';
    s.querySelector('h1').style.cssText='position:absolute;top:202px;left:8px;width:140px;height:46px;margin:0;background:#245678;font:16px/20px Arial;color:white;text-shadow:1px 1px 2px black;opacity:.9';
    o.style.cssText+=';border-radius:40px;overflow:hidden;transform:scale(.9)'
  })()`)
  const borders: Point[] = [
    [180, 1],
    [318, 100],
    [180, 315],
    [2, 100],
    // outside the round corner
    [18, 338],
  ]
  // the words themselves: the shader shows through the rest of the block
  await p.evaluate(`owners[0].querySelector('h1').style.opacity=1`)
  const foreground = { x: 20, y: 212, w: 110, h: 28 }
  const before = await colors(p, borders)
  const copy = Buffer.from(await p.screenshot(foreground))
  await start()
  await tick(8, 20)
  assert.deepEqual(await p.evaluate(marked), [true, true])
  assert.deepEqual(Buffer.from(await p.screenshot(foreground)), copy)
  assert.deepEqual(await colors(p, borders), before)
  const [builtin, limited] = await samples(p, [
    [80, 150],
    [80, 510],
  ])
  assert.notEqual(builtin, 153)
  assert.ok(limited! < 239 && limited! > 230)
  assert.deepEqual(
    await p.evaluate(
      `[workerCount,...owners.map(e=>e.lastElementChild.className)]`,
    ),
    [1, 'culm-plane', 'culm-plane'],
  )
  assert.deepEqual(p.errors, [])
})
test('a covered main background change preserves active history and the paint marker', async t => {
  const { p, start, tick } = await setup(
    t,
    'vec4 shade(vec2 uv){return vec4(vec3(u_pointer.x>0.7?1.0:0.8),1.0);}',
  )
  const pt: Point[] = [[42, 180]]
  assert.deepEqual(await samples(p, pt), [153])
  await p.evaluate('held=true')
  await start()
  await tick(1, 20)
  await p.evaluate(
    `document.querySelector('main').style.backgroundColor='#112233';held=false;release()`,
  )
  await tick(1, 20)
  assert.deepEqual(await p.evaluate(marked), [true, true])
  await tick(190, 20)
  assert.deepEqual(await samples(p, pt), [204])
  await p.evaluate(
    `dispatchEvent(new PointerEvent('pointermove',{clientX:300}))`,
  )
  let last = 204
  for (let i = 0; i < 4; i++) {
    await tick(1, 20)
    ;[last] = await samples(p, pt)
  }
  assert.ok(last > 204 && last < 255)
  const before = last
  // Detect even a remove/re-add between observations; setting an existing
  // empty attribute again does not give it a null oldValue.
  await p.evaluate(`window.readded=false;new MutationObserver(rs=>{
    if(rs.some(r=>r.oldValue===null))readded=true
  }).observe(owners[0],{attributes:true,attributeFilter:['data-gpu-painted'],attributeOldValue:true});
  document.querySelector('main').style.backgroundColor='#046884'`)
  assert.deepEqual(await samples(p, pt), [before])
  for (let i = 0; i < 6; i++) {
    await tick(1, 20)
    const [v] = await samples(p, pt)
    assert.ok(v >= last && v <= last + 1, JSON.stringify({ before, last, v }))
    assert.deepEqual(await p.evaluate(marked), [true, true])
    last = v
  }
  assert.ok(last > before)
  // The live layer is opaque now. A change to its own hidden solid seed is
  // also irrelevant, unlike a change before its first paint acknowledgement.
  await p.evaluate(`owners[0].style.backgroundColor='#010101'`)
  await tick(1, 20)
  const [stillLive] = await samples(p, pt)
  assert.ok(stillLive >= last && stillLive <= last + 1)
  assert.deepEqual(await p.evaluate(marked), [true, true])
  assert.equal(await p.evaluate('readded'), false)
  t.diagnostic(JSON.stringify({ poster: 153, before, after: last }))
})
test('content with a negative z-index lies over the shader, as it lies over the background without one', async t => {
  const slab = () => ({ n: 44, unit: 'px' }) as const
  const { p, start, tick } = await setup(
    t,
    'vec4 shade(vec2 uv){return vec4(vec3(u_set_speed>0.0?0.6:239.0/255.0),1.0);}',
    false,
    320,
    i =>
      i
        ? [
            {
              ...node('conditional', 'box'),
              style: {
                base: { bg: '#dedede', height: slab(), position: 'relative' },
                dark: { z: -1 },
              },
            },
          ]
        : [
            {
              ...node('paper', 'box', [
                {
                  ...node('underlay', 'box'),
                  style: {
                    base: {
                      bg: '#e0e0e0',
                      height: slab(),
                      position: 'relative',
                      z: -1,
                    },
                  },
                },
              ]),
              style: { base: { bg: '#181818', height: slab() } },
            },
          ],
  )
  await p.setScheme('light')
  const pts = await p.evaluate<Point[]>(
    `owners.map(e=>{const r=e.lastElementChild.getBoundingClientRect();return [Math.floor(r.x+r.width/2),Math.floor(r.y+r.height/2)]})`,
  )
  assert.deepEqual(
    await p.evaluate(
      `(()=>{const paper=owners[0].lastElementChild,s=getComputedStyle(paper.firstElementChild);return [getComputedStyle(paper).zIndex,s.position,s.zIndex]})()`,
    ),
    ['auto', 'relative', '-1'],
  )
  const light = await samples(p, pts)
  assert.deepEqual(light, [24, 222])
  await p.setScheme('dark')
  assert.equal(
    await p.evaluate(`getComputedStyle(owners[1].lastElementChild).zIndex`),
    '-1',
  )
  const dark = await samples(p, pts)
  assert.deepEqual(dark, [24, 222])
  await p.setScheme('light')
  await start()
  await tick(5)
  // Shaders match the opaque posters. Any change here is a paint-order change.
  const liveLight = await samples(p, pts)
  const lightMarkers = await p.evaluate<boolean[]>(marked)
  await p.setScheme('dark')
  await tick(5)
  const liveDark = await samples(p, pts)
  assert.deepEqual(
    { liveLight, liveDark, lightMarkers, marked: await p.evaluate(marked) },
    {
      liveLight: light,
      liveDark: dark,
      lightMarkers: [true, true],
      marked: [true, true],
    },
  )
})
test('continuous slow draws downshift through neighbour churn, then every shader rests and starts again', async t => {
  const { p, start, tick } = await setup(t, middle)
  const points: Point[] = [
    [42, 180],
    [42, 500],
  ]
  const fallback = await samples(p, points)
  await start()
  await tick(125, 16)
  assert.deepEqual(await p.evaluate(marked), [true, true])
  assert.equal(await p.evaluate('work.at(-1)'), 320)
  await p.evaluate(`window.slowStart=work.length`)
  for (let group = 0; group < 8; group++) {
    // Four absent, four present. The intermittent effect is PRESENT on the
    // final slow opportunity but never participates for eight consecutively.
    await p.evaluate(`owners[1].style.marginTop='${group % 2 ? '0' : '900px'}'`)
    assert.equal(
      await p.evaluate(`owners[1].getBoundingClientRect().top<innerHeight`),
      !!(group % 2),
    )
    await tick(4, 40)
  }
  const ids = await p.evaluate<number[][]>('members.slice(slowStart)')
  assert.ok(ids.length >= 25 && ids.length <= 32, JSON.stringify(ids))
  ids.forEach((r, i) =>
    assert.deepEqual(r, Math.floor(i / 4) % 2 ? [0, 1] : [0]),
  )
  const widths = await p.evaluate<number[]>(
    '[...new Set(work.slice(slowStart))]',
  )
  assert.deepEqual(widths, [320, 160, 80, 40])
  assert.equal(
    await p.evaluate(
      `document.querySelectorAll('canvas,[data-gpu-painted]').length`,
    ),
    0,
  )
  assert.deepEqual(await samples(p, points), fallback)
  assert.ok(await p.evaluate(`localStorage['culm:slow']>Date.now()`))
  // it rests, and is never off for good: the same page tries again by itself, at the lowest quality
  await p.evaluate(
    `owners[1].style.marginTop='0';window.later=Date.now()+15000;Date.now=()=>later`,
  )
  await p.evaluate(`new Promise(r=>setTimeout(r,600))`)
  await tick(3, 16)
  assert.deepEqual(await p.evaluate(marked), [true, true])
  assert.equal(await p.evaluate('work.at(-1)'), 40)
  await tick(60, 16)
  assert.equal(await p.evaluate('work.at(-1)'), 80)
  assert.equal(await p.evaluate('workerCount'), 1)
  t.diagnostic(JSON.stringify({ widths, draws: ids.length }))
})
test('disjoint drawable owners share the device clock and its rest', async t => {
  const { p, start, tick } = await setup(t, middle)
  const solo = (i: number) =>
    p.evaluate(
      `owners.forEach((e,j)=>e.style.visibility=j===${i}?'visible':'hidden')`,
    )
  await solo(0)
  await start()
  for (let g = 0; g < 32; g++) {
    await solo(g % 2)
    await tick(4, 16)
  }
  assert.deepEqual(await p.evaluate('[...new Set(work)]'), [80, 160, 320])
  await p.evaluate('window.slowStart=work.length')
  for (let g = 0; g < 8; g++) {
    await solo(g % 2)
    await tick(4, 40)
  }
  assert.deepEqual(
    await p.evaluate('[...new Set(work.slice(slowStart))]'),
    [320, 160, 80, 40],
  )
  assert.ok(
    await p.evaluate(
      `draws.every(n=>n===1) && !document.querySelector('canvas') && localStorage['culm:slow']>Date.now()`,
    ),
  )
})
test('a hidden tab draws nothing, keeps the drawing, and starts a fresh slow window', async t => {
  const { p, start, tick } = await setup(t, middle)
  await p.evaluate(`owners[1].style.visibility='hidden'`)
  await start()
  // the lowest quality, so that the next slow window ends in a rest
  await tick(10, 40)
  assert.equal(await p.evaluate('work.at(-1)'), 40)
  await p.evaluate(
    `Object.defineProperty(document,'hidden',{value:true,configurable:true});document.dispatchEvent(new Event('visibilitychange'))`,
  )
  const paused = await p.evaluate<number>('work.length')
  await tick(1, 60000)
  assert.equal(await p.evaluate('work.length'), paused)
  await p.evaluate(
    `delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))`,
  )
  await tick(1, 60000)
  assert.deepEqual(await p.evaluate('members.at(-1)'), [0])
  await p.evaluate(`owners[1].style.visibility='visible'`)
  await tick(7, 40)
  assert.deepEqual(await p.evaluate(marked), [true, true])
  assert.ok(
    await p.evaluate(
      `members.slice(-7).every(r=>r.join()==='0,1') && !localStorage.length`,
    ),
  )
  // Both are eligible now, but only seven of the eight timed draws included 1.
  await tick(1, 40)
  assert.ok(
    await p.evaluate(
      `!document.querySelector('canvas') && localStorage['culm:slow']>Date.now()`,
    ),
  )
})
test('quality rises on a 60 Hz display, whose frames are 16 and 17 ms, with a slow one now and then', async t => {
  const { p, start, tick } = await setup(t, middle)
  await start()
  for (let i = 0; i < 8; i++) {
    await tick(40, 17)
    await tick(1, 34)
  }
  assert.deepEqual(await p.evaluate('[...new Set(work)]'), [80, 160, 320])
})
test('a region keeps its drawing while it is scrolled away and back, with answers up to three frames late', async t => {
  const { p, start, tick } = await setup(
    t,
    'vec4 shade(vec2 uv){return vec4(vec3(uv.y>0.5?1.0:0.2),1.0);}',
  )
  await p.setViewport(320, 520)
  // the host gives up on an answer after 1.5 s of real time, and screenshots take their own
  await p.evaluate(
    `(()=>{const wait=setTimeout;window.setTimeout=(f,ms)=>ms===1500?1e9:wait(f,ms);document.querySelector('main').style.paddingBottom='900px'})()`,
  )
  await start()
  await tick(420, 24)
  // a pixel of the first region, by its place in it
  const y = 100
  const at = async (scrolled: number) =>
    (await samples(p, [[300, y - scrolled]]))[0]!
  let last = await at(0)
  assert.equal(last, 255)
  let n = 0
  for (const to of [40, 90, 300, 700, 330, 60, 0, 400, 0, 20]) {
    const late = n++ % 4 !== 3
    await p.evaluate(
      `(scrollTo(0,${to}),window.release&&!${late}&&(release(),release=null),held=${late})`,
    )
    await tick(1, 16)
    assert.deepEqual(await p.evaluate(marked), [true, true])
    if (to >= y) continue
    const now = await at(to)
    assert.ok(Math.abs(now - last) <= 1, JSON.stringify({ n, to, last, now }))
    last = now
  }
  assert.equal(await p.evaluate('workerCount'), 1)
})
test('a drawing that was asked for before its region was stopped is not shown after', async t => {
  const { p, start, tick } = await setup(
    t,
    'vec4 shade(vec2 uv){return vec4(1.0,0.6,0.0,1.0);}',
  )
  await p.evaluate(
    `(()=>{const wait=setTimeout;window.setTimeout=(f,ms)=>ms===1500?1e9:wait(f,ms)})()`,
  )
  const at: Point[] = [[300, 200]]
  await start()
  await tick(300, 24)
  assert.ok((await samples(p, at))[0]! > 200)
  await p.evaluate('held=true')
  await tick(1, 16)
  await p.evaluate(`owners[0].style.filter='invert(1)'`)
  await tick(1, 16)
  await p.evaluate(`owners[0].style.filter='';held=false;release()`)
  // the other one stopped with it
  assert.deepEqual(await p.evaluate(marked), [false, false])
  assert.deepEqual(await samples(p, at), [153])
  await p.evaluate('skip(500)')
  await tick(3, 16)
  assert.deepEqual(await p.evaluate(marked), [true, true])
  const [again] = await samples(p, at)
  assert.ok(again! >= 153 && again! <= 156, String(again))
})
test('a size that changes while the shader draws moves no pixel by more than one code', async t => {
  const { p, start, tick } = await setup(
    t,
    'vec4 shade(vec2 uv){return vec4(vec3(fract(u_time*5.0)<0.5?1.0:0.0),1.0);}',
  )
  await start()
  await tick(60, 16)
  const at: Point[] = [
    [40, 180],
    [200, 180],
  ]
  let last = await samples(p, at)
  for (let n = 0; n < 40; n++) {
    await p.evaluate(
      `owners[0].style.cssText+=';width:${320 - (n % 20) * 5}px;height:${320 - (n % 13) * 7}px'`,
    )
    await tick(1, 16)
    const now = await samples(p, at)
    now.forEach((v, i) =>
      assert.ok(Math.abs(v! - last[i]!) <= 1, JSON.stringify({ n, last, now })),
    )
    last = now
  }
  assert.deepEqual(await p.evaluate(marked), [true, true])
})
test('a filter, a blend mode or grain that could change the drawing stops it; a blur and a sticky header do not', async t => {
  const { p, start, tick } = await setup(t, middle)
  await start()
  await tick(3, 16)
  await p.evaluate(
    `window.over=document.createElement('div');document.querySelector('.s-site').prepend(over)`,
  )
  const look = async (style: string) => {
    await p.evaluate(`over.style.cssText=${JSON.stringify(style)}`)
    // the first ticks stop what must stop; a region that may start again waits half a second
    await tick(3, 16)
    await p.evaluate('skip(500)')
    await tick(3, 16)
    return p.evaluate<boolean[]>(marked)
  }
  const bar = 'position:fixed;top:0;left:0;width:320px;height:60px;z-index:9;'
  assert.deepEqual(await look(bar + 'background:#0008'), [true, true])
  assert.deepEqual(await look(bar + 'backdrop-filter:blur(8px)'), [true, true])
  // nothing tells how far a blend paints, so it stops all of the layer it is in
  assert.deepEqual(await look(bar + 'mix-blend-mode:difference'), [
    false,
    false,
  ])
  assert.deepEqual(await look(bar + 'backdrop-filter:invert(1)'), [false, true])
  assert.deepEqual(await look(bar + 'mix-blend-mode:difference;top:700px'), [
    false,
    false,
  ])
  assert.deepEqual(await look(bar + 'backdrop-filter:invert(1);top:700px'), [
    true,
    true,
  ])
  for (const [where, style] of [
    ['owners[0]', 'filter:contrast(2)'],
    ['owners[0].querySelector("h1")', 'mix-blend-mode:overlay'],
    ['owners[0].querySelector("h1")', 'backdrop-filter:contrast(3)'],
  ] as const) {
    await p.evaluate(`${where}.style.cssText+=';${style}'`)
    await tick(3, 16)
    // both stop in the same picture, and the one that nothing changes comes back
    assert.deepEqual(await p.evaluate(marked), [false, false], style)
    await p.evaluate('skip(500)')
    await tick(3, 16)
    assert.deepEqual(await p.evaluate(marked), [false, true], style)
    await p.evaluate(
      `${where}.style.cssText+=';filter:none;mix-blend-mode:normal;backdrop-filter:none';skip(500)`,
    )
    await tick(3, 16)
    assert.deepEqual(await p.evaluate(marked), [true, true], style)
  }
  // what is around both
  await p.evaluate(`document.querySelector('main').style.filter='invert(1)'`)
  await tick(3, 16)
  assert.deepEqual(await p.evaluate(marked), [false, false])
  await p.evaluate(`document.querySelector('main').style.filter=''`)
  // the look `grain` is drawn in the block's own ::before
  await p.evaluate(
    `owners[0].id='g';document.head.append(Object.assign(document.createElement('style'),{textContent:'#g::before{content:"";position:absolute;inset:0;z-index:-1;mix-blend-mode:overlay}'}))`,
  )
  await p.evaluate('skip(500)')
  await tick(3, 16)
  assert.deepEqual(await p.evaluate(marked), [false, true])
})
// What a blend paints goes past its box, in ways no box tells. So here the pixels say it: with the drawing held still, a mix that changes one pixel of it must stop it.
const BLEND = 'mix-blend-mode:color-dodge'
const away = 'position:absolute;left:0;top:700px;width:320px;height:40px;'
const light = 'background:#e6e6e6'
const child = (style: string) => `<i style="display:block;${style}"></i>`
for (const [name, holder, mixer, inner, mix, stops] of [
  // the box has no height, its child covers the page
  [
    'a child outside a box of no height',
    '',
    'position:absolute;left:0;top:0;',
    child(`position:absolute;width:320px;height:640px;${light}`),
    BLEND,
    true,
  ],
  [
    'a shadow',
    '',
    away + 'box-shadow:0 -600px 0 100px #e6e6e6;',
    '',
    BLEND,
    true,
  ],
  ['an outline', '', away + 'outline:600px solid #e6e6e6;', '', BLEND, true],
  [
    'a child moved by a transform',
    '',
    away,
    child(`height:40px;transform:translateY(-600px);${light}`),
    BLEND,
    true,
  ],
  [
    'a shadow made by a filter of a child',
    '',
    away,
    child(`height:40px;filter:drop-shadow(0 -600px 0 #e6e6e6);${light}`),
    BLEND,
    true,
  ],
  [
    'text that goes past its line',
    '',
    away + 'font:900 900px/1 Arial;color:#e6e6e6;top:400px;',
    'M',
    BLEND,
    true,
  ],
  [
    'a block around it that is its own layer',
    'position:relative;isolation:isolate;',
    'position:absolute;left:0;top:-640px;width:320px;height:640px;' + light,
    '',
    BLEND,
    false,
  ],
  [
    'a layer that has no box',
    'display:contents;isolation:isolate;',
    'position:absolute;left:0;top:0;width:320px;height:640px;' + light,
    '',
    BLEND,
    true,
  ],
  [
    'a backdrop filter in a block that is its own layer',
    'position:relative;isolation:isolate;',
    'position:absolute;left:0;top:-640px;width:320px;height:640px;',
    '',
    'backdrop-filter:invert(1)',
    true,
  ],
  [
    'a child outside a backdrop filter',
    '',
    away,
    child('height:40px;transform:translateY(-600px)'),
    'backdrop-filter:invert(1)',
    false,
  ],
  [
    'a block that is not shown',
    '',
    'position:absolute;left:0;top:0;width:320px;height:640px;display:none;' +
      light,
    '',
    BLEND,
    false,
  ],
  [
    'a block beside main',
    'BESIDE',
    'position:absolute;left:0;top:0;width:320px;height:60px;' + light,
    '',
    BLEND,
    true,
  ],
  [
    'a block beside main with a backdrop filter',
    'BESIDE',
    'position:absolute;left:0;top:0;width:320px;height:60px;',
    '',
    'backdrop-filter:invert(1)',
    true,
  ],
] as const)
  test(`a mix that reaches the drawing stops it: ${name}`, async t => {
    const { p, start, tick } = await setup(t, middle)
    await start()
    await tick(60, 16)
    await p.evaluate(
      `window.over=Object.assign(document.createElement('div'),{innerHTML:${JSON.stringify(`<div style="${mixer}">${inner}</div>`)}});over.style.cssText=${JSON.stringify(holder)};document.querySelector(${JSON.stringify(holder)}==='BESIDE'?'.s-site':'main').append(over);window.mixer=over.firstChild`,
    )
    await tick(3, 16)
    assert.deepEqual(await p.evaluate(marked), [true, true])
    const shot = async () => {
      await p.evaluate('paint()')
      return Buffer.from(
        await p.screenshot({ x: 0, y: 0, w: 320, h: 640 }),
      ).toString('base64')
    }
    // held still: an answer of the last tick may show late
    let plain = await shot()
    for (let last = ''; last !== plain; plain = await shot()) last = plain
    await p.evaluate(`mixer.style.cssText+=${JSON.stringify(';' + mix)}`)
    assert.equal((await shot()) !== plain, stops, 'the fixture')
    await tick(3, 16)
    assert.deepEqual(await p.evaluate(marked), [!stops, !stops])
    // a blend may reach every region; a filter of what lies behind stays in its box, which is over the first one alone when it is short: the other comes back
    await p.evaluate('skip(500)')
    await tick(3, 16)
    assert.deepEqual(await p.evaluate(marked), [
      !stops,
      !stops || (mix !== BLEND && holder === 'BESIDE'),
    ])
  })
// In WebKit each of these lets the blend out: at one pixel 230 becomes 255 (Playwright's 2413). Chromium keeps it in, so here the browser does not say what it is; run in WebKit, the same tests show the pixels too.
for (const [name, holder] of [
  ['with no height', ''],
  ['off screen', 'height:50px;top:2000px;'],
  ['hidden, with a shown child', 'height:50px;visibility:hidden;'],
  ['with grain', 'height:640px;margin-top:-640px;'],
] as const)
  test(`only Chromium is known to keep a blend in its layer: elsewhere a blend stops every shader, in a layer ${name}`, async t => {
    const { p, start, tick } = await setup(t, middle)
    await p.evaluate(`delete Navigator.prototype.userAgentData;
      document.head.append(Object.assign(document.createElement('style'),{textContent:'.grainy::before{content:"";position:absolute;inset:0;z-index:-1;pointer-events:none;background:#8881;mix-blend-mode:overlay}'}))`)
    await start()
    await tick(60, 16)
    await p.evaluate(
      `{const over=document.createElement('div');over.style.cssText='position:relative;isolation:isolate;${holder}';${name === 'with grain' ? `over.className='grainy';` : ''}window.mixer=document.createElement('div');over.append(mixer);document.querySelector('main').append(over);
        mixer.style.cssText='position:absolute;visibility:visible;left:0;width:320px;height:640px;${light}';mixer.style.top=-over.getBoundingClientRect().top-scrollY+'px'}`,
    )
    // in place before it has its blend, which is what stops them
    await p.evaluate('skip(500)')
    await tick(3, 16)
    if (name !== 'with grain')
      assert.deepEqual(await p.evaluate(marked), [true, true])
    await p.evaluate(`mixer.style.cssText+=';${BLEND}'`)
    await tick(3, 16)
    assert.deepEqual(await p.evaluate(marked), [false, false])
  })
// A layer counts only where the browser is Chromium by both signs: its brand, and the CSS property `overlay`. A stand-in for one is not enough.
for (const [name, without] of [
  [
    'another brand',
    `Object.defineProperty(navigator,'userAgentData',{value:{brands:[{brand:'Safari',version:'30'}]}})`,
  ],
  [
    'a brand list that is not there',
    `Object.defineProperty(navigator,'userAgentData',{value:undefined})`,
  ],
  [
    'no such CSS property',
    `{const can=CSS.supports.bind(CSS);CSS.supports=(...a)=>a[0]!=='overlay'&&can(...a)}`,
  ],
  ['both signs', ''],
] as const)
  test(`a blend held in a layer, in a browser with ${name}`, async t => {
    const { p, start, tick } = await setup(t, middle)
    await p.evaluate(`{${without}}`)
    await p.evaluate(
      `{const over=document.createElement('div');over.style.cssText='position:relative;isolation:isolate';over.innerHTML='<div style="height:40px;${light};${BLEND}"></div>';document.querySelector('main').append(over)}`,
    )
    await start()
    await tick(3, 16)
    const held = name === 'both signs'
    assert.deepEqual(await p.evaluate(marked), [held, held])
  })
// The browser paints these above the page, out of every layer around them.
for (const [tag, show] of [
  ['div popover=manual', 'showPopover'],
  ['dialog', 'showModal'],
] as const)
  test(`a blend in the browser's top layer is in no other layer: ${show}`, async t => {
    const { p, start, tick } = await setup(t, middle)
    await start()
    await tick(3, 16)
    await p.evaluate(
      `{const over=document.createElement('div');over.style.cssText='position:relative;isolation:isolate';over.innerHTML='<${tag} style="inset:0 auto auto 0;margin:0;border:0;padding:0;width:320px;height:200px;${light};${BLEND}"></${tag.split(' ')[0]}>';document.querySelector('main').append(over);window.mixer=over.firstChild}`,
    )
    await tick(3, 16)
    // closed, it is not there
    assert.deepEqual(await p.evaluate(marked), [true, true])
    await p.evaluate(`mixer.${show}()`)
    await tick(3, 16)
    assert.deepEqual(await p.evaluate(marked), [false, false])
    // a layer inside it still keeps a blend, as nothing takes that one out
    await p.evaluate(
      `mixer.style.mixBlendMode='normal';mixer.innerHTML='<div style="isolation:isolate"><div style="height:40px;${light};${BLEND}"></div></div>';skip(500)`,
    )
    await tick(3, 16)
    assert.deepEqual(await p.evaluate(marked), [true, true])
  })
test('a region that leaves the window, or a hidden tab, stops no other', async t => {
  const { p, start, tick } = await setup(t, middle)
  await start()
  await tick(3, 16)
  await p.evaluate(`document.querySelectorAll('canvas').forEach(c=>c.first=1)`)
  const kept = `[...document.querySelectorAll('canvas')].map(c=>c.first)`
  await p.evaluate(`owners[0].style.cssText+=';position:relative;left:-5000px'`)
  await tick(3, 16)
  assert.deepEqual(await p.evaluate(kept), [1, 1])
  await p.evaluate(
    `Object.defineProperty(document,'hidden',{value:true,configurable:true});document.dispatchEvent(new Event('visibilitychange'));delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))`,
  )
  await tick(3, 16)
  assert.deepEqual(await p.evaluate(kept), [1, 1])
})
test('a region that the list of the page does not hold stays as it is, and the others draw', async t => {
  const { p, start, tick } = await setup(t, middle)
  await p.evaluate(`owners[0].dataset.culmGpu='9'`)
  await start()
  await tick(3, 16)
  assert.deepEqual(await p.evaluate(marked), [false, true])
})
test('a drawing that is on its way when another region stops waits half a second too', async t => {
  const { p, start, tick } = await setup(t, middle)
  await p.evaluate(`owners[1].style.visibility='hidden'`)
  await start()
  await tick(30, 16)
  await p.evaluate(
    `owners[1].style.visibility='visible';window.timers=setTimeout;window.setTimeout=(f,ms)=>ms===1500?1e9:timers(f,ms);held=true`,
  )
  await tick(1, 16)
  await p.evaluate(`owners[0].style.filter='invert(1)'`)
  await tick(1, 16)
  await p.evaluate(`owners[0].style.filter='';held=false;release()`)
  assert.deepEqual(await p.evaluate(marked), [false, false])
  await tick(28, 16)
  assert.deepEqual(await p.evaluate(marked), [false, false])
  await p.evaluate('skip(60)')
  await tick(3, 16)
  assert.deepEqual(await p.evaluate(marked), [true, true])
})
test('the page’s pixels are counted in the size a region is drawn at, not the one a scale shows', async t => {
  const { p, start, tick } = await setup(t, middle, false, 2560)
  await p.evaluate(
    `window.grid=0;{const post=Worker.prototype.postMessage;Worker.prototype.postMessage=function(m,...a){grid=m[0][0][3];return post.call(this,m,...a)}}`,
  )
  await start()
  await tick(2, 16)
  await p.evaluate(
    `owners[1].style.visibility='hidden';owners[0].style.transform='scale(9)';grid=0`,
  )
  await tick(2, 16)
  assert.equal(await p.evaluate('grid'), 1)
  await p.evaluate(
    `grid=0;owners[0].style.transform='';owners[1].style.visibility='';owners[1].style.height='8000px';document.querySelector('main').style.cssText+=';transform:scale(.05);transform-origin:0 0'`,
  )
  await tick(2, 16)
  assert.equal(await p.evaluate('grid'), 0.5)
})
test('a region that changes size has the others drawn on a new grid only a few times, and never on a finer one again', async t => {
  const { p, start } = await setup(t, middle, false, 2560)
  await p.evaluate(
    `window.grids=[];{const post=Worker.prototype.postMessage;Worker.prototype.postMessage=function(m,...a){if(grids.at(-1)!==m[0][0][3])grids.push(m[0][0][3]);return post.call(this,m,...a)}}`,
  )
  await start()
  await p.evaluate(
    `(async()=>{for(let i=0;i<=600;i++){owners[1].style.height=320+(i>300?600-i:i)*40+'px';if(i%6===0)await ticks(1,16)}})()`,
  )
  // 2,560 pixels wide: 8,388,608 pixels are full at a height of 3,276 and, on a grid of half of that, at 6,553
  assert.deepEqual(
    (await p.evaluate<number[]>('grids')).map(g => +g.toFixed(3)),
    [1, 0.707, 0.5],
  )
})
test('the pointer and the size are the region’s own: 0 to 1 from its bottom left, and CSS pixels at any quality', async t => {
  const { p, start, tick } = await setup(
    t,
    `vec4 shade(vec2 uv){return vec4(length((uv-u_pointer)*u_resolution)<12.0?1.0:0.0,u_resolution.x==320.0&&u_resolution.y==320.0?1.0:0.0,0.0,1.0);}`,
  )
  await p.setViewport(320, 500)
  await p.evaluate('scrollTo(0,130)')
  await start()
  await p.evaluate(
    `dispatchEvent(new PointerEvent('pointermove',{clientX:240,clientY:300}))`,
  )
  await tick(420, 24)
  const [on, off, inFirst] = await colors(p, [
    [240, 300],
    [200, 300],
    [240, 100],
  ])
  assert.ok(on![0]! > 250 && on![1]! > 250, String(on))
  assert.ok(off![0]! < 5 && off![1]! > 250, String(off))
  // outside the first region it goes below 0
  assert.ok(inFirst![0]! < 5, String(inFirst))
})
test('a region of 1440 x 900 on a screen of scale 2 is drawn at every pixel of it, until the page was too slow once', async t => {
  const { p, start, tick } = await setup(t, middle, false, 1440)
  await p.setViewport(1440, 900, 2)
  await p.evaluate(
    `(()=>{const wait=setTimeout;window.setTimeout=(f,ms)=>ms===1500?1e9:wait(f,ms);owners[0].style.height='900px';owners[1].remove()})()`,
  )
  const size = `(e=>[e.width,e.height])(document.querySelector('canvas'))`
  await start()
  await tick(2, 16)
  // the second owner, no longer on the page, has no size and takes no part of the pixels
  assert.deepEqual(await p.evaluate(size), [2880, 1800])
  await tick(20, 40)
  assert.equal(await p.evaluate(`document.querySelector('canvas')`), null)
  await p.evaluate(
    `window.later=Date.now()+15000;Date.now=()=>later;new Promise(r=>setTimeout(r,600))`,
  )
  await tick(2, 16)
  assert.deepEqual(await p.evaluate(size), [1440, 900])
})
// A stop throws the slow climb of the limiter away, so it is the one change of light that may be large. A loop that passes over a region every 217 ms would make ten of them in a second.
for (const where of [
  'alone',
  'beside another one',
  'over another one',
  'where storage is denied',
])
  test(`a region that something stops again and again: nothing starts within half a second of a stop, ${where}`, async t => {
    const { p, start, tick } = await setup(t, middle)
    await p.evaluate(`(()=>{
      if(${where === 'alone'})owners[1].style.visibility='hidden';
      if(${where === 'over another one'})owners[1].style.marginTop='-320px';
      if(${where === 'where storage is denied'})Object.defineProperty(window,'localStorage',{get(){throw Error('denied')}});
      window.mover=Object.assign(document.createElement('div'),{style:'position:absolute;top:0;left:400px;width:60px;height:60px;backdrop-filter:invert(1)'});
      document.querySelector('main').append(mover);
      window.turns=[];new MutationObserver(rs=>rs.forEach(r=>{const on=r.oldValue===null;if(on===r.target.hasAttribute('data-gpu-painted'))turns.push([owners.indexOf(r.target),on,Date.now()])}))
        .observe(document.querySelector('main'),{subtree:true,attributes:true,attributeFilter:['data-gpu-painted'],attributeOldValue:true})
    })()`)
    await start()
    // the block lies over the first region, and over both where they overlap, but the second one is let through
    if (where === 'over another one')
      await p.evaluate(
        `(()=>{const box=owners[1].getBoundingClientRect.bind(owners[1]);owners[1].getBoundingClientRect=()=>{const b=box();return new DOMRect(b.x+100,b.y,b.width-100,b.height)}})()`,
      )
    // where two regions take turns, long enough for each to have its turn
    const [off, over] = where === 'over another one' ? [40, 40] : [10, 3]
    for (let i = 0; i < 320 / (off + over); i++) {
      await p.evaluate(`mover.style.left='400px'`)
      await tick(off, 16)
      await p.evaluate(`mover.style.left='20px'`)
      await tick(over, 16)
    }
    const turns =
      await p.evaluate<[owner: number, on: boolean, at: number][]>('turns')
    const stops = turns.filter(([, on]) => !on)
    assert.ok(stops.length >= 3, JSON.stringify(turns))
    const waits = turns.flatMap(([, on, at], i) => {
      const last = turns.slice(0, i).findLast(q => !q[1])
      return on && last ? [at - last[2]] : []
    })
    assert.ok(waits.length >= 2, JSON.stringify(turns))
    assert.ok(
      waits.every(ms => ms >= 500),
      JSON.stringify(waits),
    )
    // nothing passes over that one, and it stops in the same picture each time
    if (where === 'beside another one')
      for (const at of new Set(stops.map(q => q[2])))
        assert.equal(stops.filter(q => q[2] === at).length, 2)
    if (where === 'over another one')
      assert.deepEqual([...new Set(stops.map(q => q[0]))].sort(), [0, 1])
  })

test('overlapping foreground layers lie over the shader; a clipped background does not seed an opaque padding fringe', async t => {
  const { p, start, tick } = await setup(t, middle)
  await p.evaluate(
    `owners[0].children[1].style.marginTop='-35px';owners[0].children[1].style.background='#000';owners[1].style.padding='30px';owners[1].style.backgroundClip='content-box';document.querySelector('main').style.backgroundColor='#112233'`,
  )
  const pt: Point[] = [[15, 470]]
  const stat = await samples(p, pt)
  assert.equal(stat[0], 17)
  await start()
  await tick(3)
  assert.deepEqual(await p.evaluate(marked), [true, true])
  assert.ok(Math.abs((await samples(p, pt))[0] - stat[0]) <= 1)
})
for (const hz of [30, 60, 120])
  test(`stationary half-white foreground and actual antialiased glyphs at ${hz} Hz`, async t => {
    const { p, start, tick } = await setup(
      t,
      'vec4 shade(vec2 uv){return vec4(float(u_set_speed>0.0));}',
    )
    await p.evaluate(
      `owners[0].style.backgroundColor='#000';const h=owners[0].querySelector('h1');h.style.cssText='font:32px/52px Arial;color:white;background:rgba(255,255,255,.5);margin:0;width:320px;height:52px';`,
    )
    const row: Point[] = Array.from({ length: 320 * 48 }, (_, i) => [
      i % 320,
      Math.floor(i / 320),
    ])
    const mask = await samples(p, row)
    const idx = mask
      .map((v, i) => (v > 135 && v < 230 ? i : -1))
      .filter(i => i >= 0)
    assert.ok(idx.length > 30)
    const pts: Point[] = [
      [318, 3],
      [40, 190],
      ...idx.slice(0, 160).map(i => row[i]),
      [318, 600],
    ]
    const stat = await samples(p, pts)
    assert.equal(stat[0], 128)
    await p.evaluate(`void(window.mark=${JSON.stringify(frameMark)})`)
    await start()
    await tick(1)
    let prev = stat,
      maxJump = 0
    const frames = []
    for (let n = 0; n < (hz === 30 ? 7 : hz === 60 ? 18 : 36); n++) {
      await tick(1, 1000 / hz)
      let now: number[], shown: number
      // the first drawing was before the loop
      for (let tries = 0; ; tries++) {
        ;[shown, ...now] = await samples(p, [markAt, ...pts])
        if (shown === (n + 2) * 6) break
        assert.ok(tries < 40, `drawing ${n + 2} is not shown: ${shown / 6}`)
      }
      maxJump = Math.max(maxJump, ...now.map((c, i) => Math.abs(c - prev[i])))
      frames.push(now[0])
      prev = now
    }
    assert.ok(maxJump <= 1, JSON.stringify({ hz, maxJump, frames }))
    assert.ok(
      prev[0] > stat[0] &&
        prev[1] > stat[1] &&
        prev.slice(2, -1).some((c, i) => c > stat[i + 2]) &&
        prev.at(-1)! < stat.at(-1)!,
    )
    t.diagnostic(
      JSON.stringify({
        hz,
        maxJump,
        half: frames,
        bare: prev[1],
        aa: prev[2],
        aaStart: stat[2],
        bright: [stat.at(-1), prev.at(-1)],
      }),
    )
  })
test('actual lit neighbours survive a shader resolution decrease on the same screen grid', async t => {
  const { p, start, tick } = await setup(t, alternating)
  const pts: Point[] = [
    [24, 160],
    [25, 160],
    [26, 160],
    [27, 160],
  ]
  await start()
  await tick(1100, 1000 / 61)
  const before = await samples(p, pts)
  assert.deepEqual(before, [0, 255, 0, 255])
  await tick(8, 32)
  const pre = await samples(p, pts)
  await tick(1, 32)
  const post = await samples(p, pts)
  assert.equal(await p.evaluate('work.at(-1)'), 160)
  // the eighth slow frame already draws with fewer pixels, and may have earned its code
  assert.ok(
    pre.every((v, i) => Math.abs(v! - before[i]!) <= 1),
    JSON.stringify({ before, pre }),
  )
  assert.ok(
    pre.every((v, i) => Math.abs(v - post[i]) <= 1),
    JSON.stringify({ pre, post }),
  )
  await tick(15, 16)
  const later = await samples(p, pts)
  assert.notDeepEqual(later, post)
  // `u_resolution` keeps the region's own size, so each pixel of the smaller drawing falls on a lit line:
  // the dark ones rise, by no more than 15 frames of 16 ms earn
  assert.deepEqual([later[1], later[3]], [255, 255])
  for (const i of [0, 2])
    assert.ok(
      later[i] > post[i] && later[i] - post[i] <= 7,
      JSON.stringify({ post, later }),
    )
  t.diagnostic(JSON.stringify({ before, pre, post, later }))
})
test('same-box changed fallback while the first frame is pending is not uncovered by that ACK', async t => {
  const { p, start, tick } = await setup(t, middle)
  await p.evaluate('window.held=true')
  await start()
  await tick(1)
  await p.evaluate(
    `owners[0].style.backgroundColor='rgb(12,12,12)';held=false;release()`,
  )
  await tick(1)
  assert.deepEqual(await p.evaluate(marked), [true, true])
  assert.equal((await samples(p, [[40, 160]]))[0], 12)
  await tick(6)
  const newer = (await samples(p, [[40, 160]]))[0]!
  assert.ok(newer > 12 && newer <= 18, String(newer))
})
for (const wake of ['nested scroll', 'viewport growth'] as const)
  test(`an edge-touching owner sleeps and then paints on ${wake}`, async t => {
    const { p, start, tick } = await setup(t, middle)
    await p.setViewport(320, 240)
    await p.evaluate(`(()=>{
    const main=document.querySelector('main'),port=document.createElement('div');
    main.replaceWith(port);port.append(main);port.style.cssText='height:100vh;overflow:auto';
    main.style.paddingTop='240px';
  })()`)
    assert.equal(await p.evaluate('owners[0].getBoundingClientRect().top'), 240)
    await start()
    // Let Chromium deliver its initial observers at zero intersection area.
    await p.evaluate('paint()')
    await tick(1)
    assert.deepEqual(
      await p.evaluate(
        '[framePending(),workerCount,document.querySelectorAll("canvas").length]',
      ),
      [false, 0, 0],
    )
    if (wake === 'nested scroll')
      await p.evaluate(
        `document.querySelector('main').parentElement.scrollTop=120`,
      )
    else await p.setViewport(320, 360)
    await p.evaluate('paint()')
    assert.deepEqual(
      await p.evaluate(
        '[scrollY,innerHeight-owners[0].getBoundingClientRect().top,owners[0].offsetHeight]',
      ),
      [0, 120, 320],
    )
    await tick(2)
    assert.deepEqual(await p.evaluate(marked), [true, false])
    assert.equal(
      await p.evaluate('document.querySelectorAll("canvas").length'),
      1,
    )
  })
test('blocked patterned owners submit no empty frames', async t => {
  const { p, start, tick } = await setup(t, middle, true)
  await p.evaluate(`owners.forEach(e=>e.style.filter='contrast(2)')`)
  await start()
  await tick(4, 120)
  assert.equal(await p.evaluate('workerCount'), 0)
  await p.evaluate(`owners[1].style.filter='';`)
  await p.evaluate(`new Promise(r=>setTimeout(r,530))`)
  await tick(18, 120)
  assert.ok(await p.evaluate('draws.length>0 && draws.every(n=>n===1)'))
  assert.ok(
    await p.evaluate(
      `localStorage['culm:slow']>Date.now() && !document.querySelector('canvas')`,
    ),
  )
})
for (const scheme of ['light', 'dark'] as const)
  test(`survey SVG begins moving toward the real contour in ${scheme}; independent patterned owner retains readable text`, async t => {
    const { p, start, tick } = await setup(t, contours.source, true, 392)
    await p.setScheme(scheme)
    await p.evaluate(
      `owners[1].style.backgroundImage='linear-gradient(90deg,#111 50%,#eee 50%)';owners[1].querySelector('h1').style.cssText='margin:0;font:32px/52px Arial;color:#fff;background:rgba(255,255,255,.5)'`,
    )
    const pts: Point[] = [
      ...Array.from({ length: 40 }, (_, i): Point => [4 + 9 * i, 170]),
      [30, 490],
      [300, 490],
      [30, 323],
      [300, 323],
    ]
    const stat = await samples(p, pts)
    const expected = (x: number, y: number, s: number) =>
      Math.round(
        255 *
          (0.6 +
            0.2 *
              Math.sin(
                ((Math.floor((x + 0.5) * s) + 0.5) / (392 * s)) * 24 +
                  Math.sin(
                    ((Math.floor((320 - y - 0.5) * s) + 0.5) / (320 * s)) * 9,
                  ),
              )),
      )
    const target = pts.slice(0, 40).map(([x, y]) => expected(x, y, 0.25))
    await start()
    await tick(1)
    assert.deepEqual(await samples(p, pts), stat)
    let first: number[] | undefined,
      firstFrame = 0,
      markedFrame = 0,
      firstWall = 0,
      markWall = 0
    const wall = performance.now()
    for (let n = 1; n <= 18; n++) {
      await tick(1)
      if (!markedFrame && (await p.evaluate<boolean[]>(marked))[0]) {
        markedFrame = n
        markWall = performance.now() - wall
      }
      const s = await samples(p, pts)
      if (
        !first &&
        target.some((v, i) => Math.abs(v - s[i]) < Math.abs(v - stat[i]))
      ) {
        first = s
        firstFrame = n
        firstWall = performance.now() - wall
      }
    }
    const early = await samples(p, pts)
    await tick(800)
    const later = await samples(p, pts)
    assert.ok(
      first && markedFrame && firstFrame <= 18,
      JSON.stringify({ firstFrame, markedFrame, stat, early, later }),
    )
    assert.ok(
      early[40] > stat[40] &&
        early[41] < stat[41] &&
        early[41] - early[40] > 190,
      JSON.stringify({ stat, early }),
    )
    assert.ok(
      target.some((v, i) => v > early[i] && early[i] > stat[i]) &&
        target.some((v, i) => v < early[i] && early[i] < stat[i]),
    )
    for (let i = 40; i < 44; i++) {
      const [x, y] = pts[i]
      const goal = expected(x, y - 320, 1)
      assert.ok(
        Math.abs(later[i] - (i < 42 ? goal : (255 + goal) / 2)) <= 1.5,
        JSON.stringify({ i, goal, later }),
      )
    }
    t.diagnostic(
      JSON.stringify({
        firstFrame,
        markedFrame,
        firstWall,
        markWall,
        changed: first!.slice(0, 40).filter((v, i) => v !== stat[i]).length,
        stat: stat.slice(40),
        early: early.slice(40),
        later: later.slice(40),
      }),
    )
  })
test('of two regions that overlap, the first one draws; two that only touch both do', async t => {
  const { p, start, tick } = await setup(t, middle)
  await start()
  await tick(3)
  assert.deepEqual(await p.evaluate(marked), [true, true])
  await p.evaluate(`owners[1].style.marginTop='-40px'`)
  await tick(2)
  assert.deepEqual(await p.evaluate(marked), [false, false])
  await p.evaluate('skip(500)')
  await tick(2)
  assert.deepEqual(await p.evaluate(marked), [true, false])
  // the second one draws while the first cannot, and gives way again
  await p.evaluate(`owners[0].style.filter='invert(1)'`)
  await tick(2)
  // neither, for half a second
  assert.deepEqual(await p.evaluate(marked), [false, false])
  await p.evaluate('skip(500)')
  await tick(2)
  assert.deepEqual(await p.evaluate(marked), [false, true])
  await p.evaluate(`owners[0].style.filter=''`)
  await tick(2)
  assert.deepEqual(await p.evaluate(marked), [false, false])
  await p.evaluate('skip(500)')
  await tick(2)
  assert.deepEqual(await p.evaluate(marked), [true, false])
  await p.evaluate(`owners[1].style.marginTop=''`)
  await tick(2)
  assert.deepEqual(await p.evaluate(marked), [true, true])
})
