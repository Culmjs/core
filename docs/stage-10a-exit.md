# Stage 10a exit record

Stage 10a (Markdown twins) is on the branch `stage-10a-markdown-twins`, from `main` at `cfa98ef`. Its tasks, by commit:

| Task | What                                                     | Commit                                |
| ---- | -------------------------------------------------------- | ------------------------------------- |
| 1    | token spike, `extractText`, `site-basic` recorded hashes | `652a9c3`                             |
| 2    | `llms.txt` behind `features.llms`, on for new projects   | `a9aee36`                             |
| 3    | the Markdown writer                                      | `5111184`, fixes `1d9537f`, `4f418c2` |
| 4    | a twin beside each page when `llms` is on                | `5f4c66d`, fixes `c03356d`            |
| 5    | the question protocol, as a draft                        | `10a3a70`, `9e6bb51`, `4966b1e`       |

The spike notes, `docs/spikes/stage-10a.md`, are git-ignored ("kept on the machine, not published"), so they are not in git history. Their figures that the docs need are copied into [limits.md](app/limits.md#stage-10a-markdown-twins). The behaviour is in [reading.md](app/reading.md).

**Branch W (the writer is built).** Task 1 measured the extracted text of the seven sample pages at 204 tokens against 21,787 for their HTML (0.009). The roadmap's shrink rule only skips the writer when the text is more than half the HTML, so Tasks 3 and 4 were built. (Task 1's first report named branch S by inverting the rule; it was corrected.)

**The questions were not run, and the stage's headline claim is not shown.** There is no written leave from the owner, no model or settings chosen, and the protocol is still a draft. See [the questions](#the-questions).

## Gate

Run on `stage-10a-markdown-twins` at `4966b1e` plus the changes of this task (the docs).

| Command                                                                                       | Result                                                                                                                                                                                                                                                                                                                                         |
| --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm test`                                                                                    | 3,214 tests, 3,203 pass, 9 fail, 0 cancelled, 2 skipped. The 9 failures are the known baseline on this machine: 8 dev-server watch tests and `pack.spec` (the registry is unreachable). The `scripts/__tests__/*-spike` specs are cancelled when `pack.spec` fails in a full run on other days, and pass alone; in this run none was cancelled |
| `npm run typecheck`, `lint`, `check:layers`, `check:terms`, `format-check`                    | exit 0 each                                                                                                                                                                                                                                                                                                                                    |
| `node --conditions=@culmjs/source --import tsx --test scripts/__tests__/build-client.spec.ts` | 1 test, 1 pass: `client.js: 414604 B raw, 128818 B Brotli`, unchanged from `cfa98ef` (ceiling 135,000 B)                                                                                                                                                                                                                                       |
| `npm run test:browser`                                                                        | **not run** (Chrome does not start here)                                                                                                                                                                                                                                                                                                       |
| the tools-off snapshot                                                                        | **not run** (the same)                                                                                                                                                                                                                                                                                                                         |

## Exit lines and what establishes them

Test names are the titles in the files named.

| Exit line (roadmap 10a)                                         | Establishing tests, or why not built                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `llms.txt` is written when the feature is on                    | `packages/tools/__tests__/build/bundle.spec.ts`: `llms on: every file as before, plus llms.txt and a twin per page, and the manifest byte-equal` (Task 2 (c)); `packages/tools/__tests__/cli/blank.spec.ts`: `a built blank site has llms.txt`; `packages/core/__tests__/compile/llms.spec.ts`: `llmsIndex: an H1 of the escaped name, then one root-relative link per page in order`. A twin sits beside each page: `packages/tools/__tests__/build/twins.spec.ts`: `llms on: a twin beside every page, llms.txt links to them`                                                                      |
| With it off, the build output is byte-equal to before           | `bundle.spec.ts`: `llms off: the site-basic build is byte-equal to the build before the setting existed` (Task 2 (a) and (b): no `features`, `llms: false`, and `llms: false` with `gpu: false`, against `fixtures/site-basic.hashes.json`, recorded on `cfa98ef` before the change); `twins.spec.ts`: `llms off: no twin is written`. **The tools-off snapshot, `packages/tools/__browser__/tools-off-snapshot.spec.ts`, was not run** (Chrome does not start here). The owner runs it: `node --conditions=@culmjs/source --import tsx --test packages/tools/__browser__/tools-off-snapshot.spec.ts` |
| New projects have the setting on, existing ones off (ruling 20) | `blank.spec.ts`: `the three files of BLANK_SITE load, compile and pass the schema with no problem` (asserts `features.llms === true`); `bundle.spec.ts`: `"llms": "yes" is refused with a problem at features.llms`                                                                                                                                                                                                                                                                                                                                                                                   |
| Task 1's token counts are reported                              | [limits.md](app/limits.md#stage-10a-markdown-twins), "Text only, before the writer"                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| The token count of each sample page's `.md` against its HTML    | Task 4 Step 3, in [limits.md](app/limits.md#stage-10a-markdown-twins), "The twins": 404 against 21,787 tokens in total, 0.019                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| The escape test passes                                          | Tasks 2 and 3: `packages/core/__tests__/compile/markdown.spec.ts` (`escapeMarkdown reads back as the same text: ...`, `writeMarkdown writes the parts of a page`, `writeMarkdown link edges stay in one link`) and `twins.spec.ts`: `text cannot become markup end to end`. **No parser checked it.** See [the escape test](#the-escape-test)                                                                                                                                                                                                                                                         |
| Questions run, or recorded as not run with its cause            | Recorded as not run: `docs/comparison/stage-10a.md` (Task 5). See [the questions](#the-questions)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| The Positioning "Read" row                                      | **Does not apply.** The row needs the writer built and the result favourable; "favourable" needs the questions to have been run, and they were not. See [the questions](#the-questions)                                                                                                                                                                                                                                                                                                                                                                                                               |

## The escape test

The committed escape tests run in **fallback mode**. No CommonMark or GFM parser could be installed (the npm registry was unreachable, and none is in `core/`'s `node_modules`), so no root devDependency was added. The tests assert the exact written text for each hostile input, that no line begins with a block marker, that no `://`, `@` or `www.` is left, and that undoing the escapes gives back the input with its whitespace collapsed. They do not parse the output.

Outside the repository, not committed, the reviewer and the implementer fed the writer's output (about 35 hostile inputs in a paragraph, a list item, a table cell and a link's text, and a built twin) to markdown-it 14.3.3 and marked 18.0.11. Neither read any link, image, heading, list, quote, code, table or HTML that the input did not make itself. That is a result, not a test in the repository.

Still owed: a test that parses with micromark and remark (the parser the owner allowed as an exact-pinned root devDependency, for this test only). One risk is unverified: a parser that autolinks after it decodes character references, such as remark-gfm, might link `a&#64;b\.co`.

## The questions

**Not run.** The paid step needs the owner's written leave and there is none. No model, gateway setting or run count was chosen, and `docs/comparison/stage-10a-protocol.md` is a **draft** with `OWNER TO CONFIRM` fields. The harness (git-ignored, `packages-private/read-compare/`) refuses `--paid` until the protocol is frozen and every value is set. A dry run on hand-written answers made no request and is a check of the harness, not a result. Cause and what the owner supplies: `docs/comparison/stage-10a.md`.

What is known without a model: the twins are 404 tokens against 21,787 for the HTML (0.019), under the half that "favourable" asks. The other half of "favourable", that a model answers as many questions correctly from the twin as from the HTML, is not known. So the Positioning "Read" row is not claimed.

The sample application's live pages have almost no server-rendered text, so these token figures describe what a reader without JavaScript gets.

## Not run here

| What                   | Why                           | The owner runs                                                                                               |
| ---------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `npm run test:browser` | Chrome does not start here    | `npm run test:browser`                                                                                       |
| the tools-off snapshot | the same                      | `node --conditions=@culmjs/source --import tsx --test packages/tools/__browser__/tools-off-snapshot.spec.ts` |
| the paid question run  | no leave, protocol is a draft | the steps in `docs/comparison/stage-10a.md`                                                                  |

## Open for the owner

1. **"No fewer correctly" when freezing the protocol.** The harness reads it as a rate over completed runs, not a count: a twin arm with 40 of 45 correct passes against an HTML arm with 44 of 50. Say which is meant.
2. **The real parser test.** Allow and run the micromark and remark escape test described above.
3. **The `.md` path rule.** Culm appends `.md` to the html path (`index.html.md`, `about/index.html.md`). The convention's rule for an address with no file name was not confirmed (source read on 2026-12-05 through a web-fetch summary; the commit of its repository was not confirmed). Confirm the rule, or name another.

## Deferred minors

From the review of each task; none changes a result above.

- **Task 2:** an empty site name writes a bare `# ` heading; `markdown.spec.ts:112` tests a method, not its result; `bundle.spec.ts:421` has an `assert.ok(dir)` that checks nothing; the dev server and `measure` do not write `llms.txt`; `llms.txt` has no summary line (optional in the convention).
- **Task 3:** no test for a template as a direct child of a list that is not live; no test that a live list's source with Markdown characters is escaped in its `Live content` line; the writer recurses with no depth guard; a table with no header row promotes its first row; two lists side by side are one list.
- **Task 4:** the local `twinPath` in `twins.spec.ts:5` has no comment that it pins the contract; if `build` succeeds without setting the kept tree while `llms` is on, the page would still be in `llms.txt` without a twin (`site.ts`, about line 135).
- **Task 5** (git-ignored harness): `analyze.ts` says "not run" when an arm had runs but all failed, where it should say "no completed runs" with the reasons; `run.ts:87` rewrites `seed.txt` on every paid start, so a resumed run would replace the seed; `run.ts:89` shuffles with `sort(() => rnd() - 0.5)`, which is biased (deterministic for a seed).
