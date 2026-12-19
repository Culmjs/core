// Task 1.33: rules of one body share a selector list. Every element of each page computes the same style with sharing on and off, in light and dark, at every width layer, at rest and with every state on.
import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import {
  compilePage,
  type CompileOptions,
  type Node,
  type SiteDocument,
} from '../src/index.ts'
import { sharing } from '../src/compile/shareRules.ts'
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
const kit = (dark: 'auto' | 'dark'): SiteDocument => {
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
  sharing.on = false
  const off = compilePage(doc, 'home', o)
  sharing.on = true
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
