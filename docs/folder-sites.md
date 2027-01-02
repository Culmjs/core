# Folder sites

A folder site is a Culm site kept as a folder of JSON files. A person edits the files in any editor. An agent changes them through the MCP server. `@culmjs/tools` loads the folder into the canonical document, writes changes back into the same files, serves the site while you edit, builds it, and measures it in a browser.

Every error and every measure finding on a folder site names a file and a line.

This page is the reference for the folder and its files. For the agent side, see [mcp.md](mcp.md). For the document model underneath, see [overview.md](overview.md).

## The folder

```text
my-site/
  culm.json          plug-in package names (or names with a subpath), output folder
  site.json          name, look, styles, fonts, languages, header, footer
  pages/*.json       one page per file
  pieces/**/*.json   reusable subtrees with named settings
  blocks/*.json      blocks written as data
  data/<source>.json rows for a data source
  islands/<name>.js  an island's module (minified when loaded), and <name>.json its descriptor (see app/islands.md)
  packages/<name>/   a package, copied by `culm add` and approved by a person (see app/packages.md)
  culm.lock.json     what each package is, and whether a person approved it
  assets/            files the pages use (copied to assets/ in the output)
  fonts/             font files (the ones the site uses are copied to _fonts/ in the output)
  .culm/             Culm's own record; not edited by hand
```

A project is a folder with a `culm.json`. Every `culm` command run outside one stops with one problem that names `culm.json`.

All files are JSONC: JSON with comments. Culm keeps your comments, key order and indentation when it writes (see "What is kept when Culm writes").

Every JSON and Markdown file is UTF-8, with or without a byte order mark. A file in another encoding (Latin-1, UTF-16) is refused by name, `pages/home.json is refused: it is not UTF-8 text. Save it as UTF-8.`, by `check`, `build` and every write, since an edit of it would lose letters. The modules in `islands/` are not checked: Culm never writes them.

`culm init <folder> [--from folder]` writes a blank one-page site (`culm.json` with no plug-in, `site.json` and `pages/home.json`) into a new or empty folder (`npx -p @culmjs/tools@beta culm init my-site`, then `npm install`; to use a checkout of the repository in place of npm, see "First run" in [overview.md](overview.md#first-run) for `--from .pack`). A folder that holds anything else than `package.json`, `package-lock.json` and `node_modules`, hidden files included, is refused; a `package.json` that is there stays as it is, and the command prints what it needs. It also writes a `package.json`, a `culm.schema.json`, a `.gitignore` and a `.gitattributes` that holds `packages/** -text`: an approval is of a package's bytes, and without that line a checkout with `core.autocrlf` rewrites them.

`culm init` lists the files it wrote with forward slashes, including on Windows. If a write fails, it removes the empty folders it created and leaves existing folders in place.

## The files

### `culm.json`

```jsonc file=culm.json
{
  "$schema": "./culm.schema.json",
  "plugins": [], // package names, or <package>/<subpath>, imported from this folder's node_modules
  "out": "dist", // where `culm build` writes
  // where the site is served, which decides how its policy is sent: "netlify" | "cloudflare" | "vercel" | "firebase" | "github-pages" | "other"
  // "host": "netlify",
  // what a person says of each package: the sources it is bound to, and whether it may run in the page (see app/packages.md)
  // "packages": { "shop": { "sources": { "products": "products" } } },
  // optional Stage 4 GPU shader + WASM field support:
  // "features": { "gpu": true, "llms": true, "feed": { "source": "articles", "title": "{title}", "link": "/articles/{slug}", "date": "{date}" } },
  // optional AI image generator for `image.generate` / `bgImage.generate` (cached in assets/gen/):
  // image generation is off until this key exists (an empty object `{}` is enough); a stray API key in the environment alone never starts it:
  // "images": { "provider": "gemini" | "openai" | "higgsfield" | "http", "model"?: "...", "endpoint"?: "..." }
  // a person's word that an agent may turn the site's declared tools on (see app/actions.md):
  // "agents": { "mayTurnToolsOn": true },
  // the ceilings a site may move: the CSS of a page, in bytes (default 40,000), or false for none; its nesting depth (default 12, up to 32); its app scripts in bytes (default 13,508, up to 48,000):
  // "limits": { "css": 64000, "depth": 18, "appScripts": 24000 },
  // the icon every page names in its head: a file under assets/ ending in .ico, .svg or .png:
  // "favicon": "assets/favicon.ico",
  // where each static form posts to, by its formId ("Contact" for a form that names none):
  // "forms": { "Contact": "https://forms.example/f/abc", "Sign in": { "to": "/sign-in", "passwords": true } },
  // verification tags for the head of every page: meta tags only:
  // "head": [{ "meta": { "name": "google-site-verification", "content": "…" } }],
  // trackers: every key is judged (see the bullet below):
  // "analytics": {
  //   "plausible": { "domain": "example.com", "api": "https://stats.example.com" }, // api optional, default https://plausible.io
  //   "umami": { "website": "<uuid>", "api": "https://umami.example.com", "path": "/api/send" }, // api and path optional
  //   "vendors": { "ga4": "G-XXXXXXXXXX", "gtm": "GTM-XXXXXXX", "metaPixel": "123456789012345", "fathom": "ABCDEFGH", "cloudflare": "<32 hex digits>" },
  //   "widenPolicy": true, // required when vendors names any
  //   "consent": "ask" // "ask" (default when vendors names any) or "none"
  // }
}
```

- `plugins` lists plug-in packages by bare name (`my-plugin`, `@scope/my-plugin`), or by package name and subpath (`my-plugin/nova`, `@scope/my-plugin/nova`). Culm imports each from the package's folder, `<folder>/node_modules/<package>`, and registers its default export. A bare name is read from the package's `exports["."]` (or its `main`); `<pkg>/<sub>` is read from `exports["./<sub>"]` only, as a string or a conditions object, with no `main` and no guessing at a file, so a subpath the package does not export is refused with a sentence naming the package and the subpath (a package whose `exports` is a string has no subpaths; a pattern key such as `./x/*` is not followed). A subpath is one or more parts of the characters of a package name, none starting with `.`, so `..`, `.` and an empty part are refused. Every other check is the same for both forms: installed in `node_modules`, outside the project, an entry to import, a plug-in as its default export. A path, an absolute path or a package that exists only in a parent folder is refused with a problem at that line. A project therefore has a `package.json` and installs `@culmjs/tools` and its plug-ins with npm.
- `features.gpu`: enables `contours`, `ripple_field`, and site-local `effects/<name>.json` + `<name>.frag` shaders (`customEffects` in `site.json`). Built sites emit lazy `_culm/gpu.js` (8,177 bytes in this version, loaded with SRI outside reduced motion / `Save-Data`), record `wasmModules` in `culm-manifest.json`, and grant `worker-src blob:` and `'wasm-unsafe-eval'` in `_headers` only when rendered pages require them.
  - A shader draws in a canvas of its own inside its region, behind the content, so it scrolls, clips, pins, turns and fades with the region. It keeps what it has drawn while the region is out of the window or the tab is hidden.
  - When a filter, a blend or another shader stops one, all shaders of the page stop in the same picture and none starts for half a second, so that no loop, and no row of cards that passes over a shader, can make a place on the screen flash. One that leaves the window, or a hidden tab, stops no other. So keep shader blocks that move apart from other shaders: in our test, a card that passed over another one every 300 ms left the page's third shader drawing in 15% of the pictures, and one every 2.5 seconds in 82%.
  - A block with fine stripes, drawn by a shader or in a picture, must not move fast: keep it under two stripes a second past any point. More than about three stripes a second passes the limit for light changes. The same holds for a dark block that passes over a light one again and again.
  - A shader's own quality follows the visitor's machine: it starts at a quarter of the size, doubles after 60 quick frames, and halves after eight slow ones, down to an eighth. When that is still too slow, every shader on the page rests for 10 seconds, then twice as long each time, and starts again; the next page waits out the same rest. When one drawing takes longer than 1.5 seconds to come, the first one too, or the browser has no WebGL 2, the shaders of that page end and each region keeps its own background until the page is loaded again.
  - A shader is drawn at the pixels of the screen, two for each CSS pixel at most, and all shader regions of the page share 8,388,608 pixels, those out of the window too, each counted in the size it has before a scale: when they are larger, each is drawn smaller and enlarged. One section of 1,440 × 900 is sharp on a screen of scale 2; a region that fills a window of 2,560 × 1,440 there is drawn at 1.41 pixels for each CSS pixel (3,620 × 2,036, enlarged to 5,120 × 2,880); six sections of 1,440 × 900 are drawn at one. So many large shaders on one page are drawn less finely. That goes in steps, each with half of the pixels of the last, and does not go back up until the page is loaded again. In the source, `u_resolution` is the size of the region in CSS pixels, and `u_pointer` is the pointer in the region, from 0 to 1 like `uv` (the middle, `0.5, 0.5`, until it moves).
  - A region may have a border, round corners, a clip, a transform, opacity, `position: sticky`, blocks that lie over it and text that is split. It is a layer of its own (`isolation: isolate`): a block in it cannot lie over a block outside that comes later. What keeps a region at its own background is a filter other than a blur on the region, on a block around it or in it; a backdrop filter other than a blur over it; and a blend mode (`grain` on the region counts). Those could turn a small change of light into a flash. A blend can reach every region of the page, wherever its block is, because its children and its shadow may lie far outside its box. To keep both the blend and the shader, put the blend in a block that does not hold the shader and is a layer of its own: a `free` block, or one with `grain`. The blend then mixes with what is in that block only. That holds in Chrome and Edge, on a secure page: over `https`, or on `localhost`. On plain `http` it does not hold in Chrome either, so a preview that a phone opens by the computer's address on your own network shows the shader's own background. Safari lets such a blend out of its block in some cases and Firefox was not measured, so there any blend that is shown stops every shader of the page, and visitors see the shader's own background; `culm build` and `culm check` say so, once for a page; the `measure` tool of `culm mcp` does not. No block holds the blend of an open popover or dialog, in any browser: it lies above the page, so the shaders stop while it is open. A blend that a plug-in's own CSS puts on a dialog's `::backdrop`, or on a `::before` or `::after`, is not seen: do not write one on a page with a shader. Of two shader regions that overlap, only the first draws, for the same reason. A page of 2,000 elements or more, counting one for each region, runs no shader. `culm check` reports each as `motion-refused`, with the block that gives the reason. The limit on flashes holds for light and dark; for a strong red it has a gap that a flash analyzer finds: see [gpu/flash-analysis.md](gpu/flash-analysis.md#what-the-limiter-does-not-do-for-red).
  - **Words over a shader are yours to check.** `culm check` measures contrast with motion reduced, so the shader is off and the words are read over the region's own background. It passes a page whose drawing makes them vanish. Look at the page while the shader plays, for a minute, on a phone and on a desktop, and with the pointer on the words if the source reads `u_pointer`. Where the words get hard to read, dim the drawing under them in the source: by the shape of the region (`u_resolution.x / u_resolution.y`), since words that fill the left half on a desktop fill the whole width on a phone. Or put the words on a panel, a block with a `bg` of its own.
  - `ripple_field` drops one wave when it starts and is a flat, even grey after about 3 seconds at `speed` 1. It takes no colours. For a drawing that goes on, use `contours` or a source of your own.
- `features.llms`: writes a Markdown twin of each page (`index.html.md`, `about/index.html.md`), which the page names in its head, and at the site root `llms.txt`, a list of them, and `llms-full.txt`, all of them in one file. New projects (`culm init`) have it on; an existing `culm.json` without it stays off, and then the build output is byte-equal to a build before the setting existed. See [app/reading.md](app/reading.md).
- `features.feed`: writes `feed.xml` (RSS 2.0), which every page names in its head, with one item for each row of a data source: `{ "source": "articles", "title": "{title}", "link": "/articles/{slug}", "description": "{dek}", "date": "{date}" }`. The texts name fields of the row in braces; `description` and `date` are optional. A date is a real day, `2026-12-26`, or a time with its zone, `2026-12-26T09:00:00Z`; the newest item comes first, and the feed holds 50. It needs `url` in `site.json`. A field the source does not have, an empty title, a link that is no address or a date that cannot be read stops the build and names the row; a link to a page the site does not have is only said.
- `host` says where the built site is served. It decides how the site policy and the pages' `cache` are delivered: `_headers` for every host, plus `vercel.json` or `firebase.json` for those hosts, and `meta-only` for `github-pages`, which cannot send a header; that build also writes `.nojekyll`, so GitHub Pages serves `_culm/` and `_fonts/`. Every address in the output starts at the root (`/assets/…`), so the site must be served at the root of its origin, not at a path such as `user.github.io/repo/`. See [app/policy.md](app/policy.md).
- `packages` is a person's word about each package in `culm.lock.json`: `sources` binds each source the package asks for to a source of `site.json`, and `trusted: true` lets an island of the package run in the page when a node asks. It is written by hand; no operation writes it, and each key and value is judged and located. See [app/packages.md](app/packages.md). An approved package that asks for a source with no binding here is a problem in `culm.json` that stops every command, `culm mcp` and `culm schema` included, so write the binding when you approve: `culm add` and `culm approve` print the lines for each source that is not bound yet, such as `"packages": {"shop":{"sources":{"products":"products"}}}`, and `site.json` must declare a live source of the name it is bound to. To remove a package, by hand: take every `{ "use": "<name>/…" }` out of the pages, delete `packages/<name>/`, delete its entry under `packages` in `culm.lock.json`, and delete its entry under `packages` here. An entry left here for a package the lock no longer lists is a problem.
- `limits.css` moves the page budget for CSS (40,000 bytes by default): a whole number from 1 raises or lowers it, `false` removes it. The build, `culm dev`, `culm check`, the `measure` tool and `describe` (its `ceilings.page.css`) all use it. A page over its ceiling is refused with `RESOURCE_LIMIT_EXCEEDED` naming `css`, and compiles nothing. The skip link's rule (200 bytes, written only on a page whose header shows a menu) and the cookie prompt's rule (427 bytes, written only on a page with `analytics.consent: "ask"`) are not counted, because Culm adds them for accessibility and visitor choice (`checkBudgets` reports the counted CSS without them). A larger ceiling means larger blocking CSS on every page that uses it, so first paint gets slower; the published comparisons were measured under the earlier default of 16,000 bytes. `limits.depth` (a whole number from 12 to 32) and `limits.appScripts` (a whole number from 13,508 to 48,000) raise the nesting and app-script ceilings the same way; they go to the registry, so they bind every command that loads the folder. Any other key is refused with `Unknown limit. A site can change css, depth and appScripts.`, and a value out of range with `limits.<key> must be a whole number from <from> to <to>.` followed by what to do: below the minimum, `A limit can only be raised: raise it to at least <from> or remove it.`; otherwise `Use a whole number in that range or remove it.` Elements and the other budgets keep theirs. `culm mcp` changes only `css`, through the `limits` operation (see [mcp.md](mcp.md)); the rest, and `false`, stay a person's edit. Written by hand, judged and located like the rest.
- `favicon` names the icon of the site: a file under `assets/` ending in `.ico`, `.svg` or `.png`, such as `assets/favicon.ico`. Every page then has one `<link rel="icon">` in its head, addressed as images are (`/assets/favicon.ico`); that tag counts toward the page's element room for live rows, and changing `favicon` changes `manifest.build`. An absolute path, `..`, a web address or another file type is refused at its place in `culm.json`, and the build refuses a site whose favicon file is missing. The build, `culm dev`, `culm check`, `culm render` and the `measure` tool all use it. Without it a page names no icon and its bytes are the same as before the setting existed.
- `forms` gives a static form (one with no `live`) the address it posts to. Each key is the `formId` of a form, `Contact` for a form that names none, and each value is an `https:` address, a path of the site such as `/send`, or `http://localhost` for a test. A form that holds a password field is refused until its entry is written `{ "to": "…", "passwords": true }`, which says that the address is a sign-in service. The policy of the pages allows each address in `form-action`. A form with no entry posts to its own page, which a static host does not answer: `culm build` and `culm check` name it. The file is written by hand; no operation writes it.
- `head` lists tags that every page carries in its `<head>`, after the title and before the style. In this release each entry is a `meta` tag, `{ "meta": { "name": "…", "content": "…" } }`, for the verification tags that search engines and ad networks ask for (`google-site-verification`, `facebook-domain-verification`, `p:domain_verify`, `msvalidate.01`). An entry with a `link`, a `script` or any other key is refused at its place with a sentence that says only a `meta` is allowed, and so is a `meta` with a key other than `name` and `content`. A `meta` named `viewport` (in any case) is refused at its `name`, because Culm writes the page's own viewport tag; `http-equiv` and `charset` are refused at their key. A `meta` named `referrer` or `color-scheme` is allowed and applies to the whole page, so a person sets it knowingly. The build, `culm dev`, `culm check`, `culm render` and the `mcp` tools all take it from one place, so their pages agree.
- `analytics` names the trackers of the site, and every key and value is judged and located; an unknown key is a problem at that key, never ignored. `plausible.domain` is a host name; `plausible.api` and `umami.api` are an `https:` origin with no path (`http://localhost` is allowed for testing); `umami.website` is the website's UUID; `umami.path` starts with `/` and holds lower-case letters, digits, dashes and underscores (default `/api/send`). `vendors` takes only IDs, each held to its vendor's form: `ga4` `G-` and 4 to 20 capital letters or digits, `gtm` `GTM-` and 4 to 12, `metaPixel` 6 to 20 digits written as text, `fathom` 4 to 12 capital letters, `cloudflare` 32 lower-case hexadecimal digits. A vendor's script comes from another site, so `vendors` is refused unless `"widenPolicy": true` is also there: the opt-in is a deliberate second word. `consent` is `"ask"` or `"none"`. `plausible` and `umami` change the site: every page then loads `_culm/beacon.js` (a file with its own hash, [app/policy.md](app/policy.md)), which sends one page view when the page loads and one for each in-place swap, back and forward included, to the provider (Plausible's `<api>/api/event`, Umami's `<api><path>`). The policy opens `connect-src` to that one origin and nothing else, and `script-src` stays hashes only. The beacon sends with `credentials: 'omit'`, omits `#hash` fragments from SPA referrers, sets no cookie and reads no storage; whether that makes the site consent-free is the site's claim, not Culm's. It does nothing on `file://`, `localhost`, `*.localhost`, `0.0.0.0`, `127.x` and `::1`/`[::1]`, so `culm dev` and local checks count no visit. A site with neither key builds byte for byte as before. `vendors` loads each named vendor's own script (Google Analytics 4, Tag Manager, Meta Pixel, Fathom, Cloudflare Web Analytics) from its host: every page then loads `_culm/vendors.js` (a file with its own hash, which writes the vendor's bootstrap and inserts its script), the policy's `script-src`, `connect-src` and, with `origins.img`, `img-src` gain that vendor's origins from Culm's table, and the build, `culm dev` start and `culm check` each print a notice that says so and that Culm's claim that every script is listed by hash no longer holds for the site. `culm-manifest.json` then holds `policy.widened`. Nothing starts on `file://` or loopback addresses (`localhost`, `*.localhost`, `0.0.0.0`, `127.x`, `::1`/`[::1]`). Page views on an in-place swap are the vendors' own (Fathom is given `data-spa="auto"`). What each vendor adds, and what Tag Manager cannot run, is in [app/policy.md](app/policy.md#when-you-add-a-vendor-script). `consent` decides what a vendor waits for: with `"ask"` (the default when `vendors` names any) every page holds Culm's cookie prompt and no vendor script is asked for before the visitor presses Accept; with `"none"` they load at once and the build notice says visitors in the EU may need to give consent first. See Consent below. Like `packages`, it is written by hand: no operation writes it, and a hand edit of `analytics` or `head` while `culm mcp` runs refuses every read and write with a sentence that says to start the server again.
- `agents.mayTurnToolsOn` lets an agent talking to `culm mcp` turn the site's declared tools on. Off unless the literal `true`. It is written by hand, and it is not the switch itself: that is `agents` in `site.json`. See [app/actions.md](app/actions.md).
- `out` is the build folder. It may not be, or lie inside, `blocks`, `pages`, `pieces`, `data`, `islands`, `packages`, `assets`, `fonts`, `node_modules`, `.culm`, `site.json`, `culm.lock.json` or `culm.json`, and may not leave the project.

#### Consent

A site that names `analytics.vendors` chooses what its visitors see first with `analytics.consent`.

- `"ask"` (the default): every page holds Culm's cookie prompt, a region named "Cookie choice" with a sentence that names the vendors and the buttons Accept and Decline. No vendor script is asked for until the visitor presses Accept; Decline loads nothing. The choice is kept in the browser (`localStorage`, key `culm-consent`), holds across in-place navigation and reloads, and syncs across open tabs via the `storage` event.
- `"none"`: the vendors load as the page loads, with no prompt. `culm build`, `culm dev` and `culm check` then add to their notice that visitors in the EU may need to give consent first, and that this site has set `consent` to `"none"`.

Plausible and Umami are never asked: their beacon sets no cookie and reads no storage. That is the site's claim, not Culm's.

To let a visitor change their mind, put a button or a text link anywhere on the site (the footer is usual) whose link is `{ "url": "#culm-consent" }`, and call it "Change cookie choice" or the like. Pressing it opens the prompt again. Withdrawing consent stops the vendors from loading, on the reloaded page and on later pages, but it does not delete the cookies they already set (such as `_ga` or `_fbp`). A link inside an open modal dialog shows the prompt only after the dialog closes, so put it outside a dialog. On a site with `consent: "none"` or with no vendor, such a link does nothing. The prompt's words (`consent`, `consentText`, `accept`, `decline`) are English unless a language's `labels` give others. Culm's prompt is a mechanism, not legal advice: what your visitors' law requires is for you to judge. The whole of it, with the policy it sits in, is in [app/policy.md](app/policy.md#consent).

### `site.json`

```jsonc file=site.json
{
  "$schema": "./culm.schema.json",
  "schemaVersion": 2,
  "name": "Corner Bakery",
  "look": {
    "id": "bakery",
    "name": "Bakery",
    "family": "Minimal", // one of the names below
    "brand": "#9a3412",
    "ink": "#1c1917",
    "bg": "#fffbeb",
    "headingFont": "sys:serif",
    "bodyFont": "sys:sans",
    "corners": 6,
    "dark": "auto", // "light" or "dark" fixes the scheme
  },
  "styles": {
    "colors": [
      {
        "id": "paper",
        "name": "Paper",
        "value": "#efe8da",
        "darkValue": "#231b16",
      },
    ],
    "textRange": { "min": 11, "max": 96, "displayMax": 240 },
  },
  "fonts": ["sys:sans", "sys:serif"],
  "languages": [{ "code": "en" }],
  "pages": ["home.json", "menu.json"], // order of pages; file names in pages/
  // the header and the footer: each a node, a short form or a use
  "header": {
    "kind": "row",
    "children": [{ "kind": "menu", "props": { "which": "menu" } }],
  },
  "footer": { "block": "openinghours", "title": "Open from 7" },
}
```

A `look` holds the ten keys above, and may hold these:

| Key                              | Value                                                                                                                                                                                                                  |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `accent`                         | A second colour, `#rrggbb`. Text on it uses `ink` where that reads at 4.5 to 1, else black or white                                                                                                                    |
| `darkBg`, `darkInk`, `darkBrand` | The page, text and brand colours of the dark scheme. Absent on a light look: `#16151b`, `#ecebf0` and the brand lightened 45%. Absent on a dark look: `bg`, `ink` and `brand`                                          |
| `labelFont`                      | The font of buttons, menus and dates                                                                                                                                                                                   |
| `edge`                           | `{ "width": 1, 2 or 3, "color"?: "#rrggbb" }`, the line around cards and fields                                                                                                                                        |
| `shadow`                         | `soft`, `hard`, `inflated`, `glow`, `pixel`, `bevel`, `press`, `gloss` or `glitch`                                                                                                                                     |
| `texture`, `textureStrength`     | `dots`, `grain`, `ruled`, `scanlines`, `wash`, `chrome`, `linen`, `halftone`, `grid`, `graph`, `margin`, `stars`, `waves`, `horizon`, `sky`, `aurora`, `spotlight` or `stripes`, and its strength from 2 to 30 percent |
| `labelCase`, `headingCase`       | `caps`                                                                                                                                                                                                                 |
| `fontSmoothing`                  | `antialiased`: all text is drawn a little thinner on a Mac, as on many design systems' own pages. Other systems draw it as before                                                                                      |
| `headingWeight`                  | 100 to 900, in steps of 100                                                                                                                                                                                            |
| `headingTracking`                | The letter spacing of headings, -0.1 to 0.3 em                                                                                                                                                                         |
| `typeScale`                      | `compact`, `large` or `poster`                                                                                                                                                                                         |
| `buttonShape`                    | `pill`                                                                                                                                                                                                                 |
| `styles`                         | Values for the colours and shadows of a plug-in: `{ "colors": [{ "id", "value", "darkValue"? }], "shadows": [{ "id", "value" }] }`                                                                                     |

- `corners` is a number of pixels from 0 to 200.
- A font is `sys:sans`, `sys:serif`, `sys:mono`, `cat:<name>` or `up:<name>` ([Fonts and files](#fonts-and-files)).
- `brand` and `ink` each need a contrast of 4.5 to 1 on `bg`, in light and in dark.
- `family` is a label and draws nothing. It is one of: Minimal, Editorial, Bold, Laboratory, Swiss, Classic, Brutalist, Terminal, Soft, Playful, Dopamine, Cinematic, Big type, Organic, Retro, Bauhaus, Memphis, Art Deco, Broadsheet, Couture, Luxury, Letterpress, Typewriter, Comic, Scrapbook, Museum, Japanese minimal, Blueprint, Notebook, Preprint, Reference, Instrument, Cosmos, Ocean, Botanical, Solarpunk, Dark academia, Light academia, Nordic, Pixel, Desktop, Plain web, Synthwave, Cyberpunk, Aero, Aurora, Pastel, Startup, Athletic, Industrial, Friendly.

A site that reads from a web service adds these keys, each described in [app/live-data.md](app/live-data.md): `backends` (the services a page may call), `origins` (`{ "img": [...] }`, the origins images may load from), `values` (state that outlives a view, and the key), `liveSources` (the requests a page may make), `grants` (what a framed island may read, [app/islands.md](app/islands.md)) and `navigation`: `"swap"` (pages change in place) or `"prefetch"` (the next page is fetched as its link is pressed, [app/policy.md](app/policy.md#fetching-the-next-page-as-a-link-is-pressed)). Each is judged and located like the rest. The sample application in `packages/tools/__browser__/fixtures/app` is a whole site that uses them.

`cache` (`true`, `false` or seconds) and `dnsPrefetch` (`true` or `false`) are for every page that sets none of its own: how long a browser keeps a page ([app/policy.md](app/policy.md#how-long-a-browser-keeps-a-page)), and whether it looks up the hosts a page links to before a click ([app/policy.md](app/policy.md#looking-up-linked-hosts-early)).

`redirects` keeps old addresses working: `{ "/guide/setup": "/guide/install", "/api/store": "/api/storage#limits", "/chat": "https://chat.example.org/" }`. Each key is an old address, 1,000 at most, and its value a page of the site, with or without a section, or an `https:` address. What the build writes goes by the `host` in `culm.json`:

| Host                             | Written                                                                                                                                             |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `vercel`                         | `redirects` in `vercel.json`, permanent                                                                                                             |
| `firebase`                       | `redirects` in `firebase.json`, 301                                                                                                                 |
| `netlify`, `cloudflare`          | `_redirects`, 301                                                                                                                                   |
| `github-pages`, `other`, no host | A small page at the old address that leads on at once, with a canonical link, `noindex` and a plain link for a browser that stays. It has no script |

The small page leads to a page of the site by its last slash (`/guide/install/`), with the query and the section kept, since a host may answer `/about` with the file `about.html`, and a redirect from `/about.html` to `/about` would then never end. Where `/about.html` leads somewhere else than `/about` does, such a host could hide `/about`: `culm build` and `culm check` say so in a note.

`culm dev` answers an old address with 302, so a browser does not remember it. Old addresses are not in the sitemap or `llms.txt`. Refused, at the line of the key: an old address that is a page (`"/guide/setup" is a page: a redirect cannot start there.`), a new one that is not (`"/guide/instal" is no page of the site.`), one that leads to another redirect or to itself (`"/a" leads to "/b", which is a redirect too: point it at "/c".`), and an old address below a path the build writes, such as `/assets`. An address is judged by the path it is, whichever way it is written: one with dots, a slash or a second escape behind a percent escape is refused, and so is an escape that is not needed (`/%61bout`). A new address that is not a page, such as a file or another app at the same address, is written in full (`https://site.example/feed.xml`). On the site's own `url` such an address is refused only where the redirects go round and never end; where Culm knows no page or file at it, `culm build` and `culm check` say so in a note and do not fail. A section is not looked for in the page.

A language may carry `labels`, the words a page in that language shows for its menus and links: `siteMenu` and `footerMenu` (the names of the menu `nav`s), `menu` (the word on a dropdown menu), `languages` (the languages menu's name), `breadcrumb`, `pages`, `onThisPage`, `previous` and `next` (see [Menus of a set of pages](#menus-of-a-set-of-pages)), `searchCount`, `searchNone` and `searchFailed` (see [Search](#search)), `skip` (the skip link's text), `trap` (the name of a form's trap field, which no visitor sees), and `consent`, `consentText`, `accept` and `decline` (the cookie prompt's region name, sentence, and two buttons; see Consent above), and `missing` and `wrong` (what a form says of a required field left empty, and of any other answer it refuses; without them the browser says it in its own language), and `wrongDay` (what a date field says of a day that is not one of its [`days`](forms.md#a-date), with `{days}` where their names go). Each is plain text of at most 60 characters, except `consentText`, a sentence, which may be 200. Culm has no translation table: a word left out stays English, and a page in a language with no `labels` is written as before. For example, `{ "code": "ar", "dir": "rtl", "labels": { "siteMenu": "قائمة الموقع", "footerMenu": "قائمة التذييل" } }`. The skip link, the cookie prompt and a `breadcrumb` row take their labels the same way.

One folder can hold pages in several languages:

```jsonc add=site.json
{
  "url": "https://example.org", // so that the pages name each other by their full addresses
  "languages": [
    { "code": "en", "name": "English" },
    {
      "code": "fa",
      "name": "فارسی",
      "dir": "rtl",
      "labels": { "skip": "رفتن به متن" },
    },
  ],
  "pages": ["home.json", "menu.json", "about.json", "fa-about.json"],
}
```

```jsonc file=pages/fa-about.json
{
  "id": "faabout",
  "title": "درباره ما",
  "slug": "/fa/about",
  "inMenu": false,
  "lang": "fa",
  "translationOf": "about", // the id of the page in pages/about.json
  "root": { "kind": "column", "children": [] },
}
```

- `lang` on a page is a code of the list. The page is written in that language, its direction and its labels; a page with none is in the first language. `culm build` and `culm check` name a language no page is in.
- Write a design once, for left to right. On a page in an `rtl` language Culm turns `padding`, `margin`, `radius`, the sides of a `border` and more around. [The overview](overview.md#shapes-and-placement) lists what is turned and what is not.
- `translationOf` is the `id` of the page it is a translation of. The two then name each other in their heads (`hreflang`, with full addresses when `site.json` has a `url`), and a menu with `which: "languages"` lists them by the `name` of each language.
- Once a page has a `lang`, a header or footer menu on a page lists the pages of that page's language. The header and the footer themselves are the same on every page, but for what a language's `overrides` change.
- `lang` on a text or a button, or on a run of a text (`{ "text": "سلام", "lang": "fa" }`, or `<span lang="fa">` in written JSX and HTML), says that these words are in another language, so a screen reader reads them in it.

The header and the footer are written once, in the site's first language. `overrides` in a language says what differs on its pages, by the `id` of a block there, or `<use>.<part>` for a part of a piece:

```json fragment
{
  "languages": [
    { "code": "fa", "name": "فارسی", "dir": "rtl" },
    {
      "code": "en",
      "name": "English",
      "overrides": {
        "nav-home": { "props": { "label": "Home", "link": { "page": "/en" } } },
        "tagline": { "text": "Rooms around a courtyard" },
        "cta": { "set": { "words": "Book a room" } }
      }
    }
  ]
}
```

A change is `props`, `style`, `hide`, `text` (short for one plain run) or, on a use of a piece, `set`; everything not named stays as written. A language takes up to 100. The header and the footer are checked once more in each language that changes them, on the pages of that language, so a language cannot hide a required block, and a problem is told at its line under `overrides`. An agent reads the list with `describe {languages: true}` and sends it back with `setSite` (`--full`); on the default profile the `site` op of `write` takes `languages: [{code, overrides}]` and changes nothing else of a language. With `setSite`, a list that leaves out the `name`, `dir`, `labels` or `overrides` a language has is refused, and its own empty value removes one: `""` for `name` and `dir`, `{}` for `labels` and `overrides`. An empty value of the other type is refused, and the reply names what was removed. A page without `lang` is in the first language of the list, so the reply says when another one becomes the first, and how many pages change with it. A language left out of the list is removed, and the reply says what went with it; it also names each label and each block's change that is missing inside the `labels` or `overrides` given, on both profiles.

`"agents": { "tools": true }` in `site.json` turns the site's declared tools on; `culm agents on` writes it and `culm agents off` takes it away. A node in a page file may carry `tool` or `acts`, and a field's props a `description`. See [app/actions.md](app/actions.md).

`schemaVersion` is the schema version the files are written for. `culm init` writes the current one, 2, and a `site.json` without it is read as the current one. A higher number is refused with the advice to upgrade `@culmjs/tools`, so an older Culm never reads a newer folder as its own. Any other value is a problem at the key. No operation writes or changes it.

The `pages` list is the order of the pages. A file in `pages/` that the list does not name is a problem, and so is a name in the list with no file.

### `pages/<name>.json`

```jsonc file=pages/menu.json
{
  "$schema": "../culm.schema.json",
  "id": "menu",
  "title": "Menu",
  "slug": "/menu",
  "on": true,
  "inMenu": true,
  "inFooter": false,
  "icon": "",
  "root": {
    "kind": "column",
    "name": "Page",
    "children": [
      { "block": "openinghours", "look": "list", "title": "Open today" }, // short form
      {
        "use": "../pieces/visit-card.json", // use of a piece
        "note": "Come by from 7",
        "tone": "loud",
      },
      {
        "id": "intro",
        "kind": "text",
        "name": "Intro", // a plain node
        "props": { "runs": [{ "text": "Baked every morning." }] },
      },
    ],
  },
}
```

A page file that leaves out `on`, `inMenu` or `inFooter` is on and in no menu. Write `"inMenu": true` on a page the header menu should list. The `addPage` operation works the same way.

Before beta.11, the header menu listed JSON pages that left out `inMenu`. If your site uses that menu, `culm build` and `culm check` name those pages on one line of advice. Both commands still succeed. Write `"inMenu": false` to keep a page out of the menu and silence the advice for it.

A page may also hold `"navLabel"`, 1 to 60 characters with no space at either end. Its menu entries (header and footer) show it in place of `title`; the `<title>`, breadcrumbs and `llms.txt` keep `title`.

A page may hold `"cache"`, and `site.json` may hold it for every page that does not: `false`, `true` or a whole number of seconds from 1 to 31536000. The page's value wins; with neither, nothing is written and the host decides. `"cache": false` on the site with `"cache": 600` on one page keeps that page for ten minutes and no other. What each value sends, what each host does with it and what it cannot do is in [app/policy.md](app/policy.md#how-long-a-browser-keeps-a-page). `setPage` and `setSite` take it, and `null` removes it.

What a page says of itself to a search engine, and to a service that shows a link to it, is five more keys:

| Key           | What it does                                                                                                                                                                                               |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `description` | 1 to 300 characters: the page's description, and the text of its share card                                                                                                                                |
| `image`       | The picture of the share card: a file in `assets/`, or an `https:` address. A file needs `url` in `site.json`, because the card is read from outside the site; a build says so when it is missing          |
| `jsonLd`      | Structured data ([schema.org](https://schema.org)): an object, or a list of up to 20, each written as one JSON-LD script                                                                                   |
| `each`        | A data source: the page is built once for each of its rows, see [One page for each row](#one-page-for-each-row)                                                                                            |
| `titleOnly`   | `true`: the browser title is `title` alone, without the name of the site after it                                                                                                                          |
| `notFound`    | `true` on one page: the build writes it to `404.html`, which hosts serve for an address the site does not have. Its `slug` is no longer an address, and it is not in the sitemap. `culm dev` serves it too |

`"url": "https://example.org"` in `site.json` is where the site is published: `https`, the host, and nothing after it. With it each page names its full address (`<link rel="canonical">`), and the build writes `sitemap.xml` with every page that is on, and with the page in each language (`hreflang`) for those that translate each other. It holds no `lastmod`: nothing in the folder says when a page's words last changed, and a file's own date changes with each checkout. A tag of the same name in `head` of `culm.json` is used instead of the page's.

`"dnsPrefetch"` goes in the same two places as `"cache"` and is `true` or `false`: `true` names the outside hosts a page links to, so a browser looks up their addresses before a click, and `false` tells the browser to look none up. See [app/policy.md](app/policy.md#looking-up-linked-hosts-early) for what `true` tells others about your visitors.

File names are free. When `addPage` creates a page file, it names it from the slug with each `/` after the first replaced by `-` (`/a/b` becomes `a-b.json`), and `home.json` for `/`. A name already taken gets `-2`.

A page that is on and whose first slug segment is a path a build writes (`assets`, `_fonts`, `_culm`, `_headers`, `_redirects`, `sitemap.xml`, `feed.xml`, `404.html`, `vercel.json`, `firebase.json`, `.nojekyll` or `culm-manifest.json`) is refused with the file and line of the slug.

#### Menus of a set of pages

A guide of many pages needs a list of them beside each, a way on at the foot of each, and a list of the parts of the page. `"group"` in a page's file (1 to 60 characters) says which heading the page stands under, and three values of a `menu`'s `which` draw the lists:

| `which`  | Draws                                                                                                                                                   | Settings                      |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| `groups` | Every page with a `group`, under its name. Groups stand in the order of their first page, and pages in page order. The open page is marked              | `under`                       |
| `next`   | The page before and the page after in that same order, with an arrow; one of them at an end. The head of the page names them too (`rel="prev"`, `next`) | `under`                       |
| `page`   | The headings of the open page that have an `anchor`, each deeper one inside the one above it                                                            | `levels`, `[2, 3]` when unset |

```json fragment
{
  "kind": "column",
  "children": [
    { "kind": "menu", "props": { "which": "groups", "under": "/docs" } },
    { "kind": "menu", "props": { "which": "page", "levels": [2, 3] } },
    { "kind": "menu", "props": { "which": "next", "under": "/docs" } }
  ]
}
```

`under` is an address, or a list of up to 20: only pages at or below it are listed. So two versions of a guide are two folders of addresses, such as `/docs` and `/v1`, each with menus of its own, and a dropdown of links goes from one to the other. In a site of several languages a menu lists the pages in the language of the open one. `groups` and `page` fold as other menus do (`as`, `foldOn`). A menu with nothing to list is not in the page: a page with no `group` has no `next`. All of it is links in the page and works with scripts off. The words are `pages`, `onThisPage`, `previous` and `next` in a language's `labels`.

Refused: a menu for which no page has a group (`No page under "/doc" has a group.`), and a setting that is for another menu, such as `limit` on `groups`. `culm check` reports a `page` menu whose page has no such heading.

#### Search

A `list` with `search` lists the pages that hold the words typed in a field. The build writes the index, so the site needs no server.

```json node
{
  "kind": "column",
  "children": [
    {
      "id": "find",
      "kind": "field",
      "props": { "input": "search", "label": "Search the docs" }
    },
    {
      "kind": "list",
      "props": { "search": { "field": "find", "max": 7, "keys": ["mod+k"] } },
      "children": [
        {
          "kind": "column",
          "children": [
            {
              "kind": "text",
              "props": {
                "level": "p",
                "runs": [
                  {
                    "text": "",
                    "bind": { "from": "item", "field": "title" },
                    "bindHref": { "from": "item", "field": "url" }
                  }
                ]
              }
            },
            {
              "kind": "text",
              "props": {
                "level": "p",
                "runs": [
                  { "text": "", "bind": { "from": "item", "field": "text" } }
                ]
              }
            }
          ]
        }
      ]
    }
  ]
}
```

| Key of `search` | Value                                                                                                                    |
| --------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `field`         | The id of a `search` or `text` field on the page. It may stand outside a form                                            |
| `max`           | The most rows: 1 to 50, or 10 when unset                                                                                 |
| `under`         | An address, or a list of up to 20: only pages at or below it                                                             |
| `keys`          | `"mod+k"` (Ctrl or Command with K) and `"/"`: puts the caret in the field, and opens the dialog or popover that holds it |

- The list has one child, the row. It reads five fields with `from: "item"`: `title` (the heading of the section), `page` (the title of its page), `group`, `text` (140 characters round the first hit) and `url`. Link a part of the row to `url`: an `href` or `src` from another field is left out of a hit.
- A page is split at each heading of level 2 to 6 that has an `anchor`, so a hit goes to that section. The header, the footer, menus and what is hidden are not read, as in the Markdown twins.
- Every word has to match, and a hit in a title comes first. Capitals, accents, the Arabic and Persian forms of yeh and kaf, and the digits of either (`۱۲` is `12`) make no difference.
- Enter opens the first hit, and the arrows move through the hits and back to the field. A line with `role="status"` says how many there are. Its words are `searchCount`, `searchNone` and `searchFailed` in a language's `labels`.
- Before anything is typed, and with scripts off, the list shows the first `max` pages as links.
- `"search": false` in a page's file keeps the page out. The not-found page is always out.
- Each language has an index of its own, `_culm/search.<code>.json`, fetched when the field first gets the focus. `culm build` prints its size, and advises above 1,000,000 bytes. The script, `_culm/search.js`, is only on pages with such a list and counts in `appScripts`.
- `"/"` is a shortcut of one character, which WCAG 2.1.4 allows only where a visitor can turn it off. Prefer `"mod+k"`.

A search list cannot repeat, be live, or stand in a list that does either. A surface has no pages, so it refuses `search`.

### `pages/<name>.md`

A page of words can be written in Markdown. List its file in `pages` of `site.json` beside the others: `"pages": ["home.json", "guide/install.md"]`. It becomes the same page as a JSON file with those blocks, and Markdown adds no script to it.

```md fragment
---
title: Resolve conflicts
description: What happens when two people edit one field.
group: Guides
---

## Pick a winner

Call `resolve` with **both** values. See [storage](../api/storage.md#limits).

> [!NOTE] Order does not matter
> Both sides get the same answer.
```

The lines between the two lines of dashes hold `key: value`, one each: the keys of a page, and `layout`. A value is text, `true`, `false`, a number, or JSON on one line. It is not YAML: there are no lists of dashes and no values of several lines. Put a text in double quotes when it reads as one of the others (`title: "404"`) or starts with a quote or a bracket. `title` must be there and is the `h1` of a page with no layout, so start the words with `##`, not with a second `# Title`. Without `slug` the address is the path of the file without `.md`, and for `index.md` its folder; without `id` the id comes from the path.

| Markdown                                                                           | Becomes                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `## Heading`                                                                       | A heading with an `anchor` from its words: `Pick a winner` is `#pick-a-winner`. A second one gets `-2`. Letters and digits of any script stay: `شروع سریع` is `#شروع-سریع`. What one writer types and another leaves out (vowel points, joiners) is not in it, and a link may be typed with or without. A Latin heading has plain letters: `Işık Straße` is `#isik-strasse`. Words with no letter or digit give `section`, `section-2` |
| `## Heading {#install}`                                                            | The same with the address it gives itself, `#install`, so a link lasts when the words change. No other heading takes it, and theirs stay as they are. `\{#install}` is words                                                                                                                                                                                                                                                           |
| Paragraph, `**bold**`, `*italic*`, `~~struck~~`, `` `code` ``                      | A `text` with runs                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `[words](../api/storage.md#limits)`                                                | A link to the page of that file. A file of `assets/`, an address such as `/about`, `#part` (also percent-encoded, as a browser copies it), `https:`, `http:` and `mailto:` work too                                                                                                                                                                                                                                                    |
| Lists, numbered lists, `- [x]` tasks, tables, `>` quotes, `---`                    | `list`, `table`, a `blockquote` and a `divider`                                                                                                                                                                                                                                                                                                                                                                                        |
| A fence with a language and `title="..."`                                          | A code text in the colours of its language, under its title                                                                                                                                                                                                                                                                                                                                                                            |
| `> [!NOTE] Title`, or `TIP`, `IMPORTANT`, `WARNING`, `CAUTION`                     | A callout. With no title and no piece of your own its title is the English word                                                                                                                                                                                                                                                                                                                                                        |
| `:::tabs`, then fences whose first line ends with a label (` ```bash npm `), `:::` | A set of tabs. Leave an empty line after the last `:::`                                                                                                                                                                                                                                                                                                                                                                                |
| `![words](../assets/plan.png)` in a paragraph of its own                           | An `image` with those words as its `alt`                                                                                                                                                                                                                                                                                                                                                                                               |
| `<!-- words -->`                                                                   | Nothing: a comment is left out, of the page, its twin and the search. One that starts inside a line goes to its `-->` too, over empty lines, and the words after it go on with those before it, in the same paragraph, heading, item, quote or cell. In code it is text, and `\<!--` is words                                                                                                                                          |
| A fence with the language `culm`                                                   | The JSON node or piece use in it: an island, a chart, a picture from elsewhere                                                                                                                                                                                                                                                                                                                                                         |

`markdown` in `site.json` says how these pages look. Every key is optional, and a path starts at the project folder:

```json fragment
{
  "markdown": {
    "layout": "pieces/doc.json",
    "code": "pieces/code.json",
    "callout": "pieces/callout.json",
    "tab": "pieces/tab.json",
    "text": { "h2": "section", "p": "body" }
  }
}
```

| Key       | Takes                                                                                                                                                                   | Without it                                      |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| `layout`  | A piece with a slot, which the words of the page go into. `layout` in a page's own file names another                                                                   | A column 720 px wide with the title as its `h1` |
| `code`    | A piece with a slot for the code. A text setting `title` gets the title of the fence. A button in it with `{ "copy": "<id of the box with the slot>" }` copies the code | The code in a box, with the title above it      |
| `callout` | A piece with a slot. Settings `type` (`note`, `tip`, `important`, `warning`, `caution`) and `title` are filled                                                          | A tinted box with the title in bold             |
| `tab`     | A piece whose top block is a button, with a text setting `label` on it. Its `style.current` is the open tab                                                             | A plain button                                  |
| `text`    | For `h1` to `h6`, `p`, `list`, `table` and `quote`, the id of a text style                                                                                              | The look's own                                  |

A setting of the layout with the name of a page key, such as `title`, gets the page's value. Any other setting of it is a key of the page file too: with a setting `lead`, write `lead: Most edits merge.`

A `culm` fence is plain Culm JSON: it may show whatever a JSON page may, a picture from an `https:` address included, and is checked the same way.

Refused, with the file and the line: HTML (`HTML is not read in a Markdown page: "<details>". Use a culm block for it.`), a comment with no end or with another `<!--` before its end, words on the line where a comment of its own ends, a `{#Address}` or `{#two words}` at the end of a heading that no heading can have (`\{#two words}` is words), a link to a `.md` file that is no page or to an address such as `javascript:`, a picture that is not in `assets/`, a key that neither the page nor its layout has, and front matter that is not closed. A `.md` file under `pages/` that `site.json` does not list is refused as a `.json` file is. A paragraph, a heading, a list item or a cell holds 5,000 characters (20,000 with its marks and addresses), about 25 pieces of code, bold, italic, links or line breaks with words between them (50 `runs` of a text block, the words between counted too) and 100 groups of `*`, `_` or `~` (not counting those in code or an address, or a `_` inside a word); a list holds 200 items, one item or quote 50,000 characters and 1,000 lines, a page 2,000 blocks and its file 500,000 characters. Lists, quotes and styles go 10 deep; each list is two blocks and each quote one, and blocks go 12 deep, or what `limits.depth` says: about 4 lists in each other, up to 9 with `limits.depth` at 32. A quote has `>` before each of its lines: one that goes on after a line without it more than 50 times is refused. An address of this site that no page has, such as `/guide/instal`, is told as in a JSON page and does not stop the build; one that no page can have, such as `/About` or `/my_page`, is told too, and its words are drawn with no link; an address with a dot in its last part, such as `/feed.xml`, is taken for a file, and another app is named by its full address. The hover title of a link or picture is not read, nor are other words on the first line of a fence.

An agent reads, searches and measures such a page as any other. `setPage` writes the lines at its top, and `movePage` and `removePage` work; an operation on its blocks is refused, because the words belong to the file: `This page is written in pages/guide/install.md. Edit that file; its blocks cannot be changed here.` Surfaces and JSX sites have no Markdown pages.

### A node, a short form, a use

A page's `root`, and every child, is one of three things.

- **A node** ([nodes.md](nodes.md) lists the kinds and their values) is the document's node with `id`, `slot` and `name` optional. A missing `slot` is the default for the parent's kind; a missing `name` is the kind's label.
- **A short form** is `{ "block": id, "look"?: id, "id"?: id, ...settings }`. Every other key is a setting of that block. The loader expands it with the registered block, so a short form can use only what the block declares. An unknown setting is a problem at the key.
- **A use** is `{ "use": path, "id"?: id, "name"?: text, ...values }`. The path is relative to the file. Beside the piece's own settings, a use may also carry node-level fields (`slot`, `placement`, `hide`, `showIf`, `showIfAny`, `locked`, `overrides`, `bind`, `children`) when not declared as piece settings. `name` is the name of the node; a piece that declares a setting called `name` keeps that key for the setting, and a differing node name on such a use is a problem.

  `overrides` changes single parts of the piece in this one place, by the part's id. A change is `props`, `style`, `hide`, `on` or `tool`. `on` takes the place of the part's whole list of triggers and `tool` of its tool, so `"on": []` and `"tool": null` remove them. An id in `on` names a part of the piece first, and then a block of the page:

  ```json fragment
  {
    "use": "../pieces/card.json",
    "id": "pro",
    "overrides": {
      "more": {
        "on": [{ "on": "click", "do": { "scrollTo": "prices" } }],
        "tool": { "name": "show_prices", "description": "Shows the prices." }
      }
    }
  }
  ```

  A tool is given this way, and not on the use itself, and a use in a repeated block cannot give one, since its name would repeat. A look of the piece changes `props`, `style` and `hide` only.

A use whose path is `package/component`, with no dot (`{ "use": "shop/price-table", … }`), names a component of an approved package instead of a file. It is a problem until a person has approved the package ([app/packages.md](app/packages.md)).

`culm expand <file> <id>` rewrites one short form in a file as its nodes, so you can then edit the parts inside it.

### Motion in a page file

Place this plain node in the `children` of a page column, then run `culm build`. The built-in `rise` effect fades the heading in while moving it up 16 pixels over 400 ms:

```json node
{
  "id": "title",
  "kind": "text",
  "props": { "level": "h1", "runs": [{ "text": "Open studio" }] },
  "motion": { "trigger": "load", "effect": "rise" }
}
```

`motion` is a node field, alongside `props` and `style`. Its value contains a trigger and either a registered `effect` (with optional numeric `settings`) or a sequence of `steps`. [motion.md](motion.md) has every trigger, target and value. Delete the field to clear it in a file; `null` is the edit operation's instruction to delete. See [Motion on a heading](mcp.md#motion-on-a-heading) for a checked sequence and the equivalent `write` calls. `culm schema` includes the field for editors; `culm build` checks the program against the actual registry and tree and reports malformed motion at its source.

Setting motion on a `block` shorthand or one of its children via MCP expands that block in the page file. A `use` shorthand cannot hold `motion`: a motion edit there is refused. To animate every use, explicitly edit the node in the piece file; for just one use, `detach` it first and edit the resulting nodes.

### `pieces/**/*.json`

```jsonc file=pieces/visit-card.json
{
  "id": "visitcard", // optional; else derived from the file path
  "name": "Visit card", // optional; else the file's path
  "settings": [
    {
      "key": "note", // what a use writes
      "label": "Note",
      "type": "text",
      "part": "line", // the id of a node below
      "field": "text", // what of that node it sets
      "default": "Open today",
    },
    {
      "key": "map",
      "label": "Link",
      "type": "link",
      "part": "go",
      "field": "link",
    },
    {
      "key": "showmap",
      "label": "Show the link",
      "type": "toggle",
      "part": "go",
      "field": "hidden",
    },
    {
      "key": "tone",
      "label": "Tone",
      "type": "choice",
      "options": ["calm", "loud"],
    },
  ],
  "variants": [
    {
      "when": { "tone": "loud" },
      "patch": { "card": { "style": { "base": { "bg": "accentSoft" } } } },
    },
  ],
  "root": {
    "id": "card",
    "kind": "column",
    "name": "Visit",
    "style": { "base": { "padding": 16, "gap": 8 } },
    "children": [
      { "id": "line", "kind": "text", "props": { "runs": [{ "text": "" }] } },
      {
        "id": "go",
        "kind": "button",
        "props": {
          "label": "Find us",
          "link": { "url": "https://example.org/map" },
        },
      },
    ],
  },
}
```

Each entry of `settings` names one thing a use may change. `part` is the id of a node of the piece, and `field` says what of that node is set. A setting that points at a node needs both.

| `type`   | `field`                                       | A use gives                                                           |
| -------- | --------------------------------------------- | --------------------------------------------------------------------- |
| `text`   | `text`, `label`, `alt`, `fallback`, `summary` | Text. `summary` is the line of a `details`                            |
| `text`   | `icon`, `opens` of a button                   | The name of an icon, or the id of the popover or dialog it opens      |
| `link`   | `link`                                        | A link, such as `{ "page": "/menu" }`                                 |
| `image`  | `asset`                                       | The name of a file in `assets/`                                       |
| `color`  | `color`, `background`                         | A colour                                                              |
| `number` | `fontSize`, `gap`, `padding`, `limit`         | A number. `limit` is the most rows of a list                          |
| `toggle` | `hidden`                                      | `true` shows the node, `false` hides it                               |
| `choice` | none, and no `part`                           | One of `options`. Each entry of `variants` says what a choice changes |
| `slot`   | none; `part` is a container                   | Nothing: the `children` of the use go into that container             |

A button of a piece may have a `command` and leave out `opens` when a setting with `"field": "opens"` points at it. Each use then gives the id, a part of the piece or a block of the page, unless the setting has a `default`. A row of data can fill `summary`; it cannot fill `icon` or `opens`.

With `setting` in place of `field`, a value goes to a piece used inside this one: `part` is the id of that use, and `setting` the key of one of its settings, of the same `type`. The setting it reaches may hand it on in turn.

```json fragment
{
  "key": "author",
  "label": "Author",
  "type": "text",
  "part": "by",
  "setting": "name",
  "default": "Staff"
}
```

The inner use keeps what it says itself until the outer setting has a value or a `default`. A `choice` lists some or all of the inner `options`, and always hands one down: the one given, else its `default`, else its first. A value of a row is handed down as a written one is.

With `run`, a whole number from 0, a `text` or `link` setting sets one run of a text and leaves the others. A `patch` of a variant names nodes by id, and gives each `style`, `props` or `hide`.

A piece may have several `slot` settings, each with a container of its own. A child of the use names the one it goes in with `"slot": { "into": "actions" }`, beside what that container takes (`grow`, `cols`); without `into` it goes in the first of them.

A piece is a reusable subtree. The loader makes one component per piece file and one instance per use. A change addressed to the piece's tree edits the piece file, so every use changes; a change through `setInstance` edits the one use. Two pieces with the same id are refused, with the file and line of both. A circular use, a use of a missing piece and a use whose path leaves the project are each a problem at the use. The order of components is not meaningful.

### `blocks/*.json`

```jsonc file=blocks/openinghours.json
{
  "id": "openinghours",
  "version": 1,
  "name": "Opening hours",
  "category": "content",
  "looks": [
    {
      "id": "list",
      "name": "List",
      "tree": {
        "id": "hours",
        "kind": "column",
        "name": "Opening hours",
        "slot": {},
        "children": [
          {
            "id": "title",
            "kind": "text",
            "name": "Title",
            "slot": {},
            "props": { "level": "h2", "runs": [{ "text": "Opening hours" }] },
          },
        ],
      },
    },
  ],
  "settings": [
    {
      "key": "title",
      "label": "Title",
      "type": "text",
      "actions": [{ "do": "set", "path": "title.props.runs.0.text" }],
    },
  ],
}
```

A block written as data: the document's `BlockDef` with no function fields. Every node of a look's `tree` needs an `id`, a `name` and a `slot`, which a page file may leave out. A file that names a function (`onInsert`, or a setting with `fn`) is refused with file and line. A bad block file is skipped alone; the others still register. All block files register as one local plug-in named `local`. A look may list `optional` parts (ids of nodes below its root) and a `choose` option may name `parts`, as the [overview](overview.md#blocks) describes; an option whose `parts` is not a list of text is a problem at the action, and a part that no look lists, or an id that is not below the root, refuses the local blocks when they register.

### `data/<source>.json`

```jsonc file=data/menu.json
{
  "fields": { "name": "text", "price": "text" },
  "rows": [{ "name": "Sourdough", "price": "6" }],
}
```

This is how a project declares a data source without TypeScript. The loader registers a source of that name with those fields, and passes the rows to the compiler after `checkRows`; a row with an unknown field is a problem at the row. Data files are not part of a revision.

#### One page for each row

A page with `each` is built once for every row of a source:

```jsonc file=data/articles.json
{
  "fields": { "page": "text", "title": "text", "dek": "text", "photo": "text" },
  "rows": [
    {
      "page": "/news/rye",
      "title": "Rye is back",
      "dek": "A darker loaf",
      "photo": "rye.jpg",
    },
  ],
}
```

```jsonc file=pages/article.json
{
  "id": "article",
  "each": "articles",
  "slug": "{page}",
  "title": "{title}",
  "description": "{dek}",
  "image": "{photo}",
  "root": {
    "kind": "column",
    "children": [
      {
        "id": "headline",
        "kind": "text",
        "props": {
          "level": "h1",
          "runs": [
            { "text": "", "bind": { "from": "item", "field": "title" } },
          ],
        },
      },
    ],
  },
}
```

- `slug`, `title`, `description`, `image` and the texts of `jsonLd` may name fields of the row in braces. The slug must name one, for a part of the address (`"/news/{slug}"`) or for all of it. A `description` or an `image` the row leaves empty is left out, and an `image` that is a file of the site needs `url` in `site.json`. Every `{word}` in these texts is a field and there is no escape, so a `SearchAction` with `{search_term_string}` belongs on a page of its own.
- The blocks of the page read the row as the blocks of a list do: `"bind": { "from": "item", "field": "title" }`. Inside a list on the page, the row of the page is one level out (`"outer": 1`). The header and the footer read no row.
- A list of the same source links its cards to the pages: `"bind": { "link": { "from": "item", "field": "page" } }` on the card. In a link you write by hand, use the address itself (`{ "page": "/news/rye" }`). Culm reports a hand-written link to a page that is not there, but not an address a row holds.
- No menu lists these pages, whatever `inMenu` says. The sitemap and `llms.txt` do.
- An address that is not lower-case letters, digits and dashes, or that another page or row has, stops the build and names the row. So does a source of more than 1,000 rows. A source with no rows builds no page, and `culm build` says so.
- `culm check`, `culm render` and the `measure` tool draw the page with its first row.
- Such a page cannot be the not-found page or have a `translationOf`.

### Fonts and files

`assets/` is copied to `assets/` in the output, but for a file or folder whose name starts with a dot (`.DS_Store`, `.env`) and `assets/gen/<name>.json`, which holds the prompt of a generated picture; `culm dev` does not serve these either. Of `fonts/`, a build copies to `_fonts/` only the files the site's pages ask for: for each font the site uses, the files its `font.json` lists (or the catalogue file, `fonts/inter.woff2`) and the licence file beside them (`LICENSE`, `LICENCE`, `OFL` or `COPYING`, with any extension). A family nobody uses, a file `font.json` does not list (the static faces a variable face replaced), `font.json` itself, `fonts/.lock-*` and a `fonts/.fetch-*` folder are not copied. A site that lists an `up:<name>` font that the folder does not hold (no `fonts/<name>/font.json`, a `font.json` Culm cannot read, or a file it lists that is missing) is refused at that font in `site.json`, in `culm build`, `culm dev`, `culm check` (before it measures) and the MCP `measure` tool, so a check cannot pass a site that a build refuses. The build identity of `culm check` and of `measure` hashes the same files as `culm build` (the files it ships and the `font.json` of each font the pages use, whose faces write the `@font-face` rules though it is not shipped, hashed as the project read it, so the identity is of the rules the build wrote; not an unused family or an orphan font file), so the `build` of a report equals the `build` of the manifest for a site with no packages. A picture's or video's `assetId` (and a video's `poster`) is the file's path under `assets/`, letter for letter: `Hero.svg` does not name `assets/hero.svg`, and an accent typed in another Unicode form does not match either. Write the name as the file has it, with any space, `#`, `%` or non-ASCII letter: Culm encodes each part of the name once when it writes the address, so `hero#1.svg` and `hero` are two files. A name that already holds a `%` escape followed by two hex digits (`my%20pic.svg`) is read as the encoded spelling of the file `my pic.svg`, as in earlier releases, so a file whose own name holds such an escape is written with its `%` escaped (`a%2520b.svg` names the file `a%20b.svg`). A name with no such file is a problem at the node on every file system (`INVALID_NODE` in `culm build` and `culm dev`, the `invalid` finding in `culm check`), so a site that opens on a Mac is not a 404 on a host whose names are case-sensitive. Culm ships no font files of its own. A Google family named in `setFonts` as `{ google: "Lato", weights: [400, 700] }` (add `italic: true` for the italic faces; a compact `write` adds it when the site uses italic text, and a family with no italic then keeps its upright faces) is fetched by `plan` and `apply` into `fonts/<slug>/`: the latin woff2 files, a `font.json` and the family's `LICENSE`. Besides latin it fetches each subset the site's text touches when it fetches (text typed as decomposed letters, such as `o` plus a combining circumflex, counts as the letter it makes; the text read is what the page draws, so the rows of a repeat bound to `data/*.json` count, and so does the template of a live list, which a published page keeps for the rows it fetches, and so does a block behind a `showIf` that is empty now, which the batch may clear, and so do a details block's summary, a button's busy and done words and what an instance sets; a shape's label, which is only read aloud, does not): `latin-ext`, `vietnamese`, `cyrillic`, `greek`, `arabic`, `hebrew`, `devanagari` and `thai` (other scripts, such as Chinese, Japanese and Korean, are not fetched). A subset's file is named `<weight>[-italic]-<subset>.woff2` (`400-arabic.woff2`) and its entry in `font.json` carries the stylesheet's `unicode-range` as `range`, which the page writes into the font face, so the browser loads it only for text in that range. The latin file has no suffix and no `range`, so a font held before keeps working as it was. Text written after the fetch is not covered: `culm check` reports it as a `fonts` finding that names the script, once per script, when the site's fonts (a held font or a catalogue one) declare no face for it. The check reads `font.json`, not the font files: a held face with no `range` is read as latin until `setFonts` names the family again or its entry declares a `range`, so a file you replaced by hand with one that has the script still gets the finding until you add that `range` (for example `"range": "U+0000-00FF, U+0600-06FF"`, which the page also writes into its font face). A site that uses system font stacks only gets no such finding. A held font gains a subset when `setFonts` names the family again after the text is written; that fetches it again only when a face asked for has no file for a script the text touches, tested by one letter of each script as the `fonts` check is (a held Cyrillic face whose `range` is `U+0410-044F` holds the test letter but not `Ё`, so it is not fetched again). A fetch only adds to `fonts/`: a new family's folder, and for a held family the files it lacks, with their entries in `font.json`. It never replaces or removes a font file there, so a file you replaced by hand keeps its bytes and its entry; `font.json` itself is written again with its entries kept, and a field Culm does not know (a `note`) is dropped (a write holds `fonts/.lock-<slug>` while it does, so two writes to one family, a new one too, keep each other's entries and a face with the same style, weights and range is added once; the lock is a file that names its process, and only that process deletes it: a write that has waited about 10 s is refused, naming the lock and saying whether its process still runs, so a lock left by a process that stopped must be deleted by hand); and a variable face replaces the static faces of its style and range that it covers: their entries leave `font.json` and their files stay (`400.woff2` stays beside `400-700.woff2`, which the page now serves alone). The fetch runs before the commit, so a write refused after it can leave the files it added: faces the family really has, which the next build serves when the site already uses that family. A subset the family lacks is not an error: if the `fonts` finding stays after `setFonts` names the family again, the family has no face for that script, so choose a family that does. The `fonts` check reads the text of the page's nodes only (a text's runs, a button's label, busy and done words, a field's label, placeholder and choices and a details block's summary, but not an icon's or a shape's label, which is only read aloud; decomposed letters count as the letters they make), in the scripts listed above: it does not see Chinese, Japanese or Korean text, nor text outside the nodes such as a page's `navLabel` or title. The check tests one letter of each script against the `range`s (for Arabic, U+0627), not the text's own letters, so a face whose `range` holds only Arabic Extended-A (`U+0870-08FF`) still gets the finding for text in that block. No finding does not prove that a font covers the text. An `apply` retried with a key that already committed replays its result without a fetch, even when text written since touches a script the font has no face for. An Iconify icon named `set:name` is fetched into `assets/icons/<set>/<name>.svg`, next to a `LICENSE` file that Culm writes for the set: its name, author, licence and source as Iconify states them, and for an MIT, ISC or Apache-2.0 set the standard text of that licence after them (for MIT and ISC with the author as the copyright holder; Iconify gives no year). It is not a copy of the set's own licence file. The fetches go to four hosts, and an allow-list for outbound requests needs all of them: `fonts.googleapis.com` (the list of files), `fonts.gstatic.com` (the woff2 files), `raw.githubusercontent.com` (the licence text and the kind of the family, read from the `main` branch of the `google/fonts` repository; a family whose licence is not found there is `FETCH_FAILED`) and `api.iconify.design` (icons). Both are plain files you can commit; a restore keeps them, and a hand-edited file that Culm would not have written is dropped at build. Only fonts licensed OFL-1.1, Apache-2.0 or UFL-1.0, and icon sets licensed MIT, Apache-2.0, ISC, CC-BY-3.0 or CC-BY-4.0, are fetched. One batch fetches at most 4 font families and 60 icons not already held; more is `RESOURCE_LIMIT_EXCEEDED`. A catalogue font (`cat:inter`) is not fetched: you put its file (`fonts/inter.woff2`) in `fonts/` yourself, with its licence. A site that names a catalogue font whose file is not in `fonts/` gets a problem from `culm build` and `culm dev`, which names the Google family to put in `setFonts` instead (`{ google: "Inter" }`, then `up:inter`). `culm check` does not report it as a problem: the font cannot load, the page is measured with its fallback font, and the findings say `assets: false`. A site that uses only system font stacks (`sys:sans`, `sys:serif`) needs no font file.

### Pictures

`culm build` and `culm dev` write three things on a picture that you do not set yourself:

- **When it loads.** The pictures of the header, the first picture of the page and the first four of its first section load at once. This is worked out for each layout and scheme and for the first value of each state, so the picture of a tab that is open at first counts, and so does one shown only on a phone or only in the dark scheme. Every other picture has `loading="lazy"` and loads when it comes near the window; one that is hidden, in a closed `details`, or in a tab that is closed at first waits until it is shown. The tab then opens with the picture's room kept, and the picture follows. A browser does not look ahead into a dialog, a popover or a block that scrolls (`overflow` of `scroll-x` or `scroll-y`), so for a lazy picture in one, or in a tab that closes, the page carries a script of 1.4 kB. It fetches the pictures of a scrolling block up to one block's width (or height) ahead, once the block is within half a window of the screen, and the pictures of a dialog, a popover or a tab as the pointer, a finger or the focus comes to the button that opens it (of a scrolling block in there, the first; the next ones follow once it shows). A gallery that starts the page loads its first picture at once, and the others still count among the four. The pictures wait only where their room is known before they come: give a picture a `width` and a `height`, or a width and a height or an `aspect` in its style (a PNG, JPEG, GIF or WebP file in `assets/` has its size already). A picture whose room is not known, such as an SVG with neither, loads with the page at a low priority (`fetchpriority="low"`), because the block would jump; so does one moved by a motion or a state inside a block that clips. Both still count in what the page downloads. With scripts off a browser loads every picture with the page.
- **Its size.** The width and height of a PNG, JPEG, GIF or WebP file in `assets/` are read from the file, so the page keeps the picture's room while it loads. This also holds for a picture whose `src` comes from a data row. It changes nothing in how the loaded picture is drawn. A `width` or a `height` on the image wins. No size is written for an SVG or an AVIF file, for the rows of a live list, or where the size could change the layout: a picture straight in a `row` that stretches it, one in a `free` area or straight in a `details`, one whose style sets `"height": "fit"` and no width, and one in a `box` whose blocks have an `order` at some width. In a `column` that stretches its blocks, as a column does unless its `align` or the picture's own says otherwise, a height, an `aspect`, a padding or a border in the picture's style changes nothing: the size is written. In a `box`, a `grid`, a `row` with an `align`, or a column that does not stretch, a picture with one of these and no width gets no size. Nor is it written for a file that browsers do not all draw at the size in its header: a PNG or WebP turned by its EXIF block, and a JPEG whose EXIF block gives another resolution and the width that goes with it. Give such a picture a `width` and a `height`, or a width in its style.
- **Smaller copies.** Put a narrower copy beside the file, with the same name, a dash, its width and `w`: `photo-800w.jpg` beside `photo.jpg`. The page then offers both (`srcset`), and a phone loads the smaller one when it is sharp enough. Culm makes no copies: export them with your image editor. A copy counts when it has the same extension and the same shape as the original (within 1%); the width offered is the one in the file, not the one in the name. Most phones draw 2 or 3 pixels for each CSS pixel, so a copy of 800 to 1,200 pixels serves them. No copies are offered for a picture with no width of its own inside a column that shares a `row` by its content, because that would change how the row is shared; nor for one whose width is `"fit"`, whose `maxWidth` is `"none"`, or that sits in a block as wide as its content. A script of yours that changes such a picture's `src` must also remove its `srcset`.

## Ids

A node written without an id gets one derived from its file and position: `x` followed by 12 characters of a base-36 hash of the file path and the JSON path. It fits the id rule (`^[a-z0-9]{1,20}$`) and cannot collide with the `n` ids the operations assign.

A derived id changes when you insert or reorder siblings by hand, so a finding or a diff for such a node does not survive that edit. The loader reports each node without a written id as a notice, not a problem. The writer writes an id into the file for every node an operation touches, and for all children of a parent whose order changes. A node that a trigger or anything else refers to by id must have a written id, and the loader reports it if not.

## What is kept when Culm writes

Loading a folder and writing it back with no change leaves every file byte for byte the same: key order, indentation, comments, line endings and a byte order mark.

When an operation changes the site, the writer takes the difference between the head document and the new one, finds each changed node in the source map, and edits that file in place with `jsonc-parser`. A change to one field touches one line of one file. A moved element takes its trailing comment and the block comment above it. Created and deleted files (`addPage`, `removePage`, `makeComponent`, `removeComponent`) go through the same journal as edits.

Two things you may notice:

- Changing an inner part of a short form first rewrites that short form in expanded form. `apply`'s result says so in its `notes`, naming the node; `plan` does not show that note. A change a setting of the short form can hold leaves it a short form.
- A node moved to another parent is rewritten whole, and a comment inside it that was attached to the old place is lost.

An edit that cannot be made (a file with a syntax error, a path through a scalar) is a located problem, and nothing is written.

## Errors point at the file

Each problem has a code, the file, the line and column, what is wrong, and the allowed values. `culm build` and `culm check` print them as

```text
pages/home.json:14:9 UNKNOWN_KIND Its kind "marquee" is not one this site knows.
  allowed: free, box, row, column, grid, list, table, ...
```

A measure finding is located at its first node. A finding on a part of a short form is located at the short form's line, because the settings of a short form do not name the part they change.

One run tells every problem of the site, by file and line, and each once. What is wrong only because of another problem is left out: a list whose `source` is misspelled is one problem, and the texts that read its rows are none. Two things can still wait for a second run: a problem that only the right value of a refused one brings, and, in a site with many problems at once, one that another hides.

A syntax error in a page, a piece or a data file is one problem for that file; the other files are still checked, and a link to that page or a use of that piece is not told as well. A syntax error in `culm.json` or `site.json`, or a plug-in that does not load, is told first, since the rest is checked against them. No document loads until every file is right. A symbolic link that leaves the project is refused at the link, with file and line. In `site.json`, a `name` that is not text or a `look` that is not an object is a problem at the key. A top-level key that Culm does not know, such as a misspelled one, is ignored in `site.json` and `culm.json`, with no message.

## Commands

| Command                                                                                                              | Does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| -------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `culm init <folder> [--from folder]`                                                                                 | Writes a blank one-page site into a new or empty folder.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `culm dev [--port n] [--plugin folder]`                                                                              | Serves the compiled pages on `127.0.0.1` (default port 4321), watches the folder, recompiles on save and reloads the page through server-sent events. On a problem it keeps serving the last good pages and draws an overlay.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `culm build [--fresh] [--plugin folder]`                                                                             | Writes the compiled pages, `assets/`, `_fonts/` and `culm-manifest.json` to `out`. It writes nothing when anything is a problem. `--fresh` compiles every page, also those that did not change. On a site with `navigation: "swap"` it prints how many pages change in place, then the pages that load in full with the reason for each (ten by name); `culm check` prints the same. When tools ship it also prints `<plugin>: <bytes> bytes` and `largest tool table: <bytes> bytes`; with a [surface in a page](app/surface-in-a-page.md) it prints `surface script: <bytes> of <limit> bytes`, as `culm check` does; when tools are on and no listed plug-in supplies a tool script it prints `Tools are on, and no listed plugin ships them to the browser.`, and when one does but no page has a tool, `Tools are on, and no page has one.`                                                                                                                                                                                        |
| `culm check [--chrome path] [--classes 1,2,3] [--pages a,b] [--widths 1280,834,390] [--no-states] [--plugin folder]` | Validates, prints a line for each listed plug-in (`plugin <name> <version> <path>`, or `plugin <name> refused: <reason>`), prints each page's declared tools and, when tools are on, `plugin <name> supplies a tool script` (with a notice when no page has a tool, or every page of a `swap` site has one) or the notice that no listed plugin ships them, then measures every page in Chrome, as it opens and in its other states, and prints problems and findings with file and line.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `culm add font <family> [--weights 400,700] [--italic]`                                                              | Fetches a Google family into `fonts/<name>/`, with its licence, as the `setFonts` operation does: the same hosts, checks and subsets (latin, and what the site's text needs). `--weights 400,700` names the weights (that is the default) and `--italic` adds the italic faces. The site is not changed: write `"up:<name>"` in `fonts` and in the look. A family already held gains only what it lacks.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `culm add icon <set:name> …`                                                                                         | Fetches Iconify icons, such as `lucide:camera`, into `assets/icons/<set>/`, each set with its `LICENSE`; a file of that name that is not the set's own drawing, or a link, is kept and the command refused, with nothing written; a set under a licence Culm does not accept is refused (see [mcp.md](mcp.md#fonts-icons-borders-and-aliases)). `culm build` and `culm check` name an icon the site uses and does not hold.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `culm add <spec>`                                                                                                    | Copies a package, `name@1.2.3` or `git+https://host/repo.git#<commit>`, into `packages/` and writes its entry in `culm.lock.json`. Nothing of it runs, and it is not approved. Fetching uses npm (or git), so this command uses the network and the `.npmrc` of the person. See [app/packages.md](app/packages.md).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `culm approve <name>`                                                                                                | A person at a terminal approves an added package: prints what it holds and asks for its name, typed. With no terminal it exits 2 and writes nothing. When the package asks for a live source that `culm.json` does not bind, it then prints the lines to write there; until they are written the site does not load.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `culm agents on\|off`                                                                                                | Turns the site's declared tools on (a person at a terminal, who types the site's name; with no terminal it exits 2, unless `--name <the site's name>` is given and `culm.json` holds `"agents": { "mayTurnToolsOn": true }`) or off. See [app/actions.md](app/actions.md).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `culm expand <file> <id>`                                                                                            | Rewrites one short form as its nodes.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `culm render [spec \| page] --out <file>`                                                                            | Exports a standalone JSON/shape visual, site node, or page as PNG, WebP, or SVG with integrated measure checks. Options: `--id <node>` exports one node of the page and reports only the findings of that node and what is inside it (a finding that names no node, such as a page budget, is left out; a repeated row, `title~0`, reports the findings measured on that row only, named by its template's id, `title`, as every measurement names a row's nodes), lifted out of its grid or free box, and out of the container a `follow` style needs, into a frame of its own; `--size` is `square`, `og`, `poster`, `story`, `wide`, `icon` or `WIDTHxHEIGHT` (16 to 4096 each; default 1200x630; a width of 600 or less draws the phone layout, 1024 or less the tablet layout, and the printed line says which); `--scale` is 1 to 4; `--format` is `png`, `webp` or `svg` (when left out, by the ending of `--out`); `--transparent` leaves out the background; `--dark` uses the dark scheme; `--chrome path` names the browser. |
| `culm schema`                                                                                                        | Writes `culm.schema.json`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `culm mcp [--port n] [--chrome path] [--full \| --sections]`                                                         | Starts the MCP server: six JSON tools by default, the low-level tools with `--full`, five tools with short write receipts with `--sections`. Except with `--sections` it also offers `add_package`, which copies a package and cannot approve one (see [mcp.md](mcp.md)).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `culm --version`, `culm --help`                                                                                      | Prints the version of `@culmjs/tools`, or the commands.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |

Exit codes: 0 done; 1 problems or findings (also `approve` or `agents on` declined); 2 wrong usage, `check` or `render` could not measure, or `approve` or `agents on` run with no terminal (`agents on --name` with no `mayTurnToolsOn` in `culm.json` also exits 2). `culm check` exits 1 on any problem, or on a finding of class 1 or 2 that is not advice, not allowed by a plug-in and not accepted by its node, and 2 when measure could not run or was incomplete, so a missing browser is told apart from a finding. If Chrome closes while `culm render` draws the page or takes the picture, it reports `MEASUREMENT_INCOMPLETE` with the reason and exits 2.

### A plug-in you are writing

`culm dev --plugin ./plugin` runs the code plug-in in that folder, inside the project or outside it, with no install and no copy. `culm build` and `culm check` take it too, and it may be given more than once.

- The folder has a `package.json` with an entry (`exports` or `main`), which may be TypeScript. Culm writes the entry and the files it imports as one file in the project's `node_modules/.cache/culm/` and imports that. The packages it imports are the project's own.
- `culm dev` watches the folder: a save loads the plug-in again and reloads the page. A mistake shows as any problem does, and the last good pages stay.
- It stands in for a plug-in of the same name in `culm.json`; any other is added after the listed ones.
- A file it reads through `import.meta.url` is looked for beside its entry.
- It runs with your rights, and each start says so. So only a command line can name it: `culm.json` cannot, and `culm mcp` has no such option.

`./plugin has no package.json with an entry.` and `--plugin needs a node_modules folder in the project: run npm install.` are the two refusals of its own. To try the plug-in as it will be published, run `npm pack` in its folder, install the file in the site and list its name in `culm.json`.

With no site at all, run `culm check --plugin .` in the plug-in's own folder. It loads the plug-in, puts each look of each block on an empty page with its default settings, sets every setting to the value it already has, checks the sample rows of its sources, and measures those pages in Chrome (`--classes 1` leaves Chrome out). The exit codes are those of a site.

```text
The plug-in starling-plot has no problems.
1 block (starling.plot), 0 looks, 0 sources. Each block was tried with its default settings. A site that uses it needs the font up:reenie-beanie.
```

A problem names its block: `Block "acme.note" with its default settings: "size" starts at 90, a value the setting itself does not take.` An entry with no default export is refused: `The plug-in's entry has no default export. Export the plug-in as default.` Its code runs with your rights, so `culm check` without `--plugin` never runs it, and neither does `culm mcp`.

### `culm dev`

The server binds `127.0.0.1` only and has no option to bind elsewhere. It refuses a request whose `Host` header is not `127.0.0.1:<port>` or `localhost:<port>`. It serves `assets/` and `fonts/` (as `/_fonts/`) from the project and nothing outside them, including through a symbolic link. A file under `assets/` or `fonts/` is used (served, copied, hashed, measured) only when its real path lies inside that same folder; a link to a file elsewhere in the project, such as `site.json`, is refused by build and `check` with its file named (`check` stops with exit 1 before it opens a browser), and is a 404 in dev. So is a link to a dotfile, to a file in a dot folder, or to the prompt of a generated picture; but a link to a picture, a font or a video in a dot folder, by the ending of that file (`assets/logo.svg` to `assets/.src/logo.svg`) is used under its own name. A link to a folder that stays inside its own folder is skipped; one that leaves it, or the project, is refused like a file link, and a folder that cannot be read is a problem.

On a save, the server waits 50 ms for the burst of file events to end, reloads the folder, compiles, and swaps the new pages in whole. It then sends a `reload` event and the page reloads itself. Replacing an asset or font also reloads the page, even if the new file keeps the same size and modification time.

When the save leaves a problem, the pages on screen stay the last good ones, and an overlay shows each problem as `file:line:column`, the message and the allowed values. Fix the file and the next save sends `reload`. Before the first good compile every page path answers 503 with the client script, so the overlay can show.

The reload and overlay code is added by the server to what it serves. It is in no file `culm build` writes (`CLIENT_MARKER is absent from every file buildSite writes`).

`culm dev` also writes `culm.schema.json` when it starts, and again when a plug-in or a file in `blocks/` changes.

### `culm build`

A page whose sources did not change since the last build is taken from that build, and is the same byte for byte. `culm build` then prints how many: `Reused 199 of 200 pages.`

- A word, or a row of `data/`, compiles the pages that use it. A change of the header, the footer, a piece, the look, a font, an icon, a language, a limit, `assets/`, or the address of a page compiles every page, as every page may show it. A new title, description or menu word of a page compiles that page and the pages with a menu or a search list; a menu or a search list in the header, the footer or a piece is on every page.
- A page that is added, taken away or moved in the `pages` list compiles every page too, also when no menu shows it. So does a row that is added to a list pages are made from, and any other setting of a page beside its blocks, such as its language.
- The checks of the whole site always run, so a link to a part you removed is reported on a page that was not compiled.
- The pages are kept in `node_modules/.cache/culm/`. A site with no `node_modules` folder keeps none. Nor does one with a code plug-in, whose code can change with no new version, or one where `.cache` or a folder in it is a symbolic link (`node_modules` itself may be one).
- Each kept page is signed with a key of your account, `~/.cache/culm/pages.key`, made at the first build or write. A page that came with the folder, or was kept on another computer, is compiled again, so a build server that keeps `node_modules/.cache` between runs reuses pages only if it keeps that file too. Where the home folder cannot be written, or lies in the project, no page is kept. This guards against a folder that carries kept pages; it does not guard against somebody who can change the installed packages in `node_modules`, who can change Culm itself.
- `culm build --fresh` compiles every page. `culm dev` keeps its pages in memory, with a code plug-in too.

`culm build` replaces an output folder only when its `culm-manifest.json` is a Culm manifest: a JSON object whose `build` is a 64-character hex hash. It refuses any other folder that is not empty, so it cannot clear a folder it did not write. It checks again just before the swap. It refuses an `out` that resolves, by real path, to a source folder, a parent of the project, or a symbolic link out, in any letter case on a case-insensitive disk. A site with no page at `/` is a problem. `build` and `dev` make no network request. `culm add` fetches a package. A `plan`, `apply` or `write` through `culm mcp`, and a render of a node (the `render` tool or `culm render`) that writes into the project, fetch a Google font, an Iconify icon or a generated image that the project does not hold yet (the hosts are listed under [Fonts and files](#fonts-and-files)).

The build stages the whole output in a folder beside it, `.<out>-build-<six letters or digits>` (`.dist-build-…`), and swaps it in at the end. The staging folder holds a `.culm-staging` file that names the output and the process building it. After the next successful build puts that output in place, it removes staging left by stopped builds, including the earlier output in `previous`. A running build's folder and a folder that only looks like staging stay. If a swap fails and Culm cannot put the earlier output back, it keeps the backup at the path in the error message.

For its write phase the build takes the project's folder lock, `.culm/lock`, and waits for other holders (a write, an add, another build), and refuses the build (before and under the lock) if `.culm/journal.json` is damaged or [left by a write that stopped](#culm-culms-own-record). So the project folder must be writable, even when the output's folder is.

The manifest's `build` is one hash of what the build used: the document, the data, the registry, the hash of every file in `assets/` and of the files of `fonts/` that the build copies, and any `analytics`, `head` or `favicon` set in `culm.json`.

### `culm check`

`culm check` measures each page at widths 1280, 834 and 390, in the light and dark themes (a site fixed to one scheme is measured in that one; one that has a `scheme` button is measured in both: the other scheme is what the button shows, and a button that names a scheme is measured pressed in its own scheme, as on the live page) and in each direction the site's languages declare, as it opens. That is the measure profile, version 1. It then looks at the page's [other states](#the-other-states-of-a-page). Each page is loaded with `prefers-reduced-motion: reduce`, and every animation that ends is finished before it is measured, so motion never changes a finding. It prints one line for a finding, with the other cells it was seen in (`[at 390, 834, 1280 dark; in 5 places]`), `(advice)` after a finding or a note that does not fail the check, `(allowed by <plug-in>)` or `(accepted: <reason>)` after one that is kept on purpose, the count of each, and what it did not look at. A block keeps a finding with `"accept": { "gradient-text": "The wordmark is a gradient." }` in its JSON (see [overview.md](overview.md#measure)). It opens Chrome over the DevTools protocol on a pipe; no port opens, and no browser is ever downloaded.

Chrome is found from `--chrome`, or `CULM_CHROME`, or a Chromium already installed by `npx playwright install chromium` (found on disk; Playwright itself is not used), or the system Chrome, in that order. If none is found, the run is `MEASUREMENT_INCOMPLETE`, the message names those three ways, and the exit code is 2. If Chrome is found but does not start, the message ends with what Chrome itself wrote. On Linux, Chrome run by a user who is not root needs unprivileged user namespaces for its sandbox; where the system restricts them (Ubuntu 23.10 and later, some containers) Chrome closes with `No usable sandbox`. Give that Chrome an AppArmor profile that allows them, or run `sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0`. Culm passes `--no-sandbox` only when it runs as root, and has no option to turn the sandbox off otherwise.

Measure serves each page from memory under a Content-Security-Policy, answers only requests the compiled bundle can answer, and refuses every other address. A page cannot make Culm contact the network.

#### A part of the check

- `--pages home,book` measures only those pages, by id, and `--widths 390` only those of 1280, 834 and 390.
- `--classes 1` validates and compiles, and opens no browser: `Compiled 5 pages: 0 findings. Class 1 only: nothing was measured in a browser.`
- `--classes 3` takes no pictures and looks at no other state, and a plug-in with no rule of the classes asked for is left out.

The MCP `measure` takes `pages`, `widths` and `classes` and skips the same.

#### The other states of a page

A page is more than its first view, so after each width and scheme the check changes one thing on the open page, looks again, and puts it back:

| Token                  | What it does                                                                                                        | Words in the finding   |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| `open:<id>`            | opens a dialog, a popover, a menu that folds or a `details`; a sheet with `each` is filled from the first row       | `with "cmd" open`      |
| `live:ready`           | fills each live list with its sample rows, the file in `data/` its `repeat.source` names, by Culm's own live script | `with its sample rows` |
| `live:empty`, `:error` | shows what a `when` on `live` says of no rows, or of no answer                                                      | `with no rows`         |
| `state:<name>=<value>` | gives a block's state another value                                                                                 | `when tab is second`   |
| `value:<name>=<value>` | gives a site value one a `when` or a click names                                                                    | `when signed is yes`   |

- A block inside a closed dialog is judged with the dialog open, and one only a state shows is judged with that state set. Not every combination is tried: two states that fail only together are not found.
- Only findings of class 1 and 2 that the opening page does not have are reported, each once, for the simplest state that shows it. With a layer open, only what is inside it counts: the layer itself against the window, and what is in it against the layer (a photo alone may be larger, to be moved about in). A layer is opened only at the widths and in the schemes where a block that opens it can be seen. No design advice comes from another state. The states of the header and footer are looked at on the first page.
- Nothing is sent, and no button is pressed: a live list gets its sample rows from memory, a sheet is filled by the script that fills it for a visitor, and a form only takes the look of its state. A site value that a button sets from its row is not looked at with a row's word; `Not looked at` says so.
- A state waits up to 5 s for its pictures, so a text on a photo in a live row is judged over the photo. It does not wait for a background picture of a style: a text on one that loads late in a live row may be judged wrong.
- At most 32 states a page. The line `Not looked at` names the rest, the islands, a live list with no sample rows (`live:ready on "orders": it has no sample rows. Give its repeat a source, a file in data/.`) and the blocks no state shows.
- What makes a check slower is the number of states times the widths and schemes: each is one more look at the page. A site with few states takes little longer, one with hundreds several times as long. The check says how long it took. `culm check --no-states` measures the pages only as they open; `--pages` and `--widths` narrow a check that keeps the states.
- The MCP `measure` stops looking at states after 40 s, since many clients wait 60 s for an answer. The pages as they open have no such limit, so ask for a few pages at a time on a site where those alone take long. It shares that time among the pages, and names in `skipped` what it did not reach and how to ask for it (one page, or one width). With `since` each revision gets half of it.

A finding has no state in its `key`, so a block that accepts it accepts it in every state, down to the floor of `accept`: a contrast of 3:1, a target of 24 px. Below that, in any state, it is a finding that only a repair takes away.

## `.culm/`: Culm's own record

```text
.culm/
  head                current revision number
  blobs/<sha256>      file contents, stored once each
  replaced/           copies of files an agent or a render wrote over: <path>.<sha256>; <path>.drawn is the hash of the last render
  revisions/<n>.json  { v: 1, files: { path: sha256 }, by: "culm" | "outside", key?, request?, result?, time }
  journal.json        present while a batch is being written, and left when it is damaged or not of your account
  lock                present only while a process is writing
```

`.culm/` is the history of the folder. A revision is a set of file contents, not a copy of the document, so a restore writes those contents back and comments and layout return exactly. It is not edited by hand, and `culm init` writes a `.gitignore` that excludes it, so history is per machine.

- **What a revision covers.** `culm.json`, `site.json`, and every file under `pages/`, `pieces/` and `blocks/`. Not `data/`, `assets/` or `fonts/`. When an agent writes over a file there with the [`file` op](mcp.md#the-file-op), a copy of the old one is kept in `.culm/replaced/`; copy it back to restore it. So it is when a [render](mcp.md#render) replaces a file. These copies are not pruned, git ignores them with the rest of `.culm/`, and deleting `.culm/` deletes them.
- **Only a write over MCP, `apply` and `restore` write to the history.** `check` and every read write nothing in `.culm/`. `build`, `schema`, `expand`, `add`, `approve`, and `dev` when `culm.schema.json` changes, hold `.culm/lock` and may write in `.culm/tmp/` meanwhile; a `.culm/` made for that is removed again.
- When the history cleans up `.culm/tmp/`, it removes `<id>.old` files left by interrupted file operations. If a file operation reports a conflicting save, it keeps that save under a separate name and tells you where to find it.
- **A batch is wholly visible or wholly absent**, with its key, including after a crash at any step. The rename of `head` is the single commit point. On the next open, a revision record above `head` is deleted, and each file in a journal is restored from the head revision's blobs while it still holds what the batch wrote; a file saved since is kept, unless the save holds exactly the bytes the batch planned for it, which recovery cannot tell from the batch's own write. `culm.json` is put back only when it differs from the revision in nothing but `limits.css` and `favicon`, the two settings a write changes; recovery never brings back a plug-in, a trusted package or what agents may do, since `.culm/` may have come with the folder. A journal that is not JSON or does not list a `paths` array (or whose read fails with an error other than `ENOENT` or `ENOTDIR`) is kept as damaged and reported so the person can inspect the files. **Only a journal of your own account is acted on**: it is signed with the key in `~/.cache/culm/pages.key`, outside the project. One with no such signature (it came with the folder, is of an older Culm, or was written where that file cannot be) changes nothing: while files differ from what it would put back, every read of the history and every write is refused with their names, until you have looked at them and deleted `.culm/journal.json`. So it is when a path in a journal is no plain file now. If the write was yours, a `restore` of the revision the message names then brings back what was there before it. When the half-written files do not load, `restore` is refused too: `.culm/revisions/<n>.json` gives each file the name of its text in `.culm/blobs/`; copy it back by hand. The signature is not bound to a folder or a revision, so recovery from an old journal of yours, put back later, can return a file to what it held then, but only one that holds exactly the bytes that write gave it. `culm build` and `culm check` use the files of one write only: when a batch begins or ends while they read, they read again. When a journal is still there after about five seconds, its write stopped halfway, and they refuse with exit code 1. They do not undo it, since only what reads the history changes your files: `culm mcp` does when it opens the folder or an agent reads the site, or look at the files yourself and delete `.culm/journal.json`. `culm dev` and `culm render` show the files as they are. The other way round, 0.0.1-beta.3 never puts `culm.json` back: after a crash during a `limits` op, open the folder with this release first, or the new ceiling stays in `culm.json` with no revision that holds it.
- **Hand edits.** `head` names a hand edit by a number above the head revision (and writes nothing); the next `apply` or `restore` records it as an outside revision under that number, holding the lock, and applies on top, unless the files changed again after the read, which is `REVISION_CONFLICT` (read again); `culm mcp` keeps what each session last read (`describe`, `find`, `read`), so a write is judged by the files its own session read: a second save before that read is accepted, a save after it is `REVISION_CONFLICT`, and another session's read changes neither. A number names one state of the files: a further save is named by a new number, and the old one reads as nothing and is refused, as is the number of an edit that was undone. A number is named by one process (`culm dev` and `culm mcp` each have their own): when another process has since committed other files under it, the next read names the head anew, and a read of that number (a diff or a restore) finds no revision. The numbers can skip. Any number of saves between two batches is one outside revision. A batch from a revision before it is `REVISION_CONFLICT`.
- **`SOURCE_CONFLICT`.** The revision matched when the batch was planned, and a file to be edited, or `culm.json`, changed before the write. Each file is checked again just before its rename; what the batch renamed already is put back (no file it had not reached), and the save is kept. A save in the instant between that check and the rename is still overwritten: a rename cannot compare and swap. The check is per file: a save of a file after its own rename (other than `culm.json`, checked before every rename) does not refuse the batch; it is kept, and the next read names it as a hand edit.
- **File permissions.** An edit keeps the permission bits of an existing page file. For example, a file with mode `0640` keeps that mode. If no one has a write bit set (as in `0444`), Culm names the read-only file and refuses the whole batch. A `culm.schema.json` that cannot be written does not stop `culm dev`: it serves the site and says at its start that the file is out of date.
- **Files macOS adds.** On a disk that keeps no extended attributes, such as exFAT or FAT, macOS puts a file such as `._home.json` beside `home.json`. Culm leaves such files out of the site.
- **Folders that are symbolic links.** The loader skips them, and nothing is written or removed through one, wherever it points. A journal entry under such a folder is skipped at recovery, and a batch that would write under one is `SOURCE_CONFLICT`.
- **`.culm/` is a real folder.** When it, or `revisions`, `blobs`, `tmp` or `replaced` in it, is a symbolic link, or `head`, `journal.json`, `lock` or `lock.takeover` is one, `mcp`, `agents`, `dev`, `build`, `check` and every write are refused before anything there is read or changed, since a folder from somebody else could lead them to your own files. Remove only the link, with no slash at the end: `rm .culm`. With a slash, a recursive removal can empty the folder the link leads to. The edit history it leads to is then no longer used and a new one starts; to keep the history of a link you made yourself, move that folder there in its place. The site folder itself may be reached through a link. Culm deletes in `.culm/` only files with names it gives itself, and takes a stored text only from a plain file whose content has the hash that is its name.
- **Files that do not load.** Nothing is recorded. `head` returns the located problems, and `plan`, `apply`, reads and `measure` return them as the refusal until the files load again.
- **The lock** is stale when its process is gone or it is older than 60 seconds. It names the host of the process too: a process of another host, such as a dev container that shares the folder, cannot be looked up, so its lock is stale only by age. A crash there makes the next writer here wait for up to 60 seconds. It is taken over by an atomic rename, so only one of two contenders succeeds. `culm dev` and `culm mcp` can run on one folder; only writers take the lock.
- **A batch that loses its lock stops.** A process can be stopped for over 60 seconds in the middle of a batch (a sleeping laptop, a debugger), and another writer then takes the lock. When it goes on, it asks before each change whether the lock is still its own. If not, it changes nothing more, undoes what the other writer left of its batch, and answers `REVISION_CONFLICT`; when `head` already named its revision, the batch is saved and it says so. One small window remains: a process stopped in the instant between that question and a deletion still makes that one deletion when it goes on (a page the batch removes, or a file in `.culm/`), since a deletion cannot be made conditional. Writes have no such window, as the new holder first removes the temporary files that the old one could still rename. Only batches and recovery ask; `add`, `approve`, `expand`, the `file` op and a build do not.
- **Size.** The last 200 revisions are kept, with their keys. Blobs no kept revision names are deleted when revisions are pruned. A restore or diff that names an older revision is `UNSUPPORTED_CAPABILITY`, and a key of a pruned revision is treated as new.

### What losing `.culm/` means

Your files are the site. If `.culm` is deleted:

- the site loads and builds exactly as before;
- every earlier revision is gone, so `diff` and `restore` to an older revision are `UNSUPPORTED_CAPABILITY`;
- every request key is forgotten, so a retry of a batch sent before the loss is applied again, not answered from the record;
- the next revision numbers are the Unix time in seconds, and count up from it, so a number from the lost history is lower than any number in the new one. A batch, cursor or key that names an old number is refused, never matched to a different state.

A store that is running when `.culm` is deleted never restarts at an old number either. Damage that is not a clean deletion (a missing `head` beside several revision records, an unreadable record) is reported as a problem naming the file, and nothing is rewritten. A record that a newer Culm wrote (a higher `v`, a writer or a covered path this version does not know) is not damage: the problem says to upgrade `@culmjs/tools`, and the history is left as it is.

## The JSON Schema for editors

`culm schema` writes `culm.schema.json`, generated from the registry: the node fields, the settings and style properties each kind allows, short forms with each block's settings, uses of pieces, and the site and page files. It types the value of each style property, the site's `look` and `styles`, a list's `repeat`, `bind`, `showIf`, `showIfAny` and the `on` triggers, a field's `options` (a list of `{ value, label }`; a select option may add `group`) and its `min`, `max` and `step` (a number or a text), and the descriptor of an island (`islands/<name>.json`: `budget`, `size`, `load`, and the keys it may add). The island definition is looser than the loader: it names no key the loader would refuse beyond the three it requires, and `site` refuses a file with `budget`, `size` or `load`, which is how a broken descriptor is not read as a site. Every file's `$schema` names it, so an editor completes keys and values and flags a misspelt kind or a value out of range. `declSchemas()`, from `@culmjs/core/style`, returns the schema of each style property on its own.

The schema and `validateSite` are two statements of what is valid, and they can disagree. The schema never refuses what validation accepts; this is tested on every valid fixture. The reverse is allowed: the schema cannot express depth and most count limits, references (to a node, a state, a data field, a source, or a site colour or font), rules across two keys (a `fluidSize` whose `max` is below its `min`, `areas` rows of unequal length), whether a style number is whole or on its step (`order: 1.5`, `weight: 450`), contrast, or a product's rules, so a file that passes the schema in the editor can still fail validation on save.

## What this does not protect

Four limits are stated here and are not tested away. The ones for live data, islands and packages are detailed in [app/live-data.md](app/live-data.md), [app/islands.md](app/islands.md), [app/packages.md](app/packages.md) and [app/policy.md](app/policy.md).

1. **A plug-in in `culm.json` runs as code.** Culm imports each named package and runs it with the privileges of the process, which is yours. A plug-in can read and write any file you can, and open the network. Install only plug-ins you would run. A plug-in whose real package root or entry file is inside the project and outside `<project>/node_modules` is refused, so a `node_modules` entry that is a symbolic link into the project does not load (while you write one there, name it on the command line: [`--plugin`](#a-plug-in-you-are-writing)); a link to a folder outside the project loads, because workspaces and pnpm link packages that way. Hard links are not detected, and the dependencies of a plug-in are not checked. Block and data files are data: they cannot name a function.
2. **A caller with file access can bypass every operation.** The operations, the revision check, the request keys and the `protect` guard (see [mcp.md](mcp.md)) are rules for callers that go through `plan` and `apply`. Anyone or anything that can write the files can write a file the guard would have refused. Culm then sees an outside revision and validates it on the next load, but it does not stop the write. Protect the folder as you protect the source of the site.
3. **A package is someone else's code, and approval is disclosure.** `culm approve` shows a person what a package holds and records that they did. It is not a review. `culm.lock.json` and `packages/` decide what code the site carries, so review every change to them like code. A shell with a pseudo-terminal could still run `culm approve`, as it could edit the lock by hand. An in-page island and a framed island each have limits of their own (an in-page island is trusted code that can read the sign-in key; a framed island can leak the rows it was granted).
4. **The policy does not restrict navigation, and not every host sends it.** On `github-pages` it reaches the visitor only as a `<meta>`, without `frame-ancestors` or `report-uri`. A page that shows content only when signed in is still a public file.

## Not built yet

A change to the code of an installed plug-in, one that `culm.json` names, is not picked up by `culm dev`: Node caches an imported module, so restart the server. A plug-in given with [`--plugin`](#a-plug-in-you-are-writing) is loaded again on each save.
