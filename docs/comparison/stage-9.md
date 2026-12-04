# Stage 9 comparison

**Status: RUN, 2026-12-04.** Protocol frozen at `c0fb633`. Model `openai/gpt-6.1-terra` through the Vercel AI Gateway, reasoning effort `low`, `max_tokens` 8000, provider `openai`. A smoke run, a 15-run pilot (5 per arm, held-out brief) and 270 main runs (6 briefs × 3 arms × 15) all completed; none failed to complete. Records and the analysis script are in the git-ignored `packages-private/render-compare/` (`out/runs/main`).

**Verdict: the Advantage does not hold, on either half.**

- **Defects:** Culm 17 runs with a defect left of 90, A2UI 5 of 90, json-render 2 of 90. The stratified exact test does not pass against either arm (p = 0.9999 and 1.000).
- **Tokens (code):** Culm uses 1.89× the code tokens of the leanest arm, A2UI (means 397.8 vs 210.0; json-render 553.8). The bootstrap 97.5th percentile is 1.988, against the 1.2× bound.
- **Time:** A2UI finished fastest. First paint is comparable. Culm used about 2× A2UI's time to complete and less than json-render's.
- **Renderer size:** Culm 4,315 B Brotli; A2UI 233,049 B; json-render 242,238 B.

## What drove the Culm defects

15 of Culm's 17 defective runs are one brief, `wizard` (15 of 15). In every one, the model put `"command":"back"` on a button. A surface button cannot carry a command, so the whole nested `add` was refused (`INVALID_NODE` and `POLICY_VIOLATION`), and every later line failed because its parent did not exist. Nothing on the page drew. The other two Culm defects are one run each in `cards` and `form`.

So the finding for Culm is a format-text gap, not a rendering weakness: `describeSurface` does not tell the model that a surface button takes no command, and a refused parent costs the whole subtree. Without `wizard`, Culm has 2 defective runs of 75, against A2UI's 5 of 75. That is not a result of the pre-registered test and is not a claim; the protocol is frozen and the verdict stands as recorded. A fix to the text would change the format hash and start a new comparison.

## Input, output and cost (main phase, 90 runs per arm)

From the provider's usage and its reported `cost` for each turn, summed over every turn including repair turns. Output is code tokens; reasoning tokens are counted separately.

| arm        | turns | input tokens | output (code) | reasoning | cost   | per run |
| ---------- | ----: | -----------: | ------------: | --------: | ------ | ------- |
| culm       |   123 |      138,554 |        35,798 |     4,511 | $0.348 | $0.0039 |
| a2ui       |   105 |      604,426 |        18,901 |     1,356 | $0.138 | $0.0015 |
| jsonrender |   110 |      686,282 |        49,843 |     4,890 | $0.321 | $0.0036 |

- Culm sends 4.4× fewer input tokens than A2UI (a 3,057-character format text against 23,054), but writes 1.9× the output, and the cost follows the output: input is billed far below output. The cost field is the gateway's; I did not verify its per-token prices.
- Per brief, Culm costs most on `wizard` ($0.0058 per run: the refused form and its repair turns) and `form` ($0.0049), and least on `summary` ($0.0024, against A2UI's $0.0009).
- The whole comparison, smoke and pilot included, cost about $0.85.

## Sensitivity and limits

- Prose and code-fence lines: no run in any arm had one (`non-op lines` is 0 for Culm; 1 json-render run in `cards`). Option (b) would not have changed the result.
- Reasoning tokens are reported beside code tokens in the table; the test uses code tokens, as frozen.
- One model, one prompt per arm, shared protocol. A2UI used its default Express prompt, json-render its `catalog.prompt()`. The Culm format text is 3,057 characters; the other two are about 23,000, which the token test does not count (output tokens only).
- The brief hashes in the frozen protocol are file-byte hashes; records carry the hash of the brief text. Both are checkable.
- The smoke record sits in the pilot folder and is not counted in the pilot's five runs for `culm`.

## Table

| brief    | arm        | runs | completed | runs with a defect left | same, non-op line refusals left out | non-op lines | refused or invalid renders | mean code tokens | mean reasoning tokens | mean first paint ms | mean complete ms |
| -------- | ---------- | ---: | --------: | ----------------------: | ----------------------------------: | -----------: | -------------------------: | ---------------: | --------------------: | ------------------: | ---------------: |
| cards    | culm       |   15 |        15 |                       1 |                                   1 |            0 |                         16 |            466.6 |                    33 |              5142.3 |           7514.3 |
| cards    | a2ui       |   15 |        15 |                       5 |                                   5 |            0 |                         33 |            400.7 |                  66.7 |              4882.4 |          10052.3 |
| cards    | jsonrender |   15 |        15 |                       2 |                                   2 |            1 |                          2 |            514.3 |                  28.7 |              2696.9 |           8485.7 |
| form     | culm       |   15 |        15 |                       1 |                                   1 |            0 |                         30 |            443.5 |                  65.3 |                4027 |           9134.1 |
| form     | a2ui       |   15 |        15 |                       0 |                                   0 |            0 |                          0 |            174.1 |                     0 |              3527.5 |           3529.5 |
| form     | jsonrender |   15 |        15 |                       0 |                                   0 |            0 |                          0 |            571.2 |                  75.4 |              4634.9 |           8851.1 |
| list     | culm       |   15 |        15 |                       0 |                                   0 |            0 |                          0 |            364.5 |                  50.8 |                4260 |           6477.9 |
| list     | a2ui       |   15 |        15 |                       0 |                                   0 |            0 |                          0 |            264.6 |                  23.7 |              4814.5 |           4817.1 |
| list     | jsonrender |   15 |        15 |                       0 |                                   0 |            0 |                          0 |            772.7 |                 163.4 |              6575.4 |          12226.6 |
| settings | culm       |   15 |        15 |                       0 |                                   0 |            0 |                          0 |              354 |                  27.3 |              3345.1 |           5723.1 |
| settings | a2ui       |   15 |        15 |                       0 |                                   0 |            0 |                          0 |            159.9 |                     0 |              3214.7 |           3582.4 |
| settings | jsonrender |   15 |        15 |                       0 |                                   0 |            0 |                          0 |            535.5 |                   1.1 |                2050 |           7926.5 |
| summary  | culm       |   15 |        15 |                       0 |                                   0 |            0 |                          0 |            299.1 |                     0 |              1864.3 |           4705.6 |
| summary  | a2ui       |   15 |        15 |                       0 |                                   0 |            0 |                          0 |            112.2 |                     0 |              2831.1 |           2928.5 |
| summary  | jsonrender |   15 |        15 |                       0 |                                   0 |            0 |                          0 |            419.5 |                     0 |              2171.4 |           6073.2 |
| wizard   | culm       |   15 |        15 |                      15 |                                  15 |            0 |                         88 |            458.9 |                 124.3 |              5664.4 |           8767.5 |
| wizard   | a2ui       |   15 |        15 |                       0 |                                   0 |            0 |                          0 |            148.5 |                     0 |              3217.3 |           3219.3 |
| wizard   | jsonrender |   15 |        15 |                       0 |                                   0 |            0 |                          0 |            509.7 |                  57.3 |              3785.3 |           7844.1 |

| arm        | renderer bytes raw | Brotli |
| ---------- | -----------------: | -----: |
| culm       |               9929 |   4315 |
| a2ui       |             987289 | 233049 |
| jsonrender |            1128293 | 242238 |

Defects, Culm vs a2ui: stratified exact test, one-sided p = 0.9999 (strata [culm defects, culm runs, other defects, other runs]: [[1,15,5,15],[1,15,0,15],[0,15,0,15],[0,15,0,15],[0,15,0,15],[15,15,0,15]]); does not pass at alpha 0.05.
Defects, Culm vs jsonrender: stratified exact test, one-sided p = 1.000 (strata [culm defects, culm runs, other defects, other runs]: [[1,15,2,15],[1,15,0,15],[0,15,0,15],[0,15,0,15],[0,15,0,15],[15,15,0,15]]); does not pass at alpha 0.05.
Sensitivity (not the verdict), non-op line refusals left out, Culm vs a2ui: p = 0.9999 ([[1,15,5,15],[1,15,0,15],[0,15,0,15],[0,15,0,15],[0,15,0,15],[15,15,0,15]]); does not pass.
Sensitivity (not the verdict), non-op line refusals left out, Culm vs jsonrender: p = 1.000 ([[1,15,2,15],[1,15,0,15],[0,15,0,15],[0,15,0,15],[0,15,0,15],[15,15,0,15]]); does not pass.
Tokens (code): means {"culm":397.8,"a2ui":210,"jsonrender":553.8}; leaner arm a2ui; ratio 1.894; bootstrap (10000 resamples, seed 969157857) 95th percentile 1.972, 97.5th 1.988.
Pilot: not given.
Not completed: none.
Defect half: does not hold. Token half: does not hold.
Verdict: the Advantage does not hold (defects: does not hold; tokens: does not hold).
Table counts checked against a recount of the record files: equal.
