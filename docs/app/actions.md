# Declared tools

A site can say which of its actions are **tools**: a form, a live load, a click, or something an in-page island does. A declaration is data in the site document. `toolsOf` turns a page's declarations into a list with a JSON Schema for each input.

**Nothing here reaches a built page, unless tools are on and a listed plug-in supplies a tool script.** Without both, the compiler writes nothing of `agents`, `tool`, `acts` or a field's `description`, so every page, script, island module and header file of a built site is byte-identical with and without them (`packages/tools/__browser__/tools.spec.ts`); the one difference is the `build` identity in `culm-manifest.json`, which is a hash of the document. With both, a page whose tool is drawn carries the tool table, the marks and the script's tag. On a `swap` site it changes in place as any other page does, as long as its scripts fit ([live-data.md](live-data.md#changing-pages-in-place)). When at least one page carries a table, every page's policy names the script. The one plug-in in this repository that supplies a tool script is `@culmjs/webmcp`; its [README](../../packages/webmcp/README.md) says how to set it up and what each tool does when called.

## The data

All keys are optional and live in the site document at schema version 2.

| Where          | Key                                                        | Holds                                                                                                                                                                                                                                                                                                                                                                                                              |
| -------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| The site       | `agents: { tools: true }`                                  | The site's switch. Absent: tools are off                                                                                                                                                                                                                                                                                                                                                                           |
| A node         | `tool: { name, description, confirm?, returns?, fields? }` | One tool. `confirm: "visitor"` is for a form's tool only; absent, a form submits when the tool is called. `returns` is for a live form or a trigger-loaded node: `"text"` for the node's visible text, or 1 to 8 names of site values that its `then` or `else` stores ([What a call answers](#what-a-call-answers)). `fields` is for a list that only reads ([A tool that asks a list](#a-tool-that-asks-a-list)) |
| An island node | `acts: ["name" or { act, name?, description? }, …]`        | Which of the island's declared acts the page offers                                                                                                                                                                                                                                                                                                                                                                |
| A `field`      | `props.description`                                        | The description of its parameter                                                                                                                                                                                                                                                                                                                                                                                   |
| An island      | `acts: [{ name, description, class, input? }]`             | The acts it has, in its descriptor ([islands.md](islands.md))                                                                                                                                                                                                                                                                                                                                                      |

An entry of a node's `acts` is the name of an act, or that name with a condition: `{ "act": "bookVisit", "when": { "state": "site.signed", "is": "yes" } }`. The page then offers the act only while a state around the island, or a site value, has that value; a secret value is `set` or `unset`. An act with `changes: true` takes no `when`: its island says what it offers now. **It is not a guard**: anyone can change a page in their own browser, so the server behind the act still checks who asks.

A `name` is 1 to 128 characters from `A-Z`, `a-z`, `0-9`, `_`, `-` and the full stop. A `description` is plain text: not empty after trimming, with no `<` and no `>`. Culm sets no length limit on a description, no limit on how many tools a page has, and does not refuse control characters in it.

`acts` is not called `actions`, because a block's setting actions already have that name.

## What can carry a tool

A `tool` needs exactly one of these origins. An island node carries `acts` and no `tool`.

| Origin                                                                                                                                                                     | The declaration is on                                                         | Parameters                                                                                             | Class            |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ---------------- |
| Live form (`live.load: "submit"`)                                                                                                                                          | The `form`                                                                    | One for each visible field its `send` reads, named as `send` names it                                  | `send`           |
| Static form (posts to the deploy host's form address)                                                                                                                      | The `form`                                                                    | One for each visible field, by the name it posts under                                                 | `send`           |
| Trigger-loaded live node (`live.load: "trigger"`)                                                                                                                          | The live node                                                                 | One for each visible field its `send` reads, named as `send` names it, or one for each of its `fields` | `read` or `send` |
| Click trigger doing `set`, `toggle`, `step`, `scrollTo`, `filter`, `more`, `turn`, `sort` or `scheme`                                                                      | The node with the trigger                                                     | None                                                                                                   | `page`           |
| Click trigger doing `open` or `close` of a layer, on a `button` with no `command` of its own                                                                               | The button                                                                    | None                                                                                                   | `page`           |
| A button's own `opens` with `command`, and no click trigger                                                                                                                | The button                                                                    | None                                                                                                   | `page`           |
| A link, or a click trigger doing `goTo`, to a page of the site or a part of one                                                                                            | The `button`, `icon`, `image`, `row`, `column`, `box` or `grid` with the link | None                                                                                                   | `page`           |
| A `button` in the rows of a list, whose click sets a site value from the row (`{ "value": "train", "to": { "from": "item", "field": "code" } }`), alone or with one `load` | The button                                                                    | That one field                                                                                         | `page` or `send` |
| An act of an in-page island                                                                                                                                                | The island node, in `acts`                                                    | The act's declared inputs                                                                              | As declared      |

A static form posts each field under its `post` name, else one of four default names (`name`, `email`, `subject`, `message`); two fields with one name refuse the tool. A live form names its parameters by `send` and has no such cap.

- **A trigger-loaded tool is class `read`** when its live source is read with `GET` (the default) and none of the node's `then` or `else` replies stores a value, clears one or navigates; otherwise it is `send`. It is `send` too when a field it fills has a `change` trigger, unless it is certain that the trigger writes nothing: it filters or sorts a list, loads a block that only reads, or sets a value that no `POST` and no form sends, no island can hear of, and nothing around a waiting form is dressed by. One that would be `read` is `page` when a reply has `show` or `close`, when a form with `confirm: "visitor"` is in the node (it could hide that form), or when the page has an `enter-view`, `leave-view` or `hover` trigger, or a block with `load: "enter-view"`, that is not as certain to write nothing: the rows of the answer move the page and can set it off. It has no hint for the browser, asks nothing more of the visitor, and is `busy` while a form waits.
- **A trigger-loaded live node needs exactly one firing node**: one other node whose `click` or `submit` trigger does `load` of it. `toolsOf` reports it as `fire`.
- **A trigger-loaded tool has parameters in two ways.** When the live node is itself a form, they are the fields its `send` reads. Any other node, such as the list that draws the rows, takes `fields` when its request only reads ([A tool that asks a list](#a-tool-that-asks-a-list)): the answer to each is sent with that one request, and the list draws what comes back.
- **Visible field.** A field is visible when it is not hidden on every one of the three layouts (desktop, tablet, phone). The form's trap input (`website`) and a static form's hidden `form` input are never parameters. A live-form field with no `key` cannot be named by `send`, so it is never a parameter.
- **A list button's tool** answers how many rows show of how many the list has, `{ "shown": 5, "total": 8 }`; `turn` adds `"end"`. `_culm/rows.js` answers it, so a page with a `filter`, `more`, `turn` or `sort` tool loads that script ([lists.md](../lists.md)). In the table it is an act: `k: "a"`, with `a: { "name": "more", "rows": 1 }`. The tool of a `scheme` button answers `{ "state": "dark" }`, which the page's script writes as `data-scheme` on `<html>`.
- **The tool of a row's button** is on the page once, however many rows there are: "Choose a train by its code" with the input `{ "code": "N3" }`. The call finds the row, presses its button, waits for the block it loads and answers `{ "state": "ready" }` (`{}` where it loads nothing). A row that is not there, or that a filter or `more` has put away, answers `invalid` with the `field`; a button switched off for its row `not-ready`; a row whose value has more than 200 characters, the most a click sets, so that its button does nothing in a list drawn with the page, `too-long`; a second call while the block is still asking `busy`. It is class `send` when the block it loads writes (the rule of a trigger-loaded tool), or when the value it sets makes another block send a `POST` with no press; a form that the visitor sends later leaves it `page`. Islands are left out of this, since one that hears of the value may do anything with it. A list drawn with the page and of at most 50 different values names them as an `enum`; `toolsOf` does not, as it reads no rows. Choose a field that is different in each row: where two rows that show hold the value, the call presses neither and answers `many`. The block it loads must have `live.load: "trigger"` and no field in its form: a load by a row's button checks no field and says nothing of what the visitor typed, and it would send a form that waits for them. A button that also opens a layer, goes to a page or sets a second value is refused, and so is any other tool in a row.
- **A tool of class `page` does what the visitor's own press or scroll does,** so a block that sends a `POST` by itself when it comes into sight, or when its page opens, is set off by it too, and the tool does not say so. This holds for a click that opens a layer, `toggle`, `filter`, `more`, `scrollTo` and a link.
- **A link's tool** presses the link and answers `{ "goTo": "/orders" }`, the address the page writes, as it leaves; the agent then finds the tools of the page it lands on. The address is `{ "page": … }`, or a `{ "url": … }` that starts with `#` or is the path of a page. A link to a file, an email or another site is refused, and so is one that comes from data. A link to a page that is off has no address, so its tool is left out. It runs in the second script.
- **An act under another name.** An entry of `acts` is the act's name, or `{ "act": "read_practice", "name": "read_quiz", "description": "Read the quiz of this lesson." }`: `name` and `description` are what agents see on this page. So one island can be on a page twice. The island hears its own name (`detail.name` is `read_practice`), and no module has to change.
- **Acts that change while the page is open.** An act declared with `changes: true` is no tool itself: the island writes what it offers now, and each is a tool named `<offered name>.<name>` ([islands.md](islands.md#acts)). `toolsOf` lists the declared act, with `changes: true`.
- **Names are unique on a page.** Tools and offered acts share one namespace, counted over the page, the header and the footer.
- A tool on a node hidden on some layouts is listed like any other. One hidden on every layout is refused.

## The input table

`input` is a JSON Schema object: `{ type: "object", properties, required? }`. A field's type comes from its `name` and `input` props, read top to bottom; the same table is `INPUT_TABLE` in `packages/core/src/document/tools.ts`.

| Field                                        | Schema type               |
| -------------------------------------------- | ------------------------- |
| `input` is `password`                        | none: the tool is refused |
| `input` is `number`                          | `number`                  |
| `input` is `range`                           | `number`                  |
| `input` is `checkbox` or `switch`            | `boolean`                 |
| `name` is `message`                          | `string`                  |
| anything else (a `radio` and a `select` too) | `string`                  |

| Island setting type (an act's input)           | Schema type                       |
| ---------------------------------------------- | --------------------------------- |
| `number`                                       | `number`                          |
| `switch`                                       | `boolean`                         |
| `select`, `text`, `textarea`, `color`, `asset` | `string`                          |
| `link`                                         | no row: it cannot be an act input |

A field parameter's description is the field's `description`, else its `label`, else its `placeholder`; a field with none of the three is refused. A field whose `required` prop is on is listed in `required`, except a radio in a form with `confirm: "visitor"`: left out, it is the visitor's to choose, and its description says so. A required checkbox or switch is consent, so it is never a parameter: its form needs `confirm: "visitor"`. The input schema's own `description` names, by label, each field only the visitor can set (such a box, and a required field that `send` does not name and that has no starting value). An optional checkbox or switch is an ordinary parameter. A field named `subject` has `maxLength: 200`. A field's starting value (`value`, or `checked`, which is `false` when absent) is its `default`. A static form posts a field under its `post` name (a lower-case letter then up to 31 letters or digits, unique in its form; not `form` or `website`, which the form posts itself, nor a member of the form element such as `action`, `submit` or `querySelector`, which a control of that name would shadow), else `email`, `message`, `subject` or `name`; a field's `key` does not change what it posts, so a form of more than four fields gives each a `post` name. An act's parameter takes the setting's `key` and `label`, and none is listed as `required`. A `select` input also lists its option values as `enum` (an optional form `select`'s list starts with `""`, which clears it), and so does a `radio`; the label of each option of a field, after its group, is added to the description where it is not the value itself, as `(prp = Prague; vce = Italy: Venice)`. A field drawn as an email input has `format: "email"`. And a `number` or `range` input is a `number` and lists its `min` as `minimum` and its `max` as `maximum`, a `range` always, as 0 and 100 when it sets none (an island refuses a number setting whose `min` or `max` is not a finite number, so every one listed is finite); no other input carries these keys. A field named `message` with `input: "number"` is a `number`, like any other. A `number` or `range` also lists its `step` as `multipleOf` when the step is a whole number of 1/1024ths (1, 0.5, 0.25) and the value HTML counts steps from (`min`, else `value`, else 0) is a multiple of it; with no `step` it is 1, as in the browser. A step such as 0.1 is no `multipleOf`, because a validator's float division would refuse 0.3, and the description ends with `(steps of <step>)`. A `min` that is not a multiple of the step gives `(steps of <step> from <min>)` and no `multipleOf`, and so does such a `value` where there is no `min`. A `date` is `{ type: "string", format: "date" }`; JSON Schema has no date bound, so its `min` and `max` go in the description as `(from YYYY-MM-DD to YYYY-MM-DD)`, or `(from ...)` or `(to ...)` when only one is set. A `date`'s `step` above 1 (in days) is stated as `(every <step> days from <min>)`, from its `value` when it has no `min`, from `1970-01-01` when it has neither, and then `to <max>` when it has one; a step of 1 is the default and is not stated. A `time` is `{ type: "string" }` with `(HH:MM)` (or `HH:MM:SS` when seconds are used, `HH:MM:SS.sss` when parts of a second are) in the description and no `format: "time"` (which requires a timezone offset that HTML `<input type="time">` refuses); its `min`, `max` and `step` (in seconds, counted from `min`, else `value`, else `00:00`, and never from the `value` of a field that an answer shows) go in the description alongside it, except a step of 60 from a whole minute, which is the default. An act's number setting has no `step`.

## What a built page carries

A page carries something only when all of these hold: the build is of a published page (not an editing or measuring build), the site's tools are on, a listed plug-in supplies a tool script, and at least one of the page's tools has an element that was drawn.

- **Marks.** `data-t="<name>"` on a tool's element (several acts of one island are separated by spaces) and `data-tf="<name>"` on the firing element of a trigger-loaded tool. A tool whose element is not drawn, or whose firing element is not, is left out.
- **The table.** One inert `<script type="application/json" id="culm-tools">` with one entry for each tool: `n` name, `d` description, `i` input schema, `h` the hints the browser is given (`readOnlyHint` for a class `read` tool, `consequentialHint` for a class `send` one, `untrustedContentHint` when the answer can hold words from a server), `k` kind (`c` click, `f` form, `t` trigger-loaded, `a` island act); `a: { name }`, the name the island hears; `w: 1` when a form waits for the visitor; `l: 1` for a live form or a trigger-loaded tool; `p`, each parameter's name to the selector of its field, by its `data-key` (live) or its posted name (static), which passes over a field that is switched off; `s`, the attribute of the state a click changes (`data-s-menu`); `x` when a call also returns the node's text: the label of the form's spam trap, which is left out of it, or an empty text when the node holds none. This is table 2: a plug-in says that its script reads it with `toolScript.table: 2`, and is refused when it registers with another number or none. The table and the marks are experimental.
- **The script.** `<script defer src="/_culm/agent.js">` with an `integrity` hash, which the site policy lists ([policy.md](policy.md)).
- **The script of a surface.** `_culm/surface-tools.js`, after both, on a page with a surface that offers its act: [surface-in-a-page.md](surface-in-a-page.md#page-tools).
- **The second script.** `_culm/agent-tools.js`, before the first, only on a page with a tool that needs it: one whose entry is written as `{ "m": { … } }`. Those are a form that waits (`w`), a tool with `returns: "text"` (`x`), one with a list in `returns` (`v`: the names `then` stores and the names `else` stores), one with `returns` beside `confirm` (`o: 1`), a link's (`g`: its address), one with `fields` (`q`), and an act that changes (`k: "m"`, with `data-tm="<name>"` on its island). The plug-in supplies it as `toolScript.more`, at most 3,456 bytes like the first. A plug-in without one stops the build of a page that needs it. When any page needs it, the policy of every page lists its hash.
- **Changing pages in place.** On a site with `navigation: "swap"` the table is the last thing inside `.s-site`, so the old one goes with its page and the new one comes with the next. A page change adds the tool scripts a page needs, once each. When the new page is in, `nav.js` sends `culm:nav` on `document`; the script then unregisters every tool of the page left behind and registers those of the new page, in that order. A tool the second script runs follows about 100 ms later. A call that is open when its page goes ends as `timeout`. A tool script of your own has to read the table again at `culm:nav`.

## What a call answers

`returns` says what a call brings back beside the state:

```json fragment
"live": { "source": "startReturn", "load": "submit", "send": { "parcel": { "field": "parcel" } },
  "then": [{ "store": "retid", "field": "id" }, { "show": "done", "is": "yes" }],
  "else": [{ "store": "why", "field": "reason" }] },
"tool": { "name": "startReturn", "description": "Starts a return.", "returns": ["retid", "why"] }
```

- **A list of site values** answers `{ "state": "ready", "values": { "retid": "R-1" } }`, and after a refusal `{ "state": "error", "values": { "why": "full" } }`. A name that only `then` stores does not come with a refusal, so an old number never stands beside a failure. It works when the form hides itself or its dialog closes. The server should send every field that `returns` names: the page skips a field that is not in the reply, and the value of the call before stays. An `else` that stores for one `status` only leaves the value as it was after another: give it a `clear` for that case.
- **`"text"`** answers the words the node shows, at most 4,000 characters.
- **Beside `confirm: "visitor"`**, on a live form, the call fills the form, leaves the focus where it is and stays open until the visitor has sent it and the server has answered. After 5 minutes it answers `{ "pending": "visitor" }`; so does a call that a later one replaces, whose page is left, or whose form is emptied, as in a sheet that another row opens. Emptied in the first second, while the call still looks whether the visitor can see its words, it answers `not-ready`. The input schema says that the call stays open. Without `returns` the call answers `{ "pending": "visitor" }` at once.

- **A refused call puts the form back:** each field as it was, with the site value it follows and the choices made in advance. What the visitor changed meanwhile stays. Two things are not put back: a site value that the `change` trigger of a field set, unless the field sets it back, and the step that the page opened to show the wrong field.

## A waiting form shows the values it sends

The press of a form with `confirm: "visitor"` also sends the site values its `send` names. Whatever sets one (a tool, another page, another tab, a block that scrolls into sight), the visitor must be able to see it. So each of them stands in a text inside the form:

```json fragment
{
  "kind": "text",
  "props": {
    "level": "p",
    "runs": [
      { "text": "Train: " },
      { "text": "", "bind": { "from": "value", "field": "train" } }
    ]
  }
}
```

- **Every site value the form sends needs one,** also where nothing on the page changes it: a value kept for the `tab` may come from another page.
- **It is the value itself,** bound as above. A label for it does not count: a form that shows a name and sends an id is refused until the id itself stands in the form too, for example "Train: Night Express (N3)". Or send the value that is shown, and let the server look up the id.
- **The text is always there with the form, and whole:** not hidden in a width, in the dark or by a state, not `visuallyHidden`, not in a layer, a `details` that folds, a list, an island (its module empties it) or a block with `showIf`, and without `clampLines`, `nowrap` (also on the words) or an `overflow` that scrolls on it or between it and the form. In a form of steps it stands outside the steps, before or after them: Enter in the first step sends the form, and the visitor never comes to the last one. A piece may hold it, if the piece stands in the form. The text and every block around it have no `clip`, `cut`, `mask` or `fade`, and no `overflow: "clip"` where the same block, or one between it and the text, has a `height` or `maxHeight` in numbers, `rows` of a fixed size or an `aspect`, where a block inside it, down to the text, has a `position` of `absolute` or `fixed`, a `float` or a `pin`, or where the same block has `height: "fill"`, or is `absolute` or `fixed` with an `inset` at both `top` and `bottom`. A card with round corners that clips and grows with its words is fine, also one that is fixed at the side of the window, and the form and what is around it may scroll.
- **No style takes it out of sight,** on the words, on the text or on a block between it and the form, in any layer. Allowed are:
  - `move`, and a negative `margin` or `inset`, up to 24 px, 10 %, or 2 `ch`, `vw` or `vh`, and a negative `margin` at the left or right up to 40 px, for a row that goes out to the edges of a card; a positive `inset` up to 200 px, 50 %, 20 `ch`, or 50 `vw` or `vh`;
  - `rotate` and `skew` up to 5 degrees either way, and `scale` from 0.75 to 1.05 (a text as wide as the page grows from its middle, so its first letters would leave the window);
  - `opacity`, `filter.contrast`, `filter.brightness` (up to 1.5), and the alpha of `color`, `textFill`, the `textStroke` of hollow letters and, for a value that is a link, `links.color` from 0.5, also where they name a site colour (its `value` and its `darkValue`), a mix of two or a `textStyle`;
  - a `z` of 0 or more, and no `flip`, no `blend` (black words with `screen` on white are gone) and no `animate: "spin"`;
  - **Room of 80 px or more** for the text, in the page (which cuts what stands out at its side) and in each block around the text with `overflow: "clip"`. It is worked out from the page down to the text: every `width`, `maxWidth`, side `margin` and side `padding` on the way, percentages of percentages too, and the `columns` of a grid. It has to hold in the narrowest window of each width layer; for `phone` that is 360 px. An `atWidth` counts from a window as wide as its `min`. So two blocks inside each other with 200 px of `padding` at the left are refused, unless `phone` takes less. In a row, and in a grid column of `fr` or `fit`, the text counts as having all the room there is. A form, or a side bar round it, that shuts to a width of 0 is fine, as that hides the button too; a bar that shuts to 64 px is not, as its button can still be pressed. The problem names the block and the style that take the most room.

  So `inset` 50 % with a `move` of -50 %, which centres a block, is refused: on a phone a wide text would lose half. Centre it with the layout.

  In a form without padding at the very edge of the window, these limits can still cut words off: a value of a letter or two that is moved 24 px or pulled out 40 px by a margin, or the ends of a text as wide as the window that turns or grows. Give such a form padding.

  Where blocks stand inside each other, their `opacity` is multiplied, and so is a `scale` under 1, with the ends of their motions.

- **No motion leaves it out of sight either:** on the text, on the form or between them, a motion with `load` or `enter-view` ends inside the limits above, and with a `blur` of 1 px at most, as an entrance does. One that loops or follows another trigger, such as `scroll` or `hover`, has both ends inside them: a lift of a few px under the pointer is fine, a scroll that starts clear is not.
- **A field does not show a value that `send` names,** also not the one that sets the value, or one that follows it (`bind` with `"from": "value"`, [forms.md](../forms.md)): it stops following once the visitor has changed it, and may then show something else than what is sent. To send what a field holds, send the field.
- **A field that is sent and follows a site value** sends that value too. It is its own proof where it stands by the rules above for a text: always there with the form, and in sight. A low `height` or `maxHeight` of its own is fine in a card that clips, as the control holds its words, but the field and its own `input.width` need room as well: 64 px for a field that is typed in, such as a quantity or a short code, and 80 px for a `select`, a `date` or a `time`. Side `padding` of its own counts from 32 px on, left and right together. A low height is not fine on a checkbox, a switch or a radio, whose words run out of the box. In a step, also the first, it is not: the value can change while the visitor is at another step. Then put the field outside the steps, or add a text with the value there. So an edit form in steps that is filled from a loaded record shows the values in texts.
- **A list that asks with the value does not count:** it shows what the server answered.
- **An island that listens to a value must not send it by itself while a form waits.** The build cannot see what an island does.
- **A `GET` is not refused.** Where a field's `change` trigger makes a block read with `GET`, the words an agent filled in reach the site's own server before the press. So a `GET` there must change nothing on the server. In the same way the `GET` of a `read` tool can carry what the visitor typed into a waiting form, when a field of the form sets a value that the search sends.
- **A block that is in sight whatever the form holds is not refused.** The page scrolls to a form that waits, and the visitor scrolls too. If such a block has `load: "enter-view"` and sends a `POST`, or an `enter-view` trigger that clears a secret value, that happens before the press. It is refused only where it would send what was filled into the form. Nor is a block followed that comes into sight only because others grow or shrink, as when an answer or a filter changes how many rows stand above it.
- **Refused, though it may show:** a value of one or two digits in a badge or a column with `overflow: "clip"` below 80 px; a large side `padding` or `margin` in a state that `phone` takes back, on a form that is `hidden` in narrow windows, or inside a block that scrolls sideways. Give the text its room, or show the value in a second text.
- **Not checked:** a value too long for the room above, such as a long word in a `select` or a whole date in a field of 80 px; side room in percent on a block with a `maxWidth`, which grows with the window while the block does not, so a very wide window can leave the value no room (give it in px); a text scrolled out of a dialog, or tiny; one that is hard to read by a colour from the form or above it, by low contrast, or by a stroke in the colour behind it; a value in a text with `fitWidth`, which is sized for the words the page is built with, so a longer value runs out of the window; one that moves with the pointer (`follow`); one covered by another block, also one pulled over it by a negative margin or placed `front` or `behind`, or by a fixed bar; a `nowrap` that comes from the form or a block above it; where a slot of a `free` block puts it; shifts, turns and side margins of several blocks that add up, or side margins that lead under a clip; an `overflow: "clip"` that cuts at the side, over wide fixed `columns`, or that has no room because of a `slot`, its neighbours in a row, or a column whose place in the grid the build cannot tell (`areas`, or a block before it that spans rows or may be left out); a `width` or `minWidth` wider than the window, with the words at its end; one motion that fades both a block and the words in it; an entrance with a long delay, which hides the text for that time while the button may show, so keep it short; an empty value, which shows as nothing (put a word before it, such as "Train: "); and a value that changes just before the press.
- **Run `culm check` too.** It reads the contrast of the text as the page draws it, with a colour that comes from above, and so finds words in a colour too faint to read. It does not read `brightness`, and it passes over a value that is empty while it runs: words before the value in the same colour are read in its place.
- **It proves that the visitor could see the value, not that they noticed that it changed.**

## A tool that asks a list

A tool of a node whose own request only reads can ask questions that are not on the page. That is one of class `read`, one that is `page` as above, and one that is `send` only for a trigger of its field:

```json fragment
{
  "kind": "list",
  "repeat": { "max": 10 },
  "live": {
    "source": "availability",
    "load": "trigger",
    "send": { "guests": { "text": 2 } }
  },
  "tool": {
    "name": "readAvailability",
    "description": "Free tables for one day.",
    "returns": "text",
    "fields": [
      {
        "key": "date",
        "input": "date",
        "label": "The day",
        "min": "2026-12-01",
        "required": true
      },
      {
        "key": "guests",
        "input": "number",
        "label": "How many people",
        "min": 1,
        "max": 12
      }
    ]
  }
}
```

- `fields` has 1 to 12 questions. Each takes props of a `field` node, with the same meaning and the same checks: `key` and `label`, which it must have, `description`, `input` (`text`, `email`, `number`, `date`, `time`, `select` or `switch`), `required`, `options`, `min`, `max` and `step`. `min` and `max` of a `date` are days: `"today"` is refused, as only a field on the page knows the visitor's day.
- An answer is sent under its `key` with that one request, in place of a `send` entry of that name. A question left out leaves `send` as it is. The visitor's own press sends what it always did.
- The list on the page shows the rows the agent asked for, until its next request: the visitor sees what the agent sees.
- An answer that does not fit is `invalid` with the name of the question, and nothing is sent. A `text` or an `email` takes at most 1,000 characters, as `maxLength` in the schema says: the answer goes in an address.
- Of two calls at once, the second is `busy`, and its answers go nowhere.
- A request that writes, a form and a click take no `fields`: a send could carry words the visitor never saw. A `key` that `send` fills from a form field is refused.
- It runs in the second script (`q`: each question as the input that checks it).

## `toolsOf`

```ts types=@culmjs/core
import { toolsOf } from '@culmjs/core'
import type { JsonSchema } from '@culmjs/core'

const tools: ToolEntry[] = toolsOf(doc, registry, pageId)

type ToolEntry = {
  name: string
  description: string
  input: JsonSchema // empty `properties` for a click trigger
  class: 'read' | 'page' | 'send'
  node: string // the node that carries the declaration
  fire?: string // the node whose trigger loads a live node
  confirm?: 'visitor'
  returns?: 'text' | string[]
  changes?: true
}
```

It is exported by `@culmjs/core` (the code is `packages/core/src/validate/origins.ts`) and needs no browser and no I/O. It walks the header, the page and the footer with components unrolled, so a part of a component has the id `<use>.<part>`. It lists the declarations **whether or not `agents` is on**, so a person can see what would be exposed before anything is. It never throws; a declaration with no single origin is left out, and `validateSite` says why. It expects a validated document.

## What validation refuses

With `INVALID_NODE`:

- a `tool` on a node with no origin, or with more than one;
- a click that does something else than the table says, or a node that also does more: a second click trigger, a link, or a `command` of its own;
- a live form with a `submit` trigger;
- a static form that a script intercepts (it has a `submit` trigger, or a live node at or inside it);
- a trigger-loaded node with no firing node or more than one;
- a firing node that does more than load: a second trigger on that event, a link, a command, or its own live load on `submit`;
- a firing node inside a repeating node, or hidden on every layout (by itself or by something around it; a component part is judged where its use puts it);
- two visible fields of a static form that post under one name;
- two parameters of a live form or trigger-loaded tool that `send` from one field;
- a parameter with no description, label or placeholder;
- a form with `confirm: "visitor"` that a trigger other than a click loads (`enter-view`, `change` and so on), as a call could set that off without the visitor's press;
- a form with `confirm: "visitor"` with a field that a call could fill and so make the page send a `POST`, go to another page (a `goTo` in a reply, which takes the waiting form away), or sign the visitor in or out, with no press. That is followed from the field: its `change` trigger, another trigger that is no press and copies the field (`from`), a value that these set, a field of another form that follows the value, and a block that a `when` layer shows, hides, moves or resizes for the value or for a state that follows the field, rows that an answer or a filter shows, and what a reply with `close` puts away, each with its `enter-view`, `leave-view` and `hover` triggers and its `load: "enter-view"`. Signing in or out is a trigger that sets or clears a secret value, a reply that clears one, or a reply in `else` that stores one, as the page clears the value first. A reply in `else` with `"status": 401` is not refused when the block asks the backend of that secret, also one that goes to a sign-in page: the session is over then. A layer that only paints (`bg`, `border`, `color`, `shadow`) brings nothing into sight. Nor is a reply in `then` that stores a new key. Start such a block with a button;
- a form with `confirm: "visitor"` whose `send` names a site value that no text in the form always shows ([below](#a-waiting-form-shows-the-values-it-sends));
- a row's button that loads a block with another `live.load` than `"trigger"`, or with a field in its form;
- a form with a required checkbox or switch whose tool has no `confirm: "visitor"`; a trigger-loaded tool on, inside or submitted by such a form, which cannot wait;
- a live form or trigger-loaded tool with a required radio that is no parameter and has no starting value, unless the form has `confirm: "visitor"`;
- a declaration inside a repeating node (but for a row's button that sets a site value from its row), inside a component used more than once on the page, on a component use itself, or on a node hidden on every layout;
- a `tool` with a key other than `name`, `description`, `confirm`, `returns` and `fields`; a name outside the grammar above; a description that is empty or not plain text; `confirm` on anything but a form's tool; `returns` on anything but a live form or a trigger-loaded node, in another shape, or naming a value that its replies do not store, or a secret;
- two tools or acts of one name on a page;
- an entry of `acts` that is neither a name nor `{ act, name, description, when }`, or whose name or description breaks the rules of a tool;
- `acts` on a node that is not an in-page island, beside a `tool`, empty, or naming an act the island does not declare; a `when` on an act with `changes: true`; a `when` of an act that names a state not held around the island, a value the site has not declared, or a value that one does not have.

With `POLICY_VIOLATION`:

- a tool on or inside a form that holds a password field, or run through a firing node on or inside such a form.

A key this version does not know is refused as everywhere else.

## Turning tools on

`agents` going from absent to `{ "tools": true }` is the one guarded change. Declaring a tool, even one that sends without the visitor, is open to an agent, and so is turning tools off.

`toolsOnGuard`, exported by `@culmjs/tools` beside `protect`, refuses (`POLICY_VIOLATION`, rule `agents`) a `setAgents` that turns tools on, and a `restore` to a revision that has them on when the site now has not. `protect` does not cover this.

**`culm mcp`** on a folder chains `protect`, then `toolsOnGuard` unless the project allows it, then the package lock. A project allows it in `culm.json`:

```jsonc file=culm.json
{ "agents": { "mayTurnToolsOn": true } }
```

It is on only when the whole file parses and holds the literal `true`. A missing or unreadable file, a parse error or any other value is off. The file is read only when the guard would refuse, so a person's edit takes effect without restarting the server. No MCP tool, flag or environment variable changes it.

**A server your product builds must chain both guards itself.** It never reads the setting, so a remote caller cannot turn tools on. One that passes `protect` alone has no guard on turning tools on:

```ts
import { createMcpServer, protect, toolsOnGuard } from '@culmjs/tools'

createMcpServer({
  store,
  registry,
  site: 'main',
  data: { rows: {} }, // the rows of the site's data sources, by name
  allow: (op, doc, head) =>
    protect(op, doc, head) ?? toolsOnGuard(op, doc, head),
})
```

## The command line

- `culm agents on` prints every declared tool and a count, then asks for the site's name, typed. With input or output not a terminal it exits 2 and changes nothing. The change is a recorded revision. If the site changes while the question is open, nothing is turned on.
- `culm agents on --name <text>` needs no terminal, only `"agents": { "mayTurnToolsOn": true }` in `culm.json`; without it, it exits 2 and reads nothing else. The name must equal the site's name, or it exits 1 and changes nothing. It prints the tools and the count, then makes the same recorded revision. A consent taken out of `culm.json` while it runs refuses the change: the store reads `culm.json` again just before it writes. `--name` with `agents off` or any other command is usage, exit 2.
- `culm agents off` asks nothing and needs no terminal.
- `culm check` prints, for each page that declares one, each tool's name, class, whether it waits for the visitor, and description, on or off, and says which. It does not change the exit code. Long texts are cut and unprintable characters are shown as `\u{hex}`.
- `culm approve` lists the acts a package's islands declare ([packages.md](packages.md)).

Over MCP, `find` returns a node's tool entry with its input schema, and `update` and `insert` set a `tool` ([mcp.md](../mcp.md#declared-tools)).

**After a person edits `culm.json`, `site.json` or a page, piece or block file while `culm mcp` runs**, the server's next commit is refused once with `REVISION_CONFLICT`, as after any hand edit. Sent again from the new revision, it passes.

## What is not prevented

Accepted by the owner:

- **Once tools are on, an agent can declare a `send` tool that submits without the visitor**, even with the project setting off. `culm check` shows every tool and whether it waits; `confirm: "visitor"` makes a form's tool wait.
- **With `mayTurnToolsOn` on, an agent can turn tools on**, with no person involved at either end; `culm agents on --name <site name>` does it from a shell with no terminal. It is off by default and never honoured for a remote caller ([hosting the MCP server](../hosting-mcp.md)).
- **No limit on tools per page or on description length**, and a name valid today may be refused once a protocol's limits are applied.

Also true, and not prevented:

- **The terminal check guards the command, not the files.** An agent with a shell can run `culm agents on` under a pseudo-terminal wrapper and type the site's name (which it can set). An agent with file access can edit `culm.json`, or write `agents` into `site.json` directly, which turns tools on with no command.
- **A `send` tool on a live source with `cookies: true` acts with the visitor's session.**
