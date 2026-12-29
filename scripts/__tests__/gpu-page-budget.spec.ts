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
      '7a195c4dd3c2319896cb6d2607351ab7a2c283f7d1113443d6f426003426bc2b',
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
