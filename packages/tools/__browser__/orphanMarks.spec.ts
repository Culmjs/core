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

type Text = { lines: number; longest: number; last: number }

/** Where the lines break depends on the system Arabic font, so these hold on any font: the probe's last line starts on a word, marks counted with their letters, and the check says orphan exactly when that line is under a quarter of the longest, or one word under half of it. */
function agrees(said: string, t: Text, orphans: number) {
  const tail = said.slice(-t.last)
  assert.ok(t.lines >= 2, JSON.stringify(t))
  assert.equal(
    said.at(-t.last - 1),
    ' ',
    `last line ${JSON.stringify(tail)} starts mid-word`,
  )
  const one = t.last < (tail.includes(' ') ? 0.25 : 0.5) * t.longest
  assert.equal(orphans, one ? 1 : 0, JSON.stringify(t))
}

test('a diacritized Arabic heading that ends on one long word is an orphan', async () => {
  const said = head + ' الْمُسْتَشْفَى'
  let orphans = 0
  // a wide font needs a wider line before the word is under half of it
  for (const width of [260, 360]) {
    const r = await heading(said, width)
    agrees(said, r.text as Text, r.orphan.length)
    // the word is 14 code points, each mark counted with its letter
    if ((r.text as Text).last === 14) orphans += r.orphan.length
  }
  assert.ok(orphans > 0)
})

test('a diacritized Arabic heading is an orphan only when its last line is', async () => {
  const said = head + ' عَادَ إِلَى الْبَيْتِ'
  const r = await heading(said, 260)
  agrees(said, r.text as Text, r.orphan.length)
})
