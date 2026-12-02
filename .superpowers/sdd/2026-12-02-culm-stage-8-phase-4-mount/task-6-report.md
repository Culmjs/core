# Task 6 report: states, stand-in window, scrollTo

Commit `feat(surface): run states in the shadow root, report goTo` on `stage-8-mount`. Nothing under packages/core/src changed; docs/agent-comparison/ untouched.

## Done
- `mountHost.ts`: after every applied patch the previous states controller is aborted and `hostStates(doc, win, signal)` runs with a stand-in doc (ids found only inside the shadow root) and win (matchMedia; a `location` whose href setter reports `{kind:'goTo', href}` when `urlOk` and no link click is dispatching; no IntersectionObserver). A capture-phase click listener marks a click inside `a[href]`; the bubble handler reports the link and clears it. `destroy` aborts the states controller.
- Task 5 minors: (1) submit input built with `Object.fromEntries` of entries: own `__proto__` kept, plain object; duplicate data-key: the LAST wins. (2) `new URL` guarded: refused href is cancelled, not reported, a following press still reports. (3) length 3 asserted. (4) link click defaultPrevented asserted. (5) after destroy and after takeover no event from the old listeners (and a held trigger does not change state after destroy).
- Tests: 6 brief tests, hostile data-key, URL guard, destroy/takeover; gen-scripts asserts `data-s-on` and `scrollIntoView` in the bundle.

## Finding (core, not edited)
`hostStates` calls `el.closest('[data-s-' + arg + ']')` for every verb. For goTo the arg is a percent-encoded URL, which is not a valid attribute selector: Chrome throws SyntaxError and the whole run dies. The mount works around it: its stand-in `querySelectorAll` gives each element an own `closest` that returns null for a selector `CSS.supports` refuses. The compiled page script has the same problem for goTo triggers; worth a core fix (guard or skip `closest` unless the verb is set/toggle/step).

## Size (limit 10,000)
Before Task 6: 8,365. First full build: 10,479 (hostStates itself adds 1,898 in the bundle, 1,704 alone). Reduction pass, bytes of mount.js after each step:

| Step | mount.js |
|---|---|
| with hostStates, no reduction | 10,479 |
| SVG_CASE from one camel-case string, one `no()` helper for "not allowed" errors | 10,267 |
| one regex in `runtime()` | 10,242 |
| shorter unpinned error texts, `plain` via includes | 10,149 |
| `link(say)` for click and auxclick, `node()` helper | 10,098 |
| `alike()` for tag/type/key checks, `svgOf.get(id) \|\|` | 10,054 |
| `style.setProperty` with empty saved value removes it | 10,026 |
| `on(type, fn, capture)` serves the capture listener | 9,966 |
| keep literal `data-s-on` test (brief), goTo closest guard (+138) | 10,092 |
| TAGS/ATTRS take the SVG names from the same two strings | 10,003 |
| three shorter error texts | 9,984 |

Nothing removed: same tag, attribute and address lists (same membership), same checks. Rejected: replacing `live` with `signal.aborted` (+17).

## Gate
npm test 3024 tests, 3022 pass, 0 fail, 2 skipped; typecheck, lint, check:layers, check:terms, format-check clean; mount.spec 32, rows.spec, size test pass. mount.js 9,984 bytes.

## Fix report (review of Task 6)
Changes in `mountHost.ts`:
1. Important 1: the stand-in `closest` lets only `^\[data-s-[a-z0-9-]+\]$` through (null otherwise), so `CSS.supports` is gone. `held` and `shown` are set before `hostStates`, which now runs inside `run()` (throw rethrown on a microtask, as `onAction` errors already were), so the view stays consistent even if the states run fails.
2. Important 2: every element given the override is recorded and the own `closest` is deleted right after `hostStates` returns. Evidence it needs no override later: the click, toggle and goTo tests pass after the delete, and the test asserts no element in the root has an own `closest`.
3. Minor 3: the `/data-s-on/` assertion is dropped; `scrollIntoView` stays as the proof.
4. Minor 4: the mark is set by assignment in the capture listener on every click and also cleared by `setTimeout` (a task after the dispatch). A microtask was NOT used: for a real (trusted) click Chrome runs microtasks between listeners (Task 5 finding), so a microtask reset would clear the mark before the goTo trigger at the target runs. The bubble-phase reset was dropped (the timer covers it).

Tests (mount.spec.ts, 34 now): `a crafted trigger neither throws after the draw nor stops a later trigger` (the exact value from the review, then a partial patch applies, then the later `toggle:m` works); `a link whose click is stopped inside the root leaves no mark behind` (a hover goTo trigger afterwards reports); the first states test also asserts no own `closest` remains.
Red (old mountHost.ts and mount.js): 3 failed (click trigger own-closest check, crafted trigger, stale mark). Green after.

Command: `node --conditions=@culmjs/source --import tsx --test packages/surface/__browser__/mount.spec.ts packages/surface/__browser__/rows.spec.ts scripts/__tests__/gen-scripts.spec.ts packages/surface/__tests__/*.spec.ts`: tests 99, pass 99, fail 0, `mount.js: 9909 bytes`. typecheck, lint, check:layers, check:terms, format-check clean. Full npm test not re-run (only packages/surface and gen-scripts.spec touched).

Byte table (mount.js, limit 10,000; start 9,984):
| Step | bytes |
|---|---|
| fixes as first written (regex closest, try/finally, delete, timer) | 10,117 |
| one `run()` for onAction and states, `hooked.push(...l)` | 10,097 |
| drop bubble reset, `link` returns nothing | 10,076 |
| `verdict` with one `same`, css/fonts check via `.some` | 10,032 |
| one regex in `runtime`, `for in was` | 10,005 |
| one loop saves and sets host style | 10,002 |
| `own = Object.hasOwn`, `doc = document` aliases | 9,909 |
Nothing removed: same lists, checks and features.
