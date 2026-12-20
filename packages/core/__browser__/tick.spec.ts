// A tick control that draws itself (appearance none, a mark, a switch), in a real browser.
import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import { compilePage, type Color, type Node, type Style } from '../src/index.ts'
import { node, sampleRegistry, siteWith } from '../__tests__/kit.ts'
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
const OPTS = [
  { value: 'a', label: 'Alpha' },
  { value: 'b', label: 'Beta' },
]
type Scheme = 'light' | 'dark'
async function open(
  nodes: Node[],
  scheme: Scheme,
  run: (p: Page) => Promise<void>,
  reduced = false,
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
    await p.setReducedMotion(reduced)
    await p.setScheme(scheme)
    assert.ok((await p.goto(url, 15000)).ok)
    await run(p)
    assert.deepEqual(p.errors, [])
  } finally {
    await p.close()
  }
}

type Input = 'checkbox' | 'radio' | 'switch'
const INPUTS: Input[] = ['checkbox', 'radio', 'switch']
const field = (id: string, input: Input, style?: Style, props: object = {}) =>
  ({
    ...node(id, 'field'),
    props: {
      name: 'name',
      label: id,
      post: id,
      input,
      ...(input === 'radio' ? { options: OPTS } : {}),
      ...props,
    },
    ...(style ? { style } : {}),
  }) as Node
const forms = (...fields: Node[]) => node('fm', 'form', fields)

const js = <T>(p: Page, expr: string) => p.evaluate<T>(expr)
const CTL = (name: string, nth = 0) =>
  `document.querySelectorAll('input[name=${name}]')[${nth}]`
/** The computed style of an element, or of its pseudo-element, as plain strings. */
const css = (p: Page, el: string, props: string[], pseudo = '') =>
  js<Record<string, string>>(
    p,
    `(() => { const c = getComputedStyle(${el}${pseudo ? `, '${pseudo}'` : ''}); return ${JSON.stringify(
      props,
    )}.reduce((o, k) => (o[k] = c[k], o), {}) })()`,
  )
const centre = async (p: Page, expr: string) =>
  JSON.parse(
    await js<string>(
      p,
      `(() => { const r = ${expr}.getBoundingClientRect(); return JSON.stringify([r.x + r.width / 2, r.y + r.height / 2]) })()`,
    ),
  ) as [number, number]
const click = async (p: Page, el: string) => {
  const [x, y] = await centre(p, el)
  await p.pointer(x, y, true)
}
/** The row of a tick field: its label, and a radio group's fieldset. */
const ROW = (name: string) =>
  `(${CTL(name)}.closest('fieldset') ?? ${CTL(name)}.closest('label'))`
const pause = (ms: number) => new Promise(r => setTimeout(r, ms))

const RING = (color: Color) => ({
  x: 0,
  y: 0,
  blur: 0,
  spread: 3,
  color,
})
/** A drawn control as shadcn would write it: its own box, a mark, a ring on focus. */
const drawn = (input: Input, more: Style = {}): Style => ({
  base: {
    ...(input === 'switch' ? {} : { appearance: 'none' as const }),
    border: { width: 1, color: '#336699' },
    radius: input === 'checkbox' ? 4 : 999,
    input:
      input === 'switch'
        ? { width: 32, height: 18 }
        : { width: 16, height: 16 },
    mark: { color: '#fafafa', size: input === 'switch' ? 14 : 10 },
  },
  checked: { bg: '#112233' },
  focus: { outline: 'none', shadow: RING('#ff000080') },
  darkFocus: { shadow: RING('#00ff0080') },
  ...more,
})

for (const scheme of ['light', 'dark'] as const)
  test(`a drawn checkbox, radio and switch paint their own box: the border, corners, size and fill are the control's, the row is bare, in ${scheme}`, async () => {
    const nodes = [
      forms(
        ...INPUTS.map(i => field(i, i, drawn(i, { dark: { bg: '#222222' } }))),
      ),
    ]
    await open(nodes, scheme, async p => {
      for (const input of INPUTS) {
        const c = await css(p, CTL(input), [
          'appearance',
          'borderTopWidth',
          'borderTopStyle',
          'borderTopColor',
          'borderTopLeftRadius',
          'width',
          'height',
          'backgroundColor',
        ])
        assert.equal(c.appearance, 'none', input)
        assert.deepEqual(
          [c.borderTopWidth, c.borderTopStyle, c.borderTopColor],
          ['1px', 'solid', 'rgb(51, 102, 153)'],
          input,
        )
        assert.equal(
          c.borderTopLeftRadius,
          input === 'checkbox' ? '4px' : '999px',
          input,
        )
        // the box is the size input sets, border-box
        assert.deepEqual(
          [c.width, c.height],
          input === 'switch' ? ['32px', '18px'] : ['16px', '16px'],
          input,
        )
        // dark paints over light: the dark layer's fill, the control's own
        if (input !== 'switch' || scheme === 'dark')
          assert.equal(
            c.backgroundColor,
            scheme === 'dark' ? 'rgb(34, 34, 34)' : 'rgba(0, 0, 0, 0)',
            input,
          )
        // the row has none of the paint: no border, no fill
        const row = await css(p, ROW(input), [
          'borderTopWidth',
          'backgroundColor',
        ])
        assert.deepEqual(
          row,
          { borderTopWidth: '0px', backgroundColor: 'rgba(0, 0, 0, 0)' },
          input,
        )
      }
    })
  })

for (const scheme of ['light', 'dark'] as const)
  test(`a drawn checkbox shows its check only when ticked, a radio its dot, and the mark is the colour and size the style sets, in ${scheme}`, async () => {
    const nodes = [
      forms(
        field('box', 'checkbox', drawn('checkbox')),
        field('rad', 'radio', drawn('radio')),
      ),
    ]
    await open(nodes, scheme, async p => {
      const MARK = ['visibility', 'width', 'height', 'backgroundColor']
      for (const [name, nth] of [
        ['box', 0],
        ['rad', 1],
      ] as const) {
        const off = await css(p, CTL(name, nth), MARK, '::before')
        assert.equal(off.visibility, 'hidden', `${name} unticked`)
        await click(p, CTL(name, nth))
        assert.equal(await js(p, `${CTL(name, nth)}.checked`), true)
        const on = await css(p, CTL(name, nth), MARK, '::before')
        assert.deepEqual(
          on,
          {
            visibility: 'visible',
            width: '10px',
            height: '10px',
            backgroundColor: 'rgb(250, 250, 250)',
          },
          `${name} ticked`,
        )
        // the checked layer's fill is on the control
        assert.equal(
          (await css(p, CTL(name, nth), ['backgroundColor'])).backgroundColor,
          'rgb(17, 34, 51)',
          name,
        )
      }
      // a check is a mask of a drawn shape, a dot is a circle
      const check = await css(p, CTL('box'), ['webkitMaskImage'], '::before')
      assert.match(check.webkitMaskImage!, /^url\("data:image\/svg\+xml,/)
      assert.equal(
        (await css(p, CTL('rad', 1), ['borderTopLeftRadius'], '::before'))
          .borderTopLeftRadius,
        '50%',
      )
      // the control is the centre of the box: the mark lies inside its edges
      const [bx, by] = await centre(p, CTL('box'))
      const r = JSON.parse(
        await js<string>(
          p,
          `JSON.stringify(${CTL('box')}.getBoundingClientRect())`,
        ),
      ) as { x: number; y: number; width: number; height: number }
      assert.ok(Math.abs(bx - (r.x + r.width / 2)) < 1 && by > r.y)
      // unticking hides it again
      await click(p, CTL('box'))
      assert.equal(
        (await css(p, CTL('box'), ['visibility'], '::before')).visibility,
        'hidden',
      )
    })
  })

for (const scheme of ['light', 'dark'] as const)
  test(`a bare drawn checkbox and radio show their box, and a ticked one shows it: the brand fill of a checkbox, the brand edge of a radio, in ${scheme}`, async () => {
    const bare = { base: { appearance: 'none' as const } }
    const nodes = [
      forms(field('box', 'checkbox', bare), field('rad', 'radio', bare)),
    ]
    await open(nodes, scheme, async p => {
      const brand = (await js<string>(
        p,
        `(() => { const s = document.createElement('i'); s.style.color = 'var(--s-brand)'; ${CTL('box')}.parentNode.append(s); const c = getComputedStyle(s).color; s.remove(); return c })()`,
      )) as string
      const PAINT = ['backgroundColor', 'borderTopColor', 'borderTopWidth']
      const CLEAR = 'rgba(0, 0, 0, 0)'
      for (const [name, nth] of [
        ['box', 0],
        ['rad', 1],
      ] as const) {
        const off = await css(p, CTL(name, nth), PAINT)
        // unticked: an edge that shows against the page, no fill
        assert.equal(off.borderTopWidth, '1px', `${name} unticked`)
        assert.notEqual(off.borderTopColor, CLEAR, `${name} unticked edge`)
        assert.notEqual(off.borderTopColor, brand, `${name} unticked edge`)
        assert.equal(off.backgroundColor, CLEAR, `${name} unticked fill`)
        await click(p, CTL(name, nth))
        assert.equal(await js(p, `${CTL(name, nth)}.checked`), true)
        const on = await css(p, CTL(name, nth), PAINT)
        assert.equal(on.borderTopColor, brand, `${name} ticked edge`)
        // a checkbox fills; a radio's brand dot is its fill
        assert.equal(
          on.backgroundColor,
          name === 'box' ? brand : CLEAR,
          `${name} ticked fill`,
        )
        const dot = await css(p, CTL(name, nth), ['visibility'], '::before')
        assert.equal(dot.visibility, 'visible', `${name} mark`)
      }
    })
  })

for (const scheme of ['light', 'dark'] as const)
  test(`a switch with no style is a track with a thumb that moves to the far end when ticked, in ${scheme}`, async () => {
    await open([forms(field('sw', 'switch'))], scheme, async p => {
      const read = async () => {
        const track = JSON.parse(
          await js<string>(
            p,
            `(() => { const r = ${CTL('sw')}.getBoundingClientRect(), c = getComputedStyle(${CTL('sw')}); return JSON.stringify({ w: r.width, h: r.height, role: ${CTL('sw')}.getAttribute('role'), pad: parseFloat(c.paddingLeft), edge: parseFloat(c.borderLeftWidth), radius: c.borderTopLeftRadius }) })()`,
          ),
        ) as {
          w: number
          h: number
          role: string
          pad: number
          edge: number
          radius: string
        }
        const t = await css(
          p,
          CTL('sw'),
          ['width', 'height', 'marginLeft', 'borderTopLeftRadius'],
          '::before',
        )
        return { track, thumb: t }
      }
      const off = await read()
      assert.equal(off.track.role, 'switch')
      assert.equal(off.track.radius, '999px')
      // the track is wider than tall, and the thumb is round, inside it
      assert.ok(off.track.w > off.track.h * 1.5, JSON.stringify(off.track))
      assert.equal(off.thumb.borderTopLeftRadius, '50%')
      assert.equal(parseFloat(off.thumb.marginLeft!), 0)
      const size = parseFloat(off.thumb.width!)
      assert.ok(size > 0 && size < off.track.h)
      await click(p, CTL('sw'))
      const on = await read()
      // the thumb sits at the end: the content width less its own
      const content = off.track.w - 2 * off.track.edge - 2 * off.track.pad
      assert.ok(
        Math.abs(parseFloat(on.thumb.marginLeft!) - (content - size)) < 1.01,
        `${on.thumb.marginLeft} for ${content} and ${size}`,
      )
      // a switch is ticked and reports it as a checkbox does
      assert.equal(await js(p, `${CTL('sw')}.checked`), true)
      // ticked, the track is the brand colour; unticked it is not
      const on2 = (await css(p, CTL('sw'), ['backgroundColor'])).backgroundColor
      await click(p, CTL('sw'))
      const off2 = (await css(p, CTL('sw'), ['backgroundColor']))
        .backgroundColor
      assert.notEqual(on2, off2)
    })
  })

const SLIDE = drawn('switch', {
  base: {
    border: { width: 1, color: '#336699' },
    input: { width: 40, height: 22 },
    mark: { size: 16 },
    transition: { what: 'all', ms: 400, ease: 'linear' },
  },
})
const thumb = async (p: Page) =>
  parseFloat((await css(p, CTL('sw'), ['marginLeft'], '::before')).marginLeft!)

for (const scheme of ['light', 'dark'] as const)
  test(`a switch's thumb slides over the transition's time in ${scheme}, and moves at once for a visitor who asked for less motion`, async () => {
    const nodes = [forms(field('sw', 'switch', SLIDE))]
    await open(nodes, scheme, async p => {
      const t = await css(
        p,
        CTL('sw'),
        ['transitionDuration', 'transitionProperty'],
        '::before',
      )
      assert.equal(t.transitionDuration, '0.4s')
      assert.match(t.transitionProperty!, /margin-inline-start|all/)
      const start = await thumb(p)
      await click(p, CTL('sw'))
      await pause(150)
      const mid = await thumb(p)
      await pause(600)
      const end = await thumb(p)
      assert.ok(start < mid && mid < end, `${start} ${mid} ${end}`)
      // the end: content width 40 - 2 edge - 2 padding, less the 16 px thumb
      assert.ok(Math.abs(end - 20) < 1.01, String(end))
    })
    // reduced motion: the rule is not written for it, so the thumb does not travel
    await open(
      nodes,
      scheme,
      async p => {
        const t = await css(p, CTL('sw'), ['transitionDuration'], '::before')
        assert.equal(t.transitionDuration, '0s')
        await click(p, CTL('sw'))
        // read at once, a frame later: it is already at the end
        await pause(40)
        assert.ok(
          Math.abs((await thumb(p)) - 20) < 1.01,
          String(await thumb(p)),
        )
      },
      true,
    )
  })

/** The elements of a tick field the compiler could write a focus mark on, with what each draws. */
const marks = (p: Page, input: Input, name: string) =>
  js<Record<string, string>>(
    p,
    `(() => {
      const c = ${CTL(name)}
      const mark = e => getComputedStyle(e).boxShadow
      return { focused: String(document.activeElement === c && c.matches(':focus-visible')),
        outline: getComputedStyle(c).outlineStyle,
        control: mark(c),
        row: mark(c.closest('label')),
        group: mark(c.closest('fieldset') ?? c.closest('form')) }
    })()`,
  )

for (const scheme of ['light', 'dark'] as const)
  test(`the focus mark of a drawn checkbox, radio and switch is one ring on the control itself, in ${scheme}`, async () => {
    const nodes = [
      forms(
        ...INPUTS.map(i => field(i, i, drawn(i, { dark: { bg: '#222222' } }))),
      ),
    ]
    await open(nodes, scheme, async p => {
      const want =
        scheme === 'dark'
          ? 'rgba(0, 255, 0, 0.5) 0px 0px 0px 3px'
          : 'rgba(255, 0, 0, 0.5) 0px 0px 0px 3px'
      const seen = new Map<Input, Record<string, string>>()
      for (let i = 0; i < 12 && seen.size < INPUTS.length; i++) {
        await p.tab()
        const name = await js<string>(p, `document.activeElement.name`)
        if (!INPUTS.includes(name as Input)) continue
        seen.set(name as Input, await marks(p, name as Input, name))
      }
      for (const input of INPUTS) {
        const m = seen.get(input)
        assert.ok(m, `${input} took focus: ${[...seen.keys()]}`)
        assert.equal(m.focused, 'true', input)
        assert.equal(m.outline, 'none', input)
        // exactly one mark, on the element that has focus
        assert.equal(m.control, want, input)
        assert.equal(m.row, 'none', `${input} row`)
        assert.equal(m.group, 'none', `${input} group`)
      }
    })
  })

for (const scheme of ['light', 'dark'] as const)
  test(`a disabled drawn control shows the disabled layer's fill and mark, takes no click, and keeps its opacity on the row, in ${scheme}`, async () => {
    const off = (i: Input) =>
      field(
        `d${i}`,
        i,
        drawn(i, {
          checked: { bg: '#112233' },
          dark: { bg: '#222222' },
          disabled: {
            opacity: 0.5,
            bg: '#ff00ff',
            mark: { color: '#00ffff' },
          },
        }),
        {
          disabled: true,
          ...(i === 'radio' ? { value: 'a' } : { checked: true }),
        },
      )
    await open([forms(...INPUTS.map(off))], scheme, async p => {
      for (const input of INPUTS) {
        const name = `d${input}`
        const c = await css(p, CTL(name), ['backgroundColor'])
        // the layer written after the states and the dark scheme wins in both
        assert.equal(c.backgroundColor, 'rgb(255, 0, 255)', name)
        const m = await css(
          p,
          CTL(name),
          ['visibility', 'backgroundColor'],
          '::before',
        )
        assert.deepEqual(
          m,
          { visibility: 'visible', backgroundColor: 'rgb(0, 255, 255)' },
          name,
        )
        const row = await css(p, ROW(name), ['opacity'])
        assert.equal(row.opacity, '0.5', name)
        const before = await js<boolean>(p, `${CTL(name)}.checked`)
        await click(p, CTL(name))
        assert.equal(await js(p, `${CTL(name)}.checked`), before, name)
      }
    })
  })

test('the focus mark of a drawn control is the dark ring after a real switch to dark, with the page already loaded', async () => {
  const nodes = [
    forms(
      ...INPUTS.map(i => field(i, i, drawn(i, { dark: { bg: '#222222' } }))),
    ),
  ]
  await open(nodes, 'light', async p => {
    const readAll = async () => {
      const seen = new Map<string, Record<string, string>>()
      await js(p, `document.activeElement.blur()`)
      for (let i = 0; i < 12 && seen.size < INPUTS.length; i++) {
        await p.tab()
        const name = await js<string>(p, `document.activeElement.name`)
        if (INPUTS.includes(name as Input))
          seen.set(name, await marks(p, name as Input, name))
      }
      return seen
    }
    const check = (seen: Map<string, Record<string, string>>, want: string) => {
      for (const input of INPUTS) {
        const m = seen.get(input)
        assert.ok(m, `${input} took focus`)
        assert.equal(m.outline, 'none', input)
        assert.equal(m.control, want, input)
        assert.equal(m.row, 'none', input)
        assert.equal(m.group, 'none', input)
      }
    }
    check(await readAll(), 'rgba(255, 0, 0, 0.5) 0px 0px 0px 3px')
    // the same page, the scheme changed under it
    await p.setScheme('dark')
    check(await readAll(), 'rgba(0, 255, 0, 0.5) 0px 0px 0px 3px')
    await p.setScheme('light')
    check(await readAll(), 'rgba(255, 0, 0, 0.5) 0px 0px 0px 3px')
  })
})

for (const scheme of ['light', 'dark'] as const)
  test(`a drawn control's hover layer sets the size of its mark and darkHover its colour, under the pointer, in ${scheme}`, async () => {
    const style = drawn('checkbox', {
      hover: { mark: { size: 12 } },
      darkHover: { mark: { color: '#00ff00' } },
      checked: { bg: '#112233' },
    })
    await open([forms(field('box', 'checkbox', style))], scheme, async p => {
      await click(p, CTL('box'))
      const [x, y] = await centre(p, CTL('box'))
      await p.pointer(x + 30, y + 30)
      const rest = await css(
        p,
        CTL('box'),
        ['width', 'backgroundColor'],
        '::before',
      )
      assert.deepEqual(rest, {
        width: '10px',
        backgroundColor: 'rgb(250, 250, 250)',
      })
      await p.pointer(x, y)
      let hovered: Record<string, string> = rest
      for (let i = 0; i < 50 && hovered.width === '10px'; i++) {
        await pause(40)
        hovered = await css(
          p,
          CTL('box'),
          ['width', 'backgroundColor'],
          '::before',
        )
      }
      assert.deepEqual(hovered, {
        width: '12px',
        backgroundColor:
          scheme === 'dark' ? 'rgb(0, 255, 0)' : 'rgb(250, 250, 250)',
      })
    })
  })

/** The contrast of what a ticked control shows against its own fill: the `::before` and the control. */
const markContrast = (p: Page, el: string) =>
  js<number>(
    p,
    `(() => {
      const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
      // what is seen: the colours laid over the page's own in order
      const over = (...colours) => { c.clearRect(0, 0, 1, 1); for (const x of colours) { c.fillStyle = x; c.fillRect(0, 0, 1, 1) } return [...c.getImageData(0, 0, 1, 1).data].slice(0, 3) }
      const lum = v => { const [r, g, b] = v.map(x => (x /= 255) <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
      const page = getComputedStyle(document.querySelector('.s-site')).backgroundColor
      const fill = getComputedStyle(${el}).backgroundColor, mark = getComputedStyle(${el}, '::before').backgroundColor
      const [a, b] = [lum(over(page, fill)), lum(over(page, fill, mark))].sort((x, y) => y - x)
      return (a + 0.05) / (b + 0.05)
    })()`,
  )

for (const scheme of ['light', 'dark'] as const)
  test(`a ticked checkbox, radio and switch with a fill of its own shows its mark, whatever the fill, in ${scheme}`, async () => {
    const looks: Record<string, Style> = {
      bg: { base: { bg: 'bg' } },
      brand: { base: { bg: 'brand' } },
      ink: { base: { bg: 'ink' } },
      line: { base: { bg: 'line' } },
      accent: { base: { bg: 'accentSoft' } },
      white: { base: { bg: '#ffffff' } },
      black: { base: { bg: '#000000' } },
      faint: { base: { bg: '#ffffff26' } },
      // a dark fill hides the checked one, so the mark has to show on it
      darkfill: {
        base: { bg: 'line' },
        checked: { bg: 'brand' },
        dark: { bg: 'bg' },
      },
      checked: { base: { bg: 'brand' }, checked: { bg: 'bg' } },
    }
    for (const [name, look] of Object.entries(looks)) {
      const nodes = [
        forms(
          ...INPUTS.map(i =>
            field(
              i,
              i,
              {
                ...look,
                base: {
                  ...(i === 'switch' ? {} : { appearance: 'none' as const }),
                  ...look.base,
                },
              },
              i === 'radio' ? { value: 'a' } : { checked: true },
            ),
          ),
        ),
      ]
      await open(nodes, scheme, async p => {
        for (const input of INPUTS) {
          const got = await markContrast(p, CTL(input))
          assert.ok(got >= 3, `${name} ${input}: ${got}`)
        }
      })
    }
  })

test('an authored mark colour wins over the default one, in base, checked and dark', async () => {
  const style = (more: Style): Style => ({
    ...more,
    base: { appearance: 'none', bg: 'bg', ...more.base },
  })
  for (const [scheme, look] of [
    ['light', { base: { mark: { color: '#fefefe' } } }],
    ['light', { checked: { mark: { color: '#fefefe' } } }],
    ['dark', { dark: { mark: { color: '#fefefe' } } }],
    ['dark', { base: { mark: { color: '#fefefe' } }, dark: { bg: 'ink' } }],
  ] as [Scheme, Style][])
    await open(
      [forms(field('checkbox', 'checkbox', style(look), { checked: true }))],
      scheme,
      async p =>
        assert.deepEqual(
          await css(p, CTL('checkbox'), ['backgroundColor'], '::before'),
          { backgroundColor: 'rgb(254, 254, 254)' },
        ),
    )
})

test('an authored mark colour of any layer wins over the one chosen for a fill: hover, focus, checked, dark, a dark state, a width, a when and an atWidth', async () => {
  const mine = { mark: { color: '#00ff00' as const } }
  const layers: [string, Style, Scheme[]][] = [
    ['base', { base: mine }, ['light', 'dark']],
    ['hover', { hover: mine }, ['light', 'dark']],
    ['focus', { focus: mine }, ['light', 'dark']],
    ['checked', { checked: mine }, ['light', 'dark']],
    ['dark', { dark: mine }, ['dark']],
    ['darkHover', { darkHover: mine }, ['dark']],
    ['darkFocus', { darkFocus: mine }, ['dark']],
    ['phone', { phone: mine }, ['light', 'dark']],
    ['md', { md: mine }, ['light', 'dark']],
    [
      'when',
      { when: [{ state: 's', is: 'on', decl: mine }] },
      ['light', 'dark'],
    ],
    ['atWidth', { atWidth: [{ min: 200, decl: mine }] }, ['light', 'dark']],
  ]
  // each brings a mark chosen on the base, the checked and the dark fill in turn
  const fills: Style[] = [
    { base: { bg: 'bg' } },
    { checked: { bg: 'bg' } },
    { checked: { bg: 'brand' }, dark: { bg: 'bg' } },
  ]
  for (const [name, layer, schemes] of layers)
    for (const fill of fills)
      for (const scheme of schemes) {
        const style = {
          ...fill,
          ...layer,
          base: { appearance: 'none' as const, ...fill.base, ...layer.base },
          ...(fill.checked || layer.checked
            ? { checked: { ...fill.checked, ...layer.checked } }
            : {}),
          ...(fill.dark || layer.dark
            ? { dark: { ...fill.dark, ...layer.dark } }
            : {}),
        }
        const nodes: Node[] = [
          {
            ...node('q', 'column', [
              forms(field('checkbox', 'checkbox', style, { checked: true })),
            ]),
            style: { base: { queryWidth: true } },
            state: [{ name: 's', values: 'on-off', initial: 'on' }],
          },
        ]
        await open(nodes, scheme, async p => {
          if (name === 'phone' || name === 'md') await p.setViewport(500, 900)
          if (/hover/i.test(name)) {
            const [x, y] = await centre(p, CTL('checkbox'))
            await p.pointer(x, y)
          }
          if (/focus/i.test(name)) await p.tab()
          const { backgroundColor } = await css(
            p,
            CTL('checkbox'),
            ['backgroundColor'],
            '::before',
          )
          assert.equal(
            backgroundColor,
            'rgb(0, 255, 0)',
            `${name} ${scheme} ${JSON.stringify(fill)}`,
          )
        })
      }
})

for (const scheme of ['light', 'dark'] as const)
  test(`the mark shows on a fill that a when entry sets, and is its own again where it shows, in ${scheme}`, async () => {
    const entries: Record<string, [Style, NonNullable<Style['when']>[0][]]> = {
      decl: [{}, [{ state: 's', is: 'on', decl: { bg: 'bg' } }]],
      brand: [{}, [{ state: 's', is: 'on', decl: { bg: 'brand' } }]],
      dark: [{}, [{ state: 's', is: 'on', decl: {}, dark: { bg: 'brand' } }]],
      both: [
        {},
        [
          {
            state: 's',
            is: 'on',
            decl: { bg: 'ink' },
            dark: { bg: 'bg' },
          },
        ],
      ],
      over: [
        { base: { bg: 'bg' }, dark: { bg: 'bg' } },
        [{ state: 's', is: 'on', decl: { bg: 'brand' } }],
      ],
      later: [
        {},
        [
          { state: 's', is: 'on', decl: { bg: 'bg' } },
          { state: 's', is: 'on', decl: { bg: 'brand' } },
        ],
      ],
    }
    for (const [name, [look, when]] of Object.entries(entries)) {
      const nodes: Node[] = [
        {
          ...node('q', 'column', [
            forms(
              ...INPUTS.map(i =>
                field(
                  i,
                  i,
                  {
                    ...look,
                    base: {
                      ...(i === 'switch'
                        ? {}
                        : { appearance: 'none' as const }),
                      ...look.base,
                    },
                    when,
                  },
                  i === 'radio' ? { value: 'a' } : { checked: true },
                ),
              ),
            ),
          ]),
          state: [{ name: 's', values: 'on-off', initial: 'on' }],
        },
      ]
      await open(nodes, scheme, async p => {
        for (const input of INPUTS) {
          const got = await markContrast(p, CTL(input))
          assert.ok(got >= 3, `${name} ${input}: ${got}`)
        }
      })
    }
  })

test('an authored mark colour wins over the one chosen for the fill of an entry', async () => {
  const mine = { mark: { color: '#00ff00' as const } }
  for (const layer of [
    { base: mine },
    { hover: mine },
    { checked: mine },
    { phone: mine },
  ] as Style[]) {
    const style: Style = {
      ...layer,
      base: { appearance: 'none', ...layer.base },
      when: [{ state: 's', is: 'on', decl: { bg: 'bg' } }],
    }
    const nodes: Node[] = [
      {
        ...node('q', 'column', [
          forms(field('checkbox', 'checkbox', style, { checked: true })),
        ]),
        state: [{ name: 's', values: 'on-off', initial: 'on' }],
      },
    ]
    await open(nodes, 'light', async p => {
      if (layer.phone) await p.setViewport(390, 900)
      const [x, y] = await centre(p, CTL('checkbox'))
      if (layer.hover) await p.pointer(x, y)
      assert.equal(
        (await css(p, CTL('checkbox'), ['backgroundColor'], '::before'))
          .backgroundColor,
        'rgb(0, 255, 0)',
        JSON.stringify(layer),
      )
    })
  }
})
