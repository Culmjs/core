# Release checklist

Run the standing evaluation before each minor release, and the tests CI skips before every beta. Check the npm tags after every beta release.

## Before a beta

CI has only Chrome's headless shell, which keeps no page for Back, so it skips three tests that Back shows nothing of a visitor who signed out. Run them with a full Chrome or Chromium, by its path, and see that none is skipped:

`CULM_CHROME=<path> node --conditions=@culmjs/source --import tsx --test --test-name-pattern="back:" packages/tools/__browser__/nav.spec.ts`

## After publishing a beta to npm

While Culm has no stable release, keep `latest` and `beta` together. The release workflow sets `latest` on the `culmjs` launcher, but publishes the four scoped packages under `beta`. An untagged install can then pick a package that requires a different version of `@culmjs/core`.

1. Wait for all five packages to publish. From the release checkout, run `npm view @culmjs/core dist-tags` and repeat for `@culmjs/tools`, `@culmjs/surface` and `@culmjs/webmcp`. Stop if any `beta` differs from the release version, a newer release is out, or a stable line exists.
2. As an npm maintainer, replace `VERSION` in `npm dist-tag add @culmjs/core@VERSION latest` with the exact version you verified. Run it for `core`, then repeat for `tools`, `surface` and `webmcp`, keeping the `@culmjs/` scope. Stop if a command fails.
3. Check all four sets of tags again. In a fresh temporary folder, run `npm init -y`, then `npm install --ignore-scripts @culmjs/core @culmjs/webmcp`. Check with `npm ls @culmjs/core @culmjs/webmcp` that both resolved to the release version.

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
