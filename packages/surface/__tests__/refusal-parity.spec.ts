import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { test } from 'node:test'
import { renderClient } from '../../../scripts/build-client.ts'
import { PROBES, runProbes, type Client, type Result } from './parityProbes.ts'

/** What client.js answered at d2ebe8d3, before the site-only checks left it. */
const BASELINE = JSON.parse(
  readFileSync(
    new URL('./refusal-parity.d2ebe8d3.json', import.meta.url),
    'utf8',
  ),
) as { from: string; probes: Record<string, Result> }

/** The probes whose answer may differ from the baseline, and what it is now. Each is refused before and after. */
const CHANGED: Record<string, Result> = {}

test('client.js refuses what it refused at d2ebe8d3, with the same problems', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'culm-parity-'))
  try {
    const file = join(dir, 'client.js')
    writeFileSync(file, renderClient())
    const got = runProbes((await import(pathToFileURL(file).href)) as Client)
    assert.deepEqual(Object.keys(BASELINE.probes), Object.keys(PROBES))
    for (const [name, was] of Object.entries(BASELINE.probes)) {
      const now = CHANGED[name]
      if (now) assert.equal(was.ok || now.ok, false, `${name} stays refused`)
      assert.deepEqual(got[name], now ?? was, name)
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
