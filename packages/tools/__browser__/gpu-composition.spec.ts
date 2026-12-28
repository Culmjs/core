import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { compilePage, createRegistry } from '@culmjs/core'
import { node, siteWith, text } from '../../core/__tests__/kit.ts'
import { openBrowser, type Page } from '../src/measure/browser.ts'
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
  const b = await openBrowser()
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
    const B=Blob;window.Blob=class extends B{constructor(parts,o){super(o?.type==='text/javascript'?['const post=postMessage.bind(self);postMessage=m=>{setTimeout(post,0,m)};',window.mark??'',...parts]:parts,o)}};
    window.owners=[...document.querySelectorAll('[data-culm-gpu]')];
    const raf=requestAnimationFrame;window.paint=()=>new Promise(r=>raf(()=>raf(r)));
    // the clock runs with the frames that tick() makes; skip() lets a wait pass, and its timer ends at once
    const clock=Date.now,timer=setTimeout;let ahead=0;Date.now=()=>clock()+ahead;window.setTimeout=(f,ms)=>timer(f,ms===500?0:ms);
    window.skip=ms=>new Promise(r=>{ahead+=ms;timer(r,5)});
    let next,at=100,ack;window.requestAnimationFrame=f=>{next=f;return 1};
    window.framePending=()=>!!next;
    window.workerCount=0;window.work=[];window.draws=[];window.members=[];window.held=false;
    window.Worker=class extends Worker{constructor(...a){super(...a);workerCount++;
      this.addEventListener('message',e=>{if(e.data!==1)throw Error('GL failed: '+e.data);if(ack)setTimeout(ack,0)})}
      postMessage(msg,...a){work.push(msg[0]);draws.push(msg[2].length);members.push(msg[2].map(r=>r[4]));super.postMessage(msg,...a)}
      set onmessage(f){super.onmessage=e=>{if(held)window.release=()=>f(e);else f(e)}}};
    window.ticks=async(n,dt=1000/60)=>{for(let i=0;i<n;i++){
      const prev=work.length,cb=next;next=null;ahead+=dt;if(!cb){await new Promise(r=>timer(r,0));continue}
      const done=new Promise(r=>ack=r);cb(at+=dt);if(work.length>prev)await done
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
// Two drawings can still reach the page together. This paints the number of the drawing, times 6, near the bottom left corner of the second owner, so that a test can tell which one a screenshot shows.
const frameMark = `(()=>{const P=WebGL2RenderingContext.prototype,blit=P.blitFramebuffer;let n=0;
  P.blitFramebuffer=function(...a){blit.apply(this,a);this.enable(this.SCISSOR_TEST);this.scissor(4,a[3]-636,8,8);this.clearColor(++n*6/255,0,0,1);this.clear(this.COLOR_BUFFER_BIT);this.clearColor(0,0,0,0);this.disable(this.SCISSOR_TEST)}})();`
const markAt: Point = [7, 631]
const marked = `owners.map(e=>e.hasAttribute('data-gpu-painted'))`
const alternating =
  'vec4 shade(vec2 uv){return vec4(vec3(float(int(uv.x*u_resolution.x)%2)),0.0);}'
const middle = 'vec4 shade(vec2 uv){return vec4(vec3(0.5),0.0);}'
test('mixed plane keeps all four CSS borders and an escaping builtin heading above its neighbour', async t => {
  const { p, start, tick } = await setup(
    t,
    contours.source,
    false,
    320,
    () => [],
    true,
  )
  await p.evaluate(`(()=>{
    const [s]=owners; s.style.cssText+=';overflow:visible;border-style:solid;border-width:3px 7px 11px 5px;border-color:#26c transparent #0988 #a34';
    const h=s.querySelector('h1'), branch=document.createElement('div');
    h.before(branch);branch.append(h);s.querySelector('p').style.visibility='hidden';
    h.style.cssText='position:fixed;top:302px;left:8px;width:140px;height:46px;margin:0;background:#245678;font:16px/20px Arial;color:white;text-shadow:1px 1px 2px black;z-index:5';
  })()`)
  const borders: Point[] = [
    [180, 1],
    [318, 100],
    [180, 315],
    [2, 100],
  ]
  const foreground = { x: 10, y: 304, w: 130, h: 40 }
  const hit = `document.elementFromPoint(40,330)===owners[0].querySelector('h1')`
  assert.equal(await p.evaluate(hit), true)
  const before = await colors(p, borders)
  const copy = Buffer.from(await p.screenshot(foreground))
  await start()
  await tick(8, 20)
  assert.deepEqual(await p.evaluate(marked), [true, true])
  assert.equal(await p.evaluate(hit), true)
  assert.deepEqual(Buffer.from(await p.screenshot(foreground)), copy)
  assert.deepEqual(await colors(p, borders), before)
  const [builtin, limited] = await samples(p, [
    [80, 150],
    [80, 510],
  ])
  assert.notEqual(builtin, 153)
  assert.ok(limited < 239 && limited > 230)
  assert.deepEqual(
    await p.evaluate(
      '[workerCount,document.querySelectorAll("canvas").length]',
    ),
    [1, 1],
  )
  // The neighbour has the same validated shader source, but no builtin
  // identity. Altering the public DOM marker cannot grant its exception.
  await p.evaluate(
    `owners[1].dataset.gpuRun='1';owners[1].style.border='2px solid transparent'`,
  )
  await tick(2)
  assert.deepEqual(await p.evaluate(marked), [true, false])
  await p.evaluate(
    `owners[1].style.border='';owners[1].querySelector('h1').style.textShadow='0 1px black'`,
  )
  await tick(2)
  assert.deepEqual(await p.evaluate(marked), [true, false])
  assert.deepEqual(p.errors, [])
})
test('a covered main background change preserves active history and the paint marker', async t => {
  const { p, start, tick } = await setup(
    t,
    'vec4 shade(vec2 uv){return vec4(vec3(u_pointer.x>0.0?1.0:0.8),1.0);}',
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
    `dispatchEvent(new PointerEvent('pointermove',{clientX:42}))`,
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
test('foreground promotion preserves authored negative-z paint or leaves its owner static', async t => {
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
  assert.deepEqual(dark, [24, 239])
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
      lightMarkers: [false, true],
      marked: [false, false],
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
    await p.evaluate(
      `owners[1].style.marginTop='${group % 2 ? '0' : '900px'}';skip(500)`,
    )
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
      `document.querySelectorAll('canvas:not([hidden]),[data-gpu-painted]').length`,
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
      `owners.forEach((e,j)=>e.style.visibility=j===${i}?'visible':'hidden');skip(500)`,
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
      `draws.every(n=>n===1) && document.querySelector('canvas').hidden && localStorage['culm:slow']>Date.now()`,
    ),
  )
})
test('resuming from hidden starts a fresh slow window charged to the preceding completed draws', async t => {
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
  await p.evaluate('skip(500)')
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
      `document.querySelector('canvas').hidden && localStorage['culm:slow']>Date.now()`,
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
test('a scroll that uncovers nothing new keeps the drawing; one that does starts it again', async t => {
  const { p, start, tick } = await setup(
    t,
    'vec4 shade(vec2 uv){return vec4(vec3(u_set_speed>0.0?1.0:0.2),1.0);}',
  )
  await p.setViewport(320, 520)
  // the title stays in sight: a shader paints only behind content a visitor can see
  await p.evaluate(
    `owners[1].style.visibility='hidden';owners[0].querySelector('h1').style.marginTop='200px'`,
  )
  const at: Point[] = [[300, 180]]
  const [fallback] = await samples(p, at)
  await start()
  let [v] = await samples(p, at)
  // a frame the busy worker skips is no step for the limiter
  for (let i = 0; i < 60 && v! <= 200; i++) {
    await tick(10, 16)
    ;[v] = await samples(p, at)
  }
  assert.ok(v! > 200, String(v))
  // the last drawings may reach the page late
  for (let last = 0; last !== v; [v] = await samples(p, at)) last = v!
  // the region leaves by the top: every pixel it still covers was its own
  for (const y of [40, 80, 120]) {
    await p.evaluate(`scrollTo(0,${y})`)
    for (let i = 0; i < 4; i++) {
      await tick(1, 16)
      assert.deepEqual(await p.evaluate(marked), [true, false])
      const [now] = await samples(p, at)
      assert.ok(Math.abs(now! - v!) <= 1, `${y}: ${v} ${now}`)
      v = now
    }
  }
  await p.evaluate('scrollTo(0,40)')
  await tick(1, 16)
  const [again] = await samples(p, at)
  assert.ok(Math.abs(again! - fallback!) <= 1, `${fallback} ${again}`)
  await p.evaluate('skip(500)')
  await tick(4, 16)
  assert.deepEqual(await p.evaluate(marked), [true, false])
  assert.equal(await p.evaluate('workerCount'), 1)
})
// Two regions of one flat colour that touch, both under an orange shader: a pixel of the window is flat (34) or on its way to orange (255), whichever region holds it.
async function touching(t: TestContext) {
  const { p, start, tick } = await setup(
    t,
    'vec4 shade(vec2 uv){return vec4(1.0,0.6,0.0,1.0);}',
  )
  await p.setViewport(320, 600)
  await p.evaluate(`(()=>{
    owners.forEach((e,i)=>{
      e.style.cssText+=';background:#224466;height:'+(i?1400:600)+'px';
      e.querySelector('p').style.display='none';
      e.querySelector('h1').style.cssText='margin:0;padding-top:'+(i?200:450)+'px;font:20px/24px Arial;color:#224466'});
    // the host gives up on an answer after 1.5 s of real time, and screenshots take their own
    const wait=setTimeout;window.setTimeout=(f,ms)=>ms===1500?1e9:wait(f,ms)
  })()`)
  await start()
  const column = Array.from({ length: 30 }, (_, i): Point => [310, i * 20 + 5])
  // every pixel in sight at the shader's own colour, at this place on the page
  const grow = async (y: number) => {
    await p.evaluate(
      `(scrollTo(0,${y}),window.release&&(release(),release=null),held=false,skip(500))`,
    )
    await tick(420, 24)
    const full = (await samples(p, column)) as number[]
    assert.ok(
      full.every(v => v === 255),
      JSON.stringify(full),
    )
    return full
  }
  await grow(0)
  const step = async (y: number, late: boolean) => {
    await p.evaluate(
      `(scrollTo(0,${y}),window.release&&!${late}&&(release(),release=null),held=${late},skip(500))`,
    )
    await tick(1, 16)
    return (await samples(p, column)) as number[]
  }
  return { p, step, grow }
}

test('a region that scrolls into view during a late answer never shows what its neighbour drew', async t => {
  const { p, step } = await touching(t)
  const seen: number[][] = []
  // its first drawing is sent at 250; the answer comes three frames later, after two more scrolls
  for (const [y, late] of [
    [250, true],
    [330, true],
    [335, true],
    [340, false],
    [340, false],
    [340, false],
  ] as const)
    seen.push(await step(y, late))
  // the strip that went from the first region to the second one between the drawing and the answer
  const strip = seen.map(v => v[15]!)
  assert.deepEqual(strip.slice(1, 4), [34, 34, 34], JSON.stringify(strip))
  assert.ok(strip[5]! <= 36, JSON.stringify(strip))
  assert.deepEqual(await p.evaluate(marked), [true, true])
})

test('scrolling to and fro with late answers never brings a shader back at once', async t => {
  const { p, step, grow } = await touching(t)
  for (const [from, frames, path] of [
    // away and back before one answer
    [0, 3, [0, 300, 0, 0, 0]],
    [330, 4, [330, 250, 330, 340, 330, 330]],
    // and across the edge again and again, with answers one to three frames late
    [0, 2, [250, 330, 340, 250, 330, 0, 300, 0, 260, 340, 0]],
    [330, 3, [340, 250, 330, 0, 340, 200, 340, 250, 330, 0, 330]],
    [250, 4, [330, 340, 250, 340, 330, 250, 0, 250, 330, 340, 250]],
  ] as const) {
    let last: number[] = await grow(from)
    for (const [n, y] of path.entries()) {
      const now = await step(y, n % frames !== frames - 1)
      now.forEach((v, i) =>
        assert.ok(
          v <= last[i]! + 1,
          JSON.stringify({ from, n, y, i, was: last[i], v }),
        ),
      )
      last = now
    }
  }
  assert.equal(await p.evaluate('workerCount'), 1)
})
// A stop throws the slow climb of the limiter away, so it is the one change of light that may be large. A loop that passes over a region every 217 ms would make ten of them in a second.
for (const alone of [true, false])
  test(`a region that something stops again and again starts half a second after each stop, ${alone ? 'alone' : 'beside one that goes on'}`, async t => {
    const { p, start, tick } = await setup(t, middle)
    await p.evaluate(`(()=>{
      if(${alone})owners[1].style.visibility='hidden';
      window.mover=Object.assign(document.createElement('div'),{style:'position:absolute;top:0;left:400px;width:60px;height:60px;background:#777'});
      document.querySelector('main').append(mover);
      window.turns=[];new MutationObserver(rs=>rs.forEach(r=>turns.push([r.target===owners[0]?0:1,r.oldValue===null,Date.now()])))
        .observe(document.querySelector('main'),{subtree:true,attributes:true,attributeFilter:['data-gpu-painted'],attributeOldValue:true})
    })()`)
    await start()
    for (let i = 0; i < 14; i++) {
      await p.evaluate(`mover.style.left='400px'`)
      await tick(10, 16)
      await p.evaluate(`mover.style.left='20px'`)
      await tick(3, 16)
    }
    const turns =
      await p.evaluate<[owner: number, on: boolean, at: number][]>('turns')
    const first = turns.filter(
      ([owner, on], i, all) =>
        owner === 0 && on !== all.slice(0, i).findLast(q => q[0] === 0)?.[1],
    )
    const waits = first.flatMap(([, on, at], i) =>
      on && i ? [at - first[i - 1]![2]] : [],
    )
    assert.ok(waits.length >= 2, JSON.stringify(turns))
    assert.ok(
      waits.every(ms => ms >= 500),
      JSON.stringify(waits),
    )
    assert.equal(turns.filter(([owner]) => owner === 1).length, alone ? 0 : 1)
  })

test('overlapping foreground layers stay static; a clipped background does not seed an opaque padding fringe', async t => {
  const { p, start, tick } = await setup(t, middle)
  await p.evaluate(
    `owners[0].children[1].style.marginTop='-35px';owners[0].children[1].style.background='#000';owners[1].style.padding='30px';owners[1].style.backgroundClip='content-box';document.querySelector('main').style.backgroundColor='#112233'`,
  )
  const pt: Point[] = [[15, 470]]
  const stat = await samples(p, pt)
  assert.equal(stat[0], 17)
  await start()
  await tick(3)
  assert.deepEqual(await p.evaluate(marked), [false, true])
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
  await tick(850, 1000 / 61)
  const before = await samples(p, pts)
  assert.deepEqual(before, [0, 255, 0, 255])
  await tick(8, 32)
  const pre = await samples(p, pts)
  await tick(1, 32)
  const post = await samples(p, pts)
  assert.equal(await p.evaluate('work.at(-1)'), 160)
  assert.deepEqual(pre, before)
  assert.ok(
    pre.every((v, i) => Math.abs(v - post[i]) <= 1),
    JSON.stringify({ pre, post }),
  )
  await tick(15, 16)
  const later = await samples(p, pts)
  assert.notDeepEqual(later, post)
  assert.ok(later[1] < post[1] && later[2] > post[2])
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
  assert.deepEqual(await p.evaluate(marked), [false, true])
  assert.equal((await samples(p, [[40, 160]]))[0], 12)
  await tick(6)
  const newer = (await samples(p, [[40, 160]]))[0]
  assert.ok(newer > 12 && newer <= 16, String(newer))
  await p.evaluate(
    `Object.defineProperty(document,'hidden',{value:true,configurable:true});document.dispatchEvent(new Event('visibilitychange'));`,
  )
  await p.evaluate(
    `delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));held=true;skip(500)`,
  )
  await tick(1, 60000)
  await p.evaluate(
    `owners[0].style.backgroundImage='linear-gradient(90deg,#111 50%,#eee 50%)';held=false;release()`,
  )
  await tick(1)
  assert.deepEqual(await p.evaluate(marked), [false, true])
  assert.deepEqual(
    await samples(p, [
      [40, 160],
      [250, 160],
    ]),
    [17, 238],
  )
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
  await p.evaluate(`owners.forEach(e=>e.style.boxShadow='0 1px 2px #000')`)
  await start()
  await tick(4, 120)
  assert.equal(await p.evaluate('workerCount'), 0)
  await p.evaluate(`owners[1].style.boxShadow='';`)
  await p.evaluate(`new Promise(r=>setTimeout(r,530))`)
  await tick(18, 120)
  assert.ok(await p.evaluate('draws.length>0 && draws.every(n=>n===1)'))
  assert.ok(
    await p.evaluate(
      `localStorage['culm:slow']>Date.now() && document.querySelector('canvas').hidden`,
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
    child(`position:absolute;width:320px;height:200px;${light}`),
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
    away + 'pointer-events:none;font:900 900px/40px Arial;color:#e6e6e6;',
    'M',
    BLEND,
    true,
  ],
  [
    'a block around it that is its own layer',
    'position:relative;isolation:isolate;',
    'position:absolute;left:0;top:-640px;width:320px;height:200px;' + light,
    '',
    BLEND,
    false,
  ],
  [
    'a layer that has no box',
    'display:contents;isolation:isolate;',
    'position:absolute;left:0;top:0;width:320px;height:200px;' + light,
    '',
    BLEND,
    true,
  ],
  [
    'a backdrop filter in a block that is its own layer',
    'position:relative;isolation:isolate;',
    'position:absolute;left:0;top:-640px;width:320px;height:200px;',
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
    'position:absolute;left:0;top:0;width:320px;height:200px;display:none;' +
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
    // a blend may reach every region; a filter of what lies behind stays in its box, which is over the first one
    assert.deepEqual(await p.evaluate(marked), [
      !stops,
      !stops || mix !== BLEND,
    ])
  })
