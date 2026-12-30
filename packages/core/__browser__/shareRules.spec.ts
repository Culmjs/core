// Task 1.33: rules of one body share a selector list; beta.11: a published page's text is made shorter. Every element of each page computes the same style with both on and off, in light and dark, at every width layer, at rest and with every state on.
import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import {
  compilePage,
  type CompileOptions,
  type Node,
  type SiteDocument,
} from '../src/index.ts'
import { sharing } from '../src/compile/shareRules.ts'
import { shortening } from '../src/compile/shortCss.ts'
import { node, sampleRegistry, siteWith, text } from '../__tests__/kit.ts'
import { FIXTURES } from '../__tests__/compile/fixtures.ts'
import { baselineDoc } from '../__tests__/style/tickBaseline.ts'
import { openBrowser, type Browser } from '../../tools/src/measure/browser.ts'
import { firstDifference, looks } from './sameStyles.ts'

let browser: Browser
before(async () => {
  const b = await openBrowser()
  assert.ok(b.ok, JSON.stringify(b))
  browser = b.browser
})
after(() => browser?.close())

const registry = sampleRegistry()
const RING = { x: 0, y: 0, blur: 0, spread: 3, color: '#3b82f680' }
// three sizes of one button: every layer but the base is the same, as the kit's variants and sizes are
const button = (id: string, padding: number): Node => ({
  ...node(id, 'button'),
  props: { label: id },
  style: {
    base: {
      padding,
      bg: 'brand',
      color: 'bg',
      transition: { what: 'colour', ms: 150, ease: 'smooth' },
    },
    hover: { bg: 'ink' },
    focus: { shadow: [RING] },
    dark: { bg: 'ink', color: 'bg' },
    darkHover: { bg: 'brand' },
    tablet: { padding: 6 },
    md: { width: 'fill' },
    sm: { padding: 2 },
    phone: { width: 'fill' },
  } as Node['style'],
})
const field = (id: string, input: string, pad: number): Node =>
  ({
    ...node(id, 'field'),
    props: { name: 'name', label: id, post: id, input },
    style: {
      base: { padding: pad, bg: 'bg', border: { width: 1, color: 'line' } },
      hover: { bg: 'muted' },
      focus: { shadow: [RING], borderColor: 'brand' },
      invalid: { borderColor: '#cc0000' },
      dark: { bg: 'ink' },
      phone: { padding: 4 },
    },
  }) as Node
const details = (id: string, pad: number): Node =>
  ({
    ...node(id, 'details'),
    props: { summary: `More ${id}` },
    style: {
      base: { padding: pad, border: { width: 1, color: 'line' } },
      hover: { bg: 'muted' },
      open: { bg: 'muted' },
      focus: { summary: { shadow: [RING] } },
      phone: { padding: 4 },
    },
  }) as Node
const kit = (dark: 'auto' | 'dark' | 'light'): SiteDocument => {
  const doc = siteWith([
    button('b1', 8),
    button('b2', 12),
    button('b3', 16),
    node('fm', 'form', [
      field('f1', 'text', 6),
      field('f2', 'email', 8),
      field('f3', 'checkbox', 4),
    ]),
    details('d1', 8),
    details('d2', 12),
  ])
  doc.look = { ...doc.look, dark }
  return doc
}

// the new forms together, each on blocks that differ in their base only, so the rules of the other layers share
const off = (id: string, kind: 'text' | 'box' | 'button', n: number): Node =>
  ({
    ...(kind === 'box'
      ? node(id, 'box', [text(`${id}t`, id)])
      : kind === 'text'
        ? text(id, id)
        : node(id, 'button')),
    props: {
      ...(kind === 'text' && { runs: [{ text: id }] }),
      ...(kind === 'button' && { label: id }),
      disabled: true,
    },
    style: {
      base: { padding: n, maxWidth: { fillLess: n } },
      hover: { bg: 'muted' },
      dark: { bg: 'ink', color: 'bg' },
      disabled: { opacity: 0.5, bg: 'line' },
      tablet: { maxWidth: 'none' },
      phone: { maxWidth: { fillLess: 32 }, maxHeight: 'none' },
    },
  }) as Node
const shimmer = (id: string, size: number): Node =>
  text(id, 'Uploading report.pdf', {
    style: { base: { size, animate: 'shimmer', color: 'ink' } },
  })
const accordion = (id: string, pad: number): Node =>
  ({
    ...node(id, 'details'),
    props: {
      summary: `More ${id}`,
      marker: 'none',
      summaryIcon: { name: 'chevron-down', size: 16, turn: true },
      markerMs: 200,
    },
    style: {
      base: {
        padding: pad,
        maxWidth: { fillLess: pad },
        maxHeight: 'none',
        summary: {
          gap: 16,
          transition: { what: 'all', ms: 150, ease: 'ease' },
        },
      },
      hover: { summary: { underline: true } },
      phone: { summary: { gap: 8 } },
    },
  }) as Node
// a drawn range, its thumb and its layers; two that differ in their base only
const range = (id: string, height: number, more: object = {}): Node =>
  ({
    ...node(id, 'field'),
    props: { name: 'name', label: id, post: id, input: 'range', ...more },
    style: {
      base: {
        appearance: 'none',
        bg: 'muted',
        radius: 8,
        input: { height },
        mark: { color: 'brand', size: 16 },
      },
      hover: { bg: 'line', mark: { color: 'ink' } },
      focus: { shadow: [RING] },
      dark: { bg: 'ink', mark: { color: 'bg' } },
      disabled: { opacity: 0.5 },
      phone: { input: { height: 12 } },
    },
  }) as Node
// a tab list with a disabled tab, its tabs and its panels
const tabSet = (id: string, pad: number): Node =>
  ({
    ...node(id, 'column', [
      {
        ...node(
          `${id}l`,
          'row',
          ['a', 'b', 'c'].map(
            v =>
              ({
                ...node(`${id}${v}`, 'button'),
                props: { label: v, tabs: 'tab', disabled: v === 'c' },
                on: [{ on: 'click', do: { set: `${id}s`, to: v } }],
                style: {
                  base: { padding: v === 'a' ? pad : pad + 2, bg: 'bg' },
                  hover: { bg: 'muted' },
                  focus: { shadow: [RING] },
                  dark: { bg: 'ink', color: 'bg' },
                  disabled: { opacity: 0.5 },
                  phone: { width: 'fill' },
                  when: [{ state: `${id}s`, is: v, decl: { bg: 'brand' } }],
                },
              }) as Node,
          ),
        ),
        props: { tabs: 'list' },
        style: { base: { gap: pad }, phone: { gap: 2 } },
      },
      ...['a', 'b', 'c'].map(
        v =>
          ({
            ...node(`${id}p${v}`, 'box', [text(`${id}w${v}`, v)]),
            props: { tabs: 'panel' },
            style: {
              base: { hidden: true, padding: pad },
              phone: { padding: 4 },
              when: [{ state: `${id}s`, is: v, decl: { hidden: false } }],
            },
          }) as Node,
      ),
    ]),
    state: [{ name: `${id}s`, values: ['a', 'b', 'c'], initial: 'a' }],
  }) as Node
const controls = (): Node[] => [
  node('rf', 'form', [
    range('r1', 6),
    range('r2', 8, { min: 10, max: 20, step: 5, value: 15 }),
    range('r3', 10, { disabled: true }),
  ]),
  tabSet('t', 8),
  tabSet('u', 12),
]
const forms = (dark: 'auto' | 'dark', more: Node[] = []): SiteDocument => {
  const doc = siteWith([
    ...(['text', 'box', 'button'] as const).flatMap(k => [
      off(`${k}1`, k, 8),
      off(`${k}2`, k, 12),
    ]),
    shimmer('s1', 14),
    shimmer('s2', 20),
    accordion('a1', 8),
    accordion('a2', 12),
    ...more,
  ])
  doc.look = { ...doc.look, dark }
  return doc
}

const twice = (doc: SiteDocument, o: CompileOptions) => {
  sharing.on = shortening.on = false
  const off = compilePage(doc, 'home', o)
  sharing.on = shortening.on = true
  const on = compilePage(doc, 'home', o)
  assert.ok(off.ok && on.ok, JSON.stringify([off.problems, on.problems]))
  return { off, on }
}
const noStyle = (html: string) =>
  html.replace(/<style[^>]*>[\s\S]*?<\/style>/g, '<style></style>')

async function same(
  doc: SiteDocument,
  o: CompileOptions,
  shares: boolean,
  as: (html: string) => string = h => h,
) {
  const { off, on } = twice(doc, o)
  // the names of the font lists are no style of their own: the page without them gets them too
  const names = /\.s-site\{--s-f0:[^}]*\}/.exec(on.css)?.[0]
  if (names) off.html = off.html.replace('</style>', () => `${names}</style>`)
  off.html = as(off.html)
  on.html = as(on.html)
  assert.equal(noStyle(on.html), noStyle(off.html), 'the markup is as before')
  if (shares) assert.ok(on.css.length < off.css.length, 'some rules share')
  const a = await looks(browser, off.html, off.assets)
  const b = await looks(browser, on.html, on.assets)
  assert.equal(b.length, a.length)
  for (let i = 0; i < a.length; i++) {
    const at = a[i]!.hashes.findIndex((h, j) => h !== b[i]!.hashes[j])
    if (at >= 0 || a[i]!.hashes.length !== b[i]!.hashes.length)
      assert.fail(
        await firstDifference(
          browser,
          [
            { html: off.html, assets: off.assets },
            { html: on.html, assets: on.assets },
          ],
          a[i]!.key,
          Math.max(at, 0),
        ),
      )
  }
  return b
}

test('the kit-shaped page (three button sizes, three fields, two details) computes the same styles with rules shared, on a site that follows the system', async () => {
  const read = await same(kit('auto'), { registry }, true)
  // the pass with every state on reads other values than the pass at rest: the states were on
  const rest = read.find(r => r.key === 'light 1280px at rest')!
  const all = read.find(r => r.key === 'light 1280px every state on')!
  assert.notDeepEqual(rest.hashes, all.hashes)
})

test('the kit-shaped page on a dark site computes the same styles with rules shared', async () => {
  await same(kit('dark'), { registry }, true)
})

test('a page of one light scheme, one with a scheme button, and one with font lists named compute the same styles with the text made shorter', async () => {
  const light = kit('auto')
  light.look = { ...light.look, dark: 'light' }
  await same(light, { registry }, true)
  assert.doesNotMatch(twice(light, { registry }).on.css, /s-scheme-/)

  const fixed = kit('dark')
  assert.doesNotMatch(
    twice(fixed, { registry }).on.css,
    /s-scheme-auto|prefers-color-scheme/,
  )
  // the reader presses for a page that has a button: its class follows the scheme, so each scheme's rules are read
  for (const dark of ['auto', 'dark', 'light'] as const) {
    const doc = kit(dark)
    doc.pages[0]!.root.children!.push({
      ...node('sw', 'button'),
      props: { label: 'Scheme' },
      on: [{ on: 'click', do: { scheme: 'toggle' } }],
    } as Node)
    const { css } = twice(doc, { registry }).on
    assert.match(css, /s-scheme-dark/)
    assert.match(css, /s-scheme-auto/)
    await same(doc, { registry }, true)
  }

  const faces = siteWith(
    ['a', 'b', 'c', 'd'].map(id =>
      text(id, id, {
        style: {
          base: { font: 'cat:inter', size: 14 + id.charCodeAt(0) - 97 },
        },
      }),
    ),
  )
  faces.fonts = [...faces.fonts, 'cat:inter']
  assert.match(twice(faces, { registry }).on.css, /font-family:var\(--s-f0\)/)
  await same(faces, { registry }, true)
})

test('the kit-shaped page in the editor computes the same styles with rules shared', async () => {
  await same(kit('auto'), { registry, mode: 'edit' }, true)
})

test('a page of the fills-less and none maxima, a shimmer, a summary gap, transition and icon, and the disabled layer computes the same styles with rules shared', async () => {
  for (const dark of ['auto', 'dark'] as const)
    await same(forms(dark), { registry }, true)
  const { css } = twice(forms('auto'), { registry }).on
  for (const want of [
    /max-width:calc\(100% - 8px\)/,
    /max-width:none/,
    /oklch\(from currentColor/,
    /(?:\.\w+:where\(\[data-off\]\),?){2,}\{/,
    /(?:\.\w+:where\(:disabled\),?){2}\{/,
    /\.\w+>summary,[^{}]*\.\w+>summary\{gap:8px\}/,
    /margin-top:max\(0px,calc\(\(1lh - 16px\) \/ 2\)\)/,
  ])
    assert.match(css, want)
})

test('the same page with ranges and tab lists computes the same styles with rules shared', async () => {
  for (const dark of ['auto', 'dark'] as const)
    await same(forms(dark, controls()), { registry }, true)
  const { css, html } = twice(forms('auto', controls()), { registry }).on
  assert.equal(html.match(/<input[^>]* type="range"/g)?.length, 3)
  assert.equal(html.match(/role="tablist"/g)?.length, 2)
  for (const want of [
    // the thumb's rules stay apart by vendor
    /::-webkit-slider-thumb/,
    /::-moz-range-thumb/,
    // the tabs share their hover, which leaves out the page's disabled button
    /(?:\.\w+:where\(:hover:not\(:disabled\)\),?){4,}\{/,
  ])
    assert.match(css, want)
  assert.doesNotMatch(css, /-webkit-slider-thumb[^{}]*-moz-range-thumb/)
})

test('fields of every input type in every layer (the states page) compute the same styles with rules shared, with and without centreMaxWidth', async () => {
  for (const centre of [false, true])
    await same(baselineDoc(centre), { registry }, true)
})

// details and dialogs with one `opening`, each of another class
const slide = { what: 'all', ms: 200, ease: 'out', opening: true } as const
const sliding = (
  id: string,
  pad: number,
  more: object = {},
  kids: Node[] = [],
) =>
  ({
    ...node(id, 'details', [text(`${id}t`, `Words of ${id}`), ...kids]),
    props: { summary: `More ${id}` },
    style: { base: { padding: pad, transition: slide }, ...more },
  }) as Node
const fading = (id: string, pad: number): Node[] => [
  {
    ...node(`o${id}`, 'button'),
    props: { label: `Open ${id}`, opens: id, command: 'show-modal' },
  } as Node,
  {
    ...node(id, 'box', [
      text(`${id}h`, id, { props: { level: 'h2', runs: [{ text: id }] } }),
    ]),
    props: { layer: 'dialog' },
    style: {
      base: { opacity: 0, padding: pad, transition: slide },
      open: { opacity: 1 },
    },
  } as Node,
]
const own = { what: 'opacity', ms: 90, ease: 'linear' } as const
const slides = siteWith([
  sliding('s1', 4),
  sliding('s2', 8, { hover: { transition: own } }),
  sliding('s3', 12, { tablet: { padding: 2 }, phone: { transition: own } }, [
    sliding('s4', 16),
  ]),
  sliding('s5', 20, { open: { bg: 'muted' } }),
  ...fading('g1', 4),
  ...fading('g2', 8),
])
/** The page as a browser with no `interpolate-size` (Safari, Firefox) or no `overlay` reads it. */
const without = (html: string) =>
  html
    .replaceAll('(interpolate-size:allow-keywords)', '(no-such:x)')
    .replaceAll('(overlay:auto)', '(no-such:x)')
/** The page with each slide and fade standing half-way: a very long transition that began half its length ago. */
const halfWay = (html: string) =>
  html
    .replaceAll(
      '200ms cubic-bezier(0,0,0.2,1) 0ms',
      '2000000ms linear -1000000ms',
    )
    .replaceAll(
      'transition-duration:200ms;transition-timing-function:cubic-bezier(0,0,0.2,1);transition-delay:0ms',
      'transition-duration:2000000ms;transition-timing-function:linear;transition-delay:-1000000ms',
    )
    .replaceAll(' 200ms', ' 2000000ms')
    .replaceAll(',200ms', ',2000000ms')

test('details and dialogs of several classes with one opening write its rules once and compute the same styles, with interpolate-size and without', async () => {
  // Chrome lists no animation for a `::details-content` transition, so the reader cannot finish one: the slide takes no time here
  const still = (html: string) =>
    html.replace(
      /(height|content-visibility|grid-template-rows|discrete) 200ms/g,
      '$1 0ms',
    )
  for (const as of [still, (h: string) => still(without(h))])
    await same(slides, { registry }, true, as)
})

test('half-way, open and under reduced motion the shared slide and fade draw what the separate ones do', async () => {
  const { off, on } = twice(slides, { registry })
  const read = async (html: string, reduced: boolean) => {
    const p = await browser.newPage()
    try {
      await p.answer(async u =>
        u === 'https://site.culm.invalid/'
          ? { type: 'text/html', body: html }
          : { type: 'text/plain', body: '' },
      )
      await p.setReducedMotion(reduced)
      await p.setViewport(1280, 900)
      assert.ok((await p.goto('https://site.culm.invalid/', 15000)).ok)
      return await p.evaluate<{
        open: number[]
        closing: number[]
        fade: string[]
      }>(`(async () => {
        const all = [...document.querySelectorAll('details')]
        const wait = () => new Promise(r => setTimeout(r, 120))
        const h = () => all.map(d => Math.round(d.getBoundingClientRect().height * 10) / 10)
        const out = { shut: h() }
        all.forEach(d => { d.open = true })
        await wait()
        out.open = h()
        all.forEach(d => { d.open = false })
        await wait()
        out.closing = h()
        out.fade = []
        for (const d of document.querySelectorAll('dialog')) {
          d.showModal()
          await wait()
          out.fade.push((+getComputedStyle(d, '::backdrop').opacity).toFixed(2))
          d.close()
        }
        return out
      })()`)
    } finally {
      await p.close()
    }
  }
  for (const as of [(h: string) => h, without])
    for (const reduced of [false, true]) {
      const a = await read(halfWay(as(off.html)), reduced)
      assert.deepEqual(await read(halfWay(as(on.html)), reduced), a)
      assert.deepEqual(a.fade, reduced ? ['1.00', '1.00'] : ['0.50', '0.50'])
      const full = await read(as(off.html), true)
      if (!reduced)
        a.open.forEach((h, i) =>
          assert.ok(h < full.open[i]! - 3, `${i}: ${h} of ${full.open[i]}`),
        )
      else assert.deepEqual(a, full)
    }
})

test('every fixture page computes the same styles with rules shared', async () => {
  for (const [name, doc, o] of FIXTURES) {
    await same(doc, o, false).catch(e => {
      throw new Error(`${name}: ${(e as Error).message}`)
    })
  }
})

test('two boxes with one rule, one of them inside a list that writes position on its children, keep their own sticky', async () => {
  // `.list>*{position:relative}` weighs what the box's own `sticky` does, so the later box must not move up to the first one's rule
  const sticky = (id: string, bg: 'ink' | 'brand'): Node => ({
    ...node(id, 'box', [text(`${id}t`, id)]),
    style: { base: { sticky: 'top' }, hover: { bg } },
  })
  const doc = siteWith([
    sticky('a', 'ink'),
    {
      ...node('l', 'list', [sticky('b', 'brand')]),
      props: { marker: 'disc' },
    },
  ])
  await same(doc, { registry }, false)
})

// ---- menus: a page shaped as a kit's sidebar

const menuMs = { what: 'all', ms: 200, ease: 'out', opening: true } as const
const opener = (id: string, label: string, opens: string, more: object = {}) =>
  ({
    ...node(id, 'button'),
    props: { label, opens, command: 'toggle-popover' },
    style: {
      base: { padding: 6, color: 'ink' },
      hover: { bg: 'line' },
      expanded: { bg: 'line' },
      ...more,
    },
  }) as Node
const panel = (id: string, wide: object, side: 'end' | 'top'): Node =>
  ({
    ...node(
      id,
      'column',
      ['Open', 'Share', 'Delete'].map((w, i) => ({
        ...node(`${id}i${i}`, 'button'),
        props: { label: `${w} project` },
        style: { base: { padding: 6 }, hover: { bg: 'line' } },
      })) as Node[],
    ),
    props: { layer: 'popover-auto' },
    style: {
      base: {
        ...wide,
        padding: 4,
        bg: 'bg',
        opacity: 0,
        scale: 0.9,
        border: { width: 1, color: 'line' },
        anchor: { side, align: 'start', gap: 4 },
        transition: menuMs,
      },
      open: { opacity: 1, scale: 1 },
      dark: { bg: '#222222' },
      md: { anchor: { side: 'bottom', align: 'end', gap: 4 } },
      phone: { padding: 8, anchor: { side: 'bottom', gap: 8 } },
    },
  }) as Node
const ROWS = ['r1', 'r2', 'r3', 'r4', 'r5', 'r6']
const ACCOUNTS = ['u1', 'u2']
const sidebar = (dark: 'auto' | 'dark' = 'auto'): SiteDocument => {
  const side = {
    ...node('side', 'column', [
      {
        ...node('fold', 'button'),
        props: { label: 'Fold' },
        on: [{ on: 'click', do: { toggle: 'shown' } }],
      },
      ...ROWS.map(id => ({
        ...node(`${id}w`, 'row', [
          text(`${id}t`, `Project ${id}`, {
            style: {
              when: [{ state: 'shown', is: 'off', decl: { hidden: true } }],
            },
          }),
          opener(`${id}b`, 'More', id),
          // the menus of the rows have one look, and no width: they keep their words' width and flip
          panel(id, {}, 'end'),
        ]),
        style: {
          base: { padding: 4 },
          hover: { bg: 'muted' },
          phone: { padding: 2 },
        },
      })),
      ...ACCOUNTS.map(id => ({
        ...node(`${id}w`, 'box', [
          opener(`${id}b`, `Account ${id}`, id),
          panel(id, { width: { n: 224, unit: 'px' } }, 'top'),
        ]),
        style: {
          when: [{ state: 'shown', is: 'off', decl: { padding: 2 } }],
        },
      })),
    ] as Node[]),
    style: {
      base: {
        width: { n: 256, unit: 'px' },
        transition: { what: 'size', ms: 200, ease: 'linear' },
      },
      when: [
        { state: 'shown', is: 'off', decl: { width: { n: 120, unit: 'px' } } },
      ],
    },
  } as Node
  const doc = siteWith([
    side,
    {
      ...node('help', 'column', [text('helpt', 'Folded')]),
      style: {
        base: { hidden: true, opacity: 0, transition: menuMs },
        when: [
          { state: 'shown', is: 'off', decl: { hidden: false, opacity: 1 } },
        ],
      },
    } as Node,
    ...fading('dlg', 12),
  ])
  doc.pages[0]!.root.state = [
    { name: 'shown', values: 'on-off', initial: 'on' },
  ]
  doc.look = { ...doc.look, dark }
  return doc
}

test('a sidebar with six row menus, two account menus, a dialog and blocks a state hides computes the same styles with rules shared, and its css is smaller', async t => {
  for (const dark of ['auto', 'dark'] as const)
    await same(sidebar(dark), { registry }, true)
  await same(sidebar(), { registry, mode: 'edit' }, true)
  const { off, on } = twice(sidebar(), { registry })
  t.diagnostic(`${off.css.length} B with sharing off, ${on.css.length} B on`)
  assert.ok(off.css.length - on.css.length > 600)
  // the six rows' panels: one placement in each layer that has one, and a name for each on the panel itself
  assert.equal(on.css.split('position-area:inline-end').length, 2)
  assert.equal(on.html.match(/ style="--s-a:--s-a-r\d"/g)?.length, 6)
})

type Opened = {
  id: string
  shut: string
  open: string
  closing: string
  backdrop: string
  opener: string
  kids: string[]
  rect: number[]
  button: number[]
}
/** Opens every layer of the page in turn, at each size and scheme, with the sidebar open and folded, and reads it; `half` holds each transition at its middle. */
async function opened(
  page: { html: string; assets?: { path: string; content: string }[] },
  half: boolean,
  reduced: boolean,
): Promise<Record<string, Opened[]>> {
  const home = 'https://site.culm.invalid/'
  const files = new Map(
    (page.assets ?? []).map(a => [home + a.path, a.content]),
  )
  const p = await browser.newPage()
  try {
    await p.answer(async u =>
      u === home
        ? { type: 'text/html', body: half ? halfWay(page.html) : page.html }
        : files.has(u)
          ? { type: 'text/javascript', body: files.get(u)! }
          : { status: 404, type: 'text/plain', body: '' },
    )
    await p.setReducedMotion(reduced)
    await p.setViewport(1280, 700)
    assert.ok((await p.goto(home, 15000)).ok)
    const out: Record<string, Opened[]> = {}
    for (const scheme of ['light', 'dark'] as const) {
      await p.setScheme(scheme)
      for (const width of [1280, 834, 390])
        // at the second height the menus of the last rows do not fit under their button
        for (const height of [700, 330]) {
          await p.setViewport(width, height)
          for (const shown of ['on', 'off'])
            out[`${scheme} ${width}x${height} shown ${shown}`] =
              await p.evaluate<Opened[]>(`(async () => {
                const frame = () => new Promise(r => requestAnimationFrame(r))
                // a transition at its end, or, where its delay is half its length ago, at its middle
                const still = all => document.getAnimations().forEach(a => {
                  if (${half} && !all) { a.pause(); a.currentTime = 0 } else try { a.finish() } catch {}
                })
                const style = (el, pe) => { const cs = getComputedStyle(el, pe); return [...cs].sort().map(k => k + ':' + cs.getPropertyValue(k)).join(';') }
                const rect = el => { const r = el.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(n => Math.round(n * 10) / 10) }
                document.querySelector('[data-s-shown]').setAttribute('data-s-shown', '${shown}')
                still(true)
                const out = []
                for (const b of document.querySelectorAll('button[commandfor]')) {
                  const l = document.getElementById(b.getAttribute('commandfor'))
                  const dialog = l.tagName === 'DIALOG'
                  const shut = style(l)
                  b.scrollIntoView({ block: 'end' })
                  dialog ? l.showModal() : l.showPopover()
                  still()
                  await frame()
                  const at = { id: l.id, shut, open: style(l), backdrop: style(l, '::backdrop'), opener: style(b), kids: [...l.querySelectorAll('*')].map(k => style(k)), rect: rect(l), button: rect(b) }
                  still(true)
                  dialog ? l.close() : l.hidePopover()
                  still()
                  out.push({ ...at, closing: style(l) })
                  still(true)
                }
                return out
              })()`)
        }
    }
    return out
  } finally {
    await p.close()
  }
}
/** The declarations in which two reads of a layer differ. */
const unlike = (a: Opened, b: Opened) =>
  (Object.keys(a) as (keyof Opened)[]).flatMap(k => {
    const [x, y] = [a[k], b[k]].map(v => String(v).split(/[;,](?! )/))
    return x!.flatMap((d, i) => (d === y![i] ? [] : [`${k}: ${d} / ${y![i]}`]))
  })

for (const [name, half, reduced] of [
  ['open', false, false],
  ['half-way through opening and closing', true, false],
  ['open with less motion asked for', false, true],
] as const)
  test(`each layer of the sidebar ${name} has the same place and look with rules shared, at 1280, 834 and 390 px, in light and dark, flipped too`, async () => {
    const { off, on } = twice(sidebar(), { registry })
    const a = await opened(off, half, reduced)
    const b = await opened(on, half, reduced)
    for (const key in a)
      a[key]!.forEach((x, i) =>
        assert.deepEqual(unlike(x, b[key]![i]!), [], `${key} ${x.id}`),
      )
    const rows = Object.entries(a).flatMap(([key, l]) =>
      l.filter(x => /r\d$/.test(x.id)).map(x => ({ key, ...x })),
    )
    assert.equal(rows.length, 6 * 24)
    const opacity = (css: string) =>
      Number(/(?:^|;)opacity:([^;]*)/.exec(css)![1])
    for (const x of rows) {
      assert.equal(opacity(x.open), half ? 0.5 : 1, `${x.key} ${x.id}`)
      if (half) assert.equal(opacity(x.closing), 0.5, `${x.key} ${x.id}`)
    }
    // the page did show each case: beside the button, under it, and flipped over it
    const has = (key: string, f: (r: number[], b: number[]) => boolean) =>
      assert.ok(
        rows.some(x => x.key.startsWith(key) && f(x.rect, x.button)),
        `${key}: ${JSON.stringify(rows.map(x => [x.key, x.rect, x.button]))}`,
      )
    if (half) return
    has('light 1280x700', (r, b) => r[0]! >= b[0]! + b[2]!)
    has('light 390x700', (r, b) => r[1]! >= b[1]! + b[3]!)
    has('light 390x330', (r, b) => r[1]! + r[3]! <= b[1]!)
  })
