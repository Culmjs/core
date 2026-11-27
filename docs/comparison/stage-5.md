# Agent comparison at the end of stage 5

**Status: NOT RUN IN THIS RECORD.** The paid comparison run was not started. The owner had not yet authorised it. This file records what was checked, what the run needs, the exact commands, and an empty table. It holds no result and no estimate. The controller runs the comparison after this commit, and a follow-up commit fills the table in.

Nothing here is a stage 2 figure presented as new. The stage 2d figures in the right-hand column are quoted from `docs/agent-comparison/report.md` at the tag `culm-stage-2` and are marked as such.

## What is compared

The owner has dropped the EvoScholar arm: the comparison is Culm against the coding agent only (the Astro comparison). The arms are `culm,coding`. The 12 tasks, the three runs per task per arm and the 15 minute limit are those of stage 2d: 12 tasks x 2 arms x 3 runs = 72 counted runs.

| What             | Value                                                                                                                    |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Tasks            | `build-01` to `build-06`, `edit-01` to `edit-06` (`docs/agent-comparison/tasks/`)                                        |
| Arms             | `culm`, `coding`                                                                                                         |
| Runs             | 3 per task per arm (`--n 1,2,3`)                                                                                         |
| Time limit       | 15 minutes per run                                                                                                       |
| Driver           | Codex CLI, headless (`codex exec --json`); stage 2d used 0.170.0, the one installed here is 0.171.0 (see "Inputs" below) |
| Model            | `openai/gpt-6.1-terra` through the Vercel AI Gateway (as in stage 2d)                                                    |
| Culm arm profile | `culm mcp`, the default of today: JSON authoring (see "The profile" below)                                               |
| Output folder    | `packages-private/agent-compare/out-stage-5/`, so the stage 2 records in `out/` stay                                     |

## Inputs: checked against the frozen commits

Checked on 2026-11-27 from `core/` on the branch `stage-5` at `8a699b8`.

- **Task files, `parameters.md`, `checks.md`: byte-identical to the frozen commits.** Every one of the 15 files under `docs/agent-comparison/` (the 12 tasks, `starting-sites.md`, `parameters.md`, `checks.md`) has the same git blob at `c211439` (the last of the four frozen commits `e8f9840`, `797732d`, `b14f148`, `c211439`), at the tag `culm-stage-2`, and at the head of the `stage-2` and `stage-3` branches. The task files have no change between `e8f9840` and `c211439` (`git diff e8f9840 c211439 -- docs/agent-comparison/tasks` is empty). `checks.md` changed once after `e8f9840` (`797732d`) and `parameters.md` twice (`b14f148`, `c211439`), as the stage 2d record says.
- **Checks script: unchanged.** `packages-private/agent-compare/checks.ts` has SHA-256 `b5cd5f2b73f557b75cbdda3db48c3e1377fa26587e2246fcf7e6389452b300ef`, the hash recorded in `docs/stage-2d-exit.md` and carried by the stage 2 records.
- **DIFFERENCE 1: the task documents are not on this branch.** `docs/agent-comparison/` exists on `stage-2`, `stage-3` and the tag `culm-stage-2`, and not on `stage-5` or `main`. The harness reads the tasks from `docs/agent-comparison/tasks` (`checks.ts`, `TASKS`). Before the run they must be put back, for example `git checkout culm-stage-2 -- docs/agent-comparison/checks.md docs/agent-comparison/parameters.md docs/agent-comparison/tasks`, and then they are the frozen bytes listed above.
- **DIFFERENCE 2: the driver version.** The Codex CLI installed is 0.171.0; stage 2d used 0.170.0. The report must state it.
- **DIFFERENCE 3: the rest of the harness is not provably frozen.** The harness folder is git-ignored. Its `run.ts`, `codex.ts`, `report.ts`, `records.ts`, `metrics.ts`, `judge.ts`, `baseline.ts` and `references.ts` carry a modification date of 2026-11-22, after the stage 2d record (2026-11-21), because of the stage 3 comparisons. Only `checks.ts` (the acceptance checks) is pinned by a hash. `arms/*.ts`, `deps.ts` and `evo-client.ts` date from 2026-11-21.
- **DIFFERENCE 4: the Culm arm does not follow the commit by itself.** The arm runs the `culm` that is installed in the harness's cached dependency folder (`_deps` in its work area), packed on 2026-11-22. That copy has no `packages/` folder of `@culmjs/tools`, so it is not stage 5. The harness says to delete that folder to rebuild it after a change to the packages. The folder is read-only; it must be removed (`chmod -R u+w` first) so that `ensureDeps()` packs this commit. This is the only change to the harness the plan allows ("point the culm arm at this commit"); it was not made in this record, because no run was started.

## What the run needs

| Needed                                              | State on 2026-11-27                                                                                                                                                                                       |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AI_GATEWAY_API_KEY`                                | Not in the shell environment of this session. The harness (`codex.ts`, `gatewayKey()`) falls back to the owner's agent env file, which holds a line for it; the key was not printed or copied. Available. |
| The owner's authorisation of the paid run           | **Not given at the time of this record.** The run is not started until it is.                                                                                                                             |
| The EvoScholar MCP instance at `localhost:3200/mcp` | Not needed: the owner dropped the EvoScholar arm. (For the record, nothing listens on port 3200 here.)                                                                                                    |
| Frozen task documents on disk                       | Put back from `culm-stage-2` (DIFFERENCE 1).                                                                                                                                                              |
| A rebuilt `_deps`                                   | Delete the harness's cached `_deps` folder (DIFFERENCE 4).                                                                                                                                                |
| A Chrome for the measure step                       | `CULM_CHROME` or a system Chrome, as in stage 2d.                                                                                                                                                         |

## The profile

Since stage 2d the default of `culm mcp` changed from the low-level tools to JSON authoring. The culm arm starts `culm mcp` with no flag (`arms/culm.ts`), so it runs on today's default, which is what an agent gets.

- **Stage 2d surface:** nine tools: `describe`, `read`, `catalogue`, `plan`, `apply`, `measure`, `diff`, `restore`, `build`.
- **Today's default:** six tools: `describe`, `write` (ordered JSON `ops`), `find`, `measure`, `build`, `render`. On a folder site it also offers `add_package` (stage 5), which can ask for a package and cannot approve one.
- **`culm mcp --full`** gives the low-level tools again, plus `add_package`. It is closer to 2d but is not the 2d surface: the catalogue text, the operations (live data, grants, packages and the stage 3 additions), the guide and the replies have changed since.

So a difference between this table and the stage 2d table cannot be put down to Culm's engine alone: the tool surface changed too. If the owner wants the 2d tool names, the arm's `args` change from `['mcp']` to `['mcp', '--full']` (`arms/culm.ts`, line 188); that is a second series, not a replacement.

## Commands (for the controller or the owner)

Run from `core/`. The plan writes `T packages-private/agent-compare/run.ts ...`; the harness scripts are programs, not tests, so they are started with `node` as below, and `run.ts` insists on `TSX_DISABLE_CACHE=1`.

```sh
# 1. frozen documents back on disk (DIFFERENCE 1) and a fresh Culm install for the arm (DIFFERENCE 4)
git checkout culm-stage-2 -- docs/agent-comparison/checks.md docs/agent-comparison/parameters.md docs/agent-comparison/tasks
chmod -R u+w "$DEPS" && rm -rf "$DEPS"   # DEPS: the harness's cached dependency folder (see DIFFERENCE 4)

# 2. the run: 12 tasks, culm and coding, runs 1 to 3, 15 minutes each
TSX_DISABLE_CACHE=1 node --conditions=@culmjs/source --import tsx packages-private/agent-compare/run.ts \
  --tasks build-01,build-02,build-03,build-04,build-05,build-06,edit-01,edit-02,edit-03,edit-04,edit-05,edit-06 \
  --arms culm,coding --n 1,2,3 --limit-min 15 --out packages-private/agent-compare/out-stage-5

# 3. the report
TSX_DISABLE_CACHE=1 node --conditions=@culmjs/source --import tsx packages-private/agent-compare/report.ts \
  --out packages-private/agent-compare/out-stage-5
```

The usage line of `run.ts` is `--tasks <ids> --arms culm,evoscholar,coding --n 1,2,3 --limit-min <minutes> [--runs-dir dir] [--pilot] [--out dir]`; `evoscholar` is simply not named.

## Results

**None yet.** Every cell is empty on purpose. The follow-up commit fills them from `out-stage-5/` and states the result whichever way it comes out.

| arm    | runs | completed | accepted | outside the request | repair rounds | tokens in | tokens out | wall s |
| ------ | ---- | --------- | -------- | ------------------- | ------------- | --------- | ---------- | ------ |
| culm   |      |           |          |                     |               |           |            |        |
| coding |      |           |          |                     |               |           |            |        |

Stage 2d, same 12 tasks, three runs, quoted from `docs/agent-comparison/report.md` at `culm-stage-2` (default tool surface of that time, Codex 0.170.0):

| arm    | runs | completed | accepted | outside the request | repair rounds | tokens in | tokens out | wall s |
| ------ | ---- | --------- | -------- | ------------------- | ------------- | --------- | ---------- | ------ |
| culm   | 36   | 36        | 36       | 0                   | 11            | 5,969,874 | 49,461     | 1119   |
| coding | 36   | 36        | 36       | 0                   | 0             | 3,496,716 | 166,622    | 2322   |

## What the table will not answer

- The stage 2d owner verdict was about how the sites look, judged on blind screenshots: "the coding agent is more vibrant". The checks see strings, horizontal scroll and console errors; they cannot see order, colour or a menu. This table does not answer the question the owner's gate asks (Culm's sites at least as good as the coding agent's on most tasks of a blind re-test). That needs the owner's judgement of screenshots again.
- Counts of accepted runs were equal in stage 2d (36 of 36 each). A table with equal counts shows no difference in acceptance and says nothing about quality.
- The 12 tasks do not use live data, islands, navigation or packages. This comparison cannot show anything about the stage 5 features; their evidence is in `docs/stage-5-exit.md`.
- The stage 2d limits (the report's list: Codex as the driver, cached tokens counted in "tokens in", the repair-round counter missing interpreter writes, and the rest) apply again.
