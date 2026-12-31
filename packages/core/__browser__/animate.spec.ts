// `animate`: a spin, a pulse and a shimmer play for as long as the page is open, stop under reduced motion, and the block is drawn plain then.
import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import { compilePage, type Node, type SiteDocument } from '../src/index.ts'
import { contrast } from '../src/style/colors.ts'
import { LOOK, node, sampleRegistry, siteWith, text } from '../__tests__/kit.ts'
import { SKELETON, SPINNER, TITLE } from '../__tests__/animateKit.ts'
import {
  openBrowser,
  type Browser,
  type Page,
} from '../../tools/src/measure/browser.ts'
import { decodePng } from '../../tools/src/measure/png.ts'

let browser: Browser
before(async () => {
  const b = await openBrowser()
  assert.ok(b.ok, JSON.stringify(b))
  browser = b.browser
})
after(() => browser?.close())

const url = 'https://site.culm.invalid/'

async function open(
  nodes: Node[],
  run: (p: Page) => Promise<void>,
  o: { reduced?: boolean; site?: Partial<SiteDocument> } = {},
) {
  const r = compilePage(siteWith(nodes, o.site), 'home', {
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
    await p.setViewport(600, 400)
    await p.setReducedMotion(o.reduced === true)
    assert.ok((await p.goto(url, 15000)).ok)
    await run(p)
    assert.deepEqual(p.errors, [])
  } finally {
    await p.close()
  }
}

const px = (n: number) => ({ n, unit: 'px' as const })
const SIZE = { width: px(40), height: px(40), bg: '#cc3300' as const }
const box = (id: string, style: object): Node => ({
  ...node(id, 'box'),
  style: { base: { ...SIZE, ...style } },
})
const title = (id: string, style: object, words = 'Uploading report.pdf') =>
  text(id, words, { style: { base: { ...style } } })
/** The block at `i` in the page's column (the blocks carry no ids in the page). */
const EL = (i: number) => `document.querySelector('main > div').children[${i}]`

/** Reads `read()` on every frame of the page until `done(samples)` holds (or 20 s have passed): the clock is the page's, there is no fixed wait. */
const watch = <T>(p: Page, read: string, done: string) =>
  p.evaluate<T[]>(`new Promise(res => {
    const out = [], read = ${read}, done = ${done}, t0 = performance.now()
    const f = () => {
      out.push(read())
      if (done(out) || performance.now() - t0 > 20000) res(out)
      else requestAnimationFrame(f)
    }
    f()
  })`)
const distinct = (xs: unknown[]) => new Set(xs.map(String)).size

/** The names of the CSS animations running on an element. */
const NAMES = (i: number) =>
  `${EL(i)}.getAnimations().filter(a => a instanceof CSSAnimation).map(a => a.animationName)`

const angle = (rotate: string) => (rotate === 'none' ? 0 : parseFloat(rotate))

test('a spin turns the block, and the block keeps the rotate it was given', async () => {
  await open([box('a', { animate: 'spin', rotate: 45 })], async p => {
    assert.deepEqual(await p.evaluate(NAMES(0)), ['s-lp-spin'])
    const seen = await watch<{ r: string; t: string }>(
      p,
      `() => { const s = getComputedStyle(${EL(0)}); return { r: s.rotate, t: s.transform } }`,
      `o => new Set(o.map(x => x.r)).size >= 6`,
    )
    // the individual rotate property moves, over a full turn's range, in the direction of a clock
    const turned = seen.map(x => angle(x.r))
    assert.ok(distinct(turned) >= 6, JSON.stringify(turned))
    assert.ok(
      turned.every(a => a >= 0 && a <= 360),
      JSON.stringify(turned),
    )
    // the decl rotate is the transform property: it is 45 degrees in every frame
    assert.equal(distinct(seen.map(x => x.t)), 1)
    const [a, b] = /^matrix\((.+)\)$/
      .exec(seen[0]!.t)![1]!
      .split(',')
      .map(Number)
    assert.equal(Math.round(Math.atan2(b!, a!) * (180 / Math.PI)), 45)
    // a full turn takes one second
    const t = await p.evaluate<number>(
      `${EL(0)}.getAnimations()[0].effect.getTiming().duration`,
    )
    assert.equal(t, 1000)
  })
})

test('a pulse takes the opacity below 1 and brings it back', async () => {
  await open([box('a', { animate: 'pulse' })], async p => {
    assert.deepEqual(await p.evaluate(NAMES(0)), ['s-lp-pulse'])
    // down to the half and up again, in real time: the sample ends when it is back near 1 after a dip
    const seen = await watch<number>(
      p,
      `() => parseFloat(getComputedStyle(${EL(0)}).opacity)`,
      `o => { const lo = o.findIndex(v => v < 0.6); return lo >= 0 && o.slice(lo).some(v => v > 0.98) }`,
    )
    const lo = seen.findIndex(v => v < 0.6)
    assert.ok(lo >= 0, `never below .6: ${seen.slice(0, 20)}`)
    assert.ok(Math.min(...seen) >= 0.49)
    assert.ok(seen.slice(lo).some(v => v > 0.98))
    assert.equal(
      await p.evaluate(
        `${EL(0)}.getAnimations()[0].effect.getTiming().duration`,
      ),
      2000,
    )
  })
})

/** The title's pixels: the darkest and the number that are not the page's white. */
async function inked(p: Page, i: number) {
  const r = await p.evaluate<{ x: number; y: number; w: number; h: number }>(
    `(() => { const b = ${EL(i)}.getBoundingClientRect(); return { x: b.x, y: b.y, w: Math.ceil(b.width), h: Math.ceil(b.height) } })()`,
  )
  const img = decodePng(await p.screenshot(r))
  let darkest = 255
  let marked = 0
  for (let i = 0; i < img.rgba.length; i += 4) {
    const v = Math.min(img.rgba[i]!, img.rgba[i + 1]!, img.rgba[i + 2]!)
    darkest = Math.min(darkest, v)
    if (v < 235) marked++
  }
  return { darkest, marked, rgba: img.rgba }
}

const SHIMMER = title('t', { animate: 'shimmer', color: '#111111' })
const PLAIN = title('t', { color: '#111111' })

test('a shimmer moves a highlight across the letters, which stay in the page as text and are drawn at every step', async () => {
  await open([SHIMMER], async p => {
    assert.deepEqual(await p.evaluate(NAMES(0)), ['s-lp-shimmer'])
    const clips = await p.evaluate<boolean>(
      `CSS.supports('(-webkit-background-clip:text)') && CSS.supports('color:color-mix(in oklab,red,red)')`,
    )
    assert.ok(clips, 'the browser of this test clips and mixes')
    const seen = await watch<{ pos: string; fill: string; color: string }>(
      p,
      `() => { const s = getComputedStyle(${EL(0)}); return { pos: s.backgroundPosition, fill: s.webkitTextFillColor, color: s.color } }`,
      `o => new Set(o.map(x => x.pos)).size >= 6`,
    )
    assert.ok(distinct(seen.map(x => x.pos)) >= 6)
    // the letters' fill is the gradient: transparent, over the block's own colour, which is not changed
    assert.ok(
      seen.every(x => x.fill === 'rgba(0, 0, 0, 0)'),
      seen[0]!.fill,
    )
    assert.ok(seen.every(x => x.color === 'rgb(17, 17, 17)'))
    // the text is still there for a reader of the page
    assert.equal(
      await p.evaluate(`${EL(0)}.textContent`),
      'Uploading report.pdf',
    )
    // frozen at the start (the highlight is out of the block) the letters are the plain ones; frozen half way, they are still drawn
    await p.evaluate(
      `document.getAnimations().forEach(a => { a.pause(); a.currentTime = 0 })`,
    )
    const start = await inked(p, 0)
    await p.evaluate(
      `document.getAnimations().forEach(a => { a.currentTime = 1000 })`,
    )
    const mid = await inked(p, 0)
    assert.ok(start.darkest < 60, `start ${start.darkest}`)
    assert.ok(start.marked > 100, `start ${start.marked}`)
    assert.ok(mid.marked > 100, `mid ${mid.marked}`)
    assert.ok(mid.darkest < 235, `mid ${mid.darkest}`)
  })
})

const hex = (r: number, g: number, b: number) =>
  '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('')
/** The brightest pixel of the middle third of a block, the pixel at its corner (the fill behind the letters), and their WCAG contrast. */
async function glint(p: Page, sel: string) {
  const r = await p.evaluate<{ x: number; y: number; w: number; h: number }>(
    `(() => { const b = ${sel}.getBoundingClientRect(); return { x: b.x, y: b.y, w: Math.ceil(b.width), h: Math.ceil(b.height) } })()`,
  )
  const img = decodePng(await p.screenshot(r))
  const at = (i: number) =>
    hex(img.rgba[i]!, img.rgba[i + 1]!, img.rgba[i + 2]!)
  const ground = at(0)
  let far = 0
  let top = ground
  for (let y = 0; y < img.height; y++)
    for (
      let x = Math.floor(img.width / 3);
      x < Math.ceil((2 * img.width) / 3);
      x++
    ) {
      const c = at((y * img.width + x) * 4)
      const d = contrast(c, ground)
      if (d > far) {
        far = d
        top = c
      }
    }
  return { top, ground, contrast: far }
}
const SIZED = { color: 'ink', width: px(160), animate: 'shimmer' }
const image = (sel: string) => `getComputedStyle(${sel}).backgroundImage`
const freeze = (p: Page, ms: number) =>
  p.evaluate(
    `document.getAnimations().forEach(a => { a.pause(); a.currentTime = ${ms} })`,
  )
/** The letters at rest and half-way (the band's centre), as a ratio against the fill. */
async function lift(p: Page, sel: string) {
  await freeze(p, 0)
  const rest = await glint(p, sel)
  await freeze(p, 1000)
  return { rest, mid: await glint(p, sel) }
}
const SCHEME_BUTTON: Node = {
  ...node('sc', 'button'),
  props: { label: 'Dark' },
  on: [{ on: 'click', do: { scheme: 'dark' } }],
}
const on = (dark: 'light' | 'dark' | 'auto') => ({ look: { ...LOOK, dark } })

test('in dark a shimmer has its own highlight: the band lifts the letters at its centre, and the light band is unchanged', async t => {
  const blocks = [
    title('t', SIZED),
    {
      ...box('g', { ...SIZE, width: px(200), bg: '#808080' }),
      children: [title('u', SIZED)],
    },
  ]
  const GREY = `${EL(1)}.firstElementChild`
  let light = ''
  await open(blocks, async p => {
    await p.setScheme('light')
    light = await p.evaluate<string>(image(EL(0)))
    assert.ok(!light.includes('oklch'), light)
  })
  await open(blocks, async p => {
    await p.setScheme('dark')
    assert.ok(
      await p.evaluate<boolean>(`CSS.supports('color:oklch(from red l c h)')`),
    )
    assert.notEqual(await p.evaluate<string>(image(EL(0))), light)
    const card = await lift(p, EL(0))
    const grey = await lift(p, GREY)
    // the old band dimmed the letters at its centre (contrast fell from 15:1 to about 4.4:1); this one lifts them
    assert.ok(
      card.mid.contrast > card.rest.contrast * 1.05,
      JSON.stringify(card),
    )
    assert.ok(
      grey.mid.contrast > grey.rest.contrast * 1.05,
      JSON.stringify(grey),
    )
    t.diagnostic(
      `dark card: letters at rest ${card.rest.contrast.toFixed(2)}:1, at the centre of the band ${card.mid.contrast.toFixed(2)}:1; mid-grey fill: at rest ${grey.rest.contrast.toFixed(2)}:1, at the centre ${grey.mid.contrast.toFixed(2)}:1`,
    )
  })
})

test('a light-look site with a scheme button gets the dark band after the click and after a reload, and a fixed dark site has it without a button', async () => {
  const blocks = [title('t', SIZED), SCHEME_BUTTON]
  await open(
    blocks,
    async p => {
      await p.setScheme('light')
      await p.evaluate(`localStorage.clear()`)
      await p.goto(url, 15000)
      const before = await p.evaluate<string>(image(EL(0)))
      assert.ok(!before.includes('oklch'), before)
      const lit = await lift(p, EL(0))
      try {
        await p.evaluate(
          `document.querySelector('[data-s-on*=":scheme:dark"]').click()`,
        )
        const clicked = await lift(p, EL(0))
        assert.notEqual(await p.evaluate<string>(image(EL(0))), before)
        assert.ok(
          clicked.mid.contrast > clicked.rest.contrast * 1.05,
          JSON.stringify(clicked),
        )
        // the light band dims the letters of a light page, which the dark one does not: the two pages differ at the centre
        assert.notEqual(clicked.mid.top, lit.mid.top)
        await p.goto(url, 15000)
        const reloaded = await lift(p, EL(0))
        assert.ok(
          reloaded.mid.contrast > reloaded.rest.contrast * 1.05,
          JSON.stringify(reloaded),
        )
      } finally {
        await p.evaluate(`localStorage.clear()`)
      }
    },
    { site: on('light') },
  )
  await open(
    [title('t', SIZED)],
    async p => {
      await p.setScheme('light')
      const band = await lift(p, EL(0))
      assert.ok(
        band.mid.contrast > band.rest.contrast * 1.05,
        JSON.stringify(band),
      )
    },
    { site: on('dark') },
  )
})

test('under reduced motion a spin, a pulse and a shimmer do not play, and the blocks are drawn as they are without animate', async () => {
  const blocks = [
    box('a', { animate: 'spin' }),
    box('b', { animate: 'pulse' }),
    SHIMMER,
  ]
  await open(
    blocks,
    async p => {
      for (const i of [0, 1, 2])
        assert.deepEqual(await p.evaluate(NAMES(i)), [], `block ${i}`)
      const s = await p.evaluate<string[]>(
        `[0, 1].map(i => { const s = getComputedStyle(${EL(0).replace('children[0]', 'children[i]')}); return s.rotate + '|' + s.opacity })`,
      )
      assert.deepEqual(s, ['none|1', 'none|1'])
      const t = await p.evaluate<string[]>(
        `(() => { const s = getComputedStyle(${EL(2)}); return [s.backgroundImage, s.webkitTextFillColor, s.color] })()`,
      )
      assert.deepEqual(t, ['none', 'rgb(17, 17, 17)', 'rgb(17, 17, 17)'])
      const still = await inked(p, 2)
      assert.ok(still.darkest < 60 && still.marked > 100)
    },
    { reduced: true },
  )
  let plain: Awaited<ReturnType<typeof inked>> | undefined
  await open([PLAIN], async p => void (plain = await inked(p, 0)), {
    reduced: true,
  })
  let shimmer: Awaited<ReturnType<typeof inked>> | undefined
  await open([SHIMMER], async p => void (shimmer = await inked(p, 0)), {
    reduced: true,
  })
  assert.deepEqual(shimmer!.rgba, plain!.rgba)
})

test('a field with a pulse pulses once: its control never computes an opacity below the field around it', async () => {
  const fields: Record<string, string>[] = [
    { name: 'email', label: 'Who' },
    { name: 'email', label: 'OK', input: 'checkbox' },
  ]
  for (const field of fields) {
    const f: Node = {
      ...node('f', 'field'),
      props: field,
      style: { base: { animate: 'pulse' } },
    }
    await open([node('fm', 'form', [f])], async p => {
      const label = `document.querySelector('form label:not(.s-trap)')`
      assert.deepEqual(
        await p.evaluate(`${label}.getAnimations().map(a => a.animationName)`),
        ['s-lp-pulse'],
      )
      const control = `${label}.querySelector('input:not([tabindex])')`
      assert.deepEqual(
        await p.evaluate(
          `${control}.getAnimations().map(a => a.animationName)`,
        ),
        [],
      )
      const seen = await watch<[number, number]>(
        p,
        `() => [parseFloat(getComputedStyle(${label}).opacity), parseFloat(getComputedStyle(${control}).opacity)]`,
        `o => o.some(x => x[0] < 0.7)`,
      )
      assert.ok(
        seen.some(x => x[0] < 0.7),
        'the field pulses',
      )
      assert.ok(
        seen.every(([l, c]) => c >= l && c === 1),
        JSON.stringify(seen.filter(([l, c]) => c < l)),
      )
    })
  }
})

test('a block with a transition and an animate runs both: the colour changes over its transition while the block spins', async () => {
  const b = box('a', {
    animate: 'spin',
    transition: { what: 'colour', ms: 600, ease: 'sine' },
  })
  b.style = {
    base: { ...(b.style!.base as object) },
    hover: { bg: '#0033cc' },
  } as never
  await open([b], async p => {
    assert.deepEqual(await p.evaluate(NAMES(0)), ['s-lp-spin'])
    const box = await p.evaluate<{ x: number; y: number }>(
      `(() => { const r = ${EL(0)}.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()`,
    )
    await p.pointer(box.x, box.y)
    const seen = await watch<{ bg: string; r: string }>(
      p,
      `() => { const s = getComputedStyle(${EL(0)}); return { bg: s.backgroundColor, r: s.rotate } }`,
      `o => o.at(-1).bg === 'rgb(0, 51, 204)'`,
    )
    // the colour passes through values that are neither end while the rotate keeps changing
    const between = seen.filter(
      x => x.bg !== 'rgb(0, 51, 204)' && x.bg !== 'rgb(204, 51, 0)',
    )
    assert.ok(between.length > 2, JSON.stringify(seen.map(x => x.bg)))
    assert.ok(distinct(seen.map(x => x.r)) > 2)
    assert.deepEqual(await p.evaluate(NAMES(0)), ['s-lp-spin'])
  })
})

test('a block a state shows with opening keeps its loop running as it fades in: the animation is not restarted', async () => {
  const shown: Node = {
    ...node('s', 'box'),
    style: {
      base: {
        ...SIZE,
        hidden: true,
        opacity: 0,
        animate: 'spin',
        transition: {
          what: 'opacity',
          ms: 1200,
          ease: 'smooth',
          opening: true,
        },
      },
      when: [{ state: 'e', is: 'on', decl: { hidden: false, opacity: 1 } }],
    },
  }
  const wrap: Node = {
    ...node('wrap', 'column', [
      {
        ...node('tg', 'button'),
        props: { label: 'Show' },
        on: [{ on: 'click', do: { toggle: 'e' } }],
      },
      shown,
    ]),
    state: [{ name: 'e', values: 'on-off', initial: 'off' }],
  }
  await open([wrap], async p => {
    await p.evaluate(`document.querySelector('button').focus()`)
    await p.key('Enter', true)
    await p.key('Enter', false)
    const seen = await watch<{
      o: number
      r: string
      t: number | null
      n: number
    }>(
      p,
      `() => { const e = ${EL(0)}.children[1], s = getComputedStyle(e), a = e.getAnimations().find(a => a.animationName === 's-lp-spin'); return { o: parseFloat(s.opacity), r: s.rotate, t: a ? a.currentTime : null, n: e.getAnimations().filter(a => a.animationName === 's-lp-spin').length } }`,
      `o => o.at(-1).o === 1`,
    )
    // it faded in (a value between 0 and 1) with the loop already running, one animation, its clock never going back
    assert.ok(
      seen.some(x => x.o > 0 && x.o < 1),
      JSON.stringify(seen.map(x => x.o)),
    )
    const clock = seen.filter(x => x.t !== null).map(x => x.t as number)
    assert.ok(clock.length > 3)
    for (let i = 1; i < clock.length; i++)
      assert.ok(clock[i]! >= clock[i - 1]!, `clock went back at ${i}`)
    assert.ok(seen.every(x => x.n <= 1))
    assert.ok(distinct(seen.map(x => x.r)) > 2)
  })
})

test('the kit snippets play: a shape spinner turns about its own centre, a skeleton pulses and a clamped title shimmers and stays drawn', async () => {
  await open([SPINNER, SKELETON, TITLE], async p => {
    assert.deepEqual(await p.evaluate(NAMES(0)), ['s-lp-spin'])
    assert.deepEqual(await p.evaluate(NAMES(1)), ['s-lp-pulse'])
    assert.deepEqual(await p.evaluate(NAMES(2)), ['s-lp-shimmer'])
    const spin = await watch<{ r: string; cx: number; cy: number }>(
      p,
      `() => { const e = ${EL(0)}, r = e.getBoundingClientRect(); return { r: getComputedStyle(e).rotate, cx: Math.round((r.x + r.width / 2) * 10) / 10, cy: Math.round((r.y + r.height / 2) * 10) / 10 } }`,
      `o => new Set(o.map(x => x.r)).size >= 6`,
    )
    // the ring turns, and its centre does not move
    assert.ok(distinct(spin.map(x => x.r)) >= 6)
    assert.equal(distinct(spin.map(x => `${x.cx},${x.cy}`)), 1)
    const shimmer = await watch<string>(
      p,
      `() => getComputedStyle(${EL(2)}).backgroundPosition`,
      `o => new Set(o).size >= 6`,
    )
    assert.ok(distinct(shimmer) >= 6)
    await p.evaluate(
      `document.getAnimations().forEach(a => { a.pause(); a.currentTime = 0 })`,
    )
    const title = await inked(p, 2)
    assert.ok(
      title.darkest < 60 && title.marked > 100,
      JSON.stringify(title.darkest),
    )
  })
})

test('the kit spinner as an icon: loader-circle with animate spin turns about its own centre', async () => {
  const icon: Node = {
    id: 'is',
    kind: 'icon',
    name: 'Spinner',
    slot: {},
    props: { name: 'loader-circle', label: 'Loading' },
    style: { base: { size: 16, animate: 'spin' } },
  }
  await open([icon], async p => {
    assert.deepEqual(await p.evaluate(NAMES(0)), ['s-lp-spin'])
    const spin = await watch<{ r: string; cx: number; cy: number; w: number }>(
      p,
      `() => { const e = ${EL(0)}, r = e.getBoundingClientRect(); return { r: getComputedStyle(e).rotate, w: r.width, cx: Math.round((r.x + r.width / 2) * 10) / 10, cy: Math.round((r.y + r.height / 2) * 10) / 10 } }`,
      `o => new Set(o.map(x => x.r)).size >= 6`,
    )
    assert.ok(distinct(spin.map(x => x.r)) >= 6)
    // it turns about its own centre: the middle of its box stays where it is
    assert.equal(distinct(spin.map(x => `${x.cx},${x.cy}`)), 1)
    assert.equal(
      await p.evaluate(`getComputedStyle(${EL(0)}).transformOrigin`),
      await p.evaluate(
        `(() => { const s = getComputedStyle(${EL(0)}); return parseFloat(s.width) / 2 + 'px ' + parseFloat(s.height) / 2 + 'px' })()`,
      ),
    )
    // the glyph is drawn: the ring has ink in it
    assert.equal(
      await p.evaluate(`${EL(0)}.querySelector('path').getAttribute('d')`),
      'M21 12a9 9 0 1 1-6.219-8.56',
    )
  })
})

/** The turn of a computed `transform`, in degrees (`none` is 0). */
const matrixAngle = (t: string) => {
  if (t === 'none') return 0
  const [a, b] = /^matrix\((.+)\)$/.exec(t)![1]!.split(',').map(Number)
  return Math.round(Math.atan2(b!, a!) * (180 / Math.PI))
}

test('a loop beside what else drives its block is refused by the compiler, so none of the three measured clashes reaches a page', () => {
  const refusal = (n: Node) => {
    const r = compilePage(siteWith([n]), 'home', {
      registry: sampleRegistry(),
      mode: 'live',
    })
    assert.ok(!r.ok)
    return r.problems.map(p => p.path)
  }
  // a CSS motion on the same block
  assert.deepEqual(
    refusal({
      ...box('a', { animate: 'spin' }),
      motion: {
        trigger: 'load',
        steps: [
          {
            target: 'self',
            from: { opacity: 0 },
            to: { opacity: 1 },
            durationMs: 400,
            ease: 'ease-out',
          },
        ],
      },
    }),
    ['motion.steps.0'],
  )
  // a follow that turns beside a spin
  const kid = box('k', { animate: 'spin', follow: { rotate: 30 } })
  assert.deepEqual(
    refusal({ ...node('w', 'box', [kid]), props: { track: true } }),
    ['style.base.animate'],
  )
  // a pulse on a block that fades in
  assert.deepEqual(
    refusal({
      ...node('s', 'box'),
      style: {
        base: {
          ...SIZE,
          hidden: true,
          opacity: 0,
          animate: 'pulse',
          transition: {
            what: 'opacity',
            ms: 1200,
            ease: 'smooth',
            opening: true,
          },
        },
        when: [{ state: 'e', is: 'on', decl: { hidden: false, opacity: 1 } }],
      },
      state: [{ name: 'e', values: 'on-off', initial: 'off' }],
    }),
    ['style.base.animate'],
  )
})

test('what stays accepted beside a loop composes with it: a spin turns while a hover rotate decl transitions the transform, and a pulse dips from its own opacity and comes back to it', async () => {
  const hovered: Node = box('a', {
    animate: 'spin',
    transition: { what: 'transform', ms: 800, ease: 'linear' },
  })
  hovered.style = { ...hovered.style, hover: { rotate: 90 } }
  await open([hovered], async p => {
    const r = await p.evaluate<{ x: number; y: number }>(
      `(() => { const r = ${EL(0)}.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()`,
    )
    await p.pointer(r.x, r.y)
    const seen = await watch<{ t: string; r: string }>(
      p,
      `() => { const s = getComputedStyle(${EL(0)}); return { t: s.transform, r: s.rotate } }`,
      `o => o.length >= 20 && o.at(-1).t !== 'none' && o.at(-3).t === o.at(-1).t`,
    )
    const turned = seen.map(x => matrixAngle(x.t))
    // the decl rotate goes from 0 to 90 over the transition, through values between
    assert.equal(turned.at(-1), 90, JSON.stringify(turned))
    assert.ok(
      turned.some(a => a > 5 && a < 85),
      JSON.stringify(turned),
    )
    // and the loop's rotate property did not stop for it
    assert.ok(
      distinct(seen.map(x => angle(x.r))) >= 6,
      JSON.stringify(seen.map(x => x.r)),
    )
    assert.deepEqual(await p.evaluate(NAMES(0)), ['s-lp-spin'])
  })
  await open([box('a', { animate: 'pulse', opacity: 0.8 })], async p => {
    const seen = await watch<number>(
      p,
      `() => parseFloat(getComputedStyle(${EL(0)}).opacity)`,
      `o => { const lo = o.findIndex(v => v < 0.55); return lo >= 0 && o.slice(lo).some(v => v > 0.79) }`,
    )
    // it starts at its own opacity, is never above it, goes to the half and comes back to it
    assert.ok(Math.abs(seen[0]! - 0.8) < 0.02, `${seen[0]}`)
    assert.ok(Math.max(...seen) <= 0.801, `${Math.max(...seen)}`)
    assert.ok(Math.min(...seen) >= 0.49 && Math.min(...seen) < 0.55)
  })
})

/** A text whose `unit`s come in (a fade and a rise, staggered), with `style` besides. */
const SPLIT = (unit: string, style: object): Node =>
  text('t', 'Uploading report.pdf', {
    style: { base: { color: '#111111', ...style } },
    motion: {
      trigger: 'load',
      steps: [
        {
          target: unit,
          from: { opacity: 0, yPx: 12 },
          to: { opacity: 1, yPx: 0 },
          durationMs: 200,
          staggerMs: 20,
          ease: 'ease-out',
        },
      ],
    },
  } as never)

/** The marked pixels of the text once its motion has ended, with a loop (if any) held at the start of its cycle. */
async function settled(unit: string, style: object) {
  let marked = 0
  // on a white box, so the page's colour scheme does not matter
  const white = {
    ...node('w', 'box', [SPLIT(unit, style)]),
    style: { base: { bg: '#ffffff' } },
  }
  await open([white as Node], async p => {
    await p.evaluate(`new Promise(r => setTimeout(r, 1500))`)
    await p.evaluate(
      `document.getAnimations().filter(a => a instanceof CSSAnimation && a.animationName.startsWith('s-lp')).forEach(a => { a.pause(); a.currentTime = 0 })`,
    )
    marked = (await inked(p, 0)).marked
  })
  return marked
}

test('a split-unit motion on a shimmering text is refused, a pulse beside it shows the letters as they come in, and a textFill keeps the units that moved', async () => {
  for (const unit of ['letters', 'words', 'lines']) {
    const r = compilePage(
      siteWith([SPLIT(unit, { animate: 'shimmer' })]),
      'home',
      { registry: sampleRegistry(), mode: 'live' },
    )
    assert.ok(!r.ok, unit)
    assert.deepEqual(
      r.problems.map(p => p.path),
      ['motion.steps.0'],
      unit,
    )
  }
  // measured while the refusal was not there: with a shimmer the letters ended with 127 of 782 marked pixels, the words with 538 of 782, and the lines drawn
  // but never faded in; a textFill writes the same clip, and the timeline host paints its moved units one by one
  // fixed colours: a theme colour is pale on the white box in the dark scheme
  const clip = { textFill: { from: '#111111', to: '#2255aa', angle: 90 } }
  for (const unit of ['letters', 'words']) {
    const plain = await settled(unit, {})
    assert.ok(plain > 500, `${unit} ${plain}`)
    assert.equal(await settled(unit, { animate: 'pulse' }), plain, unit)
    assert.equal(await settled(unit, { animate: 'spin' }), plain, unit)
    const kept = await settled(unit, clip)
    assert.ok(kept > plain * 0.9, `${unit} ${kept} of ${plain}`)
  }
})

const PATTERN = { tile: 'dots', color: 'brand', strength: 40, drift: 'x' }
/** The loops that repaint in every frame: a shimmer, a ping and a drift. */
const painted = (): Node[] => [
  title('shimmer', { animate: 'shimmer' }),
  box('ping', { pulse: { kind: 'ping', ms: 1800 } }),
  { ...box('drift', {}), props: { pattern: PATTERN } } as Node,
]
const tall = (id: string) => box(id, { height: px(1900) })
/** Whether each loop of the page plays, once every one that has begun has settled. */
const PLAYS = `new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(
  document.getAnimations().filter(a => /^s-(lp|ping|dr)/.test(a.animationName)).map(a => a.playState)))))`

test('a loop that repaints waits while it is far from the window, and plays as it comes near', async () => {
  await open([tall('a'), ...painted(), tall('z')], async p => {
    const plays = (y: number) =>
      p.evaluate<string[]>(`(scrollTo(0, ${y}), ${PLAYS})`)
    const all = (s: string) => [s, s, s]
    assert.deepEqual(await plays(0), all('paused'), 'far below')
    assert.deepEqual(await plays(1450), all('running'), 'just below')
    assert.deepEqual(await plays(1700), all('running'), 'on screen')
    assert.deepEqual(await plays(3000), all('paused'), 'far above')
    assert.deepEqual(await plays(1700), all('running'), 'on screen again')
  })
})

test('a loop in a block held to the window, or in a layer, plays wherever the page is scrolled', async () => {
  const held = (id: string, style: object, more: object = {}): Node => ({
    ...node(id, 'box', painted().map(c => ({ ...c, id: id + c.id })) as Node[]),
    style: { base: style },
    ...more,
  })
  await open(
    [
      held('fixed', { position: 'fixed', inset: { top: px(0) } }),
      held('pinned', { pin: 'bottom' }),
      held('layer', {}, { props: { layer: 'popover-manual' } }),
      tall('a'),
      tall('z'),
    ],
    async p => {
      await p.evaluate(`document.querySelector('[popover]').showPopover()`)
      for (const y of [0, 1500, 3000])
        assert.deepEqual(
          await p.evaluate(`(scrollTo(0, ${y}), ${PLAYS})`),
          Array(9).fill('running'),
          `at ${y}`,
        )
    },
  )
})

test('a ping that begins under the pointer plays', async () => {
  const at = {
    ...node('a', 'box'),
    style: { base: SIZE, hover: { pulse: { kind: 'ping', ms: 1800 } } },
  } as Node
  await open([at], async p => {
    const r = await p.evaluate<{ x: number; y: number }>(
      `${EL(0)}.getBoundingClientRect().toJSON()`,
    )
    assert.deepEqual(await p.evaluate(PLAYS), [])
    await p.pointer(r.x + 5, r.y + 5)
    assert.deepEqual(await p.evaluate(PLAYS), ['running'])
  })
})
