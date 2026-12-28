import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import { compilePage, type Motion, type Node } from '@culmjs/core'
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
const get=id=>document.querySelector('[data-id="'+id+'"]');`

/** A measured page (it names its blocks), with the scripts the live page gets for the same document. */
async function live<T>(nodes: Node[], body: string, width = 1200) {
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
    await p.setViewport(width, 800)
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

test('a block enters, answers a state and staggers an inner row, each on its own; the mark stays until the last one stops', async () => {
  const lamps = node('lamps', 'row', [text('a', 'A'), text('b', 'B')])
  const card = node('card', 'column', [text('title', 'Reed'), lamps])
  card.state = [{ name: 'mode', values: 'on-off', initial: 'off' }]
  card.motion = [
    {
      trigger: 'enter-view',
      steps: [
        {
          target: { id: 'lamps', part: 'children' },
          from: { opacity: 0 },
          to: { opacity: 1 },
          durationMs: 40,
          staggerMs: 300,
        },
      ],
    },
    {
      trigger: { state: 'mode', is: 'on' },
      host: true,
      steps: [
        {
          target: { id: 'title' },
          from: { yPx: 0 },
          to: { yPx: -8 },
          durationMs: 40,
        },
      ],
    },
  ] satisfies Motion[]
  const got = await live<unknown[]>(
    [card],
    `const card=get('card'),of=id=>get(id).getAnimations();
    await until(()=>of('b').length);
    const waits=[of('a')[0].effect.getTiming().delay,of('b')[0].effect.getTiming().delay];
    await until(()=>[...of('a'),...of('b')].every(a=>a.playState==='finished'));
    const before=[getComputedStyle(get('b')).opacity,of('title').length,card.hasAttribute('data-cm-on')];
    card.setAttribute('data-s-mode','on');
    await until(()=>of('title')[0]?.playState==='finished');
    const lifted=getComputedStyle(get('title')).translate;
    card.setAttribute('data-s-mode','off');await tick();
    return [waits,before,lifted,of('title').length,of('b').length,card.hasAttribute('data-cm-on')]`,
  )
  assert.deepEqual(got, [[0, 300], ['1', 0, true], '0px -8px', 0, 1, true])
})
