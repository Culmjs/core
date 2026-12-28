// What `print: true` in site.json and the `print` layer come to in Chrome, with print media on.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { Motion, Node, Style } from '../src/index.ts'
import { LOOK, node, text } from '../__tests__/kit.ts'
import { openBrowser, type Browser } from '../../tools/src/measure/browser.ts'
import { box, css, openDoc } from './openDoc.ts'

let browser: Browser
before(async () => {
  const o = await openBrowser()
  assert.ok(o.ok, JSON.stringify(o))
  browser = o.browser
})
after(() => browser?.close())

const px = (n: number) => ({ n, unit: 'px' }) as const
const at = (words: string) =>
  `[...document.querySelectorAll('.s-site :is(p,h2)')].find(e => e.textContent.startsWith(${JSON.stringify(words)}))`
const styled = (n: Node, style: Style): Node => ({ ...n, style })
const site = { print: true, look: { ...LOOK, dark: 'auto' as const } }

const nodes = (): Node[] => [
  styled(node('sign', 'box', [text('st', 'Sign')]), {
    base: { bg: '#116633', color: '#ffee00' },
  }),
  text('plain', 'Plain'),
  {
    ...node('b', 'button'),
    props: { label: 'Go', link: { url: 'https://example.org' } },
  },
  {
    ...node('d', 'details', [text('dt', 'Folded')]),
    props: { summary: 'More' },
  },
  styled(
    node('sc', 'box', [
      text('s1', 'Top'),
      styled(text('s2', 'Deep'), { base: { height: px(400) } }),
    ]),
    {
      base: { height: px(100), overflow: 'scroll-y' },
    },
  ),
  styled(node('bar', 'box', [text('bt', 'Bar')]), { base: { pin: 'bottom' } }),
  styled(text('only', 'Only paper'), {
    base: { hidden: true },
    print: { hidden: false },
  }),
  styled(node('gap', 'box', []), { base: { height: px(2000) } }),
  // more than one target with a stagger: the script's motion, not CSS
  {
    ...node('late', 'column', [text('l1', 'Late'), text('l2', 'Later')]),
    motion: {
      trigger: 'scroll',
      steps: [
        {
          target: 'children',
          from: { opacity: 0 },
          to: { opacity: 1 },
          durationMs: 300,
          staggerMs: 50,
        },
      ],
    } as Motion,
  },
]

test('a printed page: a light page on white, blocks in their own colours, folds and scrolls whole, no controls', () =>
  openDoc(browser, nodes(), { site, scheme: 'dark', width: 718 }, async p => {
    const ink = async () => (await css(p, at('Plain'), ['color'])).color
    const dark = await ink()
    const fold = async () =>
      (await box(p, `document.querySelector('details')`)).height
    const closed = await fold()
    assert.equal((await box(p, at('Only'))).height, 0)
    assert.equal((await css(p, at('Late'), ['opacity'])).opacity, '0')
    await p.setPrint(true)
    assert.notEqual(await ink(), dark)
    const lum = (c: string) =>
      c
        .match(/[\d.]+/g)!
        .slice(0, 3)
        .reduce((n, x) => n + +x, 0)
    assert.ok(lum(await ink()) < lum(dark), `${await ink()} after ${dark}`)
    for (const el of [
      `document.querySelector('.s-site')`,
      `document.querySelector('main')`,
    ])
      assert.equal(
        (await css(p, el, ['backgroundColor'])).backgroundColor,
        'rgba(0, 0, 0, 0)',
      )
    const sign = await css(p, `${at('Sign')}.parentElement`, [
      'backgroundColor',
      'printColorAdjust',
    ])
    assert.deepEqual(sign, {
      backgroundColor: 'rgb(17, 102, 51)',
      printColorAdjust: 'exact',
    })
    assert.ok((await fold()) >= closed + (await box(p, at('Folded'))).height)
    assert.ok((await box(p, at('Only'))).height > 0)
    assert.equal(
      (
        await box(
          p,
          `document.querySelector('.s-site a[href="https://example.org"]')`,
        )
      ).height,
      0,
    )
    assert.equal((await box(p, at('Bar'))).height, 0)
    assert.ok((await box(p, `${at('Deep')}.parentElement`)).height >= 400)
    assert.equal((await css(p, at('Late'), ['opacity'])).opacity, '1')
    await p.setPrint(false)
    assert.equal(await ink(), dark)
    assert.equal((await box(p, at('Only'))).height, 0)
  }))

test('a visitor who chose dark with a button prints light too', () =>
  openDoc(
    browser,
    nodes(),
    { site: { ...site, look: { ...LOOK, dark: 'light' } } },
    async p => {
      const ink = async () => (await css(p, at('Plain'), ['color'])).color
      const light = await ink()
      await p.evaluate(
        `(() => { const c = document.querySelector('.s-site').classList; c.remove('s-scheme-light'); c.add('s-scheme-dark') })()`,
      )
      assert.notEqual(await ink(), light)
      await p.setPrint(true)
      assert.equal(await ink(), light)
    },
  ))

const layer = (id: string, kind: string): Node => ({
  ...node(id, 'column', [text(`${id}t`, `In the ${kind}`)]),
  props: { layer: kind, labelledBy: `${id}t` },
})
const opens = (id: string, command: string): Node => ({
  ...node(`${id}o`, 'button'),
  props: { label: `Open ${id}`, opens: id, command },
})

test('an open dialog, an open popover and the cookie prompt are not printed over the page', () =>
  openDoc(
    browser,
    [
      text('plain', 'Plain'),
      opens('dlg', 'show-modal'),
      layer('dlg', 'dialog'),
      opens('pop', 'toggle-popover'),
      layer('pop', 'popover-auto'),
    ],
    {
      site,
      compile: {
        analytics: {
          vendors: { ga4: 'G-ABCD123456' },
          widenPolicy: true,
          consent: 'ask',
        },
      } as never,
    },
    async p => {
      const high = async (el: string) => (await box(p, el)).height
      const dialog = `document.querySelector('dialog')`
      const popover = `document.querySelector('[popover]')`
      const consent = `document.querySelector('.s-consent')`
      await p.evaluate(`${consent}.hidden = false`)
      await p.evaluate(`${dialog}.showModal(), ${popover}.showPopover()`)
      for (const el of [dialog, popover, consent])
        assert.ok((await high(el)) > 0, el)
      await p.setPrint(true)
      for (const el of [dialog, popover, consent])
        assert.equal(await high(el), 0, el)
      assert.ok((await high(at('Plain'))) > 0)
      await p.setPrint(false)
      assert.ok((await high(dialog)) > 0)
    },
  ))
