import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import test from 'node:test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { compilePage, createRegistry, type CustomEffect } from '@culmjs/core'
import { node, siteWith, text } from '../../core/__tests__/kit.ts'
import type { Page } from '../src/measure/browser.ts'
import { openGpu } from './fixtures/gpu.ts'
import { finalPass } from '../../core/src/scripts/gpuLimiter.ts'

const reviewed: CustomEffect = {
  name: 'wash',
  settings: {
    tint: { type: 'color', default: '#ff0000' },
    bias: { type: 'number', min: 0, max: 1, default: 0 },
  },
  source: 'vec4 shade(vec2 uv){return vec4(u_set_tint,1.0);}',
}
const changed = {
  ...reviewed,
  source:
    'vec4 shade(vec2 uv){float n=texture(u_noise,vec2(0.1)).r;if(u_pointer.x<0.1){return vec4(vec3(float(n>0.0 && u_pointer.x<0.004 && u_resolution.x>0.0 && u_scroll==0.0)),0.0);}return vec4(u_set_tint+u_set_bias*n,0.0);}',
}

async function sample(p: Page) {
  const png = Buffer.from(await p.screenshot()).toString('base64')
  return p.evaluate<number[][]>(`(async()=>{
    const pic=await createImageBitmap(new Blob([Uint8Array.from(atob('${png}'),c=>c.charCodeAt(0))]));
    const ctx=new OffscreenCanvas(pic.width,pic.height).getContext('2d');ctx.drawImage(pic,0,0);
    return [...document.querySelectorAll('[data-culm-gpu]')].map(el=>{const r=el.getBoundingClientRect();
      return Array.from(ctx.getImageData(r.x+20,r.bottom-10,1,1).data)})})()`)
}

test('changed reviewed shader: independently limited composited owners, resume and reset', async t => {
  const registry = createRegistry({
    gpu: { enabled: true, reviewed: [reviewed] },
  })
  const doc = siteWith(
    (['#383838', '#707070'] as const).map((bg, i) => ({
      ...node('hero' + i, 'box', [text('caption' + i, 'Caption')]),
      style: { base: { bg, height: { n: 120, unit: 'px' } } },
      motion: {
        gpu: 'wash',
        trigger: 'enter-view',
        settings: { tint: i ? '#000000' : '#ff0000' },
      },
    })),
    { customEffects: [changed] },
  )
  const c = compilePage(doc, 'home', { registry })
  assert.ok(c.ok, JSON.stringify(c.problems))
  const dir = await mkdtemp(join(tmpdir(), 'culm-limiter-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'scene.html')
  await writeFile(file, c.html)
  const b = await openGpu()
  assert.ok(b.ok)
  t.after(() => b.browser.close())
  for (const hz of [30, 60, 120]) {
    const p = await b.browser.newPage()
    try {
      await p.unblock()
      await p.setScripts(false)
      await p.setViewport(360, 400)
      assert.ok((await p.goto(pathToFileURL(file).href, 10000)).ok)
      await p.setScripts(true)
      const poster = await sample(p)
      assert.deepEqual(poster, [
        [56, 56, 56, 255],
        [112, 112, 112, 255],
      ])
      // Scripts were disabled at navigation. Step the real compiled host via CDP;
      // avoid both a test hook in its bundle and a timer-dependent pixel assertion.
      await p.evaluate(`window.paint=()=>new Promise(r=>{const f=window.nativeRaf;f(()=>f(()=>f(r)))});window.nativeRaf=requestAnimationFrame.bind(window);
        window.framesDone=0;window.Worker=class extends Worker{constructor(...a){super(...a);this.addEventListener('message',e=>{window.ack=e.data;if(e.data)framesDone++})}};
        window.rafQ=[];window.requestAnimationFrame=f=>rafQ.push(f);window.tick=t=>{const q=rafQ.splice(0);q.forEach(f=>f(t))};
        document.getElementById('culm-gpu').observed=true`)
      await p.setReducedMotion(false)
      await p.evaluate(c.assets![0].content)
      let clock = 100
      const step = async (ms: number) => {
        const before = await p.evaluate<number>('framesDone')
        await p.evaluate(`tick(${(clock += ms)})`)
        assert.ok(
          await p.evaluate(
            `(async()=>{for(let i=0;i<100;i++){if(framesDone>${before})return true;if(window.ack===0)break;await new Promise(r=>setTimeout(r,5))}return false})()`,
          ),
          `no completed checked draw at ${hz} Hz: ${p.errors}`,
        )
        await p.evaluate('paint()')
      }
      await step(0)
      await step(1000 / hz)
      assert.equal(
        await p.evaluate(
          `document.querySelectorAll('[data-gpu-painted]').length`,
        ),
        2,
      )
      const first = await sample(p)
      let prev = poster
      for (let frame = 0; frame < 6; frame++) {
        if (frame >= 4)
          await p.evaluate(
            `dispatchEvent(new PointerEvent('pointermove',{clientX:${frame - 3}}))`,
          )
        if (frame) await step(1000 / hz)
        const colors = frame ? await sample(p) : first
        for (const [i, rgba] of colors.entries()) {
          for (let k = 0; k < 3; k++) {
            const a = prev[i][k],
              target =
                255 *
                (frame >= 4 ? Number(frame === 4) : Number(i === 0 && k === 0))
            const codes =
              (((0.25 * Math.min(33, 1000 / hz)) / 1000) * 255 * 1.055) / 2.4
            const step =
              Math.floor((frame + 1) * codes) - Math.floor(frame * codes)
            const expected = a + Math.max(-step, Math.min(step, target - a))
            assert.equal(
              rgba[k],
              expected,
              JSON.stringify({ hz, frame, i, k, prev, colors }),
            )
          }
          assert.equal(rgba[3], 255)
        }
        prev = colors
      }
      await p.evaluate(
        `dispatchEvent(new PointerEvent('pointermove',{clientX:300}))`,
      )
      await p.evaluate(
        `Object.defineProperty(document,'hidden',{value:true,configurable:true});document.dispatchEvent(new Event('visibilitychange'));`,
      )
      assert.deepEqual(await sample(p), prev)
      await p.evaluate(
        `delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))`,
      )
      // a minute away earns no more than one frame does
      await step(60000)
      await step(1000 / hz)
      const back = await sample(p)
      back.forEach((rgba, i) =>
        rgba.forEach((v, k) =>
          assert.ok(
            Math.abs(v - prev[i]![k]!) <= 1,
            JSON.stringify({ hz, prev, back }),
          ),
        ),
      )
      await p.evaluate(`dispatchEvent(new PageTransitionEvent('pagehide'))`)
      assert.deepEqual(await sample(p), poster)
      t.diagnostic(JSON.stringify({ hz, poster, first, last: prev }))
      assert.deepEqual(p.errors, [])
    } finally {
      await p.close()
    }
  }
})

test('one step of the limiter is one code, of the cover or of the colour, never of both', async t => {
  const b = await openGpu()
  assert.ok(b.ok)
  t.after(() => b.browser.close())
  const p = await b.browser.newPage()
  // 4,096 pairs of what a region shows and what its shader asks for; a quarter ask for the colour that is there, a quarter are covered
  const [before, ask, ...after] = await p.evaluate<number[][]>(`(()=>{
    const n=64,gl=new OffscreenCanvas(n,n).getContext('webgl2');
    let r=7;const byte=()=>(r=Math.imul(r,1103515245)+12345>>>0)>>>16&255;
    const a=Uint8Array.from({length:n*n*4},byte),b=Uint8Array.from({length:n*n*4},byte);
    for(let i=0;i<n*n;i++){if(i%4===0)b.set(a.subarray(i*4,i*4+3),i*4);if(i%4<2&&i%8<4)a[i*4+3]=255}
    const g=gl.createProgram();
    for(const [k,s] of [[35633,'void main(){int i=gl_VertexID;gl_Position=vec4(i%2*4-1,i/2*4-1,0,1);}'],[35632,'precision highp float;out vec4 u_O;'+${JSON.stringify(finalPass)}]]){
      const o=gl.createShader(k);gl.shaderSource(o,'#version 300 es\\n'+s);gl.compileShader(o);gl.attachShader(g,o)}
    gl.linkProgram(g);gl.useProgram(g);
    const tex=(u,d)=>{gl.activeTexture(33984+u);gl.bindTexture(3553,gl.createTexture());gl.texImage2D(3553,0,32856,n,n,0,6408,5121,d);gl.texParameteri(3553,10240,9728);gl.texParameteri(3553,10241,9728)};
    tex(0,b);tex(1,a);gl.uniform1iv(gl.getUniformLocation(g,'u_T'),[0,1]);gl.uniform2f(gl.getUniformLocation(g,'u_R'),n,n);
    tex(2,null);gl.bindFramebuffer(36160,gl.createFramebuffer());gl.framebufferTexture2D(36160,36064,3553,gl.getParameter(32873),0);
    gl.viewport(0,0,n,n);
    return [a,b,...[-1,3,4].map(K=>{gl.uniform4f(gl.getUniformLocation(g,'u_S'),0,0,0,K);gl.drawArrays(4,0,3);const o=new Uint8Array(n*n*4);gl.readPixels(0,0,n,n,6408,5121,o);return o})].map(x=>Array.from(x))})()`)
  assert.deepEqual(after[0], before)
  for (const now of after.slice(1)) {
    const seen = new Set<string>()
    for (let i = 0; i < before!.length; i += 4) {
      const step = [0, 1, 2, 3].map(k => now[i + k]! - before![i + k]!),
        colour = step.slice(0, 3)
      assert.ok(
        step.every(d => Math.abs(d) <= 1) &&
          !(step[3] && colour.some(d => d)) &&
          colour.every(
            (d, k) => !d || d === Math.sign(ask![i + k]! - before![i + k]!),
          ),
        JSON.stringify([before!.slice(i, i + 4), ask!.slice(i, i + 4), step]),
      )
      seen.add(step[3] ? 'cover' : colour.some(d => d) ? 'colour' : 'none')
    }
    assert.equal(seen.size, 3)
  }
})

test('review belongs to the exact snapshot; an arbitrary registry predicate cannot grant it', () => {
  const reg = createRegistry({ gpu: { enabled: true, reviewed: [reviewed] } })
  for (const [d, registry, expected] of [
    [reviewed, reg, true],
    [changed, reg, false],
    [
      changed,
      { ...reg, gpu: { enabled: true, isReviewed: () => true } },
      false,
    ],
  ] as const) {
    const c = compilePage(
      siteWith(
        [
          {
            ...node('h', 'box', [text('t', 'Title')]),
            motion: { gpu: 'wash', trigger: 'enter-view' },
          },
        ],
        { customEffects: [d] },
      ),
      'home',
      { registry },
    )
    assert.ok(c.ok)
    const payload = JSON.parse(c.html.match(/id="culm-gpu">([^<]+)</)![1])
    assert.equal(!!payload.definitions[0].reviewed, expected)
  }
})

test('unaltered SRI loader presents an exact reviewed solid and a limited solid together', async t => {
  const registry = createRegistry({
    gpu: { enabled: true, reviewed: [reviewed] },
  })
  const custom = { ...changed, name: 'unreviewed' }
  const c = compilePage(
    siteWith(
      ['wash', 'unreviewed'].map((gpu, i) => ({
        ...node('panel' + i, 'box', [text('label' + i, 'Notes')]),
        style: { base: { bg: '#383838', height: { n: 120, unit: 'px' } } },
        motion: { gpu, trigger: 'enter-view', settings: { tint: '#808080' } },
      })),
      { customEffects: [reviewed, custom] },
    ),
    'home',
    { registry },
  )
  assert.ok(c.ok)
  assert.deepEqual(c.problems, [])
  let requests = 0
  const server = createServer((req, res) => {
    if (req.url === '/_culm/gpu.js') {
      requests++
      res.setHeader('Content-Type', 'text/javascript').end(c.assets![0].content)
    } else if (req.url === '/')
      res.setHeader('Content-Type', 'text/html').end(c.html)
    else res.writeHead(204).end()
  })
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
  t.after(
    () =>
      new Promise<void>(r => {
        server.close(() => r())
        server.closeAllConnections()
      }),
  )
  const b = await openGpu()
  assert.ok(b.ok)
  t.after(() => b.browser.close())
  const p = await b.browser.newPage()
  t.after(() => p.close())
  await p.unblock()
  await p.setViewport(360, 400)
  await p.setReducedMotion(true)
  assert.ok(
    (
      await p.goto(
        `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
        10000,
      )
    ).ok,
  )
  assert.equal(requests, 0)
  await p.setReducedMotion(false)
  assert.ok(
    await p.evaluate(
      `(async()=>{for(let i=0;i<200;i++){if(document.querySelectorAll('[data-gpu-painted]').length===2)return true;await new Promise(r=>setTimeout(r,5))}return false})()`,
    ),
  )
  assert.equal(requests, 1)
  // The attribute marks the canvas shown, not the compositor holding the
  // worker's first frame: until it arrives the CSS paint (56) is on screen.
  // Wait for the frame, bounded, then assert the same exact value.
  let [direct, limited] = await sample(p)
  let samples = 1
  for (; direct[0] !== 128 && samples < 100; samples++)
    [direct, limited] = await sample(p)
  assert.deepEqual(direct, [128, 128, 128, 255], `after ${samples} samples`)
  assert.ok(limited[0] >= 56 && limited[0] < 128, JSON.stringify(limited))
  assert.deepEqual(p.errors, [])
})

test('patterned first exposure, mixed trusted regions, nonfinite channels, allocation failure and resolution resampling', async t => {
  const registry = createRegistry({ gpu: { enabled: true } })
  const bad: CustomEffect = {
    name: 'arithmetic',
    settings: { zero: { type: 'number', default: 0, min: 0, max: 1 } },
    source:
      'vec4 shade(vec2 uv){return vec4(1.0/u_set_zero,u_set_zero/u_set_zero,1.0,0.0);}',
  }
  const dir = await mkdtemp(join(tmpdir(), 'culm-poster-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const tile = join(dir, 'tile.svg')
  await writeFile(
    tile,
    '<svg xmlns="http://www.w3.org/2000/svg" width="360" height="120"><defs><pattern id="p" width="30" height="120" patternUnits="userSpaceOnUse"><rect width="30" height="120" fill="#eee"/><rect x="15" width="15" height="120" fill="#804020"/></pattern></defs><rect width="360" height="120" fill="url(#p)"/></svg>',
  )
  const compiled = compilePage(
    siteWith(
      ['arithmetic', 'contours'].map((gpu, i) => ({
        ...node('h' + i, 'box', [text('t' + i, 'Title')]),
        style: { base: { bg: '#000000', height: { n: 120, unit: 'px' } } },
        motion: {
          gpu,
          trigger: 'enter-view',
          ...(!i && { poster: 'tile.svg' }),
        },
      })),
      { customEffects: [bad] },
    ),
    'home',
    { registry, links: { page: s => s, file: () => tile } },
  )
  assert.ok(compiled.ok)
  const file = join(dir, 'scene.html')
  await writeFile(file, compiled.html)
  const b = await openGpu()
  assert.ok(b.ok)
  t.after(() => b.browser.close())
  for (const fail of [true, false]) {
    const p = await b.browser.newPage()
    try {
      await p.unblock()
      await p.setScripts(false)
      await p.setViewport(360, 400)
      assert.ok((await p.goto(pathToFileURL(file).href, 10000)).ok)
      await p.setScripts(true)
      await p.setReducedMotion(false)
      await p.evaluate(`window.hero=document.querySelector('[data-culm-gpu]');
        window.paint=(()=>{const f=requestAnimationFrame;return ()=>new Promise(r=>f(()=>f(()=>f(r))))})();
        let f,seq=0,time=100;window.requestAnimationFrame=g=>{f=g;return 1};
        window.Worker=class extends Worker{constructor(...a){super(...a);this.addEventListener('message',e=>{if(e.data)seq++;else window.ended=1});this.addEventListener('error',()=>window.ended=1)}};
        if(${fail})window.Blob=class extends Blob{constructor(parts,opts){super(opts?.type==='text/javascript'?['WebGL2RenderingContext.prototype.createTexture=()=>null;',...parts]:parts,opts)}};
        window.resting=()=>localStorage.length>0&&!document.querySelector('canvas');
        window.ticks=async(n,dt=1000/60)=>{for(let i=0;i<n;i++){const prev=seq;if(!f)throw Error('no scheduled frame');const cb=f;f=null;cb(time+=dt);await new Promise((r,j)=>{let deadline=performance.now()+2000;function wait(){if(seq>prev||window.ended||resting())r();else if(performance.now()>deadline)j(Error('frame timeout'));else setTimeout(wait,1)}wait()})}}`)
      const poster = await sample(p)
      assert.deepEqual(poster[0], [128, 64, 32, 255])
      await p.evaluate(compiled.assets![0].content)
      await p.evaluate('ticks(1)')
      // the reviewed neighbour shows at its first drawing, the limited one starts from its poster
      const start = await sample(p)
      assert.deepEqual(start[0], poster[0])
      assert.equal(start[1]![0] === poster[1]![0], fail)
      if (fail) {
        assert.equal(
          await p.evaluate(
            `document.querySelectorAll('[data-gpu-painted],canvas').length`,
          ),
          0,
        )
        continue
      }
      await p.evaluate('ticks(3)')
      assert.equal(
        await p.evaluate(`hero.hasAttribute('data-gpu-painted')`),
        true,
      )
      const early = await sample(p)
      assert.notDeepEqual(early[1], poster[1])
      early[0]
        .slice(0, 3)
        .forEach((v, k) => assert.ok(Math.abs(v - poster[0][k]) <= 2))
      await p.evaluate('ticks(548)')
      const blended = await sample(p)
      assert.ok(
        blended[0][0] <= 3 && blended[0][1] <= 3 && blended[0][2] >= 250,
        JSON.stringify(blended),
      )
      await p.evaluate('ticks(12)')
      assert.equal(
        await p.evaluate(`hero.hasAttribute('data-gpu-painted')`),
        true,
      )
      const active = await sample(p)
      assert.deepEqual(active[0].slice(0, 2), [0, 0])
      assert.equal(active[0][2], 255)
      // Force a backing resolution change without changing the CSS layout.
      await p.evaluate(
        `void Object.defineProperty(window,'devicePixelRatio',{value:2,configurable:true});`,
      )
      await p.evaluate('ticks(1)')
      const resized = await sample(p)
      assert.deepEqual(resized[0], active[0])
      // A neighbour that a filter stops takes this one with it, and it starts again from its poster after the wait.
      await p.evaluate(`hero.nextElementSibling.style.filter='invert(1)'`)
      await p.evaluate(`{const cb=f;f=null;cb(time+=1000/60)}`)
      assert.deepEqual((await sample(p))[0], poster[0])
      assert.equal(await p.evaluate(`document.querySelector('canvas')`), null)
      await p.evaluate('new Promise(r=>setTimeout(r,700))')
      await p.evaluate('ticks(3)')
      assert.deepEqual(
        await p.evaluate(
          `[...document.querySelectorAll('[data-culm-gpu]')].map(e=>!!e.querySelector('canvas'))`,
        ),
        [true, false],
      )
      await p.evaluate(
        '(async()=>{for(let i=0;i<40&&!resting();i++)await ticks(1,120)})()',
      )
      assert.equal(
        await p.evaluate(
          `document.querySelectorAll('canvas,[data-gpu-painted]').length`,
        ),
        0,
      )
      assert.ok(await p.evaluate(`localStorage['culm:slow']>Date.now()`))
      await p.evaluate(`hero.nextElementSibling.style.filter=''`)
      assert.deepEqual(await sample(p), poster)
      await p.setScripts(false)
      assert.ok((await p.goto(pathToFileURL(file).href, 10000)).ok)
      await p.setScripts(true)
      await p.evaluate(compiled.assets![0].content)
      // the next page waits out the same rest
      await p.evaluate('new Promise(r=>setTimeout(r,700))')
      assert.deepEqual(await sample(p), poster)
      t.diagnostic(JSON.stringify({ poster, early, blended, active, resized }))
      assert.deepEqual(p.errors, [])
    } finally {
      await p.close()
    }
  }
})
