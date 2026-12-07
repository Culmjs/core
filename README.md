<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/culm-logo-reverse.svg">
    <img src="docs/brand/culm-logo.svg" alt="Culm" width="340">
  </picture>
</h1>

<p align="center">
  <strong>The JavaScript framework for websites that an agent builds.</strong><br>
  A site is one JSON document. Culm checks every change and compiles static HTML and CSS.
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@culmjs/core"><img alt="npm" src="https://img.shields.io/npm/v/@culmjs/core/beta?label=npm%20beta&color=FF9400&labelColor=262626"></a>
  <a href="https://github.com/Culmjs/core/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/Culmjs/core/actions/workflows/ci.yml/badge.svg"></a>
  <a href="LICENSE"><img alt="MIT licence" src="https://img.shields.io/badge/licence-MIT-FF9400?labelColor=262626"></a>
  <img alt="Node.js 22.18 or later" src="https://img.shields.io/badge/node-%E2%89%A522.18-FF9400?labelColor=262626">
</p>

<p align="center">
  <a href="https://culm.dev">Website</a> ·
  <a href="https://docs.culm.dev">Documentation</a> ·
  <a href="docs/comparison/README.md">Culm and Astro, side by side</a> ·
  <a href="https://github.com/Culmjs/core/issues">Issues</a>
</p>

## Get started

Culm needs Node.js 22.18 or later. The packages are a beta.

```sh
npx culmjs init my-site
cd my-site
npm install
npm run dev
```

`npx culmjs init my-site` is the short form of `npx -p @culmjs/tools@beta culm init my-site`; both run the same `culm init`. `init` writes a blank one-page site. `dev` previews it and reloads on save. `npm run check` validates every page and measures it in Chrome. `npm run build` writes the site to `dist/`. These are scripts in the site's `package.json`; run any other command as `npx --no culm <command>`, where `--no` keeps npx from installing a package named `culm` from npm when the site has no install.

Built pages are tested in Chromium only. [Browsers](docs/overview.md#browsers) lists the browser features a page depends on and what happens without each.

## Why Culm

- **The agent edits data, not code.** A site is a versioned JSON document: pages, a shared header and footer, reusable components and the look. A change that breaks a rule is refused with the reason, and nothing is written.
- **The output is static.** The compiler writes HTML and CSS. A page needs no framework runtime and no hydration. The four static benchmark sites below ship a median of 581 B of script.
- **Agents already know how to talk to it.** `culm mcp` serves the site over [MCP](https://docs.culm.dev/mcp-server): `describe`, `write`, `find`, `measure`, `render` and `build`. Each `write` takes up to 32 ordered edits.
- **It checks what it builds.** `culm check` loads each page in Chrome, at desktop and phone width, and reports layout problems before anyone sees them.
- **Everything beyond static is opt-in, and each part states its limit.** [Live data](https://docs.culm.dev/live-data), [islands](https://docs.culm.dev/islands), [packages](https://docs.culm.dev/packages) and [declared tools for browser agents](https://docs.culm.dev/actions) are off until you turn them on. The limits are in each page, so read them before you rely on one.

## Connect an agent

Add a stdio MCP server to your agent host with these settings:

| Setting           | Value                                  |
| ----------------- | -------------------------------------- |
| Command           | `<site>/node_modules/.bin/culm`        |
| Arguments         | `["mcp"]`                              |
| Working directory | the folder that holds your `culm.json` |

[The MCP reference](docs/mcp.md) has the tools, the `write` operations with an example, and the full editing API behind `culm mcp --full`.

## How it compares

We built the same four briefs with Culm and with Astro 7.4.13 and ordinary CSS. The agent was `gpt-6.1-terra` at low reasoning in Codex CLI. Both frameworks passed every functional check.

| Four static briefs                 |     Culm |    Astro |
| ---------------------------------- | -------: | -------: |
| Agent build time, median           |  68.29 s | 119.80 s |
| Input tokens, all four sites       |  483,591 |  612,624 |
| Cost per site, mean, cache-aware   |  $0.0353 |  $0.0524 |
| Script shipped, median             |    581 B |      0 B |
| Mobile first paint, median, 4× CPU | 214.0 ms | 426.0 ms |

These are lab results on short briefs, not a ranking of the frameworks. In blind visual judging, Culm scored 17.875 of 20 and Astro 19.375, Astro won six pairs, two were tied and Culm won none. The Astro figures come from an earlier trial and were not rerun. [Every measurement, screenshot and the method](docs/comparison/README.md), including the comparison with Astro and GSAP for scroll motion.

## Packages

| Package                               | What it is                                                                                                           | Status       |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ------------ |
| [`@culmjs/core`](packages/core)       | The site document, validation, checked operations and the static compiler. No runtime dependencies.                  | Beta         |
| [`@culmjs/tools`](packages/tools)     | The `culm` command: `init`, `dev`, `check`, `build`, `add`, `mcp`. It also holds folder storage and Chrome checks.   | Beta         |
| [`culmjs`](packages/culmjs)           | The short name for the `culm` command, so that `npx culmjs init my-site` starts a site. It holds no code of its own. | Beta         |
| [`@culmjs/webmcp`](packages/webmcp)   | Offers a page's declared tools to the browser's own agent. Proved only in Chromium.                                  | Experimental |
| [`@culmjs/surface`](packages/surface) | Draws a one-page Culm document inside part of your own product's page, and changes it with checked operations.       | Experimental |

## Documentation

- [What Culm is](https://docs.culm.dev/overview): the document, validation, compiling and the guarantees with their limits.
- [Folder sites](https://docs.culm.dev/folder) and [the CLI](https://docs.culm.dev/cli).
- [Reading](https://docs.culm.dev/reading): the `llms.txt` and Markdown twin of each page.
- [The site policy](https://docs.culm.dev/policy): it limits what a page loads and sends, not where a link goes, and on GitHub Pages it is only a `<meta>` tag.
- [Surfaces](https://docs.culm.dev/surfaces) and [generative UI](https://docs.culm.dev/generative-ui).
- [`culm-docs`](https://github.com/Culmjs/docs) holds the source of the documentation site.

`packages/tools/__browser__/cuj6.spec.ts` runs a sample application through live data, sign-in, islands and packages in a real browser.

## Development

To work on Culm itself, or to try an unreleased change, build the packages from a checkout:

```sh
git clone https://github.com/Culmjs/core
cd core
npm ci
npm run pack:all
node packages/tools/bin/culm.js init my-site --from .pack
```

Before you open a pull request, run `npm test`, `npm run typecheck`, `npm run lint` and `npm run format-check`. `npm run test:browser` runs the browser suite. Set `CULM_CHROME` if Chromium is not found. `npm run check:layers` and `npm run check:terms` guard the package boundaries. CI runs the unit tests on Linux with Node 22.18 and Node 24 and on macOS with Node 22, and the browser suite on Linux. Nothing is tested on Windows.

Pushing a tag such as `v0.0.1-beta.0` to a commit of `main` runs the [release workflow](.github/workflows/release.yml). It runs everything CI runs, the browser suite included, checks that the tag matches every package version, publishes the five packages to npm by trusted publishing, with no npm token stored, and attaches the tarballs to a GitHub release. If a run stops after some packages are published, run it again: it publishes the ones that are missing. The workflows name each action by commit, and no test can tell that a commit exists, so after changing one, see a CI run pass on the branch before you tag.

## Licence

[MIT](LICENSE). The [brand assets](docs/brand) have their own [rules](docs/brand/BRAND-RULES.txt).
