// A range input: the browser's own slider tinted by the brand, and a drawn one (appearance none) with its own track and thumb, in a real browser.
import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import { Ajv2020 } from 'ajv/dist/2020.js'
import { compilePage, toolPlans, type Node, type Style } from '../src/index.ts'
import { node, sampleRegistry, siteWith } from '../__tests__/kit.ts'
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
type Scheme = 'light' | 'dark'
async function open(
  nodes: Node[],
  scheme: Scheme,
  run: (p: Page) => Promise<void>,
) {
  const r = compilePage(siteWith(nodes), 'home', {
    registry: sampleRegistry(),
    mode: 'live',
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  const p = await browser.newPage()
  try {
    await p.answer(async u =>
      u === url
        ? { type: 'text/html', body: r.html }
        : u === url + 'favicon.ico'
          ? { type: 'image/x-icon', body: '' }
          : undefined,
    )
    await p.setViewport(800, 900)
    await p.setScheme(scheme)
    assert.ok((await p.goto(url, 15000)).ok)
    await run(p)
    assert.deepEqual(p.errors, [])
  } finally {
    await p.close()
  }
}

const range = (id: string, style?: Style, props: object = {}) =>
  ({
    ...node(id, 'field'),
    props: {
      name: 'name',
      label: id,
      post: id,
      input: 'range',
      min: 0,
      max: 100,
      value: 20,
      ...props,
    },
    ...(style ? { style } : {}),
  }) as Node
const forms = (...fields: Node[]) => node('fm', 'form', fields)
const js = <T>(p: Page, expr: string) => p.evaluate<T>(expr)
const CTL = (name: string) => `document.querySelector('input[name=${name}]')`
const css = (p: Page, el: string, props: string[]) =>
  js<Record<string, string>>(
    p,
    `(() => { const c = getComputedStyle(${el}); return ${JSON.stringify(
      props,
    )}.reduce((o, k) => (o[k] = c[k], o), {}) })()`,
  )
const box = async (p: Page, el: string) =>
  JSON.parse(
    await js<string>(
      p,
      `(() => { const r = ${el}.getBoundingClientRect(); return JSON.stringify({ x: r.x, y: r.y, w: r.width, h: r.height }) })()`,
    ),
  ) as { x: number; y: number; w: number; h: number }
/** The pixel at page coordinates, as [r, g, b]. */
async function pixel(p: Page, x: number, y: number) {
  const img = decodePng(
    await p.screenshot({ x: Math.floor(x), y: Math.floor(y), w: 1, h: 1 }),
  )
  return [img.rgba[0], img.rgba[1], img.rgba[2]]
}
/** Where the centre of the thumb is for a value, from the control's own box and the thumb's width. */
const thumbAt = (r: { x: number; w: number }, value: number, size: number) =>
  r.x + size / 2 + (r.w - size) * (value / 100)

const DRAWN = (more: Style = {}): Style => ({
  base: {
    appearance: 'none',
    bg: '#e4e4e7',
    radius: 999,
    input: { height: 6 },
    mark: { color: '#ff0000', size: 16 },
  },
  hover: { mark: { color: '#0000ff' } },
  dark: { bg: '#27272a', mark: { color: '#00ff00' } },
  disabled: { mark: { color: '#bbbbbb' } },
  ...more,
})

for (const scheme of ['light', 'dark'] as const)
  test(`a native range is the browser's slider with its bounds, value and the brand colour as its accent, and a click sets its value, in ${scheme}`, async () => {
    const nodes = [
      forms(
        range('plain', undefined, { min: 10, max: 30, step: 5, value: 25 }),
        range('own', { base: { input: { color: '#336699' } } }),
      ),
    ]
    await open(nodes, scheme, async p => {
      const brand = await js<string>(
        p,
        `(() => { const s = document.createElement('i'); s.style.color = 'var(--s-brand)'; ${CTL('plain')}.parentNode.append(s); const c = getComputedStyle(s).color; s.remove(); return c })()`,
      )
      assert.equal(
        await js(
          p,
          `[${CTL('plain')}.type, ${CTL('plain')}.min, ${CTL('plain')}.max, ${CTL('plain')}.step, ${CTL('plain')}.value].join()`,
        ),
        'range,10,30,5,25',
      )
      const c = await css(p, CTL('plain'), [
        'accentColor',
        'appearance',
        'width',
      ])
      assert.equal(c.accentColor, brand)
      // the browser's own slider fills its row
      const row = await box(p, `${CTL('plain')}.parentNode`)
      assert.equal(parseFloat(c.width!), row.w)
      assert.equal(
        (await css(p, CTL('own'), ['accentColor'])).accentColor,
        'rgb(51, 102, 153)',
      )
      // a click on the track moves the thumb there
      const r = await box(p, CTL('own'))
      await p.pointer(r.x + r.w * 0.75, r.y + r.h / 2, true)
      const v = Number(await js(p, `${CTL('own')}.value`))
      assert.ok(Math.abs(v - 75) <= 3, String(v))
    })
  })

for (const scheme of ['light', 'dark'] as const)
  test(`a drawn range is a track of the size and paint the style gives, with a thumb of the mark's colour and size that is centred on it and sits where the value is, in ${scheme}`, async () => {
    await open([forms(range('d', DRAWN()))], scheme, async p => {
      const c = await css(p, CTL('d'), [
        'appearance',
        'height',
        'backgroundColor',
        'borderTopLeftRadius',
        'borderTopWidth',
      ])
      assert.equal(c.appearance, 'none')
      assert.equal(c.height, '6px')
      assert.equal(c.borderTopWidth, '0px')
      assert.equal(c.borderTopLeftRadius, '999px')
      const dark = scheme === 'dark'
      assert.equal(
        c.backgroundColor,
        dark ? 'rgb(39, 39, 42)' : 'rgb(228, 228, 231)',
      )
      const r = await box(p, CTL('d'))
      assert.equal(r.h, 6)
      const cy = r.y + r.h / 2
      // the track beyond the thumb is its own colour
      assert.deepEqual(
        await pixel(p, r.x + r.w * 0.9, cy),
        dark ? [39, 39, 42] : [228, 228, 231],
      )
      // the thumb's middle is the mark's colour, 16 px wide and centred on the value (20 of 0 to 100), above and below the 6 px track
      const x = thumbAt(r, 20, 16)
      const fill = dark ? [0, 255, 0] : [255, 0, 0]
      assert.deepEqual(await pixel(p, x, cy), fill)
      assert.deepEqual(await pixel(p, x, cy - 4), fill)
      assert.deepEqual(await pixel(p, x, cy + 4), fill)
      // 16 px wide: the ring of 2 px is outside the fill's 12, and the page is white (or dark) beyond 8
      assert.notDeepEqual(await pixel(p, x - 7, cy), fill)
      assert.notDeepEqual(await pixel(p, x - 7, cy), [228, 228, 231])
      assert.deepEqual(
        await pixel(p, x, cy - 11),
        await pixel(p, r.x + r.w * 0.9, cy - 11),
      )
    })
  })

test('a click on a drawn track sets the value, and the thumb follows it', async () => {
  await open([forms(range('d', DRAWN()))], 'light', async p => {
    const r = await box(p, CTL('d'))
    const cy = r.y + r.h / 2
    await p.pointer(r.x + r.w * 0.6, cy, true)
    const v = Number(await js(p, `${CTL('d')}.value`))
    assert.ok(Math.abs(v - 60) <= 3, String(v))
    // the pointer is still over the control, so the thumb has the hover colour
    assert.deepEqual(await pixel(p, thumbAt(r, v, 16), cy), [0, 0, 255])
  })
})

test('the hover layer paints the thumb while the pointer is over the control, and the disabled layer paints it for a disabled one', async () => {
  const nodes = [
    forms(
      range('h', DRAWN()),
      range('off', DRAWN(), { disabled: true, value: 50 }),
    ),
  ]
  await open(nodes, 'light', async p => {
    const r = await box(p, CTL('h'))
    const cy = r.y + r.h / 2
    const x = thumbAt(r, 20, 16)
    assert.deepEqual(await pixel(p, x, cy), [255, 0, 0])
    await p.pointer(r.x + r.w * 0.9, cy)
    assert.deepEqual(await pixel(p, x, cy), [0, 0, 255])
    // away again
    await p.pointer(r.x + r.w * 0.9, r.y - 200)
    assert.deepEqual(await pixel(p, x, cy), [255, 0, 0])
    const o = await box(p, CTL('off'))
    assert.deepEqual(
      await pixel(p, thumbAt(o, 50, 16), o.y + o.h / 2),
      [187, 187, 187],
    )
  })
})

for (const scheme of ['light', 'dark'] as const)
  test(`a drawn range with no style but appearance none shows a quiet track and a thumb ringed in the brand colour, in ${scheme}`, async () => {
    await open(
      [forms(range('b', { base: { appearance: 'none' } }))],
      scheme,
      async p => {
        const c = await css(p, CTL('b'), [
          'height',
          'backgroundColor',
          'fontSize',
        ])
        const em = parseFloat(c.fontSize!)
        assert.ok(Math.abs(parseFloat(c.height!) - em * 0.375) < 0.01, c.height)
        const r = await box(p, CTL('b'))
        const cy = r.y + r.h / 2
        const x = thumbAt(r, 20, em)
        const bg = await pixel(p, r.x + r.w * 0.9, r.y - 12)
        // the thumb: the page's own colour in the middle, the brand colour in its ring
        assert.deepEqual(await pixel(p, x, cy - 4), bg)
        const ring = await pixel(p, x, cy - em / 2 + 1)
        const brand = await js<string>(
          p,
          `(() => { const s = document.createElement('i'); s.style.color = 'var(--s-brand)'; ${CTL('b')}.parentNode.append(s); const c = getComputedStyle(s).color; s.remove(); return c })()`,
        )
        assert.equal(`rgb(${ring.join(', ')})`, brand)
      },
    )
  })

test('what a tool is told about a range or a number is what the browser takes: no value it refuses is one the browser keeps, and the other way round unless the description gives the steps', async () => {
  const cases: object[] = [
    {},
    { min: -50 },
    { max: 10 },
    { min: 0.5 },
    { value: 2.5 },
    { step: 10, value: 5 },
    { step: 0.25, max: 1 },
    { input: 'number', step: 10, value: '5' },
    { input: 'number', step: 10, value: '20' },
    // no step is a step of 1 to a browser
    { input: 'number' },
    { input: 'number', min: 1, max: 32 },
    { input: 'number', min: 0.5 },
    { input: 'number', min: 0.5, step: 0.5 },
  ]
  for (const props of cases) {
    const v0 = { name: 'name', label: 'v', post: 'v', input: 'range' }
    const form = {
      ...forms({ ...node('v', 'field'), props: { ...v0, ...props } }),
      tool: { name: 'go', description: 'Go.' },
    } as Node
    const { v } = toolPlans(siteWith([form]), sampleRegistry(), 'home')[0]!
      .input.properties!
    const takes = new Ajv2020({ strict: false }).compile(v as object)
    await open([form], 'light', async p => {
      for (const x of [-60, -50, -1, 0, 0.5, 1, 2.5, 5, 9, 15, 20, 100, 500]) {
        const keeps = await js<boolean>(
          p,
          `(() => { const c = ${CTL('v')}; c.value = '${x}'; return c.value === '${x}' && c.checkValidity() })()`,
        )
        const at = JSON.stringify({ props, x, v })
        if (keeps) assert.ok(takes(x), at)
        else if (!/steps of/.test(v!.description!)) assert.ok(!takes(x), at)
      }
    })
  }
})

test('each handle of a range is dragged on its own, takes the keyboard and shows it, and the form posts them all', async () => {
  await open(
    [forms(range('many', DRAWN(), { value: [20, 50, 80] }))],
    'light',
    async p => {
      const all = `[...document.querySelectorAll('input[name=many]')]`
      const values = () => js<string>(p, `${all}.map(i => i.value).join()`)
      const r = await box(p, `${all}[0]`)
      for (const i of [1, 2])
        assert.deepEqual(await box(p, `${all}[${i}]`), r, 'one line for all')
      const y = r.y + r.h / 2
      // the keyboard is on one handle, and the ring is around that one
      await p.tab()
      await p.tab()
      assert.equal(await js(p, `${all}.indexOf(document.activeElement)`), 1)
      const around = (v: number) => pixel(p, thumbAt(r, v, 16), y - 8 - 3)
      assert.notDeepEqual(await around(50), await around(20))
      assert.deepEqual(await around(80), await around(20))
      await js(p, 'document.activeElement.blur()')
      // every handle is seen: none is under the line of a later one
      for (const at of [20, 50, 80])
        assert.deepEqual(
          await pixel(p, thumbAt(r, at, 16), y),
          [255, 0, 0],
          `${at}`,
        )
      for (const [from, to] of [
        [20, 35],
        [80, 90],
      ] as const) {
        await p.pointer(thumbAt(r, from, 16), y, 'down')
        await p.pointer(thumbAt(r, to, 16), y)
        await p.pointer(thumbAt(r, to, 16), y, 'up')
      }
      assert.equal(await values(), '35,50,90')
      // a press on the line between the handles moves none
      await p.pointer(thumbAt(r, 70, 16), y, 'down')
      await p.pointer(thumbAt(r, 70, 16), y, 'up')
      assert.equal(await values(), '35,50,90')
      assert.equal(
        await js(
          p,
          `new URLSearchParams(new FormData(document.querySelector('form'))).getAll('many').join()`,
        ),
        '35,50,90',
      )
    },
  )
})

test('a vertical range runs from the bottom up, as tall as its height, drawn or not, with one handle or more', async () => {
  const up = { orientation: 'vertical' }
  const tall = { ...DRAWN().base, height: { n: 200, unit: 'px' as const } }
  await open(
    [
      forms(
        range('own', undefined, { ...up, value: 20 }),
        range('drawn', DRAWN({ base: { ...tall, input: { width: 6 } } }), {
          ...up,
          value: 20,
        }),
        range('two', DRAWN({ base: { ...tall, input: { width: 6 } } }), {
          ...up,
          value: [20, 80],
        }),
      ),
    ],
    'light',
    async p => {
      const own = await box(p, CTL('own'))
      assert.ok(own.h > 100 && own.w < 40, JSON.stringify(own))
      for (const name of ['drawn', 'two']) {
        const r = await box(p, CTL(name))
        assert.equal(r.w, 6)
        assert.equal(r.h, 200)
        const at = (v: number) => r.y + r.h - 8 - (r.h - 16) * (v / 100)
        for (const v of name === 'two' ? [20, 80] : [20])
          assert.deepEqual(
            await pixel(p, r.x + 3, at(v)),
            [255, 0, 0],
            `${name} ${v}`,
          )
        await p.pointer(r.x + 3, at(20), 'down')
        await p.pointer(r.x + 3, at(60))
        await p.pointer(r.x + 3, at(60), 'up')
        assert.equal(await js(p, `${CTL(name)}.value`), '60', name)
      }
    },
  )
})

test('beside its label a range with two handles takes the room one with a single handle takes', async () => {
  const beside = (d: object): Style =>
    DRAWN({ base: { ...DRAWN().base, ...d } })
  const row = beside({ direction: 'row' })
  const sized = beside({ direction: 'row', input: { width: 90 } })
  await open(
    [
      forms(
        range('one', row),
        range('two', row, { value: [20, 80] }),
        range('sone', sized),
        range('stwo', sized, { value: [20, 80] }),
      ),
    ],
    'light',
    async p => {
      const one = await box(p, CTL('one'))
      assert.ok(one.w > 400, JSON.stringify(one))
      // the two names differ by a pixel
      const two = await box(p, CTL('two'))
      assert.ok(Math.abs(two.w - one.w) < 2, JSON.stringify(two))
      for (const name of ['sone', 'stwo'])
        assert.equal((await box(p, CTL(name))).w, 90, name)
    },
  )
})
