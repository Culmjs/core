# Stage 9 comparison protocol

**Status: FROZEN on 2026-12-04**, after the owner authorised the paid runs and accepted the recommended values. This commit's hash is the protocol's identity. The values once marked `OPEN` are fixed in the section "Frozen values" at the end of this file.

This page fixes how the stage 9 comparison is run. Nothing here changes after the freezing commit; a change would start a new comparison. Items marked "confirmed by the owner on 2026-12-03" were ruled on then (owner rulings 6, 14 and 15 of the Part A report).

## Rules

No run before this file is committed. Nothing here changes after that commit; a change starts a new comparison. Paid runs need the owner's written authorisation. Without it, the comparison is recorded as not run, with what the owner must supply. No claim follows from a comparison that was not run.

Culm calls no model. The harness drives the model. The harness refuses to start without `--paid` and the key.

## Freeze

- This commit froze the protocol.
- The freezing commit is made in Task 16, after the owner's written authorisation. It fills every `OPEN` value and sets the status to frozen. That commit's hash is the protocol's identity.
- Each arm's format text is bound by its sha256. Each brief's text is bound by its sha256 too. The freezing commit writes these hashes here, and the harness records them with every run.

## Arms (confirmed by the owner on 2026-12-03)

Three arms, the same briefs and the same model:

1. **Culm:** the model writes ops, one per line, into a surface through `surface.stream()`. Its format text is the `describeSurface` output for the Culm profile. The surface's own mount draws it.
2. **A2UI:** A2UI v1.0, basic catalog.
   - A2UI publishes no fixed prompt text for models. Its `A2uiGenerator` writes the prompt, and the default format is Express. The arm uses the TypeScript `A2uiGenerator` with its default Express prompt, and its parser turns the model's output into A2UI messages.
   - `@a2ui/react` 0.17.0 draws the messages. A2UI has no single reference renderer: React, Lit and Angular are first party, at 0.17.0, and share `@a2ui/web_core`. React is chosen so that two arms share one framework.
3. **json-render:** the `@json-render/shadcn` catalogue, with its format text from `catalog.prompt()`, drawn by json-render's React renderer under the same React as the A2UI arm.

Task 16 records the exact package names and versions. The freezing commit lists them here.

## Model, gateway and settings (confirmed by the owner on 2026-12-03; values marked `OPEN` fixed at the freezing commit)

- Model: `openai/gpt-6.1-terra`, copied from `docs/agent-comparison/parameters.md`.
- Gateway: the Vercel AI Gateway at `https://ai-gateway.vercel.sh/v1`.
- Key: read from the environment variable `AI_GATEWAY_API_KEY`, never written to a file.
- Reasoning effort: fixed, `none` or `low`. `OPEN`: the value.
- `max_tokens`: fixed, the same for every arm and turn. `OPEN`: the value.
- Provider: the gateway is pinned to one provider for the model. `OPEN`: which one.
- Temperature: not sent, so the provider's default stands. Every record says so.
- The same model, gateway and settings are used for all three arms and every run.

## Briefs (confirmed by the owner on 2026-12-03)

- Seven briefs: six for the runs, and a seventh, held out, for the pilot only. They follow the six recorded surfaces of Part A (`form`, `list`, `cards`, `settings`, `summary`, `wizard`), written in neutral words that name no arm's components.
- Each brief has a **must-be-visible** list: the elements that must be on screen for the surface to count as built.
- Before any run, each brief is shown buildable in all three catalogues. Output written by hand for each arm must render and pass the gate.
- The brief text is the same for every arm. Each arm adds only its own format text.

## Components each arm may use (confirmed by the owner on 2026-12-03)

- **Culm:** the surface test kit's every-kind profile, that is the kinds and blocks of `registry()` in `packages/surface/__tests__/kit.ts`.
- **json-render:** the `@json-render/shadcn` catalogue, as published.
- **A2UI:** the basic catalog, 18 components.

## Widths (confirmed by the owner on 2026-12-03)

The surface is drawn at 1200, 800 and 390 px, identically in all three arms. `off-screen` and `overflow` run at all three widths, and `tap-target` at 390 only. Each arm's renderer lays out its own output, so the widths measure the format plus its renderer, not the format alone.

## Runs (confirmed by the owner on 2026-12-03)

- **Pilot:** the held-out seventh brief × 3 arms × 5 runs = 15 runs. The pilot is not counted in any result. It checks the harness and feeds the stop rule.
- **Main:** 6 briefs × 3 arms × 15 runs = 270 runs.
- **Order:** the runs go in a randomised, interleaved order across arms and briefs. The seed is recorded.
- **One run:** one generation, then at most one repair turn. Each run is a fresh start, and no run sees another run's output or history.
- **Stop rule:** if every arm's defect rate in the pilot is at most 2%, the defect half of the Advantage is recorded as "not measurable". The token half is still run and reported.
- **Cost:** about 285 runs at the gateway price recorded in `parameters.md` ($1 per million input tokens, $5 per million output tokens). Budget: about $15 to $20.

## Measured

| What                                | How it is read                                                                                                                                                                                                  |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Output tokens per run               | From the provider's usage, for the generation turn and the repair turn. Code tokens and reasoning tokens are recorded separately. `OPEN`: which count the 1.2× test uses (code tokens, or code plus reasoning). |
| Time to first paint                 | The first DOM change in the renderer after the request starts.                                                                                                                                                  |
| Time to complete                    | From the request start to the last DOM change of the final render, after the repair turn if there was one.                                                                                                      |
| Refused or invalid renders          | A render that throws, or that the arm's renderer, parser or validator refuses, counted per run.                                                                                                                 |
| Defects left after one repair round | The neutral defects (below) still present after the repair turn.                                                                                                                                                |
| Bytes shipped                       | The renderer's script for each arm, raw and Brotli.                                                                                                                                                             |

## Defects (confirmed by the owner on 2026-12-03)

One neutral definition for every arm. After the repair turn, a run has a defect if any of these holds:

- the render throws or is refused;
- an element is dropped or refused. That covers a refused stream line, an A2UI component that does not render, and a json-render element left out;
- an item on the brief's must-be-visible list is not visible;
- `off-screen` or `overflow`: an element past its container's box, at 1200, 800 or 390 px;
- `tap-target`: an `a`, `button` or `input` under 24 × 24 px at 390 px (WCAG 2.5.8, level AA).

**How the probe works.** One generic DOM probe in the harness finds these, through CDP. It covers every element under each renderer's root, and pierces open shadow roots, which is where a Culm surface draws. `measureNodes` needs `[data-id]`, so it can see only the Culm arm. The harness uses it there as a cross-check, not as the score. `h-scroll` is left out: in a surface it only repeats `off-screen`, because `.s-site` clips.

**Reading ruling 15.** The owner ruled (2026-12-03) that run-time checks are not built into the product, and that the harness runs the layout checks. This protocol assumes that ruling 15's "if checks are not built" refers to checks in the product. The harness-run checks above are therefore the comparison's defect measure for every arm. The assumption is recorded here for the owner, who can overturn it before the freezing commit.

## Repair round

One turn. Each arm receives its own validator or parser errors and the neutral findings. No second repair turn.

## Advantage

Ruling 15's text, verbatim:

Culm has fewer defects left after repair than both other arms, and uses at most 1.2 times the output tokens of the leaner one. If checks are not built, "defects" means refused or invalid renders for every arm.

## Analysis (pre-registered, confirmed by the owner on 2026-12-03)

- **Defects.** Each run scores 1 if it has any defect left after repair, and 0 if not.
  - Culm is tested against each other arm with a one-sided exact test stratified by surface, at alpha 0.05: the exact conditional test of a common odds ratio over the six brief strata.
  - "Fewer defects than both other arms" holds only if both tests pass. This is an intersection-union test, so it needs no multiplicity correction.
- **Tokens.**
  - A run's tokens are the generation plus the repair, in the count fixed above.
  - The leaner arm is the other arm with the lower mean over the six briefs.
  - Take the ratio of Culm's mean to the leaner arm's mean. Bootstrap it with 10,000 resamples of runs within each brief (a stratified bootstrap), with the seed recorded.
  - "At most 1.2 times" holds if the upper 95% bound of the ratio is at most 1.2.
- **Verdict.** The Advantage holds only if both halves hold. If the stop rule applied, the defect half is "not measurable", and the Advantage is not shown.
- The full table is reported per arm and per brief, including rows where another arm leads.

## Open inputs (fixed at the freezing commit)

- Reasoning effort (`none` or `low`), `max_tokens`, and the gateway provider.
- Which token count the 1.2× test uses: code tokens, or code plus reasoning.
- The package names and versions for the A2UI generator, parser and renderer, and for the json-render catalogue and renderer.
- The sha256 of the seven briefs and of each arm's format text.
- The owner's confirmation or overturning of the ruling 15 reading under "Defects".

## Frozen values (2026-12-04)

- Reasoning effort: `low`. `max_tokens`: 8000. Provider: `openai`.
- Token count for the 1.2× test: code tokens; reasoning tokens are reported beside it.
- Repair: in place. Not-completed runs: count as defects. Upper bound: 97.5th percentile. Ruling 15 reading: confirmed.
- A2UI: `@a2ui/agent` 0.3.0, `@a2ui/react` 0.17.0, `@a2ui/web_core` 0.17.0. json-render: `@json-render/core`, `react`, `shadcn` 0.23.2.
- Format text sha256: Culm `dfef07f984ae95a1cff54289ceecac241e9bf6b1b2e450178c5e825c660597cd`; A2UI `28cb54f35ccdf62c90fdec9358fc2b071bd67ed98d16a13c38684f70946dfe6f`; json-render `665e03d0f8ea563e976cc008451a7531c4c8a304ed6d1d57aaddb84bcc44c999`.
- Brief sha256 (file bytes): cards `4693461cee2f6c323792d8278743adf12b3c55535f7f80c327d98d021581bc72`; form `4ef82a2ab84a5f49662fb43ea52f401b6abf8e4c96a5d8cb46b7e598cc208463`; list `81cba072421eb252e61f176af6a8889c243fbc5a418595303005d4594581ea76`; pilot `d8997abaad45497b7a7b48a5ff8e71bf9aab331e48c078d503d4a1e15c491fc1`; settings `a5c57df81241d964a0775975911b4f7a1eb42d1811b37fbe6d1eb24a9de78d19`; summary `4bee3f51f4ef72bd1aba1da26903b71345c355a36983cf14e2c459b36b6a7b07`; wizard `0b8effe731fecbb7d970a253d5063b29228e6ae4cb1601588367b7e466683b78`.
