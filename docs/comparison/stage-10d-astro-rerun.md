# Astro benchmark: Culm arm rerun, 2026-12-05

> **Correction, 2026-12-05.** The Culm packages used by this run were not `main` at `79ddca0`. The install was copied from the build harness's cached install (`/private/var/tmp/culm-ac/_deps`, built 2026-11-28 at about `eea4521`), which is not repacked when it exists. The `head` recorded in `agent-results.json` is the repository's HEAD, not the build's. That build has no Stage 7a to 10 work (no `llms`, no `toolsOnGuard`) and still contains the removed starter package. This result is for that older build and says nothing about `main`; it is to be rerun on a fresh install of `main`.

**Culm arm only.** The owner asked for the Culm arm to be rerun and the Astro and Astro+GSAP arms to be kept as recorded: the Astro numbers below are those published in `docs/comparison/README.md` (the 2026-11-26 trial), not new measurements. Runner `packages-private/agent-compare/out-sections/culm-rerun-10d/agent-bench.ts`, a copy of the one that produced the published table with two changes: the queue holds only the Culm arms, and the runs are in a separate folder. Same briefs (4 static: `studio`, `music`, `repair`, `tide`; 4 motion: `traverse`, `waterline`, `ledger`, `atelier`), same prompts, `gpt-6.1-terra` at low reasoning, 240 s limit, 3 sessions at a time, on the owner's Codex login. Code under test: the Culm packages as cached on 2026-11-28 (about `eea4521`), see the correction above. One session per brief, 8 in all.

## Result

All 8 sessions built a correct site: required text present, a working mail link, no horizontal scroll, no errors, and for the motion briefs the motion, JS-off and reduced-motion checks pass. **Culm still leads Astro on the static briefs. On the motion briefs it no longer leads on cost or output tokens in this run.**

| metric                           | Culm, new | Culm, published |                             Astro, published |
| -------------------------------- | --------: | --------------: | -------------------------------------------: |
| Static: accepted                 |    4 of 4 |          4 of 4 |                                       4 of 4 |
| Static: median session           |    76.6 s |          68.3 s |                                      119.8 s |
| Static: output tokens, total     |    14,452 |          13,362 |                                       21,224 |
| Static: cost, base rate card     |   $0.1622 |         $0.1413 |                                      $0.2098 |
| Static: phone LCP, median        |    224 ms |          214 ms |                                       426 ms |
| Static: CLI build, median        |   0.223 s |    about 0.22 s |                                 about 0.43 s |
| Motion: accepted (motion checks) |    4 of 4 |          4 of 4 | Astro+GSAP: 4 of 4 (3 pass the motion check) |
| Motion: median session           |   100.4 s |          71.1 s |                                      114.8 s |
| Motion: output tokens, total     |    23,551 |          12,689 |                                       22,585 |
| Motion: cost, base rate card     |   $0.1824 |         $0.1288 |                                      $0.1588 |
| Motion: raw JavaScript, median   |   7,796 B |         8,768 B |                                    113,762 B |
| Motion: phone LCP, median        |    216 ms |    about 215 ms |                                 about 440 ms |

- **Static:** Culm used 36% less median session time, 32% fewer output tokens and 23% less cost than the published Astro figures, with about half the phone LCP. Against Culm's own published run, it is 12% slower and about 15% more costly.
- **Motion:** this rerun's Culm cost ($0.1824) and output tokens (23,551) are above the published Astro+GSAP figures ($0.1588; 22,585). Session time is still lower (100.4 s against 114.8 s), and the shipped JavaScript is 7,796 B against 113,762 B. Two sessions (`atelier` 198.8 s, 10,376 output tokens; `waterline` 134.2 s, 6,899) account for most of the increase.
- **Noise:** each cell is one session per brief. The earlier results file of the same benchmark (`remediated-bench-01/agent-results.json`) differs from the published table too (static median 63.1 s, motion output 10,770), so a single rerun can move by this much. This is one more draw, not a replacement for the published table.

## Per-session results

| cohort | brief     | wall s | input (fresh / cached)     | output |    cost | CLI build |  raw JS | Brotli bytes | LCP desktop / phone |
| ------ | --------- | -----: | -------------------------- | -----: | ------: | --------: | ------: | -----------: | ------------------- |
| Static | studio    |   99.8 | 143,419 (17,851 / 125,568) |  4,721 | $0.0477 |   0.220 s |   581 B |      4,488 B | 20 / 212 ms         |
| Static | music     |   68.6 | 210,106 (20,154 / 189,952) |  2,888 | $0.0441 |   0.223 s |   581 B |      3,742 B | 48 / 304 ms         |
| Static | repair    |   62.0 | 111,368 (16,264 / 95,104)  |  2,699 | $0.0345 |   0.242 s |   581 B |      4,655 B | 28 / 236 ms         |
| Static | tide      |   84.6 | 128,736 (9,184 / 119,552)  |  4,144 | $0.0359 |   0.223 s |   581 B |     12,324 B | 20 / 208 ms         |
| Motion | traverse  |   66.5 | 117,023 (17,439 / 99,584)  |  3,074 | $0.0378 |   0.222 s | 7,796 B |      8,786 B | 20 / 212 ms         |
| Motion | waterline |  134.2 | 118,278 (6,918 / 111,360)  |  6,899 | $0.0470 |   0.224 s | 7,796 B |      8,307 B | 20 / 220 ms         |
| Motion | ledger    |   65.0 | 79,445 (7,125 / 72,320)    |  3,202 | $0.0268 |   0.227 s | 7,796 B |      9,537 B | 28 / 204 ms         |
| Motion | atelier   |  198.8 | 180,749 (10,381 / 170,368) | 10,376 | $0.0708 |   0.238 s | 7,796 B |      8,915 B | 24 / 220 ms         |

## What was changed after seeing the results

The benchmark's own mail-link check looks for a `mailto:` in the link's `href`. The compiler now writes a plain mail link as `href="#"` with the address split into `data-u` and `data-d` (and the address as visible text), so the check marked all 8 sessions as failed. The first results file (`agent-results.raw.json`) shows that. The owner's earlier `reverify.ts` already accepts the `data-u` and `data-d` form, so the results here are from that same re-check run over the saved sites (`reverify.ts` in this folder, pointed at the new runs). This is a change made after the results were known, though it does not touch the agents' output. With JavaScript off, that link is `#`.

## Not done

- The blind design judging (scores out of 20 against Astro) was not rerun; it needs the judge and Astro's recorded screenshots. The published design scores (Culm 17.875, Astro 19.375, 0 wins, 2 ties and 6 losses) are from the 2026-11-26 trial, on pages Culm built then.
- Astro and Astro+GSAP were not rerun, as the owner chose.
