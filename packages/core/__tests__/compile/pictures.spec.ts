import assert from 'node:assert/strict'
import test from 'node:test'
import {
  compilePage,
  compileSubtree,
  type CompileOptions,
  type Node,
  type SiteDocument,
} from '../../src/index.ts'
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
/** The pictures of the page, by `alt`, that do not wait. */
const atOnce = (page: string) =>
  imgs(page)
    .filter(i => !i.includes(' loading="lazy" decoding="async"'))
    .map(i => /alt="(\w*)"/.exec(i)![1])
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

test('a picture hidden on any layout, shown by a state, folded or in a layer waits, and is not the first', () => {
  const hidden: Node[] = [
    image('a', { hide: { phone: true } }),
    image('b', { style: { base: { hidden: true } } }),
    image('c', { style: { dark: { hidden: true } } }),
    image('d', {
      style: {
        base: { hidden: true },
        when: [{ state: 'tab', is: 'two', decl: { hidden: false } }],
      },
    }),
    { ...node('e', 'box', [image('e1')]), props: { layer: 'popover-auto' } },
    { ...node('f', 'details', [image('f1')]), props: { summary: 'More' } },
  ]
  for (const h of hidden) {
    const doc = siteWith([node('s', 'column', [h, image('shown')])])
    doc.pages[0]!.root.state = [
      { name: 'tab', values: ['one', 'two'], initial: 'one' },
    ]
    assert.deepEqual(atOnce(html(doc)), ['shown'], h.id)
  }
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
