/**
 * Offline inputs for the flash analyzer beyond one still region: a page that scrolls, two regions in opposite phase, a block
 * that stops a region again and again. Every tick of the real host is one picture of a 60 fps clip of six seconds. `analyze-scenes.py` reads the clips and says which fail.
 *
 *   node --conditions=@culmjs/source --import tsx scripts/gpu-flash-scenes.ts <scene> <control|limited|still> [--red]
 *
 * `control` takes away what the scene is about, by one substitution: the limiter in the worker, or in the host the wait after a
 * stop; `still` never starts the shader. As in gpu-flash-capture.ts,
 * no script is in the page on disk and nothing listens on a port.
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
  `vec4 shade(vec2 uv){float v=float(${on});return vec4(v,${red ? '0.0,0.0' : 'v,v'},1.0);}`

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
  /** what the control goes without; the limiter, if it is not said */
  without?: 'wait'
  /** the script that moves the page before each picture; `n` is the picture */
  move?: string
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
/** A block that paints nothing lies over the first region for one picture of every 14, which stops it. */
const stops: Pick<Scene, 'bg' | 'without' | 'after' | 'move'> = {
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
  move: `document.querySelector('main>div').lastElementChild.style.left=n%14?'':'0'`,
}
const SCENES: Record<string, Scene> = {
  // the region leaves by the top, which it may while it draws, and comes back, which stops it
  scroll: {
    on: [`${phase}%2`],
    height: 768,
    poster: true,
    move: 'scrollTo(0,Math.round(225*(1-Math.cos(n/60*2))))',
  },
  // opposite phases, one above the other
  pair: { on: [`${phase}%2`, `(${phase}+1)%2`], height: 384 },
  // the shader is one light colour, so only the stops and the starts change much
  stop: { on: ['1'], height: 768, ...stops },
  // beside a region that is never stopped
  stops: { on: ['1', '1'], height: 384, ...stops },
}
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
      bg: scene.bg ?? '#000000',
      height: px(scene.height),
      // a region stops when its text has left the window, so in the scroll the text leaves last
      ...(name === 'scroll' && { padding: [400, 0, 0, 0] }),
    },
  },
  motion: {
    trigger: 'enter-view',
    gpu: 'strobe' + i,
    ...(scene.poster && { poster: 'picture.svg' }),
  },
}))
const spacer = (id: string, height: number): Node => ({
  ...node(id, 'box', [
    text(id + 'text', 'Notes from the field, in plain text'),
  ]),
  style: { base: { bg: '#808080', height: px(height) } },
})
const root =
  name === 'scroll'
    ? [...regions, spacer('below', 1200)]
    : [...regions, ...(scene.after ?? [])]
const compiled = compilePage(
  siteWith(root, {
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
  // `r[5] = Date.now() + 500`
  wait: [/Date\.now\(\)\+500/g, '0'],
} as const
let run = host
if (scene.without) {
  const [part, instead] = PARTS[scene.without]
  assert.equal(host.match(part)?.length, 1)
  if (role === 'control') run = host.replace(part, instead)
}
const out = join(
  '.superpowers/gpu-flash',
  'host-' + sha(host).slice(0, 16),
  'scenes',
  `${name}-${red ? 'red' : 'grey'}-${role}`,
)
await rm(out, { recursive: true, force: true })
await mkdir(out, { recursive: true })
const file = join(dir, 'scene.html')
await writeFile(file, compiled.html.replace(/<script>[^]*?<\/script>/g, ''))

// a worker's picture reaches the page when its drawing task ends; the answer waits for that, so no screenshot is a picture behind
const late =
  'const post=postMessage.bind(self);postMessage=m=>{setTimeout(post,0,m)};'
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
        this.addEventListener('message',e=>{if(e.data===1)later(answered,0);else failed(Error('bad answer '+JSON.stringify(e.data)))})}
      postMessage(msg,...args){sent.push(msg[2].length);super.postMessage(msg,...args)}};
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
      return [scrollY,document.querySelectorAll('[data-gpu-painted]').length,...[...document.querySelectorAll('[data-culm-gpu]')].flatMap(e=>{const r=e.getBoundingClientRect();return [r.left,r.top,r.width,r.height]})]}})()`)
  if (role !== 'still') {
    await p.evaluate(run)
    // the first drawing and the rise to full quality, at time 0
    for (let n = 0; n < 130; n++) await p.evaluate(`step(-1,0)`)
    assert.equal(
      await p.evaluate(
        `document.querySelectorAll('[data-gpu-painted]').length`,
      ),
      scene.on.length,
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
    frames.push(await p.evaluate<number[]>(`step(${n},${DT})`))
    if (!ffmpeg.stdin.write(await settled(p)))
      await new Promise(r => ffmpeg.stdin.once('drain', r))
  }
  ffmpeg.stdin.end()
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
        /** for each picture: scrollY, how many regions draw, then left, top, width and height of each region */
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
