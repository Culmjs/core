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
