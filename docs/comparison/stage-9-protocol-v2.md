# Stage 9 comparison protocol, v2 (outline spelling)

**Status: DRAFT.** The owner's agent freezes it by a later commit that changes this line. Until then the harness refuses every paid run.

This page fixes how the second stage 9 comparison is run. It adapts the frozen v1 protocol (`docs/comparison/stage-9-protocol.md`, results in `docs/comparison/stage-9.md`). Everything not named under "What changed from v1" is as in v1. Nothing here changes after the freezing commit; a change starts a new comparison.

## What changed from v1

- **The Culm arm is the outline spelling.** The model writes an indented outline, one line per node, into a surface through `surface.stream({ spelling: 'outline' })`. Its format text is `describeSurface(registry, CULM_PROFILE, { spelling: 'outline' })` for the same every-kind registry and profile as v1. The surface's own mount draws it. Records and tables name the arm `culm-outline`; the harness keeps the internal arm id `culm` so the analysis code and record file names keep v1's shape.
- **New format text.** "Culm surface description, outline spelling, version 1": 5178 characters, sha256 `e51f760a325ad168a29cb6bac3e2bc99e231aa1a1bf4fd6e9f8d0c09de686ed8`. The A2UI and json-render format texts are unchanged; their sha256 equal v1's frozen values.
- **Fresh briefs.** Six new briefs and a new held-out pilot brief, written for v2 (see "Briefs"). None of v1's brief texts is reused.
- **Not independent of v1.** The owner decided, and records here, that the outline spelling's text and the model text were revised after seeing v1's results. The outline text and `describeSurface` were tuned against v1's six briefs and four development briefs. The v2 briefs are fresh and no text was tuned against them, but the design is not independent of v1's briefs.
- **Non-op lines for Culm.** A Culm line counts as "not an op" when the outline decoder refuses it as unreadable (the core stream's "A line is one op written as a JSON object" refusal), numbered as the outline stream numbers its lines. A bare line of prose that starts with a capital letter is read as a text node: it is drawn, not refused, and it is not counted. In v1 any line that was not JSON counted. The count is reported as in v1, and the sensitivity row uses it as in v1.
- **Cost and token columns.** Each record carries input tokens, output tokens (code and reasoning) and cost per run, summed over its turns; the table reports their means per brief and arm, and the total cost. Cost is the gateway's `usage.raw.cost`, which v1 recorded but did not tabulate.

## Rules

No run before this file is frozen and committed. Paid runs need the owner's written authorisation. Without it, the comparison is recorded as not run, with what the owner must supply. No claim follows from a comparison that was not run.

Culm calls no model. The harness drives the model. The harness refuses to start without `--paid` and the key, while this file's status says DRAFT, and while this file has uncommitted changes.

## Arms

Three arms, the same briefs and the same model:

1. **Culm (`culm-outline`):** as under "What changed from v1".
2. **A2UI:** A2UI v1.0, basic catalog, with the TypeScript `A2uiGenerator`'s default Express prompt and parser, drawn by `@a2ui/react` 0.17.0. Identical to v1: the same prompt and the same driver.
3. **json-render:** the `@json-render/shadcn` catalogue, its format text from `catalog.prompt()`, drawn by json-render's React renderer under the same React as the A2UI arm. Identical to v1.

Packages: `@a2ui/agent` 0.3.0, `@a2ui/react` 0.17.0, `@a2ui/web_core` 0.17.0; `@json-render/core`, `@json-render/react`, `@json-render/shadcn` 0.23.2. The v2 harness uses v1's installed packages.

## Model, gateway and settings

As in v1, and fixed:

- Model: `openai/gpt-6.1-terra`. Gateway: the Vercel AI Gateway at `https://ai-gateway.vercel.sh/v1`. Key: read from `AI_GATEWAY_API_KEY`, never written to a file.
- Reasoning effort: `low`. `max_tokens`: 8000. Provider: `openai`. Temperature: not sent, so the provider's default stands.
- Token count for the 1.2× test: code tokens; reasoning tokens are reported beside it.
- Repair: in place. Not-completed runs: count as defects. Upper bound: 97.5th percentile. Ruling 15 reading: confirmed (as in v1).
- The same model, gateway and settings for all three arms and every run.

## Briefs

- Seven briefs: six for the runs (`signup`, `menu`, `shelf`, `account`, `guide`, `event`) and a seventh, held out, for the pilot only (`pilot`). They are written in the neutral style of v1's briefs, name no arm's components, and ask for nothing a catalogue cannot draw (no checkboxes, choices, sliders, date inputs, dialogs, images, icons or data-bound lists).
- Each needs a different mix of layout: a form with a submit (`signup`), a list of rows (`menu`), a grid of panels (`shelf`), a settings group (`account`), headings and links (`guide`), parts side by side (`event`); the pilot is a short notice with a button and a link.
- Each brief has a **must-be-visible** list. A link is gated as a button or link of that name.
- Before any run, each brief is shown buildable in all three catalogues: a hand-written output for each arm renders with no refusal and passes the gate at 1200, 800 and 390 px.
- The brief text is the same for every arm. Each arm adds only its own format text.

## Components each arm may use

As in v1: Culm, the kinds and blocks of the surface test kit's every-kind registry; json-render, the `@json-render/shadcn` catalogue as published; A2UI, the basic catalog.

## Widths

As in v1: 1200, 800 and 390 px, identically in all three arms. `off-screen` and `overflow` at all three widths, `tap-target` at 390 only.

## Runs

- **Pilot:** the held-out pilot brief × 3 arms × 5 runs = 15 runs. Not counted in any result. It checks the harness and feeds the stop rule.
- **Main:** 6 briefs × 3 arms × 15 runs = 270 runs.
- **Order:** randomised and interleaved across arms and briefs. The seed is recorded.
- **One run:** one generation, then at most one repair turn. Each run is a fresh start.
- **Stop rule:** if every arm's defect rate in the pilot is at most 2%, the defect half is recorded as "not measurable". The token half is still run and reported.
- **Cost:** about 285 runs. v1's 285 runs are the guide; the table reports the measured cost.

## Measured

| What                                | How it is read                                                                                                                            |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Input tokens per run                | From the provider's usage (`prompt_tokens`), summed over the generation and repair turns.                                                 |
| Output tokens per run               | From the provider's usage, summed over the turns: output, and within it code tokens and reasoning tokens. The 1.2× test uses code tokens. |
| Cost per run                        | The gateway's `usage.raw.cost` in USD, summed over the turns.                                                                             |
| Time to first paint                 | The first DOM change in the renderer after the request starts.                                                                            |
| Time to complete                    | From the request start to the last DOM change of the final render.                                                                        |
| Refused or invalid renders          | A render that throws, or that the arm's renderer, parser or validator refuses, counted per run.                                           |
| Non-op lines                        | As in v1, with the Culm reading under "What changed from v1".                                                                             |
| Defects left after one repair round | The neutral defects (below) still present after the repair turn.                                                                          |
| Bytes shipped                       | The renderer's script for each arm, raw and Brotli.                                                                                       |

## Defects

As in v1. After the repair turn, a run has a defect if any of these holds: the render throws or is refused; an element is dropped or refused (a refused stream line, an A2UI component that does not render, a json-render element left out); a must-be-visible item is not visible; `off-screen` or `overflow` at 1200, 800 or 390 px; `tap-target` under 24 × 24 px at 390 px. One generic DOM probe finds these in every arm; `measureNodes` is a cross-check on Culm only. Ruling 15 is read as in v1.

## Repair round

One turn, in place. Each arm receives its own validator or parser errors and the neutral findings. The Culm repair turn opens a new outline stream on the same surface.

## Advantage

Ruling 15's text, verbatim:

Culm has fewer defects left after repair than both other arms, and uses at most 1.2 times the output tokens of the leaner one. If checks are not built, "defects" means refused or invalid renders for every arm.

## Analysis (pre-registered, as in v1)

- **Defects.** Each run scores 1 if it has any defect left after repair, and 0 if not. Culm is tested against each other arm with a one-sided exact test stratified by brief, at alpha 0.05 (the exact conditional test of a common odds ratio over the six brief strata). "Fewer defects than both other arms" holds only if both tests pass: an intersection-union test, with no multiplicity correction.
- **Tokens.** A run's tokens are the generation plus the repair, in code tokens. The leaner arm is the other arm with the lower mean over the six briefs. The ratio of Culm's mean to the leaner arm's mean is bootstrapped with 10,000 resamples of runs within each brief and arm (a stratified bootstrap), the seed recorded. "At most 1.2 times" holds if the 97.5th percentile of the ratio is at most 1.2.
- **Verdict.** The Advantage holds only if both halves hold. If the stop rule applied, the defect half is "not measurable" and the Advantage is not shown.
- **Table.** Per brief and arm: runs, completed, runs with a defect left, the same with non-op line refusals left out, non-op lines, refused or invalid renders, mean input tokens, mean output tokens, mean code tokens, mean reasoning tokens, mean cost, total cost, mean first paint and mean time to complete. Rows where another arm leads are reported too.

## Recorded with every run

As in v1 (brief, arm, run number, phase, protocol commit, HEAD, seed, order, model, gateway, settings, repair mode, brief and format sha256, each turn's output, usage with the provider's raw usage, refusals, errors, findings and missing items), plus `armLabel`, `tokens.input`, `tokens.output` and `cost`.

## Hashes

- Format text sha256: Culm (outline) `e51f760a325ad168a29cb6bac3e2bc99e231aa1a1bf4fd6e9f8d0c09de686ed8`; A2UI `28cb54f35ccdf62c90fdec9358fc2b071bd67ed98d16a13c38684f70946dfe6f`; json-render `665e03d0f8ea563e976cc008451a7531c4c8a304ed6d1d57aaddb84bcc44c999`.
- Brief sha256 (file bytes): account `d046688f8b204afe957f644aac31ffe7a93d00ade208376711a6d314a7156186`; event `75bbf4d703f608c98bfba52d6065061671154ea0b30209c5c1cae135220a2800`; guide `0155145643620063e16774d46b3ff77b067c7ad57d4f5905cba3ae4731ee5c97`; menu `81a89e5b68f8d32e57296fcf98116dc0c76aa2313710b299d16a76f12bce55b0`; pilot `22c8a8356694ab95fa624e9484f3d8be01b4a9bcadc0f12cce764627b1d1581e`; shelf `e01860976349e47402208deb0627f535cbe3a72a958c36c6d7340de82215d9d7`; signup `7f165a335e1d70aa0e40065dbd38217ca7b0d8a3d80f9035862b106b7df8032e`.

## Open before freezing (found in the dry run, for the owner)

- **Unnamed ids in the repair turn.** The outline stream names a node written without an id `n<k>`, counting from 1 in each stream. The repair turn opens a new stream on the surface the generation drew, so an unnamed node in the repair collides with the generation's `n1`, `n2`, … and is refused ("The id "n1" is already used."). The format text does not warn the model. The harness is left as is; the owner decides whether this stands as part of the outline arm.
- **Prose is drawn.** A bare capitalised prose line ("Here is the UI:") is read as a text node and drawn, so it is neither refused nor a non-op line, unlike v1. It is a defect only if it causes a layout finding.
- **json-render's `Link` fails `tap-target`.** The catalogue's `Link` draws 20 px tall, so every use fails `tap-target` at 390 px. `account`, `guide` and `pilot` ask for links. A model that answers with `Link` in that arm leaves a defect, and in the pilot this alone can decide the stop rule. The hand outputs show the briefs buildable with a `Button` there.
- **A2UI on `shelf`.** A2UI's basic catalog has no responsive grid. A hand output with three panels across was off-screen at 390 px, so the buildable hand output uses two per row. The brief still says "three across where there is room".
- **Brief edits after hand outputs.** While the hand outputs were written, links were cut from `signup` and `shelf` after the json-render `Link` finding above. The `account` group title was renamed from "Profile" to "About you", because the gate matches case-insensitive substrings and "Edit profile" would have satisfied it. No brief was edited after seeing any model output.
- **The outline format text is taken at Task A's HEAD (`3fc9693`).** That HEAD is under re-review. The Culm hash and character count above must be recomputed at the freeze.
