import assert from 'node:assert/strict'
import test from 'node:test'
import {
  compilePage,
  type Language,
  type Node,
  type ShapeGeometry,
} from '../../src/index.ts'
import { node, sampleRegistry, siteWith } from '../kit.ts'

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
