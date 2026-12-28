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

test('a chart is written in the language of its page, also where the site has several', () => {
  const both: Language[] = [{ code: 'de' }, { code: 'en' }]
  assert.ok(words(html(chart(), both)).includes('10.000'))
  assert.ok(words(html(chart(), both, 'en')).includes('10,000'))
})
