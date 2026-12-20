import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import {
  API_VERSION,
  createRegistry,
  emptySite,
  insertBlock,
  type Plugin,
} from '@culmjs/core'
import { LOOK } from '../src/cli/blank.ts'
import { openBrowser, type Browser } from '../src/measure/browser.ts'
import { runMeasure } from '../src/measure/run.ts'

let browser: Browser
before(async () => {
  const o = await openBrowser()
  assert.ok(o.ok, o.ok ? '' : JSON.stringify(o.problems))
  browser = o.browser
})
after(async () => {
  await browser?.close()
})

/** A plug-in whose one block is a link-sized button, 22 px tall, as shadcn's badge link is. */
const kit = (allow: Plugin['allow']): Plugin => ({
  name: 'kit',
  version: 1,
  api: [API_VERSION],
  runs: ['build'],
  trust: 'declarative',
  allow,
  blocks: [
    {
      id: 'kit.link',
      version: 1,
      name: 'Link',
      category: 'utility',
      looks: [
        {
          id: 'default',
          name: 'Default',
          tree: {
            id: 'link',
            kind: 'button',
            name: 'Link',
            slot: { grow: 0, align: 'start' },
            props: { label: 'Badge link' },
            style: { base: { height: { n: 22, unit: 'px' }, padding: 0 } },
          },
        },
      ],
      settings: [],
    },
  ],
})

/** What a real Chrome measures for the block at 390 px, with the plug-in's `allow`. */
async function tapFindings(allow: Plugin['allow']) {
  const registry = createRegistry()
  registry.use(kit(allow))
  const doc = emptySite('T', LOOK)
  const b = insertBlock(registry, 'kit.link', 'default', 'l1')
  assert.ok(b.ok)
  doc.pages[0]!.root.children = [b.root]
  const report = await runMeasure({
    doc,
    registry,
    data: { rows: {} },
    revision: 0,
    browser,
    pages: ['home'],
    widths: [390],
    themes: ['light'],
  })
  return report.findings.filter(f => f.check === 'tap-target')
}

test('a link 22 px tall is a finding with no floor, and is allowed by the plug-in only with a floor of 22 or less', async () => {
  const bare = await tapFindings([{ rule: 'tap-target' }])
  assert.equal(bare.length, 1, JSON.stringify(bare))
  assert.match(String(bare[0]!.observed), / x 22$/)
  assert.equal(bare[0]!.allowedBy, undefined)
  const floored = await tapFindings([{ rule: 'tap-target', floor: 20 }])
  assert.equal(floored.length, 1)
  assert.equal(floored[0]!.observed, bare[0]!.observed)
  assert.equal(floored[0]!.allowedBy, 'kit')
  const over = await tapFindings([{ rule: 'tap-target', floor: 23 }])
  assert.equal(over[0]!.allowedBy, undefined)
})
