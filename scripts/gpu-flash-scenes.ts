/**
 * Offline inputs for the flash analyzer beyond one still region: regions that scroll, change size, turn, lie side by side or over
 * one another, stripes of one screen pixel, quality steps, a block that stops a region again and again, and blends that reach
 * a region from outside their box. Every tick of the real host is one picture of a 60 fps clip of six seconds.
 * `analyze-scenes.py` reads the clips and says which fail.
 *
 *   node --conditions=@culmjs/source --import tsx scripts/gpu-flash-scenes.ts <scene> <control|limited|still> [--red]
 *
 * `control` takes away what the scene is about, by one substitution: the limiter in the worker, or in the host the wait after a
 * stop, the rule that all regions stop together, or the rule that a blend stops the regions it can reach; `still` never starts the shader. As in
 * gpu-flash-capture.ts, no script is in the page on disk and nothing listens on a port.
 */
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { compilePage, createRegistry, type Node } from '@culmjs/core'
import { node, siteWith, text } from '../packages/core/__tests__/kit.ts'
import {
  openBrowser,
  type Page,
} from '../packages/tools/src/measure/browser.ts'
import { renderGpuWorker } from './gen-scripts.ts'

// The page is held still between two pictures. On a busy computer a drawing can reach it late, so it is looked at until two looks are the same.
const settled = async (p: Page) => {
  for (let last = await p.screenshot(); ;) {
    const now = await p.screenshot()
    if (Buffer.compare(now, last) === 0) return now
    last = now
  }
}

const FRAMES = 360
const DT = 1000 / 60
const px = (n: number) => ({ n, unit: 'px' as const })
const sha = (data: string | Uint8Array) =>
  createHash('sha256').update(data).digest('hex')

const [name = '', role = ''] = process.argv.slice(2)
const red = process.argv.includes('--red')
assert.ok(['control', 'limited', 'still'].includes(role), role)
/** 5 flashes a second, as in gpu-flash-capture.ts */
const phase = 'int(u_time*10.0+0.01)'
const shade = (on: string) =>
  name === 'cyan'
    ? `vec4 shade(vec2 uv){return vec4(mix(vec3(1.0,0.0,0.0),vec3(0.0,1.0,1.0),float(${on})),1.0);}`
    : `vec4 shade(vec2 uv){float v=float(${on});return vec4(v,${red ? '0.0,0.0' : 'v,v'},1.0);}`

interface Scene {
  /** what is lit, in the shader */
  on: string[]
  height: number
  /** the background the first drawing starts from */
  bg?: `#${string}`
  poster?: boolean
  /** screen pixels for each CSS pixel */
  scale?: number
  /** what comes after the regions */
  after?: Node[]
  /** beside `main`, and painted over it */
  footer?: Node
  /** what the control goes without; the limiter, if it is not said. With the rule, no region may draw */
  without?: 'wait' | 'rule' | 'together'
  /** the script that moves the page before each picture; `n` is the picture */
  move?: string
  /** how many pictures a tick stays on the screen: a slow frame is seen for longer */
  slow?: (n: number) => boolean
}
/** a box of 1024 x 768 over the region */
const cover = (id: string, style: object): Node => ({
  ...node(id, 'box', []),
  style: {
    base: {
      position: 'absolute',
      inset: { top: px(0), left: px(0) },
      width: { n: 100, unit: '%' },
      height: px(768),
      bg: '#e6e6e6',
      ...style,
    },
  },
})
const blend = 'color-dodge' as const
const lower = { height: px(360), inset: { top: px(400), left: px(0) }, z: 5 }
/** under the last region; its shadow covers 200 of the 284 CSS pixels above it */
const shadow: Node = {
  ...node('mix', 'box', []),
  style: {
    base: {
      height: px(100),
      bg: '#e6e6e6',
      blend,
      shadow: { x: 0, y: -100, blur: 0, spread: 100, color: '#e6e6e6' },
    },
  },
}
/** A block that paints nothing, with a filter that changes nothing, lies over the first region for `over` of every `every` pictures, which stops it. */
const stops = (
  every: number,
  over: number,
): Pick<Scene, 'bg' | 'without' | 'after' | 'move'> => ({
  bg: red ? '#f05c5c' : '#f0f0f0',
  without: 'wait',
  after: [
    cover('mover', {
      bg: undefined,
      width: px(60),
      height: px(60),
      inset: { top: px(0), left: px(1100) },
    }),
  ],
  move: `{const s=document.querySelector('main>div').lastElementChild.style;s.backdropFilter='brightness(1)';s.left=n%${every}<${over}?'0':''}`,
})
const turn = (deg: string, size: string) =>
  `document.querySelector('[data-culm-gpu]').style.transform='rotate('+(${deg})+'deg) scale('+(${size})+')'`
const cells = `(int((int(uv.x*u_resolution.x/37.0)+int(uv.y*20.0))%4==0)+${phase})%2`
const SCENES: Record<string, Scene> = {
  // the others start from black or a picture; one code is the most light near white
  bright: { on: [`${phase}%2`], height: 768, bg: red ? '#ff0000' : '#ffffff' },
  // up and down past the region, 900 px a second at most, whole pixels
  scroll: {
    on: [`${phase}%2`],
    height: 600,
    poster: true,
    move: 'scrollTo(0,Math.round(450*(1-Math.cos(n/60*2))))',
  },
  // opposite phases side by side: three seconds still, then moving under the header
  sticky: {
    on: [`${phase}%2`, `(${phase}+1)%2`],
    height: 1100,
    move: 'scrollTo(0,n<180?0:Math.round(150*(1-Math.cos((n-180)/60*6))))',
  },
  // a region that lies over another one, in opposite phase, with no background of its own, so that both would be seen
  overlap: { on: [`${phase}%2`, `(${phase}+1)%2`], height: 768 },
  // opposite phases, one above the other
  pair: { on: [`${phase}%2`, `(${phase}+1)%2`], height: 384 },
  // the shader is one light colour, so only the stops and the starts change much
  stop: { on: ['1'], height: 768, ...stops(14, 1) },
  // beside a region that nothing passes over: it stops with the first
  stops: { on: ['1', '1'], height: 384, ...stops(14, 1) },
  // over another region, which draws while the first one cannot
  turns: { on: ['1', '1'], height: 768, ...stops(40, 20) },
  // six cards that slide over a panel, 900 px a second: each stops as it gets there, at the same place on the screen
  burst: {
    on: Array(7).fill('1'),
    height: 700,
    bg: '#101010',
    without: 'together',
    move: `document.querySelectorAll('[data-culm-gpu]').forEach((e,i)=>{if(i)e.style.transform='translateX('+-15*Math.max(0,n-240)+'px)'})`,
  },
  // one lit and one dark screen pixel in turn, which change places
  stripes: {
    on: [`(int(uv.x*u_resolution.x*2.0)+${phase})%2`],
    height: 384,
    scale: 2,
  },
  resize: {
    on: [`${phase}%2`],
    height: 700,
    move: `const el=document.querySelector('[data-culm-gpu]');el.style.height=Math.round(560+200*Math.cos(n/20))+'px';el.style.width=Math.round(850+170*Math.cos(n/33))+'px'`,
  },
  // held turned and smaller: a pixel of the screen lies between pixels of the drawing
  tilt: { on: [cells], height: 768, move: turn('7', '0.83') },
  turn: {
    on: [`${phase}%2`],
    height: 768,
    move: turn('n*0.5', '1.1+0.3*Math.sin(n/25)'),
  },
  // side by side, each a third of a period after the last
  three: {
    on: [0, 1, 2].map(i => `int(u_time*10.0+${(0.01 + i / 1.5).toFixed(4)})%2`),
    height: 768,
  },
  // the box of the blend has no height; its child covers the region
  child: {
    on: [`${phase}%2`],
    height: 768,
    bg: '#141414',
    without: 'rule',
    after: [
      {
        ...node('mix', 'box', [cover('light', {})]),
        style: {
          base: {
            position: 'absolute',
            inset: { top: px(0), left: px(0) },
            width: { n: 100, unit: '%' },
            blend: 'color-dodge',
          },
        },
      },
    ],
  },
  // the blend is below the region; its shadow covers 200 of its 284 CSS pixels
  shadow: {
    on: [`${phase}%2`],
    height: 284,
    scale: 2,
    bg: '#141414',
    without: 'rule',
    after: [shadow],
  },
  // of two regions, the shadow lies over the second one
  shadows: {
    on: [`${phase}%2`, `${phase}%2`],
    height: 142,
    scale: 2,
    bg: '#141414',
    without: 'rule',
    after: [shadow],
  },
  // a footer beside `main`, over the lower half of the region
  footer: {
    on: [`${phase}%2`],
    height: 768,
    bg: '#141414',
    without: 'rule',
    footer: {
      ...cover('bar', { ...lower, blend }),
      children: [text('bartext', 'A footer')],
    },
  },
  // a blend over the region that is held in a layer of its own: allowed
  layer: {
    on: [`${phase}%2`],
    height: 768,
    bg: '#141414',
    after: [
      {
        ...cover('over', { bg: undefined }),
        children: [
          {
            ...node('held', 'free', [
              {
                ...node('light', 'box', []),
                slot: { x: 0, y: 0, w: 24, h: 32, z: 0 },
                style: {
                  base: { bg: '#e6e6e6', blend: 'color-dodge', opacity: 0.4 },
                },
              },
            ]),
            style: { base: { width: { n: 100, unit: '%' } } },
          },
        ],
      },
    ],
  },
  // a second region, out of sight, takes the page past its pixels and back, over and over
  grow: {
    on: [cells, '0'],
    height: 768,
    move: `document.querySelectorAll('[data-culm-gpu]')[1].style.height=(n<170?8000:Math.round(14000-6000*Math.cos((n-170)/12)))+'px'`,
  },
  // known to fail (docs/gpu/flash-analysis.md): from a light red to cyan and back, 3.15 times a second
  cyan: { on: ['int(u_time*6.3+0.01)%2'], height: 768, bg: '#ff6060' },
  // eleven slow frames, seen for two pictures each, halve the drawing's size; sixty quick ones double it again
  quality: {
    // one cell in four is lit when the others are dark, so that neighbours differ and the whole still flashes
    on: [
      `(int((int(uv.x*u_resolution.x/37.0)+int(uv.y*3.0))%4==0)+${phase})%2`,
    ],
    height: 768,
    slow: n => n % 120 >= 40 && n % 120 < 62,
  },
}
const over = name === 'overlap' || name === 'turns'
const scene = SCENES[name]!
assert.ok(scene, name)
const scale = scene.scale ?? 1
const [W, H] = [1024 / scale, 768 / scale]

const dir = await mkdtemp(join(tmpdir(), 'culm-scene-'))
const picture = join(dir, 'picture.svg')
await writeFile(
  picture,
  `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="600"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#5c6670"/><stop offset="1" stop-color="#8a8378"/></linearGradient></defs><rect width="1024" height="600" fill="url(#g)"/><circle cx="320" cy="260" r="140" fill="#7d7468"/><rect x="600" y="180" width="260" height="220" fill="#66707c"/></svg>`,
)
const regions = scene.on.map((_, i): Node => ({
  ...node('hero' + i, 'box', [text('caption' + i, 'Field notes')]),
  style: {
    base: {
      ...(!(over && i) && { bg: scene.bg ?? '#000000' }),
      height: px(scene.height),
      ...(name === 'sticky' && { width: { n: 50, unit: '%' } }),
      ...(name === 'three' && { width: { n: 33.3333, unit: '%' } }),
      ...(name === 'burst' && {
        position: 'absolute',
        inset: { top: px(0), left: px(i && 170 + 150 * i) },
        width: px(i ? 150 : 300),
      }),
      ...(over &&
        i && {
          position: 'absolute',
          // in `turns` the block that stops the first region stays clear of the second
          inset: { top: px(0), left: px(name === 'turns' ? 100 : 0) },
          width: name === 'turns' ? px(924) : { n: 100, unit: '%' },
        }),
    },
  },
  motion: {
    trigger: 'enter-view',
    gpu: 'strobe' + i,
    ...((scene.poster || (name === 'overlap' && !i)) && {
      poster: 'picture.svg',
    }),
  },
}))
const spacer = (id: string, height: number): Node => ({
  ...node(id, 'box', [
    text(id + 'text', 'Notes from the field, in plain text'),
  ]),
  style: { base: { bg: '#808080', height: px(height) } },
})
const header: Node = {
  ...node('bar', 'box', [text('bartext', 'A header that stays')]),
  style: {
    base: {
      bg: '#ffffff',
      height: px(80),
      position: 'sticky',
      inset: { top: px(0) },
      z: 5,
    },
  },
}
const root =
  name === 'scroll'
    ? [spacer('above', 300), ...regions, spacer('below', 1200)]
    : name === 'sticky'
      ? [
          header,
          { ...node('pair', 'row', regions), style: { base: { gap: 0 } } },
          spacer('below', 700),
        ]
      : name === 'three'
        ? [{ ...node('trio', 'row', regions), style: { base: { gap: 0 } } }]
        : [...regions, ...(scene.after ?? [])]
const compiled = compilePage(
  siteWith(root, {
    ...(scene.footer && { footer: scene.footer }),
    customEffects: scene.on.map((on, i) => ({
      name: 'strobe' + i,
      source: shade(on),
      settings: {},
    })),
  }),
  'home',
  {
    registry: createRegistry({ gpu: { enabled: true } }),
    links: { page: s => s, file: () => pathToFileURL(picture).href },
  },
)
assert.ok(compiled.ok, JSON.stringify(compiled.problems))
const host = compiled.assets![0]!.content
const worker = renderGpuWorker()
const clamp = 'u_O=K==2?'
assert.equal(worker.split(clamp).length, 2)
const code =
  role === 'control' && !scene.without
    ? worker.replace(clamp, 'u_O=true?')
    : worker
// each names one place in the host; the build chooses the names of the variables
const PARTS = {
  // `Date.now() + 500`, in the line that a stop runs
  wait: [/Date\.now\(\)\+500/g, '0'],
  // `row[2] ? rows : [row]`
  together: [/(\w+)\[2\]\?\w+:\[\1\]/g, '[$1]'],
  // `layer && layer.contains(el) ||`
  rule: [/(\w+)&&\1\[\w+\]\(\w+\)\|\|/g, ''],
} as const
let run = host
if (scene.without) {
  const [part, instead] = PARTS[scene.without]
  assert.equal(host.match(part)?.length, 1)
  if (role === 'control') run = host.replace(part, instead)
}
const drawn =
  scene.without === 'rule' && role !== 'control'
    ? 0
    : // of two regions that overlap, the host draws the first; the second of `grow` is out of sight
      over || name === 'grow'
      ? 1
      : name === 'burst'
        ? 6 // the last card is still out of the window
        : scene.on.length
const out = join(
  '.superpowers/gpu-flash',
  'host-' + sha(host).slice(0, 16),
  // kept apart: this one does not pass
  name === 'cyan' ? 'open' : 'scenes',
  `${name}-${red ? 'red' : 'grey'}-${role}`,
)
await rm(out, { recursive: true, force: true })
await mkdir(out, { recursive: true })
const file = join(dir, 'scene.html')
await writeFile(file, compiled.html.replace(/<script>[^]*?<\/script>/g, ''))

// a worker's picture reaches the page when its drawing task ends; the answer waits for that, so no screenshot is a picture behind
const late =
  'const post=postMessage.bind(self);postMessage=(m,o)=>{setTimeout(post,0,m,o)};'
const b = await openBrowser()
assert.ok(b.ok, JSON.stringify(b))
try {
  const p = await b.browser.newPage()
  await p.unblock()
  await p.setViewport(W, H, scale)
  await p.setScheme('light')
  await p.setReducedMotion(false)
  assert.ok((await p.goto(pathToFileURL(file).href, 10000)).ok)
  await p.evaluate(`(()=>{
    const raf=requestAnimationFrame.bind(window),later=setTimeout.bind(window);let queued,answered,failed,clock=1000;const from=Date.now();
    Date.now=()=>from+clock;
    window.requestAnimationFrame=f=>{queued=f;return 1};
    // the host's clock is that of the clip: a wait ends when its time has come there, and a loaded computer does not end the clip as a silent worker does
    window.setTimeout=(f,ms,...a)=>ms===1500?1e9:later(f,0,...a);
    window.Blob=class extends Blob{constructor(parts,opts){
      if(opts?.type==='text/javascript'){if(parts[0]!==${JSON.stringify(worker)})throw Error('embedded worker drift');parts=[${JSON.stringify(late)},${JSON.stringify(code)}]}
      super(parts,opts)}};
    window.sent=[];
    window.Worker=class extends Worker{constructor(...args){super(...args);
        this.addEventListener('error',e=>failed(Error(e.message)));
        this.addEventListener('message',e=>{if(e.data&&e.data.every(a=>a[1]))later(answered,0);else failed(Error('bad answer '+JSON.stringify(e.data)))})}
      postMessage(msg,...args){sent.push([msg[1],msg[2],msg[0].map(r=>r.slice(0,4))]);super.postMessage(msg,...args)}};
    const frames=()=>new Promise(r=>raf(()=>raf(r)));
    const painted=async()=>{await frames();await new Promise(r=>later(r,50));await frames()};
    window.step=async(n,dt)=>{
      ${scene.move && `if(n>=0){${scene.move}}`}
      if(${role !== 'still'}){
        const before=sent.length;
        const done=new Promise((r,j)=>{answered=r;failed=j});
        if(!queued)dispatchEvent(new Event('resize'));
        await new Promise(r=>later(r,0));
        const f=queued;queued=undefined;clock+=dt;if(f)f(clock);
        if(sent.length===before)await frames();else await done}
      await painted();
      return [scrollY,sent.length?sent.at(-1)[1]:0,...[...document.querySelectorAll('[data-culm-gpu]')].flatMap(e=>{const r=e.getBoundingClientRect();return [r.left,r.top,r.width,r.height]})]}})()`)
  if (role !== 'still') {
    await p.evaluate(run)
    // the first drawing and the rise to full quality, at time 0
    for (let n = 0; n < 130; n++) await p.evaluate(`step(-1,0)`)
    assert.deepEqual(
      await p.evaluate(
        `[document.querySelectorAll('[data-gpu-painted]>.culm-plane').length,sent.at(-1)?.[1]??1]`,
      ),
      [drawn, 1],
    )
  }
  const clip = join(out, 'clip.avi')
  const argv = [
    ...['-y', '-loglevel', 'error', '-f', 'image2pipe', '-c:v', 'png'],
    ...['-framerate', '60', '-i', '-', '-an', '-c:v', 'rawvideo'],
    ...['-pix_fmt', 'bgr24', clip],
  ]
  const ffmpeg = spawn('ffmpeg', argv, {
    stdio: ['pipe', 'inherit', 'inherit'],
  })
  const ended = new Promise<number | null>(r => ffmpeg.on('close', r))
  const frames: number[][] = []
  while (frames.length < FRAMES) {
    const n = frames.length
    const slow = !!scene.slow?.(n)
    const at = await p.evaluate<number[]>(`step(${n},${slow ? 2 * DT : DT})`)
    const png = await settled(p)
    for (let k = 0; k < (slow ? 2 : 1) && frames.length < FRAMES; k++) {
      if (!ffmpeg.stdin.write(png))
        await new Promise(r => ffmpeg.stdin.once('drain', r))
      frames.push(at)
    }
  }
  ffmpeg.stdin.end()
  if (scene.slow)
    assert.deepEqual(
      frames.map(f => f[1]).filter((v, i, all) => v !== all[i - 1]),
      [1, 0.5, 1, 0.5, 1, 0.5],
    )
  assert.equal(await ended, 0)
  assert.deepEqual(p.errors, [])
  const probe = JSON.parse(
    spawnSync(
      'ffprobe',
      ['-v', 'error', '-count_frames', '-show_streams', '-of', 'json', clip],
      { encoding: 'utf8' },
    ).stdout,
  ).streams[0]
  assert.deepEqual(
    [probe.width, probe.height, probe.r_frame_rate, probe.nb_read_frames],
    [1024, 768, '60/1', String(FRAMES)],
  )
  const hash = createHash('sha256')
  for await (const part of createReadStream(clip)) hash.update(part)
  await writeFile(
    join(out, 'summary.json'),
    JSON.stringify(
      {
        scene: name,
        colour: red ? 'red' : 'grey',
        role,
        host: sha(host),
        workerBodySha256: sha(worker),
        fixtureHost: sha(run),
        fixtureWorkerBodySha256: role === 'still' ? null : sha(code),
        browser: b.browser.version,
        shaders: scene.on.map(shade),
        scale,
        clipSha256: hash.digest('hex'),
        /** for each picture: scrollY, the drawing's scale, then left, top, width and height of each region */
        frames,
      },
      null,
      1,
    ).replace(/\n\s+(?=-?[\d.]+,?\n|\],?\n)/g, ' ') + '\n',
  )
  console.log(name, role, red ? 'red' : 'grey', 'captured')
} finally {
  await b.browser.close()
  await rm(dir, { recursive: true, force: true })
}
