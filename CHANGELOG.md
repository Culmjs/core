# Changelog

All notable changes to the published packages (`@culmjs/core`, `@culmjs/tools`, `@culmjs/surface`, `@culmjs/webmcp` and `culmjs`) are recorded here. The five packages share one version.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html); while the version is `0.0.x`, any release may change the public API, and every such change is listed under **Changed** or **Removed**.

## [Unreleased]

### Added

- **Looping motion.** `motion.repeat: "loop"` runs the steps again from the start each time the last one ends. Only a `load` or `enter-view` trigger takes it. A loop always runs on the timeline host, and under reduced motion it holds still.
- **Blur frames.** A motion frame may hold `blur`, from 0 to 100 px, animated as `filter: blur()`. The filter stays after the motion ends, so a blur on a target with a filter of its own (a `filter` style, a `flip` blur, or a shape's shadow, blur or grain) is refused.
- **`unitHover` style.** A text whose motion splits it into letters or words may take `style.base.unitHover: { yPx, color? }`. Each unit lifts by `yPx` (-40 to 40) and takes `color` while the pointer is over it, in CSS only, beside the entrance motion.
- **`pulse` style.** A container may take `style.<layer>.pulse: { kind: "ping" | "beat", ms }`, `ms` a whole number from 600 to 4000. `ping` is a halo in the block's text colour that grows and fades; `beat` is a swell. Both loop forever, in CSS only, and hold still under reduced motion.
- **Pointer tracking.** A `free`, `box`, `row`, `column` or `grid` may take `props.track: true | "page"`. A page with one loads `_culm/pointer.js` (983 bytes, its own `pointerScript` ceiling of 1,500, counted in `appScripts`), which writes the pointer's place on the container as `--px`, `--py`, `--pdx`, `--pdy` and `--pin`. Nothing is written under reduced motion or for a touch. The existing `spotlight` style now follows the pointer. A page that has no tracked container has the same HTML, CSS and policy as before; the new file moves the scripts digest, so every build gets a new identity. `track` is left out of the one-line kind listings, like `image.link`, and shown in the kind's own settings.
- **`follow` style.** A block inside a tracked container may take `style.<layer>.follow: { x?, y?, rotate?, scale?, lag? }` and moves, turns and grows with the pointer, written as the individual `translate`, `rotate` and `scale` properties. It is refused with no tracked container around it, with nothing that moves, beside a motion that animates the same property, or with `scale` beside a `beat` pulse.
- **List, clipboard, scheme and progress actions.** Six trigger actions: `copy` (a node's words, or the page's `address`), `progress` (on the new `scroll` event, which takes nothing else), `filter`, `more` and `turn` (on a list that repeats its rows), and `scheme` (`light`, `dark`, `auto` or `toggle`, kept in `localStorage`). A list may take `chunk` (1 to 50) and `showFirst`; a button `done` and `busy` (1 to 60 characters); a `box`, `row`, `column`, `grid` or `button` a `tag`, which `bind.tag` may fill from a list field. A page that uses one of the actions loads `_culm/tools.js` (2,982 bytes, its own `toolsScript` ceiling of 4,500, counted in `appScripts`), ported from the old engine's list tools without `outline`. An action that names no such node or list, or a `more` on a list with no `chunk`, is refused at `on.<i>.do`; a surface refuses them all. A page with no such action has the same HTML, CSS and policy as before; the new file moves the scripts digest, so every build gets a new identity. The new settings are left out of the one-line kind listings, like `track`. `tag`, `bind.tag`, `chunk`, `done` and `busy` are refused on a node that holds a state of the same name (`label` too, for `done` and `busy`) or sits under a holder of one, because the states script finds a state by the nearest `data-s-<name>`; a beta.2 document cannot hit this.
- **Drifting patterns.** A `pattern` may take `drift: "x" | "y" | "xy"` and `driftMs` (4000 to 120000, absent: 30000). The tiles move by one tile per cycle, forever, in CSS only, and hold still under reduced motion. A drift on a `rings` pattern is refused.

### Changed

- The surface client bundle ceiling is 136,500 bytes (was 135,000). The list tools' validation and element code grew `client.js` from 134,548 to 135,477 bytes Brotli.
- **`sharedScripts` is 20,112 bytes, up from 20,000.** The loop grew `TIMELINE_SCRIPT` from 7,214 to 7,326 bytes and `PLAYBACK_TIMELINE_SCRIPT` from 4,681 to 4,793. The largest shared-script page went from 19,986 to 20,098 bytes, so the ceiling rose by exactly the 112-byte growth. `timelineScript` stays 8,192. A page that loads the timeline gets a new inline-script hash in its policy, and every build gets a new identity.

## [0.0.1-beta.2] - 2026-12-08

This release adds four compile options to `compilePage` and `compileSite`, so that a product which compiles Culm pages inside its own service can extend a page without weakening its hash-only content security policy. It also adds three form providers to `embed`, and fixes island modules being refused under Chrome 158.

### Added

- **`head` compile option.** It writes tags of the product's own into every page's `<head>`, in every mode, after the title and before the style. Only tags that cannot run a script or change the policy are taken:
  - a `link` whose `rel` is `canonical`, `alternate`, `icon`, `apple-touch-icon`, `me`, `author`, `license`, `privacy-policy` or `terms-of-service`;
  - a `meta`, unless it has `http-equiv` or `charset` or is `name="viewport"`;
  - a `script` of type `application/ld+json` whose content is a `json` raw node. Its text is escaped so it cannot close its tag.

  Attribute names must be lower case, and none may start with `on`.

- **`hostScripts` compile option.** Each text is written as its own classic inline `<script>` at the end of `<body>`, after Culm's own tags, and its SHA-256 hash is listed in `script-src`.
  - Host scripts are written in live and measure modes only; the editing canvas runs none.
  - A text containing `</script` (in any case), `<!--`, a carriage return or a NUL is refused. The browser would otherwise end the element early, or parse or hash different bytes and block the script without a message.
  - A page with host scripts always loads in full under `navigation: "swap"` (`data-n="0"`), so a swap can never skip a host script.
  - Host scripts count toward neither the page's element counts nor `stats.scriptBytes.appScripts`. They are reported apart, as `stats.scriptBytes.host`.
- **`frameOrigins` compile option.** It adds the origins of the product's own frames to `frame-src`. Each must be a plain `https:` origin or, for local development, `http://localhost` or `http://<name>.localhost`, with or without a port. Paths, queries, fragments, credentials, trailing slashes, upper case and other `http:` hosts are refused.
- **`alternates` compile option.** It takes the page in each of the document's `languages`, as `{ code, href, name }`. Culm writes each as `<link rel="alternate" hreflang="…" href="…">` in every mode, right after the `head` tags.
  - `code` must be one of the document's `languages`, and each code appears once.
  - `href` must be a local path or an `https://` address.
  - `name` is 1 to 40 characters.
- **Languages menu.** A `menu` with `which: "languages"` lists the alternates.
  - Each link carries `lang` and `hreflang`. It also carries `dir` when its language runs the other way from the page's.
  - The alternate whose code is the page's language gets `aria-current="page"`.
  - As a dropdown (`as: "dropdown"` or `foldOn: "phone"`), the button reads the current language's name.
- **Form embeds.** `embed` gains three providers: `google-forms`, `tally` and `calendly`. Each has a strict ID pattern; an ID that would leave its URL template (`../`, `?`, `#`, `%2F`, a newline, or a second `/` for Calendly) is refused.
- **`EmbedSpec.form`.** It marks a provider whose frame holds a form the visitor submits. A product's frame script can read it to add `allow-forms` to that provider's sandbox and no other. A form provider's link reads "Open …" and has no poster image.
- **The embed table is public.** `EMBEDS`, `EmbedSpec`, `EMBED_PROVIDERS`, `EMBED_ORIGINS`, `embedUrl` and `embedIdOk` are exported from `@culmjs/core` and `@culmjs/core/document`.
  - `EMBEDS` and each of its rows are frozen, because the site policy's `frame-src` is built from them.
  - `EMBED_PROVIDERS` and `EMBED_ORIGINS` are frozen and typed `readonly string[]`.

### Fixed

- **Island modules refused under Chrome 158.** Chrome 158 checks an island's `import()` against the policy even when the page already loaded that module with a `<script type="module">` tag. A hash-only `script-src` allows such a request only by the integrity it carries, so every in-page island was refused and stayed on its fallback.
  - A page that draws an in-page island now writes one inline `<script type="importmap">` before its module tags. The map gives each module's address its integrity, and its own hash is listed in the policy.
  - A module the page did not load is not in the map, and is still refused.

### Changed

- Pages that draw an in-page island carry one more inline script, the import map, and one more hash in `script-src`. A site built with beta.1 changes its pages, `_headers`, `firebase.json` and `vercel.json` when it is rebuilt, and nothing else.
- `compileSite` passes `frameOrigins` and the `hostScripts` hashes into the site's one policy, so every page's `<meta>` and `_headers` agree.

### Known limits

- `compileSite` gives every page the same `head` and `alternates`. A product whose pages need their own head tags or their own addresses in each language compiles each page with `compilePage`.
- With `navigation: "swap"`, a swap keeps the `head` tags and alternate links of the first page loaded, even when each page is compiled with `compilePage`. A product that needs each page's own head tags leaves `navigation` unset.
- `culm build`, `culm dev` and the MCP tools pass none of the four new options. A languages menu therefore draws nothing there, not even on the editing canvas.
- Culm writes no script that turns an `embed` link into a frame. A product that wants the frame passes its own script through `hostScripts`.

### Upgrading from 0.0.1-beta.1

Nothing to change: every new option is optional. A site compiled without the new options is what beta.1 wrote, with two exceptions: the island import map described under **Changed**, and the framework version recorded in the build manifest.

## [0.0.1-beta.1] - 2026-12-07

The first beta published to npm by the release workflow.

[Unreleased]: https://github.com/Culmjs/core/compare/v0.0.1-beta.2...HEAD
[0.0.1-beta.2]: https://github.com/Culmjs/core/compare/v0.0.1-beta.1...v0.0.1-beta.2
[0.0.1-beta.1]: https://github.com/Culmjs/core/compare/v0.0.1-beta.0...v0.0.1-beta.1
