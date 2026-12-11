# Changelog

All notable changes to the published packages (`@culmjs/core`, `@culmjs/tools`, `@culmjs/surface`, `@culmjs/webmcp` and `culmjs`) are recorded here. The five packages share one version.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html); while the version is `0.0.x`, any release may change the public API, and every such change is listed under **Changed** or **Removed**.

## [Unreleased]

### Fixed

- **Diagram edge labels read, stamp text has no stroke, and a chart's last x label fits.** A `diagram` edge label was `muted` with no outline, so it was hard to read over its line; it is now `ink` on a `bg` halo (`paint-order:stroke`). A `stamp`'s `<text>` took the shape's stroke (scene text now writes `stroke:none`), and its ring text path sat at 0.74 of the outer radius with glyphs standing out past 0.9; the path now keeps radius plus font size within `0.9 * outer - 2`. A line or area chart with `labels` clipped its last x label at the view's edge; the right padding is now at least half that label's estimated width (`characters * 11 * 0.6 / 2`, never under 20).
- **`setData` and `setLayout` clear the replay key; the revision limit has its numbers; an MCP Apps frame shrinks.** A retry of the latest `key` after `setData` or `setLayout` returned the stored patch, drawn from the rows or layout before; the key is now forgotten, so the retry is a new call (`REVISION_CONFLICT` with a `baseRevision`). The refusal at the highest revision carried no `measured` and `limit`; it has them. The frame measured the document element, which is never shorter than the frame the host had sized, and left the body's 8 px margin; it now reports the body's height and sets `body{margin:0}`. `FRAME_SOURCE` is 11,040 bytes.
- **A fixed-dark page declares `color-scheme: dark`; a menu's current colour wins; the submit button follows the look's radius.** `.s-scheme-dark` set the dark colours but not `color-scheme`, so a dark-only page kept light form controls and scroll areas inside the site. A menu with `links: "inherit"` wrote `.c a{color:inherit}` over its `current` layer's colour (`.c :where([aria-current="page"])`), so the open page's link had the menu's colour; the layer is now `.c a[aria-current="page"]`. A form's submit button had a fixed 6 px radius and now has `var(--s-radius,6px)`.
- **The manifest prices the inline scheme script; the Markdown twin skips `hidden` and parts adjacent inline elements.** `culm-manifest.json` listed no `scheme` script for a page with a scheme button (275 bytes written into the page); it does now. The twin wrote an element with the `hidden` attribute; it leaves it out like `aria-hidden`. Two inline elements side by side in a box (`<span>12</span><span>k</span>`, separate texts) were written run together; they get one space. The runs of one text, and text next to an element, are not parted.
- **Code reads left to right in a right-to-left page; a dropdown and its dot stay in view.** On a `dir: "rtl"` page a code text took the page's direction, so its lines read right to left; it is now `direction:ltr;unicode-bidi:isolate`. A dropdown (`as: "dropdown"`, or `foldOn: "phone"` on a phone) that was the last item in its parent opened its panel from its start edge, so on the page's far side the panel ran off the screen (measured: 5 px past the left edge of a 390 px page); it now aligns to its end edge. The `currentMark: "dot"` of a dropdown's panel hung 11 px out of the panel; it now sits 2 px inside the link.
- **`culm check` measures the other scheme, clips `bleed-gutter` to a scroller, and reports a build's CSS size.** A site fixed to one scheme (`look.dark` of `light` or `dark`) that has a `scheme` button was measured twice in the scheme it was written in, so the scheme the button shows was never checked; the measured page now takes the other scheme's class for the second run. `bleed-gutter` counted the text of a row that scrolls sideways past the row's box, and reported a gutter of 0 px; a block with `overflow` of `auto` or `scroll` now cuts its text at its own box. A measured page's `styleBytes` left out the tools rules and, on a page with an island or a tool table, the base rules of every group; it is now the figure a build gives for the same page.
- **`alignment`, `heading-order` and `orphan-heading` read a right-to-left page from its start edge.** On a `dir: "rtl"` page `alignment` compared left edges (it reported blocks that share a right edge, and missed ones that do not), and `heading-order` read two headings on one row left to right. Both now use the right edge, as `header-edge` does. The measure probe counts a combining mark (an Arabic or Hebrew vowel sign) with the letter before it, even when the font paints it no box of its own, so `text.last` and `text.longest` are the same code points that `orphan-heading` looks at in the heading's words.
- **A read tool's text ends on a whole character.** A `returns: "text"` tool cut the node's text at 4,000 UTF-16 code units, so an emoji that began at the 4,000th unit left its first half (a lone surrogate) at the end. The text is now at most 4,000 code units, ending on a whole character.
- **List buttons follow the rows that show, the filters and the busy state.** The filter button with no `tag` is written `aria-pressed="true"` (the others `"false"`) in the HTML, as the script leaves it, instead of only after the script runs. A `turn` on a strip that is not chunked scrolls by its first visible row's width plus the strip's `column-gap` (it moved 16 px when the first row was filtered out, and a fixed 16 px gap otherwise); its arrows are dimmed or restored after a filter or `more` changes the rows (they waited for a scroll or resize). A chunked `turn` while no row matches the filter leaves the place at 0 (it became `NaN`). After a wrapped `turn`, `more` focuses the first new row in the order shown (`order`), not in the page's source order. A `turn` while `more` shows its `busy` words no longer writes the button's own words over them.
- **A list tool answers after its rows show, and an exhausted one leaves.** A `more` tool returned `{}` at once, while the rows were still behind the button's 400 ms busy beat, and stayed listed after the last page. A click tool now returns when the button's `aria-busy` leaves (`{ "ok": false, "reason": "timeout" }` after 2 s), a call on a button that is already busy returns `{ "ok": false, "reason": "busy" }`, and a tool whose button is `aria-disabled="true"` is not listed.
- **A tool behind an open modal or inside an `inert` subtree is not offered.** While a modal `dialog` was open (`showModal()`), the page tools behind it stayed listed and callable through the modal, and so did a tool in an `inert` subtree. The tool script now lists only the tools inside the open modal (inside every open modal, when one was opened from another), and none in an `inert` subtree, and registers again when the modal opens or closes.
- **A field's invalid layer and a tick box's paint land on the box that shows them.** A text field's `invalid` layer wrote `:where(:user-invalid)` on its label, which is never invalid, so a type, size or effect style (`opacity`, `color`) never applied; it is now `:where(:has(:user-invalid))`. A checkbox's or radio group's `bg`, `border` and `radius` painted the 1.25em tick box; they now paint its row or `<fieldset>`, and the tick box keeps the `input` style. Under `centreMaxWidth`, an `input.border` is no longer hidden by the `border:0` that a field's `bg` adds.
- **`OUTLINE_VERSION` is exported from `@culmjs/surface`.** `describeSurface`'s outline text has the version the docs name, but the package entry exported only `DESCRIBE_VERSION`, so `import { OUTLINE_VERSION } from '@culmjs/surface'` failed.
- **`culm check` no longer reports a code block that scrolls as `off-screen`.** A `text` of `level: "code"` (or any element with `overflow-x` of `auto`, `scroll`, `hidden` or `clip`) clips the text it holds, so a 200-character line at 390 px is cut by its own box instead of counting as 1,433 px past the screen. An element with `overflow-x: visible` whose text spills is still reported.
- **A `message` field keeps its `input`.** `{ name: "message", input: "password" }` was drawn as a cleartext `<textarea>`. A `message` is a textarea only when it has no `input` or `input: "text"`; any other input (`password`, `email`, `search`, `number`, `date`) is drawn as that input.
- **Fonts cover the scripts a site writes in.** A Google family named in `setFonts` is fetched with the `latin-ext`, `vietnamese`, `cyrillic`, `greek`, `arabic`, `hebrew`, `devanagari` and `thai` subsets that the site's text touches, each as `<weight>[-italic]-<subset>.woff2` with its `unicode-range` in `font.json` (`range`) and in the font face; a held font is fetched again when a script the text now touches has no face. `culm check` reports text in a script no font of the site has a face for as a `fonts` finding (35 checks), and `checkSiteFont` reads four-digit weights (`100-1000.woff2`) and up to 72 files. `scriptsIn`, `coversScript` and `textOf` are exported from `@culmjs/core`.
- **A date field takes a `step`.** `{ "input": "date", "step": 7 }` was refused with "Its step does not fit its input", although the beta.4 notes said a date takes `min`, `max` and `step`. A date's `step` is a whole number of days, 1 or more.
- **A form tool's schema types a field by its input, and states a date's format and a step.** A `message` field with `input: "number"` was typed `string` but given `minimum` and `maximum`; it is now a `number`. A `date` is `{ type: "string", format: "date" }` with its `min` and `max` in the description (`from YYYY-MM-DD to YYYY-MM-DD`); a `number` with a `step` and no `min` has `multipleOf` when the step is a whole number of 1/1024ths (1, 0.5, 0.25), and otherwise (0.1, or any `min`) says `steps of <step>` or `steps of <step> from <min>` in the description.
- **A line the outline decoder cannot read refuses its whole section.** A bad line below a section's first line (`-$184,600` under a `column`) applied the lines before it as an `add`, then refused the lines after it as "indented under nothing". The section is now dropped: one refusal names the bad line, the section's other lines are read and not applied, and the next top-level, op or block line starts afresh. Unnamed ids still count the dropped nodes.

### Changed

- **The MCP Apps frame ceiling (`FRAME_SOURCE`) is 11,200 bytes**, up from 11,000, so that the frame can measure its body and shrink.
- **The tool script ceiling (`toolScript`, `TOOL_SCRIPT_MAX`) is 3,456 bytes**, up from 3,200, so that the script can leave out a tool behind an open modal or an inert subtree.
- **An act or island setting is refused when a number has `min` above `max`, or a select has an empty value or two options of one value.** A setting that beta.4 accepted with either is now an `INVALID_NODE` problem at `settings.<i>.min` or `.options` (and at `acts.<i>.input.<j>` for an act input).
- **The surface client bundle ceiling is 140,270 bytes**, up from 140,150. `client.js` is 140,259 bytes Brotli after a diagram's edge label gained a halo, a stamp's ring text moved inside its ring and a line chart left room for its last label.
- **The surface client bundle ceiling was 140,150 bytes**, up from 140,090. `client.js` is 140,135 bytes Brotli after a dark page declared its scheme, a menu's current rule gained weight and the Markdown twin parted adjacent inline elements.
- **The surface client bundle ceiling was 140,090 bytes**, up from 140,070. `client.js` is 140,074 bytes Brotli after a form tool's schema followed its field's input.
- **The surface client bundle ceiling was 140,070 bytes**, up from 140,050. `client.js` is 140,057 bytes Brotli after a date field took a `step` and act settings began to refuse inverted bounds and repeated values.
- **The surface client bundle ceiling was 140,050 bytes**, up from 139,900. `client.js` is 140,033 bytes Brotli after a field's invalid layer and a tick box's paint moved to the box that shows them.
- **The surface client bundle ceiling is 139,900 bytes**, up from 139,810. `client.js` is 139,883 bytes Brotli after a `message` field kept its `input`.

## [0.0.1-beta.4] - 2026-12-10

This release fixes what an audit of 0.0.1-beta.3 found: list buttons, split text, surfaces, WebMCP on Chrome 158, dark colours, `culm check`, MCP authoring and the HTML import. Most pages' CSS is smaller, and every page draws the same. It adds form controls, menu labels, a site's own dark colours, ceilings a folder site can raise, minified island modules, read tools that return text, and surface layouts. It raises three ceilings: `sharedScripts`, the tool script and the surface client bundle. Some documents that beta.3 accepted are now refused; they are listed under **Compatibility**.

### Added

- **Form controls.** A `field` may take `input: "select"`, `"checkbox"`, `"radio"` or `"date"`. A `select` or `radio` takes `options` (1 to 50, each `{ value, label }`); a `number` or `date` takes `min`, `max` and `step`. A radio is drawn as a `fieldset`. A `field` takes the `input` style (`bg`, `color`, `border`, `radius`) for its control.
- **`Page.navLabel`**, 1 to 60 characters, is the page's words in a menu. The `<title>`, breadcrumbs and `llms.txt` keep `title`. `addPage` and `setPage` take it; `setPage` with `navLabel: null` removes it.
- **A site's own dark colours.** `styles.colors[].darkValue` (`#rrggbb` or `#rrggbbaa`) is a colour's value in the dark scheme; without it, a colour on a light look is still lightened 45% toward white. `look.darkBg`, `look.darkInk` and `look.darkBrand` (each `#rrggbb`) replace the dark scheme's `#16151b`, `#ecebf0` and lightened brand. `checkLook` checks their contrast.
- **Folder-site ceilings.** `culm.json` may set `limits.depth` (12 to 32) and `limits.appScripts` (12,000 to 48,000), which raise the site's registry ceilings. `HOST_LIMITS` is exported from `@culmjs/core` and `@culmjs/core/registry`.
- **`limits` op.** In `culm mcp`'s compact `write`, an agent may set `culm.json` `limits.css` to a whole number of 1 or more. The op is written alone. Removing the CSS ceiling, and `depth` and `appScripts`, stay a person's change. Each op is recorded as a revision of its own, and the next write sends the number its reply names. The store edits `culm.json` under its lock from the file as it is then; a hand save the agent did not read refuses the op (`REVISION_CONFLICT`), and a save of `culm.json` during the op refuses it (`SOURCE_CONFLICT`), so neither is overwritten.
- **`culm agents on --name <site name>`** turns tools on without a terminal, only when `culm.json` has `"agents": { "mayTurnToolsOn": true }`.
- **Read tools that return text.** `tool.returns: "text"` on a trigger-loaded `read` tool whose node is not a form (set with `setTool`) makes a call return `{ state, text }`. `text` is the node's visible text, at most 4,000 UTF-16 code units, and the tool carries the untrusted-content hint.
- **Act schemas.** An island act's tool schema lists a `select` input's values as `enum` and a `number` input's `min` and `max` as `minimum` and `maximum`. The tool script refuses a call outside them as `invalid`. A form tool's schema lists a `select` field's values (with `""` first when the field is optional) and a `number` field's `min` and `max` the same way.
- **List and scheme buttons as page tools.** A click trigger doing `filter`, `more`, `turn` or `scheme` may carry a `page` tool. One doing `copy` still cannot.
- **A typed authoring schema.** `culm.schema.json` types style values, `look`, `styles`, `repeat`, `bind`, `showIf`, `showIfAny` and the `on` triggers. A schema may be looser than validation, never stricter: it does not check that a style number is whole or on its step. `DECL_SCHEMAS` and `declSchemas()` are exported from `@culmjs/core` and `@culmjs/core/style`.
- **Surfaces.** `surface.setLayout(layout)` redraws a surface for `desktop`, `tablet` or `phone` and keeps its revision. `emptySite` and `SCHEMA_VERSION` are exported from `@culmjs/surface/client`. `profile.depth` may go up to `registry.limits.depth - 4`, which is 8 by default, as before.
- **Kept islands.** The elements of a `keep: true` island's fallback carry `id="w-<node id>"`.
- **Target actions.** `targetOf` and `TARGET_KEYS` are exported from `@culmjs/core`.

### Changed

- **Smaller pages.** A page's `<style>` now carries only the base rules its markup uses (patterns, embeds, popovers and dialogs, placeholders, `details` markers and forms); a page that draws an island, carries a host script or loads a plug-in's tool script keeps them all. A class rule names a look font through `var(--s-head)`, `var(--s-body)` or `var(--s-label)`. A flow child that neither grows nor has a basis writes no `flex:0 1 auto`. A box with equal sides is written in its short form. A centred button's reset writes only what the author leaves unset. On 24 pages of six example sites, built without plug-ins, the `<style>` bytes fell 13.8% in total, from 15,537–35,565 to 12,243–29,790 per page.
- **List buttons show their state.** A page with a `copy`, `progress`, `filter`, `more`, `turn` or `scheme` action carries 463 bytes more CSS: a ring on a busy button (it holds still under reduced motion), and a dimmed `turn` button at the end of its list. A filter or scheme button's `current` layer also applies while it is `aria-pressed`.
- **The chosen scheme is restored before the page paints.** A page with a scheme button carries a 275-byte inline script right after `.s-site`, which applies a stored `light`, `dark` or `auto`. Its hash joins the page policy, and its bytes count in the page's tools figure. `_culm/tools.js` no longer reads storage.
- **`nav.js` only where a page can swap.** On a `navigation: "swap"` site, a page that loads in full (`data-n="0"`: a timeline, a GPU effect, a tool table, `track`, a list tool or host scripts) no longer loads `_culm/nav.js`, which saves 2,381 bytes of `appScripts`. A site where no page can swap ships no `nav.js`, and its policy drops the nav hash and `connect-src 'self'` unless an island has `fetch: "self"`.
- **A split text keeps its kerning.** After a `lines`, `words` or `letters` split, each unit is nudged back by the width the split took away, so the text stands where it stood; beta.3 refused such a split (and with it the motion and `unitHover`) whenever a unit drifted by more than 1 px. A split that is still refused (math, SVG, a decorated run other than a plain solid underline, Arabic or Mongolian letters, more than 2,000 elements, Latin text inside a `dir="rtl"` block, or a unit that would change line) now moves the text as one block instead of dropping the motion; `unitHover` lifts nothing then.
- **Island modules are minified when a folder site is loaded.** The `islandModule` budget, `appScripts` and the module's hash count the minified bytes. `@culmjs/tools` depends on `esbuild` `0.28.2`, which ships a native binary and has a `postinstall` script. A framed island's module may end in an export list.
- **A hand edit is named before it is recorded.** After a hand edit of a folder site, `head` and `describe` name the next revision, so a write that follows them is taken. A write from before the edit is still `REVISION_CONFLICT`, and a second write that read the same edit is `SOURCE_CONFLICT` once a later save has been recorded under its number.
- **An outline section is one `add`.** Its `|` styles and `!` actions travel on its nodes, so a section is one op, one result and one count, and its patch carries the stylesheet once. A bad style or action now refuses its whole section. A bare `!name` (an action with no description) is the exception: the section is added and the action is refused on a line of its own (`surface.action`).
- **`describeSurface`** no longer lists settings or kinds a surface refuses (`layer`, `open` on a block with `layer`, `opens`, `command`, `src`, a `password` input, `tabs`, `embed`, `island`, and a `field`'s `options`, `min`, `max` and `step`). It adds a styles line and, for a profile with `list` and a registry with sources, a data line, and says that `| key=value` goes after the settings and before the text. It still lists every block the profile names, so a profile should not name a block whose looks hold a setting a surface refuses. `DESCRIBE_VERSION` and `OUTLINE_VERSION` are 2.
- **A waiting form tool checks first.** A form tool with `confirm: "visitor"` is checked for validity before it waits. An invalid call returns `{ ok: false, reason: "invalid" }`, where it returned `{ pending: "visitor" }`.
- **The tool script lists a tool as soon as it is shown.** It lists or drops a tool when a `details`, popover or dialog opens or closes, or when an attribute change reveals or hides it, without waiting for a window resize. Its hints are written as `true` or `false`.
- **WebMCP on Chrome 158.** `@culmjs/webmcp` is documented and tested with `--enable-features=WebMCPTesting,WebMCP`. On Chrome 158, `WebMCPTesting` alone leaves `document.modelContext` undefined.
- **A field's typed text uses the ink colour** on its own background, so it reads inside a `deep` panel.
- **A static form keeps its posted names apart.** A static form posts each field as `email`, `message` or `subject` when it has that name, and as `name` otherwise. A `checkbox` or `radio` field that would post under the same name as another field of its form is refused; the fields of a component use count with its form, and a `checkbox` or `radio` hidden on every layout, which can never be ticked, does not. Two text fields that share a name are still accepted. In a live form, a radio group with no `key` takes a group name of its own, so two such groups no longer merge.
- **Ceilings.**
  - `sharedScripts` is 20,673 bytes, up from 20,112. `TIMELINE_SCRIPT` grew from 7,335 to 7,901 bytes and `PLAYBACK_TIMELINE_SCRIPT` from 4,802 to 5,358 (a split keeps its kerning, and a refused split still plays, on top of the text's own filter, rotate, scale and opacity, also when a state starts it out of view, and an inline text whose split is refused stays still). The largest shared-script page went from 20,107 to 20,673 bytes, at the ceiling. `timelineScript` stays 8,192.
  - The tool script ceiling (`toolScript`, `TOOL_SCRIPT_MAX`) is 3,200 bytes, up from 3,000. The script grew from 2,918 to 3,128 bytes.
  - The surface client bundle ceiling is 139,810 bytes, up from 136,500. `client.js` grew from 136,274 to 139,802 bytes Brotli (440,400 to 452,384 raw).
- **Script sizes.** `_culm/live.js` grew from 5,029 to 5,099 bytes; `_culm/tools.js` went from 3,758 to 3,666 (with 275 more on a page with a scheme button). Every build gets a new identity, because the scripts digest moved.
- **Type changes.**
  - `Surface.setLayout` is a required member, so a host that builds its own `Surface` object must add it.
  - `JsonSchema` properties gained `enum`, `minimum` and `maximum`.
  - `Tool` gained `returns`, `Page` gained `navLabel`, `Look` gained `darkBg`, `darkInk` and `darkBrand`, a `styles.colors` entry gained `darkValue`, and `Decl` gained `input`. A `field`'s `options` are `{ value, label }` entries.
  - `PropField.type` gained `'options'` and `'bound'`.

### Fixed

- **Pulse and drift** hold still in the editor and while `culm check` measures a page.
- **Shapes.** A `diagram` node's text on an `accent` or `deep` fill uses `on-accent` or `on-deep`. A `stamp` takes `props.stroke` and `props.fill`. A scene mark with a stroke of its own and no fill is no longer filled with `brand`; a shape-level stroke still leaves the brand fill of an arc, a wave, a closed curve and a mark with no stroke of its own, as before.
- **Layout.** A code block under `centreMaxWidth` scrolls inside its column on a phone instead of widening the page. A `lines` pattern with `drift: "x"` writes no idle animation. The `currentMark: "dot"` sits in the gap before its link. `form` and `list` children take flow slots (`grow`, `basis`, `align`).
- **Motion.** A blur entrance that targets a shape's `path` is no longer refused, since it blurs the path and not the shape's own filter. A coloured `unitHover` still colours the text when it cannot be split (no script, reduced motion).
- **Split text that moves as one block.** When a split is refused and the entrance's first frame carries the whole text out of view (`xPx: 2000`, `yPx: -2000` or `xPercent: 120`, say), the text now plays instead of waiting, hidden, on that frame. A `load` entrance that starts out of view, or a state that turns on while the text is out of view, stands still and unmoved until the text is seen. Once started, a looping one keeps running while out of view; it pauses only while the tab is hidden. An inline text (a `span` inside a block box) whose split is refused stays still, as before.
- **A refused split keeps the text's own filter, rotate and opacity.** When a split is refused, its blur, rotate and scale now add to the text's own `filter`, `rotate` (with a `follow` rotate) and `scale` instead of replacing them, and its fade is scaled by the text's own `opacity`, so a grayscale heading stays grayscale after a blur entrance, a following heading still turns with the pointer and a heading at opacity 0.5 ends at 0.5.
- **The pages a diff lists.** A change to a page's `title`, `slug`, `on`, `inMenu`, `inFooter` or `icon`, and an added, removed or reordered page, now lists every live page in `diffSites`' `pages` (and a batch result's `pages`), since their menus show it; beta.3 listed only the changed page.
- **Framed islands.** A frame takes a module's own default export, not text that only reads like one in a string, template, comment or regular expression. A keyword read as a property (`n.in/2`) is a division, not the start of a regular expression.
- **Form embeds without a host.** A `google-forms`, `tally` or `calendly` embed shows a compact link until a host frames it, not a dark box.
- **A field named `message`** that is a `date` or has a bound keeps its input and its bounds. Every other `message` is a textarea, as before.
- **Markdown twins.** A `pre` is written as a fenced code block, with its text as it is (a line break is a new line) and a fence longer than any run of backticks in it. Two adjacent links are separated by a space.
- **Dark colours.** A chosen dark ink or background is written as the dark `--s-on-deep` when the dark deep equals the light one.
- **`culm check`.**
  - Each page is loaded under `prefers-reduced-motion: reduce`, and every finite animation is finished before the probe, so a `load` fade or a looping rotation no longer gives a contrast or overflow finding on some runs only.
  - A block is measured for overflow against what its clipping ancestors leave visible, and a `scroll-x` or `scroll-y` box counts as clipping.
  - `broken-word` allows a line break at an em or en dash. `header-edge` counts a `shape` or `icon` mark before the brand text. `orphan-heading` no longer fires on a one-word last line that is as long as the longest line.
  - A stamp's ring text is no longer reported as unreadable on a plain background: the contrast check looks under each glyph, not across the whole ring.
- **`culm mcp`.**
  - The compact `write` lists `site` in its schema and no longer warns about it. `describe` states the depth and app-script ceilings of the registry in use.
  - On a folder site, a bare font family name is fetched from Google Fonts instead of becoming a `cat:` font with no file, with its italic faces when the site has italic text. A family with no italic keeps its upright faces. `italic: true` on a `{ google }` entry is documented.
- **HTML and CSS import.** A link with a background, border or padding imports as a `button`, and a link's own colour holds. `translate(x, y)` becomes `move`, and a JSX `transform` is read. A shift past `move`'s range is dropped with a warning. CSS names read as style keys give one warning per write. JSX `name` and `required` set the node's name and `keep`.
- **`culm render --id`** draws a node that sits in a grid, or that follows the pointer, on its own as SVG.
- **Surfaces.**
  - A section whose `add` is refused sends none of its ops, so it no longer adds a `No node` refusal for each. A line the outline decoder cannot read is refused with `INVALID_OPERATION` at `line`, with a message that names what it could not read. A refused section of an unknown kind adds a hint to quote lower-case text.
  - Every `RESOURCE_LIMIT_EXCEEDED` from `@culmjs/surface` carries `measured` and `limit`: elements, depth, data, ops per batch, lines per stream, characters per line, and characters per outline section.
  - With a surface profile, the `surface.*` problems come before the generic ones, so `problems[0]` names the surface rule.
  - Surface output holds no `style` attribute. Each one is a generated class rule (`s-at<n>`, `!important`), so a host can serve a surface under `style-src 'self'` with no `'unsafe-inline'`. Site output is unchanged.

### Compatibility

- **Every page compiles to new CSS.** The `<style>` element is written differently and its class numbers may shift, but the page draws the same: reference pages from beta.3 are compared element by element, in light and dark, at 1280 and 390 px. The page policy does not change because of the CSS. Most pages' `<style>` is smaller. A page that draws an island, carries a host script or loads a plug-in's tool script keeps every base rule and can be a little larger (on a minimal test page with an island, 115 bytes more).
- **Every build gets a new identity**, because the scripts digest moved. A page that loads the timeline, live, tools or tool script gets new integrities.
- **App scripts.** A page with live data counts 70 more bytes against `appScripts`, and a page with a scheme button 183 more (`tools.js` is 92 bytes smaller, and the inline restore adds 275). A page of a swap site that loads in full drops 2,381. Island modules are counted after minifying, which can make a short module a few bytes longer (8 bytes on one example module). So a beta.3 page within about 253 bytes of its `appScripts` ceiling, more if its island modules grow, may now go over. Raise `limits.appScripts` in `culm.json` on a folder site, or in `createRegistry({ limits })`.
- On a folder site, island modules are minified on load, so their served bytes, hashes and integrities change. Minifying renames local functions and classes, so a module that reads their `.name` may see another value.
- **Policy.** On a swap site where no page can swap, `_headers` and each page's policy drop the nav hash, and `connect-src` loses navigation's `'self'` unless an island has `fetch: "self"` (declared backends stay; with none it is `'none'`). A page with a scheme button lists one more script hash.
- The Markdown twin of an `llms: true` site with a `pre` or two adjacent links changes.
- **Documents that beta.3 accepts and beta.4 refuses:**
  - on a surface: `props.track`, `follow` and `spotlight` (`surface.cursor`); `tag`, `bind.tag`, `chunk`, `showFirst`, `done` and `busy` (`surface.trigger`). A stored surface document that holds one of them no longer restores. `pulse`, a pattern `drift` and `transition` stay allowed;
  - a node with two of `props.tip`, `spotlight` and a `pattern.cursor`, which all draw in the node's `::after`;
  - a state named `tag` under a node that sets `props.tag` or `bind.tag`, and a state named `chunk` under a list that sets `chunk`;
  - a `follow` on a node that has its own `props.track` that sits under a tracked container or is a component root (beta.3 already refused it elsewhere);
  - an island act with a blank `description`, a blank input `label` or one with `<` or `>`, or a key other than `name`, `description`, `class` and `input`. An act's `confirm` was silently dropped before; it is now refused;
  - in an outline stream, a section with a bad `|` style or `!` action is refused whole, where beta.3 added the node and refused only the style or action.
- A beta.3 reader refuses a document that uses any new field.
- A waiting form tool with an invalid value returns `invalid` (see **Changed**).

### Known limits

- **App-script worst cases.** On the default registry, a page with live data, an island, a tracked container and a list tool loads 12,562 bytes of app scripts (12,837 with a scheme button) before any island module, over the default `appScripts` of 12,000; `compilePage` reports it and `culm build` refuses it. Without the tracked container the same page is 11,526 bytes (11,801 with a scheme button). A host or folder site that offers such pages raises `limits.appScripts`.
- **CSS.** Built without plug-ins, 17 of the 24 example pages are still over the default `css` ceiling of 16,000 bytes (23 were in beta.3). `limits.css` in `culm.json` raises it.
- **Split text.** A words or letters split (more often under `balance`) may be refused when a punctuation mark after a word would end a line; it depends on the width, and the text then moves as one block. An inline target (a `span` in a block box) has no box to move, so when its split is refused it does not play at all and stays still, as in beta.3.
- **Forms.** A form with a `checkbox` or `radio` field is not a WebMCP tool. A static form posts under four names only (`name`, `email`, `subject` and `message`), and a checkbox or radio needs one to itself, so a static form holds at most four such fields. Surfaces refuse `select`, `checkbox`, `radio`, `min`, `max` and `step` (`surface.control`); a `date` field is allowed.
- **`describeSurface`** lists every block the profile names, also one whose looks hold a setting a surface refuses.
- **Component instances.** The refusals of two of `tip`, `spotlight` and `pattern.cursor`, and of a state named like a tool prop above it, do not look through a component instance or its overrides. Those forms still pass validation, and collide when the page runs, as in beta.3.
- **`culm check`** does not see a stroke that crosses only the head or foot of a stamp's ring glyphs.
- **Client bundle.** `client.js` is 139,802 bytes Brotli against a ceiling of 139,810: 8 bytes of room.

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

[Unreleased]: https://github.com/Culmjs/core/compare/v0.0.1-beta.4...HEAD
[0.0.1-beta.4]: https://github.com/Culmjs/core/compare/v0.0.1-beta.3...v0.0.1-beta.4
[0.0.1-beta.3]: https://github.com/Culmjs/core/compare/v0.0.1-beta.2...v0.0.1-beta.3
[0.0.1-beta.2]: https://github.com/Culmjs/core/compare/v0.0.1-beta.1...v0.0.1-beta.2
[0.0.1-beta.1]: https://github.com/Culmjs/core/compare/v0.0.1-beta.0...v0.0.1-beta.1
