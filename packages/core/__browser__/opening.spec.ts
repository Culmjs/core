import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import { compilePage, type Node } from '../src/index.ts'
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
/** Long, so a frame that arrives late on a busy machine still falls inside the transition. */
const MS = 1200
/** Frames to watch where nothing should move. */
const QUICK = 300

// Two of each: set `a` plays its transition as it opens and closes (`opening`), set `b` has the same transition without it, as a page had before.
const transition = (opening: boolean) => ({
  what: 'all' as const,
  ms: MS,
  ease: 'smooth' as const,
  ...(opening ? { opening: true as const } : {}),
})
function blocks(set: 'a' | 'b'): Node[] {
  const t = transition(set === 'a')
  const [dlg, state] = [`dlg${set}`, set === 'a' ? 'e' : 'f']
  return [
    {
      ...node(`open${set}`, 'button'),
      props: { label: `Open ${set}`, opens: dlg, command: 'show-modal' },
    },
    {
      ...node(dlg, 'box', [
        text(`${dlg}h`, 'Title', {
          props: { level: 'h2', runs: [{ text: 'Title' }] },
        }),
        {
          ...node(`close${set}`, 'button'),
          props: { label: `Close ${set}`, opens: dlg, command: 'close' },
        },
      ]),
      props: { layer: 'dialog' },
      style: {
        base: { opacity: 0, scale: 0.95, transition: t },
        open: { opacity: 1, scale: 1 },
      },
    },
    {
      ...node(`acc${set}`, 'details', [
        text(`${set}1`, 'First line of the answer'),
        text(`${set}2`, 'Second line of the answer'),
        text(`${set}3`, 'Third line of the answer'),
      ]),
      props: { summary: `Question ${set}` },
      style: { base: { transition: t } },
    },
    {
      ...node(`wrap${set}`, 'column', [
        {
          ...node(`tg${set}`, 'button'),
          props: { label: `Toggle ${set}` },
          on: [{ on: 'click', do: { toggle: state } }],
        },
        {
          ...node(`sh${set}`, 'column', [text(`${set}s`, 'Shown by a state')]),
          style: {
            base: {
              hidden: true,
              opacity: 0,
              transition: { ...t, what: 'opacity' },
            },
            when: [{ state, is: 'on', decl: { hidden: false, opacity: 1 } }],
          },
        },
      ]),
      state: [{ name: state, values: 'on-off', initial: 'off' }],
    },
  ]
}

/** Records `read()` on every frame until stopped, with the transitions the page is running. */
const REC = `(read) => {
  const out = []
  let on = true
  const loop = () => {
    if (!on) return
    out.push(read())
    requestAnimationFrame(loop)
  }
  loop()
  return () => { on = false; return out }
}`
/** The animations of an element and what it holds. Chrome lists no animation for a `::details-content` transition, so a details is waited on by time as well. */
const RUNNING = `window.running = (el) => document.getAnimations().filter(a => el.contains(a.effect && a.effect.target))`
/** Resolves once the element runs no animation and the transition's own length has passed, counted in frames of the page's clock. */
const IDLE = `(el, ms) => new Promise(res => {
  const t0 = performance.now()
  const f = () => {
    const gone = performance.now() - t0 > 20000
    if ((!window.running(el).length && performance.now() - t0 > ms) || gone) res(true)
    else requestAnimationFrame(f)
  }
  requestAnimationFrame(f)
})`

async function open(
  run: (p: Page) => Promise<void>,
  o: { reduced?: boolean } = {},
) {
  const r = compilePage(siteWith([...blocks('a'), ...blocks('b')]), 'home', {
    registry: sampleRegistry(),
    mode: 'live',
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  const files = new Map((r.assets ?? []).map(a => [url + a.path, a.content]))
  const p = await browser.newPage()
  try {
    await p.answer(async u =>
      u === url
        ? { type: 'text/html', body: r.html }
        : files.has(u)
          ? { type: 'text/javascript', body: files.get(u)! }
          : u === url + 'favicon.ico'
            ? { type: 'image/x-icon', body: '' }
            : undefined,
    )
    await p.setViewport(800, 900)
    await p.setReducedMotion(o.reduced === true)
    assert.ok((await p.goto(url, 15000)).ok)
    await p.evaluate(RUNNING)
    await run(p)
    assert.deepEqual(p.errors, [])
  } finally {
    await p.close()
  }
}

// The three blocks of a set, as page expressions.
const DLG = (s: string) => `document.querySelector('dialog#w-dlg${s}')`
const ACC = (s: string) =>
  `document.querySelectorAll('details')[${s === 'a' ? 0 : 1}]`
const SH = (s: string) =>
  `document.querySelector('[data-s-${s === 'a' ? 'e' : 'f'}] > div')`

type Seen = {
  o: number
  d: string
  open: boolean
  h: number
  props: string[]
}
/** What a frame sees of an element: its opacity and display, whether it is open, and its content's height (the element less its summary). */
const READ = (el: string) => `() => {
  const e = ${el}
  const s = e.querySelector(':scope > summary')
  return {
    o: parseFloat(getComputedStyle(e).opacity),
    d: getComputedStyle(e).display,
    open: !!e.open,
    h: e.getBoundingClientRect().height - (s ? s.getBoundingClientRect().height : 0),
    props: window.running(e).map(a => a.transitionProperty + (a.effect.pseudoElement || '')),
  }
}`
const record = (p: Page, el: string) =>
  p.evaluate(`window.__stop = (${REC})(${READ(el)})`)
const stopped = (p: Page) => p.evaluate<Seen[]>(`window.__stop()`)
const idle = (p: Page, el: string, ms: number) =>
  p.evaluate(`(${IDLE})(${el}, ${ms})`)
/** A trusted key press on the element's trigger: focus it, then Enter, as a person at a keyboard does. */
async function press(p: Page, el: string) {
  await p.evaluate(`${el}.focus()`)
  await p.key('Enter', true)
  await p.key('Enter', false)
}
/** Polls in the page, a frame at a time, until the expression holds. */
const until = (p: Page, cond: string) =>
  p.evaluate<boolean>(`new Promise(res => {
    const t0 = performance.now()
    const f = () => ${cond} ? res(true) : performance.now() - t0 > 20000 ? res(false) : requestAnimationFrame(f)
    f()
  })`)

/** A block of one set: how to switch it on and off, what to read, and what holds at the end of each. */
const parts = (s: 'a' | 'b') => ({
  dialog: {
    el: DLG(s),
    on: `document.querySelector('button[command=show-modal][commandfor=w-dlg${s}]')`,
    off: `document.querySelector('button[command=close][commandfor=w-dlg${s}]')`,
    isOn: `${DLG(s)}.open`,
    isOff: `!${DLG(s)}.open`,
  },
  details: {
    el: ACC(s),
    on: `${ACC(s)}.querySelector(':scope > summary')`,
    off: `${ACC(s)}.querySelector(':scope > summary')`,
    isOn: `${ACC(s)}.open`,
    isOff: `!${ACC(s)}.open`,
  },
  state: {
    el: SH(s),
    on: `[...document.querySelectorAll('button')].find(b => b.textContent === 'Toggle ${s}')`,
    off: `[...document.querySelectorAll('button')].find(b => b.textContent === 'Toggle ${s}')`,
    isOn: `document.querySelector('[data-s-${s === 'a' ? 'e' : 'f'}]').getAttribute('data-s-${s === 'a' ? 'e' : 'f'}') === 'on'`,
    isOff: `document.querySelector('[data-s-${s === 'a' ? 'e' : 'f'}]').getAttribute('data-s-${s === 'a' ? 'e' : 'f'}') === 'off'`,
  },
})
type Part = ReturnType<typeof parts>['dialog']

/** Switch a block on, then off, with a real key press, sampling every frame in real time. */
/** `wait`: how long to let the transition run: its length, or a few frames where none is expected. */
async function cycle(p: Page, b: Part, wait = MS + 200) {
  await record(p, b.el)
  await press(p, b.on)
  assert.ok(await until(p, b.isOn), 'it opened')
  await idle(p, b.el, wait)
  const opening = await stopped(p)
  await record(p, b.el)
  await press(p, b.off)
  assert.ok(await until(p, b.isOff), 'it closed')
  await idle(p, b.el, wait)
  const closing = await stopped(p)
  return { opening, closing }
}
const between = (v: number, lo: number, hi: number) => v > lo && v < hi
const shown = (x: Seen) => x.d !== 'none'

test('a dialog fades and zooms in and out: its opacity is between 0 and 1 while it is displayed, on opening and on closing, and it ends not displayed', async () => {
  await open(async p => {
    const { opening, closing } = await cycle(p, parts('a').dialog)
    assert.ok(
      opening.some(x => x.open && shown(x) && between(x.o, 0, 1)),
      JSON.stringify(opening.map(x => [x.o, x.d])),
    )
    assert.equal(opening.at(-1)!.o, 1)
    // closing: the dialog is no longer `open`, it is still drawn, and its opacity is on the way down
    assert.ok(
      closing.some(x => !x.open && shown(x) && between(x.o, 0, 1)),
      JSON.stringify(closing.map(x => [x.o, x.d, x.open])),
    )
    assert.equal(closing.at(-1)!.d, 'none')
    assert.equal(closing.at(-1)!.o, 0)
    // the opacity falls and rises in order: a transition, not a jump
    const o = opening.map(x => x.o).filter(v => v > 0 && v < 1)
    assert.deepEqual(
      o,
      [...o].sort((x, y) => x - y),
    )
    // the page's transition runs on opacity and scale (opening) and holds display and overlay (closing)
    assert.ok(opening.some(x => x.props.includes('opacity')))
    assert.ok(closing.some(x => x.props.includes('display')))
  })
})

test('a details slides its content: its height is between 0 and the open height on opening and on closing', async () => {
  await open(async p => {
    const { opening, closing } = await cycle(p, parts('a').details)
    const full = opening.at(-1)!.h
    assert.ok(full > 20, `open height ${full}`)
    assert.ok(
      opening.some(x => between(x.h, 0, full)),
      JSON.stringify(opening.map(x => x.h)),
    )
    assert.ok(
      closing.some(x => x.open === false && between(x.h, 0, full)),
      JSON.stringify(closing.map(x => [x.h, x.open])),
    )
    assert.equal(closing.at(-1)!.h, 0)
  })
})

test('a block a when layer shows and hides fades both ways, displayed all the while', async () => {
  await open(async p => {
    const { opening, closing } = await cycle(p, parts('a').state)
    assert.ok(
      opening.some(x => shown(x) && between(x.o, 0, 1)),
      JSON.stringify(opening.map(x => [x.o, x.d])),
    )
    assert.equal(opening.at(-1)!.o, 1)
    assert.ok(
      closing.some(x => shown(x) && between(x.o, 0, 1)),
      JSON.stringify(closing.map(x => [x.o, x.d])),
    )
    assert.equal(closing.at(-1)!.d, 'none')
    assert.ok(closing.some(x => x.props.includes('display')))
  })
})

test('the same three without opening go at once (the sampler sees no value between)', async () => {
  await open(async p => {
    const set = parts('b')
    for (const b of [set.dialog, set.state]) {
      const { opening, closing } = await cycle(p, b, QUICK)
      for (const x of [...opening, ...closing])
        assert.ok(x.o === 0 || x.o === 1, `${x.o} ${x.d}`)
      // a closing block is not drawn once it is closed
      assert.ok(
        !closing.some(
          x => !x.open && b === set.dialog && shown(x) && x.o > 0 && x.o < 1,
        ),
      )
    }
    const { opening, closing } = await cycle(p, set.details, QUICK)
    const full = opening.at(-1)!.h
    for (const x of [...opening, ...closing])
      assert.ok(x.h === 0 || x.h === full, `${x.h} of ${full}`)
  })
})

test('with reduced motion all three open and close at once, and nothing that is open is hidden', async () => {
  await open(
    async p => {
      const set = parts('a')
      let full = 0
      for (const [name, b] of Object.entries(set)) {
        const { opening, closing } = await cycle(p, b, QUICK)
        if (name === 'details') full = opening.at(-1)!.h
        // no frame between: an opacity of 0 or 1, a details of 0 or its full height, and no transition run at all
        for (const x of [...opening, ...closing]) {
          if (name === 'details') assert.ok(x.h === 0 || x.h === full, `${x.h}`)
          else assert.ok(x.o === 0 || x.o === 1, `${name} ${x.o}`)
          assert.deepEqual(x.props, [], name)
        }
        // open means seen: the last frame of opening is drawn, opaque and as tall as it gets
        const last = opening.at(-1)!
        assert.ok(shown(last), name)
        assert.ok(name === 'details' ? last.h > 20 : last.o === 1, name)
        assert.equal(closing.at(-1)!.d === 'none' || name === 'details', true)
      }
      assert.ok(full > 20)
    },
    { reduced: true },
  )
})
