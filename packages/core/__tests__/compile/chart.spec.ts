import assert from 'node:assert/strict'
import test from 'node:test'
import {
  compileFrame,
  compilePage,
  compileSurface,
  type Language,
  type Node,
  type ShapeGeometry,
} from '../../src/index.ts'
import { LOOK, node, sampleRegistry, siteWith } from '../kit.ts'
import { PROFILE, surfaceDoc, surfaceRegistry } from '../surfaceKit.ts'
import { writeHtml } from '../../src/compile/html.ts'

type Chart = Extract<ShapeGeometry, { type: 'chart' }>
const chart = (g: Partial<Chart> = {}, more: Partial<Node> = {}): Node => ({
  ...node('c', 'shape'),
  props: {
    label: 'Loaves',
    geometry: {
      type: 'chart',
      chart: 'bar',
      labels: ['A', 'B'],
      series: [{ name: 'Rye', values: [1000, 21000] }],
      ...g,
    },
  },
  ...more,
})
const html = (n: Node, languages?: Language[], lang?: string) => {
  const doc = siteWith([n])
  if (languages) doc.languages = languages
  if (lang) doc.pages[0]!.lang = lang
  const r = compilePage(doc, 'home', { registry: sampleRegistry() })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r.html
}
const words = (page: string) =>
  [...page.matchAll(/<text[^>]*>([^<]*)/g)].map(m => m[1])

test('a chart runs the way its page does, and says so itself only when the author does', () => {
  const fa: Language[] = [{ code: 'fa', dir: 'rtl' }]
  const first = (page: string) =>
    Number(/<rect x="([\d.]+)"[^>]*rx="4"/.exec(page)![1])
  assert.ok(first(html(chart(), fa)) > 240)
  assert.ok(first(html(chart())) < 240)
  assert.ok(first(html(chart({ dir: 'ltr' }), fa)) < 240)
  const svg = (page: string) =>
    /<svg[^>]*aria-label="Loaves"[^>]*>/.exec(page)![0]
  assert.match(svg(html(chart({ dir: 'ltr' }), fa)), /style="direction:ltr"/)
  assert.doesNotMatch(svg(html(chart(), fa)), /direction/)
  assert.doesNotMatch(svg(html(chart())), /direction/)
  // in a group too
  const group: Node = {
    ...node('g', 'shape', [
      chart({}, { slot: { x: 0, y: 0, w: 100, h: 100 } }),
    ]),
    props: { geometry: { type: 'group', view: [100, 100] } },
  }
  assert.ok(first(html(group, fa)) > 240)
})

test('a chart is written in the language of its page, also where the site has several', () => {
  const both: Language[] = [{ code: 'de' }, { code: 'en' }]
  assert.ok(words(html(chart(), both)).includes('10.000'))
  assert.ok(words(html(chart(), both, 'en')).includes('10,000'))
})

const months = [
  ...['January', 'February', 'March', 'April', 'May', 'June', 'July'],
  ...['August', 'September', 'October', 'November', 'December'],
]
const twelve: Partial<Chart> = {
  chart: 'line',
  view: [760, 280],
  labels: months,
  series: [{ values: months.map((_, i) => i) }],
}
const named = (s: string) => months.filter(m => s.includes(`>${m}<`))

test('phone draws a second view, and the page shows the one that fits', () => {
  const page = html(chart({ ...twelve, phone: { view: [360, 240] } }))
  const [svg] =
    /<svg[^>]*aria-label="Loaves".*?<\/svg><svg.*?<\/svg><\/svg>/.exec(page)!
  const [outer, wide, phone] = svg.split(/(?=<svg)/)
  assert.match(outer!, /class="[^"]*\bs-two"/)
  assert.match(outer!, /style="--s-ar-w:760\/280;--s-ar-p:360\/240"/)
  assert.doesNotMatch(outer!, /viewbox/i)
  assert.match(wide!, /^<svg viewbox="0 0 760 280"/i)
  assert.match(phone!, /^<svg viewbox="0 0 360 240"/i)
  assert.match(
    page,
    /@media \(max-width:600px\)\{:where\(\.s-two\)\{--s-ar:var\(--s-ar-p\)\}/,
  )
  // the wide one has every name; the narrow one leaves out those that would touch
  assert.deepEqual(named(wide!), months)
  assert.deepEqual(named(phone!), ['January', 'April', 'July', 'October'])
  // one name for a screen reader
  assert.equal(svg.match(/aria-label|role=/g)!.length, 2)
  // a chart without a phone view writes none of it
  assert.doesNotMatch(html(chart(twelve)), /s-two|--s-ar-/)
})

test('a gradient of the chart is written once, for both views', () => {
  const two = chart({ phone: { view: [360, 240] } })
  const fill = { from: 'brand', to: 'ink', angle: 90 }
  const page = html({ ...two, props: { ...two.props, fill } })
  assert.equal(page.match(/<lineargradient/gi)?.length, 1)
})

test('in a group, a chart with a phone view draws both in its slot', () => {
  const group: Node = {
    ...node('g', 'shape', [
      chart(
        { phone: { view: [360, 240] } },
        { slot: { x: 5, y: 5, w: 90, h: 90 } },
      ),
    ]),
    props: { geometry: { type: 'group', view: [100, 100] } },
  }
  assert.match(
    html(group),
    /<svg x="5" y="5" width="90" height="90" class="s-two"[^>]*><svg viewbox/i,
  )
})

test('a surface and an svg file draw one view of a chart', () => {
  const two = chart({ ...twelve, phone: { view: [360, 240] } })
  const on = (layout: 'desktop' | 'phone') => {
    const doc = surfaceDoc()
    doc.pages[0]!.root.children = [two]
    const r = compileSurface(doc, {
      registry: surfaceRegistry(),
      profile: { ...PROFILE, layout },
      links: { page: s => s, file: id => id },
    })
    assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
    return writeHtml(r.tree) + r.css
  }
  assert.match(on('desktop'), /viewbox="0 0 760 280"/i)
  assert.deepEqual(named(on('desktop')), months)
  assert.match(on('phone'), /viewbox="0 0 360 240"/i)
  assert.equal(named(on('phone')).length, 4)
  for (const s of [on('desktop'), on('phone')]) {
    assert.equal(s.match(/<svg/g)!.length, 1)
    assert.doesNotMatch(s, /s-two/)
  }
  const file = compileFrame(
    { node: two, width: 760, height: 280, look: LOOK, format: 'svg' },
    { registry: sampleRegistry() },
  )
  assert.ok(file.ok, JSON.stringify(!file.ok && file.problems))
  assert.match(file.svg!, /viewBox="0 0 760 280"/)
  assert.equal(file.svg!.match(/<svg/g)!.length, 1)
})

test('a chart in a group is named by its own label: a group is one image, so it says those of its charts after its own', () => {
  const slot = { x: 0, y: 0, w: 50, h: 100 }
  const group = (label: string | undefined, ...charts: Node[]): Node => ({
    ...node('g', 'shape', charts),
    props: {
      ...(label && { label }),
      geometry: { type: 'group', view: [100, 100] },
    },
  })
  const svg = (n: Node) => {
    const all = html(n).match(/<svg[^>]*>/g)!
    // the parts of an image are not read, so none of them has a name that would be lost
    for (const inner of all.slice(1)) assert.doesNotMatch(inner, /aria-|role=/)
    return all[0]!
  }
  const bare = chart({}, { slot })
  bare.props = { geometry: bare.props!.geometry }
  assert.match(
    svg(group(undefined, chart({}, { slot }))),
    /role="img" aria-label="Loaves"/,
  )
  assert.doesNotMatch(svg(group(undefined, chart({}, { slot }))), /aria-hidden/)
  assert.match(
    svg(group('Rye', chart({}, { slot }))),
    /aria-label="Rye, Loaves"/,
  )
  assert.match(svg(group('Rye', bare)), /aria-label="Rye"/)
  assert.match(svg(group(undefined, bare)), /aria-hidden="true"/)
  // a text is said once: the group's own again, or a wide and a narrow drawing of one chart
  const loaves = chart({}, { slot })
  assert.match(svg(group('Loaves', loaves)), /aria-label="Loaves"/)
  assert.match(
    svg(group(undefined, loaves, { ...loaves, id: 'd' })),
    /aria-label="Loaves"/,
  )
  // a group in a group
  const inner = { ...group(undefined, chart({}, { slot })), id: 'h', slot }
  assert.match(svg(group(undefined, inner)), /aria-label="Loaves"/)
})
