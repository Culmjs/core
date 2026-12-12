# Culm: what it is

Culm is a JavaScript framework that builds websites from data. This page says exactly what exists in the repository today. The package is `@culmjs/core`. It has no runtime dependencies and runs in Node 22.18 or later, edge workers and the browser.

This page describes the site document, validation, compilation and checked operations in `@culmjs/core`. `@culmjs/tools` provides folder sites, the CLI and [agent authoring over MCP](mcp.md#ordered-json-edits). `@culmjs/webmcp`, experimental, is a plug-in that supplies the tool script for [declared tools](app/actions.md) ([README](../packages/webmcp/README.md)).

## The idea in three sentences

A site is one versioned JSON document. A folder site states the version as `schemaVersion` in `site.json`, and a folder that states none is read as the current version. People and agents change the document, never page code. Culm checks the document and compiles it to static HTML and CSS, and it compiles nothing from a document that has problems.

## The site document

The document holds the pages and what they share.

| Part                      | Holds                                                                                                                                        |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `schemaVersion`           | Which stored structure the document uses. Today it is 2                                                                                      |
| `pages`                   | Each page has an id, a title, a slug and a root node; `navLabel` (1 to 60 characters) is the words of its menu entries in place of the title |
| `header`, `footer`        | A node tree each, shared by every page                                                                                                       |
| `components`              | Reusable trees. An `instance` node points at one                                                                                             |
| `fonts`, `styles`, `look` | Fonts in use, named styles (colours, text styles, spacing, shadows) and the site's look tokens                                               |
| `languages`               | Language codes and direction                                                                                                                 |
| `agents`                  | Optional: whether the site's declared tools are on ([app/actions.md](app/actions.md))                                                        |

A page slug is a site path. It begins with `/`, the home page is exactly `/`, and each segment uses lowercase letters, digits and dashes. `compileSite` reports a problem when no page that is switched on has the slug `/`, and still returns the files, so a preview can show a site that has no home page yet.

On a live page with a header, the header sticks to the top of the window (not in a window under 521 px tall), and the page has `html{scroll-padding-top:6em}`, so an anchor, a focused field or an invalid field the browser scrolls to lands below the header. The header's height is its content's and is not known when the page is built, so 6em is a fixed allowance that covers the headers of the example sites (57 to 84 px); a taller header can still cover the top of what it scrolls to. A page with no header has no such rule.

### Nodes

A page is a tree of nodes. A node has:

- `id`, `kind` and `name`
- `props`: the settings its kind allows
  - A `pattern` (on a `free`, `box`, `row` or `column`) may take `drift: "x" | "y" | "xy"` and `driftMs`, a whole number from 4000 to 120000 (absent: 30000). The tiles then move along that axis by exactly one tile per `driftMs`, forever, on `background-position`, so the loop has no seam. A `lines` or `diagonal` tile is given a tile size of its own to move by. `lines` are horizontal and look the same at every x, so they move on `y` only: with `x` they hold still. It is CSS only. It holds still under `prefers-reduced-motion: reduce`, in the editor and under `culm check`; the pattern stays. A drift on a `rings` pattern is refused at `props.pattern`, as is any other axis or a `driftMs` out of range.
  - A block's `tip`, a `spotlight` in any of its style layers and a `pattern` with `cursor` each draw in its `::after`, so a node takes at most one of them; a second is refused at `props.tip`, or at `style.<layer>.spotlight` when there is no tip. A part a component use puts together is held to the same rule: when its overrides, its set values, or the variant they or a property's default pick bring the second, the use is refused at `parts.<part>.props.tip` (or `.style.<layer>.spotlight`).
  - A code text (`level: "code"`) on a site with `centreMaxWidth` that sets no width is `min-width:0;contain:inline-size;width:100%`, and fits wherever it sits (in a grid, a column or a row): a long line scrolls inside the block and never widens a phone's page. One with a `width` in any layer (base, tablet or phone) keeps that width and is contained too (`contain:inline-size`, with `max-width:100%` unless every width it sets is `"fill"`, and `width:100%` when its base layer sets none), so it fits in a grid as well. One with `width: "fit"` in any layer is `min-width:0;max-width:100%` instead, as containment would make it zero wide: it is capped in a column or a row, but directly in a grid, or in a column in a grid, its long line still widens its track and the page. A `field`'s input text is `var(--s-ink)`, the pair of its `var(--s-bg)` background, so it reads in a box with a `deep` fill. The dot of a menu's `currentMark: "dot"` hangs 11 px out, in the middle of the 16 px gap between entries; in a dropdown's panel it sits 2 px in from the link's start edge, inside the panel. A code text reads left to right (`direction:ltr`, isolated from the text around it) on a right-to-left page too, and a dropdown's open panel hangs under its summary from the summary's start edge; in a browser with CSS anchor positioning (`position-try-fallbacks` and `anchor-scope`, so each panel keeps to its own summary) it is placed against the summary and flips to the summary's other edge when it would leave the screen, and an upward panel (`drop: "up"`) sits just above the summary. A browser without anchor positioning keeps the start edge, so there a panel near the page's far edge can run off the screen. A `form` and a `list` place their children with `slot: { grow, basis, align }`, as a `row` and a `column` do.
  - `track: true` (on a `free`, `box`, `row`, `column` or `grid`) makes the container say where the pointer is, for the `follow` and `spotlight` styles of the blocks in it; `track: "page"` does the same for a pointer anywhere on the page. Any other value is refused at `props.track`. The page then loads the pointer script, `_culm/pointer.js`, which writes on the container `--px` and `--py` (the pointer's place across the box, 0 to 1), `--pdx` and `--pdy` (its offset from the middle, -1 to 1) and `--pin` (1 while the pointer is inside, 0 otherwise). With `true`, the numbers are written while the pointer is inside, and `--pin`, `--pdx` and `--pdy` go back to 0 when it leaves; with `"page"`, they are written wherever the pointer is on the page, clamped to the box. A container starts at rest (`--px` and `--py` 0.5, the others 0), so one inside another does not read the outer one's values. A touch never writes them, nor does a container out of view. Under `prefers-reduced-motion: reduce`, or with scripts off, nothing is written: a `follow` stands still and a `spotlight` stays in the middle. Under `navigation: "swap"`, a page with a tracked container is loaded in full, so a `track` in the header or footer loads every page in full and no page of the site is swapped. A surface runs no page script, so its patch carries no `data-track` and a `follow` there stands still.
  - A `field`'s `input` is `text`, `email`, `password`, `search`, `number`, `date`, `select`, `checkbox` or `radio`. A `select` and a `radio` take `options`, 1 to 50 choices of `{ "value", "label" }` (a value of 1 to 64 letters, digits, spaces, `_`, `-` or `.`, each different; a label of 1 to 80 characters), and no other input takes them; a field that a component use's overrides or a look turn into a `select` or `radio` is checked the same way. A `number` takes `min`, `max` and `step` (numbers, `min` not above `max`, `step` above 0); a `date` takes `min` and `max` as `YYYY-MM-DD` (`min` not above `max`) and a `step` of a whole number of days, 1 or more; no other input takes a bound. A `select` is a `<select>` whose first choice is blank and holds the `placeholder`, so a required select with nothing chosen blocks the submit. A `checkbox` is `<label><input type="checkbox"> label</label>`, with its box before the words. A `radio` is a `<fieldset>` with a `<legend>` (the label, left out when the field has none; when the field's style draws a border or a `surface`, the legend has `.25em` of room on each side, so the fieldset's top border does not touch its words) and a `<label><input type="radio"> choice</label>` for each option; its radios post under the field's name, and under its `key` (kept as the group name) in a live form, where a radio with no `key` keeps a group name of its own. A `date` is `<input type="date">`; a field named `message` is a `<textarea>` unless its `input` is anything but `text` (a `message` with `input: "password"`, `email`, `search`, `number` or `date` is that input, and keeps its bounds). A static form posts every field that is not `email`, `message` or `subject` as `name`, so a form holds one control for each posted name, and a static form refuses a `checkbox` or `radio` that posts under the same name as another of its fields (two text fields that both post as `name` are still accepted). The fields of a component use count with its form; a `checkbox` or `radio` hidden on every layout posts nothing and does not count, while a text field hidden by its style still posts; a live form posts under `key`, and reads a checkbox as `true` or `false`, a radio as its chosen value (nothing when none is chosen), and a select as its value. A field's `style.<layer>.input` is `{ bg?, color?, border?, radius? }` (colours, and a radius of 0 to 999 px), written on the control alone while the field's other styles stay as they were; `color` also tints a checkbox or radio. A text field's control has the look's corners (`border-radius:var(--s-radius,6px)`, as the form's submit button). A text field's `bg`, `border` and `radius` paint its control, and its other styles its label; a checkbox's or radio group's paint (`bg`, `border`, `radius`) paints its row or its `<fieldset>`, and only `input` reaches the tick box. A field's `invalid` layer applies to its label while the control inside is invalid (`:has(:user-invalid)`). Under `centreMaxWidth`, a field's `bg` with no border of its own resets the control's border to none, unless `input.border` is set. A form that holds a `checkbox` or `radio` cannot be offered as a tool (the refusal says a visitor fills it); a `select`'s tool parameter lists its option values as `enum` (an optional select's list starts with `""`, which clears it), and a `number`'s carries `minimum`, `maximum` and, with a `step` and no `min`, `multipleOf`; a `date` is `format: "date"` with its bounds in the description. A surface refuses a `select`, `checkbox`, `radio` and any `min`, `max` or `step` (rule `surface.control`): its host draws none of them. A page with none of these controls is written as before.
  - A `list` may take `chunk`, a whole number from 1 to 50: how many rows `more` shows at a time, or `turn` shows from one place. With `showFirst: true` as well, only the first `chunk` rows are drawn (`hidden` and `display:none` on the rest; the editing canvas, which runs no script, draws every row), so with scripts off it is an ordinary list of those rows, and the list is a polite live region. A `button` may take `done` and `busy`, each 1 to 60 characters: the words it shows for two seconds after `copy` succeeds or once `more` has shown every row, and while `more` works. Its label is then written in a `span` with `data-s-label`, so an icon or a shape stays. A `box`, `row`, `column`, `grid` or `button` may take `tag`, up to 200 characters, or bind it with `bind.tag` to a field (a text or a list of words). It is written as `data-s-tag`: the words lower-cased, anything other than letters, digits and dashes dropped, at most 12. These settings are left out of the one-line kind listings, like `track`, and shown in the kind's own settings. A surface writes none of them. They are written as `data-s-tag`, `data-s-chunk`, `data-s-done` and `data-s-busy` (and `done` or `busy` also `data-s-label`), so the setting is refused, at its own path, on a node that holds a state of that name or sits under one that does (`label` counts for `done` and `busy`); rename the state. A state of such a name is also refused, at `state`, on a node below one that sets the matching setting. A state with one of these names is fine where no such setting is used.
- `style`: layers for base, tablet, phone, dark mode, interaction states (hover, pressed, focus and others) and declared states
  - `pulse: { kind, ms }`, on a container only (`free`, `box`, `row`, `column`, `grid`), loops forever every `ms`, a whole number from 600 to 4000. `ping` is a halo: a shadow in the block's text colour (`currentColor` at 55%) that grows from 0 to 10 px and fades out, eased `cubic-bezier(0,0,.2,1)`. `beat` is a swell: the block scales from 1 to 1.2 and fades to 0.65 opacity at the middle of the cycle and back, eased `ease-in-out`. It takes no colour of its own. The pulse does not pass to the blocks inside: a block that pulses only on another layer (`hover`, `phone`) does not play the pulse of a block around it while its own layer is off. It is CSS only. It holds still under `prefers-reduced-motion: reduce`, in the editor and under `culm check`. It sets the block's `animation`, and plays beside the block's `appearAfter` and its CSS motion; a property both animate is theirs, so a `beat` beside a fade-in still swells but does not fade, and beside an entrance that scales it does not swell either. A pulse on a layer other than `base` sets `animation` to `none` while that layer is off, which stops an `appearAfter` or CSS motion of the block's own. While it runs, a `ping` replaces the block's own `shadow`, and a `beat` its `scale` and `opacity`. Another kind, an `ms` out of range or any other field is refused, as is a pulse on any other kind.
  - `follow: { x?, y?, rotate?, scale?, lag? }`, on a block inside a container with `track` (not on that container itself, which is refused), moves it with the pointer. As the pointer goes from the middle of the nearest tracked container to its edge, the block moves by up to `x` and `y` px (each -200 to 200) and turns by up to `rotate` degrees (-180 to 180); while the pointer is inside, it grows by `scale` (-0.9 to 2). It is written as the individual `translate` (`calc(var(--pdx,0)*<x>px) calc(var(--pdy,0)*<y>px)`), `rotate` (`calc(var(--pdx,0)*<rotate>deg)`) and `scale` (`calc(1 + var(--pin,0)*<scale>)`) properties, only those it moves, so they join the block's own `transform`. `lag` (0 to 1) adds `transition-property: <the properties it moves>; transition-duration: <lag × 700>ms; transition-timing-function: ease-out; transition-delay: 0ms`, so the block trails the pointer, and the lag stops under reduced motion (the page's reduced-motion rule turns every transition off); a `transition` style on the same layer is written after it and wins. At least one of `x`, `y`, `rotate` and `scale` must be other than 0. A follow with no tracked container around it in the same tree is refused at `style.<layer>.follow`, as is a value out of range or another field. In a component it is not checked, and without a tracked container around the use it stands still. A motion step that animates a translate, rotate or scale its target's follow sets is refused at `motion.steps.<i>`, because a motion keeps its last frame after it ends; a follow with `scale` on a block with a `beat` pulse is refused, because the pulse animates the same scale.
  - `spotlight: { size, color, strength }`, on a container, draws a soft glow centred on the pointer, read from `--px` and `--py` of the nearest tracked container, itself included. Without one, or before the pointer comes, it sits in the middle.
- `children`
- optional `state` and `on`: declared states and the triggers that change them
  - The list tools are six more trigger actions. A page that uses one loads `_culm/tools.js`, by hash; a page with none has the same HTML, CSS and policy as before. Each takes one event: `progress` the `scroll` event, which nothing else takes, and the rest `click`, so only a button. The action is refused at `on.<i>.do` when it names a node that is not there or a list it cannot use, or has a field it does not take; the wrong event is refused at `on.<i>`.
    - `{ copy: "<node id>" | "address" }` puts the node's words (its line breaks kept, also when it is hidden) or the page's own address on the clipboard, then shows the button's `done` words for two seconds. The button is a polite live region. With no clipboard, or one that refuses, the button stays as it was and shows nothing.
    - `{ progress: "<node id>" | "page" }`, on `scroll`, sets this node's width to how far the reader is through that node, or through the page's `main`, from 0% to 100%.
    - `{ filter: "<list id>" }` shows only the rows of a repeating `list` whose `tag` words include this button's `tag`; a button with no `tag` shows every row. The address keeps `#tag=<word>`, so a filtered view can be shared, and a page opened on it starts filtered, and a change of the address to `#tag=<word>` (or to none) follows it on the lists that have a button with that tag; an address that points at a place on the page changes nothing. The chosen button is `aria-pressed="true"` and the others `"false"`; the page is written that way, with the button that has no `tag` pressed, so a page opened on `#tag=<word>` is the one that changes. A `filter` or `scheme` button's `current` layer shows while it is pressed, as well as for `aria-current="page"`; every other `current` layer is unchanged. The three list actions share one state per list: a new filter starts again at the first chunk, and `more` and `turn` work on the rows the filter keeps. Rows are the list's direct items.
    - `{ more: "<list id>" }`, on a repeating `list` with `chunk`, shows the list's first `chunk` rows and then the next `chunk` on each click. With `busy` words, the button says them for 400 ms first (not under `prefers-reduced-motion: reduce`). The first new row, as it shows on the page, takes focus. A `turn` on the same list while the busy words show leaves them. With a filter, the chunks count the rows it keeps. Once every row shows, the button says its `done` words and is `aria-disabled`. While it works, a ring turns before its `busy` words (it holds still under `prefers-reduced-motion: reduce`); a `turn` button at the end of its list is dimmed, and a `more` button at its end shows its `done` words at full strength. A page with a list action carries 463 B of CSS for these cues.
    - `{ turn: "<list id>", by: 1 | -1 }` moves a repeating `list` one row. With `chunk` it shows that many rows from one place and moves the place along the rows the filter keeps, wrapping round at either end; a window that wraps keeps its rows in order on the page. Without `chunk` it scrolls the list by the width of its first row that shows plus the list's `column-gap`, and the button at an end of the strip is `aria-disabled` (also after a filter changes what shows). With `chunk`, a `turn` while no row matches the filter moves nothing.
    - `{ scheme: "light" | "dark" | "auto" | "toggle" }` makes the site light, dark or automatic (the visitor's own setting), or flips it from what shows now. A button naming `light`, `dark` or `auto` is `aria-pressed="true"` when it is the chosen one and `"false"` otherwise; a `toggle` button has no `aria-pressed`. It replaces the `s-scheme-<which>` class of `.s-site`, which the look's dark colours already follow, and sets `color-scheme` on the root (`light dark` for automatic). Without a button, a page whose scheme is dark (fixed, or automatic on a system set to dark) declares `color-scheme: dark` in its CSS, so its form controls and scroll areas are dark too. The choice is kept in `localStorage` under `culm-scheme` and applied again before a page that has a scheme button paints: a small inline script (275 bytes, counted in the page's `tools` script bytes and listed as `scheme` in the manifest's `scripts`, its hash in the page's policy) follows the site and applies a stored `light`, `dark` or `auto`; any other stored value, or storage that is blocked, leaves the scheme the page was written with. A page with no scheme button has no such script and does not apply it, so put the buttons in the header to keep the choice on every page. That has a price on a site with `navigation: "swap"`: the header is on every page, so every page loads in full and no page is swapped.
    - A list action names a list that repeats its rows (`repeat`), not a static list, a table, or a live list, whose rows arrive after the script has run. For the same reason no list action may sit in a live list's row. A button that holds a state named `done` (`copy`, `more`), `busy` (`more`) or `tag` (`filter`) is refused, because the action reads that attribute; so is a state named `tag` on a filtered list's row (or on the top part of a component a row uses), or `chunk` on a turned list with no `chunk` setting; and a filter button's `tag` is one word. Under `navigation: "swap"`, a page with a list tool is loaded in full. A surface runs no page script, so it refuses these actions (`surface.trigger`). The old `outline` action and the `load` event are not carried.
- optional `motion`: a trigger and either checked steps or a registered effect (including Stage 4 GPU/WASM effects such as `contours`, `ripple_field` or custom shaders when `gpu` is enabled). An entrance can run once on entering view; a scroll track can seek in either direction. [Motion docs](motion/replay.md) · [GPU exit summary](gpu/exit.md)
  - `repeat: "loop"` runs the steps again from the start each time the last one ends. Only a `load` or `enter-view` trigger takes it; any other trigger, or another value, is refused at `motion.repeat`. A loop always runs on the timeline host, even when its steps alone would be CSS, and it pauses while the node is out of view or the tab is hidden, also after the page has restarted it (a reduced-motion change, for one). Under `prefers-reduced-motion: reduce`, or with scripts off, it holds still in its unanimated state.
  - A text whose motion targets `lines`, `words` or `letters` is split into spans that stand where the text stood, kerning included: after the split, the host measures each unit and nudges it by the width the split took away (a unit's `margin-inline-start`, on its clip box when `mask: true`), up to three times, until every unit is within 1 px of its place. A split is refused for math, SVG, a decorated run other than a plain solid underline, Arabic or Mongolian letters, more than 2,000 elements, a split of Latin text inside a `dir="rtl"` block, or a unit that would change line. A text whose split is refused plays no motion and stays static, as in 0.0.1-beta.3; nothing that needs the split (`unitHover`) lifts then, though a `unitHover` colour still applies to the whole text on hover. A words or letters split (more often under `balance`) may be refused when a punctuation mark after a word would end a line; it depends on the width.
  - A frame may hold `blur`, from 0 to 100 px, animated as `filter: blur()`. The filter stays on the target after the motion ends, so a blur cannot be combined with a filter of the target's own: a step with `blur` is refused at `motion.steps.<i>.from.blur` when its target has a `filter` style on any layer, a `flip` with a blur, or is a shape with a shadow, blur or grain. Split units (`lines`, `words`, `letters`) are spans of their own and are not checked, and neither is a `path` target (it blurs the path, not the shape). A use of a component is judged as it is composed: the filter of the component's root, with the use's overrides merged into it, counts. A blur with opacity alone does not make an inline target an inline block.
  - A text whose motion splits it into `letters` or `words` may take the style `unitHover: { yPx, color? }` on its base layer. `yPx` runs from -40 to 40 (up is negative); `color` is any colour a style takes. Each split unit (each letter, or each word when the text is not split into letters) is lifted by `yPx` and takes `color` while the pointer is over it. It is CSS only, applies only on devices that hover, and eases over 0.2 s unless the visitor asks for less motion. The text keeps its entrance motion. The units exist only once the timeline host has split the text, so with scripts off, under reduced motion, before an `enter-view` entrance has started, or when the split is refused (see the split text bullet above), nothing lifts; the text as a whole takes `color` while the pointer is over it. With `mask: true`, a unit sits in a clipped box and its lift is cut off. Without such a split the style is refused at `style.base.unitHover`; another layer is refused as base-only. The rule uses `:has()`.
- optional `repeat`, `bind`, `showIf`: data binding and conditional display
- optional `tool` and `acts`: a declared tool, or the acts an in-page island offers ([app/actions.md](app/actions.md)). They are written to a built page only when tools are on and a listed plug-in supplies a tool script
- optional `slot` and `placement`: how it sits in its parent

There are 23 core kinds, all layout or content: `free`, `box`, `row`, `column`, `grid`, `list`, `table`, `table-row`, `table-cell`, `text`, `image`, `icon`, `button`, `divider`, `embed`, `video`, `menu`, `form`, `field`, `details`, `instance`, `shape` and `island` (a place a module draws into, see [app/islands.md](app/islands.md)). A `shape` is a vector drawing (rect, ellipse, polygon, star, line, blob, path or a group of up to 32 parts) painted with site colours, a gradient or a stroke; a button may hold up to 4 shapes behind its label, and any container may hold shapes placed `behind` or `front`. A shape is decoration unless it has a `label`, and it never counts as text. A `scene` shape draws its `marks` on a 400 by 240 view unless `view` says otherwise. A scene mark with a stroke of its own and no fill (its own or the shape's) is not filled; any other mark, and an arc, wave or closed curve, with no fill is filled with `brand`, even under the shape's `stroke`. A `diagram` node on an `accent` or `deep` fill writes its label in `on-accent` or `on-deep`, on `ink` or `brand` in `bg`, and on anything else in `ink`; an edge label is `ink` with a `bg` halo, so it reads over the line, and it is drawn after the nodes, so no box covers it. Columns stand 56 px apart, or wider when the longest edge label needs it (about 6.6 px a character at the 11 px label size, plus 8 px each side); with a `view` of its own the diagram is scaled to it, so the gap shrinks with it. `culm check` reads a haloed text (`paint-order: stroke` with an opaque stroke) against its halo colour, not against the pixels behind it. Scene text takes no stroke from the shape. A `stamp` draws its rings and ring text in the colour of the shape's `stroke` (default `brand`) and its centre text in the shape's `fill` when that is a plain colour (default `ink`); its ring text sits inside the outer ring. A line or area chart leaves room at its right for half its last x label (about 6.6 px a character at the 11 px label size, never less than 20 px). A `video` shows the browser's controls unless `controls` is `false`; it does not start by itself. An `embed` takes a `provider` and an `id`. The providers are `youtube`, `vimeo`, `loom`, `spotify`, `soundcloud`, `bandcamp` and `google-maps`, and the form and scheduling providers `google-forms`, `tally` and `calendly`. Every address is built from the provider's fixed template, after the `id` passes the provider's pattern; an `id` that fails draws nothing on the live page. Culm writes a plain link to the provider's page, with `data-embed` and `data-embed-id`: "Play YouTube" over the poster when the provider has one, or "Open Tally" with no poster for a form or scheduling provider. Without a host's frame, a form or scheduling embed is a compact link: a box at least 120 px tall in the page's `ink` and `bg` colours, which takes the provider's height only once a frame is inside it. Culm ships no script that turns the link into a frame. A product that wants frames supplies that script itself through `hostScripts` (see below); with none, the visitor follows the link. A form or scheduling provider is marked as a form in the provider table, so the product's script can add `allow-forms` to that frame's sandbox, and to no other. The provider table is public and frozen, each row with it: `EMBEDS`, `EMBED_PROVIDERS`, `EMBED_ORIGINS`, `embedIdOk` and `embedUrl` come from `@culmjs/core/document` (and `@culmjs/core`), so the product's script reads each frame's address, height and form mark from the same rows the policy is built from. The provider's origin goes into `frame-src` on every page of a site that uses it. A `google-forms` id is the part of the form's address between `/forms/d/e/` and `/viewform`; a `forms.gle` short link is not an id. A Google form that requires sign-in sends its frame to `accounts.google.com`, which `frame-src` blocks, so such a form works only through the link. Give an `image` its `width` and `height` in pixels: the page then keeps the picture's room before the file loads, and a picture wider than its column shrinks in proportion, a cropped one (`fit`) included. With a `height` alone the picture is that tall. An `image` may have a `link` (a page, a web address, an email or a file, with the rules a button's link has): the picture is then written inside an `a`, named by the picture's `alt`, and that `a` takes no part in the layout (`display:contents`), so a linked logo keeps its place in the row. A link that points nowhere leaves a plain picture. A `menu` lists the pages marked for the menu (`which: "menu"`, the default) or the footer (`"footer"`), or, with `which: "languages"`, the page in each of the site's languages, from the `alternates` a host passes to the compile (see below). A plug-in can add more.

The limits are 2,000 nodes per page and 12 levels of nesting. `KINDS`, the table of core kinds, is frozen along with everything in it, so a consumer cannot change a kind for every registry in the process. `LAYER_NAMES`, the style layers a node's `style` may hold (`base`, `tablet`, `phone`, `hover`, `pressed`, `focus`, `current`, `open`, `checked`, `invalid` and `dark`; `when` is not one), is a frozen list from `@culmjs/core` too.

### Required content and text size

A node can be marked `required: true`. A required node must stay in the site and stay visible:

- Validation refuses a document in which a required node is hidden, with a `POLICY_VIOLATION` whose `rule` is `required`. It judges required content on the tree the page is built from: the header, the footer and each page with every instance unrolled as compile unrolls it, so property defaults, the looks in use, `set` values, bindings, overrides and what an outer instance does to a nested component are already applied, at any depth. A node is hidden when it or an ancestor in that tree has a `hide` flag for any layout or `hidden: true` or `opacity: 0` in any style layer (state and `when` layers included; a node with `motion` is exempt from the opacity rule, as an entrance may start at 0). A component nobody uses is in no tree and is not judged. A node the document holds under its own id (a page node, or a required instance, whose unrolled root keeps its id) is reported at that id; a part of an instance is reported at the outermost instance with the path `parts.<the part's id inside it>`. A `path` is always on the node named: when the hiding sits on the node itself it ends in the field (`hide.<layout>`, `style.<layer>.hidden`, `style.when.<i>.decl.hidden`); when it sits on an ancestor there is no field (no path at all for a node held under its own id), and the message names the ancestor. When the hiding is written in a component's master, the message says so and names `components.<id>` and the part, as changing it there fixes every use. A property bound to data becomes a show condition and, like any `showIf`, is not judged. A page, header or footer that the unroll cuts at the node limit is not judged part by part: when it holds required content (a required node, a form or field, or an instance of a component that holds one), it is refused once with `RESOURCE_LIMIT_EXCEEDED`, rule `required` and the path `pages.<id>`, `header` or `footer`, as the cut may leave that content out; a cut tree without required content stays valid. A required node inside a `details` that is closed when the page loads is hidden too: the same refusal, naming the `details`. A `details` is open when its `props.open` is `true` or its `foldOn` is `never`; nothing else opens it (no state, `when` or component property writes `open`, and a trigger opens it only after the page has loaded), so a `foldOn` of `phone` or `always` does not count. A `details` marked required that is itself closed is fine: it hides what it holds, not itself.
- A required `text` must keep a run that has a data binding or a character a reader sees: a letter, a number, punctuation or a symbol, other than the Hangul fillers and the Braille blank (so a zero-width space, a soft hyphen, a combining mark alone or a private-use character is not content), judged on the same unrolled tree. A math run does not count as the content of a required text: such a text needs a run with visible characters or a binding.
- The provenance marks `sample` and `chrome` are written only by inserting a block. `setProps` refuses a `props` with either key, `setInstance` an override whose `props` has one, and `add` a node anywhere in the added subtree that carries one, or an `origin` tag (`INVALID_OPERATION`, with the path to it). And `plan` refuses a batch after which a node that was required and kept on the live page is still required but left out as sample text (`POLICY_VIOLATION`, rule `required`): a text the block marks as a sample or its own wording, or a box that would hold a sample and nothing a person wrote, whichever operation caused it (`setBlockSetting`, `updateBlock`, `remove`, `move`, a hide). Writing the words again with `setText` in the same batch is a way out.
- `remove` refuses a subtree that holds a required node. It also refuses to remove the last instance of a component that holds one. `removePage`, `updateBlock` and `setBlockSetting` refuse any result that no longer holds a node that was required, and `detach` gives the detached root the instance's own mark. `updateBlock` keeps a person's explicit `required` (true or false) on every node in both versions, over the new look's.
- A `form` is required unless it is marked `required: false`. A `field` is required unless it is marked `required: false` or its form is. These two kinds are the only ones that can be marked `false`.
- A batch or a `restore` cannot put a required form or field into repeated rows or under a show condition (`showIf` or `showIfAny` on it or an ancestor, including one `bindData` sets), or leave it on a page that is off (`validate/required.ts` treats a form or field as conditional when the page is off, or the node or an ancestor has `repeat`, `showIf` or `showIfAny`). It is refused with `POLICY_VIOLATION`, rule `required`. The check is on the change, so a document that already has one stays valid, and a form or field already under a condition, an opted-out one, and a new form are allowed. To do it on purpose, opt the form or field out first with `setRequired` `false`. Surfaces use their own rule ([app/surfaces.md](app/surfaces.md#required-content)).

To take required content out on purpose, change the mark first, in the same batch: `setRequired` with `null` deletes the mark, and with `false` it opts a form or field out. A form is required by its kind, so it needs `false`. The refusal is meant to be a decision, not an accident.

The site styles can also hold `textRange: { min, max }`, whole numbers from 1 to 400. A text size outside the range, in a node layer, a run style, a named text style or either end of a fluid size (`fluidSize.min` and `fluidSize.max`), is refused with a `POLICY_VIOLATION` whose `rule` is `textRange` and whose `allowed` is the range as two texts, such as `['11', '96']`. Node sizes are judged on the same unrolled tree, so that includes a size an instance or a component gives a part: in an override, in a look in use, or as the value of a `fontSize` property; a component nobody uses is not judged. With no `textRange`, no size is refused. `setSiteStyles` sets it, and `null` removes it.

A site colour follows the scheme. In dark, a colour on a light look is lightened 45% toward white, unless the entry has `darkValue` (`#rrggbb` or `#rrggbbaa`), which is used as it is; on a dark look an entry with no `darkValue` has no dark value. A colour used as a background (a card, a panel) needs `darkValue`, because lightening a background makes it harder to read ink on. A `darkValue` equal to `value` writes nothing extra, and a malformed one is refused at `styles`. A document with `darkValue` is refused by a beta.3 reader, which does not know the key.

A look sets its own dark page colours with `darkBg`, `darkInk` and `darkBrand`, each `#rrggbb`. Without them, a light look's dark scheme uses `#16151b` for the page, `#ecebf0` for the text and the brand lightened 45% toward white, and a dark look uses its own `bg`, `ink` and `brand` (a token on a dark look changes the dark scheme only). `checkLook` checks the contrast of the dark palette they make, as it does for light, and a value that is not a six-digit hex colour is refused. A document with these keys is refused by a beta.3 reader.

### Versions and migration

`migrate(doc)` runs registered steps from the document's version to the current one. It is pure, never changes its input, refuses a document from a newer version, and reports the path of the first node a step could not migrate. `previewMigration` is the same function under the name a tool uses to show what a migration would do.

The schema version is 2. The one step, from 1 to 2, gives `required: false` to every form or field it cannot show to be visible, because version 2 refuses a hidden required node and version 1 documents could hide a form: one hidden in its own tree (`hide` or `hidden: true` on it or an ancestor), every one inside a component's master, and every one under an instance (slot content), and every one in a page, the header or the footer whose tree, expanded through its components, reaches the element or depth limit (version 2 refuses such a cut tree when it holds required content). The step cannot see what a use does, so it exempts all forms inside components; that only loosens, as version 1 had no such protection. A form on a page that nothing hides gains no field. `restore` migrates an older revision the same way before it checks it, in a store that holds documents. A folder site is not migrated yet: its revisions are file contents, and a `site.json` that states another version is refused, a newer one with the advice to upgrade.

## Plug-ins

A product creates a registry and registers plug-ins on it. There is no global registry.

```ts
const registry = createRegistry()
registry.use(myPlugin)
```

A host may raise two page ceilings for every page built with a registry: the nesting depth and `appScripts`. It passes `limits` when it makes the registry, and the registry holds the values it uses in `registry.limits`, frozen.

```ts
const registry = createRegistry({ limits: { depth: 17, appScripts: 21000 } })
registry.limits // { depth: 17, appScripts: 21000 }
```

| Limit        | Default | Allowed                                |
| ------------ | ------- | -------------------------------------- |
| `depth`      | 12      | a whole number, 12 to 32               |
| `appScripts` | 12,000  | a whole number, 12,000 to 48,000 bytes |

Any other value, or another key, makes `createRegistry` throw (`Registry refused: limits.depth must be a whole number from 12 to 32.`). A limit can only be raised: the defaults are the lowest values. The validator, `compilePage`, `compileSite` and `compileSurface` all read the registry's limits, so a node nested deeper than 12 is checked like any other. The site cannot move either ceiling: `limits` in `culm.json` and `CompileOptions.limits` take `css` only. A registry made with no `limits` behaves as in 0.0.1-beta.2.

A plug-in is a plain object. It declares its `name`, `version`, the Culm API versions it supports (`api`, currently `[2]`), when it runs and its trust tier, and it may carry:

| Field        | What it adds                                                                       |
| ------------ | ---------------------------------------------------------------------------------- |
| `blocks`     | Ready-made sections, described below                                               |
| `sources`    | Data sources: a name, the fields of a row and sample rows                          |
| `rules`      | Extra validation. A rule is a named function from a document to a list of problems |
| `kinds`      | Extra node kinds                                                                   |
| `settingFns` | Named functions for the rare block setting that cannot be declared as data         |
| `toolScript` | The script of a site's [declared tools](app/actions.md): one per site, `in-page`   |

Registering two things under one name is an error.

### Blocks

A block has an id, a version, a name, a category and a list of **looks**. A look is a fixed tree of core nodes. `insertBlock` copies a look's tree into the site, gives every node its own id and tags the root with the block's name and version. From then on the nodes belong to the site, and each one can be edited on its own. A stored site never points back at a block. A link inside a block that points at a node of the block (`#faq`) follows that node to its new id; `#top` always means the top of the page, even when the block holds a node named `top`.

A block's **settings** are data. A setting has a key, a label, a type and a list of actions:

| Action   | Does                                                                                            |
| -------- | ----------------------------------------------------------------------------------------------- |
| `set`    | Writes the value to one or more paths in the tree                                               |
| `choose` | Each option maps to a bundle of writes and removals. Keys owned by any option are cleared first |
| `show`   | Hides or shows named nodes depending on whether the value is empty                              |
| `filter` | Sets a list's filter to a field and value                                                       |

`applySetting` validates the value, runs the actions and returns a new tree. `readSettings` reads the current values back from the same declaration. One setting can serve looks with different parts: a path whose node a look does not have is skipped.

Because a block with no functions is only data, it can be written as JSON.

### Data

A `list` node repeats its child over the rows of a named source. The query lives in the tree: filter, exclude, sort, skip, limit, group and nested repeats over a row's own collection. Text and settings can bind to a field of the current row or to a single value.

Culm never fetches. The caller passes the rows:

```ts
compilePage(site, pageId, {
  registry,
  data: {
    rows: { projects: [{ title: 'Alpha', years: '2024' }] },
    values: { 'has.projects': true },
  },
})
```

Rows are checked against the source's declared fields before anything compiles.

## Validation

```ts
const problems = validateSite(doc, registry)
```

`validateSite` checks the shape of the document, every tree (kinds, settings, styles per kind, which kinds may sit where, ids, limits, bindings against the data sources, component references and cycles), fonts and named styles, and then runs every registered rule. It returns a list and does not throw.

A problem has a stable `code`, a `message`, and where they apply a `nodeId`, a `path` to the field, the `allowed` values and the `rule` that raised it.

| Code                      | Means                                                                 |
| ------------------------- | --------------------------------------------------------------------- |
| `INVALID_DOCUMENT`        | The document's shape, version or a site-level value is wrong          |
| `INVALID_NODE`            | A node's field, id, style or position is wrong                        |
| `UNKNOWN_KIND`            | A node's kind is not registered                                       |
| `UNKNOWN_COMPONENT`       | An instance points at a component that is missing                     |
| `UNKNOWN_BLOCK`           | A block or look is not registered                                     |
| `UNKNOWN_SOURCE`          | A list or binding names a data source or field that is not registered |
| `RESOURCE_LIMIT_EXCEEDED` | A node, depth or byte ceiling was passed                              |
| `POLICY_VIOLATION`        | A product's own rule refused the document                             |
| `FETCH_FAILED`            | A font or icon could not be fetched                                   |

Wording may change. Codes keep their meaning.

A field or setting that Culm does not know, or does not act on yet, is refused. Nothing is dropped silently.

## Changing a site

A change is a request: a list of operations, applied to a known revision of a site. Nothing here changes a document in place. Every operation takes a document and returns a new one, or a refusal.

### Operations

There are 37 operations. Each has typed arguments, and `catalogue` lists them with an example of each.

| Group       | Operations                                                                                                                              |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Nodes (12)  | `add`, `remove`, `move`, `setProps`, `setText`, `setStyle`, `setHidden`, `setSlot`, `setRequired`, `bindData`, `setStates`, `setMotion` |
| Blocks (3)  | `insertBlock`, `setBlockSetting`, `updateBlock`                                                                                         |
| Pieces (4)  | `makeComponent`, `setInstance`, `detach`, `removeComponent`                                                                             |
| Site (8)    | `addPage`, `removePage`, `setPage`, `movePage`, `setSite`, `setLook`, `setSiteStyles`, `setFonts`                                       |
| Effects (1) | `addCustomEffect`                                                                                                                       |
| Live (6)    | `setBackends`, `setOrigins`, `setValues`, `setLiveSources`, `setLive`, `setGrants`                                                      |
| Tools (3)   | `setAgents`, `setTool`, `setActs` ([app/actions.md](app/actions.md))                                                                    |

A node is addressed by a tree and an id: `{ tree: 'header' | 'footer' | { page: id } | { component: id }, id }`. A component's tree has its own ids, apart from the pages. `add` fills in an id (the lowest unused `n` id), a slot and a name when the node leaves them out. `detach` turns an instance back into its own nodes: the component's own parts get new ids, while the root and the content a person placed in the instance's slots keep theirs. It is refused with `RESOURCE_LIMIT_EXCEEDED` when the instance, filled in, holds more than 2,000 elements, because the copy would be cut. `updateBlock` brings an inserted block to the registered version of its block and lists, as a note, the parts a person had changed. The block's root keeps its slot, placement, hiding, show conditions, lock and name.

A refusal is a list of problems. Each has a stable `code`, a `message`, and where they apply the `nodeId`, the `path` of the field, the `allowed` values and the `rule`. A problem from a batch also has `op`, the index of the operation that raised it. For a problem that a validation found at the end, `op` is the last operation that changed that node, and a problem that names no node, or names a node that no operation changed (a required text hidden by an ancestor that the batch hid, for example), has no `op`. A refusal about a page has the `path` `page` and no `nodeId`, because a page id is not a node id. A refusal about a node inside the node an `add` sends has the path to it, such as `node.children.2.id`. `INVALID_OPERATION` means the operation itself is wrong (an unknown id, a value of the wrong type, an unsafe key, an unknown operation name, with the allowed names listed). `UNKNOWN_BLOCK`, `POLICY_VIOLATION` and the other codes of validation mean the same as in validation.

### The change contract

```ts
{ site: 'main', baseRevision: 0, key: 'first-change', ops: [ /* up to 200 operations */ ] }
```

- `baseRevision` is the revision the request was made from. If the site has moved on, the request is refused with `REVISION_CONFLICT` and nothing is written.
- `key` is the request key, 1 to 200 characters. The same key with the same content returns the first result and applies once. The same key with other content is refused with `KEY_CONFLICT`. A refused batch does not use its key up: it is planned again if sent again.
- The batch is all or nothing. The operations run in order on a copy, and a later one can use what an earlier one created. The first refusal stops the batch.
- The document is validated once, after the last operation. A batch whose result has any problem is refused whole, and the problems come back.
- A request holds at most 200 operations and 1,000,000 characters of canonical JSON. Past either, it is refused with `RESOURCE_LIMIT_EXCEEDED`.

`plan(doc, registry, request, allow?)` runs the batch on a document and returns the result without a store. Before it checks, an alias pass rewrites `align` on a text to `textAlign`, a layer's `display` to `hidden`, and a rect shape's style `radius` to `geometry.radius`. `apply(store, registry, request, allow?)` does the same against a store, in four steps: replay the key, check the revision, plan, commit. Both return problems and never throw for a bad request. A store that throws makes `apply` reject with that error.

A successful result has `created` and `changed` (node references, with no repeats), `pages` (the ids of the pages affected), `notes`, and from `apply` the new `revision`. `created` and `changed` are what `diffSites` reports between the document before and after the batch: `created` is every id the diff lists as added, `changed` every id it lists as changed or moved that is not created. A node that was removed is in neither list (the diff lists it as removed), and a parent whose children changed is not changed. A page's own settings are in `pages`, not in `changed`. A note has a `kind` (`reset`, `expanded` or `info`), the node `ids` it is about and a `text`. One note says which links now lead to no page after a page was removed, switched off or given another slug. Culm does not rewrite links.

`allow` is a function a product passes to refuse an operation for its own reasons. It is called once for each operation, with the operation and the working document, and returns a problem or nothing. The result is a `POLICY_VIOLATION` with the `message`, `rule`, `nodeId` and `path` it gave when they are text (and `allowed` when it is a list of texts), and nothing else of what it returned; with the message "Not allowed." if it gave none, and with the rule `allow` if the function threw.

### The store

A store is the interface the contract writes through:

| Method                                                  | Does                                                                                                                                                 |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `head(site)`                                            | The latest `{ revision, doc }`, or problems if there is no such site                                                                                 |
| `get(site, revision)`                                   | The document of one revision, or `undefined`                                                                                                         |
| `replay(site, key)`                                     | The request and result recorded under a key, or `undefined`                                                                                          |
| `commit(site, { expected, doc, key, request, result })` | Writes revision `expected + 1` if the head is `expected`, as one step. Otherwise it returns `REVISION_CONFLICT`, `KEY_CONFLICT` or `SOURCE_CONFLICT` |

`memoryStore({ main: doc })` is a store in memory. It keeps every revision with its key, request and result, and copies in and out, so a document it returned cannot be used to change it. A store for files or a database follows the same four methods. The folder store is `fileStore` in `@culmjs/tools`.

### Reads

An agent reads a site without receiving the whole document. The four reads take a head (what `store.head` returns), never change it, and never throw.

| Read                                            | Returns                                                                                                                               |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `siteOutline(head)`                             | The site name, languages, text range, counts, style and font names, then one row per page and component                               |
| `pageOutline(head, tree, { depth, from })`      | One row per node: id, kind, parent, index, layouts it is hidden on, block of origin, required, a preview of its text                  |
| `readNode(head, tree, id, options?, registry?)` | One node without its children, the ids of the children and, for a block root, the current settings (only when the registry is passed) |
| `search(head, { text, kind, block })`           | The nodes that match every condition given, with a preview                                                                            |

A reply is at most `READ_CAP` (16,000) characters of JSON. A long string is cut and its path listed, and a node too large to show whole is shown with its largest fields replaced by their length. When a reply cannot hold every row it has `cut: true` and a `cursor` such as `"3:120:1k9x"` (the revision, the offset and a short tag of the read and the options that select its rows); pass it back in `options.cursor` (or `query.cursor`) to get the next rows. `readNode` adds the run and the character, and the node's tree and id to its tag. A cursor made for another revision is refused with `REVISION_CONFLICT`, so a page never mixes two versions of a site. A cursor made by another read, or by the same read with other options (another `depth`, `from`, tree, query, `what` or `id`), is refused with `INVALID_OPERATION` at `cursor`. The tag guards against mix-ups; it is not a proof, and for `diffSites` it is made from a glance at each document (its schema version, page count and node count), which tells an obviously different pair apart.

### The catalogue

```ts
catalogue(registry, { what: 'kinds' }) // compact rows, paged
catalogue(registry, { what: 'kinds', id: 'text' }) // one entry in full
```

`what` is `guide`, `kinds`, `operations`, `recipes`, `blocks`, `sources` or `effects`. It is generated from the registry, so a plug-in's kinds, blocks, sources and effects appear with the core ones. The list views are terse: `guide` is rows of plain sentences on composing a section; `kinds` is one string per kind (`kind(role): setting, setting`); `operations` is one string per operation with a `legend` for the long types; `recipes` is rows `{ recipe, name, guide, ops }`; a block is `{ block, name, category, looks, guide }`; a source has its fields; an effect has its name and minimum tier. A view with an `id` returns the one entry in full: a kind's settings with their `hint` (the grammar of a shape's `geometry`, `fill` and `stroke`), an operation's fields and example, a recipe's batch (its first operation aimed at the first page of the site, which `plan` accepts as it stands), a block's settings with a ready insert (pass `site` to name the first page of the site), a source's first sample row or an effect's numeric settings. Effect detail includes a `setMotion` example for a compatible site node, or describes the required target. An unknown `id` is refused with the code of its kind and the allowed names; an unknown recipe or effect is `INVALID_OPERATION` at `id`.

`GUIDE` and `RECIPES` are core data, like `OPERATIONS`: six recipes (`hero`, `split`, `cta-band`, `buttons`, `divider`, `card`) that use only site colours and leave node ids out so one can be applied twice. The five list replies `guide`, `kinds`, `operations`, `recipes` and `blocks` stay within 11,500 characters on the tests' fixture registry (9,273). Last measured on the former starter registry, and not again since: 11,007 for a site that declares tools, which also lists the three tool operations; 11,449 with live data, and 11,971 with both, which is over the figure. The live operations and the `island` kind are listed only where a site or registry uses them.

### Diff and restore

```ts
diffSites(a, b)
```

`diffSites` compares two documents and returns, for each tree with a difference, the ids that were `added`, `removed` and `moved`, and the `changed` ones with the paths of their changed fields. `site` lists the site-level keys that differ (`pages.<id>.inMenu`, `components.<id>`, `pages` for page order and so on), and `pages` lists the affected pages: the page whose own tree changed, every page that is on for a changed header or footer or a changed page `title`, `slug`, `on`, `inMenu`, `inFooter`, `icon` or `navLabel` (its menus show them), every page for a changed look or style, and the pages that use a changed component, also through a nested one. Its replies are paged like the reads. It never throws: a malformed document or options of the wrong shape give a refusal or an empty diff, and a tree nested past 64 levels is compared level by level down to that depth, and below it as one value.

```ts
restore(store, registry, { site: 'main', to: 0, baseRevision: 3, key: 'undo-1' }, allow?)
```

`restore` commits the document of revision `to` as a new revision. The history is kept, and the new document equals the old one. It follows the same contract as `apply` (a key of 1 to 200 characters, the revision), migrates an older schema, validates the document against the current registry, and calls `allow` once with `{ op: 'restore', to }`. A revision the store does not hold, or one above `baseRevision`, is refused with `UNSUPPORTED_CAPABILITY`. Restoring the head is allowed.

### The build identity

`buildIdentity(doc, data, registry, files?)` returns one SHA-256 as 64 hex characters, over the document, the rows and values given to the compiler, the framework version, the name and version of every registered plug-in in name order, and, when given, the SHA-256 of each font or asset file, sorted by path and then by hash (so the same set of files in any order gives the same identity). What is hashed is the JSON form of the rows and values, so a value JSON cannot represent (a function, a `Map`, a `Date` against its ISO text, `values: null` against no values) does not tell two builds apart. The same inputs give the same identity, and a change to any one of them changes it. It is asynchronous, and it rejects with an `Error` if the rows or the document cannot be written as JSON. `FRAMEWORK_VERSION` is the version it uses.

## Compiling

| Function                                       | Returns                                                                                                                                                             |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `compilePage(doc, pageId, options)`            | One page: `html`, `css`, the `scripts` it needs, `stats` and any `problems`                                                                                         |
| `compileSubtree(doc, pageId, nodeId, options)` | One node's `html` and `css` in editing mode, with class names prefixed by the node id so a replaced part never collides with the page, plus the page-wide `pageCss` |
| `compileSite(doc, options)`                    | A file for every page that is switched on, and a manifest of scripts and styles with their sizes                                                                    |

Options: `registry` (required), `data`, `mode` (`'live'`, `'edit'` or `'measure'`), `links` (how page slugs and file ids become addresses), `lang` and `fontBase`.

A product that compiles Culm pages inside its own service can add four things of its own:

- `head`: tags written into every page's `<head>`, in every mode, after the title and before the style. No head tag can run a script or change the policy. Some do change page-wide behaviour: a `rel="icon"` link can override the favicon link Culm writes, and a `meta` named `referrer` or `color-scheme` applies to the whole page. Only these are taken:
  - a `link` whose `rel` is `canonical`, `alternate`, `icon`, `apple-touch-icon`, `me`, `author`, `license`, `privacy-policy` or `terms-of-service`. A stylesheet, `preload`, `modulepreload`, `prefetch`, `preconnect` or `dns-prefetch` link is refused.
  - a `meta`, unless it has `http-equiv` or `charset`, or is `name="viewport"`. Culm writes the charset and the viewport itself.
  - a `script` whose only attribute is `type: 'application/ld+json'` and whose content is a `json` raw. Its text is escaped so it cannot close its tag.

  Attribute names must be lower case, and none may start with `on`. `compileSite` gives every page the same `head`; a product that needs tags of its own on each page, such as a canonical address, compiles each page with `compilePage`.

- `hostScripts`: script texts, each written as its own classic inline `<script>` at the end of `<body>`, after Culm's own tags, and listed in `script-src` by its SHA-256 hash. Being inline, they run as the parser reaches them, before Culm's deferred files (`_culm/live.js`, `_culm/nav.js`, `_culm/agent.js`). They are written in live and measure mode only; the editing canvas has no policy and runs none. A text that contains `</script` (in any case), `<!--`, a carriage return or a NUL is refused. `</script` would end the element early. After `<!--`, a `<script` puts the HTML parser in its double-escaped state, where a later `</script>`, Culm's own closing tag included, no longer ends the element. The parser turns a carriage return into a line feed and a NUL into U+FFFD, so the browser would hash different text and block the script. Their bytes are reported as `stats.scriptBytes.host` and are not part of any Culm ceiling: the product sets its own. Neither they nor the `head` tags count toward the page's elements.
- `frameOrigins`: origins the product's frames load from, added to `frame-src`. Each is a plain `https:` origin, or, for local development, `http://localhost` or `http://<name>.localhost` (names of lower-case letters, digits and dashes), with or without a port. Anything else is refused, including a path, a query, a fragment, credentials, a trailing slash, upper case and any other `http:` host.
- `alternates`: the page in each of the site's languages, as `{ code, href, name }`. Culm already takes a page's `lang` and `dir` from the document's `languages`; an alternate adds what Culm cannot know, the address and the name.
  - `code` must be one of the document's `languages` codes, and each code appears once. A site with no `languages` cannot pass alternates.
  - `href` is a local path (`/ja/`) or an `https://` address. `http:`, `//host`, `mailto:`, `#`, `javascript:` and relative addresses (`ja/`, `https:ja/`) are refused. Search engines expect a fully qualified address in an `hreflang` link, so a local path works in the menu, but a product that wants its alternates read for search passes `https://` addresses.
  - `name` is 1 to 40 characters, written in its own language (`日本語`, not `Japanese`).
  - `x-default` is not one of the document's `languages`, so it cannot be an alternate. A product writes it through `head`, as a `link` with `rel: 'alternate'`, `hreflang: 'x-default'` and its `href`.
  - The current alternate is the one whose `code` is the page's language (the `lang` option, or the first of the document's `languages`). An alternate cannot mark itself current, so the menu and the page's `lang` never disagree; a `current` key is refused like any other unknown key.

  Culm writes each as `<link rel="alternate" hreflang="<code>" href="<href>">` in `<head>`, in every mode, right after the `head` tags. A `menu` with `which: "languages"` lists them in that order: each link carries `lang` and `hreflang` set to its code, and `dir` when its language runs the other way from the page's (from the same `languages` list: `dir="rtl"` on an LTR page, `dir="ltr"` on an RTL one), and the current one has `aria-current="page"`; with no alternate in the page's language, none has it. As a dropdown (`as: "dropdown"` or `foldOn: "phone"`), its button reads the current language's name in that language, or "Languages" when no alternate is current. In edit mode the menu draws the same links without addresses, as the page menu does. With no alternates a languages menu draws nothing, and the compile succeeds. `half`, `limit`, `viewAll` and `icons` apply to page menus only. `culm build`, `culm dev` and the MCP server pass no alternates, so there a languages menu draws nothing.

A bad value in any of the four refuses the whole compile, at its place (`head.0`, `hostScripts.1`, `frameOrigins.0`, `alternates.0.href`). `compileSite` carries the script hashes and frame origins into the site's one policy, so every page and `_headers` hold them. `compileSite` gives every page the same alternates; a product whose pages have addresses of their own in each language compiles each page with `compilePage`. `compileSubtree` checks all four. It writes none of the first three, since it returns one node, but a languages menu in that node draws its links. The surface compile does not take them.

With `navigation: "swap"`, a page swap replaces the body and re-runs only Culm's own base script. So a page with host scripts is always loaded in full (`data-n="0"`), and a page that loads in full does not load `_culm/nav.js`: a site with no page that can swap ships no `nav.js`, and its policy drops the `'self'` that navigation puts in `connect-src`. That is `connect-src 'none'` only where the site declares no backend and no island has `fetch: "self"`. A swap keeps the `head` tags and alternate links of the first page loaded. A swap checks only `data-n`, the page's files and the policy, so compiling each page with `compilePage` does not prevent one: two pages with different canonical links but the same scripts are both swappable. A product that needs each page's own `head` tags or alternate links in place leaves `navigation` unset, so every page loads in full.

Each of these validates first. If the document, the rows or an option has a problem, nothing is compiled: `compilePage` and `compileSubtree` return `ok: false` with the problems, and `compileSite`, which has no `ok` field, returns them in `problems` with no files. On valid input, `compileSite` leaves a page that fails out of the files and returns that page's problems with `pages.<id>` in front of their path.

### What a page contains

- All static content is in the HTML. A page with no live node, no island, no declared state and no popover that starts open is complete with scripts off. With scripts off, a block that only a declared state shows (a tab panel other than the first, for example) stays hidden, because only the states script changes a state, and a popover that starts open stays closed. Its words are still in the HTML. On a page with a live node or an island, a live list has no rows, a live form sends nothing and a framed island is blank until its script runs ([app/live-data.md](app/live-data.md)).
- One `<style>` element: font faces, the base rules the page's markup uses (the core rules always; the rules for patterns, embeds, popovers and dialogs, placeholders, details markers and forms only on a page with one), the look and the page's own rules. A page with an island, a host script or a plug-in's tool script has every group, since that script may add markup the page does not hold. Nodes with the same rules share one class. A style that names one of the look's fonts (its heading, body or label font) is written as that font's variable, `var(--s-head)`, `var(--s-body)` or `var(--s-label)`, which the look block defines with the same stack; any other font is written as its stack.
- With `favicon` in `culm.json`, one `<link rel="icon">` to that file. Without it the head names no icon.
- In live mode, one inline script made of the parts the page needs:

| Script    | Size          | Included when                              |
| --------- | ------------- | ------------------------------------------ |
| base      | 304–688 bytes | always (includes open/mail when used)      |
| states    | 1,678 bytes   | a node on the page uses states or triggers |
| timeline  | 5,121–7,655 B | the rendered page needs the motion host    |
| gpuLoader | 892 bytes     | the page renders GPU/WASM regions in main  |
| gpuHost   | 9,513 bytes   | lazy `_culm/gpu.js` asset (loaded via SRI) |

- A site can opt into five more scripts, each its own file loaded with an integrity hash, only on a page that uses it: live data and sign-in (`_culm/live.js`), in-place page changes (`_culm/nav.js`), islands (`_culm/islands.js`, with a sandboxed frame for an island that comes from a package), the pointer's place for a container with `track` (`_culm/pointer.js`) and the list tools (`_culm/tools.js`). A site with tools on and a listed plug-in that supplies a tool script also gets `_culm/agent.js`, loaded the same way on a page that carries a tool table ([app/actions.md](app/actions.md)). Every page still holds all its static content; a live list has no rows, a live form sends nothing and a framed island is blank until its script runs. The site policy is written first in every page. See [app/live-data.md](app/live-data.md), [app/islands.md](app/islands.md), [app/packages.md](app/packages.md) and [app/policy.md](app/policy.md).
- In editing mode there is no script, and every node's element carries `data-id` so an editor can map the page back to the document.
- A text node still marked as an untouched sample is left out of a live page and kept in editing mode.

### Browsers

Every check and every browser test in this repository runs in Chromium. No test runs in Safari or Firefox, so what a built page does there is not measured.

A built page depends on browser features that include these. The list is not complete. An engine without one of them does what the right column says, as read from the emitted CSS and scripts; no version numbers are given, because none were tested.

| Feature                                              | Used by                                                                 | Without it                                                                                                                              |
| ---------------------------------------------------- | ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `color-mix()`                                        | the base CSS of every page (muted text, rules)                          | those colours are not set; there is no fallback                                                                                         |
| `:has()`                                             | a side header, a revealed footer, `fitWidth`, a GPU region, `unitHover` | the layout that rule sets is not applied                                                                                                |
| The `popover` attribute and `:popover-open`          | a popover layer                                                         | the layer is always shown                                                                                                               |
| Container queries (`container-type`, `cqw`)          | `fitWidth`                                                              | the line is not sized to its parent                                                                                                     |
| `@property`                                          | motion that moves on both axes, and fades; `pulse`                      | that motion does not run as written; a block that pulses only on another layer plays the pulse of a pulsing block around it; not tested |
| Scroll-driven animations (`animation-timeline`)      | motion linked to scroll                                                 | the rule is inside `@supports`; the content still shows                                                                                 |
| `Object.hasOwn`                                      | the live script, and one read in the islands script                     | the live script stops; no value or live node works                                                                                      |
| `import()`, `IntersectionObserver`, `ResizeObserver` | the islands script                                                      | no island loads                                                                                                                         |
| The dynamic viewport unit (`dvh`)                    | page height, the side header                                            | the `vh` line before it applies                                                                                                         |

The inline scripts and the opt-in script files are built with esbuild's `es2017` target. That is a syntax target only: the build adds no missing API, and it leaves `import()` in the islands script as it is. [app/live-data.md](app/live-data.md) gives the floor of the live script. `@culmjs/surface` ships ES2022 modules.

### Budgets

| What                                                                                    | Ceiling                     |
| --------------------------------------------------------------------------------------- | --------------------------- |
| All shared scripts on a page                                                            | 20,427 bytes                |
| Base script                                                                             | 10,000 bytes                |
| States script                                                                           | 6,193 bytes                 |
| Timeline script                                                                         | 8,192 bytes                 |
| GPU host script (`_culm/gpu.js`)                                                        | 9,513 bytes                 |
| Shader source per page                                                                  | 16,384 bytes                |
| CSS per page (a site can change it: `limits.css` in `culm.json`)                        | 16,000 bytes                |
| Elements per page                                                                       | 2,000                       |
| Nesting depth                                                                           | 12                          |
| Live, navigation, islands, pointer and tools scripts, island modules and frame runtimes | 12,000 bytes (`appScripts`) |
| Live script                                                                             | 6,000 bytes                 |
| Navigation script                                                                       | 2,500 bytes                 |
| Islands script                                                                          | 3,500 bytes                 |
| Pointer script (`_culm/pointer.js`)                                                     | 1,500 bytes                 |
| Tools script (`_culm/tools.js`)                                                         | 4,500 bytes                 |
| Tool script (`toolScript`), checked when its plug-in registers                          | 3,456 bytes                 |

A host can raise the nesting depth and `appScripts` for every page it builds ([Plug-ins](#plug-ins)); the table gives the defaults.

Sizes are raw minified bytes. Shader source counts the final text shipped, one trailing newline per definition. The 512-byte raw / 684-byte base64 WASM module ceilings are enforced when an effect is registered, not per page. `compilePage` reports a page that passes a ceiling as a `RESOURCE_LIMIT_EXCEEDED` problem, with the figure in `measured` and the ceiling in `limit`, and returns its real figures in `stats`. A page nested past the depth ceiling as written is refused by the validator instead (`This layout is nested more than 12 deep.`, at the first node past it); a page that passes it only once its components are filled in is built and reported at `depth`.

The five app scripts are separate files (`_culm/live.js`, `_culm/nav.js`, `_culm/islands.js`, `_culm/pointer.js`, `_culm/tools.js`, each loaded with an integrity hash), loaded only on a page that opts in, and count against `appScripts`, not the shared 20,427. At the time of writing they are 5,099, 2,381, 2,761, 1,036 and 3,703 bytes (tools 275 more on a page with a scheme button), and a frame's runtime is 714 bytes for each frame on a page. Together the five are 14,980 bytes, but no page loads all five: a page loaded in full (a tool table, `track`, a list tool, a timeline, a GPU effect or host scripts) loads no `nav.js`. Live, navigation and islands are 10,241, so a page with them passes the default `appScripts` of 12,000 until its island modules and frames add 1,760 bytes. Live, islands, pointer and tools are 12,599 (12,874 with a scheme button), over 12,000 before any module or frame. A host raises `limits.appScripts` ([Plug-ins](#plug-ins)); a folder site sets it in `culm.json`. See [app/live-data.md](app/live-data.md). The tool script (`_culm/agent.js`) is also a separate file with an integrity hash; its bytes are reported and are not counted against `appScripts`, and it is held to 3,456 bytes when its plug-in registers.

CSS-only motion ships no timeline script. The shared 20,427-byte cap applies independently of the individual script ceilings. It was 20,000 until 0.0.1-beta.3, when the loop added 121 bytes to the timeline script (7,214 to 7,335), and 20,112 then; 0.0.1-beta.4 raised it to 20,427 when the timeline grew by 320 bytes (7,335 to 7,655) so that a split keeps its kerning, so the largest page (base with open and email, states, the full timeline and a GPU region) is 20,427 bytes, at the ceiling. The [stage comparison](motion/exit.md) gives measured byte totals and the desktop and phone frames the owner accepted; the Stage 3c blind recreate rerun and the matched [Culm vs. Astro & GSAP comparison](comparison/README.md) are closed.

## Measure

The `measure` layer of the core says what is wrong with a rendered page, in a form an agent can act on, and confirms a repair. It has no browser in it: it takes measurements that a runner made and returns findings.

- `PROBE_SCRIPT` is one function a runner evaluates in the page. It returns, for every element with a node id, its box, whether it paints, its background, clipping (`hidden` or `clip`), whether it scrolls (`auto` or `scroll`, written only when true), text lines and size, and tap size. A line may end at a space, a hyphen or a dash (`–`, `—`) without counting as a broken word, and a space, a hyphen or a dash may start a line (a space after an inline span keeps a box and can), and a line may wrap at the white space between two inline spans. Thai, Lao, Khmer and Myanmar break between dictionary words, so a break between two letters of one of those scripts is not a broken word either; a word of those scripts split by a Latin letter is still judged by the Latin rule.
- `runChecks(input)` takes those measurements for every layout of one page, and returns findings. There are 35 checks and one row for a compile problem (`invalid`). Class 1 is a compile problem, class 2 a defect (`off-screen`, `overflow`, `broken-word`, `h-scroll`, `overlap`, `contrast`, `tap-target`, `crowded-phone-row`, `unnamed-link` (a linked picture with no `alt`, an icon-only button with no `label`, or a linked icon with no `label` or `tip`), and for shapes `shape-covers`, `shape-complex` and `raw-colour`; and the design findings `stretched-button`, `header-edge`, `hero-bare`, `orphan-heading`, `bleed-gutter`, `all-stacked`, `no-accent`, `chrome-as-inserted`, `side-stripe`, `gradient-text`, `glow` and `emoji-icon`, and `fonts` (text in a script that the font it is set in declares no face for, as the compiler resolves that font: the block's own (its base layer, text style, runs and marks; a hover, focus, state or `when` font does not count, and is not passed to its children), else a heading's or a labelled button's role font, else its parent's; a `range` in the font's `font.json` that holds the script; a face with no `range` counts as latin, since the check does not open the file), each with a `fix`) and class 3 taste (`column`, `alignment`, `symmetry`, `rhythm`, `empty-band`, `line-length`, `heading-order`, `duplicate-heading`, `stacked-row`, `phone-order`). The thresholds are in `THRESHOLDS`. The ink `bleed-gutter` and the other design checks read is what a block shows: a box that scrolls (`overflow` of `auto` or `scroll`) cuts the text it holds at its own edge. A measured page's `stats.styleBytes`, `stats.scriptBytes` and `stats.elements` are the build's: a measured page holds pulse and drift still and loads no app script, so the compiler also compiles it as a build does and reports that copy's figures. They count the pulse, drift and motion CSS, the base rules its islands, frames and tool table ask for, the tools rules, and the live, nav, islands, pointer, tools and frame scripts with the island modules, so a page over `css`, `appScripts` or `elements` fails `culm check` and the `measure` tool as it fails `culm build`. A measured page takes about twice as long to compile. `runChecks` takes the document (`doc`), not a root, and unrolls the header, the page and the footer itself.
- A finding names the check, the class, the page, the width, the theme, the direction, the nodes, what was observed, what was expected, and a `key` (`findingKey`) that is the same on every run for the same defect (for a `fonts` finding the key also names its script).
- `buildReport` joins the findings of many cells into one `Report`, and `compareReports(old, new, doc)` says, for each earlier finding, whether it is `fixed`, still `present`, `unobservable` (every node of the finding is gone or hidden at the finding's width) or `unchecked`, and lists the findings that are new.
- The measure profile is version 1: widths 1280, 834 and 390, themes light and dark, each direction the site's languages declare, and the default state of each part. `MEASURE_PROFILE` is that version, and a report says what the profile skipped.
- `compilePage` accepts `mode: 'measure'` for a runner: the live page with the node ids on its elements. `compileSite` and `culm build` never use it.

`isRequired(node, form?)` is also public: the rule that decides whether a node is required, so a product's guard cannot drift from core's.

`targetOf(action)` and `TARGET_KEYS` are public too: the one list of the trigger actions that name a node by id (a list tool's own word, `copy: "address"` or `progress: "page"`, names none), which the folder loader and writer read instead of keeping a copy.

## Tools

`@culmjs/tools` depends on `@culmjs/core` (a peer dependency), `@modelcontextprotocol/sdk`, `jsonc-parser`, `htmlparser2` and `postcss`. It adds what needs files, a browser or a port.

| What           | Does                                                                                                                                                                                                      |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Folder sites   | `loadFolder` reads a folder of JSON files into the document with a source map; `fileStore` is a `SiteStore` that writes changes back into the same files and keeps history in `.culm/`                    |
| `culm` command | `init`, `dev`, `build`, `check`, `add`, `approve`, `expand`, `render`, `schema`, `agents`, `mcp`                                                                                                          |
| Dev server     | Serves the pages on `127.0.0.1`, reloads on save, and shows an overlay with file, line and message when a save has a problem                                                                              |
| Measure runner | Opens Chrome over the DevTools protocol on a pipe, with no dependency and no port, and runs the probe and the checks on every page                                                                        |
| MCP server     | `createMcpServer`: 6 authoring tools by default (`culm mcp` / `jsonOps: true`, including `render`), or 12 full tools (`culm mcp --full`), over stdio and optionally a local HTTP port with a bearer token |
| JSON Schema    | `authoringSchema(registry)` and `culm schema`: completion and checks for the folder's files in an editor                                                                                                  |

Read [docs/folder-sites.md](folder-sites.md) for the folder format, `.culm/` and the commands, and [docs/mcp.md](mcp.md) for the MCP tools, what `protect` refuses and the local port.

## A new site

`culm init` writes a blank site: `culm.json` with no plug-in, `site.json` with the default look, named styles, a header (site name and menu) and a footer (note and menu), and one page, `pages/home.json`, with a heading and one line under it. It registers no block. The data is `BLANK_SITE` in `packages/tools/src/cli/blank.ts`, and `packages/tools/__tests__/cli/blank.spec.ts` shows that it loads, compiles and passes the schema with no problem.

Tokens: colours `ink #1c1917`, `canvas #fafaf9`, `brand #b45309`, `muted #57534e`, `line #e7e5e4`; text styles `eyebrow` 11, `body` 17, `lead` 20, `h3` 24, `h2` 32, `h1` 48. A new site sets `textRange` to 11–96px for regular text with `displayMax: 240` for H1/H2. Phone size, leading and tracking can be set independently. Spacing: `xs` 4, `s` 8, `m` 16, `l` 24, `xl` 40, `2xl` 64. Fonts are the system stacks only. The home heading is required content.

### First run

```sh
npx culmjs init my-site
cd my-site
npm install
npm run dev     # serve the site; reloads on save
npm run build   # write the site to dist/
```

`npx culmjs init my-site` runs the same `culm init` as `npx -p @culmjs/tools@beta culm init my-site`; the `culmjs` package only starts the `culm` command of `@culmjs/tools`. The packages are a beta, published under the `beta` tag (`culmjs` is under `latest`, so that `npx culmjs` finds it), and they need Node 22.18 or later. To use a checkout of this repository in place of npm, run `npm run pack:all` (it writes five tarballs to `.pack/`; `init` uses the core and tools ones), then `node packages/tools/bin/culm.js init my-site --from .pack`, then `npm install` in `my-site`. `--from <folder>` is a folder that holds `culmjs-core-*.tgz` and `culmjs-tools-*.tgz`; `init` then writes `file:` dependencies on them in place of version numbers. A relative `--from` is resolved against the folder you run the command in.

`culm init <folder> [--from folder]` writes the blank site into a new or empty folder. A folder that holds anything, hidden files included, is refused, and the message lists up to five of the names found. It also writes a `package.json`, a `culm.schema.json`, a `.gitignore` (which excludes `node_modules`, `dist`, the `.dist-build-*` folder a build stages in, and `.culm/`) and a `.gitattributes` (the line `packages/** -text`, so git does not convert the line endings of an approved package).

## Guarantees and their limits

What the code holds today, each backed by tests:

- `validateSite`, `migrate`, `checkRows`, the three compile functions, `plan`, `apply`, `restore`, the four reads, `catalogue`, `diffSites`, `runChecks` and `compareReports` return problems for bad input and do not throw. `buildIdentity` rejects when its input cannot be written as JSON.
- No operation changes the document it is given.
- A batch is saved whole or not at all, a request key applies once, and a reply of a read never passes `READ_CAP`.
- Culm writes every byte of HTML through one writer with one escape function. A text, an attribute value, a page title or a row cannot open a tag.
- Addresses are limited to `http`, `https`, `mailto`, in-page anchors and in-site paths. Anything else writes no `href` or `src`.
- Every value from the document that reaches CSS is checked first as a known keyword, a number or a colour.
- A file path produced by `compileSite` comes from a validated slug and cannot leave the bundle.
- The same document, rows and options compile to the same bytes.

What the tools add, each backed by tests:

- A folder loaded and written back with no change leaves every file byte for byte the same, comments included. A write to a file that changed since it was loaded is `SOURCE_CONFLICT` and changes nothing.
- Every problem and measure finding on a folder site names a file and a line.
- `culm dev`, `culm mcp --port` and the measure runner bind or serve `127.0.0.1` only. The loader reads inside the project folder only, and `culm build` deletes only inside an output folder that holds a manifest it wrote.
- Measure never downloads a browser and never contacts an address outside the compiled bundle. `build` and `dev` make no network request.
- The dev server's reload code is in no file `build` writes.

What it does not do:

- Culm builds local files; it does not publish them to a host, and it runs no backend. A built page can sign a visitor in to a web service you declare, in the visitor's browser; the service decides what the key unlocks, and a page marked "signed-in only" is still a public file ([app/live-data.md](app/live-data.md)).
- A plug-in named in `culm.json` runs as code with your rights, and a caller that can write the files can bypass every operation. Both are stated in "What this does not protect" in [folder-sites.md](folder-sites.md).
- Measure covers the default state of each part. Hover, focus, open and other states are listed as skipped, not measured.
- A removed or moved page does not rewrite the links that pointed at it. The result says which links now lead nowhere.
- A plug-in's block functions and rules are ordinary code that runs with the product's rights. Culm checks what they return. It does not sandbox them.
- The site policy limits what a page loads and where its scripts and forms send things. It does not restrict navigation, and on a host that cannot send headers it is only a `<meta>` ([app/policy.md](app/policy.md)).
- An in-page island is trusted code that can read the sign-in key. A framed island can leak the rows it was granted, and WebRTC egress from a frame is open (measured in Chromium with the test driver's flags dropped; Safari and Firefox not run) ([app/islands.md](app/islands.md)).
- A package's approval is disclosure, not a review, and the lock file needs code review. A shell with a pseudo-terminal could still approve a package, as it could edit the lock by hand ([app/packages.md](app/packages.md)).

## Package layout

`@culmjs/core` exports its public names from the package root, and by area from `/document`, `/style`, `/layout`, `/scripts`, `/registry`, `/validate`, `/data`, `/compile`, `/ops` and `/measure`. A test pins the exact set of names the root exports, so a new public name is always a deliberate change.

Inside, the code is layered in this order: `scripts`, `document`, `style`, `layout`, `registry`, `validate`, `data`, `compile`, `ops`, `measure`. A script fails the build when a layer imports from a later one.

`@culmjs/tools` is a separate package. Its source imports `@culmjs/core` by its public sub-paths only, never by a relative path into another package, and the lint rules hold that boundary. `@culmjs/webmcp` is a third package, a plug-in; its source imports only the root of `@culmjs/core` and its own files, and the lint rules hold that too. `@culmjs/surface` is a fourth package; its source imports the root of `@culmjs/core`, `@culmjs/core/internal/projection` and `@culmjs/core/scripts`, and `mount.js` bundles what it uses. `npm test` needs no browser. One of its tests installs the five packed packages and needs the npm registry for the dependencies of `@culmjs/tools`; with no registry that test fails within seconds and the others still run. The tests that open Chrome are in `packages/tools/__browser__`, `packages/webmcp/__browser__` and `packages/surface/__browser__` and run with `npm run test:browser`.
