// the page is put in its dark scheme by hand, so the rules of every scheme are kept
import '../__tests__/asWritten.ts'
import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import { compilePage, type Node, type SiteDocument } from '../src/index.ts'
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
      ...node(`pbtn${set}`, 'button'),
      props: {
        label: `Pop ${set}`,
        opens: `pop${set}`,
        command: 'toggle-popover',
      },
    },
    {
      ...node(`pop${set}`, 'box', [text(`pop${set}t`, 'In a popover')]),
      props: { layer: 'popover-auto' },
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
  o: {
    reduced?: boolean
    nodes?: Node[]
    width?: number
    dark?: boolean
    doc?: Partial<SiteDocument>
    /** Changes the page before it is served. */
    html?: (html: string) => string
  } = {},
) {
  const r = compilePage(
    siteWith(o.nodes ?? [...blocks('a'), ...blocks('b')], o.doc),
    'home',
    {
      registry: sampleRegistry(),
      mode: 'live',
    },
  )
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  const files = new Map((r.assets ?? []).map(a => [url + a.path, a.content]))
  const p = await browser.newPage()
  try {
    await p.answer(async u =>
      u === url
        ? { type: 'text/html', body: o.html?.(r.html) ?? r.html }
        : files.has(u)
          ? { type: 'text/javascript', body: files.get(u)! }
          : u === url + 'favicon.ico'
            ? { type: 'image/x-icon', body: '' }
            : undefined,
    )
    await p.setViewport(o.width ?? 800, 900)
    await p.setReducedMotion(o.reduced === true)
    assert.ok((await p.goto(url, 15000)).ok)
    await p.evaluate(RUNNING)
    // the saved dark scheme, as a visitor who chose it has
    if (o.dark)
      await p.evaluate(
        `document.querySelector('.s-site').classList.replace('s-scheme-auto', 's-scheme-dark')`,
      )
    await run(p)
    assert.deepEqual(p.errors, [])
  } finally {
    await p.close()
  }
}

// The three blocks of a set, as page expressions.
const DLG = (s: string) => `document.querySelector('dialog#w-dlg${s}')`
const POP = (s: string) => `document.querySelector('#w-pop${s}')`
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
    open: !!e.open || e.matches(':popover-open'),
    h: e.getBoundingClientRect().height - (s ? s.getBoundingClientRect().height : 0),
    props: window.running(e).map(a => a.transitionProperty + (a.effect.pseudoElement || '')),
  }
}`
const record = (p: Page, el: string) =>
  p.evaluate(`window.__stop = (${REC})(${READ(el)})`)
const stopped = <T = Seen>(p: Page) => p.evaluate<T[]>(`window.__stop()`)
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
const parts = (s: string) => ({
  dialog: {
    el: DLG(s),
    on: `document.querySelector('button[command=show-modal][commandfor=w-dlg${s}]')`,
    off: `document.querySelector('button[command=close][commandfor=w-dlg${s}]')`,
    isOn: `${DLG(s)}.open`,
    isOff: `!${DLG(s)}.open`,
  },
  popover: {
    el: POP(s),
    on: `document.querySelector('button[command=toggle-popover][commandfor=w-pop${s}]')`,
    off: `document.querySelector('button[command=toggle-popover][commandfor=w-pop${s}]')`,
    isOn: `${POP(s)}.matches(':popover-open')`,
    isOff: `!${POP(s)}.matches(':popover-open')`,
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

test('a popover fades and zooms in and out, as a dialog does, and its set without opening goes at once', async () => {
  await open(async p => {
    const { opening, closing } = await cycle(p, parts('a').popover)
    assert.ok(
      opening.some(x => x.open && shown(x) && between(x.o, 0, 1)),
      JSON.stringify(opening.map(x => [x.o, x.d])),
    )
    assert.equal(opening.at(-1)!.o, 1)
    assert.ok(
      closing.some(x => !x.open && shown(x) && between(x.o, 0, 1)),
      JSON.stringify(closing.map(x => [x.o, x.d, x.open])),
    )
    assert.equal(closing.at(-1)!.d, 'none')
    const plain = await cycle(p, parts('b').popover, QUICK)
    for (const x of [...plain.opening, ...plain.closing])
      assert.ok(x.o === 0 || x.o === 1, `${x.o}`)
  })
})

// An open details clips nothing: its content is clipped only while it is closed or sliding.
const edge = (set: string): Node[] => [
  {
    ...node(`acc${set}`, 'details', [
      {
        ...node(`rel${set}`, 'column', [
          text(`row${set}`, 'A line of the answer'),
          // sticks out 20 px to the left of the content box, as a tooltip or a shadow does
          {
            ...node(`out${set}`, 'box'),
            style: {
              base: {
                position: 'absolute',
                inset: {
                  left: { n: -20, unit: 'px' },
                  top: { n: 0, unit: 'px' },
                },
                width: { n: 12, unit: 'px' },
                height: { n: 12, unit: 'px' },
                bg: '#ff0000',
              },
            },
          },
        ]),
        style: { base: { position: 'relative' } },
      },
      {
        ...text(`fl${set}`, 'A floated line of the answer'),
        style: { base: { float: 'start', width: 'fill' } },
      },
    ]),
    props: { summary: `Q ${set}` },
    style: {
      base: { padding: 40, transition: { ...transition(true), ms: 300 } },
    },
  },
]
const CONTENT = (el: string) => `getComputedStyle(${el}, '::details-content')`

test('an open details clips nothing: overflow is visible once the slide has ended and clip while closed, a child that sticks out is hit, and a floated child stays inside', async () => {
  await open(
    async p => {
      const acc = ACC('a')
      const rec = (extra = '') =>
        `() => ({ ov: ${CONTENT(acc)}.overflow, h: ${acc}.getBoundingClientRect().height, open: ${acc}.open${extra} })`
      // closed: clipped
      assert.equal(await p.evaluate(`${CONTENT(acc)}.overflow`), 'clip')
      await p.evaluate(`window.__stop = (${REC})(${rec()})`)
      await press(p, `${acc}.querySelector(':scope > summary')`)
      assert.ok(await until(p, `${acc}.open`))
      await idle(p, acc, 600)
      const opening = await stopped<{ ov: string; h: number; open: boolean }>(p)
      const full = opening.at(-1)!.h
      assert.equal(opening.at(-1)!.ov, 'visible')
      // clipped while it slid: some frame in between is clip, and no frame is visible before the height has got there
      assert.ok(
        opening.some(x => x.ov === 'clip' && x.h > opening[0]!.h && x.h < full),
        JSON.stringify(opening),
      )
      const firstVisible = opening.findIndex(x => x.ov === 'visible')
      assert.ok(opening.slice(0, firstVisible).every(x => x.ov === 'clip'))
      assert.ok(
        opening[firstVisible]!.h >= full - 0.5,
        `${opening[firstVisible]!.h} of ${full}`,
      )
      // at rest: the child that sticks out 20 px is what a point there hits, and a floated child is drawn inside the details
      const rest = await p.evaluate<{
        hit: boolean
        on: boolean
        fl: [number, number, number]
      }>(`(() => {
        const all = [...document.querySelectorAll('details *')]
        const out = all.find(e => getComputedStyle(e).position === 'absolute')
        const o = out.getBoundingClientRect()
        const fl = all.find(e => getComputedStyle(e).float !== 'none')
        const r = fl.getBoundingClientRect()
        const d = ${acc}.getBoundingClientRect()
        return {
          hit: document.elementFromPoint(o.left + 6, o.top + 6) === out,
          on: document.elementFromPoint(r.left + 4, r.top + r.height / 2) === fl,
          fl: [r.height, r.bottom, d.bottom],
        }
      })()`)
      assert.equal(rest.hit, true, 'the child that sticks out is not clipped')
      assert.ok(rest.fl[0] > 10, `the floated child has a height: ${rest.fl}`)
      assert.ok(
        rest.fl[1] <= rest.fl[2] + 0.5,
        `and ends inside the details: ${rest.fl}`,
      )
      assert.equal(rest.on, true, 'and is what a point on it hits')
      // closing: clipped at once (the first frame that is no longer open), then closed
      await p.evaluate(`window.__stop = (${REC})(${rec()})`)
      await press(p, `${acc}.querySelector(':scope > summary')`)
      assert.ok(await until(p, `!${acc}.open`))
      await idle(p, acc, 600)
      const closing = await stopped<{ ov: string; h: number; open: boolean }>(p)
      assert.ok(
        closing.filter(x => !x.open).every(x => x.ov === 'clip'),
        JSON.stringify(closing),
      )
      assert.equal(closing.at(-1)!.h < full, true)
    },
    { nodes: edge('a') },
  )
})

/** The page as a browser with no `interpolate-size` reads it (Safari, Firefox). */
const noInterpolate = (html: string) =>
  html.replaceAll('(interpolate-size:allow-keywords)', '(no-such:x)')
const held = (set: string): Node[] => [
  {
    ...node(`acc${set}`, 'details', [
      text(`h1${set}`, 'First line of the answer'),
      {
        ...node(`btn${set}`, 'button'),
        props: { label: 'Inside', link: { url: 'https://example.com/' } },
      },
      {
        ...node(`fill${set}`, 'box', [
          text(`h3${set}`, 'As high as its words'),
        ]),
        style: { base: { height: 'fill' } },
      },
    ]),
    props: { summary: 'Held' },
    style: { base: { padding: 20, transition: transition(true) } },
  },
]
type Row = { h: number; cv: string; ov: string; open: boolean }
const ROW = `() => {
  const d = document.querySelector('details'), c = getComputedStyle(d, '::details-content')
  return { h: d.getBoundingClientRect().height, cv: c.contentVisibility, ov: c.overflow, open: d.open }
}`
/** Where the content sits, and whether the link in it takes focus. */
const INSIDE = `(() => {
  const d = document.querySelector('details'), a = d.querySelector('a')
  a.focus()
  const on = document.activeElement === a
  a.blur()
  return {
    on,
    display: getComputedStyle(d, '::details-content').display,
    boxes: [...d.querySelectorAll('div > *')].map(e => {
      const r = e.getBoundingClientRect()
      return [r.left, r.top, r.width, r.height].map(Math.round)
    }),
  }
})()`

test('the grid-row slide stays out of a browser with interpolate-size; without it the details slides too, with the same layout at rest and nothing focusable while closed', async () => {
  const rest: unknown[] = []
  for (const html of [undefined, noInterpolate])
    await open(
      async p => {
        type Inside = { on: boolean; display: string; boxes: number[][] }
        const closed = await p.evaluate<Inside>(INSIDE)
        assert.equal(closed.on, false)
        assert.equal(closed.display, html ? 'grid' : 'flow-root')
        const sum = `document.querySelector('summary')`
        const runs: Row[][] = []
        for (const want of [true, false]) {
          await p.evaluate(`window.__stop = (${REC})(${ROW})`)
          await press(p, sum)
          assert.ok(
            await until(
              p,
              `document.querySelector('details').open === ${want}`,
            ),
          )
          await idle(p, `document.querySelector('details')`, MS + 300)
          runs.push(await stopped<Row>(p))
          if (want) {
            const inside = await p.evaluate<Inside>(INSIDE)
            assert.equal(inside.on, true)
            rest.push(inside.boxes)
          }
        }
        const [opening, closing] = runs as [Row[], Row[]]
        const [lo, hi] = [opening[0]!.h, opening.at(-1)!.h]
        assert.ok(hi > lo + 40)
        for (const run of runs)
          assert.ok(
            run.some(x => between(x.h, lo + 1, hi - 1)),
            JSON.stringify(run.map(x => x.h)),
          )
        assert.equal(opening.at(-1)!.ov, 'visible')
        // drawn while it closes, and skipped by the browser's own rule once it is closed
        for (const x of closing.filter(x => !x.open && x.h > lo + 1))
          assert.deepEqual([x.cv, x.ov], ['visible', 'clip'], JSON.stringify(x))
        assert.deepEqual(
          [closing.at(-1)!.h, closing.at(-1)!.cv],
          [lo, 'hidden'],
        )
        assert.equal((await p.evaluate<Inside>(INSIDE)).on, false)
      },
      { nodes: held('r'), ...(html && { html }) },
    )
  assert.deepEqual(rest[0], rest[1])
})

test('a details a state hides fades out where the slide is a grid row, open or closed, and still slides while it is shown', async () => {
  const shown: Node[] = [
    {
      ...node('wrapx', 'column', [
        {
          ...node('flip', 'button'),
          props: { label: 'Flip' },
          on: [{ on: 'click', do: { toggle: 'x' } }],
        },
        {
          ...node('accx', 'details', [text('x1', 'The answer')]),
          props: { summary: 'Shown' },
          style: {
            base: { hidden: true, opacity: 0, transition: transition(true) },
            when: [
              { state: 'x', is: 'on', decl: { hidden: false, opacity: 1 } },
            ],
          },
        },
      ]),
      state: [{ name: 'x', values: 'on-off', initial: 'on' }],
    } as Node,
  ]
  for (const html of [undefined, noInterpolate])
    await open(
      async p => {
        const acc = `document.querySelector('details')`
        const look = `() => { const c = getComputedStyle(${acc}); return { on: c.display !== 'none', o: +c.opacity, h: ${acc}.getBoundingClientRect().height } }`
        for (const isOpen of [false, true]) {
          await p.evaluate(`${acc}.open = ${isOpen}`)
          await idle(p, acc, MS + 300)
          await p.evaluate(`window.__stop = (${REC})(${look})`)
          await press(p, `document.querySelector('button')`)
          await idle(p, acc, MS + 300)
          const run = await stopped<{ on: boolean; o: number }>(p)
          assert.ok(
            run.some(x => x.on && between(x.o, 0.05, 0.95)),
            `${!!html} ${isOpen} ${JSON.stringify(run)}`,
          )
          assert.equal(run.at(-1)!.on, false)
          await press(p, `document.querySelector('button')`)
          await idle(p, acc, MS + 300)
        }
        const full = await p.evaluate<number>(`(${look})().h`)
        await p.evaluate(`window.__stop = (${REC})(${look})`)
        await p.evaluate(`${acc}.open = false`)
        await idle(p, acc, MS + 300)
        const run = await stopped<{ h: number }>(p)
        assert.ok(
          run.some(x => between(x.h, run.at(-1)!.h + 1, full - 1)),
          JSON.stringify(run),
        )
      },
      { nodes: shown, ...(html && { html }) },
    )
})

test('with a delay a closing details keeps its content drawn until its height has reached 0', async () => {
  const delayed: Node[] = [
    {
      ...node('accd', 'details', [
        text('d1', 'First line of the answer'),
        text('d2', 'Second line of the answer'),
      ]),
      props: { summary: 'Delayed' },
      style: {
        base: {
          transition: { ...transition(true), ms: 800, delay: 400 },
        },
      },
    },
  ]
  await open(
    async p => {
      const acc = `document.querySelector('details')`
      const sum = `${acc}.querySelector(':scope > summary')`
      await press(p, sum)
      assert.ok(await until(p, `${acc}.open`))
      await idle(p, acc, 1400)
      const read = `() => ({
        cv: getComputedStyle(${acc}, '::details-content').contentVisibility,
        h: ${acc}.getBoundingClientRect().height - ${acc}.querySelector(':scope > summary').getBoundingClientRect().height,
        line: document.querySelector('details p').getBoundingClientRect().height,
        open: ${acc}.open,
      })`
      const full = await p.evaluate<number>(`(${read})().h`)
      await p.evaluate(`window.__stop = (${REC})(${read})`)
      await press(p, sum)
      assert.ok(await until(p, `!${acc}.open`))
      await idle(p, acc, 1400)
      const closing = await stopped<{
        cv: string
        h: number
        line: number
        open: boolean
      }>(p)
      // while the height is above 0 the content is drawn, in its lines, whatever the delay (Chrome 159 keeps it drawn with or without a delay on `content-visibility`, so the unit test pins the delay's text)
      const sliding = closing.filter(x => x.h > 0.5)
      assert.ok(sliding.length > 5, JSON.stringify(closing.map(x => x.h)))
      for (const x of sliding) {
        assert.equal(x.cv, 'visible', `h ${x.h} of ${full}`)
        assert.ok(x.line > 5, `a line is drawn: ${x.line}`)
      }
      // the delay held the height: some frames after closing began are still at full height; then it slid, and ended skipped
      assert.ok(closing.some(x => !x.open && x.h >= full - 0.5))
      assert.ok(closing.some(x => x.h > 0.5 && x.h < full - 0.5))
      assert.equal(closing.at(-1)!.h, 0)
      assert.equal(closing.at(-1)!.cv, 'hidden')
    },
    { nodes: delayed },
  )
})

test('at a width where a layer sets its own transition, a state-shown block and a dialog still fade out, displayed all the while', async () => {
  const own = { what: 'all' as const, ms: MS, ease: 'out' as const }
  const nodes: Node[] = [
    {
      ...node('openw', 'button'),
      props: { label: 'Open w', opens: 'dlgw', command: 'show-modal' },
    },
    {
      ...node('dlgw', 'box', [
        text('dlgwh', 'Title', {
          props: { level: 'h2', runs: [{ text: 'Title' }] },
        }),
        {
          ...node('closew', 'button'),
          props: { label: 'Close w', opens: 'dlgw', command: 'close' },
        },
      ]),
      props: { layer: 'dialog' },
      style: {
        base: { opacity: 0, scale: 0.95, transition: transition(true) },
        phone: { transition: { ...own, what: 'opacity' } },
        open: { opacity: 1, scale: 1 },
      },
    },
    {
      ...node('wrapw', 'column', [
        {
          ...node('tgw', 'button'),
          props: { label: 'Toggle w' },
          on: [{ on: 'click', do: { toggle: 'e' } }],
        },
        {
          ...node('shw', 'column', [text('sw', 'Shown by a state')]),
          style: {
            base: {
              hidden: true,
              opacity: 0,
              transition: { ...transition(true), what: 'opacity' },
            },
            phone: { transition: { ...own, what: 'opacity' } },
            when: [
              { state: 'e', is: 'on', decl: { hidden: false, opacity: 1 } },
            ],
          },
        },
      ]),
      state: [{ name: 'e', values: 'on-off', initial: 'off' }],
    },
  ]
  await open(
    async p => {
      const b = {
        el: `document.querySelector('[data-s-e] > div')`,
        on: `[...document.querySelectorAll('button')].find(b => b.textContent === 'Toggle w')`,
        off: `[...document.querySelectorAll('button')].find(b => b.textContent === 'Toggle w')`,
        isOn: `document.querySelector('[data-s-e]').getAttribute('data-s-e') === 'on'`,
        isOff: `document.querySelector('[data-s-e]').getAttribute('data-s-e') === 'off'`,
      }
      assert.equal(
        await p.evaluate<boolean>(`matchMedia('(max-width:600px)').matches`),
        true,
      )
      const { opening, closing } = await cycle(p, b)
      assert.ok(opening.some(x => shown(x) && between(x.o, 0, 1)))
      assert.ok(
        closing.some(x => shown(x) && between(x.o, 0, 1)),
        JSON.stringify(closing.map(x => [x.o, x.d])),
      )
      assert.equal(closing.at(-1)!.d, 'none')
      // and the dialog, whose own transition at this width reads its held names from `--s-hold`, fades out displayed all the while
      const dlg = await cycle(p, parts('w').dialog)
      assert.ok(
        dlg.opening.some(x => shown(x) && between(x.o, 0, 1)),
        JSON.stringify(dlg.opening.map(x => [x.o, x.d])),
      )
      assert.ok(
        dlg.closing.some(x => shown(x) && between(x.o, 0, 1)),
        JSON.stringify(dlg.closing.map(x => [x.o, x.d])),
      )
      assert.equal(dlg.closing.at(-1)!.d, 'none')
      assert.ok(
        dlg.closing.every(
          x => x.d !== 'none' || x.o <= 0.01 || x.open === false,
        ),
      )
    },
    { nodes, width: 500 },
  )
})

test('in the dark scheme a dialog opens from the dark layer, not from the light base: no frame shows the light fill', async () => {
  const nodes: Node[] = [
    {
      ...node('opend', 'button'),
      props: { label: 'Open d', opens: 'dlgd', command: 'show-modal' },
    },
    {
      ...node('dlgd', 'box', [
        text('dlgdh', 'Title', {
          props: { level: 'h2', runs: [{ text: 'Title' }] },
        }),
      ]),
      props: { layer: 'dialog' },
      style: {
        base: { opacity: 0, bg: '#ffffff', transition: transition(true) },
        open: { opacity: 1, bg: '#f4f4f4' },
        dark: { bg: '#111111' },
      },
    },
  ]
  await open(
    async p => {
      const el = `document.querySelector('dialog')`
      await p.evaluate(
        `window.__stop = (${REC})(() => ({ bg: getComputedStyle(${el}).backgroundColor, o: parseFloat(getComputedStyle(${el}).opacity), d: getComputedStyle(${el}).display }))`,
      )
      await press(p, `document.querySelector('button')`)
      assert.ok(await until(p, `${el}.open`))
      await idle(p, el, MS + 200)
      const seen = await stopped<{ bg: string; o: number; d: string }>(p)
      assert.ok(
        seen.some(x => x.d !== 'none' && between(x.o, 0, 1)),
        'it fades',
      )
      for (const x of seen.filter(x => x.d !== 'none'))
        assert.equal(x.bg, 'rgb(17, 17, 17)', `opacity ${x.o}`)
    },
    { nodes, dark: true },
  )
})

/** A block a state or a site value shows, with a light base fill and a dark one: no frame of its opening shows the light fill in dark. */
const darkShown = (
  id: string,
  label: string,
  when: { state: string; is: string },
): Node => ({
  ...node(id, 'column', [text(`${id}t`, label)]),
  style: {
    base: {
      hidden: true,
      opacity: 0,
      bg: '#ffffff',
      transition: transition(true),
    },
    dark: { bg: '#111111' },
    when: [{ ...when, decl: { hidden: false, opacity: 1, bg: '#f4f4f4' } }],
  },
})
const blockOf = (label: string) =>
  `[...document.querySelectorAll('p')].find(x => x.textContent === '${label}').parentElement`
const FILL = (el: string) =>
  `() => ({ bg: getComputedStyle(${el}).backgroundColor, o: parseFloat(getComputedStyle(${el}).opacity), d: getComputedStyle(${el}).display })`
const red = (bg: string) => Number(/rgb\((\d+)/.exec(bg)![1])

test('in the dark scheme a block a site value shows starts from the dark fill: no frame shows the light one', async () => {
  const doc: Partial<SiteDocument> = {
    values: [{ name: 'plan', type: 'text', initial: 'free', keep: 'view' }],
  }
  await open(
    async p => {
      const el = blockOf('Shown by value')
      await p.evaluate(`window.__stop = (${REC})(${FILL(el)})`)
      await p.evaluate(
        `document.documentElement.setAttribute('data-v-plan', 'pro')`,
      )
      await until(p, `getComputedStyle(${el}).display !== 'none'`)
      await idle(p, el, MS + 200)
      const seen = await stopped<{ bg: string; o: number; d: string }>(p)
      const on = seen.filter(x => x.d !== 'none')
      assert.ok(
        on.some(x => between(x.o, 0, 1)),
        'it fades',
      )
      // the fill goes from the dark one to the open look's, and never past it to the light base
      assert.ok(
        on.every(x => red(x.bg) <= 244),
        JSON.stringify(on.map(x => [x.o, x.bg])),
      )
      assert.ok(red(on[0]!.bg) < 100, on[0]!.bg)
    },
    {
      nodes: [
        darkShown('sv', 'Shown by value', { state: 'site.plan', is: 'pro' }),
      ],
      doc,
      dark: true,
    },
  )
})

test('in the dark scheme a header block a header-root state shows starts from the dark fill, the phone-menu pattern', async () => {
  const header: Node = {
    ...node('hdr', 'row', [
      {
        ...node('menutg', 'button'),
        props: { label: 'Menu' },
        on: [{ on: 'click', do: { toggle: 'menu' } }],
      },
      darkShown('hsh', 'Shown by header', { state: 'menu', is: 'on' }),
    ]),
    state: [{ name: 'menu', values: 'on-off', initial: 'off' }],
  }
  await open(
    async p => {
      // the state sits on the site wrapper itself, which also carries the scheme
      assert.equal(
        await p.evaluate(
          `document.querySelector('.s-site').getAttribute('data-s-menu')`,
        ),
        'off',
      )
      const el = blockOf('Shown by header')
      await p.evaluate(`window.__stop = (${REC})(${FILL(el)})`)
      await press(
        p,
        `[...document.querySelectorAll('button')].find(b => b.textContent === 'Menu')`,
      )
      await until(p, `getComputedStyle(${el}).display !== 'none'`)
      await idle(p, el, MS + 200)
      const seen = await stopped<{ bg: string; o: number; d: string }>(p)
      const on = seen.filter(x => x.d !== 'none')
      assert.ok(
        on.some(x => between(x.o, 0, 1)),
        'it fades',
      )
      assert.ok(
        on.every(x => red(x.bg) <= 244),
        JSON.stringify(on.map(x => [x.o, x.bg])),
      )
      assert.ok(red(on[0]!.bg) < 100, on[0]!.bg)
    },
    { nodes: [], doc: { header }, dark: true },
  )
})

test('a block hidden in base and shown by a state that starts on fades in as the page loads, out when the state goes off and in again when it comes back', async () => {
  const nodes: Node[] = [
    {
      ...node('wrapf', 'column', [
        {
          ...node('tgf', 'button'),
          props: { label: 'Toggle f' },
          on: [{ on: 'click', do: { toggle: 'e' } }],
        },
        {
          ...node('shf', 'column', [text('sf', 'Shown by a state')]),
          style: {
            base: {
              hidden: true,
              opacity: 0,
              transition: { ...transition(true), what: 'opacity' },
            },
            when: [
              { state: 'e', is: 'on', decl: { hidden: false, opacity: 1 } },
            ],
          },
        },
      ]),
      state: [{ name: 'e', values: 'on-off', initial: 'on' }],
    },
  ]
  const el = `document.querySelector('[data-s-e] > div')`
  const tg = `[...document.querySelectorAll('button')].find(b => b.textContent === 'Toggle f')`
  const mode = (v: string) =>
    `document.querySelector('[data-s-e]').getAttribute('data-s-e') === '${v}'`
  await open(
    async p => {
      // loaded on: it has faded in by now, or is on its way
      await idle(p, el, MS + 200)
      assert.equal(await p.evaluate(`getComputedStyle(${el}).opacity`), '1')
      await record(p, el)
      await press(p, tg)
      assert.ok(await until(p, mode('off')))
      await idle(p, el, MS + 200)
      const out = await stopped(p)
      assert.ok(
        out.some(x => shown(x) && between(x.o, 0, 1)),
        JSON.stringify(out.map(x => [x.o, x.d])),
      )
      assert.equal(out.at(-1)!.d, 'none')
      await record(p, el)
      await press(p, tg)
      assert.ok(await until(p, mode('on')))
      await idle(p, el, MS + 200)
      const back = await stopped(p)
      assert.ok(
        back.some(x => shown(x) && between(x.o, 0, 1)),
        JSON.stringify(back.map(x => [x.o, x.d])),
      )
      assert.equal(back.at(-1)!.o, 1)
    },
    { nodes },
  )
})

test("a field a state shows plays its size keys on the control, with or without centreMaxWidth: the padding starts from the base value as the label's opacity does", async () => {
  const field = (id: string, show: object, base: object): Node => ({
    ...node(id, 'field'),
    props: { name: 'name', label: id, post: id },
    required: false,
    style: {
      base: {
        hidden: true,
        padding: [0, 0, 0, 0],
        transition: transition(true),
        ...base,
      },
      when: [{ state: 'e', is: 'on', decl: { hidden: false, ...show } }],
    },
  })
  const nodes: Node[] = [
    {
      ...node('wrap', 'form', [
        {
          ...node('tg', 'button'),
          props: { label: 'Toggle' },
          on: [{ on: 'click', do: { toggle: 'e' } }],
        },
        // a size-only opening, and one with a label key too
        field('sz', { padding: [20, 20, 20, 20] }, {}),
        field(
          'both',
          { padding: [20, 20, 20, 20], opacity: 1 },
          { opacity: 0 },
        ),
      ]),
      state: [{ name: 'e', values: 'on-off', initial: 'off' }],
    },
  ]
  for (const centre of [false, true])
    await open(
      async p => {
        const ctl = (n: string) => `document.querySelector('[name=${n}]')`
        const lbl = (n: string) => `${ctl(n)}.closest('label')`
        await p.evaluate(
          `window.__stop = (${REC})(() => ({ sz: parseFloat(getComputedStyle(${ctl('sz')}).paddingTop), both: parseFloat(getComputedStyle(${ctl('both')}).paddingTop), o: parseFloat(getComputedStyle(${lbl('both')}).opacity), d: getComputedStyle(${lbl('sz')}).display }))`,
        )
        await press(
          p,
          `[...document.querySelectorAll('button')].find(b => b.textContent === 'Toggle')`,
        )
        assert.ok(
          await until(
            p,
            `document.querySelector('[data-s-e]').getAttribute('data-s-e') === 'on'`,
          ),
        )
        await idle(p, `document.querySelector('[data-s-e]')`, MS + 200)
        const seen = await stopped<{
          sz: number
          both: number
          o: number
          d: string
        }>(p)
        const shownAt = seen.filter(x => x.d !== 'none')
        const dump = JSON.stringify(shownAt.map(x => [x.sz, x.both, x.o]))
        // a frame in the middle of each: nothing jumps to the open value
        assert.ok(
          shownAt.some(x => between(x.sz, 0, 20)),
          dump,
        )
        assert.ok(
          shownAt.some(x => between(x.both, 0, 20)),
          dump,
        )
        assert.ok(
          shownAt.some(x => between(x.o, 0, 1)),
          dump,
        )
        assert.equal(shownAt.at(-1)!.sz, 20)
        assert.equal(shownAt.at(-1)!.both, 20)
      },
      { nodes, doc: { centreMaxWidth: centre } },
    )
})
