// Container props.dir: explicit ltr/rtl direction on row, column, grid and box in Chromium.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { Language, Node, Style } from '../src/index.ts'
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

const RTL: Language[] = [{ code: 'fa', dir: 'rtl' }]
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr']
const px = (n: number) => ({ n, unit: 'px' }) as const
const byId = (id: string) => `document.querySelector('[data-id="${id}"]')`
const mid = (r: { x: number; width: number }) => r.x + r.width / 2
const styled = (w: Node, style: Style): Node => ({ ...w, style })
const container = (
  id: string,
  kind: 'row' | 'column' | 'grid' | 'box',
  props: Node['props'] | undefined,
  children: Node[],
  style?: Style,
): Node => ({
  ...node(id, kind, children),
  ...(props ? { props } : {}),
  ...(style ? { style } : {}),
})
const labels = (p: string, float = false) =>
  MONTHS.map((m, i) =>
    float
      ? styled(text(`${p}${i}`, m), {
          base: { float: 'start', width: px(80), margin: 0 },
        })
      : text(`${p}${i}`, m),
  )
const barChart = (id: string): Node => ({
  ...node(id, 'shape'),
  props: {
    label: `Sales ${id}`,
    geometry: {
      type: 'chart',
      chart: 'bar',
      view: [366, 160],
      grid: false,
      labels: ['Jan', 'Feb', 'Mar'],
      series: [{ values: [10, 20, 30] }],
    },
  },
  style: { base: { width: px(366) } },
})
const barRects = (p: Page, id: string) =>
  p.evaluate<{ x: number; width: number }[]>(
    `[...document.querySelectorAll('[data-id="${id}"] rect[rx="4"]')].map(r => { const b = r.getBoundingClientRect(); return { x: b.x, width: b.width } })`,
  )

const checkOrder = async (
  p: Page,
  wrapId: string,
  prefix: string,
  dir: 'ltr' | 'rtl',
) => {
  assert.deepEqual(await css(p, byId(wrapId), ['direction']), {
    direction: dir,
  })
  const xs = (
    await Promise.all([0, 1, 2, 3].map(i => box(p, byId(`${prefix}${i}`))))
  ).map(b => b.x)
  for (let i = 0; i < 3; i++)
    assert.ok(
      dir === 'ltr' ? xs[i]! < xs[i + 1]! : xs[i]! > xs[i + 1]!,
      `${wrapId}: ${JSON.stringify(xs)}`,
    )
}

const checkEdges = async (
  p: Page,
  wrapId: string,
  startId: string,
  endId: string | undefined,
  dir: 'ltr' | 'rtl',
) => {
  assert.deepEqual(await css(p, byId(wrapId), ['direction']), {
    direction: dir,
  })
  const w = await box(p, byId(wrapId))
  const s = await box(p, byId(startId))
  const atLeft = (r: typeof w) => Math.abs(r.x - w.x) <= 2
  const atRight = (r: typeof w) =>
    Math.abs(r.x + r.width - (w.x + w.width)) <= 2
  assert.ok(dir === 'ltr' ? atLeft(s) : atRight(s), `${wrapId} start`)
  if (endId) {
    const e = await box(p, byId(endId))
    assert.ok(dir === 'ltr' ? atRight(e) : atLeft(e), `${wrapId} end`)
  }
}

const ORDER_CASES: readonly (readonly [
  'row' | 'grid' | 'box',
  Node['props'] | undefined,
  string,
  Style,
  boolean,
])[] = [
  [
    'row',
    undefined,
    'r',
    { base: { width: px(400), gap: 12, justify: 'start' } },
    false,
  ],
  ['grid', { cols: 4 }, 'g', { base: { width: px(400), gap: 8 } }, false],
  [
    'box',
    undefined,
    'b',
    { base: { width: px(400), minHeight: px(40) } },
    true,
  ],
]

test('on an RTL page month labels stay aligned in row, column, grid, box and under a chart while siblings remain RTL', () =>
  openDoc(
    browser,
    [
      ...ORDER_CASES.flatMap(([kind, props, k, style, float]) => [
        container(
          `${k}ltr`,
          kind,
          { ...props, dir: 'ltr' },
          labels(`${k}l`, float),
          style,
        ),
        container(`${k}sib`, kind, props, labels(`${k}s`, float), style),
      ]),
      ...(
        [
          ['colltr', 'cl', 'ltr'],
          ['colsib', 'cs', undefined],
        ] as const
      ).map(([id, k, dir]) =>
        container(
          id,
          'column',
          dir ? { dir } : undefined,
          [
            text(`${k}0`, 'Jan'),
            styled(text(`${k}end`, 'Dec'), { base: { place: 'end' } }),
          ],
          {
            base: { width: px(400), align: 'start', gap: 4 },
          },
        ),
      ),
      ...(
        [
          ['boxpl', 'bpl', 'ltr'],
          ['boxps', 'bps', undefined],
        ] as const
      ).map(([id, k, dir]) =>
        container(
          id,
          'box',
          dir ? { dir } : undefined,
          [styled(text(k, 'Jan'), { base: { width: px(80), place: 'start' } })],
          { base: { width: px(400) } },
        ),
      ),
      // Equal-slot, zero-margin chart + inherited month-label grid matching plot area (366 = 46 + 3*100 + 20)
      container(
        'chartwrap',
        'column',
        { dir: 'ltr' },
        [
          barChart('bar'),
          container(
            'chartmonths',
            'grid',
            { cols: 3 },
            ['Jan', 'Feb', 'Mar'].map((m, i) =>
              styled(text(`cm${i}`, m), {
                base: { margin: 0, textAlign: 'center' },
              }),
            ),
            { base: { width: px(366), padding: [0, 20, 0, 46], gap: 0 } },
          ),
        ],
        { base: { width: px(366), gap: 0 } },
      ),
      barChart('barsib'),
    ],
    { width: 1000, site: { languages: RTL }, compile: { mode: 'measure' } },
    async p => {
      for (const [, , k] of ORDER_CASES) {
        await checkOrder(p, `${k}ltr`, `${k}l`, 'ltr')
        await checkOrder(p, `${k}sib`, `${k}s`, 'rtl')
      }
      await checkEdges(p, 'colltr', 'cl0', 'clend', 'ltr')
      await checkEdges(p, 'colsib', 'cs0', 'csend', 'rtl')
      await checkEdges(p, 'boxpl', 'bpl', undefined, 'ltr')
      await checkEdges(p, 'boxps', 'bps', undefined, 'rtl')

      // Each external month label center must match its corresponding chart bar and equal-width slot
      assert.deepEqual(await css(p, byId('bar'), ['direction']), {
        direction: 'ltr',
      })
      assert.deepEqual(await css(p, byId('chartmonths'), ['direction']), {
        direction: 'ltr',
      })
      const svgBox = await box(p, byId('bar'))
      const monthsBox = await box(p, byId('chartmonths'))
      assert.ok(
        Math.abs(monthsBox.x - svgBox.x) <= 1 &&
          Math.abs(monthsBox.width - svgBox.width) <= 1,
      )
      const bars = await barRects(p, 'bar')
      assert.equal(bars.length, 3)
      const cm = await Promise.all([0, 1, 2].map(i => box(p, byId(`cm${i}`))))
      for (let i = 0; i < 3; i++) {
        const slotMid = svgBox.x + 46 + (i + 0.5) * 100
        assert.ok(
          Math.abs(mid(cm[i]!) - mid(bars[i]!)) <= 2,
          `month ${i}: label ${mid(cm[i]!)} vs bar ${mid(bars[i]!)}`,
        )
        assert.ok(
          Math.abs(mid(cm[i]!) - slotMid) <= 1,
          `month ${i}: label ${mid(cm[i]!)} vs slot ${slotMid}`,
        )
      }
      const sibSvg = await box(p, byId('barsib'))
      const sibBars = await barRects(p, 'barsib')
      assert.equal(sibBars.length, 3)
      assert.ok(
        mid(sibBars[0]!) > mid(sibBars[1]!) &&
          mid(sibBars[1]!) > mid(sibBars[2]!),
      )
      assert.ok(Math.abs(mid(sibBars[0]!) - (sibSvg.x + 366 - 46 - 49)) <= 2)
    },
  ))

test('nested overrides, inherited direction and CSS logical sides resolve against effective container direction in Chromium', () => {
  const insetBox = (id: string) =>
    styled(node(id, 'box'), {
      base: {
        position: 'absolute',
        inset: { start: px(20), top: px(0) },
        width: px(40),
        height: px(20),
      },
    })
  const fadeBox = (id: string) =>
    styled(node(id, 'box'), {
      base: { fade: 'start', width: px(100), height: px(20) },
    })
  const divRow = (id: string, p: string) =>
    container(
      id,
      'row',
      { divide: true },
      [text(`${p}0`, 'Jan'), text(`${p}1`, 'Feb')],
      { base: { width: px(200) } },
    )
  const mixDiv = (
    id: string,
    kind: 'row' | 'grid',
    childDir: 'ltr' | 'rtl',
    p: string,
  ) =>
    container(
      id,
      kind,
      kind === 'grid' ? { cols: 2, divide: true } : { divide: true },
      [
        container(`${p}0`, 'box', undefined, [text(`${p}0t`, 'A')]),
        container(`${p}1`, 'box', { dir: childDir }, [
          container(`${p}1r`, 'row', undefined, [
            text(`${p}1a`, 'Jan'),
            text(`${p}1b`, 'Feb'),
          ]),
        ]),
      ],
      { base: { width: px(240) } },
    )
  return openDoc(
    browser,
    [
      container(
        'outer',
        'box',
        { dir: 'ltr' },
        [
          container('inhrow', 'row', undefined, labels('ir'), {
            base: { width: px(400), gap: 12 },
          }),
          insetBox('inhinset'),
          styled(node('inhstart', 'box'), {
            base: { width: px(40), height: px(20), place: 'start' },
          }),
          styled(node('inhend', 'box'), {
            base: { width: px(40), height: px(20), place: 'end' },
          }),
          fadeBox('inhfade'),
          divRow('inhdiv', 'id'),
          mixDiv('mixlr', 'row', 'rtl', 'mlr'),
          mixDiv('mixlg', 'grid', 'rtl', 'mlg'),
          container(
            'nestedrtl',
            'column',
            { dir: 'rtl' },
            [
              container('nestrow', 'row', undefined, labels('nr'), {
                base: { width: px(400), gap: 12 },
              }),
              insetBox('nestinset'),
              fadeBox('nestfade'),
              divRow('nestdiv', 'nd'),
              mixDiv('mixrr', 'row', 'ltr', 'mrr'),
              mixDiv('mixrg', 'grid', 'ltr', 'mrg'),
              container(
                'deepltr',
                'grid',
                { cols: 4, dir: 'ltr' },
                labels('dl'),
                { base: { width: px(400), gap: 8 } },
              ),
            ],
            { base: { position: 'relative', width: px(400) } },
          ),
        ],
        { base: { position: 'relative', width: px(400) } },
      ),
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
    { width: 1000, site: { languages: RTL }, compile: { mode: 'measure' } },
    async p => {
      await checkOrder(p, 'inhrow', 'ir', 'ltr')
      await checkEdges(p, 'outer', 'inhstart', 'inhend', 'ltr')
      const outer = await box(p, byId('outer'))
      assert.ok(
        Math.abs((await box(p, byId('inhinset'))).x - outer.x - 20) <= 1,
      )
      assert.ok(
        Math.abs(
          (await box(p, byId('pinchild'))).x -
            (await box(p, byId('pinwrap'))).x -
            20,
        ) <= 1,
      )
      assert.ok(
        (await css(p, byId('inhfade'), ['maskImage'])).maskImage!.includes(
          'to right',
        ),
      )
      assert.deepEqual(
        await css(p, byId('id1'), ['borderLeftWidth', 'borderRightWidth']),
        { borderLeftWidth: '1px', borderRightWidth: '0px' },
      )

      await checkOrder(p, 'nestrow', 'nr', 'rtl')
      const nested = await box(p, byId('nestedrtl'))
      const ni = await box(p, byId('nestinset'))
      assert.ok(Math.abs(nested.x + nested.width - (ni.x + ni.width) - 20) <= 1)
      assert.ok(
        (await css(p, byId('nestfade'), ['maskImage'])).maskImage!.includes(
          'to left',
        ),
      )
      assert.deepEqual(
        await css(p, byId('nd1'), ['borderLeftWidth', 'borderRightWidth']),
        { borderLeftWidth: '0px', borderRightWidth: '1px' },
      )
      await checkOrder(p, 'deepltr', 'dl', 'ltr')

      // Mixed-direction divided row & grid draw the divider on the parent's start edge while nested contents follow their own direction
      for (const [prefix, border, childDir] of [
        ['mlr', { borderLeftWidth: '1px', borderRightWidth: '0px' }, 'rtl'],
        ['mlg', { borderLeftWidth: '1px', borderRightWidth: '0px' }, 'rtl'],
        ['mrr', { borderLeftWidth: '0px', borderRightWidth: '1px' }, 'ltr'],
        ['mrg', { borderLeftWidth: '0px', borderRightWidth: '1px' }, 'ltr'],
      ] as const) {
        assert.deepEqual(
          await css(p, byId(`${prefix}1`), [
            'borderLeftWidth',
            'borderRightWidth',
          ]),
          border,
          prefix,
        )
        assert.deepEqual(await css(p, byId(`${prefix}1r`), ['direction']), {
          direction: childDir,
        })
        const [a, b] = await Promise.all([
          box(p, byId(`${prefix}1a`)),
          box(p, byId(`${prefix}1b`)),
        ])
        assert.ok(childDir === 'ltr' ? a.x < b.x : a.x > b.x, prefix)
      }
    },
  )
})

test('on an LTR page props.dir rtl flips container order beside unchanged LTR siblings with omitted dir', () =>
  openDoc(
    browser,
    [
      container('rowrtl', 'row', { dir: 'rtl' }, labels('rr'), {
        base: { width: px(400), gap: 12 },
      }),
      container('rowdef', 'row', undefined, labels('rd'), {
        base: { width: px(400), gap: 12 },
      }),
    ],
    { width: 1000, compile: { mode: 'measure' } },
    async p => {
      await checkOrder(p, 'rowrtl', 'rr', 'rtl')
      await checkOrder(p, 'rowdef', 'rd', 'ltr')
      assert.equal(
        await p.evaluate<string | null>(
          `${byId('rowdef')}.getAttribute('dir')`,
        ),
        null,
      )
    },
  ))

test('forms inside directed scrolling containers and dialogs keep .s-trap inert and add no scroll overflow on LTR or RTL pages', async () => {
  const form = (id: string): Node => ({
    ...node(id, 'form', [
      { ...node(`${id}n`, 'field'), props: { name: 'name', label: 'Name' } },
      {
        ...node(`${id}ok`, 'button'),
        props: { label: 'Send', type: 'submit' },
      },
    ]),
    props: { formId: id },
  })
  const scrollBox: Style = {
    base: {
      position: 'relative',
      overflow: 'scroll',
      width: px(300),
      height: px(200),
    },
  }
  const dlg = (id: string, dir?: 'ltr' | 'rtl'): Node =>
    container(
      id,
      'box',
      { layer: 'dialog', ...(dir ? { dir } : {}) },
      [
        text(`${id}h`, 'Write', {
          props: { level: 'h2', runs: [{ text: 'Write' }] },
        }),
        form(`${id}f`),
      ],
      { base: { width: px(400) } },
    )

  for (const rtl of [false, true]) {
    const pageDir = rtl ? 'rtl' : 'ltr'
    const oppDir = rtl ? 'ltr' : 'rtl'
    await openDoc(
      browser,
      [
        container('oppbox', 'box', { dir: oppDir }, [form('oppf')], scrollBox),
        container(
          'samebox',
          'box',
          { dir: pageDir },
          [form('samef')],
          scrollBox,
        ),
        container('ctrlbox', 'box', undefined, [form('ctrlf')], scrollBox),
        // Nested reverse direction inside both a directed and an undirected positioned scroll ancestor
        container(
          'nestbox',
          'box',
          { dir: pageDir },
          [container('nestin', 'box', { dir: oppDir }, [form('nestf')])],
          scrollBox,
        ),
        container(
          'unestbox',
          'box',
          undefined,
          [container('unestin', 'box', { dir: oppDir }, [form('unestf')])],
          scrollBox,
        ),
        dlg('oppdlg', oppDir),
        dlg('ctrldlg'),
      ],
      {
        width: 1000,
        site: rtl ? { languages: RTL } : {},
        compile: { mode: 'measure' },
      },
      async p => {
        // Page itself gains no horizontal scroll range
        const [pageSw, pageCw] = await p.evaluate<[number, number]>(
          '[document.documentElement.scrollWidth, document.documentElement.clientWidth]',
        )
        assert.equal(pageSw, pageCw, `page ${pageDir}`)

        // Scrolling boxes (opposite, same-direction, undirected control, and nested reverse)
        for (const [boxId, formId, directed] of [
          ['oppbox', 'oppf', true],
          ['samebox', 'samef', true],
          ['ctrlbox', 'ctrlf', false],
          ['nestbox', 'nestf', true],
          ['unestbox', 'unestf', true],
        ] as const) {
          const info = await p.evaluate<{
            sw: number
            cw: number
            sh: number
            ch: number
            ariaHidden: string | null
            inert: boolean
            tabIndex: number
            auto: string | null
            hasWebsite: boolean
            websiteVal: unknown
            focused: boolean
            clipPath: string
            left: string
            right: string
            w: string
            h: string
            ov: string
          }>(`(() => {
            const box = ${byId(boxId)}, form = ${byId(formId)}
            const trap = form.querySelector('.s-trap'), input = trap.querySelector('input[name="website"]')
            input.focus()
            const cs = getComputedStyle(trap), fd = new FormData(form)
            return {
              sw: box.scrollWidth, cw: box.clientWidth, sh: box.scrollHeight, ch: box.clientHeight,
              ariaHidden: trap.getAttribute('aria-hidden'), inert: trap.inert,
              tabIndex: input.tabIndex, auto: input.getAttribute('autocomplete'),
              hasWebsite: fd.has('website'), websiteVal: fd.get('website'),
              focused: trap.contains(document.activeElement),
              clipPath: cs.clipPath, left: cs.left, right: cs.right, w: cs.width, h: cs.height, ov: cs.overflow,
            }
          })()`)
          assert.ok(info.cw > 200, `${pageDir} ${boxId} cw=${info.cw}`)
          assert.equal(info.sw, info.cw, `${pageDir} ${boxId} scrollWidth`)
          assert.equal(info.sh, info.ch, `${pageDir} ${boxId} scrollHeight`)
          assert.equal(info.ariaHidden, 'true')
          assert.equal(info.inert, true)
          assert.equal(info.tabIndex, -1)
          assert.equal(info.auto, 'off')
          assert.equal(info.hasWebsite, true)
          assert.equal(info.websiteVal, '')
          assert.equal(info.focused, false)
          assert.equal(info.w, '1px')
          assert.equal(info.h, '1px')
          assert.equal(info.ov, 'hidden')
          if (directed) {
            assert.equal(info.clipPath, 'inset(50%)', `${pageDir} ${boxId}`)
            assert.ok(
              parseFloat(info.left) >= 0 && parseFloat(info.right) >= 0,
              `${pageDir} ${boxId}: ${info.left} / ${info.right}`,
            )
          } else {
            assert.equal(info.clipPath, 'none', `${pageDir} ${boxId}`)
            assert.equal(rtl ? info.right : info.left, '-9999px')
          }
        }

        // Dialogs (opposite-direction and undirected control): no scroll overflow and trap never receives focus
        for (const [dlgId, formId, directed] of [
          ['oppdlg', 'oppdlgf', true],
          ['ctrldlg', 'ctrldlgf', false],
        ] as const) {
          const info = await p.evaluate<{
            sw: number
            cw: number
            trapFocused: boolean
            activeName: string | null
            hasWebsite: boolean
            clipPath: string
          }>(`(() => {
            const d = ${byId(dlgId)}, form = ${byId(formId)}
            d.showModal()
            const trap = form.querySelector('.s-trap'), input = trap.querySelector('input[name="website"]')
            const trapFocused = trap.contains(document.activeElement)
            const activeName = document.activeElement?.getAttribute?.('name') ?? null
            input.focus()
            const afterFocus = trap.contains(document.activeElement)
            const res = {
              sw: d.scrollWidth, cw: d.clientWidth,
              trapFocused: trapFocused || afterFocus, activeName,
              hasWebsite: new FormData(form).has('website'),
              clipPath: getComputedStyle(trap).clipPath,
            }
            d.close()
            return res
          })()`)
          assert.ok(info.cw > 300, `${pageDir} ${dlgId} cw=${info.cw}`)
          assert.equal(info.sw, info.cw, `${pageDir} ${dlgId} scrollWidth`)
          assert.equal(info.trapFocused, false, `${pageDir} ${dlgId} focus`)
          assert.equal(info.activeName, 'name', `${pageDir} ${dlgId} active`)
          assert.equal(info.hasWebsite, true, `${pageDir} ${dlgId} FormData`)
          assert.equal(
            info.clipPath,
            directed ? 'inset(50%)' : 'none',
            `${pageDir} ${dlgId} clipPath`,
          )
        }
      },
    )
  }
})
