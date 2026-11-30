import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runChecks, type SiteDocument } from '@culmjs/core'
import { openProject } from '../../src/folder/project.ts'
import { chromeFolder } from '../cuj/kit.ts'

/** The trees chrome-as-inserted names on home of the fixture site with chrome-pkg, its pages holding only blocks and pieces, after `edit` has changed its document. */
async function templateFindings(edit: (d: SiteDocument) => void) {
  const p = await openProject(await chromeFolder())
  const doc = p.loaded.doc!
  // the fixture's hand-written texts would make it the person's own already
  for (const pg of doc.pages)
    pg.root.children = pg.root.children!.filter(
      c => c.origin || c.kind === 'instance',
    )
  edit(doc)
  return doc.pages.flatMap(pg =>
    runChecks({
      revision: 1,
      page: pg.id,
      dir: 'ltr',
      layouts: [],
      contrast: [],
      doc,
      registry: p.registry,
      loaded: { fonts: true, assets: true },
    })
      .filter(f => f.check === 'chrome-as-inserted' && pg.id === 'home')
      .map(f => {
        assert.equal(
          f.message,
          'A header or footer block is still as inserted, on a site with its own content.',
        )
        assert.equal(f.fix, 'Edit the block, or remove it.')
        return f.nodes.join()
      }),
  )
}
const addText = (d: SiteDocument) =>
  d.pages[0]!.root.children!.push({
    id: 'mine',
    kind: 'text',
    name: 'Mine',
    slot: {},
    props: { level: 'p', runs: [{ text: 'Mine' }] },
  })

test('the site gives no chrome-as-inserted: it is pristine', async () => {
  assert.deepEqual(await templateFindings(() => {}), [])
})

test('the site with one added text on home gives chrome-as-inserted on header and on footer', async () => {
  const f = await templateFindings(addText)
  assert.deepEqual(f, ['header', 'footer'])
})

test('the same with the header padding changed gives chrome-as-inserted on footer only', async () => {
  const f = await templateFindings(d => {
    addText(d)
    d.header!.style!.base!.padding = 40
  })
  assert.deepEqual(f, ['footer'])
})

test('a header with its button removed still gives chrome-as-inserted; a changed look does not', async () => {
  const f = await templateFindings(d => {
    addText(d)
    d.header!.children![0]!.children = d.header!.children![0]!.children!.filter(
      c => c.id !== 'header.button',
    )
  })
  assert.deepEqual(f, ['header', 'footer'])
  const g = await templateFindings(d => {
    addText(d)
    d.header!.style!.base!.bg = 'brand'
  })
  assert.deepEqual(g, ['footer'])
})
