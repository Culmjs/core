// What `print: true` in site.json and the `print` layer come to in Chrome, with print media on.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { Motion, Node, Style } from '../src/index.ts'
import { LOOK, node, text } from '../__tests__/kit.ts'
import { openBrowser, type Browser } from '../../tools/src/measure/browser.ts'
import { PICTURE, box, css, openDoc } from './openDoc.ts'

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
    [
      ...nodes(),
      {
        ...node('night', 'button'),
        props: { label: 'Night' },
        on: [{ on: 'click', do: { scheme: 'dark' } }],
      } as Node,
    ],
    { site: { ...site, look: { ...LOOK, dark: 'light' } } },
    async p => {
      const ink = async () => (await css(p, at('Plain'), ['color'])).color
      const light = await ink()
      await p.evaluate(
        `[...document.querySelectorAll('button')].find(b => b.textContent === 'Night').click()`,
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

/** A drawn line; with `d` of several strokes, each is drawn on its own. */
const line = (id: string, d: string): Node => ({
  ...node(id, 'shape'),
  props: {
    geometry: { type: 'path', d, view: [100, 10] },
    stroke: { width: 2, color: 'ink' },
  },
  style: { base: { width: px(300), height: px(30) } },
})
const moving = (steps: object[], more: object = {}): Partial<Node> => ({
  motion: { trigger: 'scroll', steps, ...more } as Motion,
})
const step = (
  target: unknown,
  from: object,
  to: object,
  more: object = {},
) => ({
  target,
  from,
  to,
  durationMs: 300,
  ...more,
})

test('a printed page shows what a motion holds back as the motion leaves it, and an end that is not at rest stays', () =>
  openDoc(
    browser,
    [
      styled(node('gap', 'box', []), { base: { height: px(2000) } }),
      {
        ...node('kids', 'column', [
          text('k1', 'Dim one'),
          text('k2', 'Dim two'),
        ]),
        ...moving([
          step(
            'children',
            { opacity: 0.14 },
            { opacity: 1 },
            { staggerMs: 50 },
          ),
        ]),
      },
      {
        ...node('scene', 'column', [
          text('one', 'First'),
          text('two', 'Second'),
        ]),
        ...moving([
          step(
            { id: 'one' },
            { opacity: 0.4, xPx: 80 },
            { opacity: 1, xPx: 0 },
          ),
          step(
            { id: 'two' },
            { opacity: 0, scale: 0, rotateDeg: 45, blur: 8 },
            { opacity: 0.8, scale: 1.5, rotateDeg: 5, blur: 0 },
          ),
        ]),
      },
      {
        ...text('split', 'Letters fly in'),
        ...moving([
          step(
            'letters',
            { opacity: 0, yPx: 20 },
            { opacity: 1, yPx: 0 },
            { staggerMs: 20 },
          ),
        ]),
      },
      {
        ...text('masked', 'Words rise'),
        ...moving([
          step('words', { yPx: 40 }, { yPx: 0 }, { mask: true, staggerMs: 20 }),
        ]),
      },
      {
        ...line('oneline', 'M0 5 H100'),
        ...moving([step('path', { draw: 0 }, { draw: 1 })]),
      },
      {
        ...line('lines', 'M0 5 H40 M60 5 H100'),
        ...moving([step('path', { draw: 0 }, { draw: 1 })]),
      },
    ],
    { site, width: 718 },
    async p => {
      const look = (el: string) =>
        css(p, el, ['opacity', 'translate', 'scale', 'rotate', 'filter'])
      const dash = (nth: number) =>
        p.evaluate<string[]>(
          `[...document.querySelectorAll('.s-site svg')[${nth}].querySelectorAll('path')].map(e => { const c = getComputedStyle(e); return c.strokeDasharray + ' / ' + c.strokeDashoffset })`,
        )
      const frags = (words: string) =>
        p.evaluate<string[]>(
          `[...new Set([...[...document.querySelectorAll('.s-site p')].find(e => e.textContent.includes(${JSON.stringify(words)})).querySelectorAll('.cm-frag')].map(e => { const c = getComputedStyle(e); return c.opacity + ' ' + c.translate }))]`,
        )
      const still = {
        translate: '0px',
        scale: 'none',
        rotate: 'none',
        filter: 'none',
      }
      assert.equal((await look(at('Dim one'))).opacity, '0.14')
      assert.equal((await look(at('First'))).opacity, '0.4')
      assert.equal((await look(at('Second'))).scale, '0')
      const before = [await dash(0), await dash(1)]
      const held = [await frags('Letters'), await frags('Words')]
      assert.ok(
        held.every(f => f.length),
        JSON.stringify(held),
      )
      await p.setPrint(true)
      assert.equal((await look(at('Dim one'))).opacity, '1')
      assert.equal((await look(at('Dim two'))).opacity, '1')
      assert.deepEqual(await look(at('First')), { ...still, opacity: '1' })
      assert.deepEqual(await look(at('Second')), {
        opacity: '0.8',
        translate: 'none',
        // no larger than it is, or it would lie over what is beside it
        scale: '1',
        rotate: '5deg',
        filter: 'blur(0px)',
      })
      const after = [await dash(0), await dash(1)]
      const shown = [await frags('Letters'), await frags('Words')]
      assert.deepEqual(
        [before, held],
        [
          [['100px / 100px'], Array(3).fill('0px, 1px / 0px')],
          [['1 none', '0 0px 20px'], ['1 0px 40px']],
        ],
      )
      assert.deepEqual(
        [after, shown],
        [
          [['100px / 0px'], Array(3).fill('1px, 0px / 0px')],
          [['1 0px'], ['1 0px']],
        ],
      )
    },
  ))

test('a pinned scene prints at the height of what it holds, also from the middle of the pin', async () => {
  const scene = (id: string, own: Style['base']): Node =>
    ({
      ...node(id, 'box', [
        styled(node(`${id}in`, 'box', [text(`${id}t`, `Held ${id}`)]), {
          base: { height: px(300) },
        }),
      ]),
      style: { base: own },
      motion: {
        trigger: 'scroll',
        pinPx: 1500,
        steps: [step({ id: `${id}t` }, { xPx: 200 }, { xPx: 0 })],
      },
    }) as Node
  for (const [name, own, tall] of [
    ['content', { padding: [10, 0, 20, 0] }, 330],
    // the script holds the room of a block with a height of its own as a least height
    ['height', { height: px(400) }, 400],
    ['least', { minHeight: px(350) }, 350],
  ] as [string, Style['base'], number][])
    await openDoc(
      browser,
      [
        styled(node('gap', 'box', []), { base: { height: px(900) } }),
        scene('pinned', own),
        text('after', 'After'),
        styled(node('end', 'box', []), { base: { height: px(2000) } }),
      ],
      { site, width: 718 },
      async p => {
        const places = () =>
          p.evaluate<number[]>(
            `(() => { const t = ${at('Held pinned')}, stage = t.parentElement, o = stage.parentElement, top = o.getBoundingClientRect().top; return [o.offsetHeight, stage.getBoundingClientRect().top - top, ${at('After')}.getBoundingClientRect().top - top].map(Math.round) })()`,
          )
        await p.evaluate(`scrollTo(0, 1700)`)
        await p.evaluate(
          `new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`,
        )
        const [h, moved] = await places()
        assert.equal(h, tall + 1500, name)
        assert.ok(moved! > 500, `${name} ${moved}`)
        await p.setPrint(true)
        const [ph, pmoved, next] = await places()
        assert.deepEqual(
          [ph, pmoved],
          [tall, name === 'content' ? 10 : 0],
          name,
        )
        assert.ok(next! >= tall && next! < tall + 60, `${name} ${next}`)
        // cut in two, a scene of one screen would print its lower part over what follows
        assert.equal(
          (await css(p, `${at('Held pinned')}.parentElement`, ['breakInside']))
            .breakInside,
          'avoid',
        )
      },
    )
})

test('every panel of a set of tabs prints under the name of its tab, and a panel left out of print does not', () => {
  const tab = (id: string, label: string, to: string): Node => ({
    ...node(id, 'button'),
    props: { tabs: 'tab', label },
    on: [{ on: 'click', do: { set: 'v', to } }],
  })
  const panel = (
    id: string,
    kind: 'column' | 'row',
    is: string,
    print?: Style['print'],
  ): Node => ({
    ...node(id, kind, [
      text(`${id}t`, `Words of ${is}`),
      text(`${id}u`, 'More'),
    ]),
    props: { tabs: 'panel' },
    style: {
      base: { hidden: true },
      when: [{ state: 'v', is, decl: { hidden: false } }],
      ...(print ? { print } : {}),
    },
  })
  return openDoc(
    browser,
    [
      {
        ...node('set', 'column', [
          {
            ...node('bar', 'row', [
              tab('ta', 'Prices', 'a'),
              tab('tb', 'Hours "now"', 'b'),
              tab('tc', 'Map', 'c'),
            ]),
            props: { tabs: 'list' },
            style: { base: { padding: 8 } },
          },
          panel('pa', 'column', 'a'),
          panel('pb', 'row', 'b'),
          panel('pc', 'column', 'c', { hidden: true }),
        ]),
        state: [{ name: 'v', values: ['a', 'b', 'c'], initial: 'a' }],
      },
    ],
    { site, width: 718 },
    async p => {
      const high = async (is: string) =>
        (await box(p, at(`Words of ${is}`))).height
      const name = async (is: string) =>
        await css(
          p,
          `${at(`Words of ${is}`)}.parentElement`,
          ['content', 'display'],
          '::before',
        )
      assert.ok((await high('a')) > 0)
      assert.equal(await high('b'), 0)
      assert.equal((await name('a')).content, 'none')
      await p.setPrint(true)
      assert.ok((await high('a')) > 0 && (await high('b')) > 0)
      assert.equal(await high('c'), 0)
      // its tabs are buttons: an empty bar would be left
      assert.equal(
        (await box(p, `document.querySelector('[role=tablist]')`)).height,
        0,
      )
      assert.equal((await name('a')).content, '"Prices"')
      assert.equal((await name('b')).content, '"Hours \\"now\\""')
      // in a row the name stands over the blocks, which stay side by side
      const [words, more, whole] = [
        await box(p, at('Words of b')),
        await box(p, `${at('Words of b')}.nextElementSibling`),
        await box(p, `${at('Words of b')}.parentElement`),
      ]
      assert.equal(words.y, more.y)
      assert.ok(words.y >= whole.y + 15, `${words.y} in ${whole.y}`)
    },
  )
})

test('a printed page leaves out a video, an embed and a fixed bar, and keeps a sticky block in its place', () =>
  openDoc(
    browser,
    [
      { ...node('film', 'video'), props: { assetId: 'film' } },
      {
        ...node('emb', 'embed'),
        props: { provider: 'vimeo', id: '123456789' },
      },
      styled(node('fx', 'box', [text('fxt', 'Fixed')]), {
        base: { position: 'fixed', inset: { top: px(0) } },
      }),
      styled(node('st', 'box', [text('stt', 'Sticky')]), {
        base: { sticky: 'top' },
      }),
      styled(node('gap', 'box', []), { base: { height: px(2000) } }),
    ],
    {
      site,
      width: 718,
      compile: { links: { page: s => s, file: () => PICTURE } },
    },
    async p => {
      const fixed = `${at('Fixed')}.parentElement`
      const sticky = `${at('Sticky')}.parentElement`
      const parts = [
        `document.querySelector('video')`,
        `document.querySelector('.s-embed')`,
        fixed,
      ]
      for (const el of parts) assert.ok((await box(p, el)).height > 0, el)
      assert.equal((await css(p, sticky, ['position'])).position, 'sticky')
      await p.setPrint(true)
      for (const el of parts) assert.equal((await box(p, el)).height, 0, el)
      assert.deepEqual(await css(p, sticky, ['position', 'top']), {
        position: 'relative',
        top: '0px',
      })
      assert.ok((await box(p, sticky)).height > 0)
    },
  ))

test('a row that scrolls wraps in print, code wraps, clamped words print whole, and an overflow of the print layer wins', () => {
  const wide = (id: string, print?: Style['print']): Node =>
    styled(
      node(
        id,
        'row',
        [1, 2, 3].map(i =>
          styled(text(`${id}${i}`, `${id} ${i}`), {
            base: { width: px(400), minWidth: px(400) },
          }),
        ),
      ),
      {
        base: { overflow: 'scroll-x' },
        phone: { direction: 'row' },
        ...(print ? { print } : {}),
      },
    )
  return openDoc(
    browser,
    [
      wide('wraps'),
      wide('kept', { overflow: 'clip' }),
      ...(['whole', 'cut'] as const).map(id =>
        styled(text(id, `${id} ${'many words '.repeat(80)}`), {
          base: { clampLines: 2 },
          ...(id === 'cut' && { print: { clampLines: 1 } }),
        }),
      ),
      {
        ...text('code', ''),
        props: { level: 'code', runs: [{ text: 'const x = 1; '.repeat(40) }] },
      },
    ],
    { site, width: 718 },
    async p => {
      const y = async (words: string) => (await box(p, at(words))).y
      const code = `document.querySelector('pre')`
      const wide = () =>
        p.evaluate<boolean>(`${code}.scrollWidth > ${code}.clientWidth + 1`)
      assert.equal(await y('wraps 1'), await y('wraps 3'))
      assert.ok(await wide())
      const hides = (id: string) =>
        p.evaluate<boolean>(
          `(e => e.scrollHeight > e.clientHeight + 4)([...document.querySelectorAll('.s-site p')].find(e => e.textContent.startsWith('${id} ')))`,
        )
      assert.deepEqual([await hides('whole'), await hides('cut')], [true, true])
      await p.setPrint(true)
      assert.deepEqual(
        [await hides('whole'), await hides('cut')],
        [false, true],
      )
      assert.ok((await y('wraps 3')) > (await y('wraps 1')))
      assert.equal(await y('kept 1'), await y('kept 3'))
      assert.equal(
        (await css(p, `${at('kept 1')}.parentElement`, ['overflowX']))
          .overflowX,
        'clip',
      )
      assert.ok(!(await wide()))
    },
  )
})

test('no sheet ends after a heading, or inside a table row or a picture', () =>
  openDoc(
    browser,
    [
      {
        ...text('h', ''),
        props: { level: 'h2', runs: [{ text: 'Heading' }] },
      },
      node('tb', 'table', [
        node('tr', 'table-row', [
          node('td', 'table-cell', [text('tt', 'Cell')]),
        ]),
      ]),
      { ...node('pic', 'image'), props: { src: PICTURE, alt: 'Dark' } },
    ],
    { site },
    async p => {
      const breaks = () =>
        p.evaluate<string[]>(
          `['h2', 'tr', 'img'].map(s => { const c = getComputedStyle(document.querySelector('.s-site ' + s)); return c.breakAfter + ' ' + c.breakInside })`,
        )
      assert.deepEqual(await breaks(), Array(3).fill('auto auto'))
      await p.setPrint(true)
      assert.deepEqual(await breaks(), [
        'avoid auto',
        'auto avoid',
        'auto avoid',
      ])
    },
  ))
