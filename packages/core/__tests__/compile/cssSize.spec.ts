import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { compilePage, type SiteDocument } from '../../src/index.ts'
import { sampleRegistry } from '../kit.ts'
import { featuresDoc, plainDoc } from './cssSize.fixtures.ts'

/** The live page of a document, compiled with the sample registry. */
export function pageOf(doc: SiteDocument): string {
  const r = compilePage(doc, 'home', {
    registry: sampleRegistry(),
    mode: 'live',
  })
  assert.ok(r.ok, JSON.stringify(r.problems))
  return r.html
}

/** The text of the page's one `<style>`. */
export function styleOf(html: string): string {
  const all = [...html.matchAll(/<style>([\s\S]*?)<\/style>/g)]
  assert.equal(all.length, 1)
  return all[0][1]
}

/** Asserts two pages hold the same element tree: equal once the `<style>` is removed and every class value is blanked, since class numbering may shift when rules change. */
export function sameTree(a: string, b: string): void {
  const bare = (h: string) =>
    h
      .replace(/<style>[\s\S]*?<\/style>/, '')
      .replace(/class="[^"]*"/g, 'class=""')
  assert.equal(bare(a), bare(b))
}

const beta3 = (name: string) =>
  readFileSync(
    new URL(`./cssSize-${name}.beta3.html.txt`, import.meta.url),
    'utf8',
  )

test('the plain page writes no flex:0 1 auto, and keeps the flex of a grown or sized child', () => {
  const css = styleOf(pageOf(plainDoc()))
  assert.ok(!css.includes('flex:0 1 auto'))
  assert.ok(css.includes('flex:1 1 0%'))
  assert.ok(css.includes('flex:0 1 200px'))
})

test("the two pages keep beta.3's element tree", () => {
  sameTree(pageOf(plainDoc()), beta3('plain'))
  sameTree(pageOf(featuresDoc()), beta3('features'))
})
