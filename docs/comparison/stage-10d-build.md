# Build comparison rerun, 2026-12-05

> **Second attempt, on a fresh install of `main` (`0a7425e`): no result.** All 36 Culm runs were refused at the first tool call ("It has a field this version does not know: `siteName`, `showButton`, `note`") and none was accepted; the 36 coding runs were accepted as before. Cause: the harness's Culm arm starts every run from `reduceStarter` and, for the edit tasks, from `fixtures/culm/site-a|b`, both written for the removed starter package (blocks such as `hero` and `text-section`, and a header and footer shaped `{ block, siteName, showButton }`). `main` does not read that shape, so the start state is invalid. The task rules in `arms/culm.ts` also name starter-block settings (`contacthero.title`, `footer.note`). Records: `packages-private/agent-compare/out-10d-main/` (not a measurement of Culm). This is the fixture work roadmap ruling 22 asked for before the rerun; it has not been done, so the build comparison has **no valid result on `main`**.

> **Correction, 2026-12-05.** The Culm packages used by this run were not `main` at `79ddca0`. The harness reuses a cached install (`/private/var/tmp/culm-ac/_deps`, built 2026-11-28 at about `eea4521`) and does not repack it when the cache exists. That build has no Stage 7a to 10 work (no `llms`, no `toolsOnGuard`) and still contains the removed starter package. This result is for that older build and says nothing about `main`; it is to be rerun on a fresh install of `main`.

**Run.** Protocol `docs/comparison/stage-10d-build-protocol.md`, frozen at `79ddca0`. The owner gave written leave on 2026-12-05. 12 tasks (`build-01` to `build-06`, `edit-01` to `edit-06`), arms `culm` and `coding`, runs 1 to 3 each, 15 minutes per run: 72 counted runs. Driver `codex-cli 0.172.0`, model `openai/gpt-6.1-terra` through the Vercel AI Gateway. Code under test: the Culm packages as cached on 2026-11-28 (about `eea4521`), see the correction above. Records, logs, screenshots and the report: `packages-private/agent-compare/out-10d/` (git-ignored). Every run completed.

**Verdict, as ruling 24 defines it: not favourable.** Three of the four criteria hold. The criterion "zero changes outside the request" fails for Culm, for one reason, described below.

| ruling 24 criterion               | culm      | coding    | holds? |
| --------------------------------- | --------- | --------- | ------ |
| accepted runs at least equal      | 36 of 36  | 36 of 36  | yes    |
| runs with changes outside request | 9 of 36   | 0 of 36   | **no** |
| total token cost, as billed       | $1.163    | $1.511    | yes    |
| total wall time                   | 1,200.2 s | 2,185.0 s | yes    |

- **Tokens.** Culm: 5,769,740 input (5,141,851 cached), 55,563 output. Coding: 3,395,275 input (2,810,658 cached), 157,204 output. Cost uses the rate card of `docs/comparison/README.md`: $1 per million fresh input, $0.05 cached, $5 output, cached tokens priced as billed. If every input token were priced as fresh, Culm would cost $6.05 and coding $4.18, so Culm's cost advantage depends on prompt caching.
- **Wall time.** Culm 1,200.2 s against 2,185.0 s: 45% less.
- **Output tokens.** Culm wrote 0.35 times the coding arm's.

## The criterion that fails

The 9 flagged runs are `edit-02`, `edit-03` and `edit-05`, runs 1 to 3 of each. All 9 report the same single change: `site.json :: centreMaxWidth`. The starting sites (`fixtures/culm/site-a|b`) do not set it, and the finished `site.json` has `"centreMaxWidth": true`. The setting appears nowhere in the agents' logs, so the agents did not write it; the Culm tool did, as a side effect of a write. The other three edit tasks (`edit-01`, `edit-04`, `edit-06`) and all six build tasks do not trigger it. Ruling 24 counts it as a change outside the request, and so does this record. Whether the tool should write it is a product question, not decided here.

## Limits

- One model, one driver version, 3 runs per task per arm, 12 tasks.
- The Culm arm starts from `culm init`'s blank site; stage 5 started from the removed starter. The coding arm is a React 19, Vite, Tailwind and react-router project, not Astro.
- Stage 5 (2026-11-27) used `codex-cli 0.171.0` and the starter. Its figures are not comparable run for run.
- `deps.ts` of the harness was changed to stop packing the removed `@culmjs/starter`; nothing else in the harness or the checks changed (`checks.ts` is the same file, hashed in every record).
