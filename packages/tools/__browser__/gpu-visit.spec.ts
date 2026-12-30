import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import test, { after, before } from 'node:test'
import { compilePage, createRegistry, type Node, type Size } from '@culmjs/core'
import { node, siteWith, text } from '../../core/__tests__/kit.ts'
import type { Browser, Page } from '../src/measure/browser.ts'
import { openGpu } from './fixtures/gpu.ts'

// A visit to a page with a custom shader as it is served: the loader, the host and the real clock.
let browser: Browser
before(async () => {
  const r = await openGpu()
  assert.ok(r.ok, JSON.stringify(r))
  browser = r.browser
})
after(() => browser?.close())

const region = (id: string, height: Size): Node => ({
  ...node(id, 'column', [text(id + 'title', 'Field notes')]),
  style: { base: { bg: '#224466', height } },
  motion: { trigger: 'enter-view', gpu: 'fx' },
})
const px = (n: number): Size => ({ n, unit: 'px' })
const at = (id: string) => `document.querySelector('[data-id="${id}"]')`
const painted = (id: string) => `${at(id)}?.hasAttribute('data-gpu-painted')`

async function visit(
  nodes: Node[],
  run: (p: Page, origin: string) => Promise<void>,
  header?: Node[],
) {
  const doc = siteWith(nodes, {
    customEffects: [
      {
        name: 'fx',
        settings: {},
        source:
          'vec4 shade(vec2 uv){return vec4(uv.x,0.5+0.5*sin(u_time),0.0,1.0);}',
      },
    ],
  })
  if (header) doc.header.children = header
  const c = compilePage(doc, 'home', {
    registry: createRegistry({ gpu: { enabled: true } }),
    mode: 'measure',
  })
  assert.ok(c.ok, JSON.stringify(c.problems))
  assert.deepEqual(c.problems, [])
  const server = createServer((req, res) => {
    if (req.url === '/_culm/gpu.js')
      res.setHeader('content-type', 'text/javascript').end(c.assets![0].content)
    else
      res
        .setHeader('content-type', 'text/html')
        .end(req.url === '/away' ? '<p>Another page' : c.html)
  })
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
  const p = await browser.newPage()
  try {
    await p.unblock()
    await p.setViewport(1440, 900)
    await p.setReducedMotion(false)
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`
    assert.ok((await p.goto(origin, 15000)).ok)
    await run(p, origin)
    assert.deepEqual(p.errors, [])
  } finally {
    await p.close()
    server.close()
    server.closeAllConnections()
  }
}
async function wait(p: Page, condition: string, tries = 400) {
  const ok = await p.evaluate(
    `(async()=>{for(let n=0;n<${tries};n++){if(${condition})return true;await new Promise(r=>setTimeout(r,20))}return false})()`,
  )
  if (!ok)
    assert.fail(
      `${condition}: ${await p.evaluate(`JSON.stringify([innerWidth,innerHeight,[...document.querySelectorAll('[data-gpu-run]')].map(e=>[e.dataset.id,e.hasAttribute('data-gpu-painted')]),{...localStorage}])`)}`,
    )
}

test('a custom shader paints a band of any height at any window size', async () => {
  await visit([region('band', px(500))], async p => {
    for (const [w, h] of [
      [1440, 900],
      [1366, 768],
      [1920, 1080],
      [1280, 800],
      [390, 844],
    ] as const) {
      await p.setViewport(w, h)
      await wait(p, `innerWidth===${w} && ${painted('band')}`)
    }
  })
})

test('a shader stays while its region is scrolled away, under a sticky header too', async () => {
  const bar: Node = {
    ...node('bar', 'row', [text('brand', 'Reed Ledger')]),
    style: { base: { height: px(60) } },
  }
  const hero = region('hero', { n: 100, unit: 'vh' })
  // a shader paints only behind content a visitor can see, so this title stays clear of the header
  hero.style!.base!.padding = [200, 0, 0, 0]
  await visit(
    [hero, region('rest', px(1200))],
    async p => {
      await wait(p, painted('hero'))
      // from here on the scroll uncovers no pixel of the window that the hero did not hold
      await p.evaluate(
        `(scrollTo(0,60),new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))`,
      )
      await wait(p, painted('hero'))
      await p.evaluate(
        `window.lost=0;new MutationObserver(rs=>rs.map(r=>r.oldValue!==null&&lost++)).observe(${at('hero')},{attributes:true,attributeFilter:['data-gpu-painted'],attributeOldValue:true});scrollTo(0,70)`,
      )
      assert.ok(
        await p.evaluate(
          `document.querySelector('.s-header').getBoundingClientRect().bottom>${at('hero')}.getBoundingClientRect().top`,
        ),
      )
      for (let i = 0; i < 12; i++) {
        await p.evaluate(
          `(scrollBy(0,5),new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))`,
        )
        assert.ok(await p.evaluate(painted('hero')))
      }
      assert.equal(await p.evaluate('lost'), 0)
    },
    [bar],
  )
})

test('a stall at load leaves the shader on', async () => {
  await visit([region('hero', px(500))], async (p, origin) => {
    await wait(p, painted('hero'))
    await p.evaluate(
      `(async()=>{for(let i=0;i<14;i++)await new Promise(r=>requestAnimationFrame(()=>{const t=performance.now();while(performance.now()-t<45);r()}))})()`,
    )
    await wait(p, painted('hero'))
    assert.ok((await p.goto(origin, 15000)).ok)
    await wait(p, painted('hero'))
  })
})

test('the back button brings the shader back', async t => {
  await visit([region('hero', px(500))], async (p, origin) => {
    await wait(p, painted('hero'))
    await p.evaluate(`addEventListener('pageshow',e=>window.kept=e.persisted)`)
    assert.ok((await p.goto(origin + 'away', 15000)).ok)
    await p.evaluate(`void setTimeout(()=>history.back())`)
    for (let i = 0; i < 100; i++) {
      await new Promise(r => setTimeout(r, 50))
      if (await p.evaluate(`!!${at('hero')}`).catch(() => false)) break
    }
    await wait(p, painted('hero'))
    // Full Chrome gives the same page back. The headless shell and Playwright's WebKit load it again, so there the two events are sent by hand.
    const kept = await p.evaluate('window.kept===true')
    t.diagnostic(kept ? 'the page was kept' : 'the events were sent by hand')
    if (!kept) {
      await p.evaluate(`dispatchEvent(new Event('pagehide'))`)
      assert.equal(await p.evaluate(painted('hero')), false)
      await p.evaluate(`dispatchEvent(new Event('pageshow'))`)
      await wait(p, painted('hero'))
    }
    assert.equal(
      await p.evaluate(`document.querySelectorAll('.culm-plane').length`),
      1,
    )
  })
})
