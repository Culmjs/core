import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Node, SiteDocument } from '@culmjs/core'
import { walk } from '@culmjs/core/document'
import { copyFixture } from '../__tests__/fixtures.ts'
import { openProject, type Project } from '../src/folder/project.ts'
import { openBrowser, type Browser } from '../src/measure/browser.ts'
import { runMeasure } from '../src/measure/run.ts'

let browser: Browser
let project: Project
let dir: string
before(async () => {
  const o = await openBrowser()
  assert.ok(o.ok, o.ok ? '' : JSON.stringify(o.problems))
  browser = o.browser
  dir = await copyFixture('site-basic')
  project = await openProject(dir)
})
after(async () => {
  await browser?.close()
})

/** The fixture's title as a diacritized Arabic h2 in a narrow column, on a right-to-left site; returns what the probe counted and what `orphan-heading` said. */
async function heading(words: string, width = 360) {
  const doc: SiteDocument = structuredClone(project.loaded.doc!)
  doc.languages = [{ code: 'ar', dir: 'rtl' }]
  let n: Node | undefined
  for (const p of doc.pages)
    walk(p.root, x => {
      if (x.id === 'hero1.title') n = x
    })
  assert.ok(n)
  n.props = { ...n.props, level: 'h2', runs: [{ text: words }] }
  n.style = { base: { size: 32, width: { n: width, unit: 'px' } } }
  let text: unknown
  const r = await runMeasure({
    doc,
    registry: project.registry,
    data: project.loaded.data,
    revision: 0,
    browser,
    pages: ['home'],
    widths: [1280],
    themes: ['light'],
    classes: [2],
    assets: async p => readFile(join(dir, p)).catch(() => undefined),
    onLayouts: (_p, _d, ls) => {
      text = ls[0]!.nodes.find(x => x.id === 'hero1.title')?.text
    },
  })
  return {
    text,
    orphan: r.findings.filter(
      f => f.check === 'orphan-heading' && f.nodes[0] === 'hero1.title',
    ),
  }
}

const head = 'ذَهَبَ الْوَلَدُ إِلَى الْمَدْرَسَةِ الْكَبِيرَةِ فِي الصَّبَاحِ'

test('a diacritized Arabic heading that ends on one long word is an orphan', async () => {
  const r = await heading(head + ' الْمُسْتَشْفَى', 260)
  // the word is 14 code points, each mark counted with its letter; the lines hold 36 at most
  assert.deepEqual(r.text, {
    lines: 3,
    longest: 36,
    last: 14,
    broken: false,
    x0: 1028.1,
    x1: 1264,
    size: 32,
    weight: 700,
  })
  assert.equal(r.orphan.length, 1)
})

test('a diacritized Arabic heading that ends on two words is not', async () => {
  const r = await heading(head + ' عَادَ إِلَى الْبَيْتِ', 260)
  assert.equal((r.text as { last: number }).last, 15)
  assert.deepEqual(r.orphan, [])
})
