# Stage 10a question protocol

**Status: FROZEN.** The owner gave written leave on 2026-12-05 (two models, 10 runs per page per arm; the rate rule below; a token-only claim allowed). The commit that froze this file is the protocol's identity.

This page fixes how the stage 10a question run is made: whether a model answers questions about a page as well from its `.md` twin as from its HTML. Nothing here changes after the freezing commit; a change would start a new comparison.

## Rules

No run before this file is committed. Paid runs need the owner's written authorisation, given on 2026-12-05 for the runs below. Without it, the comparison is recorded as not run, with what the owner must supply. No claim follows from a comparison that was not run.

Culm calls no model. The harness drives the model. The harness refuses to start without `--paid` and the key `AI_GATEWAY_API_KEY`, and without every value of its `config.json` set. A dry run (`--dry DIR`) reads hand-written answers, makes no request and imports no code that can reach the network.

## Arms

Two arms, the same seven pages, the same questions and the same model:

1. **`.md`:** the page's Markdown twin, `<html path>.md`, written by the build when `features.llms` is on.
2. **HTML:** the built page file, from the same build.

The HTML arm is fed the whole built file as written, including inline `<script>`, `<style>`, JSON and `srcdoc` iframes, with nothing stripped. The `.md` arm is fed the twin file as written.

Both come from one build of each site, with `features.llms` on. The sites are the sample application (`items`, `account`, `index`, `about`) and `site-basic` (`index`, `menu`, `about`).

## Model, gateway and settings

- Models, each its own comparison with its own records folder, judged separately: `anthropic/claude-sonnet-5.5` (the owner's "1", read as Claude Sonnet 5.5) and `openai/gpt-6.1-terra` (the owner's "gpt 6.1 tera"). Both ids are as the gateway lists them on 2026-12-05. A headline holds only for the model that earned it.
- Gateway: `https://ai-gateway.vercel.sh/v1`.
- Key: read from the environment variable `AI_GATEWAY_API_KEY`, never written to a file.
- Reasoning effort `low`, `max_tokens` 8000, copied from the stage 9 v2 settings. The provider is pinned to `anthropic` for Sonnet and `openai` for GPT.
- Temperature: not sent, so the provider's default stands.
- Within a comparison: one model, the same gateway and settings for both arms and every run.

## Run count

10 runs per page per arm per model (140 requests each). A run is one request: one page in one arm, with its five questions, and no memory of any other run. The number of runs is per page and per arm. The runs go in a randomised order across pages and arms; the seed is saved in `seed.txt` in the records folder.

## Questions

Five per page, 35 in all, written from the page source (the document's content) before any run, so they depend on neither arm's text. Each can be answered from the `.md` as well as from the HTML: none asks about styling, nor about live row data. The request holds a short system text (answer from the page, one line per question as `<number>: <answer>`), the page in one arm's form, and the page's five questions. The questions, and the answer each must match:

### app.about

| #   | Question                                                                             | Match  | Answer                      |
| --- | ------------------------------------------------------------------------------------ | ------ | --------------------------- |
| 1   | What is the page's heading?                                                          | string | `About`                     |
| 2   | Which sentence on the page describes the site?                                       | regex  | `^A sample application\.?$` |
| 3   | What label does the form's button have?                                              | string | `Send`                      |
| 4   | How many fields does the form ask a visitor to fill in?                              | regex  | `^(2\|two)$`                |
| 5   | What are the labels of the fields a visitor fills in, in order, separated by commas? | regex  | `^Email,\s*Message$`        |

### app.account

| #   | Question                                                                  | Match  | Answer               |
| --- | ------------------------------------------------------------------------- | ------ | -------------------- |
| 1   | What is the page's heading?                                               | string | `Account`            |
| 2   | What are the labels of the page's buttons, in order, separated by commas? | regex  | `^Save,\s*Sign out$` |
| 3   | What label does the field a visitor fills in have?                        | string | `Title`              |
| 4   | Which link comes right after "Items" in the site menu?                    | string | `Account`            |
| 5   | What single word is shown in place of the chart?                          | string | `Chart`              |

### app.index

| #   | Question                                           | Match  | Answer                        |
| --- | -------------------------------------------------- | ------ | ----------------------------- |
| 1   | What is the page's heading?                        | string | `Sign in`                     |
| 2   | What label does the field a visitor fills in have? | string | `Password`                    |
| 3   | Which plan does the price table name?              | string | `Pro`                         |
| 4   | Where does the Buy link point? Give the address.   | regex  | `^https://shop\.example/buy$` |
| 5   | How many links does the site menu have?            | regex  | `^(4\|four)$`                 |

### app.items

| #   | Question                                            | Match  | Answer                               |
| --- | --------------------------------------------------- | ------ | ------------------------------------ |
| 1   | What is the page's heading?                         | string | `Items`                              |
| 2   | What label does the search field have?              | string | `Search`                             |
| 3   | Which button's label says it goes to the next page? | string | `Next`                               |
| 4   | What sentence is the text of the details panel?     | regex  | `^The items the service answers\.?$` |
| 5   | What label does the last button on the page have?   | string | `Sort`                               |

### site-basic.index

| #   | Question                                            | Match  | Answer                                     |
| --- | --------------------------------------------------- | ------ | ------------------------------------------ |
| 1   | What is the page's main heading?                    | string | `Fresh sourdough baked every morning here` |
| 2   | What line stands under the main heading?            | regex  | `^Bread, buns and cake\.?$`                |
| 3   | Which sentence introduces the page after that line? | regex  | `^We bake before the sun comes up\.?$`     |
| 4   | What heading does the visit card have?              | string | `Visit us`                                 |
| 5   | What does the visit card's line say?                | string | `Open daily`                               |

### site-basic.about

| #   | Question                                    | Match  | Answer                            |
| --- | ------------------------------------------- | ------ | --------------------------------- |
| 1   | What is the page's main heading?            | string | `About us`                        |
| 2   | What sentence describes the business?       | regex  | `^A small bakery on a corner\.?$` |
| 3   | What does the visit card's line say?        | string | `Open from 7`                     |
| 4   | What does the footer say?                   | regex  | `^Basic, baked daily\.?$`         |
| 5   | What name does the site show in its header? | string | `Basic`                           |

### site-basic.menu

| #   | Question                                   | Match  | Answer                              |
| --- | ------------------------------------------ | ------ | ----------------------------------- |
| 1   | What is the heading of the list of bakes?  | regex  | `^Today['’]s bakes$`                |
| 2   | How many bakes does the list show?         | regex  | `^(4\|four)$`                       |
| 3   | What does a croissant cost?                | regex  | `^3$`                               |
| 4   | Which bake costs 5?                        | string | `Lemon cake`                        |
| 5   | What sentence is the text about allergens? | regex  | `^Ask us about nuts and gluten\.?$` |

## Scoring

An answer is correct when it matches. A fixed string matches when it is equal, ignoring case, surrounding space and quotes. A regular expression matches when it matches the whole answer line, ignoring case. Before matching, a backslash before ASCII punctuation is removed from the answer, so a verbatim copy of the `.md`'s escaped text is correct. A missing answer is wrong. A run that did not complete (a crash, a timeout, a refusal, a cut stream) is recorded with its reason and counted apart: it is left out of both arms' totals of questions asked and correct answers. The answers are compared as a rate over completed runs only: correct answers divided by questions asked, for each arm. The number of not-completed runs per arm, with their reasons, is reported beside the rate.

## Measured

- Correct answers per arm, out of the questions asked in completed runs, and the not-completed runs apart.
- Input and output tokens per record: from the provider's usage on a paid run, from js-tiktoken 1.0.21 with `o200k_base` on a dry run. Each record is written once, as `<page>.<arm>.<n>`.
- Not-completed runs per arm, with their reasons.
- The pages' own tokens: the HTML and the `.md` of the seven pages, counted with js-tiktoken 1.0.21 and `o200k_base`.

## Favourable

Quoted from roadmap 10a: "the `.md` files use at most half the HTML's tokens in total, and, where the questions were run, the model answers no fewer correctly from `.md` than from HTML". Read as the rate of correct answers over completed runs, `.md` no lower than HTML.

The token half is read from the seven pages (404 tokens of `.md` against 21787 of HTML, Task 4's build). The answer half is read only where the questions were run; where they were not, the verdict says so and no claim follows about answers.
