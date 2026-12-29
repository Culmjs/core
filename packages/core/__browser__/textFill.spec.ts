// `textFill`: letters painted by a gradient keep their block's own fill, and stay drawn while a motion moves them by themselves.
import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import { compilePage, type Node, type SiteDocument } from '../src/index.ts'
import { KERNED_WORDS, KERN_FONT } from './kernFont.ts'
import { node, sampleRegistry, siteWith, text } from '../__tests__/kit.ts'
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
type Opts = {
  reduced?: boolean
  scripts?: boolean
  forced?: boolean
  scheme?: 'light' | 'dark'
  width?: number
  /** The rule that Firefox takes: its exception is made to hold here. */
  firefox?: boolean
  site?: Partial<SiteDocument>
}

async function open<T>(
  nodes: Node[],
  run: (p: Page) => Promise<T>,
  o: Opts = {},
): Promise<T> {
  const r = compilePage(siteWith(nodes, o.site), 'home', {
    registry: sampleRegistry(),
    mode: 'live',
    links: { page: s => s, file: () => '/pic.png' },
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  const html = o.firefox
    ? r.html.replaceAll('(-moz-appearance:none)', '(color:red)')
    : r.html
  assert.equal(html !== r.html, o.firefox === true)
  const p = await browser.newPage()
  try {
    await p.answer(async u =>
      u === url
        ? { type: 'text/html', body: html }
        : u === url + 'pic.png'
          ? { type: 'image/png', body: PICTURE }
          : u === url + 'favicon.ico'
            ? { type: 'image/x-icon', body: '' }
            : undefined,
    )
    await p.setViewport(o.width ?? 700, 500)
    await p.setScheme(o.scheme ?? 'light')
    await p.setReducedMotion(o.reduced === true)
    if (o.forced) await p.setForcedColors(true)
    if (o.scripts === false) await p.setScripts(false)
    assert.ok((await p.goto(url, 15000)).ok)
    return await run(p)
  } finally {
    await p.close()
  }
}

/** Yellow, one pixel. */
const PICTURE = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4/58BAAT/Af9dfQKHAAAAAElFTkSuQmCC',
  'base64',
)
type Rgb = [number, number, number]
const near = (a: Rgb, b: Rgb, by = 12) =>
  a.every((v, i) => Math.abs(v - b[i]!) <= by)

/** The pixels of the first block of the page. */
async function shot(p: Page) {
  const r = await p.evaluate<{ x: number; y: number; w: number; h: number }>(
    `(() => { const b = document.querySelector('main > div > *').getBoundingClientRect(); return { x: Math.floor(b.x), y: Math.floor(b.y), w: Math.ceil(b.width), h: Math.ceil(b.height) } })()`,
  )
  const img = decodePng(await p.screenshot(r))
  const at = (x: number, y: number): Rgb => {
    const i = (y * img.width + x) * 4
    return [img.rgba[i]!, img.rgba[i + 1]!, img.rgba[i + 2]!]
  }
  const all: Rgb[] = []
  for (let y = 0; y < img.height; y++)
    for (let x = 0; x < img.width; x++) all.push(at(x, y))
  return { at, all, w: img.width, h: img.height }
}
type Shot = Awaited<ReturnType<typeof shot>>
/** The share of the pixels either picture marks (not `ground`) that differ by more than `by` in a channel. */
const apart = (a: Shot, b: Shot, ground: Rgb = [255, 255, 255], by = 60) => {
  assert.deepEqual([a.w, a.h], [b.w, b.h])
  let marked = 0
  let off = 0
  a.all.forEach((x, i) => {
    const y = b.all[i]!
    if (near(x, ground, 20) && near(y, ground, 20)) return
    marked++
    if (!near(x, y, by)) off++
  })
  assert.ok(marked > 300, `marked ${marked}`)
  return off / marked
}

const RED_BLUE = { from: '#ff0000', to: '#0000ff', angle: 90 }
const px = (n: number) => ({ n, unit: 'px' as const })
const SIZE = { size: 40, padding: 20, width: px(360) }
const button = (style: object, props: object = {}): Node => ({
  ...node('t', 'button'),
  props: { label: 'Save', ...props },
  style: style as never,
})
const YELLOW: Rgb = [255, 255, 0]
/** Letters red at the start of the block: reddish pixels with little green, which no fill here holds. */
const redInk = (s: Shot) =>
  s.all.filter(([r, g, b]) => r > 150 && g < 60 && b < 120).length

test('a block with a textFill keeps its fill: a colour, a gradient, a tint and a mix, on the layer that sets each, with the letters a gradient over it', async () => {
  const colors: NonNullable<SiteDocument['styles']>['colors'] = [
    { id: 'a', name: 'A', value: '#ffff00' },
    { id: 'b', name: 'B', value: '#00ff00' },
  ]
  const site = {
    styles: {
      colors,
      text: [],
      shadows: [],
      space: { xs: 4, s: 8, m: 12, l: 20, xl: 32, '2xl': 48 },
    },
  }
  const base = { ...SIZE, textFill: RED_BLUE }
  const cases: [string, object, Rgb, Opts?][] = [
    ['bg', { base: { ...base, bg: '#ffff00' } }, YELLOW],
    ['site colour', { base: { ...base, bg: { style: 'a' } } }, YELLOW],
    [
      'alpha',
      { base: { ...base, bg: { style: 'a', alpha: 0.5 } } },
      [255, 255, 128],
    ],
    [
      'mix',
      { base: { ...base, bg: { mix: [{ style: 'b' }, { style: 'a' }, 100] } } },
      YELLOW,
    ],
    [
      'gradient',
      {
        base: {
          ...base,
          gradient: {
            angle: 0,
            stops: [
              { color: '#ffff00', at: 0 },
              { color: '#ffff00', at: 100 },
            ],
          },
        },
      },
      YELLOW,
    ],
    [
      'a gradient over a colour, on another layer',
      {
        base: { ...base, bg: '#00ff00' },
        phone: {
          gradient: {
            angle: 0,
            stops: [
              { color: '#ffff00', at: 0 },
              { color: '#ffff00', at: 100 },
            ],
          },
        },
      },
      YELLOW,
      { width: 420 },
    ],
    [
      'dark',
      { base: { ...base, bg: '#00ff00' }, dark: { bg: '#ffff00' } },
      YELLOW,
      { scheme: 'dark' },
    ],
    [
      'a fill only dark sets',
      { base, dark: { bg: '#ffff00' } },
      YELLOW,
      { scheme: 'dark' },
    ],
    [
      'width',
      { base: { ...base, bg: '#00ff00' }, phone: { bg: '#ffff00' } },
      YELLOW,
      { width: 420 },
    ],
  ]
  for (const [name, style, fill, o] of cases)
    await open(
      [button(style)],
      async p => {
        const s = await shot(p)
        for (const [x, y] of [
          [3, 3],
          [s.w - 4, 3],
          [3, s.h - 4],
          [s.w - 4, s.h - 4],
        ] as const)
          assert.ok(
            near(s.at(x, y), fill),
            `${name}: ${s.at(x, y)} at ${x},${y}`,
          )
        assert.ok(redInk(s) > 100, `${name}: letters ${redInk(s)}`)
      },
      { ...o, site },
    )
})

test('a picture behind the letters fills the box, and ends inside the border beside bgClip', async () => {
  for (const clip of [false, true])
    await open(
      [
        {
          ...node('w', 'box', [
            button({
              base: {
                ...SIZE,
                textFill: RED_BLUE,
                bgImage: 'pic',
                border: { width: 10, color: '#00000000' },
                ...(clip && { bgClip: 'padding' }),
              },
            }),
          ]),
          style: { base: { bg: '#00ff00' } },
        } as Node,
      ],
      async p => {
        const s = await shot(p)
        assert.ok(near(s.at(14, 14), YELLOW), `${s.at(14, 14)}`)
        assert.ok(near(s.at(3, 20), clip ? [0, 255, 0] : YELLOW), `${clip}`)
        assert.ok(redInk(s) > 100, `${redInk(s)}`)
      },
    )
})

test('where the letters of a filled block are plain, as in Firefox, they take the first colour of the gradient that the layer draws, and an authored colour wins', async () => {
  const WHITE: Rgb = [255, 255, 255]
  const RED: Rgb = [255, 0, 0]
  const GREEN: Rgb = [0, 128, 0]
  const pale = { from: '#ffffff', to: '#c7d2fe', angle: 90 }
  const red = { from: '#ff0000', to: '#0000ff', angle: 90 }
  const base = { ...SIZE, textFill: pale, bg: '#111827' }
  const cases: [string, object, Rgb, Opts?, boolean?][] = [
    ['base', { base }, WHITE],
    [
      'a see-through start',
      { base: { ...base, textFill: { ...pale, fromAlpha: 0 } } },
      WHITE,
    ],
    ['ink', { base: { ...base, bg: 'ink' } }, WHITE],
    ['an authored colour', { base: { ...base, color: '#008000' } }, GREEN],
    [
      'an authored colour under a gradient of another layer',
      { base: { ...base, color: '#008000' }, phone: { textFill: red } },
      GREEN,
      { width: 420 },
    ],
    [
      'dark',
      { base, dark: { bg: '#ffff00', textFill: red } },
      RED,
      { scheme: 'dark' },
    ],
    [
      'a colour of dark',
      { base, dark: { bg: '#ffff00', color: '#008000' } },
      GREEN,
      { scheme: 'dark' },
    ],
    [
      'phone',
      { base, phone: { bg: '#ffff00', textFill: red } },
      RED,
      { width: 420 },
    ],
    ['hover', { base, hover: { bg: '#ffff00', textFill: red } }, RED, {}, true],
    [
      'a colour of hover',
      { base, hover: { bg: '#ffff00', color: '#008000' } },
      GREEN,
      {},
      true,
    ],
  ]
  for (const [name, style, ink, o, over] of cases)
    await open(
      [button(style)],
      async p => {
        if (over) {
          await p.pointer(60, 40)
          await p.evaluate(`new Promise(r => setTimeout(r, 300))`)
        }
        const s = await shot(p)
        const drawn = s.all.filter(x => near(x, ink, 20)).length
        assert.ok(drawn > 200, `${name}: ${drawn}`)
      },
      { ...o, firefox: true },
    )
  // forced colours keep their own letters
  await open(
    [button({ base: { ...base, textFill: red } })],
    async p => assert.equal(redInk(await shot(p)), 0),
    { firefox: true, forced: true },
  )
})

test('a hover changes the fill and the letters of a block with a textFill', async () => {
  await open(
    [
      button({
        base: { ...SIZE, textFill: RED_BLUE, bg: '#00ff00' },
        hover: {
          bg: '#ffff00',
          textFill: { from: '#000000', to: '#000000', angle: 90 },
        },
      }),
    ],
    async p => {
      const rest = await shot(p)
      assert.ok(near(rest.at(3, 3), [0, 255, 0]))
      assert.ok(redInk(rest) > 100)
      await p.pointer(60, 40)
      await p.evaluate(`new Promise(r => setTimeout(r, 300))`)
      const over = await shot(p)
      assert.ok(near(over.at(3, 3), YELLOW), `${over.at(3, 3)}`)
      assert.equal(redInk(over), 0)
      assert.ok(over.all.filter(x => near(x, [0, 0, 0], 60)).length > 100)
    },
  )
})

test('beside bgClip the fill ends inside the border, and without it runs under the border', async () => {
  const border = { width: 10, color: '#00000000' }
  for (const clip of [false, true])
    await open(
      [
        node('w', 'box', [
          button({
            base: {
              ...SIZE,
              textFill: RED_BLUE,
              bg: '#ffff00',
              border,
              ...(clip && { bgClip: 'padding' }),
            },
          }),
        ]),
      ].map(x => ({ ...x, style: { base: { bg: '#00ff00' } } }) as Node),
      async p => {
        const s = await shot(p)
        const edge = s.at(3, s.h - 4 > 30 ? 20 : 3)
        assert.ok(
          near(edge, clip ? [0, 255, 0] : YELLOW),
          `clip ${clip}: ${edge}`,
        )
        assert.ok(redInk(s) > 100)
      },
    )
})

test('under forced colours the letters of a filled block are plain', async () => {
  await open(
    [button({ base: { ...SIZE, textFill: RED_BLUE, bg: '#ffff00' } })],
    async p => {
      assert.equal(redInk(await shot(p)), 0)
      assert.doesNotMatch(
        await p.evaluate<string>(
          `getComputedStyle(document.querySelector('main a, main button')).backgroundClip`,
        ),
        /text/,
      )
    },
    { forced: true },
  )
})

test('an icon of a filled button with a textFill is drawn in the button colour', async () => {
  await open(
    [
      button(
        {
          base: {
            ...SIZE,
            textFill: RED_BLUE,
            bg: '#ffff00',
            color: '#008000',
          },
        },
        { icon: 'check' },
      ),
    ],
    async p => {
      const green = (await shot(p)).all.filter(x => near(x, [0, 128, 0], 40))
      assert.ok(green.length > 20, `${green.length}`)
    },
  )
})

const motion = (unit: string, more: object = {}) => ({
  trigger: 'load',
  steps: [
    {
      target: unit,
      from: { opacity: 0, yPx: 12 },
      to: { opacity: 1, yPx: 0 },
      durationMs: 200,
      staggerMs: 10,
      ease: 'ease-out',
      ...more,
    },
  ],
})
const WORDS = 'Uploading a jolly big report over several lines of text'
const title = (style: object, m?: object, runs?: object[]): Node => {
  const t = text('t', WORDS, {
    style: {
      base: {
        size: 40,
        lineHeight: 1.1,
        color: '#111111',
        textFill: RED_BLUE,
        ...style,
      },
    },
    ...(m && { motion: m }),
  } as never)
  if (runs) (t.props as { runs: object[] }).runs = runs
  return t
}
/** Waits until the text is split and every motion on it has ended. */
const ended = (p: Page) =>
  p.evaluate<number>(
    `(async () => { const t0 = performance.now(); while (performance.now() - t0 < 8000) { const a = document.getAnimations(); if (document.querySelector('.cm-frag') && a.length && a.every(x => x.playState === 'finished')) break; await new Promise(r => setTimeout(r, 50)) } return document.querySelectorAll('.cm-frag').length })()`,
  )

test('letters, words and lines that came in by themselves show one gradient across the text, as without the motion', async () => {
  const runs = [
    { text: 'Uploading a ' },
    { text: 'jolly big', style: { italic: true } },
    { text: ' report ' },
    { text: 'over several', style: { underline: true } },
    { text: ' lines of text' },
  ]
  const YEL = { bg: '#ffff00', padding: 10 }
  const cases: [string, object, object[] | undefined, Rgb, Opts?][] = [
    ['plain', {}, undefined, [255, 255, 255]],
    ['styled runs', {}, runs, [255, 255, 255]],
    ['filled', YEL, undefined, YELLOW],
    ['scaled', { scale: 0.8 }, undefined, [255, 255, 255]],
    ['underlined', { underline: true }, undefined, [255, 255, 255]],
    [
      'slanted',
      { textFill: { ...RED_BLUE, angle: 30 } },
      undefined,
      [255, 255, 255],
    ],
  ]
  for (const [name, style, rs, ground] of cases) {
    const look = (m?: object) =>
      open([white(title(style, m, rs))], async p => {
        if (m) assert.ok((await ended(p)) > 0, `${name} is split`)
        return shot(p)
      })
    const still = await look()
    assert.ok(redInk(still) > 100, name)
    // an italic run keeps its text from being split into lines, with or without a gradient
    for (const unit of rs
      ? ['letters', 'words']
      : ['letters', 'words', 'lines']) {
      const off = apart(still, await look(motion(unit)), ground)
      assert.ok(off < 0.08, `${name} ${unit}: ${off}`)
    }
    const masked = apart(
      still,
      await look(motion('words', { mask: true })),
      ground,
    )
    assert.ok(masked < 0.08, `${name} masked: ${masked}`)
  }
})

/** On a white box, so the page's colour scheme does not matter. */
const white = (n: Node): Node =>
  ({
    ...node('w', 'box', [n]),
    style: { base: { bg: '#ffffff', padding: 20 } },
  }) as Node

test('right to left, in a font that kerns, a text is split into letters and words that show the same gradient', async () => {
  const look = (m?: object) => {
    const t = title({}, m)
    t.props = { ...t.props, runs: [{ text: KERNED_WORDS }], dir: 'rtl' }
    return open(
      [white(t)],
      async p => {
        // the font is there before the motion is let go
        await p.evaluate(
          `(async () => { const f = new FontFace('Kerned', Uint8Array.from(atob('${KERN_FONT}'), c => c.charCodeAt(0))); document.fonts.add(await f.load()); document.querySelector('main p').style.fontFamily = 'Kerned' })()`,
        )
        await p.setReducedMotion(false)
        if (m) assert.ok((await ended(p)) > 0, `${JSON.stringify(m)} is split`)
        return shot(p)
      },
      { reduced: true },
    )
  }
  const still = await look()
  for (const unit of ['letters', 'words', 'lines'])
    assert.ok(apart(still, await look(motion(unit))) < 0.08, unit)
})

test('the letters are drawn at every step of the motion, fading in, and follow a hover of the gradient', async () => {
  const m = { ...motion('letters'), trigger: 'load' }
  const t = title({}, m)
  t.style = {
    ...t.style,
    hover: { textFill: { from: '#00aa00', to: '#00aa00', angle: 90 } },
  } as never
  await open([white(t)], async p => {
    await ended(p)
    const full = redInk(await shot(p))
    const ink = async (ms: number) => {
      await p.evaluate(
        `document.getAnimations().forEach(a => { a.pause(); a.currentTime = a.effect.getTiming().delay + ${ms} })`,
      )
      return (await shot(p)).all.filter(x => !near(x, [255, 255, 255], 25))
        .length
    }
    const end = await ink(200)
    assert.ok(full > 100)
    assert.equal(await ink(0), 0)
    const mid = await ink(100)
    assert.ok(mid > end * 0.7, `${mid} of ${end}`)
    await p.evaluate(`document.getAnimations().forEach(a => a.finish())`)
    await p.pointer(120, 60)
    await p.evaluate(`new Promise(r => setTimeout(r, 300))`)
    const s = await shot(p)
    assert.equal(redInk(s), 0)
    assert.ok(s.all.filter(x => near(x, [0, 170, 0], 40)).length > 500)
  })
})

test('with scripts off and under reduced motion the gradient is the block own, and a narrower window splits it again', async () => {
  const still = await open([white(title({}))], p => shot(p))
  for (const o of [{ scripts: false }, { reduced: true }])
    assert.equal(
      apart(
        still,
        await open([white(title({}, motion('letters')))], p => shot(p), o),
      ),
      0,
      JSON.stringify(o),
    )
  const narrow = await open([white(title({}))], p => shot(p), { width: 420 })
  await open([white(title({}, motion('letters')))], async p => {
    await ended(p)
    await p.setViewport(420, 500)
    await p.evaluate(`new Promise(r => setTimeout(r, 600))`)
    await ended(p)
    assert.ok(apart(narrow, await shot(p)) < 0.08)
  })
})

test('a link in a colour with no alpha, and a block with no contrast, leave nothing to read', async () => {
  const words = (base: object): Node =>
    ({
      ...node('box', 'column', [
        {
          ...text('t', ''),
          props: {
            level: 'p',
            runs: [{ text: 'Words', link: { url: 'https://example.org' } }],
          },
        } as Node,
      ]),
      style: {
        base: {
          bg: '#ffffff',
          ...base,
          links: {
            color: '#000000',
            underline: false,
            ...(base as { links?: object }).links,
          },
        },
      },
    }) as Node
  /** How far apart the darkest and the lightest pixel are. */
  const range = (base: object) =>
    open([words(base)], async p => {
      const all = (await shot(p)).all.map(x => x[1])
      return Math.max(...all) - Math.min(...all)
    })
  assert.ok((await range({})) > 200)
  assert.equal(await range({ links: { color: '#00000000' } }), 0)
  assert.equal(await range({ filter: { contrast: 0 } }), 0)
  assert.ok((await range({ filter: { contrast: 0.5 } })) > 100)
})
