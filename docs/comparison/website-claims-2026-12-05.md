# What the website may say, 2026-12-05

Keyed to the roadmap's "Positioning and the website". Each claim names its record. This page proposes wording; nothing on the live site has been changed. Code under test: `main`, release 0.0.0, for Read and Render. **The Build figures and the Astro rerun below were measured on the Culm packages of about 2026-11-28, not on `main`** (see the corrections in `stage-10d-build.md` and `stage-10d-astro-rerun.md`); they are not to be published until rerun. The standing evaluation is `docs/evaluation/2026-12-05.md`. Its "run this time" column says "not run" because the script only counts runs it started itself; the runs behind each row are the ones in the linked records.

| Row                    | Applies?                   | The site may say                                               |
| ---------------------- | -------------------------- | -------------------------------------------------------------- |
| Read                   | **Yes**                    | Headline below                                                 |
| Render                 | **Yes, by owner ruling**   | Headline below, with its conditions                            |
| Build                  | **No**: "Build, otherwise" | The measured figures, with no statement that they favour Culm  |
| Use                    | Not assessed here          | Needs Stage 7b's exit test; this work did not check it         |
| Render, MCP Apps, A2UI | Not assessed here          | Need their own exit tests                                      |
| All four               | **No**                     | The four-verb claim needs Build to meet ruling 24; it does not |

## Read (`docs/comparison/stage-10a.md`)

> Every built page can have a Markdown twin. In a test on seven pages, the twins used 404 tokens against 21,787 for the HTML (0.019), and two models answered every question correctly from either form: 350 of 350 for Claude Sonnet 5.5 and for GPT-6.1-terra. Per request, which holds one page and five questions, input fell from 4,755 to 222 tokens (Sonnet) and from 3,216 to 161 (GPT).

Conditions the site must carry: seven fixture pages, 5 questions each, 10 runs per page per arm; tokens counted with `o200k_base`; the HTML in the test is mostly inline CSS and JS; it holds for those two models only; both forms scored the same, so it shows no loss from Markdown, not a gain in answers.

## Render (`docs/comparison/stage-10d-render.md`)

> On six briefs with 15 runs each, a model wrote 72 code tokens per page in Culm's outline format against 242 for A2UI and 614 for json-render, at 0.27 times A2UI's cost and 0.13 times json-render's. Culm had 0 defects in 90 runs; A2UI had 14, all on one brief, because its catalogue has no responsive grid; json-render also had 0.

Conditions: the protocol's own verdict is "the Advantage is not shown", because the stop rule made the defect half unmeasurable; the website claim rests on the owner's ruling of 2026-12-05 that Render is favourable, made after the main-phase results were known. The defect result holds against A2UI only, not against json-render. One model (`gpt-6.1-terra`). The briefs and the outline format's text were revised after the first comparison, so the design is not independent of it. The full comparison, including the defect tie with json-render, must be linked. The same result was reached on 2026-12-04 and 2026-12-05.

## Build (`docs/comparison/stage-10d-build.md`): figures only

> Over 72 runs, agents building and editing sites with Culm had 36 of 36 accepted, as did the coding agent. Culm took 1,200 s in total against 2,185 s, wrote 55,563 output tokens against 157,204, and cost $1.16 against $1.51 with prompt caching. Culm used 5.77 million input tokens against 3.40 million; priced with no caching it would cost $6.05 against $4.18. In 9 of 36 Culm runs the tool wrote one default setting the task did not ask for.

No sentence that these favour Culm: ruling 24's "zero changes outside the request" is not met. The comparison is Culm against a React, Vite and Tailwind coding agent, `gpt-6.1-terra`, 12 tasks, 3 runs each.

## The Astro and GSAP comparison (the site's `/compare` page)

This is not a roadmap row, and the standing evaluation does not track it. The page shows the 2026-11-26 trial. The Culm arm was rerun once on 2026-12-05 (`docs/comparison/stage-10d-astro-rerun.md`): the static briefs still lead (36% less session time, 32% fewer output tokens, 23% less cost against the published Astro figures), the motion briefs lead on session time and shipped JavaScript but not on cost or output tokens in that draw. Until the page is refreshed, it should say "recorded 2026-11-26" beside its figures. Astro was not rerun.

## Not for the site

The four-verb claim; "Culm is cheaper to build with"; "Culm has fewer defects" without "than A2UI, on one brief"; any claim about design quality (the published scores favour Astro: 0 wins, 2 ties, 6 losses).
