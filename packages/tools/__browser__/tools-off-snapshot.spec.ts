// the stored pages have the text of before beta.11 made it shorter
import '../../core/__tests__/asWritten.ts'
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import test from 'node:test'
import { builtHashes, sampleApp } from './fixtures/sample-app.ts'

// Stages 7b, 8 and 9 compare against this. A change to the file needs a stated reason unrelated to tools or surfaces.
const SNAPSHOT = new URL(
  './fixtures/app-tools-off.snapshot.json',
  import.meta.url,
)

test('the sample application built with tools off matches the checked-in snapshot', async t => {
  const now = await builtHashes(await sampleApp(t))
  if (process.env.CULM_UPDATE_SNAPSHOT === '1')
    await writeFile(SNAPSHOT, JSON.stringify(now, null, 2) + '\n')
  assert.deepEqual(now, JSON.parse(await readFile(SNAPSHOT, 'utf8')))
})
