# Contributing to Culm

Culm is a beta with one maintainer, [Mehdi Yazdani](https://github.com/yazdanimehdi). Bug reports, small fixes and [examples](https://github.com/Culmjs/examples) are the most useful contributions. If you look for a place to start, take a [good first issue](https://github.com/Culmjs/core/labels/good%20first%20issue) and say so in a comment. Open an issue before you start a large change, so that we can agree on the approach first. The [code of conduct](CODE_OF_CONDUCT.md) applies everywhere in the project.

## Set up

Culm needs Node.js 22.18 or later.

```sh
git clone https://github.com/Culmjs/core
cd core
npm ci
npm run pack:all
node packages/tools/bin/culm.js init my-site --from .pack
```

`pack:all` writes the five package tarballs to `.pack/`. `init --from .pack` makes a site that installs them instead of the versions on npm. Use it to try an unreleased change.

## Where things are

| Folder             | What it holds                                                                                                                           |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/core`    | The document, validation, checked operations and the compiler. No runtime dependencies.                                                 |
| `packages/tools`   | The `culm` command, folder storage, the MCP server and the Chrome checks.                                                               |
| `packages/surface` | Draws a Culm document inside another product's page.                                                                                    |
| `packages/webmcp`  | Offers a page's declared tools to the browser's agent.                                                                                  |
| `packages/culmjs`  | The `npx culmjs` launcher. It holds no code.                                                                                            |
| `docs/`            | The documentation. [docs.culm.dev](https://docs.culm.dev) is generated from it, so a change here changes the site after the next build. |
| `docs/comparison/` | The benchmark reports.                                                                                                                  |

Inside `packages/core/src`, each folder is a layer: `scripts`, `document`, `style`, `layout`, `registry`, `validate`, `data`, `compile`, `ops`, `measure`. A file can import from its own layer or an earlier one, never a later one. `npm run check:layers` enforces this.

## From a bug to a fix

1. Reproduce the bug with the smallest site or document you can.
2. Write a test that fails for that reason. Unit tests are in `packages/<name>/__tests__/` and run with `npm test`. Tests that need a real browser are in `packages/<name>/__browser__/` and run with `npm run test:browser`. Set `CULM_CHROME` if Chromium is not found.
3. Fix the bug and see the test pass.

To run one file: `node --conditions=@culmjs/source --import tsx --test <file>`.

## Before you open a pull request

Run these. CI runs them as well:

```sh
npm test
npm run typecheck
npm run lint
npm run format-check
npm run check:layers
npm run check:terms
```

CI runs the unit tests with Node 22.18 and Node 24, and the browser suite, on Linux. The unit tests also run on macOS, where they must pass, and on Windows, which only reports for now ([#22](https://github.com/Culmjs/core/issues/22)). The browser suite runs on neither, so if you tried a change there, say so in the pull request.

Keep a pull request to one change. Describe what changed and how you checked it.

## Skills

A skill is a folder `skills/<name>` with a `SKILL.md`. It is merged only when it helps: an agent does the same tasks with it and without it, and either more of the work is right or it takes clearly fewer tokens, with neither worse. The tasks are in [`tasks.ts`](scripts/skill-bench/tasks.ts) and the rule is in [`verdict.ts`](scripts/skill-bench/verdict.ts).

`npm test` reads each skill and looks for its `results.json`, so the pull request of a new skill fails until the maintainer has read it and started the paid run (the `skills` workflow). A pass is then saved beside the skill. After a change to `SKILL.md` it needs a new run. To try one yourself, with your own account of Claude Code:

```sh fragment
node --conditions=@culmjs/source --import tsx scripts/skill-bench/run.ts skills/<name>/SKILL.md --runs 1 --task edit
```

## Releases

Pushing a tag such as `v0.0.1-beta.1` to a commit of `main` runs the [release workflow](.github/workflows/release.yml). It runs everything CI runs, the browser suite included, checks that the tag matches every package version, publishes the five packages to npm by trusted publishing, with no npm token stored, and attaches the tarballs to a GitHub release. If a run stops after some packages are published, run it again: it publishes the ones that are missing. The workflows name each action by commit, and no test can tell that a commit exists, so after changing one, see a CI run pass on the branch before you tag.

After a beta release, follow the [npm tag checklist](docs/release-checklist.md#after-publishing-a-beta-to-npm) before announcing it.

## Security

Do not report a vulnerability in a public issue. [SECURITY.md](SECURITY.md) says how to report one.
