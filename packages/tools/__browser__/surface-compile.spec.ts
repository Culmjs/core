// What `compileSurface` returns, drawn in a real shadow root. No script of Culm's runs: the harness is the whole renderer.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import {
  compilePage,
  compileSurface,
  writeHtml,
  type Data,
  type SiteDocument,
  type SurfaceProfile,
} from '@culmjs/core'
import { BASE_CSS } from '../../core/src/style/baseCss.ts'
import {
  forLayout,
  LAYOUT_WIDTH,
  vwToPx,
} from '../../core/src/compile/surfaceCss.ts'
import {
  n,
  PROFILE,
  surfaceDoc,
  surfaceRegistry,
} from '../../core/__tests__/surfaceKit.ts'
import { openBrowser, type Browser, type Page } from '../src/measure/browser.ts'

const ORIGIN = 'https://product.culm.invalid'
const LAYOUTS = ['desktop', 'tablet', 'phone'] as const
type Layout = (typeof LAYOUTS)[number]

let browser: Browser
let page: Page
let body = ''
let loads = 0
/** Every address the browser asked for. */
const requests: string[] = []
before(async () => {
  const o = await openBrowser()
  assert.ok(o.ok, o.ok ? '' : JSON.stringify(o.problems))
  browser = o.browser
  page = await browser.newPage()
  await page.answer(async url => {
    requests.push(url)
    return url.startsWith(`${ORIGIN}/page`)
      ? { type: 'text/html', body }
      : undefined
  })
})
after(async () => {
  await browser?.close()
})

async function load(html: string, width = 1400) {
  await page.setViewport(width, 900)
  body = html
  const r = await page.goto(`${ORIGIN}/page${loads++}`, 15_000)
  assert.ok(r.ok, r.problem)
}

/** A product's page: `host` inside `parent`, with the product's own rules. */
const product = (rules = '', width = 1200, wrap = 'div') =>
  `<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0}${rules}</style></head><body><${wrap} id="parent"><div id="host" style="width:${width}px"></div></${wrap}></body></html>`

type Drawn = { html: string; css: string }

/** The surface in a shadow root of `host`, as `window.root`. */
const mount = (s: Drawn) =>
  page.evaluate(`
    window.root = document.getElementById('host').attachShadow({ mode: 'open' })
    const sheet = new CSSStyleSheet()
    sheet.replaceSync(${JSON.stringify(s.css)})
    root.adoptedStyleSheets = [sheet]
    root.innerHTML = ${JSON.stringify(s.html)}
  `)

function surface(
  doc: SiteDocument,
  profile: SurfaceProfile = PROFILE,
  data?: Data,
): Drawn {
  const c = compileSurface(doc, {
    registry: surfaceRegistry(),
    profile,
    data,
  })
  assert.ok(c.ok, JSON.stringify(!c.ok && c.problems))
  return { html: writeHtml(c.tree), css: c.css }
}

const text = (id: string, label = id, more: object = {}) =>
  n(id, 'text', { props: { level: 'p', runs: [{ text: label }] }, ...more })

const LONG = 'A line of words long enough to wrap in a narrow column. '

const layoutDoc = () =>
  surfaceDoc(
    n('grid', 'grid', {
      props: { cols: 3, tabletCols: 2, phoneCols: 1 },
      children: [text('cell1', LONG), text('cell2'), text('cell3')],
    }),
    text('nophone', 'Not on a phone', { hide: { phone: true } }),
    text('fluid', 'Fluid', {
      style: { base: { fluidSize: { min: 16, max: 96 } } },
    }),
    n('half', 'box', {
      style: { base: { width: { n: 50, unit: 'vw' } } },
      children: [text('halftext', LONG)],
    }),
    n('fold', 'details', {
      props: { summary: 'More', foldOn: 'phone' },
      children: [text('folded', LONG)],
    }),
    text('last'),
  )

type Boxes = Record<string, number[]>

/** `[x, y, width, height]` of every `[data-id]` and of `.s-site`, relative to `.s-site`; and what shows the fold and the type size. */
async function boxes(scope: 'root' | 'document') {
  const r = await page.evaluate<{
    count: number
    boxes: Boxes
    folded: boolean
    fontSize: number
  }>(`(() => {
    const site = ${scope}.querySelector('.s-site')
    const o = site.getBoundingClientRect()
    const all = [...site.querySelectorAll('[data-id]')]
    const box = el => {
      const r = el.getBoundingClientRect()
      return [r.x - o.x, r.y - o.y, r.width, r.height]
    }
    return {
      count: all.length,
      boxes: { '.s-site': box(site), ...Object.fromEntries(all.map(el => [el.getAttribute('data-id'), box(el)])) },
      folded: !site.querySelector('[data-id="folded"]').checkVisibility(),
      fontSize: parseFloat(getComputedStyle(site.querySelector('[data-id="fluid"]')).fontSize),
    }
  })()`)
  assert.ok(r.count > 8, `only ${r.count} elements with an id`)
  assert.equal(Object.keys(r.boxes).length, r.count + 1, 'an id twice')
  return r
}

/** The ids more than 1 px apart, or on one side only. */
const apart = (expected: Boxes, actual: Boxes) =>
  [...new Set([...Object.keys(expected), ...Object.keys(actual)])].filter(
    id =>
      !expected[id] ||
      !actual[id] ||
      expected[id].some((v, i) => Math.abs(v - actual[id]![i]!) > 1),
  )

const pageOf = (doc: SiteDocument) => {
  const c = compilePage(doc, 'home', {
    registry: surfaceRegistry(),
    mode: 'measure',
  })
  assert.ok(c.ok, JSON.stringify(!c.ok && c.problems))
  return c
}

/** The compiled page's boxes at the layout's window width. */
async function reference(doc: SiteDocument, layout: Layout) {
  const { html } = pageOf(doc)
  const fixed = html.replace(
    '</head>',
    '<style>.s-site{min-height:0}</style></head>',
  )
  assert.notEqual(fixed, html)
  await load(fixed, LAYOUT_WIDTH[layout])
  return boxes('document')
}

async function drawnBoxes(s: Drawn, layout: Layout) {
  await load(product('', LAYOUT_WIDTH[layout]))
  await mount(s)
  return boxes('root')
}

test('each layout in a 1400 px window has the boxes of the compiled page at that window width', async () => {
  const doc = layoutDoc()
  const sizes: number[] = []
  for (const layout of LAYOUTS) {
    const width = LAYOUT_WIDTH[layout]
    const phone = layout === 'phone'
    const expected = await reference(doc, layout)
    // each feature is at work on the reference, so equal boxes say something
    const cells = ['cell1', 'cell2', 'cell3'].map(c => expected.boxes[c]![0])
    assert.equal(
      new Set(cells).size,
      { desktop: 3, tablet: 2, phone: 1 }[layout],
    )
    assert.equal(expected.boxes.nophone![3] === 0, phone, layout)
    assert.ok(Math.abs(expected.boxes.half![2]! - width / 2) <= 1, layout)
    assert.equal(expected.folded, phone, `${layout}: the details`)
    sizes.push(expected.fontSize)

    const actual = await drawnBoxes(
      surface(doc, { ...PROFILE, layout }),
      layout,
    )
    assert.deepEqual(
      apart(expected.boxes, actual.boxes).map(id => ({
        id,
        page: expected.boxes[id],
        surface: actual.boxes[id],
      })),
      [],
      layout,
    )
    assert.equal(actual.folded, expected.folded, layout)
    assert.ok(Math.abs(actual.fontSize - expected.fontSize) < 0.1, layout)
  }
  assert.equal(new Set(sizes).size, 3, `fluid type sizes ${sizes.join()}`)
})

test('control: the same css with its width queries left in differs at phone', async () => {
  const doc = layoutDoc()
  const made = surface(doc, { ...PROFILE, layout: 'phone' })
  const { css } = pageOf(doc)
  const sheet = css.slice(css.indexOf(BASE_CSS))
  const reset = made.css.slice(0, made.css.indexOf('}') + 1)
  const width = LAYOUT_WIDTH.phone
  const end = '.s-site{min-height:0}'
  // so the two sheets differ by `forLayout` and by nothing else
  assert.equal(reset + vwToPx(forLayout(sheet, 'phone'), width) + end, made.css)
  const expected = await reference(doc, 'phone')
  const actual = await drawnBoxes(
    { html: made.html, css: reset + vwToPx(sheet, width) + end },
    'phone',
  )
  const differ = apart(expected.boxes, actual.boxes)
  for (const id of ['cell2', 'nophone'])
    assert.ok(differ.includes(id), `${id} is among ${differ.join()}`)
  assert.equal(actual.folded, false, 'the query still holds the details open')
})

/** One of what a panel is likely to hold, so that many rules and variables are at work. */
const richDoc = () =>
  surfaceDoc(
    text('title', 'A title'),
    n('linked', 'text', {
      props: {
        level: 'p',
        runs: [
          { text: 'a ' },
          { text: 'link', link: { url: 'https://example.com/' } },
        ],
      },
    }),
    n('fm', 'form', {
      action: { name: 'save', description: 'Save the note' },
      children: [
        n('note', 'field', {
          props: { name: 'name', label: 'Note', key: 'note' },
        }),
        n('body', 'field', {
          props: { name: 'message', label: 'Body', key: 'body' },
        }),
        n('send', 'button', { props: { label: 'Send' } }),
      ],
    }),
    n('more', 'details', {
      props: { summary: 'More' },
      children: [text('moretext')],
    }),
    n('tbl', 'table', {
      children: [
        n('tr', 'table-row', {
          children: [n('td', 'table-cell', { children: [text('celltext')] })],
        }),
      ],
    }),
    n('rule', 'divider'),
    n('cols', 'grid', {
      props: { cols: 2, tabletCols: 2, phoneCols: 1 },
      children: [text('left'), text('right')],
    }),
    n('mark', 'shape', {
      props: {
        geometry: { type: 'rect', radius: 9 },
        fill: { from: 'brand', to: 'ink', angle: 90 },
      },
    }),
    n('items', 'list', {
      repeat: { source: 'tasks' },
      children: [
        n('item', 'column', {
          children: [
            n('itemtitle', 'text', {
              props: {
                level: 'p',
                runs: [{ text: '', bind: { from: 'item', field: 'title' } }],
              },
            }),
            n('done', 'button', {
              props: { label: 'Done' },
              action: { name: 'done', description: 'Mark done' },
            }),
          ],
        }),
      ],
    }),
  )
const ROWS: Data = {
  rows: {
    tasks: [
      { id: '1', title: 'Water the plants' },
      { id: '2', title: 'Post the letter' },
    ],
  },
}
const rich = () => surface(richDoc(), PROFILE, ROWS)

const PROPERTIES = [
  'letter-spacing',
  'word-spacing',
  'text-align',
  'text-transform',
  'white-space-collapse',
  'text-wrap-mode',
  'line-height',
  'color',
  'font-family',
  'font-size',
  'font-style',
  'font-weight',
  'cursor',
  'direction',
]
// `line-height` after `font`, which resets it
const HOSTILE = [
  'letter-spacing:7px',
  'word-spacing:11px',
  'text-align:right',
  'text-transform:uppercase',
  'white-space:pre',
  'font:italic 700 31px monospace',
  'line-height:4',
  'color:rgb(200,0,0)',
  'cursor:wait',
  'direction:rtl',
]

const names = (css: string, re: RegExp) => [
  ...new Set([...css.matchAll(re)].map(m => m[1]!)),
]

/** Every computed value of `.s-site`, of all under it and of their drawn pseudo-elements, plus the variables asked for. */
const values = (variables: string[]) =>
  page.evaluate<Record<string, string>>(`(() => {
    const out = {}
    const site = root.querySelector('.s-site')
    ;[site, ...site.querySelectorAll('*')].forEach((el, i) => {
      for (const pseudo of ['', '::before', '::after', '::marker']) {
        const s = getComputedStyle(el, pseudo || null)
        for (const p of new Set([...s, ...${JSON.stringify(variables)}]))
          out[i + ' ' + el.localName + pseudo + ' ' + p] = s.getPropertyValue(p)
      }
    })
    return out
  })()`)

const unequal = (a: Record<string, string>, b: Record<string, string>) =>
  [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(
    k => a[k] !== b[k],
  )

test("the product page's inherited styles and variables change no computed value of the surface", async () => {
  const s = rich()
  const reset = s.css.slice(0, s.css.indexOf('}') + 1)
  assert.match(reset, /^:where\(\.s-site\)\{all:initial;/)
  const named = names(reset, /;(--[\w-]+):initial/g)
  assert.ok(named.length, 'the reset names no variable')
  // not only those: one read without a fallback and set by no rule of the surface's would come from the product too
  const read = names(s.css + s.html, /var\(\s*(--[\w-]+)/g)
  const variables = [...new Set([...named, ...read])]
  const all = [...HOSTILE, ...variables.map(v => `${v}:13px`)]
  const rules = `body,#parent{${all.join(';')}}#host{${all.map(d => `${d}!important`).join(';')}}`

  await load(product())
  await mount(s)
  const blank = await values(variables)
  assert.ok(Object.keys(blank).length > 5000, 'too little was read')

  await load(product(rules))
  await mount(s)
  assert.deepEqual(
    await page.evaluate(`(() => {
      const h = getComputedStyle(document.getElementById('host'))
      return [h.letterSpacing, h.color, h.cursor, h.getPropertyValue(${JSON.stringify(variables[0])})]
    })()`),
    ['7px', 'rgb(200, 0, 0)', 'wait', '13px'],
    'the hostile rules are in force',
  )
  const hosted = await values(variables)
  assert.deepEqual(
    unequal(blank, hosted).map(k => `${k}: ${blank[k]} != ${hosted[k]}`),
    [],
  )

  // the controls: with less of the surface's own css, the product's values do come through
  const through = async (css: string) => {
    await load(product())
    await mount({ html: s.html, css })
    const plain = await values(variables)
    await load(product(rules))
    await mount({ html: s.html, css })
    const leaked = unequal(plain, await values(variables))
    return (end: string) => leaked.some(k => k.endsWith(` ${end}`))
  }
  const noReset = await through(s.css.slice(reset.length))
  // the wrapper's own rule sets a colour, so that one needs no reset; it is controlled below
  for (const p of PROPERTIES.filter(p => p !== 'color'))
    assert.ok(noReset(p), `${p} does not come through without the reset`)
  assert.ok(
    named.some(noReset),
    'no named variable comes through without the reset',
  )
  const noCss = await through('')
  assert.ok(noCss('color'), 'color does not come through with no css at all')
})

test('a hidden parent hides the surface', async () => {
  const s = rich()
  const seen = () =>
    page.evaluate<string[]>(
      `['title', 'send', 'note'].map(id => getComputedStyle(root.querySelector('[data-id="' + id + '"]')).visibility)`,
    )
  await load(product())
  await mount(s)
  assert.deepEqual(await seen(), ['visible', 'visible', 'visible'])
  await load(product('#parent{visibility:hidden}'))
  await mount(s)
  assert.deepEqual(await seen(), ['hidden', 'hidden', 'hidden'])
})

// in Node: a page that is leaving answers no evaluation
const settle = () => new Promise(r => setTimeout(r, 400))

/** Starts counting the surface's submits (none is cancelled) and marks the document, so a reload shows even at the same address. */
const watch = async () => {
  await page.evaluate(`
    window.submits = 0
    for (const f of root.querySelectorAll('form')) f.addEventListener('submit', () => submits++)
  `)
  await settle()
  return {
    href: await page.evaluate<string>('location.href'),
    requests: requests.length,
  }
}

/** What happened since `watch`: `submits` is undefined once the document has been replaced. */
async function since(start: Awaited<ReturnType<typeof watch>>) {
  await settle()
  const href = await page.evaluate<string>('location.href')
  return {
    submits: await page.evaluate<number | undefined>('window.submits'),
    moved: href !== start.href,
    requests: requests.slice(start.requests),
  }
}

const click = (id: string) =>
  page.evaluate(`root.querySelector('[data-id="${id}"]').click()`, {
    userGesture: true,
  })

/** A trusted Enter in the field of `id`. */
async function enter(id: string) {
  assert.ok(
    await page.evaluate(`(() => {
      const input = root.querySelector('[data-id="${id}"] input')
      input.focus()
      input.value = 'typed'
      return root.activeElement === input
    })()`),
    `the field of ${id} did not take the focus`,
  )
  await page.key('Enter', true)
  await page.key('Enter', false)
}

const STILL = (submits: number) => ({ submits, moved: false, requests: [] })

test('submitting a form and pressing a row button go nowhere', async () => {
  const s = rich()
  const rowButtons = s.html.match(/data-id="done~k[0-9a-f]+"/g)
  assert.equal(rowButtons?.length, 2, 'the keyed list is drawn')
  await load(product())
  await mount(s)
  const start = await watch()
  await click('send')
  assert.deepEqual(await since(start), STILL(1))
  await enter('note')
  assert.deepEqual(await since(start), STILL(2))
  await click('done~k31')
  assert.deepEqual(await since(start), STILL(2))

  // the control: without `method="dialog"` the same form does leave, so the harness would see it
  const html = s.html.replace(' method="dialog"', '')
  assert.notEqual(html, s.html)
  for (const press of [() => click('send'), () => enter('note')]) {
    await load(product())
    await mount({ html, css: s.css })
    const before = await watch()
    await press()
    const after = await since(before)
    assert.equal(after.moved, true)
    assert.equal(after.submits, undefined)
    assert.equal(after.requests.length, 1)
  }
})

/** One field, no action, and no button that submits. */
const singleField = () =>
  surface(
    surfaceDoc(
      n('plain', 'form', {
        children: [
          n('only', 'field', {
            props: { name: 'name', label: 'Only', key: 'only' },
          }),
        ],
      }),
    ),
  )

test('Enter in a single-field form with no action goes nowhere', async () => {
  const s = singleField()
  assert.doesNotMatch(s.html, /<button|type="submit"/)
  await load(product())
  await mount(s)
  const start = await watch()
  await enter('only')
  // the browser does submit it; `method="dialog"` outside a dialog does nothing
  assert.deepEqual(await since(start), STILL(1))
})

test("a surface inside the product's dialog does not close it", async () => {
  const cases = [
    { s: rich(), press: () => click('send') },
    { s: rich(), press: () => enter('note') },
    { s: singleField(), press: () => enter('only') },
  ]
  const open = () =>
    page.evaluate<boolean>(`document.getElementById('parent').open`)
  for (const show of ['show', 'showModal'])
    for (const { s, press } of cases) {
      await load(product('', 600, 'dialog'))
      await mount(s)
      await page.evaluate(`document.getElementById('parent').${show}()`)
      const start = await watch()
      await press()
      assert.deepEqual(await since(start), STILL(1), show)
      assert.equal(await open(), true, show)
    }
  // the control: a dialog form of the product's own, in the same dialog, does close it
  await load(product('', 600, 'dialog'))
  await page.evaluate(`
    const d = document.getElementById('parent')
    d.insertAdjacentHTML('beforeend', '<form method="dialog"><button id="own">Close</button></form>')
    d.showModal()
    document.getElementById('own').click()
  `)
  assert.equal(await open(), false)
})
