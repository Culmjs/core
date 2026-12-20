// A select that draws its own icon (appearance none, props.icon, a mark), in a real browser.
import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import { compilePage, type Node, type Style } from '../src/index.ts'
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
async function open(
  nodes: Node[],
  scheme: 'light' | 'dark',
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
const pick = (id: string, props: object, style?: Style): Node =>
  ({
    ...node(id, 'field'),
    props: {
      name: 'name',
      label: id,
      post: id,
      input: 'select',
      options: OPTS,
      ...(id === 'plain' ? {} : { icon: 'chevron-down' }),
      ...props,
    },
    ...(style ? { style } : {}),
  }) as Node
const forms = (...fields: Node[]) => node('fm', 'form', fields)
const SEL = 'document.querySelector("select")'
const ICON = 'document.querySelector("select ~ svg")'
const rect = (p: Page, el: string) =>
  p.evaluate<{ x: number; y: number; w: number; h: number; r: number }>(
    `(() => { const r = ${el}.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, r: r.right } })()`,
  )
const style = (p: Page, el: string, k: string) =>
  p.evaluate<string>(`getComputedStyle(${el})[${JSON.stringify(k)}]`)

test('a select with appearance none and an icon: the browser arrow is gone and a 16 px icon sits 14 px from the inline end, centred on the control', async () => {
  await open(
    [forms(pick('f', {}, { base: { appearance: 'none' } }))],
    'light',
    async p => {
      assert.equal(await style(p, SEL, 'appearance'), 'none')
      const sel = await rect(p, SEL)
      const icon = await rect(p, ICON)
      assert.equal(icon.w, 16)
      assert.equal(icon.h, 16)
      assert.ok(Math.abs(sel.r - 14 - icon.r) <= 1.5, `${sel.r} ${icon.r}`)
      assert.ok(
        Math.abs(sel.y + sel.h / 2 - (icon.y + icon.h / 2)) <= 1,
        `${JSON.stringify(sel)} ${JSON.stringify(icon)}`,
      )
      // the text keeps clear of the icon
      assert.ok(parseFloat(await style(p, SEL, 'paddingRight')) >= 42)
      // the icon lets a click through to the select
      assert.equal(
        await p.evaluate<boolean>(
          `document.elementFromPoint(${icon.x + 8}, ${icon.y + 8}) === ${SEL}`,
        ),
        true,
      )
      // half ink by default: #111111 over #ffffff in light
      assert.match(
        await style(p, ICON, 'color'),
        /^(rgb\(136, 136, 136\)|color\(srgb 0\.53\d* 0\.53\d* 0\.53\d*\))$/,
      )
    },
  )
})

test('the mark colour and size are the icon colour and size, in light and in dark', async () => {
  const s: Style = {
    base: { appearance: 'none', mark: { color: '#ff0000', size: 24 } },
    dark: { mark: { color: '#00ff00' } },
  }
  await open([forms(pick('f', {}, s))], 'light', async p => {
    assert.equal(await style(p, ICON, 'color'), 'rgb(255, 0, 0)')
    assert.equal(await style(p, ICON, 'stroke'), 'rgb(255, 0, 0)')
    const icon = await rect(p, ICON)
    assert.equal(icon.w, 24)
    assert.equal(icon.h, 24)
    assert.ok(parseFloat(await style(p, SEL, 'paddingRight')) >= 12.8 + 14 + 24)
  })
  await open([forms(pick('f', {}, s))], 'dark', async p => {
    assert.equal(await style(p, ICON, 'color'), 'rgb(0, 255, 0)')
  })
})

test('a focus layer of mark changes the icon while the select has focus, and the hover layer while the pointer is over it', async () => {
  const s: Style = {
    base: { appearance: 'none', mark: { color: '#ff0000' } },
    focus: { mark: { color: '#0000ff' } },
    hover: { mark: { color: '#00ff00' } },
  }
  await open([forms(pick('f', {}, s))], 'light', async p => {
    assert.equal(await style(p, ICON, 'color'), 'rgb(255, 0, 0)')
    await p.evaluate(`${SEL}.focus()`)
    assert.equal(await style(p, ICON, 'color'), 'rgb(0, 0, 255)')
    await p.evaluate(`${SEL}.blur()`)
    const sel = await rect(p, SEL)
    await p.pointer(sel.x + 20, sel.y + sel.h / 2)
    assert.equal(await style(p, ICON, 'color'), 'rgb(0, 255, 0)')
  })
})

test('a select with appearance none and no icon is the select alone, and a disabled select takes the disabled mark', async () => {
  await open(
    [forms(pick('plain', {}, { base: { appearance: 'none' } }))],
    'light',
    async p => {
      assert.equal(await style(p, SEL, 'appearance'), 'none')
      assert.equal(
        await p.evaluate<number>(`document.querySelectorAll('svg').length`),
        0,
      )
    },
  )
  await open(
    [
      forms(
        pick(
          'f',
          { disabled: true },
          {
            base: { appearance: 'none' },
            disabled: { mark: { color: '#ff00ff' } },
          },
        ),
      ),
    ],
    'light',
    async p => {
      assert.equal(await style(p, ICON, 'color'), 'rgb(255, 0, 255)')
    },
  )
})
