import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'

const root = new URL('../../../', import.meta.url)
const hosts = [
  ...readdirSync(new URL('core/src/scripts/', root))
    .filter(f => f.endsWith('Host.ts'))
    .map(f => `core/src/scripts/${f}`),
  'core/src/scripts/gpuLoader.ts',
  'core/src/scripts/base.ts',
  'webmcp/src/agentHost.ts',
  'webmcp/src/agentTools.ts',
  'surface/src/mountHost.ts',
  'surface/src/frameHost.ts',
]
/**
 * Names shared across scripts on purpose:
 * - `_r`: `document` marker `navHost` clears so a swapped-in page re-runs `statesHost`
 * - `_P`: state write hook `statesHost` exposes, and `liveHost` and the form script in `base` call
 * - `_a`, `_c`, `_d`, `_t`: the latest request, the setting, the rows and the waiting timer of a live node, which the tabs script in `base` reads and lets go when another tab changed a value
 * - `__culm`: `window` live runtime handle `liveHost` exposes for `navHost`, `islandsHost`, `rowsHost` and the share and tabs scripts in `base`
 * - `_N` on a row: the rows script's filters leave it out; `_V` on the document: the list tools' draw, which that script calls for a list they
 *   work on (`_b`), with the tag it is filtered by (`_D`)
 * - `_R`: the data of a row, which `liveHost` puts on the row it draws and `rowsHost` reads; on the document the run-once mark of the reading part of `base`
 * - `_dress`: the hook `rowsHost` puts on a live row so `liveHost` can refresh its controls when the row stays in place
 * - `_a`, `_c`, `_d`, `_L` on a live node: its request, its setting, the rows drawn and whether a write is on its way, by which `rowsHost` empties
 *   a live node of a sheet that another row opens; by `_L` `agentTools` knows that a second press sends nothing
 * - `_L`, `_k`: on the document the run-once marks of the layer and keys parts of `base`, on an element a write on its way and the tools
 *   script's own; they never meet. (`_K` is the same inside `base`: the days part's on the document, the keys part's on a popover.)
 * - `_W`, `_fu`: the run-once mark of the follow part of `base` and its mark on a field the visitor changed, which `rowsHost` only reads
 * - `_s` on a live node: a tool call waits for it, which `agentHost`, `rowsHost` and, for a form just pressed, `agentTools` set and ask
 * - `_X` on a form: the words of an agent the visitor has yet to see. `agentTools` sets it and `liveHost` sends nothing while it is there
 * - `_culmTool`: `window` hook of the second tool script, which the first one calls
 * - `_c` in `agentTools`: a list's tool asks its own questions through the setting; `_Q` keeps what it asked with before. `_Q` in `base` is
 *   on `document`; they never meet
 * - `_B`: `document` hook of the script of `data-vf`: after a refused call `agentHost` gives it each control with the `_fu` it had
 * - `__culmBeaconLocal`: `window` localhost test seam read by `beaconHost` and `vendorsHost`
 */
const shared: Record<string, string[]> = {
  _r: ['statesHost.ts', 'navHost.ts'],
  _P: ['statesHost.ts', 'liveHost.ts', 'base.ts', 'mountHost.ts'],
  _a: ['liveHost.ts', 'base.ts', 'rowsHost.ts'],
  _c: ['liveHost.ts', 'base.ts', 'rowsHost.ts', 'agentTools.ts'],
  _d: ['liveHost.ts', 'base.ts', 'rowsHost.ts'],
  _t: ['liveHost.ts', 'base.ts'],
  __culm: [
    'liveHost.ts',
    'navHost.ts',
    'islandsHost.ts',
    'rowsHost.ts',
    'base.ts',
    'agentTools.ts',
  ],
  _s: ['rowsHost.ts', 'agentHost.ts', 'agentTools.ts'],
  _X: ['liveHost.ts', 'agentTools.ts'],
  _culmTool: ['agentHost.ts', 'agentTools.ts'],
  _Q: ['base.ts', 'agentTools.ts'],
  _R: ['liveHost.ts', 'rowsHost.ts', 'base.ts'],
  _dress: ['liveHost.ts', 'rowsHost.ts'],
  _L: ['liveHost.ts', 'rowsHost.ts', 'base.ts', 'agentTools.ts'],
  _k: ['toolsHost.ts', 'base.ts'],
  _W: ['base.ts', 'rowsHost.ts'],
  _fu: ['base.ts', 'rowsHost.ts', 'agentHost.ts'],
  _B: ['base.ts', 'agentHost.ts'],
  _N: ['toolsHost.ts', 'rowsHost.ts'],
  _V: ['toolsHost.ts', 'rowsHost.ts'],
  _b: ['toolsHost.ts', 'rowsHost.ts'],
  _D: ['toolsHost.ts', 'rowsHost.ts'],
  __culmBeaconLocal: ['beaconHost.ts', 'vendorsHost.ts'],
}
/** Non-underscore custom DOM/document/window properties checked even when accessed via untyped casts. */
const customNonUnderscore = ['observed', 'culmGpu', 'dataLayer', 'gtag', 'fbq']
const customRe = new RegExp(
  `\\b[\\w)\\]]\\.(${customNonUnderscore.join('|')})\\b`,
  'g',
)

test('no two host scripts write the same custom DOM, document, or window property', () => {
  const by = new Map<string, string[]>()
  for (const f of hosts) {
    const src = readFileSync(new URL(f, root), 'utf8')
    const file = f.split('/').pop()!
    const names = new Set<string>()
    for (const m of src.matchAll(/[\w)\]]\??\.(__?[A-Za-z]\w*)/g))
      names.add(m[1]!)
    for (const m of src.matchAll(/\b(__?[A-Za-z]\w*)\??:/g)) names.add(m[1]!)
    for (const m of src.matchAll(
      /(?:Document|Window|HTMLElement|Element|HTMLFormElement|Node)\s*&\s*\{([^{}]+)\}/g,
    )) {
      for (const k of m[1]!.matchAll(/(?:^|[,;\n])\s*([A-Za-z_$]\w*)\??:/g))
        names.add(k[1]!)
    }
    for (const m of src.matchAll(customRe)) names.add(m[1]!)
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
  // the allowlist is exactly the sets named, no more
  for (const [n, fs] of Object.entries(shared))
    assert.deepEqual(by.get(n)?.sort(), [...fs].sort(), n)
  // non-underscore properties on DOM/document/window (like gpuLoader's `observed`) are actually tracked
  assert.deepEqual(by.get('observed'), ['gpuLoader.ts'])
})
