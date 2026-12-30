<p align="center">
  <a href="https://culm.dev">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Culmjs/core/main/docs/brand/culm-logo-reverse.svg">
      <img src="https://raw.githubusercontent.com/Culmjs/core/main/docs/brand/culm-logo.svg" alt="Culm" width="240">
    </picture>
  </a>
</p>

# @culmjs/tools

The `culm` command line and the tools behind it, for [Culm](https://culm.dev), the JavaScript framework for websites that an agent builds. A folder of JSON files becomes a site that an agent can edit and Culm compiles to static HTML and CSS.

<p>
  <a href="https://www.npmjs.com/package/@culmjs/tools"><img alt="npm" src="https://img.shields.io/npm/v/@culmjs/tools/beta?label=npm%20beta&color=FF9400&labelColor=262626"></a>
  <a href="https://github.com/Culmjs/core/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/Culmjs/core/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/Culmjs/core/blob/main/LICENSE"><img alt="MIT licence" src="https://img.shields.io/badge/licence-MIT-FF9400?labelColor=262626"></a>
</p>

[Website](https://culm.dev) · [Documentation](https://docs.culm.dev) · [Source](https://github.com/Culmjs/core) · [Issues](https://github.com/Culmjs/core/issues)

## Get started

Needs Node.js 22.18 or later. This is a beta, published under the `beta` tag.

```sh
npx -p @culmjs/tools@beta culm init my-site
cd my-site
npm install
npm run dev
```

`init` writes a blank one-page site with a `package.json` that depends on the Culm packages it needs. Its scripts run the installed command: `npm run dev`, `npm run check` and `npm run build`. Run any other command as `npx --no culm <command>`; `--no` keeps npx from installing a package named `culm` from npm when the site has no install.

To let an agent edit the site, add a stdio MCP server to your agent host: command `<site>/node_modules/.bin/culm`, arguments `["mcp"]`, working directory the folder that holds `culm.json`.

## Commands

```text
culm init <folder> [--from folder]
                                    write a blank one-page site into a new or empty folder
culm dev [--port n]                 serve the site on 127.0.0.1 (default port 4321), recompile on save
culm build [--fresh]                write the compiled site to the output folder; --fresh compiles
                                    every page, also those that did not change
culm check [--chrome path] [--classes 1,2,3] [--pages a,b] [--widths 1280,834,390] [--no-states]
                                    validate, then measure every page in Chrome
                                    (in a package folder, one with culm-package.json: validate the package)
                                    --plugin <folder> on dev, build and check runs the plug-in you are writing
                                    in that folder, with your rights; give it again for another
                                    culm check --plugin . in the folder of a plug-in, with no site there, tries
                                    each of its blocks on an empty page
culm add <spec>                     copy a package, name@1.2.3 or git+https://host/repo.git#<commit>, into
                                    packages/ and wait for a person to approve it; nothing of it runs
culm add font <family> [--weights 400,700] [--italic]
                                    fetch a Google font and its licence into fonts/
culm add icon <set:name> …          fetch Iconify icons, such as lucide:camera, with the licence of their set
culm approve <name>                 a person at a terminal approves an added package: it prints what the package
                                    holds and asks for its name, typed; with no terminal it exits 2 (no flag skips it;
                                    a shell with a pseudo-terminal could still type the name, see docs/app/packages.md)
culm agents on|off [--name text]    turn the site's declared tools on (a person at a terminal, who types the
                                    site's name; with no terminal it exits 2, unless --name gives the site's
                                    name and culm.json holds "agents": { "mayTurnToolsOn": true }) or off
culm expand <file> <id>             rewrite the short form <id> in <file> as its nodes
culm render [spec.json | page] --out <file> [--id node] [--size name|WxH] [--scale 1-4]
            [--format png|webp|svg] [--transparent] [--dark] [--chrome path]
                                    export a standalone node, page or shape as PNG, WebP or SVG; --id exports one
                                    node of the page and reports only the findings inside it; --size is
                                    square, og, poster, story, wide, icon or WIDTHxHEIGHT (16 to 4096 each,
                                    default 1200x630); a width of 600 or less draws the phone layout,
                                    1024 or less the tablet layout; --dark uses the dark scheme
culm schema                         write culm.schema.json in the project folder
culm mcp [--port n] [--chrome path] [--full | --sections]
                                    serve 6 JSON tools by default (--full exposes all 12 tools;
                                    --sections serves 5 tools with short write receipts) over stdio;
                                    --port also opens a local port with a token; a folder server
                                    also offers add_package (it cannot approve)
culm --version                      print the version of @culmjs/tools
culm --help                         print the commands
```

A package is used as `{ "use": "<package>/<component>" }` once approved. `culm.json` holds a person's words about each package, by hand:
`"packages": { "shop": { "sources": { "products": "products" }, "trusted": true } }` binds each live source the package asks for to a
source of `site.json`; `trusted` only permits an island of the package to run in the page when a node asks for it with `run: "in-page"`
(the default stays a frame). A package's source name must equal the site's source name until the page's broker maps names, so bind
`products` to `products`. A build fails for any package whose files differ by one byte from the approved ones, and for a use of a
package that is not approved.

Exit codes: 0 done, 1 problems or findings, 2 wrong usage, no browser, or no terminal for `culm approve` or `culm agents on`. Run a command from the project folder (the one holding `culm.json`).

## Browser

`culm check` and the MCP `measure` tool drive Chrome or Chromium themselves over the DevTools protocol; no browser library is installed and nothing is downloaded. The browser is, in order: the `--chrome` option or `CULM_CHROME`, a Chromium that `npx playwright install chromium` left on disk, the system Chrome. With none of them a check reports `MEASUREMENT_INCOMPLETE` and names these three ways. If Chrome is found but does not start, the message ends with what Chrome itself wrote. On Linux, Chrome run by a user who is not root needs unprivileged user namespaces for its sandbox; where the system restricts them (Ubuntu 23.10 and later, some containers) Chrome closes with `No usable sandbox`. Give that Chrome an AppArmor profile that allows them, or run `sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0`. Culm passes `--no-sandbox` only when it runs as root, and has no option to turn the sandbox off otherwise.

## Exports

`@culmjs/tools` exports thirteen names: `openProject`, `fileStore`, `folderMcpOptions` (the options `culm mcp` serves a folder with; `{ local: true }` as the fifth argument, `folderMcpOptions(dir, project, undefined, undefined, { local: true })`, honours the `agents.mayTurnToolsOn` setting and offers `add_package`; without it, neither), `loadFolder`, `buildSite`, `runMeasure`, `measureSince`, `authoringSchema`, `createMcpServer`, `protect`, `toolsOnGuard`, `renderImage` and `approvePackage` (the function a product's own approval screen calls; it takes a callback that must ask a person). A product's own server must chain both `protect` and `toolsOnGuard`.

It also exports five types: `Project` (what `openProject` returns), `Loaded` and `LoadOptions` (the result and the options of `loadFolder`), `McpOptions` (what `createMcpServer` takes and `folderMcpOptions` returns) and `FolderSnapshot` (one consistent read of a folder's head, data, limits, trackers and asset hashes for `measure`, `render` and `build`).

The sub-path `@culmjs/tools/cli` exports `main(argv)`, the function the `culm` command runs. The [`culmjs`](https://www.npmjs.com/package/culmjs) package calls it, so `npx culmjs init my-site` does what `culm init my-site` does.

It needs `@culmjs/core` as a peer dependency. Its type declarations name Node's own types (`node:stream`, `NonSharedBuffer`), so a TypeScript project that imports it with `skipLibCheck` off also needs `@types/node`; version 22 was checked. See [folder sites](https://github.com/Culmjs/core/blob/main/docs/folder-sites.md) and [the MCP reference](https://github.com/Culmjs/core/blob/main/docs/mcp.md) for the folder format and the agent tools.
