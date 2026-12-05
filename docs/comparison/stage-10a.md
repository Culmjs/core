# Stage 10a questions: run, 2026-12-05

**Run.** Protocol `docs/comparison/stage-10a-protocol.md`, frozen at `616c892`. The owner gave written leave on 2026-12-05. Each model is its own comparison, with 10 runs per page per arm (7 pages x 2 arms x 10 = 140 requests each), reasoning effort `low`, `max_tokens` 8000, through the Vercel AI Gateway (`https://ai-gateway.vercel.sh/v1`). The harness and records are in the git-ignored `packages-private/read-compare/` (`records-sonnet55`, `records-gpt61terra`).

**Verdict, as the protocol defines it: favourable, for both models.** The `.md` files use 404 tokens against 21,787 for the HTML (0.019, under the half the rule asks), and the model answers no fewer correctly from `.md` than from HTML.

| model                         | arm  | records | not completed | questions asked | correct | input tokens | output tokens |
| ----------------------------- | ---- | ------: | ------------: | --------------: | ------: | -----------: | ------------: |
| `anthropic/claude-sonnet-5.5` | md   |      70 |             0 |             350 |     350 |       15,510 |         2,800 |
| `anthropic/claude-sonnet-5.5` | html |      70 |             0 |             350 |     350 |      332,860 |         2,800 |
| `openai/gpt-6.1-terra`        | md   |      70 |             0 |             350 |     350 |       11,280 |         2,757 |
| `openai/gpt-6.1-terra`        | html |      70 |             0 |             350 |     350 |      225,110 |         2,220 |

Input and output tokens are totals over the 70 records of each arm; per request that is 222 against 4,755 input tokens on Sonnet and 161 against 3,216 on GPT. Input tokens, md against html: 0.047 on Sonnet and 0.050 on GPT.

## What it holds for

- Seven pages: the sample application (`items`, `account`, `index`, `about`) and `site-basic` (`index`, `menu`, `about`), built with `features.llms` on. Five questions per page, 35 in all, each answerable from the `.md`.
- The two models above, no others. A headline holds only for the model that earned it.
- Tokens counted with js-tiktoken 1.0.21, `o200k_base`. The HTML is dominated by inline CSS and JS, which is why the ratio is so small; it is not a typical page's ratio.
- Both arms scored 350 of 350, so the comparison shows no loss from `.md`, and cannot show a gain in answers.
- Seeds 101 (Sonnet) and 202 (GPT). The model ids are as the gateway listed them on 2026-12-05; "tera" was read as `openai/gpt-6.1-terra` and "1" as `anthropic/claude-sonnet-5.5`.
