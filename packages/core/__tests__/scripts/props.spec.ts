import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'

const root = new URL('../../../', import.meta.url)
const hosts = [
  ...readdirSync(new URL('core/src/scripts/', root))
    .filter(f => f.endsWith('Host.ts'))
    .map(f => `core/src/scripts/${f}`),
  'webmcp/src/agentHost.ts',
  'surface/src/mountHost.ts',
  'surface/src/frameHost.ts',
]
/** Names two host scripts share on purpose: the marker on `document` that the navigation script clears so a swapped-in page runs the states script again, and the one state write the live script calls. */
const shared: Record<string, string[]> = {
  _r: ['statesHost.ts', 'navHost.ts'],
  _P: ['statesHost.ts', 'liveHost.ts'],
}

test('no two host scripts write the same element property', () => {
  const by = new Map<string, string[]>()
  for (const f of hosts) {
    const src = readFileSync(new URL(f, root), 'utf8')
    const file = f.split('/').pop()!
    const names = new Set<string>()
    for (const m of src.matchAll(/\b[\w)\]]\.(_[A-Za-z]\w*)/g)) names.add(m[1]!)
    for (const m of src.matchAll(/\b(_[A-Za-z]\w*)\??:/g)) names.add(m[1]!)
    for (const n of names) by.set(n, [...(by.get(n) ?? []), file])
  }
  const bad = [...by]
    .filter(
      ([n, fs]) => fs.length > 1 && !fs.every(f => shared[n]?.includes(f)),
    )
    .map(
      ([n, fs]) =>
        `element property "${n}" is written by ${fs.join(' and ')}; each host needs its own name`,
    )
  assert.deepEqual(bad, [])
  // the allowlist is exactly the pairs named, no more
  for (const [n, fs] of Object.entries(shared))
    assert.deepEqual(by.get(n)?.sort(), [...fs].sort(), n)
})
