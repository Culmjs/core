# Build comparison rerun: protocol

**Status: FROZEN.** The owner gave written leave on 2026-12-05 ("all three" paid runs). The commit that froze this file is the protocol's identity. Nothing here changes after it; a change would start a new comparison.

This is the rerun roadmap ruling 22 asks for: the stage 5 build comparison (`docs/comparison/stage-5.md`), repeated on today's `main`, judged by ruling 24.

## What is fixed

- Tasks, arms, runs and limit are stage 5's: the 12 tasks `build-01` to `build-06` and `edit-01` to `edit-06` (`docs/agent-comparison/tasks`, restored from the tag `culm-stage-2`), arms `culm` and `coding`, runs 1 to 3 each, 15 minutes per run: 72 counted runs.
- Driver: Codex CLI as installed (0.172.0), model `openai/gpt-6.1-terra` through the Vercel AI Gateway. The harness is `packages-private/agent-compare` (git-ignored), with the acceptance checks of `checks.ts` unchanged.
- Cached tokens are priced as billed. The prices used are the gateway's published prices for the model on the day of the run, recorded in the result.

## What differs from stage 5, and why the result is not stage 5's rerun in every respect

- The harness no longer packs `@culmjs/starter` (removed). The Culm arm starts from `culm init`, which now writes the blank site, reduced as `parameters.md` says. The edit tasks start from `fixtures/culm/site-a|b`, as before.
- The code under test is `main` at the commit named in the result, not stage 5.
- The driver is 0.172.0 (stage 5: 0.171.0).

## Favourable (ruling 24, all four)

Culm favoured only if, over the 72 counted runs:

1. accepted runs for `culm` are at least those for `coding`;
2. changes outside the request: zero for `culm`;
3. total token cost for `culm` is lower than for `coding` at the prices above;
4. total wall time for `culm` is lower than for `coding`.

Any one failing: not favourable. The result states each of the four, and the task set, model and run count beside them.
