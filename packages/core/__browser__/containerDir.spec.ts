// Container props.dir: explicit ltr/rtl direction on row, column, grid and box in Chromium.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { Language, Node, Style } from '../src/index.ts'
import { node, text } from '../__tests__/kit.ts'
import { openBrowser, type Browser } from '../../tools/src/measure/browser.ts'
import { box, css, openDoc } from './openDoc.ts'

let browser: Browser
before(async () => {
  const o = await openBrowser()
  assert.ok(o.ok, JSON.stringify(o))
  browser = o.browser
})
after(() => browser?.close())

const RTL: Language[] = [{ code: 'fa', dir: 'rtl' }]
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr']
const px = (n: number) => ({ n, unit: 'px' }) as const
const byId = (id: string) => `document.querySelector('[data-id="${id}"]')`

const styled = (w: Node, style: Style): Node => ({ ...w, style })
const container = (
  id: string,
  kind: 'row' | 'column' | 'grid' | 'box',
  props: Node['props'] | undefined,
  children: Node[],
  style?: Style,
  more: Partial<Node> = {},
): Node => ({
  ...node(id, kind, children),
  ...(props ? { props } : {}),
  ...(style ? { style } : {}),
  ...more,
})

const monthLabels = (prefix: string) =>
  MONTHS.map((m, i) => text(`${prefix}${i}`, m))

const monthFloats = (prefix: string) =>
  MONTHS.map((m, i) =>
    styled(text(`${prefix}${i}`, m), {
      base: { float: 'start', width: px(80) },
    }),
  )

test('on an RTL page month labels stay aligned left-to-right in row, column, grid and box with props.dir ltr while siblings remain RTL', () =>
  openDoc(
    browser,
    [
      container(
        'rowltr',
        'row',
        { dir: 'ltr' },
        monthLabels('rl'),
        { base: { width: px(400), gap: 12, justify: 'start' } },
      ),
      container(
        'rowsib',
        'row',
        undefined,
        monthLabels('rs'),
        { base: { width: px(400), gap: 12, justify: 'start' } },
      ),
      container(
        'gridltr',
        'grid',
        { cols: 4, dir: 'ltr' },
        monthLabels('gl'),
        { base: { width: px(400), gap: 8 } },
      ),
      container(
        'gridsib',
        'grid',
        { cols: 4 },
        monthLabels('gs'),
        { base: { width: px(400), gap: 8 } },
      ),
      container(
        'colltr',
        'column',
        { dir: 'ltr' },
        [
          text('cl0', 'Jan'),
          styled(text('clend', 'Dec'), { base: { place: 'end' } }),
        ],
        { base: { width: px(400), align: 'start', gap: 4 } },
      ),
      container(
        'colsib',
        'column',
        undefined,
        [
          text('cs0', 'Jan'),
          styled(text('csend', 'Dec'), { base: { place: 'end' } }),
        ],
        { base: { width: px(400), align: 'start', gap: 4 } },
      ),
      container(
        'boxltr',
        'box',
        { dir: 'ltr' },
        monthFloats('bl'),
        { base: { width: px(400), minHeight: px(40) } },
      ),
      container(
        'boxsib',
        'box',
        undefined,
        monthFloats('bs'),
        { base: { width: px(400), minHeight: px(40) } },
      ),
      container(
        'boxpl',
        'box',
        { dir: 'ltr' },
        [
          styled(text('bpl', 'Jan'), {
            base: { width: px(80), place: 'start' },
          }),
        ],
        { base: { width: px(400) } },
      ),
      container(
        'boxps',
        'box',
        undefined,
        [
          styled(text('bps', 'Jan'), {
            base: { width: px(80), place: 'start' },
          }),
        ],
        { base: { width: px(400) } },
      ),
      // Chart paired with an inherited month-label grid inside a dir="ltr" column
      container(
        'chartwrap',
        'column',
        { dir: 'ltr' },
        [
          {
            ...node('bar', 'shape'),
            props: {
              label: 'Monthly sales',
              geometry: {
                type: 'chart',
                chart: 'bar',
                view: [400, 160],
                labels: ['Jan', 'Feb', 'Mar'],
                series: [{ values: [10, 20, 30] }],
                dir: 'ltr',
              },
            },
          },
          container('chartmonths', 'grid', { cols: 3 }, [
            text('cm0', 'Jan'),
            text('cm1', 'Feb'),
            text('cm2', 'Mar'),
          ]),
        ],
        { base: { width: px(400) } },
      ),
      // Unchanged RTL sibling chart keeps default RTL bar order
      {
        ...node('barsib', 'shape'),
        props: {
          label: 'Sibling monthly sales',
          geometry: {
            type: 'chart',
            chart: 'bar',
            view: [400, 160],
            labels: ['Jan', 'Feb', 'Mar'],
            series: [{ values: [10, 20, 30] }],
          },
        },
        style: { base: { width: px(400) } },
      },
    ],
    {
      width: 1000,
      site: { languages: RTL },
      compile: { mode: 'measure' },
    },
    async p => {
      // Row: ltr orders Jan..Apr left-to-right; sibling orders right-to-left
      assert.deepEqual(await css(p, byId('rowltr'), ['direction']), {
        direction: 'ltr',
      })
      assert.deepEqual(await css(p, byId('rowsib'), ['direction']), {
        direction: 'rtl',
      })
      const rl = await Promise.all([0, 1, 2, 3].map(i => box(p, byId(`rl${i}`))))
      const rs = await Promise.all([0, 1, 2, 3].map(i => box(p, byId(`rs${i}`))))
      assert.ok(rl[0]!.x < rl[1]!.x && rl[1]!.x < rl[2]!.x && rl[2]!.x < rl[3]!.x)
      assert.ok(rs[0]!.x > rs[1]!.x && rs[1]!.x > rs[2]!.x && rs[2]!.x > rs[3]!.x)

      // Grid: ltr places columns left-to-right; sibling places right-to-left
      assert.deepEqual(await css(p, byId('gridltr'), ['direction']), {
        direction: 'ltr',
      })
      assert.deepEqual(await css(p, byId('gridsib'), ['direction']), {
        direction: 'rtl',
      })
      const gl = await Promise.all([0, 1, 2, 3].map(i => box(p, byId(`gl${i}`))))
      const gs = await Promise.all([0, 1, 2, 3].map(i => box(p, byId(`gs${i}`))))
      assert.ok(gl[0]!.x < gl[1]!.x && gl[1]!.x < gl[2]!.x && gl[2]!.x < gl[3]!.x)
      assert.ok(gs[0]!.x > gs[1]!.x && gs[1]!.x > gs[2]!.x && gs[2]!.x > gs[3]!.x)

      // Column: align:start and place:end follow the container's direction
      assert.deepEqual(await css(p, byId('colltr'), ['direction']), {
        direction: 'ltr',
      })
      assert.deepEqual(await css(p, byId('colsib'), ['direction']), {
        direction: 'rtl',
      })
      const colLtr = await box(p, byId('colltr'))
      const cl0 = await box(p, byId('cl0'))
      const clEnd = await box(p, byId('clend'))
      assert.ok(Math.abs(cl0.x - colLtr.x) <= 2)
      assert.ok(Math.abs(clEnd.x + clEnd.width - (colLtr.x + colLtr.width)) <= 2)

      const colSib = await box(p, byId('colsib'))
      const cs0 = await box(p, byId('cs0'))
      const csEnd = await box(p, byId('csend'))
      assert.ok(Math.abs(cs0.x + cs0.width - (colSib.x + colSib.width)) <= 2)
      assert.ok(Math.abs(csEnd.x - colSib.x) <= 2)

      // Box: inline-start floats order left-to-right in ltr box and right-to-left in rtl sibling
      assert.deepEqual(await css(p, byId('boxltr'), ['direction']), {
        direction: 'ltr',
      })
      assert.deepEqual(await css(p, byId('boxsib'), ['direction']), {
        direction: 'rtl',
      })
      const bl = await Promise.all([0, 1, 2, 3].map(i => box(p, byId(`bl${i}`))))
      const bs = await Promise.all([0, 1, 2, 3].map(i => box(p, byId(`bs${i}`))))
      assert.ok(bl[0]!.x < bl[1]!.x && bl[1]!.x < bl[2]!.x && bl[2]!.x < bl[3]!.x)
      assert.ok(bs[0]!.x > bs[1]!.x && bs[1]!.x > bs[2]!.x && bs[2]!.x > bs[3]!.x)
      const boxPl = await box(p, byId('boxpl'))
      const bpl = await box(p, byId('bpl'))
      const boxPs = await box(p, byId('boxps'))
      const bps = await box(p, byId('bps'))
      assert.ok(Math.abs(bpl.x - boxPl.x) <= 2)
      assert.ok(Math.abs(bps.x + bps.width - (boxPs.x + boxPs.width)) <= 2)

      // Chart bars and inherited month-label grid stay aligned left-to-right
      assert.deepEqual(await css(p, byId('chartmonths'), ['direction']), {
        direction: 'ltr',
      })
      const barXs = await p.evaluate<number[]>(
        `[...document.querySelectorAll('[data-id="bar"] rect[rx="4"]')].map(r => r.getBoundingClientRect().x)`,
      )
      assert.equal(barXs.length, 3)
      assert.ok(barXs[0]! < barXs[1]! && barXs[1]! < barXs[2]!)
      const cm = await Promise.all([0, 1, 2].map(i => box(p, byId(`cm${i}`))))
      assert.ok(cm[0]!.x < cm[1]!.x && cm[1]!.x < cm[2]!.x)
      const barSibXs = await p.evaluate<number[]>(
        `[...document.querySelectorAll('[data-id="barsib"] rect[rx="4"]')].map(r => r.getBoundingClientRect().x)`,
      )
      assert.equal(barSibXs.length, 3)
      assert.ok(barSibXs[0]! > barSibXs[1]! && barSibXs[1]! > barSibXs[2]!)
    },
  ))

test('nested overrides, inherited direction and CSS logical sides resolve against the effective container direction in Chromium', () =>
  openDoc(
    browser,
    [
      container(
        'outer',
        'box',
        { dir: 'ltr' },
        [
          container('inhrow', 'row', undefined, monthLabels('ir'), {
            base: { width: px(400), gap: 12 },
          }),
          styled(node('inhinset', 'box'), {
            base: {
              position: 'absolute',
              inset: { start: px(20), top: px(0) },
              width: px(40),
              height: px(20),
            },
          }),
          styled(node('inhstart', 'box'), {
            base: { width: px(40), height: px(20), place: 'start' },
          }),
          styled(node('inhend', 'box'), {
            base: { width: px(40), height: px(20), place: 'end' },
          }),
          styled(node('inhfade', 'box'), {
            base: { fade: 'start', width: px(100), height: px(20) },
          }),
          container(
            'inhdiv',
            'row',
            { divide: true },
            [text('id0', 'Jan'), text('id1', 'Feb')],
            { base: { width: px(200) } },
          ),
          // Nested override back to RTL inside outer LTR box
          container(
            'nestedrtl',
            'column',
            { dir: 'rtl' },
            [
              container('nestrow', 'row', undefined, monthLabels('nr'), {
                base: { width: px(400), gap: 12 },
              }),
              styled(node('nestinset', 'box'), {
                base: {
                  position: 'absolute',
                  inset: { start: px(20), top: px(0) },
                  width: px(40),
                  height: px(20),
                },
              }),
              styled(node('nestfade', 'box'), {
                base: { fade: 'start', width: px(100), height: px(20) },
              }),
              container(
                'nestdiv',
                'row',
                { divide: true },
                [text('nd0', 'Jan'), text('nd1', 'Feb')],
                { base: { width: px(200) } },
              ),
              // Deeper override back to LTR inside nested RTL column
              container('deepltr', 'grid', { cols: 4, dir: 'ltr' }, monthLabels('dl'), {
                base: { width: px(400), gap: 8 },
              }),
            ],
            { base: { position: 'relative', width: px(400) } },
          ),
        ],
        { base: { position: 'relative', width: px(400) } },
      ),
      // Front placement from start inside an LTR container on an RTL page
      container(
        'pinwrap',
        'box',
        { dir: 'ltr' },
        [
          {
            ...node('pinchild', 'box'),
            placement: { mode: 'front', from: 'start', x: 20, y: 0 },
            style: { base: { width: px(40), height: px(20) } },
          },
        ],
        { base: { width: px(400), height: px(40) } },
      ),
    ],
    {
      width: 1000,
      site: { languages: RTL },
      compile: { mode: 'measure' },
    },
    async p => {
      // Inherited LTR row
      assert.deepEqual(await css(p, byId('inhrow'), ['direction']), {
        direction: 'ltr',
      })
      const ir = await Promise.all([0, 1, 2, 3].map(i => box(p, byId(`ir${i}`))))
      assert.ok(ir[0]!.x < ir[1]!.x && ir[1]!.x < ir[2]!.x && ir[2]!.x < ir[3]!.x)

      // Logical inset.start, place:start/end and placement.from:start follow outer LTR
      const outer = await box(p, byId('outer'))
      const inhInset = await box(p, byId('inhinset'))
      const inhStart = await box(p, byId('inhstart'))
      const inhEnd = await box(p, byId('inhend'))
      assert.ok(Math.abs(inhInset.x - outer.x - 20) <= 1)
      assert.ok(Math.abs(inhStart.x - outer.x) <= 1)
      assert.ok(
        Math.abs(inhEnd.x + inhEnd.width - (outer.x + outer.width)) <= 1,
      )

      const pinWrap = await box(p, byId('pinwrap'))
      const pinChild = await box(p, byId('pinchild'))
      assert.ok(Math.abs(pinChild.x - pinWrap.x - 20) <= 1)

      // Logical fade:start fades from the left (to right) and divide draws border-left
      const inhFade = (await css(p, byId('inhfade'), ['maskImage'])).maskImage!
      assert.ok(inhFade.includes('to right'), inhFade)
      assert.deepEqual(
        await css(p, byId('id1'), ['borderLeftWidth', 'borderRightWidth']),
        { borderLeftWidth: '1px', borderRightWidth: '0px' },
      )

      // Nested RTL column overrides back to RTL
      assert.deepEqual(await css(p, byId('nestrow'), ['direction']), {
        direction: 'rtl',
      })
      const nr = await Promise.all([0, 1, 2, 3].map(i => box(p, byId(`nr${i}`))))
      assert.ok(nr[0]!.x > nr[1]!.x && nr[1]!.x > nr[2]!.x && nr[2]!.x > nr[3]!.x)

      const nested = await box(p, byId('nestedrtl'))
      const nestInset = await box(p, byId('nestinset'))
      assert.ok(
        Math.abs(nested.x + nested.width - (nestInset.x + nestInset.width) - 20) <=
          1,
      )
      const nestFade = (await css(p, byId('nestfade'), ['maskImage'])).maskImage!
      assert.ok(nestFade.includes('to left'), nestFade)
      assert.deepEqual(
        await css(p, byId('nd1'), ['borderLeftWidth', 'borderRightWidth']),
        { borderLeftWidth: '0px', borderRightWidth: '1px' },
      )

      // Deeper LTR grid overrides back to LTR
      assert.deepEqual(await css(p, byId('deepltr'), ['direction']), {
        direction: 'ltr',
      })
      const dl = await Promise.all([0, 1, 2, 3].map(i => box(p, byId(`dl${i}`))))
      assert.ok(dl[0]!.x < dl[1]!.x && dl[1]!.x < dl[2]!.x && dl[2]!.x < dl[3]!.x)
    },
  ))

test('on an LTR page props.dir rtl flips container order beside unchanged LTR siblings and omitted dir leaves output without dir attributes', () =>
  openDoc(
    browser,
    [
      container(
        'rowrtl',
        'row',
        { dir: 'rtl' },
        monthLabels('rr'),
        { base: { width: px(400), gap: 12 } },
      ),
      container(
        'rowdef',
        'row',
        undefined,
        monthLabels('rd'),
        { base: { width: px(400), gap: 12 } },
      ),
    ],
    {
      width: 1000,
      compile: { mode: 'measure' },
    },
    async p => {
      assert.deepEqual(await css(p, byId('rowrtl'), ['direction']), {
        direction: 'rtl',
      })
      assert.deepEqual(await css(p, byId('rowdef'), ['direction']), {
        direction: 'ltr',
      })
      assert.equal(
        await p.evaluate<string | null>(
          `${byId('rowdef')}.getAttribute('dir')`,
        ),
        null,
      )
      const rr = await Promise.all([0, 1, 2, 3].map(i => box(p, byId(`rr${i}`))))
      const rd = await Promise.all([0, 1, 2, 3].map(i => box(p, byId(`rd${i}`))))
      assert.ok(rr[0]!.x > rr[1]!.x && rr[1]!.x > rr[2]!.x && rr[2]!.x > rr[3]!.x)
      assert.ok(rd[0]!.x < rd[1]!.x && rd[1]!.x < rd[2]!.x && rd[2]!.x < rd[3]!.x)
    },
  ))
