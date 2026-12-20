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
const A = { style: 'a' }
const B = { style: 'b' }
// a is red in light and green in dark, b is blue in light and yellow in dark
const styles = {
  ...defaultSiteStyles(LOOK),
  colors: [
    { id: 'a', name: 'A', value: '#ff0000', darkValue: '#00ff00' },
    { id: 'b', name: 'B', value: '#0000ff', darkValue: '#ffff00' },
  ],
} as SiteDocument['styles']

const box = (id: string, base: object): Node => ({
  ...node(id, 'box'),
  style: {
    base: {
      width: { n: 80, unit: 'px' },
      height: { n: 40, unit: 'px' },
      ...base,
    },
  },
})
const ring = (color: unknown) => ({
  x: 0,
  y: 0,
  blur: 0,
  spread: 3,
  color,
})
const nodes: Node[] = [
  box('alpha', { bg: { style: 'a', alpha: 0.5 } }),
  box('mix', { bg: { mix: [A, B, 25] } }),
  box('plain', { bg: A }),
  box('ring', { shadow: ring({ style: 'b', alpha: 0.4 }) }),
  {
    ...box('dlg', { bg: '#ffffff', backdrop: { style: 'a', alpha: 0.3 } }),
    props: { layer: 'dialog' },
    children: [
      text('dlgh', 'Title', {
        props: { level: 'h2', runs: [{ text: 'Title' }] },
      }),
    ],
  },
]

async function open(scheme: 'light' | 'dark', run: (p: Page) => Promise<void>) {
  const r = compilePage(siteWith(nodes, { styles }), 'home', {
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
    await p.setViewport(800, 600)
    await p.setReducedMotion(true)
    await p.setScheme(scheme)
    assert.ok((await p.goto(url, 15000)).ok)
    await run(p)
    assert.deepEqual(p.errors, [])
  } finally {
    await p.close()
  }
}

/** What the browser computes for `value` as a `property`, written literally, in a throwaway element. */
const expected = (p: Page, property: string, value: string) =>
  p.evaluate<string>(
    `(() => { const e = document.createElement('div'); e.style.setProperty('${property}', '${value}'); document.body.append(e); const v = getComputedStyle(e)[${JSON.stringify(property.replace(/-(\w)/g, (_, c: string) => c.toUpperCase()))}]; e.remove(); return v })()`,
  )
/** A box is found by its place on the page: only a dialog carries its id. */
const ORDER = ['alpha', 'mix', 'plain', 'ring']
const got = (p: Page, id: string, property = 'backgroundColor') =>
  p.evaluate<string>(
    `getComputedStyle(document.querySelectorAll('main > div > *')[${ORDER.indexOf(id)}])['${property}']`,
  )
const ofBackdrop = (p: Page) =>
  p.evaluate<string>(
    `(() => { const d = document.getElementById('w-dlg'); d.showModal(); const v = getComputedStyle(d, '::backdrop').backgroundColor; d.close(); return v })()`,
  )

// red, blue, green and yellow are far apart, so a variable that did not resolve (a colour that is transparent) or resolved in the wrong scheme cannot match
const CASES = {
  light: { a: 'rgb(255 0 0)', b: 'rgb(0 0 255)' },
  dark: { a: 'rgb(0 255 0)', b: 'rgb(255 255 0)' },
} as const

for (const scheme of ['light', 'dark'] as const) {
  const { a, b } = CASES[scheme]
  test(`an alpha and a mix of site colours are painted from the ${scheme} scheme's values`, async () => {
    await open(scheme, async p => {
      const alpha = await got(p, 'alpha')
      assert.equal(
        alpha,
        await expected(
          p,
          'background-color',
          `color-mix(in oklab,${a} 50%,transparent)`,
        ),
      )
      const mixed = await got(p, 'mix')
      assert.equal(
        mixed,
        await expected(
          p,
          'background-color',
          `color-mix(in oklab,${a},${b} 25%)`,
        ),
      )
      // positive controls: the plain colour is the scheme's value, and neither form is that colour
      const plain = await got(p, 'plain')
      assert.equal(plain, await expected(p, 'background-color', a))
      assert.notEqual(alpha, plain)
      assert.notEqual(mixed, plain)
      assert.notEqual(alpha, mixed)
    })
  })

  test(`a shadow layer and a dialog backdrop take an alpha in the ${scheme} scheme`, async () => {
    await open(scheme, async p => {
      assert.equal(
        await got(p, 'ring', 'boxShadow'),
        await expected(
          p,
          'box-shadow',
          `color-mix(in oklab,${b} 40%,transparent) 0px 0px 0px 3px`,
        ),
      )
      assert.equal(
        await ofBackdrop(p),
        await expected(
          p,
          'background-color',
          `color-mix(in oklab,${a} 30%,transparent)`,
        ),
      )
    })
  })
}
