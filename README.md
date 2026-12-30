<h1 align="center">
  <a href="https://culm.dev"><img src="docs/media/culm.gif" alt="Culm. Built for agents." width="100%"></a>
</h1>

<p align="center">
  <strong>The JavaScript framework for websites that an agent builds.</strong><br>
  A site is one JSON document. Culm checks every change and compiles static HTML and CSS.
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@culmjs/core"><img alt="npm" src="https://img.shields.io/npm/v/@culmjs/core/beta?label=npm%20beta&color=FF9400&labelColor=262626"></a>
  <a href="https://github.com/Culmjs/core/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/Culmjs/core/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <a href="LICENSE"><img alt="MIT licence" src="https://img.shields.io/badge/licence-MIT-FF9400?labelColor=262626"></a>
  <img alt="Node.js 22.18 or later" src="https://img.shields.io/badge/node-%E2%89%A522.18-FF9400?labelColor=262626">
</p>

<p align="center">
  <a href="https://culm.dev"><b>Website</b></a> ·
  <a href="https://docs.culm.dev"><b>Documentation</b></a> ·
  <a href="https://culm.dev/examples"><b>Examples</b></a> ·
  <a href="#benchmarks"><b>Benchmarks</b></a> ·
  <a href="CONTRIBUTING.md"><b>Contributing</b></a>
</p>

<p align="center">
  <a href="README.md">English</a> | <a href="README.zh-CN.md">简体中文</a> | <a href="README.zh-TW.md">繁體中文</a>
</p>

<br>

<img src="docs/media/mcp-session.gif" alt="On the left, a brief and an agent's calls to Culm: describe, then five writes, each answered with a revision and findings. On the right, the website grows with each write, from a blank page to an architecture studio's site." width="100%">

<p align="center"><sub>A recorded session, played faster: real calls to Culm's MCP server, and the site they make.</sub></p>

## Quick start

Culm needs Node.js 22.18 or later. The packages are a beta.

```sh
npx culmjs init my-site
cd my-site
npm install
npm run dev
```

You have a blank one-page site that reloads on save. Now let an agent build it: [**copy one prompt**](https://culm.dev/start) into any coding agent, or [connect the MCP server](#connect-an-agent) yourself.

| Command         | What it does                                          |
| --------------- | ----------------------------------------------------- |
| `npm run dev`   | Previews the site and reloads on save                 |
| `npm run check` | Validates every page and measures it in Chrome        |
| `npm run build` | Writes the site to `dist/`, ready for any static host |

Run any other command as `npx --no culm <command>`: `--no` keeps npx from installing a package named `culm` from npm when the site has no install.

## How it works

```mermaid
flowchart LR
  A["Agent"] -- "edits over MCP" --> B["Culm checks them"]
  B -- "refused, with the reason" --> A
  B -- "saved whole" --> C["One JSON document"]
  C --> D["Compiler"]
  D --> E["Static HTML and CSS"]
```

The agent never writes framework code. It sends edits, as data:

```json write
{
  "baseRevision": 0,
  "page": "home",
  "ops": [
    {
      "op": "insert",
      "node": {
        "kind": "button",
        "id": "visit",
        "label": "Plan a visit",
        "link": { "page": "/visit" }
      }
    }
  ]
}
```

Culm answers in words that an agent can act on:

> "visit": It links to "/visit", and the site has no such page that is on, so it is drawn as a link that goes nowhere.

## Why Culm

- **Data, not code.** A site is a versioned JSON document: pages, a shared header and footer, reusable components and the look. A change that breaks a rule is refused with the reason, and nothing is written.
- **Static output.** The compiler writes HTML and CSS. A page needs no framework runtime and no hydration. The four static benchmark sites below ship a median of 581 B of script.
- **Built for MCP.** `culm mcp` serves the site to any [MCP](https://docs.culm.dev/mcp-server) client: `describe`, `write`, `find`, `measure`, `render` and `build`. Each `write` takes up to 32 ordered edits.
- **Checked in a real browser.** `culm check` loads each page in Chrome, at desktop and phone width, and reports layout problems before anyone sees them.
- **Motion and graphics included.** Entrances, scroll tracks, pins and split text are [checked fields](docs/motion.md), as are [charts and shapes](docs/shapes.md).
- **Readable by agents too.** With one setting, every page gets a [Markdown twin](https://docs.culm.dev/reading), and the site an `llms.txt`.
- **The rest is opt-in.** [Live data](https://docs.culm.dev/live-data), [islands](https://docs.culm.dev/islands), [packages](https://docs.culm.dev/packages) and [declared tools for browser agents](https://docs.culm.dev/actions) are off until you turn them on. Each page states its limits, so read them before you rely on one.

## Built with Culm

<table>
  <tr>
    <td width="33%" valign="top">
      <a href="https://culmjs.github.io/examples/nightline-rail/"><img src="https://culm.dev/assets/examples/nightline-rail-640.webp" alt="The first screen of Nightline"></a><br>
      <strong><a href="https://culmjs.github.io/examples/nightline-rail/">Nightline</a></strong><br>
      A sleeper-train operator, from timetable to ticket
    </td>
    <td width="33%" valign="top">
      <a href="https://culmjs.github.io/examples/khaneh-yazd/"><img src="https://culm.dev/assets/examples/khaneh-yazd-640.webp" alt="The first screen of Khaneh"></a><br>
      <strong><a href="https://culmjs.github.io/examples/khaneh-yazd/">Khaneh</a></strong><br>
      A courtyard hotel in Persian and English
    </td>
    <td width="33%" valign="top">
      <a href="https://culmjs.github.io/examples/undertow-studio/"><img src="https://culm.dev/assets/examples/undertow-studio-640.webp" alt="The first screen of Undertow"></a><br>
      <strong><a href="https://culmjs.github.io/examples/undertow-studio/">Undertow</a></strong><br>
      Light and sound installations behind three shaders
    </td>
  </tr>
  <tr>
    <td width="33%" valign="top">
      <a href="https://culmjs.github.io/examples/strata-supply/"><img src="https://culm.dev/assets/examples/strata-supply-640.webp" alt="The first screen of Strata Supply"></a><br>
      <strong><a href="https://culmjs.github.io/examples/strata-supply/">Strata Supply</a></strong><br>
      A homeware shop of 18 pages
    </td>
    <td width="33%" valign="top">
      <a href="https://culmjs.github.io/examples/halyard-ops/"><img src="https://culm.dev/assets/examples/halyard-ops-640.webp" alt="The first screen of Halyard"></a><br>
      <strong><a href="https://culmjs.github.io/examples/halyard-ops/">Halyard</a></strong><br>
      A freight operations console
    </td>
    <td width="33%" valign="top">
      <a href="https://culmjs.github.io/examples/saltmarsh-weekly/"><img src="https://culm.dev/assets/examples/saltmarsh-weekly-640.webp" alt="The first screen of Saltmarsh Weekly"></a><br>
      <strong><a href="https://culmjs.github.io/examples/saltmarsh-weekly/">Saltmarsh Weekly</a></strong><br>
      A weekly magazine about coasts
    </td>
  </tr>
</table>

[**See all 64 examples**](https://culm.dev/examples): websites, sites with tools for agents, and surfaces. 56 of them run live, and the [source of all](https://github.com/Culmjs/examples) is open. The companies in them are invented.

## Connect an agent

The quickest way is [the prompt on culm.dev/start](https://culm.dev/start). To set it up yourself, add a stdio MCP server to your agent host:

| Setting           | Value                                  |
| ----------------- | -------------------------------------- |
| Command           | `<site>/node_modules/.bin/culm`        |
| Arguments         | `["mcp"]`                              |
| Working directory | the folder that holds your `culm.json` |

[The MCP reference](docs/mcp.md) has the tools, the `write` operations with an example, and the full editing API behind `culm mcp --full`.

<a id="how-it-compares"></a>

## Benchmarks

On 26 November 2026 we built the same four briefs once with Culm and once with Astro 7.4.13 and ordinary CSS: four sites each. The agent was `gpt-6.1-terra` at low reasoning in Codex CLI. Both frameworks passed every functional check.

| Four sites each, 26 Nov 2026     |     Culm |    Astro |
| -------------------------------- | -------: | -------: |
| Agent build time, median         |  68.29 s | 119.80 s |
| Input tokens, all four sites     |  483,591 |  612,624 |
| Cost per site, mean, cache-aware |  $0.0353 |  $0.0524 |
| Script shipped, median           |    581 B |      0 B |
| Mobile LCP, median, 4× CPU       | 214.0 ms | 426.0 ms |

These are lab results on short briefs, not a ranking of the frameworks. In blind visual judging of another set, eight sites each from the same four briefs, Culm scored 17.875 of 20 and Astro 19.375, Astro won six pairs, two were tied and Culm won none. On 5 December 2026 we built the Culm sites again with a newer Culm, and the median agent-session time was 52.1 s instead of 68.29 s. [culm.dev](https://culm.dev/compare) shows [that run](docs/comparison/stage-10d-astro-rerun.md) beside the Astro numbers above, which were not measured again. [Every measurement, screenshot and the method](docs/comparison/README.md), including the comparison with Astro and GSAP for scroll motion.

<details>
<summary><strong>How Culm compares with Astro, GrapesJS, Puck, A2UI and json-render</strong></summary>

<br>

What each project offers, from our reading of its public documentation in December 2026. ● native: a central capability of the project. ◐ partial, or reached through an integration or more work of your own. – not a primary capability. This compares architecture, not performance. A Culm [island](https://docs.culm.dev/islands) draws in the browser over a static fallback, and its module is not rendered at build time.

| Capability                       | Culm | Astro | GrapesJS | Puck | A2UI | json-render |
| -------------------------------- | :--: | :---: | :------: | :--: | :--: | :---------: |
| Static website compilation       |  ●   |   ●   |    ●     |  ◐   |  –   |      ◐      |
| Structured document authoring    |  ●   |   ◐   |    ●     |  ●   |  ●   |      ●      |
| Checked agent editing operations |  ●   |   ◐   |    ◐     |  ◐   |  ◐   |      ◐      |
| Browser layout assessment        |  ●   |   ◐   |    ◐     |  ◐   |  –   |      –      |
| Native motion engine             |  ●   |   ◐   |    ◐     |  ◐   |  –   |      ◐      |
| Selective hydration              |  ◐   |   ●   |    ◐     |  ◐   |  –   |      –      |
| Visual drag-and-drop editor      |  –   |   ◐   |    ●     |  ●   |  ◐   |      ◐      |
| Generative UI                    |  ●¹  |   ◐   |    ◐     |  ◐   |  ●   |      ●      |
| Cross-platform native UI         |  –   |   –   |    –     |  –   |  ●   |      ●      |
| Design ecosystem                 |  ◐   |   ●   |    ●     |  ●   |  ●   |      ●      |
| Third-party extension mechanism  |  ●   |   ●   |    ●     |  ●   |  ●   |      ●      |

¹ Experimental: [`@culmjs/surface`](packages/surface).

</details>

## Packages

| Package                               | What it is                                                                                                           | Status       |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ------------ |
| [`@culmjs/core`](packages/core)       | The site document, validation, checked operations and the static compiler. No runtime dependencies.                  | Beta         |
| [`@culmjs/tools`](packages/tools)     | The `culm` command: `init`, `dev`, `check`, `build`, `add`, `mcp`. It also holds folder storage and Chrome checks.   | Beta         |
| [`culmjs`](packages/culmjs)           | The short name for the `culm` command, so that `npx culmjs init my-site` starts a site. It holds no code of its own. | Beta         |
| [`@culmjs/webmcp`](packages/webmcp)   | Offers a page's declared tools to the browser's own agent. Proved only in Chromium.                                  | Experimental |
| [`@culmjs/surface`](packages/surface) | Draws a one-page Culm document inside part of your own product's page, and changes it with checked operations.       | Experimental |

## Documentation

- **Start here:** [what Culm is](https://docs.culm.dev/overview), [folder sites](https://docs.culm.dev/folder) and [the CLI](https://docs.culm.dev/cli).
- **Write a site:** [the files of a site](docs/folder-sites.md), [nodes at a glance](docs/nodes.md), [states and tabs](docs/states.md), [lists and rows](docs/lists.md), [motion](docs/motion.md), [charts and shapes](docs/shapes.md) and [forms](docs/forms.md).
- **Go further:** [plug-ins](docs/plug-ins.md), [surfaces](https://docs.culm.dev/surfaces), [generative UI](https://docs.culm.dev/generative-ui) and [reading](https://docs.culm.dev/reading), the `llms.txt` and Markdown twin of each page.
- **Know the limits:** built pages are tested in Chromium only, and [Browsers](docs/overview.md#browsers) lists what a page depends on. [The site policy](https://docs.culm.dev/policy) limits what a page loads and sends, not where a link goes, and on GitHub Pages it is only a `<meta>` tag.

[`Culmjs/docs`](https://github.com/Culmjs/docs) holds the source of the documentation site. [A browser test](packages/tools/__browser__/cuj6.spec.ts) runs a sample application through live data, sign-in, islands and packages in a real browser.

## Contributing

Culm is a beta, made by [Mehdi Yazdani](https://github.com/yazdanimehdi), and reports from real sites help most. To write code, start with a [good first issue](https://github.com/Culmjs/core/labels/good%20first%20issue). [Report a bug or tell us how the beta went](https://github.com/Culmjs/core/issues/new/choose), or read [CONTRIBUTING.md](CONTRIBUTING.md) to work on Culm itself or try an unreleased change. The [code of conduct](CODE_OF_CONDUCT.md) applies to everyone. Report vulnerabilities privately, as [SECURITY.md](SECURITY.md) describes.

## Licence

[MIT](LICENSE), with [third-party notices](THIRD_PARTY_NOTICES) for the built-in icons. The [brand assets](docs/brand) have their own [rules](docs/brand/BRAND-RULES.txt).
