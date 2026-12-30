# Release checklist

Run this before each minor release.

## Standing evaluation

1. Run the report. It makes no paid call:

   ```sh
   node --conditions=@culmjs/source --import tsx scripts/standing-eval.ts
   ```

   It writes `docs/evaluation/<date>.md`: for each of build, render and read, whether it ran this time (or why not), the latest recorded result, and whether the withdrawal rule removes its claim. Commit the report.

2. **The owner decides `--paid`.** Without it no harness is started; each measurement is recorded as not run with its cause. With it, a harness is started only if the gateway key is set in the environment; run it from the main session and with the owner's written leave. The read harness also refuses until its protocol is frozen.

3. Apply the withdrawal rule to the website.

## The withdrawal rule

Roadmap 10d, ruling 23, quoted:

> A claim is removed from the website when its measurement's latest run is unfavourable, or when its latest favourable run is more than two minor releases old.

- It is checked by reading two dates (the result's release and the current one). No inputs are tracked.
- It covers **comparative claims only** (Culm is better at something). It does not cover statements of capability (Culm does something), which rest on exit tests.
- "Favourable" is defined where each measurement is: ruling 24 for build, ruling 15 for render, part 10a for read.
- The report's "withdraw?" column says what the rule gives for each measurement. A "yes" matters only if a comparative claim for that measurement is published.

## Recording a Result by hand

The script does not append a Result, even after a clean paid run. After one, read the harness's own analysis and add an entry to `docs/evaluation/results.json`:

| Field         | Value                                                                  |
| ------------- | ---------------------------------------------------------------------- |
| `measurement` | `build`, `render` or `read`                                            |
| `date`        | the run's date, `YYYY-MM-DD`                                           |
| `release`     | the repository version when it ran (`major.minor.patch`)               |
| `favourable`  | `true` only if the measurement's own definition of favourable is met   |
| `report`      | path of the page that records the run, for example `docs/comparison/…` |
| `note`        | optional, for example why a result was not judged                      |

Where each harness writes its analysis (from `HARNESSES` in `scripts/standing-eval.ts`; the harnesses are git-ignored, under `packages-private/`):

| Measurement | Harness                                     | Output to analyse                                                                           |
| ----------- | ------------------------------------------- | ------------------------------------------------------------------------------------------- |
| build       | `packages-private/agent-compare/run.ts`     | cannot run: recorded on the removed starter (`docs/comparison/stage-5.md`, line 1)          |
| render      | `packages-private/render-compare-v2/run.ts` | `packages-private/render-compare-v2/out/runs/main`, read with that folder's `analyze.ts`    |
| read        | `packages-private/read-compare/run.ts`      | `packages-private/read-compare/records-<protocol id>`, read with that folder's `analyze.ts` |
