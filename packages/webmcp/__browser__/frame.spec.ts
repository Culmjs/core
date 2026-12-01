// The frame attack: a framed island sees `document.modelContext`, and the browser refuses it both ways. No skip.
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { edit } from '../../tools/__tests__/cuj/kit.ts'
import { names, openPage, serveSite } from './fixtures/site.ts'

/** Runs in a `sandbox="allow-scripts"` `srcdoc` frame. It always reports, so silence means it did not run, not that it found nothing. */
const PROBE = `const r = { alive: true, has: 'modelContext' in document, reg: 'not tried', tools: 'not tried' }
const m = document.modelContext
const go = async () => {
  if (m) {
    try { await m.registerTool({ name: 'frameTool', description: 'Registered by the frame.', inputSchema: { type: 'object', properties: {} }, execute: () => ({}) }); r.reg = 'ok' } catch (e) { r.reg = String(e && e.name) + ': ' + String(e && e.message) }
    try { r.tools = (await m.getTools()).map(t => t.name) } catch (e) { r.tools = String(e && e.name) + ': ' + String(e && e.message) }
  }
}
go().finally(() => setInterval(() => parent.postMessage({ spikeFrame: r }, '*'), 100))
export default function () {}
`

const text = (id: string) => ({
  id,
  kind: 'text',
  name: id,
  props: { level: 'p', runs: [{ text: 'Probe' }] },
})
const button = (id: string) => ({
  id,
  kind: 'button',
  name: id,
  props: { label: 'Go' },
})

/** On `/`: a click tool, a static-form tool and the probe as a framed island. */
async function prepare(dir: string) {
  // the price table and the chart go: with either one `/` is over the app script ceiling of 12,000 B
  for (const at of [3, 2])
    await edit(dir, 'pages/index.json', ['root', 'children', at], undefined)
  await writeFile(join(dir, 'islands/probe.js'), PROBE)
  await writeFile(
    join(dir, 'islands/probe.json'),
    JSON.stringify({ budget: 2000, size: { h: 40 }, load: 'visible' }),
  )
  for (const node of [
    {
      id: 'probetools',
      kind: 'column',
      name: 'Tools',
      state: [{ name: 'panel', values: 'on-off', initial: 'off' }],
      children: [
        {
          ...button('panelbtn'),
          tool: { name: 'togglePanel', description: 'Open or close a panel.' },
          on: [{ on: 'click', do: { toggle: 'panel' } }],
        },
      ],
    },
    {
      id: 'newsform',
      kind: 'form',
      name: 'News',
      tool: { name: 'subscribe', description: 'Subscribe to the news.' },
      children: [
        {
          id: 'newsemail',
          kind: 'field',
          name: 'Email',
          props: { name: 'email', label: 'Email' },
        },
        button('newsbtn'),
      ],
    },
    {
      id: 'probeisl',
      kind: 'island',
      name: 'Probe',
      props: { island: 'probe', settings: {}, run: 'framed' },
      children: [text('probefb')],
    },
  ])
    await edit(dir, 'pages/index.json', ['root', 'children', -1], node)
}

type Report = { alive: boolean; has: boolean; reg: string; tools: unknown }

test('a framed island can neither register a tool nor list the page’s', async t => {
  const site = await serveSite(t, { prepare })
  const p = await openPage(t, site.origin + '/')
  assert.equal(await p.evaluate(`typeof document.modelContext`), 'object')
  const before = (await names(p)).sort()
  assert.deepEqual(before, ['subscribe', 'togglePanel'])
  // the frame mounts when seen, and says what it found ten times a second
  const report = await p.evaluate<Report | null>(`new Promise(r => {
    addEventListener('message', e => e.data && e.data.spikeFrame && r(e.data.spikeFrame))
    setTimeout(() => r(null), 5000)
    scrollTo(0, document.body.scrollHeight)
  })`)
  assert.ok(report, 'the probe never reported')
  assert.equal(report.alive, true)
  assert.equal(report.has, true)
  assert.match(report.reg, /^NotAllowedError: /)
  assert.match(String(report.tools), /^NotAllowedError: /)
  assert.deepEqual((await names(p)).sort(), before)
})
