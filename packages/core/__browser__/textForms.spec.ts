// What the text and layout forms of beta.11 come to in Chrome.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { Node } from '../src/index.ts'
import { defaultSiteStyles } from '../src/style/index.ts'
import { node, siteWith, text } from '../__tests__/kit.ts'
import {
  openBrowser,
  type Browser,
  type Page,
} from '../../tools/src/measure/browser.ts'
import { box, css, hover, openDoc, PICTURE } from './openDoc.ts'

let browser: Browser
before(async () => {
  const o = await openBrowser()
  assert.ok(o.ok, JSON.stringify(o))
  browser = o.browser
})
after(() => browser?.close())

const px = (n: number) => ({ n, unit: 'px' }) as const
/** The text of the page that starts with these words. */
const at = (words: string) =>
  `[...document.querySelectorAll('.s-site :is(p,h1,h2,h3)')].find(e => e.textContent.startsWith(${JSON.stringify(words)}))`
const styled = (n: Node, base: object, more: object = {}): Node =>
  ({ ...n, style: { base, ...more } }) as Node
const LONG =
  'Internationalisation notwithstanding, extraordinarily uncharacteristic misunderstandings characteristically accompany incomprehensibly disproportionate responsibilities.'

test('hyphens on a container make its justified text shorter, and a heading spans the columns with a rule between them', () =>
  openDoc(
    browser,
    [
      styled(node('a', 'box', [text('ta', `One ${LONG}`)]), {
        width: px(230),
        textAlign: 'justify',
      }),
      styled(node('b', 'box', [text('tb', `Two ${LONG}`)]), {
        width: px(230),
        textAlign: 'justify',
        hyphens: 'auto',
      }),
      styled(
        node('c', 'box', [
          styled(text('head', 'Across'), { spanColumns: true }),
          text('tc', `Three ${LONG} ${LONG} ${LONG}`),
        ]),
        {
          width: px(640),
          textColumns: { count: 2, gap: 40, rule: { width: 2, color: 'ink' } },
        },
      ),
    ],
    { centre: true },
    async p => {
      const [plain, cut] = [await box(p, at('One')), await box(p, at('Two'))]
      assert.ok(cut.height < plain.height, `${cut.height} < ${plain.height}`)
      assert.equal((await box(p, at('Across'))).width, 640)
      const c = await css(p, `${at('Three')}.parentElement`, [
        'columnCount',
        'columnGap',
        'columnRuleWidth',
      ])
      assert.deepEqual(c, {
        columnCount: '2',
        columnGap: '40px',
        columnRuleWidth: '2px',
      })
    },
  ))

test('overflow scroll pans both ways inside its box', () =>
  openDoc(
    browser,
    [
      styled(
        node('s', 'box', [
          styled(text('in', 'Wide'), { width: px(900), height: px(700) }),
        ]),
        { width: px(300), height: px(200), overflow: 'scroll' },
      ),
    ],
    {},
    async p => {
      const got = await p.evaluate<number[]>(
        `(() => { const e = ${at('Wide')}.parentElement; e.scrollTo(100, 120); return [e.scrollLeft, e.scrollTop] })()`,
      )
      assert.deepEqual(got, [100, 120])
    },
  ))

test('a Persian and an Arabic list count in their own digits', () =>
  openDoc(
    browser,
    [
      ...(['persian', 'arabic-indic'] as const).map(
        (marker, i) =>
          ({
            ...node(`l${i}`, 'list', [
              node(`r${i}`, 'box', [text(`t${i}`, `Item ${i}`)]),
            ]),
            props: { marker },
          }) as Node,
      ),
    ],
    {},
    async p => {
      // the width of the drawn number is that of the digit in the page's font
      const drawn = await p.evaluate<[string, number, number][]>(
        `[...document.querySelectorAll('ol')].map((ol, i) => {
          const li = ol.firstElementChild, s = document.createElement('span')
          const c = getComputedStyle(li, '::before')
          s.style.cssText = 'position:absolute;white-space:pre'; s.textContent = ['۱.', '١.'][i]
          li.append(s)
          return [c.content.match(/persian|arabic-indic/)[0], parseFloat(c.width), s.getBoundingClientRect().width]
        })`,
      )
      assert.deepEqual(
        drawn.map(d => d[0]),
        ['persian', 'arabic-indic'],
      )
      for (const [m, a, b] of drawn)
        assert.ok(Math.abs(a - b) < 1, `${m} ${a} ${b}`)
    },
  ))

const row = (id: string): Node =>
  node(id, 'table-row', [
    node(`${id}c`, 'table-cell', [text(`${id}t`, 'Cell')]),
  ])
/** The left edge and the width of what a selector finds first. */
const edges = (p: Page, sels: string[]) =>
  p.evaluate<Record<string, number[]>>(
    `Object.fromEntries(${JSON.stringify(sels)}.map(s => { const r = document.querySelector('.s-site ' + s).getBoundingClientRect(); return [s, [r.x, r.width]] }))`,
  )
for (const centre of [true, 'all'] as const)
  test(`centreMaxWidth ${centre}: ${centre === 'all' ? 'a text, a table, a details and a button are centred as a box is' : 'only the box is centred'}`, () =>
    openDoc(
      browser,
      [
        node('c', 'column', [
          styled(text('t', 'Words'), { maxWidth: px(600) }),
          styled(node('tb', 'table', [row('r')]), { maxWidth: px(600) }),
          styled(
            {
              ...node('d', 'details', [text('dt', 'Inside')]),
              props: { summary: 'More' },
            },
            { maxWidth: px(600) },
          ),
          styled(
            {
              ...node('b', 'button'),
              props: { label: 'Go', link: { url: '#' } },
            },
            { maxWidth: px(600), width: px(200) },
          ),
          styled(node('x', 'box', [text('xt', 'Box')]), { maxWidth: px(600) }),
        ]),
        // a box lays its blocks out down the page: the same words sit in its middle
        node('o', 'box', [
          styled(
            {
              ...text('h', 'Head'),
              props: { level: 'h2', runs: [{ text: 'Head' }] },
            },
            { maxWidth: px(600) },
          ),
        ]),
      ],
      { centre },
      async p => {
        const got = await edges(p, [
          'p',
          'table',
          'details',
          'a',
          'h2',
          'div:has(>p:only-child)',
        ])
        const at = (s: string, x: number, w: number) =>
          assert.deepEqual(got[s], [x, w], s)
        at('div:has(>p:only-child)', 300, 600)
        if (centre === 'all') {
          for (const s of ['p', 'table', 'details', 'h2']) at(s, 300, 600)
          at('a', 500, 200)
        } else
          for (const s of ['p', 'table', 'details', 'a', 'h2'])
            assert.equal(got[s]![0], 0, s)
      },
    ))

const shown = (p: Page, sel: string) =>
  p.evaluate<boolean>(
    `document.querySelector(${JSON.stringify(sel)}).checkVisibility({ visibilityProperty: true, contentVisibilityAuto: true })`,
  )
for (const [foldOn, end] of [
  ['phone', 600],
  ['sm', 639],
  ['md', 767],
  ['tablet', 1024],
] as const)
  test(`foldOn ${foldOn} and a side header fold up to ${end} px, as the ${foldOn} layer holds, and open one pixel wider`, async () => {
    for (const width of [end, end + 1])
      await openDoc(
        browser,
        [
          {
            ...node('d', 'details', [text('dt', 'Inside')]),
            props: { summary: 'More', foldOn },
          },
        ],
        {
          width,
          site: {
            header: node('hd', 'column', [
              {
                ...node('m', 'menu'),
                props: { which: 'menu', foldOn },
              },
              styled(
                {
                  ...text('hh', 'Name'),
                  props: { level: 'h2', runs: [{ text: 'Name' }] },
                },
                { color: 'ink' },
                { [foldOn]: { color: '#ff0000' } },
              ),
            ]),
          },
        },
        async p => {
          const folded = width === end
          assert.equal(await shown(p, 'nav summary'), folded, `menu ${width}`)
          assert.equal(await shown(p, 'nav a'), !folded, `links ${width}`)
          assert.equal(
            await shown(p, 'main details p'),
            !folded,
            `details ${width}`,
          )
          const { color } = await css(
            p,
            "document.querySelector('header h2')",
            ['color'],
          )
          assert.equal(color === 'rgb(255, 0, 0)', folded, `layer ${width}`)
          // the header is a bar here: its column is asked for below
          const h = await box(p, "document.querySelector('.s-header')")
          assert.equal(h.width, width)
        },
      )
  })

test('a side header stands from the width after the layer it folds on', async () => {
  for (const width of [1024, 1025])
    await openDoc(
      browser,
      [text('t', 'Page')],
      {
        width,
        site: {
          header: styled(node('hd', 'column', [text('ht', 'Name')]), {
            side: { width: 240, foldOn: 'tablet' },
          }),
        },
      },
      async p => {
        const h = await box(p, "document.querySelector('.s-header')")
        assert.deepEqual(
          [h.width, h.height > 700],
          width === 1025 ? [240, true] : [1024, false],
        )
      },
    )
})

const linked = (id: string, words: string): Node => ({
  ...text(id, words),
  props: {
    level: 'p',
    runs: [
      { text: 'Read ' },
      { text: words, link: { url: 'https://example.org' } },
    ],
  },
})
test('links: a colour and a line for the site, another in a dark column, at rest and on hover', () =>
  openDoc(
    browser,
    [
      linked('t1', 'plain'),
      styled(
        node('c', 'column', [
          linked('t2', 'dark'),
          styled(linked('t3', 'title'), {
            links: { underline: false, hover: { underline: true } },
          }),
        ]),
        { bg: '#000000', color: '#ffffff', links: { color: 'inherit' } },
      ),
    ],
    {
      site: {
        header: node('hd', 'column', [linked('ht', 'head')]),
        styles: {
          ...defaultSiteStyles(siteWith([]).look),
          links: { color: '#112233', hover: { color: '#445566' } },
        },
      },
    },
    async p => {
      const a = (words: string) =>
        `[...document.querySelectorAll('a')].find(e => e.textContent === '${words}')`
      const look = async (words: string) =>
        Object.values(await css(p, a(words), ['color', 'textDecorationLine']))
      const white = 'rgb(255, 255, 255)'
      assert.deepEqual(await look('plain'), ['rgb(17, 34, 51)', 'underline'])
      assert.deepEqual(await look('head'), ['rgb(17, 34, 51)', 'none'])
      assert.deepEqual(await look('dark'), [white, 'underline'])
      assert.deepEqual(await look('title'), [white, 'none'])
      for (const [words, want] of [
        ['plain', ['rgb(68, 85, 102)', 'underline']],
        ['head', ['rgb(68, 85, 102)', 'none']],
        // the site's hover colour was made for the light page
        ['dark', [white, 'underline']],
        ['title', [white, 'underline']],
      ] as const) {
        await hover(p, a(words))
        assert.deepEqual(await look(words), want, words)
      }
    },
  ))

/** Where each line of a text starts, and its first letters, from the page. */
const STARTS = `(e => {
  const r = document.createRange(), w = document.createTreeWalker(e, 4), lines = []
  for (let n; (n = w.nextNode()); )
    for (let i = 0; i < n.length; i++) {
      if (!n.data[i].trim()) continue
      r.setStart(n, i); r.setEnd(n, i + 1)
      const b = r.getBoundingClientRect(), last = lines[lines.length - 1]
      if (b.height < 40 && (!last || b.top - last.top > 8)) lines.push({ top: b.top, x: b.left - e.getBoundingClientRect().left })
    }
  return lines.map(l => Math.round(l.x))
})`
test('a drop cap is as tall as its lines, which start beside it; none takes it back on a phone', async () => {
  const words =
    'The tide comes in twice a day and nobody in the village has ever asked it to. It arrives under the doors, over the wall, along the lane, and leaves again before the bread is baked.'
  const doc = [
    styled(
      text('d', words),
      { width: px(300), dropCap: { lines: 3, color: 'brand' } },
      { phone: { dropCap: 'none' } },
    ),
  ]
  await openDoc(browser, doc, {}, async p => {
    const x = await p.evaluate<number[]>(`${STARTS}(${at('The tide')})`)
    // the letter itself, then the three lines beside it and the fourth under it
    assert.ok(x[1]! > 20 && x[1] === x[2] && x[2] === x[3], x.join())
    assert.equal(x[4], 0, x.join())
    const [cap, rest] = [
      await css(p, at('The tide'), ['color'], '::first-letter'),
      await css(p, at('The tide'), ['color']),
    ]
    assert.notDeepEqual(cap, rest)
  })
  await openDoc(browser, doc, { width: 390 }, async p => {
    const x = await p.evaluate<number[]>(`${STARTS}(${at('The tide')})`)
    assert.deepEqual(new Set(x), new Set([0]))
  })
})

test('a hanging quote mark leaves the first word at the edge, and stands in the line again where a layer says false', async () => {
  const doc = [
    styled(
      text('q', '“Nobody asked the tide to come in.”'),
      { hangQuotes: true, size: 40 },
      { phone: { hangQuotes: false } },
    ),
  ]
  const word = `(e => { const r = document.createRange(), t = e.childNodes[1]; r.setStart(t, 0); r.setEnd(t, 1); return r.getBoundingClientRect().left - e.getBoundingClientRect().left })(${at('“Nobody')})`
  await openDoc(browser, doc, {}, async p => {
    const x = await p.evaluate<number>(word)
    assert.ok(Math.abs(x) < 1, String(x))
  })
  await openDoc(browser, doc, { width: 390 }, async p => {
    assert.ok((await p.evaluate<number>(word)) > 5)
  })
})

test('centreMaxWidth all: in a column and in a box, a picture and a button keep their own width in the middle, and a button hidden on tablets stays hidden there', () => {
  const two = (id: string): Node[] => [
    styled(
      {
        ...node(`${id}i`, 'image'),
        props: { src: PICTURE, alt: id },
      },
      { maxWidth: px(600) },
    ),
    styled(
      {
        ...node(`${id}b`, 'button'),
        props: { label: 'Go', link: { url: `#${id}` } },
      },
      { maxWidth: px(600) },
    ),
    {
      ...node(`${id}h`, 'button'),
      props: { label: 'Not shown', link: { url: `https://example.org/${id}` } },
      style: { base: { maxWidth: px(600) }, tablet: { hidden: true } },
    },
  ]
  return openDoc(
    browser,
    [node('c', 'column', two('col')), node('x', 'box', two('box'))],
    { centre: 'all' },
    async p => {
      await p.evaluate(
        '(async () => { while (![...document.images].every(i => i.naturalWidth)) await new Promise(r => setTimeout(r, 20)); return 0 })()',
      )
      for (const id of ['col', 'box']) {
        const a = `a[href="#${id}"]`,
          img = `img[alt="${id}"]`
        const got = await edges(p, [a, img])
        assert.deepEqual(got[img], [500, 200], id)
        const [x, w] = got[a]!
        assert.ok(w! < 200, `${id}: the button is ${w} px wide`)
        assert.ok(Math.abs(x! + w! / 2 - 600) < 1, `${id}: ${x} + ${w}`)
      }
      await p.setViewport(800, 800)
      for (const id of ['col', 'box']) {
        const a = `a[href$="/${id}"]`
        assert.equal((await edges(p, [a]))[a]![1], 0)
      }
    },
  )
})

test('a form adds nothing to scroll to at the side of its dialog, whichever way the page reads', async () => {
  for (const dir of [undefined, 'rtl'] as const)
    await openDoc(
      browser,
      [
        {
          ...node('d', 'box', [
            text('h', 'Write', { props: { level: 'h2' } }),
            { ...node('f', 'form'), props: { formId: 'Contact' } },
          ]),
          props: { layer: 'dialog' },
          style: { base: { width: px(400) } },
        },
      ],
      { site: { languages: [{ code: 'fa', name: 'x', ...(dir && { dir }) }] } },
      async p => {
        const [wide, seen] = await p.evaluate<[number, number]>(
          "(() => { const d = document.querySelector('.s-trap').closest('dialog'); d.showModal(); return [d.scrollWidth, d.clientWidth] })()",
        )
        assert.ok(seen > 300, String(seen))
        assert.equal(wide, seen, dir)
      },
    )
})
