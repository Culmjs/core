# Culm: what it is

Culm is a JavaScript framework that builds websites from data. This page says exactly what exists in the repository today. The package is `@culmjs/core`. It has no runtime dependencies and runs in Node 22.18 or later, edge workers and the browser.

This page describes the site document, validation, compilation and checked operations in `@culmjs/core`. `@culmjs/tools` provides folder sites, the CLI and [agent authoring over MCP](mcp.md#ordered-json-edits). `@culmjs/webmcp`, experimental, is a plug-in that supplies the tool script for [declared tools](app/actions.md) ([README](../packages/webmcp/README.md)).

It is long, and each rule stands beside the key it belongs to. Shorter pages with examples: [nodes at a glance](nodes.md), [states, tabs and dialogs](states.md), [lists and rows](lists.md), [motion](motion.md), [charts and shapes](shapes.md), [forms](forms.md) and [writing a plug-in](plug-ins.md).

Looking for a word such as lazy loading, carousel, server rendering or payments? [What Culm does, and what it does not](not-supported.md) says yes or no to each.

## The idea in three sentences

A site is one versioned JSON document. A folder site states the version as `schemaVersion` in `site.json`, and a folder that states none is read as the current version. People and agents change the document, never page code. Culm checks the document and compiles it to static HTML and CSS, and it compiles nothing from a document that has problems.

## The site document

The document holds the pages and what they share.

| Part                      | Holds                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `schemaVersion`           | Which stored structure the document uses. Today it is 2                                                                                                                                                                                                                                                                                                                                                                                    |
| `pages`                   | Each page has an id, a title, a slug and a root node; `navLabel` (1 to 60 characters) is the words of its menu entries in place of the title, `group` is the heading it stands under in a menu of `groups`, `search: false` keeps it out of the site's search, and `cache` and `dnsPrefetch` win over the site's; `description`, `image`, `jsonLd`, `each`, `lang`, `translationOf`, `titleOnly` and `notFound` are what it says of itself |
| `header`, `footer`        | A node tree each, shared by every page                                                                                                                                                                                                                                                                                                                                                                                                     |
| `components`              | Reusable trees. An `instance` node points at one                                                                                                                                                                                                                                                                                                                                                                                           |
| `fonts`, `styles`, `look` | Fonts in use, named styles (colours, text styles, spacing, shadows) and the site's look tokens                                                                                                                                                                                                                                                                                                                                             |
| `languages`               | Language codes, direction, `labels`: the words a page shows for its menus, skip link and cookie prompt, and `overrides`: what the language changes in the header and the footer                                                                                                                                                                                                                                                            |
| `cache`                   | Optional: how long a visitor's browser keeps a page ([app/policy.md](app/policy.md#how-long-a-browser-keeps-a-page))                                                                                                                                                                                                                                                                                                                       |
| `dnsPrefetch`             | Optional: whether a page has a browser look up the hosts it links to before a click ([app/policy.md](app/policy.md#looking-up-linked-hosts-early))                                                                                                                                                                                                                                                                                         |
| `url`                     | Optional: where the site is published, for full addresses and the sitemap                                                                                                                                                                                                                                                                                                                                                                  |
| `redirects`               | Optional: old addresses, each with its new one ([folder-sites.md](folder-sites.md#sitejson))                                                                                                                                                                                                                                                                                                                                               |
| `agents`                  | Optional: whether the site's declared tools are on ([app/actions.md](app/actions.md))                                                                                                                                                                                                                                                                                                                                                      |

An `instance` names its component's changes in `set` (a value for each of the component's properties) and `overrides` (a change for each part, by the part's id; a part inside a nested component is `<use id>.<part id>`, its top part included). A look's change to a part is `style`, `props` and `hide`; a use's may also hold `on`, which takes the place of the part's triggers, and `tool`, which takes the place of its tool (`[]` and `null` remove them). A `hide` written on a component's own top block, in the component itself, is kept and not used, because the use decides whether it is shown: put the `hide` on the use, or in a look. An outer use can add a `hide` to a part but cannot lift one. A `set` or a binding for one run of a text whose chosen look has fewer runs is kept and not drawn, so switching looks never makes a document invalid and switching back brings the words back.
| `hideEmails` | Optional: `false` writes each mail address as it is. Without it a live page holds the address in two parts, and with scripts off such a link leads nowhere ([nodes.md](nodes.md#text-and-links)) |
| `print` | Optional: `true` makes a page print well: white ground, light colours, no buttons or menus, folds open ([nodes.md](nodes.md#paper)) |

A page slug is a site path. It begins with `/`, the home page is exactly `/`, and each segment uses lowercase letters, digits and dashes. `compileSite` reports a problem when no page that is switched on has the slug `/`, and still returns the files, so a preview can show a site that has no home page yet.

On a live page with a header, the header sticks to the top of the window (not in a window under 521 px tall), and the page has `html{scroll-padding-top:6em}`, so an anchor, a focused field or an invalid field the browser scrolls to lands below the header. The header's height is its content's and is not known when the page is built, so 6em is a fixed allowance that covers the headers of the example sites (57 to 84 px); a taller header can still cover the top of what it scrolls to. A side header (`side`) is a column beside the page from 901 px up, or past the layer its `foldOn` names, and covers nothing there, so the page takes the allowance back at those widths (`scroll-padding-top:0`). A page with no header has no such rule.

## Nodes

A page is a tree of nodes. A node has:

- `id`, `kind` and `name`
- `props`: the settings its kind allows
  - A `pattern` (on a `free`, `box`, `row` or `column`) may take `drift: "x" | "y" | "xy"` and `driftMs`, a whole number from 4000 to 120000 (absent: 30000). The tiles then move along that axis by exactly one tile per `driftMs`, forever, on `background-position`, so the loop has no seam. A `lines` or `diagonal` tile is given a tile size of its own to move by. `lines` are horizontal and look the same at every x, so they move on `y` only: with `x` they hold still. It is CSS only. It holds still under `prefers-reduced-motion: reduce`, in the editor and under `culm check`, and it waits [while it is far from the window](#animate-far); the pattern stays. A drift on a `rings` pattern is refused at `props.pattern`, as is any other axis or a `driftMs` out of range.
  - A block's `tip`, a `spotlight` in any of its style layers and a `pattern` with `cursor` each draw in its `::after`, so a node takes at most one of them (a `tip` from a field counts); a second is refused at `props.tip`, or at `style.<layer>.spotlight` when there is no tip. A part a component use puts together is held to the same rule: when its overrides, its set values, or the variant they or a property's default pick bring the second, the use is refused at `parts.<part>.props.tip` (or `.style.<layer>.spotlight`).
  - **The width of a code text.** A code text (`level: "code"`) on a site with `centreMaxWidth` that sets no width is `min-width:0;contain:inline-size;width:100%`, and fits wherever it sits (in a grid, a column or a row): a long line scrolls inside the block and never widens a phone's page.
    - **With a `width`.** One with a `width` in any layer (base, tablet, md, sm or phone) keeps that width and is contained too (`contain:inline-size`, with `max-width:100%` unless every width it sets is `"fill"`, and `width:100%` when its base layer sets none), so it fits in a grid as well.
    - **With `width: "fit"`.** One with `width: "fit"` in any layer is `min-width:0;max-width:100%` instead, as containment would make it zero wide: it is capped in a column or a row, but directly in a grid, or in a column in a grid, its long line still widens its track and the page.
  - A `field`'s input text is `var(--s-ink)`, the pair of its `var(--s-bg)` background, so it reads in a box with a `deep` fill.
  - The dot of a menu's `currentMark: "dot"` hangs 11 px out, in the middle of the 16 px gap between entries; in a dropdown's panel it sits 2 px in from the link's start edge, inside the panel.
  - **Reading direction and dropdowns.** A code text reads left to right (`direction:ltr`, isolated from the text around it) on a right-to-left page too, and a dropdown's open panel hangs under its summary from the summary's start edge; in a browser with CSS anchor positioning (`position-try-fallbacks` and `anchor-scope`, so each panel keeps to its own summary) it is placed against the summary and flips to the summary's other edge when it would leave the screen, and an upward panel (`drop: "up"`) sits just above the summary. A browser without anchor positioning keeps the start edge, so there a panel near the page's far edge can run off the screen.
  - A `form` and a `list` place their children with `slot: { grow, basis, align }`, as a `row` and a `column` do.
  - `track: true` (on a `free`, `box`, `row`, `column` or `grid`) makes the container say where the pointer is, for the `follow` and `spotlight` styles of the blocks in it; `track: "page"` does the same for a pointer anywhere on the page. Any other value is refused at `props.track`.
    - **What it writes.** The page then loads the pointer script, `_culm/pointer.js`, which writes on the container `--px` and `--py` (the pointer's place across the box, 0 to 1), `--pdx` and `--pdy` (its offset from the middle, -1 to 1) and `--pin` (1 while the pointer is inside, 0 otherwise). With `true`, the numbers are written while the pointer is inside, and `--pin`, `--pdx` and `--pdy` go back to 0 when it leaves; with `"page"`, they are written wherever the pointer is on the page, clamped to the box. A container starts at rest (`--px` and `--py` 0.5, the others 0), so one inside another does not read the outer one's values.
    - **When nothing is written.** A touch never writes them, nor does a container out of view. Under `prefers-reduced-motion: reduce`, or with scripts off, nothing is written: a `follow` stands still and a `spotlight` stays in the middle.
    - Under `navigation: "swap"`, a page with a tracked container is loaded in full, so a `track` in the header or footer loads every page in full and no page of the site is swapped.
    - A surface runs no page script, so its patch carries no `data-track` and a `follow` there stands still.
  - A `field`'s `input` is `text`, `email`, `password`, `search`, `number`, `date`, `time`, `select`, `checkbox`, `radio`, `switch`, `range` or `tel`. A field takes `hint` and `error`, up to 200 characters each, drawn under the control and read out with it (`aria-describedby`); an `error` also marks the control `aria-invalid`, which the `invalid` style layer follows.
    - `autocomplete` is HTML's own words for what a browser may fill in (`"shipping postal-code"`), on any field but a checkbox, a radio or a switch.
    - A link or a trigger that points at a field lands on its control, the first choice of a radio group.
    - A `select` and a `radio` take `options`, 1 to 50 choices of `{ "value", "label" }` (a value of 1 to 64 letters, digits, spaces, `_`, `-` or `.`, each different; a label of 1 to 80 characters), and no other input takes them; a field that a component use's overrides or a look turn into a `select` or `radio` is checked the same way.
    - A `number` or a `range` takes `min`, `max` and `step` (numbers, `min` not above `max`, `step` above 0; a range with only one bound is checked against the other's default, 0 or 100, so `min: 200` alone is refused); a `date` takes `min` and `max` as `YYYY-MM-DD` (or `"today"`, with `days` and `calendar` for `date` only; `min` not above `max`) and a `step` of a whole number of days, 1 or more; a `time` takes `min` and `max` as 24-hour `HH:MM`, `HH:MM:SS` or `HH:MM:SS.sss` (`00:00` to `23:59:59.999`, `min` not above `max`) and a `step` in seconds above 0 (numbers, fractional allowed; `today`, `days` and `calendar` are refused on `time`); no other input takes a bound.
    - A `select` is a `<select>` whose first choice is blank and holds the `placeholder`, so a required select with nothing chosen blocks the submit. Its box and its arrow are Culm's in every browser, since Safari gives its own menu 23 px whatever the style says; `appearance: "none"` leaves the arrow out.
    - A select option may add `group`, text of 1 to 80 characters: the options of one group are written inside one `<optgroup label="group">` after the blank choice, in the order given, and an option with no group stays outside any group; the options of a group sit together (a group named in two places is refused at `props.options`), and a radio's options take no group (refused at `props.options`).
    - A `checkbox` is `<label><input type="checkbox"> label</label>`, with its box before the words.
    - A `switch` is the same markup with `role="switch"` on the input: a track with a thumb that slides to the far end while it is ticked, and a checkbox to a form, a post, a tool and a screen reader.
    - A `radio` is a `<fieldset>` with a `<legend>` (the label, left out when the field has none; when the field's style draws a border or a `surface`, the legend has `.25em` of room on each side, so the fieldset's top border does not touch its words) and a `<label><input type="radio"> choice</label>` for each option; its radios post under the field's name, and under `r-<key>` (kept as the group name, prefixed so a field key never shadows a form element member) in a live form, where a radio with no `key` keeps a group name of its own.
    - A `date` is `<input type="date">`, and a `time` is `<input type="time">` (native control only, with no date calendar or days script).
    - A `range` is `<label>words<input type="range" min max step value></label>`: the browser's own slider, as wide as its row, tinted by the brand colour (or by `input.color`) through `accent-color`; it takes no `placeholder` (a field with no label names the slider to a screen reader by it), and a tool or a live `send` reads its value as a number, like a number field's: a tool's parameter for a range is a `number` with the slider's bounds and step (0, 100 and 1 where the field sets none), and a visitor's value arrives as `50`, not `"50"` (a static form posts it as a form posts any control).
    - A field named `message` is a `<textarea>` unless its `input` is anything but `text` (a `message` with `input: "password"`, `email`, `search`, `number`, `date` or `time` is that input, and keeps its bounds).
    - A static form posts a field under its `post` name (a lower-case letter then up to 31 letters or digits; not `form` or `website`, nor a member of the form element such as `action`, `submit` or `querySelector`), else as `email`, `message` or `subject` when it is named so, and otherwise as `name`; a field's `key` never changes what it posts.
      - **One name, one field.** A static form refuses a `checkbox`, `radio`, `switch` or field with a `post` name that posts under the same name as another of its fields (two text fields with no `post` name that both post as `name` are still accepted). The fields of a component use count with its form.
      - **Hidden fields.** A `checkbox`, `radio` or `switch` hidden on every layout posts nothing and does not count, while a text field hidden by its style still posts.
      - **A live form** posts under `key`, and reads a checkbox as `true` or `false`, a radio as its chosen value (nothing when none is chosen), and a select as its value.
    - A field takes `disabled` (a switch): the control, or every radio of the group, is written with `disabled`, so it takes no focus, no typing and no click, and a visitor's form leaves it out of what it posts and out of the required check. A live form and a surface submission leave a disabled field out of the request: its key is absent, not empty, and a disabled field is not a tool parameter.
    - A checkbox or a switch takes `checked` (a switch), written as `checked` on the box, so it starts ticked and a form reset returns to it.
    - A radio or a select takes `value`, the starting choice, one of its options' values (refused with the list of the values when it is not one): it is `checked` on that radio, or `selected` on that option of the select, so the blank placeholder is chosen only when `value` is not set.
    - A range takes `value` as a number (not text: `A range field takes value as a number, the position it starts at: write it without quotes, for example 50.`) between its `min` and `max` (0 and 100 when it sets none; `Its value is below its min.` or `Its value is above its max.`), written as the input's `value`.
    - A `text`, `email`, `search`, `number`, `date` and `time` field, a field with no `input` and a `message` field take `value` as text, up to 500 characters, or 5,000 on a `message` drawn as a textarea (an option's own value is 1 to 64): the text the control starts with, written as the input's `value` attribute, or as the content of a `message`'s `<textarea>` (a text that starts with a newline is written with one more, since the parser drops the first).
      - **Numbers, dates and times.** A number given to them is told to write it in quotes. A `number` field's text must be a number (`"3.5"`), a `date` field's a day written `YYYY-MM-DD`, and a `time` field's a 24-hour time written `HH:MM` (optional `:SS` / `.sss`, `00:00` to `23:59`; `24:00` is refused) (`Its value is not a number: ...`, `Its value is not a day: ...`, `Its value is not a time: ...`), since a browser empties a value it cannot read (a number is `-`, digits and one `.`, with an optional exponent: no `+`, no spaces, no hex, no bare `.`). A number, date or time value is not held to the field's `min` and `max`, which only mark it invalid.
      - A form reset returns to it, and a tool or a live `send` reads what the control holds, a `number` or a `range` field's as a number and the others' as text.
    - A `password`, a `checkbox` and a `switch` take no `value` (`A password, a checkbox or a switch field takes no value. Remove value, or for a checkbox or a switch use checked.`); a number given to a radio or a select is told to write it in quotes; any other input refuses `checked`, with the sentence that says which fields take it, and a radio or a select that sets `checked` is told to use `value`.
    - **The `disabled` style layer**, `style.disabled`, is written after `darkFocus` and before the `when` rules, so it wins over `hover`, `dark`, `darkHover` and `darkFocus` while `disabled` is on; a `when` rule, and a `tablet`, `md`, `sm` or `phone` layer that sets the same key, are written after it and win over it.
      - **It takes** paint and `opacity` (the keys of `darkHover`, plus `opacity`); any other key is refused at its own path with `style.disabled.<key> is not allowed: the disabled layer changes paint and opacity only; set <key> in style.base`, and `outline` with the sentence every layer but the focus ones gets.
      - **Where it is written.** A text field and a select write it on the control and on the label (`.cX:where(:disabled)` on the control and `.cX:where(:has(:disabled))` on the label); a native checkbox and radio group write it on their row or group alone (`.cX:where(:has(:disabled))`), since a native tick box takes no paint of the layer, while a drawn checkbox or radio (`appearance: "none"`) and a switch write its paint on the control (`.cX:where(:disabled)`, and on its mark) and its `opacity` on the row.
      - **In the editor.** The editor, which writes `disabled` on every control so that nothing can be typed, writes a `data-off` mark on a control whose field is disabled and selects on that, so the layer is drawn there too.
      - **What it leaves alone.** A disabled layer has no starting look (`opening` restates the base, hover and focus layers only), and the focus-mark rule does not count it as a layer that takes the ring, since a disabled control has no focus. The contrast check leaves out the label of a disabled field, as it leaves out the control (WCAG 1.4.3).
    - A field's `style.<layer>.input` is `{ bg?, color?, border?, radius?, width?, height? }` (colours, a radius of 0 to 999 px, and, on a checkbox, radio, switch or range, a `width` and a `height` of whole px from 4 to 96), written on the control alone while the field's other styles stay as they were; `color` also tints a checkbox or radio. A text field's control has the look's corners (`border-radius:var(--s-radius,6px)`, as the form's submit button).
      - **A text field's** `bg`, `border` and `radius` paint its control, and its `height`, `minHeight`, `maxHeight` and `padding` go there too, whether or not the site sets `centreMaxWidth` (a `height` also writes `min-height:0` on the control, so it wins over the control's own 44 px).
      - **Its other styles** are its label's; its `transition` is written on both (the label's box and the control's paint each change), so a field's fill and border fade, and a `transform`, `opacity` or width transition on the field's own box still runs.
      - **A checkbox's or radio group's** paint (`bg`, `border`, `radius`) paints its row or its `<fieldset>`, and only `input` reaches the tick box, unless the control draws itself (`appearance: "none"`, or a switch), when that paint is the control's own (below).
    - A field's `invalid` layer applies to its label while the control inside is invalid (`:has(:user-invalid,[aria-invalid=true])`).
    - Under `centreMaxWidth`, a field's `bg` with no border of its own resets the control's border to none, unless `input.border` is set.
    - A form that holds a `checkbox`, `radio` or `switch` cannot be offered as a tool (the refusal says a visitor fills it); a `select`'s tool parameter lists its option values as `enum` (an optional select's list starts with `""`, which clears it), and a `number`'s carries `minimum`, `maximum` and, with a `step` and no `min`, `multipleOf`; a `date` is `format: "date"` with its bounds in the description; a `time` is a `string` with `HH:MM` (or `HH:MM:SS`, or `HH:MM:SS.sss`) and its bounds in the description, and its step where that is not the default of 60 seconds from a whole minute.
    - A surface takes every `input` but `password`, and a number field on it with no `step` takes decimals. A patch that sets `value` or `checked` changes a control nobody has changed or whose form was sent since (a control the visitor typed in keeps its text), and a submission sends what the control holds and leaves a disabled one out. The surface's describe text does not teach `value` (it is full): an agent on a surface learns it from the error of a bad one or not at all.
    - A page with none of these controls is written as before.
  - A checkbox, a radio and a switch can draw themselves. `style.base.appearance: "none"` (base layer only; a checkbox or radio, since a switch is always drawn) drops the browser's own box, so the field's `bg`, `border` and its sides, `radius` and `shadow` are written on the control in every layer (a `when` layer too), and its focus ring is drawn on the control itself, the element that has focus; the row keeps the box, type and effect keys (`padding`, `margin`, `color`, `opacity`, `transition` and the rest).
    - `input` takes `width` and `height` on any of the three, drawn or native (whole px, 4 to 96, except a switch's `height`, 8 to 96, since its thumb is the track's height less 4 px; the default is `1.25em` square, and `2em` by `1.15em` for a switch).
    - `mark: { color?, size? }` (a colour, and a size from 4 to 64 px, at least one; every layer takes it, but `darkHover`, `darkFocus` and `disabled` take its colour only) is what the control shows when it is ticked: a check (lucide's `check`, as a mask) for a checkbox, a dot for a radio, the thumb of a switch; the default colour is the page's background for a check and a thumb and the brand colour for a dot, and the default size is `.75em` (a switch's thumb is its track's height less 4 px). A checkbox or radio takes a `mark` only with `appearance: "none"`, and any of the three keys is refused on another input at its own path with `Its <key> applies to a checkbox, radio, switch or range field only: remove it, or set input to one of them.` (`appearance` also takes a select, and `mark` a select with an icon, below, so their sentences name them, and a range, below, is named by all three).
    - A drawn checkbox or radio with no other style has a 1 px edge of ink half-mixed with the page background, so its box shows; ticked, a checkbox fills with the brand colour and its edge turns the brand colour, and a radio's edge turns the brand colour (its dot is the brand colour already).
    - A switch with no style draws a quiet track (the brand colour when ticked) and a thumb.
    - **These ticked looks** are kind rules that the field's own style follows: a `checked` layer's `bg` or `border` replaces them, but a `base` `bg` (or `dark` `bg`) written after them also wins when ticked, so a field that sets a `bg` sets `checked.bg` as well, and uses a scheme token rather than `dark.bg` for a fill that must change when ticked.
      - **The mark.** Where neither `base` nor `checked` sets a `mark.color`, the mark then takes the first of its own colour, `bg`, `brand` and `ink` that has a contrast of 3:1 on that fill (the `checked` one, or the `base` one; in dark the `dark` one), in light and in dark, so a ticked control never looks like an unticked one. A `dark.bg` still replaces `checked.bg` in dark, as `dark` is written after every state layer and that order does not change for one key: only the mark tells there. A `mark.color` in any layer wins over that choice.
      - **Which fills are read.** The fill of a `when` entry (its `decl`, or its `dark`) is read the same way while the entry holds. A fill that a width or a hover layer (also an entry's own `hover` and `darkHover`) or an `atWidth` entry sets is not read, nor is a `gradient` in any layer: give that layer a `mark.color`.
      - A `when` layer that sets `input.height` on a switch moves its thumb with the track, as the `base` layer does.
    - A `transition` on a switch is also the thumb's slide, written only under `prefers-reduced-motion: no-preference`: a visitor who asked for less motion sees the thumb move at once. A `pulse` or any `animate` on a switch acts on its row, so the track, the thumb and the words fade together. Under forced colours the browser's own control is given back.
    - A field also takes `gap` in every input and every width layer: the space between a checkbox's or a switch's box and its words, between a text field's words and its control, and, for a radio group, between its options and between each option's dot and words (an option's own gap follows `base`, `tablet`, `md`, `sm` and `phone`; a `gap` in a state layer, `dark` or a `when` layer reaches the group only); the defaults are unchanged (`.6em` for a row, 6 px between a group's options, and 4 px for a text field).
  - **A field's label can sit beside its control**: `style.base.direction: "row"` (a text, email, password, search, number, date, time, select, message or range field) makes the label a row with its words first and the control after, centred on each other, and the control takes the width the words leave (a range field with its own `input.width` keeps it in the layers that width reaches, set in `base` or in a width layer; one set only in a state layer never reaches the row), so a click on the words focuses the control natively (the label stays the one `<label>` that wraps both).
    - **Stacked again on a phone.** `"column"` is the default, stacked, and a width layer (`tablet`, `md`, `sm`, `phone`) that says `"column"` folds it back, so a row on a wide page can stack on a phone. `gap` is the space between the words and the control, in both.
    - **Refused.** `direction` is refused on a checkbox, radio or switch (`Its direction applies to a field whose label sits above its control (text, number, date, time, message, select or range): remove it, or change the input.`) and in any layer but `base` and the width layers (`Its direction applies on the base layer and the width layers (tablet, md, sm, phone) only: a field changes direction with the width, not with a state.`, a `has` entry that matches is the base layer, so it takes it), since the control's own size is written with it.
    - A surface takes it as a site does.
  - **A `select` can draw its own arrow.** `style.base.appearance: "none"` (base layer only) drops the browser's arrow and its box keeps every other paint key as before.
    - **`props.icon`** is a name from core's icon table (`chevron-down`, for one; a name core lacks, and a `set:name`, are refused at `props.icon` with `Its icon is not an icon core has: use a name from its icon table, for example "chevron-down".`), drawn as a 16 px svg 14 px from the inline end of the control, centred on it, that lets a click through to the select; the select takes `padding-inline-end:calc(.8em + 14px + var(--s-mk,16px))` ahead of the field's own padding, so its text keeps clear.
    - **`icon` needs** `appearance: "none"` (`Its icon would be drawn beside the browser's own arrow: set style.base.appearance to "none", or remove icon.`) and a select (`Only a select field takes icon. Remove icon, or make the input a select.`).
    - **The icon is the `mark` of the select**: `style.<layer>.mark: { color?, size? }` sets its colour (half ink by default) and size (4 to 64 px, default 16; `darkHover`, `darkFocus` and `disabled` take the colour only), in every layer a drawn tick control's mark takes, and a `mark` on a select with no icon is refused (`Its mark is drawn only when the select has an icon: set props.icon, or remove mark.`), as is `style.checked.mark` on any select, which has no checked state (`A select has no checked state, so its icon has no checked look: remove style.checked.mark.`).
    - **In the page.** The select and the icon sit in a `<span>` that places the icon, so a select with an icon is `<label>words<span><select>…</select><svg>…</svg></span></label>`; a select with no icon is as before. The `focus` layer of `mark` follows `:focus-within` and the `invalid` layer `:user-invalid` of the select inside.
  - **A `range` can draw its own track and thumb.**
    - **The track.** `style.base.appearance: "none"` (base layer only) makes the control the track: its `bg`, `border`, `radius`, `shadow` and focus ring paint on the input in every layer (a `when` layer too), and `input.height` is the track's thickness (whole px from 4 to 96; `input.width` its length, where the row's width will not do) while the row keeps the box, type and effect keys.
    - **The thumb.** `mark: { color?, size? }` is the thumb: its fill (a colour) and its width and height (4 to 64 px; `darkHover`, `darkFocus` and `disabled` take the colour only), written once for each vendor's pseudo-element, `::-webkit-slider-thumb` and `::-moz-range-thumb`, as two rules since a browser drops a selector list with a pseudo-element it does not know; every layer of `mark` follows the control's own state (`:hover`, `:focus-visible`, `:disabled`, dark, a `when` layer, the editor's `[data-off]`).
    - **With no other style.** A range with `appearance: "none"` and no other style is a track `.375em` thick (ink at 20 percent over the page background, fully rounded) with a thumb `1em` wide and tall, filled with the page background and ringed 2 px in the brand colour, which `mark.color` fills and `mark.size` resizes; the thumb stays centred on the track, which may be thinner than the thumb.
    - **Refused.** A `mark` on a range without `appearance: "none"` is refused at the mark of each layer (`Its mark is the thumb, drawn only when the control is: set style.base.appearance to "none".`), and `style.checked.mark` on any range, which is never ticked (`A range has no checked state, so its thumb has no checked look: remove style.checked.mark.`).
    - **Limits.** Under forced colours the browser's own track is given back. The part of the track before the thumb cannot be painted by a document: no browser but Firefox (`::-moz-range-progress`) has a pseudo-element for it, so a slider that fills before its thumb is not drawn by this form.
  - **A text control has a text of its own**: `style.<layer>.placeholder` (a colour) paints its `::placeholder`, `style.<layer>.input.size` (8 to 240 px) sizes its text, and `style.<layer>.colorScheme` (`"light"`, `"dark"` or `"normal"`) sets the scheme the browser draws its own parts in.
    - **Which fields take a placeholder colour.** The placeholder colour applies to a text, email, password, search or number field and a `message` (textarea); an empty date or time draws its placeholder in the control's own colour, which `::placeholder` does not reach in Chrome, so a date and a time refuse it too. It is refused at its own path on a date, a time, a select, a checkbox, radio, switch or range (`Its placeholder applies to a text, email, password, search, number or message field only: remove it, or set input to one of them.`).
    - **It is written** on the control's `::placeholder` as a class of its own, one rule at `opacity:1` (so Firefox draws the colour at full strength) and the colour in every layer the field takes, the dark scheme, a state (`hover`, `focus`, `disabled`, `darkHover`, `darkFocus`, written on the control as the others are), a `when` layer and an `atWidth` entry; a field that sets none draws its placeholder in its own text colour at 70%.
    - **`input.size`** is the control's own font size and goes on the control, where a node's `size` goes on the label: `input.weight` is the weight of what a person types and `input.width` the control's width (up to 640 px; 96 for a checkbox, radio or switch). A control is `font-size: max(16px, 1em)` as before until a layer sets `input.size`, after which each layer writes `--s-fs: <n>px` and the control reads it, `font-size: var(--s-fs, max(16px, 1em))`, so shadcn's `text-base md:text-sm` is `input: { size: 14 }` in `base` and `input: { size: 16 }` in `md`.
      - **On a phone.** The 16 px floor, which keeps iOS from zooming the page when a control takes focus, stays on a phone only: the `phone` block writes `font-size: max(16px, var(--s-fs, 1em))` whatever size a layer set, so a control sized 14 px is 14 px on a desktop and 16 px at 600 px and under.
      - **Refused.** `input.size` is refused at its own path on a checkbox, radio, switch or range, which are sized in em (`Its input.size applies to a text, email, password, search, number, date, time, message or select field only: remove it, or set input to one of them.`).
    - `colorScheme` on a field is written on the control, never the label (every input, drawn or not), and on a `button` on the button itself, so a link's focus ring and a date picker or a number's spin buttons stay light in a dark page (`color-scheme: light`); `normal` is the browser's default, which is light unless the page has a `color-scheme` meta, so leave `colorScheme` unset to follow the page.
    - The dark layers of a state (`darkHover`, `darkFocus`) and `disabled` take the placeholder colour, which is paint, and refuse the scheme and the size at their own path. A surface takes all three as a site does.
  - **A textarea's box is its own**: `props.rows` (1 to 20, default 3) is the number of lines a `message` field (no `input` but text) shows, and any other field refuses it at `props.rows` (`Only a message field drawn as a textarea takes rows. Remove rows, or make the field a message with no input but text.`).
    - **Growing with its words.** `style.<layer>.fieldSizing: "content"` is written as `field-sizing:content` on the control of a text, email, password, search, number, date, time, message or select field, so a textarea grows with its words and shrinks back, bounded by a field's `minHeight` and `maxHeight` (the control's) (a checkbox, radio, switch or range refuses it: `Its fieldSizing applies to a text, email, password, search, number, date, time, message or select field only: remove it, or set input to one of them.`).
    - **The corner grip.** `style.<layer>.resize` is `"none"` or `"vertical"`, written as `resize` on a `message` field's control, which hides the browser's corner grip or lets it drag the height only (`Its resize applies to a message field drawn as a textarea only: remove it, or make the field a message with no input but text.` on any other field).
    - **Where the two go.** `fieldSizing` and `resize` go in every layer a field takes, a `when` layer and an `atWidth` entry, on the control and never the label; `darkHover`, `darkFocus` and `disabled` refuse them. A document that uses none of them compiles byte for byte as before.
  - A `list` may take `chunk`, a whole number from 1 to 50: how many rows `more` shows at a time, or `turn` shows from one place. With `showFirst: true` as well, only the first `chunk` rows are drawn (`hidden` and `display:none` on the rest; the editing canvas, which runs no script, draws every row), so with scripts off it is an ordinary list of those rows, and the list is a polite live region.
    - **The words of a button that works.** A `button` may take `done` and `busy`, each 1 to 60 characters: the words it shows for two seconds after `copy` succeeds or once `more` has shown every row, and while `more` works. Its label is then written in a `span` with `data-s-label`, so an icon or a shape stays.
    - **Tags.** A `box`, `row`, `column`, `grid` or `button` may take `tag`, up to 200 characters, or bind it with `bind.tag` to a field (a text or a list of words). It is written as `data-s-tag`: the words lower-cased, anything other than letters, digits and dashes dropped, at most 12.
    - **Where they are listed.** These settings are left out of the one-line kind listings, like `track`, and shown in the kind's own settings. A surface writes none of them.
    - **Names a state may not have.** They are written as `data-s-tag`, `data-s-chunk`, `data-s-done` and `data-s-busy` (and `done` or `busy` also `data-s-label`), so the setting is refused, at its own path, on a node that holds a state of that name or sits under one that does (`label` counts for `done` and `busy`); rename the state. A state of such a name is also refused, at `state`, on a node below one that sets the matching setting. A state with one of these names is fine where no such setting is used.
  - A `text`, a `row`, `column`, `box` or `grid` and a `button` take `disabled` too (a switch), with the same `disabled` style layer: the same keys, the same place in the write order, in light and in dark. A loop goes on: an `animate` on a disabled text, block or button still plays, so a shimmer there still says that something is loading; leave it out.
    - **The pointer.** A disabled button, field, text or block does not answer the pointer: its `hover`, `pressed` and `darkHover` looks are not drawn (on a page that holds one, those rules of its kind end in `:not(:disabled)`, `:not(:has(:disabled))` or `:not([data-off])`), a `unitHover` lifts no letter, and the hand is gone (`cursor: "pointer"` is not written on it and a button shows the plain arrow; any other `cursor` you set stays, for example `not-allowed`).
    - **A tip and the keyboard.** A `tip` still shows under the pointer, so it can say why the thing is off; a disabled button takes no focus, so a keyboard never opens it: say it in words too where it matters.
    - **By kind.** What else it does depends on the kind.
    - **A button** is written with the browser's own `disabled`: no click, Enter, command, toggle or submit, no tab stop, and the arrow keys (of `keys` and of a tab list) pass it. Its layer is `.cX:where(:disabled)`.
      - **Motion.** Its triggers other than a click are not written, nor is a `hover` or `press` motion of it (an entrance, scroll or state motion still plays). A button that a `when` entry or its row disables is off only while that holds: its motion is written, and plays only while the button is on.
      - **In a form.** While the submit button that comes first in a form is disabled, Enter in a field sends nothing, as in any HTML form.
      - **As a tool.** A tool is refused on a disabled button, on a live node whose only loading button is disabled, and on a form (or a live node a form's submit loads) whose submit buttons are all disabled, since the tool would send what no visitor can; a form with no submit button, or with one enabled, keeps its tool.
    - **A block** (row, column, box, grid) is marked and nothing more: `data-off`, and `role="group"` with `aria-disabled="true"`, so a screen reader hears a disabled group.
      - **What it holds.** The mark switches off nothing inside it, so a disabled block that holds something a visitor can still operate (a field, a button, a link, a linked block, a details, a menu, an embed, an island, a video with controls, a block with a `press` or `hover` motion or a `hover` trigger), at any depth, is refused at `props.disabled` with a sentence that names it: set `disabled` on each field and button as well. A block around a set of tabs with one selected on load cannot be disabled, as that tab cannot: leave the selected tab enabled, or draw the set without tabs.
      - **Its role.** A block that has a role or a tag of its own keeps it: a tab list gets `aria-disabled` beside its role, while a list item, a `nav`, a `section`, an `article`, an `aside`, a tab panel or a dialog gets `data-off` alone, since ARIA does not allow `aria-disabled` on those.
    - **A text** gets `data-off` alone, because ARIA does not allow `aria-disabled` on plain text: it looks disabled, and a screen reader reads it as any text. Say it in words where it matters. The layer of a text and of a block is `.cX:where([data-off])`. A `hover` or `press` motion and a `hover` trigger of either are not written while it is disabled.
    - **A link cannot be disabled**, so a button, a text or a block that is or holds its own link is refused at `props.disabled`: `Its disabled cannot hold on a link, which has no disabled state: remove the link, or remove disabled.` A tab takes `disabled`, but not the one selected when the page loads: `It is the tab selected when the page loads, and a disabled tab would leave its panel open with no way back to it: start the state on another tab, or remove disabled.` The only close button of a dialog with `closedBy: "none"`, or of a bar that is `open` on load, cannot be disabled (refused at `props.closedBy` and `props.open`).
    - These are judged on the composed tree, so an override or a variant that brings the prop, a link or a control is refused at the use. The contrast check leaves out a disabled button, a disabled text, and a disabled block with everything in it. It reads letters that are a gradient (`textFill`) by the lowest contrast anywhere between its two ends: where the colour behind lies between them in lightness, some letter can have that very colour, and the ratio is 1. It judges the whole gradient, so a short word in a wide block can be judged by a colour drawn where it has no letters: size the block to its words (`width: "fit"`). A surface takes `disabled` on all of them as a site does ([app/surfaces.md](app/surfaces.md)).
  - `props.closedBy`: `any`, `closerequest` or `none`, on a `free`, `box`, `row` or `column` that is a dialog (`props.layer: "dialog"`), written as the `closedby` attribute of the `<dialog>`; with no prop nothing is written (the browser's default for a modal dialog: Escape closes it). `any` also closes it on a click outside, `closerequest` is Escape only, and `none` removes Escape. On a block that is no dialog it is refused at `props.closedBy` (`Its closedBy says how a visitor closes a dialog, so it applies to a dialog layer only: remove it, or make the block a dialog.`).
    - A dialog a keyboard visitor cannot leave is a trap, so on a site `none` is refused at `props.closedBy` unless the dialog holds a button that closes it and is never hidden or disabled, a `button` with `command: "close"` and `opens` the dialog and no `link` and no `type: "submit"` (a close button that also follows a link closes only while a script runs, and one that also submits only while its form is valid, so neither is a sure way out), or a click trigger `{ close: <dialog id> }` (a close button outside a modal does not count: the page behind it is inert; one that a `when` disables only while the form is `sending` counts, since it comes back): `A dialog with closedBy none cannot be closed by a visitor, since Escape does nothing: give the dialog a button that closes it and is never hidden or disabled (a button whose command is close, pointing at the dialog), or use closerequest.`
      - **Never hidden** means that neither the button nor any block between it and the dialog has a `hide` entry on a layout, sets `hidden: true` in any layer of its style (base, a width layer, a state layer, `dark`) or in a `when`, `atWidth` or `has` entry, has a `showIf` or `showIfAny` (with the field empty it is not drawn), sits in a row of a `repeat` or a live list (with no rows there is no button), or is itself a layer (a nested dialog or popover); any one of these disqualifies it, with no cascade arithmetic, and a button inside a `details` counts, since a keyboard visitor can open it; a block a state shows does not (a tab panel is hidden in base and shown by a `when`, so a close button inside one is refused).
      - **Never disabled** means no `disabled`, no `bind` of it, no `when` entry that sets it, and no click that sends a field of the row (`to: { from: "item" }`), which switches the button off for a row without one.
      - The rule does not read opacity 0, a zero size or a button covered by another block.
      - **Components and surfaces.** It judges the composed tree, so a close button an instance brings counts, and it is a site's rule (a surface has no dialogs).
    - It is an attribute only: no script is added, and a browser that does not know it keeps Escape as the only way to close (MDN lists the attribute as newly available across browsers since December 2026). The editor draws a layer in place as a `div` and writes none.
- `style`: layers for base, tablet, md, sm, phone, dark mode, interaction states (hover, pressed, focus and others), the hover and focus states in dark mode, a container's focus-within state, and declared states
- `children`
- optional `state` and `on`: declared states and the triggers that change them
  - A form with a wrong answer in a part that does not show (a step, a tab, a toggled block, a popover, a dialog, a details) opens every part around it and puts the focus in the field. For a state, some control on the page has to give it the value that shows the part. A click with `set` or `step` on a button (with no link) inside a form takes `valid: true`, which moves the state only when every field that shows is right. `validate: "server"` on a form turns the browser's checks off (`novalidate`), for a page that comes back saying what is wrong; `alert: true` on the row, column, box or grid that says it makes it an alert that takes the focus when the page opens. A group of checkboxes is a column with `labelledBy`, the id of the text that names it.
  - A `submit` trigger stops the form's own submit, so the page stays put, with one exception: on a form with an address (a static form whose host gives `links.form`), a `set`, `toggle` or `step` that finds its holder lets the submit go on: the form posts its fields and the visitor leaves the page. A `goTo`, `scrollTo`, `play` or `pause` on submit, a `set`, `toggle` or `step` that finds no holder, and a live or surface form, which has no address, still stop it.
  - The list tools are more trigger actions. A page that uses one loads one file, by hash: `_culm/page.js` for `copy`, `progress` and `scheme`, `_culm/list-tools.js` for `filter`, `more` and `turn`, `_culm/tools.js` for some of both. A page with none has the same HTML, CSS and policy as before. Each takes one event: `progress` the `scroll` event, which nothing else takes, and the rest `click`, so only a button; a `filter` also takes the `change` of a field. The action is refused at `on.<i>.do` when it names a node that is not there or a list it cannot use, or has a field it does not take; the wrong event is refused at `on.<i>`.
    - `{ copy: "<node id>" | "address" }` puts the node's words (its line breaks kept, also when it is hidden) or the page's own address on the clipboard, then shows the button's `done` words for two seconds. The button is a polite live region. With no clipboard, or one that refuses, the button stays as it was and shows nothing.
    - `{ progress: "<node id>" | "page" }`, on `scroll`, sets this node's width to how far the reader is through that node, or through the page's `main`, from 0% to 100%.
    - `{ filter: "<list id>" }` shows only the rows of a repeating `list` or `grid` whose `tag` words include this button's `tag`; a button with no `tag` shows every row.
      - **The address** keeps `#tag=<word>`, so a filtered view can be shared, and a page opened on it starts filtered, and a change of the address to `#tag=<word>` (or to none) follows it on the lists that have a button with that tag; an address that points at a place on the page changes nothing.
      - **The chosen button** is `aria-pressed="true"` and the others `"false"`; the page is written that way, with the button that has no `tag` pressed, so a page opened on `#tag=<word>` is the one that changes. The `current` layer of a button that says `aria-pressed` shows while it is pressed, as well as for `aria-current="page"`; a tab's shows while its panel is open (`aria-selected`), and every other `current` layer is unchanged.
      - **With `more` and `turn`.** The three list actions share one state per list: a new filter starts again at the first chunk, and `more` and `turn` work on the rows the filter keeps. Rows are the list's direct items. On a list that is a horizontal strip, a filter also puts the strip back at its start edge (`scrollLeft` 0, the start edge left to right and right to left).
    - `{ more: "<list id>" }`, on a repeating `list`, `table` or `grid` with `chunk`, shows the list's first `chunk` rows and then the next `chunk` on each click. With `busy` words, the button says them for 400 ms first (not under `prefers-reduced-motion: reduce`). The first new row, as it shows on the page, takes focus. A `turn` on the same list while the busy words show leaves them. With a filter, the chunks count the rows it keeps. Once every row shows, the button says its `done` words and is `aria-disabled`. While it works, a ring turns before its `busy` words (it holds still under `prefers-reduced-motion: reduce`); a `turn` button at the end of its list is dimmed, and a `more` button at its end shows its `done` words at full strength. A page with a list action carries 463 B of CSS for these cues.
    - `{ turn: "<list id>", by: 1 | -1 }` moves a repeating `list` or `grid`, or a `table` with `chunk`, one row. With `chunk` it shows that many rows from one place and moves the place along the rows the filter keeps, wrapping round at either end; a window that wraps keeps its rows in order on the page. Without `chunk` it scrolls the list by the width of its first row that shows plus the list's `column-gap`, and the button at an end of the strip is `aria-disabled` (also after a filter changes what shows). With `chunk`, a `turn` while no row matches the filter moves nothing.
    - `{ scheme: "light" | "dark" | "auto" | "toggle" }` makes the site light, dark or automatic (the visitor's own setting), or flips it from what shows now.
      - **A button** naming `light`, `dark` or `auto` is `aria-pressed="true"` when it is the chosen one and `"false"` otherwise; a `toggle` button has no `aria-pressed`.
      - **What it changes.** It replaces the `s-scheme-<which>` class of `.s-site`, which the look's dark colours already follow, and sets `color-scheme` on the root (`light dark` for automatic). Without a button, a page whose scheme is dark (fixed, or automatic on a system set to dark) declares `color-scheme: dark` in its CSS, so its form controls and scroll areas are dark too.
      - **The choice is kept** in `localStorage` under `culm-scheme` and applied again before a page that has a scheme button paints: a small inline script (276 bytes, counted in the page's `tools` script bytes and listed as `scheme` in the manifest's `scripts`, its hash in the page's policy) follows the site and applies a stored `light`, `dark` or `auto`; any other stored value, or storage that is blocked, leaves the scheme the page was written with.
      - **A page with no scheme button** has no such script and does not apply it, so put the buttons in the header to keep the choice on every page.
      - **Pages that change in place.** On a site with `navigation: "swap"` a page with these actions still changes in place, as long as its scripts fit `appScripts` together with `nav.js`; else it loads in full.
    - Buttons side by side that `set` one state, one to each of its values (the value it starts on may have none, and a disabled button may stand for one), are the choices of that state: each says whether it is the chosen one (`aria-pressed`), and its `current` layer shows while it is. A lone button, the steps of a wizard, buttons that the state itself hides, and buttons that each open a panel when none is open at first say nothing; give one `pressed` where it is true of it.
    - A list action names a list, a table or a grid that repeats its rows (`repeat`), not a static or a live one, whose rows arrive after the script has run. A `filter` with a `field` or on a form field, and `sort`, compare the data of the rows with one more file, `_culm/rows.js` ([lists.md](lists.md#filter-by-a-field)).
      - **Refused.** For the same reason no list action may sit in a live list's row. A button that holds a state named `done` (`copy`, `more`), `busy` (`more`) or `tag` (`filter`) is refused, because the action reads that attribute; so is a state named `tag` on a filtered list's row (or on the top part of a component a row uses), or `chunk` on a turned list with no `chunk` setting; and a filter button's `tag` is one word.
      - **Pages that change in place.** Under `navigation: "swap"`, a page with a list tool changes in place, and the file is added when the page before did not load it ([live-data.md](app/live-data.md#changing-pages-in-place)).
      - A surface runs no page script, so it refuses these actions (`surface.trigger`).
      - The old `outline` action and the `load` event are not carried.
- optional `motion`, one or a list of 1 to 4 that each run by their own trigger: a trigger and either checked steps or a registered effect (including Stage 4 GPU/WASM effects such as `contours`, `ripple_field`, which is flat after about 3 seconds, or custom shaders when `gpu` is enabled). An entrance can run once on entering view; a scroll track can seek in either direction. [The grammar, with examples](motion.md) · [GPU exit summary](gpu/exit.md)
  - On a right-to-left page `xPx` and `xPercent` are turned around, and `clipLeft` and `clipRight` change places, all steps together; `physical: true` keeps them as written. If a step moves a block sideways that an `inset` left or right holds, the whole motion stays as written.
  - `repeat: "loop"` runs the steps again from the start each time the last one ends. Only a `load` or `enter-view` trigger takes it; any other trigger, or another value, is refused at `motion.repeat`. A loop always runs on the timeline host, even when its steps alone would be CSS, and it pauses while the node is out of view or the tab is hidden, also after the page has restarted it (a reduced-motion change, for one). Under `prefers-reduced-motion: reduce`, or with scripts off, it holds still in its unanimated state.
  - `startPercent` and `endPercent`, numbers from 0 to 100, say where a `scroll` motion without `pinPx` runs. They count the block's way through the window: 0 (the start, when it is left out) is the block's top edge at the bottom of the window, 50 is the middle of the block in the middle of the window, and 100 (the end, when it is left out) is its bottom edge at the top of the window. Before the start the motion holds its first frame, after the end its last: `{ "trigger": "scroll", "startPercent": 15, "endPercent": 50, "steps": [...] }` finishes a reveal by the middle of the window. The start must be below the end. With `pinPx` or another trigger they are refused at `motion.startPercent` or `motion.endPercent`.
  - The steps of a motion run one after another. `with: "previous"` on a step starts it together with the step before it, and its `delayMs` then counts from that step's start, so steps can overlap: `[{ "target": { "id": "row" }, ... }, { "target": { "id": "caption" }, "with": "previous", "delayMs": 200, ... }]`. The next step without `with` waits until all of them have ended. The first step cannot have it, and steps that run together may not animate the same property of the same target (`xPx` and `xPercent` are one property, and so are `yPx` and `yPercent`, the three scales, and the four clips); both are refused at `motion.steps.<i>.with`. A motion with such a step runs on the timeline host.
  - A text whose motion targets `lines`, `words` or `letters` is split into spans that stand where the text stood, kerning included: after the split, the host measures each unit and nudges it by the width the split took away (a unit's `margin-inline-start`, on its clip box when `mask: true`), up to three times, until every unit is within 1 px of its place. In Safari a letter of a line that mixes directions in a right-to-left block may stand up to 2 px from its place.
    - **Refused.** A split is refused for math, SVG, a decorated run other than a plain solid underline, Arabic or Mongolian letters, more than 2,000 elements, a split of Latin text inside a `dir="rtl"` block, or a unit that would change line. A text whose split is refused plays no motion and stays static, as in 0.0.1-beta.3; its element then has the attribute `data-cm-refused`, and `culm check` reports it (`motion-refused`) at the widths it measures; nothing that needs the split (`unitHover`) lifts then, though a `unitHover` colour still applies to the whole text on hover.
    - **What a mask cuts.** With `mask: true`, a box around each unit cuts off what is outside it while the units wait and move, on tight lines also the foot of a p or g. The boxes stop cutting when the last step of the motion ends, if the text ends in its own place (no `xPx`, `xPercent`, `yPx`, `yPercent` or `rotateDeg` left, and a scale of 1). A text that ends elsewhere stays cut until a later step without a mask starts, if there is one. Each box is 0.2 em wider at its end than its letters, so tight letters are not cut on the way, except where a step moves the text sideways; a slanted letter can still lose a little until the end. This room moves nothing, but in a block that scrolls and has less padding than 0.2 em of the text, a text at its edge lets it scroll sideways by the rest.
    - **Punctuation at the end of a line.** A words or letters split may be refused when a punctuation mark after a word would end a line; it depends on the width. A text with `balance` keeps the lines it was measured with, and is measured again when its width changes. In WebKit (Safari) some balanced headings with words of two sizes stay still: 6 of the 54 measured, all with 24 px words in a 48 px heading.
    - **Lines that overlap.** With a `lineHeight` of about 1 or less (1.1 in some fonts) the boxes of two lines overlap, and `lines` moves them together as one. Give the text a `lineHeight` of 1.2, or use `words`.
  - A frame may hold `blur`, from 0 to 100 px, animated as `filter: blur()`. The filter stays on the target after the motion ends, so a blur cannot be combined with a filter of the target's own: a step with `blur` is refused at `motion.steps.<i>.from.blur` when its target has a `filter` style on any layer, a `flip` with a blur, or is a shape with a shadow, blur or grain. Split units (`lines`, `words`, `letters`) are spans of their own and are not checked, and neither is a `path` target (it blurs the path, not the shape). A use of a component is judged as it is composed: the filter of the component's root, with the use's overrides merged into it, counts. A blur with opacity alone does not make an inline target an inline block.
  - A text whose motion splits it into `letters` or `words` may take the style `unitHover: { yPx, color? }` on its base layer. `yPx` runs from -40 to 40 (up is negative); `color` is any colour a style takes. Each split unit (each letter, or each word when the text is not split into letters) is lifted by `yPx` and takes `color` while the pointer is over it.
    - **When it plays.** It is CSS only, applies only on devices that hover, and eases over 0.2 s unless the visitor asks for less motion. The text keeps its entrance motion. The units exist only once the timeline host has split the text, so with scripts off, under reduced motion, before an `enter-view` entrance has started, or when the split is refused (see the split text bullet above), nothing lifts; the text as a whole takes `color` while the pointer is over it.
    - With `mask: true`, the lift is cut off for as long as the mask cuts (see What a mask cuts above).
    - **Refused.** Without such a split the style is refused at `style.base.unitHover`; another layer is refused as base-only.
    - The rule uses `:has()`.
- optional `repeat`, `bind`, `showIf`: data binding and conditional display
- optional `tool` and `acts`: a declared tool, or the acts an in-page island offers ([app/actions.md](app/actions.md)). They are written to a built page only when tools are on and a listed plug-in supplies a tool script
- optional `slot` and `placement`: how it sits in its parent

## Style layers and values

What a node's `style` may hold, beside plain values:

- **`tablet`, `md`, `sm` and `phone` apply at their width and BELOW, the reverse of Tailwind's `md:` and `sm:`.** `md` is `max-width: 767px` and `sm` is `max-width: 639px`, where Tailwind's `md:` holds from 768 px up and `sm:` from 640 px up (`tablet` holds to 1,024 px and `phone` to 600 px). The base layer is the wide screen. So Tailwind's `flex-col md:flex-row` is `base: { direction: "row" }` with `md: { direction: "column" }`: put the prefixed value in `base` and the plain one in the layer.
- `pulse: { kind, ms }`, on a container only (`free`, `box`, `row`, `column`, `grid`), loops forever every `ms`, a whole number from 600 to 4000.
  - **`ping`** is a halo: a shadow in the block's text colour (`currentColor` at 55%) that grows from 0 to 10 px and fades out, eased `cubic-bezier(0,0,.2,1)`.
  - **`beat`** is a swell: the block scales from 1 to 1.2 and fades to 0.65 opacity at the middle of the cycle and back, eased `ease-in-out`.
  - **What it reaches.** It takes no colour of its own. The pulse does not pass to the blocks inside: a block that pulses only on another layer (`hover`, `phone`) does not play the pulse of a block around it while its own layer is off. It is CSS only. It holds still under `prefers-reduced-motion: reduce`, in the editor and under `culm check`.
  - **Beside other animations.** It sets the block's `animation`, and plays beside the block's `appearAfter` and its CSS motion; a property both animate is theirs, so a `beat` beside a fade-in still swells but does not fade, and beside an entrance that scales it does not swell either. A pulse on a layer other than `base` sets `animation` to `none` while that layer is off, which stops an `appearAfter` or CSS motion of the block's own. While it runs, a `ping` replaces the block's own `shadow`, and a `beat` its `scale` and `opacity`.
  - **Refused.** Another kind, an `ms` out of range or any other field is refused, as is a pulse on any other kind. It is not `animate: "pulse"` (below), which dips any block's opacity; the two cannot share a block.
- `follow: { x?, y?, rotate?, scale?, lag? }`, on a block inside a container with `track` (not on that container itself, which is refused), moves it with the pointer. As the pointer goes from the middle of the nearest tracked container to its edge, the block moves by up to `x` and `y` px (each -200 to 200) and turns by up to `rotate` degrees (-180 to 180); while the pointer is inside, it grows by `scale` (-0.9 to 2).
  - **It is written** as the individual `translate` (`calc(var(--pdx,0)*<x>px) calc(var(--pdy,0)*<y>px)`), `rotate` (`calc(var(--pdx,0)*<rotate>deg)`) and `scale` (`calc(1 + var(--pin,0)*<scale>)`) properties, only those it moves, so they join the block's own `transform`.
  - **Trailing behind.** `lag` (0 to 1) adds `transition-property: <the properties it moves>; transition-duration: <lag × 700>ms; transition-timing-function: ease-out; transition-delay: 0ms`, so the block trails the pointer, and the lag stops under reduced motion (the page's reduced-motion rule turns every transition off); a `transition` style on the same layer is written after it and wins.
  - **Refused.** At least one of `x`, `y`, `rotate` and `scale` must be other than 0. A follow with no tracked container around it in the same tree is refused at `style.<layer>.follow`, as is a value out of range or another field.
  - In a component it is not checked, and without a tracked container around the use it stands still.
  - **Beside a motion or a pulse.** A motion step that animates a translate, rotate or scale its target's follow sets is refused at `motion.steps.<i>`, because a motion keeps its last frame after it ends; a follow with `scale` on a block with a `beat` pulse is refused, because the pulse animates the same scale.
- `userSelect: "none"`, on every kind, keeps a drag or a double click from selecting the block's words, as in a menu. `pointerEvents: "none"` lets a click or a tap through to what lies behind the block, as for an icon over a field. Both hold for the blocks inside. In a later layer of the same block `"auto"` takes either back; on a block inside, write `userSelect: "text"` or `pointerEvents: "auto"`. `pointerEvents` stops the pointer alone: the keyboard still reaches a link or a control, so switch one off with `props.disabled` instead. The editor leaves `pointerEvents` out, so a click still picks the block.
- `spotlight: { size, color, strength }`, on a container, draws a soft glow centred on the pointer, read from `--px` and `--py` of the nearest tracked container, itself included. Without one, or before the pointer comes, it sits in the middle.
- `transition: { what, ms, ease, delay?, opening? }` changes `what` (`colour`, `paint`, which is the colours and the shadow, `transform`, `opacity`, `size` or `all`) over `ms` (0 to 2000), with `ease` (`smooth`, `out`, `in-out`, `spring`, `linear`, `sine`, the `cubic-bezier(0.4,0,0.6,1)` that the `animate` pulse uses, or `ease`, the CSS keyword's `cubic-bezier(0.25,0.1,0.25,1)`) after `delay` (0 to 2000).
  - **Opening.** A block that goes from `display:none` to shown plays no transition, because a browser starts one only on an element it has drawn; `opening: true` (base layer only) makes it play on the way in and on the way out. It is allowed on a block with `props.layer` (a dialog or a popover), on a `details`, and on a block with a `style.when` layer that sets `hidden`; on another block, or in any layer but base, or with a value other than `true`, it is refused at `style.base.transition` (or at the layer's own `transition`).
  - **The open look must change something.** The closed look is the base layer; the open look is the `open` layer, or the `when` layer that sets `hidden: false`. On a layer or a state-shown block it is refused at `style.base.transition` when the open look changes no value the base layer sets (`Its transition opening has nothing to play: the open look changes no value the base layer sets. Give base the closed value of what the open look changes, or remove opening.`): give base the closed value of everything that should fade, and let `what` cover what the open look changes, which is not checked. A `details` is exempt, as its content always slides.
  - **Shown in base, hidden by a state.** A block that the base layer shows and a state hides is refused at `style.base.transition` too (`Its transition opening plays on a block that the base layer hides and a state shows; this block is shown in base and a state hides it. Hide it in base and show it with the state, which can start on, or remove opening.`): hide it in base, show it with the state, and give the state the value `initial: "on"` to have it shown from the start.
  - **What the check reads.** Validation and the compiler ask one function (`openingPlan`), and ask it of the style the compiler applies: on an instance of a component that is the part after the master, the look the instance selects, `set` and its overrides, so a refusal that comes from a look or an override is reported at the instance that uses it (`parts.<partId>.style.base.transition`), and a component nothing uses is not judged.
  - **Fields.** A field is judged on the keys of its label and the size keys of its control, so a field whose open look changes only paint (a fill, a border, a shadow) has nothing to play, while `padding`, `height`, `minHeight` and `maxHeight` start on the control (its own `@starting-style` rule, with or without `centreMaxWidth`); a native checkbox or radio is the exception, as its wrapper takes every key (but `input`, `outline`, `appearance` and `mark`), and a drawn one and a switch the same without the paint keys, which are the control's. A key whose base value writes no CSS (a flag set to `false` that has no off value) is not a value to start from either.
  - **A layer with a transition of its own.** Every layer that writes a `transition-property` of its own, a `transition` or a `follow` with a `lag`, lists the held names; a layer that sets only a `follow` with a `lag` keeps `display` for the lag's time and nothing fades under it, so a fade there needs that layer's own `transition`.
  - **In the editor.** Only on a live page: the editor draws a layer with `opening` at its open look (`open` on its in-place element) and writes no rule that plays.
  - **A layer** (a dialog or a popover) fades in and out: `@starting-style` restates, on the open layer's selector, the base values of the keys the open layer sets (a key the open layer sets and the base does not has no value to start from and shows at once, `hidden`, `z` and `transition` are never restated).
    - **In dark.** Where the `dark` layer sets a restated key the starting rule is written again with that value and the scheme test on the block's own selector (`.c1:where(.s-site.s-scheme-dark *)`, and the same under `prefers-color-scheme: dark` with `.s-scheme-auto`), so a dark page does not start from the light one, whether the block is shown by a layer, a state held in the page, a site value or a header-root state on the `.s-site` wrapper.
    - **While it closes.** `@supports (overlay:auto)` adds `display` and `overlay` to the transition with `transition-behavior:allow-discrete`, so the layer stays drawn, in the top layer, while it closes. Where the browser has no `overlay` (Safari, Firefox) the layer fades in and closes at once: kept drawn there, a closing layer is out of the top layer, so a parent with a transform moves it, and a closed one would load its pictures with the page.
    - A dialog's `::backdrop` fades with it: see the `backdrop` decl below.
    - **A zoomed layer.** A `scale` or any other transform on a layer makes the layer the containing block of its `position: fixed` children, and the open layer still writes `transform:scale(1)`, so a full-screen overlay node inside a zoomed layer is moved and clipped to the layer's box for good: fade a layer that holds a fixed overlay, and zoom only a layer that is the panel itself (with `backdrop` the panel needs no overlay node of its own).
    - **A width layer** that sets one part of a transform (`phone: { move }`) keeps the part `open` sets (`scale: 1`): the open look is written again in that layer's block. A part both set is the width layer's, as the write order says, and a transform of a `when` layer is still replaced whole by a width layer's, so restate it there.
  - **A block a `when` layer shows and hides** keeps its `display` in the transition (`transition-behavior:allow-discrete`, no `@supports`), and each `when` layer that sets `hidden: false` gets a `@starting-style` rule under its own selector, restating the base values of its other keys.
    - **A layer with a transition of its own.** A layer that sets its own `transition` (`hover`, `open`, `dark`, `tablet`, `md`, `sm`, `phone` or a `when` layer) keeps its own `what`, `ms`, `ease` and `delay`, and lists `display` (and, on a layer, `overlay`) itself, so the block still fades out at that width or in that state.
    - **On load and after a swap.** A block whose state starts `on` fades in when the page loads, and so does every such block each time a page swaps in (`navigation: 'swap'` replaces the whole `.s-site`, a kept island's fallback included): a new element starts from its starting rule.
    - **In a live list.** For the same reason a block a state shows is refused inside a live list's row (`Its transition opening would play again each time the list reloads, because a live list draws its rows anew: remove opening, or move the block out of the list.`, at `style.base.transition`, or at `variants.<n>.patch.<part>.style.base.transition` when a look does it to a row of its own component), since each load draws the rows again from the template; a `details` in a row is not refused, as an open one does not slide when it is drawn, and a static list is not either.
  - **A `details`** slides its content's height from 0 to its natural height and back, in the transition's `ms`, `ease` and `delay` (its own box still changes over `what`), through `::details-content` and `interpolate-size: allow-keywords`; `content-visibility` has the same delay, so the content stays drawn until the height reaches 0.
    - **The content is clipped** only while it is closed or sliding: an open details at rest has `overflow: visible`, so a focus ring, a shadow or a tooltip at its edge is not cut (`overflow` turns visible when the slide ends and `clip` at once on closing), and `display: flow-root` keeps a floated child inside it.
    - **Folding and reduced motion.** It is written before the `foldOn` rules, so a fold still wins, and inside `@media (prefers-reduced-motion:no-preference)` and `@supports selector(::details-content) and (interpolate-size:allow-keywords)`, so a browser that cannot slide this way gets the next rule or the details it had.
    - **Safari and Firefox.** Where the browser has `::details-content` and not `interpolate-size` (Safari, Firefox), the same slide runs on a grid row that goes from `0fr` to `1fr`, around the one `div` a details with `opening` writes after its summary on a live page (so what it holds is a grandchild of the `details`, in every browser). There the browser's own rule still hides a closed details, so find-in-page opens it, and nothing in it takes focus.
    - With `foldOn: "phone"` that rule is written below the tablet width only, and with `foldOn: "never"` not at all.
    - In those browsers, a details closes at once while a layer that sets its own `transition` is on (`hover` with the pointer on it). Reduced motion stops every other opening at once (the page's `transition:none` rule), and nothing that is open is hidden by it.
  - A field takes the opening rules on its label, the element `hidden` hides; its control keeps the transition it had. A `table-row` takes no `hidden`, so it never meets `opening`. A document with no `opening` compiles as before. It is CSS only, so a surface takes it on a details and on a block a state shows and hides; a dialog or popover stays refused there (`surface.overlay`).
    The browsers that lack a feature this uses, and what the page does then, are in the [Browsers](#browsers) table.
- `animate: "spin" | "pulse" | "shimmer"` plays a loop on the block for as long as the page is open, in CSS. It takes the kinds that take a `transition`, on the base layer only (`Its style.hover.animate applies on the base layer only.`, in a `dark`, `tablet`, `md`, `sm`, `phone` or `when` layer too; a `darkHover`, `darkFocus` or `disabled` layer is refused with the same sentence, since that check comes before the paint-only one).
  - **`spin`** turns the block one full turn every 1 s, linear, with the `rotate` property, so the block's own `rotate` decl (written as `transform`) still applies.
  - **`pulse`** takes the block's opacity to 0.5 at the half and back to the block's own opacity every 2 s, with `cubic-bezier(0.4,0,0.6,1)`: a block with its own base `opacity` goes to 0.5 at the half and back to its own, which is a dip above 0.5 and a rise below it.
  - **`shimmer`** paints a highlight across the letters every 2 s: the letters get a gradient from the block's own colour to the same colour at 20% in the middle and back, clipped to the text (`background-clip:text`, `-webkit-text-fill-color:transparent`), and the gradient slides.
  - **In the dark scheme** the band has its own, brighter centre, shadcn's (`oklch(from currentColor max(0.8, calc(l + 0.4)) c h / calc(alpha + 0.4))`, with the same stops, angle and timing), so the letters at the centre lift and are not dimmed.
  - **`shimmer` is for letters.** It takes a `text` or a `button` only (`Its animate shimmer paints letters, so it applies to a text or a button only: use pulse or spin here.`, at `style.base.animate`). In a shimmering text a run's own colour and a link run's colour are not seen while it plays, because the letters take the block's colour; a run's own `bg` is refused (`its props.runs[<i>].style.bg also sets`, in the sentence above), because its span would paint a flat box over the clipped letters. A details' `summary` is its summary's own style, another element, and is not scanned.
  - **When it plays.** Each loop's `@keyframes` (`s-lp-spin`, `s-lp-pulse`, `s-lp-shimmer`) and the rule that plays it are written once per page, for the loops it uses, inside `@media (prefers-reduced-motion: no-preference)`, and only on a live page: the editor and a measured page (`culm check`) write the marker `--s-an:<loop>` in the block's rule and nothing that plays, and under reduced motion a block is drawn still, the text in its plain colour.
  - <a id="animate-far"></a>**Far from the window.** A `shimmer`, a `pulse` style (`ping` or `beat`) and a pattern's `drift` cost work in every frame, so on a site they wait while they are more than half a window above or below the visible part, in a browser with `animation-trigger`; another plays them all the time. In a block that is fixed or pinned, and in a dialog or popover, they always play. So two of them that start in one page may not be in step. A surface plays them all the time.
  - The shimmer rule also asks `@supports` for `background-clip:text` and `color-mix()`, and `@media (forced-colors:none)`, so a browser without one of them shows the plain colour and never transparent letters.
  - **The dark band** is a second rule inside the same guards, after the light one, written only on a page with a shimmer whose look is `dark: "auto"` or `"dark"`, or that holds a `scheme` action on any node (a visitor can switch a light page to dark): it sets the background image alone, under `:where(.s-site.s-scheme-dark)` and, inside `@media (prefers-color-scheme: dark)`, `:where(.s-site.s-scheme-auto)` (as every dark rule is written, so it follows the system, a fixed dark site and a scheme switch, in a surface too), and it asks `@supports` for relative colour as well; a browser without it keeps the light band in dark.
  - It reads no custom property and declares no `@property`, so it works in a surface's shadow root.
  - **Beside other animations.** `animate` sets the block's `animation` (or, for a shimmer, the letters' background), so a block that also sets a `pulse` (on any layer), an `appearAfter` or a `textFill` is refused at `style.base.animate` (`Its animate and its pulse both animate or paint the block: keep one.`, with `appearAfter` or `textFill` in place of `pulse`); it sits beside a `transition` (one is `animation`, the other `transition`) and beside `opening` (a loop is never restated in a starting rule, so it keeps running as the block fades in).
  - **Fields and components.** On a field it is written once, on the label, never on the control inside it (a pulse on both would multiply). On a part of a component it is judged where it is used.
  - **A loop owns properties** on its block: every loop owns `animation`; `spin` owns the `rotate` property (a `rotate`, `scale` or `move` decl is written as `transform` and composes with it); `pulse` owns `opacity`; `shimmer` owns every `background` property and `-webkit-text-fill-color`. Nothing else on the block may write what its loop owns, and base's own `opacity` under a `pulse` is the one exception.
  - **Refused beside a style.** A block with `animate` is refused at `style.base.animate` when a style key of any layer (base, a width, a state, a dark layer, or a `when` decl) compiles to a property its loop owns, and the one sentence names every such key by its path: `Its animate pulse drives the block's opacity, which its style.hover.opacity, style.when[0].decl.opacity also set, so one of them would not show: remove one, or put the pulse on a block inside it or around it.` (`opacity` for a pulse, `rotation` for a spin and `background` for a shimmer; `also sets` for one key and `also set` for several).
  - **Which styles go together.** The compiler is asked per key, so a `follow` with `rotate` (it writes the `rotate` property) is refused beside a spin, in any layer, while one that only moves or scales is not; a `bg`, `gradient`, `bgImage`, `bgClip` or `textStroke` is refused beside a shimmer (a filled button cannot shimmer: shimmer a text, or put the fill on a block around it); a `pulse` or a `spin` takes a `bg` and a `gradient`, and a shimmer takes a `color`, in any layer.
  - **Refused beside a motion.** A `motion` step whose target is the block (its own `self`, a child by `children` or by its id, CSS-driven or script-driven) is refused at `motion.steps.<i>` of the node that holds the motion: `This step moves the block itself, which has animate spin, and a motion would replace or hold what the loop draws: put the spin on a block inside it, or the motion on a block around it.` (a `path` target is another element, and a motion on the block's parent or child is not refused).
  - **Motion on the letters.** A step on the `lines`, `words` or `letters` of a text is accepted beside a spin or a pulse, where the units move inside the block and both show, and refused beside a shimmer, because the shimmer paints the letters from the block's background and a unit that moves by itself leaves it (measured in Chrome on a wrapped text: a step on its lines, words or letters under a shimmer left 1,298, 490 and 85 of 1,644 marked pixels, so each loses ink): `This step moves the letters of a text with animate shimmer, which paints the letters from the block's background; letters that move by themselves leave it: drop the step or the shimmer, or use a pulse.`, at `motion.steps.<i>`. A part of a component is judged as it is used, and its refusal lands at the instance (`parts.<partId>.style.base.animate`).
  - **Live lists and surfaces.** A list with `every` keeps its rows on a refresh, so an `animate` in them goes on. Any other live list draws its rows anew when it loads again, so the `animate` starts again: harmless for a spin or a pulse, a visible jump for a shimmer. A surface takes it as a site does (CSS only).
- `backdrop: <colour> | "none"`, on the base layer of a `free`, `box`, `row` or `column` that is a dialog (`props.layer: "dialog"`), paints the dim the browser draws behind a modal dialog (its `::backdrop`).
  - **A colour** is any colour a `bg` takes (a name, a `#rrggbb` or `#rrggbbaa`, a site colour style, or a site colour at an alpha or a mix of two); `"none"` clears the dim (`background:transparent`). It is written as `.c1::backdrop{background:<colour>}` and nothing is written in the dialog's own rule; without the decl the browser's dim stands and nothing is written.
  - **In dark.** A colour that should differ in dark is a site colour style with a dark value: the style's variable is declared on `.s-site` and on the dark scheme's selectors, and `::backdrop` reads it from the dialog it belongs to, so there is no `dark` form (this needs a browser whose `::backdrop` inherits custom properties from its dialog; it is verified in current Chrome).
  - **A browser whose backdrop does not inherit.** A site colour style is written with its light value as the fallback, `background:var(--s-c-<id>,<light value>)`, so a browser whose backdrop does not inherit paints the light dim and not none (an alpha and a mix keep that fallback inside the `color-mix`, as `color-mix(in oklab,var(--s-c-<id>,<light value>) 50%,transparent)`); a palette name (`ink`, `brand`, ...) has no fallback and paints no dim there.
  - **Refused.** It applies in the base layer only (`style.<layer>.backdrop applies on the base layer only`), and on a dialog only: on a popover or a block with no layer it is refused at `style.base.backdrop` (`Its backdrop paints the dim behind a dialog, so it applies to a dialog layer only: remove it, or make the block a dialog.`), on a surface as on a site.
  - **With `opening`.** A dialog whose `transition` has `opening` (and whose opening plays, as the item on `transition` above decides) also fades its backdrop, the browser's own dim included, in and out with the dialog's own timing: the backdrop's rule says `transition-duration`, `transition-timing-function` and `transition-delay` as `inherit`, so it takes the `ms`, `ease` and `delay` in force on the dialog, a layer's own `transition` (hover, a width layer, a `when` layer) included, and no layer writes the backdrop again.
  - **The rules it writes.** `.c1::backdrop{opacity:0;transition-property:opacity;transition-duration:inherit;...}`, `.c1[open]::backdrop{opacity:1}` and `@starting-style{.c1[open]::backdrop{opacity:0}}`, with `display` and `overlay` held under the same `@supports (overlay:auto)`, all inside `@media (prefers-reduced-motion:no-preference)` (the page's reduced-motion rule does not reach a pseudo-element), so with less motion asked for the backdrop and the panel appear and go at once.
  - **In the editor.** The editor draws a layer in place, which has no backdrop, so it writes none of it; a measured page writes what a live page does.
- A `grid` takes `align` (where its blocks sit in their row: `start`, `center`, `end`, `stretch` or `baseline`) and `rowGap` (the room between rows, where it differs from `gap`, in the forms `gap` takes). `place` is where a block itself sits across its parent.
- `maxWidth` and `maxHeight` also take `"none"` (no maximum, written `none`) and `{ "fillLess": n }` (n a whole number of px, 0 to 2000), written `calc(100% - npx)`: the parent's width (or height) less a fixed margin, so a dialog with `maxWidth: { fillLess: 32 }` is 358 px wide in a 390 px viewport at any site font size. `width`, `minWidth`, `height`, `minHeight` and a track's size refuse both. They work in every layer that takes the decl.
  - **Centring.** `centreMaxWidth: true` centres containers, forms and lists, not a text, a picture, a table or a details; `"all"` centres those too ([nodes.md](nodes.md)). With it, a block whose max width is `"none"` is not centred (it has no max width); `fillLess` centres as any max width does.
  - A `transition` or an `opening` cannot interpolate to or from `none` (a browser steps between `none` and a length), so a `maxHeight` that changes between `"none"` and a length is not animated; `transition.what: "size"` writes `width,height` only and never animated a maximum.
  - A `maxHeight` that fills less has no effect inside a parent with no set height (a percentage height resolves against nothing; measured in Chrome: 500 px stays 500 in an auto-height parent and is 268 px in a 300 px one).
  - **The JSX, HTML/CSS, JSON, `ops` and `patch` importers** keep `"none"` (also `initial` and `unset`, which compute to it, and CSS `max-width: none`; `inherit` and `max-content` are dropped with a note) and read `calc(100% - <n>px)` (spaces round the minus, as CSS needs) on these two keys as `{ fillLess: n }`; `none` on any other size is still dropped, and any other `calc()` is dropped with the note that it is not a length Culm has.
  - A surface takes both as it takes `maxWidth`.
- `maxHeight` takes what `maxWidth` takes, in the same layers, and is written as `max-height`. On a dialog it replaces the browser's own `max-height: calc(100% - 6px - 2em)`. A field's `maxHeight` goes where its `height` goes: on the control (a tick field's row takes both). A surface takes it as it takes `maxWidth` (a `vh` length is refused there, as for `height`).
- **A modal dialog** is drawn by the browser, and its own rules reach the layer.
  - **Its size.** It carries `max-width` and `max-height` of `calc(100% - 6px - 2em)` and `overflow:auto`: `width: "fill"` is `100%` and is then held by the `max-width`, `maxHeight` replaces the height limit (without one, the browser's limit held a dialog 12 px shorter than its design at 390 px), and a snippet's `85vh` is a choice, not a requirement. The `max-width` is in `em`, so it follows the dialog's own font size, and a `size` on the panel is still held to the site's text range (`A text size of 13 is outside the site's range of 14 to 48.`).
  - The browser's `overflow:auto` also changes the pixels of a child that reaches the dialog's edge (an alert dialog's media square was 11 px over in light and 8 in dark): a dialog used as the panel may set `overflow` (`"visible"` removes it).
  - **Its place.** The browser centres a modal dialog (`inset:0;margin:auto`) to the pixel, a tall one too: do not place it with `inset` and `move` (`inset: { top: "50%" }` with `move: { y: "-50%" }` lets go of the bottom edge, so a dialog taller than the window runs off both ends of it). An `inset` on a dialog is accepted, as it was.
- **A button that closes a dialog** (`command: "close"`, `opens` the dialog) may also follow its link or submit its form; any other command still refuses a link (`A button with a command cannot also have a link, unless the command is close.`).
  - **With a `link`** it is written as the link, an `a`, with `data-s-on="click:close:<dialog id>"`, since a browser runs a command on a button alone: the states script shuts the dialog on the click and the browser follows the link (a link to an anchor on the page leaves the dialog shut; a link elsewhere leaves the page; with scripts off the link is followed and the dialog is not shut).
  - **With `type: "submit"`.** Inside a form (at any depth) with no link and `type: "submit"`, it is written `type="submit"` with the same `data-s-on`: the form is submitted as any submit button submits it, and the dialog is shut by the click only when the form is valid (the script asks the form, so a required field that is empty keeps both open and shows the browser's own message); a browser runs no command on a submit button, which is why the script does it.
  - **A `close` button with no `type`** (or `"button"`), outside a form, or with a click action keeps `commandfor` and `command` and presses nothing, as before.
  - **Refused.** `type: "submit"` is refused at `props.type` on any button that could not submit: `Only a button in a form takes type "submit": one with no link, tab or click action, and no command but close. Remove type, or put the button in a form.`.
  - **In a component.** A component's own tree is not held to the form, since the page that uses it may hold one; each use is judged where it sits; so a part with `type: "submit"` used outside a form, and a use's override or a variant patch that brings a `type: "submit"` or a link the button would drop, are refused with the same sentences at `parts.<part>.props.type` or `.props.link` of the use, or at `variants.<n>.patch.<part>.props.type` or `.props.link` of the component.
  - The dialog is shut by the click and the form's own submit goes on, whatever the form does with it (a static form posts, a form a live node reads is read by the page).
  - A surface has no dialogs (`surface.overlay`) and so none of this.
- `anchor: { side, align?, gap?, width? }` places a popover layer against the button that opens it, and flips it at the edge of the window.
  - **Its settings.** `side` is `bottom`, `top`, `start` or `end` (`start` and `end` are the inline sides, so a right-to-left page swaps them); `align` is where along that side, `start` (the layer's start edge on the button's), `center` (the default) or `end`; `gap` is whole px from 0 (the default) to 64 between the button and the layer; `width` is `button` (the layer is exactly as wide as the button: `width:anchor-size(width)`) or `min-button` (at least as wide: `min-width:anchor-size(width)`).
  - **Where it is accepted.** It is accepted on a `free`, `box`, `row` or `column` whose `props.layer` is `popover-auto` or `popover-manual`, in the `base` layer and the width layers `tablet`, `md`, `sm` and `phone`; a width layer states the decl whole (`side` is required there too) and its rule replaces the layer above it inside that width's media query. It anchors to its one opener: the one drawn button whose `props.opens` is the layer with the command `toggle-popover` or `show-popover`, or a click trigger `{ open: <layer id> }`.
  - **An example.** Written for a layer `p1` opened by `button`, `side: "bottom"`, `align: "start"`, `gap: 4`, under one `@supports (position-area:block-end) and (position-try-fallbacks:flip-block) and (anchor-name:--a) and (position-anchor:--a)`: after the layer's own rule, `.c1{position-anchor:var(--s-a);margin:0;margin-block-start:4px;position-area:block-end span-inline-end;position-try-fallbacks:flip-block,flip-inline,flip-block flip-inline}`, with, for a layer whose width is its content's, what the next sentences say.
  - **The names.** The name is on the two elements, not in a rule: the button that opens the layer has `style="anchor-name:--s-a-p1"` and the layer `style="--s-a:--s-a-p1"`. It is made from the layer's page-unique id, so two layers and a component used twice never share a name, and layers of one look share one class, however many rows have a menu.
  - **A layer as wide as its content.** Such a layer (no `width`, or `"fit"`) keeps that width beside its button, whatever room there is, and flips when it does not fit; where it fits on neither side it opens under the button (over it for `side: "top"`) as wide as the window allows, and there a long text wraps. A layer too tall to fit even there stays inside the window's sides but may cover its button and run past the top or the bottom, so give a card of paragraphs a `width` or a `maxWidth`. A `maxWidth` that only a state, a `when` or an `atWidth` sets is not held to the window, so keep it narrower than a phone.
  - **What that adds to the rule.** Its rule adds `width:max-content`, a `max-width` of the window less the gap (`calc(100vw - 4px)`; beside a `maxWidth` in force in that layer `min(300px,calc(100vw - 4px))`; none beside `"fit"`, nor in a width layer when a state or an `atWidth` sets a `maxWidth`), and the two last positions `--s-b4,--s-b4 flip-block`, named by `@position-try --s-b4{position-area:block-end;margin:0;margin-block-start:4px;width:fit-content}` beside it (the side and the gap, so layers that say the same share one); a layer that is only ever above or below its button and centred on it is never squeezed, so it writes none of this. A width the layer sets stands, in the base or in a width layer, as does the anchor's `width`, and then, as with an `aspect` beside a height, a `queryWidth` or a `width` in a state's layer, the plain rule is written.
  - Every rule writes all four margins (`margin:0`, then the gap on the margin that faces the button: `margin-block-start` for `bottom`, `margin-block-end` for `top`, `margin-inline-start` for `end`, `margin-inline-end` for `start`), so a gap never stays on the wrong side, and the flips swap it with its opposite.
  - **The area** of `center` is `block-end` for `bottom`, `block-start` for `top`, `inline-end` for `end` and `inline-start` for `start`; `align: start` adds `span-inline-end` after the first two and `span-block-end` after the last two, and `align: end` adds `span-inline-start` and `span-block-start`.
  - A layer that does not fit is tried flipped in the block axis, then in the inline axis, then both (`position-try-fallbacks:flip-block,flip-inline,flip-block flip-inline`), with the gap staying between the button and the layer.
  - **`width`** adds `width:anchor-size(width)` or `min-width:anchor-size(width)` to the rule and `and (width:anchor-size(width))` to its `@supports`; a width layer that leaves out a width a wider layer set takes it back (`width:auto` or `min-width:auto`) before it states its own, unless the layer's own style sets that width itself in the same layer or a wider width layer (then the own width stands).
  - Under a width layer the rule sits in `@media (max-width: 1024px)` (`tablet`), `@media (max-width: 767px)` (`md`), `@media (max-width: 639px)` (`sm`) or `@media (max-width: 600px)` (`phone`), right after the layer's own rule of that width, so a narrower layer's anchor `width` beats a wider layer's own `width` and a narrower layer's own `width` beats a wider layer's anchor.
  - A browser that lacks any of those properties writes nothing and shows the layer centred, as it does without an `anchor`; the editor draws a layer in place and writes no anchoring (a measured page writes what a live page does).
  - Refusals, each at the path given:
    - A bad value at `style.<layer>.anchor` (`it takes {"side":"bottom" | "top" | "start" | "end","align"?:"start" | "center" | "end","gap"?:0 to 64 whole px,"width"?:"button" | "min-button"}, for example {"side":"bottom","align":"start","gap":4}`).
    - Any other layer (`hover`, `dark`, `open`, a `when`, an `atWidth` or a `has` entry) with `Its style.hover.anchor applies in the base, tablet, md, sm and phone layers only: move it to one of them.`.
    - A block that is no popover layer, or a dialog, at `style.<layer>.anchor` (`Its anchor places a popover against the button that opens it, so it applies to a popover layer only: remove it, or make the block a popover.`, also for a part an instance, an override or a look gives one, at `parts.<id>.style.base.anchor`).
    - A layer no drawn button opens (`Its anchor places the layer against its button, but no drawn button opens this layer: give one button opens set to it and the command toggle-popover or show-popover, or remove anchor.`).
    - A layer with `props.open: true`, which is shown by script with no button (`Its anchor places the layer against its button, but open shows the layer when the page loads, with no button to place it against: remove open, or remove anchor.`).
    - A layer two buttons open (`Its anchor needs one button to open against, and more than one button opens this layer with toggle-popover or show-popover: keep one of them, or remove anchor.`; a button that only hides the layer does not count).
    - A layer that also has a `pin`, an `inset` or a `position` in any layer (`Its anchor places the layer against its button, and its pin places it too: remove one of them.`, naming the key) or a `margin` (`Its anchor writes the layer's margins to leave its gap, so its margin would be overridden: remove the margin, or set the gap in the anchor.`).
    - An anchor `width` beside the layer's own `width` (`button`) or `minWidth` (`min-button`) in the same layer, or, for the base layer's anchor, in a `has` entry, which is merged into the base rule (`Its anchor width makes the layer as wide as its button, and its width sets that too: remove one of them.`).
    - The problems of no opener, open at load, two openers, a `pin`, `inset` or `position`, and a `margin` are at `style.base.anchor`, or at the first layer that sets one.
  - **Repeated rows, the header and the footer.** A button in a row of a repeated list is one button per row, so a layer it opens is refused as having two openers. A layer of the header or the footer is drawn on every page, so a button of a page can open it: it is refused when no page has a button for it, or when a page has two. A layer in a repeated row is one for each row, and is placed against the button of its own row.
  - **Not built.** Two things are not built: a shift along the align axis (shadcn's `alignOffset`), and, for a layer with a width of its own, a fallback that leaves the axis (one at `end` that fits on neither side does not fall back to `bottom`: set the side on the `phone` layer instead).
  - **Hover layers and submenus.** It places a layer that opens on hover (`openOn: "hover"`: a hover card, a tooltip, a submenu) as one a click opens. A menu inside a menu is accepted: an anchored `popover-auto` layer whose one opener sits inside another popover layer, at `side: "end"`, `align: "start"`, written inside the parent or beside it.
  - **When the opener is hidden.** The opener gives the layer its place only while it is drawn: a layer a state keeps open while hiding its opener is drawn in the window's top-left corner.
  - `transition.opening` on an anchored layer compiles as it does alone, and the layer fades in and out against the button.
  - A surface refuses the layer (`surface.overlay`), so an anchor never reaches one.
  - **Browsers.** Measured in Chrome 159.0.8154.108; Firefox and Safari not verified. MDN's data on 2026-12-17 has `anchor-name` in Chrome 125, Firefox 147 and Safari 26, `position-area` in Chrome 129, Firefox 147 and Safari 26 and `position-try-fallbacks` in Chrome 128, Firefox 147 and Safari 26: those are the versions of the CSS properties, not a claim that this feature was seen working there.

## Kinds and limits

#### The kinds

There are 23 core kinds, all layout or content: `free`, `box`, `row`, `column`, `grid`, `list`, `table`, `table-row`, `table-cell`, `text`, `image`, `icon`, `button`, `divider`, `embed`, `video`, `menu`, `form`, `field`, `details`, `instance`, `shape` and `island` (a place a module draws into, see [app/islands.md](app/islands.md)).

- **A `shape`** is a vector drawing (rect, ellipse, polygon, star, line, blob, path or a group of up to 32 parts) painted with site colours, a gradient or a stroke; a button may hold up to 4 shapes behind its label, and any container may hold shapes placed `behind` or `front`.
- **A `table-row`** takes `transition` with its paint, so a row's hover fill can fade (inside a repeating table too).
- **A `button`** takes `gap`, `justify` and `align` (it lays its icon and label out as a row, so not `direction` or `wrap`). A `button` with no `link` is a `<button type="button">` (`type="submit"` under a form, unless it sets `props.type: "button"`), so the keyboard reaches it and the focus ring shows; with a `link` it is an `<a href>`.
- **Shape and text.** A shape is decoration unless it has a `label`, and it never counts as text.
- **A `scene`** shape draws its `marks` on a 400 by 240 view unless `view` says otherwise. A scene mark with a stroke of its own and no fill (its own or the shape's) is not filled; any other mark, and an arc, wave or closed curve, with no fill is filled with `brand`, even under the shape's `stroke`.
- **A `diagram`** node on an `accent` or `deep` fill writes its label in `on-accent` or `on-deep`, on `ink` or `brand` in `bg`, and on anything else in `ink`; an edge label is `ink` with a `bg` halo, so it reads over the line, and it is drawn after the nodes, so no box covers it. Columns stand 56 px apart, or wider when the longest edge label needs it (about 6.6 px a character at the 11 px label size, plus 8 px each side); with a `view` of its own the diagram is scaled to it, so the gap shrinks with it. `culm check` reads a haloed text (`paint-order: stroke` with an opaque stroke) against its halo colour, not against the pixels behind it.
- Scene text takes no stroke from the shape.
- **Stamp and chart.** A `stamp` draws its rings and ring text in the colour of the shape's `stroke` (default `brand`) and its centre text in the shape's `fill` when that is a plain colour (default `ink`); its ring text sits inside the outer ring. A line or area chart leaves room at its right for half its last x label (about 6.6 px a character at the 11 px label size, never less than 20 px).
- **An `icon`** draws the glyph its `props.name` names: a name from core's icon table (lucide shapes and simple-icons brand glyphs; `thumbs-up`, `thumbs-down`, `refresh-cw`, `chevrons-up-down` and `loader-circle` are in it) or a `set:name` the site holds. A name outside both validates in an `icon` block and draws no element, on a site and on a surface: the name is left for a host to resolve. `loader-circle` with `style.base.animate: "spin"` is a spinner that turns about its own centre.
- **A `video`** shows the browser's controls unless `controls` is `false`; it does not start by itself.

#### Embeds

An `embed` takes a `provider` and an `id`. The providers are `youtube`, `vimeo`, `loom`, `ted`, `spotify`, `soundcloud`, `bandcamp`, `google-maps` and `internet-archive`, and the form and scheduling providers `google-forms`, `tally` and `calendly`. Every address is built from the provider's fixed template, after the `id` passes the provider's pattern; an `id` that fails draws nothing on the live page.

- **What Culm writes.** Culm writes a plain link to the provider's page, with `data-embed` and `data-embed-id`: "Play YouTube" over the poster when the provider has one, or "Open Tally" with no poster for a form or scheduling provider. Without a host's frame, a form or scheduling embed is a compact link: a box at least 120 px tall in the page's `ink` and `bg` colours, which takes the provider's height only once a frame is inside it.
- **No frame without your script.** Culm ships no script that turns the link into a frame. A product that wants frames supplies that script itself through `hostScripts` (see below); with none, the visitor follows the link.
- **Forms and scheduling.** A form or scheduling provider is marked as a form in the provider table, so the product's script can add `allow-forms` to that frame's sandbox, and to no other.
- **The provider table** is public and frozen, each row with it: `EMBEDS`, `EMBED_PROVIDERS`, `EMBED_ORIGINS`, `embedIdOk` and `embedUrl` come from `@culmjs/core/document` (and `@culmjs/core`), so the product's script reads each frame's address, height and form mark from the same rows the policy is built from. The provider's origin goes into `frame-src` on every page of a site that uses it.
- **Google forms.** A `google-forms` id is the part of the form's address between `/forms/d/e/` and `/viewform`; a `forms.gle` short link is not an id. A Google form that requires sign-in sends its frame to `accounts.google.com`, which `frame-src` blocks, so such a form works only through the link.

#### Pictures and menus

- **The size of a picture.** Give an `image` its `width` and `height` in pixels: the page then keeps the picture's room before the file loads, and a picture wider than its column shrinks in proportion, a cropped one (`fit`) included. With a `height` alone the picture is that tall. With neither, a folder site reads the size from the file, so most pictures keep their room without it (see [Pictures](folder-sites.md#pictures)).
- **When it loads.** On a published page a picture below the first section loads when it comes near the window, unless it is in a dialog, a popover or a block that scrolls.
- **A picture with a link.** An `image` may have a `link` (a page, a web address, an email or a file, with the rules a button's link has): the picture is then written inside an `a`, named by the picture's `alt`, and that `a` takes no part in the layout (`display:contents`), so a linked logo keeps its place in the row. A link that points nowhere leaves a plain picture.
- **A `menu`** lists the pages marked for the menu (`which: "menu"`, the default) or the footer (`"footer"`), or, with `which: "languages"`, the page in each of the site's languages, from the `alternates` a host passes to the compile (see below).
- A plug-in can add more.

#### Limits

The limits are 2,000 nodes per page and 12 levels of nesting. `KINDS`, the table of core kinds, is frozen along with everything in it, so a consumer cannot change a kind for every registry in the process. `LAYER_NAMES`, the style layers a node's `style` may hold (`base`, `tablet`, `md`, `sm`, `phone`, `hover`, `pressed`, `focus`, `current`, `open`, `expanded`, `checked`, `invalid`, `dark`, `darkHover`, `darkFocus`, `focusWithin`, `disabled` and `print`; `when`, `atWidth` and `has` are not), is a frozen list from `@culmjs/core` too, as are `DARK_STATE_STYLES`, the decls `darkHover` and `darkFocus` take, and `BAND_REFUSED`, the decls `md` and `sm` refuse.

## Required content and text size

A node can be marked `required: true`. A required node must stay in the site and stay visible:

- Validation refuses a document in which a required node is hidden, with a `POLICY_VIOLATION` whose `rule` is `required`.
  - **What is judged.** It judges required content on the tree the page is built from: the header, the footer and each page with every instance unrolled as compile unrolls it, so property defaults, the looks in use, `set` values, bindings, overrides and what an outer instance does to a nested component are already applied, at any depth.
  - **A node is hidden** when it or an ancestor in that tree has a `hide` flag for any layout or `hidden: true` or `opacity: 0` in any style layer (state and `when` layers, and the entries of `atWidth` and `has`, included). A node with `motion` is exempt from the opacity rule, as an entrance may start at 0. A component nobody uses is in no tree and is not judged.
  - **Which node is named.** A node the document holds under its own id (a page node, or a required instance, whose unrolled root keeps its id) is reported at that id; a part of an instance is reported at the outermost instance with the path `parts.<the part's id inside it>`.
  - **The path.** A `path` is always on the node named: when the hiding sits on the node itself it ends in the field (`hide.<layout>`, `style.<layer>.hidden`, `style.when.<i>.decl.hidden`, `style.atWidth.<i>.decl.opacity`, `style.has.<i>.decl.hidden`); when it sits on an ancestor there is no field (no path at all for a node held under its own id), and the message names the ancestor. When the hiding is written in a component's master, the message says so and names `components.<id>` and the part, as changing it there fixes every use.
  - **Not judged.** A property bound to data becomes a show condition and, like any `showIf`, is not judged.
  - **A tree cut at the node limit.** A page, header or footer that the unroll cuts at the node limit is not judged part by part: when it holds required content (a required node, a form or field, or an instance of a component that holds one), it is refused once with `RESOURCE_LIMIT_EXCEEDED`, rule `required` and the path `pages.<id>`, `header` or `footer`, as the cut may leave that content out; a cut tree without required content stays valid.
  - **Inside a closed `details`.** A required node inside a `details` that is closed when the page loads is hidden too: the same refusal, naming the `details`. A `details` is open when its `props.open` is `true` or its `foldOn` is `never`. A `foldOn` of `phone` does not count: the content is folded closed on a phone, so a phone visitor loads the page with it hidden (`always` folds it on every layout).
  - A trigger or the visitor may open a closed `details` later, but the rule judges the page as it loads. A `details` marked required that is itself closed is fine: it hides what it holds, not itself.
- A required `text` must keep a run that has a data binding or a character a reader sees: a letter, a number, punctuation or a symbol, other than the Hangul fillers and the Braille blank (so a zero-width space, a soft hyphen, a combining mark alone or a private-use character is not content), judged on the same unrolled tree. A math run does not count as the content of a required text: such a text needs a run with visible characters or a binding.
- The provenance marks `sample` and `chrome` are written only by inserting a block. `setProps` refuses a `props` with either key, `setInstance` an override whose `props` has one, and `add` a node anywhere in the added subtree that carries one, or an `origin` tag (`INVALID_OPERATION`, with the path to it). And `plan` refuses a batch after which a node that was required and kept on the live page is still required but left out as sample text (`POLICY_VIOLATION`, rule `required`): a text the block marks as a sample or its own wording, or a box that would hold a sample and nothing a person wrote, whichever operation caused it (`setBlockSetting`, `updateBlock`, `remove`, `move`, a hide). Writing the words again with `setText` in the same batch is a way out.
- `replace` (`{ "op": "replace", "id": "c", "node": { "kind": "row" } }`) puts another block in the place of one, the top block of a page included, under the same id, so a link, a trigger or a button that names it still finds it. The slot and the name stay unless `node` gives them.
  - **What stays and what goes.** An accepted finding (`accept`) stays only when the kind, the words and the style of the block, and of the blocks in it, are as they were, since its reason was given for those; `accept: null` drops it then too; everything else of the old block goes, and on a site the MCP reply names what went and was not given again (`on`, `bind`, `motion`, a style layer, a `label` or `link`).
  - **The blocks inside.** With no `children` in `node` the old ones stay, with their ids and marks (a kind that holds nothing refuses that: give `"children": []`); with `children`, those are the new ones, and they may use the ids of the old.
  - **The slot of a child.** A child keeps what the new kind takes of its slot. A `move` does the same under its new parent: `grow`, `basis` and `align` stay in a row, a column, a list or a form, `cols` and `rows` in a grid, and the MCP reply names what goes.
  - **Required blocks.** `node` cannot hold `required`. A required block in what goes keeps its mark when the new part has a block with its id and kind, and the operation is refused when it has none.
- `remove` refuses a subtree that holds a required node. It also refuses to remove the last instance of a component that holds one. `removePage`, `updateBlock` and `setBlockSetting` refuse any result that no longer holds a node that was required, and `detach` gives the detached root the instance's own mark. `updateBlock` keeps a person's explicit `required` (true or false) on every node in both versions, over the new look's.
- A `form` is required unless it is marked `required: false`. A `field` is required unless it is marked `required: false` or its form is. These two kinds are the only ones that can be marked `false`.
- A batch or a `restore` cannot put a required form or field into repeated rows or under a show condition (`showIf` or `showIfAny` on it or an ancestor, including one `bindData` sets), or leave it on a page that is off (`validate/required.ts` treats a form or field as conditional when the page is off, or the node or an ancestor has `repeat`, `showIf` or `showIfAny`). It is refused with `POLICY_VIOLATION`, rule `required`. The check is on the change, so a document that already has one stays valid, and a form or field already under a condition, an opted-out one, and a new form are allowed. To do it on purpose, opt the form or field out first with `setRequired` `false`. Surfaces use their own rule ([app/surfaces.md](app/surfaces.md#required-content)).

To take required content out on purpose, change the mark first, in the same batch: `setRequired` with `null` deletes the mark, and with `false` it opts a form or field out. A form is required by its kind, so it needs `false`. The refusal is meant to be a decision, not an accident.

A text's `size`, and the `min` and `max` of a `fluidSize`, are 8 to 600 px. A named text style (`styles.text`) takes either; a `size` or a `fluidSize` of the block itself wins over it. The site styles can also hold `textRange: { min, max }`, whole numbers from 1 to 400, and a `displayMax` up to 600 for the own size of an `h1` or `h2` (a named text style stays under `max`).

A text size outside the range, in a node layer, a run style, a named text style or either end of a fluid size (`fluidSize.min` and `fluidSize.max`), is refused with a `POLICY_VIOLATION` whose `rule` is `textRange` and whose `allowed` is the range as two texts, such as `['11', '96']`. Node sizes are judged on the same unrolled tree, so that includes a size an instance or a component gives a part: in an override, in a look in use, or as the value of a `fontSize` property; a component nobody uses is not judged.

With no `textRange`, no size is refused. `setSiteStyles` sets it, and `null` removes it.

## Colours and shadows

#### Site colours in the dark scheme

A site colour follows the scheme. In dark, a colour on a light look is lightened 45% toward white, unless the entry has `darkValue` (`#rrggbb` or `#rrggbbaa`), which is used as it is; on a dark look an entry with no `darkValue` has no dark value. A colour used as a background (a card, a panel) needs `darkValue`, because lightening a background makes it harder to read ink on. A `darkValue` equal to `value` writes nothing extra, and a malformed one is refused at `styles`. A document with `darkValue` is refused by a beta.3 reader, which does not know the key.

#### A colour at an opacity, or a mix of two

A colour any style takes (a `bg`, `color`, `border`, `borderColor`, `outline`, `backdrop` and `underlineColor`, a layer of a `shadow`, a `gradient` stop, a `textFill`, a `spotlight` or a `markerColor`, a field's `input` colours and a tick control's `mark.color`, and the colour of a shape, a chart series or a diagram node) may also be a site colour at an opacity, `{ "style": "<site colour id>", "alpha": 0 to 1 }` (Tailwind's `bg-primary/90`), or a mix of two site colours, `{ "mix": [{ "style": "<id>" }, { "style": "<id>" }, 0 to 100] }`, the second at that percentage (`color-mix(in oklab, var(--secondary), var(--foreground) 5%)`).

- **How it is written.** The alpha is written as `color-mix(in oklab,var(--s-c-<id>) 90%,transparent)` (alpha 1 is the colour itself, `var(--s-c-<id>)`), and the mix as `color-mix(in oklab,var(--s-c-<a>),var(--s-c-<b>) 5%)`. Both read the same variables as `{ "style" }`, so they follow the scheme: a site colour with a `darkValue` is mixed from that value in dark, and no `dark` layer is needed.
- **Its shape.** An alpha has exactly the keys `style` and `alpha`, a mix exactly `mix` with a list of three (two `{ "style" }` and a number: a name, a `#rrggbb`, a colour with an alpha and another mix are refused as its ends, since a mix is not nested), and either is refused at its own path with the sentence every colour has.
- **A style the site does not hold.** A style id the site (or a plug-in) does not hold is named as for `{ "style" }`, once for each end of a mix (`Its style.base uses a colour style "gone" the site does not have.`).
- **At `alpha: 0`.** A colour at `alpha: 0` is as clear as `#rrggbb00`, so an `outline` in it is refused and a shadow or a border in it does not count as a focus mark.
- **In the checks.** The design checks that read a colour from the document (`no-accent` and the like) cannot resolve a computed colour, so they take an alpha or a mix as unknown, as they do `muted`; the contrast check reads what the browser paints, and since Chrome computes `color-mix(in oklab, …)` as `oklab()`, it reads that form too, in a text colour and in a background.
- A surface takes both as it takes `{ "style" }`: the same checks, the same CSS. A document that uses neither compiles as before; one that does is refused by a beta.9 reader.

#### The dark colours of a look

A look sets its own dark page colours with `darkBg`, `darkInk` and `darkBrand`, each `#rrggbb`. Without them, a light look's dark scheme uses `#16151b` for the page, `#ecebf0` for the text and the brand lightened 45% toward white, and a dark look uses its own `bg`, `ink` and `brand` (a token on a dark look changes the dark scheme only). `checkLook` checks the contrast of the dark palette they make, as it does for light, and a value that is not a six-digit hex colour is refused. A document with these keys is refused by a beta.3 reader.

#### Colours, shadows and looks of a plug-in

A code plug-in may ship colours and shadows: `styles: { namespace, colors?, shadows? }`.

- **The names.** The `namespace` is 1 to 16 lowercase letters or digits, starting with a letter, and every colour and shadow id it declares starts with `<namespace>-` (`kit-border`); each entry is checked as a site style is (a shadow may name only the plug-in's own colours), and a plug-in whose styles fail registers nothing (`Plug-in "k": the style id "border" must start with "kit-".`). A second plug-in with a namespace in use is refused (`Plug-in "j": namespace "kit" is already used by k.`).
- **On a node.** A node refers to one as it does a site style (`{ "style": "kit-border" }`), and the page writes the variable only when it is used, so a page that uses none of them compiles to the same bytes as before.
- **Which one wins.** For one id the site's entry wins (in light and dark), then the plug-in's; a site colour named `kit-border` replaces the plug-in's.
- **When the plug-in is removed.** Plug-in styles are resolved, not copied into the document: a site whose plug-in is removed and that still uses `kit-border` is refused (`Its style.base uses a colour style "kit-border" the site does not have.`).
- **Shadows and the list of styles.** A plug-in's shadow may be a list, so a shadow a shape takes must be one the plug-in wrote as one layer. The registry's `styles()` returns cloned `{ colors, shadows }` for every registered plug-in, in order.

A plug-in that declares a `namespace` may also ship `looks`, themes that set those colours and shadows: `looks: [Look]`, each a whole look whose `id` starts with `<namespace>-` and whose `styles` is `{ colors?: [{ id, value, darkValue? }], shadows?: [{ id, value }] }`, values for the plug-in's ids with no names (a shadow value is a name or layers, never `{ style }`).

- **Looks are checked.** The look must pass full `Look` schema validation (name, id, fonts, corners, no unknown keys, declared plug-in style ids and shadow colour references) and `checkLook`, and its family must be one of `LOOK_FAMILIES`; a bad one refuses the plug-in whole (`Plug-in "k": the look id "slate" must start with "kit-".`, `Plug-in "k": looks need styles with a namespace.`).
- **Reading and picking one.** `registry.looks()` returns them in order. A site picks one with the existing `setLook`, passing the look's object (an agent reads it with `catalogue looks <id>`, or `describe {look}` on the default profile, where the `theme` op takes it), and every plug-in colour and shadow the look sets changes at once; for one id the site's entry still wins, then the look's, then the plug-in's own value.
- **The dark value.** A look's colour pair replaces the plug-in's whole, so a look that gives no `darkValue` gets the derived dark colour, not the plug-in's.
- **Refused.** Validation refuses an id the site's plug-ins do not declare (`The look sets "kit-ring", which no plug-in of this site declares.`) and a look shadow that names a colour the site does not have; a site whose plug-in is removed while its look still sets that plug-in's ids is refused the same way.
- A look with no `styles` compiles exactly as before.

#### Shadows

A shadow (a node's `shadow` decl, and a site shadow's `value`) takes `soft`, `strong`, a layer `{ x, y, blur, spread, color }`, `{ style: "<site shadow id>" }`, or a list of 1 to 4 layers written in order, front layer first: `shadow: [{ style: "xs" }, { x: 0, y: 0, blur: 0, spread: 3, color: "#a1a1a180" }]` is a site shadow with a 3 px ring, which is how a focus ring that follows the corners is written.

- **A list.** A layer of a list is `{ x, ... }` or `{ style }`; a list of none, or of five, is refused with the forms text ("a list of 1 to 4 layers").
- **A site shadow** may itself be a list of 1 to 4 written-out layers (none of them `{ style }`), and a layer's colour may be a `#rrggbbaa` colour or a site or plug-in colour the site has (site text styles accept plug-in colours the same way). The page holds a site shadow as one variable (`--s-sh-<id>`) with all its layers.
- **On a shape.** A `shape` takes one layer (its `shadow` becomes `drop-shadow()`, which takes one shadow), so a shape whose site shadow has more than one layer is refused at `props.shadow`: "Its shadow has 2 layers; a shape takes a one-layer shadow."
- The design check `glow` reads every layer. A page read right to left mirrors the `x` of each written-out layer.
- A document with a shadow list is refused by a beta.8 reader.

## Focus, buttons and linked blocks

#### The focus outline

A `button`, `icon`, `field` or `details` takes an `outline` decl in its `focus` or `darkFocus` layer, which replaces, recolours or removes the focus outline the browser draws on `:focus-visible` (core draws `2px solid var(--s-brand)` with a 2 px offset on a button, and the browser draws its own ring on a link and a field). It is `"none"`, written as `outline:none`, or `{ color, width?, offset? }`.

- **`"none"`** also writes one rule for a high-contrast theme, where the browser draws no shadow and so no ring: `@media (forced-colors:active){.<class>:focus-visible{outline:2px solid}}` (on a details, its summary), in the theme's own colour; everywhere else no outline is drawn.
- **`color`** is any colour a border takes (a name, `#rrggbb`, `#rrggbbaa`, a site colour, or one at an alpha or a mix), but a fully transparent `#rrggbb00`, or a site colour at `alpha: 0`, is refused, since it hides the mark as `none` does.
- **What each key writes.** A `color` alone writes `outline-color` and recolours the outline the element already has; `width` (1 to 64, never 0, which would be a hidden `none`) writes `outline:<width>px solid <colour>`; `offset` (-100 to 100 px, a negative offset draws the outline inside the box) adds `outline-offset`. Any other key is refused.
- **One ring only.** A focus layer that sets it shows exactly that outline and no second ring: the node's rule has the weight of core's own and comes after it, with no `!important`.
- On a `field` it is written on the control, where focus is, never on the label. A node that sets no `outline` compiles as before.
- **Where it is refused.** The decl is refused in any other layer (`style.base.outline does not belong in this layer`), since at rest it would imitate focus and in a later layer it can only hide it, and any other kind refuses it with "does not apply to <kind>", a row, column or box too unless it carries a `link` (see "Linked blocks" below) or [scrolls](#blocks-that-scroll), as any other container of Culm's own that scrolls (a plug-in's does not).

#### Keyboard focus must keep a mark

Removing the outline must not leave keyboard focus with no mark.

- **That is judged** on the style the compiler applies to the node, after the master, looks, variants, `set` and overrides are merged, in light and in dark apart, with the layers read in the order the compiler writes them (`base`, `hover`, `pressed`, `focus`, `current`, `open`, `expanded`, `checked`, `invalid`, `dark`, `darkHover`, `darkFocus`, `focusWithin`, `disabled`, the `when` rules, `tablet`, `md`, `sm`, `phone`).
- **The mark** is the [`focusWithin` ring of a block around it](#while-something-inside-has-focus), where no other control leans on that ring, or a shadow or a border that one focus layer writes whole: of `focus` (and in dark `focus` then `darkFocus`), the last that sets a key of that property counts, and only its own keys are read.
- **A shadow counts** when it has a blur, a spread above 0 or an offset, not in a fully transparent colour (a site shadow, `soft` and `strong` count).
- **A border counts** when that layer writes it as `border: { width, color }` or a side border, 1 px or more and not in a fully transparent colour; its own `borderWidth`, `borderColor` or `input.border` can empty it, but a `borderWidth` or `borderColor` with no `border` beside it is not counted.
- **What takes the mark away.** Any layer written after it, but the momentary `pressed`, that sets a key that writes the same property takes the mark: `surface` (which writes both), `border`, the side borders, `borderWidth`, `borderColor` and `input.border` for the border, `surface` and `shadow` for the shadow. An outline with only a colour or an offset does not bring a removed outline back; one with a `width` does.
- **The refusal** is at the key that fails, says "in the dark scheme" when that is where, and names the way out, for example "Its style.focus.outline removes the focus outline and leaves keyboard focus with no mark; give style.focus a shadow that draws or a whole border, border: { width, color }, or keep the outline." or "Its style.dark.shadow replaces the focus ring in the dark scheme, …; set the ring again in style.darkFocus, …".
- **Components and surfaces.** On a component use the same rule is applied to the merged part and the refusal is at the use (`parts.<id>.style.dark.shadow`). The rule runs on a surface too, and because a surface checks each operation, give `focus` the outline and its ring in one `setStyle`.
- **What is not checked.** The rule reads the document's structure, not what a person sees: a site colour or site shadow that is itself clear, an alpha just above 0, a focus value equal to the value at rest, a shadow hidden by a negative spread, and a `when` rule whatever its condition are not checked.

#### A ring that the block cuts off

A ring that the block itself cuts off is no mark either.

- **A shadow** is drawn outside the block, so `cut`, `mask`, `fade`, `edgeFade`, `clip: "circle"` and `clip: "blob"` in any layer but `pressed` and `disabled` can leave nothing of it (a circle hides it on a square block and leaves part of it on a wide or tall one, and is refused at every size), and the block is refused at that key, for example "Its style.base.cut cuts off the focus shadow, which is drawn outside the block, and the focus outline is removed, so keyboard focus has no mark; draw the focus mark with a border in style.focus, border: { width, color }, or remove cut."
- **A border** is drawn inside and still counts, but not beside a radial `mask` or a `blob`, which leave no edge, nor when it is only on the sides a fade ends at.
- This holds for a button, an icon, a linked block and a native checkbox or radio group.
- **Fields.** The control of any other field sits inside the box that is cut, where `cut`, `circle` and `blob` can leave it out with its ring, so its shadow is refused beside those three; a border on it counts beside a `cut`, and beside a `circle` unless the control is a switch or a drawn tick, which a circle can leave out whole.
- **Fields under a `mask` or a `fade`.** A `mask` or a `fade` over such a field can fade its control out, so a switch, a drawn tick and a drawn range have no mark beside either, shadow or border. A text control or a select loses a shadow beside a `mask` from the top or the bottom or a radial one, and beside `fade: "top"`, and a border beside a `mask` from the bottom or a radial one; a range that the browser draws loses its shadow beside those last two.
- **A range.** A border on a range that the browser draws shows nothing, so it is no mark. A shadow counts as one, but Safari does not draw it there: with `outline: "none"` and only a shadow, nothing shows the focus in Safari. Draw the range with `appearance: "none"`, and a shadow and a border both show, in Chrome and in Safari.
- **What keeps the ring.** `clip: "pill"` and `"arch"` cut what is inside a block alone, so its ring counts.
- **On a details**, the summary's ring is cut by the details' own `overflow` (but `visible`), `clampLines`, `pill`, `arch`, `cut`, `mask`, `fade` and `edgeFade`, unless its `padding` is at least as wide as the ring on every side the ring reaches, and for a `cut` as its size and the ring together (a blur or a named shadow asks for 1 px; a step or a percentage is taken as enough).
- A `circle`, a `blob` and a radial `mask` are refused whatever the padding: "…give the details a padding of 3 px or more on every side, in each layer that sets its padding, or remove overflow."
- Four things are limits, not refusals:
  - A block around the one in focus that clips it.
  - A `cut` near half the size of the block, which leaves little or none of a border (validation does not know the block's size, so keep a cut well under it).
  - An outline that is kept, which a cut or a mask hides too unless a negative `offset` draws it inside.
  - A ring in the colour of what is behind it.
- **A colour alone** recolours the browser's own ring on a link or a field, and the browser draws that ring by the colour scheme, so it is not the same shape in dark as in light; give a `width` for an outline that is the same in both.
- **Kinds with no `outline`.** A linked `image`, a `menu` and a text's linked runs draw their focus on another element than the node's own (the picture's wrapping link, the menu's links, the run's link), and a `video` has no `focus` layer for the rule to read, so they take no `outline`. A `details` takes it, on its summary, which is where its focus is drawn: see "The focus ring of a details" below, where the only mark is `style.focus.summary.shadow`.

#### The summary of a details

A `details` (an accordion item) takes three more things for its summary, so a kit can draw a trigger like shadcn's.

- **`props.summaryIcon`** is `{ name, size?, color?, turn? }`: an icon drawn after the summary's words .
  - **`name`** is one of core's built-in icons, or an Iconify `set:name`: any other bare name is refused with "Its summary icon is not an icon core or the site has." at `props.summaryIcon.name`, a badly formed `set:name` too, and a missing or non-text name is a wrong shape ("Its summaryIcon is not an icon name with an optional size, colour and turn." at `props.summaryIcon`).
  - Validation cannot see the files a site holds, so a `set:name` the site does not hold draws nothing, as on an icon block.
  - A `color` that names a colour style the site lacks is refused at `props.summaryIcon.color` with "Its summaryIcon uses a colour style \"<id>\" the site does not have.".
  - `size` 8 to 64 px, default the text's size; `color` any colour, default the text's own colour; `turn: true` turns it 180° while the item is open, over `markerMs`, and at once when that is unset.
  - It is a node of the summary, so a screen reader reads the words alone, and it takes the place of the native marker (set `marker: "none"` beside it for the drawn markers not to show too).
- **`style.<layer>.summary`** is `{ padding?, radius?, bg?, color?, underline?, shadow?, gap?, transition? }`, each in the form of its own decl (a `transition` takes no `opening`) and at least one, written on the `<summary>`: in `base`, `open`, `dark`, `tablet`, `md`, `sm`, `phone` and a `when` rule it follows the item's own state, and in `hover` and `focus` it follows the summary's, so `hover.summary.underline` underlines while the pointer is on the summary and not while it is on the answer (the other keys of `hover` keep the whole item). Each layer writes its `summary` rule right after that layer's own rule, in the order of the layers.
- **`summary.gap`** is the room between the words and the icon or drawn marker (the forms of a container's `gap`; without it `.5em`): it needs a row to space, so it is refused beside the native marker or `marker: "none"` with no `summaryIcon` ("Its style.base.summary.gap has no row to space: a summary with the native marker or none is not a row. Give the details a summaryIcon or a drawn marker (plus, chevron or chevron-end), or remove gap.", at `style.<layer>.summary.gap`).
- **`summary.transition`** is a node's `transition` written on the summary, so its colours and ring fade (`what: "colour"` for the colours alone, `"paint"` or `"all"` for the ring too; an underline appears at once, as a browser draws a text decoration, and only its colour follows a colour that fades). A `what` of `transform`, `opacity` or `size` plays nothing on a summary, so it is refused at `style.<layer>.summary.transition.what` ("... plays nothing: a summary has no transform, opacity or size to change. Use \"colour\" for its colours, or \"paint\" or \"all\" for its colours and its ring."). It stops under `prefers-reduced-motion` as a node's does, and leaves the icon's turn (`markerMs`) and the fold's own transition alone.
- **Where the icon stands.** A summary with a `summaryIcon` puts the icon on the first line: the icon is start-aligned and moved down by half the line's height less its own, so a one-line question looks as it did and a wrapped one keeps the icon beside its first line (a browser with no `lh` unit keeps it centred; an icon taller than a line sits at the top of the row; a drawn marker beside the icon keeps the row centred, also on a question that wraps). The icon's turn eases on `smooth`, `cubic-bezier(0.4,0,0.2,1)`; the older drawn markers keep the browser's curve.
- **In the dark scheme.** `darkHover` and `darkFocus` take no `summary`, so a `style.dark.summary.<k>` is refused when `style.hover.summary`, `style.focus.summary` or `style.open.summary` sets the same key (the first of them in write order is named): the dark layer is written after the state layers, so in the dark scheme it would hide the state's value ; the sentence is "Its style.dark.summary.color hides the style.hover.summary.color in the dark scheme: the dark layer is written after the state layers, and a summary has no dark state layer; remove one of the two (a site colour in style.hover.summary already has its dark value).", at `style.dark.summary.color`; the parenthesis is for `bg` and `color`).
- A different key in dark, `base` against `dark` and a `when` rule are not part of it, and a `dark.summary.shadow` that takes the focus ring is refused by the ring's own sentence below, once.
- **`style.<layer>.markerColor`** is the colour of the drawn marker (`plus`, `chevron`, `chevron-end`) and of the browser's own, and is refused where the details draws no marker: beside `marker: "none"` (an icon has its own `color`), and beside a `summaryIcon` with the native marker, which the icon takes the place of ("Its markerColor has no marker to paint, since its summary icon takes the place of the native marker: give the icon a color, choose a drawn marker (plus, chevron or chevron-end), or remove markerColor."). The custom property that carries the colour inherits, so a details inside the item takes it unless it sets its own `markerColor` in its base layer.
- A component use is held to every rule of this part on what it composes (an override's props and style, a look's patch), at the use.
- A details that sets none of these compiles as before.
- **With `opening`.** A `transition` with `opening` still slides the content: a details' opening writes no starting rule, so none of these is restated, and `openingPlan` leaves `summary` out of what a starting rule restates (it is another element's rule) and takes `markerColor` as any other key.
- **With a loop.** A loop on a details (`pulse` or `spin`) moves the item's own box and does not touch the summary's `bg`; a `shimmer`, which paints letters, is refused on a details whatever its summary sets, and a `summary.bg` is named among the keys that shimmer would fight.

#### A fill inside the border

A `bgClip` decl, `"padding"` (the only value), writes `background-clip:padding-box`: a fill (`bg`, `gradient`, `bgImage`) is painted inside the border and not under it, so a border with an alpha lets the page show through the border instead of the fill, as shadcn's outline and secondary buttons in the Nova and Rhea styles do.

- It is a paint decl, accepted on every kind that takes `bg` and in every layer that takes paint, including `darkHover`, `darkFocus`, `focusWithin` and `disabled`, in a component's parts and looks, and on a surface as on a site.
- A field's `input` and a details' `summary`, which take a `bg` of their own, refuse it at the decl. Beside a `textFill` it clips the block's fill and not the letters' gradient. Any value but `"padding"` is refused at its own path with `Its style.base.bgClip has a value that is not allowed; it takes one of padding, for example "padding".`.
- A document without it compiles as before. It is refused beside a `shimmer`, like the other background keys.

#### Drop caps and hanging quotes

A text takes `dropCap: { lines: 2 to 6, color?, font? }`, a first letter as tall as that many lines, and `hangQuotes: true`, which moves an opening quote mark (`“ ‘ " ' « ‹ „ ‚ 「 『`) out of the edge. Both go in `base`, the width layers and `dark`; `"none"` and `false` take them back. The word stays whole for a screen reader and in the Markdown copy. A drop cap is refused on a `span` or a `code` text and beside `clampLines`, `fitWidth` or a motion that splits the words; Persian and Arabic letters join, so a text that starts with one has no drop cap, and `culm check` says so. Firefox has no such property and gets a float in its place, a few px off at the top. `hangQuotes` is refused with `textAlign` `center` or `end`, beside a `dropCap`, and where the words come from a live row or a site value. A mark at the end of a line does not hang.

#### Letters painted with a gradient

A `textFill` (`{ from, to, angle, fromAlpha?, toAlpha? }`, on a `text` or a `button`) paints the letters with a gradient that runs across the block. It paints when the base layer sets one; any other layer may then change it.

- **With a fill of its own.** A block with a fill of its own (`bg`, `gradient` or `bgImage`, on any layer) keeps that fill, drawn in its box under the letters as it is without the `textFill`: to the border's outer edge, or inside the border beside `bgClip: "padding"`. An icon of such a button, and a line in the text's colour, take the block's `color`.
- **Where a browser cannot draw both** (Firefox clips every layer of a background as it clips the last one), the fill is kept and the letters are plain: in the `color` the block sets, else in the gradient's `from` colour (`to` where `from` is clear), and each layer that changes the `textFill` or the `color` changes them. So a `color` set beside a fill has to read on it; `culm check` runs in Chrome and judges the gradient.
- Under forced colours the letters are plain as well. A block with no fill shows its `color` where a background cannot be clipped to text.
- **With motion.** A `motion` on the `letters`, `words` or `lines` of a text with a `textFill` shows the same one gradient across the whole text: the timeline host gives each piece of the split its own part of the gradient, so the letters are drawn before, during and after the motion, over several lines, and follow a `textFill` that a hover or a scheme changes. With scripts off or under reduced motion nothing is split and the block paints its letters itself.
- A run's own `bg` still covers the gradient under it, so its words are not seen: leave it out of a text with a `textFill`.
- The contrast check judges the letters against the block's own fill where it has one.

#### The focus ring of a details

A details' `focus` layer draws on its summary: a keyboard-focused summary matches `:focus-visible`, and the item's other keys of `focus` apply while the summary has focus. The only focus mark of a details is `style.focus.summary.shadow` (a shadow that draws, as above); a shadow, a border or a surface on the details itself is not a mark, since it does not draw where focus is, and it does not take the mark either.

- **The refusal.** Removing the outline (`style.focus.outline: "none"`) is refused unless that shadow draws, with "Its style.focus.outline removes the focus outline and leaves keyboard focus with no mark; give style.focus.summary a shadow that draws, or keep the outline." (With "in the dark scheme" before the semicolon when it is `style.darkFocus.outline`), or, when only the details itself has a ring, "…no mark; a shadow or a border on the details itself is not a mark, so the ring must be on the summary: give style.focus.summary a shadow that draws, or keep the outline.".
- A `focus.summary.shadow` that draws nothing is refused at its own path with "Its style.focus.summary.shadow draws no focus ring, and the focus outline is removed; give style.focus.summary a shadow that draws, or keep the outline.".
- A later layer's `summary.shadow` that replaces the ring is refused at that key, saying where it does (`when open`, `in the dark scheme`, `on a tablet`, `on a phone`, or `in a state a `when` rule sets`) and that the ring is `style.focus.summary.shadow`.
- The rule runs on the merged style, on a component use and on a surface, as it does for a button.

#### The size of a button's icon

A `button` takes an `iconSize` decl, px from 4 to 128 (`style.base.iconSize: 16`), in `base`, a state, `dark` or a width layer (`darkHover` and `darkFocus` paint only and refuse it): the width and height of its icon, which is `1em` without it. A change of size on hover snaps, as the icon has no transition of its own.

- **Refused.** A button with no `props.icon` is refused at `<path>.iconSize`, an override, a look or a set value that leaves it so included (`Its iconSize sizes the button's icon, and it has none: set props.icon, or remove iconSize.`).
- **How it is written.** A button that sets it in any layer marks its icon with the class `s-bi`, and one rule (`.<class>>.s-bi{width:var(--s-bi,1em);height:var(--s-bi,1em)}`) reads the value the layers write, so a layer that sets none keeps the icon at `1em`. A button with no `iconSize` is written as before.
- **The room beside it.** The space between the icon and the label already follows the node's `gap`: a button whose base layer sets a `gap` draws its icon with no margin of its own, so the gap is the whole space (`gap: 8` with `iconSize: 16` is shadcn's `gap-2` beside a `size-4` icon), and a button with no base `gap` keeps the icon's `0.5em` margin.
- The decl belongs to a button alone (another kind is refused with `Its style.base.iconSize does not apply to <kind>.`), and a surface takes it as a site does. The text `describeSurface` writes does not teach it.

#### Code among words

A run of a `text` takes `code: true`, for code among words (`{ "text": "doc.merge()", "code": true }`): it is a `<code>` in the page, with a monospace face, a faint ground and a little room at each side, all of which the run's own `style` may replace, and a code span in the Markdown twin. A run with a `link` holds the `<code>` inside its `<a>`. In JSX and HTML it is written `<code>`. It is refused in a code text, whose runs are all code, and on a run of maths.

#### Code with colours

A code text takes `language`, and the build colours its words: `{ "kind": "text", "props": { "level": "code", "language": "ts" }, "text": "const n = 12 // hi" }`.

- **The languages** are `js` (`ts`, `jsx`, `tsx`), `json` (`jsonc`), `html` (`xml`, `svg`), `css`, `scss`, `sh` (`bash`, `shell`, `zsh`), `py` (`python`), `go`, `rust` (`rs`), `java`, `kotlin`, `swift`, `c`, `cpp`, `csharp`, `glsl`, `wgsl`, `php`, `ruby`, `sql`, `graphql`, `yaml` (`yml`), `toml`, `hcl`, `dockerfile`, `http`, `md` (`markdown`) and `diff`.
- **In the page.** It needs no script: the page holds a `span` for each coloured piece, which counts as an element, and `<code class="language-ts">`.
- **The colours.** Comments, strings, keywords, numbers and names each have a colour for a light and a dark scheme that has 4.5:1 on the ground of the block. On a ground where no set has it, or a picture or gradient, the words keep the colour of the text.
- **Your own colours.** `styles.code` gives the site's own, a part at a time, in any colour form: `"code": { "comment": "muted", "keyword": { "style": "leaf" } }`; its contrast is yours to keep. `setSiteStyles` sets it, and `null` removes it.
- The colours are drawn by patterns, not by a parser, so a rare form (a regular expression with a quote in it) may be coloured wrong; no letter is ever lost.
- A runtime surface takes `language` and draws the code plain.
- Refused: a language that is not known, a `language` on a text that is no code, and one beside runs with colours of their own.

#### The button of the open page

A `button` takes `props.current`, a switch, as a `text` does: it writes `aria-current="page"` on the button (its link or its `<button>`, in a live page and in edit), so a screen reader hears which one is the open page, and the button's `current` layer, which a button already had, dresses it (`.c1:where([aria-current="page"])`, written after `hover`, `pressed` and `focus`).

- **Refused.** It is a plain true or false, set by the author for the one the page is on; any other value is refused at `props.current`. It is refused as well on a tab (`tabs: "tab"`, whose `aria-selected` is its state; the tab's `current` layer shows while its panel is open) and on a button whose click is `{ filter }` or `{ scheme }` (whose `aria-pressed` is its state), at `props.current`, with a sentence that says to remove it; so is a use or a variant that sets it on a component part (at `parts.<part>.props.current` of the use, `variants.<n>.patch.<part>.props.current` of the component).
- A button in a repeated row whose link is the open page still gets the attribute by itself, and so does a button in the site's header.
- A header with a menu, or with two linked buttons or more, gets the skip link.
- A button without `current` is written as before.

#### A button that is on or off

A `button` takes `props.pressed`, a switch, for a button that is on or off: "Acknowledge" on an alert, a filter that stays on, an item that is ticked. It writes `aria-pressed="true"` or `"false"`, and with no `pressed` nothing is written. While it is true the button's `current` layer dresses it; the style layer named `pressed` is another thing, the look while the pointer holds the button down. What keeps it true:

- **A click that sets or toggles a state.** The button is pressed while the state has the value it sets, or while the state it toggles is on (the first such action of its click counts). The page starts at what the state's `initial` says, whatever `pressed` says. A toggle without `pressed` is a disclosure: it says `aria-expanded`, and Escape turns the state off. With `pressed` it says `aria-pressed` alone, and Escape leaves the state as it is, unless another toggle of the same state has no `pressed`.
- **A click that sets a site value to a fixed word**, and no state: `{ "value": "status", "to": "late" }`. The button is pressed while the value is that word, also after a `clear`, a reply that stores it, or a visit that kept it (a kept value is read by a script, so the page first paints the `initial`).
  - **Two or more buttons side by side** that each set one text or boolean value to a different word are its choices, as those of a state are, and say so with nothing written: `"true"` on the one the value has, `"false"` on the others.
  - Such a page loads the states script.
  - **Nothing is said**, without `pressed`, of a lone button, of number values (Back and Next), of a click that also goes somewhere, opens something or sets a state, of buttons the value itself hides, of buttons that each open a panel when none is open at first, or in a row of a live list, where `pressed` beside such a click is refused.
  - A button with `pressed`, or with `current`, keeps its own answer.
- **A row**, with `bind: { "pressed": { "from": "item", "field": "<field>" } }` on a field that is true or false (any other type is refused at `bind.pressed`; in a live list the page judges it for each row). It is refused beside a click that sets or toggles a state or sets a site value to a fixed word, since that decides. A row with no value there is not pressed.
- **You**, or on a surface a patch, in any other case.

It is refused at `props.pressed`, or `bind.pressed`, with a sentence that says what to remove: on a link, on a tab, on a button that opens a popover or a dialog, beside `current: true`, and on a `{ filter }` or `{ scheme }` button, which each say their own state.

#### Which button sends a form

A `button` takes `props.type`, `"button"` or `"submit"`.

- **`"button"`** keeps a button in a form from submitting it: a button with no link and no click action inside a form (at any depth) is written `type="submit"` and presses the form, and with `type: "button"` it is written `type="button"`, so a click does nothing by itself and no script is added. It is for a form that holds more than one button, such as a search box with a clear or options button beside the real submit button. `"button"` changes nothing on a button outside a form, or on one with a link, a command, a tab or a click action, none of which submits (a `close` button in a form submits it only with `type: "submit"`: see "A button that closes a dialog" above); a button with no `type` is written as before.
- **`"submit"`** is for a button in a form that closes a dialog and also submits it (see "A button that closes a dialog" above), and is refused on a button outside a form or with a link, a tab, a click action or a command other than close; any other value (`"reset"`, a switch) is refused at `props.type` with `Its type is not one of the choices.`
- A button that sets `"button"` loses core's submit look (`:where(form button[type=submit])`), so style it like any other button.
- **On a surface** a form with an action needs one button that presses it, and a `type: "button"` button is not that button (the `surface.submit` rule below); the surface takes the prop as a site does.

#### Tables

A `table` takes `header: true` (its first row is the table's head, a `thead` whose cells name their columns), `rowHeader: true` (the first cell of each row names the row) and `caption`, up to 200 characters, the table's own name drawn above it. A `box` or `column` takes `as`: `section`, `article`, `aside`, `figure`, `figcaption` or `blockquote`, so a picture and the words under it, or a quote, are marked as what they are.

#### Linked blocks

A `row`, `column` or `box` takes `props.link`, a link as a button's: `{ "page": "/about" }`, `{ "url": "https://…" }`, `{ "email": "name@example.org" }` or `{ "file": "<file id>" }`, and the block is one link: an `<a href>` with the block's own class, its layout and style unchanged.

- **The address and the name.** The link's address is resolved as a button's is (a link to a page that is off or a file that is not there leaves a plain `<div>`, as an icon's does), a mail address follows the page's setting for hiding addresses, and the block is not given a name: the words in it name it.
- **How it looks.** The compiler writes `color:inherit;text-decoration:none` on it (and `display:block` on a box) before its own style, so it looks as the `<div>` did, and the pointer is the browser's own on a link.
- **Focus.** Because the block is focusable, and only then, it takes the `focus` layer (`:where(:focus-visible)`) and `darkFocus`, and the `outline` decl in them, as a button does, under the same focus-mark rule (`style.focus.outline: "none"` needs a shadow that draws or a whole border written by a focus layer, and a `focusWithin` shadow or border written after it takes the ring); without a `link` a row, column or box still refuses `focus`, `darkFocus` and `outline` with "Its style.focus does not apply to <kind> unless it has a link or scrolls." A component use is held to it too: an override or a look that styles `focus` on a part must give the part a link, or the part must have one.
- **What it cannot hold.** A block that is a link holds no link or control of its own, since a link inside a link is invalid HTML and cannot be reached or announced on its own: A `button`, `field`, `form`, `details`, `menu`, `embed`, `island`, a `video` (its controls are on unless `controls: false`), an `icon` or `image` with a `link`, a `text` with a linked run (or a run whose address a live or repeated row fills), a block with a `press` motion (the compiler gives it `tabindex="0"`, so it would be a second tab stop inside the link), and another row, column or box with a `link` are refused, at the outer block's `props.link`, however deep, with the first one named ("Its link makes the block one link, which cannot hold a button (\"buy\"): …").
- **With a hover motion.** A block inside the link may carry a `hover` motion (a card whose picture zooms): the compiler gives it no `tabindex`, so the card is one tab stop, and the motion plays under the pointer and when the link has keyboard focus. That is the pointer over the picture alone: to play it from anywhere on the card, put the motion on the link block and name the picture in its `target`, `{ "id": "photo" }` ([motion.md](motion.md#a-card-whose-picture-zooms)) (the rule is written against the link's `:focus-visible`). A hover motion that runs on the motion script (`host`, a tier 2 effect, a stagger, or steps on more than one target) cannot play from the link's focus and is refused at `props.link` by validation (`validateSite`), with the effect's tier read from the registry.
- **What it can hold.** A plain `text`, `icon`, `image`, `divider`, `shape` and plain blocks are held without trouble.
- **What it cannot be.** The block cannot also be a `section`, `article`, `aside`, `nav` or `breadcrumb` (`props.as` other than `div`, refused at `props.as`), cannot be a popover or dialog (`props.layer`, refused at `props.layer`), and cannot be the direct child of a `list`, where it is drawn as the item (refused at `props.link`: put it inside the item).
- **In a component.** All of it is judged on what a component use composes: the master, looks, `set` and overrides, with the refusal at the use (`parts.<id>.props.link`), and a component that nothing uses is judged where it is used.
- **In the Markdown copy.** The twin (`.md`) of a linked block is one Markdown link holding the block's words on one line, as an inline link's.
- **A link from data.** `bind.link` takes the address from a field, so a card in a list from data links to its own page (`"bind": { "link": { "from": "item", "field": "page" } }`, with the card inside the item); a row whose field is empty or is no address leaves a plain block, and what the block cannot be or hold is then refused at `bind.link`. An `image` takes `bind.link` too.
- `link` has no `download` or `rel`, and is not read by the `unnamed-link` check. A block with no `link` compiles byte for byte as before.

## Menus and layers that open on hover

#### Moving with the arrow keys

A `row`, `column`, `box` or `list` takes `props.keys: "arrows"` (its only value): with focus on one of its buttons or links, ArrowDown and ArrowRight move focus to the next, ArrowUp and ArrowLeft to the one before, Home to the first and End to the last, and the ends wrap, so a menu, a toolbar, a toggle group or a row of menu openers moves with the keyboard as a person expects.

- **Both axes.** It works on a column and a row alike (both axes always move) and on a row that wraps; in a right-to-left page ArrowLeft and ArrowRight swap (by the container's computed `direction`, as a tab list's do).
- **What is an item.** Its items are the buttons and links inside it at any depth that belong to it: an item inside a nested `keys` container belongs to that one, and a field, a tick, a select, a text area, an embed and a tab never are, so with focus in a field the arrow keys stay the browser's (the caret, the select's own list) and a tab list inside keeps its own keys. A row, column or box with a `link` is a link, so it is an item, and so is a button with `current`; a linked block that also takes `keys` is a container of its own, which holds no item, so the container around it passes over it.
- **What is passed over.** An item that is not drawn (hidden by a state or by `hide`, in a closed popover or a closed `details`) or that the page marks inactive (`disabled` or `aria-disabled="true"`) is skipped.
- **Which keys it takes.** With Alt, Ctrl, Meta or Shift held the key is the browser's, and a key is held back from the browser (so the page does not scroll under a moving menu) only when the container took it: a key the container does not use, or one pressed in a field, keeps its meaning.
- **From the button that opened the layer.** When the container is a popover layer, or inside one, ArrowDown on the button that opened that layer, while it is open, moves focus to the first item and ArrowUp to the last; an arrow never opens a closed layer from a button that is no item (Enter, Space and a click do).
- **Submenus.** On an item that opens a layer with `keys`, ArrowRight (ArrowLeft in a right-to-left page) opens that layer when it is closed and goes to its first item, and in a layer opened from another open one the opposite arrow closes it and goes back to the item that opened it; ArrowDown and ArrowUp pass that item by. In a container laid out as a row, such as a menubar, the side arrows move between the items, so ArrowDown opens the menu and enters it; inside that menu a side arrow with no submenu to open or leave closes it and opens the menu of the next button.
- **The mouse.** In an open layer with `keys` the pointer moves the focus too: a mouse that moves onto an item that can take focus focuses it, without scrolling and without the focus ring, so the focused and the hovered row are one (`style.hover` dresses it), and leaving the menu leaves the focus where it was. It does so never by touch, outside an open layer, while a field has the focus, or when only the page moves under a resting mouse; after an arrow key the focus goes on from the hovered row, which keeps its hover look while the mouse rests on it. An arrow key always draws the focus ring.
- **Tab** goes into an open layer too, which the browser puts right after its opener, and Tab on an item closes the open menus and goes on from the button that opened the outermost, unless the layer holds something else to reach.
- **With nothing in focus.** While an auto popover with such a container is open and nothing in particular has the focus (the body has it, or a `main` or dialog around the popover), as after a mouse in Safari, which focuses no clicked button, ArrowDown goes to its first item and ArrowUp to its last, in the innermost open one; the page does not scroll by those two keys then, and does as ever when none is open. A `popover-manual` layer, the only kind that may open on load, takes no key until one of its items or its opener has the focus.
- **An Escape** that closes such a layer and would leave the focus nowhere gives it to the button that was pressed to open the layer, or to another of its openers when that one is hidden by then, and the page does not scroll to it (a browser does so for the outermost layer only).
- **What it does not do.** Apart from opening and closing a submenu, `keys` only moves focus: it clicks nothing and changes no state (a button with a trigger is passed over, and Enter on it still runs the trigger), it writes no `tabindex` (every item stays in the Tab order, so with no script Tab reaches each one) and it writes no `role` and no ARIA attribute, because a menu role without the whole menu pattern is worse than none, and a navigation menu, a toggle group and a list of choices are not all menus: a screen reader keeps its own keys.
- **In the page.** It is written as `data-keys` on the container, and a page with such a container, and only that page, adds about 3.9 kB to its base script (the one script a live page holds when it has no state); a page with none compiles byte for byte as before.
- **It is refused** on a tab list (`tabs: "list"`, which already moves with the arrow keys) at `props.keys`, and on a kind that is no row, column, box or list as a setting that kind does not have; a container with no item, or one, is accepted and does nothing.
- The editor draws the attribute and runs no script, so a key does nothing there.
- **Not built**: roles, a typeahead (a letter that jumps to an item), and a disabled menu item that the arrow keys stop at (a button with `disabled` is passed over; a button that sets a command with `opens` may carry a click trigger that sets a state or goes to a page, but no `open` or `close` action, and no link unless its command is `close`).
- A surface does not run the base script, so it refuses `keys` (`surface.trigger`, [app/surfaces.md](app/surfaces.md)).

#### A key that presses a button

A `button` takes `props.shortcut`: with `"mod+b"`, Ctrl and B (Cmd and B on a Mac) press the button from anywhere on the page, so the key does what a click on it does: it opens a sidebar, changes a state, sends a form or follows a link.

- **The keys** are `mod+` and one of `b`, `d`, `e`, `f`, `g`, `i`, `j`, `k`, `o`, `p`, `s` and `u`. The other letters are refused: the browser or the system keeps them (a new tab, reload, the address), or a text field needs them (copy, paste, undo). `mod+f` and `mod+p` take the place of the browser's find and print.
- **Which button.** The first one with that key that shows and is not disabled, so a button for a phone and one for a desktop may share a key. With a modal dialog open, only a button inside the one on top. While a button with the key shows, the browser's own action for it stays away, also where the button cannot be pressed.
- **Where it does nothing.** In a place where text is edited with its own bold and italic, and when a script of the page has used the key already.
- **Screen readers** are told the keys by `aria-keyshortcuts`. Nothing shows them to others: say them in the label, a tip or a `kbd` run.
- With scripts off the key does nothing and the button works as before. A surface does not run the base script, so it refuses `shortcut` (`surface.trigger`, [app/surfaces.md](app/surfaces.md)).

#### Layers that open on hover

A layer can open on hover: a `button` whose command shows a popover (`toggle-popover` or `show-popover`, on a `popover-auto` or a `popover-manual` layer) takes `props.openOn: "hover"` (its only value) and then also opens the layer when a mouse rests on it for 150 ms or the keyboard focus comes to it. The layer stays open while the mouse is on the button, on the layer or on one opened from it, while it moves from one towards the other, and while the keyboard focus is on the button or in the layer; 300 ms after that it closes.

- **Closing.** Escape closes it at once, only it, and moves no focus that is not inside it. A click on the button keeps a `popover-auto` layer open until Escape, a click outside or, with `toggle-popover`, the next click.
- **A tooltip.** A `popover-manual` layer, which the browser never closes by itself, is for a tooltip: however it was opened (a rest, a click, a tap, the focus), it closes when the mouse or the focus leaves it, at a press elsewhere and at Escape, so a tooltip on a button that does something does not stay behind. Escape closes the innermost first: a submenu before its menu, and a state open round the focus inside the layer before the layer.
- **On touch** only the tap opens it, and with scripts off the click does.
- **One at a time.** One such layer is open at a time, beside those it was opened from, and an auto one does not open while that would close a layer a click opened.
- **Submenus.** An opener inside a menu (a layer with `keys`) opens its submenu for the mouse, a click and the side arrow, not for the focus alone; that submenu follows the mouse after a click too, and gives a focus inside it back to its item.
- **The two delays** are fixed: they are the ones a visitor expects of a menu and a tooltip, and a page where each layer answers differently is harder to use.
- **Screen readers.** A layer that holds words and pictures only (a tooltip) is also named by `aria-describedby` on the button, so a screen reader says its words with the button; one with a link or a control is not, since a description flattens it: there the button says that it is expanded or collapsed, as every popover's does. No role is written.
- **A disabled button** opens nothing, so a tooltip cannot say why it is off; put those words beside it.
- A layer that Escape closed opens again when the visitor comes back to the window and the browser gives its button the focus again.
- **A link or a submit.** A button with a `link`, or one of `type: "submit"`, takes `opens` and `openOn` and no `command`: a hover card on a link, a tooltip on a submit. The mouse and the keyboard focus open its layer as above, and its click stays its own: the link goes to its page, the form is sent. A finger, and a visitor with scripts off, never see such a layer, so it must not hold the only copy of anything.
- Such a button is written with `data-hover="<the layer's id>"`.
- **Refused.** Anywhere else it is refused at `props.openOn` (`Its openOn opens a popover, and this button has none to open: give it opens and the command toggle-popover or show-popover, or give it a link beside its opens, or remove openOn.`), and on a surface under `surface.overlay`, as `opens` and `command` are.
- **In the page.** A button with a `command` is written with `data-hover`, and a page with a button of either kind, and only that page, adds 3,416 bytes to its base script.
- **With `opening`.** A layer with `transition.opening` closes as it does after a click: it counts as closed the moment it starts to, so the mouse on a fading layer does not hold it, and a new visit to the button opens it again.

## Shapes and placement

#### Drawn in the text colour

A `shape`'s `fill` and its `stroke.color` take `"currentColor"`: the text colour of the element around the shape, so a chevron in a button turns with the button's own hover colour. It compiles to `fill:currentColor` and `stroke:currentColor` and names no site colour. Nothing else takes it: a mark's own `fill` and `stroke` and a gradient's colours are refused at their path (`props.marks`, `props.fill`) with a sentence that says only the shape's own fill and stroke follow the text colour, and a chart series colour and a diagram node's `fill` are refused at `props.geometry` as a colour that is not allowed. A drawn mark that names no paint takes the shape's own, `"currentColor"` included; a `label` mark's words stay ink unless it names a fill. A shape has no `hover` or `focus` layer of its own. A surface takes it as a site does.

#### Stroke caps, joins and non-scaling strokes

A `shape`'s `stroke` (and a scene mark's `stroke`) takes three optional allowlisted keys: `cap` (`"butt"`, `"round"` or `"square"`, writing `stroke-linecap`), `join` (`"miter"`, `"round"` or `"bevel"`, writing `stroke-linejoin`) and `vectorEffect` (`"none"` or `"non-scaling-stroke"`, writing `vector-effect` directly on each painted geometry element since SVG does not inherit `vector-effect`). In a `layer` group a part with no `vectorEffect` of its own inherits the group's and can override it (including to `"none"`); in `union` and `subtract` groups the outer group's stroke rules, except for a scene mark, which keeps a stroke and a `vectorEffect` of its own, while `subtract` mask cutters stay unstroked with no `vector-effect`; scene `label` text stays `stroke:none` with no `vector-effect`. A `draw` motion targeting a path with effective `vectorEffect: "non-scaling-stroke"` (including inherited group values) is refused at `motion.steps.<i>.target` — remove `vectorEffect` or set it to `"none"` for `draw` (`along`, non-`draw` motions, dashes, groups and marks all support `"non-scaling-stroke"`). Omitting these keys writes nothing for them, preserving existing SVG output byte-for-byte. Any other value or unknown stroke key is refused at `props.stroke` (or `props.marks` on a mark) and by the authoring JSON Schema. A surface takes them as a site does.

#### Links to a part of a page

A link to a part of a page is `{ "url": "#signing" }` on the page itself and `{ "url": "/guide#signing" }` from another page, where `signing` is the id of a block. Culm writes the id on the page that holds the block (as `w-signing`, and the link with it), also when only another page links there. For an address people can read, a heading (`h1` to `h6`) takes `props.anchor`: `"anchor": "old-history"` is written as it stands, so the heading is `/guide#old-history`. An anchor is 1 to 64 lower-case letters, digits and single dashes, of any script, written without vowel points and joiners; a link to it may have them, or be percent-encoded; one page has each only once, and two pages may have the same. `culm build`, `culm check` and a write reply name a link whose page has no such block or anchor. `#top`, a filter (`#tag=living`) and `#culm-consent` are not parts of a page.

#### Right-to-left pages

What a right-to-left page turns around, so that one design serves both directions:

| Turned around                                                                      | Kept as written                                                                                                                                                     |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `padding`, `margin`, `radius`, the sides and widths of a `border`                  | `left` and `right` of an `inset` and a `fade`                                                                                                                       |
| `move`, and a motion's `xPx` and `xPercent`                                        | the same on a block with an `inset` left or right (one of them, in any layer), or with `physical: true` (on the `move`, or on the motion), and a `pointer-x` motion |
| the angle of a `gradient` and a `textFill`, and where a round gradient sits (`at`) | `rotate`, `skew`, `flip`, `origin`, `follow`, a motion's `rotateDeg`                                                                                                |
| the `x` of a `shadow` and a `textShadow`                                           | a shadow style of the site (`{ "style": ... }`), one value for every page                                                                                           |
| the `edge` of a `mask`, the corners of a `cut`, a pattern's `fade` and `density`   | a pattern's `drift`, a picture, the drawing of any shape but a chart                                                                                                |
| a chart (its first value, its numbers and its legend)                              | a chart with a `dir`                                                                                                                                                |

`start` and `end` (`align`, `place`, `anchor`, `placement.from`) follow the reading direction. So do the `start` and `end` of an `inset` and a `fade`: use them, not `left` and `right`, for a block held to the side where reading starts or ends. A `move` beside them is turned around, unless another layer of the block has `left` or `right`. Keep to one pair in all layers of a block: on a right-to-left page a phone layer's `left` does not replace the `start` of its base, which is the right side there.

A `row`, `column`, `grid` or `box` may set `props.dir` (`"ltr"` or `"rtl"`) to override the page's or an outer container's reading direction for that subtree—for example, to keep chart labels aligned left-to-right on a right-to-left page—while leaving siblings unchanged and keeping compiled HTML and CSS identical when omitted. Setting `props.dir` writes the HTML `dir` attribute on that container; nested containers inherit it unless they override it again, CSS logical sides (`align`, `justify`, `place`, `textAlign`, `float`, `placement.from`, `divide`) follow it, and compiled direction-dependent rules (`inset` `start`/`end`, `fade`, `edgeFade`, mirrored box, transform and pattern rules, list markers, select arrows, language menus and sideways motion) resolve against the effective container direction. `text` and `chart` keep their own defaults: `text`'s `props.dir` still accepts `"auto"`, `"ltr"` or `"rtl"`, and a `chart`'s `geometry.dir` still overrides the surrounding direction when set and otherwise follows the effective reading direction. Other containers refuse `props.dir`, and any value other than `"ltr"` or `"rtl"` is refused at `props.dir`. A surface accepts `props.dir` on `row`, `column`, `grid` and `box` as a site does, while `text`'s `props.dir` stays refused under `surface.dir`.

#### Placed from the end edge

A block placed `front` or `behind` takes `placement.from`: `"start"` (the default) or `"end"`, in the base, `tablet` and `phone` layers. `x` counts from that edge, in the reading direction: `from: "end"` writes `inset-inline-end:<x>px` in place of `inset-inline-start:<x>px`, so a chevron placed behind a button's label with `{ mode: "behind", x: 12, from: "end" }` sits 12 px from the button's end edge, at the right on a left-to-right page and at the left on a right-to-left one.

- A layer that changes the edge writes the new one and clears the old one, and a layer that stops floating clears an end edge too.
- `from` follows the layer above like `x` and `y` do, so a layer that sets `mode: "normal"` under a placement from the end must say `from: "start"`.
- **Refused.** A bad value is refused at `placement.from` (`placement.tablet.from`, `placement.phone.from`) with "Its placement.from is not \"start\" or \"end\"; use \"end\" to place it from the end edge, or leave it out for the start.". An end edge on a layer that is not `front` or `behind` is refused with "Its placement.from places it from the end edge, but its mode is not front or behind; set mode to front or behind, or set from to \"start\"." That one is at `placement` or `placement.<layer>` where the layer inherits the edge from above.
- A surface takes it as a site does.

## State and width layers

#### Hover and focus in the dark scheme

`darkHover` and `darkFocus` are two more style layers, for a property that `dark` sets and a hover or a focus must still change. The `dark` layer is written after `hover` and `focus` at the same weight, so in dark a hover or focus change of a property `dark` sets never shows.

- **Which kinds take them.** `darkHover` is accepted on every kind; `darkFocus` on the kinds that take `focus` (a `button`, an `icon`, a `field`, a `details`, and a `row`, `column` or `box` with a `link`), and any other kind refuses it with "Its style.darkFocus does not apply to <kind>."
- **Both take paint only**: `bg`, `bgImage`, `bgClip`, the borders, `radius`, `shadow`, `gradient`, `blur`, `surface`, `color`, `underlineColor`, `textShadow`, a details' `markerColor` and a text field's `placeholder` (each where the kind's `hover` or `focus` takes it), and `darkFocus` also `outline`; a details' `summary` is refused in both. Any other key is refused at its own path with "a dark layer of a state changes paint only; set it in style.hover, which applies in dark too": a transform, a clamp, an overflow, a snap, a size or an opacity is set in `hover` or `focus`, which apply in dark too.
- **They are written** after `dark`, `darkHover` then `darkFocus`, under both dark paths (the `prefers-color-scheme: dark` rule of a site that follows the system, and the saved-scheme selector), with the state selector their light layers use (`:where(:hover)`; `:where(:focus-visible)`, and `:where(:focus-within)` on a field's label), so a focus change wins over a hover change in dark as it does in light.
- A colour inside takes the dark palette, as in `dark`. A field writes them on its label and its control as it writes `hover` and `focus`. The layers that were already there keep their order, so a document that uses neither compiles as before.

#### While its layer is open

`expanded` is a style layer of a `button` that opens a layer (`props.opens` with the command `toggle-popover`, `show-popover` or `show-modal`, or a click trigger `{ open: <layer id> }`): it holds while that popover or dialog is open, however it was opened or closed, with no script.

- **How it is written.** `expanded: { bg: "muted" }` on a button that opens `menu` compiles to `:where(:root:has(#w-menu:where([open], :popover-open))) .c1{…}`, at the weight of the other layers; where buttons of one class open several layers, that one rule has a selector for each, which ends in `:where([commandfor="w-menu"])`. It is written after `hover` (so an open button keeps its fill under the pointer) and the other light states up to `open`, and before `dark`, `darkHover` and the width layers: in the dark scheme a property that `dark` also sets is `dark`'s, as Tailwind's `dark:` wins over `aria-expanded:`, and one it leaves alone is `expanded`'s.
- Every button that opens the layer lights up, not only the one that was pressed. It takes what `hover` takes.
- **Refused.** On a button that opens nothing, or that only closes a layer, it is refused at `style.expanded` (`Its expanded layer holds while the popover or dialog the button opens is open, and this button opens none: …`), on a component use at the use.
- The focus-mark rule counts it as a later layer than `focus`.
- The editor draws layers in place, where none is open, so it shows the button at rest. A browser without `:has()` or popovers drops the rule. A surface has no popovers or dialogs, so it refuses the layer.

#### When a state holds

**A `when` entry has states of its own:** `{ "state": "shown", "is": "on", "decl": {...}, "hover"?: {...}, "dark"?: {...}, "darkHover"?: {...} }`.

- **When the parts hold.** A `when` rule is written after every state layer and both dark ones, so its `decl` also covers the block's `hover`, `dark` and `darkHover`; the three parts say what the entry looks like there. They hold while the entry holds and the block is hovered, in the dark scheme, or both, and are written right after the entry's own rule in that order (`decl`, `hover`, `dark`, `darkHover`), so a later entry still wins over each of them.
- **Each takes** what the layer of its name takes, with its refusals at its own path (`style.when[0].darkHover.padding is not allowed: a dark layer of a state changes paint only; set it in style.when[0].hover, which applies in dark too`).
- **A field of the row.** `state` may also be a field of the row, `item.<field>`, with an `is` of the field's own type ([lists and rows](lists.md#dress-a-row-by-its-data)): the build writes the places of the entries that hold in `data-row`, and the rule is `.c1:where([data-row~="0"])`.
- `decl` is always there and may be empty (`{}`); an entry without it is refused (`style.when[0] has no decl: give it one, which may be empty, as "decl": {}`).
- **How it is written.** `hover: { bg }` compiles to `.c1:where([data-s-shown="on"],[data-s-shown="on"] *):where(:hover){…}`, and a dark part adds `:where(.s-site.s-scheme-dark *)`, then the same with `.s-scheme-auto` under `prefers-color-scheme: dark`.
- A transform in a part restates the parts of it under it; a disabled block does not answer the pointer here either.
- The focus-mark rule, the required check and the measure read each part as they read `decl`.
- `setStyle` writes one with `layer: { when: { state, is, layer: "hover" } }`. An override or a look that holds an entry appends it whole, as before. A surface takes the parts as a site does.

#### While something inside has focus

`focusWithin` is a style layer of every container (`free`, `box`, `row`, `column`, `grid`, `list`, `table`, `table-row`, `table-cell`, `island`, `form`, `details` and a plug-in kind whose role is `container`), for a block that looks different while it or anything inside it has focus: shadcn's attachment card and input group ring the whole block when a button or an input inside it is focused.

- **It is written** as `.<class>:where(:focus-within)`, at the weight of the other layers: after `dark`, `darkHover` and `darkFocus`, before `disabled`, the `when` rules and the width layers.
- **Which kinds.** A leaf kind (a `text`, `image`, `button`, `icon`, `menu`, `field`, `divider`, `shape` and so on) refuses it with "Its style.focusWithin does not apply to <kind>.", since the layer is a container's; a `field` already restyles its own wrapper with `focus`.
- **It takes paint only**, as `darkHover` and `darkFocus` do (`bg`, `bgImage`, `bgClip`, the borders, `radius`, `shadow`, `gradient`, `blur`, `surface`, `color`, `underlineColor`, `textShadow`, `markerColor`): any other key is refused at its own path with "Its style.focusWithin.padding is not allowed: a focusWithin layer changes paint only; set padding in style.base" (a base-only key keeps "applies on the base layer only"), and `outline` and a details' `summary` keep their refusals, so a container cannot take away the focus mark of what it holds.
- **In the dark scheme.** It is written once and holds in both schemes, after the dark layers: in dark a `focusWithin` value wins over `dark`'s for the same property while something inside has focus, and there is no dark twin, so a colour that must differ by scheme is a site colour with a dark value.
- **The focus mark.** A ring that `focusWithin` draws (a shadow that draws, or a whole border, that no later layer and no cut takes) marks the one control inside that removes its own outline, as the input of shadcn's input group does. Every other control inside needs a mark of its own: two that lean on one ring look alike and are refused at `style.focus.outline`. A control in a repeated row or in a layer (a popover or a dialog) gets no mark from a block outside the row or the layer.
- **On a details.** A details' `focusWithin` is on the item, so it applies while the summary or anything in the panel has focus.
- The editor writes the same rule, so a block shows it there while a link or a summary inside it has focus (the editor disables buttons and fields).
- A surface takes it as a site does (validated and drawn the same way), and `describeSurface` does not teach it. A document that uses it nowhere compiles as before.

#### Two more widths

`md` and `sm` are two more width layers, beside `tablet` and `phone`, for a block that changes where Tailwind's `md:` (768 px) and `sm:` (640 px) start. They apply below those widths, the reverse of Tailwind's prefixes, which apply from them up. Every kind takes both.

- **The exact widths.** `md` holds below 768 px and `sm` below 640 px, so `md` is `@media (max-width: 767px)` and `sm` is `@media (max-width: 639px)`: at 768 and at 640 px the layer above is in force, as it is in Tailwind. `tablet` and `phone` include their width (`tablet` holds to 1,024 px and `phone` to 600 px; the widths are whole numbers, as a surface's width answer reads them; a viewport of a fraction of a pixel between 639 and 640 is outside `sm`).
- **Their order.** They are written after the `tablet` block and before the `phone` block at the weight of the others, so the narrower layer wins where they overlap: base, `tablet` (1,024), `md` (767), `sm` (639), `phone` (600). A block that sets neither writes no band, and a document that uses neither compiles as before.
- **Each takes** every decl `tablet` and `phone` take except `z` and `clampLines` (`BAND_REFUSED`), which are refused at their own path: `Its style.sm.z is not allowed: the sm layer cannot stack a block in a band of widths; set z in style.base, style.tablet or style.phone` (`clamp lines` in place of `stack a block` for `clampLines`); a base-only key and `outline` keep their sentences.
- **What they pass on.** What a layer sets reaches the layers inside it. `hidden` in `sm` hides at phone too, and a block hidden above and shown by `md` or `sm` restates its display there (as `tablet` does); a `phone` that sets `hidden: false` after an `sm` that hides restates it again.
- **Transforms.** A transform set in a layer restates the transform decls of the layers above it (base, `tablet`, `md`, `sm`), as `phone` restates base and `tablet`.
- **Lists, rows and code.** An `order` on a child of a `box` makes the box a flex column in that band, as in `tablet` and `phone`. A list aligned in a layer, a `divide`, a code line's `width` and a snap are read through the new layers too, and a grow child of a row that is a column in the band sizes by its content.
- **A row on a phone.** A `row` folds to a column on a phone (without `centreMaxWidth`) unless the `phone`, `sm` or `md` layer sets a `direction`, so an `sm` with `direction: "row"` keeps the row a row at 600 px and below too; a `direction` in `tablet` or a `when` layer does not. A row that is a `nav` or a `breadcrumb` wraps on a phone unless `phone`, `sm` or `md` sets `wrap`. An `atWidth` entry that sets that key wins over the fold or the wrap while it holds, and yields to a `phone`, `sm` or `md` that sets it.
- **With states and the dark scheme.** A decl set in a width layer still follows `when`, `dark` and the states (they are written before the width layers), so a `dark` colour a width layer also sets is lost to it.
- **The focus-mark rule** counts a later `md` or `sm` layer as it counts `tablet` and `phone` (`on a screen narrower than 768 px`, `... 640 px`).
- **In the measure.** The measure reads the phone layout (390 px) through `phone`, `sm`, `md`, `tablet` and the base, and the tablet layout (834 px) through `tablet` and the base alone, since neither layer reaches 834 px, so the 601 to 767 px band between them is not one the gate renders (a block that is wrong only there is not caught); the editor draws both layers in its phone view and neither in its tablet view.
- **On a surface.** A surface takes both as a site does: its layout answers a width of 1,200, 800 or 390 px, so a `desktop` or a `tablet` surface drops both blocks and a `phone` surface writes them. `describeSurface` does not teach them.

#### Blocks that scroll

In a row that scrolls, a child keeps the width it is given and the gap comes on top: two children of 50% with a gap scroll by that gap. Set widths that leave room for it when the row should fit.

`overflow` is `visible`, `clip`, `scroll-x` (sideways), `scroll-y` (up and down) or `scroll` (both ways, for a map or a wide table in a low box).

`scrollbar`, `scrollbarGutter`, `scrollPadding`, `overscroll` and `edgeFade` are five more decls of a block that scrolls, taken by every kind that takes `overflow`, in every layer but the paint-only ones (`darkHover`, `darkFocus`, `focusWithin` and `disabled` refuse them at their own path).

- **Keyboard focus.** A browser lets the keyboard focus a block that scrolls, so that the arrow keys can scroll it (Chrome does so where nothing inside takes focus). A container that an `overflow` of `scroll`, `scroll-x` or `scroll-y` on any of its layers but `print` makes scroll takes `style.focus` and `style.darkFocus`, with the `outline` decl in them: `{ "focus": { "outline": { "color": "brand" } } }` gives the browser's own outline that colour. One that removes the outline needs [another mark](#keyboard-focus-must-keep-a-mark).
- **`scrollbar`** is `"none"` or `"thin"` (`scrollbar-width`; a browser that does not know the property keeps its scrollbar).
- **`scrollbarGutter`** is `"stable"` or `"auto"` (`scrollbar-gutter`: `"stable"` reserves room for a classic scrollbar so content width does not shift when overflow begins, and `"auto"` restores the browser default in a later layer; overlay scrollbars and browsers without `scrollbar-gutter` keep their usual layout).
- **`scrollPadding`** is px from 0 to 200 (`scroll-padding`: the room kept at each edge of the scrollport when a snap point or a link scrolls into view; shadcn's `scroll-px-1` is 4).
- **`overscroll`** is `"contain"` (`overscroll-behavior-x: contain`: a horizontal scroll that reaches the block's end does not carry on to the page, for example a back swipe) or `"auto"` (the page scrolls on at every end). An `overflow` of `"scroll-y"` or `"scroll"` contains its scroll unless `overscroll` is `"auto"`, in the same layer or in any other that applies with it.
- **`edgeFade: true`** fades each end of a row that scrolls along its inline axis, by `min(12%, 40px)`, only while there is more to scroll to that way: the start is clear at scroll 0 and the end is clear at the far end, so a row that fits shows no fade. It is a mask (`-webkit-mask-image` and `mask-image`) with two registered custom properties, `--s-efs` and `--s-efe`, that a scroll timeline (`animation-timeline: scroll(self inline)`) animates over the first and last 96 px of the scroll, so it needs no script.
- **In the page.** The page's CSS holds the `@property` rules and the keyframes once, under `@supports (animation-timeline: scroll())`, written only where a block uses it; a browser without scroll timelines draws no fade and the row scrolls as before. A right-to-left page runs the gradient from the right edge, where the row starts.
- **Refused beside.** The fade writes the block's `mask-image` and `animation`, so an `edgeFade` (`true` or `false`, on any layer) beside a `mask`, a `fade`, a `pulse`, an `appearAfter` (each on any layer of the block) or an `animate` is refused at the `edgeFade` (`Its edgeFade and its mask both write the block's mask: keep one.`, `... its pulse both write the block's animation: keep one.`; an `animate` by its own sentence about what the loop drives), a `motion` step that moves the block is refused at `motion.steps.<i>` (`This step moves the block itself, which has an edgeFade, and a motion would replace the animation that draws the fade: ...`), and a mask or a motion on an inner or an outer block is fine.
- `edgeFade: false` on a later layer undoes it (`mask-image: none; animation: none`). A document that uses none of the five compiles as before.

#### The width of a container, siblings and children

`queryWidth`, `atWidth` and `has` are three more forms of a block's style, for a block that follows the width of the container it is in, or its siblings and children (shadcn's responsive field turns into a row when its group is 448 px wide, and an input group pads by the addons beside it). They are not layers: `LAYER_NAMES` does not list them, and a layer name is never `atWidth` or `has`.

- **`style.base.queryWidth: true`** (base layer only; on a `box`, `row`, `column`, `grid`, `free` and `form`; any other value, layer or kind is refused as every decl is) makes the block a width container that the blocks inside it ask about.
  - **It is written** as `container:s-q/inline-size`: one name for every container, so the nearest one above a block is the one asked, and the unnamed container `fitWidth` makes of a parent is never the one.
  - **Its width.** A width container is sized by nothing inside it, so one that sets no `width` in its base layer (nor an `aspect` beside a `height` in px, vh, vw or ch, which is a width too) fills its parent, written `width:-moz-available;width:-webkit-fill-available;width:stretch`: its margins stay inside the parent, a `maxWidth` caps it, and its `align` (the column's or the slot's) or `place` says on which side it sits, so a centred column with `maxWidth: 600` holds a container 600 px wide in the middle, full width on a narrower page. This holds for a float, an absolute or fixed block, a `front` or `behind` one, a grid cell, a `free` area and a dialog too; in a row a `grow` or a `basis` gives the width, and the block fills the column the row folds to on a phone.
  - **In a parent as wide as its content.** A parent that is itself as wide as its content (a column in a row with no `grow`, a `width: "fit"`, a `"fit"` column of a grid, a list aligned `center` or `end`, a table cell) has no width to give, so the container is only as wide as what else is in that parent, and siblings can leave it no room as they can any block: give it or the parent a width.
  - Refused, each on the block itself:
    - A child of a row (a `row`, or a `column` whose direction is `row`) with no base `width`, no `grow` and no `basis` in its slot, or with a `basis` of `"fit"` and no `grow`, at `style.base.queryWidth` ("Its queryWidth needs a width that does not come from its content: give it a width, or let it grow in its row.").
    - A `width` or `maxWidth` of `"fit"` in any layer or entry, at its own path ("Its queryWidth cannot go with width "fit", the width of its content, which a width container does not have: give it a width, or remove width to fill its parent.").
    - A popover with no base `width`, `pin` or anchor as wide as its button ("Its queryWidth needs a width on a popover, which has no parent to fill: set width in style.base, or anchor width "button" in every layer that sets an anchor.").
    - A `pin` that a `position` other than `fixed`, beside it or in another layer, or a `sticky` in another layer undoes ("Its queryWidth cannot go with a pin that a position or sticky undoes, which leaves it no width: remove one of them.").
- **`style.atWidth`** (every kind) is a list of 1 to 4 entries `{ "min": 120 to 2000, "decl": {...} }`, a whole width in px. An entry applies while the nearest block above with `queryWidth` is at least `min` px wide; a later entry wins where several apply.
  - **What an entry takes.** Each `decl` is held to the kind as a `when` decl is, at its own path (`style.atWidth[0].decl.direction does not apply to text`); it refuses a base-only key and an `outline` as a `when` decl does, and takes `hidden` and `clampLines` as it does: a `hidden` in an entry is written as `display:none` (or the block's display) in the same `@container` rule, after the phone block so it wins on every layout, and `clampLines` is written.
  - **Refused.** A `z` is refused, as in `md` and `sm`: "Its style.atWidth[0].decl.z is not allowed: an atWidth entry cannot stack a block at a width of its container; set z in style.base, style.tablet or style.phone." A list that is not a list of at most 4, and an entry that is not a width and a style, are refused ("Its style.atWidth must be a list of at most 4 layers.", "Its style.atWidth[0] is not a width from 120 to 2000 px and a style.").
  - **It is written** as `@container s-q (min-width:448px){.<class>{...}}`, one rule per entry, in the slot of the `when` rules: after every state layer and the dark ones, so for a property both set the entry wins in dark too, and before `tablet`, `md`, `sm` and `phone`, so a narrow viewport still wins. A part of a field is written on its control and on what its `mark` draws (a tick control's mark, a select's icon, a range's thumb) as well, as a `when` layer is.
  - **What else it writes.** An entry, and a `when` layer, also writes what any layer writes beside its decl: a `direction` on a block with `divide` moves the lines to the side it needs (a width layer that sets a `direction` writes its own lines again after them), a button's `textAlign` moves its label (an authored `justify` in any layer, or a `textAlign` in a state layer beside one, decides over it), a divider's `border` stays its top edge, and a menu's `overflow: "scroll-x"` keeps it on one line.
  - **Lists and snaps.** A list's `align` in an `atWidth` entry moves its rows as one block, at every width the entry holds, as on the base layer; in a `when` layer each row moves by its own width. A `snap` in an entry or a `when` layer gives the children their stops where the block's base sets `overflow: "scroll-x"` or `"scroll-y"`.
  - **Transforms.** An entry that sets part of a transform restates the rest from `base` and from each earlier entry whose `min` is not larger.
  - **With no container.** An `atWidth` on a block of a page with no block above it that sets `queryWidth` (checked on the page with its components placed, so a part placed under such a block passes; a component alone is not judged) never applies and is refused at `style.atWidth`: "Its atWidth has no block above it with queryWidth, so it never applies: set queryWidth on the block it should follow." A browser without container queries drops the container and the rules, and the base layout applies.
- **`style.has`** (every kind) is a list of 1 to 8 entries `{ "child" | "before" | "after": "<kind>", "decl": {...} }`, exactly one of the three keys naming a core or plug-in kind.
  - **An entry applies** while the block has a direct child of that kind (`child`), an earlier sibling of that kind (`before`, any of them, not only the one next to it) or a later one (`after`); the entries that apply are merged over the block's base layer, in order, once for the page before anything reads it, so the compiler, the measure and the checks read one base layer (a `has` width counts as the block's width, a `has` direction as its direction). Nothing else is written (no `:has()`).
  - **An example.** A field with a row before it, `{ "has": [{ "before": "row", "decl": { "padding": [4, 12, 4, 8] } }] }`, compiles to `padding:4px 12px 4px 8px`, written where the field's base padding is written, and two blocks that differ only by their siblings get two classes.
  - **What it reads.** The tree it reads is the one compile reads: the parts of an instance, its rows and what a use removed are as they are on the page, and a node whose base layer sets `hidden: true` does not count, so a `show` setting that hides an addon takes the padding it made back.
  - **What it does not follow** is a change made in the page: a `hidden` a `when` state turns on or off, a node hidden only in `tablet`, `md`, `sm`, `phone` or `dark` (it counts), and the rows a live list fills in (they keep the template's siblings).
  - The `decl` is held to the kind as a `when` decl is (`hidden`, `z` and `clampLines` included, written as a base value is).
  - The `hide` slot is not followed either: a sibling hidden by `hide.desktop`, `hide.tablet` or `hide.phone` still counts.
  - **Its refusals** are "Its style.has must be a list of at most 8 layers.", "Its style.has[0] is not one of child, before or after naming a kind, and a style.", "Its style.has[0] names a kind this site does not have." and "Its style.has[0] names an instance, which is drawn as its component's top block: name the kind of that block." A use of a component is replaced by its tree before the entries are matched.
  - A `has` entry that applies replaces the base layer's `summary` whole, as it does for any key it sets (a details' `summary` included), so write every summary key you want to keep.

All three were refused before as "is not a style state" or "is not a style property", so a document that uses none of them compiles as before.

- A `font` an entry names is loaded with the page, and the focus-mark check counts an `atWidth` entry as a later layer that can replace the ring (the sentence says "in a container at a width an `atWidth` entry sets").
- An override or a look's patch that holds an `atWidth` or a `has` appends its entries to the part's, as it does for `when`.
- The editor's compile writes the same `@container` rules, and keeps them when it compiles one node's subtree.
- **Writing a list.** Both lists are written whole: `{ "op": "setStyle", "id": "w", "layer": "atWidth", "list": [{ "min": 448, "decl": { "gap": 4 } }] }`, where `[]` or `null` removes the list, or a compact `update` with `atWidth` or `has` beside `style`.
- A page write that says nothing of a list the block has is refused, so a width rule is not lost by leaving it out (`"w" has atWidth and this write leaves it out. Write the list again to keep it, or atWidth: [] to remove it.`).

## Versions and migration

`migrate(doc)` runs registered steps from the document's version to the current one. It is pure, never changes its input, refuses a document from a newer version, and reports the path of the first node a step could not migrate. `previewMigration` is the same function under the name a tool uses to show what a migration would do.

The schema version is 2.

- **The one step**, from 1 to 2, gives `required: false` to every form or field it cannot show to be visible, because version 2 refuses a hidden required node and version 1 documents could hide a form: One hidden in its own tree (`hide` or `hidden: true` on it or an ancestor), every one inside a component's master, and every one under an instance (slot content), and every one in a page, the header or the footer whose tree, expanded through its components, reaches the element or depth limit (version 2 refuses such a cut tree when it holds required content).
- The step cannot see what a use does, so it exempts all forms inside components; that only loosens, as version 1 had no such protection. A form on a page that nothing hides gains no field.
- **`restore`** migrates an older revision the same way before it checks it, in a store that holds documents.
- **A folder site** is not migrated yet: its revisions are file contents, and a `site.json` that states another version is refused, a newer one with the advice to upgrade.

## Plug-ins

A product creates a registry and registers plug-ins on it. There is no global registry.

```ts
import { createRegistry } from '@culmjs/core'

const registry = createRegistry()
registry.use(myPlugin)
```

A host may raise two page ceilings for every page built with a registry: the nesting depth and `appScripts`. It passes `limits` when it makes the registry, and the registry holds the values it uses in `registry.limits`, frozen.

```ts
import { createRegistry } from '@culmjs/core'

const registry = createRegistry({ limits: { depth: 17, appScripts: 21000 } })
registry.limits // { depth: 17, appScripts: 21000 }
```

| Limit        | Default | Allowed                                |
| ------------ | ------- | -------------------------------------- |
| `depth`      | 12      | a whole number, 12 to 32               |
| `appScripts` | 13,508  | a whole number, 13,508 to 48,000 bytes |

Any other value, or another key, makes `createRegistry` throw (`Registry refused: limits.depth must be a whole number from 12 to 32.`). A limit can only be raised: the defaults are the lowest values. The validator, `compilePage`, `compileSite` and `compileSurface` all read the registry's limits, so a node nested deeper than 12 is checked like any other. `CompileOptions.limits` and the MCP `limits` op take `css` only. A folder's `culm.json` `limits` may also set `depth` and `appScripts`, which go to the registry it makes; an agent cannot write either. A registry made with no `limits` behaves as in 0.0.1-beta.2.

A plug-in is a plain object, the default export of a package that `culm.json` names in `plugins` (the package alone, or `<package>/<subpath>` through the package's `exports["./<subpath>"]`). [plug-ins.md](plug-ins.md) writes a whole one. It declares its `name`, `version`, the Culm API versions it supports (`api`, currently `[2]`), when it runs and its trust tier, and it may carry:

| Field        | What it adds                                                                                           |
| ------------ | ------------------------------------------------------------------------------------------------------ |
| `blocks`     | Ready-made sections, described below                                                                   |
| `sources`    | Data sources: a name, the fields of a row and sample rows                                              |
| `rules`      | Extra validation. A rule is a named function from a document to a list of problems                     |
| `kinds`      | Extra node kinds                                                                                       |
| `settingFns` | Named functions for the rare block setting that cannot be declared as data                             |
| `styles`     | Namespaced colours and shadows a page may use like its own                                             |
| `looks`      | Looks that set the plug-in's colours and shadows, picked with `setLook`                                |
| `allow`      | Check rules its blocks may break while as inserted; a `tap-target` entry takes a `floor`, 16 to 24 px  |
| `toolScript` | `{ code, table: 2 }`, the script of a site's [declared tools](app/actions.md): one per site, `in-page` |
| `measure`    | Checks of its own, and an optional probe that reads the rendered page ([Measure hook](#measure-hook))  |

Registering two things under one name is an error.

A block's `onInsert` and a setting's `fn` run while a write is projected: before the host's `allow` check and before the write commits, possibly again on a retry or for a write that is then refused. They also run when `culm check` compares a block with its plug-in's own copy. Keep them pure, a look or a node in and a tree out, with no effect outside the document.

### Blocks

A block has an id, a version, a name, a category and a list of **looks**. A look is a fixed tree of core nodes. `insertBlock` copies a look's tree into the site, gives every node its own id and tags the root with the block's name and version. From then on the nodes belong to the site, and each one can be edited on its own. A stored site never points back at a block. A link inside a block that points at a node of the block (`#faq`) follows that node to its new id; `#top` always means the top of the page, even when the block or the page holds a node named `top`, in a link and in a trigger's `goTo`. A trigger's `scrollTo: "top"` names a node, not the top of the page, so it still follows the block's `top` node to its new id.

A block's **settings** are data. A setting has a key, a label, a type and a list of actions:

| Action   | Does                                                                                                                           |
| -------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `set`    | Writes the value to one or more paths in the tree                                                                              |
| `choose` | Each option maps to a bundle of writes and removals, and may name optional `parts`. Keys owned by any option are cleared first |
| `show`   | Hides or shows named nodes depending on whether the value is empty                                                             |
| `filter` | Sets a list's filter to a field and value                                                                                      |

`applySetting` validates the value, runs the actions and returns a new tree. `readSettings` reads the current values back from the same declaration. One setting can serve looks with different parts: a path whose node a look does not have is skipped.

A look may list **optional** parts: `optional: ["icon"]` names nodes (by their id inside the look) below its root that may be absent. `insertBlock` leaves them out, and the look keeps the whole tree as the source each part is copied from.

- **A `choose` option** names `parts: ["icon"]`, the optional parts that are in the tree while that option is chosen; every other part any option of the same action names is taken out (`remove` is taken, so the key is `parts`).
- **What it writes.** `applySetting` puts the parts in or takes them out before any action writes, so a `set` in the same setting fills a part that was just put in. A part is copied from the look and goes after the nearest earlier sibling the look has that is there, or first; one that is already there is kept as it is, and a part whose parent is not there waits until the parent is.
- **Reading it back.** `readSettings` reads the option back from which parts the tree holds, and `isAsInserted` accepts a part equal to the look's copy, apart from what settings write.
- A part comes back only through its setting: a JSX write that holds the id of an optional part the block lacks (`b1.note`) is refused at that element, with the setting's name.
- The tree holds a part only while a setting has put it there, so the document format is unchanged, a compiled page has no hidden node for it, and a [surface](app/surfaces.md) profile that does not list the part's kind accepts the block without it and refuses it, with `surface.kind`, once a setting has put it in.
- **Refused.** Registering a block is refused when a look lists as optional an id that is not a node below its root, or when an option names a part no look of the block lists.
- Optional parts are for plug-in blocks; a component's `toggle` prop is unchanged. A block with no `optional` and no `parts` is inserted and compiled as before.

Because a block with no functions is only data, it can be written as JSON.

### Data

A `list` node repeats its child over the rows of a named source. A `grid` does too, and a `table`: `repeat` goes on the `table`, its last row is the one that repeats, and the rows before it are drawn once. The query lives in the tree: filter, exclude, sort, skip, limit, group and nested repeats over a row's own collection. Text and settings can bind to a field of the current row or to a single value.

Culm never fetches. The caller passes the rows:

```ts
import { compilePage } from '@culmjs/core'

compilePage(site, pageId, {
  registry,
  data: {
    rows: { projects: [{ title: 'Alpha', years: '2024' }] },
    values: { 'has.projects': true },
  },
})
```

Rows are checked against the source's declared fields before anything compiles.

### Measure hook

A plug-in may add checks to `culm check`, `culm render` and the MCP `measure`. `Plugin.measure` is `{ probe?, rules, checks }`.

```ts types=@culmjs/core
import type {
  Color,
  Finding,
  Layout,
  Look,
  Node,
  SiteDocument,
} from '@culmjs/core'

type PluginMeasure = {
  probe?: { code: string } // function text `(doc, win, cell) => json`
  rules: Record<string, { class: 2 | 3; fix?: string }> // local id -> class and advice
  checks(input: PluginCheckInput): PluginHit[] // pure; once per page and direction
}
type PluginCheckInput = {
  page: string
  dir: 'ltr' | 'rtl'
  doc: SiteDocument // a copy
  trees: Node[] // page, header and footer, component instances unrolled
  look: Look // a copy of the site's look
  colour(c: Color, theme: 'light' | 'dark'): string | null // #rrggbb, as core's design checks resolve it
  probe: { layout: Layout; width: number; data: unknown }[] // this plug-in's probe output per width
  found: Pick<Finding, 'check' | 'nodes' | 'width' | 'theme' | 'class'>[] // core's findings for this page and direction
}
type PluginHit = {
  rule: string // a key of `rules`
  nodes: string[]
  width?: number // default 1280
  theme?: 'light' | 'dark' // default light
  observed: number | string
  expected: string
  message: string
}
```

A finding's check id is `<namespace>.<rule>`, so a plug-in with `measure` must declare `styles.namespace`. `registry.use` refuses the plug-in whole when `measure` has no namespace, a rule id is not `[a-z0-9-]+`, a rule's class is not 2 or 3, or the probe is over `MEASURE_PROBE_MAX` (24,576 bytes). `registry.measures()` lists the plug-ins that carry one and `registry.checkIds()` returns core's check ids plus every `<namespace>.<rule>`.

**Trust.** A probe runs only in the throwaway headless measure page (origin `site.culm.invalid`, every request answered by the runner, the rest blocked) and never reaches a visitor. A plug-in with a probe must have `trust: 'in-page'`, like a tool script, and `use()` refuses it otherwise. A plug-in with checks and no probe may be `declarative`.

**What a probe may rely on.** The probe is evaluated once per measured width, in the probe theme, after core has measured every width, as `(code)(document, window, { width, layout })`. It must be self-contained and return JSON. A probe must not change the page: it runs after core's numbers are taken, so a change cannot alter them, but the next width and the next plug-in's probe see it.

- Every node of the site is an element with a `data-id` attribute in the measure build (`compilePage` with `mode: 'measure'`), and its value is the node's id.
- A repeated row of a list has the id `list~N`; core's own probe rolls those up to the list's id (`list`). A probe that reads the DOM sees the `~N` ids.
- An element marked `data-culm-skip` belongs to another row of the one block that `render --id` names; core's probe leaves it out, and a probe should too.
- An element with the class `s-vh` is visually hidden: it is clipped to a 1 px box and kept only for screen readers, such as the label of an icon-only button or of a dropdown that shows only its glyph. Core's probe does not count its text as visible text, and a probe should not either.

**Caps.** A probe has 2,000 ms per width and its result at most 512 KiB of JSON.

- **A probe that fails.** A probe that throws, times out, returns something that is not JSON or is over the cap makes that cell `incomplete` (`MEASUREMENT_INCOMPLETE`, naming the plug-in), affects no other plug-in, and the plug-in's checks still run with whatever data came back. A probe is said to have run past 2,000 ms when its own timer fired or Chrome stopped it; a probe that throws within its 2,000 ms is reported with its own error even when the answer reaches the runner late.
- **No theme.** A run that measures no theme (`themes` empty) has no theme to run a probe in, so each plug-in with a probe is `incomplete` for the page (`the run measured no theme, so the probe did not run`) and its checks run with no probe data.
- **A `checks` that throws**, returns no list, or returns a hit whose fields throw when read loses its hits and adds one `incomplete` entry for the page.
- **Too many hits.** Core keeps at most `MEASURE_HITS_MAX` (200) hits per plug-in, page and direction, counting only hits it does not drop for the reasons below; past that it drops the rest and adds one `incomplete` entry that names the plug-in and the count, so a list of 300 entries of which 150 are dropped gives 150 hits and no entry.
- **Hits that are dropped.** Core drops a hit whole, without a message, when its `rule` is not one the plug-in declared, when any of its `nodes` is not an id of the page or there are more than 50, when `width` is not one of the profile's widths (390, 834, 1280), when `theme` is not `light` or `dark`, or when `observed` is not a finite number or short text (at most 200 characters).
- It caps `message` at 500 characters and `expected` at 200, and stamps the check id, class, fix and `key` itself.

**Class visibility.** A rule's class is the plug-in's choice. `culm check` shows classes 1 and 2 by default, so a class 2 rule is in the agent's repair loop and fails the check; a class 3 rule shows only with `culm check --classes 1,2,3` and in the report. An `allow` entry's `rule` may name a plug-in check (`taste.uniform-radius`); an entry whose dotted id no registered plug-in declares is kept and never matches, so registration order does not matter.

An `incomplete` entry that names a plug-in also carries its `namespace` as it was when the plug-in ran, and `compareReports` uses that to decide which findings the entry covers.

The report gains `plugins: [{ name, version }]`, the measure plug-ins the run used (a plug-in whose probe failed, or that had no theme to run its probe in, is still listed and has an `incomplete` entry naming it, which marks only that plug-in's findings `unchecked` in a comparison), and `compareReports` treats a change in that list as not comparable for plug-in findings. A site with no plug-in that carries `measure` runs the same steps as before and its report has no `plugins`.

## Validation

```ts
import { validateSite } from '@culmjs/core'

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

There are 38 operations. Each has typed arguments, and `catalogue` lists them with an example of each.

| Group       | Operations                                                                                                                                         |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Nodes (13)  | `add`, `remove`, `replace`, `move`, `setProps`, `setText`, `setStyle`, `setHidden`, `setSlot`, `setRequired`, `bindData`, `setStates`, `setMotion` |
| Blocks (3)  | `insertBlock`, `setBlockSetting`, `updateBlock`                                                                                                    |
| Pieces (4)  | `makeComponent`, `setInstance`, `detach`, `removeComponent`                                                                                        |
| Site (8)    | `addPage`, `removePage`, `setPage`, `movePage`, `setSite`, `setLook`, `setSiteStyles`, `setFonts`                                                  |
| Effects (1) | `addCustomEffect`                                                                                                                                  |
| Live (6)    | `setBackends`, `setOrigins`, `setValues`, `setLiveSources`, `setLive`, `setGrants`                                                                 |
| Tools (3)   | `setAgents`, `setTool`, `setActs` ([app/actions.md](app/actions.md))                                                                               |

A node is addressed by a tree and an id: `{ tree: 'header' | 'footer' | { page: id } | { component: id }, id }`. A component's tree has its own ids, apart from the pages. `add` fills in an id (the lowest unused `n` id), a slot and a name when the node leaves them out. `detach` turns an instance back into its own nodes: the component's own parts get new ids, while the root and the content a person placed in the instance's slots keep theirs. It is refused with `RESOURCE_LIMIT_EXCEEDED` when the instance, filled in, holds more than 2,000 elements, because the copy would be cut. `updateBlock` brings an inserted block to the registered version of its block and lists, as a note, the parts a person had changed. The block's root keeps its slot, placement, hiding, show conditions, lock and name.

A refusal is a list of problems. Each has a stable `code`, a `message`, and where they apply the `nodeId`, the `path` of the field, the `allowed` values and the `rule`.

- **A problem from a batch** also has `op`, the index of the operation that raised it. For a problem that a validation found at the end, `op` is the last operation that changed that node, and a problem that names no node, or names a node that no operation changed (a required text hidden by an ancestor that the batch hid, for example), has no `op`.
- **A refusal about a page** has the `path` `page` and no `nodeId`, because a page id is not a node id.
- A refusal about a node inside the node an `add` sends has the path to it, such as `node.children.2.id`.
- **`INVALID_OPERATION`** means the operation itself is wrong (an unknown id, a value of the wrong type, an unsafe key, an unknown operation name, with the allowed names listed).
- `UNKNOWN_BLOCK`, `POLICY_VIOLATION` and the other codes of validation mean the same as in validation.

### The change contract

```ts
import { apply } from '@culmjs/core'

await apply(store, registry, {
  site: 'main',
  baseRevision: 0,
  key: 'first-change',
  ops: [{ op: 'setSite', name: 'Corner Bakery' }], // up to 200 operations
})
```

- `baseRevision` is the revision the request was made from. If the site has moved on, the request is refused with `REVISION_CONFLICT` and nothing is written.
- `key` is the request key, 1 to 200 characters. The same key with the same content returns the first result and applies once. The same key with other content is refused with `KEY_CONFLICT`. A refused batch does not use its key up: it is planned again if sent again.
- The batch is all or nothing. The operations run in order on a copy, and a later one can use what an earlier one created. The first refusal stops the batch.
- The document is validated once, after the last operation. A batch whose result has any problem is refused whole, and the problems come back.
- A request holds at most 200 operations and 1,000,000 characters of canonical JSON. Past either, it is refused with `RESOURCE_LIMIT_EXCEEDED`.

`plan(doc, registry, request, allow?)` runs the batch on a document and returns the result without a store. When the document it leads to has problems, all of them come back, each with its operation; when an operation itself cannot be done, only that one does. Before it checks, an alias pass rewrites `align` on a text to `textAlign`, a layer's `display` to `hidden`, and a rect shape's style `radius` to `geometry.radius`. `apply(store, registry, request, allow?)` does the same against a store, in four steps: replay the key, check the revision, plan, commit. Both return problems and never throw for a bad request. A store that throws makes `apply` reject with that error.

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

| Read                                            | Returns                                                                                                                                                                                                                     |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `siteOutline(head)`                             | The site name, languages, text range, `cache` and `dnsPrefetch` when set, counts, style and font names, then one row per page (with the same two when set) and component, and the `labels` and `overrides` of each language |
| `pageOutline(head, tree, { depth, from })`      | One row per node: id, kind, parent, index, layouts it is hidden on, block of origin, required, a preview of its text                                                                                                        |
| `readNode(head, tree, id, options?, registry?)` | One node without its children, the ids of the children and, for a block root, the current settings (only when the registry is passed)                                                                                       |
| `search(head, { text, kind, block })`           | The nodes that match every condition given, with a preview                                                                                                                                                                  |

A reply is at most `READ_CAP` (16,000) characters of JSON. A long string is cut and its path listed, and a node too large to show whole is shown with its largest fields replaced by their length.

- **The next rows.** When a reply cannot hold every row it has `cut: true` and a `cursor` such as `"3:120:1k9x"` (the revision, the offset and a short tag of the read and the options that select its rows); pass it back in `options.cursor` (or `query.cursor`) to get the next rows. `readNode` adds the run and the character, and the node's tree and id to its tag.
- **A cursor that is refused.** A cursor made for another revision is refused with `REVISION_CONFLICT`, so a page never mixes two versions of a site. A cursor made by another read, or by the same read with other options (another `depth`, `from`, tree, query, `what` or `id`), is refused with `INVALID_OPERATION` at `cursor`.
- The tag guards against mix-ups; it is not a proof, and for `diffSites` it is made from a glance at each document (its schema version, page count and node count), which tells an obviously different pair apart.

### The catalogue

```ts
import { catalogue } from '@culmjs/core'

catalogue(registry, { what: 'kinds' }) // compact rows, paged
catalogue(registry, { what: 'kinds', id: 'text' }) // one entry in full
```

`what` is `guide`, `kinds`, `operations`, `recipes`, `blocks`, `looks`, `sources` or `effects`. It is generated from the registry, so a plug-in's kinds, blocks, looks, sources and effects appear with the core ones.

The list views are terse:

- `guide` is rows of plain sentences on composing a section.
- `kinds` is one string per kind (`kind(role): setting, setting`).
- `operations` is one string per operation with a `legend` for the long types.
- `recipes` is rows `{ recipe, name, guide, ops }`.
- A block is `{ block, name, category, looks, guide }`.
- A look is `{ look, name }`.
- A source has its fields.
- An effect has its name and minimum tier.

A view with an `id` returns the one entry in full: a kind's settings with their `hint` (the grammar of a shape's `geometry`, `fill` and `stroke`), an operation's fields and example, a recipe's batch (its first operation aimed at the first page of the site, which `plan` accepts as it stands), a block's settings with a ready insert (pass `site` to name the first page of the site), a look's whole `Look` object (ready for `setLook`), a source's first sample row or an effect's numeric settings. Effect detail includes a `setMotion` example for a compatible site node, or describes the required target.

An unknown `id` is refused with the code of its kind and the allowed names; an unknown recipe or effect is `INVALID_OPERATION` at `id`.

`GUIDE` and `RECIPES` are core data, like `OPERATIONS`: six recipes (`hero`, `split`, `cta-band`, `buttons`, `divider`, `card`) that use only site colours and leave node ids out so one can be applied twice. The five list replies `guide`, `kinds`, `operations`, `recipes` and `blocks` stay within 11,500 characters on the tests' fixture registry (9,273). Last measured on the former starter registry, and not again since: 11,007 for a site that declares tools, which also lists the three tool operations; 11,449 with live data, and 11,971 with both, which is over the figure. The live operations and the `island` kind are listed only where a site or registry uses them.

### Diff and restore

```ts
import { diffSites } from '@culmjs/core'

diffSites(a, b)
```

`diffSites` compares two documents and returns, for each tree with a difference, the ids that were `added`, `removed` and `moved`, and the `changed` ones with the paths of their changed fields.

- **`site`** lists the site-level keys that differ (`pages.<id>.inMenu`, `components.<id>`, `pages` for page order and so on).
- **`pages`** lists the affected pages: the page whose own tree changed, every page that is on for a changed header or footer or a changed page `title`, `slug`, `on`, `inMenu`, `inFooter`, `icon` or `navLabel` (its menus show them), every page for a changed site `name`, `agents`, `look`, `styles`, `fonts`, `languages`, `centreMaxWidth`, `origins`, `backends`, `values`, `liveSources`, `grants`, `navigation`, `cache` or `dnsPrefetch`, that page alone for a changed page `cache` or `dnsPrefetch`, and the pages that use a changed component, also through a nested one.
- Its replies are paged like the reads. It never throws: a malformed document or options of the wrong shape give a refusal or an empty diff, and a tree nested past 64 levels is compared level by level down to that depth, and below it as one value.

```ts
import { restore } from '@culmjs/core'

// a fourth argument, `allow`, may refuse it
await restore(store, registry, {
  site: 'main',
  to: 0,
  baseRevision: 3,
  key: 'undo-1',
})
```

`restore` commits the document of revision `to` as a new revision. The history is kept, and the new document equals the old one. It follows the same contract as `apply` (a key of 1 to 200 characters, the revision), migrates an older schema, validates the document against the current registry, and calls `allow` once with `{ op: 'restore', to }`. A revision the store does not hold, or one above `baseRevision`, is refused with `UNSUPPORTED_CAPABILITY`. Restoring the head is allowed.

### The build identity

`buildIdentity(doc, data, registry, files?, scriptsDigest?, options?)` returns one SHA-256 as 64 hex characters, over the document, the rows and values given to the compiler, the framework version, the name and version of every registered plug-in in name order, and, when given, the SHA-256 of each font or asset file, sorted by path and then by hash (so the same set of files in any order gives the same identity), and, when `options` has any key, those compile options (a folder build and `measure` pass its `analytics`, `head` and `favicon`, which change every page; none or `{}` keeps the identity as it was).

- **What is hashed** is the JSON form of the rows and values, so a value JSON cannot represent (a function, a `Map`, a `Date` against its ISO text, `values: null` against no values) does not tell two builds apart. The same inputs give the same identity, and a change to any one of them changes it.
- It is asynchronous, and it rejects with an `Error` if the rows or the document cannot be written as JSON. `FRAMEWORK_VERSION` is the version it uses.

## Compiling

| Function                                       | Returns                                                                                                                                                             |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `compilePage(doc, pageId, options)`            | One page: `html`, `css`, the `scripts` it needs, `stats` and any `problems`                                                                                         |
| `compileSubtree(doc, pageId, nodeId, options)` | One node's `html` and `css` in editing mode, with class names prefixed by the node id so a replaced part never collides with the page, plus the page-wide `pageCss` |
| `compileSite(doc, options)`                    | A file for every page that is switched on, and a manifest of scripts and styles with their sizes                                                                    |

Options: `registry` (required), `data`, `mode` (`'live'`, `'edit'` or `'measure'`), `links` (how page slugs and file ids become addresses), `lang` and `fontBase`.

`links` is `{ page(slug), file(id), form?(id?), passwords? }`.

- **`form(id)`** gives the address the static form with that `formId` posts to (`Contact` for a form that names none); where it gives nothing the form posts to its own page. It is also asked once with no id, for the address of a site whose forms all post to one: the policy allows that one on every page, and each form's own beside it. A folder site gives the addresses as `forms` in `culm.json`.
- **`passwords: true`** says that the address is a sign-in service that expects a password, and `passwords(id)` says it for each form.
- **Without it** a page whose static form holds a password field is refused where `form()` gives an address (`POLICY_VIOLATION`, at the field's `props.input`), so that a password does not reach a service that mails or stores what it gets; with it the address still has to be `https:`, a path of the site, or `http:` on this machine (`localhost`, `127.x`, `[::1]`), and one that cannot be used (a bare word, `//host`, a space before it) is refused too.
- **What each function does then.** `compilePage` refuses the page in `live` and `measure` mode and `compileSite` leaves it out and writes the other pages, so read its `problems`. In `edit` mode the page opens, the problem is in `problems`, and the form is written without the address.
- A live form, which sends its fields to a source, is not concerned.

A product that compiles Culm pages inside its own service can add five things of its own:

- `head`: tags written into every page's `<head>`, in every mode, after the title and before the style. No head tag can run a script or change the policy. Some do change page-wide behaviour: a `rel="icon"` link can override the favicon link Culm writes, and a `meta` named `referrer` or `color-scheme` applies to the whole page. Only these are taken:
  - a `link` whose `rel` is `canonical`, `alternate`, `icon`, `apple-touch-icon`, `me`, `author`, `license`, `privacy-policy` or `terms-of-service`. A stylesheet, `preload`, `modulepreload`, `prefetch`, `preconnect` or `dns-prefetch` link is refused.
  - a `meta`, unless it has `http-equiv` or `charset`, or is `name="viewport"`. Culm writes the charset and the viewport itself.
  - a `script` whose only attribute is `type: 'application/ld+json'` and whose content is a `json` raw. Its text is escaped so it cannot close its tag.

  Attribute names must be lower case, and none may start with `on`. `compileSite` gives every page the same `head`; a product that needs tags of its own on each page, such as a canonical address, compiles each page with `compilePage`.

- `title`: the page's `<title>`, as the product words it, in place of `<page title> · <site name>`. Plain text of 1 to 200 characters with no control characters (none of U+0000 to U+001F, U+007F to U+009F, U+2028 or U+2029); it is written escaped, in every mode. `compileSite` gives every page the same `title`; a product that wants a title for each page, such as a home page titled with the site's name alone, compiles each page with `compilePage`.
- `hostScripts`: script texts, each written as its own classic inline `<script>` at the end of `<body>`, after Culm's own tags, and listed in `script-src` by its SHA-256 hash.
  - **When they run.** Being inline, they run as the parser reaches them, before Culm's deferred files (`_culm/live.js`, `_culm/nav.js`, `_culm/agent.js`). They are written in live and measure mode only; the editing canvas has no policy and runs none.
  - **Refused.** A text that contains `</script` (in any case), `<!--`, a carriage return or a NUL is refused. `</script` would end the element early. After `<!--`, a `<script` puts the HTML parser in its double-escaped state, where a later `</script>`, Culm's own closing tag included, no longer ends the element. The parser turns a carriage return into a line feed and a NUL into U+FFFD, so the browser would hash different text and block the script.
  - **What they count toward.** Their bytes are reported as `stats.scriptBytes.host` and are not part of any Culm ceiling: the product sets its own. Neither they nor the `head` tags count toward the page's elements.
- `frameOrigins`: origins the product's frames load from, added to `frame-src`. Each is a plain `https:` origin, or, for local development, `http://localhost` or `http://<name>.localhost` (names of lower-case letters, digits and dashes), with or without a port. Anything else is refused, including a path, a query, a fragment, credentials, a trailing slash, upper case and any other `http:` host.
- `alternates`: the page in each of the site's languages, as `{ code, href, name }`. When it is not passed, the pages' own `lang` and `translationOf` give it; `lang` and `alternates` from the host win over a page's. Culm already takes a page's `lang` and `dir` from the document's `languages`; an alternate adds what Culm cannot know, the address and the name.
  - `code` must be one of the document's `languages` codes, and each code appears once. A site with no `languages` cannot pass alternates.
  - `href` is a local path (`/ja/`) or an `https://` address. `http:`, `//host`, `mailto:`, `#`, `javascript:` and relative addresses (`ja/`, `https:ja/`) are refused. Search engines expect a fully qualified address in an `hreflang` link, so a local path works in the menu, but a product that wants its alternates read for search passes `https://` addresses.
  - `name` is 1 to 40 characters, written in its own language (`日本語`, not `Japanese`).
  - `x-default` is not one of the document's `languages`, so it cannot be an alternate. A product writes it through `head`, as a `link` with `rel: 'alternate'`, `hreflang: 'x-default'` and its `href`.
  - The current alternate is the one whose `code` is the page's language (the `lang` option, or the first of the document's `languages`). An alternate cannot mark itself current, so the menu and the page's `lang` never disagree; a `current` key is refused like any other unknown key.

  Culm writes each as `<link rel="alternate" hreflang="<code>" href="<href>">` in `<head>`, in every mode, right after the `head` tags. A `menu` with `which: "languages"` lists them in that order: each link carries `lang` and `hreflang` set to its code, and `dir` when its language runs the other way from the page's (from the same `languages` list: `dir="rtl"` on an LTR page, `dir="ltr"` on an RTL one), and the current one has `aria-current="page"`; with no alternate in the page's language, none has it.

  As a dropdown (`as: "dropdown"` or `foldOn: "phone"`), its button reads the current language's name in that language, or "Languages" when no alternate is current. In edit mode the menu draws the same links without addresses, as the page menu does. With no alternates a languages menu draws nothing, and the compile succeeds. `half`, `limit`, `viewAll` and `icons` apply to page menus only. `culm build`, `culm dev` and the MCP server pass no alternates, so there a languages menu draws nothing.

A bad value in any of the five refuses the whole compile, at its place (`title`, `head.0`, `hostScripts.1`, `frameOrigins.0`, `alternates.0.href`). `compileSite` carries the script hashes and frame origins into the site's one policy, so every page and `_headers` hold them. `compileSite` gives every page the same alternates; a product whose pages have addresses of their own in each language compiles each page with `compilePage`. `compileSubtree` checks all five. It writes none of the first four, since it returns one node, but a languages menu in that node draws its links. The surface compile does not take them.

With `navigation: "swap"`, a page swap replaces the site's content and runs every inline script of the new page again, as a full load would. A host script may not expect that, so a page with host scripts is always loaded in full (`data-n="0"`), and a page that loads in full does not load `_culm/nav.js`: a site with no page that can swap ships no `nav.js`, and its policy drops the `'self'` that navigation puts in `connect-src`. That is `connect-src 'none'` only where the site declares no backend and no island has `fetch: "self"`.

A swap keeps the `head` tags and alternate links of the first page loaded. A swap checks only `data-n`, the page's files and the policy, so compiling each page with `compilePage` does not prevent one: two pages with different canonical links but the same scripts are both swappable. A product that needs each page's own `head` tags or alternate links in place leaves `navigation` unset, so every page loads in full.

Each of these validates first. If the document, the rows or an option has a problem, nothing is compiled: `compilePage` and `compileSubtree` return `ok: false` with the problems, and `compileSite`, which has no `ok` field, returns them in `problems` with no files. On valid input, `compileSite` leaves a page that fails out of the files and returns that page's problems with `pages.<id>` in front of their path.

### What a page contains

- All static content is in the HTML. A page with no live node, no island, no declared state and no popover that starts open is complete with scripts off. With scripts off, a block that only a declared state shows (a tab panel other than the first, for example) stays hidden, because only the states script changes a state, and a popover that starts open stays closed. Its words are still in the HTML. On a page with a live node or an island, a live list has no rows, a live form sends nothing and a framed island is blank until its script runs ([app/live-data.md](app/live-data.md)).
- One `<style>` element: font faces, the base rules the page's markup uses (the core rules always; the rules for patterns, embeds, popovers and dialogs, placeholders, details markers and forms only on a page with one), the look and the page's own rules.
  - **Plug-in scripts and islands.** A page with an island, a host script or a plug-in's tool script also has the groups for the elements that script's text shows it makes (dialogs and popovers, forms, table headers, quotes); an island names others with `creates` ([app/islands.md](app/islands.md)).
  - **Shared rules.** Nodes with the same rules share one class, and two classes whose rule in a layer has the same body, and a selector that differs only by the class, share one selector list (`.c1:where(:hover),.c4:where(:hover){…}`, at the first one's place, or at the last one's where only that is free), unless a rule written between them could change a value it sets. The same holds inside one `@supports`, `@media`, `@container` or `@starting-style`, so `when` and `atWidth` rules, an `anchor`'s placement and an `opening`'s hold and start are shared too. A rule does not write an equal declaration twice: the last one stays.
  - The slide rules of a details with `opening` and no `foldOn`, and the fade of a dialog's `::backdrop`, are written once for the classes that share them, at the last one's place.
  - **Fonts.** A style that names one of the look's fonts (its heading, body or label font) is written as that font's variable, `var(--s-head)`, `var(--s-body)` or `var(--s-label)`, which the look block defines with the same stack; any other font is written as its stack.
- With `favicon` in `culm.json`, one `<link rel="icon">` to that file (counted toward the page's element room for live rows, while host `head` tags, `alternates` and `hostScripts` remain excluded). Without it the head names no icon.
- What the page says of itself: with `description`, `image` or `jsonLd` on the page, or `url` on the site, a description, a canonical address, a share card (`og:` and `twitter:card`) and one JSON-LD script for each object. A tag the host gives in `head` is written once, as the host's. `compileSite` adds `sitemap.xml` when the site has a `url`, and writes a `notFound` page to `404.html` ([folder-sites.md](folder-sites.md#pagesnamejson)).
- In live mode, with `dnsPrefetch: true` one `<link rel="dns-prefetch">` for each outside host the page links to, 8 at most, and with `false` one `<meta http-equiv="x-dns-prefetch-control" content="off">` (counted toward the page's element room as the favicon is). The page's own value wins over the site's; with neither, nothing is written.
- In live mode, one inline script made of the parts the page needs:

| Script    | Size             | Included when                                                     |
| --------- | ---------------- | ----------------------------------------------------------------- |
| base      | 105–27,129 bytes | only the parts the page uses: keys, hover, forms, layers, tabs, … |
| states    | 4,221 bytes      | a node on the page uses states or triggers                        |
| pictures  | 1,428 bytes      | a picture waits in a block that scrolls, a layer or a tab         |
| timeline  | 6,647–10,986 B   | the rendered page needs the motion host                           |
| gpuLoader | 918 bytes        | the page renders GPU/WASM regions in main                         |
| gpuHost   | 8,177 bytes      | lazy `_culm/gpu.js` asset (loaded via SRI)                        |

- A site can opt into five more scripts, each its own file loaded with an integrity hash, only on a page that uses it:
  - Live data and sign-in (`_culm/live.js`).
  - In-place page changes (`_culm/nav.js`).
  - Islands (`_culm/islands.js`, with a sandboxed frame for an island that comes from a package).
  - The pointer's place for a container with `track` (`_culm/pointer.js`).
  - The list tools (`_culm/page.js`, `_culm/list-tools.js` or, for both, `_culm/tools.js`).

  A site with tools on and a listed plug-in that supplies a tool script also gets `_culm/agent.js`, and for some tools `_culm/agent-tools.js`, loaded the same way on a page that carries a tool table ([app/actions.md](app/actions.md)). Every page still holds all its static content; a live list has no rows, a live form sends nothing and a framed island is blank until its script runs. The site policy is written first in every page. See [app/live-data.md](app/live-data.md), [app/islands.md](app/islands.md), [app/packages.md](app/packages.md) and [app/policy.md](app/policy.md).

- In editing mode there is no script, and every node's element carries `data-id` so an editor can map the page back to the document.
- A text node still marked as an untouched sample is left out of a live page and kept in editing mode.

### Browsers

Every check and every browser test in this repository runs in Chromium. No test runs in Safari or Firefox, so what a built page does there is not measured, except where this page says so.

A built page depends on browser features that include these. The list is not complete. An engine without one of them does what the right column says, as read from the emitted CSS and scripts; no version numbers are given, because none were tested, except in the rows of `transition.opening`, which give the first versions that browsers' own documentation names (the repository's tests run only Chrome; the slide of a details was also measured by hand in WebKit and Firefox).

| Feature                                                                                 | Used by                                                                                              | Without it                                                                                                                              |
| --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `color-mix()`                                                                           | the base CSS of every page (muted text, rules)                                                       | those colours are not set; there is no fallback                                                                                         |
| `:has()`                                                                                | a side header, a revealed footer, `fitWidth`, a GPU region, `unitHover`, a button's `expanded` layer | the layout that rule sets is not applied                                                                                                |
| The `popover` attribute and `:popover-open`                                             | a popover layer                                                                                      | the layer is always shown                                                                                                               |
| Container queries (`container-type`, `cqw`, `@container`)                               | `fitWidth`, `queryWidth`, `atWidth`                                                                  | the line is not sized to its parent; an `atWidth` entry does not apply, so the base layout is drawn                                     |
| `@property`                                                                             | motion that moves on both axes, and fades; `pulse`                                                   | that motion does not run as written; a block that pulses only on another layer plays the pulse of a pulsing block around it; not tested |
| Relative colours (`rgb(from …)`), asked as a sign of `tan()`, `atan2()` and `@property` | an exact `fitWidth`                                                                                  | the line has an estimated size, up to a third too small or too large for a narrow or wide face                                          |
| Scroll-driven animations (`animation-timeline`)                                         | motion linked to scroll                                                                              | the rule is inside `@supports`; the content still shows                                                                                 |
| `Object.hasOwn`                                                                         | the live script, and one read in the islands script                                                  | the live script stops; no value or live node works                                                                                      |
| `import()`, `IntersectionObserver`, `ResizeObserver`                                    | the islands script                                                                                   | no island loads                                                                                                                         |
| The dynamic viewport unit (`dvh`)                                                       | page height, the side header                                                                         | the `vh` line before it applies                                                                                                         |
| `@starting-style`                                                                       | `transition.opening` (Chrome 117, Safari 17.5, Firefox 129)                                          | the block opens at once, as it did                                                                                                      |
| `transition-behavior: allow-discrete`                                                   | `transition.opening` (Chrome 117, Safari 18); Firefox parses it but does not hold `display`          | the block closes at once, as it did                                                                                                     |
| `overlay`                                                                               | `transition.opening` on a dialog or popover (Chrome 117 only)                                        | the `@supports` leaves out the layer's closing half: it closes at once (Safari and Firefox), and still fades in                         |
| `::details-content`                                                                     | `transition.opening` on a `details` (Chrome 131, Safari 18.4, Firefox 143)                           | the `@supports` leaves out the rule: the details snaps open and shut, as it did                                                         |
| The individual `rotate` property                                                        | `animate: "spin"` (Chrome 104, Safari 14.1, Firefox 72)                                              | the block does not turn                                                                                                                 |
| `animation-trigger`, `timeline-trigger`                                                 | `animate: "shimmer"`, `pulse` and a pattern's `drift` (Chrome 146)                                   | they also play while they are far from the window                                                                                       |
| `background-clip: text` with `color-mix()`                                              | `animate: "shimmer"` (Chrome 111, Safari 16.2, Firefox 113)                                          | the `@supports` leaves out the rule: the text keeps its plain colour and nothing slides                                                 |
| `interpolate-size`                                                                      | `transition.opening` on a `details` (Chrome 129 only)                                                | the details slides by a grid row instead (measured in WebKit on macOS 27.3 and Firefox 162)                                             |
| `::backdrop` custom properties                                                          | `backdrop` naming a site colour style or a palette name (the backdrop reads the dialog's variables)  | a site colour style paints its light value, a palette name paints no dim; a `#rrggbb` colour is not affected                            |
| `::backdrop` transition timing                                                          | the backdrop fade of a dialog with `opening` (it inherits the dialog's `ms`, `ease` and `delay`)     | the backdrop appears and goes at once                                                                                                   |
| `closedby`                                                                              | `props.closedBy` on a dialog (newly available across browsers since December 2026, per MDN)          | the attribute is ignored: Escape closes the dialog, a click outside does not                                                            |
| `navigator.userAgentData` names Chromium (secure pages), the CSS property `overlay`     | a shader on a page with a blend mode in a `free` block or one with `grain`                           | the shader shows its own background, since the blend may leave its block (measured in WebKit; Firefox not verified)                     |
| `position-area`, `anchor-name`, `position-try-fallbacks`                                | `anchor` on a popover layer; measured in Chrome 159.0.8154.108, Firefox and Safari not verified      | the `@supports` leaves out the rules: the layer opens centred, as it does without an `anchor`                                           |

The inline scripts and the opt-in script files are built with esbuild's `es2017` target, the live script with `es2020`. That is a syntax target only: the build adds no missing API, and it leaves `import()` in the islands script as it is. [app/live-data.md](app/live-data.md) gives the floor of the live script. `@culmjs/surface` ships ES2022 modules.

### Budgets

| What                                                                                    | Ceiling                     |
| --------------------------------------------------------------------------------------- | --------------------------- |
| Shader source per page                                                                  | 16,384 bytes                |
| CSS per page (a site can change it: `limits.css` in `culm.json`)                        | 40,000 bytes                |
| Elements per page (the skip link and the cookie prompt are not counted)                 | 2,000                       |
| Nesting depth                                                                           | 12                          |
| Live, navigation, islands, pointer and tools scripts, island modules and frame runtimes | 13,508 bytes (`appScripts`) |
| Tool script (`toolScript`), checked when its plug-in registers                          | 3,456 bytes                 |

A host can raise the nesting depth and `appScripts` for every page it builds ([Plug-ins](#plug-ins)); the table gives the defaults.

Sizes are raw minified bytes: a page is checked as it is built, where Culm cannot compress. A visitor downloads less, and Culm's own scripts are written to be small once they are compressed. Culm's own script sizes are reported per page, in `stats.scriptBytes`, and not capped. Shader source counts the final text shipped, one trailing newline per definition. The 512-byte raw / 684-byte base64 WASM module ceilings are enforced when an effect is registered, not per page. `compilePage` reports a page that passes a ceiling as a `RESOURCE_LIMIT_EXCEEDED` problem, with the figure in `measured` and the ceiling in `limit`, and returns its real figures in `stats`. A page nested past the depth ceiling as written is refused by the validator instead (`This layout is nested more than 12 deep.`, at the first node past it); a page that passes it only once its components are filled in is built and reported at `depth`.

The five app scripts are separate files (`_culm/live.js`, `_culm/nav.js`, `_culm/islands.js`, `_culm/pointer.js` and one file of list tools, each loaded with an integrity hash), loaded only on a page that opts in, and count against `appScripts`, not the shared scripts. At the time of writing they are:

| File                  | Bytes |
| --------------------- | ----- |
| `_culm/live.js`       | 5,466 |
| `_culm/nav.js`        | 2,701 |
| `_culm/islands.js`    | 3,035 |
| `_culm/pointer.js`    | 1,065 |
| `_culm/page.js`       | 1,594 |
| `_culm/list-tools.js` | 2,909 |
| `_culm/tools.js`      | 4,229 |

On a site with a list that loads `every` few seconds, `_culm/live.js` is 5,787 bytes on each page, 321 more. A page has one of the three files of list tools, with 276 bytes more when it has a scheme button. A frame's runtime is 734 bytes for each frame on a page.

- **What a page can load together.** No page loads all of them: a page loaded in full (`track`, a timeline, a GPU effect or host scripts, or scripts that would pass the ceiling with `nav.js`) loads no `nav.js`. Live, navigation and islands are 11,202, so a page with them passes the default `appScripts` of 13,508 until its island modules and frames add 2,307 bytes. Live, islands, pointer and `tools.js` are 13,795 (14,071 with a scheme button), over 13,508 before any module or frame; with `page.js` they are 11,160.
- A host raises `limits.appScripts` ([Plug-ins](#plug-ins)); a folder site sets it in `culm.json`. See [app/live-data.md](app/live-data.md).

The tool script (`_culm/agent.js`) is also a separate file with an integrity hash; its bytes are reported and are not counted against `appScripts`, and it is held to 3,456 bytes when its plug-in registers.

The page-view beacon (`_culm/beacon.js`, 763 bytes) is a sixth file of its own and is not one of the app scripts: a site that names Plausible or Umami in `culm.json` loads it on every page, it is reported as its own `beacon` row, and it counts in neither `appScripts` nor the shared scripts. A site without it has no such file, no such row and a page byte for byte as before.

The vendor loader (`_culm/vendors.js`, 2,394 bytes) is one more file of its own, outside `appScripts` and the shared scripts, with its own reported `vendors` row. A site that names `analytics.vendors` (Google Analytics 4, Tag Manager, Meta Pixel, Fathom or Cloudflare Web Analytics) with `"widenPolicy": true` loads it on every page.

- Its settings are `data-` attributes on its own tag, so no inline script is written and swap stays on; it writes each vendor's documented bootstrap and inserts the vendor's own `<script>`, which `script-src` lists by host.
- **The table of vendors** is public and frozen, like `EMBEDS`: `VENDORS` comes from `@culmjs/core/document` (and `@culmjs/core`), one row for each vendor with the ID pattern and the `script`, `connect`, `img` and `frame` origins the policy is built from, so a person types an ID and never an origin.
- That is the one case where Culm's policy is not hashes only, so the build says so: see [app/policy.md](app/policy.md#when-you-add-a-vendor-script). The `hostScripts` option is not how a vendor script is added, because an inline script turns swap off site-wide.

CSS-only motion ships no timeline script. The [stage comparison](motion/exit.md) gives measured byte totals and the desktop and phone frames the owner accepted; the Stage 3c blind recreate rerun and the matched [Culm vs. Astro & GSAP comparison](comparison/README.md) are closed.

## Measure

The `measure` layer of the core says what is wrong with a rendered page, in a form an agent can act on, and confirms a repair. It has no browser in it: it takes measurements that a runner made and returns findings.

- `PROBE_SCRIPT` is one function a runner evaluates in the page. It returns, for every element with a node id, its box, whether it paints, its background, clipping (`hidden` or `clip`), whether it scrolls (`auto` or `scroll`, written only when true), text lines and size, and tap size. A line may end at a space, a hyphen or a dash (`–`, `—`) without counting as a broken word, and a space, a hyphen or a dash may start a line (a space after an inline span keeps a box and can), and a line may wrap at the white space between two inline spans. Thai, Lao, Khmer and Myanmar break between dictionary words, so a break between two letters of one of those scripts is not a broken word either; a word of those scripts split by a Latin letter is still judged by the Latin rule.
- `runChecks(input)` takes those measurements for every layout of one page, and returns findings. There are 42 checks and one row for a compile problem (`invalid`).
  - Class 1 is a compile problem.
  - Class 2 is a defect, each with a `fix`:
    - `off-screen`, `overflow`, `broken-word`, `h-scroll`, `overlap`, `contrast`, `tap-target`, `crowded-phone-row`.
    - `unnamed-link` (a linked picture with no `alt`, an icon-only button with no `label`, or a linked icon with no `label` or `tip`).
    - For shapes `shape-covers`, `shape-complex`, `raw-colour`, `small-label`, `cut-label` and `cut-layer`.
    - For charts `chart-label` (a chart with no `label`) and `chart-language` (a chart whose numbers are English because Culm does not know those of the page's language).
    - The design findings `stretched-button`, `header-edge`, `hero-bare`, `orphan-heading`, `bleed-gutter`, `all-stacked`, `no-accent`, `chrome-as-inserted`, `side-stripe`, `gradient-text`, `glow` and `emoji-icon`.
    - `fonts`: text in a script that the font it is set in declares no face for, as the compiler resolves that font.
      - That font is the block's own (its base layer over its text style, as the stylesheet merges them; a hover, focus, state or `when` font does not count, and is not passed to its children), else a heading's or a labelled button's role font, else its parent's.
      - Each run is read in its own font, a run with none in the block's, adjacent runs in one font read as one text up to a font change, a line break or a math run.
      - Code text with no font of its own is set in the system monospace and is not tested.
      - A face declares a script by a `range` in the font's `font.json` that holds it; a face with no `range` counts as latin, since the check does not open the file.
    - `motion-refused`: a shader region that stays on its flat background, or a text that is not split into its lines, words or letters, at a measured width, with the reason and the block that gives it: a page that holds one is opened once more with motion on; a text that splits on hover, on press or by a state is not tried.
    - `pinned-clip`: a pinned scene moves a row sideways in a block with `overflow: clip`, so with motion off nobody can reach what is past its side.
  - Class 3 is taste: `column`, `alignment`, `symmetry`, `rhythm`, `empty-band`, `line-length`, `heading-order`, `duplicate-heading`, `stacked-row`, `phone-order`.
  - **Findings a plug-in may allow.** A code plug-in may allow named rules on its own blocks with `allow: [{ rule, block?, part? }]` (`{ rule: 'tap-target' }` for a kit's 36 px buttons). `rule` is any check but a class 1 one; `block` is one block the plug-in declares (absent: all of its blocks) and `part` is one node below the block's root, the id after `<root id>.`, or `"$root"` for the block's root node itself (absent: every node of the block; an empty `part` is refused); `contrast` must name both, so it is listed by block, node and rule and never as a blanket.
    - **A bad entry.** `use()` refuses a bad entry and registers nothing: `Plug-in "k": allow "invalid" is a class 1 rule, which cannot be allowed.`, `Plug-in "k": allow names the unknown rule "nope".`, `Plug-in "k": allow names the block "x.y", which it does not declare.`, `Plug-in "k": allow "contrast" must name a block and a part.`.
    - **When a finding is allowed.** A finding is then `allowedBy` the plug-in's name when every node it names is in a block of that plug-in (below the nearest node with an `origin`), its check and part match an entry for each, and each block's root is still as inserted (`isAsInserted`, which ignores the root's own `slot`, the one its parent gave it when it was placed: text, labels, links and in-bounds setting values, `filter` settings included, may change, and so may what a setting function makes of the value it reads; any style edit, out-of-bounds setting value, unhiding of a shipped-hidden node, added node or other version ends it, and the finding counts again). Another plug-in's blocks and the site's own nodes are never covered, so an overlap of a plug-in's block with the site's own text is a finding.
    - **Two floors**: a `contrast` finding is covered only at 3:1 or more, and a `tap-target` finding only when the target's smaller side is 24 px or more (WCAG 2.2 AA), or the `floor` (16 to 24 px) of the `tap-target` entry that covers it, so a site colour that replaces the plug-in's, or a slot edit that shrinks the block, brings the finding back.
    - **In the report.** `culm check` still prints the finding, with ` (allowed by k)` after its message, counts it in the findings total as `N findings (M allowed)`, and does not count it toward exit status 1. `findingKey` ignores it, so a baseline still matches.
    - `registry.pluginOf(blockId)` names the plug-in that registered a block and `registry.allowed(blockId)` lists the entries that cover it. A site with no such entry has the same findings, output and exit status as before.
  - The thresholds are in `THRESHOLDS`.
  - The ink `bleed-gutter` and the other design checks read is what a block shows: a box that scrolls (`overflow` of `auto` or `scroll`) cuts the text it holds at its own edge.
  - **Sizes.** A measured page's `stats.styleBytes`, `stats.scriptBytes` and `stats.elements` are the build's: a measured page holds pulse and drift still and loads no app script, so the compiler also compiles it as a build does and reports that copy's figures. They count the pulse, drift and motion CSS, the base rules its islands, frames and tool table ask for, the tools rules, and the live, nav, islands, pointer, tools and frame scripts with the island modules, so a page over `css`, `appScripts` or `elements` fails `culm check` and the `measure` tool as it fails `culm build`.
  - A measured page takes about twice as long to compile.
  - `runChecks` takes the document (`doc`), not a root, and unrolls the header, the page and the footer itself.
- The design findings are advice (`advice: true`): `stretched-button`, `header-edge`, `hero-bare`, `orphan-heading`, `bleed-gutter`, `all-stacked`, `no-accent`, `chrome-as-inserted`, `side-stripe`, `gradient-text`, `glow` and `emoji-icon`. So are `small-label` and `cut-layer`, which cannot tell a slip from a choice, `chart-label`, a chart a screen reader says nothing of, `chart-language`, a chart that writes English numbers because Culm does not know those of the page's language, and `motion-refused`, as the page still shows its still version, and `pinned-clip`. They stay class 2, and they do not fail a check. `failsCheck(finding)` is the one rule for that: class 1 or 2, not advice, not `allowedBy` a plug-in, not `accepted` by its node.
- A node may accept a finding on purpose: `"accept": { "overlap": "The stamp sits on the card." }`. A key is the name of a core check (not `invalid`, `unnamed-link` or `h-scroll`, and not a plug-in's rule), and its value is the reason, one line of 1 to 200 characters. The finding is still reported, with the reason in `accepted`.
  - **Who must accept.** Every node a finding names must accept it, except `overlap`, `shape-covers` and `crowded-phone-row`, which are between two blocks: one of the two is enough.
  - **Floors.** Text under 3:1 and a tap target under 24 px cannot be accepted: these are the floors a plug-in's `allow` has. Body text from 3:1 to 4.5:1 can be, although it is below what WCAG AA asks (4.5:1), so an accepted `contrast` finding is not a statement that the page meets AA.
  - A component use is refused an `accept`: write it on the part inside the component, and it holds for every use.
  - A short form (`"block"`) takes only its settings, so a part of one that keeps a finding is written out as nodes.
  - **Only the site accepts**: a plug-in is refused a block look that holds an `accept` (its rules go in `allow`), what `onInsert` or a setting returns is taken without it, and in a component of a package it is left out when the folder loads, which `culm check` says. A runtime surface is refused it.
  - Nothing of it is written to a page.
- `onlyScheme(site)` is the one colour scheme a visitor can get: the look's `dark` when it is `"light"` or `"dark"` and no button changes the scheme, else `undefined`. The dark palette of a light-only look is not checked, and `raw-colour` is silent on a site with one scheme.
- A finding names the check, the class, the page, the width, the theme, the direction, the nodes, what was observed, what was expected, and a `key` (`findingKey`) that is the same on every run for the same defect (for a `fonts` finding the key also names its script).
- `buildReport` joins the findings of many cells into one `Report`, and `compareReports(old, new, doc)` says, for each earlier finding, whether it is `fixed`, still `present`, `unobservable` (every node of the finding is gone or hidden at the finding's width) or `unchecked` (also when the state it was found in was not looked at again), and lists the findings that are new.
- The measure profile is version 1: widths 1280, 834 and 390, themes light and dark, each direction the site's languages declare, and the page as it opens. `MEASURE_PROFILE` is that version, and a report says what the profile skipped. A runner may then look at other states of the page: a finding made there names one in `state` (`open:menu`, `state:tab=second`; `default` is the page as it opens), and so does its cell in `measured`. `culm check` and the MCP `measure` do ([folder-sites.md](folder-sites.md#the-other-states-of-a-page)).
- `compilePage` accepts `mode: 'measure'` for a runner: the live page with the node ids on its elements. `compileSite` and `culm build` never use it.

`isRequired(node, form?)` is also public: the rule that decides whether a node is required, so a product's guard cannot drift from core's.

`targetOf(action)` and `TARGET_KEYS` are public too: the one list of the trigger actions that name a node by id (a list tool's own word, `copy: "address"` or `progress: "page"`, names none), which the folder loader and writer read instead of keeping a copy.

## Tools

`@culmjs/tools` depends on `@culmjs/core` (a peer dependency), `@modelcontextprotocol/sdk`, `esbuild`, `jsonc-parser`, `htmlparser2`, `marked` and `postcss`. It adds what needs files, a browser or a port.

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

Tokens: colours `ink #1c1917`, `canvas #fafaf9`, `brand #b45309`, `muted #57534e`, `line #e7e5e4`; text styles `eyebrow` 11, `body` 17, `lead` 20, `h3` 24, `h2` 32, `h1` 48. A new site sets `textRange` to 11–96px for regular text with `displayMax: 240` for H1/H2. Phone size, leading and tracking can be set independently. Spacing: `xs` 4, `s` 8, `m` 16, `l` 24, `xl` 40, `2xl` 64. Fonts are the system stacks only. Nothing on the home page is required content, so a first write may replace the whole page.

### First run

```sh
npx culmjs init my-site
cd my-site
npm install
npm run dev     # serve the site; reloads on save
npm run build   # write the site to dist/
```

`npx culmjs init my-site` runs the same `culm init` as `npx -p @culmjs/tools@beta culm init my-site`; the `culmjs` package only starts the `culm` command of `@culmjs/tools`. The packages are a beta, published under the `beta` tag (`culmjs` is under `latest`, so that `npx culmjs` finds it), and they need Node 22.18 or later. To use a checkout of this repository in place of npm, run `npm run pack:all` (it writes five tarballs to `.pack/`; `init` uses the core and tools ones), then `node packages/tools/bin/culm.js init my-site --from .pack`, then `npm install` in `my-site`. `--from <folder>` is a folder that holds `culmjs-core-*.tgz` and `culmjs-tools-*.tgz`; `init` then writes `file:` dependencies on them in place of version numbers. A relative `--from` is resolved against the folder you run the command in.

`culm init <folder> [--from folder]` writes the blank site into a new or empty folder. The folder may hold what `npm install` leaves (`package.json`, `package-lock.json` and `node_modules`): its `package.json` stays as it is, and the command says what it needs. A folder that holds anything else, hidden files included, is refused, and the message lists up to five of the names found. It also writes a `package.json`, a `culm.schema.json`, a `.gitignore` (which excludes `node_modules`, `dist`, the `.dist-build-*` folder a build stages in, and `.culm/`) and a `.gitattributes` (the line `packages/** -text`, so git does not convert the line endings of an approved package).

## Guarantees and their limits

What the code holds today, each backed by tests:

- `validateSite`, `migrate`, `checkRows`, the three compile functions, `plan`, `apply`, `restore`, the four reads, `catalogue`, `diffSites`, `runChecks` and `compareReports` return problems for bad input and do not throw. `buildIdentity` rejects when its input cannot be written as JSON.
- No operation changes the document it is given.
- A batch is saved whole or not at all, a request key applies once, and a reply of a read never passes `READ_CAP`.
- Culm writes every byte of HTML through one writer with one escape function. A text, an attribute value, a page title or a row cannot open a tag.
- Addresses are limited to `http`, `https`, `mailto`, in-page anchors and in-site paths. Anything else writes no `href` or `src`.
- Every value from the document that reaches CSS is checked first as a known keyword, a number or a colour.
- A file path produced by `compileSite` comes from a validated slug and cannot leave the bundle.
- The same document, rows and options compile to the same bytes. The order of the keys in an object is no part of the document: a tool that rewrites the JSON with its keys in another order gets the same page.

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

`@culmjs/tools` is a separate package. Its source imports `@culmjs/core` by its public sub-paths only, never by a relative path into another package, and the lint rules hold that boundary.

- `@culmjs/webmcp` is a third package, a plug-in; its source imports only the root of `@culmjs/core` and its own files, and the lint rules hold that too.
- `@culmjs/surface` is a fourth package; its source imports the root of `@culmjs/core`, `@culmjs/core/internal/projection` and `@culmjs/core/scripts`, and `mount.js` bundles what it uses.
- **Tests.** `npm test` needs no browser. One of its tests installs the five packed packages and needs the npm registry for the dependencies of `@culmjs/tools`; with no registry that test fails within seconds and the others still run. The tests that open Chrome are in `packages/core/__browser__`, `packages/tools/__browser__`, `packages/webmcp/__browser__` and `packages/surface/__browser__` and run with `npm run test:browser`.
