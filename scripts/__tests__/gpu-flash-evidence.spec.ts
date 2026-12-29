import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { gunzipSync } from 'node:zlib'
import { renderGpuHost, renderGpuWorker } from '../gen-scripts.ts'

const sha = (b: string | Buffer) => createHash('sha256').update(b).digest('hex')

test('the exact checked renderer has independent reports for both controls and limited clips', () => {
  const host = sha(renderGpuHost())
  const worker = sha(renderGpuWorker())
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

test('the scenes that move, stop, overlap and mix have reports for the same renderer, at single pixels too', () => {
  const host = sha(renderGpuHost())
  const worker = sha(renderGpuWorker())
  const files = new URL(
    `../../docs/gpu/evidence/iris/host-${host.slice(0, 16)}/scenes/`,
    import.meta.url,
  )
  const json = (name: string) =>
    JSON.parse(readFileSync(new URL(name, files), 'utf8'))
  const report = json('summary.json')
  assert.equal(report.hostSha256, host)
  assert.equal(report.passed, true)
  // the control of these goes without a rule of the host, and keeps the limiter
  const stops = ['burst', 'stop', 'stops', 'turns']
  const mixes = ['child', 'footer', 'shadow']
  const moves = ['resize', 'scroll', 'sticky', 'turn']
  const names = [
    ...['bright', 'grow', 'layer', 'overlap', 'pair', 'quality', 'stripes'],
    ...['three', 'tilt'],
    ...stops,
    ...mixes,
    ...moves,
  ]
    .flatMap(s =>
      ['grey', 'red'].flatMap(c =>
        ['control', 'limited', ...(moves.includes(s) ? ['still'] : [])].map(
          role => `${s}-${c}-${role}`,
        ),
      ),
    )
    // these would add no proof: the controls stay within the limit; and no shader draws, as in grey
    .filter(
      n => !/^(turns-.*-control|(child|footer|shadow)-red-limited)$/.test(n),
    )
  assert.equal(names.length, 83)
  assert.deepEqual(
    report.runs.map((r: { clip: string }) => r.clip),
    names.sort(),
  )
  // without the wait these change too little to be a flash, so they say nothing about it
  const holds = ['stop-grey', 'stops-grey']
  for (const run of report.runs) {
    const [scene, colour, role] = run.clip.split('-')
    // the largest step means nothing when no region was compared with itself; one that never comes into the window has 0
    assert.ok(
      run.picturesCompared?.some((n: number) => n > 0),
      run.clip,
    )
    // of a control the line in the summary is all there is
    if (role !== 'control') {
      const capture = json(`${run.clip}.json`)
      assert.equal(capture.host, host)
      assert.equal(capture.clipSha256, run.clipSha256)
    }
    const rule = stops.includes(scene) || mixes.includes(scene)
    assert.deepEqual(
      [run.fixtureWorkerBodySha256 === worker, run.fixtureHost === host],
      role === 'control' ? [rule, !rule] : [role === 'limited', true],
      run.clip,
    )
    const views = [[run, '']]
    if (run.onePhase) views.push([run.onePhase, '-phase'])
    assert.equal(
      !!run.onePhase,
      ['sticky', 'stripes', 'three'].includes(scene),
      run.clip,
    )
    for (const [view, end] of role === 'control' ? [] : views)
      assert.equal(
        sha(
          gunzipSync(readFileSync(new URL(`${run.clip}${end}.csv.gz`, files))),
        ),
        view.reportSha256,
      )
    const axis = colour === 'red' ? 'Red' : 'Luminance'
    if (role === 'control')
      assert.equal(
        views.some(([v]) => v.frameResults[axis][3] > 0) ||
          run.changesAtOnePixel[axis].most > 6,
        !holds.includes(`${scene}-${colour}`),
        run.clip,
      )
    if (role !== 'limited') continue
    // a stop shows the background again
    if (!stops.includes(scene))
      assert.equal(run.picturesOverOneCode, 0, run.clip)
    // three flashes are six changes; a page that moves is compared with the one that has no shader by the analyzer
    if (!moves.includes(scene))
      for (const a of ['Luminance', 'Red'])
        assert.ok(run.changesAtOnePixel[a].most <= 6, run.clip)
    for (const [view] of views)
      for (const a of ['Luminance', 'Red'])
        for (const bad of stops.includes(scene) ? [2, 3] : [1, 2, 3])
          assert.equal(view.frameResults[a][bad] ?? 0, 0, run.clip)
  }
})

test('the scene that does not pass is reported, and the docs say so', () => {
  const host = sha(renderGpuHost()).slice(0, 16)
  const docs = new URL('../../docs/gpu/', import.meta.url)
  const report = JSON.parse(
    readFileSync(
      new URL(`evidence/iris/host-${host}/open/summary.json`, docs),
      'utf8',
    ),
  )
  assert.equal(report.passed, false)
  const limited = report.runs.find(
    (r: { clip: string }) => r.clip === 'cyan-grey-limited',
  )
  assert.ok(limited.frameResults.Red[3] > 0)
  assert.equal(limited.largestStepInARegion, 1)
  assert.match(
    readFileSync(new URL('flash-analysis.md', docs), 'utf8'),
    /A limited shader can fail EA IRIS for red/,
  )
})
