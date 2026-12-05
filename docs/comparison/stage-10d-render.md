# Stage 9 render comparison, rerun 2026-12-05

**Rerun, not a new protocol.** Protocol `docs/comparison/stage-9-protocol-v2.md`, frozen at `020ac0a`, unchanged. Same model (`openai/gpt-6.1-terra`), reasoning effort `low`, `max_tokens` 8000, provider `openai`, same six briefs and held-out pilot brief. Pilot 15 runs (seed 303), then 270 main runs, 15 per brief per arm (seed 404). No run failed to complete. Records: `packages-private/render-compare-v2/rerun-2026-12-05-pilot` and `rerun-2026-12-05-main` (git-ignored). The first run, `docs/comparison/stage-9-v2.md` (2026-12-04), stands beside it and is not replaced.

**Verdict as the protocol defines it: the Advantage is not shown.** The token half holds. Every arm had 0 defects in the pilot, so the stop rule applies and the defect half is "not measurable". The first run had the same verdict.

**Owner ruling, 2026-12-05, made after seeing the data.** The owner overrides that verdict for the website and the standing evaluation: Render is favourable. The reason given: Culm has no defects and A2UI has 14. This is a ruling on how the result is read; it does not change the protocol's own verdict above. It was made after the main-phase results were known.

## Results (means per run; input, output and cost from the provider's usage)

| arm                    | input tokens | code tokens | cost per run | total cost | runs with a defect |
| ---------------------- | -----------: | ----------: | -----------: | ---------: | -----------------: |
| Culm, outline spelling |        1,526 |        72.4 |     $0.00046 |     $0.041 |            0 of 90 |
| A2UI (Express)         |        6,766 |       241.6 |     $0.00168 |     $0.151 |           14 of 90 |
| json-render            |        6,126 |       614.2 |     $0.00350 |     $0.315 |            0 of 90 |

- **Tokens:** Culm's code tokens are 0.30 times the leanest arm's (A2UI); bootstrap 97.5th percentile 0.304, against the 1.2 limit. Culm is 0.12 times json-render's.
- **Cost:** per run, Culm is 0.27 times A2UI and 0.13 times json-render.
- **Defects, against A2UI:** 0 of 90 against 14 of 90, stratified exact test one-sided p = 1.0e-7. All 14 are the `shelf` brief ("three across where there is room"): A2UI's basic catalogue has no responsive grid, so its output ran off a 390 px screen. That is a limit of that catalogue, recorded in the protocol before any run.
- **Defects, against json-render:** 0 of 90 against 0 of 90. Equal; no defect advantage over json-render.
- **Renderer size, Brotli:** Culm 4,315 B, A2UI 233,049 B, json-render 242,238 B.

## Limits

- One model, one prompt per arm, 15 runs per cell. Briefs chosen without links.
- The Culm arm is the outline spelling, whose text was revised after v1's results; the design is not independent of v1's briefs.
- The defect advantage holds against A2UI only, on one brief, for a catalogue reason. It is not a claim about defects in general.
