import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import { compilePage, type Node } from '../src/index.ts'
import { PLAYBACK_TIMELINE_SCRIPT } from '../src/scripts/scriptsMin.ts'
import { node, sampleRegistry, siteWith, text } from '../__tests__/kit.ts'
import {
  openBrowser,
  type Browser,
  type Page,
} from '../../tools/src/measure/browser.ts'

let browser: Browser
before(async () => {
  const b = await openBrowser()
  assert.ok(b.ok, JSON.stringify(b))
  browser = b.browser
})
after(() => browser?.close())

const url = 'https://site.culm.invalid/'
// The page's policy runs no script of the test's own, so the wait is evaluated.
const wait = (ms: number) => `new Promise(r=>setTimeout(r,${ms}))`
async function open(
  nodes: Node[],
  run: (p: Page) => Promise<void>,
  reduced = false,
) {
  const r = compilePage(siteWith(nodes), 'home', {
    registry: sampleRegistry(),
    mode: 'live',
  })
  assert.ok(r.ok, JSON.stringify(r.problems))
  const html = r.html.replace(
    '</head>',
    () =>
      `<style>html,body{margin:0}h2{font:48px/1.4 Arial;margin:0}</style></head>`,
  )
  const p = await browser.newPage()
  try {
    await p.answer(async u =>
      u === url
        ? { type: 'text/html', body: html }
        : u === url + 'favicon.ico'
          ? { type: 'image/x-icon', body: '' }
          : undefined,
    )
    await p.setViewport(800, 600)
    await p.setReducedMotion(reduced)
    assert.ok((await p.goto(url, 15000)).ok)
    await run(p)
    assert.deepEqual(p.errors, [])
  } finally {
    await p.close()
  }
}

// A 200 px bar sliding one width to the right over 2 s, linear: 2.5 s and 5 s
// fall at different points of the cycle, and neither is its end.
const slider = (): Node => ({
  ...node('track', 'column', [
    {
      ...node('bar', 'box'),
      style: {
        base: {
          width: { n: 200, unit: 'px' },
          height: { n: 40, unit: 'px' },
          bg: 'ink',
        },
      },
      motion: {
        trigger: 'enter-view',
        repeat: 'loop',
        steps: [
          {
            target: 'self',
            from: { xPercent: 0 },
            to: { xPercent: 100 },
            durationMs: 2000,
            ease: 'linear',
          },
        ],
      },
    },
  ]),
})
const left = `(()=>{const b=document.querySelector('[data-culm-motion]');return b.getBoundingClientRect().left-b.parentElement.getBoundingClientRect().left})()`

test('a looping motion is somewhere else in its cycle after 2.5 s and 5 s', async () => {
  await open([slider()], async p => {
    await p.evaluate(wait(2500))
    const a = await p.evaluate<number>(left)
    await p.evaluate(wait(2500))
    const b = await p.evaluate<number>(left)
    assert.ok(Math.abs(a - b) > 20, `${a} vs ${b}`)
    // A motion that played once would rest at its end, 200 px to the right.
    for (const x of [a, b]) assert.ok(x < 190, `${x}`)
    assert.ok(
      await p.evaluate<boolean>(
        `document.getAnimations().some(a=>a.playState==='running')`,
      ),
    )
  })
})

test('a stationary loop runs on the playback host too', async () => {
  // An opacity loop on a child moves nothing, so the page ships the playback profile.
  const fader: Node = {
    ...node('track', 'column', [text('word', 'Reed')]),
    motion: {
      trigger: 'enter-view',
      repeat: 'loop',
      steps: [
        {
          target: { id: 'word' },
          from: { opacity: 0 },
          to: { opacity: 1 },
          durationMs: 2000,
          ease: 'linear',
        },
      ],
    },
  }
  const r = compilePage(siteWith([fader]), 'home', {
    registry: sampleRegistry(),
    mode: 'live',
  })
  assert.ok(r.ok)
  assert.equal(r.scripts.at(-1)?.code, PLAYBACK_TIMELINE_SCRIPT)
  await open([fader], async p => {
    const alpha = `+getComputedStyle(document.querySelector('[data-culm-motion] p')).opacity`
    await p.evaluate(wait(2500))
    const a = await p.evaluate<number>(alpha)
    await p.evaluate(wait(2500))
    const b = await p.evaluate<number>(alpha)
    assert.ok(Math.abs(a - b) > 0.1, `${a} vs ${b}`)
    for (const x of [a, b]) assert.ok(x < 0.95, `${x}`)
  })
})

test('under reduced motion a loop holds still', async () => {
  await open(
    [slider()],
    async p => {
      const a = await p.evaluate<number>(left)
      await p.evaluate(wait(2500))
      const b = await p.evaluate<number>(left)
      assert.equal(a, 0)
      assert.equal(b, 0)
      assert.equal(
        await p.evaluate<number>(`document.getAnimations().length`),
        0,
      )
    },
    true,
  )
})

test('a per-unit hover lifts only the letter under the pointer', async () => {
  const title = text('title', '', {
    props: { level: 'h2', runs: [{ text: 'Reed' }] },
    motion: {
      trigger: 'enter-view',
      steps: [
        {
          target: 'letters',
          from: { opacity: 0, yPx: 12 },
          to: { opacity: 1, yPx: 0 },
          durationMs: 100,
          staggerMs: 30,
          ease: 'ease-out',
        },
      ],
    },
    style: { base: { unitHover: { yPx: -8, color: 'accent' } } },
  })
  await open([title], async p => {
    const tops = `[...document.querySelectorAll('h2 .cm-frag:not(:has(.cm-frag))')].map(e=>{const r=e.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2,r.top]})`
    await p.evaluate(wait(800))
    const before = await p.evaluate<[number, number, number][]>(tops)
    assert.equal(before.length, 4)
    await p.pointer(before[2][0], before[2][1])
    await p.evaluate(wait(600))
    const lifted = await p.evaluate<[number, number, number][]>(tops)
    lifted.forEach(([, , top], i) =>
      assert.ok(
        Math.abs(top - before[i][2] - (i === 2 ? -8 : 0)) < 0.5,
        `letter ${i}: ${before[i][2]} to ${top}`,
      ),
    )
    const colours = await p.evaluate<string[]>(
      `[...document.querySelectorAll('h2 .cm-frag:not(:has(.cm-frag))')].map(e=>getComputedStyle(e).color)`,
    )
    assert.notEqual(colours[2], colours[0])
    assert.equal(colours[1], colours[0])
    // The pointer leaves: the letter settles back.
    await p.pointer(790, 590)
    await p.evaluate(wait(600))
    const back = await p.evaluate<[number, number, number][]>(tops)
    back.forEach(([, , top], i) =>
      assert.ok(Math.abs(top - before[i][2]) < 0.5),
    )
  })
})

test('a loop that remounts pauses again while it is off-screen', async () => {
  const far: Node = {
    ...node('spacer', 'box'),
    style: { base: { height: { n: 100, unit: 'vh' } } },
  }
  const far2 = { ...far, id: 'spacer2', name: 'spacer2' }
  await open([slider(), far, far2], async p => {
    await p.evaluate(wait(500))
    await p.evaluate(`scrollTo(0,1200)`)
    await p.evaluate(wait(300))
    await p.setReducedMotion(true)
    await p.setReducedMotion(false)
    await p.evaluate(wait(500))
    const states = `document.getAnimations().map(a=>a.playState)`
    const off = await p.evaluate<string[]>(states)
    // Off-screen the loop holds no running animation (it may hold none at all)...
    assert.ok(!off.includes('running'), `${off}`)
    // ...and a loop that was only dead would pass that: back in view it runs.
    await p.evaluate(`scrollTo(0,0)`)
    await p.evaluate(wait(500))
    assert.ok((await p.evaluate<string[]>(states)).includes('running'))
  })
})

test('a pulse keeps playing beside appearAfter and beside a CSS entrance, and neither replaces the other', async () => {
  const pulse = { kind: 'beat', ms: 900 } as const
  const box = (id: string, more: object): Node => ({
    ...node(id, 'box'),
    style: {
      base: {
        height: { n: 40, unit: 'px' },
        pulse,
        ...more,
      },
    } as Node['style'],
  })
  const entrance = {
    trigger: 'load',
    steps: [
      {
        target: 'self',
        from: { opacity: 0 },
        to: { opacity: 1 },
        durationMs: 400,
      },
    ],
  } as Node['motion']
  await open(
    [
      box('appears', { appearAfter: 100 }),
      { ...box('enters', {}), motion: entrance },
      { ...box('both', { appearAfter: 100 }), motion: entrance },
    ],
    async p => {
      const names = await p.evaluate<string[]>(
        `[...document.querySelector('main > div').children].map(e=>getComputedStyle(e).animationName)`,
      )
      assert.equal(names.length, 3)
      assert.match(names[0]!, /s-beat.*s-appear/)
      assert.match(names[1]!, /s-beat.*cm-k/)
      assert.match(names[2]!, /s-beat.*cm-k.*appear/)
    },
  )
})
