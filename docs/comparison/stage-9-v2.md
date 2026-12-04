# Stage 9 comparison, v2 (outline spelling)

**Status: RUN, 2026-12-04.** Protocol `docs/comparison/stage-9-protocol-v2.md`, frozen at `020ac0a`. Model `openai/gpt-6.1-terra` through the Vercel AI Gateway, reasoning effort `low`, `max_tokens` 8000, provider `openai`. Six fresh briefs, 15 runs per brief per arm (270 runs), after a 15-run pilot. No run failed to complete. The harness and records are in the git-ignored `packages-private/render-compare-v2/`.

**Verdict, as the protocol defines it: the Advantage is not shown.** The token half holds. The defect half is "not measurable (stop rule)": every arm had 0 defects in the pilot, so the pilot's stop rule applies and the defect test does not enter the verdict.

## Results (means per run; input, output and cost from the provider's usage)

| arm                    | input tokens | output tokens | of which code | reasoning | cost per run | total cost | runs with a defect |
| ---------------------- | -----------: | ------------: | ------------: | --------: | -----------: | ---------: | -----------------: |
| Culm, outline spelling |        1,526 |          80.8 |          73.9 |       6.9 |     $0.00049 |     $0.044 |            0 of 90 |
| A2UI (Express)         |        6,765 |         250.2 |         241.4 |       8.8 |     $0.00169 |     $0.152 |           14 of 90 |
| json-render            |        6,277 |         636.2 |         610.4 |      25.8 |     $0.00352 |     $0.317 |            0 of 90 |

- **Tokens:** Culm's code tokens are 0.31 times the leanest arm's (A2UI), bootstrap 97.5th percentile 0.312, against the 1.2 limit. Culm also writes the fewest tokens on every one of the six briefs.
- **Cost:** per run, Culm costs about 0.29 times A2UI and 0.14 times json-render. Input is 4.4 times smaller than A2UI's.
- **Defects:** Culm 0 of 90, json-render 0 of 90, A2UI 14 of 90. All 14 are the `shelf` brief ("three across where there is room"): A2UI's basic catalog has no responsive grid, so its output ran off a 390 px screen. That is a limit of that catalogue, recorded in the protocol before any run, and it is why this is not read as a win on defects.
- **Time to complete:** about 2 s for Culm against 3.2 to 6.5 s for A2UI and 7.5 to 9.6 s for json-render.
- **Renderer size, Brotli:** Culm 4,315 B, A2UI 233,049 B, json-render 242,238 B.

## Limits of this result

- The outline text and the adapter were tuned against v1's six briefs and four dev briefs. The v2 briefs are fresh and nothing was tuned against them, but the design is not independent of v1.
- One model, one prompt per arm, 15 runs per cell. The briefs were chosen without links (json-render's link fails the tap-target check by its own styling), which also removes a feature from the test.
- A capitalised prose line is drawn as a text node. No run produced one that caused a finding.
- Outline spelling is an optional input of `surface.stream()` (`packages/surface`, branch `stage-9-token-cut`). Nothing is merged or published.
- Defects are the harness's checks (off-screen, overflow, tap-target at 1200/800/390 px, and the must-be-visible list), as in v1.

## Table

| brief   | arm          | runs | completed | runs with a defect left | same, non-op line refusals left out | non-op lines | refused or invalid renders | mean input tokens | mean output tokens | mean code tokens | mean reasoning tokens | mean cost USD | total cost USD | mean first paint ms | mean complete ms |
| ------- | ------------ | ---: | --------: | ----------------------: | ----------------------------------: | -----------: | -------------------------: | ----------------: | -----------------: | ---------------: | --------------------: | ------------: | -------------: | ------------------: | ---------------: |
| account | culm-outline |   15 |        15 |                       0 |                                   0 |            0 |                          0 |              1517 |                 54 |             50.9 |                   3.1 |       0.00036 |        0.00535 |              1288.8 |           1753.5 |
| account | a2ui         |   15 |        15 |                       0 |                                   0 |            0 |                          0 |              5709 |              192.6 |            192.6 |                     0 |       0.00126 |        0.01889 |              3681.1 |           3682.7 |
| account | jsonrender   |   15 |        15 |                       0 |                                   0 |            0 |                          1 |            6561.6 |              648.1 |            626.3 |                  21.8 |       0.00362 |        0.05435 |              2439.9 |           8385.5 |
| event   | culm-outline |   15 |        15 |                       0 |                                   0 |            0 |                          0 |              1533 |               79.4 |             74.5 |                   4.9 |       0.00049 |        0.00728 |              1532.2 |           2085.1 |
| event   | a2ui         |   15 |        15 |                       0 |                                   0 |            0 |                          0 |              5725 |              177.3 |            177.3 |                     0 |       0.00118 |        0.01777 |              3235.6 |           3237.2 |
| event   | jsonrender   |   15 |        15 |                       0 |                                   0 |            0 |                          0 |              6133 |              590.7 |            590.7 |                     0 |       0.00327 |        0.04908 |              2008.3 |           7759.6 |
| guide   | culm-outline |   15 |        15 |                       0 |                                   0 |            0 |                          0 |              1535 |                 68 |               68 |                     0 |       0.00043 |        0.00643 |              1207.3 |           1837.4 |
| guide   | a2ui         |   15 |        15 |                       0 |                                   0 |            0 |                          0 |              5727 |              199.7 |            199.7 |                     0 |       0.00130 |        0.01945 |              3487.5 |           3489.3 |
| guide   | jsonrender   |   15 |        15 |                       0 |                                   0 |            0 |                          0 |              6135 |              776.2 |            776.2 |                     0 |       0.00420 |        0.06300 |              1792.5 |             9622 |
| menu    | culm-outline |   15 |        15 |                       0 |                                   0 |            0 |                          0 |              1532 |               97.4 |             71.3 |                  26.1 |       0.00058 |        0.00863 |              2335.9 |           2708.7 |
| menu    | a2ui         |   15 |        15 |                       0 |                                   0 |            0 |                          0 |              5724 |                242 |              242 |                     0 |       0.00151 |        0.02262 |              4281.5 |           4283.7 |
| menu    | jsonrender   |   15 |        15 |                       0 |                                   0 |            0 |                          0 |              6132 |              595.4 |            595.4 |                     0 |       0.00330 |        0.04943 |              1937.5 |           7741.2 |
| shelf   | culm-outline |   15 |        15 |                       0 |                                   0 |            0 |                          0 |              1546 |              122.7 |            118.1 |                   4.6 |       0.00070 |        0.01056 |              1387.7 |           2478.1 |
| shelf   | a2ui         |   15 |        15 |                      14 |                                  14 |            0 |                         14 |           12019.4 |              549.1 |            495.9 |                  53.2 |       0.00388 |        0.05827 |              6214.7 |           6505.8 |
| shelf   | jsonrender   |   15 |        15 |                       0 |                                   0 |            0 |                          0 |            6607.9 |              568.9 |            514.3 |                  54.5 |       0.00325 |        0.04876 |              3195.4 |           7528.9 |
| signup  | culm-outline |   15 |        15 |                       0 |                                   0 |            0 |                          0 |              1495 |               63.1 |             60.9 |                   2.1 |       0.00040 |        0.00599 |                1465 |           1958.8 |
| signup  | a2ui         |   15 |        15 |                       0 |                                   0 |            0 |                          0 |              5687 |              140.7 |            140.7 |                     0 |       0.00100 |        0.01495 |              3190.5 |             3192 |
| signup  | jsonrender   |   15 |        15 |                       0 |                                   0 |            0 |                          0 |              6095 |              638.1 |            559.3 |                  78.9 |       0.00350 |        0.05257 |              3803.5 |           8375.3 |
