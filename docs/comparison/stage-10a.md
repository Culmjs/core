# Stage 10a questions: not run

**Not run.** No claim follows from this page about whether a model answers as well from a `.md` twin as from HTML.

## Cause

The paid step needs the owner's written leave, and the owner has not given it. The owner has not chosen a model, a gateway setting or a run count either. The protocol, `docs/comparison/stage-10a-protocol.md`, is a draft: its `OWNER TO CONFIRM` fields are open, and the harness refuses `--paid` while the protocol is not frozen.

## What is ready

- The protocol, committed, with the 35 questions (five for each of the seven pages) and the answer each must match.
- The harness, in the git-ignored `packages-private/read-compare/` (`run.ts`, `model.ts`, `analyze.ts`, `questions.json`, `config.json`). A dry run on hand-written answers for two pages in both arms printed a table whose counts equal the counts over its records, with no request made. A dry run is a check of the harness and not a result.
- The token half of "Favourable", which needs no model: the seven pages use 404 tokens as `.md` against 21787 as HTML (o200k_base, js-tiktoken 1.0.21, real build with `features.llms` on), 0.019 of the HTML, under the half the rule asks.

## What the owner must supply

1. Written leave for the paid run.
2. The model.
3. The gateway and settings: the gateway address, the reasoning effort, `max_tokens` and the provider.
4. The run count: runs per page and arm.

Proposal only, not a choice: the model, gateway, reasoning effort (`low`), `max_tokens` (8000) and provider (`openai`) frozen for stage 9, and 5 runs per page and arm. That is 7 pages x 2 arms x 5 runs = 70 requests, about 110,000 input tokens in all.

## How to run it, once the owner has given the above

1. Fill the `OWNER_TO_SET` values in `packages-private/read-compare/config.json`, and replace each `OWNER TO CONFIRM` in the protocol with them.
2. Freeze the protocol: change its status line, and commit it. That commit's hash is the protocol's identity.
3. From the main session, with `AI_GATEWAY_API_KEY` set in the environment:

```
cd packages-private/read-compare
node --conditions=@culmjs/source --import tsx build-pages.ts
node --conditions=@culmjs/source --import tsx run.ts --paid
node --conditions=@culmjs/source --import tsx analyze.ts records-<frozen protocol hash>
```

Replace this page with the full table from `analyze.ts`, and commit it.
