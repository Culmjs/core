> Recorded on the `@culmjs/starter` package, which has since been removed; the comparison cannot be rerun.

# Agent comparison at the end of stage 5

**Status: RUN on 2026-11-27, 72 runs, measured results below.** The owner authorised the paid run and the controller ran it at `87d824e` with the command under "Commands". This file records what was checked before the run, what the run needed, the commands as run, the measured table and what the table does not answer. The result is stated as it came out; it is not a verdict on how the sites look.

Nothing here is a stage 2 figure presented as new. The stage 2d figures (the second table under "Results") are quoted from `docs/agent-comparison/report.md` at the tag `culm-stage-2` and are marked as such.

## What is compared

The owner has dropped the EvoScholar arm: the comparison is Culm against the coding agent only. The `coding` arm is Codex editing a React 19, Vite, Tailwind and react-router project (`packages-private/agent-compare/template`); it is **not Astro**, and this is **not the benchmark on the comparison page** (`docs/comparison/README.md`: Astro 7.4.13, four blank-page briefs, four minutes, compact Culm tools). Its token figures cannot be compared with that page's. The arms are `culm,coding`. The 12 tasks, the three runs per task per arm and the 15 minute limit are those of stage 2d: 12 tasks x 2 arms x 3 runs = 72 counted runs.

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

Checked on 2026-11-27 from `core/` on the branch `stage-5` at `8a699b8`, before the run. The run itself was made at `87d824e`; `checks.ts` still has the SHA-256 below (all 72 records carry `b5cd5f2b73f5...`), and the 72 records name the driver `codex-cli 0.171.0` and the model `openai/gpt-6.1-terra`.

- **Task files, `parameters.md`, `checks.md`: byte-identical to the frozen commits.** Every one of the 15 files under `docs/agent-comparison/` (the 12 tasks, `starting-sites.md`, `parameters.md`, `checks.md`) has the same git blob at `c211439` (the last of the four frozen commits `e8f9840`, `797732d`, `b14f148`, `c211439`), at the tag `culm-stage-2`, and at the head of the `stage-2` and `stage-3` branches. The task files have no change between `e8f9840` and `c211439` (`git diff e8f9840 c211439 -- docs/agent-comparison/tasks` is empty). `checks.md` changed once after `e8f9840` (`797732d`) and `parameters.md` twice (`b14f148`, `c211439`), as the stage 2d record says.
- **Checks script: unchanged.** `packages-private/agent-compare/checks.ts` has SHA-256 `b5cd5f2b73f557b75cbdda3db48c3e1377fa26587e2246fcf7e6389452b300ef`, the hash recorded in `docs/stage-2d-exit.md` and carried by the stage 2 records.
- **DIFFERENCE 1: the task documents are not on this branch.** `docs/agent-comparison/` exists on `stage-2`, `stage-3` and the tag `culm-stage-2`, and not on `stage-5` or `main`. The harness reads the tasks from `docs/agent-comparison/tasks` (`checks.ts`, `TASKS`). Before the run they had to be put back, for example `git checkout culm-stage-2 -- docs/agent-comparison/checks.md docs/agent-comparison/parameters.md docs/agent-comparison/tasks`, and then they are the frozen bytes listed above. **Done for the run:** the documents were restored from the tag `culm-stage-2` into `docs/agent-comparison/`. They are untracked and are not committed.
- **DIFFERENCE 2: the driver version.** The Codex CLI installed is 0.171.0; stage 2d used 0.170.0. The report states it: all 72 records say `codex-cli 0.171.0`.
- **DIFFERENCE 3: the rest of the harness is not provably frozen.** The harness folder is git-ignored. Its `run.ts`, `codex.ts`, `report.ts`, `records.ts`, `metrics.ts`, `judge.ts`, `baseline.ts` and `references.ts` carry a modification date of 2026-11-22, after the stage 2d record (2026-11-21), because of the stage 3 comparisons. Only `checks.ts` (the acceptance checks) is pinned by a hash. `arms/*.ts`, `deps.ts` and `evo-client.ts` date from 2026-11-21.
- **DIFFERENCE 4: the Culm arm does not follow the commit by itself.** The arm runs the `culm` that is installed in the harness's cached dependency folder (`_deps` in its work area), packed on 2026-11-22. That copy has no `packages/` folder of `@culmjs/tools`, so it is not stage 5. The harness says to delete that folder to rebuild it after a change to the packages. The folder is read-only; it must be removed (`chmod -R u+w` first) so that `ensureDeps()` packs this commit. This is the only change to the harness the plan allows ("point the culm arm at this commit"). **Done for the run:** the cached `_deps` was deleted, so the Culm arm repacked stage 5.

## What the run needed

| Needed                                              | State on 2026-11-27                                                                                                                                                                                       |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AI_GATEWAY_API_KEY`                                | Not in the shell environment of this session. The harness (`codex.ts`, `gatewayKey()`) falls back to the owner's agent env file, which holds a line for it; the key was not printed or copied. Available. |
| The owner's authorisation of the paid run           | **Given.** The run was made on 2026-11-27.                                                                                                                                                                |
| The EvoScholar MCP instance at `localhost:3200/mcp` | Not needed: the owner dropped the EvoScholar arm. (For the record, nothing listens on port 3200 here.)                                                                                                    |
| Frozen task documents on disk                       | Put back from `culm-stage-2`, untracked, not committed (DIFFERENCE 1).                                                                                                                                    |
| A rebuilt `_deps`                                   | The harness's cached `_deps` folder was deleted and repacked (DIFFERENCE 4).                                                                                                                              |
| A Chrome for the measure step                       | `CULM_CHROME` or a system Chrome, as in stage 2d.                                                                                                                                                         |

## The profile

Since stage 2d the default of `culm mcp` changed from the low-level tools to JSON authoring. The culm arm starts `culm mcp` with no flag (`arms/culm.ts`), so it runs on today's default, which is what an agent gets.

- **Stage 2d surface:** nine tools: `describe`, `read`, `catalogue`, `plan`, `apply`, `measure`, `diff`, `restore`, `build`.
- **Today's default:** six tools: `describe`, `write` (ordered JSON `ops`), `find`, `measure`, `build`, `render`. On a folder site it also offers `add_package` (stage 5), which can ask for a package and cannot approve one.
- **`culm mcp --full`** gives the low-level tools again, plus `add_package`. It is closer to 2d but is not the 2d surface: the catalogue text, the operations (live data, grants, packages and the stage 3 additions), the guide and the replies have changed since.

So a difference between this table and the stage 2d table cannot be put down to Culm's engine alone: the tool surface changed too. If the owner wants the 2d tool names, the arm's `args` change from `['mcp']` to `['mcp', '--full']` (`arms/culm.ts`, line 188); that is a second series, not a replacement.

## Commands (as run, and to repeat)

Run from `core/`. The plan writes `T packages-private/agent-compare/run.ts ...`; the harness scripts are programs, not tests, so they are started with `node` as below, and `run.ts` insists on `TSX_DISABLE_CACHE=1`.

```sh
# 1. frozen documents back on disk (DIFFERENCE 1) and a fresh Culm install for the arm (DIFFERENCE 4)
git checkout culm-stage-2 -- docs/agent-comparison/checks.md docs/agent-comparison/parameters.md docs/agent-comparison/tasks
chmod -R u+w "$DEPS" && rm -rf "$DEPS"   # DEPS: the harness's cached dependency folder (see DIFFERENCE 4)

# 2. the run: 12 tasks, culm and coding, runs 1 to 3, 15 minutes each
#    (as run: TSX_DISABLE_CACHE=1 npm_config_cache=/tmp/npmc-copy node ...)
TSX_DISABLE_CACHE=1 node --conditions=@culmjs/source --import tsx packages-private/agent-compare/run.ts \
  --tasks build-01,build-02,build-03,build-04,build-05,build-06,edit-01,edit-02,edit-03,edit-04,edit-05,edit-06 \
  --arms culm,coding --n 1,2,3 --limit-min 15 --out packages-private/agent-compare/out-stage-5

# 3. the report
TSX_DISABLE_CACHE=1 node --conditions=@culmjs/source --import tsx packages-private/agent-compare/report.ts \
  --out packages-private/agent-compare/out-stage-5
```

The usage line of `run.ts` is `--tasks <ids> --arms culm,evoscholar,coding --n 1,2,3 --limit-min <minutes> [--runs-dir dir] [--pilot] [--out dir]`; `evoscholar` is simply not named.

## Results

Stage 5, measured on 2026-11-27, 12 tasks x 3 runs per arm, code at `87d824e`, `codex-cli 0.171.0`, `openai/gpt-6.1-terra`. Totals computed from the 72 records in `out-stage-5/records/` (the artifacts are in the git-ignored `packages-private/agent-compare/out-stage-5/`):

| arm    | runs | completed | accepted | outside the request | repair rounds | tokens in | tokens out | wall s |
| ------ | ---- | --------- | -------- | ------------------- | ------------- | --------- | ---------- | ------ |
| culm   | 36   | 36        | 36       | 10 (in 9 runs)      | 0             | 7,234,197 | 53,741     | 1392   |
| coding | 36   | 36        | 36       | 0                   | 0             | 3,346,384 | 180,141    | 2230   |

Stage 2d, same 12 tasks, three runs, quoted from `docs/agent-comparison/report.md` at `culm-stage-2` (default tool surface of that time, Codex 0.170.0):

| arm    | runs | completed | accepted | outside the request | repair rounds | tokens in | tokens out | wall s |
| ------ | ---- | --------- | -------- | ------------------- | ------------- | --------- | ---------- | ------ |
| culm   | 36   | 36        | 36       | 0                   | 11            | 5,969,874 | 49,461     | 1119   |
| coding | 36   | 36        | 36       | 0                   | 0             | 3,496,716 | 166,622    | 2322   |

## How to read it

- **Acceptance is equal** (36 of 36 each). That shows no difference in acceptance and nothing more.
- The Culm arm used about 2.2 times the input tokens (7.23M against 3.35M, cached tokens counted as in 2d) and about 0.3 times the output tokens (53.7k against 180.1k), and was faster in total wall time (1,392 s against 2,230 s).
- **Against stage 2d**, Culm input tokens rose from 5.97M to 7.23M and repair rounds fell from 11 to 0. These are different profiles of the tool surface (see "The profile") and a different run, not a like-for-like trend. Do not read them as Culm getting better or worse.
- **The "outside the request" column is not comparable with 2d**, because the tool surface changed (see "The profile"). Stage 2d's Culm arm used `plan`/`apply`; this arm uses `write`/`find`/`measure`.

## Items outside the request

Ten items in nine runs, all in the Culm arm:

- `site.json :: centreMaxWidth` in `edit-02.culm.1` to `.3`, `edit-03.culm.1` to `.3` and `edit-05.culm.1` to `.3` (9 runs).
- `cta.png :: +` in `edit-05.culm.3`. **This item was not investigated.**

**Cause of the `centreMaxWidth` items** (investigated by a read-only replay of the logged `write` calls against the starting site, at `87d824e` and at the stage 5 base `f9090f2`; the replay scripts are in `/tmp/ceninv` and are not committed). It is not a stage 5 regression and not the agent's doing:

- The Culm JSON `write` tool sets `centreMaxWidth: true` on the site on purpose when a write inserts a block, adds a page or sets a theme (`packages/tools/src/jsx/write.ts`, lines 584 to 588, `buildWrite`). It came with commit `8028919` "Ship checked JSON authoring for static sites" (2026-11-23), an ancestor of the stage 5 base, first tagged `culm-stage-3c`. `write.spec.ts` has a test for it ("write turns on centreMaxWidth").
- `culm init` writes a starter `site.json` that already has the key. The harness's Culm arm replaces `site.json` with its own fixtures (`packages-private/agent-compare/fixtures/culm/site-a/site.json` and `site-b/site.json`), which lack the key, so the first such write flips it from unset to true.
- Stage 2d's Culm arm used `plan`/`apply` (`insertBlock`, `addPage`, `setLook`), which never go through `buildWrite`, so it showed 0.
- The change is silent (the tool reply does not mention it) and site-wide. The fixture pages contain no `maxWidth`, so no layout changed here.

**Smallest harness fix, not applied** (the owner decides whether to rerun): add `"centreMaxWidth": true` to the two Culm fixtures so they match `culm init`. **Owner design question:** should `buildWrite` turn the site flag on silently, only when the written tree has a `maxWidth`, or report it in the reply?

## Per task

`tokens in / out` are summed over the three runs; `wall s` and `wait s` likewise. This is the `report.ts` output as saved.

| task     | arm    | runs | completed | accepted | outside | repair rounds | tokens in / out | wall s | wait s |
| -------- | ------ | ---- | --------- | -------- | ------- | ------------- | --------------- | ------ | ------ |
| build-01 | coding | 3    | 3         | 3        | 0       | 0             | 383229 / 24856  | 295    | 0      |
| build-01 | culm   | 3    | 3         | 3        | 0       | 0             | 827092 / 7531   | 154    | 0      |
| build-02 | coding | 3    | 3         | 3        | 0       | 0             | 298990 / 23143  | 270    | 0      |
| build-02 | culm   | 3    | 3         | 3        | 0       | 0             | 725235 / 6134   | 185    | 0      |
| build-03 | coding | 3    | 3         | 3        | 0       | 0             | 386676 / 21253  | 266    | 0      |
| build-03 | culm   | 3    | 3         | 3        | 0       | 0             | 915572 / 7873   | 172    | 0      |
| build-04 | coding | 3    | 3         | 3        | 0       | 0             | 588465 / 35427  | 351    | 0      |
| build-04 | culm   | 3    | 3         | 3        | 0       | 0             | 692188 / 6663   | 162    | 0      |
| build-05 | coding | 3    | 3         | 3        | 0       | 0             | 397733 / 33031  | 407    | 0      |
| build-05 | culm   | 3    | 3         | 3        | 0       | 0             | 957544 / 8082   | 194    | 0      |
| build-06 | coding | 3    | 3         | 3        | 0       | 0             | 425413 / 33540  | 381    | 0      |
| build-06 | culm   | 3    | 3         | 3        | 0       | 0             | 823529 / 6628   | 133    | 0      |
| edit-01  | coding | 3    | 3         | 3        | 0       | 0             | 120313 / 956    | 36     | 0      |
| edit-01  | culm   | 3    | 3         | 3        | 0       | 0             | 225931 / 778    | 45     | 0      |
| edit-02  | coding | 3    | 3         | 3        | 0       | 0             | 156952 / 1371   | 50     | 0      |
| edit-02  | culm   | 3    | 3         | 3        | 3       | 0             | 402099 / 2161   | 78     | 0      |
| edit-03  | coding | 3    | 3         | 3        | 0       | 0             | 165464 / 2276   | 39     | 0      |
| edit-03  | culm   | 3    | 3         | 3        | 3       | 0             | 624316 / 4091   | 112    | 0      |
| edit-04  | coding | 3    | 3         | 3        | 0       | 0             | 133140 / 1347   | 28     | 0      |
| edit-04  | culm   | 3    | 3         | 3        | 0       | 0             | 228703 / 785    | 26     | 0      |
| edit-05  | coding | 3    | 3         | 3        | 0       | 0             | 191371 / 2139   | 74     | 0      |
| edit-05  | culm   | 3    | 3         | 3        | 4       | 0             | 580115 / 2249   | 86     | 0      |
| edit-06  | coding | 3    | 3         | 3        | 0       | 0             | 98638 / 802     | 32     | 0      |
| edit-06  | culm   | 3    | 3         | 3        | 0       | 0             | 231873 / 766    | 44     | 0      |

## What the table will not answer

- The stage 2d owner verdict was about how the sites look, judged on blind screenshots: "the coding agent is more vibrant". The checks see strings, horizontal scroll and console errors; they cannot see order, colour or a menu. This table does not answer the question the owner's gate asks (Culm's sites at least as good as the coding agent's on most tasks of a blind re-test). The owner's blind-screenshot judgement was **not repeated here**. The screenshots are in `packages-private/agent-compare/out-stage-5/shots/` if the owner wants to judge.
- Counts of accepted runs were equal in stage 2d and are equal again (36 of 36 each). A table with equal counts shows no difference in acceptance and says nothing about quality.
- The 12 tasks do not use live data, islands, navigation or packages. This comparison cannot show anything about the stage 5 features; their evidence is in `docs/stage-5-exit.md`.
- The stage 2d limits (the report's list: Codex as the driver, cached tokens counted in "tokens in", the repair-round counter missing interpreter writes, and the rest) apply again.
