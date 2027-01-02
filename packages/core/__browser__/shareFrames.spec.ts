// Equal motions share their keyframes and rules. Every element of a page plays the same animations with sharing on and off.
import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import { compilePage, type Motion, type Node, type Step } from '../src/index.ts'
import { sharing } from '../src/compile/shareRules.ts'
import { node, sampleRegistry, siteWith, text } from '../__tests__/kit.ts'
import {
  openBrowser,
  type Browser,
  type Page,
} from '../../tools/src/measure/browser.ts'
import { forced } from './sameStyles.ts'

let browser: Browser
before(async () => {
  const b = await openBrowser()
  assert.ok(b.ok, JSON.stringify(b))
  browser = b.browser
})
after(() => browser?.close())

const url = 'https://site.culm.invalid/'
const compile = (nodes: Node[], on: boolean, mode?: 'measure') => {
  sharing.on = on
  try {
    const r = compilePage(siteWith(nodes), 'home', {
      registry: sampleRegistry(),
      mode,
    })
    assert.ok(r.ok, JSON.stringify(r.problems))
    return r
  } finally {
    sharing.on = true
  }
}
async function read<T>(
  nodes: Node[],
  on: boolean,
  run: (p: Page) => Promise<T>,
  { reduced = false, edit = (h: string) => h } = {},
): Promise<T> {
  const r = compile(nodes, on)
  // a pulse starts and stops by itself as it comes into view and leaves it (offScreen), at a moment no test can hold it: here it always plays
  const html = r.html.replaceAll(
    'animation-trigger:var(--s-tr,--s-iv play pause)',
    '',
  )
  const files = new Map((r.assets ?? []).map(a => [url + a.path, a.content]))
  const p = await browser.newPage()
  try {
    await p.answer(async u =>
      u === url
        ? { type: 'text/html', body: edit(html) }
        : files.has(u)
          ? { type: 'text/javascript', body: files.get(u)! }
          : undefined,
    )
    await p.setViewport(800, 600)
    await p.setScheme('light') // it asks for reduced motion too, so the next line sets that back
    await p.setReducedMotion(reduced)
    assert.ok((await p.goto(url, 15000)).ok)
    // a live page names no node (and a measured one holds its pulse still): take each element's id from the measured page
    await p.evaluate(`{
      const all = d => [...d.querySelectorAll('.s-site *')]
      const ids = all(new DOMParser().parseFromString(${JSON.stringify(compile(nodes, on, 'measure').html)}, 'text/html'))
      all(document).forEach((e, i) => { if (ids[i].dataset.id) e.dataset.id = ids[i].dataset.id })
    }`)
    return await run(p)
  } finally {
    await p.close()
  }
}

const step = (
  from: Step['from'],
  to: Step['to'],
  more: Partial<Step> = {},
): Step => ({ target: 'self', from, to, durationMs: 400, ...more })
const fade = (more?: Partial<Step>) =>
  step({ opacity: 0 }, { opacity: 1 }, more)
const slide = (more?: Partial<Step>) => step({ xPx: 0 }, { xPx: 80 }, more)
const rise = (more?: Partial<Step>) => step({ yPx: 24 }, { yPx: 0 }, more)
const line = (
  id: string,
  trigger: Motion['trigger'],
  steps: Step[],
  base: object = {},
): Node =>
  text(id, id, { motion: { trigger, steps }, style: { base } as Node['style'] })
const span = (id: string): Node => ({
  ...line(id, 'load', [slide()]),
  props: { level: 'span', runs: [{ text: id }] },
})
const button = (id: string, steps: Step[]): Node => ({
  ...node(id, 'button'),
  props: { label: id },
  motion: { trigger: 'press', steps },
})
const ON = { state: 'mode', is: 'on' }
const beating = (id: string): Node => ({
  ...node(id, 'box'),
  motion: { trigger: 'load', steps: [fade()] },
  style: { base: { pulse: { kind: 'beat', ms: 900 } } },
})
const column = (id: string, kids: Node[], motion?: Motion): Node => ({
  ...node(id, 'column', kids),
  ...(motion && { motion }),
})

// pairs of equal motions, and one like them but for a duration, an ease, a delay or a trigger
const PAGE: Node[] = [
  line('load1', 'load', [fade(), slide({ delayMs: 100 })]),
  line('load2', 'load', [fade(), slide({ delayMs: 100 })]),
  line('load3', 'load', [fade({ durationMs: 900 }), slide()]),
  line('load4', 'load', [fade({ ease: 'ease-out' }), fade()]),
  line('hover1', 'hover', [slide()]),
  line('hover2', 'hover', [slide()]),
  line('hover3', 'hover', [slide({ delayMs: 50 })]),
  button('press1', [slide()]),
  button('press2', [slide()]),
  {
    ...column('holder', [
      line('state1', ON, [fade()]),
      line('state2', ON, [fade()]),
      // two programs on one child, on one property and on two axes
      column('meet', [line('met', 'load', [fade()])], {
        trigger: ON,
        steps: [fade({ target: 'children' })],
      }),
      column('cross', [line('crossed', 'load', [slide()])], {
        trigger: ON,
        steps: [rise({ target: 'children' })],
      }),
    ]),
    state: [{ name: 'mode', values: 'on-off', initial: 'on' }],
  },
  node('inline', 'box', [span('span1'), span('span2')]),
  beating('pulse1'),
  beating('pulse2'),
  line('late1', 'load', [fade()], { appearAfter: 20 }),
  line('late2', 'load', [fade()], { appearAfter: 20 }),
  column('parent1', [text('kid1', 'kid')], {
    trigger: 'scroll',
    steps: [fade({ target: 'children' })],
  }),
  column('parent2', [text('kid2', 'kid')], {
    trigger: 'scroll',
    steps: [fade({ target: 'children' })],
  }),
  line('scroll1', 'scroll', [fade(), slide()]),
  line('scroll2', 'scroll', [fade(), slide()]),
  line('scroll3', 'scroll', [fade({ durationMs: 900 }), slide()]),
  {
    ...node('spacer', 'box'),
    style: { base: { height: { n: 2000, unit: 'px' } } },
  },
]

/** Every element's animations, then its whole computed style with the timed ones half-way and at their end, at three scroll places. Keyframes names are left out: they are what differs. */
const PLAYED = `(async () => {
  const frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
  const plain = s => s.replace(/cm-k\\d+-\\d+/g, 'k')
  const els = [...document.querySelectorAll('[data-id]')]
  const about = a => {
    const t = a.timeline
    return {
      frames: a.effect.getKeyframes(), timing: a.effect.getTiming(), css: a.animationName.replace(/^cm-k.*/, 'k'),
      timeline: t && t.constructor.name, axis: t && t.axis, subject: t && t.subject && t.subject.dataset.id,
      range: [a.rangeStart, a.rangeEnd].map(r => r && r.offset ? r.rangeName + r.offset : r),
    }
  }
  const style = e => { const c = getComputedStyle(e); return [...c].sort().map(k => plain(k + ':' + c.getPropertyValue(k))).join(';') }
  const seek = at => {
    for (const a of document.getAnimations()) {
      if (a.timeline !== document.timeline) continue
      const { endTime } = a.effect.getComputedTiming()
      a.pause()
      a.currentTime = at * (isFinite(endTime) ? endTime : 900)
    }
  }
  // an appearAfter's keyframes read the entrance's own opacity, so it is held before they are listed
  seek(0)
  const out = { animations: Object.fromEntries(els.map(e => [e.dataset.id, e.getAnimations().map(about)])), styles: {} }
  for (const at of [0, 0.5, 1])
    for (const y of [0, 300, 700]) {
      scrollTo(0, y)
      seek(at)
      await frame()
      for (const e of els) out.styles[e.dataset.id + '@' + at + '/' + y] = style(e)
    }
  return JSON.stringify(out)
})()`
type Played = {
  animations: Record<
    string,
    { frames: Keyframe[]; timeline: string; subject?: string }[]
  >
  styles: Record<string, string>
}

test('every element plays the same animations, frame for frame, with equal motions shared', async () => {
  const on = compile(PAGE, true).css
  const off = compile(PAGE, false).css
  assert.ok(on.includes('animation-trigger:var(--s-tr,--s-iv play pause)'))
  const frames = (css: string) => css.match(/@keyframes cm-k/g)!.length
  assert.ok(frames(on) < frames(off) / 2, `${frames(off)} to ${frames(on)}`)
  // at rest, and with every hover and press on at once
  for (const edit of [(h: string) => h, forced]) {
    const [shared, alone] = await Promise.all(
      [true, false].map(async s =>
        read(
          PAGE,
          s,
          async p => JSON.parse(await p.evaluate(PLAYED)) as Played,
          {
            edit,
          },
        ),
      ),
    )
    assert.deepEqual(shared.animations, alone.animations)
    for (const k of Object.keys(alone.styles))
      assert.equal(shared.styles[k], alone.styles[k], k)
    // the page does play what it compares
    const count = (id: string) => shared.animations[id]!.length
    assert.deepEqual(
      ['load1', 'state1', 'met', 'crossed', 'pulse1', 'late1'].map(count),
      [2, 1, 2, 2, 2, 2],
    )
    const hot = edit === forced ? 1 : 0
    assert.deepEqual(['hover1', 'hover2', 'press1', 'press2'].map(count), [
      hot,
      hot,
      hot,
      hot,
    ])
    assert.equal(shared.animations.scroll2![0]!.timeline, 'ViewTimeline')
    // each child is measured on its own parent
    assert.equal(shared.animations.kid1![0]!.subject, 'parent1')
    assert.equal(shared.animations.kid2![0]!.subject, 'parent2')
    assert.notEqual(shared.styles['load2@0.5/0'], shared.styles['load2@1/0'])
  }
})

test('one block whose two equal programs take turns starts the second anew', async () => {
  const turns: Node[] = [
    {
      ...column('holder', [line('child', ON, [fade({ durationMs: 10_000 })])], {
        trigger: { state: 'mode', is: 'off' },
        steps: [fade({ durationMs: 10_000, target: 'children' })],
      }),
      state: [{ name: 'mode', values: 'on-off', initial: 'off' }],
    },
  ]
  for (const on of [true, false]) {
    const times = await read(turns, on, p =>
      p.evaluate<number[]>(`(async () => {
        const at = id => document.querySelector('[data-id="' + id + '"]')
        const out = []
        for (const mode of ['on', 'off']) {
          const [a] = at('child').getAnimations()
          a.currentTime = 8000
          at('holder').dataset.sMode = mode
          out.push(...at('child').getAnimations().map(a => a.currentTime ?? 0))
        }
        return out
      })()`),
    )
    assert.equal(times.length, 2)
    for (const t of times) assert.ok(t < 4000, `${on} ${times}`)
  }
})

test('under reduced motion a page of shared motions plays none', async () => {
  assert.equal(
    await read(
      PAGE,
      true,
      p => p.evaluate<number>(`document.getAnimations().length`),
      { reduced: true, edit: forced },
    ),
    0,
  )
})
