// the page is put in its dark scheme by hand, so the rules of every scheme are kept
import '../__tests__/asWritten.ts'
import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import { compilePage, type Node, type SiteDocument } from '../src/index.ts'
import { defaultSiteStyles } from '../src/style/index.ts'
import { LOOK, node, sampleRegistry, siteWith, text } from '../__tests__/kit.ts'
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
const W = 800
const H = 900

async function open(
  nodes: Node[],
  run: (p: Page) => Promise<void>,
  o: {
    reduced?: boolean
    scheme?: 'light' | 'dark'
    doc?: Partial<SiteDocument>
  } = {},
) {
  const r = compilePage(siteWith(nodes, o.doc), 'home', {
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
    await p.setViewport(W, H)
    await p.setReducedMotion(o.reduced === true)
    if (o.scheme) await p.setScheme(o.scheme)
    assert.ok((await p.goto(url, 15000)).ok)
    await run(p)
    assert.deepEqual(p.errors, [])
  } finally {
    await p.close()
  }
}

const heading = (id: string) =>
  text(`${id}h`, 'Title', { props: { level: 'h2', runs: [{ text: 'Title' }] } })
const opener = (id: string): Node => ({
  ...node(`${id}o`, 'button'),
  props: { label: `Open ${id}`, opens: id, command: 'show-modal' },
})
const closer = (id: string): Node => ({
  ...node(`${id}x`, 'button'),
  props: { label: `Close ${id}`, opens: id, command: 'close' },
})
/** A dialog, with the button that opens it before it and the one that closes it inside. */
const dialog = (
  id: string,
  base: object,
  props: object = {},
  more: Partial<Node> & { open?: object } = {},
  kids: Node[] = [],
): Node[] => {
  const { open: look, ...rest } = more
  return [
    opener(id),
    {
      ...node(id, 'column', [heading(id), ...kids, closer(id)]),
      props: { layer: 'dialog', ...props },
      style: { base, ...(look ? { open: look } : {}) },
      ...rest,
    },
  ]
}
const DLG = (id: string) => `document.getElementById('w-${id}')`
const BTN = (id: string, kind: 'o' | 'x') =>
  `document.getElementById('w-${id}${kind}') || [...document.querySelectorAll('button')].find(b => b.textContent === '${kind === 'o' ? 'Open' : 'Close'} ${id}')`

/** A trusted key press on a button: focus it, then Enter, as a person at a keyboard does. */
async function press(p: Page, el: string) {
  await p.evaluate(`(${el}).focus()`)
  await p.key('Enter', true)
  await p.key('Enter', false)
}
/** Polls in the page, a frame at a time, until the expression holds (or 20 s have passed). */
const until = (p: Page, cond: string) =>
  p.evaluate<boolean>(`new Promise(res => {
    const t0 = performance.now()
    const f = () => ${cond} ? res(true) : performance.now() - t0 > 20000 ? res(false) : requestAnimationFrame(f)
    f()
  })`)
/** Lets `n` frames pass: where nothing is expected to change, the negative of a test whose positive control is in the same test. */
const frames = (p: Page, n: number) =>
  p.evaluate(
    `new Promise(res => { let i = 0; const f = () => ++i >= ${n} ? res(true) : requestAnimationFrame(f); f() })`,
  )

type Frame = {
  /** the opacity of the ::backdrop */
  o: number
  /** the ::backdrop's box is the whole window, fixed at 0,0 */
  full: boolean
  /** the four corners of the window hit this dialog (the hit test of its ::backdrop) */
  hits: boolean
  disp: string
  open: boolean
  /** the panel's scale (the x of its transform matrix) and opacity */
  s: number
  po: number
  bg: string
}
const READ = (id: string) => `() => {
  const d = ${DLG(id)}
  const b = getComputedStyle(d, '::backdrop')
  const c = getComputedStyle(d)
  const w = innerWidth, h = innerHeight
  return {
    o: parseFloat(b.opacity),
    full: b.position === 'fixed' && b.top === '0px' && b.left === '0px' && b.width === w + 'px' && b.height === h + 'px',
    hits: [[1, 1], [w - 2, 1], [1, h - 2], [w - 2, h - 2]].every(([x, y]) => document.elementFromPoint(x, y) === d),
    disp: c.display,
    open: d.open,
    s: new DOMMatrix(c.transform).a,
    po: parseFloat(c.opacity),
    bg: b.backgroundColor,
  }
}`
/** Records `read()` on every frame until stopped. */
const record = (p: Page, id: string) =>
  p.evaluate(`(() => {
    const out = [], read = ${READ(id)}
    let on = true
    const loop = () => { if (!on) return; out.push(read()); requestAnimationFrame(loop) }
    loop()
    window.__stop = () => { on = false; return out }
  })()`)
const stopped = (p: Page) => p.evaluate<Frame[]>(`window.__stop()`)
const between = (v: number, lo: number, hi: number) => v > lo && v < hi

/** Open the dialog with a real key press and close it the same way, recording every frame of both. */
async function cycle(p: Page, id: string) {
  await record(p, id)
  await press(p, BTN(id, 'o'))
  assert.ok(await until(p, `${DLG(id)}.open`), 'it opened')
  await until(p, `getComputedStyle(${DLG(id)}, '::backdrop').opacity === '1'`)
  await frames(p, 5)
  const opening = await stopped(p)
  await record(p, id)
  await press(p, BTN(id, 'x'))
  assert.ok(await until(p, `!${DLG(id)}.open`), 'it closed')
  assert.ok(
    await until(p, `getComputedStyle(${DLG(id)}).display === 'none'`),
    'it went',
  )
  await frames(p, 3)
  return { opening, closing: await stopped(p) }
}

/** Freezes every running animation (the panel's and the backdrop's) half way and reads the colour of the four corners of the window and of the middle of its left edge, as painted. */
async function painted(p: Page) {
  await p.evaluate(
    `document.getAnimations().forEach(a => { a.pause(); a.currentTime = ${MS / 2} })`,
  )
  await frames(p, 3)
  const png = Buffer.from(await p.screenshot()).toString('base64')
  return p.evaluate<number[][]>(`(async () => {
    const bytes = Uint8Array.from(atob('${png}'), c => c.charCodeAt(0))
    const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
    const c = new OffscreenCanvas(bmp.width, bmp.height), x = c.getContext('2d')
    x.drawImage(bmp, 0, 0)
    const k = bmp.width / innerWidth
    return [[1, 1], [innerWidth - 2, 1], [1, innerHeight - 2], [innerWidth - 2, innerHeight - 2], [1, innerHeight / 2]]
      .map(([px, py]) => [...x.getImageData(Math.round(px * k), Math.round(py * k), 1, 1).data].slice(0, 3))
  })()`)
}
/** Part way dimmed: the page's white under part of a 50% black scrim, so lighter than the full scrim (127) and darker than none (255), the same at every point. */
const dimmed = (px: number[][]) =>
  px.every(
    c => c.every(v => v > 135 && v < 245) && c.every((v, i) => v === px[0]![i]),
  )

const SCRIM = '#00000080'
/** The dialog the kit asked for: a centred panel that fades and zooms, over a backdrop core fades. */
const kit = () =>
  dialog(
    'kit',
    {
      width: { n: 420, unit: 'px' },
      maxHeight: { n: 85, unit: 'vh' },
      padding: [24, 24, 24, 24],
      bg: '#ffffff',
      radius: 12,
      opacity: 0,
      scale: 0.95,
      backdrop: SCRIM,
      transition: { what: 'all', ms: MS, ease: 'smooth', opening: true },
    },
    { closedBy: 'any' },
    { open: { opacity: 1, scale: 1 } },
  )

test('a dialog that is a centred panel fades and zooms over a backdrop core fades: it covers the whole window at every frame, and its opacity is between 0 and 1 while opening and while closing', async () => {
  await open(kit(), async p => {
    const { opening, closing } = await cycle(p, 'kit')
    const shown = (f: Frame) => f.disp !== 'none'
    // the backdrop's box is the window at every frame the dialog is drawn, and the corners hit the dialog (the backdrop is what is there)
    for (const f of [...opening, ...closing].filter(shown))
      assert.ok(f.full, JSON.stringify(f))
    for (const f of opening.filter(f => shown(f) && f.open))
      assert.ok(f.hits, JSON.stringify(f))
    // opening: the backdrop's opacity rises through the open interval to 1, in order, while the panel fades and zooms
    const o = opening.filter(f => shown(f) && f.open)
    assert.ok(
      o.some(f => between(f.o, 0, 1)),
      JSON.stringify(o.map(f => f.o)),
    )
    const rising = o.map(f => f.o).filter(v => v > 0 && v < 1)
    assert.deepEqual(
      rising,
      [...rising].sort((a, b) => a - b),
    )
    assert.equal(opening.at(-1)!.o, 1)
    assert.ok(o.some(f => between(f.po, 0, 1)))
    assert.ok(
      o.some(f => between(f.s, 0.95, 1)),
      JSON.stringify(o.map(f => f.s)),
    )
    assert.equal(opening.at(-1)!.s, 1)
    // closing: the dialog is no longer open, it is still drawn, and its backdrop and panel are on the way down
    const c = closing.filter(f => shown(f) && !f.open)
    assert.ok(
      c.some(f => between(f.o, 0, 1)),
      JSON.stringify(c.map(f => f.o)),
    )
    const falling = c.map(f => f.o).filter(v => v > 0 && v < 1)
    assert.deepEqual(
      falling,
      [...falling].sort((a, b) => b - a),
    )
    assert.ok(c.some(f => between(f.po, 0, 1)))
    assert.ok(c.some(f => between(f.s, 0.95, 1)))
    assert.equal(closing.at(-1)!.disp, 'none')
    // the scrim is the author's, over the fade: its alpha channel is the colour's, the fade is the opacity
    assert.ok(
      o.every(f => f.bg === 'rgba(0, 0, 0, 0.5)'),
      JSON.stringify(o.map(f => f.bg)),
    )
  })
})

test('under reduced motion the panel and its backdrop appear at once and go at once', async () => {
  await open(
    kit(),
    async p => {
      const { opening, closing } = await cycle(p, 'kit')
      const shown = (f: Frame) => f.disp !== 'none'
      const first = opening.find(f => shown(f) && f.open)!
      assert.deepEqual(
        [first.o, first.po, first.s],
        [1, 1, 1],
        JSON.stringify(opening.filter(shown).slice(0, 4)),
      )
      assert.ok(
        !opening.some(
          f => shown(f) && (between(f.o, 0, 1) || between(f.po, 0, 1)),
        ),
      )
      for (const f of opening.filter(f => shown(f) && f.open))
        assert.ok(f.full && f.hits, JSON.stringify(f))
      assert.ok(
        !closing.some(f => shown(f) && !f.open),
        JSON.stringify(closing.filter(shown)),
      )
    },
    { reduced: true },
  )
})

test('a backdrop decl is the computed ::backdrop colour; none is transparent; with no decl and no opening it is the browser dim', async () => {
  await open(
    [
      ...dialog('fill', { backdrop: SCRIM }),
      ...dialog('clear', { backdrop: 'none' }),
      ...dialog('plain', {}),
      // opening and no decl: the browser's dim, faded
      ...dialog(
        'dim',
        {
          opacity: 0,
          transition: {
            what: 'opacity',
            ms: MS,
            ease: 'smooth',
            opening: true,
          },
        },
        {},
        { open: { opacity: 1 } },
      ),
    ],
    async p => {
      const bg = async (id: string) => {
        await p.evaluate(`${DLG(id)}.showModal()`)
        const v = await p.evaluate<string>(
          `getComputedStyle(${DLG(id)}, '::backdrop').backgroundColor`,
        )
        await p.evaluate(`${DLG(id)}.close()`)
        return v
      }
      assert.equal(await bg('fill'), 'rgba(0, 0, 0, 0.5)')
      assert.equal(await bg('clear'), 'rgba(0, 0, 0, 0)')
      const browser = await bg('plain')
      assert.notEqual(browser, 'rgba(0, 0, 0, 0)')
      assert.notEqual(browser, 'rgba(0, 0, 0, 0.5)')
      // the dim the browser paints is kept under the fade
      assert.equal(await bg('dim'), browser)
    },
  )
})

test('a style id backdrop resolves inside ::backdrop: its light colour in light, its dark colour under the forced dark scheme and under the system dark one', async () => {
  const styles = {
    ...defaultSiteStyles(LOOK),
    colors: [
      { id: 'scrim', name: 'Scrim', value: '#ff0000', darkValue: '#0000ff' },
    ],
  } as SiteDocument['styles']
  const nodes = dialog('sid', { backdrop: { style: 'scrim' } })
  const read = (p: Page) =>
    p.evaluate<string>(
      `(() => { const d = ${DLG('sid')}; d.showModal(); const v = getComputedStyle(d, '::backdrop').backgroundColor; d.close(); return v })()`,
    )
  // light
  await open(nodes, async p => assert.equal(await read(p), 'rgb(255, 0, 0)'), {
    doc: { styles },
    scheme: 'light',
  })
  // the saved dark scheme, as a visitor who chose it has
  await open(
    nodes,
    async p => {
      await p.evaluate(
        `document.querySelector('.s-site').classList.replace('s-scheme-auto', 's-scheme-dark')`,
      )
      assert.equal(await read(p), 'rgb(0, 0, 255)')
    },
    { doc: { styles }, scheme: 'light' },
  )
  // the system's dark scheme, on a page that follows it
  await open(nodes, async p => assert.equal(await read(p), 'rgb(0, 0, 255)'), {
    doc: { styles },
    scheme: 'dark',
  })
})

test('maxHeight on a dialog taller than the window is the decl, not the browser clamp', async () => {
  const long = (id: string) =>
    Array.from({ length: 80 }, (_, i) =>
      text(
        `${id}l${i}`,
        `Line ${i} of a dialog that is far taller than the window.`,
      ),
    )
  const base = { width: { n: 420, unit: 'px' }, bg: '#ffffff' }
  await open(
    [
      ...dialog(
        'cap',
        { ...base, maxHeight: { n: 300, unit: 'px' } },
        {},
        {},
        long('cap'),
      ),
      ...dialog('free', base, {}, {}, long('free')),
    ],
    async p => {
      const height = async (id: string) => {
        await p.evaluate(`${DLG(id)}.showModal()`)
        const r = await p.evaluate<{ h: number; max: string }>(
          `({ h: ${DLG(id)}.getBoundingClientRect().height, max: getComputedStyle(${DLG(id)}).maxHeight })`,
        )
        await p.evaluate(`${DLG(id)}.close()`)
        return r
      }
      const cap = await height('cap')
      assert.equal(cap.h, 300)
      assert.equal(cap.max, '300px')
      // without the decl the browser's own clamp (the window less 6 px and 2 em) holds, so the decl is what moved it
      const free = await height('free')
      assert.ok(free.h > 800 && free.h < H, JSON.stringify(free))
      assert.ok(free.max.includes('calc'), JSON.stringify(free))
    },
  )
})

test('closedBy: any closes on a click outside, none leaves Escape without effect and its close button works, and the default closes on Escape and not on a click outside', async () => {
  await open(
    [
      ...dialog('any', { width: { n: 300, unit: 'px' } }, { closedBy: 'any' }),
      ...dialog(
        'none',
        { width: { n: 300, unit: 'px' } },
        { closedBy: 'none' },
      ),
      ...dialog(
        'req',
        { width: { n: 300, unit: 'px' } },
        { closedBy: 'closerequest' },
      ),
      ...dialog('def', { width: { n: 300, unit: 'px' } }),
    ],
    async p => {
      const show = async (id: string) => {
        await press(p, BTN(id, 'o'))
        assert.ok(await until(p, `${DLG(id)}.open`), `${id} opened`)
      }
      const escape = async () => {
        await p.key('Escape', true)
        await p.key('Escape', false)
      }
      const outside = () => p.pointer(5, 5, true)
      const closed = (id: string) => until(p, `!${DLG(id)}.open`)
      const stays = async (id: string) => {
        await frames(p, 30)
        assert.ok(await p.evaluate<boolean>(`${DLG(id)}.open`), `${id} stayed`)
      }
      // the attribute the browser reads
      for (const id of ['any', 'none', 'req'])
        assert.equal(
          await p.evaluate<string>(`${DLG(id)}.getAttribute('closedby')`),
          id === 'req' ? 'closerequest' : id,
        )
      assert.equal(
        await p.evaluate<boolean>(`${DLG('def')}.hasAttribute('closedby')`),
        false,
      )
      // the default: Escape closes it (the positive control of every Escape below), a click outside does not
      await show('def')
      await outside()
      await stays('def')
      await escape()
      assert.ok(await closed('def'), 'Escape closed the default dialog')
      // any: a click outside closes it
      await show('any')
      await outside()
      assert.ok(await closed('any'), 'a click outside closed it')
      // closerequest: Escape closes it, a click outside does not
      await show('req')
      await outside()
      await stays('req')
      await escape()
      assert.ok(await closed('req'), 'Escape closed it')
      // none: neither closes it, its own button does
      await show('none')
      await escape()
      await stays('none')
      await outside()
      await stays('none')
      await press(p, BTN('none', 'x'))
      assert.ok(await closed('none'), 'its close button closed it')
    },
  )
})

test('half way through the fade the corners of the window are dimmed, on opening and on closing', async () => {
  await open(
    kit(),
    async p => {
      await press(p, BTN('kit', 'o'))
      assert.ok(await until(p, `${DLG('kit')}.open`))
      const opening = await painted(p)
      assert.ok(dimmed(opening), JSON.stringify(opening))
      // let it finish, then close and freeze half way down
      await p.evaluate(`document.getAnimations().forEach(a => a.finish())`)
      await frames(p, 3)
      await press(p, BTN('kit', 'x'))
      assert.ok(await until(p, `!${DLG('kit')}.open`))
      assert.ok(
        await until(
          p,
          `document.getAnimations().some(a => a.effect.pseudoElement === '::backdrop')`,
        ),
        'the backdrop fades out',
      )
      const closing = await painted(p)
      assert.ok(dimmed(closing), JSON.stringify(closing))
      // the page is white where no dim is: the window really is painted by the backdrop, not by the page
      await p.evaluate(`document.getAnimations().forEach(a => a.finish())`)
      await until(p, `getComputedStyle(${DLG('kit')}).display === 'none'`)
      await frames(p, 3)
      const after = await painted(p)
      assert.ok(
        after.every(c => c.every(v => v === 255)),
        JSON.stringify(after),
      )
    },
    { scheme: 'light' },
  )
})

/** A dialog whose base transition is 100 ms and whose phone layer sets 300 ms: the panel holds the top layer for the time in force, and the backdrop must fade as long. */
const layered = (): Node[] => {
  const [opener, d] = dialog(
    'lay',
    {
      width: { n: 300, unit: 'px' },
      bg: '#ffffff',
      opacity: 0,
      backdrop: SCRIM,
      transition: { what: 'all', ms: 100, ease: 'linear', opening: true },
    },
    { closedBy: 'any' },
    { open: { opacity: 1 } },
  ) as [Node, Node]
  const style = {
    ...d.style,
    phone: { transition: { what: 'all', ms: 300, ease: 'linear' } },
  } as Node['style']
  return [opener, { ...d, style }]
}

/** Closes the dialog with a real key press and reads, a frame at a time and from the first frame it is no longer open, how long its backdrop stays drawn and where it is half way. */
async function closing(p: Page, id: string) {
  await press(p, BTN(id, 'o'))
  assert.ok(await until(p, `${DLG(id)}.open`))
  await until(p, `getComputedStyle(${DLG(id)}, '::backdrop').opacity === '1'`)
  await frames(p, 5)
  await p.evaluate(`(() => {
    const d = ${DLG(id)}, out = []
    let t0
    const loop = () => {
      if (t0 === undefined && !d.open) t0 = performance.now()
      const b = getComputedStyle(d, '::backdrop')
      if (t0 !== undefined)
        out.push({
          t: performance.now() - t0,
          o: parseFloat(b.opacity),
          drawn: getComputedStyle(d).display !== 'none',
          full: b.width === innerWidth + 'px' && b.height === innerHeight + 'px',
          dur: b.transitionDuration,
          own: getComputedStyle(d).transitionDuration,
        })
      if (t0 === undefined || getComputedStyle(d).display !== 'none') requestAnimationFrame(loop)
      else window.__done = out
    }
    window.__done = undefined
    loop()
  })()`)
  await press(p, BTN(id, 'x'))
  assert.ok(await until(p, `window.__done !== undefined`), 'it went')
  return p.evaluate<
    {
      t: number
      o: number
      drawn: boolean
      full: boolean
      dur: string
      own: string
    }[]
  >(`window.__done`)
}

test('the backdrop fades with the timing in force: a phone layer that sets a longer transition keeps it dimmed for that long, a desktop one follows base', async () => {
  await open(layered(), async p => {
    await p.setViewport(400, H)
    await frames(p, 3)
    const frames_ = await closing(p, 'lay')
    // the backdrop takes the dialog's own timing at this width
    assert.ok(
      frames_.every(f => f.dur === '0.3s' && f.own === '0.3s'),
      JSON.stringify(frames_[0]),
    )
    // 150 ms in (past base's 100 ms), it is part way down and still covers the window
    const mid = frames_.filter(f => f.t > 120 && f.t < 220 && f.drawn)
    assert.ok(mid.length > 0, JSON.stringify(frames_.map(f => f.t)))
    for (const f of mid)
      assert.ok(between(f.o, 0, 1) && f.full, JSON.stringify(f))
    // and it is drawn until the layer's time has passed
    assert.ok(frames_.at(-1)!.t > 250, JSON.stringify(frames_.at(-1)))
  })
  await open(layered(), async p => {
    await p.setViewport(W, H)
    await frames(p, 3)
    const frames_ = await closing(p, 'lay')
    assert.ok(
      frames_.every(f => f.dur === '0.1s' && f.own === '0.1s'),
      JSON.stringify(frames_[0]),
    )
    // base's time: the backdrop is gone with the dialog, well before 300 ms
    assert.ok(frames_.at(-1)!.t < 250, JSON.stringify(frames_.at(-1)))
    assert.ok(
      frames_.filter(f => f.drawn).some(f => between(f.o, 0, 1)),
      JSON.stringify(frames_.map(f => f.o)),
    )
  })
})

test('under reduced motion a layer that sets a transition changes nothing: the backdrop goes at once at a phone width too', async () => {
  await open(
    layered(),
    async p => {
      await p.setViewport(400, H)
      await frames(p, 3)
      const frames_ = await closing(p, 'lay')
      assert.ok(
        frames_.every(f => !between(f.o, 0, 1)),
        JSON.stringify(frames_.map(f => f.o)),
      )
      assert.ok(frames_.at(-1)!.t < 120, JSON.stringify(frames_.at(-1)))
    },
    { reduced: true },
  )
})
