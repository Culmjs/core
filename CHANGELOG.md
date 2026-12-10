# Changelog

All notable changes to the published packages (`@culmjs/core`, `@culmjs/tools`, `@culmjs/surface`, `@culmjs/webmcp` and `culmjs`) are recorded here. The five packages share one version.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html); while the version is `0.0.x`, any release may change the public API, and every such change is listed under **Changed** or **Removed**.

## [Unreleased]

### Added

- **`look.darkBg`, `look.darkInk` and `look.darkBrand`**, each `#rrggbb`, replace the dark scheme's `#16151b`, `#ecebf0` and lightened brand. `checkLook` checks their contrast, and `LOOK_TOKENS` lists them. A document that uses them is refused by beta.3.

### Changed

- **A split text keeps its kerning.** After a `lines`, `words` or `letters` split, each unit is nudged back by the width the split took away, so the text stands where it stood; beta.3 refused such a split (and with it the motion and `unitHover`) whenever a unit drifted by more than 1 px. A split that is still refused (math, SVG, a decorated run other than a plain solid underline, Arabic or Mongolian letters, more than 2,000 elements, a split of Latin text inside a `dir="rtl"` block, or a unit that would change line) now moves the text as one block instead of dropping the motion; `unitHover` lifts nothing then. `TIMELINE_SCRIPT` grew from 7,335 to 7,658 bytes and `PLAYBACK_TIMELINE_SCRIPT` from 4,802 to 5,124, so every build gets a new identity. A words or letters split (more often under `balance`) may be refused when a punctuation mark after a word would end a line; it depends on the width, and the text then moves as one block.
- **`sharedScripts` is 20,443 bytes, up from 20,112,** to hold the 323-byte growth of the timeline script: the largest shared-script page went from 20,107 to 20,430 bytes and keeps 13 bytes of room.
- **The surface client bundle ceiling is 139,370 bytes** (was 136,500). `client.js` grew from 136,274 bytes Brotli in 0.0.1-beta.3 as released (440,400 raw) to 139,367 (451,269 raw); the ceiling was raised each time a change went over it, last to the measured size rounded up to the next 10.

## [0.0.1-beta.3] - 2026-12-09

This release adds features that a page or a host has to ask for: host ceilings for depth and `appScripts`; islands that keep their markup or read their own site; looping motion, blur frames and per-letter hover; pulse and drift; pointer tracking and `follow`; and list, clipboard, scheme and progress actions. It also raises the surface client bundle ceiling.

### Added

- **Host ceilings.** `createRegistry({ limits: { depth, appScripts } })` lets a host raise the nesting depth (a whole number from 12 to 32) and the `appScripts` ceiling (a whole number from 12,000 to 48,000 bytes) for every page built with that registry. Any other value, or another key, makes `createRegistry` throw. The registry holds the values it uses in `registry.limits`, frozen; `HostLimits` is exported from `@culmjs/core` and `@culmjs/core/registry`. The validator, the site and surface rules, the budget check and the `add` operation read it, so every check runs down to the raised depth. `CompileOptions.limits` still takes only `css`.
- **Islands that keep their markup.** An island may set `keep: true`. The host then calls `mount` with the fallback children still in the element, and if `mount` throws or rejects it leaves the element as `mount` left it. The element carries `data-i-keep`. Without `keep`, the element is emptied before `mount` and the fallback is put back on a failure, as before. `keep` is for an in-page island; a framed one ignores it.
- **Islands that read their own site.** An island may set `fetch: "self"`. A page that draws it in the page has `'self'` in `connect-src`, in its `<meta>` policy and, with `compileSite`, in the one site policy and `_headers` for every page, as `worker-src` is. A framed island ignores `fetch`. A compiled page that has one reports `fetch: "self"`. `islands/<name>.json` accepts both keys.
- **Looping motion.** `motion.repeat: "loop"` runs the steps again from the start each time the last one ends. Only a `load` or `enter-view` trigger takes it. A loop always runs on the timeline host, and under reduced motion it holds still.
- **Blur frames.** A motion frame may hold `blur`, from 0 to 100 px, animated as `filter: blur()`. The filter stays after the motion ends, so a blur on a target with a filter of its own (a `filter` style, a `flip` blur, or a shape's shadow, blur or grain) is refused.
- **`unitHover` style.** A text whose motion splits it into letters or words may take `style.base.unitHover: { yPx, color? }`. Each unit lifts by `yPx` (-40 to 40) and takes `color` while the pointer is over it, in CSS only, beside the entrance motion.
- **`pulse` style.** A container may take `style.<layer>.pulse: { kind: "ping" | "beat", ms }`, `ms` a whole number from 600 to 4000. `ping` is a halo in the block's text colour that grows and fades; `beat` is a swell. Both loop forever, in CSS only, and hold still under reduced motion.
- **Pointer tracking.** A `free`, `box`, `row`, `column` or `grid` may take `props.track: true | "page"`. A page with one loads `_culm/pointer.js` (1,036 bytes, its own `pointerScript` ceiling of 1,500, counted in `appScripts`), which writes the pointer's place on the container as `--px`, `--py`, `--pdx`, `--pdy` and `--pin`. Each container holds its own values, so one inside another rests until the pointer enters it. Nothing is written under reduced motion or for a touch. The existing `spotlight` style now follows the pointer. A page that has no tracked container has the same HTML, CSS and policy as before; the new file moves the scripts digest, so every build gets a new identity. `track` is left out of the one-line kind listings, like `image.link`, and shown in the kind's own settings.
- **`follow` style.** A block inside a tracked container may take `style.<layer>.follow: { x?, y?, rotate?, scale?, lag? }` and moves, turns and grows with the pointer, written as the individual `translate`, `rotate` and `scale` properties. It is refused with no tracked container around it, with nothing that moves, beside a motion that animates the same property, or with `scale` beside a `beat` pulse.
- **List, clipboard, scheme and progress actions.** Six trigger actions: `copy` (a node's words, or the page's `address`), `progress` (on the new `scroll` event, which takes nothing else), `filter`, `more` and `turn` (on a list that repeats its rows), and `scheme` (`light`, `dark`, `auto` or `toggle`, kept in `localStorage`). A list may take `chunk` (1 to 50) and `showFirst`; a button `done` and `busy` (1 to 60 characters); a `box`, `row`, `column`, `grid` or `button` a `tag`, which `bind.tag` may fill from a list field. A page that uses one of the actions loads `_culm/tools.js` (3,758 bytes, its own `toolsScript` ceiling of 4,500, counted in `appScripts`), ported from the old engine's list tools without `outline`. A list's filter, more and turn buttons share one state, and the chosen filter button and scheme button are `aria-pressed`. An action that names no such node or list, or a `more` on a list with no `chunk`, is refused at `on.<i>.do`, as is an action in a live list's row, or on a button that holds a state of a name the action reads (`done`, `busy`, `tag`), or when a filtered row holds a state named `tag` or a turned list one named `chunk`; a filter button takes one word as its `tag`; a surface refuses them all. A page with no such action has the same HTML, CSS and policy as before; the new file moves the scripts digest, so every build gets a new identity. The new settings are left out of the one-line kind listings, like `track`. `tag`, `bind.tag`, `chunk`, `done` and `busy` are refused on a node that holds a state of the same name (`label` too, for `done` and `busy`) or sits under a holder of one, because the states script finds a state by the nearest `data-s-<name>`; a beta.2 document cannot hit this.
- **Drifting patterns.** A `pattern` may take `drift: "x" | "y" | "xy"` and `driftMs` (4000 to 120000, absent: 30000). The tiles move by one tile per cycle, forever, in CSS only, and hold still under reduced motion. A drift on a `rings` pattern is refused.

### Changed

- **The surface client bundle ceiling is 136,500 bytes** (was 135,000). `client.js` grew from 132,088 to 136,274 bytes Brotli (426,601 to 440,400 raw).
- **`sharedScripts` is 20,112 bytes, up from 20,000.** The loop grew `TIMELINE_SCRIPT` from 7,214 to 7,335 bytes and `PLAYBACK_TIMELINE_SCRIPT` from 4,681 to 4,802. The largest shared-script page went from 19,986 to 20,107 bytes, inside the new ceiling. `timelineScript` stays 8,192.
- **`pointerScript` (1,500) and `toolsScript` (4,500) are new rows of `BUDGETS`.** Both scripts count in `appScripts`, and the `islandsScript` row stays 3,500 (the host grew from 2,735 to 2,761 bytes). `depth` and `appScripts` keep their defaults, 12 and 12,000, and a host may raise them.
- **Type changes.**
  - `Registry.limits` is a required member, so a host that builds its own `Registry` object must add it.
  - `Page.pointer` is a required member in `@culmjs/tools`, so a host that builds its own `Page` must add it.
  - `TriggerEvent` gained `scroll`, and `TriggerDo` gained `copy`, `progress`, `filter`, `more`, `turn` and `scheme`.
  - `PropField.type` gained `'track'`, and `PropField.minLength` is new.
  - `CompiledPage` gained `fetch`, present when the page draws an island with `fetch: "self"`.
  - Every `RESOURCE_LIMIT_EXCEEDED` problem from the budget check carries `measured` and `limit`.
- **`connect-src 'self'`** is in the policy of a page that draws an island with `fetch: "self"`; without one, `connect-src` is as it was.

### Compatibility

A page that uses none of the new features compiles to the same HTML, CSS and policy as under beta.2. Two things move: the build identity, and the hash or integrity of a shared host script the page loads (the timeline script grew by 121 bytes and the islands host by 26). A page with in-page islands counts those 26 bytes against `appScripts`, so a beta.2 page within 26 bytes of the 12,000 default now gets the budget problem. Beta.2 already refused a tree 13 deep, so the default depth is the same.

### Known limits

- The five opt-in app scripts total 14,965 bytes, and live, navigation, islands and tools together are 13,929, so both are over the default `appScripts` of 12,000 before any island module. On the default registry, a page with swap navigation, a live list, an island and a copy button is reported with `RESOURCE_LIMIT_EXCEEDED` at `appScripts` (`compilePage` still returns the page, and `culm build` refuses it). A host that offers such pages raises `limits.appScripts`.
- The address of a filtered view, `#tag=<word>`, names a tag and no list, so a page with two filtered lists cannot restore both selections from a link.
- A page with a tracked container or a list tool is loaded in full under `navigation: "swap"`, because the pointer and tools scripts wire their nodes only as the page loads. One in the header or footer is on every page, so no page of that site is swapped.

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

[Unreleased]: https://github.com/Culmjs/core/compare/v0.0.1-beta.3...HEAD
[0.0.1-beta.3]: https://github.com/Culmjs/core/compare/v0.0.1-beta.2...v0.0.1-beta.3
[0.0.1-beta.2]: https://github.com/Culmjs/core/compare/v0.0.1-beta.1...v0.0.1-beta.2
[0.0.1-beta.1]: https://github.com/Culmjs/core/compare/v0.0.1-beta.0...v0.0.1-beta.1
