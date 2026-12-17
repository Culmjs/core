# Stage 5 spike: measured limits for the owner

**Status: APPROVED by the owner on 2026-11-26** (see "The decision"). The measurements below are the spike's; the ceilings the owner approved are in `BUDGETS` in `packages/core/src/compile/budgets.ts`.

## Reproduce

Measured against the compiler at `f9090f22a05cc3f0813229a93f1d3fe5f8127a1d` (branch `stage-5`); `git log -1 --format=%H -- scripts/app-spike.ts` identifies the spike revision. Apple M4 Max, arm64, macOS 27.2.1 (26B131), Node 26.13.1, esbuild 0.28.2. Chromium is `HeadlessChrome/156.0.8078.4`, driven by the repository's own CDP driver (`packages/tools/src/measure/browser.ts`), with no playwright.

```sh
node --conditions=@culmjs/source --import tsx --test scripts/__tests__/app-spike.spec.ts
node --conditions=@culmjs/source --import tsx scripts/app-spike.ts              # byte table, slice run, (a), (b), (e), (f)
node --conditions=@culmjs/source --import tsx scripts/app-spike.ts --listeners  # (c)
node --conditions=@culmjs/source --import tsx scripts/app-spike.ts --fixtures   # (d), about 2.5 minutes
```

Set `CULM_CHROME` to choose a Chrome. Production code does not import the spike.

## What the slice leaves out

The slice is a floor, not a design. It is plain ES2017 built with the production settings of `scripts/gen-scripts.ts` (`bundle: true`, `format: 'iife'`, `target: 'es2017'`, `minify: true`; the island module is the same build as `esm`). It has:

- values with the three lifetimes (page memory, `sessionStorage`, `localStorage`);
- one `fetch` that sends `Authorization: Bearer …`;
- one `<template>` list of 20 rows written with `textContent`;
- one form sent as JSON;
- a body swap with `pushState` and `popstate` that keeps values and typed input;
- one in-page island loaded by `import()`;
- one `sandbox="allow-scripts"` `srcdoc` frame with a `postMessage` broker (`get`, and `set` for names the island declares).

It has no sign-in, no token expiry or refresh, no error or empty state, no loading state, no retries, no polling or streaming, no `data-*` validation, no focus or scroll handling after a swap, no prefetch, no `<head>` merge on a swap, no form validation, no `file` or `multipart` form, no `AbortController`, and no `popstate` scroll restore. Each of those costs bytes later. Treat every figure below as a lower bound. The slice ran end to end in Chromium under `script-src 'self'`: 20 rows rendered, the `POST` body was `{"a":"1"}` with `Authorization: Bearer T0K` and `Content-Type: application/json`, the three lifetimes read back, a swap to `/two` kept the count (`2`), the typed input (`typed`), the page value and the token, and the island button incremented a session value.

## Byte table

Raw UTF-8 bytes, as the ceilings count them. The shared scripts are the worst-case page of stage 4: base, open and email scripts, states, interactive timeline, the GPU loader and the 9,513-byte GPU host.

| Part                                             |  Bytes |
| ------------------------------------------------ | -----: |
| Shared inline scripts (joined with `;`)          | 10,449 |
| GPU host (separate file)                         |  9,513 |
| **Shared scripts on the worst page**             | 19,962 |
| Room left under `sharedScripts` (20,000)         |     38 |
| `live` (values, fetch, list, form)               |  1,185 |
| `nav` (body swap)                                |    706 |
| `islands` (import, frame, broker)                |    765 |
| **`appJs` (the three new scripts)**              |  2,656 |
| Island module, minified `esm` (not in `appJs`)   |    167 |
| Worst page if the three count in `sharedScripts` | 22,618 |
| Over the 20,000 ceiling                          |  2,618 |

Even this floor is 2,618 bytes over. With 38 bytes of room, no honest version of the three scripts fits under `sharedScripts` as it stands.

## Browser answers (Chromium 156)

**(a) `<script defer src integrity>` under a `script-src` that lists only its hash: runs.** With `script-src 'sha384-…' 'sha384-…' 'sha384-…'` (one per script) and `integrity` on each tag, `live`, `nav` and `islands` all ran. The same page without `integrity` is refused for all three; with the `live` hash left out of the policy, `live.js` is refused. The `'self'` fallback for `_culm/` files is not needed in Chromium. Stage 4's SRI host already depends on this.

**(b) A `srcdoc` frame inherits the page policy.** With `default-src 'none'; script-src <page hash>` and no hash for the frame's inline script, the frame's script is refused. With its hash listed in the **page** policy, it runs. So the compiler must put the hash of each frame document's script in the site policy, and a `<meta>` inside the frame cannot widen what the page allows. The frame's own `<meta>` (`default-src 'none'; script-src 'unsafe-inline'; form-action 'none'`, placed first in the document, so it lands in the implicit `<head>`) blocks all three actions either way. Requests that reached the server, with the frame's script trying `fetch`, a nested frame and a form post:

| Host page policy         | Frame `<meta>` | `fetch` | nested frame | form post (`allow-forms` on) |
| ------------------------ | -------------- | ------- | ------------ | ---------------------------- |
| none                     | none           | left    | left         | left                         |
| none                     | yes            | blocked | blocked      | blocked                      |
| `default-src 'none'; …`  | none           | blocked | blocked      | blocked                      |
| `default-src 'none'; …`  | yes            | blocked | blocked      | blocked                      |
| …plus `frame-src 'self'` | none           | blocked | left         | left                         |
| …plus `frame-src 'self'` | yes            | blocked | blocked      | blocked                      |

With `sandbox="allow-scripts"` only (no `allow-forms`) the form post is refused by the sandbox in every row, whatever the policies say. The `frame meta after body content` variant measures this: with no host policy, a `<meta>` placed after a paragraph in the frame's `<body>` blocked nothing (with `allow-forms`, the `fetch`, the nested frame and the form post all reached the server; Chromium logs that the policy was delivered outside the `<head>`), while the same `<meta>` first blocked all three. Put it first. Under a host policy the frame is limited by the inherited policy in both positions. `form-action` does not fall back to `default-src`, so the frame's `<meta>` must name it.

**(c) What the shared scripts put on `document` and `window`.** Task 6 re-runs these after a body swap. Observed by wrapping `EventTarget.prototype.addEventListener` and the observer constructors, running each script, running it again, then swapping the body and running it again.

| Script          | On `document` or `window`                                                                                         | On elements (replaced by a swap)                                                                       | Second run on the same document                       | After a body swap                                                                                              |
| --------------- | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `BASE_SCRIPT`   | nothing                                                                                                           | `pointermove` on each `.s-site` that holds a `[data-s-pattern]`                                        | adds a second listener on the same host               | safe to re-run: new hosts get listeners                                                                        |
| `OPEN_SCRIPT`   | nothing                                                                                                           | none; calls `showPopover()` on each `[popover][data-s-open]`                                           | calls it again, no listener                           | safe to re-run                                                                                                 |
| `EMAIL_SCRIPT`  | four capture-phase listeners on `document`: `pointerdown`, `focusin`, `keydown`, `click`, each an anonymous arrow | none                                                                                                   | **adds four more**; they cannot be removed or deduped | **do not re-run**: the listeners on `document` survive the swap and already see the new elements               |
| `STATES_SCRIPT` | sets `document._r = 1` (no listener on `document` or `window`)                                                    | listeners on each `[data-s-on]` element and its holder; one `IntersectionObserver` for `*-view` events | does nothing, because `_r` is set                     | does nothing until `delete document._r`; then it adds listeners to the new elements and creates a new observer |

So after a swap Task 6 should re-run `BASE_SCRIPT`, `OPEN_SCRIPT` and `STATES_SCRIPT` (after `delete document._r`), and must not re-run `EMAIL_SCRIPT`. The observer from the first run is not reachable from outside the script.

**(d) The `__browser__` suite under `default-src 'none'` and Task 2's directives: no compiled-site fixture breaks; 8 tests in 3 files differ, and all 8 test the driver or instrument the page.** The policy added next to the measurement sandbox on every answered page was:

`default-src 'none'; script-src <the page's inline hashes and its SRI hash>; style-src 'unsafe-inline'; img-src 'self' data: https:; font-src 'self'; media-src 'self'; frame-src 'none'; connect-src 'none'; form-action 'self'; worker-src 'none'; base-uri 'none'; object-src 'none'`

The spike adds it with a throwaway module hook on `measure/browser.ts`; nothing in the repository changes. Baseline without it: 252 tests, 248 pass, 4 skipped, 0 fail. With it, 26 spec files ran; the 4 skips are unchanged and these tests fail:

- `browser.spec.ts` (5): a page answered from memory, an outside frame, a dedicated worker, a shared worker, a service worker. Each asserts that the driver lists a request the page made to an outside address. The policy refuses `connect-src`, `frame-src` and `worker-src` first, so the driver sees nothing and `blocked` stays empty. The policy does the job these tests check.
- `measure.spec.ts` (1): an image at an outside `http://` address. `img-src` allows only `'self' data: https:`, so the browser refuses it before the driver lists it.
- `gpu-delivery.spec.ts` (2 named, 3 failures counted): two tests read response headers with an in-page `fetch(path)`. `connect-src 'none'` refuses the test's own instrumentation. (A GPU page also needs the host's SRI value in `script-src`; the driver's policy does not list it, so the spike adds `GPU_HOST_INTEGRITY`, which is what `executableHashes` already returns.)

Everything else passes: the motion, shape, recipe, state, GPU composition, GPU host, centre, template and expressive specs. Task 2's own browser test must not use `fetch` from the page to read headers, and the measurement runner must not need `connect-src` for anything it injects.

`style-src 'unsafe-inline'` is a plan decision and the evidence is in the compiler: it writes `style` attributes today, in `compile/elements.ts:191` (`background-image` on a hero), `compile/elements.ts:239` (a centred icon grid), `compile/elementsText.ts:234` (the icon margin), and across `compile/elementsShape.ts` (gradient `stop-color`, shape fill, stroke and mask styles). The predecessor's "no inline style" does not hold, so `style-src 'unsafe-inline'` is needed; this document records it.

**(e) `import()` of a same-origin module under a `script-src` that lists only hashes: refused.** `import('/_culm/i.js')` from `islands.js` (itself allowed by hash) is refused. Adding `'strict-dynamic'` does not help in Chromium (still refused). These pass:

- adding `'self'` (the island loads and its button renders);
- loading the module as `<script type="module" src="/_culm/i.js" integrity="sha384-…">` with the module's hash in `script-src`.

So `import()` alone cannot load island modules under a hash-only policy. In the second case the island rendered through the unchanged `import()` call in `islands.js`, with no violation: the module tag put the module in the document's module map first, and `import()` of the same URL reused it. Two designs follow, and the owner or Task 2 picks one: the compiler writes a `<script type="module" src integrity>` tag for each island on the page and lists its hash in the site policy (the policy stays hash-only, one more hash per island module), or `_culm/` falls back to `'self'`. The spike did not control which of the two starts first, and did not run Safari or Firefox.

**(f) `frame-src 'none'` does not block a `srcdoc` frame.** The frame loaded and its script ran under `default-src 'none'; …; frame-src 'none'` (and under `default-src 'none'` alone, where `frame-src` falls back to `'none'`). A page with a framed island needs no `frame-src` allowance for the `srcdoc` frame itself. `frame-src 'self'` is needed only for a nested frame the island makes to an own-origin address, and the frame's `<meta>` blocks that anyway (table in (b)).

### Safari and Firefox: OWNER ITEMS, still open

The harness drives Chromium only and this spike did not run Safari or Firefox. **(a), (b), (e) and (f) are not answered for either engine.** The owner needs to run, by hand, the pages `scripts/app-spike.ts` serves (the `a_e` and `b_f` experiments), and record the browser versions here. Until then, treat (a) and (e) in particular as Chromium results: an engine that refuses `integrity` hashes in `script-src` needs `'self'` for `_culm/` files, and Safari's treatment of `srcdoc` policy inheritance is unchecked.

## The decision

**Approved 2026-11-26.** Two points needed the owner's decision before Task 2; the owner's answer is at the end of this section.

### How the new scripts count

The predecessor says opt-in scripts "do not count against the 20,000"; `culm.md` says a ceiling covers everything a page can load; stage 4 counted the GPU host. With 38 bytes left, the three scripts cannot fit under 20,000 (the floor is 2,618 bytes over).

**Proposal:** keep `sharedScripts` at 20,000 for base, states, timeline and GPU, and add one `appScripts` ceiling for live + nav + islands. The worst page then carries up to 32,000 bytes of script (20,000 plus 12,000), but only a page that opts into the app features pays for the second part.

### The ceilings

The slice measured 1,185, 706 and 765 bytes, well below the starting candidates, because it leaves out most of what a real script does (list above). The measured figures are a floor, so the proposal keeps the candidates as ceilings instead of replacing them with the slice's sizes: replacing them would force the later tasks to fit inside a prototype's size.

| Ceiling                     | Measured slice (floor) |               Proposed ceiling |
| --------------------------- | ---------------------: | -----------------------------: |
| `liveScript`                |                  1,185 |                          6,000 |
| `navScript`                 |                    706 |                          2,500 |
| `islandsScript`             |                    765 |                          3,500 |
| `appScripts` (all three)    |                  2,656 |                         12,000 |
| each island module          |                    167 | 20,000 unless it declares less |
| `sharedScripts` (unchanged) |                 19,962 |                         20,000 |

The three per-script ceilings add up to 12,000, so `appScripts` at 12,000 is exactly their sum; the owner may set it lower than the sum to force the three to share. The owner may also tighten any figure to the slice plus an allowance of their choosing; the measurements above are the input for that.

**Owner's decision, 2026-11-26: approved as proposed.**

- `sharedScripts` stays 20,000 and counts base, states, timeline and the GPU loader and host.
- `appScripts` is 12,000 and counts live, nav and islands together, the frame runtime once for each frame the page draws, and each island module the page loads.
- Per script: `liveScript` 6,000, `navScript` 2,500, `islandsScript` 3,500. Each island module (`islandModule`) is 20,000 unless it declares less.
- `checkBudgets` checks the shared scripts against 20,000, live + nav + islands + the bytes of the island modules the page loads against `appScripts`, and each script against its own ceiling.
- No other ceiling changes: base 10,000, states 6,193, timeline 8,192, GPU host 9,513, CSS 16,000, elements 2,000, depth 12. The GPU figures (9,513 for the host and 19,962 for the worst page) stay as measured, and `gpuHost.ts` and `gpuWorker.ts` are not touched.

## Decisions recorded in Task 2 (policy)

- **`style-src 'unsafe-inline'`.** The compiler writes `style` attributes (`compile/elements.ts:191` and `:239`, `compile/elementsText.ts:234`, and across `compile/elementsShape.ts`), so a policy with no inline style would break pages the compiler itself writes. The site policy keeps `'unsafe-inline'` for styles only; scripts stay hash-only. This is a plan decision, not an owner ruling.
- **One policy, two forms.** `sitePolicy` is the text of the `<meta>` in every page. `policyHeader` is the same text plus `frame-ancestors 'self'` (and `report-uri <backend>/csp-report` when a backend has `reports: true`), which a `<meta>` ignores. `_headers`, `vercel.json` and `firebase.json` carry the header form. `github-pages` cannot send a header, so its build reports `policyDelivery: 'meta-only'`.
- **Remote images.** With no `origins` key, `img-src` keeps `https:`. Once `origins.img` is declared, only those origins (plus the poster origin of each embed provider the site uses) are listed, and an image outside them is a `POLICY_VIOLATION`.
- **A frame's script.** A `srcdoc` frame inherits this policy, so a later task adds each frame script's hash through the `scriptHashes` that `sitePolicy` already takes.

## Decisions recorded in Task 7 (islands in the page)

- **How a module loads under the policy ((e) above).** The compiler writes one `<script type="module" src="/_culm/islands/<name>.<first 8 hex of its sha256>.js" integrity="sha256-…">` for each island a page draws, before the islands script, and the integrity is in the one site policy. The policy stays hash-only: no `'self'` for `_culm/`, no `'strict-dynamic'`. Before those tags, one inline `<script type="importmap">` maps each module's address to its integrity, and its own hash is in the policy too. The islands script then `import()`s the same address; the import map gives that request the module's integrity, which is what a hash-only policy allows (Chrome 158 checks the `import()` itself, even for a module the tag already loaded). Measured in Chromium under the real policy header (`packages/tools/__browser__/islands.spec.ts`): the islands mount with no console error, and `import()` of a module the page did not load as a tag is refused ("the module loads under the site policy"). The hash is SHA-256, like every other script hash of the site (the spike used SHA-384). Safari and Firefox are still the owner items above.
- **A swap never adds a script.** A page needing an island module tag the current page lacks is loaded in full. Two pages that draw the same islands swap.
- **Sizes** (as measured in Task 7; [live-data.md](live-data.md) has the current figures). `ISLANDS_SCRIPT` is 2,719 bytes (ceiling 3,500). With live (5,026) and nav (2,318) that leaves 1,937 bytes of the 12,000 for island modules on a page that has all three and no frame, and 1,223 with one frame (the frame runtime is 714); a page with islands only has 12,000 - 2,719 for them. Module bytes count toward `appScripts` (`PageStats.scriptBytes.modules`); an island's own `budget` (at most 20,000) is checked on its own. No ceiling moved.
- **Persistent islands.** A persistent island has `data-n-keep` and the id `i-<name>`, so nav moves its element across a swap and the page keeps one per name. The states script runs again over the whole document after a swap, so a node it already wired would get a second set of listeners: validation refuses a trigger (`on`), a live setting or a component use on or inside a persistent island, and a persistent island in a repeating node or twice on a page. Moving an iframe reloads it, so a framed island is never persistent: validation refuses it (`UNSUPPORTED_CAPABILITY`) and `isKept` is false for it. Not caught: two uses through a component that holds the same persistent island.
- **Cleanup.** The islands script holds one `MutationObserver`. An island that is no longer in the document has its returned function run; a new one is mounted by its timing. A kept island is moved, so it stays connected and is left alone.

## Decisions recorded in Task 8 (framed islands)

What the tests in `packages/tools/__browser__/frame-attacks.spec.ts` rely on, and what they do not show. Chromium 156, the repository's own driver, the real site policy and the real sandbox.

- **The frame's own policy is what holds, not the page's.** Task 1 (b) found that a `srcdoc` frame inherits the page's policy and that a `<meta>` inside the frame cannot widen it: the hash of the frame's script has to be in the site policy (it is, through `scriptHashes`; `frame-src` gains no origin, because (f) found that `frame-src 'none'` does not stop a `srcdoc` frame). It also found that a frame `<meta>` placed after content is not enforced. So the document of a frame starts with its own `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-…'; style-src 'unsafe-inline'; form-action 'none'">` as its first element, and the attacks run under that policy and the page's together. The page's policy allows the backend (`connect-src`, `form-action`) and, with `origins.img`, its images, so a frame without its own policy could reach it: the `direct_network` test would catch that.
- **`form-action 'none'` is added to the meta the brief names**, because `form-action` does not fall back to `default-src` (b). A form post from a frame is stopped three times over, and the test cannot tell the layers apart: the sandbox has no `allow-forms`; the frame's meta says `form-action 'none'`; and a post navigates the frame, which the page's `frame-src 'none'` refuses ("Framing … violates frame-src 'none'", measured). Removing one or two of them leaves the test passing; removing all three lets the post reach the backend, and the test fails. The same `frame-src 'none'` refuses a frame that sends itself away (`location.href = <backend>`), which the frame's own policy does not; with `frame-src` open that attempt reaches the backend. On a page with an embed, `frame-src` lists the provider's origin, so such a frame could send itself there: not measured.
- **`loading="lazy"` does not defer a `srcdoc` frame.** A frame about 3,000 pixels below the screen loaded and ran its script before any scroll, with `loading="lazy"` and under the page policy (`mounts_when_near` asserts it; a one-off probe with the frame 5,000 pixels down gave the same). So the frame document and the top level of its module run when the page loads. What waits for the screen is the island: the runtime in the frame says hello (a `height` of 0) and the page sends `init`, which calls `mount`, only when the frame is within 200 pixels of the screen. No request for rows is made before that. A module's own top level code is not held back.
- **The default export of a framed module is rewritten.** The one script a policy of hashes allows cannot import the module, so the compiler takes `export default <expression>` or `export { name as default }` as `var __m = …` and ends the script with the runtime, which calls `__m`. A module with neither form is refused by validation. The module has to stand alone (no `import`).
- **What the page never sends a frame:** a site value, a key, a password. `init` carries the island's settings, the three look colours and a size; `rows` carry what a source answered, for a source the island is granted. The test `reads_key` signs in and then asks the frame for its granted rows, and the frame reports whether anything it received held the token or the password.
- **What the sandbox and the policy do not prevent.** A framed island is untrusted code that reads the rows it is granted, so it can leak them: through the height it reports (a number the page accepts) and through how long it takes. The frame's policy and the sandbox were tested against seven ways a script can reach a server: `fetch`, an image, an `EventSource`, `<link rel="prefetch">`, `sendBeacon`, a form post and sending the frame itself to an address (`location.href`). None reached the backend, and each was shown to reach it when the defence that stops it is removed.
- **WebRTC is open: MEASURED, an owner item for the stage 5 exit record.** CSP has no directive for WebRTC and the sandbox does not remove it. Inside a frame that has its own policy, `new RTCPeerConnection({ iceServers: [{ urls: 'stun:<host>:<port>' }] })` with a data channel and `setLocalDescription(await createOffer())` sends a STUN packet to that host, which a UDP listener received. The repository's driver does not show this, because it launches Chromium with `--dns-prefetch-disable` and `--force-webrtc-ip-handling-policy=disable_non_proxied_udp` (`measure/browser.ts`), which mask WebRTC and DNS prefetch: every other result in this section was measured with them, and in a visitor's browser they are not there. A framed island can therefore send out whatever it was granted or told (the rows of its granted sources, its settings and look), that the visitor is present and the visitor's address, and data encoded in the STUN or TURN host, port or credentials. The token and the password stay out of reach: nothing carries them into a frame. This is the spec's own limit (a framed island can leak what it was granted) and it is accepted as a residual; the frame is not patched (a constructor replaced in the frame is bypassed by a child `about:blank` document). `WebSocket`, `<link rel="preconnect">` and `dns-prefetch` were probed under the masked driver and show nothing even without the frame's policy: treat them as open too. Recipe: `CULM_WEBRTC_PROBE=1 node --conditions=@culmjs/source --import tsx --test packages/tools/__browser__/frame-attacks.spec.ts` runs `webrtc_probe`, which listens on a local UDP port, launches the driver as it is (no packet) and again with the two flags dropped through `OpenOptions.dropArgs` (a packet arrives). `packages/tools/__tests__/measure/webrtcFlags.spec.ts` fails if either flag leaves `browser.ts`, so nobody can remove them and believe the frame blocks WebRTC.
- **The hash of a frame's script also authorises that exact text in the top-level page.** A `srcdoc` frame inherits the page's policy, so the hash has to be in it; the policy has no way to say "only inside a frame". Only the module text the site already ships, with its runtime, is allowed; nothing a visitor or a frame can write has that hash.
- **A frame's requests are limited.** The page answers a `get` for a granted source only if none for that source from that frame is in flight and the last answer was more than a second ago; the rest get `err`. A module that sends 300 in a burst makes one backend call (`get_is_limited`). A frame can still ask for each of its granted sources once a second.
- **A granted source is read with the visitor's key**: the frame never has the key, but it gets what the key unlocks for that one source. A grant is therefore a person's decision: the default guard of the MCP server refuses `setGrants`, a `restore` that changes the grants, and a `setLiveSources` that changes or removes a granted source.
- **What the tests do not cover.** Safari and Firefox (the sandbox, policy inheritance and `srcdoc` handling were run in Chromium only); a frame that is moved or reloaded by the page; a page with `embeds` (they add `frame-src` origins); a module that floods the broker with messages other than `get` (they cost the page a look at the message and nothing else).

## Stage 7a Phase 0: tools checks and measurements

Reproduce: `node --conditions=@culmjs/source --import tsx scripts/tools-spike.ts`.

### Owner rulings, 2026-11-29

- The catalogue and guide additions are accepted as measured.
- The list-reply cap moves from 10,500 to 11,500 characters. A site with both live data and tools measures 11,971; the cap's test covers only a plain site.
- Island acts are built. `chart` keeps the readable `highlight` listener and its budget rises from 600 to 700, with the listener added after the bars are drawn.
- The act event is a cancelable `culm-act` that the island acknowledges with `preventDefault()` (the contract is in the stage 7a design).
- Still open: whether `open` and `close` are tool origins. The code treats them as origins (a button with no `command` of its own, opening or closing a layer), on a recommendation the owner has not answered.

### Q1: `chart` with a listener for one act

Bytes are the module as written, which is what the compiler ships and counts: it does not build or minify an island module. "Minified" (esbuild, ES2017) is for information only. Every listener is registered before the first `await`, listens for `culm-act` on the island's element, acknowledges synchronously with `preventDefault()` and calls `detail.reply` with an object. The design fixes no event shape, so these two choices are the spike's.

**The answer to Q1 depends on what the listener does and how tightly it is written.** `chart`'s leading comment line alone is 126 B of the 600 B budget.

The variants: **ack and reply only**; **highlight** (checks the act's name, colours one bar from `input.row`, replies); **compact highlight, name check** (the same behaviour, written tighter, no destructuring); **compact highlight, no name check** (answers any act name as `highlight`).

| `chart` module                  | Bytes | Budget 600 free | Minified |
| ------------------------------- | ----: | --------------: | -------: |
| today                           |   392 |             208 |      209 |
| + ack and reply only            |   494 |             106 |      288 |
| + highlight                     |   651 |             -51 |      400 |
| + compact highlight, name check |   617 |             -17 |      380 |
| + compact highlight, no check   |   579 |              21 |      357 |

`appScripts` (12,000) used / free, from `compilePage` on a copy of the sample with the shop package added and approved. `home` also frames the package's `stock` island: its module is 68 bytes in the fixture package and 275 as `cuj6.spec.ts` replaces it (`STOCK`). The design's 561 free is the `cuj6` setup.

| `chart` module                  | `home`, fixture 68 B | `home`, `cuj6` 275 B | `items` and `account` |
| ------------------------------- | -------------------- | -------------------- | --------------------- |
| today                           | 11,232 / 768         | 11,439 / 561         | 10,455 / 1,545        |
| + ack and reply only            | 11,334 / 666         | 11,541 / 459         | 10,557 / 1,443        |
| + highlight                     | 11,491 / 509         | 11,698 / 302         | 10,714 / 1,286        |
| + compact highlight, name check | 11,457 / 543         | 11,664 / 336         | 10,680 / 1,320        |
| + compact highlight, no check   | 11,419 / 581         | 11,626 / 374         | 10,642 / 1,358        |

### Q2: a scripted click on the compiler's open and close buttons

HeadlessChrome 156.0.8078.4, the repository's driver. The page is compiler output with every `<script>` removed, clicked with `button.click()` and no user gesture.

| Layer            | Command on the button                                 | Open | Close |
| ---------------- | ----------------------------------------------------- | ---- | ----- |
| `popover-auto`   | `show-popover` / `hide-popover` (and `popovertarget`) | ran  | ran   |
| `popover-manual` | `show-popover` / `hide-popover` (and `popovertarget`) | ran  | ran   |
| `dialog`         | `show-modal` / `close` only                           | ran  | ran   |

Not checked: Safari and Firefox.

### Authoring text (characters; tokens are characters divided by 4, rounded up)

The drafts are held in `scripts/tools-spike.ts`: one guide row, three operation lines, `description` on the `field` kind, and one `JSON_GUIDE` addition for `tool`. They are drafts, not the final wording.

| Text                                         | Today chars / tokens | With drafts   | Added tokens |
| -------------------------------------------- | -------------------- | ------------- | -----------: |
| Full: `catalogue guide`, plain site          | 4,960 / 1,240        | 5,360 / 1,340 |          100 |
| Full: `catalogue guide`, live-data site      | 5,740 / 1,435        | 6,140 / 1,535 |          100 |
| Full: `catalogue kinds`                      | 1,356 / 339          | 1,369 / 343   |            4 |
| Full: `catalogue operations`, plain site     | 2,064 / 516          | 2,186 / 547   |           31 |
| Full: `catalogue operations`, live-data site | 2,248 / 562          | 2,370 / 593   |           31 |
| Full: guide + kinds + operations, plain      | 8,380 / 2,095        | 8,915 / 2,229 |          134 |
| Full: guide + kinds + operations, live-data  | 9,344 / 2,336        | 9,879 / 2,470 |          134 |
| Default: `JSON_GUIDE` as served              | 2,708 / 677          | 2,975 / 744   |           67 |

The default profile serves `JSON_GUIDE` as a string field of the compact `describe` reply, so its figure is the JSON-escaped length, quotes included (the constant itself is 2,610 characters).

The cap on the five list replies (guide, kinds, operations, recipes, blocks; starter registry, plain site; limit 10,500 characters): **10,472 today** (28 free; the design says 2), **10,485** for a site with no tools once `field` has `description`, **11,007** for a site with tools. For a live-data site, which the cap's test does not cover: 11,436, 11,449 and 11,971.

Not counted: the `tool` property the default profile's `update` schema would gain in the tool list (about 50 characters), and the per-operation detail replies.

## Stage 7a: figures with the shipped text and module

Measured on the built code (characters; tokens are characters divided by 4, rounded up). The Phase 0 sections above are the drafts the rulings were made from.

### `chart` and its listener

`chart`'s module is **651 bytes** against its budget of **700** (ruled; it was 600), the listener added after the bars are drawn. `appScripts` (12,000) on the sample application: `home` 11,491 (509 free; it also frames the shop package's 68-byte fixture `stock`), `items` and `account` 10,714 (1,286 free).

### Authoring text

| Text                                    | Before stage 7a | Shipped, site without tools | Shipped, site with tools | Added tokens with tools |
| --------------------------------------- | --------------- | --------------------------- | ------------------------ | ----------------------: |
| Full: guide + kinds + operations, plain | 8,380 / 2,095   | 8,393 / 2,099               | 8,915 / 2,229            |                     134 |
| Full: guide + kinds + operations, live  | 9,344 / 2,336   | 9,357 / 2,340               | 9,879 / 2,470            |                     134 |
| Full: five list replies, plain          | 10,472          | 10,485                      | 11,007                   |                         |
| Full: five list replies, live           | 11,436          | 11,449                      | 11,971                   |                         |
| Default: `JSON_GUIDE` as served         | 2,708 / 677     | 2,975 / 744                 | 2,975 / 744              |                      67 |

- The shipped text is the length the drafts predicted, and the owner accepted the additions as measured.
- The ruled cap on the five list replies is **11,500**. A plain site with tools is under it (11,007). **A site with live data and tools is 471 over (11,971)**; the cap's test covers only a plain site.
- **`JSON_GUIDE`'s tool sentences are served on every site**, with or without tools; the design said only on a site that uses them. The full profile's guide row and operation lines do appear only on a site with `agents` or a `tool`.
- Not in the table: the `tool` property in the default profile's `write` schema and description, about 84 characters (21 tokens) on every site, and the per-operation detail replies.

## Agent text by feature and profile

Characters, then tokens (characters divided by 4, rounded up, taken once on each total). One session: the `instructions`, every tool description and schema, one `describe` reply and, on the full profile, one `catalogue guide` reply. The test site is empty, with no tools and no live data; `add_package` is offered in the default and full profiles (the sections profile does not list it). Each profile is measured on a server without the GPU capability and on one with it (`"features": { "gpu": true }`). Pinned by `feature_split` in `packages/tools/__tests__/mcp/served.spec.ts`, which lists the exact text counted for each feature. A feature's cost is what leaves the served text when its list is removed. Tools and motion are the same on both servers.

| Profile  | All served, no GPU | All served, GPU | Tools     | Motion    | GPU text, no GPU | GPU text, GPU |
| -------- | ------------------ | --------------- | --------- | --------- | ---------------- | ------------- |
| default  | 9,882 / 2,471      | 10,798 / 2,700  | 424 / 106 | 822 / 206 | 43 / 11          | 935 / 234     |
| full     | 21,583 / 5,396     | 22,734 / 5,684  | 177 / 45  | 113 / 29  | 43 / 11          | 1,191 / 298   |
| sections | 10,012 / 2,503     | 10,012 / 2,503  | 18 / 5    | 31 / 8    | 43 / 11          | 43 / 11       |

The threshold is 200 tokens per session in the default profile. A figure above it means the text is replaced by one line naming a lookup call, which is not designed.

| Against 200 tokens, default profile | Tokens | Result       |
| ----------------------------------- | -----: | ------------ |
| Tools                               |    106 | under, by 94 |
| Motion                              |    206 | over, by 6   |

- **Motion's result depends on one clause.** The `write` description's `, or {trigger:"enter-view",gpu:"mist"} after addCustomEffect {effect:{name,source,settings}}` (92 characters) sits in the sentence "Give motion as …". It is GPU text (ruled), is counted as GPU only and is left out without the capability. Counted as motion text as well, motion would be **892 characters, 223 tokens, over the threshold** on a GPU server.
- The full profile's GPU guide row names `setMotion` and `motion` and is counted as GPU only, for the same reason.
- The 43 characters left without GPU are the `gpuHostScript` and `gpuShaderData` ceilings in every profile's `describe` reply. The default `describe` reply of a GPU server also has `features` (24 characters), counted in "All served" and not in "GPU text".
- The 18 characters of tools text in the full and sections `describe` replies are the `toolScript` ceiling (`"toolScript":3456,`).
- The full profile's tools figure is for a site with no tools, and includes the 81-character pointer to `setTool` in its `instructions`. A site with tools also gets the tools guide row and operation lines (see "Authoring text" above).
- Not measured: the other `catalogue` replies, examples, refusals and the live-data variants.

## Pins moved by the tool-script ceiling

`BUDGETS.toolScript` is served in the full and sections `describe` replies. Characters, then tokens.

| Pin (`served.spec`, `feature_split`)    | Old            | New            |
| --------------------------------------- | -------------- | -------------- |
| `describe` reply, full and sections     | 593            | 611            |
| Tools cost, full (with and without GPU) | 159            | 177            |
| Tools cost, sections (same)             | 0              | 18             |
| All served, full                        | 21,157 / 5,290 | 21,175 / 5,294 |
| All served, full, GPU                   | 22,308 / 5,577 | 22,326 / 5,582 |
| All served, sections                    | 9,835 / 2,459  | 9,853 / 2,464  |

## The tool-script slot on the sample

Measured 2026-11-30 by `packages/tools/__browser__/tool-slot.spec.ts` (it prints the table bytes as a diagnostic): the sample with tools on and the fixture tool script (`__tests__/fixtures/tool-script-pkg`, 229 bytes). Bytes are the table's JSON as written in the page.

| Page    | Tools in its table                                                   | Table bytes |
| ------- | -------------------------------------------------------------------- | ----------- |
| home    | none (no table, no script tag, `data-n="1"`)                         | 0           |
| items   | `highlight`, `filterItems`, `toggleMenu`, `openDetails`, `sortItems` | 702         |
| account | `saveAccount`                                                        | 181         |
| about   | `sendContact`                                                        | 319         |

The largest table is items' 702 bytes, which `culm build` reports as `largestTable`. The spike's hand-written items table was 720 bytes.

Pins Phase 5 moved:

| Pin                                                                 | Old                  | New                                                              |
| ------------------------------------------------------------------- | -------------------- | ---------------------------------------------------------------- |
| `describe` reply, tools cost and all-served figures (`served.spec`) | see the table above  | see the table above                                              |
| Declared `tool` keys in the sample (`__browser__/tools.spec`)       | 5                    | 6 (`saveAccount`)                                                |
| Tools of the sample's account page (`folder/sample.spec`)           | none                 | `saveAccount`                                                    |
| Golden digest of the site (`motion-references.spec`)                | whole `CompiledSite` | leaves out `toolPages` (`[]` here); every golden value unchanged |
| Live row ceiling on items, tools shipped (`tool-slot.spec`)         | `data-l-max="650"`   | `data-l-max="649"`                                               |

The plug-in API version moved from 1 to 2, which changed no pinned length. `app-tools-off.snapshot.json` did not change; `app-tools-shipped.snapshot.json` is new.

## WebMCP first task

**Status: ruled 2026-11-30** (rulings below the table). Measured 2026-11-29 (the script prints the UTC date) by `node --conditions=@culmjs/source --import tsx scripts/webmcp-spike.ts`, rerun whenever the test browser is updated. The browser is the one `openBrowser()` picks with no executable: Playwright's headless shell, **HeadlessChrome/156.0.8078.4**. Unless a row says otherwise it ran with `--enable-features=WebMCPTesting` (chosen because its name matches the documented `chrome://flags/#enable-webmcp-testing`; that this is the flag's launch form is not confirmed, since no public page names a switch; the four tried are listed in the first row). The page is a built copy of the sample application with tools on and a framed probe island on `about`, served from `127.0.0.1` with the site's own policy as a header; the spike adds the table, the marks and the tool script, because the compiler writes none of them yet. Port numbers and invocation ids change on every run.

The table below is the script's output, pasted as printed.

<!-- prettier-ignore -->
| Question | Observed |
| --- | --- |
| Q2, Q1: can the API be turned on in a Chromium the driver runs, and can a test list and call tools? | flags (page http://127.0.0.1:50207/about/): no flag: {"document":"undefined","navigator":"undefined"}; --enable-features=WebMCPTesting: {"document":"object","navigator":"undefined"}; --enable-features=WebMCP: {"document":"object","navigator":"undefined"}; --enable-blink-features=WebMCP: {"document":"object","navigator":"undefined"}; --enable-experimental-web-platform-features: {"document":"object","navigator":"undefined"}<br>page route: getTools() after load listed ["filterItems","highlight","openDetails","sortItems","toggleMenu"]; executeTool(tool, {}) on toggleMenu gave {"before":"off","returned":"{\"state\":\"on\"}","after":"on"}<br>DevTools route (--remote-debugging-port beside the pipe): WebMCP.enable {}, then toolsAdded listed ["filterItems","highlight","openDetails","sortItems","toggleMenu"]; WebMCP.invokeTool {frameId,toolName,input} gave {"invocationId":"80E214395B8D49F0FB2093FF23A16590"}, toolResponded {"invocationId":"80E214395B8D49F0FB2093FF23A16590","status":"Completed","output":{"state":"off"}} |
| Are the API names as the sources say (document.modelContext, registerTool, the signal option, the hints)? | {"navigator":"undefined","document":"object","members":["ontoolchange","ontoolactivated","ontoolcancel","executeTool","getTools","registerTool"],"signal":{"listedBeforeAbort":true,"listedAfterAbort":false},"hintsAsRegistered":{"filterItems":"readOnlyHint","highlight":"untrustedContentHint","openDetails":"none","sortItems":"none","toggleMenu":"none"}} |
| Q3: does registerTool run under the hash-only policy? | header sent with the script (its hash first): default-src 'none'; script-src 'sha256-5Y6wK6r36ZF8AwwHwir2RPE82IXtcvOmfldu6HiS+…<br>hash in the policy tag and header: getTools ["filterItems","highlight","openDetails","sortItems","toggleMenu"]; policy errors []<br>control, hash left out of both: getTools []; policy errors ["Loading the script 'http://127.0.0.1:50207/_culm/agent-spike.js' violates the following Content Security Policy directive: \"script-src 'sha256-5odjw9Wnih1I9CT8G","Loading the script 'http://127.0.0.1:50207/_culm/agent-spike.js' violates the following Content Security Policy directive: \"script-src 'sha256-5odjw9Wnih1I9CT8G"] |
| Q5: can a sandboxed srcdoc frame reach the API or the page’s tools? | frame iframe sandbox="allow-scripts" srcdoc=true: modelContext in the frame's document: true; registerTool there: NotAllowedError: Access to the feature "tools" is disallowed by permissions policy.; getTools there: "NotAllowedError: Access to the feature \"tools\" is disallowed by permissions policy."; the page's getTools: ["sendContact"] (expected ["sendContact"]) |
| Q6, B: bytes of a spike script minified the way tools will minify it, and of the largest table on the sample | spike tool script: 2797 B minified (OVER 2500); 4371 B after 53a's transform alone; the file served to the page is this minified text (tag present on items: true)<br>the spike's own rendering of the table (the compiler writes none yet): items 720 B, about 319 B, home 0 B, account 0 B; largest items 720 B |
| Does the browser check input against the schema before calling execute? | page executeTool: {"calls":["{\"q\":\"a\"} -> \"{}\"","{\"q\":5} -> \"{}\"","{} -> \"{}\"","{\"q\":\"a\",\"x\":1} -> \"{}\""],"executeSaw":[{"q":"a"},{"q":5},{},{"q":"a","x":1}]}<br>DevTools invokeTool: {"q":5} -> {"invocationId":"FA928FE090C23A2F7154453944057BE6"}, {} -> {"invocationId":"53DBFACD5CF2E8A5159A5194473A59DD"}; toolInvoked inputs ["{\"q\":5}","{}"]; execute saw [{"q":5},{}] |
| After the controller is aborted, does registering the same names again succeed at once? | {"sameNameWithoutAbort":"refused InvalidStateError: Duplicate tool name","tenRoundsAbortThenRegister":["ok/ok","ok/ok","ok/ok","ok/ok","ok/ok","ok/ok","ok/ok","ok/ok","ok/ok","ok/ok"],"listedAfter":["reA","reB"]} |
| What does the caller see when the page navigates during a call? | DevTools invokeTool {"invocationId":"002877FFD12B2111A8809DAC58448AAB"}, then in 3 s: WebMCP.toolResponded {"invocationId":"002877FFD12B2111A8809DAC58448AAB","status":"Completed","output":[]}<br>page executeTool: the in-page caller Inspected target navigated or closed |
| Does an agent that reads the tool list right after load see the tools a deferred script registers? | desktop, getTools at the load event: ["filterItems","highlight","openDetails","sortItems","toggleMenu"] (table ["highlight","filterItems","toggleMenu","openDetails","sortItems"])<br>after resize to 390 px: ["filterItems","highlight","openDetails","toggleMenu"]<br>calls through the spike script, still at 390 px: {"toggleMenu {}":"{\"state\":\"on\"}","openDetails {}":"{}","sortItems {}":"not listed","filterItems {\"q\":\"a\"}":"{\"state\":\"ready\"}","filterItems {\"q\":5}":"{\"ok\":false,\"reason\":\"invalid\"}","highlight {\"row\":0}":"{\"found\":false}"}<br>sendContact (confirm visitor, 390 px): {"hints":{"consequentialHint":true,"debugging":false,"readOnlyHint":false,"untrustedContentHint":false},"result":"{\"pending\":\"visitor\"}","focused":"<button class=\"c6\" type=\"submit\">Send</b"} |
| Q7: is a trial token needed, and does it work as a <meta>? | with no launch flag: {"document":"undefined","navigator":"undefined"}, so in this build the API is off unless something turns it on<br>not answered: whether a token turns it on, and whether it works as a <meta>: no trial token is available to the spike, and registering one is outside it |
| With document.modelContext deleted, does a page with the spike script behave identically? | compared with the same page without the tool script, the API deleted in both (a run with the API present is not compared)<br>home: API gone true; DOM same; backend calls same ["GET /items","GET /items"]; console same (0)<br>items: API gone true; DOM same; backend calls same ["GET /items","GET /items"]; console same (0)<br>account: API gone true; DOM same; backend calls same ["GET /items"]; console same (0)<br>about: API gone true; DOM same; backend calls same []; console same (0) |

Corrections to how the table words three results (the table is left as pasted):

- Input against the schema: the probe shows only that a wrong type and a missing required field reach `execute`. The extra field `x` shows nothing, because the probe's schema allowed it.
- Navigation during a call: "Inspected target navigated or closed" is the test driver's error for its own evaluation, not something a caller in the page saw.
- DevTools route: it connected through a separate TCP port (`--remote-debugging-port`), not through the driver's pipe.

Note on Q1: the protocol route and the page route both work, so no ruling is needed.

Owner rulings, 2026-11-30:

- WebMCP goes on to Phases 5 and 6, each phase with its own review and plan first.
- Each tool script's limit is 3,000 bytes (was 2,500). The spike script's 2,797 bytes are within it.
- Beta.4, owner answer 1: each tool script's limit is 3,200 bytes (was 3,000), so that the script can list a tool as soon as a `details`, popover, dialog or state reveals it.
- Q8: a firing node inside a repeat, or hidden on every layout, is refused at validation.
- Q7 (trial token): not answered.

## Pins moved by removing the starter

Characters unless a row says otherwise. The registry behind the first two rows changed from the starter's to the tests' fixtures (`chrome-pkg` and three blocks of `site-basic`); the rest moved with agent text that no longer names the starter's ids. "Agent text by feature and profile" above already shows the new figures; the Stage 7a sections keep theirs as measured on the starter.

| Pin                                                  | Old                           | New                           |
| ---------------------------------------------------- | ----------------------------- | ----------------------------- |
| `catalogue blocks` reply (`stable.spec`)             | 1,368                         | 602                           |
| Five list replies (`stable.spec`, cap 11,500)        | 10,485                        | 9,679                         |
| `describe` reply (four pinned cases)                 | 3,236 / 2,969 / 2,654 / 3,236 | 3,233 / 2,966 / 2,651 / 3,233 |
| Full `catalogue guide` reply (four pinned cases)     | 4,960 / 4,960 / 4,960 / 4,596 | 4,920 / 4,920 / 4,920 / 4,556 |
| Full profile `instructions`                          | 7,633                         | 7,463                         |
| Sections profile `instructions`                      | 6,643                         | 6,473                         |
| `write` description (`served_budget`)                | 1,043                         | 1,018                         |
| `write` description, default (four pinned cases)     | 1,043 / 1,037 / 946 / 935     | 1,018 / 1,012 / 921 / 910     |
| `codexListing`                                       | 7,292                         | 7,267                         |
| All served, default (characters / tokens)            | 9,818 / 2,455                 | 9,790 / 2,448                 |
| All served, full (characters / tokens)               | 22,424 / 5,606                | 22,214 / 5,554                |
| All served, sections (characters / tokens)           | 9,992 / 2,498                 | 9,822 / 2,456                 |
| Full profile hash (`served.spec`)                    | `3e0a3df8…593a`               | `a4bfaa54…2225`               |
| Sections profile hash (`served.spec`)                | `7efcd42e…5cfc`               | `411e022a…8832`               |
| Home page digest (`build/policy.spec`)               | `c6d76dd9…1eadd`              | `e7ebe7ce…2c1d`               |
| Built pages (`build/policy`, `cuj4`, browser policy) | 4                             | 3                             |
| Pages `init` writes (`cli/template`, browser)        | 4                             | 1                             |
| Menu rows (`cli/template`)                           | 8                             | 4                             |
| `init` dependencies and `--from` tarballs            | 3                             | 2                             |
| Cells measured (`recipes.spec`)                      | 4 * 12                        | 3 * 12                        |

The feature costs did not move.

## `@culmjs/webmcp`

Measured 2026-12-01 (the script prints the UTC date), after the last change to the tool script below, on the plug-in's own path: the compiler writes the table, the marks and the script tag. Browser **HeadlessChrome/156.0.8078.4** (the one `openBrowser()` picks with no executable), esbuild **0.28.2**, Node 26.13.1. The spike is `node --conditions=@culmjs/source --import tsx scripts/webmcp-spike.ts`.

| What                                                        | Measured                                                                                                                   | By                                                                                            |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Tool script, `byteLength(AGENT_SOURCE)` (ceiling 3,000)     | 2,817 B, within                                                                                                            | the spike, row Q6                                                                             |
| Key shrinking applied                                       | no: the script is 2,817 B without it and equals the shipped text, and `renderAgentSource()` shrinks only above the ceiling | a one-off run of `renderAgentSource()`'s two esbuild transforms, compared with `AGENT_SOURCE` |
| Shipped text generated by that esbuild                      | up to date                                                                                                                 | the test `agentSource.ts is up to date` in `scripts/__tests__/gen-scripts.spec.ts`            |
| Tool tables on the sample                                   | items 702 B (largest, also what the build reports), `about` 319 B, account 181 B, home 0 B                                 | the spike, row Q6                                                                             |
| Every file of the sample's build (`netlify`), tools shipped | 11 files, 61,203 B; 59,313 B without `culm-manifest.json`                                                                  | the spike's closing line                                                                      |
| The same, tools off (no plug-in listed)                     | 10 files, 56,087 B; 54,330 B without `culm-manifest.json`                                                                  | the spike's closing line                                                                      |

The 2,797 B recorded on 2026-11-29 was a spike script built on another path. It is not the same program, so the difference from 2,817 B is not a saving or a cost.

What the spike's rows say now, where they differ from 2026-11-29 (port numbers and invocation ids aside):

- Q3: the header and policy tag are the build's own, and the control's policy errors name `_culm/agent.js`. The outcome is the same: the five tools with the hash, none without it.
- Q6: the sizes above. The tables are now the compiler's (2026-11-29: items 720 B, `about` 319 B, account 0 B; the sample's `saveAccount` tool is newer than that run).
- Q6 and the last row still ask about a "spike script". There is none now: both observe the shipped `_culm/agent.js`.
- The last row no longer compares `home`: it has no tools, so no script, and the page without the script is the page itself.
- Every other row reports the same observations as on 2026-11-29. The three corrections under that table still apply.
- Q7 (trial token) is still not answered.

**Owner item:** Safari and Firefox were not run.

Counts after the package's boundary, packing and docs: `npm test` 2,880 pass / 2 skipped; `npm run test:browser` 343 pass / 4 skipped.

History, 2026-12-01. The first measurement on this path gave a script of 2,819 B and, with tools shipped, 11 files, 61,205 B (59,315 B without `culm-manifest.json`).

2026-12-01, the tool script changed: it lists and calls a tool only when the element a visitor would press passes `checkVisibility()` (no options), and uses the same test to choose among controls of one name, so a tool inside a closed `details` is no longer listed or callable (a case in `packages/webmcp/__browser__/webmcp.spec.ts`). An element with `visibility: hidden` or `opacity: 0` is still listed. Measured again with the spike: the script is 2,807 B (ceiling 3,000); every file of the sample's build with tools shipped is 11 files, 61,193 B, 59,303 B without `culm-manifest.json`; tools off is unchanged (56,087 B and 54,330 B), and so are the tool tables.

Counts after that change: `npm test` 2,880 pass / 2 skipped; `npm run test:browser` 344 pass / 4 skipped.

2026-12-01, the tool script changed again: a call on a live node returns `timeout` at once when a later request on that node replaces its own. Measured again with the spike: the script is 2,817 B and the build with tools shipped is 11 files, 61,203 B (59,313 B without `culm-manifest.json`), the figures in the table; tools off and the tool tables are unchanged.

Counts after that change: `npm test` 2,881 pass / 2 skipped; `npm run test:browser` 345 pass / 4 skipped.

2026-12-09, Chrome 158 (a full Chrome, `/Applications/Google Chrome.app`): `--enable-features=WebMCPTesting` alone leaves `document.modelContext` undefined. The tests now launch with `--enable-features=WebMCPTesting,WebMCP`, which turns the API on in both 158 and HeadlessChrome 156. The table above, measured on 156, is unchanged.

2026-12-09, the tool script changed: a form that waits is checked with `checkValidity()` before it waits, and an input is held to its parameter's `enum`, `minimum` and `maximum`. `byteLength(AGENT_SOURCE)` is 2,928 B (ceiling 3,000); the earlier rows above are history.

Beta.4, the tool script changed: it registers again, through one throttled check, on a window `resize`, on a `toggle` anywhere in the document and on an attribute written anywhere in it, so a tool is listed as soon as a `details`, popover, dialog or state reveals it, and unlisted as soon as it is closed. The ceiling is 3,200 B (owner answer 1); `byteLength(AGENT_SOURCE)` is 3,063 B.

Beta.4, the tool script changed: a call on a trigger-loaded `read` tool with `returns: "text"` also returns the node's visible text, at most 4,000 UTF-16 code units, and the tool carries the untrusted-content hint. `byteLength(AGENT_SOURCE)` is 3,128 B (ceiling 3,200).

Beta.5, owner decision (2026-12-10): the tool script's ceiling (`TOOL_SCRIPT_MAX`, `toolScript`) is 3,456 B, up from 3,200, so that the script can leave out a tool behind an open modal or an inert subtree.

Beta.5, the tool script changed: a tool inside an `inert` subtree is not listed, and while a modal `dialog` is open only the tools inside it are. With several modals open, only a tool inside every one of them is listed, so two modals side by side (neither inside the other) list none until one closes. Listing the top one's tools would need the order the modals opened in, about 50 more bytes than the ceiling leaves (measured 3,482 to 3,505 B on 2026-12-11), so the script fails closed. `byteLength(AGENT_SOURCE)` is 3,206 B (ceiling 3,456).

Beta.5, the tool script changed: a click tool on a list button returns when the button's `aria-busy` leaves (`timeout` after 2 s), a call on a busy button is `busy`, and a tool whose button is `aria-disabled="true"` is not listed. `byteLength(AGENT_SOURCE)` is 3,435 B (ceiling 3,456).

Beta.5, the tool script changed: a `returns: "text"` read ends on a whole character (a high surrogate left at the 4,000-unit cut is dropped), and the script was shortened to pay for it. `byteLength(AGENT_SOURCE)` is 3,429 B (ceiling 3,456), measured 2026-12-10.

Beta.6, the tool script changed: `aria-busy="false"` is not busy (only `"true"` is), and the script also watches the tree's children, so removing an open modal `dialog` frees the tools behind it. `byteLength(AGENT_SOURCE)` is 3,450 B (ceiling 3,456).

0.0.1-beta.9, the tool script was hardened: `<form>` calls go through `Element.prototype` / `HTMLFormElement.prototype` (preventing DOM clobbering), `.s-trap` honeypot inputs are skipped, and click timeouts are cleared on settle. `byteLength(AGENT_SOURCE)` is 3,443 B (ceiling 3,456).

## `@culmjs/surface`

Measured 2026-12-02 at `b5e3b73`, on a shared, loaded machine (not confirmed to be the reference machine): the one-minute load average was 7.5 to 10.0 during the time runs. Browser **HeadlessChrome/156.0.8078.4** (the one `openBrowser()` picks with no executable), Node 26.13.1. Commands: `wc -c packages/surface/src/mount.js`; `node --conditions=@culmjs/source --import tsx --test scripts/__tests__/build-client.spec.ts`; `CULM_REFERENCE=1 node --conditions=@culmjs/source --import tsx --test packages/surface/__browser__/time.spec.ts`, run alone.

| What                                                                                           | Ceiling                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Measured                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | By                                                                                                                                                                               |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Mount, `mount.js` raw minified, states included                                                | 11,819 B (0.0.1-beta.9: raised from 10,000 B to 10,665 B, owner ruling 2026-12-13, then to 11,704 B after audit hardening, then to 11,819 B for the hidden-tab-list stop fix, owner ruling 2026-12-14)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | 11,819 B, at the ceiling (11,702 B before the hidden-tab-list stop fix; 11,704 B at Round 1 audit hardening; 10,665 B before the audit hardening — prototype-safe form calls, `patch.fonts` `@font-face` and `src` URL validation before outer adoption with prior-sheet rollback, `file:` `goTo` guard, visible/enabled tab stops, Shift modifier, Escape stopPropagation and invoking-toggle focus, `focusout` containment and hover tracking; 9,825 B before the states script grew by 670 B and the mount took `tabindex`, the tab list selector and `getComputedStyle`)                                                                                                                                                                                                                                     | `wc -c` and the test `mount.js is up to date, self-contained, parses no markup and is at most 11,704 bytes` in `scripts/__tests__/gen-scripts.spec.ts`                           |
| One batch, `plan` to applied patch, no transport: p95 of 100 (half text changes, half inserts) | 10 ms                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Six runs, p95 at 100 elements: 5.61, 4.88, 4.72, 5.14, 5.93, 5.49 ms. p95 at 160 elements: 8.16, 6.69, 8.47, 7.16, 9.40, 7.65 ms. **Three of six runs were over the earlier 8 ms at 160 elements** (8.16, 8.47, 9.40). Medians at 160: 6.46, 6.03, 6.74, 6.35, 7.19, 6.55 ms. Phase 4 measured 7.0 to 7.1 ms p95 at 160 on the reference machine. Load average 7.5 to 8.5 for the first four runs and 10.0 for the last two. Not run on a quiet machine; that rerun is an owner item.                                                                                                                                                                                                                                                                                                                            | `packages/surface/__browser__/time.spec.ts`, asserted only with `CULM_REFERENCE=1` (without it the test prints "8 ms not asserted"). The three runs over 8 ms failed that assert |
| Element ceiling                                                                                | [surfaces.md](surfaces.md#profile-and-limits)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | The test's "element ceiling held" line printed 160 in the three runs under 8 ms and 100 in the three runs over it. Under this load the 160 bound was not held in half the runs. History: ruling 11 set 300; the spike measured 10.75 ms p95 at 300, so the ceiling went to 200; phase 4 measured 8.6 to 9.0 ms p95 at 200, so it went to 160.                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | the same test                                                                                                                                                                    |
| Client bundle, `client.js`, Brotli                                                             | 133,813 B (0.0.1-beta.10: re-pinned to the measure 133,813 B, from 133,668, when the states script let a posting form post; the bundle's raw size did not change, esbuild renamed identifiers by the new letter counts; 0.0.1-beta.9: re-pinned to the measure 133,759 B after the audit fixes — core validation, style/registry hardening, host scripts, `islandsHost` compaction; before that 132,707 B after runtime audit hardening; before that 132,623 B, the measure 132,583 plus 40, after the fixes of that release, the skip link, the labels and the cookie prompt's four label keys; 2026-12-13: 131,545 B, raised from 131,115 to the measure 131,505 plus 40, once a plug-in could declare check exceptions; raised from 130,363 to the measure 131,075 plus 40, once a plug-in could ship looks; raised from 130,117 to the measure 130,323 plus 40, once a plug-in could ship colours and shadows; raised from 130,090 to the measure 130,077 plus 40, once a button with no link became a `<button>` (and a button with a base gap writes its icon without a margin); raised from 129,726 for a shadow list of up to four layers, measure 130,090; 2026-12-12: lowered to 129,231 after the site-check split, then raised by the 0.0.1-beta.6 fixes to 129,322, 129,449, 129,587, 129,682 and 129,726, each the measure plus at most 40; 140,770 on 2026-12-11, 140,060 → 140,770 over 0.0.1-beta.5: 140,570 on 2026-12-10, 140,680 after the review fixes, 140,770 after the second review's fixes; 140,060 at 0.0.1-beta.4, earlier that day; 139,370 on 2026-12-09, by the owner; was 136,500 in 0.0.1-beta.3, before that 135,000) | 427,127 B raw, 133,712 B Brotli, within the ceiling, at 0.0.1-beta.9 (426,989 B raw, 133,759 B Brotli at the Round 1 pin; 423,172 B raw, 132,623 B Brotli earlier in the audit fixes; 423,141 B raw, 132,583 B Brotli before them; 419,647 B raw, 131,505 B Brotli on 2026-12-13; 413,668 B raw, 129,632 B Brotli at 0.0.1-beta.6; 412,269 B raw, 129,191 B Brotli on 2026-12-12 after the site-check split; 454,742 B raw, 140,759 B Brotli on 2026-12-11 before 0.0.1-beta.5; 454,740 B raw, 140,663 B Brotli after the first review's fixes; 454,634 B raw, 140,557 B Brotli on 2026-12-10; 453,161 B raw, 140,051 B Brotli at 0.0.1-beta.4; 440,400 B raw, 136,274 B Brotli at 0.0.1-beta.3; 426,601 B raw, 132,088 B Brotli at 0.0.1-beta.2). The phase 0 spike measured 119,995 B without `createSurface`. | the test `client.js is self-contained, deterministic and at most 133,759 bytes Brotli` in `scripts/__tests__/build-client.spec.ts`                                               |

**Owner item:** Safari and Firefox were not run. See [surfaces.md](surfaces.md#not-tested) for the rest of what was not tested. The batch ceiling was also not held in half the runs on a loaded machine; a rerun on a quiet machine is open.

Counts at the same revision: `npm test` 3,030 pass / 2 skipped; `npm run test:browser` 403 pass / 4 skipped.

## Stage 9: generative UI

The stream, `describeSurface` and the MCP Apps view are described in [generative-ui.md](generative-ui.md). Most figures here come from the Stage 9 spike, run at `2e20bed` (the local Part A record, `docs/spikes/stage-9.md`, which is not published), on a shared, loaded machine that is not confirmed to be the reference machine (`CULM_REFERENCE` not set). Node 26.13.1, HeadlessChrome/156.0.8078.4, macOS arm64, 16 CPUs.

| What                                                                                                       | Ceiling                                                                                                                                                                                                                                                                              | Measured                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | By                                                                                                                                                 |
| ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lines in one stream, refused lines counted, blank lines not                                                | 500, the stream's op limit                                                                                                                                                                                                                                                           | The 501st line stops the stream                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | `packages/surface/__browser__/cuj10.spec.ts`: `CUJ 10: limit-500.jsonl plus one more line: the 501st line stops the stream`                        |
| One line                                                                                                   | 1,000,000 characters, core's `MAX_REQUEST_CHARS`; not a new limit (owner ruling 8)                                                                                                                                                                                                   | A line one past the cap is refused once and the next line applies                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `cuj10.spec.ts`: `CUJ 10: whitespace-only lines change nothing; a line one past the cap is refused once and the next applies`                      |
| Replay compute of a 500-op stream: Node `apply` for each line plus the mount patching all 500 in one frame | 5,000 ms on the reference machine; a compute budget, not a limit on a model's writing time (owner ruling 1)                                                                                                                                                                          | 2,683 ms (Node 2,632, page 51) alone and 2,780 ms (Node 2,735, page 45) in a full browser run (Task 13, load not recorded); 2,612 ms (Node 2,568, page 44) in the Task 17 browser run, one-minute load 6.8 before and 9.1 after. The spike, per op: Node median 2,474 ms, worst 2,566, at load 5 to 6; Chrome 49 ms median, 66 worst. Task 3's runs at load 7 to 10: 2,603 to 2,683 ms. Not run on the reference machine, so the ceiling has not been asserted                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | `cuj10.spec.ts`: `CUJ 10: replay compute of the 500-op stream (Node apply plus mount patch)`, asserted only with `CULM_REFERENCE=1`                |
| Patch bytes for the 500-op stream                                                                          | none                                                                                                                                                                                                                                                                                 | 302,496 B in 500 patches, one per op (spike). Grouping would have given 140,608 B in 125 patches (4 ops each) or 90,636 B in 32 (16 each); the owner ruled per op                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | the spike, `scripts/stream-spike.ts`                                                                                                               |
| `describeSurface` text                                                                                     | 6,000 characters                                                                                                                                                                                                                                                                     | 4,706 for the test registry and the test profile `P` (4,211 in 0.0.1-beta.3); 5,212 for `P` with every built-in kind, `{ ...P, kinds: Object.keys(KINDS) }` (4,814 in 0.0.1-beta.3); 4,248 for the comparison harness's Culm text, every-kind kinds and blocks under `P`'s ceilings (3,057 when the frozen comparison ran, before the choice lists); the outline text (`{ spelling: 'outline' }`): 5,651 for `P`, 5,811 for `P` with every built-in kind (5,251 and 5,854 in 0.0.1-beta.3)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | `cuj10.spec.ts`: `CUJ 10: describeSurface for the test registry fits in 6,000 characters`                                                          |
| MCP Apps frame document, `FRAME_SOURCE`                                                                    | 13,100 B (owner ruling 12; raised from 11,000 B by the owner on 2026-12-10, from 11,200 B to 11,942 B on 2026-12-13, to 12,985 B in 0.0.1-beta.9 for the hardened `mountSurface` and `statesHost` bundle, and to 13,100 B for the hidden-tab-list stop fix, owner ruling 2026-12-14) | 13,100 B, at the ceiling (12,983 B before the hidden-tab-list stop fix; 12,985 B at Round 1 audit hardening; 11,942 B before the audit hardening; 11,102 B before the states script grew by 670 B and the mount gained `tabindex`, the tab list selector and `getComputedStyle` in 0.0.1-beta.9; 11,040 B before 0.0.1-beta.6 moved the body margin into a constructable stylesheet). `mount.js` alone is 11,819 B                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | `scripts/__tests__/gen-scripts.spec.ts`: `frameSource.ts is up to date, one self-contained document, parses no markup and is at most 12,985 bytes` |
| Client bundle, `client.js`, Brotli                                                                         | 133,813 B                                                                                                                                                                                                                                                                            | 133,712 B (427,127 B raw) at 0.0.1-beta.9, after the audit fixes (133,759 B, 426,989 B raw, at the Round 1 pin; 132,623 B, 423,172 B raw, earlier in the audit fixes; 132,583 B, 423,141 B raw, before them); 131,505 B (419,647 B raw) on 2026-12-13, with the check exceptions a plug-in declares; 131,075 B (417,902 B raw) on 2026-12-13, with the looks a plug-in ships; 130,323 B (415,619 B raw) on 2026-12-13, with plug-in colours and shadows; 130,077 B (414,155 B raw) on 2026-12-13, with the button with no link as a `<button>`; 130,090 B (414,118 B raw) with the shadow list; 129,632 B (413,668 B raw) at 0.0.1-beta.6; 129,191 B (412,269 B raw) on 2026-12-12, after the site-check split; 140,759 B (454,742 B raw) on 2026-12-11, before 0.0.1-beta.5; 140,663 B (454,740 B raw) earlier that day; 140,557 B (454,634 B raw) on 2026-12-10; 140,051 B (453,161 B raw) in 0.0.1-beta.4; 136,274 B (440,400 B raw) in 0.0.1-beta.3; 132,088 B (426,601 B raw) in 0.0.1-beta.2; 128,581 B (Tasks 9 to 14); 128,818 B with the client entry's outline `TypeError` (128,643 B just before it); 129,137 B (415,828 B raw) after Stage 10c, `createSurface({ pieces })`. `describeSurface` and the MCP Apps module are not in it | `scripts/__tests__/build-client.spec.ts`                                                                                                           |

### Tokens

Counted with `o200k_base` (`js-tiktoken` 1.0.21), over the six recorded streams, in the spike's harness. "Core" is the nine operations as written, every line with `tree`; "short" is a short spelling that drops `tree`, `props.runs` and the long op names.

| Stream   |  Core | Short | Saving |
| -------- | ----: | ----: | -----: |
| form     |   375 |   298 |  20.5% |
| list     |   348 |   271 |  22.1% |
| cards    |   392 |   287 |  26.8% |
| settings |   364 |   273 |  25.0% |
| summary  |   321 |   223 |  30.5% |
| wizard   |   315 |   231 |  26.7% |
| total    | 2,115 | 1,583 |  25.2% |

The short spelling was not built (owner ruling 10). Only `tree` became optional: the spike names `tree`, `props.runs` and the op names as the source of the saving, and the ruling takes the constant `tree` field as most of it. The token count of the streams with only `tree` removed was not recorded. The model's own tokenizer was not checked. The short spelling is to be revisited when the comparison's pilot measures the model's own token counts.

A different short spelling was built later: the outline spelling of [generative-ui.md](generative-ui.md#the-outline-spelling). It keeps every ceiling above; a section of an outline, sent as one op, is held to the same 1,000,000 characters as a line.

### The A2UI mapping

Of the 18 components of A2UI v1.0's basic catalog, 12 map onto a Culm surface (10 by their props alone; `Image` and `Video` only if the host turns their URLs into asset ids). Only 3 of 18 map with no loss beyond style. No adapter was built (owner ruling 4). The scan of A2UI's published examples is in [the Stage 9 exit record](../stage-9-exit.md#the-a2ui-finding).

**Owner item:** Safari and Firefox were not run. The 5,000 ms ceiling, like the batch ceiling above, still waits for a run on a quiet reference machine.

## Stage 10a: Markdown twins

Counted with `o200k_base` (`js-tiktoken` 1.0.21), Darwin 27.2.0 arm64, Node 26.13.1, from the spike, `docs/spikes/stage-10a.md`, which is git-ignored. The text-only table was counted on `cfa98ef`. The twin table was counted in Task 4, on `stage-10a-markdown-twins` (`5f4c66d`, `c03356d`), with a real build and `llms` on; its HTML column equals the first table's because a build with `llms` off is byte-equal to `cfa98ef`'s. The behaviour is in [reading.md](reading.md).

The sample application's live pages hold almost no server-rendered text, so these figures describe what a reader that does not run JavaScript gets, not what a person sees. Inline CSS and JS are most of each HTML file.

### Text only, before the writer (Task 1)

The text of the page, with scripts, styles and tags removed, against the built HTML. The rule from the roadmap: if the text is more than half the HTML's tokens in total, the Markdown writer is not built. It is 0.009, so the writer was built.

| site       | page    | html tokens | text tokens | text/html |
| ---------- | ------- | ----------: | ----------: | --------: |
| app        | about   |        2642 |          18 |     0.007 |
| app        | account |        3737 |          17 |     0.005 |
| app        | index   |        4493 |          21 |     0.005 |
| app        | items   |        4174 |          28 |     0.007 |
| site-basic | about   |        2131 |          29 |     0.014 |
| site-basic | index   |        2271 |          40 |     0.018 |
| site-basic | menu    |        2339 |          51 |     0.022 |
| total      |         |       21787 |         204 |     0.009 |

### The twins, from the real build (Task 4)

The build with `features.llms` on; `md` is the twin file.

| site       | page    |  html |  md | md/html |
| ---------- | ------- | ----: | --: | ------: |
| app        | about   |  2642 |  44 |   0.017 |
| app        | account |  3737 |  42 |   0.011 |
| app        | index   |  4493 |  57 |   0.013 |
| app        | items   |  4174 |  61 |   0.015 |
| site-basic | about   |  2131 |  50 |   0.023 |
| site-basic | index   |  2271 |  62 |   0.027 |
| site-basic | menu    |  2339 |  88 |   0.038 |
| total      |         | 21787 | 404 |   0.019 |

### Other figures

| Figure                                   | Value                                                                                                                                                                                   |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Client bundle, `client.js`, Brotli       | Stage 10a adds 0 B to the client bundle: 128,818 B on this branch alone, 129,137 B once Stage 10c is merged (`scripts/__tests__/build-client.spec.ts`; the writer is not in the client) |
| Questions: a model on `.md` against HTML | not run, see [the exit record](../stage-10a-exit.md)                                                                                                                                    |

## 0.0.1-beta.3: host ceilings

A host may raise two ceilings when it makes its registry: `createRegistry({ limits: { depth, appScripts } })`. `depth` is a whole number from 12 to 32 and `appScripts` a whole number from 12,073 to 48,000; anything else, or another key, makes `createRegistry` throw. The defaults are the lowest values, so a ceiling can only be raised, and a registry made without `limits` builds the same pages as 0.0.1-beta.2. `registry.limits` holds the values in use, frozen. A folder site sets them in `culm.json` as `limits.depth` and `limits.appScripts`, with the same ranges; the folder loader passes them to `createRegistry`. `limits.css` stays the site's ceiling for CSS. `CompileOptions.limits` cannot move `depth` or `appScripts`, and `culm mcp` changes only `css`.

What reads the registry's limits:

- The validator (`validate/tree.ts`): a tree nested deeper than `depth` is refused at the first node past it, and every check runs on the levels above it.
- The site and surface rules (`validate/surface.ts`): `action` on a site, and every rule of a runtime surface, see every node down to `depth`.
- `checkBudgets` (`compile/budgets.ts`), from `compilePage` and so `compileSite`: the `depth` and `appScripts` rows. Every row now carries `measured` and `limit`.
- The message of a page cut while its components are filled in (`cutProblems`).
- The operation `add` (`ops/nodes.ts`): before it is validated, the node it carries may nest 32 object levels plus two (a node and its `children` list) for each level the depth ceiling is above 12, so a subtree as deep as the host allows can be added in one operation. Under the default registry the bound stays 32, as in 0.0.1-beta.2. The other operations keep 32.
- A surface profile's `depth` (`packages/surface/src/create.ts`): a whole number from 1 to `registry.limits.depth - 4`. That is 8 under the default registry, as in 0.0.1-beta.3, and 28 at the registry maximum of 32. A profile above it is refused with `INVALID_DOCUMENT`, path `profile`, and the message names the range.

`BUDGETS.depth` and `BUDGETS.appScripts` keep the defaults. The `culm mcp` `describe` reply still reports them.

## 0.0.1-beta.3: shared scripts

A looping motion (`repeat: "loop"`) is run by the timeline host, which grew by 121 bytes: `TIMELINE_SCRIPT` from 7,214 to 7,335 bytes and `PLAYBACK_TIMELINE_SCRIPT` from 4,681 to 4,802. A page that loads the timeline ships the larger inline script, so its script hash in the policy changes with it. Every build's identity changes, because it hashes the digest of the shipped scripts. Nothing else on a page that uses no new feature changes.

The largest page counted in `sharedScripts` (base with open and email, states, the full timeline, the GPU loader and the GPU host, with their joiners) went from 19,986 to 20,107 bytes. Against the old ceiling of 20,000 it would have been refused, so `sharedScripts` is raised from 20,000 to 20,112, and that page keeps 5 bytes of room. `timelineScript` stays 8,192; no other ceiling moved.

## 0.0.1-beta.4: shared scripts

A split text keeps its kerning, so the timeline host grew by 320 bytes: `TIMELINE_SCRIPT` from 7,335 (0.0.1-beta.3 as released) to 7,655 bytes and `PLAYBACK_TIMELINE_SCRIPT` from 4,802 to 5,121. A text whose split is refused plays no motion and stays static, as in 0.0.1-beta.3.

The largest page counted in `sharedScripts` (base with open and email, states, the full timeline, the GPU loader and the GPU host, with their joiners) went from 20,107 to 20,427 bytes. Against the ceiling of 20,112 it would have been refused, so `sharedScripts` is raised from 20,112 to 20,427, and that page is at the ceiling, with no room. `timelineScript` stays 8,192; no other ceiling moved.

## 0.0.1-beta.9: shared scripts

The states script grew by 670 bytes, 1,678 to 2,348, then to 3,011 after Round 1 audit hardening, compacted to 2,991 in Round 2, grew to 3,104 when a selected tab in a hidden tab list kept the tab stop (owner ruling 2026-12-14), and to 3,122 in 0.0.1-beta.10 when a submit trigger that changes a state began to let a form with an address post. A toggle control and a tab now follow every write to their holder, whoever makes it (a click on another control, a reply of a live node, a step), so two controls on one disclosure agree. A tab list takes the arrow keys, Home and End (a key held with Alt, Ctrl, Meta or Shift is left to the browser, so Alt+ArrowLeft still goes back), skips hidden or disabled tabs, and keeps only one tab stop (the selected tab, or the first visible enabled tab when none is selected or the selected one is hidden; a list hidden as a whole keeps its selected tab as the stop, so it is reachable once shown); `Escape` stops propagation and focuses the invoking toggle, `focusout` checks containment, hover state stays active while pointer or focus remains inside the trigger, `<form>` calls use prototype methods, and `file:` `goTo` runs only on `file:` pages. The owner ruled on 2026-12-13 that a ceiling a fix hits is raised to the measured size, with no slack, and that Phase 4 restores slack. Three ceilings moved: `sharedScripts` from 20,427 to 21,097, then to 21,760, then to 21,853 (the mixed GPU shared total is 21,853 bytes interactive and 19,319 playback), `mount.js` from 10,000 to 10,665, then to 11,704, then to 11,819 (measured 11,819), and `FRAME_SOURCE` from 11,200 to 11,942, then to 12,985, then to 13,100 (measured 13,100). Both of those carry the hardened states script, and the mount gained `tabindex`, the tab list selector, `getComputedStyle`, `patch.fonts` `@font-face` and `src` URL validation before outer adoption (restoring the previous valid `fontSheet` on invalid subsequent patches), and tablist stop repair. After audit hardening and compaction, `LIVE_SCRIPT` is 5,057 of 6,000, `ISLANDS_SCRIPT` 2,853 of 3,500 and `TOOLS_SCRIPT` 3,717 of 4,500, so they keep their ceilings. The tool script (`agent.js`) is 3,443 of 3,456 (was 3,450; now uses prototype form calls, skips `.s-trap` honeypots and clears its click timeout).

The default `appScripts` is raised from 12,000 to 12,073, the measured worst page when the ruling was set (the sample application's items page with a `more` list button: live 5,125, islands 2,822, tools 3,717 and a 409-byte island module; after audit hardening and compaction of `liveHost` and `islandsHost`, live 5,057, islands 2,853, tools 3,717 and 409 total 12,036, 37 B under 12,073). The live script now routes a `show` reply through the states script's one write, and a framed island on an `auto` site gets the dark tokens as well (ruling 12). A host may now set `limits.appScripts` from 12,073 to 48,000; 12,073 is also the lowest value `createRegistry` and `culm.json` accept. The owner's ceiling ruling of 2026-12-13 (Ruling 21) covers it.

## 0.0.1-beta.9: the page-view beacon and the navigation script

`_culm/beacon.js` is new: 746 bytes (714 before audit hardening: skipping `file://` and loopback hosts `0.0.0.0`, `127.x` and `::1`/`[::1]`, sending with `credentials: 'omit'`, and omitting `#hash` fragments from SPA referrers), a file of its own with an integrity hash, on every page of a site whose `culm.json` names Plausible or Umami (`analytics`). It is a reported row of its own, `scriptBytes.beacon`, with its own ceiling `beaconScript`, set to the measured 746 with no slack (owner ruling 2026-12-13, Ruling 27). It counts in neither `appScripts` (12,073, unchanged) nor `sharedScripts` (21,760): a page without analytics has no such file, no such row and the same HTML as before. The settings reach the script as `data-` attributes on its own `<script>` tag, so no inline script text is written; the one test seam is the window property `__culmBeaconLocal`, which makes it send on `localhost`.

The navigation script grew from 2,381 to 2,423 bytes (to dispatch `culm:nav` on `document` after a swap and to call `pushState` after the title is replaced) and then to 2,497 bytes after audit hardening (validating swap targets before mutating, reloading with `location.replace` on failure after `pushState`/`popstate`, catching `v.finished`, targeting Culm's `<style>` explicitly, and reloading when tracker `data-*` attributes change). `navScript` stays 2,500, so no ceiling moved; it counts in `appScripts` as before, which a page with live (5,057), navigation (2,497) and islands (2,853) totals 10,407 against 12,073, leaving 1,666 bytes for modules and frames (952 with one 714-byte frame).

`_culm/vendors.js` is new: 2,230 bytes (1,116 before its consent prompt, Ruling 29; 2,053 before audit hardening: skipping `file://` and loopback hosts, validating click values, re-measuring padding on `document.fonts.ready`, clearing stale padding when no prompt is present, and syncing consent across tabs via `storage`), a file of its own with an integrity hash, on every page of a site whose `culm.json` names a vendor in `analytics.vendors` with `widenPolicy` (Google Analytics 4, Tag Manager, Meta Pixel, Fathom, Cloudflare Web Analytics). It is a reported row of its own, `scriptBytes.vendors`, with its own ceiling `vendorsScript`, set to the measured 2,230 with no slack (Ruling 28). It counts in neither `appScripts` (12,073, unchanged) nor `sharedScripts` (21,760): a site without a vendor has no such file, no such row and the same HTML as before. The settings are `data-` attributes on its own tag (`data-ga4`, `data-gtm`, `data-meta-pixel`, `data-fathom`, `data-cloudflare`), so it is never a `hostScripts` entry and swap stays on; it starts nothing on `file://` or loopback hosts unless a test sets `__culmBeaconLocal`, the seam the beacon has. The describe reply lists every ceiling, so the new row adds 21 characters to it in every profile. The vendor table and the loader are site-only and stay out of the surface client (which ends the release pinned at 133,759 B Brotli, measuring 133,712 B Brotli / 427,127 B raw). Policy and reporting: [policy.md](policy.md#when-you-add-a-vendor-script).

The consent prompt (Ruling 29, [policy.md](policy.md#consent)) is the reason `_culm/vendors.js` grew from 1,116 to 2,053 bytes and then 2,230 bytes: it shows the prompt, keeps the visitor's choice, syncs it across open tabs, starts the vendors once after Accept, and reopens on a link to `#culm-consent`. The ceiling `vendorsScript` is the new measure, with no slack. The prompt's rule (427 bytes, at `z-index: 30000`, up from 424 at `z-index: 60`) is written only on a page that has the prompt and is left out of the `css` comparison (`styleExempt`, and `checkBudgets` reports the counted CSS `styleBytes - styleExempt` in `measured` and its message), like the skip link's 200 bytes, and a page without a vendor is byte for byte what it was. The surface client moved by the four new `Language.labels` keys and the sentence that names the known ones (core's validation is in the client), from 132,501 to 132,773 bytes of Brotli at that step (132,583 with pin 132,623 at the release check, then re-pinned at 133,759 B Brotli after the Round 1 audit fixes and measuring 133,712 B Brotli / 427,127 B raw after Round 2). The prompt's English words, markup and rule stay out of the client.
