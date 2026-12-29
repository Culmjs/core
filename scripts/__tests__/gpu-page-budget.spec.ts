import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import test from 'node:test'
import {
  TRIGGERS_TIMELINE_SCRIPT,
  PLAYBACK_TIMELINE_SCRIPT,
} from '../../packages/core/src/scripts/scriptsMin.ts'

for (const interactive of [false, true])
  test(`production mixed page compiles with ${interactive ? 'interactive, unreviewed' : 'playback, reviewed'} GPU content`, () => {
    const output = execFileSync(
      process.execPath,
      [
        '--conditions=@culmjs/source',
        '--import',
        'tsx',
        'scripts/gpu-flash-price.ts',
        '--require-fit',
        ...(interactive ? ['--interactive', '--unreviewed'] : []),
      ],
      { encoding: 'utf8' },
    )
    const row = output
      .trim()
      .split('\n')
      .map(line => JSON.parse(line))
      .find(r => r.profile === 'release')
    assert.ok(row)
    assert.equal(
      row.sha256,
      '07a3314dcbd900422af5e4a2d986268ea2d0b2d10dbcc4596459931b1fa76743',
    )
    assert.equal(
      row.stats.scriptBytes.timeline,
      Buffer.byteLength(
        interactive ? TRIGGERS_TIMELINE_SCRIPT : PLAYBACK_TIMELINE_SCRIPT,
      ),
    )
    assert.ok(row.stats.scriptBytes.states > 0)
    assert.deepEqual(row.refusals, [])
  })
