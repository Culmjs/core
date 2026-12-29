import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { gunzipSync } from 'node:zlib'
import { renderGpuHost, renderGpuWorker } from '../gen-scripts.ts'

const sha = (b: string | Buffer) => createHash('sha256').update(b).digest('hex')

test('the exact checked renderer has independent reports for both controls and limited clips', () => {
  const host = sha(renderGpuHost(true))
  const worker = sha(renderGpuWorker(true))
  const key = `host-${host.slice(0, 16)}`
  const root = new URL('../../docs/gpu/evidence/', import.meta.url)
  const files = new URL(`iris/${key}/`, root)
  const json = (u: URL) => JSON.parse(readFileSync(u, 'utf8'))
  const report = json(new URL('summary.json', files))
  assert.equal(report.passed, true)
  assert.equal(report.hostSha256, host)
  assert.equal(report.workerSha256, worker)
  assert.equal(report.runs.length, 4)
  for (const fixture of ['achromatic', 'saturated-red']) {
    for (const role of ['control', 'limited']) {
      const name = `${fixture}-${role}`
      const row = report.runs.find(
        (r: { fixture: string; role: string }) =>
          r.fixture === fixture && r.role === role,
      )
      assert.ok(row?.meetsFixtureExpectation, name)
      const rel = fixture === 'achromatic' ? '' : `${fixture}/`
      const capture = json(
        new URL(`task-7/${key}/${rel}${role}-summary.json`, root),
      )
      assert.equal(capture.host, host)
      assert.equal(capture.workerBodySha256, worker)
      assert.equal(
        capture.fixtureWorkerBodySha256 === worker,
        role === 'limited',
      )
      assert.equal(row.clipSha256, capture.clipSha256)
      const raw = gunzipSync(readFileSync(new URL(`${name}.csv.gz`, files)))
      assert.equal(sha(raw), row.reportSha256)
      assert.equal(row.frames, 180)
      if (role === 'limited') {
        assert.deepEqual(row.frameResults, {
          Luminance: { 0: 180 },
          Red: { 0: 180 },
        })
      } else {
        assert.ok(row.frameResults.Luminance[3] > 0)
        if (fixture === 'saturated-red') assert.ok(row.frameResults.Red[3] > 0)
      }
    }
  }
})

test('pages that move have reports for the shipped host, at single pixels too', () => {
  const host = sha(renderGpuHost(true))
  const files = new URL(
    `../../docs/gpu/evidence/iris/host-${host.slice(0, 16)}/scenes/`,
    import.meta.url,
  )
  const report = JSON.parse(
    readFileSync(new URL('summary.json', files), 'utf8'),
  )
  assert.equal(report.passed, true)
  assert.equal(report.hostSha256, host)
  const names = report.runs.map((r: { clip: string }) => r.clip)
  for (const scene of [
    'scroll',
    'pair',
    'stop',
    'stops',
    'child',
    'shadow',
    'shadows',
    'footer',
    'layer',
  ])
    for (const colour of ['grey', 'red'])
      for (const role of ['control', 'limited'])
        assert.ok(names.includes(`${scene}-${colour}-${role}`))
  for (const r of report.runs) {
    const capture = JSON.parse(
      readFileSync(new URL(`${r.clip}.json`, files), 'utf8'),
    )
    assert.equal(capture.host, host)
    assert.equal(capture.clipSha256, r.clipSha256)
    const raw = gunzipSync(readFileSync(new URL(`${r.clip}.csv.gz`, files)))
    assert.equal(sha(raw), r.reportSha256)
    if (capture.role !== 'limited') continue
    // what was captured is what ships
    assert.equal(capture.fixtureHost, host)
    assert.equal(capture.fixtureWorkerBodySha256, sha(renderGpuWorker(true)))
    assert.equal(r.overall[0].startsWith('PASS'), true, r.clip)
    // three flashes are six changes; a page that scrolls is compared with its picture by the analyzer
    if (capture.scene !== 'scroll')
      for (const axis of ['Luminance', 'Red'])
        assert.ok(r.changesAtOnePixel[axis].most <= 6, r.clip)
  }
})
