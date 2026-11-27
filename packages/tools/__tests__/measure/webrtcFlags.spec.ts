import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

// The driver hides WebRTC and DNS prefetch from the pages it measures. A framed island's policy does not: CSP has no WebRTC control and the
// sandbox does not remove it (see "Decisions recorded in Task 8" in docs/app/limits.md, and the skipped `webrtc_probe` in
// __browser__/frame-attacks.spec.ts). Anyone who removes these flags must know that the frame tests then see an open channel, and anyone who
// reads that the tests pass must know the flags are what makes WebRTC quiet there.
test('the driver still launches Chromium with the two flags that mask WebRTC and DNS prefetch', () => {
  const src = readFileSync(
    new URL('../../src/measure/browser.ts', import.meta.url),
    'utf8',
  )
  for (const flag of [
    '--dns-prefetch-disable',
    '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
  ])
    assert.ok(
      src.includes(`'${flag}'`),
      `${flag} is gone from browser.ts: the frame attack tests no longer run with WebRTC masked; read limits.md (Task 8) before changing it`,
    )
})
