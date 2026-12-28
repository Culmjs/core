// `current: "auto"`: the link to the part being read is marked as the page scrolls, down and back up, at its foot and after a click.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { Node } from '../src/index.ts'
import { node, text } from '../__tests__/kit.ts'
import {
  openBrowser,
  type Browser,
  type Page,
} from '../../tools/src/measure/browser.ts'
import { css, openDoc } from './openDoc.ts'

let browser: Browser
before(async () => {
  const o = await openBrowser()
  assert.ok(o.ok, JSON.stringify(o))
  browser = o.browser
})
after(() => browser?.close())

const HEIGHTS = { a: 700, b: 700, c: 700, e: 120, f: 120 }
const part = (id: string, h: number): Node => ({
  ...node(`s${id}`, 'column', [
    {
      ...text(`h${id}`, id),
      props: { level: 'h2', anchor: `part-${id}`, runs: [{ text: id }] },
    },
  ]),
  style: { base: { height: { n: h, unit: 'px' } } },
})
const contents: Node = {
  ...node('nav', 'row', [
    {
      ...text('links', ''),
      style: { base: {}, current: { opacity: 0.5 } },
      props: {
        level: 'p',
        runs: Object.keys(HEIGHTS).map(id => ({
          text: id,
          link: { url: `#part-${id}` },
        })),
      },
    },
    {
      ...node('home', 'button'),
      props: { label: 'Home', link: { page: '/' } },
      style: { base: {}, current: { color: '#ff0000' } },
    },
  ]),
  props: { as: 'nav', current: 'auto' },
  style: {
    base: {
      position: 'fixed',
      inset: { top: { n: 0, unit: 'px' }, right: { n: 0, unit: 'px' } },
    },
  },
}
const marked = async (p: Page, move: string) => {
  await p.evaluate(`{${move}}`)
  // the script answers a scroll in the next frame
  await p.evaluate(
    `new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 30))))`,
  )
  return p.evaluate<string>(
    `[...document.querySelectorAll('[aria-current=location]')].map(a => a.textContent).join()`,
  )
}

test('the part being read is marked going down, coming back, at the foot and after a click', () =>
  openDoc(
    browser,
    [
      node('pad', 'column', [
        {
          ...node('top', 'box'),
          style: { base: { height: { n: 300, unit: 'px' } } },
        },
        ...Object.entries(HEIGHTS).map(([id, h]) => part(id, h)),
      ]),
      contents,
    ],
    { site: { header: node('hd', 'column', [text('ht', 'Name')]) } },
    async p => {
      const top = (id: string) =>
        `scrollTo(0, scrollY + document.getElementById('part-${id}').getBoundingClientRect().top - 150)`
      assert.equal(await marked(p, 'scrollTo(0, 0)'), '')
      assert.equal(await marked(p, top('a')), 'a')
      assert.equal(await marked(p, top('b')), 'b')
      assert.equal(await marked(p, top('c')), 'c')
      assert.equal(await marked(p, top('b')), 'b')
      assert.equal(await marked(p, 'scrollTo(0, 99999)'), 'f')
      // the page cannot scroll `e` to the top, and it is the one that was asked for
      const click = (id: string) =>
        `[...document.querySelectorAll('nav a')].find(a => a.textContent === '${id}').click()`
      assert.equal(await marked(p, click('e')), 'e')
      assert.equal(await marked(p, click('b')), 'b')
      const line = (el: string, k: string) => css(p, el, [k])
      const link = `document.querySelector('[aria-current=location]')`
      assert.deepEqual(await line(link, 'textDecorationLine'), {
        textDecorationLine: 'underline',
      })
      // the text's current layer holds while a link in it is marked; the button's, as its page is open
      assert.deepEqual(await line(`${link}.closest('p')`, 'opacity'), {
        opacity: '0.5',
      })
      assert.deepEqual(
        await line(`document.querySelector('[aria-current=page]')`, 'color'),
        { color: 'rgb(255, 0, 0)' },
      )
      assert.equal(await marked(p, 'scrollTo(0, 0)'), '')
    },
  ))

test('a part that is not shown is never the one being read', () => {
  const link = (id: string) => ({ text: id, link: { url: `#part-${id}` } })
  return openDoc(
    browser,
    [
      {
        ...text('links', ''),
        props: { level: 'p', runs: ['a', 'x', 'b'].map(link), current: 'auto' },
      },
      part('a', 900),
      { ...part('x', 900), hide: { desktop: true } },
      part('b', 900),
      part('z', 900),
    ],
    {},
    async p => {
      // `b` has just passed the top of the window; a part with no box says its top is 0
      const past = `scrollTo(0, scrollY + document.getElementById('part-b').getBoundingClientRect().top + 50)`
      assert.equal(await marked(p, past), 'b')
    },
  )
})
