# Stage 9 comparison

**Status: NOT RUN.** No paid run was made, so this page holds no result. No comparative claim about Culm, A2UI or json-render follows from a comparison that was not run: not on defects, not on tokens, not on time, and not on ruling 15's Advantage.

## Why it was not run

The owner has not authorised the paid runs. The protocol says paid runs need the owner's written authorisation, and that without it the comparison is recorded as not run, with what the owner must supply. The protocol is therefore still the draft at `60d5435` (`docs(comparison): stage 9 protocol revised after research`), not frozen.

What was done, with no model call: the harness was built to that protocol, the seven briefs were written and each was shown buildable in all three catalogues, and a dry run with hand-written output went through to the table and the analysis. No request left the machine (see "Dry run").

## What the owner must supply

1. **Written authorisation** of the paid runs: the 15-run pilot, then the 270 main runs.
2. **The key**, in the environment variable `AI_GATEWAY_API_KEY` of the shell that starts the runs. The harness reads it only when `--paid` is given, and never writes or prints it.
3. **The budget:** about $15 to $20 for 285 runs, at the gateway price recorded in `docs/agent-comparison/parameters.md` ($1 per million input tokens, $5 per million output tokens).
4. **The protocol's open values:**
   - reasoning effort: `none` or `low`;
   - `max_tokens`: one whole number for every arm and turn;
   - the gateway provider the model is pinned to;
   - which token count the 1.2× test uses: code tokens, or code plus reasoning tokens.
5. **Choices the protocol leaves open, found while building the harness.** Each is a value in the harness's `config.json`, and the harness refuses `--paid` while any is unset:
   - **Repair turn:** `in-place` (the repair is applied to what the generation drew) or `regenerate` (the repair draws from empty). This changes the token totals. In-place counts the final turn's refusals plus the final state's problems.
   - **Runs not completed** (a timeout, a rate limit, a provider error or a content filter, all from the model or the gateway): `exclude` from the defect test, or `count-as-defect`. They are always left out of the token test, and are never retried, because records are written once. A failure in the harness itself (the browser, a driver) is not a run that did not complete: it stops the series, prints the run and the cause, and writes no record, so that run can be made again.
   - **Upper 95% bound** of the bootstrap: the 95th percentile (one-sided) or the 97.5th (two-sided interval).
   - **Ruling 15 reading:** confirm the reading recorded under "Defects" in the protocol (harness-run checks are the defect measure for every arm). A paid run needs it confirmed.
   - **Lines that are not ops (prose, code fences).** Culm's stream refuses every non-blank line that is not a JSON op, and gives it the code `INVALID_OPERATION`, the same code as a bad op. A model that writes "Here is the UI:" or fences its output therefore leaves refused lines, which the protocol counts as defects ("a refused stream line"). json-render's own stream compiler skips any line that does not start with `{`, and A2UI's parser treats text outside `<a2ui>` as text, so the same habit costs those arms nothing. Culm's format text says "one op per line" but not "no prose and no code fences". With in-place repair, a refused prose line in the generation costs a repair turn; one in the repair turn leaves a defect. The harness records, for every arm and turn, the count of lines that are not the arm's format, and reports a sensitivity row: the defect test again with Culm's refusals of such lines left out. That row is not part of the verdict. The owner chooses one of:
     - (a) drop non-JSON lines in the Culm arm, as json-render's compiler does;
     - (b) add one sentence to Culm's format text: no prose, no code fences. This changes `describeSurface`, so the Culm format text's sha256;
     - (c) keep the rule as it stands and report the count.

     **Recommendation: (b)**, with the non-op line count reported for every arm as the sensitivity row. It changes `describeSurface` in the product, so it is the owner's call; it is not implemented.
6. **Confirmation of the packages the harness chose** (the protocol fixes only `@a2ui/react` 0.17.0). The freezing commit should list them:

| Package               | Version | Why                                                                                                                                                                                                                        |
| --------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@a2ui/agent`         | 0.3.0   | The TypeScript `A2uiGenerator`, its default Express prompt and parser: the a2ui repository's agent SDK (`typescript/agents/a2ui_agent`), which exports the generator. Published on 2026-12-01.                             |
| `@a2ui/react`         | 0.17.0  | Named by the protocol.                                                                                                                                                                                                     |
| `@a2ui/web_core`      | 0.17.0  | The `MessageProcessor` and the v1.0 basic catalog (18 components) that `@a2ui/react` draws with.                                                                                                                           |
| `@a2ui/markdown-it`   | 0.2.5   | The Markdown renderer A2UI's `Text` asks the app for; a dependency of `@a2ui/react`.                                                                                                                                       |
| `@json-render/shadcn` | 0.23.2  | The catalogue, as published, all 36 components. Latest on npm.                                                                                                                                                             |
| `@json-render/react`  | 0.23.2  | json-render's React renderer.                                                                                                                                                                                              |
| `@json-render/core`   | 0.23.2  | `catalog.prompt()`, the stream parser and the validators.                                                                                                                                                                  |
| `react`, `react-dom`  | 19.3.1  | One React for both React arms (json-render requires 19).                                                                                                                                                                   |
| `tailwindcss`         | 4.3.5   | A peer of `@json-render/shadcn`, which ships no CSS. The harness adds the shadcn/ui default neutral theme tokens, written by hand (not generated by `shadcn init`). Without Tailwind the layout checks would mean nothing. |
| `zod`                 | 4.6.7   | json-render needs zod 4; A2UI's packages keep their own zod 3.25.76. The two cannot share one copy, so the install used `--legacy-peer-deps`.                                                                              |

## What the harness is

The harness is `packages-private/render-compare/`. It is git-ignored, so its files are bound by their sha256, listed in the Task 16 report. Packages were installed there only, with `npm install --ignore-scripts`, and their integrity hashes are in its `package-lock.json`.

- **Arms.**
  - **Culm:** the model's text goes line by line into `surface.stream()`. Its format text is `describeSurface` for the kit's every-kind kinds and blocks. A surface refuses the every-kind profile's compile-only ceilings (100,000 elements, depth 100), so the surface ceilings of `P` stand: 160 elements, depth 8. The repo's mount draws the patches in Chrome through the repo's CDP driver.
  - **A2UI:** `A2uiGenerator` with its default Express prompt. Its stream parser runs with the run's renderer state, and `@a2ui/react` draws the parsed messages.
  - **json-render:** its format text is `catalog.prompt()` for the shadcn catalogue. The model's JSON Patch lines build the spec, which json-render's React renderer draws.
- **Format texts** (sha256 of each, recorded in every run):
  - Culm: 3,057 characters, `dfef07f984ae95a1cff54289ceecac241e9bf6b1b2e450178c5e825c660597cd`.
  - A2UI: 23,054 characters, `28cb54f35ccdf62c90fdec9358fc2b071bd67ed98d16a13c38684f70946dfe6f`.
  - json-render: 23,640 characters, `665e03d0f8ea563e976cc008451a7531c4c8a304ed6d1d57aaddb84bcc44c999`.
- **Probe.** One DOM probe runs through CDP for all three arms, and pierces open shadow roots, which both Culm and A2UI's basic catalog use. It reads each width, 1200, 800 and 390 px, with the viewport equal to the root's width.
  - `off-screen`: an element reaches past the renderer root's box, sideways.
  - `overflow`: an element reaches more than 1 px past its parent's box, sideways. Like the repo's own checks, both are horizontal only.
  - `tap-target`: an `a`, `button` or `input` drawn under 24 × 24 px, at 390 only.
  - The must-be-visible gate: each listed text drawn inside the root's box, and each listed button or field present with that name in the accessibility tree. It checks presence, not count: one "Done" button passes where four were asked.
  - Dropped or refused elements are counted per arm, each by its own behaviour:
    - Culm: a refused stream line. A line of prose or a code fence is refused too, with the code `INVALID_OPERATION` (see the open choice on lines that are not ops).
    - A2UI: a block the parser rejects, a message the renderer refuses, or a component the renderer holds but cannot draw (an unknown type, a missing child, a component not under the root). The renderer drew nothing for these in a test, and raised no error. The renderer-refusal path never fired in any fixture.
    - json-render: a line that starts like a patch but is not one, a spec the catalogue or `validateSpec` (errors and orphaned elements) refuses, or an unknown type. Other lines, such as prose or a code fence, are skipped, as json-render's own stream compiler skips them.
- **Cross-check.** On the Culm arm, the probe's findings are set beside `measureNodes(..., within)`, read the same way at each width. They agreed on all seven hand-built Culm surfaces (no findings either way) and on a planted fixture: `overflow` at all three widths, and `off-screen` and `tap-target` at 390. `measureNodes` sees only `[data-id]` blocks, and records tap size for `a` and `button` only, not `input`. Planted defects also fired the probe (`off-screen` or `overflow`) and the refusal counts in the A2UI and json-render arms. `tap-target` has been seen firing only on the Culm arm; no hand output in the React arms drew a target under 24 px.
- **Order and records.** Runs go in a shuffled order across arms and briefs, from a recorded seed, kept in `order.json` so that a resumed series keeps it. Each record is written once as `records/<brief>.<arm>.<n>.json` and an existing record is skipped. A record holds:
  - code and reasoning tokens apart, from the provider's usage, with the raw usage object kept;
  - the brief's and the format text's sha256, the repository HEAD, and the protocol's identity: the last commit that changed the protocol file, read at run time;
  - the settings, with "temperature not sent";
  - the request the page blocked;
  - each turn's output, refusals, findings, missing items, and count of lines that are not the arm's format;
  - first paint and complete times.
    Only an answer from the model's side is recorded as not completed, with the reason. A fault on the harness's side, its own or its request's, stops the series, prints the run and the cause (never the key, headers or request body), exits 1 and writes no record, so the run can be made again once the cause is fixed:

| What happens                                                                       | Handling                                                                                                                                                             |
| ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| HTTP 400, 401, 403, 404, 422, and any other 4xx except 408 and 429                 | stop, no record; prints the status and up to 200 characters of the gateway's `error.message`, with the key and any bearer or authorization value replaced by `[key]` |
| No HTTP response: DNS failure, connection refused or reset, TLS error, other abort | stop, no record                                                                                                                                                      |
| A failure in the browser, a driver or drawing                                      | stop, no record                                                                                                                                                      |
| The harness's own timeout while waiting for the model                              | record: `timeout`                                                                                                                                                    |
| HTTP 408                                                                           | record: `timeout`                                                                                                                                                    |
| HTTP 429                                                                           | record: `rate limit`                                                                                                                                                 |
| HTTP 5xx, or a reply with no usage                                                 | record: `provider error`                                                                                                                                             |
| A content filter in a 200 reply                                                    | record: `content filter`                                                                                                                                             |
| The stream breaks after the response began                                         | record: `provider error: stream cut`                                                                                                                                 |
| A stream event that is not JSON                                                    | record: `provider error: malformed stream`                                                                                                                           |

- **Analysis.**
  - Defects: one-sided exact conditional test of a common odds ratio over the brief strata, Culm against each other arm. Both tests must pass at alpha 0.05.
  - Tokens: a stratified bootstrap of Culm's mean over the leaner arm's mean, 10,000 resamples, with the seed recorded.
  - The pilot stop rule: every arm at most 2% defects.
  - The table per brief and arm. A self-test checks the exact test against Fisher's tea-tasting table (17/70).
  - A sensitivity row, pre-registered here before any run: the same defect tests with Culm's refusals of lines that are not ops left out, and the count of such lines per arm and brief. It is reported beside the result and does not enter the verdict.

## Briefs

Seven briefs: `form`, `list`, `cards`, `settings`, `summary` and `wizard`, plus `pilot` (an order confirmation), held out for the pilot. Each has a must-be-visible list of exact strings. The briefs avoid component words where a plain word exists ("panels", not "cards"; no "form"), but some everyday words are still component names in one arm or more. The owner should rule on these before the freeze:

| Word in a brief       | Component of the same name         |
| --------------------- | ---------------------------------- |
| "button"              | all three arms                     |
| "heading"             | json-render (`Heading`)            |
| "text field"          | A2UI (`TextField`), Culm (`field`) |
| "task list"           | A2UI (`List`), Culm (`list`)       |
| "row" ("one per row") | A2UI (`Row`), Culm (`row`)         |

Sha256 of each brief's text:

| Brief      | sha256                                                             |
| ---------- | ------------------------------------------------------------------ |
| `form`     | `624a99c7984a955ade8ca54b3a55da084afaa5313a6d9ef5b4a90723fc0f6f4f` |
| `list`     | `3d514c21ef6597b8f8f5b971c74f7a68b5ab0c7d299e403a30c1a8bb089e7ef5` |
| `cards`    | `dd4e07bc495fe1c903013d43fa39f29db34f85e9a349e2ee20814327cdc579f4` |
| `settings` | `ec1796335a8efce23baaeb513a751332bc0eee06133d3113f923ec5cff983399` |
| `summary`  | `f593d60c2fd45cf8285a8960186505a42b47a7f1408869f674c84bfbee6407a4` |
| `wizard`   | `99a90e4c2adfd97058f0e517400f4ab2bbfc5be5e4722c0af4051f880e8c19c6` |
| `pilot`    | `f6df2912e68c103e05dabda66c224e3b697a8f3db2d20c409c46c4c7267aae0b` |

All 21 hand-written outputs (7 briefs × 3 arms) rendered with no refusal and no render error, and passed the gate at every width. The briefs avoid what one catalogue cannot draw: checkboxes, choices, sliders, dates, modals, images and icons, and data-bound lists. Two hand outputs needed a second try; neither brief changed:

- `wizard`, Culm: a button with its own action may not sit in a form with an action, so "Back" is a link.
- `cards`, A2UI: four cards in one row run off a 390 px screen, so the output uses two rows of two.

## Dry run

Two briefs (`form`, `list`), each arm, one run each, from hand-written output, with seed 20261203 and bootstrap seed 20261203. The recorded outputs carry planted faults:

- Culm `list`: a refused line, fixed in the repair turn.
- json-render `list`: a missing child, fixed in the repair turn.
- A2UI `list`: a rejected block, with no repair.
- Prose and code-fence lines around the `list` output of every arm.
- Culm `form`: a closing code fence after the ops, and a repair reply that is one sentence of prose and no op.

This exercised the repair turn, both defect states and the sensitivity row. The Culm `form` run is a defect only because of a refused prose line in its repair turn, so the sensitivity column shows 0 for it. In the Culm `list` run, the prose and fence lines were refused in the generation, which cost a repair turn, but the repair left no defect. The A2UI count of 5 is one rejected block, then the two missing children counted after each turn: a problem the final state still holds is counted once per turn. The table's counts equal a recount over the six record files. Tokens here are `o200k_base` counts of hand-written text and say nothing about any arm.

| brief | arm        | runs | completed | runs with a defect left | same, non-op line refusals left out | non-op lines | refused or invalid renders |
| ----- | ---------- | ---: | --------: | ----------------------: | ----------------------------------: | -----------: | -------------------------: |
| form  | culm       |    1 |         1 |                       1 |                                   0 |            2 |                          2 |
| form  | a2ui       |    1 |         1 |                       0 |                                   0 |            0 |                          0 |
| form  | jsonrender |    1 |         1 |                       0 |                                   0 |            0 |                          0 |
| list  | culm       |    1 |         1 |                       0 |                                   0 |            3 |                          5 |
| list  | a2ui       |    1 |         1 |                       1 |                                   1 |            1 |                          5 |
| list  | jsonrender |    1 |         1 |                       0 |                                   0 |            3 |                          1 |

The analysis script ran to its verdict line on these records. Its numbers come from hand-written text and test only the script.

No request left the machine:

- The dry run replaces `fetch` with one that throws and counts its calls: 0 calls.
- The browser page answers every request itself, and each record's list of blocked requests is empty.
- The model-call function is reached only through `--paid`.
- A self-check (`check.ts`) shows, with injected arguments and environment, that the harness refuses without `--paid`, without the key, while any open value is unset, and while the protocol is a draft or has uncommitted changes.
- A second self-check (`abort-check.ts`) plants a driver that throws on its second run: the series stops, and no record is written for that run.
- A third (`status-check.ts`) drives the real runner and model call with a fake `fetch` and no key. HTTP 400, 401, 403, 404, 422, a 401 whose message repeats the key (printed as `[key]`) and a refused connection each stop the series with no record. HTTP 429, 500, 503, 408, a content filter in a 200, a stream cut, a malformed stream event, and the harness's own timeout before the response and mid-stream each write one not-completed record with the reason in the table above, and the series goes on. `check.ts` also refuses a malformed `--limit` (`x`, `0`, `-1`, `1.5`) and accepts `--limit 1` and `--limit=1`.
- `run.ts --phase pilot` without `--paid` exits 1 and names each reason, making no request. This held with the shipped `config.json` and again with every open value filled in.

Not yet tested, because they need the gateway:

- the gateway's provider pinning (`providerOptions.gateway.only` and `order`);
- `reasoning_effort`;
- the usage field for reasoning tokens (`completion_tokens_details.reasoning_tokens`).

The pilot is the first test of all three. Read the pilot records before starting the main runs.

## Commands, once authorised

From the worktree root, after the owner's authorisation. The first paid command is a single smoke run (`--limit 1` or `--limit=1`, a whole number from 1, in its own folder; its records are stamped `phase: "smoke"`, and `analyze.ts` refuses a folder that mixes them with pilot or main records), because the request fields are untested: a request the gateway refuses stops the series before any record is written, and the owner looks at that one record before the pilot. The freezing commit comes first: the harness reads the protocol's identity from git at run time, and refuses `--paid` while the protocol file has uncommitted changes, while its last commit is the draft `60d5435`, or while its status line still says DRAFT.

1. Fill the open values in `packages-private/render-compare/config.json`.
2. Write them, the package list above and the rulings on the brief words and on lines that are not ops into the protocol. Set its status to frozen, run `npm run format-check`, and commit `docs(comparison): freeze the stage 9 protocol`. If the owner chose (b), the `describeSurface` change is committed first, and the Culm format text's new sha256 goes into the protocol.
3. Then run:

```sh
node --conditions=@culmjs/source --import tsx packages-private/render-compare/check.ts         # prints the protocol id and the unset values
node --conditions=@culmjs/source --import tsx packages-private/render-compare/abort-check.ts
node --conditions=@culmjs/source --import tsx packages-private/render-compare/status-check.ts
node --conditions=@culmjs/source --import tsx packages-private/render-compare/buildable.ts
export AI_GATEWAY_API_KEY=...   # in the shell only, never in a file
# smoke: ONE paid run, in its own folder, not counted anywhere; look at its record before the pilot
node --conditions=@culmjs/source --import tsx packages-private/render-compare/run.ts --phase pilot --paid --limit 1 --out packages-private/render-compare/out/runs/smoke --seed <seed>
# pilot: the held-out brief x 3 arms x 5 runs = 15 runs
node --conditions=@culmjs/source --import tsx packages-private/render-compare/run.ts --phase pilot --paid --seed <seed>
# read out/runs/pilot/records: provider pinning, reasoning effort and the reasoning usage field (turns[].usage.raw) must look right
# main: 6 briefs x 3 arms x 15 runs = 270 runs
node --conditions=@culmjs/source --import tsx packages-private/render-compare/run.ts --phase main --paid --seed <seed>
# table and pre-registered analysis, with the pilot's stop rule and the sensitivity row
node --conditions=@culmjs/source --import tsx packages-private/render-compare/analyze.ts packages-private/render-compare/out/runs/main --pilot packages-private/render-compare/out/runs/pilot --boot-seed <seed>
```

A series that stops part way resumes with the same command: the order is read back from `order.json`, and written records are skipped. The result replaces this page, with the full table, the protocol's freezing hash, and the verdict against ruling 15.
