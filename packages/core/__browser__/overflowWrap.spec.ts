// overflowWrap: per-text opt-in breaking of overlong words under centreMaxWidth in Chrome.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { Node, Style } from '../src/index.ts'
import { node, text } from '../__tests__/kit.ts'
import {
  openBrowser,
  type Browser,
  type Page,
} from '../../tools/src/measure/browser.ts'
import { box, css, openDoc } from './openDoc.ts'

let browser: Browser
before(async () => {
  const o = await openBrowser()
  assert.ok(o.ok, JSON.stringify(o))
  browser = o.browser
})
after(() => browser?.close())

const px = (n: number) => ({ n, unit: 'px' }) as const
const LONG =
  'https://example.org/chat/messages/very-long-unbroken-token-without-spaces-0123456789abcdef0123456789'

const at = (prefix: string) =>
  `[...document.querySelectorAll('.s-site p')].find(e => e.textContent.startsWith(${JSON.stringify(prefix)}))`

const styled = (w: Node, style: Style): Node => ({ ...w, style })

const fits = (p: Page, el: string) =>
  p.evaluate<boolean>(
    `(() => { const e = ${el}; return e.scrollWidth <= e.clientWidth + 1 })()`,
  )

test('under centreMaxWidth an opting-in text breaks a long URL in column, row, grid, link and span while defaults and siblings stay unchanged', () =>
  openDoc(
    browser,
    [
      styled(
        node('chat', 'column', [
          text('sib', 'Sibling'),
          styled(text('plain', `Plain:${LONG}`), {
            base: { overflowWrap: 'anywhere' },
          }),
          styled(
            text('linked', '', {
              props: {
                level: 'p',
                runs: [{ text: `Link:${LONG}`, link: { url: LONG } }],
              },
            }),
            { base: { overflowWrap: 'anywhere' } },
          ),
          styled(
            text('styledrun', '', {
              props: {
                level: 'p',
                runs: [{ text: `Span:${LONG}`, style: { weight: 700 } }],
              },
            }),
            { base: { overflowWrap: 'anywhere' } },
          ),
        ]),
        { base: { maxWidth: px(240), padding: 12 } },
      ),
      styled(
        node('chatrow', 'row', [
          styled(node('avatar', 'box'), {
            base: { width: px(40), height: px(40) },
          }),
          styled(text('rowmsg', `Row:${LONG}`, { slot: { grow: 1 } }), {
            base: { overflowWrap: 'anywhere' },
          }),
        ]),
        { base: { maxWidth: px(260), gap: 8 } },
      ),
      styled(
        {
          ...node('chatgrid', 'grid', [
            text('gridsib', 'Permissions'),
            styled(text('gridmsg', `Grid:${LONG}`), {
              base: { overflowWrap: 'anywhere' },
            }),
          ]),
          props: { cols: 2 },
        },
        { base: { maxWidth: px(320), gap: 8 } },
      ),
      styled(
        node('defaultcol', 'column', [text('defurl', `Default:${LONG}`)]),
        { base: { maxWidth: px(240), padding: 12 } },
      ),
    ],
    { centre: true, width: 1000 },
    async p => {
      const sibBox = await box(p, at('Sibling'))
      assert.deepEqual(
        await css(p, at('Sibling'), ['overflowWrap', 'minWidth']),
        { overflowWrap: 'normal', minWidth: 'min-content' },
      )

      // plain text, linked URL and styled span all shrink and wrap inside the 216px column content box
      for (const prefix of ['Plain:', 'Link:', 'Span:']) {
        const b = await box(p, at(prefix))
        assert.ok(b.width <= 220, `${prefix} width ${b.width}`)
        assert.ok(
          b.height > sibBox.height * 1.5,
          `${prefix} height ${b.height} vs ${sibBox.height}`,
        )
        assert.equal(await fits(p, at(prefix)), true, `${prefix} overflows`)
        assert.deepEqual(
          await css(p, at(prefix), ['overflowWrap', 'minWidth']),
          { overflowWrap: 'anywhere', minWidth: '0px' },
          prefix,
        )
      }
      assert.deepEqual(
        await css(p, `${at('Link:')}.querySelector('a')`, ['overflowWrap']),
        { overflowWrap: 'anywhere' },
      )
      assert.deepEqual(
        await css(p, `${at('Span:')}.querySelector('span')`, ['overflowWrap']),
        { overflowWrap: 'anywhere' },
      )

      // flex row: growing text beside a 40px sibling shrinks to ~212px and wraps
      const rowBox = await box(p, at('Row:'))
      assert.ok(rowBox.width <= 220, `row width ${rowBox.width}`)
      assert.ok(rowBox.height > sibBox.height * 1.5)
      assert.equal(await fits(p, at('Row:')), true)
      assert.deepEqual(await css(p, at('Row:'), ['overflowWrap', 'minWidth']), {
        overflowWrap: 'anywhere',
        minWidth: '0px',
      })

      // 2-col grid: opting-in text shrinks its minmax(min-content,1fr) track while sibling stays normal
      const gridBox = await box(p, at('Grid:'))
      const gridWrap = await box(p, `${at('Grid:')}.parentElement`)
      assert.ok(gridWrap.width <= 322, `grid width ${gridWrap.width}`)
      assert.ok(gridBox.width <= 165, `grid item width ${gridBox.width}`)
      assert.ok(gridBox.height > sibBox.height * 1.5)
      assert.equal(await fits(p, at('Grid:')), true)
      assert.deepEqual(
        await css(p, at('Grid:'), ['overflowWrap', 'minWidth']),
        { overflowWrap: 'anywhere', minWidth: '0px' },
      )
      assert.deepEqual(await css(p, at('Permissions'), ['overflowWrap']), {
        overflowWrap: 'normal',
      })

      // default text without overflowWrap stays unbroken and retains min-width:min-content
      const defBox = await box(p, at('Default:'))
      assert.ok(defBox.width > 240, `default width ${defBox.width}`)
      assert.deepEqual(
        await css(p, at('Default:'), ['overflowWrap', 'minWidth']),
        { overflowWrap: 'normal', minWidth: 'min-content' },
      )
    },
  ))

test('responsive overflowWrap switches breaking, link inheritance and min-width between desktop and phone', async () => {
  const nodes = [
    styled(
      node('wrap', 'column', [
        styled(
          text('onphone', '', {
            props: {
              level: 'p',
              runs: [{ text: 'PhoneOn:' }, { text: LONG, link: { url: LONG } }],
            },
          }),
          { phone: { overflowWrap: 'anywhere' } },
        ),
        styled(text('offphone', `PhoneOff:${LONG}`), {
          base: { overflowWrap: 'anywhere' },
          phone: { overflowWrap: 'normal' },
        }),
      ]),
      { base: { maxWidth: px(240), padding: 12 } },
    ),
  ]
  await openDoc(browser, nodes, { centre: true, width: 1000 }, async p => {
    assert.deepEqual(
      await css(p, at('PhoneOn:'), ['overflowWrap', 'minWidth']),
      { overflowWrap: 'normal', minWidth: 'min-content' },
    )
    assert.deepEqual(
      await css(p, `${at('PhoneOn:')}.querySelector('a')`, ['overflowWrap']),
      { overflowWrap: 'normal' },
    )
    assert.ok((await box(p, at('PhoneOn:'))).width > 240)
    assert.deepEqual(
      await css(p, at('PhoneOff:'), ['overflowWrap', 'minWidth']),
      { overflowWrap: 'anywhere', minWidth: '0px' },
    )
    assert.ok((await box(p, at('PhoneOff:'))).width <= 220)
    assert.equal(await fits(p, at('PhoneOff:')), true)
  })
  await openDoc(browser, nodes, { centre: true, width: 390 }, async p => {
    assert.deepEqual(
      await css(p, at('PhoneOn:'), ['overflowWrap', 'minWidth']),
      { overflowWrap: 'anywhere', minWidth: '0px' },
    )
    assert.deepEqual(
      await css(p, `${at('PhoneOn:')}.querySelector('a')`, ['overflowWrap']),
      { overflowWrap: 'anywhere' },
    )
    assert.ok((await box(p, at('PhoneOn:'))).width <= 220)
    assert.equal(await fits(p, at('PhoneOn:')), true)
    assert.deepEqual(
      await css(p, at('PhoneOff:'), ['overflowWrap', 'minWidth']),
      { overflowWrap: 'normal', minWidth: 'min-content' },
    )
    assert.ok((await box(p, at('PhoneOff:'))).width > 240)
  })
})
