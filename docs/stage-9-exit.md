# Stage 9 exit record

Stage 9 (generative UI) is on the branch `stage-9-generative-ui`, from `main` at `9913fcd`. Part A (the spike, Tasks 1 to 7) ended with the owner's rulings of 2026-12-03 ("ok go with the recommendations now"). Part B built Tasks 9, 10, 13, 14, 16 and 17. After the first comparison, the outline spelling of `surface.stream()` was added (the `stage-9-token-cut` work, merged into this branch). On 2026-12-04 the owner had the branch merged into `main`, locally. Nothing is pushed or tagged.

The Part A record, `docs/spikes/stage-9.md`, is git-ignored ("kept on the machine, not published"), so it is not in git history. Its figures that the docs need are copied into [limits.md](app/limits.md#stage-9-generative-ui).

**The comparison was run twice** (2026-12-04), with the owner's authorisation: v1 (Culm's JSON spelling) and v2 (the outline spelling). The Advantage is not shown in either. See [The comparison](#the-comparison).

## Gate

Run on 2026-12-03 on `stage-9-generative-ui` at `c75f987` plus the changes of this task (the `check:terms` names and the docs).

| Command                                                                       | Result                                                                    |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `npm test`                                                                    | 3,064 tests, 3,062 pass, 0 fail, 2 skipped (network)                      |
| `npm run typecheck`, `lint`, `check:layers`, `check:terms`, `format-check`    | exit 0 each                                                               |
| `npm run test:browser`                                                        | exit 0, 429 tests, 425 pass, 0 fail, 4 skipped (gated on the environment) |
| `packages/tools/__browser__/tools-off-snapshot.spec.ts`, unchanged, run alone | 1 test, 1 pass                                                            |

## CUJ 10 and what establishes it

Each line of the roadmap's "Exit: CUJ 10", with the test that establishes it. Test names are the titles in the files named, checked with `grep -n "test("`, and they passed in the gate above. Browser tests ran in HeadlessChrome/156.0.8078.4 only.

| CUJ 10 line                                                                            | Establishing tests, or why not built                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| -------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The mount applies a patch before the last line is written                              | `packages/surface/__browser__/cuj10.spec.ts`: `CUJ 10: each recorded stream, one line at a time, reaches the page before the last line, and no refused node is ever shown`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| A refused op never reaches the screen                                                  | The same test (after every frame, no node from a refused `add` is in the shadow root); `CUJ 10: a line past the element or depth ceiling is refused on that line, and the page keeps the rest`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| A stream past the op limit stops                                                       | `cuj10.spec.ts`: `CUJ 10: limit-500.jsonl plus one more line: the 501st line stops the stream`; `packages/surface/__tests__/stream.spec.ts`: `refused lines count toward the limit, blank and whitespace-only lines do not, and the stream stops at 500`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| The same recorded stream gives the same patches on every run (per op, owner ruling 2)  | `cuj10.spec.ts`: `CUJ 10: two replays of each recorded stream with the same id give the same steps, patches included`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `describeSurface` text is within its ceiling, and its characters are reported          | `cuj10.spec.ts`: `CUJ 10: describeSurface for the test registry fits in 6,000 characters` (prints 4,211)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| A stream at the op limit is within the ceiling the owner set (5,000 ms replay compute) | `cuj10.spec.ts`: `CUJ 10: replay compute of the 500-op stream (Node apply plus mount patch)`. Reported, not asserted: the ceiling is asserted only with `CULM_REFERENCE=1`, and no run was on the reference machine. Measured 2,683 and 2,780 ms (Task 13); 2,612 ms (Node 2,568, page 44) in the gate's browser run, one-minute load 6.8 before and 9.1 after                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Tokens per grammar, stream time and patch bytes are reported                           | Tokens: the Part A spike (`o200k_base`, 2,115 core against 1,583 short over six streams). Stream time: the row above and the spike. Patch bytes: 302,496 B for 500 per-op patches, the spike's figure (`scripts/stream-spike.ts`), not printed by a CUJ 10 test. All in [limits.md](app/limits.md#stage-9-generative-ui)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| A refusal carries its code, node and path                                              | `cuj10.spec.ts`: `CUJ 10: refused.jsonl gives REFUSED_EXPECTED, each refusal with its code, node and path`. Where core gives no `path`, the stream adds none (line 5 has node `fpw` and no path)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| A form submission reaches `onAction` as typed input                                    | `cuj10.spec.ts`: `CUJ 10: the form arrives whole in refused.jsonl, and a submit reaches onAction with typed values`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Security row 9: a generating agent reaching new data or changing the look              | `cuj10.spec.ts`: `CUJ 10: every op outside the nine is refused, and an island, live data or an embed is a policy violation`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Security row 9: a stream that never ends                                               | `cuj10.spec.ts`: the limit-500 test and the element or depth test above                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| The sample's build with tools off still equals Stage 7a's snapshot                     | `packages/tools/__browser__/tools-off-snapshot.spec.ts`: `the sample application built with tools off matches the checked-in snapshot`, unchanged, run alone on 2026-12-03: 1 test, 1 pass; and in the gate's browser run                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| The comparison has been run and reported, or is recorded as not run with its cause     | Recorded as not run: `docs/comparison/stage-9.md`. See [The comparison](#the-comparison)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Where checks are built: each proved check finds its defect and clears on repair        | Not built (owner ruling 3): no run-time checks in the product. The comparison harness runs the layout checks through the browser                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Where each adapter is built: it passes its exit test; probe and frame bytes reported   | MCP Apps: `packages/surface/__browser__/mcpApps.spec.ts`, all eight tests: `the action tool is app-only and the resource lets the product origin load`; `AppBridge completes the handshake, receives appInfo and draws a tool result`; `a press and a link leave as the one action tool, never as their own name or ui/open-link; the tool result draws`; `a patch holding an onclick attribute or a script element is not applied`; `the view answers ping and teardown, and teardown empties it`; `a host request the view does not know gets a JSON-RPC error, not an empty result`; `with allow-forms on the proxy and view frames, a submit leaves as the one action tool with typed values`; `the known limit: under the l.475 flags alone (no allow-forms), a submit does not reach the host`. Frame bytes: 10,984 B of 11,000 B (`scripts/__tests__/gen-scripts.spec.ts`: `frameSource.ts is up to date, one self-contained document, parses no markup and is at most 11,000 bytes`). Probe bytes: no probe is built. A2UI: not built |

## Tasks not built

- **Task 8, the short spelling:** not built (owner ruling 10). Replaced by `tree` being optional on a streamed line (default `{ "page": "home" }`), in Task 9. To be revisited when the pilot measures the model's own tokens.
- **Task 11, checks at run time:** not built (ruling 3). Replaced by the comparison harness running the layout checks through the browser; a later path is an opt-in probe plus a server-side `checkSurface`.
- **Task 12, a pending style:** not built (ruling 9). Nothing replaces it: an empty `column` and a `text` with no runs already match `:empty` in the shadow root.
- **Task 15, the A2UI adapter:** not built (ruling 4). Replaced by the finding below.

## The A2UI finding

**4 of 43 examples render under the mapping as written.** Beside it: 12 of 18 basic-catalog components mapped, 3 of 18 strictly (no loss beyond style).

The scan, re-run for this record on 2026-12-03:

- Source: `a2ui-project/a2ui` at commit `9c3b32bc9359327f03236395bc2586127b8088eb`. At that commit the examples are at `catalogs/basic/v1/examples/` in the repository root; the path `specification/v1_0/catalogs/basic/v1/examples/` does not exist there (the GitHub contents API answered 404). The 43 `.json` files were listed with the git trees API and fetched raw. The fetched files were read as data only.
- Per example, every string `component` value was collected. The 12 mapped names: Text, Image, Icon, Video, Row, Column, List, Card, Tabs, Divider, Button, TextField.

| Count                                                                                  | This run | The research |
| -------------------------------------------------------------------------------------- | -------: | -----------: |
| Examples                                                                               |       43 |           43 |
| (a) Use only the 12 mapped names                                                       |       35 |           35 |
| (b) Hold a `{"@path": …}` binding, or a string `path` outside a `componentId` template |       38 |           38 |
| (c) In (a), with no binding and no `call` or `functionCall` key                        |        4 |            4 |

The counts agree. The brief's (c) looks for `call` and `functionCall`, which appear in no example: A2UI v1.0 writes a function call as `@call` (in 23 examples) and checks as `@checks` (in 2). Counted with `@call` and `@checks` instead, (c) is still 4: `markdown-text.json`, `scaffold-interactive-button.json`, `scaffold-row-layout.json`, `scaffold-simple-text.json`.

The scan is static: nothing was drawn, so 4 is an upper bound. Read against the mapping's losses, `markdown-text.json` and `scaffold-simple-text.json` are Markdown text, which a Culm `text` shows as plain words; `scaffold-interactive-button.json` labels its button with a child `Text`, which becomes Culm's `label` string; `scaffold-row-layout.json` uses the `caption` variant, which has no level of its own (a style).

What else the record holds about A2UI:

- **No remove-component message.** A2UI's messages are `createSurface`, `updateComponents` (an upsert by id), `updateDataModel`, `deleteSurface` and two function messages (Part A, from `agent_to_renderer.json`). Part A marked "how a component leaves" as not confirmed; the later research, as the plan records it, reads it as the agent sending the parent again without the child.
- **No single reference renderer.** Part A found Lit, Angular and React web renderers in the repository, sharing `@a2ui/web_core`, with `@a2ui/lit` and `@a2ui/web_core` at 0.17.0 on npm, and a README that names none as the reference. The later research, as the plan records it, reads all three as first party at 0.17.0. The comparison's A2UI arm uses `@a2ui/react` 0.17.0 (ruling 14).
- **No fixed prompt text.** A2UI's `A2uiGenerator` writes the model's text; its default format is Express (the plan's research; the comparison harness uses it from `@a2ui/agent` 0.3.0, Task 16).
- The full mapping table is in the Part A record (local). Six components have no mapping: AudioPlayer, Modal, CheckBox, ChoicePicker, Slider and DateTimeInput.

## MCP Apps: positioning row and shipping

On 2026-12-04 the owner ruled that `./mcp-apps` ships and accepted its documented limits: a missed patch leaves the view stale with no signal (products send full state), and a form submit reaches the product only if the host grants `allow-forms` to both the view frame and the sandbox proxy frame. The roadmap (outside git) gained the row below. The adapter is tested against the SDK's `AppBridge`, not a named host, and the site may say only that.

| Row              | When                                                                               | The site may add                                                                                                                                                                                                      |
| ---------------- | ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Render, MCP Apps | The MCP Apps adapter is built and its exit test against ext-apps' AppBridge passes | That a product can serve a Culm surface as an MCP Apps view (SEP-1865, 2026-01-26), naming what the view does not do: partial input, theme, live streaming, no recovery from a missed patch: products send full state |

### Host check, 2026-12-04

A person ran `scripts/mcp-apps-host-check.ts` (a tool with a button and a form; every press and submit comes back through `culm_surface_event`) in real hosts, by hand, with computer use. Nothing was changed in the repository, and the test connectors, tunnel and configs were removed afterwards.

| Host (engine)                                     | View drawn                 | Press                            | Submit                                              |
| ------------------------------------------------- | -------------------------- | -------------------------------- | --------------------------------------------------- |
| VS Code 1.148 Copilot Chat, agent mode (Electron) | yes, inline                | ok                               | ok with an empty field; a typed name was not tested |
| ChatGPT in Chrome                                 | yes, inline                | ok                               | ok ("Sent: Ada")                                    |
| ChatGPT in Safari                                 | yes, in a side panel       | ok, one click is one request     | ok                                                  |
| claude.ai in Chrome                               | yes                        | ok                               | not retested                                        |
| claude.ai in Safari                               | yes                        | ok                               | ok                                                  |
| Claude desktop app, chat tab                      | yes (reported by the user) | ok (8 presses in the Claude log) | no submit in the log; unconfirmed                   |
| Claude desktop app, Code tab                      | no: raw surface JSON       | n/a                              | n/a                                                 |

No host raised an error. The Code tab of the Claude desktop app does not render MCP Apps views (a host limit). The first claude.ai run (Chrome, a first connector entry) called the tool and drew no view and no message; it did not reproduce in later runs with the default origin or `https://*.claudemcpcontent.com`, and the first attempt was not logged, so its cause is unknown. `_meta.ui.csp.resourceDomains` is not the cause: the test surface loads no images or fonts. In `--http` mode the server is stateless, so "Pressed 1 time" on every press is expected. Not checked: Firefox, a typed-name submit in VS Code, a form submit in the Claude desktop chat.

A button outside a form is drawn without a border in every host (the base style gives only a form's own submit button a border and padding), so a product styles it with `setStyle`.

`mcpAppsResource({ origin })` accepts only an https host (letters, digits, hyphens, dots), an optional port, and at most one leading `*.` before two or more labels, such as `https://*.example.com`. `https://*`, `https://*.com` and values with `;`, `,` or spaces throw a `TypeError`, because the host writes the origin into the view's policy.

## Changes outside the code

- **The roadmap's wording (ruling 7).** In `docs/Culm agentic roadmap, revision 5.md` (outside git), line 604, "The mount applies patches in order and groups their DOM writes into one animation frame." became "The mount applies each patch synchronously. A product groups them by draining its queue in one requestAnimationFrame callback."
- **The drain pattern** is in the [README](../packages/surface/README.md#streaming) and follows `fresh()` and `drain()` in `cuj10.spec.ts`: one `requestAnimationFrame` callback splices the queue and calls `view.patch` on each. Both patch every queued item; the test asserts each is `true`, and the README, on a `false`, keeps draining and asks once for a snapshot.
- **`check:terms`** now also reports `MCP Apps` and `A2UI` in the three `src` roots. The three MCP Apps files (`mcpApps.ts`, `frameHost.ts`, `frameSource.ts`) are exempt from `MCP Apps` only. `A2UI` is exempt nowhere.

## Later paths

- An opt-in probe in the product, plus a server-side `checkSurface` (ruling 3).
- MCP Apps: the view polling an app-only tool for the next patches, to follow a stream while the model writes (ruling 13).
- The short spelling, measured against the model's own token counts from the pilot (ruling 10).

## The comparison

**Run, twice.** Model `openai/gpt-6.1-terra`, reasoning `low`, `max_tokens` 8000, 15 runs per brief per arm, six briefs, no run failed to complete. The harnesses are git-ignored (`packages-private/render-compare` for v1, `render-compare-v2` for v2); the protocols and results are in git.

|                                                            | Protocol                                                    | Result                          | Verdict                                                                                                                                                                                                                                                                                                                                                     |
| ---------------------------------------------------------- | ----------------------------------------------------------- | ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| v1: Culm JSON spelling, A2UI, json-render                  | `docs/comparison/stage-9-protocol.md` (frozen `c0fb633`)    | `docs/comparison/stage-9.md`    | Advantage does not hold. Culm wrote 1.89× A2UI's code tokens (398 against 210) and had 17 defective runs of 90, 15 of them one brief (a button `command` the surface refuses, which the format text did not say).                                                                                                                                           |
| v2: Culm outline spelling, A2UI, json-render, fresh briefs | `docs/comparison/stage-9-protocol-v2.md` (frozen `020ac0a`) | `docs/comparison/stage-9-v2.md` | Advantage not shown: the token half holds (Culm 0.31× A2UI's code tokens, 74 against 241, bound 0.312 against 1.2); the defect half is not measurable under the pilot's stop rule (0 defects in every arm in the pilot). In the main runs Culm had 0 defective runs of 90, json-render 0, A2UI 14, all on the one brief a responsive grid would have fixed. |

Input, output and cost per run for v2: Culm 1,526 in, 81 out, $0.00049; A2UI 6,765 in, 250 out, $0.00169; json-render 6,277 in, 636 out, $0.00352. The whole comparison cost about $1.40 on the gateway account of another project.

Limits: the v2 design is not independent of v1 (the outline text was tuned on v1's briefs and four development briefs; the v2 briefs are fresh and nothing was tuned on them). One model and one prompt per arm. The v2 briefs ask for no links (json-render's link fails the tap-target check by its own styling).

**Positioning row that applies: "Render, capability"** ("That a product can stream a Culm surface. No comparison with other formats."), because the "Render" row needs the Advantage, and it is not shown. The owner may word a row from the v2 token and cost figures; that is not drafted here.

The outline spelling is an optional input of `surface.stream()` and `describeSurface`; see [generative-ui.md](app/generative-ui.md). The code is in `packages/surface/src/outline.ts`.

## Deferred minors

From the SDD ledger, one line each. "Closed" names the later work that settled it.

Task 1:

- `ORDER_RULES` rule 1 should also say "no trigger or link, not inside repeated rows or show conditions". Closed in Task 10 (`describe.ts`).
- `ORDER_RULES` typed `string[]`; make it `readonly string[]`. Closed in Task 10.
- The refused-stream spec should also assert that line 6's node is `fpw`. Closed by `cuj10.spec.ts` (`21c86d4`), which asserts `['fpw', 'id']`.

Task 2:

- Empty `props: {}` or `style: {}` on a node is lost in the short spelling's round trip (spike only).
- A dead try/catch in the spike's spec; `tokens.ts` hides a `shortOf` throw; the Task 2 report wrongly says `refused.jsonl` is counted.

Task 3:

- The per-op fallback is "1 of 1" by construction, and its cost is untimed; the harness drops a whole chunk on a draw refusal; no test that a stream reaches 160 elements.

Task 4:

- The CLI question filter is unrequested scope; `ProbeRaw` is imported by a relative path in `probe.spec.ts` and the spike; `probe.ts` throws a bare `TypeError` when `.s-site` is missing, and its comment should say `.s-site` is required.
- The `REDUNDANT` explanation is fixed text, not built from the run.

Task 5:

- The spike's verdict is only pass or fail; a "not answered" branch is not coded. The spike bridge could draw a patch twice. The Part A record cites a redirect, a partial function list, and counts Video as mapped by judgement.
- The Part A record should cite apps.mdx l.1120-1142 for partial input; the spike bridge keeps its ResizeObserver after teardown.

Task 6:

- Time to complete mixes generation and repair; first against final render for refused counts; Brotli level and bundle build unspecified; json-render's React package unnamed; the protocol's lines 19 and 32 differ on what the rulings cover; "freezing commit" beside the rule.
- "Hashed with the protocol" is ambiguous; "as in Task 10's widest profile" pointed at a future task.

Task 9:

- No depth-ceiling test. Closed by the CUJ 10 depth case (`86b4d1d`).
- No test that a line of exactly 1,000,000 characters is not refused by the stream.
- `LineResult` should note that `plan` problems keep `op: 0` (use `line`). Now said in [generative-ui.md](app/generative-ui.md#refusals).
- A wasted slice while dropping the rest of a long line (`stream.ts`).
- A non-string `write` after close, after the limit or while dropping is untested (the code order covers it).

Task 10:

- The refusal over 6,000 characters is never executed by a test; no test that the word `tree` is absent from the text; output follows registry order, not profile order; kinds missing from the catalogue are dropped silently; catalogue rows are cast with no shape check.
- `describeSurface` does not run the profile checks (it returns text for a profile `createSurface` refuses; now said in [generative-ui.md](app/generative-ui.md#describesurface)); no spec case asserts every-kind examples are accepted; a text-setting block is preferred over the first accepted.

Task 13:

- Assert at least one refused node for `form`, `list` and `refused` (a guard against a vacuous pass); the whitespace check leaves out `refused.jsonl`; this spec has no test that refused lines count toward 500 (`stream.spec.ts` has).

Task 14:

- `mcpAppsResource`'s `origin` is not validated (an https origin only; developer configuration, not model input); the ResizeObserver is not disconnected on teardown; a failed `tools/call` is silent; the tool-name literal is pinned only in the browser test; the handshake test's `typeof` asserts are redundant.
- A stray blank line in the test's `contactForm` props; the reference host citation `implementation.ts` l.171 was not checked by the reviewer.

Task 16:

- The pass condition is p < 0.05 (state p < alpha in the freeze); a cross-check DISAGREE is not counted as failed; planted tap-target fixtures are on the Culm arm only; the report says "list" was removed but `briefs/list.json` starts "Build a task list"; `js-tiktoken ^1.0.21` is not exact; "no request left the machine" should say Node `fetch` and page requests; re-check the `@a2ui/agent` Express prompt hash before paid runs.
- The timeout also covers drawing time; `REPO` is pinned to the sibling folder `core-stage9`; the freeze is refused if the status line holds the word DRAFT even as "no longer DRAFT"; `stage-9.md` does not define a non-op line per arm; the sensitivity row removes non-op refusals from the final turn only.
- The gateway's `error.message` printed verbatim; `--limit` forms; smoke records stamped `pilot`; no test for the harness's own timeout branches; a malformed SSE line labelled "stream cut". All five fixed in the git-ignored harness on disk; the hardening is recorded in the docs-only commit `c75f987`.

## Owner items

- Optionally rerun the v2 `shelf` brief with wording that does not need a responsive grid, so the defect test has something to measure.
- Confirm the ledger's two assumptions: ruling 15's reading, and `@modelcontextprotocol/ext-apps` 2.0.4 as a test-only devDependency of `packages/surface`.
- The 5,000 ms replay ceiling and Stage 8's 10 ms batch ceiling were rerun with `CULM_REFERENCE=1` on 2026-12-04, three times, on the development machine at a one-minute load of 5.3 to 6.4 (it was not idle, and it is not confirmed as the reference machine). All asserts passed. 500-op replay: 2,712, 2,551 and 2,640 ms (Node 2,508 to 2,670, page 42 to 43). Batch p95 at 100 elements: 4.68, 4.92, 4.82 ms; at 160 elements: 7.10, 7.08, 7.35 ms. A run on an idle machine is still open if the owner wants one.
- Safari and Firefox were not run.
- Stage 8 has no exit record and no tag yet.
