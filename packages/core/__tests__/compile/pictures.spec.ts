import assert from 'node:assert/strict'
import test from 'node:test'
import {
  compilePage,
  compileSubtree,
  type CompileOptions,
  type Node,
  type SiteDocument,
} from '../../src/index.ts'
import { WIDTH_LAYERS } from '../../src/document/layers.ts'
import { PICTURES_SCRIPT } from '../../src/scripts/scriptsMin.ts'
import { node, sampleRegistry, siteWith, text } from '../kit.ts'

const links = { page: (s: string) => s, file: (id: string) => `/assets/${id}` }
const pictures = new Map([
  [
    '/assets/a.jpg',
    {
      width: 1600,
      height: 900,
      srcset: '/assets/a-800w.jpg 800w, /assets/a.jpg 1600w',
    },
  ],
  ['/assets/b%20c.jpg', { width: 400, height: 300 }],
])
const image = (id: string, more: Partial<Node> = {}): Node => ({
  ...node(id, 'image'),
  props: { assetId: 'a.jpg', alt: id },
  ...more,
})
const html = (doc: SiteDocument, o: Partial<CompileOptions> = {}) => {
  const r = compilePage(doc, 'home', {
    registry: sampleRegistry(),
    links,
    ...o,
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r.html
}
const imgs = (page: string) => page.match(/<img[^>]*>/g) ?? []
/** The pictures of the page, by `alt`, that load as `how` says. */
const loading = (page: string, how: 'now' | 'last' | 'wait' | 'near') =>
  imgs(page)
    .filter(
      i =>
        how ===
        (i.includes(' loading="lazy" decoding="async"')
          ? i.includes(' fetchpriority="low"')
            ? 'wait'
            : 'near'
          : i.includes(' fetchpriority="low" decoding="async"')
            ? 'last'
            : 'now'),
    )
    .map(i => /alt="(\w*)"/.exec(i)![1])
const atOnce = (page: string) => loading(page, 'now')
const tag = (props: Node['props'], more: Partial<Node> = {}) =>
  imgs(
    html(siteWith([node('box', 'box', [image('x', { ...more, props })])]), {
      pictures,
    }),
  )[0]!

test('the pictures of the header, the first of the page and four of the first section load at once; the others wait', () => {
  const five = ['a', 'b', 'c', 'd', 'e'].map(id => image(id))
  const doc = siteWith([
    node('wrap', 'column', [
      node('hero', 'column', five),
      node('next', 'column', [image('f')]),
    ]),
  ])
  doc.header.children = [image('logo')]
  doc.footer.children = [image('foot')]
  assert.deepEqual(atOnce(html(doc)), ['logo', 'a', 'b', 'c', 'd'])
  // a first section of words: the first picture below it does not wait
  const words = siteWith([
    node('hero', 'column', [text('t', 'Hello')]),
    node('next', 'column', [image('a'), image('b')]),
  ])
  assert.deepEqual(atOnce(html(words)), ['a'])
})

test('one section on the page: its first four pictures load at once, not only those of its first child', () => {
  const doc = siteWith([
    node('s', 'column', [
      text('t', 'Words'),
      image('a'),
      node(
        'r',
        'row',
        ['b', 'c', 'd', 'e'].map(id => image(id)),
      ),
    ]),
  ])
  assert.deepEqual(atOnce(html(doc)), ['a', 'b', 'c', 'd'])
})

const tabs = (doc: SiteDocument) => {
  doc.pages[0]!.root.state = [
    { name: 'tab', values: ['one', 'two'], initial: 'one' },
  ]
  return doc
}

test('a picture hidden everywhere, or by the first value of a state, folded or in a layer is not among the first', () => {
  const hidden: Node[] = [
    image('b', { style: { base: { hidden: true } } }),
    image('d', {
      style: {
        base: { hidden: true },
        when: [{ state: 'tab', is: 'two', decl: { hidden: false } }],
      },
    }),
    image('g', {
      style: { when: [{ state: 'tab', is: 'one', decl: { hidden: true } }] },
    }),
    { ...node('e', 'box', [image('e1')]), props: { layer: 'popover-auto' } },
    { ...node('f', 'details', [image('f1')]), props: { summary: 'More' } },
  ]
  for (const h of hidden) {
    const page = html(
      tabs(siteWith([node('s', 'column', [h, image('shown')])])),
      { pictures },
    )
    assert.deepEqual(atOnce(page), ['shown'], h.id)
    // the one in a popover waits for the button that opens it
    assert.deepEqual(
      [loading(page, 'near').length, loading(page, 'wait').length],
      h.id === 'e' ? [0, 1] : [1, 0],
      h.id,
    )
  }
})

test('a picture the page opens with is among the first: shown by the first value of a state or a site value, or on one layout or in one scheme', () => {
  const shown = (state: string, is: string): Node['style'] => ({
    base: { hidden: true },
    when: [{ state, is, decl: { hidden: false } }],
  })
  const pages: Node[][] = [
    [image('a', { style: shown('tab', 'one') })],
    [{ ...node('g', 'column', [image('a')]), style: shown('tab', 'one') }],
    [image('a', { style: shown('site.look', 'big') })],
    [
      image('a', { hide: { phone: true } }),
      image('b', { hide: { desktop: true, tablet: true } }),
    ],
    [
      image('a', { style: { dark: { hidden: true } } }),
      image('b', {
        style: { base: { hidden: true }, dark: { hidden: false } },
      }),
    ],
    [
      image('a', {
        style: { base: { hidden: true }, phone: { hidden: false } },
      }),
    ],
    // only from 640 to 767 px
    [
      image('a', {
        style: {
          base: { hidden: true },
          md: { hidden: false },
          sm: { hidden: true },
        },
      }),
    ],
  ]
  for (const kids of pages) {
    // in a section below one of words, where only the first picture of the page loads at once
    const doc = tabs(
      siteWith([
        node('w', 'column', [text('t', 'Words')]),
        node('s', 'column', [...kids, image('y'), image('z')]),
      ]),
    )
    doc.values = [{ name: 'look', type: 'text', initial: 'big', keep: 'view' }]
    const found = atOnce(html(doc))
    for (const k of kids)
      assert.ok(
        found.includes(k.kind === 'image' ? k.id : 'a'),
        `${JSON.stringify(k.style ?? k.hide)}: ${found.join()}`,
      )
    assert.ok(!found.includes('z'))
  }
})

test('a picture in a layer, in a block that scrolls, or moved in a block that clips comes after the others and is not lazy where nothing keeps its room', () => {
  const inside = (more: Partial<Node>, kid: Node = image('x')): Node => ({
    ...node('b', 'box', [kid]),
    ...more,
  })
  const track = node('track', 'row', [image('x')])
  const slide = (steps: object[]) =>
    ({ trigger: 'scroll', steps }) as unknown as Node['motion']
  const step = (from: object, to: object) => ({
    target: { id: 'track' },
    from,
    to,
    durationMs: 400,
  })
  const clip: Node['style'] = { base: { overflow: 'clip' } }
  const moves = slide([step({ xPx: 0 }, { xPx: -900 })])
  const fades = slide([step({ opacity: 0 }, { opacity: 1 })])
  const cases: [string, Node, 'last' | 'near'][] = [
    ['popover', inside({ props: { layer: 'popover-auto' } }), 'last'],
    ['scrolls', inside({ style: { base: { overflow: 'scroll-x' } } }), 'last'],
    [
      'scrolls on a phone',
      inside({ style: { phone: { overflow: 'scroll-y' } } }),
      'last',
    ],
    ['moved', inside({ style: clip, motion: moves }, track), 'last'],
    [
      'moved by a state',
      inside(
        { style: clip },
        {
          ...track,
          style: {
            when: [
              {
                state: 'tab',
                is: 'two',
                decl: {
                  move: {
                    x: { n: -100, unit: '%' },
                    y: { n: 0, unit: 'px' },
                  },
                },
              },
            ],
          },
        },
      ),
      'last',
    ],
    ['only clips', inside({ style: clip }, track), 'near'],
    ['fades', inside({ style: clip, motion: fades }, track), 'near'],
    ['moves in the open', inside({ motion: moves }, track), 'near'],
  ]
  for (const [name, block, how] of cases)
    assert.deepEqual(
      loading(
        html(
          tabs(
            siteWith([
              node('s', 'column', [image('top')]),
              node('u', 'column', [block]),
            ]),
          ),
        ),
        how,
      ),
      ['x'],
      name,
    )
})

test('a measured page loads every picture at once, and the editor writes what the author gave', () => {
  const doc = siteWith([
    node('s', 'column', [image('a')]),
    node('u', 'column', [image('b')]),
  ])
  const measured = html(doc, { mode: 'measure', pictures })
  assert.deepEqual(atOnce(measured), ['a', 'b'])
  assert.match(measured, /srcset=/)
  assert.equal(
    html(doc, { mode: 'edit', pictures }),
    html(doc, { mode: 'edit' }),
  )
  const o = { registry: sampleRegistry(), links }
  assert.deepEqual(
    compileSubtree(doc, 'home', 'a', { ...o, pictures }),
    compileSubtree(doc, 'home', 'a', o),
  )
})

test('a size read from the file is written for a file and for its address; not over a size of the author, nor for a file not known', () => {
  const size = ' width="1600" height="900"'
  assert.ok(tag({ assetId: 'a.jpg' }).includes(size))
  assert.ok(tag({ src: '/assets/a.jpg?v=2' }).includes(size))
  for (const src of ['/assets/b%20c.jpg', '/assets/b%20c.jpg#top'])
    assert.match(tag({ src }), / width="400" height="300"/, src)
  assert.doesNotMatch(tag({ assetId: 'none.jpg' }), /width|s-pic|srcset/)
  assert.doesNotMatch(tag({ assetId: 'a.jpg', width: 200 }), /height|s-pic/)
  assert.doesNotMatch(tag({ assetId: 'a.jpg', height: 200 }), /width="|s-pic/)
})

test('the base rule of a size read from the file is written only on a page that has one', () => {
  const doc = siteWith([node('box', 'box', [image('a')])])
  assert.ok(html(doc, { pictures }).includes(':where(.s-pic,'))
  assert.ok(!html(doc).includes('.s-pic'))
})

test('the smaller copies are offered at the width the picture is drawn, never to an address with a query', () => {
  const sizes = (t: string) => /sizes="([^"]*)"/.exec(t)?.[1]
  assert.match(
    tag({ assetId: 'a.jpg' }),
    /srcset="\/assets\/a-800w.jpg 800w, \/assets\/a.jpg 1600w"/,
  )
  assert.equal(sizes(tag({ assetId: 'a.jpg' })), 'min(100vw, 1600px)')
  assert.equal(
    sizes(tag({ assetId: 'a.jpg', width: 300 })),
    'min(100vw, 300px)',
  )
  // a crop to 450 px of height needs 800 px of the file's width
  assert.equal(
    sizes(tag({ assetId: 'a.jpg', width: 300, height: 450 })),
    'min(100vw, 800px)',
  )
  // a style may draw it wider than the attribute
  assert.equal(
    sizes(
      tag(
        { assetId: 'a.jpg', width: 300 },
        { style: { base: { width: { n: 100, unit: '%' } } } },
      ),
    ),
    'min(100vw, 1600px)',
  )
  assert.doesNotMatch(tag({ src: '/assets/a.jpg?v=2' }), /srcset/)
  assert.doesNotMatch(tag({ src: '/assets/b%20c.jpg' }), /srcset/)
})

test('no copies are offered where the picture is drawn by its natural width, which `sizes` would change', () => {
  const srcset = (style: Node['style'], props = {}) =>
    /srcset/.test(tag({ assetId: 'a.jpg', ...props }, { style }))
  assert.ok(srcset({ base: { maxWidth: { n: 300, unit: 'px' } } }))
  assert.ok(!srcset({ base: { width: 'fit' } }))
  assert.ok(!srcset({ base: { height: 'fit' } }))
  assert.ok(!srcset({ phone: { maxWidth: 'none' } }, { height: 800 }))
  const within = (width?: 'fit') =>
    html(
      siteWith([
        {
          ...node('b', 'column', [image('x')]),
          ...(width ? { style: { base: { width } } } : {}),
        },
      ]),
      { pictures },
    ).includes('srcset')
  assert.ok(within())
  assert.ok(!within('fit'))
})

test('no size is written for a picture with padding or a border and no width of its own, nor for one as high as its content', () => {
  for (const style of [
    { base: { padding: 12 } },
    { phone: { borderWidth: 3 } },
    { hover: { borderTop: { width: 3, color: 'ink' } } },
  ] as NonNullable<Node['style']>[])
    assert.doesNotMatch(
      tag({ assetId: 'a.jpg' }, { style }),
      / width=|s-pic/,
      JSON.stringify(style),
    )
  const inColumn = (style: Node['style']) =>
    html(siteWith([node('c', 'column', [image('x', { style })])]), { pictures })
  assert.match(inColumn({ base: { radius: 8 } }), /class="[^"]*s-pic-w/)
  assert.doesNotMatch(inColumn({ base: { height: 'fit' } }), / width="1600"/)
  // a width of its own keeps the size, and the copies
  assert.match(
    inColumn({ base: { width: 'fill', height: 'fit' } }),
    / width="1600" height="900" srcset=/,
  )
  const stretching: Node = {
    ...node('g', 'grid', [
      image('x', { style: { base: { width: 'fill', height: 'fit' } } }),
    ]),
    style: { base: { align: 'stretch' } },
  }
  assert.doesNotMatch(
    html(siteWith([stretching]), { pictures }),
    / width="1600"|srcset/,
  )
})

test('a picture in a tab that is closed at first is not lazy where nothing keeps its room', () => {
  const how = (more: Partial<Node>) => {
    const page = html(
      tabs(
        siteWith([
          node('s', 'column', [image('top')]),
          {
            ...node('panel', 'column', [image('x', more)]),
            style: {
              base: { hidden: true },
              when: [{ state: 'tab', is: 'two', decl: { hidden: false } }],
            },
          },
        ]),
      ),
      { pictures },
    )
    return (['now', 'last', 'near'] as const).find(k =>
      loading(page, k).includes('x'),
    )
  }
  const svg = { assetId: 'a.svg', alt: 'x' }
  const px = (n: number) => ({ n, unit: 'px' as const })
  assert.equal(how({}), 'near')
  assert.equal(how({ props: { ...svg, width: 40, height: 40 } }), 'near')
  assert.equal(how({ props: svg, style: { base: { height: px(40) } } }), 'near')
  assert.equal(
    how({ props: svg, style: { base: { width: px(40), aspect: 1 } } }),
    'near',
  )
  assert.equal(how({ props: svg }), 'last')
  assert.equal(how({ props: { ...svg, width: 40 } }), 'last')
  // the author's width takes the place of the size in the file
  assert.equal(
    how({ props: { assetId: 'a.jpg', alt: 'x', width: 40 } }),
    'last',
  )
})

test('a box whose child has an order at a width is a column there and a block elsewhere, so a picture in it has no size', () => {
  const beside = (layer: 'base' | (typeof WIDTH_LAYERS)[number]) =>
    html(
      siteWith([
        node('b', 'box', [
          image('x'),
          { ...text('t', 'Words'), style: { [layer]: { order: -1 } } },
        ]),
      ]),
      { pictures },
    )
  assert.match(beside('base'), /class="[^"]*s-pic"/)
  for (const l of WIDTH_LAYERS)
    assert.doesNotMatch(beside(l), / width="1600"/, l)
})

test('no copies for a picture whose height the style gives as a part of its block', () => {
  const props = { assetId: 'a.jpg', height: 200 }
  assert.match(tag(props), /srcset/)
  assert.doesNotMatch(
    html(
      siteWith([
        node('tb', 'table', [
          node('tr', 'table-row', [
            node('td', 'table-cell', [
              image('x', {
                props: { ...props, alt: 'x' },
                style: { base: { height: { n: 50, unit: '%' } } },
              }),
            ]),
          ]),
        ]),
      ]),
      { pictures },
    ),
    /srcset/,
  )
})

const wideSlide = (id: string): Node =>
  image(id, {
    style: { base: { width: { n: 300, unit: 'px' }, aspect: 1.5 } },
  })
const strip = (id: string, kids: Node[]): Node => ({
  ...node(id, 'row', kids),
  style: { base: { overflow: 'scroll-x' } },
})
const below = (kids: Node[]) =>
  siteWith([node('top', 'column', [image('first')]), node('u', 'column', kids)])
const opening = (page: string, k: 'data-near' | 'data-opens') =>
  [
    ...page.matchAll(new RegExp(`<\\w+[^>]* ${k}(?:="([^"]*)")?[^>]*>`, 'g')),
  ].map(m => m[1] ?? true)
const styledCard = (kids: Node[]): Node => ({
  ...node('card', 'column', kids),
  style: { base: { width: { n: 40, unit: 'vw' } } },
})
const hasScript = (page: string) => page.includes(PICTURES_SCRIPT)

test('a picture whose room is held waits in a block that scrolls and in a layer, and the page has the script that fetches it', () => {
  const pages: Record<string, Node> = {
    strip: strip('s', [wideSlide('x')]),
    layer: {
      ...node('d', 'box', [wideSlide('x')]),
      props: { layer: 'popover-auto' },
    },
  }
  for (const [name, block] of Object.entries(pages)) {
    const page = html(below([block]), { pictures })
    assert.deepEqual(loading(page, 'wait'), ['x'], name)
    assert.equal(opening(page, 'data-near').length, name === 'strip' ? 1 : 0)
    assert.ok(hasScript(page), name)
    // and a measured page waits for nothing
    const measured = html(below([block]), { mode: 'measure', pictures })
    assert.deepEqual(atOnce(measured), ['first', 'x'])
    assert.doesNotMatch(measured, /data-near|data-opens/)
  }
  // a width and a height give its shape, though the style lets the height follow
  const shaped = image('x', {
    props: { assetId: 'a.svg', alt: 'x', width: 1000, height: 700 },
    style: { base: { width: 'fill', height: 'fit' } },
  })
  const card = styledCard([shaped])
  assert.deepEqual(
    loading(html(below([strip('s', [card])]), { pictures }), 'wait'),
    ['x'],
  )
  // with no height nothing keeps its room: it comes with the page, and nothing waits
  const narrow = image('x', {
    style: { base: { width: { n: 300, unit: 'px' } } },
  })
  const jumps = html(below([strip('s', [narrow])]), { pictures })
  assert.deepEqual(loading(jumps, 'last'), ['x'])
  assert.deepEqual(opening(jumps, 'data-near'), [])
  assert.ok(!hasScript(jumps))
  const plain = html(below([image('x')]), { pictures })
  assert.ok(!hasScript(plain))
})

test('the picture script is reported by its own name, outside `appScripts`', () => {
  const r = compilePage(below([strip('s', [wideSlide('x')])]), 'home', {
    registry: sampleRegistry(),
    links,
    pictures,
  })
  assert.ok(r.ok)
  assert.deepEqual(
    r.scripts.map(s => s.name),
    ['base', 'pictures'],
  )
  assert.equal(r.stats.scriptBytes.pictures, Buffer.byteLength(PICTURES_SCRIPT))
})

test('of a strip in the first section only the first picture loads at once', () => {
  const slides = ['a', 'b', 'c'].map(wideSlide)
  const doc = siteWith([
    node('hero', 'column', [strip('s', slides), image('z'), image('low')]),
    node('next', 'column', [image('y')]),
  ])
  const page = html(doc, { pictures })
  // the others of the strip still count among the four, so a picture far below does not take their place
  assert.deepEqual(atOnce(page), ['a', 'z'])
  assert.deepEqual(loading(page, 'wait'), ['b', 'c'])
  assert.deepEqual(loading(page, 'near'), ['low', 'y'])
})

test('a block that a state shows names the values that open it, only where a click alone sets them', () => {
  const panel = (
    when: NonNullable<Node['style']>['when'],
    base = {},
  ): Node => ({
    ...node('panel', 'column', [image('x')]),
    style: { base, when },
  })
  const shown = panel([{ state: 'tab', is: 'two', decl: { hidden: false } }], {
    hidden: true,
  })
  const press = (id: string, on: string, d: object): Node => ({
    ...node(id, 'button'),
    props: { label: 'Two' },
    on: [{ on, do: d }] as unknown as Node['on'],
  })
  const click = press('p', 'click', { set: 'tab', to: 'two' })
  const at = (kids: Node[]) => html(tabs(below(kids)), { pictures })
  assert.deepEqual(opening(at([click, shown]), 'data-opens'), ['tab:two'])
  // hidden by the first value: every other one shows it
  const shut = panel([{ state: 'tab', is: 'one', decl: { hidden: true } }])
  assert.deepEqual(opening(at([click, shut]), 'data-opens'), ['tab:two'])
  // the view or the pointer sets it too, with no press before it
  for (const on of ['enter-view', 'hover']) {
    const page = at([click, press('q', on, { set: 'tab', to: 'two' }), shown])
    assert.deepEqual(opening(page, 'data-opens'), [], on)
    assert.deepEqual(loading(page, 'near'), ['x'], on)
    assert.ok(!hasScript(page), on)
  }
})
