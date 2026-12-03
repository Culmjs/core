# Stage 9 comparison protocol

**Status: DRAFT — not frozen.** This commit is a draft. The later commit that writes in the owner's Task 7 rulings (model, run count, checks) freezes it. That commit's hash is the protocol's identity, and Task 16 records it.

This page fixes how the stage 9 comparison is run. It is committed before any model run. Nothing here changes after the freezing commit; a change would start a new comparison. Items marked `OWNER TO CONFIRM` are proposals until that commit.

## Rules

No run before this file is committed. Nothing here changes after that commit; a change starts a new comparison. Paid runs need the owner's written authorisation. Without it, the comparison is recorded as not run, with what the owner must supply. No claim follows from a comparison that was not run.

Culm calls no model. The harness drives the model.

## Freeze

- This commit is a draft.
- The protocol is frozen by the later commit that writes in the owner's Task 7 rulings on model and count. That commit's hash is the protocol's identity.
- Culm's format text is bound at run time by the sha256 of the `describeSurface` output. The harness records it with each run.

## Arms

Three arms, the same prompts and the same model:

1. **Culm:** the model writes ops into a surface.
2. **A2UI:** the model writes A2UI messages, drawn by A2UI's reference web renderer. A2UI v1.0, basic catalog. Which web renderer is "the reference" is not confirmed: the README names none (Lit `@a2ui/lit`, Angular and React exist). Task 16 names the renderer it uses and records why.
3. **json-render:** the model writes a json-render spec (SpecStream), drawn by `<Renderer spec registry />` from `@json-render/core` 0.23.2 and its React renderer.

## Model, gateway and settings (`OWNER TO CONFIRM`)

Proposal: the build comparison's model and gateway, copied from `docs/agent-comparison/parameters.md`.

- Model: `openai/gpt-6.1-terra`.
- Gateway: the Vercel AI Gateway at `https://ai-gateway.vercel.sh/v1`.
- Key: read from the environment variable `AI_GATEWAY_API_KEY`, never written to a file.
- The same model, gateway and settings are used for all three arms.
- Settings beyond these (temperature and the like) are not fixed by `parameters.md`, which names none. The owner supplies them at Task 7, or the gateway defaults stand and the records say so.

## Prompts

One brief per recorded surface from Task 1, six in all: `form`, `list`, `cards`, `settings`, `summary`, `wizard`. The brief text is the same for every arm. Each arm adds only its own format text.

Each arm's format text:

- **Culm:** the `describeSurface` output for the Culm arm profile (see "Components each arm may use"). The harness records its sha256 with every run. The text is capped at 6,000 characters (ruling 16).
- **A2UI:** the text A2UI publishes for models, quoted with its source. The spike record (`docs/spikes/stage-9.md`) read the specification, the schemas and the basic catalog, but did not record a prompt or guide that A2UI publishes for models: **not confirmed**. The arm's prompt text is therefore an open input. Task 16 reads the project's own published guidance for model authors, quotes it with its source and commit, and writes that quotation into the run record. Nothing is invented in its place.
- **json-render:** the text `catalog.prompt()` writes from the catalogue (`README.md` at commit `877b09d748b41ba6f4d6f34927e3ddf156cb3372`). The generated text for this comparison's catalogue is not yet produced: Task 16 generates it, quotes it with its source, and records its sha256. If the project also publishes fixed model-facing text, Task 16 quotes that too.

## Components each arm may use (`OWNER TO CONFIRM`)

These decide what each arm can build and what its prompt says, so they are fixed here as proposals:

- **Culm:** the surface test kit's every-kind profile: the kinds and blocks of `registry()` in `packages/surface/__tests__/kit.ts`, as in Task 10's widest profile.
- **json-render:** a catalogue whose components mirror the same kinds as closely as json-render's own component model allows. It is listed in the harness before any run and hashed with the protocol.
- **A2UI:** the basic catalogue, 18 components.

## Widths (`OWNER TO CONFIRM`)

The widths a surface draws at, as in Task 4: desktop 1200, tablet 800, phone 390 px. They apply identically to all three arms. `off-screen`/`overflow` run at all three. `tap-target` runs at 390 only.

## Runs (`OWNER TO CONFIRM`)

- 6 surfaces × 3 arms × 5 runs = 90 runs.
- Plus 1 pilot per arm, 3 records marked `pilot`, not counted in any result. The pilot checks that each arm's harness works.
- One generation, then at most one repair turn per run.
- Each run is a fresh start. No run sees another run's output or history.
- Results are rates over the runs, per arm and per surface.

## Measured

| What                                | How it is read                                                                                             |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Output tokens per surface           | From the provider's usage for the generation turn and the repair turn, counted separately and summed.      |
| Time to first paint                 | The first DOM change in the renderer after the request starts.                                             |
| Time to complete                    | From the request start to the last DOM change of the final render, after the repair turn if there was one. |
| Refused or invalid renders          | A render that throws, or that the arm's renderer or validator refuses, counted per run.                    |
| Defects left after one repair round | The neutral defects (below) still present after the repair turn.                                           |
| Bytes shipped                       | The renderer's script for each arm, raw and Brotli.                                                        |

## Defects

One neutral definition for every arm. A defect is:

- a render that throws or is refused; and
- each check in Task 4's `PROVED`, run by a generic DOM probe in the harness on the arm's rendered DOM.

`measureNodes` needs `[data-id]` and `runChecks` needs a Culm document, so neither can see the other arms. The generic probe covers every element under the renderer's root:

- `off-screen`/`overflow`: an element past its container's box, at 1200, 800 and 390 px.
- `tap-target`: an `a`, `button` or `input` under 44 × 44 px at 390 px (phone).

The probe runs on the Culm arm too, so all three arms are scored by one probe.

Task 4 found `PROVED` to be `off-screen`, `overflow` and `tap-target`. `h-scroll` is left out: in a surface it only repeats `off-screen`, because `.s-site` clips. The defect set follows the owner's Task 7 ruling on checks. If `PROVED` is empty, or checks are not built, defects mean refused or invalid renders only, for every arm (ruling 15).

## Repair round

One turn. Each arm receives its own validator errors and the neutral findings. No second repair turn.

## Advantage

Ruling 15's text, verbatim:

Culm has fewer defects left after repair than both other arms, and uses at most 1.2 times the output tokens of the leaner one. If checks are not built, "defects" means refused or invalid renders for every arm.

How the terms are read (`OWNER TO CONFIRM`; these are proposed readings of ruling 15, which the owner confirms at Task 7, and the ruling's text is unchanged):

- Output tokens: generation plus repair, summed per run, then the mean over a surface's runs, then averaged over the six surfaces.
- Fewer defects: a lower mean number of defects left per run after repair, averaged the same way. The share of runs with at least one defect is also reported.

## Open inputs

- Model, gateway, settings and run count: `OWNER TO CONFIRM` at Task 7.
- The defect set: follows the owner's Task 7 ruling on checks.
- A2UI's published text for models: not confirmed; Task 16 supplies it.
- json-render's generated prompt text: produced and recorded by Task 16.
- A2UI's reference web renderer: not confirmed; Task 16 names it.
- Components each arm may use (Culm profile, json-render catalogue, A2UI basic catalogue): `OWNER TO CONFIRM`.
- Widths 1200, 800 and 390, and `tap-target` at 390 only: `OWNER TO CONFIRM`.
- How ruling 15's "output tokens" and "fewer defects" are read: `OWNER TO CONFIRM`.
