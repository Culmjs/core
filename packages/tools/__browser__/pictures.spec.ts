import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { extname } from 'node:path'
import test, { type TestContext } from 'node:test'
import { crc32, deflateSync } from 'node:zlib'
import {
  API_VERSION,
  compilePage,
  createRegistry,
  type CompileOptions,
  type Node,
} from '@culmjs/core'
import { node, siteWith, text } from '../../core/__tests__/kit.ts'
import { WIDTH_LAYERS } from '../../core/src/document/layers.ts'
import { PICTURE_FILES } from '../__tests__/fixtures/pictures.ts'
import { openBrowser } from '../src/measure/browser.ts'
import { MIME, mediaPictures } from '../src/shared.ts'

/** A black PNG of the size asked for. The zeros are also each line's filter, which Firefox checks. */
function png(w: number, h: number): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const out = Buffer.alloc(data.length + 12)
    out.writeUInt32BE(data.length, 0)
    body.copy(out, 4)
    out.writeUInt32BE(crc32(body), data.length + 8)
    return out
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(w, 0)
  head.writeUInt32BE(h, 4)
  head[8] = 8
  return Buffer.concat([
    Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'),
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(Buffer.alloc((w + 1) * h))),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

const px = (n: number) => ({ n, unit: 'px' }) as const
const pc = (n: number) => ({ n, unit: '%' }) as const
const links = { page: (s: string) => s, file: (id: string) => `/assets/${id}` }
/** `1200x800.png` and, for each, a copy of half the width. */
const SIZES = [
  [1200, 800],
  [600, 900],
  [200, 100],
] as const
const pictures = mediaPictures(
  SIZES.flatMap(([w, h]) => [
    { path: `assets/${w}x${h}.png`, width: w, height: h },
    { path: `assets/${w}x${h}-${w / 2}w.png`, width: w / 2, height: h / 2 },
  ]),
)
const sizeOf = (url: string) => {
  const [, w, h, copy] = /(\d+)x(\d+)(?:-(\d+)w)?\.png/.exec(url)!
  return copy ? ([+copy, (+copy * +h!) / +w!] as const) : ([+w!, +h!] as const)
}

/**
 * A browser and a local server for one test. `open` gives a page of `width` for the html, whose pictures wait until `release`; `asked`
 * lists the pictures requested.
 */
async function browserOf(t: TestContext) {
  let html = ''
  let asked: string[] = []
  let held: (() => void)[] | undefined
  let files: (path: string) => Buffer | undefined = () => undefined
  const server = createServer((req, res) => {
    const url = req.url!
    if (url === '/')
      return void res.setHeader('content-type', 'text/html').end(html)
    const file = files(url)
    if (!file && !url.endsWith('.png')) return void res.writeHead(404).end()
    asked.push(url)
    const answer = () =>
      res
        .setHeader('content-type', MIME[extname(url)]!)
        .end(file ?? png(...sizeOf(url)))
    if (held) held.push(answer)
    else answer()
  })
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
  const b = await openBrowser()
  assert.ok(b.ok, JSON.stringify(b))
  t.after(async () => {
    await b.browser.close()
    server.close()
    server.closeAllConnections()
  })
  const { port } = server.address() as AddressInfo
  return async (width: number, page: string, serve = files, ratio = 1) => {
    html = page
    asked = []
    held = []
    files = serve
    const p = await b.browser.newPage()
    await p.unblock()
    await p.setViewport(width, 800, ratio)
    const release = () => {
      held?.forEach(f => f())
      held = undefined
    }
    const go = () => p.goto(`http://127.0.0.1:${port}/`, 30000)
    return { p, asked, release, go }
  }
}

const compiled = (nodes: Node[], o: Partial<CompileOptions> = {}) => {
  const r = compilePage(siteWith(nodes), 'home', {
    registry: createRegistry(),
    links,
    limits: { css: false },
    ...o,
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r.html
}

const PICTURES: Record<string, Partial<Node>> = {
  plain: {},
  width: { props: { width: 300 } },
  height: { props: { height: 90 } },
  both: { props: { width: 300, height: 90 } },
  bothcover: { props: { width: 300, height: 90, fit: 'cover' } },
  aspect: { style: { base: { aspect: 1 } } },
  aspectcover: {
    props: { fit: 'cover' },
    style: { base: { aspect: 1, width: pc(100) } },
  },
  full: { style: { base: { width: pc(100) } } },
  half: { style: { base: { width: pc(50) } } },
  fixed: { style: { base: { width: px(120) } } },
  fixedphone: {
    style: { base: { width: px(120) }, phone: { width: pc(100) } },
  },
  phoneonly: { style: { phone: { width: pc(100) } } },
  tall: { style: { base: { height: px(90) } } },
  crop: {
    props: { fit: 'cover' },
    style: { base: { width: pc(100), height: px(90) } },
  },
  maxh: { style: { base: { maxHeight: px(90) } } },
  minw: { style: { base: { minWidth: px(260) } } },
  maxw: { style: { base: { maxWidth: px(150) } } },
  place: { style: { base: { place: 'center' } } },
  start: { slot: { align: 'start' } },
  grow: { slot: { grow: 1 } },
  padding: { style: { base: { padding: 12 } } },
  border: { style: { base: { border: { width: 3, color: 'ink' } } } },
  borderphone: { style: { phone: { borderWidth: 3 } } },
  widthpadding: { style: { base: { width: px(120), padding: 12 } } },
  fitwidth: { style: { base: { width: 'fit' } } },
  fillfit: { style: { base: { width: 'fill', height: 'fit' } } },
  fitheight: { style: { base: { height: 'fit' } } },
  maxnone: {
    props: { height: 90 },
    style: { base: { maxWidth: 'none' } },
  },
  link: { props: { link: { url: 'https://example.com' } } },
}
type Parent = (id: string, kids: Node[]) => Node
const styled = (n: Node, more: Partial<Node>): Node => ({ ...n, ...more })
const PARENTS: Record<string, Parent> = {
  box: (id, k) => node(id, 'box', k),
  column: (id, k) => node(id, 'column', k),
  centred: (id, k) =>
    styled(node(id, 'column', k), { style: { base: { align: 'center' } } }),
  turned: (id, k) =>
    styled(node(id, 'column', k), {
      style: { base: { align: 'center' }, phone: { align: 'stretch' } },
    }),
  row: (id, k) => node(id, 'row', k),
  rowcentred: (id, k) =>
    styled(node(id, 'row', k), { style: { base: { align: 'center' } } }),
  rowalways: (id, k) =>
    styled(node(id, 'row', k), {
      style: {
        base: { align: 'start', gap: 8 },
        phone: { direction: 'row' },
      },
    }),
  grid: (id, k) =>
    styled(node(id, 'grid', k), {
      props: { cols: 2, phoneCols: 2 },
    }),
  gridstretch: (id, k) =>
    styled(node(id, 'grid', k), {
      props: { cols: 2, phoneCols: 2 },
      style: { base: { align: 'stretch' } },
    }),
  fit: (id, k) =>
    styled(node(id, 'column', k), { style: { base: { width: 'fit' } } }),
  // two columns that share a row by their content
  shared: (id, k) =>
    styled(
      node(
        id,
        'row',
        k.map((x, i) => node(`${id}c${i}`, 'column', [x])),
      ),
      { style: { phone: { direction: 'row' } } },
    ),
  cards: (id, k) =>
    styled(
      node(
        id,
        'row',
        k.map((x, i) => node(`${id}c${i}`, 'column', [x], { grow: 1 })),
      ),
      { style: { phone: { direction: 'row' } } },
    ),
  // a box is a column at a width where one of its children has an order
  ...Object.fromEntries(
    WIDTH_LAYERS.map((l): [string, Parent] => [
      `order ${l}`,
      (id, [a, b, words]) =>
        node(id, 'box', [a!, b!, { ...words!, style: { [l]: { order: -1 } } }]),
    ]),
  ),
}

/** Every picture in the parent, each beside one of another shape and beside words. */
const cases = (parent: Parent, w: number, h: number): Node[] =>
  Object.values(PICTURES).map((more, i) => {
    const one = styled(node(`p${i}`, 'image'), {
      ...more,
      props: { assetId: `${w}x${h}.png`, alt: 'A', ...more.props },
    })
    const other = styled(node(`o${i}`, 'image'), {
      props: { assetId: '600x900.png', alt: 'B' },
    })
    const made = parent(`s${i}`, [
      one,
      other,
      text(`t${i}`, 'A few words beside it'),
    ])
    // only a row or a column takes the slot
    if (made.kind === 'box' || made.kind === 'grid') one.slot = {}
    return made
  })
const BOXES = `(() => [...document.images].map(i => { const r = i.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round).join(' ') }))()`
/** Each case's markup, and the boxes of its pictures from its own corner. */
const SECTIONS = `[...document.querySelector('main').firstElementChild.children].map(s => { const o = s.getBoundingClientRect(); return { html: s.outerHTML, at: [...s.querySelectorAll('img')].map(i => { const r = i.getBoundingClientRect(); return [r.x - o.x, r.y - o.y, r.width, r.height].map(Math.round).join(' ') }).join(', ') } })`
const LOADED = `(async () => { for (let n = 0; n < 400; n++) { if ([...document.images].every(i => i.complete && i.naturalWidth)) break; await new Promise(r => setTimeout(r, 25)) } await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); return [...document.images].filter(i => !i.complete || !i.naturalWidth).length })()`

type Opened = Awaited<ReturnType<Awaited<ReturnType<typeof browserOf>>>>
/** The boxes before any picture has come, and once all have. */
async function boxes({ p, go, release }: Opened) {
  let before: string[] = []
  // the page is laid out while its pictures wait, as on a network
  const early = (async () => {
    for (let n = 0; n < 200 && !before.length; n++) {
      await new Promise(r => setTimeout(r, 25))
      before = await p
        .evaluate<string[]>(
          `document.querySelector('.s-site') && document.readyState !== 'loading' ? ${BOXES} : []`,
        )
        .catch(() => [])
    }
    release()
  })()
  assert.ok((await go()).ok)
  await early
  assert.equal(await p.evaluate(LOADED), 0)
  return { before, after: await p.evaluate<string[]>(BOXES) }
}

for (const [width, ratio] of [
  [390, 1],
  [390, 2],
  [390, 3],
  [1280, 1],
  [1280, 2],
] as const)
  test(`a size read from the file moves no loaded picture, at ${width} px and ${ratio} pixels for each`, async t => {
    const open = await browserOf(t)
    const wrong: string[] = []
    let compared = 0
    for (const [name, parent] of Object.entries(PARENTS))
      for (const [w, h] of [SIZES[0], SIZES[2]]) {
        const seen: { html: string; at: string }[][] = []
        for (const known of [undefined, pictures]) {
          const html = compiled(cases(parent, w, h), { pictures: known })
          const s = await open(width, eager(html), undefined, ratio)
          await boxes(s)
          seen.push(await s.p.evaluate(SECTIONS))
          await s.p.close()
        }
        Object.keys(PICTURES).forEach((k, i) => {
          const [today, sized] = seen.map(x => x[i]!)
          // Safari's height of a stretched picture depends on which file came first, so what is written alike is not compared
          if (today!.html === sized!.html) return
          compared++
          if (today!.at === sized!.at) return
          // Safari draws this one as high as its file, whatever its width, until a size is written
          const shape = (at: string) => {
            const [, , wide, high] = at.split(/[ ,]+/).map(Number)
            return Math.abs((wide! * h) / w - high!) <= 1
          }
          if (k !== 'fillfit' || shape(today!.at) || !shape(sized!.at))
            wrong.push(`${name} ${w}x${h} ${k}: ${today!.at} -> ${sized!.at}`)
        })
      }
    assert.ok(compared > 200, `${compared} compared`)
    assert.deepEqual(wrong, [])
  })

const eager = (html: string) =>
  html.replaceAll(' loading="lazy" decoding="async"', '')

test('a picture keeps its place while it loads: in a block, in a column, as wide as its column, and in a list from data', async t => {
  const open = await browserOf(t)
  const registry = createRegistry()
  registry.use({
    name: 'photos',
    version: 1,
    api: [API_VERSION],
    runs: ['build'],
    trust: 'declarative',
    sources: [{ name: 'photos', fields: { photo: 'text' }, sample: [] }],
  })
  const image = (id: string, more: Partial<Node> = {}): Node => ({
    ...node(id, 'image'),
    props: { assetId: '1200x800.png', alt: 'A' },
    ...more,
  })
  const row = styled(node('item', 'column'), {
    children: [
      image('photo', {
        props: { alt: 'A' },
        bind: { src: { from: 'item', field: 'photo' } },
      }),
      text('words', 'A caption'),
    ],
  })
  const html = compiled(
    [
      node('b', 'box', [
        image('small', { props: { assetId: '200x100.png', alt: 'A' } }),
      ]),
      node('c', 'column', [
        image('col'),
        image('start', { slot: { align: 'start' } }),
        image('full', { style: { base: { width: pc(100) } } }),
      ]),
      styled(node('list', 'list', [row]), {
        repeat: { source: 'photos' },
      }),
      image('abs', { props: { src: '/assets/600x900.png', alt: 'A' } }),
    ],
    {
      registry,
      pictures,
      data: {
        rows: {
          photos: SIZES.map(([w, h]) => ({ photo: `${w}x${h}.png` })),
        },
      },
    },
  )
  for (const width of [390, 1280]) {
    const { before, after } = await boxes(await open(width, eager(html)))
    assert.equal(after.length, 8)
    assert.deepEqual(before, after, `${width}`)
  }
})

test('a phone loads the small copy of a picture, and one far below only when it is scrolled to; a hidden one waits', async t => {
  const open = await browserOf(t)
  const image = (id: string, file: string, more: Partial<Node> = {}): Node => ({
    ...node(id, 'image'),
    props: { assetId: file, alt: 'A' },
    ...more,
  })
  const html = compiled(
    [
      node('a', 'column', [image('first', '1200x800.png')]),
      image('gone', '200x100.png', { style: { base: { hidden: true } } }),
      ...Array.from({ length: 10 }, (_, i) =>
        styled(node(`gap${i}`, 'box'), {
          style: { base: { height: px(2000) } },
        }),
      ),
      image('far', '600x900.png'),
    ],
    { pictures },
  )
  for (const [width, first, far] of [
    [390, '1200x800-600w', '600x900'],
    [1280, '1200x800', '600x900'],
  ] as const) {
    const s = await open(width, html)
    s.release()
    assert.ok((await s.go()).ok)
    await new Promise(r => setTimeout(r, 500))
    assert.deepEqual(s.asked, [`/assets/${first}.png`])
    await s.p.evaluate('scrollTo(0, document.body.scrollHeight)')
    await new Promise(r => setTimeout(r, 1000))
    assert.equal(s.asked.length, 2, s.asked.join())
    assert.ok(s.asked[1]!.startsWith(`/assets/${far}`), s.asked.join())
  }
})

/** The pictures in the window that are not drawn, by `alt`. */
const BLANK = `[...document.images].filter(i => { const r = i.getBoundingClientRect(); return i.checkVisibility() && r.right > 0 && r.left < innerWidth && r.bottom > 0 && r.top < innerHeight && !(i.complete && i.naturalWidth) }).map(i => i.alt)`
const settle = (ms: number) => new Promise(r => setTimeout(r, ms))

test('the pictures that load at once are the ones a visitor sees first, whatever hides and shows them', async t => {
  const open = await browserOf(t)
  const no = { hidden: true }
  const yes = { hidden: false }
  const first = (decl: object, dark?: object) => ({
    when: [{ state: 'tab', is: 'one', decl, ...(dark && { dark }) }],
  })
  const cases: Record<string, Partial<Node>> = {
    'a state shows what a phone hides': {
      style: { phone: no, ...first(yes) },
    },
    'a state shows what `hide` hides on a phone': {
      hide: { phone: true },
      style: first(yes),
    },
    'a state hides what a width shows': {
      style: { base: no, sm: yes, ...first(no) },
    },
    'a state hides it in the dark only': { style: first({}, no) },
    'a width shows what `hide` hides on a tablet': {
      hide: { tablet: true, phone: true },
      style: { base: no, md: yes },
    },
    'a phone shows what `hide` hides elsewhere': {
      hide: { desktop: true, tablet: true },
    },
    // so a picture in it that only the dark shows is never seen
    'the dark hides what a width shows': {
      kind: 'column',
      props: {},
      children: [
        {
          ...node('x1', 'image'),
          props: { assetId: '200x100.png', alt: 'x' },
          style: { base: no, dark: yes },
        },
      ],
      style: { base: no, dark: no, md: yes },
    },
    'the dark shows what the base hides': { style: { base: no, dark: yes } },
    '`hide` on every layout, and a state': {
      hide: { desktop: true, phone: true },
      style: first(yes),
    },
    'a width of its block hides it': {
      style: { atWidth: [{ min: 650, decl: no }] },
    },
    'a width of its block shows it': {
      style: { base: no, atWidth: [{ min: 650, decl: yes }] },
    },
  }
  for (const [name, more] of Object.entries(cases)) {
    const image = (id: string, how: Partial<Node> = {}): Node => ({
      ...node(id, 'image'),
      props: { assetId: '200x100.png', alt: id },
      ...how,
    })
    // below a section of words, where only the first picture of the page loads at once
    const doc = siteWith([
      node('w', 'column', [text('t', 'Words')]),
      {
        ...node('s', 'column', [image('x', more), image('y'), image('z')]),
        style: { base: { queryWidth: true } },
      },
    ])
    doc.pages[0]!.root.state = [
      { name: 'tab', values: ['one', 'two'], initial: 'one' },
    ]
    const r = compilePage(doc, 'home', {
      registry: createRegistry(),
      links,
      limits: { css: false },
      pictures,
    })
    assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
    const atOnce = (r.html.match(/<img[^>]*>/g) ?? [])
      .filter(i => !/loading=|fetchpriority=/.test(i))
      .map(i => /alt="(\w)"/.exec(i)![1]!)
    const seen = new Set<string>()
    for (const dark of [false, true]) {
      const s = await open(
        1280,
        dark
          ? r.html.replaceAll('(prefers-color-scheme: dark)', '(min-width:0px)')
          : r.html,
      )
      s.release()
      await s.go()
      for (const width of [1280, 900, 700, 620, 390]) {
        await s.p.setViewport(width, 800)
        seen.add(
          await s.p.evaluate<string>(
            `[...document.images].find(i => i.checkVisibility()).alt`,
          ),
        )
      }
      await s.p.close()
    }
    assert.deepEqual(atOnce.sort(), [...seen].sort(), name)
  }
})

test('the copy a screen gets has the pixels it can show, and the original where the copy has too few', async t => {
  const open = await browserOf(t)
  const html = compiled(
    [
      node('a', 'column', [
        styled(node('p', 'image'), {
          props: { assetId: '1200x800.png', alt: 'A' },
        }),
      ]),
    ],
    { pictures },
  )
  // `[window, pixels for each CSS pixel]`: the copy has 600 pixels, which 390 at 1 and 280 at 2 (560) do not pass
  for (const [width, ratio, file] of [
    [390, 1, '1200x800-600w'],
    [390, 2, '1200x800'],
    [280, 2, '1200x800-600w'],
    [390, 3, '1200x800'],
    [700, 2, '1200x800'],
    [1280, 1, '1200x800'],
    [1280, 2, '1200x800'],
  ] as const) {
    const s = await open(width, html, undefined, ratio)
    s.release()
    assert.ok((await s.go()).ok)
    assert.equal(await s.p.evaluate(LOADED), 0)
    // the driver for Safari sets no ratio
    if ((await s.p.evaluate('devicePixelRatio')) === ratio)
      assert.deepEqual(s.asked, [`/assets/${file}.png`], `${width} at ${ratio}`)
    await s.p.close()
  }
})

test('a dialog, a scrolled row and a pinned track show their pictures the moment a visitor gets there', async t => {
  const open = await browserOf(t)
  // each picture has an address of its own, so none comes from the cache
  const files: { path: string; width: number; height: number }[] = []
  const image = (id: string, w?: number): Node => {
    files.push({ path: `assets/${id}-1200x800.png`, width: 1200, height: 800 })
    return {
      ...node(id, 'image'),
      props: { assetId: `${id}-1200x800.png`, alt: id },
      ...(w ? { style: { base: { width: px(w) } } } : {}),
    }
  }
  const row = (id: string, w: number, base: object): Node =>
    styled(
      node(
        id,
        'row',
        Array.from({ length: 6 }, (_, i) => image(`${id}${i}`, w)),
      ),
      { style: { base, phone: { direction: 'row' } } },
    )
  const gap = (id: string) =>
    styled(node(id, 'box'), { style: { base: { height: px(2000) } } })
  const page = [
    node('top', 'column', [
      image('hero'),
      styled(node('open', 'button'), {
        props: { label: 'Open', opens: 'd', command: 'show-modal' },
      }),
      styled(
        node('d', 'column', [
          styled(text('dh', 'Title'), {
            props: { level: 'h2', runs: [{ text: 'Title' }] },
          }),
          image('d0'),
          image('d1'),
        ]),
        { props: { layer: 'dialog', labelledBy: 'dh' } },
      ),
    ]),
    gap('g0'),
    row('c', 380, { overflow: 'scroll-x' }),
    gap('g1'),
    styled(node('pin', 'box', [row('p', 700, {})]), {
      style: { base: { overflow: 'clip' } },
      motion: {
        trigger: 'scroll',
        pinPx: 2000,
        steps: [
          {
            target: { id: 'p' },
            from: { xPx: 0 },
            to: { xPx: -2000 },
            durationMs: 1000,
            ease: 'linear',
          },
        ],
      },
    }),
    gap('g2'),
  ]
  const html = compiled(page, { pictures: mediaPictures(files) })
  const s = await open(390, html)
  s.release()
  assert.ok((await s.go()).ok)
  await settle(500)
  // the visitor is still at the top: only the dialog's pictures, whose room is held, wait for the button
  assert.deepEqual(
    await s.p.evaluate(
      `[...document.images].filter(i => !(i.complete && i.naturalWidth)).map(i => i.alt)`,
    ),
    ['d0', 'd1'],
  )
  const [bx, by] = await s.p.evaluate<[number, number]>(
    `(() => { const b = [...document.querySelectorAll('button')].find(b => /Open/.test(b.textContent)); b.scrollIntoView(); const r = b.getBoundingClientRect(); return [r.left + 5, r.top + 5] })()`,
  )
  await s.p.pointer(bx, by, false)
  await settle(200)
  await s.p.pointer(bx, by, true)
  const DIALOG = `(() => { const r = document.querySelector('dialog').getBoundingClientRect(); return [r.width, r.height].map(Math.round) })()`
  const [w, h] = await s.p.evaluate<number[]>(DIALOG)
  assert.ok(w! > 300 && h! > 400, `the dialog opens at ${w}x${h}`)
  assert.deepEqual(await s.p.evaluate(BLANK), [])
  await s.p.evaluate(`document.querySelector('dialog').close()`)
  await s.p.evaluate(
    `(() => { const c = document.querySelector('img[alt=c0]'); c.scrollIntoView(); c.parentElement.scrollLeft = 1140 })()`,
  )
  assert.deepEqual(await s.p.evaluate(BLANK), [])
  const y = await s.p.evaluate<number>(
    `document.querySelector('img[alt=p0]').getBoundingClientRect().top + scrollY`,
  )
  for (const down of [400, 1200, 1900]) {
    await s.p.evaluate(`scrollTo(0, ${y + down})`)
    await settle(60)
    assert.deepEqual(await s.p.evaluate(BLANK), [], `pinned, +${down}`)
  }
})

test('the size read from each kind of file is the one the browser gives it', async t => {
  const open = await browserOf(t)
  const names = Object.keys(PICTURE_FILES)
  const s = await open(
    800,
    names.map(n => `<img src="/${n}" alt="">`).join(''),
    path => {
      const f = PICTURE_FILES[path.slice(1)]
      return f && Buffer.from(f.base64, 'base64')
    },
  )
  s.release()
  await s.go()
  assert.equal(await s.p.evaluate(LOADED), 0)
  assert.deepEqual(
    await s.p.evaluate(
      `[...document.images].map(i => [i.naturalWidth, i.naturalHeight])`,
    ),
    names.map(n => [PICTURE_FILES[n]!.width, PICTURE_FILES[n]!.height]),
  )
})

test('a picture in a strip, a closed tab or a dialog is fetched just before a visitor sees it, and no other', async t => {
  const open = await browserOf(t)
  const image = (id: string, more: Partial<Node> = {}): Node => ({
    ...node(id, 'image'),
    // held by its style, so a file of an unknown size waits too
    props: { src: `/${id}-600x900.png`, alt: id },
    style: { base: { width: px(300), aspect: 1.5 } },
    ...more,
  })
  const strip = (id: string, n: number): Node => ({
    ...node(
      id,
      'row',
      Array.from({ length: n }, (_, i) => image(`${id}${i}`)),
    ),
    style: { base: { overflow: 'scroll-x' }, phone: { direction: 'row' } },
  })
  const button = (id: string, more: object): Node =>
    styled(node(id, 'button'), {
      props: { label: id },
      ...more,
    } as Partial<Node>)
  const sets = (state: string, to: string) => ({
    on: [{ on: 'click', do: { set: state, to } }],
  })
  const when = (state: string, is: string) => ({
    base: { hidden: true },
    when: [{ state, is, decl: { hidden: false } }],
  })
  const dialog = (id: string): Node =>
    styled(
      node(id, 'column', [
        styled(text(`${id}h`, 'Zoom'), {
          props: { level: 'h2', runs: [{ text: 'Zoom' }] },
        }),
        image(`${id}a`),
      ]),
      { props: { layer: 'dialog', labelledBy: `${id}h` } },
    )
  const card = (id: string): Node =>
    styled(
      node(id, 'column', [
        button(`${id}moss`, sets('colour', 'moss')),
        styled(
          node(`${id}panel`, 'column', [strip(`${id}m`, 4), dialog(`${id}z`)]),
          { style: when('colour', 'moss') as Node['style'] },
        ),
      ]),
      { state: [{ name: 'colour', values: ['ink', 'moss'], initial: 'ink' }] },
    )
  const slides = ['one', 'two', 'three', 'four']
  const page = [
    node('top', 'column', [image('hero')]),
    card('p'),
    // the same state in another card
    card('q'),
    styled(
      node('car', 'column', [
        button('next', {
          on: [{ on: 'click', do: { step: 'at', by: 1, over: slides } }],
        }),
        // a picture that is itself what the state shows
        ...slides.map(s =>
          s === 'one'
            ? text('w', 'One')
            : image(`s${s}`, {
                style: {
                  base: {
                    ...image('x').style!.base,
                    hidden: true,
                  },
                  when: [{ state: 'at', is: s, decl: { hidden: false } }],
                },
              }),
        ),
      ]),
      { state: [{ name: 'at', values: slides, initial: 'one' }] },
    ),
    ...['gap', 'gap2'].map(id =>
      styled(node(id, 'box'), { style: { base: { height: px(2000) } } }),
    ),
    strip('far', 8),
  ]
  const html = compiled(page)
  const s = await open(390, html)
  s.release()
  assert.ok((await s.go()).ok)
  await settle(300)
  /** The pictures asked for since the last call. */
  let seen = 0
  const asked = async () => {
    await settle(300)
    const now = s.asked.slice(seen).map(u => /^\/(\w+)-/.exec(u)![1]!)
    seen = s.asked.length
    return now.sort()
  }
  const at = async (label: string, click = false) => {
    const [x, y] = await s.p.evaluate<[number, number]>(
      `(() => { const r = [...document.querySelectorAll('button')].find(b => b.textContent === '${label}').getBoundingClientRect(); return [r.left + 5, r.top + 5] })()`,
    )
    await s.p.pointer(x, y, click)
  }
  assert.deepEqual(await asked(), ['hero'])
  // the pointer on a swatch: the first of its strip; not the dialog in it, still closed, nor the other card's
  await at('pmoss')
  assert.deepEqual(await asked(), ['pm0'])
  await at('pmoss', true)
  // the strip shows, 390 px of slides of 300: what is in the next 390 stands ready, and not the fourth
  assert.deepEqual(await asked(), ['pm1', 'pm2'])
  assert.deepEqual(await s.p.evaluate(BLANK), [])
  // one step ahead, and not the whole set
  await at('next')
  assert.deepEqual(await asked(), ['stwo'])
  await at('next', true)
  assert.deepEqual(await asked(), ['sthree'])
  assert.deepEqual(await s.p.evaluate(BLANK), [])
  // a strip far below is left alone until it is near, and is read ahead by one screen of it
  await s.p.evaluate(
    `document.querySelector('img[alt=far0]').parentElement.scrollIntoView()`,
  )
  const near = await asked()
  assert.ok(near.includes('far0') && near.includes('far1'), near.join())
  assert.ok(!near.includes('far4') && !near.includes('far7'), near.join())
  await s.p.evaluate(
    `document.querySelector('img[alt=far0]').parentElement.scrollLeft = 640`,
  )
  assert.ok((await asked()).includes('far3'))
  assert.deepEqual(await s.p.evaluate(BLANK), [])
  await s.p.close()

  // the focus of a keyboard, and a finger as it comes down, ask as the pointer does; each with no other event before it
  const keys = await open(390, html)
  keys.release()
  await keys.go()
  await settle(300)
  const last = async () => {
    await settle(300)
    return /^\/(\w+)-/.exec(keys.asked.at(-1)!)![1]
  }
  assert.equal(await last(), 'hero')
  await keys.p.tab()
  assert.equal(
    await keys.p.evaluate('document.activeElement.textContent'),
    'pmoss',
  )
  assert.equal(await last(), 'pm0')
  await keys.p.evaluate(
    `[...document.querySelectorAll('button')].find(b => b.textContent === 'qmoss').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' }))`,
  )
  assert.equal(await last(), 'qm0')
  await keys.p.close()

  // with no script the browser takes no notice of `loading`: every picture comes with the page
  const off = await open(390, html)
  await off.p.setScripts(false)
  off.release()
  await off.go()
  await settle(500)
  assert.equal(new Set(off.asked).size, html.match(/<img /g)!.length)
})
